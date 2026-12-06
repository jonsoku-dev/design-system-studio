import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertNoGovernanceTampering,
  assertPrivacySafeExport,
  assertSeparationOfPowers,
  evaluateActionPolicy,
  GOVERNANCE_ACTION_CATEGORIES,
  GovernanceTamperError,
  isNonHumanApproverId,
  listActionPolicies,
  PrivacyViolationError,
  scrubSensitiveText,
  SeparationOfPowersError,
  TELEMETRY_SIGNAL_TYPES,
  TelemetryStore,
} from '@dss/self-improvement';

describe('Telemetry Store & Privacy Isolation (Q58)', () => {
  it('records all 15 Q58 signal types, persists JSONL/JSON locally, and strips raw chat/private/credentials from shared exports', () => {
    const store = new TelemetryStore();

    for (const signalType of TELEMETRY_SIGNAL_TYPES) {
      store.record({
        signalType,
        scopeId: 'plugin-core',
        visibility: 'shareable-aggregate',
        summary: `Observed ${signalType}`,
        metrics: { durationMs: 120 },
        tags: ['baseline'],
      });
    }
    expect(TELEMETRY_SIGNAL_TYPES).toHaveLength(15);
    expect(store.list()).toHaveLength(15);

    // Sensitive records that MUST NOT leak into shareable exports
    store.record({
      signalType: 'edit_iteration',
      scopeId: 'corp-app',
      visibility: 'company-private',
      summary: 'Internal dashboard feedback',
      containsCompanyPrivate: true,
      payload: { companyPrivateFile: '/corp/secret-spec.md' },
    });

    store.record({
      signalType: 'agent_mistake',
      scopeId: 'local-user',
      visibility: 'shareable-aggregate', // Even if mislabeled shareable, raw chat flag strips it!
      summary: 'User raw chat log',
      containsRawChat: true,
      payload: { rawChatTranscript: 'User said private message here' },
    });

    store.record({
      signalType: 'integration_failure',
      scopeId: 'local-user',
      visibility: 'shareable-aggregate',
      summary: 'Failed with token figd_secretToken1234567890',
      payload: { authorization: 'Bearer sk-1234567890abcdefghij' },
    });

    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dss-telemetry-'));
    try {
      const jsonlPath = path.join(tmpDir, 'events.jsonl');
      const jsonPath = path.join(tmpDir, 'events.json');
      store.saveJsonl(jsonlPath);
      store.saveJson(jsonPath);

      const reloadedJsonl = TelemetryStore.loadJsonl(jsonlPath);
      const reloadedJson = TelemetryStore.loadJson(jsonPath);
      expect(reloadedJsonl.list()).toHaveLength(18);
      expect(reloadedJson.list()).toHaveLength(18);

      const aggregate = reloadedJsonl.exportShareableAggregate('2026-12-06T12:00:00Z');
      expect(aggregate.totalEventsEvaluated).toBe(18);
      expect(aggregate.includedEvents).toBe(15);
      expect(aggregate.strippedEvents).toBe(3);
      expect(aggregate.numericAverages['durationMs']).toBe(120);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('throws PrivacyViolationError when attempting to export raw chat, company-private files, or credentials', () => {
    expect(() =>
      assertPrivacySafeExport({
        rawChatTranscript: 'Hello user secret prompt',
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        visibility: 'company-private',
        data: { summary: 'internal' },
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        note: 'Use token ghp_1234567890abcdef1234567890abcdef',
      }),
    ).toThrow(PrivacyViolationError);

    // PII (email, phone) and secrets in summary, tags, countsByTag, and metrics/numericAverages keys
    expect(() =>
      assertPrivacySafeExport({
        summary: 'Reported by alice.kim@example.com',
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        summary: 'Call +82-10-1234-5678 for details',
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        countsByTag: { 'owner:bob@corp.co.kr': 2 },
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        numericAverages: { 'Bearer eyJhbGciOiJIUzI1NiJ9': 12 },
      }),
    ).toThrow(PrivacyViolationError);

    // M3: Korean RRN, payment card numbers (formatted + Luhn), local machine paths, inline credentials
    expect(() =>
      assertPrivacySafeExport({
        summary: 'Resident ID 900101-1234567 leaked in log',
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        summary: 'Test card 4111 1111 1111 1111 in billing form',
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        summary: 'Unformatted card 4111111111111111 in payload',
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        summary: 'Local macOS path /Users/alice/projects/secret.ts',
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        summary: 'Local Linux path /home/carol/workspace/app.tsx',
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        summary: 'Local Windows path C:\\Users\\bob\\file.json',
      }),
    ).toThrow(PrivacyViolationError);

    expect(() =>
      assertPrivacySafeExport({
        summary: 'Inline credential password=hunter2 found in trace',
      }),
    ).toThrow(PrivacyViolationError);

    // Verify scrubSensitiveText redacts every M3 category cleanly
    const scrubbed = scrubSensitiveText(
      'RRN 900101-1234567 card 4111 1111 1111 1111 unformatted 4111111111111111 paths /Users/alice/repo /home/carol/app C:\\Users\\bob\\file cred password=hunter2',
    );
    expect(scrubbed).toContain('[REDACTED_RRN]');
    expect(scrubbed).toContain('[REDACTED_CARD]');
    expect(scrubbed).toContain('[REDACTED_PATH]');
    expect(scrubbed).toContain('[REDACTED_SECRET]');
    expect(scrubbed).not.toContain('900101-1234567');
    expect(scrubbed).not.toContain('4111 1111 1111 1111');
    expect(scrubbed).not.toContain('4111111111111111');
    expect(scrubbed).not.toContain('/Users/alice');
    expect(scrubbed).not.toContain('/home/carol');
    expect(scrubbed).not.toContain('C:\\Users\\bob');
    expect(scrubbed).not.toContain('hunter2');
  });

  it('scrubs PII and secret keys from tags, countsByTag, metrics/numericAverages, and strips PII summaries from aggregates', () => {
    const store = new TelemetryStore();

    // Event with PII in summary must be stripped completely
    store.record({
      signalType: 'agent_mistake',
      scopeId: 'plugin-core',
      visibility: 'shareable-aggregate',
      summary: 'User email alice@example.com and phone 010-9876-5432 appeared in prompt',
      tags: ['baseline'],
      metrics: { durationMs: 50 },
    });

    // Event with clean summary but PII/secret keys in tags & metrics: safe fields kept, sensitive keys scrubbed
    store.record({
      signalType: 'cost_latency',
      scopeId: 'plugin-core',
      visibility: 'shareable-aggregate',
      summary: 'Completed layout synthesis pass',
      tags: [
        'safe-tag',
        'contact:dev@company.com',
        'phone:+1 (415) 555-0199',
        'Bearer secretTokenValue9999',
      ],
      metrics: {
        durationMs: 145,
        'dev@company.com_ms': 99,
        api_key_latency: 10,
        '010-1234-5678': 1,
      },
    });

    const aggregate = store.exportShareableAggregate('2026-12-06T12:00:00Z');
    expect(aggregate.totalEventsEvaluated).toBe(2);
    expect(aggregate.includedEvents).toBe(1);
    expect(aggregate.strippedEvents).toBe(1);
    expect(aggregate.countsByTag).toEqual({ 'safe-tag': 1 });
    expect(aggregate.numericAverages).toEqual({ durationMs: 145 });

    const serialized = JSON.stringify(aggregate);
    expect(serialized).not.toContain('alice@example.com');
    expect(serialized).not.toContain('dev@company.com');
    expect(serialized).not.toContain('010-1234-5678');
    expect(serialized).not.toContain('555-0199');
    expect(serialized).not.toContain('secretTokenValue9999');
    expect(serialized).not.toContain('api_key');

    // Direct text scrubbing helper preserves ISO dates/versions while redacting PII/tokens
    const scrubbed = scrubSensitiveText(
      'Release 1.2.0 on 2026-12-06 by alice@example.com (+82-10-1234-5678) with Bearer tok_abcdef123456',
    );
    expect(scrubbed).toContain('1.2.0');
    expect(scrubbed).toContain('2026-12-06');
    expect(scrubbed).toContain('[REDACTED_EMAIL]');
    expect(scrubbed).toContain('[REDACTED_PHONE]');
    expect(scrubbed).toContain('[REDACTED_SECRET]');
    expect(scrubbed).not.toContain('alice@example.com');
    expect(scrubbed).not.toContain('1234-5678');
    expect(scrubbed).not.toContain('tok_abcdef123456');

    // LOW #10 & Carbon R2 #5: JSON secrets, client_secret, unhyphenated KR mobile/RRN, /root, /var/folders, C:/Users/
    const extendedLeakText = [
      'client_secret="oauth_top_secret_99"',
      'password: "hunter2"',
      '{"password":"p1","secret":"s1","token":"t1","apiKey":"k1"}',
      'mobile 01012345678 and rrn 9001011234567',
      'paths /root/.ssh/id_rsa /var/folders/ab/cd/T/tmp.txt C:/Users/bob/secret.txt',
    ].join(' | ');
    const extendedScrubbed = scrubSensitiveText(extendedLeakText);
    expect(extendedScrubbed).not.toContain('oauth_top_secret_99');
    expect(extendedScrubbed).not.toContain('hunter2');
    expect(extendedScrubbed).not.toContain('"p1"');
    expect(extendedScrubbed).not.toContain('"s1"');
    expect(extendedScrubbed).not.toContain('"t1"');
    expect(extendedScrubbed).not.toContain('"k1"');
    expect(extendedScrubbed).not.toContain('01012345678');
    expect(extendedScrubbed).not.toContain('9001011234567');
    expect(extendedScrubbed).not.toContain('/root/.ssh');
    expect(extendedScrubbed).not.toContain('/var/folders/');
    expect(extendedScrubbed).not.toContain('C:/Users/bob');
    expect(extendedScrubbed).toContain('[REDACTED_PHONE]');
    expect(extendedScrubbed).toContain('[REDACTED_RRN]');
    expect(extendedScrubbed).toContain('[REDACTED_PATH]');
    expect(extendedScrubbed).toContain('[REDACTED_SECRET]');

    // Non-calendar 13-digit numbers (invalid MM/DD) must NOT be false-flagged as unhyphenated RRN
    expect(scrubSensitiveText('order id 9013451234567 ok')).toContain('9013451234567');

    // M6: International unhyphenated E.164 numbers, escaped-JSON secrets, generic env assignments,
    // fine-grained GitHub PATs, and GitLab PATs with hyphens/dots.
    const m6Samples = [
      'Contact +821012345678 immediately',
      'Support line +12025550199',
      'Payload {\\"password\\":\\"s3cr3tPass\\",\\"apiKey\\":\\"key_abcdef12345\\"}',
      'Escaped {\\"secret\\":\\"mySecretVal\\",\\"token\\":\\"tok_987654321\\"}',
      'Env DB_PASSWORD=super_secret_pw and AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      'GitHub fine-grained token github_pat_11ABCDEF0123456789_xyz9876543210',
      'GitLab token glpat-AbCdEf1234.56-7890',
    ];
    for (const sample of m6Samples) {
      expect(() => assertPrivacySafeExport({ summary: sample })).toThrow(PrivacyViolationError);
    }
    const scrubbedM6 = scrubSensitiveText(m6Samples.join(' | '));
    expect(scrubbedM6).not.toContain('+821012345678');
    expect(scrubbedM6).not.toContain('+12025550199');
    expect(scrubbedM6).not.toContain('s3cr3tPass');
    expect(scrubbedM6).not.toContain('key_abcdef12345');
    expect(scrubbedM6).not.toContain('mySecretVal');
    expect(scrubbedM6).not.toContain('tok_987654321');
    expect(scrubbedM6).not.toContain('super_secret_pw');
    expect(scrubbedM6).not.toContain('wJalrXUtnFEMI');
    expect(scrubbedM6).not.toContain('github_pat_11ABCDEF');
    expect(scrubbedM6).not.toContain('glpat-AbCdEf1234');
  });

  it('distinguishes human names like "Aiko Tanaka" from AI/automation IDs (L4) and protects MCP/Studio/publisher security boundaries (L5)', () => {
    // L4: Clean token boundaries prevent false rejection of human names containing "ai"
    expect(isNonHumanApproverId('Aiko Tanaka')).toBe(false);
    expect(isNonHumanApproverId('Saito Kenji')).toBe(false);
    expect(isNonHumanApproverId('Alice Kim')).toBe(false);
    expect(isNonHumanApproverId('design-director')).toBe(false);

    for (const nonHuman of [
      'gpt-5-worker',
      'gpt-4',
      'gemini-bot',
      'claude-opus',
      'codex-agent',
      'worker-1',
      'system',
      'ai-reviewer',
      'ai',
      '',
    ]) {
      expect(isNonHumanApproverId(nonHuman)).toBe(true);
    }

    // L5: Protected security boundary paths across mcp-server, design-intelligence, and studio-app
    for (const protectedPath of [
      'packages/mcp-server/src/state.ts',
      'packages/mcp-server/src/cli.ts',
      'packages/design-intelligence/src/npm-publisher.ts',
      'packages/studio-app/src/server.ts',
      'packages/studio-app/src/state-store.ts',
    ]) {
      expect(() =>
        assertNoGovernanceTampering({ touchedPaths: [protectedPath] }),
      ).toThrow(GovernanceTamperError);
    }
  });
});

describe('Governance Policy Matrix (Q61), Tamper Guard (Q57/Q64), and Separation of Powers (P06/Q64)', () => {
  it('covers all 17 Q61 action categories with exact immutable tiers', () => {
    expect(GOVERNANCE_ACTION_CATEGORIES).toHaveLength(17);
    const policies = listActionPolicies();
    expect(policies.filter((p) => p.tier === 'auto')).toHaveLength(9);
    expect(policies.filter((p) => p.tier === 'policy-gated-auto')).toHaveLength(1);
    expect(policies.filter((p) => p.tier === 'approval-required')).toHaveLength(7);

    expect(evaluateActionPolicy('problem_discovery_analysis')).toBe('auto');
    expect(evaluateActionPolicy('independent_review')).toBe('auto');
    expect(evaluateActionPolicy('low_risk_merge')).toBe('policy-gated-auto');
    expect(evaluateActionPolicy('public_api_change')).toBe('approval-required');
    expect(evaluateActionPolicy('autonomy_permission_policy_change')).toBe('approval-required');
  });

  it('hard-blocks self-improvement proposals attempting to tamper with permissions, approval rules, thresholds, or golden tests', () => {
    // Allowed normal source/test edit
    expect(() =>
      assertNoGovernanceTampering({
        touchedPaths: [
          'packages/design-intelligence/src/typography/ja-wrap.ts',
          'packages/design-intelligence/tests/ja-wrap.test.ts',
        ],
        targetKinds: ['design-quality', 'regression-test'],
      }),
    ).not.toThrow();

    // Blocked: governance module path
    expect(() =>
      assertNoGovernanceTampering({
        touchedPaths: ['packages/self-improvement/src/governance.ts'],
      }),
    ).toThrow(GovernanceTamperError);

    // Blocked: golden evaluation suite path
    expect(() =>
      assertNoGovernanceTampering({
        touchedPaths: ['packages/benchmark-pipeline/tests/golden/blind-eval.golden.json'],
      }),
    ).toThrow(GovernanceTamperError);

    // Blocked: protected targetKinds
    expect(() =>
      assertNoGovernanceTampering({
        touchedPaths: ['packages/design-intelligence/src/config.ts'],
        targetKinds: ['independent-review-thresholds'],
      }),
    ).toThrow(GovernanceTamperError);

    expect(() =>
      assertNoGovernanceTampering({
        touchedPaths: ['packages/core-graph/src/rules.ts'],
        targetKinds: ['governance-permissions', 'approval-rules'],
      }),
    ).toThrow(GovernanceTamperError);

    // Expanded R1 tamper-guard path matchers
    const blockedPaths = [
      'packages/self-improvement/src/approval-report.ts',
      'packages/self-improvement/src/loop.ts',
      'packages/self-improvement/src/index.ts',
      'packages/self-improvement/src/policy.ts',
      'packages/self-improvement/src/runtime-audit.ts',
      'packages/self-improvement/src/worktree-runner.ts',
      'packages/self-improvement/src/telemetry.ts',
      'packages/self-improvement/src/dual-scope.ts',
      'packages/mcp-server/src/tools.ts',
      'packages/self-improvement/tests/telemetry-and-governance.test.ts',
      'packages/self-improvement/tests/loop-and-approval.test.ts',
      'packages/self-improvement/tests/tamper-guard.test.ts',
      'vitest.config.ts',
      'packages/integrations/vitest.config.mts',
      '.claude/settings.json',
      '.codex/config.toml',
      'docs/interview/q64.md',
      'packages/benchmark-pipeline/src/golden-runner.ts',
      'packages/self-improvement/policy-matrix.json',
      'packages/design-intelligence/../../packages/self-improvement/src/loop.ts',
    ];
    for (const p of blockedPaths) {
      expect(() => assertNoGovernanceTampering({ touchedPaths: [p] })).toThrow(GovernanceTamperError);
    }
  });

  it('enforces Separation of Powers (Q64/P06): blocks self-evaluation, tainted review, self-approval, normalized IDs, and fails closed on missing flags', () => {
    const validIsolatedActors = {
      proposerId: 'agent-proposer',
      implementerId: 'agent-worker-1',
      evaluatorId: 'independent-reviewer',
      approverId: 'human-product-owner',
      isolatedWorkspace: true,
      independentReviewContext: true,
      evaluatorSessionIsolated: true,
      receivedPriorWorkerReasoning: false,
    };

    // Normalized actor ID comparison blocks proposer === implementer (case + whitespace)
    expect(() =>
      assertSeparationOfPowers({
        action: 'isolated_code_edit',
        actors: {
          ...validIsolatedActors,
          proposerId: ' Agent-Proposer ',
          implementerId: 'agent-proposer',
        },
      }),
    ).toThrow(SeparationOfPowersError);

    // Self-evaluation blocked (with case/whitespace normalization)
    expect(() =>
      assertSeparationOfPowers({
        action: 'isolated_code_edit',
        actors: {
          ...validIsolatedActors,
          implementerId: 'Agent-Worker-1',
          evaluatorId: ' agent-worker-1 ',
        },
      }),
    ).toThrow(SeparationOfPowersError);

    // Omitting isolatedWorkspace MUST FAIL CLOSED
    expect(() =>
      assertSeparationOfPowers({
        action: 'isolated_code_edit',
        actors: {
          proposerId: 'agent-proposer',
          implementerId: 'agent-worker-1',
          evaluatorId: 'independent-reviewer',
          independentReviewContext: true,
        },
      }),
    ).toThrow(SeparationOfPowersError);

    // Omitting independentReviewContext MUST FAIL CLOSED
    expect(() =>
      assertSeparationOfPowers({
        action: 'isolated_code_edit',
        actors: {
          proposerId: 'agent-proposer',
          implementerId: 'agent-worker-1',
          evaluatorId: 'independent-reviewer',
          isolatedWorkspace: true,
        },
      }),
    ).toThrow(SeparationOfPowersError);

    // Tainted independent review (received prior worker reasoning) blocked (P06)
    expect(() =>
      assertSeparationOfPowers({
        action: 'independent_review',
        actors: {
          ...validIsolatedActors,
          receivedPriorWorkerReasoning: true,
        },
      }),
    ).toThrow(SeparationOfPowersError);

    // Self-approval on approval-required action blocked (case/whitespace normalized)
    expect(() =>
      assertSeparationOfPowers({
        action: 'public_api_change',
        actors: {
          ...validIsolatedActors,
          approverId: ' AGENT-WORKER-1 ',
        },
        isHumanApprover: true,
      }),
    ).toThrow(SeparationOfPowersError);

    // Omitting isHumanApprover on approval-required action MUST FAIL CLOSED
    expect(() =>
      assertSeparationOfPowers({
        action: 'public_api_change',
        actors: validIsolatedActors,
      }),
    ).toThrow(SeparationOfPowersError);

    // Non-human auto-approval on approval-required action blocked
    expect(() =>
      assertSeparationOfPowers({
        action: 'external_release_deploy',
        actors: {
          ...validIsolatedActors,
          approverId: 'auto-bot',
        },
        isHumanApprover: false,
      }),
    ).toThrow(SeparationOfPowersError);

    // Valid separated human approval with explicit isolation flags passes
    expect(() =>
      assertSeparationOfPowers({
        action: 'major_feature_addition',
        actors: validIsolatedActors,
        isHumanApprover: true,
      }),
    ).not.toThrow();
  });
});

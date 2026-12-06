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
  listActionPolicies,
  PrivacyViolationError,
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
  });

  it('enforces Separation of Powers (Q64/P06): blocks self-evaluation, tainted review, and self-approval', () => {
    // Self-evaluation blocked
    expect(() =>
      assertSeparationOfPowers({
        action: 'isolated_code_edit',
        actors: {
          proposerId: 'agent-proposer',
          implementerId: 'agent-worker-1',
          evaluatorId: 'agent-worker-1',
        },
      }),
    ).toThrow(SeparationOfPowersError);

    // Tainted independent review (received prior worker reasoning) blocked (P06)
    expect(() =>
      assertSeparationOfPowers({
        action: 'independent_review',
        actors: {
          proposerId: 'agent-proposer',
          implementerId: 'agent-worker-1',
          evaluatorId: 'agent-reviewer-2',
          receivedPriorWorkerReasoning: true,
        },
      }),
    ).toThrow(SeparationOfPowersError);

    // Self-approval on approval-required action blocked
    expect(() =>
      assertSeparationOfPowers({
        action: 'public_api_change',
        actors: {
          proposerId: 'agent-proposer',
          implementerId: 'agent-worker-1',
          evaluatorId: 'agent-reviewer-2',
          approverId: 'agent-worker-1',
        },
        isHumanApprover: true,
      }),
    ).toThrow(SeparationOfPowersError);

    // Non-human auto-approval on approval-required action blocked
    expect(() =>
      assertSeparationOfPowers({
        action: 'external_release_deploy',
        actors: {
          proposerId: 'agent-proposer',
          implementerId: 'agent-worker-1',
          evaluatorId: 'agent-reviewer-2',
          approverId: 'auto-bot',
        },
        isHumanApprover: false,
      }),
    ).toThrow(SeparationOfPowersError);

    // Valid separated human approval passes
    expect(() =>
      assertSeparationOfPowers({
        action: 'major_feature_addition',
        actors: {
          proposerId: 'agent-proposer',
          implementerId: 'agent-worker-1',
          evaluatorId: 'independent-reviewer',
          approverId: 'human-product-owner',
          evaluatorSessionIsolated: true,
          receivedPriorWorkerReasoning: false,
        },
        isHumanApprover: true,
      }),
    ).not.toThrow();
  });
});

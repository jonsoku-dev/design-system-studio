import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { DesignSystemSpec } from '@dss/core-graph';
import { createMcpServer, runCli, validateWorktreeTestCommand } from '../src/index.js';
import { PassThrough } from 'node:stream';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '..', '..', '..');

describe('Complete MCP tool suite coverage (42 tools)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('exercises research, SSOT edit/rollback, preferences, evaluation, cliches, similarity, auto-improve, blind-compare, decisions, AI consume, extensions, metrics, migration, and graph impact', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dss-tools-cov-'));
    tempDirs.push(tmpDir);

    const server = createMcpServer({
      workspaceRoot: repoRoot,
      stateDir: path.join(tmpDir, 'state'),
    });

    // 1. dss_research (offline mode)
    const research = await server.callTool('dss_research', {
      prompt: '일본 20대 여성 뷰티 커머스',
      domain: 'beauty-commerce',
      locale: 'ja-JP',
      offline: true,
    });
    expect(research.isError).toBe(false);
    expect((research.structuredContent as { mode: string }).mode).toBe('offline-local-only');

    // 2. dss_generate_system
    const gen = await server.callTool('dss_generate_system', {
      prompt: '한국 모바일 핀테크 송금 앱 디자인 시스템',
      domain: 'fintech',
      locale: 'ko-KR',
      scale: 'starter',
      outDir: path.join(tmpDir, 'fintech-ds'),
    });
    expect(gen.isError).toBe(false);
    const spec1 = (gen.structuredContent as { spec: DesignSystemSpec }).spec;

    // 3. dss_edit_ssot + dss_history_rollback
    const edit = await server.callTool('dss_edit_ssot', {
      edits: [
        {
          propertyPath: 'tokens.color-brand-primary',
          value: '#0F4C81',
          channel: 'studio',
          rationale: 'Calibrate primary brand hue',
        },
      ],
    });
    expect(edit.isError).toBe(false);
    const revAfterEdit = (edit.structuredContent as { revision: number }).revision;
    expect(revAfterEdit).toBeGreaterThanOrEqual(2);

    const hist = await server.callTool('dss_history_rollback', { action: 'list' });
    expect((hist.structuredContent as { revisions: unknown[] }).revisions.length).toBeGreaterThanOrEqual(2);

    const rollback = await server.callTool('dss_history_rollback', {
      action: 'rollback',
      targetRevision: 1,
    });
    expect(rollback.isError).toBe(false);
    expect((rollback.structuredContent as { rolledBackTo: number }).rolledBackTo).toBe(1);

    // 4. dss_generate_migration
    const spec2: DesignSystemSpec = {
      ...structuredClone(spec1),
      version: '2.0.0',
      tokens: spec1.tokens.slice(1),
    };
    const migration = await server.callTool('dss_generate_migration', {
      oldSpec: spec1,
      newSpec: spec2,
    });
    expect(migration.isError).toBe(false);
    expect((migration.structuredContent as { hasBreakingChanges: boolean }).hasBreakingChanges).toBe(true);

    // 5. dss_preferences (Q18 isolation)
    const prefUpsert = await server.callTool('dss_preferences', {
      action: 'upsert',
      scope: 'personal',
      ownerId: 'user-1',
      key: 'avoid-purple-gradient',
      value: true,
      polarity: 'avoid',
      category: 'visual',
    });
    expect(prefUpsert.isError).toBe(false);
    const prefResolve = await server.callTool('dss_preferences', {
      action: 'resolve',
      context: { userId: 'user-1' },
    });
    expect((prefResolve.structuredContent as { effectivePreferences: unknown[] }).effectivePreferences).toHaveLength(1);

    // 6. dss_evaluate_design + dss_check_cliches + dss_auto_improve_design
    const evalRes = await server.callTool('dss_evaluate_design', {
      purpose: 'fintech',
      includeRoleCritique: true,
    });
    expect(evalRes.isError).toBe(false);
    expect((evalRes.structuredContent as { roleCritique: { roles: unknown[] } }).roleCritique.roles).toHaveLength(8);

    const cliches = await server.callTool('dss_check_cliches', {});
    expect(cliches.isError).toBe(false);

    const autoImp = await server.callTool('dss_auto_improve_design', {
      purpose: 'fintech',
      maxIterations: 2,
      qualityTarget: 90,
    });
    expect(autoImp.isError).toBe(false);
    expect((autoImp.structuredContent as { bestScore: number }).bestScore).toBeGreaterThan(0);

    // 7. dss_check_similarity + dss_blind_compare
    const sim = await server.callTool('dss_check_similarity', {
      existingSystems: [
        {
          id: 'other-sys',
          name: 'Other System',
          visibility: 'public',
          spec: spec2,
        },
      ],
    });
    expect(sim.isError).toBe(false);
    expect((sim.structuredContent as { comparedCount: number }).comparedCount).toBe(1);

    const blind = await server.callTool('dss_blind_compare', {
      purpose: 'fintech',
      candidates: [
        {
          id: 'cand-a',
          sourceAttribution: 'Generated System',
          contentHash: 'hash-same',
          viewport: '1280x800',
          spec: spec1,
          renderedHtml: '<main><h1>Bank</h1><button>Send</button></main>',
        },
        {
          id: 'cand-b',
          sourceAttribution: 'Baseline Kit',
          contentHash: 'hash-same',
          viewport: '1280x800',
          spec: spec2,
          renderedHtml: '<main><h1>Bank</h1><button>Send</button></main>',
        },
      ],
      humanScores: { 'cand-a': 91, 'cand-b': 78 },
    });
    expect(blind.isError).toBe(false);
    expect((blind.structuredContent as { attributionStripped: boolean }).attributionStripped).toBe(true);

    // 8. dss_record_decision
    const dec = await server.callTool('dss_record_decision', {
      title: 'Button min height 48px',
      purpose: 'Reliable one-hand touch targets for mobile transfers',
      chosen: '48px minimum touch target height',
      alternatives: [{ option: '40px', rejectedReason: 'Below comfortable thumb target' }],
      impact: ['Button', 'TransferConfirmation'],
      verificationStatus: 'verified',
    });
    expect(dec.isError).toBe(false);

    // 9. dss_ai_consume & dss_extensions
    const consume = await server.callTool('dss_ai_consume', {
      action: 'pipeline',
      searchQuery: { intent: 'button' },
      compositionRequest: { screenOrFeatureName: 'Transfer', neededRoles: ['button'] },
      auditInput: { usedComponentIds: [], usedTokenRefs: [] },
    });
    expect(consume.isError).toBe(false);

    const extList = await server.callTool('dss_extensions', { action: 'list' });
    expect(extList.isError).toBe(false);
    expect((extList.structuredContent as { exporters: unknown[] }).exporters.length).toBeGreaterThan(0);

    // 10. dss_metrics_trend
    const baseSnap = {
      version: '1.0.0',
      taskSetId: 'core-10',
      taskCount: 10,
      recordedAt: '2026-12-01T00:00:00.000Z',
      metrics: {
        blindEvalScore: 80,
        excessiveSimilarityRate: 0.2,
        requirementSatisfactionRate: 0.85,
        humanInterventions: 5,
        regressionRate: 0.1,
        firstPassApprovalRate: 0.7,
        editsToCompletion: 4,
        missingEvidenceRate: 0.1,
        avgDurationMs: 12000,
        avgCostUnits: 30,
        docCodeMismatchCount: 3,
        recurrenceRate: 0.15,
      },
    };
    const candSnap = {
      ...baseSnap,
      version: '1.1.0',
      recordedAt: '2026-12-06T00:00:00.000Z',
      metrics: {
        ...baseSnap.metrics,
        blindEvalScore: 86,
        humanInterventions: 2,
        firstPassApprovalRate: 0.85,
      },
    };
    await server.callTool('dss_metrics_trend', { action: 'record', snapshot: baseSnap });
    await server.callTool('dss_metrics_trend', { action: 'record', snapshot: candSnap });
    const cmp = await server.callTool('dss_metrics_trend', {
      action: 'compare',
      taskSetId: 'core-10',
      baselineVersion: '1.0.0',
      candidateVersion: '1.1.0',
    });
    expect(cmp.isError).toBe(false);
    expect((cmp.structuredContent as { primarySuccess: { met: boolean } }).primarySuccess.met).toBe(true);

    // 11. dss_graph_impact
    const impact = await server.callTool('dss_graph_impact', {
      urn: 'urn:dss:project:DesignDecision:Q28@1',
    });
    expect(impact.isError).toBe(false);

    // 12. dss_improve_report (list)
    const reports = await server.callTool('dss_improve_report', {});
    expect(reports.isError).toBe(false);

    // Verify full 42-tool registry
    expect(server.listTools()).toHaveLength(42);

    // 13. dss_improve_schedule (status -> record -> run -> history)
    const schedStatus = await server.callTool('dss_improve_schedule', { action: 'status' });
    expect(schedStatus.isError).toBe(false);
    expect((schedStatus.structuredContent as { osServiceInstalled: boolean }).osServiceInstalled).toBe(false);

    const schedRec = await server.callTool('dss_improve_schedule', {
      action: 'record',
      trigger: 'on-change',
      cooldownMs: 0,
      events: [
        {
          signalType: 'a11y_audit',
          scopeId: 'plugin',
          severity: 'error',
          outcome: 'failure',
          summary: 'Contrast failure in ko-KR',
          componentId: 'Button',
          defectKey: 'btn-contrast',
          locale: 'ko-KR',
        },
        {
          signalType: 'a11y_audit',
          scopeId: 'plugin',
          severity: 'error',
          outcome: 'failure',
          summary: 'Contrast failure in ja-JP',
          componentId: 'Button',
          defectKey: 'btn-contrast',
          locale: 'ja-JP',
        },
      ],
    });
    expect(schedRec.isError).toBe(false);

    const schedRun = await server.callTool('dss_improve_schedule', {
      action: 'run',
      trigger: 'on-change',
    });
    expect(schedRun.isError).toBe(false);
    expect((schedRun.structuredContent as { record: { status: string } }).record.status).toBe('executed');

    const schedHist = await server.callTool('dss_improve_schedule', { action: 'history' });
    expect(schedHist.isError).toBe(false);
    expect((schedHist.structuredContent as { count: number }).count).toBeGreaterThanOrEqual(1);

    // 14. dss_improve_worktree_experiment (isolated temp git repo)
    const expRepoDir = path.join(tmpDir, 'exp-repo');
    mkdirSync(path.join(expRepoDir, 'src'), { recursive: true });
    execFileSync('git', ['init', '-b', 'main'], { cwd: expRepoDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: expRepoDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: expRepoDir, stdio: 'ignore' });
    writeFileSync(path.join(expRepoDir, 'src', 'size.mjs'), 'export const size = 36;\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: expRepoDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: expRepoDir, stdio: 'ignore' });

    const wtExp = await server.callTool('dss_improve_worktree_experiment', {
      repoDir: expRepoDir,
      patchFiles: [{ path: 'src/size.mjs', content: 'export const size = 48;\n' }],
      reproTestFile: {
        path: 'tests/size.test.mjs',
        content: [
          "import test from 'node:test';",
          "import assert from 'node:assert/strict';",
          "import { size } from '../src/size.mjs';",
          "test('size >= 44', () => { assert.ok(size >= 44); });",
        ].join('\n'),
      },
      testCommand: [process.execPath, '--test', 'tests/size.test.mjs'],
      isHumanApprover: true,
      actors: {
        proposerId: 'proposer-a',
        implementerId: 'impl-b',
        evaluatorId: 'eval-c',
        isolatedWorkspace: true,
        independentReviewContext: true,
        evaluatorSessionIsolated: true,
        receivedPriorWorkerReasoning: false,
      },
    });
    expect(wtExp.isError).toBe(false);
    const wtExpPayload = wtExp.structuredContent as {
      passed: boolean;
      cleanedUp: boolean;
      approvalReport: { id: string; status: string };
    };
    expect(wtExpPayload.passed).toBe(true);
    expect(wtExpPayload.cleanedUp).toBe(true);
    // M2: MCP always emits a pending Q62 report awaiting separate human approval even if caller passed isHumanApprover: true
    expect(wtExpPayload.approvalReport.status).toBe('pending');

    // M2: Reject arbitrary binaries, eval flags, path traversal, shell metacharacters, and absolute paths in testCommand
    for (const badCmd of [
      ['/bin/sh', '-c', 'echo pwned'],
      ['sh', '-c', 'id'],
      [process.execPath, '-e', 'process.exit(0)'],
      [process.execPath, '--eval', '1+1'],
      [process.execPath, '--test', '../escape.test.mjs'],
      [process.execPath, '--test', '/tmp/abs.test.mjs'],
      [process.execPath, '--test', 'tests/a.test.mjs;id'],
      ['pnpm', 'exec', 'sh'],
    ]) {
      expect(() => validateWorktreeTestCommand(badCmd)).toThrow();
      const badExp = await server.callTool('dss_improve_worktree_experiment', {
        repoDir: expRepoDir,
        patchFiles: [{ path: 'src/size.mjs', content: 'export const size = 48;\n' }],
        reproTestFile: { path: 'tests/size.test.mjs', content: '// noop\n' },
        testCommand: badCmd,
        actors: {
          proposerId: 'proposer-a',
          implementerId: 'impl-b',
          evaluatorId: 'eval-c',
          isolatedWorkspace: true,
          independentReviewContext: true,
        },
      });
      expect(badExp.isError).toBe(true);
    }

    // M2: Reject non-human/automation actor IDs and proposer/implementer/evaluator self-approval on dss_improve_decide
    for (const blockedApprover of [
      'antigravity-worker',
      'claude-opus',
      'codex-agent',
      'ai-reviewer',
      'bot-ci',
      'agent-1',
      'system',
      'assistant-auto',
      'orchestrator',
      'proposer-a',
      'impl-b',
      'eval-c',
    ]) {
      const blockedDecide = await server.callTool('dss_improve_decide', {
        reportId: wtExpPayload.approvalReport.id,
        nextStatus: 'approved',
        decidedBy: blockedApprover,
      });
      expect(blockedDecide.isError).toBe(true);
    }

    // Separate human approver succeeds
    const humanDecide = await server.callTool('dss_improve_decide', {
      reportId: wtExpPayload.approvalReport.id,
      nextStatus: 'approved',
      decidedBy: 'design-director',
      note: 'Reviewed isolated worktree diff and regression tests.',
    });
    expect(humanDecide.isError).toBe(false);
    expect(
      (humanDecide.structuredContent as { report: { status: string } }).report.status,
    ).toBe('approved');

    // 15. dss_cohort_eval
    const cohortEval = await server.callTool('dss_cohort_eval', {
      taskSetId: 'mcp-cohort-test',
      tasks: [
        { id: 't1', locale: 'ko-KR' },
        { id: 't2', locale: 'ja-JP' },
      ],
      versions: [
        {
          version: '1.0.0',
          profile: {
            passed: true,
            blindEvalScore: 78,
            humanInterventions: 4,
            firstPassApproved: false,
            costUnits: 20,
          },
        },
        {
          version: '1.1.0',
          profile: {
            passed: true,
            blindEvalScore: 90,
            humanInterventions: 1,
            firstPassApproved: true,
            costUnits: 12,
          },
        },
      ],
    });
    expect(cohortEval.isError).toBe(false);
    expect((cohortEval.structuredContent as { primarySuccess: { met: boolean } }).primarySuccess.met).toBe(true);

    // 16. dss_governance_audit
    const govAudit = await server.callTool('dss_governance_audit', {
      runId: 'run_0b7f8c9bc71d',
      coordinator: 'Antigravity Orchestrator (Neon)',
      workers: [
        {
          dispatchId: 'ctx_w1',
          taskId: 'task_w1',
          agent: 'antigravity/gemini-4-neon',
          state: 'succeeded',
          workspace: 'workspaces/design-system-studio/m1-foundation-graph',
        },
        {
          dispatchId: 'ctx_r1',
          taskId: 'task_r1',
          role: 'review',
          agent: 'claude/claude-opus-5-5',
          state: 'succeeded',
          workspace: 'workspaces/design-system-studio/review-r1-opus',
          worktreeDirtyCount: 0,
        },
      ],
      reviewSnapshots: [
        {
          branch: 'review-snapshot/r1',
          commitCount: 1,
          parentCount: 0,
          totalFiles: 50,
          forbiddenFiles: [],
          forbiddenFilesCount: 0,
        },
      ],
    });
    expect(govAudit.isError).toBe(false);
    expect((govAudit.structuredContent as { verdict: string }).verdict).toBe('PASS');

    // 17. dss_ingest_references (local file inside stateDir + offline HTTP skip + traversal rejection)
    const stateDir = path.join(tmpDir, 'state');
    const refFile = path.join(stateDir, 'ref-tokens.css');
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(refFile, ':root { --brand-primary: #0F766E; --font-sans: "Inter", sans-serif; }\n', 'utf8');
    const ingestOk = await server.callTool('dss_ingest_references', {
      baseDir: stateDir,
      offline: true,
      references: ['./ref-tokens.css', 'https://example.test/design'],
    });
    expect(ingestOk.isError).toBe(false);
    const ingestData = ingestOk.structuredContent as {
      count: number;
      ingestedCount: number;
      offlineSkippedCount: number;
      results: Array<{ status: string; extractedSignals: { colors: string[] } }>;
    };
    expect(ingestData.count).toBe(2);
    expect(ingestData.ingestedCount).toBe(1);
    expect(ingestData.offlineSkippedCount).toBe(1);
    expect(ingestData.results[0]?.extractedSignals.colors).toContain('#0F766E');

    const ingestTraversal = await server.callTool('dss_ingest_references', {
      baseDir: stateDir,
      references: ['../../../etc/passwd'],
    });
    expect(ingestTraversal.isError).toBe(true);

    // 18. dss_research_domain (offline + live local HTTP mock server)
    const offlineDomain = await server.callTool('dss_research_domain', {
      prompt: 'Korean fintech mobile banking',
      domain: 'fintech',
      locale: 'ko-KR',
      offline: true,
    });
    expect(offlineDomain.isError).toBe(false);
    expect((offlineDomain.structuredContent as { externalNetworkUsed: boolean }).externalNetworkUsed).toBe(false);

    const { createServer } = await import('node:http');
    const mockResearchServer = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          summary: 'MCP live HTTP research ok.',
          findings: [{ title: 'Live MCP finding', summary: 'Structured banking layout' }],
          competitors: [
            {
              name: 'McpLiveCompetitor',
              market: 'ko-KR',
              designPatterns: ['one-hand-cta'],
              strengths: ['Fast remittance'],
              differentiationOpportunity: 'Clearer fee breakdown',
            },
          ],
        }),
      );
    });
    await new Promise<void>((resolve) => mockResearchServer.listen(0, '127.0.0.1', resolve));
    const mockAddr = mockResearchServer.address() as { port: number };
    try {
      // M1: Default server blocks loopback SSRF
      const blockedDomain = await server.callTool('dss_research_domain', {
        prompt: 'Korean fintech mobile banking',
        domain: 'fintech',
        locale: 'ko-KR',
        offline: false,
        endpointUrl: `http://127.0.0.1:${mockAddr.port}/research`,
      });
      expect(blockedDomain.isError).toBe(true);

      // Local test server explicitly opting in to allowPrivateNetwork at host construction time succeeds
      const localNetServer = createMcpServer({
        workspaceRoot: repoRoot,
        stateDir: path.join(tmpDir, 'state-local-net'),
        allowPrivateNetwork: true,
      });
      try {
        const liveDomain = await localNetServer.callTool('dss_research_domain', {
          prompt: 'Korean fintech mobile banking',
          domain: 'fintech',
          locale: 'ko-KR',
          offline: false,
          endpointUrl: `http://127.0.0.1:${mockAddr.port}/research`,
        });
        expect(liveDomain.isError).toBe(false);
        const liveData = liveDomain.structuredContent as {
          externalNetworkUsed: boolean;
          competitors: Array<{ name: string }>;
        };
        expect(liveData.externalNetworkUsed).toBe(true);
        expect(liveData.competitors.some((c) => c.name === 'McpLiveCompetitor')).toBe(true);
      } finally {
        await localNetServer.close();
      }
    } finally {
      await new Promise<void>((resolve) => mockResearchServer.close(() => resolve()));
    }

    // 19. dss_watch_status (in-process watcher baseline + file mutation drift scan)
    const watchRoot = path.join(tmpDir, 'watch-sandbox');
    mkdirSync(watchRoot, { recursive: true });
    writeFileSync(path.join(watchRoot, 'tokens.css'), ':root { --brand: #111111; }\n', 'utf8');

    const watchBaseline = await server.callTool('dss_watch_status', {
      rootDir: watchRoot,
      watchPaths: ['.'],
      includeGitDiff: false,
      scan: true,
    });
    expect(watchBaseline.isError).toBe(false);
    const baselineData = watchBaseline.structuredContent as {
      detected: boolean;
      osServiceInstalled: boolean;
      status: { osServiceInstalled: boolean; totalScans: number };
    };
    expect(baselineData.osServiceInstalled).toBe(false);
    expect(baselineData.status.osServiceInstalled).toBe(false);
    expect(baselineData.status.totalScans).toBe(1);

    writeFileSync(path.join(watchRoot, 'tokens.css'), ':root { --brand: #2563EB; }\n', 'utf8');
    const watchDrift = await server.callTool('dss_watch_status', {
      rootDir: watchRoot,
      watchPaths: ['.'],
      includeGitDiff: false,
      scan: true,
    });
    expect(watchDrift.isError).toBe(false);
    const driftData = watchDrift.structuredContent as {
      detected: boolean;
      osServiceInstalled: boolean;
      changeEvents: Array<{ sourcePath?: string }>;
      impactReport: { summary: string } | null;
      status: { totalScans: number; totalEvents: number };
    };
    expect(driftData.detected).toBe(true);
    expect(driftData.osServiceInstalled).toBe(false);
    expect(driftData.changeEvents.some((e) => e.sourcePath === 'tokens.css')).toBe(true);
    expect(driftData.impactReport).not.toBeNull();
    expect(driftData.status.totalScans).toBe(2);
    expect(driftData.status.totalEvents).toBeGreaterThanOrEqual(1);
    await server.close();

    // L2: Malformed project-graph.json and knowledge catalog.json surface structured loadWarnings
    const brokenWs = path.join(tmpDir, 'broken-mcp-ws');
    mkdirSync(path.join(brokenWs, 'graph'), { recursive: true });
    mkdirSync(path.join(brokenWs, 'knowledge', 'v1.0.0'), { recursive: true });
    writeFileSync(path.join(brokenWs, 'graph', 'project-graph.json'), '{bad-json', 'utf8');
    writeFileSync(path.join(brokenWs, 'knowledge', 'v1.0.0', 'catalog.json'), '{bad-json', 'utf8');

    const brokenServer = createMcpServer({
      workspaceRoot: brokenWs,
      knowledgeDir: path.join(brokenWs, 'knowledge', 'v1.0.0'),
      stateDir: path.join(tmpDir, 'broken-state'),
    });
    try {
      expect(brokenServer.state.loadWarnings.length).toBeGreaterThanOrEqual(2);
      expect(
        brokenServer.state.loadWarnings.some((w) => w.includes('project-graph.json')),
      ).toBe(true);
      expect(
        brokenServer.state.loadWarnings.some((w) => w.includes('catalog.json')),
      ).toBe(true);
      const graphStatus = await brokenServer.callTool('dss_graph_status', {});
      expect(graphStatus.isError).toBe(false);
      const warnings = (graphStatus.structuredContent as { loadWarnings: string[] }).loadWarnings;
      expect(warnings.some((w) => w.includes('project-graph.json'))).toBe(true);
    } finally {
      await brokenServer.close();
    }
  });

  it('exercises improve-schedule, cohort-eval, and governance-audit CLI subcommands', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dss-cli-m7c-'));
    tempDirs.push(tmpDir);
    const stateDir = path.join(tmpDir, 'state');

    const execCli = async (argv: string[]) => {
      const out = new PassThrough();
      const err = new PassThrough();
      let stdout = '';
      let stderr = '';
      out.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
      err.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
      const code = await runCli(['--workspace', repoRoot, '--state-dir', stateDir, ...argv], {
        stdout: out,
        stderr: err,
      });
      return { code, stdout, stderr };
    };

    const schedRes = await execCli(['improve-schedule', 'run', '--trigger', 'post-task']);
    expect(schedRes.code).toBe(0);
    expect(JSON.parse(schedRes.stdout).record.status).toBe('executed');

    const cohortInputPath = path.join(tmpDir, 'cohort-input.json');
    writeFileSync(
      cohortInputPath,
      JSON.stringify({
        taskSetId: 'cli-cohort',
        tasks: [{ id: 't1' }],
        versions: [
          { version: '1.0.0', profile: { passed: true, blindEvalScore: 80, humanInterventions: 3, costUnits: 20 } },
          { version: '1.1.0', profile: { passed: true, blindEvalScore: 89, humanInterventions: 1, costUnits: 12 } },
        ],
      }),
      'utf8',
    );
    const cohortRes = await execCli(['cohort-eval', '--input-json', cohortInputPath]);
    expect(cohortRes.code).toBe(0);
    expect(JSON.parse(cohortRes.stdout).primarySuccess.met).toBe(true);

    const govInputPath = path.join(tmpDir, 'gov-input.json');
    writeFileSync(
      govInputPath,
      JSON.stringify({
        runId: 'run_0b7f8c9bc71d',
        coordinator: 'Antigravity Orchestrator (Neon)',
        workers: [
          { dispatchId: 'ctx_1', taskId: 'task_1', agent: 'antigravity/gemini-4-neon', workspace: 'workspaces/dss/m1' },
          { dispatchId: 'ctx_r', taskId: 'task_r', role: 'review', agent: 'claude/claude-opus-5-5', workspace: 'workspaces/dss/review-r1-opus', worktreeDirtyCount: 0 },
        ],
        reviewSnapshots: [
          { branch: 'review-snapshot/r1', commitCount: 1, parentCount: 0, totalFiles: 20, forbiddenFiles: [], forbiddenFilesCount: 0 },
        ],
      }),
      'utf8',
    );
    const govRes = await execCli(['governance-audit', '--input-json', govInputPath]);
    expect(govRes.code).toBe(0);
    expect(JSON.parse(govRes.stdout).verdict).toBe('PASS');
  });
});

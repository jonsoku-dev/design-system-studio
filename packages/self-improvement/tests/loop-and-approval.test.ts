import { FailureStore, formatGraphUrn } from '@dss/core-graph';
import {
  applyApprovalDecision,
  buildApprovalReport,
  checkPriorFailures,
  computeReportContentHash,
  exploreFeatureCandidates,
  GovernanceTamperError,
  huntRecurringDefects,
  InvalidApprovalTransitionError,
  mergeScannedApprovalReports,
  renderApprovalReportMarkdown,
  SelfImprovementLoop,
  SeparationOfPowersError,
  type TelemetryEvent,
} from '@dss/self-improvement';
import { describe, expect, it } from 'vitest';

describe('Proactive Defect Hunter (Q59), Feature Explorer (Q60), Loop Stoppers (Q63), & FailureStore Reuse (Q65)', () => {
  it('clusters recurring Japanese text overflow failures (Q59) into hypothesis, repro test, isolated patch, cross-locale matrix, and approval report', () => {
    const buttonUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'button',
      version: '1.0.0',
    });

    const events: TelemetryEvent[] = [
      {
        id: 'tel_001',
        signalType: 'visual_regression',
        timestamp: '2026-12-06T09:00:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        locale: 'ja-JP',
        componentId: 'button',
        defectKey: 'ja-text-overflow',
        summary: 'Japanese compound label overflowed button width on mobile',
        targetUrns: [buttonUrn],
      },
      {
        id: 'tel_002',
        signalType: 'visual_regression',
        timestamp: '2026-12-06T09:30:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        locale: 'ja-JP',
        componentId: 'button',
        defectKey: 'ja-text-overflow',
        summary: 'Japanese checkout CTA wrapped mid-character and clipped',
        targetUrns: [buttonUrn],
      },
    ];

    const findings = huntRecurringDefects(events);
    expect(findings).toHaveLength(1);
    const finding = findings[0]!;
    expect(finding.clusterKey).toBe('ja-text-overflow');
    expect(finding.occurrenceCount).toBe(2);
    expect(finding.affectedLocales).toEqual(['ja-JP']);
    expect(finding.rootCauseHypothesis.toLowerCase()).toContain('line-breaking');
    expect(finding.reproducibleTestSpec.steps.length).toBeGreaterThanOrEqual(3);
    expect(finding.isolatedPatchProposal.branchName).toContain('self-imp/fix-');
    expect(finding.crossLocaleRegressionMatrix.map((r) => r.locale)).toContain('ko-KR');
    expect(finding.crossLocaleRegressionMatrix.map((r) => r.locale)).toContain('ja-JP');
    expect(finding.crossLocaleRegressionMatrix.map((r) => r.locale)).toContain('en-US');
    expect(finding.approvalReport.status).toBe('pending');
    expect(finding.approvalReport.impactGraphUrns).toEqual([buttonUrn]);
    // H2: Defect hunt proposals must NOT fabricate after=0 / improved=true or hardcoded diff lines before any patch exists
    expect(finding.approvalReport.beforeAfterMetrics[0]).toEqual({
      label: 'Observed recurring failures (unpatched)',
      before: 2,
      after: 'unverified (patch not yet applied)',
      improved: false,
    });
    expect(finding.approvalReport.codeDiffSummary.filesChanged).toBe(0);
    expect(finding.approvalReport.codeDiffSummary.insertions).toBe(0);
    expect(finding.approvalReport.codeDiffSummary.deletions).toBe(0);
    expect(
      finding.approvalReport.codeDiffSummary.highlights.some((h) =>
        h.startsWith('Planned target:'),
      ),
    ).toBe(true);
  });

  it('mines feature candidates (Q60): allows isolated experiment for within-goal, forces discussion_required for product-direction changes', () => {
    const events: TelemetryEvent[] = [
      {
        id: 'f1',
        signalType: 'component_usage',
        timestamp: '2026-12-06T09:00:00Z',
        scopeId: 'proj-a',
        visibility: 'local-only',
        summary: 'Custom date range picker requested',
        featureRequestKey: 'date-range-picker',
        metrics: { impactScore: 3 },
      },
      {
        id: 'f2',
        signalType: 'component_usage',
        timestamp: '2026-12-06T09:10:00Z',
        scopeId: 'proj-b',
        visibility: 'local-only',
        summary: 'Custom date range picker requested again',
        featureRequestKey: 'date-range-picker',
        metrics: { impactScore: 4 },
      },
      {
        id: 'f3',
        signalType: 'git_issue',
        timestamp: '2026-12-06T09:20:00Z',
        scopeId: 'proj-a',
        visibility: 'local-only',
        summary: 'Request full 3D game engine editor support',
        featureRequestKey: '3d-engine-editor',
        tags: ['alters-product-direction'],
        metrics: { impactScore: 5 },
      },
      {
        id: 'f4',
        signalType: 'git_issue',
        timestamp: '2026-12-06T09:25:00Z',
        scopeId: 'proj-c',
        visibility: 'local-only',
        summary: 'Another request for 3D game engine editor',
        featureRequestKey: '3d-engine-editor',
        payload: { altersProductDirection: true },
        metrics: { impactScore: 5 },
      },
    ];

    const candidates = exploreFeatureCandidates(events);
    expect(candidates).toHaveLength(2);

    const directionCandidate = candidates.find((c) => c.featureKey === '3d-engine-editor');
    expect(directionCandidate?.scopeClassification).toBe('alters-product-direction');
    expect(directionCandidate?.gate).toBe('discussion_required');
    expect(directionCandidate?.approvalReport?.status).toBe('discussing');
    expect(directionCandidate?.approvalReport?.requiresDiscussion).toBe(true);

    const withinGoal = candidates.find((c) => c.featureKey === 'date-range-picker');
    expect(withinGoal?.scopeClassification).toBe('within-goal');
    expect(withinGoal?.gate).toBe('isolated_experiment_allowed');
  });

  it('queries FailureStore (Q65) to skip repeated failed attempts until retryCondition changes, and enforces Q63 stoppers', () => {
    const failureStore = new FailureStore();
    const tokenUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'typography.ja',
      version: '1.0.0',
    });

    failureStore.recordFailure({
      scope: 'design-system',
      targetUrns: [tokenUrn],
      category: 'general-defect',
      problem: 'Japanese word-break keep-all breaks short buttons',
      hypothesis: 'Using word-break keep-all fixes compound wrap',
      attempt: 'Set word-break keep-all globally on button',
      diff: 'word-break: keep-all',
      failedCheck: 'visual-regression-mobile',
      cause: 'Long katakana strings overflow narrow 320px viewports',
      retryCondition: 'cssWordBreakEngine=budoux-v2',
      environmentContext: { cssWordBreakEngine: 'native-v1' },
      tags: ['ja-JP', 'button'],
    });

    // Same environment -> should skip repeating failed attempt
    const blockedCheck = checkPriorFailures(
      failureStore,
      { text: 'Japanese word-break keep-all button', targetUrns: [tokenUrn] },
      { cssWordBreakEngine: 'native-v1' },
    );
    expect(blockedCheck.shouldSkip).toBe(true);
    expect(blockedCheck.blockingFailures).toHaveLength(1);

    // Loop stops on no_new_evidence when evidence repeats (Q63)
    const loop = new SelfImprovementLoop();
    const noEvidenceRun = loop.run({
      config: {
        trigger: 'periodic',
        maxIterations: 5,
        maxBudgetUnits: 100,
        maxWallMs: 10_000,
        stopOnNoNewEvidence: true,
      },
      telemetryEvents: [],
      failureStore: new FailureStore(),
      stepRunner: () => ({
        budgetSpent: 1,
        evidenceFingerprint: 'identical-evidence-state',
      }),
    });
    expect(noEvidenceRun.stopReason).toBe('no_new_evidence');
    expect(noEvidenceRun.iterationsExecuted).toBe(2);

    // Loop stops on budget_exhausted (Q63)
    const budgetRun = loop.run({
      config: {
        trigger: 'idle',
        maxIterations: 10,
        maxBudgetUnits: 5,
        maxWallMs: 10_000,
        stopOnNoNewEvidence: true,
      },
      telemetryEvents: [],
      failureStore: new FailureStore(),
      stepRunner: ({ iteration }) => ({
        budgetSpent: 3,
        evidenceFingerprint: `ev-${iteration}`,
      }),
    });
    expect(budgetRun.stopReason).toBe('budget_exhausted');
    expect(budgetRun.budgetUnitsSpent).toBe(6);

    // Changed retryCondition environment -> FailureStore marks record reevaluate-eligible and allows retry!
    const eligibleCheck = checkPriorFailures(
      failureStore,
      { text: 'Japanese word-break keep-all button', targetUrns: [tokenUrn] },
      { cssWordBreakEngine: 'budoux-v2' },
    );
    expect(eligibleCheck.shouldSkip).toBe(false);
    expect(eligibleCheck.newlyEligibleFailures).toHaveLength(1);
  });
});

describe('Approval Report State Machine (Q62)', () => {
  it('enforces valid state transitions with audit history and blocks invalid/terminal transitions', () => {
    const urn = formatGraphUrn({
      scope: 'project',
      kind: 'Requirement',
      slug: 'Q62',
      version: '1',
    });

    const report = buildApprovalReport({
      id: 'rep_042',
      title: 'Japanese Typography Line-Break Fix',
      summary: 'Fixes recurring Japanese compound sentence wrapping failures.',
      problem: '14 test failures on ja-JP compound labels.',
      rootCause: 'Missing locale-specific line-break rules.',
      beforeAfterMetrics: [
        { label: 'Test failures', before: 14, after: 0, improved: true },
        { label: 'Visual regressions', before: 8, after: 1, improved: true },
      ],
      remainingRisks: ['Narrow mobile button height slightly increases.'],
      affectedScreens: ['CheckoutScreen', 'SignupScreen'],
      codeDiffSummary: {
        filesChanged: 3,
        insertions: 42,
        deletions: 9,
        highlights: ['Added locale wrapping rules for ja-JP'],
      },
      impactGraphUrns: [urn],
      evidenceRefs: [
        { id: 'ev_1', kind: 'visual-regression', summary: 'Cross-locale screenshot diff passed' },
      ],
    });

    expect(report.status).toBe('pending');
    expect(renderApprovalReportMarkdown(report)).toContain('Japanese Typography Line-Break Fix');

    const discussing = applyApprovalDecision(report, {
      nextStatus: 'discussing',
      decidedBy: 'product-owner',
      note: 'Let us check narrow mobile button height first',
    });
    const needsImprovement = applyApprovalDecision(discussing, {
      nextStatus: 'needs_improvement',
      decidedBy: 'product-owner',
      note: 'Keep button height fixed on 360px screens',
    });

    // Cannot jump straight from needs_improvement -> approved without re-submitting to pending!
    expect(() =>
      applyApprovalDecision(needsImprovement, {
        nextStatus: 'approved',
        decidedBy: 'product-owner',
      }),
    ).toThrow(InvalidApprovalTransitionError);

    const resubmitted = applyApprovalDecision(needsImprovement, {
      nextStatus: 'pending',
      decidedBy: 'self-improvement-agent',
      note: 'Updated patch preserves 360px button height',
    });

    // Carbon R2 #2: Even when actors is omitted, approving without explicit isHumanApprover: true or with non-human ID MUST fail closed!
    expect(() =>
      applyApprovalDecision(resubmitted, {
        nextStatus: 'approved',
        decidedBy: 'product-owner',
      }),
    ).toThrow(SeparationOfPowersError);
    expect(() =>
      applyApprovalDecision(resubmitted, {
        nextStatus: 'approved',
        decidedBy: 'claude-agent',
        isHumanApprover: true,
      }),
    ).toThrow(SeparationOfPowersError);

    const approved = applyApprovalDecision(resubmitted, {
      nextStatus: 'approved',
      decidedBy: 'product-owner',
      isHumanApprover: true,
      note: 'Looks great, approved',
    });

    expect(approved.status).toBe('approved');
    expect(approved.history).toHaveLength(4);

    // Terminal approved state cannot transition further
    expect(() =>
      applyApprovalDecision(approved, {
        nextStatus: 'rejected',
        decidedBy: 'product-owner',
      }),
    ).toThrow(InvalidApprovalTransitionError);
  });

  it('enforces runtime separation of powers in applyApprovalDecision (blocks proposer/implementer self-approval and missing human/isolation flags)', () => {
    const urn = formatGraphUrn({
      scope: 'project',
      kind: 'Requirement',
      slug: 'Q64',
      version: '1',
    });

    const governedReport = buildApprovalReport({
      id: 'rep_gov_001',
      title: 'Governed Proposal',
      summary: 'Requires separated actors and human approval.',
      problem: 'Contrast ratio drifted.',
      rootCause: 'Missing dark mode override.',
      beforeAfterMetrics: [{ label: 'Contrast failures', before: 3, after: 0, improved: true }],
      remainingRisks: ['None'],
      affectedScreens: ['Settings'],
      codeDiffSummary: { filesChanged: 1, insertions: 10, deletions: 2, highlights: ['Fix token'] },
      impactGraphUrns: [urn],
      evidenceRefs: [{ id: 'ev_gov', kind: 'audit', summary: 'WCAG AA passed' }],
      actors: {
        proposerId: 'Agent-Proposer',
        implementerId: 'Agent-Worker-1',
        evaluatorId: 'Independent-Reviewer',
        isolatedWorkspace: true,
        independentReviewContext: true,
      },
    });

    // Proposer cannot approve (even with different case/whitespace)
    expect(() =>
      applyApprovalDecision(governedReport, {
        nextStatus: 'approved',
        decidedBy: '  agent-proposer ',
        isHumanApprover: true,
      }),
    ).toThrow(SeparationOfPowersError);

    // Implementer cannot approve (even with different case/whitespace)
    expect(() =>
      applyApprovalDecision(governedReport, {
        nextStatus: 'approved',
        decidedBy: 'AGENT-WORKER-1',
        isHumanApprover: true,
      }),
    ).toThrow(SeparationOfPowersError);

    // Omitting isHumanApprover FAILS CLOSED on governed reports
    expect(() =>
      applyApprovalDecision(governedReport, {
        nextStatus: 'approved',
        decidedBy: 'human-director',
      }),
    ).toThrow(SeparationOfPowersError);

    // Independent human approver with isHumanApprover: true succeeds
    const approved = applyApprovalDecision(governedReport, {
      nextStatus: 'approved',
      decidedBy: 'human-director',
      isHumanApprover: true,
    });
    expect(approved.status).toBe('approved');

    // Carbon R2 #2: Auto-tier actions (isolated_code_edit) still enforce human approval & non-human ID checks
    const autoTierReport = buildApprovalReport({
      id: 'rep_auto_001',
      title: 'Isolated Code Edit Proposal',
      summary: 'Isolated worktree fix.',
      problem: 'Small contrast gap.',
      rootCause: 'Token value.',
      beforeAfterMetrics: [{ label: 'Contrast', before: 4.1, after: 4.9, improved: true }],
      remainingRisks: ['None'],
      affectedScreens: ['Card'],
      codeDiffSummary: { filesChanged: 1, insertions: 2, deletions: 1, highlights: ['Fix token'] },
      impactGraphUrns: [urn],
      evidenceRefs: [{ id: 'ev_auto', kind: 'audit', summary: 'Passed' }],
      action: 'isolated_code_edit',
      actors: {
        proposerId: 'Agent-Proposer',
        implementerId: 'Agent-Worker-1',
        evaluatorId: 'Independent-Reviewer',
        isolatedWorkspace: true,
        independentReviewContext: true,
      },
    });
    expect(() =>
      applyApprovalDecision(autoTierReport, {
        nextStatus: 'approved',
        decidedBy: 'human-director',
      }),
    ).toThrow(SeparationOfPowersError);
    expect(() =>
      applyApprovalDecision(autoTierReport, {
        nextStatus: 'approved',
        decidedBy: 'codex-bot',
        isHumanApprover: true,
      }),
    ).toThrow(SeparationOfPowersError);
    const autoApproved = applyApprovalDecision(autoTierReport, {
      nextStatus: 'approved',
      decidedBy: 'human-director',
      isHumanApprover: true,
    });
    expect(autoApproved.status).toBe('approved');
  });

  it('enforces pre-flight tamper guard, post-flight rollback, runtime separation, and finite budget/iteration validation in SelfImprovementLoop', () => {
    const loop = new SelfImprovementLoop();

    // Non-finite / non-positive budgets and iterations rejected
    for (const badConfig of [
      { maxIterations: 0, maxBudgetUnits: 10, maxWallMs: 1000 },
      { maxIterations: -1, maxBudgetUnits: 10, maxWallMs: 1000 },
      { maxIterations: Number.POSITIVE_INFINITY, maxBudgetUnits: 10, maxWallMs: 1000 },
      { maxIterations: Number.NaN, maxBudgetUnits: 10, maxWallMs: 1000 },
      { maxIterations: 2, maxBudgetUnits: 0, maxWallMs: 1000 },
      { maxIterations: 2, maxBudgetUnits: Number.POSITIVE_INFINITY, maxWallMs: 1000 },
      { maxIterations: 2, maxBudgetUnits: 10, maxWallMs: 0 },
      { maxIterations: 2, maxBudgetUnits: 10, maxWallMs: Number.NaN },
    ]) {
      expect(() =>
        loop.run({
          config: {
            trigger: 'periodic',
            stopOnNoNewEvidence: true,
            ...badConfig,
          },
          telemetryEvents: [],
          failureStore: new FailureStore(),
        }),
      ).toThrow();
    }

    // Omitted stepRunner respects maxIterations cleanly across multiple recurring defects
    const multiDefectEvents: TelemetryEvent[] = ['d1', 'd1', 'd2', 'd2', 'd3', 'd3'].map(
      (defectKey, idx) => ({
        id: `evt_${idx}`,
        signalType: 'visual_regression',
        timestamp: '2026-12-06T10:00:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        defectKey,
        summary: `Failure ${defectKey}`,
      }),
    );
    const cappedScan = loop.run({
      config: {
        trigger: 'recurring-issue',
        maxIterations: 2,
        maxBudgetUnits: 10,
        maxWallMs: 10_000,
        stopOnNoNewEvidence: true,
      },
      telemetryEvents: multiDefectEvents,
      failureStore: new FailureStore(),
    });
    expect(cappedScan.defectsFound).toHaveLength(3);
    expect(cappedScan.iterationsExecuted).toBe(2);
    expect(cappedScan.stopReason).toBe('max_iterations');

    // Pre-flight tamper guard blocks BEFORE stepRunner ever runs
    let stepCalls = 0;
    expect(() =>
      loop.run({
        config: {
          trigger: 'on-change',
          maxIterations: 2,
          maxBudgetUnits: 10,
          maxWallMs: 10_000,
          stopOnNoNewEvidence: true,
        },
        telemetryEvents: [],
        failureStore: new FailureStore(),
        plannedTouchedPaths: ['packages/self-improvement/src/loop.ts'],
        stepRunner: () => {
          stepCalls += 1;
          return { budgetSpent: 1, evidenceFingerprint: 'ev-1' };
        },
      }),
    ).toThrow(GovernanceTamperError);
    expect(stepCalls).toBe(0);

    // Runtime separation of powers blocks BEFORE stepRunner executes
    let govStepCalls = 0;
    expect(() =>
      loop.run({
        config: {
          trigger: 'on-change',
          maxIterations: 2,
          maxBudgetUnits: 10,
          maxWallMs: 10_000,
          stopOnNoNewEvidence: true,
        },
        telemetryEvents: [],
        failureStore: new FailureStore(),
        actors: {
          proposerId: 'agent-x',
          implementerId: 'AGENT-X ',
          evaluatorId: 'reviewer-y',
          isolatedWorkspace: true,
          independentReviewContext: true,
        },
        stepRunner: () => {
          govStepCalls += 1;
          return { budgetSpent: 1, evidenceFingerprint: 'ev-1' };
        },
      }),
    ).toThrow(SeparationOfPowersError);
    expect(govStepCalls).toBe(0);

    // Post-flight tamper guard triggers rollback and rejects step
    let stepRolledBack = false;
    let loopRolledBack = false;
    expect(() =>
      loop.run({
        config: {
          trigger: 'on-change',
          maxIterations: 2,
          maxBudgetUnits: 10,
          maxWallMs: 10_000,
          stopOnNoNewEvidence: true,
        },
        telemetryEvents: [],
        failureStore: new FailureStore(),
        actors: {
          proposerId: 'agent-proposer',
          implementerId: 'agent-worker',
          evaluatorId: 'agent-reviewer',
          isolatedWorkspace: true,
          independentReviewContext: true,
        },
        onRollback: () => {
          loopRolledBack = true;
        },
        stepRunner: () => ({
          budgetSpent: 1,
          evidenceFingerprint: 'ev-tamper',
          touchedPaths: ['vitest.config.ts'],
          rollback: () => {
            stepRolledBack = true;
          },
        }),
      }),
    ).toThrow(GovernanceTamperError);
    expect(stepRolledBack).toBe(true);
    expect(loopRolledBack).toBe(true);
  });

  it('assigns deterministic content-hashed report IDs and preserves decided reports across re-scans and reordered defects (H1)', () => {
    const makeDefectEvents = (
      defectKey: string,
      summaryPrefix: string,
      scopeId = 'plugin-core',
    ): TelemetryEvent[] => [
      {
        id: `ev_${defectKey}_1`,
        signalType: 'visual_regression',
        timestamp: '2026-12-06T09:00:00Z',
        scopeId,
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        locale: 'ja-JP',
        componentId: 'Button',
        defectKey,
        summary: `${summaryPrefix} #1`,
      },
      {
        id: `ev_${defectKey}_2`,
        signalType: 'visual_regression',
        timestamp: '2026-12-06T09:05:00Z',
        scopeId,
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        locale: 'ja-JP',
        componentId: 'Button',
        defectKey,
        summary: `${summaryPrefix} #2`,
      },
    ];

    const firstScan = huntRecurringDefects(makeDefectEvents('button-wrap', 'Wrap overflow'), {
      nowIso: '2026-12-06T10:00:00Z',
    });
    expect(firstScan).toHaveLength(1);
    const wrapReport = firstScan[0]!.approvalReport;
    expect(wrapReport.id).toMatch(/^imp_defect_button-wrap_[a-f0-9]{8}$/);
    expect(wrapReport.contentHash).toBe(computeReportContentHash(wrapReport));
    expect(wrapReport.evidenceRefs[0]!.id).toMatch(/^ev_defect_button-wrap_[a-f0-9]{8}$/);

    // Feature direction discussion report also uses deterministic slug + hash ID
    const featEvents: TelemetryEvent[] = [
      {
        id: 'fe_1',
        signalType: 'edit_iteration',
        timestamp: '2026-12-06T09:00:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'info',
        outcome: 'partial',
        featureRequestKey: '3d-engine-viewer',
        summary: 'Add 3D engine viewer',
      },
      {
        id: 'fe_2',
        signalType: 'edit_iteration',
        timestamp: '2026-12-06T09:01:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'info',
        outcome: 'partial',
        featureRequestKey: '3d-engine-viewer',
        summary: 'Add 3D engine viewer again',
      },
    ];
    const featFindings = exploreFeatureCandidates(featEvents, { nowIso: '2026-12-06T10:00:00Z' });
    expect(featFindings[0]!.approvalReport?.id).toMatch(/^imp_feat_3d-engine-viewer_[a-f0-9]{8}$/);
    expect(featFindings[0]!.approvalReport?.evidenceRefs[0]!.id).toMatch(
      /^ev_feat_3d-engine-viewer_[a-f0-9]{8}$/,
    );

    // Approve button-wrap
    const approvedWrap = applyApprovalDecision(wrapReport, {
      nextStatus: 'approved',
      decidedBy: 'Aiko Tanaka',
      isHumanApprover: true,
      note: 'Approved wrap fix',
    });

    // Adding an alphabetically earlier defect ("aaa-new-defect") MUST NOT shift button-wrap's ID
    // and MUST NOT overwrite approvedWrap back to pending!
    const reorderedScan = huntRecurringDefects(
      [
        ...makeDefectEvents('aaa-new-defect', 'New defect'),
        ...makeDefectEvents('button-wrap', 'Wrap overflow'),
      ],
      { nowIso: '2026-12-06T11:00:00Z' },
    );
    expect(reorderedScan).toHaveLength(2);
    const aaaReport = reorderedScan.find((f) => f.clusterKey === 'aaa-new-defect')!.approvalReport;
    const rescannedWrap = reorderedScan.find((f) => f.clusterKey === 'button-wrap')!.approvalReport;
    expect(aaaReport.id).toMatch(/^imp_defect_aaa-new-defect_[a-f0-9]{8}$/);
    expect(rescannedWrap.id).toBe(wrapReport.id);

    const merged1 = mergeScannedApprovalReports([approvedWrap], [aaaReport, rescannedWrap]);
    expect(merged1.merged.size).toBe(2);
    expect(merged1.merged.get(approvedWrap.id)?.status).toBe('approved');
    expect(merged1.merged.get(approvedWrap.id)?.history).toHaveLength(1);
    expect(merged1.merged.get(aaaReport.id)?.status).toBe('pending');

    // If same base ID recurs after terminal decision WITH DIFFERENT contentHash, allocate
    // content-qualified ID while preserving the prior terminal report intact!
    const mutatedWrapScan = huntRecurringDefects(
      makeDefectEvents('button-wrap', 'Brand new root cause symptom'),
      { nowIso: '2026-12-06T12:00:00Z' },
    );
    const mutatedWrap = mutatedWrapScan[0]!.approvalReport;
    expect(mutatedWrap.id).toBe(approvedWrap.id);
    expect(mutatedWrap.contentHash).not.toBe(approvedWrap.contentHash);

    const merged2 = mergeScannedApprovalReports(merged1.merged, [mutatedWrap]);
    const expectedQualifiedId = `${mutatedWrap.id}_${mutatedWrap.contentHash!.slice(0, 8)}`;
    expect(merged2.merged.get(approvedWrap.id)?.status).toBe('approved');
    expect(merged2.merged.get(approvedWrap.id)?.history).toHaveLength(1);
    expect(merged2.merged.get(expectedQualifiedId)?.status).toBe('pending');
    expect(merged2.merged.get(expectedQualifiedId)?.contentHash).toBe(mutatedWrap.contentHash);

    // Non-terminal on_hold report is also NEVER overwritten on rescan
    const heldAaa = applyApprovalDecision(aaaReport, {
      nextStatus: 'on_hold',
      decidedBy: 'Claude Martin',
      note: 'Holding for review',
    });
    const merged3 = mergeScannedApprovalReports([heldAaa], [aaaReport]);
    expect(merged3.merged.get(aaaReport.id)?.status).toBe('on_hold');
    expect(merged3.merged.get(aaaReport.id)?.history).toHaveLength(1);
  });

  it('isolates untrusted defectKey/featureKey colliding with protected patterns without crashing scans (M10)', () => {
    const events: TelemetryEvent[] = [
      {
        id: 'gr_1',
        signalType: 'visual_regression',
        timestamp: '2026-12-06T09:00:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        defectKey: 'golden-ratio-spacing',
        summary: 'Golden ratio spacing mismatch #1',
      },
      {
        id: 'gr_2',
        signalType: 'visual_regression',
        timestamp: '2026-12-06T09:01:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        defectKey: 'golden-ratio-spacing',
        summary: 'Golden ratio spacing mismatch #2',
      },
      {
        id: 'norm_1',
        signalType: 'visual_regression',
        timestamp: '2026-12-06T09:02:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        componentId: 'Badge',
        defectKey: 'badge-line-height',
        summary: 'Badge line-height clip #1',
      },
      {
        id: 'norm_2',
        signalType: 'visual_regression',
        timestamp: '2026-12-06T09:03:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        componentId: 'Badge',
        defectKey: 'badge-line-height',
        summary: 'Badge line-height clip #2',
      },
      {
        id: 'feat_g1',
        signalType: 'edit_iteration',
        timestamp: '2026-12-06T09:04:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'info',
        outcome: 'partial',
        featureRequestKey: 'golden-grid-helper',
        summary: 'Add golden grid helper #1',
      },
      {
        id: 'feat_g2',
        signalType: 'edit_iteration',
        timestamp: '2026-12-06T09:05:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'info',
        outcome: 'partial',
        featureRequestKey: 'golden-grid-helper',
        summary: 'Add golden grid helper #2',
      },
    ];

    const findings = huntRecurringDefects(events);
    expect(findings).toHaveLength(2);
    const goldenFinding = findings.find((f) => f.clusterKey === 'golden-ratio-spacing')!;
    const badgeFinding = findings.find((f) => f.clusterKey === 'badge-line-height')!;
    expect(goldenFinding.blockedByGovernance).toBe(true);
    expect(goldenFinding.humanDiscussionRequired).toBe(true);
    expect(goldenFinding.isolatedPatchProposal.touchedPaths).toEqual([]);
    expect(goldenFinding.isolatedPatchProposal.blockedByGovernance).toBe(true);
    expect(goldenFinding.approvalReport.status).toBe('discussing');
    expect(goldenFinding.approvalReport.requiresDiscussion).toBe(true);

    // Sibling defect still gets scanned cleanly
    expect(badgeFinding.blockedByGovernance).toBeUndefined();
    expect(badgeFinding.isolatedPatchProposal.touchedPaths).toEqual([
      'packages/design-intelligence/src/components/Badge.ts',
    ]);

    const featureCandidates = exploreFeatureCandidates(events);
    const goldenFeature = featureCandidates.find((c) => c.featureKey === 'golden-grid-helper')!;
    expect(goldenFeature.blockedByGovernance).toBe(true);
    expect(goldenFeature.gate).toBe('discussion_required');
  });

  it('cryptographically binds all human-reviewed fields in computeReportContentHash (M11)', () => {
    const baseReport = buildApprovalReport({
      id: 'apr_m11_hash_binding',
      title: 'Fix CTA contrast',
      summary: 'Improve CTA button contrast ratio',
      problem: 'Low contrast on hover',
      rootCause: 'Token mismatch',
      beforeAfterMetrics: [{ label: 'Contrast', before: 3.8, after: 7.1, improved: true }],
      remainingRisks: ['Hover state slightly darker'],
      affectedScreens: ['Button'],
      codeDiffSummary: { filesChanged: 1, insertions: 4, deletions: 2, highlights: ['tokens.css'] },
      impactGraphUrns: ['urn:dss:design-system:DesignToken:color.primary@1.0.0'],
      evidenceRefs: [
        {
          id: 'ev_m11_1',
          kind: 'a11y-audit',
          summary: 'WCAG AA verified',
          artifactPath: 'reports/a11y.json',
          verifiedAt: '2026-12-06T10:00:00Z',
        },
      ],
      action: 'isolated_code_edit',
      actors: {
        proposerId: 'proposer-1',
        implementerId: 'implementer-1',
        evaluatorId: 'evaluator-1',
        isolatedWorkspace: true,
        independentReviewContext: true,
      },
    });

    const baseHash = computeReportContentHash(baseReport);
    expect(baseReport.contentHash).toBe(baseHash);

    // Mutating ANY of action, actors, beforeAfterMetrics, remainingRisks, or evidenceRefs MUST change contentHash
    expect(computeReportContentHash({ ...baseReport, action: 'major_feature_addition' })).not.toBe(
      baseHash,
    );
    expect(
      computeReportContentHash({
        ...baseReport,
        actors: { ...baseReport.actors!, implementerId: 'different-implementer' },
      }),
    ).not.toBe(baseHash);
    expect(
      computeReportContentHash({
        ...baseReport,
        beforeAfterMetrics: [{ label: 'Contrast', before: 3.8, after: 2.1, improved: false }],
      }),
    ).not.toBe(baseHash);
    expect(
      computeReportContentHash({
        ...baseReport,
        remainingRisks: ['Breaks checkout flow'],
      }),
    ).not.toBe(baseHash);
    expect(
      computeReportContentHash({
        ...baseReport,
        evidenceRefs: [{ id: 'ev_m11_tampered', kind: 'a11y-audit', summary: 'Fake evidence' }],
      }),
    ).not.toBe(baseHash);
  });

  it('scrubs PII and secret tokens from clusterKey and featureKey before deriving report.id (M13 L6)', () => {
    const rrn = '900101-1234567';
    const apiKey = 'sk-ant-api03-SECRETTOKEN1234567890';
    const defectEvents: TelemetryEvent[] = [
      {
        id: 'pii_d1',
        signalType: 'visual_regression',
        timestamp: '2026-12-06T10:00:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        defectKey: `user-${rrn}-key-${apiKey}`,
        summary: `Failure for ${rrn} with ${apiKey}`,
      },
      {
        id: 'pii_d2',
        signalType: 'visual_regression',
        timestamp: '2026-12-06T10:05:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'error',
        outcome: 'failure',
        defectKey: `user-${rrn}-key-${apiKey}`,
        summary: `Failure for ${rrn} with ${apiKey}`,
      },
    ];

    const defectFindings = huntRecurringDefects(defectEvents, { nowIso: '2026-12-06T10:10:00Z' });
    expect(defectFindings).toHaveLength(1);
    const defectReport = defectFindings[0]!.approvalReport;
    expect(defectReport.id).not.toContain('900101');
    expect(defectReport.id).not.toContain('1234567');
    expect(defectReport.id).not.toContain('sk-ant');
    expect(defectReport.id).not.toContain('secrettoken');
    expect(defectReport.title).not.toContain(rrn);
    expect(defectReport.title).not.toContain(apiKey);
    expect(defectReport.problem).not.toContain(rrn);
    expect(defectReport.problem).not.toContain(apiKey);

    const featEvents: TelemetryEvent[] = [
      {
        id: 'pii_f1',
        signalType: 'edit_iteration',
        timestamp: '2026-12-06T10:00:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'info',
        outcome: 'partial',
        featureRequestKey: `billing-${rrn}-${apiKey}`,
        summary: 'Feature request #1',
      },
      {
        id: 'pii_f2',
        signalType: 'edit_iteration',
        timestamp: '2026-12-06T10:05:00Z',
        scopeId: 'plugin-core',
        visibility: 'local-only',
        severity: 'info',
        outcome: 'partial',
        featureRequestKey: `billing-${rrn}-${apiKey}`,
        summary: 'Feature request #2',
      },
    ];

    const featCandidates = exploreFeatureCandidates(featEvents, { nowIso: '2026-12-06T10:10:00Z' });
    expect(featCandidates).toHaveLength(1);
    const featReport = featCandidates[0]!.approvalReport!;
    expect(featReport).toBeTruthy();
    expect(featReport.id).not.toContain('900101');
    expect(featReport.id).not.toContain('1234567');
    expect(featReport.id).not.toContain('sk-ant');
    expect(featReport.title).not.toContain(rrn);
    expect(featReport.title).not.toContain(apiKey);
  });
});

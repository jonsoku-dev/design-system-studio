import { describe, expect, it } from 'vitest';
import { FailureStore, formatGraphUrn } from '@dss/core-graph';
import {
  applyApprovalDecision,
  buildApprovalReport,
  checkPriorFailures,
  exploreFeatureCandidates,
  huntRecurringDefects,
  InvalidApprovalTransitionError,
  renderApprovalReportMarkdown,
  SelfImprovementLoop,
  type TelemetryEvent,
} from '@dss/self-improvement';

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
    const approved = applyApprovalDecision(resubmitted, {
      nextStatus: 'approved',
      decidedBy: 'product-owner',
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
});

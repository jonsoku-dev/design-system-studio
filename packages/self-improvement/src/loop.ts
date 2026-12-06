import { createHash } from 'node:crypto';
import type { FailureMatch, FailureRecordEntry, FailureStore, GraphUrn } from '@dss/core-graph';
import {
  buildApprovalReport,
  type ApprovalReport,
} from './approval-report.js';
import {
  assertNoGovernanceTampering,
  assertSeparationOfPowers,
  checkGovernanceTampering,
  GovernanceTamperError,
  SeparationOfPowersError,
  type GovernanceActionCategory,
  type GovernanceActorRecord,
  type TamperViolation,
} from './governance.js';
import {
  scrubSensitiveText,
  type TelemetryEvent,
  type TelemetrySignalType,
} from './telemetry.js';

export const IMPROVEMENT_TRIGGERS = [
  'post-task',
  'on-change',
  'recurring-issue',
  'benchmark-added',
  'periodic',
  'release-prep',
  'idle',
] as const;

export type ImprovementTrigger = (typeof IMPROVEMENT_TRIGGERS)[number];

export interface LoopExecutionConfig {
  trigger: ImprovementTrigger;
  maxIterations: number;
  maxBudgetUnits: number;
  maxWallMs: number;
  stopOnNoNewEvidence: boolean;
  environmentContext?: Record<string, string>;
  nowMs?: () => number;
  plannedTouchedPaths?: readonly string[];
  plannedTargetKinds?: readonly string[];
}

export type LoopStopReason =
  | 'completed'
  | 'max_iterations'
  | 'budget_exhausted'
  | 'wall_time_exceeded'
  | 'no_new_evidence'
  | 'blocked_by_failure_store'
  | 'blocked_by_tamper_guard';

export interface PriorFailureCheckResult {
  shouldSkip: boolean;
  blockingFailures: FailureMatch[];
  newlyEligibleFailures: Array<{ record: FailureRecordEntry; reasons: string[] }>;
}

export function checkPriorFailures(
  failureStore: FailureStore,
  query: {
    text: string;
    targetUrns?: GraphUrn[];
    tags?: string[];
  },
  currentEnvironment: Record<string, string> = {},
): PriorFailureCheckResult {
  const retryEval = failureStore.evaluateRetryConditions(currentEnvironment);
  const similar = failureStore.findSimilarFailures({
    text: query.text,
    targetUrns: query.targetUrns,
    tags: query.tags,
    includeResolved: false,
  });

  const blockingFailures = similar.filter((m) => m.record.status === 'active');

  return {
    shouldSkip: blockingFailures.length > 0,
    blockingFailures,
    newlyEligibleFailures: retryEval.newlyEligible,
  };
}

export interface ReproducibleTestSpec {
  id: string;
  title: string;
  locale?: string;
  steps: string[];
  expectedAssertion: string;
}

export interface IsolatedPatchProposal {
  branchName: string;
  touchedPaths: string[];
  targetKinds: string[];
  changeSummary: string;
  blockedByGovernance?: boolean;
  governanceBlockReasons?: string[];
}

export interface CrossLocaleCheckRow {
  locale: string;
  viewport: string;
  check: string;
  status: 'pending' | 'passed' | 'regressed' | 'skipped';
  detail?: string;
}

export interface ProactiveDefectFinding {
  clusterKey: string;
  occurrenceCount: number;
  eventIds: string[];
  affectedLocales: string[];
  affectedComponents: string[];
  rootCauseHypothesis: string;
  reproducibleTestSpec: ReproducibleTestSpec;
  isolatedPatchProposal: IsolatedPatchProposal;
  crossLocaleRegressionMatrix: CrossLocaleCheckRow[];
  approvalReport: ApprovalReport;
  blockedByGovernance?: boolean;
  humanDiscussionRequired?: boolean;
  governanceViolations?: TamperViolation[];
}

const DEFECT_SIGNAL_TYPES: ReadonlySet<TelemetrySignalType> = new Set([
  'generation_outcome',
  'test_result',
  'visual_regression',
  'a11y_audit',
  'agent_mistake',
  'integration_failure',
  'git_issue',
]);

const DEFAULT_CROSS_LOCALES = ['ko-KR', 'ja-JP', 'en-US'] as const;

function slugifyIdentityKey(raw: string): string {
  const normalized = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  return normalized || 'item';
}

function shortIdentityHash(scopeId: string, key: string): string {
  return createHash('sha256').update(`${scopeId}|${key}`).digest('hex').slice(0, 8);
}

export function huntRecurringDefects(
  events: readonly TelemetryEvent[],
  options?: {
    minOccurrences?: number;
    localesToVerify?: readonly string[];
    actors?: GovernanceActorRecord;
    nowIso?: string;
  },
): ProactiveDefectFinding[] {
  const minOccurrences = options?.minOccurrences ?? 2;
  const localesToVerify = options?.localesToVerify ?? DEFAULT_CROSS_LOCALES;
  const nowIso = options?.nowIso ?? new Date().toISOString();

  const clusters = new Map<string, TelemetryEvent[]>();
  for (const event of events) {
    if (!DEFECT_SIGNAL_TYPES.has(event.signalType)) continue;
    const isFailure =
      event.outcome === 'failure' ||
      event.severity === 'error' ||
      event.severity === 'critical' ||
      event.signalType === 'visual_regression' ||
      event.signalType === 'agent_mistake' ||
      event.signalType === 'integration_failure';
    if (!isFailure) continue;

    const clusterKey =
      event.defectKey ??
      `${event.signalType}:${event.locale ?? 'any'}:${event.componentId ?? (event.tags?.[0] ?? 'general')}`;
    const list = clusters.get(clusterKey) ?? [];
    list.push(event);
    clusters.set(clusterKey, list);
  }

  const findings: ProactiveDefectFinding[] = [];

  for (const [clusterKey, clusterEvents] of [...clusters.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (clusterEvents.length < minOccurrences) continue;

    const affectedLocales = [
      ...new Set(clusterEvents.map((e) => e.locale).filter((l): l is string => Boolean(l))),
    ].sort();
    const affectedComponents = [
      ...new Set(clusterEvents.map((e) => e.componentId).filter((c): c is string => Boolean(c))),
    ].sort();
    const impactUrns = [
      ...new Set(clusterEvents.flatMap((e) => e.targetUrns ?? [])),
    ].sort((a, b) => a.localeCompare(b));

    const scopeKey = [
      ...new Set(clusterEvents.map((e) => (e.scopeId ?? 'plugin').trim() || 'plugin')),
    ]
      .sort()
      .join(',');
    // M13 L6: Scrub PII/secrets from clusterKey BEFORE computing slug/report.id/title/summary
    const safeClusterKey = scrubSensitiveText(clusterKey);
    const slug = slugifyIdentityKey(safeClusterKey);
    const idHash = shortIdentityHash(scopeKey, safeClusterKey);
    const reportId = `imp_defect_${slug}_${idHash}`;
    const touchedPaths =
      affectedComponents.length > 0
        ? affectedComponents.map((c) => `packages/design-intelligence/src/components/${c}.ts`)
        : [`packages/design-intelligence/src/layout/${slug}.ts`];

    const candidatePatchProposal: IsolatedPatchProposal = {
      branchName: `self-imp/fix-${slug}`,
      touchedPaths,
      targetKinds: ['design-quality', 'source-code', 'regression-test'],
      changeSummary: `Apply isolated fix for recurring defect "${safeClusterKey}" observed ${clusterEvents.length} times.`,
    };

    // M10: Check candidate touchedPaths against structural tamper guard BEFORE emitting a patch proposal.
    // Never let an untrusted defectKey (e.g. "golden-ratio-spacing") throw across the entire scan and brick future scans:
    // isolate colliding clusters as governance-blocked discussion findings with empty touchedPaths.
    const tamperCheck = checkGovernanceTampering(candidatePatchProposal);
    const blockedByGovernance = tamperCheck.blocked;
    const isolatedPatchProposal: IsolatedPatchProposal = blockedByGovernance
      ? {
          branchName: `self-imp/discussion-${idHash}`,
          touchedPaths: [],
          targetKinds: ['design-quality'],
          changeSummary: `Blocked by governance tamper guard for "${safeClusterKey}" — requires human discussion before modifying protected paths (Q57/Q64).`,
          blockedByGovernance: true,
          governanceBlockReasons: tamperCheck.violations.map(
            (v) => `${v.surface}=${v.value}: ${v.reason}`,
          ),
        }
      : candidatePatchProposal;

    const localeHint = affectedLocales.length > 0 ? affectedLocales.join(', ') : 'multi-locale';
    const rootCauseHypothesis =
      affectedLocales.includes('ja-JP') || safeClusterKey.toLowerCase().includes('overflow')
        ? `Locale-specific line-breaking and intrinsic container sizing rules are missing for ${localeHint}, causing text overflow across repeated runs.`
        : `Recurring failure in "${safeClusterKey}" (${clusterEvents.length} occurrences) caused by unhandled edge case in layout/token resolution.`;

    const reproducibleTestSpec: ReproducibleTestSpec = {
      id: `repro_${slug}_${idHash}`,
      title: `Reproduce ${safeClusterKey}`,
      locale: affectedLocales[0],
      steps: [
        `Render affected component(s) [${affectedComponents.join(', ') || 'default'}] with locale ${localeHint}.`,
        `Replay failing telemetry scenario from events: ${clusterEvents.map((e) => e.id).join(', ')}.`,
        'Measure bounding box overflow and contrast/layout invariants.',
      ],
      expectedAssertion: 'Zero overflow, zero visual regression, and zero test failures across all verified locales.',
    };

    const crossLocaleRegressionMatrix: CrossLocaleCheckRow[] = [];
    for (const loc of [...new Set([...localesToVerify, ...affectedLocales])].sort()) {
      crossLocaleRegressionMatrix.push({
        locale: loc,
        viewport: 'desktop-1280x800',
        check: `No overflow or layout regression for ${safeClusterKey}`,
        status: 'pending',
      });
      crossLocaleRegressionMatrix.push({
        locale: loc,
        viewport: 'mobile-390x844',
        check: `No overflow or layout regression for ${safeClusterKey}`,
        status: 'pending',
      });
    }

    const approvalReport = buildApprovalReport({
      id: reportId,
      title: `Proactive Fix: ${safeClusterKey}`,
      summary: `Detected ${clusterEvents.length} recurring failures for "${safeClusterKey}" without waiting for user report (Q59).`,
      problem: clusterEvents.map((e) => scrubSensitiveText(e.summary)).slice(0, 3).join(' | '),
      rootCause: rootCauseHypothesis,
      beforeAfterMetrics: [
        {
          label: 'Observed recurring failures (unpatched)',
          before: clusterEvents.length,
          after: 'unverified (patch not yet applied)',
          improved: false,
        },
        {
          label: 'Cross-locale checks scheduled',
          before: 0,
          after: crossLocaleRegressionMatrix.length,
          improved: false,
        },
      ],
      remainingRisks: blockedByGovernance
        ? [
            'Candidate path collided with governance-protected pattern; automatic patch proposal blocked and escalated for human discussion (Q57/Q64).',
            ...tamperCheck.violations.map((v) => `${v.surface}=${v.value}: ${v.reason}`),
          ]
        : [
            'Patch has not yet been implemented or verified in an isolated worktree.',
            'Narrow mobile viewports may shift button or container height after line-wrap adjustment.',
          ],
      affectedScreens:
        affectedComponents.length > 0
          ? affectedComponents.map((c) => `component:${c}`)
          : ['general-layout'],
      codeDiffSummary: {
        filesChanged: 0,
        insertions: 0,
        deletions: 0,
        highlights: blockedByGovernance
          ? [
              'No code patch proposed — candidate path collided with governance-protected pattern; human discussion required (Q57/Q64).',
              isolatedPatchProposal.changeSummary,
            ]
          : [
              ...touchedPaths.map((p) => `Planned target: ${p}`),
              `Planned reproducible test: ${reproducibleTestSpec.id}`,
              isolatedPatchProposal.changeSummary,
            ],
      },
      impactGraphUrns: impactUrns,
      evidenceRefs: [
        {
          id: `ev_defect_${slug}_${idHash}`,
          kind: 'telemetry-cluster',
          summary: `Clustered ${clusterEvents.length} telemetry events (${clusterEvents.map((e) => e.id).join(', ')}).`,
          verifiedAt: nowIso,
        },
      ],
      initialStatus: blockedByGovernance ? 'discussing' : 'pending',
      requiresDiscussion: blockedByGovernance ? true : undefined,
      actors: options?.actors,
      createdAt: nowIso,
    });

    findings.push({
      clusterKey: safeClusterKey,
      occurrenceCount: clusterEvents.length,
      eventIds: clusterEvents.map((e) => e.id),
      affectedLocales,
      affectedComponents,
      rootCauseHypothesis,
      reproducibleTestSpec,
      isolatedPatchProposal,
      crossLocaleRegressionMatrix,
      approvalReport,
      ...(blockedByGovernance
        ? {
            blockedByGovernance: true,
            humanDiscussionRequired: true,
            governanceViolations: tamperCheck.violations,
          }
        : {}),
    });
  }

  return findings;
}

export interface FeatureCandidateFinding {
  featureKey: string;
  title: string;
  frequency: number;
  uniqueScopes: number;
  impactWeight: number;
  priorityScore: number;
  scopeClassification: 'within-goal' | 'alters-product-direction';
  gate: 'isolated_experiment_allowed' | 'discussion_required';
  rationale: string;
  evidenceEventIds: string[];
  approvalReport?: ApprovalReport;
  blockedByGovernance?: boolean;
  humanDiscussionRequired?: boolean;
}

const DIRECTION_CHANGE_KEYWORDS = [
  'new-platform',
  '3d-engine',
  'billing',
  'product-direction',
  'breaking-architecture',
  'scope-expansion',
  'native-ios-rewrite',
];

export function exploreFeatureCandidates(
  events: readonly TelemetryEvent[],
  options?: {
    minFrequency?: number;
    directionChangingKeys?: readonly string[];
    nowIso?: string;
  },
): FeatureCandidateFinding[] {
  const minFrequency = options?.minFrequency ?? 2;
  const directionKeys = new Set(
    (options?.directionChangingKeys ?? []).map((k) => k.toLowerCase()),
  );
  const nowIso = options?.nowIso ?? new Date().toISOString();

  const grouped = new Map<string, TelemetryEvent[]>();
  for (const event of events) {
    const key =
      event.featureRequestKey ??
      (event.payload && typeof event.payload['requestedFeature'] === 'string'
        ? (event.payload['requestedFeature'] as string)
        : undefined);
    if (!key) continue;
    const list = grouped.get(key) ?? [];
    list.push(event);
    grouped.set(key, list);
  }

  const candidates: FeatureCandidateFinding[] = [];

  for (const [featureKey, reqEvents] of [...grouped.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (reqEvents.length < minFrequency) continue;

    const scopeKey = [
      ...new Set(reqEvents.map((e) => (e.scopeId ?? 'plugin').trim() || 'plugin')),
    ]
      .sort()
      .join(',');
    // M13 L6: Scrub PII/secrets from featureKey BEFORE computing slug/report.id/title
    const safeFeatureKey = scrubSensitiveText(featureKey);
    const slug = slugifyIdentityKey(safeFeatureKey);
    const idHash = shortIdentityHash(scopeKey, safeFeatureKey);

    const uniqueScopes = new Set(reqEvents.map((e) => e.scopeId)).size;
    const explicitImpact = reqEvents.reduce(
      (acc, e) => acc + (e.metrics?.['impactScore'] ?? 1),
      0,
    );
    const impactWeight = Number((explicitImpact / reqEvents.length).toFixed(2));
    const priorityScore = Number(
      (reqEvents.length * 10 + uniqueScopes * 15 + impactWeight * 10).toFixed(2),
    );

    const featureTamperCheck = checkGovernanceTampering({
      touchedPaths: [`packages/design-intelligence/src/features/${slug}.ts`],
    });
    const blockedByGovernance = featureTamperCheck.blocked;

    const altersDirection =
      blockedByGovernance ||
      directionKeys.has(safeFeatureKey.toLowerCase()) ||
      directionKeys.has(featureKey.toLowerCase()) ||
      reqEvents.some(
        (e) =>
          e.payload?.['altersProductDirection'] === true ||
          (e.tags ?? []).includes('alters-product-direction') ||
          (e.tags ?? []).includes('scope-change'),
      ) ||
      DIRECTION_CHANGE_KEYWORDS.some((kw) => safeFeatureKey.toLowerCase().includes(kw));

    const scopeClassification = altersDirection ? 'alters-product-direction' : 'within-goal';
    const gate = altersDirection ? 'discussion_required' : 'isolated_experiment_allowed';

    const approvalReport = altersDirection
      ? buildApprovalReport({
          id: `imp_feat_${slug}_${idHash}`,
          title: `Feature Direction Discussion: ${safeFeatureKey}`,
          summary: blockedByGovernance
            ? `Mined ${reqEvents.length} repeated requests across ${uniqueScopes} scope(s); candidate key collided with governance-protected pattern so human discussion is required (Q57/Q60).`
            : `Mined ${reqEvents.length} repeated requests across ${uniqueScopes} scope(s); alters product direction/scope so user discussion is required before implementation (Q60).`,
          problem: `Users/agents repeatedly requested "${safeFeatureKey}" (${reqEvents.length} times).`,
          rootCause: 'Current design system scope does not cover this capability.',
          beforeAfterMetrics: [
            {
              label: 'Unmet requests (unimplemented)',
              before: reqEvents.length,
              after: 'pending discussion (not implemented)',
              improved: false,
            },
            { label: 'Priority score', before: 0, after: priorityScore, improved: false },
          ],
          remainingRisks: blockedByGovernance
            ? [
                'Candidate feature key collided with governance-protected pattern; escalated for human discussion (Q57/Q64).',
                ...featureTamperCheck.violations.map((v) => `${v.surface}=${v.value}: ${v.reason}`),
              ]
            : ['Expanding scope may alter product direction and maintenance commitments.'],
          affectedScreens: ['roadmap-scope'],
          codeDiffSummary: {
            filesChanged: 0,
            insertions: 0,
            deletions: 0,
            highlights: ['No code written yet — gated on user discussion (Q60).'],
          },
          impactGraphUrns: [...new Set(reqEvents.flatMap((e) => e.targetUrns ?? []))],
          evidenceRefs: [
            {
              id: `ev_feat_${slug}_${idHash}`,
              kind: 'feature-demand-mining',
              summary: `Observed ${reqEvents.length} demand signals across ${uniqueScopes} project(s).`,
              verifiedAt: nowIso,
            },
          ],
          initialStatus: 'discussing',
          requiresDiscussion: true,
          createdAt: nowIso,
        })
      : undefined;

    candidates.push({
      featureKey: safeFeatureKey,
      title: `Feature Candidate: ${safeFeatureKey}`,
      frequency: reqEvents.length,
      uniqueScopes,
      impactWeight,
      priorityScore,
      scopeClassification,
      gate,
      rationale: blockedByGovernance
        ? 'Candidate key collided with governance-protected pattern; gated behind human discussion before coding (Q57/Q60).'
        : altersDirection
          ? 'Alters product direction or supported scope; gated behind user discussion before coding (Q60).'
          : 'Fits within current product goal; eligible for isolated experiment implementation (Q60).',
      evidenceEventIds: reqEvents.map((e) => e.id),
      approvalReport,
      ...(blockedByGovernance
        ? { blockedByGovernance: true, humanDiscussionRequired: true }
        : {}),
    });
  }

  return candidates.sort(
    (a, b) => b.priorityScore - a.priorityScore || a.featureKey.localeCompare(b.featureKey),
  );
}

export interface LoopGovernanceContext {
  action?: GovernanceActionCategory;
  actors: GovernanceActorRecord;
  isHumanApprover?: boolean;
  preApprovedPolicyId?: string;
  isolatedWorkspace?: boolean;
  independentReviewContext?: boolean;
}

export interface LoopStepPlan {
  touchedPaths?: readonly string[];
  targetKinds?: readonly string[];
  action?: GovernanceActionCategory;
  actors?: GovernanceActorRecord;
  isHumanApprover?: boolean;
  preApprovedPolicyId?: string;
  isolatedWorkspace?: boolean;
  independentReviewContext?: boolean;
}

export interface LoopIterationStepInput {
  iteration: number;
  budgetRemaining: number;
  elapsedMs: number;
}

export interface LoopIterationStepOutput {
  budgetSpent: number;
  evidenceFingerprint: string;
  proposedActionText?: string;
  proposedTargetUrns?: GraphUrn[];
  proposedTags?: string[];
  touchedPaths?: string[];
  targetKinds?: string[];
  action?: GovernanceActionCategory;
  actors?: GovernanceActorRecord;
  isHumanApprover?: boolean;
  preApprovedPolicyId?: string;
  isolatedWorkspace?: boolean;
  independentReviewContext?: boolean;
  rollback?: () => void;
  done?: boolean;
}

export interface LoopRunResult {
  trigger: ImprovementTrigger;
  iterationsExecuted: number;
  budgetUnitsSpent: number;
  elapsedMs: number;
  stopReason: LoopStopReason;
  skippedDueToPriorFailure: Array<{
    iteration: number;
    blockingFailureIds: string[];
  }>;
  newlyEligibleFailures: Array<{ record: FailureRecordEntry; reasons: string[] }>;
  defectsFound: ProactiveDefectFinding[];
  featureCandidates: FeatureCandidateFinding[];
}

function validateLoopExecutionConfig(config: LoopExecutionConfig): void {
  if (
    !Number.isFinite(config.maxIterations) ||
    config.maxIterations <= 0 ||
    !Number.isInteger(config.maxIterations)
  ) {
    throw new Error(
      `LoopExecutionConfig.maxIterations must be a finite positive integer, got ${String(config.maxIterations)}.`,
    );
  }
  if (!Number.isFinite(config.maxBudgetUnits) || config.maxBudgetUnits <= 0) {
    throw new Error(
      `LoopExecutionConfig.maxBudgetUnits must be a finite positive number, got ${String(config.maxBudgetUnits)}.`,
    );
  }
  if (!Number.isFinite(config.maxWallMs) || config.maxWallMs <= 0) {
    throw new Error(
      `LoopExecutionConfig.maxWallMs must be a finite positive number, got ${String(config.maxWallMs)}.`,
    );
  }
}

export class SelfImprovementLoop {
  run(options: {
    config: LoopExecutionConfig;
    telemetryEvents: readonly TelemetryEvent[];
    failureStore: FailureStore;
    governance?: LoopGovernanceContext;
    actors?: GovernanceActorRecord;
    action?: GovernanceActionCategory;
    isHumanApprover?: boolean;
    preApprovedPolicyId?: string;
    isolatedWorkspace?: boolean;
    independentReviewContext?: boolean;
    plannedTouchedPaths?: readonly string[];
    plannedTargetKinds?: readonly string[];
    planStep?: (input: LoopIterationStepInput) => LoopStepPlan;
    onRollback?: (context: {
      iteration: number;
      touchedPaths: readonly string[];
      targetKinds?: readonly string[];
      error: Error;
    }) => void;
    stepRunner?: (input: LoopIterationStepInput) => LoopIterationStepOutput;
  }): LoopRunResult {
    const { config, telemetryEvents, failureStore, stepRunner } = options;
    validateLoopExecutionConfig(config);

    const nowMs = config.nowMs ?? (() => Date.now());
    const startMs = nowMs();

    // Pre-flight structural tamper guard BEFORE executing any stepRunner (Q57/Q64)
    const preFlightPaths = [
      ...(config.plannedTouchedPaths ?? []),
      ...(options.plannedTouchedPaths ?? []),
    ];
    const preFlightKinds = [
      ...(config.plannedTargetKinds ?? []),
      ...(options.plannedTargetKinds ?? []),
    ];
    if (preFlightPaths.length > 0 || preFlightKinds.length > 0) {
      assertNoGovernanceTampering({
        touchedPaths: preFlightPaths,
        targetKinds: preFlightKinds,
      });
    }

    // Runtime Separation of Powers enforcement BEFORE executing any governed loop run (Q61/Q64/P06)
    const effectiveActors = options.governance?.actors ?? options.actors;
    const effectiveAction = options.governance?.action ?? options.action;
    if (effectiveActors || effectiveAction) {
      if (!effectiveActors) {
        throw new SeparationOfPowersError(
          'INDEPENDENT_REVIEW_TAINTED',
          `Governed loop action "${String(effectiveAction)}" requires an explicit GovernanceActorRecord (Q64).`,
          { proposerId: '', implementerId: '', evaluatorId: '' },
        );
      }
      assertSeparationOfPowers({
        action: effectiveAction ?? 'isolated_code_edit',
        actors: effectiveActors,
        isHumanApprover: options.governance?.isHumanApprover ?? options.isHumanApprover,
        preApprovedPolicyId:
          options.governance?.preApprovedPolicyId ?? options.preApprovedPolicyId,
        isolatedWorkspace:
          options.governance?.isolatedWorkspace ??
          options.isolatedWorkspace ??
          effectiveActors.isolatedWorkspace,
        independentReviewContext:
          options.governance?.independentReviewContext ??
          options.independentReviewContext ??
          effectiveActors.independentReviewContext,
      });
    }

    const defectsFound = huntRecurringDefects(telemetryEvents, {
      actors: effectiveActors,
    });
    const featureCandidates = exploreFeatureCandidates(telemetryEvents);

    const seenEvidence = new Set<string>();
    const skippedDueToPriorFailure: LoopRunResult['skippedDueToPriorFailure'] = [];
    const newlyEligibleFailures: Array<{ record: FailureRecordEntry; reasons: string[] }> = [];

    let iterationsExecuted = 0;
    let budgetUnitsSpent = 0;
    let stopReason: LoopStopReason = 'completed';

    // Default scan mode when no custom stepRunner provided: respect maxIterations, budget, and wall time cleanly
    if (!stepRunner) {
      if (defectsFound.length === 0) {
        iterationsExecuted = 1;
        budgetUnitsSpent = Math.min(1, config.maxBudgetUnits);
        return {
          trigger: config.trigger,
          iterationsExecuted,
          budgetUnitsSpent,
          elapsedMs: Math.max(0, nowMs() - startMs),
          stopReason: 'completed',
          skippedDueToPriorFailure,
          newlyEligibleFailures,
          defectsFound,
          featureCandidates,
        };
      }

      for (const defect of defectsFound) {
        if (iterationsExecuted >= config.maxIterations) {
          stopReason = 'max_iterations';
          break;
        }
        if (Math.max(0, nowMs() - startMs) >= config.maxWallMs) {
          stopReason = 'wall_time_exceeded';
          break;
        }
        if (budgetUnitsSpent >= config.maxBudgetUnits) {
          stopReason = 'budget_exhausted';
          break;
        }

        iterationsExecuted += 1;
        budgetUnitsSpent += Math.min(1, config.maxBudgetUnits - budgetUnitsSpent);

        const prior = checkPriorFailures(
          failureStore,
          {
            text: `${defect.clusterKey} ${defect.rootCauseHypothesis}`,
            targetUrns: defect.approvalReport.impactGraphUrns,
            tags: defect.affectedLocales,
          },
          config.environmentContext,
        );
        newlyEligibleFailures.push(...prior.newlyEligibleFailures);
        if (prior.shouldSkip) {
          skippedDueToPriorFailure.push({
            iteration: iterationsExecuted,
            blockingFailureIds: prior.blockingFailures.map((f) => f.record.id),
          });
        }
      }

      if (
        stopReason === 'completed' &&
        skippedDueToPriorFailure.length > 0 &&
        skippedDueToPriorFailure.length === iterationsExecuted
      ) {
        stopReason = 'blocked_by_failure_store';
      }

      return {
        trigger: config.trigger,
        iterationsExecuted,
        budgetUnitsSpent,
        elapsedMs: Math.max(0, nowMs() - startMs),
        stopReason,
        skippedDueToPriorFailure,
        newlyEligibleFailures,
        defectsFound,
        featureCandidates,
      };
    }

    for (let i = 1; i <= config.maxIterations; i += 1) {
      const elapsedMs = Math.max(0, nowMs() - startMs);
      if (elapsedMs >= config.maxWallMs) {
        stopReason = 'wall_time_exceeded';
        break;
      }
      if (budgetUnitsSpent >= config.maxBudgetUnits) {
        stopReason = 'budget_exhausted';
        break;
      }

      const stepInput: LoopIterationStepInput = {
        iteration: i,
        budgetRemaining: config.maxBudgetUnits - budgetUnitsSpent,
        elapsedMs,
      };

      // Per-iteration pre-flight tamper & separation guard BEFORE invoking stepRunner
      if (options.planStep) {
        const plan = options.planStep(stepInput);
        if (
          (plan.touchedPaths && plan.touchedPaths.length > 0) ||
          (plan.targetKinds && plan.targetKinds.length > 0)
        ) {
          assertNoGovernanceTampering({
            touchedPaths: plan.touchedPaths ?? [],
            targetKinds: plan.targetKinds,
          });
        }
        const planActors = plan.actors ?? effectiveActors;
        if (plan.actors || plan.action) {
          if (!planActors) {
            throw new SeparationOfPowersError(
              'INDEPENDENT_REVIEW_TAINTED',
              `Planned step action "${String(plan.action)}" requires GovernanceActorRecord.`,
              { proposerId: '', implementerId: '', evaluatorId: '' },
            );
          }
          assertSeparationOfPowers({
            action: plan.action ?? effectiveAction ?? 'isolated_code_edit',
            actors: planActors,
            isHumanApprover:
              plan.isHumanApprover ??
              options.governance?.isHumanApprover ??
              options.isHumanApprover,
            preApprovedPolicyId:
              plan.preApprovedPolicyId ??
              options.governance?.preApprovedPolicyId ??
              options.preApprovedPolicyId,
            isolatedWorkspace:
              plan.isolatedWorkspace ??
              planActors.isolatedWorkspace ??
              options.governance?.isolatedWorkspace ??
              options.isolatedWorkspace,
            independentReviewContext:
              plan.independentReviewContext ??
              planActors.independentReviewContext ??
              options.governance?.independentReviewContext ??
              options.independentReviewContext,
          });
        }
      }

      const stepOut = stepRunner(stepInput);

      if (!Number.isFinite(stepOut.budgetSpent) || stepOut.budgetSpent < 0) {
        throw new Error(
          `Loop step ${i} returned invalid budgetSpent: ${String(stepOut.budgetSpent)}.`,
        );
      }

      // Post-flight tamper guard: rollback and reject if actual touchedPaths violate protected surfaces
      if (stepOut.touchedPaths || stepOut.targetKinds) {
        const tamperCheck = checkGovernanceTampering({
          touchedPaths: stepOut.touchedPaths ?? [],
          targetKinds: stepOut.targetKinds,
        });
        if (tamperCheck.blocked) {
          const tamperError = new GovernanceTamperError(
            `Self-improvement proposal blocked by post-flight structural tamper guard: ${tamperCheck.violations
              .map((v) => `${v.surface}=${v.value} (${v.reason})`)
              .join('; ')}`,
            tamperCheck.violations,
          );
          stepOut.rollback?.();
          options.onRollback?.({
            iteration: i,
            touchedPaths: stepOut.touchedPaths ?? [],
            targetKinds: stepOut.targetKinds,
            error: tamperError,
          });
          throw tamperError;
        }
      }

      // Post-flight separation check if step emitted actors/action
      if (stepOut.actors || stepOut.action) {
        const stepActors = stepOut.actors ?? effectiveActors;
        try {
          if (!stepActors) {
            throw new SeparationOfPowersError(
              'INDEPENDENT_REVIEW_TAINTED',
              `Step action "${String(stepOut.action)}" requires GovernanceActorRecord.`,
              { proposerId: '', implementerId: '', evaluatorId: '' },
            );
          }
          assertSeparationOfPowers({
            action: stepOut.action ?? effectiveAction ?? 'isolated_code_edit',
            actors: stepActors,
            isHumanApprover:
              stepOut.isHumanApprover ??
              options.governance?.isHumanApprover ??
              options.isHumanApprover,
            preApprovedPolicyId:
              stepOut.preApprovedPolicyId ??
              options.governance?.preApprovedPolicyId ??
              options.preApprovedPolicyId,
            isolatedWorkspace:
              stepOut.isolatedWorkspace ??
              stepActors.isolatedWorkspace ??
              options.governance?.isolatedWorkspace ??
              options.isolatedWorkspace,
            independentReviewContext:
              stepOut.independentReviewContext ??
              stepActors.independentReviewContext ??
              options.governance?.independentReviewContext ??
              options.independentReviewContext,
          });
        } catch (err) {
          stepOut.rollback?.();
          options.onRollback?.({
            iteration: i,
            touchedPaths: stepOut.touchedPaths ?? [],
            targetKinds: stepOut.targetKinds,
            error: err instanceof Error ? err : new Error(String(err)),
          });
          throw err;
        }
      }

      iterationsExecuted += 1;
      budgetUnitsSpent += stepOut.budgetSpent;

      if (stepOut.proposedActionText) {
        const prior = checkPriorFailures(
          failureStore,
          {
            text: stepOut.proposedActionText,
            targetUrns: stepOut.proposedTargetUrns,
            tags: stepOut.proposedTags,
          },
          config.environmentContext,
        );
        newlyEligibleFailures.push(...prior.newlyEligibleFailures);
        if (prior.shouldSkip) {
          skippedDueToPriorFailure.push({
            iteration: i,
            blockingFailureIds: prior.blockingFailures.map((f) => f.record.id),
          });
          stopReason = 'blocked_by_failure_store';
          break;
        }
      }

      const fingerprint = createHash('sha256')
        .update(stepOut.evidenceFingerprint)
        .digest('hex');

      if (config.stopOnNoNewEvidence && seenEvidence.has(fingerprint)) {
        stopReason = 'no_new_evidence';
        break;
      }
      seenEvidence.add(fingerprint);

      if (stepOut.done) {
        stopReason = 'completed';
        break;
      }

      if (budgetUnitsSpent >= config.maxBudgetUnits) {
        stopReason = 'budget_exhausted';
        break;
      }
      if (Math.max(0, nowMs() - startMs) >= config.maxWallMs) {
        stopReason = 'wall_time_exceeded';
        break;
      }
      if (i === config.maxIterations) {
        stopReason = 'max_iterations';
      }
    }

    return {
      trigger: config.trigger,
      iterationsExecuted,
      budgetUnitsSpent,
      elapsedMs: Math.max(0, nowMs() - startMs),
      stopReason,
      skippedDueToPriorFailure,
      newlyEligibleFailures,
      defectsFound,
      featureCandidates,
    };
  }
}

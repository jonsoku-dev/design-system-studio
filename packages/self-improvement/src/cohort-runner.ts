import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  type CohortComparisonReport,
  type CohortMetricsSnapshot,
  CohortMetricsTracker,
  type CohortMetricValues,
  compareCohortMetrics,
} from './cohort-metrics.js';

export interface CohortTaskOutcome {
  passed: boolean;
  blindEvalScore: number; // 0..100
  a11yScore?: number; // 0..100
  contrastPass?: boolean;
  driftCount?: number;
  excessiveSimilarity?: boolean;
  requirementSatisfaction?: number; // 0..1
  humanInterventions: number;
  regressed?: boolean;
  firstPassApproved?: boolean;
  editsToCompletion?: number;
  missingEvidence?: boolean;
  durationMs?: number;
  costUnits: number;
  docCodeMismatches?: number;
  recurringIssue?: boolean;
}

export interface CohortEvaluationTask {
  id: string;
  title?: string;
  locale?: string;
  domain?: string;
  evaluator?: (version: CohortVersionSpec) => CohortTaskOutcome | Promise<CohortTaskOutcome>;
}

export interface CohortVersionSpec {
  version: string;
  label?: string;
  notes?: string;
  recordedAt?: string;
  executeTask?: (task: CohortEvaluationTask) => CohortTaskOutcome | Promise<CohortTaskOutcome>;
  taskOutcomes?: Record<string, Partial<CohortTaskOutcome>>;
  profile?: Partial<CohortTaskOutcome>;
}

export interface CohortTaskExecutionRecord {
  taskId: string;
  version: string;
  outcome: Required<CohortTaskOutcome>;
}

export interface CohortVersionSummary {
  version: string;
  label?: string;
  taskCount: number;
  taskPassRate: number;
  avgA11yScore: number;
  contrastPassRate: number;
  totalDriftCount: number;
  snapshot: CohortMetricsSnapshot;
  taskResults: CohortTaskExecutionRecord[];
}

export interface RunMultiVersionCohortOptions {
  taskSetId: string;
  versions: readonly CohortVersionSpec[];
  tasks: readonly CohortEvaluationTask[];
  historyFilePath?: string;
  qualityTolerance?: number;
  tracker?: CohortMetricsTracker;
}

export interface MultiVersionCohortEvaluationResult extends CohortComparisonReport {
  snapshots: CohortMetricsSnapshot[];
  versionSummaries: CohortVersionSummary[];
  pairwiseComparisons: CohortComparisonReport[];
  historyFilePath?: string;
}

function roundMetric(val: number): number {
  return Number(val.toFixed(6));
}

function assertFiniteNumber(
  value: unknown,
  field: string,
  context: string,
  min = -Infinity,
  max = Infinity,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(
      `Invalid CohortTaskOutcome (${context}): "${field}" must be a finite number${
        Number.isFinite(min) || Number.isFinite(max)
          ? ` within [${Number.isFinite(min) ? min : '-Inf'}, ${Number.isFinite(max) ? max : '+Inf'}]`
          : ''
      }.`,
    );
  }
  return value;
}

function normalizeOutcome(
  partial: Partial<CohortTaskOutcome> | undefined,
  measuredDurationMs: number,
  context: string,
): Required<CohortTaskOutcome> {
  if (!partial || typeof partial !== 'object') {
    throw new Error(`Invalid CohortTaskOutcome (${context}): outcome object is required.`);
  }
  if (typeof partial.passed !== 'boolean') {
    throw new Error(
      `Invalid CohortTaskOutcome (${context}): explicit boolean "passed" is required (refusing to fabricate passing outcome).`,
    );
  }
  const passed = partial.passed;
  const blindEvalScore = assertFiniteNumber(
    partial.blindEvalScore,
    'blindEvalScore',
    context,
    0,
    100,
  );
  const humanInterventions = assertFiniteNumber(
    partial.humanInterventions,
    'humanInterventions',
    context,
    0,
  );
  const costUnits = assertFiniteNumber(partial.costUnits, 'costUnits', context, 0);

  const a11yScore =
    partial.a11yScore !== undefined
      ? assertFiniteNumber(partial.a11yScore, 'a11yScore', context, 0, 100)
      : 0;
  const driftCount =
    partial.driftCount !== undefined
      ? assertFiniteNumber(partial.driftCount, 'driftCount', context, 0)
      : 0;
  const requirementSatisfaction =
    partial.requirementSatisfaction !== undefined
      ? assertFiniteNumber(
          partial.requirementSatisfaction,
          'requirementSatisfaction',
          context,
          0,
          1,
        )
      : passed
        ? 1
        : 0;
  const editsToCompletion =
    partial.editsToCompletion !== undefined
      ? assertFiniteNumber(partial.editsToCompletion, 'editsToCompletion', context, 0)
      : 0;
  const durationMs =
    partial.durationMs !== undefined
      ? assertFiniteNumber(partial.durationMs, 'durationMs', context, 0)
      : Math.max(1, measuredDurationMs);
  const docCodeMismatches =
    partial.docCodeMismatches !== undefined
      ? assertFiniteNumber(partial.docCodeMismatches, 'docCodeMismatches', context, 0)
      : driftCount;

  return {
    passed,
    blindEvalScore,
    a11yScore,
    contrastPass: partial.contrastPass ?? false,
    driftCount,
    excessiveSimilarity: partial.excessiveSimilarity ?? false,
    requirementSatisfaction,
    humanInterventions,
    regressed: partial.regressed ?? !passed,
    firstPassApproved: partial.firstPassApproved ?? passed,
    editsToCompletion,
    missingEvidence: partial.missingEvidence ?? false,
    durationMs,
    costUnits,
    docCodeMismatches,
    recurringIssue: partial.recurringIssue ?? false,
  };
}

function aggregateVersionMetrics(records: readonly CohortTaskExecutionRecord[]): {
  metrics: CohortMetricValues;
  taskPassRate: number;
  avgA11yScore: number;
  contrastPassRate: number;
  totalDriftCount: number;
} {
  const n = records.length;
  const sum = (fn: (o: Required<CohortTaskOutcome>) => number): number =>
    records.reduce((acc, rec) => acc + fn(rec.outcome), 0);

  const avg = (fn: (o: Required<CohortTaskOutcome>) => number): number => roundMetric(sum(fn) / n);

  const metrics: CohortMetricValues = {
    blindEvalScore: avg((o) => o.blindEvalScore),
    excessiveSimilarityRate: avg((o) => (o.excessiveSimilarity ? 1 : 0)),
    requirementSatisfactionRate: avg((o) => o.requirementSatisfaction),
    humanInterventions: roundMetric(sum((o) => o.humanInterventions)),
    regressionRate: avg((o) => (o.regressed ? 1 : 0)),
    firstPassApprovalRate: avg((o) => (o.firstPassApproved ? 1 : 0)),
    editsToCompletion: avg((o) => o.editsToCompletion),
    missingEvidenceRate: avg((o) => (o.missingEvidence ? 1 : 0)),
    avgDurationMs: avg((o) => o.durationMs),
    avgCostUnits: avg((o) => o.costUnits),
    docCodeMismatchCount: roundMetric(sum((o) => o.docCodeMismatches)),
    recurrenceRate: avg((o) => (o.recurringIssue ? 1 : 0)),
  };

  return {
    metrics,
    taskPassRate: avg((o) => (o.passed ? 1 : 0)),
    avgA11yScore: avg((o) => o.a11yScore),
    contrastPassRate: avg((o) => (o.contrastPass ? 1 : 0)),
    totalDriftCount: roundMetric(sum((o) => o.driftCount)),
  };
}

export async function runMultiVersionCohortEvaluation(
  options: RunMultiVersionCohortOptions,
): Promise<MultiVersionCohortEvaluationResult> {
  if (!options.taskSetId || !options.taskSetId.trim()) {
    throw new Error('runMultiVersionCohortEvaluation requires a non-empty taskSetId.');
  }
  if (!Array.isArray(options.versions) || options.versions.length < 2) {
    throw new Error(
      'runMultiVersionCohortEvaluation requires at least 2 versions to compare baseline vs candidate.',
    );
  }
  if (!Array.isArray(options.tasks) || options.tasks.length === 0) {
    throw new Error('runMultiVersionCohortEvaluation requires at least 1 evaluation task.');
  }

  const resolvedHistoryPath = options.historyFilePath
    ? path.resolve(options.historyFilePath)
    : undefined;

  // H10: Always load and merge any existing on-disk cohort history into tracker
  // (even when options.tracker is passed) so prior taskSetId snapshots survive restarts.
  const tracker = options.tracker ?? new CohortMetricsTracker();
  if (resolvedHistoryPath && existsSync(resolvedHistoryPath)) {
    const parsed = JSON.parse(readFileSync(resolvedHistoryPath, 'utf8')) as unknown;
    const diskTracker = CohortMetricsTracker.fromJSON(parsed);
    for (const existingSnap of diskTracker.listSnapshots()) {
      if (!tracker.getSnapshot(existingSnap.taskSetId, existingSnap.version)) {
        tracker.recordSnapshot(existingSnap);
      }
    }
  }

  const versionSummaries: CohortVersionSummary[] = [];
  const snapshots: CohortMetricsSnapshot[] = [];

  for (let vi = 0; vi < options.versions.length; vi += 1) {
    const versionSpec = options.versions[vi]!;
    if (!versionSpec.version || !versionSpec.version.trim()) {
      throw new Error(`CohortVersionSpec at index ${vi} must have a non-empty version.`);
    }

    const taskResults: CohortTaskExecutionRecord[] = [];
    for (const task of options.tasks) {
      const t0 = Date.now();
      let rawOutcome: Partial<CohortTaskOutcome> | undefined;
      if (typeof versionSpec.executeTask === 'function') {
        rawOutcome = await versionSpec.executeTask(task);
      } else if (typeof task.evaluator === 'function') {
        rawOutcome = await task.evaluator(versionSpec);
      } else if (versionSpec.taskOutcomes && versionSpec.taskOutcomes[task.id]) {
        rawOutcome = {
          ...(versionSpec.profile ?? {}),
          ...versionSpec.taskOutcomes[task.id],
        };
      } else if (versionSpec.profile) {
        rawOutcome = { ...versionSpec.profile };
      } else {
        throw new Error(
          `No evaluator, executeTask, taskOutcomes["${task.id}"], or profile provided for version "${versionSpec.version}".`,
        );
      }
      const measuredMs = Math.max(0, Date.now() - t0);
      taskResults.push({
        taskId: task.id,
        version: versionSpec.version,
        outcome: normalizeOutcome(
          rawOutcome,
          measuredMs,
          `version=${versionSpec.version}, task=${task.id}`,
        ),
      });
    }

    const aggregated = aggregateVersionMetrics(taskResults);
    const snapshot: CohortMetricsSnapshot = {
      version: versionSpec.version,
      taskSetId: options.taskSetId,
      taskCount: options.tasks.length,
      recordedAt: versionSpec.recordedAt ?? new Date(Date.now() + vi).toISOString(),
      metrics: aggregated.metrics,
      notes: versionSpec.notes ?? versionSpec.label,
    };

    const recorded = tracker.recordSnapshot(snapshot);
    snapshots.push(recorded);
    versionSummaries.push({
      version: versionSpec.version,
      label: versionSpec.label,
      taskCount: options.tasks.length,
      taskPassRate: aggregated.taskPassRate,
      avgA11yScore: aggregated.avgA11yScore,
      contrastPassRate: aggregated.contrastPassRate,
      totalDriftCount: aggregated.totalDriftCount,
      snapshot: recorded,
      taskResults,
    });
  }

  if (resolvedHistoryPath) {
    mkdirSync(path.dirname(resolvedHistoryPath), { recursive: true });
    writeFileSync(resolvedHistoryPath, `${JSON.stringify(tracker.toJSON(), null, 2)}\n`, 'utf8');
  }

  const pairwiseComparisons: CohortComparisonReport[] = [];
  for (let i = 1; i < snapshots.length; i += 1) {
    pairwiseComparisons.push(
      compareCohortMetrics(snapshots[i - 1]!, snapshots[i]!, {
        qualityTolerance: options.qualityTolerance,
      }),
    );
  }

  const overallComparison = compareCohortMetrics(snapshots[0]!, snapshots[snapshots.length - 1]!, {
    qualityTolerance: options.qualityTolerance,
  });

  return {
    ...overallComparison,
    snapshots,
    versionSummaries,
    pairwiseComparisons,
    historyFilePath: resolvedHistoryPath,
  };
}

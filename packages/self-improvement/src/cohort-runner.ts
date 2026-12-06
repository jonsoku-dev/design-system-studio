import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  CohortMetricsTracker,
  compareCohortMetrics,
  type CohortComparisonReport,
  type CohortMetricValues,
  type CohortMetricsSnapshot,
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

function normalizeOutcome(
  partial: Partial<CohortTaskOutcome>,
  measuredDurationMs: number,
): Required<CohortTaskOutcome> {
  const passed = partial.passed ?? true;
  const blindEvalScore = partial.blindEvalScore ?? (passed ? 85 : 55);
  return {
    passed,
    blindEvalScore,
    a11yScore: partial.a11yScore ?? (passed ? 95 : 70),
    contrastPass: partial.contrastPass ?? passed,
    driftCount: partial.driftCount ?? (passed ? 0 : 2),
    excessiveSimilarity: partial.excessiveSimilarity ?? false,
    requirementSatisfaction: partial.requirementSatisfaction ?? (passed ? 1 : 0.4),
    humanInterventions: partial.humanInterventions ?? (passed ? 1 : 4),
    regressed: partial.regressed ?? !passed,
    firstPassApproved: partial.firstPassApproved ?? passed,
    editsToCompletion: partial.editsToCompletion ?? (passed ? 1 : 4),
    missingEvidence: partial.missingEvidence ?? false,
    durationMs: partial.durationMs ?? Math.max(1, measuredDurationMs),
    costUnits: partial.costUnits ?? 10,
    docCodeMismatches: partial.docCodeMismatches ?? (partial.driftCount ?? 0),
    recurringIssue: partial.recurringIssue ?? false,
  };
}

function aggregateVersionMetrics(
  records: readonly CohortTaskExecutionRecord[],
): {
  metrics: CohortMetricValues;
  taskPassRate: number;
  avgA11yScore: number;
  contrastPassRate: number;
  totalDriftCount: number;
} {
  const n = records.length;
  const sum = (fn: (o: Required<CohortTaskOutcome>) => number): number =>
    records.reduce((acc, rec) => acc + fn(rec.outcome), 0);

  const avg = (fn: (o: Required<CohortTaskOutcome>) => number): number =>
    roundMetric(sum(fn) / n);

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

  let tracker = options.tracker;
  if (!tracker) {
    if (resolvedHistoryPath && existsSync(resolvedHistoryPath)) {
      const parsed = JSON.parse(readFileSync(resolvedHistoryPath, 'utf8')) as unknown;
      tracker = CohortMetricsTracker.fromJSON(parsed);
    } else {
      tracker = new CohortMetricsTracker();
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
        outcome: normalizeOutcome(rawOutcome ?? {}, measuredMs),
      });
    }

    const aggregated = aggregateVersionMetrics(taskResults);
    const snapshot: CohortMetricsSnapshot = {
      version: versionSpec.version,
      taskSetId: options.taskSetId,
      taskCount: options.tasks.length,
      recordedAt:
        versionSpec.recordedAt ??
        new Date(Date.now() + vi).toISOString(),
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

  const overallComparison = compareCohortMetrics(
    snapshots[0]!,
    snapshots[snapshots.length - 1]!,
    {
      qualityTolerance: options.qualityTolerance,
    },
  );

  return {
    ...overallComparison,
    snapshots,
    versionSummaries,
    pairwiseComparisons,
    historyFilePath: resolvedHistoryPath,
  };
}

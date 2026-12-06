export interface CohortMetricValues {
  blindEvalScore: number; // higher is better (0..100)
  excessiveSimilarityRate: number; // lower is better (0..1)
  requirementSatisfactionRate: number; // higher is better (0..1)
  humanInterventions: number; // lower is better
  regressionRate: number; // lower is better (0..1)
  firstPassApprovalRate: number; // higher is better (0..1)
  editsToCompletion: number; // lower is better
  missingEvidenceRate: number; // lower is better (0..1)
  avgDurationMs: number; // lower is better
  avgCostUnits: number; // lower is better
  docCodeMismatchCount: number; // lower is better
  recurrenceRate: number; // lower is better (0..1)
}

export type CohortMetricKey = keyof CohortMetricValues;

export const COHORT_METRIC_DIRECTIONS: Readonly<
  Record<CohortMetricKey, 'higher_is_better' | 'lower_is_better'>
> = Object.freeze({
  blindEvalScore: 'higher_is_better',
  excessiveSimilarityRate: 'lower_is_better',
  requirementSatisfactionRate: 'higher_is_better',
  humanInterventions: 'lower_is_better',
  regressionRate: 'lower_is_better',
  firstPassApprovalRate: 'higher_is_better',
  editsToCompletion: 'lower_is_better',
  missingEvidenceRate: 'lower_is_better',
  avgDurationMs: 'lower_is_better',
  avgCostUnits: 'lower_is_better',
  docCodeMismatchCount: 'lower_is_better',
  recurrenceRate: 'lower_is_better',
});

export interface CohortMetricsSnapshot {
  version: string;
  taskSetId: string;
  taskCount: number;
  recordedAt: string;
  metrics: CohortMetricValues;
  notes?: string;
}

export interface MetricDeltaEntry {
  metric: CohortMetricKey;
  baseline: number;
  candidate: number;
  delta: number;
  direction: 'higher_is_better' | 'lower_is_better';
  status: 'improved' | 'unchanged' | 'regressed';
}

export interface CohortComparisonReport {
  taskSetId: string;
  baselineVersion: string;
  candidateVersion: string;
  deltas: Record<CohortMetricKey, MetricDeltaEntry>;
  improvedMetrics: CohortMetricKey[];
  regressedMetrics: CohortMetricKey[];
  unchangedMetrics: CohortMetricKey[];
  primarySuccess: {
    interventionsReduced: boolean;
    qualityMaintainedOrImproved: boolean;
    met: boolean;
    verdict: 'improved' | 'maintained' | 'regressed' | 'mixed';
    summary: string;
  };
}

export function compareCohortMetrics(
  baseline: CohortMetricsSnapshot,
  candidate: CohortMetricsSnapshot,
  options?: { qualityTolerance?: number },
): CohortComparisonReport {
  if (baseline.taskSetId !== candidate.taskSetId) {
    throw new Error(
      `Cannot compare cohort metrics across different task sets: "${baseline.taskSetId}" vs "${candidate.taskSetId}".`,
    );
  }

  const tolerance = options?.qualityTolerance ?? 0;
  const deltas = {} as Record<CohortMetricKey, MetricDeltaEntry>;
  const improvedMetrics: CohortMetricKey[] = [];
  const regressedMetrics: CohortMetricKey[] = [];
  const unchangedMetrics: CohortMetricKey[] = [];

  for (const key of Object.keys(COHORT_METRIC_DIRECTIONS) as CohortMetricKey[]) {
    const direction = COHORT_METRIC_DIRECTIONS[key];
    const baseVal = baseline.metrics[key];
    const candVal = candidate.metrics[key];
    const delta = Number((candVal - baseVal).toFixed(6));

    let status: MetricDeltaEntry['status'] = 'unchanged';
    if (delta !== 0) {
      if (direction === 'higher_is_better') {
        status = delta > 0 ? 'improved' : 'regressed';
      } else {
        status = delta < 0 ? 'improved' : 'regressed';
      }
    }

    deltas[key] = {
      metric: key,
      baseline: baseVal,
      candidate: candVal,
      delta,
      direction,
      status,
    };

    if (status === 'improved') improvedMetrics.push(key);
    else if (status === 'regressed') regressedMetrics.push(key);
    else unchangedMetrics.push(key);
  }

  // Q66 primary success criterion: fewer user interventions while maintaining or improving quality
  const interventionsReduced =
    candidate.metrics.humanInterventions < baseline.metrics.humanInterventions;

  const qualityMaintainedOrImproved =
    candidate.metrics.blindEvalScore >= baseline.metrics.blindEvalScore - tolerance &&
    candidate.metrics.requirementSatisfactionRate >=
      baseline.metrics.requirementSatisfactionRate - tolerance &&
    candidate.metrics.firstPassApprovalRate >=
      baseline.metrics.firstPassApprovalRate - tolerance &&
    candidate.metrics.regressionRate <= baseline.metrics.regressionRate + tolerance;

  const met = interventionsReduced && qualityMaintainedOrImproved;

  let verdict: CohortComparisonReport['primarySuccess']['verdict'];
  if (met) {
    verdict = 'improved';
  } else if (!qualityMaintainedOrImproved) {
    verdict = 'regressed';
  } else if (regressedMetrics.length === 0 && improvedMetrics.length === 0) {
    verdict = 'maintained';
  } else if (regressedMetrics.length === 0) {
    verdict = 'improved';
  } else {
    verdict = 'mixed';
  }

  const summary = met
    ? `Primary Q66 goal met: human interventions decreased (${baseline.metrics.humanInterventions} -> ${candidate.metrics.humanInterventions}) while quality was maintained/improved.`
    : !qualityMaintainedOrImproved
      ? `Quality regression detected between ${baseline.version} and ${candidate.version}; primary Q66 goal not met.`
      : `Quality maintained, but human interventions did not decrease (${baseline.metrics.humanInterventions} -> ${candidate.metrics.humanInterventions}).`;

  return {
    taskSetId: baseline.taskSetId,
    baselineVersion: baseline.version,
    candidateVersion: candidate.version,
    deltas,
    improvedMetrics,
    regressedMetrics,
    unchangedMetrics,
    primarySuccess: {
      interventionsReduced,
      qualityMaintainedOrImproved,
      met,
      verdict,
      summary,
    },
  };
}

export class CohortMetricsTracker {
  private readonly snapshots = new Map<string, CohortMetricsSnapshot>();

  private keyFor(taskSetId: string, version: string): string {
    return `${taskSetId}::${version}`;
  }

  recordSnapshot(snapshot: CohortMetricsSnapshot): CohortMetricsSnapshot {
    const copy: CohortMetricsSnapshot = {
      ...snapshot,
      metrics: { ...snapshot.metrics },
    };
    this.snapshots.set(this.keyFor(copy.taskSetId, copy.version), copy);
    return copy;
  }

  getSnapshot(taskSetId: string, version: string): CohortMetricsSnapshot | undefined {
    return this.snapshots.get(this.keyFor(taskSetId, version));
  }

  listSnapshots(taskSetId?: string): CohortMetricsSnapshot[] {
    return [...this.snapshots.values()]
      .filter((s) => (!taskSetId ? true : s.taskSetId === taskSetId))
      .sort(
        (a, b) =>
          a.taskSetId.localeCompare(b.taskSetId) ||
          a.recordedAt.localeCompare(b.recordedAt) ||
          a.version.localeCompare(b.version),
      );
  }

  compareVersions(
    taskSetId: string,
    baselineVersion: string,
    candidateVersion: string,
    options?: { qualityTolerance?: number },
  ): CohortComparisonReport {
    const baseline = this.getSnapshot(taskSetId, baselineVersion);
    const candidate = this.getSnapshot(taskSetId, candidateVersion);
    if (!baseline) {
      throw new Error(`Baseline cohort snapshot not found: ${taskSetId}@${baselineVersion}`);
    }
    if (!candidate) {
      throw new Error(`Candidate cohort snapshot not found: ${taskSetId}@${candidateVersion}`);
    }
    return compareCohortMetrics(baseline, candidate, options);
  }

  toJSON(): CohortMetricsSnapshot[] {
    return this.listSnapshots();
  }

  static fromJSON(raw: unknown): CohortMetricsTracker {
    if (!Array.isArray(raw)) {
      throw new Error('CohortMetricsTracker JSON must be an array of CohortMetricsSnapshot.');
    }
    const tracker = new CohortMetricsTracker();
    for (const item of raw) {
      tracker.recordSnapshot(item as CohortMetricsSnapshot);
    }
    return tracker;
  }
}

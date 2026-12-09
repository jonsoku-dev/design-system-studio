import { FailureStore } from '@dss/core-graph';
import type { ApprovalReport } from './approval-report.js';
import { readRecordsFile, writePrivateFileAtomic } from './private-file.js';

export const FAILURE_RECORDS_FILENAME = 'failure-records.json';

export function syncFailureStore(filePath: string, store: FailureStore): void {
  const raw = readRecordsFile(filePath);
  if (raw === undefined) return;
  const known = new Set(store.listRecords().map((record) => record.id));
  for (const record of FailureStore.fromJSON(raw).listRecords()) {
    if (!known.has(record.id)) store.recordFailure(record);
  }
}

// Syncing first keeps records that another process (MCP or Studio) wrote, and keeps IDs unique.
export function updateFailureStore<T>(
  filePath: string,
  store: FailureStore,
  update: (store: FailureStore) => T,
): T {
  syncFailureStore(filePath, store);
  const result = update(store);
  writePrivateFileAtomic(filePath, `${JSON.stringify(store, null, 2)}\n`);
  return result;
}

export function recordRejectedReport(store: FailureStore, report: ApprovalReport, note?: string) {
  return store.recordFailure({
    scope: 'design-system',
    targetUrns: report.impactGraphUrns,
    category: 'general-defect',
    problem: report.problem,
    hypothesis: report.rootCause,
    attempt: report.title,
    diff: report.codeDiffSummary.highlights.join(' | '),
    failedCheck: 'human-approval',
    cause: note?.trim() || 'A person rejected the proposal without a note.',
    retryCondition: 'A person changes or reopens the proposal.',
    tags: ['approval-rejected', report.id],
  });
}

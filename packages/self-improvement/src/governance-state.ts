import { existsSync, readFileSync } from 'node:fs';
import {
  type HumanApprovalTokenRecord,
  type HumanPublishTokenRecord,
  hashHumanToken,
  mintHumanToken,
  normalizeActorId,
  parseApprovalTokenRecord,
  parsePublishTokenRecord,
} from '@dss/core-graph';
import { type ApprovalReport, isDecidedApprovalReport } from './approval-report.js';
import { writePrivateFileAtomic } from './private-file.js';

export const GOVERNANCE_STATE_FILENAME = 'governance-state.json';

export interface GovernanceState {
  approvalReports: Map<string, ApprovalReport>;
  humanApprovalTokens: Map<string, HumanApprovalTokenRecord>;
  humanPublishTokens: Map<string, HumanPublishTokenRecord>;
}

interface PersistedGovernanceState {
  schemaVersion: '1.0.0';
  updatedAt: string;
  approvalReports: Record<string, ApprovalReport>;
  humanApprovalTokens: Record<string, HumanApprovalTokenRecord>;
  humanPublishTokens: Record<string, HumanPublishTokenRecord>;
}

function recordEntries(value: unknown): Array<[string, Record<string, unknown>]> {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).filter(([, entry]) => entry && typeof entry === 'object');
}

export function readGovernanceState(filePath: string, state: GovernanceState): void {
  if (!existsSync(filePath)) return;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    // Writing over an unreadable file would erase every approval record in it.
    throw new Error(
      `${filePath} is not valid JSON. Repair it or move it away, then retry: ${(error as Error).message}`,
    );
  }
  mergeGovernanceState(raw as Partial<PersistedGovernanceState> | null, state);
}

function mergeGovernanceState(
  raw: Partial<PersistedGovernanceState> | null,
  state: GovernanceState,
): void {
  for (const [id, entry] of recordEntries(raw?.approvalReports)) {
    const report = entry as unknown as ApprovalReport;
    if (typeof report.id !== 'string') continue;
    const current = state.approvalReports.get(id);
    if (!current) {
      state.approvalReports.set(id, report);
      continue;
    }
    const currentDecided = isDecidedApprovalReport(current);
    const incomingDecided = isDecidedApprovalReport(report);
    if (currentDecided && !incomingDecided) continue;
    if (incomingDecided !== currentDecided || report.updatedAt > current.updatedAt) {
      state.approvalReports.set(id, report);
    }
  }

  for (const [key, entry] of recordEntries(raw?.humanApprovalTokens)) {
    const record = parseApprovalTokenRecord(key, entry);
    if (!record) continue;
    const current = state.humanApprovalTokens.get(record.tokenHash);
    if (!current) state.humanApprovalTokens.set(record.tokenHash, record);
    else current.usedAt ??= record.usedAt;
  }

  for (const [key, entry] of recordEntries(raw?.humanPublishTokens)) {
    const record = parsePublishTokenRecord(key, entry);
    if (!record) continue;
    const current = state.humanPublishTokens.get(record.tokenHash);
    if (!current) {
      state.humanPublishTokens.set(record.tokenHash, record);
    } else if (record.used && !current.used) {
      current.used = true;
      current.usedAt = record.usedAt ?? Date.now();
    }
  }
}

export function writeGovernanceState(filePath: string, state: GovernanceState): void {
  readGovernanceState(filePath, state);
  const payload: PersistedGovernanceState = {
    schemaVersion: '1.0.0',
    updatedAt: new Date().toISOString(),
    approvalReports: Object.fromEntries(state.approvalReports),
    humanApprovalTokens: Object.fromEntries(state.humanApprovalTokens),
    humanPublishTokens: Object.fromEntries(state.humanPublishTokens),
  };
  writePrivateFileAtomic(filePath, `${JSON.stringify(payload, null, 2)}\n`);
}

export function issueApprovalToken(
  report: { id: string; contentHash: string },
  issued: { issuedTo: string; ttlMs?: number },
): { token: string; record: HumanApprovalTokenRecord } {
  const { token, ...minted } = mintHumanToken('hat', issued.ttlMs);
  return {
    token,
    record: {
      ...minted,
      reportId: report.id,
      contentHash: report.contentHash,
      issuedTo: issued.issuedTo,
      usedAt: null,
    },
  };
}

export function findValidApprovalToken(
  tokens: ReadonlyMap<string, HumanApprovalTokenRecord>,
  input: { token: string | undefined; reportId: string; contentHash: string; decidedBy: string },
): HumanApprovalTokenRecord | null {
  const token = input.token?.trim();
  const record = token ? tokens.get(hashHumanToken(token)) : undefined;
  if (
    !record ||
    record.usedAt !== null ||
    Date.now() > record.expiresAt ||
    record.reportId !== input.reportId ||
    !record.contentHash ||
    record.contentHash !== input.contentHash ||
    normalizeActorId(record.issuedTo) !== normalizeActorId(input.decidedBy)
  ) {
    return null;
  }
  return record;
}

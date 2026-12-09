import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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
  try {
    mergeGovernanceState(JSON.parse(readFileSync(filePath, 'utf8')), state);
  } catch {
    // A damaged file must not stop the server. Tokens it held are no longer valid.
  }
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

/** Reads the file first, because the CLI, the MCP server and Studio share it. */
export function writeGovernanceState(filePath: string, state: GovernanceState): void {
  readGovernanceState(filePath, state);
  mkdirSync(path.dirname(filePath), { recursive: true });
  const payload: PersistedGovernanceState = {
    schemaVersion: '1.0.0',
    updatedAt: new Date().toISOString(),
    approvalReports: Object.fromEntries(state.approvalReports),
    humanApprovalTokens: Object.fromEntries(state.humanApprovalTokens),
    humanPublishTokens: Object.fromEntries(state.humanPublishTokens),
  };
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  try {
    chmodSync(tmpPath, 0o600);
  } catch {
    // Some file systems have no POSIX permissions.
  }
  renameSync(tmpPath, filePath);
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

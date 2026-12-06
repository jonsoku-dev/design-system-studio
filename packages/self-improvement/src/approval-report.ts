import { createHash } from 'node:crypto';
import type { GraphUrn } from '@dss/core-graph';
import {
  assertSeparationOfPowers,
  evaluateActionPolicy,
  isNonHumanApproverId,
  normalizeActorId,
  SeparationOfPowersError,
  type GovernanceActionCategory,
  type GovernanceActorRecord,
} from './governance.js';

export const APPROVAL_REPORT_STATUSES = [
  'pending',
  'approved',
  'needs_improvement',
  'on_hold',
  'rejected',
  'discussing',
] as const;

export type ApprovalReportStatus = (typeof APPROVAL_REPORT_STATUSES)[number];

export interface BeforeAfterMetricRow {
  label: string;
  before: string | number;
  after: string | number;
  unit?: string;
  improved?: boolean;
}

export interface CodeDiffSummary {
  filesChanged: number;
  insertions: number;
  deletions: number;
  highlights: string[];
}

export interface ApprovalEvidenceRef {
  id: string;
  kind: string;
  summary: string;
  artifactPath?: string;
  verifiedAt?: string;
}

export interface ApprovalTransitionEntry {
  from: ApprovalReportStatus;
  to: ApprovalReportStatus;
  decidedBy: string;
  decidedAt: string;
  note?: string;
}

export interface ApprovalReport {
  id: string;
  contentHash?: string;
  title: string;
  summary: string;
  problem: string;
  rootCause: string;
  beforeAfterMetrics: BeforeAfterMetricRow[];
  remainingRisks: string[];
  affectedScreens: string[];
  codeDiffSummary: CodeDiffSummary;
  impactGraphUrns: GraphUrn[];
  evidenceRefs: ApprovalEvidenceRef[];
  status: ApprovalReportStatus;
  requiresDiscussion?: boolean;
  action?: GovernanceActionCategory;
  actors?: GovernanceActorRecord;
  createdAt: string;
  updatedAt: string;
  history: ApprovalTransitionEntry[];
}

export interface BuildApprovalReportInput {
  id: string;
  title: string;
  summary: string;
  problem: string;
  rootCause: string;
  beforeAfterMetrics: BeforeAfterMetricRow[];
  remainingRisks: string[];
  affectedScreens: string[];
  codeDiffSummary: CodeDiffSummary;
  impactGraphUrns: GraphUrn[];
  evidenceRefs: ApprovalEvidenceRef[];
  initialStatus?: 'pending' | 'discussing';
  requiresDiscussion?: boolean;
  action?: GovernanceActionCategory;
  actors?: GovernanceActorRecord;
  createdAt?: string;
}

export interface ApprovalDecisionInput {
  nextStatus: ApprovalReportStatus;
  decidedBy: string;
  note?: string;
  decidedAt?: string;
  action?: GovernanceActionCategory;
  actors?: GovernanceActorRecord;
  isHumanApprover?: boolean;
  preApprovedPolicyId?: string;
  isolatedWorkspace?: boolean;
  independentReviewContext?: boolean;
}

export class InvalidApprovalTransitionError extends Error {
  readonly from: ApprovalReportStatus;
  readonly to: ApprovalReportStatus;

  constructor(from: ApprovalReportStatus, to: ApprovalReportStatus, message: string) {
    super(message);
    this.name = 'InvalidApprovalTransitionError';
    this.from = from;
    this.to = to;
  }
}

export const VALID_APPROVAL_TRANSITIONS: Readonly<
  Record<ApprovalReportStatus, readonly ApprovalReportStatus[]>
> = Object.freeze({
  pending: Object.freeze([
    'approved',
    'needs_improvement',
    'on_hold',
    'rejected',
    'discussing',
  ] as const),
  discussing: Object.freeze([
    'approved',
    'needs_improvement',
    'on_hold',
    'rejected',
    'pending',
  ] as const),
  on_hold: Object.freeze([
    'pending',
    'discussing',
    'approved',
    'needs_improvement',
    'rejected',
  ] as const),
  needs_improvement: Object.freeze([
    'pending',
    'discussing',
    'rejected',
    'on_hold',
  ] as const),
  approved: Object.freeze([] as const),
  rejected: Object.freeze([] as const),
});

export type ReportContentHashInput = Pick<
  ApprovalReport,
  | 'title'
  | 'summary'
  | 'problem'
  | 'rootCause'
  | 'codeDiffSummary'
  | 'affectedScreens'
  | 'impactGraphUrns'
> &
  Partial<
    Pick<
      ApprovalReport,
      'id' | 'action' | 'actors' | 'beforeAfterMetrics' | 'remainingRisks' | 'evidenceRefs'
    >
  >;

function canonicalizeForHash(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeForHash(item));
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([k, v]) => [k, canonicalizeForHash(v)]));
  }
  return value;
}

export function computeReportContentHash(report: ReportContentHashInput): string {
  const canonicalPayload = canonicalizeForHash({
    id: report.id ?? '',
    title: report.title,
    summary: report.summary,
    problem: report.problem,
    rootCause: report.rootCause,
    action: report.action ?? null,
    actors: report.actors ? { ...report.actors } : null,
    beforeAfterMetrics: (report.beforeAfterMetrics ?? []).map((m) => ({
      label: m.label,
      before: m.before,
      after: m.after,
      unit: m.unit,
      improved: m.improved,
    })),
    remainingRisks: [...(report.remainingRisks ?? [])],
    codeDiffSummary: {
      filesChanged: report.codeDiffSummary.filesChanged,
      insertions: report.codeDiffSummary.insertions,
      deletions: report.codeDiffSummary.deletions,
      highlights: [...report.codeDiffSummary.highlights],
    },
    affectedScreens: [...report.affectedScreens],
    impactGraphUrns: [...new Set(report.impactGraphUrns)].sort((a, b) => a.localeCompare(b)),
    evidenceRefs: (report.evidenceRefs ?? []).map((e) => ({
      id: e.id,
      kind: e.kind,
      summary: e.summary,
      artifactPath: e.artifactPath,
    })),
  });
  return createHash('sha256').update(JSON.stringify(canonicalPayload)).digest('hex');
}

export function isTerminalApprovalStatus(status: ApprovalReportStatus): boolean {
  return status === 'approved' || status === 'rejected';
}

export function isDecidedApprovalReport(report: ApprovalReport): boolean {
  return (
    report.status === 'approved' ||
    report.status === 'rejected' ||
    report.status === 'on_hold' ||
    (Array.isArray(report.history) && report.history.length > 0)
  );
}

export interface MergeScannedApprovalReportsResult {
  merged: Map<string, ApprovalReport>;
  storedReportIds: string[];
  addedOrUpdatedIds: string[];
}

/**
 * Merges incoming scan-generated ApprovalReports into existing state without ever
 * clobbering decided (`approved`, `rejected`, `on_hold`, or reviewed) reports (H1).
 *
 * - Same ID + decided + identical contentHash -> keeps existing decided report untouched.
 * - Same ID + terminal (`approved`/`rejected`) + different contentHash -> allocates
 *   a content-qualified ID (`${id}_${newHash.slice(0, 8)}`) while preserving the prior
 *   terminal report intact.
 * - Same ID + non-terminal decided (`on_hold` or existing review history) -> never overwrites.
 */
export function mergeScannedApprovalReports(
  existing: ReadonlyMap<string, ApprovalReport> | readonly ApprovalReport[],
  incoming: readonly ApprovalReport[],
): MergeScannedApprovalReportsResult {
  const merged = new Map<string, ApprovalReport>();
  const existingList: Iterable<ApprovalReport> =
    existing instanceof Map
      ? existing.values()
      : (existing as readonly ApprovalReport[]);
  for (const report of existingList) {
    merged.set(report.id, report);
  }

  const storedReportIds: string[] = [];
  const addedOrUpdatedIds: string[] = [];

  for (const rawReport of incoming) {
    const incomingHash = rawReport.contentHash ?? computeReportContentHash(rawReport);
    const report: ApprovalReport = rawReport.contentHash
      ? rawReport
      : { ...rawReport, contentHash: incomingHash };

    const prev = merged.get(report.id);
    if (!prev) {
      merged.set(report.id, report);
      storedReportIds.push(report.id);
      addedOrUpdatedIds.push(report.id);
      continue;
    }

    const prevHash = prev.contentHash ?? computeReportContentHash(prev);
    if (isDecidedApprovalReport(prev)) {
      if (prevHash === incomingHash) {
        // Identical content for an already-decided report: preserve intact.
        storedReportIds.push(prev.id);
        continue;
      }

      if (isTerminalApprovalStatus(prev.status)) {
        // Prior terminal report had different content: allocate content-qualified ID
        // so the prior terminal report stays untouched.
        const qualifiedId = `${report.id}_${incomingHash.slice(0, 8)}`;
        const existingQualified = merged.get(qualifiedId);
        if (!existingQualified) {
          const qualifiedReport: ApprovalReport = {
            ...report,
            id: qualifiedId,
          };
          merged.set(qualifiedId, qualifiedReport);
          storedReportIds.push(qualifiedId);
          addedOrUpdatedIds.push(qualifiedId);
        } else {
          storedReportIds.push(existingQualified.id);
        }
        continue;
      }

      // Non-terminal decided report (on_hold or existing human review history): never overwrite.
      storedReportIds.push(prev.id);
      continue;
    }

    // Existing report is undecided (pending/discussing with empty history)
    if (prevHash === incomingHash) {
      // Ensure contentHash is populated on legacy records without churning timestamps
      if (!prev.contentHash) {
        merged.set(prev.id, { ...prev, contentHash: prevHash });
        addedOrUpdatedIds.push(prev.id);
      }
      storedReportIds.push(prev.id);
    } else {
      merged.set(report.id, report);
      storedReportIds.push(report.id);
      addedOrUpdatedIds.push(report.id);
    }
  }

  return { merged, storedReportIds, addedOrUpdatedIds };
}

export function buildApprovalReport(input: BuildApprovalReportInput): ApprovalReport {
  for (const field of ['id', 'title', 'summary', 'problem', 'rootCause'] as const) {
    if (!input[field] || !input[field].trim()) {
      throw new Error(`ApprovalReport "${field}" must be a non-empty string.`);
    }
  }
  if (input.beforeAfterMetrics.length === 0) {
    throw new Error('ApprovalReport must include at least one beforeAfterMetrics row (Q62).');
  }
  if (input.evidenceRefs.length === 0) {
    throw new Error('ApprovalReport must include at least one evidenceRef (Q62).');
  }

  const now = input.createdAt ?? new Date().toISOString();
  const status: ApprovalReportStatus =
    input.initialStatus ?? (input.requiresDiscussion ? 'discussing' : 'pending');

  const normalizedAffectedScreens = [...input.affectedScreens];
  const normalizedCodeDiffSummary: CodeDiffSummary = {
    ...input.codeDiffSummary,
    highlights: [...input.codeDiffSummary.highlights],
  };
  const normalizedImpactGraphUrns = [...new Set(input.impactGraphUrns)].sort((a, b) =>
    a.localeCompare(b),
  );
  const normalizedBeforeAfterMetrics = input.beforeAfterMetrics.map((m) => ({ ...m }));
  const normalizedRemainingRisks = [...input.remainingRisks];
  const normalizedEvidenceRefs = input.evidenceRefs.map((e) => ({ ...e }));
  const normalizedActors = input.actors ? { ...input.actors } : undefined;
  const contentHash = computeReportContentHash({
    id: input.id,
    title: input.title,
    summary: input.summary,
    problem: input.problem,
    rootCause: input.rootCause,
    action: input.action,
    actors: normalizedActors,
    beforeAfterMetrics: normalizedBeforeAfterMetrics,
    remainingRisks: normalizedRemainingRisks,
    codeDiffSummary: normalizedCodeDiffSummary,
    affectedScreens: normalizedAffectedScreens,
    impactGraphUrns: normalizedImpactGraphUrns,
    evidenceRefs: normalizedEvidenceRefs,
  });

  return {
    id: input.id,
    contentHash,
    title: input.title,
    summary: input.summary,
    problem: input.problem,
    rootCause: input.rootCause,
    beforeAfterMetrics: normalizedBeforeAfterMetrics,
    remainingRisks: normalizedRemainingRisks,
    affectedScreens: normalizedAffectedScreens,
    codeDiffSummary: normalizedCodeDiffSummary,
    impactGraphUrns: normalizedImpactGraphUrns,
    evidenceRefs: normalizedEvidenceRefs,
    status,
    requiresDiscussion: input.requiresDiscussion,
    action: input.action,
    actors: normalizedActors,
    createdAt: now,
    updatedAt: now,
    history: [],
  };
}

export function applyApprovalDecision(
  report: ApprovalReport,
  decision: ApprovalDecisionInput,
): ApprovalReport {
  if (!decision.decidedBy || !decision.decidedBy.trim()) {
    throw new Error('Approval decision must specify decidedBy.');
  }
  const allowed = VALID_APPROVAL_TRANSITIONS[report.status];
  if (!allowed.includes(decision.nextStatus)) {
    throw new InvalidApprovalTransitionError(
      report.status,
      decision.nextStatus,
      `Invalid approval report transition: "${report.status}" -> "${decision.nextStatus}". Allowed: ${
        allowed.length > 0 ? allowed.join(', ') : '(terminal state)'
      }.`,
    );
  }

  if (decision.nextStatus === 'approved') {
    const actors = decision.actors ?? report.actors;
    const action = decision.action ?? report.action;
    const normalizedDecider = normalizeActorId(decision.decidedBy);
    const effectiveActors: GovernanceActorRecord = actors
      ? { ...actors, approverId: decision.decidedBy }
      : {
          proposerId: '',
          implementerId: '',
          evaluatorId: '',
          approverId: decision.decidedBy,
        };

    // Always enforce human-approver identity and explicit isHumanApprover === true
    // regardless of action tier (including auto-tier actions like isolated_code_edit
    // and reports without actors), so automation cannot bypass human approval (Q61/Q64).
    if (isNonHumanApproverId(decision.decidedBy)) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Non-human/automation actor "${decision.decidedBy}" cannot approve report "${report.id}"; explicit human approval is required (Q61/Q64).`,
        effectiveActors,
      );
    }

    if (decision.isHumanApprover !== true) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Approval of report "${report.id}" requires explicit isHumanApprover === true (Q61/Q64).`,
        effectiveActors,
      );
    }

    if (actors) {
      const proposerId = normalizeActorId(actors.proposerId);
      const implementerId = normalizeActorId(actors.implementerId);
      const evaluatorId = normalizeActorId(actors.evaluatorId);

      if (
        normalizedDecider === proposerId ||
        normalizedDecider === implementerId ||
        normalizedDecider === evaluatorId
      ) {
        throw new SeparationOfPowersError(
          'SELF_APPROVAL_FORBIDDEN',
          `Actor "${decision.decidedBy}" cannot approve report "${report.id}" after acting as proposer/implementer/evaluator (Q64).`,
          effectiveActors,
        );
      }

      assertSeparationOfPowers({
        action: action ?? 'major_feature_addition',
        actors: effectiveActors,
        isHumanApprover: true,
        preApprovedPolicyId: decision.preApprovedPolicyId,
        isolatedWorkspace: decision.isolatedWorkspace ?? actors.isolatedWorkspace,
        independentReviewContext:
          decision.independentReviewContext ?? actors.independentReviewContext,
      });
    } else if (action !== undefined && evaluateActionPolicy(action) === 'approval-required') {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Approval of approval-required report "${report.id}" requires explicit GovernanceActorRecord (Q61/Q64).`,
        effectiveActors,
      );
    }
  }

  const decidedAt = decision.decidedAt ?? new Date().toISOString();
  const entry: ApprovalTransitionEntry = {
    from: report.status,
    to: decision.nextStatus,
    decidedBy: decision.decidedBy,
    decidedAt,
    note: decision.note,
  };

  const contentHash = report.contentHash ?? computeReportContentHash(report);

  return {
    ...report,
    contentHash,
    status: decision.nextStatus,
    updatedAt: decidedAt,
    history: [...report.history, entry],
  };
}

export function renderApprovalReportMarkdown(report: ApprovalReport): string {
  const lines: string[] = [
    `# ${report.title} (${report.id})`,
    '',
    `Status: **${report.status}**`,
    '',
    report.summary,
    '',
    '## Problem',
    report.problem,
    '',
    '## Root Cause',
    report.rootCause,
    '',
    '## Before / After Metrics',
    '| Metric | Before | After |',
    '|---|---:|---:|',
    ...report.beforeAfterMetrics.map(
      (m) => `| ${m.label} | ${m.before}${m.unit ? ` ${m.unit}` : ''} | ${m.after}${m.unit ? ` ${m.unit}` : ''} |`,
    ),
    '',
    '## Remaining Risks',
    ...(report.remainingRisks.length > 0
      ? report.remainingRisks.map((r) => `- ${r}`)
      : ['- None reported']),
    '',
    '## Affected Screens',
    ...(report.affectedScreens.length > 0
      ? report.affectedScreens.map((s) => `- ${s}`)
      : ['- None']),
    '',
    '## Code Diff Summary',
    `- Files changed: ${report.codeDiffSummary.filesChanged} (+${report.codeDiffSummary.insertions} / -${report.codeDiffSummary.deletions})`,
    ...report.codeDiffSummary.highlights.map((h) => `- ${h}`),
  ];
  return lines.join('\n');
}

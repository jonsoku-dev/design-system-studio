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

  return {
    id: input.id,
    title: input.title,
    summary: input.summary,
    problem: input.problem,
    rootCause: input.rootCause,
    beforeAfterMetrics: input.beforeAfterMetrics.map((m) => ({ ...m })),
    remainingRisks: [...input.remainingRisks],
    affectedScreens: [...input.affectedScreens],
    codeDiffSummary: {
      ...input.codeDiffSummary,
      highlights: [...input.codeDiffSummary.highlights],
    },
    impactGraphUrns: [...new Set(input.impactGraphUrns)].sort((a, b) => a.localeCompare(b)),
    evidenceRefs: input.evidenceRefs.map((e) => ({ ...e })),
    status,
    requiresDiscussion: input.requiresDiscussion,
    action: input.action,
    actors: input.actors ? { ...input.actors } : undefined,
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

  return {
    ...report,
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

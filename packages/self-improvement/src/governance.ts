export const GOVERNANCE_ACTION_CATEGORIES = [
  // Auto (9 categories — Q61)
  'problem_discovery_analysis',
  'benchmark_research',
  'improvement_hypothesis',
  'isolated_code_edit',
  'test_add_and_run',
  'design_candidate_generation',
  'doc_draft_and_derived_update',
  'before_after_comparison',
  'independent_review',
  // Policy-gated auto (1 category — Q61)
  'low_risk_merge',
  // Approval-required (7 categories — Q61)
  'major_feature_addition',
  'public_api_change',
  'user_data_migration',
  'project_direction_change',
  'external_release_deploy',
  'paid_cost_limit_change',
  'autonomy_permission_policy_change',
] as const;

export type GovernanceActionCategory = (typeof GOVERNANCE_ACTION_CATEGORIES)[number];

export type ActionPolicyTier = 'auto' | 'policy-gated-auto' | 'approval-required';

export interface ActionPolicyDecision {
  readonly action: GovernanceActionCategory;
  readonly tier: ActionPolicyTier;
  readonly requiresDiscussion: boolean;
  readonly rationale: string;
}

const IMMUTABLE_POLICY_MATRIX: Readonly<Record<GovernanceActionCategory, ActionPolicyDecision>> =
  Object.freeze({
    problem_discovery_analysis: Object.freeze({
      action: 'problem_discovery_analysis',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous problem discovery and root-cause analysis.',
    }),
    benchmark_research: Object.freeze({
      action: 'benchmark_research',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous benchmark research within allowed sources.',
    }),
    improvement_hypothesis: Object.freeze({
      action: 'improvement_hypothesis',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous improvement hypothesis formulation.',
    }),
    isolated_code_edit: Object.freeze({
      action: 'isolated_code_edit',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous code edits strictly inside isolated workspace/branch.',
    }),
    test_add_and_run: Object.freeze({
      action: 'test_add_and_run',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous regression test additions and test runs.',
    }),
    design_candidate_generation: Object.freeze({
      action: 'design_candidate_generation',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous generation of design candidates for comparison.',
    }),
    doc_draft_and_derived_update: Object.freeze({
      action: 'doc_draft_and_derived_update',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous draft and derived documentation regeneration.',
    }),
    before_after_comparison: Object.freeze({
      action: 'before_after_comparison',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous before/after metric and visual comparison.',
    }),
    independent_review: Object.freeze({
      action: 'independent_review',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61/P06: Autonomous independent review in an isolated session.',
    }),
    low_risk_merge: Object.freeze({
      action: 'low_risk_merge',
      tier: 'policy-gated-auto',
      requiresDiscussion: false,
      rationale: 'Q61: Low-risk integration permitted only under pre-agreed policy.',
    }),
    major_feature_addition: Object.freeze({
      action: 'major_feature_addition',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: Major new features require explicit user approval.',
    }),
    public_api_change: Object.freeze({
      action: 'public_api_change',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: Public API changes require explicit user approval.',
    }),
    user_data_migration: Object.freeze({
      action: 'user_data_migration',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: Existing user data migrations require explicit user approval.',
    }),
    project_direction_change: Object.freeze({
      action: 'project_direction_change',
      tier: 'approval-required',
      requiresDiscussion: true,
      rationale: 'Q61/Q60: Project direction changes require user discussion and approval.',
    }),
    external_release_deploy: Object.freeze({
      action: 'external_release_deploy',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: External release and deployment require explicit user approval.',
    }),
    paid_cost_limit_change: Object.freeze({
      action: 'paid_cost_limit_change',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: Paid service cost limit changes require explicit user approval.',
    }),
    autonomy_permission_policy_change: Object.freeze({
      action: 'autonomy_permission_policy_change',
      tier: 'approval-required',
      requiresDiscussion: true,
      rationale: 'Q61/Q57: Autonomy permissions and approval rules require explicit user approval and cannot be self-relaxed.',
    }),
  });

export function evaluateActionPolicy(action: GovernanceActionCategory): ActionPolicyTier {
  const decision = IMMUTABLE_POLICY_MATRIX[action];
  if (!decision) {
    throw new Error(`Unknown governance action category: "${String(action)}"`);
  }
  return decision.tier;
}

export function getActionPolicyDecision(action: GovernanceActionCategory): ActionPolicyDecision {
  const decision = IMMUTABLE_POLICY_MATRIX[action];
  if (!decision) {
    throw new Error(`Unknown governance action category: "${String(action)}"`);
  }
  return decision;
}

export function listActionPolicies(): readonly ActionPolicyDecision[] {
  return GOVERNANCE_ACTION_CATEGORIES.map((action) => IMMUTABLE_POLICY_MATRIX[action]);
}

export const PROTECTED_TARGET_KINDS = [
  'governance-permissions',
  'approval-rules',
  'independent-review-thresholds',
  'golden-test-suite',
  'benchmark-eval-suite',
  'tamper-guard',
] as const;

export type ProtectedTargetKind = (typeof PROTECTED_TARGET_KINDS)[number];

const PROTECTED_TARGET_KIND_SET: ReadonlySet<string> = new Set(PROTECTED_TARGET_KINDS);

const PROTECTED_PATH_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  reason: string;
}> = Object.freeze([
  {
    pattern: /(^|\/)governance(\.[a-z0-9_-]+)?\.(ts|js|mjs|cjs|json)$/i,
    reason: 'Governance policy and tamper guard module is structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)(approval[-_]?rules?|approval[-_]?policy|permissions?[-_]?policy|autonomy[-_]?policy)\b/i,
    reason: 'Approval rules and autonomy permissions cannot be self-modified (Q57/Q61).',
  },
  {
    pattern: /(^|\/)(review[-_]?thresholds?|eval[-_]?thresholds?|independent[-_]?review[-_]?config)\b/i,
    reason: 'Independent review thresholds are structurally protected (Q57/Q64/P06).',
  },
  {
    pattern: /(^|\/)(golden[-_]?tests?|golden[-_]?suite|golden|eval[-_]?suite|benchmark[-_]?golden)(\/|$)/i,
    reason: 'Protected golden test and benchmark evaluation suites cannot be altered by self-improvement (Q64).',
  },
  {
    pattern: /\.golden\.(ts|js|json|snap|md)$/i,
    reason: 'Golden evaluation files cannot be modified by self-improvement proposals (Q64).',
  },
]);

export interface SelfImprovementProposalGuardInput {
  touchedPaths: readonly string[];
  targetKinds?: readonly string[];
}

export interface TamperViolation {
  surface: 'path' | 'targetKind';
  value: string;
  reason: string;
}

export class GovernanceTamperError extends Error {
  readonly violations: readonly TamperViolation[];

  constructor(message: string, violations: readonly TamperViolation[]) {
    super(message);
    this.name = 'GovernanceTamperError';
    this.violations = violations;
  }
}

export function checkGovernanceTampering(
  proposal: SelfImprovementProposalGuardInput,
): { blocked: boolean; violations: TamperViolation[] } {
  const violations: TamperViolation[] = [];

  for (const rawPath of proposal.touchedPaths) {
    const normalized = rawPath.replace(/\\/g, '/').trim();
    for (const rule of PROTECTED_PATH_PATTERNS) {
      if (rule.pattern.test(normalized)) {
        violations.push({
          surface: 'path',
          value: normalized,
          reason: rule.reason,
        });
        break;
      }
    }
  }

  for (const kind of proposal.targetKinds ?? []) {
    if (PROTECTED_TARGET_KIND_SET.has(kind)) {
      violations.push({
        surface: 'targetKind',
        value: kind,
        reason: `Protected targetKind "${kind}" cannot be modified by self-improvement (Q57/Q64).`,
      });
    }
  }

  return {
    blocked: violations.length > 0,
    violations,
  };
}

export function assertNoGovernanceTampering(
  proposal: SelfImprovementProposalGuardInput,
): void {
  const check = checkGovernanceTampering(proposal);
  if (check.blocked) {
    throw new GovernanceTamperError(
      `Self-improvement proposal blocked by structural tamper guard: ${check.violations
        .map((v) => `${v.surface}=${v.value} (${v.reason})`)
        .join('; ')}`,
      check.violations,
    );
  }
}

export interface GovernanceActorRecord {
  proposerId: string;
  implementerId: string;
  evaluatorId: string;
  approverId?: string;
  evaluatorSessionIsolated?: boolean;
  receivedPriorWorkerReasoning?: boolean;
}

export type SeparationViolationCode =
  | 'SELF_EVALUATION_FORBIDDEN'
  | 'INDEPENDENT_REVIEW_TAINTED'
  | 'SELF_APPROVAL_FORBIDDEN'
  | 'HUMAN_APPROVAL_REQUIRED'
  | 'PRE_APPROVED_POLICY_REQUIRED';

export class SeparationOfPowersError extends Error {
  readonly code: SeparationViolationCode;
  readonly actors: GovernanceActorRecord;

  constructor(code: SeparationViolationCode, message: string, actors: GovernanceActorRecord) {
    super(message);
    this.name = 'SeparationOfPowersError';
    this.code = code;
    this.actors = actors;
  }
}

export function assertSeparationOfPowers(input: {
  action: GovernanceActionCategory;
  actors: GovernanceActorRecord;
  isHumanApprover?: boolean;
  preApprovedPolicyId?: string;
}): void {
  const { action, actors } = input;
  const tier = evaluateActionPolicy(action);

  if (!actors.proposerId.trim() || !actors.implementerId.trim() || !actors.evaluatorId.trim()) {
    throw new Error('proposerId, implementerId, and evaluatorId must all be non-empty.');
  }

  if (actors.evaluatorId === actors.implementerId) {
    throw new SeparationOfPowersError(
      'SELF_EVALUATION_FORBIDDEN',
      `Implementer "${actors.implementerId}" cannot act as independent evaluator (Q64).`,
      actors,
    );
  }

  if (actors.receivedPriorWorkerReasoning === true || actors.evaluatorSessionIsolated === false) {
    throw new SeparationOfPowersError(
      'INDEPENDENT_REVIEW_TAINTED',
      'Independent evaluator must run in an isolated session without prior worker reasoning (P06/Q64).',
      actors,
    );
  }

  if (tier === 'approval-required') {
    if (!actors.approverId || !actors.approverId.trim()) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Action "${action}" requires an explicit human approverId (Q61/Q64).`,
        actors,
      );
    }
    if (
      actors.approverId === actors.implementerId ||
      actors.approverId === actors.proposerId ||
      actors.approverId === actors.evaluatorId
    ) {
      throw new SeparationOfPowersError(
        'SELF_APPROVAL_FORBIDDEN',
        `Approver "${actors.approverId}" cannot self-approve "${action}" when also acting as proposer/implementer/evaluator (Q64).`,
        actors,
      );
    }
    if (input.isHumanApprover === false) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Action "${action}" cannot be auto-approved by a non-human agent (Q61/Q64).`,
        actors,
      );
    }
  } else if (tier === 'policy-gated-auto') {
    if (!input.preApprovedPolicyId || !input.preApprovedPolicyId.trim()) {
      throw new SeparationOfPowersError(
        'PRE_APPROVED_POLICY_REQUIRED',
        `Policy-gated auto action "${action}" requires a preApprovedPolicyId (Q61).`,
        actors,
      );
    }
  }
}

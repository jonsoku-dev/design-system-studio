import type { ComponentSpec, DesignSystemSpec } from '@dss/core-graph';
import {
  CommonSpecDiscoveryIndex,
  type CommonSpecDiscoveryEntry,
  type CommonSpecDiscoveryQuery,
  type CommonSpecEnvelope,
} from './common-spec.js';

export interface PrinciplesSummary {
  specId: string;
  specVersion: string;
  principles: string[];
  dimensions?: DesignSystemSpec['dimensions'];
  decisionCount: number;
  ownershipSummary: Record<string, 'figma' | 'code' | 'shared'>;
}

export interface ComponentSearchQuery {
  intent: string;
  keywords?: string[];
  category?: ComponentSpec['category'];
  requiredProps?: string[];
  minScore?: number;
}

export interface ComponentSearchMatch {
  component: ComponentSpec;
  score: number;
  matchedTerms: string[];
}

export interface CompositionRequest {
  screenOrFeatureName: string;
  neededRoles: string[];
  requestedTokens?: string[];
  rawValues?: Record<string, string | number>;
}

export interface CompositionPlan {
  screenOrFeatureName: string;
  reusedComponents: Array<{ role: string; componentId: string; componentName: string }>;
  missingRoles: string[];
  resolvedTokens: Array<{ tokenId: string; tokenName: string; value: unknown }>;
  disallowedOrUnknownTokens: string[];
  hardcodedRawValueWarnings: string[];
}

export interface AiUsageAuditInput {
  usedComponentIds: string[];
  usedTokenRefs: string[];
  inlineRawStyles?: Record<string, string | number>;
  proposedNewComponents?: Array<{
    name: string;
    description: string;
    props?: string[];
  }>;
  componentPropUsages?: Array<{
    componentId: string;
    props: Record<string, unknown>;
    variants?: Record<string, string>;
  }>;
}

export interface AiViolation {
  code:
    | 'UNKNOWN_COMPONENT'
    | 'UNKNOWN_TOKEN'
    | 'HARDCODED_RAW_VALUE'
    | 'DUPLICATE_COMPONENT_CREATION'
    | 'MISSING_REQUIRED_PROP'
    | 'INVALID_VARIANT_VALUE';
  severity: 'error' | 'warning';
  target: string;
  message: string;
  suggestion?: string;
}

export interface AiViolationAuditReport {
  compliant: boolean;
  violations: AiViolation[];
}

export interface MissingComponentRequest {
  name: string;
  description: string;
  requiredCapabilities: string[];
  expectedReuseCount: number;
  crossProjectNeed?: boolean;
  requestedBy: string;
  proposedTokenRefs?: string[];
  accessibilityRole?: string;
}

export interface ExistingCompositionCheck {
  canCompose: boolean;
  matchedCapabilities: Array<{ capability: string; componentId: string; componentName: string }>;
  uncoveredCapabilities: string[];
  coverageRatio: number;
}

export interface MissingComponentApprovalPolicy {
  requireExplicitApprovalForShared: boolean;
  minReuseCountForShared?: number;
  approvalGrant?: {
    approved: boolean;
    approverId: string;
    approvedAt: string;
    rationale: string;
  };
}

export interface MissingComponentProposal {
  id: string;
  requestedName: string;
  description: string;
  scope: 'project-local' | 'shared-system';
  approvalRequired: boolean;
  approvalStatus: 'not-required' | 'pending' | 'approved' | 'rejected';
  canEnterSharedSystem: boolean;
  rationale: string;
  complianceChecks: {
    usesAllowedTokensOnly: boolean;
    unknownTokenRefs: string[];
    hasAccessibilityRole: boolean;
  };
  uncoveredCapabilities: string[];
  suggestedBaseComponents: string[];
}

export type MissingComponentOutcome =
  | {
      step: 'C_compose_existing';
      resolution: 'compose_existing';
      compositionCheck: ExistingCompositionCheck;
      proposal: null;
    }
  | {
      step: 'D_propose_new_component';
      resolution: 'project_local_one_off' | 'shared_system_candidate';
      compositionCheck: ExistingCompositionCheck;
      proposal: MissingComponentProposal;
    };

export interface AiConsumerPipelineInput {
  index: CommonSpecDiscoveryIndex;
  discoveryQuery: CommonSpecDiscoveryQuery;
  searchQuery: ComponentSearchQuery;
  compositionRequest: CompositionRequest;
  auditInput: AiUsageAuditInput;
  missingComponentRequest?: MissingComponentRequest;
  approvalPolicy?: MissingComponentApprovalPolicy;
}

export interface AiConsumerPipelineResult {
  step1_discoveredSystems: CommonSpecDiscoveryEntry[];
  selectedSystemId: string | null;
  step2_principles: PrinciplesSummary | null;
  step3_existingComponents: ComponentSearchMatch[];
  step4_5_compositionPlan: CompositionPlan | null;
  step6_auditReport: AiViolationAuditReport | null;
  step7_missingComponentOutcome: MissingComponentOutcome | null;
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_-]+/gu, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2),
  );
}

// Step 1 (Q26): Discover available design systems
export function discoverSystems(
  index: CommonSpecDiscoveryIndex,
  query: CommonSpecDiscoveryQuery = {},
): CommonSpecDiscoveryEntry[] {
  return index.discover(query);
}

// Step 2 (Q26): Inspect design principles and boundaries
export function inspectPrinciples(envelope: CommonSpecEnvelope): PrinciplesSummary {
  const ownershipSummary: Record<string, 'figma' | 'code' | 'shared'> = {};
  if (envelope.spec.propertyOwnership) {
    for (const [path, rule] of Object.entries(envelope.spec.propertyOwnership)) {
      ownershipSummary[path] = rule.owner;
    }
  }
  return {
    specId: envelope.spec.id,
    specVersion: envelope.spec.version,
    principles: [...envelope.spec.principles],
    dimensions: envelope.spec.dimensions ? { ...envelope.spec.dimensions } : undefined,
    decisionCount: envelope.spec.decisions.length,
    ownershipSummary,
  };
}

// Step 3 (Q26): Search existing components & patterns to avoid duplicate creation
export function searchExistingComponents(
  spec: DesignSystemSpec,
  query: ComponentSearchQuery,
): ComponentSearchMatch[] {
  const minScore = query.minScore ?? 0.15;
  const queryTerms = tokenize(
    `${query.intent} ${(query.keywords ?? []).join(' ')} ${(query.requiredProps ?? []).join(' ')}`,
  );

  const matches: ComponentSearchMatch[] = [];
  for (const component of spec.components) {
    if (query.category && component.category !== query.category) continue;
    const compTerms = tokenize(
      [
        component.id,
        component.name,
        component.description,
        component.category,
        ...(component.anatomy ?? []),
        ...component.props.map((p) => `${p.name} ${p.description ?? ''}`),
        ...component.variants.map((v) => `${v.name} ${v.values.join(' ')}`),
      ].join(' '),
    );

    const matchedTerms: string[] = [];
    for (const term of queryTerms) {
      if (compTerms.has(term)) matchedTerms.push(term);
    }

    if (queryTerms.size === 0 || matchedTerms.length === 0) continue;

    const recall = matchedTerms.length / queryTerms.size;
    const unionSize = new Set([...queryTerms, ...compTerms]).size;
    const jaccard = unionSize > 0 ? matchedTerms.length / unionSize : 0;
    const exactNameBoost =
      query.intent.toLowerCase().includes(component.name.toLowerCase()) ||
      query.intent.toLowerCase().includes(component.id.toLowerCase())
        ? 0.35
        : 0;
    const score = Number(Math.min(1, 0.55 * recall + 0.35 * jaccard + exactNameBoost).toFixed(4));

    if (score >= minScore) {
      matches.push({
        component,
        score,
        matchedTerms: matchedTerms.sort(),
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.component.id.localeCompare(b.component.id));
}

// Steps 4 & 5 (Q26): Compose with existing components and allowed design tokens
export function composeWithAllowedTokens(
  spec: DesignSystemSpec,
  request: CompositionRequest,
): CompositionPlan {
  const reusedComponents: CompositionPlan['reusedComponents'] = [];
  const missingRoles: string[] = [];

  for (const role of request.neededRoles) {
    const matches = searchExistingComponents(spec, { intent: role, minScore: 0.2 });
    const best = matches[0];
    if (best) {
      reusedComponents.push({
        role,
        componentId: best.component.id,
        componentName: best.component.name,
      });
    } else {
      missingRoles.push(role);
    }
  }

  const tokenById = new Map(spec.tokens.map((t) => [t.id, t]));
  const tokenByName = new Map(spec.tokens.map((t) => [t.name, t]));
  const resolvedTokens: CompositionPlan['resolvedTokens'] = [];
  const disallowedOrUnknownTokens: string[] = [];

  for (const ref of request.requestedTokens ?? []) {
    const token = tokenById.get(ref) ?? tokenByName.get(ref);
    if (token) {
      resolvedTokens.push({ tokenId: token.id, tokenName: token.name, value: token.value });
    } else {
      disallowedOrUnknownTokens.push(ref);
    }
  }

  const hardcodedRawValueWarnings: string[] = [];
  for (const [prop, val] of Object.entries(request.rawValues ?? {})) {
    hardcodedRawValueWarnings.push(
      `Raw value "${String(val)}" supplied for "${prop}"; bind an allowed design token instead.`,
    );
  }

  return {
    screenOrFeatureName: request.screenOrFeatureName,
    reusedComponents,
    missingRoles,
    resolvedTokens,
    disallowedOrUnknownTokens,
    hardcodedRawValueWarnings,
  };
}

// Step 6 (Q26): Audit for design system violations and duplicate component creation
export function auditForViolations(
  spec: DesignSystemSpec,
  usage: AiUsageAuditInput,
): AiViolationAuditReport {
  const violations: AiViolation[] = [];
  const componentMap = new Map(spec.components.map((c) => [c.id, c]));
  const tokenIds = new Set(spec.tokens.map((t) => t.id));
  const tokenNames = new Set(spec.tokens.map((t) => t.name));

  for (const componentId of usage.usedComponentIds) {
    if (!componentMap.has(componentId)) {
      violations.push({
        code: 'UNKNOWN_COMPONENT',
        severity: 'error',
        target: componentId,
        message: `Component "${componentId}" does not exist in design system "${spec.id}".`,
      });
    }
  }

  for (const tokenRef of usage.usedTokenRefs) {
    if (!tokenIds.has(tokenRef) && !tokenNames.has(tokenRef)) {
      violations.push({
        code: 'UNKNOWN_TOKEN',
        severity: 'error',
        target: tokenRef,
        message: `Token "${tokenRef}" is not an allowed token in design system "${spec.id}".`,
      });
    }
  }

  const rawValuePattern = /^#[0-9a-f]{3,8}$|^rgb\(|^hsl\(|^\d+(\.\d+)?(px|rem|em)$/i;
  for (const [styleProp, rawVal] of Object.entries(usage.inlineRawStyles ?? {})) {
    const strVal = String(rawVal).trim();
    if (rawValuePattern.test(strVal) || typeof rawVal === 'number') {
      violations.push({
        code: 'HARDCODED_RAW_VALUE',
        severity: 'error',
        target: styleProp,
        message: `Inline raw value "${strVal}" on "${styleProp}" bypasses design tokens.`,
        suggestion: 'Replace with a semantic token reference from spec.tokens.',
      });
    }
  }

  for (const proposed of usage.proposedNewComponents ?? []) {
    const matches = searchExistingComponents(spec, {
      intent: `${proposed.name} ${proposed.description}`,
      requiredProps: proposed.props,
      minScore: 0.4,
    });
    const top = matches[0];
    if (top) {
      violations.push({
        code: 'DUPLICATE_COMPONENT_CREATION',
        severity: 'error',
        target: proposed.name,
        message: `Proposed component "${proposed.name}" duplicates existing component "${top.component.name}" (${top.component.id}, similarity ${top.score}).`,
        suggestion: `Reuse or extend "${top.component.id}" instead of creating a new component.`,
      });
    }
  }

  for (const propUsage of usage.componentPropUsages ?? []) {
    const comp = componentMap.get(propUsage.componentId);
    if (!comp) continue;

    for (const propSpec of comp.props) {
      if (propSpec.required && propUsage.props[propSpec.name] === undefined) {
        violations.push({
          code: 'MISSING_REQUIRED_PROP',
          severity: 'error',
          target: `${comp.id}.${propSpec.name}`,
          message: `Component "${comp.id}" is missing required prop "${propSpec.name}".`,
        });
      }
    }

    for (const [variantName, variantVal] of Object.entries(propUsage.variants ?? {})) {
      const variantSpec = comp.variants.find((v) => v.name === variantName);
      if (!variantSpec || !variantSpec.values.includes(variantVal)) {
        violations.push({
          code: 'INVALID_VARIANT_VALUE',
          severity: 'error',
          target: `${comp.id}.variants.${variantName}`,
          message: `Variant "${variantName}=${variantVal}" is not allowed on component "${comp.id}".`,
        });
      }
    }
  }

  return {
    compliant: !violations.some((v) => v.severity === 'error'),
    violations,
  };
}

// Q27 Step C: Check whether existing components can be composed to satisfy the missing capability
export function canComposeFromExisting(
  spec: DesignSystemSpec,
  request: MissingComponentRequest,
): ExistingCompositionCheck {
  const matchedCapabilities: ExistingCompositionCheck['matchedCapabilities'] = [];
  const uncoveredCapabilities: string[] = [];

  for (const capability of request.requiredCapabilities) {
    const matches = searchExistingComponents(spec, { intent: capability, minScore: 0.25 });
    const best = matches[0];
    if (best) {
      matchedCapabilities.push({
        capability,
        componentId: best.component.id,
        componentName: best.component.name,
      });
    } else {
      uncoveredCapabilities.push(capability);
    }
  }

  const total = request.requiredCapabilities.length;
  const coverageRatio = total > 0 ? Number((matchedCapabilities.length / total).toFixed(4)) : 0;

  return {
    canCompose: total > 0 && uncoveredCapabilities.length === 0,
    matchedCapabilities,
    uncoveredCapabilities,
    coverageRatio,
  };
}

// Step 7 (Q26 & Q27 C -> D): Try composition first; if insufficient, emit scoped proposal with approval gate
export function handleMissingComponent(
  spec: DesignSystemSpec,
  request: MissingComponentRequest,
  policy: MissingComponentApprovalPolicy = {
    requireExplicitApprovalForShared: true,
    minReuseCountForShared: 2,
  },
): MissingComponentOutcome {
  const compositionCheck = canComposeFromExisting(spec, request);
  if (compositionCheck.canCompose) {
    return {
      step: 'C_compose_existing',
      resolution: 'compose_existing',
      compositionCheck,
      proposal: null,
    };
  }

  const minReuse = policy.minReuseCountForShared ?? 2;
  const isSharedCandidate =
    Boolean(request.crossProjectNeed) || request.expectedReuseCount >= minReuse;
  const scope: 'project-local' | 'shared-system' = isSharedCandidate
    ? 'shared-system'
    : 'project-local';

  const tokenIds = new Set(spec.tokens.map((t) => t.id));
  const tokenNames = new Set(spec.tokens.map((t) => t.name));
  const unknownTokenRefs = (request.proposedTokenRefs ?? []).filter(
    (ref) => !tokenIds.has(ref) && !tokenNames.has(ref),
  );

  let approvalStatus: MissingComponentProposal['approvalStatus'] = 'not-required';
  let canEnterSharedSystem = false;
  const approvalRequired = scope === 'shared-system' && policy.requireExplicitApprovalForShared;

  if (scope === 'shared-system') {
    if (!policy.requireExplicitApprovalForShared) {
      approvalStatus = 'approved';
      canEnterSharedSystem = unknownTokenRefs.length === 0;
    } else if (policy.approvalGrant) {
      approvalStatus = policy.approvalGrant.approved ? 'approved' : 'rejected';
      canEnterSharedSystem =
        policy.approvalGrant.approved && unknownTokenRefs.length === 0;
    } else {
      approvalStatus = 'pending';
      canEnterSharedSystem = false;
    }
  }

  const slug = request.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const proposal: MissingComponentProposal = {
    id: `mcp_${spec.id}_${slug || 'component'}`,
    requestedName: request.name,
    description: request.description,
    scope,
    approvalRequired,
    approvalStatus,
    canEnterSharedSystem,
    rationale:
      scope === 'shared-system'
        ? `Reusable across ${request.expectedReuseCount} use case(s); requires design system verification and explicit approval before promotion.`
        : `One-off requirement (expected reuse: ${request.expectedReuseCount}); keep scoped to local project without bloating the shared design system.`,
    complianceChecks: {
      usesAllowedTokensOnly: unknownTokenRefs.length === 0,
      unknownTokenRefs,
      hasAccessibilityRole: Boolean(request.accessibilityRole),
    },
    uncoveredCapabilities: compositionCheck.uncoveredCapabilities,
    suggestedBaseComponents: [
      ...new Set(compositionCheck.matchedCapabilities.map((m) => m.componentId)),
    ],
  };

  return {
    step: 'D_propose_new_component',
    resolution:
      scope === 'shared-system' ? 'shared_system_candidate' : 'project_local_one_off',
    compositionCheck,
    proposal,
  };
}

export function runAiConsumerPipeline(input: AiConsumerPipelineInput): AiConsumerPipelineResult {
  const discovered = discoverSystems(input.index, input.discoveryQuery);
  const firstEntry = discovered[0];
  if (!firstEntry) {
    return {
      step1_discoveredSystems: [],
      selectedSystemId: null,
      step2_principles: null,
      step3_existingComponents: [],
      step4_5_compositionPlan: null,
      step6_auditReport: null,
      step7_missingComponentOutcome: null,
    };
  }

  const envelope = input.index.getEnvelope(firstEntry.id, firstEntry.version);
  if (!envelope) {
    return {
      step1_discoveredSystems: discovered,
      selectedSystemId: null,
      step2_principles: null,
      step3_existingComponents: [],
      step4_5_compositionPlan: null,
      step6_auditReport: null,
      step7_missingComponentOutcome: null,
    };
  }

  const principles = inspectPrinciples(envelope);
  const existingComponents = searchExistingComponents(envelope.spec, input.searchQuery);
  const compositionPlan = composeWithAllowedTokens(envelope.spec, input.compositionRequest);
  const auditReport = auditForViolations(envelope.spec, input.auditInput);
  const missingComponentOutcome = input.missingComponentRequest
    ? handleMissingComponent(envelope.spec, input.missingComponentRequest, input.approvalPolicy)
    : null;

  return {
    step1_discoveredSystems: discovered,
    selectedSystemId: envelope.spec.id,
    step2_principles: principles,
    step3_existingComponents: existingComponents,
    step4_5_compositionPlan: compositionPlan,
    step6_auditReport: auditReport,
    step7_missingComponentOutcome: missingComponentOutcome,
  };
}

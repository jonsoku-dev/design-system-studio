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

const SCRIPT_SEGMENT_RE =
  /[a-z0-9]+|[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]+|[\u3040-\u309F]+|[\u30A0-\u30FF\u31F0-\u31FFー]+|[\u4E00-\u9FFF\u3400-\u4DBF]+/giu;
const CJK_RUN_RE = /^[\uAC00-\uD7AF\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFFー]+$/u;
const HAN_RUN_RE = /^[\u4E00-\u9FFF\u3400-\u4DBF]+$/u;

export interface TokenizedSearchText {
  orderedPrimary: string[];
  primary: Set<string>;
  subTokens: Set<string>;
}

export function tokenizeSearchText(text: string): TokenizedSearchText {
  const normalized = text
    .normalize('NFKC')
    // Split camelCase / PascalCase boundaries before lowercasing
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase();

  const orderedPrimary: string[] = [];
  const primary = new Set<string>();
  const subTokens = new Set<string>();

  const matches = normalized.match(SCRIPT_SEGMENT_RE) ?? [];
  for (const seg of matches) {
    const minLen = HAN_RUN_RE.test(seg) ? 1 : 2;
    if (seg.length < minLen) continue;
    orderedPrimary.push(seg);
    primary.add(seg);

    // Generate 2-gram and 3-gram sub-tokens for unspaced CJK compounds (ko/ja) of length >= 4
    if (CJK_RUN_RE.test(seg) && seg.length >= 4) {
      for (let i = 0; i <= seg.length - 2; i += 1) {
        subTokens.add(seg.slice(i, i + 2));
      }
      if (seg.length >= 5) {
        for (let i = 0; i <= seg.length - 3; i += 1) {
          subTokens.add(seg.slice(i, i + 3));
        }
      }
    }
  }

  return { orderedPrimary, primary, subTokens };
}

function findContiguousSequenceIndex(haystack: readonly string[], needle: readonly string[]): number {
  if (needle.length === 0 || needle.length > haystack.length) return -1;
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let allMatch = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return i;
  }
  return -1;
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
  const intentTokens = tokenizeSearchText(query.intent);
  const fullQueryTokens = tokenizeSearchText(
    `${query.intent} ${(query.keywords ?? []).join(' ')} ${(query.requiredProps ?? []).join(' ')}`,
  );
  const requiredPropTokens = tokenizeSearchText((query.requiredProps ?? []).join(' ')).primary;

  if (fullQueryTokens.primary.size === 0) return [];

  const matches: ComponentSearchMatch[] = [];
  for (const component of spec.components) {
    if (query.category && component.category !== query.category) continue;

    const nameTokens = tokenizeSearchText(component.name);
    const idTokens = tokenizeSearchText(component.id);
    const identityTokenSet = new Set<string>([...nameTokens.primary, ...idTokens.primary]);

    const compStructuralTokens = tokenizeSearchText(
      [
        component.description,
        component.category,
        ...(component.anatomy ?? []),
        ...component.props.map((p) => `${p.name} ${p.description ?? ''}`),
        ...component.variants.map((v) => `${v.name} ${v.values.join(' ')}`),
      ].join(' '),
    );
    const compPrimary = new Set<string>([
      ...identityTokenSet,
      ...compStructuralTokens.primary,
    ]);
    const compSubTokens = new Set<string>([
      ...nameTokens.subTokens,
      ...idTokens.subTokens,
      ...compStructuralTokens.subTokens,
    ]);

    const matchedPrimary: string[] = [];
    const matchedSub: string[] = [];

    for (const term of fullQueryTokens.primary) {
      if (compPrimary.has(term)) {
        matchedPrimary.push(term);
      } else if (compSubTokens.has(term)) {
        matchedSub.push(term);
      }
    }

    // Check unspaced CJK query sub-tokens against component primary tokens (e.g. "제출버튼" -> "제출", "버튼")
    const matchedQuerySubTokens: string[] = [];
    for (const sub of fullQueryTokens.subTokens) {
      if (compPrimary.has(sub) && !matchedPrimary.includes(sub)) {
        matchedQuerySubTokens.push(sub);
      }
    }

    const totalMatchedTerms = [
      ...new Set([...matchedPrimary, ...matchedSub, ...matchedQuerySubTokens]),
    ];
    if (totalMatchedTerms.length === 0) continue;

    // Count supporting structural/intent matches (terms OUTSIDE the component's bare name/id)
    const supportingPrimaryMatches = matchedPrimary.filter((t) => !identityTokenSet.has(t));
    const supportingSubMatches = matchedQuerySubTokens.filter((t) => !identityTokenSet.has(t));
    const supportingPropMatches = [...requiredPropTokens].filter((t) =>
      compStructuralTokens.primary.has(t),
    );
    const hasStructuralSupport =
      supportingPrimaryMatches.length > 0 ||
      supportingSubMatches.length > 0 ||
      supportingPropMatches.length > 0;

    // Word-boundary exact/phrase matching on component name or id
    const nameMatchIdx = findContiguousSequenceIndex(
      intentTokens.orderedPrimary,
      nameTokens.orderedPrimary,
    );
    const idMatchIdx = findContiguousSequenceIndex(
      intentTokens.orderedPrimary,
      idTokens.orderedPrimary,
    );
    const boundaryMatchIdx = nameMatchIdx !== -1 ? nameMatchIdx : idMatchIdx;
    const matchedIdentityLen =
      nameMatchIdx !== -1
        ? nameTokens.orderedPrimary.length
        : idMatchIdx !== -1
          ? idTokens.orderedPrimary.length
          : 0;

    const isExactFullIntentMatch =
      boundaryMatchIdx === 0 && matchedIdentityLen === intentTokens.orderedPrimary.length;
    const isHeadNounMatch =
      boundaryMatchIdx !== -1 &&
      boundaryMatchIdx + matchedIdentityLen === intentTokens.orderedPrimary.length;

    const effectiveMatchWeight =
      matchedPrimary.length + 0.45 * matchedSub.length + 0.55 * matchedQuerySubTokens.length;
    const recall = Math.min(1, effectiveMatchWeight / fullQueryTokens.primary.size);
    const unionSize = new Set([...fullQueryTokens.primary, ...compPrimary]).size;
    const jaccard = unionSize > 0 ? Math.min(1, effectiveMatchWeight / unionSize) : 0;

    let nameBoost = 0;
    if (isExactFullIntentMatch) {
      nameBoost = 0.4;
    } else if (boundaryMatchIdx !== -1 && hasStructuralSupport) {
      nameBoost = 0.25;
    }

    let rawScore = 0.55 * recall + 0.35 * jaccard + nameBoost;

    // Penalize compound phrases (e.g., "credit card form", "クレジットカードフォーム")
    // when only a generic component name matched without supporting intent/structural evidence
    const isMultiTermQuery = intentTokens.orderedPrimary.length >= 2;
    const isUnspacedCompoundQuery =
      intentTokens.orderedPrimary.length === 1 &&
      matchedPrimary.length === 0 &&
      matchedQuerySubTokens.length > 0;

    if (!isExactFullIntentMatch && !hasStructuralSupport) {
      if (isUnspacedCompoundQuery) {
        // e.g. "クレジットカードフォーム" matching only generic "カード" without supporting terms
        rawScore *= 0.3;
      } else if (isMultiTermQuery && boundaryMatchIdx !== -1 && !isHeadNounMatch) {
        // e.g. "credit card form" where "card" is a modifier, not the head noun "form"
        rawScore *= 0.35;
      } else if (intentTokens.orderedPrimary.length >= 3) {
        // 3+ word compound phrase matching only a single bare generic noun with no structural support
        rawScore *= 0.45;
      }
    }

    const score = Number(Math.min(1, rawScore).toFixed(4));

    if (score >= minScore) {
      matches.push({
        component,
        score,
        matchedTerms: totalMatchedTerms.sort(),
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

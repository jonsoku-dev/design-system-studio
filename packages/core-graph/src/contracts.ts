export const GRAPH_SCOPES = ['project', 'knowledge', 'design-system'] as const;
export type GraphScope = (typeof GRAPH_SCOPES)[number];

export const ENTITY_KINDS = [
  'InterviewRound',
  'UserDirective',
  'PolicyRule',
  'Requirement',
  'DesignDecision',
  'Specification',
  'DesignToken',
  'Component',
  'Property',
  'Variant',
  'State',
  'Interaction',
  'Pattern',
  'DomainComponent',
  'Template',
  'Module',
  'Function',
  'PublicAPI',
  'Documentation',
  'TestCase',
  'AcceptanceCriteria',
  'VerificationEvidence',
  'FailureRecord',
  'BenchmarkSource',
  'KnowledgePattern',
  'AntiPattern',
] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export const EDGE_RELATIONS = [
  'derives_from',
  'implements',
  'documents',
  'tests',
  'verifies',
  'invalidates',
  'depends_on',
  'conflicts_with',
  'inherits_from',
  'supersedes',
  'records_failure',
  'references',
] as const;
export type EdgeRelation = (typeof EDGE_RELATIONS)[number];

export const VERIFICATION_STATUSES = [
  'verified',
  'stale',
  'failed',
  'unknown',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

declare const GraphUrnBrand: unique symbol;
export type GraphUrn = string & { readonly [GraphUrnBrand]: 'GraphUrn' };

export interface ParsedGraphUrn {
  readonly urn: GraphUrn;
  readonly scope: GraphScope;
  readonly kind: EntityKind;
  readonly slug: string;
  readonly version: string;
}

const SCOPE_SET: ReadonlySet<string> = new Set(GRAPH_SCOPES);
const ENTITY_KIND_SET: ReadonlySet<string> = new Set(ENTITY_KINDS);
const EDGE_RELATION_SET: ReadonlySet<string> = new Set(EDGE_RELATIONS);
const VERIFICATION_STATUS_SET: ReadonlySet<string> = new Set(VERIFICATION_STATUSES);

const SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/;
const VERSION_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._+-]*$/;

export function isGraphScope(value: unknown): value is GraphScope {
  return typeof value === 'string' && SCOPE_SET.has(value);
}

export function isEntityKind(value: unknown): value is EntityKind {
  return typeof value === 'string' && ENTITY_KIND_SET.has(value);
}

export function isEdgeRelation(value: unknown): value is EdgeRelation {
  return typeof value === 'string' && EDGE_RELATION_SET.has(value);
}

export function isVerificationStatus(value: unknown): value is VerificationStatus {
  return typeof value === 'string' && VERIFICATION_STATUS_SET.has(value);
}

export function formatGraphUrn(parts: {
  scope: GraphScope;
  kind: EntityKind;
  slug: string;
  version: string;
}): GraphUrn {
  if (!isGraphScope(parts.scope)) {
    throw new Error(`Invalid GraphScope: ${String(parts.scope)}`);
  }
  if (!isEntityKind(parts.kind)) {
    throw new Error(`Invalid EntityKind: ${String(parts.kind)}`);
  }
  if (!SLUG_PATTERN.test(parts.slug)) {
    throw new Error(`Invalid URN slug: "${parts.slug}"`);
  }
  if (!VERSION_PATTERN.test(parts.version)) {
    throw new Error(`Invalid URN version: "${parts.version}"`);
  }
  return `urn:dss:${parts.scope}:${parts.kind}:${parts.slug}@${parts.version}` as GraphUrn;
}

export function tryParseGraphUrn(value: unknown): ParsedGraphUrn | null {
  if (typeof value !== 'string') return null;
  if (!value.startsWith('urn:dss:')) return null;
  const atIndex = value.lastIndexOf('@');
  if (atIndex === -1) return null;

  const version = value.slice(atIndex + 1);
  const body = value.slice('urn:dss:'.length, atIndex);

  const firstColon = body.indexOf(':');
  if (firstColon === -1) return null;
  const scope = body.slice(0, firstColon);

  const restAfterScope = body.slice(firstColon + 1);
  const secondColon = restAfterScope.indexOf(':');
  if (secondColon === -1) return null;
  const kind = restAfterScope.slice(0, secondColon);
  const slug = restAfterScope.slice(secondColon + 1);

  if (!isGraphScope(scope) || !isEntityKind(kind)) return null;
  if (!SLUG_PATTERN.test(slug) || !VERSION_PATTERN.test(version)) return null;

  return {
    urn: value as GraphUrn,
    scope,
    kind,
    slug,
    version,
  };
}

export function parseGraphUrn(value: unknown): ParsedGraphUrn {
  const parsed = tryParseGraphUrn(value);
  if (!parsed) {
    throw new Error(`Invalid Graph URN: "${String(value)}"`);
  }
  return parsed;
}

export function isGraphUrn(value: unknown): value is GraphUrn {
  return tryParseGraphUrn(value) !== null;
}

export interface GraphNode {
  id: GraphUrn;
  scope: GraphScope;
  kind: EntityKind;
  slug: string;
  version: string;
  title: string;
  summary?: string;
  status: VerificationStatus;
  sourcePath?: string;
  anchor?: string;
  sha256?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface GraphEdge {
  id: string;
  source: GraphUrn;
  relation: EdgeRelation;
  target: GraphUrn;
  metadata?: Record<string, unknown>;
  createdAt?: string;
}

export interface GraphDocument {
  scope: GraphScope;
  version: string;
  generatedAt?: string;
  sourceDigests?: Record<string, string>;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface TripleGraphBundle {
  version: string;
  project: GraphDocument;
  knowledge: GraphDocument;
  designSystem: GraphDocument;
  crossLinks: GraphEdge[];
}

export type PropertyOwner = 'figma' | 'code' | 'shared';
export type EditChannel = 'figma' | 'code' | 'studio' | 'ai' | 'plugin';

export interface PropertyOwnership {
  propertyPath: string;
  owner: PropertyOwner;
  rationale?: string;
  allowOverrideBy?: EditChannel[];
}

export interface IncomingPropertyChange {
  actor: string;
  channel: EditChannel;
  value: unknown;
  rationale?: string;
  timestamp: string;
}

export interface MergeConflict {
  id: string;
  propertyPath: string;
  owner: PropertyOwner;
  reason: 'concurrent_edit' | 'ownership_violation';
  baseValue: unknown;
  incomingChanges: IncomingPropertyChange[];
  impactedUrns: GraphUrn[];
  status: 'unresolved' | 'resolved';
  resolution?: {
    chosenValue: unknown;
    chosenActor: string;
    rationale: string;
    resolvedAt: string;
  };
}

export type TokenCategory =
  | 'color'
  | 'typography'
  | 'spacing'
  | 'radius'
  | 'shadow'
  | 'motion'
  | 'border'
  | 'zIndex'
  | 'breakpoint'
  | 'opacity'
  | 'custom';

export type TokenTier = 'primitive' | 'semantic' | 'component';

export interface TokenEntry {
  id: string;
  name: string;
  category: TokenCategory;
  tier: TokenTier;
  value: string | number | Record<string, unknown>;
  description?: string;
  references?: string[];
  ownership?: PropertyOwnership;
  modes?: Record<string, string | number | Record<string, unknown>>;
  urn?: GraphUrn;
}

export interface ComponentPropertySpec {
  name: string;
  type: string;
  required?: boolean;
  defaultValue?: unknown;
  description?: string;
  owner?: PropertyOwner;
}

export interface ComponentVariantSpec {
  name: string;
  values: string[];
  defaultValue?: string;
  description?: string;
}

export interface ComponentStateSpec {
  name: string;
  description?: string;
  tokenOverrides?: Record<string, string>;
}

export interface ComponentInteractionSpec {
  trigger: string;
  behavior: string;
  keyboard?: string[];
  motionToken?: string;
}

export interface ComponentSpec {
  id: string;
  name: string;
  category: 'primitive' | 'component' | 'pattern' | 'domain' | 'template';
  description: string;
  anatomy?: string[];
  props: ComponentPropertySpec[];
  variants: ComponentVariantSpec[];
  states: ComponentStateSpec[];
  interactions?: ComponentInteractionSpec[];
  tokenRefs: string[];
  accessibility?: {
    role?: string;
    keyboard?: string[];
    ariaAttributes?: string[];
    contrastRequirement?: string;
  };
  ownership?: Record<string, PropertyOwnership>;
  urn?: GraphUrn;
}

export interface DecisionAlternative {
  option: string;
  pros?: string[];
  cons?: string[];
  rejectedReason?: string;
}

export interface DecisionRationale {
  id: string;
  decisionUrn?: GraphUrn;
  title: string;
  purpose: string;
  chosen: string;
  alternatives: DecisionAlternative[];
  impact: string[];
  verificationStatus: VerificationStatus;
  sources?: string[];
  decidedAt: string;
  updatedAt?: string;
  author?: string;
}

export interface DesignSystemDimensions {
  purpose?: string;
  style?: string;
  distribution?: string;
  expression?: string;
  platforms?: string[];
}

export interface DesignSystemSpec {
  id: string;
  name: string;
  version: string;
  description?: string;
  extends?: {
    baseSystemId: string;
    pinnedVersion: string;
  };
  dimensions?: DesignSystemDimensions;
  principles: string[];
  tokens: TokenEntry[];
  components: ComponentSpec[];
  decisions: DecisionRationale[];
  propertyOwnership?: Record<string, PropertyOwnership>;
  knowledgeVersion?: string;
  urn?: GraphUrn;
  metadata?: Record<string, unknown>;
}

export type KnowledgeVisibility = 'public' | 'personal' | 'private';

export interface BenchmarkSourceSummary {
  id: string;
  name: string;
  kind: 'ui-library' | 'product-system' | 'reference-site' | 'internal-library';
  repoOrUrl: string;
  version: string;
  license: string;
  redistributable: boolean;
  visibility: KnowledgeVisibility;
  analyzedAt: string;
  componentsAnalyzed: string[];
  summary?: string;
  urn?: GraphUrn;
}

export type KnowledgePatternCategory =
  | 'design-principle'
  | 'component-pattern'
  | 'visual-pattern'
  | 'interaction-pattern'
  | 'domain-knowledge'
  | 'anti-pattern';

export interface KnowledgePatternEntry {
  id: string;
  title: string;
  category: KnowledgePatternCategory;
  summary: string;
  guidance: string;
  tradeoffs?: {
    pros: string[];
    cons: string[];
  };
  sourceIds: string[];
  visibility: KnowledgeVisibility;
  tags: string[];
  verified: boolean;
  urn?: GraphUrn;
}

export interface KnowledgeCatalog {
  version: string;
  generatedAt: string;
  sources: BenchmarkSourceSummary[];
  patterns: KnowledgePatternEntry[];
  antiPatterns: KnowledgePatternEntry[];
  decisions: DecisionRationale[];
}

export interface InheritancePolicy {
  baseSystemId: string;
  pinnedVersion: string;
  autoAcceptNonConflicting?: boolean;
  protectedPaths: string[];
  allowedUpstreamCategories?: string[];
  requireApprovalForBreaking?: boolean;
}

export type FailureCategory =
  | 'personal-preference'
  | 'general-defect'
  | 'regression'
  | 'verification-failure'
  | 'generation-failure';

export type FailureRecordStatus = 'active' | 'reevaluate-eligible' | 'resolved';

export interface FailureRecordEntry {
  id: string;
  urn?: GraphUrn;
  scope: GraphScope;
  targetUrns: GraphUrn[];
  category: FailureCategory;
  problem: string;
  hypothesis: string;
  attempt: string;
  diff: string;
  failedCheck: string;
  cause: string;
  retryCondition: string;
  environmentContext?: Record<string, string>;
  tags?: string[];
  recordedAt: string;
  reevaluatedAt?: string;
  status: FailureRecordStatus;
}

export type EvidenceKind =
  | 'unit-test'
  | 'integration-test'
  | 'visual-regression'
  | 'a11y-audit'
  | 'contrast-check'
  | 'typecheck'
  | 'build'
  | 'blind-eval'
  | 'manual-review'
  | 'graph-check';

export interface VerificationEvidenceRecord {
  id: string;
  urn: GraphUrn;
  targetUrns: GraphUrn[];
  kind: EvidenceKind;
  status: VerificationStatus;
  command?: string;
  summary: string;
  artifactPaths?: string[];
  recordedAt: string;
  invalidatedAt?: string;
  invalidatedBy?: GraphUrn[];
  invalidationReason?: string;
}

export function createEdgeId(
  source: GraphUrn,
  relation: EdgeRelation,
  target: GraphUrn,
): string {
  return `${source}--${relation}-->${target}`;
}

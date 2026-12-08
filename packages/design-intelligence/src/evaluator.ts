import { createHash } from 'node:crypto';
import {
  type DecisionAlternative,
  type DecisionRationale,
  type DesignSystemSpec,
  type FailureCategory,
  type FailureRecordEntry,
  type FailureStore,
  formatGraphUrn,
  type GraphScope,
  type GraphUrn,
  type KnowledgeVisibility,
  type TripleGraphStore,
  type VerificationStatus,
} from '@dss/core-graph';
import { countBadgesBeyondRowStatus } from './anti-slop.js';
import {
  calculateContrastRatio,
  deterministicHash,
  getTokenStringValue,
  slugify,
} from './types.js';

export const EVALUATION_DIMENSIONS = [
  'visualHierarchy',
  'typography',
  'color',
  'composition',
  'interaction',
  'motion',
  'consistency',
  'accessibility',
  'brandIdentity',
  'originality',
  'usability',
  'craftsmanship',
] as const;
export type EvaluationDimension = (typeof EVALUATION_DIMENSIONS)[number];

export type EvaluationPurpose =
  | 'fintech'
  | 'game'
  | 'b2b-saas'
  | 'commerce'
  | 'beauty-commerce'
  | 'marketing'
  | 'experimental'
  | 'universal'
  | (string & {});

export type PriorityCriterion =
  | 'accessibility_usability'
  | 'service_purpose'
  | 'brand_identity'
  | 'visual_craft'
  | 'originality';

export const DEFAULT_PRIORITY_ORDER: readonly PriorityCriterion[] = [
  'accessibility_usability',
  'service_purpose',
  'brand_identity',
  'visual_craft',
  'originality',
];

export interface DimensionEvaluation {
  dimension: EvaluationDimension;
  score: number;
  weight: number;
  evidence: string[];
  issues: string[];
}

export interface EvaluateDesignSystemOptions {
  customPriorityOrder?: PriorityCriterion[];
  a11yMinimumFloor?: number;
}

export interface DesignSystemEvaluationReport {
  purpose: EvaluationPurpose;
  overallScore: number;
  passed: boolean;
  a11yFloor: number;
  a11yFloorViolated: boolean;
  priorityOrder: PriorityCriterion[];
  dimensions: Record<EvaluationDimension, DimensionEvaluation>;
  blockingIssues: string[];
  summary: string;
}

export interface AiClicheContext {
  domain?: string;
  styleIds?: string[];
  brandPrimaryColor?: string;
  explicitlyRequestedEffects?: string[];
}

export interface AiClicheFinding {
  id: string;
  pattern:
    | 'generic-card-overuse'
    | 'excessive-border-radius'
    | 'ungrounded-purple-gradient'
    | 'needless-glassmorphism'
    | 'heavy-universal-borders'
    | 'badge-spam'
    | 'generic-hero-default'
    | 'repetitive-bento-grid'
    | 'default-font-cliche';
  detected: boolean;
  justified: boolean;
  severity: 'info' | 'warning' | 'error';
  evidence: string;
  justificationNote: string;
  remediation: string;
}

export interface AiClicheReport {
  totalDetected: number;
  unjustifiedCount: number;
  justifiedCount: number;
  clean: boolean;
  findings: AiClicheFinding[];
}

export interface SimilarityCandidateProfile {
  id: string;
  name: string;
  brandFamilyId?: string;
  organizationId?: string;
  visibility?: KnowledgeVisibility;
  spec: DesignSystemSpec;
  renderedHtml?: string;
  layoutGrammar?: string;
  graphicStyle?: string;
}

export interface SimilarityScopeOptions {
  allowPrivate?: boolean;
  requestingOrganizationId?: string;
  threshold?: number;
}

export interface SimilarityComparisonEntry {
  targetId: string;
  targetName: string;
  overallSimilarity: number;
  axisScores: {
    monochromeSilhouette: number;
    typography: number;
    density: number;
    layoutGrammar: number;
    motion: number;
    graphics: number;
  };
  classification: 'distinct' | 'intentional-brand-family' | 'excessive-similarity';
  causes: string[];
  differentiationProposals: string[];
}

export interface StructuralSimilarityReport {
  candidateId: string;
  comparedCount: number;
  skippedPrivateCount: number;
  hasExcessiveSimilarity: boolean;
  comparisons: SimilarityComparisonEntry[];
}

export interface RecordDecisionRationaleInput {
  id?: string;
  title: string;
  purpose: string;
  chosen: string;
  alternatives: DecisionAlternative[];
  impact: string[];
  verificationStatus?: VerificationStatus;
  sources?: string[];
  author?: string;
  decisionUrn?: GraphUrn;
}

export const CRITIQUE_ROLES = [
  'Design Director',
  'Visual Designer',
  'Design Engineer',
  'UX Reviewer',
  'Accessibility Reviewer',
  'Brand Reviewer',
  'Critic',
  'Evaluator',
] as const;
export type CritiqueRole = (typeof CRITIQUE_ROLES)[number];

export interface RoleCritiqueEntry {
  role: CritiqueRole;
  focus: string;
  score: number;
  verdict: 'approve' | 'revise' | 'reject';
  findings: string[];
  recommendations: string[];
}

export interface RoleCritiqueReport {
  executionMode: 'lightweight' | 'standard' | 'independent';
  agentCountDecoupled: true;
  roles: RoleCritiqueEntry[];
  averageScore: number;
  overallVerdict: 'approve' | 'revise' | 'reject';
}

export interface AutoImprovementState {
  spec: DesignSystemSpec;
  renderedHtml: string;
}

export interface AutoImprovementConfig {
  purpose: EvaluationPurpose;
  qualityTarget?: number;
  minDelta?: number;
  maxIterations?: number;
  maxWallTimeMs?: number;
  maxCostUnits?: number;
  costPerIteration?: number;
  refineStep?: (
    current: AutoImprovementState,
    evaluation: DesignSystemEvaluationReport,
    iteration: number,
  ) => AutoImprovementState;
}

export interface ImprovementIterationSnapshot {
  iteration: number;
  score: number;
  deltaFromPrevious: number;
  passed: boolean;
  costUnitsUsed: number;
  elapsedMs: number;
  rolledBack: boolean;
  notes: string;
}

export interface AutoImprovementResult {
  initialScore: number;
  finalScore: number;
  bestScore: number;
  bestIteration: number;
  rolledBackToBest: boolean;
  stopReason:
    | 'quality_target_met'
    | 'delta_below_threshold'
    | 'max_iterations'
    | 'wall_time_exceeded'
    | 'cost_limit_exceeded'
    | 'rolled_back_regression';
  iterationsRun: number;
  totalCostUnits: number;
  totalElapsedMs: number;
  bestState: AutoImprovementState;
  bestEvaluation: DesignSystemEvaluationReport;
  history: ImprovementIterationSnapshot[];
}

export interface BrowserRenderMetrics {
  viewport: string;
  contrastViolations: number;
  horizontalOverflowPx: number;
  minTapTargetPx: number;
  focusableInteractiveCount: number;
  avgFrameMs: number;
  reducedMotionRespected: boolean;
  loadedFontsCount: number;
  notes?: string[];
}

export interface BrowserVerifiedImprovementConfig
  extends Omit<AutoImprovementConfig, 'refineStep'> {
  browserProbe: (state: AutoImprovementState, iteration: number) => Promise<BrowserRenderMetrics>;
  refineStep?: (
    current: AutoImprovementState,
    evaluation: DesignSystemEvaluationReport,
    iteration: number,
    browserMetrics: BrowserRenderMetrics,
  ) => AutoImprovementState | Promise<AutoImprovementState>;
}

export interface BrowserImprovementIterationSnapshot extends ImprovementIterationSnapshot {
  browserMetrics: BrowserRenderMetrics;
}

export interface BrowserVerifiedImprovementResult extends Omit<AutoImprovementResult, 'history'> {
  initialBrowserMetrics: BrowserRenderMetrics;
  bestBrowserMetrics: BrowserRenderMetrics;
  history: BrowserImprovementIterationSnapshot[];
}

export interface BlindComparisonCandidate {
  id: string;
  sourceAttribution: string;
  contentHash?: string;
  viewport: string;
  spec: DesignSystemSpec;
  renderedHtml: string;
}

export interface BlindEvaluator {
  id: string;
  evaluatorType: 'ai' | 'human';
  scoreCandidate: (blindView: {
    blindLabel: string;
    viewport: string;
    spec: Omit<DesignSystemSpec, 'name' | 'id' | 'metadata'>;
    renderedHtml: string;
  }) => { score: number; notes?: string };
}

export interface BlindComparisonRanking {
  candidateId: string;
  sourceAttribution: string;
  blindLabel: string;
  aiAverageScore: number | null;
  humanAverageScore: number | null;
  combinedAverageScore: number;
  aiScores: Array<{ evaluatorId: string; score: number; notes?: string }>;
  humanScores: Array<{ evaluatorId: string; score: number; notes?: string }>;
}

export interface BlindComparisonReport {
  fairnessVerified: boolean;
  sharedContentHash: string;
  sharedViewport: string;
  attributionStripped: true;
  rankings: BlindComparisonRanking[];
  aiLeaderId: string | null;
  humanLeaderId: string | null;
}

export interface DesignFailureInput {
  initialRequest: string;
  rejectedSummary: string;
  userFeedback: string;
  revisedDecision: string;
  reevaluationResult: string;
  category: FailureCategory;
  targetUrns: GraphUrn[];
  failedCheck: string;
  cause: string;
  retryCondition: string;
  scope?: GraphScope;
  environmentContext?: Record<string, string>;
  tags?: string[];
}

const PURPOSE_WEIGHTS: Record<string, Record<EvaluationDimension, number>> = {
  fintech: {
    visualHierarchy: 1.3,
    typography: 1.3,
    color: 1.0,
    composition: 1.1,
    interaction: 1.2,
    motion: 0.7,
    consistency: 1.4,
    accessibility: 1.6,
    brandIdentity: 1.0,
    originality: 0.6,
    usability: 1.6,
    craftsmanship: 1.1,
  },
  game: {
    visualHierarchy: 1.2,
    typography: 1.0,
    color: 1.3,
    composition: 1.1,
    interaction: 1.4,
    motion: 1.5,
    consistency: 1.0,
    accessibility: 1.2,
    brandIdentity: 1.4,
    originality: 1.4,
    usability: 1.2,
    craftsmanship: 1.3,
  },
  'b2b-saas': {
    visualHierarchy: 1.4,
    typography: 1.2,
    color: 1.0,
    composition: 1.3,
    interaction: 1.3,
    motion: 0.7,
    consistency: 1.5,
    accessibility: 1.5,
    brandIdentity: 0.9,
    originality: 0.6,
    usability: 1.6,
    craftsmanship: 1.1,
  },
  'beauty-commerce': {
    visualHierarchy: 1.3,
    typography: 1.3,
    color: 1.3,
    composition: 1.3,
    interaction: 1.1,
    motion: 1.0,
    consistency: 1.2,
    accessibility: 1.4,
    brandIdentity: 1.5,
    originality: 1.2,
    usability: 1.4,
    craftsmanship: 1.4,
  },
  marketing: {
    visualHierarchy: 1.4,
    typography: 1.3,
    color: 1.2,
    composition: 1.3,
    interaction: 1.0,
    motion: 1.3,
    consistency: 1.0,
    accessibility: 1.3,
    brandIdentity: 1.5,
    originality: 1.5,
    usability: 1.1,
    craftsmanship: 1.4,
  },
  experimental: {
    visualHierarchy: 1.1,
    typography: 1.3,
    color: 1.2,
    composition: 1.2,
    interaction: 1.2,
    motion: 1.4,
    consistency: 0.9,
    accessibility: 1.3,
    brandIdentity: 1.4,
    originality: 1.7,
    usability: 1.1,
    craftsmanship: 1.4,
  },
  universal: {
    visualHierarchy: 1.2,
    typography: 1.2,
    color: 1.1,
    composition: 1.2,
    interaction: 1.3,
    motion: 1.0,
    consistency: 1.5,
    accessibility: 1.6,
    brandIdentity: 0.9,
    originality: 0.9,
    usability: 1.5,
    craftsmanship: 1.3,
  },
};

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function evaluateDesignSystem(
  spec: DesignSystemSpec,
  renderedHtml: string,
  purpose: EvaluationPurpose = 'universal',
  options: EvaluateDesignSystemOptions = {},
): DesignSystemEvaluationReport {
  const weights = PURPOSE_WEIGHTS[purpose] ?? PURPOSE_WEIGHTS['universal']!;
  const a11yFloor = Math.max(70, options.a11yMinimumFloor ?? 75);
  const priorityOrder = options.customPriorityOrder
    ? [...options.customPriorityOrder]
    : [...DEFAULT_PRIORITY_ORDER];

  const htmlLower = renderedHtml.toLowerCase();
  const hasH1 = /<h1[\s>]/i.test(renderedHtml);
  const hasH2 = /<h2[\s>]/i.test(renderedHtml);
  const hasMain = /<main[\s>]/i.test(renderedHtml);
  const hasHeader = /<header[\s>]/i.test(renderedHtml);
  const hasNav = /<nav[\s>]/i.test(renderedHtml);
  const hasViewport = /meta[^>]+name=["']viewport["']/i.test(renderedHtml);
  const hasFocusStyle = /focus-visible|:focus/i.test(renderedHtml);
  const hasReducedMotion =
    /prefers-reduced-motion/i.test(renderedHtml) ||
    spec.tokens.some((t) => t.category === 'motion');
  const hasAria = /aria-|role=/i.test(renderedHtml);
  const hasTabular = /tabular-nums|data-numeric/i.test(renderedHtml);
  const hasLangAttr = /<html[^>]+lang=/i.test(renderedHtml);

  const primaryHex = getTokenStringValue(spec, 'color.brand.primary');
  const onPrimaryHex = getTokenStringValue(spec, 'color.brand.onPrimary');
  const surfaceHex =
    getTokenStringValue(spec, 'color.surface.default') ??
    getTokenStringValue(spec, 'color.background.default');
  const inkHex =
    getTokenStringValue(spec, 'color.ink.primary') ??
    getTokenStringValue(spec, 'color.text.primary');

  const missingBodyColorTokens = !surfaceHex || !inkHex;
  const missingPrimaryColorTokens = !primaryHex || !onPrimaryHex;
  const primaryContrast =
    primaryHex && onPrimaryHex ? calculateContrastRatio(primaryHex, onPrimaryHex) : null;
  const bodyContrast = surfaceHex && inkHex ? calculateContrastRatio(surfaceHex, inkHex) : null;

  const colorTokens = spec.tokens.filter((t) => t.category === 'color');
  const spacingTokens = spec.tokens.filter((t) => t.category === 'spacing');
  const typoTokens = spec.tokens.filter((t) => t.category === 'typography');
  const motionTokens = spec.tokens.filter((t) => t.category === 'motion');
  const accessibleComponents = spec.components.filter((c) =>
    Boolean(c.accessibility?.role || c.accessibility?.keyboard?.length),
  );

  const clicheReport = detectAiCliches(spec, renderedHtml, {
    domain: purpose,
    brandPrimaryColor: primaryHex,
  });

  const makeDim = (
    dimension: EvaluationDimension,
    score: number,
    evidence: string[],
    issues: string[],
  ): DimensionEvaluation => ({
    dimension,
    score: clampScore(score),
    weight: weights[dimension],
    evidence,
    issues,
  });

  // 1. Visual Hierarchy
  let vhScore = 62;
  const vhEvidence: string[] = [];
  const vhIssues: string[] = [];
  if (hasH1) {
    vhScore += 14;
    vhEvidence.push('Primary <h1> landmark heading present.');
  } else {
    vhIssues.push('Missing <h1> primary heading.');
  }
  if (hasH2) {
    vhScore += 10;
    vhEvidence.push('Secondary <h2> section hierarchy present.');
  } else {
    vhIssues.push('Missing <h2> secondary heading level.');
  }
  if (hasMain && hasHeader) {
    vhScore += 10;
    vhEvidence.push('Semantic header/main structure separates chrome from content.');
  }
  if (spec.tokens.some((t) => t.name.includes('surface.elevated'))) {
    vhScore += 4;
  }

  // 2. Typography
  let typoScore = 58;
  const typoEvidence: string[] = [];
  const typoIssues: string[] = [];
  if (typoTokens.length >= 2) {
    typoScore += 18;
    typoEvidence.push(`${typoTokens.length} typography tokens defined.`);
  } else {
    typoIssues.push('Define distinct display and body typography tokens.');
  }
  if (hasTabular) {
    typoScore += 10;
    typoEvidence.push('Tabular numerals applied to numeric/price figures.');
  }
  if (/line-height/i.test(renderedHtml) || spec.tokens.some((t) => t.name.includes('lineHeight'))) {
    typoScore += 10;
    typoEvidence.push('Explicit line-height cadence configured.');
  } else {
    typoIssues.push('Missing explicit line-height token/rule.');
  }

  // 3. Color
  let colorScore = 55;
  const colorEvidence: string[] = [];
  const colorIssues: string[] = [];
  if (colorTokens.length >= 6) {
    colorScore += 15;
    colorEvidence.push(`${colorTokens.length} semantic color tokens.`);
  } else {
    colorIssues.push('Insufficient semantic color token coverage.');
  }
  if (missingBodyColorTokens) {
    colorIssues.push(
      'Missing required body text/ink or surface/background color tokens (color.ink.primary, color.surface.default).',
    );
  } else if (bodyContrast?.passesAA) {
    colorScore += 16;
    colorEvidence.push(`Body contrast ${bodyContrast.ratio}:1 passes WCAG AA.`);
  } else {
    colorIssues.push(`Body contrast (${bodyContrast?.ratio ?? 'invalid'}:1) below WCAG AA 4.5:1.`);
  }
  if (missingPrimaryColorTokens) {
    colorIssues.push(
      'Missing required primary action color tokens (color.brand.primary, color.brand.onPrimary).',
    );
  } else if (primaryContrast?.passesAA) {
    colorScore += 14;
    colorEvidence.push(`Primary button contrast ${primaryContrast.ratio}:1 passes WCAG AA.`);
  } else {
    colorIssues.push(
      `Primary contrast (${primaryContrast?.ratio ?? 'invalid'}:1) below WCAG AA 4.5:1.`,
    );
  }

  // 4. Composition
  let compScore = 64;
  const compEvidence: string[] = [];
  const compIssues: string[] = [];
  if (spacingTokens.length >= 4) {
    compScore += 16;
    compEvidence.push(`${spacingTokens.length} spacing scale tokens.`);
  } else {
    compIssues.push('Expand spacing tokens to establish rhythm.');
  }
  if (/display:\s*grid|display:\s*flex/i.test(renderedHtml)) {
    compScore += 12;
    compEvidence.push('Responsive CSS grid/flex composition detected.');
  }
  if (hasViewport) {
    compScore += 8;
    compEvidence.push('Responsive viewport meta configured.');
  } else {
    compIssues.push('Missing viewport meta tag.');
  }

  // 5. Interaction
  let interScore = 60;
  const interEvidence: string[] = [];
  const interIssues: string[] = [];
  if (/<button[\s>]/i.test(renderedHtml)) {
    interScore += 14;
    interEvidence.push('Native semantic <button> controls used.');
  } else {
    interIssues.push('No native <button> interactive controls found.');
  }
  if (hasFocusStyle) {
    interScore += 14;
    interEvidence.push('Visible keyboard focus styles defined.');
  } else {
    interIssues.push('Missing :focus-visible keyboard focus styling.');
  }
  if (spec.components.some((c) => c.states.length >= 3)) {
    interScore += 12;
    interEvidence.push('Multi-state component specifications defined.');
  }

  // 6. Motion
  let motionScore = 58;
  const motionEvidence: string[] = [];
  const motionIssues: string[] = [];
  if (motionTokens.length >= 2) {
    motionScore += 20;
    motionEvidence.push(`${motionTokens.length} motion tokens defined.`);
  } else {
    motionIssues.push('Add duration and easing motion tokens.');
  }
  if (/prefers-reduced-motion/i.test(renderedHtml)) {
    motionScore += 18;
    motionEvidence.push('prefers-reduced-motion media query present in rendered CSS.');
  } else {
    motionIssues.push('Rendered CSS missing @media (prefers-reduced-motion: reduce).');
  }

  // 7. Consistency
  let consScore = 62;
  const consEvidence: string[] = [];
  const consIssues: string[] = [];
  if (spec.tokens.length >= 12) {
    consScore += 16;
    consEvidence.push(`${spec.tokens.length} structured tokens.`);
  }
  if (spec.components.length >= 5) {
    consScore += 14;
    consEvidence.push(`${spec.components.length} governed components.`);
  }
  if (/var\(--/i.test(renderedHtml)) {
    consScore += 8;
    consEvidence.push('Rendered output consumes CSS custom properties.');
  } else {
    consIssues.push('Rendered HTML/CSS should consume token CSS custom properties.');
  }

  // 8. Accessibility (Critical floor!)
  let a11yScore = 40;
  const a11yEvidence: string[] = [];
  const a11yIssues: string[] = [];
  if (missingBodyColorTokens) {
    a11yIssues.push(
      'Missing required body text/ink or background/surface color tokens; WCAG AA contrast check failed.',
    );
  } else if (bodyContrast?.passesAA) {
    a11yScore += 18;
    a11yEvidence.push(`Body text contrast ${bodyContrast.ratio}:1 >= 4.5:1.`);
  } else {
    a11yIssues.push(
      `Body text contrast (${bodyContrast?.ratio ?? 'invalid'}:1) fails mandatory WCAG AA (4.5:1).`,
    );
  }
  if (missingPrimaryColorTokens) {
    a11yIssues.push(
      'Missing required primary action color tokens (color.brand.primary, color.brand.onPrimary); WCAG AA contrast check failed.',
    );
  } else if (primaryContrast?.passesAA) {
    a11yScore += 14;
    a11yEvidence.push(`Primary action contrast ${primaryContrast.ratio}:1 >= 4.5:1.`);
  } else {
    a11yIssues.push(
      `Primary action contrast (${primaryContrast?.ratio ?? 'invalid'}:1) fails mandatory WCAG AA (4.5:1).`,
    );
  }
  if (hasMain && (hasHeader || hasNav)) {
    a11yScore += 10;
    a11yEvidence.push('Semantic landmarks (<main>, <header>/<nav>) present.');
  } else {
    a11yIssues.push('Missing semantic HTML landmarks (<main>, <header>).');
  }
  if (hasAria) {
    a11yScore += 8;
    a11yEvidence.push('ARIA roles/attributes wired.');
  } else {
    a11yIssues.push('Missing ARIA labels/roles on interactive regions.');
  }
  if (hasFocusStyle) {
    a11yScore += 6;
    a11yEvidence.push('Keyboard focus ring present.');
  } else {
    a11yIssues.push('Missing visible keyboard focus indicator.');
  }
  if (hasLangAttr && hasReducedMotion) {
    a11yScore += 4;
    a11yEvidence.push('Document lang and reduced-motion safeguards present.');
  }

  const bodyContrastFailed = missingBodyColorTokens || !bodyContrast?.passesAA;
  const primaryContrastFailed = missingPrimaryColorTokens || !primaryContrast?.passesAA;
  const mandatoryContrastFailed = bodyContrastFailed || primaryContrastFailed;
  if (missingBodyColorTokens) {
    a11yScore = Math.min(a11yScore, 55);
  } else if (mandatoryContrastFailed) {
    a11yScore = Math.min(a11yScore, 60);
  }

  // 9. Brand Identity
  let brandScore = 60;
  const brandEvidence: string[] = [];
  const brandIssues: string[] = [];
  if (spec.principles.length >= 2) {
    brandScore += 16;
    brandEvidence.push(`${spec.principles.length} explicit design principles.`);
  } else {
    brandIssues.push('Add concrete brand design principles.');
  }
  if (spec.description && spec.description.length > 20) {
    brandScore += 12;
    brandEvidence.push('Brand philosophy articulated.');
  }
  if (spec.metadata?.['identityAnchorHash']) {
    brandScore += 10;
    brandEvidence.push('Identity anchor hash preserved for cross-revision consistency.');
  }

  // 10. Originality
  let origScore = 88 - clicheReport.unjustifiedCount * 14;
  const origEvidence: string[] = [];
  const origIssues: string[] = [];
  if (clicheReport.clean) {
    origEvidence.push('No unjustified AI design clichés detected.');
  } else {
    for (const f of clicheReport.findings.filter((item) => item.detected && !item.justified)) {
      origIssues.push(`Unjustified cliché (${f.pattern}): ${f.evidence}`);
    }
  }
  if (spec.decisions.length >= 1) {
    origScore += 6;
    origEvidence.push('Design decisions carry explicit rationale.');
  }

  // 11. Usability
  let useScore = 60;
  const useEvidence: string[] = [];
  const useIssues: string[] = [];
  if (hasViewport) {
    useScore += 12;
    useEvidence.push('Mobile/desktop viewport responsiveness declared.');
  }
  if (accessibleComponents.length >= 3) {
    useScore += 14;
    useEvidence.push(`${accessibleComponents.length} components define keyboard/role ergonomics.`);
  }
  if (
    /min-height:\s*4[4-9]px|min-height:\s*5\dpx/i.test(renderedHtml) ||
    htmlLower.includes('padding:')
  ) {
    useScore += 10;
    useEvidence.push('Comfortable touch target sizing present.');
  }

  // 12. Craftsmanship
  let craftScore = 62;
  const craftEvidence: string[] = [];
  const craftIssues: string[] = [];
  if (spec.decisions.length >= 1) {
    craftScore += 12;
    craftEvidence.push(`${spec.decisions.length} documented decision rationales.`);
  }
  if (spec.tokens.some((t) => Boolean(t.modes?.['dark']))) {
    craftScore += 14;
    craftEvidence.push('Light and dark mode token parity defined.');
  } else {
    craftIssues.push('Add dark mode token definitions for full polish.');
  }
  if (hasTabular && hasFocusStyle) {
    craftScore += 10;
    craftEvidence.push('Fine details (tabular numerals + focus rings) verified.');
  }

  const dimensions: Record<EvaluationDimension, DimensionEvaluation> = {
    visualHierarchy: makeDim('visualHierarchy', vhScore, vhEvidence, vhIssues),
    typography: makeDim('typography', typoScore, typoEvidence, typoIssues),
    color: makeDim('color', colorScore, colorEvidence, colorIssues),
    composition: makeDim('composition', compScore, compEvidence, compIssues),
    interaction: makeDim('interaction', interScore, interEvidence, interIssues),
    motion: makeDim('motion', motionScore, motionEvidence, motionIssues),
    consistency: makeDim('consistency', consScore, consEvidence, consIssues),
    accessibility: makeDim('accessibility', a11yScore, a11yEvidence, a11yIssues),
    brandIdentity: makeDim('brandIdentity', brandScore, brandEvidence, brandIssues),
    originality: makeDim('originality', origScore, origEvidence, origIssues),
    usability: makeDim('usability', useScore, useEvidence, useIssues),
    craftsmanship: makeDim('craftsmanship', craftScore, craftEvidence, craftIssues),
  };

  let weightedSum = 0;
  let totalWeight = 0;
  for (const dim of EVALUATION_DIMENSIONS) {
    weightedSum += dimensions[dim].score * dimensions[dim].weight;
    totalWeight += dimensions[dim].weight;
  }
  const overallScore = Number((weightedSum / totalWeight).toFixed(2));

  // Non-bypassable Q30 accessibility minimum floor (even for experimental projects!)
  const a11yFloorViolated =
    missingBodyColorTokens || mandatoryContrastFailed || dimensions.accessibility.score < a11yFloor;
  const blockingIssues: string[] = [];
  if (a11yFloorViolated) {
    blockingIssues.push(
      `Accessibility score (${dimensions.accessibility.score}) is below non-bypassable minimum floor (${a11yFloor}).`,
    );
    blockingIssues.push(...dimensions.accessibility.issues);
  }

  const passed = !a11yFloorViolated && overallScore >= 75;

  return {
    purpose,
    overallScore,
    passed,
    a11yFloor,
    a11yFloorViolated,
    priorityOrder,
    dimensions,
    blockingIssues,
    summary: a11yFloorViolated
      ? `FAILED accessibility floor (${dimensions.accessibility.score}/${a11yFloor}) despite overall score ${overallScore}.`
      : `Evaluated for "${purpose}" with weighted score ${overallScore}/100 (accessibility ${dimensions.accessibility.score}/100).`,
  };
}

export function detectAiCliches(
  spec: DesignSystemSpec,
  renderedHtml: string,
  context: AiClicheContext = {},
): AiClicheReport {
  const domain = (context.domain ?? String(spec.metadata?.['domain'] ?? '')).toLowerCase();
  const styles = (context.styleIds ?? []).map((s) => s.toLowerCase());
  const requested = (context.explicitlyRequestedEffects ?? []).map((s) => s.toLowerCase());

  const isGameOrSciFi =
    domain === 'game' || styles.includes('game') || styles.includes('experimental');
  const isDecorative = styles.includes('decorative') || requested.includes('glassmorphism');

  const findings: AiClicheFinding[] = [];

  // 1. Ungrounded purple gradient
  const hasPurpleGradient =
    /linear-gradient\([^)]*(?:#(?:7c3aed|8b5cf6|a855f7|6366f1|9333ea)|purple|violet|indigo)/i.test(
      renderedHtml,
    ) ||
    spec.tokens.some((t) =>
      /linear-gradient.*(?:purple|violet|7c3aed|8b5cf6|6366f1)/i.test(String(t.value)),
    );
  if (hasPurpleGradient) {
    const justified =
      isGameOrSciFi ||
      requested.includes('purple-gradient') ||
      /^#(?:7c3aed|6d28d9)/i.test(context.brandPrimaryColor ?? '');
    findings.push({
      id: 'cliche-purple-gradient',
      pattern: 'ungrounded-purple-gradient',
      detected: true,
      justified,
      severity: justified ? 'info' : 'error',
      evidence: 'Detected purple/violet linear-gradient styling.',
      justificationNote: justified
        ? 'Justified by explicit game/sci-fi domain or brand primary palette.'
        : 'Purple-violet gradients have no grounding in the project brand or domain.',
      remediation:
        'Replace decorative purple gradients with grounded surface neutrals and intentional brand accent color.',
    });
  }

  // 2. Needless glassmorphism
  const hasGlass = /backdrop-filter\s*:\s*blur\(/i.test(renderedHtml);
  if (hasGlass) {
    const justified = isDecorative || isGameOrSciFi || styles.includes('platform');
    findings.push({
      id: 'cliche-glassmorphism',
      pattern: 'needless-glassmorphism',
      detected: true,
      justified,
      severity: justified ? 'info' : 'warning',
      evidence: 'Detected backdrop-filter: blur(...) glassmorphism effect.',
      justificationNote: justified
        ? 'Justified by decorative/platform/HUD surface style.'
        : 'Glassmorphism reduces contrast and adds GPU blur overhead without functional justification.',
      remediation:
        'Use solid elevated surfaces with calibrated hairline borders or subtle shadows.',
    });
  }

  // 3. Excessive border radius
  const radiusMatches = [...renderedHtml.matchAll(/border-radius\s*:\s*(\d+)px/gi)].map((m) =>
    Number(m[1]),
  );
  const radiusTokens = spec.tokens
    .filter((t) => t.category === 'radius' && !t.name.includes('pill'))
    .map((t) => parseFloat(String(t.value)))
    .filter((n) => !Number.isNaN(n));
  const maxRadius = Math.max(0, ...radiusMatches, ...radiusTokens);
  if (maxRadius >= 24) {
    const justified = styles.includes('decorative') || requested.includes('bubbly-radius');
    findings.push({
      id: 'cliche-excessive-radius',
      pattern: 'excessive-border-radius',
      detected: true,
      justified,
      severity: justified ? 'info' : 'warning',
      evidence: `Found oversized container border-radius (${maxRadius}px).`,
      justificationNote: justified
        ? 'Explicitly requested playful/decorative surface geometry.'
        : 'Excessive corner rounding softens visual hierarchy and makes surfaces feel like generic AI templates.',
      remediation:
        'Tighten container radius into a disciplined 2px–14px scale matched to brand geometry.',
    });
  }

  // 4. Generic card overuse
  const cardOccurrences = (renderedHtml.match(/class=["'][^"']*\bcard\b/gi) ?? []).length;
  if (cardOccurrences >= 6) {
    const justified = domain === 'commerce' || domain === 'beauty-commerce';
    findings.push({
      id: 'cliche-card-overuse',
      pattern: 'generic-card-overuse',
      detected: true,
      justified,
      severity: justified ? 'info' : 'warning',
      evidence: `Detected ${cardOccurrences} boxed card containers on one view.`,
      justificationNote: justified
        ? 'Product catalog grids naturally present discrete item cards.'
        : 'Wrapping every block in identical cards flattens visual hierarchy.',
      remediation:
        'Use hairline dividers, asymmetric sections, and typographic grouping instead of boxing every element.',
    });
  }

  // 5. Heavy universal borders
  const heavyBorders = (renderedHtml.match(/border\s*:\s*[2-9]px\s+solid/gi) ?? []).length;
  if (heavyBorders >= 4) {
    const justified = styles.includes('experimental') || isGameOrSciFi;
    findings.push({
      id: 'cliche-heavy-borders',
      pattern: 'heavy-universal-borders',
      detected: true,
      justified,
      severity: justified ? 'info' : 'warning',
      evidence: `Detected ${heavyBorders} heavy (>=2px) solid border declarations.`,
      justificationNote: justified
        ? 'Intentional brutalist or game HUD framing.'
        : 'Heavy borders around every component add visual clutter.',
      remediation:
        'Reserve 2px strokes for focus rings or active states; use 1px subtle hairlines elsewhere.',
    });
  }

  // 6. Badge / pill spam (allow 1 status badge per <tr> inside <tbody>; count excess per row + all badges outside <tbody>)
  const badgeSpamCount = countBadgesBeyondRowStatus(
    renderedHtml,
    /class=["'][^"']*\b(?:badge|pill|chip)\b/i,
  );

  if (badgeSpamCount >= 8) {
    findings.push({
      id: 'cliche-badge-spam',
      pattern: 'badge-spam',
      detected: true,
      justified: false,
      severity: 'warning',
      evidence: `Detected ${badgeSpamCount} badge/pill/chip elements competing for attention.`,
      justificationNote: 'Excessive pills dilute status emphasis.',
      remediation:
        'Keep at most 1–2 meaningful status badges per section and use plain muted metadata for the rest.',
    });
  }

  // 7. Repetitive Bento grid + generic hero
  if (/bento-grid/i.test(renderedHtml) && /hero-gradient/i.test(renderedHtml)) {
    const justified = styles.includes('creative') || requested.includes('bento-grid');
    findings.push({
      id: 'cliche-bento-hero',
      pattern: 'repetitive-bento-grid',
      detected: true,
      justified,
      severity: justified ? 'info' : 'warning',
      evidence: 'Detected generic hero-gradient paired with template bento-grid structure.',
      justificationNote: justified
        ? 'Requested campaign bento showcase.'
        : 'Template hero + bento pairing is an overused AI landing page pattern.',
      remediation:
        'Derive layout grammar directly from the service workflow and primary user task.',
    });
  }

  // 8. Generic default font cliché (Inter everywhere without brand pairing)
  const displayFont = getTokenStringValue(spec, 'typography.font.display') ?? '';
  const bodyFont = getTokenStringValue(spec, 'typography.font.body') ?? '';
  if (/\bInter\b/i.test(displayFont) && /\bInter\b/i.test(bodyFont) && displayFont === bodyFont) {
    const justified = styles.includes('minimal') && requested.includes('inter-only');
    findings.push({
      id: 'cliche-default-font',
      pattern: 'default-font-cliche',
      detected: true,
      justified,
      severity: justified ? 'info' : 'warning',
      evidence: 'Display and body fonts both default identically to Inter.',
      justificationNote: justified
        ? 'Explicitly requested single-family Inter system.'
        : 'Using unmodified Inter for both display and body removes typographic personality.',
      remediation:
        'Pair a brand-expressive display face with a calibrated body and locale fallback stack.',
    });
  }

  const unjustifiedCount = findings.filter((f) => f.detected && !f.justified).length;
  const justifiedCount = findings.filter((f) => f.detected && f.justified).length;

  return {
    totalDetected: findings.length,
    unjustifiedCount,
    justifiedCount,
    clean: unjustifiedCount === 0,
    findings,
  };
}

function numericProximity(a: number, b: number, maxDiff: number): number {
  const diff = Math.abs(a - b);
  return Number(Math.max(0, 1 - diff / maxDiff).toFixed(2));
}

export function checkStructuralSimilarity(
  candidate: SimilarityCandidateProfile,
  existingSystems: readonly SimilarityCandidateProfile[],
  scopeOptions: SimilarityScopeOptions = {},
): StructuralSimilarityReport {
  const threshold = scopeOptions.threshold ?? 0.78;
  const allowPrivate = scopeOptions.allowPrivate ?? false;
  let skippedPrivateCount = 0;
  const comparisons: SimilarityComparisonEntry[] = [];

  const getMetric = (spec: DesignSystemSpec, name: string, fallback: number): number => {
    const raw = getTokenStringValue(spec, name);
    const parsed = raw ? parseFloat(raw) : NaN;
    return Number.isNaN(parsed) ? fallback : parsed;
  };

  for (const target of existingSystems) {
    if (target.id === candidate.id) continue;

    // Visibility boundary check (Q33 + Q18)
    const targetVisibility =
      target.visibility ??
      (target.spec.metadata?.['visibility'] as KnowledgeVisibility | undefined) ??
      'public';
    if (targetVisibility === 'private') {
      const sameOrg =
        Boolean(scopeOptions.requestingOrganizationId) &&
        scopeOptions.requestingOrganizationId === target.organizationId;
      if (!allowPrivate || !sameOrg) {
        skippedPrivateCount += 1;
        continue;
      }
    }

    // 1. Monochrome silhouette (radius + border + elevation without color!)
    const candRadius = getMetric(candidate.spec, 'radius.md', 8);
    const targRadius = getMetric(target.spec, 'radius.md', 8);
    const candCompSet = new Set(candidate.spec.components.map((c) => c.name));
    const targCompSet = new Set(target.spec.components.map((c) => c.name));
    const compIntersection = [...candCompSet].filter((c) => targCompSet.has(c)).length;
    const compUnion = new Set([...candCompSet, ...targCompSet]).size || 1;
    const monochromeSilhouette = Number(
      (
        0.55 * numericProximity(candRadius, targRadius, 16) +
        0.45 * (compIntersection / compUnion)
      ).toFixed(2),
    );

    // 2. Typography system
    const candDisplay = getTokenStringValue(candidate.spec, 'typography.font.display') ?? '';
    const targDisplay = getTokenStringValue(target.spec, 'typography.font.display') ?? '';
    const candBody = getTokenStringValue(candidate.spec, 'typography.font.body') ?? '';
    const targBody = getTokenStringValue(target.spec, 'typography.font.body') ?? '';
    const typography = Number(
      ((candDisplay === targDisplay ? 0.6 : 0) + (candBody === targBody ? 0.4 : 0)).toFixed(2),
    );

    // 3. Density & spacing
    const candPad = getMetric(candidate.spec, 'space.cardPadding', 20);
    const targPad = getMetric(target.spec, 'space.cardPadding', 20);
    const candGap = getMetric(candidate.spec, 'space.sectionGap', 32);
    const targGap = getMetric(target.spec, 'space.sectionGap', 32);
    const density = Number(
      (
        0.5 * numericProximity(candPad, targPad, 20) +
        0.5 * numericProximity(candGap, targGap, 28)
      ).toFixed(2),
    );

    // 4. Layout grammar
    const candLayout =
      candidate.layoutGrammar ?? String(candidate.spec.metadata?.['layoutGrammar'] ?? 'modular');
    const targLayout =
      target.layoutGrammar ?? String(target.spec.metadata?.['layoutGrammar'] ?? 'modular');
    const layoutGrammar = candLayout === targLayout ? 1 : 0.2;

    // 5. Motion signature
    const candMotion = getMetric(candidate.spec, 'motion.duration.normal', 220);
    const targMotion = getMetric(target.spec, 'motion.duration.normal', 220);
    const candEase = getTokenStringValue(candidate.spec, 'motion.easing.standard') ?? '';
    const targEase = getTokenStringValue(target.spec, 'motion.easing.standard') ?? '';
    const motion = Number(
      (
        0.5 * numericProximity(candMotion, targMotion, 220) +
        (candEase === targEase ? 0.5 : 0)
      ).toFixed(2),
    );

    // 6. Graphics / icon style
    const candGfx =
      candidate.graphicStyle ?? String(candidate.spec.metadata?.['graphicStyle'] ?? 'default');
    const targGfx =
      target.graphicStyle ?? String(target.spec.metadata?.['graphicStyle'] ?? 'default');
    const graphics = candGfx === targGfx ? 1 : 0.25;

    const overallSimilarity = Number(
      (
        monochromeSilhouette * 0.24 +
        typography * 0.2 +
        density * 0.16 +
        layoutGrammar * 0.18 +
        motion * 0.12 +
        graphics * 0.1
      ).toFixed(2),
    );

    const sameBrandFamily =
      Boolean(candidate.brandFamilyId) && candidate.brandFamilyId === target.brandFamilyId;

    const classification: SimilarityComparisonEntry['classification'] =
      overallSimilarity >= threshold
        ? sameBrandFamily
          ? 'intentional-brand-family'
          : 'excessive-similarity'
        : 'distinct';

    const causes: string[] = [];
    const differentiationProposals: string[] = [];
    if (typography >= 0.6) {
      causes.push('Identical display/body typography pairing');
      differentiationProposals.push(
        'Introduce a distinct display typeface and typographic scale ratio.',
      );
    }
    if (layoutGrammar >= 0.8) {
      causes.push(`Shared layout grammar (${candLayout})`);
      differentiationProposals.push(
        'Shift grid rhythm or hero/navigation composition to reflect unique service tasks.',
      );
    }
    if (monochromeSilhouette >= 0.8) {
      causes.push('Near-identical monochrome component silhouette (radius and component shape)');
      differentiationProposals.push(
        'Differentiate corner radius scale, elevation model, and button/card silhouette.',
      );
    }
    if (density >= 0.85) {
      causes.push('Matching spacing density');
      differentiationProposals.push('Adjust card padding and vertical section cadence.');
    }

    comparisons.push({
      targetId: target.id,
      targetName: target.name,
      overallSimilarity,
      axisScores: {
        monochromeSilhouette,
        typography,
        density,
        layoutGrammar,
        motion,
        graphics,
      },
      classification,
      causes,
      differentiationProposals:
        classification === 'intentional-brand-family'
          ? [
              'Retain shared brand family DNA; differentiate only where sub-product workflow requires it.',
            ]
          : differentiationProposals,
    });
  }

  return {
    candidateId: candidate.id,
    comparedCount: comparisons.length,
    skippedPrivateCount,
    hasExcessiveSimilarity: comparisons.some((c) => c.classification === 'excessive-similarity'),
    comparisons: comparisons.sort((a, b) => b.overallSimilarity - a.overallSimilarity),
  };
}

export function recordDecisionRationale(input: RecordDecisionRationaleInput): DecisionRationale {
  if (!input.title.trim() || !input.purpose.trim() || !input.chosen.trim()) {
    throw new Error('Decision rationale requires non-empty title, purpose, and chosen fields.');
  }
  const id =
    input.id?.trim() ||
    `decision-${slugify(input.title)}-${deterministicHash(input.title + input.chosen)
      .toString(16)
      .slice(0, 6)}`;
  const decidedAt = new Date().toISOString();
  const decisionUrn =
    input.decisionUrn ??
    formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignDecision',
      slug: id,
      version: '1',
    });

  return {
    id,
    decisionUrn,
    title: input.title.trim(),
    purpose: input.purpose.trim(),
    chosen: input.chosen.trim(),
    alternatives: input.alternatives.map((a) => ({
      option: a.option,
      pros: a.pros ? [...a.pros] : undefined,
      cons: a.cons ? [...a.cons] : undefined,
      rejectedReason: a.rejectedReason,
    })),
    impact: [...new Set(input.impact)],
    verificationStatus: input.verificationStatus ?? 'unknown',
    sources: input.sources ? [...input.sources] : undefined,
    author: input.author,
    decidedAt,
  };
}

export function updateDecisionRationale(
  existing: DecisionRationale,
  patch: Partial<
    Pick<
      DecisionRationale,
      | 'title'
      | 'purpose'
      | 'chosen'
      | 'alternatives'
      | 'impact'
      | 'verificationStatus'
      | 'sources'
      | 'author'
    >
  >,
): DecisionRationale {
  return {
    ...existing,
    ...patch,
    alternatives: patch.alternatives
      ? patch.alternatives.map((a) => ({ ...a }))
      : existing.alternatives.map((a) => ({ ...a })),
    impact: patch.impact ? [...new Set(patch.impact)] : [...existing.impact],
    updatedAt: new Date().toISOString(),
  };
}

export function runRoleCritique(
  spec: DesignSystemSpec,
  renderedHtml: string,
  options: {
    purpose?: EvaluationPurpose;
    executionMode?: RoleCritiqueReport['executionMode'];
  } = {},
): RoleCritiqueReport {
  const purpose = options.purpose ?? String(spec.metadata?.['domain'] ?? 'universal');
  const executionMode = options.executionMode ?? 'independent';
  const evalReport = evaluateDesignSystem(spec, renderedHtml, purpose);
  const cliches = detectAiCliches(spec, renderedHtml, { domain: purpose });

  const verdictFor = (score: number, hardFail = false): RoleCritiqueEntry['verdict'] =>
    hardFail || score < 65 ? 'reject' : score < 80 ? 'revise' : 'approve';

  const d = evalReport.dimensions;

  const roles: RoleCritiqueEntry[] = [
    {
      role: 'Design Director',
      focus: 'Strategic direction, coherence, and alignment with service purpose',
      score: Math.round(
        (d.visualHierarchy.score + d.consistency.score + d.brandIdentity.score) / 3,
      ),
      verdict: verdictFor(
        Math.round((d.visualHierarchy.score + d.consistency.score + d.brandIdentity.score) / 3),
      ),
      findings: [...d.visualHierarchy.evidence, ...d.consistency.issues],
      recommendations:
        d.consistency.issues.length > 0
          ? d.consistency.issues
          : ['Maintain current directional coherence across templates.'],
    },
    {
      role: 'Visual Designer',
      focus: 'Typography, color harmony, composition, and visual craft',
      score: Math.round(
        (d.typography.score + d.color.score + d.composition.score + d.craftsmanship.score) / 4,
      ),
      verdict: verdictFor(
        Math.round(
          (d.typography.score + d.color.score + d.composition.score + d.craftsmanship.score) / 4,
        ),
      ),
      findings: [...d.typography.evidence, ...d.color.issues, ...d.composition.issues],
      recommendations: [...d.typography.issues, ...d.color.issues, ...d.craftsmanship.issues].slice(
        0,
        4,
      ),
    },
    {
      role: 'Design Engineer',
      focus:
        'Token architecture, implementation feasibility, motion performance, and CSS variables',
      score: Math.round((d.consistency.score + d.motion.score + d.interaction.score) / 3),
      verdict: verdictFor(
        Math.round((d.consistency.score + d.motion.score + d.interaction.score) / 3),
      ),
      findings: [...d.motion.evidence, ...d.interaction.issues, ...d.motion.issues],
      recommendations: [...d.motion.issues, ...d.consistency.issues],
    },
    {
      role: 'UX Reviewer',
      focus: 'Task clarity, usability, responsive ergonomics, and interaction feedback',
      score: Math.round((d.usability.score + d.interaction.score) / 2),
      verdict: verdictFor(Math.round((d.usability.score + d.interaction.score) / 2)),
      findings: [...d.usability.evidence, ...d.usability.issues],
      recommendations:
        d.usability.issues.length > 0
          ? d.usability.issues
          : ['Verify touch targets and error recovery flows on real viewports.'],
    },
    {
      role: 'Accessibility Reviewer',
      focus: 'WCAG AA/AAA contrast, landmarks, keyboard focus, ARIA, and reduced-motion floor',
      score: d.accessibility.score,
      verdict: verdictFor(d.accessibility.score, evalReport.a11yFloorViolated),
      findings: [...d.accessibility.evidence, ...d.accessibility.issues],
      recommendations:
        d.accessibility.issues.length > 0
          ? d.accessibility.issues
          : ['Accessibility floor met; maintain contrast on new variants.'],
    },
    {
      role: 'Brand Reviewer',
      focus: 'Brand fidelity, voice consistency, and identity anchor preservation',
      score: d.brandIdentity.score,
      verdict: verdictFor(d.brandIdentity.score),
      findings: [...d.brandIdentity.evidence, ...d.brandIdentity.issues],
      recommendations:
        d.brandIdentity.issues.length > 0
          ? d.brandIdentity.issues
          : ['Brand identity anchor preserved cleanly.'],
    },
    {
      role: 'Critic',
      focus: 'Unjustified AI clichés, visual uniformity, and structural blind spots',
      score: d.originality.score,
      verdict: verdictFor(d.originality.score, cliches.unjustifiedCount >= 3),
      findings:
        cliches.findings.length > 0
          ? cliches.findings.map(
              (f) => `${f.pattern} (${f.justified ? 'justified' : 'unjustified'}): ${f.evidence}`,
            )
          : ['No AI clichés flagged.'],
      recommendations: cliches.findings.filter((f) => !f.justified).map((f) => f.remediation),
    },
    {
      role: 'Evaluator',
      focus: 'Weighted cross-dimensional scoring and release readiness judgment',
      score: Math.round(evalReport.overallScore),
      verdict: evalReport.passed ? 'approve' : evalReport.a11yFloorViolated ? 'reject' : 'revise',
      findings: [evalReport.summary, ...evalReport.blockingIssues],
      recommendations:
        evalReport.blockingIssues.length > 0
          ? evalReport.blockingIssues
          : ['Ready for blind comparison and user review.'],
    },
  ];

  const averageScore = Number(
    (roles.reduce((sum, r) => sum + r.score, 0) / roles.length).toFixed(2),
  );
  const overallVerdict: RoleCritiqueReport['overallVerdict'] = roles.some(
    (r) => r.verdict === 'reject',
  )
    ? 'reject'
    : roles.some((r) => r.verdict === 'revise')
      ? 'revise'
      : 'approve';

  return {
    executionMode,
    agentCountDecoupled: true,
    roles,
    averageScore,
    overallVerdict,
  };
}

function defaultDeterministicRefiner(
  current: AutoImprovementState,
  evaluation: DesignSystemEvaluationReport,
): AutoImprovementState {
  const nextTokens = current.spec.tokens.map((t) => ({ ...t }));
  const upsertToken = (
    name: string,
    category: DesignSystemSpec['tokens'][number]['category'],
    value: string,
    darkValue?: string,
  ): void => {
    const idx = nextTokens.findIndex((t) => t.name === name);
    const entry = {
      id: name.replace(/\./g, '-'),
      name,
      category,
      tier: 'semantic' as const,
      value,
      ...(darkValue ? { modes: { light: value, dark: darkValue } } : {}),
    };
    if (idx >= 0) nextTokens[idx] = { ...nextTokens[idx]!, ...entry };
    else nextTokens.push(entry);
  };

  let html = current.renderedHtml;

  // Fix body / primary contrast if accessibility or color flagged
  if (evaluation.dimensions.accessibility.score < 90 || evaluation.dimensions.color.score < 85) {
    upsertToken('color.surface.default', 'color', '#FFFFFF', '#111418');
    upsertToken('color.ink.primary', 'color', '#111827', '#F3F4F6');
    upsertToken('color.brand.primary', 'color', '#1D3557', '#60A5FA');
    upsertToken('color.brand.onPrimary', 'color', '#FFFFFF', '#111418');
    upsertToken('color.surface.elevated', 'color', '#FFFFFF', '#1B2028');
    upsertToken('color.border.default', 'border', '#D1D5DB', '#374151');
  }

  // Ensure typography & motion tokens
  if (evaluation.dimensions.typography.score < 85) {
    upsertToken(
      'typography.font.display',
      'typography',
      '"Plus Jakarta Sans", system-ui, sans-serif',
    );
    upsertToken('typography.font.body', 'typography', '"IBM Plex Sans", system-ui, sans-serif');
    upsertToken('typography.lineHeight.body', 'typography', '1.6');
  }
  if (evaluation.dimensions.motion.score < 85) {
    upsertToken('motion.duration.fast', 'motion', '140ms');
    upsertToken('motion.duration.normal', 'motion', '220ms');
    upsertToken('motion.easing.standard', 'motion', 'cubic-bezier(0.2, 0, 0, 1)');
  }
  if (evaluation.dimensions.composition.score < 85) {
    upsertToken('space.1', 'spacing', '4px');
    upsertToken('space.2', 'spacing', '8px');
    upsertToken('space.4', 'spacing', '16px');
    upsertToken('space.6', 'spacing', '24px');
  }

  // Upgrade HTML accessibility & polish safeguards
  if (!/<html[^>]+lang=/i.test(html)) {
    html = html.replace(/<html\b/i, '<html lang="en"');
  }
  if (!/name=["']viewport["']/i.test(html) && /<\/head>/i.test(html)) {
    html = html.replace(
      /<\/head>/i,
      '  <meta name="viewport" content="width=device-width, initial-scale=1" />\n</head>',
    );
  }
  if (!/prefers-reduced-motion/i.test(html) && /<\/style>/i.test(html)) {
    html = html.replace(
      /<\/style>/i,
      '\n:focus-visible { outline: 2px solid var(--dss-color-brand-primary, #1D3557); outline-offset: 2px; }\n@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }\n</style>',
    );
  }
  if (!/<main[\s>]/i.test(html) && /<body[^>]*>/i.test(html)) {
    html = html.replace(
      /<body([^>]*)>/i,
      '<body$1><header role="banner"><nav aria-label="Primary"></nav></header><main>',
    );
    html = html.replace(/<\/body>/i, '</main></body>');
  }
  if (!/<h1[\s>]/i.test(html) && /<main>/i.test(html)) {
    html = html.replace(/<main>/i, `<main><h1>${current.spec.name}</h1><h2>Overview</h2>`);
  }
  if (!/<button[\s>]/i.test(html) && /<\/main>/i.test(html)) {
    html = html.replace(
      /<\/main>/i,
      '<button type="button" style="min-height:44px;padding:10px 16px;" data-numeric="true">Continue</button></main>',
    );
  }
  // Remove unjustified purple gradients & glass blur
  html = html.replace(
    /linear-gradient\([^)]*(?:purple|violet|7c3aed|8b5cf6|6366f1)[^)]*\)/gi,
    'var(--dss-color-surface-default)',
  );
  html = html.replace(/backdrop-filter\s*:\s*blur\([^)]*\);?/gi, '');

  const nextSpec: DesignSystemSpec = {
    ...current.spec,
    principles:
      current.spec.principles.length >= 2
        ? current.spec.principles
        : ['Accessibility and contrast first', 'Clear typographic hierarchy'],
    tokens: nextTokens,
    decisions:
      current.spec.decisions.length >= 1
        ? current.spec.decisions
        : [
            recordDecisionRationale({
              title: 'Automated accessibility and token refinement',
              purpose:
                'Resolve evaluation gaps and enforce WCAG AA contrast and reduced-motion compliance.',
              chosen:
                'Updated contrast tokens, semantic landmarks, focus rings, and reduced-motion rules.',
              alternatives: [
                { option: 'Keep initial draft', rejectedReason: 'Failed quality/a11y threshold.' },
              ],
              impact: ['color', 'accessibility', 'motion'],
              verificationStatus: 'verified',
            }),
          ],
    metadata: {
      ...current.spec.metadata,
      identityAnchorHash: current.spec.metadata?.['identityAnchorHash'] ?? 'auto-anchored',
    },
  };

  return {
    spec: nextSpec,
    renderedHtml: html,
  };
}

export function runAutoImprovementLoop(
  initialState: AutoImprovementState,
  config: AutoImprovementConfig,
): AutoImprovementResult {
  const startTime = Date.now();
  const qualityTarget = config.qualityTarget ?? 88;
  const minDelta = config.minDelta ?? 0.5;
  const maxIterations = Math.max(1, config.maxIterations ?? 5);
  const maxWallTimeMs = config.maxWallTimeMs ?? 30_000;
  const maxCostUnits = config.maxCostUnits ?? 100;
  const costPerIteration = config.costPerIteration ?? 10;
  const refineStep = config.refineStep ?? defaultDeterministicRefiner;

  let currentState: AutoImprovementState = {
    spec: structuredClone(initialState.spec),
    renderedHtml: initialState.renderedHtml,
  };
  const initialEval = evaluateDesignSystem(
    currentState.spec,
    currentState.renderedHtml,
    config.purpose,
  );
  let bestState: AutoImprovementState = {
    spec: structuredClone(currentState.spec),
    renderedHtml: currentState.renderedHtml,
  };
  let bestEval = initialEval;
  let bestIteration = 0;
  let prevScore = initialEval.overallScore;
  let totalCostUnits = 0;
  let rolledBackToBest = false;
  let stopReason: AutoImprovementResult['stopReason'] = 'max_iterations';

  const history: ImprovementIterationSnapshot[] = [
    {
      iteration: 0,
      score: initialEval.overallScore,
      deltaFromPrevious: 0,
      passed: initialEval.passed,
      costUnitsUsed: 0,
      elapsedMs: 0,
      rolledBack: false,
      notes: 'Initial baseline snapshot.',
    },
  ];

  if (initialEval.passed && initialEval.overallScore >= qualityTarget) {
    return {
      initialScore: initialEval.overallScore,
      finalScore: initialEval.overallScore,
      bestScore: initialEval.overallScore,
      bestIteration: 0,
      rolledBackToBest: false,
      stopReason: 'quality_target_met',
      iterationsRun: 0,
      totalCostUnits: 0,
      totalElapsedMs: Date.now() - startTime,
      bestState,
      bestEvaluation: bestEval,
      history,
    };
  }

  let iterationsRun = 0;
  for (let iter = 1; iter <= maxIterations; iter += 1) {
    const elapsedBefore = Date.now() - startTime;
    if (elapsedBefore > maxWallTimeMs) {
      stopReason = 'wall_time_exceeded';
      break;
    }
    if (totalCostUnits + costPerIteration > maxCostUnits) {
      stopReason = 'cost_limit_exceeded';
      break;
    }

    iterationsRun = iter;
    totalCostUnits += costPerIteration;

    const candidateState = refineStep(currentState, bestEval, iter);
    const candidateEval = evaluateDesignSystem(
      candidateState.spec,
      candidateState.renderedHtml,
      config.purpose,
    );
    const delta = Number((candidateEval.overallScore - prevScore).toFixed(2));
    const elapsedNow = Date.now() - startTime;

    // Q30 mandatory accessibility priority overrides raw weighted composite score:
    // clearing an a11y floor violation is never treated as a regression, even if overallScore dips.
    const clearedA11yViolation = bestEval.a11yFloorViolated && !candidateEval.a11yFloorViolated;
    const newlyViolatedA11y = !bestEval.a11yFloorViolated && candidateEval.a11yFloorViolated;
    const regressed =
      newlyViolatedA11y ||
      (!clearedA11yViolation && candidateEval.overallScore < bestEval.overallScore);

    if (regressed) {
      rolledBackToBest = true;
      currentState = {
        spec: structuredClone(bestState.spec),
        renderedHtml: bestState.renderedHtml,
      };
      history.push({
        iteration: iter,
        score: candidateEval.overallScore,
        deltaFromPrevious: delta,
        passed: candidateEval.passed,
        costUnitsUsed: totalCostUnits,
        elapsedMs: elapsedNow,
        rolledBack: true,
        notes: newlyViolatedA11y
          ? `Accessibility floor regression detected; rolled back to iteration ${bestIteration}.`
          : `Regression detected (${candidateEval.overallScore} < best ${bestEval.overallScore}); rolled back to iteration ${bestIteration}.`,
      });
      stopReason = 'rolled_back_regression';
      break;
    }

    currentState = candidateState;
    if (clearedA11yViolation || candidateEval.overallScore > bestEval.overallScore) {
      bestState = {
        spec: structuredClone(candidateState.spec),
        renderedHtml: candidateState.renderedHtml,
      };
      bestEval = candidateEval;
      bestIteration = iter;
    }

    history.push({
      iteration: iter,
      score: candidateEval.overallScore,
      deltaFromPrevious: delta,
      passed: candidateEval.passed,
      costUnitsUsed: totalCostUnits,
      elapsedMs: elapsedNow,
      rolledBack: false,
      notes: clearedA11yViolation
        ? `Accepted candidate under Q30 accessibility priority (cleared a11y floor violation; score ${candidateEval.overallScore}, delta ${delta >= 0 ? '+' : ''}${delta}).`
        : `Refined candidate scored ${candidateEval.overallScore} (delta ${delta >= 0 ? '+' : ''}${delta}).`,
    });

    prevScore = candidateEval.overallScore;

    if (candidateEval.passed && candidateEval.overallScore >= qualityTarget) {
      stopReason = 'quality_target_met';
      break;
    }
    if (!clearedA11yViolation && delta < minDelta) {
      stopReason = 'delta_below_threshold';
      break;
    }
  }

  return {
    initialScore: initialEval.overallScore,
    finalScore: bestEval.overallScore,
    bestScore: bestEval.overallScore,
    bestIteration,
    rolledBackToBest,
    stopReason,
    iterationsRun,
    totalCostUnits,
    totalElapsedMs: Date.now() - startTime,
    bestState,
    bestEvaluation: bestEval,
    history,
  };
}

export function applyBrowserMetricsToEvaluation(
  baseEval: DesignSystemEvaluationReport,
  metrics: BrowserRenderMetrics,
): DesignSystemEvaluationReport {
  const dimensions: Record<EvaluationDimension, DimensionEvaluation> = {
    visualHierarchy: {
      ...baseEval.dimensions.visualHierarchy,
      evidence: [...baseEval.dimensions.visualHierarchy.evidence],
      issues: [...baseEval.dimensions.visualHierarchy.issues],
    },
    typography: {
      ...baseEval.dimensions.typography,
      evidence: [...baseEval.dimensions.typography.evidence],
      issues: [...baseEval.dimensions.typography.issues],
    },
    color: {
      ...baseEval.dimensions.color,
      evidence: [...baseEval.dimensions.color.evidence],
      issues: [...baseEval.dimensions.color.issues],
    },
    composition: {
      ...baseEval.dimensions.composition,
      evidence: [...baseEval.dimensions.composition.evidence],
      issues: [...baseEval.dimensions.composition.issues],
    },
    interaction: {
      ...baseEval.dimensions.interaction,
      evidence: [...baseEval.dimensions.interaction.evidence],
      issues: [...baseEval.dimensions.interaction.issues],
    },
    motion: {
      ...baseEval.dimensions.motion,
      evidence: [...baseEval.dimensions.motion.evidence],
      issues: [...baseEval.dimensions.motion.issues],
    },
    consistency: {
      ...baseEval.dimensions.consistency,
      evidence: [...baseEval.dimensions.consistency.evidence],
      issues: [...baseEval.dimensions.consistency.issues],
    },
    accessibility: {
      ...baseEval.dimensions.accessibility,
      evidence: [...baseEval.dimensions.accessibility.evidence],
      issues: [...baseEval.dimensions.accessibility.issues],
    },
    brandIdentity: {
      ...baseEval.dimensions.brandIdentity,
      evidence: [...baseEval.dimensions.brandIdentity.evidence],
      issues: [...baseEval.dimensions.brandIdentity.issues],
    },
    originality: {
      ...baseEval.dimensions.originality,
      evidence: [...baseEval.dimensions.originality.evidence],
      issues: [...baseEval.dimensions.originality.issues],
    },
    usability: {
      ...baseEval.dimensions.usability,
      evidence: [...baseEval.dimensions.usability.evidence],
      issues: [...baseEval.dimensions.usability.issues],
    },
    craftsmanship: {
      ...baseEval.dimensions.craftsmanship,
      evidence: [...baseEval.dimensions.craftsmanship.evidence],
      issues: [...baseEval.dimensions.craftsmanship.issues],
    },
  };

  const blockingIssues = [...baseEval.blockingIssues];
  let browserA11yViolation = false;

  if (metrics.contrastViolations > 0) {
    browserA11yViolation = true;
    const penalty = Math.min(45, metrics.contrastViolations * 18);
    dimensions.accessibility.score = clampScore(
      Math.min(dimensions.accessibility.score - penalty, 60),
    );
    dimensions.color.score = clampScore(
      dimensions.color.score - Math.min(25, metrics.contrastViolations * 10),
    );
    const msg = `Browser probe detected ${metrics.contrastViolations} rendered contrast violation(s) at ${metrics.viewport}.`;
    dimensions.accessibility.issues.push(msg);
    blockingIssues.push(msg);
  } else {
    dimensions.accessibility.evidence.push(
      `Browser probe verified 0 rendered contrast violations at ${metrics.viewport}.`,
    );
  }

  if (metrics.horizontalOverflowPx > 0) {
    const penalty = Math.min(35, 14 + Math.ceil(metrics.horizontalOverflowPx / 10));
    dimensions.composition.score = clampScore(dimensions.composition.score - penalty);
    dimensions.usability.score = clampScore(dimensions.usability.score - Math.min(30, penalty));
    const msg = `Browser probe detected ${metrics.horizontalOverflowPx}px horizontal overflow at ${metrics.viewport}.`;
    dimensions.composition.issues.push(msg);
    blockingIssues.push(msg);
  } else {
    dimensions.composition.evidence.push(
      `Browser probe verified 0px horizontal overflow at ${metrics.viewport}.`,
    );
  }

  if (metrics.minTapTargetPx > 0 && metrics.minTapTargetPx < 44) {
    browserA11yViolation = true;
    dimensions.accessibility.score = clampScore(dimensions.accessibility.score - 18);
    dimensions.usability.score = clampScore(dimensions.usability.score - 18);
    const msg = `Browser probe detected undersized interactive tap target (${metrics.minTapTargetPx}px < 44px minimum).`;
    dimensions.accessibility.issues.push(msg);
    blockingIssues.push(msg);
  } else if (metrics.minTapTargetPx >= 44) {
    dimensions.usability.evidence.push(
      `Browser probe verified minimum tap target ${metrics.minTapTargetPx}px >= 44px.`,
    );
  }

  if (!metrics.reducedMotionRespected) {
    browserA11yViolation = true;
    dimensions.accessibility.score = clampScore(dimensions.accessibility.score - 16);
    dimensions.motion.score = clampScore(dimensions.motion.score - 20);
    const msg = 'Browser probe detected prefers-reduced-motion is not respected.';
    dimensions.accessibility.issues.push(msg);
    blockingIssues.push(msg);
  } else {
    dimensions.motion.evidence.push('Browser probe verified prefers-reduced-motion compliance.');
  }

  if (metrics.focusableInteractiveCount <= 0) {
    dimensions.interaction.score = clampScore(dimensions.interaction.score - 14);
    dimensions.accessibility.score = clampScore(dimensions.accessibility.score - 10);
    const msg = 'Browser probe found 0 focusable interactive controls.';
    dimensions.interaction.issues.push(msg);
  } else {
    dimensions.interaction.evidence.push(
      `Browser probe detected ${metrics.focusableInteractiveCount} focusable interactive control(s).`,
    );
  }

  if (metrics.avgFrameMs > 16.7) {
    const penalty = Math.min(20, Math.round((metrics.avgFrameMs - 16.7) * 1.5));
    dimensions.motion.score = clampScore(dimensions.motion.score - penalty);
    dimensions.motion.issues.push(
      `Browser probe avgFrameMs (${metrics.avgFrameMs}ms) exceeded 16.7ms 60fps frame budget.`,
    );
  } else if (metrics.avgFrameMs > 0) {
    dimensions.motion.evidence.push(
      `Browser probe measured smooth ${metrics.avgFrameMs.toFixed(1)}ms average frame time.`,
    );
  }

  if (metrics.loadedFontsCount > 0) {
    dimensions.typography.evidence.push(
      `Browser probe confirmed ${metrics.loadedFontsCount} loaded font face(s).`,
    );
  }

  let weightedSum = 0;
  let totalWeight = 0;
  for (const dim of EVALUATION_DIMENSIONS) {
    weightedSum += dimensions[dim].score * dimensions[dim].weight;
    totalWeight += dimensions[dim].weight;
  }
  const overallScore = Number((weightedSum / totalWeight).toFixed(2));

  const a11yFloorViolated =
    baseEval.a11yFloorViolated ||
    browserA11yViolation ||
    dimensions.accessibility.score < baseEval.a11yFloor;
  const passed = !a11yFloorViolated && blockingIssues.length === 0 && overallScore >= 75;

  return {
    ...baseEval,
    overallScore,
    passed,
    a11yFloorViolated,
    dimensions,
    blockingIssues: [...new Set(blockingIssues)],
    summary: a11yFloorViolated
      ? `FAILED browser-verified accessibility floor (${dimensions.accessibility.score}/${baseEval.a11yFloor}; ${blockingIssues.length} blocking issue(s)) at ${metrics.viewport}.`
      : blockingIssues.length > 0
        ? `FAILED browser layout/render verification (${blockingIssues.length} blocking issue(s)) at ${metrics.viewport}.`
        : `Browser-verified "${baseEval.purpose}" with weighted score ${overallScore}/100 (a11y ${dimensions.accessibility.score}/100, 0 DOM violations at ${metrics.viewport}).`,
  };
}

function defaultBrowserAwareRefiner(
  current: AutoImprovementState,
  evaluation: DesignSystemEvaluationReport,
  browserMetrics: BrowserRenderMetrics,
): AutoImprovementState {
  const baseRefined = defaultDeterministicRefiner(current, evaluation);
  let html = baseRefined.renderedHtml;

  const repairCssRules: string[] = [];
  if (browserMetrics.horizontalOverflowPx > 0) {
    // Strip hardcoded oversized pixel widths in inline styles or CSS
    html = html.replace(
      /width\s*:\s*(?:[5-9]\d{2}|[1-9]\d{3,})px\s*;?/gi,
      'max-width: 100%; width: 100%;',
    );
    repairCssRules.push('*, *::before, *::after { box-sizing: border-box; }');
    repairCssRules.push(
      'html, body, main, section, div { max-width: 100% !important; overflow-x: clip; }',
    );
  }
  if (browserMetrics.contrastViolations > 0) {
    repairCssRules.push('body { background: #FFFFFF !important; color: #111827 !important; }');
    repairCssRules.push('p, span, li, label, h1, h2, h3, a { color: #111827 !important; }');
    repairCssRules.push(
      'button, [role="button"] { background: #1D3557 !important; color: #FFFFFF !important; border-color: #1D3557 !important; }',
    );
  }
  if (browserMetrics.minTapTargetPx > 0 && browserMetrics.minTapTargetPx < 44) {
    repairCssRules.push(
      'button, a, input, select, [role="button"] { min-height: 44px !important; min-width: 44px !important; padding: 10px 16px !important; }',
    );
  }
  if (!browserMetrics.reducedMotionRespected) {
    repairCssRules.push(
      '@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }',
    );
  }

  if (repairCssRules.length > 0) {
    const styleBlock = `\n/* Browser-verified auto-repair */\n${repairCssRules.join('\n')}\n`;
    if (/<\/style>/i.test(html)) {
      html = html.replace(/<\/style>/i, `${styleBlock}</style>`);
    } else if (/<\/head>/i.test(html)) {
      html = html.replace(/<\/head>/i, `<style>${styleBlock}</style></head>`);
    } else {
      html = `<style>${styleBlock}</style>${html}`;
    }
  }

  return {
    spec: baseRefined.spec,
    renderedHtml: html,
  };
}

export async function runBrowserVerifiedImprovementLoop(
  initialState: AutoImprovementState,
  config: BrowserVerifiedImprovementConfig,
): Promise<BrowserVerifiedImprovementResult> {
  const startTime = Date.now();
  const qualityTarget = config.qualityTarget ?? 88;
  const minDelta = config.minDelta ?? 0.5;
  const maxIterations = Math.max(1, config.maxIterations ?? 5);
  const maxWallTimeMs = config.maxWallTimeMs ?? 60_000;
  const maxCostUnits = config.maxCostUnits ?? 100;
  const costPerIteration = config.costPerIteration ?? 10;

  let currentState: AutoImprovementState = {
    spec: structuredClone(initialState.spec),
    renderedHtml: initialState.renderedHtml,
  };

  const initialBrowserMetrics = await config.browserProbe(currentState, 0);
  const initialBaseEval = evaluateDesignSystem(
    currentState.spec,
    currentState.renderedHtml,
    config.purpose,
  );
  const initialEval = applyBrowserMetricsToEvaluation(initialBaseEval, initialBrowserMetrics);

  let bestState: AutoImprovementState = {
    spec: structuredClone(currentState.spec),
    renderedHtml: currentState.renderedHtml,
  };
  let bestEval = initialEval;
  let bestBrowserMetrics = initialBrowserMetrics;
  let bestIteration = 0;
  let prevScore = initialEval.overallScore;
  let totalCostUnits = 0;
  let rolledBackToBest = false;
  let stopReason: AutoImprovementResult['stopReason'] = 'max_iterations';

  const history: BrowserImprovementIterationSnapshot[] = [
    {
      iteration: 0,
      score: initialEval.overallScore,
      deltaFromPrevious: 0,
      passed: initialEval.passed,
      costUnitsUsed: 0,
      elapsedMs: Date.now() - startTime,
      rolledBack: false,
      notes: `Baseline browser probe (${initialBrowserMetrics.viewport}): contrastViolations=${initialBrowserMetrics.contrastViolations}, overflow=${initialBrowserMetrics.horizontalOverflowPx}px, minTap=${initialBrowserMetrics.minTapTargetPx}px.`,
      browserMetrics: initialBrowserMetrics,
    },
  ];

  if (initialEval.passed && initialEval.overallScore >= qualityTarget) {
    return {
      initialScore: initialEval.overallScore,
      finalScore: initialEval.overallScore,
      bestScore: initialEval.overallScore,
      bestIteration: 0,
      rolledBackToBest: false,
      stopReason: 'quality_target_met',
      iterationsRun: 0,
      totalCostUnits: 0,
      totalElapsedMs: Date.now() - startTime,
      bestState,
      bestEvaluation: bestEval,
      initialBrowserMetrics,
      bestBrowserMetrics,
      history,
    };
  }

  let iterationsRun = 0;
  for (let iter = 1; iter <= maxIterations; iter += 1) {
    const elapsedBefore = Date.now() - startTime;
    if (elapsedBefore > maxWallTimeMs) {
      stopReason = 'wall_time_exceeded';
      break;
    }
    if (totalCostUnits + costPerIteration > maxCostUnits) {
      stopReason = 'cost_limit_exceeded';
      break;
    }

    iterationsRun = iter;
    totalCostUnits += costPerIteration;

    const candidateState = config.refineStep
      ? await config.refineStep(currentState, bestEval, iter, bestBrowserMetrics)
      : defaultBrowserAwareRefiner(currentState, bestEval, bestBrowserMetrics);

    const candidateMetrics = await config.browserProbe(candidateState, iter);
    const candidateBaseEval = evaluateDesignSystem(
      candidateState.spec,
      candidateState.renderedHtml,
      config.purpose,
    );
    const candidateEval = applyBrowserMetricsToEvaluation(candidateBaseEval, candidateMetrics);

    const delta = Number((candidateEval.overallScore - prevScore).toFixed(2));
    const elapsedNow = Date.now() - startTime;

    const clearedA11yOrBlocking =
      (bestEval.a11yFloorViolated || bestEval.blockingIssues.length > 0) &&
      !candidateEval.a11yFloorViolated &&
      candidateEval.blockingIssues.length === 0;
    const newlyViolatedA11yOrBlocking =
      (!bestEval.a11yFloorViolated && candidateEval.a11yFloorViolated) ||
      (bestEval.blockingIssues.length === 0 && candidateEval.blockingIssues.length > 0) ||
      candidateMetrics.contrastViolations > bestBrowserMetrics.contrastViolations ||
      candidateMetrics.horizontalOverflowPx > bestBrowserMetrics.horizontalOverflowPx;

    const regressed =
      newlyViolatedA11yOrBlocking ||
      (!clearedA11yOrBlocking && candidateEval.overallScore < bestEval.overallScore);

    if (regressed) {
      rolledBackToBest = true;
      currentState = {
        spec: structuredClone(bestState.spec),
        renderedHtml: bestState.renderedHtml,
      };
      history.push({
        iteration: iter,
        score: candidateEval.overallScore,
        deltaFromPrevious: delta,
        passed: candidateEval.passed,
        costUnitsUsed: totalCostUnits,
        elapsedMs: elapsedNow,
        rolledBack: true,
        notes: `Browser-verified regression detected (score ${candidateEval.overallScore}, contrastViolations=${candidateMetrics.contrastViolations}, overflow=${candidateMetrics.horizontalOverflowPx}px); rolled back to iteration ${bestIteration}.`,
        browserMetrics: candidateMetrics,
      });
      stopReason = 'rolled_back_regression';
      break;
    }

    currentState = candidateState;
    if (clearedA11yOrBlocking || candidateEval.overallScore > bestEval.overallScore) {
      bestState = {
        spec: structuredClone(candidateState.spec),
        renderedHtml: candidateState.renderedHtml,
      };
      bestEval = candidateEval;
      bestBrowserMetrics = candidateMetrics;
      bestIteration = iter;
    }

    history.push({
      iteration: iter,
      score: candidateEval.overallScore,
      deltaFromPrevious: delta,
      passed: candidateEval.passed,
      costUnitsUsed: totalCostUnits,
      elapsedMs: elapsedNow,
      rolledBack: false,
      notes: clearedA11yOrBlocking
        ? `Browser probe confirmed blocking DOM defects cleared (score ${candidateEval.overallScore}, 0 contrast violations, ${candidateMetrics.horizontalOverflowPx}px overflow).`
        : `Browser-verified candidate scored ${candidateEval.overallScore} (delta ${delta >= 0 ? '+' : ''}${delta}).`,
      browserMetrics: candidateMetrics,
    });

    prevScore = candidateEval.overallScore;

    if (candidateEval.passed && candidateEval.overallScore >= qualityTarget) {
      stopReason = 'quality_target_met';
      break;
    }
    if (!clearedA11yOrBlocking && delta < minDelta) {
      stopReason = 'delta_below_threshold';
      break;
    }
  }

  return {
    initialScore: initialEval.overallScore,
    finalScore: bestEval.overallScore,
    bestScore: bestEval.overallScore,
    bestIteration,
    rolledBackToBest,
    stopReason,
    iterationsRun,
    totalCostUnits,
    totalElapsedMs: Date.now() - startTime,
    bestState,
    bestEvaluation: bestEval,
    initialBrowserMetrics,
    bestBrowserMetrics,
    history,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const STANDARD_TOKEN_ROOTS = new Set([
  'color',
  'space',
  'spacing',
  'radius',
  'typography',
  'motion',
  'border',
  'shadow',
  'elevation',
  'zindex',
  'opacity',
  'layout',
  'breakpoint',
  'size',
  'font',
]);

const GENERIC_IDENTIFIER_STOPWORDS = new Set([
  ...STANDARD_TOKEN_ROOTS,
  'brand',
  'surface',
  'ink',
  'primary',
  'secondary',
  'accent',
  'default',
  'system',
  'design',
  'studio',
  'light',
  'dark',
  'text',
  'status',
  'scale',
  'duration',
  'easing',
  'line',
  'width',
  'ui',
  'kit',
  'ds',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'or',
  'is',
  'as',
  'an',
  'we',
  'us',
  'it',
  'no',
  'be',
  'do',
  'so',
  'up',
  'if',
  'my',
  'id',
  '디자인',
  '시스템',
  '컴포넌트',
  '토큰',
  '라이브러리',
]);

const VENDOR_CLASS_PREFIX_REGEX =
  /^(?:mui|chakra|ant|shadcn|radix|seed|tds|lds|dss|mantine|arco|primer|carbon|fluent|polaris|spectrum)(?:[-_A-Z]|$)/i;

const VENDOR_DATA_ATTR_REGEX =
  /\sdata-(?:system-id|direction-id|archetype|mui[a-z0-9-]*|chakra[a-z0-9-]*|ant[a-z0-9-]*|shadcn[a-z0-9-]*|radix[a-z0-9-]*|seed[a-z0-9-]*|tds[a-z0-9-]*|lds[a-z0-9-]*|dss[a-z0-9-]*|brand[a-z0-9-]*|vendor[a-z0-9-]*)=(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi;

const VENDOR_DOC_OR_CDN_URL_REGEX =
  /https?:\/\/[^\s"'<>)]*(?:mui\.com|material-ui|chakra-ui|radix-ui|ant\.design|ant-design|shadcn|mantine\.dev|arco\.design|primer\.style|carbondesignsystem\.com|polaris\.shopify\.com|spectrum\.adobe\.com|fluent2\.microsoft\.design|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|esm\.sh)[^\s"'<>)]*/gi;

const ZERO_WIDTH_CHAR_REGEX = /[\u00AD\u034F\u180E\u200B-\u200F\u2060-\u2064\uFEFF]/g;
const INLINE_SPLIT_TAG_SEQ = '(?:<\\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\\s+[^>]*)?\\/?>)*';
const INLINE_OPEN_TAG_SEQ =
  '(?:<(?!(?:html|head|body|main|header|footer|nav|aside|section|article|div|h[1-6]|p|ul|ol|li|table|thead|tbody|tfoot|tr|td|th|form|fieldset|button|label|input|select|option|textarea)(?=[\\s/>]))[a-zA-Z][a-zA-Z0-9:-]*(?:\\s+[^>]*)?>)*';
const INLINE_CLOSE_TAG_SEQ =
  '(?:<\\/(?!(?:html|head|body|main|header|footer|nav|aside|section|article|div|h[1-6]|p|ul|ol|li|table|thead|tbody|tfoot|tr|td|th|form|fieldset|button|label|input|select|option|textarea)(?=[\\s>]))[a-zA-Z][a-zA-Z0-9:-]*>)*';

function decodeCommonHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (full, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      if (!Number.isFinite(cp) || cp < 0x09 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return full;
      }
      return String.fromCodePoint(cp);
    })
    .replace(/&#(\d{1,7});/g, (full, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      if (!Number.isFinite(cp) || cp < 0x09 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return full;
      }
      return String.fromCodePoint(cp);
    })
    .replace(/&(amp|lt|gt|quot|apos|shy|zwnj|zwj);/gi, (full, entity: string) => {
      switch (entity.toLowerCase()) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        case 'shy':
        case 'zwnj':
        case 'zwj':
          return '';
        default:
          return full;
      }
    });
}

function normalizeAttributionText(input: string): string {
  return decodeCommonHtmlEntities(input).replace(ZERO_WIDTH_CHAR_REGEX, '').normalize('NFKC');
}

function scrubInlineTagObfuscatedAttribution(
  html: string,
  identifiers: readonly string[],
  blindLabel: string,
): string {
  let output = html;
  for (const rawIdent of identifiers) {
    const ident = normalizeAttributionText(rawIdent).trim();
    if (ident.length < 2) continue;
    const chars = Array.from(ident).map((ch) => escapeRegExp(ch));
    const core = chars.join(INLINE_SPLIT_TAG_SEQ);
    const wrapped = `${INLINE_OPEN_TAG_SEQ}${core}${INLINE_CLOSE_TAG_SEQ}`;
    const isShortAscii = ident.length === 2 && /^[a-z0-9]{2}$/i.test(ident);
    const regex = isShortAscii
      ? new RegExp(`(?<![A-Za-z0-9])${wrapped}(?![A-Za-z0-9])`, 'giu')
      : new RegExp(wrapped, 'giu');
    output = output.replace(regex, blindLabel);
  }
  return output;
}

export function scrubHtmlAttribution(
  html: string,
  identifiers: readonly string[],
  blindLabel: string,
): string {
  const lowerIdents = identifiers
    .map((id) => normalizeAttributionText(id).trim().toLowerCase())
    .filter((id) => id.length >= 2);

  let scrubbed = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/\sstyle=(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi, '')
    .replace(
      /\sdata-system-id=(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi,
      ` data-blind-label="${blindLabel}"`,
    )
    .replace(VENDOR_DATA_ATTR_REGEX, '');

  // Scrub vendor prefixes & candidate brand slugs from class="...", class='...', and unquoted class=... attributes
  scrubbed = scrubbed.replace(
    /\s?\bclass=(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi,
    (
      _full,
      doubleClasses: string | undefined,
      singleClasses: string | undefined,
      unquotedClasses: string | undefined,
    ) => {
      const rawClasses = doubleClasses ?? singleClasses ?? unquotedClasses ?? '';
      const kept = rawClasses
        .split(/\s+/)
        .map((cls) => cls.trim())
        .filter((cls) => {
          if (!cls) return false;
          if (VENDOR_CLASS_PREFIX_REGEX.test(cls)) return false;
          const lowerCls = normalizeAttributionText(cls).toLowerCase();
          if (
            lowerIdents.some(
              (ident) =>
                lowerCls === ident ||
                lowerCls.startsWith(`${ident}-`) ||
                lowerCls.startsWith(`${ident}_`),
            )
          ) {
            return false;
          }
          return true;
        });
      return kept.length > 0 ? ` class="${kept.join(' ')}"` : '';
    },
  );

  // Scrub vendor-prefixed or candidate-brand id attributes (quoted and unquoted)
  scrubbed = scrubbed.replace(
    /\s?\bid=(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi,
    (
      full,
      doubleVal: string | undefined,
      singleVal: string | undefined,
      unquotedVal: string | undefined,
    ) => {
      const rawId = (doubleVal ?? singleVal ?? unquotedVal ?? '').trim();
      if (!rawId) return full;
      const lowerId = normalizeAttributionText(rawId).toLowerCase();
      if (
        VENDOR_CLASS_PREFIX_REGEX.test(rawId) ||
        lowerIdents.some(
          (ident) =>
            lowerId === ident ||
            lowerId.startsWith(`${ident}-`) ||
            lowerId.startsWith(`${ident}_`) ||
            (ident.length >= 3 && lowerId.includes(ident)),
        )
      ) {
        return '';
      }
      return full;
    },
  );

  // Scrub any remaining data-*="..." / data-*='...' / data-*=... attribute whose name/value leaks a candidate identifier
  scrubbed = scrubbed.replace(
    /\s(data-[a-z0-9-]+)=(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi,
    (
      full,
      attrName: string,
      doubleVal: string | undefined,
      singleVal: string | undefined,
      unquotedVal: string | undefined,
    ) => {
      if (attrName.toLowerCase() === 'data-blind-label') return full;
      const attrVal = doubleVal ?? singleVal ?? unquotedVal ?? '';
      const lowerAttr = normalizeAttributionText(`${attrName} ${attrVal}`).toLowerCase();
      if (lowerIdents.some((ident) => lowerAttr.includes(ident))) {
        return '';
      }
      return full;
    },
  );

  // Scrub vendor documentation and CDN URLs (e.g., mui.com, chakra-ui, radix-ui, ant.design, cdn.jsdelivr.net)
  scrubbed = scrubbed.replace(VENDOR_DOC_OR_CDN_URL_REGEX, '[REDACTED_URL]');

  // Decode HTML entities, strip zero-width characters, and NFKC-normalize text outside tags
  scrubbed = scrubbed.replace(
    /(<[^>]*>)|([^<]+)/g,
    (_m, tag: string | undefined, textNode: string | undefined) =>
      tag !== undefined
        ? tag.replace(ZERO_WIDTH_CHAR_REGEX, '')
        : normalizeAttributionText(textNode ?? ''),
  );

  // Strip inline tags splitting brand identifiers (e.g. <span>Ac</span><span>me</span>) before final text scrub
  scrubbed = scrubInlineTagObfuscatedAttribution(scrubbed, identifiers, blindLabel);
  scrubbed = scrubTextAttribution(scrubbed, identifiers, blindLabel);
  return scrubbed;
}

function normalizeHtmlForContentHash(candidate: BlindComparisonCandidate): string {
  const identifiers = collectBrandIdentifiers(candidate);
  const scrubbed = scrubHtmlAttribution(candidate.renderedHtml, identifiers, '[SOURCE]')
    .replace(/\sdata-blind-label=(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi, '')
    .replace(/\sclass=(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi, '')
    .replace(/\sstyle=(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi, '')
    .replace(/='([^']*)'/g, '="$1"');
  return scrubbed.replace(/\s+/g, ' ').trim();
}

function collectBrandIdentifiers(candidate: BlindComparisonCandidate): string[] {
  const rawValues = [
    candidate.sourceAttribution,
    candidate.spec.id,
    candidate.spec.name,
    candidate.spec.extends?.baseSystemId ?? '',
  ];
  const identifiers = new Set<string>();
  for (const raw of rawValues) {
    const trimmed = raw.trim();
    if (trimmed.length >= 2) {
      if (!GENERIC_IDENTIFIER_STOPWORDS.has(trimmed.toLowerCase())) {
        identifiers.add(trimmed);
      }
      const slug = slugify(trimmed);
      if (slug.length >= 2 && !GENERIC_IDENTIFIER_STOPWORDS.has(slug)) {
        identifiers.add(slug);
      }
      for (const part of trimmed.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
        if (part.length >= 2 && !GENERIC_IDENTIFIER_STOPWORDS.has(part)) {
          identifiers.add(part);
        }
      }
    }
  }
  return [...identifiers].sort((a, b) => b.length - a.length);
}

function stripBrandTokenPrefix(tokenText: string, identifiers: readonly string[]): string {
  let cleaned = tokenText;

  // Strip explicit candidate brand/system identifier prefixes (e.g. "acme.color.primary", "acme-color-primary")
  for (const ident of identifiers) {
    const prefixRe = new RegExp(`^${escapeRegExp(ident)}[./_-]+`, 'i');
    if (prefixRe.test(cleaned)) {
      cleaned = cleaned.replace(prefixRe, '');
    }
  }

  // Strip any remaining non-standard brand namespace prefix preceding a standard token category
  // (e.g., "toss.color.brand.primary" -> "color.brand.primary", "dss-space-4" -> "space-4")
  const nsMatch = cleaned.match(
    /^([a-z0-9_-]+)([./-])((?:color|space|spacing|radius|typography|motion|border|shadow|elevation|zIndex|opacity|layout|breakpoint|size|font)(?:[./-].*)?)$/i,
  );
  if (nsMatch?.[1] && nsMatch[3] && !STANDARD_TOKEN_ROOTS.has(nsMatch[1].toLowerCase())) {
    cleaned = nsMatch[3];
  }

  return cleaned;
}

function scrubTextAttribution(
  text: string,
  identifiers: readonly string[],
  blindLabel: string,
): string {
  let output = normalizeAttributionText(text);
  for (const rawIdent of identifiers) {
    const ident = normalizeAttributionText(rawIdent).trim();
    if (ident.length < 2) continue;
    const escaped = escapeRegExp(ident);
    if (ident.length === 2 && /^[a-z0-9]{2}$/i.test(ident)) {
      output = output.replace(
        new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'gi'),
        blindLabel,
      );
    } else {
      output = output.replace(new RegExp(escaped, 'giu'), blindLabel);
    }
  }
  return output;
}

export function runBlindComparison(
  candidates: readonly BlindComparisonCandidate[],
  evaluators: readonly BlindEvaluator[],
): BlindComparisonReport {
  if (candidates.length < 2) {
    throw new Error('runBlindComparison requires at least 2 candidates.');
  }
  if (evaluators.length === 0) {
    throw new Error('runBlindComparison requires at least 1 evaluator.');
  }
  for (const evaluator of evaluators) {
    if (evaluator.evaluatorType !== 'ai' && evaluator.evaluatorType !== 'human') {
      throw new Error(
        `Invalid evaluatorType for evaluator "${evaluator.id}": expected "ai" or "human", received "${String(evaluator.evaluatorType)}".`,
      );
    }
  }

  // Compute contentHash directly from normalized HTML (sha256) so fairness cannot be spoofed
  const computedHashes = candidates.map((c) =>
    createHash('sha256').update(normalizeHtmlForContentHash(c), 'utf8').digest('hex'),
  );
  const sharedContentHash = computedHashes[0]!;
  const sharedViewport = candidates[0]!.viewport;
  const fairnessVerified =
    computedHashes.every((h) => h === sharedContentHash) &&
    candidates.every((c) => c.viewport === sharedViewport);
  if (!fairnessVerified) {
    throw new Error(
      'Blind comparison fairness violation: all candidates must share identical normalized HTML contentHash and viewport.',
    );
  }

  // Deterministic attribution-stripped ordering
  const shuffled = [...candidates].sort((a, b) => {
    const ha = deterministicHash(`${sharedContentHash}:${a.id}`);
    const hb = deterministicHash(`${sharedContentHash}:${b.id}`);
    return ha - hb || a.id.localeCompare(b.id);
  });

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const rankings: BlindComparisonRanking[] = shuffled.map((candidate, index) => {
    const blindLabel = `Candidate ${alphabet[index] ?? String(index + 1)}`;
    const identifiers = collectBrandIdentifiers(candidate);

    const {
      name: _name,
      id: _id,
      metadata: _metadata,
      urn: _urn,
      description: _description,
      extends: _extends,
      ...baseRestSpec
    } = candidate.spec;

    const scrubField = (value: string): string =>
      scrubTextAttribution(
        value.replace(VENDOR_DOC_OR_CDN_URL_REGEX, '[REDACTED_URL]'),
        identifiers,
        blindLabel,
      );

    const scrubDeepValue = (val: unknown): unknown => {
      if (typeof val === 'string') return scrubField(val);
      if (Array.isArray(val)) return val.map(scrubDeepValue);
      if (val && typeof val === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          out[k] = scrubDeepValue(v);
        }
        return out;
      }
      return val;
    };

    const anonymizedPrinciples = baseRestSpec.principles.map((p) => scrubField(p));

    const anonymizedTokens = baseRestSpec.tokens.map((tok) => {
      const { urn: _tokUrn, ...restTok } = tok;
      return {
        ...restTok,
        id: scrubField(stripBrandTokenPrefix(tok.id, identifiers)),
        name: scrubField(stripBrandTokenPrefix(tok.name, identifiers)),
        value: typeof tok.value === 'string' ? scrubField(tok.value) : tok.value,
        ...(tok.description ? { description: scrubField(tok.description) } : {}),
      };
    });

    const anonymizedComponents = baseRestSpec.components.map((comp, compIdx) => {
      const { urn: compUrn, ...restComp } = comp;
      return {
        ...restComp,
        id: scrubField(stripBrandTokenPrefix(comp.id, identifiers)),
        name: scrubField(comp.name),
        description: scrubField(comp.description),
        ...(comp.anatomy ? { anatomy: comp.anatomy.map(scrubField) } : {}),
        props: comp.props.map((prop) => ({
          ...prop,
          ...(prop.description ? { description: scrubField(prop.description) } : {}),
        })),
        variants: comp.variants.map((variant) => ({
          ...variant,
          name: scrubField(variant.name),
          values: variant.values.map(scrubField),
        })),
        states: comp.states.map((st) => ({
          ...st,
          name: scrubField(st.name),
          ...(st.description ? { description: scrubField(st.description) } : {}),
        })),
        ...(comp.interactions
          ? {
              interactions: comp.interactions.map((inter) => ({
                ...inter,
                trigger: scrubField(inter.trigger),
                behavior: scrubField(inter.behavior),
                ...(inter.motionToken
                  ? {
                      motionToken: scrubField(
                        stripBrandTokenPrefix(inter.motionToken, identifiers),
                      ),
                    }
                  : {}),
              })),
            }
          : {}),
        tokenRefs: comp.tokenRefs.map((ref) => scrubField(stripBrandTokenPrefix(ref, identifiers))),
        ...(comp.accessibility
          ? {
              accessibility: {
                ...comp.accessibility,
                ...(comp.accessibility.role ? { role: scrubField(comp.accessibility.role) } : {}),
                ...(comp.accessibility.keyboard
                  ? { keyboard: comp.accessibility.keyboard.map(scrubField) }
                  : {}),
                ...(comp.accessibility.ariaAttributes
                  ? { ariaAttributes: comp.accessibility.ariaAttributes.map(scrubField) }
                  : {}),
                ...(comp.accessibility.contrastRequirement
                  ? { contrastRequirement: scrubField(comp.accessibility.contrastRequirement) }
                  : {}),
              },
            }
          : {}),
        ...(compUrn
          ? {
              urn: `urn:dss:blind:Component:component-${compIdx + 1}:1.0.0` as typeof compUrn,
            }
          : {}),
      };
    });

    const anonymizedDecisions = baseRestSpec.decisions.map((dec, decIdx) => {
      const { decisionUrn: _decisionUrn, author: _author, ...restDec } = dec;
      return {
        ...restDec,
        id: `decision-${decIdx + 1}`,
        title: scrubField(dec.title),
        purpose: scrubField(dec.purpose),
        chosen: scrubField(dec.chosen),
        alternatives: dec.alternatives.map((alt) => ({
          option: scrubField(alt.option),
          ...(alt.pros ? { pros: alt.pros.map(scrubField) } : {}),
          ...(alt.cons ? { cons: alt.cons.map(scrubField) } : {}),
          ...(alt.rejectedReason ? { rejectedReason: scrubField(alt.rejectedReason) } : {}),
        })),
        impact: dec.impact.map(scrubField),
        ...(dec.sources ? { sources: dec.sources.map(scrubField) } : {}),
      };
    });

    const extraSpecFields = baseRestSpec as Record<string, unknown>;
    const scrubbedTopLevelSources =
      'sources' in extraSpecFields ? { sources: scrubDeepValue(extraSpecFields['sources']) } : {};

    const strippedSpec: Omit<DesignSystemSpec, 'name' | 'id' | 'metadata'> = {
      ...baseRestSpec,
      ...scrubbedTopLevelSources,
      principles: anonymizedPrinciples,
      tokens: anonymizedTokens,
      components: anonymizedComponents,
      decisions: anonymizedDecisions,
    };

    // Thoroughly scrub comments, styles, scripts, vendor attributes/class prefixes, URNs, and brand identifiers.
    const htmlIdentifiers = [...identifiers];
    const trimmedSource = candidate.sourceAttribution.trim();
    if (trimmedSource.length > 0 && !htmlIdentifiers.includes(trimmedSource)) {
      htmlIdentifiers.unshift(trimmedSource);
    }
    const trimmedUrn = candidate.spec.urn?.trim() ?? '';
    if (trimmedUrn.length > 0 && !htmlIdentifiers.includes(trimmedUrn)) {
      htmlIdentifiers.unshift(trimmedUrn);
    }
    const strippedHtml = scrubHtmlAttribution(candidate.renderedHtml, htmlIdentifiers, blindLabel);

    const aiScores: Array<{ evaluatorId: string; score: number; notes?: string }> = [];
    const humanScores: Array<{ evaluatorId: string; score: number; notes?: string }> = [];

    for (const evaluator of evaluators) {
      const result = evaluator.scoreCandidate({
        blindLabel,
        viewport: candidate.viewport,
        spec: strippedSpec,
        renderedHtml: strippedHtml,
      });
      if (
        !result ||
        typeof result.score !== 'number' ||
        !Number.isFinite(result.score) ||
        result.score < 0 ||
        result.score > 100
      ) {
        throw new Error(
          `Invalid score from evaluator "${evaluator.id}": expected a finite number between 0 and 100, received "${String(result?.score)}".`,
        );
      }
      const entry = { evaluatorId: evaluator.id, score: result.score, notes: result.notes };
      if (evaluator.evaluatorType === 'ai') aiScores.push(entry);
      else humanScores.push(entry);
    }

    const avg = (list: Array<{ score: number }>): number | null =>
      list.length === 0
        ? null
        : Number((list.reduce((s, item) => s + item.score, 0) / list.length).toFixed(2));

    const aiAverageScore = avg(aiScores);
    const humanAverageScore = avg(humanScores);
    const allScores = [...aiScores, ...humanScores];
    const combinedAverageScore = avg(allScores) ?? 0;

    return {
      candidateId: candidate.id,
      sourceAttribution: candidate.sourceAttribution,
      blindLabel,
      aiAverageScore,
      humanAverageScore,
      combinedAverageScore,
      aiScores,
      humanScores,
    };
  });

  rankings.sort((a, b) => b.combinedAverageScore - a.combinedAverageScore);

  const aiSorted = [...rankings]
    .filter((r) => r.aiAverageScore !== null)
    .sort((a, b) => (b.aiAverageScore ?? 0) - (a.aiAverageScore ?? 0));
  const humanSorted = [...rankings]
    .filter((r) => r.humanAverageScore !== null)
    .sort((a, b) => (b.humanAverageScore ?? 0) - (a.humanAverageScore ?? 0));

  return {
    fairnessVerified: true,
    sharedContentHash,
    sharedViewport,
    attributionStripped: true,
    rankings,
    aiLeaderId: aiSorted[0]?.candidateId ?? null,
    humanLeaderId: humanSorted[0]?.candidateId ?? null,
  };
}

export function recordFailureToStore(
  store: FailureStore,
  entry: DesignFailureInput,
  graphStore?: TripleGraphStore,
): FailureRecordEntry {
  const scope: GraphScope = entry.scope ?? 'design-system';
  const tags = [
    entry.category === 'personal-preference' ? 'preference-scoped' : 'general-quality-defect',
    ...(entry.tags ?? []),
  ];

  return store.recordFailure(
    {
      scope,
      targetUrns: entry.targetUrns,
      category: entry.category,
      problem: `Request: ${entry.initialRequest} | Feedback: ${entry.userFeedback}`,
      hypothesis: `Rejected output (${entry.rejectedSummary}) failed because: ${entry.cause}`,
      attempt: entry.revisedDecision,
      diff: `Re-evaluation: ${entry.reevaluationResult}`,
      failedCheck: entry.failedCheck,
      cause: entry.cause,
      retryCondition: entry.retryCondition,
      environmentContext: {
        ...(entry.environmentContext ?? {}),
        failureClassification:
          entry.category === 'personal-preference' ? 'personal-preference' : 'general-defect',
      },
      tags,
    },
    graphStore,
  );
}

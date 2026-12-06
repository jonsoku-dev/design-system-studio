import type {
  DecisionRationale,
  GraphDocument,
  KnowledgeCatalog,
  KnowledgePatternEntry,
  KnowledgeVisibility,
} from '@dss/core-graph';

export const BENCHMARK_CATEGORIES = [
  'headless',
  'component',
  'source-distribution',
  'creative',
  'product',
] as const;
export type BenchmarkCategory = (typeof BENCHMARK_CATEGORIES)[number];

export const Q41_DIMENSIONS = [
  'api',
  'architecture',
  'state',
  'accessibility',
  'interaction',
  'styling',
  'edgeCases',
  'testing',
  'performance',
  'documentation',
  'evolution',
  'tradeoffs',
] as const;
export type Q41DimensionKey = (typeof Q41_DIMENSIONS)[number];

export const CORE_COMPONENTS = [
  'Button',
  'Dialog',
  'Input',
  'Select',
  'Tabs',
  'Sheet',
  'Toast',
  'Card',
  'Table',
  'Badge',
] as const;
export type CoreComponentName = (typeof CORE_COMPONENTS)[number];

export const Q42_COMPARISON_AXES = [
  'apiDesign',
  'sizeScale',
  'variantArchitecture',
  'stateHandling',
  'accessibility',
  'loadingFeedback',
  'iconComposition',
  'responsiveBehavior',
  'extensibility',
  'visualCraft',
  'usageRules',
] as const;
export type Q42ComparisonAxis = (typeof Q42_COMPARISON_AXES)[number];

export type PurposeTrack =
  | 'headless'
  | 'styled-component'
  | 'source-distribution'
  | 'creative-marketing'
  | 'product-design-system';

export interface OssRepoBenchmarkTarget {
  readonly sourceType: 'oss-git-repo';
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly kind: 'ui-library' | 'product-system';
  readonly category: BenchmarkCategory;
  readonly repoUrl: string;
  readonly homepage?: string;
  readonly summary: string;
  readonly visibility: KnowledgeVisibility;
}

export interface RestrictedReferenceTarget {
  readonly sourceType: 'restricted-reference';
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly kind: 'product-system' | 'reference-site';
  readonly category: BenchmarkCategory;
  readonly referenceUrl: string;
  readonly licenseSummary: string;
  readonly restrictionTerms: string;
  readonly summary: string;
  readonly visibility: KnowledgeVisibility;
}

export type BenchmarkTarget = OssRepoBenchmarkTarget | RestrictedReferenceTarget;

export type CloneStrategy = 'depth-1' | 'depth-1-blobless' | 'existing';

export interface WorkspaceManifestEntry {
  slug: string;
  id: string;
  name: string;
  repoUrl: string;
  commitSha: string | null;
  branch: string | null;
  clonedAt: string;
  cloneStrategy: CloneStrategy | 'failed';
  status: 'cloned' | 'failed';
  error?: string;
}

export interface WorkspaceManifest {
  version: string;
  updatedAt: string;
  entries: Record<string, WorkspaceManifestEntry>;
}

export type LicenseClassification =
  | 'redistributable-knowledge-only'
  | 'split-license-restricted-assets'
  | 'restricted-modified-license'
  | 'restricted-reference-only'
  | 'unknown-restricted';

export type LicenseTriageCategory =
  | 'mit-permissive'
  | 'copyleft-gpl'
  | 'commons-clause'
  | 'split-license'
  | 'proprietary-pro'
  | 'credit-metered'
  | 'unverified';

export interface LicenseTriageInput {
  name: string;
  licenseText?: string;
  licenseField?: string;
  readmeText?: string;
  pricingNotes?: string;
}

export interface LicenseTriageResult {
  name: string;
  category: LicenseTriageCategory;
  spdxId: string;
  licenseName: string;
  redistributionAllowed: boolean;
  commercialSaaSAllowed: boolean;
  selfHostedKitResaleAllowed: boolean;
  creditDependency: boolean;
  warnings: string[];
}

export interface LicenseGuardRules {
  allowSourceCodeCopy: false;
  allowAssetRedistribution: false;
  allowAbstractKnowledgePublication: boolean;
  allowPublicCatalogEntry: boolean;
  requiredAttribution: boolean;
  notes: string[];
}

export interface LicenseInspectionResult {
  sourceId: string;
  slug: string;
  name: string;
  repoOrUrl: string;
  spdxId: string;
  licenseName: string;
  classification: LicenseClassification;
  redistributionAllowed: boolean;
  licenseFilesFound: string[];
  packageLicenseField?: string;
  copyrightNotice?: string;
  guardRules: LicenseGuardRules;
  inspectedAt: string;
}

export interface DimensionEvidence {
  dimension: Q41DimensionKey;
  summary: string;
  signals: string[];
  evidenceFiles: string[];
  metrics: Record<string, number | string | boolean>;
}

export interface AnalyzedComponentRecord {
  name: string;
  canonicalName: CoreComponentName | string;
  sourceFiles: string[];
  testFiles: string[];
  docFiles: string[];
  exportedSymbols: string[];
  propsDetected: string[];
  ariaAttributes: string[];
  keyboardInteractions: string[];
  stateHooks: string[];
  stylingMechanisms: string[];
  sizeTokens: string[];
  variantProps: string[];
  supportsLoading: boolean;
  supportsIconComposition: boolean;
  supportsAsChildOrPolymorphic: boolean;
}

export interface LibraryAnalysisStats {
  totalSourceFiles: number;
  totalTestFiles: number;
  totalDocFiles: number;
  packageCount: number;
  hasTypeScript: boolean;
  hasStorybook: boolean;
  hasCssVariables: boolean;
  hasTailwind: boolean;
  hasDataAttributes: boolean;
  hasAnimationPrimitives: boolean;
}

export interface LibraryAnalysisResult {
  sourceId: string;
  slug: string;
  name: string;
  kind: 'ui-library' | 'product-system' | 'reference-site' | 'internal-library';
  category: BenchmarkCategory;
  repoOrUrl: string;
  commitSha: string;
  branch?: string;
  packageVersion: string;
  license: LicenseInspectionResult;
  redistributable: boolean;
  visibility: KnowledgeVisibility;
  analyzedAt: string;
  summary: string;
  dimensions: Record<Q41DimensionKey, DimensionEvidence>;
  components: AnalyzedComponentRecord[];
  patterns: KnowledgePatternEntry[];
  antiPatterns: KnowledgePatternEntry[];
  decisions: DecisionRationale[];
  stats: LibraryAnalysisStats;
}

export interface LibraryComponentComparisonCell {
  sourceId: string;
  libraryName: string;
  category: BenchmarkCategory;
  supported: boolean;
  redistributable: boolean;
  evidenceFiles: string[];
  axes: Record<Q42ComparisonAxis, string>;
  strengths: string[];
  constraints: string[];
}

export interface PurposeRecommendation {
  purpose: PurposeTrack;
  recommendedSources: string[];
  rationale: string;
  tradeoffs: string[];
}

export interface ComponentCrossComparison {
  component: CoreComponentName;
  libraries: LibraryComponentComparisonCell[];
  axisHighlights: Record<Q42ComparisonAxis, string>;
  purposeRecommendations: PurposeRecommendation[];
}

export interface CrossComparisonReport {
  version: string;
  generatedAt: string;
  coreComponents: CoreComponentName[];
  axes: Q42ComparisonAxis[];
  comparisons: ComponentCrossComparison[];
  overallRecommendations: PurposeRecommendation[];
}

export type LeakCode =
  | 'ABSOLUTE_LOCAL_PATH'
  | 'BENCHMARK_WORKSPACE_LEAK'
  | 'NON_PUBLIC_VISIBILITY'
  | 'RESTRICTED_CONTENT_COPY';

export interface LeakFinding {
  severity: 'error';
  code: LeakCode;
  location: string;
  detail: string;
}

export interface LeakScanResult {
  clean: boolean;
  scannedFiles: number;
  findings: LeakFinding[];
}

export interface PublishedKnowledgeBundle {
  version: string;
  catalog: KnowledgeCatalog;
  graph: GraphDocument;
  comparisons: CrossComparisonReport;
  licenses: LicenseInspectionResult[];
  writtenFiles: string[];
  leakScan: LeakScanResult;
}

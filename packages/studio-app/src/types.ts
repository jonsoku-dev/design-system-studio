import type {
  CrossComparisonReport,
  CustomBenchmarkEntry,
  CustomBenchmarkSourceKind,
  LicenseInspectionResult,
} from '@dss/benchmark-pipeline';
import type {
  BenchmarkSourceSummary,
  ComponentSpec,
  DesignSystemSpec,
  GraphDocument,
  GraphEdge,
  GraphNode,
  GraphUrn,
  KnowledgeCatalog,
  KnowledgeVisibility,
  MergeConflict,
  TokenEntry,
  VerificationStatus,
} from '@dss/core-graph';
import type {
  AntiSlopAuditReport,
  ComponentScale,
  DirectionCandidate,
  DirectionDiversityReport,
  DomainKind,
  EmotionalFeedbackInterpretation,
  FeedbackSnapshot,
  InterviewMode,
  LocaleCode,
  NpmPublishCommandRunner,
  PreferenceEntry,
  ProjectBrief,
  ProjectRecord,
  RemixResult,
  RemixSelection,
  SpecOrigin,
} from '@dss/design-intelligence';
import type {
  AiViolationAuditReport,
  ExtensionKind,
  FigmaPermissionPolicy,
} from '@dss/integrations';
import type {
  ApprovalReport,
  ApprovalReportStatus,
  CohortComparisonReport,
  CohortMetricsSnapshot,
  ExternalProjectOptIn,
  ExternalProjectPermissionGrant,
  TelemetryEvent,
} from '@dss/self-improvement';

export interface StudioServerOptions {
  host?: string;
  port?: number;
  workspaceRoot: string;
  projectDir?: string;
  stateDir?: string;
  knowledgeDir?: string;
  allowPrivateNetwork?: boolean;
  npmCommandRunner?: NpmPublishCommandRunner;
  /**
   * Optional out-of-band operator secret required via X-DSS-Operator-Secret header
   * on privileged human-gate endpoints. Defaults to DSS_STUDIO_OPERATOR_SECRET or a
   * random 24-byte hex secret, NEVER embedded in HTML or exposed via /api/state or MCP.
   */
  operatorSecret?: string;
}

export interface StudioServerHandle {
  url: string;
  port: number;
  host: string;
  sessionToken?: string;
  operatorSecret: string;
  close: () => Promise<void>;
  getStateSummary: () => Record<string, unknown>;
}

export interface StudioHistoryEntry {
  id: string;
  timestamp: string;
  actor: string;
  channel: 'studio' | 'ai' | 'figma' | 'system' | 'external-ssot';
  action: string;
  summary: string;
  changedPaths: string[];
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export interface StudioUndoSnapshot {
  id: string;
  timestamp: string;
  label: string;
  spec: DesignSystemSpec;
  origin?: SpecOrigin | null;
  /** Feedback remembered for the project of `spec`. */
  feedback?: FeedbackSnapshot;
}

export interface StudioExtensionRecord {
  id: string;
  name: string;
  version: string;
  kind: ExtensionKind;
  namespace?: string;
  description?: string;
  builtIn: boolean;
  details: Record<string, unknown>;
  registeredAt: string;
}

export interface StudioGeneratedBundleSummary {
  outputDir: string;
  systemId: string;
  systemName: string;
  version: string;
  writtenFiles: string[];
  generatedAt: string;
}

export interface StudioFigmaSyncRecord {
  timestamp: string;
  fileKey: string;
  pageId: string;
  mode: 'live-sync' | 'write-plan';
  reviewRequired: boolean;
  reviewReasons: string[];
  autoMergedCount: number;
  conflictCount: number;
  witnessedPropertyPaths: string[];
  tokenUpdateCount?: number;
}

export type StudioProjectBrief = Pick<ProjectBrief, 'prompt' | 'domain' | 'locale' | 'name'>;

/** A project record with what the Studio Generate tab shows. `directions` includes the remixed candidate. */
export interface StudioProject extends ProjectRecord {
  diversityReport: DirectionDiversityReport | null;
  lastRemix: RemixResult | null;
}

export interface PersistedStudioState {
  schemaVersion: '1.0.0';
  workspaceId: string;
  updatedAt: string;
  activeSpec: DesignSystemSpec;
  history: StudioHistoryEntry[];
  undoStack: StudioUndoSnapshot[];
  /** Most recently used first. */
  projects: StudioProject[];
  /** Where `activeSpec` came from. */
  specOrigin: SpecOrigin | null;
  lastFeedback: EmotionalFeedbackInterpretation | null;
  lastGeneratedBundle: StudioGeneratedBundleSummary | null;
  lastAntiSlopAudit?: AntiSlopAuditReport | null;
  lastDesignMd?: string | null;
  preferences: PreferenceEntry[];
  figmaPolicy: FigmaPermissionPolicy;
  figmaConflicts: MergeConflict[];
  lastFigmaSync: StudioFigmaSyncRecord | null;
  customExtensions: StudioExtensionRecord[];
  lastAiAudit: AiViolationAuditReport | null;
  approvalReports: ApprovalReport[];
  telemetryEvents: TelemetryEvent[];
  cohortSnapshots: CohortMetricsSnapshot[];
  externalOptIn: ExternalProjectOptIn;
}

export interface LoadedKnowledgeBundle {
  knowledgeDir: string | null;
  loadedFromDisk: boolean;
  catalog: KnowledgeCatalog;
  comparisons: CrossComparisonReport | null;
  licenses: LicenseInspectionResult[];
  knowledgeGraph: GraphDocument | null;
  customBenchmarks: CustomBenchmarkEntry[];
  warnings: string[];
}

export interface StudioGraphSummaryPayload {
  totalNodes: number;
  totalEdges: number;
  statusCounts: Record<VerificationStatus, number>;
  counts: {
    requirements: number;
    designDecisions: number;
    implementation: number;
    documentation: number;
    tests: number;
    affectedScreens: number;
    totalNodes: number;
  };
  consistency: {
    releaseReady: boolean;
    issueCount: number;
    summary: string;
  };
  nodes: Array<{
    id: GraphUrn;
    scope: GraphNode['scope'];
    kind: GraphNode['kind'];
    slug: string;
    version: string;
    title: string;
    summary?: string;
    status: VerificationStatus;
    tags?: string[];
  }>;
  edges: GraphEdge[];
}

export interface StudioBootstrapPayload {
  workspaceId: string;
  stateFilePath: string;
  studioSessionToken?: string;
  updatedAt: string;
  activeSpec: DesignSystemSpec;
  currentBrief: StudioProjectBrief | null;
  history: StudioHistoryEntry[];
  undoDepth: number;
  directions: DirectionCandidate[];
  diversityReport: DirectionDiversityReport | null;
  lastRemix: RemixResult | null;
  lastFeedback: EmotionalFeedbackInterpretation | null;
  lastGeneratedBundle: StudioGeneratedBundleSummary | null;
  lastAntiSlopAudit?: AntiSlopAuditReport | null;
  lastDesignMd?: string | null;
  preferences: PreferenceEntry[];
  graph: StudioGraphSummaryPayload;
  knowledge: {
    knowledgeDir: string | null;
    loadedFromDisk: boolean;
    version: string;
    sourceCount: number;
    redistributableCount: number;
    restrictedCount: number;
    patternCount: number;
    antiPatternCount: number;
    sources: BenchmarkSourceSummary[];
    customBenchmarks: CustomBenchmarkEntry[];
    coreComponents: string[];
  };
  figma: {
    policy: FigmaPermissionPolicy;
    conflicts: MergeConflict[];
    lastSync: StudioFigmaSyncRecord | null;
  };
  extensions: StudioExtensionRecord[];
  lastAiAudit: AiViolationAuditReport | null;
  approvals: {
    reports: ApprovalReport[];
    cohortSnapshots: CohortMetricsSnapshot[];
    cohortComparison: CohortComparisonReport | null;
    externalOptIn: ExternalProjectOptIn;
  };
  warnings: string[];
}

export interface GenerateDirectionsInput {
  prompt: string;
  mode?: InterviewMode;
  domain?: DomainKind;
  locale?: LocaleCode;
  references?: string[];
  brandName?: string;
}

export interface GenerateRemixInput {
  selection: RemixSelection;
}

export interface GenerateFeedbackInput {
  feedback: string;
}

export interface GenerateSystemInput {
  prompt?: string;
  domain?: DomainKind;
  locale?: LocaleCode;
  scale?: ComponentScale;
  directionId?: string;
  version?: string;
  brandName?: string;
}

export interface SsotEditInput {
  actor?: string;
  channel?: 'studio' | 'ai' | 'figma' | 'system';
  reason?: string;
  tokens?: Array<{
    id?: string;
    name: string;
    category?: TokenEntry['category'];
    tier?: TokenEntry['tier'];
    value: string | number | Record<string, unknown>;
    description?: string;
  }>;
  componentUpdate?: {
    id: string;
    description?: string;
    addVariant?: { name: string; values: string[]; defaultValue?: string };
    updateProp?: {
      name: string;
      type?: string;
      defaultValue?: unknown;
      required?: boolean;
      description?: string;
    };
    updateState?: { name: string; description?: string; tokenOverrides?: Record<string, string> };
  };
  addComponent?: ComponentSpec;
}

export interface RegisterBenchmarkInput {
  slug: string;
  name: string;
  sourceKind: CustomBenchmarkSourceKind;
  location: string;
  visibility: KnowledgeVisibility;
  license?: string;
  redistributable?: boolean;
  notes?: string;
  focusAreas?: string[];
  tags?: string[];
}

export interface FigmaSyncRequestInput {
  fileKey?: string;
  pageId?: string;
  mode?: 'live-sync' | 'write-plan';
  propertyPath?: string;
  figmaValue?: unknown;
  simulateConflict?: boolean;
  codeValue?: unknown;
  includeCharacters?: boolean;
}

export interface FigmaResolveRequestInput {
  conflictId: string;
  chosenValue: unknown;
  chosenActor?: string;
  rationale?: string;
}

export interface RegisterExtensionInput {
  id: string;
  name: string;
  version?: string;
  kind: ExtensionKind;
  namespace?: string;
  description?: string;
  styleFamily?: string;
  targetFormat?: string;
  supportedPlatforms?: string[];
}

export interface AiAuditRequestInput {
  usedComponentIds?: string[];
  usedTokenRefs?: string[];
  inlineRawStyles?: Record<string, string | number>;
  proposedNewComponents?: Array<{
    name: string;
    description: string;
    props?: string[];
  }>;
}

export interface SelfImprovementDecideInput {
  reportId: string;
  nextStatus: ApprovalReportStatus;
  decidedBy?: string;
  note?: string;
}

export interface ExternalOptInUpdateInput {
  projectId?: string;
  designSystemId?: string;
  enabled: boolean;
  optedInBy?: string;
  dataDir?: string;
  permissions?: Partial<ExternalProjectPermissionGrant>;
  allowedPaths?: string[];
}

export interface StudioSseEvent {
  type: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

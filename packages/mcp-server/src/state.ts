import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  type CrossComparisonReport,
  CustomBenchmarkRegistry,
  type LicenseInspectionResult,
} from '@dss/benchmark-pipeline';
import {
  ChangeDetector,
  type DesignSystemSpec,
  FailureStore,
  type GraphEdge,
  type GraphNode,
  hashHumanToken,
  isDisallowedApprover,
  type KnowledgeCatalog,
  type SsotMergeResult,
  TripleGraphStore,
} from '@dss/core-graph';
import {
  assertPublishableBundleDir,
  canonicalizePath,
  computeOnDiskPublishBinding,
  type DirectionCandidate,
  type FeedbackSnapshot,
  type InterviewSession,
  isPublishTokenValid,
  issuePublishToken,
  type NpmPublishCommandRunner,
  PreferenceStore,
  type ProjectRecord,
  type PublishTokenTarget,
  type SpecOrigin,
  snapshotFeedback,
} from '@dss/design-intelligence';
import {
  CommonSpecDiscoveryIndex,
  createCommonSpecEnvelope,
  DEFAULT_RESTRICTIVE_FIGMA_POLICY,
  ExtensionRegistry,
  type FigmaPermissionPolicy,
  registerLineStarterWebAdapter,
} from '@dss/integrations';
import {
  type ApprovalReport,
  CohortMetricsTracker,
  computeReportContentHash,
  DualScopeManager,
  findValidApprovalToken,
  GOVERNANCE_STATE_FILENAME,
  type GovernanceState,
  issueApprovalToken,
  readGovernanceState,
  SelfImprovementLoop,
  SeparationOfPowersError,
  TelemetryStore,
  writeGovernanceState,
} from '@dss/self-improvement';
import {
  loadStudioModule,
  type ResolvedRuntimePaths,
  resolveRuntimePaths,
  type StudioModuleLoader,
  type StudioServerHandle,
} from './runtime-paths.js';

export interface SpecRevisionEntry {
  revision: number;
  timestamp: string;
  actor: string;
  summary: string;
  spec: DesignSystemSpec;
  origin: SpecOrigin | null;
  /** Feedback of the spec's project when the revision was made. */
  feedback?: FeedbackSnapshot;
}

export interface StudioRuntimeState extends GovernanceState {
  paths: ResolvedRuntimePaths;
  catalog: KnowledgeCatalog;
  comparisons: CrossComparisonReport | null;
  licenses: LicenseInspectionResult[];
  graphStore: TripleGraphStore;
  changeDetector: ChangeDetector;
  failureStore: FailureStore;
  preferenceStore: PreferenceStore;
  discoveryIndex: CommonSpecDiscoveryIndex;
  extensionRegistry: ExtensionRegistry;
  telemetryStore: TelemetryStore;
  improvementLoop: SelfImprovementLoop;
  dualScopeManager: DualScopeManager;
  metricsTracker: CohortMetricsTracker;
  customBenchmarks: CustomBenchmarkRegistry;
  studioLoader: StudioModuleLoader;
  allowPrivateNetwork: boolean;
  figmaPolicy: FigmaPermissionPolicy;
  loadWarnings: string[];

  // Live session caches
  interviews: Map<string, InterviewSession>;
  directions: DirectionCandidate[];
  activeSpec: DesignSystemSpec | null;
  /** Most recently used first. */
  projects: ProjectRecord[];
  activeCandidateSource: 'direction' | 'spec';
  specHistory: SpecRevisionEntry[];
  pendingMerges: Map<
    string,
    { mergeResult: SsotMergeResult; spec: DesignSystemSpec; origin: SpecOrigin | null }
  >;
  npmCommandRunner?: NpmPublishCommandRunner;
  studioHandle: StudioServerHandle | null;

  pushSpecRevision: (
    spec: DesignSystemSpec,
    actor: string,
    summary: string,
    origin: SpecOrigin | null,
  ) => SpecRevisionEntry;
}

export interface CreateRuntimeStateOptions {
  workspaceRoot?: string;
  knowledgeDir?: string;
  stateDir?: string;
  cwd?: string;
  runtimeDir?: string;
  env?: NodeJS.ProcessEnv;
  studioLoader?: StudioModuleLoader;
  allowPrivateNetwork?: boolean;
  figmaPolicy?: FigmaPermissionPolicy;
  npmCommandRunner?: NpmPublishCommandRunner;
}

export function getGovernanceStatePath(state: Pick<StudioRuntimeState, 'paths'>): string {
  return path.join(state.paths.stateDir, GOVERNANCE_STATE_FILENAME);
}

export function syncGovernanceStateFromDisk(state: StudioRuntimeState): void {
  readGovernanceState(getGovernanceStatePath(state), state);
}

export function persistGovernanceState(state: StudioRuntimeState): void {
  writeGovernanceState(getGovernanceStatePath(state), state);
}

export function saveApprovalReport(state: StudioRuntimeState, report: ApprovalReport): void {
  state.approvalReports.set(report.id, report);
  persistGovernanceState(state);
}

/** Not an MCP tool on purpose. Only the terminal and Studio, where a person confirms, call it. */
export function issueHumanPublishToken(
  state: StudioRuntimeState,
  input: PublishTokenTarget & { issuedTo: string; ttlMs?: number },
): string {
  const { workspaceRoot, stateDir } = state.paths;
  const bundleDir = canonicalizePath(path.resolve(workspaceRoot, input.bundleDir), {
    allowedCanonicalRoots: [workspaceRoot, stateDir].map((root) =>
      canonicalizePath(root, { rejectProtectedSymlinkTargets: false }),
    ),
    rawPath: input.bundleDir,
    baseRoot: workspaceRoot,
  });
  assertPublishableBundleDir(bundleDir, { rawPath: input.bundleDir, workspaceRoot, stateDir });
  const { token, record } = issuePublishToken({ ...input, bundleDir }, input);
  state.humanPublishTokens.set(record.tokenHash, record);
  persistGovernanceState(state);
  return token;
}

export function consumeHumanPublishToken(
  state: StudioRuntimeState,
  input: PublishTokenTarget & { token: string | undefined; approvedBy: string },
): boolean {
  const token = input.token?.trim();
  if (!token) return false;
  syncGovernanceStateFromDisk(state);
  const record = state.humanPublishTokens.get(hashHumanToken(token));
  if (
    !record ||
    !isPublishTokenValid(record, input, computeOnDiskPublishBinding(input.bundleDir, input))
  ) {
    return false;
  }
  record.used = true;
  record.usedAt = Date.now();
  persistGovernanceState(state);
  return true;
}

/** Not an MCP tool on purpose. Only the terminal and Studio, where a person confirms, call it. */
export function issueHumanApprovalToken(
  state: StudioRuntimeState,
  input: { reportId: string; issuedTo: string; contentHash?: string; ttlMs?: number },
): string {
  const reportId = input.reportId?.trim();
  const issuedTo = input.issuedTo?.trim();
  if (!reportId) {
    throw new Error('issueHumanApprovalToken requires a non-empty reportId.');
  }
  if (isDisallowedApprover(issuedTo)) {
    throw new SeparationOfPowersError(
      'HUMAN_APPROVAL_REQUIRED',
      `Cannot issue human approval token to non-human/automation or placeholder actor "${String(input.issuedTo ?? '')}".`,
      { proposerId: '', implementerId: '', evaluatorId: '', approverId: issuedTo ?? '' },
    );
  }
  syncGovernanceStateFromDisk(state);
  const existingReport = state.approvalReports.get(reportId);
  const computedReportHash = existingReport ? computeReportContentHash(existingReport) : undefined;
  const contentHash = input.contentHash?.trim() || computedReportHash;
  if (!contentHash) {
    throw new Error(
      `ApprovalReport "${reportId}" not found; cannot bind humanApprovalToken without report contentHash.`,
    );
  }
  if (computedReportHash && contentHash !== computedReportHash) {
    throw new Error(
      `ContentHash mismatch when issuing humanApprovalToken for report "${reportId}".`,
    );
  }
  const { token, record } = issueApprovalToken(
    { id: reportId, contentHash },
    { issuedTo, ttlMs: input.ttlMs },
  );
  state.humanApprovalTokens.set(record.tokenHash, record);
  persistGovernanceState(state);
  return token;
}

export function consumeHumanApprovalToken(
  state: StudioRuntimeState,
  input: { token: string | undefined; reportId: string; contentHash?: string; decidedBy: string },
): boolean {
  syncGovernanceStateFromDisk(state);
  const existingReport = state.approvalReports.get(input.reportId);
  const record = findValidApprovalToken(state.humanApprovalTokens, {
    ...input,
    contentHash:
      input.contentHash?.trim() || (existingReport ? computeReportContentHash(existingReport) : ''),
  });
  if (!record) return false;
  record.usedAt = Date.now();
  persistGovernanceState(state);
  return true;
}

function readJsonIfExists<T>(filePath: string, loadWarnings: string[], label: string): T | null {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    loadWarnings.push(`Failed to load ${label} (${path.basename(filePath)}): ${message}`);
    return null;
  }
}

function emptyCatalog(): KnowledgeCatalog {
  return {
    version: '1.0.0',
    generatedAt: new Date().toISOString(),
    sources: [],
    patterns: [],
    antiPatterns: [],
    decisions: [],
  };
}

function loadCombinedGraphStore(
  paths: ResolvedRuntimePaths,
  loadWarnings: string[],
): TripleGraphStore {
  let store: TripleGraphStore;
  if (existsSync(paths.graphPath)) {
    try {
      store = TripleGraphStore.loadFromFile(paths.graphPath);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      loadWarnings.push(
        `Failed to load project graph (${path.basename(paths.graphPath)}): ${message}`,
      );
      store = new TripleGraphStore();
    }
  } else {
    store = new TripleGraphStore();
  }

  const knowledgeGraphPath = path.join(paths.knowledgeDir, 'knowledge-graph.json');
  if (existsSync(knowledgeGraphPath)) {
    try {
      const rawParsed = JSON.parse(readFileSync(knowledgeGraphPath, 'utf8')) as {
        scope?: unknown;
        nodes?: unknown;
        edges?: unknown;
      };
      if (rawParsed && rawParsed.scope === 'knowledge' && Array.isArray(rawParsed.nodes)) {
        if (store.listNodes({ scope: 'knowledge' }).length === 0 && rawParsed.nodes.length > 0) {
          store.upsertNodes(rawParsed.nodes as GraphNode[]);
          if (Array.isArray(rawParsed.edges) && rawParsed.edges.length > 0) {
            store.addEdges(rawParsed.edges as GraphEdge[]);
          }
        }
      } else {
        const kStore = TripleGraphStore.loadFromFile(knowledgeGraphPath);
        const bundle = kStore.toBundle();
        if (
          store.listNodes({ scope: 'knowledge' }).length === 0 &&
          bundle.knowledge.nodes.length > 0
        ) {
          store.upsertNodes(bundle.knowledge.nodes);
          store.addEdges(bundle.knowledge.edges);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      loadWarnings.push(
        `Failed to load knowledge graph (${path.basename(knowledgeGraphPath)}): ${message}`,
      );
    }
  }

  return store;
}

export function createRuntimeState(options: CreateRuntimeStateOptions = {}): StudioRuntimeState {
  const paths = resolveRuntimePaths({
    workspaceRoot: options.workspaceRoot,
    knowledgeDir: options.knowledgeDir,
    stateDir: options.stateDir,
    cwd: options.cwd,
    runtimeDir: options.runtimeDir,
    env: options.env,
  });

  const loadWarnings: string[] = [...paths.warnings];

  const catalog =
    readJsonIfExists<KnowledgeCatalog>(
      path.join(paths.knowledgeDir, 'catalog.json'),
      loadWarnings,
      'knowledge catalog',
    ) ?? emptyCatalog();
  const comparisons = readJsonIfExists<CrossComparisonReport>(
    path.join(paths.knowledgeDir, 'comparisons.json'),
    loadWarnings,
    'knowledge comparisons',
  );
  const licenses =
    readJsonIfExists<LicenseInspectionResult[]>(
      path.join(paths.knowledgeDir, 'licenses.json'),
      loadWarnings,
      'knowledge licenses',
    ) ?? [];

  const graphStore = loadCombinedGraphStore(paths, loadWarnings);
  const extensionRegistry = new ExtensionRegistry();
  registerLineStarterWebAdapter(extensionRegistry);

  const discoveryIndex = new CommonSpecDiscoveryIndex();
  const specHistory: SpecRevisionEntry[] = [];

  const state: StudioRuntimeState = {
    paths,
    catalog,
    comparisons,
    licenses,
    graphStore,
    changeDetector: new ChangeDetector(),
    failureStore: new FailureStore(),
    preferenceStore: new PreferenceStore(),
    discoveryIndex,
    extensionRegistry,
    telemetryStore: new TelemetryStore(),
    improvementLoop: new SelfImprovementLoop(),
    dualScopeManager: new DualScopeManager({
      pluginDataDir: path.join(paths.stateDir, 'self-improvement', 'plugin'),
    }),
    metricsTracker: new CohortMetricsTracker(),
    customBenchmarks: new CustomBenchmarkRegistry(path.join(paths.stateDir, 'benchmarks')),
    studioLoader: options.studioLoader ?? (() => loadStudioModule(paths.runtimeDir)),
    allowPrivateNetwork: options.allowPrivateNetwork === true,
    figmaPolicy: options.figmaPolicy
      ? structuredClone(options.figmaPolicy)
      : structuredClone(DEFAULT_RESTRICTIVE_FIGMA_POLICY),
    loadWarnings,

    interviews: new Map(),
    directions: [],
    activeSpec: null,
    projects: [],
    activeCandidateSource: 'spec',
    specHistory,
    pendingMerges: new Map(),
    approvalReports: new Map(),
    humanApprovalTokens: new Map(),
    humanPublishTokens: new Map(),
    npmCommandRunner: options.npmCommandRunner,
    studioHandle: null,

    pushSpecRevision(
      spec: DesignSystemSpec,
      actor: string,
      summary: string,
      origin: SpecOrigin | null,
    ): SpecRevisionEntry {
      const cloned = structuredClone(spec);
      const entry: SpecRevisionEntry = {
        revision: state.specHistory.length + 1,
        timestamp: new Date().toISOString(),
        actor,
        summary,
        spec: cloned,
        origin,
        feedback: snapshotFeedback(state.projects, origin),
      };
      state.specHistory.push(entry);
      state.activeSpec = cloned;
      state.activeCandidateSource = 'spec';

      // Keep CommonSpecDiscoveryIndex updated so dss_ai_consume can find the latest system
      try {
        const envelope = createCommonSpecEnvelope(cloned);
        state.discoveryIndex.registerEnvelope(envelope);
      } catch {
        // Spec may be a partial draft without full fields; ignore registration error
      }
      return entry;
    },
  };

  // Lazily hydrate any existing durable governance state (read-only; never writes on init)
  syncGovernanceStateFromDisk(state);

  return state;
}

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  ChangeDetector,
  FailureStore,
  TripleGraphStore,
  type DesignSystemSpec,
  type KnowledgeCatalog,
  type SsotMergeResult,
} from '@dss/core-graph';
import {
  CustomBenchmarkRegistry,
  type CrossComparisonReport,
  type LicenseInspectionResult,
} from '@dss/benchmark-pipeline';
import {
  PreferenceStore,
  type DirectionCandidate,
  type InterviewSession,
} from '@dss/design-intelligence';
import {
  CommonSpecDiscoveryIndex,
  ExtensionRegistry,
  createCommonSpecEnvelope,
  registerLineStarterWebAdapter,
} from '@dss/integrations';
import {
  CohortMetricsTracker,
  DualScopeManager,
  SelfImprovementLoop,
  TelemetryStore,
  type ApprovalReport,
} from '@dss/self-improvement';
import {
  loadStudioModule,
  resolveRuntimePaths,
  type ResolvedRuntimePaths,
  type StudioModuleLoader,
  type StudioServerHandle,
} from './runtime-paths.js';

export interface SpecRevisionEntry {
  revision: number;
  timestamp: string;
  actor: string;
  summary: string;
  spec: DesignSystemSpec;
}

export interface StudioRuntimeState {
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
  loadWarnings: string[];

  // Live session caches
  interviews: Map<string, InterviewSession>;
  directions: DirectionCandidate[];
  activeSpec: DesignSystemSpec | null;
  specHistory: SpecRevisionEntry[];
  pendingMerges: Map<string, { mergeResult: SsotMergeResult; spec: DesignSystemSpec }>;
  approvalReports: Map<string, ApprovalReport>;
  studioHandle: StudioServerHandle | null;

  pushSpecRevision: (spec: DesignSystemSpec, actor: string, summary: string) => SpecRevisionEntry;
}

export interface CreateRuntimeStateOptions {
  workspaceRoot?: string;
  knowledgeDir?: string;
  stateDir?: string;
  cwd?: string;
  runtimeDir?: string;
  studioLoader?: StudioModuleLoader;
  allowPrivateNetwork?: boolean;
}

function readJsonIfExists<T>(
  filePath: string,
  loadWarnings: string[],
  label: string,
): T | null {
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
      const kStore = TripleGraphStore.loadFromFile(knowledgeGraphPath);
      const bundle = kStore.toBundle();
      if (store.listNodes({ scope: 'knowledge' }).length === 0 && bundle.knowledge.nodes.length > 0) {
        store.upsertNodes(bundle.knowledge.nodes);
        store.addEdges(bundle.knowledge.edges);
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
  });

  const loadWarnings: string[] = [];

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
    loadWarnings,

    interviews: new Map(),
    directions: [],
    activeSpec: null,
    specHistory,
    pendingMerges: new Map(),
    approvalReports: new Map(),
    studioHandle: null,

    pushSpecRevision(spec: DesignSystemSpec, actor: string, summary: string): SpecRevisionEntry {
      const cloned = structuredClone(spec);
      const entry: SpecRevisionEntry = {
        revision: state.specHistory.length + 1,
        timestamp: new Date().toISOString(),
        actor,
        summary,
        spec: cloned,
      };
      state.specHistory.push(entry);
      state.activeSpec = cloned;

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

  return state;
}

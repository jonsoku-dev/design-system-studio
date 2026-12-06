import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import {
  ChangeDetector,
  FailureStore,
  TripleGraphStore,
  type DesignSystemSpec,
  type GraphEdge,
  type GraphNode,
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
  type NpmPublishCommandRunner,
} from '@dss/design-intelligence';
import {
  CommonSpecDiscoveryIndex,
  DEFAULT_RESTRICTIVE_FIGMA_POLICY,
  ExtensionRegistry,
  createCommonSpecEnvelope,
  registerLineStarterWebAdapter,
  type FigmaPermissionPolicy,
} from '@dss/integrations';
import {
  CohortMetricsTracker,
  DualScopeManager,
  isNonHumanApproverId,
  normalizeActorId,
  SelfImprovementLoop,
  SeparationOfPowersError,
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

export interface HumanApprovalTokenRecord {
  token: string;
  reportId: string;
  issuedTo: string;
  expiresAt: number;
  used: boolean;
}

export interface HumanPublishTokenRecord {
  token: string;
  bundleDir: string;
  packageName?: string;
  issuedTo: string;
  expiresAt: number;
  used: boolean;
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
  figmaPolicy: FigmaPermissionPolicy;
  loadWarnings: string[];

  // Live session caches
  interviews: Map<string, InterviewSession>;
  directions: DirectionCandidate[];
  activeSpec: DesignSystemSpec | null;
  specHistory: SpecRevisionEntry[];
  pendingMerges: Map<string, { mergeResult: SsotMergeResult; spec: DesignSystemSpec }>;
  approvalReports: Map<string, ApprovalReport>;
  humanApprovalTokens: Map<string, HumanApprovalTokenRecord>;
  humanPublishTokens: Map<string, HumanPublishTokenRecord>;
  npmCommandRunner?: NpmPublishCommandRunner;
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
  figmaPolicy?: FigmaPermissionPolicy;
  npmCommandRunner?: NpmPublishCommandRunner;
}

const DEFAULT_HUMAN_APPROVAL_TOKEN_TTL_MS = 10 * 60_000;
const PUBLISH_AUTOMATION_ACTOR_REGEX =
  /^(?:antigravity|claude|codex|ai|bot|agent|system|assistant|automation|auto|orchestrator)(?:[-_.\s].*|$)/i;

function canonicalizeTokenPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const tail: string[] = [];
  let current = resolved;
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    tail.unshift(path.basename(current));
    current = parent;
  }
  const base = existsSync(current) ? realpathSync(current) : current;
  return tail.length > 0 ? path.join(base, ...tail) : base;
}

export function isNonHumanPublishActor(actor: string | undefined): boolean {
  const trimmed = (actor ?? '').trim();
  if (!trimmed) return true;
  return isNonHumanApproverId(trimmed) || PUBLISH_AUTOMATION_ACTOR_REGEX.test(trimmed);
}

/**
 * Out-of-band server/operator helper (intentionally NOT exposed as an MCP tool)
 * that mints a single-use human npm publish confirmation token bound to a canonical
 * bundleDir and human operator.
 */
export function issueHumanPublishToken(
  state: StudioRuntimeState,
  input: { bundleDir: string; packageName?: string; issuedTo: string; ttlMs?: number },
): string {
  const rawBundleDir = input.bundleDir?.trim();
  const issuedTo = input.issuedTo?.trim();
  if (!rawBundleDir) {
    throw new Error('issueHumanPublishToken requires a non-empty bundleDir.');
  }
  if (!issuedTo || isNonHumanPublishActor(issuedTo)) {
    const err = new Error(
      `Cannot issue human npm publish token to non-human/automation actor "${String(input.issuedTo ?? '')}".`,
    ) as Error & { code?: string };
    err.code = 'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED';
    throw err;
  }
  const ttlMs =
    typeof input.ttlMs === 'number' && Number.isFinite(input.ttlMs) && input.ttlMs > 0
      ? input.ttlMs
      : DEFAULT_HUMAN_APPROVAL_TOKEN_TTL_MS;
  const canonicalBundleDir = canonicalizeTokenPath(rawBundleDir);
  const token = `hpt_${randomBytes(24).toString('hex')}`;
  state.humanPublishTokens.set(token, {
    token,
    bundleDir: canonicalBundleDir,
    packageName: input.packageName?.trim() || undefined,
    issuedTo,
    expiresAt: Date.now() + ttlMs,
    used: false,
  });
  return token;
}

export function consumeHumanPublishToken(
  state: StudioRuntimeState,
  input: { token: string | undefined; bundleDir: string; approvedBy: string; packageName?: string },
): boolean {
  const token = input.token?.trim();
  if (!token) return false;
  const record = state.humanPublishTokens.get(token);
  if (!record) return false;
  if (record.used) return false;
  if (Date.now() > record.expiresAt) return false;
  const canonicalBundleDir = canonicalizeTokenPath(input.bundleDir);
  if (record.bundleDir !== canonicalBundleDir) return false;
  if (normalizeActorId(record.issuedTo) !== normalizeActorId(input.approvedBy)) {
    return false;
  }
  if (
    record.packageName &&
    input.packageName &&
    record.packageName !== input.packageName.trim()
  ) {
    return false;
  }
  record.used = true;
  return true;
}

/**
 * Out-of-band server/operator helper (intentionally NOT exposed as an MCP tool)
 * that mints a single-use human approval token bound to a specific reportId and human actor.
 */
export function issueHumanApprovalToken(
  state: StudioRuntimeState,
  input: { reportId: string; issuedTo: string; ttlMs?: number },
): string {
  const reportId = input.reportId?.trim();
  const issuedTo = input.issuedTo?.trim();
  if (!reportId) {
    throw new Error('issueHumanApprovalToken requires a non-empty reportId.');
  }
  if (!issuedTo || isNonHumanApproverId(issuedTo)) {
    throw new SeparationOfPowersError(
      'HUMAN_APPROVAL_REQUIRED',
      `Cannot issue human approval token to non-human/automation actor "${String(input.issuedTo ?? '')}".`,
      { proposerId: '', implementerId: '', evaluatorId: '', approverId: issuedTo ?? '' },
    );
  }
  const ttlMs =
    typeof input.ttlMs === 'number' && Number.isFinite(input.ttlMs) && input.ttlMs > 0
      ? input.ttlMs
      : DEFAULT_HUMAN_APPROVAL_TOKEN_TTL_MS;
  const token = `hat_${randomBytes(24).toString('hex')}`;
  state.humanApprovalTokens.set(token, {
    token,
    reportId,
    issuedTo,
    expiresAt: Date.now() + ttlMs,
    used: false,
  });
  return token;
}

export function consumeHumanApprovalToken(
  state: StudioRuntimeState,
  input: { token: string | undefined; reportId: string; decidedBy: string },
): boolean {
  const token = input.token?.trim();
  if (!token) return false;
  const record = state.humanApprovalTokens.get(token);
  if (!record) return false;
  if (record.used) return false;
  if (Date.now() > record.expiresAt) return false;
  if (record.reportId !== input.reportId) return false;
  if (normalizeActorId(record.issuedTo) !== normalizeActorId(input.decidedBy)) {
    return false;
  }
  record.used = true;
  return true;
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
        if (store.listNodes({ scope: 'knowledge' }).length === 0 && bundle.knowledge.nodes.length > 0) {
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
    figmaPolicy: options.figmaPolicy
      ? structuredClone(options.figmaPolicy)
      : structuredClone(DEFAULT_RESTRICTIVE_FIGMA_POLICY),
    loadWarnings,

    interviews: new Map(),
    directions: [],
    activeSpec: null,
    specHistory,
    pendingMerges: new Map(),
    approvalReports: new Map(),
    humanApprovalTokens: new Map(),
    humanPublishTokens: new Map(),
    npmCommandRunner: options.npmCommandRunner,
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

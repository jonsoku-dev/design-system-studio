import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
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
  computeReportContentHash,
  DualScopeManager,
  isDecidedApprovalReport,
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
  tokenHash: string;
  reportId: string;
  contentHash: string;
  issuedTo: string;
  issuedAt: number;
  expiresAt: number;
  usedAt: number | null;
}

export interface HumanPublishTokenRecord {
  tokenHash: string;
  bundleDir: string;
  packageName?: string;
  version?: string;
  access?: 'public' | 'restricted';
  registry?: string;
  visibility?: 'public' | 'personal' | 'private';
  allowPublicPrivateOverride?: boolean;
  issuedTo: string;
  expiresAt: number;
  used: boolean;
}

export interface PersistedGovernanceState {
  schemaVersion: '1.0.0';
  updatedAt: string;
  approvalReports: Record<string, ApprovalReport>;
  humanApprovalTokens: Record<string, HumanApprovalTokenRecord>;
  humanPublishTokens: Record<string, HumanPublishTokenRecord>;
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
  env?: NodeJS.ProcessEnv;
  studioLoader?: StudioModuleLoader;
  allowPrivateNetwork?: boolean;
  figmaPolicy?: FigmaPermissionPolicy;
  npmCommandRunner?: NpmPublishCommandRunner;
}

const MIN_HUMAN_TOKEN_TTL_MS = 1_000;
const MAX_HUMAN_TOKEN_TTL_MS = 3_600_000;
const DEFAULT_HUMAN_APPROVAL_TOKEN_TTL_MS = 10 * 60_000;
export const GOVERNANCE_STATE_FILENAME = 'governance-state.json';

function clampHumanTokenTtlMs(ttlMs: number | undefined): number {
  if (typeof ttlMs !== 'number' || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    return DEFAULT_HUMAN_APPROVAL_TOKEN_TTL_MS;
  }
  return Math.min(MAX_HUMAN_TOKEN_TTL_MS, Math.max(MIN_HUMAN_TOKEN_TTL_MS, Math.trunc(ttlMs)));
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function normalizePersistedPublishTokenRecord(
  key: string,
  raw: Record<string, unknown>,
): HumanPublishTokenRecord | null {
  const bundleDir = typeof raw['bundleDir'] === 'string' ? raw['bundleDir'] : '';
  const issuedTo = typeof raw['issuedTo'] === 'string' ? raw['issuedTo'] : '';
  const expiresAt = typeof raw['expiresAt'] === 'number' ? raw['expiresAt'] : 0;
  if (!bundleDir || !issuedTo || !expiresAt) return null;

  const rawToken = typeof raw['token'] === 'string' ? raw['token'] : '';
  const tokenHash =
    typeof raw['tokenHash'] === 'string' && raw['tokenHash']
      ? raw['tokenHash']
      : rawToken
        ? sha256Hex(rawToken)
        : key;

  return {
    tokenHash,
    bundleDir,
    packageName: typeof raw['packageName'] === 'string' ? raw['packageName'] : undefined,
    version: typeof raw['version'] === 'string' ? raw['version'] : undefined,
    access:
      raw['access'] === 'public' || raw['access'] === 'restricted' ? raw['access'] : undefined,
    registry: typeof raw['registry'] === 'string' ? raw['registry'] : undefined,
    visibility:
      raw['visibility'] === 'public' ||
      raw['visibility'] === 'personal' ||
      raw['visibility'] === 'private'
        ? raw['visibility']
        : undefined,
    allowPublicPrivateOverride: raw['allowPublicPrivateOverride'] === true,
    issuedTo,
    expiresAt,
    used: raw['used'] === true,
  };
}

function normalizePersistedApprovalTokenRecord(
  key: string,
  raw: Record<string, unknown>,
): HumanApprovalTokenRecord | null {
  const reportId = typeof raw['reportId'] === 'string' ? raw['reportId'] : '';
  const issuedTo = typeof raw['issuedTo'] === 'string' ? raw['issuedTo'] : '';
  const expiresAt = typeof raw['expiresAt'] === 'number' ? raw['expiresAt'] : 0;
  if (!reportId || !issuedTo || !expiresAt) return null;

  const rawToken = typeof raw['token'] === 'string' ? raw['token'] : '';
  const tokenHash =
    typeof raw['tokenHash'] === 'string' && raw['tokenHash']
      ? raw['tokenHash']
      : rawToken
        ? sha256Hex(rawToken)
        : key;
  const contentHash = typeof raw['contentHash'] === 'string' ? raw['contentHash'] : '';
  const issuedAt = typeof raw['issuedAt'] === 'number' ? raw['issuedAt'] : 0;
  const usedAt =
    typeof raw['usedAt'] === 'number'
      ? raw['usedAt']
      : raw['used'] === true
        ? Date.now()
        : null;

  return {
    tokenHash,
    reportId,
    contentHash,
    issuedTo,
    issuedAt,
    expiresAt,
    usedAt,
  };
}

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

function readBundlePackageMeta(bundleDir: string): { name?: string; version?: string } {
  const pkgPath = path.join(bundleDir, 'package.json');
  if (!existsSync(pkgPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      name?: unknown;
      version?: unknown;
    };
    return {
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : undefined,
      version:
        typeof parsed.version === 'string' && parsed.version.trim()
          ? parsed.version.trim()
          : undefined,
    };
  } catch {
    return {};
  }
}

export function getGovernanceStatePath(state: Pick<StudioRuntimeState, 'paths'>): string {
  return path.join(state.paths.stateDir, GOVERNANCE_STATE_FILENAME);
}

/**
 * Lazily read shared governance state (approvalReports + human tokens) from disk if present.
 * Never writes to disk so read-only calls create zero files.
 */
export function syncGovernanceStateFromDisk(state: StudioRuntimeState): void {
  const filePath = getGovernanceStatePath(state);
  if (!existsSync(filePath)) return;
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<PersistedGovernanceState>;
    if (raw.approvalReports && typeof raw.approvalReports === 'object') {
      for (const [id, report] of Object.entries(raw.approvalReports)) {
        if (!report || typeof report !== 'object' || typeof report.id !== 'string') continue;
        const current = state.approvalReports.get(id);
        if (!current) {
          state.approvalReports.set(id, report);
          continue;
        }
        // H1: Never let an undecided report on disk overwrite a decided report in memory.
        const currentDecided = isDecidedApprovalReport(current);
        const incomingDecided = isDecidedApprovalReport(report);
        if (currentDecided && !incomingDecided) {
          continue;
        }
        if (
          (!currentDecided && incomingDecided) ||
          (typeof report.updatedAt === 'string' &&
            typeof current.updatedAt === 'string' &&
            report.updatedAt > current.updatedAt)
        ) {
          state.approvalReports.set(id, report);
        }
      }
    }
    if (raw.humanApprovalTokens && typeof raw.humanApprovalTokens === 'object') {
      for (const [tokKey, rec] of Object.entries(raw.humanApprovalTokens)) {
        if (!rec || typeof rec !== 'object') continue;
        const normalized = normalizePersistedApprovalTokenRecord(
          tokKey,
          rec as unknown as Record<string, unknown>,
        );
        if (!normalized) continue;
        const current = state.humanApprovalTokens.get(normalized.tokenHash);
        if (!current) {
          state.humanApprovalTokens.set(normalized.tokenHash, normalized);
        } else if (normalized.usedAt !== null && current.usedAt === null) {
          current.usedAt = normalized.usedAt;
        }
      }
    }
    if (raw.humanPublishTokens && typeof raw.humanPublishTokens === 'object') {
      for (const [tokKey, rec] of Object.entries(raw.humanPublishTokens)) {
        if (!rec || typeof rec !== 'object') continue;
        const normalized = normalizePersistedPublishTokenRecord(
          tokKey,
          rec as unknown as Record<string, unknown>,
        );
        if (!normalized) continue;
        const current = state.humanPublishTokens.get(normalized.tokenHash);
        if (!current) {
          state.humanPublishTokens.set(normalized.tokenHash, normalized);
        } else if (normalized.used && !current.used) {
          current.used = true;
        }
      }
    }
  } catch {
    // Ignore corrupted governance-state.json on best-effort sync
  }
}

/**
 * Lazily persist shared governance state (mode 0o600) ONLY when reports or human tokens
 * are created or modified. Syncs from disk first so cross-process Studio/CLI/MCP state merges cleanly.
 */
export function persistGovernanceState(state: StudioRuntimeState): void {
  syncGovernanceStateFromDisk(state);
  const filePath = getGovernanceStatePath(state);
  mkdirSync(path.dirname(filePath), { recursive: true });
  const payload: PersistedGovernanceState = {
    schemaVersion: '1.0.0',
    updatedAt: new Date().toISOString(),
    approvalReports: Object.fromEntries(state.approvalReports.entries()),
    humanApprovalTokens: Object.fromEntries(state.humanApprovalTokens.entries()),
    humanPublishTokens: Object.fromEntries(state.humanPublishTokens.entries()),
  };
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(tmpPath, 0o600);
  } catch {
    // Best-effort on filesystems without POSIX chmod
  }
  renameSync(tmpPath, filePath);
  try {
    chmodSync(filePath, 0o600);
  } catch {
    // Best-effort on filesystems without POSIX chmod
  }
}

export function saveApprovalReport(state: StudioRuntimeState, report: ApprovalReport): void {
  state.approvalReports.set(report.id, report);
  persistGovernanceState(state);
}

const PLACEHOLDER_PUBLISH_ACTORS: ReadonlySet<string> = new Set([
  'studio-operator',
  'operator',
  'default-operator',
  'unknown',
  'anonymous',
]);

export function isNonHumanPublishActor(actor: string | undefined): boolean {
  const trimmed = (actor ?? '').trim();
  if (!trimmed) return true;
  if (PLACEHOLDER_PUBLISH_ACTORS.has(normalizeActorId(trimmed))) return true;
  return isNonHumanApproverId(trimmed);
}

/**
 * Out-of-band server/operator helper (intentionally NOT exposed as an MCP tool)
 * that mints a single-use human npm publish confirmation token bound to canonical
 * bundleDir, package/version/access/registry/visibility/override parameters, and human operator.
 */
export function issueHumanPublishToken(
  state: StudioRuntimeState,
  input: {
    bundleDir: string;
    packageName?: string;
    version?: string;
    access?: 'public' | 'restricted';
    registry?: string;
    visibility?: 'public' | 'personal' | 'private';
    allowPublicPrivateOverride?: boolean;
    issuedTo: string;
    ttlMs?: number;
  },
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
  const ttlMs = clampHumanTokenTtlMs(input.ttlMs);
  const canonicalBundleDir = canonicalizeTokenPath(rawBundleDir);
  const manifestMeta = readBundlePackageMeta(canonicalBundleDir);
  const token = `hpt_${randomBytes(24).toString('hex')}`;
  const tokenHash = sha256Hex(token);
  state.humanPublishTokens.set(tokenHash, {
    tokenHash,
    bundleDir: canonicalBundleDir,
    packageName: input.packageName?.trim() || manifestMeta.name || undefined,
    version: input.version?.trim() || manifestMeta.version || undefined,
    access: input.access,
    registry: input.registry?.trim() || undefined,
    visibility: input.visibility,
    allowPublicPrivateOverride: input.allowPublicPrivateOverride === true,
    issuedTo,
    expiresAt: Date.now() + ttlMs,
    used: false,
  });
  persistGovernanceState(state);
  return token;
}

export function consumeHumanPublishToken(
  state: StudioRuntimeState,
  input: {
    token: string | undefined;
    bundleDir: string;
    approvedBy: string;
    packageName?: string;
    version?: string;
    access?: 'public' | 'restricted';
    registry?: string;
    visibility?: 'public' | 'personal' | 'private';
    allowPublicPrivateOverride?: boolean;
  },
): boolean {
  const token = input.token?.trim();
  if (!token) return false;
  syncGovernanceStateFromDisk(state);
  const record = state.humanPublishTokens.get(sha256Hex(token));
  if (!record) return false;
  if (record.used) return false;
  if (Date.now() > record.expiresAt) return false;
  const canonicalBundleDir = canonicalizeTokenPath(input.bundleDir);
  if (record.bundleDir !== canonicalBundleDir) return false;
  if (normalizeActorId(record.issuedTo) !== normalizeActorId(input.approvedBy)) {
    return false;
  }
  const manifestMeta = readBundlePackageMeta(canonicalBundleDir);
  const effectivePackageName = input.packageName?.trim() || manifestMeta.name || undefined;
  if (record.packageName && effectivePackageName && record.packageName !== effectivePackageName) {
    return false;
  }
  const effectiveVersion = input.version?.trim() || manifestMeta.version || undefined;
  if (record.version && effectiveVersion && record.version !== effectiveVersion) {
    return false;
  }
  if ((record.access ?? '') !== (input.access ?? '')) {
    return false;
  }
  if ((record.registry ?? '') !== (input.registry?.trim() ?? '')) {
    return false;
  }
  if ((record.visibility ?? '') !== (input.visibility ?? '')) {
    return false;
  }
  if (Boolean(record.allowPublicPrivateOverride) !== Boolean(input.allowPublicPrivateOverride)) {
    return false;
  }
  record.used = true;
  persistGovernanceState(state);
  return true;
}

/**
 * Out-of-band server/operator helper (intentionally NOT exposed as an MCP tool)
 * that mints a single-use human approval token bound to reportId, contentHash, and human actor (H1).
 */
export function issueHumanApprovalToken(
  state: StudioRuntimeState,
  input: { reportId: string; issuedTo: string; contentHash?: string; ttlMs?: number },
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
  syncGovernanceStateFromDisk(state);
  const existingReport = state.approvalReports.get(reportId);
  const computedReportHash = existingReport
    ? computeReportContentHash(existingReport)
    : undefined;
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
  const ttlMs = clampHumanTokenTtlMs(input.ttlMs);
  const now = Date.now();
  const token = `hat_${randomBytes(24).toString('hex')}`;
  const tokenHash = sha256Hex(token);
  state.humanApprovalTokens.set(tokenHash, {
    tokenHash,
    reportId,
    contentHash,
    issuedTo,
    issuedAt: now,
    expiresAt: now + ttlMs,
    usedAt: null,
  });
  persistGovernanceState(state);
  return token;
}

export function validateHumanApprovalToken(
  state: StudioRuntimeState,
  input: { token: string | undefined; reportId: string; contentHash: string; decidedBy: string },
): HumanApprovalTokenRecord | null {
  const token = input.token?.trim();
  if (!token) return null;
  const expectedContentHash = input.contentHash?.trim();
  if (!expectedContentHash) return null;
  syncGovernanceStateFromDisk(state);
  const tokenHash = sha256Hex(token);
  const record = state.humanApprovalTokens.get(tokenHash);
  if (!record) return null;
  if (record.usedAt !== null) return null;
  if (Date.now() > record.expiresAt) return null;
  if (record.reportId !== input.reportId) return null;
  if (!record.contentHash || record.contentHash !== expectedContentHash) return null;
  if (normalizeActorId(record.issuedTo) !== normalizeActorId(input.decidedBy)) {
    return null;
  }
  return record;
}

export function consumeHumanApprovalToken(
  state: StudioRuntimeState,
  input: { token: string | undefined; reportId: string; contentHash?: string; decidedBy: string },
): boolean {
  syncGovernanceStateFromDisk(state);
  const existingReport = state.approvalReports.get(input.reportId);
  const expectedContentHash =
    input.contentHash?.trim() ||
    (existingReport ? computeReportContentHash(existingReport) : '');
  const record = validateHumanApprovalToken(state, {
    token: input.token,
    reportId: input.reportId,
    contentHash: expectedContentHash,
    decidedBy: input.decidedBy,
  });
  if (!record) return false;
  record.usedAt = Date.now();
  persistGovernanceState(state);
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

  // Lazily hydrate any existing durable governance state (read-only; never writes on init)
  syncGovernanceStateFromDisk(state);

  return state;
}

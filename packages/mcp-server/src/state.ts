import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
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
  type DecisionRationale,
  type DesignSystemSpec,
  type GraphEdge,
  type GraphNode,
  type KnowledgeCatalog,
  type SsotMergeResult,
  type TokenEntry,
} from '@dss/core-graph';
import {
  CustomBenchmarkRegistry,
  type CrossComparisonReport,
  type LicenseInspectionResult,
} from '@dss/benchmark-pipeline';
import {
  planNpmPublish,
  PreferenceStore,
  ReferencePathTraversalError,
  slugify,
  type DirectionCandidate,
  type InterviewSession,
  type NpmPublishCommandRunner,
  type ProjectBrief,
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
  packageName: string;
  version: string;
  access: 'public' | 'restricted';
  registry: string;
  visibility?: 'public' | 'personal' | 'private';
  allowPublicPrivateOverride?: boolean;
  bundleDigest: string;
  issuedTo: string;
  issuedAt: number;
  expiresAt: number;
  usedAt: number | null;
  used: boolean;
}

export interface PersistedGovernanceState {
  schemaVersion: '1.0.0';
  updatedAt: string;
  approvalReports: Record<string, ApprovalReport>;
  humanApprovalTokens: Record<string, HumanApprovalTokenRecord>;
  humanPublishTokens: Record<string, HumanPublishTokenRecord>;
}

export interface PendingFeedback {
  /** ID of the spec that includes this feedback. Further feedback on that spec adds to it. */
  targetId: string;
  /** The direction whose values the feedback changed. It does not apply to other directions. */
  directionId: string | null;
  tokens: Map<string, TokenEntry>;
  decisions: DecisionRationale[];
}

/** Everything the session knows about one project. */
export interface SessionProject {
  brief: ProjectBrief;
  directions: DirectionCandidate[];
  /** The direction last generated from. */
  directionId: string | null;
  feedback: PendingFeedback | null;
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
  /** Most recently used first. */
  projects: SessionProject[];
  /** The project that owns `directions`. */
  directionsProject: SessionProject | null;
  activeCandidateSource: 'direction' | 'spec';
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

function normalizePublishRegistry(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/\/+$/, '');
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
  const usedAt =
    typeof raw['usedAt'] === 'number'
      ? raw['usedAt']
      : raw['used'] === true
        ? Date.now()
        : null;

  return {
    tokenHash,
    bundleDir,
    packageName: typeof raw['packageName'] === 'string' ? raw['packageName'] : '',
    version: typeof raw['version'] === 'string' ? raw['version'] : '',
    access:
      raw['access'] === 'public' || raw['access'] === 'restricted' ? raw['access'] : 'restricted',
    registry: typeof raw['registry'] === 'string' ? normalizePublishRegistry(raw['registry']) : '',
    visibility:
      raw['visibility'] === 'public' ||
      raw['visibility'] === 'personal' ||
      raw['visibility'] === 'private'
        ? raw['visibility']
        : undefined,
    allowPublicPrivateOverride: raw['allowPublicPrivateOverride'] === true,
    bundleDigest: typeof raw['bundleDigest'] === 'string' ? raw['bundleDigest'] : '',
    issuedTo,
    issuedAt: typeof raw['issuedAt'] === 'number' ? raw['issuedAt'] : 0,
    expiresAt,
    usedAt,
    used: raw['used'] === true || usedAt !== null,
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

const PROTECTED_TOKEN_SYMLINK_TARGET_PATTERN =
  /(^|\/)(?:\.git|\.dss|\.dss-studio|\.env(?:rc|[._-][^/]*)?|\.npmrc)(\/|$)/i;

function isWithinOrEqualTokenPath(candidate: string, root: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function canonicalizeTokenPath(
  targetPath: string,
  options: {
    allowedCanonicalRoots?: readonly string[];
    baseRoot?: string;
    rejectProtectedSymlinkTargets?: boolean;
  } = {},
): string {
  const abs = path.resolve(targetPath);
  const parsedRoot = path.parse(abs).root;
  const segments = abs.slice(parsedRoot.length).split(path.sep).filter(Boolean);
  const baseRoot = options.baseRoot ?? parsedRoot;
  const checkProtected = options.rejectProtectedSymlinkTargets !== false;

  let current = parsedRoot;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const probe = path.join(current, seg);
    let stat: ReturnType<typeof lstatSync>;
    try {
      stat = lstatSync(probe);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT') {
        return path.join(current, ...segments.slice(i));
      }
      const traversalErr = new ReferencePathTraversalError(targetPath, baseRoot);
      traversalErr.message = `Path rejected ("${targetPath}"): unable to inspect segment "${seg}" (${code ?? 'stat error'}).`;
      throw traversalErr;
    }

    if (stat.isSymbolicLink()) {
      let resolvedLink: string;
      try {
        resolvedLink = realpathSync(probe);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        const traversalErr = new ReferencePathTraversalError(targetPath, baseRoot);
        traversalErr.message = `Symlink rejected ("${targetPath}"): dangling or broken symlink at segment "${seg}" (${code ?? 'realpath failed'}).`;
        throw traversalErr;
      }

      const posixResolved = resolvedLink.replace(/\\/g, '/');
      if (checkProtected && PROTECTED_TOKEN_SYMLINK_TARGET_PATTERN.test(posixResolved)) {
        const traversalErr = new ReferencePathTraversalError(targetPath, baseRoot);
        traversalErr.message = `Symlink rejected ("${targetPath}"): symlink at segment "${seg}" resolves to protected path "${resolvedLink}".`;
        throw traversalErr;
      }

      if (options.allowedCanonicalRoots && options.allowedCanonicalRoots.length > 0) {
        const isAncestorOfAllowed = options.allowedCanonicalRoots.some((root) =>
          isWithinOrEqualTokenPath(root, resolvedLink),
        );
        const isInsideAllowed = options.allowedCanonicalRoots.some((root) =>
          isWithinOrEqualTokenPath(resolvedLink, root),
        );
        if (!isAncestorOfAllowed && !isInsideAllowed) {
          const traversalErr = new ReferencePathTraversalError(targetPath, baseRoot);
          traversalErr.message = `Symlink rejected ("${targetPath}"): symlink at segment "${seg}" escapes allowed roots.`;
          throw traversalErr;
        }
      }

      current = resolvedLink;
    } else {
      current = probe;
    }
  }

  return current;
}

function collectBundleDiskEntries(canonicalBundleDir: string): {
  entries: Map<string, string>;
  npmrcPaths: string[];
  symlinkPaths: string[];
} {
  const entries = new Map<string, string>();
  const npmrcPaths: string[] = [];
  const symlinkPaths: string[] = [];

  if (!existsSync(canonicalBundleDir)) {
    return { entries, npmrcPaths, symlinkPaths };
  }

  const walk = (dir: string): void => {
    let dirEntries;
    try {
      dirEntries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    dirEntries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of dirEntries) {
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(canonicalBundleDir, fullPath).replace(/\\/g, '/');
      if (entry.name.toLowerCase() === '.npmrc') {
        npmrcPaths.push(rel);
      }
      if (entry.isSymbolicLink()) {
        entries.set(rel, 'non-file:symlink');
        symlinkPaths.push(rel);
        continue;
      }
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') {
          continue;
        }
        walk(fullPath);
        continue;
      }
      if (entry.isFile()) {
        try {
          const bytes = readFileSync(fullPath);
          entries.set(rel, createHash('sha256').update(bytes).digest('hex'));
        } catch {
          entries.set(rel, 'unreadable');
        }
        continue;
      }
      entries.set(rel, 'non-file:other');
    }
  };

  walk(canonicalBundleDir);
  npmrcPaths.sort((a, b) => a.localeCompare(b));
  symlinkPaths.sort((a, b) => a.localeCompare(b));
  return { entries, npmrcPaths, symlinkPaths };
}

const NODE_MODULES_SEGMENT_REGEX = /(^|\/)node_modules(\/|$)/i;

function hashConfinedTarballEntry(canonicalBundleDir: string, relPath: string): string {
  const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalizedRel || path.isAbsolute(normalizedRel) || /^[A-Za-z]:[\\/]/.test(normalizedRel)) {
    return 'non-file:invalid-path';
  }
  const segments = normalizedRel.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  if (segments.length === 0 || segments.some((seg) => seg === '..')) {
    return 'non-file:invalid-path';
  }

  let resolvedRoot: string;
  try {
    resolvedRoot = realpathSync(canonicalBundleDir);
  } catch {
    return 'missing';
  }

  let current = resolvedRoot;
  for (let i = 0; i < segments.length; i += 1) {
    const next = path.join(current, segments[i]!);
    let st;
    try {
      st = lstatSync(next);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return 'missing';
      }
      return 'unreadable';
    }
    if (st.isSymbolicLink()) {
      return 'non-file:symlink';
    }
    const isLast = i === segments.length - 1;
    if (!isLast) {
      if (!st.isDirectory()) {
        return 'non-file:other';
      }
    } else {
      if (st.isDirectory()) {
        return 'non-file:directory';
      }
      if (!st.isFile()) {
        return 'non-file:other';
      }
      try {
        const realTarget = realpathSync(next);
        if (!isWithinOrEqualTokenPath(realTarget, resolvedRoot)) {
          return 'non-file:escaped';
        }
        const bytes = readFileSync(realTarget);
        return createHash('sha256').update(bytes).digest('hex');
      } catch {
        return 'unreadable';
      }
    }
    current = next;
  }
  return 'missing';
}

interface DiskPublishBinding {
  packageName: string;
  version: string;
  access: 'public' | 'restricted';
  registry: string;
  diskPackageName?: string;
  diskVersion?: string;
  diskRegistry?: string;
  npmrcPaths: string[];
  symlinkPaths: string[];
  hasBundleDependencies: boolean;
  hasBundledDependencies: boolean;
  nodeModulesTarballPaths: string[];
  bundledDependencyBlockers: string[];
  readyToPublish: boolean;
  bundleDigest: string;
}

/**
 * Pure-Node cryptographic binding of an on-disk npm publish bundle:
 * reads package.json + computes SHA-256 over package.json, ALL non-node_modules files/dotfiles,
 * and EVERY tarball file (including any node_modules/ entries via segment-by-segment lstatSync),
 * alongside bundleDependencies/bundledDependencies presence, .npmrc paths, and effective/disk registry (M13 H2 / M14 H2 / R10 M1).
 */
export function computeOnDiskPublishBinding(
  canonicalBundleDir: string,
  options: {
    packageName?: string;
    access?: 'public' | 'restricted';
    registry?: string;
    visibility?: 'public' | 'personal' | 'private';
    allowPublicPrivateOverride?: boolean;
  } = {},
): DiskPublishBinding {
  const pkgPath = path.join(canonicalBundleDir, 'package.json');
  let pkgJsonSha256 = 'missing';
  let diskPackageName: string | undefined;
  let diskVersion: string | undefined;
  let diskRegistry: string | undefined;
  let hasBundleDependencies = false;
  let hasBundledDependencies = false;

  if (existsSync(pkgPath)) {
    try {
      const rawBytes = readFileSync(pkgPath);
      pkgJsonSha256 = createHash('sha256').update(rawBytes).digest('hex');
      const parsed = JSON.parse(rawBytes.toString('utf8')) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        hasBundleDependencies = Object.prototype.hasOwnProperty.call(parsed, 'bundleDependencies');
        hasBundledDependencies = Object.prototype.hasOwnProperty.call(parsed, 'bundledDependencies');
      }
      const publishConfig =
        parsed['publishConfig'] && typeof parsed['publishConfig'] === 'object' && !Array.isArray(parsed['publishConfig'])
          ? (parsed['publishConfig'] as Record<string, unknown>)
          : null;
      if (typeof parsed['name'] === 'string' && parsed['name'].trim()) {
        diskPackageName = parsed['name'].trim();
      }
      if (typeof parsed['version'] === 'string' && parsed['version'].trim()) {
        diskVersion = parsed['version'].trim();
      }
      if (
        publishConfig &&
        typeof publishConfig['registry'] === 'string' &&
        publishConfig['registry'].trim()
      ) {
        diskRegistry = normalizePublishRegistry(publishConfig['registry']);
      }
    } catch {
      // Malformed package.json still hashed from raw bytes if readable
    }
  }

  const plan = planNpmPublish(canonicalBundleDir, {
    packageName: options.packageName,
    access: options.access,
    registry: options.registry,
    visibility: options.visibility,
    allowPublicPrivateOverride: options.allowPublicPrivateOverride,
  });

  const packageName = diskPackageName ?? plan.packageName;
  const version = diskVersion ?? plan.version;
  const access = plan.access;
  const registry = normalizePublishRegistry(plan.registry);

  const { entries: allDiskEntries, npmrcPaths, symlinkPaths } = collectBundleDiskEntries(canonicalBundleDir);
  const nodeModulesTarballPaths: string[] = [];
  for (const rel of plan.tarballFiles) {
    const normalizedRel = rel.replace(/\\/g, '/').replace(/^\.\//, '');
    if (NODE_MODULES_SEGMENT_REGEX.test(normalizedRel)) {
      nodeModulesTarballPaths.push(normalizedRel);
    }
    if (path.posix.basename(normalizedRel).toLowerCase() === '.npmrc' && !npmrcPaths.includes(normalizedRel)) {
      npmrcPaths.push(normalizedRel);
    }
    if (!allDiskEntries.has(normalizedRel)) {
      const entryHash = hashConfinedTarballEntry(canonicalBundleDir, normalizedRel);
      allDiskEntries.set(normalizedRel, entryHash);
      if (entryHash === 'non-file:symlink' && !symlinkPaths.includes(normalizedRel)) {
        symlinkPaths.push(normalizedRel);
      }
    } else if (
      allDiskEntries.get(normalizedRel) === 'non-file:symlink' &&
      !symlinkPaths.includes(normalizedRel)
    ) {
      symlinkPaths.push(normalizedRel);
    }
  }
  npmrcPaths.sort((a, b) => a.localeCompare(b));
  symlinkPaths.sort((a, b) => a.localeCompare(b));
  nodeModulesTarballPaths.sort((a, b) => a.localeCompare(b));

  const bundledDependencyBlockers: string[] = [];
  if (hasBundleDependencies) {
    bundledDependencyBlockers.push('package.json defines forbidden "bundleDependencies"');
  }
  if (hasBundledDependencies) {
    bundledDependencyBlockers.push('package.json defines forbidden "bundledDependencies"');
  }
  if (nodeModulesTarballPaths.length > 0) {
    bundledDependencyBlockers.push(
      `tarball includes forbidden node_modules path(s): ${nodeModulesTarballPaths.join(', ')}`,
    );
  }

  const fileHashes: Array<[string, string]> = [...allDiskEntries.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );

  const bundleDigest = createHash('sha256')
    .update(
      JSON.stringify({
        packageName,
        version,
        access,
        registry,
        diskRegistry: diskRegistry ?? '',
        packageJsonSha256: pkgJsonSha256,
        hasBundleDependencies,
        hasBundledDependencies,
        nodeModulesTarballPaths,
        npmrcPaths,
        symlinkPaths,
        files: fileHashes,
      }),
      'utf8',
    )
    .digest('hex');

  return {
    packageName,
    version,
    access,
    registry,
    diskPackageName,
    diskVersion,
    diskRegistry,
    npmrcPaths,
    symlinkPaths,
    hasBundleDependencies,
    hasBundledDependencies,
    nodeModulesTarballPaths,
    bundledDependencyBlockers,
    readyToPublish: plan.readyToPublish,
    bundleDigest,
  };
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
        } else if ((normalized.used || normalized.usedAt !== null) && !current.used) {
          current.used = true;
          current.usedAt = normalized.usedAt ?? Date.now();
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

/** Finds the project a generated spec, or a spec synthesized from a direction, belongs to. */
export function findProjectOfSpec(state: StudioRuntimeState, spec: DesignSystemSpec): SessionProject | undefined {
  if (state.directions.some((direction) => direction.id === spec.id)) {
    return state.directionsProject ?? undefined;
  }
  return state.projects.find(
    ({ brief }) =>
      brief.projectId === spec.metadata?.['projectId'] &&
      brief.domain === spec.metadata?.['domain'] &&
      brief.locale === spec.metadata?.['locale'] &&
      (spec.metadata?.['autoNamed'] === true || (brief.name !== undefined && slugify(brief.name) === spec.id)),
  );
}

/** Makes a project the current one, and its directions the current directions if it has any. */
export function activateProject(state: StudioRuntimeState, project: SessionProject): void {
  state.projects = [project, ...state.projects.filter((other) => other !== project)];
  if (project.directions.length > 0) {
    state.directions = project.directions;
    state.directionsProject = project;
  }
}

export function saveApprovalReport(state: StudioRuntimeState, report: ApprovalReport): void {
  state.approvalReports.set(report.id, report);
  persistGovernanceState(state);
}

const PLACEHOLDER_PUBLISH_ACTORS: ReadonlySet<string> = new Set([
  'studio-operator',
  'cli-operator',
  'operator',
  'default-operator',
  'unknown',
  'anonymous',
]);

export function isDisallowedHumanApprovalActor(actor: string | undefined): boolean {
  const trimmed = (actor ?? '').trim();
  if (!trimmed) return true;
  if (PLACEHOLDER_PUBLISH_ACTORS.has(normalizeActorId(trimmed))) return true;
  return isNonHumanApproverId(trimmed);
}

export function isNonHumanPublishActor(actor: string | undefined): boolean {
  return isDisallowedHumanApprovalActor(actor);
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
  const now = Date.now();
  const allowedRoots = [
    canonicalizeTokenPath(state.paths.workspaceRoot, { rejectProtectedSymlinkTargets: false }),
    canonicalizeTokenPath(state.paths.stateDir, { rejectProtectedSymlinkTargets: false }),
  ];
  const canonicalBundleDir = canonicalizeTokenPath(rawBundleDir, {
    allowedCanonicalRoots: allowedRoots,
    baseRoot: state.paths.workspaceRoot,
    rejectProtectedSymlinkTargets: true,
  });
  const binding = computeOnDiskPublishBinding(canonicalBundleDir, {
    packageName: input.packageName,
    access: input.access,
    registry: input.registry,
    visibility: input.visibility,
    allowPublicPrivateOverride: input.allowPublicPrivateOverride,
  });

  const failMismatch = (reason: string): never => {
    const err = new Error(reason) as Error & { code?: string };
    err.code = 'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED';
    throw err;
  };
  if (binding.npmrcPaths.length > 0) {
    failMismatch(
      `Cannot issue publish token: forbidden .npmrc file(s) detected inside bundleDir (${binding.npmrcPaths.join(', ')}). Remove all .npmrc files before issuing a publish token.`,
    );
  }
  if (binding.symlinkPaths.length > 0) {
    failMismatch(
      `Cannot issue publish token: symbolic link(s) detected inside bundleDir (${binding.symlinkPaths.join(', ')}). Remove all symbolic links before issuing a publish token.`,
    );
  }
  if (!binding.readyToPublish && binding.bundledDependencyBlockers.length > 0) {
    failMismatch(
      `Cannot issue publish token: ${binding.bundledDependencyBlockers.join('; ')}. Remove bundleDependencies/bundledDependencies and node_modules/ inclusions before issuing a publish token.`,
    );
  }
  if (input.packageName?.trim() && binding.diskPackageName && input.packageName.trim() !== binding.diskPackageName) {
    failMismatch(
      `Cannot issue publish token: requested packageName "${input.packageName.trim()}" does not match on-disk package.json name "${binding.diskPackageName}".`,
    );
  }
  if (input.version?.trim() && binding.diskVersion && input.version.trim() !== binding.diskVersion) {
    failMismatch(
      `Cannot issue publish token: requested version "${input.version.trim()}" does not match on-disk package.json version "${binding.diskVersion}".`,
    );
  }
  if (
    input.registry?.trim() &&
    binding.diskRegistry &&
    normalizePublishRegistry(input.registry) !== binding.diskRegistry
  ) {
    failMismatch(
      `Cannot issue publish token: requested registry "${input.registry.trim()}" does not match on-disk package.json publishConfig.registry "${binding.diskRegistry}".`,
    );
  }

  const token = `hpt_${randomBytes(24).toString('hex')}`;
  const tokenHash = sha256Hex(token);
  state.humanPublishTokens.set(tokenHash, {
    tokenHash,
    bundleDir: canonicalBundleDir,
    packageName: binding.packageName,
    version: binding.version,
    access: binding.access,
    registry: binding.registry,
    visibility: input.visibility,
    allowPublicPrivateOverride: input.allowPublicPrivateOverride === true,
    bundleDigest: binding.bundleDigest,
    issuedTo,
    issuedAt: now,
    expiresAt: now + ttlMs,
    usedAt: null,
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
  if (record.used || record.usedAt !== null) return false;
  if (Date.now() > record.expiresAt) return false;
  if (!record.bundleDigest) return false;
  const allowedRoots = [
    canonicalizeTokenPath(state.paths.workspaceRoot, { rejectProtectedSymlinkTargets: false }),
    canonicalizeTokenPath(state.paths.stateDir, { rejectProtectedSymlinkTargets: false }),
  ];
  const canonicalBundleDir = canonicalizeTokenPath(input.bundleDir, {
    allowedCanonicalRoots: allowedRoots,
    baseRoot: state.paths.workspaceRoot,
    rejectProtectedSymlinkTargets: true,
  });
  if (record.bundleDir !== canonicalBundleDir) return false;
  if (normalizeActorId(record.issuedTo) !== normalizeActorId(input.approvedBy)) {
    return false;
  }

  // M13 H2 / M14 H2: Always re-read package.json + compute plan & SHA-256 bundleDigest directly from disk
  // across ALL non-node_modules files/dotfiles, and refuse if ANY .npmrc exists anywhere inside bundleDir.
  const current = computeOnDiskPublishBinding(canonicalBundleDir, {
    packageName: input.packageName,
    access: input.access,
    registry: input.registry,
    visibility: input.visibility,
    allowPublicPrivateOverride: input.allowPublicPrivateOverride,
  });
  if (current.npmrcPaths.length > 0) {
    return false;
  }
  if (current.symlinkPaths.length > 0) {
    return false;
  }
  if (!current.readyToPublish && current.bundledDependencyBlockers.length > 0) {
    return false;
  }

  if (input.packageName?.trim() && input.packageName.trim() !== current.packageName) {
    return false;
  }
  if (input.version?.trim() && input.version.trim() !== current.version) {
    return false;
  }
  if (input.registry?.trim() && normalizePublishRegistry(input.registry) !== current.registry) {
    return false;
  }
  if (current.diskRegistry && current.diskRegistry !== current.registry) {
    return false;
  }

  if (record.packageName !== current.packageName) return false;
  if (record.version !== current.version) return false;
  if (record.access !== current.access) return false;
  if (normalizePublishRegistry(record.registry) !== current.registry) return false;
  if ((record.visibility ?? '') !== (input.visibility ?? '')) return false;
  if (Boolean(record.allowPublicPrivateOverride) !== Boolean(input.allowPublicPrivateOverride)) {
    return false;
  }
  if (record.bundleDigest !== current.bundleDigest) return false;

  record.used = true;
  record.usedAt = Date.now();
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
  if (!issuedTo || isDisallowedHumanApprovalActor(issuedTo)) {
    throw new SeparationOfPowersError(
      'HUMAN_APPROVAL_REQUIRED',
      `Cannot issue human approval token to non-human/automation or placeholder actor "${String(input.issuedTo ?? '')}".`,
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
    projects: [],
    directionsProject: null,
    activeCandidateSource: 'spec',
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
      state.activeCandidateSource = 'spec';
      if (actor !== 'emotional-feedback' && actor !== 'dss_generate_system') {
        const project = findProjectOfSpec(state, cloned);
        if (project) project.feedback = null;
      }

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

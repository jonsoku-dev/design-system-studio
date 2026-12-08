import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  type FSWatcher,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  watch,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  type CustomBenchmarkEntry,
  type LicenseTriageInput,
  type LicenseTriageResult,
  triageLicenseCompliance,
} from '@dss/benchmark-pipeline';
import {
  analyzeImpact,
  ChangeDetector,
  type ChannelChangeInput,
  type ComponentSpec,
  checkConsistency,
  type DecisionRationale,
  type DesignSystemSpec,
  FailureStore,
  filterNodesByStatus,
  formatGraphUrn,
  type GraphNodeDetails,
  type GraphUrn,
  getExplorerSummary,
  getNodeDetails,
  isGraphUrn,
  LiveChangeWatcher,
  type LiveWatchEvent,
  type LiveWatcherStatus,
  type MergeConflict,
  type NaturalLanguageQueryResult,
  type PropertyEditProposal,
  queryNaturalLanguage,
  resolveMergeConflict,
  type SsotMergeResult,
  type TokenEntry,
  TripleGraphStore,
  type VerificationStatus,
} from '@dss/core-graph';
import {
  type AntiSlopAuditInput,
  type AntiSlopAuditReport,
  addFeedback,
  applyRemix,
  auditAntiSlop,
  classifyInputSpecificity,
  commitGeneration,
  commitProposal,
  createHttpWebFetcher,
  createImageProviderRegistry,
  createInterviewSession,
  type DesignArchetypeId,
  type DesignMdValidationResult,
  type DirectionCandidate,
  type DirectionDiversityReport,
  type DomainKind,
  type DomainResearchReport,
  type EmotionalFeedbackInterpretation,
  type ExecuteNpmPublishOptions,
  type ExecuteNpmPublishResult,
  executeNpmPublish,
  type FixAntiSlopInput,
  type FixAntiSlopResult,
  finalizeInterviewToBrief,
  findDirectionOfSpec,
  findDirectionsRecord,
  fixAntiSlopIssues,
  type GeneratedBundleReport,
  generateDesignMd,
  generateDesignSystemBundle,
  generateThreeDirections,
  type ImageGenerationRequest,
  type IngestedReferenceResult,
  ingestReferences,
  inspectSkillInstallRisk,
  interpretEmotionalFeedback,
  type LocaleCode,
  type NpmPublishCommandRunner,
  originOf,
  type PlanNpmPublishOptions,
  type PlanNpmPublishResult,
  PreferenceStore,
  type PrepareNpmPackageOptions,
  type PrepareNpmPackageResult,
  type ProjectBrief,
  parseReferences,
  planNpmPublish,
  prepareNpmPackage,
  type RasterSvgImageGenerationResult,
  type RawReferenceInput,
  ReferencePathTraversalError,
  type RemixResult,
  type ResolvedProject,
  remixDirections,
  researchDomain,
  resolveProject,
  restoreFeedback,
  type SkillInstallRiskReport,
  slugify,
  snapshotFeedback,
  validateDesignMd,
  validateDirectionDiversity,
} from '@dss/design-intelligence';
import {
  type AiViolationAuditReport,
  applyMergedPropertiesToSpec,
  auditForViolations,
  buildNativeEditPlan,
  createCommonSpecEnvelope,
  DEFAULT_RESTRICTIVE_FIGMA_POLICY,
  ExtensionRegistry,
  extractSpecPropertyMap,
  type FigmaOperation,
  type FigmaPermissionPolicy,
  ingestLiveChangeSync,
  type LiveChangeSyncBatch,
  registerLineStarterWebAdapter,
} from '@dss/integrations';
import {
  type ApprovalReport,
  applyApprovalDecision,
  type CohortComparisonReport,
  type CohortMetricsSnapshot,
  CohortMetricsTracker,
  compareCohortMetrics,
  computeReportContentHash,
  DEFAULT_EXTERNAL_PROJECT_PERMISSIONS,
  DualScopeManager,
  type ExternalProjectOptIn,
  InvalidApprovalTransitionError,
  isDecidedApprovalReport,
  isNonHumanApproverId,
  isTelemetrySignalType,
  type LoopRunResult,
  mergeScannedApprovalReports,
  normalizeActorId,
  SelfImprovementLoop,
  SeparationOfPowersError,
  scrubSensitiveText,
  TELEMETRY_SIGNAL_TYPES,
  type TelemetryEvent,
  VALID_APPROVAL_TRANSITIONS,
} from '@dss/self-improvement';
import { StudioKnowledgeService } from './knowledge-loader.js';
import type {
  AiAuditRequestInput,
  ExternalOptInUpdateInput,
  FigmaResolveRequestInput,
  FigmaSyncRequestInput,
  GenerateDirectionsInput,
  GenerateFeedbackInput,
  GenerateRemixInput,
  GenerateSystemInput,
  LoadedKnowledgeBundle,
  PersistedStudioState,
  RegisterBenchmarkInput,
  RegisterExtensionInput,
  SelfImprovementDecideInput,
  SsotEditInput,
  StudioBootstrapPayload,
  StudioExtensionRecord,
  StudioGraphSummaryPayload,
  StudioHistoryEntry,
  StudioProject,
  StudioSseEvent,
} from './types.js';

const MAX_UNDO_DEPTH = 40;
const MAX_HISTORY_ENTRIES = 120;
const DEFAULT_FIGMA_FILE_KEY = 'figma-studio-default';
const DEFAULT_FIGMA_PAGE_ID = '0:1';
const GOVERNANCE_STATE_FILENAME = 'governance-state.json';
const MIN_HUMAN_TOKEN_TTL_MS = 1_000;
const MAX_HUMAN_TOKEN_TTL_MS = 3_600_000;
const DEFAULT_HUMAN_TOKEN_TTL_MS = 10 * 60_000;

function clampHumanTokenTtlMs(ttlMs: number | undefined): number {
  if (typeof ttlMs !== 'number' || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    return DEFAULT_HUMAN_TOKEN_TTL_MS;
  }
  return Math.min(MAX_HUMAN_TOKEN_TTL_MS, Math.max(MIN_HUMAN_TOKEN_TTL_MS, Math.trunc(ttlMs)));
}

interface SharedHumanApprovalTokenRecord {
  tokenHash: string;
  reportId: string;
  contentHash: string;
  issuedTo: string;
  issuedAt: number;
  expiresAt: number;
  usedAt: number | null;
}

interface SharedHumanPublishTokenRecord {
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

interface SharedPersistedGovernanceState {
  schemaVersion: '1.0.0';
  updatedAt: string;
  approvalReports: Record<string, ApprovalReport>;
  humanApprovalTokens: Record<string, SharedHumanApprovalTokenRecord>;
  humanPublishTokens: Record<string, SharedHumanPublishTokenRecord>;
}

function normalizePublishRegistry(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/\/+$/, '');
}

const NODE_MODULES_SEGMENT_REGEX = /(^|\/)node_modules(\/|$)/i;

function hashStudioConfinedTarballEntry(canonicalBundleDir: string, relPath: string): string {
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
        if (!isWithinOrEqualStudioPath(realTarget, resolvedRoot)) {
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

interface StudioDiskPublishBinding {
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

function collectStudioBundleDiskEntries(canonicalBundleDir: string): {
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

function computeStudioOnDiskPublishBinding(
  canonicalBundleDir: string,
  options: {
    packageName?: string;
    access?: 'public' | 'restricted';
    registry?: string;
    visibility?: 'public' | 'personal' | 'private';
    allowPublicPrivateOverride?: boolean;
  } = {},
): StudioDiskPublishBinding {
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
        hasBundledDependencies = Object.prototype.hasOwnProperty.call(
          parsed,
          'bundledDependencies',
        );
      }
      const publishConfig =
        parsed['publishConfig'] &&
        typeof parsed['publishConfig'] === 'object' &&
        !Array.isArray(parsed['publishConfig'])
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

  const {
    entries: allDiskEntries,
    npmrcPaths,
    symlinkPaths,
  } = collectStudioBundleDiskEntries(canonicalBundleDir);
  const nodeModulesTarballPaths: string[] = [];
  for (const rel of plan.tarballFiles) {
    const normalizedRel = rel.replace(/\\/g, '/').replace(/^\.\//, '');
    if (NODE_MODULES_SEGMENT_REGEX.test(normalizedRel)) {
      nodeModulesTarballPaths.push(normalizedRel);
    }
    if (
      path.posix.basename(normalizedRel).toLowerCase() === '.npmrc' &&
      !npmrcPaths.includes(normalizedRel)
    ) {
      npmrcPaths.push(normalizedRel);
    }
    if (!allDiskEntries.has(normalizedRel)) {
      const entryHash = hashStudioConfinedTarballEntry(canonicalBundleDir, normalizedRel);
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

const PROTECTED_STUDIO_SYMLINK_TARGET_PATTERN =
  /(^|\/)(?:\.git|\.dss|\.dss-studio|\.env(?:rc|[._-][^/]*)?|\.npmrc)(\/|$)/i;

function isWithinOrEqualStudioPath(candidate: string, root: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function canonicalizeStudioPath(
  targetPath: string,
  options: {
    allowedCanonicalRoots?: readonly string[];
    rawPath?: string;
    baseRoot?: string;
    rejectProtectedSymlinkTargets?: boolean;
  } = {},
): string {
  const abs = path.resolve(targetPath);
  const parsedRoot = path.parse(abs).root;
  const segments = abs.slice(parsedRoot.length).split(path.sep).filter(Boolean);
  const displayRaw = options.rawPath ?? targetPath;
  const displayBase = options.baseRoot ?? parsedRoot;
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
      const traversalErr = new ReferencePathTraversalError(displayRaw, displayBase);
      traversalErr.message = `Path rejected ("${displayRaw}"): unable to inspect segment "${seg}" (${code ?? 'stat error'}).`;
      throw traversalErr;
    }

    if (stat.isSymbolicLink()) {
      let resolvedLink: string;
      try {
        resolvedLink = realpathSync(probe);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        const traversalErr = new ReferencePathTraversalError(displayRaw, displayBase);
        traversalErr.message = `Symlink rejected ("${displayRaw}"): dangling or broken symlink at segment "${seg}" (${code ?? 'realpath failed'}).`;
        throw traversalErr;
      }

      const posixResolved = resolvedLink.replace(/\\/g, '/');
      if (checkProtected && PROTECTED_STUDIO_SYMLINK_TARGET_PATTERN.test(posixResolved)) {
        const traversalErr = new ReferencePathTraversalError(displayRaw, displayBase);
        traversalErr.message = `Symlink rejected ("${displayRaw}"): symlink at segment "${seg}" resolves to protected path "${resolvedLink}".`;
        throw traversalErr;
      }

      if (options.allowedCanonicalRoots && options.allowedCanonicalRoots.length > 0) {
        const isAncestorOfAllowed = options.allowedCanonicalRoots.some((root) =>
          isWithinOrEqualStudioPath(root, resolvedLink),
        );
        const isInsideAllowed = options.allowedCanonicalRoots.some((root) =>
          isWithinOrEqualStudioPath(resolvedLink, root),
        );
        if (!isAncestorOfAllowed && !isInsideAllowed) {
          const traversalErr = new ReferencePathTraversalError(displayRaw, displayBase);
          traversalErr.message = `Symlink rejected ("${displayRaw}"): symlink at segment "${seg}" escapes allowed roots.`;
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

const PROTECTED_BUNDLE_DIR_SEGMENTS: ReadonlySet<string> = new Set([
  '.git',
  '.dss',
  '.dss-studio',
  'node_modules',
  '.npmrc',
]);

const PROTECTED_STUDIO_STATE_FILES: ReadonlySet<string> = new Set([
  'governance-state.json',
  'studio-state.json',
  'figma-policy.json',
]);

function hasProtectedBundleDirSegment(relativePath: string): boolean {
  if (!relativePath) return false;
  const segments = relativePath.split(/[\\/]+/).filter(Boolean);
  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (
      PROTECTED_BUNDLE_DIR_SEGMENTS.has(lower) ||
      PROTECTED_STUDIO_STATE_FILES.has(lower) ||
      /^\.env(?:rc|[._-].*)?$/i.test(lower)
    ) {
      return true;
    }
  }
  return false;
}

function isInsideCanonicalRoot(candidate: string, root: string): boolean {
  const canonicalRoot = canonicalizeStudioPath(root, { rejectProtectedSymlinkTargets: false });
  const canonicalCandidate = canonicalizeStudioPath(candidate, {
    baseRoot: root,
    rejectProtectedSymlinkTargets: true,
  });
  return isWithinOrEqualStudioPath(canonicalCandidate, canonicalRoot);
}

const PLACEHOLDER_PUBLISH_ACTORS: ReadonlySet<string> = new Set([
  'studio-operator',
  'cli-operator',
  'operator',
  'default-operator',
  'unknown',
  'anonymous',
]);

function isNonHumanStudioActor(actor: string | undefined): boolean {
  const trimmed = (actor ?? '').trim();
  if (!trimmed) return true;
  return isNonHumanApproverId(trimmed);
}

function isDisallowedPublishActor(actor: string | undefined): boolean {
  const trimmed = (actor ?? '').trim();
  if (!trimmed) return true;
  if (PLACEHOLDER_PUBLISH_ACTORS.has(normalizeActorId(trimmed))) return true;
  return isNonHumanApproverId(trimmed);
}

function sha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function normalizeSharedApprovalTokenRecord(
  key: string,
  raw: Record<string, unknown>,
): SharedHumanApprovalTokenRecord | null {
  const reportId = typeof raw['reportId'] === 'string' ? raw['reportId'] : '';
  const issuedTo = typeof raw['issuedTo'] === 'string' ? raw['issuedTo'] : '';
  const expiresAt = typeof raw['expiresAt'] === 'number' ? raw['expiresAt'] : 0;
  if (!reportId || !issuedTo || !expiresAt) return null;

  const rawToken = typeof raw['token'] === 'string' ? raw['token'] : '';
  const tokenHash =
    typeof raw['tokenHash'] === 'string' && raw['tokenHash']
      ? raw['tokenHash']
      : rawToken
        ? sha256(rawToken)
        : key;
  const contentHash = typeof raw['contentHash'] === 'string' ? raw['contentHash'] : '';
  const issuedAt = typeof raw['issuedAt'] === 'number' ? raw['issuedAt'] : 0;
  const usedAt =
    typeof raw['usedAt'] === 'number' ? raw['usedAt'] : raw['used'] === true ? Date.now() : null;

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

function normalizeSharedPublishTokenRecord(
  key: string,
  raw: Record<string, unknown>,
): SharedHumanPublishTokenRecord | null {
  const bundleDir = typeof raw['bundleDir'] === 'string' ? raw['bundleDir'] : '';
  const issuedTo = typeof raw['issuedTo'] === 'string' ? raw['issuedTo'] : '';
  const expiresAt = typeof raw['expiresAt'] === 'number' ? raw['expiresAt'] : 0;
  if (!bundleDir || !issuedTo || !expiresAt) return null;

  const rawToken = typeof raw['token'] === 'string' ? raw['token'] : '';
  const tokenHash =
    typeof raw['tokenHash'] === 'string' && raw['tokenHash']
      ? raw['tokenHash']
      : rawToken
        ? sha256(rawToken)
        : key;
  const usedAt =
    typeof raw['usedAt'] === 'number' ? raw['usedAt'] : raw['used'] === true ? Date.now() : null;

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

const SENSITIVE_TELEMETRY_KEY_PATTERN =
  /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?token|secret|password|passwd|db[_-]?pass|database[_-]?url|authorization|private[_-]?key|figma[_-]?token|bearer|auth[_-]?token|user[_-]?email|email[_-]?address|phone[_-]?number|social[_-]?security|\bssn\b|\brrn\b)/i;

function scrubTelemetryPayloadValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[TRUNCATED]';
  if (typeof value === 'string') return scrubSensitiveText(value);
  if (Array.isArray(value)) {
    return value.map((item) => scrubTelemetryPayloadValue(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_TELEMETRY_KEY_PATTERN.test(k) && typeof v === 'string') {
        out[k] = '[REDACTED_SECRET]';
      } else {
        out[k] = scrubTelemetryPayloadValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function sanitizeStudioTelemetryEvent(
  raw: Omit<TelemetryEvent, 'id' | 'timestamp' | 'visibility'> & {
    id?: string;
    timestamp?: string;
    visibility?: TelemetryEvent['visibility'];
  },
  nowIso: string,
): TelemetryEvent {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Telemetry event must be an object.');
  }
  if (!isTelemetrySignalType(raw.signalType)) {
    throw new Error(
      `Invalid telemetry signalType "${String(raw.signalType)}". Allowed values: ${TELEMETRY_SIGNAL_TYPES.join(', ')}.`,
    );
  }
  if (typeof raw.summary !== 'string' || !raw.summary.trim()) {
    throw new Error('Telemetry event requires a non-empty string "summary".');
  }
  return {
    ...raw,
    id: raw.id?.trim()
      ? scrubSensitiveText(raw.id.trim())
      : `tel_${randomBytes(6).toString('hex')}`,
    timestamp: raw.timestamp?.trim() || nowIso,
    scopeId: scrubSensitiveText(raw.scopeId?.trim() || 'plugin-core'),
    visibility: raw.visibility ?? 'local-only',
    summary: scrubSensitiveText(raw.summary),
    defectKey: typeof raw.defectKey === 'string' ? scrubSensitiveText(raw.defectKey) : undefined,
    featureRequestKey:
      typeof raw.featureRequestKey === 'string'
        ? scrubSensitiveText(raw.featureRequestKey)
        : undefined,
    componentId:
      typeof raw.componentId === 'string' ? scrubSensitiveText(raw.componentId) : undefined,
    tags: Array.isArray(raw.tags)
      ? raw.tags.map((t) => (typeof t === 'string' ? scrubSensitiveText(t) : String(t)))
      : undefined,
    targetUrns: Array.isArray(raw.targetUrns)
      ? (raw.targetUrns.map((u) =>
          typeof u === 'string' ? scrubSensitiveText(u) : u,
        ) as TelemetryEvent['targetUrns'])
      : undefined,
    payload:
      raw.payload && typeof raw.payload === 'object'
        ? (scrubTelemetryPayloadValue(raw.payload) as Record<string, unknown>)
        : undefined,
  };
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createStarterDesignSystemSpec(nowIso: string): DesignSystemSpec {
  return {
    id: 'studio-starter-system',
    name: 'Studio Starter System',
    version: '1.0.0',
    description:
      'Live Design System SSOT managed in Design System Studio and shared across Claude, Codex, and Figma Flow.',
    dimensions: {
      purpose: 'product-system',
      style: 'minimal-functional',
      distribution: 'package-and-tokens',
      expression: 'structured-editorial',
      platforms: ['web', 'mobile'],
    },
    principles: [
      'Clarity over ornament: every elevation, radius, and motion cue conveys state or hierarchy.',
      'Accessibility first: maintain WCAG AA contrast and predictable keyboard focus at all times.',
      'Single source of truth: direct Studio edits, natural language edits, and Figma sync merge through one spec.',
    ],
    tokens: [
      {
        id: 'color.brand.primary',
        name: 'color.brand.primary',
        category: 'color',
        tier: 'semantic',
        value: '#2563EB',
        description: 'Primary interactive brand accent',
      },
      {
        id: 'color.brand.accent',
        name: 'color.brand.accent',
        category: 'color',
        tier: 'semantic',
        value: '#0EA5E9',
        description: 'Secondary highlight accent',
      },
      {
        id: 'color.surface.base',
        name: 'color.surface.base',
        category: 'color',
        tier: 'semantic',
        value: '#FFFFFF',
        description: 'Primary page surface',
      },
      {
        id: 'color.surface.elevated',
        name: 'color.surface.elevated',
        category: 'color',
        tier: 'semantic',
        value: '#F8FAFC',
        description: 'Elevated card and panel surface',
      },
      {
        id: 'color.ink.primary',
        name: 'color.ink.primary',
        category: 'color',
        tier: 'semantic',
        value: '#0F172A',
        description: 'Primary foreground text ink',
      },
      {
        id: 'color.ink.muted',
        name: 'color.ink.muted',
        category: 'color',
        tier: 'semantic',
        value: '#475569',
        description: 'Secondary supporting copy ink',
      },
      {
        id: 'color.border.subtle',
        name: 'color.border.subtle',
        category: 'color',
        tier: 'semantic',
        value: '#CBD5E1',
        description: 'Default structural hairline border',
      },
      {
        id: 'radius.sm',
        name: 'radius.sm',
        category: 'radius',
        tier: 'primitive',
        value: '6px',
        description: 'Compact control border radius',
      },
      {
        id: 'radius.md',
        name: 'radius.md',
        category: 'radius',
        tier: 'semantic',
        value: '10px',
        description: 'Default button and card border radius',
      },
      {
        id: 'radius.lg',
        name: 'radius.lg',
        category: 'radius',
        tier: 'semantic',
        value: '16px',
        description: 'Modal and dialog container border radius',
      },
      {
        id: 'typography.font.display',
        name: 'typography.font.display',
        category: 'typography',
        tier: 'semantic',
        value: 'Pretendard Variable, Inter, system-ui, sans-serif',
        description: 'Display heading font stack',
      },
      {
        id: 'typography.font.body',
        name: 'typography.font.body',
        category: 'typography',
        tier: 'semantic',
        value: 'Pretendard Variable, Inter, system-ui, sans-serif',
        description: 'Primary body copy font stack',
      },
      {
        id: 'typography.lineHeight.body',
        name: 'typography.lineHeight.body',
        category: 'typography',
        tier: 'semantic',
        value: '1.58',
        description: 'Readable multilingual body line-height',
      },
      {
        id: 'space.unit',
        name: 'space.unit',
        category: 'spacing',
        tier: 'primitive',
        value: '4px',
        description: 'Base spatial grid unit',
      },
      {
        id: 'space.cardPadding',
        name: 'space.cardPadding',
        category: 'spacing',
        tier: 'semantic',
        value: '20px',
        description: 'Internal padding for primary surfaces and cards',
      },
      {
        id: 'space.sectionGap',
        name: 'space.sectionGap',
        category: 'spacing',
        tier: 'semantic',
        value: '32px',
        description: 'Vertical rhythm between content sections',
      },
      {
        id: 'motion.duration.fast',
        name: 'motion.duration.fast',
        category: 'motion',
        tier: 'primitive',
        value: '140ms',
        description: 'Micro-interaction hover and press feedback duration',
      },
      {
        id: 'motion.duration.normal',
        name: 'motion.duration.normal',
        category: 'motion',
        tier: 'semantic',
        value: '220ms',
        description: 'Standard surface and component state transition duration',
      },
      {
        id: 'motion.easing.standard',
        name: 'motion.easing.standard',
        category: 'motion',
        tier: 'semantic',
        value: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        description: 'Responsive deceleration easing curve',
      },
      {
        id: 'motion.reducedMotion',
        name: 'motion.reducedMotion',
        category: 'motion',
        tier: 'semantic',
        value: 'respect-system',
        description: 'Reduced motion accessibility behavior (respect-system | reduced | full)',
      },
    ],
    components: [
      {
        id: 'Button',
        name: 'Button',
        category: 'component',
        description:
          'Primary interactive trigger with explicit loading, disabled, and focus-visible states.',
        anatomy: ['root', 'iconStart', 'label', 'spinner', 'iconEnd'],
        props: [
          {
            name: 'label',
            type: 'string',
            required: true,
            defaultValue: 'Continue',
            description: 'Visible action text',
          },
          {
            name: 'loading',
            type: 'boolean',
            required: false,
            defaultValue: false,
            description: 'Shows busy indicator and sets aria-busy',
          },
          {
            name: 'disabled',
            type: 'boolean',
            required: false,
            defaultValue: false,
            description: 'Prevents pointer and keyboard activation',
          },
          {
            name: 'fullWidth',
            type: 'boolean',
            required: false,
            defaultValue: false,
            description: 'Expands button across container width',
          },
        ],
        variants: [
          {
            name: 'intent',
            values: ['primary', 'secondary', 'ghost', 'danger'],
            defaultValue: 'primary',
          },
          { name: 'size', values: ['sm', 'md', 'lg'], defaultValue: 'md' },
        ],
        states: [
          { name: 'default', description: 'Resting interactive appearance' },
          { name: 'hover', description: 'Subtle elevation and contrast shift' },
          { name: 'focus-visible', description: '2px high-contrast focus ring' },
          { name: 'loading', description: 'Spinner replaces leading icon while preserving width' },
          { name: 'disabled', description: 'Reduced opacity, non-interactive' },
        ],
        tokenRefs: [
          'color.brand.primary',
          'radius.md',
          'motion.duration.fast',
          'typography.font.body',
        ],
        accessibility: {
          role: 'button',
          keyboard: ['Enter', 'Space'],
          ariaAttributes: ['aria-busy', 'aria-disabled'],
          contrastRequirement: 'WCAG-AA 4.5:1',
        },
      },
      {
        id: 'Card',
        name: 'Card',
        category: 'component',
        description:
          'Structured container surface grouping related content, metadata, and actions.',
        anatomy: ['root', 'header', 'body', 'footer'],
        props: [
          {
            name: 'title',
            type: 'string',
            required: true,
            defaultValue: 'Design Token Audit',
            description: 'Card heading',
          },
          {
            name: 'interactive',
            type: 'boolean',
            required: false,
            defaultValue: true,
            description: 'Enables hover elevation feedback',
          },
        ],
        variants: [
          { name: 'elevation', values: ['flat', 'raised', 'outlined'], defaultValue: 'outlined' },
          { name: 'density', values: ['airy', 'balanced', 'compact'], defaultValue: 'balanced' },
        ],
        states: [
          { name: 'default', description: 'Standard surface presentation' },
          { name: 'hover', description: 'Border highlight and subtle lift' },
          { name: 'selected', description: 'Primary accent outline' },
        ],
        tokenRefs: [
          'color.surface.elevated',
          'color.border.subtle',
          'radius.md',
          'space.cardPadding',
        ],
        accessibility: {
          role: 'region',
          ariaAttributes: ['aria-labelledby'],
          contrastRequirement: 'WCAG-AA 4.5:1',
        },
      },
      {
        id: 'Input',
        name: 'Input',
        category: 'component',
        description:
          'Accessible text input supporting validation messaging, helper text, and token-driven focus states.',
        anatomy: ['field', 'label', 'control', 'helperText', 'errorText'],
        props: [
          {
            name: 'placeholder',
            type: 'string',
            required: false,
            defaultValue: 'Enter value...',
            description: 'Placeholder hint',
          },
          {
            name: 'invalid',
            type: 'boolean',
            required: false,
            defaultValue: false,
            description: 'Activates error state and aria-invalid',
          },
          {
            name: 'disabled',
            type: 'boolean',
            required: false,
            defaultValue: false,
            description: 'Disables text entry',
          },
        ],
        variants: [
          { name: 'size', values: ['sm', 'md', 'lg'], defaultValue: 'md' },
          { name: 'appearance', values: ['outlined', 'filled'], defaultValue: 'outlined' },
        ],
        states: [
          { name: 'default', description: 'Resting input state' },
          { name: 'focus', description: 'Primary focus ring and border accent' },
          { name: 'error', description: 'Semantic destructive border and inline hint' },
          { name: 'disabled', description: 'Muted surface and cursor' },
        ],
        tokenRefs: [
          'color.surface.base',
          'color.border.subtle',
          'color.brand.primary',
          'radius.sm',
        ],
        accessibility: {
          role: 'textbox',
          keyboard: ['Tab'],
          ariaAttributes: ['aria-invalid', 'aria-describedby'],
          contrastRequirement: 'WCAG-AA 4.5:1',
        },
      },
      {
        id: 'Dialog',
        name: 'Dialog',
        category: 'component',
        description:
          'Modal dialog with focus trapping, Escape dismissal, and motion-aware entrance transitions.',
        anatomy: ['backdrop', 'panel', 'title', 'description', 'actions'],
        props: [
          {
            name: 'open',
            type: 'boolean',
            required: true,
            defaultValue: true,
            description: 'Controls modal visibility',
          },
          {
            name: 'title',
            type: 'string',
            required: true,
            defaultValue: 'Confirm SSOT Update',
            description: 'Dialog heading',
          },
        ],
        variants: [{ name: 'size', values: ['sm', 'md', 'lg'], defaultValue: 'md' }],
        states: [
          { name: 'open', description: 'Visible with focus trapped inside panel' },
          { name: 'closing', description: 'Exit transition respecting reduced-motion preference' },
        ],
        tokenRefs: [
          'color.surface.base',
          'radius.lg',
          'motion.duration.normal',
          'motion.easing.standard',
        ],
        accessibility: {
          role: 'dialog',
          keyboard: ['Escape', 'Tab'],
          ariaAttributes: ['aria-modal', 'aria-labelledby', 'aria-describedby'],
          contrastRequirement: 'WCAG-AA 4.5:1',
        },
      },
      {
        id: 'SearchPattern',
        name: 'SearchPattern',
        category: 'pattern',
        description:
          'Composed search bar and filter chip pattern built from Input and Button primitives.',
        props: [
          {
            name: 'query',
            type: 'string',
            required: false,
            defaultValue: '',
            description: 'Active filter query',
          },
        ],
        variants: [{ name: 'layout', values: ['inline', 'toolbar'], defaultValue: 'toolbar' }],
        states: [
          { name: 'idle', description: 'Empty search input' },
          { name: 'active', description: 'Live filtering results' },
        ],
        tokenRefs: ['color.surface.elevated', 'radius.md', 'space.unit'],
      },
      {
        id: 'BalanceSummaryCard',
        name: 'BalanceSummaryCard',
        category: 'domain',
        description:
          'Domain-specific financial/commerce metric card with tabular numerals and privacy masking toggle.',
        props: [
          {
            name: 'amount',
            type: 'string',
            required: true,
            defaultValue: '₩1,240,000',
            description: 'Formatted currency amount',
          },
          {
            name: 'masked',
            type: 'boolean',
            required: false,
            defaultValue: false,
            description: 'Masks sensitive balance digits',
          },
        ],
        variants: [
          { name: 'emphasis', values: ['standard', 'highlighted'], defaultValue: 'highlighted' },
        ],
        states: [
          { name: 'default', description: 'Visible tabular currency readout' },
          { name: 'masked', description: 'Privacy-safe masked display' },
        ],
        tokenRefs: [
          'color.brand.primary',
          'color.surface.elevated',
          'radius.md',
          'space.cardPadding',
        ],
      },
      {
        id: 'ServiceOverviewTemplate',
        name: 'ServiceOverviewTemplate',
        category: 'template',
        description:
          'Responsive service landing and operational summary template verifying layout grammar across viewports.',
        props: [
          {
            name: 'viewport',
            type: 'string',
            required: false,
            defaultValue: 'desktop',
            description: 'Target viewport layout',
          },
        ],
        variants: [{ name: 'viewport', values: ['desktop', 'mobile'], defaultValue: 'desktop' }],
        states: [{ name: 'default', description: 'Standard rendered page template' }],
        tokenRefs: ['color.surface.base', 'space.sectionGap', 'typography.font.display'],
      },
    ],
    decisions: [
      {
        id: 'decision-starter-baseline',
        title: 'Starter Studio SSOT Baseline',
        purpose:
          'Provide an immediately inspectable, WCAG AA-compliant starter design system SSOT in Studio.',
        chosen:
          'Structured 20-token semantic foundation + 7 cross-layer components with explicit motion tokens.',
        alternatives: [
          {
            option: 'Empty blank canvas',
            rejectedReason:
              'Forces users to generate before exploring Studio direct editing or Graph SSOT.',
          },
        ],
        impact: ['tokens', 'components', 'graph'],
        verificationStatus: 'verified',
        decidedAt: nowIso,
        author: 'studio-bootstrap',
      },
    ],
  };
}

// M10: Never invent seed telemetry events or cohort metrics; start completely empty until real events/runs arrive.
function createInitialCohortSnapshots(): CohortMetricsSnapshot[] {
  return [];
}

function componentKindToEntityKind(
  category: ComponentSpec['category'],
): 'Component' | 'Pattern' | 'DomainComponent' | 'Template' {
  switch (category) {
    case 'pattern':
      return 'Pattern';
    case 'domain':
      return 'DomainComponent';
    case 'template':
      return 'Template';
    default:
      return 'Component';
  }
}

export class StudioStateStore {
  readonly workspaceRoot: string;
  readonly stateDir: string;
  readonly stateFilePath: string;
  readonly governanceStateDir: string;
  readonly governanceStatePath: string;
  readonly knowledgeService: StudioKnowledgeService;

  private state: PersistedStudioState;
  private graphStore: TripleGraphStore;
  private readonly changeDetector = new ChangeDetector();
  private readonly extensionRegistry = new ExtensionRegistry();
  private readonly failureStore = new FailureStore();
  private readonly selfImprovementLoop = new SelfImprovementLoop();
  private readonly dualScopeManager: DualScopeManager;
  private readonly listeners = new Set<(event: StudioSseEvent) => void>();
  private lastWrittenHash = '';
  private watcher: FSWatcher | null = null;
  private watchTimer: NodeJS.Timeout | null = null;
  private liveWatcher: LiveChangeWatcher;
  private unsubscribeLiveWatcher: (() => void) | null = null;
  private lastWatchEvent: LiveWatchEvent | null = null;
  private readonly allowPrivateNetwork: boolean;
  private readonly loadWarnings: string[] = [];
  private readonly humanApprovalTokens = new Map<string, SharedHumanApprovalTokenRecord>();
  private readonly humanPublishTokens = new Map<string, SharedHumanPublishTokenRecord>();
  private readonly npmCommandRunner?: NpmPublishCommandRunner;
  private lastAntiSlopAudit: AntiSlopAuditReport | null = null;
  private lastDesignMd: string | null = null;

  constructor(options: {
    workspaceRoot: string;
    projectDir?: string;
    stateDir?: string;
    knowledgeDir?: string;
    allowPrivateNetwork?: boolean;
    npmCommandRunner?: NpmPublishCommandRunner;
  }) {
    this.workspaceRoot = path.resolve(options.workspaceRoot);
    this.stateDir = options.projectDir
      ? path.resolve(options.projectDir)
      : options.stateDir
        ? path.resolve(options.stateDir)
        : path.join(this.workspaceRoot, '.dss-studio');
    this.stateFilePath = path.join(this.stateDir, 'studio-state.json');
    this.governanceStateDir = options.stateDir
      ? path.resolve(options.stateDir)
      : path.join(
          options.projectDir ? path.resolve(options.projectDir) : this.workspaceRoot,
          '.dss',
        );
    this.governanceStatePath = path.join(this.governanceStateDir, GOVERNANCE_STATE_FILENAME);
    this.allowPrivateNetwork = options.allowPrivateNetwork === true;
    this.npmCommandRunner = options.npmCommandRunner;

    // L8: Do NOT call mkdirSync or write studio-state.json during startup; persist lazily on first mutation.

    this.knowledgeService = new StudioKnowledgeService({
      workspaceRoot: this.workspaceRoot,
      knowledgeDir: options.knowledgeDir,
      customBenchmarksDir: path.join(this.stateDir, 'custom-benchmarks'),
    });

    this.dualScopeManager = new DualScopeManager({
      pluginDataDir: path.join(this.stateDir, 'plugin-self-improvement'),
    });

    this.state = this.loadOrInitializeState();
    if (this.state.lastGeneratedBundle) {
      try {
        this.lastDesignMd = readFileSync(
          path.join(this.resolveConfinedBundleDir(), 'DESIGN.md'),
          'utf8',
        );
      } catch {
        // The bundle was moved or deleted, so there is no DESIGN.md to restore.
      }
    }
    this.syncSharedGovernanceStateFromDisk();
    this.hydrateExtensions();
    this.hydrateDualScope();
    this.graphStore = this.buildHydratedGraphStore();
    this.liveWatcher = this.createLiveWatcher();
    this.startWatchingExternalChanges();
  }

  private createLiveWatcher(): LiveChangeWatcher {
    const liveWatcher = new LiveChangeWatcher({
      rootDir: this.stateDir,
      graphStore: this.graphStore,
      watchPaths: ['.'],
      useFsWatch: false,
      includeGitDiff: true,
      changeDetector: this.changeDetector,
      actor: 'studio-live-watcher',
    });
    this.unsubscribeLiveWatcher = liveWatcher.onEvent((watchEvent) => {
      this.lastWatchEvent = watchEvent;
      this.emit({
        type: 'watch-drift-detected',
        timestamp: watchEvent.detectedAt,
        payload: {
          scanKind: watchEvent.scanKind,
          eventCount: watchEvent.events.length,
          changeEvents: watchEvent.events,
          affectedUrns: watchEvent.affectedUrns,
          impactReport: watchEvent.impactReport,
        },
      });
    });
    liveWatcher.start();
    return liveWatcher;
  }

  private createDefaultState(): PersistedStudioState {
    const nowIso = new Date().toISOString();
    const workspaceId = slugify(path.basename(this.stateDir) || 'studio-workspace');
    const starterSpec = createStarterDesignSystemSpec(nowIso);
    const defaultExternalDir = path.join(this.stateDir, 'external-projects', 'consumer-app');

    return {
      schemaVersion: '1.0.0',
      workspaceId,
      updatedAt: nowIso,
      activeSpec: starterSpec,
      history: [
        {
          id: `hist-${randomUUID().slice(0, 8)}`,
          timestamp: nowIso,
          actor: 'studio-bootstrap',
          channel: 'system',
          action: 'workspace-initialized',
          summary: `Initialized Studio workspace with ${starterSpec.name} (${starterSpec.tokens.length} tokens, ${starterSpec.components.length} components).`,
          changedPaths: ['activeSpec'],
        },
      ],
      undoStack: [],
      projects: [],
      specOrigin: null,
      lastFeedback: null,
      lastGeneratedBundle: null,
      preferences: [
        {
          id: 'pref_personal_0001',
          scope: 'personal',
          ownerId: 'studio-user',
          key: 'avoid-generic-purple-gradients',
          value: true,
          polarity: 'avoid',
          category: 'visual',
          confidential: false,
          rationale: 'Prefer crisp intentional brand palettes over default AI gradients (Q18/Q31).',
          tags: ['originality', 'color'],
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: 'pref_project_0001',
          scope: 'project',
          ownerId: workspaceId,
          key: 'accessibility-floor',
          value: 'WCAG-AA',
          polarity: 'rule',
          category: 'general',
          confidential: false,
          rationale: 'Maintain mandatory WCAG AA contrast across all variants (Q30).',
          tags: ['a11y'],
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      figmaPolicy: {
        ...DEFAULT_RESTRICTIVE_FIGMA_POLICY,
        allowedFileKeys: [...DEFAULT_RESTRICTIVE_FIGMA_POLICY.allowedFileKeys],
        allowedOperations: [...DEFAULT_RESTRICTIVE_FIGMA_POLICY.allowedOperations],
      },
      figmaConflicts: [],
      lastFigmaSync: null,
      customExtensions: [],
      lastAiAudit: null,
      approvalReports: [],
      telemetryEvents: [],
      cohortSnapshots: createInitialCohortSnapshots(),
      externalOptIn: {
        projectId: 'consumer-app',
        designSystemId: starterSpec.id,
        enabled: false,
        dataDir: defaultExternalDir,
        permissions: { ...DEFAULT_EXTERNAL_PROJECT_PERMISSIONS },
        allowedPaths: ['src/components', 'src/styles'],
      },
    };
  }

  private loadOrInitializeState(): PersistedStudioState {
    if (existsSync(this.stateFilePath)) {
      try {
        const rawText = readFileSync(this.stateFilePath, 'utf8');
        this.lastWrittenHash = sha256(rawText);
        const parsed = JSON.parse(rawText) as Partial<PersistedStudioState>;
        const defaults = this.createDefaultState();
        return {
          ...defaults,
          ...parsed,
          activeSpec: parsed.activeSpec ?? defaults.activeSpec,
          history: Array.isArray(parsed.history) ? parsed.history : defaults.history,
          undoStack: Array.isArray(parsed.undoStack) ? parsed.undoStack : [],
          projects: Array.isArray(parsed.projects)
            ? parsed.projects.filter(
                (project) =>
                  project?.brief &&
                  project.id &&
                  project.directionVersions &&
                  [project.directions, project.feedback].every(Array.isArray),
              )
            : [],
          preferences: Array.isArray(parsed.preferences)
            ? parsed.preferences
            : defaults.preferences,
          figmaPolicy: parsed.figmaPolicy ?? defaults.figmaPolicy,
          figmaConflicts: Array.isArray(parsed.figmaConflicts) ? parsed.figmaConflicts : [],
          customExtensions: Array.isArray(parsed.customExtensions) ? parsed.customExtensions : [],
          approvalReports: Array.isArray(parsed.approvalReports) ? parsed.approvalReports : [],
          telemetryEvents: Array.isArray(parsed.telemetryEvents)
            ? parsed.telemetryEvents
            : defaults.telemetryEvents,
          cohortSnapshots: Array.isArray(parsed.cohortSnapshots)
            ? parsed.cohortSnapshots
            : defaults.cohortSnapshots,
          externalOptIn: parsed.externalOptIn ?? defaults.externalOptIn,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.recordLoadWarning(
          `Failed to load studio-state.json (${message}); reinitialized clean state.`,
        );
      }
    }
    // L8: Lazy persistence — do not create directories or write studio-state.json until a mutation occurs.
    return this.createDefaultState();
  }

  private syncSharedGovernanceStateFromDisk(): void {
    if (!existsSync(this.governanceStatePath)) return;
    try {
      const raw = JSON.parse(
        readFileSync(this.governanceStatePath, 'utf8'),
      ) as Partial<SharedPersistedGovernanceState>;
      if (raw.approvalReports && typeof raw.approvalReports === 'object') {
        const byId = new Map(this.state.approvalReports.map((r) => [r.id, r]));
        for (const [id, report] of Object.entries(raw.approvalReports)) {
          if (!report || typeof report !== 'object' || typeof report.id !== 'string') continue;
          const current = byId.get(id);
          if (!current) {
            byId.set(id, report);
            continue;
          }
          // H1: Never let an undecided report on disk clobber a decided report in memory.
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
            byId.set(id, report);
          }
        }
        this.state.approvalReports = [...byId.values()];
      }
      if (raw.humanApprovalTokens && typeof raw.humanApprovalTokens === 'object') {
        for (const [tokKey, rec] of Object.entries(raw.humanApprovalTokens)) {
          if (!rec || typeof rec !== 'object') continue;
          const normalized = normalizeSharedApprovalTokenRecord(
            tokKey,
            rec as unknown as Record<string, unknown>,
          );
          if (!normalized) continue;
          const current = this.humanApprovalTokens.get(normalized.tokenHash);
          if (!current) {
            this.humanApprovalTokens.set(normalized.tokenHash, normalized);
          } else if (normalized.usedAt !== null && current.usedAt === null) {
            current.usedAt = normalized.usedAt;
          }
        }
      }
      if (raw.humanPublishTokens && typeof raw.humanPublishTokens === 'object') {
        for (const [tokKey, rec] of Object.entries(raw.humanPublishTokens)) {
          if (!rec || typeof rec !== 'object') continue;
          const normalized = normalizeSharedPublishTokenRecord(
            tokKey,
            rec as unknown as Record<string, unknown>,
          );
          if (!normalized) continue;
          const current = this.humanPublishTokens.get(normalized.tokenHash);
          if (!current) {
            this.humanPublishTokens.set(normalized.tokenHash, normalized);
          } else if ((normalized.used || normalized.usedAt !== null) && !current.used) {
            current.used = true;
            current.usedAt = normalized.usedAt ?? Date.now();
          }
        }
      }
    } catch {
      // Ignore malformed shared governance-state.json on best-effort read
    }
  }

  private persistSharedGovernanceState(): void {
    this.syncSharedGovernanceStateFromDisk();
    mkdirSync(path.dirname(this.governanceStatePath), { recursive: true });
    const payload: SharedPersistedGovernanceState = {
      schemaVersion: '1.0.0',
      updatedAt: new Date().toISOString(),
      approvalReports: Object.fromEntries(this.state.approvalReports.map((r) => [r.id, r])),
      humanApprovalTokens: Object.fromEntries(this.humanApprovalTokens.entries()),
      humanPublishTokens: Object.fromEntries(this.humanPublishTokens.entries()),
    };
    const serialized = `${JSON.stringify(payload, null, 2)}\n`;
    const tmpPath = `${this.governanceStatePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(tmpPath, 0o600);
    } catch {
      // Best-effort POSIX chmod
    }
    renameSync(tmpPath, this.governanceStatePath);
    try {
      chmodSync(this.governanceStatePath, 0o600);
    } catch {
      // Best-effort POSIX chmod
    }
  }

  private writeStateAtomic(nextState: PersistedStudioState): void {
    mkdirSync(this.stateDir, { recursive: true });
    const serialized = `${JSON.stringify(nextState, null, 2)}\n`;
    this.lastWrittenHash = sha256(serialized);
    const tmpPath = `${this.stateFilePath}.${process.pid}.${Date.now()}.tmp`;
    // M13 M7: Write studio-state.json strictly with owner-only mode 0o600
    writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(tmpPath, 0o600);
    } catch {
      // Best-effort POSIX chmod
    }
    renameSync(tmpPath, this.stateFilePath);
    try {
      chmodSync(this.stateFilePath, 0o600);
    } catch {
      // Best-effort POSIX chmod
    }
    if (!this.watcher) {
      this.startWatchingExternalChanges();
    }
  }

  private persist(eventType: string, payload: Record<string, unknown> = {}): void {
    this.state.updatedAt = new Date().toISOString();
    this.writeStateAtomic(this.state);
    this.emit({
      type: eventType,
      timestamp: this.state.updatedAt,
      payload,
    });
  }

  private startWatchingExternalChanges(): void {
    if (!existsSync(this.stateDir)) return;
    try {
      this.watcher = watch(this.stateDir, (_eventType, filename) => {
        if (filename && filename !== path.basename(this.stateFilePath)) return;
        if (this.watchTimer) clearTimeout(this.watchTimer);
        this.watchTimer = setTimeout(() => {
          this.reloadFromDiskIfChanged();
        }, 60);
      });
    } catch {
      // Watcher is best-effort on platforms with restricted FS watching
      this.watcher = null;
    }
  }

  reloadFromDiskIfChanged(): boolean {
    if (!existsSync(this.stateFilePath)) return false;
    try {
      const rawText = readFileSync(this.stateFilePath, 'utf8');
      const currentHash = sha256(rawText);
      if (currentHash === this.lastWrittenHash) return false;
      const parsed = JSON.parse(rawText) as Partial<PersistedStudioState>;
      if (!parsed.activeSpec) return false;
      this.lastWrittenHash = currentHash;
      this.state = {
        ...this.state,
        ...parsed,
        activeSpec: parsed.activeSpec,
      };
      this.hydrateDualScope();
      this.graphStore = this.buildHydratedGraphStore();
      if (this.unsubscribeLiveWatcher) {
        this.unsubscribeLiveWatcher();
        this.unsubscribeLiveWatcher = null;
      }
      this.liveWatcher.stop();
      this.liveWatcher = this.createLiveWatcher();
      this.emit({
        type: 'ssot-reloaded',
        timestamp: new Date().toISOString(),
        payload: {
          systemId: this.state.activeSpec.id,
          version: this.state.activeSpec.version,
          updatedAt: this.state.updatedAt,
        },
      });
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.recordLoadWarning(`Failed to reload studio-state.json (${message}).`);
      return false;
    }
  }

  close(): void {
    if (this.watchTimer) {
      clearTimeout(this.watchTimer);
      this.watchTimer = null;
    }
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    if (this.unsubscribeLiveWatcher) {
      this.unsubscribeLiveWatcher();
      this.unsubscribeLiveWatcher = null;
    }
    this.liveWatcher.stop();
    this.listeners.clear();
  }

  subscribe(listener: (event: StudioSseEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: StudioSseEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore broken listener
      }
    }
  }

  private hydrateExtensions(): void {
    registerLineStarterWebAdapter(this.extensionRegistry);
    for (const ext of this.state.customExtensions) {
      try {
        this.registerExtensionInRegistry(ext);
      } catch {
        // Ignore duplicates on rehydrate
      }
    }
  }

  private registerExtensionInRegistry(record: StudioExtensionRecord): void {
    const base = {
      id: record.id,
      name: record.name,
      version: record.version,
      namespace: record.namespace,
      description: record.description,
    };
    switch (record.kind) {
      case 'type':
        this.extensionRegistry.registerType({
          ...base,
          category: 'component',
          schemaHints: { registeredFrom: 'studio' },
        });
        break;
      case 'style':
        this.extensionRegistry.registerStyle({
          ...base,
          styleFamily: String(record.details['styleFamily'] ?? 'custom'),
          defaultTokens: { 'radius.md': '10px' },
        });
        break;
      case 'validator':
        this.extensionRegistry.registerValidator({
          ...base,
          validate: () => [],
        });
        break;
      case 'exporter':
        this.extensionRegistry.registerExporter({
          ...base,
          targetFormat: String(record.details['targetFormat'] ?? 'json-tokens'),
          exportSpec: (envelope) => [
            {
              path: `${envelope.spec.id}.tokens.json`,
              content: JSON.stringify(envelope.spec.tokens, null, 2),
              mimeType: 'application/json',
            },
          ],
        });
        break;
      case 'consumer':
        this.extensionRegistry.registerConsumer({
          ...base,
          supportedPlatforms: Array.isArray(record.details['supportedPlatforms'])
            ? (record.details['supportedPlatforms'] as string[])
            : ['web'],
          validateConsumption: (envelope) => ({
            consumerId: record.id,
            specId: envelope.spec.id,
            specVersion: envelope.spec.version,
            compatible: true,
            issues: [],
          }),
        });
        break;
    }
  }

  private hydrateDualScope(): void {
    const optIn = this.state.externalOptIn;
    if (optIn && optIn.projectId && optIn.dataDir) {
      try {
        this.dualScopeManager.optInExternalProject(optIn);
      } catch {
        // Keep safe fallback if persisted dir overlaps
      }
    }
  }

  private recordLoadWarning(warning: string): void {
    if (!this.loadWarnings.includes(warning)) {
      this.loadWarnings.push(warning);
    }
  }

  getLoadWarnings(): string[] {
    const knowledgeWarnings = this.knowledgeService.load().warnings;
    return [...new Set([...this.loadWarnings, ...knowledgeWarnings])];
  }

  private buildHydratedGraphStore(): TripleGraphStore {
    let store = new TripleGraphStore({ version: '1.0.0' });
    const projectGraphPath = path.join(this.workspaceRoot, 'graph', 'project-graph.json');
    if (existsSync(projectGraphPath)) {
      try {
        store = TripleGraphStore.loadFromFile(projectGraphPath);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.recordLoadWarning(`Failed to load project-graph.json (${message}).`);
        store = new TripleGraphStore({ version: '1.0.0' });
      }
    }

    const knowledge = this.knowledgeService.load();
    if (knowledge.knowledgeGraph) {
      store.upsertNodes(knowledge.knowledgeGraph.nodes);
      store.addEdges(knowledge.knowledgeGraph.edges);
    }

    this.projectActiveSpecIntoGraph(store, this.state.activeSpec);
    return store;
  }

  private projectActiveSpecIntoGraph(store: TripleGraphStore, spec: DesignSystemSpec): void {
    // Clear previous design-system scope nodes before projecting live spec
    for (const node of store.listNodes({ scope: 'design-system' })) {
      store.removeNode(node.id);
    }

    const version = spec.version || '1.0.0';
    const sysSlug = slugify(spec.id || spec.name || 'active-system');
    const rootUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Specification',
      slug: sysSlug,
      version,
    });

    store.upsertNode({
      id: rootUrn,
      scope: 'design-system',
      kind: 'Specification',
      slug: sysSlug,
      version,
      title: `${spec.name} SSOT`,
      summary: spec.description ?? `Active design system specification for ${spec.name}.`,
      status: 'verified',
      tags: ['design-system', 'ssot', 'studio'],
      createdAt: this.state.updatedAt,
      updatedAt: this.state.updatedAt,
    });

    // Cross-link to interview Q23/Q24/Q28 if present in project scope
    for (const decisionSlug of ['Q23', 'Q24', 'Q28']) {
      const qUrn = formatGraphUrn({
        scope: 'project',
        kind: 'DesignDecision',
        slug: decisionSlug,
        version: '1',
      });
      if (store.hasNode(qUrn)) {
        store.addEdge({ source: rootUrn, relation: 'derives_from', target: qUrn });
      }
    }

    const tokenUrnByName = new Map<string, GraphUrn>();
    for (const token of spec.tokens) {
      const tSlug = `${sysSlug}.${slugify(token.name.replace(/\./g, '-'))}`;
      const tUrn = formatGraphUrn({
        scope: 'design-system',
        kind: 'DesignToken',
        slug: tSlug,
        version,
      });
      tokenUrnByName.set(token.name, tUrn);
      tokenUrnByName.set(token.id, tUrn);
      store.upsertNode({
        id: tUrn,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: token.name,
        version,
        title: `${token.name} = ${String(token.value)}`,
        summary: token.description ?? `${token.category} (${token.tier}) token`,
        status: 'verified',
        tags: ['token', token.category, token.tier],
        metadata: { value: token.value, category: token.category, tier: token.tier },
        updatedAt: this.state.updatedAt,
      });
      store.addEdge({ source: tUrn, relation: 'derives_from', target: rootUrn });
    }

    for (const comp of spec.components) {
      const entityKind = componentKindToEntityKind(comp.category);
      const cSlug = `${sysSlug}.${slugify(comp.id || comp.name)}`;
      const cUrn = formatGraphUrn({
        scope: 'design-system',
        kind: entityKind,
        slug: cSlug,
        version,
      });
      store.upsertNode({
        id: cUrn,
        scope: 'design-system',
        kind: entityKind,
        slug: comp.name,
        version,
        title: `${comp.name} (${comp.category})`,
        summary: comp.description,
        status: 'verified',
        tags: ['component', comp.category, ...(comp.category === 'template' ? ['screen'] : [])],
        metadata: {
          variants: comp.variants.map((v) => v.name),
          states: comp.states.map((s) => s.name),
          propsCount: comp.props.length,
        },
        updatedAt: this.state.updatedAt,
      });
      store.addEdge({ source: cUrn, relation: 'implements', target: rootUrn });

      for (const ref of comp.tokenRefs) {
        const refUrn = tokenUrnByName.get(ref);
        if (refUrn) {
          store.addEdge({ source: cUrn, relation: 'depends_on', target: refUrn });
        }
      }
    }

    for (const decision of spec.decisions) {
      const dSlug = `${sysSlug}.${slugify(decision.id)}`;
      const dUrn = formatGraphUrn({
        scope: 'design-system',
        kind: 'DesignDecision',
        slug: dSlug,
        version,
      });
      store.upsertNode({
        id: dUrn,
        scope: 'design-system',
        kind: 'DesignDecision',
        slug: decision.id,
        version,
        title: decision.title,
        summary: `${decision.purpose} Chosen: ${decision.chosen}`,
        status: decision.verificationStatus,
        tags: ['decision', 'rationale'],
        createdAt: decision.decidedAt,
        updatedAt: decision.updatedAt ?? decision.decidedAt,
      });
      store.addEdge({ source: dUrn, relation: 'derives_from', target: rootUrn });
    }

    const evidenceUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'VerificationEvidence',
      slug: `${sysSlug}.studio-ssot-check`,
      version,
    });
    store.upsertNode({
      id: evidenceUrn,
      scope: 'design-system',
      kind: 'VerificationEvidence',
      slug: `${sysSlug}.studio-ssot-check`,
      version,
      title: `Studio SSOT Verification (${spec.tokens.length} tokens, ${spec.components.length} components)`,
      summary: 'Active SSOT schema and token bindings verified by Studio workspace.',
      status: this.state.figmaConflicts.some((c) => c.status === 'unresolved')
        ? 'stale'
        : 'verified',
      tags: ['verification', 'studio'],
      updatedAt: this.state.updatedAt,
    });
    store.addEdge({ source: evidenceUrn, relation: 'verifies', target: rootUrn });
  }

  private pushHistory(entry: Omit<StudioHistoryEntry, 'id' | 'timestamp'>): StudioHistoryEntry {
    const record: StudioHistoryEntry = {
      id: `hist-${randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.state.history.unshift(record);
    if (this.state.history.length > MAX_HISTORY_ENTRIES) {
      this.state.history.length = MAX_HISTORY_ENTRIES;
    }
    return record;
  }

  private pushUndoSnapshot(label: string): void {
    this.state.undoStack.push({
      id: `undo-${randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      label,
      spec: deepClone(this.state.activeSpec),
      origin: this.state.specOrigin,
      feedback: snapshotFeedback(this.state.projects, this.state.specOrigin),
    });
    if (this.state.undoStack.length > MAX_UNDO_DEPTH) {
      this.state.undoStack.shift();
    }
  }

  private buildGraphSummary(): StudioGraphSummaryPayload {
    const explorer = getExplorerSummary(this.graphStore);
    const consistency = checkConsistency(this.graphStore);
    const allNodes = this.graphStore.listNodes();
    const allEdges = this.graphStore.listEdges();

    return {
      totalNodes: allNodes.length,
      totalEdges: allEdges.length,
      statusCounts: explorer.statusCounts,
      counts: explorer.counts,
      consistency: {
        releaseReady: consistency.verdict === 'pass',
        issueCount: consistency.issues.length,
        summary: `${consistency.verdict.toUpperCase()}: ${consistency.summary.totalIssues} issue(s) (${consistency.summary.blockingCount} blocking, ${consistency.summary.warningCount} warning).`,
      },
      nodes: allNodes.map((n) => ({
        id: n.id,
        scope: n.scope,
        kind: n.kind,
        slug: n.slug,
        version: n.version,
        title: n.title,
        summary: n.summary,
        status: n.status,
        tags: n.tags,
      })),
      edges: allEdges,
    };
  }

  private listAllExtensions(): StudioExtensionRecord[] {
    const builtIn: StudioExtensionRecord[] = [
      {
        id: 'line-starter-web-adapter:exporter',
        name: 'Line Starter Web Adapter Exporter',
        version: '1.0.0',
        kind: 'exporter',
        namespace: 'line-starter-web-adapter.export',
        description:
          'Built-in external web adapter exporting CSS variables and component manifests.',
        builtIn: true,
        details: { targetFormat: 'web-css-manifest', adapter: 'LineStarterWebAdapter' },
        registeredAt: '2026-12-06T00:00:00.000Z',
      },
      {
        id: 'line-starter-web-adapter:consumer',
        name: 'Line Starter Web Adapter Consumer',
        version: '1.0.0',
        kind: 'consumer',
        namespace: 'line-starter-web-adapter.consume',
        description:
          'Built-in external web adapter validating CommonSpec consumption on web targets.',
        builtIn: true,
        details: { supportedPlatforms: ['web'], adapter: 'LineStarterWebAdapter' },
        registeredAt: '2026-12-06T00:00:00.000Z',
      },
    ];
    return [...builtIn, ...this.state.customExtensions];
  }

  private loadCohortSnapshotsWithDisk(): CohortMetricsSnapshot[] {
    const tracker = new CohortMetricsTracker();
    const diskHistoryPath = path.join(
      this.governanceStateDir,
      'self-improvement',
      'cohort-history.json',
    );
    if (existsSync(diskHistoryPath)) {
      try {
        const diskTracker = CohortMetricsTracker.fromJSON(
          JSON.parse(readFileSync(diskHistoryPath, 'utf8')),
        );
        for (const snap of diskTracker.listSnapshots()) {
          tracker.recordSnapshot(snap);
        }
      } catch {
        // Ignore malformed cohort history on disk
      }
    }
    for (const snap of this.state.cohortSnapshots) {
      tracker.recordSnapshot(snap);
    }
    return tracker.listSnapshots();
  }

  recordCohortSnapshot(snapshot: CohortMetricsSnapshot): {
    snapshot: CohortMetricsSnapshot;
    cohortSnapshots: CohortMetricsSnapshot[];
    cohortComparison: CohortComparisonReport | null;
  } {
    const tracker = new CohortMetricsTracker();
    for (const existing of this.state.cohortSnapshots) {
      tracker.recordSnapshot(existing);
    }
    const recorded = tracker.recordSnapshot(snapshot);
    this.state.cohortSnapshots = tracker.listSnapshots();
    this.persist('cohort-snapshot-recorded', {
      taskSetId: recorded.taskSetId,
      version: recorded.version,
    });
    return {
      snapshot: recorded,
      cohortSnapshots: this.loadCohortSnapshotsWithDisk(),
      cohortComparison: this.computeCohortComparison(),
    };
  }

  private computeCohortComparison(): CohortComparisonReport | null {
    const ordered = this.loadCohortSnapshotsWithDisk();
    if (ordered.length < 2) return null;
    const latest = ordered[ordered.length - 1]!;
    const sameTaskSet = ordered.filter((s) => s.taskSetId === latest.taskSetId);
    if (sameTaskSet.length < 2) return null;
    return compareCohortMetrics(sameTaskSet[0]!, sameTaskSet[sameTaskSet.length - 1]!);
  }

  getBootstrapState(): StudioBootstrapPayload {
    this.syncSharedGovernanceStateFromDisk();
    const knowledge = this.knowledgeService.load();
    const redistributableCount = knowledge.catalog.sources.filter((s) => s.redistributable).length;
    const restrictedCount = knowledge.catalog.sources.length - redistributableCount;
    const cohortSnapshots = this.loadCohortSnapshotsWithDisk();
    const directionsProject = findDirectionsRecord(this.state.projects);
    const currentBrief = this.state.projects[0]?.brief;

    return {
      workspaceId: this.state.workspaceId,
      stateFilePath: this.stateFilePath,
      updatedAt: this.state.updatedAt,
      activeSpec: this.state.activeSpec,
      currentBrief: currentBrief
        ? {
            prompt: currentBrief.prompt,
            domain: currentBrief.domain,
            locale: currentBrief.locale,
            name: currentBrief.name,
          }
        : null,
      history: this.state.history,
      undoDepth: this.state.undoStack.length,
      directions: this.listProposedDirections(directionsProject),
      diversityReport: directionsProject?.diversityReport ?? null,
      lastRemix: directionsProject?.lastRemix ?? null,
      lastFeedback: this.state.lastFeedback,
      lastGeneratedBundle: this.state.lastGeneratedBundle,
      lastAntiSlopAudit: this.lastAntiSlopAudit,
      lastDesignMd: this.lastDesignMd,
      preferences: this.state.preferences,
      graph: this.buildGraphSummary(),
      knowledge: {
        knowledgeDir: knowledge.knowledgeDir,
        loadedFromDisk: knowledge.loadedFromDisk,
        version: knowledge.catalog.version,
        sourceCount: knowledge.catalog.sources.length,
        redistributableCount,
        restrictedCount,
        patternCount: knowledge.catalog.patterns.length,
        antiPatternCount: knowledge.catalog.antiPatterns.length,
        sources: knowledge.catalog.sources,
        customBenchmarks: knowledge.customBenchmarks,
        coreComponents: knowledge.comparisons?.coreComponents ?? [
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
        ],
      },
      figma: {
        policy: this.state.figmaPolicy,
        conflicts: this.state.figmaConflicts,
        lastSync: this.state.lastFigmaSync,
      },
      extensions: this.listAllExtensions(),
      lastAiAudit: this.state.lastAiAudit,
      approvals: {
        reports: this.state.approvalReports,
        cohortSnapshots,
        cohortComparison: this.computeCohortComparison(),
        externalOptIn: this.state.externalOptIn,
      },
      warnings: [...new Set([...this.loadWarnings, ...knowledge.warnings])],
    };
  }

  getStateSummary(): Record<string, unknown> {
    const knowledge = this.knowledgeService.load();
    const warnings = [...new Set([...this.loadWarnings, ...knowledge.warnings])];
    return {
      workspaceId: this.state.workspaceId,
      stateFilePath: this.stateFilePath,
      activeSystemId: this.state.activeSpec.id,
      activeSystemName: this.state.activeSpec.name,
      activeSystemVersion: this.state.activeSpec.version,
      tokenCount: this.state.activeSpec.tokens.length,
      componentCount: this.state.activeSpec.components.length,
      directionCount: this.listProposedDirections(findDirectionsRecord(this.state.projects)).length,
      undoDepth: this.state.undoStack.length,
      historyCount: this.state.history.length,
      graphNodes: this.graphStore.listNodes().length,
      graphEdges: this.graphStore.listEdges().length,
      knowledgeSources: knowledge.catalog.sources.length,
      approvalReports: this.state.approvalReports.length,
      figmaReadEnabled: this.state.figmaPolicy.readEnabled,
      figmaWriteEnabled: this.state.figmaPolicy.writeEnabled,
      figmaLiveSyncEnabled: this.state.figmaPolicy.liveSyncEnabled,
      externalOptInEnabled: this.state.externalOptIn.enabled,
      warnings,
      updatedAt: this.state.updatedAt,
    };
  }

  // --- Workflow 1: Generate 3 Directions / Remix / Emotional Feedback / Full System ---

  private listProposedDirections(project: StudioProject | undefined): DirectionCandidate[] {
    return (
      project?.directions.filter((direction) => direction.id !== project.lastRemix?.candidate.id) ??
      []
    );
  }

  private resolveProject(
    input: Pick<GenerateSystemInput, 'prompt' | 'domain' | 'locale' | 'brandName' | 'directionId'>,
  ): ResolvedProject<StudioProject> {
    const resolveBrief = (continued?: ProjectBrief): ProjectBrief => {
      const sameProject =
        !input.domain || input.domain === continued?.domain ? continued : undefined;
      const domain = input.domain ?? continued?.domain;
      const locale = input.locale ?? continued?.locale;
      const prompt =
        input.prompt?.trim() ||
        sameProject?.prompt ||
        `Design system for ${domain ?? 'fintech'} in ${locale ?? 'ko-KR'}`;
      const derivedBrief = finalizeInterviewToBrief(
        createInterviewSession(prompt, 'autonomous'),
        `proj-${this.state.workspaceId}`,
      );
      return {
        ...derivedBrief,
        domain: domain ?? derivedBrief.domain,
        locale: locale ?? derivedBrief.locale,
        // A label in a continued prompt does not override the project's name.
        name:
          input.brandName?.trim() ||
          (input.prompt?.trim() ? derivedBrief.name : undefined) ||
          sameProject?.name,
      };
    };
    const prompt = input.prompt?.trim();
    const inferred = prompt ? classifyInputSpecificity(prompt).signals : undefined;
    return resolveProject(this.state.projects, {
      inferred: { domain: inferred?.domain, locale: inferred?.locale },
      stated: { name: resolveBrief().name, domain: input.domain, locale: input.locale },
      statesBrief: Boolean(input.prompt?.trim() || input.domain || input.locale),
      directionId: input.directionId,
      resolveBrief,
    });
  }

  generateDirections(input: GenerateDirectionsInput): {
    session: ReturnType<typeof createInterviewSession>;
    brief: ProjectBrief;
    references: ReturnType<typeof parseReferences>;
    directions: DirectionCandidate[];
    diversity: DirectionDiversityReport;
  } {
    const prompt = input.prompt.trim();
    if (!prompt) {
      throw new Error('Prompt must be a non-empty string.');
    }

    const session = createInterviewSession(prompt, input.mode ?? 'guided');
    const resolved = this.resolveProject(input);
    const { brief } = resolved;
    const references = parseReferences(input.references ?? []);
    const directions = generateThreeDirections({ brief });
    const diversity = validateDirectionDiversity(directions);

    this.state.projects = commitProposal(this.state.projects, resolved, {
      directions,
      directionId: directions[0]!.id,
      diversityReport: diversity,
      lastRemix: null,
    });

    this.pushHistory({
      actor: 'studio-user',
      channel: 'studio',
      action: 'generate-directions',
      summary: `Generated ${directions.length} directions (${brief.domain} / ${brief.locale}); diversity valid=${diversity.valid}.`,
      changedPaths: ['directions'],
    });
    this.persist('directions-generated', {
      count: directions.length,
      domain: brief.domain,
      locale: brief.locale,
      diversityValid: diversity.valid,
    });

    return { session, brief, references, directions, diversity };
  }

  remix(input: GenerateRemixInput): RemixResult {
    const project = findDirectionsRecord(this.state.projects);
    const proposed = this.listProposedDirections(project);
    if (!project || proposed.length < 2) {
      throw new Error('Generate 3 directions first before remixing candidates.');
    }
    const result = remixDirections(proposed, input.selection);
    applyRemix(project, [...proposed, result.candidate], result.candidate.id);
    project.lastRemix = result;
    this.pushHistory({
      actor: 'studio-user',
      channel: 'studio',
      action: 'remix-directions',
      summary: `Remixed direction from ${input.selection.atmosphereFrom} (${result.conflictsDetected.length} conflict(s) reconciled).`,
      changedPaths: ['lastRemix'],
    });
    this.persist('directions-remixed', {
      remixedId: result.candidate.id,
      conflictsReconciled: result.conflictsDetected.length,
    });
    return result;
  }

  applyEmotionalFeedback(input: GenerateFeedbackInput): EmotionalFeedbackInterpretation {
    const feedback = input.feedback.trim();
    if (!feedback) {
      throw new Error('Feedback must be a non-empty string.');
    }
    this.pushUndoSnapshot(`Before emotional feedback: "${feedback.slice(0, 48)}"`);
    const previousSpec = this.state.activeSpec;
    const result = interpretEmotionalFeedback(feedback, previousSpec);
    this.state.activeSpec = result.updatedSpec;
    this.state.lastFeedback = result;
    this.projectActiveSpecIntoGraph(this.graphStore, this.state.activeSpec);

    const deltas = [
      ...result.tokenDeltas,
      ...result.layoutDeltas,
      ...result.motionDeltas,
      ...result.typographyDeltas,
    ];
    const deltaProps = deltas.map((d) => d.property);
    addFeedback(
      this.state.projects,
      this.state.specOrigin,
      result.updatedSpec.tokens.filter((token) => deltaProps.includes(token.name)),
      result.updatedSpec.decisions.slice(previousSpec.decisions.length),
    );

    this.pushHistory({
      actor: 'studio-user',
      channel: 'ai',
      action: 'emotional-feedback',
      summary: `Applied emotional feedback "${feedback}" (${deltaProps.length} delta(s): ${result.matchedCues.join(', ')}).`,
      changedPaths: deltaProps,
      before: Object.fromEntries(deltas.map((d) => [d.property, d.before])),
      after: Object.fromEntries(deltas.map((d) => [d.property, d.after])),
    });
    this.persist('feedback-applied', {
      feedback,
      matchedCues: result.matchedCues,
      deltaCount: deltaProps.length,
    });
    return result;
  }

  generateSystem(input: GenerateSystemInput): GeneratedBundleReport {
    const resolved = this.resolveProject(input);
    const { brief, direction: chosenDirection, feedback } = resolved;
    if (input.directionId && !chosenDirection) {
      throw new Error(
        `Direction "${input.directionId}" not found. Generate directions first or omit "directionId".`,
      );
    }

    const knowledge = this.knowledgeService.load();
    const safeSlug = [`${brief.domain}-${brief.locale}`, brief.name]
      .flatMap((part) => (part ? [slugify(part)] : []))
      .join('--');
    const outputDir = path.join(this.stateDir, 'generated', safeSlug);

    this.pushUndoSnapshot(`Before generating full system "${safeSlug}"`);

    const report = generateDesignSystemBundle(
      {
        brief,
        version: input.version ?? '1.0.0',
        scale: input.scale ?? 'standard',
        chosenDirection,
        knowledgeCatalog: knowledge.catalog,
        ...(feedback
          ? { tokenOverrides: feedback.tokens, extraDecisions: feedback.decisions }
          : {}),
      },
      outputDir,
    );

    this.state.activeSpec = report.spec;
    this.state.projects = commitGeneration(this.state.projects, resolved, {
      diversityReport: null,
      lastRemix: null,
    });
    this.state.specOrigin = originOf(this.state.projects[0]!, chosenDirection?.id ?? null);
    this.state.lastGeneratedBundle = {
      outputDir: report.outputDir,
      systemId: report.spec.id,
      systemName: report.spec.name,
      version: report.spec.version,
      writtenFiles: report.writtenFiles,
      generatedAt: new Date().toISOString(),
    };
    const designMdPath = path.join(report.outputDir, 'DESIGN.md');
    if (existsSync(designMdPath)) {
      this.lastDesignMd = readFileSync(designMdPath, 'utf8');
    }
    const auditJsonPath = path.join(report.outputDir, 'spec', 'anti-slop-audit.json');
    if (existsSync(auditJsonPath)) {
      try {
        this.lastAntiSlopAudit = JSON.parse(
          readFileSync(auditJsonPath, 'utf8'),
        ) as AntiSlopAuditReport;
      } catch {
        // Ignore corrupt optional audit file
      }
    }
    this.state.externalOptIn = {
      ...this.state.externalOptIn,
      designSystemId: report.spec.id,
    };

    this.projectActiveSpecIntoGraph(this.graphStore, this.state.activeSpec);

    this.pushHistory({
      actor: 'studio-generator',
      channel: 'ai',
      action: 'generate-system',
      summary: `Generated full design system "${report.spec.name}" (${report.spec.tokens.length} tokens, ${report.spec.components.length} components, ${report.writtenFiles.length} files).`,
      changedPaths: ['activeSpec', 'lastGeneratedBundle'],
    });
    this.persist('system-generated', {
      systemId: report.spec.id,
      systemName: report.spec.name,
      outputDir: report.outputDir,
      writtenFilesCount: report.writtenFiles.length,
    });

    return report;
  }

  // --- Workflow 2 & 3: Direct SSOT Edits & Undo (Q24) ---

  editSsot(input: SsotEditInput): {
    spec: DesignSystemSpec;
    historyEntry: StudioHistoryEntry;
    undoDepth: number;
  } {
    const hasTokens = Array.isArray(input.tokens) && input.tokens.length > 0;
    const hasCompUpdate = Boolean(input.componentUpdate);
    const hasAddComp = Boolean(input.addComponent);
    if (!hasTokens && !hasCompUpdate && !hasAddComp) {
      throw new Error(
        'SSOT edit requires at least one token update, component update, or new component.',
      );
    }

    const beforeMap: Record<string, unknown> = {};
    const afterMap: Record<string, unknown> = {};
    const changedPaths: string[] = [];

    this.pushUndoSnapshot(input.reason ?? 'Direct Studio SSOT edit');

    const nextTokens = this.state.activeSpec.tokens.map((t) => ({ ...t }));
    if (hasTokens && input.tokens) {
      for (const patch of input.tokens) {
        if (!patch.name || !patch.name.trim()) {
          throw new Error('Token edit requires a non-empty token name.');
        }
        const idx = nextTokens.findIndex((t) => t.name === patch.name || t.id === patch.name);
        if (idx >= 0) {
          const existing = nextTokens[idx]!;
          beforeMap[`tokens.${existing.name}`] = existing.value;
          afterMap[`tokens.${existing.name}`] = patch.value;
          nextTokens[idx] = {
            ...existing,
            value: patch.value,
            description: patch.description ?? existing.description,
          };
          changedPaths.push(`tokens.${existing.name}`);
        } else {
          const newToken: TokenEntry = {
            id: patch.id ?? patch.name,
            name: patch.name,
            category: patch.category ?? 'custom',
            tier: patch.tier ?? 'semantic',
            value: patch.value,
            description: patch.description,
          };
          beforeMap[`tokens.${newToken.name}`] = undefined;
          afterMap[`tokens.${newToken.name}`] = newToken.value;
          nextTokens.push(newToken);
          changedPaths.push(`tokens.${newToken.name}`);
        }
      }
    }

    const nextComponents = this.state.activeSpec.components.map((c) => deepClone(c));
    if (input.componentUpdate) {
      const upd = input.componentUpdate;
      const comp = nextComponents.find((c) => c.id === upd.id || c.name === upd.id);
      if (!comp) {
        throw new Error(`Component "${upd.id}" not found in active design system.`);
      }
      if (upd.description !== undefined) {
        beforeMap[`components.${comp.id}.description`] = comp.description;
        comp.description = upd.description;
        afterMap[`components.${comp.id}.description`] = upd.description;
        changedPaths.push(`components.${comp.id}.description`);
      }
      if (upd.addVariant) {
        const existingVar = comp.variants.find((v) => v.name === upd.addVariant!.name);
        beforeMap[`components.${comp.id}.variants.${upd.addVariant.name}`] = existingVar?.values;
        if (existingVar) {
          existingVar.values = [...new Set([...existingVar.values, ...upd.addVariant.values])];
          if (upd.addVariant.defaultValue) existingVar.defaultValue = upd.addVariant.defaultValue;
        } else {
          comp.variants.push({
            name: upd.addVariant.name,
            values: [...upd.addVariant.values],
            defaultValue: upd.addVariant.defaultValue ?? upd.addVariant.values[0],
          });
        }
        afterMap[`components.${comp.id}.variants.${upd.addVariant.name}`] = upd.addVariant.values;
        changedPaths.push(`components.${comp.id}.variants.${upd.addVariant.name}`);
      }
      if (upd.updateProp) {
        const existingProp = comp.props.find((p) => p.name === upd.updateProp!.name);
        beforeMap[`components.${comp.id}.props.${upd.updateProp.name}`] =
          existingProp?.defaultValue;
        if (existingProp) {
          if (upd.updateProp.type !== undefined) existingProp.type = upd.updateProp.type;
          if (upd.updateProp.defaultValue !== undefined)
            existingProp.defaultValue = upd.updateProp.defaultValue;
          if (upd.updateProp.required !== undefined)
            existingProp.required = upd.updateProp.required;
          if (upd.updateProp.description !== undefined)
            existingProp.description = upd.updateProp.description;
        } else {
          comp.props.push({
            name: upd.updateProp.name,
            type: upd.updateProp.type ?? 'string',
            defaultValue: upd.updateProp.defaultValue,
            required: upd.updateProp.required ?? false,
            description: upd.updateProp.description,
          });
        }
        afterMap[`components.${comp.id}.props.${upd.updateProp.name}`] =
          upd.updateProp.defaultValue;
        changedPaths.push(`components.${comp.id}.props.${upd.updateProp.name}`);
      }
      if (upd.updateState) {
        const existingState = comp.states.find((s) => s.name === upd.updateState!.name);
        beforeMap[`components.${comp.id}.states.${upd.updateState.name}`] =
          existingState?.description;
        if (existingState) {
          if (upd.updateState.description !== undefined) {
            existingState.description = upd.updateState.description;
          }
          if (upd.updateState.tokenOverrides) {
            existingState.tokenOverrides = {
              ...(existingState.tokenOverrides ?? {}),
              ...upd.updateState.tokenOverrides,
            };
          }
        } else {
          comp.states.push({
            name: upd.updateState.name,
            description: upd.updateState.description,
            tokenOverrides: upd.updateState.tokenOverrides,
          });
        }
        afterMap[`components.${comp.id}.states.${upd.updateState.name}`] =
          upd.updateState.description ?? 'updated';
        changedPaths.push(`components.${comp.id}.states.${upd.updateState.name}`);
      }
    }

    if (input.addComponent) {
      const existsIdx = nextComponents.findIndex((c) => c.id === input.addComponent!.id);
      if (existsIdx >= 0) {
        nextComponents[existsIdx] = deepClone(input.addComponent);
      } else {
        nextComponents.push(deepClone(input.addComponent));
      }
      changedPaths.push(`components.${input.addComponent.id}`);
      afterMap[`components.${input.addComponent.id}`] = input.addComponent.name;
    }

    const nowIso = new Date().toISOString();
    const decision: DecisionRationale = {
      id: `decision-studio-edit-${this.state.activeSpec.decisions.length + 1}`,
      title: input.reason ?? `Studio direct edit (${changedPaths.slice(0, 3).join(', ')})`,
      purpose: 'Apply direct authoring adjustment from Design System Studio into shared SSOT.',
      chosen: JSON.stringify(afterMap),
      alternatives: [
        { option: 'Keep previous value', rejectedReason: 'Superseded by direct Studio edit.' },
      ],
      impact: changedPaths,
      verificationStatus: 'verified',
      decidedAt: nowIso,
      author: input.actor ?? 'studio-user',
    };

    this.state.activeSpec = {
      ...this.state.activeSpec,
      tokens: nextTokens,
      components: nextComponents,
      decisions: [...this.state.activeSpec.decisions, decision],
    };

    this.projectActiveSpecIntoGraph(this.graphStore, this.state.activeSpec);

    const historyEntry = this.pushHistory({
      actor: input.actor ?? 'studio-user',
      channel: input.channel ?? 'studio',
      action: 'ssot-edit',
      summary: input.reason ?? `Updated ${changedPaths.join(', ')}`,
      changedPaths,
      before: beforeMap,
      after: afterMap,
    });

    this.persist('ssot-edited', {
      changedPaths,
      undoDepth: this.state.undoStack.length,
    });

    return {
      spec: this.state.activeSpec,
      historyEntry,
      undoDepth: this.state.undoStack.length,
    };
  }

  undoSsot(): {
    spec: DesignSystemSpec;
    restoredLabel: string;
    undoDepth: number;
  } {
    const snapshot = this.state.undoStack.pop();
    if (!snapshot) {
      throw new Error('No undo snapshots available.');
    }

    this.state.activeSpec = snapshot.spec;
    this.state.specOrigin = snapshot.origin ?? null;
    restoreFeedback(this.state.projects, snapshot.origin, snapshot.feedback);
    this.projectActiveSpecIntoGraph(this.graphStore, this.state.activeSpec);

    this.pushHistory({
      actor: 'studio-user',
      channel: 'studio',
      action: 'ssot-undo',
      summary: `Reverted SSOT (${snapshot.label}).`,
      changedPaths: ['activeSpec'],
    });
    this.persist('ssot-undone', {
      restoredLabel: snapshot.label,
      undoDepth: this.state.undoStack.length,
    });

    return {
      spec: this.state.activeSpec,
      restoredLabel: snapshot.label,
      undoDepth: this.state.undoStack.length,
    };
  }

  // --- Workflow 4: Graph SSOT Explorer & Natural Language Query (Q56) ---

  queryGraph(input: { query?: string; status?: VerificationStatus | 'all' }): {
    summary: StudioGraphSummaryPayload;
    filteredNodes: StudioGraphSummaryPayload['nodes'];
    nlResult: NaturalLanguageQueryResult | null;
  } {
    const summary = this.buildGraphSummary();
    const filteredNodes =
      input.status && input.status !== 'all'
        ? filterNodesByStatus(this.graphStore, input.status).map((n) => ({
            id: n.id,
            scope: n.scope,
            kind: n.kind,
            slug: n.slug,
            version: n.version,
            title: n.title,
            summary: n.summary,
            status: n.status,
            tags: n.tags,
          }))
        : summary.nodes;

    let nlResult: NaturalLanguageQueryResult | null = null;
    if (input.query && input.query.trim()) {
      nlResult = queryNaturalLanguage(this.graphStore, input.query.trim(), {
        changeHistory: this.changeDetector.getHistory(),
      });
    }

    return { summary, filteredNodes, nlResult };
  }

  getGraphNode(urnString: string): {
    details: GraphNodeDetails;
    impact: ReturnType<typeof analyzeImpact>;
  } | null {
    if (!isGraphUrn(urnString)) return null;
    const details = getNodeDetails(this.graphStore, urnString, this.changeDetector.getHistory());
    if (!details) return null;
    return {
      details,
      impact: details.impact,
    };
  }

  // --- Workflow 5: Benchmarks & Knowledge (Q40-Q45) ---

  getBenchmarks(): LoadedKnowledgeBundle {
    return this.knowledgeService.load();
  }

  registerBenchmark(input: RegisterBenchmarkInput): {
    entry: CustomBenchmarkEntry;
    customBenchmarks: CustomBenchmarkEntry[];
  } {
    const entry = this.knowledgeService.registerCustomBenchmark(input);
    const customBenchmarks = this.knowledgeService.listCustomBenchmarks();
    this.pushHistory({
      actor: 'studio-user',
      channel: 'studio',
      action: 'benchmark-registered',
      summary: `Registered custom benchmark "${entry.name}" (${entry.sourceKind}, visibility=${entry.visibility}).`,
      changedPaths: [`benchmarks.${entry.id}`],
    });
    this.persist('benchmark-registered', {
      id: entry.id,
      visibility: entry.visibility,
      redistributable: entry.redistributable,
    });
    return { entry, customBenchmarks };
  }

  // --- Workflow 6: Figma Flow, Extensions & AI Consumer Audit (Q9, Q26, Q28) ---

  updateFigmaPermissions(patch: Partial<FigmaPermissionPolicy>): FigmaPermissionPolicy {
    const readEnabled = patch.readEnabled ?? this.state.figmaPolicy.readEnabled;
    const writeEnabled = patch.writeEnabled ?? this.state.figmaPolicy.writeEnabled;
    const liveSyncEnabled = patch.liveSyncEnabled ?? this.state.figmaPolicy.liveSyncEnabled;

    const allowedOps = new Set<FigmaOperation>(patch.allowedOperations ?? []);
    if (!patch.allowedOperations) {
      if (readEnabled) {
        allowedOps.add('read');
        allowedOps.add('inspect');
      }
      if (liveSyncEnabled) {
        allowedOps.add('live-sync');
      }
      if (writeEnabled) {
        allowedOps.add('build-plan');
        allowedOps.add('write');
        allowedOps.add('apply');
      }
    }

    const allowedFileKeys =
      patch.allowedFileKeys !== undefined
        ? [...patch.allowedFileKeys]
        : readEnabled || writeEnabled || liveSyncEnabled
          ? this.state.figmaPolicy.allowedFileKeys.length > 0
            ? [...this.state.figmaPolicy.allowedFileKeys]
            : [DEFAULT_FIGMA_FILE_KEY]
          : [];

    this.state.figmaPolicy = {
      readEnabled,
      writeEnabled,
      liveSyncEnabled,
      allowedFileKeys,
      allowedOperations: [...allowedOps],
      includeTextOptIn: patch.includeTextOptIn ?? this.state.figmaPolicy.includeTextOptIn ?? false,
    };

    this.pushHistory({
      actor: 'studio-user',
      channel: 'figma',
      action: 'figma-permissions-updated',
      summary: `Updated Figma Flow permissions (read=${readEnabled}, write=${writeEnabled}, liveSync=${liveSyncEnabled}).`,
      changedPaths: ['figmaPolicy'],
    });
    this.persist('figma-permissions-updated', {
      readEnabled,
      writeEnabled,
      liveSyncEnabled,
    });
    return this.state.figmaPolicy;
  }

  syncFigma(input: FigmaSyncRequestInput): Record<string, unknown> {
    const fileKey =
      input.fileKey?.trim() || this.state.figmaPolicy.allowedFileKeys[0] || DEFAULT_FIGMA_FILE_KEY;
    const pageId = input.pageId?.trim() || DEFAULT_FIGMA_PAGE_ID;
    const mode = input.mode ?? 'live-sync';
    const nowIso = new Date().toISOString();

    if (mode === 'write-plan') {
      const plan = buildNativeEditPlan(this.state.activeSpec, {
        policy: this.state.figmaPolicy,
        fileKey,
        pageId,
        expectedRevision: `rev-${Date.now()}`,
        generatedAt: nowIso,
      });
      this.state.lastFigmaSync = {
        timestamp: nowIso,
        fileKey,
        pageId,
        mode: 'write-plan',
        reviewRequired: false,
        reviewReasons: [],
        autoMergedCount: 0,
        conflictCount: 0,
        witnessedPropertyPaths: [],
        tokenUpdateCount: plan.token_updates.length,
      };
      this.pushHistory({
        actor: 'figma-flow',
        channel: 'figma',
        action: 'figma-write-plan',
        summary: `Generated Figma Flow native edit plan (${plan.token_updates.length} tokens) for ${fileKey}.`,
        changedPaths: ['lastFigmaSync'],
      });
      this.persist('figma-synced', { mode: 'write-plan', tokenUpdates: plan.token_updates.length });
      return { mode: 'write-plan', plan, lastSync: this.state.lastFigmaSync };
    }

    const propertyPath = input.propertyPath?.trim() || 'tokens.radius.md';
    const figmaValue = input.figmaValue ?? '16px';
    const nodeId = '12:34';
    const fieldName = propertyPath.includes('color') ? 'fills' : 'cornerRadius';
    const batch: LiveChangeSyncBatch = {
      file_key: fileKey,
      page_id: pageId,
      cursor: `cursor-${Date.now()}`,
      epoch: 'epoch-studio-1',
      gap: false,
      listener_status: 'active',
      events: [
        {
          type: 'nodechange',
          node_id: nodeId,
          change_kind: 'PROPERTY_CHANGE',
          properties: input.includeCharacters ? [fieldName, 'characters'] : [fieldName],
          sequence: 1,
          origin: 'user',
          timestamp: nowIso,
        },
      ],
      details: [
        {
          node_id: nodeId,
          fields: {
            [fieldName]: figmaValue,
          },
        },
      ],
      graph_preview: {
        property_mapping: {
          [`${nodeId}:${fieldName}`]: propertyPath,
        },
      },
    };

    const concurrentProposals: PropertyEditProposal[] = [];
    if (input.simulateConflict || input.codeValue !== undefined) {
      concurrentProposals.push({
        propertyPath,
        change: {
          actor: 'code-developer',
          channel: 'code',
          value: input.codeValue ?? '8px',
          rationale: 'Concurrent code PR adjusted border radius for compact density.',
          timestamp: nowIso,
        },
      });
    }

    const result = ingestLiveChangeSync(batch, this.state.activeSpec, {
      policy: this.state.figmaPolicy,
      actor: 'figma-designer',
      timestamp: nowIso,
      concurrentProposals,
      graphStore: this.graphStore,
      changeDetector: this.changeDetector,
    });

    if (result.mergeResult.autoMerged.length > 0) {
      this.pushUndoSnapshot(`Before Figma live-sync on ${propertyPath}`);
      this.state.activeSpec = result.updatedSpec;
      this.projectActiveSpecIntoGraph(this.graphStore, this.state.activeSpec);
    }

    if (result.mergeResult.conflicts.length > 0) {
      const existingById = new Map(this.state.figmaConflicts.map((c) => [c.id, c]));
      for (const conflict of result.mergeResult.conflicts) {
        const uniqueConflict: MergeConflict = existingById.has(conflict.id)
          ? { ...conflict, id: `${conflict.id}_${Date.now().toString(36)}` }
          : conflict;
        existingById.set(uniqueConflict.id, uniqueConflict);
      }
      this.state.figmaConflicts = [...existingById.values()];
    }

    this.state.lastFigmaSync = {
      timestamp: nowIso,
      fileKey,
      pageId,
      mode: 'live-sync',
      reviewRequired: result.reviewRequired,
      reviewReasons: result.reviewReasons,
      autoMergedCount: result.mergeResult.autoMerged.length,
      conflictCount: result.mergeResult.conflicts.length,
      witnessedPropertyPaths: result.witnessedPropertyPaths,
    };

    this.pushHistory({
      actor: 'figma-flow',
      channel: 'figma',
      action: 'figma-live-sync',
      summary: `Figma live-sync on ${propertyPath}: ${result.mergeResult.autoMerged.length} auto-merged, ${result.mergeResult.conflicts.length} conflict(s).`,
      changedPaths: [propertyPath],
    });
    this.persist('figma-synced', {
      mode: 'live-sync',
      autoMergedCount: result.mergeResult.autoMerged.length,
      conflictCount: result.mergeResult.conflicts.length,
    });

    return {
      mode: 'live-sync',
      ingestResult: result,
      conflicts: this.state.figmaConflicts,
      lastSync: this.state.lastFigmaSync,
      activeSpec: this.state.activeSpec,
    };
  }

  resolveFigmaConflict(input: FigmaResolveRequestInput): {
    conflicts: MergeConflict[];
    activeSpec: DesignSystemSpec;
  } {
    const baseProperties = extractSpecPropertyMap(this.state.activeSpec);
    const mergeSnapshot: SsotMergeResult = {
      status: this.state.figmaConflicts.some((c) => c.status === 'unresolved')
        ? 'conflicts'
        : 'merged',
      mergedProperties: baseProperties,
      autoMerged: [],
      conflicts: this.state.figmaConflicts,
    };

    const resolved = resolveMergeConflict(mergeSnapshot, input.conflictId, {
      chosenValue: input.chosenValue,
      chosenActor: input.chosenActor ?? 'studio-user',
      rationale: input.rationale ?? 'Resolved via Design System Studio conflict inspector.',
    });

    this.pushUndoSnapshot(`Before resolving Figma conflict ${input.conflictId}`);
    this.state.figmaConflicts = resolved.conflicts;
    this.state.activeSpec = applyMergedPropertiesToSpec(
      this.state.activeSpec,
      resolved.mergedProperties,
    );
    this.projectActiveSpecIntoGraph(this.graphStore, this.state.activeSpec);

    this.pushHistory({
      actor: input.chosenActor ?? 'studio-user',
      channel: 'figma',
      action: 'figma-conflict-resolved',
      summary: `Resolved Figma conflict ${input.conflictId} with value ${JSON.stringify(input.chosenValue)}.`,
      changedPaths: [input.conflictId],
    });
    this.persist('figma-conflict-resolved', {
      conflictId: input.conflictId,
      chosenValue: input.chosenValue,
    });

    return {
      conflicts: this.state.figmaConflicts,
      activeSpec: this.state.activeSpec,
    };
  }

  registerExtension(input: RegisterExtensionInput): {
    extension: StudioExtensionRecord;
    extensions: StudioExtensionRecord[];
  } {
    if (!input.id?.trim() || !input.name?.trim()) {
      throw new Error('Extension id and name are required.');
    }
    const record: StudioExtensionRecord = {
      id: input.id.trim(),
      name: input.name.trim(),
      version: input.version?.trim() || '1.0.0',
      kind: input.kind,
      namespace: input.namespace?.trim() || undefined,
      description:
        input.description?.trim() || `Custom ${input.kind} extension registered in Studio.`,
      builtIn: false,
      details: {
        ...(input.styleFamily ? { styleFamily: input.styleFamily } : {}),
        ...(input.targetFormat ? { targetFormat: input.targetFormat } : {}),
        ...(input.supportedPlatforms ? { supportedPlatforms: input.supportedPlatforms } : {}),
      },
      registeredAt: new Date().toISOString(),
    };

    this.registerExtensionInRegistry(record);
    this.state.customExtensions.push(record);

    this.pushHistory({
      actor: 'studio-user',
      channel: 'studio',
      action: 'extension-registered',
      summary: `Registered ${record.kind} extension "${record.name}" (${record.id}@${record.version}).`,
      changedPaths: [`extensions.${record.id}`],
    });
    this.persist('extension-registered', {
      id: record.id,
      kind: record.kind,
    });

    return { extension: record, extensions: this.listAllExtensions() };
  }

  runAiAudit(input: AiAuditRequestInput): {
    report: AiViolationAuditReport;
    envelopeChecksum: string;
  } {
    const envelope = createCommonSpecEnvelope(this.state.activeSpec);
    const hasExplicitUsage =
      input.usedComponentIds !== undefined ||
      input.usedTokenRefs !== undefined ||
      input.inlineRawStyles !== undefined ||
      input.proposedNewComponents !== undefined;

    const usage = hasExplicitUsage
      ? {
          usedComponentIds: input.usedComponentIds ?? [],
          usedTokenRefs: input.usedTokenRefs ?? [],
          inlineRawStyles: input.inlineRawStyles ?? {},
          proposedNewComponents: input.proposedNewComponents ?? [],
        }
      : {
          usedComponentIds: [
            this.state.activeSpec.components[0]?.id ?? 'Button',
            'LegacyCustomCard',
          ],
          usedTokenRefs: [
            this.state.activeSpec.tokens[0]?.name ?? 'color.brand.primary',
            'color.legacy.purple',
          ],
          inlineRawStyles: {
            backgroundColor: '#7c3aed',
            borderRadius: '24px',
          },
          proposedNewComponents: [
            {
              name: 'PrimaryActionBtn',
              description: 'Clickable primary button trigger',
              props: ['label', 'disabled'],
            },
          ],
        };

    const report = auditForViolations(this.state.activeSpec, usage);
    this.state.lastAiAudit = report;

    this.pushHistory({
      actor: 'ai-consumer-auditor',
      channel: 'ai',
      action: 'ai-consumer-audit',
      summary: `AI consumer audit completed: compliant=${report.compliant} (${report.violations.length} violation(s)).`,
      changedPaths: ['lastAiAudit'],
    });
    this.persist('ai-audit-completed', {
      compliant: report.compliant,
      violationCount: report.violations.length,
    });

    return {
      report,
      envelopeChecksum: envelope.checksum,
    };
  }

  // --- Workflow 7: Self-Improvement Scan, Approval Decisions & Dual-Scope Opt-In (Q59-Q67) ---

  recordTelemetry(
    events:
      | (Omit<TelemetryEvent, 'id' | 'timestamp' | 'visibility'> & {
          id?: string;
          timestamp?: string;
          visibility?: TelemetryEvent['visibility'];
        })
      | ReadonlyArray<
          Omit<TelemetryEvent, 'id' | 'timestamp' | 'visibility'> & {
            id?: string;
            timestamp?: string;
            visibility?: TelemetryEvent['visibility'];
          }
        >,
  ): { recorded: number; totalEvents: number; events: TelemetryEvent[] } {
    const list = Array.isArray(events) ? events : [events];
    const nowIso = new Date().toISOString();
    const added: TelemetryEvent[] = [];
    for (const raw of list) {
      const normalized = sanitizeStudioTelemetryEvent(raw, nowIso);
      this.state.telemetryEvents.push(normalized);
      added.push(normalized);
    }
    if (added.length > 0) {
      this.persist('telemetry-recorded', {
        recorded: added.length,
        totalEvents: this.state.telemetryEvents.length,
      });
    }
    return {
      recorded: added.length,
      totalEvents: this.state.telemetryEvents.length,
      events: added,
    };
  }

  runSelfImprovementScan(input?: {
    trigger?: 'post-task' | 'on-change' | 'recurring-issue' | 'periodic' | 'release-prep';
    extraTelemetry?: Array<
      Omit<TelemetryEvent, 'id' | 'timestamp' | 'visibility'> & {
        id?: string;
        timestamp?: string;
        visibility?: TelemetryEvent['visibility'];
      }
    >;
  }): {
    loopResult: LoopRunResult;
    reports: ApprovalReport[];
    cohortComparison: CohortComparisonReport | null;
  } {
    if (input?.extraTelemetry !== undefined) {
      if (!Array.isArray(input.extraTelemetry)) {
        throw new Error('Field "extraTelemetry" must be an array of telemetry events.');
      }
      if (input.extraTelemetry.length > 0) {
        const nowIso = new Date().toISOString();
        const sanitizedExtra = input.extraTelemetry.map((raw) =>
          sanitizeStudioTelemetryEvent(raw, nowIso),
        );
        for (const evt of sanitizedExtra) {
          this.state.telemetryEvents.push(evt);
        }
      }
    }

    this.syncSharedGovernanceStateFromDisk();

    const loopResult = this.selfImprovementLoop.run({
      config: {
        trigger: input?.trigger ?? 'periodic',
        maxIterations: 4,
        maxBudgetUnits: 10,
        maxWallMs: 5000,
        stopOnNoNewEvidence: true,
      },
      telemetryEvents: this.state.telemetryEvents,
      failureStore: this.failureStore,
    });

    const incomingReports: ApprovalReport[] = [
      ...loopResult.defectsFound.map((d) => d.approvalReport),
      ...loopResult.featureCandidates
        .map((f) => f.approvalReport)
        .filter((r): r is ApprovalReport => r !== undefined),
    ];

    // H1: Deterministically merge reports without clobbering decided/reviewed reports
    const mergeResult = mergeScannedApprovalReports(this.state.approvalReports, incomingReports);
    this.state.approvalReports = [...mergeResult.merged.values()];

    this.pushHistory({
      actor: 'self-improvement-loop',
      channel: 'system',
      action: 'self-improvement-scan',
      summary: `Scanned ${this.state.telemetryEvents.length} telemetry events: ${loopResult.defectsFound.length} defect(s), ${loopResult.featureCandidates.length} feature candidate(s).`,
      changedPaths: ['approvalReports'],
    });
    this.persist('self-improvement-scanned', {
      defectsFound: loopResult.defectsFound.length,
      featureCandidates: loopResult.featureCandidates.length,
      totalReports: this.state.approvalReports.length,
    });
    if (mergeResult.addedOrUpdatedIds.length > 0) {
      this.persistSharedGovernanceState();
    }

    return {
      loopResult,
      reports: this.state.approvalReports,
      cohortComparison: this.computeCohortComparison(),
    };
  }

  issueHumanApprovalToken(input: { reportId: string; issuedTo: string; ttlMs?: number }): {
    token: string;
    reportId: string;
    contentHash: string;
    issuedTo: string;
    expiresAt: number;
  } {
    this.syncSharedGovernanceStateFromDisk();
    const reportId = input.reportId.trim();
    const issuedTo = input.issuedTo.trim();
    const existing = this.state.approvalReports.find((r) => r.id === reportId);
    if (!existing) {
      throw new Error(`Approval report "${reportId}" not found.`);
    }
    if (!issuedTo || isDisallowedPublishActor(issuedTo)) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Cannot issue human approval token to non-human/placeholder actor "${issuedTo}"; specify a real human operator name.`,
        existing.actors
          ? { ...existing.actors, approverId: issuedTo }
          : { proposerId: '', implementerId: '', evaluatorId: '', approverId: issuedTo },
      );
    }
    const ttlMs = clampHumanTokenTtlMs(input.ttlMs);
    const now = Date.now();
    const token = `hat_${randomBytes(24).toString('hex')}`;
    const tokenHash = sha256(token);
    const contentHash = computeReportContentHash(existing);
    const expiresAt = now + ttlMs;
    this.humanApprovalTokens.set(tokenHash, {
      tokenHash,
      reportId,
      contentHash,
      issuedTo,
      issuedAt: now,
      expiresAt,
      usedAt: null,
    });
    this.persistSharedGovernanceState();
    return { token, reportId, contentHash, issuedTo, expiresAt };
  }

  decideApprovalReport(input: SelfImprovementDecideInput & { humanApprovalToken?: string }): {
    report: ApprovalReport;
    reports: ApprovalReport[];
  } {
    this.syncSharedGovernanceStateFromDisk();
    const idx = this.state.approvalReports.findIndex((r) => r.id === input.reportId);
    if (idx < 0) {
      throw new Error(`Approval report "${input.reportId}" not found.`);
    }
    const existing = this.state.approvalReports[idx]!;
    const tok = (input.humanApprovalToken ?? '').trim();
    const allowedNext = VALID_APPROVAL_TRANSITIONS[existing.status];
    if (!tok && !allowedNext.includes(input.nextStatus)) {
      throw new InvalidApprovalTransitionError(
        existing.status,
        input.nextStatus,
        `Invalid approval report transition: "${existing.status}" -> "${input.nextStatus}". Allowed: ${
          allowedNext.length > 0 ? allowedNext.join(', ') : '(terminal state)'
        }.`,
      );
    }

    const decidedBy = (input.decidedBy ?? '').trim();
    if (!decidedBy || isDisallowedPublishActor(decidedBy)) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Non-human/placeholder actor "${decidedBy}" cannot transition approval report "${existing.id}"; specify an explicit human operator name.`,
        existing.actors
          ? { ...existing.actors, approverId: decidedBy }
          : { proposerId: '', implementerId: '', evaluatorId: '', approverId: decidedBy },
      );
    }

    // H1 + H7 + L3 + M13 M5b: humanApprovalToken (bound to reportId + contentHash + issuedTo) is MANDATORY
    // for ALL report status transitions ('approved', 'rejected', 'on_hold', 'discussing', 'needs_improvement', 'pending').
    const tokenHash = tok ? sha256(tok) : '';
    const record = tokenHash ? this.humanApprovalTokens.get(tokenHash) : undefined;
    const expectedContentHash = computeReportContentHash(existing);
    if (
      !tok ||
      !record ||
      record.usedAt !== null ||
      Date.now() > record.expiresAt ||
      record.reportId !== existing.id ||
      !record.contentHash ||
      record.contentHash !== expectedContentHash ||
      normalizeActorId(record.issuedTo) !== normalizeActorId(decidedBy)
    ) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Transitioning report "${existing.id}" to "${input.nextStatus}" requires a valid, unused, unexpired humanApprovalToken from /api/approvals/issue-token bound to reportId, contentHash, and decidedBy.`,
        existing.actors
          ? { ...existing.actors, approverId: decidedBy }
          : { proposerId: '', implementerId: '', evaluatorId: '', approverId: decidedBy },
      );
    }
    record.usedAt = Date.now();

    const updated = applyApprovalDecision(existing, {
      nextStatus: input.nextStatus,
      decidedBy,
      note: input.note,
      isHumanApprover: input.nextStatus === 'approved',
    });

    this.state.approvalReports[idx] = updated;

    this.pushHistory({
      actor: decidedBy,
      channel: 'studio',
      action: 'approval-decided',
      summary: `Approval report "${updated.title}" transitioned ${existing.status} -> ${updated.status}.`,
      changedPaths: [`approvalReports.${updated.id}`],
    });
    this.persist('approval-decided', {
      reportId: updated.id,
      status: updated.status,
    });
    this.persistSharedGovernanceState();

    return {
      report: updated,
      reports: this.state.approvalReports,
    };
  }

  updateExternalOptIn(input: ExternalOptInUpdateInput): ExternalProjectOptIn {
    // M8: Fail-closed Scope B opt-in validation matching MCP M8 invariants:
    // - require explicit non-empty human optedInBy (reject bots/LLMs/agents)
    // - reject permissions.autoApplyLowRisk === true
    // - canonicalize & confine dataDir (if supplied) and every allowedPaths entry inside workspaceRoot/stateDir
    const optedInBy = typeof input.optedInBy === 'string' ? input.optedInBy.trim() : '';
    if (!optedInBy || isDisallowedPublishActor(optedInBy)) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Studio Scope B external opt-in requires an explicit human "optedInBy" actor; rejected "${String(input.optedInBy ?? '')}" (Q61/Q67).`,
        { proposerId: '', implementerId: '', evaluatorId: '', approverId: optedInBy },
      );
    }
    if (input.permissions?.autoApplyLowRisk === true) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        'Studio Scope B external opt-in cannot set permissions.autoApplyLowRisk=true; auto-apply must remain false (Q61/Q67).',
        { proposerId: '', implementerId: '', evaluatorId: '', approverId: optedInBy },
      );
    }

    const canonicalWorkspaceRoot = canonicalizeStudioPath(this.workspaceRoot, {
      rejectProtectedSymlinkTargets: false,
    });
    const canonicalStateDir = canonicalizeStudioPath(this.stateDir, {
      rejectProtectedSymlinkTargets: false,
    });
    const confineOptInPath = (rawPath: string, label: string): string => {
      const trimmed = rawPath.trim();
      if (!trimmed) {
        throw new Error(
          `Studio Scope B external opt-in "${label}" entries must be non-empty strings.`,
        );
      }
      const candidate = path.resolve(this.workspaceRoot, trimmed);
      const canonical = canonicalizeStudioPath(candidate, {
        allowedCanonicalRoots: [canonicalWorkspaceRoot, canonicalStateDir],
        rawPath: trimmed,
        baseRoot: this.workspaceRoot,
        rejectProtectedSymlinkTargets: true,
      });
      const insideWorkspace = isWithinOrEqualStudioPath(canonical, canonicalWorkspaceRoot);
      const insideStateDir = isWithinOrEqualStudioPath(canonical, canonicalStateDir);
      if (!insideWorkspace && !insideStateDir) {
        const err = new ReferencePathTraversalError(trimmed, this.workspaceRoot);
        err.message = `Scope B opt-in ${label} rejected: "${trimmed}" escapes workspaceRoot/stateDir.`;
        throw err;
      }
      return canonical;
    };

    const projectId =
      input.projectId?.trim() || this.state.externalOptIn.projectId || 'consumer-app';
    const designSystemId = input.designSystemId?.trim() || this.state.activeSpec.id;
    const isolatedDir =
      input.dataDir !== undefined
        ? confineOptInPath(String(input.dataDir), 'dataDir')
        : path.join(this.stateDir, 'external-projects', slugify(projectId));

    const rawAllowedPaths = input.allowedPaths ?? this.state.externalOptIn.allowedPaths;
    if (!Array.isArray(rawAllowedPaths) || rawAllowedPaths.length === 0) {
      throw new Error(
        'Studio Scope B external opt-in requires a non-empty "allowedPaths" array confined to workspaceRoot/stateDir.',
      );
    }
    const confinedAllowedPaths = rawAllowedPaths.map((entry) => {
      if (typeof entry !== 'string') {
        throw new Error(
          'Studio Scope B external opt-in "allowedPaths" entries must be non-empty strings.',
        );
      }
      return confineOptInPath(entry, 'allowedPaths');
    });

    const manifest: ExternalProjectOptIn = {
      projectId,
      designSystemId,
      enabled: Boolean(input.enabled),
      optedInBy,
      optedInAt: new Date().toISOString(),
      dataDir: isolatedDir,
      permissions: {
        ...DEFAULT_EXTERNAL_PROJECT_PERMISSIONS,
        ...(input.enabled
          ? {
              readTelemetry: true,
              proposeComponentFixes: true,
              proposeTokenUpdates: true,
              detectUnusedOrDuplicateComponents: true,
              runA11yAudits: true,
              autoApplyLowRisk: false,
            }
          : {}),
        ...(input.permissions ?? {}),
        autoApplyLowRisk: false,
      },
      allowedPaths: confinedAllowedPaths,
    };

    const stored = this.dualScopeManager.optInExternalProject(manifest);
    if (!input.enabled) {
      this.dualScopeManager.optOutExternalProject(projectId);
    }
    const finalManifest = this.dualScopeManager.getExternalProjectManifest(projectId) ?? stored;
    this.state.externalOptIn = finalManifest;

    this.pushHistory({
      actor: optedInBy,
      channel: 'studio',
      action: 'external-opt-in-updated',
      summary: `Scope B external project "${projectId}" self-improvement ${finalManifest.enabled ? 'ENABLED' : 'DISABLED'} (isolated dataDir).`,
      changedPaths: ['externalOptIn'],
    });
    this.persist('external-opt-in-updated', {
      projectId,
      enabled: finalManifest.enabled,
      dataDir: finalManifest.dataDir,
    });

    return finalManifest;
  }

  // Helper for tests/tools to expose PreferenceStore compatibility
  getPreferenceStore(): PreferenceStore {
    return PreferenceStore.fromJSON({ entries: this.state.preferences });
  }

  // --- Workflow 5: Q13 Reference Ingestion, Q14 Domain Research, Q37 Graphic Asset Generation ---
  async ingestReferencesForStudio(input: {
    references: ReadonlyArray<string | RawReferenceInput>;
    offline?: boolean;
    timeoutMs?: number;
    scope?: 'workspace' | 'project';
    baseDir?: string;
  }): Promise<{ results: IngestedReferenceResult[]; count: number }> {
    let baseDir = input.scope === 'project' ? this.stateDir : this.workspaceRoot;
    if (input.baseDir) {
      const canonicalWorkspaceRoot = canonicalizeStudioPath(this.workspaceRoot, {
        rejectProtectedSymlinkTargets: false,
      });
      const canonicalStateDir = canonicalizeStudioPath(this.stateDir, {
        rejectProtectedSymlinkTargets: false,
      });
      const candidateBase = path.resolve(this.workspaceRoot, input.baseDir);
      const canonicalBase = canonicalizeStudioPath(candidateBase, {
        allowedCanonicalRoots: [canonicalWorkspaceRoot, canonicalStateDir],
        rawPath: input.baseDir,
        baseRoot: this.workspaceRoot,
        rejectProtectedSymlinkTargets: true,
      });
      const insideWs = isWithinOrEqualStudioPath(canonicalBase, canonicalWorkspaceRoot);
      const insideState = isWithinOrEqualStudioPath(canonicalBase, canonicalStateDir);
      if (!insideWs && !insideState) {
        throw new ReferencePathTraversalError(input.baseDir, this.workspaceRoot);
      }
      baseDir = canonicalBase;
    }

    const results = await ingestReferences(input.references, {
      baseDir,
      offline: input.offline ?? true,
      timeoutMs: input.timeoutMs,
      allowPrivateNetwork: this.allowPrivateNetwork,
    });

    this.pushHistory({
      actor: 'studio-operator',
      channel: 'studio',
      action: 'references-ingested',
      summary: `Ingested ${results.length} reference(s) (${results.filter((r) => r.status === 'ingested').length} parsed).`,
      changedPaths: ['references'],
    });

    return {
      results,
      count: results.length,
    };
  }

  async researchDomainForStudio(input: {
    prompt?: string;
    domain?: DomainKind;
    locale?: LocaleCode;
    offline?: boolean;
    endpointUrl?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
  }): Promise<{ report: DomainResearchReport }> {
    const knowledge = this.knowledgeService.load();
    const specMeta = this.state.activeSpec.metadata ?? {};
    const prompt =
      input.prompt?.trim() ||
      `${this.state.activeSpec.name}: ${this.state.activeSpec.description ?? 'Design system domain research'}`;
    const domain =
      input.domain ??
      (typeof specMeta['domain'] === 'string' ? (specMeta['domain'] as DomainKind) : 'universal');
    const locale =
      input.locale ??
      (typeof specMeta['locale'] === 'string' ? (specMeta['locale'] as LocaleCode) : 'en-US');

    const brief: ProjectBrief = {
      projectId: this.state.activeSpec.id,
      name: this.state.activeSpec.name,
      prompt,
      domain,
      locale,
      targetAudience: 'product users',
      platforms: ['web'],
      accessibilityTarget: 'WCAG-AA',
      constraints: [],
    };

    const offline = input.offline ?? !input.endpointUrl;
    const report = input.endpointUrl
      ? await researchDomain(brief, knowledge.catalog, {
          offline,
          webFetcher: createHttpWebFetcher({
            endpointUrl: input.endpointUrl,
            headers: input.headers,
            timeoutMs: input.timeoutMs,
            allowPrivateNetwork: this.allowPrivateNetwork,
          }),
        })
      : researchDomain(brief, knowledge.catalog, { offline });

    return { report };
  }

  async generateAssetForStudio(input: {
    kind?: ImageGenerationRequest['kind'];
    subject: string;
    aspectRatio?: ImageGenerationRequest['aspectRatio'];
    artDirectionPrompt?: string;
    palette?: string[];
    provider?: string;
    endpointUrl?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
    fallbackToLocal?: boolean;
  }): Promise<{
    provider: string;
    availableProviders: string[];
    request: ImageGenerationRequest;
    result: RasterSvgImageGenerationResult;
  }> {
    const tokenVal = (name: string, fallback: string): string => {
      const val = this.state.activeSpec.tokens.find((t) => t.name === name)?.value;
      return typeof val === 'string' ? val : fallback;
    };

    const palette =
      Array.isArray(input.palette) && input.palette.length > 0
        ? input.palette
        : [
            tokenVal('color.surface.base', '#F8FAFC'),
            tokenVal('color.brand.primary', '#2563EB'),
            tokenVal('color.brand.accent', '#0EA5E9'),
            tokenVal('color.ink.primary', '#0F172A'),
          ];

    const kind = input.kind ?? 'illustration';
    const aspectRatio = input.aspectRatio ?? '4:3';
    const request: ImageGenerationRequest = {
      kind,
      subject: input.subject.trim(),
      aspectRatio,
      palette,
      artDirectionPrompt:
        input.artDirectionPrompt?.trim() ||
        `Art-directed ${kind} for ${this.state.activeSpec.name} depicting ${input.subject.trim()}`,
    };

    const registry = createImageProviderRegistry({
      httpEndpointUrl: input.endpointUrl,
      httpHeaders: input.headers,
      httpTimeoutMs: input.timeoutMs,
      allowPrivateNetwork: this.allowPrivateNetwork,
      httpFallbackToLocal: input.fallbackToLocal ?? true,
      defaultProvider: input.provider,
    });

    const generated = await registry.generate(request, input.provider);
    return {
      provider: generated.provider,
      availableProviders: registry.list(),
      request,
      result: generated.result,
    };
  }

  // --- Workflow 6: Q53 In-Process LiveChangeWatcher Status & Drift Scan ---
  getWatchStatus(): {
    status: LiveWatcherStatus;
    lastEvent: LiveWatchEvent | null;
    changeEvents: LiveWatchEvent['events'];
    affectedUrns: LiveWatchEvent['affectedUrns'];
    impactReport: LiveWatchEvent['impactReport'] | null;
  } {
    const status = this.liveWatcher.getStatus();
    return {
      status,
      lastEvent: this.lastWatchEvent,
      changeEvents: this.lastWatchEvent?.events ?? [],
      affectedUrns: this.lastWatchEvent?.affectedUrns ?? [],
      impactReport: this.lastWatchEvent?.impactReport ?? null,
    };
  }

  scanWatchChanges(input?: { channelChange?: ChannelChangeInput }): {
    detected: boolean;
    status: LiveWatcherStatus;
    event: LiveWatchEvent | null;
    changeEvents: LiveWatchEvent['events'];
    affectedUrns: LiveWatchEvent['affectedUrns'];
    impactReport: LiveWatchEvent['impactReport'] | null;
  } {
    const event = input?.channelChange
      ? this.liveWatcher.ingestChannelChange(input.channelChange)
      : this.liveWatcher.scanOnce('manual-scan');
    const status = this.liveWatcher.getStatus();
    return {
      detected: event !== null,
      status,
      event,
      changeEvents: event?.events ?? [],
      affectedUrns: event?.affectedUrns ?? [],
      impactReport: event?.impactReport ?? null,
    };
  }

  // --- Workflow 7: Anti-Slop 67-Check Audit, DESIGN.md, Ecosystem Triage & Opt-In npm Publish ---

  private resolveConfinedBundleDir(rawBundleDir?: string): string {
    const requested = rawBundleDir?.trim() || this.state.lastGeneratedBundle?.outputDir || '';
    if (!requested) {
      throw new Error(
        'A bundleDir is required (generate a design system bundle first or pass bundleDir inside projectDir/workspaceRoot).',
      );
    }
    const canonicalWorkspaceRoot = canonicalizeStudioPath(this.workspaceRoot, {
      rejectProtectedSymlinkTargets: false,
    });
    const canonicalStateDir = canonicalizeStudioPath(this.stateDir, {
      rejectProtectedSymlinkTargets: false,
    });
    const candidate = path.isAbsolute(requested)
      ? path.resolve(requested)
      : path.resolve(this.stateDir, requested);
    const canonicalCandidate = canonicalizeStudioPath(candidate, {
      allowedCanonicalRoots: [canonicalWorkspaceRoot, canonicalStateDir],
      rawPath: requested,
      baseRoot: this.workspaceRoot,
      rejectProtectedSymlinkTargets: true,
    });
    const insideState = isWithinOrEqualStudioPath(canonicalCandidate, canonicalStateDir);
    const insideWorkspace = isWithinOrEqualStudioPath(canonicalCandidate, canonicalWorkspaceRoot);
    if (!insideState && !insideWorkspace) {
      throw new ReferencePathTraversalError(requested, this.workspaceRoot);
    }
    // Carbon R6 D5 + M14 M3: Refuse workspaceRoot root, stateDir root, and generated parent root.
    const generatedRoot = path.join(canonicalStateDir, 'generated');
    if (
      canonicalCandidate === canonicalWorkspaceRoot ||
      canonicalCandidate === canonicalStateDir ||
      canonicalCandidate === generatedRoot
    ) {
      throw new ReferencePathTraversalError(requested, this.workspaceRoot);
    }
    const relFromGenerated = path.relative(generatedRoot, canonicalCandidate);
    const isInsideStateGenerated =
      relFromGenerated !== '' &&
      !relFromGenerated.startsWith('..') &&
      !path.isAbsolute(relFromGenerated);
    if (isInsideStateGenerated) {
      // M14 M3: Allow generated bundles under <canonicalStateDir>/generated/<subdir>
      // (including default .dss-studio/generated/<slug>) while rejecting protected segments inside it.
      if (hasProtectedBundleDirSegment(relFromGenerated)) {
        throw new ReferencePathTraversalError(requested, this.workspaceRoot);
      }
      return canonicalCandidate;
    }

    const relFromWorkspace = insideWorkspace
      ? path.relative(canonicalWorkspaceRoot, canonicalCandidate)
      : '';
    const relFromState = insideState ? path.relative(canonicalStateDir, canonicalCandidate) : '';
    if (
      hasProtectedBundleDirSegment(relFromWorkspace) ||
      hasProtectedBundleDirSegment(relFromState)
    ) {
      throw new ReferencePathTraversalError(requested, this.workspaceRoot);
    }
    const stateDirBase = path.basename(canonicalStateDir).toLowerCase();
    if (
      insideState &&
      (PROTECTED_BUNDLE_DIR_SEGMENTS.has(stateDirBase) ||
        /^\.env(?:rc|[._-].*)?$/i.test(stateDirBase))
    ) {
      throw new ReferencePathTraversalError(requested, this.workspaceRoot);
    }
    return canonicalCandidate;
  }

  runAntiSlopAudit(input: Partial<AntiSlopAuditInput> = {}): AntiSlopAuditReport {
    const report = auditAntiSlop({
      html: input.html,
      css: input.css,
      designMd: input.designMd !== undefined ? input.designMd : this.lastDesignMd,
      spec: input.spec ?? this.state.activeSpec,
      direction:
        input.direction ??
        (input.spec ? undefined : findDirectionOfSpec(this.state.projects, this.state.specOrigin)),
      archetype: input.archetype,
      colorPairs: input.colorPairs,
      evidence: input.evidence,
      waivers: input.waivers,
      strict: input.strict === true,
      mode: input.mode ?? 'after',
      now: input.now,
    });
    this.lastAntiSlopAudit = report;
    return report;
  }

  runAntiSlopFix(input: Partial<FixAntiSlopInput> = {}): FixAntiSlopResult {
    return fixAntiSlopIssues({
      html: input.html,
      css: input.css,
      tokens: input.tokens,
      designMd: input.designMd !== undefined ? input.designMd : this.lastDesignMd,
      spec: input.spec ?? this.state.activeSpec,
      archetype: input.archetype,
      dryRun: input.dryRun ?? true,
      approved: input.approved === true,
    });
  }

  handleDesignMd(input: {
    action?: 'generate' | 'validate';
    markdown?: string | null;
    designMd?: string | null;
    archetype?: DesignArchetypeId;
    forbiddenCliches?: string[];
  }): {
    action: 'generate' | 'validate';
    markdown?: string;
    validation: DesignMdValidationResult;
  } {
    const action = input.action ?? 'generate';
    if (action === 'validate') {
      const md =
        input.markdown !== undefined
          ? input.markdown
          : input.designMd !== undefined
            ? input.designMd
            : this.lastDesignMd;
      return {
        action: 'validate',
        validation: validateDesignMd(md),
      };
    }
    const markdown = generateDesignMd({
      spec: this.state.activeSpec,
      direction: findDirectionOfSpec(this.state.projects, this.state.specOrigin),
      archetype: input.archetype,
      forbiddenCliches: input.forbiddenCliches,
    });
    this.lastDesignMd = markdown;
    return {
      action: 'generate',
      markdown,
      validation: validateDesignMd(markdown),
    };
  }

  runEcosystemTriage(input: {
    mode?: 'license' | 'skill' | 'both';
    name?: string;
    licenseText?: string;
    licenseField?: string;
    readmeText?: string;
    pricingNotes?: string;
    items?: LicenseTriageInput[];
    skillMarkdown?: string;
  }): {
    mode: 'license' | 'skill' | 'both';
    licenseTriage: LicenseTriageResult | null;
    licenseBatch: LicenseTriageResult[] | null;
    skillRisk: SkillInstallRiskReport | null;
  } {
    const hasLicense = Boolean(
      input.name ||
        input.licenseText ||
        input.licenseField ||
        input.readmeText ||
        input.pricingNotes ||
        (Array.isArray(input.items) && input.items.length > 0),
    );
    const hasSkill = Boolean(input.skillMarkdown);
    const mode: 'license' | 'skill' | 'both' =
      input.mode ?? (hasLicense && hasSkill ? 'both' : hasSkill ? 'skill' : 'license');

    let licenseTriage: LicenseTriageResult | null = null;
    let licenseBatch: LicenseTriageResult[] | null = null;
    if (mode === 'license' || mode === 'both') {
      if (Array.isArray(input.items) && input.items.length > 0) {
        licenseBatch = input.items.map((item) => triageLicenseCompliance(item));
        licenseTriage = licenseBatch[0] ?? null;
      } else {
        licenseTriage = triageLicenseCompliance({
          name: input.name?.trim() || 'unnamed-package',
          licenseText: input.licenseText,
          licenseField: input.licenseField,
          readmeText: input.readmeText,
          pricingNotes: input.pricingNotes,
        });
      }
    }

    const skillRisk =
      mode === 'skill' || mode === 'both'
        ? inspectSkillInstallRisk(input.skillMarkdown ?? '')
        : null;

    return {
      mode,
      licenseTriage,
      licenseBatch,
      skillRisk,
    };
  }

  prepareNpmPackageForStudio(
    input: PrepareNpmPackageOptions & {
      bundleDir?: string;
      access?: 'public' | 'restricted';
      registry?: string;
      userExplicitlyApproved?: boolean;
      approvedBy?: string;
      confirmationToken?: string;
    },
  ): PrepareNpmPackageResult {
    const safeBundleDir = this.resolveConfinedBundleDir(input.bundleDir);
    let authorizedOverride = false;

    if (input.allowPublicPrivateOverride === true) {
      this.syncSharedGovernanceStateFromDisk();
      const failGate = (message: string): never => {
        const err = new Error(message) as Error & { code?: string };
        err.code = 'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED';
        throw err;
      };

      const approvedBy = (input.approvedBy ?? '').trim();
      const confirmationToken = (input.confirmationToken ?? '').trim();
      if (input.userExplicitlyApproved !== true) {
        failGate(
          'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: allowPublicPrivateOverride=true on /api/npm/prepare requires userExplicitlyApproved: true, a real human approvedBy, and a valid human publish confirmationToken.',
        );
      }
      if (!approvedBy || isDisallowedPublishActor(approvedBy)) {
        failGate(
          `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: allowPublicPrivateOverride=true on /api/npm/prepare requires a real human operator in approvedBy; rejected "${approvedBy}".`,
        );
      }

      const current = computeStudioOnDiskPublishBinding(safeBundleDir, {
        packageName: input.packageName,
        access: input.access,
        registry: input.registry,
        visibility: input.visibility,
        allowPublicPrivateOverride: true,
      });
      if (current.npmrcPaths.length > 0) {
        failGate(
          `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: forbidden .npmrc file(s) detected inside bundleDir (${current.npmrcPaths.join(', ')}). Remove all .npmrc files and re-confirm.`,
        );
      }
      if (current.symlinkPaths.length > 0) {
        failGate(
          `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: symbolic link(s) detected inside bundleDir (${current.symlinkPaths.join(', ')}). Remove all symbolic links and re-confirm.`,
        );
      }
      if (!current.readyToPublish && current.bundledDependencyBlockers.length > 0) {
        failGate(
          `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: ${current.bundledDependencyBlockers.join('; ')}. Remove bundleDependencies/bundledDependencies and node_modules/ inclusions before preparing with public override.`,
        );
      }

      const record = confirmationToken
        ? this.humanPublishTokens.get(sha256(confirmationToken))
        : undefined;
      const callerVersionMismatch =
        Boolean(input.version?.trim()) && input.version!.trim() !== current.version;
      const callerPkgMismatch =
        Boolean(input.packageName?.trim()) && input.packageName!.trim() !== current.packageName;
      const callerRegMismatch =
        Boolean(input.registry?.trim()) &&
        normalizePublishRegistry(input.registry) !== current.registry;
      const diskRegConflict =
        Boolean(current.diskRegistry) && current.diskRegistry !== current.registry;

      if (
        !record ||
        record.used ||
        record.usedAt !== null ||
        Date.now() > record.expiresAt ||
        !record.bundleDigest ||
        record.bundleDir !== safeBundleDir ||
        normalizeActorId(record.issuedTo) !== normalizeActorId(approvedBy) ||
        callerVersionMismatch ||
        callerPkgMismatch ||
        callerRegMismatch ||
        diskRegConflict ||
        record.packageName !== current.packageName ||
        record.version !== current.version ||
        record.access !== current.access ||
        normalizePublishRegistry(record.registry) !== current.registry ||
        (record.visibility ?? '') !== (input.visibility ?? '') ||
        record.allowPublicPrivateOverride !== true ||
        record.bundleDigest !== current.bundleDigest
      ) {
        throw failGate(
          'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: allowPublicPrivateOverride=true on /api/npm/prepare requires a valid, unused, unexpired human publish confirmationToken bound to bundleDir, allowPublicPrivateOverride=true, on-disk digest, and human approvedBy.',
        );
      }

      record.used = true;
      record.usedAt = Date.now();
      this.persistSharedGovernanceState();
      authorizedOverride = true;
    }

    return prepareNpmPackage(safeBundleDir, {
      packageName: input.packageName,
      version: input.version,
      visibility: input.visibility,
      allowPublicPrivateOverride: authorizedOverride,
      skipCompile: input.skipCompile,
    });
  }

  dryRunNpmPublishForStudio(
    input: PlanNpmPublishOptions & { bundleDir?: string },
  ): PlanNpmPublishResult {
    const safeBundleDir = this.resolveConfinedBundleDir(input.bundleDir);
    return planNpmPublish(safeBundleDir, {
      packageName: input.packageName,
      registry: input.registry,
      access: input.access,
      allowPublicPrivateOverride: input.allowPublicPrivateOverride,
      visibility: input.visibility,
    });
  }

  issueHumanPublishToken(input: {
    bundleDir?: string;
    packageName?: string;
    version?: string;
    access?: 'public' | 'restricted';
    registry?: string;
    visibility?: 'public' | 'personal' | 'private';
    allowPublicPrivateOverride?: boolean;
    issuedTo: string;
    ttlMs?: number;
  }): {
    token: string;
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
  } {
    const safeBundleDir = this.resolveConfinedBundleDir(input.bundleDir);
    const issuedTo = (input.issuedTo ?? '').trim();
    if (!issuedTo || isDisallowedPublishActor(issuedTo)) {
      const err = new Error(
        `Cannot issue human npm publish token to non-human/placeholder actor "${issuedTo}"; specify a real human operator name.`,
      ) as Error & { code?: string };
      err.code = 'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED';
      throw err;
    }
    const binding = computeStudioOnDiskPublishBinding(safeBundleDir, {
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
    if (
      input.packageName?.trim() &&
      binding.diskPackageName &&
      input.packageName.trim() !== binding.diskPackageName
    ) {
      failMismatch(
        `Cannot issue publish token: requested packageName "${input.packageName.trim()}" does not match on-disk package.json name "${binding.diskPackageName}".`,
      );
    }
    if (
      input.version?.trim() &&
      binding.diskVersion &&
      input.version.trim() !== binding.diskVersion
    ) {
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

    const ttlMs = clampHumanTokenTtlMs(input.ttlMs);
    const now = Date.now();
    const token = `hpt_${randomBytes(24).toString('hex')}`;
    const tokenHash = sha256(token);
    const expiresAt = now + ttlMs;
    const allowPublicPrivateOverride = input.allowPublicPrivateOverride === true;
    const record: SharedHumanPublishTokenRecord = {
      tokenHash,
      bundleDir: safeBundleDir,
      packageName: binding.packageName,
      version: binding.version,
      access: binding.access,
      registry: binding.registry,
      visibility: input.visibility,
      allowPublicPrivateOverride,
      bundleDigest: binding.bundleDigest,
      issuedTo,
      issuedAt: now,
      expiresAt,
      usedAt: null,
      used: false,
    };
    this.humanPublishTokens.set(tokenHash, record);
    this.persistSharedGovernanceState();
    return {
      token,
      bundleDir: safeBundleDir,
      packageName: binding.packageName,
      version: binding.version,
      access: binding.access,
      registry: binding.registry,
      visibility: input.visibility,
      allowPublicPrivateOverride,
      bundleDigest: binding.bundleDigest,
      issuedTo,
      issuedAt: now,
      expiresAt,
    };
  }

  publishNpmPackageForStudio(
    input: ExecuteNpmPublishOptions & { bundleDir?: string; version?: string },
  ): ExecuteNpmPublishResult {
    this.syncSharedGovernanceStateFromDisk();
    const safeBundleDir = this.resolveConfinedBundleDir(input.bundleDir);
    const dryRun = input.dryRun ?? true;
    const approvedBy = (input.approvedBy ?? '').trim();
    const confirmationToken = (input.confirmationToken ?? '').trim();

    const failGate = (message: string): never => {
      const err = new Error(message) as Error & { code?: string };
      err.code = 'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED';
      throw err;
    };

    if (input.userExplicitlyApproved !== true) {
      failGate(
        'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: userExplicitlyApproved must be explicitly true.',
      );
    }
    if (!approvedBy || isDisallowedPublishActor(approvedBy)) {
      failGate(
        `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: approvedBy "${approvedBy}" must be a real human operator name (not a bot or placeholder).`,
      );
    }

    // M13 H2 / M14 H2: Always re-read package.json + compute plan & SHA-256 bundleDigest directly from disk
    // across ALL non-node_modules files/dotfiles, and refuse if ANY .npmrc exists anywhere inside bundleDir.
    const current = computeStudioOnDiskPublishBinding(safeBundleDir, {
      packageName: input.packageName,
      access: input.access,
      registry: input.registry,
      visibility: input.visibility,
      allowPublicPrivateOverride: input.allowPublicPrivateOverride,
    });
    if (current.npmrcPaths.length > 0) {
      failGate(
        `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: forbidden .npmrc file(s) detected inside bundleDir (${current.npmrcPaths.join(', ')}). Remove all .npmrc files and re-confirm publish.`,
      );
    }
    if (current.symlinkPaths.length > 0) {
      failGate(
        `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: symbolic link(s) detected inside bundleDir (${current.symlinkPaths.join(', ')}). Remove all symbolic links and re-confirm publish.`,
      );
    }
    if (!current.readyToPublish && current.bundledDependencyBlockers.length > 0) {
      failGate(
        `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: ${current.bundledDependencyBlockers.join('; ')}. Remove bundleDependencies/bundledDependencies and node_modules/ inclusions before publishing.`,
      );
    }

    const record = confirmationToken
      ? this.humanPublishTokens.get(sha256(confirmationToken))
      : undefined;
    const callerVersionMismatch =
      Boolean(input.version?.trim()) && input.version!.trim() !== current.version;
    const callerPkgMismatch =
      Boolean(input.packageName?.trim()) && input.packageName!.trim() !== current.packageName;
    const callerRegMismatch =
      Boolean(input.registry?.trim()) &&
      normalizePublishRegistry(input.registry) !== current.registry;
    const diskRegConflict =
      Boolean(current.diskRegistry) && current.diskRegistry !== current.registry;

    if (
      !record ||
      record.used ||
      record.usedAt !== null ||
      Date.now() > record.expiresAt ||
      !record.bundleDigest ||
      record.bundleDir !== safeBundleDir ||
      normalizeActorId(record.issuedTo) !== normalizeActorId(approvedBy) ||
      callerVersionMismatch ||
      callerPkgMismatch ||
      callerRegMismatch ||
      diskRegConflict ||
      record.packageName !== current.packageName ||
      record.version !== current.version ||
      record.access !== current.access ||
      normalizePublishRegistry(record.registry) !== current.registry ||
      (record.visibility ?? '') !== (input.visibility ?? '') ||
      Boolean(record.allowPublicPrivateOverride) !== Boolean(input.allowPublicPrivateOverride) ||
      record.bundleDigest !== current.bundleDigest
    ) {
      throw failGate(
        'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: on-disk bundle identity/version/access/registry/digest mismatch or invalid token; explicit human re-confirmation via /api/npm/issue-publish-token is required.',
      );
    }

    // Only burn the single-use hpt_* token on actual non-dry-run publish.
    if (!dryRun) {
      record.used = true;
      record.usedAt = Date.now();
      this.persistSharedGovernanceState();
    }

    return executeNpmPublish(safeBundleDir, {
      packageName: input.packageName,
      registry: input.registry,
      access: input.access,
      allowPublicPrivateOverride: input.allowPublicPrivateOverride,
      visibility: input.visibility,
      dryRun,
      userExplicitlyApproved: true,
      approvedBy,
      confirmationToken,
      expectedConfirmationToken: confirmationToken,
      commandRunner: this.npmCommandRunner,
    });
  }
}

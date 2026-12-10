import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  type CustomBenchmarkRegistrationInput,
  type LicenseTriageInput,
  triageLicenseCompliance,
} from '@dss/benchmark-pipeline';
import {
  analyzeImpact,
  applySelectiveUpdate,
  type ChannelChangeInput,
  type ComponentSpec,
  checkConsistency,
  createInheritedSystem,
  type DecisionRationale,
  type DesignSystemSpec,
  type GraphScope,
  type GraphUrn,
  getExplorerSummary,
  getNodeDetails,
  hashContent,
  type InheritedSystemRecord,
  invalidateEvidence,
  isDisallowedApprover,
  type KnowledgeVisibility,
  LiveChangeWatcher,
  mergeSpecChanges,
  normalizeActorId,
  type PropertyEditProposal,
  planUpstreamUpdate,
  queryNaturalLanguage,
  resolveEffectiveSpec,
  resolveMergeConflict,
  type SsotMergeResult,
  type TokenEntry,
} from '@dss/core-graph';
import {
  type AdoptedFoundation,
  type AiClicheContext,
  type AntiSlopEvidenceInput,
  type AntiSlopWaiver,
  type AntiSlopWorkflowMode,
  addFeedback,
  answerInterviewQuestion,
  applyRemix,
  assertPublishableBundleDir,
  auditAntiSlop,
  auditProjectAgainstSystem,
  type BlindComparisonCandidate,
  type BlindEvaluator,
  type ComponentScale,
  canonicalizePath,
  checkStructuralSimilarity,
  classifyInputSpecificity,
  commitGeneration,
  commitProposal,
  createHttpWebFetcher,
  createInterviewSession,
  type DesignArchetypeId,
  type DesignObservations,
  type DirectionCandidate,
  type DistributionAxis,
  type DomainKind,
  deriveFoundation,
  detectAiCliches,
  deterministicHash,
  type EvaluationPurpose,
  emptyObservations,
  evaluateDesignSystem,
  executeNpmPublish,
  extractExplicitBrandNameFromPrompt,
  extractFromCodebase,
  feedbackFailure,
  finalizeInterviewToBrief,
  findDirectionOfSpec,
  findDirectionsRecord,
  fixAntiSlopIssues,
  generateDesignMd,
  generateDesignSystemBundle,
  generateMigrationGuide,
  generateThreeDirections,
  humanConfirmationError,
  type InterviewMode,
  ingestReferences,
  inspectSkillInstallRisk,
  interpretEmotionalFeedback,
  isWithinOrEqualPath,
  type LocaleCode,
  mergeObservations,
  type ObservedRole,
  observe,
  observeComponent,
  observeFigmaJson,
  observeImage,
  observeProject,
  observeWebsite,
  originOf,
  overlayTokens,
  PROTECTED_INTERNAL_STATE_FILES,
  type PreferenceScope,
  type PreferenceScopeContext,
  PreferenceStore,
  type ProjectBrief,
  type ProjectRequest,
  parseReferences,
  planNpmPublish,
  prepareNpmPackage,
  type RawReferenceInput,
  ReferencePathTraversalError,
  type RemixSelection,
  recordDecisionRationale,
  recordFailureToStore,
  remixDirections,
  researchDomain,
  resolveProject,
  restoreFeedback,
  runAutoImprovementLoop,
  runBlindComparison,
  runRoleCritique,
  type SimilarityCandidateProfile,
  type SpecOrigin,
  slugify,
  solveAccessibleColorPair,
  updateDecisionRationale,
  validateDesignMd,
  validateDirectionDiversity,
} from '@dss/design-intelligence';
import {
  type AiUsageAuditInput,
  applyMergedPropertiesToSpec,
  auditForViolations,
  buildNativeEditPlan,
  type ComponentSearchQuery,
  type CompositionRequest,
  collectSpecOwnershipRules,
  composeWithAllowedTokens,
  createCommonSpecEnvelope,
  DEFAULT_RESTRICTIVE_FIGMA_POLICY,
  discoverSystems,
  extractSpecPropertyMap,
  type FigmaPermissionPolicy,
  handleMissingComponent,
  ingestLiveChangeSync,
  inspectPrinciples,
  type LatestFigmaReadback,
  type LiveChangeSyncBatch,
  type MissingComponentApprovalPolicy,
  type MissingComponentRequest,
  reconcileOfflineDisconnect,
  runAiConsumerPipeline,
  type SyncedFigmaSnapshot,
  searchExistingComponents,
} from '@dss/integrations';
import {
  type ApprovalReport,
  type ApprovalReportStatus,
  applyApprovalDecision,
  auditOrcaRunGovernance,
  type CohortEvaluationTask,
  type CohortMetricsSnapshot,
  type CohortVersionSpec,
  compareCohortMetrics,
  computeReportContentHash,
  DEFAULT_COORDINATOR_NAME,
  ExternalProjectNotOptedInError,
  type ExternalProjectOptIn,
  FAILURE_RECORDS_FILENAME,
  type GovernanceActorRecord,
  type ImprovementTrigger,
  InvalidApprovalTransitionError,
  mergeScannedApprovalReports,
  type OrcaGovernanceAuditInput,
  type OrcaWorkerReceipt,
  type ReviewSnapshotEvidence,
  readRecordsFile,
  recordRejectedReport,
  renderApprovalReportMarkdown,
  renderGovernanceAuditMarkdown,
  runIsolatedWorktreeExperiment,
  runMultiVersionCohortEvaluation,
  SCHEDULER_TRIGGERS,
  type SchedulerTriggerInput,
  type SelfImprovementScopeKind,
  SeparationOfPowersError,
  syncFailureStore,
  type TelemetryEvent,
  TriggerScheduler,
  updateFailureStore,
  VALID_APPROVAL_TRANSITIONS,
  type WorktreeFilePatch,
  writePrivateFileAtomic,
} from '@dss/self-improvement';
import {
  consumeHumanApprovalToken,
  consumeHumanPublishToken,
  persistGovernanceState,
  type StudioRuntimeState,
  saveApprovalReport,
  syncGovernanceStateFromDisk,
} from './state.js';

const PROTECTED_ENV_SEGMENT_PATTERN = /(^|\/)\.env(?:rc|[._-][^/]*)?(\/|$)/i;
const PROTECTED_NPMRC_SEGMENT_PATTERN = /(^|\/)\.npmrc(\/|$)/i;

function isPathInsideRoot(candidate: string, root: string): boolean {
  const realRoot = canonicalizePath(root, { rejectProtectedSymlinkTargets: false });
  const realCandidate = canonicalizePath(candidate, { rejectProtectedSymlinkTargets: false });
  return isWithinOrEqualPath(realCandidate, realRoot);
}

function resolveSafeInputPath(
  rawPath: string,
  state: StudioRuntimeState,
  extraAllowedRoots: readonly string[] = [],
): string {
  const candidate = path.resolve(state.paths.workspaceRoot, rawPath);
  if (state.paths.usingPluginRootTempFallback) {
    if (extraAllowedRoots.length === 0) {
      const err = new ReferencePathTraversalError(rawPath, state.paths.workspaceRoot);
      err.message =
        `Workspace path rejected ("${rawPath}"): MCP launched from the plugin install directory without a target project root (isolated temp fallback active). ` +
        `Set DSS_WORKSPACE=/abs/path/to/your-project (or pass --workspace <dir>) before reading or writing workspace files.`;
      throw err;
    }
    const extraCanonicalRoots = extraAllowedRoots.map((root) =>
      canonicalizePath(root, { rejectProtectedSymlinkTargets: false }),
    );
    const canonical = canonicalizePath(candidate, {
      allowedCanonicalRoots: extraCanonicalRoots,
      rawPath,
      baseRoot: state.paths.workspaceRoot,
      rejectProtectedSymlinkTargets: true,
    });
    if (!extraCanonicalRoots.some((root) => isWithinOrEqualPath(canonical, root))) {
      const err = new ReferencePathTraversalError(rawPath, state.paths.workspaceRoot);
      err.message =
        `Workspace path rejected ("${rawPath}"): MCP launched from the plugin install directory without a target project root (isolated temp fallback active). ` +
        `Set DSS_WORKSPACE=/abs/path/to/your-project (or pass --workspace <dir>) before reading or writing workspace files.`;
      throw err;
    }
    return canonical;
  }
  const allowedCanonicalRoots = [
    state.paths.workspaceRoot,
    state.paths.stateDir,
    ...extraAllowedRoots,
  ].map((root) => canonicalizePath(root, { rejectProtectedSymlinkTargets: false }));
  const canonical = canonicalizePath(candidate, {
    allowedCanonicalRoots,
    rawPath,
    baseRoot: state.paths.workspaceRoot,
    rejectProtectedSymlinkTargets: true,
  });
  if (!allowedCanonicalRoots.some((root) => isWithinOrEqualPath(canonical, root))) {
    throw new ReferencePathTraversalError(rawPath, state.paths.workspaceRoot);
  }
  return canonical;
}

function resolveSafeOutputPath(rawPath: string, state: StudioRuntimeState): string {
  const canonical = resolveSafeInputPath(rawPath, state);
  const posixCanonical = canonical.replace(/\\/g, '/');
  const posixRaw = rawPath.replace(/\\/g, '/');
  const baseName = path.basename(canonical).toLowerCase();
  const insideWorkspaceInternalDir =
    isPathInsideRoot(canonical, path.join(state.paths.workspaceRoot, '.dss')) ||
    isPathInsideRoot(canonical, path.join(state.paths.workspaceRoot, '.dss-studio'));
  if (
    insideWorkspaceInternalDir ||
    /(^|\/)\.dss(-studio)?(\/|$)/i.test(posixCanonical) ||
    /(^|\/)\.dss(-studio)?(\/|$)/i.test(posixRaw) ||
    /(^|\/)\.git(\/|$)/i.test(posixCanonical) ||
    /(^|\/)\.git(\/|$)/i.test(posixRaw) ||
    PROTECTED_ENV_SEGMENT_PATTERN.test(posixCanonical) ||
    PROTECTED_ENV_SEGMENT_PATTERN.test(posixRaw) ||
    PROTECTED_NPMRC_SEGMENT_PATTERN.test(posixCanonical) ||
    PROTECTED_NPMRC_SEGMENT_PATTERN.test(posixRaw) ||
    PROTECTED_INTERNAL_STATE_FILES.has(baseName)
  ) {
    const err = new ReferencePathTraversalError(rawPath, state.paths.workspaceRoot);
    err.message = `Path write rejected: "${rawPath}" targets protected directory or sensitive file (.dss/.dss-studio/.git/.env/.npmrc/"${baseName}").`;
    throw err;
  }
  return canonical;
}

function assertNotProtectedStudioDir(
  rawPath: string,
  canonical: string,
  state: StudioRuntimeState,
  label: 'projectDir' | 'knowledgeDir',
): void {
  const posixCanonical = canonical.replace(/\\/g, '/');
  const posixRaw = rawPath.replace(/\\/g, '/');
  const insideInternalDir =
    isPathInsideRoot(canonical, path.join(state.paths.workspaceRoot, '.git')) ||
    isPathInsideRoot(canonical, path.join(state.paths.workspaceRoot, '.dss')) ||
    isPathInsideRoot(canonical, path.join(state.paths.workspaceRoot, '.dss-studio'));
  if (
    insideInternalDir ||
    /(^|\/)\.git(\/|$)/i.test(posixCanonical) ||
    /(^|\/)\.git(\/|$)/i.test(posixRaw) ||
    /(^|\/)\.dss(-studio)?(\/|$)/i.test(posixCanonical) ||
    /(^|\/)\.dss(-studio)?(\/|$)/i.test(posixRaw) ||
    PROTECTED_ENV_SEGMENT_PATTERN.test(posixCanonical) ||
    PROTECTED_ENV_SEGMENT_PATTERN.test(posixRaw) ||
    PROTECTED_NPMRC_SEGMENT_PATTERN.test(posixCanonical) ||
    PROTECTED_NPMRC_SEGMENT_PATTERN.test(posixRaw)
  ) {
    const err = new ReferencePathTraversalError(rawPath, state.paths.workspaceRoot);
    err.message = `Studio ${label} rejected: "${rawPath}" targets protected directory or sensitive path (.git/.dss/.dss-studio/.env*/.npmrc).`;
    throw err;
  }
}

function resolveSafeStateHistoryPath(
  rawPath: string,
  state: StudioRuntimeState,
  label = 'historyPath',
): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Error(`${label} must be a non-empty path inside stateDir.`);
  }
  const canonicalStateDir = canonicalizePath(state.paths.stateDir, {
    rejectProtectedSymlinkTargets: false,
  });
  const candidate = path.resolve(state.paths.workspaceRoot, trimmed);
  const canonical = canonicalizePath(candidate, {
    allowedCanonicalRoots: [canonicalStateDir],
    rawPath: trimmed,
    baseRoot: state.paths.stateDir,
    rejectProtectedSymlinkTargets: true,
  });
  if (!isWithinOrEqualPath(canonical, canonicalStateDir)) {
    const err = new ReferencePathTraversalError(trimmed, state.paths.stateDir);
    err.message = `Path write rejected: ${label} "${trimmed}" must stay strictly inside stateDir ("${state.paths.stateDir}").`;
    throw err;
  }
  const ext = path.extname(canonical).toLowerCase();
  if (ext !== '.json' && ext !== '.jsonl') {
    throw new Error(`Invalid ${label} "${trimmed}": file extension must be ".json" or ".jsonl".`);
  }
  const baseName = path.basename(canonical).toLowerCase();
  if (PROTECTED_INTERNAL_STATE_FILES.has(baseName)) {
    const err = new ReferencePathTraversalError(trimmed, state.paths.stateDir);
    err.message = `Path write rejected: ${label} "${trimmed}" cannot target protected internal state file ("${baseName}").`;
    throw err;
  }
  return canonical;
}

function readJsonFileSafe<T>(filePath: string, label = 'JSON file'): T {
  if (!existsSync(filePath)) {
    throw new Error(`${label} not found: "${path.basename(filePath)}".`);
  }
  const raw = readFileSync(filePath, 'utf8');
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Never echo secret or arbitrary file contents in JSON parse errors.
    throw new Error(`Invalid JSON syntax in "${path.basename(filePath)}".`);
  }
}

const SHELL_METACHAR_PATTERN = /[;&|`$<>\\()\r\n\0]/;
const SAFE_RELATIVE_TEST_PATH_PATTERN = /^[A-Za-z0-9._/@+-]+$/;

function assertSafeRelativeTestPath(arg: string): void {
  const trimmed = arg.trim();
  if (!trimmed || trimmed !== arg) {
    throw new Error(
      `Unsafe worktree testCommand argument "${arg}": empty or surrounding whitespace.`,
    );
  }
  if (trimmed.startsWith('-')) {
    throw new Error(
      `Disallowed flag "${arg}" in worktree testCommand; only relative test file paths are permitted after the allowlisted runner prefix.`,
    );
  }
  if (SHELL_METACHAR_PATTERN.test(trimmed)) {
    throw new Error(
      `Unsafe shell metacharacter rejected in worktree testCommand argument "${arg}".`,
    );
  }
  if (path.isAbsolute(trimmed) || trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) {
    throw new Error(`Absolute path rejected in worktree testCommand argument "${arg}".`);
  }
  if (/(?:^|\/)\.\.(?:\/|$)/.test(trimmed)) {
    throw new Error(`Path traversal ("..") rejected in worktree testCommand argument "${arg}".`);
  }
  if (!SAFE_RELATIVE_TEST_PATH_PATTERN.test(trimmed)) {
    throw new Error(`Disallowed character in worktree testCommand path argument "${arg}".`);
  }
}

export function validateWorktreeTestCommand(testCommand: readonly string[]): string[] {
  if (!Array.isArray(testCommand) || testCommand.length < 2) {
    throw new Error(
      'Worktree testCommand must match an allowlisted test runner: [node, "--test", ...relativeTestFiles] or ["pnpm", "test", ...relativePaths].',
    );
  }

  for (const token of testCommand) {
    if (typeof token !== 'string' || token.trim().length === 0) {
      throw new Error('Worktree testCommand entries must be non-empty strings.');
    }
    if (SHELL_METACHAR_PATTERN.test(token)) {
      throw new Error(`Shell metacharacters rejected in worktree testCommand token "${token}".`);
    }
  }

  const [cmd, sub, ...rest] = testCommand as [string, string, ...string[]];

  if (cmd === process.execPath || cmd === 'node') {
    if (sub !== '--test') {
      throw new Error(
        `Disallowed node argument "${sub}" in worktree testCommand; only "--test" with relative test paths is permitted (eval/script flags are blocked).`,
      );
    }
    if (rest.length === 0) {
      throw new Error('Node worktree testCommand requires at least one relative test file path.');
    }
    for (const relPath of rest) {
      assertSafeRelativeTestPath(relPath);
    }
    return [process.execPath, '--test', ...rest];
  }

  if (cmd === 'pnpm') {
    if (sub !== 'test') {
      throw new Error(
        `Disallowed pnpm subcommand "${sub}" in worktree testCommand; only "pnpm test" with optional relative test paths is permitted.`,
      );
    }
    for (const relPath of rest) {
      assertSafeRelativeTestPath(relPath);
    }
    return ['pnpm', 'test', ...rest];
  }

  throw new Error(
    `Disallowed binary "${cmd}" in worktree testCommand; only "${process.execPath}" (node --test) and "pnpm test" are allowlisted.`,
  );
}

const schedulerByState = new WeakMap<StudioRuntimeState, TriggerScheduler>();
const watchersByState = new WeakMap<StudioRuntimeState, Map<string, LiveChangeWatcher>>();

function getWatcherForState(
  state: StudioRuntimeState,
  options?: { rootDir?: string; watchPaths?: string[]; includeGitDiff?: boolean },
): LiveChangeWatcher {
  const rootDir = options?.rootDir
    ? resolveSafeOutputPath(options.rootDir, state)
    : path.resolve(state.paths.workspaceRoot);
  const watchPaths = (options?.watchPaths ?? []).map((p) => p.trim()).filter(Boolean);
  const includeGitDiff = options?.includeGitDiff ?? true;
  const cacheKey = `${rootDir}|${[...watchPaths].sort().join(',')}|${includeGitDiff ? 'git' : 'nogit'}`;

  let stateMap = watchersByState.get(state);
  if (!stateMap) {
    stateMap = new Map<string, LiveChangeWatcher>();
    watchersByState.set(state, stateMap);
  }

  let watcher = stateMap.get(cacheKey);
  if (!watcher) {
    watcher = new LiveChangeWatcher({
      rootDir,
      graphStore: state.graphStore,
      watchPaths,
      useFsWatch: false,
      includeGitDiff,
      changeDetector: state.changeDetector,
      actor: 'mcp-live-watcher',
    });
    stateMap.set(cacheKey, watcher);
  }
  return watcher;
}

function failureRecordsPath(state: StudioRuntimeState): string {
  return path.join(state.paths.stateDir, FAILURE_RECORDS_FILENAME);
}

const preferencesPath = (state: StudioRuntimeState) =>
  path.join(state.paths.stateDir, 'preferences.json');

// Read from disk on every call so two servers sharing the state folder never write a stale copy.
function readPreferences(state: StudioRuntimeState): PreferenceStore {
  const raw = readRecordsFile(preferencesPath(state));
  return raw === undefined ? new PreferenceStore() : PreferenceStore.fromJSON(raw);
}

const existingDesignPath = (state: StudioRuntimeState) =>
  path.join(state.paths.stateDir, 'existing-design.json');

const MAX_SOURCE_FILE_BYTES = { figma: 50 * 1024 * 1024, image: 25 * 1024 * 1024 } as const;
const OBSERVED_ROLES: readonly ObservedRole[] = [
  'background',
  'text',
  'heading',
  'border',
  'fill',
  'unknown',
];

// Values the host agent saw itself, for example in a JPEG screenshot or a Figma frame it inspected.
function observationsFromAgent(source: Record<string, unknown>): DesignObservations {
  const observations = emptyObservations();
  const origin = asString(source['note']) ?? 'values the agent observed';
  const items = (key: string) => (Array.isArray(source[key]) ? (source[key] as unknown[]) : []);
  for (const item of items('colors')) {
    const record = typeof item === 'string' ? { value: item } : asRecord(item);
    const hex = asString(record?.['value'])?.trim().toUpperCase();
    if (!hex || !/^#[0-9A-F]{6}$/.test(hex)) {
      throw new Error(`Observed color "${String(record?.['value'])}" must be #RRGGBB.`);
    }
    const role = asString(record?.['role']) as ObservedRole | undefined;
    observe(observations, 'colors', hex, origin, {
      role: role && OBSERVED_ROLES.includes(role) ? role : 'unknown',
      name: asString(record?.['name']),
    });
  }
  for (const family of items('fontFamilies')) {
    if (typeof family === 'string' && family.trim()) {
      observe(observations, 'fontFamilies', family.trim(), origin, { role: 'text' });
    }
  }
  for (const key of ['fontSizes', 'radii', 'spacings'] as const) {
    for (const value of items(key)) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        observe(observations, key, value, origin);
      }
    }
  }
  for (const item of items('components')) {
    const record = asRecord(item);
    const name = asString(record?.['name']);
    if (!name) continue;
    const variants: Record<string, string[]> = {};
    for (const [prop, values] of Object.entries(asRecord(record?.['variants']) ?? {})) {
      variants[prop] = asStringArray(values) ?? [];
    }
    observeComponent(observations, name, variants, origin);
  }
  observations.sources.push({ kind: 'observed', origin });
  return observations;
}

async function observeExistingSource(
  source: Record<string, unknown>,
  state: StudioRuntimeState,
  offline: boolean,
): Promise<DesignObservations> {
  const kind = asString(source['kind']);
  const rel = (filePath: string) => path.relative(state.paths.workspaceRoot, filePath) || '.';
  const readPath = (limit: number) => {
    const raw = asString(source['path']);
    if (!raw) throw new Error(`A "${kind}" source needs "path".`);
    const filePath = resolveSafeInputPath(raw, state);
    if (statSync(filePath).size > limit) {
      throw new Error(
        `"${path.basename(filePath)}" is larger than ${limit / 1024 / 1024} MB. Export a smaller part.`,
      );
    }
    return filePath;
  };
  if (kind === 'code') {
    return observeProject(resolveSafeInputPath(asString(source['path']) ?? '.', state));
  }
  if (kind === 'url') {
    const url = asString(source['url']);
    if (!url) throw new Error('A "url" source needs "url".');
    try {
      return await observeWebsite(url, { offline, allowPrivateNetwork: state.allowPrivateNetwork });
    } catch (error) {
      const message = (error as Error).message;
      if (!/^HTTP \d+/.test(message)) throw error;
      // Many sites refuse requests that do not come from a browser.
      throw new Error(
        `${message} Save the page with its stylesheets into the project and pass it as a "code" source, or pass a PNG screenshot as an "image" source.`,
      );
    }
  }
  if (kind === 'figma') {
    const filePath = readPath(MAX_SOURCE_FILE_BYTES.figma);
    return observeFigmaJson(readJsonFileSafe<unknown>(filePath, 'Figma file'), rel(filePath));
  }
  if (kind === 'image') {
    const filePath = readPath(MAX_SOURCE_FILE_BYTES.image);
    return observeImage(readFileSync(filePath), rel(filePath));
  }
  if (kind === 'observed') return observationsFromAgent(source);
  throw new Error(`Unknown source kind "${kind}". Expected code, url, figma, image or observed.`);
}

function existingDesignDecision(foundation: AdoptedFoundation): DecisionRationale {
  return {
    id: 'decision-existing-design',
    title: 'Keep the existing brand',
    purpose: 'Build the system on the values the project already uses.',
    chosen: foundation.mapping.map((entry) => `${entry.token} = ${entry.value}`).join('; '),
    alternatives: [
      {
        option: 'Use the direction values only',
        rejectedReason: 'The project already has a brand that people recognize.',
      },
    ],
    impact: foundation.mapping.map((entry) => entry.token),
    verificationStatus: 'verified',
    sources: foundation.sources.map((source) => `${source.kind}: ${source.origin}`),
    decidedAt: new Date().toISOString(),
  };
}

function readExistingDesign(state: StudioRuntimeState): DesignObservations {
  const raw = readRecordsFile(existingDesignPath(state));
  if (raw === undefined) {
    throw new Error('No existing design has been read yet. Call dss_adopt_existing_design first.');
  }
  return raw as DesignObservations;
}

function writePreferences(state: StudioRuntimeState, store: PreferenceStore): void {
  writePrivateFileAtomic(
    preferencesPath(state),
    `${JSON.stringify(store.toJSON({ includeAllForPersistence: true }), null, 2)}\n`,
  );
}

function getSchedulerForState(
  state: StudioRuntimeState,
  historyPathOverride?: string,
): TriggerScheduler {
  if (historyPathOverride) {
    const canonical = resolveSafeStateHistoryPath(
      historyPathOverride,
      state,
      'scheduler historyPath',
    );
    return new TriggerScheduler({
      historyPath: canonical,
      loop: state.improvementLoop,
      telemetryStore: state.telemetryStore,
      failureStore: state.failureStore,
    });
  }
  let scheduler = schedulerByState.get(state);
  if (!scheduler) {
    scheduler = new TriggerScheduler({
      historyPath: path.join(state.paths.stateDir, 'self-improvement', 'scheduler-history.jsonl'),
      loop: state.improvementLoop,
      telemetryStore: state.telemetryStore,
      failureStore: state.failureStore,
    });
    schedulerByState.set(state, scheduler);
  }
  return scheduler;
}

interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: McpToolAnnotations;
}

type McpToolHandler = (
  args: Record<string, unknown>,
  state: StudioRuntimeState,
) => Promise<unknown> | unknown;

export interface RegisteredMcpTool {
  definition: McpToolDefinition;
  handler: McpToolHandler;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string');
}

function resolveBrief(
  args: Record<string, unknown>,
  continued?: ProjectBrief | null,
): ProjectBrief {
  const briefArg = asRecord(args['brief']);
  const statedDomain = asString(briefArg?.['domain']) ?? asString(args['domain']);
  const statedProjectId = asString(briefArg?.['projectId']) ?? asString(args['projectId']);
  const sameProject =
    continued &&
    (statedDomain === undefined || statedDomain === continued.domain) &&
    (statedProjectId === undefined || statedProjectId === continued.projectId)
      ? continued
      : undefined;

  const statedPrompt = asString(briefArg?.['prompt']) ?? asString(args['prompt']);
  const prompt = statedPrompt ?? sameProject?.prompt ?? 'Modern web design system';
  const inherit = <V>(inferred: V | undefined, previous: V | undefined): V | undefined =>
    statedPrompt ? (inferred ?? previous) : (previous ?? inferred);
  const nonEmpty = (list: string[]): string[] | undefined => (list.length > 0 ? list : undefined);

  const classified = classifyInputSpecificity(prompt);
  const domain = (statedDomain ??
    continued?.domain ??
    classified.signals.domain ??
    'universal') as DomainKind;
  const locale = (asString(briefArg?.['locale']) ??
    asString(args['locale']) ??
    continued?.locale ??
    classified.signals.locale ??
    'ko-KR') as LocaleCode;

  const explicitName =
    asString(briefArg?.['name']) ??
    asString(args['systemName']) ??
    asString(args['brandName']) ??
    asString(args['name']) ??
    (statedPrompt ? extractExplicitBrandNameFromPrompt(statedPrompt) : undefined) ??
    sameProject?.name;

  return {
    ...sameProject,
    projectId:
      statedProjectId ??
      (sameProject?.locale === locale ? sameProject.projectId : undefined) ??
      `proj-${slugify(domain)}-${slugify(locale)}`,
    ...(explicitName ? { name: explicitName } : {}),
    prompt,
    domain,
    locale,
    targetAudience:
      asString(briefArg?.['targetAudience']) ??
      inherit(classified.signals.audience, sameProject?.targetAudience),
    platforms: asStringArray(briefArg?.['platforms']) ??
      inherit(nonEmpty(classified.signals.platforms), sameProject?.platforms) ?? ['web', 'mobile'],
    accessibilityTarget:
      asString(briefArg?.['accessibilityTarget']) ??
      inherit(classified.signals.accessibilityTargets[0], sameProject?.accessibilityTarget) ??
      'WCAG-AA',
    constraints:
      asStringArray(briefArg?.['constraints']) ??
      inherit(nonEmpty(classified.signals.constraints), sameProject?.constraints) ??
      [],
    typePresetIds:
      asStringArray(briefArg?.['typePresetIds']) ??
      asStringArray(args['typePresetIds']) ??
      sameProject?.typePresetIds,
    styleIds:
      asStringArray(briefArg?.['styleIds']) ??
      asStringArray(args['styleIds']) ??
      sameProject?.styleIds,
    brandFamilyId:
      asString(briefArg?.['brandFamilyId']) ??
      asString(args['brandFamilyId']) ??
      sameProject?.brandFamilyId,
    visibility:
      (asString(briefArg?.['visibility']) as KnowledgeVisibility | undefined) ??
      sameProject?.visibility ??
      'public',
  };
}

function readProjectRequest(
  args: Record<string, unknown>,
  state: StudioRuntimeState,
  directionId?: string,
): ProjectRequest {
  const briefArg = asRecord(args['brief']);
  const read = (key: string): string | undefined =>
    asString(briefArg?.[key]) ?? asString(args[key]);
  const prompt = read('prompt');
  const { domain, locale } = prompt ? classifyInputSpecificity(prompt).signals : {};
  return {
    stated: {
      projectId: read('projectId'),
      name: resolveBrief(args).name,
      domain: read('domain') as DomainKind | undefined,
      locale: read('locale') as LocaleCode | undefined,
    },
    inferred: { domain, locale },
    statesBrief: ['prompt', 'domain', 'locale', 'projectId'].some((key) => read(key)),
    directionId,
    looseDirections: state.directions,
    resolveBrief: (continued) => resolveBrief(args, continued),
  };
}

function projectFolder(brief: ProjectBrief): string {
  const slug = slugify(brief.projectId);
  const id =
    slug === brief.projectId ? slug : `${slug}-${deterministicHash(brief.projectId).toString(36)}`;
  return brief.name ? `${id}--${slugify(brief.name)}` : id;
}

function resolveSpec(args: Record<string, unknown>, state: StudioRuntimeState): DesignSystemSpec {
  const inlineSpec = asRecord(args['spec']);
  if (inlineSpec) {
    return inlineSpec as unknown as DesignSystemSpec;
  }
  const specPath = asString(args['specPath']);
  if (specPath) {
    const resolved = resolveSafeInputPath(specPath, state);
    return readJsonFileSafe<DesignSystemSpec>(resolved, 'Spec file');
  }
  if (state.activeSpec) {
    return state.activeSpec;
  }
  throw new Error(
    'No active DesignSystemSpec in session. Pass "spec", "specPath", or call dss_generate_system / dss_extract_codebase first.',
  );
}

function findSpecOrigin(state: StudioRuntimeState, spec: DesignSystemSpec): SpecOrigin | null {
  const json = JSON.stringify(spec);
  const entry = [...state.specHistory]
    .reverse()
    .find((candidate) => candidate.spec === spec || JSON.stringify(candidate.spec) === json);
  return entry?.origin ?? null;
}

function resolveRenderedHtml(
  args: Record<string, unknown>,
  state: StudioRuntimeState,
  spec: DesignSystemSpec,
): string {
  const html = asString(args['renderedHtml']) ?? asString(args['html']);
  if (html) return html;
  const dirId = asString(args['directionId']);
  const direction =
    state.directions.find((d) => d.id === dirId) ??
    findDirectionOfSpec(state.projects, findSpecOrigin(state, spec));
  if (direction) return direction.prototypeHtml;
  return `<!doctype html><html><body><header role="banner"><nav aria-label="Main"></nav></header><main><h1>${spec.name}</h1><p>${spec.description}</p><button type="button" style="min-height:44px;padding:10px 16px;">Action</button></main></body></html>`;
}

export function createToolRegistry(): Map<string, RegisteredMcpTool> {
  const tools: RegisteredMcpTool[] = [
    {
      definition: {
        name: 'dss_classify_and_interview',
        description:
          'Classify natural-language design system requests (Level 1-5), parse typed references, create or advance Guided/Quick/Deep/Autonomous interview sessions, and finalize a ProjectBrief.',
        inputSchema: {
          type: 'object',
          properties: {
            input: { type: 'string', description: 'Natural-language request text.' },
            mode: { type: 'string', enum: ['quick', 'guided', 'deep', 'autonomous'] },
            locale: {
              type: 'string',
              description: 'Optional explicit locale override (e.g. ko-KR, ja-JP, en-US).',
            },
            projectId: {
              type: 'string',
              description: 'Optional explicit projectId for finalized ProjectBrief.',
            },
            systemName: {
              type: 'string',
              description:
                'Design system or brand name. Pass it whenever the user names the system: a prompt is read for a name only after a label such as "brand name:" or "브랜드명:".',
            },
            brandName: {
              type: 'string',
              description: 'Optional explicit brand name alias for systemName.',
            },
            sessionId: {
              type: 'string',
              description: 'Existing interview session ID to answer/finalize.',
            },
            answers: { type: 'object', description: 'Map of questionId -> answer string.' },
            references: {
              type: 'array',
              items: { type: 'object' },
              description: 'Optional raw references to parse.',
            },
            finalize: {
              type: 'boolean',
              description: 'If true, also emit finalized ProjectBrief.',
            },
          },
        },
      },
      handler: (args, state) => {
        const sessionId = asString(args['sessionId']);
        const locale = asString(args['locale']) as LocaleCode | undefined;
        const explicitName = asString(args['systemName']) ?? asString(args['brandName']);
        let session = sessionId ? state.interviews.get(sessionId) : undefined;

        if (!session) {
          const input = asString(args['input']) ?? asString(args['prompt']);
          if (!input) {
            throw new Error(
              'Provide "input" (or existing "sessionId") for dss_classify_and_interview.',
            );
          }
          const mode = asString(args['mode']) as InterviewMode | undefined;
          const sessionOptions =
            locale || explicitName
              ? {
                  ...(locale ? { locale } : {}),
                  ...(explicitName ? { systemName: explicitName } : {}),
                }
              : undefined;
          session = createInterviewSession(input, mode, sessionOptions);
        } else {
          if (locale) {
            session = {
              ...session,
              classification: {
                ...session.classification,
                signals: {
                  ...session.classification.signals,
                  locale,
                },
              },
            };
          }
          if (explicitName) {
            session = {
              ...session,
              systemName: explicitName,
            };
          }
        }

        const answersObj = asRecord(args['answers']);
        if (answersObj) {
          for (const [qId, ans] of Object.entries(answersObj)) {
            if (typeof ans === 'string') {
              session = answerInterviewQuestion(session, qId, ans);
            }
          }
        }

        state.interviews.set(session.id, session);

        const rawRefs = Array.isArray(args['references'])
          ? (args['references'] as RawReferenceInput[])
          : undefined;
        const parsedReferences = rawRefs ? parseReferences(rawRefs) : [];
        const brief =
          asBoolean(args['finalize']) || session.readyToGenerate
            ? finalizeInterviewToBrief(session, asString(args['projectId']), {
                ...(locale ? { locale } : {}),
                ...(explicitName ? { name: explicitName } : {}),
              })
            : undefined;

        return {
          session,
          classification: session.classification,
          parsedReferences,
          brief,
        };
      },
    },

    {
      definition: {
        name: 'dss_research',
        description:
          'Run market, competitor, target user, UI library, and KnowledgeCatalog research for a domain/locale brief (supports offline local-only mode).',
        inputSchema: {
          type: 'object',
          properties: {
            prompt: { type: 'string' },
            domain: { type: 'string' },
            locale: { type: 'string' },
            brief: { type: 'object' },
            offline: { type: 'boolean' },
            maxPatterns: { type: 'number' },
          },
        },
      },
      handler: (args, state) => {
        const brief = resolveBrief(args);
        return researchDomain(brief, state.catalog, {
          offline: asBoolean(args['offline']) ?? false,
          maxPatterns: asNumber(args['maxPatterns']) ?? 10,
        });
      },
    },

    {
      definition: {
        name: 'dss_propose_directions',
        description:
          'Generate 3 structurally distinct, interactive desktop/mobile design direction prototypes using identical service content and validate structural diversity.',
        inputSchema: {
          type: 'object',
          properties: {
            prompt: { type: 'string' },
            domain: { type: 'string' },
            locale: { type: 'string' },
            systemName: {
              type: 'string',
              description:
                'Design system or brand name. Pass it whenever the user names the system: a prompt is read for a name only after a label such as "brand name:" or "브랜드명:".',
            },
            brandName: {
              type: 'string',
              description: 'Optional explicit brand name alias for systemName.',
            },
            brief: { type: 'object' },
            outDir: {
              type: 'string',
              description: 'Optional directory to write interactive HTML prototypes.',
            },
            includeHtml: {
              type: 'boolean',
              description:
                'Include full prototypeHtml in JSON response (default false for compactness).',
            },
          },
        },
      },
      handler: (args, state) => {
        const resolved = resolveProject(state.projects, readProjectRequest(args, state));
        const { brief } = resolved;
        const candidates = generateThreeDirections({ brief });
        const diversity = validateDirectionDiversity(candidates);
        state.projects = commitProposal(state.projects, resolved, {
          directions: candidates,
          directionId: candidates.at(-1)!.id,
        });
        state.directions = candidates;
        state.activeCandidateSource = 'direction';

        const writtenFiles: string[] = [];
        const outDirArg = asString(args['outDir']);
        if (outDirArg) {
          const outDir = resolveSafeOutputPath(outDirArg, state);
          mkdirSync(outDir, { recursive: true });
          for (const c of candidates) {
            const file = path.join(outDir, `${c.id}.html`);
            writeFileSync(file, c.prototypeHtml, 'utf8');
            writtenFiles.push(file);
          }
          const summaryFile = path.join(outDir, 'directions.json');
          writeFileSync(
            summaryFile,
            `${JSON.stringify({ brief, diversity, candidates: candidates.map(({ prototypeHtml: _h, viewports: _v, ...rest }) => rest) }, null, 2)}\n`,
            'utf8',
          );
          writtenFiles.push(summaryFile);
        }

        const includeHtml = asBoolean(args['includeHtml']) ?? false;
        return {
          brief,
          diversity,
          writtenFiles,
          directions: candidates.map((c) => ({
            id: c.id,
            label: c.label,
            concept: c.concept,
            summary: c.summary,
            tokens: c.tokens,
            interactiveFeatures: c.interactiveFeatures,
            desktopViewportWidth: c.viewports.desktop.width,
            mobileViewportWidth: c.viewports.mobile.width,
            ...(includeHtml ? { prototypeHtml: c.prototypeHtml } : {}),
          })),
        };
      },
    },

    {
      definition: {
        name: 'dss_remix_directions',
        description:
          'Combine elements (atmosphere, typography, buttons, cards, layout, colors, motion) from proposed design directions and reconcile style/geometry conflicts.',
        inputSchema: {
          type: 'object',
          properties: {
            atmosphereFrom: {
              type: 'string',
              description: 'Direction candidate ID for base atmosphere.',
            },
            typographyFrom: { type: 'string' },
            buttonsFrom: { type: 'string' },
            cardsFrom: { type: 'string' },
            layoutFrom: { type: 'string' },
            colorsFrom: { type: 'string' },
            motionFrom: { type: 'string' },
            motionAdjustment: {
              type: 'string',
              enum: ['more-restrained', 'keep', 'more-expressive'],
            },
            densityAdjustment: { type: 'string', enum: ['more-airy', 'keep', 'more-dense'] },
            candidates: { type: 'array', items: { type: 'object' } },
          },
          required: ['atmosphereFrom'],
        },
      },
      handler: (args, state) => {
        const candidates = Array.isArray(args['candidates'])
          ? (args['candidates'] as DirectionCandidate[])
          : state.directions;
        if (candidates.length === 0) {
          throw new Error(
            'No direction candidates available. Call dss_propose_directions first or pass "candidates".',
          );
        }
        const atmosphereFrom = asString(args['atmosphereFrom']);
        if (!atmosphereFrom) {
          throw new Error('Missing required parameter "atmosphereFrom".');
        }
        const selection: RemixSelection = {
          atmosphereFrom,
          typographyFrom: asString(args['typographyFrom']),
          buttonsFrom: asString(args['buttonsFrom']),
          cardsFrom: asString(args['cardsFrom']),
          layoutFrom: asString(args['layoutFrom']),
          colorsFrom: asString(args['colorsFrom']),
          motionFrom: asString(args['motionFrom']),
          motionAdjustment: asString(
            args['motionAdjustment'],
          ) as RemixSelection['motionAdjustment'],
          densityAdjustment: asString(
            args['densityAdjustment'],
          ) as RemixSelection['densityAdjustment'],
        };
        const result = remixDirections(candidates, selection);
        state.directions = [
          ...candidates.filter((c) => c.id !== result.candidate.id),
          result.candidate,
        ];
        state.activeCandidateSource = 'direction';
        const record = findDirectionsRecord(state.projects);
        if (record) applyRemix(record, state.directions, result.candidate.id);
        return {
          candidate: {
            id: result.candidate.id,
            label: result.candidate.label,
            concept: result.candidate.concept,
            summary: result.candidate.summary,
            tokens: result.candidate.tokens,
            interactiveFeatures: result.candidate.interactiveFeatures,
          },
          sourceMap: result.sourceMap,
          conflictsDetected: result.conflictsDetected,
          reconciliations: result.reconciliations,
        };
      },
    },

    {
      definition: {
        name: 'dss_apply_feedback',
        description:
          'Interpret subjective/emotional feedback (e.g., "너무 AI 같아", "좀 더 쫀득하게", "답답해") into concrete token, layout, typography, and motion deltas with before/after preview.',
        inputSchema: {
          type: 'object',
          properties: {
            feedback: {
              type: 'string',
              description: 'Emotional/subjective feedback in Korean, Japanese, or English.',
            },
            directionId: {
              type: 'string',
              description:
                'Optional cached direction/remix candidate ID to target directly (takes precedence over active session spec).',
            },
            spec: {
              type: 'object',
              description: 'Optional DesignSystemSpec; defaults to active session spec.',
            },
            specPath: { type: 'string' },
          },
          required: ['feedback'],
        },
      },
      handler: (args, state) => {
        const feedback = asString(args['feedback']);
        if (!feedback) {
          throw new Error('Missing required parameter "feedback".');
        }
        const synthesizeSpecFromDirection = (dir: DirectionCandidate): DesignSystemSpec => ({
          id: dir.id,
          name: dir.concept,
          version: '0.1.0',
          description: dir.summary,
          principles: ['Intentional hierarchy', 'Accessible contrast'],
          tokens: [
            {
              id: 'color-brand-primary',
              name: 'color.brand.primary',
              category: 'color',
              tier: 'semantic',
              value: dir.tokens.colors.primary,
            },
            {
              id: 'color-surface-default',
              name: 'color.surface.default',
              category: 'color',
              tier: 'semantic',
              value: dir.tokens.colors.surface,
            },
            {
              id: 'radius-md',
              name: 'radius.md',
              category: 'radius',
              tier: 'semantic',
              value: `${dir.tokens.shape.radiusMdPx}px`,
            },
            {
              id: 'space-card-padding',
              name: 'space.cardPadding',
              category: 'spacing',
              tier: 'semantic',
              value: `${dir.tokens.spacing.cardPaddingPx}px`,
            },
            {
              id: 'typography-line-height-body',
              name: 'typography.lineHeight.body',
              category: 'typography',
              tier: 'semantic',
              value: String(dir.tokens.typography.lineHeight),
            },
          ],
          components: [],
          decisions: [],
        });

        const hasExplicitSpec = Boolean(asRecord(args['spec']) || asString(args['specPath']));
        const dirId = asString(args['directionId']);
        let spec: DesignSystemSpec;
        let origin: SpecOrigin | null;

        if (hasExplicitSpec) {
          spec = resolveSpec(args, state);
          origin = findSpecOrigin(state, spec);
        } else if (!dirId && state.activeCandidateSource === 'spec' && state.activeSpec) {
          spec = state.activeSpec;
          origin = findSpecOrigin(state, spec);
        } else {
          const dir = dirId
            ? state.directions.find((d) => d.id === dirId)
            : state.directions.at(-1);
          if (!dir) {
            throw new Error(
              dirId
                ? `Cached direction "${dirId}" not found. Call dss_propose_directions / dss_remix_directions first or pass "spec".`
                : 'No active DesignSystemSpec found. Call dss_generate_system first or pass "spec".',
            );
          }
          const record = findDirectionsRecord(state.projects);
          const earlier = record?.feedback.find((entry) => entry.directionId === dir.id);
          origin = record ? originOf(record, dir.id, true) : null;
          const preview = synthesizeSpecFromDirection(dir);
          spec = {
            ...preview,
            tokens: overlayTokens(preview.tokens, earlier?.tokens ?? []),
            decisions: earlier?.decisions ?? [],
          };
        }

        const prevDecisionCount = spec.decisions.length;
        const result = interpretEmotionalFeedback(feedback, spec);
        const allDeltas = [
          ...result.tokenDeltas,
          ...result.layoutDeltas,
          ...result.motionDeltas,
          ...result.typographyDeltas,
        ];
        const changed = new Set(allDeltas.map((delta) => delta.property));
        addFeedback(
          state.projects,
          origin,
          result.updatedSpec.tokens.filter((token) => changed.has(token.name)),
          result.updatedSpec.decisions.slice(prevDecisionCount),
        );
        updateFailureStore(failureRecordsPath(state), state.failureStore, (store) =>
          recordFailureToStore(store, feedbackFailure(spec, result)),
        );

        const rev = state.pushSpecRevision(
          result.updatedSpec,
          'emotional-feedback',
          `Applied feedback "${feedback}" (${result.matchedCues.join(', ')})`,
          origin,
        );

        return {
          revision: rev.revision,
          feedback: result.feedback,
          matchedCues: result.matchedCues,
          interpretation: result.interpretation,
          rationale: result.rationale,
          tokenDeltas: result.tokenDeltas,
          layoutDeltas: result.layoutDeltas,
          motionDeltas: result.motionDeltas,
          typographyDeltas: result.typographyDeltas,
          beforeAfterPreview: {
            beforeSummary: result.beforeAfterPreview.beforeSummary,
            afterSummary: result.beforeAfterPreview.afterSummary,
            cssDiff: result.beforeAfterPreview.cssDiff,
          },
          specId: result.updatedSpec.id,
          tokenCount: result.updatedSpec.tokens.length,
        };
      },
    },

    {
      definition: {
        name: 'dss_generate_system',
        description:
          'Generate a complete Design System bundle (SSOT spec, AI manifest, DTCG tokens, CSS custom properties, React TSX components, branded Docs Site + Playground, Figma assets JSON, and desktop/mobile service examples). Call it with systemName or brief.projectId to continue that project, with directionId to continue the proposed project, or with neither and no brief to continue the last project. An unnamed brief continues the last project with the same domain and locale, so give each separate project its own systemName or brief.projectId. A project keeps its chosen direction, and each direction keeps the feedback given on it, until you propose new directions.',
        inputSchema: {
          type: 'object',
          properties: {
            prompt: { type: 'string' },
            domain: { type: 'string' },
            locale: { type: 'string' },
            systemName: {
              type: 'string',
              description:
                'Design system or brand name. Pass it whenever the user names the system: a prompt is read for a name only after a label such as "brand name:" or "브랜드명:".',
            },
            brandName: {
              type: 'string',
              description: 'Optional explicit brand name alias for systemName.',
            },
            brief: { type: 'object' },
            scale: {
              type: 'string',
              enum: ['starter', 'standard', 'professional', 'enterprise', 'adaptive'],
            },
            distribution: {
              type: 'string',
              enum: ['source-copy', 'package', 'registry'],
              description:
                'Optional distribution axis override (source-copy, package, or registry).',
            },
            version: { type: 'string' },
            directionId: {
              type: 'string',
              description: 'Optional cached direction/remix candidate ID to apply.',
            },
            outDir: {
              type: 'string',
              description:
                'Output directory path (defaults to <stateDir>/generated/<projectId>--<name>).',
            },
            useExistingDesign: {
              type: 'boolean',
              description:
                'Keep the brand colors, fonts, radii and spacing read by dss_adopt_existing_design.',
            },
          },
        },
      },
      handler: (args, state) => {
        const directionId = asString(args['directionId']);
        const resolved = resolveProject(
          state.projects,
          readProjectRequest(args, state, directionId),
        );
        const { brief, direction: chosenDirection, feedback } = resolved;
        const scale = (asString(args['scale']) as ComponentScale | undefined) ?? 'adaptive';
        const distributionArg = asString(args['distribution']);
        if (
          distributionArg &&
          distributionArg !== 'source-copy' &&
          distributionArg !== 'package' &&
          distributionArg !== 'registry'
        ) {
          throw new Error(
            `Invalid "distribution" value "${distributionArg}". Expected one of: source-copy, package, registry.`,
          );
        }
        const distribution = distributionArg as DistributionAxis | undefined;
        const version = asString(args['version']) ?? '1.0.0';
        if (directionId && !chosenDirection) {
          throw new Error(
            `Cached direction "${directionId}" not found. Call dss_propose_directions / dss_remix_directions first or omit "directionId".`,
          );
        }

        const existing = asBoolean(args['useExistingDesign'])
          ? deriveFoundation(readExistingDesign(state))
          : undefined;
        // Feedback comes later than the existing design, so its tokens win.
        const overrides = [
          ...(existing?.tokenOverrides ?? []),
          ...(feedback ? structuredClone(feedback.tokens) : []),
        ];
        const tokenOverrides = overrides.length > 0 ? overrides : undefined;
        const decisions = [
          ...(existing ? [existingDesignDecision(existing)] : []),
          ...(feedback ? structuredClone(feedback.decisions) : []),
        ];
        const extraDecisions = decisions.length > 0 ? decisions : undefined;

        const outDirArg = asString(args['outDir']);
        const outDir = outDirArg
          ? resolveSafeOutputPath(outDirArg, state)
          : path.join(state.paths.stateDir, 'generated', projectFolder(brief));

        const report = generateDesignSystemBundle(
          {
            brief,
            version,
            scale,
            ...(distribution ? { distribution } : {}),
            chosenDirection,
            knowledgeCatalog: state.catalog,
            ...(tokenOverrides ? { tokenOverrides } : {}),
            ...(extraDecisions ? { extraDecisions } : {}),
          },
          outDir,
        );

        const existingDesign = existing && {
          ...deriveFoundation(readExistingDesign(state), {
            generatedComponentNames: report.spec.components.map((component) => component.name),
          }),
          tokenOverrides: undefined,
        };
        if (existingDesign) {
          writeFileSync(
            path.join(report.outputDir, 'spec', 'existing-design.json'),
            `${JSON.stringify(existingDesign, null, 2)}\n`,
            'utf8',
          );
        }

        state.activeCandidateSource = 'spec';
        state.projects = commitGeneration(state.projects, resolved, {});
        state.directions = findDirectionsRecord(state.projects)?.directions ?? state.directions;

        const rev = state.pushSpecRevision(
          report.spec,
          'dss_generate_system',
          `Generated ${report.spec.name} v${report.spec.version} (${scale})`,
          originOf(state.projects[0]!, chosenDirection?.id ?? null),
        );

        return {
          revision: rev.revision,
          outputDir: report.outputDir,
          systemId: report.spec.id,
          systemName: report.spec.name,
          version: report.spec.version,
          urn: report.spec.urn,
          appliedDirectionId: chosenDirection?.id ?? null,
          feedbackApplied: Boolean(feedback),
          ...(existingDesign
            ? {
                existingDesign: {
                  mapping: existingDesign.mapping.map((entry) => ({
                    ...entry,
                    cssVar: `--dss-${entry.token.replace(/\./g, '-')}`,
                  })),
                  components: existingDesign.components,
                  unresolved: existingDesign.unresolved,
                },
              }
            : {}),
          tokenCount: report.spec.tokens.length,
          componentCount: report.spec.components.length,
          writtenFilesCount: report.writtenFiles.length,
          writtenFiles: report.writtenFiles,
          brand: {
            name: report.brand.name,
            philosophy: report.brand.philosophy,
            identityAnchorHash: report.brand.identityAnchorHash,
          },
          specPath: path.join(report.outputDir, 'spec', 'design-system.spec.json'),
          spec: report.spec,
        };
      },
    },

    {
      definition: {
        name: 'dss_adopt_existing_design',
        description:
          'Read designs a project already has (its code, a live website, Figma JSON exports, PNG screenshots, or values you observed yourself) and derive the brand colors, fonts, radii, spacing and components to keep. Saves the observations to .dss/existing-design.json. Call dss_generate_system with useExistingDesign: true next. JPEG screenshots are not decoded: look at them and pass what you see as an "observed" source.',
        inputSchema: {
          type: 'object',
          properties: {
            sources: {
              type: 'array',
              description:
                'Each item: {kind:"code", path?} (default "."), {kind:"url", url}, {kind:"figma", path} (Figma file, Variables or DTCG/Tokens Studio JSON), {kind:"image", path} (PNG), or {kind:"observed", colors?:[{value:"#RRGGBB", role?, name?}], fontFamilies?, fontSizes?, radii?, spacings?, components?:[{name, variants}], note?}.',
              items: {
                type: 'object',
                properties: {
                  kind: { type: 'string', enum: ['code', 'url', 'figma', 'image', 'observed'] },
                  path: { type: 'string' },
                  url: { type: 'string' },
                },
                required: ['kind'],
              },
            },
            offline: { type: 'boolean', description: 'Refuse url sources (default false).' },
          },
          required: ['sources'],
        },
      },
      handler: async (args, state) => {
        const sources = Array.isArray(args['sources'])
          ? args['sources'].map((item) => asRecord(item) ?? {})
          : [];
        if (sources.length === 0) {
          throw new Error('dss_adopt_existing_design requires a non-empty "sources" array.');
        }
        const offline = asBoolean(args['offline']) ?? false;
        const read: DesignObservations[] = [];
        for (const source of sources) {
          read.push(await observeExistingSource(source, state, offline));
        }
        const observations = mergeObservations(...read);
        writePrivateFileAtomic(
          existingDesignPath(state),
          `${JSON.stringify(observations, null, 2)}\n`,
        );
        const foundation = deriveFoundation(observations);
        return {
          savedTo: existingDesignPath(state),
          foundation,
          observed: {
            colors: observations.colors.length,
            fontFamilies: observations.fontFamilies.map((entry) => entry.value),
            radii: observations.radii.map((entry) => entry.value),
            components: observations.components.map((entry) => entry.name),
          },
          sources: observations.sources,
          next: `Call dss_generate_system with useExistingDesign: true${
            foundation.locale ? ` and locale "${foundation.locale}"` : ''
          }.`,
        };
      },
    },
    {
      definition: {
        name: 'dss_extract_codebase',
        description:
          'Scan an existing project codebase (CSS/SCSS/TS/TSX/JS/JSX) to extract draft tokens, components, and styling inconsistencies into a draft DesignSystemSpec.',
        inputSchema: {
          type: 'object',
          properties: {
            projectDir: { type: 'string', description: 'Directory to scan.' },
            outPath: {
              type: 'string',
              description: 'Optional file path to save the extracted draftSpec JSON.',
            },
            setActive: {
              type: 'boolean',
              description: 'Set extracted draft spec as active session spec (default true).',
            },
          },
          required: ['projectDir'],
        },
      },
      handler: (args, state) => {
        const projectDirArg = asString(args['projectDir']);
        if (!projectDirArg) {
          throw new Error('Missing required parameter "projectDir".');
        }
        const projectDir = resolveSafeInputPath(projectDirArg, state);
        const report = extractFromCodebase(projectDir);

        const outPathArg = asString(args['outPath']);
        let writtenPath: string | undefined;
        if (outPathArg) {
          writtenPath = resolveSafeOutputPath(outPathArg, state);
          mkdirSync(path.dirname(writtenPath), { recursive: true });
          writeFileSync(writtenPath, `${JSON.stringify(report.draftSpec, null, 2)}\n`, 'utf8');
        }

        if (asBoolean(args['setActive']) ?? true) {
          state.pushSpecRevision(
            report.draftSpec,
            'dss_extract_codebase',
            `Extracted draft spec from ${projectDir}`,
            null,
          );
        }

        return {
          ...report,
          writtenPath,
        };
      },
    },

    {
      definition: {
        name: 'dss_audit_project',
        description:
          'Audit a target project directory against an approved DesignSystemSpec for raw hex colors, hardcoded radii, untokenized inline styles, and duplicate component definitions.',
        inputSchema: {
          type: 'object',
          properties: {
            projectDir: { type: 'string' },
            spec: { type: 'object' },
            specPath: { type: 'string' },
          },
          required: ['projectDir'],
        },
      },
      handler: (args, state) => {
        const projectDirArg = asString(args['projectDir']);
        if (!projectDirArg) {
          throw new Error('Missing required parameter "projectDir".');
        }
        const projectDir = resolveSafeInputPath(projectDirArg, state);
        const spec = resolveSpec(args, state);
        return auditProjectAgainstSystem(projectDir, spec);
      },
    },

    {
      definition: {
        name: 'dss_generate_migration',
        description:
          'Diff two DesignSystemSpec versions and generate a structured migration guide with breaking changes, token/prop/variant diffs, and codemod hints.',
        inputSchema: {
          type: 'object',
          properties: {
            oldSpec: { type: 'object' },
            newSpec: { type: 'object' },
            oldSpecPath: { type: 'string' },
            newSpecPath: { type: 'string' },
            fromRevision: { type: 'number' },
          },
        },
      },
      handler: (args, state) => {
        const loadFromPath = (p?: string): DesignSystemSpec | undefined => {
          if (!p) return undefined;
          const resolved = resolveSafeInputPath(p, state);
          return readJsonFileSafe<DesignSystemSpec>(resolved, 'Spec file');
        };

        const fromRevision = asNumber(args['fromRevision']);
        const oldSpec =
          (asRecord(args['oldSpec']) as unknown as DesignSystemSpec | undefined) ??
          loadFromPath(asString(args['oldSpecPath'])) ??
          (fromRevision
            ? state.specHistory.find((h) => h.revision === fromRevision)?.spec
            : state.specHistory.length >= 2
              ? state.specHistory[state.specHistory.length - 2]?.spec
              : undefined);

        const newSpec =
          (asRecord(args['newSpec']) as unknown as DesignSystemSpec | undefined) ??
          loadFromPath(asString(args['newSpecPath'])) ??
          state.activeSpec ??
          undefined;

        if (!oldSpec || !newSpec) {
          throw new Error(
            'Provide both "oldSpec"/"oldSpecPath" and "newSpec"/"newSpecPath", or have at least 2 spec revisions in session history.',
          );
        }

        return generateMigrationGuide(oldSpec, newSpec);
      },
    },

    {
      definition: {
        name: 'dss_edit_ssot',
        description:
          'Directly edit Design System SSOT token/component properties with ownership checking, merge conflict detection, revision history recording, and optional graph evidence invalidation.',
        inputSchema: {
          type: 'object',
          properties: {
            edits: {
              type: 'array',
              description:
                'Array of { propertyPath, value, channel?, actor?, rationale?, targetUrns? }',
              items: { type: 'object' },
            },
            spec: { type: 'object' },
            specPath: { type: 'string' },
            autoResolveByExclusiveOwner: { type: 'boolean' },
          },
          required: ['edits'],
        },
      },
      handler: (args, state) => {
        const spec = resolveSpec(args, state);
        const rawEdits = Array.isArray(args['edits']) ? args['edits'] : [];
        if (rawEdits.length === 0) {
          throw new Error('Provide non-empty "edits" array for dss_edit_ssot.');
        }

        const now = new Date().toISOString();
        const proposals: PropertyEditProposal[] = rawEdits.map((raw) => {
          const item = asRecord(raw);
          const propertyPath = asString(item?.['propertyPath']);
          if (!propertyPath) {
            throw new Error('Each edit requires a non-empty "propertyPath".');
          }
          const channel = (asString(item?.['channel']) ??
            'studio') as PropertyEditProposal['change']['channel'];
          return {
            propertyPath,
            targetUrns: (asStringArray(item?.['targetUrns']) as GraphUrn[] | undefined) ?? [],
            change: {
              actor: asString(item?.['actor']) ?? 'mcp-user',
              channel,
              value: item?.['value'],
              rationale: asString(item?.['rationale']) ?? `SSOT edit on ${propertyPath}`,
              timestamp: now,
            },
          };
        });

        const baseProperties = extractSpecPropertyMap(spec);
        const ownershipRules = collectSpecOwnershipRules(
          spec,
          proposals.map((p) => p.propertyPath),
        );
        const mergeResult = mergeSpecChanges({
          baseProperties,
          ownershipRules,
          proposals,
          graphStore: state.graphStore,
          autoResolveByExclusiveOwner: asBoolean(args['autoResolveByExclusiveOwner']) ?? false,
        });

        const updatedSpec = applyMergedPropertiesToSpec(spec, mergeResult.mergedProperties);
        const rev = state.pushSpecRevision(
          updatedSpec,
          'dss_edit_ssot',
          `Edited ${mergeResult.autoMerged.length} property(s), ${mergeResult.conflicts.length} conflict(s)`,
          findSpecOrigin(state, spec),
        );

        let mergeId: string | undefined;
        if (mergeResult.conflicts.length > 0) {
          mergeId = `merge_${Date.now()}_${state.pendingMerges.size + 1}`;
          state.pendingMerges.set(mergeId, { mergeResult, spec: updatedSpec, origin: rev.origin });
        }

        return {
          revision: rev.revision,
          mergeId,
          status: mergeResult.status,
          autoMerged: mergeResult.autoMerged,
          conflicts: mergeResult.conflicts,
          updatedSpec,
        };
      },
    },

    {
      definition: {
        name: 'dss_history_rollback',
        description:
          'Inspect SSOT revision history or roll back the active DesignSystemSpec to a previous revision.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'rollback'] },
            targetRevision: {
              type: 'number',
              description: 'Revision number to restore when action is "rollback".',
            },
          },
        },
      },
      handler: (args, state) => {
        const action = asString(args['action']) ?? 'list';
        if (action === 'list') {
          return {
            currentRevision: state.specHistory.length,
            revisions: state.specHistory.map((entry) => ({
              revision: entry.revision,
              timestamp: entry.timestamp,
              actor: entry.actor,
              summary: entry.summary,
              specId: entry.spec.id,
              version: entry.spec.version,
              tokenCount: entry.spec.tokens.length,
            })),
          };
        }

        const targetRevision = asNumber(args['targetRevision']);
        if (!targetRevision) {
          throw new Error('Provide "targetRevision" when action is "rollback".');
        }
        const found = state.specHistory.find((h) => h.revision === targetRevision);
        if (!found) {
          throw new Error(`Revision ${targetRevision} not found in session history.`);
        }
        restoreFeedback(state.projects, found.origin, found.feedback);
        const restored = state.pushSpecRevision(
          found.spec,
          'dss_history_rollback',
          `Rolled back to revision ${targetRevision} (${found.summary})`,
          found.origin,
        );
        return {
          rolledBackTo: targetRevision,
          newRevision: restored.revision,
          specId: restored.spec.id,
          version: restored.spec.version,
        };
      },
    },

    {
      definition: {
        name: 'dss_inherit',
        description:
          'Share one base design system across projects (Q25). "create" makes a child system from a base spec (spec, specPath such as a generated project\'s spec/design-system.spec.json, or the active spec) with local overrides and pins the base version. "plan" compares the pinned base with a newer base (spec or specPath) and sorts upstream changes into safe, conflicting (local override or protected path) and breaking. "apply" adopts the chosen changes, keeps local overrides and pins the newer version. Breaking changes are adopted only with a humanApprovalToken that a person creates by typing "yes" in `dss inherit apply --decided-by <name>`; without one they stay pending. The child is saved in <stateDir>/inherited/<childId>.json and its effective spec becomes the active spec.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['create', 'plan', 'apply'] },
            childId: {
              type: 'string',
              description: 'Child system ID in lowercase letters, digits and hyphens.',
            },
            name: { type: 'string', description: 'Child system name ("create").' },
            version: { type: 'string', description: 'Child system version ("create").' },
            spec: { type: 'object' },
            specPath: { type: 'string' },
            protectedPaths: {
              type: 'array',
              items: { type: 'string' },
              description: 'Paths such as "tokens.color.*" that upstream may never overwrite.',
            },
            tokenOverrides: { type: 'object', description: 'Token ID to changed fields.' },
            localTokens: { type: 'array', items: { type: 'object' } },
            componentOverrides: { type: 'object', description: 'Component ID to changed fields.' },
            localComponents: { type: 'array', items: { type: 'object' } },
            includePaths: {
              type: 'array',
              items: { type: 'string' },
              description: 'Upstream change paths to adopt ("apply"). Default: all.',
            },
            excludePaths: { type: 'array', items: { type: 'string' } },
            acceptConflictingPaths: {
              type: 'array',
              items: { type: 'string' },
              description: 'Paths where the upstream change replaces the local override.',
            },
            decidedBy: { type: 'string' },
            humanApprovalToken: {
              type: 'string',
              description: 'Single-use token a person created to approve the breaking changes.',
            },
          },
          required: ['action', 'childId'],
        },
      },
      handler: (args, state) => {
        const action = asString(args['action']);
        const childId = asString(args['childId']) ?? '';
        if (!childId || slugify(childId) !== childId) {
          throw new Error(
            'dss_inherit requires "childId" in lowercase letters, digits and hyphens, such as "partner-app".',
          );
        }
        const recordPath = path.join(state.paths.stateDir, 'inherited', `${childId}.json`);
        const save = (child: InheritedSystemRecord, baseSpec: DesignSystemSpec): void =>
          writePrivateFileAtomic(recordPath, `${JSON.stringify({ child, baseSpec }, null, 2)}\n`);

        if (action === 'create') {
          if (existsSync(recordPath)) {
            throw new Error(
              `Inherited system "${childId}" already exists. Use action "plan" or "apply".`,
            );
          }
          const baseSpec = resolveSpec(args, state);
          const child = createInheritedSystem(baseSpec, {
            id: childId,
            name: asString(args['name']) ?? childId,
            version: asString(args['version']) ?? '1.0.0',
            protectedPaths: asStringArray(args['protectedPaths']),
            tokenOverrides: asRecord(args['tokenOverrides']) as
              | Record<string, Partial<TokenEntry>>
              | undefined,
            localTokens: args['localTokens'] as TokenEntry[] | undefined,
            componentOverrides: asRecord(args['componentOverrides']) as
              | Record<string, Partial<ComponentSpec>>
              | undefined,
            localComponents: args['localComponents'] as ComponentSpec[] | undefined,
          });
          save(child, baseSpec);
          const rev = state.pushSpecRevision(
            resolveEffectiveSpec(baseSpec, child),
            'dss_inherit',
            `Created ${child.name} from ${baseSpec.id} v${baseSpec.version}`,
            null,
          );
          return { child, revision: rev.revision, effectiveSpec: rev.spec };
        }

        if (action !== 'plan' && action !== 'apply') {
          throw new Error('dss_inherit "action" must be "create", "plan" or "apply".');
        }
        const { child, baseSpec } = readJsonFileSafe<{
          child: InheritedSystemRecord;
          baseSpec: DesignSystemSpec;
        }>(recordPath, `Inherited system "${childId}"`);
        if (!asRecord(args['spec']) && !asString(args['specPath'])) {
          throw new Error(`Action "${action}" requires the newer base as "spec" or "specPath".`);
        }
        const targetSpec = resolveSpec(args, state);
        const plan = planUpstreamUpdate(baseSpec, targetSpec, child);
        const approval = {
          reportId: `inherit:${childId}`,
          contentHash: hashContent(JSON.stringify(plan.breakingChanges)),
        };
        if (action === 'plan') return { ...plan, approval };

        const humanApprovalToken = asString(args['humanApprovalToken']);
        const approvalGranted = consumeHumanApprovalToken(state, {
          ...approval,
          token: humanApprovalToken,
          decidedBy: asString(args['decidedBy']) ?? '',
        });
        if (humanApprovalToken && !approvalGranted) {
          throw new Error(
            `humanApprovalToken is not a valid, unused approval by "decidedBy" for the breaking changes of "${childId}" to ${targetSpec.version}.`,
          );
        }
        const result = applySelectiveUpdate(baseSpec, targetSpec, child, {
          includePaths: asStringArray(args['includePaths']),
          excludePaths: asStringArray(args['excludePaths']),
          acceptConflictingPaths: asStringArray(args['acceptConflictingPaths']),
          advancePinnedVersion: true,
          approvalGranted,
        });
        // The pin moves to targetSpec; skipped changes stay pinned in the child's snapshot.
        save(result.updatedChild, targetSpec);
        const rev = state.pushSpecRevision(
          result.effectiveSpec,
          'dss_inherit',
          `Updated ${child.name} to ${targetSpec.id} v${targetSpec.version}`,
          null,
        );
        return {
          ...result,
          revision: rev.revision,
          ...(result.pendingApprovalPaths.length > 0
            ? {
                nextStep: `Breaking changes need a person. They run \`dss inherit apply --child-id ${childId} --spec <newer spec file> --decided-by <their name>\` in a terminal and type "yes".`,
              }
            : {}),
        };
      },
    },

    {
      definition: {
        name: 'dss_preferences',
        description:
          'Manage Personal, Organization, and Project design preferences with strict scope isolation (Q18): list, upsert, delete, or resolve effective preferences.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'upsert', 'delete', 'resolve'] },
            id: { type: 'string' },
            scope: { type: 'string', enum: ['personal', 'organization', 'project'] },
            ownerId: { type: 'string' },
            key: { type: 'string' },
            value: {},
            polarity: { type: 'string', enum: ['prefer', 'avoid', 'rule'] },
            category: { type: 'string' },
            confidential: { type: 'boolean' },
            rationale: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
            context: { type: 'object', description: '{ userId?, organizationId?, projectId? }' },
          },
          required: ['action'],
        },
      },
      handler: (args, state) => {
        const action = asString(args['action']);
        const ctx = asRecord(args['context']) as PreferenceScopeContext | undefined;

        if (action === 'upsert') {
          const scope = asString(args['scope']) as PreferenceScope | undefined;
          const ownerId = asString(args['ownerId']);
          const key = asString(args['key']);
          if (!scope || !ownerId || !key) {
            throw new Error('Preference upsert requires "scope", "ownerId", and "key".');
          }
          const store = readPreferences(state);
          const entry = store.upsert({
            id: asString(args['id']),
            scope,
            ownerId,
            key,
            value: (args['value'] ?? true) as string | number | boolean | Record<string, unknown>,
            polarity: asString(args['polarity']) as 'prefer' | 'avoid' | 'rule' | undefined,
            category: asString(args['category']) as
              | 'visual'
              | 'layout'
              | 'typography'
              | 'motion'
              | 'writing'
              | 'brand'
              | 'general'
              | undefined,
            confidential: asBoolean(args['confidential']),
            rationale: asString(args['rationale']),
            tags: asStringArray(args['tags']),
          });
          writePreferences(state, store);
          return { entry };
        }

        if (action === 'delete') {
          const id = asString(args['id']);
          if (!id) throw new Error('Preference delete requires "id".');
          const store = readPreferences(state);
          const deleted = store.delete(id, ctx);
          if (deleted) writePreferences(state, store);
          return { id, deleted };
        }

        if (action === 'resolve') {
          if (!ctx)
            throw new Error(
              'Preference resolve requires "context" ({ userId?, organizationId?, projectId? }).',
            );
          return {
            context: ctx,
            effectivePreferences: readPreferences(state).resolveEffectivePreferences(ctx),
          };
        }

        return {
          entries: readPreferences(state).list({
            scope: asString(args['scope']) as PreferenceScope | undefined,
            ownerId: asString(args['ownerId']),
            key: asString(args['key']),
            context: ctx,
          }),
        };
      },
    },

    {
      definition: {
        name: 'dss_evaluate_design',
        description:
          'Evaluate a DesignSystemSpec + rendered HTML across 12 quality dimensions with purpose-weighted scoring, hard accessibility floor (Q29/Q30), and optional 8-role independent critique (Q47).',
        inputSchema: {
          type: 'object',
          properties: {
            spec: { type: 'object' },
            specPath: { type: 'string' },
            renderedHtml: { type: 'string' },
            purpose: { type: 'string' },
            includeRoleCritique: { type: 'boolean' },
            executionMode: { type: 'string', enum: ['lightweight', 'standard', 'independent'] },
          },
        },
      },
      handler: (args, state) => {
        const spec = resolveSpec(args, state);
        const renderedHtml = resolveRenderedHtml(args, state, spec);
        const purpose = (asString(args['purpose']) ??
          (typeof spec.metadata?.['domain'] === 'string'
            ? spec.metadata['domain']
            : 'universal')) as EvaluationPurpose;

        const evaluation = evaluateDesignSystem(spec, renderedHtml, purpose);
        const roleCritique = asBoolean(args['includeRoleCritique'])
          ? runRoleCritique(spec, renderedHtml, {
              purpose,
              executionMode:
                (asString(args['executionMode']) as
                  | 'lightweight'
                  | 'standard'
                  | 'independent'
                  | undefined) ?? 'independent',
            })
          : undefined;

        return { evaluation, roleCritique };
      },
    },

    {
      definition: {
        name: 'dss_check_cliches',
        description:
          'Detect AI design clichés (purple gradients, needless glassmorphism, generic cards, excessive radii, default fonts) while respecting project context justification (Q31).',
        inputSchema: {
          type: 'object',
          properties: {
            spec: { type: 'object' },
            specPath: { type: 'string' },
            renderedHtml: { type: 'string' },
            context: { type: 'object' },
          },
        },
      },
      handler: (args, state) => {
        const spec = resolveSpec(args, state);
        const renderedHtml = resolveRenderedHtml(args, state, spec);
        const context = (asRecord(args['context']) ?? {
          domain:
            typeof spec.metadata?.['domain'] === 'string' ? spec.metadata['domain'] : undefined,
        }) as AiClicheContext;
        return detectAiCliches(spec, renderedHtml, context);
      },
    },

    {
      definition: {
        name: 'dss_check_similarity',
        description:
          'Check structural similarity (monochrome silhouette, typography, density, layout grammar, motion, graphics) against existing systems while honoring brand families and private boundaries (Q33).',
        inputSchema: {
          type: 'object',
          properties: {
            candidate: { type: 'object' },
            existingSystems: { type: 'array', items: { type: 'object' } },
            allowPrivate: { type: 'boolean' },
            requestingOrganizationId: { type: 'string' },
            threshold: { type: 'number' },
          },
          required: ['existingSystems'],
        },
      },
      handler: (args, state) => {
        const candidateArg = asRecord(args['candidate']) as unknown as
          | SimilarityCandidateProfile
          | undefined;
        const candidate: SimilarityCandidateProfile = candidateArg ?? {
          id: resolveSpec(args, state).id,
          name: resolveSpec(args, state).name,
          spec: resolveSpec(args, state),
        };
        const existingSystems = Array.isArray(args['existingSystems'])
          ? (args['existingSystems'] as SimilarityCandidateProfile[])
          : [];
        return checkStructuralSimilarity(candidate, existingSystems, {
          allowPrivate: asBoolean(args['allowPrivate']) ?? false,
          requestingOrganizationId: asString(args['requestingOrganizationId']),
          threshold: asNumber(args['threshold']),
        });
      },
    },

    {
      definition: {
        name: 'dss_auto_improve_design',
        description:
          'Run the bounded automatic design improvement loop (Q48) with quality target, max iterations, cost/time budgets, and guaranteed rollback on regression.',
        inputSchema: {
          type: 'object',
          properties: {
            spec: { type: 'object' },
            specPath: { type: 'string' },
            renderedHtml: { type: 'string' },
            purpose: { type: 'string' },
            qualityTarget: { type: 'number' },
            minDelta: { type: 'number' },
            maxIterations: { type: 'number' },
            maxWallTimeMs: { type: 'number' },
            maxCostUnits: { type: 'number' },
          },
        },
      },
      handler: (args, state) => {
        const spec = resolveSpec(args, state);
        const renderedHtml = resolveRenderedHtml(args, state, spec);
        const purpose = (asString(args['purpose']) ??
          (typeof spec.metadata?.['domain'] === 'string'
            ? spec.metadata['domain']
            : 'universal')) as EvaluationPurpose;

        const result = runAutoImprovementLoop(
          { spec, renderedHtml },
          {
            purpose,
            qualityTarget: asNumber(args['qualityTarget']),
            minDelta: asNumber(args['minDelta']),
            maxIterations: asNumber(args['maxIterations']),
            maxWallTimeMs: asNumber(args['maxWallTimeMs']),
            maxCostUnits: asNumber(args['maxCostUnits']),
          },
        );

        const rev = state.pushSpecRevision(
          result.bestState.spec,
          'dss_auto_improve_design',
          `Auto-improved design (${result.initialScore} -> ${result.bestScore}, stop: ${result.stopReason})`,
          findSpecOrigin(state, spec),
        );

        return {
          revision: rev.revision,
          initialScore: result.initialScore,
          finalScore: result.finalScore,
          bestScore: result.bestScore,
          bestIteration: result.bestIteration,
          rolledBackToBest: result.rolledBackToBest,
          stopReason: result.stopReason,
          iterationsRun: result.iterationsRun,
          totalCostUnits: result.totalCostUnits,
          totalElapsedMs: result.totalElapsedMs,
          history: result.history,
          bestEvaluation: result.bestEvaluation,
        };
      },
    },

    {
      definition: {
        name: 'dss_blind_compare',
        description:
          'Run a blind comparison across design system candidates with attribution stripping, fairness checks (identical contentHash & viewport), and separated AI vs human scores (Q49).',
        inputSchema: {
          type: 'object',
          properties: {
            candidates: { type: 'array', items: { type: 'object' } },
            purpose: { type: 'string' },
            humanScores: {
              type: 'object',
              description:
                'Optional map of candidateId -> numeric score (0-100) representing human evaluator ratings.',
            },
          },
          required: ['candidates'],
        },
      },
      handler: (args) => {
        const candidates = Array.isArray(args['candidates'])
          ? (args['candidates'] as BlindComparisonCandidate[])
          : [];
        if (candidates.length < 2) {
          throw new Error('dss_blind_compare requires at least 2 candidates.');
        }
        const purpose = (asString(args['purpose']) ?? 'universal') as EvaluationPurpose;

        const evaluators: BlindEvaluator[] = [
          {
            id: 'ai-evaluator-12d',
            evaluatorType: 'ai',
            scoreCandidate: (view) => {
              const syntheticSpec: DesignSystemSpec = {
                ...view.spec,
                id: view.blindLabel.toLowerCase().replace(/\s+/g, '-'),
                name: view.blindLabel,
              };
              const report = evaluateDesignSystem(syntheticSpec, view.renderedHtml, purpose);
              return { score: report.overallScore, notes: report.summary };
            },
          },
        ];

        const humanMap = asRecord(args['humanScores']);
        if (humanMap && Object.keys(humanMap).length > 0) {
          const tokenFingerprint = (spec: Pick<DesignSystemSpec, 'tokens'>): string =>
            spec.tokens.map((t) => `${t.name}:${String(t.value)}`).join('|');
          const scoreByFingerprint = new Map<string, number>();
          for (const c of candidates) {
            const scoreVal = humanMap[c.id];
            if (typeof scoreVal === 'number') {
              scoreByFingerprint.set(tokenFingerprint(c.spec), scoreVal);
            }
          }
          evaluators.push({
            id: 'human-evaluator-panel',
            evaluatorType: 'human',
            scoreCandidate: (view) => {
              const score = scoreByFingerprint.get(tokenFingerprint(view.spec)) ?? 75;
              return { score, notes: 'Recorded human blind rating' };
            },
          });
        }

        return runBlindComparison(candidates, evaluators);
      },
    },

    {
      definition: {
        name: 'dss_record_decision',
        description:
          'Record or update a structured Design Decision Rationale (purpose, alternatives, impact, verificationStatus) on the active DesignSystemSpec and Graph SSOT (Q32).',
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            purpose: { type: 'string' },
            chosen: { type: 'string' },
            alternatives: { type: 'array', items: { type: 'object' } },
            impact: { type: 'array', items: { type: 'string' } },
            verificationStatus: {
              type: 'string',
              enum: ['verified', 'stale', 'failed', 'unknown'],
            },
            sources: { type: 'array', items: { type: 'string' } },
            author: { type: 'string' },
            updateExisting: { type: 'boolean' },
          },
          required: ['title', 'purpose', 'chosen'],
        },
      },
      handler: (args, state) => {
        const title = asString(args['title']);
        const purpose = asString(args['purpose']);
        const chosen = asString(args['chosen']);
        if (!title || !purpose || !chosen) {
          throw new Error(
            'dss_record_decision requires non-empty "title", "purpose", and "chosen".',
          );
        }
        const alternatives = Array.isArray(args['alternatives'])
          ? (args['alternatives'] as Array<{ option: string; rejectedReason?: string }>)
          : [];
        const impact = asStringArray(args['impact']) ?? [];
        const verificationStatus = asString(args['verificationStatus']) as
          | 'verified'
          | 'stale'
          | 'failed'
          | 'unknown'
          | undefined;

        const existingId = asString(args['id']);
        let decision =
          asBoolean(args['updateExisting']) &&
          existingId &&
          state.activeSpec?.decisions.find((d) => d.id === existingId)
            ? updateDecisionRationale(
                state.activeSpec.decisions.find((d) => d.id === existingId)!,
                {
                  title,
                  purpose,
                  chosen,
                  alternatives,
                  impact,
                  verificationStatus,
                  sources: asStringArray(args['sources']),
                  author: asString(args['author']),
                },
              )
            : recordDecisionRationale({
                id: existingId,
                title,
                purpose,
                chosen,
                alternatives,
                impact,
                verificationStatus,
                sources: asStringArray(args['sources']),
                author: asString(args['author']),
              });

        if (state.activeSpec) {
          const nextDecisions = state.activeSpec.decisions.filter((d) => d.id !== decision.id);
          nextDecisions.push(decision);
          state.pushSpecRevision(
            { ...state.activeSpec, decisions: nextDecisions },
            'dss_record_decision',
            `Recorded decision "${decision.title}"`,
            findSpecOrigin(state, state.activeSpec),
          );
        }

        if (decision.decisionUrn) {
          state.graphStore.upsertNode({
            id: decision.decisionUrn,
            scope: 'design-system',
            kind: 'DesignDecision',
            slug: decision.id,
            version: '1',
            title: decision.title,
            summary: `${decision.purpose} -> ${decision.chosen}`,
            status: decision.verificationStatus,
            tags: ['decision-rationale'],
          });
        }

        return { decision };
      },
    },

    {
      definition: {
        name: 'dss_benchmark_query',
        description:
          'Query the versioned benchmark KnowledgeCatalog (sources, patterns, anti-patterns) and custom registered benchmarks by keyword, category, or visibility.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            kind: {
              type: 'string',
              enum: ['all', 'sources', 'patterns', 'antiPatterns', 'custom'],
            },
            visibility: { type: 'string', enum: ['public', 'personal', 'private'] },
            limit: { type: 'number' },
          },
        },
      },
      handler: (args, state) => {
        const q = (asString(args['query']) ?? '').toLowerCase();
        const kind = asString(args['kind']) ?? 'all';
        const visibility = asString(args['visibility']) as KnowledgeVisibility | undefined;
        const limit = asNumber(args['limit']) ?? 25;

        const matchesText = (text: string): boolean => !q || text.toLowerCase().includes(q);
        const matchesVis = (vis: KnowledgeVisibility): boolean => !visibility || vis === visibility;

        const sources =
          kind === 'all' || kind === 'sources'
            ? state.catalog.sources
                .filter(
                  (s) =>
                    matchesVis(s.visibility) &&
                    matchesText(
                      `${s.id} ${s.name} ${s.summary} ${s.kind} ${s.componentsAnalyzed.join(' ')}`,
                    ),
                )
                .slice(0, limit)
            : [];
        const patterns =
          kind === 'all' || kind === 'patterns'
            ? state.catalog.patterns
                .filter(
                  (p) =>
                    matchesVis(p.visibility) &&
                    matchesText(
                      `${p.id} ${p.title} ${p.summary} ${p.guidance} ${p.tags.join(' ')}`,
                    ),
                )
                .slice(0, limit)
            : [];
        const antiPatterns =
          kind === 'all' || kind === 'antiPatterns'
            ? state.catalog.antiPatterns
                .filter(
                  (p) =>
                    matchesVis(p.visibility) &&
                    matchesText(
                      `${p.id} ${p.title} ${p.summary} ${p.guidance} ${p.tags.join(' ')}`,
                    ),
                )
                .slice(0, limit)
            : [];
        const customEntries =
          kind === 'all' || kind === 'custom'
            ? state.customBenchmarks
                .list(visibility ? [visibility] : ['public', 'personal', 'private'])
                .filter((c) => matchesText(`${c.id} ${c.name} ${c.location} ${c.tags.join(' ')}`))
                .slice(0, limit)
            : [];

        return {
          knowledgeVersion: state.catalog.version,
          knowledgeDir: state.paths.knowledgeDir,
          counts: {
            sources: sources.length,
            patterns: patterns.length,
            antiPatterns: antiPatterns.length,
            custom: customEntries.length,
          },
          sources,
          patterns,
          antiPatterns,
          customEntries,
        };
      },
    },

    {
      definition: {
        name: 'dss_benchmark_compare',
        description:
          'Compare a UI component (e.g. Button, Dialog, Input, Select, Tabs, Sheet, Toast, Card, Table, Badge) across benchmarked libraries along all 11 Q42 axes.',
        inputSchema: {
          type: 'object',
          properties: {
            component: {
              type: 'string',
              description:
                'Component name (e.g. Button, Dialog). Omit to list available components.',
            },
            libraries: {
              type: 'array',
              items: { type: 'string' },
              description: 'Optional filter of library sourceIds.',
            },
          },
        },
      },
      handler: (args, state) => {
        if (!state.comparisons) {
          return {
            available: false,
            message: `No comparisons.json found in ${state.paths.knowledgeDir}.`,
          };
        }
        const compName = asString(args['component']);
        if (!compName) {
          return {
            version: state.comparisons.version,
            coreComponents: state.comparisons.coreComponents,
            axes: state.comparisons.axes,
          };
        }
        const found = state.comparisons.comparisons.find(
          (c) => c.component.toLowerCase() === compName.toLowerCase(),
        );
        if (!found) {
          throw new Error(
            `Component "${compName}" not found in comparison matrix. Available: ${state.comparisons.coreComponents.join(', ')}`,
          );
        }
        const libFilter = asStringArray(args['libraries'])?.map((s) => s.toLowerCase());
        return {
          version: state.comparisons.version,
          component: found.component,
          axes: state.comparisons.axes,
          libraries: libFilter
            ? found.libraries.filter(
                (l) =>
                  libFilter.includes(l.sourceId.toLowerCase()) ||
                  libFilter.includes(l.libraryName.toLowerCase()),
              )
            : found.libraries,
          purposeRecommendations: found.purposeRecommendations,
          axisHighlights: found.axisHighlights,
        };
      },
    },

    {
      definition: {
        name: 'dss_benchmark_register',
        description:
          'Register a custom GitHub repo, local private library, or service reference benchmark into partitioned public/personal/private knowledge storage (Q45).',
        inputSchema: {
          type: 'object',
          properties: {
            slug: { type: 'string' },
            name: { type: 'string' },
            sourceKind: {
              type: 'string',
              enum: ['github-repo', 'local-library', 'service-reference'],
            },
            location: { type: 'string' },
            visibility: { type: 'string', enum: ['public', 'personal', 'private'] },
            category: { type: 'string' },
            license: { type: 'string' },
            notes: { type: 'string' },
            focusAreas: { type: 'array', items: { type: 'string' } },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['slug', 'name', 'sourceKind', 'location', 'visibility'],
        },
      },
      handler: (args, state) => {
        const input: CustomBenchmarkRegistrationInput = {
          slug: asString(args['slug']) ?? '',
          name: asString(args['name']) ?? '',
          sourceKind: (asString(args['sourceKind']) ??
            'github-repo') as CustomBenchmarkRegistrationInput['sourceKind'],
          location: asString(args['location']) ?? '',
          visibility: (asString(args['visibility']) ?? 'personal') as KnowledgeVisibility,
          category: asString(args['category']) as CustomBenchmarkRegistrationInput['category'],
          license: asString(args['license']),
          notes: asString(args['notes']),
          focusAreas: asStringArray(args['focusAreas']),
          tags: asStringArray(args['tags']),
        };
        const entry = state.customBenchmarks.register(input);
        return {
          registered: true,
          partitionPath: state.customBenchmarks.getPartitionPath(entry.visibility),
          entry,
        };
      },
    },

    {
      definition: {
        name: 'dss_graph_status',
        description:
          'Return Triple-Graph SSOT (Project, Knowledge, Design System) explorer summary, verification status counts, and scope versions.',
        inputSchema: {
          type: 'object',
          properties: {
            scope: { type: 'string', enum: ['project', 'knowledge', 'design-system'] },
            search: { type: 'string' },
          },
        },
      },
      handler: (args, state) => {
        const scope = asString(args['scope']) as GraphScope | undefined;
        const summary = getExplorerSummary(state.graphStore, {
          scope,
          search: asString(args['search']),
        });
        const projectCount = state.graphStore.listNodes({ scope: 'project' }).length;
        const knowledgeCount = state.graphStore.listNodes({ scope: 'knowledge' }).length;
        const designSystemCount = state.graphStore.listNodes({ scope: 'design-system' }).length;
        return {
          graphPath: state.paths.graphPath,
          bundleVersion: state.graphStore.getBundleVersion(),
          scopeVersions: {
            project: state.graphStore.getScopeVersion('project'),
            knowledge: state.graphStore.getScopeVersion('knowledge'),
            'design-system': state.graphStore.getScopeVersion('design-system'),
          },
          counts: {
            totalNodes: projectCount + knowledgeCount + designSystemCount,
            byScope: {
              project: projectCount,
              knowledge: knowledgeCount,
              'design-system': designSystemCount,
            },
          },
          loadWarnings: [...state.loadWarnings],
          summary,
        };
      },
    },

    {
      definition: {
        name: 'dss_graph_impact',
        description:
          'Analyze direct and indirect dependency impact across the Triple-Graph SSOT from one or more changed URNs, with optional verification evidence invalidation (Q54).',
        inputSchema: {
          type: 'object',
          properties: {
            urns: { type: 'array', items: { type: 'string' } },
            urn: { type: 'string' },
            maxDepth: { type: 'number' },
            invalidate: {
              type: 'boolean',
              description: 'If true, mark affected verification evidence stale.',
            },
          },
        },
      },
      handler: (args, state) => {
        const urns =
          asStringArray(args['urns']) ?? (asString(args['urn']) ? [asString(args['urn'])!] : []);
        if (urns.length === 0) {
          throw new Error('Provide "urn" or non-empty "urns" array for dss_graph_impact.');
        }
        const typedUrns = urns as GraphUrn[];
        if (asBoolean(args['invalidate'])) {
          return invalidateEvidence(state.graphStore, typedUrns, {
            reason: asString(args['reason']),
          });
        }
        return analyzeImpact(state.graphStore, typedUrns, {
          maxDepth: asNumber(args['maxDepth']),
        });
      },
    },

    {
      definition: {
        name: 'dss_graph_query',
        description:
          'Query the Triple-Graph SSOT using natural language (Korean/English) or inspect a specific URN for dependencies, dependents, impact, history, and verification evidence (Q56).',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description:
                'Natural-language query (e.g. "문서와 코드가 다른 부분", "이 결정은 왜 내려졌어?").',
            },
            urn: { type: 'string', description: 'Optional exact Graph URN to inspect in detail.' },
            sinceVersion: { type: 'string' },
          },
        },
      },
      handler: (args, state) => {
        const urn = asString(args['urn']) as GraphUrn | undefined;
        const query = asString(args['query']);
        if (urn && !query) {
          const details = getNodeDetails(state.graphStore, urn);
          if (!details) {
            throw new Error(`Graph node not found: ${urn}`);
          }
          return details;
        }
        if (!query) {
          throw new Error('Provide "query" or "urn" for dss_graph_query.');
        }
        return queryNaturalLanguage(state.graphStore, query, {
          targetUrn: urn,
          sinceVersion: asString(args['sinceVersion']),
        });
      },
    },

    {
      definition: {
        name: 'dss_graph_consistency',
        description:
          'Run Q55 doc/code/test/verification consistency checks on the Triple-Graph SSOT and return release-gating verdict and human-review flags.',
        inputSchema: {
          type: 'object',
          properties: {
            strictImplementedDocs: { type: 'boolean' },
            changedSourceUrns: { type: 'array', items: { type: 'string' } },
          },
        },
      },
      handler: (args, state) => {
        return checkConsistency(state.graphStore, {
          strictImplementedDocs: asBoolean(args['strictImplementedDocs']),
          changedSourceUrns: asStringArray(args['changedSourceUrns']) as GraphUrn[] | undefined,
        });
      },
    },

    {
      definition: {
        name: 'dss_figma_sync',
        description:
          'Permission-gated Figma Flow 1.5.1 integration: build native edit plans, ingest live-change-sync batches, or reconcile offline disconnects. Strictly bound to server-configured FigmaPermissionPolicy (defaults to deny-all; caller-forged inline policy over MCP is ignored).',
        inputSchema: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['plan', 'live-sync', 'offline-reconcile'] },
            spec: { type: 'object' },
            specPath: { type: 'string' },
            fileKey: { type: 'string' },
            pageId: { type: 'string' },
            expectedRevision: { type: 'string' },
            batch: { type: 'object', description: 'LiveChangeSyncBatch when mode is "live-sync".' },
            concurrentProposals: { type: 'array', items: { type: 'object' } },
            autoResolveByExclusiveOwner: { type: 'boolean' },
            lastSyncedSnapshot: {
              type: 'object',
              description: 'SyncedFigmaSnapshot when mode is "offline-reconcile".',
            },
            latestReadback: {
              type: 'object',
              description: 'LatestFigmaReadback when mode is "offline-reconcile".',
            },
          },
          required: ['mode'],
        },
      },
      handler: (args, state) => {
        const mode = asString(args['mode']) ?? 'plan';
        const rawPolicy = state.figmaPolicy ?? DEFAULT_RESTRICTIVE_FIGMA_POLICY;
        const policy: FigmaPermissionPolicy = {
          readEnabled: rawPolicy.readEnabled === true,
          writeEnabled: rawPolicy.writeEnabled === true,
          liveSyncEnabled: rawPolicy.liveSyncEnabled === true,
          allowedFileKeys: Array.isArray(rawPolicy.allowedFileKeys)
            ? rawPolicy.allowedFileKeys.filter((k): k is string => typeof k === 'string')
            : [],
          allowedOperations: Array.isArray(rawPolicy.allowedOperations)
            ? [...rawPolicy.allowedOperations]
            : [],
          includeTextOptIn: rawPolicy.includeTextOptIn === true,
        };
        const spec = resolveSpec(args, state);

        if (mode === 'plan') {
          const fileKey = asString(args['fileKey']) ?? '';
          const pageId = asString(args['pageId']) ?? '0:1';
          const expectedRevision = asString(args['expectedRevision']) ?? 'rev-1';
          const plan = buildNativeEditPlan(spec, {
            policy,
            fileKey,
            pageId,
            expectedRevision,
          });
          return { mode, plan };
        }

        if (mode === 'live-sync') {
          const batch = asRecord(args['batch']) as unknown as LiveChangeSyncBatch | undefined;
          if (!batch) {
            throw new Error('Mode "live-sync" requires a "batch" (LiveChangeSyncBatch) payload.');
          }
          const result = ingestLiveChangeSync(batch, spec, {
            policy,
            concurrentProposals: Array.isArray(args['concurrentProposals'])
              ? (args['concurrentProposals'] as PropertyEditProposal[])
              : undefined,
            graphStore: state.graphStore,
            changeDetector: state.changeDetector,
            autoResolveByExclusiveOwner: asBoolean(args['autoResolveByExclusiveOwner']) ?? false,
          });

          const mergeId = `figma_merge_${Date.now()}_${state.pendingMerges.size + 1}`;
          if (result.mergeResult.conflicts.length > 0) {
            state.pendingMerges.set(mergeId, {
              mergeResult: result.mergeResult,
              spec: result.updatedSpec,
              origin: findSpecOrigin(state, spec),
            });
          }
          if (!result.cleanApplyBlocked) {
            state.pushSpecRevision(
              result.updatedSpec,
              'dss_figma_sync',
              `Figma live-sync cursor ${result.cursor} (${result.mergeResult.status})`,
              findSpecOrigin(state, spec),
            );
          }

          return {
            mode,
            mergeId: result.mergeResult.conflicts.length > 0 ? mergeId : undefined,
            ...result,
          };
        }

        if (mode === 'offline-reconcile') {
          const lastSyncedSnapshot = asRecord(args['lastSyncedSnapshot']) as unknown as
            | SyncedFigmaSnapshot
            | undefined;
          const latestReadback = asRecord(args['latestReadback']) as unknown as
            | LatestFigmaReadback
            | undefined;
          if (!lastSyncedSnapshot || !latestReadback) {
            throw new Error(
              'Mode "offline-reconcile" requires "lastSyncedSnapshot" and "latestReadback".',
            );
          }
          const result = reconcileOfflineDisconnect(lastSyncedSnapshot, latestReadback, spec, {
            policy,
            graphStore: state.graphStore,
            changeDetector: state.changeDetector,
            autoResolveByExclusiveOwner: asBoolean(args['autoResolveByExclusiveOwner']) ?? false,
          });

          const mergeId = `figma_offline_${Date.now()}_${state.pendingMerges.size + 1}`;
          if (result.mergeResult.conflicts.length > 0) {
            state.pendingMerges.set(mergeId, {
              mergeResult: result.mergeResult,
              spec: result.reconciledSpec,
              origin: findSpecOrigin(state, spec),
            });
          }
          state.pushSpecRevision(
            result.reconciledSpec,
            'dss_figma_sync',
            `Figma offline reconcile ${result.fromRevision} -> ${result.toRevision}`,
            findSpecOrigin(state, spec),
          );

          return {
            mode,
            mergeId: result.mergeResult.conflicts.length > 0 ? mergeId : undefined,
            ...result,
          };
        }

        throw new Error(`Unsupported dss_figma_sync mode: "${mode}".`);
      },
    },

    {
      definition: {
        name: 'dss_figma_resolve_conflict',
        description:
          'Resolve a pending SSOT/Figma merge conflict by choosing an approved value with actor and rationale, and apply merged properties back to the DesignSystemSpec (Q28).',
        inputSchema: {
          type: 'object',
          properties: {
            mergeId: {
              type: 'string',
              description: 'Stored pending mergeId returned by dss_figma_sync or dss_edit_ssot.',
            },
            mergeResult: {
              type: 'object',
              description: 'Optional inline SsotMergeResult if not using mergeId.',
            },
            spec: { type: 'object' },
            conflictId: { type: 'string' },
            chosenValue: {},
            chosenActor: { type: 'string' },
            rationale: { type: 'string' },
          },
          required: ['conflictId', 'chosenValue', 'chosenActor', 'rationale'],
        },
      },
      handler: (args, state) => {
        const mergeId = asString(args['mergeId']);
        const stored = mergeId ? state.pendingMerges.get(mergeId) : undefined;
        const mergeResult =
          stored?.mergeResult ??
          (asRecord(args['mergeResult']) as unknown as SsotMergeResult | undefined);
        if (!mergeResult) {
          throw new Error('Provide a valid "mergeId" or inline "mergeResult".');
        }
        const baseSpec = stored?.spec ?? resolveSpec(args, state);
        const origin = stored ? stored.origin : findSpecOrigin(state, baseSpec);

        const conflictId = asString(args['conflictId']);
        const chosenActor = asString(args['chosenActor']);
        const rationale = asString(args['rationale']);
        if (!conflictId || !chosenActor || !rationale) {
          throw new Error(
            'dss_figma_resolve_conflict requires "conflictId", "chosenActor", and "rationale".',
          );
        }

        const resolved = resolveMergeConflict(mergeResult, conflictId, {
          chosenValue: args['chosenValue'],
          chosenActor,
          rationale,
        });
        const updatedSpec = applyMergedPropertiesToSpec(baseSpec, resolved.mergedProperties);

        if (mergeId) {
          if (resolved.status === 'merged') {
            state.pendingMerges.delete(mergeId);
          } else {
            state.pendingMerges.set(mergeId, { mergeResult: resolved, spec: updatedSpec, origin });
          }
        }

        const rev = state.pushSpecRevision(
          updatedSpec,
          chosenActor,
          `Resolved conflict ${conflictId}: ${rationale}`,
          origin,
        );

        return {
          revision: rev.revision,
          mergeId,
          mergeResult: resolved,
          updatedSpec,
        };
      },
    },

    {
      definition: {
        name: 'dss_ai_consume',
        description:
          'Execute the Q26/Q27 AI consumer protocol: discover systems, inspect principles, search existing components, compose with allowed tokens, audit violations, and evaluate missing components (C -> D).',
        inputSchema: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['pipeline', 'discover', 'principles', 'search', 'compose', 'audit', 'missing'],
            },
            spec: { type: 'object' },
            discoveryQuery: { type: 'object' },
            searchQuery: { type: 'object' },
            compositionRequest: { type: 'object' },
            auditInput: { type: 'object' },
            missingComponentRequest: { type: 'object' },
            approvalPolicy: { type: 'object' },
          },
        },
      },
      handler: (args, state) => {
        const action = asString(args['action']) ?? 'pipeline';
        const inlineSpec = asRecord(args['spec']) as unknown as DesignSystemSpec | undefined;
        if (inlineSpec) {
          state.discoveryIndex.registerEnvelope(createCommonSpecEnvelope(inlineSpec));
        } else if (state.activeSpec && state.discoveryIndex.listEntries().length === 0) {
          state.discoveryIndex.registerEnvelope(createCommonSpecEnvelope(state.activeSpec));
        }

        if (action === 'discover') {
          return {
            systems: discoverSystems(
              state.discoveryIndex,
              (asRecord(args['discoveryQuery']) ?? {}) as Record<string, string>,
            ),
          };
        }

        const spec = inlineSpec ?? state.activeSpec;
        if (action === 'principles') {
          if (!spec) throw new Error('No active or provided spec for principles inspection.');
          return inspectPrinciples(createCommonSpecEnvelope(spec));
        }
        if (action === 'search') {
          if (!spec) throw new Error('No active or provided spec for component search.');
          return {
            matches: searchExistingComponents(
              spec,
              (asRecord(args['searchQuery']) ?? { intent: '' }) as unknown as ComponentSearchQuery,
            ),
          };
        }
        if (action === 'compose') {
          if (!spec) throw new Error('No active or provided spec for composition.');
          return composeWithAllowedTokens(
            spec,
            (asRecord(args['compositionRequest']) ?? {
              screenOrFeatureName: 'Screen',
              neededRoles: [],
            }) as unknown as CompositionRequest,
          );
        }
        if (action === 'audit') {
          if (!spec) throw new Error('No active or provided spec for usage audit.');
          return auditForViolations(
            spec,
            (asRecord(args['auditInput']) ?? {
              usedComponentIds: [],
              usedTokenRefs: [],
            }) as unknown as AiUsageAuditInput,
          );
        }
        if (action === 'missing') {
          if (!spec) throw new Error('No active or provided spec for missing component handling.');
          const req = asRecord(args['missingComponentRequest']) as unknown as
            | MissingComponentRequest
            | undefined;
          if (!req) throw new Error('Missing "missingComponentRequest".');
          return handleMissingComponent(
            spec,
            req,
            asRecord(args['approvalPolicy']) as unknown as
              | MissingComponentApprovalPolicy
              | undefined,
          );
        }

        return runAiConsumerPipeline({
          index: state.discoveryIndex,
          discoveryQuery: (asRecord(args['discoveryQuery']) ?? {}) as Record<string, string>,
          searchQuery: (asRecord(args['searchQuery']) ?? {
            intent: 'button input',
          }) as unknown as ComponentSearchQuery,
          compositionRequest: (asRecord(args['compositionRequest']) ?? {
            screenOrFeatureName: 'Default Screen',
            neededRoles: ['button', 'input'],
          }) as unknown as CompositionRequest,
          auditInput: (asRecord(args['auditInput']) ?? {
            usedComponentIds: [],
            usedTokenRefs: [],
          }) as unknown as AiUsageAuditInput,
          missingComponentRequest: asRecord(args['missingComponentRequest']) as unknown as
            | MissingComponentRequest
            | undefined,
          approvalPolicy: asRecord(args['approvalPolicy']) as unknown as
            | MissingComponentApprovalPolicy
            | undefined,
        });
      },
    },

    {
      definition: {
        name: 'dss_extensions',
        description:
          'List registered third-party extensions (types, styles, validators, exporters, consumers including LINE Starter adapter) or run validators/exporters/consumers against a spec.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['list', 'validate', 'export', 'consume'] },
            exporterId: { type: 'string' },
            consumerId: { type: 'string' },
            spec: { type: 'object' },
            specPath: { type: 'string' },
          },
        },
      },
      handler: (args, state) => {
        const action = asString(args['action']) ?? 'list';
        if (action === 'list') {
          return {
            types: state.extensionRegistry
              .listTypes()
              .map(({ id, name, version, namespace }) => ({ id, name, version, namespace })),
            styles: state.extensionRegistry
              .listStyles()
              .map(({ id, name, version, namespace }) => ({ id, name, version, namespace })),
            validators: state.extensionRegistry
              .listValidators()
              .map(({ id, name, version, namespace }) => ({ id, name, version, namespace })),
            exporters: state.extensionRegistry
              .listExporters()
              .map(({ id, name, version, namespace }) => ({ id, name, version, namespace })),
            consumers: state.extensionRegistry
              .listConsumers()
              .map(({ id, name, version, namespace }) => ({ id, name, version, namespace })),
          };
        }

        const spec = resolveSpec(args, state);
        const envelope = createCommonSpecEnvelope(spec);

        if (action === 'validate') {
          return state.extensionRegistry.runValidators(envelope);
        }
        if (action === 'export') {
          const exporterId =
            asString(args['exporterId']) ?? state.extensionRegistry.listExporters()[0]?.id;
          if (!exporterId) throw new Error('No exporterId specified or registered.');
          return {
            exporterId,
            artifacts: state.extensionRegistry.runExporter(exporterId, envelope),
          };
        }
        if (action === 'consume') {
          const consumerId =
            asString(args['consumerId']) ?? state.extensionRegistry.listConsumers()[0]?.id;
          if (!consumerId) throw new Error('No consumerId specified or registered.');
          return state.extensionRegistry.validateForConsumer(consumerId, envelope);
        }

        throw new Error(`Unsupported dss_extensions action: "${action}".`);
      },
    },

    {
      definition: {
        name: 'dss_improve_scan',
        description:
          'Run a bounded Self-Improvement Loop scan (Q58-Q67): record optional telemetry events, enforce external project opt-in isolation (Scope B), detect recurring defects and feature candidates, and store Q62 ApprovalReports.',
        inputSchema: {
          type: 'object',
          properties: {
            trigger: {
              type: 'string',
              enum: [
                'post-task',
                'on-change',
                'recurring-issue',
                'benchmark-added',
                'periodic',
                'release-prep',
                'idle',
              ],
            },
            events: {
              type: 'array',
              items: { type: 'object' },
              description: 'Optional telemetry events to ingest before scanning.',
            },
            scope: {
              type: 'string',
              enum: ['plugin-self-improvement', 'external-design-system-self-improvement'],
            },
            projectId: { type: 'string' },
            maxIterations: { type: 'number' },
            maxBudgetUnits: { type: 'number' },
            maxWallMs: { type: 'number' },
          },
        },
      },
      handler: (args, state) => {
        const optInArg = asRecord(args['optInManifest']) as unknown as
          | ExternalProjectOptIn
          | undefined;
        if (optInArg) {
          const attemptedProjectId =
            (typeof optInArg.projectId === 'string' && optInArg.projectId.trim()) ||
            asString(args['projectId']) ||
            'external-project';
          const err = new ExternalProjectNotOptedInError(attemptedProjectId);
          err.message =
            `External project "${attemptedProjectId}" cannot self-register Scope B optInManifest via MCP dss_improve_scan (Q67 / M13 M5a). ` +
            'Register external opt-in out-of-band via human-authenticated Studio POST /api/self-improvement/external-opt-in (with X-DSS-Operator-Secret) or pre-registered governance state.';
          throw err;
        }

        const scope = (asString(args['scope']) ??
          'plugin-self-improvement') as SelfImprovementScopeKind;
        const projectId = asString(args['projectId']);

        if (scope === 'external-design-system-self-improvement') {
          state.dualScopeManager.assertScopeActionAllowed({
            scope,
            projectId,
            requiredPermission: 'readTelemetry',
          });
        }

        const rawEvents = Array.isArray(args['events']) ? args['events'] : [];
        for (const raw of rawEvents) {
          const evt = asRecord(raw);
          if (evt && typeof evt['signalType'] === 'string' && typeof evt['summary'] === 'string') {
            state.telemetryStore.record(
              evt as unknown as Omit<TelemetryEvent, 'id' | 'timestamp' | 'visibility'> & {
                id?: string;
                timestamp?: string;
                visibility?: TelemetryEvent['visibility'];
              },
            );
          }
        }

        const allEvents = state.telemetryStore.list(projectId ? { scopeId: projectId } : undefined);
        const trigger = (asString(args['trigger']) ?? 'periodic') as ImprovementTrigger;

        syncFailureStore(failureRecordsPath(state), state.failureStore);
        const runResult = state.improvementLoop.run({
          config: {
            trigger,
            maxIterations: asNumber(args['maxIterations']) ?? 3,
            maxBudgetUnits: asNumber(args['maxBudgetUnits']) ?? 20,
            maxWallMs: asNumber(args['maxWallMs']) ?? 10_000,
            stopOnNoNewEvidence: true,
          },
          telemetryEvents: allEvents,
          failureStore: state.failureStore,
        });

        syncGovernanceStateFromDisk(state);
        const incomingReports: ApprovalReport[] = [
          ...runResult.defectsFound.map((d) => d.approvalReport),
          ...runResult.featureCandidates
            .map((c) => c.approvalReport)
            .filter((r): r is ApprovalReport => r !== undefined),
        ];
        const mergeResult = mergeScannedApprovalReports(state.approvalReports, incomingReports);
        state.approvalReports.clear();
        for (const [id, report] of mergeResult.merged.entries()) {
          state.approvalReports.set(id, report);
        }
        const storedReportIds = mergeResult.storedReportIds;
        if (mergeResult.addedOrUpdatedIds.length > 0) {
          persistGovernanceState(state);
        }

        return {
          scope,
          projectId,
          eventsEvaluated: allEvents.length,
          storedReportIds,
          ...runResult,
        };
      },
    },

    {
      definition: {
        name: 'dss_improve_report',
        description:
          'List all Q62 Self-Improvement ApprovalReports or retrieve a specific report with its human-readable Markdown summary.',
        inputSchema: {
          type: 'object',
          properties: {
            reportId: { type: 'string' },
            status: {
              type: 'string',
              enum: [
                'pending',
                'approved',
                'needs_improvement',
                'on_hold',
                'rejected',
                'discussing',
              ],
            },
          },
        },
      },
      handler: (args, state) => {
        syncGovernanceStateFromDisk(state);
        const reportId = asString(args['reportId']);
        if (reportId) {
          const report = state.approvalReports.get(reportId);
          if (!report) {
            throw new Error(`ApprovalReport not found: "${reportId}".`);
          }
          return {
            report,
            markdown: renderApprovalReportMarkdown(report),
          };
        }
        const statusFilter = asString(args['status']) as ApprovalReportStatus | undefined;
        const reports = [...state.approvalReports.values()]
          .filter((r) => !statusFilter || r.status === statusFilter)
          .sort((a, b) => a.id.localeCompare(b.id));
        return {
          count: reports.length,
          reports: reports.map((r) => ({
            id: r.id,
            title: r.title,
            status: r.status,
            summary: r.summary,
            updatedAt: r.updatedAt,
          })),
        };
      },
    },

    {
      definition: {
        name: 'dss_improve_decide',
        description:
          'Apply a Q62 user decision (approved, needs_improvement, on_hold, rejected, discussing, pending) to a Self-Improvement ApprovalReport with strict transition validation. ALL transitions over MCP require an out-of-band server-issued single-use humanApprovalToken bound to reportId, contentHash, and decidedBy.',
        inputSchema: {
          type: 'object',
          properties: {
            reportId: { type: 'string' },
            nextStatus: {
              type: 'string',
              enum: [
                'pending',
                'approved',
                'needs_improvement',
                'on_hold',
                'rejected',
                'discussing',
              ],
            },
            decidedBy: { type: 'string' },
            humanApprovalToken: {
              type: 'string',
              description:
                'Single-use out-of-band human approval token required for ALL approval report transitions.',
            },
            note: { type: 'string' },
          },
          required: ['reportId', 'nextStatus', 'decidedBy'],
        },
      },
      handler: (args, state) => {
        const reportId = asString(args['reportId']);
        const nextStatus = asString(args['nextStatus']) as ApprovalReportStatus | undefined;
        const decidedBy = asString(args['decidedBy']);
        if (!nextStatus || !decidedBy) {
          throw new Error('dss_improve_decide requires "nextStatus" and "decidedBy".');
        }

        if (args['report'] !== undefined) {
          throw new SeparationOfPowersError(
            'HUMAN_APPROVAL_REQUIRED',
            'Caller-forged inline "report" objects are not permitted in dss_improve_decide; reportId must reference an existing report in server governance state (Q62/Q64).',
            { proposerId: '', implementerId: '', evaluatorId: '', approverId: decidedBy },
          );
        }

        if (!reportId) {
          throw new Error('dss_improve_decide requires a non-empty "reportId".');
        }

        syncGovernanceStateFromDisk(state);
        const existing = state.approvalReports.get(reportId);

        if (!existing) {
          throw new Error(`ApprovalReport not found: "${reportId}".`);
        }

        const fallbackActors: GovernanceActorRecord = existing.actors
          ? { ...existing.actors, approverId: decidedBy }
          : { proposerId: '', implementerId: '', evaluatorId: '', approverId: decidedBy };

        if (isDisallowedApprover(decidedBy)) {
          throw new SeparationOfPowersError(
            'HUMAN_APPROVAL_REQUIRED',
            `Non-human/automation or placeholder actor "${decidedBy}" cannot transition report "${existing.id}" to "${nextStatus}" over MCP; explicit human operator decision is required (Q61/Q64).`,
            fallbackActors,
          );
        }

        const isTerminalTransition = nextStatus === 'approved' || nextStatus === 'rejected';
        const providedToken = asString(args['humanApprovalToken']);
        const expectedContentHash = computeReportContentHash(existing);

        if (nextStatus === 'approved' && existing.actors) {
          const normalizedDecider = normalizeActorId(decidedBy);
          const proposerId = normalizeActorId(existing.actors.proposerId);
          const implementerId = normalizeActorId(existing.actors.implementerId);
          const evaluatorId = normalizeActorId(existing.actors.evaluatorId);
          if (
            normalizedDecider === proposerId ||
            normalizedDecider === implementerId ||
            normalizedDecider === evaluatorId
          ) {
            throw new SeparationOfPowersError(
              'SELF_APPROVAL_FORBIDDEN',
              `Actor "${decidedBy}" cannot self-approve report "${existing.id}" after acting as proposer/implementer/evaluator (Q64).`,
              fallbackActors,
            );
          }
        }

        const allowedNext = VALID_APPROVAL_TRANSITIONS[existing.status];
        if (!allowedNext.includes(nextStatus)) {
          throw new InvalidApprovalTransitionError(
            existing.status,
            nextStatus,
            `Invalid approval report transition: "${existing.status}" -> "${nextStatus}". Allowed: ${
              allowedNext.length > 0 ? allowedNext.join(', ') : '(terminal state)'
            }.`,
          );
        }

        const tokenValid = consumeHumanApprovalToken(state, {
          token: providedToken,
          reportId: existing.id,
          contentHash: expectedContentHash,
          decidedBy,
        });
        if (!tokenValid) {
          throw new SeparationOfPowersError(
            'HUMAN_APPROVAL_REQUIRED',
            `Transitioning report "${existing.id}" to "${nextStatus}" over MCP requires a valid, unused out-of-band humanApprovalToken bound to reportId, contentHash, and decidedBy (Q61/Q64/M13 M5b).`,
            fallbackActors,
          );
        }
        const isHumanApprover = isTerminalTransition;

        const updated = applyApprovalDecision(existing, {
          nextStatus,
          decidedBy,
          note: asString(args['note']),
          isHumanApprover,
        });
        saveApprovalReport(state, updated);
        if (updated.status === 'rejected') {
          updateFailureStore(failureRecordsPath(state), state.failureStore, (store) =>
            recordRejectedReport(store, updated, asString(args['note'])),
          );
        }
        return {
          report: updated,
          markdown: renderApprovalReportMarkdown(updated),
        };
      },
    },

    {
      definition: {
        name: 'dss_metrics_trend',
        description:
          'Record, list, or compare Q66 long-term cohort evaluation metrics across versions to verify fewer human interventions with maintained or improved quality.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['record', 'list', 'compare'] },
            snapshot: { type: 'object' },
            taskSetId: { type: 'string' },
            baselineVersion: { type: 'string' },
            candidateVersion: { type: 'string' },
            baseline: { type: 'object' },
            candidate: { type: 'object' },
            qualityTolerance: { type: 'number' },
          },
        },
      },
      handler: (args, state) => {
        const action = asString(args['action']) ?? 'list';
        if (action === 'record') {
          const snapshot = asRecord(args['snapshot']) as unknown as
            | CohortMetricsSnapshot
            | undefined;
          if (!snapshot) throw new Error('Action "record" requires "snapshot".');
          const saved = state.metricsTracker.recordSnapshot(snapshot);
          return { snapshot: saved };
        }
        if (action === 'compare') {
          const baseline = asRecord(args['baseline']) as unknown as
            | CohortMetricsSnapshot
            | undefined;
          const candidate = asRecord(args['candidate']) as unknown as
            | CohortMetricsSnapshot
            | undefined;
          if (baseline && candidate) {
            return compareCohortMetrics(baseline, candidate, {
              qualityTolerance: asNumber(args['qualityTolerance']),
            });
          }
          const taskSetId = asString(args['taskSetId']);
          const baselineVersion = asString(args['baselineVersion']);
          const candidateVersion = asString(args['candidateVersion']);
          if (!taskSetId || !baselineVersion || !candidateVersion) {
            throw new Error(
              'Action "compare" requires ("taskSetId", "baselineVersion", "candidateVersion") or inline ("baseline", "candidate").',
            );
          }
          return state.metricsTracker.compareVersions(
            taskSetId,
            baselineVersion,
            candidateVersion,
            {
              qualityTolerance: asNumber(args['qualityTolerance']),
            },
          );
        }
        return {
          snapshots: state.metricsTracker.listSnapshots(asString(args['taskSetId'])),
        };
      },
    },

    {
      definition: {
        name: 'dss_studio_start',
        description:
          'Start the shared local Design System Studio web workbench (dynamically loading @dss/studio-app or bundled ./studio-server.mjs) for live preview, direct SSOT editing, and Graph Explorer.',
        inputSchema: {
          type: 'object',
          properties: {
            host: { type: 'string' },
            port: { type: 'number' },
            projectDir: { type: 'string' },
            knowledgeDir: { type: 'string' },
          },
        },
      },
      handler: async (args, state) => {
        if (state.studioHandle) {
          return {
            status: 'already-running',
            url: state.studioHandle.url,
            host: state.studioHandle.host,
            port: state.studioHandle.port,
            stateSummary: state.studioHandle.getStateSummary(),
            operatorSecretNote:
              'For privileged Studio human-gate endpoints (approval/publish token issuance and external opt-in), set DSS_STUDIO_OPERATOR_SECRET out-of-band before starting Studio and pass it via the X-DSS-Operator-Secret header (the secret value is never exposed via MCP, HTML, or /api/state).',
          };
        }

        const mod = await state.studioLoader();
        if (!mod || typeof mod.startStudioServer !== 'function') {
          return {
            status: 'unavailable',
            available: false,
            message:
              'Studio server runtime (@dss/studio-app or sibling ./studio-server.mjs) does not export startStudioServer in this build.',
            workspaceRoot: state.paths.workspaceRoot,
            knowledgeDir: state.paths.knowledgeDir,
          };
        }

        const projectDirArg = asString(args['projectDir']);
        const safeProjectDir = projectDirArg
          ? resolveSafeInputPath(projectDirArg, state)
          : undefined;
        if (projectDirArg && safeProjectDir) {
          assertNotProtectedStudioDir(projectDirArg, safeProjectDir, state, 'projectDir');
        }
        const knowledgeDirArg = asString(args['knowledgeDir']);
        const safeKnowledgeDir = knowledgeDirArg
          ? resolveSafeInputPath(knowledgeDirArg, state, [state.paths.knowledgeDir])
          : state.paths.knowledgeDir;
        if (knowledgeDirArg) {
          assertNotProtectedStudioDir(knowledgeDirArg, safeKnowledgeDir, state, 'knowledgeDir');
        }

        const handle = await mod.startStudioServer({
          host: asString(args['host']) ?? '127.0.0.1',
          port: asNumber(args['port']) ?? 0,
          workspaceRoot: state.paths.workspaceRoot,
          projectDir: safeProjectDir,
          stateDir: state.paths.stateDir,
          knowledgeDir: safeKnowledgeDir,
        });
        state.studioHandle = handle;

        return {
          status: 'running',
          available: true,
          url: handle.url,
          host: handle.host,
          port: handle.port,
          stateSummary: handle.getStateSummary(),
          operatorSecretNote:
            'For privileged Studio human-gate endpoints (approval/publish token issuance and external opt-in), set DSS_STUDIO_OPERATOR_SECRET out-of-band before starting Studio and pass it via the X-DSS-Operator-Secret header (the secret value is never exposed via MCP, HTML, or /api/state).',
        };
      },
    },

    {
      definition: {
        name: 'dss_studio_status',
        description:
          'Check whether the local Design System Studio web workbench is running and return its URL, port, and state summary.',
        inputSchema: {
          type: 'object',
          properties: {
            stop: {
              type: 'boolean',
              description: 'Optional flag to stop the running Studio server.',
            },
          },
        },
      },
      handler: async (args, state) => {
        if (!state.studioHandle) {
          return {
            running: false,
            workspaceRoot: state.paths.workspaceRoot,
            knowledgeDir: state.paths.knowledgeDir,
            activeSpecId: state.activeSpec?.id ?? null,
            revisionsCount: state.specHistory.length,
          };
        }
        if (asBoolean(args['stop'])) {
          const url = state.studioHandle.url;
          await state.studioHandle.close();
          state.studioHandle = null;
          return { running: false, stoppedUrl: url };
        }
        return {
          running: true,
          url: state.studioHandle.url,
          host: state.studioHandle.host,
          port: state.studioHandle.port,
          stateSummary: state.studioHandle.getStateSummary(),
        };
      },
    },

    {
      definition: {
        name: 'dss_improve_schedule',
        description:
          'Manage the Q63 in-process self-improvement TriggerScheduler (status, record events/cooldowns, run trigger, or inspect durable JSONL run history) without installing any OS service or cron.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['status', 'record', 'run', 'history'] },
            trigger: { type: 'string', enum: [...SCHEDULER_TRIGGERS, 'periodic', 'idle'] },
            events: { type: 'array', items: { type: 'object' } },
            cooldownMs: { type: 'number' },
            force: { type: 'boolean' },
            maxIterations: { type: 'number' },
            maxBudgetUnits: { type: 'number' },
            maxWallMs: { type: 'number' },
            limit: { type: 'number' },
            note: { type: 'string' },
            historyPath: { type: 'string' },
          },
        },
      },
      handler: (args, state) => {
        const action = asString(args['action']) ?? 'status';
        const scheduler = getSchedulerForState(state, asString(args['historyPath']));

        if (action === 'record') {
          let recordedEvents = 0;
          const rawEvents = Array.isArray(args['events']) ? args['events'] : [];
          for (const raw of rawEvents) {
            const evt = asRecord(raw);
            if (
              evt &&
              typeof evt['signalType'] === 'string' &&
              typeof evt['summary'] === 'string'
            ) {
              state.telemetryStore.record(
                evt as unknown as Omit<TelemetryEvent, 'id' | 'timestamp' | 'visibility'> & {
                  id?: string;
                  timestamp?: string;
                  visibility?: TelemetryEvent['visibility'];
                },
              );
              recordedEvents += 1;
            }
          }
          const trigger = asString(args['trigger']) as SchedulerTriggerInput | undefined;
          const cooldownMs = asNumber(args['cooldownMs']);
          if (trigger && cooldownMs !== undefined) {
            scheduler.setCooldown(trigger, cooldownMs);
          }
          return {
            recordedEvents,
            status: scheduler.getStatus(),
          };
        }

        if (action === 'run') {
          const trigger = (asString(args['trigger']) ?? 'periodic-tick') as SchedulerTriggerInput;
          const rawEvents = Array.isArray(args['events']) ? args['events'] : [];
          const inlineEvents: TelemetryEvent[] = [];
          for (const raw of rawEvents) {
            const evt = asRecord(raw);
            if (
              evt &&
              typeof evt['signalType'] === 'string' &&
              typeof evt['summary'] === 'string'
            ) {
              inlineEvents.push(
                state.telemetryStore.record(
                  evt as unknown as Omit<TelemetryEvent, 'id' | 'timestamp' | 'visibility'> & {
                    id?: string;
                    timestamp?: string;
                    visibility?: TelemetryEvent['visibility'];
                  },
                ),
              );
            }
          }

          syncFailureStore(failureRecordsPath(state), state.failureStore);
          const out = scheduler.triggerNow(trigger, {
            force: asBoolean(args['force']),
            maxIterations: asNumber(args['maxIterations']),
            maxBudgetUnits: asNumber(args['maxBudgetUnits']),
            maxWallMs: asNumber(args['maxWallMs']),
            note: asString(args['note']),
          });

          let storedReportIds: string[] = [];
          if (out.loopResult) {
            syncGovernanceStateFromDisk(state);
            const incomingReports: ApprovalReport[] = [
              ...out.loopResult.defectsFound.map((d) => d.approvalReport),
              ...out.loopResult.featureCandidates
                .map((c) => c.approvalReport)
                .filter((r): r is ApprovalReport => r !== undefined),
            ];
            const mergeResult = mergeScannedApprovalReports(state.approvalReports, incomingReports);
            state.approvalReports.clear();
            for (const [id, report] of mergeResult.merged.entries()) {
              state.approvalReports.set(id, report);
            }
            storedReportIds = mergeResult.storedReportIds;
            if (mergeResult.addedOrUpdatedIds.length > 0) {
              persistGovernanceState(state);
            }
          }

          return {
            record: out.record,
            storedReportIds,
            inlineEventsRecorded: inlineEvents.length,
            status: scheduler.getStatus(),
          };
        }

        if (action === 'history') {
          const trigger = asString(args['trigger']) as SchedulerTriggerInput | undefined;
          const history = scheduler.getRunHistory({
            trigger,
            limit: asNumber(args['limit']),
          });
          return {
            count: history.length,
            historyPath: scheduler.historyPath,
            history,
          };
        }

        return scheduler.getStatus();
      },
    },

    {
      definition: {
        name: 'dss_improve_worktree_experiment',
        description:
          'Run a Q59 isolated git worktree self-improvement experiment with pre-flight governance tamper & separation-of-powers guards, Q62 ApprovalReport staging, and guaranteed worktree cleanup. Fail-closed default runs isolated worktree dry-run diff & syntax validation only (dryRun: true; host test execution is skipped unless DSS_ALLOW_MCP_WORKTREE_EXEC=1 is explicitly enabled in the environment).',
        inputSchema: {
          type: 'object',
          properties: {
            repoDir: { type: 'string' },
            patchFiles: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  path: { type: 'string' },
                  content: { type: 'string' },
                },
                required: ['path', 'content'],
              },
            },
            reproTestFile: {
              type: 'object',
              properties: {
                path: { type: 'string' },
                content: { type: 'string' },
              },
              required: ['path', 'content'],
            },
            testCommand: { type: 'array', items: { type: 'string' } },
            actors: { type: 'object' },
            preApprovedPolicyId: { type: 'string' },
            isHumanApprover: { type: 'boolean' },
            targetKinds: { type: 'array', items: { type: 'string' } },
            title: { type: 'string' },
            summary: { type: 'string' },
            localesToCheck: { type: 'array', items: { type: 'string' } },
            enqueueApprovalReport: { type: 'boolean' },
          },
          required: ['patchFiles', 'reproTestFile', 'testCommand', 'actors'],
        },
      },
      handler: (args, state) => {
        const repoDirArg = asString(args['repoDir']);
        const repoDir = repoDirArg
          ? resolveSafeOutputPath(repoDirArg, state)
          : state.paths.workspaceRoot;
        const rawPatches = Array.isArray(args['patchFiles']) ? args['patchFiles'] : [];
        const patchFiles: WorktreeFilePatch[] = rawPatches.map((entry) => {
          const rec = asRecord(entry);
          if (!rec || typeof rec['path'] !== 'string' || typeof rec['content'] !== 'string') {
            throw new Error('Each patchFiles entry must have string "path" and "content".');
          }
          return { path: rec['path'], content: rec['content'] };
        });

        const reproRec = asRecord(args['reproTestFile']);
        if (
          !reproRec ||
          typeof reproRec['path'] !== 'string' ||
          typeof reproRec['content'] !== 'string'
        ) {
          throw new Error(
            'dss_improve_worktree_experiment requires "reproTestFile" with string "path" and "content".',
          );
        }
        const rawTestCommand = asStringArray(args['testCommand']);
        if (!rawTestCommand || rawTestCommand.length === 0) {
          throw new Error(
            'dss_improve_worktree_experiment requires a non-empty string[] "testCommand".',
          );
        }
        const validatedTestCommand = validateWorktreeTestCommand(rawTestCommand);
        const actors = asRecord(args['actors']) as unknown as GovernanceActorRecord | undefined;
        if (!actors) {
          throw new Error(
            'dss_improve_worktree_experiment requires "actors" (GovernanceActorRecord).',
          );
        }

        const enqueue = asBoolean(args['enqueueApprovalReport']) ?? true;
        const allowHostExec =
          process.env['DSS_ALLOW_MCP_WORKTREE_EXEC'] === '1' &&
          asBoolean(args['allowUnsafeExec']) === true;
        const result = runIsolatedWorktreeExperiment({
          repoDir,
          patchFiles,
          reproTestFile: { path: reproRec['path'], content: reproRec['content'] },
          testCommand: validatedTestCommand,
          actors,
          approvalQueue: enqueue ? state.approvalReports : undefined,
          preApprovedPolicyId: asString(args['preApprovedPolicyId']),
          isHumanApprover: false,
          dryRun: !allowHostExec,
          targetKinds: asStringArray(args['targetKinds']),
          title: asString(args['title']),
          summary: asString(args['summary']),
          localesToCheck: asStringArray(args['localesToCheck']),
        });
        if (enqueue) {
          persistGovernanceState(state);
        }
        return result;
      },
    },

    {
      definition: {
        name: 'dss_cohort_eval',
        description:
          'Execute a Q66 multi-version longitudinal cohort evaluation across candidate versions and tasks, persist cohort history JSON, and return CohortComparisonReport deltas.',
        inputSchema: {
          type: 'object',
          properties: {
            taskSetId: { type: 'string' },
            versions: { type: 'array', items: { type: 'object' } },
            tasks: { type: 'array', items: { type: 'object' } },
            historyFilePath: { type: 'string' },
            qualityTolerance: { type: 'number' },
          },
          required: ['taskSetId', 'versions', 'tasks'],
        },
      },
      handler: async (args, state) => {
        const taskSetId = asString(args['taskSetId']);
        const versions = Array.isArray(args['versions'])
          ? (args['versions'] as CohortVersionSpec[])
          : undefined;
        const tasks = Array.isArray(args['tasks'])
          ? (args['tasks'] as CohortEvaluationTask[])
          : undefined;
        if (!taskSetId || !versions || !tasks) {
          throw new Error('dss_cohort_eval requires "taskSetId", "versions", and "tasks".');
        }

        const historyFilePathArg = asString(args['historyFilePath']);
        const historyFilePath = historyFilePathArg
          ? resolveSafeStateHistoryPath(historyFilePathArg, state, 'cohort historyFilePath')
          : path.join(state.paths.stateDir, 'self-improvement', 'cohort-history.json');

        return await runMultiVersionCohortEvaluation({
          taskSetId,
          versions,
          tasks,
          historyFilePath,
          qualityTolerance: asNumber(args['qualityTolerance']),
          tracker: state.metricsTracker,
        });
      },
    },

    {
      definition: {
        name: 'dss_governance_audit',
        description:
          'Run the P04/P05/P06/Q47/Q64 runtime governance and model-policy audit against Orca worker receipts and orphan review snapshot evidence.',
        inputSchema: {
          type: 'object',
          properties: {
            runId: { type: 'string' },
            coordinator: { type: 'string' },
            expectedRunId: { type: 'string' },
            expectedWorkerModel: { type: 'string' },
            expectedReviewModel: { type: 'string' },
            workers: { type: 'array', items: { type: 'object' } },
            reviewSnapshots: { type: 'array', items: { type: 'object' } },
            orcaRunJson: { type: 'object' },
            inputJsonPath: { type: 'string' },
            includeMarkdown: { type: 'boolean' },
          },
        },
      },
      handler: (args, state) => {
        let loaded: Record<string, unknown> = {};
        const inputJsonPathArg = asString(args['inputJsonPath']);
        if (inputJsonPathArg) {
          const inputJsonPath = resolveSafeInputPath(inputJsonPathArg, state);
          loaded = readJsonFileSafe<Record<string, unknown>>(
            inputJsonPath,
            'Governance audit input JSON',
          );
        } else if (asRecord(args['orcaRunJson'])) {
          loaded = asRecord(args['orcaRunJson'])!;
        }

        const loadedResult = asRecord(loaded['result']);
        const loadedScope = asRecord(loadedResult?.['scope']);

        const runId =
          asString(args['runId']) ?? asString(loaded['runId']) ?? asString(loadedScope?.['run']);
        if (!runId) {
          throw new Error(
            'dss_governance_audit requires "runId" (or runId/scope.run in input JSON).',
          );
        }

        const workers = (
          Array.isArray(args['workers'])
            ? args['workers']
            : Array.isArray(loaded['workers'])
              ? loaded['workers']
              : Array.isArray(loadedResult?.['workers'])
                ? loadedResult['workers']
                : []
        ) as OrcaWorkerReceipt[];

        const reviewSnapshots = (
          Array.isArray(args['reviewSnapshots'])
            ? args['reviewSnapshots']
            : Array.isArray(loaded['reviewSnapshots'])
              ? loaded['reviewSnapshots']
              : []
        ) as ReviewSnapshotEvidence[];

        const auditInput: OrcaGovernanceAuditInput = {
          runId,
          coordinator:
            asString(args['coordinator']) ??
            asString(loaded['coordinator']) ??
            DEFAULT_COORDINATOR_NAME,
          expectedRunId: asString(args['expectedRunId']) ?? asString(loaded['expectedRunId']),
          expectedWorkerModel:
            asString(args['expectedWorkerModel']) ?? asString(loaded['expectedWorkerModel']),
          expectedReviewModel:
            asString(args['expectedReviewModel']) ?? asString(loaded['expectedReviewModel']),
          workers,
          reviewSnapshots,
        };

        const report = auditOrcaRunGovernance(auditInput);
        const includeMarkdown = asBoolean(args['includeMarkdown']) ?? true;
        return {
          ...report,
          markdown: includeMarkdown ? renderGovernanceAuditMarkdown(report) : undefined,
        };
      },
    },

    {
      definition: {
        name: 'dss_ingest_references',
        description:
          'Ingest Q13 design references (local CSS/JSON/Figma/TSX/SVG/Markdown/PDF/HTML files bounded by workspaceRoot/stateDir, HTTP(S) URLs with offline guard, or natural-language metadata) and return aspect-scoped extracted signals.',
        inputSchema: {
          type: 'object',
          properties: {
            references: {
              type: 'array',
              items: {
                oneOf: [{ type: 'string' }, { type: 'object' }],
              },
            },
            baseDir: { type: 'string' },
            offline: { type: 'boolean' },
            timeoutMs: { type: 'number' },
          },
          required: ['references'],
        },
      },
      handler: async (args, state) => {
        const references = Array.isArray(args['references'])
          ? (args['references'] as ReadonlyArray<string | RawReferenceInput>)
          : [];
        if (references.length === 0) {
          throw new Error('dss_ingest_references requires a non-empty "references" array.');
        }

        let baseDir = state.paths.workspaceRoot;
        const baseDirArg = asString(args['baseDir']);
        if (baseDirArg) {
          baseDir = resolveSafeOutputPath(baseDirArg, state);
        }

        const results = await ingestReferences(references, {
          baseDir,
          offline: asBoolean(args['offline']) ?? false,
          timeoutMs: asNumber(args['timeoutMs']),
          allowPrivateNetwork: state.allowPrivateNetwork,
        });

        return {
          count: results.length,
          ingestedCount: results.filter((r) => r.status === 'ingested').length,
          offlineSkippedCount: results.filter((r) => r.status === 'offline-skipped').length,
          results,
        };
      },
    },

    {
      definition: {
        name: 'dss_research_domain',
        description:
          'Run Q14 domain/market/competitor research combining local KnowledgeCatalog insights with optional live HTTP(S) web research endpointUrl via createHttpWebFetcher and strict offline guard.',
        inputSchema: {
          type: 'object',
          properties: {
            prompt: { type: 'string' },
            domain: { type: 'string' },
            locale: { type: 'string' },
            brief: { type: 'object' },
            offline: { type: 'boolean' },
            maxPatterns: { type: 'number' },
            endpointUrl: { type: 'string' },
            headers: { type: 'object' },
            timeoutMs: { type: 'number' },
          },
        },
      },
      handler: async (args, state) => {
        const brief = resolveBrief(args);
        const endpointUrl = asString(args['endpointUrl']);
        const offline = asBoolean(args['offline']) ?? !endpointUrl;
        const maxPatterns = asNumber(args['maxPatterns']) ?? 10;

        const rawHeaders = asRecord(args['headers']);
        const headers: Record<string, string> | undefined = rawHeaders
          ? Object.fromEntries(
              Object.entries(rawHeaders)
                .filter(([, value]) => typeof value === 'string')
                .map(([k, v]) => [k, v as string]),
            )
          : undefined;

        if (endpointUrl) {
          return await researchDomain(brief, state.catalog, {
            offline,
            maxPatterns,
            webFetcher: createHttpWebFetcher({
              endpointUrl,
              headers,
              timeoutMs: asNumber(args['timeoutMs']),
              allowPrivateNetwork: state.allowPrivateNetwork,
            }),
          });
        }

        return researchDomain(brief, state.catalog, {
          offline,
          maxPatterns,
        });
      },
    },

    {
      definition: {
        name: 'dss_watch_status',
        description:
          'Return Q53 in-process LiveChangeWatcher status (osServiceInstalled: false) and optionally run an on-demand scanOnce() or channelChange ingest returning drift changeEvents, affectedUrns, and impactReport.',
        inputSchema: {
          type: 'object',
          properties: {
            scan: { type: 'boolean', description: 'Run on-demand scanOnce() (default true).' },
            rootDir: { type: 'string' },
            watchPaths: { type: 'array', items: { type: 'string' } },
            includeGitDiff: { type: 'boolean' },
            channelChange: { type: 'object' },
          },
        },
      },
      handler: (args, state) => {
        const watcher = getWatcherForState(state, {
          rootDir: asString(args['rootDir']),
          watchPaths: asStringArray(args['watchPaths']),
          includeGitDiff: asBoolean(args['includeGitDiff']),
        });
        const channelRec = asRecord(args['channelChange']) as unknown as
          | ChannelChangeInput
          | undefined;
        const shouldScan = asBoolean(args['scan']) ?? true;
        const event = channelRec
          ? watcher.ingestChannelChange(channelRec)
          : shouldScan
            ? watcher.scanOnce('manual-scan')
            : null;
        const status = watcher.getStatus();

        return {
          detected: event !== null,
          status,
          osServiceInstalled: status.osServiceInstalled,
          changeEvents: event?.events ?? [],
          affectedUrns: event?.affectedUrns ?? [],
          impactReport: event?.impactReport ?? null,
          event,
        };
      },
    },

    {
      definition: {
        name: 'dss_anti_slop_audit',
        description:
          'Run the 6-Contract, 67-Check Anti-Slop Design Craft audit (D12/S12/W10/A12/M10/E11) with honest verdicts (PASS | PASS WITH WAIVERS | FAIL | INCOMPLETE) and Draft (no DESIGN.md) detection.',
        inputSchema: {
          type: 'object',
          properties: {
            html: { type: 'string' },
            css: { type: 'string' },
            designMd: { type: 'string' },
            spec: { type: 'object' },
            specPath: { type: 'string' },
            archetype: {
              type: 'string',
              enum: ['atelier', 'ledger', 'press', 'instrument', 'nordic', 'brutalist', 'glass'],
            },
            scope: {
              type: 'string',
              description: 'Optional audit scope identifier for strict waiver scope matching.',
            },
            target: {
              type: 'string',
              description: 'Optional audit target identifier for strict waiver target matching.',
            },
            mode: { type: 'string', enum: ['during', 'after', 'ask'] },
            strict: { type: 'boolean' },
            waivers: { type: 'array', items: { type: 'object' } },
            evidence: { type: 'object' },
            colorPairs: { type: 'object' },
            now: { type: 'string' },
          },
        },
      },
      handler: (args, state) => {
        let spec: DesignSystemSpec | undefined;
        if (asRecord(args['spec'])) {
          spec = asRecord(args['spec']) as unknown as DesignSystemSpec;
        } else if (asString(args['specPath'])) {
          const safeSpecPath = resolveSafeInputPath(asString(args['specPath'])!, state);
          spec = readJsonFileSafe<DesignSystemSpec>(safeSpecPath, 'Spec file');
        } else if (
          !asString(args['html']) &&
          !asString(args['css']) &&
          !asString(args['designMd']) &&
          state.activeSpec
        ) {
          spec = state.activeSpec;
        }
        return auditAntiSlop({
          html: asString(args['html']),
          css: asString(args['css']),
          designMd: args['designMd'] === null ? null : asString(args['designMd']),
          spec,
          archetype: asString(args['archetype']) as DesignArchetypeId | undefined,
          scope: asString(args['scope']),
          target: asString(args['target']),
          mode: (asString(args['mode']) as AntiSlopWorkflowMode | undefined) ?? 'after',
          strict: asBoolean(args['strict']) === true,
          waivers: Array.isArray(args['waivers'])
            ? (args['waivers'] as AntiSlopWaiver[])
            : undefined,
          evidence: asRecord(args['evidence']) as AntiSlopEvidenceInput | undefined,
          colorPairs: asRecord(args['colorPairs']) as
            | {
                body?: { foreground: string; background: string };
                primary?: { foreground: string; background: string };
              }
            | undefined,
          now: asString(args['now']),
        });
      },
    },

    {
      definition: {
        name: 'dss_anti_slop_fix',
        description:
          'Preview or apply safe mechanical anti-slop fixes (gradient cliché removal, blur orb cleanup, WCAG AA contrast repair, prefers-reduced-motion injection, DESIGN.md draft). Defaults dryRun: true (read-only diff preview unless dryRun: false && approved: true).',
        inputSchema: {
          type: 'object',
          properties: {
            html: { type: 'string' },
            css: { type: 'string' },
            tokens: { type: 'object' },
            designMd: { type: 'string' },
            spec: { type: 'object' },
            archetype: {
              type: 'string',
              enum: ['atelier', 'ledger', 'press', 'instrument', 'nordic', 'brutalist', 'glass'],
            },
            dryRun: { type: 'boolean', description: 'Defaults to true (read-only diff preview).' },
            approved: {
              type: 'boolean',
              description: 'Must be true together with dryRun: false to apply fixes.',
            },
          },
        },
      },
      handler: (args, state) => {
        const spec = asRecord(args['spec'])
          ? (asRecord(args['spec']) as unknown as DesignSystemSpec)
          : (state.activeSpec ?? undefined);
        return fixAntiSlopIssues({
          html: asString(args['html']),
          css: asString(args['css']),
          tokens: asRecord(args['tokens']) as
            | {
                body?: { foreground: string; background: string };
                primary?: { foreground: string; background: string };
              }
            | undefined,
          designMd: args['designMd'] === null ? null : asString(args['designMd']),
          spec,
          archetype: asString(args['archetype']) as DesignArchetypeId | undefined,
          dryRun: asBoolean(args['dryRun']) ?? true,
          approved: asBoolean(args['approved']) === true,
        });
      },
    },

    {
      definition: {
        name: 'dss_design_md',
        description:
          'Generate or validate a concrete DESIGN.md contract (direction, visual school, WCAG 2.2 contrast ledger, typography, layout grammar, motion/glass budgets, forbidden clichés, structured waivers). Optional outPath is strictly confined inside workspaceRoot/stateDir.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['generate', 'validate'] },
            markdown: { type: 'string' },
            designMd: { type: 'string' },
            filePath: { type: 'string' },
            outPath: { type: 'string' },
            spec: { type: 'object' },
            brief: { type: 'object' },
            prompt: { type: 'string' },
            domain: { type: 'string' },
            locale: { type: 'string' },
            archetype: {
              type: 'string',
              enum: ['atelier', 'ledger', 'press', 'instrument', 'nordic', 'brutalist', 'glass'],
            },
            forbiddenCliches: { type: 'array', items: { type: 'string' } },
            waivers: { type: 'array', items: { type: 'object' } },
          },
        },
      },
      handler: (args, state) => {
        const action = (asString(args['action']) ?? 'generate') as 'generate' | 'validate';
        if (action === 'validate') {
          let markdown =
            args['markdown'] === null
              ? null
              : (asString(args['markdown']) ?? asString(args['designMd']));
          const rawFilePath = asString(args['filePath']);
          let resolvedFilePath: string | undefined;
          if (!markdown && rawFilePath) {
            resolvedFilePath = resolveSafeOutputPath(rawFilePath, state);
            markdown = existsSync(resolvedFilePath) ? readFileSync(resolvedFilePath, 'utf8') : null;
          }
          const validation = validateDesignMd(markdown);
          return {
            action: 'validate',
            filePath: resolvedFilePath ?? null,
            ...validation,
          };
        }
        if (action !== 'generate') {
          throw new Error(
            `Unsupported dss_design_md action "${action}". Use "generate" or "validate".`,
          );
        }

        const spec = asRecord(args['spec'])
          ? (asRecord(args['spec']) as unknown as DesignSystemSpec)
          : (state.activeSpec ?? undefined);
        const hasBriefInputs = Boolean(
          asRecord(args['brief']) ||
            asString(args['prompt']) ||
            asString(args['domain']) ||
            asString(args['locale']),
        );
        const brief = hasBriefInputs ? resolveBrief(args) : undefined;
        const markdown = generateDesignMd({
          spec,
          brief,
          archetype: asString(args['archetype']) as DesignArchetypeId | undefined,
          forbiddenCliches: asStringArray(args['forbiddenCliches']),
          waivers: Array.isArray(args['waivers'])
            ? (args['waivers'] as AntiSlopWaiver[])
            : undefined,
        });
        const validation = validateDesignMd(markdown);

        let writtenPath: string | null = null;
        const outPath = asString(args['outPath']);
        if (outPath) {
          const safeOutPath = resolveSafeOutputPath(outPath, state);
          mkdirSync(path.dirname(safeOutPath), { recursive: true });
          writeFileSync(safeOutPath, markdown, 'utf8');
          writtenPath = safeOutPath;
        }

        return {
          action: 'generate',
          outPath: writtenPath,
          validation,
          markdown,
        };
      },
    },

    {
      definition: {
        name: 'dss_solve_contrast',
        description:
          'Verify WCAG 2.2 AA/AAA contrast ratio for a foreground/background hex pair and deterministically solve lightness adjustments to meet targetRatio.',
        inputSchema: {
          type: 'object',
          properties: {
            foreground: { type: 'string', description: 'Hex color (e.g. #64748b)' },
            background: { type: 'string', description: 'Hex color (e.g. #ffffff)' },
            targetRatio: {
              type: 'number',
              description: 'Target WCAG contrast ratio (default 4.5 for AA, 7.0 for AAA).',
            },
            preserve: { type: 'string', enum: ['background', 'foreground'] },
          },
          required: ['foreground', 'background'],
        },
      },
      handler: (args) => {
        const foreground = asString(args['foreground']);
        const background = asString(args['background']);
        if (!foreground || !background) {
          throw new Error('dss_solve_contrast requires foreground and background hex colors.');
        }
        return solveAccessibleColorPair({
          foreground,
          background,
          targetRatio: asNumber(args['targetRatio']) ?? 4.5,
          preserve:
            (asString(args['preserve']) as 'background' | 'foreground' | undefined) ?? 'background',
        });
      },
    },

    {
      definition: {
        name: 'dss_triage_ecosystem',
        description:
          'Run Principle 4 7-tier license compliance triage (MIT/Apache, GPL/AGPL, Commons Clause, Split-License, Proprietary Pro, Credit-Metered, Unverified) and/or Principle 5 read-approve-attach skill install risk inspection.',
        inputSchema: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['license', 'skill', 'both'] },
            name: { type: 'string' },
            licenseText: { type: 'string' },
            licenseField: { type: 'string' },
            readmeText: { type: 'string' },
            pricingNotes: { type: 'string' },
            items: { type: 'array', items: { type: 'object' } },
            skillMarkdown: { type: 'string' },
            skillPath: { type: 'string' },
          },
        },
      },
      handler: (args, state) => {
        const explicitMode = asString(args['mode']) as 'license' | 'skill' | 'both' | undefined;
        let skillMarkdown = asString(args['skillMarkdown']);
        const skillPath = asString(args['skillPath']);
        if (!skillMarkdown && skillPath) {
          const safeSkillPath = resolveSafeOutputPath(skillPath, state);
          skillMarkdown = readFileSync(safeSkillPath, 'utf8');
        }

        const hasLicenseInput = Boolean(
          asString(args['name']) ||
            asString(args['licenseText']) ||
            asString(args['licenseField']) ||
            asString(args['readmeText']) ||
            asString(args['pricingNotes']) ||
            (Array.isArray(args['items']) && args['items'].length > 0),
        );
        const hasSkillInput = Boolean(skillMarkdown);
        const mode: 'license' | 'skill' | 'both' =
          explicitMode ??
          (hasLicenseInput && hasSkillInput ? 'both' : hasSkillInput ? 'skill' : 'license');

        let licenseTriage = null;
        let licenseBatch = null;
        if (mode === 'license' || mode === 'both') {
          if (Array.isArray(args['items']) && args['items'].length > 0) {
            licenseBatch = (args['items'] as LicenseTriageInput[]).map((item) =>
              triageLicenseCompliance({
                name: String(item.name ?? 'unnamed-package'),
                licenseText: item.licenseText,
                licenseField: item.licenseField,
                readmeText: item.readmeText,
                pricingNotes: item.pricingNotes,
              }),
            );
            licenseTriage = licenseBatch[0] ?? null;
          } else {
            licenseTriage = triageLicenseCompliance({
              name: asString(args['name']) ?? 'unnamed-package',
              licenseText: asString(args['licenseText']),
              licenseField: asString(args['licenseField']),
              readmeText: asString(args['readmeText']),
              pricingNotes: asString(args['pricingNotes']),
            });
          }
        }

        const skillRisk =
          mode === 'skill' || mode === 'both' ? inspectSkillInstallRisk(skillMarkdown ?? '') : null;

        return {
          mode,
          licenseTriage,
          licenseBatch,
          skillRisk,
        };
      },
    },

    {
      definition: {
        name: 'dss_npm_publish',
        description:
          'Prepare, dry-run plan (default), or strictly human-opt-in execute npm package publication for a confined bundleDir. Publishing via MCP ALWAYS refuses unless dryRun: false, userExplicitlyApproved: true, human approvedBy, and a valid out-of-band server-issued confirmationToken are provided.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['prepare', 'dry-run', 'publish'] },
            bundleDir: { type: 'string' },
            packageName: { type: 'string' },
            version: { type: 'string' },
            visibility: { type: 'string', enum: ['public', 'personal', 'private'] },
            skipCompile: { type: 'boolean' },
            registry: { type: 'string' },
            access: { type: 'string', enum: ['public', 'restricted'] },
            allowPublicPrivateOverride: { type: 'boolean' },
            dryRun: { type: 'boolean' },
            userExplicitlyApproved: { type: 'boolean' },
            approvedBy: { type: 'string' },
            confirmationToken: { type: 'string' },
          },
          required: ['bundleDir'],
        },
      },
      handler: (args, state) => {
        const rawBundleDir = asString(args['bundleDir']);
        if (!rawBundleDir) {
          throw new Error('dss_npm_publish requires a bundleDir inside workspaceRoot or stateDir.');
        }
        const safeBundleDir = resolveSafeInputPath(rawBundleDir, state);
        assertPublishableBundleDir(safeBundleDir, {
          rawPath: rawBundleDir,
          workspaceRoot: state.paths.workspaceRoot,
          stateDir: state.paths.stateDir,
        });
        const action = (asString(args['action']) ?? 'dry-run') as 'prepare' | 'dry-run' | 'publish';
        const packageName = asString(args['packageName']);
        const visibility = asString(args['visibility']) as
          | 'public'
          | 'personal'
          | 'private'
          | undefined;
        const registry = asString(args['registry']);
        const access = asString(args['access']) as 'public' | 'restricted' | undefined;
        const allowPublicPrivateOverride = asBoolean(args['allowPublicPrivateOverride']);

        if (action === 'prepare') {
          let authorizedOverride = false;
          if (allowPublicPrivateOverride === true) {
            const userExplicitlyApproved = asBoolean(args['userExplicitlyApproved']);
            const approvedBy = asString(args['approvedBy'])?.trim() ?? '';
            const confirmationToken = asString(args['confirmationToken'])?.trim();
            if (userExplicitlyApproved !== true) {
              throw humanConfirmationError(
                'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: allowPublicPrivateOverride=true on action "prepare" requires userExplicitlyApproved: true, a real human approvedBy, and a valid human publish confirmationToken.',
              );
            }
            if (isDisallowedApprover(approvedBy)) {
              throw humanConfirmationError(
                `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: allowPublicPrivateOverride=true on action "prepare" requires a real human operator in approvedBy; rejected "${approvedBy}".`,
              );
            }
            const consumed = consumeHumanPublishToken(state, {
              token: confirmationToken,
              bundleDir: safeBundleDir,
              approvedBy,
              packageName,
              version: asString(args['version']),
              access,
              registry,
              visibility,
              allowPublicPrivateOverride: true,
            });
            if (!consumed) {
              throw humanConfirmationError(
                'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: allowPublicPrivateOverride=true on action "prepare" requires a valid, unused, unexpired human publish confirmationToken bound to bundleDir, allowPublicPrivateOverride=true, and human approvedBy.',
              );
            }
            authorizedOverride = true;
          }
          return {
            action: 'prepare',
            ...prepareNpmPackage(safeBundleDir, {
              packageName,
              version: asString(args['version']),
              visibility,
              allowPublicPrivateOverride: authorizedOverride,
              skipCompile: asBoolean(args['skipCompile']),
            }),
          };
        }

        if (action === 'dry-run') {
          return {
            action: 'dry-run',
            ...planNpmPublish(safeBundleDir, {
              packageName,
              registry,
              access,
              allowPublicPrivateOverride,
              visibility,
            }),
          };
        }

        if (action !== 'publish') {
          throw new Error(
            `Unsupported dss_npm_publish action "${action}". Use "prepare", "dry-run", or "publish".`,
          );
        }

        const dryRun = asBoolean(args['dryRun']);
        if (dryRun !== false) {
          throw humanConfirmationError(
            'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: action "publish" requires explicit dryRun: false alongside human approval and a server-issued confirmationToken (use action: "dry-run" to plan safely).',
          );
        }

        const userExplicitlyApproved = asBoolean(args['userExplicitlyApproved']) === true;
        if (!userExplicitlyApproved) {
          throw humanConfirmationError(
            'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: userExplicitlyApproved must be explicitly true.',
          );
        }

        const approvedBy = asString(args['approvedBy']);
        if (isDisallowedApprover(approvedBy)) {
          throw humanConfirmationError(
            `NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: approvedBy "${approvedBy ?? ''}" must identify a valid non-automation human operator.`,
          );
        }

        const confirmationToken = asString(args['confirmationToken']);
        const tokenValid = consumeHumanPublishToken(state, {
          token: confirmationToken,
          bundleDir: safeBundleDir,
          approvedBy: approvedBy!,
          packageName,
          version: asString(args['version']),
          access,
          registry,
          visibility,
          allowPublicPrivateOverride,
        });
        if (!tokenValid) {
          throw humanConfirmationError(
            'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED: on-disk bundle identity/version/access/registry/digest mismatch or invalid confirmationToken; explicit human re-confirmation is required.',
          );
        }

        return {
          action: 'publish',
          ...executeNpmPublish(safeBundleDir, {
            packageName,
            registry,
            access,
            allowPublicPrivateOverride,
            visibility,
            dryRun: false,
            userExplicitlyApproved: true,
            approvedBy,
            confirmationToken,
            expectedConfirmationToken: confirmationToken,
            commandRunner: state.npmCommandRunner,
          }),
        };
      },
    },
  ];

  const TOOL_ANNOTATIONS: Record<string, McpToolAnnotations> = {
    dss_classify_and_interview: {
      title: 'Classify & Interview',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_research: {
      title: 'Research Domain (Local Catalog)',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_propose_directions: {
      title: 'Propose 3 Design Directions',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_remix_directions: {
      title: 'Remix Design Directions',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_apply_feedback: {
      title: 'Apply Emotional Feedback',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_generate_system: {
      title: 'Generate Design System Bundle',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_adopt_existing_design: {
      title: 'Adopt Existing Design',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
    dss_extract_codebase: {
      title: 'Extract Codebase to Spec',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_audit_project: {
      title: 'Audit Project Against Spec',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_generate_migration: {
      title: 'Generate Migration Guide',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_edit_ssot: {
      title: 'Edit SSOT Spec Properties',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_history_rollback: {
      title: 'Inspect or Rollback SSOT History',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_inherit: {
      title: 'Inherit a Base Design System',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_preferences: {
      title: 'Manage Scoped Preferences',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_evaluate_design: {
      title: 'Evaluate Design Quality',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_check_cliches: {
      title: 'Check AI Design Clichés',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_check_similarity: {
      title: 'Check Structural Similarity',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_auto_improve_design: {
      title: 'Auto-Improve Design Loop',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_blind_compare: {
      title: 'Blind Compare Candidates',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_record_decision: {
      title: 'Record Design Decision',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_benchmark_query: {
      title: 'Query Benchmark Catalog',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_benchmark_compare: {
      title: 'Compare Benchmarked Component',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_benchmark_register: {
      title: 'Register Custom Benchmark',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_graph_status: {
      title: 'Graph SSOT Status',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_graph_impact: {
      title: 'Graph Impact Analysis',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_graph_query: {
      title: 'Query Graph SSOT',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_graph_consistency: {
      title: 'Check Graph SSOT Consistency',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_figma_sync: {
      title: 'Figma Flow Sync',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
    dss_figma_resolve_conflict: {
      title: 'Resolve Figma/SSOT Conflict',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_ai_consume: {
      title: 'AI Consumer Protocol',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_extensions: {
      title: 'Third-Party Extensions',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_improve_scan: {
      title: 'Self-Improvement Scan',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_improve_report: {
      title: 'Self-Improvement Reports',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_improve_decide: {
      title: 'Decide Approval Report',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_metrics_trend: {
      title: 'Cohort Metrics Trend',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_studio_start: {
      title: 'Start Local Studio Workbench',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_studio_status: {
      title: 'Local Studio Status / Stop',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_improve_schedule: {
      title: 'Self-Improvement Scheduler',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_improve_worktree_experiment: {
      title: 'Isolated Worktree Experiment',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_cohort_eval: {
      title: 'Longitudinal Cohort Evaluation',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_governance_audit: {
      title: 'Governance Audit',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_ingest_references: {
      title: 'Ingest Design References',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    dss_research_domain: {
      title: 'Research Domain (Local + Web)',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    dss_watch_status: {
      title: 'Live Change Watcher Status',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    dss_anti_slop_audit: {
      title: 'Anti-Slop 67-Check Audit',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_anti_slop_fix: {
      title: 'Anti-Slop Mechanical Fix Preview',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_design_md: {
      title: 'Generate or Validate DESIGN.md',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_solve_contrast: {
      title: 'Solve WCAG Contrast Pair',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_triage_ecosystem: {
      title: 'Triage License & Skill Risk',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    dss_npm_publish: {
      title: 'NPM Package Prepare / Plan / Publish',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  };

  const map = new Map<string, RegisteredMcpTool>();
  for (const tool of tools) {
    const annotations = TOOL_ANNOTATIONS[tool.definition.name];
    if (!annotations) {
      throw new Error(`Missing MCP tool annotations for "${tool.definition.name}".`);
    }
    tool.definition.annotations = annotations;
    map.set(tool.definition.name, tool);
  }
  return map;
}

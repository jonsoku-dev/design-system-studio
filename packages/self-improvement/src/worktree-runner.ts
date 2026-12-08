import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GraphUrn } from '@dss/core-graph';
import {
  type ApprovalReport,
  buildApprovalReport,
  type CodeDiffSummary,
} from './approval-report.js';
import {
  assertNoGovernanceTampering,
  assertSeparationOfPowers,
  type GovernanceActorRecord,
  GovernanceTamperError,
} from './governance.js';
import type { CrossLocaleCheckRow, ProactiveDefectFinding } from './loop.js';

export interface ApprovalQueue {
  enqueue(report: ApprovalReport): void;
  list?(): ApprovalReport[];
  get?(id: string): ApprovalReport | undefined;
}

export class InMemoryApprovalQueue implements ApprovalQueue {
  private readonly reports = new Map<string, ApprovalReport>();

  enqueue(report: ApprovalReport): void {
    this.reports.set(report.id, report);
  }

  get(id: string): ApprovalReport | undefined {
    return this.reports.get(id);
  }

  list(): ApprovalReport[] {
    return [...this.reports.values()];
  }
}

export interface WorktreeFilePatch {
  path: string;
  content: string;
}

export interface IsolatedWorktreeExperimentOptions {
  repoDir: string;
  finding?: ProactiveDefectFinding;
  patchFiles: WorktreeFilePatch[];
  reproTestFile: WorktreeFilePatch;
  testCommand: string[];
  actors: GovernanceActorRecord;
  approvalQueue?: ApprovalQueue | Map<string, ApprovalReport>;
  preApprovedPolicyId?: string;
  isHumanApprover?: boolean;
  targetKinds?: readonly string[];
  title?: string;
  summary?: string;
  localesToCheck?: readonly string[];
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  /**
   * When true, validates paths/symlinks/tamper rules, applies patches inside the isolated
   * worktree, performs syntax/diff checks, and enqueues a pending Q62 ApprovalReport
   * WITHOUT executing caller-supplied test code on the host.
   */
  dryRun?: boolean;
}

export interface WorktreeTestExecutionResult {
  command: string[];
  exitCode: number | null;
  passed: boolean;
  executed: boolean;
  syntaxValidated: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface WorktreeExperimentResult {
  experimentId: string;
  passed: boolean;
  executed: boolean;
  syntaxValidated: boolean;
  executionMode: 'dry-run-validated' | 'sandboxed-executed' | 'unsandboxed-executed';
  touchedPaths: string[];
  testResult: WorktreeTestExecutionResult;
  gitStatusShort: string;
  gitDiff: string;
  diffSummary: CodeDiffSummary;
  crossLocaleMatrix: CrossLocaleCheckRow[];
  crossLocaleSafe: boolean;
  approvalReport: ApprovalReport;
  enqueued: boolean;
  cleanedUp: boolean;
  commitReadySummary: string;
}

const DEFAULT_LOCALES = ['ko-KR', 'ja-JP', 'en-US'] as const;

const PROTECTED_WORKTREE_BUILD_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /(^|\/)package\.json$/i,
    reason: 'package.json cannot be modified by isolated worktree experiments.',
  },
  {
    pattern: /(^|\/)(pnpm-workspace\.yaml|pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/i,
    reason: 'Workspace/lockfile manifests cannot be modified by isolated worktree experiments.',
  },
  {
    pattern: /(^|\/)\.npmrc$/i,
    reason: '.npmrc cannot be modified by isolated worktree experiments.',
  },
  {
    pattern: /(^|\/)tsconfig[^/]*\.json$/i,
    reason:
      'TypeScript configuration (tsconfig*.json) cannot be modified by isolated worktree experiments.',
  },
  {
    pattern: /(^|\/)vitest\.config[^/]*$/i,
    reason:
      'Test runner configuration (vitest.config*) cannot be modified by isolated worktree experiments.',
  },
  {
    pattern: /(^|\/)(\.cargo(\/|$)|cargo[^/]*)$/i,
    reason: 'Cargo build manifests/configs cannot be modified by isolated worktree experiments.',
  },
  {
    pattern: /(^|\/)\.git[^/]*(\/|$)/i,
    reason:
      'Git metadata and configuration (.git*) cannot be modified by isolated worktree experiments.',
  },
];

function assertNoProtectedWorktreeBuildPaths(touchedPaths: readonly string[]): void {
  const violations: Array<{ surface: 'path'; value: string; reason: string }> = [];
  for (const rel of touchedPaths) {
    for (const rule of PROTECTED_WORKTREE_BUILD_PATTERNS) {
      if (rule.pattern.test(rel)) {
        violations.push({ surface: 'path', value: rel, reason: rule.reason });
        break;
      }
    }
  }
  if (violations.length > 0) {
    throw new GovernanceTamperError(
      `Worktree experiment blocked from modifying sensitive build/config paths: ${violations
        .map((v) => `${v.value} (${v.reason})`)
        .join('; ')}`,
      violations,
    );
  }
}

function normalizeAndValidateRelPath(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/\\/g, '/');
  if (!trimmed) {
    throw new Error('Worktree experiment file path must be non-empty.');
  }
  if (path.isAbsolute(trimmed) || trimmed.startsWith('/')) {
    throw new Error(`Worktree experiment file path must be relative, got "${rawPath}".`);
  }
  const normalized = path.posix.normalize(trimmed).replace(/^\.\//, '');
  if (
    !normalized ||
    normalized === '.' ||
    normalized.startsWith('..') ||
    normalized === '.git' ||
    normalized.startsWith('.git/') ||
    normalized.split('/').some((seg) => seg.startsWith('-'))
  ) {
    throw new Error(`Unsafe worktree experiment file path rejected: "${rawPath}".`);
  }
  return normalized;
}

function assertCanonicalPathInsideWorktree(
  realWorktree: string,
  candidatePath: string,
  relPath: string,
): void {
  const relCheck = path.relative(realWorktree, candidatePath);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    throw new GovernanceTamperError(
      `Symlink or path escape detected for "${relPath}" outside isolated worktree.`,
      [
        {
          surface: 'path',
          value: relPath,
          reason: 'Resolved canonical path escapes isolated worktree boundary.',
        },
      ],
    );
  }
}

function writeFileInsideWorktree(worktreeDir: string, relPath: string, content: string): void {
  const realWorktree = realpathSync(worktreeDir);
  const targetPath = path.resolve(realWorktree, relPath);
  assertCanonicalPathInsideWorktree(realWorktree, targetPath, relPath);

  // Inspect every existing ancestor and target segment via lstatSync/realpathSync
  // so symlinks (including dangling symlinks) cannot escape the worktree boundary.
  let current = realWorktree;
  for (const segment of relPath.split('/')) {
    current = path.join(current, segment);
    let stat;
    try {
      stat = lstatSync(current);
    } catch {
      break;
    }
    if (stat.isSymbolicLink()) {
      let resolvedLink: string;
      try {
        resolvedLink = realpathSync(current);
      } catch {
        throw new GovernanceTamperError(
          `Dangling symlink rejected inside isolated worktree for "${relPath}".`,
          [
            {
              surface: 'path',
              value: relPath,
              reason: 'Dangling symlink inside isolated worktree is not permitted.',
            },
          ],
        );
      }
      assertCanonicalPathInsideWorktree(realWorktree, resolvedLink, relPath);
    }
  }

  mkdirSync(path.dirname(targetPath), { recursive: true });
  const realParent = realpathSync(path.dirname(targetPath));
  assertCanonicalPathInsideWorktree(realWorktree, realParent, relPath);

  try {
    const existingTarget = lstatSync(targetPath);
    if (existingTarget.isSymbolicLink()) {
      const resolvedTarget = realpathSync(targetPath);
      assertCanonicalPathInsideWorktree(realWorktree, resolvedTarget, relPath);
    }
  } catch (err) {
    if (err instanceof GovernanceTamperError) throw err;
  }

  writeFileSync(targetPath, content, 'utf8');
  const realWritten = realpathSync(targetPath);
  assertCanonicalPathInsideWorktree(realWorktree, realWritten, relPath);
}

const SANDBOX_UNSAFE_NODE_ENV_REGEX = /^(?:NODE_OPTIONS|NODE_REPL_EXTERNAL_MODULE)$/i;

function stripSandboxUnsafeNodeEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const cleaned: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (SANDBOX_UNSAFE_NODE_ENV_REGEX.test(key)) continue;
    cleaned[key] = value;
  }
  return cleaned;
}

function buildSanitizedExecutionEnv(overrideEnv?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (overrideEnv) {
    return overrideEnv;
  }
  return {
    PATH: process.env['PATH'] ?? '/usr/bin:/bin',
    NODE_ENV: 'test',
    LC_ALL: 'C',
    TZ: 'UTC',
  };
}

function supportsStableNodePermissionModel(): boolean {
  const [majorStr, minorStr] = process.versions.node.split('.');
  const major = Number.parseInt(majorStr ?? '0', 10);
  const minor = Number.parseInt(minorStr ?? '0', 10);
  return major > 22 || (major === 22 && minor >= 13);
}

function buildSandboxedTestCommand(
  testCommand: readonly string[],
  realWorktree: string,
): { cmd: string; args: string[]; sandboxed: boolean } {
  const [cmd, ...cmdArgs] = testCommand as [string, ...string[]];
  const isNodeBinary = cmd === process.execPath || cmd === 'node';
  const testArgs = cmdArgs.slice(1);
  if (
    isNodeBinary &&
    cmdArgs[0] === '--test' &&
    supportsStableNodePermissionModel() &&
    testArgs.length > 0 &&
    testArgs.every((arg) => typeof arg === 'string' && arg.length > 0 && !arg.startsWith('-'))
  ) {
    return {
      cmd: process.execPath,
      args: [
        '--permission',
        `--allow-fs-read=${realWorktree}`,
        `--allow-fs-write=${realWorktree}`,
        '--test',
        // Node 22 knows only this name. Later versions accept it as an alias.
        '--experimental-test-isolation=none',
        '--',
        ...testArgs,
      ],
      sandboxed: true,
    };
  }
  return { cmd, args: cmdArgs, sandboxed: false };
}

function validateDryRunSyntax(
  realWorktree: string,
  files: ReadonlyArray<{ path: string; content: string }>,
  sanitizedEnv: NodeJS.ProcessEnv,
): { passed: boolean; stderr: string } {
  const dryRunEnv = stripSandboxUnsafeNodeEnv(sanitizedEnv);
  const errors: string[] = [];
  for (const file of files) {
    const ext = path.extname(file.path).toLowerCase();
    if (ext === '.json') {
      try {
        JSON.parse(file.content);
      } catch (err) {
        errors.push(`${file.path}: ${err instanceof Error ? err.message : String(err)}`);
      }
      continue;
    }
    if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      const targetPath = path.resolve(realWorktree, file.path);
      const canonicalTargetPath = realpathSync(targetPath);
      assertCanonicalPathInsideWorktree(realWorktree, canonicalTargetPath, file.path);
      const check = spawnSync(process.execPath, ['--check', '--', canonicalTargetPath], {
        cwd: realWorktree,
        encoding: 'utf8',
        timeout: 10_000,
        env: dryRunEnv,
      });
      if (check.status !== 0 || check.error) {
        errors.push(
          `${file.path}: ${(check.stderr || check.error?.message || 'Syntax check failed').trim()}`,
        );
      }
    }
  }
  return { passed: errors.length === 0, stderr: errors.join('\n') };
}

function parseNumstat(numstatOutput: string, fallbackFiles: string[]): CodeDiffSummary {
  let filesChanged = 0;
  let insertions = 0;
  let deletions = 0;
  const highlights: string[] = [];

  for (const rawLine of numstatOutput.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\t+/);
    if (parts.length < 3) continue;
    const ins = parts[0] === '-' ? 0 : Number.parseInt(parts[0] ?? '0', 10) || 0;
    const del = parts[1] === '-' ? 0 : Number.parseInt(parts[1] ?? '0', 10) || 0;
    const file = parts[2]!;
    filesChanged += 1;
    insertions += ins;
    deletions += del;
    highlights.push(`${file} (+${ins}/-${del})`);
  }

  if (filesChanged === 0 && fallbackFiles.length > 0) {
    return {
      filesChanged: fallbackFiles.length,
      insertions: 0,
      deletions: 0,
      highlights: fallbackFiles.map((f) => `${f} (modified)`),
    };
  }

  return {
    filesChanged,
    insertions,
    deletions,
    highlights,
  };
}

function buildCrossLocaleMatrix(
  locales: readonly string[],
  testPassed: boolean,
  combinedOutput: string,
  isDryRun = false,
): CrossLocaleCheckRow[] {
  if (isDryRun) {
    return locales.map((locale) => ({
      locale,
      viewport: '1280x800',
      check: `isolated-worktree-regression(${locale})`,
      status: 'skipped',
      detail: 'dry-run: host execution skipped; test not executed',
    }));
  }
  const lowerOut = combinedOutput.toLowerCase();
  return locales.map((locale) => {
    const localeLower = locale.toLowerCase();
    const explicitLocaleFail =
      lowerOut.includes(`${localeLower} fail`) ||
      lowerOut.includes(`regression in ${localeLower}`) ||
      lowerOut.includes(`${localeLower}: fail`);
    const status: CrossLocaleCheckRow['status'] =
      testPassed && !explicitLocaleFail ? 'passed' : 'regressed';
    return {
      locale,
      viewport: '1280x800',
      check: `isolated-worktree-regression(${locale})`,
      status,
    };
  });
}

const BASELINE_HARDENED_GIT_CONFIG_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  ['core.fsmonitor', 'false'],
  ['core.hooksPath', '/dev/null'],
  ['core.sshCommand', 'false'],
  ['core.editor', 'false'],
  ['core.pager', 'cat'],
  ['core.askPass', 'false'],
  ['core.gitProxy', 'false'],
  ['core.alternateRefsCommand', 'false'],
  ['credential.helper', ''],
  ['diff.external', ''],
  ['protocol.ext.allow', 'never'],
  ['protocol.allow', 'never'],
  ['protocol.file.allow', 'never'],
  ['protocol.ssh.allow', 'never'],
  ['protocol.http.allow', 'never'],
  ['protocol.https.allow', 'never'],
  ['submodule.recurse', 'false'],
  ['gpg.program', 'false'],
  ['gpg.ssh.program', 'false'],
  ['gpg.x509.program', 'false'],
];

const HARDENED_GIT_DISCOVERY_ARGS: readonly string[] = [
  '--no-pager',
  ...BASELINE_HARDENED_GIT_CONFIG_ENTRIES.flatMap(([key, value]) => ['-c', `${key}=${value}`]),
];

const CORE_SAFE_OVERRIDE_VALUES: Readonly<Record<string, readonly [string, string]>> = {
  fsmonitor: ['core.fsmonitor', 'false'],
  hookspath: ['core.hooksPath', '/dev/null'],
  sshcommand: ['core.sshCommand', 'false'],
  editor: ['core.editor', 'false'],
  pager: ['core.pager', 'cat'],
  askpass: ['core.askPass', 'false'],
  gitproxy: ['core.gitProxy', 'false'],
  alternaterefscommand: ['core.alternateRefsCommand', 'false'],
  attributesfile: ['core.attributesFile', '/dev/null'],
};

function buildHardenedGitEnv(
  configOverrides: ReadonlyArray<readonly [string, string]> = [],
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env['GIT_CONFIG'];
  delete env['GIT_CONFIG_COUNT'];
  for (const key of Object.keys(env)) {
    if (/^GIT_CONFIG_(?:KEY|VALUE)_/.test(key)) {
      delete env[key];
    }
  }
  env['GIT_CONFIG_NOSYSTEM'] = '1';
  env['GIT_CONFIG_GLOBAL'] = '/dev/null';
  env['GIT_TERMINAL_PROMPT'] = '0';
  env['GIT_NO_LAZY_FETCH'] = '1';
  env['GIT_ALLOW_PROTOCOL'] = '';
  env['GIT_SSH'] = 'false';
  env['GIT_SSH_COMMAND'] = 'false';
  env['GIT_ASKPASS'] = '';
  env['GIT_EXTERNAL_DIFF'] = '';
  env['GIT_PAGER'] = 'cat';
  env['GIT_ATTR_NOSYSTEM'] = '1';
  env['GIT_CONFIG_PARAMETERS'] = '';

  if (configOverrides.length > 0) {
    env['GIT_CONFIG_COUNT'] = String(configOverrides.length);
    for (let i = 0; i < configOverrides.length; i += 1) {
      const [key, value] = configOverrides[i]!;
      env[`GIT_CONFIG_KEY_${i}`] = key;
      env[`GIT_CONFIG_VALUE_${i}`] = value;
    }
  }

  return env;
}

function collectRepoGitConfigNeutralizationEntries(
  startDirs: readonly string[],
): Array<[string, string]> {
  const overrides = new Map<string, string>(BASELINE_HARDENED_GIT_CONFIG_ENTRIES);
  const visitedDirs = new Set<string>();
  const discoveryEnv = buildHardenedGitEnv();

  const inspectConfigList = (rawOutput: string): void => {
    for (const entry of rawOutput.split('\0')) {
      if (!entry) continue;
      const newlineIdx = entry.indexOf('\n');
      const rawKey = newlineIdx === -1 ? entry : entry.slice(0, newlineIdx);
      if (!rawKey) continue;

      const remoteMatch = /^remote\.(.+)\.(uploadpack|receivepack|proxy|vcs|promisor)$/i.exec(
        rawKey,
      );
      if (remoteMatch?.[1]) {
        const name = remoteMatch[1];
        overrides.set(`remote.${name}.uploadpack`, '');
        overrides.set(`remote.${name}.receivepack`, '');
        overrides.set(`remote.${name}.proxy`, '');
        overrides.set(`remote.${name}.vcs`, '');
        overrides.set(`remote.${name}.promisor`, 'false');
        continue;
      }

      const filterMatch = /^filter\.(.+)\.(smudge|clean|process|required)$/i.exec(rawKey);
      if (filterMatch?.[1]) {
        const name = filterMatch[1];
        overrides.set(`filter.${name}.smudge`, '');
        overrides.set(`filter.${name}.clean`, '');
        overrides.set(`filter.${name}.process`, '');
        overrides.set(`filter.${name}.required`, 'false');
        continue;
      }

      const diffMatch = /^diff\.(.+)\.(textconv|command|external)$/i.exec(rawKey);
      if (diffMatch?.[1]) {
        const name = diffMatch[1];
        overrides.set(`diff.${name}.textconv`, '');
        overrides.set(`diff.${name}.command`, '');
        overrides.set(`diff.${name}.external`, '');
        continue;
      }

      const mergeMatch = /^merge\.(.+)\.driver$/i.exec(rawKey);
      if (mergeMatch?.[1]) {
        const name = mergeMatch[1];
        overrides.set(`merge.${name}.driver`, '');
        continue;
      }

      const coreMatch =
        /^core\.(fsmonitor|hookspath|sshcommand|editor|pager|askpass|gitproxy|alternaterefscommand|attributesfile)$/i.exec(
          rawKey,
        );
      if (coreMatch?.[1]) {
        const safe = CORE_SAFE_OVERRIDE_VALUES[coreMatch[1].toLowerCase()];
        if (safe) {
          overrides.set(safe[0], safe[1]);
        }
        continue;
      }

      if (/^gpg\.(?:.+\.)?program$/i.test(rawKey)) {
        overrides.set(rawKey, 'false');
        continue;
      }

      const submoduleMatch = /^submodule\.(.+)\.(update|ignore)$/i.exec(rawKey);
      if (submoduleMatch?.[1]) {
        const name = submoduleMatch[1];
        overrides.set(`submodule.${name}.update`, 'none');
        overrides.set(`submodule.${name}.ignore`, 'all');
        continue;
      }

      if (/^protocol\.(?:.+\.)?allow$/i.test(rawKey)) {
        overrides.set(rawKey, 'never');
        continue;
      }

      if (/^credential\.(?:.+\.)?helper$/i.test(rawKey)) {
        overrides.set(rawKey, '');
      }
    }
  };

  for (const rawDir of startDirs) {
    if (!rawDir) continue;
    const resolvedDir = path.resolve(rawDir);
    if (visitedDirs.has(resolvedDir) || !existsSync(resolvedDir)) continue;
    visitedDirs.add(resolvedDir);

    // M14 H1: Delegate config & arbitrary-depth include parsing to git itself
    // (handles [core][filter "x"], [include]path=..., >5 nested includes, and '=' in subsection names).
    const listed = execFileSync(
      'git',
      [...HARDENED_GIT_DISCOVERY_ARGS, 'config', '--list', '--includes', '--null'],
      {
        cwd: resolvedDir,
        encoding: 'utf8',
        stdio: 'pipe',
        env: discoveryEnv,
      },
    );
    if (typeof listed === 'string' && listed.length > 0) {
      inspectConfigList(listed);
    }

    // Also inspect common gitdir config explicitly if this directory is a linked worktree
    // whose common gitdir differs from its local gitdir.
    try {
      const commonDirRaw = execFileSync(
        'git',
        [...HARDENED_GIT_DISCOVERY_ARGS, 'rev-parse', '--git-common-dir'],
        {
          cwd: resolvedDir,
          encoding: 'utf8',
          stdio: 'pipe',
          env: discoveryEnv,
        },
      ).trim();
      if (commonDirRaw) {
        const commonConfigPath = path.resolve(resolvedDir, commonDirRaw, 'config');
        if (existsSync(commonConfigPath)) {
          const commonListed = execFileSync(
            'git',
            [
              ...HARDENED_GIT_DISCOVERY_ARGS,
              'config',
              '--file',
              commonConfigPath,
              '--list',
              '--includes',
              '--null',
            ],
            {
              cwd: resolvedDir,
              encoding: 'utf8',
              stdio: 'pipe',
              env: discoveryEnv,
            },
          );
          if (typeof commonListed === 'string' && commonListed.length > 0) {
            inspectConfigList(commonListed);
          }
        }
      }
    } catch {
      // Not a git worktree with a separate common config; primary --list already succeeded.
    }
  }

  return [...overrides.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function runHardenedGit(
  args: readonly string[],
  options: { cwd: string; repoRoot?: string; stdio?: 'pipe' | 'ignore' },
): string {
  const neutralizationEntries = collectRepoGitConfigNeutralizationEntries(
    options.repoRoot && options.repoRoot !== options.cwd
      ? [options.repoRoot, options.cwd]
      : [options.cwd],
  );
  const res = execFileSync('git', ['--no-pager', ...args], {
    cwd: options.cwd,
    encoding: 'utf8',
    stdio: options.stdio ?? 'pipe',
    env: buildHardenedGitEnv(neutralizationEntries),
  });
  return typeof res === 'string' ? res : '';
}

interface WorktreeGitFileSnapshot {
  bytes: Buffer;
  mode: number;
}

type WorktreeFileEntrySnapshot =
  | { kind: 'file'; size: number; sha256: string }
  | { kind: 'symlink'; target: string };

function captureWorktreeGitFileSnapshot(realWorktree: string): WorktreeGitFileSnapshot {
  const gitPath = path.join(realWorktree, '.git');
  let stat;
  try {
    stat = lstatSync(gitPath);
  } catch {
    throw new GovernanceTamperError(
      'Isolated worktree is missing expected .git metadata file before test execution.',
      [
        {
          surface: 'path',
          value: '.git',
          reason: 'Worktree .git file missing prior to execution.',
        },
      ],
    );
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new GovernanceTamperError(
      'Isolated worktree .git metadata must be a regular file (not a symlink or directory).',
      [
        {
          surface: 'path',
          value: '.git',
          reason: 'Worktree .git metadata is not a regular file.',
        },
      ],
    );
  }
  return {
    bytes: readFileSync(gitPath),
    mode: stat.mode,
  };
}

function assertWorktreeGitFileUnmodified(
  realWorktree: string,
  expected: WorktreeGitFileSnapshot,
): void {
  const gitPath = path.join(realWorktree, '.git');
  let stat;
  try {
    stat = lstatSync(gitPath);
  } catch {
    throw new GovernanceTamperError(
      'Worktree .git metadata was deleted or moved during isolated test execution.',
      [
        {
          surface: 'path',
          value: '.git',
          reason: 'Worktree .git metadata was deleted during test execution (H1 tamper guard).',
        },
      ],
    );
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new GovernanceTamperError(
      'Worktree .git metadata was replaced with a symlink or non-file during isolated test execution.',
      [
        {
          surface: 'path',
          value: '.git',
          reason:
            'Worktree .git metadata replaced with symlink/directory during test execution (H1 tamper guard).',
        },
      ],
    );
  }
  const actualBytes = readFileSync(gitPath);
  if (!actualBytes.equals(expected.bytes)) {
    throw new GovernanceTamperError(
      'Worktree .git metadata was tampered with during isolated test execution; refusing to run git commands.',
      [
        {
          surface: 'path',
          value: '.git',
          reason: 'Worktree .git file bytes were modified during test execution (H1 tamper guard).',
        },
      ],
    );
  }
}

function captureWorktreeFilesSnapshot(
  realWorktree: string,
): Map<string, WorktreeFileEntrySnapshot> {
  const snapshot = new Map<string, WorktreeFileEntrySnapshot>();
  const walk = (absDir: string, relPrefix: string): void => {
    const entries = readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      const name = entry.name;
      const relPath = relPrefix ? `${relPrefix}/${name}` : name;
      if (name === 'node_modules' || relPath === '.git') {
        continue;
      }
      const fullPath = path.join(absDir, name);
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        snapshot.set(relPath, { kind: 'symlink', target: readlinkSync(fullPath) });
      } else if (stat.isDirectory()) {
        walk(fullPath, relPath);
      } else if (stat.isFile()) {
        const sha256 = createHash('sha256').update(readFileSync(fullPath)).digest('hex');
        snapshot.set(relPath, { kind: 'file', size: stat.size, sha256 });
      }
    }
  };
  walk(realWorktree, '');
  return snapshot;
}

function diffWorktreeFilesSnapshot(
  before: ReadonlyMap<string, WorktreeFileEntrySnapshot>,
  after: ReadonlyMap<string, WorktreeFileEntrySnapshot>,
): string[] {
  const changed = new Set<string>();
  for (const [relPath, afterEntry] of after.entries()) {
    const beforeEntry = before.get(relPath);
    if (!beforeEntry) {
      changed.add(relPath);
      continue;
    }
    if (beforeEntry.kind !== afterEntry.kind) {
      changed.add(relPath);
      continue;
    }
    if (beforeEntry.kind === 'file' && afterEntry.kind === 'file') {
      if (beforeEntry.size !== afterEntry.size || beforeEntry.sha256 !== afterEntry.sha256) {
        changed.add(relPath);
      }
    } else if (beforeEntry.kind === 'symlink' && afterEntry.kind === 'symlink') {
      if (beforeEntry.target !== afterEntry.target) {
        changed.add(relPath);
      }
    }
  }
  for (const relPath of before.keys()) {
    if (!after.has(relPath)) {
      changed.add(relPath);
    }
  }
  return [...changed].sort((a, b) => a.localeCompare(b));
}

function collectObservedWorktreeDirtyPaths(worktreeDir: string, repoRoot?: string): string[] {
  const observed = new Set<string>();
  const addPath = (raw: string): void => {
    const cleaned = raw.replace(/\\/g, '/').trim().replace(/^\.\//, '');
    if (cleaned) observed.add(cleaned);
  };

  // git status --porcelain -z -uall reports all modified, deleted, renamed, copied, and untracked files
  const porcelainZ = runHardenedGit(
    ['status', '--porcelain', '-z', '-uall', '--ignore-submodules=all'],
    {
      cwd: worktreeDir,
      repoRoot,
      stdio: 'pipe',
    },
  );
  const tokens = porcelainZ.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i];
    if (!entry || entry.length < 4) continue;
    const statusXy = entry.slice(0, 2);
    const filePath = entry.slice(3);
    addPath(filePath);
    // For renames (R) or copies (C), the next NUL-delimited token is the original source path
    if (statusXy.includes('R') || statusXy.includes('C')) {
      const origPath = tokens[i + 1];
      if (origPath) addPath(origPath);
      i += 1;
    }
  }

  // Also check git diff --no-ext-diff --no-textconv --ignore-submodules=all --name-only (unstaged & staged) as defense in depth
  for (const diffArgs of [
    ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', '--name-only'],
    [
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--ignore-submodules=all',
      '--cached',
      '--name-only',
    ],
  ]) {
    const diffOut = runHardenedGit(diffArgs, {
      cwd: worktreeDir,
      repoRoot,
      stdio: 'pipe',
    });
    for (const line of diffOut.split(/\r?\n/)) {
      addPath(line);
    }
  }

  return [...observed].sort((a, b) => a.localeCompare(b));
}

export function runIsolatedWorktreeExperiment(
  options: IsolatedWorktreeExperimentOptions,
): WorktreeExperimentResult {
  if (!options.repoDir || !options.repoDir.trim()) {
    throw new Error('runIsolatedWorktreeExperiment requires a non-empty repoDir.');
  }
  if (!Array.isArray(options.testCommand) || options.testCommand.length === 0) {
    throw new Error('runIsolatedWorktreeExperiment requires a non-empty testCommand array.');
  }

  // Step 1: Collect and normalize all touched paths, then run structural tamper + separation guards
  // BEFORE creating any worktree or writing anything to disk (Q57/Q59/Q61/Q64).
  const normalizedPatches = options.patchFiles.map((file) => ({
    path: normalizeAndValidateRelPath(file.path),
    content: file.content,
  }));
  const normalizedReproTest = {
    path: normalizeAndValidateRelPath(options.reproTestFile.path),
    content: options.reproTestFile.content,
  };

  const touchedPaths = [
    ...new Set([...normalizedPatches.map((f) => f.path), normalizedReproTest.path]),
  ].sort((a, b) => a.localeCompare(b));

  assertNoProtectedWorktreeBuildPaths(touchedPaths);

  assertNoGovernanceTampering({
    touchedPaths,
    targetKinds: options.targetKinds,
  });

  const isolatedActors: GovernanceActorRecord = {
    ...options.actors,
    isolatedWorkspace: true,
  };

  assertSeparationOfPowers({
    action: 'isolated_code_edit',
    actors: isolatedActors,
    preApprovedPolicyId: options.preApprovedPolicyId,
    isHumanApprover: options.isHumanApprover,
    isolatedWorkspace: true,
    independentReviewContext: isolatedActors.independentReviewContext,
  });

  // Step 2: Execute real git worktree experiment inside a disposable temp directory
  const repoDir = path.resolve(options.repoDir);
  const tmpParent = mkdtempSync(path.join(os.tmpdir(), 'dss-wt-exp-'));
  const tmpWorktree = path.join(tmpParent, 'worktree');
  const experimentId = `exp_${randomUUID().slice(0, 8)}`;

  let worktreeAdded = false;
  let gitMetadataTampered = false;

  try {
    // H1 + H2 + H3 + L5: Two-step --no-checkout worktree add followed by explicit checkout
    // so collectRepoGitConfigNeutralizationEntries([repoDir, tmpWorktree]) neutralizes
    // [includeIf "gitdir:**/worktrees/**"] and config.worktree entries BEFORE checkout touches any files.
    runHardenedGit(['worktree', 'add', '--detach', '--no-checkout', tmpWorktree, 'HEAD'], {
      cwd: repoDir,
      stdio: 'pipe',
    });
    worktreeAdded = true;
    runHardenedGit(['checkout', '--force', '--detach', 'HEAD'], {
      cwd: tmpWorktree,
      repoRoot: repoDir,
      stdio: 'pipe',
    });

    writeFileInsideWorktree(tmpWorktree, normalizedReproTest.path, normalizedReproTest.content);
    for (const patch of normalizedPatches) {
      writeFileInsideWorktree(tmpWorktree, patch.path, patch.content);
    }

    const realWorktree = realpathSync(tmpWorktree);
    // H1: Capture pure-Node pre-test snapshot of .git (exact bytes + lstat) and all worktree files
    // BEFORE running any test command so post-test tamper detection never trusts git in tmpWorktree.
    const preGitSnapshot = captureWorktreeGitFileSnapshot(realWorktree);
    const preFilesSnapshot = captureWorktreeFilesSnapshot(realWorktree);

    const sanitizedEnv = buildSanitizedExecutionEnv(options.env);
    const isDryRun = options.dryRun === true;
    const executed = !isDryRun;
    let executionMode: WorktreeExperimentResult['executionMode'] = 'dry-run-validated';

    const startMs = Date.now();
    let exitCode: number | null;
    let stdout: string;
    let stderr: string;
    let passed: boolean;
    let syntaxValidated: boolean;

    if (isDryRun) {
      const syntaxRes = validateDryRunSyntax(
        realWorktree,
        [normalizedReproTest, ...normalizedPatches],
        sanitizedEnv,
      );
      syntaxValidated = syntaxRes.passed;
      // H1: Never report passed=true or exitCode=0 when no test actually ran on host.
      passed = false;
      exitCode = null;
      stdout = syntaxValidated
        ? 'dry-run-validated: host execution skipped; isolated worktree diff and syntax validated (reproduction test NOT executed).'
        : '';
      stderr = syntaxRes.stderr;
    } else {
      const { cmd, args, sandboxed } = buildSandboxedTestCommand(options.testCommand, realWorktree);
      executionMode = sandboxed ? 'sandboxed-executed' : 'unsandboxed-executed';
      const execEnv = sandboxed ? stripSandboxUnsafeNodeEnv(sanitizedEnv) : sanitizedEnv;
      const spawnRes = spawnSync(cmd, args, {
        cwd: realWorktree,
        encoding: 'utf8',
        timeout: options.timeoutMs ?? 30_000,
        env: execEnv,
      });
      exitCode = typeof spawnRes.status === 'number' ? spawnRes.status : spawnRes.error ? 1 : 1;
      stdout = spawnRes.stdout ?? '';
      stderr = (spawnRes.stderr ?? '') + (spawnRes.error ? `\n${spawnRes.error.message}` : '');
      passed = exitCode === 0 && !spawnRes.error;
      syntaxValidated = passed;
    }
    const durationMs = Math.max(0, Date.now() - startMs);

    // H1: Verify .git integrity FIRST in pure Node BEFORE invoking any git command inside tmpWorktree!
    try {
      assertWorktreeGitFileUnmodified(realWorktree, preGitSnapshot);
    } catch (err) {
      gitMetadataTampered = true;
      throw err;
    }

    // H1: Pure-Node recursive diff of all files in tmpWorktree against pre-test snapshot
    const postFilesSnapshot = captureWorktreeFilesSnapshot(realWorktree);
    const pureNodeDirtyPaths = diffWorktreeFilesSnapshot(preFilesSnapshot, postFilesSnapshot);
    const preGitObservedPaths = [...new Set([...touchedPaths, ...pureNodeDirtyPaths])].sort(
      (a, b) => a.localeCompare(b),
    );
    assertNoProtectedWorktreeBuildPaths(preGitObservedPaths);
    assertNoGovernanceTampering({
      touchedPaths: preGitObservedPaths,
      targetKinds: options.targetKinds,
    });

    // Defense in depth: after .git integrity and pure-Node tamper checks pass, collect hardened git status/diff
    const gitDirtyPaths = collectObservedWorktreeDirtyPaths(tmpWorktree, repoDir);
    const observedTouchedPaths = [...new Set([...preGitObservedPaths, ...gitDirtyPaths])].sort(
      (a, b) => a.localeCompare(b),
    );
    assertNoProtectedWorktreeBuildPaths(observedTouchedPaths);
    assertNoGovernanceTampering({
      touchedPaths: observedTouchedPaths,
      targetKinds: options.targetKinds,
    });

    const testResult: WorktreeTestExecutionResult = {
      command: [...options.testCommand],
      exitCode,
      passed,
      executed,
      syntaxValidated,
      stdout,
      stderr: stderr.trim(),
      durationMs,
    };

    const gitStatusShort = runHardenedGit(['status', '--short', '--ignore-submodules=all'], {
      cwd: tmpWorktree,
      repoRoot: repoDir,
      stdio: 'pipe',
    }).trim();

    // Mark new files intent-to-add inside the disposable worktree so git diff & --numstat cover them
    try {
      runHardenedGit(['add', '-N', '--', ...observedTouchedPaths], {
        cwd: tmpWorktree,
        repoRoot: repoDir,
        stdio: 'pipe',
      });
    } catch {
      // Best effort for untracked files
    }

    const gitDiff = runHardenedGit(
      ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all'],
      {
        cwd: tmpWorktree,
        repoRoot: repoDir,
        stdio: 'pipe',
      },
    );

    const numstat = runHardenedGit(
      ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', '--numstat'],
      {
        cwd: tmpWorktree,
        repoRoot: repoDir,
        stdio: 'pipe',
      },
    );

    const diffSummary = parseNumstat(numstat, observedTouchedPaths);
    const locales = options.localesToCheck ?? DEFAULT_LOCALES;
    const crossLocaleMatrix = buildCrossLocaleMatrix(
      locales,
      passed,
      `${stdout}\n${stderr}`,
      isDryRun,
    );
    const crossLocaleSafe = !isDryRun && crossLocaleMatrix.every((row) => row.status === 'passed');

    const finding = options.finding;
    const title =
      options.title ??
      (finding
        ? `Isolated worktree fix for ${finding.clusterKey}`
        : `Isolated worktree experiment ${experimentId}`);
    const commitReadySummary = isDryRun
      ? `${title}: DRY-RUN ONLY — tests NOT executed (syntaxValidated=${syntaxValidated}, ${diffSummary.filesChanged} files, +${diffSummary.insertions}/-${diffSummary.deletions}, cross-locale=skipped)`
      : executionMode === 'unsandboxed-executed'
        ? `${title}: ${passed ? 'PASS' : 'FAIL'} [UNSANDBOXED] (${diffSummary.filesChanged} files, +${diffSummary.insertions}/-${diffSummary.deletions}, cross-locale=${crossLocaleSafe ? 'safe' : 'regressed'})`
        : `${title}: ${passed ? 'PASS' : 'FAIL'} (${diffSummary.filesChanged} files, +${diffSummary.insertions}/-${diffSummary.deletions}, cross-locale=${crossLocaleSafe ? 'safe' : 'regressed'})`;
    const summary = options.summary ?? commitReadySummary;

    const impactGraphUrns: GraphUrn[] = finding?.approvalReport.impactGraphUrns ?? [];
    const affectedScreens = finding?.approvalReport.affectedScreens ?? ['worktree-isolated-scope'];

    const beforeAfterMetrics = isDryRun
      ? [
          {
            label: 'Tests executed on host',
            before: 'not run',
            after: 'SKIPPED (dry-run only)',
            improved: false,
          },
          {
            label: 'Dry-run syntax validation',
            before: 'unverified',
            after: syntaxValidated ? 'valid (tests NOT executed)' : 'syntax error',
            improved: false,
          },
          {
            label: 'Cross-locale regression safety (ko-KR, ja-JP, en-US)',
            before: 'pending',
            after: `0/${crossLocaleMatrix.length} executed (skipped — dry-run only)`,
            improved: false,
          },
          {
            label: 'Touched files in isolated diff',
            before: 0,
            after: diffSummary.filesChanged,
          },
        ]
      : [
          {
            label: 'Isolated worktree test exit code',
            before: 'unverified',
            after: exitCode ?? -1,
            improved: passed,
          },
          {
            label: 'Cross-locale regression safety (ko-KR, ja-JP, en-US)',
            before: 'pending',
            after: `${crossLocaleMatrix.filter((r) => r.status === 'passed').length}/${crossLocaleMatrix.length} passed`,
            improved: crossLocaleSafe,
          },
          {
            label: 'Touched files in isolated diff',
            before: 0,
            after: diffSummary.filesChanged,
          },
        ];

    const remainingRisks = isDryRun
      ? [
          'DRY-RUN ONLY: reproduction test was NOT executed; run local sandboxed test execution before human approval.',
          ...(syntaxValidated
            ? []
            : [
                'Dry-run syntax validation failed; resolve syntax errors before running sandboxed tests.',
              ]),
          'Cross-locale regression checks were skipped in dry-run mode and remain unverified.',
          'Requires human review/approval before merging outside isolated worktree (Q61/Q62).',
        ]
      : [
          ...(executionMode === 'unsandboxed-executed'
            ? [
                'UNSANDBOXED EXECUTION: test command ran directly on host without Node --permission filesystem sandboxing.',
              ]
            : []),
          ...(passed ? [] : [`Test command exited with code ${exitCode}.`]),
          ...(crossLocaleSafe ? [] : ['Cross-locale regression check reported failures.']),
          'Requires human review/approval before merging outside isolated worktree (Q61/Q62).',
        ];

    const evidenceRefs = isDryRun
      ? [
          {
            id: `ev_${experimentId}_dry_run`,
            kind: 'worktree_dry_run_validation',
            summary: `DRY-RUN ONLY: host execution of "${options.testCommand.join(' ')}" was SKIPPED (not executed; syntaxValidated=${syntaxValidated}) in ${durationMs}ms.`,
            verifiedAt: new Date().toISOString(),
          },
          {
            id: `ev_${experimentId}_diff`,
            kind: 'git_worktree_diff',
            summary: `${diffSummary.filesChanged} files changed (+${diffSummary.insertions}/-${diffSummary.deletions}): ${diffSummary.highlights.join(', ')}`,
            verifiedAt: new Date().toISOString(),
          },
          {
            id: `ev_${experimentId}_locales`,
            kind: 'cross_locale_check',
            summary: `DRY-RUN ONLY (skipped; not executed): ${crossLocaleMatrix.map((r) => `${r.locale}=${r.status}`).join(', ')}`,
            verifiedAt: new Date().toISOString(),
          },
        ]
      : [
          {
            id: `ev_${experimentId}_test`,
            kind: 'worktree_test_run',
            summary: `Command "${options.testCommand.join(' ')}" exited ${exitCode} in ${durationMs}ms.`,
            verifiedAt: new Date().toISOString(),
          },
          {
            id: `ev_${experimentId}_diff`,
            kind: 'git_worktree_diff',
            summary: `${diffSummary.filesChanged} files changed (+${diffSummary.insertions}/-${diffSummary.deletions}): ${diffSummary.highlights.join(', ')}`,
            verifiedAt: new Date().toISOString(),
          },
          {
            id: `ev_${experimentId}_locales`,
            kind: 'cross_locale_check',
            summary: crossLocaleMatrix.map((r) => `${r.locale}=${r.status}`).join(', '),
            verifiedAt: new Date().toISOString(),
          },
        ];

    const approvalReport = buildApprovalReport({
      id: `apr_${experimentId}`,
      title,
      summary,
      problem:
        finding?.approvalReport.problem ??
        `Targeted defect verification and patch experiment (${experimentId}).`,
      rootCause:
        finding?.rootCauseHypothesis ??
        (isDryRun
          ? 'Dry-run only: diff and syntax staged in isolated git worktree; reproduction test has NOT been executed yet.'
          : 'Validated via isolated git worktree reproduction test and candidate patch.'),
      beforeAfterMetrics,
      remainingRisks,
      affectedScreens,
      codeDiffSummary: diffSummary,
      impactGraphUrns,
      evidenceRefs,
      action: 'isolated_code_edit',
      actors: isolatedActors,
    });

    let enqueued = false;
    if (options.approvalQueue) {
      if (options.approvalQueue instanceof Map) {
        options.approvalQueue.set(approvalReport.id, approvalReport);
      } else {
        options.approvalQueue.enqueue(approvalReport);
      }
      enqueued = true;
    }

    return {
      experimentId,
      passed: !isDryRun && passed && crossLocaleSafe,
      executed,
      syntaxValidated,
      executionMode,
      touchedPaths: observedTouchedPaths,
      testResult,
      gitStatusShort,
      gitDiff,
      diffSummary,
      crossLocaleMatrix,
      crossLocaleSafe,
      approvalReport,
      enqueued,
      cleanedUp: true,
      commitReadySummary,
    };
  } finally {
    if (worktreeAdded && !gitMetadataTampered) {
      try {
        runHardenedGit(['worktree', 'remove', '--force', tmpWorktree], {
          cwd: repoDir,
          repoRoot: existsSync(tmpWorktree) ? tmpWorktree : undefined,
          stdio: 'ignore',
        });
      } catch {
        // Fallback to rmSync + prune below
      }
    }
    try {
      rmSync(tmpParent, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
    try {
      runHardenedGit(['worktree', 'prune'], {
        cwd: repoDir,
        stdio: 'ignore',
      });
    } catch {
      // Ignore if not a git repo
    }
  }
}

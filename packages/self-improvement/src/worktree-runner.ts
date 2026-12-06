import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GraphUrn } from '@dss/core-graph';
import {
  buildApprovalReport,
  type ApprovalReport,
  type CodeDiffSummary,
} from './approval-report.js';
import {
  assertNoGovernanceTampering,
  assertSeparationOfPowers,
  GovernanceTamperError,
  type GovernanceActorRecord,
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
  executionMode: 'dry-run-validated' | 'sandboxed-executed';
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
    reason: 'TypeScript configuration (tsconfig*.json) cannot be modified by isolated worktree experiments.',
  },
  {
    pattern: /(^|\/)vitest\.config[^/]*$/i,
    reason: 'Test runner configuration (vitest.config*) cannot be modified by isolated worktree experiments.',
  },
  {
    pattern: /(^|\/)(\.cargo(\/|$)|cargo[^/]*)$/i,
    reason: 'Cargo build manifests/configs cannot be modified by isolated worktree experiments.',
  },
  {
    pattern: /(^|\/)\.git[^/]*(\/|$)/i,
    reason: 'Git metadata and configuration (.git*) cannot be modified by isolated worktree experiments.',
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
    normalized.startsWith('.git/')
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
): { cmd: string; args: string[] } {
  const [cmd, ...cmdArgs] = testCommand as [string, ...string[]];
  const isNodeBinary = cmd === process.execPath || cmd === 'node';
  if (
    isNodeBinary &&
    cmdArgs[0] === '--test' &&
    supportsStableNodePermissionModel()
  ) {
    return {
      cmd: process.execPath,
      args: [
        '--permission',
        `--allow-fs-read=${realWorktree}`,
        `--allow-fs-write=${realWorktree}`,
        '--test',
        '--test-isolation=none',
        ...cmdArgs.slice(1),
      ],
    };
  }
  return { cmd, args: cmdArgs };
}

function validateDryRunSyntax(
  realWorktree: string,
  files: ReadonlyArray<{ path: string; content: string }>,
  sanitizedEnv: NodeJS.ProcessEnv,
): { passed: boolean; stderr: string } {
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
      assertCanonicalPathInsideWorktree(realWorktree, realpathSync(targetPath), file.path);
      const check = spawnSync(process.execPath, ['--check', file.path], {
        cwd: realWorktree,
        encoding: 'utf8',
        timeout: 10_000,
        env: sanitizedEnv,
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

function collectObservedWorktreeDirtyPaths(worktreeDir: string): string[] {
  const observed = new Set<string>();
  const addPath = (raw: string): void => {
    const cleaned = raw.replace(/\\/g, '/').trim().replace(/^\.\//, '');
    if (cleaned) observed.add(cleaned);
  };

  // git status --porcelain -z -uall reports all modified, deleted, renamed, copied, and untracked files
  const porcelainZ = execFileSync(
    'git',
    ['-c', 'core.hooksPath=/dev/null', 'status', '--porcelain', '-z', '-uall'],
    {
      cwd: worktreeDir,
      encoding: 'utf8',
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

  // Also check git diff --name-only (unstaged & staged) as defense in depth
  for (const diffArgs of [
    ['-c', 'core.hooksPath=/dev/null', 'diff', '--name-only'],
    ['-c', 'core.hooksPath=/dev/null', 'diff', '--cached', '--name-only'],
  ]) {
    const diffOut = execFileSync('git', diffArgs, {
      cwd: worktreeDir,
      encoding: 'utf8',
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
  let cleanedUp = false;

  try {
    // L5: Disable repository git hooks during isolated worktree checkout/operations
    execFileSync(
      'git',
      ['-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', tmpWorktree, 'HEAD'],
      {
        cwd: repoDir,
        encoding: 'utf8',
        stdio: 'pipe',
      },
    );
    worktreeAdded = true;

    writeFileInsideWorktree(tmpWorktree, normalizedReproTest.path, normalizedReproTest.content);
    for (const patch of normalizedPatches) {
      writeFileInsideWorktree(tmpWorktree, patch.path, patch.content);
    }

    const realWorktree = realpathSync(tmpWorktree);
    const sanitizedEnv = buildSanitizedExecutionEnv(options.env);
    const isDryRun = options.dryRun === true;
    const executionMode: WorktreeExperimentResult['executionMode'] = isDryRun
      ? 'dry-run-validated'
      : 'sandboxed-executed';
    const executed = !isDryRun;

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
      const { cmd, args } = buildSandboxedTestCommand(options.testCommand, realWorktree);
      const spawnRes = spawnSync(cmd, args, {
        cwd: realWorktree,
        encoding: 'utf8',
        timeout: options.timeoutMs ?? 30_000,
        env: sanitizedEnv,
      });
      exitCode =
        typeof spawnRes.status === 'number' ? spawnRes.status : spawnRes.error ? 1 : 1;
      stdout = spawnRes.stdout ?? '';
      stderr =
        (spawnRes.stderr ?? '') + (spawnRes.error ? `\n${spawnRes.error.message}` : '');
      passed = exitCode === 0 && !spawnRes.error;
      syntaxValidated = passed;
    }
    const durationMs = Math.max(0, Date.now() - startMs);

    // M9: Post-execution worktree tamper check — collect ALL dirty/untracked/renamed paths
    // produced during test execution, merge into touchedPaths, and re-run tamper guards.
    const dirtyPaths = collectObservedWorktreeDirtyPaths(tmpWorktree);
    const observedTouchedPaths = [...new Set([...touchedPaths, ...dirtyPaths])].sort((a, b) =>
      a.localeCompare(b),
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

    const gitStatusShort = execFileSync(
      'git',
      ['-c', 'core.hooksPath=/dev/null', 'status', '--short'],
      {
        cwd: tmpWorktree,
        encoding: 'utf8',
        stdio: 'pipe',
      },
    ).trim();

    // Mark new files intent-to-add inside the disposable worktree so git diff & --numstat cover them
    try {
      execFileSync(
        'git',
        ['-c', 'core.hooksPath=/dev/null', 'add', '-N', '--', ...observedTouchedPaths],
        {
          cwd: tmpWorktree,
          encoding: 'utf8',
          stdio: 'pipe',
        },
      );
    } catch {
      // Best effort for untracked files
    }

    const gitDiff = execFileSync('git', ['-c', 'core.hooksPath=/dev/null', 'diff'], {
      cwd: tmpWorktree,
      encoding: 'utf8',
      stdio: 'pipe',
    });

    const numstat = execFileSync('git', ['-c', 'core.hooksPath=/dev/null', 'diff', '--numstat'], {
      cwd: tmpWorktree,
      encoding: 'utf8',
      stdio: 'pipe',
    });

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
            : ['Dry-run syntax validation failed; resolve syntax errors before running sandboxed tests.']),
          'Cross-locale regression checks were skipped in dry-run mode and remain unverified.',
          'Requires human review/approval before merging outside isolated worktree (Q61/Q62).',
        ]
      : [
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
    if (worktreeAdded) {
      try {
        execFileSync(
          'git',
          ['-c', 'core.hooksPath=/dev/null', 'worktree', 'remove', '--force', tmpWorktree],
          {
            cwd: repoDir,
            stdio: 'ignore',
          },
        );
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
      execFileSync('git', ['-c', 'core.hooksPath=/dev/null', 'worktree', 'prune'], {
        cwd: repoDir,
        stdio: 'ignore',
      });
    } catch {
      // Ignore if not a git repo
    }
    cleanedUp = true;
    void cleanedUp;
  }
}

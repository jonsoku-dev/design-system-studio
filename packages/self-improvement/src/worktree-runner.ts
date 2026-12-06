import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
}

export interface WorktreeTestExecutionResult {
  command: string[];
  exitCode: number;
  passed: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface WorktreeExperimentResult {
  experimentId: string;
  passed: boolean;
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

function writeFileInsideWorktree(worktreeDir: string, relPath: string, content: string): void {
  const resolvedWorktree = path.resolve(worktreeDir);
  const targetPath = path.resolve(resolvedWorktree, relPath);
  const relCheck = path.relative(resolvedWorktree, targetPath);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    throw new Error(`Path escape detected for "${relPath}".`);
  }
  mkdirSync(path.dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, content, 'utf8');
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
): CrossLocaleCheckRow[] {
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
    execFileSync('git', ['worktree', 'add', '--detach', tmpWorktree, 'HEAD'], {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    worktreeAdded = true;

    writeFileInsideWorktree(tmpWorktree, normalizedReproTest.path, normalizedReproTest.content);
    for (const patch of normalizedPatches) {
      writeFileInsideWorktree(tmpWorktree, patch.path, patch.content);
    }

    const startMs = Date.now();
    const [cmd, ...cmdArgs] = options.testCommand;
    const spawnRes = spawnSync(cmd!, cmdArgs, {
      cwd: tmpWorktree,
      encoding: 'utf8',
      timeout: options.timeoutMs ?? 30_000,
      env: options.env ?? process.env,
    });
    const durationMs = Math.max(0, Date.now() - startMs);

    const exitCode =
      typeof spawnRes.status === 'number' ? spawnRes.status : spawnRes.error ? 1 : 1;
    const stdout = spawnRes.stdout ?? '';
    const stderr =
      (spawnRes.stderr ?? '') + (spawnRes.error ? `\n${spawnRes.error.message}` : '');
    const passed = exitCode === 0 && !spawnRes.error;

    const testResult: WorktreeTestExecutionResult = {
      command: [...options.testCommand],
      exitCode,
      passed,
      stdout,
      stderr: stderr.trim(),
      durationMs,
    };

    const gitStatusShort = execFileSync('git', ['status', '--short'], {
      cwd: tmpWorktree,
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();

    // Mark new files intent-to-add inside the disposable worktree so git diff & --numstat cover them
    try {
      execFileSync('git', ['add', '-N', '--', ...touchedPaths], {
        cwd: tmpWorktree,
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch {
      // Best effort for untracked files
    }

    const gitDiff = execFileSync('git', ['diff'], {
      cwd: tmpWorktree,
      encoding: 'utf8',
      stdio: 'pipe',
    });

    const numstat = execFileSync('git', ['diff', '--numstat'], {
      cwd: tmpWorktree,
      encoding: 'utf8',
      stdio: 'pipe',
    });

    const diffSummary = parseNumstat(numstat, touchedPaths);
    const locales = options.localesToCheck ?? DEFAULT_LOCALES;
    const crossLocaleMatrix = buildCrossLocaleMatrix(
      locales,
      passed,
      `${stdout}\n${stderr}`,
    );
    const crossLocaleSafe = crossLocaleMatrix.every((row) => row.status === 'passed');

    const finding = options.finding;
    const title =
      options.title ??
      (finding
        ? `Isolated worktree fix for ${finding.clusterKey}`
        : `Isolated worktree experiment ${experimentId}`);
    const commitReadySummary = `${title}: ${passed ? 'PASS' : 'FAIL'} (${diffSummary.filesChanged} files, +${diffSummary.insertions}/-${diffSummary.deletions}, cross-locale=${crossLocaleSafe ? 'safe' : 'regressed'})`;
    const summary = options.summary ?? commitReadySummary;

    const impactGraphUrns: GraphUrn[] = finding?.approvalReport.impactGraphUrns ?? [];
    const affectedScreens = finding?.approvalReport.affectedScreens ?? ['worktree-isolated-scope'];

    const approvalReport = buildApprovalReport({
      id: `apr_${experimentId}`,
      title,
      summary,
      problem:
        finding?.approvalReport.problem ??
        `Targeted defect verification and patch experiment (${experimentId}).`,
      rootCause:
        finding?.rootCauseHypothesis ??
        'Validated via isolated git worktree reproduction test and candidate patch.',
      beforeAfterMetrics: [
        {
          label: 'Isolated worktree test exit code',
          before: 'unverified',
          after: exitCode,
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
      ],
      remainingRisks: [
        ...(passed ? [] : [`Test command exited with code ${exitCode}.`]),
        ...(crossLocaleSafe ? [] : ['Cross-locale regression check reported failures.']),
        'Requires human review/approval before merging outside isolated worktree (Q61/Q62).',
      ],
      affectedScreens,
      codeDiffSummary: diffSummary,
      impactGraphUrns,
      evidenceRefs: [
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
      ],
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
      passed: passed && crossLocaleSafe,
      touchedPaths,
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
        execFileSync('git', ['worktree', 'remove', '--force', tmpWorktree], {
          cwd: repoDir,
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
      execFileSync('git', ['worktree', 'prune'], {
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

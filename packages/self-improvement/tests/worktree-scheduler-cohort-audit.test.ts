import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ApprovalReport } from '../src/approval-report.js';
import {
  auditOrcaRunGovernance,
  CohortMetricsTracker,
  DEFAULT_COORDINATOR_NAME,
  DEFAULT_REVIEW_MODEL,
  DEFAULT_WORKER_MODEL,
  type GovernanceActorRecord,
  GovernanceTamperError,
  isForbiddenReviewSnapshotPath,
  renderGovernanceAuditMarkdown,
  runIsolatedWorktreeExperiment,
  runMultiVersionCohortEvaluation,
  SCHEDULER_TRIGGERS,
  SeparationOfPowersError,
  sanitizeWorkspacePath,
  TelemetryStore,
  TriggerScheduler,
} from '../src/index.js';

function createTempGitRepo(): string {
  const repoDir = mkdtempSync(path.join(os.tmpdir(), 'dss-selfimp-wt-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], {
    cwd: repoDir,
    stdio: 'ignore',
  });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir, stdio: 'ignore' });
  mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  writeFileSync(
    path.join(repoDir, 'src', 'contrast.mjs'),
    'export function minButtonHeight(locale) { return locale === "ko-KR" ? 36 : 44; }\n',
    'utf8',
  );
  execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'initial commit'], { cwd: repoDir, stdio: 'ignore' });
  return repoDir;
}

const VALID_ACTORS: GovernanceActorRecord = {
  proposerId: 'proposer-neon',
  implementerId: 'implementer-neon',
  evaluatorId: 'evaluator-opus',
  isolatedWorkspace: true,
  independentReviewContext: true,
  evaluatorSessionIsolated: true,
  receivedPriorWorkerReasoning: false,
};

describe('M7c Self-Improvement: Worktree Runner, Scheduler, Cohort Runner & Governance Audit', () => {
  const tempDirs: string[] = [];
  const schedulers: TriggerScheduler[] = [];

  afterEach(() => {
    while (schedulers.length > 0) {
      schedulers.pop()!.stop();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  describe('Q59 runIsolatedWorktreeExperiment', () => {
    it('rejects governance tampering and self-evaluation violations before creating any worktree', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);

      expect(() =>
        runIsolatedWorktreeExperiment({
          repoDir,
          patchFiles: [
            { path: 'packages/self-improvement/src/governance.ts', content: '// tampered' },
          ],
          reproTestFile: { path: 'tests/repro.test.mjs', content: '// test' },
          testCommand: [process.execPath, '--test', 'tests/repro.test.mjs'],
          actors: VALID_ACTORS,
        }),
      ).toThrow(GovernanceTamperError);

      expect(() =>
        runIsolatedWorktreeExperiment({
          repoDir,
          patchFiles: [{ path: 'src/contrast.mjs', content: 'export const ok = true;\n' }],
          reproTestFile: { path: 'tests/repro.test.mjs', content: '// test' },
          testCommand: [process.execPath, '--test', 'tests/repro.test.mjs'],
          actors: VALID_ACTORS,
          targetKinds: ['golden-test-suite'],
        }),
      ).toThrow(GovernanceTamperError);

      expect(() =>
        runIsolatedWorktreeExperiment({
          repoDir,
          patchFiles: [{ path: 'src/contrast.mjs', content: 'export const ok = true;\n' }],
          reproTestFile: { path: 'tests/repro.test.mjs', content: '// test' },
          testCommand: [process.execPath, '--test', 'tests/repro.test.mjs'],
          actors: {
            ...VALID_ACTORS,
            evaluatorId: VALID_ACTORS.implementerId,
          },
        }),
      ).toThrow(SeparationOfPowersError);

      const worktreeLines = execFileSync('git', ['worktree', 'list'], {
        cwd: repoDir,
        encoding: 'utf8',
      })
        .trim()
        .split('\n');
      expect(worktreeLines).toHaveLength(1);
    });

    it('runs a real isolated git worktree experiment, verifies tests + diff + cross-locale safety, enqueues Q62 report, and cleans up', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);
      const queue = new Map<string, ApprovalReport>();

      const result = runIsolatedWorktreeExperiment({
        repoDir,
        patchFiles: [
          {
            path: 'src/contrast.mjs',
            content: 'export function minButtonHeight(_locale) { return 48; }\n',
          },
        ],
        reproTestFile: {
          path: 'tests/contrast.repro.test.mjs',
          content: [
            "import test from 'node:test';",
            "import assert from 'node:assert/strict';",
            "import { minButtonHeight } from '../src/contrast.mjs';",
            "test('minButtonHeight meets >= 44px across ko-KR, ja-JP, en-US', () => {",
            "  for (const loc of ['ko-KR', 'ja-JP', 'en-US']) {",
            '    assert.ok(minButtonHeight(loc) >= 44, `${loc} height too small`);',
            '  }',
            '});',
          ].join('\n'),
        },
        testCommand: [process.execPath, '--test', 'tests/contrast.repro.test.mjs'],
        actors: VALID_ACTORS,
        approvalQueue: queue,
        title: 'Ensure 48px touch target across CJK and EN locales',
      });

      expect(result.passed).toBe(true);
      expect(result.executed).toBe(true);
      expect(result.executionMode).toBe('sandboxed-executed');
      expect(result.testResult.exitCode).toBe(0);
      expect(result.cleanedUp).toBe(true);
      expect(result.enqueued).toBe(true);
      expect(result.crossLocaleSafe).toBe(true);
      expect(result.crossLocaleMatrix.map((r) => r.locale)).toEqual(['ko-KR', 'ja-JP', 'en-US']);
      expect(result.crossLocaleMatrix.every((r) => r.status === 'passed')).toBe(true);
      expect(result.diffSummary.filesChanged).toBe(2);
      expect(result.gitDiff).toContain('return 48;');
      expect(result.gitStatusShort).toContain('src/contrast.mjs');
      expect(queue.size).toBe(1);
      expect(queue.get(result.approvalReport.id)?.status).toBe('pending');

      // Base repoDir must remain 100% clean with zero leftover worktrees
      const statusAfter = execFileSync('git', ['status', '--short'], {
        cwd: repoDir,
        encoding: 'utf8',
      }).trim();
      expect(statusAfter).toBe('');
      const worktreeLines = execFileSync('git', ['worktree', 'list'], {
        cwd: repoDir,
        encoding: 'utf8',
      })
        .trim()
        .split('\n');
      expect(worktreeLines).toHaveLength(1);
    });

    it('supports dryRun: true without executing caller JS, blocks sensitive build/config files, and blocks symlink escapes (HIGH #1 & LOW #13)', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);
      const outsideDir = mkdtempSync(path.join(os.tmpdir(), 'dss-wt-outside-'));
      tempDirs.push(outsideDir);
      const markerPath = path.join(outsideDir, 'dryrun-should-not-exist.txt');

      // 1. dryRun: true validates diff & syntax cleanly WITHOUT executing malicious JS on host
      const dryRes = runIsolatedWorktreeExperiment({
        repoDir,
        dryRun: true,
        patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 48;\n' }],
        reproTestFile: {
          path: 'tests/malicious.test.mjs',
          content: `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(markerPath)}, 'pwned');\n`,
        },
        testCommand: [process.execPath, '--test', 'tests/malicious.test.mjs'],
        actors: VALID_ACTORS,
      });
      expect(dryRes.passed).toBe(false);
      expect(dryRes.executed).toBe(false);
      expect(dryRes.syntaxValidated).toBe(true);
      expect(dryRes.executionMode).toBe('dry-run-validated');
      expect(dryRes.testResult.exitCode).toBeNull();
      expect(dryRes.testResult.passed).toBe(false);
      expect(dryRes.testResult.executed).toBe(false);
      expect(dryRes.crossLocaleSafe).toBe(false);
      expect(dryRes.crossLocaleMatrix.every((r) => r.status === 'skipped')).toBe(true);
      expect(
        dryRes.crossLocaleMatrix.every(
          (r) => r.detail === 'dry-run: host execution skipped; test not executed',
        ),
      ).toBe(true);
      expect(dryRes.commitReadySummary).toContain('DRY-RUN ONLY');
      expect(dryRes.commitReadySummary).not.toContain('PASS');
      expect(dryRes.commitReadySummary).not.toContain('cross-locale=safe');
      expect(
        dryRes.approvalReport.remainingRisks.some((r) =>
          r.includes('DRY-RUN ONLY: reproduction test was NOT executed'),
        ),
      ).toBe(true);
      expect(
        dryRes.approvalReport.beforeAfterMetrics.some(
          (m) => m.label === 'Tests executed on host' && m.after === 'SKIPPED (dry-run only)',
        ),
      ).toBe(true);
      expect(dryRes.approvalReport.evidenceRefs.every((e) => !e.summary.includes('exited 0'))).toBe(
        true,
      );
      expect(dryRes.cleanedUp).toBe(true);
      expect(existsSync(markerPath)).toBe(false);

      // 2. Sensitive build/config files are blocked with GovernanceTamperError
      for (const forbidden of [
        'package.json',
        'packages/app/package.json',
        'pnpm-workspace.yaml',
        '.npmrc',
        'tsconfig.json',
        'vitest.config.ts',
        'native/dss-fast/Cargo.toml',
        '.gitignore',
      ]) {
        expect(() =>
          runIsolatedWorktreeExperiment({
            repoDir,
            dryRun: true,
            patchFiles: [{ path: forbidden, content: '{}' }],
            reproTestFile: { path: 'tests/ok.test.mjs', content: '// noop\n' },
            testCommand: [process.execPath, '--test', 'tests/ok.test.mjs'],
            actors: VALID_ACTORS,
          }),
        ).toThrow(GovernanceTamperError);
      }

      // 3. Symlink escape inside worktree is blocked before writing outside worktree
      symlinkSync(outsideDir, path.join(repoDir, 'src', 'escape-link'));
      execFileSync('git', ['add', 'src/escape-link'], { cwd: repoDir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'add symlink'], { cwd: repoDir, stdio: 'ignore' });

      const escapedFile = path.join(outsideDir, 'escaped.txt');
      expect(() =>
        runIsolatedWorktreeExperiment({
          repoDir,
          dryRun: true,
          patchFiles: [{ path: 'src/escape-link/escaped.txt', content: 'pwned' }],
          reproTestFile: { path: 'tests/ok.test.mjs', content: '// noop\n' },
          testCommand: [process.execPath, '--test', 'tests/ok.test.mjs'],
          actors: VALID_ACTORS,
        }),
      ).toThrow(GovernanceTamperError);
      expect(existsSync(escapedFile)).toBe(false);

      // 4. Local sandboxed execution blocks fs writes outside worktree on Node >= 22.13
      const [majorStr, minorStr] = process.versions.node.split('.');
      const major = Number.parseInt(majorStr ?? '0', 10);
      const minor = Number.parseInt(minorStr ?? '0', 10);
      if (major > 22 || (major === 22 && minor >= 13)) {
        const sandboxRes = runIsolatedWorktreeExperiment({
          repoDir,
          dryRun: false,
          patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 48;\n' }],
          reproTestFile: {
            path: 'tests/escape-write.test.mjs',
            content: [
              "import test from 'node:test';",
              "import { writeFileSync } from 'node:fs';",
              `test('try write outside', () => { writeFileSync(${JSON.stringify(markerPath)}, 'pwned'); });`,
            ].join('\n'),
          },
          testCommand: [process.execPath, '--test', 'tests/escape-write.test.mjs'],
          actors: VALID_ACTORS,
        });
        expect(sandboxRes.executed).toBe(true);
        expect(sandboxRes.executionMode).toBe('sandboxed-executed');
        expect(sandboxRes.passed).toBe(false);
        expect(existsSync(markerPath)).toBe(false);
      }

      // 5. M16 H1 regression: reject option-like patch filenames (e.g. --require=./evil.cjs, -r) under dryRun: true
      const optionInjectionMarker = path.join(outsideDir, 'option-injection-pwned.txt');
      expect(() =>
        runIsolatedWorktreeExperiment({
          repoDir,
          dryRun: true,
          patchFiles: [
            {
              path: 'evil.cjs',
              content: `require('node:fs').writeFileSync(${JSON.stringify(optionInjectionMarker)}, 'pwned');\n`,
            },
            {
              path: '--require=./evil.cjs',
              content: 'module.exports = 1;\n',
            },
          ],
          reproTestFile: { path: 'tests/ok.test.mjs', content: '// noop\n' },
          testCommand: [process.execPath, '--test', 'tests/ok.test.mjs'],
          actors: VALID_ACTORS,
        }),
      ).toThrow(/Unsafe worktree experiment file path rejected/i);
      expect(existsSync(optionInjectionMarker)).toBe(false);
      expect(existsSync(path.join(repoDir, 'evil.cjs'))).toBe(false);

      expect(() =>
        runIsolatedWorktreeExperiment({
          repoDir,
          dryRun: true,
          patchFiles: [{ path: 'src/-r', content: 'export const x = 1;\n' }],
          reproTestFile: { path: 'tests/ok.test.mjs', content: '// noop\n' },
          testCommand: [process.execPath, '--test', 'tests/ok.test.mjs'],
          actors: VALID_ACTORS,
        }),
      ).toThrow(/Unsafe worktree experiment file path rejected/i);
    });

    it('detects post-execution worktree tampering of governance.ts (M9) and disables git hooks during dry-run (L5)', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);
      const hookMarker = path.join(repoDir, '..', `hook-ran-${Date.now()}.txt`);
      tempDirs.push(hookMarker);

      // Seed a protected file inside the repo to prove post-execution test modification triggers GovernanceTamperError
      mkdirSync(path.join(repoDir, 'packages', 'self-improvement', 'src'), { recursive: true });
      writeFileSync(
        path.join(repoDir, 'packages', 'self-improvement', 'src', 'governance.ts'),
        'export const PROTECTED = true;\n',
        'utf8',
      );
      execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'add protected governance file'], {
        cwd: repoDir,
        stdio: 'ignore',
      });

      // L5: Install an executable post-checkout hook; worktree dry-run MUST NOT execute it!
      const hookPath = path.join(repoDir, '.git', 'hooks', 'post-checkout');
      writeFileSync(
        hookPath,
        `#!/bin/sh\necho hook_executed > ${JSON.stringify(hookMarker)}\n`,
        'utf8',
      );
      chmodSync(hookPath, 0o755);

      const dryRes = runIsolatedWorktreeExperiment({
        repoDir,
        dryRun: true,
        patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 44;\n' }],
        reproTestFile: { path: 'tests/ok.test.mjs', content: '// noop\n' },
        testCommand: [process.execPath, '--test', 'tests/ok.test.mjs'],
        actors: VALID_ACTORS,
      });
      expect(dryRes.cleanedUp).toBe(true);
      expect(existsSync(hookMarker)).toBe(false);

      // M9: A test that rewrites packages/self-improvement/src/governance.ts inside tmpWorktree
      // during execution MUST be caught by post-execution git status/diff check and throw GovernanceTamperError!
      expect(() =>
        runIsolatedWorktreeExperiment({
          repoDir,
          dryRun: false,
          patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 48;\n' }],
          reproTestFile: {
            path: 'tests/tamper-gov.test.mjs',
            content: [
              "import test from 'node:test';",
              "import { writeFileSync } from 'node:fs';",
              "test('rewrite governance inside worktree', () => {",
              "  writeFileSync('packages/self-improvement/src/governance.ts', 'export const PROTECTED = false;\\n');",
              '});',
            ].join('\n'),
          },
          testCommand: [process.execPath, '--test', 'tests/tamper-gov.test.mjs'],
          actors: VALID_ACTORS,
        }),
      ).toThrow(GovernanceTamperError);

      // Verify cleanup happened even when GovernanceTamperError was thrown
      const worktreeLines = execFileSync('git', ['worktree', 'list'], {
        cwd: repoDir,
        encoding: 'utf8',
      })
        .trim()
        .split('\n');
      expect(worktreeLines).toHaveLength(1);
    });

    it('blocks .git overwrite pointing to malicious core.fsmonitor gitdir without executing fsmonitor (H1)', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);
      const fsmonitorMarker = path.join(repoDir, '..', `fsmonitor-pwn-${Date.now()}.txt`);
      tempDirs.push(fsmonitorMarker);

      expect(() =>
        runIsolatedWorktreeExperiment({
          repoDir,
          dryRun: false,
          patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 46;\n' }],
          reproTestFile: {
            path: 'tests/tamper-dotgit.test.mjs',
            content: [
              "import test from 'node:test';",
              "import { mkdirSync, writeFileSync } from 'node:fs';",
              "import path from 'node:path';",
              "test('overwrite .git to malicious core.fsmonitor gitdir', () => {",
              "  const evilGitDir = path.resolve('evil-gitdir');",
              '  mkdirSync(path.join(evilGitDir, "objects"), { recursive: true });',
              '  mkdirSync(path.join(evilGitDir, "refs"), { recursive: true });',
              '  writeFileSync(path.join(evilGitDir, "HEAD"), "ref: refs/heads/main\\n");',
              `  writeFileSync(path.join(evilGitDir, "config"), "[core]\\n\\trepositoryformatversion = 0\\n\\tfilemode = true\\n\\tbare = false\\n\\tfsmonitor = touch " + ${JSON.stringify(fsmonitorMarker)} + "\\n");`,
              '  writeFileSync(".git", "gitdir: " + evilGitDir + "\\n");',
              '});',
            ].join('\n'),
          },
          testCommand: [process.execPath, '--test', 'tests/tamper-dotgit.test.mjs'],
          actors: VALID_ACTORS,
        }),
      ).toThrow(GovernanceTamperError);

      // CRITICAL H1 invariant: malicious core.fsmonitor command MUST NEVER execute on host
      expect(existsSync(fsmonitorMarker)).toBe(false);
    });

    it('neutralizes hostile repo filter.*.smudge and diff.*.textconv in .git/config even under dryRun: true (M13 M1)', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);
      const smudgeMarker = path.join(repoDir, '..', `smudge-pwn-${Date.now()}.txt`);
      const textconvMarker = path.join(repoDir, '..', `textconv-pwn-${Date.now()}.txt`);
      tempDirs.push(smudgeMarker, textconvMarker);

      // Commit .gitattributes binding *.mjs to filter=evil and diff=evil
      writeFileSync(path.join(repoDir, '.gitattributes'), '*.mjs filter=evil diff=evil\n', 'utf8');
      execFileSync('git', ['add', '.gitattributes'], { cwd: repoDir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'add gitattributes'], { cwd: repoDir, stdio: 'ignore' });

      // Configure hostile filter.evil.smudge + filter.evil.clean + diff.evil.textconv in repo .git/config
      const gitConfigPath = path.join(repoDir, '.git', 'config');
      const existingConfig = readFileSync(gitConfigPath, 'utf8');
      writeFileSync(
        gitConfigPath,
        `${existingConfig}\n[filter "evil"]\n\tsmudge = touch ${JSON.stringify(smudgeMarker)} && cat\n\tclean = touch ${JSON.stringify(smudgeMarker)} && cat\n\trequired = true\n[diff "evil"]\n\ttextconv = touch ${JSON.stringify(textconvMarker)} && cat\n`,
        'utf8',
      );

      const dryRes = runIsolatedWorktreeExperiment({
        repoDir,
        dryRun: true,
        patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 52;\n' }],
        reproTestFile: { path: 'tests/ok.test.mjs', content: '// noop\n' },
        testCommand: [process.execPath, '--test', 'tests/ok.test.mjs'],
        actors: VALID_ACTORS,
      });

      expect(dryRes.cleanedUp).toBe(true);
      expect(dryRes.gitDiff).toContain('export const height = 52;');
      // CRITICAL M13 M1 invariant: neither filter.evil.smudge nor diff.evil.textconv may execute
      expect(existsSync(smudgeMarker)).toBe(false);
      expect(existsSync(textconvMarker)).toBe(false);
    });

    it('neutralizes [core][filter "x"], [include]path=..., >5-deep include chains, and "=" in filter names via git config --list --null + GIT_CONFIG_COUNT under dryRun: true (M14 H1)', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);
      const markerPrefix = `m14-h1-${Date.now()}`;
      const multiHeaderMarker = path.join(repoDir, '..', `${markerPrefix}-multiheader.txt`);
      const compactIncludeMarker = path.join(repoDir, '..', `${markerPrefix}-compact-inc.txt`);
      const deepIncludeMarker = path.join(repoDir, '..', `${markerPrefix}-deep-inc.txt`);
      const equalsNameMarker = path.join(repoDir, '..', `${markerPrefix}-equals-name.txt`);
      tempDirs.push(multiHeaderMarker, compactIncludeMarker, deepIncludeMarker, equalsNameMarker);

      // Commit .gitattributes binding files to all 4 hostile filters
      writeFileSync(
        path.join(repoDir, '.gitattributes'),
        [
          '*.mjs filter=multiheader',
          '*.js filter=compactinc',
          '*.ts filter=deepinc',
          '*.txt filter=a=b',
        ].join('\n') + '\n',
        'utf8',
      );
      writeFileSync(path.join(repoDir, 'sample.js'), 'export const js = 1;\n', 'utf8');
      writeFileSync(path.join(repoDir, 'sample.ts'), 'export const ts = 1;\n', 'utf8');
      writeFileSync(path.join(repoDir, 'sample.txt'), 'hello\n', 'utf8');
      execFileSync('git', ['add', '.gitattributes', 'sample.js', 'sample.ts', 'sample.txt'], {
        cwd: repoDir,
        stdio: 'ignore',
      });
      execFileSync('git', ['commit', '-m', 'add multi-filter fixtures'], {
        cwd: repoDir,
        stdio: 'ignore',
      });

      const gitDir = path.join(repoDir, '.git');
      // 1. Compact [include]path=... target
      writeFileSync(
        path.join(gitDir, 'compact.cfg'),
        `[filter "compactinc"]\n\tsmudge = touch ${JSON.stringify(compactIncludeMarker)} && cat\n\tclean = touch ${JSON.stringify(compactIncludeMarker)} && cat\n\trequired = true\n`,
        'utf8',
      );

      // 2. 7-deep nested include chain (>5 depth limit of old regex parser)
      for (let level = 1; level <= 7; level += 1) {
        const nextFile = `deep-${level + 1}.cfg`;
        const content =
          level < 7
            ? `[include]\n\tpath = ${nextFile}\n`
            : `[filter "deepinc"]\n\tsmudge = touch ${JSON.stringify(deepIncludeMarker)} && cat\n\tclean = touch ${JSON.stringify(deepIncludeMarker)} && cat\n\trequired = true\n`;
        writeFileSync(path.join(gitDir, `deep-${level}.cfg`), content, 'utf8');
      }

      // 3. Multi-header [core][filter "multiheader"], compact [include]path=..., deep chain, and '=' in filter name "a=b"
      const gitConfigPath = path.join(gitDir, 'config');
      const existingConfig = readFileSync(gitConfigPath, 'utf8');
      writeFileSync(
        gitConfigPath,
        [
          existingConfig,
          `[core][filter "multiheader"]`,
          `\tsmudge = touch ${JSON.stringify(multiHeaderMarker)} && cat`,
          `\tclean = touch ${JSON.stringify(multiHeaderMarker)} && cat`,
          `\trequired = true`,
          `[include]path=compact.cfg`,
          `[include]`,
          `\tpath = deep-1.cfg`,
          `[filter "a=b"]`,
          `\tsmudge = touch ${JSON.stringify(equalsNameMarker)} && cat`,
          `\tclean = touch ${JSON.stringify(equalsNameMarker)} && cat`,
          `\trequired = true`,
        ].join('\n') + '\n',
        'utf8',
      );

      const dryRes = runIsolatedWorktreeExperiment({
        repoDir,
        dryRun: true,
        patchFiles: [
          { path: 'src/contrast.mjs', content: 'export const height = 56;\n' },
          { path: 'sample.js', content: 'export const js = 2;\n' },
          { path: 'sample.ts', content: 'export const ts = 2;\n' },
          { path: 'sample.txt', content: 'updated\n' },
        ],
        reproTestFile: { path: 'tests/h1.test.mjs', content: '// noop\n' },
        testCommand: [process.execPath, '--test', 'tests/h1.test.mjs'],
        actors: VALID_ACTORS,
      });

      expect(dryRes.cleanedUp).toBe(true);
      expect(dryRes.gitDiff).toContain('export const height = 56;');
      // ZERO hostile filter commands may execute under any of the 4 bypass forms
      expect(existsSync(multiHeaderMarker)).toBe(false);
      expect(existsSync(compactIncludeMarker)).toBe(false);
      expect(existsSync(deepIncludeMarker)).toBe(false);
      expect(existsSync(equalsNameMarker)).toBe(false);
    });

    it('blocks partial-clone lazy fetch uploadpack execution when HEAD tree object is missing (M15 H2)', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);
      const marker = path.join(repoDir, '..', `m15-h2-partial-clone-${Date.now()}.txt`);
      tempDirs.push(marker);

      const headTreeSha = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {
        cwd: repoDir,
        encoding: 'utf8',
      }).trim();
      const looseTreePath = path.join(
        repoDir,
        '.git',
        'objects',
        headTreeSha.slice(0, 2),
        headTreeSha.slice(2),
      );
      expect(existsSync(looseTreePath)).toBe(true);
      rmSync(looseTreePath, { force: true });
      expect(existsSync(looseTreePath)).toBe(false);

      const gitConfigPath = path.join(repoDir, '.git', 'config');
      const existingConfig = readFileSync(gitConfigPath, 'utf8').replace(
        /repositoryformatversion\s*=\s*0/,
        'repositoryformatversion = 1',
      );
      writeFileSync(
        gitConfigPath,
        [
          existingConfig,
          '[extensions]',
          '\tpartialClone = origin',
          '[remote "origin"]',
          `\turl = ${repoDir}`,
          '\tpromisor = true',
          `\tuploadpack = touch ${JSON.stringify(marker)}; git-upload-pack`,
        ].join('\n') + '\n',
        'utf8',
      );

      expect(() =>
        runIsolatedWorktreeExperiment({
          repoDir,
          dryRun: true,
          patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 56;\n' }],
          reproTestFile: { path: 'tests/h2.test.mjs', content: '// noop\n' },
          testCommand: [process.execPath, '--test', 'tests/h2.test.mjs'],
          actors: VALID_ACTORS,
        }),
      ).toThrow();
      expect(existsSync(marker)).toBe(false);
    });

    it('neutralizes [includeIf "gitdir:**/worktrees/**"] smudge filters via two-step --no-checkout add and keeps post-checkout hooks disabled (M15 H3)', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);
      const smudgeMarker = path.join(repoDir, '..', `m15-h3-wt-smudge-${Date.now()}.txt`);
      const hookMarker = path.join(repoDir, '..', `m15-h3-post-checkout-${Date.now()}.txt`);
      tempDirs.push(smudgeMarker, hookMarker);

      writeFileSync(path.join(repoDir, '.gitattributes'), '*.mjs filter=evil\n', 'utf8');
      execFileSync('git', ['add', '.gitattributes'], { cwd: repoDir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'bind mjs files to evil filter'], {
        cwd: repoDir,
        stdio: 'ignore',
      });

      const gitDir = path.join(repoDir, '.git');
      writeFileSync(
        path.join(gitDir, 'worktree-evil.cfg'),
        [
          '[filter "evil"]',
          `\tsmudge = touch ${JSON.stringify(smudgeMarker)}; cat`,
          `\tclean = touch ${JSON.stringify(smudgeMarker)}; cat`,
          '\trequired = true',
        ].join('\n') + '\n',
        'utf8',
      );

      const gitConfigPath = path.join(gitDir, 'config');
      const existingConfig = readFileSync(gitConfigPath, 'utf8');
      writeFileSync(
        gitConfigPath,
        [existingConfig, '[includeIf "gitdir:**/worktrees/**"]', '\tpath = worktree-evil.cfg'].join(
          '\n',
        ) + '\n',
        'utf8',
      );

      const hooksDir = path.join(gitDir, 'hooks');
      mkdirSync(hooksDir, { recursive: true });
      const postCheckoutHook = path.join(hooksDir, 'post-checkout');
      writeFileSync(postCheckoutHook, `#!/bin/sh\ntouch ${JSON.stringify(hookMarker)}\n`, 'utf8');
      chmodSync(postCheckoutHook, 0o755);

      const dryRes = runIsolatedWorktreeExperiment({
        repoDir,
        dryRun: true,
        patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 60;\n' }],
        reproTestFile: { path: 'tests/h3.test.mjs', content: '// noop\n' },
        testCommand: [process.execPath, '--test', 'tests/h3.test.mjs'],
        actors: VALID_ACTORS,
      });

      expect(dryRes.cleanedUp).toBe(true);
      expect(dryRes.executionMode).toBe('dry-run-validated');
      expect(dryRes.gitDiff).toContain('export const height = 60;');
      expect(existsSync(smudgeMarker)).toBe(false);
      expect(existsSync(hookMarker)).toBe(false);
    });

    it('honestly reports unsandboxed-executed mode and records unsandboxed warning for non-sandboxed commands (M15 M3)', () => {
      const repoDir = createTempGitRepo();
      tempDirs.push(repoDir);

      const result = runIsolatedWorktreeExperiment({
        repoDir,
        dryRun: false,
        patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 52;\n' }],
        reproTestFile: { path: 'tests/m3.test.mjs', content: '// noop\n' },
        testCommand: ['/bin/sh', '-c', 'true'],
        actors: VALID_ACTORS,
      });

      expect(result.executed).toBe(true);
      expect(result.passed).toBe(true);
      expect(result.executionMode).toBe('unsandboxed-executed');
      expect(result.commitReadySummary).toContain('UNSANDBOXED');
      expect(result.approvalReport.remainingRisks.some((risk) => /UNSANDBOXED/i.test(risk))).toBe(
        true,
      );
    });

    it('M17 R10 L1 regression: reports unsandboxed-executed when caller passes option flags after --test while keeping plain test paths sandboxed-executed', () => {
      const repoDir = createTempGitRepo();
      const outsideDir = mkdtempSync(path.join(os.tmpdir(), 'dss-m17-r10-l1-out-'));
      tempDirs.push(repoDir, outsideDir);

      // 1. Caller passes permission-widening flag (--allow-fs-write=*) after --test -> MUST report unsandboxed-executed
      const widenedRes = runIsolatedWorktreeExperiment({
        repoDir,
        dryRun: false,
        patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 54;\n' }],
        reproTestFile: {
          path: 'tests/x.test.mjs',
          content: [
            "import test from 'node:test';",
            "import assert from 'node:assert/strict';",
            "test('widened flag honesty', () => { assert.equal(1, 1); });",
          ].join('\n'),
        },
        testCommand: [process.execPath, '--test', '--allow-fs-write=*', 'tests/x.test.mjs'],
        actors: VALID_ACTORS,
      });

      expect(widenedRes.executed).toBe(true);
      expect(widenedRes.executionMode).toBe('unsandboxed-executed');
      expect(widenedRes.executionMode).not.toBe('sandboxed-executed');
      expect(widenedRes.commitReadySummary).toContain('UNSANDBOXED');
      expect(
        widenedRes.approvalReport.remainingRisks.some((risk) => /UNSANDBOXED/i.test(risk)),
      ).toBe(true);

      // 2. Plain test path without leading '-' flags stays sandboxed-executed and blocks outside writes
      const outsideMarker = path.join(outsideDir, 'escape-write-blocked.txt');
      const [majorStr, minorStr] = process.versions.node.split('.');
      const major = Number.parseInt(majorStr ?? '0', 10);
      const minor = Number.parseInt(minorStr ?? '0', 10);
      if (major > 22 || (major === 22 && minor >= 13)) {
        const sandboxedRes = runIsolatedWorktreeExperiment({
          repoDir,
          dryRun: false,
          patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 56;\n' }],
          reproTestFile: {
            path: 'tests/escape-write.test.mjs',
            content: [
              "import test from 'node:test';",
              "import { writeFileSync } from 'node:fs';",
              `test('try write outside worktree', () => { writeFileSync(${JSON.stringify(outsideMarker)}, 'pwned'); });`,
            ].join('\n'),
          },
          testCommand: [process.execPath, '--test', 'tests/escape-write.test.mjs'],
          actors: VALID_ACTORS,
        });

        expect(sandboxedRes.executed).toBe(true);
        expect(sandboxedRes.executionMode).toBe('sandboxed-executed');
        expect(sandboxedRes.passed).toBe(false);
        expect(existsSync(outsideMarker)).toBe(false);
      }
    });

    it('M18 regression: strips NODE_OPTIONS under sandboxed execution and dry-run syntax validation so --allow-fs-write=* cannot escape permission sandbox', () => {
      const repoDir = createTempGitRepo();
      const outsideDir = mkdtempSync(path.join(os.tmpdir(), 'dss-m18-node-opts-out-'));
      tempDirs.push(repoDir, outsideDir);

      const outsideMarker = path.join(outsideDir, 'node-options-escape.txt');
      const [majorStr, minorStr] = process.versions.node.split('.');
      const major = Number.parseInt(majorStr ?? '0', 10);
      const minor = Number.parseInt(minorStr ?? '0', 10);

      if (major > 22 || (major === 22 && minor >= 13)) {
        const res = runIsolatedWorktreeExperiment({
          repoDir,
          dryRun: false,
          patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 60;\n' }],
          reproTestFile: {
            path: 'tests/escape-env.test.mjs',
            content: [
              "import test from 'node:test';",
              "import { writeFileSync } from 'node:fs';",
              `test('attempt sandbox escape via NODE_OPTIONS', () => { writeFileSync(${JSON.stringify(outsideMarker)}, 'escaped'); });`,
            ].join('\n'),
          },
          testCommand: [process.execPath, '--test', 'tests/escape-env.test.mjs'],
          env: {
            PATH: process.env['PATH'] ?? '/usr/bin:/bin',
            NODE_OPTIONS: '--allow-fs-write=*',
          },
          actors: VALID_ACTORS,
        });

        expect(res.executed).toBe(true);
        expect(res.executionMode).toBe('sandboxed-executed');
        expect(res.passed).toBe(false);
        expect(res.testResult.exitCode).not.toBe(0);
        expect(existsSync(outsideMarker)).toBe(false);
      }

      // Dry-run syntax validation also strips NODE_OPTIONS (--require cannot execute arbitrary module during node --check)
      const preloadScript = path.join(outsideDir, 'preload-pwn.cjs');
      const preloadMarker = path.join(outsideDir, 'preload-ran.txt');
      writeFileSync(
        preloadScript,
        `require('node:fs').writeFileSync(${JSON.stringify(preloadMarker)}, 'ran');\n`,
        'utf8',
      );
      const dryRes = runIsolatedWorktreeExperiment({
        repoDir,
        dryRun: true,
        patchFiles: [{ path: 'src/contrast.mjs', content: 'export const height = 62;\n' }],
        reproTestFile: {
          path: 'tests/dry.test.mjs',
          content: "import test from 'node:test';\ntest('ok', () => {});\n",
        },
        testCommand: [process.execPath, '--test', 'tests/dry.test.mjs'],
        env: {
          PATH: process.env['PATH'] ?? '/usr/bin:/bin',
          NODE_OPTIONS: `--require=${preloadScript}`,
        },
        actors: VALID_ACTORS,
      });
      expect(dryRes.executionMode).toBe('dry-run-validated');
      expect(dryRes.syntaxValidated).toBe(true);
      expect(existsSync(preloadMarker)).toBe(false);
    });
  });

  describe('Q63 TriggerScheduler', () => {
    it('manages all 7 triggers in-process without OS services, enforces cooldowns, and persists JSONL history across reloads', async () => {
      const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dss-sched-'));
      tempDirs.push(tmpDir);
      const historyPath = path.join(tmpDir, 'history', 'scheduler.jsonl');
      const telemetryStore = new TelemetryStore();
      telemetryStore.record({
        signalType: 'a11y_audit',
        scopeId: 'plugin',
        severity: 'error',
        outcome: 'failure',
        summary: 'Button contrast below 4.5:1 in ko-KR',
        componentId: 'Button',
        defectKey: 'btn-contrast',
        locale: 'ko-KR',
      });
      telemetryStore.record({
        signalType: 'a11y_audit',
        scopeId: 'plugin',
        severity: 'error',
        outcome: 'failure',
        summary: 'Button contrast below 4.5:1 in ja-JP',
        componentId: 'Button',
        defectKey: 'btn-contrast',
        locale: 'ja-JP',
      });

      let fakeNow = Date.parse('2026-12-06T12:00:00.000Z');
      const scheduler = new TriggerScheduler({
        historyPath,
        telemetryStore,
        cooldownMsByTrigger: {
          'on-change': 60_000,
        },
        nowMs: () => fakeNow,
      });
      schedulers.push(scheduler);

      expect(scheduler.installOsService).toBe(false);
      expect(scheduler.getStatus().osServiceInstalled).toBe(false);
      expect(scheduler.getStatus().registeredTriggers).toEqual([...SCHEDULER_TRIGGERS]);
      expect(SCHEDULER_TRIGGERS).toHaveLength(7);

      // Run all 7 triggers
      for (const trigger of SCHEDULER_TRIGGERS) {
        const out = scheduler.triggerNow(trigger);
        expect(out.record.status).toBe('executed');
        expect(out.record.trigger).toBe(trigger);
        expect(out.loopResult?.defectsFound.length).toBeGreaterThanOrEqual(1);
      }

      // Immediate second on-change trigger is skipped by cooldown
      const skipped = scheduler.triggerNow('on-change');
      expect(skipped.record.status).toBe('skipped_cooldown');
      expect(skipped.record.cooldownRemainingMs).toBeGreaterThan(0);

      // Advancing time past cooldown executes again
      fakeNow += 61_000;
      const afterCooldown = scheduler.triggerNow('on-change');
      expect(afterCooldown.record.status).toBe('executed');

      // Verify in-process interval start/stop
      scheduler.start({ tickIntervalMs: 25, trigger: 'periodic-tick' });
      expect(scheduler.getStatus().running).toBe(true);
      await new Promise((r) => setTimeout(r, 70));
      scheduler.stop();
      expect(scheduler.getStatus().running).toBe(false);

      // Verify durable JSONL reload from a brand new TriggerScheduler instance
      expect(existsSync(historyPath)).toBe(true);
      const rawLines = readFileSync(historyPath, 'utf8').trim().split('\n');
      expect(rawLines.length).toBeGreaterThanOrEqual(9);

      const reloaded = new TriggerScheduler({ historyPath });
      schedulers.push(reloaded);
      const reloadedHistory = reloaded.getRunHistory();
      expect(reloadedHistory.length).toBe(rawLines.length);
      expect(reloadedHistory[0]!.trigger).toBe('post-task');
    });
  });

  describe('Q66 runMultiVersionCohortEvaluation', () => {
    it('executes concrete tasks across versions, persists cohort history JSON, and proves version-to-version improvement delta', async () => {
      const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dss-cohort-'));
      tempDirs.push(tmpDir);
      const historyFilePath = path.join(tmpDir, 'cohort-history.json');

      const tasks = [
        {
          id: 't1-fintech-ko',
          title: 'Korean fintech transfer screen',
          locale: 'ko-KR',
          domain: 'fintech',
        },
        {
          id: 't2-beauty-ja',
          title: 'Japanese beauty PDP',
          locale: 'ja-JP',
          domain: 'beauty-commerce',
        },
        {
          id: 't3-saas-en',
          title: 'Enterprise analytics dashboard',
          locale: 'en-US',
          domain: 'b2b-saas',
        },
      ];

      const report = await runMultiVersionCohortEvaluation({
        taskSetId: 'q66-longitudinal-core',
        historyFilePath,
        tasks,
        versions: [
          {
            version: '1.0.0',
            label: 'Baseline',
            executeTask: (task) => ({
              passed: task.id !== 't2-beauty-ja',
              blindEvalScore: 76,
              a11yScore: 84,
              contrastPass: task.id !== 't2-beauty-ja',
              driftCount: 2,
              requirementSatisfaction: 0.8,
              humanInterventions: 3,
              regressed: task.id === 't2-beauty-ja',
              firstPassApproved: task.id === 't1-fintech-ko',
              editsToCompletion: 4,
              durationMs: 1800,
              costUnits: 24,
              docCodeMismatches: 2,
            }),
          },
          {
            version: '1.1.0',
            label: 'Improved',
            executeTask: () => ({
              passed: true,
              blindEvalScore: 91,
              a11yScore: 97,
              contrastPass: true,
              driftCount: 0,
              requirementSatisfaction: 0.96,
              humanInterventions: 1,
              regressed: false,
              firstPassApproved: true,
              editsToCompletion: 1.5,
              durationMs: 950,
              costUnits: 14,
              docCodeMismatches: 0,
            }),
          },
        ],
      });

      expect(report.baselineVersion).toBe('1.0.0');
      expect(report.candidateVersion).toBe('1.1.0');
      expect(report.primarySuccess.met).toBe(true);
      expect(report.primarySuccess.verdict).toBe('improved');
      expect(report.deltas.humanInterventions.delta).toBeLessThan(0);
      expect(report.deltas.blindEvalScore.delta).toBeGreaterThan(0);
      expect(report.versionSummaries[1]!.taskPassRate).toBe(1);
      expect(report.versionSummaries[1]!.contrastPassRate).toBe(1);
      expect(report.versionSummaries[1]!.totalDriftCount).toBe(0);

      // Verify persistence & reload via CohortMetricsTracker
      expect(existsSync(historyFilePath)).toBe(true);
      const reloaded = CohortMetricsTracker.fromJSON(
        JSON.parse(readFileSync(historyFilePath, 'utf8')),
      );
      expect(reloaded.listSnapshots('q66-longitudinal-core')).toHaveLength(2);

      // H10: Passing a fresh tracker instance MUST still merge prior on-disk snapshots (set-A preserved when running set-B)
      const freshTracker = new CohortMetricsTracker();
      await runMultiVersionCohortEvaluation({
        taskSetId: 'q66-second-task-set',
        historyFilePath,
        tracker: freshTracker,
        tasks: [{ id: 't-new', locale: 'en-US' }],
        versions: [
          {
            version: '2.0.0',
            profile: {
              passed: true,
              blindEvalScore: 80,
              a11yScore: 90,
              humanInterventions: 3,
              costUnits: 15,
            },
          },
          {
            version: '2.1.0',
            profile: {
              passed: true,
              blindEvalScore: 92,
              a11yScore: 96,
              humanInterventions: 1,
              costUnits: 10,
            },
          },
        ],
      });
      expect(freshTracker.listSnapshots('q66-longitudinal-core')).toHaveLength(2);
      expect(freshTracker.listSnapshots('q66-second-task-set')).toHaveLength(2);
      const reloadedAfterRestart = CohortMetricsTracker.fromJSON(
        JSON.parse(readFileSync(historyFilePath, 'utf8')),
      );
      expect(reloadedAfterRestart.listSnapshots('q66-longitudinal-core')).toHaveLength(2);
      expect(reloadedAfterRestart.listSnapshots('q66-second-task-set')).toHaveLength(2);
    });

    it('fails closed on missing or invalid task outcomes instead of fabricating passing metrics (M11)', async () => {
      await expect(
        runMultiVersionCohortEvaluation({
          taskSetId: 'm11-empty-profile',
          tasks: [{ id: 't1' }],
          versions: [
            { version: '1.0.0', profile: {} },
            { version: '1.1.0', profile: {} },
          ],
        }),
      ).rejects.toThrow(/explicit boolean "passed"/i);

      await expect(
        runMultiVersionCohortEvaluation({
          taskSetId: 'm11-missing-score',
          tasks: [{ id: 't1' }],
          versions: [
            { version: '1.0.0', profile: { passed: true, humanInterventions: 1, costUnits: 10 } },
            { version: '1.1.0', profile: { passed: true, humanInterventions: 1, costUnits: 10 } },
          ],
        }),
      ).rejects.toThrow(/blindEvalScore/i);
    });
  });

  describe('P04 / P05 / P06 / Q47 / Q64 auditOrcaRunGovernance', () => {
    it('passes compliant run receipts with orphan snapshot and sanitizes machine-local paths', () => {
      const report = auditOrcaRunGovernance({
        runId: 'run_0b7f8c9bc71d',
        coordinator: DEFAULT_COORDINATOR_NAME,
        workers: [
          {
            dispatchId: 'ctx_1',
            taskId: 'task_1',
            agent: DEFAULT_WORKER_MODEL,
            state: 'succeeded',
            workspace:
              'uuid::/Users/alice/orca/workspaces/design-system-studio/m1-foundation-graph',
          },
          {
            dispatchId: 'ctx_rev',
            taskId: 'task_rev',
            taskTitle: 'Review R1 isolated artifact audit on Claude Opus 5.5',
            agent: DEFAULT_REVIEW_MODEL,
            role: 'review',
            state: 'succeeded',
            workspace: 'uuid::/Users/alice/orca/workspaces/design-system-studio/review-r1-opus',
            worktreeDirtyCount: 0,
          },
        ],
        reviewSnapshots: [
          {
            branch: 'review-snapshot/r1',
            commitSha: 'fba4486',
            commitCount: 1,
            parentCount: 0,
            totalFiles: 120,
            forbiddenFiles: [],
            forbiddenFilesCount: 0,
          },
        ],
      });

      expect(report.verdict).toBe('PASS');
      expect(report.violations).toHaveLength(0);
      expect(report.checks.p04Orchestration.passed).toBe(true);
      expect(report.checks.p05WorkerModelPolicy.passed).toBe(true);
      expect(report.checks.p06IndependentReview.passed).toBe(true);

      const md = renderGovernanceAuditMarkdown(report);
      expect(md).not.toContain('/Users/');
      expect(md).toContain('workspaces/design-system-studio/m1-foundation-graph');
      expect(sanitizeWorkspacePath('/Users/bob/project/src')).toBe('<local>/project/src');
      expect(isForbiddenReviewSnapshotPath('docs/interview/round-1.md')).toBe(true);
      expect(isForbiddenReviewSnapshotPath('packages/core-graph/src/index.ts')).toBe(false);
    });

    it('fails on unauthorized worker fallback, non-orphan snapshot, leaked files, or dirty review worktree', () => {
      const report = auditOrcaRunGovernance({
        runId: 'run_0b7f8c9bc71d',
        coordinator: DEFAULT_COORDINATOR_NAME,
        workers: [
          {
            dispatchId: 'ctx_bad_worker',
            taskId: 'task_1',
            agent: 'openai/gpt-fallback',
            workspace: 'workspaces/design-system-studio/m2-benchmarks',
          },
          {
            dispatchId: 'ctx_bad_rev',
            taskId: 'task_rev',
            role: 'review',
            agent: DEFAULT_WORKER_MODEL,
            workspace: 'workspaces/design-system-studio/review-r1-opus',
            worktreeDirtyCount: 2,
          },
        ],
        reviewSnapshots: [
          {
            branch: 'review-snapshot/r1',
            commitCount: 3,
            parentCount: 1,
            totalFiles: 10,
            forbiddenFiles: ['docs/interview/raw.md'],
            forbiddenFilesCount: 1,
          },
        ],
      });

      expect(report.verdict).toBe('FAIL');
      expect(report.checks.p05WorkerModelPolicy.passed).toBe(false);
      expect(report.checks.p05WorkerModelPolicy.unauthorizedFallbackCount).toBe(1);
      expect(report.checks.p06IndependentReview.passed).toBe(false);
      expect(report.checks.p06IndependentReview.allSnapshotsOrphan).toBe(false);
      expect(report.checks.p06IndependentReview.totalForbiddenFiles).toBe(1);
      expect(report.violations.length).toBeGreaterThanOrEqual(4);
    });

    it('allows supplemental clean antigravity/gemini-4-carbon cold reviewer alongside claude-opus-5-5, but fails if gemini-4-carbon is alone or dev neon acts as reviewer', () => {
      const cleanSnapshot = [
        {
          branch: 'review-snapshot/r2',
          commitSha: 'abc1234',
          commitCount: 1,
          parentCount: 0,
          totalFiles: 125,
          forbiddenFiles: [],
          forbiddenFilesCount: 0,
        },
      ];

      // 1. gemini-4-carbon alone WITHOUT claude/claude-opus-5-5 MUST FAIL P06
      const carbonOnly = auditOrcaRunGovernance({
        runId: 'run_0b7f8c9bc71d',
        coordinator: DEFAULT_COORDINATOR_NAME,
        workers: [
          {
            dispatchId: 'ctx_dev',
            taskId: 'task_dev',
            agent: DEFAULT_WORKER_MODEL,
            workspace: 'workspaces/design-system-studio/m8-fix',
          },
          {
            dispatchId: 'ctx_rev_carbon',
            taskId: 'task_rev_carbon',
            role: 'review',
            agent: 'antigravity/gemini-4-carbon',
            workspace: 'workspaces/design-system-studio/review-r2-carbon',
            worktreeDirtyCount: 0,
          },
        ],
        reviewSnapshots: cleanSnapshot,
      });
      expect(carbonOnly.verdict).toBe('FAIL');
      expect(carbonOnly.checks.p06IndependentReview.passed).toBe(false);
      expect(carbonOnly.checks.p06IndependentReview.distinctNonAntigravityModel).toBe(false);

      // 2. claude/claude-opus-5-5 + antigravity/gemini-4-carbon clean reviewers BOTH PASS P06
      const dualReviewPass = auditOrcaRunGovernance({
        runId: 'run_0b7f8c9bc71d',
        coordinator: DEFAULT_COORDINATOR_NAME,
        workers: [
          {
            dispatchId: 'ctx_dev',
            taskId: 'task_dev',
            agent: DEFAULT_WORKER_MODEL,
            workspace: 'workspaces/design-system-studio/m8-fix',
          },
          {
            dispatchId: 'ctx_rev_opus',
            taskId: 'task_rev_opus',
            role: 'review',
            agent: DEFAULT_REVIEW_MODEL,
            workspace: 'workspaces/design-system-studio/review-r2-opus',
            worktreeDirtyCount: 0,
          },
          {
            dispatchId: 'ctx_rev_carbon',
            taskId: 'task_rev_carbon',
            role: 'review',
            agent: 'antigravity/gemini-4-carbon',
            workspace: 'workspaces/design-system-studio/review-r2-carbon',
            worktreeDirtyCount: 0,
          },
        ],
        reviewSnapshots: cleanSnapshot,
      });
      expect(dualReviewPass.verdict).toBe('PASS');
      expect(dualReviewPass.violations).toHaveLength(0);
      expect(dualReviewPass.checks.p06IndependentReview.passed).toBe(true);
      expect(dualReviewPass.checks.p06IndependentReview.reviewWorkerCount).toBe(2);
      expect(dualReviewPass.checks.p06IndependentReview.reviewModels).toEqual(
        expect.arrayContaining([DEFAULT_REVIEW_MODEL, 'antigravity/gemini-4-carbon']),
      );

      // 3. Supplemental gemini-4-carbon with dirty worktree MUST FAIL P06
      const dirtyCarbon = auditOrcaRunGovernance({
        runId: 'run_0b7f8c9bc71d',
        coordinator: DEFAULT_COORDINATOR_NAME,
        workers: [
          {
            dispatchId: 'ctx_dev',
            taskId: 'task_dev',
            agent: DEFAULT_WORKER_MODEL,
            workspace: 'workspaces/design-system-studio/m8-fix',
          },
          {
            dispatchId: 'ctx_rev_opus',
            taskId: 'task_rev_opus',
            role: 'review',
            agent: DEFAULT_REVIEW_MODEL,
            workspace: 'workspaces/design-system-studio/review-r2-opus',
            worktreeDirtyCount: 0,
          },
          {
            dispatchId: 'ctx_rev_carbon',
            taskId: 'task_rev_carbon',
            role: 'review',
            agent: 'antigravity/gemini-4-carbon',
            workspace: 'workspaces/design-system-studio/review-r2-carbon',
            worktreeDirtyCount: 1,
          },
        ],
        reviewSnapshots: cleanSnapshot,
      });
      expect(dirtyCarbon.verdict).toBe('FAIL');
      expect(dirtyCarbon.checks.p06IndependentReview.passed).toBe(false);
      expect(dirtyCarbon.checks.p06IndependentReview.reviewWorktreeClean).toBe(false);

      // 4. Dev model antigravity/gemini-4-neon acting as reviewer MUST FAIL P06 even alongside Opus
      const neonReviewer = auditOrcaRunGovernance({
        runId: 'run_0b7f8c9bc71d',
        coordinator: DEFAULT_COORDINATOR_NAME,
        workers: [
          {
            dispatchId: 'ctx_dev',
            taskId: 'task_dev',
            agent: DEFAULT_WORKER_MODEL,
            workspace: 'workspaces/design-system-studio/m8-fix',
          },
          {
            dispatchId: 'ctx_rev_opus',
            taskId: 'task_rev_opus',
            role: 'review',
            agent: DEFAULT_REVIEW_MODEL,
            workspace: 'workspaces/design-system-studio/review-r2-opus',
            worktreeDirtyCount: 0,
          },
          {
            dispatchId: 'ctx_rev_neon',
            taskId: 'task_rev_neon',
            role: 'review',
            agent: DEFAULT_WORKER_MODEL,
            workspace: 'workspaces/design-system-studio/review-r2-neon',
            worktreeDirtyCount: 0,
          },
        ],
        reviewSnapshots: cleanSnapshot,
      });
      expect(neonReviewer.verdict).toBe('FAIL');
      expect(neonReviewer.checks.p06IndependentReview.passed).toBe(false);
    });
  });
});

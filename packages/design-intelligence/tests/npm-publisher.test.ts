import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  executeNpmPublish,
  generateDesignSystemBundle,
  planNpmPublish,
  prepareNpmPackage,
  type NpmPublishCommandRunner,
  type ProjectBrief,
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const SAMPLE_BRIEF: ProjectBrief = {
  projectId: 'npm-pub-test',
  prompt: 'Precision fintech design system for web apps',
  domain: 'fintech',
  locale: 'en-US',
};

describe('publishable npm component packages & strict user-opt-in-only publish gate', () => {
  it('emits private: true, tsconfig.build.json, README.md, LICENSE, .npmignore, and clean exports in package mode', () => {
    const outDir = makeTempDir('dss-npm-pkg-');
    generateDesignSystemBundle(
      {
        brief: SAMPLE_BRIEF,
        distribution: 'package',
        styleMode: 'styled',
        npmPackageName: '@acme-fintech/ui-kit',
      },
      outDir,
    );

    expect(existsSync(path.join(outDir, 'package.json'))).toBe(true);
    expect(existsSync(path.join(outDir, 'tsconfig.build.json'))).toBe(true);
    expect(existsSync(path.join(outDir, 'README.md'))).toBe(true);
    expect(existsSync(path.join(outDir, 'LICENSE'))).toBe(true);
    expect(existsSync(path.join(outDir, '.npmignore'))).toBe(true);

    const pkg = JSON.parse(readFileSync(path.join(outDir, 'package.json'), 'utf8')) as Record<string, unknown>;
    expect(pkg['name']).toBe('@acme-fintech/ui-kit');
    expect(pkg['private']).toBe(true);
    expect(pkg['license']).toBe('MIT');
    expect(pkg['type']).toBe('module');
    expect(pkg['main']).toBe('./dist/index.js');
    expect(pkg['types']).toBe('./dist/index.d.ts');
    const exportsMap = pkg['exports'] as Record<string, unknown>;
    expect(exportsMap['./tokens.css']).toBe('./tokens/tokens.css');
    expect(exportsMap['./tailwind-v4.css']).toBe('./tokens/tailwind-v4.css');
    expect(exportsMap['./tokens.dtcg.json']).toBe('./tokens/tokens.dtcg.json');

    const prepared = prepareNpmPackage(outDir);
    expect(prepared.privateLocked).toBe(true);
    expect(prepared.compilerUsed).toBe('typescript-api');
    expect(prepared.diagnostics).toEqual([]);
    expect(prepared.compiledFiles).toContain('dist/index.js');
    expect(prepared.compiledFiles).toContain('dist/index.d.ts');
    expect(prepared.compiledFiles).toContain('dist/Button.js');
    expect(prepared.compiledFiles).toContain('dist/Button.d.ts');
    expect(prepared.tarballFiles).toContain('DESIGN.md');
    expect(prepared.tarballFiles).toContain('tokens/tailwind-v4.css');
  });

  it('prepares and compiles a source-copy bundle into an npm-pack-ready package with private: true lock', () => {
    const outDir = makeTempDir('dss-npm-src-copy-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'source-copy' }, outDir);
    expect(existsSync(path.join(outDir, 'package.json'))).toBe(false);

    const prepared = prepareNpmPackage(outDir, { packageName: '@custom-org/copied-ui' });
    expect(prepared.packageName).toBe('@custom-org/copied-ui');
    expect(prepared.privateLocked).toBe(true);
    expect(prepared.diagnostics).toEqual([]);
    expect(existsSync(path.join(outDir, 'dist', 'index.js'))).toBe(true);
    expect(existsSync(path.join(outDir, 'dist', 'index.d.ts'))).toBe(true);
    expect(existsSync(path.join(outDir, 'tsconfig.build.json'))).toBe(true);
    expect(existsSync(path.join(outDir, 'README.md'))).toBe(true);
    expect(existsSync(path.join(outDir, 'LICENSE'))).toBe(true);
    expect(existsSync(path.join(outDir, '.npmignore'))).toBe(true);
  });

  it('enforces fail-closed human opt-in gate, blocks AI actors, missing DESIGN.md, leaked paths/secrets, and private->public mistakes', () => {
    const outDir = makeTempDir('dss-npm-gate-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, outDir);
    prepareNpmPackage(outDir);

    const calls: Array<{ command: string; args: string[]; cwd: string }> = [];
    const mockRunner: NpmPublishCommandRunner = (command, args, cwd) => {
      calls.push({ command, args, cwd });
      return { exitCode: 0, stdout: '+ published', stderr: '' };
    };

    // 1. Default dryRun === true MUST NOT call commandRunner
    const defaultDry = executeNpmPublish(outDir, { commandRunner: mockRunner });
    expect(defaultDry.dryRun).toBe(true);
    expect(defaultDry.published).toBe(false);
    expect(calls).toHaveLength(0);

    // 2. Missing userExplicitlyApproved MUST fail closed
    const noApproval = executeNpmPublish(outDir, {
      dryRun: false,
      approvedBy: 'alice-chen',
      confirmationToken: 'HUMAN-CONFIRM-2026',
      expectedConfirmationToken: 'HUMAN-CONFIRM-2026',
      commandRunner: mockRunner,
    });
    expect(noApproval.published).toBe(false);
    expect(noApproval.blockers.some((b) => /userExplicitlyApproved/i.test(b))).toBe(true);
    expect(calls).toHaveLength(0);

    // 3. AI / automation actors MUST be rejected
    for (const aiActor of ['claude', 'codex', 'antigravity', 'agent', 'bot-ci', 'system']) {
      const rejectedAi = executeNpmPublish(outDir, {
        dryRun: false,
        userExplicitlyApproved: true,
        approvedBy: aiActor,
        confirmationToken: 'HUMAN-CONFIRM-2026',
        expectedConfirmationToken: 'HUMAN-CONFIRM-2026',
        commandRunner: mockRunner,
      });
      expect(rejectedAi.published).toBe(false);
      expect(rejectedAi.blockers.some((b) => /AI\/automation actor/i.test(b))).toBe(true);
    }
    expect(calls).toHaveLength(0);

    // 4. Missing or mismatched confirmationToken MUST be rejected
    const missingToken = executeNpmPublish(outDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'alice-chen',
      commandRunner: mockRunner,
    });
    expect(missingToken.published).toBe(false);

    const wrongToken = executeNpmPublish(outDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'alice-chen',
      confirmationToken: 'WRONG-TOKEN',
      expectedConfirmationToken: 'HUMAN-CONFIRM-2026',
      commandRunner: mockRunner,
    });
    expect(wrongToken.published).toBe(false);
    expect(calls).toHaveLength(0);

    // 5. Private system defaults to access='restricted' and blocks accidental public publish
    const privateDir = makeTempDir('dss-npm-private-');
    generateDesignSystemBundle(
      { brief: { ...SAMPLE_BRIEF, visibility: 'private' }, distribution: 'package' },
      privateDir,
    );
    prepareNpmPackage(privateDir);
    const privatePlan = planNpmPublish(privateDir);
    expect(privatePlan.access).toBe('restricted');
    expect(privatePlan.readyToPublish).toBe(true);

    const accidentalPublic = planNpmPublish(privateDir, { access: 'public' });
    expect(accidentalPublic.readyToPublish).toBe(false);
    expect(accidentalPublic.blockers.some((b) => /Private\/internal/i.test(b))).toBe(true);

    // 6. Missing DESIGN.md blocks publishing as Draft (no DESIGN.md)
    const noDesignDir = makeTempDir('dss-npm-no-design-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, noDesignDir);
    prepareNpmPackage(noDesignDir);
    rmSync(path.join(noDesignDir, 'DESIGN.md'));
    const draftPlan = planNpmPublish(noDesignDir);
    expect(draftPlan.readyToPublish).toBe(false);
    expect(draftPlan.blockers.some((b) => /Draft \(no DESIGN\.md\)/i.test(b))).toBe(true);

    // 7. Leaked local machine path or secret blocks publishing
    const leakyDir = makeTempDir('dss-npm-leaky-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, leakyDir);
    prepareNpmPackage(leakyDir);
    writeFileSync(
      path.join(leakyDir, 'README.md'),
      'Leaked path /Users/dev/secret-project and token npm_1234567890abcdefghijklmno\n',
      'utf8',
    );
    const leakyPlan = planNpmPublish(leakyDir);
    expect(leakyPlan.readyToPublish).toBe(false);
    expect(leakyPlan.blockers.some((b) => /Local machine path leak/i.test(b))).toBe(true);
    expect(leakyPlan.blockers.some((b) => /Potential secret/i.test(b))).toBe(true);

    // 8. Command runner failure restores private: true safety lock
    const failingRunner: NpmPublishCommandRunner = () => ({
      exitCode: 1,
      stdout: '',
      stderr: 'ENEEDAUTH',
    });
    const failedExec = executeNpmPublish(outDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'alice-chen',
      confirmationToken: 'HUMAN-CONFIRM-2026',
      expectedConfirmationToken: 'HUMAN-CONFIRM-2026',
      commandRunner: failingRunner,
    });
    expect(failedExec.published).toBe(false);
    const pkgAfterFail = JSON.parse(readFileSync(path.join(outDir, 'package.json'), 'utf8')) as {
      private: boolean;
    };
    expect(pkgAfterFail.private).toBe(true);

    // 9. Explicit human approval + matching confirmationToken succeeds via mock runner
    const okExec = executeNpmPublish(outDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'alice-chen',
      confirmationToken: 'HUMAN-CONFIRM-2026',
      expectedConfirmationToken: 'HUMAN-CONFIRM-2026',
      commandRunner: mockRunner,
    });
    expect(okExec.published).toBe(true);
    expect(okExec.exitCode).toBe(0);
    expect(okExec.auditNote).toContain('alice-chen');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe('npm');
    expect(calls[0]?.args).toEqual(['publish', '--access', 'public']);

    // M8: private: true safety lock MUST be re-engaged automatically even after a successful publish
    const pkgAfterSuccess = JSON.parse(readFileSync(path.join(outDir, 'package.json'), 'utf8')) as {
      private: boolean;
    };
    expect(pkgAfterSuccess.private).toBe(true);

    // M8: keepUnlocked: true explicitly keeps private: false when requested
    const okKeepUnlocked = executeNpmPublish(outDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'alice-chen',
      confirmationToken: 'HUMAN-CONFIRM-2026',
      expectedConfirmationToken: 'HUMAN-CONFIRM-2026',
      keepUnlocked: true,
      commandRunner: mockRunner,
    });
    expect(okKeepUnlocked.published).toBe(true);
    const pkgKeepUnlocked = JSON.parse(readFileSync(path.join(outDir, 'package.json'), 'utf8')) as {
      private: boolean;
    };
    expect(pkgKeepUnlocked.private).toBe(false);
  });

  it('H3 + H4 + M8 regressions: blocks missing/stub dist exports, private visibility overrides, and packageName mismatches', () => {
    // H3: When neither tsc nor esbuild is resolvable, do NOT emit empty export {}; stubs and mark compiled: false
    const noCompilerDir = makeTempDir('dss-npm-no-compiler-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'source-copy' }, noCompilerDir);
    const unprepared = prepareNpmPackage(noCompilerDir, {
      packageName: '@acme/no-compiler-kit',
      compilerResolver: () => null,
    });
    expect(unprepared.compiled).toBe(false);
    expect(unprepared.compilerUsed).toBe('none-compiler-required');
    expect(unprepared.compiledFiles).toEqual([]);
    expect(unprepared.warnings.some((w) => /npm run build|esbuild/i.test(w))).toBe(true);
    expect(existsSync(path.join(noCompilerDir, 'dist', 'index.js'))).toBe(false);
    expect(existsSync(path.join(noCompilerDir, 'tsconfig.build.json'))).toBe(true);
    expect(existsSync(path.join(noCompilerDir, 'README.md'))).toBe(true);
    expect(existsSync(path.join(noCompilerDir, 'LICENSE'))).toBe(true);
    expect(existsSync(path.join(noCompilerDir, '.npmignore'))).toBe(true);

    const missingDistPlan = planNpmPublish(noCompilerDir);
    expect(missingDistPlan.readyToPublish).toBe(false);
    expect(
      missingDistPlan.blockers.some((b) => /Compiled ESM runtime exports are missing or empty stubs/i.test(b)),
    ).toBe(true);

    // H3: Manually injecting empty export {}; stubs into dist/ MUST still fail planNpmPublish
    const stubDir = makeTempDir('dss-npm-stub-dist-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, stubDir);
    prepareNpmPackage(stubDir);
    writeFileSync(path.join(stubDir, 'dist', 'index.js'), '// stub\nexport {};\n', 'utf8');
    const stubPlan = planNpmPublish(stubDir);
    expect(stubPlan.readyToPublish).toBe(false);
    expect(
      stubPlan.blockers.some((b) => /Compiled ESM runtime exports are missing or empty stubs/i.test(b)),
    ).toBe(true);

    // H4: Persisted private spec cannot be silently overridden via options.visibility='public'
    const privateDir = makeTempDir('dss-npm-private-h4-');
    generateDesignSystemBundle(
      { brief: { ...SAMPLE_BRIEF, visibility: 'private' }, distribution: 'package' },
      privateDir,
    );
    prepareNpmPackage(privateDir);

    const visOverrideBlocked = planNpmPublish(privateDir, { visibility: 'public' });
    expect(visOverrideBlocked.readyToPublish).toBe(false);
    expect(visOverrideBlocked.access).toBe('restricted');
    expect(visOverrideBlocked.blockers.some((b) => /allowPublicPrivateOverride/i.test(b))).toBe(true);

    // H4: Even if spec/design-system.spec.json is removed, package.json publishConfig.access='restricted' enforces fail-closed private!
    rmSync(path.join(privateDir, 'spec', 'design-system.spec.json'));
    const pkgRestrictedBlocked = planNpmPublish(privateDir, { visibility: 'public', access: 'public' });
    expect(pkgRestrictedBlocked.readyToPublish).toBe(false);
    expect(pkgRestrictedBlocked.access).toBe('restricted');
    expect(pkgRestrictedBlocked.blockers.some((b) => /allowPublicPrivateOverride/i.test(b))).toBe(true);

    // Explicit allowPublicPrivateOverride: true unlocks public access when explicitly requested
    const explicitOverride = planNpmPublish(privateDir, {
      visibility: 'public',
      access: 'public',
      allowPublicPrivateOverride: true,
    });
    expect(explicitOverride.readyToPublish).toBe(true);
    expect(explicitOverride.access).toBe('public');

    // M8: Mismatched options.packageName vs package.json name pushes a blocker and preserves real manifest name
    const mismatchDir = makeTempDir('dss-npm-mismatch-');
    generateDesignSystemBundle(
      { brief: SAMPLE_BRIEF, distribution: 'package', npmPackageName: '@real-org/real-kit' },
      mismatchDir,
    );
    prepareNpmPackage(mismatchDir);
    const mismatchPlan = planNpmPublish(mismatchDir, { packageName: '@spoofed-org/other-kit' });
    expect(mismatchPlan.readyToPublish).toBe(false);
    expect(mismatchPlan.packageName).toBe('@real-org/real-kit');
    expect(mismatchPlan.blockers.some((b) => /Package name mismatch/i.test(b))).toBe(true);

    // Carbon R3 addendum: MACHINE_PATH_REGEX blocks JSON-escaped Windows paths, forward-slash Windows paths, /root/, /private/var/
    const pathLeakPayloads = [
      'C:' + '\\\\' + 'Users' + '\\\\' + 'dev' + '\\\\' + 'proj',
      'c:' + '/' + 'users' + '/' + 'dev' + '/' + 'proj',
      '/' + 'root' + '/' + '.ssh/config',
      '/' + 'private' + '/' + 'var' + '/' + 'folders/abc',
    ];
    for (const payload of pathLeakPayloads) {
      const leakDir = makeTempDir('dss-npm-path-leak-');
      generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, leakDir);
      prepareNpmPackage(leakDir);
      writeFileSync(path.join(leakDir, 'README.md'), `Path: ${payload}\n`, 'utf8');
      const leakPlan = planNpmPublish(leakDir);
      expect(leakPlan.readyToPublish).toBe(false);
      expect(leakPlan.blockers.some((b) => /Local machine path leak/i.test(b))).toBe(true);
    }
  });
});

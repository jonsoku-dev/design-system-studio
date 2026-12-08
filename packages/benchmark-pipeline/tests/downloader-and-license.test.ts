import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cloneBenchmarkRepo,
  DEFAULT_OSS_BENCHMARKS,
  DEFAULT_RESTRICTED_REFERENCES,
  defaultGitRunner,
  detectLicenseFromText,
  evaluateSpdxExpression,
  type GitRunner,
  HARDENED_DOWNLOADER_GIT_ARGS,
  inspectRepoLicense,
  inspectRestrictedReference,
  type OssRepoBenchmarkTarget,
  readWorkspaceManifest,
  resolveSafeWorkspaceDir,
  triageLicenseCompliance,
} from '../src/index.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dss-bench-dl-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

const SAMPLE_TARGET: OssRepoBenchmarkTarget = {
  sourceType: 'oss-git-repo',
  id: 'sample-ui',
  slug: 'sample-ui',
  name: 'Sample UI',
  kind: 'ui-library',
  category: 'headless',
  repoUrl: 'https://github.com/example/sample-ui.git',
  summary: 'Sample benchmark repository for testing.',
  visibility: 'public',
};

describe('downloader path containment & git strategies', () => {
  it('enforces strict containment inside .benchmark-workspace/', () => {
    const root = createTempDir();
    const valid = resolveSafeWorkspaceDir(root, 'radix-primitives');
    expect(valid).toBe(path.join(root, '.benchmark-workspace', 'radix-primitives'));

    expect(() => resolveSafeWorkspaceDir(root, '../escape')).toThrow(/Invalid benchmark slug/);
    expect(() => resolveSafeWorkspaceDir(root, '..')).toThrow(/Invalid benchmark slug/);
    expect(() => resolveSafeWorkspaceDir(root, '/etc/passwd')).toThrow(/Invalid benchmark slug/);
    expect(() => resolveSafeWorkspaceDir(root, 'nested/path')).toThrow(/Invalid benchmark slug/);
  });

  it('clones with depth-1 and records manifest SHA, branch, and timestamp', () => {
    const root = createTempDir();
    const calls: string[][] = [];
    const mockGit: GitRunner = (args) => {
      calls.push(args);
      if (args[0] === 'clone') {
        const dest = args[args.length - 1] as string;
        mkdirSync(path.join(dest, '.git'), { recursive: true });
        return { stdout: '', stderr: '' };
      }
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') {
        return { stdout: 'abc1234567890def1234567890abcdef12345678', stderr: '' };
      }
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') {
        return { stdout: 'main', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    };

    const outcome = cloneBenchmarkRepo(SAMPLE_TARGET, {
      workspaceRoot: root,
      gitRunner: mockGit,
      now: () => '2026-12-06T12:00:00.000Z',
    });

    expect(outcome.entry.status).toBe('cloned');
    expect(outcome.entry.cloneStrategy).toBe('depth-1');
    expect(outcome.entry.commitSha).toBe('abc1234567890def1234567890abcdef12345678');
    expect(outcome.entry.branch).toBe('main');
    expect(calls[0]).toContain('--depth');

    const manifest = readWorkspaceManifest(root);
    expect(manifest.entries['sample-ui']?.commitSha).toBe(
      'abc1234567890def1234567890abcdef12345678',
    );
  });

  it('retries with --filter=blob:none when initial depth-1 clone fails', () => {
    const root = createTempDir();
    let cloneAttempts = 0;
    const mockGit: GitRunner = (args) => {
      if (args[0] === 'clone') {
        cloneAttempts += 1;
        if (cloneAttempts === 1) {
          throw new Error('transient network timeout');
        }
        const dest = args[args.length - 1] as string;
        mkdirSync(path.join(dest, '.git'), { recursive: true });
        return { stdout: '', stderr: '' };
      }
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') {
        return { stdout: 'fedcba9876543210fedcba9876543210fedcba98', stderr: '' };
      }
      return { stdout: 'main', stderr: '' };
    };

    const outcome = cloneBenchmarkRepo(SAMPLE_TARGET, {
      workspaceRoot: root,
      gitRunner: mockGit,
    });

    expect(cloneAttempts).toBe(2);
    expect(outcome.entry.status).toBe('cloned');
    expect(outcome.entry.cloneStrategy).toBe('depth-1-blobless');
    expect(outcome.entry.commitSha).toBe('fedcba9876543210fedcba9876543210fedcba98');
  });

  it('handles already-cloned repositories without re-cloning and records exact error on permanent failure', () => {
    const root = createTempDir();
    const existingDir = resolveSafeWorkspaceDir(root, 'sample-ui');
    mkdirSync(path.join(existingDir, '.git'), { recursive: true });

    const existingOutcome = cloneBenchmarkRepo(SAMPLE_TARGET, {
      workspaceRoot: root,
      gitRunner: (args) => {
        if (args[0] === 'clone') throw new Error('should not clone existing repo');
        if (args[1] === 'HEAD')
          return { stdout: '1111222233334444555566667777888899990000', stderr: '' };
        return { stdout: 'dev', stderr: '' };
      },
    });
    expect(existingOutcome.entry.cloneStrategy).toBe('existing');
    expect(existingOutcome.entry.commitSha).toBe('1111222233334444555566667777888899990000');
    expect(existingOutcome.entry.branch).toBe('dev');

    const failedTarget: OssRepoBenchmarkTarget = {
      ...SAMPLE_TARGET,
      id: 'broken-repo',
      slug: 'broken-repo',
    };
    const failedOutcome = cloneBenchmarkRepo(failedTarget, {
      workspaceRoot: root,
      gitRunner: () => {
        throw new Error('fatal: repository not found');
      },
    });
    expect(failedOutcome.entry.status).toBe('failed');
    expect(failedOutcome.entry.commitSha).toBeNull();
    expect(failedOutcome.entry.error).toContain('fatal: repository not found');
  });

  it('M15b regression: defaultGitRunner prepends hardened non-transport git config flags without blocking HTTPS', () => {
    expect(HARDENED_DOWNLOADER_GIT_ARGS).toEqual([
      '--no-pager',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'core.sshCommand=false',
      '-c',
      'protocol.ext.allow=never',
      '-c',
      'submodule.recurse=false',
    ]);
    expect(HARDENED_DOWNLOADER_GIT_ARGS).not.toContain('protocol.allow=never');

    const root = createTempDir();
    const repoDir = resolveSafeWorkspaceDir(root, 'sample-ui');
    mkdirSync(repoDir, { recursive: true });
    execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], {
      cwd: repoDir,
      stdio: 'ignore',
    });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir, stdio: 'ignore' });
    writeFileSync(path.join(repoDir, 'README.md'), '# Sample\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir, stdio: 'ignore' });

    const markerFile = path.join(repoDir, '.pwned-downloader');
    execFileSync('git', ['config', 'core.fsmonitor', `sh -c 'touch "${markerFile}"'`], {
      cwd: repoDir,
      stdio: 'ignore',
    });

    expect(defaultGitRunner(['config', '--get', 'core.hooksPath'], { cwd: repoDir }).stdout).toBe(
      '/dev/null',
    );
    expect(defaultGitRunner(['config', '--get', 'core.fsmonitor'], { cwd: repoDir }).stdout).toBe(
      'false',
    );
    expect(defaultGitRunner(['config', '--get', 'core.sshCommand'], { cwd: repoDir }).stdout).toBe(
      'false',
    );
    expect(
      defaultGitRunner(['config', '--get', 'protocol.ext.allow'], { cwd: repoDir }).stdout,
    ).toBe('never');
    expect(
      defaultGitRunner(['config', '--get', 'submodule.recurse'], { cwd: repoDir }).stdout,
    ).toBe('false');

    // Run cloneBenchmarkRepo against the existing repo using the real defaultGitRunner
    const outcome = cloneBenchmarkRepo(SAMPLE_TARGET, { workspaceRoot: root });
    expect(outcome.entry.status).toBe('cloned');
    expect(outcome.entry.cloneStrategy).toBe('existing');
    expect(existsSync(markerFile)).toBe(false);
  });
});

describe('license inspector', () => {
  it('classifies MIT, Apache-2.0 (with NOTICE copyright), and BSD-3-Clause as redistributable-knowledge-only', () => {
    const root = createTempDir();

    // MIT repo
    const mitDir = path.join(root, 'mit-repo');
    mkdirSync(mitDir, { recursive: true });
    writeFileSync(
      path.join(mitDir, 'LICENSE'),
      'MIT License\n\nCopyright (c) 2026 Example Org\n\nPermission is hereby granted, free of charge, to any person obtaining a copy...',
    );
    writeFileSync(
      path.join(mitDir, 'package.json'),
      JSON.stringify({ name: 'mit', license: 'MIT' }),
    );
    const mitRes = inspectRepoLicense(SAMPLE_TARGET, mitDir);
    expect(mitRes.spdxId).toBe('MIT');
    expect(mitRes.classification).toBe('redistributable-knowledge-only');
    expect(mitRes.redistributionAllowed).toBe(true);
    expect(mitRes.copyrightNotice).toBe('Copyright (c) 2026 Example Org');
    expect(mitRes.guardRules.allowSourceCodeCopy).toBe(false);
    expect(mitRes.guardRules.allowAbstractKnowledgePublication).toBe(true);

    // Apache-2.0 repo with NOTICE file
    const apacheDir = path.join(root, 'apache-repo');
    mkdirSync(apacheDir, { recursive: true });
    writeFileSync(
      path.join(apacheDir, 'LICENSE'),
      'Apache License\nVersion 2.0, January 2004\nhttp://www.apache.org/licenses/LICENSE-2.0\ncopyright notice that is included in or attached to the work',
    );
    writeFileSync(path.join(apacheDir, 'NOTICE'), 'Copyright 2025 Example Apache Corp\n');
    const apacheRes = inspectRepoLicense(SAMPLE_TARGET, apacheDir);
    expect(apacheRes.spdxId).toBe('Apache-2.0');
    expect(apacheRes.classification).toBe('redistributable-knowledge-only');
    expect(apacheRes.redistributionAllowed).toBe(true);
    expect(apacheRes.copyrightNotice).toBe('Copyright 2025 Example Apache Corp');

    // Unknown / missing license treated strictly as restricted
    const emptyDir = path.join(root, 'empty-repo');
    mkdirSync(emptyDir, { recursive: true });
    const unknownRes = inspectRepoLicense(SAMPLE_TARGET, emptyDir);
    expect(unknownRes.classification).toBe('unknown-restricted');
    expect(unknownRes.redistributionAllowed).toBe(false);

    // GPL license treated as restricted
    expect(detectLicenseFromText('GNU GENERAL PUBLIC LICENSE Version 3')?.permissive).toBe(false);
  });

  it('classifies Toss TDS and LINE Design System as restricted-reference-only with redistributable=false', () => {
    expect(DEFAULT_OSS_BENCHMARKS).toHaveLength(7);
    expect(DEFAULT_RESTRICTED_REFERENCES).toHaveLength(2);

    for (const ref of DEFAULT_RESTRICTED_REFERENCES) {
      const inspected = inspectRestrictedReference(ref);
      expect(inspected.classification).toBe('restricted-reference-only');
      expect(inspected.redistributionAllowed).toBe(false);
      expect(inspected.guardRules.allowSourceCodeCopy).toBe(false);
      expect(inspected.guardRules.allowAssetRedistribution).toBe(false);
      expect(inspected.guardRules.allowAbstractKnowledgePublication).toBe(false);
      expect(inspected.licenseFilesFound).toEqual([]);
    }
  });

  it('parses compound SPDX expressions (AND, OR, WITH, parens) and rejects MIT AND CC-BY-NC-4.0', () => {
    expect(evaluateSpdxExpression('MIT AND CC-BY-NC-4.0')?.permissive).toBe(false);
    expect(evaluateSpdxExpression('(MIT OR Apache-2.0) AND GPL-3.0-only')?.permissive).toBe(false);
    expect(evaluateSpdxExpression('MIT AND (GPL-3.0-only OR CC-BY-NC-4.0)')?.permissive).toBe(
      false,
    );
    expect(evaluateSpdxExpression('GPL-2.0-only WITH Classpath-exception-2.0')?.permissive).toBe(
      false,
    );

    expect(evaluateSpdxExpression('MIT AND Apache-2.0')?.permissive).toBe(true);
    expect(evaluateSpdxExpression('MIT OR GPL-3.0-only')?.permissive).toBe(true);
    expect(evaluateSpdxExpression('Apache-2.0 WITH LLVM-exception')?.permissive).toBe(true);
    expect(evaluateSpdxExpression('MIT AND (BSD-3-Clause OR CC-BY-NC-4.0)')?.permissive).toBe(true);

    // Even when root LICENSE has MIT text, root package.json declaring MIT AND CC-BY-NC-4.0 MUST fail closed
    const root = createTempDir();
    const mixedDir = path.join(root, 'mixed-spdx');
    mkdirSync(mixedDir, { recursive: true });
    writeFileSync(
      path.join(mixedDir, 'LICENSE'),
      'MIT License\n\nCopyright (c) 2026 Mixed Org\n\nPermission is hereby granted, free of charge, without restriction.',
    );
    writeFileSync(
      path.join(mixedDir, 'package.json'),
      JSON.stringify({ name: 'mixed-spdx', license: 'MIT AND CC-BY-NC-4.0' }),
    );
    const mixedRes = inspectRepoLicense(SAMPLE_TARGET, mixedDir);
    expect(mixedRes.classification).toBe('restricted-reference-only');
    expect(mixedRes.redistributionAllowed).toBe(false);
    expect(mixedRes.spdxId).toBe('MIT AND CC-BY-NC-4.0');
  });

  it('inspects all analyzed packages/*/package.json manifests and flags non-permissive sub-packages', () => {
    const root = createTempDir();

    // Monorepo where alphabetical first package is MIT, but a later package is non-permissive
    const monoDir = path.join(root, 'mono-restricted');
    mkdirSync(path.join(monoDir, 'packages', 'aaa-core'), { recursive: true });
    mkdirSync(path.join(monoDir, 'packages', 'zzz-enterprise'), { recursive: true });
    writeFileSync(
      path.join(monoDir, 'LICENSE'),
      'MIT License\n\nCopyright (c) 2026 Mono Org\n\nPermission is hereby granted, free of charge, without restriction.',
    );
    writeFileSync(
      path.join(monoDir, 'package.json'),
      JSON.stringify({ name: 'mono-root', private: true, license: 'MIT' }),
    );
    writeFileSync(
      path.join(monoDir, 'packages', 'aaa-core', 'package.json'),
      JSON.stringify({ name: '@mono/core', license: 'MIT' }),
    );
    writeFileSync(
      path.join(monoDir, 'packages', 'zzz-enterprise', 'package.json'),
      JSON.stringify({ name: '@mono/enterprise', license: 'MIT AND CC-BY-NC-4.0' }),
    );

    const restrictedRes = inspectRepoLicense(SAMPLE_TARGET, monoDir);
    expect(restrictedRes.classification).toBe('restricted-reference-only');
    expect(restrictedRes.redistributionAllowed).toBe(false);
    expect(
      restrictedRes.guardRules.notes.some((n) =>
        n.includes('packages/zzz-enterprise/package.json'),
      ),
    ).toBe(true);

    // Monorepo where all sub-packages are permissive and root LICENSE is verbatim MIT succeeds
    const cleanMonoDir = path.join(root, 'mono-clean');
    mkdirSync(path.join(cleanMonoDir, 'packages', 'aaa-core'), { recursive: true });
    mkdirSync(path.join(cleanMonoDir, 'packages', 'zzz-utils'), { recursive: true });
    writeFileSync(
      path.join(cleanMonoDir, 'LICENSE'),
      `MIT License

Copyright (c) 2026 Clean Mono Org

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`,
    );
    writeFileSync(
      path.join(cleanMonoDir, 'package.json'),
      JSON.stringify({ name: 'clean-root', private: true }),
    );
    writeFileSync(
      path.join(cleanMonoDir, 'packages', 'aaa-core', 'package.json'),
      JSON.stringify({ name: '@clean/core', license: 'MIT' }),
    );
    writeFileSync(
      path.join(cleanMonoDir, 'packages', 'zzz-utils', 'package.json'),
      JSON.stringify({ name: '@clean/utils', license: 'Apache-2.0' }),
    );

    const cleanRes = inspectRepoLicense(SAMPLE_TARGET, cleanMonoDir);
    expect(cleanRes.classification).toBe('redistributable-knowledge-only');
    expect(cleanRes.redistributionAllowed).toBe(true);
  });

  it('triages MIT + Commons Clause, GPL-3.0, split-license, proprietary-pro, credit-metered, clean MIT, and unverified fail-closed', () => {
    // 1. MIT + Commons Clause MUST NOT be classified as permissive MIT!
    const commonsText = `
      MIT License
      Permission is hereby granted, free of charge, without restriction...
      "Commons Clause" License Condition v1.0: The Software itself may not be sold commercially.
    `;
    const detectedCommons = detectLicenseFromText(commonsText);
    expect(detectedCommons?.permissive).toBe(false);
    expect(detectedCommons?.spdxId).toBe('MIT-Commons-Clause');

    const commonsTriage = triageLicenseCompliance({
      name: 'CommonsKit',
      licenseText: commonsText,
      licenseField: 'MIT',
    });
    expect(commonsTriage.category).toBe('commons-clause');
    expect(commonsTriage.redistributionAllowed).toBe(false);
    expect(commonsTriage.commercialSaaSAllowed).toBe(false);
    expect(commonsTriage.selfHostedKitResaleAllowed).toBe(false);

    // 2. Copyleft GPL-3.0
    const gplTriage = triageLicenseCompliance({
      name: 'BlenderScriptKit',
      licenseText: 'GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007',
      licenseField: 'GPL-3.0-only',
    });
    expect(gplTriage.category).toBe('copyleft-gpl');
    expect(gplTriage.redistributionAllowed).toBe(false);

    // 3. Split license (MIT code + restricted sounds/assets/brand)
    const splitText = `
      MIT License
      Code is licensed under MIT, however bundled sounds and brand assets are restricted and all rights reserved.
    `;
    const detectedSplit = detectLicenseFromText(splitText);
    expect(detectedSplit?.permissive).toBe(false);
    const splitTriage = triageLicenseCompliance({
      name: 'SoundUiKit',
      licenseText: splitText,
    });
    expect(splitTriage.category).toBe('split-license');
    expect(splitTriage.redistributionAllowed).toBe(false);
    expect(splitTriage.selfHostedKitResaleAllowed).toBe(false);

    // 4. Proprietary Pro tier
    const proTriage = triageLicenseCompliance({
      name: 'FancyProBlocks',
      readmeText: 'Includes Pro tier blocks — commercial license required for production use.',
    });
    expect(proTriage.category).toBe('proprietary-pro');
    expect(proTriage.redistributionAllowed).toBe(false);

    // 5. Hosted credit-metered dependency
    const creditTriage = triageLicenseCompliance({
      name: 'CloudGenUI',
      pricingNotes: 'Hosted API requires paid credits per generation (credit-metered billing).',
    });
    expect(creditTriage.category).toBe('credit-metered');
    expect(creditTriage.creditDependency).toBe(true);
    expect(creditTriage.redistributionAllowed).toBe(false);

    // 6. Clean MIT with full license text obtained
    const mitTriage = triageLicenseCompliance({
      name: 'CleanPrimitive',
      licenseText:
        'MIT License\nPermission is hereby granted, free of charge, to any person obtaining a copy without restriction.',
      licenseField: 'MIT',
    });
    expect(mitTriage.category).toBe('mit-permissive');
    expect(mitTriage.redistributionAllowed).toBe(true);
    expect(mitTriage.commercialSaaSAllowed).toBe(true);
    expect(mitTriage.selfHostedKitResaleAllowed).toBe(true);
    expect(mitTriage.creditDependency).toBe(false);

    // 7. Missing license full text fails closed as unverified even if licenseField says MIT
    const unverifiedTriage = triageLicenseCompliance({
      name: 'MissingLicenseFileKit',
      licenseField: 'MIT',
    });
    expect(unverifiedTriage.category).toBe('unverified');
    expect(unverifiedTriage.redistributionAllowed).toBe(false);
    expect(unverifiedTriage.warnings.length).toBeGreaterThan(0);

    // Repo inspection with split license text reports split-license-restricted-assets
    const root = createTempDir();
    const splitDir = path.join(root, 'split-repo');
    mkdirSync(splitDir, { recursive: true });
    writeFileSync(path.join(splitDir, 'LICENSE'), splitText);
    const splitRepoRes = inspectRepoLicense(SAMPLE_TARGET, splitDir);
    expect(splitRepoRes.classification).toBe('split-license-restricted-assets');
    expect(splitRepoRes.redistributionAllowed).toBe(false);
  });

  it('H4 regression: fails closed on modified MIT (NON-COMMERCIAL rider) and MIT WITH Commons-Clause', () => {
    // 1. Modified MIT text with NON-COMMERCIAL rider MUST NOT be permissive
    const nonCommercialMitText = `
      MIT License

      Copyright (c) 2026 Restricted Org

      Permission is hereby granted, free of charge, to any person obtaining a copy
      of this software and associated documentation files, for NON-COMMERCIAL use only.
      Commercial use is prohibited.
    `;
    const detectedNc = detectLicenseFromText(nonCommercialMitText);
    expect(detectedNc?.permissive).toBe(false);
    expect(detectedNc?.spdxId).toBe('MIT-NonCommercial');

    const ncTriage = triageLicenseCompliance({
      name: 'NonCommercialMitKit',
      licenseText: nonCommercialMitText,
      licenseField: 'MIT',
    });
    expect(ncTriage.category).toBe('proprietary-pro');
    expect(ncTriage.redistributionAllowed).toBe(false);
    expect(ncTriage.commercialSaaSAllowed).toBe(false);
    expect(ncTriage.selfHostedKitResaleAllowed).toBe(false);
    expect(ncTriage.warnings.some((w) => /non-commercial|commercial/i.test(w))).toBe(true);

    const readmeNcTriage = triageLicenseCompliance({
      name: 'ReadmeNonCommercialKit',
      licenseText:
        'MIT License\nPermission is hereby granted, free of charge, without restriction.',
      readmeText: 'Note: This package is for personal use only; commercial use is prohibited.',
    });
    expect(readmeNcTriage.redistributionAllowed).toBe(false);
    expect(readmeNcTriage.commercialSaaSAllowed).toBe(false);
    expect(readmeNcTriage.selfHostedKitResaleAllowed).toBe(false);

    // 2. SPDX expression MIT WITH Commons-Clause MUST fail closed
    const commonsSpdx = evaluateSpdxExpression('MIT WITH Commons-Clause');
    expect(commonsSpdx?.permissive).toBe(false);
    expect(evaluateSpdxExpression('MIT WITH Non-Commercial')?.permissive).toBe(false);

    // 3. inspectRepoLicense fails closed on BOTH repos
    const root = createTempDir();

    const ncRepoDir = path.join(root, 'mit-non-commercial');
    mkdirSync(ncRepoDir, { recursive: true });
    writeFileSync(path.join(ncRepoDir, 'LICENSE'), nonCommercialMitText);
    writeFileSync(
      path.join(ncRepoDir, 'package.json'),
      JSON.stringify({ name: 'mit-nc', license: 'MIT' }),
    );
    const ncRepoRes = inspectRepoLicense(SAMPLE_TARGET, ncRepoDir);
    expect(ncRepoRes.classification).toBe('restricted-reference-only');
    expect(ncRepoRes.redistributionAllowed).toBe(false);
    expect(ncRepoRes.spdxId).toBe('MIT-NonCommercial');

    const ccRepoDir = path.join(root, 'mit-with-commons-clause');
    mkdirSync(ccRepoDir, { recursive: true });
    writeFileSync(
      path.join(ccRepoDir, 'LICENSE'),
      'MIT License\nPermission is hereby granted, free of charge, without restriction.',
    );
    writeFileSync(
      path.join(ccRepoDir, 'package.json'),
      JSON.stringify({ name: 'mit-cc', license: 'MIT WITH Commons-Clause' }),
    );
    const ccRepoRes = inspectRepoLicense(SAMPLE_TARGET, ccRepoDir);
    expect(ccRepoRes.classification).toBe('restricted-reference-only');
    expect(ccRepoRes.redistributionAllowed).toBe(false);
    expect(ccRepoRes.spdxId).toBe('MIT WITH Commons-Clause');

    const readmeNcDir = path.join(root, 'mit-readme-nc');
    mkdirSync(readmeNcDir, { recursive: true });
    writeFileSync(
      path.join(readmeNcDir, 'LICENSE'),
      'MIT License\nPermission is hereby granted, free of charge, without restriction.',
    );
    writeFileSync(
      path.join(readmeNcDir, 'README.md'),
      '# Kit\nLicensed for non-commercial use only. Commercial use is prohibited.\n',
    );
    const readmeNcRepoRes = inspectRepoLicense(SAMPLE_TARGET, readmeNcDir);
    expect(readmeNcRepoRes.classification).toBe('restricted-reference-only');
    expect(readmeNcRepoRes.redistributionAllowed).toBe(false);
  });

  it('R5 H5 + M12 regression: fails closed on English, Korean, and Japanese commercial/competing/evaluation/redistribution riders while keeping standard MIT/Apache/BSD-3 permissive', () => {
    const root = createTempDir();

    const mitBoilerplate =
      'MIT License\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software, without restriction.\n';
    const riders = [
      'This software may not be used for commercial purposes.',
      'You may not sell or redistribute the components as part of a UI library.',
      'You may not create a competing product using this software.',
      'Use of this library is limited to evaluation purposes.',
      'Licensed for internal use only.',
      'Licensed for academic use only.',
      'Production deployment requires a commercial license.',
      'Hosted usage requires a paid license.',
      'This package cannot be used commercially.',
      'This release excludes commercial use.',
      'Distributed under a source-available license.',
      'Licensed under the Business Source License (BSL-1.1).',
      'Licensed under Elastic License 2.0.',
      'Licensed under the Server Side Public License (SSPL).',
      'Licensed under Functional Source License (FSL-1.1).',
      'Do not redistribute without written approval.',
      '비상업적 용도로만 사용할 수 있습니다.',
      '본 소프트웨어는 상업적 이용 금지 조항이 적용됩니다.',
      '상업적 목적으로 사용할 수 없습니다.',
      '상업적 이용은 금지됩니다.',
      '재배포를 금지합니다.',
      '영리 목적으로 이용할 수 없다.',
      '본 라이선스는 평가 목적으로만 허용됩니다.',
      '무단 재배포 금지.',
      '本ソフトウェアは非商用利用に限られます。',
      '商用利用禁止。',
      '商用目的での利用を禁止します。',
      '商用利用はできません。',
      '営利目的禁止。',
      '営利目的での使用は禁止。',
      '再配布禁止。',
      '再配布は禁止。',
    ];

    for (let i = 0; i < riders.length; i += 1) {
      const rider = riders[i]!;
      const fullText = `${mitBoilerplate}\nAdditional condition: ${rider}\n`;

      const detected = detectLicenseFromText(fullText);
      expect(
        detected?.permissive,
        `Expected detectLicenseFromText permissive=false for: ${rider}`,
      ).toBe(false);

      const triaged = triageLicenseCompliance({
        name: `rider-${i}`,
        licenseField: 'MIT',
        licenseText: fullText,
      });
      expect(triaged.category, `Expected non-permissive category for: ${rider}`).not.toBe(
        'mit-permissive',
      );
      expect(triaged.redistributionAllowed).toBe(false);
      expect(triaged.commercialSaaSAllowed).toBe(false);
      expect(triaged.selfHostedKitResaleAllowed).toBe(false);

      const repoDir = path.join(root, `rider-repo-${i}`);
      mkdirSync(repoDir, { recursive: true });
      writeFileSync(path.join(repoDir, 'LICENSE'), fullText, 'utf8');
      writeFileSync(
        path.join(repoDir, 'package.json'),
        JSON.stringify({ name: `rider-${i}`, license: 'MIT' }),
      );
      const inspected = inspectRepoLicense(SAMPLE_TARGET, repoDir);
      expect(inspected.redistributionAllowed).toBe(false);
      expect(inspected.classification).toBe('restricted-reference-only');
    }

    // Standard verbatim permissive licenses (including Apache-2.0 and BSD-3 endorse clause) MUST remain permissive
    const apacheText =
      'Apache License\nVersion 2.0, January 2004\nhttp://www.apache.org/licenses/LICENSE-2.0\nYou may not use this file except in compliance with the License.\n';
    const bsd3Text =
      'BSD 3-Clause License\nRedistribution and use in source and binary forms, with or without modification, are permitted.\nNeither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.\n';
    expect(detectLicenseFromText(apacheText)?.permissive).toBe(true);
    expect(detectLicenseFromText(bsd3Text)?.permissive).toBe(true);
    expect(
      triageLicenseCompliance({
        name: 'apache-kit',
        licenseField: 'Apache-2.0',
        licenseText: apacheText,
      }).category,
    ).toBe('mit-permissive');
    expect(
      triageLicenseCompliance({
        name: 'bsd3-kit',
        licenseField: 'BSD-3-Clause',
        licenseText: bsd3Text,
      }).category,
    ).toBe('mit-permissive');
  });

  it('R6 H5 regression: fails closed on compound SPDX AND non-permissive, unseen/multilingual riders, extra clauses, and riders past 12,000 chars', () => {
    const fullMit = `MIT License

Copyright (c) 2026 Example Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

    // Verbatim full MIT, BSD-2, BSD-3, ISC, and Apache-2.0 remain permissive
    expect(detectLicenseFromText(fullMit)?.permissive).toBe(true);
    expect(
      detectLicenseFromText(
        `ISC License\n\nCopyright (c) 2026 Example Org\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`,
      )?.permissive,
    ).toBe(true);
    expect(
      detectLicenseFromText(
        `BSD 2-Clause License\n\nCopyright (c) 2026 Example Org\n\nRedistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:\n\n1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.\n\n2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.\n\nTHIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`,
      )?.permissive,
    ).toBe(true);

    // (a) Compound SPDX AND with non-permissive license MUST NEVER become split-license with commercialSaaSAllowed=true
    const compoundCases = [
      'MIT AND BUSL-1.1',
      'MIT AND SSPL-1.0',
      'MIT AND CC-BY-NC-4.0',
      'Apache-2.0 AND FSL-1.1-MIT',
      'MIT AND Custom-Restricted-1.0',
    ];
    for (const spdx of compoundCases) {
      const triaged = triageLicenseCompliance({
        name: `compound-${spdx}`,
        licenseField: spdx,
        licenseText: fullMit,
      });
      expect(triaged.category, `Expected non-split fail-closed category for ${spdx}`).not.toBe(
        'split-license',
      );
      expect(triaged.category, `Expected non-permissive category for ${spdx}`).not.toBe(
        'mit-permissive',
      );
      expect(triaged.redistributionAllowed, `redistributionAllowed for ${spdx}`).toBe(false);
      expect(triaged.commercialSaaSAllowed, `commercialSaaSAllowed for ${spdx}`).toBe(false);
      expect(triaged.selfHostedKitResaleAllowed, `selfHostedKitResaleAllowed for ${spdx}`).toBe(
        false,
      );
    }

    // (b) Specific R6 riders + completely novel unknown extra clauses at start OR end MUST fail closed
    const r6Riders = [
      'The components may not be redistributed as part of a UI kit or component library.',
      'You may not use this Software to build a product that competes with Acme.',
      '상업적 용도로 사용하실 수 없습니다.',
      '商用利用は認めておりません。',
      'Custom clause: Usage is strictly restricted to Tuesday demonstrations by Acme partners.',
    ];
    for (const rider of r6Riders) {
      const appended = `${fullMit}\n\n${rider}\n`;
      const prepended = `${rider}\n\n${fullMit}`;
      for (const variant of [appended, prepended]) {
        const detected = detectLicenseFromText(variant);
        expect(detected?.permissive, `detectLicenseFromText must fail closed for: ${rider}`).toBe(
          false,
        );
        const triaged = triageLicenseCompliance({
          name: 'rider-test',
          licenseField: 'MIT',
          licenseText: variant,
        });
        expect(triaged.category).not.toBe('mit-permissive');
        expect(triaged.redistributionAllowed).toBe(false);
        expect(triaged.commercialSaaSAllowed).toBe(false);
        expect(triaged.selfHostedKitResaleAllowed).toBe(false);
      }
    }

    // Unknown extra clause specifically yields restricted-modified-license classification
    const novelModified = `${fullMit}\n\nAddendum: Distribution requires monthly written approval from Example Legal.\n`;
    const novelDetected = detectLicenseFromText(novelModified);
    expect(novelDetected?.permissive).toBe(false);
    expect(novelDetected?.classificationOverride).toBe('restricted-modified-license');

    const root = createTempDir();
    const novelRepo = path.join(root, 'novel-modified-mit');
    mkdirSync(novelRepo, { recursive: true });
    writeFileSync(path.join(novelRepo, 'LICENSE'), novelModified, 'utf8');
    writeFileSync(
      path.join(novelRepo, 'package.json'),
      JSON.stringify({ name: 'novel', license: 'MIT' }),
    );
    const novelInspected = inspectRepoLicense(SAMPLE_TARGET, novelRepo);
    expect(novelInspected.classification).toBe('restricted-modified-license');
    expect(novelInspected.redistributionAllowed).toBe(false);

    // (c) Riders / Commons Clause / unknown extra clauses AFTER 12,000 characters MUST NOT be ignored
    const padding = `\n${' '.repeat(13000)}\n`;
    const lateCommons = `${fullMit}${padding}"Commons Clause" License Condition v1.0: The Software itself may not be sold.\n`;
    const lateRider = `${fullMit}${padding}You may not use this Software to build a product that competes with Acme.\n`;
    const lateUnknown = `${fullMit}${padding}Extra unseen addendum past 12000 characters restricting distribution.\n`;

    for (const lateText of [lateCommons, lateRider, lateUnknown]) {
      expect(detectLicenseFromText(lateText)?.permissive).toBe(false);
      const triaged = triageLicenseCompliance({
        name: 'late-rider',
        licenseField: 'MIT',
        licenseText: lateText,
      });
      expect(triaged.category).not.toBe('mit-permissive');
      expect(triaged.redistributionAllowed).toBe(false);
      expect(triaged.commercialSaaSAllowed).toBe(false);
      expect(triaged.selfHostedKitResaleAllowed).toBe(false);
    }

    // Late rider past 12,000 chars in README.md inspected by inspectRepoLicense MUST also fail closed
    const lateReadmeRepo = path.join(root, 'late-readme-rider');
    mkdirSync(lateReadmeRepo, { recursive: true });
    writeFileSync(path.join(lateReadmeRepo, 'LICENSE'), fullMit, 'utf8');
    writeFileSync(
      path.join(lateReadmeRepo, 'README.md'),
      `# Kit\n${'Documentation paragraph.\n'.repeat(600)}\n상업적 용도로 사용하실 수 없습니다.\n`,
      'utf8',
    );
    const lateReadmeRes = inspectRepoLicense(SAMPLE_TARGET, lateReadmeRepo);
    expect(lateReadmeRes.redistributionAllowed).toBe(false);
    expect(lateReadmeRes.classification).toBe('restricted-reference-only');
  });

  it('Carbon R6 D1 regression: enforces strict SPDX WITH exception allowlist in evaluateSpdxExpression, triageLicenseCompliance, and inspectRepoLicense', () => {
    // Allowlisted permissive exception remains permissive
    const allowedSpdx = evaluateSpdxExpression('Apache-2.0 WITH LLVM-exception');
    expect(allowedSpdx?.permissive).toBe(true);

    const apacheText =
      'Apache License\nVersion 2.0, January 2004\nhttp://www.apache.org/licenses/\nTERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION\n';
    const mitText = `MIT License

Copyright (c) 2026 Example Org

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
    expect(detectLicenseFromText(mitText)?.permissive).toBe(true);

    const allowedTriage = triageLicenseCompliance({
      name: 'llvm-apache-pkg',
      licenseField: 'Apache-2.0 WITH LLVM-exception',
      licenseText: apacheText,
    });
    expect(allowedTriage.redistributionAllowed).toBe(true);
    expect(allowedTriage.commercialSaaSAllowed).toBe(true);
    expect(allowedTriage.selfHostedKitResaleAllowed).toBe(true);

    // Unlisted WITH exceptions MUST fail closed in all three inspection paths
    const root = createTempDir();
    for (const expr of ['MIT WITH BSL-1.1', 'MIT WITH Evaluation-Only']) {
      const spdx = evaluateSpdxExpression(expr);
      expect(spdx?.permissive, `Expected non-permissive SPDX for ${expr}`).toBe(false);

      const triaged = triageLicenseCompliance({
        name: `triage-${expr}`,
        licenseField: expr,
        licenseText: mitText,
      });
      expect(triaged.redistributionAllowed, `Expected redistribution blocked for ${expr}`).toBe(
        false,
      );
      expect(triaged.commercialSaaSAllowed, `Expected SaaS blocked for ${expr}`).toBe(false);
      expect(triaged.selfHostedKitResaleAllowed, `Expected kit resale blocked for ${expr}`).toBe(
        false,
      );

      const repoDir = path.join(root, expr.replace(/[^a-z0-9]+/gi, '-').toLowerCase());
      mkdirSync(repoDir, { recursive: true });
      writeFileSync(path.join(repoDir, 'LICENSE'), mitText, 'utf8');
      writeFileSync(
        path.join(repoDir, 'package.json'),
        JSON.stringify({ name: 'custom-with-pkg', license: expr }),
        'utf8',
      );
      const repoRes = inspectRepoLicense(SAMPLE_TARGET, repoDir);
      expect(repoRes.classification, `Expected restricted repo classification for ${expr}`).toBe(
        'restricted-reference-only',
      );
      expect(
        repoRes.redistributionAllowed,
        `Expected repo redistribution blocked for ${expr}`,
      ).toBe(false);
    }

    const llvmRepoDir = path.join(root, 'apache-llvm-exception');
    mkdirSync(llvmRepoDir, { recursive: true });
    writeFileSync(path.join(llvmRepoDir, 'LICENSE'), apacheText, 'utf8');
    writeFileSync(
      path.join(llvmRepoDir, 'package.json'),
      JSON.stringify({ name: 'apache-llvm-pkg', license: 'Apache-2.0 WITH LLVM-exception' }),
      'utf8',
    );
    const llvmRepoRes = inspectRepoLicense(SAMPLE_TARGET, llvmRepoDir);
    expect(llvmRepoRes.redistributionAllowed).toBe(true);
  });

  it('M14 M1 regression: fails closed on custom/empty LICENSE, package.json-only MIT, and LICENSE-BUSL', () => {
    const root = createTempDir();
    const canonicalMit = `MIT License

Copyright (c) 2026 Example Org

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

    // 1. Custom "you may not copy" LICENSE + package.json "license": "MIT" MUST fail closed
    const customDir = path.join(root, 'custom-license');
    mkdirSync(customDir, { recursive: true });
    writeFileSync(
      path.join(customDir, 'LICENSE'),
      'Custom Terms: you may not copy or redistribute this code.\n',
      'utf8',
    );
    writeFileSync(
      path.join(customDir, 'package.json'),
      JSON.stringify({ name: 'custom-pkg', license: 'MIT' }),
      'utf8',
    );
    const customRes = inspectRepoLicense(SAMPLE_TARGET, customDir);
    expect(customRes.redistributionAllowed).toBe(false);
    expect(customRes.classification).toBe('unknown-restricted');
    expect(customRes.spdxId).toBe('CUSTOM-UNVERIFIED');

    // 2. Empty LICENSE + package.json "license": "MIT" MUST fail closed
    const emptyLicDir = path.join(root, 'empty-license');
    mkdirSync(emptyLicDir, { recursive: true });
    writeFileSync(path.join(emptyLicDir, 'LICENSE'), '   \n\t  ', 'utf8');
    writeFileSync(
      path.join(emptyLicDir, 'package.json'),
      JSON.stringify({ name: 'empty-pkg', license: 'MIT' }),
      'utf8',
    );
    const emptyLicRes = inspectRepoLicense(SAMPLE_TARGET, emptyLicDir);
    expect(emptyLicRes.redistributionAllowed).toBe(false);
    expect(emptyLicRes.classification).toBe('unknown-restricted');
    expect(emptyLicRes.spdxId).toBe('CUSTOM-UNVERIFIED');

    // 3. package.json-only "MIT" with ZERO license text files MUST fail closed
    const pkgOnlyDir = path.join(root, 'pkg-only-mit');
    mkdirSync(pkgOnlyDir, { recursive: true });
    writeFileSync(
      path.join(pkgOnlyDir, 'package.json'),
      JSON.stringify({ name: 'pkg-only', license: 'MIT' }),
      'utf8',
    );
    const pkgOnlyRes = inspectRepoLicense(SAMPLE_TARGET, pkgOnlyDir);
    expect(pkgOnlyRes.redistributionAllowed).toBe(false);
    expect(pkgOnlyRes.classification).toBe('unknown-restricted');
    expect(pkgOnlyRes.licenseFilesFound).toHaveLength(0);

    // 4. LICENSE-BUSL (even alongside canonical LICENSE-MIT) MUST be discovered and fail closed
    const buslDir = path.join(root, 'busl-repo');
    mkdirSync(buslDir, { recursive: true });
    writeFileSync(path.join(buslDir, 'LICENSE-MIT'), canonicalMit, 'utf8');
    writeFileSync(
      path.join(buslDir, 'LICENSE-BUSL'),
      'Business Source License 1.1\nAdditional Use Grant: Production use requires a commercial license.\n',
      'utf8',
    );
    writeFileSync(
      path.join(buslDir, 'package.json'),
      JSON.stringify({ name: 'busl-pkg', license: 'MIT' }),
      'utf8',
    );
    const buslRes = inspectRepoLicense(SAMPLE_TARGET, buslDir);
    expect(buslRes.licenseFilesFound).toContain('LICENSE-BUSL');
    expect(buslRes.licenseFilesFound).toContain('LICENSE-MIT');
    expect(buslRes.redistributionAllowed).toBe(false);
  });

  it('M15 regression: fails closed on symlinked, dangling, LICENSES/, and nested non-permissive license files while allowing nested canonical MIT', () => {
    const root = createTempDir();
    const canonicalMit = `MIT License

Copyright (c) 2026 Example Org

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
    const buslText =
      'Business Source License 1.1\nAdditional Use Grant: Production use requires a commercial license.\n';

    // 1. Root canonical MIT LICENSE + symlinked LICENSE-BUSL -> redistributionAllowed: false
    const symlinkBuslDir = path.join(root, 'symlink-busl');
    mkdirSync(path.join(symlinkBuslDir, 'legal'), { recursive: true });
    writeFileSync(path.join(symlinkBuslDir, 'LICENSE'), canonicalMit, 'utf8');
    writeFileSync(path.join(symlinkBuslDir, 'legal', 'busl.txt'), buslText, 'utf8');
    symlinkSync(
      path.join(symlinkBuslDir, 'legal', 'busl.txt'),
      path.join(symlinkBuslDir, 'LICENSE-BUSL'),
    );
    const symlinkBuslRes = inspectRepoLicense(SAMPLE_TARGET, symlinkBuslDir);
    expect(symlinkBuslRes.licenseFilesFound).toContain('LICENSE');
    expect(symlinkBuslRes.licenseFilesFound).toContain('LICENSE-BUSL');
    expect(symlinkBuslRes.redistributionAllowed).toBe(false);

    // 2. Root canonical MIT LICENSE + dangling symlink LICENSE-EXTRA -> redistributionAllowed: false
    const danglingDir = path.join(root, 'dangling-symlink');
    mkdirSync(danglingDir, { recursive: true });
    writeFileSync(path.join(danglingDir, 'LICENSE'), canonicalMit, 'utf8');
    symlinkSync(
      path.join(danglingDir, 'does-not-exist.txt'),
      path.join(danglingDir, 'LICENSE-EXTRA'),
    );
    const danglingRes = inspectRepoLicense(SAMPLE_TARGET, danglingDir);
    expect(danglingRes.licenseFilesFound).toContain('LICENSE-EXTRA');
    expect(danglingRes.redistributionAllowed).toBe(false);
    expect(danglingRes.spdxId).toBe('CUSTOM-UNVERIFIED');

    // 3. Root canonical MIT LICENSE + LICENSES/BUSL-1.1.txt -> redistributionAllowed: false
    const licensesDirRepo = path.join(root, 'licenses-dir-busl');
    mkdirSync(path.join(licensesDirRepo, 'LICENSES'), { recursive: true });
    writeFileSync(path.join(licensesDirRepo, 'LICENSE'), canonicalMit, 'utf8');
    writeFileSync(path.join(licensesDirRepo, 'LICENSES', 'BUSL-1.1.txt'), buslText, 'utf8');
    const licensesDirRes = inspectRepoLicense(SAMPLE_TARGET, licensesDirRepo);
    expect(licensesDirRes.licenseFilesFound).toContain('LICENSES/BUSL-1.1.txt');
    expect(licensesDirRes.redistributionAllowed).toBe(false);

    // 4. Root canonical MIT LICENSE + packages/ee/LICENSE with BUSL-1.1 -> redistributionAllowed: false
    const nestedBuslDir = path.join(root, 'nested-ee-busl');
    mkdirSync(path.join(nestedBuslDir, 'packages', 'ee'), { recursive: true });
    writeFileSync(path.join(nestedBuslDir, 'LICENSE'), canonicalMit, 'utf8');
    writeFileSync(path.join(nestedBuslDir, 'packages', 'ee', 'LICENSE'), buslText, 'utf8');
    const nestedBuslRes = inspectRepoLicense(SAMPLE_TARGET, nestedBuslDir);
    expect(nestedBuslRes.licenseFilesFound).toContain('packages/ee/LICENSE');
    expect(nestedBuslRes.redistributionAllowed).toBe(false);

    // 5. Root canonical MIT LICENSE + packages/ui/LICENSE with canonical MIT -> redistributionAllowed: true
    const nestedMitDir = path.join(root, 'nested-ui-mit');
    mkdirSync(path.join(nestedMitDir, 'packages', 'ui'), { recursive: true });
    writeFileSync(path.join(nestedMitDir, 'LICENSE'), canonicalMit, 'utf8');
    writeFileSync(path.join(nestedMitDir, 'packages', 'ui', 'LICENSE'), canonicalMit, 'utf8');
    const nestedMitRes = inspectRepoLicense(SAMPLE_TARGET, nestedMitDir);
    expect(nestedMitRes.licenseFilesFound).toContain('LICENSE');
    expect(nestedMitRes.licenseFilesFound).toContain('packages/ui/LICENSE');
    expect(nestedMitRes.redistributionAllowed).toBe(true);
  });

  it('M15b regression: scans apps/ and registry/ subpackage manifests and fails closed on non-permissive license', () => {
    const root = createTempDir();
    const canonicalMit = `MIT License

Copyright (c) 2026 Example Org

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

    const appsBuslRepo = path.join(root, 'apps-v4-busl');
    mkdirSync(path.join(appsBuslRepo, 'apps', 'v4'), { recursive: true });
    writeFileSync(path.join(appsBuslRepo, 'LICENSE'), canonicalMit, 'utf8');
    writeFileSync(
      path.join(appsBuslRepo, 'package.json'),
      JSON.stringify({ name: 'root-monorepo', private: true, license: 'MIT' }),
      'utf8',
    );
    writeFileSync(
      path.join(appsBuslRepo, 'apps', 'v4', 'package.json'),
      JSON.stringify({ name: '@repo/v4', license: 'BUSL-1.1' }),
      'utf8',
    );

    const appsBuslRes = inspectRepoLicense(SAMPLE_TARGET, appsBuslRepo);
    expect(appsBuslRes.redistributionAllowed).toBe(false);
    expect(appsBuslRes.guardRules.notes.some((n) => n.includes('apps/v4/package.json'))).toBe(true);

    const registryBuslRepo = path.join(root, 'registry-busl');
    mkdirSync(path.join(registryBuslRepo, 'registry', 'pro'), { recursive: true });
    writeFileSync(path.join(registryBuslRepo, 'LICENSE'), canonicalMit, 'utf8');
    writeFileSync(
      path.join(registryBuslRepo, 'registry', 'pro', 'package.json'),
      JSON.stringify({ name: '@repo/registry-pro', license: 'BUSL-1.1' }),
      'utf8',
    );

    const registryBuslRes = inspectRepoLicense(SAMPLE_TARGET, registryBuslRepo);
    expect(registryBuslRes.redistributionAllowed).toBe(false);
    expect(
      registryBuslRes.guardRules.notes.some((n) => n.includes('registry/pro/package.json')),
    ).toBe(true);
  });

  it('M16 Carbon D2 regression: fails closed when packages/ee/package.json is an escaping or dangling symlink alongside canonical MIT LICENSE', () => {
    const root = createTempDir();
    const outsideDir = createTempDir();
    const canonicalMit = `MIT License

Copyright (c) 2026 Example Org

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

    // 1. Escaping symlink packages/ee/package.json -> outside MIT package.json MUST still fail closed
    const outsidePkg = path.join(outsideDir, 'outside-package.json');
    writeFileSync(outsidePkg, JSON.stringify({ name: '@outside/pkg', license: 'MIT' }), 'utf8');

    const escapingRepo = path.join(root, 'escaping-subpkg-manifest');
    mkdirSync(path.join(escapingRepo, 'packages', 'ee'), { recursive: true });
    writeFileSync(path.join(escapingRepo, 'LICENSE'), canonicalMit, 'utf8');
    symlinkSync(outsidePkg, path.join(escapingRepo, 'packages', 'ee', 'package.json'));

    const escapingRes = inspectRepoLicense(SAMPLE_TARGET, escapingRepo);
    expect(escapingRes.redistributionAllowed).toBe(false);
    expect(escapingRes.guardRules.notes.some((n) => n.includes('packages/ee/package.json'))).toBe(
      true,
    );

    // 2. Dangling symlink packages/ee/package.json -> nonexistent target MUST fail closed
    const danglingRepo = path.join(root, 'dangling-subpkg-manifest');
    mkdirSync(path.join(danglingRepo, 'packages', 'ee'), { recursive: true });
    writeFileSync(path.join(danglingRepo, 'LICENSE'), canonicalMit, 'utf8');
    symlinkSync(
      path.join(danglingRepo, 'does-not-exist-package.json'),
      path.join(danglingRepo, 'packages', 'ee', 'package.json'),
    );

    const danglingRes = inspectRepoLicense(SAMPLE_TARGET, danglingRepo);
    expect(danglingRes.redistributionAllowed).toBe(false);
    expect(danglingRes.guardRules.notes.some((n) => n.includes('packages/ee/package.json'))).toBe(
      true,
    );
  });
});

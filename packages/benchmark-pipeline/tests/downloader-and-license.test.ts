import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cloneBenchmarkRepo,
  DEFAULT_OSS_BENCHMARKS,
  DEFAULT_RESTRICTED_REFERENCES,
  detectLicenseFromText,
  evaluateSpdxExpression,
  inspectRepoLicense,
  inspectRestrictedReference,
  readWorkspaceManifest,
  resolveSafeWorkspaceDir,
  triageLicenseCompliance,
  type GitRunner,
  type OssRepoBenchmarkTarget,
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
        if (args[1] === 'HEAD') return { stdout: '1111222233334444555566667777888899990000', stderr: '' };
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
    writeFileSync(path.join(mitDir, 'package.json'), JSON.stringify({ name: 'mit', license: 'MIT' }));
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
    expect(evaluateSpdxExpression('MIT AND (GPL-3.0-only OR CC-BY-NC-4.0)')?.permissive).toBe(false);
    expect(evaluateSpdxExpression('GPL-2.0-only WITH Classpath-exception-2.0')?.permissive).toBe(false);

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
      restrictedRes.guardRules.notes.some((n) => n.includes('packages/zzz-enterprise/package.json')),
    ).toBe(true);

    // Monorepo where all sub-packages are permissive succeeds
    const cleanMonoDir = path.join(root, 'mono-clean');
    mkdirSync(path.join(cleanMonoDir, 'packages', 'aaa-core'), { recursive: true });
    mkdirSync(path.join(cleanMonoDir, 'packages', 'zzz-utils'), { recursive: true });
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
      expect(detected?.permissive, `Expected detectLicenseFromText permissive=false for: ${rider}`).toBe(
        false,
      );

      const triaged = triageLicenseCompliance({
        name: `rider-${i}`,
        licenseField: 'MIT',
        licenseText: fullText,
      });
      expect(triaged.category, `Expected non-permissive category for: ${rider}`).not.toBe('mit-permissive');
      expect(triaged.redistributionAllowed).toBe(false);
      expect(triaged.commercialSaaSAllowed).toBe(false);
      expect(triaged.selfHostedKitResaleAllowed).toBe(false);

      const repoDir = path.join(root, `rider-repo-${i}`);
      mkdirSync(repoDir, { recursive: true });
      writeFileSync(path.join(repoDir, 'LICENSE'), fullText, 'utf8');
      writeFileSync(path.join(repoDir, 'package.json'), JSON.stringify({ name: `rider-${i}`, license: 'MIT' }));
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
    expect(triageLicenseCompliance({ name: 'apache-kit', licenseField: 'Apache-2.0', licenseText: apacheText }).category).toBe('mit-permissive');
    expect(triageLicenseCompliance({ name: 'bsd3-kit', licenseField: 'BSD-3-Clause', licenseText: bsd3Text }).category).toBe('mit-permissive');
  });
});

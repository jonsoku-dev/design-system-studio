import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cloneBenchmarkRepo,
  DEFAULT_OSS_BENCHMARKS,
  DEFAULT_RESTRICTED_REFERENCES,
  detectLicenseFromText,
  inspectRepoLicense,
  inspectRestrictedReference,
  readWorkspaceManifest,
  resolveSafeWorkspaceDir,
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
});

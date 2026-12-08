import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  CloneStrategy,
  OssRepoBenchmarkTarget,
  WorkspaceManifest,
  WorkspaceManifestEntry,
} from './types.js';

export const BENCHMARK_WORKSPACE_DIRNAME = '.benchmark-workspace';
export const WORKSPACE_MANIFEST_FILENAME = 'manifest.json';

const SAFE_SLUG_REGEX = /^[a-z0-9][a-z0-9._-]*$/i;
const SAFE_GIT_URL_REGEX = /^(https:\/\/|git@|file:\/\/)/;

export interface GitCommandResult {
  stdout: string;
  stderr: string;
}

export type GitRunner = (
  args: string[],
  options?: { cwd?: string; timeoutMs?: number },
) => GitCommandResult;

export interface CloneBenchmarkOptions {
  workspaceRoot: string;
  gitRunner?: GitRunner;
  timeoutMs?: number;
  now?: () => string;
  refreshExisting?: boolean;
}

export interface CloneBenchmarkOutcome {
  entry: WorkspaceManifestEntry;
  repoDir: string;
}

export const HARDENED_DOWNLOADER_GIT_ARGS: readonly string[] = [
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
];

export function defaultGitRunner(
  args: string[],
  options?: { cwd?: string; timeoutMs?: number },
): GitCommandResult {
  const stdout = execFileSync('git', [...HARDENED_DOWNLOADER_GIT_ARGS, ...args], {
    cwd: options?.cwd,
    encoding: 'utf8',
    timeout: options?.timeoutMs ?? 180_000,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
    },
  });
  return { stdout: stdout.trim(), stderr: '' };
}

export function getBenchmarkWorkspaceRoot(workspaceRoot: string): string {
  return path.resolve(workspaceRoot, BENCHMARK_WORKSPACE_DIRNAME);
}

export function resolveSafeWorkspaceDir(workspaceRoot: string, slug: string): string {
  if (!SAFE_SLUG_REGEX.test(slug) || slug === '.' || slug === '..' || slug.includes('..')) {
    throw new Error(
      `Invalid benchmark slug "${slug}": must match ${SAFE_SLUG_REGEX.source} without path traversal.`,
    );
  }
  const baseDir = getBenchmarkWorkspaceRoot(workspaceRoot);
  const resolved = path.resolve(baseDir, slug);
  const relative = path.relative(baseDir, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep)) {
    throw new Error(
      `Path containment violation: "${slug}" escapes ${BENCHMARK_WORKSPACE_DIRNAME}.`,
    );
  }
  return resolved;
}

function validateRepoUrl(repoUrl: string): void {
  if (!SAFE_GIT_URL_REGEX.test(repoUrl)) {
    throw new Error(
      `Unsupported git repository URL "${repoUrl}": expected https://, git@, or file://.`,
    );
  }
}

export function readWorkspaceManifest(workspaceRoot: string): WorkspaceManifest {
  const manifestPath = path.join(
    getBenchmarkWorkspaceRoot(workspaceRoot),
    WORKSPACE_MANIFEST_FILENAME,
  );
  if (!existsSync(manifestPath)) {
    return {
      version: '1.0.0',
      updatedAt: new Date().toISOString(),
      entries: {},
    };
  }
  const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as Partial<WorkspaceManifest>;
  return {
    version: typeof raw.version === 'string' ? raw.version : '1.0.0',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    entries: raw.entries && typeof raw.entries === 'object' ? { ...raw.entries } : {},
  };
}

export function writeWorkspaceManifest(workspaceRoot: string, manifest: WorkspaceManifest): string {
  const baseDir = getBenchmarkWorkspaceRoot(workspaceRoot);
  mkdirSync(baseDir, { recursive: true });
  const manifestPath = path.join(baseDir, WORKSPACE_MANIFEST_FILENAME);
  const sortedEntries = Object.fromEntries(
    Object.entries(manifest.entries).sort(([a], [b]) => a.localeCompare(b)),
  );
  const payload: WorkspaceManifest = {
    version: manifest.version,
    updatedAt: manifest.updatedAt,
    entries: sortedEntries,
  };
  writeFileSync(manifestPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return manifestPath;
}

function inspectGitHead(
  repoDir: string,
  gitRunner: GitRunner,
): { commitSha: string; branch: string } {
  const commitSha = gitRunner(['rev-parse', 'HEAD'], { cwd: repoDir }).stdout.trim();
  let branch = 'HEAD';
  try {
    const rev = gitRunner(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoDir }).stdout.trim();
    if (rev) branch = rev;
  } catch {
    branch = 'HEAD';
  }
  return { commitSha, branch };
}

function formatGitError(err: unknown): string {
  if (err && typeof err === 'object') {
    const record = err as { stderr?: unknown; message?: unknown };
    const stderr =
      typeof record.stderr === 'string'
        ? record.stderr.trim()
        : Buffer.isBuffer(record.stderr)
          ? record.stderr.toString('utf8').trim()
          : '';
    if (stderr) return stderr;
    if (typeof record.message === 'string') return record.message.trim();
  }
  return String(err);
}

export function cloneBenchmarkRepo(
  target: OssRepoBenchmarkTarget,
  options: CloneBenchmarkOptions,
): CloneBenchmarkOutcome {
  validateRepoUrl(target.repoUrl);
  const gitRunner = options.gitRunner ?? defaultGitRunner;
  const now = options.now ?? (() => new Date().toISOString());
  const baseDir = getBenchmarkWorkspaceRoot(options.workspaceRoot);
  mkdirSync(baseDir, { recursive: true });
  const repoDir = resolveSafeWorkspaceDir(options.workspaceRoot, target.slug);

  const manifest = readWorkspaceManifest(options.workspaceRoot);
  const timestamp = now();

  if (existsSync(path.join(repoDir, '.git'))) {
    try {
      if (options.refreshExisting) {
        gitRunner(['fetch', '--depth', '1', 'origin'], {
          cwd: repoDir,
          timeoutMs: options.timeoutMs,
        });
        gitRunner(['reset', '--hard', 'FETCH_HEAD'], {
          cwd: repoDir,
          timeoutMs: options.timeoutMs,
        });
      }
      const { commitSha, branch } = inspectGitHead(repoDir, gitRunner);
      const entry: WorkspaceManifestEntry = {
        slug: target.slug,
        id: target.id,
        name: target.name,
        repoUrl: target.repoUrl,
        commitSha,
        branch,
        clonedAt: manifest.entries[target.slug]?.clonedAt ?? timestamp,
        cloneStrategy: 'existing',
        status: 'cloned',
      };
      manifest.entries[target.slug] = entry;
      manifest.updatedAt = timestamp;
      writeWorkspaceManifest(options.workspaceRoot, manifest);
      return { entry, repoDir };
    } catch (err) {
      const entry: WorkspaceManifestEntry = {
        slug: target.slug,
        id: target.id,
        name: target.name,
        repoUrl: target.repoUrl,
        commitSha: null,
        branch: null,
        clonedAt: timestamp,
        cloneStrategy: 'failed',
        status: 'failed',
        error: `Existing repository inspection failed: ${formatGitError(err)}`,
      };
      manifest.entries[target.slug] = entry;
      manifest.updatedAt = timestamp;
      writeWorkspaceManifest(options.workspaceRoot, manifest);
      return { entry, repoDir };
    }
  }

  // Clean up any partial non-git leftover directory strictly inside .benchmark-workspace/<slug>
  if (existsSync(repoDir)) {
    rmSync(repoDir, { recursive: true, force: true });
  }

  const attempts: Array<{ strategy: CloneStrategy; args: string[] }> = [
    {
      strategy: 'depth-1',
      args: ['clone', '--depth', '1', '--single-branch', target.repoUrl, repoDir],
    },
    {
      strategy: 'depth-1-blobless',
      args: [
        'clone',
        '--depth',
        '1',
        '--filter=blob:none',
        '--single-branch',
        target.repoUrl,
        repoDir,
      ],
    },
  ];

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      gitRunner(attempt.args, { cwd: baseDir, timeoutMs: options.timeoutMs });
      const { commitSha, branch } = inspectGitHead(repoDir, gitRunner);
      const entry: WorkspaceManifestEntry = {
        slug: target.slug,
        id: target.id,
        name: target.name,
        repoUrl: target.repoUrl,
        commitSha,
        branch,
        clonedAt: timestamp,
        cloneStrategy: attempt.strategy,
        status: 'cloned',
      };
      manifest.entries[target.slug] = entry;
      manifest.updatedAt = timestamp;
      writeWorkspaceManifest(options.workspaceRoot, manifest);
      return { entry, repoDir };
    } catch (err) {
      errors.push(`[${attempt.strategy}] ${formatGitError(err)}`);
      if (existsSync(repoDir)) {
        rmSync(repoDir, { recursive: true, force: true });
      }
    }
  }

  const failedEntry: WorkspaceManifestEntry = {
    slug: target.slug,
    id: target.id,
    name: target.name,
    repoUrl: target.repoUrl,
    commitSha: null,
    branch: null,
    clonedAt: timestamp,
    cloneStrategy: 'failed',
    status: 'failed',
    error: errors.join(' | '),
  };
  manifest.entries[target.slug] = failedEntry;
  manifest.updatedAt = timestamp;
  writeWorkspaceManifest(options.workspaceRoot, manifest);
  return { entry: failedEntry, repoDir };
}

export function cloneBenchmarks(
  targets: readonly OssRepoBenchmarkTarget[],
  options: CloneBenchmarkOptions,
): CloneBenchmarkOutcome[] {
  const outcomes: CloneBenchmarkOutcome[] = [];
  for (const target of targets) {
    outcomes.push(cloneBenchmarkRepo(target, options));
  }
  return outcomes;
}

import { chmodSync, existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export interface StudioStartOptions {
  host?: string;
  port?: number;
  workspaceRoot: string;
  projectDir?: string;
  stateDir?: string;
  knowledgeDir?: string;
  operatorSecret?: string;
}

export interface StudioServerHandle {
  url: string;
  port: number;
  host: string;
  operatorSecret?: string;
  close: () => Promise<void>;
  getStateSummary: () => Record<string, unknown>;
}

export interface StudioModule {
  startStudioServer?: (options: StudioStartOptions) => Promise<StudioServerHandle>;
}

export type StudioModuleLoader = () => Promise<StudioModule | null>;

export interface ResolvedRuntimePaths {
  runtimeDir: string;
  workspaceRoot: string;
  knowledgeDir: string;
  graphPath: string;
  stateDir: string;
  usingPluginRootTempFallback: boolean;
  ownedTempDirs?: string[];
  warnings: string[];
}

export interface ResolveRuntimePathsOptions {
  workspaceRoot?: string;
  knowledgeDir?: string;
  stateDir?: string;
  cwd?: string;
  runtimeDir?: string;
  env?: NodeJS.ProcessEnv;
}

function getDefaultRuntimeDir(): string {
  return path.dirname(fileURLToPath(import.meta.url));
}

function canonicalIfExists(dir: string): string {
  const resolved = path.resolve(dir);
  try {
    return existsSync(resolved) ? realpathSync(resolved) : resolved;
  } catch {
    return resolved;
  }
}

export function isPluginInstallDirectory(candidateDir: string, runtimeDir: string): boolean {
  const resolvedCandidate = canonicalIfExists(candidateDir);
  const resolvedRuntime = canonicalIfExists(runtimeDir);
  const runtimeParent = path.resolve(resolvedRuntime, '..');

  if (
    existsSync(path.join(resolvedCandidate, '.codex-plugin', 'plugin.json')) ||
    existsSync(path.join(resolvedCandidate, '.claude-plugin', 'plugin.json'))
  ) {
    return true;
  }

  // Extracted plugin layout: <pluginRoot>/runtime/{mcp-server,cli,studio-server}.mjs
  // Avoid false positives when running from monorepo source (<repo>/packages/mcp-server).
  const isMonorepoMcpPkg = existsSync(path.join(resolvedCandidate, 'src', 'runtime-paths.ts'));
  if (
    !isMonorepoMcpPkg &&
    (resolvedCandidate === resolvedRuntime || resolvedCandidate === runtimeParent)
  ) {
    return true;
  }

  return false;
}

function findNearestUserWorkspaceRoot(startDir: string, runtimeDir: string): string | null {
  if (isPluginInstallDirectory(startDir, runtimeDir)) {
    return null;
  }
  let current = path.resolve(startDir);
  for (let depth = 0; depth < 8; depth += 1) {
    if (isPluginInstallDirectory(current, runtimeDir)) {
      return null;
    }
    const hasGraph = existsSync(path.join(current, 'graph', 'project-graph.json'));
    const hasWorkspaceYaml = existsSync(path.join(current, 'pnpm-workspace.yaml'));
    const hasGit = existsSync(path.join(current, '.git'));
    const hasStudioConfig = existsSync(path.join(current, '.dss-studio.json'));
    if (hasGraph || hasWorkspaceYaml || hasGit || hasStudioConfig) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function findKnowledgeDir(candidates: string[]): string {
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (existsSync(path.join(resolved, 'catalog.json'))) {
      return resolved;
    }
  }
  return path.resolve(candidates[0] ?? path.join(process.cwd(), 'knowledge', 'v1.0.0'));
}

const OWNED_TEMP_SANDBOXES = new Set<string>();
let tempSandboxExitHookRegistered = false;

function isOwnedTempSandboxPath(dir: string): boolean {
  const resolvedTmp = path.resolve(os.tmpdir());
  const resolvedDir = path.resolve(dir);
  const rel = path.relative(resolvedTmp, resolvedDir);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return false;
  }
  return path.basename(resolvedDir).startsWith('dss-mcp-session-');
}

export function cleanupIsolatedTempSandbox(dir: string | undefined): void {
  if (!dir) return;
  const resolved = path.resolve(dir);
  if (!OWNED_TEMP_SANDBOXES.has(resolved)) return;
  OWNED_TEMP_SANDBOXES.delete(resolved);
  if (!isOwnedTempSandboxPath(resolved)) return;
  try {
    rmSync(resolved, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup of process-owned temp fallback directory
  }
}

function ensureTempSandboxExitCleanup(): void {
  if (tempSandboxExitHookRegistered) return;
  tempSandboxExitHookRegistered = true;
  process.once('exit', () => {
    for (const dir of [...OWNED_TEMP_SANDBOXES]) {
      cleanupIsolatedTempSandbox(dir);
    }
  });
}

function createIsolatedTempSandbox(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dss-mcp-session-'));
  try {
    chmodSync(dir, 0o700);
  } catch {
    // Best-effort POSIX permissions
  }
  OWNED_TEMP_SANDBOXES.add(path.resolve(dir));
  ensureTempSandboxExitCleanup();
  return dir;
}

export function resolveRuntimePaths(
  options: ResolveRuntimePathsOptions = {},
): ResolvedRuntimePaths {
  const env = options.env ?? process.env;
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const runtimeDir = path.resolve(options.runtimeDir ?? getDefaultRuntimeDir());
  const warnings: string[] = [];

  const envWorkspaceKeys = [
    'DSS_WORKSPACE',
    'CODEX_WORKSPACE_DIR',
    'CLAUDE_PROJECT_DIR',
    'INIT_CWD',
  ] as const;

  const findEnvWorkspace = (): { key: string; dir: string } | null => {
    for (const key of envWorkspaceKeys) {
      const raw = env[key]?.trim();
      if (!raw) continue;
      const resolved = path.resolve(raw);
      if (!isPluginInstallDirectory(resolved, runtimeDir)) {
        return { key, dir: resolved };
      }
    }
    return null;
  };

  // H9: Strictly separate user workspace root from plugin install directory.
  // Never let workspaceRoot or stateDir resolve to a plugin install root.
  const cwdIsPluginRoot = isPluginInstallDirectory(cwd, runtimeDir);
  let workspaceRoot: string;
  let usingPluginRootTempFallback = false;
  const ownedTempDirs: string[] = [];

  if (options.workspaceRoot) {
    const explicitWs = path.resolve(options.workspaceRoot);
    if (isPluginInstallDirectory(explicitWs, runtimeDir)) {
      const fallbackEnv = findEnvWorkspace();
      if (fallbackEnv) {
        workspaceRoot = fallbackEnv.dir;
        warnings.push(
          `workspaceRoot cannot be the plugin install directory; redirected to ${fallbackEnv.key} ("${workspaceRoot}").`,
        );
      } else {
        workspaceRoot = createIsolatedTempSandbox();
        ownedTempDirs.push(workspaceRoot);
        usingPluginRootTempFallback = true;
        warnings.push(
          `workspaceRoot cannot be the plugin install directory; using isolated temp sandbox "${workspaceRoot}". Set DSS_WORKSPACE (or --workspace) to your project directory.`,
        );
      }
    } else {
      workspaceRoot = explicitWs;
    }
  } else if (
    env['DSS_WORKSPACE']?.trim() &&
    !isPluginInstallDirectory(env['DSS_WORKSPACE'].trim(), runtimeDir)
  ) {
    workspaceRoot = path.resolve(env['DSS_WORKSPACE'].trim());
  } else if (cwdIsPluginRoot) {
    const fallbackEnv = findEnvWorkspace();
    if (fallbackEnv) {
      workspaceRoot = fallbackEnv.dir;
      warnings.push(
        `cwd is the plugin install directory; resolved workspaceRoot from ${fallbackEnv.key} to avoid writing into plugin root.`,
      );
    } else {
      workspaceRoot = createIsolatedTempSandbox();
      ownedTempDirs.push(workspaceRoot);
      usingPluginRootTempFallback = true;
      warnings.push(
        `cwd is the plugin install directory; workspaceRoot cannot be the plugin install directory. Using isolated temp sandbox "${workspaceRoot}". Set DSS_WORKSPACE (or --workspace) to your project directory.`,
      );
    }
  } else {
    workspaceRoot = path.resolve(findNearestUserWorkspaceRoot(cwd, runtimeDir) ?? cwd);
  }

  const knowledgeCandidates: string[] = [];
  if (options.knowledgeDir) knowledgeCandidates.push(options.knowledgeDir);
  if (env['DSS_KNOWLEDGE_DIR']) knowledgeCandidates.push(env['DSS_KNOWLEDGE_DIR']);
  // Bundled plugin layout: runtime/mcp-server.mjs alongside runtime/knowledge/v1.0.0 or ../knowledge/v1.0.0
  knowledgeCandidates.push(
    path.join(runtimeDir, 'knowledge', 'v1.0.0'),
    path.join(runtimeDir, '..', 'knowledge', 'v1.0.0'),
    path.join(workspaceRoot, 'knowledge', 'v1.0.0'),
    path.join(cwd, 'knowledge', 'v1.0.0'),
  );

  const knowledgeDir = findKnowledgeDir(knowledgeCandidates);

  const graphCandidates = [
    path.join(workspaceRoot, 'graph', 'project-graph.json'),
    path.join(runtimeDir, 'graph', 'project-graph.json'),
    path.join(runtimeDir, '..', 'graph', 'project-graph.json'),
    ...(cwdIsPluginRoot ? [] : [path.join(cwd, 'graph', 'project-graph.json')]),
  ];
  const graphPath =
    graphCandidates.find((candidate) => existsSync(candidate)) ??
    path.join(workspaceRoot, 'graph', 'project-graph.json');

  const candidateStateDir = path.resolve(
    options.stateDir ?? env['DSS_STATE_DIR'] ?? path.join(workspaceRoot, '.dss'),
  );
  let stateDir: string;
  if (isPluginInstallDirectory(candidateStateDir, runtimeDir)) {
    let stateSandbox = workspaceRoot;
    if (!usingPluginRootTempFallback) {
      stateSandbox = createIsolatedTempSandbox();
      ownedTempDirs.push(stateSandbox);
    }
    stateDir = path.join(stateSandbox, '.dss');
  } else {
    stateDir = candidateStateDir;
  }

  return {
    runtimeDir,
    workspaceRoot,
    knowledgeDir,
    graphPath,
    stateDir,
    usingPluginRootTempFallback,
    ownedTempDirs,
    warnings,
  };
}

export async function loadStudioModule(runtimeDir?: string): Promise<StudioModule | null> {
  const baseDir = path.resolve(runtimeDir ?? getDefaultRuntimeDir());

  // 1. Prefer bundled sibling studio-server.mjs when running from extracted plugin archive
  const siblingCandidates = [
    path.join(baseDir, 'studio-server.mjs'),
    path.join(baseDir, 'studio-server.js'),
  ];
  for (const candidate of siblingCandidates) {
    if (existsSync(candidate)) {
      try {
        const mod = (await import(pathToFileURL(candidate).href)) as StudioModule;
        if (typeof mod?.startStudioServer === 'function') {
          return mod;
        }
      } catch {
        // Continue to workspace package resolution
      }
    }
  }

  // 2. Try dynamic import of @dss/studio-app workspace package
  try {
    const pkgName = '@dss/studio-app';
    const mod = (await import(pkgName)) as StudioModule;
    if (mod && typeof mod.startStudioServer === 'function') {
      return mod;
    }
    return mod ?? null;
  } catch {
    return null;
  }
}

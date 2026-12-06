import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export interface StudioStartOptions {
  host?: string;
  port?: number;
  workspaceRoot: string;
  projectDir?: string;
  knowledgeDir?: string;
}

export interface StudioServerHandle {
  url: string;
  port: number;
  host: string;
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

function findNearestUserWorkspaceRoot(startDir: string): string | null {
  let current = path.resolve(startDir);
  for (let depth = 0; depth < 8; depth += 1) {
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

export function resolveRuntimePaths(options: ResolveRuntimePathsOptions = {}): ResolvedRuntimePaths {
  const env = options.env ?? process.env;
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const runtimeDir = path.resolve(options.runtimeDir ?? getDefaultRuntimeDir());

  // Strictly separate user workspace root from pluginRuntimeDir:
  // never fall back to runtimeDir or match bundled runtime/knowledge/v1.0.0 as a user workspace.
  const workspaceRoot = path.resolve(
    options.workspaceRoot ??
      env['DSS_WORKSPACE'] ??
      findNearestUserWorkspaceRoot(cwd) ??
      cwd,
  );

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
    path.join(cwd, 'graph', 'project-graph.json'),
  ];
  const graphPath =
    graphCandidates.find((candidate) => existsSync(candidate)) ??
    path.join(workspaceRoot, 'graph', 'project-graph.json');

  const stateDir = path.resolve(
    options.stateDir ??
      env['DSS_STATE_DIR'] ??
      path.join(workspaceRoot, '.dss'),
  );

  return {
    runtimeDir,
    workspaceRoot,
    knowledgeDir,
    graphPath,
    stateDir,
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

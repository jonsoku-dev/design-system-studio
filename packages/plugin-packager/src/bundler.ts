import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateDeterministicPluginIconPng } from './png-icon.js';
import type {
  BundledRuntimeArtifact,
  BundleRuntimeOptions,
  BundleRuntimeResult,
} from './types.js';

interface EsbuildOutputFile {
  path: string;
  contents: Uint8Array;
  text: string;
}

interface EsbuildBuildResult {
  outputFiles?: EsbuildOutputFile[];
}

interface EsbuildModule {
  version: string;
  build: (options: Record<string, unknown>) => Promise<EsbuildBuildResult>;
}

const RUNTIME_TARGETS: ReadonlyArray<{
  relativePath: string;
  entryPoint: string;
  external: string[];
}> = [
  {
    relativePath: 'runtime/mcp-server.mjs',
    entryPoint: 'packages/mcp-server/src/mcp-entry.ts',
    external: ['@dss/studio-app'],
  },
  {
    relativePath: 'runtime/cli.mjs',
    entryPoint: 'packages/mcp-server/src/cli-entry.ts',
    external: ['@dss/studio-app'],
  },
  {
    relativePath: 'runtime/studio-server.mjs',
    entryPoint: 'packages/studio-app/src/index.ts',
    external: [],
  },
];

const WORKSPACE_PACKAGE_ALIASES: ReadonlyArray<[string, string]> = [
  ['@dss/core-graph', 'packages/core-graph/src/index.ts'],
  ['@dss/benchmark-pipeline', 'packages/benchmark-pipeline/src/index.ts'],
  ['@dss/design-intelligence', 'packages/design-intelligence/src/index.ts'],
  ['@dss/integrations', 'packages/integrations/src/index.ts'],
  ['@dss/self-improvement', 'packages/self-improvement/src/index.ts'],
  ['@dss/studio-app', 'packages/studio-app/src/index.ts'],
  ['@dss/mcp-server', 'packages/mcp-server/src/index.ts'],
];

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export async function loadWorkspaceEsbuild(workspaceRoot: string): Promise<EsbuildModule> {
  const rootPkgPath = path.join(path.resolve(workspaceRoot), 'package.json');
  if (!existsSync(rootPkgPath)) {
    throw new Error(`Workspace package.json not found at ${rootPkgPath}`);
  }
  const req = createRequire(rootPkgPath);
  const resolved = req.resolve('esbuild');
  const mod = (await import(pathToFileURL(resolved).href)) as EsbuildModule & {
    default?: EsbuildModule;
  };
  const api = typeof mod.build === 'function' ? mod : mod.default;
  if (!api || typeof api.build !== 'function') {
    throw new Error(`Resolved esbuild module at ${resolved} does not expose build().`);
  }
  return api;
}

function assertZeroMachinePaths(bundleText: string, relativePath: string): void {
  const forbiddenPatterns: ReadonlyArray<{ label: string; regex: RegExp }> = [
    { label: 'macOS /Users/ path', regex: /\/Users\/[^\s"'`)]+/ },
    { label: 'Linux /home/ path', regex: /\/home\/[^\s"'`)]+/ },
    { label: 'macOS /private/var/ path', regex: /\/private\/var\/[^\s"'`)]+/ },
    { label: 'macOS /private/tmp/ path', regex: /\/private\/tmp\/[^\s"'`)]+/ },
    { label: 'macOS /Volumes/ path', regex: /\/Volumes\/[^\s"'`)]+/ },
    { label: 'Windows C:\\Users path', regex: /[cC]:\\{1,2}[uU]sers\\{1,2}[^\s"'`)]+/ },
    { label: 'Windows c:/users path', regex: /[cC]:\/[uU]sers\/[^\s"'`)]+/ },
  ];
  for (const check of forbiddenPatterns) {
    const match = check.regex.exec(bundleText);
    if (match) {
      throw new Error(
        `Bundled artifact "${relativePath}" leaked ${check.label}: "${match[0]}"`,
      );
    }
  }
}

/**
 * Bundles the 3 self-contained ESM Node>=20 runtime entrypoints:
 * - runtime/mcp-server.mjs
 * - runtime/cli.mjs
 * - runtime/studio-server.mjs
 */
export async function bundlePluginRuntimes(
  options: BundleRuntimeOptions,
): Promise<BundleRuntimeResult> {
  const workspaceRoot = path.resolve(options.workspaceRoot);
  const esbuild = await loadWorkspaceEsbuild(workspaceRoot);

  const artifacts: BundledRuntimeArtifact[] = [];

  for (const target of RUNTIME_TARGETS) {
    const entryAbs = path.join(workspaceRoot, target.entryPoint);
    if (!existsSync(entryAbs)) {
      throw new Error(`Missing runtime entrypoint: ${target.entryPoint}`);
    }

    const aliasMap: Record<string, string> = {};
    for (const [pkgName, relTarget] of WORKSPACE_PACKAGE_ALIASES) {
      if (!target.external.includes(pkgName)) {
        aliasMap[pkgName] = path.join(workspaceRoot, relTarget);
      }
    }

    const result = await esbuild.build({
      absWorkingDir: workspaceRoot,
      entryPoints: [target.entryPoint],
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      write: false,
      sourcemap: false,
      minify: false,
      keepNames: true,
      legalComments: 'none',
      logLevel: 'silent',
      external: target.external,
      alias: aliasMap,
      outfile: target.relativePath,
    });

    const outFile = result.outputFiles?.[0];
    if (!outFile) {
      throw new Error(`esbuild produced no output for ${target.relativePath}`);
    }

    const content = Buffer.from(outFile.contents);
    const text = content.toString('utf8');
    assertZeroMachinePaths(text, target.relativePath);

    if (options.outDir) {
      const destPath = path.join(path.resolve(options.outDir), target.relativePath);
      mkdirSync(path.dirname(destPath), { recursive: true });
      writeFileSync(destPath, content);
    }

    artifacts.push({
      relativePath: target.relativePath,
      entryPoint: target.entryPoint,
      content,
      sizeBytes: content.length,
      sha256: sha256Hex(content),
    });
  }

  return {
    artifacts,
    esbuildVersion: esbuild.version,
  };
}

/**
 * Generates and writes deterministic 512x512 PNG icons into plugins/claude and plugins/codex.
 */
export function writeDeterministicPluginIcons(workspaceRoot: string): {
  claudeIconPath: string;
  codexIconPath: string;
  claudeSha256: string;
  codexSha256: string;
} {
  const root = path.resolve(workspaceRoot);
  const claudeIconPath = path.join(root, 'plugins', 'claude', '.claude-plugin', 'icon.png');
  const codexIconPath = path.join(root, 'plugins', 'codex', '.codex-plugin', 'icon.png');

  const claudeBuf = generateDeterministicPluginIconPng({ size: 512, accent: 'claude' });
  const codexBuf = generateDeterministicPluginIconPng({ size: 512, accent: 'codex' });

  mkdirSync(path.dirname(claudeIconPath), { recursive: true });
  mkdirSync(path.dirname(codexIconPath), { recursive: true });
  writeFileSync(claudeIconPath, claudeBuf);
  writeFileSync(codexIconPath, codexBuf);

  return {
    claudeIconPath,
    codexIconPath,
    claudeSha256: sha256Hex(claudeBuf),
    codexSha256: sha256Hex(codexBuf),
  };
}

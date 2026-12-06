import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const helperDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(helperDir, '..', '..', '..');
const packagesDir = path.join(repoRoot, 'packages');

const builtFallbackCache = new Map<string, string>();
let tempBuildDir: string | null = null;

function getTempBuildDir(): string {
  if (!tempBuildDir) {
    tempBuildDir = mkdtempSync(path.join(os.tmpdir(), 'dss-mcp-cold-entry-'));
    process.once('exit', () => {
      if (tempBuildDir) {
        try {
          rmSync(tempBuildDir, { recursive: true, force: true });
        } catch {
          // Best-effort cleanup
        }
      }
    });
  }
  return tempBuildDir;
}

/**
 * L9 Cold Fresh-Clone Resilience:
 * Returns prebuilt `dist/<entry>.js` when available, or bundles `src/<entry>.ts`
 * into an isolated temp `.mjs` via root esbuild when running Vitest before `pnpm run build`.
 */
export function resolveBuiltOrBundledEntry(entryName: 'cli-entry' | 'mcp-entry'): string {
  const distPath = path.resolve(helperDir, '..', 'dist', `${entryName}.js`);
  if (existsSync(distPath)) {
    return distPath;
  }
  const cached = builtFallbackCache.get(entryName);
  if (cached && existsSync(cached)) {
    return cached;
  }

  const requireFromRoot = createRequire(path.join(repoRoot, 'package.json'));
  const esbuild = requireFromRoot('esbuild') as {
    buildSync: (opts: Record<string, unknown>) => void;
  };

  const aliasRecord: Record<string, string> = {};
  for (const dirName of readdirSync(packagesDir)) {
    const full = path.join(packagesDir, dirName);
    if (statSync(full).isDirectory() && dirName !== 'studio-app') {
      const idx = path.join(full, 'src', 'index.ts');
      if (existsSync(idx)) {
        aliasRecord[`@dss/${dirName}`] = idx;
      }
    }
  }

  const outFile = path.join(getTempBuildDir(), `${entryName}.mjs`);
  const srcEntry = path.resolve(helperDir, '..', 'src', `${entryName}.ts`);

  esbuild.buildSync({
    entryPoints: [srcEntry],
    outfile: outFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['@dss/studio-app'],
    alias: aliasRecord,
  });

  builtFallbackCache.set(entryName, outFile);
  return outFile;
}

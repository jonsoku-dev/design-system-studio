import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const packagesDir = path.join(rootDir, 'packages');

const packageAliases: Record<string, string> = {};
for (const entry of readdirSync(packagesDir).sort()) {
  const fullPath = path.join(packagesDir, entry);
  if (statSync(fullPath).isDirectory()) {
    packageAliases[`@dss/${entry}`] = path.join(fullPath, 'src', 'index.ts');
  }
}

// Git hooks in a linked worktree set GIT_DIR, which would point the tests' Git commands at this repository.
for (const name of execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' })
  .trim()
  .split('\n')) {
  delete process.env[name];
}

export default defineConfig({
  resolve: {
    alias: packageAliases,
  },
  test: {
    include: ['packages/*/tests/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
    environment: 'node',
  },
});

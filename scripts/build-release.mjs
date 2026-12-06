#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReleaseArtifacts } from '../packages/plugin-packager/dist/index.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = '1.0.0';
const outputDir = path.join(rootDir, 'dist', 'releases', `v${version}`);
const docsReleaseDir = path.join(rootDir, 'docs', 'release', `v${version}`);

const result = await buildReleaseArtifacts({
  workspaceRoot: rootDir,
  version,
  outputDir,
  docsReleaseDir,
  syncPluginIcons: true,
  verifyReproducibility: true,
});

const { claude, codex } = result.manifest.archives;
console.log(`[release:build] Design System Studio v${result.manifest.version} packaged cleanly.`);
console.log(`  - Claude: ${claude.relativePath} (${claude.sizeBytes} bytes, ${claude.fileCount} files)`);
console.log(`    SHA-256: ${claude.sha256} (reproducible=${claude.reproducibleMatch}, leaks=${claude.leakScan.violations.length})`);
console.log(`  - Codex:  ${codex.relativePath} (${codex.sizeBytes} bytes, ${codex.fileCount} files)`);
console.log(`    SHA-256: ${codex.sha256} (reproducible=${codex.reproducibleMatch}, leaks=${codex.leakScan.violations.length})`);
console.log(`  - Tracked metadata mirrored to: docs/release/v${version}/`);

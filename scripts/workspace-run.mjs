#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packagesDir = path.join(rootDir, 'packages');
const scriptName = process.argv[2];

if (!scriptName) {
  console.error('Usage: node scripts/workspace-run.mjs <script-name>');
  process.exit(1);
}

/**
 * @typedef {{ name: string; dir: string; scripts: Record<string, string>; localDeps: string[] }} WorkspacePackage
 */

/** @returns {WorkspacePackage[]} */
function discoverPackages() {
  if (!existsSync(packagesDir)) {
    return [];
  }
  const entries = readdirSync(packagesDir).sort();
  /** @type {WorkspacePackage[]} */
  const discovered = [];
  for (const entry of entries) {
    const dir = path.join(packagesDir, entry);
    if (!statSync(dir).isDirectory()) continue;
    const pkgJsonPath = path.join(dir, 'package.json');
    if (!existsSync(pkgJsonPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
    const allDeps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
      ...(pkg.peerDependencies ?? {}),
    };
    const localDeps = Object.keys(allDeps)
      .filter((dep) => dep.startsWith('@dss/'))
      .sort();
    discovered.push({
      name: pkg.name,
      dir,
      scripts: pkg.scripts ?? {},
      localDeps,
    });
  }
  return discovered;
}

/**
 * Deterministic Kahn topological sort with alphabetical tie-breaking.
 * @param {WorkspacePackage[]} packages
 * @returns {WorkspacePackage[]}
 */
function topoSort(packages) {
  const byName = new Map(packages.map((p) => [p.name, p]));
  /** @type {Map<string, number>} */
  const inDegree = new Map();
  /** @type {Map<string, string[]>} */
  const dependents = new Map();

  for (const pkg of packages) {
    inDegree.set(pkg.name, 0);
    dependents.set(pkg.name, []);
  }

  for (const pkg of packages) {
    for (const dep of pkg.localDeps) {
      if (!byName.has(dep)) continue;
      inDegree.set(pkg.name, (inDegree.get(pkg.name) ?? 0) + 1);
      dependents.get(dep)?.push(pkg.name);
    }
  }

  const ready = [...inDegree.entries()]
    .filter(([, deg]) => deg === 0)
    .map(([name]) => name)
    .sort();

  /** @type {WorkspacePackage[]} */
  const ordered = [];
  while (ready.length > 0) {
    const current = ready.shift();
    if (!current) break;
    const pkg = byName.get(current);
    if (pkg) ordered.push(pkg);

    const nextDeps = (dependents.get(current) ?? []).sort();
    for (const depName of nextDeps) {
      const nextDeg = (inDegree.get(depName) ?? 1) - 1;
      inDegree.set(depName, nextDeg);
      if (nextDeg === 0) {
        ready.push(depName);
        ready.sort();
      }
    }
  }

  if (ordered.length !== packages.length) {
    const remaining = packages
      .filter((p) => !ordered.includes(p))
      .map((p) => p.name);
    throw new Error(`Circular workspace dependency detected: ${remaining.join(', ')}`);
  }

  return ordered;
}

const orderedPackages = topoSort(discoverPackages());

for (const pkg of orderedPackages) {
  if (!pkg.scripts[scriptName]) {
    console.log(`[workspace-run] skipping ${pkg.name} (no "${scriptName}" script)`);
    continue;
  }
  console.log(`[workspace-run] ${pkg.name} -> ${scriptName}`);
  const result = spawnSync('pnpm', ['--dir', pkg.dir, 'run', scriptName], {
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    console.error(`[workspace-run] failed: ${pkg.name} (${scriptName})`);
    process.exit(result.status ?? 1);
  }
}

console.log(`[workspace-run] completed "${scriptName}" across ${orderedPackages.length} packages.`);

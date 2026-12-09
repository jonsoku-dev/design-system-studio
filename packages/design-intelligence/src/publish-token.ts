import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import {
  type HumanPublishTokenRecord,
  isDisallowedApprover,
  mintHumanToken,
  normalizeActorId,
  normalizePublishRegistry,
} from '@dss/core-graph';
import { planNpmPublish } from './npm-publisher.js';
import { isWithinOrEqualPath } from './safe-path.js';

function collectBundleDiskEntries(canonicalBundleDir: string): {
  entries: Map<string, string>;
  npmrcPaths: string[];
  symlinkPaths: string[];
} {
  const entries = new Map<string, string>();
  const npmrcPaths: string[] = [];
  const symlinkPaths: string[] = [];

  if (!existsSync(canonicalBundleDir)) {
    return { entries, npmrcPaths, symlinkPaths };
  }

  const walk = (dir: string): void => {
    let dirEntries;
    try {
      dirEntries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    dirEntries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of dirEntries) {
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(canonicalBundleDir, fullPath).replace(/\\/g, '/');
      if (entry.name.toLowerCase() === '.npmrc') {
        npmrcPaths.push(rel);
      }
      if (entry.isSymbolicLink()) {
        entries.set(rel, 'non-file:symlink');
        symlinkPaths.push(rel);
        continue;
      }
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') {
          continue;
        }
        walk(fullPath);
        continue;
      }
      if (entry.isFile()) {
        try {
          const bytes = readFileSync(fullPath);
          entries.set(rel, createHash('sha256').update(bytes).digest('hex'));
        } catch {
          entries.set(rel, 'unreadable');
        }
        continue;
      }
      entries.set(rel, 'non-file:other');
    }
  };

  walk(canonicalBundleDir);
  npmrcPaths.sort((a, b) => a.localeCompare(b));
  symlinkPaths.sort((a, b) => a.localeCompare(b));
  return { entries, npmrcPaths, symlinkPaths };
}

const NODE_MODULES_SEGMENT_REGEX = /(^|\/)node_modules(\/|$)/i;

function hashConfinedTarballEntry(canonicalBundleDir: string, relPath: string): string {
  const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalizedRel || path.isAbsolute(normalizedRel) || /^[A-Za-z]:[\\/]/.test(normalizedRel)) {
    return 'non-file:invalid-path';
  }
  const segments = normalizedRel.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  if (segments.length === 0 || segments.some((seg) => seg === '..')) {
    return 'non-file:invalid-path';
  }

  let resolvedRoot: string;
  try {
    resolvedRoot = realpathSync(canonicalBundleDir);
  } catch {
    return 'missing';
  }

  let current = resolvedRoot;
  for (let i = 0; i < segments.length; i += 1) {
    const next = path.join(current, segments[i]!);
    let st;
    try {
      st = lstatSync(next);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return 'missing';
      }
      return 'unreadable';
    }
    if (st.isSymbolicLink()) {
      return 'non-file:symlink';
    }
    const isLast = i === segments.length - 1;
    if (!isLast) {
      if (!st.isDirectory()) {
        return 'non-file:other';
      }
    } else {
      if (st.isDirectory()) {
        return 'non-file:directory';
      }
      if (!st.isFile()) {
        return 'non-file:other';
      }
      try {
        const realTarget = realpathSync(next);
        if (!isWithinOrEqualPath(realTarget, resolvedRoot)) {
          return 'non-file:escaped';
        }
        const bytes = readFileSync(realTarget);
        return createHash('sha256').update(bytes).digest('hex');
      } catch {
        return 'unreadable';
      }
    }
    current = next;
  }
  return 'missing';
}

export interface OnDiskPublishBinding {
  packageName: string;
  version: string;
  access: 'public' | 'restricted';
  registry: string;
  diskPackageName?: string;
  diskVersion?: string;
  diskRegistry?: string;
  npmrcPaths: string[];
  symlinkPaths: string[];
  hasBundleDependencies: boolean;
  hasBundledDependencies: boolean;
  nodeModulesTarballPaths: string[];
  bundledDependencyBlockers: string[];
  readyToPublish: boolean;
  bundleDigest: string;
}

export function computeOnDiskPublishBinding(
  canonicalBundleDir: string,
  options: {
    packageName?: string;
    access?: 'public' | 'restricted';
    registry?: string;
    visibility?: 'public' | 'personal' | 'private';
    allowPublicPrivateOverride?: boolean;
  } = {},
): OnDiskPublishBinding {
  const pkgPath = path.join(canonicalBundleDir, 'package.json');
  let pkgJsonSha256 = 'missing';
  let diskPackageName: string | undefined;
  let diskVersion: string | undefined;
  let diskRegistry: string | undefined;
  let hasBundleDependencies = false;
  let hasBundledDependencies = false;

  if (existsSync(pkgPath)) {
    try {
      const rawBytes = readFileSync(pkgPath);
      pkgJsonSha256 = createHash('sha256').update(rawBytes).digest('hex');
      const parsed = JSON.parse(rawBytes.toString('utf8')) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        hasBundleDependencies = Object.prototype.hasOwnProperty.call(parsed, 'bundleDependencies');
        hasBundledDependencies = Object.prototype.hasOwnProperty.call(
          parsed,
          'bundledDependencies',
        );
      }
      const publishConfig =
        parsed['publishConfig'] &&
        typeof parsed['publishConfig'] === 'object' &&
        !Array.isArray(parsed['publishConfig'])
          ? (parsed['publishConfig'] as Record<string, unknown>)
          : null;
      if (typeof parsed['name'] === 'string' && parsed['name'].trim()) {
        diskPackageName = parsed['name'].trim();
      }
      if (typeof parsed['version'] === 'string' && parsed['version'].trim()) {
        diskVersion = parsed['version'].trim();
      }
      if (
        publishConfig &&
        typeof publishConfig['registry'] === 'string' &&
        publishConfig['registry'].trim()
      ) {
        diskRegistry = normalizePublishRegistry(publishConfig['registry']);
      }
    } catch {
      // Malformed package.json still hashed from raw bytes if readable
    }
  }

  const plan = planNpmPublish(canonicalBundleDir, {
    packageName: options.packageName,
    access: options.access,
    registry: options.registry,
    visibility: options.visibility,
    allowPublicPrivateOverride: options.allowPublicPrivateOverride,
  });

  const packageName = diskPackageName ?? plan.packageName;
  const version = diskVersion ?? plan.version;
  const access = plan.access;
  const registry = normalizePublishRegistry(plan.registry);

  const {
    entries: allDiskEntries,
    npmrcPaths,
    symlinkPaths,
  } = collectBundleDiskEntries(canonicalBundleDir);
  const nodeModulesTarballPaths: string[] = [];
  for (const rel of plan.tarballFiles) {
    const normalizedRel = rel.replace(/\\/g, '/').replace(/^\.\//, '');
    if (NODE_MODULES_SEGMENT_REGEX.test(normalizedRel)) {
      nodeModulesTarballPaths.push(normalizedRel);
    }
    if (
      path.posix.basename(normalizedRel).toLowerCase() === '.npmrc' &&
      !npmrcPaths.includes(normalizedRel)
    ) {
      npmrcPaths.push(normalizedRel);
    }
    if (!allDiskEntries.has(normalizedRel)) {
      const entryHash = hashConfinedTarballEntry(canonicalBundleDir, normalizedRel);
      allDiskEntries.set(normalizedRel, entryHash);
      if (entryHash === 'non-file:symlink' && !symlinkPaths.includes(normalizedRel)) {
        symlinkPaths.push(normalizedRel);
      }
    } else if (
      allDiskEntries.get(normalizedRel) === 'non-file:symlink' &&
      !symlinkPaths.includes(normalizedRel)
    ) {
      symlinkPaths.push(normalizedRel);
    }
  }
  npmrcPaths.sort((a, b) => a.localeCompare(b));
  symlinkPaths.sort((a, b) => a.localeCompare(b));
  nodeModulesTarballPaths.sort((a, b) => a.localeCompare(b));

  const bundledDependencyBlockers: string[] = [];
  if (hasBundleDependencies) {
    bundledDependencyBlockers.push('package.json defines forbidden "bundleDependencies"');
  }
  if (hasBundledDependencies) {
    bundledDependencyBlockers.push('package.json defines forbidden "bundledDependencies"');
  }
  if (nodeModulesTarballPaths.length > 0) {
    bundledDependencyBlockers.push(
      `tarball includes forbidden node_modules path(s): ${nodeModulesTarballPaths.join(', ')}`,
    );
  }

  const fileHashes: Array<[string, string]> = [...allDiskEntries.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );

  const bundleDigest = createHash('sha256')
    .update(
      JSON.stringify({
        packageName,
        version,
        access,
        registry,
        diskRegistry: diskRegistry ?? '',
        packageJsonSha256: pkgJsonSha256,
        hasBundleDependencies,
        hasBundledDependencies,
        nodeModulesTarballPaths,
        npmrcPaths,
        symlinkPaths,
        files: fileHashes,
      }),
      'utf8',
    )
    .digest('hex');

  return {
    packageName,
    version,
    access,
    registry,
    diskPackageName,
    diskVersion,
    diskRegistry,
    npmrcPaths,
    symlinkPaths,
    hasBundleDependencies,
    hasBundledDependencies,
    nodeModulesTarballPaths,
    bundledDependencyBlockers,
    readyToPublish: plan.readyToPublish,
    bundleDigest,
  };
}

export interface PublishTokenTarget {
  /** Already canonical and checked with assertPublishableBundleDir. */
  bundleDir: string;
  packageName?: string;
  version?: string;
  access?: 'public' | 'restricted';
  registry?: string;
  visibility?: 'public' | 'personal' | 'private';
  allowPublicPrivateOverride?: boolean;
}

export function humanConfirmationError(message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code: 'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED' });
}

export function findPublishBlocker(binding: OnDiskPublishBinding): string | null {
  if (binding.npmrcPaths.length > 0) {
    return `forbidden .npmrc file(s) detected inside bundleDir (${binding.npmrcPaths.join(', ')}). Remove all .npmrc files first.`;
  }
  if (binding.symlinkPaths.length > 0) {
    return `symbolic link(s) detected inside bundleDir (${binding.symlinkPaths.join(', ')}). Remove all symbolic links first.`;
  }
  if (!binding.readyToPublish && binding.bundledDependencyBlockers.length > 0) {
    return `${binding.bundledDependencyBlockers.join('; ')}. Remove bundleDependencies/bundledDependencies and node_modules/ inclusions first.`;
  }
  return null;
}

export function issuePublishToken(
  target: PublishTokenTarget,
  issued: { issuedTo: string; ttlMs?: number },
): { token: string; record: HumanPublishTokenRecord } {
  const issuedTo = (issued.issuedTo ?? '').trim();
  if (isDisallowedApprover(issuedTo)) {
    throw humanConfirmationError(
      `Cannot issue human npm publish token to non-human/placeholder actor "${issuedTo}"; specify a real human operator name.`,
    );
  }
  const binding = computeOnDiskPublishBinding(target.bundleDir, target);
  const blocker = findPublishBlocker(binding);
  if (blocker) throw humanConfirmationError(`Cannot issue publish token: ${blocker}`);

  const requested: Array<[label: string, value: string | undefined, onDisk: string | undefined]> = [
    ['packageName', target.packageName?.trim(), binding.diskPackageName],
    ['version', target.version?.trim(), binding.diskVersion],
    ['registry', normalizePublishRegistry(target.registry), binding.diskRegistry],
  ];
  for (const [label, value, onDisk] of requested) {
    if (value && onDisk && value !== onDisk) {
      throw humanConfirmationError(
        `Cannot issue publish token: requested ${label} "${value}" does not match on-disk package.json "${onDisk}".`,
      );
    }
  }

  const { token, ...minted } = mintHumanToken('hpt', issued.ttlMs);
  return {
    token,
    record: {
      ...minted,
      bundleDir: target.bundleDir,
      packageName: binding.packageName,
      version: binding.version,
      access: binding.access,
      registry: binding.registry,
      visibility: target.visibility,
      allowPublicPrivateOverride: target.allowPublicPrivateOverride === true,
      bundleDigest: binding.bundleDigest,
      issuedTo,
      usedAt: null,
      used: false,
    },
  };
}

export function isPublishTokenValid(
  record: HumanPublishTokenRecord | undefined,
  target: PublishTokenTarget & { approvedBy: string },
  binding: OnDiskPublishBinding,
): record is HumanPublishTokenRecord {
  if (!record || record.used || record.usedAt !== null || Date.now() > record.expiresAt) {
    return false;
  }
  const requestedRegistry = normalizePublishRegistry(target.registry);
  return (
    findPublishBlocker(binding) === null &&
    record.bundleDigest !== '' &&
    record.bundleDigest === binding.bundleDigest &&
    record.bundleDir === target.bundleDir &&
    normalizeActorId(record.issuedTo) === normalizeActorId(target.approvedBy) &&
    (!target.packageName?.trim() || target.packageName.trim() === binding.packageName) &&
    (!target.version?.trim() || target.version.trim() === binding.version) &&
    (!requestedRegistry || requestedRegistry === binding.registry) &&
    (!binding.diskRegistry || binding.diskRegistry === binding.registry) &&
    record.packageName === binding.packageName &&
    record.version === binding.version &&
    record.access === binding.access &&
    normalizePublishRegistry(record.registry) === binding.registry &&
    (record.visibility ?? '') === (target.visibility ?? '') &&
    Boolean(record.allowPublicPrivateOverride) === Boolean(target.allowPublicPrivateOverride)
  );
}

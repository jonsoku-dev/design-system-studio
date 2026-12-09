import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { ReferencePathTraversalError } from './reference-ingester.js';

const PROTECTED_SYMLINK_TARGET_PATTERN =
  /(^|\/)(?:\.git|\.dss|\.dss-studio|\.env(?:rc|[._-][^/]*)?|\.npmrc)(\/|$)/i;

export function isWithinOrEqualPath(candidate: string, root: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export function canonicalizePath(
  targetPath: string,
  options: {
    allowedCanonicalRoots?: readonly string[];
    rawPath?: string;
    baseRoot?: string;
    rejectProtectedSymlinkTargets?: boolean;
  } = {},
): string {
  const abs = path.resolve(targetPath);
  const parsedRoot = path.parse(abs).root;
  const segments = abs.slice(parsedRoot.length).split(path.sep).filter(Boolean);
  const displayRaw = options.rawPath ?? targetPath;
  const displayBase = options.baseRoot ?? parsedRoot;
  const checkProtected = options.rejectProtectedSymlinkTargets !== false;

  let current = parsedRoot;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const probe = path.join(current, seg);
    let stat: ReturnType<typeof lstatSync>;
    try {
      stat = lstatSync(probe);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT') {
        return path.join(current, ...segments.slice(i));
      }
      const traversalErr = new ReferencePathTraversalError(displayRaw, displayBase);
      traversalErr.message = `Path rejected ("${displayRaw}"): unable to inspect segment "${seg}" (${code ?? 'stat error'}).`;
      throw traversalErr;
    }

    if (stat.isSymbolicLink()) {
      let resolvedLink: string;
      try {
        resolvedLink = realpathSync(probe);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        const traversalErr = new ReferencePathTraversalError(displayRaw, displayBase);
        traversalErr.message = `Symlink rejected ("${displayRaw}"): dangling or broken symlink at segment "${seg}" (${code ?? 'realpath failed'}).`;
        throw traversalErr;
      }

      const posixResolved = resolvedLink.replace(/\\/g, '/');
      if (checkProtected && PROTECTED_SYMLINK_TARGET_PATTERN.test(posixResolved)) {
        const traversalErr = new ReferencePathTraversalError(displayRaw, displayBase);
        traversalErr.message = `Symlink rejected ("${displayRaw}"): symlink at segment "${seg}" resolves to protected path "${resolvedLink}".`;
        throw traversalErr;
      }

      if (options.allowedCanonicalRoots && options.allowedCanonicalRoots.length > 0) {
        const isAncestorOfAllowed = options.allowedCanonicalRoots.some((root) =>
          isWithinOrEqualPath(root, resolvedLink),
        );
        const isInsideAllowed = options.allowedCanonicalRoots.some((root) =>
          isWithinOrEqualPath(resolvedLink, root),
        );
        if (!isAncestorOfAllowed && !isInsideAllowed) {
          const traversalErr = new ReferencePathTraversalError(displayRaw, displayBase);
          traversalErr.message = `Symlink rejected ("${displayRaw}"): symlink at segment "${seg}" escapes allowed roots.`;
          throw traversalErr;
        }
      }

      current = resolvedLink;
    } else {
      current = probe;
    }
  }

  return current;
}

export const PROTECTED_INTERNAL_STATE_FILES = new Set([
  'governance-state.json',
  'studio-state.json',
  'figma-policy.json',
]);

const PROTECTED_BUNDLE_SEGMENTS = new Set([
  '.git',
  '.dss',
  '.dss-studio',
  'node_modules',
  '.npmrc',
]);

function hasProtectedBundleSegment(relativePath: string): boolean {
  if (!relativePath) return false;
  const segments = relativePath.split(/[\\/]+/).filter(Boolean);
  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (
      PROTECTED_BUNDLE_SEGMENTS.has(lower) ||
      PROTECTED_INTERNAL_STATE_FILES.has(lower) ||
      /^\.env(?:rc|[._-].*)?$/i.test(lower)
    ) {
      return true;
    }
  }
  return false;
}

export function assertPublishableBundleDir(
  canonicalBundleDir: string,
  context: { rawPath: string; workspaceRoot: string; stateDir: string },
): void {
  const reject = (reason: string): never => {
    const err = new ReferencePathTraversalError(context.rawPath, context.workspaceRoot);
    err.message = `bundleDir rejected: "${context.rawPath}" ${reason}`;
    throw err;
  };
  const workspaceRoot = canonicalizePath(context.workspaceRoot, {
    rejectProtectedSymlinkTargets: false,
  });
  const stateDir = canonicalizePath(context.stateDir, { rejectProtectedSymlinkTargets: false });
  const generatedRoot = path.join(stateDir, 'generated');

  if ([workspaceRoot, stateDir, generatedRoot].includes(canonicalBundleDir)) {
    reject('cannot target the workspace root, the state folder or its generated folder directly.');
  }

  if (isWithinOrEqualPath(canonicalBundleDir, generatedRoot)) {
    if (hasProtectedBundleSegment(path.relative(generatedRoot, canonicalBundleDir))) {
      reject('contains a protected segment inside the generated bundle path.');
    }
    return;
  }

  const insideState = isWithinOrEqualPath(canonicalBundleDir, stateDir);
  if (!insideState && !isWithinOrEqualPath(canonicalBundleDir, workspaceRoot)) {
    reject('is outside the workspace and the state folder.');
  }
  if (
    [workspaceRoot, stateDir].some(
      (root) =>
        isWithinOrEqualPath(canonicalBundleDir, root) &&
        hasProtectedBundleSegment(path.relative(root, canonicalBundleDir)),
    ) ||
    (insideState && hasProtectedBundleSegment(path.basename(stateDir)))
  ) {
    reject(
      'targets a protected directory or sensitive file (.git/.dss/.dss-studio/node_modules/.env*/.npmrc).',
    );
  }
}

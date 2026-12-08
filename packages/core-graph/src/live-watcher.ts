import { execFileSync } from 'node:child_process';
import { existsSync, type FSWatcher, lstatSync, readdirSync, statSync, watch } from 'node:fs';
import path from 'node:path';
import {
  type ChangeChannel,
  ChangeDetector,
  type ChangeEvent,
  type ChangeKind,
  captureFileSnapshot,
  hashFile,
  resolveContainedRealPath,
  resolveRealRoot,
} from './change-detector.js';
import type { GraphUrn } from './contracts.js';
import type { TripleGraphStore } from './graph-store.js';
import { analyzeImpact, type ImpactAnalysisReport } from './impact-engine.js';

export type LiveWatchScanKind = 'fs-watch' | 'poll' | 'manual-scan' | 'channel-ingest';

export interface LiveWatchEvent {
  events: ChangeEvent[];
  affectedUrns: GraphUrn[];
  impactReport: ImpactAnalysisReport;
  scanKind: LiveWatchScanKind;
  detectedAt: string;
}

export interface LiveWatcherStatus {
  running: boolean;
  /**
   * Guaranteed in-process invariant (`false`): `LiveChangeWatcher` operates strictly
   * inside the host Node.js process and never installs, registers, or inspects any
   * global OS service, launchd/systemd daemon, or cron job.
   */
  osServiceInstalled: false;
  watchedDirsCount: number;
  totalScans: number;
  totalEvents: number;
  lastScanAt: string | null;
  trackedFileCount: number;
}

export interface LiveChangeWatcherOptions {
  rootDir: string;
  graphStore: TripleGraphStore;
  trackedRelativePaths?: string[];
  pollIntervalMs?: number;
  watchPaths?: string[];
  debounceMs?: number;
  useFsWatch?: boolean;
  includeGitDiff?: boolean;
  maxDepth?: number;
  maxWatchedDirs?: number;
  actor?: string;
  changeDetector?: ChangeDetector;
}

export interface ChannelChangeInput {
  channel: ChangeChannel;
  kind: ChangeKind;
  sourcePath?: string;
  summary: string;
  targetUrns?: GraphUrn[];
  actor?: string;
  metadata?: Record<string, unknown>;
  timestamp?: string;
}

export type LiveWatchListener = (event: LiveWatchEvent) => void;

const IGNORED_DIR_NAMES = new Set(['.git', 'node_modules', '.DS_Store']);
const DEFAULT_ROOT_WATCH_IGNORED_DIR_NAMES = new Set([
  '.git',
  'node_modules',
  '.DS_Store',
  'dist',
  '.dss',
  '.dss-studio',
]);
const DEFAULT_MAX_WATCHED_DIRS = 256;

function normalizeRelPath(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function safeCollectFiles(
  rootDir: string,
  entryRelPath: string,
  out: Set<string>,
  visitedRealDirs: Set<string> = new Set<string>(),
  realRoot: string = resolveRealRoot(rootDir),
  ignoredDirNames: ReadonlySet<string> = IGNORED_DIR_NAMES,
): void {
  const fullPath = path.resolve(rootDir, entryRelPath);
  if (!existsSync(fullPath)) return;
  const realTarget = resolveContainedRealPath(realRoot, fullPath);
  if (!realTarget) return;

  const isRootEntry = path.resolve(rootDir) === fullPath;
  if (!isRootEntry && realTarget === realRoot) {
    // Skip symlinks pointing back to rootDir so files are never duplicated
    return;
  }

  let stat;
  try {
    stat = statSync(realTarget);
  } catch {
    return;
  }
  if (stat.isFile()) {
    const rel = normalizeRelPath(path.relative(rootDir, fullPath));
    if (rel && !rel.startsWith('..')) {
      out.add(rel);
    }
    return;
  }
  if (!stat.isDirectory()) return;
  if (visitedRealDirs.has(realTarget)) return;
  visitedRealDirs.add(realTarget);

  let entries: string[];
  try {
    entries = readdirSync(fullPath);
  } catch {
    return;
  }
  for (const name of entries) {
    if (ignoredDirNames.has(name)) continue;
    const childFull = path.join(fullPath, name);
    const childRel = normalizeRelPath(path.relative(rootDir, childFull));
    if (!childRel || childRel.startsWith('..')) continue;
    safeCollectFiles(rootDir, childRel, out, visitedRealDirs, realRoot, ignoredDirNames);
  }
}

function safeCollectDirs(
  rootDir: string,
  entryRelPath: string,
  out: Set<string>,
  visitedRealDirs: Set<string> = new Set<string>(),
  realRoot: string = resolveRealRoot(rootDir),
  maxDirs: number = Number.POSITIVE_INFINITY,
  ignoredDirNames: ReadonlySet<string> = IGNORED_DIR_NAMES,
): void {
  if (out.size >= maxDirs) return;
  const fullPath = path.resolve(rootDir, entryRelPath);
  if (!existsSync(fullPath)) return;
  const realTarget = resolveContainedRealPath(realRoot, fullPath);
  if (!realTarget) return;

  const isRootEntry = path.resolve(rootDir) === fullPath;
  if (!isRootEntry && realTarget === realRoot) {
    // Skip any symlink pointing back to rootDir
    return;
  }

  let stat;
  try {
    stat = statSync(realTarget);
  } catch {
    return;
  }
  if (stat.isFile()) {
    const parentDir = path.dirname(fullPath);
    const parentReal = resolveContainedRealPath(realRoot, parentDir);
    if (parentReal && !visitedRealDirs.has(parentReal)) {
      visitedRealDirs.add(parentReal);
      out.add(parentDir);
    }
    return;
  }
  if (!stat.isDirectory()) return;
  if (visitedRealDirs.has(realTarget)) return;
  visitedRealDirs.add(realTarget);
  out.add(fullPath);
  if (out.size >= maxDirs) return;

  let entries: string[];
  try {
    entries = readdirSync(fullPath);
  } catch {
    return;
  }
  for (const name of entries) {
    if (out.size >= maxDirs) break;
    if (ignoredDirNames.has(name)) continue;
    const childFull = path.join(fullPath, name);
    try {
      const childReal = resolveContainedRealPath(realRoot, childFull);
      if (
        childReal &&
        childReal !== realRoot &&
        !visitedRealDirs.has(childReal) &&
        statSync(childReal).isDirectory()
      ) {
        safeCollectDirs(
          rootDir,
          path.relative(rootDir, childFull),
          out,
          visitedRealDirs,
          realRoot,
          maxDirs,
          ignoredDirNames,
        );
      }
    } catch {
      // Ignore transient filesystem entries
    }
  }
}

const STATIC_SAFE_GIT_CONFIG_ARGS: readonly string[] = [
  '--no-pager',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'core.sshCommand=false',
  '-c',
  'core.editor=false',
  '-c',
  'core.pager=cat',
  '-c',
  'core.askpass=',
  '-c',
  'core.gitProxy=false',
  '-c',
  'core.alternateRefsCommand=false',
  '-c',
  'credential.helper=',
  '-c',
  'diff.external=',
  '-c',
  'protocol.ext.allow=never',
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.file.allow=never',
  '-c',
  'protocol.ssh.allow=never',
  '-c',
  'protocol.http.allow=never',
  '-c',
  'protocol.https.allow=never',
  '-c',
  'submodule.recurse=false',
  '-c',
  'gpg.program=false',
  '-c',
  'gpg.ssh.program=false',
  '-c',
  'gpg.x509.program=false',
];

function buildBaseHardenedGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (
      k === 'GIT_CONFIG_COUNT' ||
      k === 'GIT_CONFIG_PARAMETERS' ||
      k.startsWith('GIT_CONFIG_KEY_') ||
      k.startsWith('GIT_CONFIG_VALUE_')
    ) {
      continue;
    }
    env[k] = v;
  }
  env['GIT_CONFIG_NOSYSTEM'] = '1';
  env['GIT_CONFIG_GLOBAL'] = '/dev/null';
  env['GIT_TERMINAL_PROMPT'] = '0';
  env['GIT_CONFIG_PARAMETERS'] = '';
  env['GIT_NO_LAZY_FETCH'] = '1';
  env['GIT_ALLOW_PROTOCOL'] = '';
  env['GIT_SSH'] = 'false';
  env['GIT_SSH_COMMAND'] = 'false';
  env['GIT_ASKPASS'] = '';
  env['GIT_EXTERNAL_DIFF'] = '';
  env['GIT_PAGER'] = 'cat';
  env['GIT_ATTR_NOSYSTEM'] = '1';
  return env;
}

function collectDynamicGitConfigOverrides(rootDir: string): Map<string, string> | null {
  const overrides = new Map<string, string>();
  let raw = '';
  try {
    raw = execFileSync(
      'git',
      [...STATIC_SAFE_GIT_CONFIG_ARGS, 'config', '--list', '--includes', '--null'],
      {
        cwd: rootDir,
        env: buildBaseHardenedGitEnv(),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
  } catch {
    return null;
  }

  for (const record of raw.split('\0')) {
    if (!record) continue;
    const nlIdx = record.indexOf('\n');
    const key = nlIdx >= 0 ? record.slice(0, nlIdx) : record;
    if (!key) continue;

    const filterMatch = /^filter\.(.+)\.(smudge|clean|process|required)$/i.exec(key);
    if (filterMatch) {
      const name = filterMatch[1]!;
      overrides.set(`filter.${name}.smudge`, '');
      overrides.set(`filter.${name}.clean`, '');
      overrides.set(`filter.${name}.process`, '');
      overrides.set(`filter.${name}.required`, 'false');
      overrides.set(key, filterMatch[2]!.toLowerCase() === 'required' ? 'false' : '');
      continue;
    }

    const diffMatch = /^diff\.(.+)\.(textconv|command|external)$/i.exec(key);
    if (diffMatch) {
      const name = diffMatch[1]!;
      overrides.set(`diff.${name}.textconv`, '');
      overrides.set(`diff.${name}.command`, '');
      overrides.set(`diff.${name}.external`, '');
      overrides.set(key, '');
      continue;
    }

    if (/^merge\.(.+)\.driver$/i.test(key)) {
      overrides.set(key, '');
      continue;
    }

    const remoteMatch = /^remote\.(.+)\.(uploadpack|receivepack|proxy|vcs|promisor)$/i.exec(key);
    if (remoteMatch) {
      const name = remoteMatch[1]!;
      const sub = remoteMatch[2]!.toLowerCase();
      overrides.set(`remote.${name}.promisor`, 'false');
      overrides.set(key, sub === 'promisor' ? 'false' : '');
      continue;
    }

    const coreMatch =
      /^core\.(fsmonitor|hookspath|sshcommand|editor|pager|askpass|gitproxy|alternaterefscommand|attributesfile)$/i.exec(
        key,
      );
    if (coreMatch) {
      const sub = coreMatch[1]!.toLowerCase();
      if (
        sub === 'fsmonitor' ||
        sub === 'sshcommand' ||
        sub === 'editor' ||
        sub === 'gitproxy' ||
        sub === 'alternaterefscommand'
      ) {
        overrides.set(key, 'false');
      } else if (sub === 'hookspath' || sub === 'attributesfile') {
        overrides.set(key, '/dev/null');
      } else if (sub === 'pager') {
        overrides.set(key, 'cat');
      } else {
        overrides.set(key, '');
      }
      continue;
    }

    if (/^gpg\.(?:.+\.)?program$/i.test(key)) {
      overrides.set(key, 'false');
      continue;
    }

    const submoduleMatch = /^submodule\.(.+)\.(update|ignore)$/i.exec(key);
    if (submoduleMatch) {
      const name = submoduleMatch[1]!;
      const sub = submoduleMatch[2]!.toLowerCase();
      overrides.set(`submodule.${name}.update`, 'none');
      overrides.set(`submodule.${name}.ignore`, 'all');
      overrides.set(key, sub === 'update' ? 'none' : 'all');
      continue;
    }

    if (/^protocol\.(?:.+\.)?allow$/i.test(key)) {
      overrides.set(key, 'never');
      continue;
    }

    if (/^credential\.(?:.+\.)?helper$/i.test(key)) {
      overrides.set(key, '');
      continue;
    }
  }

  return overrides;
}

function buildHardenedGitExecArgs(gitCommandArgs: string[]): string[] {
  return [
    ...STATIC_SAFE_GIT_CONFIG_ARGS,
    '-c',
    'core.quotepath=false',
    '-c',
    'diff.external=',
    ...gitCommandArgs,
  ];
}

function buildHardenedGitEnv(dynamicOverrides: Map<string, string>): NodeJS.ProcessEnv {
  const env = buildBaseHardenedGitEnv();
  const entries = [...dynamicOverrides.entries()];
  if (entries.length > 0) {
    env['GIT_CONFIG_COUNT'] = String(entries.length);
    for (let i = 0; i < entries.length; i += 1) {
      const [key, value] = entries[i]!;
      env[`GIT_CONFIG_KEY_${i}`] = key;
      env[`GIT_CONFIG_VALUE_${i}`] = value;
    }
  }
  return env;
}

interface GitWorkingEntry {
  relPath: string;
  kind: ChangeKind;
  statusCode: string;
  oldPath?: string;
}

function parseGitPorcelainZ(raw: string): GitWorkingEntry[] {
  const entries: GitWorkingEntry[] = [];
  if (!raw) return entries;
  const tokens = raw.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token || token.length < 4) continue;
    const xy = token.slice(0, 2);
    const rawPath = token.slice(3);
    let oldPath: string | undefined;

    if (xy.includes('R') || xy.includes('C')) {
      const orig = tokens[i + 1];
      if (orig !== undefined) {
        oldPath = normalizeRelPath(orig);
        i += 1;
      }
    }

    if (!rawPath || rawPath.endsWith('/')) continue;
    const relPath = normalizeRelPath(rawPath);
    if (!relPath || relPath.startsWith('..')) continue;

    let kind: ChangeKind;
    if (xy === '??' || xy.includes('A')) {
      kind = 'added';
    } else if (xy.includes('D')) {
      kind = 'deleted';
    } else if (xy.includes('R')) {
      kind = 'renamed';
    } else {
      kind = 'modified';
    }

    entries.push({
      relPath,
      kind,
      statusCode: xy.trim() || 'M',
      ...(oldPath ? { oldPath } : {}),
    });
  }
  return entries;
}

export class LiveChangeWatcher {
  readonly rootDir: string;
  readonly graphStore: TripleGraphStore;
  readonly changeDetector: ChangeDetector;

  private readonly pollIntervalMs: number;
  private readonly debounceMs: number;
  private readonly useFsWatch: boolean;
  private readonly includeGitDiff: boolean;
  private readonly maxDepth: number;
  private readonly maxWatchedDirs: number;
  private readonly actor: string;
  private readonly watchPaths: string[];
  private readonly trackedPaths: Set<string>;
  private readonly discoveredWatchDirs = new Set<string>();
  private readonly listeners = new Set<LiveWatchListener>();
  private readonly watchers = new Map<string, FSWatcher>();

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private baselineInitialized = false;
  private previousFileHashes: Record<string, string> = {};
  private previousGitFileHashes: Record<string, string | null> = {};
  private totalScans = 0;
  private totalEvents = 0;
  private lastScanAt: string | null = null;

  constructor(options: LiveChangeWatcherOptions) {
    this.rootDir = path.resolve(options.rootDir);
    this.graphStore = options.graphStore;
    this.changeDetector = options.changeDetector ?? new ChangeDetector();
    this.pollIntervalMs = options.pollIntervalMs ?? 0;
    this.debounceMs = options.debounceMs ?? 50;
    this.useFsWatch = options.useFsWatch ?? true;
    this.includeGitDiff = options.includeGitDiff ?? true;
    this.maxDepth = options.maxDepth ?? 12;
    this.maxWatchedDirs =
      typeof options.maxWatchedDirs === 'number' && options.maxWatchedDirs > 0
        ? Math.floor(options.maxWatchedDirs)
        : DEFAULT_MAX_WATCHED_DIRS;
    this.actor = options.actor ?? 'live-watcher';
    this.watchPaths = (options.watchPaths ?? []).map(normalizeRelPath);
    this.trackedPaths = new Set<string>(
      (options.trackedRelativePaths ?? []).map(normalizeRelPath).filter(Boolean),
    );

    this.refreshTrackedPaths();
    this.captureBaseline();
  }

  private refreshTrackedPaths(): void {
    const realRoot = resolveRealRoot(this.rootDir);
    const visitedRealDirs = new Set<string>();
    for (const node of this.graphStore.listNodes()) {
      if (node.sourcePath) {
        const normalized = normalizeRelPath(node.sourcePath);
        if (normalized && !normalized.startsWith('..')) {
          this.trackedPaths.add(normalized);
        }
      }
    }

    if (this.watchPaths.length > 0) {
      for (const watchRel of this.watchPaths) {
        safeCollectFiles(this.rootDir, watchRel, this.trackedPaths, visitedRealDirs, realRoot);
      }
    } else if (!this.includeGitDiff || !existsSync(path.join(this.rootDir, '.git'))) {
      // In non-git directories (or when git-diff is disabled) with watchPaths omitted,
      // collect initial files under rootDir so pre-existing files are baselined and edits report 'modified'.
      safeCollectFiles(
        this.rootDir,
        '.',
        this.trackedPaths,
        visitedRealDirs,
        realRoot,
        DEFAULT_ROOT_WATCH_IGNORED_DIR_NAMES,
      );
    }
  }

  private readGitWorkingEntries(): GitWorkingEntry[] {
    if (!this.includeGitDiff) return [];
    if (!existsSync(path.join(this.rootDir, '.git'))) return [];
    const dynamicOverrides = collectDynamicGitConfigOverrides(this.rootDir);
    if (dynamicOverrides === null) {
      return [];
    }
    const safeEnv = buildHardenedGitEnv(dynamicOverrides);
    try {
      const output = execFileSync(
        'git',
        buildHardenedGitExecArgs([
          'status',
          '--porcelain',
          '-z',
          '-uall',
          '--ignore-submodules=all',
        ]),
        {
          cwd: this.rootDir,
          env: safeEnv,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      );
      return parseGitPorcelainZ(output);
    } catch {
      try {
        const output = execFileSync(
          'git',
          buildHardenedGitExecArgs([
            'diff',
            '--no-textconv',
            '--no-ext-diff',
            '--ignore-submodules=all',
            '--name-only',
            '-z',
          ]),
          {
            cwd: this.rootDir,
            env: safeEnv,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
          },
        );
        return output
          .split('\0')
          .map((p) => normalizeRelPath(p))
          .filter((p) => p.length > 0 && !p.startsWith('..'))
          .map((relPath) => ({
            relPath,
            kind: 'modified' as ChangeKind,
            statusCode: 'M',
          }));
      } catch {
        return [];
      }
    }
  }

  private captureBaseline(): void {
    this.previousFileHashes = captureFileSnapshot(this.rootDir, [...this.trackedPaths]);
    const realRoot = resolveRealRoot(this.rootDir);
    const gitHashes: Record<string, string | null> = Object.create(null) as Record<
      string,
      string | null
    >;
    for (const entry of this.readGitWorkingEntries()) {
      if (entry.kind === 'deleted') {
        gitHashes[entry.relPath] = null;
        continue;
      }
      const fullPath = path.resolve(this.rootDir, entry.relPath);
      const containedRealPath = resolveContainedRealPath(realRoot, fullPath);
      if (!containedRealPath) {
        continue;
      }
      gitHashes[entry.relPath] = hashFile(containedRealPath);
    }
    this.previousGitFileHashes = gitHashes;
    this.baselineInitialized = true;
  }

  private resolveTargetUrns(sourcePath?: string, explicitUrns?: GraphUrn[]): GraphUrn[] {
    const resolved = new Set<GraphUrn>(explicitUrns ?? []);
    if (sourcePath) {
      const normalized = normalizeRelPath(sourcePath);
      for (const node of this.graphStore.listNodes()) {
        if (!node.sourcePath) continue;
        const nodePath = normalizeRelPath(node.sourcePath);
        if (nodePath === normalized) {
          resolved.add(node.id);
        }
      }
    }
    return [...resolved].sort((a, b) => a.localeCompare(b));
  }

  private emit(events: ChangeEvent[], scanKind: LiveWatchScanKind): LiveWatchEvent {
    const affectedUrnSet = new Set<GraphUrn>();
    for (const evt of events) {
      for (const urn of evt.targetUrns) {
        affectedUrnSet.add(urn);
      }
      if (evt.sourcePath) {
        for (const urn of this.resolveTargetUrns(evt.sourcePath)) {
          affectedUrnSet.add(urn);
        }
      }
    }

    const affectedUrns = [...affectedUrnSet].sort((a, b) => a.localeCompare(b));
    const impactReport = analyzeImpact(this.graphStore, affectedUrns, {
      maxDepth: this.maxDepth,
    });
    const detectedAt = new Date().toISOString();
    this.totalEvents += events.length;

    const payload: LiveWatchEvent = {
      events,
      affectedUrns,
      impactReport,
      scanKind,
      detectedAt,
    };

    for (const listener of [...this.listeners]) {
      listener(payload);
    }
    return payload;
  }

  onEvent(listener: LiveWatchListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  scanOnce(scanKind: LiveWatchScanKind = 'manual-scan'): LiveWatchEvent | null {
    if (!this.baselineInitialized) {
      this.captureBaseline();
    }

    this.refreshTrackedPaths();
    if (this.running && this.useFsWatch) {
      this.syncDirectoryWatchers();
    }
    const nowIso = new Date().toISOString();
    this.totalScans += 1;
    this.lastScanAt = nowIso;

    const prevTrackedHashes = this.previousFileHashes;
    const currentFileHashes = captureFileSnapshot(this.rootDir, [...this.trackedPaths]);
    const fileEvents = this.changeDetector.detectFileChanges(prevTrackedHashes, currentFileHashes, {
      actor: this.actor,
      timestamp: nowIso,
      store: this.graphStore,
    });
    this.previousFileHashes = currentFileHashes;

    const events: ChangeEvent[] = [...fileEvents];
    const fileEventPaths = new Set(
      fileEvents.map((e) => (e.sourcePath ? normalizeRelPath(e.sourcePath) : '')).filter(Boolean),
    );

    const gitEntries = this.readGitWorkingEntries();
    const nextGitFileHashes: Record<string, string | null> = Object.create(null) as Record<
      string,
      string | null
    >;

    const realRoot = resolveRealRoot(this.rootDir);
    for (const entry of gitEntries) {
      const normalized = entry.relPath;
      const fullPath = path.resolve(this.rootDir, normalized);
      let isRegularFile = false;
      let containedRealPath: string | null = null;
      if (entry.kind !== 'deleted') {
        containedRealPath = resolveContainedRealPath(realRoot, fullPath);
        if (!containedRealPath) {
          // Carbon R6 D7: Skip escaping/dangling symlinks — never read, hash, or emit
          continue;
        }
        try {
          isRegularFile = statSync(containedRealPath).isFile();
        } catch {
          isRegularFile = false;
        }
      }

      const currentHash = isRegularFile && containedRealPath ? hashFile(containedRealPath) : null;
      nextGitFileHashes[normalized] = currentHash;

      if (fileEventPaths.has(normalized)) {
        continue;
      }

      const hasPrevTracked = Object.prototype.hasOwnProperty.call(prevTrackedHashes, normalized);
      const hasPrevGit = Object.prototype.hasOwnProperty.call(
        this.previousGitFileHashes,
        normalized,
      );
      const prevKnownHash: string | null | undefined = hasPrevTracked
        ? prevTrackedHashes[normalized]
        : hasPrevGit
          ? this.previousGitFileHashes[normalized]
          : undefined;

      if (currentHash === null) {
        if (entry.kind !== 'deleted' || prevKnownHash === null) {
          continue;
        }
        const delEvent = this.changeDetector.recordEvent(
          {
            channel: 'git-diff',
            kind: 'deleted',
            actor: 'git-watcher',
            timestamp: nowIso,
            sourcePath: normalized,
            summary: `Git deleted ${normalized}`,
            metadata: { statusCode: entry.statusCode },
          },
          this.graphStore,
        );
        events.push(delEvent);
        continue;
      }

      // Only emit if content SHA-256 hash actually changed since the previous scan
      if (prevKnownHash === currentHash) {
        continue;
      }

      const gitEvent = this.changeDetector.recordEvent(
        {
          channel: 'git-diff',
          kind: entry.kind,
          actor: 'git-watcher',
          timestamp: nowIso,
          sourcePath: normalized,
          summary:
            entry.kind === 'renamed' && entry.oldPath
              ? `Renamed ${entry.oldPath} -> ${normalized}`
              : `Git ${entry.kind} ${normalized}`,
          metadata: {
            statusCode: entry.statusCode,
            ...(entry.oldPath
              ? {
                  oldPath: entry.oldPath,
                  newPath: normalized,
                  previousPath: entry.oldPath,
                }
              : {}),
          },
        },
        this.graphStore,
      );

      this.trackedPaths.add(normalized);
      this.previousFileHashes[normalized] = currentHash;
      events.push(gitEvent);
    }

    for (const [relPath, prevHash] of Object.entries(this.previousGitFileHashes)) {
      if (Object.prototype.hasOwnProperty.call(nextGitFileHashes, relPath)) {
        continue;
      }
      if (fileEventPaths.has(relPath)) {
        continue;
      }

      const fullPath = path.resolve(this.rootDir, relPath);
      const relToRoot = path.relative(this.rootDir, fullPath);
      if (
        !relToRoot ||
        relToRoot === '..' ||
        relToRoot.startsWith(`..${path.sep}`) ||
        relToRoot.startsWith('../') ||
        path.isAbsolute(relToRoot)
      ) {
        continue;
      }

      const containedRealPath = resolveContainedRealPath(realRoot, fullPath);
      if (!containedRealPath) {
        let existsOnDisk = false;
        try {
          lstatSync(fullPath);
          existsOnDisk = true;
        } catch {
          existsOnDisk = false;
        }
        if (!existsOnDisk && prevHash !== null) {
          const delEvent = this.changeDetector.recordEvent(
            {
              channel: 'git-diff',
              kind: 'deleted',
              actor: 'git-watcher',
              timestamp: nowIso,
              sourcePath: relPath,
              summary: `Git deleted ${relPath}`,
              metadata: { statusCode: 'D', vanishedFromGitStatus: true },
            },
            this.graphStore,
          );
          events.push(delEvent);
        }
        continue;
      }

      let isRegularFile = false;
      try {
        isRegularFile = statSync(containedRealPath).isFile();
      } catch {
        isRegularFile = false;
      }
      if (!isRegularFile) {
        continue;
      }

      const currentHash = hashFile(containedRealPath);
      if (currentHash === null || currentHash === prevHash) {
        continue;
      }

      const revertEvent = this.changeDetector.recordEvent(
        {
          channel: 'git-diff',
          kind: 'modified',
          actor: 'git-watcher',
          timestamp: nowIso,
          sourcePath: relPath,
          summary: `Git modified ${relPath}`,
          metadata: { statusCode: 'M', revertedToHead: true },
        },
        this.graphStore,
      );
      this.trackedPaths.add(relPath);
      this.previousFileHashes[relPath] = currentHash;
      events.push(revertEvent);
    }

    this.previousGitFileHashes = nextGitFileHashes;

    if (events.length === 0) {
      return null;
    }

    return this.emit(events, scanKind);
  }

  ingestChannelChange(input: ChannelChangeInput): LiveWatchEvent {
    const resolvedUrns = this.resolveTargetUrns(input.sourcePath, input.targetUrns);
    const event = this.changeDetector.recordEvent(
      {
        channel: input.channel,
        kind: input.kind,
        sourcePath: input.sourcePath ? normalizeRelPath(input.sourcePath) : undefined,
        summary: input.summary,
        targetUrns: resolvedUrns,
        actor: input.actor ?? this.actor,
        timestamp: input.timestamp ?? new Date().toISOString(),
        metadata: input.metadata,
      },
      this.graphStore,
    );
    this.lastScanAt = event.timestamp;
    return this.emit([event], 'channel-ingest');
  }

  private computeWatchDirectories(): string[] {
    const dirs = new Set<string>();
    const visitedRealDirs = new Set<string>();
    const realRoot = resolveRealRoot(this.rootDir);

    // Seed rootDir first when watching root so root-pointing symlinks in subdirectories
    // are deduplicated by canonical realpath before any subdirectory recursion.
    const shouldWatchRootDirectly =
      existsSync(this.rootDir) &&
      (this.watchPaths.length === 0 || this.watchPaths.some((p) => p === '' || p === '.'));
    if (shouldWatchRootDirectly) {
      dirs.add(this.rootDir);
    }
    // Always seed realRoot in visitedRealDirs before recursing subdirectories so a symlink
    // pointing back to rootDir is never watched a second time.
    visitedRealDirs.add(realRoot);

    for (const rel of this.watchPaths) {
      if (rel === '' || rel === '.') {
        let rootEntries: string[];
        try {
          rootEntries = readdirSync(this.rootDir);
        } catch {
          rootEntries = [];
        }
        for (const name of rootEntries) {
          if (dirs.size >= this.maxWatchedDirs) break;
          if (IGNORED_DIR_NAMES.has(name)) continue;
          const childFull = path.join(this.rootDir, name);
          try {
            const childReal = resolveContainedRealPath(realRoot, childFull);
            if (childReal && !visitedRealDirs.has(childReal) && statSync(childReal).isDirectory()) {
              safeCollectDirs(
                this.rootDir,
                name,
                dirs,
                visitedRealDirs,
                realRoot,
                this.maxWatchedDirs,
              );
            }
          } catch {
            // Ignore transient entries
          }
        }
        continue;
      }
      safeCollectDirs(this.rootDir, rel, dirs, visitedRealDirs, realRoot, this.maxWatchedDirs);
    }
    for (const rel of this.discoveredWatchDirs) {
      safeCollectDirs(this.rootDir, rel, dirs, visitedRealDirs, realRoot, this.maxWatchedDirs);
    }
    for (const rel of this.trackedPaths) {
      const full = path.resolve(this.rootDir, rel);
      let dir: string;
      try {
        dir = existsSync(full) && statSync(full).isDirectory() ? full : path.dirname(full);
      } catch {
        dir = path.dirname(full);
      }
      if (!existsSync(dir)) continue;
      const dirRel = normalizeRelPath(path.relative(this.rootDir, dir));
      if (dirRel.startsWith('..')) continue;
      if (dirRel.length > 0) {
        // Also discover newly created subdirectories under watched parent directories
        // even when options.watchPaths was omitted and only trackedRelativePaths was supplied.
        safeCollectDirs(this.rootDir, dirRel, dirs, visitedRealDirs, realRoot, this.maxWatchedDirs);
      } else {
        dirs.add(this.rootDir);
      }
    }
    if (this.watchPaths.length === 0 && existsSync(this.rootDir)) {
      let rootEntries: string[];
      try {
        rootEntries = readdirSync(this.rootDir);
      } catch {
        rootEntries = [];
      }
      for (const name of rootEntries) {
        if (dirs.size >= this.maxWatchedDirs) break;
        if (DEFAULT_ROOT_WATCH_IGNORED_DIR_NAMES.has(name)) continue;
        const childFull = path.join(this.rootDir, name);
        try {
          const childReal = resolveContainedRealPath(realRoot, childFull);
          if (childReal && !visitedRealDirs.has(childReal) && statSync(childReal).isDirectory()) {
            safeCollectDirs(
              this.rootDir,
              name,
              dirs,
              visitedRealDirs,
              realRoot,
              this.maxWatchedDirs,
              DEFAULT_ROOT_WATCH_IGNORED_DIR_NAMES,
            );
          }
        } catch {
          // Ignore transient entries
        }
      }
    }
    if (dirs.size === 0 && existsSync(this.rootDir)) {
      dirs.add(this.rootDir);
    }
    return [...dirs].sort((a, b) => a.localeCompare(b));
  }

  private scheduleDebouncedScan(): void {
    if (!this.running) return;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(
      () => {
        this.debounceTimer = null;
        if (!this.running) return;
        try {
          this.scanOnce('fs-watch');
        } catch {
          // Ignore transient filesystem errors during debounced fs.watch scan
        }
      },
      Math.max(0, this.debounceMs),
    );
  }

  private syncDirectoryWatchers(): void {
    if (!this.running || !this.useFsWatch) return;

    // Tear down watchers for directories that no longer exist
    for (const [watchedDir, watcher] of [...this.watchers.entries()]) {
      if (!existsSync(watchedDir)) {
        try {
          watcher.close();
        } catch {
          // Ignore already-closed watchers
        }
        this.watchers.delete(watchedDir);
      }
    }

    const realRoot = resolveRealRoot(this.rootDir);
    const activeRealDirs = new Set<string>();
    for (const watchedDir of this.watchers.keys()) {
      const resolved = resolveContainedRealPath(realRoot, watchedDir);
      if (resolved) activeRealDirs.add(resolved);
    }

    for (const dir of this.computeWatchDirectories()) {
      if (this.watchers.has(dir)) continue;
      if (this.watchers.size >= this.maxWatchedDirs) break;
      const canonicalDir = resolveContainedRealPath(realRoot, dir);
      if (!canonicalDir || activeRealDirs.has(canonicalDir)) continue;
      activeRealDirs.add(canonicalDir);
      try {
        const watcher = watch(dir, (_eventType, filename) => {
          if (!this.running) return;
          if (typeof filename === 'string' && filename.length > 0) {
            const firstSegment = filename.split(/[\\/]/)[0] ?? '';
            const ignoredSet =
              this.watchPaths.length === 0
                ? DEFAULT_ROOT_WATCH_IGNORED_DIR_NAMES
                : IGNORED_DIR_NAMES;
            if (ignoredSet.has(firstSegment)) return;
            const fullPath = path.join(dir, filename);
            const rel = normalizeRelPath(path.relative(this.rootDir, fullPath));
            if (rel && !rel.startsWith('..')) {
              let entryExists = false;
              try {
                lstatSync(fullPath);
                entryExists = true;
              } catch {
                entryExists = false;
              }
              if (entryExists) {
                const containedRealPath = resolveContainedRealPath(realRoot, fullPath);
                if (!containedRealPath) {
                  // Carbon R6 D7: Reject escaping/dangling file or directory symlinks in fs.watch
                  return;
                }
                try {
                  const st = statSync(containedRealPath);
                  if (st.isFile()) {
                    const hasGitRepo =
                      this.includeGitDiff && existsSync(path.join(this.rootDir, '.git'));
                    if (!hasGitRepo || this.trackedPaths.has(rel)) {
                      this.trackedPaths.add(rel);
                    }
                  } else if (st.isDirectory() && containedRealPath !== realRoot) {
                    // Never add directories to trackedPaths (would cause EISDIR on file read);
                    // record discovered subdir, collect any files inside, and attach child watchers cleanly.
                    this.discoveredWatchDirs.add(rel);
                    safeCollectFiles(this.rootDir, rel, this.trackedPaths);
                    this.syncDirectoryWatchers();
                  }
                } catch {
                  // Entry may have been deleted/renamed transiently; scanOnce handles deletions
                }
              }
            }
          }
          this.scheduleDebouncedScan();
        });
        watcher.on('error', () => {
          // Gracefully ignore transient watcher errors during directory teardown
        });
        this.watchers.set(dir, watcher);
      } catch {
        // Directory unavailable for fs.watch; fallback polling / scanOnce remains active
      }
    }
  }

  start(): LiveWatcherStatus {
    if (this.running) {
      return this.getStatus();
    }

    this.refreshTrackedPaths();
    if (!this.baselineInitialized) {
      this.captureBaseline();
    } else if (!this.includeGitDiff || !existsSync(path.join(this.rootDir, '.git'))) {
      // Seed hashes for any pre-existing non-git files discovered before start()
      // so editing them emits 'modified' instead of 'added'.
      const missingPaths = [...this.trackedPaths].filter(
        (rel) => !Object.prototype.hasOwnProperty.call(this.previousFileHashes, rel),
      );
      if (missingPaths.length > 0) {
        const seeded = captureFileSnapshot(this.rootDir, missingPaths);
        for (const [rel, hash] of Object.entries(seeded)) {
          this.previousFileHashes[rel] = hash;
        }
      }
    }
    this.running = true;

    if (this.useFsWatch) {
      this.syncDirectoryWatchers();
    }

    if (this.pollIntervalMs > 0) {
      this.pollTimer = setInterval(() => {
        if (!this.running) return;
        try {
          this.scanOnce('poll');
        } catch {
          // Ignore transient filesystem errors during poll scan
        }
      }, this.pollIntervalMs);
    }

    return this.getStatus();
  }

  stop(): LiveWatcherStatus {
    this.running = false;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {
        // Ignore already-closed watchers
      }
    }
    this.watchers.clear();
    return this.getStatus();
  }

  getStatus(): LiveWatcherStatus {
    return {
      running: this.running,
      osServiceInstalled: false,
      watchedDirsCount: this.watchers.size,
      totalScans: this.totalScans,
      totalEvents: this.totalEvents,
      lastScanAt: this.lastScanAt,
      trackedFileCount: this.trackedPaths.size,
    };
  }
}

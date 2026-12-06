import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import {
  ChangeDetector,
  captureFileSnapshot,
  hashFile,
  type ChangeChannel,
  type ChangeEvent,
  type ChangeKind,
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
const DEFAULT_MAX_WATCHED_DIRS = 256;

function normalizeRelPath(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function safeCollectFiles(rootDir: string, entryRelPath: string, out: Set<string>): void {
  const fullPath = path.resolve(rootDir, entryRelPath);
  if (!existsSync(fullPath)) return;
  let stat;
  try {
    stat = statSync(fullPath);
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

  let entries: string[];
  try {
    entries = readdirSync(fullPath);
  } catch {
    return;
  }
  for (const name of entries) {
    if (IGNORED_DIR_NAMES.has(name)) continue;
    const childFull = path.join(fullPath, name);
    const childRel = normalizeRelPath(path.relative(rootDir, childFull));
    if (!childRel || childRel.startsWith('..')) continue;
    safeCollectFiles(rootDir, childRel, out);
  }
}

function safeCollectDirs(rootDir: string, entryRelPath: string, out: Set<string>): void {
  const fullPath = path.resolve(rootDir, entryRelPath);
  if (!existsSync(fullPath)) return;
  let stat;
  try {
    stat = statSync(fullPath);
  } catch {
    return;
  }
  if (stat.isFile()) {
    out.add(path.dirname(fullPath));
    return;
  }
  if (!stat.isDirectory()) return;
  out.add(fullPath);

  let entries: string[];
  try {
    entries = readdirSync(fullPath);
  } catch {
    return;
  }
  for (const name of entries) {
    if (IGNORED_DIR_NAMES.has(name)) continue;
    const childFull = path.join(fullPath, name);
    try {
      if (statSync(childFull).isDirectory()) {
        safeCollectDirs(rootDir, path.relative(rootDir, childFull), out);
      }
    } catch {
      // Ignore transient filesystem entries
    }
  }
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
  private readonly listeners = new Set<LiveWatchListener>();
  private readonly watchers = new Map<string, FSWatcher>();

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private baselineInitialized = false;
  private previousFileHashes: Record<string, string> = {};
  private previousGitDiffOutput = '';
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
    for (const node of this.graphStore.listNodes()) {
      if (node.sourcePath) {
        const normalized = normalizeRelPath(node.sourcePath);
        if (normalized && !normalized.startsWith('..')) {
          this.trackedPaths.add(normalized);
        }
      }
    }

    for (const watchRel of this.watchPaths) {
      safeCollectFiles(this.rootDir, watchRel, this.trackedPaths);
    }
  }

  private readGitWorkingDiff(): string {
    if (!this.includeGitDiff) return '';
    if (!existsSync(path.join(this.rootDir, '.git'))) return '';
    try {
      const output = execFileSync(
        'git',
        ['diff', '--name-status', 'HEAD'],
        {
          cwd: this.rootDir,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      );
      return output.trim();
    } catch {
      try {
        const output = execFileSync(
          'git',
          ['diff', '--name-status'],
          {
            cwd: this.rootDir,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
          },
        );
        return output.trim();
      } catch {
        return '';
      }
    }
  }

  private captureBaseline(): void {
    this.previousFileHashes = captureFileSnapshot(this.rootDir, [...this.trackedPaths]);
    this.previousGitDiffOutput = this.readGitWorkingDiff();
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

    const currentFileHashes = captureFileSnapshot(this.rootDir, [...this.trackedPaths]);
    const fileEvents = this.changeDetector.detectFileChanges(
      this.previousFileHashes,
      currentFileHashes,
      {
        actor: this.actor,
        timestamp: nowIso,
        store: this.graphStore,
      },
    );
    this.previousFileHashes = currentFileHashes;

    const events: ChangeEvent[] = [...fileEvents];
    const fileEventPaths = new Set(
      fileEvents.map((e) => (e.sourcePath ? normalizeRelPath(e.sourcePath) : '')).filter(Boolean),
    );

    const currentGitDiff = this.readGitWorkingDiff();
    if (currentGitDiff !== this.previousGitDiffOutput) {
      this.previousGitDiffOutput = currentGitDiff;
      if (currentGitDiff.length > 0) {
        const gitEvents = this.changeDetector.detectGitChanges(currentGitDiff, {
          actor: 'git-watcher',
          timestamp: nowIso,
          store: this.graphStore,
        });
        for (const ge of gitEvents) {
          const normalized = ge.sourcePath ? normalizeRelPath(ge.sourcePath) : '';
          if (normalized && !fileEventPaths.has(normalized)) {
            this.trackedPaths.add(normalized);
            // Seed previousFileHashes so the immediate next scanOnce() does not emit a
            // spurious source-file "added" event for this already-reported git-diff file.
            const seededHash = hashFile(path.join(this.rootDir, normalized));
            if (seededHash !== null) {
              this.previousFileHashes[normalized] = seededHash;
            }
            events.push(ge);
          }
        }
      }
    }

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
    for (const rel of this.watchPaths) {
      safeCollectDirs(this.rootDir, rel, dirs);
    }
    for (const rel of this.trackedPaths) {
      const full = path.resolve(this.rootDir, rel);
      const dir = existsSync(full) && statSync(full).isDirectory() ? full : path.dirname(full);
      if (existsSync(dir)) {
        dirs.add(dir);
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
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (!this.running) return;
      try {
        this.scanOnce('fs-watch');
      } catch {
        // Ignore transient filesystem errors during debounced fs.watch scan
      }
    }, Math.max(0, this.debounceMs));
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

    for (const dir of this.computeWatchDirectories()) {
      if (this.watchers.has(dir)) continue;
      if (this.watchers.size >= this.maxWatchedDirs) break;
      try {
        const watcher = watch(dir, (_eventType, filename) => {
          if (!this.running) return;
          if (typeof filename === 'string' && filename.length > 0) {
            const firstSegment = filename.split(/[\\/]/)[0] ?? '';
            if (IGNORED_DIR_NAMES.has(firstSegment)) return;
            const fullPath = path.join(dir, filename);
            const rel = normalizeRelPath(path.relative(this.rootDir, fullPath));
            if (rel && !rel.startsWith('..')) {
              try {
                const st = statSync(fullPath);
                if (st.isFile()) {
                  this.trackedPaths.add(rel);
                } else if (st.isDirectory()) {
                  // Never add directories to trackedPaths (would cause EISDIR on file read);
                  // collect any files inside and attach child directory watchers cleanly.
                  safeCollectFiles(this.rootDir, rel, this.trackedPaths);
                  this.syncDirectoryWatchers();
                }
              } catch {
                // Entry may have been deleted/renamed transiently; scanOnce handles deletions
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

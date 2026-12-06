import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { GraphUrn } from './contracts.js';
import type { TripleGraphStore } from './graph-store.js';

export type ChangeChannel =
  | 'source-file'
  | 'git-diff'
  | 'requirement-event'
  | 'doc-edit'
  | 'studio-edit'
  | 'figma-readback'
  | 'external-library'
  | 'test-outcome'
  | 'agent-edit';

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'renamed' | 'updated';

export interface ChangeEvent {
  id: string;
  channel: ChangeChannel;
  kind: ChangeKind;
  timestamp: string;
  actor: string;
  targetUrns: GraphUrn[];
  sourcePath?: string;
  beforeHash?: string;
  afterHash?: string;
  summary: string;
  offline?: boolean;
  metadata?: Record<string, unknown>;
}

export interface SnapshotState {
  capturedAt: string;
  fileHashes: Record<string, string>;
  nodeFingerprints: Record<string, string>;
  externalVersions: Record<string, string>;
  remoteRevisions?: Record<string, string>;
}

export interface OfflineReconciliationReport {
  reconciledAt: string;
  missedEvents: ChangeEvent[];
  divergedTargets: Array<{
    target: string;
    channel: ChangeChannel;
    lastSynced: string | null;
    current: string | null;
    targetUrns: GraphUrn[];
  }>;
  affectedUrns: GraphUrn[];
}

export function hashContent(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

export function hashFile(filePath: string): string | null {
  if (!existsSync(filePath)) return null;
  return hashContent(readFileSync(filePath));
}

export function captureFileSnapshot(
  rootDir: string,
  relativePaths: string[],
): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const rel of [...relativePaths].sort()) {
    const normalized = rel.split(path.sep).join('/');
    const digest = hashFile(path.join(rootDir, rel));
    if (digest !== null) {
      hashes[normalized] = digest;
    }
  }
  return hashes;
}

export function captureGraphNodeFingerprints(
  store: TripleGraphStore,
): Record<string, string> {
  const fingerprints: Record<string, string> = {};
  for (const node of store.listNodes()) {
    const payload = JSON.stringify({
      title: node.title,
      summary: node.summary,
      status: node.status,
      version: node.version,
      sha256: node.sha256,
      sourcePath: node.sourcePath,
      metadata: node.metadata,
    });
    fingerprints[node.id] = hashContent(payload);
  }
  return fingerprints;
}

function isDocumentationPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.mdx') || lower.startsWith('docs/');
}

export class ChangeDetector {
  private readonly history: ChangeEvent[] = [];
  private sequence = 0;

  private nextId(channel: ChangeChannel): string {
    this.sequence += 1;
    return `chg_${channel}_${String(this.sequence).padStart(4, '0')}`;
  }

  private resolveUrnsForPath(store: TripleGraphStore | undefined, sourcePath?: string): GraphUrn[] {
    if (!store || !sourcePath) return [];
    const normalized = sourcePath.replace(/\\/g, '/');
    return store
      .listNodes()
      .filter((node) => node.sourcePath === normalized)
      .map((node) => node.id);
  }

  recordEvent(
    input: Omit<ChangeEvent, 'id' | 'timestamp' | 'targetUrns'> & {
      id?: string;
      timestamp?: string;
      targetUrns?: GraphUrn[];
    },
    store?: TripleGraphStore,
  ): ChangeEvent {
    const resolvedUrns = new Set<GraphUrn>(input.targetUrns ?? []);
    if (input.sourcePath) {
      for (const urn of this.resolveUrnsForPath(store, input.sourcePath)) {
        resolvedUrns.add(urn);
      }
    }
    const event: ChangeEvent = {
      id: input.id ?? this.nextId(input.channel),
      channel: input.channel,
      kind: input.kind,
      timestamp: input.timestamp ?? new Date().toISOString(),
      actor: input.actor,
      targetUrns: [...resolvedUrns].sort((a, b) => a.localeCompare(b)),
      sourcePath: input.sourcePath,
      beforeHash: input.beforeHash,
      afterHash: input.afterHash,
      summary: input.summary,
      offline: input.offline,
      metadata: input.metadata ? { ...input.metadata } : undefined,
    };
    this.history.push(event);
    return event;
  }

  detectFileChanges(
    previousHashes: Record<string, string>,
    currentHashes: Record<string, string>,
    options?: {
      actor?: string;
      timestamp?: string;
      offline?: boolean;
      store?: TripleGraphStore;
    },
  ): ChangeEvent[] {
    const actor = options?.actor ?? 'file-watcher';
    const timestamp = options?.timestamp ?? new Date().toISOString();
    const allPaths = new Set([
      ...Object.keys(previousHashes),
      ...Object.keys(currentHashes),
    ]);
    const events: ChangeEvent[] = [];

    for (const filePath of [...allPaths].sort()) {
      const prev = previousHashes[filePath];
      const curr = currentHashes[filePath];
      if (prev === curr) continue;

      const channel: ChangeChannel = isDocumentationPath(filePath)
        ? 'doc-edit'
        : 'source-file';

      if (prev === undefined && curr !== undefined) {
        events.push(
          this.recordEvent(
            {
              channel,
              kind: 'added',
              actor,
              timestamp,
              sourcePath: filePath,
              afterHash: curr,
              summary: `Added ${filePath}`,
              offline: options?.offline,
            },
            options?.store,
          ),
        );
      } else if (prev !== undefined && curr === undefined) {
        events.push(
          this.recordEvent(
            {
              channel,
              kind: 'deleted',
              actor,
              timestamp,
              sourcePath: filePath,
              beforeHash: prev,
              summary: `Deleted ${filePath}`,
              offline: options?.offline,
            },
            options?.store,
          ),
        );
      } else {
        events.push(
          this.recordEvent(
            {
              channel,
              kind: 'modified',
              actor,
              timestamp,
              sourcePath: filePath,
              beforeHash: prev,
              afterHash: curr,
              summary: `Modified ${filePath}`,
              offline: options?.offline,
            },
            options?.store,
          ),
        );
      }
    }

    return events;
  }

  parseGitNameStatus(
    gitOutput: string,
    options?: { actor?: string; timestamp?: string; store?: TripleGraphStore },
  ): ChangeEvent[] {
    const actor = options?.actor ?? 'git';
    const timestamp = options?.timestamp ?? new Date().toISOString();
    const events: ChangeEvent[] = [];

    for (const rawLine of gitOutput.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(/\t+/);
      const statusCode = parts[0] ?? '';
      const firstPath = parts[1];
      const secondPath = parts[2];
      if (!firstPath) continue;

      if (statusCode.startsWith('R') && secondPath) {
        events.push(
          this.recordEvent(
            {
              channel: 'git-diff',
              kind: 'renamed',
              actor,
              timestamp,
              sourcePath: secondPath,
              summary: `Renamed ${firstPath} -> ${secondPath}`,
              metadata: { previousPath: firstPath, statusCode },
            },
            options?.store,
          ),
        );
        continue;
      }

      const kind: ChangeKind =
        statusCode === 'A'
          ? 'added'
          : statusCode === 'D'
            ? 'deleted'
            : 'modified';
      events.push(
        this.recordEvent(
          {
            channel: 'git-diff',
            kind,
            actor,
            timestamp,
            sourcePath: firstPath,
            summary: `Git ${kind} ${firstPath}`,
            metadata: { statusCode },
          },
          options?.store,
        ),
      );
    }
    return events;
  }

  reconcileOffline(
    lastSynced: SnapshotState,
    current: SnapshotState,
    options?: {
      queuedRemoteEvents?: Array<
        Omit<ChangeEvent, 'id' | 'timestamp' | 'targetUrns'> & {
          id?: string;
          timestamp?: string;
          targetUrns?: GraphUrn[];
        }
      >;
      store?: TripleGraphStore;
      reconciledAt?: string;
    },
  ): OfflineReconciliationReport {
    const reconciledAt = options?.reconciledAt ?? new Date().toISOString();
    const missedEvents: ChangeEvent[] = [];
    const divergedTargets: OfflineReconciliationReport['divergedTargets'] = [];

    const fileEvents = this.detectFileChanges(
      lastSynced.fileHashes,
      current.fileHashes,
      {
        actor: 'offline-reconciler',
        timestamp: reconciledAt,
        offline: true,
        store: options?.store,
      },
    );
    for (const evt of fileEvents) {
      missedEvents.push(evt);
      if (evt.sourcePath) {
        divergedTargets.push({
          target: evt.sourcePath,
          channel: evt.channel,
          lastSynced: evt.beforeHash ?? null,
          current: evt.afterHash ?? null,
          targetUrns: evt.targetUrns,
        });
      }
    }

    const allNodeIds = new Set([
      ...Object.keys(lastSynced.nodeFingerprints),
      ...Object.keys(current.nodeFingerprints),
    ]);
    for (const urnKey of [...allNodeIds].sort()) {
      const prev = lastSynced.nodeFingerprints[urnKey];
      const curr = current.nodeFingerprints[urnKey];
      if (prev === curr) continue;
      const urn = urnKey as GraphUrn;
      const kind: ChangeKind =
        prev === undefined ? 'added' : curr === undefined ? 'deleted' : 'modified';
      const evt = this.recordEvent({
        channel: 'requirement-event',
        kind,
        actor: 'offline-reconciler',
        timestamp: reconciledAt,
        targetUrns: [urn],
        beforeHash: prev,
        afterHash: curr,
        summary: `Offline graph node ${kind}: ${urn}`,
        offline: true,
      });
      missedEvents.push(evt);
      divergedTargets.push({
        target: urn,
        channel: 'requirement-event',
        lastSynced: prev ?? null,
        current: curr ?? null,
        targetUrns: [urn],
      });
    }

    const allExtLibs = new Set([
      ...Object.keys(lastSynced.externalVersions),
      ...Object.keys(current.externalVersions),
    ]);
    for (const lib of [...allExtLibs].sort()) {
      const prev = lastSynced.externalVersions[lib];
      const curr = current.externalVersions[lib];
      if (prev === curr) continue;
      const linkedUrns = options?.store
        ? options.store
            .listNodes({ kind: 'BenchmarkSource' })
            .filter((n) => n.slug === lib || n.title === lib)
            .map((n) => n.id)
        : [];
      const evt = this.recordEvent({
        channel: 'external-library',
        kind: prev === undefined ? 'added' : curr === undefined ? 'deleted' : 'updated',
        actor: 'offline-reconciler',
        timestamp: reconciledAt,
        targetUrns: linkedUrns,
        beforeHash: prev,
        afterHash: curr,
        summary: `External library "${lib}" changed (${prev ?? 'none'} -> ${curr ?? 'removed'})`,
        offline: true,
        metadata: { library: lib, previousVersion: prev, currentVersion: curr },
      });
      missedEvents.push(evt);
      divergedTargets.push({
        target: lib,
        channel: 'external-library',
        lastSynced: prev ?? null,
        current: curr ?? null,
        targetUrns: linkedUrns,
      });
    }

    const prevRevs = lastSynced.remoteRevisions ?? {};
    const currRevs = current.remoteRevisions ?? {};
    for (const remoteKey of [...new Set([...Object.keys(prevRevs), ...Object.keys(currRevs)])].sort()) {
      const prev = prevRevs[remoteKey];
      const curr = currRevs[remoteKey];
      if (prev === curr) continue;
      const channel: ChangeChannel = remoteKey.toLowerCase().includes('figma')
        ? 'figma-readback'
        : 'studio-edit';
      const evt = this.recordEvent({
        channel,
        kind: 'updated',
        actor: 'offline-reconciler',
        timestamp: reconciledAt,
        beforeHash: prev,
        afterHash: curr,
        summary: `Remote revision diverged for ${remoteKey} (${prev ?? 'none'} -> ${curr ?? 'none'})`,
        offline: true,
        metadata: { remoteKey },
      });
      missedEvents.push(evt);
      divergedTargets.push({
        target: remoteKey,
        channel,
        lastSynced: prev ?? null,
        current: curr ?? null,
        targetUrns: evt.targetUrns,
      });
    }

    for (const queued of options?.queuedRemoteEvents ?? []) {
      const evt = this.recordEvent(
        {
          ...queued,
          offline: true,
          timestamp: queued.timestamp ?? reconciledAt,
        },
        options?.store,
      );
      missedEvents.push(evt);
    }

    const affectedUrnSet = new Set<GraphUrn>();
    for (const evt of missedEvents) {
      for (const urn of evt.targetUrns) {
        affectedUrnSet.add(urn);
      }
    }

    return {
      reconciledAt,
      missedEvents,
      divergedTargets,
      affectedUrns: [...affectedUrnSet].sort((a, b) => a.localeCompare(b)),
    };
  }

  getHistory(filter?: {
    channel?: ChangeChannel;
    since?: string;
    targetUrn?: GraphUrn;
  }): ChangeEvent[] {
    return this.history.filter((evt) => {
      if (filter?.channel && evt.channel !== filter.channel) return false;
      if (filter?.since && evt.timestamp < filter.since) return false;
      if (filter?.targetUrn && !evt.targetUrns.includes(filter.targetUrn)) return false;
      return true;
    });
  }
}

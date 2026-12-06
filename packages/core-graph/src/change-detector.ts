import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { isGraphUrn, type GraphUrn } from './contracts.js';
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

export type OfflineDivergenceStatus =
  | 'local_only'
  | 'remote_only'
  | 'conflict'
  | 'synced';

export interface OfflineDivergenceEntry {
  target: string;
  channel: ChangeChannel;
  lastSynced: string | null;
  current: string | null;
  remote?: string | null;
  status?: OfflineDivergenceStatus;
  targetUrns: GraphUrn[];
}

export interface OfflineReconciliationReport {
  reconciledAt: string;
  missedEvents: ChangeEvent[];
  divergedTargets: OfflineDivergenceEntry[];
  conflicts: OfflineDivergenceEntry[];
  affectedUrns: GraphUrn[];
}

export function hashContent(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

export function resolveRealRoot(rootDir: string): string {
  try {
    return realpathSync(rootDir);
  } catch {
    return path.resolve(rootDir);
  }
}

export function resolveContainedRealPath(realRoot: string, fullPath: string): string | null {
  let realTarget: string;
  try {
    realTarget = realpathSync(fullPath);
  } catch {
    return null;
  }
  if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${path.sep}`)) {
    return null;
  }
  return realTarget;
}

export function hashFile(filePath: string): string | null {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) return null;
    return hashContent(readFileSync(filePath));
  } catch {
    return null;
  }
}

export function captureFileSnapshot(
  rootDir: string,
  relativePaths: string[],
): Record<string, string> {
  const hashes: Record<string, string> = {};
  const realRoot = resolveRealRoot(rootDir);
  for (const rel of [...relativePaths].sort()) {
    const normalized = rel.split(path.sep).join('/');
    const fullPath = path.resolve(rootDir, rel);
    const containedRealPath = resolveContainedRealPath(realRoot, fullPath);
    if (!containedRealPath) {
      continue;
    }
    const digest = hashFile(containedRealPath);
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

  private resolveUrnsForRemoteKey(
    store: TripleGraphStore | undefined,
    remoteKey: string,
    remoteKeyToUrns?: Record<string, GraphUrn[]>,
  ): GraphUrn[] {
    const resolved = new Set<GraphUrn>(remoteKeyToUrns?.[remoteKey] ?? []);
    if (isGraphUrn(remoteKey)) {
      resolved.add(remoteKey);
    }
    if (!store) {
      return [...resolved].sort((a, b) => a.localeCompare(b));
    }

    for (const urn of this.resolveUrnsForPath(store, remoteKey)) {
      resolved.add(urn);
    }

    const colonIndex = remoteKey.indexOf(':');
    const suffix = colonIndex >= 0 ? remoteKey.slice(colonIndex + 1) : '';
    const allNodes = store.listNodes();
    let storeHasExplicitRemoteMetadata = false;

    for (const node of allNodes) {
      const meta = node.metadata ?? {};
      const figmaFileKey = meta['figmaFileKey'];
      const figmaNodeId = meta['figmaNodeId'];
      const metaRemoteKey = meta['remoteKey'];
      const metaRemoteId = meta['remoteId'];
      const metaRemoteKeys = meta['remoteKeys'];

      if (
        typeof figmaFileKey === 'string' ||
        typeof figmaNodeId === 'string' ||
        typeof metaRemoteKey === 'string' ||
        typeof metaRemoteId === 'string' ||
        Array.isArray(metaRemoteKeys)
      ) {
        storeHasExplicitRemoteMetadata = true;
      }

      const matchesMetadata =
        metaRemoteKey === remoteKey ||
        metaRemoteId === remoteKey ||
        figmaFileKey === remoteKey ||
        figmaNodeId === remoteKey ||
        (suffix.length > 0 &&
          (figmaFileKey === suffix ||
            figmaNodeId === suffix ||
            metaRemoteKey === suffix ||
            metaRemoteId === suffix)) ||
        (Array.isArray(metaRemoteKeys) &&
          (metaRemoteKeys.includes(remoteKey) ||
            (suffix.length > 0 && metaRemoteKeys.includes(suffix))));

      const matchesNodeIdentity =
        node.slug === remoteKey ||
        node.title === remoteKey ||
        (suffix.length > 0 &&
          (node.slug === suffix || node.sourcePath === suffix)) ||
        (node.tags ?? []).includes(remoteKey);

      if (matchesMetadata || matchesNodeIdentity) {
        resolved.add(node.id);
      }
    }

    if (
      resolved.size === 0 &&
      !storeHasExplicitRemoteMetadata &&
      remoteKey.toLowerCase().startsWith('figma')
    ) {
      const dsNodes = store.listNodes({ scope: 'design-system' });
      const primaryDsNodes = dsNodes.filter(
        (n) => n.kind === 'DesignToken' || n.kind === 'Component',
      );
      for (const node of primaryDsNodes.length > 0 ? primaryDsNodes : dsNodes) {
        resolved.add(node.id);
      }
    }

    return [...resolved].sort((a, b) => a.localeCompare(b));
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
        const oldUrns = this.resolveUrnsForPath(options?.store, firstPath);
        const newUrns = this.resolveUrnsForPath(options?.store, secondPath);
        events.push(
          this.recordEvent(
            {
              channel: 'git-diff',
              kind: 'renamed',
              actor,
              timestamp,
              sourcePath: secondPath,
              targetUrns: [...new Set([...oldUrns, ...newUrns])],
              summary: `Renamed ${firstPath} -> ${secondPath}`,
              metadata: {
                oldPath: firstPath,
                newPath: secondPath,
                previousPath: firstPath,
                statusCode,
              },
            },
            options?.store,
          ),
        );
        continue;
      }

      if (statusCode.startsWith('C') && secondPath) {
        events.push(
          this.recordEvent(
            {
              channel: 'git-diff',
              kind: 'added',
              actor,
              timestamp,
              sourcePath: secondPath,
              summary: `Copied ${firstPath} -> ${secondPath}`,
              metadata: {
                copiedFrom: firstPath,
                oldPath: firstPath,
                newPath: secondPath,
                statusCode,
              },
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

  detectGitChanges(
    gitOutput: string,
    options?: { actor?: string; timestamp?: string; store?: TripleGraphStore },
  ): ChangeEvent[] {
    return this.parseGitNameStatus(gitOutput, options);
  }

  reconcileOfflineSnapshots(
    base: SnapshotState,
    local: SnapshotState,
    remote: SnapshotState,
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
      remoteKeyToUrns?: Record<string, GraphUrn[]>;
    },
  ): OfflineReconciliationReport {
    const reconciledAt = options?.reconciledAt ?? new Date().toISOString();
    const missedEvents: ChangeEvent[] = [];
    const divergedTargets: OfflineDivergenceEntry[] = [];
    const conflicts: OfflineDivergenceEntry[] = [];

    const recordTriWay = (params: {
      target: string;
      channel: ChangeChannel;
      baseVal: string | undefined;
      localVal: string | undefined;
      remoteVal: string | undefined;
      targetUrns: GraphUrn[];
      sourcePath?: string;
      summaryPrefix: string;
      metadata?: Record<string, unknown>;
    }): void => {
      const { target, channel, baseVal, localVal, remoteVal, targetUrns, sourcePath } = params;
      const localChanged = localVal !== baseVal;
      const remoteChanged = remoteVal !== baseVal;
      if (!localChanged && !remoteChanged) return;

      let status: OfflineDivergenceStatus;
      let kind: ChangeKind;
      let summary: string;

      if (localChanged && remoteChanged && localVal !== remoteVal) {
        status = 'conflict';
        kind = 'modified';
        summary = `Conflict on ${params.summaryPrefix}: local and remote diverged from base`;
      } else if (localChanged && remoteChanged && localVal === remoteVal) {
        status = 'synced';
        kind = localVal === undefined ? 'deleted' : baseVal === undefined ? 'added' : 'modified';
        summary = `Convergent change on ${params.summaryPrefix}`;
      } else if (localChanged) {
        status = 'local_only';
        kind = localVal === undefined ? 'deleted' : baseVal === undefined ? 'added' : 'modified';
        summary = `Local offline ${kind} on ${params.summaryPrefix}`;
      } else {
        status = 'remote_only';
        kind = remoteVal === undefined ? 'deleted' : baseVal === undefined ? 'added' : 'updated';
        summary = `Remote offline ${kind} on ${params.summaryPrefix}`;
      }

      const evt = this.recordEvent(
        {
          channel,
          kind,
          actor: 'offline-reconciler',
          timestamp: reconciledAt,
          targetUrns,
          sourcePath,
          beforeHash: baseVal,
          afterHash: status === 'remote_only' ? remoteVal : localVal,
          summary,
          offline: true,
          metadata: {
            ...params.metadata,
            divergenceStatus: status,
            conflict: status === 'conflict',
            localValue: localVal,
            remoteValue: remoteVal,
            baseValue: baseVal,
          },
        },
        options?.store,
      );
      missedEvents.push(evt);

      const entry: OfflineDivergenceEntry = {
        target,
        channel,
        lastSynced: baseVal ?? null,
        current: localVal ?? null,
        remote: remoteVal ?? null,
        status,
        targetUrns: evt.targetUrns,
      };
      divergedTargets.push(entry);
      if (status === 'conflict') {
        conflicts.push(entry);
      }
    };

    // 1. Files
    const allFiles = new Set([
      ...Object.keys(base.fileHashes),
      ...Object.keys(local.fileHashes),
      ...Object.keys(remote.fileHashes),
    ]);
    for (const filePath of [...allFiles].sort()) {
      const channel: ChangeChannel = isDocumentationPath(filePath)
        ? 'doc-edit'
        : 'source-file';
      recordTriWay({
        target: filePath,
        channel,
        baseVal: base.fileHashes[filePath],
        localVal: local.fileHashes[filePath],
        remoteVal: remote.fileHashes[filePath],
        targetUrns: this.resolveUrnsForPath(options?.store, filePath),
        sourcePath: filePath,
        summaryPrefix: filePath,
      });
    }

    // 2. Graph node fingerprints
    const allNodes = new Set([
      ...Object.keys(base.nodeFingerprints),
      ...Object.keys(local.nodeFingerprints),
      ...Object.keys(remote.nodeFingerprints),
    ]);
    for (const urnKey of [...allNodes].sort()) {
      const urn = urnKey as GraphUrn;
      recordTriWay({
        target: urn,
        channel: 'requirement-event',
        baseVal: base.nodeFingerprints[urnKey],
        localVal: local.nodeFingerprints[urnKey],
        remoteVal: remote.nodeFingerprints[urnKey],
        targetUrns: [urn],
        summaryPrefix: `graph node ${urn}`,
      });
    }

    // 3. External libraries
    const allLibs = new Set([
      ...Object.keys(base.externalVersions),
      ...Object.keys(local.externalVersions),
      ...Object.keys(remote.externalVersions),
    ]);
    for (const lib of [...allLibs].sort()) {
      const linkedUrns = options?.store
        ? options.store
            .listNodes({ kind: 'BenchmarkSource' })
            .filter((n) => n.slug === lib || n.title === lib)
            .map((n) => n.id)
        : [];
      recordTriWay({
        target: lib,
        channel: 'external-library',
        baseVal: base.externalVersions[lib],
        localVal: local.externalVersions[lib],
        remoteVal: remote.externalVersions[lib],
        targetUrns: linkedUrns,
        summaryPrefix: `external library "${lib}"`,
        metadata: { library: lib },
      });
    }

    // 4. Remote revisions (e.g. Figma / Studio)
    const baseRevs = base.remoteRevisions ?? {};
    const localRevs = local.remoteRevisions ?? {};
    const remoteRevs = remote.remoteRevisions ?? {};
    const allRevs = new Set([
      ...Object.keys(baseRevs),
      ...Object.keys(localRevs),
      ...Object.keys(remoteRevs),
    ]);
    for (const remoteKey of [...allRevs].sort()) {
      const channel: ChangeChannel = remoteKey.toLowerCase().includes('figma')
        ? 'figma-readback'
        : 'studio-edit';
      const resolvedUrns = this.resolveUrnsForRemoteKey(
        options?.store,
        remoteKey,
        options?.remoteKeyToUrns,
      );
      recordTriWay({
        target: remoteKey,
        channel,
        baseVal: baseRevs[remoteKey],
        localVal: localRevs[remoteKey],
        remoteVal: remoteRevs[remoteKey],
        targetUrns: resolvedUrns,
        summaryPrefix: `remote revision ${remoteKey}`,
        metadata: { remoteKey },
      });
    }

    // 5. Queued remote events (detect overlap with local_only divergence as conflict)
    for (const queued of options?.queuedRemoteEvents ?? []) {
      const remoteKeyMeta =
        typeof queued.metadata?.['remoteKey'] === 'string'
          ? queued.metadata['remoteKey']
          : undefined;
      const inferredUrns = remoteKeyMeta
        ? this.resolveUrnsForRemoteKey(
            options?.store,
            remoteKeyMeta,
            options?.remoteKeyToUrns,
          )
        : [];
      const evt = this.recordEvent(
        {
          ...queued,
          targetUrns: [...new Set([...(queued.targetUrns ?? []), ...inferredUrns])],
          offline: true,
          timestamp: queued.timestamp ?? reconciledAt,
        },
        options?.store,
      );
      missedEvents.push(evt);

      for (const entry of divergedTargets) {
        if (entry.status !== 'local_only') continue;
        const pathMatch = evt.sourcePath !== undefined && evt.sourcePath === entry.target;
        const urnMatch =
          evt.targetUrns.length > 0 &&
          evt.targetUrns.some((u) => entry.targetUrns.includes(u));
        if (pathMatch || urnMatch) {
          entry.status = 'conflict';
          entry.remote = evt.afterHash ?? evt.id;
          if (!conflicts.includes(entry)) {
            conflicts.push(entry);
          }
        }
      }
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
      conflicts,
      affectedUrns: [...affectedUrnSet].sort((a, b) => a.localeCompare(b)),
    };
  }

  reconcileOffline(
    lastSynced: SnapshotState,
    current: SnapshotState,
    options?: {
      remote?: SnapshotState;
      queuedRemoteEvents?: Array<
        Omit<ChangeEvent, 'id' | 'timestamp' | 'targetUrns'> & {
          id?: string;
          timestamp?: string;
          targetUrns?: GraphUrn[];
        }
      >;
      store?: TripleGraphStore;
      reconciledAt?: string;
      remoteKeyToUrns?: Record<string, GraphUrn[]>;
    },
  ): OfflineReconciliationReport {
    if (options?.remote) {
      return this.reconcileOfflineSnapshots(lastSynced, current, options.remote, options);
    }

    const reconciledAt = options?.reconciledAt ?? new Date().toISOString();
    const missedEvents: ChangeEvent[] = [];
    const divergedTargets: OfflineDivergenceEntry[] = [];
    const conflicts: OfflineDivergenceEntry[] = [];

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
          status: 'local_only',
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
        status: 'local_only',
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
        status: 'remote_only',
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
      const resolvedUrns = this.resolveUrnsForRemoteKey(
        options?.store,
        remoteKey,
        options?.remoteKeyToUrns,
      );
      const evt = this.recordEvent(
        {
          channel,
          kind: 'updated',
          actor: 'offline-reconciler',
          timestamp: reconciledAt,
          targetUrns: resolvedUrns,
          beforeHash: prev,
          afterHash: curr,
          summary: `Remote revision diverged for ${remoteKey} (${prev ?? 'none'} -> ${curr ?? 'none'})`,
          offline: true,
          metadata: { remoteKey },
        },
        options?.store,
      );
      missedEvents.push(evt);
      divergedTargets.push({
        target: remoteKey,
        channel,
        lastSynced: prev ?? null,
        current: curr ?? null,
        remote: curr ?? null,
        status: 'remote_only',
        targetUrns: evt.targetUrns,
      });
    }

    for (const queued of options?.queuedRemoteEvents ?? []) {
      const remoteKeyMeta =
        typeof queued.metadata?.['remoteKey'] === 'string'
          ? queued.metadata['remoteKey']
          : undefined;
      const inferredUrns = remoteKeyMeta
        ? this.resolveUrnsForRemoteKey(
            options?.store,
            remoteKeyMeta,
            options?.remoteKeyToUrns,
          )
        : [];
      const evt = this.recordEvent(
        {
          ...queued,
          targetUrns: [...new Set([...(queued.targetUrns ?? []), ...inferredUrns])],
          offline: true,
          timestamp: queued.timestamp ?? reconciledAt,
        },
        options?.store,
      );
      missedEvents.push(evt);

      for (const entry of divergedTargets) {
        if (entry.status !== 'local_only') continue;
        const pathMatch = evt.sourcePath !== undefined && evt.sourcePath === entry.target;
        const urnMatch =
          evt.targetUrns.length > 0 &&
          evt.targetUrns.some((u) => entry.targetUrns.includes(u));
        if (pathMatch || urnMatch) {
          entry.status = 'conflict';
          entry.remote = evt.afterHash ?? evt.id;
          if (!conflicts.includes(entry)) {
            conflicts.push(entry);
          }
        }
      }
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
      conflicts,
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

export function reconcileOfflineSnapshots(
  base: SnapshotState,
  local: SnapshotState,
  remote: SnapshotState,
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
    remoteKeyToUrns?: Record<string, GraphUrn[]>;
  },
): OfflineReconciliationReport {
  const detector = new ChangeDetector();
  return detector.reconcileOfflineSnapshots(base, local, remote, options);
}

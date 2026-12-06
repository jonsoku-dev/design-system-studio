import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  createEdgeId,
  isEdgeRelation,
  isEntityKind,
  isGraphScope,
  isGraphUrn,
  isVerificationStatus,
  parseGraphUrn,
  type EdgeRelation,
  type EntityKind,
  type GraphDocument,
  type GraphEdge,
  type GraphNode,
  type GraphScope,
  type GraphUrn,
  type TripleGraphBundle,
  type VerificationStatus,
} from './contracts.js';

export interface NodeFilter {
  scope?: GraphScope;
  kind?: EntityKind;
  status?: VerificationStatus;
  tag?: string;
  sourcePath?: string;
}

export interface EdgeFilter {
  scope?: GraphScope;
  source?: GraphUrn;
  target?: GraphUrn;
  relation?: EdgeRelation;
  crossScopeOnly?: boolean;
}

export interface TopologicalSortResult {
  ordered: GraphUrn[];
  cycles: GraphUrn[];
}

export interface CrossGraphLineageResult {
  origin: GraphUrn;
  byScope: Record<GraphScope, GraphNode[]>;
  crossEdges: GraphEdge[];
  visitedUrns: GraphUrn[];
}

const DEPENDENCY_RELATIONS: ReadonlySet<EdgeRelation> = new Set([
  'depends_on',
  'derives_from',
  'inherits_from',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateNode(raw: unknown): GraphNode {
  if (!isRecord(raw)) {
    throw new Error('GraphNode must be an object.');
  }
  const parsedUrn = parseGraphUrn(raw['id']);
  const scope = raw['scope'];
  const kind = raw['kind'];
  const status = raw['status'];
  if (!isGraphScope(scope) || scope !== parsedUrn.scope) {
    throw new Error(`Node scope mismatch for ${parsedUrn.urn}`);
  }
  if (!isEntityKind(kind) || kind !== parsedUrn.kind) {
    throw new Error(`Node kind mismatch for ${parsedUrn.urn}`);
  }
  if (!isVerificationStatus(status)) {
    throw new Error(`Invalid verification status "${String(status)}" on ${parsedUrn.urn}`);
  }
  if (typeof raw['title'] !== 'string') {
    throw new Error(`Node ${parsedUrn.urn} must have a string title.`);
  }
  return {
    id: parsedUrn.urn,
    scope,
    kind,
    slug: typeof raw['slug'] === 'string' ? raw['slug'] : parsedUrn.slug,
    version: typeof raw['version'] === 'string' ? raw['version'] : parsedUrn.version,
    title: raw['title'],
    summary: typeof raw['summary'] === 'string' ? raw['summary'] : undefined,
    status,
    sourcePath: typeof raw['sourcePath'] === 'string' ? raw['sourcePath'] : undefined,
    anchor: typeof raw['anchor'] === 'string' ? raw['anchor'] : undefined,
    sha256: typeof raw['sha256'] === 'string' ? raw['sha256'] : undefined,
    tags: Array.isArray(raw['tags'])
      ? raw['tags'].filter((t): t is string => typeof t === 'string')
      : undefined,
    metadata: isRecord(raw['metadata']) ? { ...raw['metadata'] } : undefined,
    createdAt: typeof raw['createdAt'] === 'string' ? raw['createdAt'] : undefined,
    updatedAt: typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : undefined,
  };
}

function validateEdge(raw: unknown): GraphEdge {
  if (!isRecord(raw)) {
    throw new Error('GraphEdge must be an object.');
  }
  const source = raw['source'];
  const target = raw['target'];
  const relation = raw['relation'];
  if (!isGraphUrn(source) || !isGraphUrn(target)) {
    throw new Error('GraphEdge source and target must be valid GraphUrns.');
  }
  if (!isEdgeRelation(relation)) {
    throw new Error(`Invalid EdgeRelation: "${String(relation)}"`);
  }
  const id = typeof raw['id'] === 'string' ? raw['id'] : createEdgeId(source, relation, target);
  return {
    id,
    source,
    relation,
    target,
    metadata: isRecord(raw['metadata']) ? { ...raw['metadata'] } : undefined,
    createdAt: typeof raw['createdAt'] === 'string' ? raw['createdAt'] : undefined,
  };
}

function validateDocument(raw: unknown, expectedScope: GraphScope): GraphDocument {
  if (!isRecord(raw)) {
    throw new Error(`GraphDocument for ${expectedScope} must be an object.`);
  }
  if (raw['scope'] !== expectedScope) {
    throw new Error(`Expected scope "${expectedScope}", got "${String(raw['scope'])}"`);
  }
  const version = typeof raw['version'] === 'string' ? raw['version'] : '1.0.0';
  const nodes = Array.isArray(raw['nodes']) ? raw['nodes'].map(validateNode) : [];
  const edges = Array.isArray(raw['edges']) ? raw['edges'].map(validateEdge) : [];
  const sourceDigests = isRecord(raw['sourceDigests'])
    ? Object.fromEntries(
        Object.entries(raw['sourceDigests']).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      )
    : undefined;
  return {
    scope: expectedScope,
    version,
    generatedAt: typeof raw['generatedAt'] === 'string' ? raw['generatedAt'] : undefined,
    sourceDigests,
    nodes,
    edges,
  };
}

export class TripleGraphStore {
  private bundleVersion: string;
  private readonly scopeVersions: Record<GraphScope, string>;
  private readonly scopeGeneratedAt: Partial<Record<GraphScope, string>>;
  private readonly scopeDigests: Record<GraphScope, Record<string, string>>;
  private readonly nodes = new Map<GraphUrn, GraphNode>();
  private readonly edges = new Map<string, GraphEdge>();
  private readonly outgoingIndex = new Map<GraphUrn, Set<string>>();
  private readonly incomingIndex = new Map<GraphUrn, Set<string>>();
  private readonly edgeScopes = new Map<
    string,
    { sourceScope: GraphScope; targetScope: GraphScope }
  >();
  private readonly strictEndpoints: boolean;
  private readonly validationWarnings: string[] = [];

  constructor(options?: {
    version?: string;
    scopeVersions?: Partial<Record<GraphScope, string>>;
    strictEndpoints?: boolean;
  }) {
    this.bundleVersion = options?.version ?? '1.0.0';
    this.scopeVersions = {
      project: options?.scopeVersions?.project ?? '1.0.0',
      knowledge: options?.scopeVersions?.knowledge ?? '1.0.0',
      'design-system': options?.scopeVersions?.['design-system'] ?? '1.0.0',
    };
    this.scopeGeneratedAt = {};
    this.scopeDigests = {
      project: {},
      knowledge: {},
      'design-system': {},
    };
    this.strictEndpoints = options?.strictEndpoints ?? false;
  }

  getBundleVersion(): string {
    return this.bundleVersion;
  }

  setBundleVersion(version: string): void {
    this.bundleVersion = version;
  }

  getScopeVersion(scope: GraphScope): string {
    return this.scopeVersions[scope];
  }

  setScopeVersion(scope: GraphScope, version: string): void {
    this.scopeVersions[scope] = version;
  }

  setScopeMetadata(
    scope: GraphScope,
    meta: { generatedAt?: string; sourceDigests?: Record<string, string> },
  ): void {
    if (meta.generatedAt !== undefined) {
      this.scopeGeneratedAt[scope] = meta.generatedAt;
    }
    if (meta.sourceDigests !== undefined) {
      this.scopeDigests[scope] = { ...meta.sourceDigests };
    }
  }

  upsertNode(node: GraphNode): GraphNode {
    const parsed = parseGraphUrn(node.id);
    if (parsed.scope !== node.scope || parsed.kind !== node.kind) {
      throw new Error(
        `Node URN ${node.id} does not match scope=${node.scope} kind=${node.kind}`,
      );
    }
    const normalized: GraphNode = {
      ...node,
      slug: node.slug || parsed.slug,
      version: node.version || parsed.version,
      tags: node.tags ? [...new Set(node.tags)].sort() : undefined,
      metadata: node.metadata ? { ...node.metadata } : undefined,
    };
    this.nodes.set(normalized.id, normalized);
    return normalized;
  }

  upsertNodes(nodes: Iterable<GraphNode>): void {
    for (const node of nodes) {
      this.upsertNode(node);
    }
  }

  getNode(urn: GraphUrn): GraphNode | undefined {
    return this.nodes.get(urn);
  }

  resolveNode(urn: GraphUrn): GraphNode | undefined {
    return this.nodes.get(urn);
  }

  hasNode(urn: GraphUrn): boolean {
    return this.nodes.has(urn);
  }

  getValidationWarnings(): string[] {
    return [...this.validationWarnings];
  }

  getDanglingEdges(): GraphEdge[] {
    const dangling: GraphEdge[] = [];
    for (const edge of this.edges.values()) {
      if (!this.nodes.has(edge.source) || !this.nodes.has(edge.target)) {
        dangling.push(edge);
      }
    }
    return dangling.sort((a, b) => a.id.localeCompare(b.id));
  }

  private unindexEdge(edge: GraphEdge): void {
    const outSet = this.outgoingIndex.get(edge.source);
    if (outSet) {
      outSet.delete(edge.id);
      if (outSet.size === 0) this.outgoingIndex.delete(edge.source);
    }
    const inSet = this.incomingIndex.get(edge.target);
    if (inSet) {
      inSet.delete(edge.id);
      if (inSet.size === 0) this.incomingIndex.delete(edge.target);
    }
    this.edgeScopes.delete(edge.id);
  }

  private indexEdge(
    edge: GraphEdge,
    sourceScope: GraphScope,
    targetScope: GraphScope,
  ): void {
    let outSet = this.outgoingIndex.get(edge.source);
    if (!outSet) {
      outSet = new Set<string>();
      this.outgoingIndex.set(edge.source, outSet);
    }
    outSet.add(edge.id);

    let inSet = this.incomingIndex.get(edge.target);
    if (!inSet) {
      inSet = new Set<string>();
      this.incomingIndex.set(edge.target, inSet);
    }
    inSet.add(edge.id);

    this.edgeScopes.set(edge.id, { sourceScope, targetScope });
  }

  removeNode(urn: GraphUrn): boolean {
    const removed = this.nodes.delete(urn);
    if (removed) {
      const incidentIds = new Set<string>([
        ...(this.outgoingIndex.get(urn) ?? []),
        ...(this.incomingIndex.get(urn) ?? []),
      ]);
      for (const edgeId of incidentIds) {
        this.removeEdge(edgeId);
      }
    }
    return removed;
  }

  listNodes(filter?: NodeFilter): GraphNode[] {
    const out: GraphNode[] = [];
    for (const node of this.nodes.values()) {
      if (filter?.scope && node.scope !== filter.scope) continue;
      if (filter?.kind && node.kind !== filter.kind) continue;
      if (filter?.status && node.status !== filter.status) continue;
      if (filter?.sourcePath && node.sourcePath !== filter.sourcePath) continue;
      if (filter?.tag && !(node.tags ?? []).includes(filter.tag)) continue;
      out.push(node);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  addEdge(
    edgeInput: Omit<GraphEdge, 'id'> & { id?: string },
    options?: { strictEndpoints?: boolean },
  ): GraphEdge {
    const parsedSource = parseGraphUrn(edgeInput.source);
    const parsedTarget = parseGraphUrn(edgeInput.target);
    const enforceEndpoints = options?.strictEndpoints ?? this.strictEndpoints;
    if (enforceEndpoints) {
      const missing: string[] = [];
      if (!this.nodes.has(edgeInput.source)) missing.push(`source=${edgeInput.source}`);
      if (!this.nodes.has(edgeInput.target)) missing.push(`target=${edgeInput.target}`);
      if (missing.length > 0) {
        throw new Error(
          `Cannot add edge (${edgeInput.relation}): missing endpoint node(s): ${missing.join(', ')}`,
        );
      }
    }
    const id =
      edgeInput.id ?? createEdgeId(edgeInput.source, edgeInput.relation, edgeInput.target);
    const existing = this.edges.get(id);
    if (existing) {
      this.unindexEdge(existing);
    }
    const edge: GraphEdge = {
      id,
      source: edgeInput.source,
      relation: edgeInput.relation,
      target: edgeInput.target,
      metadata: edgeInput.metadata ? { ...edgeInput.metadata } : undefined,
      createdAt: edgeInput.createdAt,
    };
    this.edges.set(id, edge);
    this.indexEdge(edge, parsedSource.scope, parsedTarget.scope);
    return edge;
  }

  addEdges(
    edges: Iterable<Omit<GraphEdge, 'id'> & { id?: string }>,
    options?: { strictEndpoints?: boolean },
  ): void {
    for (const edge of edges) {
      this.addEdge(edge, options);
    }
  }

  removeEdge(edgeId: string): boolean {
    const existing = this.edges.get(edgeId);
    if (!existing) return false;
    this.unindexEdge(existing);
    return this.edges.delete(edgeId);
  }

  listEdges(filter?: EdgeFilter): GraphEdge[] {
    let candidates: Iterable<GraphEdge>;
    if (filter?.source) {
      const ids = this.outgoingIndex.get(filter.source);
      if (!ids || ids.size === 0) return [];
      const arr: GraphEdge[] = [];
      for (const id of ids) {
        const edge = this.edges.get(id);
        if (edge) arr.push(edge);
      }
      candidates = arr;
    } else if (filter?.target) {
      const ids = this.incomingIndex.get(filter.target);
      if (!ids || ids.size === 0) return [];
      const arr: GraphEdge[] = [];
      for (const id of ids) {
        const edge = this.edges.get(id);
        if (edge) arr.push(edge);
      }
      candidates = arr;
    } else {
      candidates = this.edges.values();
    }

    const out: GraphEdge[] = [];
    for (const edge of candidates) {
      if (filter?.source && edge.source !== filter.source) continue;
      if (filter?.target && edge.target !== filter.target) continue;
      if (filter?.relation && edge.relation !== filter.relation) continue;
      if (filter?.crossScopeOnly || filter?.scope) {
        const scopes = this.edgeScopes.get(edge.id);
        const sourceScope = scopes?.sourceScope ?? parseGraphUrn(edge.source).scope;
        const targetScope = scopes?.targetScope ?? parseGraphUrn(edge.target).scope;
        const isCross = sourceScope !== targetScope;
        if (filter.crossScopeOnly && !isCross) continue;
        if (filter.scope && (isCross || sourceScope !== filter.scope)) continue;
      }
      out.push(edge);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  getOutgoingEdges(urn: GraphUrn, relation?: EdgeRelation): GraphEdge[] {
    const ids = this.outgoingIndex.get(urn);
    if (!ids || ids.size === 0) return [];
    const out: GraphEdge[] = [];
    for (const id of ids) {
      const edge = this.edges.get(id);
      if (!edge) continue;
      if (relation && edge.relation !== relation) continue;
      out.push(edge);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  getIncomingEdges(urn: GraphUrn, relation?: EdgeRelation): GraphEdge[] {
    const ids = this.incomingIndex.get(urn);
    if (!ids || ids.size === 0) return [];
    const out: GraphEdge[] = [];
    for (const id of ids) {
      const edge = this.edges.get(id);
      if (!edge) continue;
      if (relation && edge.relation !== relation) continue;
      out.push(edge);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  topologicalSort(scope?: GraphScope): TopologicalSortResult {
    const scopedNodes = this.listNodes(scope ? { scope } : undefined);
    const nodeSet = new Set(scopedNodes.map((n) => n.id));
    const inDegree = new Map<GraphUrn, number>();
    const dependents = new Map<GraphUrn, GraphUrn[]>();
    const selfLoops = new Set<GraphUrn>();

    for (const node of scopedNodes) {
      inDegree.set(node.id, 0);
      dependents.set(node.id, []);
    }

    for (const edge of this.edges.values()) {
      if (!DEPENDENCY_RELATIONS.has(edge.relation)) continue;
      if (!nodeSet.has(edge.source) || !nodeSet.has(edge.target)) continue;
      if (edge.source === edge.target) {
        selfLoops.add(edge.source);
        inDegree.set(edge.source, (inDegree.get(edge.source) ?? 0) + 1);
        continue;
      }
      // If A depends_on B, B must come before A.
      inDegree.set(edge.source, (inDegree.get(edge.source) ?? 0) + 1);
      dependents.get(edge.target)?.push(edge.source);
    }

    for (const list of dependents.values()) {
      list.sort((a, b) => a.localeCompare(b));
    }

    const ready: GraphUrn[] = [];
    for (const [urn, deg] of inDegree.entries()) {
      if (deg === 0) ready.push(urn);
    }
    ready.sort((a, b) => a.localeCompare(b));

    const ordered: GraphUrn[] = [];
    while (ready.length > 0) {
      const current = ready.shift();
      if (!current) break;
      ordered.push(current);
      const nextList = dependents.get(current) ?? [];
      for (const next of nextList) {
        const nextDeg = (inDegree.get(next) ?? 1) - 1;
        inDegree.set(next, nextDeg);
        if (nextDeg === 0) {
          ready.push(next);
          ready.sort((a, b) => a.localeCompare(b));
        }
      }
    }

    // Isolate true cycle members using Tarjan's Strongly Connected Components (SCC)
    let indexCounter = 0;
    const indices = new Map<GraphUrn, number>();
    const lowLink = new Map<GraphUrn, number>();
    const onStack = new Set<GraphUrn>();
    const stack: GraphUrn[] = [];
    const cycleMembers = new Set<GraphUrn>();

    const strongConnect = (v: GraphUrn): void => {
      indices.set(v, indexCounter);
      lowLink.set(v, indexCounter);
      indexCounter += 1;
      stack.push(v);
      onStack.add(v);

      for (const w of dependents.get(v) ?? []) {
        if (!indices.has(w)) {
          strongConnect(w);
          lowLink.set(v, Math.min(lowLink.get(v) ?? 0, lowLink.get(w) ?? 0));
        } else if (onStack.has(w)) {
          lowLink.set(v, Math.min(lowLink.get(v) ?? 0, indices.get(w) ?? 0));
        }
      }

      if (lowLink.get(v) === indices.get(v)) {
        const scc: GraphUrn[] = [];
        while (stack.length > 0) {
          const w = stack.pop()!;
          onStack.delete(w);
          scc.push(w);
          if (w === v) break;
        }
        if (scc.length > 1) {
          for (const member of scc) {
            cycleMembers.add(member);
          }
        } else if (scc.length === 1 && selfLoops.has(scc[0]!)) {
          cycleMembers.add(scc[0]!);
        }
      }
    };

    for (const node of scopedNodes) {
      if (!indices.has(node.id)) {
        strongConnect(node.id);
      }
    }

    const cycles = [...cycleMembers].sort((a, b) => a.localeCompare(b));
    return { ordered, cycles };
  }

  traceCrossGraphLineage(origin: GraphUrn, maxDepth = 8): CrossGraphLineageResult {
    const visited = new Set<GraphUrn>([origin]);
    const queue: Array<{ urn: GraphUrn; depth: number }> = [{ urn: origin, depth: 0 }];
    let head = 0;
    const crossEdgeMap = new Map<string, GraphEdge>();

    while (head < queue.length) {
      const current = queue[head];
      head += 1;
      if (!current || current.depth >= maxDepth) continue;

      const outIds = this.outgoingIndex.get(current.urn);
      const inIds = this.incomingIndex.get(current.urn);
      const incidentIds: string[] = [];
      if (outIds) {
        for (const id of outIds) incidentIds.push(id);
      }
      if (inIds) {
        for (const id of inIds) incidentIds.push(id);
      }

      for (const edgeId of incidentIds) {
        const edge = this.edges.get(edgeId);
        if (!edge) continue;
        const scopes = this.edgeScopes.get(edge.id);
        const srcScope = scopes?.sourceScope ?? parseGraphUrn(edge.source).scope;
        const tgtScope = scopes?.targetScope ?? parseGraphUrn(edge.target).scope;
        if (srcScope !== tgtScope) {
          crossEdgeMap.set(edge.id, edge);
        }
        const neighbor = edge.source === current.urn ? edge.target : edge.source;
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push({ urn: neighbor, depth: current.depth + 1 });
        }
      }
    }

    const byScope: Record<GraphScope, GraphNode[]> = {
      project: [],
      knowledge: [],
      'design-system': [],
    };
    for (const urn of [...visited].sort((a, b) => a.localeCompare(b))) {
      const node = this.nodes.get(urn);
      if (node) {
        byScope[node.scope].push(node);
      }
    }

    return {
      origin,
      byScope,
      crossEdges: [...crossEdgeMap.values()].sort((a, b) => a.id.localeCompare(b.id)),
      visitedUrns: [...visited].sort((a, b) => a.localeCompare(b)),
    };
  }

  getScopeGraph(scope: GraphScope): GraphDocument {
    const digests = this.scopeDigests[scope];
    const sortedDigests =
      Object.keys(digests).length > 0
        ? Object.fromEntries(
            Object.entries(digests).sort(([a], [b]) => a.localeCompare(b)),
          )
        : undefined;
    return {
      scope,
      version: this.scopeVersions[scope],
      generatedAt: this.scopeGeneratedAt[scope],
      sourceDigests: sortedDigests,
      nodes: this.listNodes({ scope }),
      edges: this.listEdges({ scope }),
    };
  }

  toBundle(): TripleGraphBundle {
    return {
      version: this.bundleVersion,
      project: this.getScopeGraph('project'),
      knowledge: this.getScopeGraph('knowledge'),
      designSystem: this.getScopeGraph('design-system'),
      crossLinks: this.listEdges({ crossScopeOnly: true }),
    };
  }

  toJSON(): TripleGraphBundle {
    return this.toBundle();
  }

  serialize(): string {
    return `${JSON.stringify(this.toBundle(), null, 2)}\n`;
  }

  saveToFile(filePath: string): void {
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, this.serialize(), 'utf8');
  }

  static fromJSON(
    raw: unknown,
    options?: { strictEndpoints?: boolean },
  ): TripleGraphStore {
    if (!isRecord(raw)) {
      throw new Error('TripleGraphBundle must be a JSON object.');
    }
    const version = typeof raw['version'] === 'string' ? raw['version'] : '1.0.0';
    const project = validateDocument(raw['project'], 'project');
    const knowledge = validateDocument(raw['knowledge'], 'knowledge');
    const designSystem = validateDocument(raw['designSystem'], 'design-system');
    const crossLinks = Array.isArray(raw['crossLinks'])
      ? raw['crossLinks'].map(validateEdge)
      : [];

    const store = new TripleGraphStore({
      version,
      scopeVersions: {
        project: project.version,
        knowledge: knowledge.version,
        'design-system': designSystem.version,
      },
      strictEndpoints: options?.strictEndpoints,
    });

    const docs = [project, knowledge, designSystem];
    // Load all nodes across all scopes first so cross-scope edges resolve cleanly
    for (const doc of docs) {
      store.setScopeMetadata(doc.scope, {
        generatedAt: doc.generatedAt,
        sourceDigests: doc.sourceDigests,
      });
      store.upsertNodes(doc.nodes);
    }

    const allEdges = [...project.edges, ...knowledge.edges, ...designSystem.edges, ...crossLinks];
    for (const edge of allEdges) {
      if (!options?.strictEndpoints) {
        const missing: string[] = [];
        if (!store.hasNode(edge.source)) missing.push(`source=${edge.source}`);
        if (!store.hasNode(edge.target)) missing.push(`target=${edge.target}`);
        if (missing.length > 0) {
          store.validationWarnings.push(
            `Dangling edge "${edge.id}" (${edge.relation}) references missing node(s): ${missing.join(', ')}`,
          );
        }
      }
      store.addEdge(edge, { strictEndpoints: options?.strictEndpoints });
    }
    return store;
  }

  static loadFromFile(
    filePath: string,
    options?: { strictEndpoints?: boolean },
  ): TripleGraphStore {
    const content = readFileSync(filePath, 'utf8');
    return TripleGraphStore.fromJSON(JSON.parse(content), options);
  }
}

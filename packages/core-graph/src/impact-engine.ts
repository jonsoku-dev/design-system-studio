import {
  type EdgeRelation,
  type EntityKind,
  type GraphNode,
  type GraphUrn,
  type VerificationStatus,
} from './contracts.js';
import type { TripleGraphStore } from './graph-store.js';

export interface ImpactHop {
  from: GraphUrn;
  relation: EdgeRelation;
  to: GraphUrn;
  direction: 'incoming' | 'outgoing';
}

export interface ImpactItem {
  urn: GraphUrn;
  node?: GraphNode;
  depth: number;
  path: ImpactHop[];
}

export interface ImpactAnalysisReport {
  origins: GraphUrn[];
  directImpacts: ImpactItem[];
  indirectImpacts: ImpactItem[];
  allImpactedUrns: GraphUrn[];
  affectedComponents: GraphUrn[];
  affectedScreensOrTemplates: GraphUrn[];
  affectedDocs: GraphUrn[];
  affectedTests: GraphUrn[];
  affectedEvidence: GraphUrn[];
  affectedExternalSystems: GraphUrn[];
  minimalRetestSet: GraphUrn[];
}

export interface EvidenceInvalidationResult {
  origins: GraphUrn[];
  invalidatedUrns: GraphUrn[];
  previouslyVerifiedCount: number;
  recommendedRetests: GraphUrn[];
  impactReport: ImpactAnalysisReport;
}

const INCOMING_PROPAGATION_RELATIONS: ReadonlySet<EdgeRelation> = new Set([
  'depends_on',
  'derives_from',
  'inherits_from',
  'implements',
  'documents',
  'tests',
  'verifies',
  'references',
]);

const OUTGOING_PROPAGATION_RELATIONS: ReadonlySet<EdgeRelation> = new Set([
  'invalidates',
]);

const COMPONENT_KINDS: ReadonlySet<EntityKind> = new Set([
  'Component',
  'Property',
  'Variant',
  'State',
  'Interaction',
  'Pattern',
  'DomainComponent',
]);

const SCREEN_OR_TEMPLATE_KINDS: ReadonlySet<EntityKind> = new Set(['Template']);

const TEST_KINDS: ReadonlySet<EntityKind> = new Set([
  'TestCase',
  'AcceptanceCriteria',
]);

export function analyzeImpact(
  store: TripleGraphStore,
  changedUrns: GraphUrn[],
  options?: { maxDepth?: number; includeOriginsInBuckets?: boolean },
): ImpactAnalysisReport {
  const maxDepth = options?.maxDepth ?? 12;
  const originSet = new Set<GraphUrn>(changedUrns);
  const origins = [...originSet].sort((a, b) => a.localeCompare(b));

  const visited = new Map<GraphUrn, ImpactItem>();
  const queue: Array<{ urn: GraphUrn; depth: number; path: ImpactHop[] }> = origins.map(
    (urn) => ({ urn, depth: 0, path: [] }),
  );

  for (const origin of origins) {
    visited.set(origin, {
      urn: origin,
      node: store.getNode(origin),
      depth: 0,
      path: [],
    });
  }

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || current.depth >= maxDepth) continue;

    // Downstream dependents: if X ->(depends_on|documents|tests|verifies|implements|derives_from|inherits_from|references)-> current
    for (const edge of store.getIncomingEdges(current.urn)) {
      if (!INCOMING_PROPAGATION_RELATIONS.has(edge.relation)) continue;
      if (visited.has(edge.source)) continue;
      const nextHop: ImpactHop = {
        from: current.urn,
        relation: edge.relation,
        to: edge.source,
        direction: 'incoming',
      };
      const nextPath = [...current.path, nextHop];
      const item: ImpactItem = {
        urn: edge.source,
        node: store.getNode(edge.source),
        depth: current.depth + 1,
        path: nextPath,
      };
      visited.set(edge.source, item);
      queue.push({ urn: edge.source, depth: current.depth + 1, path: nextPath });
    }

    // Explicit invalidation edges: current ->(invalidates)-> evidence
    for (const edge of store.getOutgoingEdges(current.urn)) {
      if (!OUTGOING_PROPAGATION_RELATIONS.has(edge.relation)) continue;
      if (visited.has(edge.target)) continue;
      const nextHop: ImpactHop = {
        from: current.urn,
        relation: edge.relation,
        to: edge.target,
        direction: 'outgoing',
      };
      const nextPath = [...current.path, nextHop];
      const item: ImpactItem = {
        urn: edge.target,
        node: store.getNode(edge.target),
        depth: current.depth + 1,
        path: nextPath,
      };
      visited.set(edge.target, item);
      queue.push({ urn: edge.target, depth: current.depth + 1, path: nextPath });
    }
  }

  const impactedItems = [...visited.values()]
    .filter((item) => item.depth > 0)
    .sort((a, b) => a.depth - b.depth || a.urn.localeCompare(b.urn));

  const directImpacts = impactedItems.filter((item) => item.depth === 1);
  const indirectImpacts = impactedItems.filter((item) => item.depth >= 2);

  const affectedComponents = new Set<GraphUrn>();
  const affectedScreensOrTemplates = new Set<GraphUrn>();
  const affectedDocs = new Set<GraphUrn>();
  const affectedTests = new Set<GraphUrn>();
  const affectedEvidence = new Set<GraphUrn>();
  const affectedExternalSystems = new Set<GraphUrn>();

  const bucketItems = options?.includeOriginsInBuckets
    ? [...visited.values()]
    : impactedItems;

  const originScopes = new Set(
    origins.map((u) => store.getNode(u)?.scope).filter(Boolean),
  );

  for (const item of bucketItems) {
    const node = item.node;
    if (!node) continue;
    if (COMPONENT_KINDS.has(node.kind)) {
      affectedComponents.add(node.id);
    }
    if (
      SCREEN_OR_TEMPLATE_KINDS.has(node.kind) ||
      (node.tags ?? []).includes('screen')
    ) {
      affectedScreensOrTemplates.add(node.id);
    }
    if (node.kind === 'Documentation') {
      affectedDocs.add(node.id);
    }
    if (TEST_KINDS.has(node.kind)) {
      affectedTests.add(node.id);
    }
    if (node.kind === 'VerificationEvidence') {
      affectedEvidence.add(node.id);
    }
    if (
      node.scope === 'design-system' &&
      (node.metadata?.['externalProject'] === true ||
        (originScopes.size > 0 && !originScopes.has('design-system')))
    ) {
      affectedExternalSystems.add(node.id);
    }
  }

  // Minimal retest set: all directly/indirectly impacted TestCase/AcceptanceCriteria plus tests verifying affected evidence
  const minimalRetestSet = new Set<GraphUrn>(affectedTests);
  for (const evidenceUrn of affectedEvidence) {
    for (const edge of store.getIncomingEdges(evidenceUrn)) {
      const srcNode = store.getNode(edge.source);
      if (srcNode && TEST_KINDS.has(srcNode.kind)) {
        minimalRetestSet.add(srcNode.id);
      }
    }
    for (const edge of store.getOutgoingEdges(evidenceUrn)) {
      const tgtNode = store.getNode(edge.target);
      if (tgtNode && TEST_KINDS.has(tgtNode.kind)) {
        minimalRetestSet.add(tgtNode.id);
      }
    }
  }

  return {
    origins,
    directImpacts,
    indirectImpacts,
    allImpactedUrns: impactedItems.map((i) => i.urn).sort((a, b) => a.localeCompare(b)),
    affectedComponents: [...affectedComponents].sort((a, b) => a.localeCompare(b)),
    affectedScreensOrTemplates: [...affectedScreensOrTemplates].sort((a, b) =>
      a.localeCompare(b),
    ),
    affectedDocs: [...affectedDocs].sort((a, b) => a.localeCompare(b)),
    affectedTests: [...affectedTests].sort((a, b) => a.localeCompare(b)),
    affectedEvidence: [...affectedEvidence].sort((a, b) => a.localeCompare(b)),
    affectedExternalSystems: [...affectedExternalSystems].sort((a, b) =>
      a.localeCompare(b),
    ),
    minimalRetestSet: [...minimalRetestSet].sort((a, b) => a.localeCompare(b)),
  };
}

export function invalidateEvidence(
  store: TripleGraphStore,
  changedUrns: GraphUrn[],
  options?: { reason?: string; timestamp?: string; markDocsStale?: boolean },
): EvidenceInvalidationResult {
  const timestamp = options?.timestamp ?? new Date().toISOString();
  const reason = options?.reason ?? 'Upstream dependency changed';
  const impactReport = analyzeImpact(store, changedUrns);

  const invalidatedUrns: GraphUrn[] = [];
  let previouslyVerifiedCount = 0;

  for (const evidenceUrn of impactReport.affectedEvidence) {
    const node = store.getNode(evidenceUrn);
    if (!node) continue;
    if (node.status === 'verified') {
      previouslyVerifiedCount += 1;
    }
    if (node.status !== 'stale') {
      const nextNode: GraphNode = {
        ...node,
        status: 'stale',
        updatedAt: timestamp,
        metadata: {
          ...node.metadata,
          previousStatus: node.status,
          invalidatedAt: timestamp,
          invalidatedBy: impactReport.origins,
          invalidationReason: reason,
        },
      };
      store.upsertNode(nextNode);
      invalidatedUrns.push(evidenceUrn);
    }
    for (const origin of impactReport.origins) {
      store.addEdge({
        source: origin,
        relation: 'invalidates',
        target: evidenceUrn,
        createdAt: timestamp,
        metadata: { reason },
      });
    }
  }

  if (options?.markDocsStale) {
    for (const docUrn of impactReport.affectedDocs) {
      const docNode = store.getNode(docUrn);
      if (docNode && docNode.status === 'verified') {
        store.upsertNode({
          ...docNode,
          status: 'stale',
          updatedAt: timestamp,
          metadata: {
            ...docNode.metadata,
            needsReview: true,
            reviewReason: reason,
          },
        });
      }
    }
  }

  return {
    origins: impactReport.origins,
    invalidatedUrns: invalidatedUrns.sort((a, b) => a.localeCompare(b)),
    previouslyVerifiedCount,
    recommendedRetests: impactReport.minimalRetestSet,
    impactReport,
  };
}

export function updateVerificationStatus(
  store: TripleGraphStore,
  evidenceUrn: GraphUrn,
  status: VerificationStatus,
  options?: { summary?: string; timestamp?: string },
): GraphNode {
  const node = store.getNode(evidenceUrn);
  if (!node) {
    throw new Error(`Verification node not found: ${evidenceUrn}`);
  }
  const timestamp = options?.timestamp ?? new Date().toISOString();
  const updated: GraphNode = {
    ...node,
    status,
    summary: options?.summary ?? node.summary,
    updatedAt: timestamp,
    metadata: {
      ...node.metadata,
      ...(status === 'verified'
        ? { lastVerifiedAt: timestamp, invalidationReason: undefined }
        : {}),
    },
  };
  return store.upsertNode(updated);
}

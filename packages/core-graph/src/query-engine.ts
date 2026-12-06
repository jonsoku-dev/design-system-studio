import type { ChangeEvent } from './change-detector.js';
import {
  checkConsistency,
  type ConsistencyCheckReport,
} from './consistency-checker.js';
import type {
  GraphEdge,
  GraphNode,
  GraphScope,
  GraphUrn,
  VerificationStatus,
} from './contracts.js';
import type { TripleGraphStore } from './graph-store.js';
import { analyzeImpact, type ImpactAnalysisReport } from './impact-engine.js';

export interface GraphExplorerSummary {
  scope?: GraphScope;
  query?: string;
  counts: {
    requirements: number;
    designDecisions: number;
    implementation: number;
    documentation: number;
    tests: number;
    affectedScreens: number;
    totalNodes: number;
  };
  statusCounts: Record<VerificationStatus, number>;
}

export interface NodeHistoryEntry {
  timestamp: string;
  actor: string;
  channel: string;
  summary: string;
}

export interface GraphNodeDetails {
  node: GraphNode;
  dependencies: GraphEdge[];
  dependents: GraphEdge[];
  impact: ImpactAnalysisReport;
  history: NodeHistoryEntry[];
  evidence: GraphNode[];
}

export type NaturalLanguageIntent =
  | 'changes_since_version'
  | 'deletion_impact'
  | 'doc_code_mismatch'
  | 'unverified_features'
  | 'decision_rationale'
  | 'keyword_search';

export interface NaturalLanguageQueryContext {
  changeHistory?: ChangeEvent[];
  sinceVersion?: string;
  sinceTimestamp?: string;
  targetUrn?: GraphUrn;
}

export interface NaturalLanguageQueryResult {
  intent: NaturalLanguageIntent;
  query: string;
  answer: string;
  matchedNodes: GraphNode[];
  impact?: ImpactAnalysisReport;
  consistency?: ConsistencyCheckReport;
  changes?: ChangeEvent[];
  rationaleDetails?: Array<{
    decision: GraphNode;
    decidedAt?: string;
    approvedBy: GraphNode[];
    relatedDecisions: GraphNode[];
    summary?: string;
  }>;
}

export function getExplorerSummary(
  store: TripleGraphStore,
  options?: { scope?: GraphScope; search?: string },
): GraphExplorerSummary {
  const searchLower = options?.search?.trim().toLowerCase();
  const nodes = store.listNodes(options?.scope ? { scope: options.scope } : undefined).filter(
    (node) => {
      if (!searchLower) return true;
      return (
        node.id.toLowerCase().includes(searchLower) ||
        node.slug.toLowerCase().includes(searchLower) ||
        node.title.toLowerCase().includes(searchLower) ||
        (node.summary ?? '').toLowerCase().includes(searchLower)
      );
    },
  );

  const statusCounts: Record<VerificationStatus, number> = {
    verified: 0,
    stale: 0,
    failed: 0,
    unknown: 0,
  };

  let requirements = 0;
  let designDecisions = 0;
  let implementation = 0;
  let documentation = 0;
  let tests = 0;
  let affectedScreens = 0;

  for (const node of nodes) {
    statusCounts[node.status] += 1;
    switch (node.kind) {
      case 'Requirement':
      case 'UserDirective':
      case 'PolicyRule':
        requirements += 1;
        break;
      case 'DesignDecision':
        designDecisions += 1;
        break;
      case 'Module':
      case 'Function':
      case 'PublicAPI':
      case 'Component':
      case 'DesignToken':
        implementation += 1;
        break;
      case 'Documentation':
        documentation += 1;
        break;
      case 'TestCase':
      case 'AcceptanceCriteria':
        tests += 1;
        break;
      case 'Template':
        affectedScreens += 1;
        break;
      default:
        if ((node.tags ?? []).includes('screen')) {
          affectedScreens += 1;
        }
        break;
    }
  }

  return {
    scope: options?.scope,
    query: options?.search,
    counts: {
      requirements,
      designDecisions,
      implementation,
      documentation,
      tests,
      affectedScreens,
      totalNodes: nodes.length,
    },
    statusCounts,
  };
}

export function filterNodesByStatus(
  store: TripleGraphStore,
  statuses: VerificationStatus | VerificationStatus[],
  scope?: GraphScope,
): GraphNode[] {
  const allowed = new Set(Array.isArray(statuses) ? statuses : [statuses]);
  return store
    .listNodes(scope ? { scope } : undefined)
    .filter((node) => allowed.has(node.status));
}

export function getNodeDetails(
  store: TripleGraphStore,
  urn: GraphUrn,
  changeHistory: ChangeEvent[] = [],
): GraphNodeDetails | null {
  const node = store.getNode(urn);
  if (!node) return null;

  const dependencies = store.getOutgoingEdges(urn);
  const dependents = store.getIncomingEdges(urn);
  const impact = analyzeImpact(store, [urn]);

  const evidenceSet = new Map<GraphUrn, GraphNode>();
  for (const edge of dependents) {
    const src = store.getNode(edge.source);
    if (src && src.kind === 'VerificationEvidence') {
      evidenceSet.set(src.id, src);
    }
  }
  for (const evUrn of impact.affectedEvidence) {
    const ev = store.getNode(evUrn);
    if (ev) evidenceSet.set(ev.id, ev);
  }

  const history: NodeHistoryEntry[] = changeHistory
    .filter((evt) => evt.targetUrns.includes(urn) || (node.sourcePath && evt.sourcePath === node.sourcePath))
    .map((evt) => ({
      timestamp: evt.timestamp,
      actor: evt.actor,
      channel: evt.channel,
      summary: evt.summary,
    }));

  if (history.length === 0 && node.createdAt) {
    history.push({
      timestamp: node.createdAt,
      actor: 'graph-ssot',
      channel: 'baseline',
      summary: `Created ${node.kind} ${node.slug}@${node.version}`,
    });
  }

  return {
    node,
    dependencies,
    dependents,
    impact,
    history,
    evidence: [...evidenceSet.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

function detectIntent(query: string): NaturalLanguageIntent {
  const lower = query.toLowerCase();

  if (
    /(지난\s*버전|버전\s*이후|무엇이\s*바뀌|변경\s*내역|what\s+changed|changed\s+since|diff\s+since)/i.test(
      lower,
    )
  ) {
    return 'changes_since_version';
  }
  if (
    /(삭제하면|지우면|제거하면|어디가\s*깨져|영향\s*범위|what\s+breaks|if\s+i\s+delete|if\s+we\s+remove|impact\s+of)/i.test(
      lower,
    )
  ) {
    return 'deletion_impact';
  }
  if (
    /(문서.*구현.*다른|구현.*문서.*다른|불일치|mismatch|out\s+of\s+sync|doc.*code.*differ)/i.test(
      lower,
    )
  ) {
    return 'doc_code_mismatch';
  }
  if (
    /(검증되지\s*않|미검증|오래된\s*근거|실패한\s*검증|unverified|stale|not\s+verified|failing\s+checks)/i.test(
      lower,
    )
  ) {
    return 'unverified_features';
  }
  if (
    /(설계\s*결정|언제\s*왜|왜\s*내려졌|결정\s*근거|why\s+was|when\s+was.*decided|rationale\s+for|decision\s+behind)/i.test(
      lower,
    )
  ) {
    return 'decision_rationale';
  }
  return 'keyword_search';
}

function resolveCandidateNodes(
  store: TripleGraphStore,
  query: string,
  preferredKinds?: Set<GraphNode['kind']>,
): GraphNode[] {
  const allNodes = store.listNodes();

  // Direct URN match
  const urnMatch = query.match(/urn:dss:[a-z-]+:[A-Za-z]+:[a-zA-Z0-9._:/-]+@[a-zA-Z0-9._+-]+/);
  if (urnMatch?.[0]) {
    const exact = store.getNode(urnMatch[0] as GraphUrn);
    if (exact) return [exact];
  }

  // Direct interview ID match (Q01-Q67, P01-P06, U0-U5, R1-R4)
  const idMatch = query.match(/\b([QP]\d{1,2}|[UR]\d)\b/i);
  if (idMatch?.[1]) {
    const rawId = idMatch[1].toUpperCase();
    const normalizedId = /^[QP]\d$/.test(rawId)
      ? `${rawId[0]}0${rawId[1]}`
      : rawId;
    const byInterviewId = allNodes.filter(
      (n) => n.slug.toUpperCase() === normalizedId,
    );
    if (byInterviewId.length > 0) return byInterviewId;
  }

  const rawTokens = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}._-]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  const asciiTokens = (query.toLowerCase().match(/[a-z0-9][a-z0-9._:/-]*/g) ?? []).filter(
    (t) => t.length >= 2,
  );
  const strippedKoreanTokens = rawTokens
    .map((t) => t.replace(/(에서|으로|을|를|이|가|은|는|의|로|와|과|도|만|에)$/u, ''))
    .filter((t) => t.length >= 2);

  const stopWords = new Set([
    'what',
    'breaks',
    'delete',
    'remove',
    'when',
    'why',
    'was',
    'decided',
    'decision',
    'show',
    'find',
    'all',
    'the',
    'this',
    'for',
    '기능',
    '기능을',
    '삭제하면',
    '어디가',
    '깨져',
    '설계',
    '결정',
    '결정은',
    '언제',
    '내려졌어',
  ]);

  const tokens = [...new Set([...rawTokens, ...asciiTokens, ...strippedKoreanTokens])].filter(
    (t) => !stopWords.has(t),
  );
  const queryLower = query.toLowerCase();

  const scored: Array<{ node: GraphNode; score: number }> = [];
  for (const node of allNodes) {
    const slugLower = node.slug.toLowerCase();
    const titleLower = node.title.toLowerCase();
    const haystack = `${slugLower} ${titleLower} ${(node.summary ?? '').toLowerCase()} ${(node.tags ?? []).join(' ').toLowerCase()}`;
    let score = 0;
    if (slugLower.length >= 2 && queryLower.includes(slugLower)) {
      score += 12;
    }
    for (const token of tokens) {
      if (slugLower === token) score += 10;
      else if (titleLower.includes(token)) score += 5;
      else if (haystack.includes(token)) score += 2;
    }
    if (score > 0 && preferredKinds?.has(node.kind)) {
      score += 3;
    }
    if (score > 0) {
      scored.push({ node, score });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.node.slug.length - a.node.slug.length ||
      a.node.id.localeCompare(b.node.id),
  );
  return scored.slice(0, 10).map((s) => s.node);
}

export function queryNaturalLanguage(
  store: TripleGraphStore,
  query: string,
  context?: NaturalLanguageQueryContext,
): NaturalLanguageQueryResult {
  const intent = detectIntent(query);

  if (intent === 'changes_since_version') {
    const versionMatch = query.match(/v?(\d+\.\d+(?:\.\d+)?)/i);
    const sinceVersion = context?.sinceVersion ?? versionMatch?.[1];
    const events = (context?.changeHistory ?? []).filter((evt) => {
      if (context?.sinceTimestamp) {
        return evt.timestamp >= context.sinceTimestamp;
      }
      return true;
    });

    const changedUrns = new Set<GraphUrn>();
    for (const evt of events) {
      for (const urn of evt.targetUrns) changedUrns.add(urn);
    }

    const matchedNodes =
      changedUrns.size > 0
        ? [...changedUrns]
            .map((u) => store.getNode(u))
            .filter((n): n is GraphNode => Boolean(n))
        : store.listNodes().filter((n) => {
            if (sinceVersion) return n.version !== sinceVersion;
            return n.status === 'stale';
          });

    return {
      intent,
      query,
      answer:
        events.length > 0
          ? `Found ${events.length} recorded change event(s) affecting ${matchedNodes.length} node(s).`
          : `Found ${matchedNodes.length} node(s) differing from baseline${sinceVersion ? ` v${sinceVersion}` : ''}.`,
      matchedNodes,
      changes: events,
    };
  }

  if (intent === 'deletion_impact') {
    const targets = context?.targetUrn
      ? [store.getNode(context.targetUrn)].filter((n): n is GraphNode => Boolean(n))
      : resolveCandidateNodes(store, query).slice(0, 1);
    const targetUrns = targets.map((n) => n.id);
    const impact = analyzeImpact(store, targetUrns);
    const impactedNodes = impact.allImpactedUrns
      .map((u) => store.getNode(u))
      .filter((n): n is GraphNode => Boolean(n));

    return {
      intent,
      query,
      answer:
        targetUrns.length === 0
          ? 'No matching target node found to evaluate deletion impact.'
          : `Deleting ${targetUrns.join(', ')} impacts ${impact.directImpacts.length} direct and ${impact.indirectImpacts.length} indirect node(s), including ${impact.affectedComponents.length} component(s), ${impact.affectedDocs.length} doc(s), and ${impact.minimalRetestSet.length} test(s).`,
      matchedNodes: [...targets, ...impactedNodes],
      impact,
    };
  }

  if (intent === 'doc_code_mismatch') {
    const consistency = checkConsistency(store);
    const issueUrns = new Set<GraphUrn>();
    for (const issue of consistency.issues) {
      if (issue.urn) issueUrns.add(issue.urn);
      for (const rel of issue.relatedUrns ?? []) issueUrns.add(rel);
    }
    const matchedNodes = [...issueUrns]
      .map((u) => store.getNode(u))
      .filter((n): n is GraphNode => Boolean(n));

    return {
      intent,
      query,
      answer:
        consistency.issues.length === 0
          ? 'No documentation-implementation mismatches detected.'
          : `Detected ${consistency.issues.length} consistency issue(s) (${consistency.blockingIssues.length} blocking, ${consistency.warnings.length} warning). Release gate: ${consistency.verdict}.`,
      matchedNodes,
      consistency,
    };
  }

  if (intent === 'unverified_features') {
    const unverified = filterNodesByStatus(store, ['unknown', 'stale', 'failed']);
    return {
      intent,
      query,
      answer: `Found ${unverified.length} unverified/stale/failed node(s) across the graph.`,
      matchedNodes: unverified,
    };
  }

  if (intent === 'decision_rationale') {
    const candidates = context?.targetUrn
      ? [store.getNode(context.targetUrn)].filter((n): n is GraphNode => Boolean(n))
      : resolveCandidateNodes(
          store,
          query,
          new Set(['DesignDecision', 'PolicyRule', 'UserDirective']),
        );

    const decisionNodes = candidates.filter(
      (n) =>
        n.kind === 'DesignDecision' ||
        n.kind === 'PolicyRule' ||
        n.kind === 'UserDirective',
    );
    const selected = decisionNodes.length > 0 ? decisionNodes.slice(0, 5) : candidates.slice(0, 5);

    const rationaleDetails = selected.map((decision) => {
      const outgoing = store.getOutgoingEdges(decision.id);
      const approvedBy: GraphNode[] = [];
      const relatedDecisions: GraphNode[] = [];
      for (const edge of outgoing) {
        const tgt = store.getNode(edge.target);
        if (!tgt) continue;
        if (tgt.kind === 'UserDirective') approvedBy.push(tgt);
        if (tgt.kind === 'DesignDecision') relatedDecisions.push(tgt);
      }
      return {
        decision,
        decidedAt: decision.createdAt,
        approvedBy,
        relatedDecisions,
        summary: decision.summary,
      };
    });

    return {
      intent,
      query,
      answer:
        rationaleDetails.length === 0
          ? 'No matching design decision found.'
          : rationaleDetails
              .map(
                (r) =>
                  `${r.decision.slug} (${r.decision.title}, ${r.decidedAt ?? 'undated'}): ${r.summary ?? 'No summary'}${r.approvedBy.length > 0 ? ` [approved by ${r.approvedBy.map((u) => u.slug).join(', ')}]` : ''}`,
              )
              .join(' | '),
      matchedNodes: selected,
      rationaleDetails,
    };
  }

  const matchedNodes = resolveCandidateNodes(store, query);
  return {
    intent: 'keyword_search',
    query,
    answer: `Found ${matchedNodes.length} matching graph node(s) for "${query}".`,
    matchedNodes,
  };
}

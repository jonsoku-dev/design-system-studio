import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  createEdgeId,
  formatGraphUrn,
  type EdgeRelation,
  type EntityKind,
  type GraphEdge,
  type GraphNode,
  type GraphUrn,
  type VerificationStatus,
} from './contracts.js';

export const REQUIRED_INTERVIEW_FILES = [
  'README.md',
  'users.md',
  'round-1.md',
  'round-2.md',
  'round-3.md',
  'round-4.md',
] as const;

export type InterviewRawNodeType =
  | 'user_message'
  | 'directive'
  | 'interview_round'
  | 'decision';

export interface InterviewRawNode {
  id: string;
  type: InterviewRawNodeType;
  location: string;
  title?: string;
  question?: string;
  status?: string;
  implementation?: string;
  message_id?: string;
  sha256?: string;
}

export interface InterviewRawEdge {
  source: string;
  relation: string;
  target: string;
}

export interface InterviewGraphSnapshot {
  scope: string;
  version: number;
  date: string;
  canonical: string;
  snapshot: boolean;
  thread?: string;
  files: Record<string, string>;
  nodes: InterviewRawNode[];
  edges: InterviewRawEdge[];
}

export interface InterviewFileVerification {
  file: string;
  expectedSha256: string | null;
  actualSha256: string | null;
  status: 'ok' | 'missing' | 'hash_mismatch' | 'missing_digest' | 'untracked';
}

export interface DanglingInterviewEdge {
  source: string;
  relation: string;
  target: string;
  missingEndpoints: Array<'source' | 'target'>;
}

export interface InterviewVerificationReport {
  valid: boolean;
  driftDetected: boolean;
  interviewDir: string;
  graphVersion: number;
  date: string;
  files: InterviewFileVerification[];
  mismatchedFiles: string[];
  missingFiles: string[];
  missingDigestFiles: string[];
  danglingEdges: DanglingInterviewEdge[];
}

export interface ParsedPolicyMetadata {
  id: string;
  title: string;
  description: string;
  userRefs: string[];
  decisionRefs: string[];
}

export interface ParsedDecisionMetadata {
  id: string;
  round: number;
  topic: string;
  summary: string;
  questionLink: string;
  relatedDecisions: string[];
}

export interface ParsedUserDirectiveMetadata {
  id: string;
  title: string;
  excerpt: string;
}

export interface InterviewBaseline {
  snapshot: InterviewGraphSnapshot;
  verification: InterviewVerificationReport;
  policies: ParsedPolicyMetadata[];
  decisions: ParsedDecisionMetadata[];
  userDirectives: ParsedUserDirectiveMetadata[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  danglingEdges: DanglingInterviewEdge[];
  idToUrn: Record<string, GraphUrn>;
}

export function sha256Text(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseInterviewGraphSnapshot(raw: unknown): InterviewGraphSnapshot {
  if (!isObjectRecord(raw)) {
    throw new Error('Interview graph snapshot must be a JSON object.');
  }
  if (typeof raw['scope'] !== 'string' || typeof raw['version'] !== 'number') {
    throw new Error('Interview graph snapshot missing valid scope or version.');
  }
  if (!isObjectRecord(raw['files'])) {
    throw new Error('Interview graph snapshot missing files digest map.');
  }
  if (!Array.isArray(raw['nodes']) || !Array.isArray(raw['edges'])) {
    throw new Error('Interview graph snapshot missing nodes or edges arrays.');
  }

  const files: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw['files'])) {
    if (typeof val !== 'string') {
      throw new Error(`Invalid sha256 digest for file "${key}" in interview graph.`);
    }
    files[key] = val;
  }

  const nodes: InterviewRawNode[] = raw['nodes'].map((item, idx) => {
    if (!isObjectRecord(item)) {
      throw new Error(`Interview node at index ${idx} is not an object.`);
    }
    const id = item['id'];
    const type = item['type'];
    const location = item['location'];
    if (typeof id !== 'string' || typeof type !== 'string' || typeof location !== 'string') {
      throw new Error(`Interview node at index ${idx} missing id, type, or location.`);
    }
    if (
      type !== 'user_message' &&
      type !== 'directive' &&
      type !== 'interview_round' &&
      type !== 'decision'
    ) {
      throw new Error(`Unsupported interview node type "${type}" on node "${id}".`);
    }
    return {
      id,
      type,
      location,
      title: typeof item['title'] === 'string' ? item['title'] : undefined,
      question: typeof item['question'] === 'string' ? item['question'] : undefined,
      status: typeof item['status'] === 'string' ? item['status'] : undefined,
      implementation:
        typeof item['implementation'] === 'string' ? item['implementation'] : undefined,
      message_id: typeof item['message_id'] === 'string' ? item['message_id'] : undefined,
      sha256: typeof item['sha256'] === 'string' ? item['sha256'] : undefined,
    };
  });

  const edges: InterviewRawEdge[] = raw['edges'].map((item, idx) => {
    if (!isObjectRecord(item)) {
      throw new Error(`Interview edge at index ${idx} is not an object.`);
    }
    const source = item['source'];
    const relation = item['relation'];
    const target = item['target'];
    if (typeof source !== 'string' || typeof relation !== 'string' || typeof target !== 'string') {
      throw new Error(`Interview edge at index ${idx} missing source, relation, or target.`);
    }
    return { source, relation, target };
  });

  return {
    scope: raw['scope'],
    version: raw['version'],
    date: typeof raw['date'] === 'string' ? raw['date'] : '',
    canonical: typeof raw['canonical'] === 'string' ? raw['canonical'] : 'Markdown',
    snapshot: Boolean(raw['snapshot']),
    thread: typeof raw['thread'] === 'string' ? raw['thread'] : undefined,
    files,
    nodes,
    edges,
  };
}

function findDanglingInterviewEdges(
  snapshot: InterviewGraphSnapshot,
): DanglingInterviewEdge[] {
  const knownIds = new Set(snapshot.nodes.map((n) => n.id));
  const dangling: DanglingInterviewEdge[] = [];
  for (const rawEdge of snapshot.edges) {
    const missingEndpoints: Array<'source' | 'target'> = [];
    if (!knownIds.has(rawEdge.source)) missingEndpoints.push('source');
    if (!knownIds.has(rawEdge.target)) missingEndpoints.push('target');
    if (missingEndpoints.length > 0) {
      dangling.push({
        source: rawEdge.source,
        relation: rawEdge.relation,
        target: rawEdge.target,
        missingEndpoints,
      });
    }
  }
  return dangling;
}

export function verifyInterviewFiles(
  interviewDir: string,
  snapshot: InterviewGraphSnapshot,
): InterviewVerificationReport {
  const requiredSet = new Set<string>(REQUIRED_INTERVIEW_FILES);
  const fileSet = new Set<string>([
    ...REQUIRED_INTERVIEW_FILES,
    ...Object.keys(snapshot.files),
  ]);
  const results: InterviewFileVerification[] = [];
  const mismatchedFiles: string[] = [];
  const missingFiles: string[] = [];
  const missingDigestFiles: string[] = [];

  const resolvedInterviewDir = path.resolve(interviewDir);

  for (const file of [...fileSet].sort()) {
    const rawExpected = snapshot.files[file];
    const expectedSha256 =
      typeof rawExpected === 'string' && rawExpected.trim().length > 0
        ? rawExpected
        : null;
    if (!file || path.isAbsolute(file)) {
      throw new Error(`Unsafe interview digest key rejected (absolute/empty path): "${file}".`);
    }
    const fullPath = path.resolve(resolvedInterviewDir, file);
    const rel = path.relative(resolvedInterviewDir, fullPath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Unsafe interview digest key rejected (path traversal): "${file}".`);
    }
    if (!existsSync(fullPath)) {
      results.push({
        file,
        expectedSha256,
        actualSha256: null,
        status: 'missing',
      });
      missingFiles.push(file);
      if (expectedSha256 === null && requiredSet.has(file)) {
        missingDigestFiles.push(file);
      }
      continue;
    }
    const actualSha256 = sha256Text(readFileSync(fullPath));
    if (expectedSha256 === null) {
      results.push({
        file,
        expectedSha256: null,
        actualSha256,
        status: 'missing_digest',
      });
      missingDigestFiles.push(file);
      continue;
    }
    if (actualSha256 !== expectedSha256) {
      results.push({
        file,
        expectedSha256,
        actualSha256,
        status: 'hash_mismatch',
      });
      mismatchedFiles.push(file);
    } else {
      results.push({
        file,
        expectedSha256,
        actualSha256,
        status: 'ok',
      });
    }
  }

  const danglingEdges = findDanglingInterviewEdges(snapshot);
  const driftDetected =
    mismatchedFiles.length > 0 ||
    missingFiles.length > 0 ||
    missingDigestFiles.length > 0;
  return {
    valid: !driftDetected && danglingEdges.length === 0,
    driftDetected,
    interviewDir,
    graphVersion: snapshot.version,
    date: snapshot.date,
    files: results,
    mismatchedFiles,
    missingFiles,
    missingDigestFiles,
    danglingEdges,
  };
}

export function parseInterviewReadmeMetadata(readmeMarkdown: string): {
  policies: ParsedPolicyMetadata[];
  decisions: ParsedDecisionMetadata[];
} {
  const policies: ParsedPolicyMetadata[] = [];
  const policyRegex =
    /\*\*(P\d{2})\s*·\s*([^*]+?)\*\*\s+([^\n]+)\n(?:\n)?([^\n]+)/g;
  for (const match of readmeMarkdown.matchAll(policyRegex)) {
    const id = match[1]?.trim() ?? '';
    const title = match[2]?.trim() ?? '';
    const description = match[3]?.trim() ?? '';
    const refsLine = match[4] ?? '';
    const userRefs = [...refsLine.matchAll(/\[사용자 근거 (U\d+)\]/g)]
      .map((m) => m[1])
      .filter((v): v is string => typeof v === 'string');
    const decisionRefs = [...refsLine.matchAll(/\[(Q\d+)\]\(#d\d+\)/g)]
      .map((m) => m[1]?.replace(/^Q(\d)$/, 'Q0$1'))
      .filter((v): v is string => typeof v === 'string');
    if (id) {
      policies.push({ id, title, description, userRefs, decisionRefs });
    }
  }

  const decisions: ParsedDecisionMetadata[] = [];
  let currentRound = 1;
  const lines = readmeMarkdown.split(/\r?\n/);
  for (const line of lines) {
    const roundMatch = /^###\s+(\d+)\./.exec(line);
    if (roundMatch?.[1]) {
      currentRound = Number(roundMatch[1]);
      continue;
    }
    const rowMatch =
      /^\|\s*<a id="d(\d{2})"><\/a>\[Q(\d+)\]\(([^)]+)\)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|$/.exec(
        line,
      );
    if (rowMatch) {
      const paddedNum = rowMatch[1] ?? '00';
      const id = `Q${paddedNum}`;
      const questionLink = rowMatch[3]?.trim() ?? '';
      const topic = rowMatch[4]?.trim() ?? '';
      const summary = rowMatch[5]?.trim() ?? '';
      const relatedCell = rowMatch[6] ?? '';
      const relatedDecisions = [...relatedCell.matchAll(/\[Q(\d+)\]/g)].map((m) => {
        const n = m[1] ?? '0';
        return `Q${n.padStart(2, '0')}`;
      });
      decisions.push({
        id,
        round: currentRound,
        topic,
        summary,
        questionLink,
        relatedDecisions,
      });
    }
  }

  return { policies, decisions };
}

export function parseUsersMarkdownMetadata(usersMarkdown: string): ParsedUserDirectiveMetadata[] {
  const results: ParsedUserDirectiveMetadata[] = [];
  const headingRegex = /^##\s+(U\d+)\s*·\s*(.+)$/gm;
  const matches = [...usersMarkdown.matchAll(headingRegex)];
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    if (!current) continue;
    const id = current[1]?.trim() ?? '';
    const title = current[2]?.trim() ?? '';
    const startIdx = (current.index ?? 0) + current[0].length;
    const nextMatch = matches[i + 1];
    const endIdx = nextMatch?.index ?? usersMarkdown.length;
    const bodyLines = usersMarkdown
      .slice(startIdx, endIdx)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('<a ') && !l.startsWith('['));
    const excerpt = bodyLines.join(' ').slice(0, 220);
    results.push({ id, title, excerpt });
  }
  return results;
}

function mapRawTypeToEntityKind(type: InterviewRawNodeType): EntityKind {
  switch (type) {
    case 'user_message':
      return 'UserDirective';
    case 'directive':
      return 'PolicyRule';
    case 'interview_round':
      return 'InterviewRound';
    case 'decision':
      return 'DesignDecision';
  }
}

function mapInterviewRelation(relation: string): EdgeRelation {
  switch (relation) {
    case 'stated_in':
    case 'approved_by':
    case 'requested_by':
    case 'part_of':
      return 'derives_from';
    case 'governs':
    case 'see_also':
    default:
      return 'references';
  }
}

function mapImplementationToVerificationStatus(
  node: InterviewRawNode,
  driftDetected: boolean,
): VerificationStatus {
  if (driftDetected) return 'stale';
  if (node.type === 'user_message' || node.type === 'interview_round' || node.type === 'directive') {
    return 'verified';
  }
  if (node.implementation === 'verified') return 'verified';
  if (node.implementation === 'failed') return 'failed';
  if (node.implementation === 'stale') return 'stale';
  return 'unknown';
}

export function verifyInterviewBaseline(interviewDir: string): InterviewVerificationReport {
  const graphPath = path.join(interviewDir, 'graph.json');
  if (!existsSync(graphPath)) {
    throw new Error(`Interview graph snapshot not found at ${graphPath}`);
  }
  const snapshot = parseInterviewGraphSnapshot(JSON.parse(readFileSync(graphPath, 'utf8')));
  return verifyInterviewFiles(interviewDir, snapshot);
}

export function loadInterviewBaseline(
  interviewDir: string,
  options?: { repoRelativePrefix?: string },
): InterviewBaseline {
  const graphPath = path.join(interviewDir, 'graph.json');
  if (!existsSync(graphPath)) {
    throw new Error(`Interview graph snapshot not found at ${graphPath}`);
  }
  const snapshot = parseInterviewGraphSnapshot(JSON.parse(readFileSync(graphPath, 'utf8')));
  const verification = verifyInterviewFiles(interviewDir, snapshot);

  const readmePath = path.join(interviewDir, 'README.md');
  const usersPath = path.join(interviewDir, 'users.md');
  const readmeText = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : '';
  const usersText = existsSync(usersPath) ? readFileSync(usersPath, 'utf8') : '';

  const { policies, decisions } = parseInterviewReadmeMetadata(readmeText);
  const userDirectives = parseUsersMarkdownMetadata(usersText);

  const policyById = new Map(policies.map((p) => [p.id, p]));
  const decisionById = new Map(decisions.map((d) => [d.id, d]));
  const userById = new Map(userDirectives.map((u) => [u.id, u]));

  const prefix = options?.repoRelativePrefix ?? 'docs/interview';
  const versionStr = String(snapshot.version);
  const idToUrn: Record<string, GraphUrn> = {};

  const nodes: GraphNode[] = snapshot.nodes.map((rawNode) => {
    const kind = mapRawTypeToEntityKind(rawNode.type);
    const urn = formatGraphUrn({
      scope: 'project',
      kind,
      slug: rawNode.id,
      version: versionStr,
    });
    idToUrn[rawNode.id] = urn;

    const [filePart, anchorPart] = rawNode.location.split('#');
    const sourcePath = filePart ? `${prefix}/${filePart}` : `${prefix}/README.md`;

    const policyMeta = policyById.get(rawNode.id);
    const decisionMeta = decisionById.get(rawNode.id);
    const userMeta = userById.get(rawNode.id);

    const title =
      rawNode.title ??
      policyMeta?.title ??
      decisionMeta?.topic ??
      userMeta?.title ??
      rawNode.id;

    const summary =
      policyMeta?.description ??
      decisionMeta?.summary ??
      userMeta?.excerpt;

    return {
      id: urn,
      scope: 'project',
      kind,
      slug: rawNode.id,
      version: versionStr,
      title,
      summary,
      status: mapImplementationToVerificationStatus(rawNode, verification.driftDetected),
      sourcePath,
      anchor: anchorPart,
      sha256: rawNode.sha256 ?? (filePart ? snapshot.files[filePart] : undefined),
      tags: [
        'interview-baseline',
        rawNode.type,
        ...(decisionMeta ? [`round-${decisionMeta.round}`] : []),
      ],
      metadata: {
        interviewId: rawNode.id,
        interviewType: rawNode.type,
        interviewStatus: rawNode.status,
        implementationStatus: rawNode.implementation,
        questionLocation: rawNode.question ? `${prefix}/${rawNode.question}` : undefined,
        messageId: rawNode.message_id,
        round: decisionMeta?.round,
        relatedDecisions: decisionMeta?.relatedDecisions,
        interviewDate: snapshot.date,
      },
      createdAt: snapshot.date,
      updatedAt: snapshot.date,
    };
  });

  const edgeMap = new Map<string, GraphEdge>();
  const danglingEdges: DanglingInterviewEdge[] = [];
  for (const rawEdge of snapshot.edges) {
    const sourceUrn = idToUrn[rawEdge.source];
    const targetUrn = idToUrn[rawEdge.target];
    if (!sourceUrn || !targetUrn) {
      const missingEndpoints: Array<'source' | 'target'> = [];
      if (!sourceUrn) missingEndpoints.push('source');
      if (!targetUrn) missingEndpoints.push('target');
      danglingEdges.push({
        source: rawEdge.source,
        relation: rawEdge.relation,
        target: rawEdge.target,
        missingEndpoints,
      });
      continue;
    }
    const relation = mapInterviewRelation(rawEdge.relation);
    const edgeId = createEdgeId(sourceUrn, relation, targetUrn);
    const existing = edgeMap.get(edgeId);
    if (existing) {
      const prevRels = Array.isArray(existing.metadata?.['interviewRelations'])
        ? (existing.metadata['interviewRelations'] as string[])
        : [];
      if (!prevRels.includes(rawEdge.relation)) {
        prevRels.push(rawEdge.relation);
      }
      existing.metadata = {
        ...existing.metadata,
        interviewRelations: prevRels,
      };
      continue;
    }
    edgeMap.set(edgeId, {
      id: edgeId,
      source: sourceUrn,
      relation,
      target: targetUrn,
      metadata: {
        interviewRelation: rawEdge.relation,
        interviewRelations: [rawEdge.relation],
      },
      createdAt: snapshot.date,
    });
  }

  return {
    snapshot,
    verification,
    policies,
    decisions,
    userDirectives,
    nodes,
    edges: [...edgeMap.values()].sort((a, b) => a.id.localeCompare(b.id)),
    danglingEdges,
    idToUrn,
  };
}

import type { EntityKind, GraphNode, GraphUrn } from './contracts.js';
import type { TripleGraphStore } from './graph-store.js';

export interface GuardedAutoBlock {
  id: string;
  content: string;
  startLine: number;
  endLine: number;
}

export interface HumanDocSection {
  index: number;
  content: string;
  startLine: number;
  endLine: number;
  hasReviewFlag: boolean;
}

export interface ParsedGuardedDocument {
  autoBlocks: GuardedAutoBlock[];
  humanSections: HumanDocSection[];
}

export interface GuardedDocUpdateResult {
  markdown: string;
  updatedBlockIds: string[];
  missingBlockIds: string[];
  humanSectionsPreserved: number;
  humanSectionsFlaggedForReview: number[];
}

export type MismatchCategory =
  | 'documented_not_implemented'
  | 'implemented_not_documented'
  | 'orphan_test'
  | 'doc_references_deleted_api'
  | 'stale_media_or_guide'
  | 'stale_verification_after_change'
  | 'failed_verification'
  | 'interview_drift';

export type IssueSeverity = 'blocking' | 'warning';

export interface ConsistencyIssue {
  id: string;
  category: MismatchCategory;
  severity: IssueSeverity;
  urn?: GraphUrn;
  relatedUrns?: GraphUrn[];
  message: string;
  suggestion: string;
}

export interface HumanReviewFlag {
  docUrn: GraphUrn;
  sourcePath?: string;
  reason: string;
  changedSourceUrns: GraphUrn[];
}

export interface ConsistencyCheckReport {
  verdict: 'pass' | 'blocked';
  checkedAt: string;
  issues: ConsistencyIssue[];
  blockingIssues: ConsistencyIssue[];
  warnings: ConsistencyIssue[];
  humanSectionsNeedingReview: HumanReviewFlag[];
  summary: {
    totalIssues: number;
    blockingCount: number;
    warningCount: number;
    byCategory: Record<MismatchCategory, number>;
  };
}

export interface ConsistencyCheckOptions {
  interviewDriftDetected?: boolean;
  changedSourceUrns?: GraphUrn[];
  blockingCategories?: MismatchCategory[];
  strictImplementedDocs?: boolean;
}

const AUTO_START_REGEX = /^<!--\s*dss:auto:start:([a-zA-Z0-9._:-]+)\s*-->$/;
const AUTO_END_REGEX = /^<!--\s*dss:auto:end:([a-zA-Z0-9._:-]+)\s*-->$/;
const AUTO_MARKER_INLINE_REGEX =
  /<!--(\s*dss:auto:(?:start|end):[a-zA-Z0-9._:-]+\s*)-->/g;
const REVIEW_FLAG_REGEX = /<!--\s*dss:review-required:[^>]*-->/;
const YAML_FRONTMATTER_REGEX =
  /^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

interface FenceState {
  char: '`' | '~';
  length: number;
}

function parseOpeningFence(line: string): FenceState | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match?.[1]) return null;
  const fence = match[1];
  const info = match[2] ?? '';
  const char = fence[0] as '`' | '~';
  if (char === '`' && info.includes('`')) {
    return null;
  }
  return { char, length: fence.length };
}

function isClosingFence(line: string, fence: FenceState): boolean {
  const escapedChar = fence.char === '`' ? '`' : '~';
  const pattern = new RegExp(`^ {0,3}${escapedChar}{${fence.length},}[ \\t]*$`);
  return pattern.test(line);
}

function sanitizeGuardedBlockBody(body: string): string {
  const cleanBody = body.replace(/^\n+|\n+$/g, '');
  if (cleanBody.length === 0) return '';

  const lines = cleanBody.split(/\r?\n/);
  const sanitizedLines: string[] = [];
  let activeFence: FenceState | null = null;

  for (const line of lines) {
    if (activeFence) {
      sanitizedLines.push(line);
      if (isClosingFence(line, activeFence)) {
        activeFence = null;
      }
      continue;
    }

    const openingFence = parseOpeningFence(line);
    if (openingFence) {
      activeFence = openingFence;
      sanitizedLines.push(line);
      continue;
    }

    sanitizedLines.push(
      line.replace(AUTO_MARKER_INLINE_REGEX, '&lt;!--$1--&gt;'),
    );
  }

  // Prevent an unclosed fence inside replacement text from swallowing the real end marker
  if (activeFence) {
    sanitizedLines.push(activeFence.char.repeat(activeFence.length));
  }

  return sanitizedLines.join('\n');
}

export function parseGuardedDocument(markdown: string): ParsedGuardedDocument {
  const lines = markdown.split(/\r?\n/);
  const autoBlocks: GuardedAutoBlock[] = [];
  const humanSections: HumanDocSection[] = [];

  let activeBlock: { id: string; startLine: number; lines: string[] } | null = null;
  let activeFence: FenceState | null = null;
  let humanStartLine = 1;
  let humanLines: string[] = [];

  const flushHuman = (endLine: number): void => {
    const joined = humanLines.join('\n');
    if (joined.trim().length > 0) {
      humanSections.push({
        index: humanSections.length,
        content: joined,
        startLine: humanStartLine,
        endLine,
        hasReviewFlag: REVIEW_FLAG_REGEX.test(joined),
      });
    }
    humanLines = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const lineNum = i + 1;
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (activeFence) {
      if (activeBlock) {
        activeBlock.lines.push(line);
      } else {
        if (humanLines.length === 0) {
          humanStartLine = lineNum;
        }
        humanLines.push(line);
      }
      if (isClosingFence(line, activeFence)) {
        activeFence = null;
      }
      continue;
    }

    const openingFence = parseOpeningFence(line);
    if (openingFence) {
      activeFence = openingFence;
      if (activeBlock) {
        activeBlock.lines.push(line);
      } else {
        if (humanLines.length === 0) {
          humanStartLine = lineNum;
        }
        humanLines.push(line);
      }
      continue;
    }

    if (!activeBlock) {
      const startMatch = AUTO_START_REGEX.exec(trimmed);
      if (startMatch?.[1]) {
        flushHuman(lineNum - 1);
        activeBlock = { id: startMatch[1], startLine: lineNum, lines: [] };
        continue;
      }
      if (humanLines.length === 0) {
        humanStartLine = lineNum;
      }
      humanLines.push(line);
    } else {
      const endMatch = AUTO_END_REGEX.exec(trimmed);
      if (endMatch?.[1] === activeBlock.id) {
        autoBlocks.push({
          id: activeBlock.id,
          content: activeBlock.lines.join('\n'),
          startLine: activeBlock.startLine,
          endLine: lineNum,
        });
        activeBlock = null;
        humanStartLine = lineNum + 1;
      } else {
        activeBlock.lines.push(line);
      }
    }
  }

  if (activeBlock) {
    throw new Error(
      `Unclosed dss:auto block "${activeBlock.id}" starting at line ${activeBlock.startLine}`,
    );
  }
  flushHuman(lines.length);

  return { autoBlocks, humanSections };
}

export function renderGuardedBlock(id: string, body: string): string {
  const cleanBody = sanitizeGuardedBlockBody(body);
  return `<!-- dss:auto:start:${id} -->\n${cleanBody}\n<!-- dss:auto:end:${id} -->`;
}

export function updateGuardedBlocks(
  markdown: string,
  updates: Record<string, string>,
  options?: {
    flagHumanSectionsForReview?: boolean;
    reviewReason?: string;
  },
): GuardedDocUpdateResult {
  const parsed = parseGuardedDocument(markdown);
  const lines = markdown.split(/\r?\n/);
  const updatedBlockIds: string[] = [];
  const foundIds = new Set<string>();
  const blockByStartLine = new Map<number, GuardedAutoBlock>(
    parsed.autoBlocks.map((b) => [b.startLine, b]),
  );

  const outputLines: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const block = blockByStartLine.get(i + 1);
    if (block) {
      foundIds.add(block.id);
      if (Object.prototype.hasOwnProperty.call(updates, block.id)) {
        const sanitized = sanitizeGuardedBlockBody(updates[block.id] ?? '');
        outputLines.push(`<!-- dss:auto:start:${block.id} -->`);
        if (sanitized.length > 0) {
          outputLines.push(...sanitized.split(/\r?\n/));
        }
        outputLines.push(`<!-- dss:auto:end:${block.id} -->`);
        updatedBlockIds.push(block.id);
        i = block.endLine;
        continue;
      }
    }
    outputLines.push(line);
    i += 1;
  }

  let resultMarkdown = outputLines.join('\n');
  const humanSectionsFlaggedForReview: number[] = [];

  if (options?.flagHumanSectionsForReview && parsed.humanSections.length > 0) {
    const reason = (
      options.reviewReason ?? 'Linked SSOT source changed; review human prose'
    ).replace(/-->/g, '--&gt;');
    const marker = `<!-- dss:review-required: ${reason} -->`;
    for (const section of parsed.humanSections) {
      humanSectionsFlaggedForReview.push(section.index);
    }
    if (!REVIEW_FLAG_REGEX.test(resultMarkdown)) {
      const fmMatch = YAML_FRONTMATTER_REGEX.exec(resultMarkdown);
      if (fmMatch) {
        const frontmatter = fmMatch[0];
        const remainder = resultMarkdown.slice(frontmatter.length);
        resultMarkdown = frontmatter.endsWith('\n')
          ? `${frontmatter}${marker}\n${remainder}`
          : `${frontmatter}\n${marker}`;
      } else {
        resultMarkdown = `${marker}\n${resultMarkdown}`;
      }
    } else {
      resultMarkdown = resultMarkdown.replace(REVIEW_FLAG_REGEX, marker);
    }
  }

  const missingBlockIds = Object.keys(updates).filter((id) => !foundIds.has(id));

  return {
    markdown: resultMarkdown,
    updatedBlockIds,
    missingBlockIds,
    humanSectionsPreserved: parsed.humanSections.length,
    humanSectionsFlaggedForReview,
  };
}

const IMPLEMENTABLE_KINDS: ReadonlySet<EntityKind> = new Set([
  'Requirement',
  'Specification',
  'Component',
  'PublicAPI',
]);

const IMPLEMENTATION_KINDS: ReadonlySet<EntityKind> = new Set([
  'Module',
  'Function',
  'PublicAPI',
  'Component',
]);

const DEFAULT_BLOCKING_CATEGORIES: ReadonlySet<MismatchCategory> = new Set([
  'documented_not_implemented',
  'doc_references_deleted_api',
  'stale_verification_after_change',
  'failed_verification',
  'interview_drift',
]);

interface ParsedSemver {
  core: number[];
  prerelease: string[];
}

function tryParseSemver(value: string): ParsedSemver | null {
  const match =
    /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
      value.trim(),
    );
  if (!match?.[1]) return null;
  const core = match[1].split('.').map((part) => Number.parseInt(part, 10));
  if (core.some((n) => Number.isNaN(n))) return null;
  const prerelease = match[2] ? match[2].split('.') : [];
  return { core, prerelease };
}

export function compareSemverOrString(a: string, b: string): number {
  const pa = tryParseSemver(a);
  const pb = tryParseSemver(b);
  if (pa && pb) {
    const coreLen = Math.max(pa.core.length, pb.core.length);
    for (let i = 0; i < coreLen; i += 1) {
      const diff = (pa.core[i] ?? 0) - (pb.core[i] ?? 0);
      if (diff !== 0) return diff;
    }

    const aHasPre = pa.prerelease.length > 0;
    const bHasPre = pb.prerelease.length > 0;
    if (!aHasPre && !bHasPre) return 0;
    if (!aHasPre && bHasPre) return 1;
    if (aHasPre && !bHasPre) return -1;

    const preLen = Math.max(pa.prerelease.length, pb.prerelease.length);
    for (let i = 0; i < preLen; i += 1) {
      const idA = pa.prerelease[i];
      const idB = pb.prerelease[i];
      if (idA === undefined) return -1;
      if (idB === undefined) return 1;
      if (idA === idB) continue;

      const aIsNum = /^\d+$/.test(idA);
      const bIsNum = /^\d+$/.test(idB);
      if (aIsNum && bIsNum) {
        const diff = Number.parseInt(idA, 10) - Number.parseInt(idB, 10);
        if (diff !== 0) return diff;
      } else if (aIsNum !== bIsNum) {
        return aIsNum ? -1 : 1;
      } else {
        return idA < idB ? -1 : 1;
      }
    }
    return 0;
  }
  return a.localeCompare(b);
}

export function checkConsistency(
  store: TripleGraphStore,
  options?: ConsistencyCheckOptions,
): ConsistencyCheckReport {
  const checkedAt = new Date().toISOString();
  const issues: ConsistencyIssue[] = [];
  const humanSectionsNeedingReview: HumanReviewFlag[] = [];

  const blockingSet: ReadonlySet<MismatchCategory> = options?.blockingCategories
    ? new Set(options.blockingCategories)
    : options?.strictImplementedDocs
      ? new Set([
          ...DEFAULT_BLOCKING_CATEGORIES,
          'implemented_not_documented',
          'orphan_test',
          'stale_media_or_guide',
        ])
      : DEFAULT_BLOCKING_CATEGORIES;

  let issueSeq = 0;
  const pushIssue = (
    category: MismatchCategory,
    message: string,
    suggestion: string,
    urn?: GraphUrn,
    relatedUrns?: GraphUrn[],
  ): void => {
    issueSeq += 1;
    issues.push({
      id: `cons_${String(issueSeq).padStart(4, '0')}`,
      category,
      severity: blockingSet.has(category) ? 'blocking' : 'warning',
      urn,
      relatedUrns,
      message,
      suggestion,
    });
  };

  if (options?.interviewDriftDetected) {
    pushIssue(
      'interview_drift',
      'Immutable interview baseline SHA-256 mismatch detected under docs/interview/.',
      'Restore docs/interview/* or follow P03 change protocol and regenerate project graph.',
    );
  }

  const allNodes = store.listNodes();
  const changedSet = new Set<GraphUrn>(options?.changedSourceUrns ?? []);

  // 1. Check Documentation nodes for:
  //    - documented_not_implemented
  //    - doc_references_deleted_api
  //    - stale_media_or_guide
  //    - human review flags when referenced sources changed
  for (const docNode of allNodes.filter((n) => n.kind === 'Documentation')) {
    const docEdges = store.getOutgoingEdges(docNode.id);
    const changedTargets: GraphUrn[] = [];

    for (const edge of docEdges) {
      if (edge.relation !== 'documents' && edge.relation !== 'references') continue;
      const target = store.getNode(edge.target);

      if (!target || target.metadata?.['deleted'] === true) {
        pushIssue(
          'doc_references_deleted_api',
          `Documentation "${docNode.title}" (${docNode.id}) references deleted or missing entity ${edge.target}.`,
          'Update or remove the stale API reference in the documentation.',
          docNode.id,
          [edge.target],
        );
        continue;
      }

      if (changedSet.has(target.id)) {
        changedTargets.push(target.id);
      }

      if (edge.relation === 'documents' && IMPLEMENTABLE_KINDS.has(target.kind)) {
        const hasImplementer =
          target.metadata?.['implemented'] === true ||
          store.getIncomingEdges(target.id, 'implements').length > 0 ||
          (target.kind === 'Component' &&
            store.getOutgoingEdges(target.id, 'implements').length > 0);
        if (!hasImplementer && target.metadata?.['documentedOnlyAllowed'] !== true) {
          pushIssue(
            'documented_not_implemented',
            `Documentation "${docNode.title}" documents "${target.title}" (${target.id}) which has no linked implementation.`,
            'Implement the documented feature or mark the specification as planned.',
            docNode.id,
            [target.id],
          );
        }
      }

      const screenshotVersion = docNode.metadata?.['screenshotVersion'];
      const guideVersion = docNode.metadata?.['guideVersion'];
      if (
        typeof screenshotVersion === 'string' &&
        compareSemverOrString(screenshotVersion, target.version) < 0
      ) {
        pushIssue(
          'stale_media_or_guide',
          `Documentation "${docNode.title}" uses outdated screenshot version ${screenshotVersion} for "${target.title}" (${target.version}).`,
          'Re-capture screenshots and update screenshotVersion metadata.',
          docNode.id,
          [target.id],
        );
      }
      if (
        typeof guideVersion === 'string' &&
        compareSemverOrString(guideVersion, target.version) < 0
      ) {
        pushIssue(
          'stale_media_or_guide',
          `Documentation "${docNode.title}" guide version ${guideVersion} lags behind "${target.title}" (${target.version}).`,
          'Refresh guide content and bump guideVersion.',
          docNode.id,
          [target.id],
        );
      }
    }

    if (docNode.status === 'stale') {
      pushIssue(
        'stale_media_or_guide',
        `Documentation "${docNode.title}" (${docNode.id}) is marked stale.`,
        'Regenerate auto-blocks and review human-authored prose.',
        docNode.id,
      );
    }

    if (changedTargets.length > 0 || docNode.metadata?.['needsReview'] === true) {
      humanSectionsNeedingReview.push({
        docUrn: docNode.id,
        sourcePath: docNode.sourcePath,
        reason:
          typeof docNode.metadata?.['reviewReason'] === 'string'
            ? docNode.metadata['reviewReason']
            : 'Linked implementation or specification changed; review human-authored sections.',
        changedSourceUrns: changedTargets,
      });
    }
  }

  // 2. Implemented but not documented
  for (const implNode of allNodes.filter((n) => IMPLEMENTATION_KINDS.has(n.kind))) {
    if (implNode.metadata?.['deleted'] === true || implNode.metadata?.['internalOnly'] === true) {
      continue;
    }
    const docIncoming = store
      .getIncomingEdges(implNode.id, 'documents')
      .filter((e) => store.getNode(e.source)?.kind === 'Documentation');
    if (docIncoming.length === 0) {
      pushIssue(
        'implemented_not_documented',
        `${implNode.kind} "${implNode.title}" (${implNode.id}) has no linked Documentation node.`,
        'Add or regenerate a Documentation node linking to this implementation.',
        implNode.id,
      );
    }
  }

  // 3. Orphan tests without requirement or decision link
  for (const testNode of allNodes.filter((n) => n.kind === 'TestCase')) {
    const linkedRequirement = hasReachableRequirementOrDecision(store, testNode.id, 4);
    if (!linkedRequirement) {
      pushIssue(
        'orphan_test',
        `TestCase "${testNode.title}" (${testNode.id}) is not linked to any Requirement or DesignDecision.`,
        'Link this test to a Requirement, Specification, or DesignDecision in the graph.',
        testNode.id,
      );
    }
  }

  // 4. Stale or failed verification evidence
  for (const evNode of allNodes.filter((n) => n.kind === 'VerificationEvidence')) {
    if (evNode.status === 'failed') {
      pushIssue(
        'failed_verification',
        `VerificationEvidence "${evNode.title}" (${evNode.id}) is in failed state.`,
        'Fix the failing check and re-run verification before release.',
        evNode.id,
      );
      continue;
    }
    if (evNode.status === 'stale') {
      pushIssue(
        'stale_verification_after_change',
        `VerificationEvidence "${evNode.title}" (${evNode.id}) is stale after upstream changes.`,
        'Re-run the affected verification checks to restore verified status.',
        evNode.id,
      );
      continue;
    }
    if (evNode.status === 'verified' && evNode.updatedAt) {
      for (const edge of store.getOutgoingEdges(evNode.id, 'verifies')) {
        const target = store.getNode(edge.target);
        if (target?.updatedAt && target.updatedAt > evNode.updatedAt) {
          pushIssue(
            'stale_verification_after_change',
            `VerificationEvidence "${evNode.title}" (${evNode.id}) predates update to "${target.title}" (${target.updatedAt} > ${evNode.updatedAt}).`,
            'Re-run verification against the updated implementation.',
            evNode.id,
            [target.id],
          );
        }
      }
    }
  }

  const byCategory: Record<MismatchCategory, number> = {
    documented_not_implemented: 0,
    implemented_not_documented: 0,
    orphan_test: 0,
    doc_references_deleted_api: 0,
    stale_media_or_guide: 0,
    stale_verification_after_change: 0,
    failed_verification: 0,
    interview_drift: 0,
  };
  for (const issue of issues) {
    byCategory[issue.category] += 1;
  }

  const blockingIssues = issues.filter((i) => i.severity === 'blocking');
  const warnings = issues.filter((i) => i.severity === 'warning');

  return {
    verdict: blockingIssues.length === 0 ? 'pass' : 'blocked',
    checkedAt,
    issues,
    blockingIssues,
    warnings,
    humanSectionsNeedingReview,
    summary: {
      totalIssues: issues.length,
      blockingCount: blockingIssues.length,
      warningCount: warnings.length,
      byCategory,
    },
  };
}

function hasReachableRequirementOrDecision(
  store: TripleGraphStore,
  startUrn: GraphUrn,
  maxDepth: number,
): boolean {
  const visited = new Set<GraphUrn>([startUrn]);
  const queue: Array<{ urn: GraphUrn; depth: number }> = [{ urn: startUrn, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || current.depth >= maxDepth) continue;

    for (const edge of store.getOutgoingEdges(current.urn)) {
      const target = store.getNode(edge.target);
      if (
        target &&
        (target.kind === 'Requirement' ||
          target.kind === 'DesignDecision' ||
          target.kind === 'PolicyRule')
      ) {
        return true;
      }
      if (!visited.has(edge.target)) {
        visited.add(edge.target);
        queue.push({ urn: edge.target, depth: current.depth + 1 });
      }
    }
  }
  return false;
}

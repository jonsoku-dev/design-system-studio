import {
  formatGraphUrn,
  type FailureCategory,
  type FailureRecordEntry,
  type GraphScope,
  type GraphUrn,
} from './contracts.js';
import type { TripleGraphStore } from './graph-store.js';

export interface FailureLookupQuery {
  text?: string;
  targetUrns?: GraphUrn[];
  tags?: string[];
  scope?: GraphScope;
  includePersonalPreferences?: boolean;
  includeResolved?: boolean;
  minScore?: number;
}

export interface FailureMatch {
  record: FailureRecordEntry;
  score: number;
  matchedTerms: string[];
  matchedUrns: GraphUrn[];
}

export interface RetryConditionEvaluationResult {
  evaluatedAt: string;
  environment: Record<string, string>;
  newlyEligible: Array<{
    record: FailureRecordEntry;
    reasons: string[];
  }>;
  stillBlocked: FailureRecordEntry[];
}

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  return new Set(tokens);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractNumericSuffix(id: string): number | null {
  const match = /(\d+)$/.exec(id.trim());
  if (!match?.[1]) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function containsKeyToken(textLower: string, keyLower: string): boolean {
  if (!keyLower) return false;
  if (/^[a-z0-9_.-]+$/i.test(keyLower)) {
    const pattern = new RegExp(`(?:^|[^a-z0-9_-])${escapeRegExp(keyLower)}(?:$|[^a-z0-9_-])`, 'i');
    return pattern.test(textLower);
  }
  return textLower.includes(keyLower);
}

function containsValueToken(textLower: string, valLower: string): boolean {
  if (!valLower) return false;
  if (/^[a-z0-9_.-]+$/i.test(valLower)) {
    const pattern = new RegExp(`(?:^|[^a-z0-9_.-])${escapeRegExp(valLower)}(?:$|[^a-z0-9_.-])`, 'i');
    return pattern.test(textLower);
  }
  return textLower.includes(valLower);
}

function cleanExtractedValue(raw: string): string {
  let cleaned = raw
    .trim()
    .replace(/^['"`(]+|['"`),;.!?]+$/g, '');
  if (/^[a-z0-9]/i.test(cleaned)) {
    cleaned = cleaned.replace(/(?:이지|이|가|은|는|을|를|도|만)$/u, '');
  }
  return cleaned.trim().toLowerCase();
}

interface ParsedSemVer {
  core: number[];
  prerelease: Array<number | string>;
}

function parseSemVer(raw: string): ParsedSemVer | null {
  const cleaned = raw.trim().replace(/^['"`v]+|['"`]+$/gi, '');
  const match = cleaned.match(
    /^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/,
  );
  if (!match) return null;
  const core = match[1]!.split('.').map((seg) => Number.parseInt(seg, 10));
  const prerelease: Array<number | string> = match[2]
    ? match[2].split('.').map((id) => (/^\d+$/.test(id) ? Number.parseInt(id, 10) : id))
    : [];
  return { core, prerelease };
}

function compareSemVer(a: ParsedSemVer, b: ParsedSemVer): number {
  const len = Math.max(a.core.length, b.core.length);
  for (let i = 0; i < len; i += 1) {
    const av = a.core[i] ?? 0;
    const bv = b.core[i] ?? 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  const aHasPre = a.prerelease.length > 0;
  const bHasPre = b.prerelease.length > 0;
  if (!aHasPre && !bHasPre) return 0;
  if (!aHasPre && bHasPre) return 1;
  if (aHasPre && !bHasPre) return -1;

  const preLen = Math.min(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < preLen; i += 1) {
    const ai = a.prerelease[i]!;
    const bi = b.prerelease[i]!;
    if (ai === bi) continue;
    const aNum = typeof ai === 'number';
    const bNum = typeof bi === 'number';
    if (aNum && bNum) return ai > bi ? 1 : -1;
    if (aNum && !bNum) return -1;
    if (!aNum && bNum) return 1;
    return String(ai) > String(bi) ? 1 : -1;
  }
  if (a.prerelease.length !== b.prerelease.length) {
    return a.prerelease.length > b.prerelease.length ? 1 : -1;
  }
  return 0;
}

function valuesSemanticallyEqual(
  aRaw: string,
  bRaw: string,
  options?: { requireDottedSemver?: boolean },
): boolean {
  const aClean = cleanExtractedValue(aRaw);
  const bClean = cleanExtractedValue(bRaw);
  if (aClean === bClean) return true;
  const aVer = parseSemVer(aClean);
  const bVer = parseSemVer(bClean);
  if (aVer && bVer) {
    if (options?.requireDottedSemver && (aVer.core.length < 2 || bVer.core.length < 2)) {
      return false;
    }
    return compareSemVer(aVer, bVer) === 0;
  }
  return false;
}

const CLAUSE_NEGATION_REGEX =
  /(?:!==?|(?:^|[\s(])(?:not|except|unless|without|isn't|isnt|aren't|arent)(?=[\s(])|(?:아닌|아니면|아니어야|아닐|제외|않을|않으면|않는|않고))/iu;

function extractNegatedValuesForKey(clauseLower: string, keyLower: string): string[] {
  const escapedKey = escapeRegExp(keyLower);
  const values = new Set<string>();
  const patterns: RegExp[] = [
    new RegExp(`${escapedKey}\\s*!==?\\s*([^\\s,;)!&|]+)`, 'giu'),
    new RegExp(
      `${escapedKey}(?:\\s+(?:is|are|was|were))?\\s+(?:not|isn't|isnt|aren't|arent)\\s+(?:(?:===?|==|=|:)\\s*)?([^\\s,;)&|]+)`,
      'giu',
    ),
    new RegExp(
      `(?:^|[\\s(])(?:not|unless|except|without)\\s+(?:when\\s+)?${escapedKey}(?:\\s*(?:===?|==|=|:|is|are)\\s*|\\s+)([^\\s,;)&|]+)`,
      'giu',
    ),
    new RegExp(
      `${escapedKey}(?:[이가은는의])?\\s*(?:(?:===?|==|=|:)\\s*)?([^\\s,;)&|]+?)\\s*(?:아닌|아니면|아니어야|아닐|제외|않을|않으면|않는|않고)`,
      'giu',
    ),
  ];

  for (const pattern of patterns) {
    for (const match of clauseLower.matchAll(pattern)) {
      const candidate = match[1] ? cleanExtractedValue(match[1]) : '';
      if (candidate.length > 0 && candidate !== 'when' && candidate !== 'is') {
        values.add(candidate);
      }
    }
  }
  return [...values];
}

function evaluateRelationalComparisonsForKey(
  clauseLower: string,
  keyLower: string,
  valLower: string,
): 'matched' | 'unmatched' | null {
  const escapedKey = escapeRegExp(keyLower);
  const relRegex = new RegExp(
    `(?:^|[\\s(,;!&|])(?:${escapedKey})(?:[이가은는])?\\s*(>=|<=|>|<)\\s*['"\`]?([^\\s,;)'"\`&|]+)['"\`]?`,
    'giu',
  );
  const matches = [...clauseLower.matchAll(relRegex)];
  if (matches.length === 0) return null;

  const actualVer = parseSemVer(valLower);
  if (!actualVer) return 'unmatched';

  for (const m of matches) {
    const op = m[1];
    const rhsRaw = m[2] ? cleanExtractedValue(m[2]) : '';
    const rhsVer = parseSemVer(rhsRaw);
    if (!rhsVer) return 'unmatched';
    const cmp = compareSemVer(actualVer, rhsVer);
    const ok =
      op === '>'
        ? cmp > 0
        : op === '>='
          ? cmp >= 0
          : op === '<'
            ? cmp < 0
            : op === '<='
              ? cmp <= 0
              : false;
    if (!ok) return 'unmatched';
  }
  return 'matched';
}

function evaluateClauseForKey(
  clauseLower: string,
  keyLower: string,
  valLower: string,
): 'matched' | 'negated' | 'unmatched' {
  if (!containsKeyToken(clauseLower, keyLower)) {
    return 'unmatched';
  }

  const escapedKey = escapeRegExp(keyLower);

  const relResult = evaluateRelationalComparisonsForKey(clauseLower, keyLower, valLower);
  if (relResult !== null) {
    if (CLAUSE_NEGATION_REGEX.test(clauseLower)) {
      return relResult === 'matched' ? 'negated' : 'matched';
    }
    return relResult;
  }

  if (CLAUSE_NEGATION_REGEX.test(clauseLower)) {
    const negatedValues = extractNegatedValuesForKey(clauseLower, keyLower);
    if (negatedValues.length > 0) {
      return negatedValues.some((nv) => valuesSemanticallyEqual(nv, valLower)) ? 'negated' : 'matched';
    }
    if (valLower.length >= 1 && containsValueToken(clauseLower, valLower)) {
      return 'negated';
    }
    return 'unmatched';
  }

  // Evaluate explicit equality operators (=, ==, ===, :, is) using SemVer-aware comparison
  const explicitOpForKeyRegex = new RegExp(
    `${escapedKey}(?:[이가은는])?\\s*(?:===?|==|=|:|\\bis\\b)\\s*['"\`]?([^\\s,;)'"\`&|]+)`,
    'giu',
  );
  const explicitMatches = [...clauseLower.matchAll(explicitOpForKeyRegex)];
  if (explicitMatches.length > 0) {
    const allMatch = explicitMatches.every((m) => {
      const rhs = m[1] ? cleanExtractedValue(m[1]) : '';
      return rhs.length > 0 && valuesSemanticallyEqual(rhs, valLower, { requireDottedSemver: true });
    });
    return allMatch ? 'matched' : 'unmatched';
  }

  if (valLower.length >= 2 && containsValueToken(clauseLower, valLower)) {
    return 'matched';
  }

  return 'unmatched';
}

function clauseHasExplicitConstraint(clauseLower: string, keyLower: string): boolean {
  if (CLAUSE_NEGATION_REGEX.test(clauseLower)) {
    return true;
  }
  const escapedKey = escapeRegExp(keyLower);
  const operatorRegex = new RegExp(
    `${escapedKey}(?:[이가은는])?\\s*(?:===?|==|=|:|\\bis\\b|>=|<=|>|<)`,
    'iu',
  );
  if (operatorRegex.test(clauseLower)) {
    return true;
  }
  const keyVersionRegex = new RegExp(
    `${escapedKey}(?:[이가은는])?\\s+['"\`]?[a-z0-9_.-]*\\d[a-z0-9_.-]*`,
    'iu',
  );
  return keyVersionRegex.test(clauseLower);
}

const EXPLICIT_CONDITION_KEY_REGEX =
  /(?:^|[\s(,;\n!&|])([a-z][a-z0-9_.-]*)\s*(?:===?|!==?|>=|<=|>|<|=|:(?!\/\/))/gi;
const RESERVED_CONDITION_KEYWORDS = new Set([
  'and',
  'or',
  'not',
  'when',
  'if',
  'unless',
  'except',
  'without',
  'is',
  'are',
  'http',
  'https',
]);

function extractExplicitConditionKeys(conditionLower: string): string[] {
  const keys = new Set<string>();
  for (const match of conditionLower.matchAll(EXPLICIT_CONDITION_KEY_REGEX)) {
    const candidate = match[1]?.trim().toLowerCase();
    if (!candidate || RESERVED_CONDITION_KEYWORDS.has(candidate)) continue;
    keys.add(candidate);
  }
  return [...keys];
}

type RetryExprToken =
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'or' }
  | { type: 'and' }
  | { type: 'not' }
  | { type: 'atom'; text: string };

type RetryExprNode =
  | { type: 'atom'; text: string }
  | { type: 'not'; operand: RetryExprNode }
  | { type: 'and'; left: RetryExprNode; right: RetryExprNode }
  | { type: 'or'; left: RetryExprNode; right: RetryExprNode };

type RetryExprEval = {
  hasKeys: boolean;
  matched: boolean;
  missingKeys: boolean;
  reasons: string[];
};

function tokenizeRetryCondition(conditionLower: string): RetryExprToken[] {
  const tokens: RetryExprToken[] = [];
  const tokenRegex =
    /(?<=^|[\s(,;\n&|])(?:(?:not|unless|except|without)(?:\s+when)?|!)\s*(?=\()|\(|\)|&&|\|\||[,;\n]+|(?<=^|[\s(),;\n&|])(?:or|또는)(?=$|[\s(),;\n&|])|(?<=^|[\s(),;\n&|])(?:and|그리고)(?=$|[\s(),;\n&|])/giu;
  let lastIndex = 0;

  const pushAtom = (raw: string): void => {
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      tokens.push({ type: 'atom', text: trimmed });
    }
  };

  for (const match of conditionLower.matchAll(tokenRegex)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      pushAtom(conditionLower.slice(lastIndex, index));
    }
    const raw = match[0];
    const trimmed = raw.trim().toLowerCase();
    if (raw === '(') {
      tokens.push({ type: 'lparen' });
    } else if (raw === ')') {
      tokens.push({ type: 'rparen' });
    } else if (trimmed === '||' || trimmed === 'or' || trimmed === '또는') {
      tokens.push({ type: 'or' });
    } else if (
      trimmed === '!' ||
      trimmed === 'not' ||
      trimmed === 'unless' ||
      trimmed === 'except' ||
      trimmed === 'without' ||
      /^(?:not|unless|except|without)\s+when$/.test(trimmed)
    ) {
      tokens.push({ type: 'not' });
    } else {
      tokens.push({ type: 'and' });
    }
    lastIndex = index + raw.length;
  }

  if (lastIndex < conditionLower.length) {
    pushAtom(conditionLower.slice(lastIndex));
  }

  return tokens;
}

function parseRetryConditionAst(conditionLower: string): RetryExprNode | null {
  const tokens = tokenizeRetryCondition(conditionLower);
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = (): RetryExprToken | undefined => tokens[pos];
  const consume = (): RetryExprToken | undefined => {
    const tok = tokens[pos];
    pos += 1;
    return tok;
  };

  const parseOr = (): RetryExprNode | null => {
    let left = parseAnd();
    while (peek()?.type === 'or') {
      consume();
      const right = parseAnd();
      if (!left) {
        left = right;
      } else if (right) {
        left = { type: 'or', left, right };
      }
    }
    return left;
  };

  const parseAnd = (): RetryExprNode | null => {
    let left = parseUnary();
    while (true) {
      const next = peek();
      if (!next || next.type === 'or' || next.type === 'rparen') break;
      if (next.type === 'and') {
        consume();
      }
      const right = parseUnary();
      if (!left) {
        left = right;
      } else if (right) {
        left = { type: 'and', left, right };
      }
    }
    return left;
  };

  const parseUnary = (): RetryExprNode | null => {
    if (peek()?.type === 'not') {
      consume();
      const operand = parseUnary();
      return operand ? { type: 'not', operand } : null;
    }
    return parsePrimary();
  };

  const parsePrimary = (): RetryExprNode | null => {
    while (peek()?.type === 'rparen') {
      consume();
    }
    const next = peek();
    if (!next) return null;
    if (next.type === 'not') {
      return parseUnary();
    }
    if (next.type === 'lparen') {
      consume();
      const inner = parseOr();
      if (peek()?.type === 'rparen') {
        consume();
      }
      return inner;
    }
    if (next.type === 'atom') {
      consume();
      return { type: 'atom', text: next.text };
    }
    return null;
  };

  let root = parseOr();
  while (pos < tokens.length) {
    const next = peek();
    if (!next) break;
    if (next.type === 'rparen' || next.type === 'and' || next.type === 'or') {
      consume();
      continue;
    }
    const extra = parseOr();
    if (extra) {
      root = root ? { type: 'and', left: root, right: extra } : extra;
    } else {
      break;
    }
  }
  return root;
}

function dedupeStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

export class FailureStore {
  private readonly records = new Map<string, FailureRecordEntry>();
  private sequence = 1;

  private nextId(): string {
    let candidate = `fail_${String(this.sequence).padStart(4, '0')}`;
    while (this.records.has(candidate)) {
      this.sequence += 1;
      candidate = `fail_${String(this.sequence).padStart(4, '0')}`;
    }
    this.sequence += 1;
    return candidate;
  }

  recordFailure(
    input: Omit<FailureRecordEntry, 'id' | 'recordedAt' | 'status' | 'urn'> & {
      id?: string;
      recordedAt?: string;
      status?: FailureRecordEntry['status'];
      urn?: GraphUrn;
    },
    graphStore?: TripleGraphStore,
  ): FailureRecordEntry {
    const id = input.id ?? this.nextId();
    if (input.id) {
      const suffix = extractNumericSuffix(input.id);
      if (suffix !== null && suffix + 1 > this.sequence) {
        this.sequence = suffix + 1;
      }
    }
    const recordedAt = input.recordedAt ?? new Date().toISOString();
    const urn =
      input.urn ??
      formatGraphUrn({
        scope: input.scope,
        kind: 'FailureRecord',
        slug: id,
        version: '1',
      });

    const entry: FailureRecordEntry = {
      id,
      urn,
      scope: input.scope,
      targetUrns: [...new Set(input.targetUrns)].sort((a, b) => a.localeCompare(b)),
      category: input.category,
      problem: input.problem,
      hypothesis: input.hypothesis,
      attempt: input.attempt,
      diff: input.diff,
      failedCheck: input.failedCheck,
      cause: input.cause,
      retryCondition: input.retryCondition,
      environmentContext: input.environmentContext
        ? { ...input.environmentContext }
        : undefined,
      tags: input.tags ? [...new Set(input.tags)].sort() : undefined,
      recordedAt,
      reevaluatedAt: input.reevaluatedAt,
      status: input.status ?? 'active',
    };

    this.records.set(id, entry);

    if (graphStore) {
      graphStore.upsertNode({
        id: urn,
        scope: entry.scope,
        kind: 'FailureRecord',
        slug: entry.id,
        version: '1',
        title: entry.problem.slice(0, 120),
        summary: `${entry.cause} | Retry condition: ${entry.retryCondition}`,
        status: entry.status === 'resolved' ? 'verified' : 'failed',
        tags: ['failure-record', entry.category, ...(entry.tags ?? [])],
        metadata: {
          failureId: entry.id,
          category: entry.category,
          hypothesis: entry.hypothesis,
          attempt: entry.attempt,
          failedCheck: entry.failedCheck,
          cause: entry.cause,
          retryCondition: entry.retryCondition,
          environmentContext: entry.environmentContext,
          failureStatus: entry.status,
        },
        createdAt: entry.recordedAt,
        updatedAt: entry.reevaluatedAt ?? entry.recordedAt,
      });

      for (const targetUrn of entry.targetUrns) {
        graphStore.addEdge({
          source: urn,
          relation: 'records_failure',
          target: targetUrn,
          createdAt: entry.recordedAt,
          metadata: { category: entry.category, failedCheck: entry.failedCheck },
        });
      }
    }

    return entry;
  }

  getRecord(id: string): FailureRecordEntry | undefined {
    return this.records.get(id);
  }

  listRecords(filter?: {
    scope?: GraphScope;
    category?: FailureCategory;
    status?: FailureRecordEntry['status'];
  }): FailureRecordEntry[] {
    return [...this.records.values()]
      .filter((r) => {
        if (filter?.scope && r.scope !== filter.scope) return false;
        if (filter?.category && r.category !== filter.category) return false;
        if (filter?.status && r.status !== filter.status) return false;
        return true;
      })
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  findSimilarFailures(query: FailureLookupQuery): FailureMatch[] {
    const queryTokens = query.text ? tokenize(query.text) : new Set<string>();
    const queryUrns = new Set<GraphUrn>(query.targetUrns ?? []);
    const queryTags = new Set<string>((query.tags ?? []).map((t) => t.toLowerCase()));
    const minScore = query.minScore ?? 0.1;

    const matches: FailureMatch[] = [];

    for (const record of this.records.values()) {
      if (query.scope && record.scope !== query.scope) continue;
      if (!query.includePersonalPreferences && record.category === 'personal-preference') {
        continue;
      }
      if (!query.includeResolved && record.status === 'resolved') continue;

      const matchedUrns = record.targetUrns.filter((u) => queryUrns.has(u));
      const recordTokens = tokenize(
        `${record.problem} ${record.hypothesis} ${record.attempt} ${record.cause} ${record.failedCheck} ${(record.tags ?? []).join(' ')}`,
      );

      const matchedTerms: string[] = [];
      for (const token of queryTokens) {
        if (recordTokens.has(token)) matchedTerms.push(token);
      }

      const tagOverlap = (record.tags ?? []).filter((t) =>
        queryTags.has(t.toLowerCase()),
      ).length;

      let score = 0;
      if (queryTokens.size > 0 && matchedTerms.length > 0) {
        const unionSize = new Set([...queryTokens, ...recordTokens]).size;
        const jaccard = unionSize > 0 ? matchedTerms.length / unionSize : 0;
        const recall = matchedTerms.length / queryTokens.size;
        score += 0.5 * jaccard + 0.5 * recall;
      }
      if (matchedUrns.length > 0) {
        score += 0.6 * (matchedUrns.length / Math.max(1, queryUrns.size));
      }
      if (tagOverlap > 0) {
        score += 0.3 * (tagOverlap / Math.max(1, queryTags.size));
      }

      if (score >= minScore) {
        matches.push({
          record,
          score: Number(score.toFixed(4)),
          matchedTerms: matchedTerms.sort(),
          matchedUrns,
        });
      }
    }

    return matches.sort(
      (a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id),
    );
  }

  evaluateRetryConditions(
    currentEnvironment: Record<string, string>,
    options?: { evaluatedAt?: string; graphStore?: TripleGraphStore },
  ): RetryConditionEvaluationResult {
    const evaluatedAt = options?.evaluatedAt ?? new Date().toISOString();
    const newlyEligible: RetryConditionEvaluationResult['newlyEligible'] = [];
    const stillBlocked: FailureRecordEntry[] = [];

    for (const record of this.records.values()) {
      if (record.status === 'resolved' || record.status === 'reevaluate-eligible') continue;

      const reasons: string[] = [];
      const prevEnv = record.environmentContext ?? {};
      const conditionLower = record.retryCondition.toLowerCase();

      const allKnownKeys = new Set<string>([
        ...Object.keys(currentEnvironment),
        ...Object.keys(prevEnv),
      ]);
      const referencedKeys = new Set<string>();
      const referencedLowerKeys = new Set<string>();
      for (const key of allKnownKeys) {
        if (containsKeyToken(conditionLower, key.toLowerCase())) {
          referencedKeys.add(key);
          referencedLowerKeys.add(key.toLowerCase());
        }
      }
      for (const explicitKey of extractExplicitConditionKeys(conditionLower)) {
        if (!referencedLowerKeys.has(explicitKey)) {
          referencedKeys.add(explicitKey);
          referencedLowerKeys.add(explicitKey);
        }
      }

      const currentEnvLookup = new Map<string, string>();
      for (const [k, v] of Object.entries(currentEnvironment)) {
        currentEnvLookup.set(k.toLowerCase(), v);
      }
      const prevEnvLookup = new Map<string, string>();
      for (const [k, v] of Object.entries(prevEnv)) {
        prevEnvLookup.set(k.toLowerCase(), v);
      }

      if (referencedKeys.size > 0) {
        const ast = parseRetryConditionAst(conditionLower);

        const evaluateAtom = (clause: string): RetryExprEval => {
          let clauseBlocked = false;
          let missingKeys = false;
          let referencedClauseKeyCount = 0;
          let satisfiedClauseKeyCount = 0;
          const clauseReasons: string[] = [];

          for (const key of referencedKeys) {
            const keyLower = key.toLowerCase();
            if (!containsKeyToken(clause, keyLower)) continue;

            referencedClauseKeyCount += 1;
            const hasCurrent =
              Object.prototype.hasOwnProperty.call(currentEnvironment, key) ||
              currentEnvLookup.has(keyLower);
            if (!hasCurrent) {
              clauseBlocked = true;
              missingKeys = true;
              break;
            }

            const currentVal = Object.prototype.hasOwnProperty.call(currentEnvironment, key)
              ? currentEnvironment[key]!
              : currentEnvLookup.get(keyLower)!;
            const valLower = currentVal.toLowerCase();
            const prevVal = Object.prototype.hasOwnProperty.call(prevEnv, key)
              ? prevEnv[key]
              : prevEnvLookup.get(keyLower);
            const verdict = evaluateClauseForKey(clause, keyLower, valLower);

            if (verdict === 'negated') {
              clauseBlocked = true;
              break;
            }

            if (verdict === 'matched') {
              satisfiedClauseKeyCount += 1;
              if (prevVal !== undefined && prevVal !== currentVal) {
                clauseReasons.push(
                  `Environment "${key}" changed from "${prevVal}" to "${currentVal}"`,
                );
              }
              clauseReasons.push(`Retry condition matched "${key}=${currentVal}"`);
            } else if (
              !clauseHasExplicitConstraint(clause, keyLower) &&
              prevVal !== undefined &&
              prevVal !== currentVal
            ) {
              satisfiedClauseKeyCount += 1;
              clauseReasons.push(
                `Environment "${key}" changed from "${prevVal}" to "${currentVal}"`,
              );
            } else {
              clauseBlocked = true;
              break;
            }
          }

          if (referencedClauseKeyCount === 0) {
            return { hasKeys: false, matched: false, missingKeys: false, reasons: [] };
          }
          const matched = !clauseBlocked && satisfiedClauseKeyCount === referencedClauseKeyCount;
          return {
            hasKeys: true,
            matched,
            missingKeys,
            reasons: matched ? dedupeStrings(clauseReasons) : [],
          };
        };

        const evaluateNode = (node: RetryExprNode): RetryExprEval => {
          if (node.type === 'atom') {
            return evaluateAtom(node.text);
          }
          if (node.type === 'not') {
            const inner = evaluateNode(node.operand);
            if (!inner.hasKeys) {
              return { hasKeys: false, matched: false, missingKeys: false, reasons: [] };
            }
            if (inner.missingKeys) {
              return { hasKeys: true, matched: false, missingKeys: true, reasons: [] };
            }
            if (inner.matched) {
              return { hasKeys: true, matched: false, missingKeys: false, reasons: [] };
            }
            return {
              hasKeys: true,
              matched: true,
              missingKeys: false,
              reasons: ['Negated retry condition satisfied'],
            };
          }
          const left = evaluateNode(node.left);
          const right = evaluateNode(node.right);
          if (node.type === 'and') {
            if (!left.hasKeys && !right.hasKeys) {
              return { hasKeys: false, matched: false, missingKeys: false, reasons: [] };
            }
            if (!left.hasKeys) return right;
            if (!right.hasKeys) return left;
            if (left.matched && right.matched) {
              return {
                hasKeys: true,
                matched: true,
                missingKeys: false,
                reasons: dedupeStrings([...left.reasons, ...right.reasons]),
              };
            }
            return {
              hasKeys: true,
              matched: false,
              missingKeys: left.missingKeys || right.missingKeys,
              reasons: [],
            };
          }
          // OR
          const hasKeys = left.hasKeys || right.hasKeys;
          const leftOk = left.hasKeys && left.matched;
          const rightOk = right.hasKeys && right.matched;
          if (leftOk || rightOk) {
            return {
              hasKeys: true,
              matched: true,
              missingKeys: false,
              reasons: dedupeStrings([
                ...(leftOk ? left.reasons : []),
                ...(rightOk ? right.reasons : []),
              ]),
            };
          }
          return {
            hasKeys,
            matched: false,
            missingKeys: (left.hasKeys && left.missingKeys) || (right.hasKeys && right.missingKeys),
            reasons: [],
          };
        };

        if (ast) {
          const result = evaluateNode(ast);
          if (result.hasKeys && result.matched && result.reasons.length > 0) {
            reasons.push(...result.reasons);
          }
        }
      } else {
        // No environment keys are referenced in retryCondition; only react to changes
        // on keys that were explicitly recorded in environmentContext.
        for (const [key, currentVal] of Object.entries(currentEnvironment)) {
          if (!Object.prototype.hasOwnProperty.call(prevEnv, key)) continue;
          const prevVal = prevEnv[key];
          if (prevVal !== undefined && prevVal !== currentVal) {
            reasons.push(`Environment "${key}" changed from "${prevVal}" to "${currentVal}"`);
          }
        }
      }

      if (reasons.length > 0) {
        const updated: FailureRecordEntry = {
          ...record,
          status: 'reevaluate-eligible',
          reevaluatedAt: evaluatedAt,
        };
        this.records.set(record.id, updated);
        if (options?.graphStore && updated.urn) {
          const existing = options.graphStore.getNode(updated.urn);
          if (existing) {
            options.graphStore.upsertNode({
              ...existing,
              status: 'stale',
              updatedAt: evaluatedAt,
              metadata: {
                ...existing.metadata,
                failureStatus: 'reevaluate-eligible',
                reevaluationReasons: reasons,
              },
            });
          }
        }
        newlyEligible.push({ record: updated, reasons });
      } else {
        stillBlocked.push(record);
      }
    }

    return {
      evaluatedAt,
      environment: { ...currentEnvironment },
      newlyEligible,
      stillBlocked,
    };
  }

  markResolved(
    id: string,
    options?: { resolvedAt?: string; graphStore?: TripleGraphStore },
  ): FailureRecordEntry {
    const existing = this.records.get(id);
    if (!existing) {
      throw new Error(`Failure record not found: ${id}`);
    }
    const resolvedAt = options?.resolvedAt ?? new Date().toISOString();
    const updated: FailureRecordEntry = {
      ...existing,
      status: 'resolved',
      reevaluatedAt: resolvedAt,
    };
    this.records.set(id, updated);
    if (options?.graphStore && updated.urn) {
      const node = options.graphStore.getNode(updated.urn);
      if (node) {
        options.graphStore.upsertNode({
          ...node,
          status: 'verified',
          updatedAt: resolvedAt,
          metadata: {
            ...node.metadata,
            failureStatus: 'resolved',
          },
        });
      }
    }
    return updated;
  }

  toJSON(): FailureRecordEntry[] {
    return this.listRecords();
  }

  static fromJSON(raw: unknown): FailureStore {
    if (!Array.isArray(raw)) {
      throw new Error('FailureStore JSON must be an array of FailureRecordEntry.');
    }
    const store = new FailureStore();
    let maxSuffix = 0;
    for (const item of raw) {
      if (typeof item !== 'object' || item === null) {
        throw new Error('Invalid FailureRecordEntry item.');
      }
      const entry = item as FailureRecordEntry;
      if (typeof entry.id === 'string') {
        const suffix = extractNumericSuffix(entry.id);
        if (suffix !== null && suffix > maxSuffix) {
          maxSuffix = suffix;
        }
      }
      store.recordFailure(entry);
    }
    store.sequence = Math.max(store.sequence, maxSuffix + 1);
    return store;
  }
}

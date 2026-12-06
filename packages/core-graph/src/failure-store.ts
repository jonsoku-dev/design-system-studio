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

const CLAUSE_NEGATION_REGEX =
  /(?:!==?|\b(?:not|except|unless|without|isn't|isnt|aren't|arent)\b|(?:아닌|아니면|아니어야|아닐|제외|않을|않으면|않는|않고))/iu;

function extractNegatedValuesForKey(clauseLower: string, keyLower: string): string[] {
  const escapedKey = escapeRegExp(keyLower);
  const values = new Set<string>();
  const patterns: RegExp[] = [
    new RegExp(`${escapedKey}\\s*!==?\\s*([^\\s,;)!]+)`, 'giu'),
    new RegExp(
      `${escapedKey}(?:\\s+(?:is|are|was|were))?\\s+(?:not|isn't|isnt|aren't|arent)\\s+(?:(?:===?|==|=|:)\\s*)?([^\\s,;)]+)`,
      'giu',
    ),
    new RegExp(
      `\\b(?:unless|except|without)\\s+(?:when\\s+)?${escapedKey}(?:\\s*(?:===?|==|=|:|is|are)\\s*|\\s+)([^\\s,;)]+)`,
      'giu',
    ),
    new RegExp(
      `${escapedKey}(?:[이가은는의])?\\s*(?:(?:===?|==|=|:)\\s*)?([^\\s,;)]+?)\\s*(?:아닌|아니면|아니어야|아닐|제외|않을|않으면|않는|않고)`,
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

function evaluateClauseForKey(
  clauseLower: string,
  keyLower: string,
  valLower: string,
): 'matched' | 'negated' | 'unmatched' {
  if (!containsKeyToken(clauseLower, keyLower)) {
    return 'unmatched';
  }

  const escapedKey = escapeRegExp(keyLower);
  const escapedVal = escapeRegExp(valLower);

  if (CLAUSE_NEGATION_REGEX.test(clauseLower)) {
    const negatedValues = extractNegatedValuesForKey(clauseLower, keyLower);
    if (negatedValues.length > 0) {
      return negatedValues.includes(valLower) ? 'negated' : 'matched';
    }
    if (valLower.length >= 1 && containsValueToken(clauseLower, valLower)) {
      return 'negated';
    }
    return 'unmatched';
  }

  const directMatchRegex = new RegExp(
    `${escapedKey}(?:[이가은는])?\\s*(?:===?|==|=|:|\\bis\\b)\\s*['"\`]?${escapedVal}['"\`]?(?:$|[^a-z0-9_.-])`,
    'iu',
  );
  if (directMatchRegex.test(clauseLower)) {
    return 'matched';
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
      for (const key of allKnownKeys) {
        if (containsKeyToken(conditionLower, key.toLowerCase())) {
          referencedKeys.add(key);
        }
      }

      if (referencedKeys.size > 0) {
        const orBranches = conditionLower
          .split(/\s+or\s+|\s+또는\s+/i)
          .map((b) => b.trim())
          .filter((b) => b.length > 0);

        for (const branch of orBranches) {
          const andClauses = branch
            .split(/\s+and\s+|\s+그리고\s+|[,;.\n]+/i)
            .map((c) => c.trim())
            .filter((c) => c.length > 0);

          let branchBlocked = false;
          let referencedClauseKeyCount = 0;
          let satisfiedClauseKeyCount = 0;
          const branchReasons: string[] = [];

          for (const clause of andClauses) {
            for (const key of referencedKeys) {
              const keyLower = key.toLowerCase();
              if (!containsKeyToken(clause, keyLower)) continue;

              referencedClauseKeyCount += 1;
              if (!Object.prototype.hasOwnProperty.call(currentEnvironment, key)) {
                branchBlocked = true;
                break;
              }

              const currentVal = currentEnvironment[key]!;
              const valLower = currentVal.toLowerCase();
              const prevVal = prevEnv[key];
              const verdict = evaluateClauseForKey(clause, keyLower, valLower);

              if (verdict === 'negated') {
                branchBlocked = true;
                break;
              }

              if (verdict === 'matched') {
                satisfiedClauseKeyCount += 1;
                if (prevVal !== undefined && prevVal !== currentVal) {
                  branchReasons.push(
                    `Environment "${key}" changed from "${prevVal}" to "${currentVal}"`,
                  );
                }
                branchReasons.push(`Retry condition matched "${key}=${currentVal}"`);
              } else if (
                !clauseHasExplicitConstraint(clause, keyLower) &&
                prevVal !== undefined &&
                prevVal !== currentVal
              ) {
                satisfiedClauseKeyCount += 1;
                branchReasons.push(
                  `Environment "${key}" changed from "${prevVal}" to "${currentVal}"`,
                );
              } else {
                branchBlocked = true;
                break;
              }
            }

            if (branchBlocked) break;
          }

          const allReferencedKeysMatchedInBranch =
            referencedClauseKeyCount > 0 &&
            satisfiedClauseKeyCount === referencedClauseKeyCount;

          if (!branchBlocked && allReferencedKeysMatchedInBranch && branchReasons.length > 0) {
            for (const reason of branchReasons) {
              if (!reasons.includes(reason)) {
                reasons.push(reason);
              }
            }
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

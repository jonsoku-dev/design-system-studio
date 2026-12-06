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

export class FailureStore {
  private readonly records = new Map<string, FailureRecordEntry>();
  private sequence = 0;

  private nextId(): string {
    this.sequence += 1;
    return `fail_${String(this.sequence).padStart(4, '0')}`;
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
      if (record.status === 'resolved') continue;

      const reasons: string[] = [];
      const prevEnv = record.environmentContext ?? {};
      const conditionLower = record.retryCondition.toLowerCase();

      for (const [key, currentVal] of Object.entries(currentEnvironment)) {
        const prevVal = prevEnv[key];
        const keyLower = key.toLowerCase();
        const valLower = currentVal.toLowerCase();

        // 1. Key was recorded in failure environment and has now changed
        if (prevVal !== undefined && prevVal !== currentVal) {
          reasons.push(`Environment "${key}" changed from "${prevVal}" to "${currentVal}"`);
        }

        // 2. Retry condition explicitly references key=value or value
        if (
          conditionLower.includes(`${keyLower}=${valLower}`) ||
          conditionLower.includes(`${keyLower}: ${valLower}`) ||
          (conditionLower.includes(keyLower) &&
            valLower.length >= 2 &&
            conditionLower.includes(valLower))
        ) {
          reasons.push(`Retry condition matched "${key}=${currentVal}"`);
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
    for (const item of raw) {
      if (typeof item !== 'object' || item === null) {
        throw new Error('Invalid FailureRecordEntry item.');
      }
      const entry = item as FailureRecordEntry;
      store.recordFailure(entry);
    }
    return store;
  }
}

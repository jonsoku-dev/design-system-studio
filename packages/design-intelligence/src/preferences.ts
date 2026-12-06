import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type PreferenceScope = 'personal' | 'organization' | 'project';
export type PreferencePolarity = 'prefer' | 'avoid' | 'rule';

export interface PreferenceEntry {
  id: string;
  scope: PreferenceScope;
  ownerId: string;
  key: string;
  value: string | number | boolean | Record<string, unknown>;
  polarity: PreferencePolarity;
  category: 'visual' | 'layout' | 'typography' | 'motion' | 'writing' | 'brand' | 'general';
  confidential: boolean;
  rationale?: string;
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PreferenceUpsertInput {
  id?: string;
  scope: PreferenceScope;
  ownerId: string;
  key: string;
  value: string | number | boolean | Record<string, unknown>;
  polarity?: PreferencePolarity;
  category?: PreferenceEntry['category'];
  confidential?: boolean;
  rationale?: string;
  tags?: string[];
}

export interface PreferenceScopeContext {
  userId?: string;
  organizationId?: string;
  projectId?: string;
}

export interface PreferenceFilter {
  scope?: PreferenceScope;
  ownerId?: string;
  category?: PreferenceEntry['category'];
  polarity?: PreferencePolarity;
  key?: string;
  context?: PreferenceScopeContext;
}

export class PreferenceIsolationError extends Error {
  readonly scope: PreferenceScope;
  readonly entryOwnerId: string;
  readonly requestingOwnerId?: string;

  constructor(
    message: string,
    details: { scope: PreferenceScope; entryOwnerId: string; requestingOwnerId?: string },
  ) {
    super(message);
    this.name = 'PreferenceIsolationError';
    this.scope = details.scope;
    this.entryOwnerId = details.entryOwnerId;
    this.requestingOwnerId = details.requestingOwnerId;
  }
}

export function assertIsolatedScope(
  context: PreferenceScopeContext,
  entries: PreferenceEntry | readonly PreferenceEntry[],
): void {
  const list = Array.isArray(entries) ? entries : [entries];

  for (const entry of list) {
    if (entry.scope === 'organization') {
      if (!context.organizationId || context.organizationId !== entry.ownerId) {
        throw new PreferenceIsolationError(
          `Cross-organization access blocked for preference "${entry.id}" owned by organization "${entry.ownerId}".`,
          {
            scope: entry.scope,
            entryOwnerId: entry.ownerId,
            requestingOwnerId: context.organizationId,
          },
        );
      }
    } else if (entry.scope === 'project') {
      if (!context.projectId || context.projectId !== entry.ownerId) {
        throw new PreferenceIsolationError(
          `Cross-project access blocked for preference "${entry.id}" owned by project "${entry.ownerId}".`,
          {
            scope: entry.scope,
            entryOwnerId: entry.ownerId,
            requestingOwnerId: context.projectId,
          },
        );
      }
    } else if (entry.scope === 'personal' && entry.confidential) {
      if (context.userId && context.userId !== entry.ownerId) {
        throw new PreferenceIsolationError(
          `Cross-user access blocked for confidential personal preference "${entry.id}".`,
          {
            scope: entry.scope,
            entryOwnerId: entry.ownerId,
            requestingOwnerId: context.userId,
          },
        );
      }
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validatePreferenceEntry(raw: unknown): PreferenceEntry {
  if (!isRecord(raw)) {
    throw new Error('Invalid PreferenceEntry: expected object.');
  }
  const scope = raw['scope'];
  if (scope !== 'personal' && scope !== 'organization' && scope !== 'project') {
    throw new Error(`Invalid PreferenceEntry scope: "${String(scope)}"`);
  }
  if (typeof raw['id'] !== 'string' || !raw['id'].trim()) {
    throw new Error('Invalid PreferenceEntry: missing id.');
  }
  if (typeof raw['ownerId'] !== 'string' || !raw['ownerId'].trim()) {
    throw new Error('Invalid PreferenceEntry: missing ownerId.');
  }
  if (typeof raw['key'] !== 'string' || !raw['key'].trim()) {
    throw new Error('Invalid PreferenceEntry: missing key.');
  }
  const polarity = raw['polarity'];
  const validPolarity: PreferencePolarity =
    polarity === 'prefer' || polarity === 'avoid' || polarity === 'rule'
      ? polarity
      : 'prefer';
  const category = raw['category'];
  const validCategory: PreferenceEntry['category'] =
    category === 'visual' ||
    category === 'layout' ||
    category === 'typography' ||
    category === 'motion' ||
    category === 'writing' ||
    category === 'brand' ||
    category === 'general'
      ? category
      : 'general';

  return {
    id: raw['id'],
    scope,
    ownerId: raw['ownerId'],
    key: raw['key'],
    value: raw['value'] as PreferenceEntry['value'],
    polarity: validPolarity,
    category: validCategory,
    confidential: Boolean(raw['confidential']),
    rationale: typeof raw['rationale'] === 'string' ? raw['rationale'] : undefined,
    tags: Array.isArray(raw['tags'])
      ? raw['tags'].filter((t): t is string => typeof t === 'string')
      : undefined,
    createdAt: typeof raw['createdAt'] === 'string' ? raw['createdAt'] : new Date().toISOString(),
    updatedAt: typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : new Date().toISOString(),
  };
}

export class PreferenceStore {
  private readonly entries = new Map<string, PreferenceEntry>();
  private sequence = 0;

  private nextId(scope: PreferenceScope): string {
    this.sequence += 1;
    return `pref_${scope}_${String(this.sequence).padStart(4, '0')}`;
  }

  get(id: string, context?: PreferenceScopeContext): PreferenceEntry | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    if (context) {
      assertIsolatedScope(context, entry);
    }
    return { ...entry, tags: entry.tags ? [...entry.tags] : undefined };
  }

  list(filter?: PreferenceFilter): PreferenceEntry[] {
    const results: PreferenceEntry[] = [];
    for (const entry of this.entries.values()) {
      if (filter?.scope && entry.scope !== filter.scope) continue;
      if (filter?.ownerId && entry.ownerId !== filter.ownerId) continue;
      if (filter?.category && entry.category !== filter.category) continue;
      if (filter?.polarity && entry.polarity !== filter.polarity) continue;
      if (filter?.key && entry.key !== filter.key) continue;

      if (filter?.context) {
        try {
          assertIsolatedScope(filter.context, entry);
        } catch {
          continue;
        }
      }

      results.push({ ...entry, tags: entry.tags ? [...entry.tags] : undefined });
    }
    return results.sort((a, b) => a.id.localeCompare(b.id));
  }

  upsert(input: PreferenceUpsertInput): PreferenceEntry {
    if (!input.ownerId.trim()) {
      throw new Error('Preference ownerId must be non-empty.');
    }
    if (!input.key.trim()) {
      throw new Error('Preference key must be non-empty.');
    }

    const now = new Date().toISOString();
    const existingById = input.id ? this.entries.get(input.id) : undefined;
    const existingByComposite =
      existingById ??
      [...this.entries.values()].find(
        (e) =>
          e.scope === input.scope &&
          e.ownerId === input.ownerId &&
          e.key === input.key,
      );

    const id = existingByComposite?.id ?? input.id ?? this.nextId(input.scope);
    const entry: PreferenceEntry = {
      id,
      scope: input.scope,
      ownerId: input.ownerId.trim(),
      key: input.key.trim(),
      value: input.value,
      polarity: input.polarity ?? existingByComposite?.polarity ?? 'prefer',
      category: input.category ?? existingByComposite?.category ?? 'general',
      confidential:
        input.confidential ??
        existingByComposite?.confidential ??
        (input.scope === 'organization'),
      rationale: input.rationale ?? existingByComposite?.rationale,
      tags: input.tags ? [...new Set(input.tags)].sort() : existingByComposite?.tags,
      createdAt: existingByComposite?.createdAt ?? now,
      updatedAt: now,
    };

    this.entries.set(id, entry);
    return { ...entry, tags: entry.tags ? [...entry.tags] : undefined };
  }

  delete(id: string, context?: PreferenceScopeContext): boolean {
    const existing = this.entries.get(id);
    if (!existing) return false;
    if (context) {
      assertIsolatedScope(context, existing);
    }
    return this.entries.delete(id);
  }

  resolveEffectivePreferences(context: PreferenceScopeContext): PreferenceEntry[] {
    // Precedence: personal < organization < project (only entries accessible in context)
    const byKey = new Map<string, PreferenceEntry>();
    const scopesInOrder: Array<{ scope: PreferenceScope; ownerId?: string }> = [
      { scope: 'personal', ownerId: context.userId },
      { scope: 'organization', ownerId: context.organizationId },
      { scope: 'project', ownerId: context.projectId },
    ];

    for (const { scope, ownerId } of scopesInOrder) {
      if (!ownerId) continue;
      const scoped = this.list({ scope, ownerId, context });
      for (const item of scoped) {
        byKey.set(item.key, item);
      }
    }

    return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  }

  toJSON(): { version: string; entries: PreferenceEntry[] } {
    return {
      version: '1.0.0',
      entries: this.list(),
    };
  }

  static fromJSON(raw: unknown): PreferenceStore {
    const store = new PreferenceStore();
    const list = Array.isArray(raw)
      ? raw
      : isRecord(raw) && Array.isArray(raw['entries'])
        ? raw['entries']
        : null;
    if (!list) {
      throw new Error('PreferenceStore JSON must be an array or { entries: [...] } object.');
    }
    for (const item of list) {
      const validated = validatePreferenceEntry(item);
      store.entries.set(validated.id, validated);
    }
    store.sequence = store.entries.size;
    return store;
  }

  saveToFile(filePath: string): void {
    const dir = path.dirname(filePath);
    mkdirSync(dir, { recursive: true });
    writeFileSync(filePath, `${JSON.stringify(this.toJSON(), null, 2)}\n`, 'utf8');
  }

  static loadFromFile(filePath: string): PreferenceStore {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
    return PreferenceStore.fromJSON(raw);
  }
}

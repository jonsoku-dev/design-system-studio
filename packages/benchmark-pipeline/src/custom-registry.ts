import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  BenchmarkSourceSummary,
  KnowledgeCatalog,
  KnowledgePatternEntry,
  KnowledgeVisibility,
} from '@dss/core-graph';
import type { BenchmarkCategory } from './types.js';

export type CustomBenchmarkSourceKind =
  | 'github-repo'
  | 'local-library'
  | 'service-reference';

export interface CustomBenchmarkRegistrationInput {
  id?: string;
  slug: string;
  name: string;
  sourceKind: CustomBenchmarkSourceKind;
  category?: BenchmarkCategory;
  location: string;
  visibility: KnowledgeVisibility;
  license?: string;
  redistributable?: boolean;
  notes?: string;
  focusAreas?: string[];
  tags?: string[];
  patterns?: KnowledgePatternEntry[];
}

export interface CustomBenchmarkEntry {
  id: string;
  slug: string;
  name: string;
  sourceKind: CustomBenchmarkSourceKind;
  category: BenchmarkCategory;
  location: string;
  visibility: KnowledgeVisibility;
  license: string;
  redistributable: boolean;
  notes?: string;
  focusAreas: string[];
  tags: string[];
  patterns: KnowledgePatternEntry[];
  registeredAt: string;
  updatedAt: string;
}

export interface VisibilityPartitionDocument {
  version: string;
  visibility: KnowledgeVisibility;
  updatedAt: string;
  entries: CustomBenchmarkEntry[];
}

export class PrivacyIsolationError extends Error {
  readonly code = 'PRIVACY_ISOLATION_VIOLATION';
  readonly violations: string[];

  constructor(message: string, violations: string[]) {
    super(message);
    this.name = 'PrivacyIsolationError';
    this.violations = violations;
  }
}

const VALID_VISIBILITIES: ReadonlySet<string> = new Set([
  'public',
  'personal',
  'private',
]);
const VALID_SOURCE_KINDS: ReadonlySet<string> = new Set([
  'github-repo',
  'local-library',
  'service-reference',
]);
const SAFE_SLUG_REGEX = /^[a-z0-9][a-z0-9._-]*$/i;

function partitionFileName(visibility: KnowledgeVisibility): string {
  return `${visibility}.json`;
}

function validateRegistrationInput(input: CustomBenchmarkRegistrationInput): void {
  if (!SAFE_SLUG_REGEX.test(input.slug) || input.slug.includes('..')) {
    throw new Error(`Invalid custom benchmark slug "${input.slug}".`);
  }
  if (!VALID_VISIBILITIES.has(input.visibility)) {
    throw new Error(`Invalid visibility "${String(input.visibility)}".`);
  }
  if (!VALID_SOURCE_KINDS.has(input.sourceKind)) {
    throw new Error(`Invalid sourceKind "${String(input.sourceKind)}".`);
  }
  if (!input.name.trim()) {
    throw new Error('Custom benchmark name must be non-empty.');
  }
  if (!input.location.trim()) {
    throw new Error('Custom benchmark location must be non-empty.');
  }
  if (input.sourceKind === 'github-repo' && !/^(https:\/\/|git@)/.test(input.location)) {
    throw new Error(
      `github-repo benchmark "${input.slug}" must use https:// or git@ repository URL.`,
    );
  }
  if (input.sourceKind === 'service-reference' && !/^https?:\/\//.test(input.location)) {
    throw new Error(
      `service-reference benchmark "${input.slug}" must use an http(s) URL.`,
    );
  }
  // Enforce Q45: local-library with personal/private visibility must never claim public redistributable by default
  if (input.visibility === 'public' && input.sourceKind === 'local-library') {
    throw new Error(
      `local-library benchmark "${input.slug}" cannot be registered as "public" visibility (local filesystem paths cannot be exported publicly). Use "personal" or "private".`,
    );
  }
}

export function assertPublicExportSafe(catalog: KnowledgeCatalog): void {
  const violations: string[] = [];

  for (const source of catalog.sources) {
    if (source.visibility !== 'public') {
      violations.push(
        `Source "${source.id}" has non-public visibility "${source.visibility}".`,
      );
    }
    if (source.kind === 'internal-library') {
      violations.push(
        `Internal library source "${source.id}" cannot be exported into a public KnowledgeCatalog.`,
      );
    }
  }

  for (const pattern of [...catalog.patterns, ...catalog.antiPatterns]) {
    if (pattern.visibility !== 'public') {
      violations.push(
        `Pattern "${pattern.id}" has non-public visibility "${pattern.visibility}".`,
      );
    }
  }

  if (violations.length > 0) {
    throw new PrivacyIsolationError(
      `Blocked public KnowledgeCatalog export due to ${violations.length} visibility isolation violation(s): ${violations.join('; ')}`,
      violations,
    );
  }
}

export function assertEntriesAllowedForPublicExport(
  entries: readonly CustomBenchmarkEntry[],
): void {
  const violations: string[] = [];
  for (const entry of entries) {
    if (entry.visibility !== 'public') {
      violations.push(
        `Custom benchmark "${entry.id}" (${entry.sourceKind}) has visibility "${entry.visibility}" and cannot enter a public export.`,
      );
    }
    for (const pattern of entry.patterns) {
      if (pattern.visibility !== 'public') {
        violations.push(
          `Pattern "${pattern.id}" from "${entry.id}" has visibility "${pattern.visibility}".`,
        );
      }
    }
  }
  if (violations.length > 0) {
    throw new PrivacyIsolationError(
      `Blocked non-public custom benchmark(s) from public export: ${violations.join('; ')}`,
      violations,
    );
  }
}

export class CustomBenchmarkRegistry {
  private readonly registryRoot: string;
  private readonly now: () => string;

  constructor(registryRoot: string, options?: { now?: () => string }) {
    this.registryRoot = path.resolve(registryRoot);
    this.now = options?.now ?? (() => new Date().toISOString());
  }

  getPartitionPath(visibility: KnowledgeVisibility): string {
    if (!VALID_VISIBILITIES.has(visibility)) {
      throw new Error(`Invalid visibility partition "${String(visibility)}".`);
    }
    return path.join(this.registryRoot, partitionFileName(visibility));
  }

  readPartition(visibility: KnowledgeVisibility): VisibilityPartitionDocument {
    const filePath = this.getPartitionPath(visibility);
    if (!existsSync(filePath)) {
      return {
        version: '1.0.0',
        visibility,
        updatedAt: this.now(),
        entries: [],
      };
    }
    const parsed = JSON.parse(
      readFileSync(filePath, 'utf8'),
    ) as VisibilityPartitionDocument;
    return {
      version: parsed.version ?? '1.0.0',
      visibility,
      updatedAt: parsed.updatedAt ?? this.now(),
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
    };
  }

  private writePartition(doc: VisibilityPartitionDocument): string {
    mkdirSync(this.registryRoot, { recursive: true });
    const filePath = this.getPartitionPath(doc.visibility);
    const sorted: VisibilityPartitionDocument = {
      ...doc,
      entries: [...doc.entries].sort((a, b) => a.id.localeCompare(b.id)),
    };
    writeFileSync(filePath, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
    return filePath;
  }

  register(input: CustomBenchmarkRegistrationInput): CustomBenchmarkEntry {
    validateRegistrationInput(input);
    const id = input.id ?? input.slug;
    const timestamp = this.now();

    // Prevent accidental cross-visibility duplication for the same ID
    for (const otherVisibility of ['public', 'personal', 'private'] as const) {
      if (otherVisibility === input.visibility) continue;
      const otherDoc = this.readPartition(otherVisibility);
      if (otherDoc.entries.some((e) => e.id === id)) {
        throw new PrivacyIsolationError(
          `Custom benchmark "${id}" already exists in "${otherVisibility}" partition; remove or migrate explicitly before registering under "${input.visibility}".`,
          [`Cross-partition collision for "${id}" (${otherVisibility} vs ${input.visibility})`],
        );
      }
    }

    const patterns = (input.patterns ?? []).map((p) => {
      if (input.visibility !== 'public' && p.visibility === 'public') {
        // Force derived patterns from personal/private sources to inherit non-public visibility
        return { ...p, visibility: input.visibility };
      }
      if (input.visibility === 'public' && p.visibility !== 'public') {
        throw new PrivacyIsolationError(
          `Cannot attach non-public pattern "${p.id}" (${p.visibility}) to public benchmark "${id}".`,
          [`Pattern "${p.id}" visibility mismatch`],
        );
      }
      return { ...p };
    });

    const partition = this.readPartition(input.visibility);
    const existing = partition.entries.find((e) => e.id === id);

    const defaultRedistributable =
      input.visibility === 'public' &&
      input.sourceKind === 'github-repo' &&
      (input.redistributable ?? false);

    const entry: CustomBenchmarkEntry = {
      id,
      slug: input.slug,
      name: input.name.trim(),
      sourceKind: input.sourceKind,
      category: input.category ?? (input.sourceKind === 'service-reference' ? 'product' : 'component'),
      location: input.location.trim(),
      visibility: input.visibility,
      license:
        input.license ??
        (input.sourceKind === 'local-library'
          ? 'Internal / Private'
          : input.sourceKind === 'service-reference'
            ? 'Service Reference Terms (Non-Redistributable)'
            : 'Unverified'),
      redistributable:
        input.visibility === 'public' ? defaultRedistributable : false,
      notes: input.notes,
      focusAreas: [...(input.focusAreas ?? [])],
      tags: [...new Set(input.tags ?? [])].sort(),
      patterns,
      registeredAt: existing?.registeredAt ?? timestamp,
      updatedAt: timestamp,
    };

    const nextEntries = partition.entries.filter((e) => e.id !== id);
    nextEntries.push(entry);
    this.writePartition({
      version: '1.0.0',
      visibility: input.visibility,
      updatedAt: timestamp,
      entries: nextEntries,
    });
    return entry;
  }

  list(visibilities: readonly KnowledgeVisibility[] = ['public', 'personal', 'private']): CustomBenchmarkEntry[] {
    const results: CustomBenchmarkEntry[] = [];
    for (const vis of visibilities) {
      results.push(...this.readPartition(vis).entries);
    }
    return results.sort((a, b) => a.id.localeCompare(b.id));
  }

  remove(id: string, visibility: KnowledgeVisibility): boolean {
    const partition = this.readPartition(visibility);
    const filtered = partition.entries.filter((e) => e.id !== id);
    if (filtered.length === partition.entries.length) return false;
    this.writePartition({
      ...partition,
      updatedAt: this.now(),
      entries: filtered,
    });
    return true;
  }

  toPublicSourcesAndPatterns(
    entries?: readonly CustomBenchmarkEntry[],
  ): {
    sources: BenchmarkSourceSummary[];
    patterns: KnowledgePatternEntry[];
  } {
    const targetEntries = entries ?? this.readPartition('public').entries;
    assertEntriesAllowedForPublicExport(targetEntries);

    const sources: BenchmarkSourceSummary[] = targetEntries.map((entry) => ({
      id: entry.id,
      name: entry.name,
      kind:
        entry.sourceKind === 'service-reference'
          ? 'reference-site'
          : entry.sourceKind === 'local-library'
            ? 'internal-library'
            : 'ui-library',
      repoOrUrl: entry.location,
      version: 'custom',
      license: entry.license,
      redistributable: entry.redistributable,
      visibility: entry.visibility,
      analyzedAt: entry.updatedAt,
      componentsAnalyzed: [],
      summary: entry.notes,
    }));

    const patterns: KnowledgePatternEntry[] = targetEntries.flatMap(
      (entry) => entry.patterns,
    );

    return { sources, patterns };
  }

  mergeIntoPublicCatalog(
    baseCatalog: KnowledgeCatalog,
    entriesToInclude?: readonly CustomBenchmarkEntry[],
  ): KnowledgeCatalog {
    const selected = entriesToInclude ?? this.readPartition('public').entries;
    assertEntriesAllowedForPublicExport(selected);
    const { sources, patterns } = this.toPublicSourcesAndPatterns(selected);

    const merged: KnowledgeCatalog = {
      ...baseCatalog,
      sources: [...baseCatalog.sources, ...sources],
      patterns: [
        ...baseCatalog.patterns,
        ...patterns.filter((p) => p.category !== 'anti-pattern'),
      ],
      antiPatterns: [
        ...baseCatalog.antiPatterns,
        ...patterns.filter((p) => p.category === 'anti-pattern'),
      ],
    };

    assertPublicExportSafe(merged);
    return merged;
  }
}

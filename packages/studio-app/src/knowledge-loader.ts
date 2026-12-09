import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  type CrossComparisonReport,
  type CustomBenchmarkEntry,
  CustomBenchmarkRegistry,
  type LicenseInspectionResult,
} from '@dss/benchmark-pipeline';
import { type GraphDocument, KNOWLEDGE_VERSION, type KnowledgeCatalog } from '@dss/core-graph';
import { createEmptyKnowledgeCatalog } from '@dss/design-intelligence';
import type { LoadedKnowledgeBundle, RegisterBenchmarkInput } from './types.js';

function readJsonIfExists<T>(filePath: string, warnings: string[], label: string): T | null {
  if (!existsSync(filePath)) return null;
  try {
    const raw = readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    warnings.push(`Failed to load knowledge ${label} (${path.basename(filePath)}): ${message}`);
    return null;
  }
}

function resolveKnowledgeDir(workspaceRoot: string, explicitKnowledgeDir?: string): string | null {
  const candidates = [
    explicitKnowledgeDir ? path.resolve(explicitKnowledgeDir) : null,
    path.resolve(workspaceRoot, 'knowledge', `v${KNOWLEDGE_VERSION}`),
    path.resolve(workspaceRoot, 'knowledge'),
  ].filter((item): item is string => Boolean(item));

  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'catalog.json'))) {
      return dir;
    }
  }
  return null;
}

export class StudioKnowledgeService {
  private readonly workspaceRoot: string;
  private readonly explicitKnowledgeDir?: string;
  private readonly customRegistry: CustomBenchmarkRegistry;

  constructor(options: {
    workspaceRoot: string;
    knowledgeDir?: string;
    customBenchmarksDir: string;
  }) {
    this.workspaceRoot = path.resolve(options.workspaceRoot);
    this.explicitKnowledgeDir = options.knowledgeDir;
    this.customRegistry = new CustomBenchmarkRegistry(options.customBenchmarksDir);
  }

  load(): LoadedKnowledgeBundle {
    const warnings: string[] = [];
    const resolvedDir = resolveKnowledgeDir(this.workspaceRoot, this.explicitKnowledgeDir);
    const customBenchmarks = this.customRegistry.list(['public', 'personal', 'private']);

    if (!resolvedDir) {
      return {
        knowledgeDir: null,
        loadedFromDisk: false,
        catalog: createEmptyKnowledgeCatalog('1.0.0'),
        comparisons: null,
        licenses: [],
        knowledgeGraph: null,
        customBenchmarks,
        warnings,
      };
    }

    const catalog =
      readJsonIfExists<KnowledgeCatalog>(
        path.join(resolvedDir, 'catalog.json'),
        warnings,
        'catalog',
      ) ?? createEmptyKnowledgeCatalog('1.0.0');
    const comparisons = readJsonIfExists<CrossComparisonReport>(
      path.join(resolvedDir, 'comparisons.json'),
      warnings,
      'comparisons',
    );
    const licenses =
      readJsonIfExists<LicenseInspectionResult[]>(
        path.join(resolvedDir, 'licenses.json'),
        warnings,
        'licenses',
      ) ?? [];
    const knowledgeGraph = readJsonIfExists<GraphDocument>(
      path.join(resolvedDir, 'knowledge-graph.json'),
      warnings,
      'knowledge-graph',
    );

    return {
      knowledgeDir: resolvedDir,
      loadedFromDisk: true,
      catalog,
      comparisons,
      licenses,
      knowledgeGraph,
      customBenchmarks,
      warnings,
    };
  }

  registerCustomBenchmark(input: RegisterBenchmarkInput): CustomBenchmarkEntry {
    return this.customRegistry.register({
      slug: input.slug,
      name: input.name,
      sourceKind: input.sourceKind,
      location: input.location,
      visibility: input.visibility,
      license: input.license,
      redistributable: input.redistributable,
      notes: input.notes,
      focusAreas: input.focusAreas,
      tags: input.tags,
    });
  }

  listCustomBenchmarks(): CustomBenchmarkEntry[] {
    return this.customRegistry.list(['public', 'personal', 'private']);
  }
}

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type GraphDocument, type KnowledgeCatalog, TripleGraphStore } from '@dss/core-graph';
import { analyzeOssRepository, analyzeRestrictedReference } from './analyzer.js';
import { buildCrossComparisonReport } from './cross-compare.js';
import { cloneBenchmarks, resolveSafeWorkspaceDir } from './downloader.js';
import { publishKnowledgeBundle, scanKnowledgeForLeaks } from './knowledge-publisher.js';
import { inspectRepoLicense, inspectRestrictedReference } from './license-inspector.js';
import { DEFAULT_OSS_BENCHMARKS, DEFAULT_RESTRICTED_REFERENCES } from './registry.js';
import type {
  CrossComparisonReport,
  LibraryAnalysisResult,
  LicenseInspectionResult,
  PublishedKnowledgeBundle,
} from './types.js';
import { applySelectiveRevalidation, planKnowledgeUpdate } from './update-tracker.js';

export interface RunBenchmarkPipelineOptions {
  workspaceRoot: string;
  version?: string;
  refreshExisting?: boolean;
  timeoutMs?: number;
}

export interface RunBenchmarkPipelineResult {
  version: string;
  clonedCount: number;
  failedClones: Array<{ slug: string; error: string }>;
  licenses: LicenseInspectionResult[];
  analyses: LibraryAnalysisResult[];
  published: PublishedKnowledgeBundle;
}

export function runBenchmarkPipeline(
  options: RunBenchmarkPipelineOptions,
): RunBenchmarkPipelineResult {
  const version = (options.version ?? '1.0.0').replace(/^v/i, '');
  const workspaceRoot = path.resolve(options.workspaceRoot);

  const outcomes = cloneBenchmarks(DEFAULT_OSS_BENCHMARKS, {
    workspaceRoot,
    refreshExisting: options.refreshExisting,
    timeoutMs: options.timeoutMs ?? 240_000,
  });

  const failedClones: Array<{ slug: string; error: string }> = [];
  const licenses: LicenseInspectionResult[] = [];
  const analyses: LibraryAnalysisResult[] = [];

  for (const outcome of outcomes) {
    const target = DEFAULT_OSS_BENCHMARKS.find((t) => t.slug === outcome.entry.slug);
    if (!target) continue;

    if (outcome.entry.status !== 'cloned' || !outcome.entry.commitSha) {
      failedClones.push({
        slug: target.slug,
        error: outcome.entry.error ?? 'Unknown git clone error',
      });
      continue;
    }

    const repoDir = resolveSafeWorkspaceDir(workspaceRoot, target.slug);
    const license = inspectRepoLicense(target, repoDir);
    licenses.push(license);

    const analysis = analyzeOssRepository(target, repoDir, outcome.entry.commitSha, license, {
      branch: outcome.entry.branch ?? undefined,
    });
    analyses.push(analysis);
  }

  for (const restricted of DEFAULT_RESTRICTED_REFERENCES) {
    const license = inspectRestrictedReference(restricted);
    licenses.push(license);
    analyses.push(analyzeRestrictedReference(restricted, license));
  }

  const comparisons = buildCrossComparisonReport(analyses, { version });
  const published = publishKnowledgeBundle({
    repoRoot: workspaceRoot,
    version,
    analyses,
    comparisons,
    licenses,
  });

  return {
    version,
    clonedCount: outcomes.filter((o) => o.entry.status === 'cloned').length,
    failedClones,
    licenses,
    analyses,
    published,
  };
}

function parseCliArgs(argv: string[]): {
  command: string;
  version: string;
  workspaceRoot: string;
  refresh: boolean;
  from?: string;
  analyses?: string;
  write: boolean;
} {
  let command = 'run';
  let version = '1.0.0';
  let workspaceRoot = process.cwd();
  let refresh = false;
  let from: string | undefined;
  let analyses: string | undefined;
  let write = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;
    if (!arg.startsWith('-') && i === 0) {
      command = arg;
      continue;
    }
    if (arg === '--version' && argv[i + 1]) {
      version = argv[i + 1] as string;
      i += 1;
      continue;
    }
    if (arg === '--workspace' && argv[i + 1]) {
      workspaceRoot = path.resolve(argv[i + 1] as string);
      i += 1;
      continue;
    }
    if (arg === '--from' && argv[i + 1]) {
      from = (argv[i + 1] as string).replace(/^v/i, '');
      i += 1;
      continue;
    }
    if (arg === '--analyses' && argv[i + 1]) {
      analyses = path.resolve(argv[i + 1] as string);
      i += 1;
      continue;
    }
    if (arg === '--write') {
      write = true;
    }
    if (arg === '--refresh') {
      refresh = true;
    }
  }

  return { command, version, workspaceRoot, refresh, from, analyses, write };
}

export function main(argv: string[] = process.argv.slice(2)): number {
  const args = parseCliArgs(argv);

  if (args.command === 'leak-check') {
    const scan = scanKnowledgeForLeaks(
      {
        directories: [
          path.join(args.workspaceRoot, 'knowledge'),
          path.join(args.workspaceRoot, 'docs', 'benchmarks'),
        ],
      },
      { repoRoot: args.workspaceRoot },
    );
    console.log(JSON.stringify(scan, null, 2));
    return scan.clean ? 0 : 1;
  }

  if (args.command === 'download') {
    const outcomes = cloneBenchmarks(DEFAULT_OSS_BENCHMARKS, {
      workspaceRoot: args.workspaceRoot,
      refreshExisting: args.refresh,
    });
    console.log(
      JSON.stringify(
        outcomes.map((o) => o.entry),
        null,
        2,
      ),
    );
    return outcomes.some((o) => o.entry.status === 'failed') ? 1 : 0;
  }

  if (args.command === 'run') {
    const result = runBenchmarkPipeline({
      workspaceRoot: args.workspaceRoot,
      version: args.version,
      refreshExisting: args.refresh,
    });
    const summary = {
      version: result.version,
      clonedCount: result.clonedCount,
      failedClones: result.failedClones,
      sourcesPublished: result.published.catalog.sources.length,
      patternsPublished: result.published.catalog.patterns.length,
      antiPatternsPublished: result.published.catalog.antiPatterns.length,
      decisionsPublished: result.published.catalog.decisions.length,
      graphNodes: result.published.graph.nodes.length,
      graphEdges: result.published.graph.edges.length,
      writtenFilesCount: result.published.writtenFiles.length,
      leakScan: result.published.leakScan,
    };
    console.log(JSON.stringify(summary, null, 2));
    return result.published.leakScan.clean && result.failedClones.length === 0 ? 0 : 1;
  }

  if (args.command === 'update') {
    if (!args.from || !args.analyses) {
      console.error('Usage: bin.js update --from <version> --analyses <analyses.json> [--write]');
      return 1;
    }
    const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;
    const previousDir = path.join(args.workspaceRoot, 'knowledge', `v${args.from}`);
    const previousCatalog = readJson<KnowledgeCatalog>(path.join(previousDir, 'catalog.json'));
    const previousGraph = readJson<GraphDocument>(path.join(previousDir, 'knowledge-graph.json'));
    const currentAnalyses = readJson<LibraryAnalysisResult[]>(args.analyses);
    const graphStore = new TripleGraphStore({ scopeVersions: { knowledge: args.from } });
    graphStore.upsertNodes(previousGraph.nodes);
    graphStore.addEdges(previousGraph.edges);

    const plan = planKnowledgeUpdate({
      previousVersion: args.from,
      previousAnalyses: readJson<LibraryAnalysisResult[]>(path.join(previousDir, 'analyses.json')),
      currentAnalyses,
      previousCatalog,
      graphStore,
    });
    const summary = {
      fromVersion: plan.fromVersion,
      toVersion: plan.toVersion,
      changedSources: plan.changedSources.map((s) => ({
        sourceId: s.sourceId,
        previousCommitSha: s.previousCommitSha,
        currentCommitSha: s.currentCommitSha,
        licenseChanged: s.licenseChanged,
        componentChanges: s.componentDiffs.length,
      })),
      unchangedSources: plan.unchangedSources,
      conflicts: plan.conflicts,
      flaggedPatternIds: plan.flaggedPatternIds,
      unaffectedPatternCount: plan.unaffectedPatternIds.length,
    };
    if (!args.write || !plan.requiresRevalidation) {
      console.log(JSON.stringify(summary, null, 2));
      return 0;
    }

    // Projects pin the knowledge version they were generated with, so a published one is never rewritten.
    if (existsSync(path.join(args.workspaceRoot, 'knowledge', `v${plan.toVersion}`))) {
      console.error(
        `knowledge/v${plan.toVersion} already exists. Published versions are never rewritten.`,
      );
      return 1;
    }
    const previousComparisons = readJson<CrossComparisonReport>(
      path.join(previousDir, 'comparisons.json'),
    );
    const release = applySelectiveRevalidation({
      plan,
      previousCatalog,
      graphStore,
      currentAnalyses,
      previousComparisons,
    });
    const published = publishKnowledgeBundle({
      repoRoot: args.workspaceRoot,
      version: release.newVersion,
      analyses: currentAnalyses,
      comparisons: release.updatedComparisons ?? previousComparisons,
      licenses: currentAnalyses.map((a) => a.license),
      revalidated: { catalog: release.updatedCatalog, graph: release.updatedGraph },
    });
    console.log(
      JSON.stringify(
        { ...summary, writtenFiles: published.writtenFiles, leakScan: published.leakScan },
        null,
        2,
      ),
    );
    return published.leakScan.clean ? 0 : 1;
  }

  console.error(
    `Unknown command "${args.command}". Usage: bin.js <run|download|leak-check|update> [--version 1.0.0] [--workspace <dir>] [--refresh] [--from <version> --analyses <file> [--write]]`,
  );
  return 1;
}

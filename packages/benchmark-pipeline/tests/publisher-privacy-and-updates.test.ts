import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { KnowledgeCatalog } from '@dss/core-graph';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applySelectiveRevalidation,
  assertPublicExportSafe,
  buildCrossComparisonReport,
  buildKnowledgeCatalog,
  buildKnowledgeGraphStore,
  bumpSemver,
  CustomBenchmarkRegistry,
  type DimensionEvidence,
  diffLibraryAnalyses,
  type LibraryAnalysisResult,
  type LicenseInspectionResult,
  PrivacyIsolationError,
  planKnowledgeUpdate,
  publishKnowledgeBundle,
  Q41_DIMENSIONS,
  type Q41DimensionKey,
  runBenchmarkCli,
  scanKnowledgeForLeaks,
} from '../src/index.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dss-bench-pub-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function makeMockAnalysis(params: {
  id: string;
  name: string;
  commitSha: string;
  redistributable?: boolean;
  buttonProps?: string[];
  buttonAria?: string[];
  spdxId?: string;
}): LibraryAnalysisResult {
  const redistributable = params.redistributable ?? true;
  const spdxId = params.spdxId ?? (redistributable ? 'MIT' : 'PROPRIETARY');
  const license: LicenseInspectionResult = {
    sourceId: params.id,
    slug: params.id,
    name: params.name,
    repoOrUrl: `https://github.com/example/${params.id}.git`,
    spdxId,
    licenseName: redistributable ? 'MIT License' : 'Proprietary',
    classification: redistributable
      ? 'redistributable-knowledge-only'
      : 'restricted-reference-only',
    redistributionAllowed: redistributable,
    licenseFilesFound: redistributable ? ['LICENSE'] : [],
    guardRules: {
      allowSourceCodeCopy: false,
      allowAssetRedistribution: false,
      allowAbstractKnowledgePublication: redistributable,
      allowPublicCatalogEntry: true,
      requiredAttribution: true,
      notes: [],
    },
    inspectedAt: '2026-12-06T12:00:00.000Z',
  };

  const dims = {} as Record<Q41DimensionKey, DimensionEvidence>;
  for (const dim of Q41_DIMENSIONS) {
    dims[dim] = {
      dimension: dim,
      summary: `${params.name} ${dim} analysis summary`,
      signals: [`dim:${dim}`],
      evidenceFiles: redistributable ? ['src/Button.tsx'] : [],
      metrics: {},
    };
  }

  return {
    sourceId: params.id,
    slug: params.id,
    name: params.name,
    kind: 'ui-library',
    category: 'headless',
    repoOrUrl: `https://github.com/example/${params.id}.git`,
    commitSha: params.commitSha,
    branch: 'main',
    packageVersion: '1.0.0',
    license,
    redistributable,
    visibility: 'public',
    analyzedAt: '2026-12-06T12:00:00.000Z',
    summary: `${params.name} benchmark summary`,
    dimensions: dims,
    components: redistributable
      ? [
          {
            name: 'Button',
            canonicalName: 'Button',
            sourceFiles: ['src/Button.tsx'],
            testFiles: ['src/Button.test.tsx'],
            docFiles: ['README.md'],
            exportedSymbols: ['Button'],
            propsDetected: params.buttonProps ?? ['variant', 'size', 'disabled'],
            ariaAttributes: params.buttonAria ?? ['aria-disabled', 'aria-pressed'],
            keyboardInteractions: ['Enter', 'Space'],
            stateHooks: ['useState'],
            stylingMechanisms: ['data-attributes'],
            sizeTokens: ['sm', 'md', 'lg'],
            variantProps: ['primary', 'ghost'],
            supportsLoading: false,
            supportsIconComposition: true,
            supportsAsChildOrPolymorphic: true,
          },
        ]
      : [],
    patterns: redistributable
      ? [
          {
            id: `${params.id}-button-pattern`,
            title: `${params.name} Button Pattern`,
            category: 'component-pattern',
            summary: 'Accessible button contract',
            guidance: 'Follow button ARIA contract',
            sourceIds: [params.id],
            visibility: 'public',
            tags: ['button', params.id],
            verified: true,
          },
        ]
      : [],
    antiPatterns: [],
    decisions: [
      {
        id: `dec-${params.id}`,
        title: `Adopt ${params.name}`,
        purpose: 'Benchmark governance',
        chosen: 'Knowledge only',
        alternatives: [],
        impact: ['Knowledge graph'],
        verificationStatus: 'verified',
        sources: [`https://github.com/example/${params.id}.git`],
        decidedAt: '2026-12-06T12:00:00.000Z',
      },
    ],
    stats: {
      totalSourceFiles: 10,
      totalTestFiles: 4,
      totalDocFiles: 2,
      packageCount: 1,
      hasTypeScript: true,
      hasStorybook: false,
      hasCssVariables: true,
      hasTailwind: false,
      hasDataAttributes: true,
      hasAnimationPrimitives: false,
    },
  };
}

describe('Q44 publisher & Export Leak Scanner', () => {
  it('publishes versioned knowledge + guarded docs and preserves human prose across updates', () => {
    const repoRoot = createTempDir();
    const libA = makeMockAnalysis({ id: 'alpha-ui', name: 'Alpha UI', commitSha: 'aaaaaaaa1111' });
    const restricted = makeMockAnalysis({
      id: 'restricted-ds',
      name: 'Restricted DS',
      commitSha: 'reference-only',
      redistributable: false,
    });
    const comparisons = buildCrossComparisonReport([libA, restricted], { version: '1.0.0' });

    mkdirSync(path.join(repoRoot, 'docs', 'benchmarks'), { recursive: true });
    writeFileSync(
      path.join(repoRoot, 'docs', 'benchmarks', 'README.md'),
      [
        '# Custom Benchmark Notes',
        '',
        'Human authored editorial note that must survive regeneration.',
        '',
        '<!-- dss:auto:start:benchmark-summary -->',
        'stale',
        '<!-- dss:auto:end:benchmark-summary -->',
        '',
        '<!-- dss:auto:start:benchmark-sources -->',
        'stale',
        '<!-- dss:auto:end:benchmark-sources -->',
        '',
      ].join('\n'),
    );

    const published = publishKnowledgeBundle({
      repoRoot,
      version: '1.0.0',
      analyses: [libA, restricted],
      comparisons,
      licenses: [libA.license, restricted.license],
    });

    expect(published.leakScan.clean).toBe(true);
    expect(existsSync(path.join(repoRoot, 'knowledge', 'v1.0.0', 'catalog.json'))).toBe(true);
    expect(existsSync(path.join(repoRoot, 'knowledge', 'v1.0.0', 'knowledge-graph.json'))).toBe(
      true,
    );
    expect(existsSync(path.join(repoRoot, 'knowledge', 'v1.0.0', 'comparisons.json'))).toBe(true);
    expect(existsSync(path.join(repoRoot, 'knowledge', 'v1.0.0', 'licenses.json'))).toBe(true);

    const readme = readFileSync(path.join(repoRoot, 'docs', 'benchmarks', 'README.md'), 'utf8');
    expect(readme).toContain('Human authored editorial note that must survive regeneration.');
    expect(readme).toContain('`v1.0.0`');
    expect(readme).toContain('Alpha UI');
    expect(readme).toContain('Restricted DS');
  });

  it('detects absolute local paths, .benchmark-workspace leaks, non-public visibility, and restricted copies', () => {
    const dir = createTempDir();
    writeFileSync(
      path.join(dir, 'leaked.md'),
      'Bad path: /Users/alice/secret/repo and .benchmark-workspace/radix-primitives/src/index.ts\n',
    );
    const badCatalog: KnowledgeCatalog = {
      version: '1.0.0',
      generatedAt: '2026-12-06T12:00:00.000Z',
      sources: [
        {
          id: 'corp-internal',
          name: 'Corp Internal',
          kind: 'internal-library',
          repoOrUrl: 'https://internal.example.com/ui',
          version: '1.0.0',
          license: 'PROPRIETARY',
          redistributable: false,
          visibility: 'private',
          analyzedAt: '2026-12-06T12:00:00.000Z',
          componentsAnalyzed: ['Button'],
        },
      ],
      patterns: [
        {
          id: 'leaked-pat',
          title: 'Leaked Pattern',
          category: 'component-pattern',
          summary: 'Should not export',
          guidance: 'Nope',
          sourceIds: ['corp-internal'],
          visibility: 'personal',
          tags: ['button'],
          verified: true,
        },
      ],
      antiPatterns: [],
      decisions: [],
    };
    writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(badCatalog, null, 2));

    const scan = scanKnowledgeForLeaks({ directories: [dir], catalog: badCatalog });
    expect(scan.clean).toBe(false);
    const codes = new Set(scan.findings.map((f) => f.code));
    expect(codes.has('ABSOLUTE_LOCAL_PATH')).toBe(true);
    expect(codes.has('BENCHMARK_WORKSPACE_LEAK')).toBe(true);
    expect(codes.has('NON_PUBLIC_VISIBILITY')).toBe(true);
    expect(codes.has('RESTRICTED_CONTENT_COPY')).toBe(true);
  });

  it('catches Windows raw/JSON-escaped paths, /private/var, /private/tmp, /Volumes, /root, and Toss/LINE restricted leaks', () => {
    const samples: Array<{ name: string; content: string; expectedCode: string }> = [
      {
        name: 'win-raw',
        content: 'Path: C:\\Users\\alice\\repo',
        expectedCode: 'ABSOLUTE_LOCAL_PATH',
      },
      {
        name: 'win-json',
        content: JSON.stringify({ p: 'C:\\Users\\alice\\repo' }),
        expectedCode: 'ABSOLUTE_LOCAL_PATH',
      },
      {
        name: 'win-slash',
        content: 'Path: D:/Users/bob/project',
        expectedCode: 'ABSOLUTE_LOCAL_PATH',
      },
      {
        name: 'private-var',
        content: 'Temp: /private/var/folders/xy/tmp',
        expectedCode: 'ABSOLUTE_LOCAL_PATH',
      },
      {
        name: 'private-tmp',
        content: 'Temp: /private/tmp/bench',
        expectedCode: 'ABSOLUTE_LOCAL_PATH',
      },
      {
        name: 'volumes',
        content: 'Disk: /Volumes/CorpDrive/ds',
        expectedCode: 'ABSOLUTE_LOCAL_PATH',
      },
      {
        name: 'root-dir',
        content: 'Root: /root/.config/secret',
        expectedCode: 'ABSOLUTE_LOCAL_PATH',
      },
      {
        name: 'toss-import',
        content: "import { Button } from '@toss/tds-mobile';",
        expectedCode: 'RESTRICTED_CONTENT_COPY',
      },
      {
        name: 'line-table',
        content: '| LINE Design System | product | Yes | Direct typed component API |',
        expectedCode: 'RESTRICTED_CONTENT_COPY',
      },
    ];

    for (const sample of samples) {
      const scan = scanKnowledgeForLeaks({
        documents: { [`docs/benchmarks/${sample.name}.md`]: sample.content },
      });
      expect(scan.clean, `Expected ${sample.name} to fail leak scan`).toBe(false);
      expect(scan.findings.some((f) => f.code === sample.expectedCode)).toBe(true);
    }
  });

  it('aborts publishKnowledgeBundle BEFORE writing any files to disk when leaks appear in comparisons, licenses, analyses, or docs', () => {
    const repoRoot = createTempDir();
    const libA = makeMockAnalysis({ id: 'alpha-ui', name: 'Alpha UI', commitSha: 'aaaaaaaa1111' });
    const comparisons = buildCrossComparisonReport([libA], { version: '1.0.0' });

    comparisons.overallRecommendations[0]!.rationale =
      'Leaked path C:\\Users\\developer\\secret-workspace';

    expect(() =>
      publishKnowledgeBundle({
        repoRoot,
        version: '1.0.0',
        analyses: [libA],
        comparisons,
        licenses: [libA.license],
      }),
    ).toThrow(/Export Leak Scanner blocked publish before writing/);

    expect(existsSync(path.join(repoRoot, 'knowledge'))).toBe(false);
    expect(existsSync(path.join(repoRoot, 'docs'))).toBe(false);

    const cleanComparisons = buildCrossComparisonReport([libA], { version: '1.0.0' });
    cleanComparisons.comparisons[0]!.libraries.push({
      sourceId: 'toss-tds',
      libraryName: 'Toss TDS (Apps in Toss)',
      category: 'product',
      supported: true,
      redistributable: false,
      evidenceFiles: ['src/TossButton.tsx'],
      axes: cleanComparisons.comparisons[0]!.libraries[0]!.axes,
      strengths: [],
      constraints: [],
    });

    expect(() =>
      publishKnowledgeBundle({
        repoRoot,
        version: '1.0.0',
        analyses: [libA],
        comparisons: cleanComparisons,
        licenses: [libA.license],
      }),
    ).toThrow(/RESTRICTED_CONTENT_COPY/);
    expect(existsSync(path.join(repoRoot, 'knowledge'))).toBe(false);
    expect(existsSync(path.join(repoRoot, 'docs'))).toBe(false);
  });
});

describe('Q45 custom benchmark registry & privacy isolation', () => {
  it('separates public, personal, and private partitions and blocks non-public entries from public catalog export', () => {
    const regRoot = createTempDir();
    const registry = new CustomBenchmarkRegistry(regRoot);

    const pubEntry = registry.register({
      slug: 'ark-ui',
      name: 'Ark UI',
      sourceKind: 'github-repo',
      location: 'https://github.com/chakra-ui/ark.git',
      visibility: 'public',
      license: 'MIT',
      redistributable: true,
    });

    const personalEntry = registry.register({
      slug: 'my-service-ref',
      name: 'My Favorite Service',
      sourceKind: 'service-reference',
      location: 'https://service.example.com',
      visibility: 'personal',
      patterns: [
        {
          id: 'personal-card-feel',
          title: 'Personal Card Rhythm',
          category: 'visual-pattern',
          summary: 'Personal taste note',
          guidance: 'Keep personal',
          sourceIds: ['my-service-ref'],
          visibility: 'public',
          tags: ['card'],
          verified: false,
        },
      ],
    });

    const privateEntry = registry.register({
      slug: 'acme-internal-ds',
      name: 'Acme Internal DS',
      sourceKind: 'local-library',
      location: './internal/acme-ui',
      visibility: 'private',
    });

    expect(pubEntry.visibility).toBe('public');
    expect(personalEntry.patterns[0]?.visibility).toBe('personal');
    expect(privateEntry.redistributable).toBe(false);

    expect(existsSync(registry.getPartitionPath('public'))).toBe(true);
    expect(existsSync(registry.getPartitionPath('personal'))).toBe(true);
    expect(existsSync(registry.getPartitionPath('private'))).toBe(true);

    expect(() =>
      registry.register({
        slug: 'bad-local-public',
        name: 'Bad Local',
        sourceKind: 'local-library',
        location: './secret-local',
        visibility: 'public',
      }),
    ).toThrow(/cannot be registered as "public"/);

    const baseCatalog: KnowledgeCatalog = {
      version: '1.0.0',
      generatedAt: '2026-12-06T12:00:00.000Z',
      sources: [],
      patterns: [],
      antiPatterns: [],
      decisions: [],
    };

    const mergedPublic = registry.mergeIntoPublicCatalog(baseCatalog);
    expect(mergedPublic.sources.map((s) => s.id)).toEqual(['ark-ui']);
    expect(() => assertPublicExportSafe(mergedPublic)).not.toThrow();

    expect(() => registry.mergeIntoPublicCatalog(baseCatalog, [pubEntry, privateEntry])).toThrow(
      PrivacyIsolationError,
    );
    expect(() => registry.mergeIntoPublicCatalog(baseCatalog, [personalEntry])).toThrow(
      PrivacyIsolationError,
    );
  });
});

describe('Q46 update tracker & selective revalidation with version pinning', () => {
  it('detects upstream commit/API/a11y drift, flags only affected patterns stale, and bumps version while preserving v1.0.0', () => {
    const repoRoot = createTempDir();

    const alphaV1 = makeMockAnalysis({
      id: 'alpha-ui',
      name: 'Alpha UI',
      commitSha: 'aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111',
      buttonProps: ['variant', 'size', 'disabled'],
      buttonAria: ['aria-disabled', 'aria-pressed'],
    });
    const betaV1 = makeMockAnalysis({
      id: 'beta-ui',
      name: 'Beta UI',
      commitSha: 'bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222',
    });

    const catalogV1 = buildKnowledgeCatalog([alphaV1, betaV1], { version: '1.0.0' });
    const storeV1 = buildKnowledgeGraphStore([alphaV1, betaV1], catalogV1, { version: '1.0.0' });

    publishKnowledgeBundle({
      repoRoot,
      version: '1.0.0',
      analyses: [alphaV1, betaV1],
      comparisons: buildCrossComparisonReport([alphaV1, betaV1], { version: '1.0.0' }),
      licenses: [alphaV1.license, betaV1.license],
    });

    const alphaV2 = makeMockAnalysis({
      id: 'alpha-ui',
      name: 'Alpha UI',
      commitSha: 'cccc3333cccc3333cccc3333cccc3333cccc3333',
      buttonProps: ['variant', 'size', 'disabled', 'loading'],
      buttonAria: ['aria-disabled'],
    });

    const directDiff = diffLibraryAnalyses(alphaV1, alphaV2, catalogV1.patterns);
    expect(directDiff.commitChanged).toBe(true);
    expect(directDiff.componentDiffs[0]?.apiChanges).toContain('added prop: loading');
    expect(directDiff.componentDiffs[0]?.a11yChanges).toContain('removed aria: aria-pressed');
    expect(directDiff.conflicts.length).toBeGreaterThan(0);

    const plan = planKnowledgeUpdate({
      previousVersion: '1.0.0',
      previousAnalyses: [alphaV1, betaV1],
      currentAnalyses: [alphaV2, betaV1],
      previousCatalog: catalogV1,
      graphStore: storeV1,
      bump: 'patch',
    });

    expect(plan.toVersion).toBe('1.0.1');
    expect(plan.changedSources.map((s) => s.sourceId)).toEqual(['alpha-ui']);
    expect(plan.unchangedSources).toEqual(['beta-ui']);
    expect(plan.flaggedPatternIds).toEqual(['alpha-ui-button-pattern']);
    expect(plan.unaffectedPatternIds).toEqual(['beta-ui-button-pattern']);
    expect(plan.invalidatedEvidenceUrns.some((u) => u.includes('evidence-alpha-ui'))).toBe(true);
    expect(plan.invalidatedEvidenceUrns.some((u) => u.includes('evidence-beta-ui'))).toBe(false);

    const release = applySelectiveRevalidation({
      plan,
      previousCatalog: catalogV1,
      graphStore: storeV1,
    });

    expect(release.newVersion).toBe('1.0.1');
    expect(release.preservedPreviousVersion).toBe('1.0.0');
    expect(
      release.updatedCatalog.patterns.find((p) => p.id === 'alpha-ui-button-pattern')?.verified,
    ).toBe(false);
    expect(
      release.updatedCatalog.patterns.find((p) => p.id === 'beta-ui-button-pattern')?.verified,
    ).toBe(true);

    publishKnowledgeBundle({
      repoRoot,
      version: release.newVersion,
      analyses: [alphaV2, betaV1],
      comparisons: buildCrossComparisonReport([alphaV2, betaV1], { version: release.newVersion }),
      licenses: [alphaV2.license, betaV1.license],
    });

    const v1CatalogOnDisk = JSON.parse(
      readFileSync(path.join(repoRoot, 'knowledge', 'v1.0.0', 'catalog.json'), 'utf8'),
    ) as KnowledgeCatalog;
    const v101CatalogOnDisk = JSON.parse(
      readFileSync(path.join(repoRoot, 'knowledge', 'v1.0.1', 'catalog.json'), 'utf8'),
    ) as KnowledgeCatalog;

    expect(v1CatalogOnDisk.version).toBe('1.0.0');
    expect(v1CatalogOnDisk.sources.find((s) => s.id === 'alpha-ui')?.version).toBe('aaaa1111aaaa');
    expect(v101CatalogOnDisk.version).toBe('1.0.1');
    expect(v101CatalogOnDisk.sources.find((s) => s.id === 'alpha-ui')?.version).toBe(
      'cccc3333cccc',
    );

    expect(bumpSemver('1.0.0', 'patch')).toBe('1.0.1');
    expect(bumpSemver('1.0.0', 'minor')).toBe('1.1.0');
    expect(bumpSemver('1.0.0', 'major')).toBe('2.0.0');
  });

  it('update command revalidates only patterns of the changed library into a new version folder', () => {
    const repoRoot = createTempDir();
    const alphaV1 = makeMockAnalysis({
      id: 'alpha-ui',
      name: 'Alpha UI',
      commitSha: 'aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111',
    });
    const betaV1 = makeMockAnalysis({
      id: 'beta-ui',
      name: 'Beta UI',
      commitSha: 'bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222',
    });
    publishKnowledgeBundle({
      repoRoot,
      version: '1.0.0',
      analyses: [alphaV1, betaV1],
      comparisons: buildCrossComparisonReport([alphaV1, betaV1], { version: '1.0.0' }),
      licenses: [alphaV1.license, betaV1.license],
    });
    const alphaV2 = makeMockAnalysis({
      id: 'alpha-ui',
      name: 'Alpha UI',
      commitSha: 'cccc3333cccc3333cccc3333cccc3333cccc3333',
      buttonProps: ['variant', 'size', 'disabled', 'loading'],
      buttonAria: ['aria-disabled'],
    });
    const currentAnalysesPath = path.join(createTempDir(), 'analyses.json');
    writeFileSync(currentAnalysesPath, JSON.stringify([alphaV2, betaV1]));
    const v1Dir = path.join(repoRoot, 'knowledge', 'v1.0.0');
    const v1Files = ['analyses.json', 'catalog.json', 'comparisons.json', 'knowledge-graph.json'];
    const v1Before = v1Files.map((f) => readFileSync(path.join(v1Dir, f), 'utf8'));
    const args = ['update', '--workspace', repoRoot, '--from', '1.0.0'];
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(runBenchmarkCli([...args, '--analyses', currentAnalysesPath])).toBe(0);
      const plan = JSON.parse(String(log.mock.calls[0]?.[0]));
      expect(plan.toVersion).toBe('1.1.0');
      expect(plan.changedSources.map((s: { sourceId: string }) => s.sourceId)).toEqual([
        'alpha-ui',
      ]);
      expect(plan.flaggedPatternIds).toEqual(['alpha-ui-button-pattern']);
      expect(existsSync(path.join(repoRoot, 'knowledge', 'v1.1.0'))).toBe(false);

      expect(runBenchmarkCli([...args, '--analyses', currentAnalysesPath, '--write'])).toBe(0);
      expect(runBenchmarkCli([...args, '--analyses', currentAnalysesPath, '--write'])).toBe(1);
    } finally {
      log.mockRestore();
      error.mockRestore();
    }

    expect(v1Files.map((f) => readFileSync(path.join(v1Dir, f), 'utf8'))).toEqual(v1Before);
    const v110Dir = path.join(repoRoot, 'knowledge', 'v1.1.0');
    const catalog = JSON.parse(
      readFileSync(path.join(v110Dir, 'catalog.json'), 'utf8'),
    ) as KnowledgeCatalog;
    expect(catalog.version).toBe('1.1.0');
    expect(catalog.sources.find((s) => s.id === 'alpha-ui')?.version).toBe('cccc3333cccc');
    expect(
      catalog.patterns
        .map((p) => ({ id: p.id, verified: p.verified }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    ).toEqual([
      { id: 'alpha-ui-button-pattern', verified: false },
      { id: 'beta-ui-button-pattern', verified: true },
    ]);
    const graph = JSON.parse(readFileSync(path.join(v110Dir, 'knowledge-graph.json'), 'utf8')) as {
      nodes: Array<{ kind: string; slug: string; status: string }>;
    };
    const patternStatus = Object.fromEntries(
      graph.nodes.filter((n) => n.kind === 'KnowledgePattern').map((n) => [n.slug, n.status]),
    );
    expect(patternStatus).toEqual({
      'alpha-ui-button-pattern': 'stale',
      'beta-ui-button-pattern': 'verified',
    });
  });

  it('prunes downgraded source components/patterns/antiPatterns/decisions/comparisons, ingests new redistributable sources, and scans for leaks', () => {
    const alphaV1 = makeMockAnalysis({
      id: 'alpha-ui',
      name: 'Alpha UI',
      commitSha: 'aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111',
    });
    alphaV1.antiPatterns = [
      {
        id: 'alpha-ui-anti-pattern',
        title: 'Alpha Anti-Pattern',
        category: 'anti-pattern',
        summary: 'Derived only from alpha-ui',
        guidance: 'Avoid',
        sourceIds: ['alpha-ui'],
        visibility: 'public',
        tags: ['button'],
        verified: true,
      },
    ];
    const betaV1 = makeMockAnalysis({
      id: 'beta-ui',
      name: 'Beta UI',
      commitSha: 'bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222',
    });

    const catalogV1 = buildKnowledgeCatalog([alphaV1, betaV1], { version: '1.0.0' });
    catalogV1.patterns.push({
      id: 'shared-button-pattern',
      title: 'Shared Button Pattern',
      category: 'component-pattern',
      summary: 'Derived from alpha-ui and beta-ui',
      guidance: 'Shared contract',
      sourceIds: ['alpha-ui', 'beta-ui'],
      visibility: 'public',
      tags: ['button'],
      verified: true,
    });
    const storeV1 = buildKnowledgeGraphStore([alphaV1, betaV1], catalogV1, { version: '1.0.0' });
    const comparisonsV1 = buildCrossComparisonReport([alphaV1, betaV1], { version: '1.0.0' });

    const alphaDowngraded = makeMockAnalysis({
      id: 'alpha-ui',
      name: 'Alpha UI',
      commitSha: 'dddd4444dddd4444dddd4444dddd4444dddd4444',
      redistributable: false,
      spdxId: 'MIT AND CC-BY-NC-4.0',
    });
    const gammaNew = makeMockAnalysis({
      id: 'gamma-ui',
      name: 'Gamma UI',
      commitSha: 'eeee5555eeee5555eeee5555eeee5555eeee5555',
      redistributable: true,
      spdxId: 'MIT',
    });

    const plan = planKnowledgeUpdate({
      previousVersion: '1.0.0',
      previousAnalyses: [alphaV1, betaV1],
      currentAnalyses: [alphaDowngraded, betaV1, gammaNew],
      previousCatalog: catalogV1,
      graphStore: storeV1,
    });

    const release = applySelectiveRevalidation({
      plan,
      previousCatalog: catalogV1,
      graphStore: storeV1,
      currentAnalyses: [alphaDowngraded, betaV1, gammaNew],
      previousComparisons: comparisonsV1,
    });

    const alphaSrc = release.updatedCatalog.sources.find((s) => s.id === 'alpha-ui');
    expect(alphaSrc?.redistributable).toBe(false);
    expect(alphaSrc?.componentsAnalyzed).toEqual([]);
    expect(alphaSrc?.license).toBe('MIT AND CC-BY-NC-4.0');

    expect(release.updatedCatalog.patterns.some((p) => p.id === 'alpha-ui-button-pattern')).toBe(
      false,
    );
    expect(release.updatedCatalog.antiPatterns.some((p) => p.id === 'alpha-ui-anti-pattern')).toBe(
      false,
    );
    expect(release.updatedCatalog.decisions.some((d) => d.id === 'dec-alpha-ui')).toBe(false);
    expect(release.updatedCatalog.decisions.some((d) => d.id === 'dec-beta-ui')).toBe(true);

    const sharedPat = release.updatedCatalog.patterns.find((p) => p.id === 'shared-button-pattern');
    expect(sharedPat?.sourceIds).toEqual(['beta-ui']);
    expect(release.updatedGraph.nodes.some((n) => n.slug === 'alpha-ui-button-pattern')).toBe(
      false,
    );

    const buttonComp = release.updatedComparisons?.comparisons.find(
      (c) => c.component === 'Button',
    );
    expect(buttonComp?.libraries.some((l) => l.sourceId === 'alpha-ui')).toBe(false);
    expect(buttonComp?.libraries.some((l) => l.sourceId === 'gamma-ui')).toBe(true);

    expect(release.updatedCatalog.sources.some((s) => s.id === 'gamma-ui')).toBe(true);
    expect(release.updatedCatalog.patterns.some((p) => p.id === 'gamma-ui-button-pattern')).toBe(
      true,
    );
    expect(release.updatedCatalog.decisions.some((d) => d.id === 'dec-gamma-ui')).toBe(true);
    expect(release.leakScan.clean).toBe(true);

    const leakyGamma = makeMockAnalysis({
      id: 'leaky-ui',
      name: 'Leaky UI',
      commitSha: 'ffff6666ffff6666ffff6666ffff6666ffff6666',
    });
    leakyGamma.summary = 'Leaked /Users/alice/private-lib';
    const leakyPlan = planKnowledgeUpdate({
      previousVersion: '1.0.0',
      previousAnalyses: [betaV1],
      currentAnalyses: [betaV1, leakyGamma],
      previousCatalog: buildKnowledgeCatalog([betaV1], { version: '1.0.0' }),
      graphStore: buildKnowledgeGraphStore(
        [betaV1],
        buildKnowledgeCatalog([betaV1], { version: '1.0.0' }),
        { version: '1.0.0' },
      ),
    });
    expect(() =>
      applySelectiveRevalidation({
        plan: leakyPlan,
        previousCatalog: buildKnowledgeCatalog([betaV1], { version: '1.0.0' }),
        graphStore: buildKnowledgeGraphStore(
          [betaV1],
          buildKnowledgeCatalog([betaV1], { version: '1.0.0' }),
          { version: '1.0.0' },
        ),
        currentAnalyses: [betaV1, leakyGamma],
      }),
    ).toThrow(/Export Leak Scanner blocked revalidated catalog/);
  });
});

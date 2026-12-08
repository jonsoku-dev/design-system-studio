import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { KnowledgeCatalog } from '@dss/core-graph';
import { afterEach, describe, expect, it } from 'vitest';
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

    // Pre-seed docs/benchmarks/README.md with custom human prose + auto blocks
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

    // Inject Windows path leak ONLY inside comparisons (not catalog or graph)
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

    // Disk MUST remain completely untouched (zero partial files or directories)
    expect(existsSync(path.join(repoRoot, 'knowledge'))).toBe(false);
    expect(existsSync(path.join(repoRoot, 'docs'))).toBe(false);

    // Also test Toss TDS restricted-content violation inside comparisons pre-write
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
          visibility: 'public', // registry must force downgrade to personal!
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

    // Verify separate physical partition files
    expect(existsSync(registry.getPartitionPath('public'))).toBe(true);
    expect(existsSync(registry.getPartitionPath('personal'))).toBe(true);
    expect(existsSync(registry.getPartitionPath('private'))).toBe(true);

    // Local library cannot be registered as public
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

    // Merging default public partition succeeds cleanly
    const mergedPublic = registry.mergeIntoPublicCatalog(baseCatalog);
    expect(mergedPublic.sources.map((s) => s.id)).toEqual(['ark-ui']);
    expect(() => assertPublicExportSafe(mergedPublic)).not.toThrow();

    // Attempting to export personal or private entries throws PrivacyIsolationError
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

    // Publish v1.0.0 snapshot on disk
    publishKnowledgeBundle({
      repoRoot,
      version: '1.0.0',
      analyses: [alphaV1, betaV1],
      comparisons: buildCrossComparisonReport([alphaV1, betaV1], { version: '1.0.0' }),
      licenses: [alphaV1.license, betaV1.license],
    });

    // Upstream alpha-ui updates: new commit, adds loading prop, removes aria-pressed (a11y regression conflict!)
    // beta-ui is completely unchanged.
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

    // Publish bumped v1.0.1 while ensuring pinned v1.0.0 remains completely intact on disk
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
    // Add a multi-source pattern combining alpha-ui and beta-ui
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

    // alpha-ui downgrades to non-redistributable; gamma-ui is newly introduced as MIT redistributable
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

    // 1. Downgraded alpha-ui has redistributable=false and componentsAnalyzed cleared
    const alphaSrc = release.updatedCatalog.sources.find((s) => s.id === 'alpha-ui');
    expect(alphaSrc?.redistributable).toBe(false);
    expect(alphaSrc?.componentsAnalyzed).toEqual([]);
    expect(alphaSrc?.license).toBe('MIT AND CC-BY-NC-4.0');

    // 2. Exclusive alpha-ui patterns, anti-patterns, decisions removed; multi-source pattern pruned to beta-ui only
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

    // 3. Comparisons pruned of alpha-ui and updated with gamma-ui
    const buttonComp = release.updatedComparisons?.comparisons.find(
      (c) => c.component === 'Button',
    );
    expect(buttonComp?.libraries.some((l) => l.sourceId === 'alpha-ui')).toBe(false);
    expect(buttonComp?.libraries.some((l) => l.sourceId === 'gamma-ui')).toBe(true);

    // 4. Newly introduced gamma-ui source, patterns, and decisions ingested
    expect(release.updatedCatalog.sources.some((s) => s.id === 'gamma-ui')).toBe(true);
    expect(release.updatedCatalog.patterns.some((p) => p.id === 'gamma-ui-button-pattern')).toBe(
      true,
    );
    expect(release.updatedCatalog.decisions.some((d) => d.id === 'dec-gamma-ui')).toBe(true);
    expect(release.leakScan.clean).toBe(true);

    // 5. Leak scanner blocks revalidation if a newly ingested source leaks a local machine path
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

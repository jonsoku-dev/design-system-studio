import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  type BenchmarkSourceSummary,
  type DecisionRationale,
  formatGraphUrn,
  type GraphDocument,
  type GraphNode,
  hashContent,
  type KnowledgeCatalog,
  type KnowledgePatternEntry,
  renderGuardedBlock,
  TripleGraphStore,
  updateGuardedBlocks,
} from '@dss/core-graph';
import { assertPublicExportSafe } from './custom-registry.js';
import {
  type CrossComparisonReport,
  type LeakFinding,
  type LeakScanResult,
  type LibraryAnalysisResult,
  type LicenseInspectionResult,
  type PublishedKnowledgeBundle,
  Q41_DIMENSIONS,
  Q42_COMPARISON_AXES,
} from './types.js';

const LOCAL_ABSOLUTE_PATH_PATTERNS: readonly RegExp[] = [
  /\/Users\//,
  /\/home\//,
  /\/private\/var\//,
  /\/private\/tmp\//,
  /\/Volumes\//,
  /\/root\//,
  /[a-zA-Z]:\\\\Users\\\\/i,
  /[a-zA-Z]:\\Users\\/i,
  /[a-zA-Z]:\/Users\//i,
  /file:\/\/\/(?:Users|home|private\/var|private\/tmp|Volumes|root)\//i,
];

const WORKSPACE_LEAK_REGEX = /\.benchmark-workspace(?:\/|\\\\|\\)[A-Za-z0-9._-]+/;
const NON_PUBLIC_VISIBILITY_REGEX = /"visibility"\s*:\s*"(personal|private)"/;

const RESTRICTED_SOURCE_IDS: ReadonlySet<string> = new Set(['toss-tds', 'line-design-system']);

const RESTRICTED_IMPORT_OR_TOKEN_PATTERNS: readonly RegExp[] = [
  /\b(?:from|require\s*\()\s*['"`]@(?:toss\/tds|toss\/design-system|line\/design-system|linecorp\/)/i,
  /--(?:tds|line-ds|lds)-[a-z0-9-]+\s*:/i,
];

const RESTRICTED_TABLE_ROW_SOURCE_REGEX =
  /\b(?:toss\s+tds|toss-tds|line\s+design\s+system|line-design-system)\b/i;
const RESTRICTED_TABLE_EXTRACTED_SPEC_REGEX =
  /\|\s*Yes\s*\||\b(?:ARIA:|Explicit size tokens|Variant tokens|Direct typed component API|Polymorphic \/ slot-capable API)\b/i;

export interface PublishKnowledgeOptions {
  repoRoot: string;
  version?: string;
  analyses: readonly LibraryAnalysisResult[];
  comparisons: CrossComparisonReport;
  licenses: readonly LicenseInspectionResult[];
  now?: () => string;
  throwOnLeak?: boolean;
}

export function buildKnowledgeCatalog(
  analyses: readonly LibraryAnalysisResult[],
  options?: { version?: string; generatedAt?: string },
): KnowledgeCatalog {
  const version = options?.version ?? '1.0.0';
  const generatedAt = options?.generatedAt ?? new Date().toISOString();

  const sorted = [...analyses].sort((a, b) => a.sourceId.localeCompare(b.sourceId));

  const sources: BenchmarkSourceSummary[] = sorted.map((lib) => ({
    id: lib.sourceId,
    name: lib.name,
    kind: lib.kind,
    repoOrUrl: lib.repoOrUrl,
    version: lib.commitSha === 'reference-only' ? 'reference-only' : lib.commitSha.slice(0, 12),
    license: lib.license.spdxId,
    redistributable: lib.redistributable,
    visibility: lib.visibility,
    analyzedAt: lib.analyzedAt,
    componentsAnalyzed: lib.redistributable ? lib.components.map((c) => c.canonicalName) : [],
    summary: lib.summary,
    urn: formatGraphUrn({
      scope: 'knowledge',
      kind: 'BenchmarkSource',
      slug: lib.slug,
      version,
    }),
  }));

  const patterns: KnowledgePatternEntry[] = [];
  const antiPatterns: KnowledgePatternEntry[] = [];
  const decisions: DecisionRationale[] = [];

  for (const lib of sorted) {
    if (lib.redistributable) {
      for (const pat of lib.patterns) {
        patterns.push({
          ...pat,
          urn: formatGraphUrn({
            scope: 'knowledge',
            kind: 'KnowledgePattern',
            slug: pat.id,
            version,
          }),
        });
      }
      for (const anti of lib.antiPatterns) {
        antiPatterns.push({
          ...anti,
          urn: formatGraphUrn({
            scope: 'knowledge',
            kind: 'AntiPattern',
            slug: anti.id,
            version,
          }),
        });
      }
    }
    for (const dec of lib.decisions) {
      decisions.push({
        ...dec,
        decisionUrn: formatGraphUrn({
          scope: 'knowledge',
          kind: 'DesignDecision',
          slug: dec.id,
          version,
        }),
      });
    }
  }

  patterns.sort((a, b) => a.id.localeCompare(b.id));
  antiPatterns.sort((a, b) => a.id.localeCompare(b.id));
  decisions.sort((a, b) => a.id.localeCompare(b.id));

  const catalog: KnowledgeCatalog = {
    version,
    generatedAt,
    sources,
    patterns,
    antiPatterns,
    decisions,
  };

  assertPublicExportSafe(catalog);
  return catalog;
}

export function buildKnowledgeGraphStore(
  analyses: readonly LibraryAnalysisResult[],
  catalog: KnowledgeCatalog,
  options?: { version?: string; generatedAt?: string },
): TripleGraphStore {
  const version = options?.version ?? catalog.version;
  const generatedAt = options?.generatedAt ?? catalog.generatedAt;

  const store = new TripleGraphStore({
    version,
    scopeVersions: { knowledge: version },
  });
  store.setScopeMetadata('knowledge', { generatedAt });

  const sourceUrnById = new Map<string, ReturnType<typeof formatGraphUrn>>();

  for (const lib of [...analyses].sort((a, b) => a.sourceId.localeCompare(b.sourceId))) {
    const sourceUrn = formatGraphUrn({
      scope: 'knowledge',
      kind: 'BenchmarkSource',
      slug: lib.slug,
      version,
    });
    sourceUrnById.set(lib.sourceId, sourceUrn);

    const node: GraphNode = {
      id: sourceUrn,
      scope: 'knowledge',
      kind: 'BenchmarkSource',
      slug: lib.slug,
      version,
      title: lib.name,
      summary: lib.summary,
      status: 'verified',
      sourcePath: `docs/benchmarks/libraries/${lib.slug}.md`,
      sha256: hashContent(`${lib.sourceId}:${lib.commitSha}:${lib.license.spdxId}`),
      tags: [
        lib.category,
        lib.license.spdxId,
        lib.redistributable ? 'redistributable' : 'restricted',
      ],
      metadata: {
        sourceId: lib.sourceId,
        repoOrUrl: lib.repoOrUrl,
        commitSha: lib.commitSha,
        branch: lib.branch,
        license: lib.license.spdxId,
        licenseClassification: lib.license.classification,
        redistributable: lib.redistributable,
        visibility: lib.visibility,
        componentsAnalyzed: lib.redistributable ? lib.components.map((c) => c.canonicalName) : [],
      },
      createdAt: lib.analyzedAt,
      updatedAt: lib.analyzedAt,
    };
    store.upsertNode(node);

    // Library documentation node
    const libDocUrn = formatGraphUrn({
      scope: 'knowledge',
      kind: 'Documentation',
      slug: `benchmark-doc-${lib.slug}`,
      version,
    });
    store.upsertNode({
      id: libDocUrn,
      scope: 'knowledge',
      kind: 'Documentation',
      slug: `benchmark-doc-${lib.slug}`,
      version,
      title: `${lib.name} Benchmark Analysis`,
      summary: `12-dimension Q41 benchmark analysis for ${lib.name}.`,
      status: 'verified',
      sourcePath: `docs/benchmarks/libraries/${lib.slug}.md`,
      tags: ['benchmark-doc', lib.slug],
      createdAt: generatedAt,
      updatedAt: generatedAt,
    });
    store.addEdge({
      source: libDocUrn,
      relation: 'documents',
      target: sourceUrn,
      createdAt: generatedAt,
    });

    // Verification evidence node for license & analysis check
    const evidenceUrn = formatGraphUrn({
      scope: 'knowledge',
      kind: 'VerificationEvidence',
      slug: `evidence-${lib.slug}`,
      version,
    });
    store.upsertNode({
      id: evidenceUrn,
      scope: 'knowledge',
      kind: 'VerificationEvidence',
      slug: `evidence-${lib.slug}`,
      version,
      title: `License & Q41 Verification for ${lib.name}`,
      summary: `License=${lib.license.spdxId} (${lib.license.classification}), commit=${lib.commitSha}.`,
      status: 'verified',
      tags: ['license-audit', 'q41-analysis', lib.slug],
      metadata: {
        commitSha: lib.commitSha,
        spdxId: lib.license.spdxId,
        redistributable: lib.redistributable,
      },
      createdAt: generatedAt,
      updatedAt: generatedAt,
    });
    store.addEdge({
      source: evidenceUrn,
      relation: 'verifies',
      target: sourceUrn,
      createdAt: generatedAt,
    });
  }

  for (const pat of catalog.patterns) {
    const patUrn =
      pat.urn ??
      formatGraphUrn({
        scope: 'knowledge',
        kind: 'KnowledgePattern',
        slug: pat.id,
        version,
      });
    store.upsertNode({
      id: patUrn,
      scope: 'knowledge',
      kind: 'KnowledgePattern',
      slug: pat.id,
      version,
      title: pat.title,
      summary: pat.summary,
      status: pat.verified ? 'verified' : 'stale',
      tags: pat.tags,
      metadata: {
        category: pat.category,
        visibility: pat.visibility,
        sourceIds: pat.sourceIds,
      },
      createdAt: generatedAt,
      updatedAt: generatedAt,
    });
    for (const srcId of pat.sourceIds) {
      const srcUrn = sourceUrnById.get(srcId);
      if (srcUrn) {
        store.addEdge({
          source: patUrn,
          relation: 'derives_from',
          target: srcUrn,
          createdAt: generatedAt,
        });
      }
    }
  }

  for (const anti of catalog.antiPatterns) {
    const antiUrn =
      anti.urn ??
      formatGraphUrn({
        scope: 'knowledge',
        kind: 'AntiPattern',
        slug: anti.id,
        version,
      });
    store.upsertNode({
      id: antiUrn,
      scope: 'knowledge',
      kind: 'AntiPattern',
      slug: anti.id,
      version,
      title: anti.title,
      summary: anti.summary,
      status: anti.verified ? 'verified' : 'stale',
      tags: anti.tags,
      metadata: {
        category: anti.category,
        visibility: anti.visibility,
        sourceIds: anti.sourceIds,
      },
      createdAt: generatedAt,
      updatedAt: generatedAt,
    });
    for (const srcId of anti.sourceIds) {
      const srcUrn = sourceUrnById.get(srcId);
      if (srcUrn) {
        store.addEdge({
          source: antiUrn,
          relation: 'derives_from',
          target: srcUrn,
          createdAt: generatedAt,
        });
      }
    }
  }

  for (const dec of catalog.decisions) {
    const decUrn =
      dec.decisionUrn ??
      formatGraphUrn({
        scope: 'knowledge',
        kind: 'DesignDecision',
        slug: dec.id,
        version,
      });
    store.upsertNode({
      id: decUrn,
      scope: 'knowledge',
      kind: 'DesignDecision',
      slug: dec.id,
      version,
      title: dec.title,
      summary: dec.purpose,
      status: dec.verificationStatus,
      tags: ['benchmark-decision'],
      metadata: {
        chosen: dec.chosen,
        sources: dec.sources ?? [],
      },
      createdAt: dec.decidedAt,
      updatedAt: dec.updatedAt ?? dec.decidedAt,
    });
    for (const [srcId, srcUrn] of sourceUrnById.entries()) {
      if (dec.id.includes(srcId)) {
        store.addEdge({
          source: decUrn,
          relation: 'references',
          target: srcUrn,
          createdAt: generatedAt,
        });
      }
    }
  }

  return store;
}

function renderBenchmarksReadme(
  existingMarkdown: string | null,
  version: string,
  analyses: readonly LibraryAnalysisResult[],
  catalog: KnowledgeCatalog,
  comparisons: CrossComparisonReport,
): string {
  const ossCount = analyses.filter((a) => a.redistributable).length;
  const restrictedCount = analyses.filter((a) => !a.redistributable).length;

  const summaryBlockBody = [
    `- **Knowledge Version**: \`v${version}\``,
    `- **Published Catalog**: [knowledge/v${version}/catalog.json](../../knowledge/v${version}/catalog.json)`,
    `- **Knowledge Graph**: [knowledge/v${version}/knowledge-graph.json](../../knowledge/v${version}/knowledge-graph.json)`,
    `- **Redistributable OSS Sources**: ${ossCount}`,
    `- **Restricted Reference Pointers**: ${restrictedCount} (\`redistributable: false\`, metadata only)`,
    `- **Extracted Patterns / Anti-Patterns / Decisions**: ${catalog.patterns.length} / ${catalog.antiPatterns.length} / ${catalog.decisions.length}`,
    `- **Cross-Compared Core Components**: ${comparisons.coreComponents.join(', ')}`,
  ].join('\n');

  const tableHeader = [
    '| Library | Category | License | Redistributable | Commit / Ref | Core Components | Analysis |',
    '|---|---|---|---|---|---|---|',
  ];
  const tableRows = [...analyses]
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId))
    .map((lib) => {
      const ref =
        lib.commitSha === 'reference-only' ? 'reference-only' : `\`${lib.commitSha.slice(0, 12)}\``;
      const compCount = lib.redistributable
        ? `${lib.components.length}/${comparisons.coreComponents.length}`
        : '0 (restricted)';
      return `| ${lib.name} | ${lib.category} | ${lib.license.spdxId} | ${lib.redistributable ? 'Yes (knowledge only)' : 'No (metadata only)'} | ${ref} | ${compCount} | [Report](libraries/${lib.slug}.md) |`;
    });

  const sourcesBlockBody = [...tableHeader, ...tableRows].join('\n');

  if (existingMarkdown) {
    const updated = updateGuardedBlocks(existingMarkdown, {
      'benchmark-summary': summaryBlockBody,
      'benchmark-sources': sourcesBlockBody,
    });
    if (updated.missingBlockIds.length === 0) {
      return `${updated.markdown.trimEnd()}\n`;
    }
  }

  return [
    '# Design System Studio Benchmarks & Knowledge Catalog',
    '',
    'This directory publishes redistributable, versioned architectural knowledge extracted from open-source UI libraries alongside strict non-redistribution boundaries for proprietary design systems (Q6, Q40-Q46).',
    '',
    '## Snapshot Summary',
    '',
    renderGuardedBlock('benchmark-summary', summaryBlockBody),
    '',
    '## Benchmarked Sources',
    '',
    renderGuardedBlock('benchmark-sources', sourcesBlockBody),
    '',
    '## Key Documents',
    '',
    '- [Cross-Library Comparison Matrix](COMPARISON_MATRIX.md)',
    '- [License & Redistribution Audit](LICENSES.md)',
    '- Individual 12-dimension Q41 reports under `libraries/*.md`',
    '',
  ].join('\n');
}

function renderComparisonMatrixDoc(report: CrossComparisonReport): string {
  const lines: string[] = [
    `# Cross-Library Component Comparison Matrix (v${report.version})`,
    '',
    `Generated at: \`${report.generatedAt}\`  `,
    `Core components (${report.coreComponents.length}): ${report.coreComponents.join(', ')}  `,
    `Q42 axes (${report.axes.length}): ${report.axes.join(', ')}`,
    '',
    '## Purpose-Based Recommendations',
    '',
    '| Purpose Track | Recommended Sources | Rationale |',
    '|---|---|---|',
  ];

  for (const rec of report.overallRecommendations) {
    lines.push(
      `| \`${rec.purpose}\` | ${rec.recommendedSources.join(', ') || 'None'} | ${rec.rationale} |`,
    );
  }

  lines.push('');

  for (const comp of report.comparisons) {
    lines.push(`## ${comp.component}`);
    lines.push('');
    lines.push(
      '| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |',
    );
    lines.push('|---|---|---|---|---|---|---|');
    for (const cell of comp.libraries) {
      const esc = (v: string): string => v.replace(/\|/g, '\\|');
      lines.push(
        `| ${esc(cell.libraryName)} | ${cell.category} | ${cell.supported ? 'Yes' : cell.redistributable ? 'No' : 'Restricted'} | ${esc(cell.axes.apiDesign)} | ${esc(cell.axes.accessibility)} | ${esc(cell.axes.variantArchitecture)} | ${esc(cell.axes.extensibility)} |`,
      );
    }
    lines.push('');
    lines.push('### Axis Highlights');
    lines.push('');
    for (const axis of Q42_COMPARISON_AXES) {
      lines.push(`- **${axis}**: ${comp.axisHighlights[axis]}`);
    }
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

function renderLicensesDoc(version: string, licenses: readonly LicenseInspectionResult[]): string {
  const lines: string[] = [
    `# Benchmark License & Redistribution Audit (v${version})`,
    '',
    'All raw upstream repositories are cloned exclusively inside gitignored `.benchmark-workspace/` for local inspection and are never committed or shipped inside Design System Studio artifacts (Q44).',
    '',
    '| Source | Repository / Reference URL | SPDX | Classification | Redistribution Allowed | License Files Inspected |',
    '|---|---|---|---|---|---|',
  ];

  for (const lic of [...licenses].sort((a, b) => a.sourceId.localeCompare(b.sourceId))) {
    lines.push(
      `| ${lic.name} | ${lic.repoOrUrl} | \`${lic.spdxId}\` | \`${lic.classification}\` | ${lic.redistributionAllowed ? 'Knowledge Only' : 'No (`redistributable: false`)'} | ${lic.licenseFilesFound.join(', ') || 'Metadata pointer only'} |`,
    );
  }

  lines.push('');
  lines.push('## Guard Rules & Non-Redistribution Boundaries');
  lines.push('');
  for (const lic of [...licenses].sort((a, b) => a.sourceId.localeCompare(b.sourceId))) {
    lines.push(`### ${lic.name} (\`${lic.sourceId}\`)`);
    lines.push('');
    lines.push(`- **License**: ${lic.licenseName} (\`${lic.spdxId}\`)`);
    lines.push(`- **Classification**: \`${lic.classification}\``);
    lines.push(`- **Allow Source Code Copy**: \`${String(lic.guardRules.allowSourceCodeCopy)}\``);
    lines.push(
      `- **Allow Asset Redistribution**: \`${String(lic.guardRules.allowAssetRedistribution)}\``,
    );
    lines.push(
      `- **Allow Abstract Knowledge Publication**: \`${String(lic.guardRules.allowAbstractKnowledgePublication)}\``,
    );
    if (lic.copyrightNotice) {
      lines.push(`- **Copyright Notice**: ${lic.copyrightNotice}`);
    }
    for (const note of lic.guardRules.notes) {
      lines.push(`- ${note}`);
    }
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

function renderLibraryDoc(lib: LibraryAnalysisResult, version: string): string {
  const lines: string[] = [
    `# ${lib.name} — Q41 12-Dimension Benchmark Report (v${version})`,
    '',
    `- **Source ID**: \`${lib.sourceId}\``,
    `- **Category**: \`${lib.category}\``,
    `- **Repository / URL**: ${lib.repoOrUrl}`,
    `- **Inspected Commit**: \`${lib.commitSha}\`${lib.branch ? ` (branch \`${lib.branch}\`)` : ''}`,
    `- **License**: ${lib.license.licenseName} (\`${lib.license.spdxId}\`) — \`${lib.license.classification}\``,
    `- **Redistributable**: \`${String(lib.redistributable)}\``,
    `- **Visibility**: \`${lib.visibility}\``,
    '',
    '## Summary',
    '',
    lib.summary,
    '',
    '## 12-Dimension Q41 Analysis',
    '',
  ];

  for (const dimKey of Q41_DIMENSIONS) {
    const dim = lib.dimensions[dimKey];
    lines.push(`### ${dimKey}`);
    lines.push('');
    lines.push(dim.summary);
    if (dim.signals.length > 0) {
      lines.push('');
      lines.push(`- **Signals**: ${dim.signals.map((s) => `\`${s}\``).join(', ')}`);
    }
    if (dim.evidenceFiles.length > 0) {
      lines.push(
        `- **Upstream Evidence Files**: ${dim.evidenceFiles.map((f) => `\`${f}\``).join(', ')}`,
      );
    }
    lines.push('');
  }

  if (lib.redistributable && lib.components.length > 0) {
    lines.push('## Core Component Inventory');
    lines.push('');
    lines.push('| Component | Source Files | Detected Props | ARIA Signals | Keyboard Keys |');
    lines.push('|---|---|---|---|---|');
    for (const comp of lib.components) {
      lines.push(
        `| ${comp.canonicalName} | ${comp.sourceFiles
          .slice(0, 2)
          .map((f) => `\`${f}\``)
          .join(
            ', ',
          )} | ${comp.propsDetected.slice(0, 6).join(', ') || '-'} | ${comp.ariaAttributes.slice(0, 5).join(', ') || '-'} | ${comp.keyboardInteractions.slice(0, 5).join(', ') || '-'} |`,
      );
    }
    lines.push('');
  }

  if (lib.patterns.length > 0) {
    lines.push('## Extracted Knowledge Patterns');
    lines.push('');
    for (const pat of lib.patterns) {
      lines.push(`- **${pat.title}** (\`${pat.id}\`): ${pat.summary}`);
    }
    lines.push('');
  }

  if (lib.decisions.length > 0) {
    lines.push('## Decision Rationale');
    lines.push('');
    for (const dec of lib.decisions) {
      lines.push(`- **${dec.title}** (\`${dec.id}\`): ${dec.chosen}`);
    }
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

function collectFilesRecursive(dirPath: string): string[] {
  if (!existsSync(dirPath)) return [];
  const results: string[] = [];
  const stack: string[] = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        results.push(full);
      }
    }
  }
  return results.sort();
}

function checkRestrictedContentText(location: string, text: string, findings: LeakFinding[]): void {
  for (const rx of RESTRICTED_IMPORT_OR_TOKEN_PATTERNS) {
    const match = rx.exec(text);
    if (match) {
      findings.push({
        severity: 'error',
        code: 'RESTRICTED_CONTENT_COPY',
        location,
        detail: `Detected restricted Toss TDS / LINE source or token snippet "${match[0]}"`,
      });
    }
  }

  const lowerLoc = location.toLowerCase();
  const isRestrictedLibraryDoc =
    lowerLoc.includes('toss-tds') || lowerLoc.includes('line-design-system');
  if (isRestrictedLibraryDoc) {
    if (
      text.includes('## Core Component Inventory') ||
      text.includes('## Extracted Knowledge Patterns') ||
      text.includes('**Upstream Evidence Files**') ||
      text.includes('```') ||
      /-\s*\*\*Redistributable\*\*:\s*`true`/i.test(text)
    ) {
      findings.push({
        severity: 'error',
        code: 'RESTRICTED_CONTENT_COPY',
        location,
        detail: `Restricted reference document "${location}" contains extracted component/pattern/code content.`,
      });
    }
  }

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    if (
      RESTRICTED_TABLE_ROW_SOURCE_REGEX.test(trimmed) &&
      RESTRICTED_TABLE_EXTRACTED_SPEC_REGEX.test(trimmed)
    ) {
      findings.push({
        severity: 'error',
        code: 'RESTRICTED_CONTENT_COPY',
        location,
        detail: `Restricted source (Toss TDS / LINE) row contains extracted implementation details or supported=Yes.`,
      });
      break;
    }
  }
}

export function scanKnowledgeForLeaks(
  targets: {
    directories?: readonly string[];
    catalog?: KnowledgeCatalog;
    graph?: GraphDocument;
    comparisons?: CrossComparisonReport;
    licenses?: readonly LicenseInspectionResult[];
    analyses?: readonly LibraryAnalysisResult[];
    documents?: Readonly<Record<string, string>>;
  },
  options?: { repoRoot?: string },
): LeakScanResult {
  const findings: LeakFinding[] = [];
  let scannedFiles = 0;

  const checkText = (location: string, text: string): void => {
    for (const rx of LOCAL_ABSOLUTE_PATH_PATTERNS) {
      const match = rx.exec(text);
      if (match) {
        findings.push({
          severity: 'error',
          code: 'ABSOLUTE_LOCAL_PATH',
          location,
          detail: `Detected local machine path fragment "${match[0]}"`,
        });
      }
    }
    const wsMatch = WORKSPACE_LEAK_REGEX.exec(text);
    if (wsMatch) {
      findings.push({
        severity: 'error',
        code: 'BENCHMARK_WORKSPACE_LEAK',
        location,
        detail: `Detected raw benchmark workspace reference "${wsMatch[0]}"`,
      });
    }
    const visMatch = NON_PUBLIC_VISIBILITY_REGEX.exec(text);
    if (visMatch) {
      findings.push({
        severity: 'error',
        code: 'NON_PUBLIC_VISIBILITY',
        location,
        detail: `Detected non-public visibility value "${visMatch[1]}" in public export`,
      });
    }
    checkRestrictedContentText(location, text, findings);
  };

  for (const dir of targets.directories ?? []) {
    for (const filePath of collectFilesRecursive(dir)) {
      scannedFiles += 1;
      const relLoc = options?.repoRoot
        ? path.relative(options.repoRoot, filePath).split(path.sep).join('/')
        : path.basename(filePath);
      const content = readFileSync(filePath, 'utf8');
      checkText(relLoc, content);

      if (filePath.endsWith('catalog.json')) {
        try {
          const parsed = JSON.parse(content) as KnowledgeCatalog;
          scanCatalogStructured(parsed, relLoc, findings);
        } catch {
          // Ignore parse errors; covered elsewhere
        }
      }
      if (filePath.endsWith('analyses.json')) {
        try {
          const parsed = JSON.parse(content) as LibraryAnalysisResult[];
          if (Array.isArray(parsed)) {
            scanAnalysesStructured(parsed, relLoc, findings);
          }
        } catch {
          // Ignore parse errors
        }
      }
      if (filePath.endsWith('comparisons.json')) {
        try {
          const parsed = JSON.parse(content) as CrossComparisonReport;
          if (parsed && Array.isArray(parsed.comparisons)) {
            scanComparisonsStructured(parsed, relLoc, findings);
          }
        } catch {
          // Ignore parse errors
        }
      }
      if (filePath.endsWith('licenses.json')) {
        try {
          const parsed = JSON.parse(content) as LicenseInspectionResult[];
          if (Array.isArray(parsed)) {
            scanLicensesStructured(parsed, relLoc, findings);
          }
        } catch {
          // Ignore parse errors
        }
      }
    }
  }

  if (targets.catalog) {
    checkText('catalog(memory)', JSON.stringify(targets.catalog));
    scanCatalogStructured(targets.catalog, 'catalog(memory)', findings);
  }
  if (targets.graph) {
    checkText('graph(memory)', JSON.stringify(targets.graph));
    for (const node of targets.graph.nodes) {
      const vis = node.metadata?.['visibility'];
      if (vis === 'personal' || vis === 'private') {
        findings.push({
          severity: 'error',
          code: 'NON_PUBLIC_VISIBILITY',
          location: `graph:${node.id}`,
          detail: `Graph node "${node.id}" has non-public visibility "${vis}".`,
        });
      }
    }
  }
  if (targets.comparisons) {
    checkText('comparisons(memory)', JSON.stringify(targets.comparisons));
    scanComparisonsStructured(targets.comparisons, 'comparisons(memory)', findings);
  }
  if (targets.licenses) {
    checkText('licenses(memory)', JSON.stringify(targets.licenses));
    scanLicensesStructured(targets.licenses, 'licenses(memory)', findings);
  }
  if (targets.analyses) {
    checkText('analyses(memory)', JSON.stringify(targets.analyses));
    scanAnalysesStructured(targets.analyses, 'analyses(memory)', findings);
  }
  if (targets.documents) {
    for (const [docLoc, docContent] of Object.entries(targets.documents)) {
      scannedFiles += 1;
      checkText(docLoc, docContent);
    }
  }

  return {
    clean: findings.length === 0,
    scannedFiles,
    findings,
  };
}

function scanComparisonsStructured(
  report: CrossComparisonReport,
  location: string,
  findings: LeakFinding[],
): void {
  for (const comp of report.comparisons) {
    for (const cell of comp.libraries) {
      const isRestricted = !cell.redistributable || RESTRICTED_SOURCE_IDS.has(cell.sourceId);
      if (!isRestricted) continue;

      if (cell.redistributable) {
        findings.push({
          severity: 'error',
          code: 'RESTRICTED_CONTENT_COPY',
          location: `${location}#${comp.component}.${cell.sourceId}`,
          detail: `Restricted source "${cell.sourceId}" cannot be marked redistributable in comparisons.`,
        });
      }
      if (cell.supported) {
        findings.push({
          severity: 'error',
          code: 'RESTRICTED_CONTENT_COPY',
          location: `${location}#${comp.component}.${cell.sourceId}`,
          detail: `Restricted source "${cell.sourceId}" cannot be marked supported=true in comparisons.`,
        });
      }
      if (cell.evidenceFiles.length > 0) {
        findings.push({
          severity: 'error',
          code: 'RESTRICTED_CONTENT_COPY',
          location: `${location}#${comp.component}.${cell.sourceId}`,
          detail: `Restricted source "${cell.sourceId}" must not expose evidenceFiles in comparisons.`,
        });
      }
      for (const [axis, value] of Object.entries(cell.axes)) {
        if (axis === 'usageRules') continue;
        if (!/restricted/i.test(value)) {
          findings.push({
            severity: 'error',
            code: 'RESTRICTED_CONTENT_COPY',
            location: `${location}#${comp.component}.${cell.sourceId}.${axis}`,
            detail: `Restricted source "${cell.sourceId}" comparison axis "${axis}" must remain at restricted reference boundary.`,
          });
        }
      }
    }
  }
}

function scanLicensesStructured(
  licenses: readonly LicenseInspectionResult[],
  location: string,
  findings: LeakFinding[],
): void {
  for (const lic of licenses) {
    if (!RESTRICTED_SOURCE_IDS.has(lic.sourceId)) continue;
    if (
      lic.redistributionAllowed ||
      lic.guardRules.allowAbstractKnowledgePublication ||
      lic.licenseFilesFound.length > 0
    ) {
      findings.push({
        severity: 'error',
        code: 'RESTRICTED_CONTENT_COPY',
        location: `${location}#license:${lic.sourceId}`,
        detail: `Restricted reference "${lic.sourceId}" must remain non-redistributable with no local license/source copies.`,
      });
    }
  }
}

function scanCatalogStructured(
  catalog: KnowledgeCatalog,
  location: string,
  findings: LeakFinding[],
): void {
  const restrictedSourceIds = new Set<string>();
  for (const src of catalog.sources) {
    if (src.visibility !== 'public') {
      findings.push({
        severity: 'error',
        code: 'NON_PUBLIC_VISIBILITY',
        location: `${location}#source:${src.id}`,
        detail: `Source "${src.id}" has visibility "${src.visibility}".`,
      });
    }
    if (!src.redistributable) {
      restrictedSourceIds.add(src.id);
      if (src.componentsAnalyzed.length > 0) {
        findings.push({
          severity: 'error',
          code: 'RESTRICTED_CONTENT_COPY',
          location: `${location}#source:${src.id}`,
          detail: `Restricted source "${src.id}" must not expose extracted component inventories.`,
        });
      }
    }
  }
  for (const pat of [...catalog.patterns, ...catalog.antiPatterns]) {
    if (pat.visibility !== 'public') {
      findings.push({
        severity: 'error',
        code: 'NON_PUBLIC_VISIBILITY',
        location: `${location}#pattern:${pat.id}`,
        detail: `Pattern "${pat.id}" has visibility "${pat.visibility}".`,
      });
    }
    for (const sid of pat.sourceIds) {
      if (restrictedSourceIds.has(sid)) {
        findings.push({
          severity: 'error',
          code: 'RESTRICTED_CONTENT_COPY',
          location: `${location}#pattern:${pat.id}`,
          detail: `Pattern "${pat.id}" derives directly from restricted source "${sid}".`,
        });
      }
    }
  }
}

function scanAnalysesStructured(
  analyses: readonly LibraryAnalysisResult[],
  location: string,
  findings: LeakFinding[],
): void {
  for (const lib of analyses) {
    if (lib.visibility !== 'public') {
      findings.push({
        severity: 'error',
        code: 'NON_PUBLIC_VISIBILITY',
        location: `${location}#${lib.sourceId}`,
        detail: `Analysis "${lib.sourceId}" has non-public visibility "${lib.visibility}".`,
      });
    }
    if (!lib.redistributable) {
      if (lib.components.length > 0 || lib.patterns.length > 0 || lib.antiPatterns.length > 0) {
        findings.push({
          severity: 'error',
          code: 'RESTRICTED_CONTENT_COPY',
          location: `${location}#${lib.sourceId}`,
          detail: `Restricted source "${lib.sourceId}" contains extracted components or patterns.`,
        });
      }
      for (const dim of Object.values(lib.dimensions)) {
        if (dim.evidenceFiles.length > 0) {
          findings.push({
            severity: 'error',
            code: 'RESTRICTED_CONTENT_COPY',
            location: `${location}#${lib.sourceId}.${dim.dimension}`,
            detail: `Restricted source "${lib.sourceId}" references local evidence files.`,
          });
        }
      }
    }
  }
}

export function publishKnowledgeBundle(options: PublishKnowledgeOptions): PublishedKnowledgeBundle {
  const version = (options.version ?? '1.0.0').replace(/^v/i, '');
  const generatedAt = (options.now ?? (() => new Date().toISOString()))();
  const repoRoot = path.resolve(options.repoRoot);

  const catalog = buildKnowledgeCatalog(options.analyses, {
    version,
    generatedAt,
  });
  const graphStore = buildKnowledgeGraphStore(options.analyses, catalog, {
    version,
    generatedAt,
  });
  const graph = graphStore.getScopeGraph('knowledge');

  const versionDir = path.join(repoRoot, 'knowledge', `v${version}`);
  const docsDir = path.join(repoRoot, 'docs', 'benchmarks');
  const librariesDir = path.join(docsDir, 'libraries');

  // Render ALL JSON & Markdown payloads in memory BEFORE creating directories or writing any file
  const catalogJson = `${JSON.stringify(catalog, null, 2)}\n`;
  const graphJson = `${JSON.stringify(graph, null, 2)}\n`;
  const comparisonsJson = `${JSON.stringify(options.comparisons, null, 2)}\n`;
  const licensesJson = `${JSON.stringify(options.licenses, null, 2)}\n`;
  const analysesJson = `${JSON.stringify(options.analyses, null, 2)}\n`;

  const readmePath = path.join(docsDir, 'README.md');
  const existingReadme = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : null;
  const readmeMd = renderBenchmarksReadme(
    existingReadme,
    version,
    options.analyses,
    catalog,
    options.comparisons,
  );
  const matrixMd = renderComparisonMatrixDoc(options.comparisons);
  const licensesMd = renderLicensesDoc(version, options.licenses);

  const sortedAnalyses = [...options.analyses].sort((a, b) => a.slug.localeCompare(b.slug));
  const libraryDocs = sortedAnalyses.map((lib) => {
    const absPath = path.join(librariesDir, `${lib.slug}.md`);
    return {
      absPath,
      relPath: path.relative(repoRoot, absPath).split(path.sep).join('/'),
      content: renderLibraryDoc(lib, version),
    };
  });

  const inMemoryDocuments: Record<string, string> = {
    [`knowledge/v${version}/catalog.json`]: catalogJson,
    [`knowledge/v${version}/knowledge-graph.json`]: graphJson,
    [`knowledge/v${version}/comparisons.json`]: comparisonsJson,
    [`knowledge/v${version}/licenses.json`]: licensesJson,
    [`knowledge/v${version}/analyses.json`]: analysesJson,
    'docs/benchmarks/README.md': readmeMd,
    'docs/benchmarks/COMPARISON_MATRIX.md': matrixMd,
    'docs/benchmarks/LICENSES.md': licensesMd,
  };
  for (const doc of libraryDocs) {
    inMemoryDocuments[doc.relPath] = doc.content;
  }

  // Pre-write fail-closed in-memory leak verification across ALL payloads and rendered docs
  const preCheck = scanKnowledgeForLeaks({
    catalog,
    graph,
    comparisons: options.comparisons,
    licenses: options.licenses,
    analyses: options.analyses,
    documents: inMemoryDocuments,
  });
  if (!preCheck.clean && (options.throwOnLeak ?? true)) {
    throw new Error(
      `Export Leak Scanner blocked publish before writing (${preCheck.findings.length} finding(s)): ${preCheck.findings.map((f) => `${f.code}@${f.location}: ${f.detail}`).join('; ')}`,
    );
  }

  mkdirSync(versionDir, { recursive: true });
  mkdirSync(librariesDir, { recursive: true });

  const writtenFiles: string[] = [];
  const track = (absPath: string): void => {
    writtenFiles.push(path.relative(repoRoot, absPath).split(path.sep).join('/'));
  };

  const catalogPath = path.join(versionDir, 'catalog.json');
  writeFileSync(catalogPath, catalogJson, 'utf8');
  track(catalogPath);

  const graphPath = path.join(versionDir, 'knowledge-graph.json');
  writeFileSync(graphPath, graphJson, 'utf8');
  track(graphPath);

  const comparisonsPath = path.join(versionDir, 'comparisons.json');
  writeFileSync(comparisonsPath, comparisonsJson, 'utf8');
  track(comparisonsPath);

  const licensesPath = path.join(versionDir, 'licenses.json');
  writeFileSync(licensesPath, licensesJson, 'utf8');
  track(licensesPath);

  const analysesPath = path.join(versionDir, 'analyses.json');
  writeFileSync(analysesPath, analysesJson, 'utf8');
  track(analysesPath);

  writeFileSync(readmePath, readmeMd, 'utf8');
  track(readmePath);

  const matrixPath = path.join(docsDir, 'COMPARISON_MATRIX.md');
  writeFileSync(matrixPath, matrixMd, 'utf8');
  track(matrixPath);

  const licensesDocPath = path.join(docsDir, 'LICENSES.md');
  writeFileSync(licensesDocPath, licensesMd, 'utf8');
  track(licensesDocPath);

  for (const doc of libraryDocs) {
    writeFileSync(doc.absPath, doc.content, 'utf8');
    track(doc.absPath);
  }

  // Post-write full disk leak scan over knowledge/v<version> and docs/benchmarks
  const leakScan = scanKnowledgeForLeaks(
    {
      directories: [versionDir, docsDir],
      catalog,
      graph,
      comparisons: options.comparisons,
      licenses: options.licenses,
      analyses: options.analyses,
    },
    { repoRoot },
  );

  if (!leakScan.clean && (options.throwOnLeak ?? true)) {
    throw new Error(
      `Export Leak Scanner detected ${leakScan.findings.length} violation(s) after publish: ${leakScan.findings.map((f) => `${f.code}@${f.location}: ${f.detail}`).join('; ')}`,
    );
  }

  return {
    version,
    catalog,
    graph,
    comparisons: options.comparisons,
    licenses: [...options.licenses],
    writtenFiles: writtenFiles.sort(),
    leakScan,
  };
}

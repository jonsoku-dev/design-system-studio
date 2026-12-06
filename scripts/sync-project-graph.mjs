#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatGraphUrn,
  hashContent,
  loadInterviewBaseline,
  parseGuardedDocument,
  renderGuardedBlock,
  TripleGraphStore,
  updateGuardedBlocks,
} from '../packages/core-graph/dist/index.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const interviewDir = path.join(rootDir, 'docs', 'interview');
const packagesDir = path.join(rootDir, 'packages');
const graphOutputPath = path.join(rootDir, 'graph', 'project-graph.json');
const coverageOutputPath = path.join(rootDir, 'docs', 'coverage', 'COVERAGE_MATRIX.md');
const isCheckMode = process.argv.includes('--check');

/**
 * Coverage mapping for P01-P06 and Q01-Q67 grounded in real workspace artifacts.
 * @typedef {{ status: 'verified' | 'partial' | 'planned'; milestone: string; code: string[]; docs: string[]; tests: string[]; evidence: string[]; gap: string }} CoverageEntry
 */

/** @type {Record<string, CoverageEntry>} */
const POLICY_COVERAGE = {
  P01: {
    status: 'partial',
    milestone: 'M1 / M4 / M6',
    code: [
      'packages/core-graph/src/graph-store.ts',
      'packages/core-graph/src/change-detector.ts',
      'packages/core-graph/src/impact-engine.ts',
      'packages/core-graph/src/consistency-checker.ts',
      'scripts/sync-project-graph.mjs',
    ],
    docs: ['docs/interview/README.md#p01', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/change-and-impact.test.ts',
      'packages/core-graph/tests/consistency-and-query.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    gap: 'Core Graph SSOT & sync/check verified in M1; live Studio/Figma watchers planned in M4/M6.',
  },
  P02: {
    status: 'planned',
    milestone: 'M5',
    code: ['packages/self-improvement/src/index.ts'],
    docs: ['docs/interview/README.md#p02'],
    tests: [],
    evidence: [],
    gap: 'Self-improvement loop, isolated experiment runner, and approval workflow planned in M5.',
  },
  P03: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/interview-sync.ts', 'scripts/sync-project-graph.mjs'],
    docs: ['docs/interview/README.md#p03', 'docs/interview/graph.json'],
    tests: ['packages/core-graph/tests/interview-sync.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'None for M1 baseline immutability & SHA-256 verification.',
  },
  P04: {
    status: 'partial',
    milestone: 'M1 / M5 / M7',
    code: ['packages/core-graph/src/interview-sync.ts'],
    docs: ['docs/interview/README.md#p04'],
    tests: ['packages/core-graph/tests/interview-sync.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'Policy rule tracked in Graph SSOT; automated Orca runtime/model verification audit planned in M5/M7.',
  },
  P05: {
    status: 'partial',
    milestone: 'M1 / M5 / M7',
    code: ['packages/core-graph/src/interview-sync.ts'],
    docs: ['docs/interview/README.md#p05'],
    tests: ['packages/core-graph/tests/interview-sync.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'Policy rule tracked in Graph SSOT; automated dev-runtime gate planned in M5/M7.',
  },
  P06: {
    status: 'partial',
    milestone: 'M1 / M5 / M7',
    code: ['packages/core-graph/src/interview-sync.ts'],
    docs: ['docs/interview/README.md#p06'],
    tests: ['packages/core-graph/tests/interview-sync.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'Policy rule tracked in Graph SSOT; context-isolated independent review harness planned in M5/M7.',
  },
};

/** @type {Record<string, CoverageEntry>} */
const DECISION_COVERAGE_OVERRIDES = {
  Q25: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/inheritance.ts'],
    docs: ['docs/interview/round-2.md#q25', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/ssot-inheritance-failure.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'Core inheritance/pinning/selective-update engine verified in M1; Studio UI integration planned in M6.',
  },
  Q28: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/ssot-merge.ts'],
    docs: ['docs/interview/round-2.md#q28', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/ssot-inheritance-failure.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'SSOT merge & property ownership verified in M1; Figma Flow transport adapter planned in M4.',
  },
  Q32: {
    status: 'partial',
    milestone: 'M1 / M3',
    code: ['packages/core-graph/src/contracts.ts', 'packages/core-graph/src/query-engine.ts'],
    docs: ['docs/interview/round-3.md#q32', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/consistency-and-query.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'DecisionRationale contract and rationale queries implemented in M1; generator rationale authoring in M3.',
  },
  Q43: {
    status: 'partial',
    milestone: 'M1 / M2',
    code: ['packages/core-graph/src/contracts.ts', 'packages/core-graph/src/graph-store.ts'],
    docs: ['docs/interview/round-3.md#q43', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/contracts-and-store.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'KnowledgeGraph store & KnowledgeCatalog contracts ready in M1; benchmark population in M2.',
  },
  Q46: {
    status: 'partial',
    milestone: 'M1 / M2',
    code: ['packages/core-graph/src/inheritance.ts', 'packages/core-graph/src/change-detector.ts'],
    docs: ['docs/interview/round-3.md#q46', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/ssot-inheritance-failure.test.ts',
      'packages/core-graph/tests/change-and-impact.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    gap: 'Version pinning and external library change detection verified in M1; benchmark repo diffing in M2.',
  },
  Q50: {
    status: 'partial',
    milestone: 'M1 / M3 / M5',
    code: ['packages/core-graph/src/failure-store.ts'],
    docs: ['docs/interview/round-3.md#q50', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/ssot-inheritance-failure.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'Personal-preference vs general-defect separation implemented in M1; design critique loop hook in M3/M5.',
  },
  Q51: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/contracts.ts', 'packages/core-graph/src/graph-store.ts'],
    docs: ['docs/interview/round-4.md#q51', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/contracts-and-store.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'None for M1 triple-graph URN & cross-link foundation.',
  },
  Q52: {
    status: 'verified',
    milestone: 'M1',
    code: [
      'packages/core-graph/src/contracts.ts',
      'packages/core-graph/src/graph-store.ts',
      'scripts/sync-project-graph.mjs',
    ],
    docs: ['docs/interview/round-4.md#q52', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/contracts-and-store.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'All 26 entity kinds & 12 edge relations modeled; deeper AST symbol extraction planned for later milestones.',
  },
  Q53: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/change-detector.ts'],
    docs: ['docs/interview/round-4.md#q53', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/change-and-impact.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'Multi-channel change tracking & offline snapshot reconciliation verified in M1; live watchers in M4/M6.',
  },
  Q54: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/impact-engine.ts'],
    docs: ['docs/interview/round-4.md#q54', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/change-and-impact.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'Direct/indirect impact propagation, stale invalidation, and minimal retest computation verified in M1.',
  },
  Q55: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/consistency-checker.ts', 'scripts/sync-project-graph.mjs'],
    docs: ['docs/interview/round-4.md#q55', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/consistency-and-query.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'Mismatch detection, release gate verdict, and guarded auto-block preservation verified in M1.',
  },
  Q56: {
    status: 'partial',
    milestone: 'M1 / M6',
    code: ['packages/core-graph/src/query-engine.ts'],
    docs: ['docs/interview/round-4.md#q56', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/consistency-and-query.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'Graph Explorer summary backend & Korean/English NL queries verified in M1; visual Studio UI planned in M6.',
  },
  Q65: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/failure-store.ts'],
    docs: ['docs/interview/round-4.md#q65', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/ssot-inheritance-failure.test.ts'],
    evidence: ['graph/project-graph.json'],
    gap: 'FailureRecord Graph SSOT linkage, similarity lookup, and retry re-evaluation verified in M1.',
  },
};

const MILESTONE_BY_DECISION = {
  M2: ['Q06', 'Q40', 'Q41', 'Q42', 'Q44', 'Q45'],
  M3: [
    'Q01', 'Q02', 'Q03', 'Q04', 'Q05', 'Q07', 'Q10', 'Q11', 'Q12', 'Q13',
    'Q14', 'Q15', 'Q16', 'Q17', 'Q18', 'Q19', 'Q20', 'Q21', 'Q29', 'Q30',
    'Q31', 'Q33', 'Q34', 'Q35', 'Q36', 'Q37', 'Q38', 'Q39', 'Q47', 'Q48',
    'Q49',
  ],
  M4: ['Q09', 'Q26', 'Q27'],
  M5: ['Q08', 'Q57', 'Q58', 'Q59', 'Q60', 'Q61', 'Q62', 'Q63', 'Q64', 'Q66', 'Q67'],
  M6: ['Q22', 'Q23', 'Q24'],
};

const PACKAGE_BY_MILESTONE = {
  M2: 'packages/benchmark-pipeline/src/index.ts',
  M3: 'packages/design-intelligence/src/index.ts',
  M4: 'packages/integrations/src/index.ts',
  M5: 'packages/self-improvement/src/index.ts',
  M6: 'packages/studio-app/src/index.ts',
  M7: 'packages/plugin-packager/src/index.ts',
};

/** @param {string} decisionId @param {string} questionLocation @returns {CoverageEntry} */
function getDecisionCoverage(decisionId, questionLocation) {
  if (DECISION_COVERAGE_OVERRIDES[decisionId]) {
    return DECISION_COVERAGE_OVERRIDES[decisionId];
  }
  let milestone = 'M7';
  for (const [m, ids] of Object.entries(MILESTONE_BY_DECISION)) {
    if (ids.includes(decisionId)) {
      milestone = m;
      break;
    }
  }
  const stubPath = PACKAGE_BY_MILESTONE[milestone] ?? 'packages/plugin-packager/src/index.ts';
  return {
    status: 'planned',
    milestone,
    code: [stubPath],
    docs: [questionLocation],
    tests: [],
    evidence: [],
    gap: `Planned for ${milestone} (${path.dirname(path.dirname(stubPath))}).`,
  };
}

/** @param {string} dir @returns {string[]} */
function walkFiles(dir) {
  if (!existsSync(dir)) return [];
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir).sort()) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      out.push(...walkFiles(full));
    } else if (stat.isFile()) {
      out.push(full);
    }
  }
  return out;
}

/** @param {string} filePath */
function relPosix(filePath) {
  return path.relative(rootDir, filePath).split(path.sep).join('/');
}

/**
 * Build deterministic TripleGraphStore and coverage matrix auto-blocks.
 */
function buildProjectGraphAndCoverage() {
  const baseline = loadInterviewBaseline(interviewDir, {
    repoRelativePrefix: 'docs/interview',
  });

  if (!baseline.verification.valid) {
    throw new Error(
      `Interview baseline SHA-256 verification failed! Mismatched: [${baseline.verification.mismatchedFiles.join(', ')}], Missing: [${baseline.verification.missingFiles.join(', ')}]`,
    );
  }

  const store = new TripleGraphStore({
    version: '1.0.0',
    scopeVersions: {
      project: '1.0.0',
      knowledge: '1.0.0',
      'design-system': '1.0.0',
    },
  });

  const interviewDate = baseline.snapshot.date || '2026-12-06';
  store.setScopeMetadata('project', {
    generatedAt: interviewDate,
    sourceDigests: baseline.snapshot.files,
  });

  // 1. Import interview nodes & edges (updating verified status where M1 coverage proves them)
  for (const node of baseline.nodes) {
    const interviewId = node.slug;
    const cov =
      node.kind === 'PolicyRule'
        ? POLICY_COVERAGE[interviewId]
        : node.kind === 'DesignDecision'
          ? getDecisionCoverage(
              interviewId,
              String(node.metadata?.['questionLocation'] ?? node.sourcePath ?? ''),
            )
          : undefined;
    const status =
      cov?.status === 'verified'
        ? 'verified'
        : node.kind === 'UserDirective' || node.kind === 'InterviewRound'
          ? 'verified'
          : 'unknown';

    store.upsertNode({
      ...node,
      status,
      metadata: {
        ...node.metadata,
        ...(cov ? { coverageStatus: cov.status, milestone: cov.milestone, gap: cov.gap } : {}),
      },
    });
  }
  store.addEdges(baseline.edges);

  // 2. Discover workspace packages, source modules, and test files
  const packageDirs = readdirSync(packagesDir)
    .sort()
    .map((name) => path.join(packagesDir, name))
    .filter((p) => statSync(p).isDirectory() && existsSync(path.join(p, 'package.json')));

  /** @type {Array<{ name: string; relDir: string; srcFiles: string[]; testFiles: string[]; deps: string[] }>} */
  const workspacePackages = [];
  /** @type {Map<string, import('../packages/core-graph/dist/index.js').GraphUrn>} */
  const filePathToUrn = new Map();

  for (const pkgDir of packageDirs) {
    const pkgJson = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    const pkgName = pkgJson.name;
    const pkgSlug = path.basename(pkgDir);
    const localDeps = Object.keys(pkgJson.dependencies ?? {})
      .filter((d) => d.startsWith('@dss/'))
      .sort();

    const pkgUrn = formatGraphUrn({
      scope: 'project',
      kind: 'Module',
      slug: `packages/${pkgSlug}`,
      version: pkgJson.version || '1.0.0',
    });

    store.upsertNode({
      id: pkgUrn,
      scope: 'project',
      kind: 'Module',
      slug: `packages/${pkgSlug}`,
      version: pkgJson.version || '1.0.0',
      title: pkgName,
      summary: `Workspace package ${pkgName}`,
      status: pkgSlug === 'core-graph' ? 'verified' : 'unknown',
      sourcePath: relPosix(path.join(pkgDir, 'package.json')),
      sha256: hashContent(readFileSync(path.join(pkgDir, 'package.json'))),
      tags: ['workspace-package', pkgSlug],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    });

    const srcFiles = walkFiles(path.join(pkgDir, 'src')).filter((f) => f.endsWith('.ts'));
    const testFiles = walkFiles(path.join(pkgDir, 'tests')).filter((f) => f.endsWith('.test.ts'));

    for (const srcFile of srcFiles) {
      const rel = relPosix(srcFile);
      const urn = formatGraphUrn({
        scope: 'project',
        kind: 'Module',
        slug: rel,
        version: pkgJson.version || '1.0.0',
      });
      filePathToUrn.set(rel, urn);
      store.upsertNode({
        id: urn,
        scope: 'project',
        kind: 'Module',
        slug: rel,
        version: pkgJson.version || '1.0.0',
        title: path.basename(rel),
        summary: `Source module in ${pkgName}`,
        status: pkgSlug === 'core-graph' ? 'verified' : 'unknown',
        sourcePath: rel,
        sha256: hashContent(readFileSync(srcFile)),
        tags: ['source-module', pkgSlug],
        createdAt: interviewDate,
        updatedAt: interviewDate,
      });
      store.addEdge({ source: urn, relation: 'depends_on', target: pkgUrn, createdAt: interviewDate });
    }

    for (const testFile of testFiles) {
      const rel = relPosix(testFile);
      const urn = formatGraphUrn({
        scope: 'project',
        kind: 'TestCase',
        slug: rel,
        version: pkgJson.version || '1.0.0',
      });
      filePathToUrn.set(rel, urn);
      store.upsertNode({
        id: urn,
        scope: 'project',
        kind: 'TestCase',
        slug: rel,
        version: pkgJson.version || '1.0.0',
        title: path.basename(rel),
        summary: `Vitest test suite in ${pkgName}`,
        status: 'verified',
        sourcePath: rel,
        sha256: hashContent(readFileSync(testFile)),
        tags: ['vitest', pkgSlug],
        createdAt: interviewDate,
        updatedAt: interviewDate,
      });
      store.addEdge({ source: urn, relation: 'tests', target: pkgUrn, createdAt: interviewDate });
    }

    workspacePackages.push({
      name: pkgName,
      relDir: relPosix(pkgDir),
      srcFiles: srcFiles.map(relPosix),
      testFiles: testFiles.map(relPosix),
      deps: localDeps,
    });
  }

  // Wire inter-package dependencies
  for (const pkg of workspacePackages) {
    const pkgSlug = path.basename(pkg.relDir);
    const srcUrn = formatGraphUrn({
      scope: 'project',
      kind: 'Module',
      slug: `packages/${pkgSlug}`,
      version: '1.0.0',
    });
    for (const dep of pkg.deps) {
      const depSlug = dep.replace(/^@dss\//, '');
      const depUrn = formatGraphUrn({
        scope: 'project',
        kind: 'Module',
        slug: `packages/${depSlug}`,
        version: '1.0.0',
      });
      if (store.hasNode(depUrn)) {
        store.addEdge({ source: srcUrn, relation: 'depends_on', target: depUrn, createdAt: interviewDate });
      }
    }
  }

  // Add sync script module & coverage doc node & verification evidence node
  const syncScriptRel = 'scripts/sync-project-graph.mjs';
  const syncScriptUrn = formatGraphUrn({
    scope: 'project',
    kind: 'Module',
    slug: syncScriptRel,
    version: '1.0.0',
  });
  filePathToUrn.set(syncScriptRel, syncScriptUrn);
  store.upsertNode({
    id: syncScriptUrn,
    scope: 'project',
    kind: 'Module',
    slug: syncScriptRel,
    version: '1.0.0',
    title: 'sync-project-graph.mjs',
    summary: 'Synchronizes interview baseline, workspace modules, project graph JSON, and coverage matrix.',
    status: 'verified',
    sourcePath: syncScriptRel,
    sha256: hashContent(readFileSync(path.join(rootDir, syncScriptRel))),
    tags: ['script', 'graph-sync'],
    createdAt: interviewDate,
    updatedAt: interviewDate,
  });

  const coverageDocUrn = formatGraphUrn({
    scope: 'project',
    kind: 'Documentation',
    slug: 'docs/coverage/COVERAGE_MATRIX.md',
    version: '1.0.0',
  });
  store.upsertNode({
    id: coverageDocUrn,
    scope: 'project',
    kind: 'Documentation',
    slug: 'docs/coverage/COVERAGE_MATRIX.md',
    version: '1.0.0',
    title: 'Interview Coverage Matrix',
    summary: 'Traceability matrix mapping U0-U5, P01-P06, and Q01-Q67 to code, docs, tests, evidence, and gaps.',
    status: 'verified',
    sourcePath: 'docs/coverage/COVERAGE_MATRIX.md',
    tags: ['coverage', 'auto-guarded'],
    createdAt: interviewDate,
    updatedAt: interviewDate,
  });

  const m1EvidenceUrn = formatGraphUrn({
    scope: 'project',
    kind: 'VerificationEvidence',
    slug: 'm1-core-graph-suite',
    version: '1.0.0',
  });
  store.upsertNode({
    id: m1EvidenceUrn,
    scope: 'project',
    kind: 'VerificationEvidence',
    slug: 'm1-core-graph-suite',
    version: '1.0.0',
    title: 'M1 Core Graph Build, Typecheck, Vitest & Graph Check Evidence',
    summary: 'Verified via pnpm run build, pnpm run typecheck, pnpm test, and pnpm run graph:check.',
    status: 'verified',
    sourcePath: 'packages/core-graph/tests/contracts-and-store.test.ts',
    tags: ['evidence', 'm1'],
    createdAt: interviewDate,
    updatedAt: interviewDate,
  });

  // Wire code, tests, docs, and evidence edges to PolicyRules and DesignDecisions
  const linkCoverage = (targetId, cov) => {
    const targetUrn = baseline.idToUrn[targetId];
    if (!targetUrn) return;
    store.addEdge({ source: coverageDocUrn, relation: 'documents', target: targetUrn, createdAt: interviewDate });
    for (const codePath of cov.code) {
      const codeUrn = filePathToUrn.get(codePath);
      if (codeUrn) {
        store.addEdge({ source: codeUrn, relation: 'implements', target: targetUrn, createdAt: interviewDate });
      }
    }
    for (const testPath of cov.tests) {
      const testUrn = filePathToUrn.get(testPath);
      if (testUrn) {
        store.addEdge({ source: testUrn, relation: 'tests', target: targetUrn, createdAt: interviewDate });
      }
    }
    if (cov.status === 'verified') {
      store.addEdge({ source: m1EvidenceUrn, relation: 'verifies', target: targetUrn, createdAt: interviewDate });
    }
  };

  for (const policy of baseline.policies) {
    const cov = POLICY_COVERAGE[policy.id];
    if (cov) linkCoverage(policy.id, cov);
  }
  for (const decision of baseline.decisions) {
    const qLoc = `docs/interview/${decision.questionLink}`;
    const cov = getDecisionCoverage(decision.id, qLoc);
    linkCoverage(decision.id, cov);
  }

  // 3. Build guarded auto-blocks for docs/coverage/COVERAGE_MATRIX.md
  const counts = { verified: 0, partial: 0, planned: 0 };
  const decisionRows = baseline.decisions
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((d) => {
      const qLoc = `docs/interview/${d.questionLink}`;
      const cov = getDecisionCoverage(d.id, qLoc);
      counts[cov.status] += 1;
      const codeCell = cov.code.length > 0 ? cov.code.map((c) => `\`${c}\``).join(', ') : '-';
      const docsCell = cov.docs.length > 0 ? cov.docs.map((doc) => `\`${doc}\``).join(', ') : '-';
      const testsCell = cov.tests.length > 0 ? cov.tests.map((t) => `\`${t}\``).join(', ') : '-';
      const evidenceCell = cov.evidence.length > 0 ? cov.evidence.map((e) => `\`${e}\``).join(', ') : '-';
      return `| ${d.id} | R${d.round} | ${d.topic} | \`${cov.status}\` | ${cov.milestone} | ${codeCell} | ${docsCell} | ${testsCell} | ${evidenceCell} | ${cov.gap} |`;
    });

  const policyRows = baseline.policies
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => {
      const cov = POLICY_COVERAGE[p.id];
      const codeCell = cov.code.map((c) => `\`${c}\``).join(', ');
      const docsCell = cov.docs.map((doc) => `\`${doc}\``).join(', ');
      const testsCell = cov.tests.length > 0 ? cov.tests.map((t) => `\`${t}\``).join(', ') : '-';
      const evidenceCell = cov.evidence.length > 0 ? cov.evidence.map((e) => `\`${e}\``).join(', ') : '-';
      return `| ${p.id} | ${p.title} | \`${cov.status}\` | ${cov.milestone} | ${codeCell} | ${docsCell} | ${testsCell} | ${evidenceCell} | ${cov.gap} |`;
    });

  const userRows = baseline.userDirectives
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((u) => {
      const urn = baseline.idToUrn[u.id] ?? '-';
      return `| ${u.id} | ${u.title} | \`verified\` | \`docs/interview/users.md#${u.id.toLowerCase()}\` | \`${urn}\` | \`packages/core-graph/tests/interview-sync.test.ts\` | Immutable user directive verified via SHA-256 baseline. |`;
    });

  const moduleRows = workspacePackages.map((pkg) => {
    const deps = pkg.deps.length > 0 ? pkg.deps.map((d) => `\`${d}\``).join(', ') : 'none';
    return `| \`${pkg.name}\` | \`${pkg.relDir}\` | ${pkg.srcFiles.length} | ${pkg.testFiles.length} | ${deps} |`;
  });

  const summaryBlock = [
    '| Metric | Value |',
    '| --- | --- |',
    `| Interview Baseline Date | ${interviewDate} |`,
    `| Interview SHA-256 Integrity | \`verified\` (${baseline.verification.files.length} files matched, 0 drift) |`,
    `| User Directives (U0-U5) | ${baseline.userDirectives.length} verified |`,
    `| Policy Rules (P01-P06) | ${baseline.policies.length} tracked |`,
    `| Decisions (Q01-Q67) | ${baseline.decisions.length} total (\`${counts.verified}\` verified, \`${counts.partial}\` partial, \`${counts.planned}\` planned) |`,
    `| Workspace Packages | ${workspacePackages.length} |`,
    `| Project Graph Nodes / Edges | ${store.listNodes({ scope: 'project' }).length} nodes / ${store.listEdges({ scope: 'project' }).length} edges |`,
  ].join('\n');

  const userDirectivesBlock = [
    '| ID | Directive | Status | Source | Graph URN | Verification | Notes / Gaps |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...userRows,
  ].join('\n');

  const policyRulesBlock = [
    '| ID | Policy | Status | Milestone | Linked Code | Linked Docs | Tests | Evidence | Explicit Gaps |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...policyRows,
  ].join('\n');

  const decisionsBlock = [
    '| ID | Round | Topic | Status | Milestone | Linked Code | Linked Docs | Tests | Evidence | Explicit Gaps |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...decisionRows,
  ].join('\n');

  const workspaceModulesBlock = [
    '| Package | Directory | Source Files | Test Files | Local Dependencies |',
    '| --- | --- | --- | --- | --- |',
    ...moduleRows,
  ].join('\n');

  const autoBlocks = {
    summary: summaryBlock,
    'user-directives': userDirectivesBlock,
    'policy-rules': policyRulesBlock,
    decisions: decisionsBlock,
    'workspace-modules': workspaceModulesBlock,
  };

  return {
    baseline,
    store,
    graphJson: store.serialize(),
    autoBlocks,
  };
}

/** @param {Record<string, string>} autoBlocks */
function renderDefaultCoverageMatrix(autoBlocks) {
  return [
    '# Design System Studio — Coverage Matrix (Graph SSOT)',
    '',
    'This document maps the immutable interview baseline (`docs/interview/*`: U0–U5, P01–P06, Q01–Q67) to implemented code, documentation, tests, verification evidence, and explicit remaining gaps.',
    '',
    'Human-written notes outside `<!-- dss:auto:start:... -->` blocks are preserved verbatim by `pnpm run graph:sync`.',
    '',
    '## Summary',
    '',
    renderGuardedBlock('summary', autoBlocks['summary']),
    '',
    '## User Directives (U0–U5)',
    '',
    renderGuardedBlock('user-directives', autoBlocks['user-directives']),
    '',
    '## Policy Rules (P01–P06)',
    '',
    renderGuardedBlock('policy-rules', autoBlocks['policy-rules']),
    '',
    '## Adopted Decisions (Q01–Q67)',
    '',
    renderGuardedBlock('decisions', autoBlocks['decisions']),
    '',
    '## Workspace Packages',
    '',
    renderGuardedBlock('workspace-modules', autoBlocks['workspace-modules']),
    '',
  ].join('\n');
}

/**
 * Verify all file references inside the project graph exist on disk.
 * @param {TripleGraphStore} store
 * @returns {string[]}
 */
function findBrokenFileReferences(store) {
  /** @type {string[]} */
  const broken = [];
  for (const node of store.listNodes()) {
    if (!node.sourcePath) continue;
    const cleanPath = node.sourcePath.split('#')[0];
    if (!cleanPath) continue;
    const fullPath = path.join(rootDir, cleanPath);
    if (!existsSync(fullPath)) {
      broken.push(`${node.id} -> ${cleanPath}`);
    }
  }
  return broken;
}

const { baseline, store, graphJson, autoBlocks } = buildProjectGraphAndCoverage();

if (isCheckMode) {
  /** @type {string[]} */
  const failures = [];

  if (!baseline.verification.valid) {
    failures.push('Interview SHA-256 verification failed.');
  }

  if (!existsSync(graphOutputPath)) {
    failures.push(`Missing ${relPosix(graphOutputPath)}. Run "pnpm run graph:sync".`);
  } else {
    const existingGraph = readFileSync(graphOutputPath, 'utf8');
    if (existingGraph !== graphJson) {
      failures.push(`${relPosix(graphOutputPath)} is out of sync. Run "pnpm run graph:sync".`);
    }
  }

  if (!existsSync(coverageOutputPath)) {
    failures.push(`Missing ${relPosix(coverageOutputPath)}. Run "pnpm run graph:sync".`);
  } else {
    const existingCoverage = readFileSync(coverageOutputPath, 'utf8');
    const parsed = parseGuardedDocument(existingCoverage);
    const byId = new Map(parsed.autoBlocks.map((b) => [b.id, b.content]));
    for (const [blockId, expectedContent] of Object.entries(autoBlocks)) {
      const actualContent = byId.get(blockId);
      if (actualContent === undefined) {
        failures.push(`Missing guarded auto-block "${blockId}" in ${relPosix(coverageOutputPath)}.`);
      } else if (actualContent.trim() !== expectedContent.trim()) {
        failures.push(`Guarded auto-block "${blockId}" in ${relPosix(coverageOutputPath)} is out of sync. Run "pnpm run graph:sync".`);
      }
    }
  }

  const brokenRefs = findBrokenFileReferences(store);
  if (brokenRefs.length > 0) {
    failures.push(`Broken file references in project graph:\n  - ${brokenRefs.join('\n  - ')}`);
  }

  if (failures.length > 0) {
    console.error('[graph:check] FAILED:');
    for (const msg of failures) {
      console.error(`  * ${msg}`);
    }
    process.exit(1);
  }

  console.log(
    `[graph:check] OK — interview SHA-256 verified (${baseline.verification.files.length} files), ${store.listNodes().length} nodes, ${store.listEdges().length} edges, 0 broken file references.`,
  );
  process.exit(0);
}

// Sync mode: write graph/project-graph.json and update/create docs/coverage/COVERAGE_MATRIX.md
mkdirSync(path.dirname(graphOutputPath), { recursive: true });
writeFileSync(graphOutputPath, graphJson, 'utf8');

mkdirSync(path.dirname(coverageOutputPath), { recursive: true });
if (existsSync(coverageOutputPath)) {
  const existing = readFileSync(coverageOutputPath, 'utf8');
  const updated = updateGuardedBlocks(existing, autoBlocks);
  if (updated.missingBlockIds.length === 0) {
    writeFileSync(coverageOutputPath, updated.markdown, 'utf8');
  } else {
    writeFileSync(coverageOutputPath, renderDefaultCoverageMatrix(autoBlocks), 'utf8');
  }
} else {
  writeFileSync(coverageOutputPath, renderDefaultCoverageMatrix(autoBlocks), 'utf8');
}

const brokenAfterSync = findBrokenFileReferences(store);
if (brokenAfterSync.length > 0) {
  console.error('[graph:sync] ERROR: broken file references detected:', brokenAfterSync);
  process.exit(1);
}

console.log(
  `[graph:sync] Wrote ${relPosix(graphOutputPath)} (${store.listNodes().length} nodes, ${store.listEdges().length} edges) and ${relPosix(coverageOutputPath)}.`,
);

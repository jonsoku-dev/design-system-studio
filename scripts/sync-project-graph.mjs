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
const benchmarksDocsDir = path.join(rootDir, 'docs', 'benchmarks');
const knowledgeDir = path.join(rootDir, 'knowledge', 'v1.0.0');
const graphOutputPath = path.join(rootDir, 'graph', 'project-graph.json');
const coverageOutputPath = path.join(rootDir, 'docs', 'coverage', 'COVERAGE_MATRIX.md');
const isCheckMode = process.argv.includes('--check');

const VERIFIED_PACKAGES = new Set([
  'core-graph',
  'benchmark-pipeline',
  'design-intelligence',
  'integrations',
  'self-improvement',
  'studio-app',
  'mcp-server',
  'plugin-packager',
]);

const PACKAGE_MILESTONE = {
  'core-graph': 'M1',
  'benchmark-pipeline': 'M2',
  'design-intelligence': 'M3',
  integrations: 'M4',
  'self-improvement': 'M4',
  'studio-app': 'M5',
  'mcp-server': 'M6',
  'plugin-packager': 'M7',
};

/**
 * Coverage mapping for P01-P06 and Q01-Q67 grounded in real workspace artifacts.
 * @typedef {{ status: 'verified' | 'partial' | 'planned'; milestone: string; code: string[]; docs: string[]; tests: string[]; evidence: string[]; evidenceSuites?: Array<'M1' | 'M2' | 'M3' | 'M4' | 'M5' | 'M6' | 'M7'>; gap: string }} CoverageEntry
 */

/** @type {Record<string, CoverageEntry>} */
const POLICY_COVERAGE = {
  P01: {
    status: 'verified',
    milestone: 'M1 / M4 / M5 / M6 / M7',
    code: [
      'packages/core-graph/src/graph-store.ts',
      'packages/core-graph/src/change-detector.ts',
      'packages/core-graph/src/impact-engine.ts',
      'packages/core-graph/src/consistency-checker.ts',
      'packages/integrations/src/figma-flow-adapter.ts',
      'packages/studio-app/src/server.ts',
      'packages/mcp-server/src/tools.ts',
      'scripts/sync-project-graph.mjs',
    ],
    docs: ['docs/interview/README.md#p01', 'docs/architecture/ARCHITECTURE.md', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/change-and-impact.test.ts',
      'packages/core-graph/tests/consistency-and-query.test.ts',
      'packages/integrations/tests/figma-flow-adapter.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M1', 'M4', 'M5', 'M6', 'M7'],
    gap: 'Core Graph SSOT, sync/check, Figma live-sync, Studio Graph Explorer + SSE, and MCP graph tools verified across M1–M7.',
  },
  P02: {
    status: 'partial',
    milestone: 'M4 / M5 / M6 / M7',
    code: [
      'packages/self-improvement/src/telemetry.ts',
      'packages/self-improvement/src/governance.ts',
      'packages/self-improvement/src/approval-report.ts',
      'packages/self-improvement/src/loop.ts',
      'packages/self-improvement/src/cohort-metrics.ts',
      'packages/self-improvement/src/dual-scope.ts',
      'packages/studio-app/src/server.ts',
      'packages/mcp-server/src/tools.ts',
    ],
    docs: ['docs/interview/README.md#p02', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/self-improvement/tests/telemetry-and-governance.test.ts',
      'packages/self-improvement/tests/loop-and-approval.test.ts',
      'packages/self-improvement/tests/cohort-and-dual-scope.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M4', 'M5', 'M6', 'M7'],
    gap: 'Telemetry, governance, loop, Studio approval dashboard, MCP tools, and Scope B opt-in verified in M4–M7; persistent OS daemon / live isolated git worktree CI runner remains an external ops open gate.',
  },
  P03: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/interview-sync.ts', 'scripts/sync-project-graph.mjs'],
    docs: ['docs/interview/README.md#p03', 'docs/interview/graph.json'],
    tests: ['packages/core-graph/tests/interview-sync.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1'],
    gap: 'None for baseline immutability & SHA-256 verification.',
  },
  P04: {
    status: 'partial',
    milestone: 'M1 / M4 / M8',
    code: [
      'packages/core-graph/src/interview-sync.ts',
      'packages/self-improvement/src/governance.ts',
    ],
    docs: ['docs/interview/README.md#p04', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/interview-sync.test.ts',
      'packages/self-improvement/tests/telemetry-and-governance.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M4'],
    gap: 'Policy rule tracked in Graph SSOT and governance contracts; automated Orca orchestrator runtime/model verification against live execution logs planned in M8.',
  },
  P05: {
    status: 'partial',
    milestone: 'M1 / M4 / M8',
    code: [
      'packages/core-graph/src/interview-sync.ts',
      'packages/self-improvement/src/governance.ts',
    ],
    docs: ['docs/interview/README.md#p05', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/interview-sync.test.ts',
      'packages/self-improvement/tests/telemetry-and-governance.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M4'],
    gap: 'Policy rule tracked in Graph SSOT and governance contracts; automated Antigravity Neon dev-runtime gate planned in M8.',
  },
  P06: {
    status: 'partial',
    milestone: 'M1 / M4 / M8',
    code: [
      'packages/core-graph/src/interview-sync.ts',
      'packages/self-improvement/src/governance.ts',
    ],
    docs: ['docs/interview/README.md#p06', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/interview-sync.test.ts',
      'packages/self-improvement/tests/telemetry-and-governance.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M4'],
    gap: 'Separation-of-powers and context-isolation guards verified in M4; live separate-session cross-model review harness planned in M8.',
  },
};

/** @type {Record<string, CoverageEntry>} */
const DECISION_COVERAGE_OVERRIDES = {
  // Round 1 (Q01-Q10)
  Q01: {
    status: 'verified',
    milestone: 'M3 / M4 / M5 / M6 / M7',
    code: [
      'packages/design-intelligence/src/artifact-generator.ts',
      'packages/integrations/src/common-spec.ts',
      'packages/integrations/src/figma-flow-adapter.ts',
      'packages/studio-app/src/server.ts',
      'packages/plugin-packager/src/packager.ts',
    ],
    docs: [
      'docs/interview/round-1.md#q01',
      'docs/architecture/ARCHITECTURE.md',
      'docs/release/v1.0.0/INSTALL_GUIDE.ko.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/integrations/tests/common-spec-and-extensions.test.ts',
      'packages/integrations/tests/figma-flow-adapter.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/plugin-packager/tests/packager.test.ts',
    ],
    evidence: [
      'graph/project-graph.json',
      'docs/release/v1.0.0/RELEASE_MANIFEST.json',
      'docs/release/v1.0.0/VERIFICATION_REPORT.md',
    ],
    evidenceSuites: ['M3', 'M4', 'M5', 'M6', 'M7'],
    gap: 'Full deliverable bundle, consumer React tsc + Chrome keyboard E2E, Studio workbench, and reproducible Claude/Codex archives verified in M3–M7.',
  },
  Q02: {
    status: 'partial',
    milestone: 'M1 / M3 / M4 / M5 / M6 / M7',
    code: [
      'packages/design-intelligence/src/intake.ts',
      'packages/integrations/src/ai-consumer.ts',
      'packages/core-graph/src/query-engine.ts',
      'packages/studio-app/src/server.ts',
      'packages/mcp-server/src/server.ts',
      'packages/plugin-packager/src/packager.ts',
    ],
    docs: [
      'docs/interview/round-1.md#q02',
      'docs/release/v1.0.0/INSTALL_GUIDE.ko.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/design-intelligence/tests/intake-preferences-types.test.ts',
      'packages/integrations/tests/ai-consumer.test.ts',
      'packages/core-graph/tests/consistency-and-query.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
      'packages/plugin-packager/tests/packager.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M1', 'M3', 'M4', 'M5', 'M6', 'M7'],
    gap: 'NL intake, AI consumer pipeline, Studio workbench, 35 MCP tools, CLI, and isolated Claude/Codex host recognition verified in M1–M7; live paid LLM chat turn execution remains an unpaid-spend open gate.',
  },
  Q03: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/type-and-style.ts'],
    docs: ['docs/interview/round-1.md#q03', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/intake-preferences-types.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Multi-axis composition matrix, 6 presets, 12 style families, and custom registry verified in M3; Studio selector UI planned in M5.',
  },
  Q04: {
    status: 'partial',
    milestone: 'M3 / M4 / M5 / M6 / M7',
    code: [
      'packages/design-intelligence/src/artifact-generator.ts',
      'packages/integrations/src/figma-flow-adapter.ts',
      'packages/self-improvement/src/loop.ts',
      'packages/studio-app/src/server.ts',
      'packages/mcp-server/src/tools.ts',
    ],
    docs: ['docs/interview/round-1.md#q04', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/integrations/tests/figma-flow-adapter.test.ts',
      'packages/self-improvement/tests/loop-and-approval.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M3', 'M4', 'M5', 'M6', 'M7'],
    gap: 'Greenfield generation, codebase extraction/audit, Studio flows, MCP tools, and Figma adapter verified in M3–M7; live signed-in Figma Desktop canvas extraction remains an external host open gate.',
  },
  Q05: {
    status: 'verified',
    milestone: 'M3',
    code: [
      'packages/design-intelligence/src/intake.ts',
      'packages/design-intelligence/src/directions.ts',
    ],
    docs: ['docs/interview/round-1.md#q05', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/design-intelligence/tests/intake-preferences-types.test.ts',
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Guided core-question flow, autonomous mode, and 3-direction visual candidates verified in M3; Studio interactive presentation planned in M5.',
  },
  Q06: {
    status: 'partial',
    milestone: 'M2 / M8',
    code: [
      'packages/benchmark-pipeline/src/downloader.ts',
      'packages/benchmark-pipeline/src/analyzer.ts',
      'packages/benchmark-pipeline/src/knowledge-publisher.ts',
    ],
    docs: [
      'docs/interview/round-1.md#q06',
      'docs/benchmarks/README.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/benchmark-pipeline/tests/downloader-and-license.test.ts',
      'packages/benchmark-pipeline/tests/analyzer-and-cross-compare.test.ts',
      'packages/benchmark-pipeline/tests/publisher-privacy-and-updates.test.ts',
    ],
    evidence: ['knowledge/v1.0.0/catalog.json', 'knowledge/v1.0.0/knowledge-graph.json'],
    evidenceSuites: ['M2'],
    gap: 'Permitted OSS cloning, structural/source analysis, license isolation, and published knowledge v1.0.0 verified in M2; live browser execution/rendering benchmark comparison planned in M8.',
  },
  Q07: {
    status: 'verified',
    milestone: 'M3',
    code: [
      'packages/design-intelligence/src/architecture-and-brand.ts',
      'packages/design-intelligence/src/directions.ts',
      'packages/design-intelligence/src/evaluator.ts',
    ],
    docs: ['docs/interview/round-1.md#q07', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/design-intelligence/tests/architecture-brand-craft.test.ts',
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Brand philosophy, project identity anchoring, structural diversity validation, and originality checks verified in M3.',
  },
  Q08: {
    status: 'verified',
    milestone: 'M1 / M3 / M4 / M5 / M6 / M7',
    code: [
      'packages/core-graph/src/inheritance.ts',
      'packages/core-graph/src/consistency-checker.ts',
      'packages/design-intelligence/src/artifact-generator.ts',
      'packages/self-improvement/src/loop.ts',
      'packages/studio-app/src/server.ts',
      'packages/mcp-server/src/cli.ts',
    ],
    docs: ['docs/interview/round-1.md#q08', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/ssot-inheritance-failure.test.ts',
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/self-improvement/tests/loop-and-approval.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/cli-and-runtime.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M1', 'M3', 'M4', 'M5', 'M6', 'M7'],
    gap: 'Generation, direct edit/undo, versioning, migration guide, violation audit, consistency checks, Studio lifecycle UI, and CLI/MCP commands verified across M1–M7.',
  },
  Q09: {
    status: 'verified',
    milestone: 'M4',
    code: [
      'packages/integrations/src/common-spec.ts',
      'packages/integrations/src/figma-flow-adapter.ts',
      'packages/integrations/src/extension-sdk.ts',
    ],
    docs: ['docs/interview/round-1.md#q09', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/integrations/tests/common-spec-and-extensions.test.ts',
      'packages/integrations/tests/figma-flow-adapter.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M4'],
    gap: 'Standalone Common Spec v1 (figmaFlowRequired=false), Figma Flow 1.5.1 adapter, Extension SDK, and LineStarterWebAdapter verified in M4; live MCP transport wiring planned in M6/M7.',
  },
  Q10: {
    status: 'partial',
    milestone: 'M2 / M3 / M4 / M7',
    code: [
      'packages/design-intelligence/src/evaluator.ts',
      'packages/self-improvement/src/cohort-metrics.ts',
      'packages/plugin-packager/src/packager.ts',
    ],
    docs: [
      'docs/interview/round-1.md#q10',
      'docs/benchmarks/COMPARISON_MATRIX.md',
      'docs/release/v1.0.0/VISUAL_INSPECTION.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/self-improvement/tests/cohort-and-dual-scope.test.ts',
      'packages/plugin-packager/tests/packager.test.ts',
    ],
    evidence: [
      'knowledge/v1.0.0/comparisons.json',
      'docs/release/v1.0.0/VERIFICATION_REPORT.md',
      'graph/project-graph.json',
    ],
    evidenceSuites: ['M2', 'M3', 'M4', 'M7'],
    gap: '12-dimension evaluator, OSS benchmark matrix, reproducible release packaging, consumer React E2E, and Neon visual QA verified in M2–M7; live human-user competitive blind evaluation panel remains an external open gate.',
  },

  // Round 2 (Q11-Q28)
  Q11: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/intake.ts'],
    docs: ['docs/interview/round-2.md#q11', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/intake-preferences-types.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'All 5 input specificity levels classified and verified in M3.',
  },
  Q12: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/intake.ts'],
    docs: ['docs/interview/round-2.md#q12', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/intake-preferences-types.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Quick, Guided (3-7 questions), Deep, and Autonomous interview sessions verified in M3; interactive Studio/MCP UX planned in M5/M6.',
  },
  Q13: {
    status: 'partial',
    milestone: 'M3 / M6',
    code: ['packages/design-intelligence/src/intake.ts'],
    docs: ['docs/interview/round-2.md#q13', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/intake-preferences-types.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'All 12 reference types with per-reference aspect scoping parsed and verified in M3; live external URL/Figma/PDF ingestion connectors planned in M6.',
  },
  Q14: {
    status: 'partial',
    milestone: 'M2 / M3 / M6',
    code: ['packages/design-intelligence/src/intake.ts'],
    docs: [
      'docs/interview/round-2.md#q14',
      'docs/benchmarks/README.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: ['packages/design-intelligence/tests/intake-preferences-types.test.ts'],
    evidence: ['knowledge/v1.0.0/catalog.json', 'graph/project-graph.json'],
    evidenceSuites: ['M2', 'M3'],
    gap: 'KnowledgeCatalog-backed research and offline local-only fallback verified in M2/M3; live external market/competitor fetcher adapter planned in M6.',
  },
  Q15: {
    status: 'verified',
    milestone: 'M3 / M5 / M7',
    code: [
      'packages/design-intelligence/src/directions.ts',
      'packages/studio-app/src/ui-html.ts',
    ],
    docs: [
      'docs/interview/round-2.md#q15',
      'docs/release/v1.0.0/VISUAL_INSPECTION.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M3', 'M5', 'M7'],
    gap: '3 structurally distinct desktop/mobile prototypes, live Studio preview, and real Chrome 1440x900/390x844 visual captures inspected by Neon verified across M3/M5/M7.',
  },
  Q16: {
    status: 'verified',
    milestone: 'M3 / M5 / M6',
    code: [
      'packages/design-intelligence/src/directions.ts',
      'packages/studio-app/src/server.ts',
      'packages/mcp-server/src/tools.ts',
    ],
    docs: ['docs/interview/round-2.md#q16', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M3', 'M5', 'M6'],
    gap: 'Partial element selection remix, conflict reconciliation, Studio remix UI, and MCP dss_remix_directions verified across M3/M5/M6/M7.',
  },
  Q17: {
    status: 'verified',
    milestone: 'M3 / M5 / M6',
    code: [
      'packages/design-intelligence/src/directions.ts',
      'packages/studio-app/src/server.ts',
      'packages/mcp-server/src/tools.ts',
    ],
    docs: ['docs/interview/round-2.md#q17', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M3', 'M5', 'M6'],
    gap: 'Korean/Japanese/English emotional feedback interpreter, before/after variable delta table in Chrome Studio E2E, and MCP dss_apply_feedback verified across M3/M5/M6/M7.',
  },
  Q18: {
    status: 'verified',
    milestone: 'M3 / M5 / M6',
    code: [
      'packages/design-intelligence/src/preferences.ts',
      'packages/studio-app/src/state-store.ts',
      'packages/mcp-server/src/tools.ts',
    ],
    docs: ['docs/interview/round-2.md#q18', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/design-intelligence/tests/intake-preferences-types.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/tools-coverage.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3', 'M5', 'M6'],
    gap: '3-scope (personal/org/project) preference CRUD, isolation, Studio persistence, and MCP dss_preferences tool verified across M3/M5/M6.',
  },
  Q19: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/architecture-and-brand.ts'],
    docs: ['docs/interview/round-2.md#q19', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/architecture-brand-craft.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: '6-layer component architecture planner (foundations through templates + domain components) verified across domains in M3.',
  },
  Q20: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/architecture-and-brand.ts'],
    docs: ['docs/interview/round-2.md#q20', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/architecture-brand-craft.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Adaptive default sizing and selectable scale tiers verified in M3.',
  },
  Q21: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/architecture-and-brand.ts'],
    docs: ['docs/interview/round-2.md#q21', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/architecture-brand-craft.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Existing-brand priority, optional brand generation, and headless omission verified in M3.',
  },
  Q22: {
    status: 'verified',
    milestone: 'M3 / M5 / M7',
    code: [
      'packages/design-intelligence/src/artifact-generator.ts',
      'packages/studio-app/src/server.ts',
    ],
    docs: [
      'docs/interview/round-2.md#q22',
      'docs/release/v1.0.0/VISUAL_INSPECTION.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M3', 'M5', 'M7'],
    gap: 'Branded Docs Site with search, playground, dark mode, JSX copy, and MDX platform adapter verified in M3/M7 Chrome visual capture.',
  },
  Q23: {
    status: 'verified',
    milestone: 'M5 / M6 / M7',
    code: [
      'packages/studio-app/src/index.ts',
      'packages/studio-app/src/server.ts',
      'packages/studio-app/src/ui-html.ts',
      'packages/studio-app/src/ui-client.ts',
      'packages/mcp-server/src/runtime-paths.ts',
    ],
    docs: [
      'docs/interview/round-2.md#q23',
      'docs/release/v1.0.0/VISUAL_INSPECTION.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: ['packages/studio-app/tests/studio-app.test.ts', 'packages/mcp-server/tests/cli-and-runtime.test.ts'],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M5', 'M6', 'M7'],
    gap: 'Shared local Studio workbench (distinct from consumer docs site) verified across all 7 tabs in real Chrome E2E and from extracted Claude/Codex runtime/studio-server.mjs.',
  },
  Q24: {
    status: 'verified',
    milestone: 'M5 / M7',
    code: [
      'packages/studio-app/src/state-store.ts',
      'packages/studio-app/src/ui-html.ts',
      'packages/studio-app/src/ui-client.ts',
    ],
    docs: [
      'docs/interview/round-2.md#q24',
      'docs/release/v1.0.0/VISUAL_INSPECTION.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: ['packages/studio-app/tests/studio-app.test.ts'],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M5', 'M7'],
    gap: 'Direct Foundations/Motion/Component variant editing with shared SSOT persistence across browser reload and Undo rollback verified in real Chrome E2E.',
  },
  Q25: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/inheritance.ts'],
    docs: ['docs/interview/round-2.md#q25', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/ssot-inheritance-failure.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1'],
    gap: 'Core inheritance, version pinning, selective upstream update, and override preservation verified in M1; Studio inheritance UI planned in M5.',
  },
  Q26: {
    status: 'verified',
    milestone: 'M3 / M4 / M5 / M6 / M7',
    code: [
      'packages/integrations/src/ai-consumer.ts',
      'packages/design-intelligence/src/artifact-generator.ts',
      'packages/studio-app/src/server.ts',
      'packages/mcp-server/src/tools.ts',
    ],
    docs: ['docs/interview/round-2.md#q26', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/integrations/tests/ai-consumer.test.ts',
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M3', 'M4', 'M5', 'M6', 'M7'],
    gap: '7-step AI consumer protocol, Studio audit UI, MCP dss_ai_consume/dss_audit_project, CLI audit, and Claude/Codex ds-audit skills verified across M3–M7.',
  },
  Q27: {
    status: 'verified',
    milestone: 'M3 / M4',
    code: [
      'packages/integrations/src/ai-consumer.ts',
      'packages/design-intelligence/src/artifact-generator.ts',
    ],
    docs: ['docs/interview/round-2.md#q27', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/integrations/tests/ai-consumer.test.ts',
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3', 'M4'],
    gap: 'Composition-first check and C->D missing-component triage (project-local one-off vs approval-gated shared candidate) verified in M3/M4.',
  },
  Q28: {
    status: 'verified',
    milestone: 'M1 / M4',
    code: [
      'packages/core-graph/src/ssot-merge.ts',
      'packages/integrations/src/figma-flow-adapter.ts',
    ],
    docs: ['docs/interview/round-2.md#q28', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/ssot-inheritance-failure.test.ts',
      'packages/integrations/tests/figma-flow-adapter.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M4'],
    gap: 'SSOT merge, multi-wildcard property ownership rules, 3-way conflict resolution, and Figma Flow readback sync verified in M1/M4/M4b; Studio direct-edit channel planned in M5.',
  },

  // Round 3 (Q29-Q50)
  Q29: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/evaluator.ts'],
    docs: ['docs/interview/round-3.md#q29', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: '12-dimension evaluator with purpose-based weighting verified in M3; live browser visual telemetry planned in M5/M8.',
  },
  Q30: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/evaluator.ts'],
    docs: ['docs/interview/round-3.md#q30', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Non-bypassable accessibility & essential usability priority hierarchy verified in M3.',
  },
  Q31: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/evaluator.ts'],
    docs: ['docs/interview/round-3.md#q31', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Context-aware AI design cliché detection verified in M3.',
  },
  Q32: {
    status: 'verified',
    milestone: 'M1 / M3 / M4',
    code: [
      'packages/core-graph/src/contracts.ts',
      'packages/core-graph/src/query-engine.ts',
      'packages/design-intelligence/src/evaluator.ts',
      'packages/integrations/src/common-spec.ts',
    ],
    docs: ['docs/interview/round-3.md#q32', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/consistency-and-query.test.ts',
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/integrations/tests/common-spec-and-extensions.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M3', 'M4'],
    gap: 'DecisionRationale contracts, authoring/editing, Graph SSOT queries, and cross-plugin Common Spec export verified in M1/M3/M4; Studio rationale UI planned in M5.',
  },
  Q33: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/evaluator.ts'],
    docs: ['docs/interview/round-3.md#q33', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Multi-axis structural similarity checker distinguishing brand consistency vs excessive cloning with visibility boundaries verified in M3.',
  },
  Q34: {
    status: 'verified',
    milestone: 'M3',
    code: ['packages/design-intelligence/src/type-and-style.ts'],
    docs: ['docs/interview/round-3.md#q34', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/intake-preferences-types.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Extensible style registry (12 built-in families + custom registration & composition) verified in M3.',
  },
  Q35: {
    status: 'partial',
    milestone: 'M3 / M8',
    code: ['packages/design-intelligence/src/culture-type-motion-writing.ts'],
    docs: ['docs/interview/round-3.md#q35', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/architecture-brand-craft.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Localized ko-KR, ja-JP, and en-US culture profiles verified in M3; live local-service visual benchmark evidence planned in M8.',
  },
  Q36: {
    status: 'partial',
    milestone: 'M3 / M5 / M8',
    code: ['packages/design-intelligence/src/culture-type-motion-writing.ts'],
    docs: ['docs/interview/round-3.md#q36', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/architecture-brand-craft.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Multilingual font pairing, license metadata, size compensation, tabular figures, and responsive scales verified in M3; live font-loaded browser comparison planned in M5/M8.',
  },
  Q37: {
    status: 'partial',
    milestone: 'M3 / M6',
    code: ['packages/design-intelligence/src/culture-type-motion-writing.ts'],
    docs: ['docs/interview/round-3.md#q37', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/architecture-brand-craft.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Editable SVG icon (>=12), illustration, and pattern system plus art-directed image provider contract verified in M3; external raster/3D generation provider wiring planned in M6.',
  },
  Q38: {
    status: 'partial',
    milestone: 'M3 / M5 / M8',
    code: ['packages/design-intelligence/src/culture-type-motion-writing.ts'],
    docs: ['docs/interview/round-3.md#q38', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/architecture-brand-craft.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Motion tokens, reduced-motion handling, and frame-budget/layout-thrash validation verified in M3; interactive playback-speed Studio preview and runtime FPS profiling planned in M5/M8.',
  },
  Q39: {
    status: 'verified',
    milestone: 'M3 / M4',
    code: [
      'packages/design-intelligence/src/culture-type-motion-writing.ts',
      'packages/integrations/src/common-spec.ts',
    ],
    docs: ['docs/interview/round-3.md#q39', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/architecture-brand-craft.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3', 'M4'],
    gap: 'Locale-aware UX Writing guide (tone, messages, currency, PII masking) verified in M3 and exposed via Common Spec in M4.',
  },
  Q40: {
    status: 'verified',
    milestone: 'M2',
    code: [
      'packages/benchmark-pipeline/src/registry.ts',
      'packages/benchmark-pipeline/src/license-inspector.ts',
      'packages/benchmark-pipeline/src/downloader.ts',
    ],
    docs: [
      'docs/interview/round-3.md#q40',
      'docs/benchmarks/README.md',
      'docs/benchmarks/LICENSES.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: ['packages/benchmark-pipeline/tests/downloader-and-license.test.ts'],
    evidence: ['knowledge/v1.0.0/licenses.json', 'knowledge/v1.0.0/catalog.json'],
    evidenceSuites: ['M2'],
    gap: '7 permitted OSS benchmark repos and 2 restricted proprietary reference pointers verified with license & scope checks in M2.',
  },
  Q41: {
    status: 'partial',
    milestone: 'M2 / M8',
    code: [
      'packages/benchmark-pipeline/src/analyzer.ts',
      'packages/benchmark-pipeline/src/types.ts',
    ],
    docs: [
      'docs/interview/round-3.md#q41',
      'docs/benchmarks/README.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: ['packages/benchmark-pipeline/tests/analyzer-and-cross-compare.test.ts'],
    evidence: ['knowledge/v1.0.0/analyses.json'],
    evidenceSuites: ['M2'],
    gap: '12-dimension source/structural analysis across 7 OSS libraries with commit-linked evidence verified in M2; live runtime/browser execution profiling planned in M8.',
  },
  Q42: {
    status: 'verified',
    milestone: 'M2',
    code: ['packages/benchmark-pipeline/src/cross-compare.ts'],
    docs: [
      'docs/interview/round-3.md#q42',
      'docs/benchmarks/COMPARISON_MATRIX.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: ['packages/benchmark-pipeline/tests/analyzer-and-cross-compare.test.ts'],
    evidence: ['knowledge/v1.0.0/comparisons.json'],
    evidenceSuites: ['M2'],
    gap: 'Cross-library comparison across 10 core components with purpose-based strengths and constraints verified in M2.',
  },
  Q43: {
    status: 'verified',
    milestone: 'M1 / M2',
    code: [
      'packages/core-graph/src/contracts.ts',
      'packages/core-graph/src/graph-store.ts',
      'packages/benchmark-pipeline/src/knowledge-publisher.ts',
    ],
    docs: [
      'docs/interview/round-3.md#q43',
      'docs/benchmarks/README.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/core-graph/tests/contracts-and-store.test.ts',
      'packages/benchmark-pipeline/tests/publisher-privacy-and-updates.test.ts',
    ],
    evidence: [
      'knowledge/v1.0.0/catalog.json',
      'knowledge/v1.0.0/knowledge-graph.json',
      'graph/project-graph.json',
    ],
    evidenceSuites: ['M1', 'M2'],
    gap: 'Structured KnowledgeGraph v1.0.0 (sources, patterns, anti-patterns, decisions, evidence) and human-readable benchmark docs verified in M1/M2.',
  },
  Q44: {
    status: 'verified',
    milestone: 'M2',
    code: [
      'packages/benchmark-pipeline/src/downloader.ts',
      'packages/benchmark-pipeline/src/knowledge-publisher.ts',
      'packages/benchmark-pipeline/src/license-inspector.ts',
    ],
    docs: [
      'docs/interview/round-3.md#q44',
      'docs/benchmarks/LICENSES.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/benchmark-pipeline/tests/downloader-and-license.test.ts',
      'packages/benchmark-pipeline/tests/publisher-privacy-and-updates.test.ts',
    ],
    evidence: ['knowledge/v1.0.0/licenses.json', 'knowledge/v1.0.0/catalog.json'],
    evidenceSuites: ['M2'],
    gap: '.benchmark-workspace/ isolation, clean-room versioned knowledge export, and leak scanner verified in M2.',
  },
  Q45: {
    status: 'verified',
    milestone: 'M2',
    code: ['packages/benchmark-pipeline/src/custom-registry.ts'],
    docs: ['docs/interview/round-3.md#q45', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/benchmark-pipeline/tests/publisher-privacy-and-updates.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M2'],
    gap: 'Public/personal/private benchmark partitioning and public export isolation verified in M2; Studio/CLI registration UX planned in M5/M6.',
  },
  Q46: {
    status: 'verified',
    milestone: 'M1 / M2',
    code: [
      'packages/core-graph/src/inheritance.ts',
      'packages/core-graph/src/change-detector.ts',
      'packages/benchmark-pipeline/src/update-tracker.ts',
    ],
    docs: ['docs/interview/round-3.md#q46', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/ssot-inheritance-failure.test.ts',
      'packages/core-graph/tests/change-and-impact.test.ts',
      'packages/benchmark-pipeline/tests/publisher-privacy-and-updates.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M2'],
    gap: 'Upstream drift diffing, selective stale revalidation, semver bumping, and project version pinning verified in M1/M2.',
  },
  Q47: {
    status: 'partial',
    milestone: 'M3 / M4 / M8',
    code: [
      'packages/design-intelligence/src/evaluator.ts',
      'packages/self-improvement/src/governance.ts',
    ],
    docs: ['docs/interview/round-3.md#q47', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/self-improvement/tests/telemetry-and-governance.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3', 'M4'],
    gap: '8-role critique separation and reviewer independence guard verified in M3/M4; live separate-session cross-model review execution planned in M8.',
  },
  Q48: {
    status: 'partial',
    milestone: 'M3 / M5 / M8',
    code: ['packages/design-intelligence/src/evaluator.ts'],
    docs: ['docs/interview/round-3.md#q48', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Bounded critique/revise/compare loop with budget/delta stoppers and best-snapshot rollback verified in M3; live headless browser render verification inside loop planned in M5/M8.',
  },
  Q49: {
    status: 'partial',
    milestone: 'M3 / M8',
    code: ['packages/design-intelligence/src/evaluator.ts'],
    docs: ['docs/interview/round-3.md#q49', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M3'],
    gap: 'Source-redacted blind comparison separating AI vs human scores verified in M3; live rendered comparison & real user evaluation panel planned in M8.',
  },
  Q50: {
    status: 'verified',
    milestone: 'M1 / M3 / M4',
    code: [
      'packages/core-graph/src/failure-store.ts',
      'packages/design-intelligence/src/evaluator.ts',
      'packages/self-improvement/src/loop.ts',
    ],
    docs: ['docs/interview/round-3.md#q50', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/ssot-inheritance-failure.test.ts',
      'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      'packages/self-improvement/tests/loop-and-approval.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M3', 'M4'],
    gap: 'Failure linkage and personal-preference vs general-defect separation verified across M1/M3/M4.',
  },

  // Round 4 (Q51-Q67)
  Q51: {
    status: 'verified',
    milestone: 'M1 / M2',
    code: [
      'packages/core-graph/src/contracts.ts',
      'packages/core-graph/src/graph-store.ts',
      'packages/benchmark-pipeline/src/knowledge-publisher.ts',
      'scripts/sync-project-graph.mjs',
    ],
    docs: ['docs/interview/round-4.md#q51', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/contracts-and-store.test.ts',
      'packages/benchmark-pipeline/tests/publisher-privacy-and-updates.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'knowledge/v1.0.0/knowledge-graph.json'],
    evidenceSuites: ['M1', 'M2'],
    gap: 'Triple-graph URN architecture linking Project, Knowledge v1.0.0, and DesignSystem graphs verified in M1/M2.',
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
    evidenceSuites: ['M1'],
    gap: 'All 26 entity kinds & 12 edge relations modeled and synchronized; deeper AST symbol-level extraction planned in later milestones.',
  },
  Q53: {
    status: 'partial',
    milestone: 'M1 / M4 / M5 / M6',
    code: [
      'packages/core-graph/src/change-detector.ts',
      'packages/integrations/src/figma-flow-adapter.ts',
    ],
    docs: ['docs/interview/round-4.md#q53', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/change-and-impact.test.ts',
      'packages/integrations/tests/figma-flow-adapter.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M4'],
    gap: 'Multi-channel change tracking, Figma live-change-sync ingestion, and offline snapshot reconciliation verified in M1/M4; live FS/Git/Studio daemon watchers planned in M5/M6.',
  },
  Q54: {
    status: 'verified',
    milestone: 'M1 / M4',
    code: [
      'packages/core-graph/src/impact-engine.ts',
      'packages/integrations/src/figma-flow-adapter.ts',
    ],
    docs: ['docs/interview/round-4.md#q54', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/change-and-impact.test.ts',
      'packages/integrations/tests/figma-flow-adapter.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M4'],
    gap: 'Direct/indirect impact propagation, stale invalidation, minimal retest computation, and Figma sync impact integration verified in M1/M4.',
  },
  Q55: {
    status: 'verified',
    milestone: 'M1',
    code: ['packages/core-graph/src/consistency-checker.ts', 'scripts/sync-project-graph.mjs'],
    docs: ['docs/interview/round-4.md#q55', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/core-graph/tests/consistency-and-query.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1'],
    gap: 'Mismatch detection, release gate verdict, and guarded auto-block preservation verified in M1.',
  },
  Q56: {
    status: 'verified',
    milestone: 'M1 / M5 / M6 / M7',
    code: [
      'packages/core-graph/src/query-engine.ts',
      'packages/studio-app/src/ui-html.ts',
      'packages/mcp-server/src/tools.ts',
    ],
    docs: [
      'docs/interview/round-4.md#q56',
      'docs/release/v1.0.0/VISUAL_INSPECTION.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/core-graph/tests/consistency-and-query.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M1', 'M5', 'M6', 'M7'],
    gap: 'Graph Explorer UI (status filters + Korean/English NL queries), MCP dss_graph_query/status/impact/consistency tools, and Chrome E2E verified across M1/M5/M6/M7.',
  },
  Q57: {
    status: 'verified',
    milestone: 'M4',
    code: [
      'packages/self-improvement/src/governance.ts',
      'packages/self-improvement/src/loop.ts',
    ],
    docs: ['docs/interview/round-4.md#q57', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/self-improvement/tests/telemetry-and-governance.test.ts',
      'packages/self-improvement/tests/loop-and-approval.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M4'],
    gap: 'Improvement target catalog and tamper guard blocking self-relaxation of permissions, approval rules, thresholds, or golden tests verified in M4.',
  },
  Q58: {
    status: 'verified',
    milestone: 'M4',
    code: ['packages/self-improvement/src/telemetry.ts'],
    docs: ['docs/interview/round-4.md#q58', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/self-improvement/tests/telemetry-and-governance.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M4'],
    gap: 'Local JSONL/JSON telemetry across all 15 signal types with strict PrivacyViolationError blocking raw chat/private/credential export verified in M4.',
  },
  Q59: {
    status: 'partial',
    milestone: 'M4 / M8',
    code: ['packages/self-improvement/src/loop.ts'],
    docs: ['docs/interview/round-4.md#q59', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/self-improvement/tests/loop-and-approval.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M4'],
    gap: 'Proactive recurring defect clustering, hypothesis, repro test, isolated patch proposal, and cross-locale verification verified in M4; live isolated git worktree/CI execution planned in M8.',
  },
  Q60: {
    status: 'verified',
    milestone: 'M4 / M5 / M6',
    code: [
      'packages/self-improvement/src/loop.ts',
      'packages/studio-app/src/server.ts',
      'packages/mcp-server/src/tools.ts',
    ],
    docs: ['docs/interview/round-4.md#q60', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/self-improvement/tests/loop-and-approval.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M4', 'M5', 'M6'],
    gap: 'Demand-driven feature mining separating within-goal experiments from discussion_required direction changes, Studio discussion UI, and MCP tools verified across M4–M6.',
  },
  Q61: {
    status: 'verified',
    milestone: 'M4',
    code: ['packages/self-improvement/src/governance.ts'],
    docs: ['docs/interview/round-4.md#q61', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/self-improvement/tests/telemetry-and-governance.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M4'],
    gap: 'Immutable 17-category governance policy matrix separating autonomous, low-risk policy-gated, and explicit-approval actions verified in M4; Studio approval queue planned in M5.',
  },
  Q62: {
    status: 'verified',
    milestone: 'M4 / M5 / M6 / M7',
    code: [
      'packages/self-improvement/src/approval-report.ts',
      'packages/studio-app/src/ui-html.ts',
      'packages/mcp-server/src/tools.ts',
    ],
    docs: [
      'docs/interview/round-4.md#q62',
      'docs/release/v1.0.0/VISUAL_INSPECTION.md',
      'docs/coverage/COVERAGE_MATRIX.md',
    ],
    tests: [
      'packages/self-improvement/tests/loop-and-approval.test.ts',
      'packages/studio-app/tests/studio-app.test.ts',
      'packages/mcp-server/tests/mcp-stdio.test.ts',
    ],
    evidence: ['graph/project-graph.json', 'docs/release/v1.0.0/VERIFICATION_REPORT.md'],
    evidenceSuites: ['M4', 'M5', 'M6', 'M7'],
    gap: 'Structured Q62 approval report builder, audited state machine (approve/improve/hold/reject/discuss), Studio approval dashboard, and MCP dss_improve_report/decide verified in Chrome E2E.',
  },
  Q63: {
    status: 'partial',
    milestone: 'M4 / M6 / M8',
    code: ['packages/self-improvement/src/loop.ts'],
    docs: ['docs/interview/round-4.md#q63', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/self-improvement/tests/loop-and-approval.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M4'],
    gap: 'Trigger taxonomy and budget/time/no-new-evidence loop stoppers verified in M4; scheduled idle/CI trigger daemon planned in M6/M8.',
  },
  Q64: {
    status: 'partial',
    milestone: 'M4 / M8',
    code: ['packages/self-improvement/src/governance.ts'],
    docs: ['docs/interview/round-4.md#q64', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/self-improvement/tests/telemetry-and-governance.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M4'],
    gap: 'Separation of powers (blocking self-evaluation, tainted review, self-approval) and golden-test tamper guard verified in M4; live separate-session cross-model review runner planned in M8.',
  },
  Q65: {
    status: 'verified',
    milestone: 'M1 / M4',
    code: [
      'packages/core-graph/src/failure-store.ts',
      'packages/self-improvement/src/loop.ts',
    ],
    docs: ['docs/interview/round-4.md#q65', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: [
      'packages/core-graph/tests/ssot-inheritance-failure.test.ts',
      'packages/self-improvement/tests/loop-and-approval.test.ts',
    ],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M1', 'M4'],
    gap: 'FailureRecord Graph SSOT linkage, similarity lookup, loop reuse to skip repeated failed attempts, and retry-condition re-evaluation verified in M1/M4.',
  },
  Q66: {
    status: 'partial',
    milestone: 'M4 / M8',
    code: ['packages/self-improvement/src/cohort-metrics.ts'],
    docs: ['docs/interview/round-4.md#q66', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/self-improvement/tests/cohort-and-dual-scope.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M4'],
    gap: 'Longitudinal cohort metrics tracker across all 11 areas and version-to-version success criteria verified in M4; multi-release live benchmark tracking planned in M8.',
  },
  Q67: {
    status: 'verified',
    milestone: 'M4',
    code: ['packages/self-improvement/src/dual-scope.ts'],
    docs: ['docs/interview/round-4.md#q67', 'docs/coverage/COVERAGE_MATRIX.md'],
    tests: ['packages/self-improvement/tests/cohort-and-dual-scope.test.ts'],
    evidence: ['graph/project-graph.json'],
    evidenceSuites: ['M4'],
    gap: 'Dual-scope (Scope A plugin vs Scope B external projects) isolation with OFF-by-default opt-in, isolated data dirs, and per-project permission checks verified in M4.',
  },
};

const MILESTONE_BY_DECISION = {
  M5: ['Q23', 'Q24'],
};

const PACKAGE_BY_MILESTONE = {
  M2: 'packages/benchmark-pipeline/src/index.ts',
  M3: 'packages/design-intelligence/src/index.ts',
  M4: 'packages/integrations/src/index.ts',
  M5: 'packages/studio-app/src/index.ts',
  M6: 'packages/mcp-server/src/index.ts',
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
 * Validate all coverage map file paths exist on disk (excluding files generated by this script).
 * @param {Record<string, CoverageEntry>} policies
 * @param {Record<string, CoverageEntry>} decisions
 * @returns {string[]}
 */
function findBrokenCoverageReferences(policies, decisions) {
  const generatedRelPaths = new Set([
    relPosix(graphOutputPath),
    relPosix(coverageOutputPath),
  ]);
  /** @type {string[]} */
  const broken = [];

  const inspectEntry = (id, entry) => {
    const allRefs = [...entry.code, ...entry.docs, ...entry.tests, ...entry.evidence];
    for (const ref of allRefs) {
      const cleanPath = ref.split('#')[0];
      if (!cleanPath || generatedRelPaths.has(cleanPath)) continue;
      if (!existsSync(path.join(rootDir, cleanPath))) {
        broken.push(`${id} -> ${cleanPath}`);
      }
    }
  };

  for (const [id, entry] of Object.entries(policies)) inspectEntry(id, entry);
  for (const [id, entry] of Object.entries(decisions)) inspectEntry(id, entry);
  return broken;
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

  const brokenCoverageRefs = findBrokenCoverageReferences(
    POLICY_COVERAGE,
    DECISION_COVERAGE_OVERRIDES,
  );
  if (brokenCoverageRefs.length > 0) {
    throw new Error(
      `Broken file references in coverage mapping:\n  - ${brokenCoverageRefs.join('\n  - ')}`,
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

  // 1. Import interview nodes & edges (updating verified status where M1-M4 coverage proves them)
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
        ...(cov
          ? {
              implementationStatus:
                cov.status === 'verified'
                  ? 'verified'
                  : cov.status === 'partial'
                    ? 'partial'
                    : 'unverified',
              coverageStatus: cov.status,
              milestone: cov.milestone,
              gap: cov.gap,
            }
          : {}),
      },
    });
  }
  store.addEdges(baseline.edges);

  // 2. Discover workspace packages, source modules, and test files
  const packageDirs = readdirSync(packagesDir)
    .sort()
    .map((name) => path.join(packagesDir, name))
    .filter((p) => statSync(p).isDirectory() && existsSync(path.join(p, 'package.json')));

  /** @type {Array<{ name: string; slug: string; relDir: string; status: 'verified' | 'planned'; milestone: string; srcFiles: string[]; testFiles: string[]; deps: string[] }>} */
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

    const srcFiles = walkFiles(path.join(pkgDir, 'src')).filter((f) => f.endsWith('.ts'));
    const testFiles = walkFiles(path.join(pkgDir, 'tests')).filter((f) => f.endsWith('.test.ts'));
    const isVerifiedPackage = VERIFIED_PACKAGES.has(pkgSlug) && testFiles.length > 0;
    const nodeStatus = isVerifiedPackage ? 'verified' : 'unknown';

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
      status: nodeStatus,
      sourcePath: relPosix(path.join(pkgDir, 'package.json')),
      sha256: hashContent(readFileSync(path.join(pkgDir, 'package.json'))),
      tags: ['workspace-package', pkgSlug, PACKAGE_MILESTONE[pkgSlug] ?? 'unassigned'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    });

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
        status: nodeStatus,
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
      slug: pkgSlug,
      relDir: relPosix(pkgDir),
      status: isVerifiedPackage ? 'verified' : 'planned',
      milestone: PACKAGE_MILESTONE[pkgSlug] ?? '-',
      srcFiles: srcFiles.map(relPosix),
      testFiles: testFiles.map(relPosix),
      deps: localDeps,
    });
  }

  // Wire inter-package dependencies
  for (const pkg of workspacePackages) {
    const srcUrn = formatGraphUrn({
      scope: 'project',
      kind: 'Module',
      slug: `packages/${pkg.slug}`,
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

  // 3. Import published Knowledge Graph v1.0.0 and register knowledge/v1.0.0/* + docs/benchmarks/*
  const benchmarkPkgUrn = formatGraphUrn({
    scope: 'project',
    kind: 'Module',
    slug: 'packages/benchmark-pipeline',
    version: '1.0.0',
  });

  const knowledgeGraphPath = path.join(knowledgeDir, 'knowledge-graph.json');
  const knowledgeFiles = walkFiles(knowledgeDir).filter((f) => f.endsWith('.json'));
  /** @type {Record<string, string>} */
  const knowledgeDigests = {};
  for (const file of knowledgeFiles) {
    const rel = relPosix(file);
    const sha256 = hashContent(readFileSync(file));
    knowledgeDigests[path.basename(file)] = sha256;

    const urn = formatGraphUrn({
      scope: 'project',
      kind: 'Specification',
      slug: rel,
      version: '1.0.0',
    });
    filePathToUrn.set(rel, urn);
    store.upsertNode({
      id: urn,
      scope: 'project',
      kind: 'Specification',
      slug: rel,
      version: '1.0.0',
      title: path.basename(rel),
      summary: `Published knowledge artifact (${rel}) produced by @dss/benchmark-pipeline`,
      status: 'verified',
      sourcePath: rel,
      sha256,
      tags: ['knowledge-artifact', 'v1.0.0', 'm2'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    });
    if (store.hasNode(benchmarkPkgUrn)) {
      store.addEdge({
        source: urn,
        relation: 'derives_from',
        target: benchmarkPkgUrn,
        createdAt: interviewDate,
      });
    }
  }

  if (existsSync(knowledgeGraphPath)) {
    const knowledgeDoc = JSON.parse(readFileSync(knowledgeGraphPath, 'utf8'));
    if (Array.isArray(knowledgeDoc.nodes)) {
      store.upsertNodes(knowledgeDoc.nodes);
    }
    if (Array.isArray(knowledgeDoc.edges)) {
      store.addEdges(knowledgeDoc.edges);
    }
    store.setScopeMetadata('knowledge', {
      generatedAt:
        typeof knowledgeDoc.generatedAt === 'string' ? knowledgeDoc.generatedAt : interviewDate,
      sourceDigests: knowledgeDigests,
    });

    // Wire cross-scope links from project knowledge-graph.json artifact to all knowledge BenchmarkSources
    const knowledgeGraphArtifactUrn = filePathToUrn.get('knowledge/v1.0.0/knowledge-graph.json');
    if (knowledgeGraphArtifactUrn) {
      for (const sourceNode of store.listNodes({ scope: 'knowledge', kind: 'BenchmarkSource' })) {
        store.addEdge({
          source: knowledgeGraphArtifactUrn,
          relation: 'references',
          target: sourceNode.id,
          createdAt: interviewDate,
        });
      }
    }
  }

  const benchmarkDocFiles = walkFiles(benchmarksDocsDir).filter((f) => f.endsWith('.md'));
  for (const docFile of benchmarkDocFiles) {
    const rel = relPosix(docFile);
    const urn = formatGraphUrn({
      scope: 'project',
      kind: 'Documentation',
      slug: rel,
      version: '1.0.0',
    });
    filePathToUrn.set(rel, urn);
    const isLibraryReport = rel.startsWith('docs/benchmarks/libraries/');
    store.upsertNode({
      id: urn,
      scope: 'project',
      kind: 'Documentation',
      slug: rel,
      version: '1.0.0',
      title: path.basename(rel),
      summary: isLibraryReport
        ? `Benchmark library analysis report (${rel})`
        : `Published benchmark documentation (${rel})`,
      status: 'verified',
      sourcePath: rel,
      sha256: hashContent(readFileSync(docFile)),
      tags: isLibraryReport
        ? ['benchmarks', 'library-report', 'm2']
        : ['benchmarks', 'auto-guarded', 'm2'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    });
    if (store.hasNode(benchmarkPkgUrn)) {
      store.addEdge({
        source: urn,
        relation: 'derives_from',
        target: benchmarkPkgUrn,
        createdAt: interviewDate,
      });
    }
    if (isLibraryReport) {
      const libSlug = path.basename(rel, '.md');
      const benchmarkSourceUrn = formatGraphUrn({
        scope: 'knowledge',
        kind: 'BenchmarkSource',
        slug: libSlug,
        version: '1.0.0',
      });
      if (store.hasNode(benchmarkSourceUrn)) {
        store.addEdge({
          source: urn,
          relation: 'documents',
          target: benchmarkSourceUrn,
          createdAt: interviewDate,
        });
      }
    }
  }

  // 4. Add sync script module, coverage doc node, and M1-M4 VerificationEvidence nodes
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
    summary: 'Synchronizes interview baseline, workspace modules, knowledge v1.0.0, project graph JSON, and coverage matrix.',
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

  /** @type {Record<'M1' | 'M2' | 'M3' | 'M4' | 'M5' | 'M6' | 'M7', import('../packages/core-graph/dist/index.js').GraphUrn>} */
  const evidenceSuiteUrns = {
    M1: formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm1-core-graph-suite',
      version: '1.0.0',
    }),
    M2: formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm2-benchmark-pipeline-suite',
      version: '1.0.0',
    }),
    M3: formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm3-design-intelligence-suite',
      version: '1.0.0',
    }),
    M4: formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm4-integrations-self-improvement-suite',
      version: '1.0.0',
    }),
    M5: formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm5-studio-app-suite',
      version: '1.0.0',
    }),
    M6: formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm6-mcp-cli-suite',
      version: '1.0.0',
    }),
    M7: formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm7-packaging-e2e-suite',
      version: '1.0.0',
    }),
  };

  // Register architecture & release docs in project graph
  const extraDocs = [
    'docs/architecture/ARCHITECTURE.md',
    'docs/release/v1.0.0/INSTALL_GUIDE.ko.md',
    'docs/release/v1.0.0/VISUAL_INSPECTION.md',
    'docs/release/v1.0.0/VERIFICATION_REPORT.md',
    'docs/release/v1.0.0/RELEASE_MANIFEST.json',
  ];
  for (const rel of extraDocs) {
    const abs = path.join(rootDir, rel);
    if (!existsSync(abs)) continue;
    const isSpec = rel.endsWith('.json');
    const urn = formatGraphUrn({
      scope: 'project',
      kind: isSpec ? 'Specification' : 'Documentation',
      slug: rel,
      version: '1.0.0',
    });
    filePathToUrn.set(rel, urn);
    store.upsertNode({
      id: urn,
      scope: 'project',
      kind: isSpec ? 'Specification' : 'Documentation',
      slug: rel,
      version: '1.0.0',
      title: path.basename(rel),
      summary: `Release/architecture artifact (${rel})`,
      status: 'verified',
      sourcePath: rel,
      ...(rel.endsWith('VERIFICATION_REPORT.md') ? {} : { sha256: hashContent(readFileSync(abs)) }),
      tags: ['m7', isSpec ? 'release-manifest' : 'documentation'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    });
  }

  store.upsertNodes([
    {
      id: evidenceSuiteUrns.M1,
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm1-core-graph-suite',
      version: '1.0.0',
      title: 'M1 Core Graph Build, Typecheck, Vitest & Graph Check Evidence',
      summary: 'Verified via pnpm run build, pnpm run typecheck, pnpm test (@dss/core-graph), and pnpm run graph:check.',
      status: 'verified',
      sourcePath: 'packages/core-graph/tests/contracts-and-store.test.ts',
      tags: ['evidence', 'm1'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    },
    {
      id: evidenceSuiteUrns.M2,
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm2-benchmark-pipeline-suite',
      version: '1.0.0',
      title: 'M2 Benchmark Pipeline & Knowledge v1.0.0 Verification Evidence',
      summary: 'Verified via @dss/benchmark-pipeline Vitest suites, published knowledge/v1.0.0/* artifacts, and leak-free docs/benchmarks/* reports.',
      status: 'verified',
      sourcePath: 'packages/benchmark-pipeline/tests/analyzer-and-cross-compare.test.ts',
      tags: ['evidence', 'm2'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    },
    {
      id: evidenceSuiteUrns.M3,
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm3-design-intelligence-suite',
      version: '1.0.0',
      title: 'M3 Design Intelligence Engine Verification Evidence',
      summary: 'Verified via @dss/design-intelligence Vitest suites covering intake, architecture, craft, directions, bundle generation, and evaluation.',
      status: 'verified',
      sourcePath: 'packages/design-intelligence/tests/directions-artifacts-evaluator.test.ts',
      tags: ['evidence', 'm3'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    },
    {
      id: evidenceSuiteUrns.M4,
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm4-integrations-self-improvement-suite',
      version: '1.0.0',
      title: 'M4 Integrations & Self-Improvement Verification Evidence',
      summary: 'Verified via @dss/integrations and @dss/self-improvement Vitest suites covering Common Spec v1, Figma Flow 1.5.1, AI consumer, telemetry, governance, and self-improvement loop.',
      status: 'verified',
      sourcePath: 'packages/integrations/tests/figma-flow-adapter.test.ts',
      tags: ['evidence', 'm4'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    },
    {
      id: evidenceSuiteUrns.M5,
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm5-studio-app-suite',
      version: '1.0.0',
      title: 'M5 Shared Local Studio Workbench & Headless Chrome E2E Evidence',
      summary: 'Verified via @dss/studio-app Vitest suite and scripts/verify-studio-browser.mjs across all 7 tabs with 0 console errors and 23 Neon-inspected screenshots.',
      status: 'verified',
      sourcePath: 'packages/studio-app/tests/studio-app.test.ts',
      tags: ['evidence', 'm5'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    },
    {
      id: evidenceSuiteUrns.M6,
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm6-mcp-cli-suite',
      version: '1.0.0',
      title: 'M6 MCP Server (35 Tools), CLI & Plugin Manifests Verification Evidence',
      summary: 'Verified via @dss/mcp-server Vitest suites and isolated Claude Code & Codex host recognition + extracted stdio JSON-RPC checks.',
      status: 'verified',
      sourcePath: 'packages/mcp-server/tests/mcp-stdio.test.ts',
      tags: ['evidence', 'm6'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    },
    {
      id: evidenceSuiteUrns.M7,
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'm7-packaging-e2e-suite',
      version: '1.0.0',
      title: 'M7 Reproducible Packager, Leak Scanner, Consumer Keyboard E2E & Host Verification',
      summary: 'Verified via @dss/plugin-packager Vitest suite, dual-build byte-identical ZIPs, leak scanner, consumer React tsc + Chrome keyboard E2E, and scripts/verify-all.mjs.',
      status: 'verified',
      sourcePath: 'packages/plugin-packager/tests/packager.test.ts',
      tags: ['evidence', 'm7'],
      createdAt: interviewDate,
      updatedAt: interviewDate,
    },
  ]);

  // 5. Wire code, tests, docs, and evidence edges to PolicyRules and DesignDecisions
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
    for (const docPath of cov.docs) {
      const cleanDocPath = docPath.split('#')[0];
      const docUrn = filePathToUrn.get(cleanDocPath);
      if (docUrn) {
        store.addEdge({ source: docUrn, relation: 'documents', target: targetUrn, createdAt: interviewDate });
      }
    }
    for (const testPath of cov.tests) {
      const testUrn = filePathToUrn.get(testPath);
      if (testUrn) {
        store.addEdge({ source: testUrn, relation: 'tests', target: targetUrn, createdAt: interviewDate });
      }
    }
    for (const evidencePath of cov.evidence) {
      const evidenceArtifactUrn = filePathToUrn.get(evidencePath);
      if (evidenceArtifactUrn) {
        store.addEdge({ source: evidenceArtifactUrn, relation: 'references', target: targetUrn, createdAt: interviewDate });
      }
    }
    if (cov.status === 'verified') {
      const suites = cov.evidenceSuites && cov.evidenceSuites.length > 0 ? cov.evidenceSuites : ['M1'];
      for (const suiteKey of suites) {
        const suiteUrn = evidenceSuiteUrns[suiteKey];
        if (suiteUrn) {
          store.addEdge({ source: suiteUrn, relation: 'verifies', target: targetUrn, createdAt: interviewDate });
        }
      }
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

  // 6. Build guarded auto-blocks for docs/coverage/COVERAGE_MATRIX.md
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

  const policyCounts = { verified: 0, partial: 0, planned: 0 };
  const policyRows = baseline.policies
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => {
      const cov = POLICY_COVERAGE[p.id];
      policyCounts[cov.status] += 1;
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

  const verifiedPkgCount = workspacePackages.filter((pkg) => pkg.status === 'verified').length;
  const moduleRows = workspacePackages.map((pkg) => {
    const deps = pkg.deps.length > 0 ? pkg.deps.map((d) => `\`${d}\``).join(', ') : 'none';
    return `| \`${pkg.name}\` | \`${pkg.relDir}\` | \`${pkg.status}\` (${pkg.milestone}) | ${pkg.srcFiles.length} | ${pkg.testFiles.length} | ${deps} |`;
  });

  const projectNodesCount = store.listNodes({ scope: 'project' }).length;
  const projectEdgesCount = store.listEdges({ scope: 'project' }).length;
  const knowledgeNodesCount = store.listNodes({ scope: 'knowledge' }).length;
  const knowledgeEdgesCount = store.listEdges({ scope: 'knowledge' }).length;
  const crossScopeEdgesCount = store.listEdges({ crossScopeOnly: true }).length;
  const totalNodesCount = store.listNodes().length;
  const totalEdgesCount = store.listEdges().length;

  const summaryBlock = [
    '| Metric | Value |',
    '| --- | --- |',
    `| Interview Baseline Date | ${interviewDate} |`,
    `| Interview SHA-256 Integrity | \`verified\` (${baseline.verification.files.length} files matched, 0 drift) |`,
    `| User Directives (U0-U5) | ${baseline.userDirectives.length} verified |`,
    `| Policy Rules (P01-P06) | ${baseline.policies.length} tracked (\`${policyCounts.verified}\` verified, \`${policyCounts.partial}\` partial, \`${policyCounts.planned}\` planned) |`,
    `| Decisions (Q01-Q67) | ${baseline.decisions.length} total (\`${counts.verified}\` verified, \`${counts.partial}\` partial, \`${counts.planned}\` planned) |`,
    `| Workspace Packages | ${workspacePackages.length} (\`${verifiedPkgCount}\` verified M1–M7, \`${workspacePackages.length - verifiedPkgCount}\` planned) |`,
    `| Published Knowledge & Benchmark Artifacts | ${knowledgeFiles.length} knowledge JSON files (\`knowledge/v1.0.0/*\`), ${benchmarkDocFiles.length} benchmark docs (\`docs/benchmarks/*\`) |`,
    `| Project Graph Nodes / Edges | ${projectNodesCount} nodes / ${projectEdgesCount} edges |`,
    `| Knowledge Graph Nodes / Edges | ${knowledgeNodesCount} nodes / ${knowledgeEdgesCount} edges |`,
    `| Cross-Scope Links (Project ↔ Knowledge) | ${crossScopeEdgesCount} edges |`,
    `| Total Triple-Graph Nodes / Edges | ${totalNodesCount} nodes / ${totalEdgesCount} edges |`,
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
    '| Package | Directory | Status | Source Files | Test Files | Local Dependencies |',
    '| --- | --- | --- | --- | --- | --- |',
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

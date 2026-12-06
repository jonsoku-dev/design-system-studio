import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FailureStore, TripleGraphStore, formatGraphUrn } from '@dss/core-graph';
import {
  auditProjectAgainstSystem,
  checkStructuralSimilarity,
  detectAiCliches,
  evaluateDesignSystem,
  evaluateMissingComponentRequest,
  extractFromCodebase,
  generateDesignSystemBundle,
  generateMigrationGuide,
  generateThreeDirections,
  interpretEmotionalFeedback,
  recordDecisionRationale,
  recordFailureToStore,
  remixDirections,
  runAutoImprovementLoop,
  runBlindComparison,
  runRoleCritique,
  updateDecisionRationale,
  validateDirectionDiversity,
  type DirectionCandidate,
  type ProjectBrief,
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const BEAUTY_JP_BRIEF: ProjectBrief = {
  projectId: 'beauty-jp-e2e',
  prompt: '일본의 20대 여성을 대상으로 하는 뷰티 커머스 디자인 시스템',
  domain: 'beauty-commerce',
  locale: 'ja-JP',
  typePresetIds: ['product-system', 'source-distribution'],
};

describe('directions, diversity validation, remix, and emotional feedback (Q15-Q17)', () => {
  it('generates 3 structurally distinct desktop/mobile interactive prototypes and rejects color-only clones', () => {
    const directions = generateThreeDirections({ brief: BEAUTY_JP_BRIEF });
    expect(directions).toHaveLength(3);

    // Identical realistic service content across all 3 candidates
    const headlines = new Set(directions.map((d) => d.sharedContent.headline));
    expect(headlines.size).toBe(1);

    for (const dir of directions) {
      expect(dir.viewports.desktop.width).toBe(1280);
      expect(dir.viewports.mobile.width).toBe(390);
      expect(dir.viewports.desktop.html).toContain('data-viewport="desktop"');
      expect(dir.viewports.mobile.html).toContain('data-viewport="mobile"');
      expect(dir.prototypeHtml).toContain('<script>');
      expect(dir.prototypeHtml).toContain('prefers-reduced-motion');
    }

    const diversity = validateDirectionDiversity(directions);
    expect(diversity.valid).toBe(true);
    expect(diversity.isColorOnlyClone).toBe(false);
    expect(diversity.minimumPairwiseDistance).toBeGreaterThanOrEqual(0.6);

    // Color-only clone MUST be rejected
    const base = directions[0]!;
    const colorOnlyClone: DirectionCandidate = {
      ...structuredClone(base),
      id: 'direction-clone',
      tokens: {
        ...structuredClone(base.tokens),
        colors: {
          ...base.tokens.colors,
          primary: '#0F766E',
          surface: '#F0FDFA',
        },
      },
    };
    const rejected = validateDirectionDiversity([base, colorOnlyClone]);
    expect(rejected.valid).toBe(false);
    expect(rejected.isColorOnlyClone).toBe(true);
    expect(rejected.reasons[0]).toContain('color-only clone');
  });

  it('remixes partial selections across candidates and reconciles rule conflicts', () => {
    const directions = generateThreeDirections({ brief: BEAUTY_JP_BRIEF });
    // Direction A has sharp 0px editorial atmosphere; Direction C has 2px tactile pill buttons & cards
    const remixed = remixDirections(directions, {
      atmosphereFrom: 'direction-a',
      buttonsFrom: 'direction-c',
      cardsFrom: 'direction-c',
      layoutFrom: 'direction-c',
      typographyFrom: 'direction-a',
      motionAdjustment: 'more-restrained',
    });

    expect(remixed.conflictsDetected.length).toBeGreaterThanOrEqual(1);
    expect(remixed.reconciliations.length).toBeGreaterThanOrEqual(2);
    expect(remixed.candidate.tokens.shape.borderWidthPx).toBe(1);
    expect(remixed.candidate.tokens.motion.dynamics).toBe('calm-decelerate');
    expect(remixed.candidate.prototypeHtml).toContain('Remixed Direction');
  });

  it('interprets Korean, Japanese, and English emotional feedback into concrete deltas and diff preview', () => {
    const outDir = makeTempDir('dss-feedback-');
    const bundle = generateDesignSystemBundle({ brief: BEAUTY_JP_BRIEF }, outDir);

    const res1 = interpretEmotionalFeedback('너무 AI 같아. 좀 더 쫀득한 인터랙션이고 답답해.', bundle.spec);
    expect(res1.matchedCues).toEqual(
      expect.arrayContaining(['too-ai-like', 'snappy-tactile-interaction', 'cramped-stuffy']),
    );
    expect(res1.tokenDeltas.length).toBeGreaterThan(0);
    expect(res1.motionDeltas.length).toBeGreaterThan(0);
    expect(res1.layoutDeltas.length).toBeGreaterThan(0);
    expect(res1.beforeAfterPreview.cssDiff).toContain('+ --');
    expect(res1.updatedSpec.decisions.length).toBe(bundle.spec.decisions.length + 1);

    const res2 = interpretEmotionalFeedback('좀 더 일본 서비스스럽게, 고급스럽지만 올드하지 않게', bundle.spec);
    expect(res2.matchedCues).toEqual(
      expect.arrayContaining(['more-japanese-service', 'luxury-not-old']),
    );
    expect(res2.typographyDeltas.some((d) => d.property === 'typography.lineBreak' && d.after === 'strict')).toBe(true);

    const res3 = interpretEmotionalFeedback('스타트업 느낌 줄이고 귀엽지만 유치하지 않게', bundle.spec);
    expect(res3.matchedCues).toEqual(
      expect.arrayContaining(['too-startup-generic', 'cute-not-childish']),
    );
  });
});

describe('artifact generation, codebase extraction, violation audit, and migration guide (Q1, Q4, Q8, Q22, Q26, Q27)', () => {
  it('generates a complete real design system bundle in a temp directory with valid outputs', () => {
    const outDir = makeTempDir('dss-bundle-');
    const directions = generateThreeDirections({ brief: BEAUTY_JP_BRIEF });
    const report = generateDesignSystemBundle(
      {
        brief: BEAUTY_JP_BRIEF,
        chosenDirection: directions[0],
        distribution: 'source-copy',
        styleMode: 'styled',
      },
      outDir,
    );

    const requiredFiles = [
      'spec/design-system.spec.json',
      'spec/ai-manifest.json',
      'tokens/tokens.dtcg.json',
      'tokens/tokens.css',
      'components/index.ts',
      'components/Button.tsx',
      'components/registry.json',
      'figma/figma-assets.json',
      'docs-site/index.html',
      'docs-site/styles.css',
      'docs-site/app.js',
      'docs-site/platform-adapters/mdx-docs.json',
      'examples/desktop.html',
      'examples/mobile.html',
    ];
    for (const rel of requiredFiles) {
      expect(existsSync(path.join(outDir, rel)), `missing ${rel}`).toBe(true);
    }

    // Validate DTCG JSON structure
    const dtcg = JSON.parse(readFileSync(path.join(outDir, 'tokens/tokens.dtcg.json'), 'utf8')) as Record<string, unknown>;
    expect(dtcg['$schema']).toBeTruthy();
    expect((dtcg['color'] as Record<string, Record<string, Record<string, unknown>>>)['brand']?.['primary']?.['$value']).toBeTruthy();

    // Validate CSS tokens + light/dark + reduced-motion + clamp + tabular-nums
    const css = readFileSync(path.join(outDir, 'tokens/tokens.css'), 'utf8');
    expect(css).toContain(':root {');
    expect(css).toContain('[data-theme="dark"]');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('tabular-nums');
    expect(css).toContain('clamp(');

    // Validate React .tsx component
    const buttonTsx = readFileSync(path.join(outDir, 'components/Button.tsx'), 'utf8');
    expect(buttonTsx).toContain('export function Button');
    expect(buttonTsx).toContain('var(--dss-color-brand-primary)');

    // Validate Docs site + Interactive Playground + MDX adapter + parseable JS
    const docsHtml = readFileSync(path.join(outDir, 'docs-site/index.html'), 'utf8');
    const docsJs = readFileSync(path.join(outDir, 'docs-site/app.js'), 'utf8');
    expect(() => new Function(docsJs)).not.toThrow();
    expect(() => new Function(directions[0]!.js)).not.toThrow();
    expect(docsHtml).toContain('Interactive Playground');
    expect(docsHtml).toContain('docs-search');
    expect(docsHtml).toContain('Accessibility &amp; Contrast Report');
    expect(docsJs).toContain('pg-copy-code');
    expect(docsJs).toContain('pg-motion-speed');

    // Validate headless distribution emits unstyled data-headless components
    const headlessDir = makeTempDir('dss-headless-bundle-');
    generateDesignSystemBundle(
      {
        brief: { ...BEAUTY_JP_BRIEF, dimensions: { style: 'headless', distribution: 'package' } },
        distribution: 'package',
        styleMode: 'headless',
      },
      headlessDir,
    );
    const headlessBtn = readFileSync(path.join(headlessDir, 'components/Button.tsx'), 'utf8');
    expect(headlessBtn).toContain('data-headless="true"');
    expect(existsSync(path.join(headlessDir, 'components/registry.json'))).toBe(false);

    const mdxAdapter = JSON.parse(
      readFileSync(path.join(outDir, 'docs-site/platform-adapters/mdx-docs.json'), 'utf8'),
    ) as { pages: unknown[] };
    expect(mdxAdapter.pages.length).toBeGreaterThan(2);

    // Validate desktop & mobile service example screens
    const desktopHtml = readFileSync(path.join(outDir, 'examples/desktop.html'), 'utf8');
    const mobileHtml = readFileSync(path.join(outDir, 'examples/mobile.html'), 'utf8');
    expect(desktopHtml).toContain('width=1280');
    expect(mobileHtml).toContain('width=390');
    expect(desktopHtml).toContain('../tokens/tokens.css');

    // Validate Q27 missing component resolution
    const composeDecision = evaluateMissingComponentRequest(
      { name: 'DateRangeFilter', description: 'Search and filter date range using input and dialog' },
      report.spec,
    );
    expect(composeDecision.strategy).toBe('compose-existing');

    const additionDecision = evaluateMissingComponentRequest(
      { name: 'VirtualTryOnStage', description: 'Camera shade try-on widget', reusableAcrossProjects: true },
      report.spec,
    );
    expect(additionDecision.strategy).toBe('propose-system-addition');
    expect(additionDecision.requiresApproval).toBe(true);
  });

  it('extracts tokens/components from existing codebase, audits violations, and generates migration guides', () => {
    const sampleRepo = makeTempDir('dss-sample-repo-');
    mkdirSync(path.join(sampleRepo, 'src'), { recursive: true });
    writeFileSync(
      path.join(sampleRepo, 'src', 'styles.css'),
      `
:root {
  --brand-primary: #1D4ED8;
  --radius-card: 12px;
}
.a { color: #ff00aa; border-radius: 7px; font-family: Arial; }
.b { color: #112233; border-radius: 13px; font-family: Georgia; }
.c { color: #445566; border-radius: 21px; font-family: Inter; }
.d { color: #778899; }
`,
      'utf8',
    );
    writeFileSync(
      path.join(sampleRepo, 'src', 'Button.tsx'),
      `
export function Button() {
  return <button style={{ background: '#ff00aa', borderRadius: '11px' }}>Click</button>;
}
export function CustomWidget() {
  return <div />;
}
`,
      'utf8',
    );

    const extracted = extractFromCodebase(sampleRepo);
    expect(extracted.filesScanned).toBe(2);
    expect(extracted.extractedTokensCount).toBeGreaterThanOrEqual(4);
    expect(extracted.draftSpec.components.map((c) => c.name)).toEqual(
      expect.arrayContaining(['Button', 'CustomWidget']),
    );
    expect(extracted.inconsistencies.length).toBeGreaterThanOrEqual(2);

    const outDir = makeTempDir('dss-audit-spec-');
    const generated = generateDesignSystemBundle({ brief: BEAUTY_JP_BRIEF }, outDir);
    const audit = auditProjectAgainstSystem(sampleRepo, generated.spec);
    expect(audit.passed).toBe(false);
    expect(audit.violations.some((v) => v.rule === 'raw-color-literal')).toBe(true);
    expect(audit.violations.some((v) => v.rule === 'hardcoded-radius')).toBe(true);
    expect(audit.violations.some((v) => v.rule === 'disallowed-component-duplication')).toBe(true);

    // Migration guide between v1 and v2 with breaking token & component changes
    const oldSpec = structuredClone(generated.spec);
    const newSpec = structuredClone(generated.spec);
    newSpec.version = '2.0.0';
    newSpec.tokens = newSpec.tokens.filter((t) => t.name !== 'radius.sm');
    const primaryTok = newSpec.tokens.find((t) => t.name === 'color.brand.primary');
    if (primaryTok) primaryTok.value = '#143D36';
    const btnComp = newSpec.components.find((c) => c.name === 'Button');
    if (btnComp) {
      btnComp.props.push({ name: 'intent', type: "'neutral' | 'accent'", required: true });
      btnComp.variants[0]!.values = btnComp.variants[0]!.values.filter((v) => v !== 'ghost');
    }

    const migration = generateMigrationGuide(oldSpec, newSpec);
    expect(migration.hasBreakingChanges).toBe(true);
    expect(migration.tokenChanges.removed).toContain('radius.sm');
    expect(migration.tokenChanges.changed.some((c) => c.name === 'color.brand.primary')).toBe(true);
    expect(migration.breakingChanges.some((b) => b.includes('Button'))).toBe(true);
    expect(migration.markdown).toContain('# Migration Guide:');
  });
});

describe('evaluator, AI cliches, similarity, 8-role critique, auto-improvement rollback, blind eval, and FailureStore (Q29-Q33, Q47-Q50)', () => {
  it('evaluates 12 dimensions with purpose weights and enforces non-bypassable Q30 accessibility floor', () => {
    const outDir = makeTempDir('dss-eval-');
    const bundle = generateDesignSystemBundle({ brief: BEAUTY_JP_BRIEF }, outDir);
    const desktopHtml = readFileSync(path.join(outDir, 'examples/desktop.html'), 'utf8');
    const fullHtml = desktopHtml.replace(
      '</style>',
      ':focus-visible { outline: 2px solid var(--dss-color-brand-primary); } @media (prefers-reduced-motion: reduce) { * { transition-duration: 0.01ms !important; } }</style>',
    );

    const goodEval = evaluateDesignSystem(bundle.spec, fullHtml, 'beauty-commerce');
    expect(Object.keys(goodEval.dimensions)).toHaveLength(12);
    expect(goodEval.a11yFloorViolated).toBe(false);
    expect(goodEval.passed).toBe(true);

    // Low-contrast, no-landmark spec MUST fail non-bypassable a11y floor even when originality is prioritized first!
    const brokenSpec = structuredClone(bundle.spec);
    for (const tok of brokenSpec.tokens) {
      if (tok.name === 'color.surface.default') tok.value = '#FFFFFF';
      if (tok.name === 'color.ink.primary') tok.value = '#CCCCCC'; // ~1.6:1 fails AA!
      if (tok.name === 'color.brand.primary') tok.value = '#EEEEEE';
      if (tok.name === 'color.brand.onPrimary') tok.value = '#FFFFFF';
    }
    const experimentalEval = evaluateDesignSystem(
      brokenSpec,
      '<html><body><div>Unaccessible experimental art</div></body></html>',
      'experimental',
      {
        customPriorityOrder: ['originality', 'visual_craft', 'brand_identity', 'service_purpose', 'accessibility_usability'],
      },
    );
    expect(experimentalEval.a11yFloorViolated).toBe(true);
    expect(experimentalEval.passed).toBe(false);
  });

  it('evaluates AI clichés contextually (unjustified in fintech vs justified in game)', () => {
    const outDir = makeTempDir('dss-cliche-');
    const bundle = generateDesignSystemBundle({ brief: BEAUTY_JP_BRIEF }, outDir);
    const clicheHtml = `
      <div style="background: linear-gradient(135deg, #7c3aed, #a855f7); backdrop-filter: blur(16px); border-radius: 28px;">
        <div class="card">1</div><div class="card">2</div><div class="card">3</div>
        <div class="card">4</div><div class="card">5</div><div class="card">6</div>
      </div>
    `;

    const fintechCheck = detectAiCliches(bundle.spec, clicheHtml, { domain: 'fintech' });
    expect(fintechCheck.clean).toBe(false);
    expect(fintechCheck.unjustifiedCount).toBeGreaterThanOrEqual(3);

    const gameCheck = detectAiCliches(bundle.spec, clicheHtml, {
      domain: 'game',
      styleIds: ['game', 'decorative'],
    });
    expect(gameCheck.justifiedCount).toBeGreaterThanOrEqual(3);
    expect(gameCheck.unjustifiedCount).toBeLessThan(fintechCheck.unjustifiedCount);
  });

  it('distinguishes intentional brand family consistency from excessive similarity and respects visibility boundaries', () => {
    const outDir = makeTempDir('dss-sim-');
    const bundle = generateDesignSystemBundle({ brief: BEAUTY_JP_BRIEF }, outDir);

    const candidate = {
      id: 'cand-1',
      name: 'Candidate System',
      brandFamilyId: 'family-hana',
      spec: bundle.spec,
      layoutGrammar: 'editorial',
      graphicStyle: 'organic',
    };
    const sameFamily = {
      id: 'sibling-1',
      name: 'Hana Mobile Sibling',
      brandFamilyId: 'family-hana',
      visibility: 'public' as const,
      spec: structuredClone(bundle.spec),
      layoutGrammar: 'editorial',
      graphicStyle: 'organic',
    };
    const unrelatedClone = {
      id: 'unrelated-1',
      name: 'Unrelated Brand Clone',
      brandFamilyId: 'family-other',
      visibility: 'public' as const,
      spec: structuredClone(bundle.spec),
      layoutGrammar: 'editorial',
      graphicStyle: 'organic',
    };
    const privateOtherOrg = {
      id: 'private-1',
      name: 'Secret Corp DS',
      organizationId: 'org-secret',
      visibility: 'private' as const,
      spec: structuredClone(bundle.spec),
      layoutGrammar: 'editorial',
      graphicStyle: 'organic',
    };

    const report = checkStructuralSimilarity(
      candidate,
      [sameFamily, unrelatedClone, privateOtherOrg],
      { allowPrivate: false, requestingOrganizationId: 'org-mine' },
    );

    expect(report.skippedPrivateCount).toBe(1);
    expect(report.comparedCount).toBe(2);
    expect(report.hasExcessiveSimilarity).toBe(true);
    expect(report.comparisons.find((c) => c.targetId === 'sibling-1')?.classification).toBe(
      'intentional-brand-family',
    );
    expect(report.comparisons.find((c) => c.targetId === 'unrelated-1')?.classification).toBe(
      'excessive-similarity',
    );
  });

  it('records editable decision rationales, runs 8-role critique, and executes bounded auto-improvement with rollback', () => {
    const decision = recordDecisionRationale({
      title: 'Primary mobile button height 52px',
      purpose: 'Ensure reliable one-handed mobile tap area',
      chosen: '52px',
      alternatives: [
        { option: '44px', rejectedReason: 'Tight on larger phones during one-handed reach' },
        { option: '48px', rejectedReason: 'Less prominent for primary payment confirmation' },
      ],
      impact: ['Button', 'TransferConfirmation'],
      verificationStatus: 'stale',
    });
    const edited = updateDecisionRationale(decision, { verificationStatus: 'verified' });
    expect(edited.verificationStatus).toBe('verified');
    expect(edited.updatedAt).toBeTruthy();

    const outDir = makeTempDir('dss-loop-');
    const bundle = generateDesignSystemBundle({ brief: BEAUTY_JP_BRIEF }, outDir);
    const desktopHtml = readFileSync(path.join(outDir, 'examples/desktop.html'), 'utf8');

    const critique = runRoleCritique(bundle.spec, desktopHtml, { executionMode: 'independent' });
    expect(critique.roles).toHaveLength(8);
    expect(critique.agentCountDecoupled).toBe(true);

    // Auto-improvement loop improves a degraded draft
    const degradedSpec = structuredClone(bundle.spec);
    for (const tok of degradedSpec.tokens) {
      if (tok.name === 'color.ink.primary') tok.value = '#D1D5DB';
    }
    const improved = runAutoImprovementLoop(
      {
        spec: degradedSpec,
        renderedHtml: '<html><head><style>body{background:linear-gradient(purple, violet);}</style></head><body><div>Draft</div></body></html>',
      },
      { purpose: 'beauty-commerce', qualityTarget: 85, maxIterations: 3 },
    );
    expect(improved.bestScore).toBeGreaterThan(improved.initialScore);
    expect(improved.bestEvaluation.a11yFloorViolated).toBe(false);

    // Guaranteed rollback on regression
    const rollbackRun = runAutoImprovementLoop(
      {
        spec: bundle.spec,
        renderedHtml: desktopHtml.replace('</style>', ':focus-visible { outline: 2px solid #000; } @media (prefers-reduced-motion: reduce) { * { transition-duration: 0.01ms !important; } }</style>'),
      },
      {
        purpose: 'beauty-commerce',
        qualityTarget: 99,
        maxIterations: 3,
        refineStep: (curr) => {
          const worse = structuredClone(curr.spec);
          for (const tok of worse.tokens) {
            if (tok.name === 'color.ink.primary') tok.value = '#FFFFFF';
          }
          return { spec: worse, renderedHtml: '<html><body><p>Regressed</p></body></html>' };
        },
      },
    );
    expect(rollbackRun.rolledBackToBest).toBe(true);
    expect(rollbackRun.stopReason).toBe('rolled_back_regression');
    expect(rollbackRun.finalScore).toBe(rollbackRun.initialScore);
    expect(rollbackRun.bestIteration).toBe(0);
  });

  it('runs blind comparisons separating AI vs human scores and records failures into core-graph FailureStore', () => {
    const outDir = makeTempDir('dss-blind-');
    const bundle = generateDesignSystemBundle({ brief: BEAUTY_JP_BRIEF }, outDir);
    const html = readFileSync(path.join(outDir, 'examples/desktop.html'), 'utf8');

    const blind = runBlindComparison(
      [
        {
          id: 'cand-dss',
          sourceAttribution: 'Design System Studio',
          contentHash: 'content-v1',
          viewport: '1280x800',
          spec: bundle.spec,
          renderedHtml: html,
        },
        {
          id: 'cand-baseline',
          sourceAttribution: 'Generic Baseline UI',
          contentHash: 'content-v1',
          viewport: '1280x800',
          spec: { ...structuredClone(bundle.spec), principles: ['Default'] },
          renderedHtml: html,
        },
      ],
      [
        {
          id: 'eval-ai-1',
          evaluatorType: 'ai',
          scoreCandidate: (view) => {
            expect(view.renderedHtml).not.toContain('Design System Studio');
            expect(view.renderedHtml).not.toContain('Generic Baseline UI');
            return { score: view.spec.principles.length >= 2 ? 91 : 74 };
          },
        },
        {
          id: 'eval-human-1',
          evaluatorType: 'human',
          scoreCandidate: (view) => ({
            score: view.spec.principles.length >= 2 ? 88 : 79,
          }),
        },
      ],
    );

    expect(blind.fairnessVerified).toBe(true);
    expect(blind.attributionStripped).toBe(true);
    expect(blind.aiLeaderId).toBe('cand-dss');
    expect(blind.humanLeaderId).toBe('cand-dss');
    expect(blind.rankings[0]?.aiAverageScore).toBe(91);
    expect(blind.rankings[0]?.humanAverageScore).toBe(88);

    // Q50 FailureStore bridge separating personal-preference from general-defect
    const failureStore = new FailureStore();
    const graphStore = new TripleGraphStore();
    const targetUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Specification',
      slug: bundle.spec.id,
      version: '1.0.0',
    });

    recordFailureToStore(
      failureStore,
      {
        initialRequest: '일본 뷰티 커머스 디자인 시스템',
        rejectedSummary: 'Draft v1 with rounded blue startup cards',
        userFeedback: '이건 디자인 시스템이라기보다 shadcn 테마 같은데?',
        revisedDecision: 'Switched to editorial serif + warm porcelain palette and tailored ShadeSwatch component',
        reevaluationResult: 'Score improved from 71 to 90',
        category: 'general-defect',
        targetUrns: [targetUrn],
        failedCheck: 'originality-and-domain-fit',
        cause: 'Over-reliance on generic rounded monochrome SaaS card patterns',
        retryCondition: 'domain=beauty-commerce',
      },
      graphStore,
    );

    recordFailureToStore(
      failureStore,
      {
        initialRequest: '일본 뷰티 커머스 디자인 시스템',
        rejectedSummary: 'Draft v2 with serif headings',
        userFeedback: '개인적으로 세리프 폰트는 안 좋아해',
        revisedDecision: 'Swapped display font to Zen Kaku Gothic New for this user',
        reevaluationResult: 'User approved',
        category: 'personal-preference',
        targetUrns: [targetUrn],
        failedCheck: 'user-taste-match',
        cause: 'Personal dislike of serif headings',
        retryCondition: 'userId=different',
      },
      graphStore,
    );

    const generalOnly = failureStore.findSimilarFailures({
      text: '뷰티 커머스 shadcn 테마',
      targetUrns: [targetUrn],
      includePersonalPreferences: false,
    });
    expect(generalOnly).toHaveLength(1);
    expect(generalOnly[0]?.record.category).toBe('general-defect');

    const withPrefs = failureStore.findSimilarFailures({
      targetUrns: [targetUrn],
      includePersonalPreferences: true,
    });
    expect(withPrefs).toHaveLength(2);
  });
});

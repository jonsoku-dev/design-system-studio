import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FailureStore, formatGraphUrn, TripleGraphStore } from '@dss/core-graph';
import { transform as esbuildTransform } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import {
  auditProjectAgainstSystem,
  checkStructuralSimilarity,
  type DirectionCandidate,
  detectAiCliches,
  evaluateDesignSystem,
  evaluateMissingComponentRequest,
  extractFromCodebase,
  generateDesignSystemBundle,
  generateMigrationGuide,
  generateThreeDirections,
  interpretEmotionalFeedback,
  type ProjectBrief,
  recordDecisionRationale,
  recordFailureToStore,
  remixDirections,
  runAutoImprovementLoop,
  runBlindComparison,
  runRoleCritique,
  updateDecisionRationale,
  validateDirectionDiversity,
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
      expect(dir.prototypeHtml).toContain('width=device-width, initial-scale=1');
      expect(dir.prototypeHtml).not.toContain('Direction Direction');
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

    const res1 = interpretEmotionalFeedback(
      '너무 AI 같아. 좀 더 쫀득한 인터랙션이고 답답해.',
      bundle.spec,
    );
    expect(res1.matchedCues).toEqual(
      expect.arrayContaining(['too-ai-like', 'snappy-tactile-interaction', 'cramped-stuffy']),
    );
    expect(res1.tokenDeltas.length).toBeGreaterThan(0);
    expect(res1.motionDeltas.length).toBeGreaterThan(0);
    expect(res1.layoutDeltas.length).toBeGreaterThan(0);
    expect(res1.beforeAfterPreview.cssDiff).toContain('+ --');
    expect(res1.updatedSpec.decisions.length).toBe(bundle.spec.decisions.length + 1);

    const res2 = interpretEmotionalFeedback(
      '좀 더 일본 서비스스럽게, 고급스럽지만 올드하지 않게',
      bundle.spec,
    );
    expect(res2.matchedCues).toEqual(
      expect.arrayContaining(['more-japanese-service', 'luxury-not-old']),
    );
    expect(
      res2.typographyDeltas.some(
        (d) => d.property === 'typography.lineBreak' && d.after === 'strict',
      ),
    ).toBe(true);

    const res3 = interpretEmotionalFeedback(
      '스타트업 느낌 줄이고 귀엽지만 유치하지 않게',
      bundle.spec,
    );
    expect(res3.matchedCues).toEqual(
      expect.arrayContaining(['too-startup-generic', 'cute-not-childish']),
    );

    // R1 regression: expanded Japanese emotional feedback cues
    const jp1 = interpretEmotionalFeedback(
      '高級感があるけど古くさくない感じで、AIっぽい雰囲気は避けて',
      bundle.spec,
    );
    expect(jp1.matchedCues).toEqual(expect.arrayContaining(['luxury-not-old', 'too-ai-like']));

    const jp2 = interpretEmotionalFeedback(
      '日本サービスらしく、もちもちした操作感にして。今は窮屈で息苦しい',
      bundle.spec,
    );
    expect(jp2.matchedCues).toEqual(
      expect.arrayContaining([
        'more-japanese-service',
        'snappy-tactile-interaction',
        'cramped-stuffy',
      ]),
    );

    const jp3 = interpretEmotionalFeedback(
      'スタートアップっぽさを抑えて、かわいいけど幼くないトーンに',
      bundle.spec,
    );
    expect(jp3.matchedCues).toEqual(
      expect.arrayContaining(['too-startup-generic', 'cute-not-childish']),
    );

    // M18 regression: Korean fintech cues (high-density-tabular, institutional-trust, anti-gradient too-ai-like)
    const fintechRes = interpretEmotionalFeedback(
      '숫자 가독성과 표 밀도를 높이고 신뢰감을 주며 AI스러운 그라데이션 빼줘',
      bundle.spec,
    );
    expect(fintechRes.matchedCues).toEqual(
      expect.arrayContaining(['too-ai-like', 'high-density-tabular', 'institutional-trust']),
    );
    expect(fintechRes.matchedCues).not.toContain('general-refinement');
    expect(fintechRes.tokenDeltas.length).toBeGreaterThan(0);
    expect(fintechRes.layoutDeltas.length).toBeGreaterThan(0);
    expect(fintechRes.typographyDeltas.length).toBeGreaterThan(0);
    expect(fintechRes.motionDeltas.length).toBeGreaterThan(0);
    expect(
      fintechRes.typographyDeltas.some(
        (d) => d.property === 'typography.fontVariantNumeric' && d.after === 'tabular-nums',
      ),
    ).toBe(true);
  });

  it('derives domain-driven concepts, distinct DOM skeletons, dynamic html lang, and non-gameable diversity', () => {
    const jpBeautyDirs = generateThreeDirections({ brief: BEAUTY_JP_BRIEF });
    const usFintechDirs = generateThreeDirections({
      brief: {
        projectId: 'us-fintech-1',
        prompt: 'US institutional wealth & instant transfer platform',
        domain: 'fintech',
        locale: 'en-US',
        targetAudience: 'treasury operators',
      },
    });
    const koFintechDirs = generateThreeDirections({
      brief: {
        projectId: 'ko-fintech-1',
        prompt: '한국 모바일 송금 금융 앱',
        domain: 'fintech',
        locale: 'ko-KR',
      },
    });

    // Domain-driven concepts must differ across beauty-commerce (ja-JP) vs fintech (en-US)
    expect(jpBeautyDirs.map((d) => d.concept)).not.toEqual(usFintechDirs.map((d) => d.concept));

    // Dynamic <html lang="..."> matching locale
    expect(jpBeautyDirs[0]!.prototypeHtml).toContain('<html lang="ja">');
    expect(usFintechDirs[0]!.prototypeHtml).toContain('<html lang="en">');
    expect(koFintechDirs[0]!.prototypeHtml).toContain('<html lang="ko">');

    // Genuinely distinct HTML/DOM skeletons across Directions A, B, C
    expect(jpBeautyDirs[0]!.prototypeHtml).toContain('<article class="editorial-story"');
    expect(jpBeautyDirs[0]!.prototypeHtml).toContain('<figure class="story-figure"');
    expect(jpBeautyDirs[0]!.prototypeHtml).toContain('<aside class="editorial-margin-note"');

    expect(jpBeautyDirs[1]!.prototypeHtml).toContain('<nav class="workspace-subnav"');
    expect(jpBeautyDirs[1]!.prototypeHtml).toContain('<section class="kpi-strip"');
    expect(jpBeautyDirs[1]!.prototypeHtml).toContain('<dl class="kpi-list"');

    expect(jpBeautyDirs[2]!.prototypeHtml).toContain('<aside class="action-rail"');
    expect(jpBeautyDirs[2]!.prototypeHtml).toContain('<section class="rail-sheet"');
    expect(jpBeautyDirs[2]!.prototypeHtml).toContain('<section class="timeline"');
    expect(jpBeautyDirs[2]!.prototypeHtml).toContain('<ol class="timeline-list"');

    // Non-gameable diversity validation: mutating ONLY token labels without changing HTML/CSS MUST fail
    const base = jpBeautyDirs[0]!;
    const spoofedLabels: DirectionCandidate = {
      ...structuredClone(base),
      id: 'direction-spoofed-labels',
      tokens: {
        ...structuredClone(base.tokens),
        typography: {
          ...base.tokens.typography,
          displayFont: '"Fake Serif", serif',
          headingScaleRatio: 1.9,
        },
        spacing: { ...base.tokens.spacing, density: 'dense', cardPaddingPx: 8 },
        shape: {
          ...base.tokens.shape,
          elevation: 'tactile-framed',
          buttonSilhouette: 'pill-tactile',
          radiusMdPx: 20,
        },
        layout: { ...base.tokens.layout, grammar: 'compact-rail-split', desktopColumns: 4 },
        motion: { ...base.tokens.motion, dynamics: 'snappy-spring', durationNormalMs: 90 },
      },
    };
    const spoofedReport = validateDirectionDiversity([base, spoofedLabels]);
    expect(spoofedReport.valid).toBe(false);

    // Trivial padding tweak with identical DOM MUST also fail
    const trivialPaddingClone: DirectionCandidate = {
      ...structuredClone(base),
      id: 'direction-trivial-pad',
      css: base.css.replace('--dir-card-pad: 28px;', '--dir-card-pad: 30px;'),
      prototypeHtml: base.prototypeHtml.replace('--dir-card-pad: 28px;', '--dir-card-pad: 30px;'),
    };
    const trivialReport = validateDirectionDiversity([base, trivialPaddingClone]);
    expect(trivialReport.valid).toBe(false);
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
      'components/Dialog.tsx',
      'components/Tabs.tsx',
      'components/Select.tsx',
      'components/utils.ts',
      'components/tokens.local.css',
      'SOURCE_COPY_USAGE.md',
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
    expect(existsSync(path.join(outDir, 'package.json'))).toBe(false);
    expect(existsSync(path.join(outDir, 'registry.json'))).toBe(false);

    // Validate DTCG JSON structure
    const dtcg = JSON.parse(
      readFileSync(path.join(outDir, 'tokens/tokens.dtcg.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(dtcg['$schema']).toBeTruthy();
    expect(
      (dtcg['color'] as Record<string, Record<string, Record<string, unknown>>>)['brand']?.[
        'primary'
      ]?.['$value'],
    ).toBeTruthy();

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
    // oxlint-disable typescript/no-implied-eval -- parses the generated script without running it
    expect(() => new Function(docsJs)).not.toThrow();
    expect(() => new Function(directions[0]!.js)).not.toThrow();
    // oxlint-enable typescript/no-implied-eval
    expect(docsHtml).toContain('Interactive Playground');
    expect(docsHtml).toContain('docs-search');
    expect(docsHtml).toContain('Accessibility &amp; Contrast Report');
    expect(docsJs).toContain('pg-copy-code');
    expect(docsJs).toContain('pg-motion-speed');

    // Validate headless distribution emits unstyled data-headless components + valid package.json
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
    expect(headlessBtn).toContain('const Component = (as ??');
    expect(headlessBtn).not.toContain('{...(rest as Record<string, unknown>)}');
    expect(existsSync(path.join(headlessDir, 'registry.json'))).toBe(false);
    expect(existsSync(path.join(headlessDir, 'SOURCE_COPY_USAGE.md'))).toBe(false);
    const pkgJson = JSON.parse(readFileSync(path.join(headlessDir, 'package.json'), 'utf8')) as {
      name: string;
      version: string;
      type: string;
      exports: Record<string, unknown>;
      peerDependencies: Record<string, string>;
    };
    expect(pkgJson.type).toBe('module');
    expect(pkgJson.exports['./tokens.css']).toBe('./tokens/tokens.css');
    expect(pkgJson.peerDependencies['react']).toBeTruthy();

    // Validate registry distribution emits shadcn-style registry.json catalog
    const registryDir = makeTempDir('dss-registry-bundle-');
    generateDesignSystemBundle(
      {
        brief: { ...BEAUTY_JP_BRIEF, locale: 'ko-KR' },
        distribution: 'registry',
        styleMode: 'styled',
      },
      registryDir,
    );
    expect(existsSync(path.join(registryDir, 'registry.json'))).toBe(true);
    expect(existsSync(path.join(registryDir, 'package.json'))).toBe(false);
    expect(existsSync(path.join(registryDir, 'SOURCE_COPY_USAGE.md'))).toBe(false);
    const registryJson = JSON.parse(
      readFileSync(path.join(registryDir, 'registry.json'), 'utf8'),
    ) as {
      $schema: string;
      items: Array<{
        name: string;
        dependencies: string[];
        files: Array<{ path: string; target: string }>;
      }>;
    };
    expect(registryJson.$schema).toContain('registry.json');
    expect(registryJson.items.length).toBeGreaterThan(5);
    expect(registryJson.items[0]!.dependencies).toContain('react');
    expect(registryJson.items[0]!.files[0]!.target).toContain('src/components/ui/');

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
      {
        name: 'DateRangeFilter',
        description: 'Search and filter date range using input and dialog',
      },
      report.spec,
    );
    expect(composeDecision.strategy).toBe('compose-existing');

    const additionDecision = evaluateMissingComponentRequest(
      {
        name: 'VirtualTryOnStage',
        description: 'Camera shade try-on widget',
        reusableAcrossProjects: true,
      },
      report.spec,
    );
    expect(additionDecision.strategy).toBe('propose-system-addition');
    expect(additionDecision.requiresApproval).toBe(true);
  });

  it('emits real interactive accessible Dialog, Tabs, Select, localized 5-variant Button, and clean polymorphic headless TSX', async () => {
    const jpDir = makeTempDir('dss-comp-jp-');
    const koDir = makeTempDir('dss-comp-ko-');
    const enDir = makeTempDir('dss-comp-en-');

    generateDesignSystemBundle(
      { brief: BEAUTY_JP_BRIEF, distribution: 'package', styleMode: 'styled' },
      jpDir,
    );
    generateDesignSystemBundle(
      {
        brief: { ...BEAUTY_JP_BRIEF, locale: 'ko-KR' },
        distribution: 'source-copy',
        styleMode: 'styled',
      },
      koDir,
    );
    generateDesignSystemBundle(
      {
        brief: { ...BEAUTY_JP_BRIEF, locale: 'en-US' },
        distribution: 'registry',
        styleMode: 'headless',
      },
      enDir,
    );

    const dialogTsx = readFileSync(path.join(jpDir, 'components/Dialog.tsx'), 'utf8');
    expect(dialogTsx).toContain('useState');
    expect(dialogTsx).toContain('useEffect');
    expect(dialogTsx).toContain('useRef');
    expect(dialogTsx).toContain('role="dialog"');
    expect(dialogTsx).toContain('aria-modal="true"');
    expect(dialogTsx).toContain('aria-labelledby');
    expect(dialogTsx).toContain('aria-describedby');
    expect(dialogTsx).toContain("event.key === 'Escape'");
    expect(dialogTsx).toContain("event.key === 'Tab'");
    expect(dialogTsx).toContain('event.shiftKey');
    expect(dialogTsx).toContain('previousFocusRef.current?.focus()');
    expect(dialogTsx).toContain('event.target === event.currentTarget');

    const tabsTsx = readFileSync(path.join(jpDir, 'components/Tabs.tsx'), 'utf8');
    expect(tabsTsx).toContain('role="tablist"');
    expect(tabsTsx).toContain('role="tab"');
    expect(tabsTsx).toContain('role="tabpanel"');
    expect(tabsTsx).toContain('aria-selected');
    expect(tabsTsx).toContain('aria-controls');
    expect(tabsTsx).toContain("'ArrowRight'");
    expect(tabsTsx).toContain("'ArrowLeft'");
    expect(tabsTsx).toContain("'Home'");
    expect(tabsTsx).toContain("'End'");

    const selectTsx = readFileSync(path.join(jpDir, 'components/Select.tsx'), 'utf8');
    expect(selectTsx).toContain('role="combobox"');
    expect(selectTsx).toContain('aria-expanded={open}');
    expect(selectTsx).toContain('aria-haspopup="listbox"');
    expect(selectTsx).toContain('role="listbox"');
    expect(selectTsx).toContain('role="option"');
    expect(selectTsx).toContain("'ArrowDown'");
    expect(selectTsx).toContain("'ArrowUp'");
    expect(selectTsx).toContain("'Enter'");
    expect(selectTsx).toContain("'Escape'");

    const jpButtonTsx = readFileSync(path.join(jpDir, 'components/Button.tsx'), 'utf8');
    const koButtonTsx = readFileSync(path.join(koDir, 'components/Button.tsx'), 'utf8');
    const enCardHeadlessTsx = readFileSync(path.join(enDir, 'components/Card.tsx'), 'utf8');

    // All 5 variants distinctly styled & localized loading labels
    for (const v of ['primary', 'secondary', 'destructive', 'ghost', 'outline']) {
      expect(jpButtonTsx).toContain(`dss-btn--${v}`);
    }
    expect(jpButtonTsx).toContain('読み込み中...');
    expect(koButtonTsx).toContain('로딩 중...');
    expect(jpButtonTsx).toContain('loadingLabel?: string');

    // Headless polymorphic `as` destructured out of rest props
    expect(enCardHeadlessTsx).toMatch(/export function Card\(\{\s*as,/);
    expect(enCardHeadlessTsx).toContain("const Component = (as ?? 'div') as React.ElementType;");
    expect(enCardHeadlessTsx).toContain('<Component');

    // Every generated component compiles cleanly as valid TSX
    for (const tsx of [
      dialogTsx,
      tabsTsx,
      selectTsx,
      jpButtonTsx,
      koButtonTsx,
      enCardHeadlessTsx,
    ]) {
      const compiled = await esbuildTransform(tsx, { loader: 'tsx', format: 'esm' });
      expect(compiled.code.length).toBeGreaterThan(50);
    }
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

  it('M16 M1 regression: blocks dangling DESIGN.md symlink during artifact generation with zero external file creation', () => {
    const outDir = makeTempDir('dss-m16-design-md-symlink-');
    const outsideDir = makeTempDir('dss-m16-design-md-outside-');
    const outsideTarget = path.join(outsideDir, 'escaped-design.md');
    symlinkSync(outsideTarget, path.join(outDir, 'DESIGN.md'));

    expect(() => generateDesignSystemBundle({ brief: BEAUTY_JP_BRIEF }, outDir)).toThrow(
      /symlink/i,
    );
    expect(existsSync(outsideTarget)).toBe(false);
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
        customPriorityOrder: [
          'originality',
          'visual_craft',
          'brand_identity',
          'service_purpose',
          'accessibility_usability',
        ],
      },
    );
    expect(experimentalEval.a11yFloorViolated).toBe(true);
    expect(experimentalEval.passed).toBe(false);
    expect(experimentalEval.dimensions.accessibility.score).toBeLessThanOrEqual(60);

    // R1 regression: #AAAAAA on #FFFFFF (~2.32:1) MUST fail a11y floor and cap a11y score <= 60 even with perfect HTML!
    const lowContrastSpec = structuredClone(bundle.spec);
    for (const tok of lowContrastSpec.tokens) {
      if (tok.name === 'color.surface.default') tok.value = '#FFFFFF';
      if (tok.name === 'color.ink.primary') tok.value = '#AAAAAA';
    }
    const lowContrastEval = evaluateDesignSystem(lowContrastSpec, fullHtml, 'beauty-commerce');
    expect(lowContrastEval.dimensions.accessibility.score).toBeLessThanOrEqual(60);
    expect(lowContrastEval.a11yFloorViolated).toBe(true);
    expect(lowContrastEval.passed).toBe(false);

    // R1 regression: missing required color tokens (ink/surface) MUST NOT substitute passing defaults!
    const missingColorsSpec = structuredClone(bundle.spec);
    missingColorsSpec.tokens = missingColorsSpec.tokens.filter(
      (t) => t.name !== 'color.ink.primary' && t.name !== 'color.surface.default',
    );
    const missingColorsEval = evaluateDesignSystem(missingColorsSpec, fullHtml, 'beauty-commerce');
    expect(missingColorsEval.dimensions.accessibility.score).toBeLessThanOrEqual(55);
    expect(missingColorsEval.a11yFloorViolated).toBe(true);
    expect(missingColorsEval.passed).toBe(false);
    expect(missingColorsEval.dimensions.accessibility.issues.join(' ')).toContain(
      'Missing required',
    );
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

  it('M18 regression: allows 1 status badge per <tr> inside <tbody> without triggering cliche-badge-spam while still flagging genuine badge spam', () => {
    const outDir = makeTempDir('dss-cliche-table-badges-');
    const bundle = generateDesignSystemBundle({ brief: BEAUTY_JP_BRIEF }, outDir);

    const rows = Array.from({ length: 8 }, (_, idx) => {
      return `<tr><td>TX-${idx + 1}</td><td>₩1,250,000</td><td><span class="badge">Settled</span></td></tr>`;
    }).join('\n');
    const cleanTableHtml = `<main><table><thead><tr><th>ID</th><th>Amount</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></main>`;
    const cleanReport = detectAiCliches(bundle.spec, cleanTableHtml, { domain: 'fintech' });
    expect(cleanReport.findings.some((f) => f.id === 'cliche-badge-spam')).toBe(false);

    // 8 decorative badges/pills outside <tbody> still trigger cliche-badge-spam
    const outsideBadges = Array.from(
      { length: 8 },
      (_, idx) => `<span class="${idx % 2 === 0 ? 'badge' : 'pill'}">Tag ${idx}</span>`,
    ).join('');
    const outsideSpamHtml = `<main><section>${outsideBadges}</section></main>`;
    const outsideSpamReport = detectAiCliches(bundle.spec, outsideSpamHtml, { domain: 'fintech' });
    expect(outsideSpamReport.findings.some((f) => f.id === 'cliche-badge-spam')).toBe(true);

    // 8 rows with 2 badges per <tr> (8 excess badges) also trigger cliche-badge-spam
    const doubleBadgeRows = Array.from({ length: 8 }, (_, idx) => {
      return `<tr><td>TX-${idx + 1}</td><td><span class="badge">Settled</span><span class="pill">VIP</span></td></tr>`;
    }).join('\n');
    const doubleRowSpamHtml = `<main><table><tbody>${doubleBadgeRows}</tbody></table></main>`;
    const doubleRowSpamReport = detectAiCliches(bundle.spec, doubleRowSpamHtml, {
      domain: 'fintech',
    });
    expect(doubleRowSpamReport.findings.some((f) => f.id === 'cliche-badge-spam')).toBe(true);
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
        renderedHtml:
          '<html><head><style>body{background:linear-gradient(purple, violet);}</style></head><body><div>Draft</div></body></html>',
      },
      { purpose: 'beauty-commerce', qualityTarget: 85, maxIterations: 3 },
    );
    expect(improved.bestScore).toBeGreaterThan(improved.initialScore);
    expect(improved.bestEvaluation.a11yFloorViolated).toBe(false);

    // Guaranteed rollback on regression
    const rollbackRun = runAutoImprovementLoop(
      {
        spec: bundle.spec,
        renderedHtml: desktopHtml.replace(
          '</style>',
          ':focus-visible { outline: 2px solid #000; } @media (prefers-reduced-motion: reduce) { * { transition-duration: 0.01ms !important; } }</style>',
        ),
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

    // R1 regression: Q30 accessibility priority overrides raw weighted composite score
    const highScoreBrokenA11ySpec = structuredClone(bundle.spec);
    for (const tok of highScoreBrokenA11ySpec.tokens) {
      if (tok.name === 'color.surface.default') tok.value = '#FFFFFF';
      if (tok.name === 'color.ink.primary') tok.value = '#AAAAAA'; // fails AA
    }
    const polishedHtml = desktopHtml.replace(
      '</style>',
      ':focus-visible { outline: 2px solid #000; } @media (prefers-reduced-motion: reduce) { * { transition-duration: 0.01ms !important; } }</style>',
    );
    const q30PriorityRun = runAutoImprovementLoop(
      { spec: highScoreBrokenA11ySpec, renderedHtml: polishedHtml },
      {
        purpose: 'experimental',
        qualityTarget: 99,
        maxIterations: 1,
        refineStep: (curr) => {
          // Fixes a11y contrast while intentionally reducing non-a11y polish so composite score can dip
          const fixed = structuredClone(curr.spec);
          for (const tok of fixed.tokens) {
            if (tok.name === 'color.ink.primary') tok.value = '#111827';
            delete tok.modes;
          }
          fixed.decisions = [];
          fixed.principles = [];
          fixed.description = '';
          return {
            spec: fixed,
            renderedHtml: polishedHtml.replace('<h2', '<div').replace('</h2>', '</div>'),
          };
        },
      },
    );
    expect(q30PriorityRun.rolledBackToBest).toBe(false);
    expect(q30PriorityRun.bestIteration).toBe(1);
    expect(q30PriorityRun.bestEvaluation.a11yFloorViolated).toBe(false);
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
    expect(blind.sharedContentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(blind.aiLeaderId).toBe('cand-dss');
    expect(blind.humanLeaderId).toBe('cand-dss');
    expect(blind.rankings[0]?.aiAverageScore).toBe(91);
    expect(blind.rankings[0]?.humanAverageScore).toBe(88);

    // R1 regression: spoofed contentHash on differing HTML MUST fail fairness verification
    expect(() =>
      runBlindComparison(
        [
          {
            id: 'c1',
            sourceAttribution: 'Brand A',
            contentHash: 'spoofed-same',
            viewport: '1280x800',
            spec: bundle.spec,
            renderedHtml: '<main><h1>Banking App</h1></main>',
          },
          {
            id: 'c2',
            sourceAttribution: 'Brand B',
            contentHash: 'spoofed-same',
            viewport: '1280x800',
            spec: bundle.spec,
            renderedHtml: '<main><h1>Beauty Storefront</h1></main>',
          },
        ],
        [{ id: 'ai-1', evaluatorType: 'ai', scoreCandidate: () => ({ score: 80 }) }],
      ),
    ).toThrow(/fairness violation/i);

    // R1 regression: strip urn, description, extends.baseSystemId, brand token prefixes, and guard empty sourceAttribution
    const brandedSpec = structuredClone(bundle.spec);
    brandedSpec.id = 'acme-bank';
    brandedSpec.name = 'Acme Bank';
    brandedSpec.urn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Specification',
      slug: 'acme-bank',
      version: '1.0.0',
    });
    brandedSpec.description = 'Acme Bank proprietary confidential philosophy';
    brandedSpec.extends = { baseSystemId: 'acme-core-v1', pinnedVersion: '1.0.0' };
    brandedSpec.tokens.push({
      id: 'acme-color-highlight',
      name: 'acme.color.highlight',
      category: 'color',
      tier: 'semantic',
      value: '#0F172A',
    });

    runBlindComparison(
      [
        {
          id: 'empty-attr-1',
          sourceAttribution: '   ',
          viewport: '1280x800',
          spec: brandedSpec,
          renderedHtml: '<main><h1>Shared Title</h1><p>Body copy</p></main>',
        },
        {
          id: 'empty-attr-2',
          sourceAttribution: '',
          viewport: '1280x800',
          spec: structuredClone(brandedSpec),
          renderedHtml: '<main><h1>Shared Title</h1><p>Body copy</p></main>',
        },
      ],
      [
        {
          id: 'audit-anon',
          evaluatorType: 'ai',
          scoreCandidate: (view) => {
            expect(view.renderedHtml).toContain('Shared Title');
            expect(view.renderedHtml).not.toContain('Candidate AS');
            expect((view.spec as Record<string, unknown>)['urn']).toBeUndefined();
            expect((view.spec as Record<string, unknown>)['description']).toBeUndefined();
            expect((view.spec as Record<string, unknown>)['extends']).toBeUndefined();
            const tokenNames = view.spec.tokens.map((t) => t.name);
            expect(tokenNames).not.toContain('acme.color.highlight');
            expect(tokenNames).toContain('color.highlight');
            return { score: 85 };
          },
        },
      ],
    );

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
        revisedDecision:
          'Switched to editorial serif + warm porcelain palette and tailored ShadeSwatch component',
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

    // M7 + LOW #15 + L6 regression: scrub HTML comments, <style>, <script>, single & double quoted vendor data-*/class/style attrs, and vendor doc/CDN URLs
    const vendorHtmlA =
      "<!-- Built with MuiSystem --><style>.MuiButton-root { color: red; }</style><script>window.__MUI__=1;</script><main data-direction-id='dir-mui' data-mui-id='secret' style='color: var(--mui-primary)'><a href='https://mui.com/material-ui/react-button/'>Docs</a><img src='https://cdn.jsdelivr.net/npm/chakra-ui/icon.svg' /><button class='MuiButton-root chakra-btn ant-btn shadcn-btn tds-btn lds-btn seed-btn action-btn' style=\"background: url(https://ant.design/bg.png)\">Transfer</button></main>";
    const vendorHtmlB =
      '<!-- Built with SeedUI --><style>.seed-btn { color: blue; }</style><main data-system-id="seed-ui" style="color: blue"><a href="https://www.radix-ui.com/primitives/docs/components/button">Docs</a><img src="https://unpkg.com/@chakra-ui/react/icon.svg" /><button class="seed-btn action-btn">Transfer</button></main>';

    runBlindComparison(
      [
        {
          id: 'cand-vendor-a',
          sourceAttribution: 'MuiSystem',
          viewport: '1280x800',
          spec: bundle.spec,
          renderedHtml: vendorHtmlA,
        },
        {
          id: 'cand-vendor-b',
          sourceAttribution: 'SeedUI',
          viewport: '1280x800',
          spec: structuredClone(bundle.spec),
          renderedHtml: vendorHtmlB,
        },
      ],
      [
        {
          id: 'ai-scrub-check',
          evaluatorType: 'ai',
          scoreCandidate: (view) => {
            expect(view.renderedHtml).not.toContain('<!--');
            expect(view.renderedHtml).not.toContain('<style>');
            expect(view.renderedHtml).not.toContain('<script>');
            expect(view.renderedHtml).not.toContain('MuiButton-root');
            expect(view.renderedHtml).not.toContain('chakra-btn');
            expect(view.renderedHtml).not.toContain('ant-btn');
            expect(view.renderedHtml).not.toContain('shadcn-btn');
            expect(view.renderedHtml).not.toContain('tds-btn');
            expect(view.renderedHtml).not.toContain('lds-btn');
            expect(view.renderedHtml).not.toContain('seed-btn');
            expect(view.renderedHtml).not.toContain('data-mui-id');
            expect(view.renderedHtml).not.toContain('data-direction-id');
            expect(view.renderedHtml).not.toContain('style=');
            expect(view.renderedHtml).not.toContain('mui.com');
            expect(view.renderedHtml).not.toContain('chakra-ui');
            expect(view.renderedHtml).not.toContain('radix-ui');
            expect(view.renderedHtml).not.toContain('ant.design');
            expect(view.renderedHtml).not.toContain('cdn.jsdelivr.net');
            expect(view.renderedHtml).not.toContain('unpkg.com');
            expect(view.renderedHtml).toContain('action-btn');
            expect(view.renderedHtml).toContain('Transfer');
            return { score: 82 };
          },
        },
      ],
    );

    // Invalid evaluatorType throws explicitly
    expect(() =>
      runBlindComparison(
        [
          {
            id: 'v1',
            sourceAttribution: 'A',
            viewport: '1280x800',
            spec: bundle.spec,
            renderedHtml: '<main><p>Same</p></main>',
          },
          {
            id: 'v2',
            sourceAttribution: 'B',
            viewport: '1280x800',
            spec: bundle.spec,
            renderedHtml: '<main><p>Same</p></main>',
          },
        ],
        [
          {
            id: 'bad-type',
            evaluatorType: 'robot' as 'ai',
            scoreCandidate: () => ({ score: 80 }),
          },
        ],
      ),
    ).toThrow(/Invalid evaluatorType/i);

    // NaN and out-of-range scores throw explicitly
    for (const badScore of [Number.NaN, Number.POSITIVE_INFINITY, -5, 105]) {
      expect(() =>
        runBlindComparison(
          [
            {
              id: 'v1',
              sourceAttribution: 'A',
              viewport: '1280x800',
              spec: bundle.spec,
              renderedHtml: '<main><p>Same</p></main>',
            },
            {
              id: 'v2',
              sourceAttribution: 'B',
              viewport: '1280x800',
              spec: bundle.spec,
              renderedHtml: '<main><p>Same</p></main>',
            },
          ],
          [{ id: 'bad-score', evaluatorType: 'ai', scoreCandidate: () => ({ score: badScore }) }],
        ),
      ).toThrow(/Invalid score/i);
    }

    // L6 regression: hand-written spec with brand identifiers across principles, components (descriptions & URNs),
    // decisions.alternatives, and sources MUST leak zero brand strings to evaluators
    const handSpecA = {
      id: 'solaris-bank-ds',
      name: 'SolarisBank Design System',
      version: '1.0.0',
      principles: [
        'SolarisBank enforces calm tabular precision across every surface.',
        'Every SolarisBank workflow minimizes visual clutter.',
      ],
      tokens: [
        {
          id: 'solarisbank.color.primary',
          name: 'SolarisBank Primary',
          category: 'color' as const,
          tier: 'semantic' as const,
          value: '#0B5D4E',
          description: 'Core brand green for SolarisBank actions',
        },
      ],
      components: [
        {
          id: 'solarisbank-button',
          name: 'SolarisBank Button',
          category: 'component' as const,
          description: 'Primary action control styled for SolarisBank retail banking.',
          urn: 'urn:dss:design-system:Component:solarisbank-button:1.0.0' as const,
          props: [{ name: 'variant', type: 'string', description: 'SolarisBank button emphasis' }],
          variants: [{ name: 'variant', values: ['solarisbank-solid', 'ghost'] }],
          states: [{ name: 'hover', description: 'SolarisBank hover tint' }],
          tokenRefs: ['solarisbank.color.primary'],
        },
      ],
      decisions: [
        {
          id: 'dec-solaris-1',
          title: 'Adopt SolarisBank hairline borders',
          purpose: 'Match SolarisBank ledger density',
          chosen: 'Use 1px SolarisBank hairlines',
          alternatives: [
            {
              option: 'Legacy SolarisBank heavy drop shadows',
              pros: ['Familiar to older SolarisBank dashboards'],
              cons: ['Conflicts with modern SolarisBank clarity'],
              rejectedReason: 'SolarisBank review board deprecated heavy shadows',
            },
          ],
          impact: ['Updates all SolarisBank card containers'],
          verificationStatus: 'verified' as const,
          sources: ['https://solarisbank.example/design-guidelines', 'SolarisBank RFC-42'],
          decidedAt: '2026-12-07T00:00:00Z',
        },
      ],
      sources: ['SolarisBank Brand Portal', 'https://mui.com/solarisbank/spec'],
    };

    const handSpecB = {
      id: 'kestrel-cloud-ds',
      name: 'KestrelCloud Design System',
      version: '1.0.0',
      principles: ['KestrelCloud favors crisp monochrome hierarchy.'],
      tokens: [
        {
          id: 'kestrelcloud.color.primary',
          name: 'KestrelCloud Primary',
          category: 'color' as const,
          tier: 'semantic' as const,
          value: '#111827',
          description: 'Core brand slate for KestrelCloud actions',
        },
      ],
      components: [
        {
          id: 'kestrelcloud-button',
          name: 'KestrelCloud Button',
          category: 'component' as const,
          description: 'Primary action control for KestrelCloud consoles.',
          urn: 'urn:dss:design-system:Component:kestrelcloud-button:1.0.0' as const,
          props: [{ name: 'variant', type: 'string', description: 'KestrelCloud button emphasis' }],
          variants: [{ name: 'variant', values: ['kestrelcloud-solid', 'ghost'] }],
          states: [{ name: 'hover', description: 'KestrelCloud hover tint' }],
          tokenRefs: ['kestrelcloud.color.primary'],
        },
      ],
      decisions: [
        {
          id: 'dec-kestrel-1',
          title: 'Adopt KestrelCloud hairline borders',
          purpose: 'Match KestrelCloud console density',
          chosen: 'Use 1px KestrelCloud hairlines',
          alternatives: [
            {
              option: 'Legacy KestrelCloud rounded pills',
              pros: ['Used in KestrelCloud v1'],
              cons: ['Breaks KestrelCloud compact grid'],
              rejectedReason: 'KestrelCloud team chose crisp 4px radius',
            },
          ],
          impact: ['Updates all KestrelCloud card containers'],
          verificationStatus: 'verified' as const,
          sources: ['KestrelCloud Internal Handbook'],
          decidedAt: '2026-12-07T00:00:00Z',
        },
      ],
      sources: ['KestrelCloud Portal'],
    };

    runBlindComparison(
      [
        {
          id: 'hand-a',
          sourceAttribution: 'SolarisBank',
          viewport: '1440x900',
          spec: handSpecA,
          renderedHtml: '<main><button>Transfer</button></main>',
        },
        {
          id: 'hand-b',
          sourceAttribution: 'KestrelCloud',
          viewport: '1440x900',
          spec: handSpecB,
          renderedHtml: '<main><button>Transfer</button></main>',
        },
      ],
      [
        {
          id: 'l6-spec-scrub-verifier',
          evaluatorType: 'ai',
          scoreCandidate: (view) => {
            const serialized = JSON.stringify(view.spec).toLowerCase();
            expect(serialized).not.toContain('solarisbank');
            expect(serialized).not.toContain('solaris');
            expect(serialized).not.toContain('kestrelcloud');
            expect(serialized).not.toContain('kestrel');
            expect(serialized).not.toContain('mui.com');
            return { score: 85 };
          },
        },
      ],
    );
  });

  it('R5 M6 regression: scrubs short (>=2 chars) ASCII/CJK brand names ("토스", "토스 디자인 시스템", "LG") and unquoted HTML attributes', () => {
    const outDir = makeTempDir('dss-r5-m6-');
    const baseSpec = generateDesignSystemBundle(
      {
        brief: {
          projectId: 'm6-blind-base',
          prompt: 'Korean fintech mobile banking system',
          domain: 'fintech',
          locale: 'ko-KR',
        },
      },
      outDir,
    ).spec;

    const tossSpec: DesignSystemSpec = {
      ...baseSpec,
      id: 'toss-ds',
      name: '토스 디자인 시스템',
      principles: ['토스 디자인 시스템 기반 초간편 송금 UX', '토스 스타일 카드 대비'],
    };
    const lgSpec: DesignSystemSpec = {
      ...baseSpec,
      id: 'lg-ds',
      name: 'LG Design System',
      principles: ['LG enterprise clarity', 'LG hardware precision'],
    };

    runBlindComparison(
      [
        {
          id: 'cand-toss',
          sourceAttribution: '토스 디자인 시스템',
          viewport: '1440x900',
          spec: tossSpec,
          renderedHtml:
            '<main><button class=mui-btn id=mui-modal data-brand=toss>토스 디자인 시스템 / 토스 송금</button></main>',
        },
        {
          id: 'cand-lg',
          sourceAttribution: 'LG',
          viewport: '1440x900',
          spec: lgSpec,
          renderedHtml:
            '<main><button class=mui-btn id=mui-modal data-brand=lg>LG / LG 송금</button></main>',
        },
      ],
      [
        {
          id: 'm6-unicode-unquoted-verifier',
          evaluatorType: 'ai',
          scoreCandidate: (view) => {
            const combined = `${view.renderedHtml}\n${JSON.stringify(view.spec)}`;
            expect(combined).not.toContain('토스');
            expect(combined).not.toContain('토스 디자인 시스템');
            expect(combined).not.toMatch(/(?<![A-Za-z0-9])LG(?![A-Za-z0-9])/);
            expect(view.renderedHtml).not.toContain('mui-btn');
            expect(view.renderedHtml).not.toContain('mui-modal');
            expect(view.renderedHtml).not.toContain('data-brand');
            return { score: 88 };
          },
        },
      ],
    );
  });

  it('R6 L5 regression: scrubs HTML-entity, zero-width, full-width NFKC, and inline-tag-split brand attributions', () => {
    const outDir = makeTempDir('dss-r6-l5-');
    const baseSpec = generateDesignSystemBundle(
      {
        brief: {
          projectId: 'l5-blind-base',
          prompt: 'Design system obfuscated attribution test',
          domain: 'developer-tools',
          locale: 'en-US',
        },
      },
      outDir,
    ).spec;

    const acmeSpec: DesignSystemSpec = {
      ...baseSpec,
      id: 'acme-ui',
      name: 'Acme UI',
      principles: ['Ａｃｍｅ precision', 'Ac\u200Bme clarity', '&#65;cme &amp; team'],
    };
    const zenithSpec: DesignSystemSpec = {
      ...baseSpec,
      id: 'zenith-ui',
      name: 'Zenith UI',
      principles: [
        'Ｚｅｎｉｔｈ precision',
        'Ze\u200Dni\uFEFFth clarity',
        '&#x5A;enith &amp; team',
      ],
    };

    runBlindComparison(
      [
        {
          id: 'cand-acme',
          sourceAttribution: 'Acme',
          viewport: '1440x900',
          spec: acmeSpec,
          renderedHtml:
            '<main><button>&#65;&#99;me / &#x41;cme / Ac\u200Bme / Ａｃｍｅ / <span>Ac</span><span>me</span></button></main>',
        },
        {
          id: 'cand-zenith',
          sourceAttribution: 'Zenith',
          viewport: '1440x900',
          spec: zenithSpec,
          renderedHtml:
            '<main><button>&#90;&#101;nith / &#x5A;enith / Ze\u200Bnith / Ｚｅｎｉｔｈ / <span>Ze</span><span>nith</span></button></main>',
        },
      ],
      [
        {
          id: 'r6-l5-verifier',
          evaluatorType: 'ai',
          scoreCandidate: (view) => {
            const combined = `${view.renderedHtml}\n${JSON.stringify(view.spec)}`
              .normalize('NFKC')
              .toLowerCase();
            expect(combined).not.toContain('acme');
            expect(combined).not.toContain('zenith');
            expect(view.renderedHtml).not.toContain('&#65;');
            expect(view.renderedHtml).not.toContain('&#x5A;');
            expect(view.renderedHtml).not.toContain('\u200B');
            expect(view.renderedHtml).not.toContain('Ａｃｍｅ');
            expect(view.renderedHtml).not.toContain('<span>Ac</span>');
            return { score: 90 };
          },
        },
      ],
    );
  });

  it('M14 L4 regression: scrubs &shy;, U+00AD, U+2060, and <font>/<a>/nested-tag-split brand attributions', () => {
    const outDir = makeTempDir('dss-m14-l4-');
    const baseSpec = generateDesignSystemBundle(
      {
        brief: {
          projectId: 'm14-l4-blind-base',
          prompt: 'Design system soft-hyphen and arbitrary inline-tag scrubbing test',
          domain: 'developer-tools',
          locale: 'en-US',
        },
      },
      outDir,
    ).spec;

    const acmeSpec: DesignSystemSpec = {
      ...baseSpec,
      id: 'acme-ui',
      name: 'Acme UI',
      principles: ['Ac&shy;me clarity', 'Ac\u00ADme craft', 'Ac\u2060me discipline'],
    };
    const zenithSpec: DesignSystemSpec = {
      ...baseSpec,
      id: 'zenith-ui',
      name: 'Zenith UI',
      principles: ['Ze&shy;nith clarity', 'Ze\u00ADnith craft', 'Ze\u2060nith discipline'],
    };

    runBlindComparison(
      [
        {
          id: 'cand-acme-l4',
          sourceAttribution: 'Acme',
          viewport: '1440x900',
          spec: acmeSpec,
          renderedHtml:
            '<main><button>Ac&shy;me / Ac\u2060me / <font color="red">Ac</font><a href="#x">me</a> / <font><span>Ac</span></font><a href="#y"><b>me</b></a></button></main>',
        },
        {
          id: 'cand-zenith-l4',
          sourceAttribution: 'Zenith',
          viewport: '1440x900',
          spec: zenithSpec,
          renderedHtml:
            '<main><button>Ze&shy;nith / Ze\u2060nith / <font color="blue">Ze</font><a href="#x">nith</a> / <font><span>Ze</span></font><a href="#y"><b>nith</b></a></button></main>',
        },
      ],
      [
        {
          id: 'm14-l4-verifier',
          evaluatorType: 'ai',
          scoreCandidate: (view) => {
            const combined = `${view.renderedHtml}\n${JSON.stringify(view.spec)}`
              .normalize('NFKC')
              .toLowerCase();
            expect(combined).not.toContain('acme');
            expect(combined).not.toContain('zenith');
            expect(view.renderedHtml).not.toContain('&shy;');
            expect(view.renderedHtml).not.toContain('\u00AD');
            expect(view.renderedHtml).not.toContain('\u2060');
            expect(view.renderedHtml).not.toContain('<font');
            expect(view.renderedHtml).not.toContain('<a ');
            return { score: 92 };
          },
        },
      ],
    );
  });

  it('M19 regression: generateDesignSystemBundle applies tokenOverrides from emotional feedback across spec, tokens.css, DTCG, and DESIGN.md', () => {
    const outDir = makeTempDir('dss-m19-feedback-bundle-');
    const fintechBrief: ProjectBrief = {
      projectId: 'k-ledger-m19',
      name: 'K-Ledger Studio',
      prompt: '한국 B2B 정산 핀테크 디자인 시스템',
      domain: 'fintech',
      locale: 'ko-KR',
    };
    const dirs = generateThreeDirections({ brief: fintechBrief });
    const remixed = remixDirections(dirs, {
      atmosphereFrom: dirs[1]!.id,
      typographyFrom: dirs[0]!.id,
      layoutFrom: dirs[2]!.id,
    });
    const baseSpec: DesignSystemSpec = {
      id: remixed.candidate.id,
      name: remixed.candidate.concept,
      version: '0.1.0',
      description: remixed.candidate.summary,
      principles: ['Intentional hierarchy'],
      tokens: [
        {
          id: 'color-brand-primary',
          name: 'color.brand.primary',
          category: 'color',
          tier: 'semantic',
          value: remixed.candidate.tokens.colors.primary,
        },
        {
          id: 'color-surface-default',
          name: 'color.surface.default',
          category: 'color',
          tier: 'semantic',
          value: remixed.candidate.tokens.colors.surface,
        },
        {
          id: 'radius-md',
          name: 'radius.md',
          category: 'radius',
          tier: 'semantic',
          value: `${remixed.candidate.tokens.shape.radiusMdPx}px`,
        },
      ],
      components: [],
      decisions: [],
    };

    const fb = interpretEmotionalFeedback(
      '숫자 가독성과 표 밀도를 높이고 신뢰감을 주며 AI스러운 그라데이션 빼줘',
      baseSpec,
    );
    const deltaProps = new Set(
      [...fb.tokenDeltas, ...fb.layoutDeltas, ...fb.motionDeltas, ...fb.typographyDeltas].map(
        (d) => d.property,
      ),
    );
    const tokenOverrides = fb.updatedSpec.tokens.filter((t) => deltaProps.has(t.name));
    expect(tokenOverrides.length).toBe(12);

    const bundle = generateDesignSystemBundle(
      {
        brief: fintechBrief,
        chosenDirection: remixed.candidate,
        tokenOverrides,
        extraDecisions: fb.updatedSpec.decisions,
      },
      outDir,
    );

    const specJson = JSON.parse(
      readFileSync(path.join(outDir, 'spec', 'design-system.spec.json'), 'utf8'),
    ) as DesignSystemSpec;
    const tokensCss = readFileSync(path.join(outDir, 'tokens', 'tokens.css'), 'utf8');
    const designMd = readFileSync(path.join(outDir, 'DESIGN.md'), 'utf8');

    const expectedTokens: ReadonlyArray<[string, string]> = [
      ['color.brand.primary', '#0F3D5E'],
      ['color.surface.default', '#F8FAFC'],
      ['color.surface.gradient', 'none'],
      ['radius.md', '6px'],
      ['layout.cardUsage', 'hairline-sections-first'],
      ['typography.font.display', '"Fraunces", "Noto Serif KR", Georgia, serif'],
      ['typography.fontVariantNumeric', 'tabular-nums'],
      ['space.tableCellPadding', '8px 12px'],
      ['layout.density', 'high-density-tabular'],
      ['typography.font.mono', '"JetBrains Mono", "Pretendard Variable", monospace'],
      ['border.default', '1px solid rgba(15, 23, 42, 0.12)'],
      ['motion.duration.normal', '180ms'],
    ];

    for (const [tokenName, expectedValue] of expectedTokens) {
      const found = specJson.tokens.find((t) => t.name === tokenName);
      expect(found?.value, `missing or mismatched spec token ${tokenName}`).toBe(expectedValue);
      const cssVar = `--dss-${tokenName.replace(/\./g, '-')}: ${expectedValue};`;
      expect(tokensCss, `missing CSS variable ${cssVar}`).toContain(cssVar);
    }

    expect(designMd).toContain('#0F3D5E');
    expect(designMd).toContain('#F8FAFC');
    expect(designMd).toContain('Fraunces');
    expect(bundle.antiSlopAudit.verdict).not.toBe('FAIL');
  });
});

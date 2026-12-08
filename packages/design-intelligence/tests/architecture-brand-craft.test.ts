import { describe, expect, it } from 'vitest';
import {
  buildCultureProfile,
  buildGraphicAssetSystem,
  buildMotionSystem,
  buildTypographySystem,
  buildUxWritingGuide,
  generateBrandIdentity,
  type ProjectBrief,
  planComponentArchitecture,
  validateMotionPerformance,
} from '../src/index.js';

describe('component architecture & brand identity (Q7, Q19-Q21)', () => {
  it('plans 6-layer architecture with real domain components across fintech, beauty-commerce, game, and universal', () => {
    const fintechBrief: ProjectBrief = {
      projectId: 'fin-1',
      prompt: '한국 모바일 송금 금융 앱',
      domain: 'fintech',
      locale: 'ko-KR',
    };
    const fintechPlan = planComponentArchitecture(fintechBrief, 'adaptive');
    expect(fintechPlan.layers.foundations.length).toBeGreaterThan(0);
    expect(fintechPlan.layers.primitives.length).toBeGreaterThan(0);
    expect(fintechPlan.layers.components.length).toBeGreaterThan(0);
    expect(fintechPlan.layers.patterns.length).toBeGreaterThan(0);
    expect(fintechPlan.layers.templates.length).toBeGreaterThan(0);
    expect(fintechPlan.layers.domainComponents.map((d) => d.name)).toEqual(
      expect.arrayContaining(['AmountInput', 'BalanceCard', 'TransferConfirmation']),
    );

    const beautyPlan = planComponentArchitecture({
      projectId: 'beauty-1',
      prompt: '일본 뷰티 커머스',
      domain: 'beauty-commerce',
      locale: 'ja-JP',
    });
    expect(beautyPlan.layers.domainComponents.map((d) => d.name)).toEqual(
      expect.arrayContaining(['ShadeSwatch', 'ProductGallery', 'ReviewBreakdown']),
    );

    const gamePlan = planComponentArchitecture({
      projectId: 'game-1',
      prompt: 'RPG inventory HUD',
      domain: 'game',
      locale: 'en-US',
    });
    expect(gamePlan.layers.domainComponents.map((d) => d.name)).toEqual(
      expect.arrayContaining(['ItemSlot', 'QuestProgress', 'CurrencyDisplay']),
    );

    const universalPlan = planComponentArchitecture(
      {
        projectId: 'univ-1',
        prompt: 'General-purpose component library',
        domain: 'universal',
        locale: 'en-US',
        dimensions: { purpose: 'universal' },
      },
      'professional',
    );
    expect(universalPlan.isUniversalLibrary).toBe(true);
    expect(universalPlan.layers.domainComponents).toHaveLength(0);
    expect(universalPlan.layers.components.length).toBeGreaterThanOrEqual(20);

    const starterPlan = planComponentArchitecture(fintechBrief, 'starter');
    const enterprisePlan = planComponentArchitecture(fintechBrief, 'enterprise');
    expect(starterPlan.totalCount).toBeLessThan(enterprisePlan.totalCount);
  });

  it('handles user-supplied brand priority, headless omission, and Q7 project identity anchoring', () => {
    const userBrand = generateBrandIdentity({
      projectId: 'custom-brand-1',
      prompt: 'Our brand commerce system',
      domain: 'beauty-commerce',
      locale: 'ko-KR',
      existingBrand: {
        name: 'Aurelia Atelier',
        primaryColor: '#7C2D12',
        philosophy: 'Warm ceramic minimalism',
      },
    });
    expect(userBrand.source).toBe('user-supplied');
    expect(userBrand.name).toBe('Aurelia Atelier');
    expect(userBrand.palette.primary).toBe('#7C2D12');
    expect(userBrand.logoSvg).toContain('<svg');

    const headlessBrand = generateBrandIdentity({
      projectId: 'headless-1',
      prompt: 'Unstyled headless primitives',
      domain: 'universal',
      locale: 'en-US',
      dimensions: { style: 'headless' },
    });
    expect(headlessBrand.source).toBe('headless-omitted');
    expect(headlessBrand.omitted).toBe(true);

    // Q7: same projectId stays anchored across revisions; different projects produce distinct identities
    const genRev1 = generateBrandIdentity({
      projectId: 'fintech-alpha',
      prompt: 'Fintech app v1',
      domain: 'fintech',
      locale: 'ko-KR',
    });
    const genRev2 = generateBrandIdentity({
      projectId: 'fintech-alpha',
      prompt: 'Fintech app v2 dark mode',
      domain: 'fintech',
      locale: 'ko-KR',
    });
    const genOther = generateBrandIdentity({
      projectId: 'fintech-omega',
      prompt: 'Different fintech app',
      domain: 'fintech',
      locale: 'ko-KR',
    });
    expect(genRev1.identityAnchorHash).toBe(genRev2.identityAnchorHash);
    expect(genRev1.name).toBe(genRev2.name);
    expect(genRev1.identityAnchorHash).not.toBe(genOther.identityAnchorHash);
    expect(genRev1.logoSvg).toContain('<svg');
    expect(genRev1.symbolSvg).toContain('<svg');
  });
});

describe('culture, typography, graphics, motion, and UX writing (Q35-Q39)', () => {
  it('builds localized culture profiles and typography systems for ko-KR, ja-JP, and en-US', () => {
    const ko = buildCultureProfile('ko-KR', 'fintech');
    expect(ko.lineBreaking.wordBreak).toBe('keep-all');
    expect(ko.currencyFormat.currencyCode).toBe('KRW');

    const ja = buildCultureProfile('ja-JP', 'beauty-commerce');
    expect(ja.lineBreaking.lineBreak).toBe('strict');
    expect(ja.currencyFormat.taxLabel).toBe('税込');

    const en = buildCultureProfile('en-US', 'b2b-saas');
    expect(en.currencyFormat.currencyCode).toBe('USD');
    expect(en.informationDensity).toBe('dense');

    const brand = generateBrandIdentity({
      projectId: 'jp-beauty-typo',
      prompt: 'Japanese beauty store',
      domain: 'beauty-commerce',
      locale: 'ja-JP',
    });
    const typo = buildTypographySystem(brand, ja);
    expect(typo.readabilityChecks.allLicensesVerified).toBe(true);
    expect(typo.readabilityChecks.cjkLineHeightAdequate).toBe(true);
    expect(typo.opticalSizeAdjustCss).toContain('size-adjust:');
    expect(typo.tabularNumsRule).toContain('tabular-nums');
    expect(typo.scale.every((s) => s.fluidClamp.startsWith('clamp('))).toBe(true);
    expect(typo.webfontPreloadHtml).toContain('fonts.googleapis.com');
  });

  it('builds editable SVG graphic asset system with >=12 icons, illustrations, pattern, and image provider contract', () => {
    const brand = generateBrandIdentity({
      projectId: 'gfx-test',
      prompt: 'Editorial commerce',
      domain: 'beauty-commerce',
      locale: 'ko-KR',
    });
    const gfx = buildGraphicAssetSystem(brand);
    expect(gfx.icons.length).toBeGreaterThanOrEqual(12);
    expect(gfx.icons.every((i) => i.svg.startsWith('<svg') && i.svg.includes('</svg>'))).toBe(true);
    expect(gfx.illustrations.emptyStateSvg).toContain('<svg');
    expect(gfx.illustrations.onboardingSvg).toContain('<svg');
    expect(gfx.backgroundPatternSvg).toContain('<pattern');
    const req = gfx.imageProviderContract.createRequest('empty-state', 'Empty shopping bag');
    expect(req.palette.length).toBeGreaterThanOrEqual(3);
    expect(req.artDirectionPrompt).toContain(brand.name);
  });

  it('builds motion system and validates frame-budget / layout-thrash safety', () => {
    const brand = generateBrandIdentity({
      projectId: 'motion-test',
      prompt: 'Interactive workspace',
      domain: 'b2b-saas',
      locale: 'en-US',
    });
    const motion = buildMotionSystem(brand, 'motion-centric');
    expect(motion.springs.snappy.stiffness).toBeGreaterThan(300);
    expect(motion.reducedMotion.cssBlock).toContain('prefers-reduced-motion: reduce');

    const cleanCheck = validateMotionPerformance(motion);
    expect(cleanCheck.passed).toBe(true);
    expect(cleanCheck.layoutThrashPropertiesFound).toHaveLength(0);

    const thrashCheck = validateMotionPerformance(motion, ['width 300ms ease, top 200ms linear']);
    expect(thrashCheck.passed).toBe(false);
    expect(thrashCheck.layoutThrashPropertiesFound).toEqual(
      expect.arrayContaining(['width', 'top']),
    );
  });

  it('builds locale-aware UX writing guide with currency formatting and PII masking helpers', () => {
    const brand = generateBrandIdentity({
      projectId: 'writing-test',
      prompt: 'Fintech app',
      domain: 'fintech',
      locale: 'ko-KR',
    });
    const culture = buildCultureProfile('ko-KR', 'fintech');
    const writing = buildUxWritingGuide(brand, culture);

    expect(writing.formatCurrency(12500, 'ko-KR')).toBe('12,500원');
    expect(writing.formatCurrency(3850, 'ja-JP')).toBe('¥3,850（税込）');
    expect(writing.formatCurrency(48, 'en-US')).toBe('$48.00');

    expect(writing.maskPii('alex@example.com', 'email')).toBe('al**@example.com');
    expect(writing.maskPii('010-1234-5678', 'phone')).toBe('010-****-5678');
    expect(writing.maskPii('4111-2222-3333-4444', 'card')).toBe('****-****-****-4444');
    expect(writing.maskPii('홍길동', 'name')).toBe('홍*동');
    expect(writing.aiCopyRules.length).toBeGreaterThanOrEqual(3);
  });
});

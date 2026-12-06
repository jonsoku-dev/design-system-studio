import type { DesignSystemSpec, TokenEntry } from '@dss/core-graph';
import type { BrandIdentity } from './architecture-and-brand.js';
import { generateBrandIdentity } from './architecture-and-brand.js';
import {
  buildCultureProfile,
  buildTypographySystem,
  formatLocalizedCurrency,
} from './culture-type-motion-writing.js';
import type { ProjectBrief } from './types.js';
import { escapeHtml } from './types.js';

export type LayoutGrammar =
  | 'editorial-asymmetric-magazine'
  | 'structured-modular-grid'
  | 'compact-rail-split';

export type ElevationModel = 'flat-hairline' | 'soft-layered' | 'tactile-framed';
export type ButtonSilhouette = 'sharp-underline' | 'balanced-rounded' | 'pill-tactile';
export type CardSilhouette = 'borderless-gallery' | 'clean-elevated' | 'framed-compact';
export type InteractionDynamics = 'calm-decelerate' | 'natural-responsive' | 'snappy-spring';

export interface DirectionDesignTokens {
  colors: {
    surface: string;
    surfaceElevated: string;
    surfaceSubtle: string;
    ink: string;
    inkMuted: string;
    primary: string;
    onPrimary: string;
    accent: string;
    border: string;
  };
  typography: {
    displayFont: string;
    bodyFont: string;
    monoFont: string;
    headingScaleRatio: number;
    bodySizePx: number;
    lineHeight: number;
    letterSpacingDisplay: string;
  };
  spacing: {
    density: 'airy' | 'balanced' | 'dense';
    baseUnitPx: number;
    cardPaddingPx: number;
    sectionGapPx: number;
    gridGapPx: number;
  };
  shape: {
    radiusSmPx: number;
    radiusMdPx: number;
    radiusLgPx: number;
    borderWidthPx: number;
    elevation: ElevationModel;
    buttonSilhouette: ButtonSilhouette;
    cardSilhouette: CardSilhouette;
  };
  layout: {
    grammar: LayoutGrammar;
    desktopColumns: number;
    heroAlignment: 'asymmetric-split' | 'centered-focused' | 'rail-dashboard';
    mediaAspectRatio: string;
  };
  motion: {
    dynamics: InteractionDynamics;
    durationFastMs: number;
    durationNormalMs: number;
    easing: string;
    pressScale: number;
  };
}

export interface SharedServiceContent {
  serviceTitle: string;
  eyebrow: string;
  headline: string;
  subheadline: string;
  primaryCta: string;
  secondaryCta: string;
  tabs: string[];
  items: Array<{
    id: string;
    title: string;
    subtitle: string;
    price: string;
    meta: string;
    swatchColor?: string;
  }>;
  reassuranceNote: string;
}

export interface DirectionCandidate {
  id: string;
  label: string;
  concept: string;
  summary: string;
  tokens: DirectionDesignTokens;
  sharedContent: SharedServiceContent;
  prototypeHtml: string;
  viewports: {
    desktop: { width: 1280; html: string };
    mobile: { width: 390; html: string };
  };
  interactiveFeatures: string[];
  css: string;
  js: string;
}

export interface DirectionGenerationContext {
  brief: ProjectBrief;
  brand?: BrandIdentity;
}

export interface PairwiseDiversityScore {
  pair: [string, string];
  structuralDistance: number;
  changedAxes: string[];
  unchangedAxes: string[];
  isColorOnlyClone: boolean;
}

export interface DirectionDiversityReport {
  valid: boolean;
  isColorOnlyClone: boolean;
  minimumPairwiseDistance: number;
  pairwise: PairwiseDiversityScore[];
  reasons: string[];
}

export interface RemixSelection {
  atmosphereFrom: string;
  typographyFrom?: string;
  buttonsFrom?: string;
  cardsFrom?: string;
  layoutFrom?: string;
  colorsFrom?: string;
  motionFrom?: string;
  motionAdjustment?: 'more-restrained' | 'keep' | 'more-expressive';
  densityAdjustment?: 'more-airy' | 'keep' | 'more-dense';
}

export interface RemixConflict {
  code: string;
  severity: 'warning' | 'resolved';
  description: string;
  resolution: string;
}

export interface RemixResult {
  candidate: DirectionCandidate;
  sourceMap: Record<string, string>;
  conflictsDetected: RemixConflict[];
  reconciliations: string[];
}

export interface EmotionalDeltaItem {
  category: 'token' | 'layout' | 'motion' | 'typography';
  property: string;
  before: string;
  after: string;
  reason: string;
}

export interface EmotionalFeedbackInterpretation {
  feedback: string;
  matchedCues: string[];
  interpretation: string;
  rationale: string[];
  tokenDeltas: EmotionalDeltaItem[];
  layoutDeltas: EmotionalDeltaItem[];
  motionDeltas: EmotionalDeltaItem[];
  typographyDeltas: EmotionalDeltaItem[];
  updatedSpec: DesignSystemSpec;
  beforeAfterPreview: {
    beforeSummary: string;
    afterSummary: string;
    cssDiff: string;
    beforeHtml: string;
    afterHtml: string;
  };
}

function buildSharedServiceContent(brief: ProjectBrief, brand: BrandIdentity): SharedServiceContent {
  if (brief.domain === 'beauty-commerce') {
    if (brief.locale === 'ja-JP') {
      return {
        serviceTitle: brand.name,
        eyebrow: '2026 AUTUMN COLLECTION',
        headline: '素肌に溶け込む、透明感ルージュとセラム',
        subheadline: '光を受けるたびに自然な血色感を引き出す、20代のためのエフォートレス・ビューティー。',
        primaryCta: 'カートに追加する',
        secondaryCta: 'カラーを比較する',
        tabs: ['人気アイテム', 'リップ', 'スキンケア'],
        items: [
          { id: 'item-1', title: 'シルキーグロウ リップティント 04', subtitle: 'ローズフィグ · ブルベ/イエベ両用', price: formatLocalizedCurrency(2970, 'ja-JP'), meta: '★ 4.8 (342件)', swatchColor: '#B55B52' },
          { id: 'item-2', title: 'ボタニカル デュー セラム', subtitle: '敏感肌対応 · 無香料 40mL', price: formatLocalizedCurrency(4400, 'ja-JP'), meta: '★ 4.9 (518件)', swatchColor: '#D9A78B' },
          { id: 'item-3', title: 'ソフトベール クッションファンデ', subtitle: 'SPF40 PA+++ · 02 ポーセリン', price: formatLocalizedCurrency(3850, 'ja-JP'), meta: '★ 4.7 (209件)', swatchColor: '#E3C6B0' },
        ],
        reassuranceNote: '全品税込表示 · 3,000円以上で送料無料 · 14日以内返品可能',
      };
    }
    return {
      serviceTitle: brand.name,
      eyebrow: 'SEASONAL CURATION',
      headline: '피부 결을 살리는 투명 글로우 메이크업',
      subheadline: '실제 발색과 피부 타입별 리뷰를 한눈에 비교하고 나에게 맞는 컬러를 선택해 보세요.',
      primaryCta: '장바구니 담기',
      secondaryCta: '발색 비교하기',
      tabs: ['베스트', '립 컬러', '스킨케어'],
      items: [
        { id: 'item-1', title: '실키 글로우 립 틴트 04 로즈피그', subtitle: '촉촉한 광택 · 뉴트럴 톤 추천', price: formatLocalizedCurrency(24000, brief.locale), meta: '★ 4.8 (342)', swatchColor: '#B55B52' },
        { id: 'item-2', title: '보태니컬 듀 카밍 세럼 40ml', subtitle: '민감성 피부 저자극 테스트 완료', price: formatLocalizedCurrency(38000, brief.locale), meta: '★ 4.9 (518)', swatchColor: '#D9A78B' },
        { id: 'item-3', title: '소프트 베일 쿠션 21호', subtitle: '얇은 밀착 · SPF40 PA+++', price: formatLocalizedCurrency(32000, brief.locale), meta: '★ 4.7 (209)', swatchColor: '#E3C6B0' },
      ],
      reassuranceNote: '오늘 출발 무료배송 · 개봉 전 14일 무료 교환',
    };
  }

  if (brief.domain === 'fintech') {
    return {
      serviceTitle: brand.name,
      eyebrow: brief.locale === 'ko-KR' ? '내 자산 현황' : 'PORTFOLIO OVERVIEW',
      headline: brief.locale === 'ko-KR' ? '한눈에 확인하는 자산과 안전한 즉시 송금' : 'Clear balances and verifiable instant transfers',
      subheadline: brief.locale === 'ko-KR' ? '수수료와 예상 잔액을 송금 전에 정확히 안내해 드려요.' : 'Transparent fees, tabular precision, and step-by-step verification.',
      primaryCta: brief.locale === 'ko-KR' ? '송금하기' : 'Send money',
      secondaryCta: brief.locale === 'ko-KR' ? '거래 내역 보기' : 'View ledger',
      tabs: brief.locale === 'ko-KR' ? ['전체 계좌', '투자', '자동이체'] : ['Accounts', 'Investments', 'Scheduled'],
      items: [
        { id: 'item-1', title: brief.locale === 'ko-KR' ? '생활비 입출금 통장' : 'Primary Checking', subtitle: '110-***-8842', price: formatLocalizedCurrency(4280500, brief.locale), meta: '+1.8% APY' },
        { id: 'item-2', title: brief.locale === 'ko-KR' ? '글로벌 배당 ETF 계좌' : 'Dividend ETF Portfolio', subtitle: 'KRX · NASDAQ', price: formatLocalizedCurrency(18940000, brief.locale), meta: '+4.2% (30d)' },
        { id: 'item-3', title: brief.locale === 'ko-KR' ? '비상금 파킹 통장' : 'Reserve Vault', subtitle: 'Instant withdrawal', price: formatLocalizedCurrency(6500000, brief.locale), meta: '+3.1% APY' },
      ],
      reassuranceNote: brief.locale === 'ko-KR' ? '이체 수수료 무료 · 예금자보호 대상 · 생체인증 보호' : 'Zero transfer fee · FDIC insured · Biometric confirmation',
    };
  }

  return {
    serviceTitle: brand.name,
    eyebrow: 'WORKSPACE OVERVIEW',
    headline: 'Structured clarity across every workflow and screen',
    subheadline: 'Compare typography, spatial rhythm, component silhouettes, and interaction feedback using identical service content.',
    primaryCta: 'Create workflow',
    secondaryCta: 'Inspect tokens',
    tabs: ['Active', 'Metrics', 'Activity'],
    items: [
      { id: 'item-1', title: 'Design Token Pipeline', subtitle: '48 semantic tokens synced', price: formatLocalizedCurrency(129, brief.locale), meta: '99.98% uptime' },
      { id: 'item-2', title: 'Accessibility Audit Suite', subtitle: 'WCAG AA contrast verified', price: formatLocalizedCurrency(249, brief.locale), meta: '0 critical issues' },
      { id: 'item-3', title: 'Component Registry', subtitle: '24 versioned modules', price: formatLocalizedCurrency(499, brief.locale), meta: 'v1.4.0' },
    ],
    reassuranceNote: 'WCAG AA compliant · Keyboard navigable · Reduced-motion safe',
  };
}

function buildPrototypeBundle(
  id: string,
  label: string,
  concept: string,
  tokens: DirectionDesignTokens,
  content: SharedServiceContent,
): { css: string; js: string; prototypeHtml: string; desktopHtml: string; mobileHtml: string } {
  const shadowValue =
    tokens.shape.elevation === 'flat-hairline'
      ? 'none'
      : tokens.shape.elevation === 'soft-layered'
        ? '0 8px 24px rgba(17, 24, 39, 0.08), 0 1px 3px rgba(17, 24, 39, 0.05)'
        : '4px 4px 0px rgba(17, 24, 39, 0.14)';

  const btnRadius =
    tokens.shape.buttonSilhouette === 'sharp-underline'
      ? `${tokens.shape.radiusSmPx}px`
      : tokens.shape.buttonSilhouette === 'pill-tactile'
        ? '9999px'
        : `${tokens.shape.radiusMdPx}px`;

  const cardBorderStyle =
    tokens.shape.cardSilhouette === 'borderless-gallery'
      ? `0px solid transparent`
      : `${tokens.shape.borderWidthPx}px solid var(--dir-border)`;

  const css = `
:root {
  --dir-surface: ${tokens.colors.surface};
  --dir-surface-elevated: ${tokens.colors.surfaceElevated};
  --dir-surface-subtle: ${tokens.colors.surfaceSubtle};
  --dir-ink: ${tokens.colors.ink};
  --dir-ink-muted: ${tokens.colors.inkMuted};
  --dir-primary: ${tokens.colors.primary};
  --dir-on-primary: ${tokens.colors.onPrimary};
  --dir-accent: ${tokens.colors.accent};
  --dir-border: ${tokens.colors.border};
  --dir-font-display: ${tokens.typography.displayFont};
  --dir-font-body: ${tokens.typography.bodyFont};
  --dir-font-mono: ${tokens.typography.monoFont};
  --dir-radius-sm: ${tokens.shape.radiusSmPx}px;
  --dir-radius-md: ${tokens.shape.radiusMdPx}px;
  --dir-radius-lg: ${tokens.shape.radiusLgPx}px;
  --dir-btn-radius: ${btnRadius};
  --dir-border-w: ${tokens.shape.borderWidthPx}px;
  --dir-shadow: ${shadowValue};
  --dir-card-pad: ${tokens.spacing.cardPaddingPx}px;
  --dir-section-gap: ${tokens.spacing.sectionGapPx}px;
  --dir-grid-gap: ${tokens.spacing.gridGapPx}px;
  --dir-motion-fast: ${tokens.motion.durationFastMs}ms;
  --dir-motion-normal: ${tokens.motion.durationNormalMs}ms;
  --dir-ease: ${tokens.motion.easing};
  --dir-press-scale: ${tokens.motion.pressScale};
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--dir-surface);
  color: var(--dir-ink);
  font-family: var(--dir-font-body);
  font-size: ${tokens.typography.bodySizePx}px;
  line-height: ${tokens.typography.lineHeight};
  -webkit-font-smoothing: antialiased;
}
.proto-shell { max-width: 1280px; margin: 0 auto; padding: 24px; transition: max-width var(--dir-motion-normal) var(--dir-ease); }
.proto-shell[data-viewport="mobile"] { max-width: 390px; padding: 14px; border-left: 1px solid var(--dir-border); border-right: 1px solid var(--dir-border); min-height: 100vh; }
.proto-topbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--dir-border); }
.proto-brand { font-family: var(--dir-font-display); font-weight: 700; letter-spacing: ${tokens.typography.letterSpacingDisplay}; font-size: 1.15rem; }
.proto-controls { display: flex; gap: 8px; flex-wrap: wrap; }
.proto-chip { background: var(--dir-surface-subtle); color: var(--dir-ink); border: 1px solid var(--dir-border); border-radius: var(--dir-radius-sm); padding: 6px 10px; font-size: 0.8rem; cursor: pointer; }
.proto-chip[aria-pressed="true"] { background: var(--dir-primary); color: var(--dir-on-primary); border-color: var(--dir-primary); }
.proto-hero {
  display: grid;
  grid-template-columns: ${tokens.layout.heroAlignment === 'asymmetric-split' ? '1.35fr 0.65fr' : tokens.layout.heroAlignment === 'rail-dashboard' ? '220px 1fr' : '1fr'};
  gap: var(--dir-grid-gap);
  margin-top: var(--dir-section-gap);
  padding: ${tokens.spacing.cardPaddingPx + 6}px;
  background: var(--dir-surface-elevated);
  border: ${cardBorderStyle};
  border-radius: var(--dir-radius-lg);
  box-shadow: var(--dir-shadow);
  text-align: ${tokens.layout.heroAlignment === 'centered-focused' ? 'center' : 'left'};
}
.proto-shell[data-viewport="mobile"] .proto-hero { grid-template-columns: 1fr; padding: var(--dir-card-pad); }
.proto-eyebrow { font-family: var(--dir-font-mono); font-size: 0.75rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dir-accent); margin-bottom: 8px; }
h1 { font-family: var(--dir-font-display); font-size: ${(tokens.typography.bodySizePx * tokens.typography.headingScaleRatio * 1.45).toFixed(1)}px; line-height: 1.2; letter-spacing: ${tokens.typography.letterSpacingDisplay}; margin: 0 0 12px; }
.proto-sub { color: var(--dir-ink-muted); margin: 0 0 20px; max-width: 56ch; }
.proto-actions { display: flex; gap: 10px; flex-wrap: wrap; justify-content: ${tokens.layout.heroAlignment === 'centered-focused' ? 'center' : 'flex-start'}; }
.btn-primary {
  background: var(--dir-primary); color: var(--dir-on-primary); border: var(--dir-border-w) solid var(--dir-primary);
  border-radius: var(--dir-btn-radius); padding: 12px 20px; font-weight: 600; cursor: pointer; min-height: 44px;
  transition: transform var(--dir-motion-fast) var(--dir-ease), opacity var(--dir-motion-fast) var(--dir-ease);
}
.btn-primary:active { transform: scale(var(--dir-press-scale)); }
.btn-secondary {
  background: transparent; color: var(--dir-ink); border: var(--dir-border-w) solid var(--dir-border);
  border-radius: var(--dir-btn-radius); padding: 12px 18px; font-weight: 500; cursor: pointer; min-height: 44px;
  transition: transform var(--dir-motion-fast) var(--dir-ease), background-color var(--dir-motion-fast) var(--dir-ease);
}
.btn-primary:focus-visible, .btn-secondary:focus-visible, .tab-btn:focus-visible, .proto-chip:focus-visible {
  outline: 2px solid var(--dir-primary); outline-offset: 2px;
}
.proto-tabs { display: flex; gap: 8px; margin-top: var(--dir-section-gap); border-bottom: 1px solid var(--dir-border); padding-bottom: 8px; }
.tab-btn { background: transparent; border: none; color: var(--dir-ink-muted); padding: 8px 14px; border-radius: var(--dir-radius-sm); cursor: pointer; font-weight: 600; }
.tab-btn[aria-selected="true"] { background: var(--dir-surface-subtle); color: var(--dir-ink); border-bottom: 2px solid var(--dir-primary); }
.proto-grid {
  display: grid;
  grid-template-columns: repeat(${tokens.layout.desktopColumns}, minmax(0, 1fr));
  gap: var(--dir-grid-gap);
  margin-top: 20px;
}
.proto-shell[data-viewport="mobile"] .proto-grid { grid-template-columns: 1fr; }
.item-card {
  background: var(--dir-surface-elevated);
  border: ${cardBorderStyle};
  border-radius: var(--dir-radius-md);
  padding: var(--dir-card-pad);
  box-shadow: var(--dir-shadow);
  display: flex; flex-direction: column; gap: 10px;
  transition: transform var(--dir-motion-normal) var(--dir-ease);
}
.item-card:hover { transform: translateY(-2px); }
.item-media {
  aspect-ratio: ${tokens.layout.mediaAspectRatio};
  border-radius: var(--dir-radius-sm);
  background: var(--dir-surface-subtle);
  display: flex; align-items: flex-end; justify-content: space-between; padding: 12px;
}
.item-price { font-family: var(--dir-font-mono); font-variant-numeric: tabular-nums; font-weight: 700; font-size: 1.05rem; }
.item-meta { font-size: 0.82rem; color: var(--dir-ink-muted); }
.proto-footer { margin-top: var(--dir-section-gap); padding-top: 16px; border-top: 1px solid var(--dir-border); font-size: 0.84rem; color: var(--dir-ink-muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.toast-banner { position: fixed; bottom: 20px; right: 20px; background: var(--dir-ink); color: var(--dir-surface); padding: 12px 16px; border-radius: var(--dir-radius-md); opacity: 0; pointer-events: none; transition: opacity var(--dir-motion-fast) var(--dir-ease); }
.toast-banner[data-open="true"] { opacity: 1; }
@media (max-width: 640px) {
  .proto-hero { grid-template-columns: 1fr; }
  .proto-grid { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
}`.trim();

  const js = `
(function () {
  const shell = document.getElementById('proto-shell');
  const toast = document.getElementById('proto-toast');
  const countEl = document.getElementById('proto-selection-count');
  let selectedCount = 0;

  function showToast(msg) {
    if (!toast) return;
    toast.textContent = msg;
    toast.setAttribute('data-open', 'true');
    setTimeout(() => toast.setAttribute('data-open', 'false'), 1800);
  }

  document.querySelectorAll('[data-set-viewport]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const vp = btn.getAttribute('data-set-viewport');
      if (shell && vp) shell.setAttribute('data-viewport', vp);
      document.querySelectorAll('[data-set-viewport]').forEach((b) =>
        b.setAttribute('aria-pressed', String(b === btn))
      );
    });
  });

  document.querySelectorAll('.tab-btn').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((t) =>
        t.setAttribute('aria-selected', String(t === tab))
      );
      showToast('Switched view: ' + tab.textContent);
    });
  });

  document.querySelectorAll('[data-action="select-item"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedCount += 1;
      if (countEl) countEl.textContent = String(selectedCount);
      showToast('Added: ' + (btn.getAttribute('data-item-title') || 'Item'));
    });
  });
})();`.trim();

  const renderHtml = (viewport: 'desktop' | 'mobile'): string => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${viewport === 'mobile' ? '390' : '1280'}, initial-scale=1" />
  <title>${escapeHtml(content.serviceTitle)} — ${escapeHtml(label)} (${escapeHtml(concept)})</title>
  <style>${css}</style>
</head>
<body data-direction-id="${escapeHtml(id)}" data-layout-grammar="${escapeHtml(tokens.layout.grammar)}">
  <div id="proto-shell" class="proto-shell" data-viewport="${viewport}">
    <header class="proto-topbar">
      <div class="proto-brand">${escapeHtml(content.serviceTitle)} · <span>${escapeHtml(label)}</span></div>
      <nav class="proto-controls" aria-label="Prototype viewport switcher">
        <button type="button" class="proto-chip" data-set-viewport="desktop" aria-pressed="${viewport === 'desktop'}">Desktop 1280px</button>
        <button type="button" class="proto-chip" data-set-viewport="mobile" aria-pressed="${viewport === 'mobile'}">Mobile 390px</button>
        <span class="proto-chip" aria-live="polite">Selected: <strong id="proto-selection-count">0</strong></span>
      </nav>
    </header>
    <main>
      <section class="proto-hero" aria-label="Featured overview">
        <div>
          <div class="proto-eyebrow">${escapeHtml(content.eyebrow)} · ${escapeHtml(concept)}</div>
          <h1>${escapeHtml(content.headline)}</h1>
          <p class="proto-sub">${escapeHtml(content.subheadline)}</p>
          <div class="proto-actions">
            <button type="button" class="btn-primary" data-action="select-item" data-item-title="${escapeHtml(content.items[0]?.title ?? 'Featured')}">${escapeHtml(content.primaryCta)}</button>
            <button type="button" class="btn-secondary">${escapeHtml(content.secondaryCta)}</button>
          </div>
        </div>
        <aside aria-label="Direction signature">
          <div class="proto-eyebrow">STRUCTURE</div>
          <p class="item-meta">Grammar: ${escapeHtml(tokens.layout.grammar)}</p>
          <p class="item-meta">Density: ${escapeHtml(tokens.spacing.density)} (${tokens.spacing.cardPaddingPx}px pad)</p>
          <p class="item-meta">Elevation: ${escapeHtml(tokens.shape.elevation)}</p>
          <p class="item-meta">Motion: ${escapeHtml(tokens.motion.dynamics)} (${tokens.motion.durationNormalMs}ms)</p>
        </aside>
      </section>
      <div class="proto-tabs" role="tablist" aria-label="Service sections">
        ${content.tabs.map((tab, idx) => `<button type="button" class="tab-btn" role="tab" aria-selected="${idx === 0}">${escapeHtml(tab)}</button>`).join('\n        ')}
      </div>
      <section class="proto-grid" aria-label="Service items">
        ${content.items
          .map(
            (item) => `<article class="item-card">
          <div class="item-media" style="${item.swatchColor ? `border-bottom: 4px solid ${escapeHtml(item.swatchColor)};` : ''}">
            <span class="item-meta">${escapeHtml(item.meta)}</span>
          </div>
          <h2>${escapeHtml(item.title)}</h2>
          <p class="item-meta">${escapeHtml(item.subtitle)}</p>
          <div class="item-price" data-numeric="true">${escapeHtml(item.price)}</div>
          <button type="button" class="btn-secondary" data-action="select-item" data-item-title="${escapeHtml(item.title)}">${escapeHtml(content.primaryCta)}</button>
        </article>`,
          )
          .join('\n        ')}
      </section>
    </main>
    <footer class="proto-footer">
      <span>${escapeHtml(content.reassuranceNote)}</span>
      <span>Direction ${escapeHtml(label)} · ${escapeHtml(concept)}</span>
    </footer>
  </div>
  <div id="proto-toast" class="toast-banner" role="status" aria-live="polite"></div>
  <script>${js}</script>
</body>
</html>`;

  const desktopHtml = renderHtml('desktop');
  const mobileHtml = renderHtml('mobile');

  return {
    css,
    js,
    prototypeHtml: desktopHtml,
    desktopHtml,
    mobileHtml,
  };
}

export function generateThreeDirections(context: DirectionGenerationContext): DirectionCandidate[] {
  const brand = context.brand ?? generateBrandIdentity(context.brief);
  const culture = buildCultureProfile(context.brief.locale, context.brief.domain);
  const typo = buildTypographySystem(brand, culture);
  const content = buildSharedServiceContent(context.brief, brand);

  const specs: Array<{
    id: string;
    label: string;
    concept: string;
    summary: string;
    tokens: DirectionDesignTokens;
  }> = [
    {
      id: 'direction-a',
      label: 'Direction A',
      concept: 'Editorial Atelier',
      summary: 'High-contrast serif typography, airy gallery spacing, sharp borderless silhouettes, asymmetric magazine layout, and calm decelerated motion.',
      tokens: {
        colors: {
          surface: brand.palette.surface,
          surfaceElevated: brand.palette.surfaceElevated,
          surfaceSubtle: brand.palette.surfaceSubtle,
          ink: brand.palette.ink,
          inkMuted: brand.palette.inkMuted,
          primary: brand.palette.primary,
          onPrimary: brand.palette.onPrimary,
          accent: brand.palette.accent,
          border: brand.palette.border,
        },
        typography: {
          displayFont: '"Fraunces", "Shippori Mincho", "Noto Serif KR", Georgia, serif',
          bodyFont: typo.primaryBodyFont.fallbackStack,
          monoFont: typo.monoFont.fallbackStack,
          headingScaleRatio: 1.55,
          bodySizePx: 16,
          lineHeight: 1.72,
          letterSpacingDisplay: '-0.03em',
        },
        spacing: {
          density: 'airy',
          baseUnitPx: 8,
          cardPaddingPx: 28,
          sectionGapPx: 40,
          gridGapPx: 28,
        },
        shape: {
          radiusSmPx: 0,
          radiusMdPx: 2,
          radiusLgPx: 4,
          borderWidthPx: 1,
          elevation: 'flat-hairline',
          buttonSilhouette: 'sharp-underline',
          cardSilhouette: 'borderless-gallery',
        },
        layout: {
          grammar: 'editorial-asymmetric-magazine',
          desktopColumns: 2,
          heroAlignment: 'asymmetric-split',
          mediaAspectRatio: '4 / 5',
        },
        motion: {
          dynamics: 'calm-decelerate',
          durationFastMs: 200,
          durationNormalMs: 360,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pressScale: 0.99,
        },
      },
    },
    {
      id: 'direction-b',
      label: 'Direction B',
      concept: 'Soft Modular Minimal',
      summary: 'Clean geometric sans typography, balanced density, softly elevated rounded cards, centered structured 3-column modular grid, and natural responsive transitions.',
      tokens: {
        colors: {
          surface: '#F7F8FA',
          surfaceElevated: '#FFFFFF',
          surfaceSubtle: '#ECEFF4',
          ink: '#171B22',
          inkMuted: '#535C6B',
          primary: brand.palette.secondary,
          onPrimary: '#FFFFFF',
          accent: brand.palette.primary,
          border: '#DCE2EB',
        },
        typography: {
          displayFont: '"Plus Jakarta Sans", "Pretendard Variable", "Noto Sans JP", sans-serif',
          bodyFont: '"IBM Plex Sans", "Pretendard Variable", "Noto Sans JP", sans-serif',
          monoFont: typo.monoFont.fallbackStack,
          headingScaleRatio: 1.32,
          bodySizePx: 15,
          lineHeight: 1.58,
          letterSpacingDisplay: '-0.015em',
        },
        spacing: {
          density: 'balanced',
          baseUnitPx: 6,
          cardPaddingPx: 20,
          sectionGapPx: 28,
          gridGapPx: 18,
        },
        shape: {
          radiusSmPx: 6,
          radiusMdPx: 12,
          radiusLgPx: 16,
          borderWidthPx: 1,
          elevation: 'soft-layered',
          buttonSilhouette: 'balanced-rounded',
          cardSilhouette: 'clean-elevated',
        },
        layout: {
          grammar: 'structured-modular-grid',
          desktopColumns: 3,
          heroAlignment: 'centered-focused',
          mediaAspectRatio: '4 / 3',
        },
        motion: {
          dynamics: 'natural-responsive',
          durationFastMs: 140,
          durationNormalMs: 220,
          easing: 'cubic-bezier(0.2, 0, 0, 1)',
          pressScale: 0.97,
        },
      },
    },
    {
      id: 'direction-c',
      label: 'Direction C',
      concept: 'Tactile Kinetic Compact',
      summary: 'Expressive display + monospace typography, high-efficiency compact density, tactile framed borders with pill CTAs, rail-split layout, and snappy spring feedback.',
      tokens: {
        colors: {
          surface: '#F4F1EA',
          surfaceElevated: '#FFFDF8',
          surfaceSubtle: '#E8E2D5',
          ink: '#161412',
          inkMuted: '#4C463E',
          primary: '#161412',
          onPrimary: '#FFFDF8',
          accent: brand.palette.primary,
          border: '#161412',
        },
        typography: {
          displayFont: '"Space Grotesk", "Zen Kaku Gothic New", "Pretendard Variable", sans-serif',
          bodyFont: '"JetBrains Mono", "Noto Sans JP", monospace',
          monoFont: typo.monoFont.fallbackStack,
          headingScaleRatio: 1.24,
          bodySizePx: 14,
          lineHeight: 1.48,
          letterSpacingDisplay: '0em',
        },
        spacing: {
          density: 'dense',
          baseUnitPx: 4,
          cardPaddingPx: 14,
          sectionGapPx: 18,
          gridGapPx: 12,
        },
        shape: {
          radiusSmPx: 4,
          radiusMdPx: 8,
          radiusLgPx: 10,
          borderWidthPx: 2,
          elevation: 'tactile-framed',
          buttonSilhouette: 'pill-tactile',
          cardSilhouette: 'framed-compact',
        },
        layout: {
          grammar: 'compact-rail-split',
          desktopColumns: 3,
          heroAlignment: 'rail-dashboard',
          mediaAspectRatio: '16 / 9',
        },
        motion: {
          dynamics: 'snappy-spring',
          durationFastMs: 95,
          durationNormalMs: 165,
          easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
          pressScale: 0.94,
        },
      },
    },
  ];

  return specs.map((entry) => {
    const bundle = buildPrototypeBundle(entry.id, entry.label, entry.concept, entry.tokens, content);
    return {
      id: entry.id,
      label: entry.label,
      concept: entry.concept,
      summary: entry.summary,
      tokens: entry.tokens,
      sharedContent: content,
      prototypeHtml: bundle.prototypeHtml,
      viewports: {
        desktop: { width: 1280, html: bundle.desktopHtml },
        mobile: { width: 390, html: bundle.mobileHtml },
      },
      interactiveFeatures: ['viewport-switcher-1280-390', 'tab-navigation', 'item-selection-counter', 'live-toast-feedback'],
      css: bundle.css,
      js: bundle.js,
    };
  });
}

export function validateDirectionDiversity(
  candidates: readonly DirectionCandidate[],
): DirectionDiversityReport {
  if (candidates.length < 2) {
    return {
      valid: false,
      isColorOnlyClone: false,
      minimumPairwiseDistance: 0,
      pairwise: [],
      reasons: ['At least 2 direction candidates are required for diversity validation.'],
    };
  }

  const pairwise: PairwiseDiversityScore[] = [];
  const reasons: string[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const a = candidates[i]!;
      const b = candidates[j]!;

      const changedAxes: string[] = [];
      const unchangedAxes: string[] = [];

      // 1. Typography system
      const typoDiff =
        a.tokens.typography.displayFont !== b.tokens.typography.displayFont ||
        Math.abs(a.tokens.typography.headingScaleRatio - b.tokens.typography.headingScaleRatio) >= 0.12;
      (typoDiff ? changedAxes : unchangedAxes).push('typography');

      // 2. Spacing & density
      const densityDiff =
        a.tokens.spacing.density !== b.tokens.spacing.density ||
        Math.abs(a.tokens.spacing.cardPaddingPx - b.tokens.spacing.cardPaddingPx) >= 6;
      (densityDiff ? changedAxes : unchangedAxes).push('density');

      // 3. Radius & elevation / silhouette
      const shapeDiff =
        a.tokens.shape.elevation !== b.tokens.shape.elevation ||
        a.tokens.shape.buttonSilhouette !== b.tokens.shape.buttonSilhouette ||
        a.tokens.shape.cardSilhouette !== b.tokens.shape.cardSilhouette ||
        Math.abs(a.tokens.shape.radiusMdPx - b.tokens.shape.radiusMdPx) >= 4;
      (shapeDiff ? changedAxes : unchangedAxes).push('shape-and-elevation');

      // 4. Layout grammar
      const layoutDiff =
        a.tokens.layout.grammar !== b.tokens.layout.grammar ||
        a.tokens.layout.heroAlignment !== b.tokens.layout.heroAlignment ||
        a.tokens.layout.desktopColumns !== b.tokens.layout.desktopColumns;
      (layoutDiff ? changedAxes : unchangedAxes).push('layout-grammar');

      // 5. Interaction & motion dynamics
      const motionDiff =
        a.tokens.motion.dynamics !== b.tokens.motion.dynamics ||
        Math.abs(a.tokens.motion.durationNormalMs - b.tokens.motion.durationNormalMs) >= 50;
      (motionDiff ? changedAxes : unchangedAxes).push('motion-dynamics');

      const structuralDistance = Number((changedAxes.length / 5).toFixed(2));
      const colorChanged =
        a.tokens.colors.primary !== b.tokens.colors.primary ||
        a.tokens.colors.surface !== b.tokens.colors.surface;
      const isColorOnlyClone = changedAxes.length <= 1 && (colorChanged || changedAxes.length === 0);

      if (isColorOnlyClone) {
        reasons.push(
          `Pair (${a.id}, ${b.id}) rejected as color-only clone: only ${changedAxes.length}/5 non-color structural axes differ (unchanged: ${unchangedAxes.join(', ')}).`,
        );
      } else if (structuralDistance < 0.6) {
        reasons.push(
          `Pair (${a.id}, ${b.id}) has insufficient structural divergence (${changedAxes.length}/5 axes; minimum 3/5 required).`,
        );
      }

      pairwise.push({
        pair: [a.id, b.id],
        structuralDistance,
        changedAxes,
        unchangedAxes,
        isColorOnlyClone,
      });
    }
  }

  const minimumPairwiseDistance = Math.min(...pairwise.map((p) => p.structuralDistance));
  const anyColorOnlyClone = pairwise.some((p) => p.isColorOnlyClone);
  const valid = !anyColorOnlyClone && minimumPairwiseDistance >= 0.6;

  return {
    valid,
    isColorOnlyClone: anyColorOnlyClone,
    minimumPairwiseDistance,
    pairwise,
    reasons,
  };
}

export function remixDirections(
  candidates: readonly DirectionCandidate[],
  selection: RemixSelection,
): RemixResult {
  const byId = new Map<string, DirectionCandidate>(candidates.map((c) => [c.id, c]));
  const pick = (id: string | undefined, fallback: DirectionCandidate): DirectionCandidate => {
    if (!id) return fallback;
    const found = byId.get(id);
    if (!found) {
      throw new Error(`Unknown candidate id in remix selection: "${id}"`);
    }
    return found;
  };

  const base = byId.get(selection.atmosphereFrom);
  if (!base) {
    throw new Error(`Unknown atmosphereFrom candidate id: "${selection.atmosphereFrom}"`);
  }

  const typoSource = pick(selection.typographyFrom, base);
  const buttonSource = pick(selection.buttonsFrom, base);
  const cardSource = pick(selection.cardsFrom, base);
  const layoutSource = pick(selection.layoutFrom, base);
  const colorSource = pick(selection.colorsFrom, base);
  const motionSource = pick(selection.motionFrom, base);

  const tokens: DirectionDesignTokens = {
    colors: { ...colorSource.tokens.colors },
    typography: { ...typoSource.tokens.typography },
    spacing: { ...base.tokens.spacing },
    shape: {
      ...base.tokens.shape,
      buttonSilhouette: buttonSource.tokens.shape.buttonSilhouette,
      cardSilhouette: cardSource.tokens.shape.cardSilhouette,
      radiusMdPx: cardSource.tokens.shape.radiusMdPx,
      radiusLgPx: cardSource.tokens.shape.radiusLgPx,
      elevation: cardSource.tokens.shape.elevation,
      borderWidthPx: cardSource.tokens.shape.borderWidthPx,
    },
    layout: { ...layoutSource.tokens.layout },
    motion: { ...motionSource.tokens.motion },
  };

  const conflictsDetected: RemixConflict[] = [];
  const reconciliations: string[] = [];

  // Rule conflict 1: Sharp editorial atmosphere vs heavy framed/pill silhouettes
  if (
    base.tokens.shape.radiusSmPx === 0 &&
    (buttonSource.tokens.shape.buttonSilhouette === 'pill-tactile' || cardSource.tokens.shape.borderWidthPx >= 2)
  ) {
    conflictsDetected.push({
      code: 'SILHOUETTE_GEOMETRY_CLASH',
      severity: 'resolved',
      description: `Sharp editorial atmosphere from "${base.id}" clashed with tactile 2px/pill silhouettes from "${buttonSource.id}"/"${cardSource.id}".`,
      resolution: 'Moderated card border width to 1px and harmonized button radius to balanced 8px so silhouettes cohere.',
    });
    tokens.shape.borderWidthPx = 1;
    tokens.shape.radiusSmPx = 4;
    tokens.shape.radiusMdPx = Math.min(tokens.shape.radiusMdPx, 10);
    reconciliations.push('Harmonized corner radii and border stroke width across atmosphere, buttons, and cards.');
  }

  // Rule conflict 2: Dense layout paired with oversized airy typography
  if (tokens.layout.grammar === 'compact-rail-split' && tokens.typography.headingScaleRatio >= 1.5) {
    conflictsDetected.push({
      code: 'DENSITY_TYPOGRAPHY_CLASH',
      severity: 'resolved',
      description: `Compact rail layout from "${layoutSource.id}" clashed with large editorial heading ratio (${tokens.typography.headingScaleRatio}) from "${typoSource.id}".`,
      resolution: 'Stepped heading scale ratio down to 1.32 and card padding to 18px to prevent headline crowding.',
    });
    tokens.typography.headingScaleRatio = 1.32;
    tokens.spacing.cardPaddingPx = 18;
    reconciliations.push('Adjusted heading scale ratio for compact layout legibility.');
  }

  // Rule conflict 3: Motion adjustment
  if (selection.motionAdjustment === 'more-restrained') {
    tokens.motion = {
      dynamics: 'calm-decelerate',
      durationFastMs: Math.max(120, Math.round(tokens.motion.durationFastMs * 1.15)),
      durationNormalMs: Math.max(200, Math.round(tokens.motion.durationNormalMs * 1.1)),
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      pressScale: 0.985,
    };
    reconciliations.push('Moderated motion into restrained ease-out curve with minimal press scale.');
  } else if (selection.motionAdjustment === 'more-expressive') {
    tokens.motion = {
      dynamics: 'snappy-spring',
      durationFastMs: Math.min(130, tokens.motion.durationFastMs),
      durationNormalMs: Math.min(200, tokens.motion.durationNormalMs),
      easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      pressScale: 0.95,
    };
    reconciliations.push('Increased tactile spring overshoot for more expressive interactive feedback.');
  }

  if (selection.densityAdjustment === 'more-airy') {
    tokens.spacing.density = 'airy';
    tokens.spacing.cardPaddingPx = Math.max(24, tokens.spacing.cardPaddingPx + 6);
    tokens.spacing.sectionGapPx = Math.max(36, tokens.spacing.sectionGapPx + 8);
    reconciliations.push('Expanded spacing scale for airier visual breathing room.');
  } else if (selection.densityAdjustment === 'more-dense') {
    tokens.spacing.density = 'dense';
    tokens.spacing.cardPaddingPx = Math.max(12, tokens.spacing.cardPaddingPx - 6);
    tokens.spacing.sectionGapPx = Math.max(18, tokens.spacing.sectionGapPx - 8);
    reconciliations.push('Compacted spacing scale for higher information density.');
  }

  const id = `remix-${base.id}-${buttonSource.id}-${cardSource.id}`;
  const label = 'Remixed Direction';
  const concept = `${base.concept} + ${buttonSource.concept} Controls`;
  const bundle = buildPrototypeBundle(id, label, concept, tokens, base.sharedContent);

  return {
    candidate: {
      id,
      label,
      concept,
      summary: `Coherent remix combining ${base.id} atmosphere, ${buttonSource.id} buttons, ${cardSource.id} cards, and ${motionSource.id} motion.`,
      tokens,
      sharedContent: base.sharedContent,
      prototypeHtml: bundle.prototypeHtml,
      viewports: {
        desktop: { width: 1280, html: bundle.desktopHtml },
        mobile: { width: 390, html: bundle.mobileHtml },
      },
      interactiveFeatures: [...base.interactiveFeatures, 'remixed-coherence-checked'],
      css: bundle.css,
      js: bundle.js,
    },
    sourceMap: {
      atmosphere: base.id,
      typography: typoSource.id,
      buttons: buttonSource.id,
      cards: cardSource.id,
      layout: layoutSource.id,
      colors: colorSource.id,
      motion: motionSource.id,
    },
    conflictsDetected,
    reconciliations,
  };
}

interface CueRule {
  id: string;
  pattern: RegExp;
  summary: string;
  apply: (
    tokens: Map<string, TokenEntry>,
    deltas: {
      token: EmotionalDeltaItem[];
      layout: EmotionalDeltaItem[];
      motion: EmotionalDeltaItem[];
      typography: EmotionalDeltaItem[];
    },
  ) => void;
}

function setOrAddToken(
  map: Map<string, TokenEntry>,
  name: string,
  category: TokenEntry['category'],
  newValue: string,
  reason: string,
  targetList: EmotionalDeltaItem[],
  deltaCategory: EmotionalDeltaItem['category'],
): void {
  const existing = map.get(name);
  const before = existing ? String(existing.value) : '(unset)';
  map.set(name, {
    id: existing?.id ?? name.replace(/\./g, '-'),
    name,
    category,
    tier: existing?.tier ?? 'semantic',
    value: newValue,
    description: existing?.description ?? reason,
  });
  targetList.push({
    category: deltaCategory,
    property: name,
    before,
    after: newValue,
    reason,
  });
}

const EMOTIONAL_CUE_RULES: readonly CueRule[] = [
  {
    id: 'too-ai-like',
    pattern: /너무\s*ai|ai\s*같|ai가\s*만든|too\s*ai|ai-like|generic\s*ai|aiっぽい/i,
    summary: 'Remove default AI SaaS clichés (purple gradients, excessive glow/blur, pill-card overuse) in favor of grounded ink/paper contrast and deliberate hierarchy.',
    apply: (tokens, deltas) => {
      setOrAddToken(tokens, 'color.brand.primary', 'color', '#1D3557', 'Replace generic violet/indigo default with grounded deep ink blue', deltas.token, 'token');
      setOrAddToken(tokens, 'color.surface.gradient', 'color', 'none', 'Remove ungrounded purple/glass decorative gradients', deltas.token, 'token');
      setOrAddToken(tokens, 'radius.md', 'radius', '6px', 'Reduce overly bubbly card radius to intentional 6px', deltas.token, 'token');
      setOrAddToken(tokens, 'layout.cardUsage', 'custom', 'hairline-sections-first', 'Replace repetitive boxed cards with structured hairline sections', deltas.layout, 'layout');
      setOrAddToken(tokens, 'typography.font.display', 'typography', '"Fraunces", "Noto Serif KR", Georgia, serif', 'Swap default Inter-everywhere pairing for distinctive display/body contrast', deltas.typography, 'typography');
    },
  },
  {
    id: 'more-japanese-service',
    pattern: /일본\s*서비스|일본스럽|japanese\s*service|japan\s*style|日本サービス|日本っぽ/i,
    summary: 'Adopt Japanese service ergonomics: strict CJK line-breaking, warm clean neutrals, clear tax-included price/badge structure, and compact scannable detail density.',
    apply: (tokens, deltas) => {
      setOrAddToken(tokens, 'typography.font.body', 'typography', '"Noto Sans JP", "Hiragino Kaku Gothic ProN", sans-serif', 'Apply Japanese-native readability font stack', deltas.typography, 'typography');
      setOrAddToken(tokens, 'typography.lineBreak', 'typography', 'strict', 'Enable Japanese kinsoku shori (line-break: strict)', deltas.typography, 'typography');
      setOrAddToken(tokens, 'typography.lineHeight.body', 'typography', '1.7', 'Give Japanese kanji/kana comfortable vertical breathing room', deltas.typography, 'typography');
      setOrAddToken(tokens, 'layout.density', 'spacing', 'balanced-informative', 'Organize specification, review, and pricing clarity cleanly', deltas.layout, 'layout');
      setOrAddToken(tokens, 'color.surface.default', 'color', '#FAF9F7', 'Use calm warm-white ground common in high-trust Japanese retail/services', deltas.token, 'token');
    },
  },
  {
    id: 'luxury-not-old',
    pattern: /고급스럽지만\s*올드|고급.*모던|luxur.*not\s*old|modern\s*luxury|高級感.*古くなく/i,
    summary: 'Achieve contemporary luxury through crisp ink-on-porcelain contrast, refined modern serif paired with clean sans, minimal 2-4px geometry, and quiet motion.',
    apply: (tokens, deltas) => {
      setOrAddToken(tokens, 'color.surface.default', 'color', '#FCFBF9', 'Use crisp warm porcelain rather than heavy dark gold/beige', deltas.token, 'token');
      setOrAddToken(tokens, 'color.brand.primary', 'color', '#1A1A1A', 'Anchor luxury in architectural obsidian ink instead of dated ornate gold', deltas.token, 'token');
      setOrAddToken(tokens, 'radius.md', 'radius', '2px', 'Architectural sharp edges communicate editorial modernity', deltas.token, 'token');
      setOrAddToken(tokens, 'typography.font.display', 'typography', '"Plus Jakarta Sans", "Pretendard Variable", sans-serif', 'Keep display forms modern and geometric with generous tracking', deltas.typography, 'typography');
      setOrAddToken(tokens, 'motion.duration.normal', 'motion', '280ms', 'Smooth, unhurried ease-out motion without sluggishness', deltas.motion, 'motion');
    },
  },
  {
    id: 'snappy-tactile-interaction',
    pattern: /쫀득|탄력|snappy|springy|tactile\s*interaction|もちっと|気持ちいい/i,
    summary: 'Introduce tactile spring response with crisp press feedback (scale 0.96), snappy 130ms response, and slight overshoot easing.',
    apply: (tokens, deltas) => {
      setOrAddToken(tokens, 'motion.duration.fast', 'motion', '130ms', 'Tighten immediate micro-interaction latency', deltas.motion, 'motion');
      setOrAddToken(tokens, 'motion.easing.emphasized', 'motion', 'cubic-bezier(0.34, 1.56, 0.64, 1)', 'Add calibrated spring overshoot for tactile "쫀득" feel', deltas.motion, 'motion');
      setOrAddToken(tokens, 'motion.spring.stiffness', 'motion', '390', 'High-responsiveness spring stiffness', deltas.motion, 'motion');
      setOrAddToken(tokens, 'motion.gesture.pressScale', 'motion', '0.96', 'Noticeable yet controlled active press compression', deltas.motion, 'motion');
    },
  },
  {
    id: 'cramped-stuffy',
    pattern: /답답|좁아|빡빡|cramped|stuffy|cluttered|窮屈/i,
    summary: 'Relieve visual congestion by expanding section/card padding, increasing line-height, thinning borders, and clarifying typographic hierarchy.',
    apply: (tokens, deltas) => {
      setOrAddToken(tokens, 'space.cardPadding', 'spacing', '24px', 'Increase internal card breathing room', deltas.layout, 'layout');
      setOrAddToken(tokens, 'space.sectionGap', 'spacing', '40px', 'Open vertical rhythm between major sections', deltas.layout, 'layout');
      setOrAddToken(tokens, 'typography.lineHeight.body', 'typography', '1.72', 'Open body line-height to reduce visual density', deltas.typography, 'typography');
      setOrAddToken(tokens, 'border.default', 'border', '1px solid rgba(15, 23, 42, 0.08)', 'Soften heavy box outlines that create visual clutter', deltas.token, 'token');
    },
  },
  {
    id: 'too-startup-generic',
    pattern: /스타트업\s*느낌|startup\s*feel|too\s*startup|スタートアップ感/i,
    summary: 'Move away from generic bright-blue/rounded startup templates toward composed institutional restraint, sharper structure, and mature color contrast.',
    apply: (tokens, deltas) => {
      setOrAddToken(tokens, 'color.brand.primary', 'color', '#18362F', 'Replace bright SaaS blue with mature deep pine', deltas.token, 'token');
      setOrAddToken(tokens, 'radius.md', 'radius', '4px', 'Tighten overly playful rounded corners', deltas.token, 'token');
      setOrAddToken(tokens, 'layout.heroStyle', 'custom', 'editorial-structured', 'Replace centered gradient hero + pill badges with structured editorial grid', deltas.layout, 'layout');
    },
  },
  {
    id: 'cute-not-childish',
    pattern: /귀엽지만\s*유치|cute.*not\s*childish|playful.*mature|可愛い.*幼くなく/i,
    summary: 'Balance warmth and charm with adult restraint: soft muted pastels on clean neutrals, subtle 10–12px rounding, clean typography, and gentle micro-springs.',
    apply: (tokens, deltas) => {
      setOrAddToken(tokens, 'color.accent', 'color', '#D48C84', 'Use desaturated terracotta-blush instead of neon candy pink', deltas.token, 'token');
      setOrAddToken(tokens, 'color.surface.default', 'color', '#FDFBF7', 'Warm ivory backdrop grounds playful accents', deltas.token, 'token');
      setOrAddToken(tokens, 'radius.md', 'radius', '12px', 'Friendly rounded corners without oversized cartoon pills', deltas.token, 'token');
      setOrAddToken(tokens, 'motion.easing.standard', 'motion', 'cubic-bezier(0.25, 1.2, 0.5, 1)', 'Gentle buoyant motion without bouncy chaos', deltas.motion, 'motion');
    },
  },
];

function renderTokenPreviewHtml(title: string, tokens: readonly TokenEntry[]): string {
  const find = (name: string, fallback: string): string => {
    const found = tokens.find((t) => t.name === name);
    return found ? String(found.value) : fallback;
  };
  const bg = find('color.surface.default', '#FAFAFA');
  const primary = find('color.brand.primary', '#1E3A5F');
  const radius = find('radius.md', '8px');
  const pad = find('space.cardPadding', '16px');
  const lh = find('typography.lineHeight.body', '1.55');
  const font = find('typography.font.body', 'system-ui, sans-serif');

  return `<section data-preview="${escapeHtml(title)}" style="background:${escapeHtml(bg)};padding:${escapeHtml(pad)};font-family:${escapeHtml(font)};line-height:${escapeHtml(lh)};border-radius:${escapeHtml(radius)};"><h3 style="color:${escapeHtml(primary)};margin:0 0 8px;">${escapeHtml(title)}</h3><button style="background:${escapeHtml(primary)};color:#fff;border:none;border-radius:${escapeHtml(radius)};padding:10px 16px;">Primary Action</button></section>`;
}

export function interpretEmotionalFeedback(
  feedback: string,
  spec: DesignSystemSpec,
): EmotionalFeedbackInterpretation {
  const trimmed = feedback.trim();
  if (!trimmed) {
    throw new Error('Emotional feedback must be non-empty.');
  }

  const tokenMap = new Map<string, TokenEntry>(
    spec.tokens.map((t) => [t.name, { ...t }]),
  );

  const deltas = {
    token: [] as EmotionalDeltaItem[],
    layout: [] as EmotionalDeltaItem[],
    motion: [] as EmotionalDeltaItem[],
    typography: [] as EmotionalDeltaItem[],
  };

  const matchedCues: string[] = [];
  const rationale: string[] = [];

  for (const rule of EMOTIONAL_CUE_RULES) {
    if (rule.pattern.test(trimmed)) {
      matchedCues.push(rule.id);
      rationale.push(rule.summary);
      rule.apply(tokenMap, deltas);
    }
  }

  // Fallback for general softer/warmer/crisper cues if no predefined phrase matched
  if (matchedCues.length === 0) {
    matchedCues.push('general-refinement');
    rationale.push(
      `Interpreted subjective cue "${trimmed}" by calibrating surface contrast, spacing rhythm, and transition smoothness.`,
    );
    setOrAddToken(tokenMap, 'space.cardPadding', 'spacing', '20px', 'Calibrate balanced spatial rhythm', deltas.layout, 'layout');
    setOrAddToken(tokenMap, 'motion.duration.normal', 'motion', '220ms', 'Normalize transition cadence', deltas.motion, 'motion');
    setOrAddToken(tokenMap, 'typography.lineHeight.body', 'typography', '1.62', 'Improve text readability', deltas.typography, 'typography');
  }

  const updatedTokens = [...tokenMap.values()];
  const updatedSpec: DesignSystemSpec = {
    ...spec,
    tokens: updatedTokens,
    decisions: [
      ...spec.decisions,
      {
        id: `decision-feedback-${spec.decisions.length + 1}`,
        title: `Emotional feedback refinement (${matchedCues.join(', ')})`,
        purpose: `Translate subjective feedback "${trimmed}" into measurable design token adjustments.`,
        chosen: rationale.join(' '),
        alternatives: [{ option: 'Keep previous token baseline', rejectedReason: 'Did not address user emotional perception.' }],
        impact: [...deltas.token, ...deltas.layout, ...deltas.motion, ...deltas.typography].map((d) => d.property),
        verificationStatus: 'stale',
        decidedAt: new Date().toISOString(),
      },
    ],
  };

  const allDeltas = [...deltas.token, ...deltas.layout, ...deltas.motion, ...deltas.typography];
  const cssDiff = allDeltas
    .map((d) => `- --${d.property.replace(/\./g, '-')}: ${d.before};\n+ --${d.property.replace(/\./g, '-')}: ${d.after};`)
    .join('\n');

  return {
    feedback: trimmed,
    matchedCues,
    interpretation: rationale.join(' '),
    rationale,
    tokenDeltas: deltas.token,
    layoutDeltas: deltas.layout,
    motionDeltas: deltas.motion,
    typographyDeltas: deltas.typography,
    updatedSpec,
    beforeAfterPreview: {
      beforeSummary: `${spec.name}: ${spec.tokens.length} tokens prior to "${trimmed}"`,
      afterSummary: `${updatedSpec.name}: ${allDeltas.length} concrete adjustments applied across ${matchedCues.join(', ')}`,
      cssDiff,
      beforeHtml: renderTokenPreviewHtml(`${spec.name} (Before)`, spec.tokens),
      afterHtml: renderTokenPreviewHtml(`${updatedSpec.name} (After)`, updatedSpec.tokens),
    },
  };
}

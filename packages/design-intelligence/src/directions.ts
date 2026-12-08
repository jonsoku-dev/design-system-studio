import type { DesignSystemSpec, TokenEntry } from '@dss/core-graph';
import {
  ARCHETYPE_PROFILES,
  type DesignArchetypeId,
  selectArchetypesForDomain,
  solveAccessibleColorPair,
} from './anti-slop.js';
import type { BrandIdentity } from './architecture-and-brand.js';
import { generateBrandIdentity } from './architecture-and-brand.js';
import {
  buildCultureProfile,
  buildTypographySystem,
  formatLocalizedCurrency,
} from './culture-type-motion-writing.js';
import type { LocaleCode, ProjectBrief } from './types.js';
import { calculateContrastRatio, escapeHtml } from './types.js';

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
  archetype: DesignArchetypeId;
  visualSchool: string;
  designThesis: string;
  forbiddenCliches: string[];
  locale?: LocaleCode;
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

function localeToHtmlLang(locale: LocaleCode | undefined): string {
  const normalized = (locale ?? 'en-US').trim().toLowerCase();
  if (normalized.startsWith('ko')) return 'ko';
  if (normalized.startsWith('ja')) return 'ja';
  if (normalized.startsWith('en')) return 'en';
  const primary = normalized.split('-')[0];
  return primary && /^[a-z]{2,3}$/.test(primary) ? primary : 'en';
}

export function buildSharedServiceContent(
  brief: ProjectBrief,
  brand: BrandIdentity,
): SharedServiceContent {
  const domain = brief.domain.toLowerCase();
  const isJa = brief.locale.toLowerCase().startsWith('ja');
  const isKo = brief.locale.toLowerCase().startsWith('ko');

  if (domain === 'beauty-commerce' || domain === 'beauty') {
    if (isJa) {
      return {
        serviceTitle: brand.name,
        eyebrow: '2026 AUTUMN COLLECTION',
        headline: '素肌に溶け込む、透明感ルージュとセラム',
        subheadline:
          '光を受けるたびに自然な血色感を引き出す、20代のためのエフォートレス・ビューティー。',
        primaryCta: 'カートに追加する',
        secondaryCta: 'カラーを比較する',
        tabs: ['人気アイテム', 'リップ', 'スキンケア'],
        items: [
          {
            id: 'item-1',
            title: 'シルキーグロウ リップティント 04',
            subtitle: 'ローズフィグ · ブルベ/イエベ両用',
            price: formatLocalizedCurrency(2970, 'ja-JP'),
            meta: '★ 4.8 (342件)',
            swatchColor: '#B55B52',
          },
          {
            id: 'item-2',
            title: 'ボタニカル デュー セラム',
            subtitle: '敏感肌対応 · 無香料 40mL',
            price: formatLocalizedCurrency(4400, 'ja-JP'),
            meta: '★ 4.9 (518件)',
            swatchColor: '#D9A78B',
          },
          {
            id: 'item-3',
            title: 'ソフトベール クッションファンデ',
            subtitle: 'SPF40 PA+++ · 02 ポーセリン',
            price: formatLocalizedCurrency(3850, 'ja-JP'),
            meta: '★ 4.7 (209件)',
            swatchColor: '#E3C6B0',
          },
        ],
        reassuranceNote: '全品税込表示 · 3,000円以上で送料無料 · 14日以内返品可能',
      };
    }
    if (isKo) {
      return {
        serviceTitle: brand.name,
        eyebrow: 'SEASONAL CURATION',
        headline: '피부 결을 살리는 투명 글로우 메이크업',
        subheadline:
          '실제 발색과 피부 타입별 리뷰를 한눈에 비교하고 나에게 맞는 컬러를 선택해 보세요.',
        primaryCta: '장바구니 담기',
        secondaryCta: '발색 비교하기',
        tabs: ['베스트', '립 컬러', '스킨케어'],
        items: [
          {
            id: 'item-1',
            title: '실키 글로우 립 틴트 04 로즈피그',
            subtitle: '촉촉한 광택 · 뉴트럴 톤 추천',
            price: formatLocalizedCurrency(24000, brief.locale),
            meta: '★ 4.8 (342)',
            swatchColor: '#B55B52',
          },
          {
            id: 'item-2',
            title: '보태니컬 듀 카밍 세럼 40ml',
            subtitle: '민감성 피부 저자극 테스트 완료',
            price: formatLocalizedCurrency(38000, brief.locale),
            meta: '★ 4.9 (518)',
            swatchColor: '#D9A78B',
          },
          {
            id: 'item-3',
            title: '소프트 베일 쿠션 21호',
            subtitle: '얇은 밀착 · SPF40 PA+++',
            price: formatLocalizedCurrency(32000, brief.locale),
            meta: '★ 4.7 (209)',
            swatchColor: '#E3C6B0',
          },
        ],
        reassuranceNote: '오늘 출발 무료배송 · 개봉 전 14일 무료 교환',
      };
    }
    return {
      serviceTitle: brand.name,
      eyebrow: 'AUTUMN EDIT',
      headline: 'Sheer-buildable pigment and barrier-first skincare',
      subheadline:
        'Compare undertone swatches, dermatologist-tested ingredients, and real wear reviews.',
      primaryCta: 'Add to bag',
      secondaryCta: 'Compare shades',
      tabs: ['Bestsellers', 'Lip Tints', 'Skincare'],
      items: [
        {
          id: 'item-1',
          title: 'Silky Glow Lip Tint 04 Rose Fig',
          subtitle: 'Neutral rose undertone · hydrating glaze',
          price: formatLocalizedCurrency(28, brief.locale),
          meta: '★ 4.8 (342)',
          swatchColor: '#B55B52',
        },
        {
          id: 'item-2',
          title: 'Botanical Dew Barrier Serum 40mL',
          subtitle: 'Fragrance-free · sensitive skin tested',
          price: formatLocalizedCurrency(44, brief.locale),
          meta: '★ 4.9 (518)',
          swatchColor: '#D9A78B',
        },
        {
          id: 'item-3',
          title: 'Soft Veil Cushion SPF40',
          subtitle: 'Shade 02 Porcelain · breathable finish',
          price: formatLocalizedCurrency(38, brief.locale),
          meta: '★ 4.7 (209)',
          swatchColor: '#E3C6B0',
        },
      ],
      reassuranceNote: 'Free shipping over $50 · 30-day shade guarantee',
    };
  }

  if (domain === 'fintech') {
    if (isJa) {
      return {
        serviceTitle: brand.name,
        eyebrow: '資産ポートフォリオ',
        headline: '残高と即時送金をひと目で把握する資産管理',
        subheadline: '手数料・予想残高・認証ステータスを送金前に透明に表示します。',
        primaryCta: '送金する',
        secondaryCta: '取引明細を見る',
        tabs: ['口座一覧', '投資信託', '定期振込'],
        items: [
          {
            id: 'item-1',
            title: '普通預金メイン口座',
            subtitle: '口座番号 ***-8842',
            price: formatLocalizedCurrency(1428000, 'ja-JP'),
            meta: '年利 0.25%',
          },
          {
            id: 'item-2',
            title: 'グローバル配当ETF口座',
            subtitle: '東証 · NASDAQ',
            price: formatLocalizedCurrency(4890000, 'ja-JP'),
            meta: '+4.2% (30日)',
          },
          {
            id: 'item-3',
            title: '緊急予備リザーブ',
            subtitle: '即時出金対応',
            price: formatLocalizedCurrency(950000, 'ja-JP'),
            meta: '年利 0.35%',
          },
        ],
        reassuranceNote: '振込手数料無料 · 預金保険制度対象 · 生体認証保護',
      };
    }
    return {
      serviceTitle: brand.name,
      eyebrow: isKo ? '내 자산 현황' : 'PORTFOLIO OVERVIEW',
      headline: isKo
        ? '한눈에 확인하는 자산과 안전한 즉시 송금'
        : 'Clear balances and verifiable instant transfers',
      subheadline: isKo
        ? '수수료와 예상 잔액을 송금 전에 정확히 안내해 드려요.'
        : 'Transparent fees, tabular precision, and step-by-step verification.',
      primaryCta: isKo ? '송금하기' : 'Send money',
      secondaryCta: isKo ? '거래 내역 보기' : 'View ledger',
      tabs: isKo ? ['전체 계좌', '투자', '자동이체'] : ['Accounts', 'Investments', 'Scheduled'],
      items: [
        {
          id: 'item-1',
          title: isKo ? '생활비 입출금 통장' : 'Primary Checking',
          subtitle: '110-***-8842',
          price: formatLocalizedCurrency(isKo ? 4280500 : 14280, brief.locale),
          meta: '+1.8% APY',
        },
        {
          id: 'item-2',
          title: isKo ? '글로벌 배당 ETF 계좌' : 'Dividend ETF Portfolio',
          subtitle: 'KRX · NASDAQ',
          price: formatLocalizedCurrency(isKo ? 18940000 : 84920, brief.locale),
          meta: '+4.2% (30d)',
        },
        {
          id: 'item-3',
          title: isKo ? '비상금 파킹 통장' : 'Reserve Vault',
          subtitle: 'Instant withdrawal',
          price: formatLocalizedCurrency(isKo ? 6500000 : 26500, brief.locale),
          meta: '+3.1% APY',
        },
      ],
      reassuranceNote: isKo
        ? '이체 수수료 무료 · 예금자보호 대상 · 생체인증 보호'
        : 'Zero transfer fee · FDIC insured · Biometric confirmation',
    };
  }

  if (domain === 'healthcare') {
    return {
      serviceTitle: brand.name,
      eyebrow: isKo ? '환자 케어 포털' : isJa ? '診療ポータル' : 'PATIENT CARE PORTAL',
      headline: isKo
        ? '진료 예약과 검사 결과를 명확하고 안심할 수 있게'
        : isJa
          ? '予約・検査結果・処方を迷わず確認'
          : 'Clear appointments, lab results, and care plans',
      subheadline: isKo
        ? '높은 가독성과 명확한 복약 안내로 환자의 불안을 줄입니다.'
        : isJa
          ? '高コントラストと落ち着いた情報設計で受診手続きを支援します。'
          : 'Calm high-contrast readability for scheduling, prescriptions, and clinician messaging.',
      primaryCta: isKo ? '진료 예약하기' : isJa ? '診療を予約する' : 'Book visit',
      secondaryCta: isKo ? '검사 결과 보기' : isJa ? '検査結果を見る' : 'View lab results',
      tabs: isKo
        ? ['예정 진료', '처방약', '검사 기록']
        : isJa
          ? ['予約', '処方箋', '検査結果']
          : ['Upcoming Visits', 'Prescriptions', 'Lab Results'],
      items: [
        {
          id: 'item-1',
          title: 'Annual Preventive Checkup',
          subtitle: 'Dr. S. Park · Telehealth or Clinic',
          price: '15 min',
          meta: 'Confirmed · Thu 10:00',
        },
        {
          id: 'item-2',
          title: 'Comprehensive Metabolic Panel',
          subtitle: 'All biomarkers within reference range',
          price: '98/100',
          meta: 'Reviewed by clinician',
        },
        {
          id: 'item-3',
          title: 'Prescription Refill Ready',
          subtitle: 'Local pharmacy pickup available',
          price: formatLocalizedCurrency(12, brief.locale),
          meta: '2 refills remaining',
        },
      ],
      reassuranceNote:
        'WCAG AA+ clinical legibility · Encrypted health records · Clear care instructions',
    };
  }

  if (domain === 'game' || domain === 'gaming') {
    return {
      serviceTitle: brand.name,
      eyebrow: 'SEASON IV · ARENA COMMAND',
      headline: 'Diegetic loadout clarity and high-frame-rate HUD controls',
      subheadline:
        'Instant visual hierarchy for quests, inventory gear, and party readiness across desktop and controller.',
      primaryCta: 'Equip loadout',
      secondaryCta: 'Inspect stats',
      tabs: ['Loadout', 'Quests', 'Guild'],
      items: [
        {
          id: 'item-1',
          title: 'Aether Blade Mk.IV',
          subtitle: 'Kinetic · +18% Crit Velocity',
          price: 'PWR 940',
          meta: 'Legendary · Slot 1',
        },
        {
          id: 'item-2',
          title: 'Chrono Ward Mantle',
          subtitle: 'Arc Shield · 4.2s Cooldown',
          price: 'DEF 780',
          meta: 'Masterwork · Slot 2',
        },
        {
          id: 'item-3',
          title: 'Sunken Citadel Raid',
          subtitle: '4-player co-op · Weekly milestone',
          price: '3 / 4',
          meta: 'Party ready',
        },
      ],
      reassuranceNote:
        '60fps compositor-safe transitions · Reduced-motion mode · Gamepad + keyboard focus',
    };
  }

  if (domain === 'hospitality' || domain === 'travel') {
    return {
      serviceTitle: brand.name,
      eyebrow: isJa ? '季節の宿と旅' : 'CURATED STAYS & ITINERARIES',
      headline: isJa
        ? '静謐な宿と透明な料金プランを比較して予約'
        : 'Serene stays with transparent nightly rates and flexible cancellation',
      subheadline: isJa
        ? '写真・アクセス・キャンセル規定をひと目で確認できます。'
        : 'Editorial photography balanced with instant availability, neighborhood context, and verified reviews.',
      primaryCta: isJa ? '空室を確認する' : 'Check availability',
      secondaryCta: isJa ? '日程を比較する' : 'Compare dates',
      tabs: isJa
        ? ['おすすめ宿', '温泉旅館', '都市ホテル']
        : ['Featured Stays', 'Boutique', 'City Guides'],
      items: [
        {
          id: 'item-1',
          title: 'Komorebi Courtyard Ryokan',
          subtitle: 'Kyoto Higashiyama · Private hinoki bath',
          price: formatLocalizedCurrency(isJa ? 38000 : 290, brief.locale),
          meta: '★ 4.94 · Free cancel',
        },
        {
          id: 'item-2',
          title: 'Alba Coastal Pavilion',
          subtitle: 'Naoshima · Sea-view terrace',
          price: formatLocalizedCurrency(isJa ? 31500 : 240, brief.locale),
          meta: '★ 4.89 · Breakfast incl.',
        },
        {
          id: 'item-3',
          title: 'Atrium Loft Residence',
          subtitle: 'Shibuya · 3 min walk to station',
          price: formatLocalizedCurrency(isJa ? 24800 : 195, brief.locale),
          meta: '★ 4.85 · Self check-in',
        },
      ],
      reassuranceNote:
        'Taxes & service fees shown upfront · Instant confirmation · 24/7 traveler support',
    };
  }

  return {
    serviceTitle: brand.name,
    eyebrow: 'WORKSPACE OVERVIEW',
    headline: 'Structured clarity across every workflow and screen',
    subheadline:
      'Compare typography, spatial rhythm, component silhouettes, and interaction feedback using identical service content.',
    primaryCta: 'Create workflow',
    secondaryCta: 'Inspect tokens',
    tabs: ['Active', 'Metrics', 'Activity'],
    items: [
      {
        id: 'item-1',
        title: 'Design Token Pipeline',
        subtitle: '48 semantic tokens synced',
        price: formatLocalizedCurrency(129, brief.locale),
        meta: '99.98% uptime',
      },
      {
        id: 'item-2',
        title: 'Accessibility Audit Suite',
        subtitle: 'WCAG AA contrast verified',
        price: formatLocalizedCurrency(249, brief.locale),
        meta: '0 critical issues',
      },
      {
        id: 'item-3',
        title: 'Component Registry',
        subtitle: '24 versioned modules',
        price: formatLocalizedCurrency(499, brief.locale),
        meta: 'v1.4.0',
      },
    ],
    reassuranceNote: 'WCAG AA compliant · Keyboard navigable · Reduced-motion safe',
  };
}

interface DomainVisualPlateData {
  figureCaption: string;
  specs: Array<{ label: string; value: string }>;
  railNote: string;
  svgPlate: string;
  itemIndicatorSvg: (index: number, swatchColor?: string) => string;
}

function buildDomainVisualPlate(
  domain: string,
  tokens: DirectionDesignTokens,
  content: SharedServiceContent,
): DomainVisualPlateData {
  const d = domain.trim().toLowerCase();
  const primary = tokens.colors.primary;
  const accent = tokens.colors.accent;
  const border = tokens.colors.border;
  const ink = tokens.colors.ink;
  const subtle = tokens.colors.surfaceSubtle;

  if (d === 'beauty-commerce' || d === 'beauty' || d === 'commerce') {
    const swatches = content.items.map((it) => it.swatchColor ?? accent);
    return {
      figureCaption: 'SHADE SPECTRUM · UNDERTONE CALIBRATION',
      specs: [
        { label: 'Undertone', value: 'Neutral · Cool · Warm' },
        { label: 'Finish', value: 'Sheer Satin Glaze' },
        { label: 'Testing', value: 'Dermatologist Verified' },
        { label: 'Pricing', value: 'Tax Included Upfront' },
      ],
      railNote: 'Verified undertone swatches and wear reviews across skin types.',
      svgPlate: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 112" width="100%" height="112" role="img" aria-label="Pigment shade spectrum plate">
        <rect x="0" y="0" width="360" height="112" fill="${subtle}" stroke="${border}" stroke-width="1"/>
        <rect x="18" y="20" width="96" height="52" fill="${swatches[0] ?? primary}"/>
        <rect x="132" y="20" width="96" height="52" fill="${swatches[1] ?? accent}"/>
        <rect x="246" y="20" width="96" height="52" fill="${swatches[2] ?? border}"/>
        <line x1="18" y1="88" x2="342" y2="88" stroke="${border}" stroke-width="1"/>
        <text x="18" y="102" font-family="ui-monospace, monospace" font-size="10" fill="${ink}">04 ROSE FIG</text>
        <text x="132" y="102" font-family="ui-monospace, monospace" font-size="10" fill="${ink}">DEW SERUM</text>
        <text x="246" y="102" font-family="ui-monospace, monospace" font-size="10" fill="${ink}">02 PORCELAIN</text>
      </svg>`,
      itemIndicatorSvg: (_idx, swatchColor) =>
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 44" width="120" height="44" role="img" aria-label="Shade swatch sample">
          <rect x="1" y="6" width="52" height="32" fill="${swatchColor ?? primary}" stroke="${border}" stroke-width="1"/>
          <rect x="59" y="6" width="28" height="32" fill="${swatchColor ?? accent}" opacity="0.58" stroke="${border}" stroke-width="1"/>
          <rect x="93" y="6" width="26" height="32" fill="${swatchColor ?? accent}" opacity="0.26" stroke="${border}" stroke-width="1"/>
        </svg>`,
    };
  }

  if (d === 'fintech' || d === 'finance') {
    const primaryOnSubtle = calculateContrastRatio(primary, subtle)?.ratio ?? 0;
    const accentOnSubtle = calculateContrastRatio(accent, subtle)?.ratio ?? 0;
    const sparkStroke = primaryOnSubtle >= 3.0 ? primary : accentOnSubtle >= 3.0 ? accent : ink;
    return {
      figureCaption: 'RESERVE LEDGER · 30-DAY CLEARING CURVE',
      specs: [
        { label: 'Settlement', value: 'T+0 Instant Rail' },
        { label: 'Transfer Fee', value: '0.00% Transparent' },
        { label: 'Custody', value: 'Audited Segregation' },
        { label: 'Verification', value: 'Biometric Signed' },
      ],
      railNote: 'Real-time clearing balances with exact pre-transfer fee disclosure.',
      svgPlate: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 112" width="100%" height="112" role="img" aria-label="Portfolio clearing trend sparkline">
        <rect x="0" y="0" width="360" height="112" fill="${subtle}" stroke="${border}" stroke-width="1"/>
        <line x1="20" y1="30" x2="340" y2="30" stroke="${border}" stroke-dasharray="3 3"/>
        <line x1="20" y1="62" x2="340" y2="62" stroke="${border}" stroke-dasharray="3 3"/>
        <line x1="20" y1="90" x2="340" y2="90" stroke="${border}"/>
        <polyline fill="none" stroke="${sparkStroke}" stroke-width="2.2" points="20,78 72,70 124,74 176,54 228,48 280,36 340,26"/>
        <circle cx="340" cy="26" r="4" fill="${sparkStroke}"/>
      </svg>`,
      itemIndicatorSvg: (idx) => {
        const pts =
          idx === 0
            ? '4,32 28,28 52,24 76,20 100,14 116,12'
            : idx === 1
              ? '4,34 28,26 52,30 76,18 100,14 116,8'
              : '4,26 28,26 52,24 76,22 100,20 116,18';
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" width="120" height="40" role="img" aria-label="Account balance sparkline">
          <line x1="4" y1="36" x2="116" y2="36" stroke="${border}" stroke-width="1"/>
          <polyline fill="none" stroke="${sparkStroke}" stroke-width="2" points="${pts}"/>
        </svg>`;
      },
    };
  }

  if (d === 'healthcare') {
    return {
      figureCaption: 'CLINICAL CARE · READINESS OVERVIEW',
      specs: [
        { label: 'Records', value: 'Encrypted FHIR Sync' },
        { label: 'Review', value: 'Clinician Signed' },
        { label: 'Legibility', value: 'WCAG AA+ Verified' },
        { label: 'Access', value: 'Clinic & Telehealth' },
      ],
      railNote: 'Verified visit schedules, biomarker panels, and prescription status.',
      svgPlate: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 112" width="100%" height="112" role="img" aria-label="Clinical biomarker reference strip">
        <rect x="0" y="0" width="360" height="112" fill="${subtle}" stroke="${border}" stroke-width="1"/>
        <rect x="20" y="34" width="320" height="10" fill="${border}"/>
        <rect x="92" y="34" width="176" height="10" fill="${primary}"/>
        <circle cx="204" cy="39" r="6" fill="${accent}"/>
        <text x="20" y="76" font-family="ui-monospace, monospace" font-size="11" fill="${ink}">REFERENCE RANGE · WITHIN TARGET (98/100)</text>
      </svg>`,
      itemIndicatorSvg: () =>
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 36" width="120" height="36" role="img" aria-label="Care status bar">
          <rect x="4" y="14" width="112" height="8" fill="${border}"/>
          <rect x="4" y="14" width="84" height="8" fill="${primary}"/>
        </svg>`,
    };
  }

  if (d === 'game' || d === 'gaming') {
    return {
      figureCaption: 'LOADOUT TELEMETRY · ARENA READINESS',
      specs: [
        { label: 'Frame Target', value: '60fps Compositor' },
        { label: 'Controls', value: 'Keyboard & Gamepad' },
        { label: 'Season', value: 'IV · Active Ladder' },
        { label: 'Party Slot', value: '3 / 4 Synced' },
      ],
      railNote: 'Diegetic loadout stats and party readiness at full frame rate.',
      svgPlate: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 112" width="100%" height="112" role="img" aria-label="Loadout power distribution chart">
        <rect x="0" y="0" width="360" height="112" fill="${subtle}" stroke="${border}" stroke-width="1"/>
        <rect x="20" y="24" width="248" height="12" fill="${primary}"/>
        <rect x="20" y="48" width="206" height="12" fill="${accent}"/>
        <rect x="20" y="72" width="174" height="12" fill="${ink}" opacity="0.65"/>
      </svg>`,
      itemIndicatorSvg: (idx) =>
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 36" width="120" height="36" role="img" aria-label="Gear rating gauge">
          <rect x="4" y="14" width="112" height="8" fill="${border}"/>
          <rect x="4" y="14" width="${96 - idx * 14}" height="8" fill="${accent}"/>
        </svg>`,
    };
  }

  return {
    figureCaption: 'OPERATIONAL TELEMETRY · SYSTEM HEALTH',
    specs: [
      { label: 'Availability', value: '99.98% Rolling 30d' },
      { label: 'Latency P95', value: '42ms Edge Verified' },
      { label: 'Audit Trail', value: 'Immutable Ledger' },
      { label: 'Accessibility', value: 'WCAG 2.2 AA Grounded' },
    ],
    railNote: 'Live operational posture, release verification, and direct actions.',
    svgPlate: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 112" width="100%" height="112" role="img" aria-label="Operational latency trace">
      <rect x="0" y="0" width="360" height="112" fill="${subtle}" stroke="${border}" stroke-width="1"/>
      <line x1="20" y1="86" x2="340" y2="86" stroke="${border}" stroke-width="1"/>
      <rect x="24" y="54" width="34" height="32" fill="${primary}" opacity="0.85"/>
      <rect x="74" y="42" width="34" height="44" fill="${primary}" opacity="0.9"/>
      <rect x="124" y="50" width="34" height="36" fill="${primary}" opacity="0.85"/>
      <rect x="174" y="32" width="34" height="54" fill="${accent}"/>
      <rect x="224" y="40" width="34" height="46" fill="${primary}"/>
      <rect x="274" y="28" width="34" height="58" fill="${primary}"/>
    </svg>`,
    itemIndicatorSvg: (idx) =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 36" width="120" height="36" role="img" aria-label="Module telemetry bars">
        <rect x="6" y="16" width="18" height="16" fill="${primary}" opacity="0.7"/>
        <rect x="30" y="10" width="18" height="22" fill="${primary}"/>
        <rect x="54" y="14" width="18" height="18" fill="${accent}"/>
        <rect x="78" y="${8 + idx * 3}" width="18" height="${24 - idx * 3}" fill="${primary}"/>
      </svg>`,
  };
}

function buildPrototypeBundle(
  id: string,
  label: string,
  concept: string,
  tokens: DirectionDesignTokens,
  content: SharedServiceContent,
  locale: LocaleCode = 'en-US',
  domain = 'universal',
  archetype: DesignArchetypeId = 'press',
): { css: string; js: string; prototypeHtml: string; desktopHtml: string; mobileHtml: string } {
  const htmlLang = localeToHtmlLang(locale);
  const plate = buildDomainVisualPlate(domain, tokens, content);
  const shadowValue =
    tokens.shape.elevation === 'flat-hairline'
      ? 'none'
      : tokens.shape.elevation === 'soft-layered'
        ? '0 1px 2px rgba(15, 23, 42, 0.06)'
        : '3px 3px 0px rgba(17, 17, 17, 0.18)';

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

  const grammarCss =
    tokens.layout.grammar === 'editorial-asymmetric-magazine'
      ? `
.layout-editorial { display: grid; grid-template-columns: 1fr; gap: var(--dir-section-gap); margin-top: var(--dir-section-gap); }
.editorial-story { display: grid; grid-template-columns: 1.4fr 0.9fr; gap: var(--dir-grid-gap); align-items: stretch; padding: ${tokens.spacing.cardPaddingPx + 6}px 0; border-top: 1px solid var(--dir-border); border-bottom: 1px solid var(--dir-border); background: transparent; box-shadow: var(--dir-shadow); }
.story-figure { margin: 0; padding: var(--dir-card-pad); background: var(--dir-surface-elevated); border-left: 2px solid var(--dir-primary); display: flex; flex-direction: column; justify-content: space-between; gap: 14px; }
.story-specs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 0; padding-top: 10px; border-top: 1px solid var(--dir-border); }
.story-specs dt { font-family: var(--dir-font-mono); font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--dir-ink-muted); }
.story-specs dd { margin: 3px 0 0; font-weight: 600; }
.editorial-margin-note { border-bottom: 1px solid var(--dir-border); padding: 14px 0; }
.editorial-margin-note blockquote { margin: 0; font-family: var(--dir-font-display); font-style: italic; color: var(--dir-ink-muted); max-width: 65ch; }
.editorial-gallery { display: grid; grid-template-columns: repeat(${tokens.layout.desktopColumns}, minmax(0, 1fr)); gap: var(--dir-grid-gap); }
.editorial-plate { display: grid; grid-template-columns: 0.85fr 1.15fr; gap: 18px; align-items: center; background: transparent; border: ${cardBorderStyle}; border-bottom: 1px solid var(--dir-border); border-radius: var(--dir-radius-md); padding: var(--dir-card-pad) 0; box-shadow: var(--dir-shadow); transition: transform var(--dir-motion-normal) var(--dir-ease); }
.editorial-plate:hover { transform: translateY(-2px); }
.proto-shell[data-viewport="mobile"] .editorial-story,
.proto-shell[data-viewport="mobile"] .editorial-gallery,
.proto-shell[data-viewport="mobile"] .editorial-plate { grid-template-columns: 1fr; }`
      : tokens.layout.grammar === 'structured-modular-grid'
        ? `
.workspace-subnav { margin-top: 16px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; border-bottom: 1px solid var(--dir-border); padding-bottom: 10px; }
.layout-modular { display: flex; flex-direction: column; gap: var(--dir-section-gap); margin-top: 20px; }
.kpi-strip { background: var(--dir-surface-elevated); border-top: 1px solid var(--dir-border); border-bottom: 1px solid var(--dir-border); padding: var(--dir-card-pad) 0; box-shadow: var(--dir-shadow); }
.kpi-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; margin: 0; }
.kpi-tile { padding: 10px 18px; border-right: 1px solid var(--dir-border); }
.kpi-tile:last-child { border-right: none; }
.kpi-tile dt { font-family: var(--dir-font-mono); font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--dir-ink-muted); }
.kpi-tile dd { margin: 4px 0 0; font-family: var(--dir-font-mono); font-variant-numeric: tabular-nums; font-size: 1.2rem; font-weight: 700; }
.modular-hero { display: grid; grid-template-columns: 1.25fr 0.75fr; gap: var(--dir-grid-gap); align-items: center; padding: ${tokens.spacing.cardPaddingPx + 4}px; background: var(--dir-surface-elevated); border: ${cardBorderStyle}; border-radius: var(--dir-radius-lg); box-shadow: var(--dir-shadow); }
.proto-grid { display: grid; grid-template-columns: 1fr; gap: 0; border-top: 1px solid var(--dir-border); border-bottom: 1px solid var(--dir-border); background: var(--dir-surface-elevated); }
.item-card { display: grid; grid-template-columns: 140px minmax(0, 1fr) auto auto; gap: 16px; align-items: center; background: transparent; border-bottom: 1px solid var(--dir-border); border-radius: var(--dir-radius-md); padding: var(--dir-card-pad); transition: transform var(--dir-motion-normal) var(--dir-ease); }
.item-card:last-child { border-bottom: none; }
.item-card:hover { transform: translateX(2px); }
.proto-shell[data-viewport="mobile"] .kpi-list,
.proto-shell[data-viewport="mobile"] .modular-hero,
.proto-shell[data-viewport="mobile"] .item-card { grid-template-columns: 1fr; }
.proto-shell[data-viewport="mobile"] .kpi-tile { border-right: none; border-bottom: 1px solid var(--dir-border); padding: 10px 0; }`
        : `
.rail-workspace { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: var(--dir-grid-gap); margin-top: var(--dir-section-gap); align-items: start; }
.action-rail { display: flex; flex-direction: column; gap: 14px; background: var(--dir-surface-elevated); border: ${cardBorderStyle}; border-radius: var(--dir-radius-lg); padding: var(--dir-card-pad); box-shadow: var(--dir-shadow); }
.rail-nav { display: flex; flex-direction: column; gap: 4px; }
.rail-sheet { border-top: ${tokens.shape.borderWidthPx}px solid var(--dir-border); padding-top: 12px; display: flex; flex-direction: column; gap: 10px; }
.layout-rail-main { display: flex; flex-direction: column; gap: var(--dir-section-gap); min-width: 0; }
.rail-summary-bar { display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 16px; align-items: center; background: var(--dir-surface-elevated); border: ${cardBorderStyle}; border-radius: var(--dir-radius-lg); padding: var(--dir-card-pad); box-shadow: var(--dir-shadow); }
.timeline { background: var(--dir-surface-elevated); border: ${cardBorderStyle}; border-radius: var(--dir-radius-lg); padding: var(--dir-card-pad); box-shadow: var(--dir-shadow); }
.timeline-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0; }
.timeline-entry { border-bottom: 1px solid var(--dir-border); padding: 12px 0; }
.timeline-entry:last-child { border-bottom: none; }
.timeline-card { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 14px; align-items: center; background: transparent; border-left: 2px solid var(--dir-primary); padding: 4px 0 4px 14px; transition: transform var(--dir-motion-normal) var(--dir-ease); }
.timeline-card:hover { transform: translateX(3px); }
.proto-shell[data-viewport="mobile"] .rail-workspace,
.proto-shell[data-viewport="mobile"] .rail-summary-bar,
.proto-shell[data-viewport="mobile"] .timeline-card { grid-template-columns: 1fr; }`;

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
html, body { max-width: 100%; overflow-x: clip; }
body {
  margin: 0;
  background: var(--dir-surface);
  color: var(--dir-ink);
  font-family: var(--dir-font-body);
  font-size: ${tokens.typography.bodySizePx}px;
  line-height: ${tokens.typography.lineHeight};
  -webkit-font-smoothing: antialiased;
}
.proto-shell { max-width: 1360px; margin: 0 auto; padding: 24px; transition: max-width var(--dir-motion-normal) var(--dir-ease); }
.proto-shell[data-viewport="mobile"] { max-width: 390px; padding: 14px; border-left: 1px solid var(--dir-border); border-right: 1px solid var(--dir-border); min-height: 100vh; }
.proto-topbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--dir-border); }
.proto-brand { font-family: var(--dir-font-display); font-weight: 700; letter-spacing: ${tokens.typography.letterSpacingDisplay}; font-size: 1.15rem; }
.proto-controls { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.proto-chip { background: var(--dir-surface-subtle); color: var(--dir-ink); border: 1px solid var(--dir-border); border-radius: var(--dir-radius-sm); padding: 6px 10px; font-family: var(--dir-font-mono); font-size: 0.78rem; cursor: pointer; min-height: 36px; }
.proto-chip[aria-pressed="true"] { background: var(--dir-primary); color: var(--dir-on-primary); border-color: var(--dir-primary); }
.proto-eyebrow { font-family: var(--dir-font-mono); font-size: 0.74rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dir-ink-muted); margin-bottom: 8px; }
h1 { font-family: var(--dir-font-display); font-size: ${(tokens.typography.bodySizePx * tokens.typography.headingScaleRatio * 1.45).toFixed(1)}px; line-height: 1.2; letter-spacing: ${tokens.typography.letterSpacingDisplay}; margin: 0 0 12px; overflow-wrap: anywhere; }
h2 { font-family: var(--dir-font-display); margin: 0 0 6px; font-size: ${(tokens.typography.bodySizePx * tokens.typography.headingScaleRatio).toFixed(1)}px; overflow-wrap: anywhere; }
.proto-sub { color: var(--dir-ink-muted); margin: 0 0 20px; max-width: 62ch; }
.proto-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.btn-primary {
  background: var(--dir-primary); color: var(--dir-on-primary); border: var(--dir-border-w) solid var(--dir-primary);
  border-radius: var(--dir-btn-radius); padding: 12px 20px; font-weight: 600; cursor: pointer; min-height: 44px;
  transition: transform var(--dir-motion-fast) var(--dir-ease), opacity var(--dir-motion-fast) var(--dir-ease);
}
.btn-primary:active { transform: scale(var(--dir-press-scale)); }
.btn-secondary {
  background: transparent; color: var(--dir-ink); border: var(--dir-border-w) solid var(--dir-border);
  border-radius: var(--dir-btn-radius); padding: 12px 18px; font-weight: 500; cursor: pointer; min-height: 44px;
  transition: transform var(--dir-motion-fast) var(--dir-ease), opacity var(--dir-motion-fast) var(--dir-ease);
}
.btn-primary:focus-visible, .btn-secondary:focus-visible, .tab-btn:focus-visible, .proto-chip:focus-visible {
  outline: 2px solid var(--dir-primary); outline-offset: 2px;
}
.proto-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.tab-btn { background: transparent; border: none; color: var(--dir-ink-muted); padding: 8px 12px; border-radius: var(--dir-radius-sm); cursor: pointer; font-weight: 600; text-align: left; min-height: 44px; }
.tab-btn[aria-selected="true"] { background: var(--dir-surface-subtle); color: var(--dir-ink); border-bottom: 2px solid var(--dir-primary); }
.item-media {
  margin: 0;
  border-radius: var(--dir-radius-sm);
  background: var(--dir-surface-subtle);
  border: 1px solid var(--dir-border);
  display: flex; flex-direction: column; justify-content: space-between; gap: 8px; padding: 12px;
}
.item-price { font-family: var(--dir-font-mono); font-variant-numeric: tabular-nums; font-weight: 700; font-size: 1.05rem; text-align: right; white-space: nowrap; }
.item-meta { font-size: 0.84rem; color: var(--dir-ink-muted); margin: 0; }
${grammarCss}
.proto-footer { margin-top: var(--dir-section-gap); padding-top: 16px; border-top: 1px solid var(--dir-border); font-size: 0.84rem; color: var(--dir-ink-muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.toast-banner { position: fixed; bottom: 20px; right: 20px; background: var(--dir-ink); color: var(--dir-surface); padding: 12px 16px; border-radius: var(--dir-radius-md); opacity: 0; pointer-events: none; transition: opacity var(--dir-motion-fast) var(--dir-ease); }
.toast-banner[data-open="true"] { opacity: 1; }
@media (min-width: 1440px) {
  .proto-shell:not([data-viewport="mobile"]) { max-width: 1360px; padding: 32px 40px; }
}
@media (min-width: 1920px) {
  .proto-shell:not([data-viewport="mobile"]) { max-width: 1440px; }
}
@media (max-width: 768px) {
  .proto-shell { max-width: 100%; padding: 16px; }
  .editorial-story, .editorial-gallery, .editorial-plate, .kpi-list, .modular-hero, .item-card, .rail-workspace, .rail-summary-bar, .timeline-card { grid-template-columns: 1fr; }
  .editorial-story > *, .modular-hero > *, .rail-workspace > *, .timeline-card > * { min-width: 0; }
  .kpi-tile { border-right: none; border-bottom: 1px solid var(--dir-border); padding: 10px 0; }
  .item-price { text-align: left; }
}
@media (max-width: 360px) {
  .proto-shell { padding: 12px; }
  h1 { font-size: 1.45rem; }
  .story-specs { grid-template-columns: 1fr; }
  .proto-actions { flex-direction: column; align-items: stretch; }
  .btn-primary, .btn-secondary { width: 100%; text-align: center; }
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

  const tabsMarkup = content.tabs
    .map(
      (tab, idx) =>
        `<button type="button" class="tab-btn" role="tab" aria-selected="${idx === 0}">${escapeHtml(tab)}</button>`,
    )
    .join('\n        ');

  const renderMainBody = (): string => {
    if (tokens.layout.grammar === 'editorial-asymmetric-magazine') {
      return `    <main class="layout-editorial">
      <article class="editorial-story" aria-label="Editorial lead feature">
        <div class="story-copy">
          <div class="proto-eyebrow">${escapeHtml(content.eyebrow)} · ${escapeHtml(concept)}</div>
          <h1>${escapeHtml(content.headline)}</h1>
          <p class="proto-sub">${escapeHtml(content.subheadline)}</p>
          <div class="proto-actions">
            <button type="button" class="btn-primary" data-action="select-item" data-item-title="${escapeHtml(content.items[0]?.title ?? 'Featured')}">${escapeHtml(content.primaryCta)}</button>
            <button type="button" class="btn-secondary">${escapeHtml(content.secondaryCta)}</button>
          </div>
        </div>
        <figure class="story-figure" aria-label="Domain specification plate">
          <figcaption class="proto-eyebrow">${escapeHtml(plate.figureCaption)}</figcaption>
          ${plate.svgPlate}
          <dl class="story-specs">
            ${plate.specs
              .map(
                (s) => `<div><dt>${escapeHtml(s.label)}</dt><dd>${escapeHtml(s.value)}</dd></div>`,
              )
              .join('\n            ')}
          </dl>
        </figure>
      </article>
      <aside class="editorial-margin-note" aria-label="Curator reassurance">
        <blockquote>${escapeHtml(content.reassuranceNote)}</blockquote>
      </aside>
      <div class="proto-tabs" role="tablist" aria-label="Editorial chapters">
        ${tabsMarkup}
      </div>
      <section class="editorial-gallery" aria-label="Curated feature plates">
        ${content.items
          .map(
            (item, idx) => `<article class="editorial-plate">
          <figure class="item-media" style="${item.swatchColor ? `border-bottom: 3px solid ${escapeHtml(item.swatchColor)};` : ''}">
            ${plate.itemIndicatorSvg(idx, item.swatchColor)}
            <figcaption class="item-meta">${escapeHtml(item.meta)}</figcaption>
          </figure>
          <div class="plate-body">
            <h2>${escapeHtml(item.title)}</h2>
            <p class="item-meta">${escapeHtml(item.subtitle)}</p>
            <div class="item-price" style="text-align:left;margin:8px 0;" data-numeric="true">${escapeHtml(item.price)}</div>
            <button type="button" class="btn-secondary" data-action="select-item" data-item-title="${escapeHtml(item.title)}">${escapeHtml(content.primaryCta)}</button>
          </div>
        </article>`,
          )
          .join('\n        ')}
      </section>
    </main>`;
    }

    if (tokens.layout.grammar === 'structured-modular-grid') {
      return `    <nav class="workspace-subnav" aria-label="Modular workspace sections">
      <div class="proto-tabs" role="tablist" aria-label="Service sections">
        ${tabsMarkup}
      </div>
      <span class="item-meta">${escapeHtml(concept)}</span>
    </nav>
    <main class="layout-modular">
      <section class="kpi-strip" aria-label="Key metrics strip">
        <dl class="kpi-list">
          ${content.items
            .map(
              (item) => `<div class="kpi-tile">
            <dt>${escapeHtml(item.title)}</dt>
            <dd data-numeric="true">${escapeHtml(item.price)}</dd>
          </div>`,
            )
            .join('\n          ')}
        </dl>
      </section>
      <section class="modular-hero" aria-label="Overview banner">
        <div>
          <div class="proto-eyebrow">${escapeHtml(content.eyebrow)} · ${escapeHtml(concept)}</div>
          <h1>${escapeHtml(content.headline)}</h1>
          <p class="proto-sub">${escapeHtml(content.subheadline)}</p>
          <div class="proto-actions">
            <button type="button" class="btn-primary" data-action="select-item" data-item-title="${escapeHtml(content.items[0]?.title ?? 'Featured')}">${escapeHtml(content.primaryCta)}</button>
            <button type="button" class="btn-secondary">${escapeHtml(content.secondaryCta)}</button>
          </div>
        </div>
        <div>${plate.svgPlate}</div>
      </section>
      <section class="proto-grid modular-cards" aria-label="Structured comparison ledger">
        ${content.items
          .map(
            (item, idx) => `<article class="item-card">
          <div class="item-media" style="${item.swatchColor ? `border-bottom: 3px solid ${escapeHtml(item.swatchColor)};` : ''}">
            ${plate.itemIndicatorSvg(idx, item.swatchColor)}
          </div>
          <div>
            <h2>${escapeHtml(item.title)}</h2>
            <p class="item-meta">${escapeHtml(item.subtitle)} · ${escapeHtml(item.meta)}</p>
          </div>
          <div class="item-price" data-numeric="true">${escapeHtml(item.price)}</div>
          <button type="button" class="btn-secondary" data-action="select-item" data-item-title="${escapeHtml(item.title)}">${escapeHtml(content.primaryCta)}</button>
        </article>`,
          )
          .join('\n        ')}
      </section>
    </main>`;
    }

    // compact-rail-split (Direction C): Action-rail + quick-sheet + timeline
    return `    <div class="rail-workspace">
      <aside class="action-rail" aria-label="Action rail and quick sheet">
        <div class="proto-eyebrow">${escapeHtml(concept)}</div>
        <nav class="rail-nav" role="tablist" aria-label="Rail sections">
          ${tabsMarkup}
        </nav>
        <section class="rail-sheet" aria-label="Quick action sheet">
          <p class="item-meta">${escapeHtml(plate.railNote)}</p>
          <div class="proto-actions">
            <button type="button" class="btn-primary" data-action="select-item" data-item-title="${escapeHtml(content.items[0]?.title ?? 'Featured')}">${escapeHtml(content.primaryCta)}</button>
            <button type="button" class="btn-secondary">${escapeHtml(content.secondaryCta)}</button>
          </div>
        </section>
      </aside>
      <main class="layout-rail-main">
        <section class="rail-summary-bar" aria-label="Summary header">
          <div>
            <div class="proto-eyebrow">${escapeHtml(content.eyebrow)}</div>
            <h1>${escapeHtml(content.headline)}</h1>
            <p class="proto-sub">${escapeHtml(content.subheadline)}</p>
          </div>
          <div>${plate.svgPlate}</div>
        </section>
        <section class="timeline" aria-label="Activity ledger timeline">
          <ol class="timeline-list">
            ${content.items
              .map(
                (item, idx) => `<li class="timeline-entry">
              <article class="timeline-card">
                <div>
                  <h2>${escapeHtml(item.title)}</h2>
                  <p class="item-meta">${escapeHtml(item.subtitle)} · ${escapeHtml(item.meta)}</p>
                </div>
                <div>${plate.itemIndicatorSvg(idx, item.swatchColor)}</div>
                <div>
                  <div class="item-price" data-numeric="true">${escapeHtml(item.price)}</div>
                  <button type="button" class="btn-secondary" style="margin-top:6px;" data-action="select-item" data-item-title="${escapeHtml(item.title)}">${escapeHtml(content.primaryCta)}</button>
                </div>
              </article>
            </li>`,
              )
              .join('\n            ')}
          </ol>
        </section>
      </main>
    </div>`;
  };

  const renderHtml = (viewport: 'desktop' | 'mobile'): string => `<!doctype html>
<html lang="${htmlLang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(content.serviceTitle)} — ${escapeHtml(label)} (${escapeHtml(concept)})</title>
  <style>${css}</style>
</head>
<body data-direction-id="${escapeHtml(id)}" data-archetype="${escapeHtml(archetype)}" data-layout-grammar="${escapeHtml(tokens.layout.grammar)}">
  <div id="proto-shell" class="proto-shell" data-viewport="${viewport}">
    <header class="proto-topbar">
      <div class="proto-brand">${escapeHtml(content.serviceTitle)} · <span>${escapeHtml(label)}</span></div>
      <nav class="proto-controls" aria-label="Prototype viewport switcher">
        <button type="button" class="proto-chip" data-set-viewport="desktop" aria-pressed="${viewport === 'desktop'}">Desktop 1280px</button>
        <button type="button" class="proto-chip" data-set-viewport="mobile" aria-pressed="${viewport === 'mobile'}">Mobile 390px</button>
        <span class="proto-chip" aria-live="polite">Selected: <strong id="proto-selection-count">0</strong></span>
      </nav>
    </header>
${renderMainBody()}
    <footer class="proto-footer">
      <span>${escapeHtml(content.reassuranceNote)}</span>
      <span>${escapeHtml(label)} · ${escapeHtml(concept)}</span>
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

interface DomainDirectionConceptSet {
  a: { concept: string; tagline: string; displayFont: string };
  b: { concept: string; tagline: string; displayFont: string; bodyFont: string };
  c: { concept: string; tagline: string; displayFont: string; bodyFont: string };
}

function buildDomainDirectionConceptSet(
  brief: ProjectBrief,
  brand: BrandIdentity,
): DomainDirectionConceptSet {
  const domain = brief.domain.toLowerCase();
  const isJa = brief.locale.toLowerCase().startsWith('ja');
  const isKo = brief.locale.toLowerCase().startsWith('ko');
  const audienceCue = brief.targetAudience ? ` for ${brief.targetAudience}` : '';
  const brandCue = brief.existingBrand?.name
    ? ` (${brief.existingBrand.name} DNA)`
    : ` (${brand.name})`;

  const serifDisplay = isJa
    ? '"Shippori Mincho", "Fraunces", "Hiragino Mincho ProN", serif'
    : isKo
      ? '"Noto Serif KR", "Fraunces", Georgia, serif'
      : '"Fraunces", "Instrument Serif", Georgia, serif';
  const sansDisplay = isJa
    ? '"Zen Kaku Gothic New", "Plus Jakarta Sans", "Noto Sans JP", sans-serif'
    : isKo
      ? '"Pretendard Variable", "Plus Jakarta Sans", sans-serif'
      : '"Plus Jakarta Sans", "Satoshi", sans-serif';
  const sansBody = isJa
    ? '"Noto Sans JP", "IBM Plex Sans", sans-serif'
    : isKo
      ? '"Pretendard Variable", "IBM Plex Sans", sans-serif'
      : '"IBM Plex Sans", system-ui, sans-serif';
  const kineticDisplay = isJa
    ? '"Zen Kaku Gothic New", "Space Grotesk", "Noto Sans JP", sans-serif'
    : isKo
      ? '"Space Grotesk", "Pretendard Variable", sans-serif'
      : '"Space Grotesk", "Syne", sans-serif';
  const kineticBody = isJa
    ? '"JetBrains Mono", "Noto Sans JP", monospace'
    : isKo
      ? '"JetBrains Mono", "Pretendard Variable", monospace'
      : '"JetBrains Mono", "IBM Plex Mono", monospace';

  if (domain === 'beauty-commerce' || domain === 'beauty') {
    return {
      a: {
        concept: isJa ? '透明感エディトリアル・ルックブック' : 'Botanical Lookbook Atelier',
        tagline: `Asymmetric beauty lookbook layout${audienceCue}${brandCue} pairing serif storytelling, shade specification plates, and calm decelerated motion.`,
        displayFont: serifDisplay,
      },
      b: {
        concept: isJa ? 'シェード比較モジュラーストア' : 'Shade & Review Modular Counter',
        tagline: `Structured beauty catalog workspace${audienceCue}${brandCue} with top review/price KPI strip, balanced rounded cards, and effortless shade filtering.`,
        displayFont: sansDisplay,
        bodyFont: sansBody,
      },
      c: {
        concept: isJa ? 'タッチ＆スウォッチ・レールスタジオ' : 'Tactile Swatch Rail Boutique',
        tagline: `Compact beauty studio${audienceCue}${brandCue} featuring a persistent shade action-rail, quick bag sheet, and snappy spring feedback.`,
        displayFont: kineticDisplay,
        bodyFont: kineticBody,
      },
    };
  }

  if (domain === 'fintech') {
    return {
      a: {
        concept: isKo
          ? '프라이빗 웰스 에디토리얼 원장'
          : isJa
            ? '資産エディトリアル台帳'
            : 'Private Wealth Editorial Ledger',
        tagline: `Composed financial briefing layout${audienceCue}${brandCue} with asymmetric balance narrative, hairline audit specs, and calm precision.`,
        displayFont: serifDisplay,
      },
      b: {
        concept: isKo
          ? '인스티튜셔널 KPI 커맨드 그리드'
          : isJa
            ? '資産KPIモジュラーグリッド'
            : 'Institutional KPI Command Grid',
        tagline: `Tabular-first multi-account workspace${audienceCue}${brandCue} led by a top balance KPI strip and structured account overview grid.`,
        displayFont: sansDisplay,
        bodyFont: sansBody,
      },
      c: {
        concept: isKo
          ? '즉시 송금 액션 레일 스튜디오'
          : isJa
            ? '即時送金アクションレール'
            : 'Instant Transfer Action Rail',
        tagline: `High-velocity fintech rail layout${audienceCue}${brandCue} combining a sticky transfer quick-sheet with a chronological ledger timeline.`,
        displayFont: kineticDisplay,
        bodyFont: kineticBody,
      },
    };
  }

  if (domain === 'healthcare') {
    return {
      a: {
        concept: 'Clinical Sanctuary Journal',
        tagline: `Reassuring patient editorial layout${audienceCue}${brandCue} prioritizing generous line-height, calm porcelain contrast, and clear care notes.`,
        displayFont: serifDisplay,
      },
      b: {
        concept: 'Care Metrics Modular Portal',
        tagline: `Structured clinical portal${audienceCue}${brandCue} with biomarker KPI strip, predictable visit cards, and WCAG AA+ legibility.`,
        displayFont: sansDisplay,
        bodyFont: sansBody,
      },
      c: {
        concept: 'Triage & Care Timeline Rail',
        tagline: `Fast-access care workspace${audienceCue}${brandCue} with appointment quick-action rail and chronological treatment timeline.`,
        displayFont: kineticDisplay,
        bodyFont: kineticBody,
      },
    };
  }

  if (domain === 'game' || domain === 'gaming') {
    return {
      a: {
        concept: 'Lore Codex Chronicle',
        tagline: `Asymmetric narrative codex${audienceCue}${brandCue} showcasing artifact lore plates, dramatic serif titles, and atmospheric pacing.`,
        displayFont: serifDisplay,
      },
      b: {
        concept: 'Tactical Armory Grid',
        tagline: `Structured loadout command center${audienceCue}${brandCue} with live stat KPI strip and modular gear cards.`,
        displayFont: sansDisplay,
        bodyFont: sansBody,
      },
      c: {
        concept: 'Diegetic Action HUD Rail',
        tagline: `High-response compact HUD${audienceCue}${brandCue} pairing a persistent command rail with a mission timeline and spring micro-feedback.`,
        displayFont: kineticDisplay,
        bodyFont: kineticBody,
      },
    };
  }

  if (domain === 'hospitality' || domain === 'travel') {
    return {
      a: {
        concept: isJa ? '静謐リョカン・エディトリアル' : 'Slow Travel Editorial Monograph',
        tagline: `Magazine-grade destination monograph${audienceCue}${brandCue} with asymmetric photography plates and serene vertical cadence.`,
        displayFont: serifDisplay,
      },
      b: {
        concept: isJa ? '透明プライス比較モジュラー' : 'Transparent Rate & Stay Grid',
        tagline: `Structured stay-comparison workspace${audienceCue}${brandCue} featuring nightly rate KPI highlights and clean modular property cards.`,
        displayFont: sansDisplay,
        bodyFont: sansBody,
      },
      c: {
        concept: isJa ? '旅程タイムライン・コンシェルジュ' : 'Concierge Itinerary Rail',
        tagline: `Compact trip planner${audienceCue}${brandCue} combining a sticky booking rail with a day-by-day chronological itinerary timeline.`,
        displayFont: kineticDisplay,
        bodyFont: kineticBody,
      },
    };
  }

  const domainTitle = brief.domain
    .split(/[-_]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

  return {
    a: {
      concept: `${domainTitle} Editorial Folio`,
      tagline: `Asymmetric editorial showcase for ${brief.domain}${audienceCue}${brandCue} with high-contrast serif hierarchy and gallery plates.`,
      displayFont: serifDisplay,
    },
    b: {
      concept: `${domainTitle} Modular KPI Workspace`,
      tagline: `Balanced modular workspace for ${brief.domain}${audienceCue}${brandCue} featuring a top KPI summary strip and crisp 3-column grid.`,
      displayFont: sansDisplay,
      bodyFont: sansBody,
    },
    c: {
      concept: `${domainTitle} Tactile Rail Timeline`,
      tagline: `Compact action-rail studio for ${brief.domain}${audienceCue}${brandCue} with tactile framed controls and live workflow timeline.`,
      displayFont: kineticDisplay,
      bodyFont: kineticBody,
    },
  };
}

export function generateThreeDirections(context: DirectionGenerationContext): DirectionCandidate[] {
  const brand = context.brand ?? generateBrandIdentity(context.brief);
  const culture = buildCultureProfile(context.brief.locale, context.brief.domain);
  const typo = buildTypographySystem(brand, culture);
  const content = buildSharedServiceContent(context.brief, brand);
  const concepts = buildDomainDirectionConceptSet(context.brief, brand);
  const [archA, archB, archC] = selectArchetypesForDomain(context.brief.domain);
  const profileA = ARCHETYPE_PROFILES[archA];
  const profileB = ARCHETYPE_PROFILES[archB];
  const profileC = ARCHETYPE_PROFILES[archC];

  const solveDirectionPalette = (
    raw: DirectionDesignTokens['colors'],
  ): DirectionDesignTokens['colors'] => {
    const ink = solveAccessibleColorPair({
      foreground: raw.ink,
      background: raw.surface,
      targetRatio: 4.5,
    });
    const inkMuted = solveAccessibleColorPair({
      foreground: raw.inkMuted,
      background: raw.surface,
      targetRatio: 4.5,
    });
    const onPrimary = solveAccessibleColorPair({
      foreground: raw.onPrimary,
      background: raw.primary,
      targetRatio: 4.5,
    });
    return {
      ...raw,
      ink: ink.foreground,
      inkMuted: inkMuted.foreground,
      onPrimary: onPrimary.foreground,
    };
  };

  const specs: Array<{
    id: string;
    label: string;
    concept: string;
    summary: string;
    archetype: DesignArchetypeId;
    visualSchool: string;
    designThesis: string;
    forbiddenCliches: string[];
    tokens: DirectionDesignTokens;
  }> = [
    {
      id: 'direction-a',
      label: 'Direction A',
      concept: concepts.a.concept,
      summary: concepts.a.tagline,
      archetype: profileA.id,
      visualSchool: profileA.namedVisualSchool,
      designThesis: profileA.designThesis,
      forbiddenCliches: [...profileA.forbiddenCliches],
      tokens: {
        colors: solveDirectionPalette({
          surface: brand.palette.surface,
          surfaceElevated: brand.palette.surfaceElevated,
          surfaceSubtle: brand.palette.surfaceSubtle,
          ink: brand.palette.ink,
          inkMuted: brand.palette.inkMuted,
          primary: brand.palette.primary,
          onPrimary: brand.palette.onPrimary,
          accent: brand.palette.accent,
          border: brand.palette.border,
        }),
        typography: {
          displayFont: concepts.a.displayFont,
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
      concept: concepts.b.concept,
      summary: concepts.b.tagline,
      archetype: profileB.id,
      visualSchool: profileB.namedVisualSchool,
      designThesis: profileB.designThesis,
      forbiddenCliches: [...profileB.forbiddenCliches],
      tokens: {
        colors: solveDirectionPalette({
          surface: profileB.palette.background,
          surfaceElevated: profileB.palette.surface,
          surfaceSubtle: profileB.palette.surfaceSubtle,
          ink: profileB.palette.foreground,
          inkMuted: profileB.palette.mutedForeground,
          primary: brand.palette.secondary,
          onPrimary: '#FFFFFF',
          accent: brand.palette.primary,
          border: profileB.palette.border,
        }),
        typography: {
          displayFont: concepts.b.displayFont,
          bodyFont: concepts.b.bodyFont,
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
          radiusSmPx: 4,
          radiusMdPx: 8,
          radiusLgPx: 10,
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
      concept: concepts.c.concept,
      summary: concepts.c.tagline,
      archetype: profileC.id,
      visualSchool: profileC.namedVisualSchool,
      designThesis: profileC.designThesis,
      forbiddenCliches: [...profileC.forbiddenCliches],
      tokens: {
        colors: solveDirectionPalette({
          surface: profileC.palette.background,
          surfaceElevated: profileC.palette.surface,
          surfaceSubtle: profileC.palette.surfaceSubtle,
          ink: profileC.palette.foreground,
          inkMuted: profileC.palette.mutedForeground,
          primary: profileC.palette.primary,
          onPrimary: profileC.palette.primaryForeground,
          accent: brand.palette.primary,
          border: profileC.palette.border,
        }),
        typography: {
          displayFont: concepts.c.displayFont,
          bodyFont: concepts.c.bodyFont,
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
          radiusSmPx: 2,
          radiusMdPx: 4,
          radiusLgPx: 4,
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
    const bundle = buildPrototypeBundle(
      entry.id,
      entry.label,
      entry.concept,
      entry.tokens,
      content,
      context.brief.locale,
      context.brief.domain,
      entry.archetype,
    );
    return {
      id: entry.id,
      label: entry.label,
      concept: entry.concept,
      summary: entry.summary,
      archetype: entry.archetype,
      visualSchool: entry.visualSchool,
      designThesis: entry.designThesis,
      forbiddenCliches: entry.forbiddenCliches,
      locale: context.brief.locale,
      tokens: entry.tokens,
      sharedContent: content,
      prototypeHtml: bundle.prototypeHtml,
      viewports: {
        desktop: { width: 1280, html: bundle.desktopHtml },
        mobile: { width: 390, html: bundle.mobileHtml },
      },
      interactiveFeatures: [
        'viewport-switcher-1280-390',
        'tab-navigation',
        'item-selection-counter',
        'live-toast-feedback',
      ],
      css: bundle.css,
      js: bundle.js,
    };
  });
}

interface ParsedDomFingerprint {
  skeletonSignature: string;
  tagCounts: Record<string, number>;
  roleSignature: string;
  landmarkClasses: string[];
}

interface ParsedCssFingerprint {
  displayFont: string;
  bodyFont: string;
  h1FontSizePx: number | null;
  bodyLineHeight: number | null;
  cardPadPx: number | null;
  sectionGapPx: number | null;
  gridGapPx: number | null;
  radiusMdPx: number | null;
  btnRadius: string;
  borderWidthPx: number | null;
  shadow: string;
  gridTemplates: string[];
  displayModes: string[];
  motionNormalMs: number | null;
  motionFastMs: number | null;
  easing: string;
  pressScale: number | null;
  primaryColor: string;
  surfaceColor: string;
}

function extractDomFingerprint(html: string): ParsedDomFingerprint {
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyHtml = (bodyMatch?.[1] ?? html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

  const structuralTags = new Set([
    'header',
    'nav',
    'main',
    'article',
    'aside',
    'section',
    'figure',
    'figcaption',
    'blockquote',
    'dl',
    'ol',
    'ul',
    'li',
    'footer',
    'table',
    'form',
  ]);
  const tagSequence: string[] = [];
  const tagCounts: Record<string, number> = {};
  const roles: string[] = [];
  const landmarkClasses = new Set<string>();

  const tagRegex = /<([a-z][a-z0-9]*)([^>]*)>/gi;
  let match: RegExpExecArray | null = tagRegex.exec(bodyHtml);
  while (match !== null) {
    const tag = match[1]!.toLowerCase();
    const attrs = match[2] ?? '';
    if (structuralTags.has(tag)) {
      tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
      const roleMatch = attrs.match(/\brole=["']([^"']+)["']/i);
      const classMatch = attrs.match(/\bclass=["']([^"']+)["']/i);
      const primaryClass = classMatch?.[1]?.trim().split(/\s+/)[0] ?? '';
      if (primaryClass) landmarkClasses.add(`${tag}.${primaryClass}`);
      tagSequence.push(roleMatch?.[1] ? `${tag}[${roleMatch[1]}]` : tag);
      if (roleMatch?.[1]) roles.push(`${tag}:${roleMatch[1]}`);
    }
    match = tagRegex.exec(bodyHtml);
  }

  return {
    skeletonSignature: tagSequence.join('>'),
    tagCounts,
    roleSignature: roles.join('|'),
    landmarkClasses: [...landmarkClasses].sort(),
  };
}

function extractCssFingerprint(candidate: DirectionCandidate): ParsedCssFingerprint {
  const inlineStyles = [...candidate.prototypeHtml.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((m) => m[1] ?? '')
    .join('\n');
  const cssText = candidate.css && candidate.css.trim().length > 0 ? candidate.css : inlineStyles;

  const getVar = (name: string): string => {
    const m = cssText.match(new RegExp(`${name}\\s*:\\s*([^;\\n}]+)`, 'i'));
    return m?.[1]?.trim() ?? '';
  };
  const parsePx = (value: string): number | null => {
    const m = value.match(/(-?\d+(?:\.\d+)?)\s*px/i);
    return m?.[1] ? Number.parseFloat(m[1]) : null;
  };
  const parseMs = (value: string): number | null => {
    const m = value.match(/(-?\d+(?:\.\d+)?)\s*ms/i);
    if (m?.[1]) return Number.parseFloat(m[1]);
    const s = value.match(/(-?\d+(?:\.\d+)?)\s*s\b/i);
    return s?.[1] ? Number.parseFloat(s[1]) * 1000 : null;
  };
  const parseNum = (value: string): number | null => {
    const m = value.match(/(-?\d+(?:\.\d+)?)/);
    return m?.[1] ? Number.parseFloat(m[1]) : null;
  };

  const h1FontMatch = cssText.match(/h1\s*\{[^}]*font-size\s*:\s*([^;}\n]+)/i);
  const bodyLhMatch = cssText.match(/body\s*\{[^}]*line-height\s*:\s*([^;}\n]+)/i);
  const gridTemplates = [...cssText.matchAll(/grid-template-columns\s*:\s*([^;}\n]+)/gi)]
    .map((m) => m[1]!.replace(/\s+/g, ' ').trim())
    .sort();
  const displayModes = [...cssText.matchAll(/display\s*:\s*(grid|flex|inline-flex|block)/gi)].map(
    (m) => m[1]!.toLowerCase(),
  );

  const fallbackPadding = parsePx(cssText.match(/padding\s*:\s*(\d+(?:\.\d+)?px)/i)?.[1] ?? '');
  const fallbackRadius = parsePx(
    cssText.match(/border-radius\s*:\s*(\d+(?:\.\d+)?px)/i)?.[1] ?? '',
  );

  return {
    displayFont:
      getVar('--dir-font-display') ||
      (cssText.match(/font-family\s*:\s*([^;}\n]+)/i)?.[1]?.trim() ?? ''),
    bodyFont: getVar('--dir-font-body'),
    h1FontSizePx: parsePx(h1FontMatch?.[1] ?? ''),
    bodyLineHeight: parseNum(bodyLhMatch?.[1] ?? ''),
    cardPadPx: parsePx(getVar('--dir-card-pad')) ?? fallbackPadding,
    sectionGapPx: parsePx(getVar('--dir-section-gap')),
    gridGapPx: parsePx(getVar('--dir-grid-gap')),
    radiusMdPx: parsePx(getVar('--dir-radius-md')) ?? fallbackRadius,
    btnRadius: getVar('--dir-btn-radius'),
    borderWidthPx: parsePx(getVar('--dir-border-w')),
    shadow:
      getVar('--dir-shadow') || (cssText.match(/box-shadow\s*:\s*([^;}\n]+)/i)?.[1]?.trim() ?? ''),
    gridTemplates: [...new Set(gridTemplates)],
    displayModes: [...new Set(displayModes)].sort(),
    motionNormalMs: parseMs(getVar('--dir-motion-normal')),
    motionFastMs: parseMs(getVar('--dir-motion-fast')),
    easing: getVar('--dir-ease'),
    pressScale: parseNum(getVar('--dir-press-scale')),
    primaryColor: getVar('--dir-primary'),
    surfaceColor: getVar('--dir-surface'),
  };
}

function domStructuralDivergence(a: ParsedDomFingerprint, b: ParsedDomFingerprint): boolean {
  if (a.skeletonSignature !== b.skeletonSignature) return true;
  const keys = new Set([...Object.keys(a.tagCounts), ...Object.keys(b.tagCounts)]);
  for (const k of keys) {
    if ((a.tagCounts[k] ?? 0) !== (b.tagCounts[k] ?? 0)) return true;
  }
  if (a.landmarkClasses.join('|') !== b.landmarkClasses.join('|')) return true;
  return false;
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

  const parsedDoms = candidates.map((c) => extractDomFingerprint(c.prototypeHtml));
  const parsedCss = candidates.map((c) => extractCssFingerprint(c));
  const pairwise: PairwiseDiversityScore[] = [];
  const reasons: string[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const a = candidates[i]!;
      const b = candidates[j]!;
      const domA = parsedDoms[i]!;
      const domB = parsedDoms[j]!;
      const cssA = parsedCss[i]!;
      const cssB = parsedCss[j]!;

      const changedAxes: string[] = [];
      const unchangedAxes: string[] = [];

      // 1. Typography system (parsed from actual CSS font-family, h1 scale, line-height)
      const typoDiff =
        (cssA.displayFont !== cssB.displayFont && Boolean(cssA.displayFont || cssB.displayFont)) ||
        (cssA.bodyFont !== cssB.bodyFont && Boolean(cssA.bodyFont || cssB.bodyFont)) ||
        (cssA.h1FontSizePx !== null &&
          cssB.h1FontSizePx !== null &&
          Math.abs(cssA.h1FontSizePx - cssB.h1FontSizePx) >= 3) ||
        (cssA.bodyLineHeight !== null &&
          cssB.bodyLineHeight !== null &&
          Math.abs(cssA.bodyLineHeight - cssB.bodyLineHeight) >= 0.1);
      (typoDiff ? changedAxes : unchangedAxes).push('typography');

      // 2. Spacing & density (parsed from actual CSS spacing declarations; rejects trivial 1-3px tweaks)
      const cardPadDiff =
        cssA.cardPadPx !== null &&
        cssB.cardPadPx !== null &&
        Math.abs(cssA.cardPadPx - cssB.cardPadPx) >= 6;
      const sectionGapDiff =
        cssA.sectionGapPx !== null &&
        cssB.sectionGapPx !== null &&
        Math.abs(cssA.sectionGapPx - cssB.sectionGapPx) >= 8;
      const gridGapDiff =
        cssA.gridGapPx !== null &&
        cssB.gridGapPx !== null &&
        Math.abs(cssA.gridGapPx - cssB.gridGapPx) >= 6;
      const densityDiff = cardPadDiff || sectionGapDiff || gridGapDiff;
      (densityDiff ? changedAxes : unchangedAxes).push('density');

      // 3. Radius, border & elevation silhouette (parsed from actual CSS declarations)
      const radiusDiff =
        cssA.radiusMdPx !== null &&
        cssB.radiusMdPx !== null &&
        Math.abs(cssA.radiusMdPx - cssB.radiusMdPx) >= 4;
      const shapeDiff =
        radiusDiff ||
        cssA.btnRadius !== cssB.btnRadius ||
        cssA.shadow !== cssB.shadow ||
        (cssA.borderWidthPx !== null &&
          cssB.borderWidthPx !== null &&
          cssA.borderWidthPx !== cssB.borderWidthPx);
      (shapeDiff ? changedAxes : unchangedAxes).push('shape-and-elevation');

      // 4. Layout grammar (parsed from ACTUAL HTML DOM skeleton + CSS grid-template-columns)
      const domDiff = domStructuralDivergence(domA, domB);
      const gridDiff = cssA.gridTemplates.join('|') !== cssB.gridTemplates.join('|');
      const layoutDiff = domDiff || gridDiff;
      (layoutDiff ? changedAxes : unchangedAxes).push('layout-grammar');

      // 5. Interaction & motion dynamics (parsed from actual motion CSS)
      const motionDurationDiff =
        cssA.motionNormalMs !== null &&
        cssB.motionNormalMs !== null &&
        Math.abs(cssA.motionNormalMs - cssB.motionNormalMs) >= 40;
      const motionDiff =
        motionDurationDiff ||
        cssA.easing !== cssB.easing ||
        (cssA.pressScale !== null &&
          cssB.pressScale !== null &&
          Math.abs(cssA.pressScale - cssB.pressScale) >= 0.015);
      (motionDiff ? changedAxes : unchangedAxes).push('motion-dynamics');

      const structuralDistance = Number((changedAxes.length / 5).toFixed(2));
      const colorChanged =
        a.tokens.colors.primary !== b.tokens.colors.primary ||
        a.tokens.colors.surface !== b.tokens.colors.surface ||
        cssA.primaryColor !== cssB.primaryColor ||
        cssA.surfaceColor !== cssB.surfaceColor;
      const isColorOnlyClone =
        changedAxes.length <= 1 && (colorChanged || changedAxes.length === 0);

      if (isColorOnlyClone) {
        reasons.push(
          `Pair (${a.id}, ${b.id}) rejected as color-only clone: only ${changedAxes.length}/5 rendered DOM/CSS structural axes differ (unchanged: ${unchangedAxes.join(', ')}).`,
        );
      } else if (!domDiff) {
        reasons.push(
          `Pair (${a.id}, ${b.id}) rejected: HTML DOM structural skeleton is identical (${domA.skeletonSignature.slice(0, 80)}...).`,
        );
      } else if (structuralDistance < 0.6) {
        reasons.push(
          `Pair (${a.id}, ${b.id}) has insufficient rendered structural divergence (${changedAxes.length}/5 axes; minimum 3/5 required).`,
        );
      }

      pairwise.push({
        pair: [a.id, b.id],
        structuralDistance: domDiff ? structuralDistance : Math.min(structuralDistance, 0.4),
        changedAxes,
        unchangedAxes,
        isColorOnlyClone,
      });
    }
  }

  const minimumPairwiseDistance = Math.min(...pairwise.map((p) => p.structuralDistance));
  const anyColorOnlyClone = pairwise.some((p) => p.isColorOnlyClone);
  const valid = !anyColorOnlyClone && reasons.length === 0 && minimumPairwiseDistance >= 0.6;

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
    (buttonSource.tokens.shape.buttonSilhouette === 'pill-tactile' ||
      cardSource.tokens.shape.borderWidthPx >= 2)
  ) {
    conflictsDetected.push({
      code: 'SILHOUETTE_GEOMETRY_CLASH',
      severity: 'resolved',
      description: `Sharp editorial atmosphere from "${base.id}" clashed with tactile 2px/pill silhouettes from "${buttonSource.id}"/"${cardSource.id}".`,
      resolution:
        'Moderated card border width to 1px and harmonized button radius to balanced 8px so silhouettes cohere.',
    });
    tokens.shape.borderWidthPx = 1;
    tokens.shape.radiusSmPx = 4;
    tokens.shape.radiusMdPx = Math.min(tokens.shape.radiusMdPx, 10);
    reconciliations.push(
      'Harmonized corner radii and border stroke width across atmosphere, buttons, and cards.',
    );
  }

  // Rule conflict 2: Dense layout paired with oversized airy typography
  if (
    tokens.layout.grammar === 'compact-rail-split' &&
    tokens.typography.headingScaleRatio >= 1.5
  ) {
    conflictsDetected.push({
      code: 'DENSITY_TYPOGRAPHY_CLASH',
      severity: 'resolved',
      description: `Compact rail layout from "${layoutSource.id}" clashed with large editorial heading ratio (${tokens.typography.headingScaleRatio}) from "${typoSource.id}".`,
      resolution:
        'Stepped heading scale ratio down to 1.32 and card padding to 18px to prevent headline crowding.',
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
    reconciliations.push(
      'Moderated motion into restrained ease-out curve with minimal press scale.',
    );
  } else if (selection.motionAdjustment === 'more-expressive') {
    tokens.motion = {
      dynamics: 'snappy-spring',
      durationFastMs: Math.min(130, tokens.motion.durationFastMs),
      durationNormalMs: Math.min(200, tokens.motion.durationNormalMs),
      easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      pressScale: 0.95,
    };
    reconciliations.push(
      'Increased tactile spring overshoot for more expressive interactive feedback.',
    );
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
  const inferredLocale =
    base.locale ??
    (base.prototypeHtml.match(/<html[^>]+lang=["']([^"']+)["']/i)?.[1] as LocaleCode | undefined) ??
    'en-US';
  const bundle = buildPrototypeBundle(
    id,
    label,
    concept,
    tokens,
    base.sharedContent,
    inferredLocale,
    'universal',
    base.archetype,
  );

  return {
    candidate: {
      id,
      label,
      concept,
      archetype: base.archetype,
      visualSchool: base.visualSchool,
      designThesis: base.designThesis,
      forbiddenCliches: [...base.forbiddenCliches],
      locale: inferredLocale,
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
    pattern:
      /너무\s*ai|ai\s*같|ai가\s*만든|ai\s*스러운|그라데이션\s*(?:빼|제거|없애)|no\s*gradient|remove\s*gradient|anti-?slop|too\s*ai|ai-like|generic\s*ai|aiっぽい|ａｉっぽい|aiみたい|テンプレっぽい|量産型/i,
    summary:
      'Remove default AI SaaS clichés (purple gradients, excessive glow/blur, pill-card overuse) in favor of grounded ink/paper contrast and deliberate hierarchy.',
    apply: (tokens, deltas) => {
      setOrAddToken(
        tokens,
        'color.brand.primary',
        'color',
        '#1D3557',
        'Replace generic violet/indigo default with grounded deep ink blue',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'color.surface.gradient',
        'color',
        'none',
        'Remove ungrounded purple/glass decorative gradients',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'radius.md',
        'radius',
        '6px',
        'Reduce overly bubbly card radius to intentional 6px',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'layout.cardUsage',
        'custom',
        'hairline-sections-first',
        'Replace repetitive boxed cards with structured hairline sections',
        deltas.layout,
        'layout',
      );
      setOrAddToken(
        tokens,
        'typography.font.display',
        'typography',
        '"Fraunces", "Noto Serif KR", Georgia, serif',
        'Swap default Inter-everywhere pairing for distinctive display/body contrast',
        deltas.typography,
        'typography',
      );
    },
  },
  {
    id: 'more-japanese-service',
    pattern:
      /일본\s*서비스|일본스럽|japanese\s*service|japan\s*style|日本の?サービス|日本っぽ|日本らしく|日本語サービス|国内サービス/i,
    summary:
      'Adopt Japanese service ergonomics: strict CJK line-breaking, warm clean neutrals, clear tax-included price/badge structure, and compact scannable detail density.',
    apply: (tokens, deltas) => {
      setOrAddToken(
        tokens,
        'typography.font.body',
        'typography',
        '"Noto Sans JP", "Hiragino Kaku Gothic ProN", sans-serif',
        'Apply Japanese-native readability font stack',
        deltas.typography,
        'typography',
      );
      setOrAddToken(
        tokens,
        'typography.lineBreak',
        'typography',
        'strict',
        'Enable Japanese kinsoku shori (line-break: strict)',
        deltas.typography,
        'typography',
      );
      setOrAddToken(
        tokens,
        'typography.lineHeight.body',
        'typography',
        '1.7',
        'Give Japanese kanji/kana comfortable vertical breathing room',
        deltas.typography,
        'typography',
      );
      setOrAddToken(
        tokens,
        'layout.density',
        'spacing',
        'balanced-informative',
        'Organize specification, review, and pricing clarity cleanly',
        deltas.layout,
        'layout',
      );
      setOrAddToken(
        tokens,
        'color.surface.default',
        'color',
        '#FAF9F7',
        'Use calm warm-white ground common in high-trust Japanese retail/services',
        deltas.token,
        'token',
      );
    },
  },
  {
    id: 'luxury-not-old',
    pattern:
      /고급스럽지만\s*올드|고급.*모던|luxur.*not\s*old|modern\s*luxury|高級感.*古く(?:さ)?くな|古く(?:さ)?くな.*高級感|高級感|古くさくない|モダン.*ラグジュアリー/i,
    summary:
      'Achieve contemporary luxury through crisp ink-on-porcelain contrast, refined modern serif paired with clean sans, minimal 2-4px geometry, and quiet motion.',
    apply: (tokens, deltas) => {
      setOrAddToken(
        tokens,
        'color.surface.default',
        'color',
        '#FCFBF9',
        'Use crisp warm porcelain rather than heavy dark gold/beige',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'color.brand.primary',
        'color',
        '#1A1A1A',
        'Anchor luxury in architectural obsidian ink instead of dated ornate gold',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'radius.md',
        'radius',
        '2px',
        'Architectural sharp edges communicate editorial modernity',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'typography.font.display',
        'typography',
        '"Plus Jakarta Sans", "Pretendard Variable", sans-serif',
        'Keep display forms modern and geometric with generous tracking',
        deltas.typography,
        'typography',
      );
      setOrAddToken(
        tokens,
        'motion.duration.normal',
        'motion',
        '280ms',
        'Smooth, unhurried ease-out motion without sluggishness',
        deltas.motion,
        'motion',
      );
    },
  },
  {
    id: 'snappy-tactile-interaction',
    pattern:
      /쫀득|탄력|snappy|springy|tactile\s*interaction|もちもち|もちっと|ぷにっと|気持ちいい|心地よい(?:押し心地|操作感|動き)|弾力/i,
    summary:
      'Introduce tactile spring response with crisp press feedback (scale 0.96), snappy 130ms response, and slight overshoot easing.',
    apply: (tokens, deltas) => {
      setOrAddToken(
        tokens,
        'motion.duration.fast',
        'motion',
        '130ms',
        'Tighten immediate micro-interaction latency',
        deltas.motion,
        'motion',
      );
      setOrAddToken(
        tokens,
        'motion.easing.emphasized',
        'motion',
        'cubic-bezier(0.34, 1.56, 0.64, 1)',
        'Add calibrated spring overshoot for tactile "쫀득" feel',
        deltas.motion,
        'motion',
      );
      setOrAddToken(
        tokens,
        'motion.spring.stiffness',
        'motion',
        '390',
        'High-responsiveness spring stiffness',
        deltas.motion,
        'motion',
      );
      setOrAddToken(
        tokens,
        'motion.gesture.pressScale',
        'motion',
        '0.96',
        'Noticeable yet controlled active press compression',
        deltas.motion,
        'motion',
      );
    },
  },
  {
    id: 'cramped-stuffy',
    pattern:
      /답답|좁아|빡빡|cramped|stuffy|cluttered|窮屈|息苦しい|圧迫感|ごちゃごちゃ|余白が(?:少ない|足りない)/i,
    summary:
      'Relieve visual congestion by expanding section/card padding, increasing line-height, thinning borders, and clarifying typographic hierarchy.',
    apply: (tokens, deltas) => {
      setOrAddToken(
        tokens,
        'space.cardPadding',
        'spacing',
        '24px',
        'Increase internal card breathing room',
        deltas.layout,
        'layout',
      );
      setOrAddToken(
        tokens,
        'space.sectionGap',
        'spacing',
        '40px',
        'Open vertical rhythm between major sections',
        deltas.layout,
        'layout',
      );
      setOrAddToken(
        tokens,
        'typography.lineHeight.body',
        'typography',
        '1.72',
        'Open body line-height to reduce visual density',
        deltas.typography,
        'typography',
      );
      setOrAddToken(
        tokens,
        'border.default',
        'border',
        '1px solid rgba(15, 23, 42, 0.08)',
        'Soften heavy box outlines that create visual clutter',
        deltas.token,
        'token',
      );
    },
  },
  {
    id: 'too-startup-generic',
    pattern: /스타트업\s*느낌|startup\s*feel|too\s*startup|スタートアップ(?:感|っぽ|風|みたい)?/i,
    summary:
      'Move away from generic bright-blue/rounded startup templates toward composed institutional restraint, sharper structure, and mature color contrast.',
    apply: (tokens, deltas) => {
      setOrAddToken(
        tokens,
        'color.brand.primary',
        'color',
        '#18362F',
        'Replace bright SaaS blue with mature deep pine',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'radius.md',
        'radius',
        '4px',
        'Tighten overly playful rounded corners',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'layout.heroStyle',
        'custom',
        'editorial-structured',
        'Replace centered gradient hero + pill badges with structured editorial grid',
        deltas.layout,
        'layout',
      );
    },
  },
  {
    id: 'cute-not-childish',
    pattern:
      /귀엽지만\s*유치|cute.*not\s*childish|playful.*mature|(?:可愛い|かわいい).*(?:幼くな|子供っぽくな|子どもっぽくな)|(?:幼くな|子供っぽくな|子どもっぽくな).*(?:可愛い|かわいい)|大人(?:可愛い|かわいい)|幼くない/i,
    summary:
      'Balance warmth and charm with adult restraint: soft muted pastels on clean neutrals, subtle 10–12px rounding, clean typography, and gentle micro-springs.',
    apply: (tokens, deltas) => {
      setOrAddToken(
        tokens,
        'color.accent',
        'color',
        '#D48C84',
        'Use desaturated terracotta-blush instead of neon candy pink',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'color.surface.default',
        'color',
        '#FDFBF7',
        'Warm ivory backdrop grounds playful accents',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'radius.md',
        'radius',
        '12px',
        'Friendly rounded corners without oversized cartoon pills',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'motion.easing.standard',
        'motion',
        'cubic-bezier(0.25, 1.2, 0.5, 1)',
        'Gentle buoyant motion without bouncy chaos',
        deltas.motion,
        'motion',
      );
    },
  },
  {
    id: 'high-density-tabular',
    pattern:
      /숫자\s*가독성|tabular|표\s*밀도|고밀도|데이터\s*밀도|테이블\s*밀도|dense\s*table|high\s*density|ledger\s*density|数字.*見やす|表.*密度/i,
    summary:
      'Optimize operational and financial tables with tabular-nums alignment, compact cell padding, high-density tabular rhythm, and clear monospace numeric rendering.',
    apply: (tokens, deltas) => {
      setOrAddToken(
        tokens,
        'typography.fontVariantNumeric',
        'typography',
        'tabular-nums',
        'Align numeric columns vertically for rapid ledger and settlement scanning',
        deltas.typography,
        'typography',
      );
      setOrAddToken(
        tokens,
        'space.tableCellPadding',
        'spacing',
        '8px 12px',
        'Tighten table cell padding for high-density operational scannability',
        deltas.layout,
        'layout',
      );
      setOrAddToken(
        tokens,
        'layout.density',
        'spacing',
        'high-density-tabular',
        'Adopt high-density tabular layout grammar for dense data workflows',
        deltas.layout,
        'layout',
      );
      setOrAddToken(
        tokens,
        'typography.font.mono',
        'typography',
        '"JetBrains Mono", "Pretendard Variable", monospace',
        'Ensure crisp tabular numeric readability across Latin figures and Korean labels',
        deltas.typography,
        'typography',
      );
    },
  },
  {
    id: 'institutional-trust',
    pattern:
      /신뢰감|차분한\s*신뢰|기관(?:급)?\s*신뢰|금융\s*신뢰|정산\s*신뢰|trustworthy|institutional\s*trust|calm\s*trust|信頼感/i,
    summary:
      'Establish calm institutional trust through composed deep-navy authority, glare-free neutral surfaces, crisp structural hairlines, and measured 180ms motion.',
    apply: (tokens, deltas) => {
      setOrAddToken(
        tokens,
        'color.brand.primary',
        'color',
        '#0F3D5E',
        'Anchor institutional trust in composed deep slate-navy',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'color.surface.default',
        'color',
        '#F8FAFC',
        'Provide a calm, glare-free cool neutral surface for accountable workflows',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'border.default',
        'border',
        '1px solid rgba(15, 23, 42, 0.12)',
        'Define crisp structural hairlines for financial and operational clarity',
        deltas.token,
        'token',
      );
      setOrAddToken(
        tokens,
        'motion.duration.normal',
        'motion',
        '180ms',
        'Use crisp, restrained motion timing to reinforce reliability',
        deltas.motion,
        'motion',
      );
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

  const tokenMap = new Map<string, TokenEntry>(spec.tokens.map((t) => [t.name, { ...t }]));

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
    setOrAddToken(
      tokenMap,
      'space.cardPadding',
      'spacing',
      '20px',
      'Calibrate balanced spatial rhythm',
      deltas.layout,
      'layout',
    );
    setOrAddToken(
      tokenMap,
      'motion.duration.normal',
      'motion',
      '220ms',
      'Normalize transition cadence',
      deltas.motion,
      'motion',
    );
    setOrAddToken(
      tokenMap,
      'typography.lineHeight.body',
      'typography',
      '1.62',
      'Improve text readability',
      deltas.typography,
      'typography',
    );
  }

  const updatedTokens = [...tokenMap.values()];
  const usedIds = new Set(spec.decisions.map((decision) => decision.id));
  let feedbackNumber = spec.decisions.length + 1;
  while (usedIds.has(`decision-feedback-${feedbackNumber}`)) feedbackNumber += 1;
  const updatedSpec: DesignSystemSpec = {
    ...spec,
    tokens: updatedTokens,
    decisions: [
      ...spec.decisions,
      {
        id: `decision-feedback-${feedbackNumber}`,
        title: `Emotional feedback refinement (${matchedCues.join(', ')})`,
        purpose: `Translate subjective feedback "${trimmed}" into measurable design token adjustments.`,
        chosen: rationale.join(' '),
        alternatives: [
          {
            option: 'Keep previous token baseline',
            rejectedReason: 'Did not address user emotional perception.',
          },
        ],
        impact: [...deltas.token, ...deltas.layout, ...deltas.motion, ...deltas.typography].map(
          (d) => d.property,
        ),
        verificationStatus: 'stale',
        decidedAt: new Date().toISOString(),
      },
    ],
  };

  const allDeltas = [...deltas.token, ...deltas.layout, ...deltas.motion, ...deltas.typography];
  const cssDiff = allDeltas
    .map(
      (d) =>
        `- --${d.property.replace(/\./g, '-')}: ${d.before};\n+ --${d.property.replace(/\./g, '-')}: ${d.after};`,
    )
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

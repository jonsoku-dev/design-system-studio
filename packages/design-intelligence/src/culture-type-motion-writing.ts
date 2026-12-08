import type { BrandIdentity } from './architecture-and-brand.js';
import type { ExpressionAxis } from './type-and-style.js';
import type { DomainKind, LocaleCode } from './types.js';
import { escapeHtml } from './types.js';

export interface CultureProfile {
  locale: LocaleCode;
  domain: DomainKind;
  languageName: string;
  informationDensity: 'airy' | 'balanced' | 'dense';
  mediaToTextRatio: number;
  ctaStructure: {
    mobilePlacement: 'sticky-bottom-bar' | 'inline-prominent' | 'floating-dock';
    secondaryActionStyle: 'text-link' | 'subtle-outline' | 'split-button';
    reassuranceNearCta: boolean;
    notes: string;
  };
  lineBreaking: {
    wordBreak: 'keep-all' | 'normal';
    lineBreak: 'strict' | 'auto';
    overflowWrap: 'break-word' | 'anywhere';
    hyphens: 'none' | 'auto';
    cssRule: string;
  };
  currencyFormat: {
    currencyCode: string;
    symbol: string;
    taxLabel?: string;
    example: string;
  };
  dateFormat: {
    pattern: string;
    example: string;
  };
  trustCues: string[];
  honorificAndTonePattern: string;
  promotionStyle: string;
  serviceConventions: string[];
}

export interface FontCandidate {
  family: string;
  role: 'display' | 'body' | 'mono' | 'cjk-fallback';
  scripts: string[];
  license: string;
  redistributable: boolean;
  variableFont: boolean;
  variableAxes?: string[];
  sizeAdjustPercent: number;
  fallbackStack: string;
  preloadHref?: string;
}

export interface TypeScaleEntry {
  token: string;
  fluidClamp: string;
  lineHeight: number;
  letterSpacing: string;
  fontWeight: number;
  numericVariant?: 'tabular-nums lining-nums';
}

export interface TypographySystem {
  locale: LocaleCode;
  primaryDisplayFont: FontCandidate;
  primaryBodyFont: FontCandidate;
  monoFont: FontCandidate;
  cjkFallbackFont: FontCandidate;
  scale: TypeScaleEntry[];
  opticalSizeAdjustCss: string;
  tabularNumsRule: string;
  overflowAndTruncationCss: string;
  webfontPreloadHtml: string;
  fontDisplayPolicy: 'swap' | 'optional';
  cssVariables: Record<string, string>;
  readabilityChecks: {
    minBodyPx: number;
    maxMeasureCh: number;
    cjkLineHeightAdequate: boolean;
    allLicensesVerified: boolean;
  };
}

export interface SvgIconEntry {
  name: string;
  category: 'navigation' | 'action' | 'status' | 'commerce' | 'system';
  svg: string;
}

export interface ImageGenerationRequest {
  kind: 'illustration' | 'empty-state' | 'onboarding' | 'mascot' | '3d-object' | 'texture' | 'skin';
  subject: string;
  artDirectionPrompt: string;
  palette: string[];
  aspectRatio: '1:1' | '4:3' | '16:9' | '3:4';
}

export interface ImageGenerationResult {
  status: 'generated' | 'deferred-to-svg-fallback';
  mimeType: string;
  uriOrData: string;
  appliedArtDirection: string;
}

export interface ImageGenerationProvider {
  readonly name: string;
  generate(request: ImageGenerationRequest): Promise<ImageGenerationResult>;
}

export interface GraphicAssetSystem {
  brandName: string;
  iconStyle: BrandIdentity['iconStyle'];
  icons: SvgIconEntry[];
  illustrations: {
    emptyStateSvg: string;
    onboardingSvg: string;
  };
  backgroundPatternSvg: string;
  artDirectionSpec: {
    paletteRules: string[];
    geometry: string;
    strokeWidthPx: number;
    lightingAndDepth: string;
    forbiddenMotifs: string[];
    imagePromptTemplate: string;
  };
  imageProviderContract: {
    providerName: string;
    supportedKinds: ImageGenerationRequest['kind'][];
    createRequest: (
      kind: ImageGenerationRequest['kind'],
      subject: string,
      aspectRatio?: ImageGenerationRequest['aspectRatio'],
    ) => ImageGenerationRequest;
  };
}

export interface SpringPhysics {
  stiffness: number;
  damping: number;
  mass: number;
  estimatedDurationMs: number;
}

export interface MotionSystem {
  expression: ExpressionAxis;
  character: BrandIdentity['motionIdentity']['character'];
  durationsMs: {
    instant: number;
    fast: number;
    normal: number;
    slow: number;
    deliberate: number;
  };
  easings: {
    standard: string;
    enter: string;
    exit: string;
    emphasized: string;
    linear: string;
  };
  springs: {
    snappy: SpringPhysics;
    gentle: SpringPhysics;
    bouncy: SpringPhysics;
    stiff: SpringPhysics;
  };
  transitions: {
    hover: string;
    press: string;
    surfaceReveal: string;
    modalEnter: string;
    pageTransition: string;
  };
  gestures: {
    pressScale: number;
    hoverLiftPx: number;
    dragElasticity: number;
    swipeThresholdPx: number;
  };
  feedback: {
    success: string;
    error: string;
    selection: string;
  };
  loading: {
    skeletonShimmerMs: number;
    spinnerRotationMs: number;
    progressEasing: string;
  };
  entranceExit: {
    enterTransform: string;
    exitTransform: string;
    staggerStepMs: number;
  };
  pageTransition: {
    strategy: 'crossfade-slide' | 'opacity-fade' | 'shared-axis';
    durationMs: number;
  };
  reducedMotion: {
    mediaQuery: '@media (prefers-reduced-motion: reduce)';
    fallbackDurationMs: number;
    disableTransforms: boolean;
    cssBlock: string;
  };
  cssVariables: Record<string, string>;
}

export interface MotionPerformanceValidation {
  passed: boolean;
  targetFrameBudgetMs: number;
  layoutThrashPropertiesFound: string[];
  reducedMotionCovered: boolean;
  warnings: string[];
  recommendations: string[];
}

export interface UxWritingTemplates {
  cta: {
    primary: string;
    secondary: string;
    destructive: string;
    confirm: string;
    cancel: string;
  };
  error: {
    network: string;
    validation: string;
    permission: string;
  };
  success: {
    saved: string;
    completed: string;
  };
  empty: {
    list: string;
    search: string;
  };
  warning: {
    unsavedChanges: string;
    irreversibleAction: string;
  };
}

export interface UxWritingGuide {
  locale: LocaleCode;
  voice: string;
  toneRules: string[];
  templates: UxWritingTemplates;
  templatesByLocale: Record<'ko-KR' | 'ja-JP' | 'en-US', UxWritingTemplates>;
  currencyRules: string[];
  piiMaskingRules: string[];
  aiCopyRules: string[];
  formatCurrency: (amount: number, locale?: LocaleCode) => string;
  maskPii: (value: string, kind: 'email' | 'phone' | 'card' | 'name' | 'account') => string;
}

export function buildCultureProfile(locale: LocaleCode, domain: DomainKind): CultureProfile {
  const isCommerce = domain === 'beauty-commerce' || domain === 'commerce';
  const isFintech = domain === 'fintech';
  const isSaas = domain === 'b2b-saas' || domain === 'developer-tools';

  if (locale === 'ko-KR') {
    return {
      locale: 'ko-KR',
      domain,
      languageName: 'Korean',
      informationDensity: isSaas ? 'dense' : 'balanced',
      mediaToTextRatio: isCommerce ? 0.55 : isFintech ? 0.2 : 0.35,
      ctaStructure: {
        mobilePlacement: 'sticky-bottom-bar',
        secondaryActionStyle: 'subtle-outline',
        reassuranceNearCta: isFintech || isCommerce,
        notes:
          'Korean mobile users expect crisp single-focus sticky bottom CTAs with clear fee/benefit confirmation nearby.',
      },
      lineBreaking: {
        wordBreak: 'keep-all',
        lineBreak: 'auto',
        overflowWrap: 'break-word',
        hyphens: 'none',
        cssRule: 'word-break: keep-all; overflow-wrap: break-word;',
      },
      currencyFormat: {
        currencyCode: 'KRW',
        symbol: '원',
        example: '48,000원',
      },
      dateFormat: {
        pattern: 'YYYY.MM.DD (ddd)',
        example: '2026.12.06 (일)',
      },
      trustCues: isFintech
        ? [
            '수수료 무료/명시 표기',
            '보안 인증 배지 및 송금 전 수취인 재확인',
            '실시간 처리 상태 안내',
          ]
        : ['실구매자 리뷰 및 평점 요약', '무료배송/교환 기준 명확 표기', '고객센터·정품 보증 안내'],
      honorificAndTonePattern:
        '해요체 중심의 명료하고 친절한 대화형 문체 (불필요한 과장/느낌표 배제)',
      promotionStyle: isCommerce
        ? '혜택 수치와 기한을 구조화된 배지로 명확 제시'
        : '절제된 인라인 안내',
      serviceConventions: [
        '한 손 조작을 고려한 하단 고정 CTA 및 바텀시트 활용',
        '단어 단위 줄바꿈(word-break: keep-all)으로 한글 가독성 보호',
        '단계별 점진적 정보 공개로 인지 부담 최소화',
      ],
    };
  }

  if (locale === 'ja-JP') {
    return {
      locale: 'ja-JP',
      domain,
      languageName: 'Japanese',
      informationDensity: isCommerce ? 'balanced' : isSaas ? 'dense' : 'balanced',
      mediaToTextRatio: isCommerce ? 0.6 : 0.35,
      ctaStructure: {
        mobilePlacement: 'sticky-bottom-bar',
        secondaryActionStyle: 'subtle-outline',
        reassuranceNearCta: true,
        notes:
          'Japanese users expect tax-included pricing (税込), delivery/return clarity, and courteous confirmation cues right next to the primary CTA.',
      },
      lineBreaking: {
        wordBreak: 'normal',
        lineBreak: 'strict',
        overflowWrap: 'break-word',
        hyphens: 'none',
        cssRule: 'line-break: strict; word-break: normal; overflow-wrap: break-word;',
      },
      currencyFormat: {
        currencyCode: 'JPY',
        symbol: '¥',
        taxLabel: '税込',
        example: '¥3,850（税込）',
      },
      dateFormat: {
        pattern: 'YYYY年M月D日（ddd）',
        example: '2026年12月6日（日）',
      },
      trustCues: isCommerce
        ? ['税込価格の明記', '肌質・年代別レビューとスウォッチ比較', '配送日数・返品条件の事前明示']
        : ['公式認証・セキュリティ説明の明記', '操作前の確認ステップ', '丁寧なエラー復帰ガイド'],
      honorificAndTonePattern: '丁寧語（です・ます調）を基本とし、安心感と配慮ある案内文を徹底',
      promotionStyle: '過度な煽りを避け、限定特典やポイント還元を整理されたラベルで表現',
      serviceConventions: [
        '禁則処理（line-break: strict）で句読点・括弧の行頭配置を防止',
        '商品仕様・成分・注意事項へのスムーズなアクセス設計',
        '色味やサイズ比較の正確さを重視したレイアウト',
      ],
    };
  }

  return {
    locale,
    domain,
    languageName: 'English',
    informationDensity: isSaas ? 'dense' : 'balanced',
    mediaToTextRatio: isCommerce ? 0.5 : 0.3,
    ctaStructure: {
      mobilePlacement: isCommerce ? 'sticky-bottom-bar' : 'inline-prominent',
      secondaryActionStyle: 'text-link',
      reassuranceNearCta: isFintech || isCommerce,
      notes:
        'Clear primary CTA hierarchy with concise verb-first labels and low-friction secondary actions.',
    },
    lineBreaking: {
      wordBreak: 'normal',
      lineBreak: 'auto',
      overflowWrap: 'break-word',
      hyphens: 'none',
      cssRule: 'overflow-wrap: break-word; hyphens: none;',
    },
    currencyFormat: {
      currencyCode: 'USD',
      symbol: '$',
      example: '$48.00',
    },
    dateFormat: {
      pattern: 'MMM D, YYYY',
      example: 'Dec 6, 2026',
    },
    trustCues: [
      'Transparent pricing and cancellation terms',
      'Verified customer proof and clear security badges',
      'Predictable undo/error recovery feedback',
    ],
    honorificAndTonePattern: 'Direct, active-voice, human-centered product copy without jargon',
    promotionStyle: 'Restrained eyebrow announcement or inline value callout',
    serviceConventions: [
      'Clear typographic contrast between headline, summary, and metadata',
      'Keyboard-first accessibility on desktop and 44px+ touch targets on mobile',
      'Scannable short paragraphs with tabular numerals for metrics and pricing',
    ],
  };
}

export function buildTypographySystem(
  brand: BrandIdentity,
  culture: CultureProfile,
): TypographySystem {
  const isEditorial = brand.motionIdentity.character === 'calm-editorial';

  const displayFont: FontCandidate =
    culture.locale === 'ja-JP'
      ? isEditorial
        ? {
            family: 'Shippori Mincho',
            role: 'display',
            scripts: ['ja', 'latin'],
            license: 'SIL-OFL-1.1',
            redistributable: true,
            variableFont: false,
            sizeAdjustPercent: 98,
            fallbackStack: '"Shippori Mincho", "Hiragino Mincho ProN", "Yu Mincho", serif',
            preloadHref:
              'https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@500;700&display=swap',
          }
        : {
            family: 'Zen Kaku Gothic New',
            role: 'display',
            scripts: ['ja', 'latin'],
            license: 'SIL-OFL-1.1',
            redistributable: true,
            variableFont: false,
            sizeAdjustPercent: 97,
            fallbackStack: '"Zen Kaku Gothic New", "Hiragino Sans", "Yu Gothic", sans-serif',
            preloadHref:
              'https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@500;700&display=swap',
          }
      : culture.locale === 'ko-KR'
        ? isEditorial
          ? {
              family: 'Noto Serif KR',
              role: 'display',
              scripts: ['ko', 'latin'],
              license: 'SIL-OFL-1.1',
              redistributable: true,
              variableFont: true,
              variableAxes: ['wght'],
              sizeAdjustPercent: 96,
              fallbackStack: '"Noto Serif KR", "AppleMyungjo", Georgia, serif',
              preloadHref:
                'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400..700&display=swap',
            }
          : {
              family: 'Pretendard Variable',
              role: 'display',
              scripts: ['ko', 'latin'],
              license: 'SIL-OFL-1.1',
              redistributable: true,
              variableFont: true,
              variableAxes: ['wght'],
              sizeAdjustPercent: 97,
              fallbackStack:
                '"Pretendard Variable", "Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
            }
        : isEditorial
          ? {
              family: 'Fraunces',
              role: 'display',
              scripts: ['latin'],
              license: 'SIL-OFL-1.1',
              redistributable: true,
              variableFont: true,
              variableAxes: ['wght', 'opsz'],
              sizeAdjustPercent: 100,
              fallbackStack: '"Fraunces", Georgia, "Times New Roman", serif',
              preloadHref:
                'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500..700&display=swap',
            }
          : {
              family: 'Plus Jakarta Sans',
              role: 'display',
              scripts: ['latin'],
              license: 'SIL-OFL-1.1',
              redistributable: true,
              variableFont: true,
              variableAxes: ['wght'],
              sizeAdjustPercent: 100,
              fallbackStack:
                '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
              preloadHref:
                'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500..800&display=swap',
            };

  const bodyFont: FontCandidate =
    culture.locale === 'ja-JP'
      ? {
          family: 'Noto Sans JP',
          role: 'body',
          scripts: ['ja', 'latin'],
          license: 'SIL-OFL-1.1',
          redistributable: true,
          variableFont: true,
          variableAxes: ['wght'],
          sizeAdjustPercent: 96,
          fallbackStack: '"Noto Sans JP", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif',
          preloadHref:
            'https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400..700&display=swap',
        }
      : culture.locale === 'ko-KR'
        ? {
            family: 'Pretendard Variable',
            role: 'body',
            scripts: ['ko', 'latin'],
            license: 'SIL-OFL-1.1',
            redistributable: true,
            variableFont: true,
            variableAxes: ['wght'],
            sizeAdjustPercent: 97,
            fallbackStack:
              '"Pretendard Variable", "Pretendard", "Noto Sans KR", -apple-system, sans-serif',
          }
        : {
            family: 'IBM Plex Sans',
            role: 'body',
            scripts: ['latin'],
            license: 'SIL-OFL-1.1',
            redistributable: true,
            variableFont: true,
            variableAxes: ['wght'],
            sizeAdjustPercent: 100,
            fallbackStack:
              '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
            preloadHref:
              'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400..600&display=swap',
          };

  const monoFont: FontCandidate = {
    family: 'JetBrains Mono',
    role: 'mono',
    scripts: ['latin'],
    license: 'SIL-OFL-1.1',
    redistributable: true,
    variableFont: true,
    variableAxes: ['wght'],
    sizeAdjustPercent: 95,
    fallbackStack: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  };

  const cjkFallbackFont: FontCandidate =
    culture.locale === 'ja-JP'
      ? {
          family: 'Noto Sans JP Optical',
          role: 'cjk-fallback',
          scripts: ['ja'],
          license: 'SIL-OFL-1.1',
          redistributable: true,
          variableFont: true,
          sizeAdjustPercent: 95,
          fallbackStack: '"Hiragino Sans", "Yu Gothic", sans-serif',
        }
      : {
          family: 'Pretendard Optical',
          role: 'cjk-fallback',
          scripts: ['ko'],
          license: 'SIL-OFL-1.1',
          redistributable: true,
          variableFont: true,
          sizeAdjustPercent: 96,
          fallbackStack: '"Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
        };

  const isCjk = culture.locale === 'ko-KR' || culture.locale === 'ja-JP';
  const bodyLineHeight = isCjk ? 1.68 : 1.55;

  const scale: TypeScaleEntry[] = [
    {
      token: 'display',
      fluidClamp: 'clamp(2.125rem, 1.65rem + 2vw, 3.25rem)',
      lineHeight: isCjk ? 1.24 : 1.12,
      letterSpacing: isCjk ? '-0.025em' : '-0.03em',
      fontWeight: 700,
    },
    {
      token: 'h1',
      fluidClamp: 'clamp(1.625rem, 1.35rem + 1.2vw, 2.25rem)',
      lineHeight: isCjk ? 1.3 : 1.2,
      letterSpacing: isCjk ? '-0.02em' : '-0.025em',
      fontWeight: 700,
    },
    {
      token: 'h2',
      fluidClamp: 'clamp(1.25rem, 1.1rem + 0.7vw, 1.625rem)',
      lineHeight: isCjk ? 1.38 : 1.28,
      letterSpacing: '-0.015em',
      fontWeight: 600,
    },
    {
      token: 'h3',
      fluidClamp: 'clamp(1.0625rem, 1rem + 0.35vw, 1.25rem)',
      lineHeight: 1.4,
      letterSpacing: '-0.01em',
      fontWeight: 600,
    },
    {
      token: 'bodyLg',
      fluidClamp: 'clamp(1rem, 0.96rem + 0.2vw, 1.125rem)',
      lineHeight: bodyLineHeight,
      letterSpacing: '0em',
      fontWeight: 400,
    },
    {
      token: 'body',
      fluidClamp: 'clamp(0.9375rem, 0.91rem + 0.12vw, 1rem)',
      lineHeight: bodyLineHeight,
      letterSpacing: '0em',
      fontWeight: 400,
    },
    {
      token: 'bodySm',
      fluidClamp: 'clamp(0.8125rem, 0.8rem + 0.08vw, 0.875rem)',
      lineHeight: isCjk ? 1.6 : 1.5,
      letterSpacing: '0.005em',
      fontWeight: 400,
    },
    {
      token: 'caption',
      fluidClamp: 'clamp(0.75rem, 0.74rem + 0.05vw, 0.8125rem)',
      lineHeight: 1.45,
      letterSpacing: '0.015em',
      fontWeight: 500,
    },
    {
      token: 'numeric',
      fluidClamp: 'clamp(1.125rem, 1rem + 0.6vw, 1.5rem)',
      lineHeight: 1.2,
      letterSpacing: '-0.01em',
      fontWeight: 600,
      numericVariant: 'tabular-nums lining-nums',
    },
  ];

  const opticalSizeAdjustCss = [
    '@font-face {',
    `  font-family: "${cjkFallbackFont.family}";`,
    `  src: local("${bodyFont.family}"), local("Hiragino Sans"), local("Apple SD Gothic Neo");`,
    `  size-adjust: ${cjkFallbackFont.sizeAdjustPercent}%;`,
    '  font-display: swap;',
    '}',
  ].join('\n');

  const tabularNumsRule =
    '.dss-numeric, [data-numeric="true"] { font-variant-numeric: tabular-nums lining-nums; font-feature-settings: "tnum" 1, "lnum" 1; }';

  const overflowAndTruncationCss = [
    `.dss-body-wrap { ${culture.lineBreaking.cssRule} }`,
    '.dss-truncate-1 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.dss-truncate-2 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }',
  ].join('\n');

  const preloadLinks: string[] = [];
  if (displayFont.preloadHref) {
    preloadLinks.push(`<link rel="preconnect" href="https://fonts.googleapis.com" />`);
    preloadLinks.push(`<link rel="stylesheet" href="${displayFont.preloadHref}" />`);
  }
  if (bodyFont.preloadHref && bodyFont.preloadHref !== displayFont.preloadHref) {
    preloadLinks.push(`<link rel="stylesheet" href="${bodyFont.preloadHref}" />`);
  }

  const cssVariables: Record<string, string> = {
    '--dss-font-display': displayFont.fallbackStack,
    '--dss-font-body': bodyFont.fallbackStack,
    '--dss-font-mono': monoFont.fallbackStack,
    '--dss-body-line-height': String(bodyLineHeight),
  };
  for (const entry of scale) {
    cssVariables[`--dss-text-${entry.token}`] = entry.fluidClamp;
    cssVariables[`--dss-leading-${entry.token}`] = String(entry.lineHeight);
    cssVariables[`--dss-tracking-${entry.token}`] = entry.letterSpacing;
  }

  return {
    locale: culture.locale,
    primaryDisplayFont: displayFont,
    primaryBodyFont: bodyFont,
    monoFont,
    cjkFallbackFont,
    scale,
    opticalSizeAdjustCss,
    tabularNumsRule,
    overflowAndTruncationCss,
    webfontPreloadHtml: preloadLinks.join('\n'),
    fontDisplayPolicy: 'swap',
    cssVariables,
    readabilityChecks: {
      minBodyPx: 14,
      maxMeasureCh: isCjk ? 38 : 68,
      cjkLineHeightAdequate: !isCjk || bodyLineHeight >= 1.6,
      allLicensesVerified: [displayFont, bodyFont, monoFont, cjkFallbackFont].every(
        (f) => f.redistributable && f.license.length > 0,
      ),
    },
  };
}

function makeIconSvg(
  name: string,
  pathMarkup: string,
  strokeWidth: number,
  linecap: 'round' | 'square',
): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="${linecap}" stroke-linejoin="${linecap === 'round' ? 'round' : 'miter'}" aria-hidden="true" data-icon="${name}">${pathMarkup}</svg>`;
}

export function buildGraphicAssetSystem(brand: BrandIdentity): GraphicAssetSystem {
  const sw = brand.iconStyle.strokeWidth;
  const cap: 'round' | 'square' = brand.iconStyle.cornerStyle === 'round' ? 'round' : 'square';

  const iconSpecs: ReadonlyArray<{
    name: string;
    category: SvgIconEntry['category'];
    path: string;
  }> = [
    {
      name: 'search',
      category: 'action',
      path: '<circle cx="11" cy="11" r="7"/><path d="M20 20L16.2 16.2"/>',
    },
    { name: 'close', category: 'action', path: '<path d="M6 6L18 18M18 6L6 18"/>' },
    { name: 'chevron-right', category: 'navigation', path: '<path d="M9 6L15 12L9 18"/>' },
    { name: 'chevron-down', category: 'navigation', path: '<path d="M6 9L12 15L18 9"/>' },
    { name: 'arrow-right', category: 'navigation', path: '<path d="M5 12H19M13 6L19 12L13 18"/>' },
    { name: 'check', category: 'status', path: '<path d="M5 13L9.5 17.5L19 7"/>' },
    {
      name: 'alert',
      category: 'status',
      path: '<path d="M12 4L21 19H3L12 4Z"/><path d="M12 10V13.5M12 16.5H12.01"/>',
    },
    {
      name: 'info',
      category: 'status',
      path: '<circle cx="12" cy="12" r="9"/><path d="M12 11V16M12 8H12.01"/>',
    },
    {
      name: 'heart',
      category: 'commerce',
      path: '<path d="M12 20S4 14.8 4 9.2A4.5 4.5 0 0 1 12 6.4A4.5 4.5 0 0 1 20 9.2C20 14.8 12 20 12 20Z"/>',
    },
    {
      name: 'cart',
      category: 'commerce',
      path: '<path d="M3 5H6L8 15H18L20 8H7"/><circle cx="9.5" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
    },
    {
      name: 'user',
      category: 'system',
      path: '<circle cx="12" cy="8" r="4"/><path d="M5 20C5.8 16.5 8.5 14.5 12 14.5C15.5 14.5 18.2 16.5 19 20"/>',
    },
    {
      name: 'settings',
      category: 'system',
      path: '<circle cx="12" cy="12" r="3"/><path d="M12 3V5M12 19V21M3 12H5M19 12H21M5.6 5.6L7 7M17 17L18.4 18.4M18.4 5.6L17 7M7 17L5.6 18.4"/>',
    },
    { name: 'filter', category: 'action', path: '<path d="M4 6H20L14 13V19L10 17V13L4 6Z"/>' },
    { name: 'plus', category: 'action', path: '<path d="M12 5V19M5 12H19"/>' },
    { name: 'minus', category: 'action', path: '<path d="M5 12H19"/>' },
    {
      name: 'shield',
      category: 'status',
      path: '<path d="M12 3L19 6V12C19 16.4 15.9 19.6 12 21C8.1 19.6 5 16.4 5 12V6L12 3Z"/>',
    },
  ];

  const icons: SvgIconEntry[] = iconSpecs.map((spec) => ({
    name: spec.name,
    category: spec.category,
    svg: makeIconSvg(spec.name, spec.path, sw, cap),
  }));

  const { palette } = brand;
  const emptyStateSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160" width="240" height="160" role="img" aria-label="${escapeHtml(brand.name)} empty state illustration">`,
    `<rect x="12" y="16" width="216" height="128" rx="12" fill="${palette.surfaceSubtle}" stroke="${palette.border}" stroke-width="1.5"/>`,
    `<rect x="44" y="42" width="152" height="16" rx="4" fill="${palette.surfaceElevated}" stroke="${palette.border}"/>`,
    `<rect x="44" y="68" width="112" height="12" rx="4" fill="${palette.border}"/>`,
    `<rect x="44" y="90" width="84" height="12" rx="4" fill="${palette.border}" opacity="0.7"/>`,
    `<circle cx="182" cy="102" r="22" fill="${palette.primary}" opacity="0.14"/>`,
    `<circle cx="182" cy="102" r="10" fill="${palette.primary}"/>`,
    `</svg>`,
  ].join('');

  const onboardingSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180" role="img" aria-label="${escapeHtml(brand.name)} onboarding illustration">`,
    `<rect x="8" y="10" width="304" height="160" rx="16" fill="${palette.surfaceSubtle}"/>`,
    `<rect x="32" y="34" width="116" height="112" rx="10" fill="${palette.surfaceElevated}" stroke="${palette.border}" stroke-width="1.5"/>`,
    `<rect x="48" y="52" width="84" height="44" rx="6" fill="${palette.primary}" opacity="0.18"/>`,
    `<rect x="48" y="108" width="60" height="10" rx="3" fill="${palette.ink}" opacity="0.75"/>`,
    `<rect x="48" y="124" width="44" height="8" rx="3" fill="${palette.inkMuted}" opacity="0.5"/>`,
    `<circle cx="226" cy="78" r="34" fill="${palette.accent}" opacity="0.22"/>`,
    `<path d="M196 122H268" stroke="${palette.primary}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M196 136H248" stroke="${palette.border}" stroke-width="3" stroke-linecap="round"/>`,
    `</svg>`,
  ].join('');

  const backgroundPatternSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">`,
    `<defs><pattern id="dss-grid-${brand.identityAnchorHash}" width="16" height="16" patternUnits="userSpaceOnUse">`,
    `<path d="M 16 0 L 0 0 0 16" fill="none" stroke="${palette.border}" stroke-width="0.6" opacity="0.55"/>`,
    `</pattern></defs>`,
    `<rect width="64" height="64" fill="url(#dss-grid-${brand.identityAnchorHash})"/>`,
    `</svg>`,
  ].join('');

  const artDirectionSpec = {
    paletteRules: [
      `Primary accent: ${palette.primary}`,
      `Secondary ink: ${palette.ink}`,
      `Background ground: ${palette.surface} / ${palette.surfaceSubtle}`,
    ],
    geometry: brand.graphicStyle.geometry,
    strokeWidthPx: sw,
    lightingAndDepth: brand.graphicStyle.texture,
    forbiddenMotifs: [
      'Generic purple-pink neon blobs unrelated to brand',
      'Inconsistent mixed stroke weights inside one icon family',
      'Low-contrast clip-art clutter behind text',
    ],
    imagePromptTemplate: `Editorial ${brand.graphicStyle.geometry} illustration for ${brand.name}, ${brand.graphicStyle.texture}, restrained palette (${palette.surface}, ${palette.primary}, ${palette.accent}), clean composition, no text overlay.`,
  };

  return {
    brandName: brand.name,
    iconStyle: { ...brand.iconStyle },
    icons,
    illustrations: {
      emptyStateSvg,
      onboardingSvg,
    },
    backgroundPatternSvg,
    artDirectionSpec,
    imageProviderContract: {
      providerName: 'pluggable-art-directed-image-provider',
      supportedKinds: [
        'illustration',
        'empty-state',
        'onboarding',
        'mascot',
        '3d-object',
        'texture',
        'skin',
      ],
      createRequest: (kind, subject, aspectRatio = '4:3') => ({
        kind,
        subject,
        artDirectionPrompt: `${artDirectionSpec.imagePromptTemplate} Subject: ${subject}`,
        palette: [palette.surface, palette.primary, palette.accent, palette.ink],
        aspectRatio,
      }),
    },
  };
}

export function buildMotionSystem(
  brand: BrandIdentity,
  expression: ExpressionAxis = 'interactive',
): MotionSystem {
  const isMotionCentric =
    expression === 'motion-centric' || brand.motionIdentity.character === 'kinetic-bold';
  const isStatic = expression === 'static';
  const isEditorial = brand.motionIdentity.character === 'calm-editorial';

  const durationsMs = isStatic
    ? { instant: 40, fast: 90, normal: 140, slow: 200, deliberate: 260 }
    : isEditorial
      ? { instant: 80, fast: 180, normal: 280, slow: 420, deliberate: 560 }
      : isMotionCentric
        ? { instant: 60, fast: 150, normal: 240, slow: 380, deliberate: 520 }
        : { instant: 60, fast: 140, normal: 220, slow: 320, deliberate: 440 };

  const easings = {
    standard: isEditorial ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'cubic-bezier(0.2, 0, 0, 1)',
    enter: 'cubic-bezier(0.16, 1, 0.3, 1)',
    exit: 'cubic-bezier(0.4, 0, 1, 1)',
    emphasized: isMotionCentric
      ? 'cubic-bezier(0.34, 1.56, 0.64, 1)'
      : 'cubic-bezier(0.25, 0.8, 0.25, 1)',
    linear: 'linear',
  };

  const springs = {
    snappy: {
      stiffness: isMotionCentric ? 420 : 360,
      damping: 28,
      mass: 0.9,
      estimatedDurationMs: durationsMs.fast,
    },
    gentle: { stiffness: 180, damping: 24, mass: 1, estimatedDurationMs: durationsMs.normal },
    bouncy: { stiffness: 320, damping: 18, mass: 0.9, estimatedDurationMs: durationsMs.slow },
    stiff: { stiffness: 520, damping: 38, mass: 1, estimatedDurationMs: durationsMs.instant + 60 },
  };

  const reducedMotionCss = [
    '@media (prefers-reduced-motion: reduce) {',
    '  *, *::before, *::after {',
    '    animation-duration: 0.01ms !important;',
    '    animation-iteration-count: 1 !important;',
    '    transition-duration: 0.01ms !important;',
    '    scroll-behavior: auto !important;',
    '  }',
    '}',
  ].join('\n');

  const cssVariables: Record<string, string> = {
    '--dss-motion-instant': `${durationsMs.instant}ms`,
    '--dss-motion-fast': `${durationsMs.fast}ms`,
    '--dss-motion-normal': `${durationsMs.normal}ms`,
    '--dss-motion-slow': `${durationsMs.slow}ms`,
    '--dss-motion-deliberate': `${durationsMs.deliberate}ms`,
    '--dss-ease-standard': easings.standard,
    '--dss-ease-enter': easings.enter,
    '--dss-ease-exit': easings.exit,
    '--dss-ease-emphasized': easings.emphasized,
  };

  return {
    expression,
    character: brand.motionIdentity.character,
    durationsMs,
    easings,
    springs,
    transitions: {
      hover: `transform ${durationsMs.fast}ms ${easings.standard}, opacity ${durationsMs.fast}ms ${easings.standard}, background-color ${durationsMs.fast}ms ${easings.standard}`,
      press: `transform ${durationsMs.instant}ms ${easings.exit}`,
      surfaceReveal: `transform ${durationsMs.normal}ms ${easings.enter}, opacity ${durationsMs.normal}ms ${easings.enter}`,
      modalEnter: `transform ${durationsMs.normal}ms ${easings.emphasized}, opacity ${durationsMs.fast}ms ${easings.enter}`,
      pageTransition: `opacity ${durationsMs.normal}ms ${easings.standard}, transform ${durationsMs.normal}ms ${easings.enter}`,
    },
    gestures: {
      pressScale: isStatic ? 1 : isMotionCentric ? 0.96 : 0.98,
      hoverLiftPx: isStatic ? 0 : isEditorial ? 2 : 3,
      dragElasticity: isMotionCentric ? 0.25 : 0.12,
      swipeThresholdPx: 56,
    },
    feedback: {
      success: `transform ${durationsMs.fast}ms ${easings.emphasized}`,
      error: `transform ${durationsMs.fast}ms ${easings.standard}`,
      selection: `transform ${durationsMs.instant}ms ${easings.standard}, opacity ${durationsMs.instant}ms ${easings.standard}`,
    },
    loading: {
      skeletonShimmerMs: 1400,
      spinnerRotationMs: 850,
      progressEasing: easings.standard,
    },
    entranceExit: {
      enterTransform: isEditorial ? 'translate3d(0, 10px, 0)' : 'translate3d(0, 6px, 0)',
      exitTransform: 'translate3d(0, -4px, 0)',
      staggerStepMs: isStatic ? 0 : 40,
    },
    pageTransition: {
      strategy: isEditorial ? 'opacity-fade' : isMotionCentric ? 'shared-axis' : 'crossfade-slide',
      durationMs: durationsMs.normal,
    },
    reducedMotion: {
      mediaQuery: '@media (prefers-reduced-motion: reduce)',
      fallbackDurationMs: 1,
      disableTransforms: true,
      cssBlock: reducedMotionCss,
    },
    cssVariables,
  };
}

const LAYOUT_THRASH_PROPERTIES = [
  'width',
  'height',
  'top',
  'left',
  'right',
  'bottom',
  'margin',
  'margin-top',
  'margin-left',
  'padding',
  'padding-top',
  'border-width',
  'font-size',
] as const;

export function validateMotionPerformance(
  motion: MotionSystem,
  customTransitionStrings?: readonly string[],
): MotionPerformanceValidation {
  const transitionsToInspect = [
    ...Object.values(motion.transitions),
    ...Object.values(motion.feedback),
    ...(customTransitionStrings ?? []),
  ];

  const layoutThrashPropertiesFound = new Set<string>();
  const warnings: string[] = [];
  const recommendations: string[] = [];

  for (const rule of transitionsToInspect) {
    const lower = rule.toLowerCase();
    for (const prop of LAYOUT_THRASH_PROPERTIES) {
      const regex = new RegExp(`(^|[,\\s;])${prop}(\\s|:|$)`, 'i');
      if (regex.test(lower)) {
        layoutThrashPropertiesFound.add(prop);
      }
    }
    if (/\ball\s+\d+ms/i.test(lower)) {
      warnings.push(
        `Avoid "transition: all" ("${rule}") as it can animate layout properties unexpectedly.`,
      );
      recommendations.push(
        'Explicitly list GPU-composited properties such as transform and opacity.',
      );
    }
  }

  if (motion.durationsMs.fast > 250) {
    warnings.push(
      `Fast micro-interaction duration (${motion.durationsMs.fast}ms) exceeds 250ms responsiveness guideline.`,
    );
  }
  if (motion.durationsMs.deliberate > 900) {
    warnings.push(
      `Deliberate duration (${motion.durationsMs.deliberate}ms) risks sluggish perceived performance.`,
    );
  }

  const reducedMotionCovered =
    motion.reducedMotion.cssBlock.includes('prefers-reduced-motion: reduce') &&
    motion.reducedMotion.fallbackDurationMs <= 10;

  if (!reducedMotionCovered) {
    warnings.push('Missing prefers-reduced-motion accessibility fallback.');
    recommendations.push(
      'Add @media (prefers-reduced-motion: reduce) disabling non-essential motion.',
    );
  }

  if (layoutThrashPropertiesFound.size > 0) {
    warnings.push(
      `Animating layout-triggering CSS properties (${[...layoutThrashPropertiesFound].join(', ')}) risks exceeding the 16.67ms 60fps frame budget.`,
    );
    recommendations.push(
      'Replace layout property animations with transform (translate3d/scale) and opacity.',
    );
  }

  return {
    passed: layoutThrashPropertiesFound.size === 0 && reducedMotionCovered && warnings.length === 0,
    targetFrameBudgetMs: 16.67,
    layoutThrashPropertiesFound: [...layoutThrashPropertiesFound],
    reducedMotionCovered,
    warnings,
    recommendations,
  };
}

export function formatLocalizedCurrency(amount: number, locale: LocaleCode = 'en-US'): string {
  if (locale === 'ko-KR') {
    return `${Math.round(amount).toLocaleString('ko-KR')}원`;
  }
  if (locale === 'ja-JP') {
    return `¥${Math.round(amount).toLocaleString('ja-JP')}（税込）`;
  }
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function maskPiiValue(
  value: string,
  kind: 'email' | 'phone' | 'card' | 'name' | 'account',
): string {
  const trimmed = value.trim();
  if (!trimmed) return '';

  switch (kind) {
    case 'email': {
      const [local, domain] = trimmed.split('@');
      if (!local || !domain) return '***';
      const visible = local.slice(0, Math.min(2, local.length));
      return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
    }
    case 'phone': {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length < 7) return '***-****';
      return `${digits.slice(0, 3)}-****-${digits.slice(-4)}`;
    }
    case 'card': {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length < 4) return '****';
      return `****-****-****-${digits.slice(-4)}`;
    }
    case 'account': {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length <= 4) return '****';
      return `${digits.slice(0, 3)}-${'*'.repeat(Math.max(3, digits.length - 7))}-${digits.slice(-4)}`;
    }
    case 'name': {
      if (trimmed.length <= 1) return '*';
      if (trimmed.length === 2) return `${trimmed[0]}*`;
      return `${trimmed[0]}${'*'.repeat(trimmed.length - 2)}${trimmed[trimmed.length - 1]}`;
    }
  }
}

const TEMPLATES_BY_LOCALE: Record<'ko-KR' | 'ja-JP' | 'en-US', UxWritingTemplates> = {
  'ko-KR': {
    cta: {
      primary: '계속하기',
      secondary: '자세히 보기',
      destructive: '삭제하기',
      confirm: '확인',
      cancel: '취소',
    },
    error: {
      network: '연결이 잠시 불안정해요. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.',
      validation: '입력 내용을 한 번 더 확인해 주세요. 필수 항목이 비어 있거나 형식이 맞지 않아요.',
      permission: '이 작업에 필요한 권한이 없어요. 관리자에게 접근 권한을 요청해 주세요.',
    },
    success: {
      saved: '변경 내용을 안전하게 저장했어요.',
      completed: '요청하신 작업이 완료되었어요.',
    },
    empty: {
      list: '아직 등록된 항목이 없어요. 첫 항목을 추가해 시작해 보세요.',
      search: '일치하는 결과가 없어요. 다른 키워드나 필터로 다시 찾아보세요.',
    },
    warning: {
      unsavedChanges: '저장하지 않은 변경 내용이 있어요. 페이지를 나가면 수정 사항이 사라져요.',
      irreversibleAction: '삭제한 항목은 되돌릴 수 없어요. 계속 진행할까요?',
    },
  },
  'ja-JP': {
    cta: {
      primary: '次へ進む',
      secondary: '詳細を見る',
      destructive: '削除する',
      confirm: '確定する',
      cancel: 'キャンセル',
    },
    error: {
      network: '通信が不安定なようです。接続状況をご確認のうえ、もう一度お試しください。',
      validation: '入力内容をご確認ください。必須項目または形式に誤りがあります。',
      permission: 'この操作を行う権限がありません。管理者にお問い合わせください。',
    },
    success: {
      saved: '変更内容を保存しました。',
      completed: '手続きが完了しました。',
    },
    empty: {
      list: '表示できる項目がまだありません。新しく追加して始めましょう。',
      search:
        '条件に一致する結果が見つかりませんでした。キーワードや絞り込みを変更してお試しください。',
    },
    warning: {
      unsavedChanges: '保存されていない変更があります。このまま移動すると編集内容は失われます。',
      irreversibleAction: '削除すると元に戻すことはできません。続行してもよろしいですか？',
    },
  },
  'en-US': {
    cta: {
      primary: 'Continue',
      secondary: 'View details',
      destructive: 'Delete item',
      confirm: 'Confirm',
      cancel: 'Cancel',
    },
    error: {
      network: 'Connection interrupted. Check your network and try again.',
      validation: 'Review the highlighted fields and fix the formatting before continuing.',
      permission:
        'You do not have permission to perform this action. Contact your workspace admin.',
    },
    success: {
      saved: 'Changes saved.',
      completed: 'Action completed successfully.',
    },
    empty: {
      list: 'No items yet. Create your first item to get started.',
      search: 'No matching results. Try adjusting your search terms or clearing active filters.',
    },
    warning: {
      unsavedChanges: 'You have unsaved changes. Leaving now will discard your edits.',
      irreversibleAction: 'This action cannot be undone. Are you sure you want to proceed?',
    },
  },
};

export function buildUxWritingGuide(brand: BrandIdentity, culture: CultureProfile): UxWritingGuide {
  const activeKey: 'ko-KR' | 'ja-JP' | 'en-US' =
    culture.locale === 'ko-KR' ? 'ko-KR' : culture.locale === 'ja-JP' ? 'ja-JP' : 'en-US';
  const templates = TEMPLATES_BY_LOCALE[activeKey];

  return {
    locale: culture.locale,
    voice: `${brand.uxWritingIdentity.voice} (${culture.honorificAndTonePattern})`,
    toneRules: [
      ...brand.uxWritingIdentity.guidelines,
      `Honorific / register: ${culture.honorificAndTonePattern}`,
      'State what happened and the clearest next action in every error message.',
      'Keep CTA buttons under 3 words (or 10 CJK characters) using specific verbs.',
    ],
    templates,
    templatesByLocale: TEMPLATES_BY_LOCALE,
    currencyRules: [
      `Primary currency format: ${culture.currencyFormat.example} (${culture.currencyFormat.currencyCode})`,
      'Always render monetary figures with tabular numerals (font-variant-numeric: tabular-nums).',
      ...(culture.currencyFormat.taxLabel
        ? [
            `Include tax clarity label "${culture.currencyFormat.taxLabel}" adjacent to consumer prices.`,
          ]
        : []),
    ],
    piiMaskingRules: [
      'Mask email local parts after the first 2 characters (e.g. jo***@example.com).',
      'Mask phone middle digits (010-****-5678) and card numbers except last 4 digits.',
      'Never log unmasked account numbers or full personal names in confirmation previews unless explicitly revealed.',
    ],
    aiCopyRules: [
      `Use ${activeKey} templates as the canonical baseline when generating new screens.`,
      'Never invent inconsistent CTA verbs (e.g., avoid mixing "Confirm", "OK", and "Submit" for identical actions).',
      'Always pair empty states with one clear recovery or creation CTA.',
      'Respect word-break and punctuation rules for the target locale.',
    ],
    formatCurrency: (amount: number, localeOverride?: LocaleCode) =>
      formatLocalizedCurrency(amount, localeOverride ?? culture.locale),
    maskPii: maskPiiValue,
  };
}

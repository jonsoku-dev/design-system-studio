import { randomUUID } from 'node:crypto';
import type {
  BenchmarkSourceSummary,
  KnowledgeCatalog,
  KnowledgePatternEntry,
  KnowledgeVisibility,
} from '@dss/core-graph';
import type { DomainKind, LocaleCode, ProjectBrief } from './types.js';
import { slugify } from './types.js';

export type InputSpecificityLevel = 1 | 2 | 3 | 4 | 5;
export type InputSpecificityCategory =
  | 'abstract'
  | 'service'
  | 'reference'
  | 'concrete'
  | 'existing-assets';

export type InterviewMode = 'quick' | 'guided' | 'deep' | 'autonomous';

export const REFERENCE_TYPES = [
  'url',
  'github-repo',
  'npm-package',
  'figma-url',
  'screenshot',
  'mobile-screen',
  'logo-image',
  'brand-pdf',
  'token-file',
  'codebase',
  'docs-site',
  'natural-language',
] as const;
export type ReferenceType = (typeof REFERENCE_TYPES)[number];

export const REFERENCE_ASPECTS = [
  'typography',
  'interaction',
  'layout',
  'color',
  'motion',
  'writing',
  'all',
] as const;
export type ReferenceAspect = (typeof REFERENCE_ASPECTS)[number];

export interface ExtractedInputSignals {
  domain?: DomainKind;
  locale?: LocaleCode;
  audience?: string;
  constraints: string[];
  references: string[];
  platforms: string[];
  accessibilityTargets: string[];
  existingAssets: string[];
  moodKeywords: string[];
  requestedAutonomous: boolean;
}

export interface InputSpecificityClassification {
  level: InputSpecificityLevel;
  category: InputSpecificityCategory;
  confidence: number;
  signals: ExtractedInputSignals;
  recommendedMode: InterviewMode;
  canStartAutonomously: boolean;
  reasons: string[];
}

export interface InterviewQuestion {
  id: string;
  round: number;
  topic:
    | 'domain'
    | 'audience'
    | 'visual-direction'
    | 'platform'
    | 'accessibility'
    | 'distribution'
    | 'brand'
    | 'motion'
    | 'operations';
  prompt: string;
  rationale: string;
  suggestedOptions: string[];
  required: boolean;
  dependsOn?: string[];
  answer?: string;
}

export interface InterviewSession {
  id: string;
  input: string;
  systemName?: string;
  classification: InputSpecificityClassification;
  mode: InterviewMode;
  recommendedMode: InterviewMode;
  questions: InterviewQuestion[];
  answers: Record<string, string>;
  readyToGenerate: boolean;
  skipInterviewReason?: string;
  autonomousPlan?: string[];
  createdAt: string;
}

export interface RawReferenceInput {
  type?: ReferenceType;
  source: string;
  aspects?: ReferenceAspect[];
  excludeAspects?: Exclude<ReferenceAspect, 'all'>[];
  notes?: string;
  label?: string;
}

export interface ParsedReference {
  id: string;
  type: ReferenceType;
  source: string;
  label: string;
  aspects: ReferenceAspect[];
  excludeAspects: Exclude<ReferenceAspect, 'all'>[];
  notes?: string;
  inferredType: boolean;
  inferredAspects: boolean;
}

export interface ExternalResearchFinding {
  title: string;
  url?: string;
  summary: string;
  competitorName?: string;
  patterns?: string[];
}

export type DomainWebFetcherResult =
  | ExternalResearchFinding[]
  | {
      summary?: string;
      findings?: ExternalResearchFinding[];
      competitors?: CompetitorInsight[];
      differentiators?: string[];
    }
  | string;

export type DomainWebFetcher = (query: string) => Promise<DomainWebFetcherResult>;

export interface ResearchDomainOptions {
  offline?: boolean;
  allowedVisibilities?: KnowledgeVisibility[];
  maxPatterns?: number;
  webFetcher?: DomainWebFetcher;
}

export interface CompetitorInsight {
  name: string;
  market: LocaleCode;
  designPatterns: string[];
  strengths: string[];
  differentiationOpportunity: string;
}

export interface RecommendedUiLibrary {
  name: string;
  role: string;
  license: string;
  reason: string;
}

export interface DomainResearchReport {
  domain: DomainKind;
  locale: LocaleCode;
  mode: 'offline-local-only' | 'hybrid-with-catalog';
  externalNetworkUsed: boolean;
  externalResearchNote: string;
  externalFindings?: ExternalResearchFinding[];
  marketSummary: string;
  targetUserTraits: string[];
  competitors: CompetitorInsight[];
  recommendedLibraries: RecommendedUiLibrary[];
  catalogMatches: {
    sources: BenchmarkSourceSummary[];
    patterns: KnowledgePatternEntry[];
    antiPatterns: KnowledgePatternEntry[];
  };
  differentiationDirections: string[];
}

const DOMAIN_DETECTORS: ReadonlyArray<{ domain: DomainKind; pattern: RegExp }> = [
  {
    domain: 'beauty-commerce',
    pattern: /뷰티|화장품|코스메틱|beauty|cosmetic|skincare|makeup|コスメ|美容/i,
  },
  {
    domain: 'fintech',
    pattern:
      /금융|핀테크|주식|투자|송금|뱅킹|결제|은행|fintech|banking|trading|stock|wallet|金融|投資|決済/i,
  },
  {
    domain: 'game',
    pattern: /게임|rpg|퀘스트|인벤토리|game|gaming|esports|hud|ゲーム|クエスト/i,
  },
  {
    domain: 'hospitality',
    pattern: /숙박|호텔|예약|여행|료칸|hotel|hospitality|booking|travel|stay|宿泊|ホテル|旅館/i,
  },
  {
    domain: 'b2b-saas',
    pattern: /b2b|saas|대시보드|어드민|관리자|엔터프라이즈|dashboard|analytics|admin|crm|erp/i,
  },
  {
    domain: 'commerce',
    pattern:
      /커머스|쇼핑|중고거래|마켓|스토어|ecommerce|commerce|marketplace|shop|retail|フリマ|通販/i,
  },
  {
    domain: 'healthcare',
    pattern: /의료|헬스케어|병원|건강|health|medical|clinic|patient|医療/i,
  },
  {
    domain: 'education',
    pattern: /교육|학습|강의|에듀테크|education|edtech|learning|course|lms|student|教育|学習/i,
  },
  {
    domain: 'developer-tools',
    pattern: /개발자|cli|ide|api\s*docs|developer|devtools|sdk/i,
  },
];

const LOCALE_DETECTORS: ReadonlyArray<{ locale: LocaleCode; pattern: RegExp }> = [
  { locale: 'ja-JP', pattern: /일본|일본어|일본인|japan|japanese|tokyo|ja-jp|日本|日本語/i },
  { locale: 'ko-KR', pattern: /한국|한글|국내|korea|korean|seoul|ko-kr|[가-힣]/ },
  { locale: 'ja-JP', pattern: /[\u3040-\u30FF]/ },
  { locale: 'en-US', pattern: /미국|영어권|글로벌|english|us market|global|en-us/i },
];

const KNOWN_REFERENCE_BRANDS =
  /toss|토스|무신사|musinsa|shadcn|radix|mui|material|apple|hig|linear|stripe|airbnb|seed|당근|네이버|라인|line|mercari|rakuten|zozo|figma/i;

function detectDomain(text: string): DomainKind | undefined {
  for (const detector of DOMAIN_DETECTORS) {
    if (detector.pattern.test(text)) {
      return detector.domain;
    }
  }
  return undefined;
}

function detectLocale(text: string): LocaleCode | undefined {
  // Prioritize explicit Japanese or English market mention before fallback script detection
  if (/일본|일본어|일본인|japan|japanese|ja-jp|日本|日本語/i.test(text)) {
    return 'ja-JP';
  }
  if (/미국|영어권|글로벌|us market|english-speaking|en-us/i.test(text)) {
    return 'en-US';
  }
  if (/한국|국내|korea|korean|ko-kr/i.test(text)) {
    return 'ko-KR';
  }
  for (const detector of LOCALE_DETECTORS) {
    if (detector.pattern.test(text)) {
      return detector.locale;
    }
  }
  return 'en-US';
}

function extractAudience(text: string): string | undefined {
  const koMatch = text.match(
    /([0-9]{2}대\s*[남녀여성]*|[가-힣A-Za-z0-9\s]{2,20}(?:대상|사용자|고객|유저|타깃))/,
  );
  if (koMatch?.[1]) return koMatch[1].trim();
  const enMatch = text.match(
    /(?:for|targeting)\s+([A-Za-z0-9\s,'-]{3,40}?)(?:\.|,|with|that|who|$)/i,
  );
  if (enMatch?.[1]) return enMatch[1].trim();
  return undefined;
}

function extractSignals(input: string): ExtractedInputSignals {
  const domain = detectDomain(input);
  const locale = detectLocale(input);
  const audience = extractAudience(input);

  const constraints: string[] = [];
  if (/데이터\s*밀도|high\s*density|dense|compact/i.test(input))
    constraints.push('high-data-density');
  if (/여백|airy|spacious|넉넉/i.test(input)) constraints.push('generous-whitespace');
  if (/다크\s*모드|dark\s*mode/i.test(input)) constraints.push('dark-mode');
  if (/react/i.test(input)) constraints.push('framework:react');
  if (/vue/i.test(input)) constraints.push('framework:vue');
  if (/tailwind/i.test(input)) constraints.push('styling:tailwind');
  if (/headless/i.test(input)) constraints.push('style:headless');
  if (/모션|애니메이션|motion|animation/i.test(input)) constraints.push('motion-emphasis');

  const accessibilityTargets: string[] = [];
  if (/wcag\s*aaa/i.test(input)) accessibilityTargets.push('WCAG-AAA');
  else if (/wcag\s*aa|접근성|a11y|accessibility/i.test(input)) accessibilityTargets.push('WCAG-AA');

  const platforms: string[] = [];
  if (/모바일|mobile|ios|android|앱|app/i.test(input)) platforms.push('mobile');
  if (/웹|web|react|브라우저|사이트|site/i.test(input)) platforms.push('web');
  if (/데스크톱|desktop|b2b|saas|대시보드/i.test(input)) platforms.push('desktop');
  if (/멀티플랫폼|multi-?platform/i.test(input)) platforms.push('multi-platform');

  const existingAssets: string[] = [];
  if (/figma\s*(파일|file|url|디자인)|https?:\/\/(?:www\.)?figma\.com/i.test(input)) {
    existingAssets.push('figma-file');
  }
  if (
    /기존\s*(프로젝트\s*)?코드|기존\s*소스|existing\s*code|codebase|리포지토리|repo/i.test(input)
  ) {
    existingAssets.push('existing-codebase');
  }
  if (/기존\s*토큰|token\s*file|tokens\.json|brand\s*pdf|가이드라인\s*pdf/i.test(input)) {
    existingAssets.push('existing-tokens-or-pdf');
  }
  if (
    /운영\s*중인\s*디자인\s*시스템|기존\s*디자인\s*시스템|existing\s*design\s*system/i.test(input)
  ) {
    existingAssets.push('existing-design-system');
  }

  const references: string[] = [];
  const urlMatches = input.match(/https?:\/\/[^\s,)]+/gi);
  if (urlMatches) references.push(...urlMatches);
  const brandMatches = input.match(new RegExp(KNOWN_REFERENCE_BRANDS.source, 'gi'));
  if (brandMatches) {
    for (const m of brandMatches) {
      if (!references.some((r) => r.toLowerCase() === m.toLowerCase())) {
        references.push(m);
      }
    }
  }

  const moodKeywords: string[] = [];
  const moodList = [
    '예쁜',
    '고급',
    '친근',
    '미니멀',
    '모던',
    '따뜻',
    '귀엽',
    '세련',
    '신뢰',
    '감성',
    'luxury',
    'friendly',
    'minimal',
    'modern',
    'playful',
    'editorial',
    'clean',
    'bold',
    'warm',
  ];
  const lower = input.toLowerCase();
  for (const kw of moodList) {
    if (lower.includes(kw)) moodKeywords.push(kw);
  }

  const requestedAutonomous =
    /알아서|자율|자동으로|바로\s*(만들|생성)|autonomous|just\s*build|decide\s*for\s*me/i.test(
      input,
    );

  return {
    domain,
    locale,
    audience,
    constraints: [...new Set(constraints)],
    references: [...new Set(references)],
    platforms: [...new Set(platforms)],
    accessibilityTargets: [...new Set(accessibilityTargets)],
    existingAssets: [...new Set(existingAssets)],
    moodKeywords: [...new Set(moodKeywords)],
    requestedAutonomous,
  };
}

export function classifyInputSpecificity(input: string): InputSpecificityClassification {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Input prompt must be a non-empty string.');
  }

  const signals = extractSignals(trimmed);
  const reasons: string[] = [];

  // Level 5: Existing assets
  if (signals.existingAssets.length > 0) {
    reasons.push(`Detected existing assets: ${signals.existingAssets.join(', ')}`);
    return {
      level: 5,
      category: 'existing-assets',
      confidence: 0.94,
      signals,
      recommendedMode: signals.requestedAutonomous ? 'autonomous' : 'quick',
      canStartAutonomously: true,
      reasons,
    };
  }

  // Level 4: Concrete technical / accessibility / density requirements
  const concreteScore =
    (signals.constraints.length >= 2 ? 2 : signals.constraints.length) +
    (signals.accessibilityTargets.length > 0 ? 2 : 0) +
    (signals.domain ? 1 : 0) +
    (signals.platforms.length > 0 ? 1 : 0);

  if (concreteScore >= 4) {
    reasons.push('Prompt specifies concrete technical, platform, or accessibility constraints.');
    return {
      level: 4,
      category: 'concrete',
      confidence: 0.9,
      signals,
      recommendedMode: signals.requestedAutonomous ? 'autonomous' : 'quick',
      canStartAutonomously: true,
      reasons,
    };
  }

  // Level 3: Reference-based request
  if (signals.references.length > 0) {
    reasons.push(`Prompt provides explicit references: ${signals.references.join(', ')}`);
    return {
      level: 3,
      category: 'reference',
      confidence: 0.88,
      signals,
      recommendedMode: signals.requestedAutonomous ? 'autonomous' : 'guided',
      canStartAutonomously: signals.requestedAutonomous,
      reasons,
    };
  }

  // Level 2: Service/domain-based request
  if (signals.domain || signals.audience) {
    reasons.push(
      `Prompt identifies service domain (${signals.domain ?? 'unspecified'}) or target audience (${signals.audience ?? 'unspecified'}).`,
    );
    return {
      level: 2,
      category: 'service',
      confidence: 0.85,
      signals,
      recommendedMode: signals.requestedAutonomous ? 'autonomous' : 'guided',
      canStartAutonomously: signals.requestedAutonomous,
      reasons,
    };
  }

  // Level 1: Abstract request
  reasons.push(
    'Prompt is high-level/abstract without domain, references, or concrete constraints.',
  );
  return {
    level: 1,
    category: 'abstract',
    confidence: 0.82,
    signals,
    recommendedMode: signals.requestedAutonomous ? 'autonomous' : 'guided',
    canStartAutonomously: signals.requestedAutonomous,
    reasons,
  };
}

function buildTargetedQuestions(
  classification: InputSpecificityClassification,
  mode: InterviewMode,
): InterviewQuestion[] {
  if (mode === 'autonomous') return [];

  const { signals } = classification;
  const pool: InterviewQuestion[] = [];

  if (!signals.domain) {
    pool.push({
      id: 'q-domain',
      round: 1,
      topic: 'domain',
      prompt: '어떤 서비스나 제품 영역을 위한 디자인 시스템인가요?',
      rationale: '도메인별 컴포넌트와 정보 밀도, UX Writing 원칙을 결정합니다.',
      suggestedOptions: [
        '커머스/뷰티',
        '핀테크/금융',
        'B2B SaaS',
        '범용 UI 라이브러리',
        '게임/엔터테인먼트',
      ],
      required: true,
    });
  }

  if (!signals.audience) {
    pool.push({
      id: 'q-audience',
      round: 1,
      topic: 'audience',
      prompt: '주요 타깃 사용자와 핵심 서비스 시장(언어/문화권)은 어디인가요?',
      rationale: '언어별 타이포그래피, 줄바꿈, 통화 표기, 신뢰 요소를 맞춤 설계합니다.',
      suggestedOptions: [
        '한국 모바일 사용자 (ko-KR)',
        '일본 소비자 시장 (ja-JP)',
        '글로벌/영어권 (en-US)',
      ],
      required: true,
    });
  }

  pool.push({
    id: 'q-visual-direction',
    round: 1,
    topic: 'visual-direction',
    prompt: '원하는 시각적 분위기와 정보 밀도 방향을 선택해 주세요.',
    rationale: '3개 시각 방향 후보 생성의 출발축과 레이아웃 문법을 정합니다.',
    suggestedOptions: [
      'Editorial Luxury (여유로운 여백)',
      'Soft Minimal (균형 밀도)',
      'High-Density Precision (컴팩트)',
    ],
    required: true,
  });

  if (signals.platforms.length === 0) {
    pool.push({
      id: 'q-platform',
      round: 1,
      topic: 'platform',
      prompt: '주력 배포 플랫폼과 화면 환경은 무엇인가요?',
      rationale: '터치 타깃 크기, 반응형 브레이크포인트, 내비게이션 패턴을 결정합니다.',
      suggestedOptions: ['모바일 웹/앱 중심', '데스크톱 웹 중심', '멀티플랫폼 (웹+모바일)'],
      required: false,
    });
  }

  pool.push({
    id: 'q-distribution',
    round: 2,
    topic: 'distribution',
    prompt: '컴포넌트 배포 방식과 스타일 구조를 어떻게 가져갈까요?',
    rationale: '패키지형, 소스 복사형(레지스트리), Headless 조합을 결정합니다.',
    suggestedOptions: ['Styled 패키지형', 'Source-copy / Registry형', 'Headless + Custom 스타일'],
    required: false,
  });

  if (signals.accessibilityTargets.length === 0) {
    pool.push({
      id: 'q-accessibility',
      round: 2,
      topic: 'accessibility',
      prompt: '목표 접근성 수준과 다크 모드 지원 여부를 알려주세요.',
      rationale: '최소 대비 기준과 토큰 모드 구성을 확정합니다.',
      suggestedOptions: [
        'WCAG AA + 라이트/다크 모드',
        'WCAG AAA + 고대비 지원',
        'WCAG AA + 라이트 우선',
      ],
      required: false,
    });
  }

  pool.push({
    id: 'q-brand',
    round: 2,
    topic: 'brand',
    prompt: '기존 브랜드 자산(로고/컬러/톤)이 있나요, 아니면 시스템 고유 브랜드를 함께 생성할까요?',
    rationale: '기존 브랜드 우선 적용 또는 신규 브랜드 아이덴티티 생성을 결정합니다.',
    suggestedOptions: [
      '고유 브랜드 함께 생성',
      '기존 브랜드 자산 유지',
      'Headless(브랜드 장식 생략)',
    ],
    required: false,
  });

  if (mode === 'deep') {
    pool.push(
      {
        id: 'q-motion',
        round: 3,
        topic: 'motion',
        prompt: '모션과 인터랙션의 존재감을 어느 수준으로 설정할까요?',
        rationale: 'Duration/Spring 물리 파라미터와 프레임 예산 정책을 결정합니다.',
        suggestedOptions: ['절제된 기능 중심', '자연스러운 피드백', '적극적인 시그니처 모션'],
        required: false,
        dependsOn: ['q-visual-direction'],
      },
      {
        id: 'q-operations',
        round: 3,
        topic: 'operations',
        prompt: '생성 이후 운영 정책(버전 상속, Figma 연동, AI 에이전트 소비 규칙)을 포함할까요?',
        rationale: 'AI 매니페스트, 감사 규칙, 마이그레이션 정책 범위를 결정합니다.',
        suggestedOptions: [
          '전체 운영 기능 활성화',
          '문서 사이트 + AI 매니페스트 중심',
          '경량 프로토타입 중심',
        ],
        required: false,
        dependsOn: ['q-distribution'],
      },
    );
    return pool;
  }

  if (mode === 'quick') {
    return pool.slice(0, 2);
  }

  // Guided mode: guaranteed 3 to 7 targeted questions
  if (pool.length < 3) {
    pool.push({
      id: 'q-motion-guided',
      round: 2,
      topic: 'motion',
      prompt: '인터랙션과 모션 감도는 어떤 방향을 선호하시나요?',
      rationale: '버튼·시트·전환의 반응성과 모션 토큰 세트를 결정합니다.',
      suggestedOptions: ['절제된 전환', '자연스러운 반응', '탄력 있는 시그니처 모션'],
      required: false,
    });
  }
  return pool.slice(0, 7);
}

const GENERIC_EXPLICIT_BRAND_BLOCKLIST = new Set([
  'design system',
  '디자인 시스템',
  'ui kit',
  'b2b',
  'saas',
  'b2b saas',
  'wcag',
  'wcag aa',
  'wcag aaa',
  'react',
  'vue',
  'tailwind',
  'tailwindcss',
  'tailwind v4',
  'css',
  'html',
  'ai',
  'api',
  'dark mode',
  'light mode',
  'tokens',
  'design tokens',
  'shadcn',
  'shadcn/ui',
  'figma',
  'typescript',
  'javascript',
  'mobile',
  'desktop',
  'web',
  'dashboard',
  'fintech',
  'commerce',
  'e-commerce',
  'button',
  'dialog',
  'input',
  'table',
  'card',
  'badge',
]);

function isValidExplicitBrandCandidate(raw: string): boolean {
  const trimmed = raw.trim();
  // A single character is a name in Korean or Japanese ("숨"), but not in Latin script.
  if (trimmed.length > 48 || /^[\x00-\x7F]?$/.test(trimmed)) return false;
  if (!/\p{L}/u.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  if (/[\\/]/.test(trimmed) || /\.(?:css|scss|json|tsx?|jsx?|html|md|svg|pdf)$/i.test(trimmed)) {
    return false;
  }
  const normalized = trimmed.replace(/\s+/g, ' ').toLowerCase();
  if (GENERIC_EXPLICIT_BRAND_BLOCKLIST.has(normalized)) return false;
  if (trimmed.split(/\s+/).length > 5) return false;
  if (/(?:같아|해줘|빼줘|높이고|스럽게|답답해|만들어|추천해)/.test(trimmed)) return false;
  return true;
}

const BRAND_LABEL =
  '(?:브랜드명|시스템명|서비스명|ブランド名|システム名|サービス名|(?<![A-Za-z])(?:brand|system)\\s*name)';
const LATIN = '[A-Za-z0-9\\u00C0-\\u024F]';
// Single quotes touching a Latin letter on the outside are apostrophes ("don't", "users'"), not quotation marks.
const singleQuoted = (open: string, close: string): string =>
  `(?<!${LATIN})${open}((?:[^${open}${close}\\n]|(?<=${LATIN})${close}(?=${LATIN})){1,48})${close}(?!${LATIN})`;
const QUOTED_NAME = [
  '"([^"\\n]{1,48})"',
  '“([^”\\n]{1,48})”',
  singleQuoted("'", "'"),
  singleQuoted('‘', '’'),
  '`([^`\\n]{1,48})`',
  '「([^」\\n]{1,48})」',
  '『([^』\\n]{1,48})』',
].join('|');

/**
 * Reads a name only after a label: `브랜드명: 한결 페이`, `브랜드명은 "한결 페이"`, `brand name is "Acme"`. Any other
 * text may be a button label, a heading or a tone word, so callers pass other names explicitly.
 */
export function extractExplicitBrandNameFromPrompt(prompt: string): string | undefined {
  const text = prompt.normalize('NFC').trim();
  const quoted = text
    .match(new RegExp(`${BRAND_LABEL}\\s*(?:은|는|は|is)?\\s*[:：]?\\s*(?:${QUOTED_NAME})`, 'iu'))
    ?.slice(1)
    .find((group) => group !== undefined)
    ?.trim();
  const unquoted = text
    .match(
      new RegExp(
        `${BRAND_LABEL}\\s*[:：]\\s*([\\p{L}\\p{N}][\\p{L}\\p{N}\\p{M} ._+#&!'’・-]{0,40})`,
        'iu',
      ),
    )?.[1]
    // The name ends at a sentence break ("Acme. Build…", not "St. Marks" or "J. Crew") or at " for …".
    ?.split(/(?<!\b(?:St|Dr|Mr|Mrs|Ms|\p{Lu}))\.\s|\sfor\s/u)[0]
    ?.replace(/[.\s]+$/, '');
  for (const candidate of [quoted, unquoted]) {
    if (candidate && isValidExplicitBrandCandidate(candidate)) return candidate;
  }
  return undefined;
}

export function createInterviewSession(
  input: string,
  mode?: InterviewMode,
  options?: { locale?: LocaleCode; systemName?: string },
): InterviewSession {
  const classification = classifyInputSpecificity(input);
  const explicitLocale = options?.locale?.trim()
    ? (options.locale.trim() as LocaleCode)
    : undefined;
  const explicitSystemName = options?.systemName?.trim() || undefined;
  if (explicitLocale) {
    classification.signals.locale = explicitLocale;
  }
  const chosenMode: InterviewMode = mode ?? 'guided';
  const createdAt = new Date().toISOString();

  // If user chose autonomous OR input is already concrete/existing-assets and mode was not explicitly deep
  const immediateAutonomous =
    chosenMode === 'autonomous' ||
    (mode === undefined && classification.canStartAutonomously && classification.level >= 4);

  if (immediateAutonomous) {
    return {
      id: `session-${slugify(input.slice(0, 24))}-${randomUUID().slice(0, 8)}`,
      input,
      ...(explicitSystemName ? { systemName: explicitSystemName } : {}),
      classification,
      mode: chosenMode === 'autonomous' ? 'autonomous' : 'quick',
      recommendedMode: classification.recommendedMode,
      questions: [],
      answers: {},
      readyToGenerate: true,
      skipInterviewReason:
        chosenMode === 'autonomous'
          ? 'Autonomous mode selected: proceeding directly to research, 3-direction prototyping, and verification.'
          : `Input classified as Level ${classification.level} (${classification.category}): sufficient concrete detail to start design immediately.`,
      autonomousPlan: [
        'Run domain and cultural research against local knowledge catalog',
        'Derive 6-layer component architecture and brand identity',
        'Generate 3 structurally distinct desktop/mobile interactive prototypes',
        'Evaluate across 12 quality dimensions with bounded self-critique loop',
      ],
      createdAt,
    };
  }

  const questions = buildTargetedQuestions(classification, chosenMode);
  return {
    id: `session-${slugify(input.slice(0, 24))}-${randomUUID().slice(0, 8)}`,
    input,
    ...(explicitSystemName ? { systemName: explicitSystemName } : {}),
    classification,
    mode: chosenMode,
    recommendedMode: classification.recommendedMode,
    questions,
    answers: {},
    readyToGenerate: questions.length === 0,
    createdAt,
  };
}

export function answerInterviewQuestion(
  session: InterviewSession,
  questionId: string,
  answer: string,
): InterviewSession {
  const target = session.questions.find((q) => q.id === questionId);
  if (!target) {
    throw new Error(`Unknown interview question id: "${questionId}"`);
  }
  const answers = { ...session.answers, [questionId]: answer.trim() };
  const questions = session.questions.map((q) =>
    q.id === questionId ? { ...q, answer: answer.trim() } : q,
  );
  const requiredComplete = questions.filter((q) => q.required).every((q) => Boolean(answers[q.id]));

  return {
    ...session,
    questions,
    answers,
    readyToGenerate: requiredComplete,
  };
}

export function finalizeInterviewToBrief(
  session: InterviewSession,
  projectId?: string,
  overrides?: { locale?: LocaleCode; name?: string },
): ProjectBrief {
  const { signals } = session.classification;
  const combined = `${session.input} ${Object.values(session.answers).join(' ')}`;
  const domain = signals.domain ?? detectDomain(combined) ?? 'universal';
  const overrideLocale = overrides?.locale?.trim()
    ? (overrides.locale.trim() as LocaleCode)
    : undefined;
  const locale = overrideLocale ?? signals.locale ?? detectLocale(combined) ?? 'en-US';
  const platforms = signals.platforms.length > 0 ? signals.platforms : ['web', 'mobile'];
  const name =
    overrides?.name?.trim() ||
    session.systemName?.trim() ||
    extractExplicitBrandNameFromPrompt(session.input);

  return {
    projectId: projectId ?? `proj-${slugify(domain)}-${slugify(locale)}`,
    ...(name ? { name } : {}),
    prompt: session.input,
    domain,
    locale,
    targetAudience: signals.audience ?? session.answers['q-audience'],
    platforms,
    accessibilityTarget: signals.accessibilityTargets[0] ?? 'WCAG-AA',
    constraints: signals.constraints,
  };
}

function inferReferenceType(source: string): ReferenceType {
  const s = source.trim();
  const lower = s.toLowerCase();
  if (/figma\.com\/(file|design|proto)/i.test(s)) return 'figma-url';
  if (/github\.com\/[^/\s]+\/[^/\s]+/i.test(s) || /^gh:/i.test(s)) return 'github-repo';
  if (
    /^npm:/i.test(s) ||
    /npmjs\.com\/package\//i.test(s) ||
    /^@[a-z0-9-]+\/[a-z0-9-]+$/i.test(s)
  ) {
    return 'npm-package';
  }
  if (/\.pdf$/i.test(lower) || /brand.*guide|가이드라인.*pdf/i.test(lower)) return 'brand-pdf';
  if (/tokens?\.(json|dtcg\.json|css|yaml)$/i.test(lower) || /design-tokens/i.test(lower)) {
    return 'token-file';
  }
  if (/logo.*\.(svg|png|webp|jpg)$/i.test(lower) || /로고/i.test(lower)) return 'logo-image';
  if (/mobile.*screen|ios.*screen|android.*screen|모바일\s*화면/i.test(lower))
    return 'mobile-screen';
  if (/\.(png|jpg|jpeg|webp|gif)$/i.test(lower) || /screenshot|스크린샷/i.test(lower)) {
    return 'screenshot';
  }
  if (/docs\.|\/docs(\/|$)|storybook|문서\s*사이트/i.test(lower)) return 'docs-site';
  if (/^(\.\/|\/|src\/|packages\/)/i.test(s) || /codebase|소스코드/i.test(lower)) {
    return 'codebase';
  }
  if (/^https?:\/\//i.test(s)) return 'url';
  return 'natural-language';
}

function inferAspectsFromText(text: string): {
  aspects: ReferenceAspect[];
  excludeAspects: Exclude<ReferenceAspect, 'all'>[];
} {
  const lower = text.toLowerCase();
  const aspects = new Set<ReferenceAspect>();
  const exclude = new Set<Exclude<ReferenceAspect, 'all'>>();

  const rules: ReadonlyArray<{ aspect: Exclude<ReferenceAspect, 'all'>; pattern: RegExp }> = [
    { aspect: 'typography', pattern: /typography|타이포|서체|폰트|font/i },
    { aspect: 'interaction', pattern: /interaction|인터랙션|상호작용|조작/i },
    { aspect: 'layout', pattern: /layout|레이아웃|배치|그리드|정보\s*전달/i },
    { aspect: 'color', pattern: /color|컬러|색상|팔레트|palette/i },
    { aspect: 'motion', pattern: /motion|모션|애니메이션|animation|transition/i },
    { aspect: 'writing', pattern: /writing|문체|카피|톤|copy|ux\s*writing/i },
  ];

  const clauses = lower.split(/[.,;\n]+|하고|이며|하지만|그런데|\band\b|\bbut\b|\bwhile\b/i);

  for (const clause of clauses) {
    const isExcludeClause = /(?:제외|유지|빼고|안\s*씀|except|exclude|without|keep our)/i.test(
      clause,
    );
    for (const rule of rules) {
      if (rule.pattern.test(clause)) {
        if (isExcludeClause) {
          exclude.add(rule.aspect);
        } else {
          aspects.add(rule.aspect);
        }
      }
    }
  }

  if (aspects.size === 0) {
    aspects.add('all');
  }
  return {
    aspects: [...aspects],
    excludeAspects: [...exclude],
  };
}

export function parseReferences(
  refs: ReadonlyArray<string | RawReferenceInput>,
): ParsedReference[] {
  return refs.map((item, idx) => {
    const raw: RawReferenceInput = typeof item === 'string' ? { source: item } : item;

    if (!raw.source || raw.source.trim().length === 0) {
      throw new Error(`Reference at index ${idx} must have a non-empty source.`);
    }

    const inferredType = !raw.type;
    const type: ReferenceType = raw.type ?? inferReferenceType(raw.source);

    const hintText = `${raw.source} ${raw.notes ?? ''} ${raw.label ?? ''}`;
    const inferred = inferAspectsFromText(hintText);
    const inferredAspects = !raw.aspects || raw.aspects.length === 0;
    const aspects: ReferenceAspect[] = inferredAspects
      ? inferred.aspects
      : [...new Set(raw.aspects)];
    const excludeAspects: Exclude<ReferenceAspect, 'all'>[] = raw.excludeAspects
      ? [...new Set(raw.excludeAspects)]
      : inferred.excludeAspects;

    return {
      id: `ref-${idx + 1}-${slugify(raw.label ?? type)}`,
      type,
      source: raw.source.trim(),
      label: raw.label?.trim() || `${type}:${raw.source.trim().slice(0, 48)}`,
      aspects,
      excludeAspects,
      notes: raw.notes?.trim(),
      inferredType,
      inferredAspects,
    };
  });
}

interface DomainMarketProfile {
  marketSummary: string;
  targetUserTraits: string[];
  competitors: CompetitorInsight[];
  libraries: RecommendedUiLibrary[];
  differentiators: string[];
}

const LOCAL_MARKET_KNOWLEDGE: Record<string, DomainMarketProfile> = {
  'beauty-commerce:ja-JP': {
    marketSummary:
      'Japanese beauty commerce balances rich editorial product imagery with meticulous shade/ingredient details, transparent tax-included pricing, and mobile-first review credibility.',
    targetUserTraits: [
      'Scans shade swatches and skin-tone reviews before adding to bag',
      'Expects tax-included (税込) pricing, shipping clarity, and polite reassuring microcopy',
      'Values refined editorial presentation without cluttered aggressive popups',
    ],
    competitors: [
      {
        name: '@cosme Shopping',
        market: 'ja-JP',
        designPatterns: [
          'Ranking badges',
          'Detailed review breakdowns by skin type',
          'Ingredient tags',
        ],
        strengths: ['High social proof density', 'Structured shade filtering'],
        differentiationOpportunity:
          'Elevate typography and editorial calm while preserving transparent review utility.',
      },
      {
        name: 'ZOZOCOSME',
        market: 'ja-JP',
        designPatterns: ['Clean monochrome gallery chrome', 'Fast mobile swatch comparison'],
        strengths: ['Image-forward product grids', 'Minimal chrome distraction'],
        differentiationOpportunity:
          'Introduce warmer tactile brand storytelling and signature shade-matching flows.',
      },
    ],
    libraries: [
      {
        name: 'Radix Primitives',
        role: 'Accessible dialogs, popovers, and tabs',
        license: 'MIT',
        reason: 'Strong focus/keyboard management without imposing generic styles.',
      },
      {
        name: 'CSS Custom Properties + Fluid Clamp',
        role: 'Token runtime and typography',
        license: 'Standard',
        reason: 'Zero-runtime overhead with reliable CJK fallback control.',
      },
    ],
    differentiators: [
      'Editorial gallery framing paired with structured shade/skin-type micro-cards',
      'Warm porcelain neutrals instead of default SaaS purple gradients',
      'Refined micro-transitions with strict prefers-reduced-motion compliance',
    ],
  },
  'commerce:en-US': {
    marketSummary:
      'Modern digital commerce balances scannable product merchandising, transparent shipping and return assurances, and low-friction cart and checkout flows.',
    targetUserTraits: [
      'Compares product specs, ratings, and delivery dates across mobile and desktop',
      'Expects clear price hierarchy, variant swatches, and zero hidden checkout fees',
      'Abandons storefronts with sluggish image loading or aggressive overlay popups',
    ],
    competitors: [
      {
        name: 'Shopify Polaris Storefront Patterns',
        market: 'en-US',
        designPatterns: [
          'Sticky purchase drawer',
          'Structured variant picker',
          'Inline trust badges',
        ],
        strengths: ['Fast checkout conversion', 'Predictable cart recovery'],
        differentiationOpportunity:
          'Craft editorial brand character and richer visual storytelling beyond standard templates.',
      },
      {
        name: 'SSENSE / Aesop Editorial Retail',
        market: 'en-US',
        designPatterns: [
          'Generous whitespace',
          'Editorial product plates',
          'Quiet hairline metadata',
        ],
        strengths: ['Memorable luxury identity', 'Focused product framing'],
        differentiationOpportunity:
          'Combine editorial calm with faster faceted filtering and accessible contrast.',
      },
    ],
    libraries: [
      {
        name: 'Radix Primitives',
        role: 'Accessible drawers, dialogs, and variant selectors',
        license: 'MIT',
        reason: 'Unstyled keyboard-accessible merchandising controls.',
      },
      {
        name: 'CSS Custom Properties',
        role: 'Themeable storefront tokens',
        license: 'Standard',
        reason: 'Zero-runtime styling suited to fast LCP storefronts.',
      },
    ],
    differentiators: [
      'Editorial product pacing paired with instant variant and stock clarity',
      'High-contrast tabular pricing and upfront shipping/return summaries',
      'Mobile thumb-zone purchase bar without intrusive interstitial modals',
    ],
  },
  'fintech:ko-KR': {
    marketSummary:
      'Korean mobile fintech prioritizes immediate glanceable balance hierarchy, single-task transfer clarity, tabular numeral precision, and effortless thumb-zone confirmation flows.',
    targetUserTraits: [
      'Performs frequent one-handed mobile checks and quick transfers',
      'High sensitivity to fee transparency, security reassurance, and error recovery',
      'Reads tabular currency amounts rapidly in Korean 원 format',
    ],
    competitors: [
      {
        name: 'Toss',
        market: 'ko-KR',
        designPatterns: [
          'Progressive disclosure per step',
          'Clear bottom CTA',
          'Conversational Korean UX writing',
        ],
        strengths: ['Low cognitive friction', 'High perceived speed'],
        differentiationOpportunity:
          'Differentiate through bespoke typography, calmer chromatic restraint, and clearer multi-account comparison.',
      },
      {
        name: 'KakaoBank',
        market: 'ko-KR',
        designPatterns: ['Card-based account overview', 'High-contrast status badges'],
        strengths: ['Friendly visual warmth', 'Predictable confirmation dialogs'],
        differentiationOpportunity:
          'Reduce repetitive card borders and introduce sharper typographic rhythm.',
      },
    ],
    libraries: [
      {
        name: 'Radix Primitives',
        role: 'Accessible sheets, alerts, and numeric inputs',
        license: 'MIT',
        reason: 'Guaranteed ARIA semantics for critical financial actions.',
      },
      {
        name: 'TanStack Table',
        role: 'Transaction history & portfolio grids',
        license: 'MIT',
        reason: 'Headless high-performance tabular control.',
      },
    ],
    differentiators: [
      'Hairline ledger aesthetic with tabular numeral emphasis instead of heavy card wrappers',
      'Reversible confirmation states and crystal-clear security notices',
      'Calm, authoritative Korean copy without gimmicky exclamation marks',
    ],
  },
  'fintech:en-US': {
    marketSummary:
      'Global and US fintech platforms emphasize audit-grade ledger legibility, tabular numeric alignment, transparent fee breakdowns, and multi-factor confirmation ergonomics.',
    targetUserTraits: [
      'Verifies balances, settlement timelines, and fee schedules before approving transactions',
      'Expects institutional trust cues, clear status semantics, and predictable error recovery',
      'Uses both desktop portfolio views and mobile approval flows',
    ],
    competitors: [
      {
        name: 'Mercury',
        market: 'en-US',
        designPatterns: [
          'Quiet hairline account ledgers',
          'Tabular balance typography',
          'Fast transfer command bar',
        ],
        strengths: ['Institutional calm', 'High scannability'],
        differentiationOpportunity:
          'Deliver richer multi-currency workflow templates and deeper accessibility parity.',
      },
      {
        name: 'Wise',
        market: 'en-US',
        designPatterns: [
          'Real-time fee calculator',
          'Step-by-step transfer tracker',
          'Plain-language transparency',
        ],
        strengths: ['Radical fee clarity', 'Trustworthy localization'],
        differentiationOpportunity:
          'Pair fee transparency with editorial wealth-management polish.',
      },
    ],
    libraries: [
      {
        name: 'React Aria',
        role: 'Accessible number inputs, dialogs, and comboboxes',
        license: 'Apache-2.0',
        reason: 'Locale-aware numeric and currency formatting with strict ARIA.',
      },
      {
        name: 'TanStack Table',
        role: 'Filterable account ledgers and statements',
        license: 'MIT',
        reason: 'Headless tabular architecture for large transaction histories.',
      },
    ],
    differentiators: [
      'Tabular-numeral ledger precision with zero decorative clutter',
      'Explicit confirmation checkpoints and reversible pending states',
      'High-contrast semantic status tokens across light and dark modes',
    ],
  },
  'healthcare:en-US': {
    marketSummary:
      'Healthcare and clinical platforms prioritize anxiety-reducing visual calm, strict WCAG AA/AAA readability, unambiguous clinical statuses, and mistake-proof appointment and medication workflows.',
    targetUserTraits: [
      'Patients and caregivers often access records under stress or with visual/motor impairments',
      'Clinicians scan vitals, allergies, and lab reference ranges rapidly without color-only ambiguity',
      'Requires clear privacy/consent disclosures and plain-language instructions',
    ],
    competitors: [
      {
        name: 'One Medical',
        market: 'en-US',
        designPatterns: [
          'Warm reassuring typography',
          'Guided appointment booking',
          'Clear visit summaries',
        ],
        strengths: ['Approachable patient tone', 'Low cognitive load'],
        differentiationOpportunity:
          'Combine patient warmth with stronger clinician data-density modes and WCAG AAA contrast.',
      },
      {
        name: 'Epic MyChart',
        market: 'en-US',
        designPatterns: [
          'Structured lab range indicators',
          'Medication refill lists',
          'Care-team messaging',
        ],
        strengths: ['Comprehensive clinical coverage', 'Familiar patient records'],
        differentiationOpportunity:
          'Replace dense legacy menus with clear hierarchy, larger touch targets, and plain-language labs.',
      },
    ],
    libraries: [
      {
        name: 'React Aria',
        role: 'WCAG AA/AAA forms, calendars, and alert dialogs',
        license: 'Apache-2.0',
        reason: 'Industry-leading screen reader and keyboard accessibility compliance.',
      },
      {
        name: 'Radix Primitives',
        role: 'Accessible disclosures and patient care modals',
        license: 'MIT',
        reason: 'Reliable focus trapping and Escape handling for clinical alerts.',
      },
    ],
    differentiators: [
      'Color + icon + text triple-encoded clinical status indicators (never color-only)',
      'Generous typography scale, 44px+ hit targets, and calm non-alarmist neutrals',
      'Plain-language medical microcopy paired with structured reference ranges',
    ],
  },
  'game:en-US': {
    marketSummary:
      'Gaming and interactive entertainment UI systems emphasize immediate diegetic visual feedback, controller and keyboard focus rings, crisp HUD hierarchy, and 60fps compositor-safe motion.',
    targetUserTraits: [
      'Navigates inventories, loadouts, and quests rapidly via mouse, keyboard, or gamepad',
      'Expects unmistakable rarity/state visual coding and tactile audiovisual response',
      'Needs reduced-motion and high-contrast HUD options for long play sessions',
    ],
    competitors: [
      {
        name: 'Destiny 2 Director UI',
        market: 'en-US',
        designPatterns: [
          'Spatial loadout grids',
          'Clear power-level typography',
          'Distinct rarity framing',
        ],
        strengths: ['Fast gear comparison', 'Strong atmospheric cohesion'],
        differentiationOpportunity:
          'Deliver faster keyboard/gamepad navigation and cleaner WCAG contrast on dark HUDs.',
      },
      {
        name: 'Hades / Supergiant HUD',
        market: 'en-US',
        designPatterns: [
          'Expressive ornate framing',
          'Instant boon comparison cards',
          'Snappy transitions',
        ],
        strengths: ['Unmistakable art direction', 'Immediate combat readability'],
        differentiationOpportunity:
          'Systematize expressive framing into token-driven accessible components.',
      },
    ],
    libraries: [
      {
        name: 'CSS GPU Transform Tokens',
        role: '60fps compositor-only HUD motion',
        license: 'Standard',
        reason: 'Avoids layout thrash during real-time overlays.',
      },
      {
        name: 'Radix Primitives',
        role: 'Accessible modal overlays and roving focus groups',
        license: 'MIT',
        reason: 'Solid focus management adaptable to gamepad/keyboard shortcuts.',
      },
    ],
    differentiators: [
      'Tactile framed silhouettes with deliberate kinetic spring curves and reduced-motion fallbacks',
      'High-legibility dark HUD surfaces with triple-coded rarity/status indicators',
      'Roving focus navigation engineered for rapid keyboard and controller traversal',
    ],
  },
  'education:en-US': {
    marketSummary:
      'Education and learning platforms balance distraction-free reading and focus modes with motivating mastery progression, clear curriculum structure, and inclusive accessibility for diverse learners.',
    targetUserTraits: [
      'Learners switch between long-form lessons, interactive quizzes, and progress reviews',
      'Educators manage cohorts, rubrics, and feedback queues across varied devices',
      'Benefits from calm reading typography, clear feedback loops, and keyboard/screen-reader support',
    ],
    competitors: [
      {
        name: 'Khan Academy',
        market: 'en-US',
        designPatterns: [
          'Mastery progress bars',
          'Step-by-step practice hints',
          'Clean distraction-free canvas',
        ],
        strengths: ['High reading clarity', 'Supportive error feedback'],
        differentiationOpportunity:
          'Elevate visual warmth and modular interactive exercise components.',
      },
      {
        name: 'Duolingo',
        market: 'en-US',
        designPatterns: [
          'Tactile lesson checkpoints',
          'Clear positive reinforcement',
          'Focused single-prompt cards',
        ],
        strengths: ['Strong habit formation', 'Immediate feedback clarity'],
        differentiationOpportunity:
          'Retain encouraging tactile clarity with mature typography suited to deeper study.',
      },
    ],
    libraries: [
      {
        name: 'React Aria',
        role: 'Accessible quiz controls, progress bars, and keyboard menus',
        license: 'Apache-2.0',
        reason: 'Strong accessibility compliance for institutional education.',
      },
      {
        name: 'Radix Primitives',
        role: 'Lesson dialogs, tooltips, and accordions',
        license: 'MIT',
        reason: 'Clean progressive disclosure for hints and syllabus sections.',
      },
    ],
    differentiators: [
      'Long-form reading ergonomics (60-72ch measure, generous line-height) paired with crisp quiz states',
      'Encouraging, non-punitive feedback patterns for incorrect answers',
      'Clear mastery progress indicators accessible without relying on color alone',
    ],
  },
  'travel:en-US': {
    marketSummary:
      'Travel and hospitality platforms combine evocative destination photography with effortless date-range and guest selection, transparent total-price breakdowns, and mobile itinerary reliability.',
    targetUserTraits: [
      'Compares stays, locations, cancellation rules, and total nightly costs side-by-side',
      'Relies on mobile confirmations and itineraries while offline or in transit',
      'Expects authentic photography and honest review summaries without dark-pattern urgency',
    ],
    competitors: [
      {
        name: 'Airbnb',
        market: 'en-US',
        designPatterns: ['Category icon rail', 'Photo-first listing cards', 'Total-price toggle'],
        strengths: ['Intuitive visual discovery', 'Clean mobile date picker'],
        differentiationOpportunity:
          'Introduce calmer editorial curation and clearer multi-stop itinerary timelines.',
      },
      {
        name: 'Booking.com / Rakuten Travel',
        market: 'en-US',
        designPatterns: [
          'Dense filter sidebars',
          'Cancellation policy badges',
          'Verified guest ratings',
        ],
        strengths: ['Comprehensive filtering', 'High booking confidence'],
        differentiationOpportunity:
          'Strip away urgency banner clutter in favor of transparent, calm pricing clarity.',
      },
    ],
    libraries: [
      {
        name: 'React Aria DatePicker',
        role: 'Accessible localized date-range calendars',
        license: 'Apache-2.0',
        reason: 'Handles international calendars, keyboard grids, and screen readers cleanly.',
      },
      {
        name: 'Radix Primitives',
        role: 'Filter sheets, photo lightboxes, and popovers',
        license: 'MIT',
        reason: 'Smooth mobile/desktop overlay ergonomics.',
      },
    ],
    differentiators: [
      'Editorial destination framing paired with upfront taxes/fees and cancellation clarity',
      'Zero fake-scarcity dark patterns; grounded trust badges and map/list parity',
      'Offline-resilient mobile itinerary cards with high outdoor sunlight contrast',
    ],
  },
  'developer-tools:en-US': {
    marketSummary:
      'Developer tools prioritize keyboard-first navigation, crisp monospace/code legibility, dark-mode-native contrast calibration, and high-signal technical documentation and diagnostics.',
    targetUserTraits: [
      'Operates via command palettes, keyboard shortcuts, and split code/log panes',
      'Scans stack traces, API schemas, and latency metrics where alignment and contrast matter',
      'Distrusts marketing fluff and expects copyable code snippets and instant feedback',
    ],
    competitors: [
      {
        name: 'Vercel Dashboard & Geist',
        market: 'en-US',
        designPatterns: [
          'Monochrome hairline surfaces',
          'Deployment log streams',
          'Copyable CLI snippets',
        ],
        strengths: ['Crisp technical restraint', 'Fast visual scanning'],
        differentiationOpportunity:
          'Improve semantic color distinction for complex multi-service diagnostics.',
      },
      {
        name: 'GitHub Primer',
        market: 'en-US',
        designPatterns: [
          'Accessible diff views',
          'Keyboard shortcut overlays',
          'Dense metadata tables',
        ],
        strengths: ['Battle-tested accessibility', 'High information density'],
        differentiationOpportunity:
          'Deliver faster visual hierarchy and cohesive modern token primitives.',
      },
    ],
    libraries: [
      {
        name: 'Radix Primitives',
        role: 'Command dialogs, dropdown menus, and tabs',
        license: 'MIT',
        reason: 'Predictable keyboard navigation for developer workflows.',
      },
      {
        name: 'TanStack Table',
        role: 'Log streams, metrics, and API key tables',
        license: 'MIT',
        reason: 'High-throughput virtualizable tabular UI.',
      },
    ],
    differentiators: [
      'Monospace tabular precision paired with calibrated dark/light syntax-safe surfaces',
      'Keyboard-first command palette and focus-visible states everywhere',
      'Zero decorative bloat; every visual token maps directly to system state',
    ],
  },
  'b2b-saas:en-US': {
    marketSummary:
      'Modern B2B SaaS prioritizes keyboard-first efficiency, dense scannable tables, crisp semantic status systems, and low-glare surfaces suitable for extended daily sessions.',
    targetUserTraits: [
      'Power users navigating with keyboard shortcuts and command palettes',
      'Compares dense metrics, filter criteria, and audit histories simultaneously',
      'Requires strict WCAG AA contrast across light and dark themes',
    ],
    competitors: [
      {
        name: 'Linear',
        market: 'en-US',
        designPatterns: ['Command palette', 'Subtle hairline dividers', 'Fast optimistic updates'],
        strengths: ['Precision spacing', 'Low visual noise'],
        differentiationOpportunity:
          'Provide richer domain workflow templates and clearer onboarding guidance for non-technical operators.',
      },
      {
        name: 'Stripe Dashboard',
        market: 'en-US',
        designPatterns: [
          'Structured metric cards',
          'Tabular numeric alignment',
          'Clear empty & error states',
        ],
        strengths: ['Information clarity', 'Trustworthy semantic color system'],
        differentiationOpportunity: 'Create a distinct brand voice and modular density controls.',
      },
    ],
    libraries: [
      {
        name: 'Radix Primitives',
        role: 'Menus, dialogs, tooltips, comboboxes',
        license: 'MIT',
        reason: 'Battle-tested WAI-ARIA keyboard handling.',
      },
      {
        name: 'React Aria',
        role: 'Complex data grid & date range interactions',
        license: 'Apache-2.0',
        reason: 'Enterprise internationalization and accessibility rigor.',
      },
    ],
    differentiators: [
      'Configurable comfortable/compact density tokens without breaking grid rhythm',
      'Signature ink/neutral palette avoiding default blue-violet SaaS clichés',
      'First-class auditability and keyboard affordances',
    ],
  },
  'general:en-US': {
    marketSummary:
      'General-purpose digital products succeed through clear typographic hierarchy, adaptable layout rhythm, accessible interactive primitives, and cohesive brand identity across desktop and mobile.',
    targetUserTraits: [
      'Expects intuitive navigation, readable typography, and responsive mobile/desktop parity',
      'Values clear primary actions, predictable feedback, and fast task completion',
      'Requires WCAG AA contrast and full keyboard navigation across core flows',
    ],
    competitors: [
      {
        name: 'Apple HIG Reference Patterns',
        market: 'en-US',
        designPatterns: [
          'Clear spatial hierarchy',
          'Restrained semantic color',
          'Consistent tactile feedback',
        ],
        strengths: ['High legibility', 'Effortless predictability'],
        differentiationOpportunity:
          'Establish bespoke web typography and distinctive brand silhouette.',
      },
      {
        name: 'Radix + Tailwind Modern Web Systems',
        market: 'en-US',
        designPatterns: [
          'Accessible headless primitives',
          'Tokenized spacing/radius scales',
          'Light/dark parity',
        ],
        strengths: ['Composable ownership', 'Strong accessibility baseline'],
        differentiationOpportunity:
          'Replace generic boilerplate visuals with domain-grounded art direction.',
      },
    ],
    libraries: [
      {
        name: 'Radix Primitives',
        role: 'Accessible interactive overlays, tabs, and selects',
        license: 'MIT',
        reason: 'Clean WAI-ARIA primitives without visual lock-in.',
      },
      {
        name: 'CSS Custom Properties',
        role: 'Portable light/dark design tokens',
        license: 'Standard',
        reason: 'Framework-agnostic token distribution.',
      },
    ],
    differentiators: [
      'Purpose-built visual grammar derived from the product brief rather than generic templates',
      'Strict WCAG AA contrast and reduced-motion safeguards built into foundation tokens',
      'Consistent cross-viewport layout and writing voice tailored to the target locale',
    ],
  },
};

function resolveLocalMarketProfile(domain: DomainKind, locale: LocaleCode): DomainMarketProfile {
  const normalizedDomain = domain.trim().toLowerCase();
  const aliasMap: Record<string, string> = {
    gaming: 'game',
    saas: 'b2b-saas',
    beauty: 'beauty-commerce',
    hospitality: 'travel',
    universal: 'general',
  };
  const canonicalDomain = aliasMap[normalizedDomain] ?? normalizedDomain;
  const exactKey = `${canonicalDomain}:${locale}`;
  if (LOCAL_MARKET_KNOWLEDGE[exactKey]) {
    return LOCAL_MARKET_KNOWLEDGE[exactKey]!;
  }
  const domainPrefixKey = Object.keys(LOCAL_MARKET_KNOWLEDGE).find((k) =>
    k.startsWith(`${canonicalDomain}:`),
  );
  if (domainPrefixKey && LOCAL_MARKET_KNOWLEDGE[domainPrefixKey]) {
    return LOCAL_MARKET_KNOWLEDGE[domainPrefixKey]!;
  }
  return LOCAL_MARKET_KNOWLEDGE['general:en-US']!;
}

function buildBaseResearchReport(
  brief: ProjectBrief,
  catalog: KnowledgeCatalog,
  options: ResearchDomainOptions,
): DomainResearchReport {
  const offline = options.offline ?? false;
  const allowedVisibilities = new Set<KnowledgeVisibility>(
    options.allowedVisibilities ?? ['public', 'personal'],
  );
  const maxPatterns = options.maxPatterns ?? 10;
  const localKnowledge = resolveLocalMarketProfile(brief.domain, brief.locale);

  const domainTokens = new Set(
    `${brief.domain} ${brief.locale} ${brief.prompt} ${(brief.styleIds ?? []).join(' ')}`
      .toLowerCase()
      .split(/[^a-z0-9가-힣ぁ-んァ-ン一-龯-]+/)
      .filter((t) => t.length >= 2),
  );

  const scorePattern = (entry: KnowledgePatternEntry): number => {
    const haystack =
      `${entry.title} ${entry.summary} ${entry.guidance} ${entry.tags.join(' ')}`.toLowerCase();
    let hits = 0;
    for (const token of domainTokens) {
      if (haystack.includes(token)) hits += 1;
    }
    return hits + (entry.verified ? 0.5 : 0);
  };

  const sources = catalog.sources.filter((s) => allowedVisibilities.has(s.visibility));
  const patterns = catalog.patterns
    .filter((p) => allowedVisibilities.has(p.visibility))
    .map((p) => ({ entry: p, score: scorePattern(p) }))
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
    .slice(0, maxPatterns)
    .map((item) => item.entry);

  const antiPatterns = catalog.antiPatterns
    .filter((p) => allowedVisibilities.has(p.visibility))
    .map((p) => ({ entry: p, score: scorePattern(p) }))
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
    .slice(0, maxPatterns)
    .map((item) => item.entry);

  return {
    domain: brief.domain,
    locale: brief.locale,
    mode: offline ? 'offline-local-only' : 'hybrid-with-catalog',
    externalNetworkUsed: false,
    externalResearchNote: offline
      ? 'Offline mode active: restricted strictly to local domain profiles and provided KnowledgeCatalog.'
      : 'Synthesized from local domain intelligence and provided KnowledgeCatalog (no external webFetcher invoked).',
    marketSummary: localKnowledge.marketSummary,
    targetUserTraits: [...localKnowledge.targetUserTraits],
    competitors: localKnowledge.competitors.map((c) => ({
      ...c,
      designPatterns: [...c.designPatterns],
      strengths: [...c.strengths],
    })),
    recommendedLibraries: localKnowledge.libraries.map((lib) => ({ ...lib })),
    catalogMatches: {
      sources,
      patterns,
      antiPatterns,
    },
    differentiationDirections: [...localKnowledge.differentiators],
  };
}

function mergeExternalResearch(
  base: DomainResearchReport,
  query: string,
  fetched: DomainWebFetcherResult,
): DomainResearchReport {
  const externalFindings: ExternalResearchFinding[] = [];
  const extraCompetitors: CompetitorInsight[] = [];
  const extraDifferentiators: string[] = [];
  let summarySuffix = '';

  if (typeof fetched === 'string') {
    const trimmed = fetched.trim();
    if (trimmed.length > 0) {
      externalFindings.push({ title: query, summary: trimmed });
      summarySuffix = ` External lookup: ${trimmed}`;
    }
  } else if (Array.isArray(fetched)) {
    for (const item of fetched) {
      externalFindings.push(item);
      if (item.competitorName) {
        extraCompetitors.push({
          name: item.competitorName,
          market: base.locale,
          designPatterns: item.patterns ?? [],
          strengths: [item.summary],
          differentiationOpportunity: `Differentiate from ${item.competitorName} with bespoke domain architecture.`,
        });
      }
    }
  } else if (fetched && typeof fetched === 'object') {
    if (fetched.summary) summarySuffix = ` External lookup: ${fetched.summary}`;
    if (Array.isArray(fetched.findings)) externalFindings.push(...fetched.findings);
    if (Array.isArray(fetched.competitors)) extraCompetitors.push(...fetched.competitors);
    if (Array.isArray(fetched.differentiators))
      extraDifferentiators.push(...fetched.differentiators);
  }

  return {
    ...base,
    externalNetworkUsed: true,
    externalResearchNote: `Executed external webFetcher lookup for "${query}" and merged ${externalFindings.length} finding(s) with local domain intelligence.`,
    externalFindings,
    marketSummary: `${base.marketSummary}${summarySuffix}`.trim(),
    competitors: [...base.competitors, ...extraCompetitors],
    differentiationDirections: [...base.differentiationDirections, ...extraDifferentiators],
  };
}

export function researchDomain(
  brief: ProjectBrief,
  catalog: KnowledgeCatalog,
  options: Omit<ResearchDomainOptions, 'webFetcher'> & { webFetcher: DomainWebFetcher },
): Promise<DomainResearchReport>;
export function researchDomain(
  brief: ProjectBrief,
  catalog: KnowledgeCatalog,
  options?: Omit<ResearchDomainOptions, 'webFetcher'> & { webFetcher?: undefined },
): DomainResearchReport;
export function researchDomain(
  brief: ProjectBrief,
  catalog: KnowledgeCatalog,
  options?: ResearchDomainOptions,
): DomainResearchReport | Promise<DomainResearchReport>;
export function researchDomain(
  brief: ProjectBrief,
  catalog: KnowledgeCatalog,
  options: ResearchDomainOptions = {},
): DomainResearchReport | Promise<DomainResearchReport> {
  const baseReport = buildBaseResearchReport(brief, catalog, options);

  if (options.webFetcher) {
    if (options.offline) {
      return Promise.resolve(baseReport);
    }
    const query =
      `${brief.domain} ${brief.locale} design system UX patterns ${brief.prompt.slice(0, 80)}`.trim();
    return options
      .webFetcher(query)
      .then((fetched) => mergeExternalResearch(baseReport, query, fetched));
  }

  return baseReport;
}

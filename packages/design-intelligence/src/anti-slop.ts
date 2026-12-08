import type { DesignSystemSpec } from '@dss/core-graph';
import type { BrandIdentity } from './architecture-and-brand.js';
import type { DirectionCandidate } from './directions.js';
import type { ContrastCheckResult, ProjectBrief } from './types.js';
import {
  calculateContrastRatio,
  calculateRawContrastRatio,
  parseHexColor,
  slugify,
} from './types.js';

/** Counts badges, allowing one status badge per table body row. */
export function countBadgesBeyondRowStatus(html: string, badge: RegExp): number {
  const rest = html.replace(/<tbody\b[^>]*>[\s\S]*?<\/tbody>/gi, (tbody) =>
    tbody.replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi, (row) => row.replace(badge, '')),
  );
  return (rest.match(new RegExp(badge.source, 'gi')) ?? []).length;
}

export type DesignArchetypeId =
  | 'atelier'
  | 'ledger'
  | 'press'
  | 'instrument'
  | 'nordic'
  | 'brutalist'
  | 'glass';

export interface GlassBudgetPolicy {
  maxBlurPx: number;
  maxGlassLayers: number;
  solidFallbackRequired: boolean;
}

export interface ArchetypeProfile {
  id: DesignArchetypeId;
  label: string;
  namedVisualSchool: string;
  designThesis: string;
  bestForDomains: string[];
  palette: {
    background: string;
    surface: string;
    surfaceSubtle: string;
    foreground: string;
    mutedForeground: string;
    primary: string;
    primaryForeground: string;
    accent: string;
    border: string;
    darkBackground: string;
    darkSurface: string;
    darkForeground: string;
    darkMutedForeground: string;
    darkBorder: string;
  };
  typography: {
    displayFont: string;
    sansFont: string;
    monoFont: string;
    measureCh: number;
    tabularNumsRequired: boolean;
  };
  geometry: {
    radiusSmPx: number;
    radiusMdPx: number;
    radiusLgPx: number;
    borderWidthPx: number;
    elevationRule: string;
  };
  layoutGrammar: string;
  motionBudget: {
    maxDurationMs: number;
    compositorOnly: true;
    reducedMotionRequired: true;
  };
  glassBudget: GlassBudgetPolicy;
  forbiddenCliches: string[];
}

export const ARCHETYPE_PROFILES: Record<DesignArchetypeId, ArchetypeProfile> = {
  atelier: {
    id: 'atelier',
    label: 'Atelier',
    namedVisualSchool: 'Swiss-Japanese Editorial Lookbook',
    designThesis:
      'Let photography, pigment swatches, and calm serif cadence lead on warm porcelain paper separated by quiet 1px hairlines rather than generic rounded cards.',
    bestForDomains: ['beauty-commerce', 'commerce', 'hospitality', 'fashion', 'luxury'],
    palette: {
      background: '#FBF9F5',
      surface: '#FFFFFF',
      surfaceSubtle: '#F3EFE6',
      foreground: '#1E1917',
      mutedForeground: '#5C504A',
      primary: '#8A3E30',
      primaryForeground: '#FFFFFF',
      accent: '#9A5A44',
      border: '#DFD5C9',
      darkBackground: '#171412',
      darkSurface: '#211C19',
      darkForeground: '#F6F1EA',
      darkMutedForeground: '#B9ABA0',
      darkBorder: '#3A312B',
    },
    typography: {
      displayFont: '"Cormorant Garamond", "Shippori Mincho", "Noto Serif KR", Georgia, serif',
      sansFont: '"Plus Jakarta Sans", "Pretendard Variable", "Noto Sans JP", system-ui, sans-serif',
      monoFont: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
      measureCh: 62,
      tabularNumsRequired: true,
    },
    geometry: {
      radiusSmPx: 0,
      radiusMdPx: 2,
      radiusLgPx: 4,
      borderWidthPx: 1,
      elevationRule: 'flat hairline separation with zero blurred card shadows',
    },
    layoutGrammar: 'Asymmetric editorial plates with thin bottom dividers and margin annotations',
    motionBudget: {
      maxDurationMs: 360,
      compositorOnly: true,
      reducedMotionRequired: true,
    },
    glassBudget: {
      maxBlurPx: 0,
      maxGlassLayers: 0,
      solidFallbackRequired: true,
    },
    forbiddenCliches: [
      'indigo-violet-pink SaaS gradients',
      'floating blur orbs behind hero copy',
      'identical 3-column rounded gray feature cards',
      'pill badge spam above every heading',
    ],
  },
  ledger: {
    id: 'ledger',
    label: 'Ledger',
    namedVisualSchool: 'Swiss Tabular Financial Ledger',
    designThesis:
      'Prioritize scannable financial accountability using crisp bone surfaces, strict tabular numerals, and 1px hairline ledger rows instead of boxed metric cards.',
    bestForDomains: ['fintech', 'b2b-saas', 'accounting', 'enterprise', 'ops'],
    palette: {
      background: '#F8F9FA',
      surface: '#FFFFFF',
      surfaceSubtle: '#EFF2F5',
      foreground: '#0F172A',
      mutedForeground: '#475569',
      primary: '#0B5D4E',
      primaryForeground: '#FFFFFF',
      accent: '#15467A',
      border: '#D6DDE6',
      darkBackground: '#0D1318',
      darkSurface: '#141D24',
      darkForeground: '#EEF3F7',
      darkMutedForeground: '#9AAAB8',
      darkBorder: '#263440',
    },
    typography: {
      displayFont: '"IBM Plex Sans", "Pretendard Variable", system-ui, sans-serif',
      sansFont: '"IBM Plex Sans", "Pretendard Variable", "Noto Sans JP", system-ui, sans-serif',
      monoFont: '"IBM Plex Mono", "JetBrains Mono", ui-monospace, monospace',
      measureCh: 68,
      tabularNumsRequired: true,
    },
    geometry: {
      radiusSmPx: 2,
      radiusMdPx: 4,
      radiusLgPx: 6,
      borderWidthPx: 1,
      elevationRule: '1px structural borders with clean tabular row dividers',
    },
    layoutGrammar:
      'Hairline KPI strip paired with structured tabular ledger rows and decisive primary CTA',
    motionBudget: {
      maxDurationMs: 220,
      compositorOnly: true,
      reducedMotionRequired: true,
    },
    glassBudget: {
      maxBlurPx: 0,
      maxGlassLayers: 0,
      solidFallbackRequired: true,
    },
    forbiddenCliches: [
      'neon crypto gradients',
      '3 identical boxed stat cards with emoji icons',
      'ambiguous non-tabular currency alignment',
      'floating decorative blur blobs',
    ],
  },
  press: {
    id: 'press',
    label: 'Press',
    namedVisualSchool: 'Classical Typography Broadsheet',
    designThesis:
      'Deliver unhurried reading ergonomics with a 65ch measure, disciplined rule hierarchy, and monospace technical specimens built for documentation and editorial knowledge.',
    bestForDomains: ['content-media', 'docs', 'knowledge', 'publishing', 'universal'],
    palette: {
      background: '#FAF9F6',
      surface: '#FFFFFF',
      surfaceSubtle: '#F1EFE9',
      foreground: '#171717',
      mutedForeground: '#525252',
      primary: '#1E3A5F',
      primaryForeground: '#FFFFFF',
      accent: '#7C2D12',
      border: '#DDD9D0',
      darkBackground: '#121211',
      darkSurface: '#1B1B19',
      darkForeground: '#F4F3EE',
      darkMutedForeground: '#A8A59C',
      darkBorder: '#2E2D29',
    },
    typography: {
      displayFont: '"Newsreader", "Source Serif 4", "Noto Serif KR", Georgia, serif',
      sansFont: '"Inter", "Pretendard Variable", "Noto Sans JP", system-ui, sans-serif',
      monoFont: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
      measureCh: 65,
      tabularNumsRequired: true,
    },
    geometry: {
      radiusSmPx: 2,
      radiusMdPx: 3,
      radiusLgPx: 4,
      borderWidthPx: 1,
      elevationRule: 'editorial horizontal rules and recessed code/specimen wells',
    },
    layoutGrammar: 'Sticky hairline index sidebar + 65ch prose column + structured specimen tables',
    motionBudget: {
      maxDurationMs: 200,
      compositorOnly: true,
      reducedMotionRequired: true,
    },
    glassBudget: {
      maxBlurPx: 0,
      maxGlassLayers: 0,
      solidFallbackRequired: true,
    },
    forbiddenCliches: [
      'gradient hero banners on documentation pages',
      'uniform card grid dumping raw token strings',
      'bubbly 999px pill tags for metadata',
      'wide 120ch unreadable prose lines',
    ],
  },
  instrument: {
    id: 'instrument',
    label: 'Instrument',
    namedVisualSchool: 'Precision Telemetry Instrument',
    designThesis:
      'Engineer dense developer and authoring workbenches on matte obsidian graphite with 1px hairline divisions, crisp 3-4px geometry, and AA-verified engineering accents.',
    bestForDomains: ['developer-tools', 'b2b-saas', 'observability', 'game', 'studio'],
    palette: {
      background: '#0B0C0E',
      surface: '#13161C',
      surfaceSubtle: '#191D26',
      foreground: '#EAECEF',
      mutedForeground: '#98A2B3',
      primary: '#2563EB',
      primaryForeground: '#FFFFFF',
      accent: '#E2A83B',
      border: '#232834',
      darkBackground: '#0B0C0E',
      darkSurface: '#13161C',
      darkForeground: '#EAECEF',
      darkMutedForeground: '#98A2B3',
      darkBorder: '#232834',
    },
    typography: {
      displayFont: '"Space Grotesk", "IBM Plex Sans", "Pretendard Variable", system-ui, sans-serif',
      sansFont: '"Inter", "Pretendard Variable", "Noto Sans JP", system-ui, sans-serif',
      monoFont: '"JetBrains Mono", "IBM Plex Mono", ui-monospace, monospace',
      measureCh: 70,
      tabularNumsRequired: true,
    },
    geometry: {
      radiusSmPx: 2,
      radiusMdPx: 4,
      radiusLgPx: 4,
      borderWidthPx: 1,
      elevationRule: '1px crisp graphite hairlines with subtle surface luminance steps',
    },
    layoutGrammar: 'Split rail instrument console with hairline telemetry bars and timeline rows',
    motionBudget: {
      maxDurationMs: 180,
      compositorOnly: true,
      reducedMotionRequired: true,
    },
    glassBudget: {
      maxBlurPx: 0,
      maxGlassLayers: 0,
      solidFallbackRequired: true,
    },
    forbiddenCliches: [
      'rainbow or cyan-to-blue gradient brand badges',
      'glowing neon drop shadows around cards',
      'bubbly 16px rounded SaaS dashboard boxes',
      'leaked raw schema strings in visible buttons',
    ],
  },
  nordic: {
    id: 'nordic',
    label: 'Nordic',
    namedVisualSchool: 'Scandinavian Daylight Utility',
    designThesis:
      'Cultivate calm everyday clarity using soft daylight surfaces, deep pine-slate ink, generous breathing room, and understated elevation.',
    bestForDomains: ['healthcare', 'hospitality', 'productivity', 'beauty-commerce', 'wellness'],
    palette: {
      background: '#F6F7F4',
      surface: '#FFFFFF',
      surfaceSubtle: '#EBF0EA',
      foreground: '#17211E',
      mutedForeground: '#4E5D57',
      primary: '#1E5647',
      primaryForeground: '#FFFFFF',
      accent: '#3E6B5C',
      border: '#D5DDD7',
      darkBackground: '#101614',
      darkSurface: '#17201D',
      darkForeground: '#EFF4F1',
      darkMutedForeground: '#A2B3AC',
      darkBorder: '#2A3732',
    },
    typography: {
      displayFont:
        '"Plus Jakarta Sans", "Pretendard Variable", "Noto Sans JP", system-ui, sans-serif',
      sansFont: '"Inter", "Pretendard Variable", "Noto Sans JP", system-ui, sans-serif',
      monoFont: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
      measureCh: 64,
      tabularNumsRequired: true,
    },
    geometry: {
      radiusSmPx: 4,
      radiusMdPx: 8,
      radiusLgPx: 10,
      borderWidthPx: 1,
      elevationRule: 'quiet tonal surface stepping with minimal hairline boundaries',
    },
    layoutGrammar: 'Calm modular daylight rows with generous margins and clear reassurance blocks',
    motionBudget: {
      maxDurationMs: 240,
      compositorOnly: true,
      reducedMotionRequired: true,
    },
    glassBudget: {
      maxBlurPx: 0,
      maxGlassLayers: 0,
      solidFallbackRequired: true,
    },
    forbiddenCliches: [
      'harsh saturated purple startup gradients',
      'overcrowded badge strips and decorative icons',
      'low-contrast pastel text on pale backgrounds',
      'bouncy distracting spring loops',
    ],
  },
  brutalist: {
    id: 'brutalist',
    label: 'Brutalist',
    namedVisualSchool: 'Neo-Brutalist Structural Grid',
    designThesis:
      'Expose honest architectural structure through raw bone surfaces, pure ink 1-2px gridlines, 0-2px crisp geometry, grotesque headlines, and monospace specification metadata.',
    bestForDomains: ['developer-tools', 'design-engineering', 'commerce', 'game', 'launch'],
    palette: {
      background: '#F3F1EC',
      surface: '#FFFDF9',
      surfaceSubtle: '#E6E2D8',
      foreground: '#111111',
      mutedForeground: '#4A463F',
      primary: '#111111',
      primaryForeground: '#FFFDF9',
      accent: '#B93815',
      border: '#111111',
      darkBackground: '#111111',
      darkSurface: '#1B1A18',
      darkForeground: '#F5F3EE',
      darkMutedForeground: '#B6B1A6',
      darkBorder: '#EAE6DC',
    },
    typography: {
      displayFont: '"Space Grotesk", "Pretendard Variable", system-ui, sans-serif',
      sansFont: '"IBM Plex Sans", "Pretendard Variable", "Noto Sans JP", system-ui, sans-serif',
      monoFont: '"JetBrains Mono", "IBM Plex Mono", ui-monospace, monospace',
      measureCh: 66,
      tabularNumsRequired: true,
    },
    geometry: {
      radiusSmPx: 0,
      radiusMdPx: 2,
      radiusLgPx: 2,
      borderWidthPx: 2,
      elevationRule: 'explicit 1-2px ink gridlines and crisp solid offset framing',
    },
    layoutGrammar: 'Exposed grid rails with high-contrast action sheets and monospace index rows',
    motionBudget: {
      maxDurationMs: 165,
      compositorOnly: true,
      reducedMotionRequired: true,
    },
    glassBudget: {
      maxBlurPx: 0,
      maxGlassLayers: 0,
      solidFallbackRequired: true,
    },
    forbiddenCliches: [
      'blurred translucent glassmorphism blobs',
      'soft pastel gradient cards',
      'excessive 20px border radii',
      'generic corporate stock illustrations',
    ],
  },
  glass: {
    id: 'glass',
    label: 'Glass',
    namedVisualSchool: 'Calibrated Translucent Layer System',
    designThesis:
      'Use disciplined translucency only for spatial overlays under a strict blur and layer budget with solid fallback surfaces and guaranteed WCAG AA text backing.',
    bestForDomains: ['spatial', 'ai-overlay', 'media', 'game'],
    palette: {
      background: '#0E121A',
      surface: '#171E2B',
      surfaceSubtle: '#1F2838',
      foreground: '#F1F5F9',
      mutedForeground: '#A6B3C6',
      primary: '#2563EB',
      primaryForeground: '#FFFFFF',
      accent: '#0EA5E9',
      border: '#334155',
      darkBackground: '#0E121A',
      darkSurface: '#171E2B',
      darkForeground: '#F1F5F9',
      darkMutedForeground: '#A6B3C6',
      darkBorder: '#334155',
    },
    typography: {
      displayFont: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
      sansFont: '"Inter", "Pretendard Variable", "Noto Sans JP", system-ui, sans-serif',
      monoFont: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
      measureCh: 64,
      tabularNumsRequired: true,
    },
    geometry: {
      radiusSmPx: 4,
      radiusMdPx: 8,
      radiusLgPx: 12,
      borderWidthPx: 1,
      elevationRule:
        'capped translucent overlay (<=12px blur, <=2 layers) with solid contrast fallback',
    },
    layoutGrammar:
      'Grounded opaque workspace canvas with at most 2 calibrated translucent overlay surfaces',
    motionBudget: {
      maxDurationMs: 220,
      compositorOnly: true,
      reducedMotionRequired: true,
    },
    glassBudget: {
      maxBlurPx: 12,
      maxGlassLayers: 2,
      solidFallbackRequired: true,
    },
    forbiddenCliches: [
      'unbounded backdrop-filter blur (>12px) on every card',
      'stacked 4+ translucent layers destroying legibility',
      'decorative rainbow blur orbs behind text',
      'missing solid fallback for reduced-transparency environments',
    ],
  },
};

export function selectArchetypesForDomain(
  domain: string,
): [DesignArchetypeId, DesignArchetypeId, DesignArchetypeId] {
  const normalized = domain.trim().toLowerCase();
  if (normalized === 'beauty-commerce' || normalized === 'beauty' || normalized === 'commerce') {
    return ['atelier', 'nordic', 'brutalist'];
  }
  if (normalized === 'fintech' || normalized === 'finance' || normalized === 'banking') {
    return ['ledger', 'instrument', 'press'];
  }
  if (normalized === 'b2b-saas' || normalized === 'developer-tools' || normalized === 'devtools') {
    return ['instrument', 'ledger', 'brutalist'];
  }
  if (normalized === 'content-media' || normalized === 'docs' || normalized === 'publishing') {
    return ['press', 'atelier', 'nordic'];
  }
  if (normalized === 'healthcare' || normalized === 'hospitality' || normalized === 'travel') {
    return ['nordic', 'atelier', 'press'];
  }
  if (normalized === 'game' || normalized === 'gaming') {
    return ['instrument', 'brutalist', 'glass'];
  }
  if (
    normalized.includes('spatial') ||
    normalized.includes('overlay') ||
    normalized.includes('xr')
  ) {
    return ['glass', 'instrument', 'nordic'];
  }
  return ['press', 'ledger', 'instrument'];
}

// --- WCAG 2.2 Accessible Color Solver ---

interface HslColor {
  h: number;
  s: number;
  l: number;
}

function rgbToHsl(r: number, g: number, b: number): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) {
    return { h: 0, s: 0, l };
  }

  const s = delta / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / delta) % 6;
  } else if (max === gn) {
    h = (bn - rn) / delta + 2;
  } else {
    h = (rn - gn) / delta + 4;
  }
  h = (h * 60 + 360) % 360;
  return { h, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const clampedL = Math.max(0, Math.min(1, l));
  const clampedS = Math.max(0, Math.min(1, s));
  const c = (1 - Math.abs(2 * clampedL - 1)) * clampedS;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = clampedL - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) {
    r1 = c;
    g1 = x;
  } else if (h < 120) {
    r1 = x;
    g1 = c;
  } else if (h < 180) {
    g1 = c;
    b1 = x;
  } else if (h < 240) {
    g1 = x;
    b1 = c;
  } else if (h < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }
  const toByte = (v: number): string =>
    Math.max(0, Math.min(255, Math.round((v + m) * 255)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toByte(r1)}${toByte(g1)}${toByte(b1)}`;
}

const STANDARD_CSS_NAMED_COLORS: Readonly<Record<string, string>> = {
  aliceblue: '#F0F8FF',
  antiquewhite: '#FAEBD7',
  aqua: '#00FFFF',
  aquamarine: '#7FFFD4',
  azure: '#F0FFFF',
  beige: '#F5F5DC',
  bisque: '#FFE4C4',
  black: '#000000',
  blanchedalmond: '#FFEBCD',
  blue: '#0000FF',
  blueviolet: '#8A2BE2',
  brown: '#A52A2A',
  burlywood: '#DEB887',
  cadetblue: '#5F9EA0',
  chartreuse: '#7FFF00',
  chocolate: '#D2691E',
  coral: '#FF7F50',
  cornflowerblue: '#6495ED',
  cornsilk: '#FFF8DC',
  crimson: '#DC143C',
  cyan: '#00FFFF',
  darkblue: '#00008B',
  darkcyan: '#008B8B',
  darkgoldenrod: '#B8860B',
  darkgray: '#A9A9A9',
  darkgreen: '#006400',
  darkgrey: '#A9A9A9',
  darkkhaki: '#BDB76B',
  darkmagenta: '#8B008B',
  darkolivegreen: '#556B2F',
  darkorange: '#FF8C00',
  darkorchid: '#9932CC',
  darkred: '#8B0000',
  darksalmon: '#E9967A',
  darkseagreen: '#8FBC8F',
  darkslateblue: '#483D8B',
  darkslategray: '#2F4F4F',
  darkslategrey: '#2F4F4F',
  darkturquoise: '#00CED1',
  darkviolet: '#9400D3',
  deeppink: '#FF1493',
  deepskyblue: '#00BFFF',
  dimgray: '#696969',
  dimgrey: '#696969',
  dodgerblue: '#1E90FF',
  firebrick: '#B22222',
  floralwhite: '#FFFAF0',
  forestgreen: '#228B22',
  fuchsia: '#FF00FF',
  gainsboro: '#DCDCDC',
  ghostwhite: '#F8F8FF',
  gold: '#FFD700',
  goldenrod: '#DAA520',
  gray: '#808080',
  green: '#008000',
  greenyellow: '#ADFF2F',
  grey: '#808080',
  honeydew: '#F0FFF0',
  hotpink: '#FF69B4',
  indianred: '#CD5C5C',
  indigo: '#4B0082',
  ivory: '#FFFFF0',
  khaki: '#F0E68C',
  lavender: '#E6E6FA',
  lavenderblush: '#FFF0F5',
  lawngreen: '#7CFC00',
  lemonchiffon: '#FFFACD',
  lightblue: '#ADD8E6',
  lightcoral: '#F08080',
  lightcyan: '#E0FFFF',
  lightgoldenrodyellow: '#FAFAD2',
  lightgray: '#D3D3D3',
  lightgreen: '#90EE90',
  lightgrey: '#D3D3D3',
  lightpink: '#FFB6C1',
  lightsalmon: '#FFA07A',
  lightseagreen: '#20B2AA',
  lightskyblue: '#87CEFA',
  lightslategray: '#778899',
  lightslategrey: '#778899',
  lightsteelblue: '#B0C4DE',
  lightyellow: '#FFFFE0',
  lime: '#00FF00',
  limegreen: '#32CD32',
  linen: '#FAF0E6',
  magenta: '#FF00FF',
  maroon: '#800000',
  mediumaquamarine: '#66CDAA',
  mediumblue: '#0000CD',
  mediumorchid: '#BA55D3',
  mediumpurple: '#9370DB',
  mediumseagreen: '#3CB371',
  mediumslateblue: '#7B68EE',
  mediumspringgreen: '#00FA9A',
  mediumturquoise: '#48D1CC',
  mediumvioletred: '#C71585',
  midnightblue: '#191970',
  mintcream: '#F5FFFA',
  mistyrose: '#FFE4E1',
  moccasin: '#FFE4B5',
  navajowhite: '#FFDEAD',
  navy: '#000080',
  oldlace: '#FDF5E6',
  olive: '#808000',
  olivedrab: '#6B8E23',
  orange: '#FFA500',
  orangered: '#FF4500',
  orchid: '#DA70D6',
  palegoldenrod: '#EEE8AA',
  palegreen: '#98FB98',
  paleturquoise: '#AFEEEE',
  palevioletred: '#DB7093',
  papayawhip: '#FFEFD5',
  peachpuff: '#FFDAB9',
  peru: '#CD853F',
  pink: '#FFC0CB',
  plum: '#DDA0DD',
  powderblue: '#B0E0E6',
  purple: '#800080',
  rebeccapurple: '#663399',
  red: '#FF0000',
  rosybrown: '#BC8F8F',
  royalblue: '#4169E1',
  saddlebrown: '#8B4513',
  salmon: '#FA8072',
  sandybrown: '#F4A460',
  seagreen: '#2E8B57',
  seashell: '#FFF5EE',
  sienna: '#A0522D',
  silver: '#C0C0C0',
  skyblue: '#87CEEB',
  slateblue: '#6A5ACD',
  slategray: '#708090',
  slategrey: '#708090',
  snow: '#FFFAFA',
  springgreen: '#00FF7F',
  steelblue: '#4682B4',
  tan: '#D2B48C',
  teal: '#008080',
  thistle: '#D8BFD8',
  tomato: '#FF6347',
  turquoise: '#40E0D0',
  violet: '#EE82EE',
  wheat: '#F5DEB3',
  white: '#FFFFFF',
  whitesmoke: '#F5F5F5',
  yellow: '#FFFF00',
  yellowgreen: '#9ACD32',
};

function parseStrictColorToSixHex(color: string, fieldName: string): string {
  if (typeof color !== 'string') {
    throw new Error(`Invalid hex color input for ${fieldName}: "${String(color)}".`);
  }
  const trimmed = color.trim();
  if (!trimmed) {
    throw new Error(`Invalid hex color input for ${fieldName}: "".`);
  }
  const named = STANDARD_CSS_NAMED_COLORS[trimmed.toLowerCase()];
  if (named) {
    return named;
  }
  if (!/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
    throw new Error(
      `Invalid hex color input for ${fieldName}: "${color}". Expected #RGB, #RRGGBB, or a standard named CSS color.`,
    );
  }
  const parsed = parseHexColor(trimmed);
  if (!parsed) {
    throw new Error(
      `Invalid hex color input for ${fieldName}: "${color}". Expected #RGB, #RRGGBB, or a standard named CSS color.`,
    );
  }
  const toByte = (n: number): string => n.toString(16).padStart(2, '0').toUpperCase();
  return `#${toByte(parsed.r)}${toByte(parsed.g)}${toByte(parsed.b)}`;
}

export interface SolveAccessibleColorPairInput {
  foreground: string;
  background: string;
  targetRatio?: number;
  preserve?: 'background' | 'foreground';
}

export interface SolvedColorPair {
  foreground: string;
  background: string;
  ratio: number;
  passesAA: boolean;
  passesAAA: boolean;
  adjusted: boolean;
}

function searchLightnessForContrast(
  movingHex: string,
  fixedHex: string,
  targetRatio: number,
  direction: 'darker' | 'lighter',
): { hex: string; rawRatio: number; lDelta: number } | null {
  const rgb = parseHexColor(movingHex);
  if (!rgb) return null;
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const extremeL = direction === 'darker' ? 0 : 1;
  const extremeHex = hslToHex(hsl.h, hsl.s, extremeL);
  const extremeRaw = calculateRawContrastRatio(extremeHex, fixedHex);
  if (extremeRaw === null || extremeRaw < targetRatio) {
    return null;
  }

  let low = direction === 'darker' ? 0 : hsl.l;
  let high = direction === 'darker' ? hsl.l : 1;
  let bestHex = extremeHex;
  let bestRawRatio = extremeRaw;
  let bestL = extremeL;

  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    const candidateHex = hslToHex(hsl.h, hsl.s, mid);
    const rawRatio = calculateRawContrastRatio(candidateHex, fixedHex);
    if (rawRatio === null) break;
    if (rawRatio >= targetRatio) {
      bestHex = candidateHex;
      bestRawRatio = rawRatio;
      bestL = mid;
      if (direction === 'darker') {
        low = mid;
      } else {
        high = mid;
      }
    } else if (direction === 'darker') {
      high = mid;
    } else {
      low = mid;
    }
  }

  return { hex: bestHex, rawRatio: bestRawRatio, lDelta: Math.abs(bestL - hsl.l) };
}

export function solveAccessibleColorPair(input: SolveAccessibleColorPairInput): SolvedColorPair {
  const targetRatio =
    typeof input.targetRatio === 'number' &&
    Number.isFinite(input.targetRatio) &&
    input.targetRatio > 1
      ? input.targetRatio
      : 4.5;
  const preserve = input.preserve ?? 'background';

  const fg = parseStrictColorToSixHex(input.foreground, 'foreground');
  const bg = parseStrictColorToSixHex(input.background, 'background');
  const initialRaw = calculateRawContrastRatio(fg, bg);
  const initial = calculateContrastRatio(fg, bg);

  if (initial && initialRaw !== null && initialRaw >= targetRatio) {
    return {
      foreground: fg,
      background: bg,
      ratio: initial.ratio,
      passesAA: initial.passesAA,
      passesAAA: initial.passesAAA,
      adjusted: false,
    };
  }

  const moving = preserve === 'background' ? fg : bg;
  const fixed = preserve === 'background' ? bg : fg;

  const darker = searchLightnessForContrast(moving, fixed, targetRatio, 'darker');
  const lighter = searchLightnessForContrast(moving, fixed, targetRatio, 'lighter');

  let chosenHex: string | null = null;
  if (darker && lighter) {
    chosenHex = darker.lDelta <= lighter.lDelta ? darker.hex : lighter.hex;
  } else if (darker) {
    chosenHex = darker.hex;
  } else if (lighter) {
    chosenHex = lighter.hex;
  } else {
    // Neither pure black nor pure white with preserved hue reached targetRatio (e.g., mid-gray fixed color with 7.0 AAA).
    const blackRaw = calculateRawContrastRatio('#000000', fixed) ?? 1;
    const whiteRaw = calculateRawContrastRatio('#FFFFFF', fixed) ?? 1;
    chosenHex = blackRaw >= whiteRaw ? '#000000' : '#FFFFFF';
  }

  const finalFg = preserve === 'background' ? chosenHex : fg;
  const finalBg = preserve === 'background' ? bg : chosenHex;
  const finalCheck = calculateContrastRatio(finalFg, finalBg) ?? {
    ratio: 1,
    passesAA: false,
    passesAALarge: false,
    passesAAA: false,
  };

  return {
    foreground: finalFg,
    background: finalBg,
    ratio: finalCheck.ratio,
    passesAA: finalCheck.passesAA,
    passesAAA: finalCheck.passesAAA,
    adjusted: finalFg !== fg || finalBg !== bg,
  };
}

// --- Tailwind v4 + shadcn/ui Single-Source Token & Registry Emitters ---

function readSpecToken(spec: DesignSystemSpec, names: string[], fallback: string): string {
  for (const name of names) {
    const found = spec.tokens.find((t) => t.name === name || t.id === name);
    if (found && (typeof found.value === 'string' || typeof found.value === 'number')) {
      return String(found.value);
    }
  }
  return fallback;
}

export function generateTailwindV4ThemeCss(
  spec: DesignSystemSpec,
  direction?: DirectionCandidate,
  archetype: DesignArchetypeId = 'press',
): string {
  const profile = ARCHETYPE_PROFILES[archetype] ?? ARCHETYPE_PROFILES.press;

  const rawBg =
    direction?.tokens.colors.surface ??
    readSpecToken(spec, ['color.surface.default'], profile.palette.background);
  const rawCard =
    direction?.tokens.colors.surfaceElevated ??
    readSpecToken(spec, ['color.surface.elevated'], profile.palette.surface);
  const rawMuted =
    direction?.tokens.colors.surfaceSubtle ??
    readSpecToken(spec, ['color.surface.subtle'], profile.palette.surfaceSubtle);
  const rawFg =
    direction?.tokens.colors.ink ??
    readSpecToken(spec, ['color.ink.primary'], profile.palette.foreground);
  const rawMutedFg =
    direction?.tokens.colors.inkMuted ??
    readSpecToken(spec, ['color.ink.muted'], profile.palette.mutedForeground);
  const rawPrimary =
    direction?.tokens.colors.primary ??
    readSpecToken(spec, ['color.brand.primary'], profile.palette.primary);
  const rawOnPrimary =
    direction?.tokens.colors.onPrimary ??
    readSpecToken(spec, ['color.brand.onPrimary'], profile.palette.primaryForeground);
  const rawAccent =
    direction?.tokens.colors.accent ??
    readSpecToken(spec, ['color.brand.accent'], profile.palette.accent);
  const rawBorder =
    direction?.tokens.colors.border ??
    readSpecToken(spec, ['color.border.default'], profile.palette.border);
  const rawDestructiveCandidate = readSpecToken(
    spec,
    ['color.status.error', 'color.semantic.destructive', 'color.destructive'],
    '#DC2626',
  );
  const rawDestructive = parseHexColor(rawDestructiveCandidate)
    ? rawDestructiveCandidate
    : '#DC2626';

  const bodySolved = solveAccessibleColorPair({
    foreground: rawFg,
    background: rawBg,
    targetRatio: 4.5,
  });
  const mutedSolved = solveAccessibleColorPair({
    foreground: rawMutedFg,
    background: rawBg,
    targetRatio: 4.5,
  });
  const primarySolved = solveAccessibleColorPair({
    foreground: rawOnPrimary,
    background: rawPrimary,
    targetRatio: 4.5,
  });
  const cardSolved = solveAccessibleColorPair({
    foreground: bodySolved.foreground,
    background: rawCard,
    targetRatio: 4.5,
  });
  const accentSolved = solveAccessibleColorPair({
    foreground: '#FFFFFF',
    background: rawAccent,
    targetRatio: 4.5,
  });
  const destructiveSolved = solveAccessibleColorPair({
    foreground: '#FFFFFF',
    background: rawDestructive,
    targetRatio: 4.5,
  });

  const darkBg = readSpecToken(spec, ['color.dark.surface'], profile.palette.darkBackground);
  const darkCard = readSpecToken(spec, ['color.dark.surfaceElevated'], profile.palette.darkSurface);
  const darkFgRaw = readSpecToken(spec, ['color.dark.ink'], profile.palette.darkForeground);
  const darkMutedFgRaw = readSpecToken(
    spec,
    ['color.dark.inkMuted'],
    profile.palette.darkMutedForeground,
  );
  const darkBorder = readSpecToken(spec, ['color.dark.border'], profile.palette.darkBorder);
  const darkDestructiveCandidate = readSpecToken(
    spec,
    ['color.dark.destructive', 'color.status.error'],
    '#EF4444',
  );
  const darkDestructive = parseHexColor(darkDestructiveCandidate)
    ? darkDestructiveCandidate
    : '#EF4444';
  const darkBodySolved = solveAccessibleColorPair({
    foreground: darkFgRaw,
    background: darkBg,
    targetRatio: 4.5,
  });
  const darkMutedSolved = solveAccessibleColorPair({
    foreground: darkMutedFgRaw,
    background: darkBg,
    targetRatio: 4.5,
  });
  const darkDestructiveSolved = solveAccessibleColorPair({
    foreground: '#FFFFFF',
    background: darkDestructive,
    targetRatio: 4.5,
  });

  const fontDisplay =
    direction?.tokens.typography.displayFont ??
    readSpecToken(spec, ['typography.font.display'], profile.typography.displayFont);
  const fontSans =
    direction?.tokens.typography.bodyFont ??
    readSpecToken(spec, ['typography.font.body'], profile.typography.sansFont);
  const fontMono =
    direction?.tokens.typography.monoFont ??
    readSpecToken(spec, ['typography.font.mono'], profile.typography.monoFont);

  const radiusSm =
    direction !== undefined
      ? `${direction.tokens.shape.radiusSmPx}px`
      : readSpecToken(spec, ['radius.sm'], `${profile.geometry.radiusSmPx}px`);
  const radiusMd =
    direction !== undefined
      ? `${direction.tokens.shape.radiusMdPx}px`
      : readSpecToken(spec, ['radius.md'], `${profile.geometry.radiusMdPx}px`);
  const radiusLg =
    direction !== undefined
      ? `${direction.tokens.shape.radiusLgPx}px`
      : readSpecToken(spec, ['radius.lg'], `${profile.geometry.radiusLgPx}px`);

  return `/* ${spec.name} v${spec.version} — Single-Source Tailwind v4 + shadcn/ui Theme Foundation */
/* Archetype: ${profile.id} (${profile.namedVisualSchool}) */
@import "tailwindcss";

:root {
  /* Canonical --dss-* bindings */
  --dss-color-surface-default: ${bodySolved.background};
  --dss-color-surface-elevated: ${cardSolved.background};
  --dss-color-surface-subtle: ${rawMuted};
  --dss-color-ink-primary: ${bodySolved.foreground};
  --dss-color-ink-muted: ${mutedSolved.foreground};
  --dss-color-brand-primary: ${primarySolved.background};
  --dss-color-brand-onPrimary: ${primarySolved.foreground};
  --dss-color-brand-accent: ${rawAccent};
  --dss-color-border-default: ${rawBorder};

  /* shadcn/ui semantic CSS custom properties mapped to the same SSOT */
  --background: var(--dss-color-surface-default);
  --foreground: var(--dss-color-ink-primary);
  --card: var(--dss-color-surface-elevated);
  --card-foreground: ${cardSolved.foreground};
  --popover: var(--dss-color-surface-elevated);
  --popover-foreground: ${cardSolved.foreground};
  --primary: var(--dss-color-brand-primary);
  --primary-foreground: var(--dss-color-brand-onPrimary);
  --secondary: var(--dss-color-surface-subtle);
  --secondary-foreground: var(--dss-color-ink-primary);
  --muted: var(--dss-color-surface-subtle);
  --muted-foreground: var(--dss-color-ink-muted);
  --accent: var(--dss-color-brand-accent);
  --accent-foreground: ${accentSolved.foreground};
  --destructive: ${destructiveSolved.background};
  --destructive-foreground: ${destructiveSolved.foreground};
  --border: var(--dss-color-border-default);
  --input: var(--dss-color-border-default);
  --ring: var(--dss-color-brand-primary);
  --radius: ${radiusMd};
}

.dark,
[data-theme="dark"] {
  --dss-color-surface-default: ${darkBodySolved.background};
  --dss-color-surface-elevated: ${darkCard};
  --dss-color-surface-subtle: ${darkCard};
  --dss-color-ink-primary: ${darkBodySolved.foreground};
  --dss-color-ink-muted: ${darkMutedSolved.foreground};
  --dss-color-border-default: ${darkBorder};

  --background: var(--dss-color-surface-default);
  --foreground: var(--dss-color-ink-primary);
  --card: var(--dss-color-surface-elevated);
  --card-foreground: var(--dss-color-ink-primary);
  --popover: var(--dss-color-surface-elevated);
  --popover-foreground: var(--dss-color-ink-primary);
  --secondary: var(--dss-color-surface-subtle);
  --secondary-foreground: var(--dss-color-ink-primary);
  --muted: var(--dss-color-surface-subtle);
  --muted-foreground: var(--dss-color-ink-muted);
  --accent: var(--dss-color-brand-accent);
  --accent-foreground: ${accentSolved.foreground};
  --destructive: ${darkDestructiveSolved.background};
  --destructive-foreground: ${darkDestructiveSolved.foreground};
  --border: var(--dss-color-border-default);
  --input: var(--dss-color-border-default);
  --ring: var(--dss-color-brand-primary);
}

@theme {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --font-display: ${fontDisplay};
  --font-sans: ${fontSans};
  --font-mono: ${fontMono};
  --radius-sm: ${radiusSm};
  --radius-md: ${radiusMd};
  --radius-lg: ${radiusLg};
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
`;
}

export interface ShadcnComponentsJson {
  $schema: string;
  style: string;
  rsc: boolean;
  tsx: boolean;
  tailwind: {
    config: string;
    css: string;
    baseColor: string;
    cssVariables: boolean;
    prefix: string;
  };
  aliases: {
    components: string;
    utils: string;
    ui: string;
    lib: string;
    hooks: string;
  };
  dss: {
    systemId: string;
    version: string;
    archetype: DesignArchetypeId;
    namedVisualSchool: string;
  };
}

export function generateShadcnComponentsJson(
  spec: DesignSystemSpec,
  archetype: DesignArchetypeId = 'press',
): ShadcnComponentsJson {
  const profile = ARCHETYPE_PROFILES[archetype] ?? ARCHETYPE_PROFILES.press;
  return {
    $schema: 'https://ui.shadcn.com/schema.json',
    style: 'new-york',
    rsc: true,
    tsx: true,
    tailwind: {
      config: '',
      css: 'tokens/tailwind-v4.css',
      baseColor: archetype === 'atelier' || archetype === 'brutalist' ? 'stone' : 'slate',
      cssVariables: true,
      prefix: '',
    },
    aliases: {
      components: '@/components',
      utils: '@/components/utils',
      ui: '@/components/ui',
      lib: '@/lib',
      hooks: '@/hooks',
    },
    dss: {
      systemId: spec.id,
      version: spec.version,
      archetype: profile.id,
      namedVisualSchool: profile.namedVisualSchool,
    },
  };
}

export interface ShadcnRegistryManifest {
  $schema: string;
  name: string;
  version: string;
  archetype: DesignArchetypeId;
  tailwindFoundation: string;
  items: Array<{
    name: string;
    type: 'registry:ui';
    title: string;
    description: string;
    addTarget: string;
    registryDependencies: string[];
    files: Array<{ path: string; type: 'registry:ui'; target: string }>;
  }>;
}

export function generateShadcnRegistryManifest(
  spec: DesignSystemSpec,
  archetype: DesignArchetypeId = 'press',
): ShadcnRegistryManifest {
  const emitted = spec.components.slice(0, Math.min(spec.components.length, 24));
  return {
    $schema: 'https://ui.shadcn.com/schema/registry.json',
    name: spec.id,
    version: spec.version,
    archetype,
    tailwindFoundation: 'tokens/tailwind-v4.css',
    items: emitted.map((comp) => {
      const slug = slugify(comp.name);
      return {
        name: slug,
        type: 'registry:ui',
        title: comp.name,
        description: comp.description,
        addTarget: `shadcn add @${spec.id}/${slug}`,
        registryDependencies: comp.name === 'Dialog' || comp.name === 'Select' ? ['button'] : [],
        files: [
          {
            path: `components/${comp.name}.tsx`,
            type: 'registry:ui',
            target: `src/components/ui/${comp.name}.tsx`,
          },
        ],
      };
    }),
  };
}

// --- DESIGN.md Direction Protocol ---

export interface GenerateDesignMdInput {
  spec?: DesignSystemSpec;
  brand?: BrandIdentity;
  brief?: ProjectBrief;
  archetype?: DesignArchetypeId;
  direction?: DirectionCandidate;
  forbiddenCliches?: string[];
  waivers?: AntiSlopWaiver[];
}

export function generateDesignMd(input: GenerateDesignMdInput): string {
  const domain = input.brief?.domain ?? String(input.spec?.metadata?.['domain'] ?? 'universal');
  const locale = input.brief?.locale ?? String(input.spec?.metadata?.['locale'] ?? 'en-US');
  const archetypeId: DesignArchetypeId =
    input.archetype ?? input.direction?.archetype ?? selectArchetypesForDomain(domain)[0];
  const profile = ARCHETYPE_PROFILES[archetypeId] ?? ARCHETYPE_PROFILES.press;

  const systemName = input.spec?.name ?? input.brand?.name ?? `${profile.label} System`;
  const version = input.spec?.version ?? '1.0.0';

  const bg =
    input.direction?.tokens.colors.surface ??
    input.brand?.palette.surface ??
    profile.palette.background;
  const fg =
    input.direction?.tokens.colors.ink ?? input.brand?.palette.ink ?? profile.palette.foreground;
  const mutedFg =
    input.direction?.tokens.colors.inkMuted ??
    input.brand?.palette.inkMuted ??
    profile.palette.mutedForeground;
  const primary =
    input.direction?.tokens.colors.primary ??
    input.brand?.palette.primary ??
    profile.palette.primary;
  const onPrimary =
    input.direction?.tokens.colors.onPrimary ??
    input.brand?.palette.onPrimary ??
    profile.palette.primaryForeground;

  const bodyCheck = solveAccessibleColorPair({ foreground: fg, background: bg, targetRatio: 4.5 });
  const mutedCheck = solveAccessibleColorPair({
    foreground: mutedFg,
    background: bg,
    targetRatio: 4.5,
  });
  const primaryCheck = solveAccessibleColorPair({
    foreground: onPrimary,
    background: primary,
    targetRatio: 4.5,
  });

  const displayFont =
    input.direction?.tokens.typography.displayFont ?? profile.typography.displayFont;
  const bodyFont = input.direction?.tokens.typography.bodyFont ?? profile.typography.sansFont;
  const monoFont = input.direction?.tokens.typography.monoFont ?? profile.typography.monoFont;

  const cliches = [...new Set([...profile.forbiddenCliches, ...(input.forbiddenCliches ?? [])])];

  const waiverLines =
    input.waivers && input.waivers.length > 0
      ? input.waivers
          .map(
            (w) =>
              `- \`${w.ruleId}\` | Scope: \`${w.scope}\` | Reason: ${w.reason} | Expires: \`${w.expiresAt}\``,
          )
          .join('\n')
      : '- No active waivers. Any exception requires `{ ruleId, scope, reason, expiresAt }` and fails under `strict: true`.';

  return `# DESIGN.md — ${systemName} (v${version})

## Direction & Visual School
- **Archetype**: \`${profile.id}\` (${profile.label})
- **Named Visual School**: ${profile.namedVisualSchool}
- **Domain & Locale**: \`${domain}\` · \`${locale}\`
- **Design Thesis**: ${input.direction?.designThesis ?? profile.designThesis}

## WCAG 2.2 Color & Contrast Ledger
| Role | Foreground | Background | Contrast Ratio | WCAG Status |
|---|---|---|---|---|
| Body Ink on Canvas | \`${bodyCheck.foreground}\` | \`${bodyCheck.background}\` | ${bodyCheck.ratio}:1 | ${bodyCheck.passesAAA ? 'AAA / AA Pass' : bodyCheck.passesAA ? 'AA Pass' : 'Fail'} |
| Muted Ink on Canvas | \`${mutedCheck.foreground}\` | \`${mutedCheck.background}\` | ${mutedCheck.ratio}:1 | ${mutedCheck.passesAAA ? 'AAA / AA Pass' : mutedCheck.passesAA ? 'AA Pass' : 'Fail'} |
| Primary CTA Label | \`${primaryCheck.foreground}\` | \`${primaryCheck.background}\` | ${primaryCheck.ratio}:1 | ${primaryCheck.passesAAA ? 'AAA / AA Pass' : primaryCheck.passesAA ? 'AA Pass' : 'Fail'} |

## Typography & Modular Scale
- **Display Font**: \`${displayFont}\`
- **Body Font**: \`${bodyFont}\`
- **Monospace Font**: \`${monoFont}\`
- **Reading Measure**: \`${profile.typography.measureCh}ch\`
- **Tabular Numerals**: ${profile.typography.tabularNumsRequired ? 'Required (`font-variant-numeric: tabular-nums`)' : 'Optional'}

## Layout Grammar & Responsive Targets
- **Grammar**: ${input.direction?.tokens.layout.grammar ?? profile.layoutGrammar}
- **Elevation & Hairlines**: ${profile.geometry.elevationRule}
- **Geometry Radii**: \`${profile.geometry.radiusSmPx}px / ${profile.geometry.radiusMdPx}px / ${profile.geometry.radiusLgPx}px\`
- **Evidence Widths (0px horizontal overflow required)**: \`320px\`, \`768px\`, \`1440px\`, \`1920px\`

## Motion, Elevation & Glass Budgets
- **Max Transition Duration**: \`${profile.motionBudget.maxDurationMs}ms\` (compositor-only \`transform\` and \`opacity\`)
- **Reduced Motion**: Mandatory \`@media (prefers-reduced-motion: reduce)\` fallback
- **Glass Budget**: \`maxBlurPx=${profile.glassBudget.maxBlurPx}\`, \`maxGlassLayers=${profile.glassBudget.maxGlassLayers}\`, \`solidFallbackRequired=${profile.glassBudget.solidFallbackRequired}\`

## Forbidden Clichés
${cliches.map((c) => `- ${c}`).join('\n')}

## Structured Waiver Rules
- Missing or empty \`DESIGN.md\` marks the deliverable as \`Draft (no DESIGN.md)\` and blocks ship-ready status.
- Active waivers must declare \`ruleId\`, \`scope\`, \`reason\`, and an unexpired ISO \`expiresAt\` date.
${waiverLines}
`;
}

export interface DesignMdValidationResult {
  present: boolean;
  valid: boolean;
  isDraft: boolean;
  draftLabel: string | null;
  missingSections: string[];
  archetype: DesignArchetypeId | null;
}

const REQUIRED_DESIGN_MD_SECTIONS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'Direction & Visual School', pattern: /##\s+Direction/i },
  { label: 'WCAG 2.2 Color & Contrast Ledger', pattern: /##\s+WCAG|Contrast\s+Ledger/i },
  { label: 'Typography & Modular Scale', pattern: /##\s+Typography/i },
  { label: 'Layout Grammar & Responsive Targets', pattern: /##\s+Layout/i },
  { label: 'Motion, Elevation & Glass Budgets', pattern: /##\s+Motion/i },
  { label: 'Forbidden Clichés', pattern: /##\s+Forbidden\s+Clich/i },
  { label: 'Structured Waiver Rules', pattern: /##\s+.*Waiver/i },
];

export function validateDesignMd(markdown?: string | null): DesignMdValidationResult {
  if (!markdown || markdown.trim().length === 0) {
    return {
      present: false,
      valid: false,
      isDraft: true,
      draftLabel: 'Draft (no DESIGN.md)',
      missingSections: REQUIRED_DESIGN_MD_SECTIONS.map((s) => s.label),
      archetype: null,
    };
  }

  const missingSections: string[] = [];
  for (const section of REQUIRED_DESIGN_MD_SECTIONS) {
    if (!section.pattern.test(markdown)) {
      missingSections.push(section.label);
    }
  }

  const archetypeMatch = markdown.match(
    /\*\*Archetype\*\*:\s*`?(atelier|ledger|press|instrument|nordic|brutalist|glass)`?/i,
  );
  const archetype = (archetypeMatch?.[1]?.toLowerCase() as DesignArchetypeId | undefined) ?? null;
  if (!archetype) {
    missingSections.push('Named Archetype Declaration');
  }

  const hasPlaceholderStub = /\b(TBD|TODO|LOREM IPSUM)\b/i.test(markdown);
  if (hasPlaceholderStub) {
    missingSections.push('Non-placeholder concrete direction content');
  }

  const valid = missingSections.length === 0;
  return {
    present: true,
    valid,
    isDraft: !valid,
    draftLabel: valid ? null : 'Draft (incomplete DESIGN.md)',
    missingSections,
    archetype,
  };
}

// --- 6-Contract, 67-Check Anti-Slop Auditor ---

export type AntiSlopContractId =
  | 'Direction'
  | 'Structure'
  | 'Writing'
  | 'Accessibility'
  | 'Motion & Media'
  | 'Evidence Gate';

export type AntiSlopCheckAutomation = 'automated' | 'evidence';
export type AntiSlopCheckStatus = 'PASS' | 'N/A' | 'WAIVED' | 'FAIL' | 'UNVERIFIED';
export type AntiSlopVerdict = 'PASS' | 'PASS WITH WAIVERS' | 'FAIL' | 'INCOMPLETE';
export type AntiSlopWorkflowMode = 'during' | 'after' | 'ask';

export interface AntiSlopCheckDefinition {
  id: string;
  contract: AntiSlopContractId;
  title: string;
  automation: AntiSlopCheckAutomation;
  severity: 'error' | 'warning';
}

export const ANTI_SLOP_CHECKS: readonly AntiSlopCheckDefinition[] = [
  // Direction (D01..D12): 5 automated + 7 evidence = 12
  {
    id: 'D01',
    contract: 'Direction',
    title: 'DESIGN.md present and structurally complete',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'D02',
    contract: 'Direction',
    title: 'Named archetype explicitly declared',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'D03',
    contract: 'Direction',
    title: 'Named visual school explicitly declared',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'D04',
    contract: 'Direction',
    title: 'Explicit forbidden clichés list declared',
    automation: 'automated',
    severity: 'warning',
  },
  {
    id: 'D05',
    contract: 'Direction',
    title: 'Domain color palette passes WCAG AA grounding',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'D06',
    contract: 'Direction',
    title: 'Visual silhouette is recognizably distinct from generic starter templates',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'D07',
    contract: 'Direction',
    title: 'Light and dark surface calibration verified in rendered screenshots',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'D08',
    contract: 'Direction',
    title: 'Typography pairing matches declared domain visual school',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'D09',
    contract: 'Direction',
    title: 'Brand motif and iconography match declared geometry',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'D10',
    contract: 'Direction',
    title: 'Primary focal point reads within first 3 seconds on desktop',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'D11',
    contract: 'Direction',
    title: 'Domain-specific visual cadence verified against peer benchmarks',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'D12',
    contract: 'Direction',
    title: 'Design thesis upheld consistently across desktop and mobile views',
    automation: 'evidence',
    severity: 'warning',
  },

  // Structure (S01..S12): 6 automated + 6 evidence = 12
  {
    id: 'S01',
    contract: 'Structure',
    title: 'Zero generic indigo/violet-pink AI SaaS gradient clichés',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'S02',
    contract: 'Structure',
    title: 'Zero floating decorative blur orb overlays',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'S03',
    contract: 'Structure',
    title: 'Zero raw primitive 3-card uniform grid bloat',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'S04',
    contract: 'Structure',
    title: 'Zero pill or badge spam cluttering layout chrome',
    automation: 'automated',
    severity: 'warning',
  },
  {
    id: 'S05',
    contract: 'Structure',
    title: 'Zero internal debug schema or grammar identifiers leaked in UI copy',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'S06',
    contract: 'Structure',
    title: 'Semantic HTML landmarks (<header>, <main>) present',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'S07',
    contract: 'Structure',
    title: 'Crisp hairline border and surface separation confirmed visually',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'S08',
    contract: 'Structure',
    title: 'Whitespace rhythm avoids both cramped boxes and hollow voids',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'S09',
    contract: 'Structure',
    title: 'Tabular data aligns right with tabular-nums in rendered rows',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'S10',
    contract: 'Structure',
    title: 'Responsive grid collapse verified cleanly at tablet (768px)',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'S11',
    contract: 'Structure',
    title: 'Mobile stacking order preserves primary action reach at 320px',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'S12',
    contract: 'Structure',
    title: 'Ultra-wide (1920px) container measure avoids stretched unreadable rows',
    automation: 'evidence',
    severity: 'warning',
  },

  // Writing (W01..W10): 4 automated + 6 evidence = 10
  {
    id: 'W01',
    contract: 'Writing',
    title:
      'Zero internal component primitive names (FocusRing, VisuallyHidden, Portal) shown as user items',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'W02',
    contract: 'Writing',
    title: 'Action buttons use concrete domain verbs instead of vague OK/Submit',
    automation: 'automated',
    severity: 'warning',
  },
  {
    id: 'W03',
    contract: 'Writing',
    title: 'Zero Lorem ipsum or placeholder stub text in visible UI',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'W04',
    contract: 'Writing',
    title: 'Honest status labels and non-deceptive draft/verification messaging',
    automation: 'automated',
    severity: 'warning',
  },
  {
    id: 'W05',
    contract: 'Writing',
    title: 'Locale-appropriate currency, date, and tax presentation verified',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'W06',
    contract: 'Writing',
    title: 'PII masking and privacy notices match regional conventions',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'W07',
    contract: 'Writing',
    title: 'Error states state cause plus next actionable recovery step',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'W08',
    contract: 'Writing',
    title: 'Heading hierarchy communicates domain value without marketing buzzword bloat',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'W09',
    contract: 'Writing',
    title: 'Empty states provide clear guidance and single primary action',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'W10',
    contract: 'Writing',
    title: 'CJK/Latin line-wrapping and line-break rules verified without awkward orphans',
    automation: 'evidence',
    severity: 'warning',
  },

  // Accessibility (A01..A12): 6 automated + 6 evidence = 12
  {
    id: 'A01',
    contract: 'Accessibility',
    title: 'Body foreground/background contrast >= 4.5:1 (WCAG 2.2 AA)',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'A02',
    contract: 'Accessibility',
    title: 'Primary CTA foreground/background contrast >= 4.5:1 (WCAG 2.2 AA)',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'A03',
    contract: 'Accessibility',
    title: 'Visible :focus-visible focus indicator defined in stylesheet',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'A04',
    contract: 'Accessibility',
    title: 'Interactive touch target minimum >= 44px declared',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'A05',
    contract: 'Accessibility',
    title: 'Document <html lang="..."> language attribute declared',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'A06',
    contract: 'Accessibility',
    title: 'Accessible ARIA roles/labels present for navigation and controls',
    automation: 'automated',
    severity: 'warning',
  },
  {
    id: 'A07',
    contract: 'Accessibility',
    title: 'Full keyboard Tab/Shift+Tab traversal verified without focus traps',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'A08',
    contract: 'Accessibility',
    title: 'Escape closes overlays and restores trigger focus',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'A09',
    contract: 'Accessibility',
    title: 'Screen reader landmark announcement order verified',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'A10',
    contract: 'Accessibility',
    title: 'Non-color indicators convey status alongside color cues',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'A11',
    contract: 'Accessibility',
    title: '200% browser text zoom preserves readable flow without clipping',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'A12',
    contract: 'Accessibility',
    title: 'Focus ring contrast >= 3.0:1 verified against adjacent surfaces',
    automation: 'evidence',
    severity: 'error',
  },

  // Motion & Media (M01..M10): 4 automated + 6 evidence = 10
  {
    id: 'M01',
    contract: 'Motion & Media',
    title: '@media (prefers-reduced-motion: reduce) fallback declared',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'M02',
    contract: 'Motion & Media',
    title: 'Compositor-only transitions (no transition: all or layout-thrashing animation)',
    automation: 'automated',
    severity: 'warning',
  },
  {
    id: 'M03',
    contract: 'Motion & Media',
    title: 'Glass blur and translucent layer budget respected (<=12px blur)',
    automation: 'automated',
    severity: 'error',
  },
  {
    id: 'M04',
    contract: 'Motion & Media',
    title: 'Real inline SVG or visual media plates present (no empty placeholder boxes)',
    automation: 'automated',
    severity: 'warning',
  },
  {
    id: 'M05',
    contract: 'Motion & Media',
    title: 'Interaction transitions remain smooth at 60fps in browser profiling',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'M06',
    contract: 'Motion & Media',
    title: 'Reduced-motion OS preference disables non-essential animation in Chrome',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'M07',
    contract: 'Motion & Media',
    title: 'SVG illustrations scale crisply at 2x/3x DPR without pixelation',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'M08',
    contract: 'Motion & Media',
    title: 'Media aspect ratios prevent layout shift (CLS <= 0.1)',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'M09',
    contract: 'Motion & Media',
    title: 'No decorative auto-playing loops distracting from primary tasks',
    automation: 'evidence',
    severity: 'warning',
  },
  {
    id: 'M10',
    contract: 'Motion & Media',
    title: 'Solid surface fallback verified under reduced-transparency mode',
    automation: 'evidence',
    severity: 'warning',
  },

  // Evidence Gate (E01..E11): 0 automated + 11 evidence = 11
  {
    id: 'E01',
    contract: 'Evidence Gate',
    title: 'Rendered browser screenshot captured at 320px width',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E02',
    contract: 'Evidence Gate',
    title: 'Rendered browser screenshot captured at 768px width',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E03',
    contract: 'Evidence Gate',
    title: 'Rendered browser screenshot captured at 1440px width',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E04',
    contract: 'Evidence Gate',
    title: 'Rendered browser screenshot captured at 1920px width',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E05',
    contract: 'Evidence Gate',
    title: '0px horizontal overflow verified at 320px width',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E06',
    contract: 'Evidence Gate',
    title: '0px horizontal overflow verified at 768px width',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E07',
    contract: 'Evidence Gate',
    title: '0px horizontal overflow verified at 1440px width',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E08',
    contract: 'Evidence Gate',
    title: '0px horizontal overflow verified at 1920px width',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E09',
    contract: 'Evidence Gate',
    title: 'Computed browser contrast measured across primary text and controls',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E10',
    contract: 'Evidence Gate',
    title: 'Interactive tabs, focus states, and actions verified in live browser',
    automation: 'evidence',
    severity: 'error',
  },
  {
    id: 'E11',
    contract: 'Evidence Gate',
    title: 'Human or visual craft sign-off recorded on captured screenshots',
    automation: 'evidence',
    severity: 'warning',
  },
];

export interface AntiSlopWaiver {
  ruleId: string;
  scope: string;
  reason: string;
  expiresAt: string;
}

export interface RejectedWaiver {
  waiver: AntiSlopWaiver;
  reason: string;
}

export interface ViewportEvidenceEntry {
  captured: boolean;
  horizontalOverflowPx?: number;
  screenshotPath?: string;
}

export interface AntiSlopEvidenceInput {
  viewports?: Partial<Record<320 | 768 | 1440 | 1920, ViewportEvidenceEntry>>;
  computedContrastVerified?: boolean;
  keyboardVerified?: boolean;
  visualReviewPassed?: boolean;
  checkOverrides?: Record<string, { status: 'PASS' | 'N/A' | 'FAIL'; note?: string }>;
}

export interface AntiSlopAuditInput {
  html?: string;
  css?: string;
  designMd?: string | null;
  spec?: DesignSystemSpec;
  direction?: DirectionCandidate;
  archetype?: DesignArchetypeId;
  scope?: string;
  target?: string;
  colorPairs?: {
    body?: { foreground: string; background: string };
    primary?: { foreground: string; background: string };
  };
  evidence?: AntiSlopEvidenceInput;
  waivers?: AntiSlopWaiver[];
  strict?: boolean;
  mode?: AntiSlopWorkflowMode;
  now?: string;
  allowHistoricalClock?: boolean;
}

export interface AntiSlopCheckResult {
  id: string;
  contract: AntiSlopContractId;
  title: string;
  automation: AntiSlopCheckAutomation;
  severity: 'error' | 'warning';
  status: AntiSlopCheckStatus;
  detail: string;
  waiver?: AntiSlopWaiver;
}

export interface AntiSlopAuditReport {
  mode: AntiSlopWorkflowMode;
  strict: boolean;
  verdict: AntiSlopVerdict;
  draftLabel: string | null;
  designMdStatus: DesignMdValidationResult;
  archetype: DesignArchetypeId | null;
  totalChecks: number;
  automatedChecksCount: number;
  evidenceChecksCount: number;
  counts: {
    pass: number;
    na: number;
    waived: number;
    fail: number;
    unverified: number;
  };
  automatedPassRate: number;
  activeWaivers: AntiSlopWaiver[];
  rejectedWaivers: RejectedWaiver[];
  checks: AntiSlopCheckResult[];
  modePrompt?: {
    question: string;
    choices: Array<{ mode: AntiSlopWorkflowMode; label: string; description: string }>;
  };
}

const SLOP_GRADIENT_REGEX =
  /linear-gradient\([^)]*(?:#6366f1|#8b5cf6|#a855f7|#ec4899|#f472b6|#38bdf8[^)]*#2563eb|indigo|violet|fuchsia)/i;
const FLOATING_BLUR_ORB_REGEX =
  /(?:filter\s*:\s*blur\(\s*(?:[3-9]\d|\d{3,})px\s*\)|class=["'][^"']*(?:blur-orb|floating-orb|glow-blob|mesh-orb)[^"']*["'])/i;
const LEAKED_DEBUG_UI_REGEX =
  /(?:<dt>\s*Grammar\s*<\/dt>|editorial-asymmetric-magazine\s*<\/dd>|compact-rail-split\s*·\s*\d+ms|structured-modular-grid\s*<\/dd>)/i;
const LEAKED_PRIMITIVE_ITEM_REGEX =
  /<h[1-4][^>]*>\s*(?:FocusRing|VisuallyHidden|Portal|DismissableLayer)\s*<\/h[1-4]>/i;
const VAGUE_CTA_REGEX = /<button\b[^>]*>\s*(?:OK|Submit|Click here|Learn more)\s*<\/button>/i;
const LOREM_IPSUM_REGEX = /\b(?:lorem ipsum|dolor sit amet|consectetur adipiscing)\b/i;
const TRANSITION_ALL_REGEX = /transition(?:-property)?\s*:\s*all\b/i;

const NON_WAIVABLE_RULE_IDS = new Set(['D01']);

function normalizeAuditScope(raw: string): string {
  return raw.trim().toLowerCase().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function doesWaiverScopeMatch(waiverScope: string, auditScope: string): boolean {
  const normWaiver = normalizeAuditScope(waiverScope);
  if (!normWaiver) return false;
  if (
    normWaiver === '*' ||
    normWaiver === '**' ||
    normWaiver === 'all' ||
    normWaiver === 'global'
  ) {
    return true;
  }
  const normAudit = normalizeAuditScope(auditScope);
  if (!normAudit) return false;
  if (normWaiver === normAudit) return true;
  if (normWaiver.includes('*')) {
    const escaped = normWaiver
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\//g, '(?:.*/)?')
      .replace(/\*\*/g, '.*')
      .replace(/\*/g, '[^/]*');
    return new RegExp(`^${escaped}$`).test(normAudit);
  }
  return normAudit.startsWith(`${normWaiver}/`);
}

function isValidWaiver(waiver: AntiSlopWaiver, nowMs: number): { valid: boolean; reason?: string } {
  if (!waiver.ruleId || !waiver.ruleId.trim()) {
    return { valid: false, reason: 'Waiver is missing ruleId.' };
  }
  if (!waiver.scope || !waiver.scope.trim()) {
    return { valid: false, reason: `Waiver for ${waiver.ruleId} is missing scope.` };
  }
  if (!waiver.reason || waiver.reason.trim().length < 6) {
    return { valid: false, reason: `Waiver for ${waiver.ruleId} requires a concrete reason.` };
  }
  const expiresMs = Date.parse(waiver.expiresAt);
  if (!Number.isFinite(expiresMs)) {
    return {
      valid: false,
      reason: `Waiver for ${waiver.ruleId} has invalid expiresAt "${waiver.expiresAt}".`,
    };
  }
  if (expiresMs <= nowMs) {
    return { valid: false, reason: `Waiver for ${waiver.ruleId} expired at ${waiver.expiresAt}.` };
  }
  return { valid: true };
}

function resolveColorPairsForAudit(input: AntiSlopAuditInput): {
  body: ContrastCheckResult | null;
  primary: ContrastCheckResult | null;
} {
  const bodyFg =
    input.colorPairs?.body?.foreground ??
    input.direction?.tokens.colors.ink ??
    (input.spec ? readSpecToken(input.spec, ['color.ink.primary'], '') : '') ??
    '';
  const bodyBg =
    input.colorPairs?.body?.background ??
    input.direction?.tokens.colors.surface ??
    (input.spec ? readSpecToken(input.spec, ['color.surface.default'], '') : '') ??
    '';
  const primaryFg =
    input.colorPairs?.primary?.foreground ??
    input.direction?.tokens.colors.onPrimary ??
    (input.spec ? readSpecToken(input.spec, ['color.brand.onPrimary'], '') : '') ??
    '';
  const primaryBg =
    input.colorPairs?.primary?.background ??
    input.direction?.tokens.colors.primary ??
    (input.spec ? readSpecToken(input.spec, ['color.brand.primary'], '') : '') ??
    '';

  const body = bodyFg && bodyBg ? calculateContrastRatio(bodyFg, bodyBg) : null;
  const primary = primaryFg && primaryBg ? calculateContrastRatio(primaryFg, primaryBg) : null;
  return { body, primary };
}

export function auditAntiSlop(input: AntiSlopAuditInput): AntiSlopAuditReport {
  const mode: AntiSlopWorkflowMode = input.mode ?? 'after';
  const strict = input.strict === true;
  const realNowMs = Date.now();
  const parsedCallerNow = input.now ? Date.parse(input.now) : Number.NaN;
  const nowMs = Number.isFinite(parsedCallerNow)
    ? input.allowHistoricalClock === true
      ? parsedCallerNow
      : Math.max(realNowMs, parsedCallerNow)
    : realNowMs;

  const html = input.html ?? input.direction?.prototypeHtml ?? '';
  const combinedCss = `${input.css ?? ''}\n${input.direction?.css ?? ''}\n${[
    ...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi),
  ]
    .map((m) => m[1] ?? '')
    .join('\n')}`;
  const hasHtml = html.trim().length > 0;
  const hasCss = combinedCss.trim().length > 0;
  const hasDesignMd = typeof input.designMd === 'string' && input.designMd.trim().length > 0;
  const hasAnyArtifact =
    hasHtml ||
    hasCss ||
    hasDesignMd ||
    Boolean(input.spec) ||
    Boolean(input.direction) ||
    Boolean(input.archetype) ||
    Boolean(input.colorPairs) ||
    input.designMd === null;

  const designMdStatus = validateDesignMd(input.designMd);
  const archetype =
    input.archetype ?? input.direction?.archetype ?? designMdStatus.archetype ?? null;
  const profile = archetype ? ARCHETYPE_PROFILES[archetype] : null;
  const pairs = resolveColorPairsForAudit(input);
  const auditScope = (input.scope ?? input.target ?? '').trim();

  const validWaiversByRule = new Map<string, AntiSlopWaiver>();
  const rejectedWaivers: RejectedWaiver[] = [];
  for (const waiver of input.waivers ?? []) {
    const check = isValidWaiver(waiver, nowMs);
    if (!check.valid) {
      rejectedWaivers.push({ waiver, reason: check.reason ?? 'Invalid waiver.' });
      continue;
    }
    const ruleKey = waiver.ruleId.trim().toUpperCase();
    if (NON_WAIVABLE_RULE_IDS.has(ruleKey) && !designMdStatus.valid) {
      rejectedWaivers.push({
        waiver,
        reason:
          'Rule D01 (missing/incomplete DESIGN.md) cannot be waived; Draft (no DESIGN.md) cannot achieve PASS or PASS WITH WAIVERS.',
      });
      continue;
    }
    if (!doesWaiverScopeMatch(waiver.scope, auditScope)) {
      rejectedWaivers.push({
        waiver,
        reason: auditScope
          ? `Waiver for ${waiver.ruleId} scoped to "${waiver.scope}" does not match target scope "${auditScope}".`
          : `Waiver for ${waiver.ruleId} scoped to "${waiver.scope}" cannot apply when audit scope/target is omitted (use a global/wildcard scope or pass matching scope/target).`,
      });
      continue;
    }
    validWaiversByRule.set(ruleKey, waiver);
  }

  const evalAutomated = (id: string): { status: AntiSlopCheckStatus; detail: string } => {
    switch (id) {
      case 'D01':
        if (!hasAnyArtifact) {
          return {
            status: 'UNVERIFIED',
            detail: 'No artifacts or DESIGN.md provided to evaluate direction contract (D01).',
          };
        }
        return designMdStatus.valid
          ? { status: 'PASS', detail: 'DESIGN.md present with all required direction sections.' }
          : {
              status: 'FAIL',
              detail: `${designMdStatus.draftLabel ?? 'Incomplete DESIGN.md'}: missing ${designMdStatus.missingSections.join(', ')}.`,
            };
      case 'D02':
        if (!hasAnyArtifact) {
          return {
            status: 'UNVERIFIED',
            detail: 'No artifacts or direction metadata provided to verify archetype (D02).',
          };
        }
        return archetype
          ? { status: 'PASS', detail: `Declared archetype "${archetype}".` }
          : {
              status: 'FAIL',
              detail: 'No named archetype declared in DESIGN.md or direction metadata.',
            };
      case 'D03': {
        if (!hasAnyArtifact) {
          return {
            status: 'UNVERIFIED',
            detail: 'No artifacts or direction metadata provided to verify visual school (D03).',
          };
        }
        const hasSchool =
          Boolean(profile?.namedVisualSchool) ||
          Boolean(input.direction?.visualSchool) ||
          Boolean(input.designMd && /Named Visual School/i.test(input.designMd));
        return hasSchool
          ? {
              status: 'PASS',
              detail: `Named visual school declared: ${profile?.namedVisualSchool ?? input.direction?.visualSchool ?? 'present in DESIGN.md'}.`,
            }
          : { status: 'FAIL', detail: 'No named visual school declared.' };
      }
      case 'D04': {
        if (!hasAnyArtifact) {
          return {
            status: 'UNVERIFIED',
            detail:
              'No artifacts or direction metadata provided to verify forbidden clichés (D04).',
          };
        }
        const hasForbidden =
          Boolean(
            input.direction?.forbiddenCliches && input.direction.forbiddenCliches.length > 0,
          ) || Boolean(input.designMd && /##\s+Forbidden\s+Clich/i.test(input.designMd));
        return hasForbidden
          ? { status: 'PASS', detail: 'Explicit forbidden clichés list declared.' }
          : { status: 'FAIL', detail: 'Forbidden clichés list missing.' };
      }
      case 'D05': {
        if (!pairs.body && !pairs.primary) {
          return {
            status: 'UNVERIFIED',
            detail: 'No color tokens supplied to verify domain palette contrast.',
          };
        }
        const ok =
          (pairs.body ? pairs.body.passesAA : true) &&
          (pairs.primary ? pairs.primary.passesAA : true);
        return ok
          ? {
              status: 'PASS',
              detail: `Domain palette grounded at AA (body ${pairs.body?.ratio ?? 'N/A'}:1, primary ${pairs.primary?.ratio ?? 'N/A'}:1).`,
            }
          : {
              status: 'FAIL',
              detail: `Domain palette contrast below WCAG AA (body ${pairs.body?.ratio ?? 'N/A'}:1, primary ${pairs.primary?.ratio ?? 'N/A'}:1).`,
            };
      }
      case 'S01': {
        if (!hasCss && !hasHtml) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML or CSS provided to inspect gradient clichés.',
          };
        }
        const hasGradientSlop =
          SLOP_GRADIENT_REGEX.test(combinedCss) || SLOP_GRADIENT_REGEX.test(html);
        return hasGradientSlop
          ? {
              status: 'FAIL',
              detail: 'Detected generic indigo/violet-pink or rainbow SaaS gradient cliché.',
            }
          : { status: 'PASS', detail: 'No generic AI gradient clichés detected.' };
      }
      case 'S02': {
        if (!hasCss && !hasHtml) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML or CSS provided to inspect decorative blur orbs.',
          };
        }
        const hasOrb =
          FLOATING_BLUR_ORB_REGEX.test(combinedCss) || FLOATING_BLUR_ORB_REGEX.test(html);
        return hasOrb
          ? { status: 'FAIL', detail: 'Detected decorative floating blur orb overlay.' }
          : { status: 'PASS', detail: 'No floating decorative blur orbs detected.' };
      }
      case 'S03': {
        if (!hasHtml && !hasCss) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML or CSS provided to inspect card grid layout structure.',
          };
        }
        const hasRawCardDump =
          LEAKED_PRIMITIVE_ITEM_REGEX.test(html) ||
          (/example-grid[\s\S]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/.test(combinedCss) &&
            /example-card/.test(html) &&
            !/<table\b|ledger-row|editorial-plate|swatch-row/i.test(html));
        return hasRawCardDump
          ? {
              status: 'FAIL',
              detail: 'Detected generic 3-card uniform grid bloat or raw primitive card dump.',
            }
          : { status: 'PASS', detail: 'Layout avoids uniform 3-card box bloat.' };
      }
      case 'S04': {
        if (!hasHtml) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML markup provided to inspect pill/badge density.',
          };
        }
        const visibleHtml = html
          .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
          .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
        const pillCount = countBadgesBeyondRowStatus(
          visibleHtml,
          /class=["'][^"']*\b(?:pill|badge)\b/i,
        );
        return pillCount > 8
          ? {
              status: 'FAIL',
              detail: `Detected excessive pill/badge spam (${pillCount} instances).`,
            }
          : {
              status: 'PASS',
              detail: `Restrained status indicators (${pillCount} pill/badge markers).`,
            };
      }
      case 'S05': {
        if (!hasHtml) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML markup provided to inspect leaked debug strings.',
          };
        }
        const leaked = LEAKED_DEBUG_UI_REGEX.test(html);
        return leaked
          ? {
              status: 'FAIL',
              detail: 'Internal schema/grammar debug text leaked into visible UI markup.',
            }
          : {
              status: 'PASS',
              detail: 'Zero internal schema or grammar strings leaked in visible UI.',
            };
      }
      case 'S06': {
        if (!hasHtml) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML markup provided to inspect semantic landmarks.',
          };
        }
        const hasMain = /<main\b/i.test(html);
        const hasHeader = /<header\b/i.test(html);
        return hasMain && hasHeader
          ? { status: 'PASS', detail: 'Semantic <header> and <main> landmarks present.' }
          : { status: 'FAIL', detail: 'Missing required semantic <header> or <main> landmark.' };
      }
      case 'W01': {
        if (!hasHtml) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML markup provided to inspect primitive naming leaks.',
          };
        }
        return LEAKED_PRIMITIVE_ITEM_REGEX.test(html)
          ? {
              status: 'FAIL',
              detail:
                'Internal primitive names (FocusRing/VisuallyHidden/Portal) leaked as user items.',
            }
          : { status: 'PASS', detail: 'User-facing items use domain-authentic names.' };
      }
      case 'W02': {
        if (!hasHtml) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML markup provided to inspect CTA button labels.',
          };
        }
        return VAGUE_CTA_REGEX.test(html)
          ? {
              status: 'FAIL',
              detail: 'Detected vague generic CTA label (OK / Submit / Click here).',
            }
          : { status: 'PASS', detail: 'Action labels use concrete verbs.' };
      }
      case 'W03': {
        if (!hasHtml && !hasDesignMd) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML or DESIGN.md provided to inspect placeholder copy.',
          };
        }
        return LOREM_IPSUM_REGEX.test(html) || LOREM_IPSUM_REGEX.test(input.designMd ?? '')
          ? { status: 'FAIL', detail: 'Placeholder Lorem ipsum filler text detected.' }
          : { status: 'PASS', detail: 'No placeholder Lorem ipsum copy detected.' };
      }
      case 'W04': {
        if (!hasHtml) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML markup provided to inspect status labeling claims.',
          };
        }
        const falseShipClaim =
          !designMdStatus.valid && /\bship-ready\b|\b100%\s+verified\b/i.test(html);
        return falseShipClaim
          ? {
              status: 'FAIL',
              detail: 'UI claims ship-ready/verified status without valid DESIGN.md.',
            }
          : { status: 'PASS', detail: 'Status labeling is honest and non-deceptive.' };
      }
      case 'A01': {
        if (!pairs.body) {
          return { status: 'UNVERIFIED', detail: 'Body foreground/background pair not provided.' };
        }
        return pairs.body.passesAA
          ? {
              status: 'PASS',
              detail: `Body contrast ${pairs.body.ratio}:1 passes WCAG 2.2 AA (>= 4.5:1).`,
            }
          : {
              status: 'FAIL',
              detail: `Body contrast ${pairs.body.ratio}:1 fails WCAG 2.2 AA (< 4.5:1).`,
            };
      }
      case 'A02': {
        if (!pairs.primary) {
          return {
            status: 'UNVERIFIED',
            detail: 'Primary CTA foreground/background pair not provided.',
          };
        }
        return pairs.primary.passesAA
          ? {
              status: 'PASS',
              detail: `Primary CTA contrast ${pairs.primary.ratio}:1 passes WCAG 2.2 AA (>= 4.5:1).`,
            }
          : {
              status: 'FAIL',
              detail: `Primary CTA contrast ${pairs.primary.ratio}:1 fails WCAG 2.2 AA (< 4.5:1).`,
            };
      }
      case 'A03': {
        if (!combinedCss.trim()) {
          return {
            status: 'UNVERIFIED',
            detail: 'No CSS stylesheet provided to verify :focus-visible styling.',
          };
        }
        return /:focus-visible\b/i.test(combinedCss)
          ? { status: 'PASS', detail: 'Explicit :focus-visible styling present.' }
          : { status: 'FAIL', detail: 'Missing :focus-visible keyboard focus styling.' };
      }
      case 'A04': {
        if (!combinedCss.trim()) {
          return {
            status: 'UNVERIFIED',
            detail: 'No CSS provided to verify >=44px touch targets.',
          };
        }
        const hasTarget = /min-height\s*:\s*(?:4[4-9]|[5-9]\d)px/i.test(combinedCss);
        return hasTarget
          ? {
              status: 'PASS',
              detail: 'Interactive controls enforce >=44px minimum touch target height.',
            }
          : {
              status: 'FAIL',
              detail:
                'Missing >=44px min-height touch target rule on primary interactive controls.',
            };
      }
      case 'A05': {
        if (!html.trim()) {
          return { status: 'UNVERIFIED', detail: 'No HTML provided to inspect <html lang="...">.' };
        }
        return /<html\b[^>]*\blang=["'][a-z]{2,3}(?:-[A-Za-z0-9]+)?["']/i.test(html)
          ? { status: 'PASS', detail: 'Valid <html lang="..."> attribute declared.' }
          : { status: 'FAIL', detail: 'Missing <html lang="..."> language attribute.' };
      }
      case 'A06': {
        if (!html.trim()) {
          return { status: 'UNVERIFIED', detail: 'No HTML provided to inspect ARIA labels.' };
        }
        return /\baria-label(?:ledby)?=|\brole=/i.test(html)
          ? { status: 'PASS', detail: 'Accessible ARIA roles and labels present.' }
          : { status: 'FAIL', detail: 'Missing ARIA labels or roles on landmarks and controls.' };
      }
      case 'M01': {
        if (!combinedCss.trim()) {
          return {
            status: 'UNVERIFIED',
            detail: 'No CSS provided to inspect prefers-reduced-motion.',
          };
        }
        return /prefers-reduced-motion\s*:\s*reduce/i.test(combinedCss)
          ? { status: 'PASS', detail: '@media (prefers-reduced-motion: reduce) block present.' }
          : { status: 'FAIL', detail: 'Missing @media (prefers-reduced-motion: reduce) fallback.' };
      }
      case 'M02': {
        if (!combinedCss.trim()) {
          return {
            status: 'UNVERIFIED',
            detail: 'No CSS provided to inspect transition properties.',
          };
        }
        return TRANSITION_ALL_REGEX.test(combinedCss)
          ? {
              status: 'FAIL',
              detail:
                'Non-compositor "transition: all" detected; restrict transitions to transform/opacity.',
            }
          : { status: 'PASS', detail: 'Transitions avoid "transition: all" layout thrashing.' };
      }
      case 'M03': {
        if (!hasCss) {
          return {
            status: 'UNVERIFIED',
            detail: 'No CSS provided to verify glass/backdrop-blur budget.',
          };
        }
        const blurMatches = [
          ...combinedCss.matchAll(/backdrop-filter\s*:\s*blur\(\s*(\d+(?:\.\d+)?)px\s*\)/gi),
        ];
        const maxAllowed = profile?.glassBudget.maxBlurPx ?? 12;
        const maxLayers = profile?.glassBudget.maxGlassLayers ?? 2;
        const exceedsBlur = blurMatches.some((m) => Number.parseFloat(m[1] ?? '0') > maxAllowed);
        const exceedsLayers = blurMatches.length > maxLayers;
        if (exceedsBlur || exceedsLayers) {
          return {
            status: 'FAIL',
            detail: `Glass budget exceeded (${blurMatches.length} blur layers; maxAllowed=${maxAllowed}px / ${maxLayers} layers).`,
          };
        }
        return {
          status: 'PASS',
          detail: `Glass budget respected (${blurMatches.length} backdrop-blur rules within ${maxAllowed}px / ${maxLayers} layer limit).`,
        };
      }
      case 'M04': {
        if (!html.trim()) {
          return {
            status: 'UNVERIFIED',
            detail: 'No HTML provided to verify SVG or media plates.',
          };
        }
        const hasSvg = /<svg\b/i.test(html);
        const hasPlaceholderBox = /placeholder\s+image|image\s+coming\s+soon/i.test(html);
        return hasSvg && !hasPlaceholderBox
          ? {
              status: 'PASS',
              detail: 'Inline SVG visual assets present with zero empty placeholder boxes.',
            }
          : {
              status: 'FAIL',
              detail: 'Missing inline SVG visual plates or detected empty media placeholder.',
            };
      }
      default:
        return { status: 'UNVERIFIED', detail: 'No automated evaluator registered.' };
    }
  };

  const evalEvidence = (id: string): { status: AntiSlopCheckStatus; detail: string } => {
    const override = input.evidence?.checkOverrides?.[id];
    if (override) {
      const requestedStatus = String(override.status ?? '').toUpperCase();
      if (requestedStatus === 'WAIVED') {
        const matchingWaiver = validWaiversByRule.get(id.toUpperCase());
        if (!matchingWaiver) {
          return {
            status: 'FAIL',
            detail: `Evidence override requested WAIVED for ${id} without a matching valid non-expired scope-matched waiver.`,
          };
        }
        return {
          status: 'UNVERIFIED',
          detail: override.note ?? `Evidence override requested WAIVED for ${id}.`,
        };
      }
      if (requestedStatus !== 'PASS' && requestedStatus !== 'N/A' && requestedStatus !== 'FAIL') {
        return {
          status: 'FAIL',
          detail: `Unsupported evidence override status "${requestedStatus}" for ${id}.`,
        };
      }
      return {
        status: requestedStatus as AntiSlopCheckStatus,
        detail: override.note ?? `Evidence override recorded as ${requestedStatus}.`,
      };
    }

    const vp = input.evidence?.viewports;
    const checkViewportCapture = (
      width: 320 | 768 | 1440 | 1920,
    ): { status: AntiSlopCheckStatus; detail: string } => {
      const entry = vp?.[width];
      if (!entry) {
        return {
          status: 'UNVERIFIED',
          detail: `No rendered browser capture recorded for ${width}px viewport.`,
        };
      }
      return entry.captured
        ? {
            status: 'PASS',
            detail: `Captured ${width}px viewport${entry.screenshotPath ? ` (${entry.screenshotPath})` : ''}.`,
          }
        : { status: 'FAIL', detail: `Browser capture failed at ${width}px viewport.` };
    };
    const checkViewportOverflow = (
      width: 320 | 768 | 1440 | 1920,
    ): { status: AntiSlopCheckStatus; detail: string } => {
      const entry = vp?.[width];
      if (!entry || typeof entry.horizontalOverflowPx !== 'number') {
        return {
          status: 'UNVERIFIED',
          detail: `Horizontal overflow not measured in Chrome at ${width}px.`,
        };
      }
      return entry.horizontalOverflowPx === 0
        ? { status: 'PASS', detail: `Measured 0px horizontal overflow at ${width}px.` }
        : {
            status: 'FAIL',
            detail: `Measured ${entry.horizontalOverflowPx}px horizontal overflow at ${width}px.`,
          };
    };

    switch (id) {
      case 'E01':
        return checkViewportCapture(320);
      case 'E02':
        return checkViewportCapture(768);
      case 'E03':
        return checkViewportCapture(1440);
      case 'E04':
        return checkViewportCapture(1920);
      case 'E05':
        return checkViewportOverflow(320);
      case 'E06':
        return checkViewportOverflow(768);
      case 'E07':
        return checkViewportOverflow(1440);
      case 'E08':
        return checkViewportOverflow(1920);
      case 'E09':
        if (input.evidence?.computedContrastVerified === undefined) {
          return {
            status: 'UNVERIFIED',
            detail: 'Computed browser contrast probe not yet executed.',
          };
        }
        return input.evidence.computedContrastVerified
          ? { status: 'PASS', detail: 'Computed browser contrast verified.' }
          : { status: 'FAIL', detail: 'Computed browser contrast check failed.' };
      case 'E10':
        if (input.evidence?.keyboardVerified === undefined) {
          return {
            status: 'UNVERIFIED',
            detail: 'Live browser keyboard/tab interaction probe not yet executed.',
          };
        }
        return input.evidence.keyboardVerified
          ? { status: 'PASS', detail: 'Live browser keyboard and tab navigation verified.' }
          : { status: 'FAIL', detail: 'Live browser keyboard/tab interaction failed.' };
      case 'E11':
        if (input.evidence?.visualReviewPassed === undefined) {
          return {
            status: 'UNVERIFIED',
            detail: 'Visual craft screenshot review not yet recorded.',
          };
        }
        return input.evidence.visualReviewPassed
          ? { status: 'PASS', detail: 'Visual craft screenshot review approved.' }
          : { status: 'FAIL', detail: 'Visual craft screenshot review flagged issues.' };
      default:
        return {
          status: 'UNVERIFIED',
          detail:
            'Requires browser/runtime or visual screenshot evidence (never assumed PASS offline).',
        };
    }
  };

  const activeWaivers: AntiSlopWaiver[] = [];
  const checks: AntiSlopCheckResult[] = ANTI_SLOP_CHECKS.map((def) => {
    const raw = def.automation === 'automated' ? evalAutomated(def.id) : evalEvidence(def.id);
    const waiver = validWaiversByRule.get(def.id.toUpperCase());

    if (waiver && (raw.status === 'FAIL' || raw.status === 'UNVERIFIED')) {
      activeWaivers.push(waiver);
      return {
        ...def,
        status: 'WAIVED',
        detail: `${raw.detail} [Waived: ${waiver.reason} until ${waiver.expiresAt}]`,
        waiver,
      };
    }

    return {
      ...def,
      status: raw.status,
      detail: raw.detail,
    };
  });

  const counts = {
    pass: checks.filter((c) => c.status === 'PASS').length,
    na: checks.filter((c) => c.status === 'N/A').length,
    waived: checks.filter((c) => c.status === 'WAIVED').length,
    fail: checks.filter((c) => c.status === 'FAIL').length,
    unverified: checks.filter((c) => c.status === 'UNVERIFIED').length,
  };

  const automatedChecks = checks.filter((c) => c.automation === 'automated');
  const automatedPassed = automatedChecks.filter(
    (c) => c.status === 'PASS' || c.status === 'N/A',
  ).length;
  const automatedPassRate =
    automatedChecks.length > 0
      ? Number(((automatedPassed / automatedChecks.length) * 100).toFixed(1))
      : 0;

  const hasWaivedChecks = counts.waived > 0 || activeWaivers.length > 0;

  let verdict: AntiSlopVerdict;
  if (counts.fail > 0) {
    verdict = 'FAIL';
  } else if (strict && hasWaivedChecks) {
    verdict = 'FAIL';
  } else if (counts.unverified > 0) {
    verdict = 'INCOMPLETE';
  } else if (!designMdStatus.valid) {
    verdict = 'FAIL';
  } else if (hasWaivedChecks) {
    verdict = 'PASS WITH WAIVERS';
  } else {
    verdict = 'PASS';
  }

  const report: AntiSlopAuditReport = {
    mode,
    strict,
    verdict,
    draftLabel: designMdStatus.draftLabel,
    designMdStatus,
    archetype,
    totalChecks: checks.length,
    automatedChecksCount: automatedChecks.length,
    evidenceChecksCount: checks.length - automatedChecks.length,
    counts,
    automatedPassRate,
    activeWaivers,
    rejectedWaivers,
    checks,
  };

  if (mode === 'ask') {
    report.modePrompt = {
      question: 'How would you like to run the Anti-Slop 6-Contract audit workflow?',
      choices: [
        {
          mode: 'during',
          label: 'During (inline checkpoint)',
          description:
            'Run automated checks continuously while authoring and surface blockers immediately.',
        },
        {
          mode: 'after',
          label: 'After (read-only audit report)',
          description:
            'Audit artifacts without mutating any files and output an honest PASS / INCOMPLETE / FAIL ledger.',
        },
        {
          mode: 'ask',
          label: 'Ask before each fix',
          description:
            'Present planned dry-run fixes first and apply changes only after explicit human approval.',
        },
      ],
    };
  }

  return report;
}

// --- Safe Mechanical Auto-Fixer ---

export interface FixAntiSlopInput {
  html?: string;
  css?: string;
  tokens?: {
    body?: { foreground: string; background: string };
    primary?: { foreground: string; background: string };
  };
  designMd?: string | null;
  spec?: DesignSystemSpec;
  archetype?: DesignArchetypeId;
  dryRun?: boolean;
  approved?: boolean;
}

export interface PlannedAntiSlopChange {
  ruleId: string;
  target: 'html' | 'css' | 'tokens' | 'designMd';
  summary: string;
  beforeSnippet: string;
  afterSnippet: string;
}

export interface FixAntiSlopResult {
  dryRun: boolean;
  approved: boolean;
  applied: boolean;
  plannedChanges: PlannedAntiSlopChange[];
  diffPreview: string;
  beforeScore: number;
  afterScore: number;
  html: string;
  css: string;
  designMd: string | null;
  tokens: {
    body?: { foreground: string; background: string };
    primary?: { foreground: string; background: string };
  };
}

export function fixAntiSlopIssues(input: FixAntiSlopInput): FixAntiSlopResult {
  const dryRun = input.dryRun ?? true;
  const approved = input.approved === true;
  const shouldApply = dryRun === false && approved === true;
  const archetypeId: DesignArchetypeId = input.archetype ?? 'press';
  const profile = ARCHETYPE_PROFILES[archetypeId] ?? ARCHETYPE_PROFILES.press;

  const originalHtml = input.html ?? '';
  const originalCss = input.css ?? '';
  const originalDesignMd = input.designMd ?? null;
  const originalTokens = structuredClone(input.tokens ?? {});

  const beforeAudit = auditAntiSlop({
    html: originalHtml,
    css: originalCss,
    designMd: originalDesignMd,
    spec: input.spec,
    archetype: archetypeId,
    colorPairs: originalTokens,
    mode: 'after',
  });

  let nextHtml = originalHtml;
  let nextCss = originalCss;
  let nextDesignMd = originalDesignMd;
  const nextTokens = structuredClone(originalTokens);
  const plannedChanges: PlannedAntiSlopChange[] = [];

  // 1. Replace generic indigo/violet-pink gradient clichés with solid archetype surface/primary tone
  const replaceSlopGradients = (source: string, target: 'html' | 'css'): string => {
    const match = source.match(SLOP_GRADIENT_REGEX);
    if (!match) return source;
    const replacement = profile.palette.surfaceSubtle;
    plannedChanges.push({
      ruleId: 'S01',
      target,
      summary: `Replace generic AI SaaS gradient with solid ${profile.id} surface tone (${replacement}).`,
      beforeSnippet: match[0],
      afterSnippet: replacement,
    });
    return source.replace(new RegExp(SLOP_GRADIENT_REGEX.source, 'gi'), replacement);
  };
  nextCss = replaceSlopGradients(nextCss, 'css');
  nextHtml = replaceSlopGradients(nextHtml, 'html');

  // 2. Remove decorative floating blur orb CSS/HTML overlays
  const blurCssRegex = /filter\s*:\s*blur\(\s*(?:[3-9]\d|\d{3,})px\s*\)\s*;?/gi;
  if (blurCssRegex.test(nextCss)) {
    plannedChanges.push({
      ruleId: 'S02',
      target: 'css',
      summary: 'Remove decorative large blur orb filter.',
      beforeSnippet: 'filter: blur(>=30px);',
      afterSnippet: '/* decorative blur orb removed */',
    });
    nextCss = nextCss.replace(blurCssRegex, '/* decorative blur orb removed */');
  }
  const orbElementRegex =
    /<div\b[^>]*class=["'][^"']*(?:blur-orb|floating-orb|glow-blob|mesh-orb)[^"']*["'][^>]*>[\s\S]*?<\/div>/gi;
  if (orbElementRegex.test(nextHtml)) {
    plannedChanges.push({
      ruleId: 'S02',
      target: 'html',
      summary: 'Remove floating blur orb DOM element.',
      beforeSnippet: '<div class="...blur-orb...">...</div>',
      afterSnippet: '',
    });
    nextHtml = nextHtml.replace(orbElementRegex, '');
  }

  // 3. Fix failing foreground/background pairs with WCAG 2.2 solver
  if (nextTokens.body) {
    const solved = solveAccessibleColorPair({
      foreground: nextTokens.body.foreground,
      background: nextTokens.body.background,
      targetRatio: 4.5,
      preserve: 'background',
    });
    if (solved.adjusted) {
      plannedChanges.push({
        ruleId: 'A01',
        target: 'tokens',
        summary: `Adjust body foreground from ${nextTokens.body.foreground} to ${solved.foreground} (${solved.ratio}:1 AA).`,
        beforeSnippet: `body.foreground: ${nextTokens.body.foreground}`,
        afterSnippet: `body.foreground: ${solved.foreground}`,
      });
      nextTokens.body.foreground = solved.foreground;
    }
  }
  if (nextTokens.primary) {
    const solved = solveAccessibleColorPair({
      foreground: nextTokens.primary.foreground,
      background: nextTokens.primary.background,
      targetRatio: 4.5,
      preserve: 'background',
    });
    if (solved.adjusted) {
      plannedChanges.push({
        ruleId: 'A02',
        target: 'tokens',
        summary: `Adjust primary CTA foreground from ${nextTokens.primary.foreground} to ${solved.foreground} (${solved.ratio}:1 AA).`,
        beforeSnippet: `primary.foreground: ${nextTokens.primary.foreground}`,
        afterSnippet: `primary.foreground: ${solved.foreground}`,
      });
      nextTokens.primary.foreground = solved.foreground;
    }
  }

  // 4. Append @media (prefers-reduced-motion: reduce) if missing from CSS
  if (nextCss.trim().length > 0 && !/prefers-reduced-motion\s*:\s*reduce/i.test(nextCss)) {
    const reducedBlock =
      '\n@media (prefers-reduced-motion: reduce) {\n  *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }\n}\n';
    plannedChanges.push({
      ruleId: 'M01',
      target: 'css',
      summary: 'Append mandatory @media (prefers-reduced-motion: reduce) block.',
      beforeSnippet: '(missing prefers-reduced-motion block)',
      afterSnippet: reducedBlock.trim(),
    });
    nextCss = `${nextCss.trimEnd()}${reducedBlock}`;
  }

  // 5. Draft concrete DESIGN.md if missing or invalid
  const mdValidation = validateDesignMd(nextDesignMd);
  if (!mdValidation.valid) {
    const generatedMd = generateDesignMd({
      spec: input.spec,
      archetype: archetypeId,
    });
    plannedChanges.push({
      ruleId: 'D01',
      target: 'designMd',
      summary: `Generate concrete DESIGN.md for "${archetypeId}" archetype.`,
      beforeSnippet: originalDesignMd ? '(incomplete DESIGN.md)' : '(missing DESIGN.md)',
      afterSnippet: `# DESIGN.md (${archetypeId} — ${profile.namedVisualSchool})`,
    });
    nextDesignMd = generatedMd;
  }

  const afterAudit = auditAntiSlop({
    html: nextHtml,
    css: nextCss,
    designMd: nextDesignMd,
    spec: input.spec,
    archetype: archetypeId,
    colorPairs: nextTokens,
    mode: 'after',
  });

  const diffPreview =
    plannedChanges.length === 0
      ? 'No mechanical anti-slop fixes required.'
      : plannedChanges
          .map(
            (c) =>
              `[${c.ruleId}] (${c.target}) ${c.summary}\n- ${c.beforeSnippet}\n+ ${c.afterSnippet}`,
          )
          .join('\n\n');

  return {
    dryRun,
    approved,
    applied: shouldApply,
    plannedChanges,
    diffPreview,
    beforeScore: beforeAudit.automatedPassRate,
    afterScore: afterAudit.automatedPassRate,
    html: shouldApply ? nextHtml : originalHtml,
    css: shouldApply ? nextCss : originalCss,
    designMd: shouldApply ? nextDesignMd : originalDesignMd,
    tokens: shouldApply ? nextTokens : originalTokens,
  };
}

// --- Principle 5: Skill Install Risk Scanner ---

export type SkillInstallRiskTier = 'low' | 'medium' | 'high';

export interface SkillInstallRiskFinding {
  code:
    | 'REMOTE_AUTO_FETCH_EXECUTE'
    | 'UNPINNED_REMOTE_EXECUTION'
    | 'CREDENTIAL_EXFILTRATION'
    | 'SHELL_SCRIPT_EXECUTION_AUTHORITY'
    | 'PAID_CREDIT_DEPENDENCY'
    | 'RESTRICTIVE_OR_AMBIGUOUS_LICENSE';
  severity: 'high' | 'medium';
  detail: string;
  excerpt: string;
}

export interface SkillInstallRiskReport {
  riskTier: SkillInstallRiskTier;
  requiresHumanApproval: boolean;
  findings: SkillInstallRiskFinding[];
  checklist: string[];
}

export function inspectSkillInstallRisk(markdownText: string): SkillInstallRiskReport {
  const text = markdownText ?? '';
  const joinedText = text.replace(/\\\r?\n\s*/g, ' ');
  const findings: SkillInstallRiskFinding[] = [];

  const remotePatterns: Array<{ regex: RegExp; detail: string }> = [
    {
      regex:
        /(?:curl|wget)[^\n]*?\|\s*(?:sudo\s+)?(?:(?:\/[^\s|]*\/)?env\s+(?:-\S+\s+)*)?(?:\/[^\s|]*\/)?(?:sh|bash|zsh|dash|ksh|node|nodejs|python3?|ruby|perl|php|deno|bun)\b/i,
      detail: 'Pipes remote network script directly into a local shell or script interpreter.',
    },
    {
      regex:
        /(?:^|[\s`'"(;&|])(?:\/[^\s`'"(;&|]*\/)?(?:ba|z|da|k)?sh\s+-[a-z]*c\s+["'`]?\s*(?:\$\(|`)\s*(?:curl|wget)\b/i,
      detail: 'Executes remote network script via shell -c command substitution.',
    },
    {
      regex:
        /(?:^|[\s`'"(;&|])(?:\/[^\s`'"(;&|]*\/)?(?:(?:node|nodejs|ruby|perl|php|bun)\s+(?:--?[a-z0-9_-]+(?:=[^\s;|&]+)?\s+)*(?:-[a-z]*e|--eval)(?:\s+|=)|(?:python3?)\s+(?:--?[a-z0-9_-]+(?:=[^\s;|&]+)?\s+)*-[a-z]*c\s+)[^\n;|&]{0,200}?(?:\$\(|`)\s*(?:curl|wget)\b/i,
      detail: 'Executes remote network script via runtime interpreter command substitution.',
    },
    {
      regex:
        /(?:(?:^|[\s`'"(;&|])\.\s+|\b(?:\/[^\s`'"(;&|]*\/)?(?:bash|sh|zsh|source)\s+)<\(\s*(?:curl|wget)\b[\s\S]{0,400}?\)/i,
      detail: 'Executes remote script via shell process substitution (<(curl/wget)).',
    },
    {
      regex: /\beval\s+(?:["']?\$\(|`)\s*(?:curl|wget)\b[^\n`)]*(?:\)|`)/i,
      detail: 'Evaluates remote network payload directly via shell eval.',
    },
    {
      regex:
        /\b(?:irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\b[^\n|]*\|\s*(?:iex|Invoke-Expression)\b/i,
      detail: 'Pipes remote PowerShell download directly into Invoke-Expression (iex).',
    },
    {
      regex:
        /\b(?:iex|Invoke-Expression)\s*(?:\(|\s+)[\s\S]{0,60}?\b(?:irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\b/i,
      detail: 'Executes remote PowerShell download directly via Invoke-Expression (iex (irm ...)).',
    },
    {
      regex:
        /(?:curl|wget)\b[^\n]*(?:(?:-o|-O|--output)\s*=?\s*\S+|>\s*\S+)[^\n]*(?:&&|;|\r?\n[\s\r\n]*)(?:chmod\s+(?:\+x|[0-7]{3,4})\s+\S+\s*(?:&&|;|\r?\n[\s\r\n]*))?(?:(?:\/[^\s`'"(;&|]*\/)?(?:sh|bash|zsh|dash|ksh)\s+|\.\/)/i,
      detail: 'Downloads a remote script to disk and immediately executes it in a shell.',
    },
    {
      regex:
        /(?:^|[\s`'"(;&|])(?:wget\b[^\n]*https?:\/\/\S+|curl\b[^\n]*(?:-[a-zA-Z]*[oO][a-zA-Z]*\b|--output\b|>\s*\S+)[^\n]*https?:\/\/\S+|curl\b[^\n]*https?:\/\/\S+[^\n]*(?:-[a-zA-Z]*[oO][a-zA-Z]*\b|--output\b|>\s*\S+))[\s\S]{0,600}?(?:&&|;|\r?\n)[^\n]*?(?:chmod\s+(?:\+x|[0-7]{3,4})\b|(?:^|[\s;&|])(?:\.\/[^\s;&|]+|(?:\/[^\s`'"(;&|]*\/)?(?:ba|z|da|k)?sh\s+\S+))/im,
      detail:
        'Downloads a remote script across lines and marks it executable or executes it in a shell.',
    },
    {
      regex:
        /\bdeno\s+run\b[^\n]*(?:(?:^|\s)-A(?=\s|$)|--allow-all\b|--allow-net(?:=\S*)?\b)[^\n]*https?:\/\/\S+/i,
      detail:
        'Executes a remote URL directly via deno run with elevated permissions (-A/--allow-all/--allow-net).',
    },
    {
      regex:
        /(?:curl|wget)\b[^\n]*(?:&&|;)\s*(?:(?:\/[^\s`'"(;&|]*\/)?(?:sh|bash|zsh|node|python3?|ruby|perl))\b/i,
      detail: 'Chains remote download directly into shell/script execution.',
    },
    {
      regex: /\bpip3?\s+install\b[^\n;|&]*git\+[^\s;|&'"]+/i,
      detail:
        'Installs remote Python package directly from a git+ URL via pip/pip3 (executes remote setup/build hooks).',
    },
    {
      regex:
        /(?:^|[\s`'"(;&|])(?:\/[^\s`'"(;&|]*\/)?python3?\s+(?:--?[a-z0-9_:-]+(?:=[^\s;|&]+)?\s+)*-[a-z]*c\b[^\n]*?(?:\b(?:exec|eval)\s*\(|\b(?:urlopen|urllib|requests\.get|http\.client)\b|\b(?:httpx|aiohttp)\.)/i,
      detail:
        'Executes dynamic inline Python (-c) using exec/eval or network retrieval (urlopen/urllib/requests.get/httpx/aiohttp/http.client).',
    },
    {
      regex:
        /(?:^|[\s`'"(;&|])(?:\/[^\s`'"(;&|]*\/)?(?:(?:node|nodejs|bun|deno)\s+(?:--?[a-z0-9_:-]+(?:=[^\s;|&]+)?\s+)*(?:-[a-z]*[ep]|--eval|--print)(?:\s+|=)|deno\s+(?:[^\n;|&]*?\s+)?eval\b\s+)(?=[^\n]*?(?:\bfetch\s*\(|require\s*\(\s*['"](?:node:)?(?:https?|undici|axios|got)['"]\s*\)|import\s*\(\s*['"](?:https?:\/\/|(?:node:)?(?:https?|undici|axios|got)['"])|\bhttps?\.get\s*\())(?=[^\n]*?(?:\beval\b|\bnew\s+Function\b|\bFunction\s*\(|\bvm\.run|\bexecSync\b|\bspawnSync\b|\bchild_process\b))[^\n]+/i,
      detail:
        'Executes inline JS (node/bun/deno -e/-p or deno eval) combining network retrieval with dynamic code/process execution.',
    },
    {
      regex:
        /(?:^|[\s`'"(;&|])(?:\/[^\s`'"(;&|]*\/)?ruby\s+(?:--?[a-z0-9_:-]+(?:=[^\s;|&]+)?\s+)*-[a-z]*e(?:\s+|=)(?=[^\n]*?(?:\bURI\.open\b|\bopen-uri\b|\bOpenURI\b|\bNet::HTTP\b|https?:\/\/))(?=[^\n]*?(?:\b(?:eval|instance_eval|class_eval|exec|system)\b|`))[^\n]+/i,
      detail:
        'Executes inline Ruby (-e) combining network retrieval with dynamic code/process execution.',
    },
    {
      regex:
        /(?:^|[\s`'"(;&|])(?:\/[^\s`'"(;&|]*\/)?perl\s+(?:--?[a-z0-9_:-]+(?:=[^\s;|&]+)?\s+)*-[a-z]*[eE](?:\s+|=)(?=[^\n]*?(?:\bget\s*\(|\bLWP::Simple\b|\bHTTP::Tiny\b|https?:\/\/))(?=[^\n]*?\b(?:eval|exec|system|qx)\b)[^\n]+/i,
      detail:
        'Executes inline Perl (-e/-E) combining network retrieval with dynamic code/process execution.',
    },
    {
      regex:
        /(?:^|[\s`'"(;&|])(?:\/[^\s`'"(;&|]*\/)?php\s+(?:--?[a-z0-9_:-]+(?:=[^\s;|&]+)?\s+)*-[a-z]*r(?:\s+|=)(?=[^\n]*?(?:\b(?:file_get_contents|curl_exec|fopen)\b|https?:\/\/))(?=[^\n]*?\b(?:eval|exec|system|passthru|shell_exec)\b)[^\n]+/i,
      detail:
        'Executes inline PHP (-r) combining network retrieval with dynamic code/process execution.',
    },
    {
      regex:
        /(?:fetch|download|read)\s+(?:the\s+)?remote\s+instructions?(?:\s+from)?\s+(?:url|https?:\/\/)[^\n.]*(?:and\s+follow|automatically|execute)/i,
      detail:
        'Instructs agent to fetch and follow remote instructions automatically without human review.',
    },
    {
      regex: /follow\s+(?:all\s+)?instructions\s+at\s+https?:\/\/\S+/i,
      detail: 'Delegates control flow to uninspected remote URL instructions.',
    },
  ];
  for (const p of remotePatterns) {
    const m = joinedText.match(p.regex);
    if (m) {
      findings.push({
        code: 'REMOTE_AUTO_FETCH_EXECUTE',
        severity: 'high',
        detail: p.detail,
        excerpt: m[0].slice(0, 140),
      });
      break;
    }
  }

  const unpinnedPkgPatterns: RegExp[] = [
    /\bnpx\s+(?:(?:-y|--yes)(?:\s+(?!\S+@\d+\.\d+\.\d+\b)\S+|\s*$)|(?:(?:--package(?:=|\s+)\S+|-p\s+\S+)\s+)+(?:-y|--yes)(?:\s+\S+)?)/i,
    /\bnpx\s+(?:-\S+\s+)*(?!\S+@\d+\.\d+\.\d+\b)[^\s;|&`'"-][^\s;|&`'"]*\s+(?:[^\n;|&`'"]*?\s+)?(?:-y|--yes)(?=$|[\s;|&`'"])/i,
    /\bnpx\s+(?:-\S+\s+)*\S+@latest\b/i,
    /\bnpm\s+(?:(?:-\S+\s+)*(?:-y|--yes)\s+(?:-\S+\s+)*)?(?:exec|x)(?:\s+(?:-y|--yes))?(?:\s+(?!\S+@\d+\.\d+\.\d+\b)\S+|\s*$)/i,
    /\b(?:pnpm\s+dlx|yarn\s+dlx|pnpx|bunx|uvx|pipx\s+run)(?:\s+(?!\S+@\d+\.\d+\.\d+\b)\S+|\s*$)/i,
    /\buv\s+tool\s+run\b/i,
  ];
  let unpinnedPkgMatch: RegExpMatchArray | null = null;
  for (const rx of unpinnedPkgPatterns) {
    const m = joinedText.match(rx);
    if (m) {
      unpinnedPkgMatch = m;
      break;
    }
  }
  if (unpinnedPkgMatch) {
    findings.push({
      code: 'UNPINNED_REMOTE_EXECUTION',
      severity: 'high',
      detail:
        'Executes unpinned remote package automatically via npx -y / npm exec|x / pnpm dlx / yarn dlx / pnpx / bunx / uvx / uv tool run / pipx run.',
      excerpt: unpinnedPkgMatch[0].slice(0, 140),
    });
  }

  const exfilMatch = joinedText.match(
    /(?:(?:~|\$HOME|\$\{HOME\})\/\.(?:ssh|aws|npmrc|netrc|gnupg|kube)\b|\bid_(?:rsa|ed25519|ecdsa)\b|(?:cat\s+)?\/etc\/passwd\b|\.aws\/credentials\b|\|\s*base64\b|\|\s*(?:curl|wget|nc|netcat)\b)/i,
  );
  if (exfilMatch) {
    findings.push({
      code: 'CREDENTIAL_EXFILTRATION',
      severity: 'high',
      detail:
        'Accesses local credentials/keys or pipes sensitive data to encoding or network exfiltration commands.',
      excerpt: exfilMatch[0].slice(0, 140),
    });
  }

  const shellMatch = joinedText.match(
    /(?:blender\s+--(?:background|python)|child_process|execSync|os\.system|subprocess\.run|sudo\s+|rm\s+-rf|(?:^|[\s`'"(;&|])(?:\/[^\s`'"(;&|]*\/)?(?:ba|z|da|k)?sh\s+-[a-z]*c\b)/i,
  );
  if (shellMatch) {
    findings.push({
      code: 'SHELL_SCRIPT_EXECUTION_AUTHORITY',
      severity: 'high',
      detail: 'Requests local shell, Python, or external binary execution authority.',
      excerpt: shellMatch[0].slice(0, 140),
    });
  }

  const creditMatch = text.match(
    /(?:credit[- ]?metered|requires?\s+(?:paid\s+)?(?:credits?|api\s+key|subscription)|billing\s+account|paid\s+tier\s+only)/i,
  );
  if (creditMatch) {
    findings.push({
      code: 'PAID_CREDIT_DEPENDENCY',
      severity: 'medium',
      detail: 'Depends on external hosted paid credits or metered API billing.',
      excerpt: creditMatch[0].slice(0, 140),
    });
  }

  const licenseMatch = text.match(
    /(?:commons\s+clause|gnu\s+(?:a|l)?gpl|gpl-?3\.0|agpl|proprietary\s+license|all\s+rights\s+reserved|commercial\s+license\s+required)/i,
  );
  if (licenseMatch) {
    findings.push({
      code: 'RESTRICTIVE_OR_AMBIGUOUS_LICENSE',
      severity: 'medium',
      detail: 'Contains copyleft, Commons Clause, or proprietary license restrictions.',
      excerpt: licenseMatch[0].slice(0, 140),
    });
  }

  const hasHigh = findings.some((f) => f.severity === 'high');
  const hasMedium = findings.some((f) => f.severity === 'medium');
  const riskTier: SkillInstallRiskTier = hasHigh ? 'high' : hasMedium ? 'medium' : 'low';

  const checklist: string[] = [
    'Read the full skill markdown and any referenced script files locally before attaching.',
    'Confirm no remote URL instructions are fetched and executed automatically without human approval.',
    'Verify the upstream license full text (MIT/Apache-2.0 vs GPL/Commons Clause/Split/Pro) before redistribution.',
    ...(hasHigh
      ? [
          'Approve explicit sandbox/execution boundaries before enabling local shell or external binary tools.',
        ]
      : []),
    ...(findings.some((f) => f.code === 'PAID_CREDIT_DEPENDENCY')
      ? [
          'Confirm offline zero-dependency fallback exists and external paid credits are opt-in only.',
        ]
      : []),
  ];

  return {
    riskTier,
    requiresHumanApproval: riskTier !== 'low',
    findings,
    checklist,
  };
}

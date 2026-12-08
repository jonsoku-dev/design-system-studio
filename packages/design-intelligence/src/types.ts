import type {
  DesignSystemDimensions,
  DesignSystemSpec,
  KnowledgeCatalog,
  KnowledgeVisibility,
} from '@dss/core-graph';

export type LocaleCode = 'ko-KR' | 'ja-JP' | 'en-US' | (string & {});

export type DomainKind =
  | 'fintech'
  | 'beauty-commerce'
  | 'commerce'
  | 'b2b-saas'
  | 'game'
  | 'hospitality'
  | 'healthcare'
  | 'content-media'
  | 'developer-tools'
  | 'universal'
  | (string & {});

export type ComponentScale =
  | 'starter'
  | 'standard'
  | 'professional'
  | 'enterprise'
  | 'adaptive';

export interface ExistingBrandInput {
  name: string;
  philosophy?: string;
  story?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  logoSvg?: string;
  symbolSvg?: string;
  toneOfVoice?: string;
  principles?: string[];
}

export interface ProjectBrief {
  projectId: string;
  name?: string;
  prompt: string;
  domain: DomainKind;
  locale: LocaleCode;
  targetAudience?: string;
  platforms?: string[];
  accessibilityTarget?: 'WCAG-AA' | 'WCAG-AAA' | string;
  densityPreference?: 'airy' | 'balanced' | 'dense';
  dimensions?: DesignSystemDimensions;
  styleIds?: string[];
  typePresetIds?: string[];
  constraints?: string[];
  existingBrand?: ExistingBrandInput;
  brandFamilyId?: string;
  organizationId?: string;
  visibility?: KnowledgeVisibility;
}

export interface ContrastCheckResult {
  ratio: number;
  passesAA: boolean;
  passesAALarge: boolean;
  passesAAA: boolean;
}

export function slugify(value: string): string {
  const source = value.normalize('NFC').trim();
  const normalized = source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const slug = normalized.length > 0 ? normalized : 'system';
  // Korean, Japanese and accented letters are dropped above, so a hash keeps those names distinct.
  return /(?![\x00-\x7F])[\p{L}\p{N}]/u.test(source)
    ? `${slug}-${deterministicHash(source.toLowerCase()).toString(36)}`
    : slug;
}

export function deterministicHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function parseHexColor(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = parseInt(cleaned.charAt(0) + cleaned.charAt(0), 16);
    const g = parseInt(cleaned.charAt(1) + cleaned.charAt(1), 16);
    const b = parseInt(cleaned.charAt(2) + cleaned.charAt(2), 16);
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    return { r, g, b };
  }
  return null;
}

export function relativeLuminance(hex: string): number | null {
  const rgb = parseHexColor(hex);
  if (!rgb) return null;
  const toLinear = (channel: number): number => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

export function calculateRawContrastRatio(hexA: string, hexB: string): number | null {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  if (lumA === null || lumB === null) return null;
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function calculateContrastRatio(hexA: string, hexB: string): ContrastCheckResult | null {
  const rawRatio = calculateRawContrastRatio(hexA, hexB);
  if (rawRatio === null) return null;
  const ratio = Number(rawRatio.toFixed(2));
  return {
    ratio,
    passesAA: rawRatio >= 4.5,
    passesAALarge: rawRatio >= 3.0,
    passesAAA: rawRatio >= 7.0,
  };
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createEmptyKnowledgeCatalog(version = '1.0.0'): KnowledgeCatalog {
  return {
    version,
    generatedAt: new Date().toISOString(),
    sources: [],
    patterns: [],
    antiPatterns: [],
    decisions: [],
  };
}

export function getTokenStringValue(spec: DesignSystemSpec, tokenName: string): string | undefined {
  const entry = spec.tokens.find((t) => t.name === tokenName || t.id === tokenName);
  if (!entry) return undefined;
  return typeof entry.value === 'string' || typeof entry.value === 'number'
    ? String(entry.value)
    : undefined;
}

import type { TokenEntry } from '@dss/core-graph';
import type { LocaleCode } from './types.js';

export type ExistingDesignSourceKind = 'code' | 'url' | 'figma' | 'image' | 'observed';

// 'heading' marks a font family that only headings use, so it can become the display font.
export type ObservedRole = 'background' | 'text' | 'heading' | 'border' | 'fill' | 'unknown';

export interface Observed<V extends string | number> {
  value: V;
  count: number;
  roles: ObservedRole[];
  // CSS custom property, Figma style or variable names that held this value.
  names: string[];
  origins: string[];
}

export interface ObservedComponent {
  name: string;
  variants: Record<string, string[]>;
  origins: string[];
}

export interface DesignObservations {
  // Uppercase #RRGGBB.
  colors: Observed<string>[];
  // First family of each font stack, without quotes.
  fontFamilies: Observed<string>[];
  fontSizes: Observed<number>[];
  // Pixels. Pill radii (>= 999px) are recorded as 9999.
  radii: Observed<number>[];
  spacings: Observed<number>[];
  shadows: Observed<string>[];
  components: ObservedComponent[];
  // Characters of visible text, used to guess the locale.
  scripts: { hangul: number; kana: number; latin: number };
  sources: Array<{ kind: ExistingDesignSourceKind; origin: string; note?: string }>;
}

export interface AdoptedTokenMapping {
  token: string;
  value: string;
  from: Array<{ value: string; count: number }>;
  reason: string;
}

export interface AdoptedFoundation {
  // Only token names that generateDesignSystemBundle reads as overrides.
  tokenOverrides: TokenEntry[];
  mapping: AdoptedTokenMapping[];
  components: Array<ObservedComponent & { generatedAs: string | null }>;
  // What the sources did not show, so the chosen direction fills it.
  unresolved: string[];
  locale?: LocaleCode;
  sources: DesignObservations['sources'];
}

type ObservedKey = 'colors' | 'fontFamilies' | 'fontSizes' | 'radii' | 'spacings' | 'shadows';

export function emptyObservations(): DesignObservations {
  return {
    colors: [],
    fontFamilies: [],
    fontSizes: [],
    radii: [],
    spacings: [],
    shadows: [],
    components: [],
    scripts: { hangul: 0, kana: 0, latin: 0 },
    sources: [],
  };
}

export function observe<K extends ObservedKey>(
  observations: DesignObservations,
  key: K,
  value: DesignObservations[K][number]['value'],
  origin: string,
  options: { role?: ObservedRole; name?: string; count?: number } = {},
): void {
  const list = observations[key] as Observed<typeof value>[];
  let entry = list.find((item) => item.value === value);
  if (!entry) {
    entry = { value, count: 0, roles: [], names: [], origins: [] };
    list.push(entry);
  }
  entry.count += options.count ?? 1;
  if (options.role && !entry.roles.includes(options.role)) entry.roles.push(options.role);
  if (options.name && !entry.names.includes(options.name)) entry.names.push(options.name);
  if (!entry.origins.includes(origin)) entry.origins.push(origin);
}

export function observeComponent(
  observations: DesignObservations,
  name: string,
  variants: Record<string, string[]>,
  origin: string,
): void {
  let entry = observations.components.find((item) => item.name === name);
  if (!entry) {
    entry = { name, variants: {}, origins: [] };
    observations.components.push(entry);
  }
  for (const [prop, values] of Object.entries(variants)) {
    entry.variants[prop] = [...new Set([...(entry.variants[prop] ?? []), ...values])];
  }
  if (!entry.origins.includes(origin)) entry.origins.push(origin);
}

export function mergeObservations(...all: DesignObservations[]): DesignObservations {
  const merged = emptyObservations();
  for (const item of all) {
    for (const key of [
      'colors',
      'fontFamilies',
      'fontSizes',
      'radii',
      'spacings',
      'shadows',
    ] as const) {
      for (const entry of item[key] as Observed<string | number>[]) {
        for (const origin of entry.origins) {
          observe(merged, key, entry.value as never, origin, { count: 0 });
        }
        const target = (merged[key] as Observed<string | number>[]).find(
          (candidate) => candidate.value === entry.value,
        )!;
        target.count += entry.count;
        target.roles = [...new Set([...target.roles, ...entry.roles])];
        target.names = [...new Set([...target.names, ...entry.names])];
      }
    }
    for (const component of item.components) {
      for (const origin of component.origins) {
        observeComponent(merged, component.name, component.variants, origin);
      }
    }
    merged.scripts.hangul += item.scripts.hangul;
    merged.scripts.kana += item.scripts.kana;
    merged.scripts.latin += item.scripts.latin;
    merged.sources.push(...item.sources);
  }
  return merged;
}

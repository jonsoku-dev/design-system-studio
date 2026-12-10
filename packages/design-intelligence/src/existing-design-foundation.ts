import type { TokenCategory, TokenEntry } from '@dss/core-graph';
import type {
  AdoptedFoundation,
  AdoptedTokenMapping,
  DesignObservations,
  Observed,
  ObservedRole,
} from './existing-design.js';
import { parseHexColor } from './types.js';

const MERGE_DELTA_E = 4;
const DISTINCT_HUE_DELTA_E = 20;
const SATURATED_CHROMA = 25;
const GRAY_CHROMA = 12;
// Sites write pills as 100px or 50px as well as 9999px; no card or button scale step is that round.
const PILL_LIKE_RADIUS = 48;

const COMPONENT_ALIASES: Record<string, string> = {
  btn: 'button',
  modal: 'dialog',
  tag: 'badge',
  chip: 'badge',
  textfield: 'input',
  textinput: 'input',
  dropdown: 'select',
  toggle: 'switch',
};

// Names that say a color plays a role even when no rule used it with that property.
const ROLE_NAMES: Partial<Record<ObservedRole, RegExp>> = {
  text: /ink|text|foreground|\bfg\b|-fg\b/i,
  background: /surface|background|\bbg\b|-bg\b|canvas|page/i,
};
const BRAND_NAME = /brand|primary/i;

interface ColorGroup {
  value: string;
  count: number;
  roles: ObservedRole[];
  names: string[];
  from: Array<{ value: string; count: number }>;
  lab: [number, number, number];
  chroma: number;
}

function toLab(hex: string): [number, number, number] {
  const rgb = parseHexColor(hex) ?? { r: 0, g: 0, b: 0 };
  const linear = [rgb.r, rgb.g, rgb.b].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const [r, g, b] = linear;
  const xyz = [
    (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047,
    r * 0.2126 + g * 0.7152 + b * 0.0722,
    (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883,
  ].map((t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)) as [number, number, number];
  return [116 * xyz[1] - 16, 500 * (xyz[0] - xyz[1]), 200 * (xyz[1] - xyz[2])];
}

function deltaE(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function groupColors(colors: readonly Observed<string>[]): ColorGroup[] {
  const groups: ColorGroup[] = [];
  for (const color of [...colors].sort((a, b) => b.count - a.count)) {
    const lab = toLab(color.value);
    const group = groups.find((candidate) => deltaE(candidate.lab, lab) < MERGE_DELTA_E);
    if (group) {
      group.count += color.count;
      group.roles = [...new Set([...group.roles, ...color.roles])];
      group.names = [...new Set([...group.names, ...color.names])];
      group.from.push({ value: color.value, count: color.count });
      continue;
    }
    groups.push({
      value: color.value,
      count: color.count,
      roles: [...color.roles],
      names: [...color.names],
      from: [{ value: color.value, count: color.count }],
      lab,
      chroma: Math.hypot(lab[1], lab[2]),
    });
  }
  return groups;
}

function plays(group: ColorGroup, role: ObservedRole): boolean {
  const named = ROLE_NAMES[role];
  return group.roles.includes(role) || (!!named && group.names.some((name) => named.test(name)));
}

function mostUsed<T extends { count: number }>(items: readonly T[]): T | undefined {
  return items.reduce<T | undefined>(
    (best, item) => (!best || item.count > best.count ? item : best),
    undefined,
  );
}

function category(token: string): TokenCategory {
  if (token.startsWith('color.')) return 'color';
  if (token.startsWith('radius.')) return 'radius';
  if (token.startsWith('space.')) return 'spacing';
  return 'typography';
}

// Family names come from untrusted pages and files and end up inside a CSS string.
function safeFamily(family: string): string {
  return family
    .replace(/[^\p{L}\p{N} _.-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function fontStack(family: string, generic: string): string {
  return `"${safeFamily(family)}", ${generic}`;
}

function generatedName(name: string, generated: readonly string[]): string | null {
  const key = name.toLowerCase();
  const wanted = [key, COMPONENT_ALIASES[key]];
  return generated.find((candidate) => wanted.includes(candidate.toLowerCase())) ?? null;
}

export function deriveFoundation(
  observations: DesignObservations,
  options: { generatedComponentNames?: string[] } = {},
): AdoptedFoundation {
  const mapping: AdoptedTokenMapping[] = [];
  const unresolved: string[] = [];
  const adopt = (
    token: string,
    value: string,
    from: Array<{ value: string; count: number }>,
    reason: string,
  ) => mapping.push({ token, value, from, reason });

  const groups = groupColors(observations.colors);
  const isSaturated = (group: ColorGroup) => group.chroma >= SATURATED_CHROMA;
  const lightness = (group: ColorGroup) => group.lab[0];
  const isBrandName = (name: string) =>
    BRAND_NAME.test(name) && !Object.values(ROLE_NAMES).some((pattern) => pattern.test(name));

  // A name alone is not enough: sites name white or black "primary" for button text.
  const named = mostUsed(
    groups.filter((group) => isSaturated(group) && group.names.some(isBrandName)),
  );
  const primary =
    named ??
    mostUsed(
      groups.filter(
        (group) =>
          isSaturated(group) && (plays(group, 'background') || group.roles.includes('fill')),
      ),
    );
  if (primary) {
    adopt(
      'color.brand.primary',
      primary.value,
      primary.from,
      named
        ? `Named ${primary.names.filter(isBrandName).join(', ')} in the source.`
        : 'The most used saturated background or fill color.',
    );
  } else {
    unresolved.push("No brand color was found. The direction's primary color is used.");
  }

  const accent = mostUsed(
    groups.filter(
      (group) =>
        group !== primary &&
        isSaturated(group) &&
        (!primary || deltaE(group.lab, primary.lab) > DISTINCT_HUE_DELTA_E),
    ),
  );
  if (accent) {
    adopt('color.brand.accent', accent.value, accent.from, 'The next most used saturated color.');
  } else {
    unresolved.push("No second brand color was found. The direction's accent color is used.");
  }

  const ink = mostUsed(groups.filter((group) => plays(group, 'text') && lightness(group) < 35));
  if (ink) {
    adopt('color.ink.primary', ink.value, ink.from, 'The most used dark text color.');
  } else {
    unresolved.push("No text color was found. The direction's ink color is used.");
  }

  const muted = mostUsed(
    groups.filter(
      (group) =>
        group !== ink &&
        plays(group, 'text') &&
        group.chroma < GRAY_CHROMA &&
        lightness(group) >= 35 &&
        lightness(group) <= 70,
    ),
  );
  if (muted) {
    adopt('color.ink.muted', muted.value, muted.from, 'The most used mid-gray text color.');
  } else {
    unresolved.push("No muted text color was found. The direction's muted ink color is used.");
  }

  const surface = mostUsed(
    groups.filter(
      (group) => plays(group, 'background') && group.chroma < GRAY_CHROMA && lightness(group) >= 85,
    ),
  );
  if (surface) {
    adopt('color.surface.default', surface.value, surface.from, 'The most used light background.');
  } else {
    unresolved.push("No light background color was found. The direction's surface color is used.");
  }

  const radii = observations.radii
    .filter((radius) => radius.value > 0 && radius.value < PILL_LIKE_RADIUS)
    .sort((a, b) => a.value - b.value);
  const radiusFrom = radii.map((radius) => ({ value: `${radius.value}px`, count: radius.count }));
  if (radii.length === 0) {
    unresolved.push("No corner radius was found. The direction's radii are used.");
  } else if (radii.length === 1) {
    adopt('radius.md', `${radii[0]!.value}px`, radiusFrom, 'The only corner radius in the source.');
    unresolved.push(
      "Only one corner radius was found. The direction's small and large radii are used.",
    );
  } else {
    const smallest = radii[0]!;
    const largest = radii[radii.length - 1]!;
    // Generated buttons and inputs use radius.md, so with two radii the smaller one is md too.
    const middle = mostUsed(radii.slice(1, -1)) ?? smallest;
    adopt('radius.sm', `${smallest.value}px`, radiusFrom, 'The smallest corner radius.');
    adopt('radius.md', `${middle.value}px`, radiusFrom, 'The most used middle corner radius.');
    adopt('radius.lg', `${largest.value}px`, radiusFrom, 'The largest corner radius.');
  }

  const spacingFrom = (min: number, max: number) =>
    observations.spacings.filter((spacing) => spacing.value >= min && spacing.value <= max);
  const cardPadding = mostUsed(spacingFrom(12, 40));
  if (cardPadding) {
    adopt(
      'space.cardPadding',
      `${cardPadding.value}px`,
      spacingFrom(12, 40).map((spacing) => ({ value: `${spacing.value}px`, count: spacing.count })),
      'The most used spacing between 12px and 40px.',
    );
  } else {
    unresolved.push("No card padding was found. The direction's card padding is used.");
  }
  const sectionGap = mostUsed(spacingFrom(48, 160));
  if (sectionGap) {
    adopt(
      'space.sectionGap',
      `${sectionGap.value}px`,
      spacingFrom(48, 160).map((spacing) => ({
        value: `${spacing.value}px`,
        count: spacing.count,
      })),
      'The most used spacing between 48px and 160px.',
    );
  } else {
    unresolved.push("No section gap was found. The direction's section gap is used.");
  }

  const isMono = (family: Observed<string>) =>
    /mono|code|consol|courier|menlo|monaco/i.test([family.value, ...family.names].join(' '));
  // A generic family names no brand font; the browser picks whatever is installed.
  const realFamilies = observations.fontFamilies.filter(
    (family) =>
      safeFamily(family.value) !== '' &&
      !/^(serif|sans-serif|monospace|cursive|fantasy|math|emoji|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|inherit|initial|unset|revert)$/i.test(
        family.value,
      ),
  );
  const families = realFamilies.filter((family) => !isMono(family));
  const body = mostUsed(
    families.filter((family) => !family.roles.every((role) => role === 'heading')),
  );
  const display = mostUsed(
    families.filter(
      (family) =>
        family !== body &&
        family.roles.length > 0 &&
        family.roles.every((role) => role === 'heading'),
    ),
  );
  const mono = mostUsed(realFamilies.filter(isMono));
  const fromFamilies = (list: readonly Observed<string>[]) =>
    list.map((family) => ({ value: family.value, count: family.count }));
  if (body) {
    adopt(
      'typography.font.body',
      fontStack(body.value, 'sans-serif'),
      fromFamilies(families),
      'The most used font family.',
    );
  } else {
    unresolved.push("No font family was found. The direction's fonts are used.");
  }
  if (display) {
    adopt(
      'typography.font.display',
      fontStack(display.value, 'sans-serif'),
      fromFamilies([display]),
      'Used only for headings.',
    );
  }
  if (mono) {
    adopt(
      'typography.font.mono',
      fontStack(mono.value, 'monospace'),
      fromFamilies([mono]),
      'A monospace family.',
    );
  }

  const hangul = observations.scripts.hangul;
  const kana = observations.scripts.kana;
  const letters = hangul + kana + observations.scripts.latin;
  const locale =
    letters > 0 && hangul / letters > 0.3
      ? 'ko-KR'
      : letters > 0 && kana / letters > 0.1
        ? 'ja-JP'
        : undefined;

  const generated = options.generatedComponentNames ?? [];
  return {
    tokenOverrides: mapping.map(
      (entry): TokenEntry => ({
        id: entry.token.replace(/\./g, '-'),
        name: entry.token,
        category: category(entry.token),
        tier: 'semantic',
        value: entry.value,
        description: `Adopted from the existing design. ${entry.reason}`,
      }),
    ),
    mapping,
    components: observations.components.map((component) => ({
      ...component,
      generatedAs: generatedName(component.name, generated),
    })),
    unresolved,
    ...(locale ? { locale } : {}),
    sources: observations.sources,
  };
}

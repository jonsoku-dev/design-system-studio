import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  type DesignObservations,
  emptyObservations,
  type ObservedRole,
  observe,
  observeComponent,
} from './existing-design.js';

const COMPONENT_EXTENSIONS = new Set(['.tsx', '.jsx']);
const OBSERVED_EXTENSIONS = new Set([
  ...COMPONENT_EXTENSIONS,
  ...['.css', '.scss', '.less', '.html', '.htm', '.ts', '.js', '.mjs', '.cjs'],
]);
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage']);
const MAX_FILES = 2000;
const MAX_TOTAL_BYTES = 16 * 1024 * 1024;
// Larger files are almost always minified bundles that repeat the same values.
const MAX_FILE_BYTES = 512 * 1024;
const PILL_RADIUS = 9999;
const ROOT_FONT_SIZE_PX = 16;

// `name: value` in CSS or `name: 'value'` in a JS style object. An unquoted value stops before
// `, otherName:` so one style object entry does not swallow the next.
const DECLARATION =
  /(?<![\w$.-])(--[\w-]+|[A-Za-z][\w-]*)\s*:\s*(?:'([^'\n]*)'|"([^"\n]*)"|((?:(?!,\s*[A-Za-z-]+\s*:)[^;{}\n'"])+))/g;
const COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\([^()]*\)/g;
const LENGTH = /(-?\d*\.?\d+)(px|rem|%|em|v[hw]|ch|pt)?(?![\w.%])/g;
const TAILWIND_ARBITRARY =
  /(?<![\w-])(bg|text|border(?:-[trblxy])?|outline|fill|stroke|rounded(?:-[trbl]{1,2})?|p[xytrbl]?|m[xytrbl]?|gap(?:-[xy])?)-\[([^\]\s]+)\]/g;
const TAILWIND_RADIUS = /(?<![\w:-])rounded(?:-(none|sm|md|lg|xl|2xl|3xl|full))?(?![\w[-])/g;
const TAILWIND_RADIUS_PX: Record<string, number> = {
  '': 4,
  none: 0,
  sm: 2,
  md: 6,
  lg: 8,
  xl: 12,
  '2xl': 16,
  '3xl': 24,
  full: PILL_RADIUS,
};
const HEADING_SELECTOR = /(?:^|[\s,>+~])h[1-6]\b|heading|title|display|hero/i;
const STRING_LITERAL = /'[^'\n]*'|"[^"\n]*"|`[^`]*`/g;

function toKebab(property: string): string {
  return property.startsWith('--')
    ? property
    : property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).toLowerCase();
}

function hex2(channel: number): string {
  return Math.round(Math.min(255, Math.max(0, channel)))
    .toString(16)
    .padStart(2, '0');
}

function parseAlpha(raw: string | undefined): number {
  if (raw === undefined) return 1;
  const value = Number.parseFloat(raw);
  return raw.trim().endsWith('%') ? value / 100 : value;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

// Returns uppercase #RRGGBB, or null for an unreadable or fully transparent color.
function normalizeCssColor(raw: string): string | null {
  const value = raw.trim();
  if (value.startsWith('#')) {
    const digits = value.slice(1);
    if (![3, 4, 6, 8].includes(digits.length)) return null;
    const full = digits.length <= 4 ? digits.replace(/./g, '$&$&') : digits.toLowerCase();
    if (full.length === 8 && full.slice(6) === '00') return null;
    return `#${full.slice(0, 6).toUpperCase()}`;
  }
  const fn = value.match(/^(rgba?|hsla?)\(([^()]*)\)$/i);
  if (!fn?.[1] || fn[2] === undefined) return null;
  const [channels, alphaPart] = fn[2].split('/');
  const parts = (channels ?? '').split(/[\s,]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const alpha = parseAlpha(alphaPart ?? parts[3]);
  if (!Number.isFinite(alpha) || alpha <= 0) return null;
  const numbers = parts.slice(0, 3).map((part) => Number.parseFloat(part));
  if (numbers.some((n) => !Number.isFinite(n))) return null;
  const [a, b, c] = numbers as [number, number, number];
  const rgb = fn[1].toLowerCase().startsWith('rgb')
    ? numbers.map((n, index) => (parts[index]!.endsWith('%') ? (n * 255) / 100 : n))
    : hslToRgb(a, b / 100, c / 100);
  return `#${rgb.map(hex2).join('').toUpperCase()}`;
}

function colorRole(property: string): ObservedRole | undefined {
  if (property === 'bg' || property.startsWith('background')) return 'background';
  if (property === 'color' || property === 'text') return 'text';
  if (property.startsWith('border') || property.startsWith('outline')) return 'border';
  if (property === 'fill' || property === 'stroke') return 'fill';
  return undefined;
}

function lengthsPx(value: string): number[] {
  const out: number[] = [];
  for (const match of value.matchAll(LENGTH)) {
    const n = Number(match[1]);
    if (!Number.isFinite(n) || n <= 0 || (match[2] && match[2] !== 'px' && match[2] !== 'rem')) {
      continue;
    }
    out.push(match[2] === 'rem' ? n * ROOT_FONT_SIZE_PX : n);
  }
  return out;
}

function firstFamily(stack: string): string | undefined {
  const family = stack
    .split(',')[0]
    ?.trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  return family && !family.startsWith('var(') ? family : undefined;
}

// Variables that each repeat another many times grow exponentially, so expansion stops here.
const MAX_RESOLVED_LENGTH = 2048;
// Real selectors and props blocks are far shorter; the limits keep broken files linear.
const MAX_SELECTOR_LOOKBACK = 4096;
const MAX_BLOCK_LENGTH = 16_384;
const MAX_BLOCKS_PER_FILE = 64;

function resolveVars(value: string, customProperties: Map<string, string>): string {
  let resolved = value;
  for (let depth = 0; depth < 4 && resolved.includes('var('); depth += 1) {
    let budget = MAX_RESOLVED_LENGTH - resolved.length;
    resolved = resolved.replace(
      /var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g,
      (whole, name: string, fallback?: string) => {
        const next = customProperties.get(name) ?? fallback?.trim() ?? whole;
        budget -= next.length - whole.length;
        return budget < 0 ? whole : next;
      },
    );
  }
  return resolved;
}

function selectorBefore(text: string, index: number): string {
  const from = Math.max(0, index - MAX_SELECTOR_LOOKBACK);
  const window = text.slice(from, index);
  const open = window.lastIndexOf('{');
  if (open < 0 || window.lastIndexOf('}') > open) return '';
  const start = Math.max(window.lastIndexOf('}', open), window.lastIndexOf(';', open));
  return window.slice(start + 1, open);
}

function observeDeclaration(
  property: string,
  value: string,
  origin: string,
  observations: DesignObservations,
  context: { varName?: string; heading: boolean },
): void {
  const role = colorRole(property);
  const isCustom = property.startsWith('--');
  const name = isCustom ? property : context.varName;
  if (role || isCustom) {
    for (const match of value.matchAll(COLOR)) {
      const hex = normalizeCssColor(match[0]);
      if (hex)
        observe(observations, 'colors', hex, origin, {
          ...(role ? { role } : {}),
          ...(name ? { name } : {}),
        });
    }
  }
  if (isCustom) return;
  if (property === 'font-family') {
    const family = firstFamily(value);
    if (family) {
      observe(observations, 'fontFamilies', family, origin, {
        role: context.heading ? 'heading' : 'text',
        ...(context.varName ? { name: context.varName } : {}),
      });
    }
  } else if (property === 'font-size') {
    const [size] = lengthsPx(value);
    if (size) observe(observations, 'fontSizes', size, origin);
  } else if (property.endsWith('radius')) {
    const percent = /^\s*50%/.test(value);
    const [radius] = lengthsPx(value);
    if (percent || radius) {
      observe(observations, 'radii', percent || radius! >= 999 ? PILL_RADIUS : radius!, origin);
    }
  } else if (/^(padding|margin|gap|row-gap|column-gap)(-|$)/.test(property)) {
    for (const spacing of lengthsPx(value)) observe(observations, 'spacings', spacing, origin);
  } else if (property === 'box-shadow') {
    const shadow = value.trim().replace(/\s+/g, ' ');
    if (shadow && shadow !== 'none') observe(observations, 'shadows', shadow, origin);
  }
}

// A lazy regex would rescan to the end for every unclosed <style or <!--; this walks once.
function stripCodeAndComments(text: string): string {
  const lower = text.toLowerCase();
  const opener = /<(script|style)\b|<!--/gi;
  let kept = '';
  let position = 0;
  for (let match = opener.exec(text); match; match = opener.exec(text)) {
    kept += `${text.slice(position, match.index)} `;
    const closer = match[1] ? `</${match[1].toLowerCase()}` : '-->';
    const close = lower.indexOf(closer, opener.lastIndex);
    if (close < 0) return kept;
    position = close + closer.length;
    opener.lastIndex = position;
  }
  return kept + text.slice(position);
}

function countScripts(text: string, observations: DesignObservations): void {
  const withoutCode = stripCodeAndComments(text);
  // shortcut: only text between tags counts, so text held in props like label="..." is missed.
  for (const match of withoutCode.matchAll(/>([^<>{}]+)</g)) {
    const visible = match[1] ?? '';
    observations.scripts.hangul += visible.match(/[가-힣ㄱ-ㆎ]/g)?.length ?? 0;
    observations.scripts.kana += visible.match(/[぀-ヿ]/g)?.length ?? 0;
    observations.scripts.latin += visible.match(/[A-Za-z]/g)?.length ?? 0;
  }
}

export function observeStyleText(
  text: string,
  origin: string,
  observations: DesignObservations,
): void {
  const declarations = [...text.matchAll(DECLARATION)].map((match) => ({
    property: toKebab(match[1] ?? ''),
    value: (match[2] ?? match[3] ?? match[4] ?? '').trim(),
    index: match.index ?? 0,
  }));
  const customProperties = new Map(
    declarations
      .filter((declaration) => declaration.property.startsWith('--'))
      .map((declaration) => [declaration.property, declaration.value] as const),
  );
  for (const declaration of declarations) {
    const varName = declaration.value.match(/var\(\s*(--[\w-]+)/)?.[1];
    const selector =
      declaration.property === 'font-family' ? selectorBefore(text, declaration.index) : '';
    // @font-face declares a font file; only rules that use the family count.
    if (selector.includes('@font-face')) continue;
    observeDeclaration(
      declaration.property,
      resolveVars(declaration.value, customProperties),
      origin,
      observations,
      {
        ...(varName ? { varName } : {}),
        heading: HEADING_SELECTOR.test(selector) || /display|heading/i.test(varName ?? ''),
      },
    );
  }

  for (const match of text.matchAll(TAILWIND_ARBITRARY)) {
    const utility = match[1] ?? '';
    const value = match[2] ?? '';
    if (normalizeCssColor(value)) {
      observeDeclaration(utility.replace(/-[trblxy]$/, ''), value, origin, observations, {
        heading: false,
      });
    } else if (utility === 'text') {
      observeDeclaration('font-size', value, origin, observations, { heading: false });
    } else if (utility.startsWith('rounded')) {
      observeDeclaration('border-radius', value, origin, observations, { heading: false });
    } else if (/^(p|m|gap)/.test(utility)) {
      observeDeclaration('padding', value, origin, observations, { heading: false });
    }
  }
  for (const literal of text.matchAll(STRING_LITERAL)) {
    for (const match of literal[0].matchAll(TAILWIND_RADIUS)) {
      const radius = TAILWIND_RADIUS_PX[match[1] ?? ''];
      if (radius) observe(observations, 'radii', radius, origin);
    }
  }

  if (/<\/|\/>/.test(text)) countScripts(text, observations);
}

// Returns the text between the brace at `open` and its partner.
function readBlock(text: string, open: number): string {
  let depth = 0;
  const end = Math.min(text.length, open + MAX_BLOCK_LENGTH);
  for (let index = open; index < end; index += 1) {
    if (text[index] === '{') depth += 1;
    else if (text[index] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, index);
    }
  }
  return text.slice(open + 1, end);
}

function stringUnions(text: string): Record<string, string[]> {
  const variants: Record<string, string[]> = {};
  const union =
    /([A-Za-z_$][\w$]*)\??\s*:\s*((?:'[^'\n]*'|"[^"\n]*")(?:\s*\|\s*(?:'[^'\n]*'|"[^"\n]*"))+)/g;
  for (const match of text.matchAll(union)) {
    variants[match[1]!] = [...(match[2] ?? '').matchAll(/['"]([^'"]*)['"]/g)].map(
      (value) => value[1] ?? '',
    );
  }
  return variants;
}

function cvaVariants(text: string): Array<{ owner?: string; variants: Record<string, string[]> }> {
  const found: Array<{ owner?: string; variants: Record<string, string[]> }> = [];
  const calls = [...text.matchAll(/(?:const\s+(\w+)\s*=\s*)?\bcva\s*\(/g)].slice(
    0,
    MAX_BLOCKS_PER_FILE,
  );
  for (const call of calls) {
    const start = (call.index ?? 0) + call[0].length;
    const next = text.indexOf('cva(', start);
    const rest = text.slice(start, next < 0 ? undefined : next);
    const variantsKey = rest.match(/\bvariants\s*:\s*\{/);
    if (variantsKey?.index === undefined) continue;
    const block = readBlock(rest, variantsKey.index + variantsKey[0].length - 1);
    const variants: Record<string, string[]> = {};
    const groupKey = /['"]?([\w-]+)['"]?\s*:\s*\{/g;
    for (let group = groupKey.exec(block); group; group = groupKey.exec(block)) {
      const body = readBlock(block, group.index + group[0].length - 1);
      variants[group[1]!] = [...body.matchAll(/(?:^|[,{\n])\s*(['"]?)([\w-]+)\1\s*:/g)].map(
        (key) => key[2] ?? '',
      );
      groupKey.lastIndex = group.index + group[0].length + body.length;
    }
    const owner = call[1]?.replace(/Variants$/, '');
    found.push({
      ...(owner ? { owner: owner.charAt(0).toUpperCase() + owner.slice(1) } : {}),
      variants,
    });
  }
  return found;
}

export function observeComponentSource(
  text: string,
  origin: string,
  observations: DesignObservations,
): void {
  const names = [
    ...text.matchAll(
      /(?:export\s+(?:default\s+)?function\s+|export\s+const\s+|(?<![\w.])function\s+)([A-Z][a-z]\w*)\s*[(<=:]/g,
    ),
  ].map((match) => match[1]!);
  const components = [...new Set(names)];

  let remaining = text;
  const propsBlocks = [
    ...text.matchAll(/(?:interface|type)\s+([A-Z]\w*)Props\b[^{;]{0,200}\{/g),
  ].slice(0, MAX_BLOCKS_PER_FILE);
  for (const props of propsBlocks) {
    const block = readBlock(text, (props.index ?? 0) + props[0].length - 1);
    remaining = remaining.replace(block, '');
    observeComponent(observations, props[1]!, stringUnions(block), origin);
  }
  for (const { owner, variants } of cvaVariants(text)) {
    const name = owner && components.includes(owner) ? owner : (components[0] ?? owner);
    if (name) observeComponent(observations, name, variants, origin);
  }
  for (const [index, name] of components.entries()) {
    observeComponent(observations, name, index === 0 ? stringUnions(remaining) : {}, origin);
  }
}

function readTailwindConfig(text: string, origin: string, observations: DesignObservations): void {
  const section = (key: string): string => {
    const match = text.match(new RegExp(`\\b${key}\\s*:\\s*\\{`));
    return match?.index === undefined ? '' : readBlock(text, match.index + match[0].length - 1);
  };
  const colors = section('colors');
  for (const match of colors.matchAll(/['"]?([\w-]+)['"]?\s*:\s*['"]([^'"]+)['"]/g)) {
    const hex = normalizeCssColor(match[2] ?? '');
    if (!hex) continue;
    const parent = colors.slice(0, match.index).match(/['"]?([\w-]+)['"]?\s*:\s*\{[^{}]*$/)?.[1];
    observe(observations, 'colors', hex, origin, {
      name: parent ? `${parent}.${match[1]}` : match[1]!,
    });
  }
  for (const match of section('fontFamily').matchAll(
    /['"]?([\w-]+)['"]?\s*:\s*\[?\s*['"]([^'"]+)['"]/g,
  )) {
    const family = firstFamily(match[2] ?? '');
    if (!family) continue;
    observe(observations, 'fontFamilies', family, origin, {
      role: /display|heading/i.test(match[1] ?? '') ? 'heading' : 'text',
      name: match[1]!,
    });
  }
  for (const match of section('borderRadius').matchAll(
    /['"]?[\w-]+['"]?\s*:\s*['"]([\d.]+(?:px|rem))['"]/g,
  )) {
    const [radius] = lengthsPx(match[1] ?? '');
    if (radius) observe(observations, 'radii', radius >= 999 ? PILL_RADIUS : radius, origin);
  }
}

function collectFiles(projectDir: string): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (files.length >= MAX_FILES) return;
      if (entry.name.startsWith('.') || SKIPPED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && OBSERVED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        files.push(full);
      }
    }
  };
  walk(projectDir);
  return files;
}

export function observeProject(projectDir: string): DesignObservations {
  const observations = emptyObservations();
  const root = path.resolve(projectDir);
  let totalBytes = 0;
  for (const file of collectFiles(root)) {
    const extension = path.extname(file).toLowerCase();
    const isConfig = /^tailwind\.config\.(js|ts|mjs|cjs)$/.test(path.basename(file));
    const size = statSync(file).size;
    if (size > MAX_FILE_BYTES || totalBytes + size > MAX_TOTAL_BYTES) continue;
    totalBytes += size;
    const text = readFileSync(file, 'utf8');
    const origin = path.relative(root, file);
    if (isConfig) {
      readTailwindConfig(text, origin, observations);
      continue;
    }
    observeStyleText(text, origin, observations);
    if (COMPONENT_EXTENSIONS.has(extension)) observeComponentSource(text, origin, observations);
  }
  observations.sources.push({ kind: 'code', origin: projectDir });
  return observations;
}

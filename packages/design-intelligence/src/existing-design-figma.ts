import {
  type DesignObservations,
  emptyObservations,
  type ObservedRole,
  observe,
  observeComponent,
} from './existing-design.js';

type JsonObject = Record<string, unknown>;
type SizeKey = 'radii' | 'spacings' | 'fontSizes';

const MAX_NODES = 50_000;
const MAX_DEPTH = 100;
const MAX_TOKENS = 20_000;
const MAX_ALIAS_HOPS = 10;
// #RRGGBB cannot carry alpha, and a mostly transparent value recorded as opaque would misstate it.
const MIN_ALPHA = 0.5;
const BACKGROUND_NODE_TYPES = new Set(['FRAME', 'SECTION']);
const SCOPE_ROLES: Record<string, ObservedRole> = {
  FRAME_FILL: 'background',
  SHAPE_FILL: 'fill',
  TEXT_FILL: 'text',
  STROKE_COLOR: 'border',
};
const SCOPE_SIZES: Record<string, SizeKey> = {
  CORNER_RADIUS: 'radii',
  GAP: 'spacings',
  FONT_SIZE: 'fontSizes',
};

/**
 * Reads a Figma file (`GET /v1/files/:key` or `/nodes`), Figma variables
 * (`GET /v1/files/:key/variables/local`) or DTCG / Tokens Studio JSON.
 */
export function observeFigmaJson(json: unknown, origin: string): DesignObservations {
  const observations = emptyObservations();
  let note: string;
  if (!isObject(json)) {
    note = 'The input is not a JSON object, so nothing was read.';
  } else if (isObject(json.document)) {
    note = readFigmaFiles([json], origin, observations);
  } else if (isObject(json.nodes)) {
    note = readFigmaFiles(Object.values(json.nodes).filter(isObject), origin, observations);
  } else if (isObject(json.meta) && isObject(json.meta.variables)) {
    note = readFigmaVariables(json.meta, origin, observations);
  } else {
    note = readDesignTokens(json, origin, observations);
  }
  observations.sources.push({ kind: 'figma', origin, note });
  return observations;
}

function readFigmaFiles(files: JsonObject[], origin: string, obs: DesignObservations): string {
  const styleNames = new Map<string, string>();
  for (const file of files) {
    for (const [id, style] of Object.entries(isObject(file.styles) ? file.styles : {})) {
      if (isObject(style) && typeof style.name === 'string') styleNames.set(id, style.name);
    }
  }
  const stack = files.map((file) => ({ node: file.document, depth: 0, opacity: 1 }));
  let visited = 0;
  while (stack.length > 0 && visited < MAX_NODES) {
    const { node, depth, opacity: parentOpacity } = stack.pop()!;
    if (!isObject(node) || node.visible === false) continue;
    visited++;
    const opacity = parentOpacity * numberOr(node.opacity, 1);
    readFigmaNode(node, opacity, styleNames, origin, obs);
    if (depth < MAX_DEPTH && Array.isArray(node.children)) {
      for (const child of [...node.children].reverse()) {
        stack.push({ node: child, depth: depth + 1, opacity });
      }
    }
  }
  const stopped = stack.length > 0 ? `, stopped at ${MAX_NODES}; pass a smaller frame` : '';
  return `Figma file JSON: read ${visited} nodes${stopped}.`;
}

function readFigmaNode(
  node: JsonObject,
  opacity: number,
  styleNames: Map<string, string>,
  origin: string,
  obs: DesignObservations,
): void {
  const type = String(node.type);
  const styles = isObject(node.styles) ? node.styles : {};
  const styleName = (key: string): string | undefined => styleNames.get(String(styles[key]));

  const fillRole: ObservedRole =
    type === 'TEXT' ? 'text' : BACKGROUND_NODE_TYPES.has(type) ? 'background' : 'fill';
  for (const hex of solidPaintHexes(node.fills, opacity)) {
    observe(obs, 'colors', hex, origin, { role: fillRole, name: styleName('fill') });
  }
  if (numberOr(node.strokeWeight, 1) > 0) {
    for (const hex of solidPaintHexes(node.strokes, opacity)) {
      observe(obs, 'colors', hex, origin, { role: 'border', name: styleName('stroke') });
    }
  }

  if (type === 'TEXT') {
    const style = isObject(node.style) ? node.style : {};
    const name = styleName('text');
    if (typeof style.fontFamily === 'string') {
      observe(obs, 'fontFamilies', style.fontFamily, origin, { name });
    }
    if (positive(style.fontSize)) observe(obs, 'fontSizes', style.fontSize, origin, { name });
    if (typeof node.characters === 'string') countScripts(obs, node.characters);
  }

  const corners = Array.isArray(node.rectangleCornerRadii)
    ? node.rectangleCornerRadii
    : [node.cornerRadius];
  for (const value of new Set(corners.filter(positive))) {
    observe(obs, 'radii', pillRadius(value), origin);
  }

  if (node.layoutMode === 'HORIZONTAL' || node.layoutMode === 'VERTICAL') {
    const gaps = [
      node.itemSpacing,
      node.paddingLeft,
      node.paddingRight,
      node.paddingTop,
      node.paddingBottom,
    ];
    for (const value of new Set(gaps.filter(positive))) observe(obs, 'spacings', value, origin);
  }

  for (const effect of Array.isArray(node.effects) ? node.effects : []) {
    if (!isObject(effect) || effect.type !== 'DROP_SHADOW' || effect.visible === false) continue;
    const offset = isObject(effect.offset) ? effect.offset : {};
    const shadow = shadowCss(
      offset.x,
      offset.y,
      effect.radius,
      effect.spread,
      effect.color,
      opacity,
    );
    if (shadow) observe(obs, 'shadows', shadow, origin, { name: styleName('effect') });
  }

  if (type === 'COMPONENT_SET' && typeof node.name === 'string') {
    observeComponent(obs, node.name, componentSetVariants(node), origin);
  }
}

function solidPaintHexes(paints: unknown, opacity: number): string[] {
  if (!Array.isArray(paints)) return [];
  return paints.flatMap((paint) =>
    isObject(paint) && paint.type === 'SOLID' && paint.visible !== false
      ? (colorHex(paint.color, opacity * numberOr(paint.opacity, 1)) ?? [])
      : [],
  );
}

function componentSetVariants(set: JsonObject): Record<string, string[]> {
  const variants: Record<string, string[]> = {};
  const definitions = isObject(set.componentPropertyDefinitions)
    ? set.componentPropertyDefinitions
    : {};
  for (const [prop, definition] of Object.entries(definitions)) {
    if (isObject(definition) && definition.type === 'VARIANT') {
      const options = Array.isArray(definition.variantOptions) ? definition.variantOptions : [];
      variants[prop] = options.filter((option) => typeof option === 'string');
    }
  }
  if (Object.keys(variants).length > 0) return variants;
  // Older exports omit the definitions, but variant names still read `Size=sm, State=hover`.
  for (const child of Array.isArray(set.children) ? set.children : []) {
    if (!isObject(child) || typeof child.name !== 'string') continue;
    for (const pair of child.name.split(',')) {
      const [prop, value] = pair.split('=').map((part) => part.trim());
      if (!prop || !value) continue;
      const values = (variants[prop] ??= []);
      if (!values.includes(value)) values.push(value);
    }
  }
  return variants;
}

function readFigmaVariables(meta: JsonObject, origin: string, obs: DesignObservations): string {
  const variables = meta.variables as JsonObject;
  const collections = isObject(meta.variableCollections) ? meta.variableCollections : {};
  const defaultValue = (variable: JsonObject, hops: number): unknown => {
    const modes = isObject(variable.valuesByMode) ? variable.valuesByMode : {};
    const collection = collections[String(variable.variableCollectionId)];
    const defaultMode = isObject(collection) ? String(collection.defaultModeId) : '';
    const value = defaultMode in modes ? modes[defaultMode] : Object.values(modes)[0];
    if (!isObject(value) || value.type !== 'VARIABLE_ALIAS') return value;
    const target = variables[String(value.id)];
    return isObject(target) && hops < MAX_ALIAS_HOPS ? defaultValue(target, hops + 1) : undefined;
  };

  let read = 0;
  const all = Object.values(variables).filter(isObject);
  for (const variable of all) {
    const name = String(variable.name);
    const scopes = Array.isArray(variable.scopes) ? variable.scopes.map(String) : [];
    const value = defaultValue(variable, 0);
    if (variable.resolvedType === 'COLOR') {
      const hex = colorHex(value, 1);
      if (!hex) continue;
      const scopeRoles = [...new Set(scopes.flatMap((scope) => SCOPE_ROLES[scope] ?? []))];
      const role = scopeRoles.length === 1 ? scopeRoles[0] : roleFromName(name);
      observe(obs, 'colors', hex, origin, { role, name });
      read++;
    } else if (variable.resolvedType === 'FLOAT' && positive(value)) {
      const key = scopes.map((scope) => SCOPE_SIZES[scope]).find(Boolean) ?? sizeKeyFromName(name);
      if (!key) continue;
      observe(obs, key, key === 'radii' ? pillRadius(value) : value, origin, { name });
      read++;
    } else if (
      variable.resolvedType === 'STRING' &&
      typeof value === 'string' &&
      (scopes.includes('FONT_FAMILY') || /font.?famil|typeface/i.test(name))
    ) {
      observe(obs, 'fontFamilies', firstFamily(value), origin, { name });
      read++;
    }
  }
  return `Figma variables JSON: read ${read} of ${all.length} variables in the default mode.`;
}

function readDesignTokens(root: JsonObject, origin: string, obs: DesignObservations): string {
  const tokens = new Map<string, { type: string; value: unknown }>();
  const walk = (group: JsonObject, path: string[], inheritedType: string): void => {
    if (path.length > MAX_DEPTH) return;
    for (const [key, child] of Object.entries(group)) {
      if (key.startsWith('$') || !isObject(child) || tokens.size >= MAX_TOKENS) continue;
      const declared = child.$type ?? child.type;
      const type = typeof declared === 'string' ? declared : inheritedType;
      const childPath = [...path, key];
      // Tokens Studio uses `value`, which a group may also use as a child name.
      if ('$value' in child || ('value' in child && ('type' in child || !isObject(child.value)))) {
        tokens.set(childPath.join('.'), { type, value: child.$value ?? child.value });
      } else {
        walk(child, childPath, type);
      }
    }
  };
  walk(root, [], '');

  const resolve = (value: unknown, hops = 0): unknown => {
    const alias = typeof value === 'string' ? /^\{([^}]+)\}$/.exec(value.trim()) : null;
    if (!alias?.[1] || hops >= MAX_ALIAS_HOPS) return value;
    return resolve(tokens.get(alias[1])?.value, hops + 1);
  };

  let read = 0;
  for (const [name, token] of tokens) {
    const value = resolve(token.value);
    if (readToken(name, token.type, value, origin, obs)) read++;
  }
  if (tokens.size === 0) {
    return 'No Figma file, Figma variables or DTCG / Tokens Studio tokens were found in the JSON.';
  }
  return `Design tokens JSON: read ${read} of ${tokens.size} tokens.`;
}

function readToken(
  name: string,
  type: string,
  value: unknown,
  origin: string,
  obs: DesignObservations,
): boolean {
  const kind = type.toLowerCase();
  if (kind === 'color' || (kind === '' && colorHex(value, 1))) {
    const hex = colorHex(value, 1);
    if (hex) observe(obs, 'colors', hex, origin, { role: roleFromName(name), name });
    return hex !== undefined;
  }
  if (kind === 'fontfamily' || kind === 'fontfamilies') {
    const family = firstFamily(value);
    if (family) observe(obs, 'fontFamilies', family, origin, { name });
    return family !== '';
  }
  if (kind === 'typography' && isObject(value)) {
    const family = firstFamily(value.fontFamily);
    const size = dimensionPx(value.fontSize);
    if (family) observe(obs, 'fontFamilies', family, origin, { name });
    if (size) observe(obs, 'fontSizes', size, origin, { name });
    return family !== '' || size !== undefined;
  }
  if (kind === 'shadow' || kind === 'boxshadow') {
    const layers = (Array.isArray(value) ? value : [value]).filter(isObject);
    const css = layers
      .filter((layer) => layer.inset !== true && layer.type !== 'innerShadow')
      .map((layer) =>
        shadowCss(
          layer.offsetX ?? layer.x,
          layer.offsetY ?? layer.y,
          layer.blur,
          layer.spread,
          layer.color,
          1,
        ),
      );
    if (css.length === 0 || css.some((layer) => !layer)) return false;
    observe(obs, 'shadows', css.join(', '), origin, { name });
    return true;
  }
  const typeKeys: Record<string, SizeKey> = {
    borderradius: 'radii',
    spacing: 'spacings',
    fontsize: 'fontSizes',
    fontsizes: 'fontSizes',
  };
  const key =
    typeKeys[kind] ??
    (['dimension', 'sizing', ''].includes(kind) ? sizeKeyFromName(name) : undefined);
  const px = dimensionPx(value);
  if (!key || px === undefined) return false;
  observe(obs, key, key === 'radii' ? pillRadius(px) : px, origin, { name });
  return true;
}

function colorHex(value: unknown, opacity: number): string | undefined {
  let rgb: number[] | undefined;
  let alpha = 1;
  if (typeof value === 'string') {
    const text = value.trim();
    const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text)?.[1];
    const fn =
      /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/i.exec(text);
    if (hex) {
      const full = hex.length <= 4 ? hex.replace(/./g, '$&$&') : hex;
      rgb = [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16));
      if (full.length === 8) alpha = Number.parseInt(full.slice(6, 8), 16) / 255;
    } else if (fn) {
      rgb = [fn[1], fn[2], fn[3]].map(Number);
      if (fn[4]) alpha = Number(fn[4]) / (fn[5] ? 100 : 1);
    }
  } else if (isObject(value)) {
    if (typeof value.hex === 'string')
      return colorHex(value.hex, opacity * numberOr(value.alpha, 1));
    const floats = Array.isArray(value.components) ? value.components : [value.r, value.g, value.b];
    if (floats.every((channel) => typeof channel === 'number')) {
      rgb = floats.map((channel) => channel * 255);
      alpha = numberOr(value.a ?? value.alpha, 1);
    }
  }
  if (!rgb || rgb.length !== 3 || alpha * opacity < MIN_ALPHA) return undefined;
  return `#${rgb.map((channel) => clampByte(channel).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

function shadowCss(
  x: unknown,
  y: unknown,
  blur: unknown,
  spread: unknown,
  color: unknown,
  opacity: number,
): string | undefined {
  const lengths = [x, y, blur, spread].map((value) => dimensionPx(value, true) ?? 0);
  const rgba = shadowColor(color, opacity);
  if (!rgba) return undefined;
  if (lengths[3] === 0) lengths.pop();
  return `${lengths.map((length) => (length === 0 ? '0' : `${length}px`)).join(' ')} ${rgba}`;
}

function shadowColor(color: unknown, opacity: number): string | undefined {
  if (typeof color === 'string') return color.trim() || undefined;
  if (!isObject(color)) return undefined;
  const floats = Array.isArray(color.components) ? color.components : [color.r, color.g, color.b];
  if (!floats.every((channel) => typeof channel === 'number')) return undefined;
  const alpha = Math.round(numberOr(color.a ?? color.alpha, 1) * opacity * 100) / 100;
  return `rgba(${floats.map((channel) => clampByte(channel * 255)).join(', ')}, ${alpha})`;
}

function dimensionPx(value: unknown, anySign = false): number | undefined {
  let px: number | undefined;
  if (typeof value === 'number') px = value;
  else if (isObject(value)) return dimensionPx(`${value.value}${value.unit ?? ''}`, anySign);
  else if (typeof value === 'string') {
    const match = /^(-?\d*\.?\d+)\s*(px|rem|em)?$/i.exec(value.trim());
    if (match) px = Number(match[1]) * (match[2] && match[2].toLowerCase() !== 'px' ? 16 : 1);
  }
  if (px === undefined || !Number.isFinite(px)) return undefined;
  return anySign || px > 0 ? px : undefined;
}

function sizeKeyFromName(name: string): SizeKey | undefined {
  if (/radius|radii|rounded|corner/i.test(name)) return 'radii';
  if (/font.?size|text.?size/i.test(name)) return 'fontSizes';
  if (/spac|gap|padding|margin|gutter|inset/i.test(name)) return 'spacings';
  return undefined;
}

function roleFromName(name: string): ObservedRole | undefined {
  if (/border|stroke|outline|divider|separator/i.test(name)) return 'border';
  if (/text|foreground|(^|[^a-z])fg([^a-z]|$)/i.test(name)) return 'text';
  if (/background|surface|canvas|(^|[^a-z])bg([^a-z]|$)/i.test(name)) return 'background';
  return undefined;
}

function firstFamily(value: unknown): string {
  const stack = Array.isArray(value) ? value[0] : value;
  if (typeof stack !== 'string') return '';
  return (stack.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '');
}

function countScripts(obs: DesignObservations, text: string): void {
  obs.scripts.hangul += text.match(/\p{Script=Hangul}/gu)?.length ?? 0;
  obs.scripts.kana += text.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0;
  obs.scripts.latin += text.match(/\p{Script=Latin}/gu)?.length ?? 0;
}

function pillRadius(px: number): number {
  return px >= 999 ? 9999 : px;
}

function clampByte(channel: number): number {
  return Math.min(255, Math.max(0, Math.round(channel)));
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

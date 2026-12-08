import type { DesignSystemDimensions } from '@dss/core-graph';

export type PurposeAxis =
  | 'universal'
  | 'brand'
  | 'product-service'
  | 'domain-specific'
  | (string & {});

export type StyleModeAxis = 'headless' | 'styled' | 'custom' | (string & {});

export type DistributionAxis = 'package' | 'source-copy' | 'registry' | (string & {});

export type ExpressionAxis = 'static' | 'interactive' | 'motion-centric' | (string & {});

export type PlatformAxis = 'web' | 'mobile' | 'desktop' | 'multi-platform' | (string & {});

export interface DesignSystemMatrix {
  purpose: PurposeAxis;
  style: StyleModeAxis;
  distribution: DistributionAxis;
  expression: ExpressionAxis;
  platforms: PlatformAxis[];
}

export interface DesignSystemTypeDefinition {
  id: string;
  name: string;
  description: string;
  matrix: DesignSystemMatrix;
  capabilities: string[];
  recommendedFor: string[];
  defaultStyleIds: string[];
  isPreset: boolean;
}

export interface StyleVisualGrammar {
  typographyTone: 'serif' | 'sans' | 'display' | 'mono' | 'editorial-mix';
  density: 'airy' | 'balanced' | 'dense';
  radiusPx: {
    sm: number;
    md: number;
    lg: number;
    pill: number;
  };
  elevation: 'flat' | 'hairline' | 'subtle-shadow' | 'layered-shadow' | 'tactile' | 'glow';
  borderWidthPx: number;
  surfaceTreatment: 'matte' | 'paper' | 'crisp' | 'tinted' | 'translucent' | 'dark-hud';
  motionEnergy: 'restrained' | 'natural' | 'expressive' | 'kinetic';
  colorStrategy:
    | 'monochrome'
    | 'warm-editorial'
    | 'high-trust-accent'
    | 'vibrant-pop'
    | 'semantic-data'
    | 'dramatic-contrast';
}

export interface DesignStyleDefinition {
  id: string;
  family: string;
  name: string;
  description: string;
  subStyles: string[];
  grammar: StyleVisualGrammar;
  tags: string[];
  custom?: boolean;
}

export interface ComposedDesignSystemType {
  id: string;
  sourceTypeIds: string[];
  matrix: DesignSystemMatrix;
  capabilities: string[];
  defaultStyleIds: string[];
  notes: string[];
}

export interface ComposedDesignStyle {
  id: string;
  sourceStyleIds: string[];
  families: string[];
  grammar: StyleVisualGrammar;
  tags: string[];
}

const BUILTIN_TYPES: readonly DesignSystemTypeDefinition[] = [
  {
    id: 'headless',
    name: 'Headless Primitive System',
    description:
      'Accessible, unstyled behavioral primitives with full keyboard and ARIA compliance.',
    matrix: {
      purpose: 'universal',
      style: 'headless',
      distribution: 'package',
      expression: 'interactive',
      platforms: ['web'],
    },
    capabilities: ['wcag-aa', 'keyboard-navigation', 'unstyled-primitives', 'polymorphic-slots'],
    recommendedFor: ['Custom brand engineering teams', 'Multi-theme white-label platforms'],
    defaultStyleIds: ['minimal'],
    isPreset: true,
  },
  {
    id: 'component-library',
    name: 'Full Component Library',
    description:
      'Comprehensive styled UI component library packaged for immediate multi-app adoption.',
    matrix: {
      purpose: 'universal',
      style: 'styled',
      distribution: 'package',
      expression: 'interactive',
      platforms: ['web', 'desktop'],
    },
    capabilities: ['wcag-aa', 'theming', 'broad-coverage', 'versioned-package'],
    recommendedFor: ['B2B SaaS suites', 'Internal platform engineering'],
    defaultStyleIds: ['corporate', 'minimal'],
    isPreset: true,
  },
  {
    id: 'source-distribution',
    name: 'Source-Copy & Registry System',
    description: 'Inspectable, ownable component source files distributed via copy/CLI registry.',
    matrix: {
      purpose: 'universal',
      style: 'custom',
      distribution: 'source-copy',
      expression: 'interactive',
      platforms: ['web'],
    },
    capabilities: ['full-source-ownership', 'registry-manifest', 'token-customizable', 'wcag-aa'],
    recommendedFor: ['Startups customizing rapidly', 'AI-assisted product teams'],
    defaultStyleIds: ['minimal', 'consumer'],
    isPreset: true,
  },
  {
    id: 'creative-ui',
    name: 'Creative & Motion-Centric UI',
    description:
      'Expressive interactive system emphasizing choreography, micro-interactions, and visual storytelling.',
    matrix: {
      purpose: 'brand',
      style: 'custom',
      distribution: 'registry',
      expression: 'motion-centric',
      platforms: ['web'],
    },
    capabilities: [
      'spring-physics',
      'choreographed-transitions',
      'reduced-motion-safe',
      'editorial-layout',
    ],
    recommendedFor: ['Brand flagships', 'Campaign sites', 'Interactive portfolios'],
    defaultStyleIds: ['creative', 'editorial'],
    isPreset: true,
  },
  {
    id: 'product-system',
    name: 'Product Design System',
    description:
      'End-to-end product system combining brand identity, UX writing, mobile/web ergonomics, and service patterns.',
    matrix: {
      purpose: 'product-service',
      style: 'styled',
      distribution: 'package',
      expression: 'interactive',
      platforms: ['web', 'mobile'],
    },
    capabilities: [
      'brand-identity',
      'ux-writing',
      'multi-platform-tokens',
      'service-templates',
      'wcag-aa',
    ],
    recommendedFor: ['Consumer apps', 'Commerce platforms', 'Fintech services'],
    defaultStyleIds: ['consumer', 'cultural'],
    isPreset: true,
  },
  {
    id: 'domain-system',
    name: 'Domain-Specific System',
    description:
      'Specialized design system tailored around domain workflows such as fintech, gaming, healthcare, or data ops.',
    matrix: {
      purpose: 'domain-specific',
      style: 'custom',
      distribution: 'registry',
      expression: 'interactive',
      platforms: ['web', 'mobile', 'multi-platform'],
    },
    capabilities: ['domain-components', 'domain-ux-writing', 'tabular-precision', 'wcag-aa'],
    recommendedFor: ['Fintech apps', 'Game interfaces', 'Clinical or analytics platforms'],
    defaultStyleIds: ['data', 'corporate'],
    isPreset: true,
  },
];

const BUILTIN_STYLES: readonly DesignStyleDefinition[] = [
  {
    id: 'minimal',
    family: 'Minimal',
    name: 'Minimal (Swiss / Japanese Minimal / Functional)',
    description:
      'Clarity-first typography, disciplined grid alignment, quiet surfaces, and purposeful negative space.',
    subStyles: ['Swiss', 'Japanese Minimal', 'Functional'],
    grammar: {
      typographyTone: 'sans',
      density: 'balanced',
      radiusPx: { sm: 4, md: 6, lg: 10, pill: 9999 },
      elevation: 'hairline',
      borderWidthPx: 1,
      surfaceTreatment: 'crisp',
      motionEnergy: 'restrained',
      colorStrategy: 'monochrome',
    },
    tags: ['clean', 'grid', 'minimal', 'swiss', 'functional'],
  },
  {
    id: 'editorial',
    family: 'Editorial',
    name: 'Editorial (Magazine / Fashion / Luxury)',
    description:
      'High-contrast serif display typography, generous breathing room, gallery imagery, and refined pacing.',
    subStyles: ['Magazine', 'Fashion', 'Luxury'],
    grammar: {
      typographyTone: 'editorial-mix',
      density: 'airy',
      radiusPx: { sm: 0, md: 2, lg: 4, pill: 9999 },
      elevation: 'flat',
      borderWidthPx: 1,
      surfaceTreatment: 'paper',
      motionEnergy: 'restrained',
      colorStrategy: 'warm-editorial',
    },
    tags: ['luxury', 'editorial', 'serif', 'magazine', 'fashion', 'beauty'],
  },
  {
    id: 'corporate',
    family: 'Corporate',
    name: 'Corporate (Enterprise / B2B / Financial)',
    description:
      'High-trust hierarchy, structured forms, clear status semantics, and predictable interaction states.',
    subStyles: ['Enterprise', 'B2B', 'Financial'],
    grammar: {
      typographyTone: 'sans',
      density: 'dense',
      radiusPx: { sm: 4, md: 6, lg: 8, pill: 9999 },
      elevation: 'subtle-shadow',
      borderWidthPx: 1,
      surfaceTreatment: 'crisp',
      motionEnergy: 'restrained',
      colorStrategy: 'high-trust-accent',
    },
    tags: ['enterprise', 'b2b', 'fintech', 'trust', 'structured'],
  },
  {
    id: 'consumer',
    family: 'Consumer',
    name: 'Consumer (Commerce / Social / Lifestyle)',
    description:
      'Approachable hierarchy, product-focused framing, responsive mobile ergonomics, and lively feedback.',
    subStyles: ['Commerce', 'Social', 'Lifestyle'],
    grammar: {
      typographyTone: 'sans',
      density: 'balanced',
      radiusPx: { sm: 8, md: 12, lg: 16, pill: 9999 },
      elevation: 'subtle-shadow',
      borderWidthPx: 1,
      surfaceTreatment: 'tinted',
      motionEnergy: 'natural',
      colorStrategy: 'vibrant-pop',
    },
    tags: ['commerce', 'social', 'lifestyle', 'mobile', 'friendly'],
  },
  {
    id: 'experimental',
    family: 'Experimental',
    name: 'Experimental (Brutalism / Anti-design / Kinetic)',
    description:
      'Bold structural tension, stark borders, expressive scale shifts, and unapologetic typographic hierarchy.',
    subStyles: ['Brutalism', 'Anti-design', 'Kinetic'],
    grammar: {
      typographyTone: 'display',
      density: 'balanced',
      radiusPx: { sm: 0, md: 0, lg: 0, pill: 0 },
      elevation: 'flat',
      borderWidthPx: 2,
      surfaceTreatment: 'matte',
      motionEnergy: 'kinetic',
      colorStrategy: 'dramatic-contrast',
    },
    tags: ['brutalism', 'kinetic', 'bold', 'experimental', 'avant-garde'],
  },
  {
    id: 'material',
    family: 'Material',
    name: 'Material (Material Design / Physical UI)',
    description:
      'Tactile elevation layers, tonal surfaces, physical state ripples, and systematic depth cues.',
    subStyles: ['Material Design', 'Physical UI'],
    grammar: {
      typographyTone: 'sans',
      density: 'balanced',
      radiusPx: { sm: 6, md: 12, lg: 20, pill: 9999 },
      elevation: 'layered-shadow',
      borderWidthPx: 0,
      surfaceTreatment: 'tinted',
      motionEnergy: 'natural',
      colorStrategy: 'high-trust-accent',
    },
    tags: ['material', 'elevation', 'tactile', 'tonal'],
  },
  {
    id: 'decorative',
    family: 'Decorative',
    name: 'Decorative (Glassmorphism / Claymorphism / Skeuomorphism)',
    description:
      'Dimensional surfaces, tactile highlights, translucent depth, and crafted ornamental finishes.',
    subStyles: ['Glassmorphism', 'Claymorphism', 'Skeuomorphism'],
    grammar: {
      typographyTone: 'display',
      density: 'airy',
      radiusPx: { sm: 12, md: 18, lg: 24, pill: 9999 },
      elevation: 'tactile',
      borderWidthPx: 1,
      surfaceTreatment: 'translucent',
      motionEnergy: 'expressive',
      colorStrategy: 'vibrant-pop',
    },
    tags: ['glass', 'clay', 'tactile', 'ornamental'],
  },
  {
    id: 'game',
    family: 'Game',
    name: 'Game (RPG / Casual / Sci-Fi / Fantasy)',
    description:
      'High-feedback HUD surfaces, rarity semantics, framed slots, energetic motion, and dramatic contrast.',
    subStyles: ['RPG', 'Casual', 'Sci-Fi', 'Fantasy'],
    grammar: {
      typographyTone: 'display',
      density: 'dense',
      radiusPx: { sm: 4, md: 8, lg: 12, pill: 9999 },
      elevation: 'glow',
      borderWidthPx: 2,
      surfaceTreatment: 'dark-hud',
      motionEnergy: 'expressive',
      colorStrategy: 'dramatic-contrast',
    },
    tags: ['game', 'rpg', 'hud', 'sci-fi', 'casual'],
  },
  {
    id: 'cultural',
    family: 'Cultural',
    name: 'Cultural (Korea / Japan / Regional Service Idioms)',
    description:
      'Market-native information architecture, CJK typographic balance, trust cues, and local interaction idioms.',
    subStyles: ['Korean Mobile Service', 'Japanese Retail & Hospitality', 'Global Localized'],
    grammar: {
      typographyTone: 'sans',
      density: 'balanced',
      radiusPx: { sm: 6, md: 10, lg: 14, pill: 9999 },
      elevation: 'hairline',
      borderWidthPx: 1,
      surfaceTreatment: 'crisp',
      motionEnergy: 'natural',
      colorStrategy: 'high-trust-accent',
    },
    tags: ['cultural', 'korea', 'japan', 'localized', 'cjk'],
  },
  {
    id: 'creative',
    family: 'Creative',
    name: 'Creative (Portfolio / Campaign / Interactive)',
    description:
      'Art-directed narrative pacing, asymmetric grids, kinetic interactions, and signature visual motifs.',
    subStyles: ['Portfolio', 'Campaign', 'Interactive'],
    grammar: {
      typographyTone: 'editorial-mix',
      density: 'airy',
      radiusPx: { sm: 2, md: 6, lg: 12, pill: 9999 },
      elevation: 'flat',
      borderWidthPx: 1,
      surfaceTreatment: 'paper',
      motionEnergy: 'kinetic',
      colorStrategy: 'dramatic-contrast',
    },
    tags: ['creative', 'campaign', 'portfolio', 'storytelling'],
  },
  {
    id: 'data',
    family: 'Data',
    name: 'Data (Analytics / Dashboard / Monitoring)',
    description:
      'Compact tabular density, monospace numeric alignment, crisp hairline separators, and clear signal hierarchy.',
    subStyles: ['Analytics', 'Dashboard', 'Monitoring'],
    grammar: {
      typographyTone: 'mono',
      density: 'dense',
      radiusPx: { sm: 3, md: 4, lg: 6, pill: 9999 },
      elevation: 'hairline',
      borderWidthPx: 1,
      surfaceTreatment: 'crisp',
      motionEnergy: 'restrained',
      colorStrategy: 'semantic-data',
    },
    tags: ['data', 'analytics', 'dashboard', 'tabular', 'monitoring'],
  },
  {
    id: 'platform',
    family: 'Platform',
    name: 'Platform (iOS / Android / Desktop Native Conventions)',
    description:
      'Ergonomic platform-native navigation, touch targets, sheets, and familiar OS interaction physics.',
    subStyles: ['iOS HIG', 'Android Material', 'Desktop Native'],
    grammar: {
      typographyTone: 'sans',
      density: 'balanced',
      radiusPx: { sm: 8, md: 12, lg: 16, pill: 9999 },
      elevation: 'subtle-shadow',
      borderWidthPx: 1,
      surfaceTreatment: 'tinted',
      motionEnergy: 'natural',
      colorStrategy: 'high-trust-accent',
    },
    tags: ['ios', 'android', 'desktop', 'platform', 'native'],
  },
];

export class TypeAndStyleRegistry {
  private readonly types = new Map<string, DesignSystemTypeDefinition>();
  private readonly styles = new Map<string, DesignStyleDefinition>();

  constructor() {
    for (const def of BUILTIN_TYPES) {
      this.types.set(def.id, {
        ...def,
        matrix: { ...def.matrix, platforms: [...def.matrix.platforms] },
      });
    }
    for (const style of BUILTIN_STYLES) {
      this.styles.set(style.id, {
        ...style,
        subStyles: [...style.subStyles],
        tags: [...style.tags],
        grammar: { ...style.grammar, radiusPx: { ...style.grammar.radiusPx } },
      });
    }
  }

  registerType(
    definition: Omit<DesignSystemTypeDefinition, 'isPreset'> & { isPreset?: boolean },
  ): DesignSystemTypeDefinition {
    const id = definition.id.trim();
    if (!id) {
      throw new Error('Design system type id must be non-empty.');
    }
    const stored: DesignSystemTypeDefinition = {
      ...definition,
      id,
      isPreset: definition.isPreset ?? false,
      matrix: {
        ...definition.matrix,
        platforms: [...new Set(definition.matrix.platforms)],
      },
      capabilities: [...new Set(definition.capabilities)],
      recommendedFor: [...definition.recommendedFor],
      defaultStyleIds: [...new Set(definition.defaultStyleIds)],
    };
    this.types.set(id, stored);
    return stored;
  }

  registerStyle(definition: DesignStyleDefinition): DesignStyleDefinition {
    const id = definition.id.trim();
    if (!id) {
      throw new Error('Design style id must be non-empty.');
    }
    const stored: DesignStyleDefinition = {
      ...definition,
      id,
      custom: definition.custom ?? true,
      subStyles: [...new Set(definition.subStyles)],
      tags: [...new Set(definition.tags)],
      grammar: {
        ...definition.grammar,
        radiusPx: { ...definition.grammar.radiusPx },
      },
    };
    this.styles.set(id, stored);
    return stored;
  }

  getType(id: string): DesignSystemTypeDefinition | undefined {
    return this.types.get(id);
  }

  getStyle(id: string): DesignStyleDefinition | undefined {
    return this.styles.get(id);
  }

  listTypes(): DesignSystemTypeDefinition[] {
    return [...this.types.values()];
  }

  listStyles(): DesignStyleDefinition[] {
    return [...this.styles.values()];
  }

  composeTypes(
    typeIds: readonly string[],
    overrides?: Partial<DesignSystemMatrix>,
  ): ComposedDesignSystemType {
    if (typeIds.length === 0) {
      throw new Error('composeTypes requires at least one type id.');
    }
    const resolved: DesignSystemTypeDefinition[] = [];
    for (const id of typeIds) {
      const found = this.types.get(id);
      if (!found) {
        throw new Error(`Unknown design system type: "${id}"`);
      }
      resolved.push(found);
    }

    const first = resolved[0]!;
    let purpose: PurposeAxis = first.matrix.purpose;
    let style: StyleModeAxis = first.matrix.style;
    let distribution: DistributionAxis = first.matrix.distribution;
    let expression: ExpressionAxis = first.matrix.expression;
    const platformSet = new Set<PlatformAxis>();
    const capabilities = new Set<string>();
    const defaultStyleIds = new Set<string>();
    const notes: string[] = [];

    for (const item of resolved) {
      for (const p of item.matrix.platforms) platformSet.add(p);
      for (const cap of item.capabilities) capabilities.add(cap);
      for (const st of item.defaultStyleIds) defaultStyleIds.add(st);

      // More specific purpose overrides universal
      if (purpose === 'universal' && item.matrix.purpose !== 'universal') {
        purpose = item.matrix.purpose;
      }
      // Custom/styled overrides headless unless explicitly overridden later
      if (style === 'headless' && item.matrix.style !== 'headless') {
        style = item.matrix.style;
        notes.push(
          `Elevated style mode from headless to ${item.matrix.style} via "${item.id}" while keeping headless accessibility capabilities.`,
        );
      }
      // Source-copy or registry takes precedence when composing distribution models
      if (item.matrix.distribution === 'source-copy' || item.matrix.distribution === 'registry') {
        distribution = item.matrix.distribution;
      }
      // Richer expression axis takes precedence
      if (
        item.matrix.expression === 'motion-centric' ||
        (expression === 'static' && item.matrix.expression === 'interactive')
      ) {
        expression = item.matrix.expression;
      }
    }

    const matrix: DesignSystemMatrix = {
      purpose: overrides?.purpose ?? purpose,
      style: overrides?.style ?? style,
      distribution: overrides?.distribution ?? distribution,
      expression: overrides?.expression ?? expression,
      platforms: overrides?.platforms ? [...new Set(overrides.platforms)] : [...platformSet],
    };

    return {
      id: `composed:${resolved.map((r) => r.id).join('+')}`,
      sourceTypeIds: resolved.map((r) => r.id),
      matrix,
      capabilities: [...capabilities],
      defaultStyleIds: [...defaultStyleIds],
      notes,
    };
  }

  composeStyles(
    styleIds: readonly string[],
    overrides?: Partial<StyleVisualGrammar>,
  ): ComposedDesignStyle {
    if (styleIds.length === 0) {
      throw new Error('composeStyles requires at least one style id.');
    }
    const resolved: DesignStyleDefinition[] = [];
    for (const id of styleIds) {
      const found = this.styles.get(id);
      if (!found) {
        throw new Error(`Unknown design style: "${id}"`);
      }
      resolved.push(found);
    }

    const base = resolved[0]!;
    const avg = (values: number[]): number =>
      Math.round(values.reduce((acc, v) => acc + v, 0) / values.length);

    const last = resolved[resolved.length - 1]!;
    const grammar: StyleVisualGrammar = {
      typographyTone: overrides?.typographyTone ?? base.grammar.typographyTone,
      density: overrides?.density ?? base.grammar.density,
      radiusPx: overrides?.radiusPx ?? {
        sm: avg(resolved.map((s) => s.grammar.radiusPx.sm)),
        md: avg(resolved.map((s) => s.grammar.radiusPx.md)),
        lg: avg(resolved.map((s) => s.grammar.radiusPx.lg)),
        pill: Math.max(...resolved.map((s) => s.grammar.radiusPx.pill)),
      },
      elevation: overrides?.elevation ?? last.grammar.elevation,
      borderWidthPx: overrides?.borderWidthPx ?? base.grammar.borderWidthPx,
      surfaceTreatment: overrides?.surfaceTreatment ?? base.grammar.surfaceTreatment,
      motionEnergy: overrides?.motionEnergy ?? last.grammar.motionEnergy,
      colorStrategy: overrides?.colorStrategy ?? base.grammar.colorStrategy,
    };

    return {
      id: `style:${resolved.map((s) => s.id).join('+')}`,
      sourceStyleIds: resolved.map((s) => s.id),
      families: [...new Set(resolved.map((s) => s.family))],
      grammar,
      tags: [...new Set(resolved.flatMap((s) => s.tags))],
    };
  }
}

const defaultRegistry = new TypeAndStyleRegistry();

export function createTypeAndStyleRegistry(): TypeAndStyleRegistry {
  return new TypeAndStyleRegistry();
}

export function registerType(
  definition: Omit<DesignSystemTypeDefinition, 'isPreset'> & { isPreset?: boolean },
  registry: TypeAndStyleRegistry = defaultRegistry,
): DesignSystemTypeDefinition {
  return registry.registerType(definition);
}

export function registerStyle(
  definition: DesignStyleDefinition,
  registry: TypeAndStyleRegistry = defaultRegistry,
): DesignStyleDefinition {
  return registry.registerStyle(definition);
}

export function composeTypes(
  typeIds: readonly string[],
  overrides?: Partial<DesignSystemMatrix>,
  registry: TypeAndStyleRegistry = defaultRegistry,
): ComposedDesignSystemType {
  return registry.composeTypes(typeIds, overrides);
}

export function composeStyles(
  styleIds: readonly string[],
  overrides?: Partial<StyleVisualGrammar>,
  registry: TypeAndStyleRegistry = defaultRegistry,
): ComposedDesignStyle {
  return registry.composeStyles(styleIds, overrides);
}

export function listBuiltinTypes(
  registry: TypeAndStyleRegistry = defaultRegistry,
): DesignSystemTypeDefinition[] {
  return registry.listTypes();
}

export function listBuiltinStyles(
  registry: TypeAndStyleRegistry = defaultRegistry,
): DesignStyleDefinition[] {
  return registry.listStyles();
}

export function matrixToDimensions(matrix: DesignSystemMatrix): DesignSystemDimensions {
  return {
    purpose: matrix.purpose,
    style: matrix.style,
    distribution: matrix.distribution,
    expression: matrix.expression,
    platforms: [...matrix.platforms],
  };
}

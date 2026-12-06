import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  ComponentSpec,
  DecisionRationale,
  DesignSystemSpec,
  KnowledgeCatalog,
  TokenEntry,
} from '@dss/core-graph';
import { formatGraphUrn } from '@dss/core-graph';
import {
  generateBrandIdentity,
  planComponentArchitecture,
  type BrandIdentity,
  type ComponentArchitecturePlan,
} from './architecture-and-brand.js';
import {
  buildCultureProfile,
  buildGraphicAssetSystem,
  buildMotionSystem,
  buildTypographySystem,
  buildUxWritingGuide,
  type CultureProfile,
  type GraphicAssetSystem,
  type MotionSystem,
  type TypographySystem,
  type UxWritingGuide,
} from './culture-type-motion-writing.js';
import type { DirectionCandidate } from './directions.js';
import {
  composeTypes,
  matrixToDimensions,
  type DistributionAxis,
  type StyleModeAxis,
} from './type-and-style.js';
import type { ComponentScale, ProjectBrief } from './types.js';
import { calculateContrastRatio, escapeHtml, slugify } from './types.js';

export interface DesignSystemBundleInput {
  brief: ProjectBrief;
  version?: string;
  scale?: ComponentScale;
  chosenDirection?: DirectionCandidate;
  brand?: BrandIdentity;
  architecture?: ComponentArchitecturePlan;
  knowledgeCatalog?: KnowledgeCatalog;
  distribution?: DistributionAxis;
  styleMode?: StyleModeAxis;
  extraDecisions?: DecisionRationale[];
}

export interface AiAgentManifest {
  schemaVersion: string;
  systemId: string;
  systemName: string;
  version: string;
  identityAnchorHash: string;
  principles: string[];
  allowedTokens: Array<{ name: string; cssVar: string; category: string; value: string }>;
  allowedComponents: Array<{
    name: string;
    category: string;
    description: string;
    variants: string[];
    requiredProps: string[];
    accessibilityRole?: string;
  }>;
  uxWriting: {
    locale: string;
    voice: string;
    toneRules: string[];
    aiCopyRules: string[];
    templates: UxWritingGuide['templates'];
  };
  antiPatterns: string[];
  consumptionProtocol: string[];
}

export interface FigmaAssetsExport {
  schemaVersion: string;
  systemName: string;
  version: string;
  collections: Array<{
    name: string;
    modes: string[];
    variables: Array<{
      name: string;
      type: 'COLOR' | 'FLOAT' | 'STRING';
      valuesByMode: Record<string, string | number>;
      description?: string;
    }>;
  }>;
  textStyles: Array<{
    name: string;
    fontFamily: string;
    fluidClamp: string;
    lineHeight: number;
    letterSpacing: string;
    fontWeight: number;
  }>;
  effectStyles: Array<{
    name: string;
    type: 'DROP_SHADOW';
    value: string;
  }>;
  componentAnatomy: Array<{
    componentName: string;
    category: string;
    slots: string[];
    variants: Record<string, string[]>;
    states: string[];
    tokenBindings: string[];
  }>;
}

export interface GeneratedBundleReport {
  outputDir: string;
  spec: DesignSystemSpec;
  brand: BrandIdentity;
  culture: CultureProfile;
  typography: TypographySystem;
  graphics: GraphicAssetSystem;
  motion: MotionSystem;
  uxWriting: UxWritingGuide;
  aiManifest: AiAgentManifest;
  dtcgTokens: Record<string, unknown>;
  figmaAssets: FigmaAssetsExport;
  writtenFiles: string[];
}

export interface CodebaseInconsistency {
  kind: 'duplicate-near-color' | 'hardcoded-radius' | 'hardcoded-spacing' | 'unstandardized-font';
  detail: string;
  occurrences: string[];
  recommendation: string;
}

export interface ExtractedCodebaseReport {
  projectDir: string;
  filesScanned: number;
  draftSpec: DesignSystemSpec;
  extractedTokensCount: number;
  extractedComponentsCount: number;
  inconsistencies: CodebaseInconsistency[];
}

export interface SystemViolation {
  filePath: string;
  line: number;
  rule: 'raw-color-literal' | 'hardcoded-radius' | 'inline-untokenized-style' | 'disallowed-component-duplication';
  severity: 'error' | 'warning';
  found: string;
  suggestion: string;
}

export interface ProjectAuditReport {
  projectDir: string;
  systemId: string;
  filesScanned: number;
  passed: boolean;
  score: number;
  violations: SystemViolation[];
  summary: string;
}

export interface MigrationGuideReport {
  fromVersion: string;
  toVersion: string;
  hasBreakingChanges: boolean;
  breakingChanges: string[];
  tokenChanges: {
    added: string[];
    removed: string[];
    changed: Array<{ name: string; before: string; after: string }>;
  };
  componentChanges: {
    added: string[];
    removed: string[];
    propChanges: Array<{ component: string; detail: string; breaking: boolean }>;
    variantChanges: Array<{ component: string; detail: string; breaking: boolean }>;
  };
  codemodHints: string[];
  markdown: string;
}

export interface MissingComponentDecision {
  requirement: string;
  strategy: 'compose-existing' | 'project-local' | 'propose-system-addition';
  composableFrom: string[];
  rationale: string;
  requiresApproval: boolean;
}

function writeTextFile(filePath: string, content: string, writtenFiles: string[]): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, 'utf8');
  writtenFiles.push(filePath);
}

function buildTokenEntries(
  brand: BrandIdentity,
  typography: TypographySystem,
  motion: MotionSystem,
  direction?: DirectionCandidate,
): TokenEntry[] {
  const palette = brand.palette;
  const radiusSm = direction ? `${direction.tokens.shape.radiusSmPx}px` : '4px';
  const radiusMd = direction ? `${direction.tokens.shape.radiusMdPx}px` : '8px';
  const radiusLg = direction ? `${direction.tokens.shape.radiusLgPx}px` : '14px';
  const cardPad = direction ? `${direction.tokens.spacing.cardPaddingPx}px` : '20px';
  const sectionGap = direction ? `${direction.tokens.spacing.sectionGapPx}px` : '32px';

  const entries: TokenEntry[] = [
    {
      id: 'color-brand-primary',
      name: 'color.brand.primary',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.primary ?? palette.primary,
      modes: { light: direction?.tokens.colors.primary ?? palette.primary, dark: palette.accent },
      description: 'Primary interactive brand color',
    },
    {
      id: 'color-brand-on-primary',
      name: 'color.brand.onPrimary',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.onPrimary ?? palette.onPrimary,
      modes: { light: direction?.tokens.colors.onPrimary ?? palette.onPrimary, dark: '#111317' },
      description: 'Foreground text/icon color on primary surface',
    },
    {
      id: 'color-brand-accent',
      name: 'color.brand.accent',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.accent ?? palette.accent,
      modes: { light: direction?.tokens.colors.accent ?? palette.accent, dark: palette.accent },
      description: 'Secondary accent highlight color',
    },
    {
      id: 'color-surface-default',
      name: 'color.surface.default',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.surface ?? palette.surface,
      modes: { light: direction?.tokens.colors.surface ?? palette.surface, dark: palette.darkSurface },
      description: 'Default page background surface',
    },
    {
      id: 'color-surface-elevated',
      name: 'color.surface.elevated',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.surfaceElevated ?? palette.surfaceElevated,
      modes: { light: direction?.tokens.colors.surfaceElevated ?? palette.surfaceElevated, dark: palette.darkSurfaceElevated },
      description: 'Elevated card/panel surface',
    },
    {
      id: 'color-surface-subtle',
      name: 'color.surface.subtle',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.surfaceSubtle ?? palette.surfaceSubtle,
      modes: { light: direction?.tokens.colors.surfaceSubtle ?? palette.surfaceSubtle, dark: palette.darkSurfaceElevated },
      description: 'Subtle secondary container surface',
    },
    {
      id: 'color-ink-primary',
      name: 'color.ink.primary',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.ink ?? palette.ink,
      modes: { light: direction?.tokens.colors.ink ?? palette.ink, dark: palette.darkInk },
      description: 'Primary readable text color',
    },
    {
      id: 'color-ink-muted',
      name: 'color.ink.muted',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.inkMuted ?? palette.inkMuted,
      modes: { light: direction?.tokens.colors.inkMuted ?? palette.inkMuted, dark: palette.darkInkMuted },
      description: 'Secondary/metadata readable text color',
    },
    {
      id: 'color-border-default',
      name: 'color.border.default',
      category: 'border',
      tier: 'semantic',
      value: direction?.tokens.colors.border ?? palette.border,
      modes: { light: direction?.tokens.colors.border ?? palette.border, dark: palette.darkBorder },
      description: 'Default hairline divider and input border color',
    },
    {
      id: 'color-status-success',
      name: 'color.status.success',
      category: 'color',
      tier: 'semantic',
      value: '#166534',
      modes: { light: '#166534', dark: '#4ADE80' },
      description: 'Accessible success status color',
    },
    {
      id: 'color-status-warning',
      name: 'color.status.warning',
      category: 'color',
      tier: 'semantic',
      value: '#92400E',
      modes: { light: '#92400E', dark: '#FBBF24' },
      description: 'Accessible warning status color',
    },
    {
      id: 'color-status-danger',
      name: 'color.status.danger',
      category: 'color',
      tier: 'semantic',
      value: '#991B1B',
      modes: { light: '#991B1B', dark: '#F87171' },
      description: 'Accessible error/destructive status color',
    },
    {
      id: 'typography-font-display',
      name: 'typography.font.display',
      category: 'typography',
      tier: 'primitive',
      value: direction?.tokens.typography.displayFont ?? typography.primaryDisplayFont.fallbackStack,
      description: 'Display heading font stack',
    },
    {
      id: 'typography-font-body',
      name: 'typography.font.body',
      category: 'typography',
      tier: 'primitive',
      value: direction?.tokens.typography.bodyFont ?? typography.primaryBodyFont.fallbackStack,
      description: 'Body copy font stack',
    },
    {
      id: 'typography-font-mono',
      name: 'typography.font.mono',
      category: 'typography',
      tier: 'primitive',
      value: typography.monoFont.fallbackStack,
      description: 'Monospace & tabular numeric font stack',
    },
    {
      id: 'typography-line-height-body',
      name: 'typography.lineHeight.body',
      category: 'typography',
      tier: 'semantic',
      value: String(typography.scale.find((s) => s.token === 'body')?.lineHeight ?? 1.6),
      description: 'Locale-calibrated body line height',
    },
    { id: 'space-1', name: 'space.1', category: 'spacing', tier: 'primitive', value: '4px' },
    { id: 'space-2', name: 'space.2', category: 'spacing', tier: 'primitive', value: '8px' },
    { id: 'space-4', name: 'space.4', category: 'spacing', tier: 'primitive', value: '16px' },
    { id: 'space-6', name: 'space.6', category: 'spacing', tier: 'primitive', value: '24px' },
    { id: 'space-8', name: 'space.8', category: 'spacing', tier: 'primitive', value: '32px' },
    { id: 'space-card-padding', name: 'space.cardPadding', category: 'spacing', tier: 'semantic', value: cardPad },
    { id: 'space-section-gap', name: 'space.sectionGap', category: 'spacing', tier: 'semantic', value: sectionGap },
    { id: 'radius-sm', name: 'radius.sm', category: 'radius', tier: 'semantic', value: radiusSm },
    { id: 'radius-md', name: 'radius.md', category: 'radius', tier: 'semantic', value: radiusMd },
    { id: 'radius-lg', name: 'radius.lg', category: 'radius', tier: 'semantic', value: radiusLg },
    { id: 'radius-pill', name: 'radius.pill', category: 'radius', tier: 'primitive', value: '9999px' },
    {
      id: 'shadow-sm',
      name: 'shadow.sm',
      category: 'shadow',
      tier: 'semantic',
      value: '0 1px 2px rgba(15, 23, 42, 0.06)',
    },
    {
      id: 'shadow-md',
      name: 'shadow.md',
      category: 'shadow',
      tier: 'semantic',
      value: '0 8px 24px rgba(15, 23, 42, 0.08)',
    },
    {
      id: 'motion-duration-fast',
      name: 'motion.duration.fast',
      category: 'motion',
      tier: 'semantic',
      value: `${motion.durationsMs.fast}ms`,
    },
    {
      id: 'motion-duration-normal',
      name: 'motion.duration.normal',
      category: 'motion',
      tier: 'semantic',
      value: `${motion.durationsMs.normal}ms`,
    },
    {
      id: 'motion-easing-standard',
      name: 'motion.easing.standard',
      category: 'motion',
      tier: 'semantic',
      value: motion.easings.standard,
    },
    {
      id: 'motion-easing-emphasized',
      name: 'motion.easing.emphasized',
      category: 'motion',
      tier: 'semantic',
      value: motion.easings.emphasized,
    },
  ];

  return entries;
}

function buildDtcgTokens(tokens: readonly TokenEntry[]): Record<string, unknown> {
  const root: Record<string, unknown> = {
    $schema: 'https://design-tokens.github.io/community-group/format/',
  };

  const dtcgTypeFor = (category: TokenEntry['category']): string => {
    switch (category) {
      case 'color':
        return 'color';
      case 'spacing':
      case 'radius':
        return 'dimension';
      case 'typography':
        return 'fontFamily';
      case 'shadow':
        return 'shadow';
      case 'motion':
        return 'duration';
      default:
        return 'other';
    }
  };

  for (const token of tokens) {
    const segments = token.name.split('.');
    let cursor = root;
    for (let i = 0; i < segments.length - 1; i += 1) {
      const seg = segments[i]!;
      if (typeof cursor[seg] !== 'object' || cursor[seg] === null) {
        cursor[seg] = {};
      }
      cursor = cursor[seg] as Record<string, unknown>;
    }
    const leafKey = segments[segments.length - 1]!;
    cursor[leafKey] = {
      $value: token.value,
      $type: token.name.includes('easing') ? 'cubicBezier' : dtcgTypeFor(token.category),
      ...(token.description ? { $description: token.description } : {}),
      ...(token.modes ? { $extensions: { 'dss.modes': token.modes } } : {}),
    };
  }

  return root;
}

function tokenNameToCssVar(name: string): string {
  return `--dss-${name.replace(/\./g, '-')}`;
}

function buildTokensCss(
  tokens: readonly TokenEntry[],
  typography: TypographySystem,
  motion: MotionSystem,
): string {
  const lightLines: string[] = [];
  const darkLines: string[] = [];

  for (const token of tokens) {
    const cssVar = tokenNameToCssVar(token.name);
    lightLines.push(`  ${cssVar}: ${String(token.value)};`);
    if (token.modes?.['dark'] !== undefined) {
      darkLines.push(`  ${cssVar}: ${String(token.modes['dark'])};`);
    }
  }

  for (const [k, v] of Object.entries(typography.cssVariables)) {
    lightLines.push(`  ${k}: ${v};`);
  }
  for (const [k, v] of Object.entries(motion.cssVariables)) {
    lightLines.push(`  ${k}: ${v};`);
  }

  return [
    `/* Generated by @dss/design-intelligence */`,
    typography.opticalSizeAdjustCss,
    '',
    ':root {',
    ...lightLines,
    '}',
    '',
    '[data-theme="dark"] {',
    ...darkLines,
    '}',
    '',
    '@media (prefers-color-scheme: dark) {',
    '  :root:not([data-theme="light"]) {',
    ...darkLines.map((line) => `  ${line}`),
    '  }',
    '}',
    '',
    typography.tabularNumsRule,
    typography.overflowAndTruncationCss,
    '',
    motion.reducedMotion.cssBlock,
    '',
  ].join('\n');
}

function renderReactComponentTsx(
  comp: ComponentSpec,
  styleMode: StyleModeAxis,
  distribution: DistributionAxis,
): string {
  const variantUnion =
    comp.variants[0]?.values.map((v) => `'${v}'`).join(' | ') || "'primary' | 'secondary'";
  const defaultVariant = comp.variants[0]?.defaultValue ?? comp.variants[0]?.values[0] ?? 'primary';
  const roleAttr = comp.accessibility?.role ? ` role="${comp.accessibility.role}"` : '';
  const isButton = comp.name === 'Button';
  const isInput = comp.name === 'Input' || comp.name === 'AmountInput';

  const headerComment = `/**
 * ${comp.name} (${comp.category})
 * Style mode: ${styleMode} | Distribution: ${distribution}
 * ${comp.description}
 */`;

  if (styleMode === 'headless') {
    return `${headerComment}
import * as React from 'react';

export interface ${comp.name}Props extends React.HTMLAttributes<HTMLElement> {
  variant?: ${variantUnion};
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  as?: keyof React.JSX.IntrinsicElements;
}

export function ${comp.name}({
  variant = '${defaultVariant}',
  size = 'md',
  disabled = false,
  className,
  children,
  ...rest
}: ${comp.name}Props): React.ReactElement {
  return (
    <${isButton ? 'button' : 'div'}
      data-dss-component="${comp.name}"
      data-headless="true"
      data-variant={variant}
      data-size={size}
      aria-disabled={disabled || undefined}${isButton ? '\n      disabled={disabled}' : ''}${roleAttr}
      className={className}
      {...(rest as Record<string, unknown>)}
    >
      {children}
    </${isButton ? 'button' : 'div'}>
  );
}
`;
  }

  if (isInput) {
    return `${headerComment}
import * as React from 'react';

export interface ${comp.name}Props extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string;
  helperText?: string;
  errorText?: string;
  variant?: ${variantUnion};
  size?: 'sm' | 'md' | 'lg';
}

export function ${comp.name}({
  label,
  helperText,
  errorText,
  variant = '${defaultVariant}',
  size = 'md',
  id,
  className,
  style,
  ...rest
}: ${comp.name}Props): React.ReactElement {
  const inputId = id ?? 'dss-${slugify(comp.name)}';
  const describedBy = errorText ? \`\${inputId}-error\` : helperText ? \`\${inputId}-helper\` : undefined;
  return (
    <div data-dss-component="${comp.name}" data-variant={variant} data-size={size} className={className}>
      {label ? (
        <label htmlFor={inputId} style={{ display: 'block', marginBottom: 'var(--dss-space-1)', color: 'var(--dss-color-ink-primary)' }}>
          {label}
        </label>
      ) : null}
      <input
        id={inputId}
        aria-invalid={Boolean(errorText) || undefined}
        aria-describedby={describedBy}
        style={{
          width: '100%',
          minHeight: '44px',
          padding: '0 var(--dss-space-4)',
          borderRadius: 'var(--dss-radius-sm)',
          border: \`1px solid \${errorText ? 'var(--dss-color-status-danger)' : 'var(--dss-color-border-default)'}\`,
          background: 'var(--dss-color-surface-elevated)',
          color: 'var(--dss-color-ink-primary)',
          fontFamily: 'var(--dss-font-body)',
          fontVariantNumeric: 'tabular-nums',
          ...style,
        }}
        {...rest}
      />
      {errorText ? (
        <span id={\`\${inputId}-error\`} role="alert" style={{ color: 'var(--dss-color-status-danger)', fontSize: 'var(--dss-text-bodySm)' }}>
          {errorText}
        </span>
      ) : helperText ? (
        <span id={\`\${inputId}-helper\`} style={{ color: 'var(--dss-color-ink-muted)', fontSize: 'var(--dss-text-bodySm)' }}>
          {helperText}
        </span>
      ) : null}
    </div>
  );
}
`;
  }

  if (isButton) {
    return `${headerComment}
import * as React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ${variantUnion};
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export function Button({
  variant = '${defaultVariant}',
  size = 'md',
  loading = false,
  disabled = false,
  className,
  style,
  children,
  ...rest
}: ButtonProps): React.ReactElement {
  const isPrimary = variant === 'primary';
  const padding = size === 'sm' ? '8px 14px' : size === 'lg' ? '14px 24px' : '11px 18px';
  return (
    <button
      type={rest.type ?? 'button'}
      data-dss-component="Button"
      data-variant={variant}
      data-size={size}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--dss-space-2)',
        minHeight: '44px',
        padding,
        borderRadius: 'var(--dss-radius-md)',
        border: isPrimary ? '1px solid var(--dss-color-brand-primary)' : '1px solid var(--dss-color-border-default)',
        background: isPrimary ? 'var(--dss-color-brand-primary)' : 'var(--dss-color-surface-elevated)',
        color: isPrimary ? 'var(--dss-color-brand-onPrimary)' : 'var(--dss-color-ink-primary)',
        fontFamily: 'var(--dss-font-body)',
        fontWeight: 600,
        cursor: disabled || loading ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.55 : 1,
        transition: 'transform var(--dss-motion-fast) var(--dss-ease-standard), opacity var(--dss-motion-fast) var(--dss-ease-standard)',
        ...style,
      }}
      {...rest}
    >
      {loading ? 'Loading...' : children}
    </button>
  );
}
`;
  }

  return `${headerComment}
import * as React from 'react';

export interface ${comp.name}Props extends React.HTMLAttributes<HTMLDivElement> {
  variant?: ${variantUnion};
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
}

export function ${comp.name}({
  variant = '${defaultVariant}',
  size = 'md',
  disabled = false,
  className,
  style,
  children,
  ...rest
}: ${comp.name}Props): React.ReactElement {
  return (
    <div
      data-dss-component="${comp.name}"
      data-variant={variant}
      data-size={size}
      aria-disabled={disabled || undefined}${roleAttr}
      className={className}
      style={{
        background: 'var(--dss-color-surface-elevated)',
        color: 'var(--dss-color-ink-primary)',
        border: '1px solid var(--dss-color-border-default)',
        borderRadius: 'var(--dss-radius-md)',
        padding: 'var(--dss-space-cardPadding)',
        fontFamily: 'var(--dss-font-body)',
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
}
`;
}

function buildFigmaAssets(
  spec: DesignSystemSpec,
  typography: TypographySystem,
): FigmaAssetsExport {
  const colorVars = spec.tokens
    .filter((t) => t.category === 'color' || t.category === 'border')
    .map((t) => ({
      name: t.name.replace(/\./g, '/'),
      type: 'COLOR' as const,
      valuesByMode: {
        Light: String(t.modes?.['light'] ?? t.value),
        Dark: String(t.modes?.['dark'] ?? t.value),
      },
      description: t.description,
    }));

  const metricVars = spec.tokens
    .filter((t) => t.category === 'spacing' || t.category === 'radius')
    .map((t) => ({
      name: t.name.replace(/\./g, '/'),
      type: 'FLOAT' as const,
      valuesByMode: {
        Default: parseFloat(String(t.value)) || 0,
      },
      description: t.description,
    }));

  return {
    schemaVersion: '1.0.0',
    systemName: spec.name,
    version: spec.version,
    collections: [
      {
        name: 'Semantic Colors',
        modes: ['Light', 'Dark'],
        variables: colorVars,
      },
      {
        name: 'Spacing & Radius',
        modes: ['Default'],
        variables: metricVars,
      },
    ],
    textStyles: typography.scale.map((s) => ({
      name: `Typography/${s.token}`,
      fontFamily: s.token === 'numeric' ? typography.monoFont.family : typography.primaryBodyFont.family,
      fluidClamp: s.fluidClamp,
      lineHeight: s.lineHeight,
      letterSpacing: s.letterSpacing,
      fontWeight: s.fontWeight,
    })),
    effectStyles: spec.tokens
      .filter((t) => t.category === 'shadow')
      .map((t) => ({
        name: `Elevation/${t.name}`,
        type: 'DROP_SHADOW',
        value: String(t.value),
      })),
    componentAnatomy: spec.components.map((c) => ({
      componentName: c.name,
      category: c.category,
      slots: c.anatomy ?? ['root', 'content'],
      variants: Object.fromEntries(c.variants.map((v) => [v.name, v.values])),
      states: c.states.map((s) => s.name),
      tokenBindings: c.tokenRefs,
    })),
  };
}

function buildDocsSiteFiles(
  spec: DesignSystemSpec,
  brand: BrandIdentity,
  typography: TypographySystem,
  graphics: GraphicAssetSystem,
  motion: MotionSystem,
  uxWriting: UxWritingGuide,
): { html: string; css: string; js: string; mdxAdapterJson: string } {
  const primaryContrast = calculateContrastRatio(brand.palette.primary, brand.palette.onPrimary);
  const bodyContrast = calculateContrastRatio(brand.palette.surface, brand.palette.ink);

  const css = `
@import url("../tokens/tokens.css");
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--dss-color-surface-default);
  color: var(--dss-color-ink-primary);
  font-family: var(--dss-font-body);
  line-height: var(--dss-body-line-height);
}
.docs-layout { display: grid; grid-template-columns: 260px 1fr; min-height: 100vh; }
.docs-sidebar {
  border-right: 1px solid var(--dss-color-border-default);
  background: var(--dss-color-surface-elevated);
  padding: 20px;
  position: sticky; top: 0; height: 100vh; overflow-y: auto;
}
.docs-search {
  width: 100%; padding: 10px 12px; margin: 16px 0;
  border-radius: var(--dss-radius-sm);
  border: 1px solid var(--dss-color-border-default);
  background: var(--dss-color-surface-default);
  color: var(--dss-color-ink-primary);
}
.docs-nav { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
.docs-nav a {
  display: block; padding: 8px 10px; border-radius: var(--dss-radius-sm);
  color: var(--dss-color-ink-primary); text-decoration: none; font-size: 0.9rem;
}
.docs-nav a:hover, .docs-nav a:focus-visible { background: var(--dss-color-surface-subtle); outline: none; }
.docs-main { padding: 32px 40px; max-width: 1040px; }
.docs-hero { padding: 28px; border-radius: var(--dss-radius-lg); background: var(--dss-color-surface-elevated); border: 1px solid var(--dss-color-border-default); margin-bottom: 28px; }
.docs-hero h1 { font-family: var(--dss-font-display); font-size: var(--dss-text-display); margin: 8px 0; }
.docs-section { margin-top: 32px; }
.playground-box {
  border: 1px solid var(--dss-color-border-default);
  border-radius: var(--dss-radius-lg);
  background: var(--dss-color-surface-elevated);
  padding: 20px;
  display: grid; gap: 16px;
}
.playground-controls { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
.playground-stage {
  padding: 28px; border-radius: var(--dss-radius-md);
  background: var(--dss-color-surface-subtle);
  display: flex; align-items: center; justify-content: center; gap: 12px;
}
.demo-btn {
  min-height: 44px; padding: 10px 18px; border-radius: var(--dss-radius-md);
  background: var(--dss-color-brand-primary); color: var(--dss-color-brand-onPrimary);
  border: 1px solid var(--dss-color-brand-primary); font-weight: 600; cursor: pointer;
  transition: transform calc(var(--dss-motion-fast) * var(--motion-scale, 1)) var(--dss-ease-standard);
}
.demo-btn[data-variant="secondary"] { background: var(--dss-color-surface-elevated); color: var(--dss-color-ink-primary); border-color: var(--dss-color-border-default); }
.demo-btn:active { transform: scale(0.96); }
.code-block { background: #14171c; color: #f1f5f9; padding: 14px; border-radius: var(--dss-radius-sm); overflow-x: auto; font-family: var(--dss-font-mono); font-size: 0.85rem; }
.token-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; }
.token-card { border: 1px solid var(--dss-color-border-default); border-radius: var(--dss-radius-md); padding: 12px; background: var(--dss-color-surface-elevated); }
.swatch { height: 34px; border-radius: var(--dss-radius-sm); border: 1px solid var(--dss-color-border-default); margin-bottom: 8px; }
.a11y-pill { display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 0.8rem; font-weight: 600; background: var(--dss-color-surface-subtle); }
@media (max-width: 820px) { .docs-layout { grid-template-columns: 1fr; } .docs-sidebar { position: static; height: auto; } .docs-main { padding: 20px; } }
`.trim();

  const js = `
(function () {
  const searchInput = document.getElementById('docs-search');
  const searchableItems = Array.from(document.querySelectorAll('[data-searchable]'));
  const variantSelect = document.getElementById('pg-variant');
  const themeToggle = document.getElementById('pg-theme');
  const motionRange = document.getElementById('pg-motion-speed');
  const motionLabel = document.getElementById('pg-motion-label');
  const previewBtn = document.getElementById('pg-preview-btn');
  const codeSnippet = document.getElementById('pg-code-snippet');
  const copyBtn = document.getElementById('pg-copy-code');
  const copyStatus = document.getElementById('pg-copy-status');

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim().toLowerCase();
      searchableItems.forEach((el) => {
        const hay = (el.getAttribute('data-searchable') || '').toLowerCase();
        el.hidden = q.length > 0 && !hay.includes(q);
      });
    });
  }

  function syncPlayground() {
    const variant = variantSelect ? variantSelect.value : 'primary';
    const speed = motionRange ? Number(motionRange.value) : 1;
    if (previewBtn) previewBtn.setAttribute('data-variant', variant);
    document.documentElement.style.setProperty('--motion-scale', String(speed));
    if (motionLabel) motionLabel.textContent = speed.toFixed(1) + 'x';
    if (codeSnippet) {
      codeSnippet.textContent = '<Button variant="' + variant + '" size="md">${escapeHtml(uxWriting.templates.cta.primary)}</Button>';
    }
  }

  if (variantSelect) variantSelect.addEventListener('change', syncPlayground);
  if (motionRange) motionRange.addEventListener('input', syncPlayground);
  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      themeToggle.textContent = next === 'dark' ? 'Switch to Light' : 'Switch to Dark';
    });
  }
  if (copyBtn && codeSnippet) {
    copyBtn.addEventListener('click', async () => {
      const text = codeSnippet.textContent || '';
      try {
        if (navigator.clipboard) await navigator.clipboard.writeText(text);
      } catch (_) {}
      if (copyStatus) copyStatus.textContent = 'Copied JSX snippet!';
    });
  }
  syncPlayground();
})();`.trim();

  const html = `<!doctype html>
<html lang="${escapeHtml(uxWriting.locale)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(spec.name)} — Design System Documentation & Playground</title>
  ${typography.webfontPreloadHtml}
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="docs-layout">
    <aside class="docs-sidebar" aria-label="Documentation navigation">
      <div>${brand.logoSvg}</div>
      <label for="docs-search" style="display:block;font-size:0.8rem;margin-top:12px;">Search components &amp; tokens</label>
      <input id="docs-search" class="docs-search" type="search" placeholder="Filter tokens, components..." />
      <nav aria-label="Sections">
        <ul class="docs-nav">
          <li><a href="#overview">Overview &amp; Identity</a></li>
          <li><a href="#playground">Interactive Playground</a></li>
          <li><a href="#accessibility">Accessibility Checker</a></li>
          <li><a href="#tokens">Design Tokens (${spec.tokens.length})</a></li>
          <li><a href="#components">Components (${spec.components.length})</a></li>
          <li><a href="#icons">SVG Icons (${graphics.icons.length})</a></li>
          <li><a href="#writing">UX Writing &amp; Motion</a></li>
        </ul>
      </nav>
    </aside>
    <main class="docs-main">
      <section id="overview" class="docs-hero">
        <span class="a11y-pill">v${escapeHtml(spec.version)} · Anchor ${escapeHtml(brand.identityAnchorHash)}</span>
        <h1>${escapeHtml(spec.name)}</h1>
        <p>${escapeHtml(brand.philosophy)}</p>
        <ul>
          ${spec.principles.map((p) => `<li>${escapeHtml(p)}</li>`).join('\n          ')}
        </ul>
      </section>

      <section id="playground" class="docs-section">
        <h2>Interactive Playground</h2>
        <div class="playground-box">
          <div class="playground-controls">
            <label>Variant
              <select id="pg-variant">
                <option value="primary">primary</option>
                <option value="secondary">secondary</option>
              </select>
            </label>
            <label>Motion Speed (<span id="pg-motion-label">1.0x</span>)
              <input id="pg-motion-speed" type="range" min="0.5" max="2" step="0.25" value="1" />
            </label>
            <button id="pg-theme" type="button" class="demo-btn" data-variant="secondary">Switch to Dark</button>
          </div>
          <div class="playground-stage">
            <button id="pg-preview-btn" type="button" class="demo-btn" data-variant="primary">${escapeHtml(uxWriting.templates.cta.primary)}</button>
          </div>
          <div>
            <pre id="pg-code-snippet" class="code-block"></pre>
            <button id="pg-copy-code" type="button" class="demo-btn" data-variant="secondary">Copy JSX</button>
            <span id="pg-copy-status" role="status" aria-live="polite" style="margin-left:8px;"></span>
          </div>
        </div>
      </section>

      <section id="accessibility" class="docs-section">
        <h2>Accessibility &amp; Contrast Report</h2>
        <p>Primary Button Contrast: <strong>${primaryContrast?.ratio ?? 'N/A'}:1</strong> (${primaryContrast?.passesAA ? 'WCAG AA Pass' : 'Review Required'})</p>
        <p>Body Text Contrast: <strong>${bodyContrast?.ratio ?? 'N/A'}:1</strong> (${bodyContrast?.passesAA ? 'WCAG AA Pass' : 'Review Required'})</p>
        <p>Reduced Motion Support: <strong>${motion.reducedMotion.mediaQuery}</strong> included in tokens.css</p>
      </section>

      <section id="tokens" class="docs-section">
        <h2>Design Tokens</h2>
        <div class="token-grid">
          ${spec.tokens
            .map(
              (t) => `<article class="token-card" data-searchable="${escapeHtml(`${t.name} ${t.category} ${String(t.value)}`)}">
            ${t.category === 'color' ? `<div class="swatch" style="background:${escapeHtml(String(t.value))}"></div>` : ''}
            <strong>${escapeHtml(t.name)}</strong>
            <div style="font-family:var(--dss-font-mono);font-size:0.8rem;">${escapeHtml(String(t.value))}</div>
          </article>`,
            )
            .join('\n          ')}
        </div>
      </section>

      <section id="components" class="docs-section">
        <h2>Components</h2>
        <div class="token-grid">
          ${spec.components
            .map(
              (c) => `<article class="token-card" data-searchable="${escapeHtml(`${c.name} ${c.category} ${c.description}`)}">
            <strong>${escapeHtml(c.name)}</strong> <small>(${escapeHtml(c.category)})</small>
            <p style="font-size:0.85rem;color:var(--dss-color-ink-muted);">${escapeHtml(c.description)}</p>
          </article>`,
            )
            .join('\n          ')}
        </div>
      </section>

      <section id="icons" class="docs-section">
        <h2>Editable SVG Icons</h2>
        <div style="display:flex;flex-wrap:wrap;gap:14px;">
          ${graphics.icons
            .map(
              (icon) => `<div data-searchable="${escapeHtml(icon.name)}" style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px;border:1px solid var(--dss-color-border-default);border-radius:var(--dss-radius-sm);min-width:76px;">${icon.svg}<small>${escapeHtml(icon.name)}</small></div>`,
            )
            .join('')}
        </div>
      </section>

      <section id="writing" class="docs-section">
        <h2>UX Writing &amp; Motion Identity</h2>
        <p><strong>Voice:</strong> ${escapeHtml(uxWriting.voice)}</p>
        <p><strong>Motion Character:</strong> ${escapeHtml(motion.character)} (fast ${motion.durationsMs.fast}ms / normal ${motion.durationsMs.normal}ms)</p>
      </section>
    </main>
  </div>
  <script src="./app.js"></script>
</body>
</html>`;

  const mdxAdapterPayload = {
    adapter: 'mdx-docs-v1',
    compatiblePlatforms: ['Docusaurus', 'Nextra', 'Storybook MDX', 'Mintlify'],
    systemName: spec.name,
    version: spec.version,
    pages: [
      {
        slug: 'overview',
        title: `${spec.name} Overview`,
        mdx: `# ${spec.name}\n\n${brand.philosophy}\n\n## Principles\n${spec.principles.map((p) => `- ${p}`).join('\n')}\n`,
      },
      ...spec.components.slice(0, 12).map((c) => ({
        slug: `components/${slugify(c.name)}`,
        title: c.name,
        mdx: `# ${c.name}\n\n${c.description}\n\n\`\`\`tsx\nimport { ${c.name} } from '../components';\n\nexport default function Demo() {\n  return <${c.name}>Example</${c.name}>;\n}\n\`\`\`\n`,
      })),
    ],
  };

  return {
    html,
    css,
    js,
    mdxAdapterJson: `${JSON.stringify(mdxAdapterPayload, null, 2)}\n`,
  };
}

function buildServiceExampleHtml(
  viewport: 'desktop' | 'mobile',
  spec: DesignSystemSpec,
  brand: BrandIdentity,
  uxWriting: UxWritingGuide,
): string {
  const width = viewport === 'desktop' ? 1280 : 390;
  return `<!doctype html>
<html lang="${escapeHtml(uxWriting.locale)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1" />
  <title>${escapeHtml(spec.name)} — ${viewport} Service Example</title>
  <link rel="stylesheet" href="../tokens/tokens.css" />
  <style>
    body { margin: 0; background: var(--dss-color-surface-default); color: var(--dss-color-ink-primary); font-family: var(--dss-font-body); }
    .example-frame { max-width: ${width}px; margin: 0 auto; padding: ${viewport === 'desktop' ? '32px' : '16px'}; }
    .example-header { display: flex; justify-content: space-between; align-items: center; padding-bottom: 16px; border-bottom: 1px solid var(--dss-color-border-default); }
    .example-grid { display: grid; grid-template-columns: ${viewport === 'desktop' ? 'repeat(3, minmax(0, 1fr))' : '1fr'}; gap: 16px; margin-top: 24px; }
    .example-card { background: var(--dss-color-surface-elevated); border: 1px solid var(--dss-color-border-default); border-radius: var(--dss-radius-md); padding: var(--dss-space-cardPadding); }
    .example-cta { min-height: 44px; padding: 10px 18px; border-radius: var(--dss-radius-md); background: var(--dss-color-brand-primary); color: var(--dss-color-brand-onPrimary); border: none; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body data-viewport="${viewport}" data-system-id="${escapeHtml(spec.id)}">
  <div class="example-frame">
    <header class="example-header">
      <div>${brand.logoSvg}</div>
      <button type="button" class="example-cta">${escapeHtml(uxWriting.templates.cta.primary)}</button>
    </header>
    <main>
      <section style="margin-top:24px;">
        <h1 style="font-family:var(--dss-font-display);font-size:var(--dss-text-h1);">${escapeHtml(spec.name)}</h1>
        <p class="dss-body-wrap" style="color:var(--dss-color-ink-muted);">${escapeHtml(brand.philosophy)}</p>
      </section>
      <section class="example-grid" aria-label="Service showcase">
        ${spec.components
          .slice(0, 3)
          .map(
            (c, i) => `<article class="example-card">
          <h2>${escapeHtml(c.name)}</h2>
          <p class="dss-body-wrap" style="color:var(--dss-color-ink-muted);">${escapeHtml(c.description)}</p>
          <div class="dss-numeric" data-numeric="true">${escapeHtml(uxWriting.formatCurrency((i + 1) * 14500))}</div>
        </article>`,
          )
          .join('\n        ')}
      </section>
    </main>
  </div>
</body>
</html>`;
}

export function generateDesignSystemBundle(
  input: DesignSystemBundleInput,
  outputDir: string,
): GeneratedBundleReport {
  const version = input.version ?? '1.0.0';
  const brand = input.brand ?? generateBrandIdentity(input.brief);
  const culture = buildCultureProfile(input.brief.locale, input.brief.domain);
  const typography = buildTypographySystem(brand, culture);
  const graphics = buildGraphicAssetSystem(brand);
  const composedType =
    input.brief.typePresetIds && input.brief.typePresetIds.length > 0
      ? composeTypes(input.brief.typePresetIds)
      : composeTypes(['product-system']);
  const distribution: DistributionAxis =
    input.distribution ?? input.brief.dimensions?.distribution ?? composedType.matrix.distribution;
  const styleMode: StyleModeAxis =
    input.styleMode ?? input.brief.dimensions?.style ?? composedType.matrix.style;
  const motion = buildMotionSystem(brand, composedType.matrix.expression);
  const uxWriting = buildUxWritingGuide(brand, culture);
  const architecture =
    input.architecture ?? planComponentArchitecture(input.brief, input.scale ?? 'adaptive');

  const tokens = buildTokenEntries(brand, typography, motion, input.chosenDirection);
  const components = architecture.toComponentSpecs();
  const systemId = slugify(brand.name);

  const defaultDecision: DecisionRationale = {
    id: `decision-${systemId}-foundation`,
    title: `${brand.name} foundational architecture and visual grammar`,
    purpose: `Deliver a cohesive ${input.brief.domain} design system calibrated for ${input.brief.locale}.`,
    chosen: `${architecture.scaleResolved} 6-layer architecture (${components.length} components) with ${typography.primaryDisplayFont.family} / ${typography.primaryBodyFont.family} and WCAG AA contrast tokens.`,
    alternatives: [
      { option: 'Generic untailored UI kit', rejectedReason: 'Lacked domain-specific components and cultural typography rules.' },
    ],
    impact: ['tokens', 'components', 'docs-site', 'figma-assets'],
    verificationStatus: 'verified',
    decidedAt: new Date().toISOString(),
  };

  const spec: DesignSystemSpec = {
    id: systemId,
    name: brand.name,
    version,
    description: brand.philosophy,
    dimensions: matrixToDimensions({
      ...composedType.matrix,
      style: styleMode,
      distribution,
    }),
    principles: [...brand.designPrinciples],
    tokens,
    components,
    decisions: [defaultDecision, ...(input.extraDecisions ?? [])],
    knowledgeVersion: input.knowledgeCatalog?.version ?? '1.0.0',
    urn: formatGraphUrn({
      scope: 'design-system',
      kind: 'Specification',
      slug: systemId,
      version,
    }),
    metadata: {
      projectId: input.brief.projectId,
      domain: input.brief.domain,
      locale: input.brief.locale,
      identityAnchorHash: brand.identityAnchorHash,
      brandFamilyId: input.brief.brandFamilyId,
      visibility: input.brief.visibility ?? 'public',
    },
  };

  const dtcgTokens = buildDtcgTokens(tokens);
  const tokensCss = buildTokensCss(tokens, typography, motion);
  const figmaAssets = buildFigmaAssets(spec, typography);

  const aiManifest: AiAgentManifest = {
    schemaVersion: '1.0.0',
    systemId: spec.id,
    systemName: spec.name,
    version: spec.version,
    identityAnchorHash: brand.identityAnchorHash,
    principles: [...spec.principles],
    allowedTokens: tokens.map((t) => ({
      name: t.name,
      cssVar: tokenNameToCssVar(t.name),
      category: t.category,
      value: String(t.value),
    })),
    allowedComponents: components.map((c) => ({
      name: c.name,
      category: c.category,
      description: c.description,
      variants: c.variants.flatMap((v) => v.values),
      requiredProps: c.props.filter((p) => p.required).map((p) => p.name),
      accessibilityRole: c.accessibility?.role,
    })),
    uxWriting: {
      locale: uxWriting.locale,
      voice: uxWriting.voice,
      toneRules: uxWriting.toneRules,
      aiCopyRules: uxWriting.aiCopyRules,
      templates: uxWriting.templates,
    },
    antiPatterns: [
      'Do not hardcode raw hex colors or magic border-radius values; reference --dss-* CSS variables.',
      'Do not recreate existing components (e.g., custom Button/Input) when a system component already exists.',
      'Do not omit prefers-reduced-motion handling or keyboard focus states.',
    ],
    consumptionProtocol: [
      '1. Inspect allowedComponents and reuse existing components before authoring new markup.',
      '2. Compose existing components first if a specialized pattern is missing.',
      '3. Apply only allowedTokens via CSS variables or DTCG token references.',
      '4. Run auditProjectAgainstSystem to verify zero token or duplication violations.',
    ],
  };

  const docs = buildDocsSiteFiles(spec, brand, typography, graphics, motion, uxWriting);
  const desktopExample = buildServiceExampleHtml('desktop', spec, brand, uxWriting);
  const mobileExample = buildServiceExampleHtml('mobile', spec, brand, uxWriting);

  const writtenFiles: string[] = [];
  mkdirSync(outputDir, { recursive: true });

  writeTextFile(path.join(outputDir, 'spec', 'design-system.spec.json'), `${JSON.stringify(spec, null, 2)}\n`, writtenFiles);
  writeTextFile(path.join(outputDir, 'spec', 'ai-manifest.json'), `${JSON.stringify(aiManifest, null, 2)}\n`, writtenFiles);
  writeTextFile(path.join(outputDir, 'tokens', 'tokens.dtcg.json'), `${JSON.stringify(dtcgTokens, null, 2)}\n`, writtenFiles);
  writeTextFile(path.join(outputDir, 'tokens', 'tokens.css'), tokensCss, writtenFiles);
  writeTextFile(path.join(outputDir, 'figma', 'figma-assets.json'), `${JSON.stringify(figmaAssets, null, 2)}\n`, writtenFiles);

  // Components + barrel index + optional registry manifest
  const exportLines: string[] = [];
  const emittedComponents = components.slice(0, Math.min(components.length, 24));
  for (const comp of emittedComponents) {
    const tsx = renderReactComponentTsx(comp, styleMode, distribution);
    writeTextFile(path.join(outputDir, 'components', `${comp.name}.tsx`), tsx, writtenFiles);
    exportLines.push(`export { ${comp.name} } from './${comp.name}.js';`);
    exportLines.push(`export type { ${comp.name}Props } from './${comp.name}.js';`);
  }
  writeTextFile(path.join(outputDir, 'components', 'index.ts'), `${exportLines.join('\n')}\n`, writtenFiles);

  if (distribution === 'registry' || distribution === 'source-copy') {
    const registryManifest = {
      schemaVersion: '1.0.0',
      distribution,
      styleMode,
      items: emittedComponents.map((c) => ({
        name: c.name,
        file: `components/${c.name}.tsx`,
        category: c.category,
        tokens: c.tokenRefs,
      })),
    };
    writeTextFile(
      path.join(outputDir, 'components', 'registry.json'),
      `${JSON.stringify(registryManifest, null, 2)}\n`,
      writtenFiles,
    );
  }

  // Docs site + platform adapter
  writeTextFile(path.join(outputDir, 'docs-site', 'index.html'), docs.html, writtenFiles);
  writeTextFile(path.join(outputDir, 'docs-site', 'styles.css'), docs.css, writtenFiles);
  writeTextFile(path.join(outputDir, 'docs-site', 'app.js'), docs.js, writtenFiles);
  writeTextFile(
    path.join(outputDir, 'docs-site', 'platform-adapters', 'mdx-docs.json'),
    docs.mdxAdapterJson,
    writtenFiles,
  );

  // Service example screens
  writeTextFile(path.join(outputDir, 'examples', 'desktop.html'), desktopExample, writtenFiles);
  writeTextFile(path.join(outputDir, 'examples', 'mobile.html'), mobileExample, writtenFiles);

  return {
    outputDir,
    spec,
    brand,
    culture,
    typography,
    graphics,
    motion,
    uxWriting,
    aiManifest,
    dtcgTokens,
    figmaAssets,
    writtenFiles,
  };
}

function collectSourceFiles(dir: string, extensions: ReadonlySet<string>): string[] {
  const results: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current)) {
      if (entry === 'node_modules' || entry === 'dist' || entry === '.git') continue;
      const full = path.join(current, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (extensions.has(path.extname(entry).toLowerCase())) {
        results.push(full);
      }
    }
  };
  walk(dir);
  return results.sort();
}

export function extractFromCodebase(projectDir: string): ExtractedCodebaseReport {
  const files = collectSourceFiles(projectDir, new Set(['.css', '.scss', '.ts', '.tsx', '.js', '.jsx']));
  const tokenMap = new Map<string, TokenEntry>();
  const componentMap = new Map<string, ComponentSpec>();
  const rawHexOccurrences = new Map<string, string[]>();
  const rawRadiiOccurrences = new Map<string, string[]>();
  const rawFontFamilies = new Set<string>();

  for (const filePath of files) {
    const content = readFileSync(filePath, 'utf8');
    const rel = path.relative(projectDir, filePath);

    // 1. CSS custom properties
    for (const match of content.matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*([^;}\n]+);/g)) {
      const varName = match[1]!;
      const value = match[2]!.trim();
      const normalizedName = varName.replace(/^--/, '').replace(/-/g, '.');
      const category: TokenEntry['category'] =
        /color|bg|ink|surface|primary|accent/i.test(varName) || /^#|rgb|hsl/i.test(value)
          ? 'color'
          : /radius/i.test(varName)
            ? 'radius'
            : /space|gap|pad/i.test(varName)
              ? 'spacing'
              : /font/i.test(varName)
                ? 'typography'
                : /duration|ease|motion/i.test(varName)
                  ? 'motion'
                  : 'custom';
      if (!tokenMap.has(normalizedName)) {
        tokenMap.set(normalizedName, {
          id: slugify(normalizedName),
          name: normalizedName,
          category,
          tier: 'semantic',
          value,
          description: `Extracted from ${rel}`,
        });
      }
    }

    // 2. Raw hex colors
    for (const match of content.matchAll(/#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g)) {
      const hex = match[0].toLowerCase();
      const list = rawHexOccurrences.get(hex) ?? [];
      list.push(rel);
      rawHexOccurrences.set(hex, list);
    }

    // 3. Border radii
    for (const match of content.matchAll(/border-?radius\s*[:=]\s*['"]?(\d+px)/gi)) {
      const val = match[1]!;
      const list = rawRadiiOccurrences.get(val) ?? [];
      list.push(rel);
      rawRadiiOccurrences.set(val, list);
    }

    // 4. Font families
    for (const match of content.matchAll(/font-family\s*:\s*([^;}\n]+)/gi)) {
      rawFontFamilies.add(match[1]!.trim());
    }

    // 5. Exported React/UI components
    for (const match of content.matchAll(/export\s+(?:default\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\b/g)) {
      const compName = match[1]!;
      if (!componentMap.has(compName)) {
        componentMap.set(compName, {
          id: slugify(compName),
          name: compName,
          category: 'component',
          description: `Extracted component from ${rel}`,
          props: [{ name: 'className', type: 'string', required: false }],
          variants: [{ name: 'variant', values: ['default'], defaultValue: 'default' }],
          states: [{ name: 'default' }],
          tokenRefs: [],
        });
      }
    }
  }

  // Promote discovered raw hex colors into primitive tokens if not already captured
  let colorIdx = 1;
  for (const [hex, occ] of rawHexOccurrences.entries()) {
    const alreadyExists = [...tokenMap.values()].some((t) => String(t.value).toLowerCase() === hex);
    if (!alreadyExists) {
      const name = `color.extracted.${colorIdx}`;
      colorIdx += 1;
      tokenMap.set(name, {
        id: slugify(name),
        name,
        category: 'color',
        tier: 'primitive',
        value: hex,
        description: `Discovered raw color in ${occ[0]}`,
      });
    }
  }

  const inconsistencies: CodebaseInconsistency[] = [];
  if (rawHexOccurrences.size >= 4) {
    inconsistencies.push({
      kind: 'duplicate-near-color',
      detail: `Found ${rawHexOccurrences.size} distinct hardcoded hex literals across source files.`,
      occurrences: [...rawHexOccurrences.entries()].map(([hex, filesList]) => `${hex} (${filesList.length}x)`),
      recommendation: 'Consolidate raw hex colors into semantic CSS custom properties.',
    });
  }
  if (rawRadiiOccurrences.size >= 3) {
    inconsistencies.push({
      kind: 'hardcoded-radius',
      detail: `Found ${rawRadiiOccurrences.size} different hardcoded border-radius values (${[...rawRadiiOccurrences.keys()].join(', ')}).`,
      occurrences: [...rawRadiiOccurrences.keys()],
      recommendation: 'Normalize radii onto a 3-step scale (radius.sm / radius.md / radius.lg).',
    });
  }
  if (rawFontFamilies.size >= 3) {
    inconsistencies.push({
      kind: 'unstandardized-font',
      detail: `Found ${rawFontFamilies.size} distinct font-family declarations.`,
      occurrences: [...rawFontFamilies],
      recommendation: 'Standardize onto display, body, and mono typography tokens.',
    });
  }

  const systemName = `${path.basename(projectDir)} Extracted System`;
  const draftSpec: DesignSystemSpec = {
    id: slugify(systemName),
    name: systemName,
    version: '0.1.0-draft',
    description: `Draft design system extracted from ${projectDir}`,
    principles: ['Consolidate extracted raw values into governed semantic tokens'],
    tokens: [...tokenMap.values()],
    components: [...componentMap.values()],
    decisions: [
      {
        id: 'decision-extraction',
        title: 'Initial codebase extraction',
        purpose: 'Establish baseline inventory of existing tokens, components, and inconsistencies.',
        chosen: `Extracted ${tokenMap.size} tokens and ${componentMap.size} components from ${files.length} files.`,
        alternatives: [],
        impact: ['tokens', 'components'],
        verificationStatus: 'stale',
        decidedAt: new Date().toISOString(),
      },
    ],
  };

  return {
    projectDir,
    filesScanned: files.length,
    draftSpec,
    extractedTokensCount: tokenMap.size,
    extractedComponentsCount: componentMap.size,
    inconsistencies,
  };
}

export function auditProjectAgainstSystem(
  projectDir: string,
  spec: DesignSystemSpec,
): ProjectAuditReport {
  const files = collectSourceFiles(projectDir, new Set(['.css', '.scss', '.ts', '.tsx', '.js', '.jsx']));
  const violations: SystemViolation[] = [];
  const knownComponentNames = new Set(spec.components.map((c) => c.name));

  for (const filePath of files) {
    const rel = path.relative(projectDir, filePath);
    // Skip generated token definitions themselves
    if (rel.endsWith('tokens.css') || rel.endsWith('tokens.dtcg.json')) continue;

    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i]!;
      const lineNum = i + 1;

      // 1. Raw hex color literal outside var(--dss-...)
      const hexMatches = lineText.match(/#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g);
      if (hexMatches && !lineText.includes('--dss-')) {
        for (const hex of hexMatches) {
          violations.push({
            filePath: rel,
            line: lineNum,
            rule: 'raw-color-literal',
            severity: 'error',
            found: hex,
            suggestion: 'Replace raw hex literal with an approved semantic token such as var(--dss-color-brand-primary) or var(--dss-color-ink-primary).',
          });
        }
      }

      // 2. Hardcoded border-radius literal
      const radiusMatch = lineText.match(/border-?[rR]adius\s*[:=]\s*['"]?(\d+px)/);
      if (radiusMatch && !lineText.includes('var(--dss-radius')) {
        violations.push({
          filePath: rel,
          line: lineNum,
          rule: 'hardcoded-radius',
          severity: 'warning',
          found: radiusMatch[0],
          suggestion: 'Use var(--dss-radius-sm), var(--dss-radius-md), or var(--dss-radius-lg).',
        });
      }

      // 3. Untokenized inline style with pixel spacing/color
      if (/style=\{\{[^}]*(?:padding|margin|background|color)\s*:\s*['"](?!var\(--dss-)/i.test(lineText)) {
        violations.push({
          filePath: rel,
          line: lineNum,
          rule: 'inline-untokenized-style',
          severity: 'warning',
          found: lineText.trim().slice(0, 80),
          suggestion: 'Bind inline style values to --dss-* CSS custom properties.',
        });
      }

      // 4. Disallowed component duplication
      const dupDecl = lineText.match(/(?:export\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\b/);
      if (dupDecl?.[1] && knownComponentNames.has(dupDecl[1])) {
        violations.push({
          filePath: rel,
          line: lineNum,
          rule: 'disallowed-component-duplication',
          severity: 'error',
          found: `Re-declared "${dupDecl[1]}"`,
          suggestion: `Import and reuse "${dupDecl[1]}" from "${spec.name}" instead of creating a duplicate implementation.`,
        });
      }
    }
  }

  const errorCount = violations.filter((v) => v.severity === 'error').length;
  const warningCount = violations.filter((v) => v.severity === 'warning').length;
  const score = Math.max(0, 100 - errorCount * 15 - warningCount * 5);

  return {
    projectDir,
    systemId: spec.id,
    filesScanned: files.length,
    passed: errorCount === 0 && violations.length === 0,
    score,
    violations,
    summary:
      violations.length === 0
        ? `All ${files.length} scanned files comply with ${spec.name} (${spec.version}).`
        : `Found ${violations.length} violations (${errorCount} errors, ${warningCount} warnings) across ${files.length} files.`,
  };
}

export function generateMigrationGuide(
  oldSpec: DesignSystemSpec,
  newSpec: DesignSystemSpec,
): MigrationGuideReport {
  const oldTokens = new Map(oldSpec.tokens.map((t) => [t.name, t]));
  const newTokens = new Map(newSpec.tokens.map((t) => [t.name, t]));

  const addedTokens: string[] = [];
  const removedTokens: string[] = [];
  const changedTokens: Array<{ name: string; before: string; after: string }> = [];
  const breakingChanges: string[] = [];
  const codemodHints: string[] = [];

  for (const [name, token] of newTokens.entries()) {
    const prev = oldTokens.get(name);
    if (!prev) {
      addedTokens.push(name);
    } else if (JSON.stringify(prev.value) !== JSON.stringify(token.value)) {
      changedTokens.push({ name, before: String(prev.value), after: String(token.value) });
    }
  }
  for (const name of oldTokens.keys()) {
    if (!newTokens.has(name)) {
      removedTokens.push(name);
      breakingChanges.push(`Removed token "${name}" (CSS var ${tokenNameToCssVar(name)}).`);
      codemodHints.push(`Search and replace "${tokenNameToCssVar(name)}" with its replacement token in ${newSpec.version}.`);
    }
  }

  const oldComps = new Map(oldSpec.components.map((c) => [c.name, c]));
  const newComps = new Map(newSpec.components.map((c) => [c.name, c]));

  const addedComponents: string[] = [];
  const removedComponents: string[] = [];
  const propChanges: Array<{ component: string; detail: string; breaking: boolean }> = [];
  const variantChanges: Array<{ component: string; detail: string; breaking: boolean }> = [];

  for (const [name, nextComp] of newComps.entries()) {
    const prevComp = oldComps.get(name);
    if (!prevComp) {
      addedComponents.push(name);
      continue;
    }

    const prevProps = new Map(prevComp.props.map((p) => [p.name, p]));
    const nextProps = new Map(nextComp.props.map((p) => [p.name, p]));

    for (const [propName, nextProp] of nextProps.entries()) {
      const prevProp = prevProps.get(propName);
      if (!prevProp) {
        const breaking = Boolean(nextProp.required);
        const detail = `Added ${breaking ? 'required ' : ''}prop "${propName}: ${nextProp.type}"`;
        propChanges.push({ component: name, detail, breaking });
        if (breaking) {
          breakingChanges.push(`${name}: ${detail}`);
        }
      } else if (prevProp.type !== nextProp.type) {
        const detail = `Changed prop "${propName}" type from "${prevProp.type}" to "${nextProp.type}"`;
        propChanges.push({ component: name, detail, breaking: true });
        breakingChanges.push(`${name}: ${detail}`);
      }
    }

    for (const propName of prevProps.keys()) {
      if (!nextProps.has(propName)) {
        const detail = `Removed prop "${propName}"`;
        propChanges.push({ component: name, detail, breaking: true });
        breakingChanges.push(`${name}: ${detail}`);
      }
    }

    // Variant value removals
    const prevVariants = new Map(prevComp.variants.map((v) => [v.name, new Set(v.values)]));
    for (const nextVar of nextComp.variants) {
      const prevSet = prevVariants.get(nextVar.name);
      if (!prevSet) {
        variantChanges.push({ component: name, detail: `Added variant axis "${nextVar.name}"`, breaking: false });
        continue;
      }
      const nextSet = new Set(nextVar.values);
      for (const oldVal of prevSet) {
        if (!nextSet.has(oldVal)) {
          const detail = `Removed variant value "${nextVar.name}=${oldVal}"`;
          variantChanges.push({ component: name, detail, breaking: true });
          breakingChanges.push(`${name}: ${detail}`);
          codemodHints.push(`Replace <${name} ${nextVar.name}="${oldVal}"> with "${nextVar.defaultValue ?? nextVar.values[0] ?? 'default'}".`);
        }
      }
    }
  }

  for (const name of oldComps.keys()) {
    if (!newComps.has(name)) {
      removedComponents.push(name);
      breakingChanges.push(`Removed component "${name}".`);
    }
  }

  const markdown = [
    `# Migration Guide: ${oldSpec.name} (${oldSpec.version} → ${newSpec.version})`,
    '',
    `## Breaking Changes (${breakingChanges.length})`,
    breakingChanges.length > 0
      ? breakingChanges.map((b) => `- ${b}`).join('\n')
      : '- None detected.',
    '',
    '## Token Changes',
    `- Added (${addedTokens.length}): ${addedTokens.join(', ') || 'None'}`,
    `- Removed (${removedTokens.length}): ${removedTokens.join(', ') || 'None'}`,
    `- Modified (${changedTokens.length}): ${changedTokens.map((c) => `${c.name} (${c.before} -> ${c.after})`).join(', ') || 'None'}`,
    '',
    '## Component API Changes',
    `- Added components: ${addedComponents.join(', ') || 'None'}`,
    `- Removed components: ${removedComponents.join(', ') || 'None'}`,
    ...propChanges.map((p) => `- ${p.component}: ${p.detail}${p.breaking ? ' **[BREAKING]**' : ''}`),
    ...variantChanges.map((v) => `- ${v.component}: ${v.detail}${v.breaking ? ' **[BREAKING]**' : ''}`),
    '',
    '## Recommended Migration Steps',
    ...(codemodHints.length > 0 ? codemodHints.map((h, idx) => `${idx + 1}. ${h}`) : ['1. Update package version and run visual + accessibility verification.']),
    '',
  ].join('\n');

  return {
    fromVersion: oldSpec.version,
    toVersion: newSpec.version,
    hasBreakingChanges: breakingChanges.length > 0,
    breakingChanges,
    tokenChanges: {
      added: addedTokens,
      removed: removedTokens,
      changed: changedTokens,
    },
    componentChanges: {
      added: addedComponents,
      removed: removedComponents,
      propChanges,
      variantChanges,
    },
    codemodHints,
    markdown,
  };
}

export function evaluateMissingComponentRequest(
  requirement: { name: string; description: string; reusableAcrossProjects?: boolean },
  spec: DesignSystemSpec,
): MissingComponentDecision {
  const existingNames = new Set(spec.components.map((c) => c.name.toLowerCase()));
  const text = `${requirement.name} ${requirement.description}`.toLowerCase();

  // Check if composable from existing primitives/components first (Q27 C -> D)
  const composableFrom: string[] = [];
  if (/date|range|calendar/i.test(text)) {
    if (existingNames.has('popover') || existingNames.has('dialog')) composableFrom.push('Popover');
    if (existingNames.has('input')) composableFrom.push('Input');
    if (existingNames.has('button')) composableFrom.push('Button');
  } else if (/confirm|modal|sheet|drawer/i.test(text)) {
    if (existingNames.has('dialog')) composableFrom.push('Dialog');
    if (existingNames.has('button')) composableFrom.push('Button');
  } else if (/search|filter/i.test(text)) {
    if (existingNames.has('input')) composableFrom.push('Input');
    if (existingNames.has('select')) composableFrom.push('Select');
    if (existingNames.has('badge')) composableFrom.push('Badge');
  }

  if (composableFrom.length >= 2 && !requirement.reusableAcrossProjects) {
    return {
      requirement: requirement.name,
      strategy: 'compose-existing',
      composableFrom,
      rationale: `Can be composed cleanly from existing components (${composableFrom.join(' + ')}) without expanding shared system surface.`,
      requiresApproval: false,
    };
  }

  if (requirement.reusableAcrossProjects) {
    return {
      requirement: requirement.name,
      strategy: 'propose-system-addition',
      composableFrom,
      rationale: `High cross-project reuse value: propose "${requirement.name}" for verification and approval into ${spec.name}.`,
      requiresApproval: true,
    };
  }

  return {
    requirement: requirement.name,
    strategy: 'project-local',
    composableFrom,
    rationale: `One-off requirement: implement locally in the consuming project using approved --dss-* tokens without polluting the shared system.`,
    requiresApproval: false,
  };
}

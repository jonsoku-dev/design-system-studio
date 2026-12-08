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
  type AntiSlopAuditReport,
  ARCHETYPE_PROFILES,
  auditAntiSlop,
  type DesignArchetypeId,
  generateDesignMd,
  generateShadcnComponentsJson,
  generateShadcnRegistryManifest,
  generateTailwindV4ThemeCss,
  selectArchetypesForDomain,
} from './anti-slop.js';
import {
  type BrandIdentity,
  type ComponentArchitecturePlan,
  generateBrandIdentity,
  planComponentArchitecture,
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
import { buildSharedServiceContent, type DirectionCandidate } from './directions.js';
import {
  assertSafeRegularWriteTarget,
  buildMitLicenseText,
  buildNpmIgnoreText,
  buildNpmPackageManifest,
  buildNpmPackageReadme,
  buildTsconfigBuildJson,
  ensureSafeWriteRootDir,
} from './npm-publisher.js';
import {
  composeTypes,
  type DistributionAxis,
  matrixToDimensions,
  type StyleModeAxis,
} from './type-and-style.js';
import type { ComponentScale, LocaleCode, ProjectBrief } from './types.js';
import { calculateContrastRatio, escapeHtml, parseHexColor, slugify } from './types.js';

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
  npmPackageName?: string;
  extraDecisions?: DecisionRationale[];
  tokenOverrides?: readonly TokenEntry[];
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
  antiSlopAudit: AntiSlopAuditReport;
  designMdPath: string;
  tailwindV4CssPath: string;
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
  rule:
    | 'raw-color-literal'
    | 'hardcoded-radius'
    | 'inline-untokenized-style'
    | 'disallowed-component-duplication';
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

function writeTextFile(
  rootDir: string,
  filePath: string,
  content: string,
  writtenFiles: string[],
): void {
  const safeTarget = assertSafeRegularWriteTarget(rootDir, filePath);
  const canonicalRoot = assertSafeRegularWriteTarget(rootDir, rootDir, { allowDirectory: true });
  const parentDir = path.dirname(safeTarget);
  if (parentDir !== canonicalRoot) {
    assertSafeRegularWriteTarget(rootDir, parentDir, { allowDirectory: true });
    mkdirSync(parentDir, { recursive: true });
  }
  const verifiedTarget = assertSafeRegularWriteTarget(rootDir, safeTarget);
  writeFileSync(verifiedTarget, content, 'utf8');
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
      modes: {
        light: direction?.tokens.colors.surface ?? palette.surface,
        dark: palette.darkSurface,
      },
      description: 'Default page background surface',
    },
    {
      id: 'color-surface-elevated',
      name: 'color.surface.elevated',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.surfaceElevated ?? palette.surfaceElevated,
      modes: {
        light: direction?.tokens.colors.surfaceElevated ?? palette.surfaceElevated,
        dark: palette.darkSurfaceElevated,
      },
      description: 'Elevated card/panel surface',
    },
    {
      id: 'color-surface-subtle',
      name: 'color.surface.subtle',
      category: 'color',
      tier: 'semantic',
      value: direction?.tokens.colors.surfaceSubtle ?? palette.surfaceSubtle,
      modes: {
        light: direction?.tokens.colors.surfaceSubtle ?? palette.surfaceSubtle,
        dark: palette.darkSurfaceElevated,
      },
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
      modes: {
        light: direction?.tokens.colors.inkMuted ?? palette.inkMuted,
        dark: palette.darkInkMuted,
      },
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
      value:
        direction?.tokens.typography.displayFont ?? typography.primaryDisplayFont.fallbackStack,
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
    {
      id: 'space-card-padding',
      name: 'space.cardPadding',
      category: 'spacing',
      tier: 'semantic',
      value: cardPad,
    },
    {
      id: 'space-section-gap',
      name: 'space.sectionGap',
      category: 'spacing',
      tier: 'semantic',
      value: sectionGap,
    },
    { id: 'radius-sm', name: 'radius.sm', category: 'radius', tier: 'semantic', value: radiusSm },
    { id: 'radius-md', name: 'radius.md', category: 'radius', tier: 'semantic', value: radiusMd },
    { id: 'radius-lg', name: 'radius.lg', category: 'radius', tier: 'semantic', value: radiusLg },
    {
      id: 'radius-pill',
      name: 'radius.pill',
      category: 'radius',
      tier: 'primitive',
      value: '9999px',
    },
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

function localizedLoadingLabel(locale: LocaleCode): string {
  const normalized = locale.toLowerCase();
  if (normalized.startsWith('ko')) return '로딩 중...';
  if (normalized.startsWith('ja')) return '読み込み中...';
  return 'Loading...';
}

function renderReactComponentTsx(
  comp: ComponentSpec,
  styleMode: StyleModeAxis,
  distribution: DistributionAxis,
  locale: LocaleCode = 'en-US',
): string {
  const variantUnion =
    comp.variants[0]?.values.map((v) => `'${v}'`).join(' | ') || "'primary' | 'secondary'";
  const defaultVariant = comp.variants[0]?.defaultValue ?? comp.variants[0]?.values[0] ?? 'primary';
  const roleAttr = comp.accessibility?.role ? ` role="${comp.accessibility.role}"` : '';
  const isButton = comp.name === 'Button';
  const isInput = comp.name === 'Input' || comp.name === 'AmountInput';
  const isDialog = comp.name === 'Dialog';
  const isTabs = comp.name === 'Tabs';
  const isSelect = comp.name === 'Select';
  const isHeadless = styleMode === 'headless';
  const isSourceCopy = distribution === 'source-copy';
  const cnImport = isSourceCopy ? `\nimport { cn } from './utils.js';` : '';
  const cnExpr = (baseClass: string) =>
    isSourceCopy
      ? `cn('${baseClass}', className)`
      : `['${baseClass}', className].filter(Boolean).join(' ')`;

  const headerComment = `/**
 * ${comp.name} (${comp.category})
 * Style mode: ${styleMode} | Distribution: ${distribution}${isSourceCopy ? '\n * Self-contained copy-paste component: edit freely after copying into your repository.' : ''}
 * ${comp.description}
 */`;

  if (isDialog) {
    return `${headerComment}
import * as React from 'react';
import { useEffect, useId, useRef, useState } from 'react';${cnImport}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface DialogProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  trigger?: React.ReactNode;
  closeLabel?: string;
  closeOnBackdropClick?: boolean;
  variant?: ${variantUnion};
  size?: 'sm' | 'md' | 'lg';
}

export function Dialog({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  title,
  description,
  trigger,
  closeLabel = 'Close',
  closeOnBackdropClick = true,
  variant = '${defaultVariant}',
  size = 'md',
  className,
  style,
  children,
  ...rest
}: DialogProps): React.ReactElement {
  const [uncontrolledOpen, setUncontrolledOpen] = useState<boolean>(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const baseId = useId();
  const titleId = \`\${baseId}-title\`;
  const descriptionId = \`\${baseId}-description\`;

  const setOpen = (next: boolean): void => {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      const panel = panelRef.current;
      if (panel) {
        const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
        (focusables[0] ?? panel).focus();
      }
      return () => {
        previousFocusRef.current?.focus();
      };
    }
    return undefined;
  }, [open]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key === 'Tab' && panelRef.current) {
      const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (!active || active === first || !panelRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panelRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (closeOnBackdropClick && event.target === event.currentTarget) {
      setOpen(false);
    }
  };

  return (
    <>
      {trigger ? (
        <span onClick={() => setOpen(true)} style={{ display: 'inline-block' }}>
          {trigger}
        </span>
      ) : null}
      {open ? (
        <div
          data-dss-component="DialogBackdrop"
          data-headless={${isHeadless ? "'true'" : 'undefined'}}
          onClick={handleBackdropClick}
          onKeyDown={handleKeyDown}
          style={${
            isHeadless
              ? 'undefined'
              : `{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(15, 23, 42, 0.48)',
            padding: 'var(--dss-space-4, 16px)',
            zIndex: 50,
          }`
          }}
        >
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            aria-describedby={description ? descriptionId : undefined}
            tabIndex={-1}
            data-dss-component="Dialog"
            data-headless={${isHeadless ? "'true'" : 'undefined'}}
            data-variant={variant}
            data-size={size}
            className={${cnExpr('dss-dialog')}}
            style={${
              isHeadless
                ? 'style'
                : `{
              width: '100%',
              maxWidth: size === 'sm' ? '400px' : size === 'lg' ? '680px' : '520px',
              background: 'var(--dss-color-surface-elevated, #FFFFFF)',
              color: 'var(--dss-color-ink-primary, #111827)',
              border: '1px solid var(--dss-color-border-default, #D1D5DB)',
              borderRadius: 'var(--dss-radius-lg, 12px)',
              padding: 'var(--dss-space-6, 24px)',
              boxShadow: 'var(--dss-shadow-md, 0 12px 32px rgba(15, 23, 42, 0.16))',
              fontFamily: 'var(--dss-font-body, system-ui, sans-serif)',
              ...style,
            }`
            }}
            {...rest}
          >
            <div style={${isHeadless ? 'undefined' : `{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }`}}>
              <div>
                {title ? <h2 id={titleId} style={${isHeadless ? 'undefined' : `{ margin: 0, fontSize: '1.15rem' }`}}>{title}</h2> : null}
                {description ? <p id={descriptionId} style={${isHeadless ? 'undefined' : `{ margin: '6px 0 0', color: 'var(--dss-color-ink-muted, #4B5563)' }`}}>{description}</p> : null}
              </div>
              <button
                type="button"
                aria-label={closeLabel}
                onClick={() => setOpen(false)}
                style={${isHeadless ? 'undefined' : `{ minWidth: '36px', minHeight: '36px', border: '1px solid var(--dss-color-border-default, #D1D5DB)', borderRadius: 'var(--dss-radius-sm, 6px)', background: 'transparent', color: 'inherit', cursor: 'pointer' }`}}
              >
                ×
              </button>
            </div>
            <div style={${isHeadless ? 'undefined' : `{ marginTop: 'var(--dss-space-4, 16px)' }`}}>{children}</div>
          </div>
        </div>
      ) : null}
    </>
  );
}
`;
  }

  if (isTabs) {
    return `${headerComment}
import * as React from 'react';
import { useId, useRef, useState } from 'react';${cnImport}

export interface TabItem {
  id: string;
  label: React.ReactNode;
  content: React.ReactNode;
  disabled?: boolean;
}

export interface TabsProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange'> {
  items: readonly TabItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  orientation?: 'horizontal' | 'vertical';
  variant?: ${variantUnion};
  size?: 'sm' | 'md' | 'lg';
}

export function Tabs({
  items,
  value: controlledValue,
  defaultValue,
  onValueChange,
  orientation = 'horizontal',
  variant = '${defaultVariant}',
  size = 'md',
  className,
  style,
  ...rest
}: TabsProps): React.ReactElement {
  const firstEnabledId = items.find((item) => !item.disabled)?.id ?? items[0]?.id ?? '';
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(defaultValue ?? firstEnabledId);
  const isControlled = controlledValue !== undefined;
  const activeId = isControlled ? controlledValue : uncontrolledValue;
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const baseId = useId();

  const selectTab = (nextId: string, focusIndex?: number): void => {
    if (!isControlled) setUncontrolledValue(nextId);
    onValueChange?.(nextId);
    if (focusIndex !== undefined) {
      tabRefs.current[focusIndex]?.focus();
    }
  };

  const findNextEnabledIndex = (startIndex: number, step: 1 | -1): number => {
    if (items.length === 0) return -1;
    for (let offset = 1; offset <= items.length; offset += 1) {
      const idx = (startIndex + step * offset + items.length) % items.length;
      if (!items[idx]?.disabled) return idx;
    }
    return startIndex;
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, currentIndex: number): void => {
    let targetIndex = -1;
    if (event.key === 'ArrowRight' || (orientation === 'vertical' && event.key === 'ArrowDown')) {
      targetIndex = findNextEnabledIndex(currentIndex, 1);
    } else if (event.key === 'ArrowLeft' || (orientation === 'vertical' && event.key === 'ArrowUp')) {
      targetIndex = findNextEnabledIndex(currentIndex, -1);
    } else if (event.key === 'Home') {
      targetIndex = items.findIndex((item) => !item.disabled);
    } else if (event.key === 'End') {
      for (let i = items.length - 1; i >= 0; i -= 1) {
        if (!items[i]?.disabled) {
          targetIndex = i;
          break;
        }
      }
    }

    if (targetIndex >= 0 && items[targetIndex]) {
      event.preventDefault();
      selectTab(items[targetIndex]!.id, targetIndex);
    }
  };

  return (
    <div
      data-dss-component="Tabs"
      data-headless={${isHeadless ? "'true'" : 'undefined'}}
      data-variant={variant}
      data-size={size}
      className={${cnExpr('dss-tabs')}}
      style={${isHeadless ? 'style' : `{ fontFamily: 'var(--dss-font-body, system-ui, sans-serif)', ...style }`}}
      {...rest}
    >
      <div
        role="tablist"
        aria-orientation={orientation}
        style={${
          isHeadless
            ? 'undefined'
            : `{
          display: 'flex',
          flexDirection: orientation === 'vertical' ? 'column' : 'row',
          gap: 'var(--dss-space-2, 8px)',
          borderBottom: orientation === 'horizontal' ? '1px solid var(--dss-color-border-default, #D1D5DB)' : undefined,
          paddingBottom: '4px',
        }`
        }}
      >
        {items.map((item, idx) => {
          const isSelected = item.id === activeId;
          const tabId = \`\${baseId}-tab-\${item.id}\`;
          const panelId = \`\${baseId}-panel-\${item.id}\`;
          return (
            <button
              key={item.id}
              ref={(el: HTMLButtonElement | null) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={tabId}
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              disabled={item.disabled}
              onClick={() => selectTab(item.id)}
              onKeyDown={(event: React.KeyboardEvent<HTMLButtonElement>) => handleKeyDown(event as unknown as React.KeyboardEvent<HTMLDivElement>, idx)}
              style={${
                isHeadless
                  ? 'undefined'
                  : `{
                minHeight: '40px',
                padding: size === 'sm' ? '6px 12px' : size === 'lg' ? '10px 20px' : '8px 16px',
                border: 'none',
                borderBottom: isSelected ? '2px solid var(--dss-color-brand-primary, #1D3557)' : '2px solid transparent',
                background: isSelected ? 'var(--dss-color-surface-subtle, #F3F4F6)' : 'transparent',
                color: isSelected ? 'var(--dss-color-ink-primary, #111827)' : 'var(--dss-color-ink-muted, #4B5563)',
                borderRadius: 'var(--dss-radius-sm, 6px)',
                fontWeight: isSelected ? 600 : 500,
                cursor: item.disabled ? 'not-allowed' : 'pointer',
                opacity: item.disabled ? 0.5 : 1,
              }`
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {items.map((item) => {
        const isSelected = item.id === activeId;
        const tabId = \`\${baseId}-tab-\${item.id}\`;
        const panelId = \`\${baseId}-panel-\${item.id}\`;
        return (
          <div
            key={item.id}
            role="tabpanel"
            id={panelId}
            aria-labelledby={tabId}
            hidden={!isSelected}
            tabIndex={0}
            style={${isHeadless ? 'undefined' : `{ paddingTop: 'var(--dss-space-4, 16px)' }`}}
          >
            {isSelected ? item.content : null}
          </div>
        );
      })}
    </div>
  );
}
`;
  }

  if (isSelect) {
    return `${headerComment}
import * as React from 'react';
import { useEffect, useId, useRef, useState } from 'react';${cnImport}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange'> {
  options: readonly SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  variant?: ${variantUnion};
  size?: 'sm' | 'md' | 'lg';
}

export function Select({
  options,
  value: controlledValue,
  defaultValue,
  onValueChange,
  placeholder = 'Select an option',
  label,
  disabled = false,
  variant = '${defaultVariant}',
  size = 'md',
  className,
  style,
  ...rest
}: SelectProps): React.ReactElement {
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(defaultValue ?? '');
  const isControlled = controlledValue !== undefined;
  const selectedValue = isControlled ? controlledValue : uncontrolledValue;
  const [open, setOpen] = useState<boolean>(false);
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    Math.max(0, options.findIndex((o) => o.value === (controlledValue ?? defaultValue) && !o.disabled)),
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const baseId = useId();
  const listboxId = \`\${baseId}-listbox\`;
  const labelId = \`\${baseId}-label\`;

  const selectedOption = options.find((opt) => opt.value === selectedValue);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const commitSelection = (opt: SelectOption): void => {
    if (opt.disabled) return;
    if (!isControlled) setUncontrolledValue(opt.value);
    onValueChange?.(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const moveActive = (step: 1 | -1): void => {
    if (options.length === 0) return;
    for (let offset = 1; offset <= options.length; offset += 1) {
      const next = (activeIndex + step * offset + options.length) % options.length;
      if (!options[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (disabled) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveActive(1);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveActive(-1);
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (options[activeIndex] && !options[activeIndex]!.disabled) {
        commitSelection(options[activeIndex]!);
      }
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    } else if (event.key === 'Home' && open) {
      event.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (event.key === 'End' && open) {
      event.preventDefault();
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
    }
  };

  const activeOptionId = open && options[activeIndex] ? \`\${baseId}-option-\${activeIndex}\` : undefined;

  return (
    <div
      ref={rootRef}
      data-dss-component="Select"
      data-headless={${isHeadless ? "'true'" : 'undefined'}}
      data-variant={variant}
      data-size={size}
      className={${cnExpr('dss-select')}}
      style={${isHeadless ? 'style' : `{ position: 'relative', fontFamily: 'var(--dss-font-body, system-ui, sans-serif)', ...style }`}}
      {...rest}
    >
      {label ? (
        <span id={labelId} style={${isHeadless ? 'undefined' : `{ display: 'block', marginBottom: 'var(--dss-space-1, 4px)', color: 'var(--dss-color-ink-primary, #111827)' }`}}>
          {label}
        </span>
      ) : null}
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-labelledby={label ? labelId : undefined}
        aria-activedescendant={activeOptionId}
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        style={${
          isHeadless
            ? 'undefined'
            : `{
          width: '100%',
          minHeight: '44px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 var(--dss-space-4, 16px)',
          borderRadius: 'var(--dss-radius-sm, 6px)',
          border: '1px solid var(--dss-color-border-default, #D1D5DB)',
          background: 'var(--dss-color-surface-elevated, #FFFFFF)',
          color: 'var(--dss-color-ink-primary, #111827)',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.55 : 1,
        }`
        }}
      >
        <span>{selectedOption ? selectedOption.label : placeholder}</span>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open ? (
        <ul
          id={listboxId}
          role="listbox"
          aria-labelledby={label ? labelId : undefined}
          style={${
            isHeadless
              ? 'undefined'
              : `{
            listStyle: 'none',
            margin: '4px 0 0',
            padding: '4px',
            position: 'absolute',
            left: 0,
            right: 0,
            zIndex: 40,
            background: 'var(--dss-color-surface-elevated, #FFFFFF)',
            border: '1px solid var(--dss-color-border-default, #D1D5DB)',
            borderRadius: 'var(--dss-radius-md, 8px)',
            boxShadow: 'var(--dss-shadow-md, 0 8px 24px rgba(15, 23, 42, 0.12))',
          }`
          }}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === selectedValue;
            const isActive = idx === activeIndex;
            return (
              <li
                key={opt.value}
                id={\`\${baseId}-option-\${idx}\`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={opt.disabled || undefined}
                onMouseEnter={() => !opt.disabled && setActiveIndex(idx)}
                onClick={() => commitSelection(opt)}
                style={${
                  isHeadless
                    ? 'undefined'
                    : `{
                  padding: '8px 12px',
                  borderRadius: 'var(--dss-radius-sm, 6px)',
                  background: isActive ? 'var(--dss-color-surface-subtle, #F3F4F6)' : 'transparent',
                  color: opt.disabled ? 'var(--dss-color-ink-muted, #9CA3AF)' : 'var(--dss-color-ink-primary, #111827)',
                  fontWeight: isSelected ? 600 : 400,
                  cursor: opt.disabled ? 'not-allowed' : 'pointer',
                }`
                }}
              >
                {opt.label}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
`;
  }

  if (isHeadless) {
    const defaultElement = isButton ? 'button' : 'div';
    return `${headerComment}
import * as React from 'react';${cnImport}

export interface ${comp.name}Props extends React.HTMLAttributes<HTMLElement> {
  variant?: ${variantUnion};
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  as?: React.ElementType;
}

export function ${comp.name}({
  as,
  variant = '${defaultVariant}',
  size = 'md',
  disabled = false,
  className,
  children,
  ...rest
}: ${comp.name}Props): React.ReactElement {
  const Component = (as ?? '${defaultElement}') as React.ElementType;
  return (
    <Component
      data-dss-component="${comp.name}"
      data-headless="true"
      data-variant={variant}
      data-size={size}
      aria-disabled={disabled || undefined}${isButton ? `\n      disabled={Component === 'button' ? disabled : undefined}` : ''}${roleAttr}
      className={className}
      {...rest}
    >
      {children}
    </Component>
  );
}
`;
  }

  if (isInput) {
    return `${headerComment}
import * as React from 'react';
import { useId } from 'react';${cnImport}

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
  const generatedId = useId();
  const inputId = id ?? \`dss-${slugify(comp.name)}-\${generatedId}\`;
  const describedBy = errorText ? \`\${inputId}-error\` : helperText ? \`\${inputId}-helper\` : undefined;
  return (
    <div data-dss-component="${comp.name}" data-variant={variant} data-size={size} className={${cnExpr(`dss-${slugify(comp.name)}`)}}>
      {label ? (
        <label htmlFor={inputId} style={{ display: 'block', marginBottom: 'var(--dss-space-1, 4px)', color: 'var(--dss-color-ink-primary, #111827)' }}>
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
          padding: '0 var(--dss-space-4, 16px)',
          borderRadius: 'var(--dss-radius-sm, 6px)',
          border: \`1px solid \${errorText ? 'var(--dss-color-status-danger, #DC2626)' : 'var(--dss-color-border-default, #D1D5DB)'}\`,
          background: 'var(--dss-color-surface-elevated, #FFFFFF)',
          color: 'var(--dss-color-ink-primary, #111827)',
          fontFamily: 'var(--dss-font-body, system-ui, sans-serif)',
          fontVariantNumeric: 'tabular-nums',
          ...style,
        }}
        {...rest}
      />
      {errorText ? (
        <span id={\`\${inputId}-error\`} role="alert" style={{ color: 'var(--dss-color-status-danger, #DC2626)', fontSize: 'var(--dss-text-bodySm, 0.875rem)' }}>
          {errorText}
        </span>
      ) : helperText ? (
        <span id={\`\${inputId}-helper\`} style={{ color: 'var(--dss-color-ink-muted, #4B5563)', fontSize: 'var(--dss-text-bodySm, 0.875rem)' }}>
          {helperText}
        </span>
      ) : null}
    </div>
  );
}
`;
  }

  if (isButton) {
    const defaultLoadingLabel = localizedLoadingLabel(locale);
    return `${headerComment}
import * as React from 'react';${cnImport}

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'ghost' | 'outline';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  loadingLabel?: string;
}

const BUTTON_VARIANT_STYLES: Record<ButtonVariant, React.CSSProperties> = {
  primary: {
    background: 'var(--dss-color-brand-primary)',
    color: 'var(--dss-color-brand-onPrimary)',
    border: '1px solid var(--dss-color-brand-primary)',
  },
  secondary: {
    background: 'var(--dss-color-surface-subtle, #F3F4F6)',
    color: 'var(--dss-color-ink-primary, #111827)',
    border: '1px solid var(--dss-color-border-default, #D1D5DB)',
  },
  destructive: {
    background: 'var(--dss-color-status-danger, #DC2626)',
    color: '#FFFFFF',
    border: '1px solid var(--dss-color-status-danger, #DC2626)',
  },
  ghost: {
    background: 'transparent',
    color: 'var(--dss-color-ink-primary, #111827)',
    border: '1px solid transparent',
  },
  outline: {
    background: 'transparent',
    color: 'var(--dss-color-brand-primary)',
    border: '1px solid var(--dss-color-brand-primary)',
  },
};

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'dss-btn dss-btn--primary',
  secondary: 'dss-btn dss-btn--secondary',
  destructive: 'dss-btn dss-btn--destructive',
  ghost: 'dss-btn dss-btn--ghost',
  outline: 'dss-btn dss-btn--outline',
};

export function Button({
  variant = '${defaultVariant}' as ButtonVariant,
  size = 'md',
  loading = false,
  loadingLabel = '${defaultLoadingLabel}',
  disabled = false,
  className,
  style,
  children,
  ...rest
}: ButtonProps): React.ReactElement {
  const padding = size === 'sm' ? '8px 14px' : size === 'lg' ? '14px 24px' : '11px 18px';
  const variantStyle = BUTTON_VARIANT_STYLES[variant] ?? BUTTON_VARIANT_STYLES.primary;
  const variantClass = BUTTON_VARIANT_CLASSES[variant] ?? BUTTON_VARIANT_CLASSES.primary;
  const mergedClassName = ${isSourceCopy ? 'cn(variantClass, `dss-btn--${size}`, className)' : "[variantClass, `dss-btn--${size}`, className].filter(Boolean).join(' ')"};

  return (
    <button
      type={rest.type ?? 'button'}
      data-dss-component="Button"
      data-variant={variant}
      data-size={size}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={mergedClassName}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--dss-space-2, 8px)',
        minHeight: '44px',
        padding,
        borderRadius: 'var(--dss-radius-md, 8px)',
        fontFamily: 'var(--dss-font-body, system-ui, sans-serif)',
        fontWeight: 600,
        cursor: disabled || loading ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.55 : 1,
        transition: 'transform var(--dss-motion-fast, 140ms) var(--dss-ease-standard, ease), opacity var(--dss-motion-fast, 140ms) var(--dss-ease-standard, ease)',
        ...variantStyle,
        ...style,
      }}
      {...rest}
    >
      {loading ? loadingLabel : children}
    </button>
  );
}
`;
  }

  return `${headerComment}
import * as React from 'react';${cnImport}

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
      className={${cnExpr(`dss-${slugify(comp.name)}`)}}
      style={{
        background: 'var(--dss-color-surface-elevated, #FFFFFF)',
        color: 'var(--dss-color-ink-primary, #111827)',
        border: '1px solid var(--dss-color-border-default, #D1D5DB)',
        borderRadius: 'var(--dss-radius-md, 8px)',
        padding: 'var(--dss-space-cardPadding, 16px)',
        fontFamily: 'var(--dss-font-body, system-ui, sans-serif)',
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

function buildFigmaAssets(spec: DesignSystemSpec, typography: TypographySystem): FigmaAssetsExport {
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
      fontFamily:
        s.token === 'numeric' ? typography.monoFont.family : typography.primaryBodyFont.family,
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
  archetype: DesignArchetypeId,
  antiSlopAudit: AntiSlopAuditReport,
): { html: string; css: string; js: string; mdxAdapterJson: string } {
  const profile = ARCHETYPE_PROFILES[archetype] ?? ARCHETYPE_PROFILES.press;
  const primaryContrast = calculateContrastRatio(brand.palette.primary, brand.palette.onPrimary);
  const bodyContrast = calculateContrastRatio(brand.palette.surface, brand.palette.ink);

  const css = `
@import url("../tokens/tokens.css");
* { box-sizing: border-box; }
html, body { max-width: 100%; overflow-x: clip; }
body {
  margin: 0;
  background: var(--dss-color-surface-default);
  color: var(--dss-color-ink-primary);
  font-family: var(--dss-font-body);
  line-height: var(--dss-body-line-height);
  -webkit-font-smoothing: antialiased;
}
.docs-layout { display: grid; grid-template-columns: 264px minmax(0, 1fr); min-height: 100vh; }
.docs-sidebar {
  border-right: 1px solid var(--dss-color-border-default);
  background: var(--dss-color-surface-elevated);
  padding: 24px 20px;
  position: sticky; top: 0; height: 100vh; overflow-y: auto;
}
.docs-search {
  width: 100%; padding: 10px 12px; margin: 14px 0 18px;
  border-radius: 3px;
  border: 1px solid var(--dss-color-border-default);
  background: var(--dss-color-surface-default);
  color: var(--dss-color-ink-primary);
  font-family: var(--dss-font-body);
}
.docs-search:focus-visible { outline: 2px solid var(--dss-color-brand-primary); outline-offset: 2px; }
.docs-nav { list-style: none; padding: 0; margin: 0; display: grid; gap: 2px; }
.docs-nav a {
  display: block; padding: 8px 10px; border-left: 2px solid transparent;
  color: var(--dss-color-ink-primary); text-decoration: none; font-size: 0.9rem;
}
.docs-nav a:hover, .docs-nav a:focus-visible {
  background: var(--dss-color-surface-subtle);
  border-left-color: var(--dss-color-brand-primary);
  outline: none;
}
.docs-main { padding: 40px 48px; max-width: 980px; }
.docs-prose { max-width: 65ch; }
.docs-hero {
  padding: 0 0 28px;
  border-bottom: 1px solid var(--dss-color-border-default);
  margin-bottom: 32px;
}
.version-tag {
  display: inline-block;
  font-family: var(--dss-font-mono);
  font-size: 0.76rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding: 3px 8px;
  border: 1px solid var(--dss-color-border-default);
  background: var(--dss-color-surface-subtle);
  color: var(--dss-color-ink-primary);
}
.docs-hero h1 { font-family: var(--dss-font-display); font-size: var(--dss-text-display); margin: 12px 0 10px; line-height: 1.15; }
.docs-section { margin-top: 36px; padding-top: 24px; border-top: 1px solid var(--dss-color-border-default); }
.docs-section h2 { font-family: var(--dss-font-display); margin: 0 0 12px; font-size: 1.45rem; }
.spec-dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin: 16px 0; padding: 14px 0; border-top: 1px solid var(--dss-color-border-default); border-bottom: 1px solid var(--dss-color-border-default); }
.spec-dl dt { font-family: var(--dss-font-mono); font-size: 0.74rem; text-transform: uppercase; color: var(--dss-color-ink-muted); }
.spec-dl dd { margin: 4px 0 0; font-weight: 600; font-variant-numeric: tabular-nums; }
.playground-box {
  border: 1px solid var(--dss-color-border-default);
  background: var(--dss-color-surface-elevated);
  padding: 20px;
  display: grid; gap: 16px;
}
.playground-controls { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
.playground-stage {
  padding: 28px; border: 1px solid var(--dss-color-border-default);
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
.demo-btn:focus-visible { outline: 2px solid var(--dss-color-brand-primary); outline-offset: 2px; }
.demo-btn:active { transform: scale(0.96); }
.code-block { background: #12151B; color: #EAECEF; padding: 14px 16px; border: 1px solid #232834; overflow-x: auto; font-family: var(--dss-font-mono); font-size: 0.84rem; line-height: 1.5; }
.specimen-table { width: 100%; border-collapse: collapse; font-size: 0.88rem; margin-top: 12px; }
.specimen-table th, .specimen-table td {
  border-bottom: 1px solid var(--dss-color-border-default);
  padding: 10px 12px;
  text-align: left;
  vertical-align: middle;
}
.specimen-table th {
  font-family: var(--dss-font-mono);
  font-size: 0.74rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--dss-color-ink-muted);
}
.swatch-inline { display: inline-block; width: 22px; height: 14px; border: 1px solid var(--dss-color-border-default); vertical-align: middle; margin-right: 8px; }
.mono-val { font-family: var(--dss-font-mono); font-size: 0.82rem; font-variant-numeric: tabular-nums; }
.icon-strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 0; border-top: 1px solid var(--dss-color-border-default); border-left: 1px solid var(--dss-color-border-default); }
.icon-cell { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 8px; border-right: 1px solid var(--dss-color-border-default); border-bottom: 1px solid var(--dss-color-border-default); }
@media (max-width: 820px) {
  .docs-layout { grid-template-columns: minmax(0, 1fr); }
  .docs-sidebar { position: static; height: auto; min-width: 0; max-width: 100%; border-right: none; border-bottom: 1px solid var(--dss-color-border-default); padding: 18px 16px; }
  .docs-main { min-width: 0; max-width: 100%; padding: 20px 16px; }
  .specimen-table { display: block; overflow-x: auto; max-width: 100%; }
  .code-block { max-width: 100%; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }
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
  <title>${escapeHtml(spec.name)} — Design System Documentation &amp; Playground</title>
  ${typography.webfontPreloadHtml}
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div class="docs-layout">
    <aside class="docs-sidebar" aria-label="Documentation navigation">
      <div>${brand.logoSvg}</div>
      <label for="docs-search" style="display:block;font-size:0.8rem;margin-top:14px;">Search components &amp; tokens</label>
      <input id="docs-search" class="docs-search" type="search" placeholder="Filter tokens, components..." />
      <nav aria-label="Sections">
        <ul class="docs-nav">
          <li><a href="#overview">Overview &amp; Identity</a></li>
          <li><a href="#direction">Direction Declaration (DESIGN.md)</a></li>
          <li><a href="#tailwind-shadcn">Tailwind v4 &amp; shadcn/ui</a></li>
          <li><a href="#anti-slop">Anti-Slop 67-Check Contract</a></li>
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
      <header id="overview" class="docs-hero">
        <span class="version-tag">v${escapeHtml(spec.version)} · ${escapeHtml(profile.id.toUpperCase())} · Anchor ${escapeHtml(brand.identityAnchorHash)}</span>
        <h1>${escapeHtml(spec.name)}</h1>
        <p class="docs-prose">${escapeHtml(brand.philosophy)}</p>
        <ul class="docs-prose">
          ${spec.principles.map((p) => `<li>${escapeHtml(p)}</li>`).join('\n          ')}
        </ul>
      </header>

      <section id="direction" class="docs-section">
        <h2>Direction Declaration (DESIGN.md)</h2>
        <p class="docs-prose">${escapeHtml(profile.designThesis)}</p>
        <dl class="spec-dl">
          <div><dt>Archetype</dt><dd>${escapeHtml(profile.id)} (${escapeHtml(profile.label)})</dd></div>
          <div><dt>Named Visual School</dt><dd>${escapeHtml(profile.namedVisualSchool)}</dd></div>
          <div><dt>Reading Measure</dt><dd>${profile.typography.measureCh}ch</dd></div>
          <div><dt>Glass Budget</dt><dd>${profile.glassBudget.maxBlurPx}px max / ${profile.glassBudget.maxGlassLayers} layers</dd></div>
        </dl>
        <p class="docs-prose"><strong>Forbidden Clichés:</strong> ${escapeHtml(profile.forbiddenCliches.join(' · '))}</p>
      </section>

      <section id="tailwind-shadcn" class="docs-section">
        <h2>Tailwind v4 @theme &amp; shadcn/ui Integration</h2>
        <p class="docs-prose">All Tailwind v4 <code>@theme</code> tokens and shadcn/ui semantic variables map directly to the canonical <code>--dss-*</code> single source of truth emitted in <code>tokens/tailwind-v4.css</code>, <code>components.json</code>, and <code>registry/shadcn-registry.json</code>.</p>
        <pre class="code-block">@import "./tokens/tailwind-v4.css";
/* Name-based composable registry add target: */
/* shadcn add @${escapeHtml(spec.id)}/button */</pre>
      </section>

      <section id="anti-slop" class="docs-section">
        <h2>Anti-Slop 67-Check Contract Status</h2>
        <p class="docs-prose">Offline generation evaluates all <strong>${antiSlopAudit.automatedChecksCount} automated checks</strong> and honestly marks the <strong>${antiSlopAudit.evidenceChecksCount} browser/screenshot checks</strong> as <code>UNVERIFIED</code> until 320px/768px/1440px/1920px Chrome evidence is attached.</p>
        <dl class="spec-dl">
          <div><dt>Overall Verdict</dt><dd>${escapeHtml(antiSlopAudit.verdict)}</dd></div>
          <div><dt>Automated Pass Rate</dt><dd>${antiSlopAudit.automatedPassRate}%</dd></div>
          <div><dt>PASS / UNVERIFIED / FAIL</dt><dd>${antiSlopAudit.counts.pass} / ${antiSlopAudit.counts.unverified} / ${antiSlopAudit.counts.fail}</dd></div>
          <div><dt>Total Checks</dt><dd>${antiSlopAudit.totalChecks} (6 Contracts)</dd></div>
        </dl>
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
        <table class="specimen-table">
          <thead><tr><th>Check</th><th>Measurement</th><th>Status</th></tr></thead>
          <tbody>
            <tr><td>Primary Button Contrast</td><td class="mono-val">${primaryContrast?.ratio ?? 'N/A'}:1</td><td>${primaryContrast?.passesAA ? 'WCAG AA Pass' : 'Review Required'}</td></tr>
            <tr><td>Body Text Contrast</td><td class="mono-val">${bodyContrast?.ratio ?? 'N/A'}:1</td><td>${bodyContrast?.passesAA ? 'WCAG AA Pass' : 'Review Required'}</td></tr>
            <tr><td>Reduced Motion Support</td><td class="mono-val">${escapeHtml(motion.reducedMotion.mediaQuery)}</td><td>Included in tokens.css &amp; tailwind-v4.css</td></tr>
          </tbody>
        </table>
      </section>

      <section id="tokens" class="docs-section">
        <h2>Design Tokens</h2>
        <table class="specimen-table">
          <thead><tr><th>Token</th><th>Category</th><th>Value</th></tr></thead>
          <tbody>
            ${spec.tokens
              .map(
                (
                  t,
                ) => `<tr data-searchable="${escapeHtml(`${t.name} ${t.category} ${String(t.value)}`)}">
              <td><strong>${escapeHtml(t.name)}</strong></td>
              <td class="mono-val">${escapeHtml(t.category)}</td>
              <td class="mono-val">${t.category === 'color' ? `<span class="swatch-inline" style="background:${escapeHtml(String(t.value))}"></span>` : ''}${escapeHtml(String(t.value))}</td>
            </tr>`,
              )
              .join('\n            ')}
          </tbody>
        </table>
      </section>

      <section id="components" class="docs-section">
        <h2>Components</h2>
        <table class="specimen-table">
          <thead><tr><th>Component</th><th>Layer</th><th>Description</th></tr></thead>
          <tbody>
            ${spec.components
              .map(
                (
                  c,
                ) => `<tr data-searchable="${escapeHtml(`${c.name} ${c.category} ${c.description}`)}">
              <td><strong>${escapeHtml(c.name)}</strong></td>
              <td class="mono-val">${escapeHtml(c.category)}</td>
              <td>${escapeHtml(c.description)}</td>
            </tr>`,
              )
              .join('\n            ')}
          </tbody>
        </table>
      </section>

      <section id="icons" class="docs-section">
        <h2>Editable SVG Icons</h2>
        <div class="icon-strip">
          ${graphics.icons
            .map(
              (icon) =>
                `<div class="icon-cell" data-searchable="${escapeHtml(icon.name)}">${icon.svg}<small class="mono-val">${escapeHtml(icon.name)}</small></div>`,
            )
            .join('')}
        </div>
      </section>

      <section id="writing" class="docs-section">
        <h2>UX Writing &amp; Motion Identity</h2>
        <p class="docs-prose"><strong>Voice:</strong> ${escapeHtml(uxWriting.voice)}</p>
        <p class="docs-prose"><strong>Motion Character:</strong> ${escapeHtml(motion.character)} (fast ${motion.durationsMs.fast}ms / normal ${motion.durationsMs.normal}ms)</p>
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
    archetype: profile.id,
    namedVisualSchool: profile.namedVisualSchool,
    pages: [
      {
        slug: 'overview',
        title: `${spec.name} Overview`,
        mdx: `# ${spec.name}\n\n${brand.philosophy}\n\n## Archetype\n- \`${profile.id}\` — ${profile.namedVisualSchool}\n\n## Principles\n${spec.principles.map((p) => `- ${p}`).join('\n')}\n`,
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
  brief: ProjectBrief,
  spec: DesignSystemSpec,
  brand: BrandIdentity,
  uxWriting: UxWritingGuide,
  archetype: DesignArchetypeId,
): string {
  const width = viewport === 'desktop' ? 1280 : 390;
  const domain = brief.domain.toLowerCase();
  const profile = ARCHETYPE_PROFILES[archetype] ?? ARCHETYPE_PROFILES.press;
  const content = buildSharedServiceContent(brief, brand);

  const primary = brand.palette.primary;
  const accent = brand.palette.accent;
  const border = brand.palette.border;
  const subtle = brand.palette.surfaceSubtle;

  const domainSvg =
    domain === 'beauty-commerce' || domain === 'beauty' || domain === 'commerce'
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 120" width="100%" height="120" role="img" aria-label="Editorial pigment swatch plate">
          <rect x="0" y="0" width="420" height="120" fill="${subtle}" stroke="${border}" stroke-width="1"/>
          <rect x="20" y="20" width="114" height="60" fill="${content.items[0]?.swatchColor ?? primary}"/>
          <rect x="152" y="20" width="114" height="60" fill="${content.items[1]?.swatchColor ?? accent}"/>
          <rect x="284" y="20" width="116" height="60" fill="${content.items[2]?.swatchColor ?? border}"/>
          <line x1="20" y1="96" x2="400" y2="96" stroke="${border}" stroke-width="1"/>
        </svg>`
      : domain === 'fintech'
        ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 120" width="100%" height="120" role="img" aria-label="Account clearing curve">
            <rect x="0" y="0" width="420" height="120" fill="${subtle}" stroke="${border}" stroke-width="1"/>
            <line x1="20" y1="32" x2="400" y2="32" stroke="${border}" stroke-dasharray="3 3"/>
            <line x1="20" y1="68" x2="400" y2="68" stroke="${border}" stroke-dasharray="3 3"/>
            <line x1="20" y1="98" x2="400" y2="98" stroke="${border}"/>
            <polyline fill="none" stroke="${primary}" stroke-width="2.4" points="20,88 84,78 148,80 212,56 276,48 340,34 400,24"/>
            <circle cx="400" cy="24" r="4.5" fill="${accent}"/>
          </svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 120" width="100%" height="120" role="img" aria-label="Domain overview chart">
            <rect x="0" y="0" width="420" height="120" fill="${subtle}" stroke="${border}" stroke-width="1"/>
            <line x1="20" y1="96" x2="400" y2="96" stroke="${border}" stroke-width="1"/>
            <rect x="28" y="54" width="44" height="42" fill="${primary}" opacity="0.82"/>
            <rect x="92" y="40" width="44" height="56" fill="${primary}"/>
            <rect x="156" y="48" width="44" height="48" fill="${primary}" opacity="0.88"/>
            <rect x="220" y="28" width="44" height="68" fill="${accent}"/>
            <rect x="284" y="38" width="44" height="58" fill="${primary}"/>
            <rect x="348" y="24" width="44" height="72" fill="${primary}"/>
          </svg>`;

  const workspaceBody =
    domain === 'fintech'
      ? `<section class="workspace-split" aria-label="Account ledger and quick transfer">
          <div class="ledger-panel">
            <div class="section-eyebrow">ACCOUNTS &amp; BALANCES</div>
            <table class="ledger-table">
              <thead>
                <tr><th>Account</th><th>Details</th><th class="num-col">Balance</th></tr>
              </thead>
              <tbody>
                ${content.items
                  .map(
                    (it) => `<tr class="ledger-row">
                  <td><strong>${escapeHtml(it.title)}</strong><div class="row-sub">${escapeHtml(it.meta)}</div></td>
                  <td class="mono">${escapeHtml(it.subtitle)}</td>
                  <td class="num-col mono" data-numeric="true">${escapeHtml(it.price)}</td>
                </tr>`,
                  )
                  .join('\n                ')}
              </tbody>
            </table>
          </div>
          <aside class="action-panel" aria-label="Quick transfer summary">
            <div class="section-eyebrow">INSTANT TRANSFER</div>
            <h2 style="margin:6px 0 8px;">${escapeHtml(content.primaryCta)}</h2>
            <p class="dss-body-wrap muted-copy">${escapeHtml(content.reassuranceNote)}</p>
            <dl class="fee-ledger">
              <div><dt>Source Account</dt><dd class="mono">${escapeHtml(content.items[0]?.subtitle ?? '***-8842')}</dd></div>
              <div><dt>Network Fee</dt><dd class="mono" data-numeric="true">${escapeHtml(uxWriting.formatCurrency(0))}</dd></div>
              <div><dt>Settlement</dt><dd>T+0 Instant</dd></div>
            </dl>
            <button type="button" class="example-cta" style="width:100%;">${escapeHtml(content.primaryCta)}</button>
          </aside>
        </section>`
      : domain === 'beauty-commerce' || domain === 'beauty' || domain === 'commerce'
        ? `<section class="lookbook-split" aria-label="Editorial lookbook and shade comparison">
            <figure class="lookbook-plate">
              ${domainSvg}
              <figcaption class="muted-copy" style="margin-top:10px;">${escapeHtml(content.reassuranceNote)}</figcaption>
            </figure>
            <div class="swatch-list" aria-label="Shade and product comparison rows">
              ${content.items
                .map(
                  (it) => `<article class="swatch-row">
                <span class="swatch-bar" style="background:${escapeHtml(it.swatchColor ?? primary)};" aria-hidden="true"></span>
                <div class="swatch-copy">
                  <h2>${escapeHtml(it.title)}</h2>
                  <p class="row-sub">${escapeHtml(it.subtitle)} · ${escapeHtml(it.meta)}</p>
                </div>
                <div class="num-col mono" data-numeric="true">${escapeHtml(it.price)}</div>
                <button type="button" class="example-btn-secondary">${escapeHtml(content.primaryCta)}</button>
              </article>`,
                )
                .join('\n              ')}
            </div>
          </section>`
        : `<section class="workspace-split" aria-label="Domain workspace table and overview">
            <div class="ledger-panel">
              <div class="section-eyebrow">${escapeHtml(content.eyebrow)}</div>
              <table class="ledger-table">
                <thead>
                  <tr><th>Item</th><th>Status</th><th class="num-col">Metric</th></tr>
                </thead>
                <tbody>
                  ${content.items
                    .map(
                      (it) => `<tr class="ledger-row">
                    <td><strong>${escapeHtml(it.title)}</strong><div class="row-sub">${escapeHtml(it.subtitle)}</div></td>
                    <td>${escapeHtml(it.meta)}</td>
                    <td class="num-col mono" data-numeric="true">${escapeHtml(it.price)}</td>
                  </tr>`,
                    )
                    .join('\n                  ')}
                </tbody>
              </table>
            </div>
            <aside class="action-panel" aria-label="Domain overview chart">
              <div class="section-eyebrow">${escapeHtml(profile.namedVisualSchool)}</div>
              ${domainSvg}
              <p class="dss-body-wrap muted-copy" style="margin:12px 0;">${escapeHtml(content.reassuranceNote)}</p>
              <button type="button" class="example-cta" style="width:100%;">${escapeHtml(content.primaryCta)}</button>
            </aside>
          </section>`;

  return `<!doctype html>
<html lang="${escapeHtml(uxWriting.locale)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1" />
  <title>${escapeHtml(spec.name)} — ${viewport} Service Example</title>
  <link rel="stylesheet" href="../tokens/tokens.css" />
  <style>
    * { box-sizing: border-box; }
    html, body { max-width: 100%; overflow-x: clip; }
    body { margin: 0; background: var(--dss-color-surface-default); color: var(--dss-color-ink-primary); font-family: var(--dss-font-body); line-height: 1.55; }
    .example-frame { max-width: ${viewport === 'desktop' ? '1320px' : '390px'}; margin: 0 auto; padding: ${viewport === 'desktop' ? '32px' : '16px'}; }
    .example-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; padding-bottom: 16px; border-bottom: 1px solid var(--dss-color-border-default); }
    .example-nav { display: flex; gap: 16px; flex-wrap: wrap; align-items: center; }
    .example-nav a { color: var(--dss-color-ink-muted); text-decoration: none; font-size: 0.9rem; font-weight: 500; padding: 6px 2px; }
    .example-nav a[aria-current="page"] { color: var(--dss-color-ink-primary); border-bottom: 2px solid var(--dss-color-brand-primary); }
    .example-nav a:focus-visible, .example-cta:focus-visible, .example-btn-secondary:focus-visible { outline: 2px solid var(--dss-color-brand-primary); outline-offset: 2px; }
    .example-cta { min-height: 44px; padding: 10px 18px; border-radius: var(--dss-radius-md); background: var(--dss-color-brand-primary); color: var(--dss-color-brand-onPrimary); border: 1px solid var(--dss-color-brand-primary); font-weight: 600; cursor: pointer; transition: opacity 150ms ease, transform 150ms ease; }
    .example-btn-secondary { min-height: 44px; padding: 8px 14px; border-radius: var(--dss-radius-md); background: transparent; color: var(--dss-color-ink-primary); border: 1px solid var(--dss-color-border-default); font-weight: 600; cursor: pointer; white-space: nowrap; }
    .lead-panel { display: grid; grid-template-columns: ${viewport === 'desktop' ? '1.3fr 0.7fr' : '1fr'}; gap: 24px; align-items: end; padding: 28px 0; border-bottom: 1px solid var(--dss-color-border-default); }
    .section-eyebrow { font-family: var(--dss-font-mono); font-size: 0.74rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dss-color-ink-muted); }
    .lead-panel h1 { font-family: var(--dss-font-display); font-size: var(--dss-text-h1); margin: 8px 0 10px; line-height: 1.18; }
    .muted-copy { color: var(--dss-color-ink-muted); margin: 0; max-width: 62ch; }
    .summary-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--dss-color-border-default); border-bottom: 1px solid var(--dss-color-border-default); margin: 0; }
    .summary-strip > div { padding: 12px 14px; border-right: 1px solid var(--dss-color-border-default); }
    .summary-strip > div:last-child { border-right: none; }
    .summary-strip dt { font-family: var(--dss-font-mono); font-size: 0.72rem; color: var(--dss-color-ink-muted); text-transform: uppercase; }
    .summary-strip dd { margin: 4px 0 0; font-family: var(--dss-font-mono); font-variant-numeric: tabular-nums; font-weight: 700; font-size: 1rem; }
    .workspace-split { display: grid; grid-template-columns: ${viewport === 'desktop' ? '1.45fr 0.75fr' : '1fr'}; gap: 24px; margin-top: 24px; align-items: start; }
    .lookbook-split { display: grid; grid-template-columns: ${viewport === 'desktop' ? '0.95fr 1.25fr' : '1fr'}; gap: 28px; margin-top: 24px; align-items: start; }
    .lookbook-plate { margin: 0; padding: 18px; border: 1px solid var(--dss-color-border-default); background: var(--dss-color-surface-elevated); }
    .ledger-panel, .action-panel { border: 1px solid var(--dss-color-border-default); background: var(--dss-color-surface-elevated); padding: 20px; min-width: 0; }
    .ledger-table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    .ledger-table th, .ledger-table td { border-bottom: 1px solid var(--dss-color-border-default); padding: 12px 8px; text-align: left; vertical-align: middle; }
    .ledger-table th { font-family: var(--dss-font-mono); font-size: 0.74rem; text-transform: uppercase; color: var(--dss-color-ink-muted); }
    .ledger-table tr:last-child td { border-bottom: none; }
    .row-sub { font-size: 0.84rem; color: var(--dss-color-ink-muted); margin-top: 2px; }
    .num-col { text-align: right; white-space: nowrap; }
    .mono { font-family: var(--dss-font-mono); font-variant-numeric: tabular-nums; font-weight: 600; }
    .fee-ledger { margin: 14px 0 18px; border-top: 1px solid var(--dss-color-border-default); }
    .fee-ledger > div { display: flex; justify-content: space-between; padding: 9px 0; border-bottom: 1px solid var(--dss-color-border-default); font-size: 0.88rem; }
    .fee-ledger dt { color: var(--dss-color-ink-muted); }
    .fee-ledger dd { margin: 0; }
    .swatch-list { border-top: 1px solid var(--dss-color-border-default); border-bottom: 1px solid var(--dss-color-border-default); }
    .swatch-row { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto auto; gap: 14px; align-items: center; padding: 16px 0; border-bottom: 1px solid var(--dss-color-border-default); }
    .swatch-row:last-child { border-bottom: none; }
    .swatch-bar { width: 18px; height: 48px; display: block; border: 1px solid var(--dss-color-border-default); }
    .swatch-copy h2 { margin: 0; font-family: var(--dss-font-display); font-size: 1.05rem; }
    @media (max-width: 768px) {
      .example-frame { max-width: 100%; padding: 16px; }
      .lead-panel, .workspace-split, .lookbook-split, .summary-strip { grid-template-columns: 1fr; }
      .summary-strip > div { border-right: none; border-bottom: 1px solid var(--dss-color-border-default); }
      .swatch-row { grid-template-columns: 12px minmax(0, 1fr); }
      .num-col { text-align: left; }
    }
    @media (max-width: 360px) {
      .example-frame { padding: 12px; }
      .example-cta, .example-btn-secondary { width: 100%; text-align: center; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
    }
  </style>
</head>
<body data-viewport="${viewport}" data-archetype="${escapeHtml(archetype)}" data-system-id="${escapeHtml(spec.id)}">
  <div class="example-frame">
    <header class="example-header">
      <div>${brand.logoSvg}</div>
      <nav class="example-nav" aria-label="Primary navigation">
        ${content.tabs
          .map(
            (t, idx) =>
              `<a href="#section-${idx + 1}"${idx === 0 ? ' aria-current="page"' : ''}>${escapeHtml(t)}</a>`,
          )
          .join('\n        ')}
      </nav>
      <button type="button" class="example-cta">${escapeHtml(content.primaryCta)}</button>
    </header>
    <main>
      <section class="lead-panel" aria-label="Service overview">
        <div>
          <div class="section-eyebrow">${escapeHtml(content.eyebrow)}</div>
          <h1>${escapeHtml(content.headline)}</h1>
          <p class="dss-body-wrap muted-copy">${escapeHtml(content.subheadline)}</p>
        </div>
        <dl class="summary-strip" aria-label="Key figures">
          ${content.items
            .map(
              (it) => `<div>
            <dt>${escapeHtml(it.title)}</dt>
            <dd data-numeric="true">${escapeHtml(it.price)}</dd>
          </div>`,
            )
            .join('\n          ')}
        </dl>
      </section>
      ${workspaceBody}
    </main>
  </div>
</body>
</html>`;
}

function parsePxNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return null;
  const m = val.trim().match(/^(\d+(?:\.\d+)?)px$/i);
  return m ? Number(m[1]) : null;
}

function parseMsNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return null;
  const m = val.trim().match(/^(\d+(?:\.\d+)?)ms$/i);
  return m ? Number(m[1]) : null;
}

function extractPrimaryFontFamily(fontStack: string): string {
  const first = fontStack.split(',')[0]?.trim() ?? '';
  return first.replace(/^["']|["']$/g, '').trim() || fontStack.trim();
}

function selectAccessibleOnPrimary(primaryHex: string): string {
  const whiteContrast = calculateContrastRatio('#FFFFFF', primaryHex)?.ratio ?? 0;
  const darkContrast = calculateContrastRatio('#111827', primaryHex)?.ratio ?? 0;
  if (whiteContrast >= 4.5) return '#FFFFFF';
  if (darkContrast >= 4.5) return '#111827';
  return whiteContrast >= darkContrast ? '#FFFFFF' : '#111827';
}

export function generateDesignSystemBundle(
  input: DesignSystemBundleInput,
  outputDir: string,
): GeneratedBundleReport {
  const version = input.version ?? '1.0.0';
  const baseBrand = input.brand ?? generateBrandIdentity(input.brief);
  const overrideMap = new Map<string, TokenEntry>();
  if (input.tokenOverrides && input.tokenOverrides.length > 0) {
    for (const override of input.tokenOverrides) {
      overrideMap.set(override.name, override);
    }
  }

  const readHexOverride = (names: readonly string[]): string | undefined => {
    for (const name of names) {
      const entry = overrideMap.get(name);
      if (entry && typeof entry.value === 'string' && parseHexColor(entry.value.trim())) {
        return entry.value.trim();
      }
    }
    return undefined;
  };
  const readStringOverride = (name: string): string | undefined => {
    const entry = overrideMap.get(name);
    if (entry && typeof entry.value === 'string' && entry.value.trim().length > 0) {
      return entry.value.trim();
    }
    return undefined;
  };

  const primaryColorOverride = readHexOverride(['color.brand.primary']);
  const onPrimaryColorOverride = readHexOverride(['color.brand.onPrimary']);
  const surfaceColorOverride = readHexOverride(['color.surface.default']);
  const accentColorOverride = readHexOverride(['color.brand.accent', 'color.accent']);
  const inkColorOverride = readHexOverride(['color.ink.primary']);
  const inkMutedColorOverride = readHexOverride(['color.ink.muted']);

  const effectiveOnPrimary =
    onPrimaryColorOverride ??
    (primaryColorOverride ? selectAccessibleOnPrimary(primaryColorOverride) : undefined);

  const recalibrateSurfaceCompanions = (
    targetSurface: string,
    currentInk: string,
    currentInkMuted: string,
  ): {
    ink?: string;
    inkMuted?: string;
    surfaceElevated?: string;
    surfaceSubtle?: string;
    border?: string;
  } => {
    const isLightSurface =
      (calculateContrastRatio('#111827', targetSurface)?.ratio ?? 0) >=
      (calculateContrastRatio('#FFFFFF', targetSurface)?.ratio ?? 0);
    const inkContrast = calculateContrastRatio(currentInk, targetSurface)?.ratio ?? 0;
    const mutedContrast = calculateContrastRatio(currentInkMuted, targetSurface)?.ratio ?? 0;
    const flipped = inkContrast < 4.5;
    return {
      ...(inkColorOverride
        ? { ink: inkColorOverride }
        : flipped
          ? { ink: selectAccessibleOnPrimary(targetSurface) }
          : {}),
      ...(inkMutedColorOverride
        ? { inkMuted: inkMutedColorOverride }
        : flipped || mutedContrast < 4.5
          ? { inkMuted: isLightSurface ? '#475569' : '#CBD5E1' }
          : {}),
      ...(flipped
        ? {
            surfaceElevated: isLightSurface ? '#FFFFFF' : '#1E293B',
            surfaceSubtle: isLightSurface ? '#F1F5F9' : '#0F172A',
            border: isLightSurface ? '#CBD5E1' : '#334155',
          }
        : {}),
    };
  };

  const brandSurfaceCompanions = surfaceColorOverride
    ? recalibrateSurfaceCompanions(
        surfaceColorOverride,
        baseBrand.palette.ink,
        baseBrand.palette.inkMuted,
      )
    : {};

  const brand: BrandIdentity =
    primaryColorOverride ||
    effectiveOnPrimary ||
    surfaceColorOverride ||
    accentColorOverride ||
    inkColorOverride ||
    inkMutedColorOverride
      ? {
          ...baseBrand,
          palette: {
            ...baseBrand.palette,
            ...(primaryColorOverride ? { primary: primaryColorOverride } : {}),
            ...(effectiveOnPrimary ? { onPrimary: effectiveOnPrimary } : {}),
            ...(surfaceColorOverride ? { surface: surfaceColorOverride } : {}),
            ...(accentColorOverride ? { accent: accentColorOverride } : {}),
            ...brandSurfaceCompanions,
          },
        }
      : baseBrand;

  const culture = buildCultureProfile(input.brief.locale, input.brief.domain);
  const baseTypography = buildTypographySystem(brand, culture);

  const displayFontOverride = readStringOverride('typography.font.display');
  const bodyFontOverride = readStringOverride('typography.font.body');
  const monoFontOverride = readStringOverride('typography.font.mono');
  const lineHeightOverride = readStringOverride('typography.lineHeight.body');

  const typography: TypographySystem =
    displayFontOverride || bodyFontOverride || monoFontOverride || lineHeightOverride
      ? {
          ...baseTypography,
          primaryDisplayFont: displayFontOverride
            ? {
                ...baseTypography.primaryDisplayFont,
                family: extractPrimaryFontFamily(displayFontOverride),
                fallbackStack: displayFontOverride,
              }
            : baseTypography.primaryDisplayFont,
          primaryBodyFont: bodyFontOverride
            ? {
                ...baseTypography.primaryBodyFont,
                family: extractPrimaryFontFamily(bodyFontOverride),
                fallbackStack: bodyFontOverride,
              }
            : baseTypography.primaryBodyFont,
          monoFont: monoFontOverride
            ? {
                ...baseTypography.monoFont,
                family: extractPrimaryFontFamily(monoFontOverride),
                fallbackStack: monoFontOverride,
              }
            : baseTypography.monoFont,
          cssVariables: {
            ...baseTypography.cssVariables,
            ...(displayFontOverride ? { '--dss-font-display': displayFontOverride } : {}),
            ...(bodyFontOverride ? { '--dss-font-body': bodyFontOverride } : {}),
            ...(monoFontOverride ? { '--dss-font-mono': monoFontOverride } : {}),
            ...(lineHeightOverride ? { '--dss-body-line-height': lineHeightOverride } : {}),
          },
        }
      : baseTypography;

  const graphics = buildGraphicAssetSystem(brand);
  const composedType =
    input.brief.typePresetIds && input.brief.typePresetIds.length > 0
      ? composeTypes(input.brief.typePresetIds)
      : composeTypes(['product-system']);
  const distribution: DistributionAxis =
    input.distribution ?? input.brief.dimensions?.distribution ?? composedType.matrix.distribution;
  const styleMode: StyleModeAxis =
    input.styleMode ?? input.brief.dimensions?.style ?? composedType.matrix.style;
  const baseMotion = buildMotionSystem(brand, composedType.matrix.expression);

  const motionFastMs = parseMsNumber(overrideMap.get('motion.duration.fast')?.value);
  const motionNormalMs = parseMsNumber(overrideMap.get('motion.duration.normal')?.value);
  const motionEaseStd = readStringOverride('motion.easing.standard');
  const motionEaseEmph = readStringOverride('motion.easing.emphasized');
  const motion: MotionSystem =
    motionFastMs !== null || motionNormalMs !== null || motionEaseStd || motionEaseEmph
      ? {
          ...baseMotion,
          durationsMs: {
            ...baseMotion.durationsMs,
            ...(motionFastMs !== null ? { fast: motionFastMs } : {}),
            ...(motionNormalMs !== null ? { normal: motionNormalMs } : {}),
          },
          easings: {
            ...baseMotion.easings,
            ...(motionEaseStd ? { standard: motionEaseStd } : {}),
            ...(motionEaseEmph ? { emphasized: motionEaseEmph } : {}),
          },
          cssVariables: {
            ...baseMotion.cssVariables,
            ...(motionFastMs !== null ? { '--dss-motion-fast': `${motionFastMs}ms` } : {}),
            ...(motionNormalMs !== null ? { '--dss-motion-normal': `${motionNormalMs}ms` } : {}),
            ...(motionEaseStd ? { '--dss-ease-standard': motionEaseStd } : {}),
            ...(motionEaseEmph ? { '--dss-ease-emphasized': motionEaseEmph } : {}),
          },
        }
      : baseMotion;

  const uxWriting = buildUxWritingGuide(brand, culture);
  const architecture =
    input.architecture ?? planComponentArchitecture(input.brief, input.scale ?? 'adaptive');

  const radiusSmOverride = parsePxNumber(overrideMap.get('radius.sm')?.value);
  const radiusMdOverride = parsePxNumber(overrideMap.get('radius.md')?.value);
  const radiusLgOverride = parsePxNumber(overrideMap.get('radius.lg')?.value);
  const cardPadOverride = parsePxNumber(overrideMap.get('space.cardPadding')?.value);
  const sectionGapOverride = parsePxNumber(overrideMap.get('space.sectionGap')?.value);
  const parsedLineHeight = lineHeightOverride ? Number(lineHeightOverride) : NaN;

  const directionSurfaceCompanions =
    input.chosenDirection && surfaceColorOverride
      ? recalibrateSurfaceCompanions(
          surfaceColorOverride,
          input.chosenDirection.tokens.colors.ink,
          input.chosenDirection.tokens.colors.inkMuted,
        )
      : {};

  const effectiveDirection: DirectionCandidate | undefined =
    input.chosenDirection && overrideMap.size > 0
      ? {
          ...input.chosenDirection,
          tokens: {
            ...input.chosenDirection.tokens,
            colors: {
              ...input.chosenDirection.tokens.colors,
              ...(primaryColorOverride ? { primary: primaryColorOverride } : {}),
              ...(effectiveOnPrimary ? { onPrimary: effectiveOnPrimary } : {}),
              ...(surfaceColorOverride ? { surface: surfaceColorOverride } : {}),
              ...(accentColorOverride ? { accent: accentColorOverride } : {}),
              ...directionSurfaceCompanions,
            },
            typography: {
              ...input.chosenDirection.tokens.typography,
              ...(displayFontOverride ? { displayFont: displayFontOverride } : {}),
              ...(bodyFontOverride ? { bodyFont: bodyFontOverride } : {}),
              ...(monoFontOverride ? { monoFont: monoFontOverride } : {}),
              ...(Number.isFinite(parsedLineHeight) ? { lineHeight: parsedLineHeight } : {}),
            },
            shape: {
              ...input.chosenDirection.tokens.shape,
              ...(radiusSmOverride !== null ? { radiusSmPx: radiusSmOverride } : {}),
              ...(radiusMdOverride !== null ? { radiusMdPx: radiusMdOverride } : {}),
              ...(radiusLgOverride !== null ? { radiusLgPx: radiusLgOverride } : {}),
            },
            spacing: {
              ...input.chosenDirection.tokens.spacing,
              ...(cardPadOverride !== null ? { cardPaddingPx: cardPadOverride } : {}),
              ...(sectionGapOverride !== null ? { sectionGapPx: sectionGapOverride } : {}),
            },
          },
        }
      : input.chosenDirection;

  const tokens = buildTokenEntries(brand, typography, motion, effectiveDirection);
  if (input.tokenOverrides && input.tokenOverrides.length > 0) {
    const existingIds = new Set(tokens.map((t) => t.id));
    for (const override of input.tokenOverrides) {
      const existing = tokens.find((t) => t.name === override.name);
      if (existing) {
        existing.value = override.value;
        if (existing.modes) {
          existing.modes = { ...existing.modes, light: override.value };
        }
        if (override.description && !existing.description) {
          existing.description = override.description;
        }
      } else {
        let candidateId = override.id || override.name.replace(/\./g, '-');
        if (existingIds.has(candidateId)) {
          let suffix = 2;
          while (existingIds.has(`${candidateId}-${suffix}`)) {
            suffix += 1;
          }
          candidateId = `${candidateId}-${suffix}`;
        }
        existingIds.add(candidateId);
        tokens.push({
          ...override,
          id: candidateId,
          ...(override.modes ? { modes: { ...override.modes } } : {}),
        });
      }
    }
  }
  const components = architecture.toComponentSpecs();
  const systemId = slugify(brand.name);

  const defaultDecision: DecisionRationale = {
    id: `decision-${systemId}-foundation`,
    title: `${brand.name} foundational architecture and visual grammar`,
    purpose: `Deliver a cohesive ${input.brief.domain} design system calibrated for ${input.brief.locale}.`,
    chosen: `${architecture.scaleResolved} 6-layer architecture (${components.length} components) with ${typography.primaryDisplayFont.family} / ${typography.primaryBodyFont.family} and WCAG AA contrast tokens.`,
    alternatives: [
      {
        option: 'Generic untailored UI kit',
        rejectedReason: 'Lacked domain-specific components and cultural typography rules.',
      },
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

  const chosenArchetype: DesignArchetypeId =
    effectiveDirection?.archetype ?? selectArchetypesForDomain(input.brief.domain)[0];
  const designMd = generateDesignMd({
    spec,
    brand,
    brief: input.brief,
    archetype: chosenArchetype,
    direction: effectiveDirection,
  });
  const tailwindV4Css = generateTailwindV4ThemeCss(spec, effectiveDirection, chosenArchetype);
  const shadcnComponentsJson = generateShadcnComponentsJson(spec, chosenArchetype);
  const shadcnRegistryManifest = generateShadcnRegistryManifest(spec, chosenArchetype);

  const desktopExample = buildServiceExampleHtml(
    'desktop',
    input.brief,
    spec,
    brand,
    uxWriting,
    chosenArchetype,
  );
  const mobileExample = buildServiceExampleHtml(
    'mobile',
    input.brief,
    spec,
    brand,
    uxWriting,
    chosenArchetype,
  );
  const antiSlopAudit = auditAntiSlop({
    html: desktopExample,
    css: `${tokensCss}\n${tailwindV4Css}`,
    designMd,
    spec,
    direction: effectiveDirection,
    archetype: chosenArchetype,
    mode: 'after',
  });
  const docs = buildDocsSiteFiles(
    spec,
    brand,
    typography,
    graphics,
    motion,
    uxWriting,
    chosenArchetype,
    antiSlopAudit,
  );

  const writtenFiles: string[] = [];
  ensureSafeWriteRootDir(outputDir);
  const canonicalOutputDir = outputDir;

  const designMdPath = path.join(outputDir, 'DESIGN.md');
  const tailwindV4CssPath = path.join(outputDir, 'tokens', 'tailwind-v4.css');

  writeTextFile(canonicalOutputDir, designMdPath, designMd, writtenFiles);
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'spec', 'design-system.spec.json'),
    `${JSON.stringify(spec, null, 2)}\n`,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'spec', 'ai-manifest.json'),
    `${JSON.stringify(aiManifest, null, 2)}\n`,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'spec', 'anti-slop-audit.json'),
    `${JSON.stringify(antiSlopAudit, null, 2)}\n`,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'tokens', 'tokens.dtcg.json'),
    `${JSON.stringify(dtcgTokens, null, 2)}\n`,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'tokens', 'tokens.css'),
    tokensCss,
    writtenFiles,
  );
  writeTextFile(canonicalOutputDir, tailwindV4CssPath, tailwindV4Css, writtenFiles);
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'components.json'),
    `${JSON.stringify(shadcnComponentsJson, null, 2)}\n`,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'registry', 'shadcn-registry.json'),
    `${JSON.stringify(shadcnRegistryManifest, null, 2)}\n`,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'figma', 'figma-assets.json'),
    `${JSON.stringify(figmaAssets, null, 2)}\n`,
    writtenFiles,
  );

  // Components + barrel index + genuinely distinct distribution-mode deliverables
  const exportLines: string[] = [];
  const emittedComponents = components.slice(0, Math.min(components.length, 24));
  for (const comp of emittedComponents) {
    const tsx = renderReactComponentTsx(comp, styleMode, distribution, input.brief.locale);
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, 'components', `${comp.name}.tsx`),
      tsx,
      writtenFiles,
    );
    exportLines.push(`export { ${comp.name} } from './${comp.name}.js';`);
    exportLines.push(`export type { ${comp.name}Props } from './${comp.name}.js';`);
  }
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'components', 'index.ts'),
    `${exportLines.join('\n')}\n`,
    writtenFiles,
  );

  if (distribution === 'package') {
    const visibility = input.brief.visibility ?? 'public';
    const packageJson = buildNpmPackageManifest({
      systemId,
      brandName: brand.name,
      version,
      styleMode,
      visibility,
      npmPackageName: input.npmPackageName,
    });
    const packageName = String(packageJson['name']);
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, 'package.json'),
      `${JSON.stringify(packageJson, null, 2)}\n`,
      writtenFiles,
    );
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, 'tsconfig.build.json'),
      `${JSON.stringify(buildTsconfigBuildJson(), null, 2)}\n`,
      writtenFiles,
    );
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, 'README.md'),
      buildNpmPackageReadme({ brandName: brand.name, packageName, version }),
      writtenFiles,
    );
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, 'LICENSE'),
      buildMitLicenseText(brand.name),
      writtenFiles,
    );
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, '.npmignore'),
      buildNpmIgnoreText(),
      writtenFiles,
    );
  } else if (distribution === 'source-copy') {
    const utilsTs = `/**
 * Self-contained className merge utility for ${brand.name} copy-paste components.
 */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter((value): value is string => typeof value === 'string' && value.trim().length > 0).join(' ');
}
`;
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, 'components', 'utils.ts'),
      utilsTs,
      writtenFiles,
    );
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, 'components', 'tokens.local.css'),
      tokensCss,
      writtenFiles,
    );
    const usageMd = `# ${brand.name} — Source-Copy Usage Guide

This bundle is distributed in **source-copy** mode so your team owns 100% of the component source code with zero external design-system runtime lock-in.

## Quick Copy-Paste Setup

1. Copy \`components/utils.ts\` and \`components/tokens.local.css\` (or \`tokens/tokens.css\`) into your application (for example \`src/ui/\`).
2. Import \`./tokens.local.css\` once in your root entry file.
3. Copy only the components you need from \`components/*.tsx\` (such as \`Button.tsx\`, \`Dialog.tsx\`, \`Tabs.tsx\`, \`Select.tsx\`).

## Included Self-Contained Components (${emittedComponents.length})

${emittedComponents.map((c) => `- \`components/${c.name}.tsx\` — ${c.description}`).join('\n')}
`;
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, 'SOURCE_COPY_USAGE.md'),
      usageMd,
      writtenFiles,
    );
  } else if (distribution === 'registry') {
    const registryCatalog = {
      $schema: 'https://ui.shadcn.com/schema/registry.json',
      schemaVersion: '1.0.0',
      name: systemId,
      version,
      distribution: 'registry',
      styleMode,
      items: emittedComponents.map((c) => ({
        name: slugify(c.name),
        type: 'registry:ui',
        title: c.name,
        description: c.description,
        category: c.category,
        dependencies: ['react', 'react-dom'],
        registryDependencies: c.name === 'Dialog' || c.name === 'Select' ? ['button'] : [],
        tokens: c.tokenRefs,
        files: [
          {
            path: `components/${c.name}.tsx`,
            type: 'registry:ui',
            target: `src/components/ui/${c.name}.tsx`,
          },
        ],
      })),
    };
    writeTextFile(
      canonicalOutputDir,
      path.join(outputDir, 'registry.json'),
      `${JSON.stringify(registryCatalog, null, 2)}\n`,
      writtenFiles,
    );
  }

  // Docs site + platform adapter
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'docs-site', 'index.html'),
    docs.html,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'docs-site', 'styles.css'),
    docs.css,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'docs-site', 'app.js'),
    docs.js,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'docs-site', 'platform-adapters', 'mdx-docs.json'),
    docs.mdxAdapterJson,
    writtenFiles,
  );

  // Service example screens
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'examples', 'desktop.html'),
    desktopExample,
    writtenFiles,
  );
  writeTextFile(
    canonicalOutputDir,
    path.join(outputDir, 'examples', 'mobile.html'),
    mobileExample,
    writtenFiles,
  );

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
    antiSlopAudit,
    designMdPath,
    tailwindV4CssPath,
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
  const files = collectSourceFiles(
    projectDir,
    new Set(['.css', '.scss', '.ts', '.tsx', '.js', '.jsx']),
  );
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
    for (const match of content.matchAll(
      /export\s+(?:default\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\b/g,
    )) {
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
      occurrences: [...rawHexOccurrences.entries()].map(
        ([hex, filesList]) => `${hex} (${filesList.length}x)`,
      ),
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
        purpose:
          'Establish baseline inventory of existing tokens, components, and inconsistencies.',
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
  const files = collectSourceFiles(
    projectDir,
    new Set(['.css', '.scss', '.ts', '.tsx', '.js', '.jsx']),
  );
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
            suggestion:
              'Replace raw hex literal with an approved semantic token such as var(--dss-color-brand-primary) or var(--dss-color-ink-primary).',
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
      if (
        /style=\{\{[^}]*(?:padding|margin|background|color)\s*:\s*['"](?!var\(--dss-)/i.test(
          lineText,
        )
      ) {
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
      codemodHints.push(
        `Search and replace "${tokenNameToCssVar(name)}" with its replacement token in ${newSpec.version}.`,
      );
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
        variantChanges.push({
          component: name,
          detail: `Added variant axis "${nextVar.name}"`,
          breaking: false,
        });
        continue;
      }
      const nextSet = new Set(nextVar.values);
      for (const oldVal of prevSet) {
        if (!nextSet.has(oldVal)) {
          const detail = `Removed variant value "${nextVar.name}=${oldVal}"`;
          variantChanges.push({ component: name, detail, breaking: true });
          breakingChanges.push(`${name}: ${detail}`);
          codemodHints.push(
            `Replace <${name} ${nextVar.name}="${oldVal}"> with "${nextVar.defaultValue ?? nextVar.values[0] ?? 'default'}".`,
          );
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
    ...propChanges.map(
      (p) => `- ${p.component}: ${p.detail}${p.breaking ? ' **[BREAKING]**' : ''}`,
    ),
    ...variantChanges.map(
      (v) => `- ${v.component}: ${v.detail}${v.breaking ? ' **[BREAKING]**' : ''}`,
    ),
    '',
    '## Recommended Migration Steps',
    ...(codemodHints.length > 0
      ? codemodHints.map((h, idx) => `${idx + 1}. ${h}`)
      : ['1. Update package version and run visual + accessibility verification.']),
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

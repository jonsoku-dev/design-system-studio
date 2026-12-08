import type { DesignSystemSpec } from '@dss/core-graph';
import {
  CommonSpecDiscoveryIndex,
  type CommonSpecDiscoveryQuery,
  type CommonSpecEnvelope,
  type CommonSpecValidationIssue,
  validateCommonSpecEnvelope,
} from './common-spec.js';

export type ExtensionKind = 'type' | 'style' | 'validator' | 'exporter' | 'consumer';

export interface ExtensionBase {
  id: string;
  name: string;
  version: string;
  namespace?: string;
  description?: string;
}

export interface TypeExtension extends ExtensionBase {
  kind: 'type';
  category: 'purpose' | 'component' | 'distribution' | 'platform';
  schemaHints: Record<string, string>;
}

export interface StyleExtension extends ExtensionBase {
  kind: 'style';
  styleFamily: string;
  defaultTokens: Record<string, string | number>;
}

export interface ValidatorExtension extends ExtensionBase {
  kind: 'validator';
  validate: (envelope: CommonSpecEnvelope) => CommonSpecValidationIssue[];
}

export interface ExportArtifact {
  path: string;
  content: string;
  mimeType: string;
}

export interface ExporterExtension extends ExtensionBase {
  kind: 'exporter';
  targetFormat: string;
  exportSpec: (envelope: CommonSpecEnvelope) => ExportArtifact[];
}

export interface ConsumerValidationReport {
  consumerId: string;
  specId: string;
  specVersion: string;
  compatible: boolean;
  issues: CommonSpecValidationIssue[];
}

export interface ConsumerExtension extends ExtensionBase {
  kind: 'consumer';
  supportedPlatforms: string[];
  validateConsumption: (envelope: CommonSpecEnvelope) => ConsumerValidationReport;
}

export type AnyExtension =
  | TypeExtension
  | StyleExtension
  | ValidatorExtension
  | ExporterExtension
  | ConsumerExtension;

export interface ExtensionLifecycleHooks {
  onRegister?: (extension: AnyExtension) => void;
  onUnregister?: (extension: AnyExtension) => void;
  onSpecLoaded?: (envelope: CommonSpecEnvelope) => void;
  onBeforeExport?: (exporterId: string, envelope: CommonSpecEnvelope) => void;
  onAfterExport?: (
    exporterId: string,
    envelope: CommonSpecEnvelope,
    artifacts: ExportArtifact[],
  ) => void;
}

export class ExtensionConflictError extends Error {
  readonly extensionKind: ExtensionKind;
  readonly extensionId: string;

  constructor(extensionKind: ExtensionKind, extensionId: string, message: string) {
    super(message);
    this.name = 'ExtensionConflictError';
    this.extensionKind = extensionKind;
    this.extensionId = extensionId;
  }
}

export class ExtensionExecutionError extends Error {
  readonly extensionKind: ExtensionKind;
  readonly extensionId: string;
  readonly diagnostic: CommonSpecValidationIssue;

  constructor(
    extensionKind: ExtensionKind,
    extensionId: string,
    diagnostic: CommonSpecValidationIssue,
    cause?: unknown,
  ) {
    super(diagnostic.message, cause !== undefined ? { cause } : undefined);
    this.name = 'ExtensionExecutionError';
    this.extensionKind = extensionKind;
    this.extensionId = extensionId;
    this.diagnostic = diagnostic;
  }
}

export interface SafeExportResult {
  ok: boolean;
  artifacts: ExportArtifact[];
  diagnostics: CommonSpecValidationIssue[];
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
  } else {
    for (const prop of Object.values(value as Record<string, unknown>)) {
      deepFreeze(prop);
    }
  }
  return Object.freeze(value);
}

function cloneFrozenEnvelope(envelope: CommonSpecEnvelope): CommonSpecEnvelope {
  return deepFreeze(structuredClone(envelope));
}

function makePluginErrorDiagnostic(
  kind: ExtensionKind,
  id: string,
  error: unknown,
): CommonSpecValidationIssue {
  const detail = error instanceof Error ? error.message : String(error);
  return {
    path: `extension.${kind}.${id}`,
    code: 'PLUGIN_EXECUTION_ERROR',
    message: `Plugin ${kind} "${id}" failed during execution: ${detail}`,
    severity: 'error',
  };
}

const EXTENSION_ID_PATTERN = /^[a-z0-9][a-z0-9._:/-]*$/i;

export class ExtensionRegistry {
  private readonly types = new Map<string, TypeExtension>();
  private readonly styles = new Map<string, StyleExtension>();
  private readonly validators = new Map<string, ValidatorExtension>();
  private readonly exporters = new Map<string, ExporterExtension>();
  private readonly consumers = new Map<string, ConsumerExtension>();
  private readonly namespaces = new Map<string, { kind: ExtensionKind; id: string }>();
  private readonly hooks: ExtensionLifecycleHooks[] = [];

  addLifecycleHooks(hooks: ExtensionLifecycleHooks): () => void {
    this.hooks.push(hooks);
    return () => {
      const idx = this.hooks.indexOf(hooks);
      if (idx !== -1) this.hooks.splice(idx, 1);
    };
  }

  private assertValidAndUnique<T extends AnyExtension>(store: Map<string, T>, ext: T): void {
    if (!EXTENSION_ID_PATTERN.test(ext.id)) {
      throw new Error(`Invalid extension id "${ext.id}".`);
    }
    if (store.has(ext.id)) {
      throw new ExtensionConflictError(
        ext.kind,
        ext.id,
        `Extension "${ext.id}" (${ext.kind}) is already registered.`,
      );
    }
    if (ext.namespace) {
      const existingNs = this.namespaces.get(ext.namespace);
      if (existingNs) {
        throw new ExtensionConflictError(
          ext.kind,
          ext.id,
          `Namespace "${ext.namespace}" is already claimed by ${existingNs.kind}:${existingNs.id}.`,
        );
      }
      this.namespaces.set(ext.namespace, { kind: ext.kind, id: ext.id });
    }
  }

  private notifyRegister(ext: AnyExtension): void {
    for (const hook of this.hooks) {
      hook.onRegister?.(ext);
    }
  }

  private notifyUnregister(ext: AnyExtension): void {
    for (const hook of this.hooks) {
      hook.onUnregister?.(ext);
    }
  }

  registerType(def: Omit<TypeExtension, 'kind'>): TypeExtension {
    const ext: TypeExtension = { ...def, kind: 'type' };
    this.assertValidAndUnique(this.types, ext);
    this.types.set(ext.id, ext);
    this.notifyRegister(ext);
    return ext;
  }

  registerStyle(def: Omit<StyleExtension, 'kind'>): StyleExtension {
    const ext: StyleExtension = { ...def, kind: 'style' };
    this.assertValidAndUnique(this.styles, ext);
    this.styles.set(ext.id, ext);
    this.notifyRegister(ext);
    return ext;
  }

  registerValidator(def: Omit<ValidatorExtension, 'kind'>): ValidatorExtension {
    const ext: ValidatorExtension = { ...def, kind: 'validator' };
    this.assertValidAndUnique(this.validators, ext);
    this.validators.set(ext.id, ext);
    this.notifyRegister(ext);
    return ext;
  }

  registerExporter(def: Omit<ExporterExtension, 'kind'>): ExporterExtension {
    const ext: ExporterExtension = { ...def, kind: 'exporter' };
    this.assertValidAndUnique(this.exporters, ext);
    this.exporters.set(ext.id, ext);
    this.notifyRegister(ext);
    return ext;
  }

  registerConsumer(def: Omit<ConsumerExtension, 'kind'>): ConsumerExtension {
    const ext: ConsumerExtension = { ...def, kind: 'consumer' };
    this.assertValidAndUnique(this.consumers, ext);
    this.consumers.set(ext.id, ext);
    this.notifyRegister(ext);
    return ext;
  }

  unregister(kind: ExtensionKind, id: string): boolean {
    const store = this.getStore(kind);
    const existing = store.get(id);
    if (!existing) return false;
    store.delete(id);
    if (existing.namespace) {
      this.namespaces.delete(existing.namespace);
    }
    this.notifyUnregister(existing);
    return true;
  }

  private getStore(kind: ExtensionKind): Map<string, AnyExtension> {
    switch (kind) {
      case 'type':
        return this.types as Map<string, AnyExtension>;
      case 'style':
        return this.styles as Map<string, AnyExtension>;
      case 'validator':
        return this.validators as Map<string, AnyExtension>;
      case 'exporter':
        return this.exporters as Map<string, AnyExtension>;
      case 'consumer':
        return this.consumers as Map<string, AnyExtension>;
    }
  }

  listTypes(): TypeExtension[] {
    return [...this.types.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  listStyles(): StyleExtension[] {
    return [...this.styles.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  listValidators(): ValidatorExtension[] {
    return [...this.validators.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  listExporters(): ExporterExtension[] {
    return [...this.exporters.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  listConsumers(): ConsumerExtension[] {
    return [...this.consumers.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  notifySpecLoaded(envelope: CommonSpecEnvelope): void {
    for (const hook of this.hooks) {
      try {
        hook.onSpecLoaded?.(cloneFrozenEnvelope(envelope));
      } catch {
        // Lifecycle hooks must not crash spec loading
      }
    }
  }

  runValidators(envelope: CommonSpecEnvelope): {
    valid: boolean;
    issues: CommonSpecValidationIssue[];
  } {
    const base = validateCommonSpecEnvelope(envelope);
    const issues: CommonSpecValidationIssue[] = [...base.errors, ...base.warnings];
    for (const validator of this.listValidators()) {
      try {
        const snapshot = cloneFrozenEnvelope(envelope);
        const result = validator.validate(snapshot);
        if (Array.isArray(result)) {
          issues.push(...result);
        } else {
          issues.push({
            path: `extension.validator.${validator.id}`,
            code: 'PLUGIN_INVALID_RETURN',
            message: `Plugin validator "${validator.id}" returned a non-array validation result.`,
            severity: 'error',
          });
        }
      } catch (error) {
        issues.push(makePluginErrorDiagnostic('validator', validator.id, error));
      }
    }
    return {
      valid: !issues.some((i) => i.severity === 'error'),
      issues,
    };
  }

  runExporterSafe(exporterId: string, envelope: CommonSpecEnvelope): SafeExportResult {
    const exporter = this.exporters.get(exporterId);
    if (!exporter) {
      return {
        ok: false,
        artifacts: [],
        diagnostics: [
          {
            path: `extension.exporter.${exporterId}`,
            code: 'EXPORTER_NOT_FOUND',
            message: `Exporter "${exporterId}" is not registered.`,
            severity: 'error',
          },
        ],
      };
    }

    const diagnostics: CommonSpecValidationIssue[] = [];
    for (const hook of this.hooks) {
      try {
        hook.onBeforeExport?.(exporterId, cloneFrozenEnvelope(envelope));
      } catch (error) {
        diagnostics.push(
          makePluginErrorDiagnostic('exporter', `${exporterId}:onBeforeExport`, error),
        );
      }
    }

    let artifacts: ExportArtifact[];
    try {
      const result = exporter.exportSpec(cloneFrozenEnvelope(envelope));
      if (!Array.isArray(result)) {
        diagnostics.push({
          path: `extension.exporter.${exporterId}`,
          code: 'PLUGIN_INVALID_RETURN',
          message: `Plugin exporter "${exporterId}" returned a non-array artifact list.`,
          severity: 'error',
        });
        return { ok: false, artifacts: [], diagnostics };
      }
      artifacts = result;
    } catch (error) {
      diagnostics.push(makePluginErrorDiagnostic('exporter', exporterId, error));
      return { ok: false, artifacts: [], diagnostics };
    }

    for (const hook of this.hooks) {
      try {
        hook.onAfterExport?.(exporterId, cloneFrozenEnvelope(envelope), artifacts);
      } catch (error) {
        diagnostics.push(
          makePluginErrorDiagnostic('exporter', `${exporterId}:onAfterExport`, error),
        );
      }
    }

    return {
      ok: !diagnostics.some((d) => d.severity === 'error'),
      artifacts,
      diagnostics,
    };
  }

  runExporter(exporterId: string, envelope: CommonSpecEnvelope): ExportArtifact[] {
    const exporter = this.exporters.get(exporterId);
    if (!exporter) {
      throw new Error(`Exporter "${exporterId}" is not registered.`);
    }
    const result = this.runExporterSafe(exporterId, envelope);
    if (!result.ok) {
      const primary = result.diagnostics[0] ?? {
        path: `extension.exporter.${exporterId}`,
        code: 'PLUGIN_EXECUTION_ERROR',
        message: `Exporter "${exporterId}" failed.`,
        severity: 'error' as const,
      };
      throw new ExtensionExecutionError('exporter', exporterId, primary);
    }
    return result.artifacts;
  }

  validateForConsumer(consumerId: string, envelope: CommonSpecEnvelope): ConsumerValidationReport {
    const consumer = this.consumers.get(consumerId);
    if (!consumer) {
      throw new Error(`Consumer "${consumerId}" is not registered.`);
    }
    try {
      const report = consumer.validateConsumption(cloneFrozenEnvelope(envelope));
      if (!report || typeof report !== 'object' || !Array.isArray(report.issues)) {
        return {
          consumerId: consumer.id,
          specId: envelope.spec.id,
          specVersion: envelope.spec.version,
          compatible: false,
          issues: [
            {
              path: `extension.consumer.${consumer.id}`,
              code: 'PLUGIN_INVALID_RETURN',
              message: `Plugin consumer "${consumer.id}" returned an invalid ConsumerValidationReport.`,
              severity: 'error',
            },
          ],
        };
      }
      return report;
    } catch (error) {
      return {
        consumerId: consumer.id,
        specId: envelope.spec.id,
        specVersion: envelope.spec.version,
        compatible: false,
        issues: [makePluginErrorDiagnostic('consumer', consumer.id, error)],
      };
    }
  }
}

function toCssVarName(tokenId: string): string {
  return `--dss-${tokenId.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}`;
}

const UNSAFE_CSS_URL_RE =
  /url\s*\(\s*(['"]?)\s*(?:javascript:|vbscript:|data:|file:|https?:|\/\/)/i;
const CSS_EXPRESSION_RE = /expression\s*\(/i;
const CSS_CLOSE_STYLE_RE = /<\/\s*style/i;

function stripBalancedFunctionCall(
  input: string,
  fnNamePattern: RegExp,
  shouldStrip: (fullCall: string, inner: string) => boolean,
): string {
  let out = '';
  let idx = 0;
  while (idx < input.length) {
    fnNamePattern.lastIndex = idx;
    const match = fnNamePattern.exec(input);
    if (!match) {
      out += input.slice(idx);
      break;
    }
    out += input.slice(idx, match.index);
    const openParenIdx = match.index + match[0].length - 1;
    let depth = 1;
    let cursor = openParenIdx + 1;
    while (cursor < input.length && depth > 0) {
      if (input[cursor] === '(') depth += 1;
      else if (input[cursor] === ')') depth -= 1;
      cursor += 1;
    }
    const fullCall = input.slice(match.index, cursor);
    const inner =
      depth === 0 ? input.slice(openParenIdx + 1, cursor - 1) : input.slice(openParenIdx + 1);
    if (!shouldStrip(fullCall, inner)) {
      out += fullCall;
    }
    idx = cursor;
  }
  return out;
}

export function sanitizeCssValue(rawValue: string): string {
  let sanitized = rawValue.replace(/\u0000/g, '').trim();

  // Strip </style...> and any embedded HTML tags
  sanitized = sanitized.replace(/<\/\s*style[\s\S]*/gi, '');
  sanitized = sanitized.replace(/<[^>]*>/g, '');

  // Strip CSS comments and comment tokens
  sanitized = sanitized.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\*|\*\//g, '');

  // Strip expression(...) including nested parentheses (e.g. expression(alert(1)))
  sanitized = stripBalancedFunctionCall(sanitized, /expression\s*\(/gi, () => true);

  // Strip unsafe url(...) including nested parentheses (e.g. url(javascript:alert(1)))
  sanitized = stripBalancedFunctionCall(sanitized, /url\s*\(/gi, (fullMatch, inner) => {
    const trimmedInner = inner
      .trim()
      .replace(/^['"]|['"]$/g, '')
      .trim();
    return (
      UNSAFE_CSS_URL_RE.test(fullMatch) ||
      /^(?:javascript:|vbscript:|data:|file:|https?:|\/\/)/i.test(trimmedInner) ||
      /[;{}<>\\\r\n]/.test(trimmedInner)
    );
  });

  // Strip @import / @charset directives
  sanitized = sanitized.replace(/@(?:import|charset)\b[^;{}]*/gi, '');

  // Truncate at CSS declaration/block terminators or newlines to prevent rule injection
  const injectionIdx = sanitized.search(/[;{}\r\n]/);
  if (injectionIdx !== -1) {
    sanitized = sanitized.slice(0, injectionIdx);
  }

  // Final guard against any remaining unsafe characters
  sanitized = sanitized.replace(/[;{}<>]/g, '').trim();
  if (
    !sanitized ||
    CSS_CLOSE_STYLE_RE.test(sanitized) ||
    CSS_EXPRESSION_RE.test(sanitized) ||
    UNSAFE_CSS_URL_RE.test(sanitized)
  ) {
    return 'initial';
  }
  return sanitized;
}

function sanitizeCssComment(text: string): string {
  return text
    .replace(/<\/\s*style/gi, '')
    .replace(/\/\*|\*\//g, '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function formatCssValue(value: string | number | Record<string, unknown>): string {
  if (typeof value === 'string') return sanitizeCssValue(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'initial';
  const flattened = Object.entries(value)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(', ');
  return sanitizeCssValue(flattened);
}

export class ExternalWebStarterAdapter {
  readonly id: string;
  readonly name: string;
  readonly version = '1.0.0';

  constructor(options?: { id?: string; name?: string }) {
    this.id = options?.id ?? 'external-web-starter';
    this.name = options?.name ?? 'External Web Starter Adapter';
  }

  discoverWebSystems(
    index: CommonSpecDiscoveryIndex,
    query?: Omit<CommonSpecDiscoveryQuery, 'platform'>,
  ) {
    return index.discover({
      ...query,
      platform: 'web',
    });
  }

  validateSpec(envelope: CommonSpecEnvelope): ConsumerValidationReport {
    const issues: CommonSpecValidationIssue[] = [];
    const base = validateCommonSpecEnvelope(envelope);
    issues.push(...base.errors);

    const platforms = (envelope.spec.dimensions?.platforms ?? []).map((p) => p.toLowerCase());
    if (platforms.length > 0 && !platforms.includes('web')) {
      issues.push({
        path: 'spec.dimensions.platforms',
        code: 'WEB_PLATFORM_UNSUPPORTED',
        message: 'Design system does not declare "web" in dimensions.platforms.',
        severity: 'error',
      });
    }

    const hasColorToken = envelope.spec.tokens.some((t) => t.category === 'color');
    if (!hasColorToken) {
      issues.push({
        path: 'spec.tokens',
        code: 'MISSING_COLOR_TOKENS',
        message: 'Web consumer requires at least one color token.',
        severity: 'error',
      });
    }

    for (const component of envelope.spec.components) {
      if (!component.accessibility?.role) {
        issues.push({
          path: `spec.components.${component.id}.accessibility.role`,
          code: 'MISSING_A11Y_ROLE',
          message: `Component "${component.id}" is missing an accessibility role for web consumption.`,
          severity: 'warning',
        });
      }
    }

    return {
      consumerId: this.id,
      specId: envelope.spec.id,
      specVersion: envelope.spec.version,
      compatible: !issues.some((i) => i.severity === 'error'),
      issues,
    };
  }

  exportWebBundle(envelope: CommonSpecEnvelope): ExportArtifact[] {
    const spec: DesignSystemSpec = envelope.spec;
    const cssLines = [
      `/* Generated by ${sanitizeCssComment(this.name)} for ${sanitizeCssComment(spec.name)} v${sanitizeCssComment(spec.version)} */`,
      ':root {',
      ...spec.tokens.map((t) => `  ${toCssVarName(t.id)}: ${formatCssValue(t.value)};`),
      '}',
      '',
    ];

    const componentManifest = {
      adapter: this.id,
      specId: spec.id,
      specVersion: spec.version,
      checksum: envelope.checksum,
      tokens: spec.tokens.map((t) => ({
        id: t.id,
        cssVar: toCssVarName(t.id),
        category: t.category,
        tier: t.tier,
      })),
      components: spec.components.map((c) => ({
        id: c.id,
        name: c.name,
        category: c.category,
        variants: c.variants.map((v) => v.name),
        states: c.states.map((s) => s.name),
        tokenRefs: c.tokenRefs,
        role: c.accessibility?.role ?? null,
      })),
    };

    return [
      {
        path: 'tokens.css',
        content: cssLines.join('\n'),
        mimeType: 'text/css',
      },
      {
        path: 'web-manifest.json',
        content: JSON.stringify(componentManifest, null, 2),
        mimeType: 'application/json',
      },
    ];
  }

  registerWith(registry: ExtensionRegistry): void {
    registry.registerExporter({
      id: `${this.id}:exporter`,
      name: `${this.name} Exporter`,
      version: this.version,
      namespace: `${this.id}.export`,
      targetFormat: 'web-css-manifest',
      exportSpec: (envelope) => this.exportWebBundle(envelope),
    });

    registry.registerConsumer({
      id: `${this.id}:consumer`,
      name: `${this.name} Consumer`,
      version: this.version,
      namespace: `${this.id}.consume`,
      supportedPlatforms: ['web'],
      validateConsumption: (envelope) => this.validateSpec(envelope),
    });
  }
}

export function registerExternalWebStarterAdapter(
  registry: ExtensionRegistry,
  options?: { id?: string; name?: string },
): ExternalWebStarterAdapter {
  const adapter = new ExternalWebStarterAdapter(options);
  adapter.registerWith(registry);
  return adapter;
}

/** @deprecated Use `ExternalWebStarterAdapter` instead. Kept for backwards compatibility. */
/** @deprecated Use `ExternalWebStarterAdapter` instead. Kept for backwards compatibility. */
export {
  ExternalWebStarterAdapter as LineStarterWebAdapter,
  ExternalWebStarterAdapter as ExternalWebAdapter,
};

/** @deprecated Use `registerExternalWebStarterAdapter` instead. Kept for backwards compatibility. */
export function registerLineStarterWebAdapter(
  registry: ExtensionRegistry,
): ExternalWebStarterAdapter {
  const adapter = new ExternalWebStarterAdapter({
    id: 'line-starter-web',
    name: 'LINE Starter Web Adapter',
  });
  adapter.registerWith(registry);
  return adapter;
}

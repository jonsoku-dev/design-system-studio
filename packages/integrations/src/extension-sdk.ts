import type { DesignSystemSpec } from '@dss/core-graph';
import {
  CommonSpecDiscoveryIndex,
  validateCommonSpecEnvelope,
  type CommonSpecDiscoveryQuery,
  type CommonSpecEnvelope,
  type CommonSpecValidationIssue,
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
  onAfterExport?: (exporterId: string, envelope: CommonSpecEnvelope, artifacts: ExportArtifact[]) => void;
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

  private assertValidAndUnique<T extends AnyExtension>(
    store: Map<string, T>,
    ext: T,
  ): void {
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
      hook.onSpecLoaded?.(envelope);
    }
  }

  runValidators(envelope: CommonSpecEnvelope): {
    valid: boolean;
    issues: CommonSpecValidationIssue[];
  } {
    const base = validateCommonSpecEnvelope(envelope);
    const issues: CommonSpecValidationIssue[] = [...base.errors, ...base.warnings];
    for (const validator of this.listValidators()) {
      issues.push(...validator.validate(envelope));
    }
    return {
      valid: !issues.some((i) => i.severity === 'error'),
      issues,
    };
  }

  runExporter(exporterId: string, envelope: CommonSpecEnvelope): ExportArtifact[] {
    const exporter = this.exporters.get(exporterId);
    if (!exporter) {
      throw new Error(`Exporter "${exporterId}" is not registered.`);
    }
    for (const hook of this.hooks) {
      hook.onBeforeExport?.(exporterId, envelope);
    }
    const artifacts = exporter.exportSpec(envelope);
    for (const hook of this.hooks) {
      hook.onAfterExport?.(exporterId, envelope, artifacts);
    }
    return artifacts;
  }

  validateForConsumer(consumerId: string, envelope: CommonSpecEnvelope): ConsumerValidationReport {
    const consumer = this.consumers.get(consumerId);
    if (!consumer) {
      throw new Error(`Consumer "${consumerId}" is not registered.`);
    }
    return consumer.validateConsumption(envelope);
  }
}

function toCssVarName(tokenId: string): string {
  return `--dss-${tokenId.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}`;
}

function formatCssValue(value: string | number | Record<string, unknown>): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

export class LineStarterWebAdapter {
  readonly id = 'line-starter-web';
  readonly name = 'LINE Starter Web Adapter';
  readonly version = '1.0.0';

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
      `/* Generated by ${this.name} for ${spec.name} v${spec.version} */`,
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

export { LineStarterWebAdapter as ExternalWebAdapter };

export function registerLineStarterWebAdapter(
  registry: ExtensionRegistry,
): LineStarterWebAdapter {
  const adapter = new LineStarterWebAdapter();
  adapter.registerWith(registry);
  return adapter;
}

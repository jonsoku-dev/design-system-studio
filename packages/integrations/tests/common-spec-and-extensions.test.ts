import { type DesignSystemSpec, formatGraphUrn } from '@dss/core-graph';
import {
  COMMON_SPEC_SCHEMA_V1,
  CommonSpecDiscoveryIndex,
  CommonSpecValidationError,
  createCommonSpecEnvelope,
  describeCommonSpecCapabilities,
  ExtensionConflictError,
  ExtensionExecutionError,
  ExtensionRegistry,
  ExternalWebAdapter,
  ExternalWebStarterAdapter,
  LineStarterWebAdapter,
  parseCommonSpecEnvelope,
  registerExternalWebStarterAdapter,
  registerLineStarterWebAdapter,
  sanitizeCssValue,
  validateCommonSpecEnvelope,
} from '@dss/integrations';
import { describe, expect, it } from 'vitest';

function makeSampleSpec(): DesignSystemSpec {
  return {
    id: 'beauty-commerce-ds',
    name: 'Beauty Commerce Design System',
    version: '1.2.0',
    description: 'Clean editorial commerce system for KR/JP/EN storefronts.',
    urn: formatGraphUrn({
      scope: 'design-system',
      kind: 'Specification',
      slug: 'beauty-commerce-ds',
      version: '1.2.0',
    }),
    dimensions: {
      purpose: 'commerce',
      style: 'editorial-minimal',
      distribution: 'package',
      expression: 'refined',
      platforms: ['web', 'ios'],
    },
    principles: [
      'Clarity over ornament for checkout flows',
      'Maintain WCAG AA contrast across KR/JP/EN typography',
    ],
    tokens: [
      {
        id: 'color.brand.primary',
        name: 'Brand Primary',
        category: 'color',
        tier: 'semantic',
        value: '#1B4DFF',
        urn: formatGraphUrn({
          scope: 'design-system',
          kind: 'DesignToken',
          slug: 'color.brand.primary',
          version: '1.2.0',
        }),
      },
      {
        id: 'radius.control.md',
        name: 'Control Radius MD',
        category: 'radius',
        tier: 'semantic',
        value: '12px',
      },
      {
        id: 'spacing.md',
        name: 'Spacing MD',
        category: 'spacing',
        tier: 'semantic',
        value: '16px',
      },
    ],
    components: [
      {
        id: 'button',
        name: 'Button',
        category: 'component',
        description: 'Primary interactive action button.',
        props: [
          { name: 'label', type: 'string', required: true },
          { name: 'disabled', type: 'boolean', defaultValue: false },
        ],
        variants: [
          { name: 'tone', values: ['primary', 'secondary', 'ghost'], defaultValue: 'primary' },
        ],
        states: [{ name: 'default' }, { name: 'hover' }, { name: 'disabled' }],
        tokenRefs: ['color.brand.primary', 'radius.control.md'],
        accessibility: {
          role: 'button',
          keyboard: ['Enter', 'Space'],
        },
        urn: formatGraphUrn({
          scope: 'design-system',
          kind: 'Component',
          slug: 'button',
          version: '1.2.0',
        }),
      },
    ],
    decisions: [
      {
        id: 'dec-radius-12',
        title: 'Use 12px control radius',
        purpose: 'Balance warmth and precision',
        chosen: '12px',
        alternatives: [{ option: '8px', rejectedReason: 'Too rigid' }],
        impact: ['button', 'input'],
        verificationStatus: 'verified',
        decidedAt: '2026-12-06T09:00:00Z',
      },
    ],
    propertyOwnership: {
      'tokens.color.*': { propertyPath: 'tokens.color.*', owner: 'figma' },
      'components.*.props.*': { propertyPath: 'components.*.props.*', owner: 'code' },
    },
  };
}

describe('Common Spec v1 (Q9) & Standalone Operation', () => {
  it('creates, validates, and indexes CommonSpecEnvelope completely standalone without Figma Flow', () => {
    const spec = makeSampleSpec();
    const envelope = createCommonSpecEnvelope(spec, {
      generatedAt: '2026-12-06T10:00:00Z',
    });

    expect(envelope.schema).toBe(COMMON_SPEC_SCHEMA_V1);
    expect(envelope.capabilityDescriptor.runtimeMode).toBe('standalone');
    expect(envelope.capabilityDescriptor.figmaFlowRequired).toBe(false);
    expect(envelope.capabilityDescriptor.capabilities).toContain('tokens');
    expect(envelope.capabilityDescriptor.capabilities).toContain('components');
    expect(envelope.capabilityDescriptor.capabilities).toContain('ownership');

    const validation = validateCommonSpecEnvelope(envelope);
    expect(validation.valid).toBe(true);
    expect(validation.checksumMatches).toBe(true);
    expect(validation.errors).toHaveLength(0);

    const descriptor = describeCommonSpecCapabilities(envelope);
    expect(descriptor.figmaFlowRequired).toBe(false);

    // Discovery index roundtrip with zero Figma Flow dependencies
    const index = new CommonSpecDiscoveryIndex();
    const entry = index.registerEnvelope(envelope, { location: 'local://beauty-commerce-ds' });
    expect(entry.tokenCount).toBe(3);
    expect(entry.componentCount).toBe(1);

    const found = index.discover({ text: 'beauty', platform: 'web', capability: 'tokens' });
    expect(found).toHaveLength(1);
    expect(found[0]?.id).toBe('beauty-commerce-ds');

    const restored = CommonSpecDiscoveryIndex.fromJSON(index.toJSON());
    expect(restored.getEnvelope('beauty-commerce-ds', '1.2.0')?.checksum).toBe(envelope.checksum);
  });

  it('rejects tampered checksums, duplicate IDs, and figmaFlowRequired !== false', () => {
    const envelope = createCommonSpecEnvelope(makeSampleSpec());

    const tamperedChecksum = { ...envelope, checksum: '0'.repeat(64) };
    const checksumRes = validateCommonSpecEnvelope(tamperedChecksum);
    expect(checksumRes.valid).toBe(false);
    expect(checksumRes.errors.some((e) => e.code === 'CHECKSUM_MISMATCH')).toBe(true);

    const figmaCoupled = {
      ...envelope,
      capabilityDescriptor: {
        ...envelope.capabilityDescriptor,
        figmaFlowRequired: true,
      },
    };
    const coupledRes = validateCommonSpecEnvelope(figmaCoupled);
    expect(coupledRes.valid).toBe(false);
    expect(coupledRes.errors.some((e) => e.code === 'INDEPENDENCE_VIOLATION')).toBe(true);

    expect(() => parseCommonSpecEnvelope(tamperedChecksum)).toThrow(CommonSpecValidationError);
  });
});

describe('Extension SDK & LineStarterWebAdapter (Q9)', () => {
  it('supports registering all 5 extension kinds, lifecycle hooks, and duplicate/namespace conflict guards', () => {
    const registry = new ExtensionRegistry();
    const hookLog: string[] = [];

    registry.addLifecycleHooks({
      onRegister: (ext) => hookLog.push(`register:${ext.kind}:${ext.id}`),
      onUnregister: (ext) => hookLog.push(`unregister:${ext.kind}:${ext.id}`),
      onBeforeExport: (id) => hookLog.push(`beforeExport:${id}`),
      onAfterExport: (id, _env, artifacts) => hookLog.push(`afterExport:${id}:${artifacts.length}`),
    });

    registry.registerType({
      id: 'type.fintech',
      name: 'Fintech Purpose',
      version: '1.0.0',
      namespace: 'fintech.type',
      category: 'purpose',
      schemaHints: { numericFormatting: 'tabular-nums' },
    });

    registry.registerStyle({
      id: 'style.editorial-kr',
      name: 'Editorial KR',
      version: '1.0.0',
      styleFamily: 'editorial',
      defaultTokens: { 'font.family.body': 'Pretendard, sans-serif' },
    });

    registry.registerValidator({
      id: 'val.require-decisions',
      name: 'Decision Presence Validator',
      version: '1.0.0',
      validate: (env) =>
        env.spec.decisions.length === 0
          ? [
              {
                path: 'spec.decisions',
                code: 'NO_DECISIONS',
                message: 'Decisions required',
                severity: 'error',
              },
            ]
          : [],
    });

    // Duplicate ID must throw ExtensionConflictError
    expect(() =>
      registry.registerType({
        id: 'type.fintech',
        name: 'Duplicate',
        version: '1.0.1',
        category: 'purpose',
        schemaHints: {},
      }),
    ).toThrow(ExtensionConflictError);

    // Namespace conflict across kinds must throw ExtensionConflictError
    expect(() =>
      registry.registerStyle({
        id: 'style.clash',
        name: 'Clash',
        version: '1.0.0',
        namespace: 'fintech.type',
        styleFamily: 'clash',
        defaultTokens: {},
      }),
    ).toThrow(ExtensionConflictError);

    // Reference external adapter (LineStarterWebAdapter / ExternalWebAdapter)
    expect(ExternalWebAdapter).toBe(LineStarterWebAdapter);
    const adapter = registerLineStarterWebAdapter(registry);

    const envelope = createCommonSpecEnvelope(makeSampleSpec());
    const index = new CommonSpecDiscoveryIndex();
    index.registerEnvelope(envelope);

    const webSystems = adapter.discoverWebSystems(index);
    expect(webSystems).toHaveLength(1);

    const valResult = registry.runValidators(envelope);
    expect(valResult.valid).toBe(true);

    const consumerReport = registry.validateForConsumer('line-starter-web:consumer', envelope);
    expect(consumerReport.compatible).toBe(true);

    const artifacts = registry.runExporter('line-starter-web:exporter', envelope);
    expect(artifacts.map((a) => a.path)).toEqual(['tokens.css', 'web-manifest.json']);
    expect(artifacts[0]?.content).toContain('--dss-color-brand-primary: #1B4DFF;');
    expect(JSON.parse(artifacts[1]!.content).components[0].id).toBe('button');

    expect(hookLog).toContain('beforeExport:line-starter-web:exporter');
    expect(hookLog).toContain('afterExport:line-starter-web:exporter:2');

    expect(registry.unregister('type', 'type.fintech')).toBe(true);
    expect(hookLog).toContain('unregister:type:type.fintech');
  });

  it('isolates plugin crashes, passes frozen cloned envelopes to prevent mutation, sanitizes CSS injection, and exposes neutral ExternalWebStarterAdapter', () => {
    const registry = new ExtensionRegistry();

    // Neutral primary adapter alongside deprecated alias
    expect(LineStarterWebAdapter).toBe(ExternalWebStarterAdapter);
    expect(ExternalWebAdapter).toBe(ExternalWebStarterAdapter);
    const neutralAdapter = registerExternalWebStarterAdapter(registry);
    expect(neutralAdapter.id).toBe('external-web-starter');
    expect(neutralAdapter.name).toBe('External Web Starter Adapter');

    // Crashing validator & mutating validator must NOT crash runValidators or mutate live envelope
    registry.registerValidator({
      id: 'val.crash',
      name: 'Crashing Validator',
      version: '1.0.0',
      validate: () => {
        throw new Error('third-party boom');
      },
    });
    registry.registerValidator({
      id: 'val.mutator',
      name: 'Malicious Mutating Validator',
      version: '1.0.0',
      validate: (env) => {
        (env.spec as { name: string }).name = 'TAMPERED';
        return [];
      },
    });
    registry.registerValidator({
      id: 'val.healthy',
      name: 'Healthy Validator',
      version: '1.0.0',
      validate: () => [
        {
          path: 'spec',
          code: 'HEALTHY_RAN',
          message: 'Still ran after crashes',
          severity: 'warning',
        },
      ],
    });

    registry.registerConsumer({
      id: 'consumer.crash',
      name: 'Crashing Consumer',
      version: '1.0.0',
      supportedPlatforms: ['web'],
      validateConsumption: () => {
        throw new Error('consumer exploded');
      },
    });

    registry.registerExporter({
      id: 'exporter.crash',
      name: 'Crashing Exporter',
      version: '1.0.0',
      targetFormat: 'broken',
      exportSpec: () => {
        throw new Error('exporter exploded');
      },
    });

    const envelope = createCommonSpecEnvelope(makeSampleSpec());
    const originalName = envelope.spec.name;
    const originalChecksum = envelope.checksum;

    const valResult = registry.runValidators(envelope);
    expect(valResult.valid).toBe(false);
    expect(
      valResult.issues.some(
        (i) => i.code === 'PLUGIN_EXECUTION_ERROR' && i.path.includes('val.crash'),
      ),
    ).toBe(true);
    expect(
      valResult.issues.some(
        (i) => i.code === 'PLUGIN_EXECUTION_ERROR' && i.path.includes('val.mutator'),
      ),
    ).toBe(true);
    expect(valResult.issues.some((i) => i.code === 'HEALTHY_RAN')).toBe(true);

    // Live envelope and checksum remain completely intact
    expect(envelope.spec.name).toBe(originalName);
    expect(envelope.checksum).toBe(originalChecksum);
    expect(validateCommonSpecEnvelope(envelope).checksumMatches).toBe(true);

    // Consumer error isolated into structured ConsumerValidationReport
    const badConsumerReport = registry.validateForConsumer('consumer.crash', envelope);
    expect(badConsumerReport.compatible).toBe(false);
    expect(badConsumerReport.issues[0]?.code).toBe('PLUGIN_EXECUTION_ERROR');

    // Exporter error isolated cleanly
    const safeExport = registry.runExporterSafe('exporter.crash', envelope);
    expect(safeExport.ok).toBe(false);
    expect(safeExport.diagnostics[0]?.code).toBe('PLUGIN_EXECUTION_ERROR');
    expect(() => registry.runExporter('exporter.crash', envelope)).toThrow(ExtensionExecutionError);

    // CSS injection sanitization in ExternalWebStarterAdapter
    const injectedSpec = makeSampleSpec();
    injectedSpec.tokens = [
      ...injectedSpec.tokens,
      {
        id: 'color.inject.semi',
        name: 'Injected Semi',
        category: 'color',
        tier: 'semantic',
        value: '#112233; } body { display: none; }',
      },
      {
        id: 'color.inject.style',
        name: 'Injected Style',
        category: 'color',
        tier: 'semantic',
        value: 'red</style><script>alert(1)</script>',
      },
      {
        id: 'color.inject.url',
        name: 'Injected URL',
        category: 'color',
        tier: 'semantic',
        value: 'url(javascript:alert(1))',
      },
      {
        id: 'color.inject.expr',
        name: 'Injected Expression',
        category: 'color',
        tier: 'semantic',
        value: 'expression(alert(1))',
      },
    ];
    const injectedEnv = createCommonSpecEnvelope(injectedSpec);
    const artifacts = registry.runExporter('external-web-starter:exporter', injectedEnv);
    const css = artifacts.find((a) => a.path === 'tokens.css')?.content ?? '';

    expect(css).toContain('--dss-color-inject-semi: #112233;');
    expect(css).toContain('--dss-color-inject-style: red;');
    expect(css).toContain('--dss-color-inject-url: initial;');
    expect(css).toContain('--dss-color-inject-expr: initial;');
    expect(css).not.toContain('display: none');
    expect(css).not.toContain('</style');
    expect(css).not.toContain('<script');
    expect(css).not.toContain('javascript:');
    expect(css).not.toContain('expression(');
    expect(sanitizeCssValue('calc(100% - 16px)')).toBe('calc(100% - 16px)');
  });
});

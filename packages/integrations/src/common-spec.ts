import { createHash } from 'node:crypto';
import {
  type DesignSystemDimensions,
  type DesignSystemSpec,
  type GraphUrn,
  type InheritedSystemRecord,
  isGraphUrn,
} from '@dss/core-graph';

export const COMMON_SPEC_SCHEMA_V1 = 'dss-common-spec-v1' as const;
export const COMMON_SPEC_VERSION = '1.0.0' as const;

export const COMMON_SPEC_CAPABILITIES = [
  'tokens',
  'components',
  'principles',
  'decisions',
  'ownership',
  'inheritance',
  'ai-guidance',
  'figma-sync',
  'exporters',
] as const;

export type CommonSpecCapability = (typeof COMMON_SPEC_CAPABILITIES)[number];

export interface CommonSpecCapabilityDescriptor {
  schema: typeof COMMON_SPEC_SCHEMA_V1;
  specVersion: typeof COMMON_SPEC_VERSION;
  runtimeMode: 'standalone' | 'connected';
  figmaFlowRequired: false;
  capabilities: CommonSpecCapability[];
  supportedPlatforms: string[];
  extensions: string[];
}

export interface CommonSpecEnvelope {
  schema: typeof COMMON_SPEC_SCHEMA_V1;
  specVersion: typeof COMMON_SPEC_VERSION;
  generatedAt: string;
  checksum: string;
  capabilityDescriptor: CommonSpecCapabilityDescriptor;
  spec: DesignSystemSpec;
  inheritance?: InheritedSystemRecord;
  metadata?: Record<string, unknown>;
}

export interface CommonSpecValidationIssue {
  path: string;
  code: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface CommonSpecValidationResult {
  valid: boolean;
  errors: CommonSpecValidationIssue[];
  warnings: CommonSpecValidationIssue[];
  checksumMatches: boolean;
}

export interface CommonSpecDiscoveryEntry {
  id: string;
  name: string;
  version: string;
  urn?: GraphUrn;
  description?: string;
  dimensions?: DesignSystemDimensions;
  tokenCount: number;
  componentCount: number;
  capabilities: CommonSpecCapability[];
  location?: string;
  checksum: string;
  registeredAt: string;
}

export interface CommonSpecDiscoveryQuery {
  text?: string;
  platform?: string;
  purpose?: string;
  style?: string;
  capability?: CommonSpecCapability;
}

export class CommonSpecValidationError extends Error {
  readonly issues: readonly CommonSpecValidationIssue[];

  constructor(message: string, issues: readonly CommonSpecValidationIssue[]) {
    super(message);
    this.name = 'CommonSpecValidationError';
    this.issues = issues;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }
  if (isRecord(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const entry = value[key];
      if (entry !== undefined) {
        sorted[key] = canonicalize(entry);
      }
    }
    return sorted;
  }
  return value;
}

export function computeSpecChecksum(spec: DesignSystemSpec): string {
  const canonical = JSON.stringify(canonicalize(spec));
  return createHash('sha256').update(canonical).digest('hex');
}

function deriveCapabilities(
  spec: DesignSystemSpec,
  inheritance?: InheritedSystemRecord,
  extra?: CommonSpecCapability[],
): CommonSpecCapability[] {
  const caps = new Set<CommonSpecCapability>(['ai-guidance', 'exporters']);
  if (spec.tokens.length > 0) caps.add('tokens');
  if (spec.components.length > 0) caps.add('components');
  if (spec.principles.length > 0) caps.add('principles');
  if (spec.decisions.length > 0) caps.add('decisions');
  if (
    (spec.propertyOwnership && Object.keys(spec.propertyOwnership).length > 0) ||
    spec.tokens.some((t) => Boolean(t.ownership)) ||
    spec.components.some((c) => Boolean(c.ownership && Object.keys(c.ownership).length > 0))
  ) {
    caps.add('ownership');
  }
  if (inheritance || spec.extends) {
    caps.add('inheritance');
  }
  for (const cap of extra ?? []) {
    caps.add(cap);
  }
  return [...caps].sort();
}

export function createCommonSpecEnvelope(
  spec: DesignSystemSpec,
  options?: {
    generatedAt?: string;
    runtimeMode?: 'standalone' | 'connected';
    inheritance?: InheritedSystemRecord;
    extensions?: string[];
    extraCapabilities?: CommonSpecCapability[];
    metadata?: Record<string, unknown>;
  },
): CommonSpecEnvelope {
  const generatedAt = options?.generatedAt ?? new Date().toISOString();
  const checksum = computeSpecChecksum(spec);
  const capabilities = deriveCapabilities(spec, options?.inheritance, options?.extraCapabilities);
  const supportedPlatforms = [...(spec.dimensions?.platforms ?? ['web'])];

  const envelope: CommonSpecEnvelope = {
    schema: COMMON_SPEC_SCHEMA_V1,
    specVersion: COMMON_SPEC_VERSION,
    generatedAt,
    checksum,
    capabilityDescriptor: {
      schema: COMMON_SPEC_SCHEMA_V1,
      specVersion: COMMON_SPEC_VERSION,
      runtimeMode: options?.runtimeMode ?? 'standalone',
      figmaFlowRequired: false,
      capabilities,
      supportedPlatforms,
      extensions: [...new Set(options?.extensions ?? [])].sort(),
    },
    spec,
    inheritance: options?.inheritance,
    metadata: options?.metadata ? { ...options.metadata } : undefined,
  };

  const validation = validateCommonSpecEnvelope(envelope);
  if (!validation.valid) {
    throw new CommonSpecValidationError(
      `Invalid CommonSpecEnvelope: ${validation.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
      validation.errors,
    );
  }

  return envelope;
}

export function describeCommonSpecCapabilities(
  envelope: CommonSpecEnvelope,
): CommonSpecCapabilityDescriptor {
  return {
    ...envelope.capabilityDescriptor,
    capabilities: [...envelope.capabilityDescriptor.capabilities],
    supportedPlatforms: [...envelope.capabilityDescriptor.supportedPlatforms],
    extensions: [...envelope.capabilityDescriptor.extensions],
  };
}

export function validateCommonSpecEnvelope(raw: unknown): CommonSpecValidationResult {
  const errors: CommonSpecValidationIssue[] = [];
  const warnings: CommonSpecValidationIssue[] = [];

  if (!isRecord(raw)) {
    return {
      valid: false,
      errors: [
        {
          path: '$',
          code: 'INVALID_TYPE',
          message: 'Envelope must be an object.',
          severity: 'error',
        },
      ],
      warnings,
      checksumMatches: false,
    };
  }

  if (raw['schema'] !== COMMON_SPEC_SCHEMA_V1) {
    errors.push({
      path: 'schema',
      code: 'UNSUPPORTED_SCHEMA',
      message: `Expected schema "${COMMON_SPEC_SCHEMA_V1}", received "${String(raw['schema'])}".`,
      severity: 'error',
    });
  }

  if (raw['specVersion'] !== COMMON_SPEC_VERSION) {
    errors.push({
      path: 'specVersion',
      code: 'UNSUPPORTED_VERSION',
      message: `Expected specVersion "${COMMON_SPEC_VERSION}", received "${String(raw['specVersion'])}".`,
      severity: 'error',
    });
  }

  if (typeof raw['generatedAt'] !== 'string' || raw['generatedAt'].trim().length === 0) {
    errors.push({
      path: 'generatedAt',
      code: 'MISSING_FIELD',
      message: 'generatedAt must be a non-empty ISO timestamp string.',
      severity: 'error',
    });
  }

  const descriptor = raw['capabilityDescriptor'];
  if (!isRecord(descriptor)) {
    errors.push({
      path: 'capabilityDescriptor',
      code: 'MISSING_FIELD',
      message: 'capabilityDescriptor must be an object.',
      severity: 'error',
    });
  } else {
    if (descriptor['figmaFlowRequired'] !== false) {
      errors.push({
        path: 'capabilityDescriptor.figmaFlowRequired',
        code: 'INDEPENDENCE_VIOLATION',
        message: 'Common Spec must operate independently with figmaFlowRequired set to false (Q9).',
        severity: 'error',
      });
    }
    if (!Array.isArray(descriptor['capabilities'])) {
      errors.push({
        path: 'capabilityDescriptor.capabilities',
        code: 'INVALID_TYPE',
        message: 'capabilities must be an array.',
        severity: 'error',
      });
    }
  }

  const spec = raw['spec'];
  if (!isRecord(spec)) {
    errors.push({
      path: 'spec',
      code: 'MISSING_FIELD',
      message: 'spec must be a DesignSystemSpec object.',
      severity: 'error',
    });
    return { valid: false, errors, warnings, checksumMatches: false };
  }

  for (const field of ['id', 'name', 'version'] as const) {
    if (typeof spec[field] !== 'string' || (spec[field] as string).trim().length === 0) {
      errors.push({
        path: `spec.${field}`,
        code: 'MISSING_FIELD',
        message: `spec.${field} must be a non-empty string.`,
        severity: 'error',
      });
    }
  }

  if (spec['urn'] !== undefined && !isGraphUrn(spec['urn'])) {
    errors.push({
      path: 'spec.urn',
      code: 'INVALID_URN',
      message: `Invalid GraphUrn: "${String(spec['urn'])}".`,
      severity: 'error',
    });
  }

  if (!Array.isArray(spec['principles'])) {
    errors.push({
      path: 'spec.principles',
      code: 'INVALID_TYPE',
      message: 'spec.principles must be an array of strings.',
      severity: 'error',
    });
  } else if (spec['principles'].length === 0) {
    warnings.push({
      path: 'spec.principles',
      code: 'EMPTY_PRINCIPLES',
      message: 'spec.principles is empty; AI consumers benefit from explicit design principles.',
      severity: 'warning',
    });
  }

  const tokenIds = new Set<string>();
  const tokenNames = new Set<string>();
  if (!Array.isArray(spec['tokens'])) {
    errors.push({
      path: 'spec.tokens',
      code: 'INVALID_TYPE',
      message: 'spec.tokens must be an array.',
      severity: 'error',
    });
  } else {
    for (let i = 0; i < spec['tokens'].length; i += 1) {
      const token = spec['tokens'][i];
      if (!isRecord(token)) {
        errors.push({
          path: `spec.tokens[${i}]`,
          code: 'INVALID_TYPE',
          message: 'Token entry must be an object.',
          severity: 'error',
        });
        continue;
      }
      const id = token['id'];
      const name = token['name'];
      if (typeof id !== 'string' || id.trim().length === 0) {
        errors.push({
          path: `spec.tokens[${i}].id`,
          code: 'MISSING_FIELD',
          message: 'Token id must be a non-empty string.',
          severity: 'error',
        });
      } else if (tokenIds.has(id)) {
        errors.push({
          path: `spec.tokens[${i}].id`,
          code: 'DUPLICATE_TOKEN_ID',
          message: `Duplicate token id "${id}".`,
          severity: 'error',
        });
      } else {
        tokenIds.add(id);
      }

      if (typeof name === 'string' && name.trim().length > 0) {
        tokenNames.add(name);
      } else {
        errors.push({
          path: `spec.tokens[${i}].name`,
          code: 'MISSING_FIELD',
          message: 'Token name must be a non-empty string.',
          severity: 'error',
        });
      }

      if (token['urn'] !== undefined && !isGraphUrn(token['urn'])) {
        errors.push({
          path: `spec.tokens[${i}].urn`,
          code: 'INVALID_URN',
          message: `Invalid token GraphUrn "${String(token['urn'])}".`,
          severity: 'error',
        });
      }
    }
  }

  const componentIds = new Set<string>();
  if (!Array.isArray(spec['components'])) {
    errors.push({
      path: 'spec.components',
      code: 'INVALID_TYPE',
      message: 'spec.components must be an array.',
      severity: 'error',
    });
  } else {
    for (let i = 0; i < spec['components'].length; i += 1) {
      const component = spec['components'][i];
      if (!isRecord(component)) {
        errors.push({
          path: `spec.components[${i}]`,
          code: 'INVALID_TYPE',
          message: 'Component entry must be an object.',
          severity: 'error',
        });
        continue;
      }
      const id = component['id'];
      if (typeof id !== 'string' || id.trim().length === 0) {
        errors.push({
          path: `spec.components[${i}].id`,
          code: 'MISSING_FIELD',
          message: 'Component id must be a non-empty string.',
          severity: 'error',
        });
      } else if (componentIds.has(id)) {
        errors.push({
          path: `spec.components[${i}].id`,
          code: 'DUPLICATE_COMPONENT_ID',
          message: `Duplicate component id "${id}".`,
          severity: 'error',
        });
      } else {
        componentIds.add(id);
      }

      if (typeof component['name'] !== 'string' || component['name'].trim().length === 0) {
        errors.push({
          path: `spec.components[${i}].name`,
          code: 'MISSING_FIELD',
          message: 'Component name must be a non-empty string.',
          severity: 'error',
        });
      }

      if (component['urn'] !== undefined && !isGraphUrn(component['urn'])) {
        errors.push({
          path: `spec.components[${i}].urn`,
          code: 'INVALID_URN',
          message: `Invalid component GraphUrn "${String(component['urn'])}".`,
          severity: 'error',
        });
      }

      if (Array.isArray(component['tokenRefs'])) {
        for (const ref of component['tokenRefs']) {
          if (typeof ref === 'string' && !tokenIds.has(ref) && !tokenNames.has(ref)) {
            warnings.push({
              path: `spec.components[${i}].tokenRefs`,
              code: 'UNRESOLVED_TOKEN_REF',
              message: `Component "${String(id)}" references unknown token "${ref}".`,
              severity: 'warning',
            });
          }
        }
      }
    }
  }

  if (!Array.isArray(spec['decisions'])) {
    errors.push({
      path: 'spec.decisions',
      code: 'INVALID_TYPE',
      message: 'spec.decisions must be an array.',
      severity: 'error',
    });
  }

  let checksumMatches = false;
  if (typeof raw['checksum'] !== 'string' || raw['checksum'].trim().length === 0) {
    errors.push({
      path: 'checksum',
      code: 'MISSING_FIELD',
      message: 'checksum must be a non-empty SHA-256 hex string.',
      severity: 'error',
    });
  } else if (errors.length === 0) {
    const expected = computeSpecChecksum(spec as unknown as DesignSystemSpec);
    checksumMatches = raw['checksum'] === expected;
    if (!checksumMatches) {
      errors.push({
        path: 'checksum',
        code: 'CHECKSUM_MISMATCH',
        message: `Checksum mismatch: expected ${expected}, got ${raw['checksum']}.`,
        severity: 'error',
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checksumMatches,
  };
}

export function parseCommonSpecEnvelope(raw: unknown): CommonSpecEnvelope {
  const result = validateCommonSpecEnvelope(raw);
  if (!result.valid) {
    throw new CommonSpecValidationError(
      `Failed to parse CommonSpecEnvelope: ${result.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
      result.errors,
    );
  }
  return raw as CommonSpecEnvelope;
}

export class CommonSpecDiscoveryIndex {
  private readonly envelopes = new Map<string, CommonSpecEnvelope>();
  private readonly entries = new Map<string, CommonSpecDiscoveryEntry>();

  registerEnvelope(
    envelope: CommonSpecEnvelope,
    options?: { location?: string; registeredAt?: string },
  ): CommonSpecDiscoveryEntry {
    const validated = parseCommonSpecEnvelope(envelope);
    const key = `${validated.spec.id}@${validated.spec.version}`;
    const entry: CommonSpecDiscoveryEntry = {
      id: validated.spec.id,
      name: validated.spec.name,
      version: validated.spec.version,
      urn: validated.spec.urn,
      description: validated.spec.description,
      dimensions: validated.spec.dimensions ? { ...validated.spec.dimensions } : undefined,
      tokenCount: validated.spec.tokens.length,
      componentCount: validated.spec.components.length,
      capabilities: [...validated.capabilityDescriptor.capabilities],
      location: options?.location,
      checksum: validated.checksum,
      registeredAt: options?.registeredAt ?? new Date().toISOString(),
    };
    this.envelopes.set(key, validated);
    this.entries.set(key, entry);
    return entry;
  }

  unregister(systemId: string, version?: string): boolean {
    if (version) {
      const key = `${systemId}@${version}`;
      this.envelopes.delete(key);
      return this.entries.delete(key);
    }
    let removed = false;
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(`${systemId}@`)) {
        this.envelopes.delete(key);
        this.entries.delete(key);
        removed = true;
      }
    }
    return removed;
  }

  getEnvelope(systemId: string, version?: string): CommonSpecEnvelope | undefined {
    if (version) {
      return this.envelopes.get(`${systemId}@${version}`);
    }
    const matchingKeys = [...this.envelopes.keys()]
      .filter((k) => k.startsWith(`${systemId}@`))
      .sort();
    const latestKey = matchingKeys[matchingKeys.length - 1];
    return latestKey ? this.envelopes.get(latestKey) : undefined;
  }

  listEntries(): CommonSpecDiscoveryEntry[] {
    return [...this.entries.values()].sort(
      (a, b) => a.id.localeCompare(b.id) || a.version.localeCompare(b.version),
    );
  }

  discover(query: CommonSpecDiscoveryQuery = {}): CommonSpecDiscoveryEntry[] {
    const textLower = query.text?.trim().toLowerCase();
    const platformLower = query.platform?.trim().toLowerCase();
    const purposeLower = query.purpose?.trim().toLowerCase();
    const styleLower = query.style?.trim().toLowerCase();

    return this.listEntries().filter((entry) => {
      if (query.capability && !entry.capabilities.includes(query.capability)) {
        return false;
      }
      if (platformLower) {
        const platforms = (entry.dimensions?.platforms ?? []).map((p) => p.toLowerCase());
        if (!platforms.includes(platformLower)) return false;
      }
      if (purposeLower) {
        const purpose = entry.dimensions?.purpose?.toLowerCase() ?? '';
        if (!purpose.includes(purposeLower)) return false;
      }
      if (styleLower) {
        const style = entry.dimensions?.style?.toLowerCase() ?? '';
        if (!style.includes(styleLower)) return false;
      }
      if (textLower) {
        const haystack = [
          entry.id,
          entry.name,
          entry.description ?? '',
          entry.dimensions?.purpose ?? '',
          entry.dimensions?.style ?? '',
          ...(entry.dimensions?.platforms ?? []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(textLower)) return false;
      }
      return true;
    });
  }

  toJSON(): {
    schema: typeof COMMON_SPEC_SCHEMA_V1;
    entries: CommonSpecDiscoveryEntry[];
    envelopes: CommonSpecEnvelope[];
  } {
    return {
      schema: COMMON_SPEC_SCHEMA_V1,
      entries: this.listEntries(),
      envelopes: [...this.envelopes.values()].sort(
        (a, b) =>
          a.spec.id.localeCompare(b.spec.id) || a.spec.version.localeCompare(b.spec.version),
      ),
    };
  }

  static fromJSON(raw: unknown): CommonSpecDiscoveryIndex {
    if (!isRecord(raw) || !Array.isArray(raw['envelopes'])) {
      throw new Error('CommonSpecDiscoveryIndex JSON must contain an envelopes array.');
    }
    const index = new CommonSpecDiscoveryIndex();
    const entryByKey = new Map<string, CommonSpecDiscoveryEntry>();
    if (Array.isArray(raw['entries'])) {
      for (const item of raw['entries']) {
        if (
          isRecord(item) &&
          typeof item['id'] === 'string' &&
          typeof item['version'] === 'string'
        ) {
          entryByKey.set(
            `${item['id']}@${item['version']}`,
            item as unknown as CommonSpecDiscoveryEntry,
          );
        }
      }
    }
    for (const rawEnv of raw['envelopes']) {
      const env = parseCommonSpecEnvelope(rawEnv);
      const entryMeta = entryByKey.get(`${env.spec.id}@${env.spec.version}`);
      index.registerEnvelope(env, {
        location: entryMeta?.location,
        registeredAt: entryMeta?.registeredAt,
      });
    }
    return index;
  }
}

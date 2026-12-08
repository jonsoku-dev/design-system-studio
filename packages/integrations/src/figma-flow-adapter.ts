import {
  ChangeDetector,
  type ChangeEvent,
  type DesignSystemSpec,
  type GraphUrn,
  mergeSpecChanges,
  type OfflineReconciliationReport,
  type PropertyEditProposal,
  type PropertyOwnership,
  type SnapshotState,
  type SsotMergeResult,
  type TripleGraphStore,
} from '@dss/core-graph';

export const FIGMA_FLOW_NATIVE_EDIT_PLAN_SCHEMA = 'figma-flow-native-edit-plan-v1' as const;
export const FIGMA_FLOW_COMPATIBLE_VERSION = '1.5.1' as const;

export const FIGMA_INSPECT_FIELDS = {
  name: 'string',
  characters: 'text',
  visible: 'boolean',
  opacity: 'number',
  x: 'number',
  y: 'number',
  width: 'number',
  height: 'number',
  rotation: 'number',
  cornerRadius: 'number',
  paddingLeft: 'number',
  paddingRight: 'number',
  paddingTop: 'number',
  paddingBottom: 'number',
  itemSpacing: 'number',
  layoutMode: 'string',
  layoutSizingHorizontal: 'string',
  layoutSizingVertical: 'string',
  fontSize: 'number',
  fontName: 'font',
  fills: 'paints',
  strokes: 'paints',
} as const;

export type FigmaInspectField = keyof typeof FIGMA_INSPECT_FIELDS;

export const FIGMA_LIVE_SYNC_LIMITS = {
  maxBatchEvents: 64,
  maxEventProperties: 32,
  maxInspectNodes: 20,
  maxCachedNodes: 256,
  maxAssetExportItems: 32,
  maxAssetPlaceItems: 32,
  maxFilenameLength: 120,
} as const;

export type FigmaOperation =
  | 'read'
  | 'inspect'
  | 'live-sync'
  | 'build-plan'
  | 'write'
  | 'apply'
  | 'asset-export'
  | 'asset-place';

export interface FigmaPermissionPolicy {
  readEnabled: boolean;
  writeEnabled: boolean;
  liveSyncEnabled: boolean;
  allowedFileKeys: readonly string[];
  allowedOperations: readonly FigmaOperation[];
  includeTextOptIn?: boolean;
}

export const DEFAULT_RESTRICTIVE_FIGMA_POLICY: FigmaPermissionPolicy = Object.freeze({
  readEnabled: false,
  writeEnabled: false,
  liveSyncEnabled: false,
  allowedFileKeys: Object.freeze([]),
  allowedOperations: Object.freeze([]),
  includeTextOptIn: false,
});

export type PermissionDeniedCode =
  | 'READ_DISABLED'
  | 'WRITE_DISABLED'
  | 'LIVE_SYNC_DISABLED'
  | 'FILE_KEY_NOT_ALLOWED'
  | 'OPERATION_NOT_ALLOWED'
  | 'TEXT_OPT_IN_REQUIRED';

export class PermissionDeniedError extends Error {
  readonly code: PermissionDeniedCode;
  readonly operation: FigmaOperation;
  readonly fileKey?: string;

  constructor(
    code: PermissionDeniedCode,
    message: string,
    operation: FigmaOperation,
    fileKey?: string,
  ) {
    super(message);
    this.name = 'PermissionDeniedError';
    this.code = code;
    this.operation = operation;
    this.fileKey = fileKey;
  }
}

export function assertFigmaPermission(
  policy: FigmaPermissionPolicy,
  request: {
    operation: FigmaOperation;
    fileKey: string;
    requiresRead?: boolean;
    requiresWrite?: boolean;
    requiresLiveSync?: boolean;
    includesCharacters?: boolean;
  },
): void {
  if (!request.fileKey || !policy.allowedFileKeys.includes(request.fileKey)) {
    throw new PermissionDeniedError(
      'FILE_KEY_NOT_ALLOWED',
      `Figma file key "${request.fileKey}" is not in allowedFileKeys.`,
      request.operation,
      request.fileKey,
    );
  }

  if (!policy.allowedOperations.includes(request.operation)) {
    throw new PermissionDeniedError(
      'OPERATION_NOT_ALLOWED',
      `Operation "${request.operation}" is not permitted by FigmaPermissionPolicy.`,
      request.operation,
      request.fileKey,
    );
  }

  if (request.requiresRead && !policy.readEnabled) {
    throw new PermissionDeniedError(
      'READ_DISABLED',
      `Read operations are disabled in FigmaPermissionPolicy for operation "${request.operation}".`,
      request.operation,
      request.fileKey,
    );
  }

  if (request.requiresWrite && !policy.writeEnabled) {
    throw new PermissionDeniedError(
      'WRITE_DISABLED',
      `Write operations are disabled in FigmaPermissionPolicy for operation "${request.operation}".`,
      request.operation,
      request.fileKey,
    );
  }

  if (request.requiresLiveSync && !policy.liveSyncEnabled) {
    throw new PermissionDeniedError(
      'LIVE_SYNC_DISABLED',
      `Live change sync is disabled in FigmaPermissionPolicy.`,
      request.operation,
      request.fileKey,
    );
  }

  if (request.includesCharacters && !policy.includeTextOptIn) {
    throw new PermissionDeniedError(
      'TEXT_OPT_IN_REQUIRED',
      'Inspecting "characters" requires explicit includeTextOptIn permission (AC-LIVE-02).',
      request.operation,
      request.fileKey,
    );
  }
}

export interface FigmaTokenUpdateEntry {
  token_id: string;
  token_name: string;
  category: string;
  variable_id?: string;
  mode_id?: string;
  before?: unknown;
  after: unknown;
}

export type FigmaAssetFormat = 'SVG' | 'PNG' | 'JPG' | 'PDF';

export interface FigmaAssetExportItem {
  node_id: string;
  filename: string;
  format: FigmaAssetFormat;
  scale?: number;
  width?: number;
  height?: number;
}

export interface FigmaAssetPlaceItem {
  id: string;
  parent_id: string;
  target_id?: string;
  position?: { x: number; y: number; width: number; height: number };
  source: {
    kind: 'svg' | 'png' | 'jpeg' | 'component' | 'component_set';
    path?: string;
    sha256?: string;
    name?: string;
    key?: string;
    node_id?: string;
    variant_key?: string;
  };
  before?: Record<string, unknown>;
}

export interface FigmaAssetExchangePlan {
  mode: 'export' | 'find' | 'place';
  selection?: 'ids' | 'current';
  items: Array<FigmaAssetExportItem | FigmaAssetPlaceItem | Record<string, unknown>>;
}

export interface FigmaNativeEditPlanV1 {
  schema: typeof FIGMA_FLOW_NATIVE_EDIT_PLAN_SCHEMA;
  file_key: string;
  page_id: string;
  expected_revision: string;
  spec_id: string;
  spec_version: string;
  token_updates: FigmaTokenUpdateEntry[];
  asset_exchange?: FigmaAssetExchangePlan;
  generated_at: string;
}

export interface BuildNativeEditPlanOptions {
  policy: FigmaPermissionPolicy;
  fileKey: string;
  pageId: string;
  expectedRevision: string;
  tokenFilterIds?: string[];
  variableBindings?: Record<string, { variableId: string; modeId?: string; before?: unknown }>;
  assetExchange?: FigmaAssetExchangePlan;
  generatedAt?: string;
}

const VALID_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const OS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

function validateAssetExchangePlan(plan: FigmaAssetExchangePlan): void {
  if (plan.mode === 'export') {
    if (plan.items.length < 1 || plan.items.length > FIGMA_LIVE_SYNC_LIMITS.maxAssetExportItems) {
      throw new Error(
        `asset_exchange export requires 1..${FIGMA_LIVE_SYNC_LIMITS.maxAssetExportItems} items.`,
      );
    }
    const seenFilenames = new Set<string>();
    for (const rawItem of plan.items) {
      const item = rawItem as FigmaAssetExportItem;
      if (!item.node_id || !item.filename || !item.format) {
        throw new Error('Export item must specify node_id, filename, and format.');
      }
      if (!VALID_FILENAME_RE.test(item.filename)) {
        throw new Error(`Invalid export filename "${item.filename}".`);
      }
      const stem = item.filename.split('.')[0]?.toUpperCase() ?? '';
      if (OS_RESERVED_NAMES.has(stem)) {
        throw new Error(`OS-reserved export filename "${item.filename}" is rejected.`);
      }
      const lower = item.filename.toLowerCase();
      if (seenFilenames.has(lower)) {
        throw new Error(`Duplicate case-insensitive export filename "${item.filename}".`);
      }
      seenFilenames.add(lower);

      const ext = lower.slice(lower.lastIndexOf('.') + 1);
      const validExts: Record<FigmaAssetFormat, string[]> = {
        SVG: ['svg'],
        PNG: ['png'],
        JPG: ['jpg', 'jpeg'],
        PDF: ['pdf'],
      };
      if (!validExts[item.format]?.includes(ext)) {
        throw new Error(
          `Filename "${item.filename}" extension does not match format ${item.format}.`,
        );
      }
      if (item.scale !== undefined && (item.scale <= 0 || item.scale > 4)) {
        throw new Error(`Export scale must be in (0, 4], got ${item.scale}.`);
      }
    }
  } else if (plan.mode === 'place') {
    if (plan.items.length < 1 || plan.items.length > FIGMA_LIVE_SYNC_LIMITS.maxAssetPlaceItems) {
      throw new Error(
        `asset_exchange place requires 1..${FIGMA_LIVE_SYNC_LIMITS.maxAssetPlaceItems} items.`,
      );
    }
  }
}

export function buildNativeEditPlan(
  spec: DesignSystemSpec,
  options: BuildNativeEditPlanOptions,
): FigmaNativeEditPlanV1 {
  assertFigmaPermission(options.policy, {
    operation: 'build-plan',
    fileKey: options.fileKey,
    requiresWrite: true,
  });

  if (options.assetExchange) {
    const assetOp: FigmaOperation =
      options.assetExchange.mode === 'place' ? 'asset-place' : 'asset-export';
    assertFigmaPermission(options.policy, {
      operation: assetOp,
      fileKey: options.fileKey,
      requiresRead: assetOp === 'asset-export',
      requiresWrite: assetOp === 'asset-place',
    });
    validateAssetExchangePlan(options.assetExchange);
  }

  if (!options.pageId.trim()) {
    throw new Error('pageId must be a non-empty string.');
  }
  if (!options.expectedRevision.trim()) {
    throw new Error('expectedRevision must be a non-empty string.');
  }

  const filterSet = options.tokenFilterIds ? new Set(options.tokenFilterIds) : null;
  const tokenUpdates: FigmaTokenUpdateEntry[] = [];

  for (const token of spec.tokens) {
    if (filterSet && !filterSet.has(token.id)) continue;
    const binding = options.variableBindings?.[token.id];
    tokenUpdates.push({
      token_id: token.id,
      token_name: token.name,
      category: token.category,
      variable_id: binding?.variableId,
      mode_id: binding?.modeId,
      before: binding?.before,
      after: token.value,
    });
  }

  return {
    schema: FIGMA_FLOW_NATIVE_EDIT_PLAN_SCHEMA,
    file_key: options.fileKey,
    page_id: options.pageId,
    expected_revision: options.expectedRevision,
    spec_id: spec.id,
    spec_version: spec.version,
    token_updates: tokenUpdates,
    asset_exchange: options.assetExchange,
    generated_at: options.generatedAt ?? new Date().toISOString(),
  };
}

export interface FigmaNodeChangeEvent {
  type: 'nodechange';
  node_id: string;
  change_kind?: 'PROPERTY_CHANGE' | 'CREATE' | 'DELETE';
  properties: string[];
  properties_truncated?: boolean;
  sequence: number;
  origin: 'user' | 'unknown' | 'figma-flow-plugin';
  timestamp?: string;
}

export interface FigmaNodeInspectDetail {
  node_id: string;
  fields: Partial<Record<FigmaInspectField, unknown>> & Record<string, unknown>;
  unavailable_fields?: string[];
}

export interface FigmaReadbackSnapshot {
  file_key: string;
  page_id: string;
  revision: string;
  read_at: string;
  node_values: Record<string, Record<string, unknown>>;
}

export interface FigmaGraphPreview {
  property_mapping: Record<string, string>; // key: `${node_id}:${field}` -> spec propertyPath (e.g. "tokens.color.primary")
  property_urns?: Record<string, GraphUrn[]>;
  pairing_graph_hash?: string;
  current_graph_hash?: string;
  pairing_web_hash?: string;
  current_web_hash?: string;
  has_binding_repair?: boolean;
}

export interface LiveChangeSyncBatch {
  file_key: string;
  page_id: string;
  cursor: string;
  epoch: string;
  previous_epoch?: string;
  gap: boolean;
  listener_status: 'active' | 'offline' | 'stopped' | 'listener-unavailable';
  events: FigmaNodeChangeEvent[];
  details?: FigmaNodeInspectDetail[];
  readback?: FigmaReadbackSnapshot;
  graph_preview?: FigmaGraphPreview;
}

export interface IngestLiveChangeSyncOptions {
  policy: FigmaPermissionPolicy;
  actor?: string;
  timestamp?: string;
  concurrentProposals?: PropertyEditProposal[];
  graphStore?: TripleGraphStore;
  changeDetector?: ChangeDetector;
  autoResolveByExclusiveOwner?: boolean;
  nodeCache?: Map<string, Record<string, unknown>>;
}

export interface LiveChangeSyncIngestResult {
  cursor: string;
  epoch: string;
  cacheInvalidated: boolean;
  eventsTruncated: boolean;
  overflowEventsCount: number;
  invalidatedNodeIds: string[];
  reviewRequired: boolean;
  cleanApplyBlocked: boolean;
  reviewReasons: string[];
  ignoredPluginOriginCount: number;
  truncatedEventsCount: number;
  unsupportedProperties: string[];
  witnessedPropertyPaths: string[];
  changeEvents: ChangeEvent[];
  mergeResult: SsotMergeResult;
  updatedSpec: DesignSystemSpec;
}

export function extractSpecPropertyMap(spec: DesignSystemSpec): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const token of spec.tokens) {
    properties[`tokens.${token.id}`] = token.value;
  }
  for (const component of spec.components) {
    properties[`components.${component.id}.name`] = component.name;
    properties[`components.${component.id}.description`] = component.description;
    for (const prop of component.props) {
      if (prop.defaultValue !== undefined) {
        properties[`components.${component.id}.props.${prop.name}`] = prop.defaultValue;
      }
    }
    for (const variant of component.variants) {
      if (variant.defaultValue !== undefined) {
        properties[`components.${component.id}.variants.${variant.name}`] = variant.defaultValue;
      }
    }
  }
  return properties;
}

function matchesGlobPropertyPath(pattern: string, propertyPath: string): boolean {
  if (pattern === propertyPath) return true;
  if (!pattern.includes('*')) return false;
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^.]+');
  return new RegExp(`^${escaped}$`).test(propertyPath);
}

export function collectSpecOwnershipRules(
  spec: DesignSystemSpec,
  candidatePropertyPaths: readonly string[] = [],
): PropertyOwnership[] {
  const rules: PropertyOwnership[] = [];
  if (spec.propertyOwnership) {
    for (const rule of Object.values(spec.propertyOwnership)) {
      rules.push(rule);
    }
  }
  for (const token of spec.tokens) {
    if (token.ownership) {
      rules.push(token.ownership);
    }
  }
  for (const component of spec.components) {
    if (component.ownership) {
      for (const rule of Object.values(component.ownership)) {
        rules.push(rule);
      }
    }
  }

  // Expand multi-wildcard rules (e.g. "components.*.props.*") against concrete property paths
  // so downstream SSOT merge resolves exact ownership deterministically.
  const expanded = [...rules];
  const existingExact = new Set(rules.map((r) => r.propertyPath));
  for (const propPath of candidatePropertyPaths) {
    if (existingExact.has(propPath)) continue;
    const multiWildcardMatches = rules
      .filter(
        (r) =>
          r.propertyPath.split('*').length - 1 >= 2 &&
          matchesGlobPropertyPath(r.propertyPath, propPath),
      )
      .sort((a, b) => b.propertyPath.length - a.propertyPath.length);
    const best = multiWildcardMatches[0];
    if (best) {
      expanded.push({
        ...best,
        propertyPath: propPath,
      });
      existingExact.add(propPath);
    }
  }

  return expanded;
}

export function applyMergedPropertiesToSpec(
  spec: DesignSystemSpec,
  mergedProperties: Record<string, unknown>,
): DesignSystemSpec {
  const nextTokens = spec.tokens
    .filter((token) => {
      const key = `tokens.${token.id}`;
      return !(
        Object.prototype.hasOwnProperty.call(mergedProperties, key) &&
        mergedProperties[key] === undefined
      );
    })
    .map((token) => {
      const key = `tokens.${token.id}`;
      if (Object.prototype.hasOwnProperty.call(mergedProperties, key)) {
        const nextVal = mergedProperties[key];
        if (
          typeof nextVal === 'string' ||
          typeof nextVal === 'number' ||
          (typeof nextVal === 'object' && nextVal !== null)
        ) {
          return {
            ...token,
            value: nextVal as string | number | Record<string, unknown>,
          };
        }
      }
      return { ...token };
    });

  const nextComponents = spec.components.map((component) => {
    const nextProps = component.props.map((prop) => {
      const key = `components.${component.id}.props.${prop.name}`;
      if (Object.prototype.hasOwnProperty.call(mergedProperties, key)) {
        return { ...prop, defaultValue: mergedProperties[key] };
      }
      return { ...prop };
    });
    const nextVariants = component.variants.map((variant) => {
      const key = `components.${component.id}.variants.${variant.name}`;
      if (Object.prototype.hasOwnProperty.call(mergedProperties, key)) {
        const nextVal = mergedProperties[key];
        if (typeof nextVal === 'string' || nextVal === undefined) {
          return { ...variant, defaultValue: nextVal };
        }
      }
      return { ...variant };
    });
    return {
      ...component,
      props: nextProps,
      variants: nextVariants,
    };
  });

  return {
    ...spec,
    tokens: nextTokens,
    components: nextComponents,
  };
}

export function ingestLiveChangeSync(
  batch: LiveChangeSyncBatch,
  currentSpec: DesignSystemSpec,
  options: IngestLiveChangeSyncOptions,
): LiveChangeSyncIngestResult {
  const includesCharacters =
    batch.events.some((e) => e.properties.includes('characters')) ||
    (batch.details ?? []).some((d) => Object.prototype.hasOwnProperty.call(d.fields, 'characters'));

  assertFigmaPermission(options.policy, {
    operation: 'live-sync',
    fileKey: batch.file_key,
    requiresRead: true,
    requiresLiveSync: true,
    includesCharacters,
  });

  const detector = options.changeDetector ?? new ChangeDetector();
  const timestamp = options.timestamp ?? new Date().toISOString();
  const actor = options.actor ?? 'figma-live-change-sync';

  const reviewReasons: string[] = [];
  const epochReset = Boolean(batch.previous_epoch) && batch.previous_epoch !== batch.epoch;

  const boundedEvents = batch.events.slice(0, FIGMA_LIVE_SYNC_LIMITS.maxBatchEvents);
  const overflowEvents = batch.events.slice(FIGMA_LIVE_SYNC_LIMITS.maxBatchEvents);
  const eventsTruncated = overflowEvents.length > 0;
  const overflowEventsCount = overflowEvents.length;
  const invalidatedNodeIds = new Set<string>();

  if (eventsTruncated) {
    for (const overflowEvent of overflowEvents) {
      invalidatedNodeIds.add(overflowEvent.node_id);
    }
    reviewReasons.push(
      `Live-sync batch exceeded maxBatchEvents (${FIGMA_LIVE_SYNC_LIMITS.maxBatchEvents}): ${overflowEventsCount} overflow event(s) truncated; affected node cache invalidated and manual review required.`,
    );
  }

  const cacheInvalidated = batch.gap || epochReset || eventsTruncated;

  if (batch.gap) {
    reviewReasons.push(
      'Feed gap detected; previous node cache invalidated (AC-LIVE-04/AC-LIVE-08).',
    );
  }
  if (epochReset) {
    reviewReasons.push(
      `Cursor epoch changed (${batch.previous_epoch} -> ${batch.epoch}); cache reset.`,
    );
  }
  const listenerBlocked = batch.listener_status !== 'active';
  if (listenerBlocked) {
    reviewReasons.push(`Listener status is "${batch.listener_status}"; clean apply blocked.`);
  }

  if (options.nodeCache) {
    if (batch.gap || epochReset) {
      for (const cachedNodeId of options.nodeCache.keys()) {
        invalidatedNodeIds.add(cachedNodeId);
      }
      options.nodeCache.clear();
    } else if (eventsTruncated) {
      for (const nodeId of invalidatedNodeIds) {
        options.nodeCache.delete(nodeId);
      }
    }
  }

  let ignoredPluginOriginCount = 0;
  let truncatedEventsCount = overflowEventsCount;
  const unsupportedSet = new Set<string>();
  const witnessedNodeProps = new Set<string>();

  for (const event of boundedEvents) {
    if (event.origin === 'figma-flow-plugin') {
      ignoredPluginOriginCount += 1;
      continue;
    }
    if (
      event.properties_truncated ||
      event.properties.length > FIGMA_LIVE_SYNC_LIMITS.maxEventProperties
    ) {
      truncatedEventsCount += 1;
      invalidatedNodeIds.add(event.node_id);
      options.nodeCache?.delete(event.node_id);
    }
    const props = event.properties.slice(0, FIGMA_LIVE_SYNC_LIMITS.maxEventProperties);
    for (const prop of props) {
      if (Object.prototype.hasOwnProperty.call(FIGMA_INSPECT_FIELDS, prop)) {
        witnessedNodeProps.add(`${event.node_id}:${prop}`);
      } else {
        unsupportedSet.add(prop);
      }
    }
  }

  const boundedDetails = (batch.details ?? []).slice(0, FIGMA_LIVE_SYNC_LIMITS.maxInspectNodes);
  const detailValueMap = new Map<string, unknown>();
  for (const detail of boundedDetails) {
    if (eventsTruncated && invalidatedNodeIds.has(detail.node_id)) {
      continue;
    }
    for (const [field, value] of Object.entries(detail.fields)) {
      if (!Object.prototype.hasOwnProperty.call(FIGMA_INSPECT_FIELDS, field)) {
        unsupportedSet.add(field);
        continue;
      }
      detailValueMap.set(`${detail.node_id}:${field}`, value);
    }
  }

  if (batch.readback) {
    for (const [nodeId, fields] of Object.entries(batch.readback.node_values)) {
      if (eventsTruncated && invalidatedNodeIds.has(nodeId)) {
        continue;
      }
      for (const [field, value] of Object.entries(fields)) {
        if (!Object.prototype.hasOwnProperty.call(FIGMA_INSPECT_FIELDS, field)) {
          continue;
        }
        detailValueMap.set(`${nodeId}:${field}`, value);
      }
    }
  }

  if (unsupportedSet.size > 0) {
    reviewReasons.push(
      `Unsupported Figma properties observed: ${[...unsupportedSet].sort().join(', ')}.`,
    );
  }

  const preview = batch.graph_preview;
  let hasBindingRepair = false;
  let graphHashMismatch = false;
  let webHashMismatch = false;
  if (preview) {
    if (preview.has_binding_repair) {
      hasBindingRepair = true;
      reviewReasons.push('Graph preview indicates pending binding repair.');
    }
    if (
      preview.pairing_graph_hash &&
      preview.current_graph_hash &&
      preview.pairing_graph_hash !== preview.current_graph_hash
    ) {
      graphHashMismatch = true;
      reviewReasons.push('Pairing graph hash differs from current graph hash.');
    }
    if (
      preview.pairing_web_hash &&
      preview.current_web_hash &&
      preview.pairing_web_hash !== preview.current_web_hash
    ) {
      webHashMismatch = true;
      reviewReasons.push('Pairing web module hash differs from current web module hash.');
    }
  }

  // M9 + M13 H1: Integrity failures (non-active listener, epoch reset, feed gap, truncated batch,
  // graph/web hash mismatch, or pending binding repair) hard-block automatic mutation of spec
  // tokens/components until explicit human resolution.
  const cleanApplyBlocked =
    listenerBlocked ||
    epochReset ||
    Boolean(batch.gap) ||
    eventsTruncated ||
    graphHashMismatch ||
    webHashMismatch ||
    hasBindingRepair;

  const figmaProposals: PropertyEditProposal[] = [];
  const changeEvents: ChangeEvent[] = [];
  const witnessedPropertyPaths: string[] = [];

  if (preview) {
    for (const [nodeFieldKey, propertyPath] of Object.entries(preview.property_mapping).sort(
      ([a], [b]) => a.localeCompare(b),
    )) {
      if (!witnessedNodeProps.has(nodeFieldKey)) continue;
      if (!detailValueMap.has(nodeFieldKey)) continue;

      const observedValue = detailValueMap.get(nodeFieldKey);
      const targetUrns = preview.property_urns?.[propertyPath] ?? [];
      witnessedPropertyPaths.push(propertyPath);

      figmaProposals.push({
        propertyPath,
        targetUrns,
        change: {
          actor,
          channel: 'figma',
          value: observedValue,
          rationale: `Witnessed Figma live-change-sync update on ${nodeFieldKey} (cursor ${batch.cursor})`,
          timestamp,
        },
      });

      changeEvents.push(
        detector.recordEvent(
          {
            channel: 'figma-readback',
            kind: 'modified',
            actor,
            timestamp,
            targetUrns,
            summary: `Figma live-change-sync updated ${propertyPath} via ${nodeFieldKey}`,
            metadata: {
              fileKey: batch.file_key,
              pageId: batch.page_id,
              cursor: batch.cursor,
              epoch: batch.epoch,
              nodeFieldKey,
              observedValue,
            },
          },
          options.graphStore,
        ),
      );
    }
  }

  const baseProperties = extractSpecPropertyMap(currentSpec);
  const allProposals: PropertyEditProposal[] = [
    ...figmaProposals,
    ...(options.concurrentProposals ?? []),
  ];
  const ownershipRules = collectSpecOwnershipRules(
    currentSpec,
    allProposals.map((p) => p.propertyPath),
  );

  const rawMergeResult = mergeSpecChanges({
    baseProperties,
    ownershipRules,
    proposals: allProposals,
    graphStore: options.graphStore,
    autoResolveByExclusiveOwner: options.autoResolveByExclusiveOwner,
  });

  if (rawMergeResult.conflicts.length > 0) {
    reviewReasons.push(
      `${rawMergeResult.conflicts.length} unresolved SSOT property conflict(s) detected.`,
    );
  }

  const mergeResult: SsotMergeResult = cleanApplyBlocked
    ? {
        status: 'conflicts',
        mergedProperties: { ...baseProperties },
        autoMerged: [],
        conflicts: rawMergeResult.conflicts,
      }
    : rawMergeResult;

  const reviewRequired = reviewReasons.length > 0;
  const updatedSpec =
    !cleanApplyBlocked && (!reviewRequired || mergeResult.autoMerged.length > 0)
      ? applyMergedPropertiesToSpec(currentSpec, mergeResult.mergedProperties)
      : currentSpec;

  return {
    cursor: batch.cursor,
    epoch: batch.epoch,
    cacheInvalidated,
    eventsTruncated,
    overflowEventsCount,
    invalidatedNodeIds: [...invalidatedNodeIds].sort(),
    reviewRequired,
    cleanApplyBlocked,
    reviewReasons,
    ignoredPluginOriginCount,
    truncatedEventsCount,
    unsupportedProperties: [...unsupportedSet].sort(),
    witnessedPropertyPaths: [...new Set(witnessedPropertyPaths)].sort(),
    changeEvents,
    mergeResult,
    updatedSpec,
  };
}

export interface SyncedFigmaSnapshot {
  fileKey: string;
  pageId: string;
  revision: string;
  capturedAt: string;
  properties: Record<string, unknown>;
  snapshotState?: SnapshotState;
}

export interface LatestFigmaReadback {
  fileKey: string;
  pageId: string;
  revision: string;
  readAt: string;
  properties: Record<string, unknown>;
  propertyUrns?: Record<string, GraphUrn[]>;
  snapshotState?: SnapshotState;
}

export interface OfflinePropertyDeletion {
  propertyPath: string;
  side: 'remote' | 'local' | 'both';
  previousValue: unknown;
  otherSideValue?: unknown;
}

export interface OfflineDisconnectReconciliationResult {
  reconciledAt: string;
  revisionChanged: boolean;
  fromRevision: string;
  toRevision: string;
  remoteOnlyChangedPaths: string[];
  localOnlyChangedPaths: string[];
  bothChangedPaths: string[];
  remoteDeletedPaths: string[];
  localDeletedPaths: string[];
  deletions: OfflinePropertyDeletion[];
  offlineEvents: ChangeEvent[];
  mergeResult: SsotMergeResult;
  reconciledSpec: DesignSystemSpec;
  snapshotReconciliation?: OfflineReconciliationReport;
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function reconcileOfflineDisconnect(
  lastSyncedSnapshot: SyncedFigmaSnapshot,
  latestReadback: LatestFigmaReadback,
  localSpec: DesignSystemSpec,
  options: {
    policy: FigmaPermissionPolicy;
    reconciledAt?: string;
    graphStore?: TripleGraphStore;
    changeDetector?: ChangeDetector;
    autoResolveByExclusiveOwner?: boolean;
  },
): OfflineDisconnectReconciliationResult {
  assertFigmaPermission(options.policy, {
    operation: 'read',
    fileKey: latestReadback.fileKey,
    requiresRead: true,
  });

  const reconciledAt = options.reconciledAt ?? new Date().toISOString();
  const detector = options.changeDetector ?? new ChangeDetector();
  const localProperties = extractSpecPropertyMap(localSpec);

  // Reconcile over the union of synced snapshot and latest readback keys so untracked
  // local-only component properties are not spuriously reported as offline divergence.
  const allPaths = new Set<string>([
    ...Object.keys(lastSyncedSnapshot.properties),
    ...Object.keys(latestReadback.properties),
  ]);

  const remoteOnlyChangedPaths: string[] = [];
  const localOnlyChangedPaths: string[] = [];
  const bothChangedPaths: string[] = [];
  const remoteDeletedPaths: string[] = [];
  const localDeletedPaths: string[] = [];
  const deletions: OfflinePropertyDeletion[] = [];
  const proposals: PropertyEditProposal[] = [];
  const offlineEvents: ChangeEvent[] = [];

  for (const propertyPath of [...allPaths].sort()) {
    const baseVal = lastSyncedSnapshot.properties[propertyPath];
    const remoteVal = latestReadback.properties[propertyPath];
    const localVal = localProperties[propertyPath];

    const hasBase =
      Object.prototype.hasOwnProperty.call(lastSyncedSnapshot.properties, propertyPath) &&
      baseVal !== undefined;
    const hasRemote =
      Object.prototype.hasOwnProperty.call(latestReadback.properties, propertyPath) &&
      remoteVal !== undefined;
    const hasLocal =
      Object.prototype.hasOwnProperty.call(localProperties, propertyPath) && localVal !== undefined;

    const remoteChanged = !deepEqual(baseVal, remoteVal);
    const localChanged = !deepEqual(baseVal, localVal);
    const remoteDeleted =
      (hasBase && !hasRemote) ||
      (!hasBase &&
        Object.prototype.hasOwnProperty.call(latestReadback.properties, propertyPath) &&
        !hasRemote &&
        hasLocal);
    const localDeleted = hasBase && !hasLocal;
    const targetUrns = latestReadback.propertyUrns?.[propertyPath] ?? [];

    if (remoteDeleted) {
      remoteDeletedPaths.push(propertyPath);
    }
    if (localDeleted) {
      localDeletedPaths.push(propertyPath);
    }
    if (remoteDeleted || localDeleted) {
      deletions.push({
        propertyPath,
        side: remoteDeleted && localDeleted ? 'both' : remoteDeleted ? 'remote' : 'local',
        previousValue: baseVal,
        otherSideValue:
          remoteDeleted && !localDeleted
            ? localVal
            : !remoteDeleted && localDeleted
              ? remoteVal
              : undefined,
      });
    }

    if (remoteChanged && localChanged) {
      bothChangedPaths.push(propertyPath);
      proposals.push({
        propertyPath,
        targetUrns,
        change: {
          actor: 'figma-offline-readback',
          channel: 'figma',
          value: remoteVal,
          rationale: remoteDeleted
            ? `Offline Figma deletion between rev ${lastSyncedSnapshot.revision} and ${latestReadback.revision}`
            : `Offline Figma change between rev ${lastSyncedSnapshot.revision} and ${latestReadback.revision}`,
          timestamp: latestReadback.readAt,
        },
      });
      proposals.push({
        propertyPath,
        targetUrns,
        change: {
          actor: 'local-ssot',
          channel: 'code',
          value: localVal,
          rationale: localDeleted
            ? 'Local SSOT deletion made while Figma was disconnected'
            : 'Local SSOT edit made while Figma was disconnected',
          timestamp: reconciledAt,
        },
      });
      offlineEvents.push(
        detector.recordEvent(
          {
            channel: 'figma-readback',
            kind: remoteDeleted || localDeleted ? 'deleted' : 'modified',
            actor: 'offline-reconciler',
            timestamp: reconciledAt,
            targetUrns,
            offline: true,
            summary:
              remoteDeleted || localDeleted
                ? `Diverged offline deletion on ${propertyPath} (remoteDeleted=${String(remoteDeleted)}, localDeleted=${String(localDeleted)})`
                : `Diverged offline property ${propertyPath} (both Figma and local changed)`,
            metadata: { propertyPath, baseVal, remoteVal, localVal, remoteDeleted, localDeleted },
          },
          options.graphStore,
        ),
      );
    } else if (remoteChanged) {
      remoteOnlyChangedPaths.push(propertyPath);
      proposals.push({
        propertyPath,
        targetUrns,
        change: {
          actor: 'figma-offline-readback',
          channel: 'figma',
          value: remoteVal,
          rationale: remoteDeleted
            ? `Offline Figma deletion between rev ${lastSyncedSnapshot.revision} and ${latestReadback.revision}`
            : `Offline Figma change between rev ${lastSyncedSnapshot.revision} and ${latestReadback.revision}`,
          timestamp: latestReadback.readAt,
        },
      });
      offlineEvents.push(
        detector.recordEvent(
          {
            channel: 'figma-readback',
            kind: remoteDeleted ? 'deleted' : 'modified',
            actor: 'offline-reconciler',
            timestamp: reconciledAt,
            targetUrns,
            offline: true,
            summary: remoteDeleted
              ? `Offline Figma deletion detected on ${propertyPath}`
              : `Offline Figma update detected on ${propertyPath}`,
            metadata: { propertyPath, baseVal, remoteVal, remoteDeleted },
          },
          options.graphStore,
        ),
      );
    } else if (localChanged) {
      localOnlyChangedPaths.push(propertyPath);
      proposals.push({
        propertyPath,
        targetUrns,
        change: {
          actor: 'local-ssot',
          channel: 'code',
          value: localVal,
          rationale: localDeleted
            ? 'Local SSOT deletion made while Figma was disconnected'
            : 'Local SSOT edit made while Figma was disconnected',
          timestamp: reconciledAt,
        },
      });
      if (localDeleted) {
        offlineEvents.push(
          detector.recordEvent(
            {
              channel: 'figma-readback',
              kind: 'deleted',
              actor: 'offline-reconciler',
              timestamp: reconciledAt,
              targetUrns,
              offline: true,
              summary: `Offline local deletion detected on ${propertyPath}`,
              metadata: { propertyPath, baseVal, localVal, localDeleted },
            },
            options.graphStore,
          ),
        );
      }
    }
  }

  const baseProperties: Record<string, unknown> = {
    ...localProperties,
    ...lastSyncedSnapshot.properties,
  };

  const mergeResult = mergeSpecChanges({
    baseProperties,
    ownershipRules: collectSpecOwnershipRules(
      localSpec,
      proposals.map((p) => p.propertyPath),
    ),
    proposals,
    graphStore: options.graphStore,
    autoResolveByExclusiveOwner: options.autoResolveByExclusiveOwner,
  });

  const reconciledSpec = applyMergedPropertiesToSpec(localSpec, mergeResult.mergedProperties);

  let snapshotReconciliation: OfflineReconciliationReport | undefined;
  if (lastSyncedSnapshot.snapshotState && latestReadback.snapshotState) {
    snapshotReconciliation = detector.reconcileOffline(
      lastSyncedSnapshot.snapshotState,
      latestReadback.snapshotState,
      { store: options.graphStore, reconciledAt },
    );
  }

  return {
    reconciledAt,
    revisionChanged: lastSyncedSnapshot.revision !== latestReadback.revision,
    fromRevision: lastSyncedSnapshot.revision,
    toRevision: latestReadback.revision,
    remoteOnlyChangedPaths,
    localOnlyChangedPaths,
    bothChangedPaths,
    remoteDeletedPaths,
    localDeletedPaths,
    deletions,
    offlineEvents,
    mergeResult,
    reconciledSpec,
    snapshotReconciliation,
  };
}

import { type DesignSystemSpec, formatGraphUrn, TripleGraphStore } from '@dss/core-graph';
import {
  buildNativeEditPlan,
  DEFAULT_RESTRICTIVE_FIGMA_POLICY,
  FIGMA_FLOW_NATIVE_EDIT_PLAN_SCHEMA,
  type FigmaPermissionPolicy,
  ingestLiveChangeSync,
  PermissionDeniedError,
  reconcileOfflineDisconnect,
} from '@dss/integrations';
import { describe, expect, it } from 'vitest';

function makeSpec(): DesignSystemSpec {
  const colorUrn = formatGraphUrn({
    scope: 'design-system',
    kind: 'DesignToken',
    slug: 'color.brand.primary',
    version: '1.0.0',
  });
  const radiusUrn = formatGraphUrn({
    scope: 'design-system',
    kind: 'DesignToken',
    slug: 'radius.button',
    version: '1.0.0',
  });
  const buttonUrn = formatGraphUrn({
    scope: 'design-system',
    kind: 'Component',
    slug: 'button',
    version: '1.0.0',
  });

  return {
    id: 'core-ds',
    name: 'Core DS',
    version: '1.0.0',
    principles: ['Consistent rhythm'],
    tokens: [
      {
        id: 'color.brand.primary',
        name: 'Primary Color',
        category: 'color',
        tier: 'semantic',
        value: '#0055FF',
        urn: colorUrn,
      },
      {
        id: 'radius.button',
        name: 'Button Radius',
        category: 'radius',
        tier: 'component',
        value: 10,
        urn: radiusUrn,
      },
      {
        id: 'spacing.pad',
        name: 'Button Padding',
        category: 'spacing',
        tier: 'component',
        value: 16,
      },
    ],
    components: [
      {
        id: 'button',
        name: 'Button',
        category: 'component',
        description: 'Action button',
        props: [{ name: 'loadingBehavior', type: 'string', defaultValue: 'spinner' }],
        variants: [{ name: 'size', values: ['sm', 'md', 'lg'], defaultValue: 'md' }],
        states: [{ name: 'default' }],
        tokenRefs: ['color.brand.primary', 'radius.button'],
        urn: buttonUrn,
      },
    ],
    decisions: [],
    propertyOwnership: {
      'tokens.color.*': { propertyPath: 'tokens.color.*', owner: 'figma' },
      'tokens.radius.button': { propertyPath: 'tokens.radius.button', owner: 'shared' },
      'components.*.props.*': { propertyPath: 'components.*.props.*', owner: 'code' },
    },
  };
}

describe('Figma Flow 1.5.1 Adapter (Q9, Q28, Q53, Q54)', () => {
  const fullPolicy: FigmaPermissionPolicy = {
    readEnabled: true,
    writeEnabled: true,
    liveSyncEnabled: true,
    allowedFileKeys: ['FILE_ALLOWED_1'],
    allowedOperations: [
      'read',
      'inspect',
      'live-sync',
      'build-plan',
      'write',
      'apply',
      'asset-export',
    ],
    includeTextOptIn: false,
  };

  it('hard-refuses plan generation and live sync when permissions or file key are disabled', () => {
    const spec = makeSpec();

    // Default policy denies everything
    expect(() =>
      buildNativeEditPlan(spec, {
        policy: DEFAULT_RESTRICTIVE_FIGMA_POLICY,
        fileKey: 'FILE_ALLOWED_1',
        pageId: '1:1',
        expectedRevision: 'rev-1',
      }),
    ).toThrow(PermissionDeniedError);

    // Write disabled refuses buildNativeEditPlan
    const readOnlyPolicy: FigmaPermissionPolicy = {
      ...fullPolicy,
      writeEnabled: false,
    };
    try {
      buildNativeEditPlan(spec, {
        policy: readOnlyPolicy,
        fileKey: 'FILE_ALLOWED_1',
        pageId: '1:1',
        expectedRevision: 'rev-1',
      });
      expect.fail('Expected PermissionDeniedError');
    } catch (err) {
      expect(err).toBeInstanceOf(PermissionDeniedError);
      expect((err as PermissionDeniedError).code).toBe('WRITE_DISABLED');
    }

    // Disallowed file key refuses buildNativeEditPlan
    try {
      buildNativeEditPlan(spec, {
        policy: fullPolicy,
        fileKey: 'FILE_UNAUTHORIZED',
        pageId: '1:1',
        expectedRevision: 'rev-1',
      });
      expect.fail('Expected PermissionDeniedError');
    } catch (err) {
      expect(err).toBeInstanceOf(PermissionDeniedError);
      expect((err as PermissionDeniedError).code).toBe('FILE_KEY_NOT_ALLOWED');
    }

    // Characters field without includeTextOptIn refuses live sync (AC-LIVE-02)
    try {
      ingestLiveChangeSync(
        {
          file_key: 'FILE_ALLOWED_1',
          page_id: '1:1',
          cursor: 'cur-1',
          epoch: 'ep-1',
          gap: false,
          listener_status: 'active',
          events: [
            {
              type: 'nodechange',
              node_id: '10:2',
              properties: ['characters'],
              sequence: 1,
              origin: 'user',
            },
          ],
        },
        spec,
        { policy: fullPolicy },
      );
      expect.fail('Expected PermissionDeniedError for characters without opt-in');
    } catch (err) {
      expect(err).toBeInstanceOf(PermissionDeniedError);
      expect((err as PermissionDeniedError).code).toBe('TEXT_OPT_IN_REQUIRED');
    }
  });

  it('builds a valid figma-flow-native-edit-plan-v1 payload with token_updates and asset_exchange when permitted', () => {
    const spec = makeSpec();
    const plan = buildNativeEditPlan(spec, {
      policy: fullPolicy,
      fileKey: 'FILE_ALLOWED_1',
      pageId: '12:1',
      expectedRevision: 'rev-42',
      tokenFilterIds: ['color.brand.primary', 'radius.button'],
      variableBindings: {
        'color.brand.primary': { variableId: 'var:1', modeId: 'mode:light', before: '#0044DD' },
      },
      assetExchange: {
        mode: 'export',
        selection: 'ids',
        items: [{ node_id: '20:1', filename: 'hero-card.svg', format: 'SVG' }],
      },
    });

    expect(plan.schema).toBe(FIGMA_FLOW_NATIVE_EDIT_PLAN_SCHEMA);
    expect(plan.file_key).toBe('FILE_ALLOWED_1');
    expect(plan.page_id).toBe('12:1');
    expect(plan.expected_revision).toBe('rev-42');
    expect(plan.token_updates).toHaveLength(2);
    expect(plan.token_updates[0]?.variable_id).toBe('var:1');
    expect(plan.asset_exchange?.mode).toBe('export');
  });

  it('ingests clean contiguous live-change-sync batches, ignores plugin-origin events, auto-merges clean edits, and detects ownership violations and concurrent conflicts', () => {
    const spec = makeSpec();
    const store = new TripleGraphStore();
    const radiusUrn = spec.tokens[1]!.urn!;
    const buttonUrn = spec.components[0]!.urn!;
    store.upsertNodes([
      {
        id: radiusUrn,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'radius.button',
        version: '1.0.0',
        title: 'Button Radius',
        status: 'verified',
      },
      {
        id: buttonUrn,
        scope: 'design-system',
        kind: 'Component',
        slug: 'button',
        version: '1.0.0',
        title: 'Button',
        status: 'verified',
      },
    ]);
    store.addEdge({ source: buttonUrn, relation: 'depends_on', target: radiusUrn });

    const res = ingestLiveChangeSync(
      {
        file_key: 'FILE_ALLOWED_1',
        page_id: '12:1',
        cursor: 'cur-102',
        epoch: 'ep-1',
        previous_epoch: 'ep-1',
        gap: false,
        listener_status: 'active',
        events: [
          // Self-origin event must be ignored per live-change-sync spec
          {
            type: 'nodechange',
            node_id: '99:9',
            properties: ['opacity'],
            sequence: 1,
            origin: 'figma-flow-plugin',
          },
          // Authorized shared property edit + unsupported field
          {
            type: 'nodechange',
            node_id: '10:1',
            properties: ['cornerRadius', 'paddingLeft', 'unknownVendorField'],
            sequence: 2,
            origin: 'user',
          },
          // Attempt by Figma to modify code-owned property
          {
            type: 'nodechange',
            node_id: '10:2',
            properties: ['name'],
            sequence: 3,
            origin: 'user',
          },
        ],
        details: [
          {
            node_id: '10:1',
            fields: { cornerRadius: 16, paddingLeft: 20 },
          },
          {
            node_id: '10:2',
            fields: { name: 'skeleton' },
          },
        ],
        graph_preview: {
          property_mapping: {
            '10:1:cornerRadius': 'tokens.radius.button',
            '10:1:paddingLeft': 'tokens.spacing.pad',
            '10:2:name': 'components.button.props.loadingBehavior',
          },
          property_urns: {
            'tokens.radius.button': [radiusUrn],
          },
          pairing_graph_hash: 'aaa',
          current_graph_hash: 'aaa',
        },
      },
      spec,
      {
        policy: fullPolicy,
        graphStore: store,
        // Concurrent code edit on shared tokens.radius.button -> Q28 conflict!
        concurrentProposals: [
          {
            propertyPath: 'tokens.radius.button',
            targetUrns: [radiusUrn],
            change: {
              actor: 'dev-1',
              channel: 'code',
              value: 8,
              timestamp: '2026-12-06T12:00:00Z',
            },
          },
        ],
      },
    );

    expect(res.cacheInvalidated).toBe(false);
    expect(res.cleanApplyBlocked).toBe(false);
    expect(res.reviewRequired).toBe(true);
    expect(res.ignoredPluginOriginCount).toBe(1);
    expect(res.unsupportedProperties).toEqual(['unknownVendorField']);
    expect(res.changeEvents.length).toBe(3);

    // tokens.spacing.pad auto-merged cleanly (no conflict, shared owner)
    expect(res.mergeResult.mergedProperties['tokens.spacing.pad']).toBe(20);
    expect(res.updatedSpec.tokens.find((t) => t.id === 'spacing.pad')?.value).toBe(20);

    // Two conflicts: concurrent_edit on radius.button + ownership_violation on code-owned loadingBehavior
    expect(res.mergeResult.conflicts).toHaveLength(2);
    const radiusConflict = res.mergeResult.conflicts.find(
      (c) => c.propertyPath === 'tokens.radius.button',
    );
    expect(radiusConflict?.reason).toBe('concurrent_edit');
    expect(radiusConflict?.impactedUrns).toEqual([buttonUrn, radiusUrn]);

    const ownershipConflict = res.mergeResult.conflicts.find(
      (c) => c.propertyPath === 'components.button.props.loadingBehavior',
    );
    expect(ownershipConflict?.reason).toBe('ownership_violation');
    expect(ownershipConflict?.owner).toBe('code');
  });

  it('reconciles offline disconnects (Q53) across remote-only, local-only, and both-changed properties', () => {
    const localSpec = makeSpec();
    // Simulate local change made while Figma was offline: spacing.pad changed 16 -> 24, radius.button changed 10 -> 12
    localSpec.tokens = localSpec.tokens.map((t) => {
      if (t.id === 'spacing.pad') return { ...t, value: 24 };
      if (t.id === 'radius.button') return { ...t, value: 12 };
      return t;
    });

    const lastSyncedSnapshot = {
      fileKey: 'FILE_ALLOWED_1',
      pageId: '12:1',
      revision: 'rev-10',
      capturedAt: '2026-12-06T08:00:00Z',
      properties: {
        'tokens.color.brand.primary': '#0055FF',
        'tokens.radius.button': 10,
        'tokens.spacing.pad': 16,
      },
    };

    const latestReadback = {
      fileKey: 'FILE_ALLOWED_1',
      pageId: '12:1',
      revision: 'rev-14',
      readAt: '2026-12-06T12:30:00Z',
      properties: {
        // Figma changed brand primary (figma-owned) + radius.button (shared, conflicts with local 12!)
        'tokens.color.brand.primary': '#1133CC',
        'tokens.radius.button': 16,
        'tokens.spacing.pad': 16,
      },
    };

    const reconciled = reconcileOfflineDisconnect(lastSyncedSnapshot, latestReadback, localSpec, {
      policy: fullPolicy,
    });

    expect(reconciled.revisionChanged).toBe(true);
    expect(reconciled.remoteOnlyChangedPaths).toEqual(['tokens.color.brand.primary']);
    expect(reconciled.localOnlyChangedPaths).toEqual(['tokens.spacing.pad']);
    expect(reconciled.bothChangedPaths).toEqual(['tokens.radius.button']);

    // Remote-only figma-owned color + local-only spacing both auto-merge
    expect(
      reconciled.reconciledSpec.tokens.find((t) => t.id === 'color.brand.primary')?.value,
    ).toBe('#1133CC');
    expect(reconciled.reconciledSpec.tokens.find((t) => t.id === 'spacing.pad')?.value).toBe(24);

    // Diverged shared property surfaces as unresolved conflict
    expect(reconciled.mergeResult.conflicts).toHaveLength(1);
    expect(reconciled.mergeResult.conflicts[0]?.propertyPath).toBe('tokens.radius.button');
    expect(reconciled.offlineEvents.every((e) => e.offline === true)).toBe(true);
  });

  it('flags >64 live-sync batch overflow with eventsTruncated, reviewRequired warning, and node cache invalidation', () => {
    const spec = makeSpec();
    const nodeCache = new Map<string, Record<string, unknown>>([
      ['10:1', { cornerRadius: 10 }],
      ['70:1', { paddingLeft: 16 }],
    ]);

    const events = Array.from({ length: 70 }, (_, idx) => ({
      type: 'nodechange' as const,
      node_id: idx < 64 ? '10:1' : `70:${idx - 63}`,
      properties: ['paddingLeft'],
      sequence: idx + 1,
      origin: 'user' as const,
    }));

    const res = ingestLiveChangeSync(
      {
        file_key: 'FILE_ALLOWED_1',
        page_id: '12:1',
        cursor: 'cur-overflow',
        epoch: 'ep-1',
        gap: false,
        listener_status: 'active',
        events,
        details: [{ node_id: '70:1', fields: { paddingLeft: 99 } }],
        graph_preview: {
          property_mapping: {
            '70:1:paddingLeft': 'tokens.spacing.pad',
          },
        },
      },
      spec,
      { policy: fullPolicy, nodeCache },
    );

    expect(res.eventsTruncated).toBe(true);
    expect(res.overflowEventsCount).toBe(6);
    expect(res.reviewRequired).toBe(true);
    expect(res.cleanApplyBlocked).toBe(true);
    expect(res.cacheInvalidated).toBe(true);
    expect(res.mergeResult.autoMerged).toEqual([]);
    expect(res.invalidatedNodeIds).toContain('70:1');
    expect(res.reviewReasons.some((r) => r.includes('maxBatchEvents'))).toBe(true);
    // Overflowed node evicted from cache while unaffected node stays cached
    expect(nodeCache.has('70:1')).toBe(false);
    expect(nodeCache.has('10:1')).toBe(true);
    // Stale detail for overflowed node was not silently merged
    expect(res.updatedSpec.tokens.find((t) => t.id === 'spacing.pad')?.value).toBe(16);
  });

  it('detects and reports remote deletions, local deletions, and delete-vs-edit conflicts during offline reconciliation', () => {
    const localSpec = makeSpec();
    // Delete spacing.pad locally and modify radius.button locally (10 -> 14)
    localSpec.tokens = localSpec.tokens
      .filter((t) => t.id !== 'spacing.pad')
      .map((t) => (t.id === 'radius.button' ? { ...t, value: 14 } : t));

    const lastSyncedSnapshot = {
      fileKey: 'FILE_ALLOWED_1',
      pageId: '12:1',
      revision: 'rev-20',
      capturedAt: '2026-12-06T08:00:00Z',
      properties: {
        'tokens.color.brand.primary': '#0055FF',
        'tokens.radius.button': 10,
        'tokens.spacing.pad': 16,
      },
    };

    const latestReadback = {
      fileKey: 'FILE_ALLOWED_1',
      pageId: '12:1',
      revision: 'rev-25',
      readAt: '2026-12-06T12:30:00Z',
      properties: {
        // Remote deleted color.brand.primary (figma-owned) AND deleted radius.button (shared, while local edited to 14!)
        // spacing.pad still exists remotely (16) while deleted locally
        'tokens.spacing.pad': 16,
      },
    };

    const reconciled = reconcileOfflineDisconnect(lastSyncedSnapshot, latestReadback, localSpec, {
      policy: fullPolicy,
    });

    expect(reconciled.remoteDeletedPaths).toEqual([
      'tokens.color.brand.primary',
      'tokens.radius.button',
    ]);
    expect(reconciled.localDeletedPaths).toEqual(['tokens.spacing.pad']);
    expect(reconciled.remoteOnlyChangedPaths).toEqual(['tokens.color.brand.primary']);
    expect(reconciled.localOnlyChangedPaths).toEqual(['tokens.spacing.pad']);
    expect(reconciled.bothChangedPaths).toEqual(['tokens.radius.button']);
    expect(reconciled.deletions).toHaveLength(3);
    expect(reconciled.offlineEvents.filter((e) => e.kind === 'deleted')).toHaveLength(3);

    // Figma-owned remote deletion applied cleanly; shared delete-vs-edit surfaces as conflict
    expect(
      reconciled.reconciledSpec.tokens.find((t) => t.id === 'color.brand.primary'),
    ).toBeUndefined();
    expect(reconciled.mergeResult.conflicts).toHaveLength(1);
    expect(reconciled.mergeResult.conflicts[0]?.propertyPath).toBe('tokens.radius.button');
  });

  it('does NOT mutate token values when listener_status is stopped, epoch reset, and graph hash mismatch trigger clean apply blocked (M9)', () => {
    const spec = makeSpec();
    spec.tokens = spec.tokens.map((t) => (t.id === 'spacing.pad' ? { ...t, value: 8 } : t));

    const res = ingestLiveChangeSync(
      {
        file_key: 'FILE_ALLOWED_1',
        page_id: '12:1',
        cursor: 'cur-blocked-99',
        epoch: 'ep-2',
        previous_epoch: 'ep-1',
        gap: true,
        listener_status: 'stopped',
        events: [
          {
            type: 'nodechange',
            node_id: '10:1',
            properties: ['paddingLeft'],
            sequence: 42,
            origin: 'user',
          },
        ],
        details: [
          {
            node_id: '10:1',
            fields: { paddingLeft: 99 },
          },
        ],
        graph_preview: {
          property_mapping: {
            '10:1:paddingLeft': 'tokens.spacing.pad',
          },
          pairing_graph_hash: 'hash-old',
          current_graph_hash: 'hash-new',
        },
      },
      spec,
      { policy: fullPolicy },
    );

    expect(res.reviewRequired).toBe(true);
    expect(res.cleanApplyBlocked).toBe(true);
    expect(res.reviewReasons.some((r) => r.includes('clean apply blocked'))).toBe(true);
    expect(res.reviewReasons.some((r) => r.includes('Pairing graph hash differs'))).toBe(true);
    expect(res.mergeResult.autoMerged).toEqual([]);
    // CRITICAL M9 invariant: blocked token value MUST remain 8 (NOT mutated to 99)
    expect(res.updatedSpec.tokens.find((t) => t.id === 'spacing.pad')?.value).toBe(8);
  });

  it('independently blocks token mutation on epochReset alone even with active listener and gap=false (M13 H1)', () => {
    const spec = makeSpec();
    spec.tokens = spec.tokens.map((t) => {
      if (t.id === 'radius.button') return { ...t, value: 4 };
      if (t.id === 'spacing.pad') return { ...t, value: 8 };
      return t;
    });

    const res = ingestLiveChangeSync(
      {
        file_key: 'FILE_ALLOWED_1',
        page_id: '12:1',
        cursor: 'cur-epoch-reset',
        epoch: 'ep-2',
        previous_epoch: 'ep-1',
        gap: false,
        listener_status: 'active',
        events: [
          {
            type: 'nodechange',
            node_id: '10:1',
            properties: ['cornerRadius', 'paddingLeft'],
            sequence: 1,
            origin: 'user',
          },
        ],
        details: [
          {
            node_id: '10:1',
            fields: { cornerRadius: 77, paddingLeft: 88 },
          },
        ],
        graph_preview: {
          property_mapping: {
            '10:1:cornerRadius': 'tokens.radius.button',
            '10:1:paddingLeft': 'tokens.spacing.pad',
          },
          pairing_graph_hash: 'same-hash',
          current_graph_hash: 'same-hash',
        },
      },
      spec,
      { policy: fullPolicy },
    );

    expect(res.cleanApplyBlocked).toBe(true);
    expect(res.reviewRequired).toBe(true);
    expect(res.cacheInvalidated).toBe(true);
    expect(res.mergeResult.autoMerged).toEqual([]);
    expect(res.updatedSpec.tokens.find((t) => t.id === 'radius.button')?.value).toBe(4);
    expect(res.updatedSpec.tokens.find((t) => t.id === 'spacing.pad')?.value).toBe(8);
  });

  it('independently blocks token mutation on batch.gap=true alone even with active listener and matching epoch (M13 H1)', () => {
    const spec = makeSpec();
    spec.tokens = spec.tokens.map((t) => {
      if (t.id === 'radius.button') return { ...t, value: 4 };
      if (t.id === 'spacing.pad') return { ...t, value: 8 };
      return t;
    });

    const res = ingestLiveChangeSync(
      {
        file_key: 'FILE_ALLOWED_1',
        page_id: '12:1',
        cursor: 'cur-gap-only',
        epoch: 'ep-1',
        previous_epoch: 'ep-1',
        gap: true,
        listener_status: 'active',
        events: [
          {
            type: 'nodechange',
            node_id: '10:1',
            properties: ['cornerRadius', 'paddingLeft'],
            sequence: 2,
            origin: 'user',
          },
        ],
        details: [
          {
            node_id: '10:1',
            fields: { cornerRadius: 77, paddingLeft: 88 },
          },
        ],
        graph_preview: {
          property_mapping: {
            '10:1:cornerRadius': 'tokens.radius.button',
            '10:1:paddingLeft': 'tokens.spacing.pad',
          },
          pairing_graph_hash: 'same-hash',
          current_graph_hash: 'same-hash',
        },
      },
      spec,
      { policy: fullPolicy },
    );

    expect(res.cleanApplyBlocked).toBe(true);
    expect(res.reviewRequired).toBe(true);
    expect(res.cacheInvalidated).toBe(true);
    expect(res.mergeResult.autoMerged).toEqual([]);
    expect(res.updatedSpec.tokens.find((t) => t.id === 'radius.button')?.value).toBe(4);
    expect(res.updatedSpec.tokens.find((t) => t.id === 'spacing.pad')?.value).toBe(8);
  });

  it('independently blocks token mutation on eventsTruncated alone even for non-overflowed nodes with active listener (M13 H1)', () => {
    const spec = makeSpec();
    spec.tokens = spec.tokens.map((t) => {
      if (t.id === 'radius.button') return { ...t, value: 4 };
      if (t.id === 'spacing.pad') return { ...t, value: 8 };
      return t;
    });

    const events = [
      {
        type: 'nodechange' as const,
        node_id: '10:1',
        properties: ['cornerRadius', 'paddingLeft'],
        sequence: 1,
        origin: 'user' as const,
      },
      ...Array.from({ length: 65 }, (_, idx) => ({
        type: 'nodechange' as const,
        node_id: `20:${idx + 1}`,
        properties: ['opacity'],
        sequence: idx + 2,
        origin: 'user' as const,
      })),
    ];

    const res = ingestLiveChangeSync(
      {
        file_key: 'FILE_ALLOWED_1',
        page_id: '12:1',
        cursor: 'cur-truncated-only',
        epoch: 'ep-1',
        previous_epoch: 'ep-1',
        gap: false,
        listener_status: 'active',
        events,
        details: [
          {
            node_id: '10:1',
            fields: { cornerRadius: 77, paddingLeft: 88 },
          },
        ],
        graph_preview: {
          property_mapping: {
            '10:1:cornerRadius': 'tokens.radius.button',
            '10:1:paddingLeft': 'tokens.spacing.pad',
          },
          pairing_graph_hash: 'same-hash',
          current_graph_hash: 'same-hash',
        },
      },
      spec,
      { policy: fullPolicy },
    );

    expect(res.eventsTruncated).toBe(true);
    expect(res.cleanApplyBlocked).toBe(true);
    expect(res.reviewRequired).toBe(true);
    expect(res.mergeResult.autoMerged).toEqual([]);
    expect(res.updatedSpec.tokens.find((t) => t.id === 'radius.button')?.value).toBe(4);
    expect(res.updatedSpec.tokens.find((t) => t.id === 'spacing.pad')?.value).toBe(8);
  });
});

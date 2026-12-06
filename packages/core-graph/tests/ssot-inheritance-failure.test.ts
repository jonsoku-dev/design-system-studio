import { describe, expect, it } from 'vitest';
import {
  applySelectiveUpdate,
  createInheritedSystem,
  FailureStore,
  formatGraphUrn,
  mergeSpecChanges,
  planUpstreamUpdate,
  resolveEffectiveSpec,
  resolveMergeConflict,
  TripleGraphStore,
  type DesignSystemSpec,
} from '@dss/core-graph';

describe('SSOT Merge (Q28), Inheritance (Q25/Q46), and FailureStore (Q50/Q65)', () => {
  it('auto-merges non-conflicting edits, flags Q28 concurrent edits and ownership violations, and resolves conflicts', () => {
    const store = new TripleGraphStore();
    const buttonUrn = formatGraphUrn({ scope: 'design-system', kind: 'Component', slug: 'button', version: '1.0.0' });
    const checkoutUrn = formatGraphUrn({ scope: 'design-system', kind: 'Template', slug: 'checkout', version: '1.0.0' });
    store.upsertNodes([
      { id: buttonUrn, scope: 'design-system', kind: 'Component', slug: 'button', version: '1.0.0', title: 'Button', status: 'verified' },
      { id: checkoutUrn, scope: 'design-system', kind: 'Template', slug: 'checkout', version: '1.0.0', title: 'Checkout', status: 'verified' },
    ]);
    store.addEdge({ source: checkoutUrn, relation: 'depends_on', target: buttonUrn });

    const mergeResult = mergeSpecChanges({
      baseProperties: {
        'components.button.radius': '10px',
        'components.button.behavior.loading': 'spinner',
        'tokens.color.brand': '#0055ff',
        'tokens.spacing.md': '16px',
      },
      ownershipRules: [
        { propertyPath: 'tokens.color.*', owner: 'figma', rationale: 'Design owns brand color palette' },
        { propertyPath: 'components.*.behavior.*', owner: 'code', rationale: 'Engineering owns runtime interaction behavior' },
        { propertyPath: 'components.button.radius', owner: 'shared' },
      ],
      graphStore: store,
      proposals: [
        // Non-conflicting edit by authorized channel
        {
          propertyPath: 'tokens.spacing.md',
          change: { actor: 'studio-user', channel: 'studio', value: '14px', timestamp: '2026-12-06T11:00:00Z' },
        },
        // Ownership violation: code edits figma-only token
        {
          propertyPath: 'tokens.color.brand',
          change: { actor: 'dev-a', channel: 'code', value: '#ff0000', rationale: 'Quick hotfix', timestamp: '2026-12-06T11:01:00Z' },
        },
        // Classic Q28 3-way conflict on button radius (Studio 12px, Figma 16px, Code 8px)
        {
          propertyPath: 'components.button.radius',
          targetUrns: [buttonUrn],
          change: { actor: 'studio-user', channel: 'studio', value: '12px', rationale: 'Balanced friendliness', timestamp: '2026-12-06T11:02:00Z' },
        },
        {
          propertyPath: 'components.button.radius',
          targetUrns: [buttonUrn],
          change: { actor: 'designer-b', channel: 'figma', value: '16px', rationale: 'Softer pill look', timestamp: '2026-12-06T11:03:00Z' },
        },
        {
          propertyPath: 'components.button.radius',
          targetUrns: [buttonUrn],
          change: { actor: 'dev-c', channel: 'code', value: '8px', rationale: 'Compact density', timestamp: '2026-12-06T11:04:00Z' },
        },
      ],
    });

    expect(mergeResult.status).toBe('conflicts');
    expect(mergeResult.mergedProperties['tokens.spacing.md']).toBe('14px');
    expect(mergeResult.autoMerged).toHaveLength(1);
    expect(mergeResult.conflicts).toHaveLength(2);

    const radiusConflict = mergeResult.conflicts.find(
      (c) => c.propertyPath === 'components.button.radius',
    );
    expect(radiusConflict?.reason).toBe('concurrent_edit');
    expect(radiusConflict?.incomingChanges).toHaveLength(3);
    expect(radiusConflict?.impactedUrns).toEqual([buttonUrn, checkoutUrn]);

    const colorConflict = mergeResult.conflicts.find(
      (c) => c.propertyPath === 'tokens.color.brand',
    );
    expect(colorConflict?.reason).toBe('ownership_violation');
    expect(colorConflict?.owner).toBe('figma');

    const step1 = resolveMergeConflict(mergeResult, radiusConflict!.id, {
      chosenValue: '12px',
      chosenActor: 'design-director',
      rationale: '12px balances desktop density and touch affordance',
    });
    expect(step1.status).toBe('conflicts');
    expect(step1.mergedProperties['components.button.radius']).toBe('12px');

    const step2 = resolveMergeConflict(step1, colorConflict!.id, {
      chosenValue: '#0055ff',
      chosenActor: 'design-director',
      rationale: 'Preserve Figma-owned brand color',
    });
    expect(step2.status).toBe('merged');
    expect(step2.mergedProperties['tokens.color.brand']).toBe('#0055ff');
  });

  it('supports multi-project inheritance, version pinning, selective upstream update, and override preservation (Q25, Q46)', () => {
    const baseV1: DesignSystemSpec = {
      id: 'company-ds',
      name: 'Company Design System',
      version: '1.0.0',
      knowledgeVersion: '2026.12.0',
      principles: ['Clarity first'],
      tokens: [
        { id: 'color.primary', name: 'Primary', category: 'color', tier: 'semantic', value: '#0055ff' },
        { id: 'radius.button', name: 'Button Radius', category: 'radius', tier: 'component', value: '8px' },
      ],
      components: [
        {
          id: 'button',
          name: 'Button',
          category: 'component',
          description: 'Core button',
          props: [{ name: 'variant', type: 'string' }],
          variants: [{ name: 'variant', values: ['primary', 'secondary'] }],
          states: [{ name: 'hover' }],
          tokenRefs: ['color.primary', 'radius.button'],
        },
      ],
      decisions: [],
    };

    const baseV2: DesignSystemSpec = {
      ...baseV1,
      version: '2.0.0',
      knowledgeVersion: '2027.01.0',
      tokens: [
        { id: 'color.primary', name: 'Primary', category: 'color', tier: 'semantic', value: '#0033cc' },
        { id: 'radius.button', name: 'Button Radius', category: 'radius', tier: 'component', value: '12px' },
        { id: 'spacing.xl', name: 'XL Spacing', category: 'spacing', tier: 'primitive', value: '32px' },
      ],
      components: baseV1.components,
    };

    const consumerApp = createInheritedSystem(baseV1, {
      id: 'consumer-app-ds',
      name: 'Consumer App DS',
      version: '1.0.0',
      protectedPaths: ['tokens.color.*'],
      tokenOverrides: {
        'color.primary': { value: '#ff3366' },
      },
      localComponents: [
        {
          id: 'promo-banner',
          name: 'PromoBanner',
          category: 'domain',
          description: 'Consumer promo banner',
          props: [],
          variants: [],
          states: [],
          tokenRefs: ['color.primary'],
        },
      ],
    });

    const initialEffective = resolveEffectiveSpec(baseV1, consumerApp);
    expect(initialEffective.tokens.find((t) => t.id === 'color.primary')?.value).toBe('#ff3366');
    expect(initialEffective.components.map((c) => c.id)).toContain('promo-banner');
    expect(initialEffective.extends?.pinnedVersion).toBe('1.0.0');

    const plan = planUpstreamUpdate(baseV1, baseV2, consumerApp);
    expect(plan.safeChanges.map((c) => c.path)).toEqual([
      'tokens.radius.button',
      'tokens.spacing.xl',
    ]);
    expect(plan.conflictingChanges.map((c) => c.path)).toEqual(['tokens.color.primary']);

    const selective = applySelectiveUpdate(baseV1, baseV2, consumerApp, {
      includePaths: ['tokens.spacing.xl', 'tokens.color.primary'],
      advancePinnedVersion: false,
    });

    // spacing.xl applied, color.primary override preserved, radius.button skipped, pinnedVersion kept at 1.0.0
    expect(selective.appliedPaths).toEqual(['tokens.spacing.xl']);
    expect(selective.skippedPaths).toEqual(['tokens.color.primary', 'tokens.radius.button']);
    expect(selective.preservedOverrides).toContain('tokens.color.primary');
    expect(selective.updatedChild.policy.pinnedVersion).toBe('1.0.0');
    expect(selective.effectiveSpec.tokens.find((t) => t.id === 'spacing.xl')?.value).toBe('32px');
    expect(selective.effectiveSpec.tokens.find((t) => t.id === 'color.primary')?.value).toBe('#ff3366');
    expect(selective.effectiveSpec.tokens.find((t) => t.id === 'radius.button')?.value).toBe('8px');
  });

  it('links FailureRecords to Graph SSOT, distinguishes preferences vs defects, and triggers retry re-evaluation (Q50, Q65)', () => {
    const graphStore = new TripleGraphStore();
    const bottomSheetUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'bottom-sheet',
      version: '1.0.0',
    });
    graphStore.upsertNode({
      id: bottomSheetUrn,
      scope: 'design-system',
      kind: 'Component',
      slug: 'bottom-sheet',
      version: '1.0.0',
      title: 'Bottom Sheet',
      status: 'verified',
    });

    const failureStore = new FailureStore();
    const defect = failureStore.recordFailure(
      {
        scope: 'design-system',
        targetUrns: [bottomSheetUrn],
        category: 'general-defect',
        problem: 'Bottom sheet focus trap broke VoiceOver navigation on iOS Safari',
        hypothesis: 'Inert attribute missing on background sibling container',
        attempt: 'Applied aria-hidden only without inert',
        diff: '+ aria-hidden="true"',
        failedCheck: 'a11y-voiceover-ios-test',
        cause: 'iOS Safari 16 ignored nested aria-hidden in portal root',
        retryCondition: 'Re-evaluate when safariVersion=18 or native dialog inert is supported',
        environmentContext: { safariVersion: '16', a11yEngine: 'v1' },
        tags: ['bottom-sheet', 'a11y', 'ios'],
      },
      graphStore,
    );

    failureStore.recordFailure({
      scope: 'design-system',
      targetUrns: [bottomSheetUrn],
      category: 'personal-preference',
      problem: 'Bottom sheet backdrop felt too dark for user preference',
      hypothesis: 'Alpha opacity 0.7 felt heavy',
      attempt: 'Used rgba(0,0,0,0.7)',
      diff: 'opacity: 0.7 -> 0.45',
      failedCheck: 'user-review',
      cause: 'Personal visual preference for lighter scrim',
      retryCondition: 'Project-specific aesthetic adjustment',
      tags: ['bottom-sheet', 'scrim'],
    });

    // Graph SSOT linkage verified
    expect(graphStore.getNode(defect.urn!)?.kind).toBe('FailureRecord');
    expect(graphStore.getOutgoingEdges(defect.urn!, 'records_failure')[0]?.target).toBe(
      bottomSheetUrn,
    );

    // Pre-work lookup excludes personal preferences by default (Q50)
    const similarDefault = failureStore.findSimilarFailures({
      text: 'Bottom sheet focus trap iOS accessibility',
      targetUrns: [bottomSheetUrn],
    });
    expect(similarDefault).toHaveLength(1);
    expect(similarDefault[0]?.record.id).toBe(defect.id);

    const similarAll = failureStore.findSimilarFailures({
      text: 'Bottom sheet',
      targetUrns: [bottomSheetUrn],
      includePersonalPreferences: true,
    });
    expect(similarAll).toHaveLength(2);

    // Environment change triggers retry condition re-evaluation (Q65)
    const evalResult = failureStore.evaluateRetryConditions(
      { safariVersion: '18' },
      { graphStore },
    );
    expect(evalResult.newlyEligible).toHaveLength(1);
    expect(evalResult.newlyEligible[0]?.record.id).toBe(defect.id);
    expect(evalResult.newlyEligible[0]?.record.status).toBe('reevaluate-eligible');
    expect(graphStore.getNode(defect.urn!)?.status).toBe('stale');
  });
});

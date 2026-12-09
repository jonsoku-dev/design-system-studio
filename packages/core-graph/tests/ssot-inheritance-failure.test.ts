import {
  applySelectiveUpdate,
  createInheritedSystem,
  type DesignSystemSpec,
  FailureStore,
  formatGraphUrn,
  matchesOwnershipPattern,
  mergeSpecChanges,
  planUpstreamUpdate,
  resolveEffectiveSpec,
  resolveMergeConflict,
  resolvePropertyOwnership,
  TripleGraphStore,
} from '@dss/core-graph';
import { describe, expect, it } from 'vitest';

describe('SSOT Merge (Q28), Inheritance (Q25/Q46), and FailureStore (Q50/Q65)', () => {
  it('auto-merges non-conflicting edits, flags Q28 concurrent edits and ownership violations, and resolves conflicts', () => {
    const store = new TripleGraphStore();
    const buttonUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'button',
      version: '1.0.0',
    });
    const checkoutUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Template',
      slug: 'checkout',
      version: '1.0.0',
    });
    store.upsertNodes([
      {
        id: buttonUrn,
        scope: 'design-system',
        kind: 'Component',
        slug: 'button',
        version: '1.0.0',
        title: 'Button',
        status: 'verified',
      },
      {
        id: checkoutUrn,
        scope: 'design-system',
        kind: 'Template',
        slug: 'checkout',
        version: '1.0.0',
        title: 'Checkout',
        status: 'verified',
      },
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
        {
          propertyPath: 'tokens.color.*',
          owner: 'figma',
          rationale: 'Design owns brand color palette',
        },
        {
          propertyPath: 'components.*.behavior.*',
          owner: 'code',
          rationale: 'Engineering owns runtime interaction behavior',
        },
        { propertyPath: 'components.button.radius', owner: 'shared' },
      ],
      graphStore: store,
      proposals: [
        // Non-conflicting edit by authorized channel
        {
          propertyPath: 'tokens.spacing.md',
          change: {
            actor: 'studio-user',
            channel: 'studio',
            value: '14px',
            timestamp: '2026-12-06T11:00:00Z',
          },
        },
        // Ownership violation: code edits figma-only token
        {
          propertyPath: 'tokens.color.brand',
          change: {
            actor: 'dev-a',
            channel: 'code',
            value: '#ff0000',
            rationale: 'Quick hotfix',
            timestamp: '2026-12-06T11:01:00Z',
          },
        },
        // Classic Q28 3-way conflict on button radius (Studio 12px, Figma 16px, Code 8px)
        {
          propertyPath: 'components.button.radius',
          targetUrns: [buttonUrn],
          change: {
            actor: 'studio-user',
            channel: 'studio',
            value: '12px',
            rationale: 'Balanced friendliness',
            timestamp: '2026-12-06T11:02:00Z',
          },
        },
        {
          propertyPath: 'components.button.radius',
          targetUrns: [buttonUrn],
          change: {
            actor: 'designer-b',
            channel: 'figma',
            value: '16px',
            rationale: 'Softer pill look',
            timestamp: '2026-12-06T11:03:00Z',
          },
        },
        {
          propertyPath: 'components.button.radius',
          targetUrns: [buttonUrn],
          change: {
            actor: 'dev-c',
            channel: 'code',
            value: '8px',
            rationale: 'Compact density',
            timestamp: '2026-12-06T11:04:00Z',
          },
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

  it('matches multi-wildcard ownership patterns (including trailing .* and interior *) with specificity precedence', () => {
    // Trailing .* without interior wildcard (including nested subtrees)
    expect(matchesOwnershipPattern('tokens.color.*', 'tokens.color.brand')).toBe(true);
    expect(matchesOwnershipPattern('tokens.color.*', 'tokens.color.brand.primary')).toBe(true);
    expect(matchesOwnershipPattern('tokens.color.*', 'tokens.color')).toBe(false);
    expect(matchesOwnershipPattern('tokens.color.*', 'tokens.color.')).toBe(false);
    expect(matchesOwnershipPattern('tokens.color.*', 'tokens.color2.brand')).toBe(false);

    // Earlier * combined with trailing .*
    expect(matchesOwnershipPattern('components.*.radius.*', 'components.button.radius.sm')).toBe(
      true,
    );
    expect(
      matchesOwnershipPattern('components.*.radius.*', 'components.button.radius.sm.hover'),
    ).toBe(true);
    expect(matchesOwnershipPattern('components.*.radius.*', 'components.button.radius')).toBe(
      false,
    );
    expect(matchesOwnershipPattern('components.*.radius.*', 'components.button.radius.')).toBe(
      false,
    );
    expect(
      matchesOwnershipPattern('components.*.radius.*', 'components.nested.button.radius.sm'),
    ).toBe(false);
    expect(matchesOwnershipPattern('components.*.radius.*', 'components..radius.sm')).toBe(false);

    expect(
      matchesOwnershipPattern('components.*.behavior.*', 'components.button.behavior.loading'),
    ).toBe(true);
    expect(matchesOwnershipPattern('components.*.props.*', 'components.input.props.disabled')).toBe(
      true,
    );

    // Multi-wildcard without trailing .*
    expect(
      matchesOwnershipPattern(
        'components.*.states.*.color',
        'components.button.states.hover.color',
      ),
    ).toBe(true);
    expect(
      matchesOwnershipPattern('components.*.states.*.color', 'components.input.states.focus.color'),
    ).toBe(true);
    expect(
      matchesOwnershipPattern(
        'components.*.states.*.color',
        'components.button.states.hover.color.alpha',
      ),
    ).toBe(false);
    expect(
      matchesOwnershipPattern('components.*.states.*.color', 'components.button.states.color'),
    ).toBe(false);
    expect(
      matchesOwnershipPattern(
        'components.*.states.*.color',
        'components.nested.button.states.hover.color',
      ),
    ).toBe(false);

    // Leading wildcard + trailing .* and escaped regex metacharacters
    expect(matchesOwnershipPattern('*.color.*', 'tokens.color.brand')).toBe(true);
    expect(matchesOwnershipPattern('*.color.*', 'tokens.color.brand.500')).toBe(true);
    expect(matchesOwnershipPattern('*.color.*', 'a.b.color.brand')).toBe(false);
    expect(
      matchesOwnershipPattern('components.btn[0].radius.*', 'components.btn[0].radius.sm'),
    ).toBe(true);
    expect(matchesOwnershipPattern('components.btn[0].radius.*', 'components.btn0.radius.sm')).toBe(
      false,
    );
    expect(matchesOwnershipPattern('', 'tokens.color.brand')).toBe(false);
    expect(matchesOwnershipPattern('tokens.color.*', '')).toBe(false);

    // Specificity precedence: exact > more literal chars / fewer wildcards > broader wildcard
    const rules = [
      { propertyPath: 'components.*.radius.*', owner: 'figma' as const },
      { propertyPath: 'components.a.radius.*', owner: 'studio' as const },
      { propertyPath: 'components.button.radius.*', owner: 'code' as const },
      { propertyPath: 'components.button.radius.lg', owner: 'shared' as const },
      { propertyPath: 'components.*.states.*', owner: 'code' as const },
      { propertyPath: 'components.*.states.*.color', owner: 'figma' as const },
    ];

    expect(resolvePropertyOwnership('components.button.radius.lg', rules).owner).toBe('shared');
    expect(resolvePropertyOwnership('components.button.radius.sm', rules).owner).toBe('code');
    expect(resolvePropertyOwnership('components.a.radius.sm', rules).owner).toBe('studio');
    expect(resolvePropertyOwnership('components.card.radius.sm', rules).owner).toBe('figma');
    expect(resolvePropertyOwnership('components.card.states.hover.color', rules).owner).toBe(
      'figma',
    );
    expect(resolvePropertyOwnership('components.card.states.hover.opacity', rules).owner).toBe(
      'code',
    );
    expect(resolvePropertyOwnership('tokens.spacing.md', rules).owner).toBe('shared');
  });

  it('enforces multi-wildcard ownership rules end-to-end in mergeSpecChanges', () => {
    const mergeResult = mergeSpecChanges({
      baseProperties: {
        'components.button.behavior.loading': 'spinner',
        'components.card.radius.sm': '6px',
        'components.button.states.hover.color': '#0044cc',
        'components.button.states.hover.opacity': '0.9',
      },
      ownershipRules: [
        {
          propertyPath: 'components.*.behavior.*',
          owner: 'code',
          rationale: 'Engineering owns interaction behavior',
        },
        {
          propertyPath: 'components.*.radius.*',
          owner: 'figma',
          rationale: 'Design owns corner radius scale',
        },
        {
          propertyPath: 'components.*.states.*.color',
          owner: 'figma',
          rationale: 'Design owns state colors',
        },
      ],
      proposals: [
        // Unauthorized Figma edit on code-owned components.*.behavior.*
        {
          propertyPath: 'components.button.behavior.loading',
          change: {
            actor: 'designer-a',
            channel: 'figma',
            value: 'skeleton',
            timestamp: '2026-12-06T12:00:00Z',
          },
        },
        // Authorized Figma edit on figma-owned components.*.radius.*
        {
          propertyPath: 'components.card.radius.sm',
          change: {
            actor: 'designer-a',
            channel: 'figma',
            value: '8px',
            timestamp: '2026-12-06T12:01:00Z',
          },
        },
        // Unauthorized code edit on figma-owned components.*.states.*.color
        {
          propertyPath: 'components.button.states.hover.color',
          change: {
            actor: 'dev-b',
            channel: 'code',
            value: '#112233',
            timestamp: '2026-12-06T12:02:00Z',
          },
        },
        // Unmatched property falls back to shared and auto-merges
        {
          propertyPath: 'components.button.states.hover.opacity',
          change: {
            actor: 'dev-b',
            channel: 'code',
            value: '0.85',
            timestamp: '2026-12-06T12:03:00Z',
          },
        },
      ],
    });

    expect(mergeResult.status).toBe('conflicts');
    expect(mergeResult.mergedProperties['components.card.radius.sm']).toBe('8px');
    expect(mergeResult.mergedProperties['components.button.states.hover.opacity']).toBe('0.85');
    expect(mergeResult.autoMerged.map((m) => m.propertyPath)).toEqual([
      'components.button.states.hover.opacity',
      'components.card.radius.sm',
    ]);
    expect(mergeResult.conflicts).toHaveLength(2);
    expect(mergeResult.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          propertyPath: 'components.button.behavior.loading',
          owner: 'code',
          reason: 'ownership_violation',
        }),
        expect.objectContaining({
          propertyPath: 'components.button.states.hover.color',
          owner: 'figma',
          reason: 'ownership_violation',
        }),
      ]),
    );

    // Concurrent edit with autoResolveByExclusiveOwner respects multi-wildcard owner
    const autoResolved = mergeSpecChanges({
      baseProperties: { 'components.card.radius.sm': '6px' },
      ownershipRules: [{ propertyPath: 'components.*.radius.*', owner: 'figma' }],
      autoResolveByExclusiveOwner: true,
      proposals: [
        {
          propertyPath: 'components.card.radius.sm',
          change: {
            actor: 'designer-a',
            channel: 'figma',
            value: '10px',
            timestamp: '2026-12-06T12:04:00Z',
          },
        },
        {
          propertyPath: 'components.card.radius.sm',
          change: {
            actor: 'dev-b',
            channel: 'code',
            value: '4px',
            timestamp: '2026-12-06T12:05:00Z',
          },
        },
      ],
    });

    expect(autoResolved.status).toBe('merged');
    expect(autoResolved.mergedProperties['components.card.radius.sm']).toBe('10px');
    expect(autoResolved.conflicts).toHaveLength(0);
  });

  it('supports multi-project inheritance, version pinning, selective upstream update, and override preservation (Q25, Q46)', () => {
    const baseV1: DesignSystemSpec = {
      id: 'company-ds',
      name: 'Company Design System',
      version: '1.0.0',
      knowledgeVersion: '2026.12.0',
      principles: ['Clarity first'],
      tokens: [
        {
          id: 'color.primary',
          name: 'Primary',
          category: 'color',
          tier: 'semantic',
          value: '#0055ff',
        },
        {
          id: 'radius.button',
          name: 'Button Radius',
          category: 'radius',
          tier: 'component',
          value: '8px',
        },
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
        {
          id: 'color.primary',
          name: 'Primary',
          category: 'color',
          tier: 'semantic',
          value: '#0033cc',
        },
        {
          id: 'radius.button',
          name: 'Button Radius',
          category: 'radius',
          tier: 'component',
          value: '12px',
        },
        {
          id: 'spacing.xl',
          name: 'XL Spacing',
          category: 'spacing',
          tier: 'primitive',
          value: '32px',
        },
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
    expect(selective.effectiveSpec.tokens.find((t) => t.id === 'color.primary')?.value).toBe(
      '#ff3366',
    );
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

  it('prevents FailureStore.fromJSON ID collisions by advancing sequence past max loaded suffix', () => {
    const store = new FailureStore();
    const first = store.recordFailure({
      id: 'fail_0002',
      scope: 'project',
      targetUrns: [],
      category: 'general-defect',
      problem: 'Problem two',
      hypothesis: 'H2',
      attempt: 'A2',
      diff: 'D2',
      failedCheck: 'check-2',
      cause: 'C2',
      retryCondition: 'node=22',
    });
    const second = store.recordFailure({
      id: 'fail_0009',
      scope: 'project',
      targetUrns: [],
      category: 'general-defect',
      problem: 'Problem nine',
      hypothesis: 'H9',
      attempt: 'A9',
      diff: 'D9',
      failedCheck: 'check-9',
      cause: 'C9',
      retryCondition: 'node=22',
    });

    const reloaded = FailureStore.fromJSON(store.toJSON());
    const third = reloaded.recordFailure({
      scope: 'project',
      targetUrns: [],
      category: 'regression',
      problem: 'New problem after reload',
      hypothesis: 'H10',
      attempt: 'A10',
      diff: 'D10',
      failedCheck: 'check-10',
      cause: 'C10',
      retryCondition: 'node=22',
    });

    expect(third.id).toBe('fail_0010');
    expect(reloaded.listRecords().find((r) => r.id === first.id)?.problem).toBe('Problem two');
    expect(reloaded.listRecords().find((r) => r.id === second.id)?.problem).toBe('Problem nine');
    expect(reloaded.listRecords()).toHaveLength(3);
  });

  it('respects negations, scopes env changes to relevant keys, and skips already-eligible records in evaluateRetryConditions', () => {
    const store = new FailureStore();
    const baseInput = {
      scope: 'design-system' as const,
      targetUrns: [],
      category: 'general-defect' as const,
      problem: 'Hydration mismatch',
      hypothesis: 'React 18 portal quirk',
      attempt: 'Used createPortal',
      diff: '+ createPortal',
      failedCheck: 'ssr-test',
      cause: 'React 18 bug',
    };

    const notEn = store.recordFailure({
      ...baseInput,
      retryCondition: 'retry only when react is not 18',
      environmentContext: { react: '18', branch: 'main' },
    });
    const neqOp = store.recordFailure({
      ...baseInput,
      retryCondition: 'react !== 18',
      environmentContext: { react: '18' },
    });
    const unlessEn = store.recordFailure({
      ...baseInput,
      retryCondition: 'retry unless react=18',
      environmentContext: { react: '18' },
    });
    const koreanNeg = store.recordFailure({
      ...baseInput,
      retryCondition: 'react가 18이 아닌 경우 재시도',
      environmentContext: { react: '18' },
    });
    const koreanExclude = store.recordFailure({
      ...baseInput,
      retryCondition: 'react 18 제외',
      environmentContext: { react: '18' },
    });
    const koreanWillNot = store.recordFailure({
      ...baseInput,
      retryCondition: 'react가 18이지 않을 때 재평가',
      environmentContext: { react: '18' },
    });
    const unreferencedEnv = store.recordFailure({
      ...baseInput,
      retryCondition: 'Wait for upstream CSS anchor positioning',
      environmentContext: { safariVersion: '16' },
    });

    // 1. react=18 and unrelated branch change MUST NOT trigger any record
    const blockedEval = store.evaluateRetryConditions({
      react: '18',
      branch: 'feature/unrelated',
      ciRun: '999',
    });
    expect(blockedEval.newlyEligible).toHaveLength(0);
    expect(blockedEval.stillBlocked.map((r) => r.id)).toEqual(
      expect.arrayContaining([
        notEn.id,
        neqOp.id,
        unlessEn.id,
        koreanNeg.id,
        koreanExclude.id,
        koreanWillNot.id,
        unreferencedEnv.id,
      ]),
    );

    // 2. Changing react to 19 satisfies all negated react conditions, but NOT unreferencedEnv
    const react19Eval = store.evaluateRetryConditions({
      react: '19',
      branch: 'feature/unrelated',
    });
    expect(react19Eval.newlyEligible.map((e) => e.record.id).sort()).toEqual(
      [notEn.id, neqOp.id, unlessEn.id, koreanNeg.id, koreanExclude.id, koreanWillNot.id].sort(),
    );
    expect(react19Eval.stillBlocked.map((r) => r.id)).toEqual([unreferencedEnv.id]);

    // 3. Re-evaluating again MUST NOT re-report already 'reevaluate-eligible' records
    const secondEval = store.evaluateRetryConditions({ react: '20' });
    expect(secondEval.newlyEligible).toHaveLength(0);
    expect(secondEval.stillBlocked.map((r) => r.id)).toEqual([unreferencedEnv.id]);

    // 4. Changing safariVersion (in environmentContext) unlocks unreferencedEnv, then resolving stops reporting
    const safariEval = store.evaluateRetryConditions({ safariVersion: '18' });
    expect(safariEval.newlyEligible.map((e) => e.record.id)).toEqual([unreferencedEnv.id]);
    store.markResolved(unreferencedEnv.id);
    const afterResolveEval = store.evaluateRetryConditions({ safariVersion: '19' });
    expect(afterResolveEval.newlyEligible).toHaveLength(0);
    expect(afterResolveEval.stillBlocked).toHaveLength(0);
  });

  it('M12 regression: enforces strict AND semantics within each OR branch in evaluateRetryConditions', () => {
    const store = new FailureStore();
    const baseInput = {
      scope: 'design-system' as const,
      targetUrns: [],
      category: 'general-defect' as const,
      problem: 'Runtime incompatibility',
      hypothesis: 'Requires both Node 22 and React 19',
      attempt: 'Ran SSR hydration suite',
      diff: '+ useId()',
      failedCheck: 'ssr-hydration',
      cause: 'Older runtime mismatch',
    };

    const andOnly = store.recordFailure({
      ...baseInput,
      retryCondition: 'node is 22 and react is 19',
      environmentContext: { node: '20', react: '18' },
    });

    const andOrCombo = store.recordFailure({
      ...baseInput,
      retryCondition: 'node is 22 and react is 19 or safari is 18',
      environmentContext: { node: '20', react: '18', safari: '16' },
    });

    // 1. Only one side of AND matches (node=22, react=18) -> BOTH records MUST remain blocked
    const partialAnd = store.evaluateRetryConditions({ node: '22', react: '18', safari: '16' });
    expect(partialAnd.newlyEligible).toHaveLength(0);
    expect(partialAnd.stillBlocked.map((r) => r.id).sort()).toEqual(
      [andOnly.id, andOrCombo.id].sort(),
    );

    // 2. Omitting the second AND key (react missing) -> BOTH records MUST remain blocked
    const missingKeyAnd = store.evaluateRetryConditions({ node: '22', safari: '16' });
    expect(missingKeyAnd.newlyEligible).toHaveLength(0);
    expect(missingKeyAnd.stillBlocked.map((r) => r.id).sort()).toEqual(
      [andOnly.id, andOrCombo.id].sort(),
    );

    // 3. Changing react to a non-matching value (17 instead of 19) -> BOTH remain blocked
    const wrongValueAnd = store.evaluateRetryConditions({ node: '22', react: '17', safari: '16' });
    expect(wrongValueAnd.newlyEligible).toHaveLength(0);

    // 4. Satisfying the second OR branch (safari=18) unlocks ONLY andOrCombo (NOT andOnly!)
    const orBranchHit = store.evaluateRetryConditions({ node: '20', react: '18', safari: '18' });
    expect(orBranchHit.newlyEligible.map((e) => e.record.id)).toEqual([andOrCombo.id]);
    expect(orBranchHit.stillBlocked.map((r) => r.id)).toEqual([andOnly.id]);

    // 5. Satisfying ALL AND clauses (node=22 AND react=19) unlocks andOnly
    const fullAndHit = store.evaluateRetryConditions({ node: '22', react: '19' });
    expect(fullAndHit.newlyEligible.map((e) => e.record.id)).toEqual([andOnly.id]);
    expect(fullAndHit.stillBlocked).toHaveLength(0);
  });

  it('M1 regression: preserves semver dots, evaluates parenthesized AND/OR precedence, and blocks missing referenced keys', () => {
    const store = new FailureStore();
    const baseInput = {
      scope: 'design-system' as const,
      targetUrns: [],
      category: 'general-defect' as const,
      problem: 'Cross-runtime regression',
      hypothesis: 'Requires specific runtime matrix',
      attempt: 'Ran compatibility suite',
      diff: '+ runtime guard',
      failedCheck: 'compat-matrix',
      cause: 'Unsupported runtime combination',
    };

    const missingKeyRecord = store.recordFailure({
      ...baseInput,
      retryCondition: 'react=19 AND browser=webkit',
      environmentContext: { react: '18' },
    });

    const semverRecord = store.recordFailure({
      ...baseInput,
      retryCondition: 'react=19.0.0',
      environmentContext: { react: '18.3.1' },
    });

    const groupedRecord = store.recordFailure({
      ...baseInput,
      retryCondition: '(react=19 or vue=4) and node=22',
      environmentContext: { react: '18', node: '20' },
    });

    // 1. browser=webkit missing from currentEnvironment -> missingKeyRecord stays blocked;
    //    node=20 fails groupedRecord even though react=19 matches inside the parens;
    //    react=19 does NOT match semver 19.0.0.
    const eval1 = store.evaluateRetryConditions({ react: '19', node: '20' });
    expect(eval1.newlyEligible).toHaveLength(0);
    expect(eval1.stillBlocked.map((r) => r.id).sort()).toEqual(
      [missingKeyRecord.id, semverRecord.id, groupedRecord.id].sort(),
    );

    // 2. Providing node=22 satisfies (react=19 or vue=4) and node=22 only
    const eval2 = store.evaluateRetryConditions({ react: '19', node: '22' });
    expect(eval2.newlyEligible.map((e) => e.record.id)).toEqual([groupedRecord.id]);
    expect(eval2.stillBlocked.map((r) => r.id).sort()).toEqual(
      [missingKeyRecord.id, semverRecord.id].sort(),
    );

    // 3. Providing exact semver react=19.0.0 satisfies semverRecord
    const eval3 = store.evaluateRetryConditions({ react: '19.0.0' });
    expect(eval3.newlyEligible.map((e) => e.record.id)).toEqual([semverRecord.id]);
    expect(eval3.stillBlocked.map((r) => r.id)).toEqual([missingKeyRecord.id]);

    // 4. Providing both react=19 and browser=webkit unlocks missingKeyRecord
    const eval4 = store.evaluateRetryConditions({ react: '19', browser: 'webkit' });
    expect(eval4.newlyEligible.map((e) => e.record.id)).toEqual([missingKeyRecord.id]);
    expect(eval4.stillBlocked).toHaveLength(0);
  });

  it('enforces requireApprovalForBreaking and persists selective upstream adoption across resolveEffectiveSpec calls', () => {
    const baseV1: DesignSystemSpec = {
      id: 'core-ds',
      name: 'Core DS',
      version: '1.0.0',
      principles: ['Accessible'],
      tokens: [
        {
          id: 'color.primary',
          name: 'Primary',
          category: 'color',
          tier: 'semantic',
          value: '#0055ff',
        },
        {
          id: 'color.accent',
          name: 'Accent',
          category: 'color',
          tier: 'semantic',
          value: '#00aa88',
        },
        {
          id: 'radius.button',
          name: 'Button Radius',
          category: 'radius',
          tier: 'component',
          value: '8px',
        },
      ],
      components: [
        {
          id: 'button',
          name: 'Button',
          category: 'component',
          description: 'Core button',
          props: [
            { name: 'variant', type: 'string' },
            { name: 'size', type: 'string' },
          ],
          variants: [{ name: 'variant', values: ['primary', 'secondary', 'ghost'] }],
          states: [{ name: 'hover' }, { name: 'disabled' }],
          tokenRefs: ['color.primary', 'radius.button'],
        },
      ],
      decisions: [],
    };

    const baseV2: DesignSystemSpec = {
      ...baseV1,
      version: '2.0.0',
      tokens: [
        {
          id: 'color.primary',
          name: 'Primary',
          category: 'color',
          tier: 'semantic',
          value: '#0033cc',
        },
        // color.accent REMOVED (breaking because localComponents references it!)
        {
          id: 'radius.button',
          name: 'Button Radius',
          category: 'radius',
          tier: 'component',
          value: '14px',
        },
        {
          id: 'spacing.xl',
          name: 'XL Spacing',
          category: 'spacing',
          tier: 'primitive',
          value: '32px',
        },
        {
          id: 'spacing.xxl',
          name: 'XXL Spacing',
          category: 'spacing',
          tier: 'primitive',
          value: '48px',
        },
      ],
      components: [
        {
          ...baseV1.components[0]!,
          // Breaking signature update: removed `size` prop & removed `ghost` variant value
          props: [{ name: 'variant', type: 'string' }],
          variants: [{ name: 'variant', values: ['primary', 'secondary'] }],
        },
      ],
    };

    const child = createInheritedSystem(baseV1, {
      id: 'app-ds',
      name: 'App DS',
      version: '1.0.0',
      tokenOverrides: {
        'color.primary': { value: '#ff3366' },
      },
      localComponents: [
        {
          id: 'promo-chip',
          name: 'PromoChip',
          category: 'domain',
          description: 'Uses color.accent',
          props: [],
          variants: [],
          states: [],
          tokenRefs: ['color.accent'],
        },
      ],
    });

    const plan = planUpstreamUpdate(baseV1, baseV2, child);
    expect(plan.breakingChanges.map((c) => c.path).sort()).toEqual([
      'components.button',
      'tokens.color.accent',
    ]);

    // 1. Without approval, breaking changes are BLOCKED even if included
    const blocked = applySelectiveUpdate(baseV1, baseV2, child, {
      includePaths: ['tokens.color.accent', 'components.button', 'tokens.spacing.xl'],
      advancePinnedVersion: false,
    });
    expect(blocked.blockedBreaking.map((c) => c.path).sort()).toEqual([
      'components.button',
      'tokens.color.accent',
    ]);
    expect(blocked.pendingApprovalPaths).toEqual(['components.button', 'tokens.color.accent']);
    expect(blocked.appliedPaths).toEqual(['tokens.spacing.xl']);
    expect(blocked.effectiveSpec.tokens.find((t) => t.id === 'color.accent')).toBeDefined();
    expect(
      blocked.effectiveSpec.components.find((c) => c.id === 'button')?.props.map((p) => p.name),
    ).toContain('size');

    // Persisted selective adoption with advancePinnedVersion: false survives future resolveEffectiveSpec(baseV1, updatedChild)
    const resolvedAgainstV1 = resolveEffectiveSpec(baseV1, blocked.updatedChild);
    expect(resolvedAgainstV1.tokens.find((t) => t.id === 'spacing.xl')?.value).toBe('32px');
    expect(resolvedAgainstV1.tokens.find((t) => t.id === 'radius.button')?.value).toBe('8px');
    expect(resolvedAgainstV1.tokens.find((t) => t.id === 'color.accent')?.value).toBe('#00aa88');

    // 2. Selective adoption with advancePinnedVersion: true keeps excluded changes pinned (NOT silently re-adopted!)
    const pinnedSelective = applySelectiveUpdate(baseV1, baseV2, child, {
      includePaths: ['tokens.spacing.xl'],
      excludePaths: ['tokens.radius.button', 'tokens.spacing.xxl'],
      advancePinnedVersion: true,
    });
    expect(pinnedSelective.updatedChild.policy.pinnedVersion).toBe('2.0.0');
    expect(pinnedSelective.updatedChild.adoptedUpstreamPaths).toContain('tokens.spacing.xl');
    expect(pinnedSelective.updatedChild.excludedUpstreamPaths).toEqual(
      expect.arrayContaining(['tokens.radius.button', 'tokens.spacing.xxl']),
    );

    const resolvedAgainstV2 = resolveEffectiveSpec(baseV2, pinnedSelective.updatedChild);
    expect(resolvedAgainstV2.tokens.find((t) => t.id === 'spacing.xl')?.value).toBe('32px');
    expect(resolvedAgainstV2.tokens.find((t) => t.id === 'radius.button')?.value).toBe('8px');
    expect(resolvedAgainstV2.tokens.find((t) => t.id === 'spacing.xxl')).toBeUndefined();
    expect(resolvedAgainstV2.tokens.find((t) => t.id === 'color.accent')?.value).toBe('#00aa88');

    // 3. Explicit per-path breaking approval unlocks only the approved breaking path
    const partialApproved = applySelectiveUpdate(baseV1, baseV2, child, {
      includePaths: ['tokens.color.accent', 'components.button'],
      approvedBreakingPaths: ['components.button'],
      advancePinnedVersion: false,
    });
    expect(partialApproved.appliedPaths).toEqual(['components.button']);
    expect(partialApproved.pendingApprovalPaths).toEqual(['tokens.color.accent']);
    expect(
      partialApproved.effectiveSpec.components
        .find((c) => c.id === 'button')
        ?.props.map((p) => p.name),
    ).toEqual(['variant']);

    // 4. Full approvalGranted: true unlocks all breaking changes
    const fullyApproved = applySelectiveUpdate(baseV1, baseV2, child, {
      includePaths: ['tokens.color.accent', 'components.button'],
      approvalGranted: true,
      advancePinnedVersion: false,
    });
    expect(fullyApproved.blockedBreaking).toEqual([]);
    expect(fullyApproved.pendingApprovalPaths).toEqual([]);
    expect(fullyApproved.appliedPaths).toEqual(['components.button', 'tokens.color.accent']);
    expect(fullyApproved.effectiveSpec.tokens.find((t) => t.id === 'color.accent')).toBeUndefined();
  });

  it('R5 M1 regression: evaluates real semver relational comparisons (>, >=, <, <=) and prefix group negation (not/unless/! (...))', () => {
    const store = new FailureStore();
    const baseInput = {
      scope: 'design-system' as const,
      targetUrns: [],
      category: 'general-defect' as const,
      problem: 'React compatibility regression',
      hypothesis: 'Requires specific semver range',
      attempt: 'Ran React compatibility verification',
      diff: '+ version guard',
      failedCheck: 'react-version-gate',
      cause: 'Version mismatch',
    };

    const gtRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'react > 18.2.0',
      environmentContext: { react: '18.2.0' },
    });
    const gteRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'react >= 19.0.0',
      environmentContext: { react: '18.3.0' },
    });
    const notGroupRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'not (react=18)',
      environmentContext: { react: '18' },
    });
    const unlessGroupRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'unless (react=18)',
      environmentContext: { react: '18' },
    });
    const bangGroupRec = store.recordFailure({
      ...baseInput,
      retryCondition: '!(react=18 or vue=3)',
      environmentContext: { react: '18', vue: '3' },
    });

    // Missing react key MUST NOT satisfy not/unless/(...) or relational comparisons
    const missingEnv = store.evaluateRetryConditions({ node: '22' });
    expect(missingEnv.newlyEligible).toHaveLength(0);

    // react=18 blocks not (react=18), unless (react=18), !(react=18 or vue=3), and relational >= / >
    const at18 = store.evaluateRetryConditions({ react: '18', vue: '4' });
    expect(at18.newlyEligible).toHaveLength(0);

    // react=18.2.0 MUST stay blocked for "react > 18.2.0" (and react >= 19.0.0), while unlocking not/unless (react=18)
    const at182 = store.evaluateRetryConditions({ react: '18.2.0', vue: '4' });
    expect(at182.newlyEligible.map((e) => e.record.id).sort()).toEqual(
      [notGroupRec.id, unlessGroupRec.id, bangGroupRec.id].sort(),
    );
    expect(at182.stillBlocked.map((r) => r.id).sort()).toEqual([gtRec.id, gteRec.id].sort());

    // react=18.3.0 satisfies "react > 18.2.0" while keeping "react >= 19.0.0" blocked
    const at183 = store.evaluateRetryConditions({ react: '18.3.0' });
    expect(at183.newlyEligible.map((e) => e.record.id)).toEqual([gtRec.id]);
    expect(at183.stillBlocked.map((r) => r.id)).toEqual([gteRec.id]);

    // react=19.1.0 satisfies "react >= 19.0.0"
    const at191 = store.evaluateRetryConditions({ react: '19.1.0' });
    expect(at191.newlyEligible.map((e) => e.record.id)).toEqual([gteRec.id]);
    expect(at191.stillBlocked).toHaveLength(0);

    // Numeric semver comparison (18.10.0 > 18.2.0) and <= / < operators
    const store2 = new FailureStore();
    const numericGt = store2.recordFailure({
      ...baseInput,
      retryCondition: 'react > 18.2.0 and node <= 22.10.0',
      environmentContext: { react: '18.2.0', node: '23.0.0' },
    });
    expect(
      store2.evaluateRetryConditions({ react: '18.10.0', node: '22.11.0' }).newlyEligible,
    ).toHaveLength(0);
    expect(
      store2
        .evaluateRetryConditions({ react: '18.10.0', node: '22.10.0' })
        .newlyEligible.map((e) => e.record.id),
    ).toEqual([numericGt.id]);
  });

  it('R6 M9 + L2 regression: evaluates full SemVer 2.0 equality/inequality/prerelease and && / || operators cleanly', () => {
    const store = new FailureStore();
    const baseInput = {
      scope: 'design-system' as const,
      targetUrns: [],
      category: 'general-defect' as const,
      problem: 'SemVer & boolean operator evaluation',
      hypothesis: 'SemVer 2.0 and &&/|| operators required',
      attempt: 'Ran check',
      diff: '+ semver',
      failedCheck: 'semver-gate',
      cause: 'Version mismatch',
    };

    const eqRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'react = 19.0',
      environmentContext: { react: '18.0.0' },
    });
    const neqRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'react != 18.0',
      environmentContext: { react: '18.0.0' },
    });
    const notGteRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'not (react >= 19)',
      environmentContext: { react: '19.0.0' },
    });
    const gteRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'react >= 19.0.0',
      environmentContext: { react: '18.0.0' },
    });
    const andOpRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'react >= 19 && node != 18',
      environmentContext: { react: '18', node: '18' },
    });
    const orOpRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'react >= 19 || node >= 22',
      environmentContext: { react: '18', node: '20' },
    });

    // 1. react != 18.0 MUST be false (blocked) for 18.0.0; react >= 19 && node != 18 MUST be false for { react: '18', node: '20' }
    const step1 = store.evaluateRetryConditions({ react: '18.0.0', node: '20' });
    expect(step1.newlyEligible.map((e) => e.record.id)).toEqual([notGteRec.id]);
    expect(step1.stillBlocked.map((r) => r.id)).toEqual(
      expect.arrayContaining([eqRec.id, neqRec.id, gteRec.id, andOpRec.id, orOpRec.id]),
    );

    // 2. Prerelease 20.0.0-beta.1 satisfies >= 19.0.0, so not (react >= 19) MUST remain blocked!
    const storePre = new FailureStore();
    const preNotGte = storePre.recordFailure({
      ...baseInput,
      retryCondition: 'not (react >= 19)',
      environmentContext: { react: '19.0.0' },
    });
    const preGte = storePre.recordFailure({
      ...baseInput,
      retryCondition: 'react >= 19.0.0',
      environmentContext: { react: '18.0.0' },
    });
    // 19.0.0-beta.1 < 19.0.0 per SemVer 2.0 §11.3
    expect(
      storePre
        .evaluateRetryConditions({ react: '19.0.0-beta.1' })
        .newlyEligible.map((e) => e.record.id),
    ).toEqual([preNotGte.id]);

    const storePre2 = new FailureStore();
    const preNotGte2 = storePre2.recordFailure({
      ...baseInput,
      retryCondition: 'not (react >= 19)',
      environmentContext: { react: '19.0.0' },
    });
    const preGte2 = storePre2.recordFailure({
      ...baseInput,
      retryCondition: 'react >= 19.0.0',
      environmentContext: { react: '18.0.0' },
    });
    const preEval = storePre2.evaluateRetryConditions({ react: '20.0.0-beta.1' });
    expect(preEval.newlyEligible.map((e) => e.record.id)).toEqual([preGte2.id]);
    expect(preEval.stillBlocked.map((r) => r.id)).toEqual([preNotGte2.id]);
    expect(preGte.id).toBeTruthy();

    // 3. react = 19.0 matches 19.0.0, react != 18.0 passes for 19.0.0, and && stays blocked when node=18.0.0
    const step2 = store.evaluateRetryConditions({ react: '19.0.0', node: '18.0.0' });
    expect(step2.newlyEligible.map((e) => e.record.id).sort()).toEqual(
      [eqRec.id, neqRec.id, gteRec.id, orOpRec.id].sort(),
    );
    expect(step2.stillBlocked.map((r) => r.id)).toEqual([andOpRec.id]);

    // 4. react >= 19 && node != 18 unlocks once react='19.0.0' and node='20'
    const step3 = store.evaluateRetryConditions({ react: '19.0.0', node: '20' });
    expect(step3.newlyEligible.map((e) => e.record.id)).toEqual([andOpRec.id]);

    // 5. || operator unlocks when only right side satisfies
    const storeOr = new FailureStore();
    const orOnly = storeOr.recordFailure({
      ...baseInput,
      retryCondition: 'react >= 19 || node >= 22',
      environmentContext: { react: '18', node: '20' },
    });
    expect(
      storeOr
        .evaluateRetryConditions({ react: '18', node: '22.0.0' })
        .newlyEligible.map((e) => e.record.id),
    ).toEqual([orOnly.id]);
  });

  it('M14 L3 regression: does not treat "not" inside hyphenated values or keys ("status = not-started", "do-not-track = 1") as boolean negation', () => {
    const store = new FailureStore();
    const baseInput = {
      scope: 'design-system' as const,
      targetUrns: ['urn:dss:demo:Component:Button:1.0.0' as const],
      category: 'general-quality-defect' as const,
      problem: 'Hyphenated value/key test',
      hypothesis: 'Ensure not inside hyphenated tokens is not parsed as NOT',
      attempt: 'Run check',
      diff: 'none',
      failedCheck: 'status-check',
      cause: 'Pending state',
    };

    const statusRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'status = not-started',
      environmentContext: { status: 'in-progress' },
    });
    const dntRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'do-not-track = 1',
      environmentContext: { 'do-not-track': '0' },
    });
    const negatedHyphenRec = store.recordFailure({
      ...baseInput,
      retryCondition: 'not (status = not-started)',
      environmentContext: { status: 'not-started' },
    });

    // Wrong values MUST NOT unlock status = not-started or do-not-track = 1,
    // while status = done DOES unlock not (status = not-started)
    const wrongEval = store.evaluateRetryConditions({ status: 'done', 'do-not-track': '0' });
    expect(wrongEval.newlyEligible.map((e) => e.record.id)).toEqual([negatedHyphenRec.id]);
    expect(wrongEval.stillBlocked.map((r) => r.id).sort()).toEqual(
      [statusRec.id, dntRec.id].sort(),
    );

    // Exact hyphenated values MUST unlock both records
    const matchEval = store.evaluateRetryConditions({ status: 'not-started', 'do-not-track': '1' });
    expect(matchEval.newlyEligible.map((e) => e.record.id).sort()).toEqual(
      [statusRec.id, dntRec.id].sort(),
    );
  });
});

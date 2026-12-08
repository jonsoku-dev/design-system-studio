import type { DesignSystemSpec } from '@dss/core-graph';
import {
  auditForViolations,
  CommonSpecDiscoveryIndex,
  canComposeFromExisting,
  createCommonSpecEnvelope,
  handleMissingComponent,
  runAiConsumerPipeline,
  searchExistingComponents,
} from '@dss/integrations';
import { describe, expect, it } from 'vitest';

function makeBeautySpec(): DesignSystemSpec {
  return {
    id: 'beauty-commerce',
    name: 'Beauty Commerce DS',
    version: '2.0.0',
    description: 'Editorial beauty e-commerce design system',
    dimensions: {
      purpose: 'commerce',
      style: 'editorial',
      platforms: ['web'],
    },
    principles: ['Reuse primitives before inventing new ones', 'Tokens only for color and spacing'],
    tokens: [
      {
        id: 'color.brand.primary',
        name: 'Primary',
        category: 'color',
        tier: 'semantic',
        value: '#C84B31',
      },
      {
        id: 'spacing.md',
        name: 'Spacing MD',
        category: 'spacing',
        tier: 'semantic',
        value: '16px',
      },
      { id: 'radius.md', name: 'Radius MD', category: 'radius', tier: 'semantic', value: '8px' },
    ],
    components: [
      {
        id: 'button',
        name: 'Button',
        category: 'component',
        description: 'Primary submit trigger and action button',
        props: [{ name: 'label', type: 'string', required: true }],
        variants: [{ name: 'tone', values: ['primary', 'secondary'], defaultValue: 'primary' }],
        states: [{ name: 'default' }],
        tokenRefs: ['color.brand.primary', 'radius.md'],
        accessibility: { role: 'button' },
      },
      {
        id: 'text-input',
        name: 'TextInput',
        category: 'component',
        description: 'Single-line form input field for email, password, and text entry',
        props: [{ name: 'name', type: 'string', required: true }],
        variants: [{ name: 'size', values: ['sm', 'md'], defaultValue: 'md' }],
        states: [{ name: 'default' }, { name: 'error' }],
        tokenRefs: ['spacing.md', 'radius.md'],
        accessibility: { role: 'textbox' },
      },
      {
        id: 'popover',
        name: 'Popover',
        category: 'primitive',
        description: 'Anchored floating overlay popover container',
        props: [{ name: 'open', type: 'boolean', defaultValue: false }],
        variants: [],
        states: [{ name: 'open' }],
        tokenRefs: ['radius.md'],
        accessibility: { role: 'dialog' },
      },
      {
        id: 'calendar',
        name: 'Calendar',
        category: 'component',
        description: 'Interactive date calendar grid selector',
        props: [{ name: 'selectedDate', type: 'string' }],
        variants: [],
        states: [{ name: 'default' }],
        tokenRefs: ['color.brand.primary'],
        accessibility: { role: 'grid' },
      },
    ],
    decisions: [],
  };
}

describe('7-Step AI Consumer Pipeline (Q26) & Missing Component C->D Flow (Q27)', () => {
  it('runs the full 7-step pipeline and catches raw styles, unknown tokens, and duplicate component creation', () => {
    const spec = makeBeautySpec();
    const index = new CommonSpecDiscoveryIndex();
    index.registerEnvelope(createCommonSpecEnvelope(spec));

    const result = runAiConsumerPipeline({
      index,
      discoveryQuery: { text: 'beauty', platform: 'web' },
      searchQuery: { intent: 'signup submit button' },
      compositionRequest: {
        screenOrFeatureName: 'SignupScreen',
        neededRoles: ['email text input', 'submit button'],
        requestedTokens: ['color.brand.primary', 'spacing.md'],
      },
      auditInput: {
        usedComponentIds: ['text-input', 'button'],
        usedTokenRefs: ['color.brand.primary', 'spacing.md'],
      },
      missingComponentRequest: {
        name: 'DateRangePicker',
        description: 'Select start and end dates in a floating panel',
        requiredCapabilities: ['text input field', 'floating popover', 'date calendar'],
        expectedReuseCount: 4,
        requestedBy: 'figma-flow-agent',
      },
    });

    expect(result.step1_discoveredSystems).toHaveLength(1);
    expect(result.selectedSystemId).toBe('beauty-commerce');
    expect(result.step2_principles?.principles).toHaveLength(2);
    expect(result.step3_existingComponents[0]?.component.id).toBe('button');
    expect(result.step4_5_compositionPlan?.reusedComponents).toHaveLength(2);
    expect(result.step4_5_compositionPlan?.missingRoles).toHaveLength(0);
    expect(result.step6_auditReport?.compliant).toBe(true);

    // Step C succeeds because TextInput + Popover + Calendar can compose DateRangePicker!
    expect(result.step7_missingComponentOutcome?.step).toBe('C_compose_existing');
    expect(result.step7_missingComponentOutcome?.resolution).toBe('compose_existing');
    expect(result.step7_missingComponentOutcome?.proposal).toBeNull();
  });

  it('flags duplicate component creation, hardcoded hex values, unknown tokens, and invalid variants in audit', () => {
    const spec = makeBeautySpec();
    const audit = auditForViolations(spec, {
      usedComponentIds: ['button', 'nonexistent-widget'],
      usedTokenRefs: ['color.brand.primary', 'color.magic.pink'],
      inlineRawStyles: { backgroundColor: '#FF00AA', padding: '13px' },
      proposedNewComponents: [
        { name: 'ActionButton', description: 'Primary submit trigger button', props: ['label'] },
      ],
      componentPropUsages: [{ componentId: 'button', props: {}, variants: { tone: 'neon' } }],
    });

    expect(audit.compliant).toBe(false);
    const codes = audit.violations.map((v) => v.code);
    expect(codes).toContain('UNKNOWN_COMPONENT');
    expect(codes).toContain('UNKNOWN_TOKEN');
    expect(codes).toContain('HARDCODED_RAW_VALUE');
    expect(codes).toContain('DUPLICATE_COMPONENT_CREATION');
    expect(codes).toContain('MISSING_REQUIRED_PROP');
    expect(codes).toContain('INVALID_VARIANT_VALUE');
  });

  it('falls through Q27 Step C -> D and distinguishes project-local one-off vs approval-gated shared-system candidate', () => {
    const spec = makeBeautySpec();

    const oneOffReq = {
      name: 'ARVirtualTryOnCanvas',
      description: 'WebGL lipstick shade camera preview',
      requiredCapabilities: ['webgl face mesh shader', 'camera stream overlay'],
      expectedReuseCount: 1,
      requestedBy: 'campaign-agent',
      proposedTokenRefs: ['radius.md'],
      accessibilityRole: 'img',
    };

    expect(canComposeFromExisting(spec, oneOffReq).canCompose).toBe(false);
    const localOutcome = handleMissingComponent(spec, oneOffReq);
    expect(localOutcome.step).toBe('D_propose_new_component');
    expect(localOutcome.resolution).toBe('project_local_one_off');
    expect(localOutcome.proposal.scope).toBe('project-local');
    expect(localOutcome.proposal.approvalRequired).toBe(false);
    expect(localOutcome.proposal.canEnterSharedSystem).toBe(false);

    const sharedReq = {
      name: 'InteractiveTimelineChart',
      description: 'Multi-series analytics chart across dashboards',
      requiredCapabilities: ['svg time-series canvas', 'interactive scrub tooltip'],
      expectedReuseCount: 5,
      crossProjectNeed: true,
      requestedBy: 'dashboard-agent',
      proposedTokenRefs: ['color.brand.primary', 'spacing.md'],
      accessibilityRole: 'figure',
    };

    // Without explicit approval grant -> pending and blocked from entering shared system
    const pendingOutcome = handleMissingComponent(spec, sharedReq);
    expect(pendingOutcome.step).toBe('D_propose_new_component');
    expect(pendingOutcome.resolution).toBe('shared_system_candidate');
    expect(pendingOutcome.proposal.scope).toBe('shared-system');
    expect(pendingOutcome.proposal.approvalRequired).toBe(true);
    expect(pendingOutcome.proposal.approvalStatus).toBe('pending');
    expect(pendingOutcome.proposal.canEnterSharedSystem).toBe(false);

    // With explicit approval grant -> cleared to enter shared system
    const approvedOutcome = handleMissingComponent(spec, sharedReq, {
      requireExplicitApprovalForShared: true,
      approvalGrant: {
        approved: true,
        approverId: 'design-director',
        approvedAt: '2026-12-06T13:00:00Z',
        rationale: 'Needed across 5 dashboards',
      },
    });
    expect(approvedOutcome.step).toBe('D_propose_new_component');
    expect(approvedOutcome.proposal.approvalStatus).toBe('approved');
    expect(approvedOutcome.proposal.canEnterSharedSystem).toBe(true);
  });

  it('handles ko/ja/en tokenization, word boundaries, and penalizes compound phrases matching generic Card', () => {
    const spec = makeBeautySpec();
    spec.components.push(
      {
        id: 'card',
        name: 'Card',
        category: 'component',
        description: 'Generic surface container card for grouping content',
        props: [{ name: 'elevated', type: 'boolean', defaultValue: false }],
        variants: [],
        states: [{ name: 'default' }],
        tokenRefs: ['radius.md'],
        accessibility: { role: 'region' },
      },
      {
        id: 'credit-card-form',
        name: 'CreditCardForm',
        category: 'pattern',
        description: 'Payment form for entering credit card number and expiry',
        props: [{ name: 'cardNumber', type: 'string', required: true }],
        variants: [],
        states: [{ name: 'default' }],
        tokenRefs: ['spacing.md'],
        accessibility: { role: 'form' },
      },
      {
        id: 'button-ko',
        name: '버튼',
        category: 'component',
        description: '기본 제출 액션 버튼 컴포넌트',
        props: [],
        variants: [],
        states: [{ name: 'default' }],
        tokenRefs: ['color.brand.primary'],
        accessibility: { role: 'button' },
      },
      {
        id: 'button-ja',
        name: 'ボタン',
        category: 'component',
        description: '送信アクション用のボタンコンポーネント',
        props: [],
        variants: [],
        states: [{ name: 'default' }],
        tokenRefs: ['color.brand.primary'],
        accessibility: { role: 'button' },
      },
      {
        id: 'card-ja',
        name: 'カード',
        category: 'component',
        description: '汎用コンテンツコンテナ',
        props: [],
        variants: [],
        states: [{ name: 'default' }],
        tokenRefs: ['radius.md'],
        accessibility: { role: 'region' },
      },
    );

    // Word boundary protection: "discard changes" must NOT match "Card"
    const discardMatches = searchExistingComponents(spec, { intent: 'discard changes' });
    expect(discardMatches.some((m) => m.component.id === 'card')).toBe(false);

    // Compound phrase "credit card form" matches CreditCardForm strongly and penalizes generic Card
    const ccMatches = searchExistingComponents(spec, { intent: 'credit card form' });
    expect(ccMatches[0]?.component.id).toBe('credit-card-form');
    expect(ccMatches.find((m) => m.component.id === 'card')).toBeUndefined();

    // Even when only generic Card exists, proposing CreditCardForm should not be flagged as duplicate of Card
    const onlyGenericCardSpec: DesignSystemSpec = {
      ...spec,
      components: spec.components.filter((c) => c.id !== 'credit-card-form'),
    };
    const ccOnGeneric = searchExistingComponents(onlyGenericCardSpec, {
      intent: 'credit card form',
    });
    expect(ccOnGeneric.find((m) => m.component.id === 'card')).toBeUndefined();

    // Exact intent "card" still strongly matches Card
    const exactCard = searchExistingComponents(spec, { intent: 'card' });
    expect(exactCard[0]?.component.id).toBe('card');
    expect(exactCard[0]!.score).toBeGreaterThan(0.7);

    // Korean tokenization (spaced & unspaced compound)
    const koSpaced = searchExistingComponents(spec, { intent: '제출 버튼' });
    expect(koSpaced[0]?.component.id).toBe('button-ko');
    const koUnspaced = searchExistingComponents(spec, { intent: '제출버튼' });
    expect(koUnspaced[0]?.component.id).toBe('button-ko');

    // Japanese script-boundary tokenization ("送信ボタン" -> 送信 + ボタン)
    const jaMatches = searchExistingComponents(spec, { intent: '送信ボタン' });
    expect(jaMatches[0]?.component.id).toBe('button-ja');

    // Japanese compound phrase "クレジットカードフォーム" penalized against generic "カード"
    const jaCompound = searchExistingComponents(spec, { intent: 'クレジットカードフォーム' });
    expect(jaCompound.find((m) => m.component.id === 'card-ja')).toBeUndefined();
  });
});

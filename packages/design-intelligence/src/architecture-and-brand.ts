import type { ComponentSpec } from '@dss/core-graph';
import { solveAccessibleColorPair } from './anti-slop.js';
import type { ComponentScale, DomainKind, ProjectBrief } from './types.js';
import { deterministicHash, escapeHtml, slugify } from './types.js';

export type ArchitectureLayerName =
  | 'foundations'
  | 'primitives'
  | 'components'
  | 'patterns'
  | 'domainComponents'
  | 'templates';

export interface PlannedArchitectureItem {
  id: string;
  name: string;
  layer: ArchitectureLayerName;
  description: string;
  priority: 'core' | 'recommended' | 'optional';
  anatomy: string[];
  states: string[];
  variants: string[];
  accessibilityRole?: string;
  keyboard?: string[];
  tokenRefs: string[];
}

export interface ComponentArchitecturePlan {
  scaleRequested: ComponentScale;
  scaleResolved: Exclude<ComponentScale, 'adaptive'>;
  domain: DomainKind;
  isUniversalLibrary: boolean;
  rationale: string;
  layers: {
    foundations: PlannedArchitectureItem[];
    primitives: PlannedArchitectureItem[];
    components: PlannedArchitectureItem[];
    patterns: PlannedArchitectureItem[];
    domainComponents: PlannedArchitectureItem[];
    templates: PlannedArchitectureItem[];
  };
  totalCount: number;
  toComponentSpecs: () => ComponentSpec[];
}

export interface BrandPalette {
  primary: string;
  primaryHover: string;
  onPrimary: string;
  secondary: string;
  accent: string;
  surface: string;
  surfaceElevated: string;
  surfaceSubtle: string;
  ink: string;
  inkMuted: string;
  border: string;
  darkSurface: string;
  darkSurfaceElevated: string;
  darkInk: string;
  darkInkMuted: string;
  darkBorder: string;
}

export interface BrandIdentity {
  source: 'user-supplied' | 'generated' | 'headless-omitted';
  omitted: boolean;
  omissionReason?: string;
  projectId: string;
  identityAnchorHash: string;
  name: string;
  slug: string;
  tagline: string;
  philosophy: string;
  story: string;
  designPrinciples: string[];
  palette: BrandPalette;
  logoSvg: string;
  symbolSvg: string;
  graphicStyle: {
    motif: string;
    geometry: 'sharp' | 'balanced' | 'organic' | 'architectural';
    contrastLevel: 'refined' | 'bold' | 'soft';
    texture: string;
  };
  iconStyle: {
    strokeWidth: number;
    cornerStyle: 'round' | 'miter';
    styleName: 'outline-crisp' | 'outline-soft' | 'duotone-minimal' | 'solid-geometric';
  };
  illustrationStyle: {
    approach: string;
    paletteUsage: string;
    lineTreatment: string;
  };
  motionIdentity: {
    character: 'calm-editorial' | 'crisp-functional' | 'springy-friendly' | 'kinetic-bold';
    summary: string;
  };
  uxWritingIdentity: {
    voice: string;
    toneAdjectives: string[];
    guidelines: string[];
  };
}

function item(
  layer: ArchitectureLayerName,
  name: string,
  description: string,
  opts?: Partial<Omit<PlannedArchitectureItem, 'id' | 'name' | 'layer' | 'description'>>,
): PlannedArchitectureItem {
  return {
    id: `${layer}:${slugify(name)}`,
    name,
    layer,
    description,
    priority: opts?.priority ?? 'core',
    anatomy: opts?.anatomy ?? ['root', 'content'],
    states: opts?.states ?? ['default', 'hover', 'focus', 'disabled'],
    variants: opts?.variants ?? ['primary', 'secondary', 'ghost'],
    accessibilityRole: opts?.accessibilityRole,
    keyboard: opts?.keyboard,
    tokenRefs: opts?.tokenRefs ?? [
      'color.surface.default',
      'color.ink.primary',
      'radius.md',
      'space.4',
    ],
  };
}

const FOUNDATIONS_POOL: PlannedArchitectureItem[] = [
  item(
    'foundations',
    'ColorSystem',
    'Primitive, semantic, light/dark, and status color tokens with WCAG contrast guarantees.',
    {
      tokenRefs: ['color.brand.primary', 'color.surface.default', 'color.ink.primary'],
    },
  ),
  item(
    'foundations',
    'TypographyScale',
    'Multi-script font families, optical size-adjust, fluid clamp scale, and tabular numerals.',
    {
      tokenRefs: ['typography.font.display', 'typography.font.body', 'typography.scale.body'],
    },
  ),
  item(
    'foundations',
    'SpacingAndGrid',
    '4px/8px spatial scale, responsive containers, and density multipliers.',
    {
      tokenRefs: ['space.1', 'space.4', 'space.8'],
    },
  ),
  item(
    'foundations',
    'RadiusAndBorders',
    'Component silhouette corner radii and border stroke scales.',
    {
      tokenRefs: ['radius.sm', 'radius.md', 'radius.lg', 'border.default'],
    },
  ),
  item(
    'foundations',
    'ElevationAndSurfaces',
    'Layered surface hierarchy, hairline dividers, and calibrated shadow tokens.',
    {
      tokenRefs: ['shadow.sm', 'shadow.md', 'color.surface.elevated'],
    },
  ),
  item(
    'foundations',
    'MotionTokens',
    'Duration, easing, spring physics, and prefers-reduced-motion tokens.',
    {
      tokenRefs: ['motion.duration.fast', 'motion.easing.standard'],
    },
  ),
  item(
    'foundations',
    'IconAndGraphicSystem',
    'Consistent SVG icon stroke grammar, illustrations, and patterns.',
    {
      priority: 'recommended',
      tokenRefs: ['color.brand.primary', 'color.ink.muted'],
    },
  ),
  item(
    'foundations',
    'UxWritingTokens',
    'Locale-aware voice, CTA verbs, currency formatting, and PII masking rules.',
    {
      priority: 'recommended',
      tokenRefs: ['typography.font.body'],
    },
  ),
];

const PRIMITIVES_POOL: PlannedArchitectureItem[] = [
  item(
    'primitives',
    'FocusRing',
    'Visible keyboard focus indicator meeting WCAG 2.2 focus appearance.',
    {
      accessibilityRole: 'presentation',
      keyboard: ['Tab', 'Shift+Tab'],
    },
  ),
  item('primitives', 'VisuallyHidden', 'Screen-reader-only text container for accessible labels.', {
    accessibilityRole: 'none',
  }),
  item(
    'primitives',
    'Portal',
    'Top-layer DOM mount for dialogs, sheets, popovers, and toasts.',
    {},
  ),
  item(
    'primitives',
    'DismissableLayer',
    'Escape key and outside-pointer dismissal handler for overlays.',
    {
      keyboard: ['Escape'],
    },
  ),
  item(
    'primitives',
    'RovingTabIndex',
    'Arrow-key navigation primitive for tabs, menus, and radio groups.',
    {
      keyboard: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'],
    },
  ),
  item('primitives', 'Slot', 'Polymorphic composition primitive for custom element delegation.', {
    priority: 'recommended',
  }),
  item(
    'primitives',
    'Pressable',
    'Unified pointer, keyboard, and touch target (>=44px) press handler.',
    {
      priority: 'recommended',
      keyboard: ['Enter', 'Space'],
    },
  ),
];

const CORE_COMPONENTS_POOL: PlannedArchitectureItem[] = [
  item(
    'components',
    'Button',
    'Primary action trigger with semantic emphasis, sizes, loading, and icon slots.',
    {
      anatomy: ['root', 'label', 'leadingIcon', 'trailingIcon', 'spinner'],
      states: ['default', 'hover', 'active', 'focus', 'disabled', 'loading'],
      variants: ['primary', 'secondary', 'outline', 'ghost', 'destructive'],
      accessibilityRole: 'button',
      keyboard: ['Enter', 'Space'],
      tokenRefs: [
        'color.brand.primary',
        'color.brand.onPrimary',
        'radius.md',
        'motion.duration.fast',
      ],
    },
  ),
  item(
    'components',
    'Input',
    'Accessible single-line text field with label, helper text, error state, and affixes.',
    {
      anatomy: ['root', 'label', 'control', 'prefix', 'suffix', 'helperText', 'errorText'],
      states: ['default', 'hover', 'focus', 'invalid', 'disabled', 'readonly'],
      variants: ['outlined', 'filled'],
      accessibilityRole: 'textbox',
      keyboard: ['Tab'],
      tokenRefs: ['color.surface.default', 'color.border.default', 'radius.sm'],
    },
  ),
  item(
    'components',
    'Card',
    'Structured content container with optional media header, body, and action footer.',
    {
      anatomy: ['root', 'media', 'header', 'body', 'footer'],
      states: ['default', 'hover', 'selected'],
      variants: ['elevated', 'outlined', 'subtle'],
      accessibilityRole: 'region',
      tokenRefs: ['color.surface.elevated', 'color.border.default', 'radius.lg', 'shadow.sm'],
    },
  ),
  item('components', 'Badge', 'Compact semantic status or category indicator.', {
    anatomy: ['root', 'dot', 'label'],
    states: ['default'],
    variants: ['neutral', 'brand', 'success', 'warning', 'danger'],
    accessibilityRole: 'status',
  }),
  item(
    'components',
    'Dialog',
    'Modal dialog with focus trap, backdrop, and accessible title/description wiring.',
    {
      anatomy: ['backdrop', 'panel', 'header', 'title', 'body', 'footer', 'closeButton'],
      states: ['closed', 'open'],
      variants: ['standard', 'alert', 'sheet'],
      accessibilityRole: 'dialog',
      keyboard: ['Escape', 'Tab'],
    },
  ),
  item(
    'components',
    'Tabs',
    'Segmented view switcher supporting horizontal and vertical keyboard navigation.',
    {
      anatomy: ['root', 'list', 'trigger', 'indicator', 'panel'],
      states: ['inactive', 'active', 'focus', 'disabled'],
      variants: ['underline', 'pill', 'enclosed'],
      accessibilityRole: 'tablist',
      keyboard: ['ArrowLeft', 'ArrowRight', 'Home', 'End'],
    },
  ),
  item(
    'components',
    'Select',
    'Dropdown option picker with keyboard filtering and clear selection indicator.',
    {
      anatomy: ['trigger', 'value', 'popover', 'option', 'checkIcon'],
      states: ['closed', 'open', 'focus', 'invalid', 'disabled'],
      variants: ['outlined', 'subtle'],
      accessibilityRole: 'combobox',
      keyboard: ['Enter', 'Space', 'ArrowDown', 'ArrowUp', 'Escape'],
    },
  ),
  item(
    'components',
    'Checkbox',
    'Binary or indeterminate selection control with accessible label binding.',
    {
      anatomy: ['root', 'box', 'indicator', 'label'],
      states: ['unchecked', 'checked', 'indeterminate', 'focus', 'disabled'],
      variants: ['default', 'card'],
      accessibilityRole: 'checkbox',
      keyboard: ['Space'],
    },
  ),
  item('components', 'Switch', 'Immediate boolean toggle with spring thumb transition.', {
    anatomy: ['track', 'thumb', 'label'],
    states: ['off', 'on', 'focus', 'disabled'],
    variants: ['default', 'compact'],
    accessibilityRole: 'switch',
    keyboard: ['Space', 'Enter'],
  }),
  item(
    'components',
    'Toast',
    'Non-blocking transient notification with live region announcement.',
    {
      anatomy: ['viewport', 'root', 'icon', 'title', 'description', 'action', 'dismiss'],
      states: ['entering', 'visible', 'exiting'],
      variants: ['info', 'success', 'warning', 'error'],
      accessibilityRole: 'status',
      keyboard: ['Escape'],
    },
  ),
  item('components', 'Avatar', 'User or entity identity image with monogram fallback.', {
    priority: 'recommended',
    anatomy: ['root', 'image', 'fallback', 'statusDot'],
    variants: ['circle', 'rounded'],
  }),
  item('components', 'Tooltip', 'Contextual micro-hint triggered on hover or keyboard focus.', {
    priority: 'recommended',
    accessibilityRole: 'tooltip',
    keyboard: ['Escape'],
  }),
  item('components', 'Accordion', 'Progressive disclosure list for FAQs and grouped details.', {
    priority: 'recommended',
    accessibilityRole: 'region',
    keyboard: ['Enter', 'Space', 'ArrowDown', 'ArrowUp'],
  }),
  item(
    'components',
    'Drawer',
    'Slide-over or bottom-sheet panel tailored for mobile and contextual tasks.',
    {
      priority: 'recommended',
      accessibilityRole: 'dialog',
      keyboard: ['Escape'],
    },
  ),
  item(
    'components',
    'Table',
    'Structured data table with tabular numerals, sort controls, and row selection.',
    {
      priority: 'recommended',
      accessibilityRole: 'table',
    },
  ),
  item(
    'components',
    'Pagination',
    'Multi-page navigation control with accessible current-page indication.',
    {
      priority: 'optional',
      accessibilityRole: 'navigation',
    },
  ),
  item('components', 'Breadcrumb', 'Hierarchical location trail.', {
    priority: 'optional',
    accessibilityRole: 'navigation',
  }),
  item('components', 'ProgressBar', 'Determinate and indeterminate progress feedback bar.', {
    priority: 'optional',
    accessibilityRole: 'progressbar',
  }),
  item(
    'components',
    'Skeleton',
    'Layout-preserving loading placeholder with reduced-motion fallback.',
    {
      priority: 'optional',
    },
  ),
  item('components', 'DropdownMenu', 'Action menu with keyboard navigation and sub-menu support.', {
    priority: 'optional',
    accessibilityRole: 'menu',
    keyboard: ['ArrowDown', 'ArrowUp', 'Enter', 'Escape'],
  }),
  item(
    'components',
    'DatePicker',
    'Locale-aware calendar date picker with keyboard grid navigation.',
    {
      priority: 'optional',
      accessibilityRole: 'dialog',
    },
  ),
  item('components', 'Slider', 'Continuous or stepped range selection input.', {
    priority: 'optional',
    accessibilityRole: 'slider',
    keyboard: ['ArrowLeft', 'ArrowRight', 'Home', 'End'],
  }),
  item(
    'components',
    'Alert',
    'Inline status banner for persistent warnings, errors, and confirmations.',
    {
      priority: 'recommended',
      accessibilityRole: 'alert',
    },
  ),
  item(
    'components',
    'Popover',
    'Anchored floating content surface with arrow and collision flipping.',
    {
      priority: 'optional',
      accessibilityRole: 'dialog',
    },
  ),
];

const PATTERNS_POOL: PlannedArchitectureItem[] = [
  item(
    'patterns',
    'SearchPattern',
    'Instant search bar with recent queries, suggestions, and keyboard shortcuts.',
    {
      accessibilityRole: 'search',
    },
  ),
  item(
    'patterns',
    'AuthenticationFlow',
    'Sign-in, verification code, and error recovery form flow.',
    {},
  ),
  item(
    'patterns',
    'FilterAndSortBar',
    'Faceted filtering, active filter chips, and clear-all affordance.',
    {},
  ),
  item(
    'patterns',
    'EmptyStatePattern',
    'Brand illustration, calm explanation, and single next-step action.',
    {},
  ),
  item(
    'patterns',
    'ConfirmationFlow',
    'Destructive or high-stakes action confirmation with clear impact summary.',
    {},
  ),
  item(
    'patterns',
    'SettingsFormPattern',
    'Grouped preference sections with unsaved changes feedback.',
    {
      priority: 'recommended',
    },
  ),
  item(
    'patterns',
    'InlineValidationPattern',
    'Accessible field validation linking aria-describedby to actionable fixes.',
    {
      priority: 'recommended',
    },
  ),
  item(
    'patterns',
    'NotificationCenter',
    'Filterable activity feed with read/unread state management.',
    {
      priority: 'optional',
    },
  ),
];

const DOMAIN_COMPONENTS_MAP: Record<string, PlannedArchitectureItem[]> = {
  fintech: [
    item(
      'domainComponents',
      'AmountInput',
      'Currency-formatted numeric input with tabular alignment and quick increment chips.',
      {
        anatomy: ['root', 'currencySymbol', 'input', 'quickAmounts', 'balanceHint'],
        accessibilityRole: 'textbox',
        tokenRefs: ['typography.numeric', 'color.brand.primary', 'space.4'],
      },
    ),
    item(
      'domainComponents',
      'AccountSelector',
      'Bank/account picker showing masked account number and available balance.',
      {
        accessibilityRole: 'listbox',
      },
    ),
    item(
      'domainComponents',
      'TransactionList',
      'Grouped chronological ledger rows with tabular signed amounts and category badges.',
      {
        accessibilityRole: 'list',
      },
    ),
    item(
      'domainComponents',
      'BalanceCard',
      'Primary asset overview with privacy mask toggle and delta indicator.',
      {
        accessibilityRole: 'region',
      },
    ),
    item(
      'domainComponents',
      'TransferConfirmation',
      'High-trust transfer summary sheet verifying recipient, fee, and security notice.',
      {
        accessibilityRole: 'dialog',
      },
    ),
    item(
      'domainComponents',
      'NumericKeypad',
      'Ergonomic thumb-zone numeric keypad for mobile PIN and amount entry.',
      {
        priority: 'recommended',
      },
    ),
    item(
      'domainComponents',
      'FinancialChart',
      'Accessible sparkline and time-series portfolio chart with tabular tooltip.',
      {
        priority: 'recommended',
      },
    ),
    item(
      'domainComponents',
      'SecurityNotice',
      'Inline fraud/verification reassurance banner with calm visual authority.',
      {
        accessibilityRole: 'note',
      },
    ),
  ],
  'beauty-commerce': [
    item(
      'domainComponents',
      'ShadeSwatch',
      'Color/finish swatch selector with accessible shade name, undertone label, and stock indicator.',
      {
        anatomy: ['group', 'swatchButton', 'pigmentDot', 'finishSheen', 'selectedRing', 'label'],
        accessibilityRole: 'radiogroup',
        keyboard: ['ArrowLeft', 'ArrowRight', 'Space'],
      },
    ),
    item(
      'domainComponents',
      'ProductGallery',
      'Editorial high-ratio product image viewer with texture zoom and thumbnail rail.',
      {
        accessibilityRole: 'region',
      },
    ),
    item(
      'domainComponents',
      'ReviewBreakdown',
      'Rating distribution and skin-type/undertone filtered customer review summary.',
      {
        accessibilityRole: 'region',
      },
    ),
    item(
      'domainComponents',
      'RoutineStepCard',
      'Skincare or makeup routine step card linking regimen order to product quick-add.',
      {
        priority: 'recommended',
      },
    ),
    item(
      'domainComponents',
      'IngredientBadge',
      'Transparent key-ingredient and dermatology claim indicator.',
      {
        priority: 'recommended',
      },
    ),
    item(
      'domainComponents',
      'QuickBuyBar',
      'Sticky mobile/desktop purchase bar with tax-included price, shade summary, and CTA.',
      {
        accessibilityRole: 'region',
      },
    ),
  ],
  commerce: [
    item(
      'domainComponents',
      'ProductCard',
      'High-clarity merchandising card with aspect-locked media, price, rating, and wishlist toggle.',
    ),
    item(
      'domainComponents',
      'PriceSummary',
      'Tax-aware pricing breakdown with discount, shipping, and tabular total.',
    ),
    item(
      'domainComponents',
      'CartDrawer',
      'Slide-over bag summary with quantity steppers and free-shipping progress.',
    ),
    item(
      'domainComponents',
      'ReviewSummary',
      'Verified buyer rating breakdown and photo review strip.',
    ),
    item(
      'domainComponents',
      'VariantSelector',
      'Size/color option matrix with out-of-stock indication.',
    ),
  ],
  game: [
    item(
      'domainComponents',
      'ItemSlot',
      'Framed inventory slot with rarity border, stack count, and tooltip preview.',
      {
        variants: ['common', 'rare', 'epic', 'legendary'],
      },
    ),
    item(
      'domainComponents',
      'InventoryGrid',
      'Keyboard/gamepad navigable grid of item slots with filter tabs.',
      {
        accessibilityRole: 'grid',
      },
    ),
    item(
      'domainComponents',
      'QuestProgress',
      'Active objective tracker with milestone bar and reward preview.',
    ),
    item(
      'domainComponents',
      'CurrencyDisplay',
      'Multi-currency HUD ticker with tabular animated count transitions.',
    ),
    item(
      'domainComponents',
      'RewardCard',
      'Celebratory item/reward reveal card with reduced-motion safe flourish.',
    ),
    item(
      'domainComponents',
      'CharacterStatus',
      'HP/MP/XP stat bars and buff/debuff indicator strip.',
    ),
  ],
  'b2b-saas': [
    item(
      'domainComponents',
      'DataGrid',
      'High-density sortable, filterable, virtualizable enterprise table.',
    ),
    item(
      'domainComponents',
      'CommandPalette',
      'Cmd+K keyboard launcher for actions, records, and navigation.',
    ),
    item(
      'domainComponents',
      'MetricKpiCard',
      'Tabular KPI display with period comparison delta and sparkline.',
    ),
    item(
      'domainComponents',
      'AuditTimeline',
      'Chronological system event trail with actor and diff metadata.',
    ),
    item('domainComponents', 'RolePermissionMatrix', 'Structured RBAC permission toggle grid.'),
  ],
  hospitality: [
    item(
      'domainComponents',
      'DateRangeStayPicker',
      'Check-in/check-out calendar showing nightly rates and minimum stays.',
    ),
    item(
      'domainComponents',
      'RoomRateCard',
      'Room gallery, occupancy specs, cancellation policy, and total stay price.',
    ),
    item(
      'domainComponents',
      'AmenityMatrix',
      'Categorized property amenity checklist with accessible icons.',
    ),
    item(
      'domainComponents',
      'BookingSummaryBar',
      'Sticky reservation breakdown with guest count, taxes, and confirm CTA.',
    ),
  ],
};

const TEMPLATES_MAP: Record<string, PlannedArchitectureItem[]> = {
  fintech: [
    item(
      'templates',
      'AccountOverviewScreen',
      'Home balance summary, quick actions, and recent transaction ledger.',
    ),
    item(
      'templates',
      'TransferFlowScreen',
      'Step-by-step recipient selection, amount entry, and confirmation flow.',
    ),
    item(
      'templates',
      'AssetDetailScreen',
      'Holdings performance chart, breakdown metrics, and order action bar.',
    ),
  ],
  'beauty-commerce': [
    item(
      'templates',
      'EditorialHomeTemplate',
      'Hero editorial feature, curated collections, and bestseller product grid.',
    ),
    item(
      'templates',
      'ProductDetailTemplate',
      'Gallery, shade swatch selector, tax-included price, ingredients, and review breakdown.',
    ),
    item(
      'templates',
      'CheckoutTemplate',
      'Bag summary, delivery options, and calm transparent payment confirmation.',
    ),
  ],
  game: [
    item(
      'templates',
      'InventoryManagementTemplate',
      'Equipment paperdoll, filterable inventory grid, and item comparison inspector.',
    ),
    item(
      'templates',
      'QuestJournalTemplate',
      'Active quests list, objective progress panel, and reward claim view.',
    ),
  ],
  'b2b-saas': [
    item(
      'templates',
      'AnalyticsDashboardTemplate',
      'KPI strip, filter bar, primary visualization, and dense activity table.',
    ),
    item(
      'templates',
      'ResourceDetailTemplate',
      'Entity header, tabbed inspector, audit timeline, and action bar.',
    ),
    item(
      'templates',
      'SettingsWorkspaceTemplate',
      'Sidebar navigation with team roles, API keys, and billing forms.',
    ),
  ],
  universal: [
    item(
      'templates',
      'AppShellTemplate',
      'Responsive header, sidebar navigation, main workspace, and mobile drawer.',
    ),
    item(
      'templates',
      'FormWorkflowTemplate',
      'Multi-section accessible form with inline validation and sticky footer actions.',
    ),
    item(
      'templates',
      'CollectionCatalogTemplate',
      'Search, faceted filters, responsive card/table switcher, and pagination.',
    ),
  ],
};

function resolveAdaptiveScale(brief: ProjectBrief): Exclude<ComponentScale, 'adaptive'> {
  if (brief.domain === 'universal' || brief.dimensions?.purpose === 'universal') {
    return 'professional';
  }
  const constraints = brief.constraints ?? [];
  if (constraints.some((c) => /enterprise|multi-brand|large/i.test(c))) {
    return 'enterprise';
  }
  if (
    brief.domain === 'fintech' ||
    brief.domain === 'b2b-saas' ||
    brief.domain === 'beauty-commerce' ||
    brief.domain === 'game'
  ) {
    return 'standard';
  }
  return 'starter';
}

export function planComponentArchitecture(
  brief: ProjectBrief,
  scale: ComponentScale = 'adaptive',
): ComponentArchitecturePlan {
  const isUniversalLibrary =
    brief.domain === 'universal' || brief.dimensions?.purpose === 'universal';
  const scaleResolved: Exclude<ComponentScale, 'adaptive'> =
    scale === 'adaptive' ? resolveAdaptiveScale(brief) : scale;

  const limits: Record<
    Exclude<ComponentScale, 'adaptive'>,
    {
      foundations: number;
      primitives: number;
      components: number;
      patterns: number;
      domain: number;
      templates: number;
    }
  > = {
    starter: { foundations: 6, primitives: 4, components: 8, patterns: 3, domain: 3, templates: 2 },
    standard: {
      foundations: 8,
      primitives: 6,
      components: 14,
      patterns: 5,
      domain: 6,
      templates: 3,
    },
    professional: {
      foundations: 8,
      primitives: 7,
      components: 20,
      patterns: 7,
      domain: 8,
      templates: 3,
    },
    enterprise: {
      foundations: 8,
      primitives: 7,
      components: 24,
      patterns: 8,
      domain: 8,
      templates: 3,
    },
  };

  const cap = limits[scaleResolved];
  const foundations = FOUNDATIONS_POOL.slice(0, cap.foundations);
  const primitives = PRIMITIVES_POOL.slice(0, cap.primitives);
  const components = isUniversalLibrary
    ? CORE_COMPONENTS_POOL.slice(0, Math.min(CORE_COMPONENTS_POOL.length, cap.components + 6))
    : CORE_COMPONENTS_POOL.slice(0, cap.components);
  const patterns = PATTERNS_POOL.slice(0, cap.patterns);

  const rawDomainComponents = isUniversalLibrary
    ? []
    : (DOMAIN_COMPONENTS_MAP[brief.domain] ?? DOMAIN_COMPONENTS_MAP['commerce'] ?? []);
  const domainComponents = rawDomainComponents.slice(0, cap.domain);

  const rawTemplates = TEMPLATES_MAP[brief.domain] ?? TEMPLATES_MAP['universal']!;
  const templates = rawTemplates.slice(0, cap.templates);

  const totalCount =
    foundations.length +
    primitives.length +
    components.length +
    patterns.length +
    domainComponents.length +
    templates.length;

  const rationale = isUniversalLibrary
    ? `Universal library mode (${scaleResolved}): prioritized broad, complete general-purpose component and primitive coverage (${components.length} components, ${primitives.length} primitives) without forcing domain-specific clutter.`
    : `Service-driven ${scaleResolved} architecture for "${brief.domain}": derived ${domainComponents.length} domain-specific components and ${templates.length} templates from core user flows while keeping ${components.length} reusable base components lean and purposeful.`;

  const layers = {
    foundations,
    primitives,
    components,
    patterns,
    domainComponents,
    templates,
  };

  const toComponentSpecs = (): ComponentSpec[] => {
    const mapItem = (
      entry: PlannedArchitectureItem,
      category: ComponentSpec['category'],
    ): ComponentSpec => ({
      id: slugify(entry.name),
      name: entry.name,
      category,
      description: entry.description,
      anatomy: [...entry.anatomy],
      props: [
        {
          name: 'variant',
          type: entry.variants.map((v) => `'${v}'`).join(' | ') || 'string',
          defaultValue: entry.variants[0] ?? 'primary',
        },
        { name: 'size', type: "'sm' | 'md' | 'lg'", defaultValue: 'md' },
        { name: 'disabled', type: 'boolean', defaultValue: false },
        { name: 'className', type: 'string', required: false },
      ],
      variants: [
        {
          name: 'variant',
          values: entry.variants.length > 0 ? [...entry.variants] : ['default'],
          defaultValue: entry.variants[0] ?? 'default',
        },
        {
          name: 'size',
          values: ['sm', 'md', 'lg'],
          defaultValue: 'md',
        },
      ],
      states: entry.states.map((s) => ({
        name: s,
        description: `${entry.name} in ${s} state`,
      })),
      interactions: entry.keyboard
        ? [
            {
              trigger: 'keyboard',
              behavior: `Supports ${entry.keyboard.join(', ')}`,
              keyboard: [...entry.keyboard],
              motionToken: 'motion.duration.fast',
            },
          ]
        : [],
      tokenRefs: [...entry.tokenRefs],
      accessibility: {
        role: entry.accessibilityRole,
        keyboard: entry.keyboard ? [...entry.keyboard] : ['Tab'],
        ariaAttributes: ['aria-disabled', 'aria-label'],
        contrastRequirement: brief.accessibilityTarget ?? 'WCAG-AA',
      },
    });

    return [
      ...primitives.map((i) => mapItem(i, 'primitive')),
      ...components.map((i) => mapItem(i, 'component')),
      ...patterns.map((i) => mapItem(i, 'pattern')),
      ...domainComponents.map((i) => mapItem(i, 'domain')),
      ...templates.map((i) => mapItem(i, 'template')),
    ];
  };

  return {
    scaleRequested: scale,
    scaleResolved,
    domain: brief.domain,
    isUniversalLibrary,
    rationale,
    layers,
    totalCount,
    toComponentSpecs,
  };
}

const BRAND_NAME_PREFIXES: Record<string, readonly string[]> = {
  'beauty-commerce': ['Hana', 'Sora', 'Kinu', 'Tsuya', 'Lume', 'Velour', 'Aube', 'Mori'],
  fintech: ['Ledger', 'Kanso', 'Verity', 'Aegis', 'Clarity', 'Maru', 'Barrow', 'Strata'],
  game: ['Aether', 'Vanguard', 'Runic', 'Kuro', 'Chrono', 'Forge', 'Solaris', 'Bastion'],
  'b2b-saas': ['Vector', 'Lattice', 'Metric', 'Prism', 'Cadence', 'Relay', 'Helix', 'Cortex'],
  hospitality: ['Komorebi', 'Haven', 'Ryokan', 'Soraia', 'Atelier', 'Nook', 'Alba', 'Tide'],
  universal: ['Foundry', 'Atlas', 'Canvas', 'Plinth', 'Frame', 'Mono', 'Axis', 'Kite'],
};

const BRAND_NAME_SUFFIXES = [
  'UI',
  'System',
  'Design',
  'Studio',
  'Kit',
  'Form',
  'Craft',
  'Core',
] as const;

const DOMAIN_PALETTES: Record<string, BrandPalette[]> = {
  'beauty-commerce': [
    {
      primary: '#9A4A3B',
      primaryHover: '#7E3A2D',
      onPrimary: '#FFFFFF',
      secondary: '#2F2623',
      accent: '#C98A74',
      surface: '#FCF9F6',
      surfaceElevated: '#FFFFFF',
      surfaceSubtle: '#F4ECE6',
      ink: '#1E1917',
      inkMuted: '#635650',
      border: '#E5D8CE',
      darkSurface: '#181412',
      darkSurfaceElevated: '#231D1A',
      darkInk: '#F7F1EC',
      darkInkMuted: '#B8A89E',
      darkBorder: '#3B312C',
    },
    {
      primary: '#7A3E5C',
      primaryHover: '#612F48',
      onPrimary: '#FFFFFF',
      secondary: '#2B2429',
      accent: '#C87D9C',
      surface: '#FDFBFC',
      surfaceElevated: '#FFFFFF',
      surfaceSubtle: '#F5EEF2',
      ink: '#1C161A',
      inkMuted: '#5D5058',
      border: '#E6D9E0',
      darkSurface: '#171316',
      darkSurfaceElevated: '#221C20',
      darkInk: '#F6EFF3',
      darkInkMuted: '#B7A6B0',
      darkBorder: '#392F36',
    },
  ],
  fintech: [
    {
      primary: '#0B5D4E',
      primaryHover: '#08473C',
      onPrimary: '#FFFFFF',
      secondary: '#122620',
      accent: '#1F8A70',
      surface: '#F9FBFA',
      surfaceElevated: '#FFFFFF',
      surfaceSubtle: '#EDF3F1',
      ink: '#0F1C18',
      inkMuted: '#4A5D57',
      border: '#D5E1DD',
      darkSurface: '#0E1513',
      darkSurfaceElevated: '#16201D',
      darkInk: '#EFF6F3',
      darkInkMuted: '#9FB3AC',
      darkBorder: '#283833',
    },
    {
      primary: '#15467A',
      primaryHover: '#0F355E',
      onPrimary: '#FFFFFF',
      secondary: '#182433',
      accent: '#2D6DB5',
      surface: '#F8FAFC',
      surfaceElevated: '#FFFFFF',
      surfaceSubtle: '#ECF1F7',
      ink: '#0F1722',
      inkMuted: '#4B5A6B',
      border: '#D6E0EB',
      darkSurface: '#0D131B',
      darkSurfaceElevated: '#151E2B',
      darkInk: '#EEF4FA',
      darkInkMuted: '#9BAAC0',
      darkBorder: '#273548',
    },
  ],
  game: [
    {
      primary: '#C2591A',
      primaryHover: '#9E4511',
      onPrimary: '#FFFFFF',
      secondary: '#262335',
      accent: '#E29E2B',
      surface: '#14131C',
      surfaceElevated: '#1E1C29',
      surfaceSubtle: '#282538',
      ink: '#F6F4FA',
      inkMuted: '#B3AEC4',
      border: '#3C3752',
      darkSurface: '#0F0E15',
      darkSurfaceElevated: '#1A1824',
      darkInk: '#F9F7FD',
      darkInkMuted: '#B3AEC4',
      darkBorder: '#3C3752',
    },
  ],
  'b2b-saas': [
    {
      primary: '#1F4B6E',
      primaryHover: '#163854',
      onPrimary: '#FFFFFF',
      secondary: '#1B222C',
      accent: '#2D7D8C',
      surface: '#FAFBFC',
      surfaceElevated: '#FFFFFF',
      surfaceSubtle: '#F0F3F6',
      ink: '#111820',
      inkMuted: '#4E5B69',
      border: '#D8E0E8',
      darkSurface: '#101419',
      darkSurfaceElevated: '#181F27',
      darkInk: '#F0F4F8',
      darkInkMuted: '#9BA7B4',
      darkBorder: '#2B3541',
    },
  ],
  universal: [
    {
      primary: '#1E3A5F',
      primaryHover: '#152B47',
      onPrimary: '#FFFFFF',
      secondary: '#23272E',
      accent: '#3B7A75',
      surface: '#FAFAFA',
      surfaceElevated: '#FFFFFF',
      surfaceSubtle: '#F1F2F4',
      ink: '#14171A',
      inkMuted: '#535B64',
      border: '#DCE0E5',
      darkSurface: '#111317',
      darkSurfaceElevated: '#1A1D23',
      darkInk: '#F2F4F7',
      darkInkMuted: '#9FA7B2',
      darkBorder: '#2D323B',
    },
  ],
};

function calibrateAccessiblePalette(raw: BrandPalette): BrandPalette {
  const inkSolved = solveAccessibleColorPair({
    foreground: raw.ink,
    background: raw.surface,
    targetRatio: 4.5,
    preserve: 'background',
  });
  const inkMutedSolved = solveAccessibleColorPair({
    foreground: raw.inkMuted,
    background: raw.surface,
    targetRatio: 4.5,
    preserve: 'background',
  });
  const primaryOnSurface = solveAccessibleColorPair({
    foreground: raw.primary,
    background: raw.surface,
    targetRatio: 3.0,
    preserve: 'background',
  });
  const onPrimarySolved = solveAccessibleColorPair({
    foreground: raw.onPrimary,
    background: primaryOnSurface.foreground,
    targetRatio: 4.5,
    preserve: 'background',
  });
  const primaryHoverSolved = solveAccessibleColorPair({
    foreground: raw.primaryHover,
    background: raw.surface,
    targetRatio: 3.0,
    preserve: 'background',
  });
  const darkInkSolved = solveAccessibleColorPair({
    foreground: raw.darkInk,
    background: raw.darkSurface,
    targetRatio: 4.5,
    preserve: 'background',
  });
  const darkInkMutedSolved = solveAccessibleColorPair({
    foreground: raw.darkInkMuted,
    background: raw.darkSurface,
    targetRatio: 4.5,
    preserve: 'background',
  });

  return {
    ...raw,
    primary: primaryOnSurface.foreground,
    primaryHover: primaryHoverSolved.foreground,
    onPrimary: onPrimarySolved.foreground,
    ink: inkSolved.foreground,
    inkMuted: inkMutedSolved.foreground,
    darkInk: darkInkSolved.foreground,
    darkInkMuted: darkInkMutedSolved.foreground,
  };
}

function buildBrandSvgAssets(
  name: string,
  palette: BrandPalette,
  hash: number,
): { symbolSvg: string; logoSvg: string } {
  const variant = hash % 3;
  const markShape =
    variant === 0
      ? `<rect x="4" y="4" width="14" height="14" rx="2" fill="${palette.primary}"/><circle cx="23" cy="23" r="6" fill="${palette.accent}"/><path d="M18 11H26V15" stroke="${palette.ink}" stroke-width="2" stroke-linecap="round"/>`
      : variant === 1
        ? `<path d="M16 3L29 16L16 29L3 16Z" fill="none" stroke="${palette.primary}" stroke-width="2.5"/><circle cx="16" cy="16" r="5" fill="${palette.accent}"/>`
        : `<rect x="4" y="6" width="24" height="6" rx="3" fill="${palette.primary}"/><rect x="4" y="15" width="16" height="6" rx="3" fill="${palette.accent}"/><circle cx="25" cy="18" r="3" fill="${palette.secondary}"/>`;

  const symbolSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" role="img" aria-label="${escapeHtml(name)} symbol">${markShape}</svg>`;
  const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 36" width="220" height="36" role="img" aria-label="${escapeHtml(name)} logo"><g transform="translate(2, 2)">${markShape}</g><text x="44" y="24" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="700" letter-spacing="-0.02em" fill="${palette.ink}">${escapeHtml(name)}</text></svg>`;

  return { symbolSvg, logoSvg };
}

export function generateBrandIdentity(brief: ProjectBrief): BrandIdentity {
  const isHeadless =
    brief.dimensions?.style === 'headless' ||
    (brief.typePresetIds?.length === 1 && brief.typePresetIds[0] === 'headless');

  const anchorSeed = `${brief.projectId}:${brief.brandFamilyId ?? brief.domain}`;
  const hash = deterministicHash(anchorSeed);
  const identityAnchorHash = hash.toString(16).padStart(8, '0');

  const palettes = DOMAIN_PALETTES[brief.domain] ?? DOMAIN_PALETTES['universal']!;
  const basePalette = calibrateAccessiblePalette(palettes[hash % palettes.length]!);

  if (isHeadless) {
    const name = brief.name ?? `${slugify(brief.projectId)} Primitives`;
    const minimalSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" role="img" aria-label="${escapeHtml(name)}"><rect x="3" y="3" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
    return {
      source: 'headless-omitted',
      omitted: true,
      omissionReason:
        'Headless system style selected: omitted decorative brand ornamentation in favor of neutral functional primitives.',
      projectId: brief.projectId,
      identityAnchorHash,
      name,
      slug: slugify(name),
      tagline: 'Unstyled accessible primitives',
      philosophy:
        'Behavior, keyboard navigation, and ARIA correctness without imposing brand visuals.',
      story:
        'Intentionally unbranded primitive layer designed to be themed by downstream brand systems.',
      designPrinciples: [
        'Accessibility and keyboard ergonomics first',
        'Zero visual lock-in across host brands',
        'Composable slot-based anatomy',
      ],
      palette: { ...basePalette },
      logoSvg: minimalSvg,
      symbolSvg: minimalSvg,
      graphicStyle: {
        motif: 'none',
        geometry: 'architectural',
        contrastLevel: 'refined',
        texture: 'none',
      },
      iconStyle: {
        strokeWidth: 1.5,
        cornerStyle: 'miter',
        styleName: 'outline-crisp',
      },
      illustrationStyle: {
        approach: 'omitted-for-headless',
        paletteUsage: 'currentColor only',
        lineTreatment: 'none',
      },
      motionIdentity: {
        character: 'crisp-functional',
        summary: 'Minimal functional state transitions only; consumers own expressive motion.',
      },
      uxWritingIdentity: {
        voice: 'Neutral and technical',
        toneAdjectives: ['clear', 'minimal', 'unopinionated'],
        guidelines: ['Provide accessible default ARIA labels that consumers can localize.'],
      },
    };
  }

  if (brief.existingBrand) {
    const eb = brief.existingBrand;
    const palette: BrandPalette = calibrateAccessiblePalette({
      ...basePalette,
      primary: eb.primaryColor ?? basePalette.primary,
      secondary: eb.secondaryColor ?? basePalette.secondary,
      accent: eb.accentColor ?? basePalette.accent,
    });
    const generatedSvgs = buildBrandSvgAssets(eb.name, palette, hash);
    return {
      source: 'user-supplied',
      omitted: false,
      projectId: brief.projectId,
      identityAnchorHash,
      name: eb.name,
      slug: slugify(eb.name),
      tagline: eb.philosophy ?? `${eb.name} Design Language`,
      philosophy:
        eb.philosophy ??
        `Preserve and systematize ${eb.name}'s established visual and product identity.`,
      story:
        eb.story ??
        `Built directly around ${eb.name}'s existing brand assets to ensure faithful consistency across digital surfaces.`,
      designPrinciples:
        eb.principles && eb.principles.length > 0
          ? [...eb.principles]
          : [
              `Honor ${eb.name}'s established color and typographic equity`,
              'Keep interactions accessible (WCAG AA minimum) across every viewport',
              'Scale brand tone consistently into UI copy and motion',
            ],
      palette,
      logoSvg: eb.logoSvg ?? generatedSvgs.logoSvg,
      symbolSvg: eb.symbolSvg ?? generatedSvgs.symbolSvg,
      graphicStyle: {
        motif: `${eb.name} signature mark`,
        geometry: 'balanced',
        contrastLevel: 'refined',
        texture: 'clean matte',
      },
      iconStyle: {
        strokeWidth: 1.75,
        cornerStyle: 'round',
        styleName: 'outline-soft',
      },
      illustrationStyle: {
        approach: `Aligned with ${eb.name} art direction`,
        paletteUsage: 'Primary + neutral surface restraint',
        lineTreatment: 'Consistent 1.75px vector linework',
      },
      motionIdentity: {
        character: 'crisp-functional',
        summary: `Measured transitions honoring ${eb.name}'s brand poise.`,
      },
      uxWritingIdentity: {
        voice: eb.toneOfVoice ?? `${eb.name} brand voice`,
        toneAdjectives: ['consistent', 'trustworthy', 'clear'],
        guidelines: [
          `Maintain ${eb.name}'s existing terminology and customer address style.`,
          'Prefer direct, verifiable actions over generic filler copy.',
        ],
      },
    };
  }

  // Generate unique, projectId-anchored brand identity (Q7 + Q21)
  const prefixes = BRAND_NAME_PREFIXES[brief.domain] ?? BRAND_NAME_PREFIXES['universal']!;
  const prefix = prefixes[hash % prefixes.length]!;
  const suffix = BRAND_NAME_SUFFIXES[(hash >>> 4) % BRAND_NAME_SUFFIXES.length]!;
  const name = brief.name?.trim() || `${prefix} ${suffix}`;
  const svgs = buildBrandSvgAssets(name, basePalette, hash);

  const isEditorial = brief.domain === 'beauty-commerce' || brief.domain === 'hospitality';
  const isGame = brief.domain === 'game';
  const isFintech = brief.domain === 'fintech';

  const philosophy = isEditorial
    ? `${name} frames product craft with editorial serenity, letting imagery, tactile shade accuracy, and unhurried typography lead.`
    : isFintech
      ? `${name} builds financial confidence through calm typographic precision, legible tabular figures, and zero visual clutter.`
      : isGame
        ? `${name} turns every HUD surface into responsive tactile feedback with crisp hierarchy and celebratory rarity cues.`
        : `${name} delivers purposeful visual clarity, modular density, and durable accessibility tailored to ${brief.domain}.`;

  const story = `Created uniquely for project "${brief.projectId}" (anchor ${identityAnchorHash}), ${name} unites regional ergonomics (${brief.locale}), domain workflows (${brief.domain}), and signature geometry so revisions remain unmistakably anchored to one identity.`;

  const designPrinciples = isEditorial
    ? [
        'Imagery leads; interface chrome steps back into warm porcelain neutrals',
        'Details build trust: shade swatches, skin-type reviews, and tax-included pricing stay transparent',
        'Soft, unhurried motion respects focus and prefers-reduced-motion',
      ]
    : isFintech
      ? [
          'Numbers first: enforce tabular numerals and unambiguous currency formatting everywhere',
          'One decisive action per screen step with calm security reassurance',
          'Replace heavy decorative borders with clear typographic hierarchy and hairline dividers',
        ]
      : [
          'Clarity over decoration: every elevation, border, and badge earns its pixels',
          'Accessible by construction: WCAG AA contrast, keyboard navigation, and reduced-motion parity',
          'Consistent system grammar across tokens, components, documentation, and AI consumption',
        ];

  return {
    source: 'generated',
    omitted: false,
    projectId: brief.projectId,
    identityAnchorHash,
    name,
    slug: slugify(name),
    tagline: `${name} — ${brief.domain} design language`,
    philosophy,
    story,
    designPrinciples,
    palette: { ...basePalette },
    logoSvg: svgs.logoSvg,
    symbolSvg: svgs.symbolSvg,
    graphicStyle: {
      motif: isEditorial
        ? 'organic ceramic arc'
        : isGame
          ? 'chamfered crest'
          : 'architectural hairline grid',
      geometry: isEditorial ? 'organic' : isGame ? 'sharp' : 'architectural',
      contrastLevel: isGame ? 'bold' : 'refined',
      texture: isEditorial ? 'subtle warm paper grain' : 'clean matte',
    },
    iconStyle: {
      strokeWidth: isEditorial ? 1.5 : isGame ? 2 : 1.75,
      cornerStyle: isGame ? 'miter' : 'round',
      styleName: isEditorial ? 'outline-soft' : isGame ? 'solid-geometric' : 'outline-crisp',
    },
    illustrationStyle: {
      approach: isEditorial
        ? 'Editorial botanical and geometric silhouettes on warm porcelain ground'
        : isFintech
          ? 'Minimal architectural line diagrams with single accent highlight'
          : 'Clean modular geometric scenes aligned to brand grid',
      paletteUsage: `70% neutral surface (${basePalette.surface}), 20% ink (${basePalette.ink}), 10% primary/accent (${basePalette.primary})`,
      lineTreatment: `${isEditorial ? '1.5px' : '1.75px'} uniform vector stroke`,
    },
    motionIdentity: {
      character: isEditorial
        ? 'calm-editorial'
        : isGame
          ? 'kinetic-bold'
          : isFintech
            ? 'crisp-functional'
            : 'springy-friendly',
      summary: isEditorial
        ? 'Smooth decelerating reveals (240ms) with subtle elevation lift.'
        : isGame
          ? 'Punchy spring feedback (stiffness 420) with instant hover response.'
          : 'Crisp, predictable transitions (160ms–220ms) that clarify state changes.',
    },
    uxWritingIdentity: {
      voice: isEditorial
        ? 'Warm, refined, and reassuring'
        : isFintech
          ? 'Calm, transparent, and respectful'
          : 'Clear, direct, and helpful',
      toneAdjectives: isEditorial
        ? ['warm', 'refined', 'transparent']
        : ['clear', 'trustworthy', 'concise'],
      guidelines: [
        'Lead buttons with specific action verbs instead of vague "OK" or "Submit".',
        'Explain errors with cause + next actionable step.',
        'Format prices, dates, and masked personal data according to locale rules.',
      ],
    },
  };
}

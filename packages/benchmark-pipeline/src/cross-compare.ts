import {
  type AnalyzedComponentRecord,
  CORE_COMPONENTS,
  type ComponentCrossComparison,
  type CoreComponentName,
  type CrossComparisonReport,
  type LibraryAnalysisResult,
  type LibraryComponentComparisonCell,
  type PurposeRecommendation,
  Q42_COMPARISON_AXES,
  type Q42ComparisonAxis,
} from './types.js';

function describeComponentAxes(
  lib: LibraryAnalysisResult,
  comp: AnalyzedComponentRecord | undefined,
): Record<Q42ComparisonAxis, string> {
  if (!lib.redistributable) {
    const boundary = `Restricted reference-only (${lib.license.spdxId}); no source code or assets extracted.`;
    return {
      apiDesign: boundary,
      sizeScale: boundary,
      variantArchitecture: boundary,
      stateHandling: boundary,
      accessibility: boundary,
      loadingFeedback: boundary,
      iconComposition: boundary,
      responsiveBehavior: boundary,
      extensibility: boundary,
      visualCraft: boundary,
      usageRules: `Follow upstream terms at ${lib.repoOrUrl}; do not copy assets or code.`,
    };
  }

  if (!comp) {
    const notShipped = `Not shipped as a standalone core ${lib.category} component in analyzed source paths.`;
    return {
      apiDesign: notShipped,
      sizeScale: 'N/A (compose externally)',
      variantArchitecture: 'N/A',
      stateHandling: 'N/A',
      accessibility: 'N/A',
      loadingFeedback: 'N/A',
      iconComposition: 'N/A',
      responsiveBehavior: 'N/A',
      extensibility: 'Compose via primitives or custom recipe.',
      visualCraft: 'N/A',
      usageRules: `Use another benchmark track or compose from ${lib.name} primitives.`,
    };
  }

  const apiDesign = comp.supportsAsChildOrPolymorphic
    ? `Polymorphic / slot-capable API (${comp.propsDetected.slice(0, 6).join(', ') || 'standard props'}); ${comp.exportedSymbols.length} exported symbol(s).`
    : `Direct typed component API (${comp.propsDetected.slice(0, 6).join(', ') || 'standard props'}); ${comp.exportedSymbols.length} exported symbol(s).`;

  const sizeScale =
    comp.sizeTokens.length > 0
      ? `Explicit size tokens detected: ${comp.sizeTokens.join(', ')}.`
      : lib.category === 'headless'
        ? 'Unstyled primitive; size scale defined by consumer tokens.'
        : 'Consumer-extensible sizing via className/theme/recipes.';

  const variantArchitecture =
    comp.variantProps.length > 0
      ? `Variant tokens (${comp.variantProps.slice(0, 6).join(', ')}) via ${comp.stylingMechanisms.join(', ') || 'typed props'}.`
      : comp.stylingMechanisms.includes('data-attributes')
        ? 'State-driven data-* attribute hooks for consumer variants.'
        : `Styled via ${comp.stylingMechanisms.join(', ') || 'component props'}.`;

  const stateHandling =
    comp.stateHooks.length > 0
      ? `Managed via ${comp.stateHooks.slice(0, 6).join(', ')}.`
      : 'Stateless or native DOM state delegation.';

  const hasCustomMenuSelect =
    comp.canonicalName === 'Select' &&
    (comp.propsDetected.includes('MenuProps') ||
      comp.propsDetected.includes('native') ||
      comp.sourceFiles.some((f) => /SelectInput/i.test(f)));

  const accessibility = hasCustomMenuSelect
    ? `Custom Menu/Popover listbox (${comp.ariaAttributes.length > 0 ? `ARIA: ${comp.ariaAttributes.slice(0, 5).join(', ')}` : 'role=combobox/listbox'}; Keys: ${comp.keyboardInteractions.slice(0, 5).join(', ') || 'ArrowUp, ArrowDown, Enter'})${comp.propsDetected.includes('native') ? ' with optional native prop for <select> fallback' : ''}.`
    : comp.ariaAttributes.length > 0 || comp.keyboardInteractions.length > 0
      ? `ARIA: ${comp.ariaAttributes.slice(0, 5).join(', ') || 'semantic HTML'}; Keys: ${comp.keyboardInteractions.slice(0, 5).join(', ') || 'native'}.`
      : 'Relies on native semantic HTML element accessibility.';

  const loadingFeedback = comp.supportsLoading
    ? 'Explicit loading/busy feedback signals present in source.'
    : 'No dedicated built-in loading prop detected; compose spinner/aria-busy externally.';

  const iconComposition = comp.supportsIconComposition
    ? 'Supports icon slots/props or inline SVG children composition.'
    : 'Icons composed via standard React children.';

  const responsiveBehavior =
    lib.category === 'product'
      ? 'Product-oriented mobile/desktop ergonomics with responsive tokens/recipes.'
      : lib.stats.hasTailwind
        ? 'Utility-first responsive classes and container/breakpoint adaptation.'
        : 'Theme/breakpoint or consumer CSS responsive adaptation.';

  const extensibility = comp.propsDetected.includes('asChild')
    ? 'High — Radix-style asChild Slot delegation + data-state attributes.'
    : comp.propsDetected.includes('slotProps') || comp.propsDetected.includes('slots')
      ? 'High — structured slots/slotProps & theme overrides.'
      : lib.category === 'source-distribution' || lib.category === 'creative'
        ? 'Maximum — direct local source ownership and Tailwind/CVA editing.'
        : `Extensible via ${comp.stylingMechanisms.join(', ') || 'props and wrapper composition'}.`;

  const visualCraft =
    lib.category === 'headless'
      ? 'Unstyled by design (0 visual opinion; 100% consumer visual craft).'
      : lib.category === 'creative'
        ? 'High-craft motion/visual showcase styling (check reduced-motion budget).'
        : lib.category === 'product'
          ? 'Cohesive opinionated product craft tuned for real user workflows.'
          : 'Structured polished visual defaults backed by tokens/themes.';

  const usageRules = `Best suited for ${lib.category} architecture; verify ${comp.testFiles.length > 0 ? `${comp.testFiles.length} upstream test reference(s)` : 'component-level a11y & state tests'} when adapting.`;

  return {
    apiDesign,
    sizeScale,
    variantArchitecture,
    stateHandling,
    accessibility,
    loadingFeedback,
    iconComposition,
    responsiveBehavior,
    extensibility,
    visualCraft,
    usageRules,
  };
}

function buildLibraryCell(
  lib: LibraryAnalysisResult,
  component: CoreComponentName,
): LibraryComponentComparisonCell {
  const comp = lib.components.find((c) => c.canonicalName === component);
  const axes = describeComponentAxes(lib, comp);

  const strengths: string[] = [];
  const constraints: string[] = [];

  if (!lib.redistributable) {
    constraints.push(`Non-redistributable (${lib.license.spdxId}); reference boundary only.`);
  } else if (!comp) {
    constraints.push(`Does not ship standalone ${component} in analyzed core paths.`);
  } else {
    if (comp.ariaAttributes.length > 0 || comp.keyboardInteractions.length > 0) {
      strengths.push(
        `Verified accessibility signals (${comp.ariaAttributes.length} ARIA, ${comp.keyboardInteractions.length} keys).`,
      );
    }
    if (comp.supportsAsChildOrPolymorphic) {
      strengths.push('Supports polymorphic / Slot composition.');
    }
    if (comp.supportsLoading) {
      strengths.push('Includes explicit loading/busy state handling.');
    }
    if (comp.sizeTokens.length > 0 || comp.variantProps.length > 0) {
      strengths.push(
        `Built-in scale/variants (${comp.sizeTokens.length} sizes, ${comp.variantProps.length} variants).`,
      );
    }
    if (strengths.length === 0) {
      strengths.push(
        `Clean ${lib.category} implementation (${comp.sourceFiles.length} source file(s)).`,
      );
    }

    if (lib.category === 'headless') {
      constraints.push('Requires full visual styling and token system on top.');
    }
    if (
      !comp.supportsLoading &&
      (component === 'Button' || component === 'Dialog' || component === 'Sheet')
    ) {
      constraints.push('Loading feedback must be composed by the design system.');
    }
    if (comp.stylingMechanisms.includes('styled-engine')) {
      constraints.push('Runtime CSS-in-JS engine overhead unless zero-runtime build is enabled.');
    }
    if (lib.category === 'creative') {
      constraints.push('Requires reduced-motion and accessibility audit for core UI flows.');
    }
    if (constraints.length === 0) {
      constraints.push(`Follow ${lib.name} composition and token ownership conventions.`);
    }
  }

  return {
    sourceId: lib.sourceId,
    libraryName: lib.name,
    category: lib.category,
    supported: Boolean(comp) && lib.redistributable,
    redistributable: lib.redistributable,
    evidenceFiles: comp ? comp.sourceFiles : [],
    axes,
    strengths,
    constraints,
  };
}

function buildPurposeRecommendations(
  analyses: readonly LibraryAnalysisResult[],
  component?: CoreComponentName,
): PurposeRecommendation[] {
  const redistributable = analyses.filter((a) => a.redistributable);
  const byCategory = (cat: LibraryAnalysisResult['category']): string[] => {
    const matches = redistributable.filter((a) => {
      if (a.category !== cat) return false;
      if (!component) return true;
      return a.components.some((c) => c.canonicalName === component);
    });
    const fallback = redistributable.filter((a) => a.category === cat);
    return (matches.length > 0 ? matches : fallback).map((a) => a.sourceId);
  };

  return [
    {
      purpose: 'headless',
      recommendedSources: byCategory('headless'),
      rationale: component
        ? `Choose headless primitives for ${component} when brand originality (Q7) and strict WAI-ARIA/keyboard behavior matter more than pre-built visual styles.`
        : 'Choose headless primitives as the behavioral & accessibility substrate for custom branded design systems.',
      tradeoffs: [
        'Pro: Complete visual & token freedom with battle-tested focus/keyboard accessibility.',
        'Con: Requires authoring styling, motion, and visual tokens from scratch.',
      ],
    },
    {
      purpose: 'styled-component',
      recommendedSources: byCategory('component'),
      rationale: component
        ? `Choose styled component suites for ${component} when teams need comprehensive out-of-the-box variants, slot customization, and rapid enterprise delivery.`
        : 'Choose styled component libraries for broad enterprise component coverage and standardized theming.',
      tradeoffs: [
        'Pro: Rich props, built-in variants/sizes, and mature cross-component consistency.',
        'Con: Harder to escape baseline visual identity and heavier theme abstraction.',
      ],
    },
    {
      purpose: 'source-distribution',
      recommendedSources: byCategory('source-distribution'),
      rationale: component
        ? `Choose source-distributed templates for ${component} when full local ownership, Tailwind/CVA readability, and AI-friendly code modification are top priorities.`
        : 'Choose source-distribution architecture for AI-assisted customization and zero black-box dependency lock-in.',
      tradeoffs: [
        'Pro: Direct source editability and easy adaptation by humans and AI agents.',
        'Con: Upstream updates require explicit diffing and selective migration.',
      ],
    },
    {
      purpose: 'creative-marketing',
      recommendedSources: byCategory('creative'),
      rationale: component
        ? `Reference creative motion libraries for ${component} only on high-impact marketing or hero surfaces with reduced-motion fallbacks.`
        : 'Use creative libraries selectively for expressive landing surfaces, animations, and signature visual craft.',
      tradeoffs: [
        'Pro: High visual differentiation and memorable micro-interactions.',
        'Con: Must enforce prefers-reduced-motion and WCAG contrast/keyboard guardrails.',
      ],
    },
    {
      purpose: 'product-design-system',
      recommendedSources: byCategory('product'),
      rationale: component
        ? `Reference open-source product design systems (e.g. SEED Design) for ${component} to study mobile-first Korean/global UX ergonomics, semantic tokens, and recipes; keep restricted systems (Toss TDS, LINE) as non-redistributable metadata pointers only.`
        : 'Study open-source product design systems for end-to-end token architecture, mobile ergonomics, and multi-platform specs while honoring restricted system boundaries.',
      tradeoffs: [
        'Pro: Proven real-world product ergonomics and multi-tier token architecture.',
        'Con: Strong product opinions must be abstracted to avoid brand similarity (Q33).',
      ],
    },
  ];
}

function buildAxisHighlights(
  component: CoreComponentName,
  cells: readonly LibraryComponentComparisonCell[],
): Record<Q42ComparisonAxis, string> {
  const supported = cells.filter((c) => c.supported);
  const supportedNames = supported.map((c) => c.libraryName).join(', ') || 'None';
  const polymorphic = supported.filter((c) =>
    c.axes.apiDesign.toLowerCase().includes('polymorphic'),
  );
  const withLoading = supported.filter((c) =>
    c.axes.loadingFeedback.toLowerCase().includes('explicit loading'),
  );
  const withSizes = supported.filter((c) =>
    c.axes.sizeScale.toLowerCase().includes('explicit size tokens'),
  );

  return {
    apiDesign: `${supported.length} redistributable library(ies) implement ${component} (${supportedNames}); ${polymorphic.length} expose polymorphic/slot delegation.`,
    sizeScale:
      withSizes.length > 0
        ? `Explicit size scales detected in ${withSizes.map((c) => c.libraryName).join(', ')}.`
        : 'Sizing primarily delegated to consumer tokens or utility classes.',
    variantArchitecture:
      'Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).',
    stateHandling:
      'Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.',
    accessibility:
      'Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.',
    loadingFeedback:
      withLoading.length > 0
        ? `Explicit loading feedback signals observed in ${withLoading.map((c) => c.libraryName).join(', ')}.`
        : 'Loading feedback is generally composed via external spinner/aria-busy wrappers.',
    iconComposition:
      'Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).',
    responsiveBehavior:
      'Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.',
    extensibility:
      'Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.',
    visualCraft:
      'Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.',
    usageRules:
      'Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.',
  };
}

export function buildCrossComparisonReport(
  analyses: readonly LibraryAnalysisResult[],
  options?: { version?: string; now?: () => string },
): CrossComparisonReport {
  const version = options?.version ?? '1.0.0';
  const generatedAt = (options?.now ?? (() => new Date().toISOString()))();
  const sortedAnalyses = [...analyses].sort((a, b) => a.sourceId.localeCompare(b.sourceId));

  const comparisons: ComponentCrossComparison[] = CORE_COMPONENTS.map((component) => {
    const libraries = sortedAnalyses.map((lib) => buildLibraryCell(lib, component));
    return {
      component,
      libraries,
      axisHighlights: buildAxisHighlights(component, libraries),
      purposeRecommendations: buildPurposeRecommendations(sortedAnalyses, component),
    };
  });

  return {
    version,
    generatedAt,
    coreComponents: [...CORE_COMPONENTS],
    axes: [...Q42_COMPARISON_AXES],
    comparisons,
    overallRecommendations: buildPurposeRecommendations(sortedAnalyses),
  };
}

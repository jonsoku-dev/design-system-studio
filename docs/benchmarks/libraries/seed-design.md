# SEED Design (Karrot / Daangn) — Q41 12-Dimension Benchmark Report (v1.0.0)

- **Source ID**: `seed-design`
- **Category**: `product`
- **Repository / URL**: https://github.com/daangn/seed-design.git
- **Inspected Commit**: `cfadc7d794762ae6b24305832a867e2324429f50` (branch `dev`)
- **License**: Apache License 2.0 (`Apache-2.0`) — `redistributable-knowledge-only`
- **Redistributable**: `true`
- **Visibility**: `public`

## Summary

Open-source Korean product design system from Daangn (Karrot) featuring semantic tokens, recipes, mobile-first ergonomics, and multi-platform specs.

## 12-Dimension Q41 Analysis

### api

Analyzed 8 core component families exposing 22 recurring API props (className, color, defaultOpen, defaultValue, dir, disabled, duration, invalid). Supports slot/slotProps customization.

- **Signals**: `prop:className`, `prop:color`, `prop:defaultOpen`, `prop:defaultValue`, `prop:dir`, `prop:disabled`, `prop:duration`, `prop:invalid`, `prop:loading`, `prop:modal`, `composition:slotProps`
- **Upstream Evidence Files**: `packages/react/src/components/ActionButton/ActionButton.tsx`, `packages/react/src/components/ActionButton/index.ts`, `packages/lynx-examples/src/help-bubble/close-button.tsx`, `packages/lynx-react-headless/action-button/src/ActionButton.tsx`, `packages/lynx-react/src/components/ActionButton/ActionButton.tsx`, `packages/lynx-qvism-preset/src/vars/component/action-button.d.ts`

### architecture

Structured as a multi-package workspace (132 package.json manifests) in the "product" category with 6286 source files and TypeScript-first implementation.

- **Signals**: `category:product`, `monorepo:132-packages`, `headless-styled-split`, `source-registry-distribution`
- **Upstream Evidence Files**: `ARCHITECTURE.md`, `TECH.md`, `packages/cli/TECH.md`, `tools/rootage-cdn/TECH.md`, `package.json`, `packages/cli/package.json`

### state

Uses React local/context state hooks (DismissibleLayer, FocusScope, Presence, Slot, createContext, forwardRef, useComposedRefs, useContext) across interactive component families.

- **Signals**: `react-state-hooks`, `primitive:DismissibleLayer`, `primitive:FocusScope`, `primitive:Presence`, `primitive:Slot`, `primitive:createContext`, `primitive:forwardRef`, `primitive:useComposedRefs`, `primitive:useContext`
- **Upstream Evidence Files**: `packages/lynx-react-headless/use-controllable-state/vitest.config.ts`, `docs/components/changelog-viewer/use-changelog-viewer-state.ts`, `docs/components/iconography/icon-context.tsx`, `docs/components/search/search-results-state.tsx`, `docs/examples/react/contextual-floating-button/float-composition.tsx`, `docs/examples/react/contextual-floating-button/icon-only.tsx`

### accessibility

Detected 11 WAI-ARIA attributes/roles and 0 explicit keyboard interaction keys across analyzed components, backed by dedicated focus-scope/focus-trap primitives.

- **Signals**: `aria-activedescendant`, `aria-describedby`, `aria-disabled`, `aria-hidden`, `aria-hide`, `aria-invalid`, `aria-label`, `aria-labelledby`, `aria-modal`, `role=alertdialog`, `dedicated-focus-management`
- **Upstream Evidence Files**: `packages/lynx-react-headless/keyboard-avoiding-scroll-view/vitest.config.ts`, `docs/components/component-variant-table.tsx`, `docs/examples/react/chip-tabs/variant-neutral-outline.tsx`, `docs/examples/react/chip-tabs/variant-neutral-solid.tsx`, `docs/examples/react/slider/get-aria-label.tsx`, `docs/examples/react/slider/get-aria-value-text.tsx`

### interaction

Interaction layer combines dismissable-layer / outside-click handling, portal layering.

- **Signals**: `dismissable-layer`, `portal-layering`
- **Upstream Evidence Files**: `docs/content/components/contextual-floating-button.mdx`, `docs/content/components/floating-action-button.mdx`, `docs/content/lynx/components/contextual-floating-button.mdx`, `docs/content/lynx/components/floating-action-button.mdx`, `docs/content/lynx/hooks/use-dismissible.mdx`, `docs/content/react/components/contextual-floating-button.mdx`

### styling

Styling mechanisms detected: css-variables, data-attributes (332 CSS/SCSS files; CSS variables: true; Tailwind: true).

- **Signals**: `css-variables`, `data-attributes`, `css-custom-properties`, `data-state-styling-hooks`
- **Upstream Evidence Files**: `docs/content/foundations/design-token/index.mdx`, `docs/content/foundations/design-token/reference.mdx`, `docs/content/lynx/getting-started/styling/tailwind-css-3.mdx`, `docs/content/lynx/getting-started/styling/tailwind-css-4.mdx`, `docs/content/react/getting-started/styling/tailwind-css.mdx`, `ecosystem/qvism/README.md`

### edgeCases

Edge-case handling signals: RTL/direction support, SSR hydration checks, nested portal/z-index layering, nested overlay dismissal.

- **Signals**: `rtl-direction-support`, `ssr-hydration-testing`, `nested-overlay-portal`
- **Upstream Evidence Files**: `packages/react-headless/prevent-scroll/CHANGELOG.md`, `packages/react-headless/prevent-scroll/tsconfig.json`, `packages/react-headless/prevent-scroll/package.json`, `docs/examples/react/scroll-fog/all-directions.tsx`, `docs/examples/react/side-panel/direction.tsx`, `docs/examples/react/slider/rtl.tsx`

### testing

Found 446 test files using Vitest + Playwright.

- **Signals**: `runner:vitest`, `runner:playwright-e2e`, `test-files:446`
- **Upstream Evidence Files**: `patches/lynx-react-vitest5.md`, `examples/stackflow-spa/playwright.config.ts`, `packages/lynx-react-headless/accordion/vitest.config.ts`, `packages/lynx-react-headless/action-button/vitest.config.ts`, `packages/lynx-react-headless/app-bar/vitest.config.ts`, `packages/lynx-react-headless/attachment-display/vitest.config.ts`

### performance

Performance posture: fine-grained per-package tree-shaking; zero-runtime CSS/Tailwind/unstyled overhead.

- **Signals**: `per-package-treeshaking`, `low-runtime-style-overhead`
- **Upstream Evidence Files**: `docs/components/lynx-example/resolve-bundle.ts`, `examples/lynx-spa/src/components/performance-panel.tsx`, `examples/stackflow-spa/src/activities/ActivityPerfCheck.tsx`, `docs/components/lynx-example/resolve-bundle.test.ts`, `package.json`

### documentation

Repository includes 565 Markdown/MDX documentation files, Storybook interactive catalog, and AI agent documentation (AGENTS.md).

- **Signals**: `doc-files:565`, `storybook-catalog`, `ai-agents-guide`, `mcp-docs-integration`
- **Upstream Evidence Files**: `AGENTS.md`, `ARCHITECTURE.md`, `README.md`, `docs/AGENTS.md`, `docs/components/layout/AGENTS.md`, `docs/examples/react/AGENTS.md`

### evolution

Inspected at commit cfadc7d79476 (@seed-design/react v3.6.0). Maintains explicit release/changelog history and automated codemods/migration tooling.

- **Signals**: `commit:cfadc7d79476`, `changelog-or-release-docs`, `automated-codemods`, `changesets-versioning`
- **Upstream Evidence Files**: `CONTRIBUTING.md`, `docs/content/docs/migration/deprecations.mdx`, `docs/content/docs/migration/migration-reference.mdx`, `docs/content/lynx/updates/changelog.mdx`, `docs/content/react/developer-tools/codemods/available-transforms.mdx`, `docs/content/react/developer-tools/codemods/introduction.mdx`

### tradeoffs

Encodes real-world product ergonomics, semantic tokens, and mobile/Korean UX patterns out of the box, trading off some brand neutrality for opinionated defaults.

- **Signals**: `category-tradeoff:product`, `tradeoff:opinionated-ergonomics-vs-brand-coupling`
- **Upstream Evidence Files**: `ARCHITECTURE.md`, `TECH.md`, `packages/cli/TECH.md`, `tools/rootage-cdn/TECH.md`

## Core Component Inventory

| Component | Source Files | Detected Props | ARIA Signals | Keyboard Keys |
|---|---|---|---|---|
| Button | `packages/react/src/components/ActionButton/ActionButton.tsx`, `packages/react/src/components/ActionButton/index.ts` | className, color, disabled, loading, size, tone | aria-label, aria-labelledby | - |
| Dialog | `packages/react/src/components/AlertDialog/AlertDialog.tsx`, `packages/react/src/components/Dialog/Dialog.tsx` | className, defaultOpen, modal, onOpenChange, open, value | aria-hidden, aria-hide, aria-modal, role=alertdialog | - |
| Input | `packages/react/src/components/TextField/TextField.tsx`, `packages/react/src/components/TextField/index.ts` | className, color, defaultValue, disabled, invalid, onValueChange | aria-label, aria-labelledby | - |
| Select | `packages/react/src/components/Select/Select.tsx`, `packages/react/src/components/Select/index.ts` | className, defaultOpen, defaultValue, disabled, invalid, modal | aria-activedescendant, aria-describedby, aria-disabled, aria-invalid, aria-label | - |
| Tabs | `packages/react/src/components/ChipTabs/ChipTabs.tsx`, `packages/react/src/components/Tabs/Tabs.tsx` | className, defaultValue, disabled, onValueChange, orientation, value | - | - |
| Sheet | `packages/react/src/components/BottomSheet/BottomSheet.tsx`, `packages/react/src/components/BottomSheet/index.ts` | className, dir, disabled, modal, onOpenChange, open | aria-describedby, aria-hidden, aria-hide, aria-labelledby, aria-modal | - |
| Toast | `packages/react/src/components/Snackbar/Snackbar.tsx`, `packages/react/src/components/Snackbar/index.ts` | color, duration, size, slots, value, variant | - | - |
| Badge | `packages/react/src/components/Badge/Badge.tsx`, `packages/react/src/components/Chip/Chip.tsx` | className, size, value | - | - |

## Extracted Knowledge Patterns

- **SEED Design (Karrot / Daangn): product Architecture & Composition** (`seed-design-architecture-pattern`): Structured as a multi-package workspace (132 package.json manifests) in the "product" category with 6286 source files and TypeScript-first implementation.
- **SEED Design (Karrot / Daangn): Accessibility & Interaction Discipline** (`seed-design-a11y-interaction-pattern`): Detected 11 WAI-ARIA attributes/roles and 0 explicit keyboard interaction keys across analyzed components, backed by dedicated focus-scope/focus-trap primitives.
- **SEED Design (Karrot / Daangn): Styling & Token Extensibility** (`seed-design-styling-token-pattern`): Styling mechanisms detected: css-variables, data-attributes (332 CSS/SCSS files; CSS variables: true; Tailwind: true).
- **SEED Design (Karrot / Daangn): Button Component Pattern** (`seed-design-button-pattern`): Button exposes 8 detected API props (className, color, disabled, loading, size, tone) with 2 ARIA signals and 0 keyboard hooks.
- **SEED Design (Karrot / Daangn): Dialog Component Pattern** (`seed-design-dialog-pattern`): Dialog exposes 6 detected API props (className, defaultOpen, modal, onOpenChange, open, value) with 4 ARIA signals and 0 keyboard hooks.
- **SEED Design (Karrot / Daangn): Select Component Pattern** (`seed-design-select-pattern`): Select exposes 15 detected API props (className, defaultOpen, defaultValue, disabled, invalid, modal) with 6 ARIA signals and 0 keyboard hooks.
- **SEED Design (Karrot / Daangn): Tabs Component Pattern** (`seed-design-tabs-pattern`): Tabs exposes 6 detected API props (className, defaultValue, disabled, onValueChange, orientation, value) with 0 ARIA signals and 0 keyboard hooks.
- **SEED Design (Karrot / Daangn): Sheet Component Pattern** (`seed-design-sheet-pattern`): Sheet exposes 9 detected API props (className, dir, disabled, modal, onOpenChange, open) with 6 ARIA signals and 0 keyboard hooks.

## Decision Rationale

- **Benchmark Adoption Strategy for SEED Design (Karrot / Daangn)** (`dec-benchmark-seed-design`): Use SEED Design (Karrot / Daangn)@cfadc7d79476 as a redistributable knowledge reference for product patterns (Button, Dialog, Input, Select, Tabs, Sheet, Toast, Badge).

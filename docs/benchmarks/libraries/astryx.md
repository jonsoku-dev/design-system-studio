# Astryx — Q41 12-Dimension Benchmark Report (v1.0.0)

- **Source ID**: `astryx`
- **Category**: `component`
- **Repository / URL**: https://github.com/meta/astryx.git
- **Inspected Commit**: `74e274b4a394c3e71eb54a1921f358dc1c488183` (branch `main`)
- **License**: MIT License (`MIT`) — `redistributable-knowledge-only`
- **Redistributable**: `true`
- **Visibility**: `public`

## Summary

Meta open-source UI library benchmark inspected directly from upstream git source for architecture, component patterns, and engineering tradeoffs.

## 12-Dimension Q41 Analysis

### api

Analyzed 10 core component families exposing 24 recurring API props (as, className, color, dir, disabled, duration, elevation, invalid). Supports slot/slotProps customization.

- **Signals**: `prop:as`, `prop:className`, `prop:color`, `prop:dir`, `prop:disabled`, `prop:duration`, `prop:elevation`, `prop:invalid`, `prop:isLoading`, `prop:modal`, `composition:slotProps`
- **Upstream Evidence Files**: `packages/core/src/Button/Button.tsx`, `packages/core/src/Button/index.ts`, `packages/native/src/components/Button.ts`, `packages/core/src/AlertDialog/AlertDialog.tsx`, `packages/core/src/Dialog/Dialog.tsx`, `packages/core/src/AlertDialog/index.ts`

### architecture

Structured as a multi-package workspace (45 package.json manifests) in the "component" category with 6200 source files and TypeScript-first implementation.

- **Signals**: `category:component`, `monorepo:45-packages`, `unified-layer`, `source-registry-distribution`
- **Upstream Evidence Files**: `docs/templates/knowledge/architecture.md`, `package.json`, `packages/charts/package.json`, `packages/cli/package.json`, `packages/core/package.json`, `packages/lab/package.json`

### state

Uses React local/context state hooks (useId, useState, useTransition) across interactive component families.

- **Signals**: `react-state-hooks`, `primitive:useId`, `primitive:useState`, `primitive:useTransition`
- **Upstream Evidence Files**: `apps/docsite/src/components/component-detail/interactiveState.ts`, `apps/sandbox/src/app/(fullscreen)/BlockDocContext.tsx`, `apps/sandbox/src/app/(sandbox)/pages/motion-lab/proposed/TabList/TabListContext.ts`, `apps/storybook/stories/ContextMenu.stories.tsx`, `apps/storybook/stories/ContextMenuItem.stories.tsx`, `apps/storybook/stories/EmptyState.stories.tsx`

### accessibility

Detected 25 WAI-ARIA attributes/roles and 3 explicit keyboard interaction keys across analyzed components.

- **Signals**: `aria-busy`, `aria-controls`, `aria-current`, `aria-describedby`, `aria-disabled`, `aria-expanded`, `aria-haspopup`, `aria-hidden`, `aria-invalid`, `aria-label`, `key:ArrowDown`, `key:Enter`, `key:Tab`
- **Upstream Evidence Files**: `apps/sandbox/src/app/(raw)/pages/mobile-keyboard-fields/page.tsx`, `apps/storybook/stories/useKeyboardHint.stories.tsx`, `internal/eslint-plugin-astryx/focus-outline-keyboard-only.js`, `packages/cli/assets/codemods/transforms/v0.0.14/rename-status-variants.mjs`, `packages/cli/assets/codemods/transforms/v0.0.7/rename-banner-variant-to-container.mjs`, `packages/cli/assets/codemods/transforms/v0.3.0/rename-radiogroup-arialabel-to-label.mjs`

### interaction

Interaction layer combines component-level event handlers, portal layering, keyboard triggers (ArrowDown, Enter, Tab).

- **Signals**: `portal-layering`, `keyboard:ArrowDown`, `keyboard:Enter`, `keyboard:Tab`
- **Upstream Evidence Files**: `apps/docsite/src/app/(site)/_landing/hero/HeroFloatingCards.tsx`, `packages/cli/assets/templates/blocks/components/Banner/BannerDismissable.doc.mjs`, `packages/cli/assets/templates/blocks/components/Banner/BannerDismissable.tsx`, `packages/cli/assets/templates/blocks/components/Banner/BannerFloating.doc.mjs`, `packages/cli/assets/templates/blocks/components/Banner/BannerFloating.tsx`, `packages/cli/assets/templates/blocks/components/Button/ButtonFloating.doc.mjs`

### styling

Styling mechanisms detected: css-variables, stylex (40 CSS/SCSS files; CSS variables: true; Tailwind: true).

- **Signals**: `css-variables`, `stylex`, `css-custom-properties`
- **Upstream Evidence Files**: `apps/example-nextjs-stylex/README.md`, `apps/example-nextjs-tailwind/README.md`, `docs/architecture/theme-application.md`, `docs/architecture/theme-authoring-contract.md`, `docs/architecture/theme-compilation.md`, `docs/architecture/theme-tokens.md`

### edgeCases

Edge-case handling signals: RTL/direction support, CJK/IME composition guard, nested portal/z-index layering.

- **Signals**: `rtl-direction-support`, `ime-composition-guard`, `nested-overlay-portal`
- **Upstream Evidence Files**: `IME_GUARD_DESIGN.md`, `apps/storybook/rtl-audit/README.md`, `docs/architecture/rtl-audit-evidence.md`, `docs/design/bidirectionality.md`, `docs/specs/components/ChartLegend/ChartLegend.spec.md`, `apps/sandbox/src/hydration-policy.ts`

### testing

Found 3266 test files using Vitest + Playwright.

- **Signals**: `runner:vitest`, `runner:playwright-e2e`, `test-files:3266`
- **Upstream Evidence Files**: `apps/docsite/playwright.config.ts`, `apps/docsite/vitest.config.ts`, `internal/a11y-spec/src/playwright.ts`, `internal/vibe-tests/eval/lib/grade-playwright-pins.mjs`, `packages/cli/foundation/render/picture-playwright.mjs`, `playwright.config.ts`

### performance

Performance posture: fine-grained per-package tree-shaking; zero-runtime CSS/Tailwind/unstyled overhead; dedicated Playwright perf suite present.

- **Signals**: `per-package-treeshaking`, `low-runtime-style-overhead`, `perf-benchmark-suite`
- **Upstream Evidence Files**: `apps/example-nextjs-stylex/README.md`, `internal/stylex-capabilities/CAPABILITIES.md`, `apps/example-nextjs-stylex/tsconfig.json`, `playwright.perf.config.ts`, `apps/example-nextjs-stylex/package.json`, `apps/docsite/scripts/check-server-text-bundle.mjs`

### documentation

Repository includes 547 Markdown/MDX documentation files, Storybook interactive catalog, and AI agent documentation (AGENTS.md).

- **Signals**: `doc-files:547`, `storybook-catalog`, `ai-agents-guide`, `mcp-docs-integration`
- **Upstream Evidence Files**: `AGENTS.md`, `README.md`, `apps/docsite/AGENTS.md`, `apps/docsite/src/content/blog/posts/building-for-people-and-agents.md`, `docs/templates/knowledge/architecture.md`, `internal/vibe-tests/eval/arms/astryx-vite/AGENTS.md`

### evolution

Inspected at commit 74e274b4a394 (@astryxdesign/core v0.7.20). Maintains explicit release/changelog history and automated codemods/migration tooling.

- **Signals**: `commit:74e274b4a394`, `changelog-or-release-docs`, `automated-codemods`, `changesets-versioning`
- **Upstream Evidence Files**: `CONTRIBUTING.md`, `docs/contributing/README.md`, `docs/contributing/api-conventions.md`, `docs/contributing/cli-conventions.md`, `docs/contributing/first-load.md`, `docs/contributing/pull-requests.md`

### tradeoffs

Provides comprehensive component coverage (slot/slotProps extensibility) and ready-to-ship visual consistency, with structured theme/token conventions to manage.

- **Signals**: `category-tradeoff:component`
- **Upstream Evidence Files**: `docs/templates/knowledge/architecture.md`, `package.json`, `packages/charts/package.json`, `packages/cli/package.json`

## Core Component Inventory

| Component | Source Files | Detected Props | ARIA Signals | Keyboard Keys |
|---|---|---|---|---|
| Button | `packages/core/src/Button/Button.tsx`, `packages/core/src/Button/index.ts` | as, className, color, disabled, elevation, isLoading | aria-busy, aria-describedby, aria-disabled, aria-expanded, aria-haspopup | Enter |
| Dialog | `packages/core/src/AlertDialog/AlertDialog.tsx`, `packages/core/src/Dialog/Dialog.tsx` | className, color, dir, isLoading, modal, onOpenChange | aria-describedby, aria-hidden, aria-label, aria-labelledby, aria-modal | - |
| Input | `packages/core/src/TextInput/TextInput.tsx`, `packages/core/src/TextInput/index.ts` | color, disabled, invalid, isLoading, onChange, placeholder | aria-busy, aria-describedby, aria-disabled, aria-hidden, aria-invalid | Enter |
| Select | `packages/core/src/ComplexSelector/ComplexSelector.tsx`, `packages/core/src/ComplexSelector/index.ts` | color, disabled, invalid, isLoading, onChange, onOpenChange | aria-busy, aria-controls, aria-describedby, aria-disabled, aria-expanded | ArrowDown |
| Tabs | `packages/core/src/TabList/Tab.tsx` | as, className, color, disabled, onChange, size | aria-controls, aria-current, aria-disabled, aria-hidden, aria-label | Tab |
| Sheet | `packages/core/src/BottomSheet/BottomSheet.tsx`, `packages/core/src/Drawer/Drawer.tsx` | className, color, duration, modal, onOpenChange, open | aria-hidden, aria-label, aria-labelledby, aria-modal, role=alertdialog | - |
| Toast | `packages/core/src/Toast/Toast.tsx`, `packages/core/src/Toast/index.ts` | className, color, side, size, variant | role=button, role=img, role=link | - |
| Card | `packages/core/src/Card/Card.tsx`, `packages/core/src/ClickableCard/ClickableCard.tsx` | className, color, disabled, elevation, radius, slots | aria-current, aria-describedby, aria-disabled, aria-expanded, aria-label | - |
| Table | `packages/core/src/Table/Table.tsx`, `packages/core/src/Table/index.ts` | className, color, size, value, variant | aria-label, aria-labelledby, role=group | - |
| Badge | `packages/core/src/Badge/Badge.tsx`, `packages/core/src/Badge/index.ts` | className, color, size, slots, variant | - | - |

## Extracted Knowledge Patterns

- **Astryx: component Architecture & Composition** (`astryx-architecture-pattern`): Structured as a multi-package workspace (45 package.json manifests) in the "component" category with 6200 source files and TypeScript-first implementation.
- **Astryx: Accessibility & Interaction Discipline** (`astryx-a11y-interaction-pattern`): Detected 25 WAI-ARIA attributes/roles and 3 explicit keyboard interaction keys across analyzed components.
- **Astryx: Styling & Token Extensibility** (`astryx-styling-token-pattern`): Styling mechanisms detected: css-variables, stylex (40 CSS/SCSS files; CSS variables: true; Tailwind: true).
- **Astryx: Button Component Pattern** (`astryx-button-pattern`): Button exposes 12 detected API props (as, className, color, disabled, elevation, isLoading) with 10 ARIA signals and 1 keyboard hooks.
- **Astryx: Dialog Component Pattern** (`astryx-dialog-pattern`): Dialog exposes 12 detected API props (className, color, dir, isLoading, modal, onOpenChange) with 7 ARIA signals and 0 keyboard hooks.
- **Astryx: Select Component Pattern** (`astryx-select-pattern`): Select exposes 14 detected API props (color, disabled, invalid, isLoading, onChange, onOpenChange) with 12 ARIA signals and 1 keyboard hooks.
- **Astryx: Tabs Component Pattern** (`astryx-tabs-pattern`): Tabs exposes 7 detected API props (as, className, color, disabled, onChange, size) with 8 ARIA signals and 1 keyboard hooks.
- **Astryx: Sheet Component Pattern** (`astryx-sheet-pattern`): Sheet exposes 10 detected API props (className, color, duration, modal, onOpenChange, open) with 5 ARIA signals and 0 keyboard hooks.

## Decision Rationale

- **Benchmark Adoption Strategy for Astryx** (`dec-benchmark-astryx`): Use Astryx@74e274b4a394 as a redistributable knowledge reference for component patterns (Button, Dialog, Input, Select, Tabs, Sheet, Toast, Card, Table, Badge).

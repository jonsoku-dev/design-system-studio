# Radix UI Primitives — Q41 12-Dimension Benchmark Report (v1.0.0)

- **Source ID**: `radix-primitives`
- **Category**: `headless`
- **Repository / URL**: https://github.com/radix-ui/primitives.git
- **Inspected Commit**: `25b1c1f207a7b19afb78864ede88ca09a54b8552` (branch `main`)
- **License**: MIT License (`MIT`) — `redistributable-knowledge-only`
- **Redistributable**: `true`
- **Visibility**: `public`

## Summary

Unstyled, accessible React primitives emphasizing compound composition, asChild slot delegation, and WAI-ARIA compliance.

## 12-Dimension Q41 Analysis

### api

Analyzed 4 core component families exposing 19 recurring API props (as, asChild, className, defaultOpen, defaultValue, dir, disabled, duration). Supports Slot/asChild delegation.

- **Signals**: `prop:as`, `prop:asChild`, `prop:className`, `prop:defaultOpen`, `prop:defaultValue`, `prop:dir`, `prop:disabled`, `prop:duration`, `prop:modal`, `prop:onChange`, `composition:asChild-slot`
- **Upstream Evidence Files**: `packages/react/alert-dialog/src/alert-dialog.tsx`, `packages/react/dialog/src/dialog.tsx`, `packages/react/radix-ui/src/alert-dialog.ts`, `packages/react/radix-ui/src/dialog.ts`, `packages/react/select/src/select.tsx`, `packages/react/radix-ui/src/select.ts`

### architecture

Structured as a multi-package workspace (70 package.json manifests) in the "headless" category with 278 source files and TypeScript-first implementation.

- **Signals**: `category:headless`, `monorepo:70-packages`, `unified-layer`, `npm-package-distribution`
- **Upstream Evidence Files**: `philosophy.md`, `package.json`, `packages/core/env-check/package.json`, `packages/core/number/package.json`, `packages/core/primitive/package.json`, `packages/core/rect/package.json`

### state

Uses explicit controlled/uncontrolled state synchronization hooks (DismissableLayer, FocusScope, Portal, Presence, RemoveScroll, Slot, forwardRef, useComposedRefs) across interactive component families.

- **Signals**: `controlled-and-uncontrolled-state`, `primitive:DismissableLayer`, `primitive:FocusScope`, `primitive:Portal`, `primitive:Presence`, `primitive:RemoveScroll`, `primitive:Slot`, `primitive:forwardRef`, `primitive:useComposedRefs`
- **Upstream Evidence Files**: `apps/ssr-testing/app/context-menu/page.tsx`, `apps/storybook/stories/context-menu.stories.tsx`, `packages/react/context-menu/src/context-menu.tsx`, `packages/react/context-menu/src/index.ts`, `packages/react/context/src/create-context.tsx`, `packages/react/context/src/index.ts`

### accessibility

Detected 27 WAI-ARIA attributes/roles and 7 explicit keyboard interaction keys across analyzed components, backed by dedicated focus-scope/focus-trap primitives.

- **Signals**: `aria-autocomplete`, `aria-controls`, `aria-describedby`, `aria-disabled`, `aria-expanded`, `aria-haspopup`, `aria-hidden`, `aria-hide`, `aria-label`, `aria-labelledby`, `key:ArrowDown`, `key:ArrowUp`, `key:End`, `key:Enter`, `key:Escape`, `key:Home`, `dedicated-focus-management`
- **Upstream Evidence Files**: `apps/ssr-testing/app/accessible-icon/page.tsx`, `apps/storybook/stories/accessible-icon.stories.tsx`, `apps/storybook/stories/focus-scope.stories.tsx`, `packages/core/primitive/bench/aria-hidden.page.ts`, `packages/core/primitive/src/aria-hidden.ts`, `packages/react/accessible-icon/src/accessible-icon.tsx`

### interaction

Interaction layer combines dismissable-layer / outside-click handling, portal layering, keyboard triggers (ArrowDown, ArrowUp, End, Enter, Escape, Home).

- **Signals**: `dismissable-layer`, `portal-layering`, `keyboard:ArrowDown`, `keyboard:ArrowUp`, `keyboard:End`, `keyboard:Enter`, `keyboard:Escape`, `keyboard:Home`
- **Upstream Evidence Files**: `packages/react/dismissable-layer/CHANGELOG.md`, `packages/react/dismissable-layer/README.md`, `packages/react/popper/CHANGELOG.md`, `packages/react/popper/README.md`, `packages/react/portal/CHANGELOG.md`, `packages/react/portal/README.md`

### styling

Styling mechanisms detected: css-variables, data-attributes (34 CSS/SCSS files; CSS variables: true; Tailwind: false).

- **Signals**: `css-variables`, `data-attributes`, `css-custom-properties`, `data-state-styling-hooks`

### edgeCases

Edge-case handling signals: RTL/direction support, SSR hydration checks, nested portal/z-index layering, nested overlay dismissal.

- **Signals**: `rtl-direction-support`, `ssr-hydration-testing`, `nested-overlay-portal`
- **Upstream Evidence Files**: `apps/ssr-testing/README.md`, `packages/react/direction/CHANGELOG.md`, `packages/react/direction/README.md`, `apps/ssr-testing/tsconfig.json`, `packages/react/direction/tsconfig.json`, `apps/ssr-testing/package.json`

### testing

Found 61 test files using Vitest + Playwright.

- **Signals**: `runner:vitest`, `runner:playwright-e2e`, `test-files:61`
- **Upstream Evidence Files**: `playwright.config.ts`, `vitest.config.mts`, `e2e/collection.spec.ts`, `e2e/context-menu.spec.ts`, `e2e/dialog.spec.ts`, `e2e/dropdown-menu.spec.ts`

### performance

Performance posture: fine-grained per-package tree-shaking; zero-runtime CSS/Tailwind/unstyled overhead.

- **Signals**: `per-package-treeshaking`, `low-runtime-style-overhead`
- **Upstream Evidence Files**: `package.json`

### documentation

Repository includes 132 Markdown/MDX documentation files, Storybook interactive catalog, and AI agent documentation (AGENTS.md).

- **Signals**: `doc-files:132`, `storybook-catalog`, `ai-agents-guide`
- **Upstream Evidence Files**: `AGENTS.md`, `README.md`, `philosophy.md`, `CODE_OF_CONDUCT.md`, `apps/ssr-testing/README.md`, `packages/core/env-check/CHANGELOG.md`

### evolution

Inspected at commit 25b1c1f207a7 (root package v0.1.0). Maintains explicit release/changelog history.

- **Signals**: `commit:25b1c1f207a7`, `changelog-or-release-docs`, `changesets-versioning`
- **Upstream Evidence Files**: `packages/core/env-check/CHANGELOG.md`, `packages/core/number/CHANGELOG.md`, `packages/core/primitive/CHANGELOG.md`, `packages/core/rect/CHANGELOG.md`, `packages/react/accessible-icon/CHANGELOG.md`, `packages/react/accordion/CHANGELOG.md`

### tradeoffs

Excels at accessibility, keyboard behavior, and asChild slot composition, but requires teams to build their own token, styling, and visual craft layer.

- **Signals**: `category-tradeoff:headless`, `tradeoff:max-visual-control-vs-design-effort`
- **Upstream Evidence Files**: `philosophy.md`, `package.json`, `packages/core/env-check/package.json`, `packages/core/number/package.json`

## Core Component Inventory

| Component | Source Files | Detected Props | ARIA Signals | Keyboard Keys |
|---|---|---|---|---|
| Dialog | `packages/react/alert-dialog/src/alert-dialog.tsx`, `packages/react/dialog/src/dialog.tsx` | as, defaultOpen, modal, onChange, onOpenChange, open | aria-controls, aria-describedby, aria-expanded, aria-haspopup, aria-hide | - |
| Select | `packages/react/select/src/select.tsx`, `packages/react/radix-ui/src/select.ts` | as, asChild, className, defaultOpen, defaultValue, dir | aria-autocomplete, aria-controls, aria-disabled, aria-expanded, aria-hidden | ArrowDown, ArrowUp, End, Enter, Home |
| Tabs | `packages/react/tabs/src/tabs.tsx`, `packages/react/radix-ui/src/tabs.ts` | defaultValue, dir, disabled, onChange, onValueChange, orientation | aria-controls, aria-labelledby, aria-orientation, aria-selected, role=tab | Enter |
| Toast | `packages/react/toast/src/toast.tsx`, `packages/react/radix-ui/src/toast.ts` | defaultOpen, duration, onChange, onOpenChange, open | aria-label, aria-live, role=region, role=status | Escape, Tab |

## Extracted Knowledge Patterns

- **Radix UI Primitives: headless Architecture & Composition** (`radix-primitives-architecture-pattern`): Structured as a multi-package workspace (70 package.json manifests) in the "headless" category with 278 source files and TypeScript-first implementation.
- **Radix UI Primitives: Accessibility & Interaction Discipline** (`radix-primitives-a11y-interaction-pattern`): Detected 27 WAI-ARIA attributes/roles and 7 explicit keyboard interaction keys across analyzed components, backed by dedicated focus-scope/focus-trap primitives.
- **Radix UI Primitives: Styling & Token Extensibility** (`radix-primitives-styling-token-pattern`): Styling mechanisms detected: css-variables, data-attributes (34 CSS/SCSS files; CSS variables: true; Tailwind: false).
- **Radix UI Primitives: Dialog Component Pattern** (`radix-primitives-dialog-pattern`): Dialog exposes 8 detected API props (as, defaultOpen, modal, onChange, onOpenChange, open) with 9 ARIA signals and 0 keyboard hooks.
- **Radix UI Primitives: Select Component Pattern** (`radix-primitives-select-pattern`): Select exposes 15 detected API props (as, asChild, className, defaultOpen, defaultValue, dir) with 15 ARIA signals and 6 keyboard hooks.
- **Radix UI Primitives: Tabs Component Pattern** (`radix-primitives-tabs-pattern`): Tabs exposes 7 detected API props (defaultValue, dir, disabled, onChange, onValueChange, orientation) with 7 ARIA signals and 1 keyboard hooks.

## Decision Rationale

- **Benchmark Adoption Strategy for Radix UI Primitives** (`dec-benchmark-radix-primitives`): Use Radix UI Primitives@25b1c1f207a7 as a redistributable knowledge reference for headless patterns (Dialog, Select, Tabs, Toast).

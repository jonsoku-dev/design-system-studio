# shadcn/ui — Q41 12-Dimension Benchmark Report (v1.0.0)

- **Source ID**: `shadcn-ui`
- **Category**: `source-distribution`
- **Repository / URL**: https://github.com/shadcn-ui/ui.git
- **Inspected Commit**: `e4734c7c1a09272e5fad0713cee2b35979eedad4` (branch `main`)
- **License**: MIT License (`MIT`) — `redistributable-knowledge-only`
- **Redistributable**: `true`
- **Visibility**: `public`

## Summary

Source-distributed component registry combining accessible primitives with Tailwind CSS, CVA variants, and direct code ownership.

## 12-Dimension Q41 Analysis

### api

Analyzed 10 core component families exposing 16 recurring API props (asChild, className, color, defaultValue, disabled, invalid, loading, modal). Supports Slot/asChild delegation.

- **Signals**: `prop:asChild`, `prop:className`, `prop:color`, `prop:defaultValue`, `prop:disabled`, `prop:invalid`, `prop:loading`, `prop:modal`, `prop:onValueChange`, `prop:open`, `composition:asChild-slot`
- **Upstream Evidence Files**: `apps/v4/registry/new-york-v4/ui/button.tsx`, `apps/v4/registry/bases/aria/ui/button.tsx`, `apps/v4/registry/bases/base/ui/button.tsx`, `apps/v4/registry/bases/radix/ui/button.tsx`, `apps/v4/registry/bases/ui-sdk/ui/button.tsx`, `apps/v4/registry/new-york-v4/ui/alert-dialog.tsx`

### architecture

Structured as a multi-package workspace (80 package.json manifests) in the "source-distribution" category with 4396 source files and TypeScript-first implementation.

- **Signals**: `category:source-distribution`, `monorepo:80-packages`, `unified-layer`, `source-registry-distribution`
- **Upstream Evidence Files**: `package.json`, `packages/helpers/package.json`, `packages/react/package.json`, `packages/registry/package.json`, `packages/registry/test/fixtures/config-full/package.json`, `packages/registry/test/fixtures/config-imports-extensions/package.json`

### state

Uses React local/context state hooks (Portal, Slot, createContext, useContext, useId, useState) across interactive component families.

- **Signals**: `react-state-hooks`, `primitive:Portal`, `primitive:Slot`, `primitive:createContext`, `primitive:useContext`, `primitive:useId`, `primitive:useState`
- **Upstream Evidence Files**: `apps/v4/app/(app)/(styles)/sera/empty-state/components/empty-directory.tsx`, `apps/v4/app/(app)/(styles)/sera/empty-state/components/preview-header.tsx`, `apps/v4/app/(app)/(styles)/sera/empty-state/index.tsx`, `apps/v4/examples/aria/attachment-states.tsx`, `apps/v4/examples/aria/context-demo.tsx`, `apps/v4/examples/aria/context-menu-basic.tsx`

### accessibility

Detected 7 WAI-ARIA attributes/roles and 1 explicit keyboard interaction keys across analyzed components.

- **Signals**: `aria-components`, `aria-disabled`, `aria-expanded`, `aria-hidden`, `aria-invalid`, `aria-label`, `role=alertdialog`, `key:Backspace`
- **Upstream Evidence Files**: `apps/v4/app/(view)/preview/font-variables.tsx`, `apps/v4/examples/__components__/aria.tsx`, `apps/v4/examples/aria/accordion-basic.tsx`, `apps/v4/examples/aria/accordion-borders.tsx`, `apps/v4/examples/aria/accordion-card.tsx`, `apps/v4/examples/aria/accordion-demo.tsx`

### interaction

Interaction layer combines component-level event handlers, portal layering, keyboard triggers (Backspace), and motion/animation primitives.

- **Signals**: `portal-layering`, `motion-primitives`, `keyboard:Backspace`
- **Upstream Evidence Files**: `apps/v4/examples/aria/code-block-floating-actions.tsx`, `apps/v4/examples/base/code-block-floating-actions.tsx`, `apps/v4/examples/radix/code-block-floating-actions.tsx`, `apps/v4/registry/bases/aria/examples/sidebar-floating-example.tsx`, `apps/v4/registry/bases/base/examples/sidebar-floating-example.tsx`, `apps/v4/registry/bases/radix/examples/sidebar-floating-example.tsx`

### styling

Styling mechanisms detected: css-variables, cva, data-attributes, tailwind-utilities (70 CSS/SCSS files; CSS variables: true; Tailwind: true).

- **Signals**: `css-variables`, `cva`, `data-attributes`, `tailwind-utilities`, `css-custom-properties`, `data-state-styling-hooks`
- **Upstream Evidence Files**: `apps/v4/content/docs/(root)/tailwind-v4.mdx`, `apps/v4/content/docs/changelog/2025-02-tailwind-v4.mdx`, `packages/registry/test/fixtures/vite-with-tailwind/README.md`, `packages/registry/test/fixtures/config-full/tailwind.config.ts`, `packages/registry/test/fixtures/config-partial/tailwind.config.ts`, `packages/registry/test/fixtures/frameworks/next-app-custom-alias/tailwind.config.ts`

### edgeCases

Edge-case handling signals: RTL/direction support, nested portal/z-index layering.

- **Signals**: `rtl-direction-support`, `nested-overlay-portal`
- **Upstream Evidence Files**: `apps/v4/content/docs/changelog/2026-01-rtl.mdx`, `apps/v4/content/docs/components/aria/direction.mdx`, `apps/v4/content/docs/components/base/direction.mdx`, `apps/v4/content/docs/components/radix/direction.mdx`, `apps/v4/content/docs/rtl/index.mdx`, `apps/v4/content/docs/rtl/next.mdx`

### testing

Found 190 test files using Vitest.

- **Signals**: `runner:vitest`, `test-files:190`
- **Upstream Evidence Files**: `packages/helpers/vitest.config.ts`, `packages/react/vitest.config.ts`, `packages/registry/test/fixtures/frameworks/remix-indie-stack/vitest.config.ts`, `packages/registry/vitest.config.ts`, `packages/shadcn/vitest.config.ts`, `packages/tests/vitest.config.ts`

### performance

Performance posture: fine-grained per-package tree-shaking; zero-runtime CSS/Tailwind/unstyled overhead.

- **Signals**: `per-package-treeshaking`, `low-runtime-style-overhead`
- **Upstream Evidence Files**: `packages/react/src/message-scroller/PERFORMANCE.md`, `apps/v4/registry/bases/aria/blocks/preview-02/cards/stock-performance.tsx`, `apps/v4/registry/bases/base/blocks/preview-02/cards/stock-performance.tsx`, `apps/v4/registry/bases/radix/blocks/preview-02/cards/stock-performance.tsx`, `apps/v4/registry/bases/ui-sdk/blocks/preview-02/cards/stock-performance.tsx`, `packages/react/src/message-scroller/message-scroller.perf.browser.test.tsx`

### documentation

Repository includes 456 Markdown/MDX documentation files, and AI agent documentation (AGENTS.md).

- **Signals**: `doc-files:456`, `ai-agents-guide`, `mcp-docs-integration`
- **Upstream Evidence Files**: `README.md`, `apps/v4/AGENTS.md`, `templates/next-app/AGENTS.md`, `templates/next-monorepo/AGENTS.md`, `CONTRIBUTING.md`, `LICENSE.md`

### evolution

Inspected at commit e4734c7c1a09 (root package v0.0.1). Maintains explicit release/changelog history and automated codemods/migration tooling.

- **Signals**: `commit:e4734c7c1a09`, `changelog-or-release-docs`, `automated-codemods`, `changesets-versioning`
- **Upstream Evidence Files**: `CONTRIBUTING.md`, `apps/v4/content/docs/changelog/2023-06-new-cli.mdx`, `apps/v4/content/docs/changelog/2023-07-javascript.mdx`, `apps/v4/content/docs/changelog/2023-12-new-components.mdx`, `apps/v4/content/docs/changelog/2024-03-blocks.mdx`, `apps/v4/content/docs/changelog/2024-03-breadcrumb-otp.mdx`

### tradeoffs

Provides immediate full source ownership and Tailwind+CVA ergonomics with zero opaque wrapper lock-in, trading away automated semver upgrades in favor of local maintenance.

- **Signals**: `category-tradeoff:source-distribution`, `tradeoff:full-code-ownership-vs-manual-upgrades`
- **Upstream Evidence Files**: `package.json`, `packages/helpers/package.json`, `packages/react/package.json`, `packages/registry/package.json`

## Core Component Inventory

| Component | Source Files | Detected Props | ARIA Signals | Keyboard Keys |
|---|---|---|---|---|
| Button | `apps/v4/registry/new-york-v4/ui/button.tsx`, `apps/v4/registry/bases/aria/ui/button.tsx` | asChild, className, disabled, invalid, size, variant | aria-components, aria-invalid | - |
| Dialog | `apps/v4/registry/new-york-v4/ui/alert-dialog.tsx`, `apps/v4/registry/new-york-v4/ui/dialog.tsx` | className, disabled, size, variant | aria-components, role=alertdialog | - |
| Input | `apps/v4/registry/new-york-v4/ui/input.tsx`, `apps/v4/registry/bases/aria/ui/input.tsx` | className, color, disabled, invalid, placeholder | aria-components, aria-invalid | - |
| Select | `apps/v4/registry/new-york-v4/ui/combobox.tsx`, `apps/v4/registry/new-york-v4/ui/native-select.tsx` | className, color, disabled, invalid, open, placeholder | aria-components, aria-hidden, aria-invalid, aria-label | Backspace |
| Tabs | `apps/v4/registry/new-york-v4/ui/tabs.tsx`, `apps/v4/registry/bases/aria/ui/tabs.tsx` | className, disabled, orientation, variant | aria-components, aria-disabled | - |
| Sheet | `apps/v4/registry/new-york-v4/ui/drawer.tsx`, `apps/v4/registry/new-york-v4/ui/sheet.tsx` | className, disabled, modal, open, side, size | aria-components, aria-hidden | - |
| Toast | `apps/v4/registry/new-york-v4/ui/sonner.tsx`, `apps/v4/registry/bases/aria/ui/sonner.tsx` | className, loading, size, variant | aria-hidden, aria-label | - |
| Card | `apps/v4/registry/new-york-v4/ui/card.tsx`, `apps/v4/registry/bases/aria/ui/card.tsx` | className, size | - | - |
| Table | `apps/v4/registry/new-york-v4/ui/table.tsx`, `apps/v4/registry/bases/aria/ui/table.tsx` | className, color, defaultValue, disabled, loading, onValueChange | aria-components, aria-expanded, aria-label | - |
| Badge | `apps/v4/registry/new-york-v4/ui/badge.tsx`, `apps/v4/registry/bases/aria/ui/badge.tsx` | asChild, className, color, invalid, variant | aria-invalid | - |

## Extracted Knowledge Patterns

- **shadcn/ui: source-distribution Architecture & Composition** (`shadcn-ui-architecture-pattern`): Structured as a multi-package workspace (80 package.json manifests) in the "source-distribution" category with 4396 source files and TypeScript-first implementation.
- **shadcn/ui: Accessibility & Interaction Discipline** (`shadcn-ui-a11y-interaction-pattern`): Detected 7 WAI-ARIA attributes/roles and 1 explicit keyboard interaction keys across analyzed components.
- **shadcn/ui: Styling & Token Extensibility** (`shadcn-ui-styling-token-pattern`): Styling mechanisms detected: css-variables, cva, data-attributes, tailwind-utilities (70 CSS/SCSS files; CSS variables: true; Tailwind: true).
- **shadcn/ui: Button Component Pattern** (`shadcn-ui-button-pattern`): Button exposes 6 detected API props (asChild, className, disabled, invalid, size, variant) with 2 ARIA signals and 0 keyboard hooks.
- **shadcn/ui: Dialog Component Pattern** (`shadcn-ui-dialog-pattern`): Dialog exposes 4 detected API props (className, disabled, size, variant) with 2 ARIA signals and 0 keyboard hooks.
- **shadcn/ui: Select Component Pattern** (`shadcn-ui-select-pattern`): Select exposes 10 detected API props (className, color, disabled, invalid, open, placeholder) with 4 ARIA signals and 1 keyboard hooks.
- **shadcn/ui: Tabs Component Pattern** (`shadcn-ui-tabs-pattern`): Tabs exposes 4 detected API props (className, disabled, orientation, variant) with 2 ARIA signals and 0 keyboard hooks.
- **shadcn/ui: Sheet Component Pattern** (`shadcn-ui-sheet-pattern`): Sheet exposes 8 detected API props (className, disabled, modal, open, side, size) with 2 ARIA signals and 0 keyboard hooks.

## Decision Rationale

- **Benchmark Adoption Strategy for shadcn/ui** (`dec-benchmark-shadcn-ui`): Use shadcn/ui@e4734c7c1a09 as a redistributable knowledge reference for source-distribution patterns (Button, Dialog, Input, Select, Tabs, Sheet, Toast, Card, Table, Badge).

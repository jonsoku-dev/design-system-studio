# MUI Material UI — Q41 12-Dimension Benchmark Report (v1.0.0)

- **Source ID**: `material-ui`
- **Category**: `component`
- **Repository / URL**: https://github.com/mui/material-ui.git
- **Inspected Commit**: `eb5ec306519d879f57f56d2ee104a8ec395fc1b5` (branch `master`)
- **License**: MIT License (`MIT`) — `redistributable-knowledge-only`
- **Redistributable**: `true`
- **Visibility**: `public`

## Summary

Comprehensive React component suite implementing Material Design with theme tokens, slot customization, and enterprise-scale API coverage.

## 12-Dimension Q41 Analysis

### api

Analyzed 10 core component families exposing 28 recurring API props (MenuProps, as, className, color, defaultOpen, defaultValue, disabled, duration). Supports slot/slotProps customization.

- **Signals**: `prop:MenuProps`, `prop:as`, `prop:className`, `prop:color`, `prop:defaultOpen`, `prop:defaultValue`, `prop:disabled`, `prop:duration`, `prop:elevation`, `prop:endIcon`, `composition:slotProps`
- **Upstream Evidence Files**: `packages/mui-material/src/Button/Button.js`, `packages/mui-material/src/Button/Button.d.ts`, `packages/mui-material/src/ButtonBase/ButtonBase.js`, `packages/mui-material/src/ButtonBase/ButtonBase.d.ts`, `packages/mui-material/src/Button/index.js`, `packages/mui-material/src/ButtonBase/index.js`

### architecture

Structured as a multi-package workspace (35 package.json manifests) in the "component" category with 4600 source files and TypeScript-first implementation.

- **Signals**: `category:component`, `monorepo:35-packages`, `unified-layer`, `npm-package-distribution`
- **Upstream Evidence Files**: `package.json`, `packages/mui-icons-material/package.json`, `packages/mui-lab/package.json`, `packages/mui-material-nextjs/package.json`, `packages/mui-material-pigment-css/package.json`, `packages/mui-material/package.json`

### state

Uses explicit controlled/uncontrolled state synchronization hooks (forwardRef, useContext, useControlled, useId, useState) across interactive component families.

- **Signals**: `controlled-and-uncontrolled-state`, `primitive:forwardRef`, `primitive:useContext`, `primitive:useControlled`, `primitive:useId`, `primitive:useState`
- **Upstream Evidence Files**: `packages-internal/core-docs/src/DemoContent/DemoFrameContext.tsx`, `packages-internal/core-docs/src/DemoContext/DemoContext.tsx`, `packages-internal/core-docs/src/DemoContext/index.ts`, `packages-internal/core-docs/src/DocsApp/VersionsContext.ts`, `packages-internal/core-docs/src/PageContext/PageContext.tsx`, `packages-internal/core-docs/src/PageContext/index.ts`

### accessibility

Detected 24 WAI-ARIA attributes/roles and 4 explicit keyboard interaction keys across analyzed components.

- **Signals**: `aria-controls`, `aria-describedby`, `aria-disabled`, `aria-expanded`, `aria-haspopup`, `aria-hidden`, `aria-invalid`, `aria-label`, `aria-labelledby`, `aria-modal`, `key:ArrowDown`, `key:ArrowUp`, `key:Backspace`, `key:Enter`
- **Upstream Evidence Files**: `packages-internal/core-docs/src/codeVariant/codeVariant.tsx`, `packages-internal/core-docs/src/codeVariant/index.ts`, `packages/mui-icons-material/lib/Accessible.js`, `packages/mui-icons-material/lib/Accessible.mjs`, `packages/mui-icons-material/lib/AccessibleForward.js`, `packages/mui-icons-material/lib/AccessibleForward.mjs`

### interaction

Interaction layer combines dismissable-layer / outside-click handling, portal layering, keyboard triggers (ArrowDown, ArrowUp, Backspace, Enter).

- **Signals**: `dismissable-layer`, `portal-layering`, `keyboard:ArrowDown`, `keyboard:ArrowUp`, `keyboard:Backspace`, `keyboard:Enter`
- **Upstream Evidence Files**: `packages/mui-material/src/Popper/BasePopper.tsx`, `packages/mui-material/src/Popper/BasePopper.types.ts`, `packages/mui-material/src/Popper/Popper.tsx`, `packages/mui-material/src/Popper/index.ts`, `packages/mui-material/src/Popper/popperClasses.ts`, `packages/mui-material/src/Portal/Portal.tsx`

### styling

Styling mechanisms detected: css-variables, styled-engine, sx-prop (3 CSS/SCSS files; CSS variables: true; Tailwind: false).

- **Signals**: `css-variables`, `styled-engine`, `sx-prop`, `css-custom-properties`
- **Upstream Evidence Files**: `packages/mui-styled-engine-sc/README.md`, `packages/mui-styled-engine/README.md`, `skills/material-ui-tailwind/AGENTS.md`, `skills/material-ui-tailwind/README.md`, `skills/material-ui-tailwind/SKILL.md`, `skills/material-ui-tailwind/reference.md`

### edgeCases

Edge-case handling signals: RTL/direction support, SSR hydration checks, nested portal/z-index layering, nested overlay dismissal.

- **Signals**: `rtl-direction-support`, `ssr-hydration-testing`, `nested-overlay-portal`
- **Upstream Evidence Files**: `packages/mui-stylis-plugin-rtl/README.md`, `packages/mui-stylis-plugin-rtl/tsconfig.build.json`, `packages/mui-stylis-plugin-rtl/tsconfig.json`, `packages/mui-stylis-plugin-rtl/vitest.config.mts`, `packages/mui-stylis-plugin-rtl/package.json`, `packages/mui-icons-material/lib/AddBusinessRounded.js`

### testing

Found 507 test files using Vitest + Playwright.

- **Signals**: `runner:vitest`, `runner:playwright-e2e`, `test-files:507`
- **Upstream Evidence Files**: `packages-internal/api-docs-builder-core/vitest.config.mts`, `packages-internal/api-docs-builder/vitest.config.mts`, `packages-internal/core-docs/vitest.config.browser.mts`, `packages-internal/core-docs/vitest.config.mts`, `packages-internal/markdown/vitest.config.mts`, `packages-internal/scripts/vitest.config.mts`

### performance

Performance posture: fine-grained per-package tree-shaking; runtime CSS-in-JS (with zero-runtime Pigment option if present).

- **Signals**: `per-package-treeshaking`, `runtime-css-in-js-cost`
- **Upstream Evidence Files**: `packages/mui-material-pigment-css/README.md`, `packages/pigment-css-react/README.md`, `packages/pigment-react/README.md`, `packages/mui-material-pigment-css/tsconfig.build.json`, `packages/mui-material-pigment-css/tsconfig.json`, `packages/mui-material-pigment-css/vitest.config.mts`

### documentation

Repository includes 81 Markdown/MDX documentation files, Storybook interactive catalog, and AI agent documentation (AGENTS.md).

- **Signals**: `doc-files:81`, `storybook-catalog`, `ai-agents-guide`
- **Upstream Evidence Files**: `AGENTS.md`, `README.md`, `skills/material-ui-nextjs/AGENTS.md`, `skills/material-ui-styling/AGENTS.md`, `skills/material-ui-tailwind/AGENTS.md`, `skills/material-ui-theming/AGENTS.md`

### evolution

Inspected at commit eb5ec306519d (@mui/material v10.0.0-alpha.0). Maintains explicit release/changelog history.

- **Signals**: `commit:eb5ec306519d`, `changelog-or-release-docs`
- **Upstream Evidence Files**: `CHANGELOG.md`, `CHANGELOG.old.md`, `CONTRIBUTING.md`, `packages-internal/docs-utils/CHANGELOG.md`, `packages-internal/markdown/CHANGELOG.md`, `packages-internal/scripts/CHANGELOG.md`

### tradeoffs

Provides comprehensive component coverage (slot/slotProps extensibility) and ready-to-ship visual consistency, with higher theming abstraction and runtime style overhead to manage.

- **Signals**: `category-tradeoff:component`, `tradeoff:rich-theming-vs-runtime-weight`
- **Upstream Evidence Files**: `package.json`, `packages/mui-icons-material/package.json`, `packages/mui-lab/package.json`, `packages/mui-material-nextjs/package.json`

## Core Component Inventory

| Component | Source Files | Detected Props | ARIA Signals | Keyboard Keys |
|---|---|---|---|---|
| Button | `packages/mui-material/src/Button/Button.js`, `packages/mui-material/src/Button/Button.d.ts` | as, className, color, disabled, duration, endIcon | aria-disabled, aria-labelledby, role=progressbar | - |
| Dialog | `packages/mui-material/src/Dialog/Dialog.js`, `packages/mui-material/src/Dialog/Dialog.d.ts` | as, className, elevation, fullWidth, open, slotProps | aria-describedby, aria-labelledby, aria-modal, role=dialog, role=none | - |
| Input | `packages/mui-material/src/Input/Input.js`, `packages/mui-material/src/InputBase/InputBase.js` | as, className, color, defaultValue, disabled, duration | aria-describedby, aria-invalid, aria-label | - |
| Select | `packages/mui-material/src/Select/Select.js`, `packages/mui-material/src/Select/SelectInput.js` | MenuProps, as, className, defaultOpen, defaultValue, disabled | aria-controls, aria-describedby, aria-disabled, aria-expanded, aria-haspopup | ArrowDown, ArrowUp, Enter |
| Tabs | `packages/mui-material/src/Tab/Tab.js`, `packages/mui-material/src/Tabs/Tabs.js` | className, color, disabled, duration, fullWidth, onChange | aria-label, aria-labelledby, aria-orientation, aria-selected, role=tab | - |
| Sheet | `packages/mui-material/src/Drawer/Drawer.js`, `packages/mui-material/src/Drawer/Drawer.d.ts` | className, elevation, modal, open, slotProps, slots | aria-modal, role=dialog | - |
| Toast | `packages/mui-material/src/Snackbar/Snackbar.js`, `packages/mui-material/src/Snackbar/Snackbar.d.ts` | className, open, slotProps, slots, sx | - | - |
| Card | `packages/mui-material/src/Card/Card.js`, `packages/mui-material/src/Card/Card.d.ts` | className, elevation, slots, sx, variant | - | - |
| Table | `packages/mui-material/src/Table/Table.js`, `packages/mui-material/src/Table/Table.d.ts` | as, className, color, size, slots, sx | - | - |
| Badge | `packages/mui-material/src/Badge/Badge.js`, `packages/mui-material/src/Chip/Chip.js` | as, className, color, disabled, duration, size | aria-hidden | Backspace |

## Extracted Knowledge Patterns

- **MUI Material UI: component Architecture & Composition** (`material-ui-architecture-pattern`): Structured as a multi-package workspace (35 package.json manifests) in the "component" category with 4600 source files and TypeScript-first implementation.
- **MUI Material UI: Accessibility & Interaction Discipline** (`material-ui-a11y-interaction-pattern`): Detected 24 WAI-ARIA attributes/roles and 4 explicit keyboard interaction keys across analyzed components.
- **MUI Material UI: Styling & Token Extensibility** (`material-ui-styling-token-pattern`): Styling mechanisms detected: css-variables, styled-engine, sx-prop (3 CSS/SCSS files; CSS variables: true; Tailwind: false).
- **MUI Material UI: Button Component Pattern** (`material-ui-button-pattern`): Button exposes 13 detected API props (as, className, color, disabled, duration, endIcon) with 3 ARIA signals and 0 keyboard hooks.
- **MUI Material UI: Dialog Component Pattern** (`material-ui-dialog-pattern`): Dialog exposes 9 detected API props (as, className, elevation, fullWidth, open, slotProps) with 5 ARIA signals and 0 keyboard hooks.
- **MUI Material UI: Select Component Pattern** (`material-ui-select-pattern`): Select exposes 18 detected API props (MenuProps, as, className, defaultOpen, defaultValue, disabled) with 17 ARIA signals and 3 keyboard hooks.
- **MUI Material UI: Tabs Component Pattern** (`material-ui-tabs-pattern`): Tabs exposes 13 detected API props (className, color, disabled, duration, fullWidth, onChange) with 6 ARIA signals and 0 keyboard hooks.
- **MUI Material UI: Sheet Component Pattern** (`material-ui-sheet-pattern`): Sheet exposes 8 detected API props (className, elevation, modal, open, slotProps, slots) with 2 ARIA signals and 0 keyboard hooks.

## Decision Rationale

- **Benchmark Adoption Strategy for MUI Material UI** (`dec-benchmark-material-ui`): Use MUI Material UI@eb5ec306519d as a redistributable knowledge reference for component patterns (Button, Dialog, Input, Select, Tabs, Sheet, Toast, Card, Table, Badge).

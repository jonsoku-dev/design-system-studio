# Headless UI — Q41 12-Dimension Benchmark Report (v1.0.0)

- **Source ID**: `headlessui`
- **Category**: `headless`
- **Repository / URL**: https://github.com/tailwindlabs/headlessui.git
- **Inspected Commit**: `eea57cf46fd6767ed1059012f7073b88eb159fba` (branch `main`)
- **License**: MIT License (`MIT`) — `redistributable-knowledge-only`
- **Redistributable**: `true`
- **Visibility**: `public`

## Summary

Completely unstyled, fully accessible UI primitives designed by Tailwind Labs for seamless Tailwind CSS integration.

## 12-Dimension Q41 Analysis

### api

Analyzed 5 core component families exposing 12 recurring API props (as, defaultValue, disabled, invalid, modal, onChange, open, orientation). Supports slot/slotProps customization.

- **Signals**: `prop:as`, `prop:defaultValue`, `prop:disabled`, `prop:invalid`, `prop:modal`, `prop:onChange`, `prop:open`, `prop:orientation`, `prop:placeholder`, `prop:readOnly`, `composition:slotProps`
- **Upstream Evidence Files**: `packages/@headlessui-react/src/components/button/button.tsx`, `packages/@headlessui-react/src/components/close-button/close-button.tsx`, `packages/@headlessui-react/src/components/dialog/dialog.tsx`, `packages/@headlessui-vue/src/components/dialog/dialog.ts`, `packages/@headlessui-react/src/components/input/input.tsx`, `packages/@headlessui-react/src/components/select/select.tsx`

### architecture

Structured as a multi-package workspace (6 package.json manifests) in the "headless" category with 327 source files and TypeScript-first implementation.

- **Signals**: `category:headless`, `monorepo:6-packages`, `headless-styled-split`, `npm-package-distribution`
- **Upstream Evidence Files**: `package.json`, `packages/@headlessui-react/package.json`, `packages/@headlessui-tailwindcss/package.json`, `packages/@headlessui-vue/package.json`

### state

Uses React local/context state hooks (FocusTrap, Portal, createContext, useContext, useEvent, useId, useReducer, useState) across interactive component families.

- **Signals**: `react-state-hooks`, `primitive:FocusTrap`, `primitive:Portal`, `primitive:createContext`, `primitive:useContext`, `primitive:useEvent`, `primitive:useId`, `primitive:useReducer`, `primitive:useState`
- **Upstream Evidence Files**: `packages/@headlessui-react/src/hooks/use-controllable.ts`, `packages/@headlessui-vue/src/hooks/use-controllable.ts`, `packages/@headlessui-vue/src/internal/stack-context.ts`, `playgrounds/react/page-examples/combobox/combobox-virtual-with-empty-states.tsx`, `packages/@headlessui-react/src/components/button/button.tsx`, `packages/@headlessui-react/src/components/close-button/close-button.tsx`

### accessibility

Detected 24 WAI-ARIA attributes/roles and 12 explicit keyboard interaction keys across analyzed components, backed by dedicated focus-scope/focus-trap primitives.

- **Signals**: `aria-activedescendant`, `aria-autocomplete`, `aria-checked`, `aria-controls`, `aria-describedby`, `aria-disabled`, `aria-expanded`, `aria-haspopup`, `aria-hidden`, `aria-invalid`, `key:ArrowDown`, `key:ArrowLeft`, `key:ArrowRight`, `key:ArrowUp`, `key:End`, `key:Enter`, `dedicated-focus-management`
- **Upstream Evidence Files**: `packages/@headlessui-react/src/components/focus-trap-features/focus-trap-features.tsx`, `packages/@headlessui-react/src/components/focus-trap/focus-trap.tsx`, `packages/@headlessui-react/src/components/keyboard.ts`, `packages/@headlessui-vue/src/components/focus-trap/focus-trap.ts`, `packages/@headlessui-vue/src/keyboard.ts`, `packages/@headlessui-react/src/components/focus-trap/focus-trap.test.tsx`

### interaction

Interaction layer combines component-level event handlers, portal layering, keyboard triggers (ArrowDown, ArrowLeft, ArrowRight, ArrowUp, End, Enter).

- **Signals**: `portal-layering`, `keyboard:ArrowDown`, `keyboard:ArrowLeft`, `keyboard:ArrowRight`, `keyboard:ArrowUp`, `keyboard:End`, `keyboard:Enter`
- **Upstream Evidence Files**: `packages/@headlessui-react/src/components/portal/portal.tsx`, `packages/@headlessui-react/src/hooks/document-overflow/prevent-scroll.ts`, `packages/@headlessui-react/src/internal/floating.tsx`, `packages/@headlessui-react/src/internal/portal-force-root.tsx`, `packages/@headlessui-vue/src/components/portal/portal.ts`, `packages/@headlessui-vue/src/hooks/document-overflow/prevent-scroll.ts`

### styling

Styling mechanisms detected: data-attributes (2 CSS/SCSS files; CSS variables: true; Tailwind: true).

- **Signals**: `data-attributes`, `css-custom-properties`, `data-state-styling-hooks`
- **Upstream Evidence Files**: `packages/@headlessui-tailwindcss/CHANGELOG.md`, `packages/@headlessui-tailwindcss/README.md`, `packages/@headlessui-tailwindcss/jest.config.cjs`, `packages/@headlessui-tailwindcss/tsconfig.json`, `packages/@headlessui-tailwindcss/package.json`, `packages/@headlessui-tailwindcss/scripts/fix-types.cjs`

### edgeCases

Edge-case handling signals: RTL/direction support, SSR hydration checks, nested portal/z-index layering.

- **Signals**: `rtl-direction-support`, `ssr-hydration-testing`, `nested-overlay-portal`
- **Upstream Evidence Files**: `packages/@headlessui-react/src/hooks/document-overflow/prevent-scroll.ts`, `packages/@headlessui-react/src/hooks/use-tab-direction.ts`, `packages/@headlessui-react/src/test-utils/ssr.tsx`, `packages/@headlessui-vue/src/hooks/document-overflow/prevent-scroll.ts`, `packages/@headlessui-vue/src/hooks/use-tab-direction.ts`, `packages/@headlessui-vue/src/test-utils/ssr.ts`

### testing

Found 55 test files using Jest.

- **Signals**: `runner:jest`, `test-files:55`
- **Upstream Evidence Files**: `jest.config.cjs`, `packages/@headlessui-react/jest.config.cjs`, `packages/@headlessui-tailwindcss/jest.config.cjs`, `packages/@headlessui-vue/jest.config.cjs`, `jest/create-jest-config.cjs`, `jest/custom-matchers.ts`

### performance

Performance posture: fine-grained per-package tree-shaking; zero-runtime CSS/Tailwind/unstyled overhead.

- **Signals**: `per-package-treeshaking`, `low-runtime-style-overhead`
- **Upstream Evidence Files**: `package.json`

### documentation

Repository includes 8 Markdown/MDX documentation files.

- **Signals**: `doc-files:8`
- **Upstream Evidence Files**: `README.md`, `CHANGELOG.md`, `packages/@headlessui-react/CHANGELOG.md`, `packages/@headlessui-react/README.md`, `packages/@headlessui-tailwindcss/CHANGELOG.md`, `packages/@headlessui-tailwindcss/README.md`

### evolution

Inspected at commit eea57cf46fd6 (@headlessui/react v2.2.10). Maintains explicit release/changelog history.

- **Signals**: `commit:eea57cf46fd6`, `changelog-or-release-docs`
- **Upstream Evidence Files**: `CHANGELOG.md`, `packages/@headlessui-react/CHANGELOG.md`, `packages/@headlessui-tailwindcss/CHANGELOG.md`, `packages/@headlessui-vue/CHANGELOG.md`, `packages/@headlessui-react/src/hooks/use-quick-release.ts`, `scripts/release-channel.js`

### tradeoffs

Excels at accessibility, keyboard behavior, and zero style lock-in, but requires teams to build their own token, styling, and visual craft layer.

- **Signals**: `category-tradeoff:headless`, `tradeoff:max-visual-control-vs-design-effort`
- **Upstream Evidence Files**: `package.json`, `packages/@headlessui-react/package.json`, `packages/@headlessui-tailwindcss/package.json`, `packages/@headlessui-vue/package.json`

## Core Component Inventory

| Component | Source Files | Detected Props | ARIA Signals | Keyboard Keys |
|---|---|---|---|---|
| Button | `packages/@headlessui-react/src/components/button/button.tsx`, `packages/@headlessui-react/src/components/close-button/close-button.tsx` | disabled | - | - |
| Dialog | `packages/@headlessui-react/src/components/dialog/dialog.tsx`, `packages/@headlessui-vue/src/components/dialog/dialog.ts` | as, open, slots, value | aria-describedby, aria-hidden, aria-labelledby, aria-modal, role=dialog | Escape |
| Input | `packages/@headlessui-react/src/components/input/input.tsx` | disabled, invalid | aria-describedby, aria-invalid, aria-labelledby | - |
| Select | `packages/@headlessui-react/src/components/select/select.tsx`, `packages/@headlessui-react/src/components/combobox/combobox.tsx` | as, defaultValue, disabled, invalid, modal, onChange | aria-activedescendant, aria-autocomplete, aria-checked, aria-controls, aria-describedby | ArrowDown, ArrowLeft, ArrowRight, ArrowUp, End |
| Tabs | `packages/@headlessui-react/src/components/tab/tab.tsx`, `packages/@headlessui-react/src/components/tabs/tabs.tsx` | as, disabled, onChange, orientation, slots, value | aria-controls, aria-hidden, aria-labelledby, aria-orientation, aria-selected | ArrowDown, ArrowLeft, ArrowRight, ArrowUp, End |

## Extracted Knowledge Patterns

- **Headless UI: headless Architecture & Composition** (`headlessui-architecture-pattern`): Structured as a multi-package workspace (6 package.json manifests) in the "headless" category with 327 source files and TypeScript-first implementation.
- **Headless UI: Accessibility & Interaction Discipline** (`headlessui-a11y-interaction-pattern`): Detected 24 WAI-ARIA attributes/roles and 12 explicit keyboard interaction keys across analyzed components, backed by dedicated focus-scope/focus-trap primitives.
- **Headless UI: Styling & Token Extensibility** (`headlessui-styling-token-pattern`): Styling mechanisms detected: data-attributes (2 CSS/SCSS files; CSS variables: true; Tailwind: true).
- **Headless UI: Button Component Pattern** (`headlessui-button-pattern`): Button exposes 1 detected API props (disabled) with 0 ARIA signals and 0 keyboard hooks.
- **Headless UI: Dialog Component Pattern** (`headlessui-dialog-pattern`): Dialog exposes 4 detected API props (as, open, slots, value) with 5 ARIA signals and 1 keyboard hooks.
- **Headless UI: Select Component Pattern** (`headlessui-select-pattern`): Select exposes 12 detected API props (as, defaultValue, disabled, invalid, modal, onChange) with 18 ARIA signals and 12 keyboard hooks.
- **Headless UI: Tabs Component Pattern** (`headlessui-tabs-pattern`): Tabs exposes 6 detected API props (as, disabled, onChange, orientation, slots, value) with 8 ARIA signals and 11 keyboard hooks.

## Decision Rationale

- **Benchmark Adoption Strategy for Headless UI** (`dec-benchmark-headlessui`): Use Headless UI@eea57cf46fd6 as a redistributable knowledge reference for headless patterns (Button, Dialog, Input, Select, Tabs).

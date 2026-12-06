# Magic UI — Q41 12-Dimension Benchmark Report (v1.0.0)

- **Source ID**: `magicui`
- **Category**: `creative`
- **Repository / URL**: https://github.com/magicuidesign/magicui.git
- **Inspected Commit**: `2ef6969696aa8ddea19dbaf9a77536285e318694` (branch `main`)
- **License**: MIT License (`MIT`) — `redistributable-knowledge-only`
- **Redistributable**: `true`
- **Visibility**: `public`

## Summary

Creative, motion-rich UI components and landing-page effects distributed as source snippets built with React, Tailwind CSS, and Motion.

## 12-Dimension Q41 Analysis

### api

Analyzed 2 core component families exposing 9 recurring API props (as, asChild, className, disabled, duration, invalid, radius, size). Supports Slot/asChild delegation.

- **Signals**: `prop:as`, `prop:asChild`, `prop:className`, `prop:disabled`, `prop:duration`, `prop:invalid`, `prop:radius`, `prop:size`, `prop:variant`, `composition:asChild-slot`
- **Upstream Evidence Files**: `apps/www/registry/magicui/animated-subscribe-button.tsx`, `apps/www/registry/magicui/interactive-hover-button.tsx`, `apps/www/registry/magicui/pulsating-button.tsx`, `apps/www/registry/magicui/rainbow-button.tsx`, `apps/www/registry/magicui/ripple-button.tsx`, `apps/www/registry/magicui/shimmer-button.tsx`

### architecture

Structured as a multi-package workspace (2 package.json manifests) in the "creative" category with 367 source files and TypeScript-first implementation.

- **Signals**: `category:creative`, `monorepo:2-packages`, `unified-layer`, `source-registry-distribution`
- **Upstream Evidence Files**: `package.json`

### state

Uses React local/context state hooks (Slot, forwardRef, useState) across interactive component families.

- **Signals**: `react-state-hooks`, `primitive:Slot`, `primitive:forwardRef`, `primitive:useState`
- **Upstream Evidence Files**: `apps/www/components/ui/context-menu.tsx`, `apps/www/registry/magicui/animated-subscribe-button.tsx`, `apps/www/registry/magicui/interactive-hover-button.tsx`, `apps/www/registry/magicui/pulsating-button.tsx`, `apps/www/registry/magicui/rainbow-button.tsx`, `apps/www/registry/magicui/ripple-button.tsx`

### accessibility

Detected 2 WAI-ARIA attributes/roles and 0 explicit keyboard interaction keys across analyzed components.

- **Signals**: `aria-hidden`, `aria-invalid`
- **Upstream Evidence Files**: `apps/www/registry/magicui/animated-subscribe-button.tsx`, `apps/www/registry/magicui/interactive-hover-button.tsx`, `apps/www/registry/magicui/pulsating-button.tsx`, `apps/www/registry/magicui/rainbow-button.tsx`, `apps/www/registry/magicui/ripple-button.tsx`, `apps/www/registry/magicui/shimmer-button.tsx`

### interaction

Interaction layer combines component-level event handlers, and motion/animation primitives.

- **Signals**: `motion-primitives`
- **Upstream Evidence Files**: `apps/www/content/docs/components/floating-3d-particles.mdx`, `apps/www/registry/example/floating-3d-particles-demo-2.tsx`, `apps/www/registry/example/floating-3d-particles-demo.tsx`, `apps/www/registry/magicui/floating-3d-particles.tsx`, `apps/www/registry/magicui/animated-subscribe-button.tsx`, `apps/www/registry/magicui/interactive-hover-button.tsx`

### styling

Styling mechanisms detected: css-variables, cva, data-attributes, motion, tailwind-utilities (1 CSS/SCSS files; CSS variables: true; Tailwind: true).

- **Signals**: `css-variables`, `cva`, `data-attributes`, `motion`, `tailwind-utilities`, `css-custom-properties`, `data-state-styling-hooks`
- **Upstream Evidence Files**: `apps/www/content/blog/install-tailwind-css.mdx`, `apps/www/content/blog/install-tailwind-react.mdx`, `apps/www/content/blog/installing-tailwind-css.mdx`, `apps/www/content/blog/next-js-tailwind.mdx`, `apps/www/content/blog/tailwind-border-radius.mdx`, `apps/www/content/blog/tailwind-cdn-html.mdx`

### edgeCases

Edge-case handling signals: RTL/direction support.

- **Signals**: `rtl-direction-support`
- **Upstream Evidence Files**: `apps/www/registry/example/animated-beam-bidirectional.tsx`, `apps/www/registry/example/animated-beam-unidirectional.tsx`, `apps/www/registry/example/confetti-random-direction.tsx`, `apps/www/registry/magicui/animated-subscribe-button.tsx`, `apps/www/registry/magicui/interactive-hover-button.tsx`, `apps/www/registry/magicui/pulsating-button.tsx`

### testing

Found 1 test files using repository test scripts.

- **Signals**: `test-files:1`
- **Upstream Evidence Files**: `apps/www/registry/magicui/dither.type-test.tsx`

### performance

Performance posture: modular component imports; zero-runtime CSS/Tailwind/unstyled overhead.

- **Signals**: `module-level-imports`, `low-runtime-style-overhead`
- **Upstream Evidence Files**: `apps/www/content/blog/how-to-improve-website-performance.mdx`, `package.json`

### documentation

Repository includes 290 Markdown/MDX documentation files, and AI agent documentation (AGENTS.md).

- **Signals**: `doc-files:290`, `ai-agents-guide`
- **Upstream Evidence Files**: `AGENTS.md`, `README.md`, `CONTRIBUTING.md`, `LICENSE.md`, `apps/www/content/blog/animated-landing-page.mdx`, `apps/www/content/blog/animation-libraries.mdx`

### evolution

Inspected at commit 2ef6969696aa (root package v0.1.0). Maintains explicit release/changelog history.

- **Signals**: `commit:2ef6969696aa`, `changelog-or-release-docs`
- **Upstream Evidence Files**: `CONTRIBUTING.md`, `apps/www/content/docs/templates/changelog.mdx`, `package.json`

### tradeoffs

Delivers high visual craft and motion-rich hero/marketing components (367 source files), but requires strict reduced-motion and accessibility verification before core product adoption.

- **Signals**: `category-tradeoff:creative`, `tradeoff:high-visual-impact-vs-a11y-and-motion-budget`
- **Upstream Evidence Files**: `package.json`

## Core Component Inventory

| Component | Source Files | Detected Props | ARIA Signals | Keyboard Keys |
|---|---|---|---|---|
| Button | `apps/www/registry/magicui/animated-subscribe-button.tsx`, `apps/www/registry/magicui/interactive-hover-button.tsx` | asChild, className, disabled, duration, invalid, radius | aria-hidden, aria-invalid | - |
| Card | `apps/www/registry/magicui/client-tweet-card.tsx`, `apps/www/registry/magicui/magic-card.tsx` | as, className | aria-hidden | - |

## Extracted Knowledge Patterns

- **Magic UI: creative Architecture & Composition** (`magicui-architecture-pattern`): Structured as a multi-package workspace (2 package.json manifests) in the "creative" category with 367 source files and TypeScript-first implementation.
- **Magic UI: Accessibility & Interaction Discipline** (`magicui-a11y-interaction-pattern`): Detected 2 WAI-ARIA attributes/roles and 0 explicit keyboard interaction keys across analyzed components.
- **Magic UI: Styling & Token Extensibility** (`magicui-styling-token-pattern`): Styling mechanisms detected: css-variables, cva, data-attributes, motion, tailwind-utilities (1 CSS/SCSS files; CSS variables: true; Tailwind: true).
- **Magic UI: Button Component Pattern** (`magicui-button-pattern`): Button exposes 8 detected API props (asChild, className, disabled, duration, invalid, radius) with 2 ARIA signals and 0 keyboard hooks.

## Decision Rationale

- **Benchmark Adoption Strategy for Magic UI** (`dec-benchmark-magicui`): Use Magic UI@2ef6969696aa as a redistributable knowledge reference for creative patterns (Button, Card).

# OSS Pattern Runtime Benchmarks (Two-Track Evidence, Headless Chrome CDP)

> Generated: `2026-12-08T22:21:48.996Z` · Viewports: `1440x900` (desktop) & `390x844` (mobile) · Track 1 Upstream Executed: `7/7` · Track 2 Clean-Room Control: `7/7` · Restricted Unexecuted: `2`

This report strictly separates **real upstream OSS source component execution** (compiled in an isolated temporary sandbox from cloned MIT/Apache-2.0 repositories and executed in headless Chrome CDP) from **clean-room reconstructed behavioral specimens** (Studio-authored control HTML models) and **restricted proprietary references** (metadata-only, never downloaded or executed). Zero upstream OSS source code or local workspace paths are shipped inside release `.zip` archives.

## 1. Real Upstream OSS Source Execution & Build Results (Permitted MIT / Apache-2.0)

- **Execution Mode**: `preserved-verified-snapshot` (benchmark workspace available=`false`, executed=`7/7`, unverified=`0/7`).
- **Strict Non-Fallback Policy**: Any permitted OSS library that cannot compile or execute cleanly in isolation is recorded honestly as `unverified-upstream-build` (`executed: false`) with its exact technical reason — clean-room code is never substituted.

| Library | Commit | SPDX | Upstream Component Entries | Evidence Type | Bundle Bytes | DOM Nodes | Interactive | ARIA Roles | Keyboard Checks | Min Contrast | Overflow (D/M) | Avg Frame | Status |
| :--- | :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- | ---: | :---: | ---: | :---: |
| Radix UI Primitives (`radix-primitives`) | `25b1c1f2` | `MIT` | `packages/react/primitive/src/index.ts`, `packages/react/dialog/src/index.ts`, `packages/react/tabs/src/index.ts` | `real-upstream-source-build` | 790691 | 12 | 4 | 4 | Tab:PASS, Dialog:PASS, Tabs:PASS | 17.06:1 | 0px / 0px | 16.67ms | EXECUTED |
| Headless UI (`headlessui`) | `eea57cf4` | `MIT` | `packages/@headlessui-react/src/components/button/button.tsx`, `packages/@headlessui-react/src/components/dialog/dialog.tsx`, `packages/@headlessui-react/src/components/tabs/tabs.tsx` | `real-upstream-source-build` | 847471 | 13 | 4 | 4 | Tab:PASS, Dialog:PASS, Tabs:PASS | 17.06:1 | 0px / 0px | 16.67ms | EXECUTED |
| shadcn/ui (`shadcn-ui`) | `e4734c7c` | `MIT` | `apps/v4/registry/new-york-v4/ui/button.tsx`, `apps/v4/registry/new-york-v4/ui/dialog.tsx`, `apps/v4/registry/new-york-v4/ui/tabs.tsx` | `real-upstream-source-build` | 942260 | 12 | 4 | 4 | Tab:PASS, Dialog:PASS, Tabs:PASS | 17.06:1 | 0px / 0px | 16.67ms | EXECUTED |
| MUI Material UI (`material-ui`) | `eb5ec306` | `MIT` | `packages/mui-material/src/Button/index.js`, `packages/mui-material/src/Dialog/index.js`, `packages/mui-material/src/DialogTitle/index.js`, `packages/mui-material/src/DialogContent/index.js`, `packages/mui-material/src/DialogActions/index.js`, `packages/mui-material/src/Tabs/index.js`, `packages/mui-material/src/Tab/index.js` | `real-upstream-source-build` | 1200458 | 15 | 4 | 5 | Tab:PASS, Dialog:PASS, Tabs:PASS | 4.40:1 | 0px / 0px | 16.67ms | EXECUTED |
| Magic UI (`magicui`) | `2ef69696` | `MIT` | `apps/www/registry/magicui/shimmer-button.tsx`, `apps/www/registry/magicui/interactive-hover-button.tsx`, `apps/www/registry/magicui/ripple-button.tsx`, `apps/www/registry/magicui/hero-video-dialog.tsx` | `real-upstream-source-build` | 1154119 | 31 | 4 | 1 | Tab:PASS, Dialog:FAIL | 17.06:1 | 0px / 0px | 16.67ms | EXECUTED |
| SEED Design (Karrot / Daangn) (`seed-design`) | `cfadc7d7` | `Apache-2.0` | `packages/react/src/components/ActionButton/index.ts`, `packages/react/src/components/Dialog/index.ts`, `packages/react/src/components/Tabs/index.ts`, `packages/css/all.css` | `real-upstream-source-build` | 1439128 | 13 | 4 | 4 | Tab:PASS, Dialog:PASS, Tabs:PASS | 2.94:1 | 0px / 0px | 16.67ms | EXECUTED |
| Astryx (`astryx`) | `74e274b4` | `MIT` | `packages/core/src/Button/index.ts`, `packages/core/src/Dialog/index.ts`, `packages/core/src/TabList/index.ts`, `packages/core/src/reset.css` | `real-upstream-source-build` | 1760212 | 59 | 4 | 6 | Tab:PASS, Dialog:PASS, Tabs:PASS | 5.39:1 | 0px / 0px | 16.67ms | EXECUTED |

### Upstream Build & Execution Notes

- **Radix UI Primitives** (`radix-primitives`, `real-upstream-source-build`): commit `25b1c1f207a7b19afb78864ede88ca09a54b8552`; consoleErrors=`0`; observed roles (`dialog, tab, tablist, tabpanel`). Compiled directly from upstream packages/react/{primitive,dialog,tabs}/src/index.ts with esbuild workspace resolution across internal @radix-ui/* packages and isolated temp react@19 + react-remove-scroll.
- **Headless UI** (`headlessui`, `real-upstream-source-build`): commit `eea57cf46fd6767ed1059012f7073b88eb159fba`; consoleErrors=`0`; observed roles (`dialog, tab, tablist, tabpanel`). Compiled directly from upstream packages/@headlessui-react/src/components/{button,dialog,tabs}/*.tsx with isolated temp react@19, @floating-ui/react, @react-aria/focus, @react-aria/interactions, use-sync-external-store.
- **shadcn/ui** (`shadcn-ui`, `real-upstream-source-build`): commit `e4734c7c1a09272e5fad0713cee2b35979eedad4`; consoleErrors=`0`; observed roles (`dialog, tab, tablist, tabpanel`). Compiled directly from upstream apps/v4/registry/new-york-v4/ui/{button,dialog,tabs}.tsx; aliased peer utility "cn" to standard clsx+tailwind-merge and resolved radix-ui, class-variance-authority, lucide-react from isolated temp sandbox.
- **MUI Material UI** (`material-ui`, `real-upstream-source-build`): commit `eb5ec306519d879f57f56d2ee104a8ec395fc1b5`; consoleErrors=`0`; observed roles (`dialog, none, tab, tablist, tabpanel`). Compiled directly from upstream packages/mui-material/src/{Button,Dialog,Tabs,Tab} with esbuild workspace resolution across @mui/{material,system,utils,private-theming,styled-engine} and isolated temp @emotion/react, @emotion/styled, react-transition-group.
- **Magic UI** (`magicui`, `real-upstream-source-build`): commit `2ef6969696aa8ddea19dbaf9a77536285e318694`; consoleErrors=`0`; observed roles (`button`). Compiled directly from upstream apps/www/registry/magicui/{shimmer-button,interactive-hover-button,ripple-button,hero-video-dialog}.tsx; aliased "@/lib/utils" to standard clsx+tailwind-merge helper (omitting Next.js site metadata helper) with isolated temp motion/react and lucide-react. Magic UI registry has no Tabs primitive (tabsArrowPassed=null).
- **SEED Design (Karrot / Daangn)** (`seed-design`, `real-upstream-source-build`): commit `cfadc7d794762ae6b24305832a867e2324429f50`; consoleErrors=`0`; observed roles (`dialog, tab, tablist, tabpanel`). Compiled directly from upstream packages/react/src/components/{ActionButton,Dialog,Tabs}/index.ts and packages/css/all.css with esbuild workspace resolution across @seed-design/{react-*,css,dom-utils,react-scale-feedback} and isolated temp @radix-ui/* peer utilities.
- **Astryx** (`astryx`, `real-upstream-source-build`): commit `74e274b4a394c3e71eb54a1921f358dc1c488183`; consoleErrors=`0`; observed roles (`img, none, status, tab, tablist, tabpanel`). Copied read-only upstream Astryx repo into isolated temp copy and executed official upstream build scripts: `node scripts/generate-i18n-runtime.mjs`, `node packages/core/scripts/build-pseudo-locale.mjs`, `@astryxdesign/core` Babel+StyleX `build:esm` (`packages/core/babel.config.json`), and `node scripts/build-css.mjs` (`packages/core/dist/astryx.css`), then bundled compiled upstream `packages/core/dist/{Button,Dialog,TabList}/index.js` + `packages/core/src/reset.css` + `packages/core/dist/astryx.css` with zero hand-written stubs.

## 2. Clean-Room Reconstructed Behavioral Specimens (Non-Upstream Control)

Live headless Google Chrome CDP runtime evaluation across 7 Studio-authored clean-room behavioral HTML specimens (non-upstream control baseline; never conflated with real upstream source execution).

- **Non-Upstream Control Boundary**: Every row below is a Studio-authored clean-room HTML behavioral specimen (`evidenceType: clean-room-reconstructed-specimen`) simulating common interaction patterns across all 7 libraries. These rows are a controlled baseline and MUST NOT be conflated with real upstream source execution in Section 1.
- **Overall Control Status**: PASS (7/7 clean-room control specimens passed)
- **Aggregate Summary**: avg DOM nodes `43`, avg rAF frame `16.66ms`, min computed contrast `5.18:1`, keyboard pass `7/7`, reduced-motion pass `7/7`, zero-overflow `7/7`.

| Library | Category | Evidence Type | DOM Nodes | Interactive | ARIA Roles | Keyboard (Tab/Enter/Esc/Arrows) | Min Contrast | Overflow (D/M) | Min Tap | Avg Frame | Reduced Motion | Status |
| :--- | :--- | :--- | ---: | ---: | ---: | :---: | ---: | :---: | ---: | ---: | :---: | :---: |
| Radix UI Primitives (`radix-primitives`) | headless | `clean-room-reconstructed-specimen` | 43 | 7 | 5 | PASS | 7.58:1 | 0px / 0px | 44px | 16.66ms | PASS (0.01ms) | PASS |
| Headless UI (`headlessui`) | headless | `clean-room-reconstructed-specimen` | 43 | 7 | 5 | PASS | 6.70:1 | 0px / 0px | 44px | 16.67ms | PASS (0.01ms) | PASS |
| shadcn/ui (`shadcn-ui`) | source-distribution | `clean-room-reconstructed-specimen` | 43 | 7 | 5 | PASS | 7.73:1 | 0px / 0px | 44px | 16.66ms | PASS (0.01ms) | PASS |
| MUI Material UI (`material-ui`) | component | `clean-room-reconstructed-specimen` | 43 | 7 | 5 | PASS | 5.75:1 | 0px / 0px | 44px | 16.67ms | PASS (0.01ms) | PASS |
| Magic UI (`magicui`) | creative | `clean-room-reconstructed-specimen` | 43 | 7 | 5 | PASS | 5.47:1 | 0px / 0px | 44px | 16.66ms | PASS (0.01ms) | PASS |
| SEED Design (Karrot / Daangn) (`seed-design`) | product | `clean-room-reconstructed-specimen` | 43 | 7 | 5 | PASS | 5.18:1 | 0px / 0px | 48px | 16.66ms | PASS (0.01ms) | PASS |
| Astryx (`astryx`) | component | `clean-room-reconstructed-specimen` | 43 | 7 | 5 | PASS | 7.56:1 | 0px / 0px | 44px | 16.66ms | PASS (0.01ms) | PASS |

### Clean-Room Control Notes

- **Radix UI Primitives** (`radix-primitives`, `clean-room-reconstructed-specimen`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.80ms.
- **Headless UI** (`headlessui`, `clean-room-reconstructed-specimen`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.
- **shadcn/ui** (`shadcn-ui`, `clean-room-reconstructed-specimen`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.
- **MUI Material UI** (`material-ui`, `clean-room-reconstructed-specimen`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.
- **Magic UI** (`magicui`, `clean-room-reconstructed-specimen`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.
- **SEED Design (Karrot / Daangn)** (`seed-design`, `clean-room-reconstructed-specimen`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.
- **Astryx** (`astryx`, `clean-room-reconstructed-specimen`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.

## 3. Restricted Proprietary References (Unexecuted / Metadata-Only, Q44)

- **Strict License Isolation**: Proprietary design systems below are NEVER downloaded, built, executed, or copied into Design System Studio knowledge or release archives (`redistributable: false`, `executed: false`, `0` copied source/token/visual assets).

| Reference | Category | SPDX | Evidence Type | Redistributable | Executed | Copied Assets | Policy Boundary |
| :--- | :--- | :--- | :--- | :---: | :---: | ---: | :--- |
| Toss TDS (Apps in Toss) (`toss-tds`) | product | `PROPRIETARY` | `restricted-reference-unexecuted` | `false` | `false` | 0 | Non-redistributable proprietary reference (Proprietary / Apps in Toss Terms of Use (Non-Redistributable)); never downloaded, built, executed, or copied (Q44). |
| LINE Design System (`line-design-system`) | product | `PROPRIETARY` | `restricted-reference-unexecuted` | `false` | `false` | 0 | Non-redistributable proprietary reference (Proprietary / LINE Corporation Terms of Use (Non-Redistributable)); never downloaded, built, executed, or copied (Q44). |


# OSS Pattern Runtime Benchmarks (Headless Chrome CDP)

> Generated: `2026-12-06T13:52:15.570Z` · Viewports: `1440x900` (desktop) & `390x844` (mobile) · Specimens: `7`

## Methodology & Clean-Room Boundary

Live headless Google Chrome CDP runtime evaluation across 7 clean-room behavioral HTML specimens modeling permitted OSS design system libraries.

- **Permitted OSS Clean-Room Models Only**: All 7 interactive specimens are constructed strictly as clean-room behavioral HTML models from public architectural metadata — zero copied upstream source code and zero restricted proprietary assets.
- **Overall Status**: PASS (7/7 specimens passed all runtime, keyboard, ARIA, contrast, overflow, and reduced-motion checks)
- **Aggregate Summary**: avg DOM nodes `43`, avg rAF frame `16.67ms`, min computed contrast `5.18:1`, keyboard pass `7/7`, reduced-motion pass `7/7`, zero-overflow `7/7`.

## Measured Runtime Comparison Table

| Library | Category | DOM Nodes | Interactive | ARIA Roles | Keyboard (Tab/Enter/Esc/Arrows) | Min Contrast | Overflow (D/M) | Min Tap | Avg Frame | Reduced Motion | Status |
| :--- | :--- | ---: | ---: | ---: | :---: | ---: | :---: | ---: | ---: | :---: | :---: |
| Radix UI Primitives (`radix-primitives`) | headless | 43 | 7 | 5 | PASS | 7.58:1 | 0px / 0px | 44px | 16.66ms | PASS (0.01ms) | PASS |
| Headless UI (`headlessui`) | headless | 43 | 7 | 5 | PASS | 6.70:1 | 0px / 0px | 44px | 16.67ms | PASS (0.01ms) | PASS |
| shadcn/ui (`shadcn-ui`) | source-distribution | 43 | 7 | 5 | PASS | 7.73:1 | 0px / 0px | 44px | 16.67ms | PASS (0.01ms) | PASS |
| MUI Material UI (`material-ui`) | component | 43 | 7 | 5 | PASS | 5.75:1 | 0px / 0px | 44px | 16.66ms | PASS (0.01ms) | PASS |
| Magic UI (`magicui`) | creative | 43 | 7 | 5 | PASS | 5.47:1 | 0px / 0px | 44px | 16.67ms | PASS (0.01ms) | PASS |
| SEED Design (Karrot / Daangn) (`seed-design`) | product | 43 | 7 | 5 | PASS | 5.18:1 | 0px / 0px | 48px | 16.66ms | PASS (0.01ms) | PASS |
| Astryx (`astryx`) | component | 43 | 7 | 5 | PASS | 7.56:1 | 0px / 0px | 44px | 16.67ms | PASS (0.01ms) | PASS |

## Detailed Runtime Notes

- **Radix UI Primitives** (`radix-primitives`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.
- **Headless UI** (`headlessui`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.80ms.
- **shadcn/ui** (`shadcn-ui`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.80ms.
- **MUI Material UI** (`material-ui`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.
- **Magic UI** (`magicui`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.
- **SEED Design (Karrot / Daangn)** (`seed-design`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.
- **Astryx** (`astryx`): ARIA roles verified (banner, tablist, tab, tabpanel, dialog); compositor-only motion=true; max frame delta=16.70ms.


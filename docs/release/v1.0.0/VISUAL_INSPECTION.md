# Design System Studio v1.0.0 — Visual Inspection Report (Antigravity Neon QA)

> **Inspectors**: Antigravity Neon (`m7-packaging-e2e` Pass 1–2 & `m7d-final-sync-and-pack` Pass 3 final QA)  
> **Capture Engine**: Headless Google Chrome CDP (`Page.captureScreenshot`) at Desktop (`1440x900`) and Mobile (`390x844`)  
> **Evidence Directory**: `docs/release/v1.0.0/visual-evidence/` (**30 PNGs**: 23 Studio/direction/docs captures + 7 `render-*.png` Stage 9 captures, strictly excluded from plugin `.zip` archives by `leak-scanner.ts`)

## 1. Visual Defects Found & Fixed During Neon Inspection

Direct visual inspection of Pass 1 PNG captures uncovered three concrete layout/rendering defects that unit tests alone did not catch. All three were fixed in source, covered by automated regression tests, and verified clean in Pass 2 captures:

| # | Severity | Affected Captures | Defect Observed (Pass 1) | Root Cause & Fix Applied | Regression Guard |
| --- | --- | --- | --- | --- | --- |
| 1 | **Critical** | `direction-a-mobile.png`, `direction-b-mobile.png`, `direction-c-mobile.png`, `direction-c-desktop.png` | All 3 generated Directions clipped ~60% off the right edge on `390x844` mobile; Direction C footer rendered duplicated `"Direction Direction C"`. | `packages/design-intelligence/src/directions.ts` emitted `<meta name="viewport" content="width=1280">` instead of `width=device-width`, defeating `@media (max-width: 640px)`. Fixed viewport meta, added mobile grid/wrapping rules, and removed duplicate `"Direction "` prefix. | `directions-artifacts-evaluator.test.ts` + hard `scrollWidth <= window.innerWidth + 2` assertion in `scripts/verify-studio-browser.mjs`. |
| 2 | **Critical** | `studio-*-mobile.png` (`390x844`) | Fixed 3-column grid (`224px 1fr 310px`) crushed the center canvas to `0px` and overlapped the topbar at `390x844`. | Added `@media (max-width: 900px)` responsive layout in `packages/studio-app/src/ui-html.ts` converting `.left-rail` into a horizontal scrollable tab strip and stacking `.center-canvas` and `.right-inspector` full-width. | `studio-app.test.ts` (`@media (max-width: 900px)` assertion) + Pass 2 mobile PNG re-inspection. |
| 3 | **Moderate** | `studio-foundations-desktop.png`, `studio-benchmarks-desktop.png` | Foundations `<label class="field">` split `Brand Primary Color (#0f766e)` across 3 lines; long GitHub URLs in Benchmark `.source-card` overflowed card right edges. | Wrapped label header text in `<span>` and added `overflow-wrap: anywhere; word-break: break-word;` on `.source-card code` in `packages/studio-app/src/ui-html.ts`. | `studio-app.test.ts` (`overflow-wrap: anywhere` assertion) + Pass 2 desktop PNG re-inspection. |

---

## 2. Per-Screenshot Findings (Pass 2 Verified)

### A. Generated Directions A, B, and C (`ja-JP` Beauty Commerce)

All three candidates render identical Japanese beauty commerce copy (`素肌に溶け込む、透明感ルージュとセラム`, `シルキーグロウ リップティント 04`, `ボタニカル デュー セラム`, `ソフトベール クッションファンデ`) while demonstrating genuine non-color structural, typographic, elevation, and spatial divergence:

| Capture | Viewport | Visual & Structural Assessment | Status |
| --- | --- | --- | --- |
| [direction-a-desktop.png](./visual-evidence/direction-a-desktop.png) | `1440x900` | Editorial warm porcelain surface (`#FCF9F6`), high-contrast serif display typography, asymmetric 2-column hero with right-hand editorial spec plate (`editorial-asymmetric-magazine`, `airy 28px`, `flat-hairline`), warm terracotta primary CTA (`#9A4A3B`), crisp hairline dividers. | PASS |
| [direction-a-mobile.png](./visual-evidence/direction-a-mobile.png) | `390x844` | Clean single-column vertical stack with zero horizontal overflow (`scrollWidth <= 390px`); viewport controls wrap cleanly, serif heading and editorial plate remain well-padded and legible. | PASS |
| [direction-b-desktop.png](./visual-evidence/direction-b-desktop.png) | `1440x900` | Distinct modular e-commerce structure: top 3-KPI price strip (`¥2,970`, `¥4,400`, `¥3,850`), centered rounded hero with pill buttons (`#261E1B` solid + subtle outline), and 3-column elevated soft-shadow product cards with star ratings. | PASS |
| [direction-b-mobile.png](./visual-evidence/direction-b-mobile.png) | `390x844` | Clean vertical stacking of KPI strip and centered hero; zero clipping; pill CTAs stay side-by-side inside viewport with generous touch height. Minor note: narrow mobile tab label `リップ` wraps vertically inside its tab chip (`white-space: nowrap` could tighten it further in a future polish pass). | PASS |
| [direction-c-desktop.png](./visual-evidence/direction-c-desktop.png) | `1440x900` | Distinct tactile rail-split workspace (`compact-rail-split`): sticky left navigation rail with full-pill dark CTA buttons, high-contrast black borders with subtle offset shadow, right-hand dense tabular list with inline price + action pills. Footer cleanly displays `Direction C · タッチ&スウォッチ・レールスタジオ`. | PASS |
| [direction-c-mobile.png](./visual-evidence/direction-c-mobile.png) | `390x844` | Left rail cleanly stacks above the hero and product list with zero horizontal overflow; pill controls and border framing preserve Direction C's tactile character on mobile. | PASS |

### B. Generated Docs Site & Service Examples

| Capture | Viewport | Visual & Structural Assessment | Status |
| --- | --- | --- | --- |
| [docs-site-desktop.png](./visual-evidence/docs-site-desktop.png) | `1440x900` | Branded `Lume UI` documentation site carrying the warm porcelain palette, editorial serif headings, sticky left sidebar with filter input & section nav, Interactive Playground (variant selector, motion speed slider, dark mode toggle, live button stage, dark syntax JSX snippet + Copy JSX button). High readability and contrast. | PASS |
| [example-desktop.png](./visual-evidence/example-desktop.png) | `1440x900` | Clean 3-column desktop service example screen with brand mark, primary CTA (`次へ進む`), and localized yen formatting (`¥14,500 (税込)`). Note: sample cards currently display the first 3 spec components (`FocusRing`, `VisuallyHidden`, `Portal`); prioritizing domain-category components (`ShadeSwatch`, `ProductCard`) is a non-blocking polish opportunity. | PASS |
| [example-mobile.png](./visual-evidence/example-mobile.png) | `390x844` | Responsive single-column stacking with crisp typography, adequate padding, and zero horizontal overflow. | PASS |

### C. Local Studio Authoring Workbench (All 7 Tabs — Desktop `1440x900` & Mobile `390x844`)

| Tab / Captures | Visual & Functional Assessment | Status |
| --- | --- | --- |
| **1. Generate & Remix** — [desktop](./visual-evidence/studio-generate-desktop.png) · [mobile](./visual-evidence/studio-generate-mobile.png) | Dark high-contrast workbench shell clearly distinct from consumer docs site (Q23); active bundle banner, diversity check badge (`Color-only clone: false`), embedded live direction cards, and right-hand Live Inspector render crisply. Mobile collapses cleanly to a horizontal tab bar + full-width authoring form. | PASS |
| **2. Foundations & Motion** — [desktop](./visual-evidence/studio-foundations-desktop.png) · [mobile](./visual-evidence/studio-foundations-mobile.png) | Live light preview stage with `#0f766e` primary CTA, `14px` radius, `Reduced Motion Active (<= 10ms clamp: 0ms)` indicator, motion puck track, clean 4x2 control grid including Q38 `Playback Speed` (`2.0x`/`1.0x`/`0.5x`/`0.25x`) selector, and single-line token labels (`Brand Primary Color (#0f766e)`, `Border Radius (14px)`). Pass 3 verified clean on Desktop and Mobile (`0px` overflow). | PASS |
| **3. Components & Diff** — [desktop](./visual-evidence/studio-components-desktop.png) · [mobile](./visual-evidence/studio-components-mobile.png) | Left categorized component catalog (14 components, 5 patterns, 6 domain), dotted stage preview with live variant/state selectors, Recent SSOT Changes & Diff log, and synced right-hand Inspector. | PASS |
| **4. Graph SSOT Explorer** — [desktop](./visual-evidence/studio-graph-desktop.png) · [mobile](./visual-evidence/studio-graph-mobile.png) | Summary stat cards reflecting the synced Triple-Graph SSOT (323 base project+knowledge nodes + active design-system spec projection), status filter chips, Korean NL query bar + result callout, and color-coded URN list. | PASS |
| **5. Benchmarks & Knowledge** — [desktop](./visual-evidence/studio-benchmarks-desktop.png) · [mobile](./visual-evidence/studio-benchmarks-mobile.png) | Summary cards (`1.0.0`, `9 Sources`, `7 Redistributable`, `2 Reference-Only`), 3x3 card grid clearly distinguishing green OSS knowledge badges from amber `Reference-Only · redistributable: false` badges for `Toss TDS` and `LINE Design System`, with clean URL wrapping inside every card. | PASS |
| **6. Figma & Integrations** — [desktop](./visual-evidence/studio-integrations-desktop.png) · [mobile](./visual-evidence/studio-integrations-mobile.png) | Explicit permission checkboxes (`readEnabled`, `writeEnabled`, `liveSyncEnabled`), live-sync status banner, unresolved SSOT merge conflict card (`tokens.radius.md` with `Accept Figma (16px)` / `Accept Code (8px)`), built-in + registered custom extensions, and Q26 AI Consumer Audit violations list. | PASS |
| **7. Self-Improvement & Approvals** — [desktop](./visual-evidence/studio-approvals-desktop.png) · [mobile](./visual-evidence/studio-approvals-mobile.png) | Q62 Approval Report card with `on_hold` status badge, problem/root-cause analysis, before/after metrics table, remaining risks, 5 decision buttons, Q66 longitudinal cohort comparison table (`1.0.0 -> 1.1.0`, green `improved` badges), and Q67 Scope B Opt-In toggle. | PASS |

### D. Stage 9 Chrome Culture, Typography & Attribution-Stripped Blind Comparison (`render-*.png`, Pass 3 Verified)

Direct visual inspection of all 7 Stage 9 (`scripts/verify-render-eval.mjs`) PNG captures confirmed zero horizontal overflow, zero clipping, clean typography hierarchy, localized currency/date formatting, and strict attribution stripping:

| Capture | Viewport | Visual & Structural Assessment | Status |
| --- | --- | --- | --- |
| [render-culture-ko-desktop.png](./visual-evidence/render-culture-ko-desktop.png) | `1440x900` | Korean fintech (`한결 페이`) with deep emerald CTA (`안전 송금 진행하기`), crisp `Pretendard Variable` stack, `word-break: keep-all`, tabular `₩12,480,000` / `₩1,250,000` KPI cards, and Korean date format `2026.12.06 (일)`. | PASS |
| [render-culture-ko-mobile.png](./visual-evidence/render-culture-ko-mobile.png) | `390x844` | Clean single-column vertical stack with full-width primary/secondary CTAs, legible Korean wrapping (`keep-all`), 2-up balance cards with zero overflow, and balanced vertical rhythm. | PASS |
| [render-culture-ja-desktop.png](./visual-evidence/render-culture-ja-desktop.png) | `1440x900` | Japanese skincare (`静謐スキンケア`) with warm plum primary CTA (`カートに追加する`), refined serif display heading paired with `Noto Sans JP` body, `line-break: strict`, tax-inclusive `¥6,820` (`税込`) + `340 pt` cards, and `2026年12月6日 (日)`. | PASS |
| [render-culture-ja-mobile.png](./visual-evidence/render-culture-ja-mobile.png) | `390x844` | Clean mobile stack preserving Japanese editorial restraint, crisp full-width CTA buttons, well-spaced tax-inclusive price and points cards, and zero horizontal overflow. | PASS |
| [render-culture-en-desktop.png](./visual-evidence/render-culture-en-desktop.png) | `1440x900` | English enterprise treasury (`Meridian Ledger`) in dense high-contrast navy (`Approve Batch Payout`), `IBM Plex Sans` typography, tabular `$482,910.00` & `99.4%` metrics, `Dec 6, 2026` formatting, and crisp 3-column metadata strip. | PASS |
| [render-culture-en-mobile.png](./visual-evidence/render-culture-en-mobile.png) | `390x844` | Clean responsive stacking with high-contrast navy CTA buttons, readable line lengths, well-aligned tabular liquidity/SLA KPIs, and zero clipping or overflow. | PASS |
| [render-blind-comparison-desktop.png](./visual-evidence/render-blind-comparison-desktop.png) | `1440x900` | Dark-framed 2x2 blind comparison board (`Candidate A–D`) rendering identical `Quarterly Settlement Overview` (`$128,450.00` / `$14,200.00`) across 4 distinct visual systems with zero library/brand attribution leaked, explicit `AI Score` + `Human: pending` badges, and Chrome-measured contrast/hierarchy/overflow/tap-target readouts under every card. | PASS |

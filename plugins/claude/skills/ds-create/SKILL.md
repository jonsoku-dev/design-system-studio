---
name: ds-create
description: Create a new design system end-to-end from natural language with Anti-Slop direction archetypes, DESIGN.md declaration, Tailwind v4 + shadcn/ui single-source tokens, 67-check contract audit, and optional user-opt-in-only npm packaging.
---

# Create a Design System (`ds-create`)

Follow this progressive, anti-slop workflow to turn any natural-language request—from a vague vibe to a detailed specification—into a complete, original, WCAG 2.2 AA grounded design system.

## Step 0: When the Project Already Has Designs
Use this when the user has no design system yet but has screens, code, a live site, Figma files or screenshots, or asks to keep the current look.
1. Call `dss_adopt_existing_design` with every source the user has: `{kind: "code"}` for this project, `{kind: "url", url}` for a live site, `{kind: "figma", path}` for a Figma file, Variables or DTCG/Tokens Studio JSON export, and `{kind: "image", path}` for PNG screenshots. For a JPEG screenshot or a Figma frame you can only see, look at it and pass the colors, fonts, radii and components you see as `{kind: "observed", ...}`.
2. Show the user `foundation.mapping` (which existing values become which tokens), `foundation.components` and `foundation.unresolved`. Ask before continuing if the brand color looks wrong.
3. Continue with the steps below. Pass `useExistingDesign: true` to `dss_generate_system`, and the `locale` the tool suggests. The result lists each token's `cssVar`, so the user can replace old values in their code.

## Step 1: 5-Level Intake & Interview
1. Call `dss_classify_and_interview` with the user's prompt (and optional `references` ingested safely via `dss_ingest_references`).
2. Respect the classified level:
   - **Level 1–3** (abstract / service / reference): Default to `guided` mode (3–7 focused questions). Collect answers until `readyToGenerate` is true.
   - **Level 4–5** or `autonomous` mode: Proceed directly using the generated `brief`.
3. Resolve saved preferences via `dss_preferences` (`action: "resolve"`) respecting scope isolation.

## Step 2: Domain, License-First & Benchmark Research
1. Call `dss_research_domain` / `dss_research` with the brief (use `offline: true` when network access is restricted).
2. Apply **Principle 4 (License-First)**: classify any benchmarked external kit honestly (`MIT` vs `GPL-3.0` vs `Commons Clause` vs `Split` vs `Pro` vs `Credit-metered` vs `Unverified` fail-closed).
3. Inspect component tradeoffs with `dss_benchmark_query` or `dss_benchmark_compare` (`Button`, `Dialog`, `Input`, `Sheet`, `Tabs`).

## Step 3: Propose 3 Structurally Distinct Archetype Directions
1. Call `dss_propose_directions` with the brief (and optional `outDir` to save interactive desktop/mobile HTML prototypes).
2. Present 3 domain-matched **archetypes** chosen from the 7 named schools (`atelier`, `ledger`, `press`, `instrument`, `nordic`, `brutalist`, `glass`)—each with a declared `visualSchool`, `designThesis`, and `forbiddenCliches`.
3. Verify `diversity.valid === true`, zero leaked debug strings (`<dt>Grammar</dt>`), zero indigo/violet-pink gradient slop, and zero floating blur orbs.

## Step 4: Remix & Emotional Feedback Loop
1. Combine favored atmosphere, typography, buttons, cards, layout, colors, and motion via `dss_remix_directions` and report resolved style conflicts.
2. Translate subjective cues ("너무 AI 같아", "좀 더 일본 서비스스럽게", "쫀득한 인터랙션", "답답해") via `dss_apply_feedback`, showing concrete token/layout/motion deltas and CSS diff.

## Step 5: Generate Full Bundle (`DESIGN.md` + Tailwind v4 + shadcn/ui) & Proof-Gate Audit
1. Call `dss_generate_system` with the chosen `directionId`, `scale` (`adaptive` default), `distribution` (`source-copy`, `package`, or `registry`), `outDir`, and `systemName` whenever the user specifies a brand or system name. The proposed brief carries over with `directionId`. Repeat the project's `systemName` or `brief.projectId` on later calls. That is enough to continue it, with its brief, chosen direction and feedback. Give each separate project its own.
2. Confirm the bundle emits:
   - `DESIGN.md` (mandatory direction protocol — missing `DESIGN.md` = `Draft (no DESIGN.md)`)
   - `tokens/tokens.css` + `tokens/tailwind-v4.css` (`@theme` + shadcn CSS custom properties from the same `--dss-*` SSOT)
   - `components.json` + `registry/shadcn-registry.json` (name-based composable units)
   - `spec/anti-slop-audit.json` (6-Contract, 67-Check ledger: `D12/S12/W10/A12/M10/E11`, `25` automated + `42` evidence)
   - `docs-site/index.html` (branded documentation site and interactive playground)
   - Domain-native `examples/desktop.html` and `examples/mobile.html` (zero raw primitive card dumps like `FocusRing` / `Portal`).
3. Run quality verification respecting workflow modes (`during`, `after`, `ask`):
   - `dss_evaluate_design` (`includeRoleCritique: true`), `dss_check_cliches`, `dss_auto_improve_design`
   - Report honest verdict (`PASS` / `PASS WITH WAIVERS` / `FAIL` / `INCOMPLETE`). Never claim `PASS` until 4-width Chrome evidence (`320px`, `768px`, `1440px`, `1920px` with `0px` horizontal overflow), computed contrast, and keyboard verification are captured.

## Step 6: Optional npm Packaging (Strict User-Opt-In-Only Publish Gate)
- Generated `package` bundles default to `"private": true` with `tsconfig.build.json`, `README.md`, `LICENSE`, and `.npmignore`.
- You MAY prepare the package and run a read-only dry-run plan via `dss_npm_publish` (`dryRun: true`).
- **NEVER execute a live `npm publish`** unless the human user explicitly requests it and provides human confirmation (`dryRun: false`, `userExplicitlyApproved: true`, human `approvedBy`, and `confirmationToken`).

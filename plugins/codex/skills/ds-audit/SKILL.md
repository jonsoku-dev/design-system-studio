---
name: ds-audit
description: Codex workflow to audit UI and design systems with the 6-Contract 67-Check Anti-Slop framework, DESIGN.md validation, License-First triage, Read-Approve-Attach skill risk scanning, codebase extraction, AI consumer checks, and migration guides.
---

# Audit & Extract Design Systems (`ds-audit` · Codex)

Use this workflow to audit UI quality honestly, validate `DESIGN.md`, extract tokens/components from existing code, triage external licenses/skills, or prepare version upgrades.

## 1. Anti-Slop 6-Contract, 67-Check Audit & Workflow Modes
- Choose workflow mode explicitly:
  - `after` (default): read-only audit report with zero file mutations.
  - `during`: inline checkpoint evaluation while authoring.
  - `ask`: present planned dry-run mechanical fixes (`dryRun: true`) and apply only after explicit approval.
- Verify **`DESIGN.md`** first: a missing or incomplete `DESIGN.md` forces `Draft (no DESIGN.md)` and blocks ship-ready status.
- Evaluate all **67 checks** across **6 contracts**:
  - `D01..D12` **Direction** (12 checks: `DESIGN.md`, named archetype from `atelier`/`ledger`/`press`/`instrument`/`nordic`/`brutalist`/`glass`, visual school, forbidden clichés, WCAG 2.2 AA grounding)
  - `S01..S12` **Structure** (12 checks: zero indigo/violet-pink gradient slop, zero blur orbs, zero uniform 3-card bloat, zero leaked debug schema strings, semantic landmarks, 4-width responsive rhythm)
  - `W01..W10` **Writing** (10 checks: domain-authentic copy, zero leaked primitive names like `FocusRing`/`Portal`, concrete action verbs, honest status labels)
  - `A01..A12` **Accessibility** (12 checks: WCAG 2.2 AA contrast `>=4.5:1`, `:focus-visible`, `>=44px` touch targets, `<html lang>`, ARIA, keyboard & zoom verification)
  - `M01..M10` **Motion & Media** (10 checks: `prefers-reduced-motion`, compositor-only transitions, glass blur/layer budget `<=12px`/`<=2 layers`, real inline SVG visual plates)
  - `E01..E11` **Evidence Gate** (11 checks: 4-width Chrome captures `320px`/`768px`/`1440px`/`1920px`, `0px` horizontal overflow at each width, computed contrast, live keyboard & visual review)
- **Honest Verdict Rule (`25` automated + `42` evidence)**:
  - Missing evidence is ALWAYS `UNVERIFIED`, never `PASS`.
  - Overall verdicts: `PASS`, `PASS WITH WAIVERS` (fails under `strict: true`), `FAIL`, or `INCOMPLETE`. Structured waivers require `{ ruleId, scope, reason, expiresAt }`.

## 2. License-First & Skill Install Safety Audit (Principles 4 & 5)
- Triage external dependencies honestly into `mit-permissive`, `copyleft-gpl`, `commons-clause`, `split-license`, `proprietary-pro`, `credit-metered`, or `unverified` (fail-closed when full license text is absent).
- Inspect third-party skills/scripts before attaching (`Read-Approve-Attach`): flag remote auto-fetch/execute instructions, local shell execution authority, paid credit dependencies, and restrictive licenses.

## 3. Extract & Audit Project Violations (Q4 / Q8 / Q26)
- Run `dss_extract_codebase` (or `node ./runtime/cli.mjs extract --project-dir <dir> --out <spec.json>`) to surface extracted tokens, components, and inconsistencies.
- Run `dss_audit_project` (or `node ./runtime/cli.mjs audit --project-dir <dir> --spec <spec.json>`) to report exact `filePath:line` violations and `--dss-*` / Tailwind v4 `@theme` replacements.
- Call `dss_ai_consume` (`discover` -> `principles` -> `search` -> `compose` -> `audit` -> `missing`) for consuming agents.

## 4. Quality, Clichés, Similarity, Blind Comparison & Migration Guides (Q29–Q33 / Q49)
- `dss_evaluate_design`: 12-dimension purpose-weighted score + mandatory accessibility floor.
- `dss_check_cliches` & `dss_check_similarity`: context-grounded AI cliché and 6-axis monochrome silhouette similarity checks.
- `dss_blind_compare`: attribution-scrubbed fair evaluation separating AI vs human ratings.
- `dss_generate_migration`: diff `oldSpec` and `newSpec` for breaking changes, codemod hints, and Markdown migration docs.

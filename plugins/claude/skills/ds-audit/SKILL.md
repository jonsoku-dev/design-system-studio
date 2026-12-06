---
name: ds-audit
description: Extract a draft design system from an existing codebase, audit a project for token/component violations, inspect accessibility and AI clichés, check structural similarity, run AI consumer compliance checks, and generate version migration guides.
---

# Audit & Extract Design Systems (`ds-audit`)

Use this workflow when working with an existing codebase, verifying AI-generated UI compliance, or preparing version upgrades.

## 1. Extract from Existing Codebase (Q4)
- Call `dss_extract_codebase` with `projectDir` (and optional `outPath`).
- Report extracted tokens, components, and styling inconsistencies (`duplicate-near-color`, `hardcoded-radius`, `unstandardized-font`).
- Offer to refine the draft spec via `dss_edit_ssot` or `dss_apply_feedback`.

## 2. Audit Project Against Approved Spec (Q8 / Q26)
- Call `dss_audit_project` with `projectDir` and `specPath` (or active spec).
- Group violations clearly by severity (`error` vs `warning`):
  - `raw-color-literal`
  - `hardcoded-radius`
  - `inline-untokenized-style`
  - `disallowed-component-duplication`
- Provide concrete `--dss-*` token and component reuse replacements.

## 3. AI Consumer Protocol & Missing Components (Q26 / Q27)
- When another AI agent or feature flow consumes a design system, call `dss_ai_consume`:
  1. Discover available systems (`discover`)
  2. Inspect principles & ownership boundaries (`principles`)
  3. Search existing components before creating anything new (`search`)
  4. Compose using allowed tokens (`compose`)
  5. Audit usage for violations (`audit`)
  6. For missing capabilities, evaluate `C -> D` (`missing`): compose existing first, keep one-offs project-local, or submit a shared-system proposal requiring approval.

## 4. Design Quality, Cliché & Similarity Checks (Q29–Q33 / Q49)
- `dss_evaluate_design`: 12-dimension purpose-weighted evaluation with hard accessibility floor.
- `dss_check_cliches`: Context-aware AI cliché check.
- `dss_check_similarity`: Monochrome silhouette, typography, density, layout, motion, and graphic comparison (honoring private org boundaries).
- `dss_blind_compare`: Attribution-stripped fair comparison separating AI and human scores.

## 5. Migration Guide Generation (Q8 / Q25)
- Call `dss_generate_migration` comparing `oldSpec` / `newSpec` (or revision history) to produce breaking change lists, token/prop/variant diffs, codemod hints, and Markdown migration docs.

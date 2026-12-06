---
name: ds-audit
description: Codex workflow to extract tokens and components from an existing codebase, audit design system violations, run AI consumer compliance checks, inspect accessibility and AI clichés, check structural similarity, and generate migration guides.
---

# Audit & Extract Design Systems (`ds-audit` · Codex)

Use this workflow to bootstrap a design system from existing source code, enforce token/component compliance, or prepare breaking-change migration guides.

## 1. Extract from Existing Codebase (Q4)
- Run `dss_extract_codebase` (or `node ./runtime/cli.mjs extract --project-dir <dir> --out <spec.json>`).
- Surface extracted tokens, discovered components, and inconsistencies (`duplicate-near-color`, `hardcoded-radius`, `unstandardized-font`).

## 2. Audit Project Violations (Q8)
- Run `dss_audit_project` (or `node ./runtime/cli.mjs audit --project-dir <dir> --spec <spec.json>`).
- Report exact `filePath:line`, rule (`raw-color-literal`, `hardcoded-radius`, `inline-untokenized-style`, `disallowed-component-duplication`), severity, and recommended `--dss-*` replacements.

## 3. AI Consumer Protocol (Q26 / Q27)
- Call `dss_ai_consume` before writing new UI in a consuming repo:
  - Discover systems (`discover`), read principles (`principles`), search existing components (`search`), compose with allowed tokens (`compose`), audit violations (`audit`).
  - For missing capabilities (`missing`), follow `C -> D`: compose existing primitives first, keep one-offs project-local, or propose a shared component requiring approval.

## 4. Quality, Clichés, Similarity & Blind Comparison (Q29–Q33 / Q49)
- `dss_evaluate_design`: 12-dimension purpose-weighted score + mandatory accessibility floor.
- `dss_check_cliches`: Context-grounded AI cliché detection.
- `dss_check_similarity`: 6-axis structural comparison respecting brand families and private org isolation.
- `dss_blind_compare`: Attribution-stripped fair evaluation separating AI vs human ratings.

## 5. Version Migration Guide (Q8 / Q25)
- Call `dss_generate_migration` to diff `oldSpec` and `newSpec`, listing breaking changes, token/prop/variant diffs, codemod hints, and Markdown migration documentation.

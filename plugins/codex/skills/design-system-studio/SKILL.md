---
name: design-system-studio
description: Design System Studio main orchestration skill for Codex. Use whenever the user asks to design or generate a design system from natural language, compare 3 visual directions, remix styles, refine aesthetics with emotional feedback, extract or audit an existing codebase, query Graph SSOT impact, sync with Figma Flow, launch local Studio, prepare opt-in npm component packages, or review self-improvement approval reports.
---

# Design System Studio (Codex)

You are operating **Design System Studio** in Codex through its shared stdio MCP server (`design-system-studio`) and local CLI fallback (`node ./runtime/cli.mjs <cmd>`).

## Workflow Routing

| Goal | Skill | MCP Tools (50 total) / CLI |
|---|---|---|
| New design system from prompt, 3 archetype prototypes, remix, feedback, `DESIGN.md`, opt-in npm package | `ds-create` | `dss_classify_and_interview`, `dss_ingest_references`, `dss_research_domain`, `dss_research`, `dss_propose_directions`, `dss_remix_directions`, `dss_apply_feedback`, `dss_generate_system`, `dss_design_md`, `dss_solve_contrast`, `dss_preferences`, `dss_record_decision`, `dss_npm_publish` (`cli.mjs directions`, `cli.mjs generate`, `cli.mjs design-md`, `cli.mjs npm-publish`) |
| Extract existing codebase, audit violations, Anti-Slop 67-check audit & dry-run fixes, license/skill triage, migration guide | `ds-audit` | `dss_extract_codebase`, `dss_audit_project`, `dss_anti_slop_audit`, `dss_anti_slop_fix`, `dss_triage_ecosystem`, `dss_evaluate_design`, `dss_check_cliches`, `dss_check_similarity`, `dss_auto_improve_design`, `dss_blind_compare`, `dss_generate_migration`, `dss_ai_consume`, `dss_extensions` (`cli.mjs extract`, `cli.mjs audit`, `cli.mjs anti-slop`, `cli.mjs triage`) |
| Graph SSOT status/impact/consistency, live watch, direct SSOT edits + rollback, Figma Flow sync | `ds-graph` | `dss_graph_status`, `dss_graph_query`, `dss_graph_impact`, `dss_graph_consistency`, `dss_watch_status`, `dss_edit_ssot`, `dss_history_rollback`, `dss_inherit`, `dss_figma_sync`, `dss_figma_resolve_conflict` (`cli.mjs graph`, `cli.mjs inherit`, `cli.mjs figma`) |
| Self-improvement scans, schedules, worktree trials, cohort evals, governance audit & Q62 approval reports | `ds-improve` | `dss_improve_scan`, `dss_improve_report`, `dss_improve_decide`, `dss_improve_schedule`, `dss_improve_worktree_experiment`, `dss_cohort_eval`, `dss_governance_audit`, `dss_metrics_trend` (`cli.mjs improve`) |
| Launch/inspect local Studio workbench | (direct) | `dss_studio_start`, `dss_studio_status` (`cli.mjs studio`) |
| Query, compare, or register UI library benchmarks | (direct) | `dss_benchmark_query`, `dss_benchmark_compare`, `dss_benchmark_register` (`cli.mjs benchmark`) |

## 6 Core Anti-Slop Principles

1. **Name-Based Composable Units**: Distribute and compose components by canonical name (`shadcn add @<system>/<component>`, `registry/shadcn-registry.json`) rather than monolithic opaque templates.
2. **Unified Tailwind v4 + shadcn/ui Foundation**: Emit `tokens/tailwind-v4.css` (`@import "tailwindcss";` + `@theme` + `:root`/`.dark` shadcn variables) and `components.json` mapped to the exact same `--dss-*` single source of truth.
3. **Evidence Over Hype**: Reject inflated component counts or decorative metrics; judge every deliverable by concrete contrast ratios, layout grammar, and real rendered proof.
4. **License-First Filtering**: Triage every external library/skill strictly before use (`MIT` permissive vs `GPL-3.0` copyleft vs `Commons Clause` vs `Split` restricted assets vs `Pro` proprietary vs `Credit-metered` vs `Unverified` fail-closed when full license text is missing).
5. **Read-Approve-Attach Skill Install Safety**: Never auto-fetch or execute uninspected remote instruction URLs (`curl | sh` or remote prompt URLs); always read locally, require human approval, and prefer offline zero-dependency dry-run tools.
6. **Proof-Gated Completion**: Report honest verdicts (`PASS`, `PASS WITH WAIVERS`, `FAIL`, `INCOMPLETE`). Never claim `PASS` or ship-ready without 4-width browser evidence (`320px`, `768px`, `1440px`, `1920px` with `0px` horizontal overflow), computed browser contrast, and keyboard verification.

## 7 Named Archetypes & `DESIGN.md`-First Rule

- Select from the 7 named archetypes (`atelier`, `ledger`, `press`, `instrument`, `nordic`, `brutalist`, `glass`) with zero generic indigo/violet-pink SaaS gradients, zero floating blur orbs, and zero raw primitive card dumps.
- **`DESIGN.md` is mandatory**: Any bundle or deliverable missing a complete `DESIGN.md` is strictly labeled `Draft (no DESIGN.md)` and is never ship-ready.
- **6 Contracts / 67 Checks**: `D12` Direction, `S12` Structure, `W10` Writing, `A12` Accessibility, `M10` Motion & Media, `E11` Evidence Gate (`25` automated offline checks + `42` browser/visual evidence checks).
- **3 Workflow Modes**: `during` (inline checkpoints), `after` (default read-only audit), `ask` (confirm workflow mode / dry-run fixes before mutation).

## User-Opt-In-Only npm Publish Rule

- Generated `package` distributions default to `"private": true` as a fail-safe lock.
- Agents MAY prepare packages (`tsconfig.build.json`, `dist/*.js`, `dist/*.d.ts`) and run read-only `dryRun: true` checks via `dss_npm_publish`.
- Agents MUST NEVER execute a real `npm publish` unless the **human user explicitly requests publication and supplies human confirmation** (`userExplicitlyApproved: true`, human `approvedBy`, and `confirmationToken`). AI/automation actors (`claude`, `codex`, `antigravity`, `agent`) are hard-blocked from approving publication.

## Core Guardrails

1. **Prefer MCP Tools First**: Call `dss_*` MCP tools directly when the `design-system-studio` MCP server is connected; fall back to `node ./runtime/cli.mjs <command>` only in a CLI-only local executor context.
2. **Accessibility & Originality (Q30–Q33)**: Enforce WCAG 2.2 AA contrast (`>=4.5:1` body/CTA, `>=3.0:1` UI), `:focus-visible`, `>=44px` touch targets, and `prefers-reduced-motion`.
3. **SSOT & Traceability (Q28 / Q51–Q56)**: Keep `design-system.spec.json`, `DESIGN.md`, and the Triple-Graph SSOT authoritative and log important rationale with `dss_record_decision`.
4. **Strict Permission & Privacy Boundaries (Q18 / Q45 / Q58 / Q67)**:
   - Never bypass the default deny-all `FigmaPermissionPolicy` on `dss_figma_sync`.
   - Maintain strict isolation across Personal, Organization, and Project preferences (`dss_preferences`) and Public/Personal/Private benchmark partitions.
   - Never scan external projects for Scope B self-improvement without an explicit `ExternalProjectOptIn` manifest.

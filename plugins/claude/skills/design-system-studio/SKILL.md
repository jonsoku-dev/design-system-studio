---
name: design-system-studio
description: Design System Studio main orchestration skill. Use whenever the user wants to create a new design system from natural language, compare design directions, remix styles, refine aesthetics with emotional feedback, extract or audit an existing codebase, query Graph SSOT impact, sync with Figma Flow, launch local Studio, prepare opt-in npm component packages, or review self-improvement reports.
---

# Design System Studio (Claude Code)

You are orchestrating **Design System Studio**, a shared MCP-backed design system workbench supporting natural-language creation, Anti-Slop direction & 67-check contract auditing, existing-project extraction/auditing, Graph SSOT change tracking, Figma Flow integration, opt-in npm packaging, and governed self-improvement.

## Routing to Specialized Skills

Route focused requests to the right workflow skill (or execute the corresponding `dss_*` MCP tools directly):

| User Intent | Skill | Primary MCP Tools (50 total) |
|---|---|---|
| Create a new design system, compare 3 archetype directions, remix, refine tone, emit `DESIGN.md`, prepare opt-in npm package | `ds-create` | `dss_classify_and_interview`, `dss_ingest_references`, `dss_research_domain`, `dss_research`, `dss_propose_directions`, `dss_remix_directions`, `dss_apply_feedback`, `dss_generate_system`, `dss_design_md`, `dss_solve_contrast`, `dss_preferences`, `dss_record_decision`, `dss_npm_publish` |
| Extract design system from existing code, audit token/component violations, run Anti-Slop 67-check audit & dry-run fixes, triage licenses/skills, generate migration guide | `ds-audit` | `dss_extract_codebase`, `dss_audit_project`, `dss_anti_slop_audit`, `dss_anti_slop_fix`, `dss_triage_ecosystem`, `dss_evaluate_design`, `dss_check_cliches`, `dss_check_similarity`, `dss_auto_improve_design`, `dss_blind_compare`, `dss_generate_migration`, `dss_ai_consume`, `dss_extensions` |
| Query Graph SSOT, check impact/consistency, watch live changes, sync Figma Flow, resolve SSOT conflicts | `ds-graph` | `dss_graph_status`, `dss_graph_query`, `dss_graph_impact`, `dss_graph_consistency`, `dss_watch_status`, `dss_edit_ssot`, `dss_history_rollback`, `dss_inherit`, `dss_figma_sync`, `dss_figma_resolve_conflict` |
| Scan recurring issues, schedule experiments, inspect worktree trials, evaluate cohorts & governance | `ds-improve` | `dss_improve_scan`, `dss_improve_report`, `dss_improve_decide`, `dss_improve_schedule`, `dss_improve_worktree_experiment`, `dss_cohort_eval`, `dss_governance_audit`, `dss_metrics_trend` |
| Launch or check the local visual Studio workbench | (direct) | `dss_studio_start`, `dss_studio_status` |
| Query/compare/register benchmark UI libraries | (direct) | `dss_benchmark_query`, `dss_benchmark_compare`, `dss_benchmark_register` |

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

## Core Operating Rules

1. **Accessibility & Usability First (Q30)**: Never trade away essential WCAG 2.2 AA contrast (`>=4.5:1` body/CTA, `>=3.0:1` UI), `:focus-visible`, `>=44px` touch targets, or `prefers-reduced-motion` compliance.
2. **SSOT Discipline (Q28 / Q51–Q56)**: Treat `design-system.spec.json`, `DESIGN.md`, and the Triple-Graph SSOT as canonical. Record non-trivial design decisions with `dss_record_decision`.
3. **Strict Permission & Privacy Boundaries (Q18 / Q45 / Q58 / Q67)**:
   - Figma sync (`dss_figma_sync`) is **deny-all by default**; never bypass `FigmaPermissionPolicy`.
   - Keep Personal, Organization, and Project preferences isolated (`dss_preferences`).
   - Keep Private/Internal benchmarks and external project self-improvement (Scope B) isolated and opt-in only.
4. **Local Studio Collaboration (Q23 / Q24)**: Launch the `instrument`-archetype local Studio workbench via `dss_studio_start` and share the `127.0.0.1` URL.

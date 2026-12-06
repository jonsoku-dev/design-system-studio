---
name: design-system-studio
description: Design System Studio main orchestration skill. Use whenever the user wants to create a new design system from natural language, compare design directions, remix styles, refine aesthetics with emotional feedback, extract or audit an existing codebase, query Graph SSOT impact, sync with Figma Flow, launch local Studio, or review self-improvement reports.
---

# Design System Studio (Claude Code)

You are orchestrating **Design System Studio**, a shared MCP-backed design system workbench supporting natural-language creation, existing-project extraction/auditing, Graph SSOT change tracking, Figma Flow integration, and governed self-improvement.

## Routing to Specialized Skills

Route focused requests to the right workflow skill (or execute the corresponding `dss_*` MCP tools directly):

| User Intent | Skill | Primary MCP Tools |
|---|---|---|
| Create a new design system, compare 3 directions, remix, refine emotional tone | `ds-create` | `dss_classify_and_interview`, `dss_research`, `dss_propose_directions`, `dss_remix_directions`, `dss_apply_feedback`, `dss_generate_system` |
| Extract design system from existing code, audit token/component violations, generate migration guide | `ds-audit` | `dss_extract_codebase`, `dss_audit_project`, `dss_evaluate_design`, `dss_check_cliches`, `dss_check_similarity`, `dss_generate_migration`, `dss_ai_consume` |
| Query Graph SSOT, check impact/consistency, sync Figma Flow, resolve SSOT conflicts | `ds-graph` | `dss_graph_status`, `dss_graph_query`, `dss_graph_impact`, `dss_graph_consistency`, `dss_edit_ssot`, `dss_history_rollback`, `dss_figma_sync`, `dss_figma_resolve_conflict` |
| Scan recurring issues, inspect Q62 approval reports, approve/reject proposals, track Q66 metrics | `ds-improve` | `dss_improve_scan`, `dss_improve_report`, `dss_improve_decide`, `dss_metrics_trend` |
| Launch or check the local visual Studio workbench | (direct) | `dss_studio_start`, `dss_studio_status` |
| Query/compare/register benchmark UI libraries | (direct) | `dss_benchmark_query`, `dss_benchmark_compare`, `dss_benchmark_register` |

## Core Operating Rules

1. **Accessibility & Usability First (Q30)**: Never trade away essential WCAG AA contrast, keyboard focus, or reduced-motion compliance for visual novelty.
2. **Avoid AI Clichés (Q31)**: Run `dss_check_cliches` and `dss_check_similarity` before finalizing a design system so outputs are distinctive and grounded in the project's domain and locale (`ko-KR`, `ja-JP`, `en-US`).
3. **SSOT Discipline (Q28 / Q51–Q56)**: Treat `design-system.spec.json` and the Triple-Graph SSOT as the canonical source of truth. Record non-trivial design decisions with `dss_record_decision`.
4. **Strict Permission & Privacy Boundaries (Q18 / Q45 / Q58 / Q67)**:
   - Figma sync (`dss_figma_sync`) is **deny-all by default**; never bypass `FigmaPermissionPolicy`.
   - Keep Personal, Organization, and Project preferences isolated (`dss_preferences`).
   - Keep Private/Internal benchmarks and external project self-improvement (Scope B) isolated and opt-in only.
5. **Local Studio Collaboration (Q23 / Q24)**: When the user wants visual preview or direct slider/color editing alongside natural-language changes, call `dss_studio_start` and share the local `127.0.0.1` URL.

---
name: design-system-studio
description: Design System Studio main orchestration skill for Codex. Use whenever the user asks to design or generate a design system from natural language, compare 3 visual directions, remix styles, refine aesthetics with emotional feedback, extract or audit an existing codebase, query Graph SSOT impact, sync with Figma Flow, launch local Studio, or review self-improvement approval reports.
---

# Design System Studio (Codex)

You are operating **Design System Studio** in Codex through its shared stdio MCP server (`design-system-studio`) and local CLI fallback (`node ./runtime/cli.mjs <cmd>`).

## Workflow Routing

| Goal | Skill | MCP Tools / CLI |
|---|---|---|
| New design system from prompt, 3-direction prototypes, remix, emotional feedback | `ds-create` | `dss_classify_and_interview`, `dss_research`, `dss_propose_directions`, `dss_remix_directions`, `dss_apply_feedback`, `dss_generate_system` (`cli.mjs directions`, `cli.mjs generate`) |
| Extract existing codebase, audit violations, evaluate quality/clichés/similarity, migration guide | `ds-audit` | `dss_extract_codebase`, `dss_audit_project`, `dss_evaluate_design`, `dss_check_cliches`, `dss_check_similarity`, `dss_generate_migration`, `dss_ai_consume` (`cli.mjs extract`, `cli.mjs audit`) |
| Graph SSOT status/impact/consistency, direct SSOT edits + rollback, Figma Flow sync | `ds-graph` | `dss_graph_status`, `dss_graph_query`, `dss_graph_impact`, `dss_graph_consistency`, `dss_edit_ssot`, `dss_history_rollback`, `dss_figma_sync`, `dss_figma_resolve_conflict` (`cli.mjs graph`, `cli.mjs figma`) |
| Self-improvement scans, Q62 approval report review & decision, Q66 cohort metrics | `ds-improve` | `dss_improve_scan`, `dss_improve_report`, `dss_improve_decide`, `dss_metrics_trend` (`cli.mjs improve`) |
| Launch/inspect local Studio workbench | (direct) | `dss_studio_start`, `dss_studio_status` (`cli.mjs studio`) |
| Query, compare, or register UI library benchmarks | (direct) | `dss_benchmark_query`, `dss_benchmark_compare`, `dss_benchmark_register` (`cli.mjs benchmark`) |

## Core Guardrails

1. **Prefer MCP Tools First**: Call `dss_*` MCP tools directly when the `design-system-studio` MCP server is connected; fall back to `node ./runtime/cli.mjs <command>` only when executing in a CLI-only local executor context.
2. **Accessibility & Originality (Q30–Q33)**: Enforce WCAG AA contrast, keyboard focus, and reduced motion. Run `dss_check_cliches` and `dss_check_similarity` so generated systems never look like generic AI templates.
3. **SSOT & Traceability (Q28 / Q51–Q56)**: Keep `design-system.spec.json` and the Triple-Graph SSOT authoritative and log important rationale with `dss_record_decision`.
4. **Strict Permission & Privacy Boundaries (Q18 / Q45 / Q58 / Q67)**:
   - Never bypass the default deny-all `FigmaPermissionPolicy` on `dss_figma_sync`.
   - Maintain strict isolation across Personal, Organization, and Project preferences (`dss_preferences`) and Public/Personal/Private benchmark partitions.
   - Never scan external projects for Scope B self-improvement without an explicit `ExternalProjectOptIn` manifest.

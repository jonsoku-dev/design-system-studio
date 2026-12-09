---
name: ds-graph
description: Codex workflow for Triple-Graph SSOT status, natural-language traceability queries, direct/indirect change impact analysis, doc/code consistency verification, SSOT editing with rollback, extending a shared base design system across projects, and permission-gated Figma Flow synchronization.
---

# Graph SSOT & Figma Flow Sync (`ds-graph` · Codex)

Use this workflow to trace dependencies across the Project, Knowledge, and Design System graphs, prevent doc/code drift, and synchronize safely with Figma Flow.

## 1. Triple-Graph SSOT Inspection (Q51–Q56)
- `dss_graph_status` (`cli.mjs graph status`): Inspect scope counts and `verified` / `stale` / `failed` / `unknown` distributions.
- `dss_graph_query` (`cli.mjs graph query --query "..."`): Answer natural-language traceability questions or inspect a specific URN.
- `dss_graph_impact` (`cli.mjs graph impact --urn <urn>`): Compute direct/indirect impacts, minimal retest sets, and invalidate stale evidence (`invalidate: true`).
- `dss_graph_consistency` (`cli.mjs graph consistency --strict`): Check doc/code/test/verification alignment and surface human-authored doc sections needing review.

## 2. Direct SSOT Editing & Rollback (Q24 / Q28)
- Edit governed properties via `dss_edit_ssot`, respecting property ownership (`figma`, `code`, `shared`).
- Review revisions and roll back cleanly via `dss_history_rollback`.
- Share one company design system across projects via `dss_inherit` (`cli.mjs inherit create|plan|apply`, Q25): `create` a child from a base spec with local overrides, `plan` a newer base version (safe, conflicting, breaking), then `apply` the chosen changes. Local overrides stay. Never try to approve breaking changes yourself: when `pendingApprovalPaths` is not empty, show the user the `nextStep` command and let them type `yes` in their own terminal.

## 3. Permission-Gated Figma Flow 1.5.1 Sync (Q9 / Q28 / Q53)
- `dss_figma_sync` defaults to a **strict deny-all `FigmaPermissionPolicy`**. Require explicit `allowedFileKeys`, `allowedOperations`, and read/write/live-sync grants before running:
  - `mode: "plan"`: Emit `figma-flow-native-edit-plan-v1`.
  - `mode: "live-sync"`: Ingest witnessed Figma changes, detect concurrent SSOT conflicts, and record change events.
  - `mode: "offline-reconcile"`: Reconcile offline divergence after disconnect.
- Resolve any unresolved conflicts via `dss_figma_resolve_conflict` with explicit `chosenValue`, `chosenActor`, and `rationale`.

## 4. Extensions & Adapters (Q9)
- Use `dss_extensions` (`list`, `validate`, `export`, `consume`) to invoke registered third-party extensions such as the LINE Starter web adapter.

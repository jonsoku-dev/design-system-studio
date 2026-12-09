---
name: ds-graph
description: Inspect Triple-Graph SSOT status, answer natural-language traceability queries, calculate direct/indirect change impact, run doc/code/test consistency checks, edit SSOT with rollback, extend a shared base design system across projects, and synchronize with Figma Flow under strict permission policies.
---

# Graph SSOT & Figma Flow Sync (`ds-graph`)

Use this workflow to keep requirements, design decisions, tokens, components, docs, tests, verification evidence, and Figma files aligned through the Triple-Graph SSOT.

## 1. Explore & Query the Triple-Graph SSOT (Q51–Q56)
- `dss_graph_status`: Inspect node counts across `project`, `knowledge`, and `design-system` scopes plus verification states (`verified`, `stale`, `failed`, `unknown`).
- `dss_graph_query`: Run natural-language queries (e.g., "지난 버전 이후 무엇이 바뀌었어?", "이 결정은 왜 내려졌어?", "문서와 구현이 다른 부분") or inspect a specific URN.
- `dss_graph_impact`: Given changed URN(s), compute direct/indirect impacts, affected components/docs/tests/screens, minimal retest sets, and optionally invalidate stale evidence (`invalidate: true`).
- `dss_graph_consistency`: Detect doc/code/test/verification mismatches and human-authored doc sections needing review (`strictImplementedDocs` for release gating).

## 2. Direct SSOT Edits & Rollback (Q24 / Q28)
- Apply targeted token or component updates via `dss_edit_ssot` (checks property ownership and records a revision snapshot).
- Inspect history or roll back cleanly via `dss_history_rollback` (`action: "list"` or `action: "rollback"`).
- Share one company design system across projects via `dss_inherit` (Q25): `create` a child from a base spec with local overrides, `plan` a newer base version (safe, conflicting, breaking), then `apply` the chosen changes. Local overrides stay. Never try to approve breaking changes yourself: when `pendingApprovalPaths` is not empty, show the user the `nextStep` command and let them type `yes` in their own terminal.

## 3. Permission-Gated Figma Flow Integration (Q9 / Q28 / Q53)
- `dss_figma_sync` defaults to a **deny-all `FigmaPermissionPolicy`**. Never assume write or live-sync access; require explicit `allowedFileKeys`, `allowedOperations`, and `readEnabled` / `writeEnabled` / `liveSyncEnabled` flags from the user.
- Supported modes:
  - `plan`: Build a Figma Flow 1.5.1 native edit plan (`figma-flow-native-edit-plan-v1`).
  - `live-sync`: Ingest a live-change-sync batch, detect concurrent SSOT conflicts, and record change events.
  - `offline-reconcile`: Reconcile local SSOT edits against latest Figma readback after disconnect.
- When `mergeResult.conflicts` is non-empty, present base/Figma/code values and impacted URNs to the user, then resolve via `dss_figma_resolve_conflict` with explicit `chosenValue`, `chosenActor`, and `rationale`.

## 4. Extensions & External Consumers (Q9)
- Call `dss_extensions` (`list`, `validate`, `export`, `consume`) to inspect or run registered adapters (including the LINE Starter web adapter).

---
name: ds-improve
description: Codex workflow for bounded Self-Improvement Loop scans, reviewing Q62 approval reports with before/after evidence, applying user approval decisions, tracking Q66 cohort metrics, and enforcing Q67 external project opt-in boundaries.
---

# Self-Improvement Governance (`ds-improve` · Codex)

Use this workflow to run bounded autonomous defect/opportunity scans while preserving human approval authority and strict data isolation.

## 1. Bounded Improvement Scan (Q58–Q63)
- Run `dss_improve_scan` (or `node ./runtime/cli.mjs improve scan --trigger periodic`) with bounded iterations, budget units, wall-time cap, `FailureStore` memory, and tamper guards.
- Scope A (`plugin-self-improvement`) covers the plugin itself. Scope B (`external-design-system-self-improvement`) requires an explicit `ExternalProjectOptIn` manifest with an isolated `dataDir` and explicit permission flags.

## 2. Inspect Q62 Approval Reports (Q61 / Q62)
- Call `dss_improve_report` (or `node ./runtime/cli.mjs improve report --report-id <id>`) to view pending reports and Markdown summaries covering problem, root cause, before/after metrics, remaining risks, affected screens, code diff summary, impact graph URNs, and verification evidence.

## 3. Record User Decision (Q62)
- Call `dss_improve_decide` (or `node ./runtime/cli.mjs improve decide --report-id <id> --status approved --decided-by <user>`) using valid transitions:
  - `approved`, `needs_improvement`, `on_hold`, `rejected`, `discussing`, `pending`.

## 4. Q66 Long-Term Cohort Metrics
- Call `dss_metrics_trend` (`record`, `list`, `compare`) across versions on the same `taskSetId` to verify that human interventions decrease while design quality is maintained or improved.

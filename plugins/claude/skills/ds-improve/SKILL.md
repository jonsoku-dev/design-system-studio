---
name: ds-improve
description: Run bounded Self-Improvement Loop scans, review Q62 approval reports with before/after evidence, record user approval decisions, track Q66 long-term cohort metrics, and manage Q67 opt-in external project boundaries.
---

# Self-Improvement Governance (`ds-improve`)

Use this workflow so the system proactively detects defects and feature opportunities while keeping the user in the Product Owner / Design Director seat for discussion and approval.

## 1. Run Bounded Improvement Scans (Q58–Q63)
- Call `dss_improve_scan` with `trigger` (`post-task`, `on-change`, `recurring-issue`, `benchmark-added`, `periodic`, `release-prep`, or `idle`) and optional telemetry `events`.
- Scans are strictly bounded by `maxIterations`, `maxBudgetUnits`, `maxWallMs`, prior-failure memory (`FailureStore`), and tamper guards (the system can never weaken its own governance or test criteria).

## 2. Review Q62 Approval Reports (Q61 / Q62)
- Call `dss_improve_report` (without `reportId` to list pending/all reports, or with `reportId` to render the full Markdown report).
- Present the report clearly so the user can decide without reading raw diffs:
  - Problem & Root Cause
  - Before / After Metrics table
  - Remaining Risks & Affected Screens
  - Code Diff Summary & Impact Graph URNs
  - Verification Evidence references

## 3. Apply User Decision (Q62)
- Call `dss_improve_decide` with `reportId`, `decidedBy`, `note`, and one of the allowed transitions:
  - `approved` (승인)
  - `needs_improvement` (추가 개선)
  - `on_hold` (보류)
  - `rejected` (거절)
  - `discussing` (토론)

## 4. Track Q66 Long-Term Cohort Metrics
- Call `dss_metrics_trend` (`record`, `list`, `compare`) across versions on the same `taskSetId`.
- Highlight the primary Q66 success criterion: **fewer human interventions while maintaining or improving design quality**.

## 5. Scope B External Project Opt-In Boundary (Q67)
- Plugin self-improvement (`plugin-self-improvement`, Scope A) and external project design system self-improvement (`external-design-system-self-improvement`, Scope B) are strictly isolated.
- Never scan an external project unless the user explicitly provides an `ExternalProjectOptIn` manifest with isolated `dataDir` and explicit permission flags (`readTelemetry`, etc.).

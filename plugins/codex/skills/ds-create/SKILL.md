---
name: ds-create
description: Codex workflow to create a new design system from natural language via 5-level intake, Guided interview, domain research, 3 structurally distinct interactive prototypes, partial remix, emotional feedback refinement, and full bundle generation.
---

# Create a Design System (`ds-create` · Codex)

Execute these stages sequentially so the user compares real interactive prototypes before committing to a full system build.

## 1. Intake & Interview (Q11–Q13)
- Call `dss_classify_and_interview` with `input` and any typed `references`.
- For Level 1–3 inputs, run `guided` mode (3–7 core questions) unless the user requested `quick`, `deep`, or `autonomous`.
- For Level 4–5 or `autonomous`, finalize the `ProjectBrief` immediately.
- Resolve applicable user/org/project preferences with `dss_preferences` (`action: "resolve"`).

## 2. Research & Benchmarks (Q14 / Q40–Q42)
- Call `dss_research` (set `offline: true` in offline sandboxes).
- Consult `dss_benchmark_compare` (e.g., `Button`, `Dialog`, `Input`, `Sheet`, `Tabs`) when selecting interaction/accessibility patterns.

## 3. Three Distinct Prototypes (Q15)
- Call `dss_propose_directions` (or `node ./runtime/cli.mjs directions --prompt "..." --out-dir ./preview`) to produce 3 structurally different desktop/mobile interactive prototypes using identical service content.
- Verify `diversity.valid === true` (never present color-only variations).

## 4. Remix & Emotional Feedback (Q16–Q17)
- Combine favored atmosphere, typography, buttons, cards, layout, colors, and motion via `dss_remix_directions` and report resolved style conflicts.
- Translate subjective cues ("너무 AI 같아", "좀 더 일본 서비스스럽게", "쫀득한 인터랙션", "답답해") via `dss_apply_feedback` and show the concrete token/layout/motion deltas and CSS diff.

## 5. Full Generation & Quality Gate (Q1 / Q19–Q22 / Q29–Q48)
- Call `dss_generate_system` (or `node ./runtime/cli.mjs generate --prompt "..." --scale adaptive --out-dir ./design-system`).
- Validate with `dss_evaluate_design` (`includeRoleCritique: true`), `dss_check_cliches`, and bounded `dss_auto_improve_design` (with automatic rollback on regression).
- Record key decisions with `dss_record_decision` and offer `dss_studio_start` for live browser inspection.

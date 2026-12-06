---
name: ds-create
description: Create a new design system end-to-end from natural language (Level 1-5 intake, Guided interview, domain research, 3 distinct prototypes, partial remix, emotional feedback refinement, quality evaluation, and full bundle generation).
---

# Create a Design System (`ds-create`)

Follow this progressive workflow to turn any natural-language request—from a vague vibe to a detailed specification—into a complete, original design system.

## Step 1: 5-Level Intake & Interview
1. Call `dss_classify_and_interview` with the user's prompt (and optional `references` such as URLs, repos, Figma links, or guidelines).
2. Respect the classified level:
   - **Level 1–3** (abstract / service / reference): Default to `guided` mode (3–7 focused questions). Collect answers and call `dss_classify_and_interview` with `sessionId` and `answers` until `readyToGenerate` is true.
   - **Level 4–5** or `autonomous` mode: Proceed directly using the generated `brief`.
3. If the user has saved preferences, resolve them via `dss_preferences` (`action: "resolve"`) respecting scope isolation.

## Step 2: Domain & Benchmark Research
1. Call `dss_research` with the brief (use `offline: true` when network access is restricted).
2. Optionally inspect component tradeoffs with `dss_benchmark_query` or `dss_benchmark_compare` (e.g. `Button`, `Dialog`, `Input`, `Sheet`).

## Step 3: Propose 3 Structurally Distinct Directions
1. Call `dss_propose_directions` with the brief (and optional `outDir` to save interactive desktop/mobile HTML prototypes).
2. Present the 3 directions clearly: concept, typography, density, layout grammar, silhouettes, motion, and diversity score. Never offer color-only clones.

## Step 4: Remix & Emotional Feedback Loop
1. If the user wants elements from multiple directions (e.g., "A의 분위기에 B의 버튼, C의 카드, 모션은 절제"), call `dss_remix_directions` and report any resolved style conflicts.
2. When the user gives subjective/emotional feedback (e.g., "너무 AI 같아", "좀 더 쫀득하게", "답답해", "고급스럽지만 올드하지 않게"), call `dss_apply_feedback`, explain the concrete token/layout/motion deltas, and show the before/after CSS diff.

## Step 5: Generate Full Bundle & Verify Quality
1. Call `dss_generate_system` with the chosen `directionId`, `scale` (`adaptive` by default, or `starter` / `standard` / `professional` / `enterprise`), and `outDir`.
2. Run quality verification:
   - `dss_evaluate_design` (`includeRoleCritique: true` for high-craft mode)
   - `dss_check_cliches`
   - `dss_auto_improve_design` (bounded loop with guaranteed rollback if score drops)
3. Record key rationale via `dss_record_decision` and optionally start the live workbench with `dss_studio_start`.

---
name: ds-create
description: Codex workflow to create a new design system from natural language with Anti-Slop direction archetypes, DESIGN.md declaration, Tailwind v4 + shadcn/ui single-source tokens, 67-check contract audit, and optional user-opt-in-only npm packaging.
---

# Create a Design System (`ds-create` · Codex)

Execute these stages sequentially so the user compares real, anti-slop interactive prototypes before committing to a full system build.

## 0. When the Project Already Has Designs
Use this when the user has no design system yet but has screens, code, a live site, Figma files or screenshots, or asks to keep the current look.
1. Call `dss_adopt_existing_design` with every source the user has: `{kind: "code"}` for this project, `{kind: "url", url}` for a live site, `{kind: "figma", path}` for a Figma file, Variables or DTCG/Tokens Studio JSON export, and `{kind: "image", path}` for PNG screenshots. For a JPEG screenshot or a Figma frame you can only see, look at it and pass the colors, fonts, radii and components you see as `{kind: "observed", ...}`.
2. Show the user `foundation.mapping` (which existing values become which tokens), `foundation.components` and `foundation.unresolved`. Ask before continuing if the brand color looks wrong.
3. Continue with the steps below. Pass `useExistingDesign: true` to `dss_generate_system`, and the `locale` the tool suggests. The result lists each token's `cssVar`, so the user can replace old values in their code.

## 1. Intake & Interview (Q11–Q13)
- Call `dss_classify_and_interview` with `input` and any typed `references` (safely ingested via `dss_ingest_references`).
- For Level 1–3 inputs, run `guided` mode (3–7 core questions) unless the user requested `quick`, `deep`, or `autonomous`.
- For Level 4–5 or `autonomous`, finalize the `ProjectBrief` immediately and resolve preferences via `dss_preferences` (`action: "resolve"`).

## 2. Domain, License-First & Benchmark Research (Q14 / Q40–Q42)
- Call `dss_research_domain` / `dss_research` (set `offline: true` in offline sandboxes).
- Apply **Principle 4 (License-First)**: classify upstream libraries strictly (`MIT` vs `GPL-3.0` vs `Commons Clause` vs `Split` vs `Pro` vs `Credit-metered` vs `Unverified` fail-closed).
- Consult `dss_benchmark_compare` (`Button`, `Dialog`, `Input`, `Sheet`, `Tabs`) when selecting interaction/accessibility patterns.

## 3. Three Structurally Distinct Archetype Prototypes (Q15)
- Call `dss_propose_directions` (or `node ./runtime/cli.mjs directions --prompt "..." --out-dir ./preview`) to produce 3 structurally distinct prototypes mapped to domain-appropriate archetypes from the 7 named schools (`atelier`, `ledger`, `press`, `instrument`, `nordic`, `brutalist`, `glass`).
- Verify `diversity.valid === true`, explicit `visualSchool`/`designThesis`/`forbiddenCliches`, zero debug strings, and zero AI gradient/blur-orb slop.

## 4. Remix & Emotional Feedback (Q16–Q17)
- Combine favored atmosphere, typography, buttons, cards, layout, colors, and motion via `dss_remix_directions` and report resolved style conflicts.
- Translate subjective cues ("너무 AI 같아", "좀 더 일본 서비스스럽게", "쫀득한 인터랙션", "답답해") via `dss_apply_feedback` and show concrete token/layout/motion deltas and CSS diff.

## 5. Full Generation (`DESIGN.md` + Tailwind v4 + shadcn/ui) & Proof-Gate Audit
- Call `dss_generate_system` with the chosen `directionId`, which carries over the proposed brief (pass `systemName` whenever a brand or system name is provided; or run `node ./runtime/cli.mjs generate --prompt "..." --scale adaptive --out-dir ./design-system`). Repeat the project's `systemName` or `brief.projectId` on later calls. That is enough to continue it, with its brief, chosen direction and feedback. Give each separate project its own.
- Confirm emission of `DESIGN.md` (missing `DESIGN.md` = `Draft (no DESIGN.md)`), `tokens/tailwind-v4.css`, `components.json`, `registry/shadcn-registry.json`, `spec/anti-slop-audit.json`, `docs-site/index.html`, and domain-native `examples/{desktop,mobile}.html`.
- Validate with `dss_evaluate_design` (`includeRoleCritique: true`), `dss_check_cliches`, and bounded `dss_auto_improve_design` across the 6-Contract 67-Check ledger (`D12/S12/W10/A12/M10/E11`, `25` automated + `42` evidence) and workflow modes (`during`, `after`, `ask`).
- Report honest verdicts (`PASS`, `PASS WITH WAIVERS`, `FAIL`, `INCOMPLETE`) — never claim `PASS` without 4-width Chrome evidence (`320px`, `768px`, `1440px`, `1920px` with `0px` overflow), computed contrast, and keyboard proof.

## 6. Optional npm Packaging (Strict User-Opt-In-Only Publish Gate)
- Generated `package` distributions default to `"private": true` with `tsconfig.build.json`, `README.md`, `LICENSE`, and `.npmignore`.
- You MAY prepare packages and run read-only `dryRun: true` plans via `dss_npm_publish`.
- **NEVER execute a real `npm publish`** unless the human user explicitly asks and provides human confirmation (`dryRun: false`, `userExplicitlyApproved: true`, human `approvedBy`, and `confirmationToken`).

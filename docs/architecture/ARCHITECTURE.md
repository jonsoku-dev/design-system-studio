# Design System Studio — System Architecture

Design System Studio is a zero-external-runtime-dependency TypeScript monorepo that lets humans and AI agents create, compare, audit, synchronize, and continuously improve design systems from natural language across both **Claude Code** and **Codex**.

## 1. Monorepo Architecture Overview

<!-- dss:auto:start:architecture-overview -->
```
┌──────────────────────────────────────────────────────────────────────────────┐
│                        Host Distribution Layer (M6–M7)                       │
│  plugins/claude/ (.claude-plugin, .mcp.json, 5 skills, 512px PNG icon)       │
│  plugins/codex/  (.codex-plugin, .agents/plugins/marketplace.json, 5 skills) │
│  @dss/plugin-packager -> reproducible ZIPs + SHA-256 + leak scanner          │
└────────────────────────────────────┬─────────────────────────────────────────┘
                                     │ stdio JSON-RPC 2.0 / CLI / sibling ESM
┌────────────────────────────────────▼─────────────────────────────────────────┐
│                    Shared Runtime & Workbench Layer (M5–M9)                  │
│  @dss/mcp-server (48 MCP tools, 3 MCP resources, full `dss` CLI)             │
│  @dss/studio-app (Local `instrument` Studio: 7 tabs, SSE, Anti-Slop, npm)    │
└──────────────┬───────────────────────────────────────────┬───────────────────┘
               │                                           │
┌──────────────▼────────────────────┐      ┌───────────────▼───────────────────┐
│  Design Intelligence & Benchmarks │      │  Integrations & Self-Improvement  │
│  @dss/design-intelligence (M3)    │      │  @dss/integrations (M4)           │
│   - 5-level intake & preferences  │      │   - Common Spec v1 & Extension SDK│
│   - 3-direction prototypes, remix │      │   - Figma Flow 1.5.1 (deny-all)   │
│   - Emotional feedback & bundles  │      │   - AI Consumer audit protocol    │
│   - 12-area evaluator & critique  │      │  @dss/self-improvement (M4)       │
│  @dss/benchmark-pipeline (M2)     │      │   - Local telemetry & privacy     │
│   - Isolated .benchmark-workspace │      │   - Q61/Q62 governance & reports  │
│   - License guard & knowledge v1  │      │   - Q66 cohort & Q67 Scope A/B    │
└──────────────┬────────────────────┘      └───────────────┬───────────────────┘
               └─────────────────────┬─────────────────────┘
                                     │
┌────────────────────────────────────▼─────────────────────────────────────────┐
│                       Triple-Graph SSOT Core (M1)                            │
│  @dss/core-graph                                                             │
│   - Project Graph <-> Knowledge Graph <-> Design System Graph (URN-linked)   │
│   - Immutable docs/interview SHA-256 baseline & guarded Markdown auto-blocks │
│   - Change detection, impact propagation, consistency gate, FailureStore     │
└──────────────────────────────────────────────────────────────────────────────┘
```
<!-- dss:auto:end:architecture-overview -->

## 2. Package Responsibilities & Dependency Graph

<!-- dss:auto:start:package-boundaries -->
| Package | Milestone | Responsibility | Local Dependencies |
| --- | --- | --- | --- |
| `@dss/core-graph` | M1 | Triple-Graph SSOT store, URN addressing, interview SHA-256 integrity, change/impact/consistency engines, NL query, SSOT merge, inheritance, `FailureStore`, in-process `LiveChangeWatcher`, optional Rust batch accelerator (`native/dss-fast`). | None |
| `@dss/benchmark-pipeline` | M2 | Isolated `.benchmark-workspace/` downloader, SPDX license guard & Principle 4 7-tier license compliance triage (`triageLicenseCompliance`), AST/source analyzer, cross-comparison matrix, versioned `knowledge/v1.0.0/` publisher. | `@dss/core-graph` |
| `@dss/design-intelligence` | M3 / M9 | 5-level intake & 4 interview modes, multi-axis type/style matrix, scoped preferences, cultural/typography/motion/UX-writing synthesis, 7 named archetypes (`atelier`, `ledger`, `press`, `instrument`, `nordic`, `brutalist`, `glass`), `DESIGN.md` contract generator/validator, 6-Contract 67-Check Anti-Slop architecture (`D12/S12/W10/A12/M10/E11`), WCAG 2.2 perceptual contrast solver, Tailwind v4 `@theme` + shadcn/ui registry output, Principle 5 skill install risk scanner, strict user-opt-in-only npm publisher (`private: true` default lock), 3-direction prototypes, remix, emotional feedback, full artifact bundle generator, 12-area evaluator, AI cliche/similarity guards, blind compare. | `@dss/core-graph` |
| `@dss/integrations` | M4 | Design System Common Spec v1, Extension SDK (`exporter`/`validator`/`style`/`type`/`consumer`), Figma Flow 1.5.1 deny-all permission adapter + live-sync/offline reconciliation, AI consumer audit & missing-component workflow. | `@dss/core-graph` |
| `@dss/self-improvement` | M4 | Local privacy-guarded telemetry across 15 signal types, immutable 17-category governance policy, separation-of-powers & tamper guards, proactive defect/feature loop, Q62 approval report state machine, Q66 cohort tracker, Q67 dual-scope isolation. | `@dss/core-graph` |
| `@dss/studio-app` | M5 / M9 | Shared local `instrument`-archetype authoring workbench (`http://127.0.0.1:<port>`) with 7 workflows, live SSE updates, direct SSOT editing with undo/reload persistence, Anti-Slop 67-check audit & `DESIGN.md` preview, Ecosystem Triage, manual opt-in npm publish panel with single-use human confirmation tokens, Graph Explorer, Benchmarks, Figma guardrails, and Approval dashboard. | `@dss/core-graph`, `@dss/benchmark-pipeline`, `@dss/design-intelligence`, `@dss/integrations`, `@dss/self-improvement` |
| `@dss/mcp-server` | M6 / M9 | Shared stdio JSON-RPC 2.0 MCP server (48 tools, 3 resources), full `dss` CLI (including `anti-slop`, `design-md`, `triage`, `npm-publish`), fail-closed out-of-band human publish token gate, and sibling runtime path resolver for both workspace and extracted plugin execution. | `@dss/core-graph`, `@dss/benchmark-pipeline`, `@dss/design-intelligence`, `@dss/integrations`, `@dss/self-improvement`, `@dss/studio-app` |
| `@dss/plugin-packager` | M7 | Self-contained ESM bundler (`esbuild`), deterministic 512x512 PNG icon encoder (`node:zlib`), reproducible ZIP writer, archive leak scanner, and dual-build release orchestrator. | `@dss/core-graph`, `@dss/mcp-server`, `@dss/studio-app` |
<!-- dss:auto:end:package-boundaries -->

## 3. Security, Privacy & Licensing Boundaries

1. **Zero External Runtime npm Dependencies**: All 3 bundled runtime files (`runtime/mcp-server.mjs`, `runtime/cli.mjs`, `runtime/studio-server.mjs`) use only Node.js `>=20` built-in modules.
2. **Reproducible Distribution & Leak Prevention (Q44)**:
   - Every `.zip` archive is built with sorted POSIX paths, fixed timestamp (`2026-12-06T00:00:00Z`), and normalized Unix permissions (`0644`/`0755`), proven byte-identical across dual builds.
   - `leak-scanner.ts` reads raw `.zip` bytes and blocks `.benchmark-workspace/`, raw OSS clones, `docs/interview/*`, absolute local paths (`/Users/`, `/home/`, `C:\Users`), secrets, `.audit/`, `decisions.tsv`, verification screenshots, and copied Toss TDS / LINE proprietary code/assets.
3. **Figma Flow Deny-All Default (Q9, Q28)**: All Figma read/write/live-sync permissions default to `false`; explicit `allowedFileKeys` and `allowedOperations` are required.
4. **Self-Improvement Scope & Privacy Isolation (Q57–Q67)**: Telemetry stays local-only, raw chat/private company data export raises `PrivacyViolationError`, Scope B external project scans default OFF until explicitly opted in, and self-relaxation of governance rules or golden tests is blocked.
5. **Anti-Slop 67-Check Craft Architecture**: Every generated bundle emits a concrete `DESIGN.md`, Tailwind v4 `@theme` CSS (`tokens/tailwind-v4.css`), shadcn/ui `components.json` + `registry/shadcn-registry.json`, and an honest 6-contract 67-check audit (`D12/S12/W10/A12/M10/E11`, 25 automated + 42 browser/visual evidence checks). Offline generation never claims `PASS` without real 4-width Chrome evidence (`320 / 768 / 1440 / 1920` with `0px` horizontal overflow).
6. **Strict User-Opt-In-Only npm Publish Gate**: Generated npm packages default to `"private": true`, `dss_npm_publish` defaults to `action: 'dry-run'`, `bundleDir` is strictly confined inside `workspaceRoot`/`stateDir`, and `action: 'publish'` over MCP or Studio HTTP is hard-blocked (`NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED`) unless `dryRun: false`, `userExplicitlyApproved: true`, a non-automation human `approvedBy`, and a single-use out-of-band server-issued `confirmationToken` bound to the canonical `bundleDir` are all verified.

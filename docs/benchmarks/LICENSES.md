# Benchmark License & Redistribution Audit (v1.0.0)

All raw upstream repositories are cloned exclusively inside gitignored `.benchmark-workspace/` for local inspection and are never committed or shipped inside Design System Studio artifacts (Q44).

| Source | Repository / Reference URL | SPDX | Classification | Redistribution Allowed | License Files Inspected |
|---|---|---|---|---|---|
| Astryx | https://github.com/meta/astryx.git | `MIT` | `redistributable-knowledge-only` | Knowledge Only | LICENSE |
| Headless UI | https://github.com/tailwindlabs/headlessui.git | `MIT` | `redistributable-knowledge-only` | Knowledge Only | LICENSE |
| LINE Design System | https://designsystem.line.me/ | `PROPRIETARY` | `restricted-reference-only` | No (`redistributable: false`) | Metadata pointer only |
| Magic UI | https://github.com/magicuidesign/magicui.git | `MIT` | `redistributable-knowledge-only` | Knowledge Only | LICENSE.md |
| MUI Material UI | https://github.com/mui/material-ui.git | `MIT` | `redistributable-knowledge-only` | Knowledge Only | LICENSE |
| Radix UI Primitives | https://github.com/radix-ui/primitives.git | `MIT` | `redistributable-knowledge-only` | Knowledge Only | LICENSE |
| SEED Design (Karrot / Daangn) | https://github.com/daangn/seed-design.git | `Apache-2.0` | `redistributable-knowledge-only` | Knowledge Only | LICENSE |
| shadcn/ui | https://github.com/shadcn-ui/ui.git | `MIT` | `redistributable-knowledge-only` | Knowledge Only | LICENSE.md |
| Toss TDS (Apps in Toss) | https://developers-apps-in-toss.toss.im/landing-page/landing-page-en/design/components | `PROPRIETARY` | `restricted-reference-only` | No (`redistributable: false`) | Metadata pointer only |

## Guard Rules & Non-Redistribution Boundaries

### Astryx (`astryx`)

- **License**: MIT License (`MIT`)
- **Classification**: `redistributable-knowledge-only`
- **Allow Source Code Copy**: `false`
- **Allow Asset Redistribution**: `false`
- **Allow Abstract Knowledge Publication**: `true`
- **Copyright Notice**: Copyright (c) 2026 Meta Platforms, Inc.
- Permissive OSS license verified; publish abstracted architectural knowledge, patterns, and comparison metadata only.
- Never copy raw upstream source files or binary assets into published knowledge or plugin artifacts (Q44).

### Headless UI (`headlessui`)

- **License**: MIT License (`MIT`)
- **Classification**: `redistributable-knowledge-only`
- **Allow Source Code Copy**: `false`
- **Allow Asset Redistribution**: `false`
- **Allow Abstract Knowledge Publication**: `true`
- **Copyright Notice**: Copyright (c) 2020 Tailwind Labs
- Permissive OSS license verified; publish abstracted architectural knowledge, patterns, and comparison metadata only.
- Never copy raw upstream source files or binary assets into published knowledge or plugin artifacts (Q44).

### LINE Design System (`line-design-system`)

- **License**: Proprietary / LINE Corporation Terms of Use (Non-Redistributable) (`PROPRIETARY`)
- **Classification**: `restricted-reference-only`
- **Allow Source Code Copy**: `false`
- **Allow Asset Redistribution**: `false`
- **Allow Abstract Knowledge Publication**: `false`
- Restricted or non-permissive source; record metadata reference pointer and license boundary only.
- Strictly prohibit copying source code, design tokens, icons, illustrations, or proprietary documentation text (Q6, Q44).
- LINE Design System documentation, guidelines, and brand/component assets are proprietary to LINE Corporation. Do not mirror, scrape, or redistribute code or visual assets; record metadata pointer only.

### Magic UI (`magicui`)

- **License**: MIT License (`MIT`)
- **Classification**: `redistributable-knowledge-only`
- **Allow Source Code Copy**: `false`
- **Allow Asset Redistribution**: `false`
- **Allow Abstract Knowledge Publication**: `true`
- **Copyright Notice**: Copyright (c) Magic UI
- Permissive OSS license verified; publish abstracted architectural knowledge, patterns, and comparison metadata only.
- Never copy raw upstream source files or binary assets into published knowledge or plugin artifacts (Q44).

### MUI Material UI (`material-ui`)

- **License**: MIT License (`MIT`)
- **Classification**: `redistributable-knowledge-only`
- **Allow Source Code Copy**: `false`
- **Allow Asset Redistribution**: `false`
- **Allow Abstract Knowledge Publication**: `true`
- **Copyright Notice**: Copyright (c) 2014 Call-Em-All
- Permissive OSS license verified; publish abstracted architectural knowledge, patterns, and comparison metadata only.
- Never copy raw upstream source files or binary assets into published knowledge or plugin artifacts (Q44).

### Radix UI Primitives (`radix-primitives`)

- **License**: MIT License (`MIT`)
- **Classification**: `redistributable-knowledge-only`
- **Allow Source Code Copy**: `false`
- **Allow Asset Redistribution**: `false`
- **Allow Abstract Knowledge Publication**: `true`
- **Copyright Notice**: Copyright (c) 2022 WorkOS
- Permissive OSS license verified; publish abstracted architectural knowledge, patterns, and comparison metadata only.
- Never copy raw upstream source files or binary assets into published knowledge or plugin artifacts (Q44).

### SEED Design (Karrot / Daangn) (`seed-design`)

- **License**: Apache License 2.0 (`Apache-2.0`)
- **Classification**: `redistributable-knowledge-only`
- **Allow Source Code Copy**: `false`
- **Allow Asset Redistribution**: `false`
- **Allow Abstract Knowledge Publication**: `true`
- **Copyright Notice**: Copyright 2025 주식회사 당근마켓
- Permissive OSS license verified; publish abstracted architectural knowledge, patterns, and comparison metadata only.
- Never copy raw upstream source files or binary assets into published knowledge or plugin artifacts (Q44).

### shadcn/ui (`shadcn-ui`)

- **License**: MIT License (`MIT`)
- **Classification**: `redistributable-knowledge-only`
- **Allow Source Code Copy**: `false`
- **Allow Asset Redistribution**: `false`
- **Allow Abstract Knowledge Publication**: `true`
- **Copyright Notice**: Copyright (c) 2023 shadcn
- Permissive OSS license verified; publish abstracted architectural knowledge, patterns, and comparison metadata only.
- Never copy raw upstream source files or binary assets into published knowledge or plugin artifacts (Q44).

### Toss TDS (Apps in Toss) (`toss-tds`)

- **License**: Proprietary / Apps in Toss Terms of Use (Non-Redistributable) (`PROPRIETARY`)
- **Classification**: `restricted-reference-only`
- **Allow Source Code Copy**: `false`
- **Allow Asset Redistribution**: `false`
- **Allow Abstract Knowledge Publication**: `false`
- Restricted or non-permissive source; record metadata reference pointer and license boundary only.
- Strictly prohibit copying source code, design tokens, icons, illustrations, or proprietary documentation text (Q6, Q44).
- Official Toss Design System assets and components are restricted to Apps in Toss services. Do not copy code, tokens, icons, or visual assets into Design System Studio knowledge or generated outputs; record metadata pointer only.

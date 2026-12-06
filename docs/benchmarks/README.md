# Design System Studio Benchmarks & Knowledge Catalog

This directory publishes redistributable, versioned architectural knowledge extracted from open-source UI libraries alongside strict non-redistribution boundaries for proprietary design systems (Q6, Q40-Q46).

## Snapshot Summary

<!-- dss:auto:start:benchmark-summary -->
- **Knowledge Version**: `v1.0.0`
- **Published Catalog**: [knowledge/v1.0.0/catalog.json](../../knowledge/v1.0.0/catalog.json)
- **Knowledge Graph**: [knowledge/v1.0.0/knowledge-graph.json](../../knowledge/v1.0.0/knowledge-graph.json)
- **Redistributable OSS Sources**: 7
- **Restricted Reference Pointers**: 2 (`redistributable: false`, metadata only)
- **Extracted Patterns / Anti-Patterns / Decisions**: 49 / 7 / 9
- **Cross-Compared Core Components**: Button, Dialog, Input, Select, Tabs, Sheet, Toast, Card, Table, Badge
<!-- dss:auto:end:benchmark-summary -->

## Benchmarked Sources

<!-- dss:auto:start:benchmark-sources -->
| Library | Category | License | Redistributable | Commit / Ref | Core Components | Analysis |
|---|---|---|---|---|---|---|
| Astryx | component | MIT | Yes (knowledge only) | `74e274b4a394` | 10/10 | [Report](libraries/astryx.md) |
| Headless UI | headless | MIT | Yes (knowledge only) | `eea57cf46fd6` | 5/10 | [Report](libraries/headlessui.md) |
| LINE Design System | product | PROPRIETARY | No (metadata only) | reference-only | 0 (restricted) | [Report](libraries/line-design-system.md) |
| Magic UI | creative | MIT | Yes (knowledge only) | `2ef6969696aa` | 2/10 | [Report](libraries/magicui.md) |
| MUI Material UI | component | MIT | Yes (knowledge only) | `eb5ec306519d` | 10/10 | [Report](libraries/material-ui.md) |
| Radix UI Primitives | headless | MIT | Yes (knowledge only) | `25b1c1f207a7` | 4/10 | [Report](libraries/radix-primitives.md) |
| SEED Design (Karrot / Daangn) | product | Apache-2.0 | Yes (knowledge only) | `cfadc7d79476` | 8/10 | [Report](libraries/seed-design.md) |
| shadcn/ui | source-distribution | MIT | Yes (knowledge only) | `e4734c7c1a09` | 10/10 | [Report](libraries/shadcn-ui.md) |
| Toss TDS (Apps in Toss) | product | PROPRIETARY | No (metadata only) | reference-only | 0 (restricted) | [Report](libraries/toss-tds.md) |
<!-- dss:auto:end:benchmark-sources -->

## Key Documents

- [Cross-Library Comparison Matrix](COMPARISON_MATRIX.md)
- [License & Redistribution Audit](LICENSES.md)
- Individual 12-dimension Q41 reports under `libraries/*.md`

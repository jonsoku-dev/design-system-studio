# Instructions for coding agents

Design System Studio is a Claude Code and Codex plugin that creates design systems. This file is for agents that change this repository. To use the plugin, read the [documentation](https://jonsoku-dev.github.io/design-system-studio/).

## Commands

```sh
pnpm install
pnpm run build        # needed before lint, graph and website commands
pnpm run typecheck
pnpm test             # all tests, about 1 minute
pnpm exec vitest run packages/mcp-server   # one package
pnpm run format       # fix format and simple lint problems
pnpm run lint         # Biome, oxlint and knip
pnpm run graph:sync   # after you change packages/ or docs/
pnpm run graph:check
```

Before you say that you are done, run `build`, `lint`, `typecheck`, `test` and `graph:check`.

`pnpm run verify:all` is the release check. It needs Chrome, Claude Code and Codex, takes several minutes and rewrites files in `docs/release/current` and `knowledge`. Run it only for a release.

## Where things are

| Folder | Contents |
| --- | --- |
| `packages/core-graph` | Graph of requirements, code, documents and tests |
| `packages/benchmark-pipeline` | Analysis of UI libraries. Writes `knowledge/`. |
| `packages/design-intelligence` | Descriptions, directions, feedback and generated files |
| `packages/integrations` | Specification, extensions and Figma Flow plans |
| `packages/self-improvement` | Improvement scans, experiments and approvals |
| `packages/studio-app` | Studio web page and its local server |
| `packages/mcp-server` | 50 MCP tools and the command line |
| `packages/plugin-packager` | Bundles and release ZIP files |
| `native/dss-fast` | Optional Rust scanner. It must give the same results as the JavaScript version. |
| `plugins/` | Manifests, skills and guides for Claude Code and Codex |
| `website/` | Documentation site in English, Korean and Japanese |

## Rules

- **Never edit `docs/interview/`.** Its hashes are checked.
- **Don't edit generated files by hand:** `graph/project-graph.json`, `docs/coverage/`, `docs/release/current/`, `knowledge/` and text between `dss:auto:start` and `dss:auto:end`. Run the script that writes them.
- **Don't add runtime dependencies.** The plugin runs on Node.js built-in modules only, version 20 or later. Development tools are fine.
- **Don't weaken a protection.** Publishing, approvals and Figma permissions need a person, and file access stays in the project folder. If a test for one of these fails, fix the code and not the test.
- **Never run a real `npm publish`**, and don't create tags or releases unless a maintainer asks.
- **Don't copy code or images** from the UI libraries we compare.
- **Project identity has one home:** `packages/design-intelligence/src/project-records.ts`. MCP and Studio both use it. Don't add a second lookup.
- **Both hosts stay equal.** If you change a skill in `plugins/claude`, change the one in `plugins/codex`.
- **Don't change version numbers.** The release script does it.

## Style

- TypeScript in strict mode, ES modules, and `.js` in relative imports.
- Biome decides the format. Don't argue with it.
- Comments say why, not what.
- A bug fix comes with a test that fails without it.
- Tests use temporary folders. They must not depend on this repository's Git state.

## Commits

Use Conventional Commits, such as `fix(mcp-server): keep feedback when a project is regenerated`. Lines in the body have at most 100 characters. [CONTRIBUTING.md](./CONTRIBUTING.md) lists the types and scopes.

## Documentation

When you change behavior that users see, update `website/docs` and both translations in `website/i18n`. Run every command that you document. If you change what the plugin stores or where, update the [Uninstall](./website/docs/getting-started/uninstall.md) page.

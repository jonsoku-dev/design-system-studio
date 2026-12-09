# Contributing

English | [한국어](./CONTRIBUTING.ko.md) | [日本語](./CONTRIBUTING.ja.md)

Thank you for helping. Report bugs and suggest features in [issues](https://github.com/jonsoku-dev/design-system-studio/issues/new/choose). For a large change, open an issue before you write code. Report security problems [privately](./SECURITY.md).

Everyone follows the [code of conduct](./CODE_OF_CONDUCT.md). Contributions are licensed under the [MIT License](./LICENSE).

## Set up

You need Node.js 22.22.1 or later and pnpm 10. Rust is optional.

```sh
pnpm install
pnpm run build
pnpm test
```

`pnpm install` also installs the Git hooks.

## Send a pull request

1. Fork the repository and create a branch.
2. Make the change and add a test for it.
3. If you changed files in `packages/` or `docs/`, run `pnpm run graph:sync` and commit the result.
4. Push, and open a pull request.

Don't edit `docs/interview/`. It is the original record of the product decisions, and a check fails if it changes.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/). Other messages are rejected.

```text
<type>(<scope>): <what changes>
```

```text
feat(studio-app): add a System Name field
fix(mcp-server): keep feedback when a project is regenerated
```

| Type | Use it for | In the changelog | Version |
| --- | --- | --- | --- |
| `feat` | A new feature | Yes | 1.**1**.0 |
| `fix` | A bug fix | Yes | 1.0.**1** |
| `perf` | A speed improvement | Yes | 1.0.**1** |
| `revert` | Undoing a change | Yes | 1.0.**1** |
| `docs`, `refactor`, `test`, `style`, `build`, `ci`, `chore` | A change that users don't see | No | 1.0.**1** |

If a change breaks existing use, add `!` after the type, as in `feat(mcp-server)!: ...`. The version then becomes **2**.0.0.

The scope is optional. It is a folder name in `packages/`, or `native`, `plugins`, `graph`, `knowledge`, `governance`, `release`, `deps`, `docs` or `tooling`.

The changelog uses the title as it is. Write it so that a user understands it, without a period at the end.

## Git hooks

| When | What runs |
| --- | --- |
| Commit | Formats and checks the files you commit, and checks the message |
| Push | Build, code checks, type checks and all tests (1 to 2 minutes) |

GitHub Actions runs the same checks on Linux for pull requests and for `main`, and also checks the graph and the Rust code. Checks that need a browser, Claude Code or Codex run only on a maintainer's computer before a release.

## Format and check the code

```sh
pnpm run format   # fix automatically
pnpm run lint     # check only (run pnpm run build first)
```

| Tool | What it does | Settings |
| --- | --- | --- |
| Biome | Code format and import order | `biome.json` |
| oxlint | Code that is likely to be a bug | `.oxlintrc.json` |
| knip | Unused files, exports and dependencies | `knip.json` |

The Biome linter is off because it overlaps with oxlint. `.oxlintrc.json` gives the reason for each disabled rule.

## Documentation site

The site is in `website/` and uses Docusaurus.

```sh
pnpm run build                               # once, for the MCP tool list
pnpm --filter @dss/website start             # English, with live reload
pnpm --filter @dss/website start --locale ko # Korean
pnpm --filter @dss/website build             # all languages, and checks every link
```

English is in `website/docs/`. Korean and Japanese are in `website/i18n/<language>/docusaurus-plugin-content-docs/current/`, with the same file names. When you change a page, change all three languages. If you can't write one of them, say so in the pull request.

Keep the `{#heading-id}` after a heading the same in every language, because links use it.

## Update the benchmark knowledge

This part is for maintainers. When a compared UI library releases a new version, publish a new knowledge version and keep the old one. Design systems that were made with the old version keep it.

First analyze the libraries again in a temporary folder. This clones each library into `<folder>/.benchmark-workspace` and writes `<folder>/knowledge/v1.0.0/analyses.json`.

```sh
pnpm run build
node packages/benchmark-pipeline/dist/bin.js run --workspace /tmp/dss-bench
```

Then compare the new analyses with the published version:

```sh
node packages/benchmark-pipeline/dist/bin.js update --from 1.0.0 \
  --analyses /tmp/dss-bench/knowledge/v1.0.0/analyses.json
```

The command prints the next version, the libraries that changed, the conflicts with the published knowledge and the patterns that need a new review. It changes no files. Add `--write` to write `knowledge/v<next version>/` and update `docs/benchmarks/`. Only the patterns of changed libraries are marked for review. Knowledge from a library whose licence no longer allows redistribution is removed. The leak scan of `run` checks the files before and after they are written. The command never changes a version folder that already exists.

The plugin keeps reading the version in `KNOWLEDGE_VERSION` in `packages/core-graph/src/contracts.ts`. To ship the new folder, change that constant, then run `pnpm run build` and `pnpm run graph:sync`.

## Release

This part is for maintainers. Run it on `main` with no uncommitted changes.

```sh
pnpm run release --dry-run   # preview the version and the changelog
pnpm run release             # create the release commit and the tag
```

`pnpm run release` chooses the next version from the commits, updates `CHANGELOG.md` and the version numbers, runs 12 verification stages and builds the ZIP files. If a stage fails, it creates no commit or tag. Undo the changed files with `git restore .`. To choose the version yourself, add `--release-as 1.1.0`.

Check the commit, and then publish it:

```sh
git push --follow-tags origin main
VERSION=$(node -p "require('./package.json').version")
gh release create "v$VERSION" --verify-tag --title "Design System Studio v$VERSION" \
  --notes "See CHANGELOG.md for the changes." \
  dist/releases/v$VERSION/*.zip dist/releases/v$VERSION/INSTALL_GUIDE.ko.md docs/release/current/CHECKSUMS.sha256
```

The version in the root `package.json` is the only source. Don't edit it by hand. `docs/release/current` has the documents of the latest release. Earlier ones are in the Git tags.

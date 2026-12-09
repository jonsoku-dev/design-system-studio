---
title: Command line
description: All commands and options of the Design System Studio command line.
---

# Command line

The download contains a command-line program. It is not installed globally, so run it with Node.js:

```bash
node ./design-system-studio-claude/runtime/cli.mjs help
```

To type less, add an alias to your shell profile. The other pages use this name:

```bash
alias dss='node /full/path/to/design-system-studio-claude/runtime/cli.mjs'
```

The Codex download contains the same program.

Results are JSON. A command returns `0` when it succeeds and `1` when it fails. Each command runs separately, so `generate` does not continue an earlier `directions` command. To choose and mix directions, use Claude Code, Codex or Studio.

## Create

| Command | What it does |
| --- | --- |
| `directions --prompt "<text>"` | Proposes three directions. Options: `--locale`, `--domain`, `--out-dir` |
| `generate --prompt "<text>"` | Generates a design system. Options: `--scale`, `--locale`, `--domain`, `--out-dir` |
| `design-md generate --prompt "<text>"` | Writes a `DESIGN.md`. Options: `--domain`, `--locale`, `--archetype`, `--out` |
| `studio` | Starts Studio. Options: `--port`, `--host`, `--project-dir`, `--once` |
| `inherit create`, `plan`, `apply` | [Extends a shared design system](../guides/share.md) and takes its updates. Options: `--child-id`, `--spec`, `--name`, `--overrides-json`, `--protect`, `--include`, `--exclude`, `--accept-conflicts`, `--decided-by` |

```bash
dss directions --prompt "Beauty shop for women in their 20s in Japan" --locale ja-JP --out-dir ./directions
dss generate --prompt "brand name: Lume. Beauty shop" --locale ja-JP --out-dir ./design-system
```

Without `--out-dir`, `generate` writes to `.dss/generated/`.

- `--scale` is `starter`, `standard`, `professional`, `enterprise` or `adaptive`.
- `--locale` is a code such as `ko-KR`, `ja-JP` or `en-US`.
- `--domain` is a kind of product: `fintech`, `beauty-commerce`, `commerce`, `b2b-saas`, `game`, `hospitality`, `healthcare`, `content-media`, `developer-tools` or `universal`.

## Check

| Command | What it does |
| --- | --- |
| `audit --project-dir <dir> --spec <file>` | Finds code that doesn't follow a design system |
| `extract --project-dir <dir>` | Extracts a draft from code. Option: `--out` |
| `anti-slop audit` | Runs the 67 checks. Options: `--html-file`, `--css-file`, `--design-md-file`, `--spec`, `--strict` |
| `anti-slop fix` | Shows simple fixes for the same files |
| `design-md validate --file <file>` | Checks a `DESIGN.md` |
| `triage --mode <license\|skill\|both>` | Checks the license of a library or the risk of a skill. Options: `--name`, `--license-file`, `--skill-file` |

## Look up

| Command | What it does |
| --- | --- |
| `benchmark list` | Lists the UI libraries in the bundled knowledge |
| `benchmark compare <component>` | Compares a component, such as `Button`, across libraries |
| `benchmark register` | Adds your own source. Options: `--slug`, `--name`, `--location`, `--visibility` |
| `graph status` | Shows a summary of the graph |
| `graph query "<question>"` | Asks a question about the graph |
| `graph impact <urn>` | Shows what a change affects |
| `graph consistency` | Finds documents, code and tests that don't match |

## Connect and publish

| Command | What it does |
| --- | --- |
| `figma sync` | Makes an edit plan for Figma Flow. It needs [explicit permission](../guides/figma.md). |
| `figma resolve` | Chooses a value when both sides changed |
| `npm-publish prepare`, `dry-run`, `publish` | Prepares, checks and [publishes](../guides/publish.md) a package |

## Improve

| Command | What it does |
| --- | --- |
| `improve scan`, `report`, `decide`, `metrics` | [Finds and reviews improvements](../guides/self-improvement.md) |
| `improve-schedule status`, `record`, `run`, `history` | Manages improvement runs |
| `cohort-eval --input-json <file>` | Compares versions over time |
| `governance-audit --input-json <file>` | Checks the development records of this project. It is for maintainers. |

## Other

| Command | What it does |
| --- | --- |
| `mcp` | Starts the MCP server on standard input and output |
| `version` | Shows the version |
| `help` | Shows all commands |

## Options for every command

| Option | What it sets |
| --- | --- |
| `--workspace <dir>` | Your project folder |
| `--state-dir <dir>` | The folder for data. The default is `.dss` in your project. |
| `--knowledge-dir <dir>` | The folder with the UI library knowledge |

[Configuration](./configuration.md) describes the matching environment variables.

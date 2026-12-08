<div align="center">

<img src="./website/static/img/icon.png" alt="" width="80">

# Design System Studio

Create a design system from a short description, in **Claude Code** or **Codex**.

[![CI](https://github.com/jonsoku-dev/design-system-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/jonsoku-dev/design-system-studio/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/jonsoku-dev/design-system-studio)](https://github.com/jonsoku-dev/design-system-studio/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

English | [한국어](./README.ko.md) | [日本語](./README.ja.md)

[Documentation](https://jonsoku-dev.github.io/design-system-studio/) · [Install](#install) · [Uninstall](#uninstall) · [Contributing](./CONTRIBUTING.md)

</div>

![The Studio page where you describe a product and generate design directions](./website/static/img/studio-generate.png)

## What it does

1. You describe your product, such as "a beauty shop for women in their 20s in Japan".
2. You compare three designs that differ in layout, typography and density.
3. You mix them and react in plain words, such as "it feels cramped".
4. You get tokens, React components, a documentation site, example screens and a `DESIGN.md` for AI agents.

You can also edit the result in **Studio**, a web page on your computer, and check existing code against a design system.

It runs on your computer and has no server of its own. Publishing to npm always needs a person to confirm.

## Install

You need Node.js 20 or later, and Claude Code or Codex. Download the ZIP for your tool from the [latest release](https://github.com/jonsoku-dev/design-system-studio/releases/latest).

**Claude Code**

```sh
unzip design-system-studio-claude-v*.zip -d ./design-system-studio-claude
claude plugin marketplace add ./design-system-studio-claude
claude plugin install design-system-studio@design-system-studio-local
```

**Codex**

Set `DSS_WORKSPACE` in `.mcp.json` before you install. The [installation guide](https://jonsoku-dev.github.io/design-system-studio/getting-started/install#step-2-install-in-codex) shows how.

```sh
unzip design-system-studio-codex-v*.zip -d ./design-system-studio-codex
codex plugin marketplace add ./design-system-studio-codex
codex plugin add design-system-studio@design-system-studio-local
```

Then start a new session in your project and ask:

> Propose three design directions for a beauty shop app for women in their 20s in Japan. Call it Lume.

## Uninstall

> [!CAUTION]
> Design systems are saved in `.dss/generated/` in your project unless you chose another folder. Copy the ones you want to keep before you delete `.dss`.

**Claude Code**

```sh
claude plugin uninstall design-system-studio@design-system-studio-local
claude plugin marketplace remove design-system-studio-local
rm -rf ~/.claude/plugins/cache/design-system-studio-local
```

**Codex**

```sh
codex plugin remove design-system-studio@design-system-studio-local
codex plugin marketplace remove design-system-studio-local
rm -rf ~/.codex/plugins/cache/design-system-studio-local
```

Then delete the folder you unzipped. To delete the data too, delete `.dss` in each project. The [uninstall guide](https://jonsoku-dev.github.io/design-system-studio/getting-started/uninstall) covers project installs, checking that everything is gone, and problems.

## Documentation

- [Quick start](https://jonsoku-dev.github.io/design-system-studio/getting-started/quick-start)
- [Guides](https://jonsoku-dev.github.io/design-system-studio/guides/create)
- [Command line](https://jonsoku-dev.github.io/design-system-studio/reference/cli) and [MCP tools](https://jonsoku-dev.github.io/design-system-studio/reference/mcp-tools)
- [Privacy and security](https://jonsoku-dev.github.io/design-system-studio/concepts/privacy)
- [Changelog](./CHANGELOG.md)
- For AI agents: [llms.txt](https://jonsoku-dev.github.io/design-system-studio/llms.txt)

## Develop

```sh
pnpm install
pnpm run build
pnpm test
```

Read [CONTRIBUTING.md](./CONTRIBUTING.md) before you send a change. Coding agents read [AGENTS.md](./AGENTS.md). Report security problems as described in [SECURITY.md](./SECURITY.md).

## License

[MIT](./LICENSE). Product names in the comparison data belong to their owners, who are not connected with this project.

---
slug: /
title: Introduction
description: Design System Studio is a free, open-source plugin for Claude Code and Codex that turns a short description into a working design system.
---

# Design System Studio

Design System Studio is a plugin for **Claude Code** and **Codex**. Describe your product in your own words, choose one of three designs, and get tokens, React components, a documentation site and example screens.

![The Studio page where you describe a product and generate design directions](/img/studio-generate.png)

## How it works

```mermaid
flowchart LR
  accTitle: From a description to a design system
  accDescr: You describe your product, compare three directions, give feedback and generate the files. You can repeat the feedback step.
  describe["Describe your product"] --> compare["Compare 3 directions"]
  compare --> feedback["Mix and give feedback"]
  feedback --> generate["Generate the files"]
  generate --> edit["Edit in Studio"]
  edit -->|change your mind| feedback
```

1. You say something like "a beauty shop for women in their 20s in Japan".
2. The plugin proposes three directions. They differ in layout, typography and density, not only in color.
3. You mix the parts you like and react in plain words, such as "it feels cramped".
4. The plugin writes the design system to your project. You can edit it in a local web page called Studio.

## What you get

| File | What it is for |
| --- | --- |
| `DESIGN.md` | The design rules, for people and for AI agents |
| `tokens/` | CSS variables, a Tailwind v4 theme and W3C design tokens |
| `components/` | React components in TypeScript |
| `docs-site/` | A documentation site you can open in a browser |
| `examples/` | Example screens for desktop and mobile |
| `figma/` | Data for Figma |
| `spec/` | The specification that all the other files come from |

## Good to know

- **It is free and open source** under the [MIT License](https://github.com/jonsoku-dev/design-system-studio/blob/main/LICENSE). You need your own Claude Code or Codex account.
- **It runs on your computer.** There is no Design System Studio server. See [Privacy and security](./concepts/privacy.md).
- **It works in Korean, Japanese and English**, including the typography of each language.
- **It never publishes on its own.** Publishing to npm needs a person to confirm.
- **You can remove it completely.** See [Uninstall](./getting-started/uninstall.md).

## Where to go next

- [Install](./getting-started/install.md) the plugin.
- [Make your first design system](./getting-started/quick-start.md) in about five minutes.
- [Check an existing project](./guides/audit.md) for colors and styles that do not follow your design system.

:::info[For AI agents]
This site has an [llms.txt](pathname:///llms.txt) index and the full text in [llms-full.txt](pathname:///llms-full.txt).
:::

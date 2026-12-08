---
title: Use Studio
description: Open the local Studio page to generate, edit, compare and undo changes to a design system.
---

# Use Studio

Studio is a web page that runs on your computer. Use it to see your design system and change it directly.

![Studio with sliders for color, radius, spacing and motion](/img/studio-foundations.png)

## Open it

Ask Claude Code or Codex:

> Open Studio.

Open the `http://127.0.0.1` address it gives you. Only your computer can open this address.

You can also start Studio from a terminal, in your project folder:

```bash
node ./design-system-studio-claude/runtime/cli.mjs studio --port 4173
```

## What each tab does

| Tab | What you can do |
| --- | --- |
| Generate & Remix | Describe a product, compare directions and generate the files |
| Foundations & Motion | Change color, radius, spacing, fonts and motion with a live preview |
| Components & Diff | Look at components and compare versions |
| Graph SSOT Explorer | See how decisions, tokens, components and documents are connected |
| Benchmarks & Knowledge | Compare components of well-known UI libraries |
| Figma & Integrations | Try the Figma permissions with a sample, and check code |
| Self-Improvement | Review and approve improvement reports |

**Undo** is at the top right.

## The operator secret {#the-operator-secret}

Some actions need proof that a person is there. They are approving a report, publishing to npm and turning on improvement for other projects. Studio asks for an operator secret for these.

- When you start Studio from a terminal, the terminal shows the secret. Enter it at the top of the page.
- To choose the secret yourself, set `DSS_STUDIO_OPERATOR_SECRET` before you start Studio.

The plugin never shows the secret to the AI. Don't paste it into a chat.

## Close it

Press <kbd>Ctrl</kbd>+<kbd>C</kbd> in the terminal, or ask "Stop Studio". Your work is saved in `.dss` in your project.

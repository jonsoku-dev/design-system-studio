---
title: Check an existing project
description: Extract a draft design system from existing code, and find colors and styles that don't follow your design system.
---

# Check an existing project

The examples use this shortcut:

```bash
alias dss='node /full/path/to/design-system-studio-claude/runtime/cli.mjs'
```

You can also ask Claude Code or Codex to do each step in plain words.

## Extract a draft from your code

If you have an app but no design system, start here:

```bash
dss extract --project-dir ./src --out ./draft.spec.json
```

The plugin reads your CSS, SCSS, TypeScript and JavaScript. It collects the colors, sizes, fonts and components you already use, and points out near-duplicates. Your code does not change.

The draft contains the full path of the folder. Remove it before you share the file.

## Find what doesn't follow the design system

```bash
dss audit --project-dir ./src --spec ./design-system/spec/design-system.spec.json
```

For each problem, the result gives the file, the line and a suggestion:

| Rule | Meaning |
| --- | --- |
| `raw-color-literal` | A color such as `#ff0055` instead of a token |
| `hardcoded-radius` | A corner radius instead of a token |
| `inline-untokenized-style` | An inline style that does not use tokens |
| `disallowed-component-duplication` | A component that the design system already has |

The audit only reads your files.

## Check a page for generic AI design

```bash
dss anti-slop audit --html-file page.html --css-file styles.css --design-md-file DESIGN.md
```

This looks for things like purple gradients, floating blurs, low contrast and missing focus styles. `dss anti-slop fix` shows the changes it would make and does not write files.

## Move to a new version

Ask for a migration guide between two versions of the specification:

> Compare the old and new spec files and write a migration guide.

The guide lists removed and renamed tokens, component changes and hints for automatic edits.

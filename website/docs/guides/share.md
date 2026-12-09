---
title: Share a design system
description: Build several products on one company design system, keep the changes of each product, and choose which updates of the company design system to take.
---

# Share a design system

If several products use one company design system, give each product a **child** design system. A child:

- starts from one version of the company design system and stays on that version until you move it,
- keeps its own changes, for example a different primary color,
- takes changes from a newer company version only when you choose them.

In Claude Code or Codex, ask for it in your own words:

> Make a design system for Partner App from our company design system in `./acme-base`. Use #0F766E as the primary color.

> The company released version 1.1.0 in `./acme-base-1.1.0.json`. What would change for Partner App?

The examples below use the `dss` shortcut from [Command line](../reference/cli.md).

```mermaid
flowchart LR
  accTitle: How a child design system takes updates
  accDescr: The child starts from version 1.0.0. A plan sorts the changes of version 1.1.0. Safe changes are taken, your changes stay, and breaking changes wait for a person.
  base["Company 1.0.0"] -->|create| child["Partner App"]
  newer["Company 1.1.0"] -->|plan| sort{"Which kind?"}
  sort -->|safe| take["Taken"]
  sort -->|you changed it| keep["Your change stays"]
  sort -->|breaking| person["Waits for a person"]
  take --> child
  keep --> child
```

## Create a child

The company design system is a spec file. For a design system that you generated, it is `spec/design-system.spec.json` in its folder.

```bash
dss inherit create --child-id partner-app --name "Partner App" \
  --spec ./acme-base/spec/design-system.spec.json \
  --overrides-json '{"tokenOverrides":{"color-brand-primary":{"value":"#0F766E"}}}'
```

- `--child-id` uses lowercase letters, digits and hyphens.
- `--overrides-json` is optional. It can contain `tokenOverrides` and `componentOverrides` (changes to the company tokens and components), and `localTokens` and `localComponents` (new ones that only this product has).
- `--protect` is optional. It takes paths that company updates may never change, separated by commas, for example `tokens.color-brand-primary`. A path that ends in `.*`, such as `components.*`, covers everything under it.

The result contains the child and `effectiveSpec`, which is the company design system with your changes. The child is saved in `.dss/inherited/partner-app.json`.

## See what a new version changes

```bash
dss inherit plan --child-id partner-app --spec ./acme-base-1.1.0.json
```

The plan sorts each change into a list:

| List | What it means |
| --- | --- |
| `safeChanges` | You did not change this. Taking it is safe. |
| `conflictingChanges` | You changed or protected this. Your change stays unless you choose otherwise. |
| `breakingChanges` | It can break your product, for example a component lost a prop. A person must approve it. |

Each change has a `path`, such as `tokens.color-status-success` or `components.button`.

## Take the changes

```bash
dss inherit apply --child-id partner-app --spec ./acme-base-1.1.0.json
```

This takes every safe change, keeps your changes and moves the child to the new version. To choose, add these options. Each takes paths separated by commas.

| Option | What it does |
| --- | --- |
| `--include <paths>` | Takes only these changes |
| `--exclude <paths>` | Doesn't take these changes |
| `--accept-conflicts <paths>` | Takes the company value and drops your change |

A change that you don't take keeps its old value. It appears again in the next plan, so you can take it later.

## Approve breaking changes

Breaking changes wait in `pendingApprovalPaths` until a person approves them. An AI agent cannot approve them. Run this in your own terminal with your name:

```bash
dss inherit apply --child-id partner-app --spec ./acme-base-1.1.0.json --decided-by "Aiko Tanaka"
```

The command lists the breaking changes and asks you to type `yes`. The approval is for these changes only, and it works once. If the name is not a person's name, such as `operator` or `claude`, the command doesn't ask, and the breaking changes keep waiting.

## Undo

The plugin doesn't change the company design system. To start over, delete `.dss/inherited/partner-app.json` and create the child again.

---
title: Configuration
description: Environment variables, project folders and saved files of Design System Studio.
---

# Configuration

You don't need to configure anything for Claude Code. For Codex, [set `DSS_WORKSPACE`](../getting-started/install.md#step-2-install-in-codex).

## Environment variables

| Variable | What it sets | Default |
| --- | --- | --- |
| `DSS_WORKSPACE` | Your project folder. Required for Codex. | The nearest folder with a project in it, or the current folder |
| `DSS_STATE_DIR` | The folder for data | `.dss` in the project folder |
| `DSS_KNOWLEDGE_DIR` | The folder with the UI library knowledge | The knowledge in the download |
| `DSS_STUDIO_OPERATOR_SECRET` | The [operator secret](../guides/studio.md#the-operator-secret) of Studio | A new random value each time |
| `DSS_ALLOW_MCP_WORKTREE_EXEC` | `1` lets an AI agent ask to run the tests of an improvement experiment on your computer | Off |

Leave `DSS_ALLOW_MCP_WORKTREE_EXEC` off unless you trust the code in the experiment.

## Which folder is the project

```mermaid
flowchart TB
  accTitle: How the project folder is chosen
  accDescr: The workspace option comes first, then DSS_WORKSPACE, then the nearest folder with a project, then the current folder.
  option{"--workspace set?"} -->|yes| useOption["Use it"]
  option -->|no| variable{"DSS_WORKSPACE set?"}
  variable -->|yes| useVariable["Use it"]
  variable -->|no| nearest{"Project in this folder or above?"}
  nearest -->|yes| useNearest["Use the nearest one"]
  nearest -->|no| current["Use the current folder"]
```

A folder counts as a project if it contains `.git`, `pnpm-workspace.yaml`, `graph/project-graph.json` or `.dss-studio.json`. The plugin never uses its own installation folder as the project.

## Files in `.dss`

| File or folder | What it contains |
| --- | --- |
| `generated/` | Design systems you generated without naming a folder |
| `studio-state.json` | The design system that is open in Studio, and its history |
| `governance-state.json` | Approval records |
| `failure-records.json` | Rejected proposals and design feedback |
| `preferences.json` | Preferences you saved through the MCP tools |
| `existing-design.json` | Values read from your existing code, website, Figma files or screenshots |
| `inherited/` | [Child design systems](../guides/share.md) and the company version each one is on |
| `benchmarks/`, `custom-benchmarks/` | Sources you registered |
| `self-improvement/`, `plugin-self-improvement/` | Local improvement records |
| `external-projects/` | Records of other projects, if you turned that on |

The files appear when you first use each feature.

We recommend adding `.dss/` to `.gitignore`, and generating design systems that you want to keep in a folder of your own:

```text title=".gitignore"
.dss/
```

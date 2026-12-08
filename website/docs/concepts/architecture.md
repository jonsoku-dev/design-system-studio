---
title: Architecture
description: The parts of Design System Studio, how they work together, and where each one is in the repository.
---

# Architecture

## The parts

```mermaid
flowchart TB
  accTitle: The parts of Design System Studio
  accDescr: Claude Code and Codex talk to a shared MCP server. The MCP server, the command line and Studio use the same packages, and they save data in the project.
  claude["Claude Code"] -->|MCP| server["MCP server"]
  codex["Codex"] -->|MCP| server
  terminal["Terminal"] --> cli["Command line"]
  browser["Browser"] -->|127.0.0.1| studio["Studio"]
  cli --> server
  server --> studio
  server --> design["Design intelligence"]
  server --> improve["Self-improvement"]
  server --> integrations["Integrations"]
  server --> benchmarks["Benchmark knowledge"]
  studio --> design
  design --> coreGraph["Core graph"]
  improve --> coreGraph
  integrations --> coreGraph
  benchmarks --> coreGraph
  server --> data[(".dss in your project")]
  studio --> data
```

Claude Code and Codex use the same server, so a design system works the same in both. The only differences are the plugin manifest and the instructions for each tool.

## Packages

| Package | What it does |
| --- | --- |
| `core-graph` | Stores how requirements, decisions, tokens, components, documents and tests are connected |
| `benchmark-pipeline` | Analyzes UI libraries and writes the bundled knowledge |
| `design-intelligence` | Reads descriptions, proposes directions, interprets feedback and generates files |
| `integrations` | Defines the specification, extensions and edit plans for Figma Flow |
| `self-improvement` | Finds problems, runs experiments and manages approvals |
| `studio-app` | Runs the Studio web page |
| `mcp-server` | Provides the MCP tools and the command line |
| `plugin-packager` | Builds the ZIP files |

`native/dss-fast` is an optional Rust program for scanning large folders. The plugin works the same without it, and the download does not contain it.

## One specification

A design system has one specification, `spec/design-system.spec.json`. Tokens, components, the documentation site and the Figma data all come from it. When you edit in a chat or in Studio, you change the specification.

```mermaid
flowchart LR
  accTitle: One specification for everything
  accDescr: Chat and Studio edit the specification, and all output files come from it.
  chat["Chat"] --> spec["Specification"]
  studio["Studio"] --> spec
  spec --> tokens["Tokens"]
  spec --> components["Components"]
  spec --> docs["Documentation site"]
  spec --> figma["Figma data"]
```

## What happens when you ask for a design

```mermaid
sequenceDiagram
  accTitle: A request from a person to the generated files
  accDescr: The person asks, the AI calls the plugin to propose directions, the person chooses, and the plugin writes the files.
  actor You
  participant AI as Claude Code or Codex
  participant DSS as Design System Studio
  participant Project as Your project
  You->>AI: Describe the product
  AI->>DSS: Propose directions
  DSS-->>AI: Three directions
  AI-->>You: Compare
  You->>AI: Choose and give feedback
  AI->>DSS: Generate the system
  DSS->>Project: Write the files
  DSS-->>AI: List of files
  AI-->>You: Done
```

## More detail

The repository has a more detailed [architecture document](https://github.com/jonsoku-dev/design-system-studio/blob/main/docs/architecture/ARCHITECTURE.md). To change the code, start with the [contribution guide](https://github.com/jonsoku-dev/design-system-studio/blob/main/CONTRIBUTING.md).

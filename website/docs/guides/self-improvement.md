---
title: Review improvements
description: Let Design System Studio find repeated problems, and decide yourself which improvements to accept.
---

# Review improvements

Design System Studio can look for repeated problems in how it is used and suggest improvements. You decide what happens with each one. This is optional.

```mermaid
flowchart LR
  accTitle: The improvement process
  accDescr: The plugin scans, tests an idea separately and writes a report. A person approves, rejects or sends it back.
  scan["Scan"] --> test["Test separately"]
  test --> report["Report"]
  report --> decide{"You decide"}
  decide -->|approve| accepted["Approved"]
  decide -->|needs work| test
  decide -->|reject| rejected["Rejected"]
```

## Limits

- It runs only when you ask. It does not install a background service.
- The records stay in `.dss` on your computer.
- It does not look at other projects unless you turn that on in Studio.
- It cannot change its own rules or tests, and it cannot approve its own report.

## Run it

> Scan for improvements and show me the reports.

Or use the `dss` shortcut from [Check an existing project](./audit.md):

```bash
dss improve scan
dss improve report
```

## Decide

Open **Self-Improvement** in [Studio](./studio.md), or use a terminal:

```bash
dss improve decide --report-id <id> --status approved --decided-by "Your Name" --note "Why"
```

The status can be `approved`, `needs_improvement`, `on_hold`, `rejected` or `discussing`. The command asks you to type `yes`.

A rejected proposal is saved in `.dss/failure-records.json` with your note. Later scans skip the same problem until a person changes or reopens the proposal. Feedback such as "too AI-like" is saved there too, as a personal preference. Scans do not treat it as a defect.

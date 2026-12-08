---
title: Use with Figma
description: Use the generated Figma data, and make an edit plan for Figma Flow with explicit permission.
---

# Use with Figma

Design System Studio does not connect to Figma by itself. It gives you two things:

- **Figma data.** Every generated design system contains `figma/figma-assets.json`, with the variables and components in a form that tools can read.
- **An edit plan.** If you use **Figma Flow 1.5.1**, a separate tool, the plugin can write a plan of changes for Figma Flow to apply.

## Edit plans are refused by default

Without permission, every request for a plan fails with `PermissionDeniedError`. An AI agent cannot give itself this permission, so you make plans in a terminal.

```mermaid
flowchart LR
  accTitle: How a request for an edit plan is checked
  accDescr: A plan is made only if the file and the operation are both allowed. Figma Flow then applies the plan.
  request["Your request"] --> file{"Is the file allowed?"}
  file -->|no| refuse["Refused"]
  file -->|yes| operation{"Is the operation allowed?"}
  operation -->|no| refuse
  operation -->|yes| plan["Edit plan"]
  plan --> flow["Figma Flow applies it"]
```

## Make an edit plan {#make-an-edit-plan}

1. Find the file key. It is the part after `/design/` in the address of the Figma file.

2. Run this command with your file key in both places. It uses the `dss` shortcut from [Check an existing project](./audit.md).

   ```bash
   dss figma sync --mode plan \
     --spec ./design-system/spec/design-system.spec.json \
     --file-key YOUR_FILE_KEY \
     --policy-json '{"readEnabled":true,"writeEnabled":true,"liveSyncEnabled":false,"allowedFileKeys":["YOUR_FILE_KEY"],"allowedOperations":["build-plan"]}' \
     > figma-plan.json
   ```

   The permission is for this one command. It is not saved.

3. Read `figma-plan.json`, and give it to Figma Flow.

## Try it in Studio

The **Figma & Integrations** tab in [Studio](./studio.md) shows how the permissions and conflicts work. It uses a sample file and does not change a real Figma file.

## Undo

Uninstalling the plugin does not undo changes that Figma Flow made. Restore an earlier version in Figma.

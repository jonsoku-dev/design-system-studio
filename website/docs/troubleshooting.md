---
title: Troubleshooting
description: Solutions to common problems with Design System Studio.
---

# Troubleshooting

## The plugin does not appear

1. Check that it is installed and enabled, with `claude plugin list` or `codex plugin list`.
2. Check that `node -v` shows 20 or later.
3. Restart Claude Code or Codex.

If Claude Code shows `failed to load: cache-miss`, the folder you unzipped was moved or deleted. Unzip it again in the same place, or [uninstall](./getting-started/uninstall.md) and install from the new place.

In Claude Code, the plugin's tools start only in folders you trust. Accept the trust question when you open the project.

## Codex cannot see my project

Set `DSS_WORKSPACE` in `.mcp.json` and run `codex plugin add` again. See [Install in Codex](./getting-started/install.md#step-2-install-in-codex).

## I can't find the generated files

Look in `.dss/generated/` in your project. Some file browsers hide folders that start with a dot. To choose the folder, say "in `./design-system`" or use `--out-dir`.

## It continued the wrong project

Say the project name every time. See [Name each project](./guides/create.md#name-each-project).

## Studio does not open

- If the port is in use, start Studio with another one, such as `--port 4180`.
- Open the exact address that was printed. `127.0.0.1` works only on the same computer.
- Studio stops when the session or terminal that started it closes.

## Studio asks for a secret

Start Studio from a terminal to see it. See [The operator secret](./guides/studio.md#the-operator-secret).

## Figma says `PermissionDeniedError`

This is the default, and AI agents cannot change it. [Make the plan in a terminal](./guides/figma.md#make-an-edit-plan).

## The audit says `INCOMPLETE`

This is normal for a new design system. 42 of the 67 checks need a browser or a person. See [Check the quality](./guides/create.md#check-the-quality).

## npm publishing is blocked

Run `dss npm-publish dry-run` and read `blockers`. The most common cause is that TypeScript is not installed in the project.

## `... is not valid JSON`

The records in the named file are damaged. This can happen to `governance-state.json`, `failure-records.json`, `preferences.json` and `studio-state.json`. The plugin stops instead of overwriting them. Repair the JSON, or move the file away to start with no records. If it was `governance-state.json`, the approvals and publish tokens that were in it stop working. If it was `studio-state.json`, Studio starts with no projects.

## Improvement experiments fail on Node.js 22

Update to version 1.0.2 or later.

## Still stuck?

[Open an issue](https://github.com/jonsoku-dev/design-system-studio/issues/new/choose) with the version, your operating system, the Node.js version and the error message. Remove private paths and names first.

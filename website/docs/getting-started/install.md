---
title: Install
description: Download Design System Studio, check the files, and install it in Claude Code or Codex.
---

# Install

## Before you start

You need:

- [Node.js](https://nodejs.org/) 20 or later. Check with `node -v`.
- Claude Code or Codex.

You do not need to run `npm install`. The download contains everything.

We test the plugin on macOS. The automated tests also run on Linux. We have not tested it on Windows.

## Step 1. Download {#step-1-download}

Open the [latest release](https://github.com/jonsoku-dev/design-system-studio/releases/latest) and download `CHECKSUMS.sha256` and the ZIP for your tool:

| Tool | File |
| --- | --- |
| Claude Code | `design-system-studio-claude-v<version>.zip` |
| Codex | `design-system-studio-codex-v<version>.zip` |

Check that the download is complete:

```bash
shasum -a 256 --ignore-missing -c CHECKSUMS.sha256
```

On Linux, use `sha256sum` instead of `shasum -a 256`.

## Step 2. Install in Claude Code

Unzip the file to a folder you will keep. Claude Code reads the plugin from there.

```bash
unzip design-system-studio-claude-v*.zip -d ./design-system-studio-claude
```

Then choose one of these.

**Try it once.** This installs nothing:

```bash
claude --plugin-dir ./design-system-studio-claude
```

**Install it for every project:**

```bash
claude plugin marketplace add ./design-system-studio-claude
claude plugin install design-system-studio@design-system-studio-local
```

To install it only for the current project, add `--scope project` to both commands.

## Step 2. Install in Codex {#step-2-install-in-codex}

1. Unzip the file:

   ```bash
   unzip design-system-studio-codex-v*.zip -d ./design-system-studio-codex
   ```

2. Open `design-system-studio-codex/.mcp.json` and add your project folder as `DSS_WORKSPACE`. Use the full path:

   ```json
   {
     "mcpServers": {
       "design-system-studio": {
         "command": "node",
         "args": ["./runtime/mcp-server.mjs"],
         "env": {
           "DSS_WORKSPACE": "/full/path/to/your-project"
         }
       }
     }
   }
   ```

3. Install the plugin:

   ```bash
   codex plugin marketplace add ./design-system-studio-codex
   codex plugin add design-system-studio@design-system-studio-local
   ```

:::warning[Set `DSS_WORKSPACE` for Codex]
Without it, the plugin works in a temporary folder that is deleted when Codex closes. It cannot see your project. Codex copies the plugin when you install it, so run `codex plugin add` again after you change this file.
:::

## Step 3. Check that it works

```bash
claude plugin list
codex plugin list
```

You should see `design-system-studio` with the version you downloaded. Start a new session and ask:

> Is Design System Studio ready? Check its status.

If it does not work, see [Troubleshooting](../troubleshooting.md).

## Next

- [Make your first design system](./quick-start.md)
- [Update](./update.md) or [uninstall](./uninstall.md) the plugin

---
title: Update
description: Update Design System Studio to a newer version in Claude Code or Codex.
---

# Update

Your design systems and the data in `.dss` stay as they are when you update. The [changelog](https://github.com/jonsoku-dev/design-system-studio/blob/main/CHANGELOG.md) lists what changed in each version.

First, download the new ZIP and check it, as in [Install](./install.md#step-1-download).

## Claude Code

Replace the folder with the new version, and then update:

```bash
rm -rf ./design-system-studio-claude
unzip design-system-studio-claude-v<version>.zip -d ./design-system-studio-claude
claude plugin marketplace update design-system-studio-local
claude plugin update design-system-studio@design-system-studio-local
```

Restart Claude Code.

If you use `--plugin-dir`, you only need to replace the folder.

## Codex

1. Copy the `DSS_WORKSPACE` path from `design-system-studio-codex/.mcp.json`. The new version does not have it.

2. Replace the folder:

   ```bash
   rm -rf ./design-system-studio-codex
   unzip design-system-studio-codex-v<version>.zip -d ./design-system-studio-codex
   ```

3. Put the path back into the new `.mcp.json`, and install again:

   ```bash
   codex plugin add design-system-studio@design-system-studio-local
   ```

4. Restart Codex.

## Check the version

```bash
claude plugin list
codex plugin list
```

## Go back to an earlier version

Use the same steps with an earlier ZIP from the [releases page](https://github.com/jonsoku-dev/design-system-studio/releases). For Claude Code, [uninstall](./uninstall.md) the plugin and install the earlier version, because `claude plugin update` is for newer versions.

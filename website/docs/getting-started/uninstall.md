---
title: Uninstall
description: Remove Design System Studio from Claude Code and Codex completely, including caches, downloaded files and project data, without losing the design systems you made.
---

# Uninstall

This page removes the plugin from Claude Code and Codex, and then every file it leaves behind.

:::danger[Save your design systems first]
Unless you chose an output folder, Design System Studio saves what it generates in `.dss/generated/` inside your project. **Deleting `.dss` deletes those design systems.** Uninstalling the plugin alone does not touch them.
:::

## What is stored where

```mermaid
flowchart TB
  accTitle: Where Design System Studio stores files
  accDescr: The plugin is in the host's folder, the downloaded files are where you unzipped them, and your work is in each project.
  subgraph host["Claude Code or Codex"]
    registration["Plugin registration"]
    cache["Plugin cache"]
  end
  subgraph download["Where you unzipped it"]
    folder["Plugin folder and ZIP"]
  end
  subgraph project["Each project"]
    state[".dss: settings and history"]
    generated[".dss/generated: your design systems"]
    output["Any output folder you chose"]
  end
  folder -->|install| registration
  folder -->|copy| cache
```

| What | Where | Removed by the uninstall command? |
| --- | --- | --- |
| Claude Code registration | `~/.claude/settings.json` (or `.claude/settings.json` in a project) | Yes |
| Claude Code cache | `~/.claude/plugins/cache/design-system-studio-local/` | **No.** Delete it yourself. |
| Codex registration | `~/.codex/config.toml` | Yes |
| Codex cache | `~/.codex/plugins/cache/design-system-studio-local/` | Yes. An empty folder can remain. |
| The folder you unzipped, and the ZIP | Where you put them | No |
| Project data | `.dss/` in each project | No |
| Design systems you generated | `.dss/generated/`, or the folder you chose | No |
| [Child design systems](../guides/share.md) | `.dss/inherited/` | No |

Design System Studio does not install a background service, a scheduled job, a global npm package or a shell command. There is nothing to remove from those places.

If you set `CLAUDE_CONFIG_DIR` or `CODEX_HOME`, use that folder instead of `~/.claude` or `~/.codex` on this page.

## Step 1. Save your work {#step-1-save-your-work}

In each project where you used the plugin, look for generated design systems:

```bash
ls .dss/generated
```

Copy the ones you want to keep to a folder outside `.dss`:

```bash
cp -R .dss/generated ./design-system-backup
```

If you made [child design systems](../guides/share.md), copy them too:

```bash
cp -R .dss/inherited ./inherited-backup
```

The generated files do not need the plugin. Your tokens, components and documentation site keep working after you uninstall it.

## Step 2. Stop Studio

- If you started Studio from a terminal, press <kbd>Ctrl</kbd>+<kbd>C</kbd> there.
- If Claude Code or Codex started it, close that session. Studio stops with it.

## Step 3. Remove it from Claude Code

### If you used `--plugin-dir`

Nothing was installed. Start Claude Code without `--plugin-dir`, remove the option from any alias or script, and go to [Step 5](#step-5-delete-the-downloaded-files).

### If you installed it from the local marketplace

1. Uninstall the plugin and remove its marketplace:

   ```bash
   claude plugin uninstall design-system-studio@design-system-studio-local
   claude plugin marketplace remove design-system-studio-local
   ```

   If you installed it for one project, run this in that project instead:

   ```bash
   claude plugin uninstall design-system-studio@design-system-studio-local --scope project
   claude plugin marketplace remove design-system-studio-local
   ```

   This edits `.claude/settings.json`, which your team may share. Commit the change if you want it removed for everyone.

2. Delete the cached copy. Claude Code keeps it after the uninstall:

   ```bash
   rm -rf ~/.claude/plugins/cache/design-system-studio-local
   ```

3. Restart Claude Code.

## Step 4. Remove it from Codex

1. Remove the plugin and its marketplace:

   ```bash
   codex plugin remove design-system-studio@design-system-studio-local
   codex plugin marketplace remove design-system-studio-local
   ```

2. Delete the empty cache folder, if there is one:

   ```bash
   rm -rf ~/.codex/plugins/cache/design-system-studio-local
   ```

3. If you also added the MCP server to Codex by hand, remove that entry:

   ```bash
   codex mcp remove design-system-studio
   ```

4. Restart Codex.

## Step 5. Delete the downloaded files {#step-5-delete-the-downloaded-files}

Delete the folder you unzipped and the files you downloaded. If you used the folder names from the [installation guide](./install.md), run this where you unzipped them:

```bash
rm -rf ./design-system-studio-claude ./design-system-studio-codex
rm -f design-system-studio-claude-v*.zip design-system-studio-codex-v*.zip
```

`CHECKSUMS.sha256` and `INSTALL_GUIDE.ko.md` came with the same download, so you can delete them too.

## Step 6. Delete the project data

This step is optional. Keep `.dss` if you plan to reinstall.

1. List the projects that have data. This only prints folders:

   ```bash
   find ~ -type d \( -name .dss -o -name .dss-studio \) -not -path '*/node_modules/*' -prune 2>/dev/null
   ```

2. Check that you saved everything you need from `.dss/generated` ([Step 1](#step-1-save-your-work)).

3. In each project, delete the data:

   ```bash
   rm -rf .dss .dss-studio
   ```

`.dss` holds the Studio state, revision history, approval records, benchmarks you registered and local improvement records. Deleting it also deletes the undo history.

If you set `DSS_STATE_DIR`, `--state-dir` or `--project-dir`, the data is in that folder instead. Remove `DSS_*` lines from your shell profile as well.

## Step 7. Remove it from your app

Do this only if you no longer want the design system itself.

- **Generated code in your app.** Replace the imports of the generated components and `tokens.css` before you delete them. Otherwise the build fails.
- **Packages you published to npm.** Uninstalling does not unpublish them. Use `npm deprecate` or `npm unpublish`, and check the [npm unpublish policy](https://docs.npmjs.com/policies/unpublish) first.
- **Changes that Figma Flow made in Figma.** Uninstalling does not undo them. Restore an earlier version in Figma.

## Check that everything is gone

```bash
claude plugin list
claude plugin marketplace list
codex plugin list
ls -d ~/.claude/plugins/cache/design-system-studio-local ~/.codex/plugins/cache/design-system-studio-local
```

The first three commands must not show `design-system-studio`. The last one must say `No such file or directory` for both folders.

Claude Code can keep the plugin name in a list of uninstalled plugins in `~/.claude.json`. It is only a record and loads nothing.

## On Windows

The `claude` and `codex` commands are the same. In PowerShell, delete folders like this:

```powershell
Remove-Item -Recurse -Force "$HOME\.claude\plugins\cache\design-system-studio-local"
Remove-Item -Recurse -Force "$HOME\.codex\plugins\cache\design-system-studio-local"
```

We have not tested Design System Studio on Windows.

## If something goes wrong

### "Plugin is enabled at project scope"

You installed it for one project. Run the uninstall command in that project with `--scope project`. To turn it off only for yourself, run:

```bash
claude plugin disable design-system-studio@design-system-studio-local --scope local
```

### You deleted the unzipped folder first

Claude Code then shows `failed to load: cache-miss`. The commands in Step 3 and Step 4 still work.

### Temporary folders are left over

The plugin deletes its temporary folders when it exits. After a crash, some can remain. List them:

```bash
find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'dss-*' 2>/dev/null
```

Delete the ones that start with `dss-mcp-session-` or `dss-wt-exp-`. If there was a `dss-wt-exp-` folder, also run `git worktree prune` in the project where you ran the experiment.

## Turn it off without uninstalling

```bash
claude plugin disable design-system-studio@design-system-studio-local
claude plugin enable design-system-studio@design-system-studio-local
```

## Reinstall

Follow the [installation guide](./install.md). If you kept `.dss`, your earlier work is still there.

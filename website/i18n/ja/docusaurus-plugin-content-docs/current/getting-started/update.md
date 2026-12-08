---
title: アップデート
description: Claude CodeまたはCodexのDesign System Studioを新しいバージョンにアップデートします。
---

# アップデート

アップデートしても、作ったデザインシステムと`.dss`のデータはそのまま残ります。各バージョンの変更点は[変更履歴](https://github.com/jonsoku-dev/design-system-studio/blob/main/CHANGELOG.md)にあります。

まず、[インストール](./install.md#step-1-download)と同じ手順で新しいZIPをダウンロードし、ファイルを確認します。

## Claude Code

フォルダーを新しいバージョンに置き換えてから、アップデートします。

```bash
rm -rf ./design-system-studio-claude
unzip design-system-studio-claude-v<version>.zip -d ./design-system-studio-claude
claude plugin marketplace update design-system-studio-local
claude plugin update design-system-studio@design-system-studio-local
```

Claude Codeを再起動します。

`--plugin-dir`で使っている場合は、フォルダーを置き換えるだけで済みます。

## Codex

1. `design-system-studio-codex/.mcp.json`から`DSS_WORKSPACE`のパスを控えます。新しいバージョンのファイルには、この設定が入っていません。

2. フォルダーを置き換えます。

   ```bash
   rm -rf ./design-system-studio-codex
   unzip design-system-studio-codex-v<version>.zip -d ./design-system-studio-codex
   ```

3. 控えたパスを新しい`.mcp.json`に設定し、もう一度インストールします。

   ```bash
   codex plugin add design-system-studio@design-system-studio-local
   ```

4. Codexを再起動します。

## バージョンを確認する

```bash
claude plugin list
codex plugin list
```

## 以前のバージョンに戻す

[リリースページ](https://github.com/jonsoku-dev/design-system-studio/releases)から以前のZIPをダウンロードし、同じ手順で進めます。ただし、`claude plugin update`は新しいバージョンに上げるためのコマンドです。Claude Codeでは、プラグインを[アンインストール](./uninstall.md)してから以前のバージョンをインストールしてください。

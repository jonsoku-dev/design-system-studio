---
title: インストール
description: Design System Studioをダウンロードし、ファイルを確認して、Claude CodeまたはCodexにインストールします。
---

# インストール

## 必要なもの

- [Node.js](https://nodejs.org/) 20以降。バージョンは`node -v`で確認できます。
- Claude CodeまたはCodex

`npm install`を実行する必要はありません。必要なものはすべてダウンロードファイルに入っています。

動作はmacOSで確認しています。自動テストはLinuxでも実行しています。Windowsでは動作を確認していません。

## ステップ1. ダウンロードする {#step-1-download}

[最新のリリース](https://github.com/jonsoku-dev/design-system-studio/releases/latest)を開き、`CHECKSUMS.sha256`と、お使いのツール用のZIPをダウンロードします。

| ツール | ファイル |
| --- | --- |
| Claude Code | `design-system-studio-claude-v<version>.zip` |
| Codex | `design-system-studio-codex-v<version>.zip` |

ファイルが正しくダウンロードできたか確認します。

```bash
shasum -a 256 --ignore-missing -c CHECKSUMS.sha256
```

Linuxでは、`shasum -a 256`の代わりに`sha256sum`を使います。

## ステップ2. Claude Codeにインストールする

ZIPを、今後も残しておくフォルダーに展開します。Claude Codeはそこからプラグインを読み込みます。

```bash
unzip design-system-studio-claude-v*.zip -d ./design-system-studio-claude
```

次に、どちらかの方法を選びます。

**一度だけ試す場合:** 何もインストールされません。

```bash
claude --plugin-dir ./design-system-studio-claude
```

**すべてのプロジェクトにインストールする場合:**

```bash
claude plugin marketplace add ./design-system-studio-claude
claude plugin install design-system-studio@design-system-studio-local
```

現在のプロジェクトだけにインストールするには、両方のコマンドに`--scope project`を付けます。

## ステップ2. Codexにインストールする {#step-2-install-in-codex}

1. ZIPを展開します。

   ```bash
   unzip design-system-studio-codex-v*.zip -d ./design-system-studio-codex
   ```

2. `design-system-studio-codex/.mcp.json`を開き、プロジェクトのフォルダーを`DSS_WORKSPACE`として追加します。フルパスで指定してください。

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

3. プラグインをインストールします。

   ```bash
   codex plugin marketplace add ./design-system-studio-codex
   codex plugin add design-system-studio@design-system-studio-local
   ```

:::warning[Codexでは`DSS_WORKSPACE`を必ず設定してください]
設定しないと、プラグインは一時フォルダーで動作し、プロジェクトの中を参照できません。この一時フォルダーはCodexを終了すると削除されます。また、Codexはインストール時にプラグインをコピーします。このファイルを変更したら、`codex plugin add`をもう一度実行してください。
:::

## ステップ3. 動作を確認する

```bash
claude plugin list
codex plugin list
```

`design-system-studio`と、ダウンロードしたバージョンが表示されれば成功です。新しいセッションを開始して、次のように聞いてみてください。

> Design System Studioは使える状態？ステータスを確認して。

うまく動かない場合は、[トラブルシューティング](../troubleshooting.md)をご覧ください。

## 次のステップ

- [最初のデザインシステムを作る](./quick-start.md)
- プラグインを[アップデート](./update.md)または[アンインストール](./uninstall.md)する

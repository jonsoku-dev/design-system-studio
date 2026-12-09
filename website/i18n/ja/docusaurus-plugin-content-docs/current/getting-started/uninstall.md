---
title: アンインストール
description: 作ったデザインシステムを残したまま、Design System StudioをClaude CodeとCodexから完全に削除します。キャッシュ、ダウンロードしたファイル、プロジェクトのデータの削除方法も説明します。
---

# アンインストール

このページでは、Claude CodeとCodexからプラグインを削除し、その後に残るファイルもすべて削除する手順を説明します。

:::danger[先にデザインシステムを保存してください]
出力先を指定しなかった場合、生成したデザインシステムはプロジェクト内の`.dss/generated/`に保存されています。**`.dss`を削除すると、このデザインシステムも削除されます。** プラグインをアンインストールするだけなら、影響はありません。
:::

## どこに何が保存されているか

```mermaid
flowchart TB
  accTitle: Design System Studioがファイルを保存する場所
  accDescr: プラグインはClaude CodeまたはCodexのフォルダーに、ダウンロードしたファイルは展開した場所に、作ったものは各プロジェクトにあります。
  subgraph host["Claude CodeまたはCodex"]
    registration["プラグインの登録情報"]
    cache["プラグインのキャッシュ"]
  end
  subgraph download["ZIPを展開した場所"]
    folder["プラグインのフォルダーとZIP"]
  end
  subgraph project["各プロジェクト"]
    state[".dss: 設定と履歴"]
    generated[".dss/generated: 作ったデザインシステム"]
    output["指定した出力先フォルダー"]
  end
  folder -->|"インストール"| registration
  folder -->|"コピー"| cache
```

| 種類 | 場所 | アンインストールで消えるか |
| --- | --- | --- |
| Claude Codeの登録情報 | `~/.claude/settings.json`(プロジェクトにインストールした場合は、そのプロジェクトの`.claude/settings.json`) | 消える |
| Claude Codeのキャッシュ | `~/.claude/plugins/cache/design-system-studio-local/` | **消えない**。手動で削除してください。 |
| Codexの登録情報 | `~/.codex/config.toml` | 消える |
| Codexのキャッシュ | `~/.codex/plugins/cache/design-system-studio-local/` | 消える。空のフォルダーが残ることがあります。 |
| 展開したフォルダーとZIP | 自分で保存した場所 | 消えない |
| プロジェクトのデータ | 各プロジェクトの`.dss/` | 消えない |
| 生成したデザインシステム | `.dss/generated/`、または指定したフォルダー | 消えない |
| [子デザインシステム](../guides/share.md) | `.dss/inherited/` | 消えない |

Design System Studioは、常駐サービス、定期実行ジョブ、グローバルのnpmパッケージ、シェルコマンドをインストールしません。そのため、これらの削除は不要です。

`CLAUDE_CONFIG_DIR`または`CODEX_HOME`を設定している場合は、このページの`~/.claude`または`~/.codex`を、設定したフォルダーに読み替えてください。

## ステップ1. 作ったものを保存する {#step-1-save-your-work}

プラグインを使ったプロジェクトごとに、生成したデザインシステムがあるか確認します。

```bash
ls .dss/generated
```

残したいものは、`.dss`の外のフォルダーにコピーします。

```bash
cp -R .dss/generated ./design-system-backup
```

[子デザインシステム](../guides/share.md)を作った場合は、それもコピーします。

```bash
cp -R .dss/inherited ./inherited-backup
```

生成したファイルは、プラグインがなくても使えます。トークン、コンポーネント、ドキュメントサイトは、アンインストールした後もそのまま動作します。

## ステップ2. Studioを停止する

- ターミナルからStudioを起動した場合は、そのターミナルで<kbd>Ctrl</kbd>+<kbd>C</kbd>を押します。
- Claude CodeまたはCodexが起動した場合は、そのセッションを閉じます。Studioも一緒に停止します。

## ステップ3. Claude Codeから削除する

### `--plugin-dir`で使っていた場合

何もインストールされていません。今後は`--plugin-dir`を付けずにClaude Codeを起動してください。エイリアスやスクリプトにこのオプションがあれば削除し、[ステップ5](#step-5-delete-the-downloaded-files)に進みます。

### ローカルのマーケットプレイスからインストールした場合

1. プラグインをアンインストールし、マーケットプレイスも削除します。

   ```bash
   claude plugin uninstall design-system-studio@design-system-studio-local
   claude plugin marketplace remove design-system-studio-local
   ```

   特定のプロジェクトにだけインストールした場合は、上のコマンドの代わりに、そのプロジェクトで次のコマンドを実行します。

   ```bash
   claude plugin uninstall design-system-studio@design-system-studio-local --scope project
   claude plugin marketplace remove design-system-studio-local
   ```

   このコマンドは`.claude/settings.json`を書き換えます。このファイルはチームで共有していることがあります。全員の環境から削除したい場合は、変更をコミットしてください。

2. キャッシュを削除します。Claude Codeは、アンインストールした後もプラグインのコピーをキャッシュに残します。

   ```bash
   rm -rf ~/.claude/plugins/cache/design-system-studio-local
   ```

3. Claude Codeを再起動します。

## ステップ4. Codexから削除する

1. プラグインとマーケットプレイスを削除します。

   ```bash
   codex plugin remove design-system-studio@design-system-studio-local
   codex plugin marketplace remove design-system-studio-local
   ```

2. 空のキャッシュフォルダーが残っていれば削除します。

   ```bash
   rm -rf ~/.codex/plugins/cache/design-system-studio-local
   ```

3. MCPサーバーを手動でもCodexに追加していた場合は、その設定も削除します。

   ```bash
   codex mcp remove design-system-studio
   ```

4. Codexを再起動します。

## ステップ5. ダウンロードしたファイルを削除する {#step-5-delete-the-downloaded-files}

展開したフォルダーと、ダウンロードしたファイルを削除します。[インストールガイド](./install.md)と同じフォルダー名を使った場合は、ZIPを展開した場所で次のコマンドを実行します。

```bash
rm -rf ./design-system-studio-claude ./design-system-studio-codex
rm -f design-system-studio-claude-v*.zip design-system-studio-codex-v*.zip
```

`CHECKSUMS.sha256`と`INSTALL_GUIDE.ko.md`も同じリリースでダウンロードしたファイルなので、削除してかまいません。

## ステップ6. プロジェクトのデータを削除する

このステップは任意です。再インストールする予定があれば、`.dss`を残しておいてください。

1. データがあるプロジェクトを一覧にします。このコマンドはフォルダーを表示するだけです。

   ```bash
   find ~ -type d \( -name .dss -o -name .dss-studio \) -not -path '*/node_modules/*' -prune 2>/dev/null
   ```

2. `.dss/generated`から必要なものをすべて保存したか確認します([ステップ1](#step-1-save-your-work))。

3. 各プロジェクトでデータを削除します。

   ```bash
   rm -rf .dss .dss-studio
   ```

`.dss`には、Studioの状態、リビジョン履歴、承認記録、登録したベンチマーク、ローカルの改善記録が入っています。削除すると、変更を元に戻すための履歴も消えます。

`DSS_STATE_DIR`、`--state-dir`、`--project-dir`のいずれかを指定していた場合、データは指定したフォルダーにあります。シェルの設定ファイルに`DSS_*`の行があれば、それも削除してください。

## ステップ7. アプリから取り除く

デザインシステム自体も不要になった場合だけ行ってください。

- **アプリに組み込んだ生成コード。** 生成したコンポーネントと`tokens.css`のインポートを別のものに置き換えてから、ファイルを削除します。先に削除するとビルドが失敗します。
- **npmに公開したパッケージ。** アンインストールしても公開は取り消されません。先に[npmの公開取り消しポリシー](https://docs.npmjs.com/policies/unpublish)を確認してから、`npm deprecate`または`npm unpublish`を使ってください。
- **Figma FlowがFigmaに加えた変更。** アンインストールしても元に戻りません。Figmaで以前のバージョンを復元してください。

## すべて削除できたか確認する

```bash
claude plugin list
claude plugin marketplace list
codex plugin list
ls -d ~/.claude/plugins/cache/design-system-studio-local ~/.codex/plugins/cache/design-system-studio-local
```

最初の3つのコマンドで`design-system-studio`が表示されず、最後のコマンドで両方のフォルダーに`No such file or directory`と表示されれば、削除は完了です。

Claude Codeは、アンインストール済みプラグインの一覧として、プラグイン名を`~/.claude.json`に残すことがあります。これは記録だけで、何も読み込みません。

## Windowsの場合

`claude`と`codex`のコマンドは同じです。PowerShellでは、次のようにフォルダーを削除します。

```powershell
Remove-Item -Recurse -Force "$HOME\.claude\plugins\cache\design-system-studio-local"
Remove-Item -Recurse -Force "$HOME\.codex\plugins\cache\design-system-studio-local"
```

Design System Studioは、Windowsでは動作を確認していません。

## うまくいかないとき

### `Plugin is enabled at project scope`と表示される

特定のプロジェクトにインストールされています。そのプロジェクトで、`--scope project`を付けてアンインストールコマンドを実行してください。自分の環境だけで無効にするには、次のコマンドを実行します。

```bash
claude plugin disable design-system-studio@design-system-studio-local --scope local
```

### 展開したフォルダーを先に削除してしまった

Claude Codeに`failed to load: cache-miss`と表示されます。ステップ3とステップ4のコマンドはそのまま使えます。

### 一時フォルダーが残っている

プラグインは終了時に一時フォルダーを削除します。クラッシュした場合は、残ることがあります。次のコマンドで一覧を表示します。

```bash
find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'dss-*' 2>/dev/null
```

`dss-mcp-session-`または`dss-wt-exp-`で始まるものを削除してください。`dss-wt-exp-`のフォルダーがあった場合は、改善の実験を実行したプロジェクトで`git worktree prune`も実行してください。

## アンインストールせずに無効にする

1つ目のコマンドで無効に、2つ目のコマンドで有効に戻せます。

```bash
claude plugin disable design-system-studio@design-system-studio-local
claude plugin enable design-system-studio@design-system-studio-local
```

## 再インストールする

[インストールガイド](./install.md)の手順に従ってください。`.dss`を残していれば、以前の作業内容もそのまま残っています。

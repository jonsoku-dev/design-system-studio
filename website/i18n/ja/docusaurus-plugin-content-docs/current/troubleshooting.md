---
title: トラブルシューティング
description: Design System Studioでよくある問題と解決方法です。
---

# トラブルシューティング

## プラグインが表示されない

1. `claude plugin list`または`codex plugin list`で、プラグインがインストールされ、有効になっているか確認します。
2. `node -v`で20以降が表示されるか確認します。
3. Claude CodeまたはCodexを再起動します。

Claude Codeに`failed to load: cache-miss`と表示される場合は、展開したフォルダーが移動または削除されています。同じ場所にもう一度展開するか、[アンインストール](./getting-started/uninstall.md)してから新しい場所でインストールし直してください。

Claude Codeでは、信頼したフォルダーでだけプラグインのツールが起動します。プロジェクトを開いたときに、フォルダーを信頼するか確認されたら、承認してください。

## Codexがプロジェクトを認識しない

`.mcp.json`で`DSS_WORKSPACE`を設定し、`codex plugin add`をもう一度実行してください。手順は[Codexにインストールする](./getting-started/install.md#step-2-install-in-codex)をご覧ください。

## 生成したファイルが見つからない

プロジェクトの`.dss/generated/`を確認してください。ファイル管理アプリによっては、ドットで始まるフォルダーが表示されません。出力先を選ぶには、「`./design-system`に生成して」と伝えるか、`--out-dir`を使います。

## 別のプロジェクトの続きになってしまう

毎回プロジェクト名を伝えてください。[プロジェクトに名前を付ける](./guides/create.md#name-each-project)をご覧ください。

## Studioが開かない

- ポートが使用中の場合は、`--port 4180`のように別のポートを指定して起動します。
- 表示されたアドレスをそのまま開いてください。`127.0.0.1`は、同じコンピューターからしか開けません。
- Studioは、起動元のセッションまたはターミナルを閉じると停止します。

## Studioでシークレットを求められる

ターミナルからStudioを起動すると、シークレットが表示されます。[オペレーターシークレット](./guides/studio.md#the-operator-secret)をご覧ください。

## Figmaで`PermissionDeniedError`と表示される

これは初期設定の動作で、AIエージェントには変更できません。[ターミナルで編集プランを作成](./guides/figma.md#make-an-edit-plan)してください。

## チェック結果が`INCOMPLETE`になる

新しいデザインシステムでは正常です。67項目のチェックのうち42項目は、ブラウザまたは人による確認が必要です。[品質をチェックする](./guides/create.md#check-the-quality)をご覧ください。

## npmへの公開がブロックされる

`dss npm-publish dry-run`を実行し、`blockers`を確認してください。最も多い原因は、プロジェクトにTypeScriptがインストールされていないことです。

## `... is not valid JSON`と表示される

エラーに表示されたファイルの記録が壊れています。`governance-state.json`、`failure-records.json`、`preferences.json`、`studio-state.json`で起こることがあります。プラグインは記録を上書きせずに停止します。JSONを修正するか、ファイルを別の場所に移して記録なしで再開してください。`governance-state.json`の場合、ファイルにあった承認と公開トークンは使えなくなります。`studio-state.json`の場合、Studioはプロジェクトなしで起動します。

## Node.js 22で改善の実験が失敗する

バージョン1.0.2以降にアップデートしてください。

## それでも解決しない場合

[Issueを作成](https://github.com/jonsoku-dev/design-system-studio/issues/new/choose)し、Design System Studioのバージョン、OS、Node.jsのバージョン、エラーメッセージを書いてください。非公開のパスや名前は、投稿する前に消してください。

---
title: 設定
description: Design System Studioの環境変数、プロジェクトのフォルダー、保存されるファイルを説明します。
---

# 設定

Claude Codeでは、設定は必要ありません。Codexでは、[`DSS_WORKSPACE`を設定](../getting-started/install.md#step-2-install-in-codex)してください。

## 環境変数

| 変数 | 設定内容 | 初期値 |
| --- | --- | --- |
| `DSS_WORKSPACE` | プロジェクトのフォルダー。Codexでは必須です。 | プロジェクトと判定された最も近いフォルダー、または現在のフォルダー |
| `DSS_STATE_DIR` | データを保存するフォルダー | プロジェクトのフォルダーにある`.dss` |
| `DSS_KNOWLEDGE_DIR` | UIライブラリのナレッジが入ったフォルダー | ダウンロードファイルに含まれるナレッジ |
| `DSS_STUDIO_OPERATOR_SECRET` | Studioの[オペレーターシークレット](../guides/studio.md#the-operator-secret) | 毎回新しく作られるランダムな値 |
| `DSS_ALLOW_MCP_WORKTREE_EXEC` | `1`にすると、改善の実験に含まれるテストを手元のコンピューターで実行するよう、AIエージェントが要求できる | オフ |

実験のコードを信頼できる場合を除き、`DSS_ALLOW_MCP_WORKTREE_EXEC`はオフのままにしてください。

## プロジェクトのフォルダーの決まり方

```mermaid
flowchart TB
  accTitle: プロジェクトのフォルダーを決める順序
  accDescr: 最初にworkspaceオプション、次にDSS_WORKSPACE、その次にプロジェクトと判定された最も近いフォルダー、最後に現在のフォルダーを使います。
  option{"--workspaceの指定は?"} -->|"あり"| useOption["その値を使う"]
  option -->|"なし"| variable{"DSS_WORKSPACEの設定は?"}
  variable -->|"あり"| useVariable["その値を使う"]
  variable -->|"なし"| nearest{"現在のフォルダーか上位にプロジェクトは?"}
  nearest -->|"あり"| useNearest["最も近いものを使う"]
  nearest -->|"なし"| current["現在のフォルダーを使う"]
```

`.git`、`pnpm-workspace.yaml`、`graph/project-graph.json`、`.dss-studio.json`のいずれかがあるフォルダーを、プロジェクトと判定します。プラグイン自体のインストール先をプロジェクトとして使うことはありません。

## `.dss`のファイル

| ファイルまたはフォルダー | 内容 |
| --- | --- |
| `generated/` | フォルダーを指定せずに生成したデザインシステム |
| `studio-state.json` | Studioで開いているデザインシステムと、その履歴 |
| `governance-state.json` | 承認記録 |
| `failure-records.json` | 却下された提案とデザインへのフィードバック |
| `preferences.json` | MCPツールで保存した好み |
| `existing-design.json` | 既存のコード、Webサイト、Figmaファイル、スクリーンショットから読み取った値 |
| `inherited/` | [子デザインシステム](../guides/share.md)と、それぞれが使う会社のデザインシステムのバージョン |
| `benchmarks/`、`custom-benchmarks/` | 登録した情報源 |
| `self-improvement/`、`plugin-self-improvement/` | ローカルの改善記録 |
| `external-projects/` | ほかのプロジェクトの記録(有効にした場合) |

ファイルは、それぞれの機能を初めて使ったときに作られます。

`.dss/`を`.gitignore`に追加し、残しておきたいデザインシステムは自分で決めたフォルダーに生成することをおすすめします。

```text title=".gitignore"
.dss/
```

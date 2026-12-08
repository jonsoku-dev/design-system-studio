---
title: アーキテクチャ
description: Design System Studioの構成要素と連携の仕組み、リポジトリ内の場所を説明します。
---

# アーキテクチャ

## 全体の構成

```mermaid
flowchart TB
  accTitle: Design System Studioの構成
  accDescr: Claude CodeとCodexは共通のMCPサーバーとやり取りします。MCPサーバー、コマンドライン、Studioは同じパッケージを使い、データをプロジェクトに保存します。
  claude["Claude Code"] -->|MCP| server["MCPサーバー"]
  codex["Codex"] -->|MCP| server
  terminal["ターミナル"] --> cli["コマンドライン"]
  browser["ブラウザ"] -->|127.0.0.1| studio["Studio"]
  cli --> server
  server --> studio
  server --> design["デザインの提案と生成"]
  server --> improve["自己改善"]
  server --> integrations["外部連携"]
  server --> benchmarks["UIライブラリのナレッジ"]
  studio --> design
  design --> coreGraph["コアグラフ"]
  improve --> coreGraph
  integrations --> coreGraph
  benchmarks --> coreGraph
  server --> data[("プロジェクトの.dss")]
  studio --> data
```

Claude CodeとCodexは同じサーバーを使うため、デザインシステムはどちらでも同じように動作します。違うのは、プラグインのマニフェストと、各ツール向けの指示だけです。

## パッケージ

| パッケージ | 役割 |
| --- | --- |
| `core-graph` | 要件、決定事項、トークン、コンポーネント、ドキュメント、テストのつながりを保存する |
| `benchmark-pipeline` | UIライブラリを分析し、同梱のナレッジを書き出す |
| `design-intelligence` | 説明を読み取り、デザイン案を提案し、フィードバックを解釈して、ファイルを生成する |
| `integrations` | 仕様、拡張機能、Figma Flow用の編集プランを定義する |
| `self-improvement` | 問題を見つけ、実験を実行し、承認を管理する |
| `studio-app` | Studioのウェブページを動かす |
| `mcp-server` | MCPツールとコマンドラインを提供する |
| `plugin-packager` | ZIPファイルを作る |

`native/dss-fast`は、大きなフォルダーをスキャンするためのRustプログラムです。必須ではなく、なくてもプラグインは同じように動作します。ダウンロードファイルには含まれていません。

## すべてのもとになる1つの仕様

デザインシステムには、`spec/design-system.spec.json`という仕様が1つあります。トークン、コンポーネント、ドキュメントサイト、Figma用データは、すべてこの仕様から作られます。チャットやStudioで編集すると、この仕様が変わります。

```mermaid
flowchart LR
  accTitle: すべてのもとになる1つの仕様
  accDescr: チャットとStudioで仕様を編集し、すべての出力ファイルを仕様から作ります。
  chat["チャット"] --> spec["仕様"]
  studio["Studio"] --> spec
  spec --> tokens["トークン"]
  spec --> components["コンポーネント"]
  spec --> docs["ドキュメントサイト"]
  spec --> figma["Figma用データ"]
```

## デザインを頼んだときの流れ

```mermaid
sequenceDiagram
  accTitle: 依頼からファイルが生成されるまで
  accDescr: 人が依頼すると、AIがプラグインを呼び出してデザイン案を提案します。人が選ぶと、プラグインがファイルを書き出します。
  actor You as ユーザー
  participant AI as Claude CodeまたはCodex
  participant DSS as Design System Studio
  participant Project as プロジェクト
  You->>AI: プロダクトを説明
  AI->>DSS: デザイン案を依頼
  DSS-->>AI: 3つのデザイン案
  AI-->>You: 比較用に提示
  You->>AI: 選んで感想を伝える
  AI->>DSS: デザインシステムの生成を依頼
  DSS->>Project: ファイルを書き出す
  DSS-->>AI: ファイルの一覧
  AI-->>You: 完了
```

## さらに詳しく

リポジトリに、より詳しい[アーキテクチャのドキュメント](https://github.com/jonsoku-dev/design-system-studio/blob/main/docs/architecture/ARCHITECTURE.md)があります。コードを変更する場合は、まず[コントリビューションガイド](https://github.com/jonsoku-dev/design-system-studio/blob/main/CONTRIBUTING.ja.md)を読んでください。

---
title: 改善をレビューする
description: Design System Studioに繰り返し起きる問題を探させ、どの改善を採用するかを自分で決めます。
---

# 改善をレビューする

Design System Studioは、使われ方の中から繰り返し起きる問題を探し、改善を提案できます。それぞれの提案をどう扱うかは、自分で決めます。この機能を使うかどうかは任意です。

```mermaid
flowchart LR
  accTitle: 改善の流れ
  accDescr: プラグインが問題をスキャンし、改善案を隔離した環境でテストして、レポートを書きます。人が承認、却下、または差し戻しをします。
  scan["スキャン"] --> test["隔離してテスト"]
  test --> report["レポート"]
  report --> decide{"人が判断"}
  decide -->|"承認"| accepted["承認済み"]
  decide -->|"要改善"| test
  decide -->|"却下"| rejected["却下済み"]
```

## 制限

- 頼んだときだけ実行されます。常駐サービスはインストールしません。
- 記録は手元のコンピューターの`.dss`に残ります。
- Studioで有効にしない限り、ほかのプロジェクトは調べません。
- 自分自身のルールやテストは変更できず、自分のレポートも承認できません。

## 実行する

> 改善できるところをスキャンして、レポートを見せて。

または、[既存のプロジェクトをチェックする](./audit.md)で設定した`dss`エイリアスを使います。

```bash
dss improve scan
dss improve report
```

## 判断する

[Studio](./studio.md)で**Self-Improvement**を開くか、ターミナルで次のコマンドを実行します。

```bash
dss improve decide --report-id <id> --status approved --decided-by "自分の名前" --note "理由"
```

指定できるステータスは、`approved`(承認)、`needs_improvement`(要改善)、`on_hold`(保留)、`rejected`(却下)、`discussing`(検討中)です。確認を求められたら、`yes`と入力します。

却下した提案は、メモと一緒に`.dss/failure-records.json`に保存されます。以降のスキャンは、誰かが提案を変更するか再開するまで同じ問題をスキップします。「AIっぽすぎる」のようなフィードバックも個人の好みとして保存され、スキャンはこれを欠陥として扱いません。

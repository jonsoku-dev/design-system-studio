---
title: Figmaで使う
description: 生成されたFigma用データを使い、明示的な許可を与えてFigma Flow用の編集プランを作成します。
---

# Figmaで使う

Design System Studio自体はFigmaに接続しません。代わりに、次の2つを用意します。

- **Figma用データ。** 生成したデザインシステムには必ず`figma/figma-assets.json`が含まれます。バリアブルとコンポーネントを、ツールで読み取れる形式で収めたファイルです。
- **編集プラン。** 別のツールである**Figma Flow 1.5.1**を使っている場合は、Figma Flowで適用する変更内容をプラグインがプランとして書き出せます。

## 編集プランは初期設定で拒否されます

許可がない場合、プランのリクエストはすべて`PermissionDeniedError`で失敗します。AIエージェントは自分自身にこの許可を与えられません。そのため、プランはターミナルで作成します。

```mermaid
flowchart LR
  accTitle: 編集プランのリクエストを確認する流れ
  accDescr: ファイルと操作の両方が許可されている場合だけプランが作成されます。その後、Figma Flowがプランを適用します。
  request["リクエスト"] --> file{"ファイルは許可済み?"}
  file -->|"いいえ"| refuse["拒否"]
  file -->|"はい"| operation{"操作は許可済み?"}
  operation -->|"いいえ"| refuse
  operation -->|"はい"| plan["編集プラン"]
  plan --> flow["Figma Flowが適用"]
```

## 編集プランを作成する {#make-an-edit-plan}

1. ファイルキーを調べます。FigmaファイルのURLで、`/design/`の後にある部分です。

2. 次のコマンドの2か所にファイルキーを入れて実行します。`dss`は、[既存のプロジェクトをチェックする](./audit.md)で設定したエイリアスです。

   ```bash
   dss figma sync --mode plan \
     --spec ./design-system/spec/design-system.spec.json \
     --file-key YOUR_FILE_KEY \
     --policy-json '{"readEnabled":true,"writeEnabled":true,"liveSyncEnabled":false,"allowedFileKeys":["YOUR_FILE_KEY"],"allowedOperations":["build-plan"]}' \
     > figma-plan.json
   ```

   この許可は、今回のコマンドにだけ有効です。保存されません。

3. `figma-plan.json`の内容を確認し、Figma Flowに渡します。

## Studioで試す

[Studio](./studio.md)の**Figma & Integrations**タブでは、許可と競合の仕組みを確認できます。サンプルファイルを使うので、実際のFigmaファイルは変更されません。

## 元に戻す

プラグインをアンインストールしても、Figma Flowが加えた変更は元に戻りません。Figmaで以前のバージョンを復元してください。

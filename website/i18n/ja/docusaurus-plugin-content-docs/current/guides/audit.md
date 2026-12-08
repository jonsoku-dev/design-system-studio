---
title: 既存のプロジェクトをチェックする
description: 既存のコードからデザインシステムの下書きを抽出し、デザインシステムに沿っていない色やスタイルを見つけます。
---

# 既存のプロジェクトをチェックする

コマンドの例では、次のエイリアスを使います。

```bash
alias dss='node /full/path/to/design-system-studio-claude/runtime/cli.mjs'
```

どのステップも、Claude CodeやCodexにふだんの言葉で頼めます。

## コードから下書きを抽出する

アプリはあるもののデザインシステムがない場合は、ここから始めます。

```bash
dss extract --project-dir ./src --out ./draft.spec.json
```

プラグインがCSS、SCSS、TypeScript、JavaScriptを読み取ります。すでに使っている色、サイズ、フォント、コンポーネントを集め、よく似た重複を指摘します。コードは変更しません。

下書きにはフォルダーのフルパスが含まれます。ファイルを共有する前に消してください。

## デザインシステムに沿っていない箇所を見つける

```bash
dss audit --project-dir ./src --spec ./design-system/spec/design-system.spec.json
```

問題ごとに、ファイル、行、修正の提案が表示されます。

| ルール | 意味 |
| --- | --- |
| `raw-color-literal` | トークンではなく、`#ff0055`のような色を直接書いている |
| `hardcoded-radius` | トークンではなく、角丸の値を直接書いている |
| `inline-untokenized-style` | インラインスタイルでトークンを使っていない |
| `disallowed-component-duplication` | デザインシステムにあるコンポーネントを別に作っている |

このチェックはファイルを読み取るだけです。

## AIっぽいデザインになっていないかチェックする

```bash
dss anti-slop audit --html-file page.html --css-file styles.css --design-md-file DESIGN.md
```

紫のグラデーション、浮遊するぼかし、低いコントラスト、フォーカススタイルの不足などを探します。`dss anti-slop fix`は変更案を表示するだけで、ファイルには書き込みません。

## 新しいバージョンに移行する

仕様の2つのバージョンを比べた移行ガイドを作ってもらえます。

> 古い仕様ファイルと新しい仕様ファイルを比べて、移行ガイドを書いて。

移行ガイドには、削除または名前が変わったトークン、コンポーネントの変更、自動編集のヒントが載ります。

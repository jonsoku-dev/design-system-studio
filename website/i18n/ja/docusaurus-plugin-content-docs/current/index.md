---
slug: /
title: はじめに
description: Design System Studioは、短い説明から実際に使えるデザインシステムを作る、Claude CodeとCodex向けの無料のオープンソースプラグインです。
---

# Design System Studio

Design System Studioは、**Claude Code**と**Codex**のプラグインです。作りたいプロダクトをふだんの言葉で説明し、3つのデザイン案から1つを選ぶと、トークン、Reactコンポーネント、ドキュメントサイト、サンプル画面ができあがります。

![プロダクトを説明してデザイン案を生成するStudioの画面](/img/studio-generate.png)

## 使い方の流れ

```mermaid
flowchart LR
  accTitle: 説明からデザインシステムができるまで
  accDescr: プロダクトを説明し、3つのデザイン案を比べ、感想を伝えて、ファイルを生成します。感想を伝えるステップは何度でも繰り返せます。
  describe["プロダクトを説明"] --> compare["3つのデザイン案を比較"]
  compare --> feedback["組み合わせて感想を伝える"]
  feedback --> generate["ファイルを生成"]
  generate --> edit["Studioで編集"]
  edit -->|"気が変わったら"| feedback
```

1. 「20代女性向けのコスメショップ」のように、作りたいものを伝えます。
2. プラグインがデザイン案を3つ提案します。色だけでなく、レイアウト、タイポグラフィ、情報の密度も異なります。
3. 気に入った部分を組み合わせ、「窮屈な感じがする」のようにふだんの言葉で感想を伝えます。
4. プラグインがデザインシステムをプロジェクトに書き出します。Studioというローカルのウェブページで編集もできます。

## 生成されるもの

| ファイル | 用途 |
| --- | --- |
| `DESIGN.md` | 人とAIエージェントのためのデザインルール |
| `tokens/` | CSS変数、Tailwind v4のテーマ、W3C形式のデザイントークン |
| `components/` | TypeScriptで書かれたReactコンポーネント |
| `docs-site/` | ブラウザで開けるドキュメントサイト |
| `examples/` | デスクトップとモバイルのサンプル画面 |
| `figma/` | Figma用のデータ |
| `spec/` | ほかのすべてのファイルのもとになる仕様 |

## 知っておきたいこと

- **無料のオープンソースです。** ライセンスは[MIT License](https://github.com/jonsoku-dev/design-system-studio/blob/main/LICENSE)です。Claude CodeまたはCodexのアカウントは別途必要です。
- **手元のコンピューターで動きます。** Design System Studioのサーバーはありません。[プライバシーとセキュリティ](./concepts/privacy.md)をご覧ください。
- **日本語、韓国語、英語に対応しています。** それぞれの言語のタイポグラフィも考慮します。
- **勝手に公開することはありません。** npmに公開するには、人による確認が必要です。
- **完全に削除できます。** [アンインストール](./getting-started/uninstall.md)をご覧ください。

## 次に読むページ

- プラグインを[インストール](./getting-started/install.md)する
- 約5分で[最初のデザインシステムを作る](./getting-started/quick-start.md)
- [既存のプロジェクトをチェック](./guides/audit.md)して、デザインシステムに沿っていない色やスタイルを見つける

:::info[AIエージェント向け]
このサイトには、目次の[llms.txt](pathname:///llms.txt)と、全文をまとめた[llms-full.txt](pathname:///llms-full.txt)があります。
:::

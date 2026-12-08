---
title: クイックスタート
description: Design System Studioで、最初のデザインシステムを約5分で作ります。
---

# クイックスタート

所要時間は約5分です。先に[プラグインをインストール](./install.md)してください。

## 1. デザイン案を3つ出してもらう

プロジェクトでClaude CodeまたはCodexを起動し、作りたいプロダクトを説明します。

> 20代女性向けのコスメショップアプリのデザイン案を3つ出して。名前は「ルーメ」で。

「名前は『ルーメ』で」のように、プロジェクトに名前を付けてください。名前があると、ほかのプロジェクトと区別できます。

先に進む前に、プラグインがいくつか質問することがあります。質問を省きたいときは、「おまかせで」と伝えてください。

## 2. 選んで感想を伝える

3つのデザイン案を比べて、良いところと気になるところを伝えます。

> Aのタイポグラフィと、Cのレイアウトを使って。まだ窮屈な感じがする。

専門用語は必要ありません。プラグインが感想を余白、文字、形、動きの変更に置き換え、何を変えたかを示します。

## 3. ファイルを生成する

> ルーメのデザインシステム一式を`./design-system`に生成して。

プラグインが約45個のファイルを書き出します。フォルダーを指定しない場合は、プロジェクトの`.dss/generated/`に保存されます。

## 4. できあがりを見る

ブラウザで次のファイルを開きます。

- `design-system/docs-site/index.html`: ドキュメントサイト
- `design-system/examples/desktop.html`と`mobile.html`: サンプル画面

## 5. アプリで使う

`tokens/`と`components/`を、Reactのアプリのファイルと同じ場所に作った`design-system`フォルダーにコピーし、スタイルを1回だけインポートします。

```tsx
import './design-system/tokens/tokens.css';
import { Button } from './design-system/components';

export function App() {
  return <Button>カートに入れる</Button>;
}
```

Tailwind v4を使っている場合は、代わりにメインのCSSファイルで`tokens/tailwind-v4.css`をインポートしてください。

## 次のステップ

- [Studioで編集する](../guides/studio.md)
- [デザイン案とフィードバックについて詳しく知る](../guides/create.md)
- [コードがデザインシステムに沿っているかチェックする](../guides/audit.md)

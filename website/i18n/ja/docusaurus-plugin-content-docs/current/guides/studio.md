---
title: Studioを使う
description: ローカルのStudioを開き、デザインシステムの生成、編集、比較、変更の取り消しをします。
---

# Studioを使う

Studioは、手元のコンピューターで動くウェブページです。デザインシステムを見ながら、直接変更できます。

![色、角丸、余白、動きのスライダーがあるStudioの画面](/img/studio-foundations.png)

## 開く

Claude CodeまたはCodexに頼みます。

> Studioを開いて。

表示された`http://127.0.0.1`のアドレスを開いてください。このアドレスは、同じコンピューターからしか開けません。

プロジェクトのフォルダーで、ターミナルから起動する方法もあります。

```bash
node ./design-system-studio-claude/runtime/cli.mjs studio --port 4173
```

## 各タブでできること

| タブ | できること |
| --- | --- |
| Generate & Remix | プロダクトを説明し、デザイン案を比べて、ファイルを生成する |
| Foundations & Motion | プレビューを見ながら、色、角丸、余白、フォント、動きを変更する |
| Components & Diff | コンポーネントを確認し、バージョンを比べる |
| Graph SSOT Explorer | 決定事項、トークン、コンポーネント、ドキュメントのつながりを見る |
| Benchmarks & Knowledge | 有名なUIライブラリのコンポーネントを比べる |
| Figma & Integrations | サンプルでFigmaの許可を試し、コードをチェックする |
| Self-Improvement | 改善レポートを確認して承認する |

変更を元に戻す**Undo**は、右上にあります。

## オペレーターシークレット {#the-operator-secret}

一部の操作では、人が操作していることを確認する必要があります。対象は、レポートの承認、npmへの公開、ほかのプロジェクトに対する改善機能の有効化です。このとき、Studioはオペレーターシークレットの入力を求めます。

- ターミナルからStudioを起動すると、ターミナルにシークレットが表示されます。ページの上部に入力してください。
- シークレットを自分で決めるには、Studioを起動する前に`DSS_STUDIO_OPERATOR_SECRET`を設定します。

プラグインがシークレットをAIに見せることはありません。チャットに貼り付けないでください。

## 終了する

ターミナルで<kbd>Ctrl</kbd>+<kbd>C</kbd>を押すか、「Studioを止めて」と頼みます。作業内容は、プロジェクトの`.dss`に保存されています。

<div align="center">

<img src="./website/static/img/icon.png" alt="" width="80">

# Design System Studio

**Claude Code**や**Codex**で、短い説明からデザインシステムを作れます。

[![CI](https://github.com/jonsoku-dev/design-system-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/jonsoku-dev/design-system-studio/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/jonsoku-dev/design-system-studio)](https://github.com/jonsoku-dev/design-system-studio/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

[English](./README.md) | [한국어](./README.ko.md) | 日本語

[ドキュメント](https://jonsoku-dev.github.io/design-system-studio/ja/) · [インストール](#インストール) · [アンインストール](#アンインストール) · [コントリビューション](./CONTRIBUTING.ja.md)

</div>

![プロダクトを説明してデザイン案を生成するStudioの画面](./website/static/img/studio-generate.png)

## できること

1. 「20代女性向けのコスメショップ」のように、作りたいプロダクトを説明します。
2. レイアウト、タイポグラフィ、情報の密度が異なる3つのデザイン案を比べます。
3. 気に入った部分を組み合わせ、「窮屈な感じがする」のようにふだんの言葉で感想を伝えます。
4. トークン、Reactコンポーネント、ドキュメントサイト、サンプル画面、AIエージェント向けの`DESIGN.md`ができあがります。

手元のコンピューターで動くウェブページ**Studio**で結果を編集したり、既存のコードがデザインシステムに沿っているかチェックしたりもできます。

プラグインは手元のコンピューターで動作し、独自のサーバーはありません。npmに公開するときは、必ず人による確認が必要です。

## インストール

Node.js 20以降と、Claude CodeまたはCodexが必要です。[最新のリリース](https://github.com/jonsoku-dev/design-system-studio/releases/latest)から、お使いのツール用のZIPをダウンロードしてください。

**Claude Code**

```sh
unzip design-system-studio-claude-v*.zip -d ./design-system-studio-claude
claude plugin marketplace add ./design-system-studio-claude
claude plugin install design-system-studio@design-system-studio-local
```

**Codex**

インストールする前に、`.mcp.json`で`DSS_WORKSPACE`を設定してください。設定方法は[インストールガイド](https://jonsoku-dev.github.io/design-system-studio/ja/getting-started/install#step-2-install-in-codex)にあります。

```sh
unzip design-system-studio-codex-v*.zip -d ./design-system-studio-codex
codex plugin marketplace add ./design-system-studio-codex
codex plugin add design-system-studio@design-system-studio-local
```

次に、プロジェクトで新しいセッションを開始し、次のように頼みます。

> 20代女性向けのコスメショップアプリのデザイン案を3つ出して。名前は「ルーメ」で。

## アンインストール

> [!CAUTION]
> 別のフォルダーを指定しなかった場合、デザインシステムはプロジェクトの`.dss/generated/`に保存されています。`.dss`を削除する前に、残したいものをコピーしてください。

**Claude Code**

```sh
claude plugin uninstall design-system-studio@design-system-studio-local
claude plugin marketplace remove design-system-studio-local
rm -rf ~/.claude/plugins/cache/design-system-studio-local
```

**Codex**

```sh
codex plugin remove design-system-studio@design-system-studio-local
codex plugin marketplace remove design-system-studio-local
rm -rf ~/.codex/plugins/cache/design-system-studio-local
```

その後、展開したフォルダーを削除します。データも削除する場合は、各プロジェクトの`.dss`を削除してください。特定のプロジェクトにインストールした場合の手順、削除できたかの確認方法、問題が起きたときの対処法は、[アンインストールガイド](https://jonsoku-dev.github.io/design-system-studio/ja/getting-started/uninstall)にあります。

## ドキュメント

- [クイックスタート](https://jonsoku-dev.github.io/design-system-studio/ja/getting-started/quick-start)
- [ガイド](https://jonsoku-dev.github.io/design-system-studio/ja/guides/create)
- [コマンドライン](https://jonsoku-dev.github.io/design-system-studio/ja/reference/cli)と[MCPツール](https://jonsoku-dev.github.io/design-system-studio/ja/reference/mcp-tools)
- [プライバシーとセキュリティ](https://jonsoku-dev.github.io/design-system-studio/ja/concepts/privacy)
- [変更履歴](./CHANGELOG.md)
- AIエージェント向け: [llms.txt](https://jonsoku-dev.github.io/design-system-studio/ja/llms.txt)

## 開発

```sh
pnpm install
pnpm run build
pnpm test
```

変更を送る前に[CONTRIBUTING.ja.md](./CONTRIBUTING.ja.md)を読んでください。コーディングエージェント向けの説明は[AGENTS.md](./AGENTS.md)にあります。セキュリティの問題は、[SECURITY.md](./SECURITY.md)の方法で報告してください。

## ライセンス

[MIT](./LICENSE)。比較データに含まれる製品名の権利は、それぞれの所有者にあります。所有者はこのプロジェクトと関係ありません。

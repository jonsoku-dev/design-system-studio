# コントリビューションガイド

[English](./CONTRIBUTING.md) | [한국어](./CONTRIBUTING.ko.md) | 日本語

ご協力ありがとうございます。バグの報告や機能の提案は、[Issue](https://github.com/jonsoku-dev/design-system-studio/issues/new/choose)にお寄せください。大きな変更の場合は、コードを書く前にIssueを作成してください。セキュリティの問題は[非公開で報告](./SECURITY.md)してください。

参加する方は全員、[行動規範](./CODE_OF_CONDUCT.md)を守ってください。コントリビューションには[MIT License](./LICENSE)が適用されます。

## 準備

Node.js 22.22.1以降とpnpm 10が必要です。Rustは任意です。

```sh
pnpm install
pnpm run build
pnpm test
```

`pnpm install`を実行すると、Gitフックも設定されます。

## プルリクエストを送る

1. リポジトリをフォークし、ブランチを作成します。
2. 変更を加え、そのテストを追加します。
3. `packages/`または`docs/`のファイルを変更した場合は、`pnpm run graph:sync`を実行し、結果をコミットします。
4. プッシュして、プルリクエストを作成します。

`docs/interview/`は編集しないでください。プロダクトに関する決定の原本で、変更するとチェックが失敗します。

## コミットメッセージ

[Conventional Commits](https://www.conventionalcommits.org/)の形式で書いてください。ほかの形式は拒否されます。

```text
<type>(<scope>): <変更内容>
```

```text
feat(studio-app): add a System Name field
fix(mcp-server): keep feedback when a project is regenerated
```

| タイプ | 使う場面 | 変更履歴に載るか | バージョン |
| --- | --- | --- | --- |
| `feat` | 新機能 | 載る | 1.**1**.0 |
| `fix` | バグ修正 | 載る | 1.0.**1** |
| `perf` | 速度の改善 | 載る | 1.0.**1** |
| `revert` | 変更の取り消し | 載る | 1.0.**1** |
| `docs`、`refactor`、`test`、`style`、`build`、`ci`、`chore` | ユーザーから見えない変更 | 載らない | 1.0.**1** |

既存の使い方ができなくなる変更には、`feat(mcp-server)!: ...`のようにタイプの後に`!`を付けます。この場合、バージョンは**2**.0.0になります。

スコープは省略できます。使えるのは、`packages/`内のフォルダー名と、`native`、`plugins`、`graph`、`knowledge`、`governance`、`release`、`deps`、`docs`、`tooling`です。

変更履歴には、コミットメッセージのタイトルがそのまま載ります。ユーザーが読んで分かるように書き、末尾にピリオドを付けないでください。

## Gitフック

| タイミング | 実行される内容 |
| --- | --- |
| コミット時 | コミットするファイルの整形とチェック、メッセージのチェック |
| プッシュ時 | ビルド、コードのチェック、型チェック、すべてのテスト(1〜2分) |

プルリクエストと`main`では、GitHub Actionsが同じチェックをLinuxで実行し、グラフとRustのコードもチェックします。ブラウザ、Claude Code、Codexが必要なチェックは、リリース前にメンテナーのコンピューターでだけ実行します。

## コードの整形とチェック

```sh
pnpm run format   # 自動で修正
pnpm run lint     # チェックのみ(先にpnpm run buildを実行)
```

| ツール | 役割 | 設定ファイル |
| --- | --- | --- |
| Biome | コードの整形とインポート順 | `biome.json` |
| oxlint | バグの可能性が高いコードの検出 | `.oxlintrc.json` |
| knip | 使われていないファイル、エクスポート、依存関係の検出 | `knip.json` |

Biomeのリンターは、oxlintと役割が重なるためオフにしています。ルールを無効にした理由は、`.oxlintrc.json`にそれぞれ書いてあります。

## ドキュメントサイト

サイトは`website/`にあり、Docusaurusを使っています。

```sh
pnpm run build                               # 最初に1回。MCPツールの一覧に必要
pnpm --filter @dss/website start             # 英語。変更を自動で反映
pnpm --filter @dss/website start --locale ko # 韓国語
pnpm --filter @dss/website build             # 全言語をビルドし、すべてのリンクを確認
```

英語版は`website/docs/`にあります。韓国語版と日本語版は`website/i18n/<language>/docusaurus-plugin-content-docs/current/`にあり、ファイル名は英語版と同じです。ページを変更するときは、3つの言語をすべて変更してください。書けない言語がある場合は、プルリクエストでその旨を伝えてください。

見出しの後の`{#heading-id}`は、リンクに使われるため、すべての言語で同じにしてください。

## リリース

ここからはメンテナー向けです。コミットしていない変更がない状態で、`main`で実行してください。

```sh
pnpm run release --dry-run   # バージョンと変更履歴をプレビュー
pnpm run release             # リリースコミットとタグを作成
```

`pnpm run release`は、コミットから次のバージョンを決め、`CHANGELOG.md`とバージョン番号を更新し、12段階の検証を実行して、ZIPファイルを作成します。途中で失敗すると、コミットもタグも作成しません。変更されたファイルは`git restore .`で元に戻してください。バージョンを自分で決める場合は、`--release-as 1.1.0`を付けます。

コミットを確認してから公開します。

```sh
git push --follow-tags origin main
VERSION=$(node -p "require('./package.json').version")
gh release create "v$VERSION" --verify-tag --title "Design System Studio v$VERSION" \
  --notes "See CHANGELOG.md for the changes." \
  dist/releases/v$VERSION/*.zip dist/releases/v$VERSION/INSTALL_GUIDE.ko.md docs/release/current/CHECKSUMS.sha256
```

バージョンは、ルートの`package.json`だけで管理しています。手作業で編集しないでください。`docs/release/current`には最新リリースのドキュメントがあります。過去のリリースのドキュメントはGitタグから参照できます。

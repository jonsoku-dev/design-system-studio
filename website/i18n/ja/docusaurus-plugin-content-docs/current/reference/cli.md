---
title: コマンドライン
description: Design System Studioのコマンドラインで使えるすべてのコマンドとオプションです。
---

# コマンドライン

ダウンロードファイルには、コマンドラインプログラムが入っています。グローバルにはインストールされないので、Node.jsで実行します。

```bash
node ./design-system-studio-claude/runtime/cli.mjs help
```

入力を短くするには、シェルの設定ファイルにエイリアスを追加します。ほかのページでもこの名前を使います。

```bash
alias dss='node /full/path/to/design-system-studio-claude/runtime/cli.mjs'
```

Codex用のダウンロードファイルにも、同じプログラムが入っています。

結果はJSONで出力されます。終了コードは、成功すると`0`、失敗すると`1`です。コマンドは1回ごとに独立しているため、`generate`は前に実行した`directions`の続きにはなりません。デザイン案を選んだり組み合わせたりするには、Claude Code、Codex、Studioのいずれかを使ってください。

## 作る

| コマンド | 内容 |
| --- | --- |
| `directions --prompt "<text>"` | デザイン案を3つ提案する。オプション: `--locale`、`--domain`、`--out-dir` |
| `generate --prompt "<text>"` | デザインシステムを生成する。オプション: `--scale`、`--locale`、`--domain`、`--out-dir` |
| `design-md generate --prompt "<text>"` | `DESIGN.md`を書き出す。オプション: `--domain`、`--locale`、`--archetype`、`--out` |
| `studio` | Studioを起動する。オプション: `--port`、`--host`、`--project-dir`、`--once` |
| `inherit create`、`plan`、`apply` | [共有デザインシステムを拡張](../guides/share.md)し、更新を取り込む。オプション: `--child-id`、`--spec`、`--name`、`--overrides-json`、`--protect`、`--include`、`--exclude`、`--accept-conflicts`、`--decided-by` |

```bash
dss directions --prompt "20代女性向けのコスメショップ" --locale ja-JP --out-dir ./directions
dss generate --prompt "ブランド名: ルーメ。コスメショップ" --locale ja-JP --out-dir ./design-system
```

`--out-dir`を指定しない場合、`generate`は`.dss/generated/`に書き出します。

- `--scale`には、`starter`、`standard`、`professional`、`enterprise`、`adaptive`のいずれかを指定します。
- `--locale`には、`ko-KR`、`ja-JP`、`en-US`のようなコードを指定します。
- `--domain`には、プロダクトの種類を指定します。使える値は、`fintech`、`beauty-commerce`、`commerce`、`b2b-saas`、`game`、`hospitality`、`healthcare`、`content-media`、`developer-tools`、`universal`です。

## チェックする

| コマンド | 内容 |
| --- | --- |
| `audit --project-dir <dir> --spec <file>` | デザインシステムに沿っていないコードを見つける |
| `extract --project-dir <dir>` | コードから下書きを抽出する。オプション: `--out` |
| `anti-slop audit` | 67項目のチェックを実行する。オプション: `--html-file`、`--css-file`、`--design-md-file`、`--spec`、`--strict` |
| `anti-slop fix` | 同じファイルに対する簡単な修正案を表示する |
| `design-md validate --file <file>` | `DESIGN.md`をチェックする |
| `triage --mode <license\|skill\|both>` | ライブラリのライセンス、またはスキルのリスクをチェックする。オプション: `--name`、`--license-file`、`--skill-file` |

## 調べる

| コマンド | 内容 |
| --- | --- |
| `benchmark list` | 同梱のナレッジにあるUIライブラリを一覧表示する |
| `benchmark compare <component>` | `Button`などのコンポーネントをライブラリ間で比べる |
| `benchmark register` | 独自の情報源を追加する。オプション: `--slug`、`--name`、`--location`、`--visibility` |
| `graph status` | グラフの概要を表示する |
| `graph query "<question>"` | グラフについて質問する |
| `graph impact <urn>` | 変更の影響範囲を表示する |
| `graph consistency` | 一致していないドキュメント、コード、テストを見つける |

## 連携と公開

| コマンド | 内容 |
| --- | --- |
| `figma sync` | Figma Flow用の編集プランを作成する。[明示的な許可](../guides/figma.md)が必要です。 |
| `figma resolve` | 両方で変更があったときに、使う値を選ぶ |
| `npm-publish prepare`、`dry-run`、`publish` | パッケージを準備、確認、[公開](../guides/publish.md)する |

## 改善する

| コマンド | 内容 |
| --- | --- |
| `improve scan`、`report`、`decide`、`metrics` | [改善を見つけてレビューする](../guides/self-improvement.md) |
| `improve-schedule status`、`record`、`run`、`history` | 改善の実行を管理する |
| `cohort-eval --input-json <file>` | バージョンを時系列で比べる |
| `governance-audit --input-json <file>` | Design System Studio自体の開発記録をチェックする。メンテナー向けです。 |

## その他

| コマンド | 内容 |
| --- | --- |
| `mcp` | 標準入出力でMCPサーバーを起動する |
| `version` | バージョンを表示する |
| `help` | すべてのコマンドを表示する |

## すべてのコマンドで使えるオプション

| オプション | 設定内容 |
| --- | --- |
| `--workspace <dir>` | プロジェクトのフォルダー |
| `--state-dir <dir>` | データを保存するフォルダー。初期値はプロジェクトの`.dss`です。 |
| `--knowledge-dir <dir>` | UIライブラリのナレッジが入ったフォルダー |

対応する環境変数は[設定](./configuration.md)で説明しています。

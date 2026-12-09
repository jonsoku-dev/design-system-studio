---
title: デザインシステムを共有する
description: 会社のデザインシステム1つで複数の製品を作り、製品ごとの変更を守りながら、会社のデザインシステムの更新から取り込むものを選びます。
---

# デザインシステムを共有する

複数の製品が会社のデザインシステムを1つ使う場合は、製品ごとに**子**デザインシステムを作ります。子デザインシステムは次のように動作します。

- 会社のデザインシステムの1つのバージョンから始まり、移すまでそのバージョンにとどまります。
- 別のプライマリカラーなど、製品で変えた内容を守ります。
- 会社が新しいバージョンを出しても、選んだ変更だけを取り込みます。

Claude CodeまたはCodexでは、普段の言葉で頼みます。

> `./acme-base`にある会社のデザインシステムから、パートナーアプリのデザインシステムを作って。プライマリカラーは#0F766Eにして。

> 会社が`./acme-base-1.1.0.json`でバージョン1.1.0を出した。パートナーアプリで何が変わるか教えて。

以下の例では、[コマンドライン](../reference/cli.md)の`dss`という短縮名を使います。

```mermaid
flowchart LR
  accTitle: 子デザインシステムが更新を取り込む流れ
  accDescr: 子デザインシステムはバージョン1.0.0から始まります。プランでバージョン1.1.0の変更を分類します。安全な変更は取り込み、自分の変更は残し、互換性のない変更は人の承認を待ちます。
  base["会社 1.0.0"] -->|作成| child["パートナーアプリ"]
  newer["会社 1.1.0"] -->|プラン| sort{"どの変更?"}
  sort -->|安全| take["取り込む"]
  sort -->|自分で変えた| keep["自分の変更を残す"]
  sort -->|互換性なし| person["人の承認を待つ"]
  take --> child
  keep --> child
```

## 子デザインシステムを作る

会社のデザインシステムはスペックファイルです。自分で生成したデザインシステムなら、そのフォルダーの`spec/design-system.spec.json`です。

```bash
dss inherit create --child-id partner-app --name "Partner App" \
  --spec ./acme-base/spec/design-system.spec.json \
  --overrides-json '{"tokenOverrides":{"color-brand-primary":{"value":"#0F766E"}}}'
```

- `--child-id`には、英小文字、数字、ハイフンだけを使います。
- `--overrides-json`は省略できます。会社のトークンとコンポーネントを変える`tokenOverrides`と`componentOverrides`、この製品だけの新しいトークンとコンポーネントである`localTokens`と`localComponents`を入れられます。
- `--protect`は省略できます。会社の更新に決して変えさせないパスを、カンマで区切って指定します。たとえば`tokens.color-brand-primary`です。`components.*`のように`.*`で終わるパスは、その下のすべてを指します。

結果には、子デザインシステムと`effectiveSpec`が含まれます。`effectiveSpec`は、会社のデザインシステムに自分の変更を加えたものです。子デザインシステムは`.dss/inherited/partner-app.json`に保存されます。

## 新しいバージョンで何が変わるかを見る

```bash
dss inherit plan --child-id partner-app --spec ./acme-base-1.1.0.json
```

プランは、それぞれの変更を次のリストに分けます。

| リスト | 意味 |
| --- | --- |
| `safeChanges` | 自分で変えていない部分です。取り込んでも安全です。 |
| `conflictingChanges` | 自分で変えた、または保護した部分です。選ばない限り、自分の変更が残ります。 |
| `breakingChanges` | コンポーネントからpropがなくなった場合など、製品が壊れるおそれがある変更です。人の承認が必要です。 |

それぞれの変更には、`tokens.color-status-success`や`components.button`のような`path`があります。

## 変更を取り込む

```bash
dss inherit apply --child-id partner-app --spec ./acme-base-1.1.0.json
```

このコマンドは安全な変更をすべて取り込み、自分の変更を残し、子デザインシステムを新しいバージョンに移します。選ぶには、次のオプションを加えます。パスはカンマで区切ります。

| オプション | 内容 |
| --- | --- |
| `--include <paths>` | この変更だけを取り込む |
| `--exclude <paths>` | この変更を取り込まない |
| `--accept-conflicts <paths>` | 会社の値を取り込み、自分の変更を捨てる |

取り込まなかった変更は、古い値のままです。次のプランにも表示されるので、後で取り込めます。

## 互換性のない変更を承認する

互換性のない変更は、人が承認するまで`pendingApprovalPaths`で待ちます。AIエージェントは承認できません。自分のターミナルで、自分の名前を付けて次のコマンドを実行します。

```bash
dss inherit apply --child-id partner-app --spec ./acme-base-1.1.0.json --decided-by "Aiko Tanaka"
```

コマンドが互換性のない変更を表示し、`yes`と入力するよう求めます。承認はこの変更だけに、1回だけ使われます。`operator`や`claude`のように人の名前でない場合は確認を求めず、互換性のない変更は待ったままです。

## 元に戻す

プラグインは会社のデザインシステムを変更しません。最初からやり直すには、`.dss/inherited/partner-app.json`を削除して、子デザインシステムを作り直します。

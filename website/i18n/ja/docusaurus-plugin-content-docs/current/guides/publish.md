---
title: npmに公開する
description: 生成したデザインシステムをnpmパッケージとして準備し、明示的に承認して公開します。
---

# npmに公開する

生成したデザインシステムは、npmパッケージとして公開できます。公開するかどうかは任意です。

生成されたパッケージは、`"private": true`で公開できないようにしてあります。AIエージェントはパッケージを準備できますが、公開を承認できるのは人だけです。

コマンドの例では、[既存のプロジェクトをチェックする](./audit.md)で設定した`dss`エイリアスを使います。

## 1. 準備する

公開前にパッケージをコンパイルして確認するため、プロジェクトにTypeScriptをインストールします。

```bash
npm install --save-dev typescript
```

次に、名前とバージョンを設定します。

```bash
dss npm-publish prepare --bundle-dir ./design-system --package-name @your-scope/design-system --version 0.1.0
```

## 2. 確認する

```bash
dss npm-publish dry-run --bundle-dir ./design-system
```

このコマンドでは何も公開されません。公開対象のファイルを示す`tarballFiles`と、公開を妨げている問題を示す`blockers`を確認してください。`readyToPublish`が`true`になってから次に進みます。

## 3. 公開する

`npm login`でログインし、次のコマンドを自分でターミナルから実行します。

```bash
dss npm-publish publish --bundle-dir ./design-system --execute --user-explicitly-approved --approved-by "自分の名前"
```

確認を求められたら、`yes`と入力します。スクリプトやAIエージェントが代わりに答えることはできません。

:::warning[公開の取り消しは簡単ではありません]
npmでは、公開したバージョンを削除できる条件が限られています。先に[npmの公開取り消しポリシー](https://docs.npmjs.com/policies/unpublish)を読んでください。
:::

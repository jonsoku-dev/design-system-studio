---
title: Publish to npm
description: Prepare a generated design system as an npm package and publish it with explicit approval.
---

# Publish to npm

You can publish a generated design system as an npm package. This is optional.

Generated packages are locked with `"private": true`. An AI agent can prepare a package, but only a person can approve the publication.

The examples use the `dss` shortcut from [Check an existing project](./audit.md).

## 1. Prepare

Install TypeScript in your project, because the package is compiled and checked before publishing:

```bash
npm install --save-dev typescript
```

Then set the name and version:

```bash
dss npm-publish prepare --bundle-dir ./design-system --package-name @your-scope/design-system --version 0.1.0
```

## 2. Check

```bash
dss npm-publish dry-run --bundle-dir ./design-system
```

This publishes nothing. Look at `tarballFiles`, which lists the files that would be public, and at `blockers`. Continue only when `readyToPublish` is `true`.

## 3. Publish

Sign in with `npm login`, and run this in a terminal yourself:

```bash
dss npm-publish publish --bundle-dir ./design-system --execute --user-explicitly-approved --approved-by "Your Name"
```

The command asks you to type `yes`. Scripts and AI agents cannot answer for you.

:::warning[Publishing is hard to undo]
npm limits when you can remove a published version. Read the [npm unpublish policy](https://docs.npmjs.com/policies/unpublish) first.
:::

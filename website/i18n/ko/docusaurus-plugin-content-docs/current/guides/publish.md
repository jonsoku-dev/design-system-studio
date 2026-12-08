---
title: npm에 배포하기
description: 생성한 디자인 시스템을 npm 패키지로 준비하고 직접 승인해 배포합니다.
---

# npm에 배포하기

생성한 디자인 시스템을 npm 패키지로 배포할 수 있습니다. 꼭 해야 하는 것은 아닙니다.

생성된 패키지는 `"private": true`로 잠겨 있습니다. AI 에이전트가 패키지를 준비할 수는 있지만 배포는 사람만 승인할 수 있습니다.

예시에서는 [기존 프로젝트 검사하기](./audit.md)에 나온 `dss` 단축 명령을 씁니다.

## 1. 준비하기

프로젝트에 TypeScript를 설치하세요. 배포하기 전에 패키지를 컴파일하고 검사할 때 필요합니다.

```bash
npm install --save-dev typescript
```

그다음 이름과 버전을 정하세요.

```bash
dss npm-publish prepare --bundle-dir ./design-system --package-name @your-scope/design-system --version 0.1.0
```

## 2. 확인하기

```bash
dss npm-publish dry-run --bundle-dir ./design-system
```

이 명령은 아무것도 배포하지 않습니다. 공개될 파일 목록인 `tarballFiles`와 배포를 막는 문제인 `blockers`를 확인하세요. `readyToPublish`가 `true`일 때만 계속하세요.

## 3. 배포하기

`npm login`으로 로그인한 뒤 터미널에서 직접 실행하세요.

```bash
dss npm-publish publish --bundle-dir ./design-system --execute --user-explicitly-approved --approved-by "이름"
```

실행하면 `yes`를 입력하라는 안내가 나옵니다. 스크립트나 AI 에이전트가 대신 답할 수 없습니다.

:::warning[배포는 되돌리기 어렵습니다]
npm은 배포한 버전을 삭제할 수 있는 경우를 제한합니다. 먼저 [npm 배포 취소 정책](https://docs.npmjs.com/policies/unpublish)을 읽으세요.
:::

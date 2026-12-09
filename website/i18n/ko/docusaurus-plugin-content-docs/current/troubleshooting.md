---
title: 문제 해결
description: Design System Studio를 쓰다가 자주 만나는 문제와 해결 방법입니다.
---

# 문제 해결

## 플러그인이 보이지 않습니다

1. `claude plugin list`나 `codex plugin list`로 플러그인이 설치되어 있고 켜져 있는지 확인하세요.
2. `node -v`에 20 이상이 나오는지 확인하세요.
3. Claude Code나 Codex를 다시 시작하세요.

Claude Code에 `failed to load: cache-miss`가 나오면 압축을 푼 폴더를 옮겼거나 삭제한 것입니다. 같은 위치에 다시 압축을 푸세요. 위치를 바꾸려면 플러그인을 [제거](./getting-started/uninstall.md)한 뒤 새 위치에서 설치하세요.

Claude Code에서는 신뢰하는 폴더에서만 플러그인 도구가 시작됩니다. 프로젝트를 열 때 폴더를 신뢰하는지 물으면 수락하세요.

## Codex가 프로젝트를 보지 못합니다

`.mcp.json`에 `DSS_WORKSPACE`를 설정하고 `codex plugin add`를 다시 실행하세요. [Codex에 설치하기](./getting-started/install.md#step-2-install-in-codex)를 참고하세요.

## 생성된 파일을 찾을 수 없습니다

프로젝트의 `.dss/generated/`를 확인하세요. 점으로 시작하는 폴더를 숨기는 파일 탐색기도 있습니다. 폴더를 직접 정하려면 "`./design-system`에 생성해 줘"라고 말하거나 `--out-dir`을 쓰세요.

## 엉뚱한 프로젝트를 이어서 작업합니다

매번 프로젝트 이름을 말하세요. [프로젝트마다 이름 정하기](./guides/create.md#name-each-project)를 참고하세요.

## Studio가 열리지 않습니다

- 포트를 이미 쓰고 있다면 `--port 4180`처럼 다른 포트로 시작하세요.
- 출력된 주소를 그대로 여세요. `127.0.0.1`은 같은 컴퓨터에서만 열립니다.
- Studio를 시작한 세션이나 터미널을 닫으면 Studio도 종료됩니다.

## Studio가 시크릿을 요구합니다

터미널에서 Studio를 시작하면 시크릿을 볼 수 있습니다. [운영자 시크릿](./guides/studio.md#the-operator-secret)을 참고하세요.

## Figma에서 `PermissionDeniedError`가 나옵니다

원래 거부되도록 설정되어 있으며, AI 에이전트는 이 설정을 바꿀 수 없습니다. [터미널에서 편집 계획을 만드세요](./guides/figma.md#make-an-edit-plan).

## 검사 결과가 `INCOMPLETE`입니다

새 디자인 시스템에서는 정상입니다. 67개 검사 중 42개는 브라우저나 사람이 확인해야 합니다. [품질 확인하기](./guides/create.md#check-the-quality)를 참고하세요.

## npm 배포가 막힙니다

`dss npm-publish dry-run`을 실행하고 `blockers`를 읽어 보세요. 프로젝트에 TypeScript가 설치되어 있지 않은 경우가 가장 많습니다.

## `... is not valid JSON`이 나옵니다

오류에 나온 파일의 기록이 손상되었습니다. `governance-state.json`, `failure-records.json`, `preferences.json`, `studio-state.json`에서 생길 수 있습니다. 플러그인은 이 기록을 덮어쓰지 않고 멈춥니다. JSON을 고치거나, 파일을 다른 곳으로 옮겨 기록 없이 다시 시작하세요. `governance-state.json`이었다면 파일에 있던 승인과 배포 토큰은 더 이상 쓸 수 없습니다. `studio-state.json`이었다면 Studio는 프로젝트 없이 시작합니다.

## Node.js 22에서 개선 실험이 실패합니다

1.0.2 이상으로 업데이트하세요.

## 그래도 해결되지 않나요?

[이슈를 등록](https://github.com/jonsoku-dev/design-system-studio/issues/new/choose)하세요. 플러그인 버전, 운영체제, Node.js 버전, 오류 메시지를 적어 주세요. 공개하면 안 되는 경로와 이름은 먼저 지우세요.

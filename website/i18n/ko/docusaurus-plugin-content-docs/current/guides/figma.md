---
title: Figma와 함께 쓰기
description: 생성된 Figma 데이터를 쓰고, 직접 권한을 허용해 Figma Flow용 편집 계획을 만듭니다.
---

# Figma와 함께 쓰기

Design System Studio는 Figma에 직접 연결하지 않습니다. 대신 두 가지를 제공합니다.

- **Figma 데이터.** 생성된 모든 디자인 시스템에는 `figma/figma-assets.json`이 있습니다. 변수와 컴포넌트를 도구가 읽을 수 있는 형식으로 담은 파일입니다.
- **편집 계획.** 별도 도구인 **Figma Flow 1.5.1**을 쓴다면, Figma Flow가 적용할 변경 내용을 플러그인이 계획으로 작성해 줍니다.

## 편집 계획은 기본적으로 거부됩니다

권한이 없으면 모든 편집 계획 요청이 `PermissionDeniedError`로 실패합니다. AI 에이전트는 스스로 이 권한을 얻을 수 없으므로 편집 계획은 사람이 터미널에서 만듭니다.

```mermaid
flowchart LR
  accTitle: 편집 계획 요청을 확인하는 순서
  accDescr: 파일과 작업이 모두 허용된 경우에만 계획을 만듭니다. 그다음 Figma Flow가 계획을 적용합니다.
  request["요청"] --> file{"허용된 파일인가요?"}
  file -->|아니요| refuse["거부"]
  file -->|예| operation{"허용된 작업인가요?"}
  operation -->|아니요| refuse
  operation -->|예| plan["편집 계획"]
  plan --> flow["Figma Flow가 적용"]
```

## 편집 계획 만들기 {#make-an-edit-plan}

1. 파일 키를 찾으세요. Figma 파일 주소에서 `/design/` 다음에 오는 부분입니다.

2. 두 곳에 모두 파일 키를 넣고 아래 명령을 실행하세요. [기존 프로젝트 검사하기](./audit.md)에 나온 `dss` 단축 명령을 씁니다.

   ```bash
   dss figma sync --mode plan \
     --spec ./design-system/spec/design-system.spec.json \
     --file-key YOUR_FILE_KEY \
     --policy-json '{"readEnabled":true,"writeEnabled":true,"liveSyncEnabled":false,"allowedFileKeys":["YOUR_FILE_KEY"],"allowedOperations":["build-plan"]}' \
     > figma-plan.json
   ```

   권한은 이 명령을 한 번 실행할 때만 적용됩니다. 저장되지 않습니다.

3. `figma-plan.json`을 읽어 보고 Figma Flow에 전달하세요.

## Studio에서 체험하기

[Studio](./studio.md)의 **Figma & Integrations** 탭에서 권한과 충돌 처리가 어떻게 작동하는지 볼 수 있습니다. 샘플 파일을 쓰며 실제 Figma 파일은 바꾸지 않습니다.

## 되돌리기

플러그인을 제거해도 Figma Flow가 바꾼 내용은 되돌아가지 않습니다. Figma에서 이전 버전으로 복원하세요.

---
title: 디자인 시스템 공유하기
description: 회사 디자인 시스템 하나로 여러 제품을 만들고, 제품마다 바꾼 내용을 지키면서 회사 디자인 시스템의 업데이트 중 받을 것을 고릅니다.
---

# 디자인 시스템 공유하기

여러 제품이 회사 디자인 시스템 하나를 쓴다면, 제품마다 **하위** 디자인 시스템을 만드세요. 하위 디자인 시스템은 다음과 같이 동작합니다.

- 회사 디자인 시스템의 한 버전에서 시작하고, 직접 옮기기 전까지 그 버전에 머뭅니다.
- 다른 기본 색상처럼 제품에서 바꾼 내용을 지킵니다.
- 회사가 새 버전을 내도, 직접 고른 변경만 받습니다.

Claude Code나 Codex에서는 평소 말투로 요청하세요.

> `./acme-base`에 있는 회사 디자인 시스템으로 파트너 앱 디자인 시스템을 만들어 줘. 기본 색상은 #0F766E로 해 줘.

> 회사가 `./acme-base-1.1.0.json`으로 1.1.0 버전을 냈어. 파트너 앱에서 무엇이 바뀌는지 알려 줘.

아래 예시는 [명령줄](../reference/cli.md)의 `dss` 단축 이름을 씁니다.

```mermaid
flowchart LR
  accTitle: 하위 디자인 시스템이 업데이트를 받는 과정
  accDescr: 하위 디자인 시스템은 1.0.0 버전에서 시작합니다. 계획 단계에서 1.1.0 버전의 변경을 나눕니다. 안전한 변경은 받고, 직접 바꾼 내용은 지키며, 호환되지 않는 변경은 사람의 승인을 기다립니다.
  base["회사 1.0.0"] -->|만들기| child["파트너 앱"]
  newer["회사 1.1.0"] -->|계획| sort{"어떤 변경인가요?"}
  sort -->|안전함| take["받음"]
  sort -->|직접 바꾼 내용| keep["내 변경 유지"]
  sort -->|호환되지 않음| person["사람의 승인 대기"]
  take --> child
  keep --> child
```

## 하위 디자인 시스템 만들기

회사 디자인 시스템은 스펙 파일입니다. 직접 생성한 디자인 시스템이라면 그 폴더의 `spec/design-system.spec.json`입니다.

```bash
dss inherit create --child-id partner-app --name "Partner App" \
  --spec ./acme-base/spec/design-system.spec.json \
  --overrides-json '{"tokenOverrides":{"color-brand-primary":{"value":"#0F766E"}}}'
```

- `--child-id`에는 영문 소문자, 숫자, 하이픈만 씁니다.
- `--overrides-json`은 선택 사항입니다. 회사 토큰과 컴포넌트를 바꾸는 `tokenOverrides`와 `componentOverrides`, 이 제품에만 있는 새 토큰과 컴포넌트인 `localTokens`와 `localComponents`를 넣을 수 있습니다.
- `--protect`는 선택 사항입니다. 회사 업데이트가 절대 바꾸지 못할 경로를 쉼표로 구분해 적습니다. 예를 들면 `tokens.color-brand-primary`입니다. `components.*`처럼 `.*`로 끝나는 경로는 그 아래 전부를 가리킵니다.

결과에는 하위 디자인 시스템과 `effectiveSpec`이 들어 있습니다. `effectiveSpec`은 회사 디자인 시스템에 내 변경을 더한 결과입니다. 하위 디자인 시스템은 `.dss/inherited/partner-app.json`에 저장됩니다.

## 새 버전이 무엇을 바꾸는지 보기

```bash
dss inherit plan --child-id partner-app --spec ./acme-base-1.1.0.json
```

계획은 각 변경을 다음 목록으로 나눕니다.

| 목록 | 뜻 |
| --- | --- |
| `safeChanges` | 직접 바꾸지 않은 부분입니다. 받아도 안전합니다. |
| `conflictingChanges` | 직접 바꾸었거나 보호한 부분입니다. 따로 고르지 않으면 내 변경이 유지됩니다. |
| `breakingChanges` | 컴포넌트에서 prop이 사라진 경우처럼 제품이 깨질 수 있는 변경입니다. 사람이 승인해야 합니다. |

각 변경에는 `tokens.color-status-success`나 `components.button` 같은 `path`가 있습니다.

## 변경 받기

```bash
dss inherit apply --child-id partner-app --spec ./acme-base-1.1.0.json
```

이 명령은 안전한 변경을 모두 받고, 내 변경을 지키며, 하위 디자인 시스템을 새 버전으로 옮깁니다. 직접 고르려면 아래 옵션을 더하세요. 경로는 쉼표로 구분합니다.

| 옵션 | 하는 일 |
| --- | --- |
| `--include <paths>` | 이 변경만 받습니다 |
| `--exclude <paths>` | 이 변경은 받지 않습니다 |
| `--accept-conflicts <paths>` | 회사 값을 받고 내 변경은 버립니다 |

받지 않은 변경은 예전 값을 유지합니다. 다음 계획에 다시 나타나므로 나중에 받을 수 있습니다.

## 호환되지 않는 변경 승인하기

호환되지 않는 변경은 사람이 승인할 때까지 `pendingApprovalPaths`에서 기다립니다. AI 에이전트는 승인할 수 없습니다. 내 터미널에서 내 이름으로 다음 명령을 실행하세요.

```bash
dss inherit apply --child-id partner-app --spec ./acme-base-1.1.0.json --decided-by "Aiko Tanaka"
```

명령이 호환되지 않는 변경을 보여 주고 `yes`를 입력하라고 묻습니다. 승인은 이 변경에만, 한 번만 쓰입니다. `operator`나 `claude`처럼 사람 이름이 아니면 묻지 않으며, 호환되지 않는 변경은 계속 기다립니다.

## 되돌리기

플러그인은 회사 디자인 시스템을 바꾸지 않습니다. 처음부터 다시 하려면 `.dss/inherited/partner-app.json`을 지우고 하위 디자인 시스템을 다시 만드세요.

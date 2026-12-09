---
title: 개선 검토하기
description: Design System Studio가 반복되는 문제를 찾아 개선을 제안하면, 무엇을 받아들일지 직접 결정합니다.
---

# 개선 검토하기

Design System Studio는 사용 중에 반복되는 문제를 찾아 개선을 제안할 수 있습니다. 제안마다 어떻게 할지는 직접 결정합니다. 꼭 써야 하는 기능은 아닙니다.

```mermaid
flowchart LR
  accTitle: 개선 과정
  accDescr: 플러그인이 문제를 찾고, 아이디어를 분리된 환경에서 시험하고, 보고서를 씁니다. 사람이 승인하거나 거절하거나 다시 돌려보냅니다.
  scan["문제 찾기"] --> test["따로 시험하기"]
  test --> report["보고서"]
  report --> decide{"직접 결정"}
  decide -->|승인| accepted["승인됨"]
  decide -->|보완 필요| test
  decide -->|거절| rejected["거절됨"]
```

## 제한

- 요청할 때만 실행됩니다. 백그라운드 서비스를 설치하지 않습니다.
- 기록은 내 컴퓨터의 `.dss`에만 남습니다.
- Studio에서 켜지 않는 한 다른 프로젝트를 살펴보지 않습니다.
- 자신의 규칙이나 테스트를 바꿀 수 없고, 자신이 쓴 보고서를 승인할 수도 없습니다.

## 실행하기

> 개선할 점을 찾아서 보고서를 보여 줘.

[기존 프로젝트 검사하기](./audit.md)에 나온 `dss` 단축 명령을 써도 됩니다.

```bash
dss improve scan
dss improve report
```

## 결정하기

[Studio](./studio.md)에서 **Self-Improvement**를 열거나 터미널에서 실행하세요.

```bash
dss improve decide --report-id <id> --status approved --decided-by "이름" --note "이유"
```

상태는 `approved`(승인), `needs_improvement`(보완 필요), `on_hold`(보류), `rejected`(거절), `discussing`(논의 중) 중 하나입니다. 실행하면 `yes`를 입력하라는 안내가 나옵니다.

거절한 개선안은 메모와 함께 `.dss/failure-records.json`에 저장됩니다. 이후 스캔은 누군가 그 개선안을 고치거나 다시 열 때까지 같은 문제를 건너뜁니다. "너무 AI 같아" 같은 피드백도 개인 취향으로 함께 저장되며, 스캔은 이를 결함으로 보지 않습니다.

---
title: 구조
description: Design System Studio가 어떤 부분으로 이루어져 있고, 어떻게 함께 작동하며, 각각 저장소 어디에 있는지 설명합니다.
---

# 구조

## 구성 요소

```mermaid
flowchart TB
  accTitle: Design System Studio의 구성 요소
  accDescr: Claude Code와 Codex는 같은 MCP 서버와 통신합니다. MCP 서버, 명령줄, Studio는 같은 패키지를 쓰고 프로젝트에 데이터를 저장합니다.
  claude["Claude Code"] -->|MCP| server["MCP 서버"]
  codex["Codex"] -->|MCP| server
  terminal["터미널"] --> cli["명령줄"]
  browser["브라우저"] -->|127.0.0.1| studio["Studio"]
  cli --> server
  server --> studio
  server --> design["디자인 제안과 생성"]
  server --> improve["자체 개선"]
  server --> integrations["외부 도구 연동"]
  server --> benchmarks["벤치마크 지식"]
  studio --> design
  design --> coreGraph["핵심 그래프"]
  improve --> coreGraph
  integrations --> coreGraph
  benchmarks --> coreGraph
  server --> data[("프로젝트의 .dss")]
  studio --> data
```

Claude Code와 Codex는 같은 서버를 씁니다. 그래서 디자인 시스템도 양쪽에서 똑같이 작동합니다. 플러그인 매니페스트와 도구별 지침만 다릅니다.

## 패키지

| 패키지 | 하는 일 |
| --- | --- |
| `core-graph` | 요구사항, 결정, 토큰, 컴포넌트, 문서, 테스트가 어떻게 연결되는지 저장합니다 |
| `benchmark-pipeline` | UI 라이브러리를 분석하고 플러그인에 포함할 지식을 작성합니다 |
| `design-intelligence` | 설명을 읽고, 방향을 제안하고, 피드백을 해석하고, 파일을 생성합니다 |
| `integrations` | 명세, 확장, Figma Flow용 편집 계획을 정의합니다 |
| `self-improvement` | 문제를 찾고, 실험을 실행하고, 승인을 관리합니다 |
| `studio-app` | Studio 웹 페이지를 실행합니다 |
| `mcp-server` | MCP 도구와 명령줄을 제공합니다 |
| `plugin-packager` | ZIP 파일을 만듭니다 |

`native/dss-fast`는 큰 폴더를 스캔하는 Rust 프로그램으로, 선택 사항입니다. 없어도 플러그인은 똑같이 작동하며, 내려받는 파일에는 들어 있지 않습니다.

## 하나의 명세

디자인 시스템에는 명세가 하나 있습니다. 바로 `spec/design-system.spec.json`입니다. 토큰, 컴포넌트, 문서 사이트, Figma 데이터가 모두 이 명세에서 나옵니다. 채팅이나 Studio에서 편집하면 명세가 바뀝니다.

```mermaid
flowchart LR
  accTitle: 모든 결과의 바탕이 되는 하나의 명세
  accDescr: 채팅과 Studio가 명세를 편집하고, 모든 출력 파일은 명세에서 나옵니다.
  chat["채팅"] --> spec["명세"]
  studio["Studio"] --> spec
  spec --> tokens["토큰"]
  spec --> components["컴포넌트"]
  spec --> docs["문서 사이트"]
  spec --> figma["Figma 데이터"]
```

## 디자인을 요청하면 일어나는 일

```mermaid
sequenceDiagram
  accTitle: 사람의 요청에서 파일 생성까지
  accDescr: 사람이 요청하면 AI가 플러그인을 호출해 방향을 제안합니다. 사람이 고르면 플러그인이 파일을 작성합니다.
  actor You as 사용자
  participant AI as Claude Code 또는 Codex
  participant DSS as Design System Studio
  participant Project as 프로젝트
  You->>AI: 제품 설명
  AI->>DSS: 방향 제안 요청
  DSS-->>AI: 세 가지 방향
  AI-->>You: 비교해서 보여 주기
  You->>AI: 선택과 피드백
  AI->>DSS: 디자인 시스템 생성 요청
  DSS->>Project: 파일 쓰기
  DSS-->>AI: 파일 목록
  AI-->>You: 완료
```

## 더 자세히 보기

저장소에 더 자세한 [구조 문서](https://github.com/jonsoku-dev/design-system-studio/blob/main/docs/architecture/ARCHITECTURE.md)가 있습니다. 코드를 바꾸려면 [기여 안내](https://github.com/jonsoku-dev/design-system-studio/blob/main/CONTRIBUTING.ko.md)부터 읽으세요.

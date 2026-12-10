---
title: 설정
description: Design System Studio의 환경 변수, 프로젝트 폴더, 저장되는 파일을 설명합니다.
---

# 설정

Claude Code에서는 아무것도 설정하지 않아도 됩니다. Codex에서는 [`DSS_WORKSPACE`를 설정](../getting-started/install.md#step-2-install-in-codex)하세요.

## 환경 변수

| 변수 | 설정하는 것 | 기본값 |
| --- | --- | --- |
| `DSS_WORKSPACE` | 프로젝트 폴더. Codex에서는 꼭 필요합니다. | 프로젝트가 있는 가장 가까운 폴더 또는 현재 폴더 |
| `DSS_STATE_DIR` | 데이터를 저장할 폴더 | 프로젝트 폴더의 `.dss` |
| `DSS_KNOWLEDGE_DIR` | UI 라이브러리 지식이 있는 폴더 | 내려받은 파일에 들어 있는 지식 |
| `DSS_STUDIO_OPERATOR_SECRET` | Studio의 [운영자 시크릿](../guides/studio.md#the-operator-secret) | 매번 새로 만드는 임의의 값 |
| `DSS_ALLOW_MCP_WORKTREE_EXEC` | `1`로 설정하면 AI 에이전트가 개선 실험의 테스트를 내 컴퓨터에서 실행해 달라고 요청할 수 있습니다 | 꺼짐 |

실험에 들어 있는 코드를 신뢰하지 않는다면 `DSS_ALLOW_MCP_WORKTREE_EXEC`를 꺼 두세요.

## 프로젝트 폴더를 정하는 순서

```mermaid
flowchart TB
  accTitle: 프로젝트 폴더를 정하는 순서
  accDescr: workspace 옵션, DSS_WORKSPACE, 프로젝트가 있는 가장 가까운 폴더, 현재 폴더 순서로 정합니다.
  option{"--workspace가 있나요?"} -->|예| useOption["그 폴더 사용"]
  option -->|아니요| variable{"DSS_WORKSPACE가 있나요?"}
  variable -->|예| useVariable["그 폴더 사용"]
  variable -->|아니요| nearest{"현재 폴더나 상위 폴더에 프로젝트가 있나요?"}
  nearest -->|예| useNearest["가장 가까운 폴더 사용"]
  nearest -->|아니요| current["현재 폴더 사용"]
```

`.git`, `pnpm-workspace.yaml`, `graph/project-graph.json`, `.dss-studio.json` 중 하나가 있는 폴더를 프로젝트로 봅니다. 플러그인이 설치된 폴더는 프로젝트로 쓰지 않습니다.

## `.dss`에 있는 파일

| 파일 또는 폴더 | 내용 |
| --- | --- |
| `generated/` | 폴더를 정하지 않고 생성한 디자인 시스템 |
| `studio-state.json` | Studio에서 열려 있는 디자인 시스템과 그 기록 |
| `governance-state.json` | 승인 기록 |
| `failure-records.json` | 거절된 개선안과 디자인 피드백 |
| `preferences.json` | MCP 도구로 저장한 취향 |
| `existing-design.json` | 기존 코드, 웹사이트, Figma 파일, 스크린샷에서 읽은 값 |
| `inherited/` | [하위 디자인 시스템](../guides/share.md)과 각각이 쓰는 회사 디자인 시스템 버전 |
| `benchmarks/`, `custom-benchmarks/` | 직접 등록한 자료 |
| `self-improvement/`, `plugin-self-improvement/` | 로컬 개선 기록 |
| `external-projects/` | 다른 프로젝트의 기록(해당 기능을 켠 경우) |

각 파일은 해당 기능을 처음 쓸 때 만들어집니다.

`.gitignore`에 `.dss/`를 추가하고, 계속 쓸 디자인 시스템은 따로 정한 폴더에 생성하는 것이 좋습니다.

```text title=".gitignore"
.dss/
```

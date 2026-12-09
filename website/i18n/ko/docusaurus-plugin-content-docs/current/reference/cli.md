---
title: 명령줄
description: Design System Studio 명령줄의 모든 명령과 옵션입니다.
---

# 명령줄

내려받은 파일에는 명령줄 프로그램이 들어 있습니다. 전역으로 설치되지 않으므로 Node.js로 실행하세요.

```bash
node ./design-system-studio-claude/runtime/cli.mjs help
```

짧게 입력하려면 셸 프로필에 alias를 추가하세요. 다른 페이지에서도 이 이름을 씁니다.

```bash
alias dss='node /full/path/to/design-system-studio-claude/runtime/cli.mjs'
```

Codex용 파일에도 같은 프로그램이 들어 있습니다.

결과는 JSON으로 나옵니다. 명령이 성공하면 `0`, 실패하면 `1`을 반환합니다. 명령은 각각 따로 실행되므로 `generate`가 앞서 실행한 `directions`를 이어받지 않습니다. 방향을 고르고 섞으려면 Claude Code, Codex, Studio를 쓰세요.

## 만들기

| 명령 | 하는 일 |
| --- | --- |
| `directions --prompt "<text>"` | 세 가지 방향을 제안합니다. 옵션: `--locale`, `--domain`, `--out-dir` |
| `generate --prompt "<text>"` | 디자인 시스템을 생성합니다. 옵션: `--scale`, `--locale`, `--domain`, `--out-dir` |
| `design-md generate --prompt "<text>"` | `DESIGN.md`를 작성합니다. 옵션: `--domain`, `--locale`, `--archetype`, `--out` |
| `studio` | Studio를 시작합니다. 옵션: `--port`, `--host`, `--project-dir`, `--once` |
| `inherit create`, `plan`, `apply` | [공유 디자인 시스템을 확장](../guides/share.md)하고 업데이트를 받습니다. 옵션: `--child-id`, `--spec`, `--name`, `--overrides-json`, `--protect`, `--include`, `--exclude`, `--accept-conflicts`, `--decided-by` |

```bash
dss directions --prompt "20대 여성을 위한 뷰티 쇼핑몰" --locale ko-KR --out-dir ./directions
dss generate --prompt "브랜드명: 루메. 뷰티 쇼핑몰" --locale ko-KR --out-dir ./design-system
```

`--out-dir`을 쓰지 않으면 `generate`는 `.dss/generated/`에 저장합니다.

- `--scale`은 `starter`, `standard`, `professional`, `enterprise`, `adaptive` 중 하나입니다.
- `--locale`은 `ko-KR`, `ja-JP`, `en-US` 같은 코드입니다.
- `--domain`은 제품 종류입니다. `fintech`, `beauty-commerce`, `commerce`, `b2b-saas`, `game`, `hospitality`, `healthcare`, `content-media`, `developer-tools`, `universal` 중 하나입니다.

## 검사하기

| 명령 | 하는 일 |
| --- | --- |
| `audit --project-dir <dir> --spec <file>` | 디자인 시스템을 따르지 않는 코드를 찾습니다 |
| `extract --project-dir <dir>` | 코드에서 초안을 뽑아냅니다. 옵션: `--out` |
| `anti-slop audit` | 67개 검사를 실행합니다. 옵션: `--html-file`, `--css-file`, `--design-md-file`, `--spec`, `--strict` |
| `anti-slop fix` | 같은 파일을 간단히 고치는 방법을 보여 줍니다 |
| `design-md validate --file <file>` | `DESIGN.md`를 검사합니다 |
| `triage --mode <license\|skill\|both>` | 라이브러리의 라이선스나 스킬의 위험을 확인합니다. 옵션: `--name`, `--license-file`, `--skill-file` |

## 찾아보기

| 명령 | 하는 일 |
| --- | --- |
| `benchmark list` | 플러그인에 포함된 지식에 있는 UI 라이브러리를 나열합니다 |
| `benchmark compare <component>` | `Button` 같은 컴포넌트를 여러 라이브러리에서 비교합니다 |
| `benchmark register` | 직접 고른 자료를 추가합니다. 옵션: `--slug`, `--name`, `--location`, `--visibility` |
| `graph status` | 그래프를 요약해서 보여 줍니다 |
| `graph query "<question>"` | 그래프에 질문합니다 |
| `graph impact <urn>` | 변경이 어디에 영향을 주는지 보여 줍니다 |
| `graph consistency` | 서로 맞지 않는 문서, 코드, 테스트를 찾습니다 |

## 연동하고 배포하기

| 명령 | 하는 일 |
| --- | --- |
| `figma sync` | Figma Flow용 편집 계획을 만듭니다. [권한을 직접 허용](../guides/figma.md)해야 합니다. |
| `figma resolve` | 양쪽이 모두 바뀌었을 때 값을 고릅니다 |
| `npm-publish prepare`, `dry-run`, `publish` | 패키지를 준비하고, 확인하고, [배포](../guides/publish.md)합니다 |

## 개선하기

| 명령 | 하는 일 |
| --- | --- |
| `improve scan`, `report`, `decide`, `metrics` | [개선할 점을 찾고 검토합니다](../guides/self-improvement.md) |
| `improve-schedule status`, `record`, `run`, `history` | 개선 실행을 관리합니다 |
| `cohort-eval --input-json <file>` | 시간이 지나면서 버전이 어떻게 달라지는지 비교합니다 |
| `governance-audit --input-json <file>` | 이 프로젝트의 개발 기록을 확인합니다. 메인테이너용입니다. |

## 기타

| 명령 | 하는 일 |
| --- | --- |
| `mcp` | 표준 입출력으로 MCP 서버를 시작합니다 |
| `version` | 버전을 보여 줍니다 |
| `help` | 모든 명령을 보여 줍니다 |

## 모든 명령에 쓰는 옵션

| 옵션 | 설정하는 것 |
| --- | --- |
| `--workspace <dir>` | 프로젝트 폴더 |
| `--state-dir <dir>` | 데이터를 저장할 폴더. 기본값은 프로젝트의 `.dss`입니다. |
| `--knowledge-dir <dir>` | UI 라이브러리 지식이 있는 폴더 |

같은 역할을 하는 환경 변수는 [설정](./configuration.md)에 있습니다.

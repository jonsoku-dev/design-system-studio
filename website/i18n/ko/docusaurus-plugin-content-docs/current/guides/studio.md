---
title: Studio 사용하기
description: 내 컴퓨터에서 Studio 페이지를 열어 디자인 시스템을 생성하고, 편집하고, 비교하고, 변경을 되돌립니다.
---

# Studio 사용하기

Studio는 내 컴퓨터에서 실행되는 웹 페이지입니다. 디자인 시스템을 눈으로 보면서 바로 바꿀 수 있습니다.

![색상, 모서리 반경, 여백, 모션 슬라이더가 있는 Studio 화면](/img/studio-foundations.png)

## 열기

Claude Code나 Codex에 말하세요.

> Studio 열어 줘.

알려 주는 `http://127.0.0.1` 주소를 여세요. 이 주소는 내 컴퓨터에서만 열 수 있습니다.

프로젝트 폴더에서 터미널로 시작할 수도 있습니다.

```bash
node ./design-system-studio-claude/runtime/cli.mjs studio --port 4173
```

## 탭별 기능

| 탭 | 할 수 있는 일 |
| --- | --- |
| Generate & Remix | 제품을 설명하고, 방향을 비교하고, 파일을 생성합니다 |
| Foundations & Motion | 실시간 미리보기를 보면서 색상, 모서리 반경, 여백, 글꼴, 모션을 바꿉니다 |
| Components & Diff | 컴포넌트를 살펴보고 버전을 비교합니다 |
| Graph SSOT Explorer | 결정, 토큰, 컴포넌트, 문서가 어떻게 연결되는지 봅니다 |
| Benchmarks & Knowledge | 잘 알려진 UI 라이브러리의 컴포넌트를 비교합니다 |
| Figma & Integrations | 샘플로 Figma 권한을 시험하고 코드를 검사합니다 |
| Self-Improvement | 개선 보고서를 검토하고 승인합니다 |

**Undo**(실행 취소)는 오른쪽 위에 있습니다.

## 운영자 시크릿 {#the-operator-secret}

보고서를 승인하거나, npm에 배포하거나, 다른 프로젝트에서 개선 기능을 켤 때는 사람이 직접 하는지 확인해야 합니다. 이때 Studio가 운영자 시크릿을 요구합니다.

- 터미널에서 Studio를 시작하면 터미널에 시크릿이 표시됩니다. 페이지 위쪽에 입력하세요.
- 시크릿을 직접 정하려면 Studio를 시작하기 전에 `DSS_STUDIO_OPERATOR_SECRET`을 설정하세요.

플러그인은 시크릿을 AI에 절대 보여 주지 않습니다. 채팅에 붙여 넣지 마세요.

## 닫기

터미널에서 <kbd>Ctrl</kbd>+<kbd>C</kbd>를 누르거나 "Studio 꺼 줘"라고 말하세요. 작업 내용은 프로젝트의 `.dss`에 저장됩니다.

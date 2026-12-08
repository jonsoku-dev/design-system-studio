---
slug: /
title: 소개
description: Design System Studio는 짧은 설명만으로 실제로 쓸 수 있는 디자인 시스템을 만드는 무료 오픈소스 플러그인입니다. Claude Code와 Codex에서 쓸 수 있습니다.
---

# Design System Studio

Design System Studio는 **Claude Code**와 **Codex**용 플러그인입니다. 만들려는 제품을 편하게 설명하고 세 가지 디자인 중 하나를 고르면 토큰, React 컴포넌트, 문서 사이트, 예시 화면을 만들어 줍니다.

![제품을 설명하고 디자인 방향을 생성하는 Studio 화면](/img/studio-generate.png)

## 사용 흐름

```mermaid
flowchart LR
  accTitle: 설명에서 디자인 시스템까지
  accDescr: 제품을 설명하고, 세 가지 방향을 비교하고, 피드백을 준 뒤 파일을 생성합니다. 피드백 단계는 반복할 수 있습니다.
  describe["제품 설명하기"] --> compare["3가지 방향 비교하기"]
  compare --> feedback["섞고 피드백 주기"]
  feedback --> generate["파일 생성하기"]
  generate --> edit["Studio에서 편집하기"]
  edit -->|생각이 바뀌면| feedback
```

1. "일본 20대 여성을 위한 뷰티 쇼핑몰"처럼 제품을 설명합니다.
2. 플러그인이 세 가지 방향을 제안합니다. 색상만 다른 것이 아니라 레이아웃, 타이포그래피, 밀도도 다릅니다.
3. 마음에 드는 부분을 섞고 "답답해 보여"처럼 평소 쓰는 말로 의견을 줍니다.
4. 플러그인이 프로젝트에 디자인 시스템을 저장합니다. 내 컴퓨터에서 열리는 웹 페이지인 Studio에서 편집할 수 있습니다.

## 만들어지는 파일

| 파일 | 용도 |
| --- | --- |
| `DESIGN.md` | 사람과 AI 에이전트가 함께 보는 디자인 규칙 |
| `tokens/` | CSS 변수, Tailwind v4 테마, W3C 디자인 토큰 |
| `components/` | TypeScript로 작성한 React 컴포넌트 |
| `docs-site/` | 브라우저에서 여는 문서 사이트 |
| `examples/` | 데스크톱과 모바일 예시 화면 |
| `figma/` | Figma용 데이터 |
| `spec/` | 다른 모든 파일의 바탕이 되는 명세 |

## 알아 두면 좋은 점

- **무료 오픈소스입니다.** [MIT 라이선스](https://github.com/jonsoku-dev/design-system-studio/blob/main/LICENSE)를 따릅니다. Claude Code나 Codex 계정은 직접 준비해야 합니다.
- **내 컴퓨터에서 실행됩니다.** Design System Studio 서버는 따로 없습니다. [개인정보와 보안](./concepts/privacy.md)을 참고하세요.
- **한국어, 일본어, 영어를 지원합니다.** 언어마다 알맞은 타이포그래피도 적용합니다.
- **저절로 배포하지 않습니다.** npm에 배포하려면 사람이 직접 확인해야 합니다.
- **완전히 제거할 수 있습니다.** [제거하기](./getting-started/uninstall.md)를 참고하세요.

## 다음 단계

- 플러그인을 [설치](./getting-started/install.md)하세요.
- [첫 디자인 시스템을 만들어 보세요](./getting-started/quick-start.md). 5분 정도 걸립니다.
- 디자인 시스템을 따르지 않는 색상과 스타일이 있는지 [기존 프로젝트를 검사](./guides/audit.md)하세요.

:::info[AI 에이전트용 문서]
색인은 [llms.txt](pathname:///llms.txt)에, 전체 본문은 [llms-full.txt](pathname:///llms-full.txt)에 있습니다.
:::

<div align="center">

<img src="./website/static/img/icon.png" alt="" width="80">

# Design System Studio

**Claude Code**나 **Codex**에서 짧은 설명만으로 디자인 시스템을 만듭니다.

[![CI](https://github.com/jonsoku-dev/design-system-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/jonsoku-dev/design-system-studio/actions/workflows/ci.yml)
[![릴리즈](https://img.shields.io/github/v/release/jonsoku-dev/design-system-studio)](https://github.com/jonsoku-dev/design-system-studio/releases/latest)
[![라이선스: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

[English](./README.md) | 한국어 | [日本語](./README.ja.md)

[문서](https://jonsoku-dev.github.io/design-system-studio/ko/) · [설치](#설치) · [제거](#제거) · [기여 안내](./CONTRIBUTING.ko.md)

</div>

![제품을 설명하고 디자인 방향을 생성하는 Studio 화면](./website/static/img/studio-generate.png)

## 하는 일

1. "일본 20대 여성을 위한 뷰티 쇼핑몰"처럼 제품을 설명합니다.
2. 레이아웃, 타이포그래피, 밀도가 다른 세 가지 디자인을 비교합니다.
3. 마음에 드는 부분을 섞고 "답답해 보여"처럼 평소 쓰는 말로 의견을 줍니다.
4. 토큰, React 컴포넌트, 문서 사이트, 예시 화면, AI 에이전트용 `DESIGN.md`를 받습니다.

내 컴퓨터에서 열리는 웹 페이지인 **Studio**에서 결과를 편집할 수 있고, 기존 코드가 디자인 시스템을 따르는지 검사할 수도 있습니다.

내 컴퓨터에서 실행되며 자체 서버가 없습니다. npm에 배포하려면 항상 사람이 확인해야 합니다.

## 설치

Node.js 20 이상과 Claude Code 또는 Codex가 필요합니다. [최신 릴리즈](https://github.com/jonsoku-dev/design-system-studio/releases/latest)에서 사용하는 도구에 맞는 ZIP 파일을 내려받으세요.

**Claude Code**

```sh
unzip design-system-studio-claude-v*.zip -d ./design-system-studio-claude
claude plugin marketplace add ./design-system-studio-claude
claude plugin install design-system-studio@design-system-studio-local
```

**Codex**

설치하기 전에 `.mcp.json`에 `DSS_WORKSPACE`를 설정하세요. 방법은 [설치 안내](https://jonsoku-dev.github.io/design-system-studio/ko/getting-started/install#step-2-install-in-codex)에 있습니다.

```sh
unzip design-system-studio-codex-v*.zip -d ./design-system-studio-codex
codex plugin marketplace add ./design-system-studio-codex
codex plugin add design-system-studio@design-system-studio-local
```

그다음 프로젝트에서 새 세션을 시작하고 이렇게 말하세요.

> 일본 20대 여성을 위한 뷰티 쇼핑 앱을 만들 거야. 디자인 방향 세 가지를 제안해 줘. 이름은 루메로 할게.

## 제거

> [!CAUTION]
> 다른 폴더를 정하지 않았다면 디자인 시스템은 프로젝트의 `.dss/generated/`에 저장되어 있습니다. `.dss`를 삭제하기 전에 남겨 둘 디자인 시스템을 다른 곳에 복사하세요.

**Claude Code**

```sh
claude plugin uninstall design-system-studio@design-system-studio-local
claude plugin marketplace remove design-system-studio-local
rm -rf ~/.claude/plugins/cache/design-system-studio-local
```

**Codex**

```sh
codex plugin remove design-system-studio@design-system-studio-local
codex plugin marketplace remove design-system-studio-local
rm -rf ~/.codex/plugins/cache/design-system-studio-local
```

그다음 압축을 푼 폴더를 삭제하세요. 데이터까지 지우려면 각 프로젝트의 `.dss`도 삭제하세요. 한 프로젝트에만 설치했을 때 제거하는 방법, 모두 지워졌는지 확인하는 방법, 문제 해결 방법은 [제거 안내](https://jonsoku-dev.github.io/design-system-studio/ko/getting-started/uninstall)에 있습니다.

## 문서

- [빠른 시작](https://jonsoku-dev.github.io/design-system-studio/ko/getting-started/quick-start)
- [가이드](https://jonsoku-dev.github.io/design-system-studio/ko/guides/create)
- [명령줄](https://jonsoku-dev.github.io/design-system-studio/ko/reference/cli)과 [MCP 도구](https://jonsoku-dev.github.io/design-system-studio/ko/reference/mcp-tools)
- [개인정보와 보안](https://jonsoku-dev.github.io/design-system-studio/ko/concepts/privacy)
- [변경 이력](./CHANGELOG.md)
- AI 에이전트용: [llms.txt](https://jonsoku-dev.github.io/design-system-studio/ko/llms.txt)

## 개발

```sh
pnpm install
pnpm run build
pnpm test
```

PR을 보내기 전에 [CONTRIBUTING.ko.md](./CONTRIBUTING.ko.md)를 읽어 주세요. 코딩 에이전트는 [AGENTS.md](./AGENTS.md)를 읽습니다. 보안 문제는 [SECURITY.md](./SECURITY.md)에 따라 신고해 주세요.

## 라이선스

[MIT](./LICENSE). 비교 데이터에 나오는 제품 이름의 권리는 각 소유자에게 있으며, 소유자는 이 프로젝트와 관련이 없습니다.

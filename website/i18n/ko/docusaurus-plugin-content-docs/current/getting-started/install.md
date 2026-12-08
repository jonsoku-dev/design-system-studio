---
title: 설치하기
description: Design System Studio를 내려받아 파일을 확인하고 Claude Code나 Codex에 설치합니다.
---

# 설치하기

## 시작하기 전에

다음이 필요합니다.

- [Node.js](https://nodejs.org/) 20 이상. `node -v`로 확인하세요.
- Claude Code 또는 Codex

`npm install`은 하지 않아도 됩니다. 필요한 파일이 모두 들어 있습니다.

플러그인은 macOS에서 테스트합니다. 자동 테스트는 Linux에서도 실행합니다. Windows에서는 테스트하지 않았습니다.

## 1단계. 내려받기 {#step-1-download}

[최신 릴리즈](https://github.com/jonsoku-dev/design-system-studio/releases/latest)를 열고 `CHECKSUMS.sha256`과 사용하는 도구에 맞는 ZIP 파일을 내려받으세요.

| 도구 | 파일 |
| --- | --- |
| Claude Code | `design-system-studio-claude-v<버전>.zip` |
| Codex | `design-system-studio-codex-v<버전>.zip` |

파일을 온전히 내려받았는지 확인하세요.

```bash
shasum -a 256 --ignore-missing -c CHECKSUMS.sha256
```

Linux에서는 `shasum -a 256` 대신 `sha256sum`을 쓰세요.

## 2단계. Claude Code에 설치하기

앞으로 계속 둘 폴더에 압축을 푸세요. Claude Code가 이 폴더에서 플러그인을 읽습니다.

```bash
unzip design-system-studio-claude-v*.zip -d ./design-system-studio-claude
```

그다음 아래 방법 중 하나를 고르세요.

**한 번만 써 보기.** 아무것도 설치하지 않습니다.

```bash
claude --plugin-dir ./design-system-studio-claude
```

**모든 프로젝트에서 쓰도록 설치하기**

```bash
claude plugin marketplace add ./design-system-studio-claude
claude plugin install design-system-studio@design-system-studio-local
```

현재 프로젝트에만 설치하려면 두 명령에 모두 `--scope project`를 붙이세요.

## 2단계. Codex에 설치하기 {#step-2-install-in-codex}

1. 압축을 푸세요.

   ```bash
   unzip design-system-studio-codex-v*.zip -d ./design-system-studio-codex
   ```

2. `design-system-studio-codex/.mcp.json`을 열고 `DSS_WORKSPACE`에 프로젝트 폴더를 넣으세요. 전체 경로를 써야 합니다.

   ```json
   {
     "mcpServers": {
       "design-system-studio": {
         "command": "node",
         "args": ["./runtime/mcp-server.mjs"],
         "env": {
           "DSS_WORKSPACE": "/full/path/to/your-project"
         }
       }
     }
   }
   ```

3. 플러그인을 설치하세요.

   ```bash
   codex plugin marketplace add ./design-system-studio-codex
   codex plugin add design-system-studio@design-system-studio-local
   ```

:::warning[Codex에서는 `DSS_WORKSPACE`를 꼭 설정하세요]
설정하지 않으면 플러그인이 임시 폴더에서 작업합니다. 이 폴더는 Codex를 닫으면 삭제되고, 플러그인은 프로젝트를 볼 수 없습니다. Codex는 설치할 때 플러그인을 복사해 두므로, 이 파일을 고친 뒤에는 `codex plugin add`를 다시 실행하세요.
:::

## 3단계. 작동하는지 확인하기

```bash
claude plugin list
codex plugin list
```

`design-system-studio`와 내려받은 버전이 보여야 합니다. 새 세션을 시작하고 이렇게 물어보세요.

> Design System Studio 쓸 수 있는 상태야? 확인해 줘.

작동하지 않으면 [문제 해결](../troubleshooting.md)을 참고하세요.

## 다음 단계

- [첫 디자인 시스템 만들기](./quick-start.md)
- 플러그인 [업데이트하기](./update.md) 또는 [제거하기](./uninstall.md)

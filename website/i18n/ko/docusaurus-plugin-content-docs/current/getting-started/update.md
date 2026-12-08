---
title: 업데이트하기
description: Claude Code나 Codex에 설치한 Design System Studio를 새 버전으로 업데이트합니다.
---

# 업데이트하기

업데이트해도 디자인 시스템과 `.dss`의 데이터는 그대로 남습니다. 버전마다 달라진 점은 [변경 이력](https://github.com/jonsoku-dev/design-system-studio/blob/main/CHANGELOG.md)에 있습니다.

먼저 [설치하기](./install.md#step-1-download)에서처럼 새 ZIP 파일을 내려받고 확인하세요.

## Claude Code

폴더를 새 버전으로 바꾼 뒤 업데이트하세요.

```bash
rm -rf ./design-system-studio-claude
unzip design-system-studio-claude-v<버전>.zip -d ./design-system-studio-claude
claude plugin marketplace update design-system-studio-local
claude plugin update design-system-studio@design-system-studio-local
```

Claude Code를 다시 시작하세요.

`--plugin-dir`로 쓰고 있다면 폴더만 바꾸면 됩니다.

## Codex

1. `design-system-studio-codex/.mcp.json`에서 `DSS_WORKSPACE` 경로를 복사해 두세요. 새 버전에는 이 경로가 없습니다.

2. 폴더를 바꾸세요.

   ```bash
   rm -rf ./design-system-studio-codex
   unzip design-system-studio-codex-v<버전>.zip -d ./design-system-studio-codex
   ```

3. 새 `.mcp.json`에 경로를 다시 넣고 다시 설치하세요.

   ```bash
   codex plugin add design-system-studio@design-system-studio-local
   ```

4. Codex를 다시 시작하세요.

## 버전 확인하기

```bash
claude plugin list
codex plugin list
```

## 이전 버전으로 돌아가기

[릴리즈 페이지](https://github.com/jonsoku-dev/design-system-studio/releases)에서 이전 ZIP 파일을 내려받아 같은 순서로 진행하세요. 단, Claude Code에서는 플러그인을 [제거](./uninstall.md)한 뒤 이전 버전을 설치하세요. `claude plugin update`는 더 새로운 버전으로 올릴 때 쓰는 명령이기 때문입니다.

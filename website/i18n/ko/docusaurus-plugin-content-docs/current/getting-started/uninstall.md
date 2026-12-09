---
title: 제거하기
description: 직접 만든 디자인 시스템은 지키면서 Claude Code와 Codex에서 Design System Studio를 완전히 제거합니다. 캐시, 내려받은 파일, 프로젝트 데이터까지 지웁니다.
---

# 제거하기

Claude Code와 Codex에서 플러그인을 제거하고, 남은 파일까지 모두 지우는 방법입니다.

:::danger[디자인 시스템을 먼저 백업하세요]
출력 폴더를 따로 정하지 않았다면, Design System Studio가 생성한 결과는 프로젝트 안의 `.dss/generated/`에 있습니다. **`.dss`를 삭제하면 이 디자인 시스템도 함께 삭제됩니다.** 플러그인만 제거할 때는 지워지지 않습니다.
:::

## 무엇이 어디에 저장되나요

```mermaid
flowchart TB
  accTitle: Design System Studio가 파일을 저장하는 곳
  accDescr: 플러그인은 Claude Code나 Codex의 폴더에, 내려받은 파일은 압축을 푼 곳에, 작업 결과는 각 프로젝트에 있습니다.
  subgraph host["Claude Code 또는 Codex"]
    registration["플러그인 등록 정보"]
    cache["플러그인 캐시"]
  end
  subgraph download["압축을 푼 곳"]
    folder["플러그인 폴더와 ZIP 파일"]
  end
  subgraph project["각 프로젝트"]
    state[".dss: 설정과 기록"]
    generated[".dss/generated: 내 디자인 시스템"]
    output["직접 정한 출력 폴더"]
  end
  folder -->|설치| registration
  folder -->|복사| cache
```

| 항목 | 위치 | 제거 명령으로 지워지나요? |
| --- | --- | --- |
| Claude Code 등록 정보 | `~/.claude/settings.json` (또는 프로젝트의 `.claude/settings.json`) | 예 |
| Claude Code 캐시 | `~/.claude/plugins/cache/design-system-studio-local/` | **아니요.** 직접 삭제해야 합니다. |
| Codex 등록 정보 | `~/.codex/config.toml` | 예 |
| Codex 캐시 | `~/.codex/plugins/cache/design-system-studio-local/` | 예. 빈 폴더가 남을 수 있습니다. |
| 압축을 푼 폴더와 ZIP 파일 | 직접 저장한 곳 | 아니요 |
| 프로젝트 데이터 | 각 프로젝트의 `.dss/` | 아니요 |
| 생성한 디자인 시스템 | `.dss/generated/` 또는 직접 정한 폴더 | 아니요 |
| [하위 디자인 시스템](../guides/share.md) | `.dss/inherited/` | 아니요 |

Design System Studio는 백그라운드 서비스, 예약 작업, 전역 npm 패키지, 셸 명령을 설치하지 않습니다. 그런 곳에서 따로 지울 것은 없습니다.

`CLAUDE_CONFIG_DIR`이나 `CODEX_HOME`을 설정했다면, 이 페이지의 `~/.claude`나 `~/.codex`를 그 폴더로 바꿔 읽으세요.

## 1단계. 작업 결과 백업하기 {#step-1-save-your-work}

플러그인을 사용한 프로젝트마다 생성된 디자인 시스템이 있는지 확인하세요.

```bash
ls .dss/generated
```

남겨 둘 것은 `.dss` 밖의 폴더로 복사하세요.

```bash
cp -R .dss/generated ./design-system-backup
```

[하위 디자인 시스템](../guides/share.md)을 만들었다면 그것도 복사하세요.

```bash
cp -R .dss/inherited ./inherited-backup
```

생성된 파일은 플러그인 없이도 쓸 수 있습니다. 토큰, 컴포넌트, 문서 사이트는 플러그인을 제거한 뒤에도 그대로 작동합니다.

## 2단계. Studio 종료하기

- 터미널에서 Studio를 시작했다면, 그 터미널에서 <kbd>Ctrl</kbd>+<kbd>C</kbd>를 누르세요.
- Claude Code나 Codex가 시작했다면, 그 세션을 닫으세요. Studio도 함께 종료됩니다.

## 3단계. Claude Code에서 제거하기

### `--plugin-dir`로 사용한 경우

설치된 것이 없습니다. `--plugin-dir` 없이 Claude Code를 시작하고, alias나 스크립트에 이 옵션을 넣었다면 지우세요. 그다음 [5단계](#step-5-delete-the-downloaded-files)로 가세요.

### 로컬 마켓플레이스에서 설치한 경우

1. 플러그인을 제거하고 마켓플레이스도 제거하세요.

   ```bash
   claude plugin uninstall design-system-studio@design-system-studio-local
   claude plugin marketplace remove design-system-studio-local
   ```

   한 프로젝트에만 설치했다면, 위 명령 대신 그 프로젝트에서 아래 명령을 실행하세요.

   ```bash
   claude plugin uninstall design-system-studio@design-system-studio-local --scope project
   claude plugin marketplace remove design-system-studio-local
   ```

   이때 `.claude/settings.json`이 수정됩니다. 팀이 함께 쓰는 파일일 수 있습니다. 팀 전체에서 제거하려면 변경한 내용을 커밋하세요.

2. 캐시에 남은 사본을 삭제하세요. Claude Code는 플러그인을 제거해도 이 사본을 남겨 둡니다.

   ```bash
   rm -rf ~/.claude/plugins/cache/design-system-studio-local
   ```

3. Claude Code를 다시 시작하세요.

## 4단계. Codex에서 제거하기

1. 플러그인을 제거하고 마켓플레이스도 제거하세요.

   ```bash
   codex plugin remove design-system-studio@design-system-studio-local
   codex plugin marketplace remove design-system-studio-local
   ```

2. 빈 캐시 폴더가 남아 있으면 삭제하세요.

   ```bash
   rm -rf ~/.codex/plugins/cache/design-system-studio-local
   ```

3. Codex에 MCP 서버를 직접 추가한 적이 있다면 그 항목도 제거하세요.

   ```bash
   codex mcp remove design-system-studio
   ```

4. Codex를 다시 시작하세요.

## 5단계. 내려받은 파일 삭제하기 {#step-5-delete-the-downloaded-files}

압축을 푼 폴더와 내려받은 파일을 삭제하세요. [설치 안내](./install.md)와 같은 폴더 이름을 썼다면, 압축을 푼 위치에서 아래 명령을 실행하세요.

```bash
rm -rf ./design-system-studio-claude ./design-system-studio-codex
rm -f design-system-studio-claude-v*.zip design-system-studio-codex-v*.zip
```

`CHECKSUMS.sha256`과 `INSTALL_GUIDE.ko.md`도 함께 내려받은 파일이므로 삭제해도 됩니다.

## 6단계. 프로젝트 데이터 삭제하기

꼭 하지 않아도 되는 단계입니다. 다시 설치할 생각이라면 `.dss`를 남겨 두세요.

1. 데이터가 있는 프로젝트를 찾으세요. 이 명령은 폴더 목록만 출력합니다.

   ```bash
   find ~ -type d \( -name .dss -o -name .dss-studio \) -not -path '*/node_modules/*' -prune 2>/dev/null
   ```

2. `.dss/generated`에서 필요한 것을 모두 백업했는지 확인하세요([1단계](#step-1-save-your-work)).

3. 각 프로젝트에서 데이터를 삭제하세요.

   ```bash
   rm -rf .dss .dss-studio
   ```

`.dss`에는 Studio 상태, 수정 기록, 승인 기록, 직접 등록한 벤치마크, 로컬 개선 기록이 들어 있습니다. 삭제하면 실행 취소 기록도 사라집니다.

`DSS_STATE_DIR`, `--state-dir`, `--project-dir` 중 하나로 폴더를 지정했다면, 데이터는 `.dss` 대신 그 폴더에 있습니다. 셸 프로필에 있는 `DSS_*` 줄도 지우세요.

## 7단계. 앱에서 제거하기

디자인 시스템 자체도 더는 쓰지 않을 때만 하세요.

- **앱에서 쓰는 생성된 코드.** 생성된 컴포넌트와 `tokens.css`를 삭제하기 전에, 이 파일들을 import하는 코드를 먼저 바꾸세요. 그러지 않으면 빌드가 실패합니다.
- **npm에 배포한 패키지.** 플러그인을 제거해도 배포는 취소되지 않습니다. `npm deprecate`나 `npm unpublish`를 쓰되, 먼저 [npm 배포 취소 정책](https://docs.npmjs.com/policies/unpublish)을 확인하세요.
- **Figma Flow가 Figma에서 바꾼 내용.** 플러그인을 제거해도 되돌아가지 않습니다. Figma에서 이전 버전으로 복원하세요.

## 모두 지워졌는지 확인하기

```bash
claude plugin list
claude plugin marketplace list
codex plugin list
ls -d ~/.claude/plugins/cache/design-system-studio-local ~/.codex/plugins/cache/design-system-studio-local
```

앞의 세 명령에는 `design-system-studio`가 나오지 않아야 합니다. 마지막 명령에서는 두 폴더 모두 `No such file or directory`가 나와야 합니다.

Claude Code가 `~/.claude.json`의 제거한 플러그인 목록에 플러그인 이름을 남겨 둘 수 있습니다. 기록일 뿐이며 아무것도 불러오지 않습니다.

## Windows에서

`claude`와 `codex` 명령은 같습니다. 폴더는 PowerShell에서 이렇게 삭제하세요.

```powershell
Remove-Item -Recurse -Force "$HOME\.claude\plugins\cache\design-system-studio-local"
Remove-Item -Recurse -Force "$HOME\.codex\plugins\cache\design-system-studio-local"
```

Design System Studio는 Windows에서 테스트하지 않았습니다.

## 문제가 생겼을 때

### "Plugin is enabled at project scope"

한 프로젝트에만 설치했을 때 나오는 메시지입니다. 그 프로젝트에서 제거 명령에 `--scope project`를 붙여 실행하세요. 다른 팀원은 그대로 두고 나만 끄려면 이 명령을 실행하세요.

```bash
claude plugin disable design-system-studio@design-system-studio-local --scope local
```

### 압축을 푼 폴더를 먼저 삭제했을 때

Claude Code에 `failed to load: cache-miss`가 표시됩니다. 그래도 3단계와 4단계의 명령은 그대로 쓸 수 있습니다.

### 임시 폴더가 남았을 때

플러그인은 종료할 때 임시 폴더를 삭제합니다. 비정상 종료된 뒤에는 일부가 남을 수 있습니다. 남은 폴더를 확인하세요.

```bash
find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'dss-*' 2>/dev/null
```

이름이 `dss-mcp-session-`이나 `dss-wt-exp-`로 시작하는 폴더를 삭제하세요. `dss-wt-exp-` 폴더가 있었다면, 실험을 실행한 프로젝트에서 `git worktree prune`도 실행하세요.

## 제거하지 않고 끄기

첫 번째 명령은 플러그인을 끄고, 두 번째 명령은 다시 켭니다.

```bash
claude plugin disable design-system-studio@design-system-studio-local
claude plugin enable design-system-studio@design-system-studio-local
```

## 다시 설치하기

[설치 안내](./install.md)를 따라 하세요. `.dss`를 남겨 두었다면 이전 작업이 그대로 있습니다.

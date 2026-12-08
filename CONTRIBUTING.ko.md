# 기여 안내

[English](./CONTRIBUTING.md) | 한국어 | [日本語](./CONTRIBUTING.ja.md)

도와주셔서 고맙습니다. 버그 신고와 기능 제안은 [이슈](https://github.com/jonsoku-dev/design-system-studio/issues/new/choose)에 남겨 주세요. 큰 변경은 코드를 쓰기 전에 이슈부터 열어 주세요. 보안 문제는 [비공개로](./SECURITY.md) 신고해 주세요.

모든 참여자는 [행동 강령](./CODE_OF_CONDUCT.md)을 따릅니다. 기여한 내용에는 [MIT 라이선스](./LICENSE)가 적용됩니다.

## 준비

Node.js 22.22.1 이상과 pnpm 10이 필요합니다. Rust는 선택 사항입니다.

```sh
pnpm install
pnpm run build
pnpm test
```

`pnpm install`을 하면 Git 훅도 설치됩니다.

## PR 보내기

1. 저장소를 포크하고 브랜치를 만드세요.
2. 코드를 바꾸고 테스트를 추가하세요.
3. `packages/`나 `docs/`의 파일을 바꿨다면 `pnpm run graph:sync`를 실행하고 결과를 커밋하세요.
4. 푸시하고 PR을 여세요.

`docs/interview/`는 고치지 마세요. 제품을 어떻게 결정했는지 남긴 원본 기록이며, 바뀌면 검사가 실패합니다.

## 커밋 메시지

[Conventional Commits](https://www.conventionalcommits.org/ko/v1.0.0/) 형식을 씁니다. 맞지 않으면 커밋이 거절됩니다.

```text
<타입>(<범위>): <무엇이 달라지는지>
```

```text
feat(studio-app): add a System Name field
fix(mcp-server): keep feedback when a project is regenerated
```

| 타입 | 쓰는 때 | 변경 이력에 실림 | 올라가는 버전 |
| --- | --- | --- | --- |
| `feat` | 새 기능 | 예 | 1.**1**.0 |
| `fix` | 버그 수정 | 예 | 1.0.**1** |
| `perf` | 속도 개선 | 예 | 1.0.**1** |
| `revert` | 변경 되돌리기 | 예 | 1.0.**1** |
| `docs`, `refactor`, `test`, `style`, `build`, `ci`, `chore` | 사용자에게 보이지 않는 변경 | 아니요 | 1.0.**1** |

기존 사용법이 깨지는 변경은 `feat(mcp-server)!: ...`처럼 타입 뒤에 `!`를 붙입니다. 이때 버전은 **2**.0.0이 됩니다.

범위는 생략할 수 있습니다. 쓸 때는 `packages/` 아래 폴더 이름이나 `native`, `plugins`, `graph`, `knowledge`, `governance`, `release`, `deps`, `docs`, `tooling` 중 하나를 씁니다.

제목은 변경 이력에 그대로 실립니다. 사용자가 읽고 이해할 수 있게 쓰고, 마침표는 붙이지 않습니다.

## Git 훅

| 시점 | 하는 일 |
| --- | --- |
| 커밋할 때 | 커밋하는 파일 자동 정렬과 검사, 커밋 메시지 검사 |
| 푸시할 때 | 빌드, 코드 검사, 타입 검사, 전체 테스트 (1~2분) |

PR을 올리거나 `main`에 푸시하면 GitHub Actions가 Linux에서 같은 검사를 하고, 그래프와 Rust 코드도 확인합니다. 브라우저나 Claude Code, Codex가 필요한 검사는 릴리즈 전에 메인테이너의 컴퓨터에서만 돌립니다.

## 코드 형식과 검사

```sh
pnpm run format   # 자동으로 고치기
pnpm run lint     # 검사만 하기 (먼저 pnpm run build 필요)
```

| 도구 | 맡은 일 | 설정 |
| --- | --- | --- |
| Biome | 코드 형식, import 순서 | `biome.json` |
| oxlint | 버그가 되기 쉬운 코드 | `.oxlintrc.json` |
| knip | 쓰지 않는 파일, export, 의존성 | `knip.json` |

Biome의 린터는 oxlint와 겹쳐서 껐습니다. 규칙마다 끈 이유는 `.oxlintrc.json`에 적혀 있습니다.

## 문서 사이트

문서 사이트는 `website/`에 있고 Docusaurus로 만듭니다.

```sh
pnpm run build                               # MCP 도구 목록을 만들 때 한 번 필요
pnpm --filter @dss/website start             # 영어, 고치면 바로 반영
pnpm --filter @dss/website start --locale ko # 한국어
pnpm --filter @dss/website build             # 모든 언어를 빌드하고 링크를 전부 검사
```

영어 문서는 `website/docs/`에 있습니다. 한국어와 일본어 문서는 `website/i18n/<언어>/docusaurus-plugin-content-docs/current/`에 같은 파일 이름으로 있습니다. 페이지를 바꿀 때는 세 언어를 모두 바꾸세요. 쓸 수 없는 언어가 있다면 PR에 적어 주세요.

제목 뒤의 `{#heading-id}`는 링크에 쓰이므로 모든 언어에서 똑같이 두세요.

## 릴리즈

메인테이너를 위한 내용입니다. `main`에서 커밋하지 않은 변경이 없을 때 실행합니다.

```sh
pnpm run release --dry-run   # 다음 버전과 변경 이력 미리보기
pnpm run release             # 릴리즈 커밋과 태그 만들기
```

`pnpm run release`는 커밋 기록으로 다음 버전을 정하고, `CHANGELOG.md`와 버전 번호를 고친 뒤, 12단계 검증을 돌려 ZIP 파일을 만듭니다. 검증이 실패하면 커밋과 태그를 만들지 않습니다. 이때 바뀐 파일은 `git restore .`로 되돌립니다. 버전을 직접 정하려면 `--release-as 1.1.0`을 붙입니다.

만들어진 커밋을 확인한 뒤 올립니다.

```sh
git push --follow-tags origin main
VERSION=$(node -p "require('./package.json').version")
gh release create "v$VERSION" --verify-tag --title "Design System Studio v$VERSION" \
  --notes "See CHANGELOG.md for the changes." \
  dist/releases/v$VERSION/*.zip dist/releases/v$VERSION/INSTALL_GUIDE.ko.md docs/release/current/CHECKSUMS.sha256
```

버전 번호는 루트 `package.json`이 유일한 기준입니다. 손으로 고치지 않습니다. `docs/release/current`에는 최신 릴리즈 문서만 있고, 이전 문서는 각 Git 태그에 있습니다.

# 개발 안내

## 준비

Node.js 22.22.1 이상과 pnpm 10이 필요합니다.

```sh
pnpm install
pnpm run build
```

`pnpm install`을 하면 Git 훅도 설치됩니다.

## 커밋 메시지

[Conventional Commits](https://www.conventionalcommits.org/ko/v1.0.0/) 형식을 씁니다. 맞지 않으면 커밋이 거절됩니다.

```text
<타입>(<범위>): <무엇이 달라지는지>
```

```text
feat(studio-app): add a System Name field
fix(mcp-server): keep feedback when a project is regenerated
```

| 타입 | 쓰는 때 | 변경 이력 | 올라가는 버전 |
| --- | --- | --- | --- |
| `feat` | 새 기능 | 새 기능 | 1.**1**.0 |
| `fix` | 결함 수정 | 고친 문제 | 1.0.**1** |
| `perf` | 성능 개선 | 성능 개선 | 1.0.**1** |
| `revert` | 변경 되돌리기 | 되돌린 변경 | 1.0.**1** |
| `docs`, `refactor`, `test`, `style`, `build`, `ci`, `chore` | 사용자에게 보이지 않는 변경 | 나오지 않음 | 1.0.**1** |

기존 사용법이 깨지는 변경은 타입 뒤에 `!`를 붙입니다(`feat(mcp-server)!: ...`). 이때는 **2**.0.0처럼 앞자리가 올라갑니다.

범위는 생략할 수 있습니다. 쓸 때는 `packages/` 아래 폴더 이름이나 `native`, `plugins`, `graph`, `knowledge`, `governance`, `release`, `deps`, `docs`, `tooling` 중 하나를 씁니다.

제목은 변경 이력에 그대로 실립니다. 사용자가 읽고 이해할 수 있게 쓰고, 마침표는 붙이지 않습니다.

## Git 훅

| 시점 | 하는 일 |
| --- | --- |
| 커밋할 때 | 커밋하는 파일 자동 정렬과 검사, 커밋 메시지 검사 |
| 푸시할 때 | 빌드, 코드 검사, 타입 검사, 전체 테스트 (1~2분) |

`main`에 푸시하거나 PR을 올리면 GitHub Actions(`.github/workflows/ci.yml`)가 Linux에서 같은 검사를 하고, 그래프와 Rust 코드도 확인합니다. 브라우저와 Claude Code, Codex가 필요한 검증은 릴리즈할 때 로컬에서만 돌립니다.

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

Biome의 린터는 oxlint와 겹쳐서 껐습니다. 끈 oxlint 규칙의 이유는 `.oxlintrc.json`에 적혀 있습니다.

## 릴리즈

`main`에서 커밋하지 않은 변경이 없을 때 실행합니다.

```sh
pnpm run release --dry-run   # 다음 버전과 변경 이력 미리보기
pnpm run release             # 릴리즈 커밋과 태그 만들기
```

`pnpm run release`는 커밋 기록으로 다음 버전을 정하고, `CHANGELOG.md`와 버전 번호를 고친 뒤, 12단계 검증을 돌려 배포 ZIP을 만듭니다. 검증이 실패하면 커밋과 태그를 만들지 않습니다. 이때 바뀐 파일은 `git restore .`로 되돌립니다. 버전을 직접 정하려면 `--release-as 1.1.0`을 붙입니다.

만들어진 커밋을 확인한 뒤 올립니다.

```sh
git push --follow-tags origin main
VERSION=$(node -p "require('./package.json').version")
gh release create "v$VERSION" --verify-tag --title "Design System Studio v$VERSION" \
  --notes "변경 내용은 CHANGELOG.md를 보세요." \
  dist/releases/v$VERSION/*.zip dist/releases/v$VERSION/INSTALL_GUIDE.ko.md docs/release/current/CHECKSUMS.sha256
```

버전 번호는 루트 `package.json`이 기준입니다. 손으로 고치지 않습니다. `docs/release/current`에는 최신 릴리즈 문서만 있고, 이전 문서는 각 Git 태그에 있습니다.

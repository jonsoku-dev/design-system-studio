---
title: 기존 프로젝트 검사하기
description: 기존 코드에서 디자인 시스템 초안을 뽑아내고, 디자인 시스템을 따르지 않는 색상과 스타일을 찾습니다.
---

# 기존 프로젝트 검사하기

예시에서는 이 단축 명령을 씁니다.

```bash
alias dss='node /full/path/to/design-system-studio-claude/runtime/cli.mjs'
```

각 단계를 Claude Code나 Codex에 말로 부탁해도 됩니다.

## 코드에서 초안 뽑아내기

앱은 있는데 디자인 시스템이 없다면 여기서 시작하세요.

```bash
dss extract --project-dir ./src --out ./draft.spec.json
```

플러그인이 CSS, SCSS, TypeScript, JavaScript 코드를 읽습니다. 이미 쓰고 있는 색상, 크기, 글꼴, 컴포넌트를 모으고 거의 같은 값이 겹치는 곳을 알려 줍니다. 코드는 바뀌지 않습니다.

초안에는 폴더의 전체 경로가 들어 있습니다. 파일을 공유하기 전에 지우세요.

## 디자인 시스템을 따르지 않는 코드 찾기

```bash
dss audit --project-dir ./src --spec ./design-system/spec/design-system.spec.json
```

문제마다 파일, 줄 번호, 고칠 방법을 알려 줍니다.

| 규칙 | 의미 |
| --- | --- |
| `raw-color-literal` | 토큰 대신 `#ff0055` 같은 색상을 직접 씀 |
| `hardcoded-radius` | 토큰 대신 모서리 반경을 직접 씀 |
| `inline-untokenized-style` | 인라인 스타일에 토큰을 쓰지 않음 |
| `disallowed-component-duplication` | 디자인 시스템에 이미 있는 컴포넌트를 또 만듦 |

검사는 파일을 읽기만 합니다.

## AI가 만든 듯한 뻔한 디자인 찾기

```bash
dss anti-slop audit --html-file page.html --css-file styles.css --design-md-file DESIGN.md
```

보라색 그라데이션, 떠다니는 블러, 낮은 대비, 빠진 포커스 스타일 등을 찾습니다. `dss anti-slop fix`는 어떻게 고칠지 보여 주기만 하고 파일에 쓰지 않습니다.

## 새 버전으로 옮기기

명세의 두 버전을 비교해 마이그레이션 안내서를 써 달라고 하세요.

> 예전 명세 파일이랑 새 명세 파일을 비교해서 마이그레이션 안내서를 써 줘.

안내서에는 없어지거나 이름이 바뀐 토큰, 컴포넌트 변경 사항, 자동 수정에 참고할 힌트가 들어갑니다.

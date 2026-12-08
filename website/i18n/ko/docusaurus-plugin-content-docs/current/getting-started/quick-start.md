---
title: 빠른 시작
description: Design System Studio로 5분 정도 만에 첫 디자인 시스템을 만듭니다.
---

# 빠른 시작

5분 정도 걸립니다. 먼저 [플러그인을 설치](./install.md)하세요.

## 1. 세 가지 방향 요청하기

프로젝트에서 Claude Code나 Codex를 시작하고 제품을 설명하세요.

> 일본 20대 여성을 위한 뷰티 쇼핑 앱을 만들 거야. 디자인 방향 세 가지를 제안해 줘. 이름은 루메로 할게.

"이름은 루메로 할게"처럼 프로젝트 이름을 정해 주세요. 이름이 있어야 다른 프로젝트와 섞이지 않습니다.

플러그인이 먼저 몇 가지를 물어볼 수 있습니다. 질문을 건너뛰려면 "알아서 정해 줘"라고 말하세요.

## 2. 고르고 의견 주기

세 가지 방향을 비교한 뒤 마음에 드는 점과 아쉬운 점을 말하세요.

> 타이포그래피는 A로, 레이아웃은 C로 해 줘. 그래도 아직 답답해 보여.

평소 쓰는 말이면 됩니다. 플러그인이 의견에 맞춰 여백, 글자, 모양, 모션을 바꾸고 무엇이 달라졌는지 보여 줍니다.

## 3. 파일 생성하기

> 루메 디자인 시스템 전체를 `./design-system`에 생성해 줘.

파일이 45개 정도 만들어집니다. 폴더를 정하지 않으면 프로젝트의 `.dss/generated/`에 저장됩니다.

## 4. 결과 보기

브라우저에서 다음 파일을 여세요.

- `design-system/docs-site/index.html`은 문서 사이트입니다.
- `design-system/examples/desktop.html`과 `mobile.html`은 예시 화면입니다.

## 5. 앱에서 사용하기

`tokens/`와 `components/`를 React 앱 파일 옆의 `design-system` 폴더에 복사하고 스타일을 한 번만 import하세요.

```tsx
import './design-system/tokens/tokens.css';
import { Button } from './design-system/components';

export function App() {
  return <Button>장바구니에 담기</Button>;
}
```

Tailwind v4를 쓴다면 `tokens.css` 대신 `tokens/tailwind-v4.css`를 메인 CSS 파일에서 import하세요.

## 다음 단계

- [Studio에서 편집하기](../guides/studio.md)
- [방향과 피드백 더 알아보기](../guides/create.md)
- [코드가 디자인 시스템을 따르는지 검사하기](../guides/audit.md)

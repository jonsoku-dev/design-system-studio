# Design System Studio — Codex 플러그인

Codex 환경에서 자연어로 디자인 시스템을 생성·비교·감사·동기화·자가개선할 수 있는 공식 플러그인입니다. Claude Code 플러그인과 동일한 공용 MCP 서버, CLI, 로컬 Studio 워크벤치, Graph SSOT 및 벤치마크 지식을 공유합니다.

## 주요 기능

- **자연어 디자인 시스템 생성(Q1, Q11–Q22)**: 5단계 입력 분류, Quick/Guided/Deep/Autonomous 인터뷰, 시장·경쟁·벤치마크 조사, 3방향 인터랙티브 프로토타입 비교, 요소별 조합(Remix), 감성 피드백 해석, 전체 산출물 번들(SSOT 명세, AI 매니페스트, DTCG 토큰, CSS 변수, React TSX, 문서 사이트, Figma 자산, 서비스 예제) 생성을 지원합니다.
- **기존 프로젝트 추출 · 위반 감사 · 마이그레이션(Q4, Q8, Q26–Q27)**: 기존 소스코드에서 토큰·컴포넌트·불일치를 추출하고, 승인된 명세 대비 위반 사항을 감사하며, 버전 간 마이그레이션 가이드와 AI 소비 프로토콜 검증을 제공합니다.
- **12영역 디자인 품질 평가 · 획일성 · 유사도 · 블라인드 비교(Q29–Q33, Q47–Q49)**: 목적별 가중치, 필수 접근성 하한선, 8개 역할 독립 비평, 퇴보 시 자동 복원되는 자동 개선 루프를 내장합니다.
- **Triple-Graph SSOT & Figma Flow 연동(Q9, Q28, Q51–Q56)**: Project / Knowledge / Design System 3개 그래프 기반 영향 분석, 문서·코드 일관성 검증, 권한 기반 Figma Flow 1.5.1 동기화 및 충돌 해결을 제공합니다.
- **로컬 Studio & CLI 지원(Q23–Q24)**: Codex와 Claude가 공유하는 로컬 Studio 워크벤치(`dss_studio_start` 또는 `node ./runtime/cli.mjs studio`)와 전체 CLI 명령을 함께 제공합니다.
- **자가개선 거버넌스(Q57–Q67)**: 반복 문제 탐지, Q62 승인 보고서 검토·결정, Q66 장기 지표 추적, Scope A/B 데이터·권한 격리를 보장합니다.

## 포함된 구성요소

- `.codex-plugin/plugin.json`: Codex 플러그인 매니페스트 (`skills`, `mcpServers`, `requires_local_executor`, `interface`)
- `.agents/plugins/marketplace.json`: Codex 로컬 마켓플레이스 매니페스트
- `.mcp.json`: `design-system-studio` 공용 stdio MCP 서버 연결 설정 (`./runtime/mcp-server.mjs`)
- `skills/`: 5개 전문 스킬 (`design-system-studio`, `ds-create`, `ds-audit`, `ds-graph`, `ds-improve`)

## 빠른 설치

자세한 설치·운영 절차는 [INSTALL_CODEX.ko.md](./INSTALL_CODEX.ko.md)를 참고하세요.

```bash
codex plugin marketplace add ./design-system-studio-codex
codex plugin add design-system-studio@design-system-studio-local
```

## 권한 및 개인정보 경계

- **Figma 동기화**: 기본값은 전면 차단(deny-all)이며 명시적 `FigmaPermissionPolicy` 승인이 있을 때만 읽기·쓰기·실시간 동기화를 수행합니다.
- **취향 · 벤치마크 격리**: `personal` / `organization` / `project` 취향과 `public` / `personal` / `private` 벤치마크 지식 파티션을 엄격히 분리합니다.
- **자가개선 Opt-In**: 외부 프로젝트 디자인 시스템 자가개선(Scope B)은 해당 프로젝트에서 명시적으로 활성화(Opt-In)하기 전까지 실행되지 않으며, 원본 대화와 사내 비공개 자료는 외부 전송을 금지합니다.

# Design System Studio — Claude Code 플러그인

자연어로 독창적인 디자인 시스템을 설계·생성·검증·운영하고, 다른 AI 에이전트 및 Figma Flow와 공통 명세(SSOT)로 연동하는 Claude Code 플러그인입니다.

## 주요 기능

- **5단계 입력 분류 및 인터뷰(Q11–Q14)**: 막연한 감성 요청(Level 1)부터 기존 코드/Figma 분석(Level 5)까지 자동 분류하고 Quick / Guided / Deep / Autonomous 인터뷰와 시장·경쟁·지식 조사를 수행합니다.
- **3방향 프로토타입 · 부분 조합 · 감성 피드백(Q15–Q17)**: 동일 콘텐츠의 구조적으로 다른 3개 데스크톱/모바일 프로토타입을 생성하고, 요소별 조합(Remix)과 "너무 AI 같아", "좀 더 쫀득하게" 같은 감성 표현을 토큰·레이아웃·모션 변경으로 해석합니다.
- **전체 산출물 생성(Q1, Q19–Q22)**: SSOT 명세(`design-system.spec.json`), AI 명세(`ai-manifest.json`), W3C DTCG 토큰, CSS 변수, React TSX 컴포넌트, 브랜드 맞춤 문서 사이트 + Playground, Figma 자산 JSON, 서비스 예제를 한 번에 생성합니다.
- **코드베이스 추출 · 위반 감사 · 마이그레이션(Q4, Q8, Q26–Q27)**: 기존 프로젝트에서 토큰과 컴포넌트를 추출하고, 원시 색상·하드코딩 반경·중복 컴포넌트 위반을 감사하며, 버전 간 마이그레이션 가이드를 생성합니다.
- **디자인 품질 평가 · AI 획일성 · 유사도 · 블라인드 비교(Q29–Q33, Q47–Q49)**: 12개 영역 목적별 가중 평가, 접근성 필수 하한선, 8개 역할 독립 비평, 자동 개선 루프(퇴보 시 자동 복원)를 제공합니다.
- **Triple-Graph SSOT & Figma Flow 연동(Q9, Q28, Q51–Q56)**: Project / Knowledge / Design System 3개 그래프에서 변경 영향 분석, 문서·코드 불일치 검출, 권한 기반 Figma Flow 1.5.1 동기화 및 충돌 병합을 지원합니다.
- **로컬 Studio 워크벤치(Q23–Q24)**: Claude와 Codex가 공유하는 로컬 웹 Studio에서 자연어 편집과 직접 속성 편집 결과를 실시간 확인합니다.
- **자가개선 루프 & 승인 거버넌스(Q57–Q67)**: 반복 결함·기능 후보를 탐지하고 Q62 승인 보고서(승인/추가 개선/보류/거절/토론)와 Q66 장기 지표를 관리합니다.

## 포함된 구성요소

- `.claude-plugin/plugin.json` / `.claude-plugin/marketplace.json`: Claude Code 플러그인 및 로컬 마켓플레이스 매니페스트
- `.mcp.json`: `design-system-studio` 공용 stdio MCP 서버 연결 설정 (`${CLAUDE_PLUGIN_ROOT}/runtime/mcp-server.mjs`)
- `skills/`: 5개 전문 스킬
  - `design-system-studio`: 전체 오케스트레이션 진입 스킬
  - `ds-create`: 신규 디자인 시스템 생성·비교·조합·감성 피드백
  - `ds-audit`: 기존 코드 추출·위반 감사·품질 평가·마이그레이션
  - `ds-graph`: Graph SSOT 질의·영향 분석·일관성 점검·Figma Flow 동기화
  - `ds-improve`: 자가개선 스캔·승인 보고서 검토·결정·장기 지표 추적

## 빠른 설치

자세한 설치·검증 절차는 [INSTALL_CLAUDE.ko.md](./INSTALL_CLAUDE.ko.md)를 참고하세요.

```bash
# 배포 압축 해제 디렉터리에서 바로 로드 (--plugin-dir)
claude --plugin-dir ./design-system-studio-claude
```

## 권한 및 개인정보 경계

- **Figma 동기화**: 기본값은 전면 차단(deny-all)이며, 허용된 `fileKey`와 작업 종류를 명시적으로 부여한 경우에만 읽기·쓰기·실시간 동기화가 동작합니다.
- **취향 및 지식 격리**: 개인(`personal`), 조직(`organization`), 프로젝트(`project`) 취향과 공개/개인/사내 비공개(`private`) 벤치마크 지식은 물리적으로 분리됩니다.
- **자가개선 경계**: 플러그인 자가개선(Scope A)과 외부 프로젝트 디자인 시스템 자가개선(Scope B)은 분리되어 있으며, 외부 프로젝트는 명시적 Opt-In 없이 스캔하지 않습니다. 원본 대화나 사내 비공개 자료는 외부로 전송하지 않습니다.

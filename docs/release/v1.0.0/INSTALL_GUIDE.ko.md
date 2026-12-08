# Design System Studio v1.0.0 설치 및 운영 가이드

> 릴리스 일자: `2026-12-06` · 번들 지식 버전: `v1.0.0` · 외부 런타임 npm 의존성: `0`

이 문서는 **Claude Code**와 **Codex** 환경에 Design System Studio 배포 아카이브(`.zip`)를 설치하고, MCP 서버·CLI·로컬 Studio 워크벤치를 안전하게 운영하는 방법을 안내합니다.

---

## 1. 배포 아카이브 및 무결성(SHA-256) 확인

| 대상 호스트 | 아카이브 파일 | 크기 (bytes) | 포함 파일 수 | SHA-256 |
| --- | --- | ---: | ---: | --- |
| Claude Code | `design-system-studio-claude-v1.0.0.zip` | 1,106,002 | 22 | `86f25edb305083fa3c6f3855237f488c420774cae019dfedb54ac05150e95834` |
| Codex | `design-system-studio-codex-v1.0.0.zip` | 1,110,203 | 22 | `db447557050684624d0b7112c82a7c4dbf0c5b9e48942a241f919771fce7aa5a` |

압축 해제 전 체크섬을 검증하세요:

```bash
shasum -a 256 -c CHECKSUMS.sha256
```

### 사전 요구사항
- **Node.js 20 이상** (`node -v`로 확인)
- Claude Code CLI 또는 Codex CLI 최신 버전
- 별도의 `npm install`이나 빌드 단계는 필요하지 않습니다(`runtime/mcp-server.mjs`, `runtime/cli.mjs`, `runtime/studio-server.mjs`, `runtime/knowledge/v1.0.0/*` 포함).
- **(선택) `npm publish` 실행 시**: Opt-in `npm publish`의 TypeScript 검증(`tsc`)을 사용하려면 호스트/워크스페이스 툴체인에 `typescript`가 설치되어 있어야 합니다(의존성 0 독립 플러그인 아카이브 단독 실행 시 `tsc`를 해석할 수 없으면 fail-closed로 배포가 차단됩니다).

---

## 2. Claude Code 설치 방법

### 압축 해제 및 검증
```bash
unzip design-system-studio-claude-v1.0.0.zip -d ./design-system-studio-claude
claude plugin validate --strict --json ./design-system-studio-claude
```

### 방법 A: `--plugin-dir`로 즉시 로드 (프로젝트 단위 실행 권장)
```bash
claude --plugin-dir ./design-system-studio-claude
```

### 방법 B: 로컬 마켓플레이스로 영구 설치
```bash
claude plugin marketplace add ./design-system-studio-claude
claude plugin install design-system-studio@design-system-studio-local
```

---

## 3. Codex 설치 방법

### 압축 해제 및 로컬 마켓플레이스 등록
```bash
unzip design-system-studio-codex-v1.0.0.zip -d ./design-system-studio-codex
codex plugin marketplace add ./design-system-studio-codex
codex plugin list
codex plugin add design-system-studio@design-system-studio-local
```

### Codex MCP 필수 환경 변수 (`DSS_WORKSPACE`)
Codex가 플러그인 루트에서 `.mcp.json`을 실행할 때 `DSS_WORKSPACE`는 **필수(Required)** 입니다. 미설정 시 플러그인 디렉터리 보호를 위해 임시 격리 샌드박스로 폴백되며 프로젝트 경로 접근이 거부됩니다.
```json
{
  "mcpServers": {
    "design-system-studio": {
      "command": "node",
      "args": ["./runtime/mcp-server.mjs"],
      "env": {
        "DSS_WORKSPACE": "/abs/path/to/your-project"
      }
    }
  }
}
```

### 비대화형 Codex CLI (`codex exec`) 자동화 참고
비대화형 `codex exec`에서는 대화형 승인 프롬프트가 없으므로 MCP 도구 호출을 허용하려면 `--sandbox workspace-write`를 유지한 채 `--approve-for-me`를 함께 지정하세요(샌드박스는 절대 해제하지 마세요):
```bash
codex exec --sandbox workspace-write --approve-for-me "디자인 시스템을 생성해줘"
```

---

## 4. MCP · CLI · 로컬 Studio 워크벤치 사용

Claude와 Codex 모두 동일한 공용 MCP 서버(`runtime/mcp-server.mjs`), CLI(`runtime/cli.mjs`), 로컬 Studio(`runtime/studio-server.mjs`)를 사용합니다.

### 로컬 Studio 실행 및 운영자 시크릿 (`DSS_STUDIO_OPERATOR_SECRET`)
- **대화형 MCP 도구**: 에이전트에게 "로컬 Studio 워크벤치를 열어줘"라고 요청하면 `dss_studio_start`가 `http://127.0.0.1:<port>`를 반환합니다 (보안상 `operatorSecret` 값은 MCP 응답·HTML·`/api/state`에 절대 노출되지 않습니다).
- **CLI 직접 실행 (고권한 승인·배포 게이트용 Out-of-Band 시크릿 지정)**:
```bash
DSS_STUDIO_OPERATOR_SECRET="replace-with-your-local-secret" \
node ./design-system-studio-codex/runtime/cli.mjs studio --port 4173 --workspace .
```
- 승인 토큰 발급(`/api/approvals/issue-token`), npm 배포 토큰 발급·실행(`/api/npm/issue-publish-token`, `/api/npm/publish`), Scope B 외부 Opt-In(`/api/self-improvement/external-opt-in`) 호출 시 `DSS_STUDIO_OPERATOR_SECRET` 값을 `X-DSS-Operator-Secret` 헤더로 전달해야 합니다.

### 주요 CLI 명령 예시
```bash
# 3가지 디자인 방향 프로토타입 제안
node ./design-system-studio-codex/runtime/cli.mjs directions --prompt "일본 20대 여성 대상 뷰티 커머스" --locale ja-JP

# 전체 디자인 시스템 번들 생성 (토큰, React TSX, 문서 사이트, Figma 자산, 예제)
node ./design-system-studio-codex/runtime/cli.mjs generate --prompt "B2B SaaS 대시보드" --scale adaptive --out-dir ./design-system

# 기존 프로젝트 위반 감사 및 Graph SSOT 일관성 검증
node ./design-system-studio-codex/runtime/cli.mjs audit --project-dir ./src --spec ./design-system/spec/design-system.spec.json
node ./design-system-studio-codex/runtime/cli.mjs graph consistency
```

---

## 5. Figma Flow Opt-In 권한 및 개인정보 경계

1. **Figma Flow 기본 전면 차단(Deny-All)**: `readEnabled`, `writeEnabled`, `liveSyncEnabled`는 모두 기본 `false`입니다. 허용된 `fileKey`와 명시적 권한 승인이 없으면 어떠한 읽기·쓰기·실시간 동기화도 실행되지 않으며 `PermissionDeniedError`를 반환합니다.
2. **비공개 자료 및 취향 격리**: 개인(`personal`), 조직(`organization`), 프로젝트(`project`) 취향과 사내 비공개(`private`) 벤치마크는 물리적으로 분리되며 공용 배포 아카이브에 포함되지 않습니다.
3. **라이선스 경계 준수(Q44)**: Toss TDS, LINE Design System 등 재배포 불가 대상은 `runtime/knowledge/v1.0.0/licenses.json`에 참조 메타데이터(`redistributionAllowed: false`)만 기록하며, 원본 코드·토큰·아이콘·이미지는 일절 포함하지 않습니다.
4. **자가개선 거버넌스(Q61–Q67)**: 외부 프로젝트 디자인 시스템 자가개선(Scope B)은 해당 프로젝트에서 명시적 Opt-In을 켜기 전까지 실행되지 않으며, 주요 변경·배포·권한 규칙 변경은 반드시 사용자의 Q62 승인 보고서 결정을 거칩니다.

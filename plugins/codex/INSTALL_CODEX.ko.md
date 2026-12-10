# Codex용 Design System Studio 설치 및 사용 가이드

이 문서는 **Design System Studio** 플러그인을 Codex에 설치하고 MCP 서버, 스킬, CLI, 로컬 Studio 워크벤치를 사용하는 절차를 설명합니다.

## 사전 요구사항

- **Node.js 20 이상** (`node -v`로 확인)
- **Codex CLI** 최신 버전 (`codex --version`으로 확인)
- 릴리스 아카이브(`design-system-studio-codex-v<버전>.zip` 또는 tar.gz) 압축 해제 디렉터리 또는 빌드된 플러그인 디렉터리

> 배포 패키지에는 `runtime/mcp-server.mjs`, `runtime/cli.mjs`, `runtime/studio-server.mjs`, `runtime/knowledge/v1.0.0/`가 번들되어 있어 별도 패키지 설치 없이 즉시 실행할 수 있습니다.

---

## 설치 절차

### 1. 로컬 마켓플레이스 등록

압축을 푼 플러그인 폴더(내부에 `.agents/plugins/marketplace.json` 포함)를 Codex 마켓플레이스로 추가합니다.

```bash
codex plugin marketplace add ./path/to/design-system-studio-codex
```

### 2. 플러그인 설치 및 확인

```bash
# 플러그인 설치
codex plugin add design-system-studio@design-system-studio-local

# 설치 목록 확인
codex plugin list
```

---

## MCP 서버 · CLI · 로컬 Studio 사용 안내

### MCP 서버 자동 연결

`.codex-plugin/plugin.json`의 `"mcpServers": "./.mcp.json"` 설정을 통해 Codex가 `./runtime/mcp-server.mjs`를 stdio JSON-RPC 2.0 MCP 서버로 실행합니다.

> **중요 (필수 설정 — `DSS_WORKSPACE`)**: Codex가 플러그인 설치 루트에서 `.mcp.json`을 실행할 때 `DSS_WORKSPACE`가 설정되지 않으면 플러그인 디렉터리 오염을 방지하기 위해 프로세스별 임시 격리 샌드박스로 폴백되며, 프로젝트 외부 경로 접근이 거부됩니다. 대상 프로젝트에서 MCP 도구를 사용하려면 **`DSS_WORKSPACE`를 필수로 지정**하세요.

`.mcp.json` (또는 Codex MCP 서버 설정)에 아래와 같이 `"env"` 블록을 추가하여 프로젝트 절대 경로를 지정합니다:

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

환경 변수 안내:
- `DSS_WORKSPACE` (**필수(Required)**, 플러그인 루트에서 Codex MCP 실행 시): 대상 프로젝트 루트 절대 경로 (미지정 시 임시 샌드박스로 폴백되며 외부 경로 거부; CLI 사용 시 `--workspace <dir>`로도 지정 가능)
- `DSS_KNOWLEDGE_DIR` (선택): 벤치마크 지식 디렉터리 경로 (기본값: 번들 내 `./knowledge/v1.0.0`)
- `DSS_STATE_DIR` (선택): 로컬 상태·이력·자가개선 저장 경로 (기본값: `<workspace>/.dss`)
- `DSS_STUDIO_OPERATOR_SECRET` (권장 · 고권한 Studio API 사용 시): 승인 토큰 발급·npm 배포·외부 Opt-In 엔드포인트 보호용 Out-of-Band 운영자 시크릿 (`X-DSS-Operator-Secret` 헤더로 검증되며 MCP 응답·HTML·`/api/state`에는 절대 노출되지 않습니다)

### 비대화형 Codex CLI (`codex exec`) 자동화 참고
비대화형 `codex exec` 실행에서는 대화형 승인 프롬프트가 없으므로 MCP 도구 호출을 허용하려면 샌드박스(`--sandbox workspace-write`)를 유지한 채 `--approve-for-me`를 함께 지정하세요(샌드박스는 절대 해제하지 마세요):
```bash
codex exec --sandbox workspace-write --approve-for-me "디자인 시스템을 생성해줘"
```

### 제공되는 50개 MCP 도구

- **입력·조사·참조**: `dss_classify_and_interview`, `dss_research`, `dss_research_domain`, `dss_ingest_references`
- **방향·조합·피드백·생성**: `dss_propose_directions`, `dss_remix_directions`, `dss_apply_feedback`, `dss_generate_system`
- **Anti-Slop·DESIGN.md·대비·트리아지·npm**: `dss_anti_slop_audit`, `dss_anti_slop_fix`, `dss_design_md`, `dss_solve_contrast`, `dss_triage_ecosystem`, `dss_npm_publish`
- **추출·감사·마이그레이션**: `dss_adopt_existing_design`, `dss_extract_codebase`, `dss_audit_project`, `dss_generate_migration`
- **SSOT·이력·상속·취향**: `dss_edit_ssot`, `dss_history_rollback`, `dss_inherit`, `dss_preferences`
- **품질·획일성·유사도·비교·근거**: `dss_evaluate_design`, `dss_check_cliches`, `dss_check_similarity`, `dss_auto_improve_design`, `dss_blind_compare`, `dss_record_decision`
- **벤치마크**: `dss_benchmark_query`, `dss_benchmark_compare`, `dss_benchmark_register`
- **Graph SSOT·변경 감지**: `dss_graph_status`, `dss_graph_impact`, `dss_graph_query`, `dss_graph_consistency`, `dss_watch_status`
- **Figma·AI 소비·확장**: `dss_figma_sync`, `dss_figma_resolve_conflict`, `dss_ai_consume`, `dss_extensions`
- **자가개선·지표·거버넌스**: `dss_improve_scan`, `dss_improve_report`, `dss_improve_decide`, `dss_improve_schedule`, `dss_improve_worktree_experiment`, `dss_cohort_eval`, `dss_governance_audit`, `dss_metrics_trend`
- **로컬 Studio**: `dss_studio_start`, `dss_studio_status`

### CLI 직접 실행 예시

로컬 실행 환경에서는 `runtime/cli.mjs`를 직접 호출할 수도 있습니다.

```bash
# 버전 및 도움말
node ./path/to/design-system-studio-codex/runtime/cli.mjs version
node ./path/to/design-system-studio-codex/runtime/cli.mjs help

# 3방향 프로토타입 생성
node ./path/to/design-system-studio-codex/runtime/cli.mjs directions \
  --prompt "한국 모바일 핀테크 송금 앱 디자인 시스템" \
  --locale ko-KR \
  --out-dir ./preview

# 전체 디자인 시스템 번들 생성
node ./path/to/design-system-studio-codex/runtime/cli.mjs generate \
  --prompt "B2B SaaS 분석 대시보드 디자인 시스템" \
  --scale adaptive \
  --locale ko-KR \
  --out-dir ./design-system

# 기존 프로젝트 추출 및 위반 감사
node ./path/to/design-system-studio-codex/runtime/cli.mjs extract --project-dir ./src --out ./draft.spec.json
node ./path/to/design-system-studio-codex/runtime/cli.mjs audit --project-dir ./src --spec ./design-system/spec/design-system.spec.json

# Graph SSOT 점검 및 벤치마크 비교
node ./path/to/design-system-studio-codex/runtime/cli.mjs graph consistency
node ./path/to/design-system-studio-codex/runtime/cli.mjs benchmark compare --component Button

# 로컬 Studio 워크벤치 실행 (고권한 승인·배포 게이트용 운영자 시크릿 Out-of-Band 지정 예시)
DSS_STUDIO_OPERATOR_SECRET="replace-with-your-local-secret" \
node ./path/to/design-system-studio-codex/runtime/cli.mjs studio --port 4173 --workspace .
```

> **운영자 시크릿 (`DSS_STUDIO_OPERATOR_SECRET`)**: 로컬 Studio의 고권한 인간 승인 게이트(`/api/approvals/issue-token`, `/api/npm/issue-publish-token`, `/api/npm/publish`, `/api/self-improvement/external-opt-in`)는 브라우저 세션 쿠키·논스와 함께 `X-DSS-Operator-Secret` 헤더를 요구합니다. 시크릿 값은 보안상 `dss_studio_start` 응답이나 HTML·`/api/state`에 노출되지 않으므로, 실행 전 `DSS_STUDIO_OPERATOR_SECRET`을 환경 변수로 지정해 Out-of-Band로 관리하세요.

---

## 권한 및 개인정보 경계 안내

1. **Figma Flow 최소 권한 원칙**: `dss_figma_sync`는 기본 정책이 전면 차단(deny-all)입니다. 허용된 파일 키(`allowedFileKeys`)와 읽기·쓰기·실시간 동기화 권한을 명시적으로 전달하지 않으면 즉시 `PermissionDeniedError`로 차단됩니다.
2. **취향 및 비공개 지식 보호**: 개인(`personal`), 조직(`organization`), 프로젝트(`project`) 취향과 `private` 벤치마크 지식은 격리 저장되며 공용 지식 배포나 외부 전송에서 제외됩니다.
3. **자가개선 승인 및 범위 분리(Q61–Q67)**:
   - 분석·격리 실험·검증·승인 보고서 작성은 자율 수행되며, 주요 변경·공개 API 변경·데이터 마이그레이션·배포·권한 규칙 변경은 반드시 사용자의 Q62 보고서 승인을 요구합니다.
   - 외부 프로젝트의 디자인 시스템 자가개선(Scope B)은 별도의 데이터 디렉터리와 권한을 명시한 Opt-In 설정이 있을 때만 동작합니다.

---

## 제거 방법

> 제거하기 전에 `.dss/generated/`를 확인하세요. 출력 폴더를 따로 지정하지 않았다면 만든 디자인 시스템이 여기에 있습니다. `.dss`를 지우면 함께 지워집니다.

```bash
codex plugin remove design-system-studio@design-system-studio-local
codex plugin marketplace remove design-system-studio-local
rm -rf ~/.codex/plugins/cache/design-system-studio-local
```

그다음 압축을 푼 폴더를 지우세요. 데이터까지 지우려면 각 프로젝트의 `.dss` 폴더를 지우세요. 확인 방법과 문제 해결은 [제거 안내](https://jonsoku-dev.github.io/design-system-studio/ko/getting-started/uninstall)에 있습니다.

# Claude Code용 Design System Studio 설치 및 사용 가이드

이 문서는 **Design System Studio** 플러그인을 Claude Code에 설치하고 MCP 도구, 스킬, 로컬 Studio 워크벤치를 사용하는 방법을 안내합니다.

## 사전 요구사항

- **Node.js 20 이상** (`node -v`로 확인)
- **Claude Code CLI** 최신 버전 (`claude --version`으로 확인)
- 릴리스 아카이브(`design-system-studio-claude-v<버전>.zip` 또는 tar.gz) 압축 해제 디렉터리 또는 빌드된 플러그인 디렉터리

> 릴리스 번들에는 `runtime/mcp-server.mjs`, `runtime/cli.mjs`, `runtime/studio-server.mjs`, `runtime/knowledge/v1.0.0/`가 함께 포함되어 있어 별도의 `npm install` 없이 즉시 실행됩니다.

---

## 설치 방법

### 방법 1: `--plugin-dir`로 즉시 실행 (권장 · 프로젝트 단위 테스트)

압축을 푼 플러그인 폴더 경로를 지정해 Claude Code를 실행합니다.

```bash
claude --plugin-dir ./path/to/design-system-studio-claude
```

### 방법 2: 로컬 마켓플레이스로 등록하여 설치

플러그인 디렉터리 내부의 `.claude-plugin/marketplace.json`을 로컬 마켓플레이스로 등록해 영구 설치할 수 있습니다.

```bash
# 1. 로컬 마켓플레이스 추가
claude plugin marketplace add ./path/to/design-system-studio-claude

# 2. 플러그인 설치
claude plugin install design-system-studio@design-system-studio-local

# 3. 설치 및 매니페스트 검증
claude plugin validate --strict ./path/to/design-system-studio-claude
```

---

## MCP 서버 및 주요 도구 안내

플러그인의 `.mcp.json`은 Claude Code가 `${CLAUDE_PLUGIN_ROOT}/runtime/mcp-server.mjs`를 stdio MCP 서버로 자동 기동하도록 설정합니다. 필요 시 환경 변수로 작업공간과 지식 경로를 지정할 수 있습니다.

- `DSS_WORKSPACE`: 작업 프로젝트 루트 경로 (미지정 시 현재 작업 디렉터리 기준 탐색)
- `DSS_KNOWLEDGE_DIR`: 버전별 벤치마크 지식 디렉터리 (미지정 시 번들 내 `./knowledge/v1.0.0` 자동 사용)
- `DSS_STATE_DIR`: 로컬 상태·이력·자가개선 데이터 저장 경로 (기본값: `<workspace>/.dss`)
- `DSS_STUDIO_OPERATOR_SECRET`: 로컬 Studio의 권한 승인·npm 배포 토큰 발급·외부 Opt-In 엔드포인트 보호용 Out-of-Band 운영자 시크릿 (미지정 시 프로세스마다 무작위 시크릿을 생성하며, MCP 응답·HTML·`/api/state`에는 절대 노출되지 않습니다)

### 제공되는 50개 MCP 도구 요약

| 영역 | 주요 MCP 도구 |
|---|---|
| 입력 분류 · 조사 · 참조 | `dss_classify_and_interview`, `dss_research`, `dss_research_domain`, `dss_ingest_references` |
| 방향 제안 · 조합 · 생성 | `dss_propose_directions`, `dss_remix_directions`, `dss_apply_feedback`, `dss_generate_system` |
| Anti-Slop · DESIGN.md · 대비 · 트리아지 · npm | `dss_anti_slop_audit`, `dss_anti_slop_fix`, `dss_design_md`, `dss_solve_contrast`, `dss_triage_ecosystem`, `dss_npm_publish` |
| 코드 추출 · 감사 · 마이그레이션 | `dss_adopt_existing_design`, `dss_extract_codebase`, `dss_audit_project`, `dss_generate_migration` |
| SSOT 편집 · 이력 · 상속 · 취향 | `dss_edit_ssot`, `dss_history_rollback`, `dss_inherit`, `dss_preferences` |
| 품질 평가 · 획일성 · 비교 · 근거 | `dss_evaluate_design`, `dss_check_cliches`, `dss_check_similarity`, `dss_auto_improve_design`, `dss_blind_compare`, `dss_record_decision` |
| 벤치마크 지식 | `dss_benchmark_query`, `dss_benchmark_compare`, `dss_benchmark_register` |
| Graph SSOT · 변경 감지 | `dss_graph_status`, `dss_graph_impact`, `dss_graph_query`, `dss_graph_consistency`, `dss_watch_status` |
| Figma Flow · AI 소비 · 확장 | `dss_figma_sync`, `dss_figma_resolve_conflict`, `dss_ai_consume`, `dss_extensions` |
| 자가개선 · 지표 · 거버넌스 | `dss_improve_scan`, `dss_improve_report`, `dss_improve_decide`, `dss_improve_schedule`, `dss_improve_worktree_experiment`, `dss_cohort_eval`, `dss_governance_audit`, `dss_metrics_trend` |
| 로컬 Studio | `dss_studio_start`, `dss_studio_status` |

### 제공되는 MCP 리소스

- `dss://knowledge/v1.0.0/catalog`: 벤치마크 지식 카탈로그 (출처·패턴·안티패턴)
- `dss://knowledge/v1.0.0/licenses`: 벤치마크 라이브러리 SPDX 라이선스 및 재배포 규칙
- `dss://graph/summary`: Triple-Graph SSOT 요약 및 검증 상태 통계

---

## 로컬 Studio 실행 방법

### Claude 대화에서 실행
자연어로 "로컬 Studio를 열어줘"라고 요청하면 Claude가 `dss_studio_start` 도구를 호출해 `http://127.0.0.1:<port>` 주소를 반환합니다.

### CLI로 직접 실행
```bash
DSS_STUDIO_OPERATOR_SECRET="replace-with-your-local-secret" \
node ./path/to/design-system-studio-claude/runtime/cli.mjs studio --port 4173 --workspace .
```

> **운영자 시크릿 (`DSS_STUDIO_OPERATOR_SECRET`)**: 승인 토큰 발급(`/api/approvals/issue-token`), npm 배포 토큰 발급·실행(`/api/npm/issue-publish-token`, `/api/npm/publish`), Scope B 외부 프로젝트 Opt-In(`/api/self-improvement/external-opt-in`) 등 고권한 엔드포인트는 세션 쿠키·논스와 함께 `X-DSS-Operator-Secret` 헤더를 필수로 검증합니다. MCP 대화(`dss_studio_start`)로 Studio를 실행할 때도 시크릿 값은 반환되지 않으므로, 고권한 UI/API를 직접 호출하려면 실행 전 환경 변수 `DSS_STUDIO_OPERATOR_SECRET`을 Out-of-Band로 설정하세요.

Studio에서 컬러·Radius·Spacing·모션 등을 직접 수정하면 Claude 대화와 동일한 SSOT에 반영되며, `dss_history_rollback`으로 언제든 이전 리비전으로 되돌릴 수 있습니다.

---

## 권한 및 개인정보 경계 안내

1. **Figma Flow 쓰기·동기화 보호**: `dss_figma_sync`는 기본적으로 모든 파일과 작업을 차단합니다. 사용자가 `allowedFileKeys`와 `readEnabled`/`writeEnabled`/`liveSyncEnabled` 정책을 명시적으로 승인해야만 동작합니다.
2. **취향·지식 범위 격리**: 개인 취향(`personal`), 조직 원칙(`organization`), 프로젝트 결정(`project`) 및 비공개 벤치마크(`private`)는 서로 섞이지 않으며, 사내 비공개 자료는 공용 배포물이나 외부 전송 대상에서 제외됩니다.
3. **자가개선 승인 경계(Q61–Q67)**:
   - 문제 탐색, 가설 수립, 격리 검증, 보고서 생성은 자율 수행되지만, 주요 기능 추가·공개 API 변경·데이터 마이그레이션·배포·권한 규칙 변경은 반드시 사용자의 Q62 승인 보고서 결정을 거칩니다.
   - 외부 프로젝트의 디자인 시스템 자가개선(Scope B)은 해당 프로젝트에서 명시적으로 활성화(Opt-In)하기 전까지 실행되지 않습니다.

---

## 제거 방법

> 제거하기 전에 `.dss/generated/`를 확인하세요. 출력 폴더를 따로 지정하지 않았다면 만든 디자인 시스템이 여기에 있습니다. `.dss`를 지우면 함께 지워집니다.

```bash
claude plugin uninstall design-system-studio@design-system-studio-local
claude plugin marketplace remove design-system-studio-local
rm -rf ~/.claude/plugins/cache/design-system-studio-local
```

`--scope project`로 설치했다면 그 프로젝트에서 첫 번째 명령에 `--scope project`를 붙이세요. `--plugin-dir`로만 썼다면 설치된 것이 없으므로 이 명령은 필요 없습니다.

그다음 압축을 푼 폴더를 지우세요. 데이터까지 지우려면 각 프로젝트의 `.dss` 폴더를 지우세요. 확인 방법과 문제 해결은 [제거 안내](https://jonsoku-dev.github.io/design-system-studio/ko/getting-started/uninstall)에 있습니다.

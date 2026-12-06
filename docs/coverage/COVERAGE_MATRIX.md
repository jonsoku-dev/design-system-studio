# Design System Studio — Coverage Matrix (Graph SSOT)

This document maps the immutable interview baseline (`docs/interview/*`: U0–U5, P01–P06, Q01–Q67) to implemented code, documentation, tests, verification evidence, and explicit remaining gaps.

Human-written notes outside `<!-- dss:auto:start:... -->` blocks are preserved verbatim by `pnpm run graph:sync`.

## Summary

<!-- dss:auto:start:summary -->
| Metric | Value |
| --- | --- |
| Interview Baseline Date | 2026-12-06 |
| Interview SHA-256 Integrity | `verified` (6 files matched, 0 drift) |
| User Directives (U0-U5) | 6 verified |
| Policy Rules (P01-P06) | 6 tracked |
| Decisions (Q01-Q67) | 67 total (`8` verified, `5` partial, `54` planned) |
| Workspace Packages | 8 |
| Project Graph Nodes / Edges | 117 nodes / 626 edges |
<!-- dss:auto:end:summary -->

## User Directives (U0–U5)

<!-- dss:auto:start:user-directives -->
| ID | Directive | Status | Source | Graph URN | Verification | Notes / Gaps |
| --- | --- | --- | --- | --- | --- | --- |
| U0 | 최초 요청 | `verified` | `docs/interview/users.md#u0` | `urn:dss:project:UserDirective:U0@1` | `packages/core-graph/tests/interview-sync.test.ts` | Immutable user directive verified via SHA-256 baseline. |
| U1 | 1라운드 채택 | `verified` | `docs/interview/users.md#u1` | `urn:dss:project:UserDirective:U1@1` | `packages/core-graph/tests/interview-sync.test.ts` | Immutable user directive verified via SHA-256 baseline. |
| U2 | 2라운드 채택 | `verified` | `docs/interview/users.md#u2` | `urn:dss:project:UserDirective:U2@1` | `packages/core-graph/tests/interview-sync.test.ts` | Immutable user directive verified via SHA-256 baseline. |
| U3 | 3라운드 채택과 Graph SSOT 요구 | `verified` | `docs/interview/users.md#u3` | `urn:dss:project:UserDirective:U3@1` | `packages/core-graph/tests/interview-sync.test.ts` | Immutable user directive verified via SHA-256 baseline. |
| U4 | 데이터 기반 자가개선 요구 | `verified` | `docs/interview/users.md#u4` | `urn:dss:project:UserDirective:U4@1` | `packages/core-graph/tests/interview-sync.test.ts` | Immutable user directive verified via SHA-256 baseline. |
| U5 | 4라운드 채택과 문서·모델 운영 조건 | `verified` | `docs/interview/users.md#u5` | `urn:dss:project:UserDirective:U5@1` | `packages/core-graph/tests/interview-sync.test.ts` | Immutable user directive verified via SHA-256 baseline. |
<!-- dss:auto:end:user-directives -->

## Policy Rules (P01–P06)

<!-- dss:auto:start:policy-rules -->
| ID | Policy | Status | Milestone | Linked Code | Linked Docs | Tests | Evidence | Explicit Gaps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P01 | 변경 추적 | `partial` | M1 / M4 / M6 | `packages/core-graph/src/graph-store.ts`, `packages/core-graph/src/change-detector.ts`, `packages/core-graph/src/impact-engine.ts`, `packages/core-graph/src/consistency-checker.ts`, `scripts/sync-project-graph.mjs` | `docs/interview/README.md#p01`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/change-and-impact.test.ts`, `packages/core-graph/tests/consistency-and-query.test.ts` | `graph/project-graph.json` | Core Graph SSOT & sync/check verified in M1; live Studio/Figma watchers planned in M4/M6. |
| P02 | 자가개선 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/README.md#p02` | - | - | Self-improvement loop, isolated experiment runner, and approval workflow planned in M5. |
| P03 | 인터뷰 기록 | `verified` | M1 | `packages/core-graph/src/interview-sync.ts`, `scripts/sync-project-graph.mjs` | `docs/interview/README.md#p03`, `docs/interview/graph.json` | `packages/core-graph/tests/interview-sync.test.ts` | `graph/project-graph.json` | None for M1 baseline immutability & SHA-256 verification. |
| P04 | Orca 오케스트레이션 | `partial` | M1 / M5 / M7 | `packages/core-graph/src/interview-sync.ts` | `docs/interview/README.md#p04` | `packages/core-graph/tests/interview-sync.test.ts` | `graph/project-graph.json` | Policy rule tracked in Graph SSOT; automated Orca runtime/model verification audit planned in M5/M7. |
| P05 | 개발 전담 | `partial` | M1 / M5 / M7 | `packages/core-graph/src/interview-sync.ts` | `docs/interview/README.md#p05` | `packages/core-graph/tests/interview-sync.test.ts` | `graph/project-graph.json` | Policy rule tracked in Graph SSOT; automated dev-runtime gate planned in M5/M7. |
| P06 | 다른 모델의 역할 | `partial` | M1 / M5 / M7 | `packages/core-graph/src/interview-sync.ts` | `docs/interview/README.md#p06` | `packages/core-graph/tests/interview-sync.test.ts` | `graph/project-graph.json` | Policy rule tracked in Graph SSOT; context-isolated independent review harness planned in M5/M7. |
<!-- dss:auto:end:policy-rules -->

## Adopted Decisions (Q01–Q67)

<!-- dss:auto:start:decisions -->
| ID | Round | Topic | Status | Milestone | Linked Code | Linked Docs | Tests | Evidence | Explicit Gaps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Q01 | R1 | 산출물 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-1.md#q01` | - | - | Planned for M3 (packages/design-intelligence). |
| Q02 | R1 | 주요 사용자 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-1.md#q02` | - | - | Planned for M3 (packages/design-intelligence). |
| Q03 | R1 | 유형과 조합 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-1.md#q03` | - | - | Planned for M3 (packages/design-intelligence). |
| Q04 | R1 | 시작점 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-1.md#q04` | - | - | Planned for M3 (packages/design-intelligence). |
| Q05 | R1 | AI의 주도권 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-1.md#q05` | - | - | Planned for M3 (packages/design-intelligence). |
| Q06 | R1 | 학습 범위 | `planned` | M2 | `packages/benchmark-pipeline/src/index.ts` | `docs/interview/round-1.md#q06` | - | - | Planned for M2 (packages/benchmark-pipeline). |
| Q07 | R1 | 독창성 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-1.md#q07` | - | - | Planned for M3 (packages/design-intelligence). |
| Q08 | R1 | 운영 수명주기 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-1.md#q08` | - | - | Planned for M5 (packages/self-improvement). |
| Q09 | R1 | 독립성과 연동 | `planned` | M4 | `packages/integrations/src/index.ts` | `docs/interview/round-1.md#q09` | - | - | Planned for M4 (packages/integrations). |
| Q10 | R1 | 완성도 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-1.md#q10` | - | - | Planned for M3 (packages/design-intelligence). |
| Q11 | R2 | 입력 구체성 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q11` | - | - | Planned for M3 (packages/design-intelligence). |
| Q12 | R2 | 인터뷰 방식 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q12` | - | - | Planned for M3 (packages/design-intelligence). |
| Q13 | R2 | 참조 자료 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q13` | - | - | Planned for M3 (packages/design-intelligence). |
| Q14 | R2 | 자동 조사 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q14` | - | - | Planned for M3 (packages/design-intelligence). |
| Q15 | R2 | 방향 비교 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q15` | - | - | Planned for M3 (packages/design-intelligence). |
| Q16 | R2 | 후보 조합 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q16` | - | - | Planned for M3 (packages/design-intelligence). |
| Q17 | R2 | 감성 피드백 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q17` | - | - | Planned for M3 (packages/design-intelligence). |
| Q18 | R2 | 취향 관리 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q18` | - | - | Planned for M3 (packages/design-intelligence). |
| Q19 | R2 | 컴포넌트 구성 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q19` | - | - | Planned for M3 (packages/design-intelligence). |
| Q20 | R2 | 규모 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q20` | - | - | Planned for M3 (packages/design-intelligence). |
| Q21 | R2 | 브랜드 생성 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-2.md#q21` | - | - | Planned for M3 (packages/design-intelligence). |
| Q22 | R2 | 문서 사이트 | `planned` | M6 | `packages/studio-app/src/index.ts` | `docs/interview/round-2.md#q22` | - | - | Planned for M6 (packages/studio-app). |
| Q23 | R2 | 로컬 Studio | `planned` | M6 | `packages/studio-app/src/index.ts` | `docs/interview/round-2.md#q23` | - | - | Planned for M6 (packages/studio-app). |
| Q24 | R2 | 직접 편집 | `planned` | M6 | `packages/studio-app/src/index.ts` | `docs/interview/round-2.md#q24` | - | - | Planned for M6 (packages/studio-app). |
| Q25 | R2 | 공유와 상속 | `verified` | M1 | `packages/core-graph/src/inheritance.ts` | `docs/interview/round-2.md#q25`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/ssot-inheritance-failure.test.ts` | `graph/project-graph.json` | Core inheritance/pinning/selective-update engine verified in M1; Studio UI integration planned in M6. |
| Q26 | R2 | AI의 사용 흐름 | `planned` | M4 | `packages/integrations/src/index.ts` | `docs/interview/round-2.md#q26` | - | - | Planned for M4 (packages/integrations). |
| Q27 | R2 | 누락된 요소 | `planned` | M4 | `packages/integrations/src/index.ts` | `docs/interview/round-2.md#q27` | - | - | Planned for M4 (packages/integrations). |
| Q28 | R2 | 디자인 원본 | `verified` | M1 | `packages/core-graph/src/ssot-merge.ts` | `docs/interview/round-2.md#q28`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/ssot-inheritance-failure.test.ts` | `graph/project-graph.json` | SSOT merge & property ownership verified in M1; Figma Flow transport adapter planned in M4. |
| Q29 | R3 | 디자인 평가 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q29` | - | - | Planned for M3 (packages/design-intelligence). |
| Q30 | R3 | 우선순위 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q30` | - | - | Planned for M3 (packages/design-intelligence). |
| Q31 | R3 | 획일성 검토 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q31` | - | - | Planned for M3 (packages/design-intelligence). |
| Q32 | R3 | 결정 근거 | `partial` | M1 / M3 | `packages/core-graph/src/contracts.ts`, `packages/core-graph/src/query-engine.ts` | `docs/interview/round-3.md#q32`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/consistency-and-query.test.ts` | `graph/project-graph.json` | DecisionRationale contract and rationale queries implemented in M1; generator rationale authoring in M3. |
| Q33 | R3 | 유사도 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q33` | - | - | Planned for M3 (packages/design-intelligence). |
| Q34 | R3 | 스타일 확장 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q34` | - | - | Planned for M3 (packages/design-intelligence). |
| Q35 | R3 | 문화와 시장 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q35` | - | - | Planned for M3 (packages/design-intelligence). |
| Q36 | R3 | 타이포그래피 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q36` | - | - | Planned for M3 (packages/design-intelligence). |
| Q37 | R3 | 그래픽 자산 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q37` | - | - | Planned for M3 (packages/design-intelligence). |
| Q38 | R3 | 모션 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q38` | - | - | Planned for M3 (packages/design-intelligence). |
| Q39 | R3 | UX Writing | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q39` | - | - | Planned for M3 (packages/design-intelligence). |
| Q40 | R3 | 벤치마크 범위 | `planned` | M2 | `packages/benchmark-pipeline/src/index.ts` | `docs/interview/round-3.md#q40` | - | - | Planned for M2 (packages/benchmark-pipeline). |
| Q41 | R3 | 소스 분석 | `planned` | M2 | `packages/benchmark-pipeline/src/index.ts` | `docs/interview/round-3.md#q41` | - | - | Planned for M2 (packages/benchmark-pipeline). |
| Q42 | R3 | 교차 비교 | `planned` | M2 | `packages/benchmark-pipeline/src/index.ts` | `docs/interview/round-3.md#q42` | - | - | Planned for M2 (packages/benchmark-pipeline). |
| Q43 | R3 | 지식 구조 | `partial` | M1 / M2 | `packages/core-graph/src/contracts.ts`, `packages/core-graph/src/graph-store.ts` | `docs/interview/round-3.md#q43`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/contracts-and-store.test.ts` | `graph/project-graph.json` | KnowledgeGraph store & KnowledgeCatalog contracts ready in M1; benchmark population in M2. |
| Q44 | R3 | 원본 분리 | `planned` | M2 | `packages/benchmark-pipeline/src/index.ts` | `docs/interview/round-3.md#q44` | - | - | Planned for M2 (packages/benchmark-pipeline). |
| Q45 | R3 | 사용자 정의 학습 | `planned` | M2 | `packages/benchmark-pipeline/src/index.ts` | `docs/interview/round-3.md#q45` | - | - | Planned for M2 (packages/benchmark-pipeline). |
| Q46 | R3 | 지식 갱신 | `partial` | M1 / M2 | `packages/core-graph/src/inheritance.ts`, `packages/core-graph/src/change-detector.ts` | `docs/interview/round-3.md#q46`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/ssot-inheritance-failure.test.ts`, `packages/core-graph/tests/change-and-impact.test.ts` | `graph/project-graph.json` | Version pinning and external library change detection verified in M1; benchmark repo diffing in M2. |
| Q47 | R3 | 평가 독립성 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q47` | - | - | Planned for M3 (packages/design-intelligence). |
| Q48 | R3 | 자동 디자인 개선 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q48` | - | - | Planned for M3 (packages/design-intelligence). |
| Q49 | R3 | 블라인드 비교 | `planned` | M3 | `packages/design-intelligence/src/index.ts` | `docs/interview/round-3.md#q49` | - | - | Planned for M3 (packages/design-intelligence). |
| Q50 | R3 | 실패에서 학습 | `partial` | M1 / M3 / M5 | `packages/core-graph/src/failure-store.ts` | `docs/interview/round-3.md#q50`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/ssot-inheritance-failure.test.ts` | `graph/project-graph.json` | Personal-preference vs general-defect separation implemented in M1; design critique loop hook in M3/M5. |
| Q51 | R4 | 세 가지 그래프 | `verified` | M1 | `packages/core-graph/src/contracts.ts`, `packages/core-graph/src/graph-store.ts` | `docs/interview/round-4.md#q51`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/contracts-and-store.test.ts` | `graph/project-graph.json` | None for M1 triple-graph URN & cross-link foundation. |
| Q52 | R4 | 추적 단위 | `verified` | M1 | `packages/core-graph/src/contracts.ts`, `packages/core-graph/src/graph-store.ts`, `scripts/sync-project-graph.mjs` | `docs/interview/round-4.md#q52`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/contracts-and-store.test.ts` | `graph/project-graph.json` | All 26 entity kinds & 12 edge relations modeled; deeper AST symbol extraction planned for later milestones. |
| Q53 | R4 | 변경 감지 | `verified` | M1 | `packages/core-graph/src/change-detector.ts` | `docs/interview/round-4.md#q53`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/change-and-impact.test.ts` | `graph/project-graph.json` | Multi-channel change tracking & offline snapshot reconciliation verified in M1; live watchers in M4/M6. |
| Q54 | R4 | 영향 전파 | `verified` | M1 | `packages/core-graph/src/impact-engine.ts` | `docs/interview/round-4.md#q54`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/change-and-impact.test.ts` | `graph/project-graph.json` | Direct/indirect impact propagation, stale invalidation, and minimal retest computation verified in M1. |
| Q55 | R4 | 불일치 관리 | `verified` | M1 | `packages/core-graph/src/consistency-checker.ts`, `scripts/sync-project-graph.mjs` | `docs/interview/round-4.md#q55`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/consistency-and-query.test.ts` | `graph/project-graph.json` | Mismatch detection, release gate verdict, and guarded auto-block preservation verified in M1. |
| Q56 | R4 | 그래프 탐색 | `partial` | M1 / M6 | `packages/core-graph/src/query-engine.ts` | `docs/interview/round-4.md#q56`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/consistency-and-query.test.ts` | `graph/project-graph.json` | Graph Explorer summary backend & Korean/English NL queries verified in M1; visual Studio UI planned in M6. |
| Q57 | R4 | 개선 대상 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q57` | - | - | Planned for M5 (packages/self-improvement). |
| Q58 | R4 | 학습 데이터 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q58` | - | - | Planned for M5 (packages/self-improvement). |
| Q59 | R4 | 선제적 수정 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q59` | - | - | Planned for M5 (packages/self-improvement). |
| Q60 | R4 | 기능 발굴 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q60` | - | - | Planned for M5 (packages/self-improvement). |
| Q61 | R4 | 실행과 승인 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q61` | - | - | Planned for M5 (packages/self-improvement). |
| Q62 | R4 | 승인 보고서 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q62` | - | - | Planned for M5 (packages/self-improvement). |
| Q63 | R4 | 실행 조건 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q63` | - | - | Planned for M5 (packages/self-improvement). |
| Q64 | R4 | 검증 독립성 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q64` | - | - | Planned for M5 (packages/self-improvement). |
| Q65 | R4 | 실패 기록 | `verified` | M1 | `packages/core-graph/src/failure-store.ts` | `docs/interview/round-4.md#q65`, `docs/coverage/COVERAGE_MATRIX.md` | `packages/core-graph/tests/ssot-inheritance-failure.test.ts` | `graph/project-graph.json` | FailureRecord Graph SSOT linkage, similarity lookup, and retry re-evaluation verified in M1. |
| Q66 | R4 | 장기 평가 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q66` | - | - | Planned for M5 (packages/self-improvement). |
| Q67 | R4 | 적용 범위 | `planned` | M5 | `packages/self-improvement/src/index.ts` | `docs/interview/round-4.md#q67` | - | - | Planned for M5 (packages/self-improvement). |
<!-- dss:auto:end:decisions -->

## Workspace Packages

<!-- dss:auto:start:workspace-modules -->
| Package | Directory | Source Files | Test Files | Local Dependencies |
| --- | --- | --- | --- | --- |
| `@dss/benchmark-pipeline` | `packages/benchmark-pipeline` | 1 | 0 | `@dss/core-graph` |
| `@dss/core-graph` | `packages/core-graph` | 11 | 5 | none |
| `@dss/design-intelligence` | `packages/design-intelligence` | 1 | 0 | `@dss/core-graph` |
| `@dss/integrations` | `packages/integrations` | 1 | 0 | `@dss/core-graph` |
| `@dss/mcp-server` | `packages/mcp-server` | 1 | 0 | `@dss/benchmark-pipeline`, `@dss/core-graph`, `@dss/design-intelligence`, `@dss/integrations`, `@dss/self-improvement`, `@dss/studio-app` |
| `@dss/plugin-packager` | `packages/plugin-packager` | 1 | 0 | `@dss/core-graph`, `@dss/mcp-server`, `@dss/studio-app` |
| `@dss/self-improvement` | `packages/self-improvement` | 1 | 0 | `@dss/core-graph` |
| `@dss/studio-app` | `packages/studio-app` | 1 | 0 | `@dss/benchmark-pipeline`, `@dss/core-graph`, `@dss/design-intelligence`, `@dss/integrations`, `@dss/self-improvement` |
<!-- dss:auto:end:workspace-modules -->

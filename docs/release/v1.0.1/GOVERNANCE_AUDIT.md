# Runtime Governance & Model-Policy Audit Report (P04 / P05 / P06 / Q47 / Q64)

- **Verdict**: `PASS`
- **Audited At**: `2026-12-08T14:11:54.811Z`
- **Orca Run ID**: `run_0b7f8c9bc71d`
- **Coordinator**: Antigravity Orchestrator (Neon)
- **Worker Model Policy (P05)**: `antigravity/gemini-4-neon`
- **Independent Review Model Policy (P06)**: `claude/claude-opus-5-5`

## Policy Check Summary

| Policy | Status | Details |
| :--- | :--- | :--- |
| P04 Orca Orchestration | **PASS** | Coordinator "Antigravity Orchestrator (Neon)" verified with run run_0b7f8c9bc71d and 90 worker receipt(s). |
| P05 Worker Model Policy | **PASS** | All 52 non-review worker receipts used antigravity/gemini-4-neon (0 unauthorized fallbacks). |
| P06 / Q47 / Q64 Independent Cold Review | **PASS** | 38 independent review worker(s) on claude/claude-opus-5-5, antigravity/gemini-4-carbon with 25 verified orphan snapshot(s) (0 parents, 0 forbidden files, 0 worktree writes). |

## Orphan Review Snapshot Isolation (`review-snapshot/*`)

| Branch | Commit Count | Parent Count | Total Files | Forbidden Files | Status |
| :--- | ---: | ---: | ---: | ---: | :--- |
| `review-snapshot/final` | 1 | 0 | 193 | 0 | **PASS** |
| `review-snapshot/final-r10` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r11` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r12` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r13` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r14` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r15` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r16` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r17` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r18` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r19` | 1 | 0 | 201 | 0 | **PASS** |
| `review-snapshot/final-r2` | 1 | 0 | 195 | 0 | **PASS** |
| `review-snapshot/final-r20` | 1 | 0 | 202 | 0 | **PASS** |
| `review-snapshot/final-r21` | 1 | 0 | 202 | 0 | **PASS** |
| `review-snapshot/final-r22` | 1 | 0 | 203 | 0 | **PASS** |
| `review-snapshot/final-r23` | 1 | 0 | 203 | 0 | **PASS** |
| `review-snapshot/final-r24` | 1 | 0 | 203 | 0 | **PASS** |
| `review-snapshot/final-r3` | 1 | 0 | 199 | 0 | **PASS** |
| `review-snapshot/final-r4` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r5` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r6` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r7` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r8` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/final-r9` | 1 | 0 | 200 | 0 | **PASS** |
| `review-snapshot/r1` | 1 | 0 | 106 | 0 | **PASS** |

## Orca Worker Receipts (Sanitized Paths)

| Dispatch ID | Task ID | Role | Model / Agent | Evidence Source | State | Workspace | Clean / Compliant |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ctx_fbf2f449d3c3` | `task_060bb5b0e5cf` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title; clean status checked by the coordinator before removal, not by this audit | succeeded | `workspaces/design-system-studio/review-final-opus-r24` | **dirty=0, PASS** |
| `ctx_0a4c7b41bd22` | `task_1aeaa6337719` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r23` | **dirty=0, PASS** |
| `ctx_476b40813d4d` | `task_08344604f1eb` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r22` | **dirty=0, PASS** |
| `ctx_84d85d3de93f` | `task_edcdda66dbbe` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r21` | **dirty=0, PASS** |
| `ctx_bbe27f898813` | `task_3a5a2c2d716a` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r20` | **dirty=0, PASS** |
| `ctx_8f697541afc9` | `task_067a30af42fd` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r19` | **dirty=0, PASS** |
| `ctx_bc2306adb0c7` | `task_365bcfd24c0a` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r18` | **dirty=0, PASS** |
| `ctx_9c1053b6e1d4` | `task_d08507e78a80` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r17` | **dirty=0, PASS** |
| `ctx_4680ed3009e2` | `task_38f3804d5ce2` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r16` | **dirty=0, PASS** |
| `ctx_c7efbe8c3d3d` | `task_86a208a6ad8b` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r15` | **dirty=0, PASS** |
| `ctx_2b7952d1471c` | `task_354e928b7e2a` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | stopped | `workspaces/design-system-studio/review-final-carbon-r14` | **dirty=0, PASS** |
| `ctx_f3333fa6cea4` | `task_7efd5128dc4e` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r14` | **dirty=0, PASS** |
| `ctx_9d398ba59925` | `task_9616d389a8f0` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m20-fix-r13-and-close-gate` | **PASS** |
| `ctx_5896fa2155f0` | `task_1435c505b7b4` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r13` | **dirty=0, PASS** |
| `ctx_0adbb1fff057` | `task_150607ec7b6c` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r13` | **dirty=0, PASS** |
| `ctx_23176839e19b` | `task_f90c7ba2f5f5` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m19-fix-r12-and-final-gate` | **PASS** |
| `ctx_f80c7a3ce4d9` | `task_6c0608330d9c` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r12` | **dirty=0, PASS** |
| `ctx_6867f545c2a6` | `task_d999a5784d07` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r12` | **dirty=0, PASS** |
| `ctx_9f6497d9812f` | `task_66dec95d2c48` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m18-codex-ux-and-final-gate` | **PASS** |
| `ctx_39a6df9cb8b1` | `task_632160a4f003` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r11` | **dirty=0, PASS** |
| `ctx_69bcdbcfaeb9` | `task_848788669fc4` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r11` | **dirty=0, PASS** |
| `ctx_f032b5c1cba7` | `task_2ad722f56e2a` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m17-fix-r10-and-pack` | **PASS** |
| `ctx_78e65fcec3b3` | `task_c1365d63fd12` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r10` | **dirty=0, PASS** |
| `ctx_8803cc9b1328` | `task_ea91dea7f946` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r10` | **dirty=0, PASS** |
| `ctx_4dc564bd70a8` | `task_14b4ce5baafd` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m16-fix-r9-and-pack` | **PASS** |
| `ctx_d3ea97b2f135` | `task_3c8cbaa69fe4` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r9` | **dirty=0, PASS** |
| `ctx_5c0c298e46e2` | `task_d89c1a487502` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r9` | **dirty=0, PASS** |
| `ctx_f1284c4c73d6` | `task_5f908b7b1404` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m15-final-pack` | **PASS** |
| `ctx_c093da0af09f` | `task_8c9449afbbff` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m15-fix-worktree-antislop-mcp` | **PASS** |
| `ctx_a57a36365d6c` | `task_7f6a78e4fd18` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m15-fix-git-license-rust` | **PASS** |
| `ctx_b27c8bde876f` | `task_cc43f0ad6ebb` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m15-final-pack` | **PASS** |
| `ctx_f34d7c9fa59c` | `task_fd3758807c80` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m15-fix-worktree-antislop-mcp` | **PASS** |
| `ctx_18c43b4b0845` | `task_205071cad18a` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m15-fix-git-license-rust` | **PASS** |
| `ctx_8be8f1e12b68` | `task_028d137a1f03` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r8` | **dirty=0, PASS** |
| `ctx_82470bd4b653` | `task_75a6accc2b47` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r8` | **dirty=0, PASS** |
| `ctx_08eed1113513` | `task_84820629c172` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m14-final-pack` | **PASS** |
| `ctx_46ab050c5e62` | `task_86d77c09ef57` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m14-fix-symlink-mcp-studio` | **PASS** |
| `ctx_4bd86f4a4c8b` | `task_89bf2d1ec494` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m14-fix-git-npm-license` | **PASS** |
| `ctx_8367534d6731` | `task_d90520ca8c21` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r7` | **dirty=0, PASS** |
| `ctx_ba64917df9d8` | `task_a0840e53f3a0` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r7` | **dirty=0, PASS** |
| `ctx_2bf1dfab20ad` | `task_d9af52d055b9` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m13b-carbon-r6-polish-and-pack` | **PASS** |
| `ctx_be8786d563fc` | `task_63cf664f33dc` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m13-final-pack` | **PASS** |
| `ctx_38be0bb13e5c` | `task_035444acb59d` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m13-fix-figma-worktree-mcp-studio` | **PASS** |
| `ctx_7f0e85487a4b` | `task_4ac720a50665` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m13-fix-license-npm-graph` | **PASS** |
| `ctx_cdb513a16aa0` | `task_f7bea8413aa8` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r6` | **dirty=0, PASS** |
| `ctx_8b4247f015c3` | `task_e7eaa711ec8a` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r6` | **dirty=0, PASS** |
| `ctx_382d27f644e2` | `task_049d25cdc92e` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m12-final-pack` | **PASS** |
| `ctx_b0e64ac6e26f` | `task_f018437799fe` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m12-fix-design-bench-graph` | **PASS** |
| `ctx_25ada2a4e555` | `task_5a5b867366f0` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m12-fix-gov-integrations-mcp-studio` | **PASS** |
| `ctx_504ec27cb76d` | `task_3e7aa56c4923` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m12-fix-design-bench-graph` | **PASS** |
| `ctx_b51f26188d12` | `task_ef84b7878d4f` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r5` | **dirty=0, PASS** |
| `ctx_1af701f835de` | `task_7e7a7976a062` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r5` | **dirty=0, PASS** |
| `ctx_af95496ca182` | `task_989071df74af` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m11-final-pack` | **PASS** |
| `ctx_4db917fdbbec` | `task_6f79bc366eb1` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m11-fix-design-bench-graph-rust` | **PASS** |
| `ctx_03aae78c148e` | `task_db75e8c3d1f9` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m11-fix-gov-mcp-studio-plugins` | **PASS** |
| `ctx_85b43f240f0a` | `task_733461800a70` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m11-fix-design-bench-graph-rust` | **PASS** |
| `ctx_a80223fe16dc` | `task_5665194dc4cd` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r4` | **dirty=0, PASS** |
| `ctx_61746cc43f88` | `task_38f464602b4e` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r4` | **dirty=0, PASS** |
| `ctx_458b3df44460` | `task_bb55de71b074` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m10-final-pack` | **PASS** |
| `ctx_a34a1b50586d` | `task_eacc390a9e00` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m10-fix-governance-mcp-studio` | **PASS** |
| `ctx_1fff8b3ef563` | `task_2ed13646d4e0` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m10-fix-design-graph-rust` | **PASS** |
| `ctx_f8f02aa1922d` | `task_9f42ddf8b899` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r3` | **dirty=0, PASS** |
| `ctx_0666b8462130` | `task_d5620288f2f5` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r3` | **dirty=0, PASS** |
| `ctx_a765d960ee99` | `task_d3707977c6d2` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m9-final-sync-pack` | **PASS** |
| `ctx_7337befe4a4a` | `task_bc7e15924c62` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m9-fix-r2-security-runtime` | **PASS** |
| `ctx_2662074a78ce` | `task_1f046cef2bbf` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m9-anti-slop-design-craft` | **PASS** |
| `ctx_3182e5a6c002` | `task_e46575d8ef65` | review | `antigravity/gemini-4-carbon` | orca-worker-read(provider=antigravity,liveness=exited)+task-title | succeeded | `workspaces/design-system-studio/review-final-carbon-r2` | **dirty=0, PASS** |
| `ctx_3f197b92f085` | `task_ec965e78fbf4` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus-r2` | **dirty=0, PASS** |
| `ctx_78c8dd7c7db5` | `task_cb9c5bec278a` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m8-fix-opus-findings` | **PASS** |
| `ctx_5e7c3723acd2` | `task_e154a595ad49` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-final-opus` | **dirty=0, PASS** |
| `ctx_6623f3691a8b` | `task_17a31796fcd6` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m7e-astryx-upstream` | **PASS** |
| `ctx_fd8f49d75262` | `task_6d48a061c339` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m7e-upstream-runtime-bench` | **PASS** |
| `ctx_b5357248e524` | `task_0acb44e230d7` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m7d-checksum-align` | **PASS** |
| `ctx_88bbf1760de6` | `task_cca2cadd4ace` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m7d-final-sync-and-pack` | **PASS** |
| `ctx_04bb7eef007c` | `task_6eb33101e447` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m7c-watchers-worktree-gov` | **PASS** |
| `ctx_494d6f22f218` | `task_54d5fa9dfb2d` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m7c-intake-render-qa` | **PASS** |
| `ctx_532e0158302c` | `task_b61020aa9fae` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m7r-rust-hotpath` | **PASS** |
| `ctx_4ff3d1e7a69e` | `task_e6b8c13149d5` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m7-packaging-e2e` | **PASS** |
| `ctx_3c2621495fa1` | `task_a51f196a01dc` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/r1-fix-benchmarks` | **PASS** |
| `ctx_c727e696baea` | `task_76a051643930` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/r1-fix-core-graph` | **PASS** |
| `ctx_a067014d4fe6` | `task_1a1d09150f87` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/r1-fix-int-selfimp` | **PASS** |
| `ctx_3659a717fc4b` | `task_cfa7a4830969` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/r1-fix-design` | **PASS** |
| `ctx_c64909d7bd39` | `task_9f3e0e999fef` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m5-studio-app` | **PASS** |
| `ctx_6e0a4ada3151` | `task_72c5c06ffd8d` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m4b-graph-sync-fix` | **PASS** |
| `ctx_c63040765ca8` | `task_7ffc1774eabe` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m6-mcp-cli` | **PASS** |
| `ctx_1fc47c8d3729` | `task_76d7c4788a28` | review | `claude/claude-opus-5-5` | orca-worker-read(provider=claude)+task-title | succeeded | `workspaces/design-system-studio/review-r1-opus` | **dirty=0, PASS** |
| `ctx_526ec956324c` | `task_ef74b597f1a2` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m3-design-engine` | **PASS** |
| `ctx_19863de4fe34` | `task_98b4c5ceb225` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m4-integrations-selfimp` | **PASS** |
| `ctx_db7c68eb302e` | `task_5374854772e0` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m2-benchmarks` | **PASS** |
| `ctx_e9840538f5d9` | `task_249c275cc0fa` | worker | `antigravity/gemini-4-neon` | orca-worker-read(provider=antigravity)+committed-audit | succeeded | `workspaces/design-system-studio/m1-foundation-graph` | **PASS** |

## Violations

- None (0 policy violations detected).

## User-Approved Exceptions

The verdict, coordinator and P04/P05 rows above cover only the Orca worker receipts listed in this report. They do not cover the work below.

| Scope | Policies | Model | Approved On | Reason |
| :--- | :--- | :--- | :--- | :--- |
| M21 onward (coordination, fixes, packaging) | P04, P05 | `claude/claude-opus-5-5` | 2026-12-08 | The Antigravity quota ran out during the R14 review, and the user told Claude Opus 5.5 to take over. This work ran in the coordinator session, so it has no worker receipt in this report. |

Independent reviews of this work run in a fresh session on an isolated snapshot, but Claude Opus 5.5 is then both author and reviewer model.

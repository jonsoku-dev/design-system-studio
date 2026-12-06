# Optional Native Rust Batch Accelerator (`native/dss-fast`)

Design System Studio keeps its primary runtime, graph store, and CLI in portable TypeScript/Node.js, with an **optional, zero-dependency, multi-threaded Rust batch accelerator** (`native/dss-fast`) bridged through `packages/core-graph/src/rust-bridge.ts`.

## Profile-First Scope & Reversible Boundary

### What runs in Rust (when built locally)
Single-invocation directory-wide batch workloads where parallel filesystem traversal, file reading, SHA-256 hashing, and multi-rule line scanning amortize child-process startup cost (~3.2 ms):
1. `hash-tree` (`batchHashDirectory`): recursive walk + streaming FIPS 180-4 SHA-256 + byte counts across `std::thread::available_parallelism()` workers via `std::thread::scope`.
2. `scan-leaks` (`batchScanDirectoryLeaks`): multi-threaded UTF-8 text scan for absolute local path leaks (Unix + Windows raw/JSON-escaped/slash variants) and secret patterns (`sk-`, `ghp_`, `BEGIN ... PRIVATE KEY`, `.env` assignments).
3. `audit-tokens` (`batchAuditTokenViolations`): multi-threaded `.tsx`/`.jsx`/`.ts`/`.css`/`.html` scan for raw hex literals (respecting `--dss-` and allowlists), hardcoded `border-radius` px literals, and JSX/HTML untokenized inline styles.

### What intentionally stays in TypeScript (V8)
- Single URN parse/format calls, small graph BFS/DFS impact queries, and `<100`-file directory checks.
- As proven by the 20-file control benchmark below, fixed process spawn + stdout IPC (~3.2 ms) makes native dispatch **slower** (0.54x–0.71x) than in-process V8 JS below the batch crossover threshold.

### Safety, Offline Build & Instant Rollback
- **Zero external crates**: `native/dss-fast/Cargo.toml` has an empty `[dependencies]` table; compiles deterministically offline in ~2.5s.
- **Memory safety**: `#![forbid(unsafe_code)]` enforced at crate root (`native/dss-fast/src/main.rs`).
- **Instant rollback**: setting `DSS_RUST_DISABLE=1` bypasses the native binary immediately and runs the exact pure-JS reference implementation (`engine: 'js-fallback'`).
- **Portable archives**: if `native/dss-fast/target/release/dss-fast` is absent (for example in portable cross-platform bundles), `rust-bridge.ts` falls back transparently to pure JS with identical output schema and sorting (UTF-8 / Unicode scalar value order).

## Record/Replay Parity Proof

- **Harness**: `node scripts/bench-rust-hotpath.mjs`
- **Parity Result**: **12/12 (100%)** byte-for-byte JSON parity across all three subcommands (`hash-tree`, `scan-leaks`, `audit-tokens`), plus warmup parity checks on the 2,500-file synthetic tree and real-world `headlessui` corpus.
- **Covered Edge Cases**: empty directory, 6-level nesting, Korean (`src/컴포넌트/버튼.tsx`) and Japanese (`設定.css`) filenames & UTF-8 text, CRLF line endings, >64 KiB streaming SHA-256 files, binary NUL-byte files, NaN-safe numeric JSON, Windows drive-letter user-directory leaks (raw backslash, JSON-escaped double backslash, and forward-slash forms), secret false-positive guards (`task-...`, placeholder `.env`), `tokens.css` skip, custom/empty `--exclude`, and `--allowed-hex` normalization.

## A/A Noise-Controlled Benchmarks

Measured with `node scripts/bench-rust-hotpath.mjs` on Apple Silicon (Node v26.7.0, 14 logical CPUs, interleaved `JS-A` / `Rust` / `JS-A'` rounds after warmup; Rust timings **include full child-process spawn + JSON.parse overhead**). All runs verified exact output item counts and parity (0 errors).

### 1. Synthetic Realistic 2,500-File React/CSS/JSON Tree (10.78 MiB, 7 interleaved rounds)

| Workload | Items | JS-A med (min..max) | JS-A' med (min..max) | A/A Noise | Rust med (min..max) | Speedup | Verdict |
|---|---:|---:|---:|---:|---:|---:|---|
| `hash-tree` | 2,500 | 92.04ms (84.30..102.47ms) | 91.53ms (85.61..121.77ms) | 0.55% | 36.11ms (35.34..42.58ms) | **2.54x** | `accelerated` |
| `scan-leaks` | 2,500 | 149.63ms (140.42..220.16ms) | 148.00ms (140.17..196.14ms) | 1.09% | 35.94ms (34.18..50.49ms) | **4.14x** | `accelerated` |
| `audit-tokens` | 2,000 | 80.65ms (79.10..84.91ms) | 80.66ms (79.92..84.28ms) | 0.01% | 29.85ms (29.11..30.66ms) | **2.70x** | `accelerated` |

### 2. Real-World Read-Only Corpus (`<sibling-worktree>/.benchmark-workspace/headlessui`, 5 interleaved rounds)

| Workload | Items | JS-A med (min..max) | JS-A' med (min..max) | A/A Noise | Rust med (min..max) | Speedup | Verdict |
|---|---:|---:|---:|---:|---:|---:|---|
| `hash-tree` | 477 | 23.28ms (22.50..24.57ms) | 22.41ms (22.20..25.12ms) | 3.77% | 12.60ms (12.33..12.96ms) | **1.81x** | `accelerated` |
| `scan-leaks` | 476 | 53.13ms (52.09..53.42ms) | 52.90ms (52.43..53.93ms) | 0.43% | 13.59ms (13.19..13.75ms) | **3.90x** | `accelerated` |
| `audit-tokens` | 367 | 30.87ms (30.45..31.59ms) | 30.72ms (30.49..31.06ms) | 0.50% | 10.84ms (10.64..11.14ms) | **2.84x** | `accelerated` |

### 3. Small-Batch Threshold Control (20 files, 7 interleaved rounds)

| Workload | Items | JS-A med (min..max) | JS-A' med (min..max) | A/A Noise | Rust med (min..max) | Speedup | Verdict |
|---|---:|---:|---:|---:|---:|---:|---|
| `hash-tree` | 20 | 1.82ms (1.74..2.08ms) | 1.89ms (1.61..2.03ms) | 3.49% | 3.42ms (3.34..3.70ms) | 0.54x | `stay-js` |
| `scan-leaks` | 20 | 2.28ms (2.12..2.54ms) | 2.31ms (2.15..2.72ms) | 1.31% | 3.21ms (3.06..3.55ms) | 0.71x | `stay-js` |
| `audit-tokens` | 16 | 1.89ms (1.74..2.13ms) | 1.82ms (1.71..2.11ms) | 3.77% | 3.20ms (3.08..3.34ms) | 0.58x | `stay-js` |

### Limiter Analysis ("Why Not Double?")
Profiling the 2,500-file run with `/usr/bin/time -p` and separate `JSON.parse` timing identified the exact limiters:
- `hash-tree`: `real 0.02s`, `user 0.04s`, **`sys 0.18s`** (82% kernel APFS VFS `open`/`read`/`close` lock contention across 14 threads; Node `JSON.parse` of 261 KB stdout took `0.68ms`).
- `scan-leaks`: `real 0.03s`, `user 0.11s`, **`sys 0.16s`** (60% kernel VFS syscalls + 40% parallel pattern scanning — the highest user-CPU share, explaining why `scan-leaks` gains the largest **4.14x** speedup).
- `audit-tokens`: `real 0.02s`, `user 0.05s`, **`sys 0.19s`** (79% kernel VFS syscalls).
- Below ~100 files, the fixed ~3.2 ms process spawn floor dominates, so V8 JS wins decisively on small operations.

## Verification Gates

All checks run clean with zero warnings:
1. `cargo fmt --manifest-path native/dss-fast/Cargo.toml -- --check` — PASS
2. `cargo clippy --manifest-path native/dss-fast/Cargo.toml --all-targets -- -D warnings` — PASS (0 warnings)
3. `cargo test --manifest-path native/dss-fast/Cargo.toml` — PASS (15/15 unit & CLI tests)
4. `cargo build --release --manifest-path native/dss-fast/Cargo.toml` — PASS (offline, 0 crates)
5. `pnpm --filter @dss/core-graph run build && pnpm --filter @dss/core-graph run typecheck && pnpm test packages/core-graph/tests` — PASS (31/31 tests)
6. `node scripts/bench-rust-hotpath.mjs` — PASS (12/12 parity + A/A benchmarks)

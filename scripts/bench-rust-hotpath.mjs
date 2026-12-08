#!/usr/bin/env node
/**
 * Behavioral Replay Parity Gate + A/A Noise-Controlled Benchmark
 * for the optional multi-threaded Rust batch accelerator (`native/dss-fast`).
 *
 * Usage:
 *   node scripts/bench-rust-hotpath.mjs
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  batchAuditTokenViolations,
  batchHashDirectory,
  batchScanDirectoryLeaks,
  resolveRustBinaryPath,
} from '../packages/core-graph/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    median: median(sorted),
    min: sorted[0],
    max: sorted[sorted.length - 1],
    spreadPct:
      median(sorted) > 0 ? ((sorted[sorted.length - 1] - sorted[0]) / median(sorted)) * 100 : 0,
  };
}

function fmtMs(ms) {
  return `${ms.toFixed(2)}ms`;
}

function stripEngine(result) {
  const { engine: _engine, ...rest } = result;
  return rest;
}

function assertParity(caseName, workload, jsRes, rustRes) {
  if (jsRes.engine !== 'js-fallback') {
    throw new Error(
      `[PARITY FAIL] ${caseName} (${workload}): expected js-fallback, got ${jsRes.engine}`,
    );
  }
  if (rustRes.engine !== 'rust') {
    throw new Error(
      `[PARITY FAIL] ${caseName} (${workload}): expected rust, got ${rustRes.engine}`,
    );
  }

  const jsJson = JSON.stringify(stripEngine(jsRes));
  const rustJson = JSON.stringify(stripEngine(rustRes));

  if (jsJson !== rustJson) {
    let firstDiff = 0;
    const minLen = Math.min(jsJson.length, rustJson.length);
    while (firstDiff < minLen && jsJson[firstDiff] === rustJson[firstDiff]) {
      firstDiff += 1;
    }
    const jsSnippet = jsJson.slice(Math.max(0, firstDiff - 40), firstDiff + 120);
    const rustSnippet = rustJson.slice(Math.max(0, firstDiff - 40), firstDiff + 120);
    console.error(`[PARITY FAIL] ${caseName} (${workload}) diverged at char ${firstDiff}`);
    console.error(`  JS  : ${jsSnippet}`);
    console.error(`  Rust: ${rustSnippet}`);
    process.exit(1);
  }
}

function runParityGate(tempRoot) {
  console.log('=== 1. Behavioral Record/Replay Parity Gate ===');
  const cases = [];

  // Case 1: Empty directory
  const emptyDir = path.join(tempRoot, 'case-empty');
  mkdirSync(emptyDir, { recursive: true });
  cases.push({ name: 'empty-dir', dir: emptyDir, allowedHex: [] });

  // Case 2: Primary corpus with Unicode, deep nesting, leaks, secrets, binary, and token violations
  const primaryDir = path.join(tempRoot, 'case-primary');
  mkdirSync(path.join(primaryDir, 'a/b/c/d/e/f'), { recursive: true });
  mkdirSync(path.join(primaryDir, 'src/컴포넌트'), { recursive: true });
  mkdirSync(path.join(primaryDir, 'styles'), { recursive: true });
  mkdirSync(path.join(primaryDir, 'node_modules/pkg'), { recursive: true });
  mkdirSync(path.join(primaryDir, 'target/release'), { recursive: true });

  writeFileSync(
    path.join(primaryDir, 'src/컴포넌트/버튼.tsx'),
    [
      'export function 버튼({ label }: { label: string }) {',
      '  return (',
      '    <button style={{ padding: "12px", background: "#ff0055" }} data-allowed="#ffffff">',
      '      <span style={{ color: "var(--dss-color-ink)" }}>{label} 확인 #00ff00</span>',
      '      <span style={{ borderRadius: "14px" }}>둥근 모서리</span>',
      '    </button>',
      '  );',
      '}',
      '// unix leaks: /Users/dev/project /home/dev/app /private/var/tmp /private/tmp/x /Volumes/SSD/y /root/z',
    ].join('\n'),
    'utf8',
  );

  writeFileSync(
    path.join(primaryDir, '設定.css'),
    [
      '/* 日本語コメント: デザインシステム設定 */',
      '.card { color: #abc; border-color: #1234; border-radius: 8px; }',
      '.safe { color: var(--dss-ink, #ff00aa); border-radius: var(--dss-radius-md); }',
      '/* windows raw: C:\\Users\\alice\\work */',
      '/* windows json escaped: "C:\\\\Users\\\\alice\\\\work" */',
      '/* windows forward slash: c:/users/alice/work */',
    ].join('\n'),
    'utf8',
  );

  writeFileSync(
    path.join(primaryDir, 'a/b/c/d/e/f/metrics.json'),
    JSON.stringify(
      {
        score: 98.5,
        zero: 0,
        safeNull: Number.isNaN(Number.NaN) ? null : 1,
        nestedPath: 'C:\\Users\\bob\\export.json',
        notes: '한국어 / 日本語 UTF-8',
      },
      null,
      2,
    ),
    'utf8',
  );

  writeFileSync(
    path.join(primaryDir, 'a/b/c/d/e/f/secrets.env'),
    [
      '# safe comments and placeholders',
      'OPENAI_API_KEY=your_api_key_here',
      'TASK_REF=task-1234567890abcdef123456',
      'LIVE_OPENAI_KEY=sk-proj-1234567890abcdef123456',
      'GH_PAT=ghp_1234567890abcdef1234567890abcd',
      'export STRIPE_SECRET_KEY=live_9876543210abcdef',
      '-----BEGIN PRIVATE KEY-----',
      '-----BEGIN RSA PRIVATE KEY-----',
    ].join('\n'),
    'utf8',
  );

  writeFileSync(
    path.join(primaryDir, 'styles/tokens.css'),
    ':root { --dss-color-brand: #2563eb; border-radius: 6px; }\n',
    'utf8',
  );

  writeFileSync(
    path.join(primaryDir, 'index.html'),
    [
      '<!doctype html>',
      '<section style="margin: 24px; color: #334455">HTML inline</section>',
      '<section style="color: var(--dss-color-ink)">Clean HTML</section>',
    ].join('\n'),
    'utf8',
  );

  writeFileSync(path.join(primaryDir, 'empty.txt'), '', 'utf8');
  writeFileSync(
    path.join(primaryDir, 'binary.png'),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x2f, 0x55, 0x73]),
  );
  writeFileSync(
    path.join(primaryDir, 'node_modules/pkg/skip.ts'),
    'const x = "/Users/skip";\n',
    'utf8',
  );
  writeFileSync(
    path.join(primaryDir, 'target/release/skip.txt'),
    'const x = "/home/skip";\n',
    'utf8',
  );

  cases.push({ name: 'primary-edge-corpus', dir: primaryDir, allowedHex: ['#ffffff', '000000'] });

  // Case 3: Unseen Holdout Cases (CRLF, >64KiB streaming SHA-256, >80-char Unicode truncation, custom excludes)
  const holdoutDir = path.join(tempRoot, 'case-holdout');
  mkdirSync(path.join(holdoutDir, 'skip-me'), { recursive: true });
  mkdirSync(path.join(holdoutDir, 'holdout'), { recursive: true });

  const longKoreanInline = `  <div style={{ padding: '20px', color: '#112233' }}>${'가나다라마바사아자차카타파하'.repeat(10)}</div>`;
  writeFileSync(
    path.join(holdoutDir, 'holdout/VIEW.TSX'),
    [
      longKoreanInline,
      'const multi = "#abc #def #123456 #1234 #123한";',
      'const radius = { borderRadius: "4px" };',
      '// d:/Users/holdout/path and sk-holdout1234567890abcdef',
    ].join('\r\n'),
    'utf8',
  );
  writeFileSync(
    path.join(holdoutDir, 'holdout/large-utf8.ts'),
    `${'export const line = "디자인 시스템 벤치마크 데이터 / テスト";\n'.repeat(1600)}`,
    'utf8',
  );
  writeFileSync(
    path.join(holdoutDir, 'skip-me/ignored.ts'),
    'const x = "#ff0000"; // /Users/no\n',
    'utf8',
  );

  cases.push({
    name: 'holdout-crlf-streaming-custom-exclude',
    dir: holdoutDir,
    allowedHex: ['#abc'],
    exclude: ['skip-me'],
  });
  cases.push({
    name: 'holdout-empty-exclude',
    dir: holdoutDir,
    allowedHex: [],
    exclude: [],
  });

  let totalChecks = 0;
  for (const c of cases) {
    const baseOpts = c.exclude !== undefined ? { exclude: c.exclude } : {};

    const jsHash = batchHashDirectory(c.dir, { ...baseOpts, forceEngine: 'js' });
    const rustHash = batchHashDirectory(c.dir, { ...baseOpts, forceEngine: 'rust' });
    assertParity(c.name, 'hash-tree', jsHash, rustHash);
    totalChecks += 1;

    const jsLeaks = batchScanDirectoryLeaks(c.dir, { ...baseOpts, forceEngine: 'js' });
    const rustLeaks = batchScanDirectoryLeaks(c.dir, { ...baseOpts, forceEngine: 'rust' });
    assertParity(c.name, 'scan-leaks', jsLeaks, rustLeaks);
    totalChecks += 1;

    const jsAudit = batchAuditTokenViolations(c.dir, {
      ...baseOpts,
      allowedHex: c.allowedHex,
      forceEngine: 'js',
    });
    const rustAudit = batchAuditTokenViolations(c.dir, {
      ...baseOpts,
      allowedHex: c.allowedHex,
      forceEngine: 'rust',
    });
    assertParity(c.name, 'audit-tokens', jsAudit, rustAudit);
    totalChecks += 1;

    console.log(
      `  [PASS] ${c.name}: files=${rustHash.fileCount}, leakFiles=${rustLeaks.filesScanned} (${rustLeaks.findings.length} findings), auditFiles=${rustAudit.filesScanned} (${rustAudit.findings.length} findings)`,
    );
  }

  console.log(
    `Parity gate PASSED: ${totalChecks}/${totalChecks} replay comparisons matched 100%.\n`,
  );
  return totalChecks;
}

function generateSyntheticTree(rootDir, fileCount) {
  const modulesCount = 25;
  const filesPerModule = Math.ceil(fileCount / modulesCount);
  let created = 0;
  let totalBytes = 0;

  const fillerLines = Array.from(
    { length: 48 },
    (_, i) =>
      `  // token-governed row ${i}: uses var(--dss-space-md) and var(--dss-color-surface-${i % 5}) for layout stability`,
  ).join('\n');

  for (let m = 0; m < modulesCount && created < fileCount; m += 1) {
    const modDir = path.join(rootDir, `packages/module-${String(m).padStart(2, '0')}/src`);
    mkdirSync(modDir, { recursive: true });

    for (let f = 0; f < filesPerModule && created < fileCount; f += 1) {
      const idx = created;
      const mod = idx % 5;
      let filePath;
      let content;

      if (mod === 0 || mod === 1) {
        filePath = path.join(modDir, `Component${idx}.tsx`);
        const hasViolation = idx % 7 === 0;
        content = [
          `import React from 'react';`,
          `export interface Component${idx}Props { title: string; variant?: 'primary' | 'ghost'; }`,
          `export function Component${idx}({ title }: Component${idx}Props) {`,
          fillerLines,
          hasViolation
            ? `  return <div style={{ padding: '12px', color: '#${String((idx * 7919) % 0xffffff).padStart(6, '0')}' }}>{title}</div>;`
            : `  return <div style={{ color: 'var(--dss-color-ink-primary)' }}>{title}</div>;`,
          `}`,
        ].join('\n');
      } else if (mod === 2) {
        filePath = path.join(modDir, `styles-${idx}.css`);
        const hasViolation = idx % 10 === 2;
        content = [
          `/* Design system stylesheet ${idx} */`,
          fillerLines.replaceAll('//', '/*').replaceAll('\n', ' */\n') + ' */',
          `.module-${m}-item-${idx} {`,
          hasViolation
            ? `  border-radius: 12px;\n  color: #3b82f6;`
            : `  border-radius: var(--dss-radius-md);\n  color: var(--dss-color-ink);`,
          `}`,
        ].join('\n');
      } else if (mod === 3) {
        filePath = path.join(modDir, `schema-${idx}.json`);
        content = JSON.stringify(
          {
            id: `urn:dss:design-system:Component:comp-${idx}:1.0.0`,
            module: m,
            tokens: ['color.brand.primary', 'radius.md', 'space.4'],
            description: `Generated benchmark artifact ${idx} with realistic metadata payload.`,
            notes: Array.from(
              { length: 24 },
              (_, k) => `spec-row-${idx}-${k}: verified design governance rule`,
            ),
          },
          null,
          2,
        );
      } else {
        filePath = path.join(modDir, `preview-${idx}.html`);
        content = [
          `<!doctype html>`,
          `<html lang="en">`,
          `<body>`,
          `<!-- ${fillerLines} -->`,
          idx % 25 === 4
            ? `<div style="margin: 8px; color: #ef4444">Preview ${idx}</div>`
            : `<div style="color: var(--dss-color-ink)">Preview ${idx}</div>`,
          `</body></html>`,
        ].join('\n');
      }

      writeFileSync(filePath, content, 'utf8');
      totalBytes += Buffer.byteLength(content, 'utf8');
      created += 1;
    }
  }

  return { fileCount: created, totalBytes };
}

function runWorkloadBenchmark(label, targetDir, rounds, workloadName, runner) {
  // Warmup (untimed) so page cache and V8 JIT are equally warm on both sides
  const warmJs = runner('js');
  const warmRust = runner('rust');
  assertParity(`${label}:warmup`, workloadName, warmJs, warmRust);

  const jsASamples = [];
  const jsA2Samples = [];
  const rustSamples = [];

  for (let r = 0; r < rounds; r += 1) {
    // Interleave order across rounds to eliminate thermal/load drift bias
    const order = r % 2 === 0 ? ['jsA', 'rust', 'jsA2'] : ['jsA2', 'rust', 'jsA'];
    for (const slot of order) {
      const engine = slot === 'rust' ? 'rust' : 'js';
      const t0 = performance.now();
      const res = runner(engine);
      const elapsed = performance.now() - t0;

      // Guard against dead-code elimination / unexecuted work (benchmark-checklist Q4 & Q7)
      const workCount = 'fileCount' in res ? res.fileCount : res.filesScanned;
      const expectedWork = 'fileCount' in warmRust ? warmRust.fileCount : warmRust.filesScanned;
      if (workCount !== expectedWork) {
        throw new Error(
          `[BENCH ERROR] ${label}/${workloadName} slot=${slot} processed ${workCount} != expected ${expectedWork}`,
        );
      }

      if (slot === 'jsA') jsASamples.push(elapsed);
      else if (slot === 'jsA2') jsA2Samples.push(elapsed);
      else rustSamples.push(elapsed);
    }
  }

  const sA = stats(jsASamples);
  const sA2 = stats(jsA2Samples);
  const sRust = stats(rustSamples);
  const aaNoisePct = sA.median > 0 ? (Math.abs(sA.median - sA2.median) / sA.median) * 100 : 0;
  const jsBaseline = (sA.median + sA2.median) / 2;
  const speedup = jsBaseline / sRust.median;
  const improvementPct = ((jsBaseline - sRust.median) / jsBaseline) * 100;

  let verdict;
  let note;
  if (speedup > 1.2 && improvementPct > aaNoisePct) {
    verdict = 'accelerated';
    note = `Rust beats V8 JS by ${speedup.toFixed(2)}x (${improvementPct.toFixed(1)}% faster > ${aaNoisePct.toFixed(2)}% A/A noise floor)`;
  } else if (speedup <= 1.0) {
    verdict = 'stay-js';
    note = `V8 JS won (${speedup.toFixed(2)}x): child-process spawn + JSON parse overhead outweighs batch parallelism`;
  } else {
    verdict = 'stay-js';
    note = `Below 1.2x threshold or within A/A noise (${speedup.toFixed(2)}x, noise ${aaNoisePct.toFixed(2)}%)`;
  }

  return {
    workloadName,
    rounds,
    workItems: 'fileCount' in warmRust ? warmRust.fileCount : warmRust.filesScanned,
    jsA: sA,
    jsA2: sA2,
    rust: sRust,
    aaNoisePct,
    speedup,
    verdict,
    note,
  };
}

function printBenchmarkTable(title, results) {
  console.log(`--- ${title} ---`);
  console.log(
    "| Workload | Items | JS-A med (min..max) | JS-A' med (min..max) | A/A Noise | Rust med (min..max) | Speedup | Verdict |",
  );
  console.log('|---|---:|---:|---:|---:|---:|---:|---|');
  for (const r of results) {
    console.log(
      `| ${r.workloadName} | ${r.workItems} | ${fmtMs(r.jsA.median)} (${fmtMs(r.jsA.min)}..${fmtMs(r.jsA.max)}) | ${fmtMs(r.jsA2.median)} (${fmtMs(r.jsA2.min)}..${fmtMs(r.jsA2.max)}) | ${r.aaNoisePct.toFixed(2)}% | ${fmtMs(r.rust.median)} (${fmtMs(r.rust.min)}..${fmtMs(r.rust.max)}) | ${r.speedup.toFixed(2)}x | ${r.verdict} |`,
    );
  }
  for (const r of results) {
    console.log(`  * ${r.workloadName}: ${r.note}`);
  }
  console.log('');
}

function main() {
  const binPath = resolveRustBinaryPath({ repoRoot: REPO_ROOT });
  if (!binPath) {
    console.error(
      'ERROR: Rust release binary not found. Run `cargo build --release --manifest-path native/dss-fast/Cargo.toml` first.',
    );
    process.exit(1);
  }

  console.log('Design System Studio — Rust Hot-Path Parity & A/A Benchmark Harness');
  console.log(
    `Environment: Node ${process.version}, ${os.cpus().length} logical CPUs, loadavg=${os
      .loadavg()
      .map((n) => n.toFixed(2))
      .join('/')}`,
  );
  console.log(`Binary: ${path.relative(REPO_ROOT, binPath)}\n`);

  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dss-rust-bench-'));
  try {
    // 1. Strict 100% Behavioral Replay Parity Gate
    runParityGate(tempRoot);

    // 2. A/A Noise-Controlled Benchmark on realistic 2,500-file React/CSS/JSON tree
    console.log(
      '=== 2. A/A Noise-Controlled Benchmark (2,500-file React/CSS/JSON tree, 7 rounds) ===',
    );
    const largeTreeDir = path.join(tempRoot, 'bench-2500');
    const largeMeta = generateSyntheticTree(largeTreeDir, 2500);
    console.log(
      `Generated ${largeMeta.fileCount} files (${(largeMeta.totalBytes / (1024 * 1024)).toFixed(2)} MiB total)\n`,
    );

    const largeResults = [
      runWorkloadBenchmark('synthetic-2500', largeTreeDir, 7, 'hash-tree', (engine) =>
        batchHashDirectory(largeTreeDir, { forceEngine: engine, repoRoot: REPO_ROOT }),
      ),
      runWorkloadBenchmark('synthetic-2500', largeTreeDir, 7, 'scan-leaks', (engine) =>
        batchScanDirectoryLeaks(largeTreeDir, { forceEngine: engine, repoRoot: REPO_ROOT }),
      ),
      runWorkloadBenchmark('synthetic-2500', largeTreeDir, 7, 'audit-tokens', (engine) =>
        batchAuditTokenViolations(largeTreeDir, {
          forceEngine: engine,
          repoRoot: REPO_ROOT,
          allowedHex: ['#ffffff', '#000000'],
        }),
      ),
    ];
    printBenchmarkTable('Synthetic 2,500-File Tree (7 interleaved rounds)', largeResults);

    // 3. Small-batch control (20 files) to verify spawn-overhead crossover honestly
    console.log('=== 3. Small-Batch Threshold Control (20 files, 7 rounds) ===');
    const smallTreeDir = path.join(tempRoot, 'bench-20');
    generateSyntheticTree(smallTreeDir, 20);
    const smallResults = [
      runWorkloadBenchmark('synthetic-20', smallTreeDir, 7, 'hash-tree', (engine) =>
        batchHashDirectory(smallTreeDir, { forceEngine: engine, repoRoot: REPO_ROOT }),
      ),
      runWorkloadBenchmark('synthetic-20', smallTreeDir, 7, 'scan-leaks', (engine) =>
        batchScanDirectoryLeaks(smallTreeDir, { forceEngine: engine, repoRoot: REPO_ROOT }),
      ),
      runWorkloadBenchmark('synthetic-20', smallTreeDir, 7, 'audit-tokens', (engine) =>
        batchAuditTokenViolations(smallTreeDir, {
          forceEngine: engine,
          repoRoot: REPO_ROOT,
          allowedHex: ['#ffffff', '#000000'],
        }),
      ),
    ];
    printBenchmarkTable('Small 20-File Control (7 interleaved rounds)', smallResults);

    // 4. Optional read-only real-world benchmark against sibling .benchmark-workspace (if present)
    const siblingBenchmarkWs = path.resolve(
      REPO_ROOT,
      '..',
      'm2-benchmarks',
      '.benchmark-workspace',
    );
    const realTarget = existsSync(path.join(siblingBenchmarkWs, 'headlessui'))
      ? path.join(siblingBenchmarkWs, 'headlessui')
      : existsSync(siblingBenchmarkWs)
        ? siblingBenchmarkWs
        : null;

    if (realTarget) {
      const displayLabel = realTarget.endsWith('headlessui')
        ? '<sibling-worktree>/.benchmark-workspace/headlessui'
        : '<sibling-worktree>/.benchmark-workspace';
      console.log(`=== 4. Real-World Read-Only Corpus (${displayLabel}, 5 rounds) ===`);
      const realResults = [
        runWorkloadBenchmark('real-corpus', realTarget, 5, 'hash-tree', (engine) =>
          batchHashDirectory(realTarget, { forceEngine: engine, repoRoot: REPO_ROOT }),
        ),
        runWorkloadBenchmark('real-corpus', realTarget, 5, 'scan-leaks', (engine) =>
          batchScanDirectoryLeaks(realTarget, { forceEngine: engine, repoRoot: REPO_ROOT }),
        ),
        runWorkloadBenchmark('real-corpus', realTarget, 5, 'audit-tokens', (engine) =>
          batchAuditTokenViolations(realTarget, {
            forceEngine: engine,
            repoRoot: REPO_ROOT,
            allowedHex: ['#ffffff', '#000000'],
          }),
        ),
      ];
      printBenchmarkTable(
        `Real-World Read-Only Corpus: ${displayLabel} (5 interleaved rounds)`,
        realResults,
      );
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

main();

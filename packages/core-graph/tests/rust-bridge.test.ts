import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  batchAuditTokenViolations,
  batchHashDirectory,
  batchScanDirectoryLeaks,
  isRustDisabled,
  resolveRustBinaryPath,
} from '@dss/core-graph';
import { afterEach, describe, expect, it } from 'vitest';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), `dss-rust-bridge-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('rust-bridge (optional native accelerator + pure-JS fallback)', () => {
  const hasRustBinary = resolveRustBinaryPath() !== null;

  it('respects DSS_RUST_DISABLE toggle and resolves compiled release binary when built', () => {
    expect(isRustDisabled({})).toBe(false);
    expect(isRustDisabled({ DSS_RUST_DISABLE: '0' })).toBe(false);
    expect(isRustDisabled({ DSS_RUST_DISABLE: '1' })).toBe(true);
    expect(isRustDisabled({ DSS_RUST_DISABLE: 'true' })).toBe(true);

    const resolved = resolveRustBinaryPath();
    if (hasRustBinary) {
      expect(resolved).not.toBeNull();
      expect(resolved?.endsWith('dss-fast') || resolved?.endsWith('dss-fast.exe')).toBe(true);
    } else {
      expect(resolved).toBeNull();
    }
    expect(resolveRustBinaryPath({ binaryPath: '/nonexistent/path/to/dss-fast' })).toBeNull();

    // L1: Untrusted process.cwd()/native/dss-fast/... must never override package-relative lookup
    const decoyDir = createTempDir('cwd-decoy');
    const decoyBin = path.join(
      decoyDir,
      'native',
      'dss-fast',
      'target',
      'release',
      process.platform === 'win32' ? 'dss-fast.exe' : 'dss-fast',
    );
    mkdirSync(path.dirname(decoyBin), { recursive: true });
    writeFileSync(decoyBin, '#!/bin/sh\necho decoy\n', 'utf8');
    const origCwd = process.cwd();
    try {
      process.chdir(decoyDir);
      const afterChdir = resolveRustBinaryPath({ env: {} });
      expect(afterChdir).not.toBe(decoyBin);
      expect(afterChdir).toBe(resolved);
    } finally {
      process.chdir(origCwd);
    }
  });

  it('falls back transparently to pure JS when disabled or binary is absent', () => {
    const dir = createTempDir('fallback');
    writeFileSync(path.join(dir, 'sample.ts'), 'export const color = "#112233";\n', 'utf8');

    const disabledHash = batchHashDirectory(dir, { env: { DSS_RUST_DISABLE: '1' } });
    expect(disabledHash.engine).toBe('js-fallback');
    expect(disabledHash.fileCount).toBe(1);

    const missingBinHash = batchHashDirectory(dir, {
      binaryPath: path.join(dir, 'missing-dss-fast'),
      env: {},
    });
    expect(missingBinHash.engine).toBe('js-fallback');
    expect(missingBinHash.files).toEqual(disabledHash.files);

    expect(() =>
      batchHashDirectory(dir, {
        forceEngine: 'rust',
        binaryPath: path.join(dir, 'missing-dss-fast'),
      }),
    ).toThrow(/could not be found/i);
  });

  it.runIf(hasRustBinary)('matches Rust and pure-JS 100% on empty directories', () => {
    const dir = createTempDir('empty');

    const rustHash = batchHashDirectory(dir, { forceEngine: 'rust' });
    const jsHash = batchHashDirectory(dir, { forceEngine: 'js' });
    expect(rustHash.engine).toBe('rust');
    expect(jsHash.engine).toBe('js-fallback');
    expect({ files: rustHash.files, fileCount: rustHash.fileCount }).toEqual({
      files: jsHash.files,
      fileCount: jsHash.fileCount,
    });

    const rustLeaks = batchScanDirectoryLeaks(dir, { forceEngine: 'rust' });
    const jsLeaks = batchScanDirectoryLeaks(dir, { forceEngine: 'js' });
    expect({ findings: rustLeaks.findings, filesScanned: rustLeaks.filesScanned }).toEqual({
      findings: jsLeaks.findings,
      filesScanned: jsLeaks.filesScanned,
    });

    const rustAudit = batchAuditTokenViolations(dir, { forceEngine: 'rust' });
    const jsAudit = batchAuditTokenViolations(dir, { forceEngine: 'js' });
    expect({ findings: rustAudit.findings, filesScanned: rustAudit.filesScanned }).toEqual({
      findings: jsAudit.findings,
      filesScanned: jsAudit.filesScanned,
    });
  });

  it.runIf(hasRustBinary)(
    'matches Rust and pure-JS 100% on nested Unicode corpus, binaries, leaks, secrets, and token audits',
    () => {
      const dir = createTempDir('parity');
      mkdirSync(path.join(dir, 'src/컴포넌트/중첩'), { recursive: true });
      mkdirSync(path.join(dir, 'styles'), { recursive: true });
      mkdirSync(path.join(dir, 'node_modules/ignored-pkg'), { recursive: true });
      mkdirSync(path.join(dir, 'dist'), { recursive: true });

      // Non-ASCII Korean filename + TSX violations + Unix path leak
      writeFileSync(
        path.join(dir, 'src/컴포넌트/중첩/버튼.tsx'),
        [
          'export const 버튼 = () => (',
          '  <button style={{ padding: "12px", color: "#ff0055" }} data-ok="#ffffff">',
          '    <span style={{ color: "var(--dss-color-ink)" }}>#abcdef</span>',
          '    <span style={{ borderRadius: "10px" }}>확인</span>',
          '    <span style={{ borderRadius: "var(--dss-radius-md)" }}>안전</span>',
          '  </button>',
          ');',
          '// leaked path: /Users/alice/workspace and /private/tmp/cache',
        ].join('\n'),
        'utf8',
      );

      // Non-ASCII Japanese filename + CSS rules + Windows raw/escaped/slash leaks
      writeFileSync(
        path.join(dir, '設定.css'),
        [
          '/* 日本語スタイル */',
          '.card { color: #abc; background: #1234; border-radius: 8px; }',
          '.token-ok { color: var(--dss-ink, #ff0055); border-radius: var(--dss-radius-sm); }',
          '/* C:\\Users\\dev\\file and "C:\\\\Users\\\\dev\\\\json" and c:/users/dev/url */',
        ].join('\n'),
        'utf8',
      );

      // HTML inline style + secrets + non-secret false-positive guards
      writeFileSync(
        path.join(dir, 'index.html'),
        [
          '<!doctype html>',
          '<div style="margin: 16px; color: #000000">Hi</div>',
          '<div style="color: var(--dss-color-ink)">Clean</div>',
          '<!-- /home/dev/repo /private/var/log /Volumes/Drive/x /root/.ssh -->',
          '<!-- task-1234567890abcdef123456 is safe -->',
          '<!-- sk-proj-1234567890abcdef123456 -->',
          '<!-- ghp_1234567890abcdef1234567890abcd -->',
          '<!-- -----BEGIN PRIVATE KEY----- -->',
        ].join('\r\n'),
        'utf8',
      );

      // .env file with real-shaped secret and safe placeholder
      writeFileSync(
        path.join(dir, 'sample.env'),
        [
          '# comment',
          'OPENAI_API_KEY=your_placeholder_key_here',
          'export GITHUB_TOKEN="live_9876543210abcdef"',
        ].join('\n'),
        'utf8',
      );

      // Generated tokens.css (should be skipped by audit-tokens rules, still hashed and leak-scanned)
      writeFileSync(
        path.join(dir, 'styles/tokens.css'),
        ':root { --brand: #ff0055; border-radius: 6px; }\n',
        'utf8',
      );

      // Binary file with NUL bytes (hashed, but skipped by text scanners)
      writeFileSync(
        path.join(dir, 'asset.bin'),
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x2f, 0x55, 0x73, 0x65, 0x72, 0x73, 0x2f]),
      );

      // Excluded files
      writeFileSync(
        path.join(dir, 'node_modules/ignored-pkg/index.ts'),
        'const leak = "/Users/ignored"; const hex = "#ff00ff";\n',
        'utf8',
      );
      writeFileSync(path.join(dir, 'dist/out.js'), 'const leak = "/home/ignored";\n', 'utf8');

      // 1. hash-tree parity
      const rustHash = batchHashDirectory(dir, { forceEngine: 'rust' });
      const jsHash = batchHashDirectory(dir, { forceEngine: 'js' });
      expect(rustHash.fileCount).toBe(6);
      expect(Object.keys(rustHash.files)).toEqual(Object.keys(jsHash.files));
      expect(rustHash.files).toEqual(jsHash.files);

      // Custom empty exclude includes node_modules and dist
      const rustHashAll = batchHashDirectory(dir, { forceEngine: 'rust', exclude: [] });
      const jsHashAll = batchHashDirectory(dir, { forceEngine: 'js', exclude: [] });
      expect(rustHashAll.fileCount).toBe(8);
      expect(rustHashAll.files).toEqual(jsHashAll.files);

      // 2. scan-leaks parity
      const rustLeaks = batchScanDirectoryLeaks(dir, { forceEngine: 'rust' });
      const jsLeaks = batchScanDirectoryLeaks(dir, { forceEngine: 'js' });
      expect(rustLeaks.filesScanned).toBe(5); // asset.bin skipped
      expect(rustLeaks.filesScanned).toBe(jsLeaks.filesScanned);
      expect(rustLeaks.findings).toEqual(jsLeaks.findings);
      const leakRules = new Set(rustLeaks.findings.map((f) => f.rule));
      expect(leakRules).toEqual(
        new Set([
          'unix-users-path',
          'unix-home-path',
          'unix-private-var-path',
          'unix-private-tmp-path',
          'unix-volumes-path',
          'unix-root-path',
          'windows-raw-users-path',
          'windows-escaped-users-path',
          'windows-slash-users-path',
          'secret-sk-token',
          'secret-ghp-token',
          'secret-private-key',
          'secret-env-token',
        ]),
      );

      // 3. audit-tokens parity (with allowedHex)
      const allowedHex = ['#ffffff', '000000'];
      const rustAudit = batchAuditTokenViolations(dir, { forceEngine: 'rust', allowedHex });
      const jsAudit = batchAuditTokenViolations(dir, { forceEngine: 'js', allowedHex });
      expect(rustAudit.filesScanned).toBe(4); // 버튼.tsx, 設定.css, index.html, tokens.css
      expect(rustAudit.filesScanned).toBe(jsAudit.filesScanned);
      expect(rustAudit.findings).toEqual(jsAudit.findings);
      expect(rustAudit.findings.some((f) => f.found.toLowerCase() === '#ffffff')).toBe(false);
      expect(rustAudit.findings.some((f) => f.found.toLowerCase() === '#000000')).toBe(false);

      // 4. Rust vs JS \u0085 (NEL) trim parity on inline-untokenized-style snippets (Carbon R2 LOW #8)
      const nelDir = createTempDir('nel-parity');
      writeFileSync(
        path.join(nelDir, 'nel.html'),
        '  \u0085<div style="margin: 12px;">NEL parity</div>\u0085\t\n',
        'utf8',
      );
      const rustNel = batchAuditTokenViolations(nelDir, { forceEngine: 'rust' });
      const jsNel = batchAuditTokenViolations(nelDir, { forceEngine: 'js' });
      expect(rustNel.findings).toEqual(jsNel.findings);
      expect(rustNel.findings).toHaveLength(1);
      expect(rustNel.findings[0]!.found.startsWith('\u0085')).toBe(true);
      expect(rustNel.findings[0]!.found.endsWith('\u0085')).toBe(true);
      expect(rustAudit.findings.some((f) => f.rule === 'raw-color-literal')).toBe(true);
      expect(rustAudit.findings.some((f) => f.rule === 'hardcoded-radius')).toBe(true);
      expect(rustAudit.findings.some((f) => f.rule === 'inline-untokenized-style')).toBe(true);
    },
  );

  it('throws on nonexistent root identically on available engines', () => {
    const missing = path.join(os.tmpdir(), 'dss-definitely-does-not-exist-987654');
    expect(() => batchHashDirectory(missing, { forceEngine: 'js' })).toThrow(
      /ENOENT|no such file|does not exist|not a directory/i,
    );
    if (hasRustBinary) {
      expect(() => batchHashDirectory(missing, { forceEngine: 'rust' })).toThrow(
        /ENOENT|no such file|does not exist|not a directory|failed|invalid/i,
      );
    }
  });

  it('L2 regression: preserves __proto__ filename as an own enumerable key in JS fallback (and matches Rust)', () => {
    const dir = createTempDir('proto-key');
    writeFileSync(path.join(dir, '__proto__'), 'proto-file-content\n', 'utf8');
    writeFileSync(path.join(dir, 'normal.txt'), 'normal\n', 'utf8');

    const jsHash = batchHashDirectory(dir, { forceEngine: 'js' });
    expect(jsHash.fileCount).toBe(2);
    expect(Object.keys(jsHash.files)).toEqual(['__proto__', 'normal.txt']);
    expect(Object.prototype.hasOwnProperty.call(jsHash.files, '__proto__')).toBe(true);
    expect(jsHash.files['__proto__']?.bytes).toBe('proto-file-content\n'.length);

    if (hasRustBinary) {
      const rustHash = batchHashDirectory(dir, { forceEngine: 'rust' });
      expect(rustHash.fileCount).toBe(jsHash.fileCount);
      expect(Object.keys(rustHash.files)).toEqual(Object.keys(jsHash.files));
      expect(rustHash.files).toEqual(jsHash.files);
    }
  });

  it.runIf(hasRustBinary)(
    'L1 + L2 regression: 50-batch randomized Rust-vs-JS fuzz parity (including __proto__, U+0085 NEL, allowedHex NEL, and CRLF)',
    () => {
      let seed = 0x13579bdf;
      const nextInt = (max: number): number => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed % max;
      };

      const hexPool = ['#ff0055', '#123456', '#abc', '#ffffff', '#000000', '#0ea5e9'];
      const exts = ['.tsx', '.css', '.html', '.ts', '.txt'];

      for (let batch = 0; batch < 50; batch += 1) {
        const dir = createTempDir(`fuzz-${batch}-`);
        const fileCount = 2 + nextInt(4);

        if (batch % 5 === 0) {
          writeFileSync(path.join(dir, '__proto__'), `proto-batch-${batch}\r\n`, 'utf8');
        }

        for (let f = 0; f < fileCount; f += 1) {
          const ext = exts[nextInt(exts.length)]!;
          const sub = nextInt(2) === 0 ? '' : '중첩';
          if (sub) mkdirSync(path.join(dir, sub), { recursive: true });
          const fileName = `f_${f}_${nextInt(100)}${ext}`;
          const eol = nextInt(2) === 0 ? '\r\n' : '\n';
          const c1 = hexPool[nextInt(hexPool.length)]!;
          const c2 = hexPool[nextInt(hexPool.length)]!;
          const lines = [
            `  \u0085<div style="margin: ${4 + nextInt(20)}px; color: ${c1}">batch ${batch}</div>\u0085  `,
            `.box { color: ${c2}; border-radius: ${2 + nextInt(12)}px; }`,
            nextInt(3) === 0 ? `// token var(--dss-color-ink, ${c1})` : `const x = "${c1}";`,
          ];
          writeFileSync(path.join(dir, sub, fileName), lines.join(eol) + eol, 'utf8');
        }

        const rawAllowed = [
          ` \u0085${hexPool[nextInt(hexPool.length)]!}\u0085 `,
          `  ${hexPool[nextInt(hexPool.length)]!.replace(/^#/, '')}  `,
        ];

        const rustHash = batchHashDirectory(dir, { forceEngine: 'rust' });
        const jsHash = batchHashDirectory(dir, { forceEngine: 'js' });
        expect(rustHash.fileCount).toBe(jsHash.fileCount);
        expect(Object.keys(rustHash.files)).toEqual(Object.keys(jsHash.files));
        expect(rustHash.files).toEqual(jsHash.files);

        const rustLeaks = batchScanDirectoryLeaks(dir, { forceEngine: 'rust' });
        const jsLeaks = batchScanDirectoryLeaks(dir, { forceEngine: 'js' });
        expect(rustLeaks.filesScanned).toBe(jsLeaks.filesScanned);
        expect(rustLeaks.findings).toEqual(jsLeaks.findings);

        const rustAudit = batchAuditTokenViolations(dir, {
          forceEngine: 'rust',
          allowedHex: rawAllowed,
        });
        const jsAudit = batchAuditTokenViolations(dir, {
          forceEngine: 'js',
          allowedHex: rawAllowed,
        });
        expect(rustAudit.filesScanned).toBe(jsAudit.filesScanned);
        expect(rustAudit.findings).toEqual(jsAudit.findings);
      }
    },
  );

  it('M3 regression: matches Rust and pure-JS on UTF-8 BOM-prefixed secrets and short non-ASCII env values', () => {
    const dir = createTempDir('bom-unicode-parity');
    writeFileSync(path.join(dir, 'bom.env'), '\uFEFFAPI_KEY=live_9876543210abcdef\n', 'utf8');
    writeFileSync(
      path.join(dir, 'unicode.env'),
      [
        'API_KEY=가나다라',
        'API_KEY=🔑🔑🔑🔑',
        'API_KEY=가나다라마바사아',
        'API_KEY=🔑🔑🔑🔑🔑🔑🔑🔑',
      ].join('\n') + '\n',
      'utf8',
    );

    const jsLeaks = batchScanDirectoryLeaks(dir, { forceEngine: 'js' });
    expect(jsLeaks.filesScanned).toBe(2);
    expect(jsLeaks.findings.map((f) => ({ file: f.filePath, line: f.line, rule: f.rule }))).toEqual(
      [
        { file: 'bom.env', line: 1, rule: 'secret-env-token' },
        { file: 'unicode.env', line: 3, rule: 'secret-env-token' },
        { file: 'unicode.env', line: 4, rule: 'secret-env-token' },
      ],
    );

    if (hasRustBinary) {
      const rustLeaks = batchScanDirectoryLeaks(dir, { forceEngine: 'rust' });
      expect(rustLeaks.filesScanned).toBe(jsLeaks.filesScanned);
      expect(rustLeaks.findings).toEqual(jsLeaks.findings);
    }
  });

  it('R6 L3 regression: handles exclude entries containing literal commas with exact JS parity', () => {
    const dir = createTempDir('comma-exclude-parity');
    mkdirSync(path.join(dir, 'dir,comma'), { recursive: true });
    mkdirSync(path.join(dir, 'dir'), { recursive: true });
    mkdirSync(path.join(dir, 'comma'), { recursive: true });

    writeFileSync(
      path.join(dir, 'dir,comma', 'ignored.tsx'),
      'const a = "/Users/leak"; const c = "#ff0055";\n',
      'utf8',
    );
    writeFileSync(
      path.join(dir, 'dir', 'kept.tsx'),
      'const a = "/Users/kept-dir"; const c = "#ff0055";\n',
      'utf8',
    );
    writeFileSync(
      path.join(dir, 'comma', 'kept.tsx'),
      'const a = "/Users/kept-comma"; const c = "#112233";\n',
      'utf8',
    );

    const exclude = ['dir,comma'];

    const autoHash = batchHashDirectory(dir, { exclude });
    const jsHash = batchHashDirectory(dir, { exclude, forceEngine: 'js' });
    expect(autoHash.fileCount).toBe(2);
    expect(Object.keys(autoHash.files)).toEqual(['comma/kept.tsx', 'dir/kept.tsx']);
    expect(autoHash.files).toEqual(jsHash.files);

    const autoLeaks = batchScanDirectoryLeaks(dir, { exclude });
    const jsLeaks = batchScanDirectoryLeaks(dir, { exclude, forceEngine: 'js' });
    expect(autoLeaks.filesScanned).toBe(2);
    expect(autoLeaks.findings).toEqual(jsLeaks.findings);

    const autoAudit = batchAuditTokenViolations(dir, { exclude });
    const jsAudit = batchAuditTokenViolations(dir, { exclude, forceEngine: 'js' });
    expect(autoAudit.filesScanned).toBe(2);
    expect(autoAudit.findings).toEqual(jsAudit.findings);

    if (hasRustBinary) {
      const rustHash = batchHashDirectory(dir, { exclude, forceEngine: 'rust' });
      const rustLeaks = batchScanDirectoryLeaks(dir, { exclude, forceEngine: 'rust' });
      const rustAudit = batchAuditTokenViolations(dir, { exclude, forceEngine: 'rust' });
      expect(rustHash.files).toEqual(jsHash.files);
      expect(rustLeaks.findings).toEqual(jsLeaks.findings);
      expect(rustAudit.findings).toEqual(jsAudit.findings);
      expect(rustHash.engine).toBe('rust');
      expect(rustLeaks.engine).toBe('rust');
      expect(rustAudit.engine).toBe('rust');
    }
  });

  it.runIf(hasRustBinary)(
    'M15 regression: forceEngine="rust" natively executes dss-fast with comma-containing exclude entries and matches JS fallback',
    () => {
      const tmpDir = createTempDir('m15-comma-exclude-native');
      mkdirSync(path.join(tmpDir, 'dir,with,comma'), { recursive: true });
      mkdirSync(path.join(tmpDir, 'dir'), { recursive: true });
      mkdirSync(path.join(tmpDir, 'with'), { recursive: true });
      mkdirSync(path.join(tmpDir, 'comma'), { recursive: true });

      writeFileSync(
        path.join(tmpDir, 'dir,with,comma', 'excluded.ts'),
        'export const skip = 1;\n',
        'utf8',
      );
      writeFileSync(path.join(tmpDir, 'dir', 'a.ts'), 'export const a = 1;\n', 'utf8');
      writeFileSync(path.join(tmpDir, 'with', 'b.ts'), 'export const b = 2;\n', 'utf8');
      writeFileSync(path.join(tmpDir, 'comma', 'c.ts'), 'export const c = 3;\n', 'utf8');

      const rustRes = batchHashDirectory(tmpDir, {
        exclude: ['dir,with,comma'],
        forceEngine: 'rust',
      });
      const jsRes = batchHashDirectory(tmpDir, {
        exclude: ['dir,with,comma'],
        forceEngine: 'js',
      });

      expect(rustRes.engine).toBe('rust');
      expect(jsRes.engine).toBe('js-fallback');
      expect(rustRes.fileCount).toBe(3);
      expect(Object.keys(rustRes.files)).toEqual(['comma/c.ts', 'dir/a.ts', 'with/b.ts']);
      expect(rustRes.files).toEqual(jsRes.files);
    },
  );
});

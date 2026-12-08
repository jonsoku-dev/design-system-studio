import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Optional Native Rust Batch Accelerator Bridge (`native/dss-fast`)
 *
 * Design rationale (profile-first boundary):
 * - Multi-threaded directory-wide batch workloads (`hash-tree`, `scan-leaks`, `audit-tokens`)
 *   perform hundreds to thousands of file reads + SHA-256 / pattern scans across a tree.
 *   Dispatching the entire batch in a single child-process call amortizes process spawn cost
 *   (~3-6ms) across all files and utilizes every CPU core via `std::thread::scope`.
 * - Small single-call operations (single URN parsing, small graph BFS/DFS impact queries,
 *   or <100-file checks) intentionally remain in V8 TypeScript because child-process spawn +
 *   JSON serialization overhead exceeds V8 JIT execution time below the batch threshold.
 * - Reversibility: set `DSS_RUST_DISABLE=1` to force the pure-JS reference implementation
 *   immediately, or omit the compiled release binary (`native/dss-fast/target/release/dss-fast`)
 *   for automatic transparent fallback (`engine: 'js-fallback'`).
 */

export const DEFAULT_BATCH_EXCLUDES: readonly string[] = [
  'node_modules',
  '.git',
  'dist',
  'target',
  '.benchmark-workspace',
];

export type RustEngineMode = 'rust' | 'js-fallback';

export interface BatchDirectoryOptions {
  exclude?: readonly string[];
  forceEngine?: 'auto' | 'rust' | 'js';
  binaryPath?: string;
  repoRoot?: string;
  env?: NodeJS.ProcessEnv;
}

export interface BatchAuditTokensOptions extends BatchDirectoryOptions {
  allowedHex?: readonly string[];
}

export interface BatchHashFileEntry {
  sha256: string;
  bytes: number;
}

export interface BatchHashDirectoryResult {
  files: Record<string, BatchHashFileEntry>;
  fileCount: number;
  engine: RustEngineMode;
}

export interface BatchLeakFinding {
  filePath: string;
  line: number;
  code: 'ABSOLUTE_LOCAL_PATH' | 'SECRET_LEAK';
  rule: string;
  severity: 'error';
  matched: string;
}

export interface BatchScanLeaksResult {
  findings: BatchLeakFinding[];
  filesScanned: number;
  engine: RustEngineMode;
}

export interface BatchTokenAuditFinding {
  filePath: string;
  line: number;
  rule: 'raw-color-literal' | 'hardcoded-radius' | 'inline-untokenized-style';
  severity: 'error' | 'warning';
  found: string;
}

export interface BatchAuditTokensResult {
  findings: BatchTokenAuditFinding[];
  filesScanned: number;
  engine: RustEngineMode;
}

const UTF8_FATAL_DECODER = new TextDecoder('utf-8', { fatal: true });
const MAX_EXEC_BUFFER_BYTES = 256 * 1024 * 1024;

export function isRustDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env['DSS_RUST_DISABLE'];
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true';
}

export function resolveRustBinaryPath(options?: {
  binaryPath?: string;
  repoRoot?: string;
  env?: NodeJS.ProcessEnv;
}): string | null {
  if (options?.binaryPath) {
    return existsSync(options.binaryPath) ? options.binaryPath : null;
  }

  const env = options?.env ?? process.env;
  const envBin = env['DSS_RUST_BIN']?.trim();
  if (envBin && existsSync(envBin)) {
    return envBin;
  }

  const binaryName = process.platform === 'win32' ? 'dss-fast.exe' : 'dss-fast';
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates: string[] = [];

  if (options?.repoRoot) {
    candidates.push(
      path.join(options.repoRoot, 'native', 'dss-fast', 'target', 'release', binaryName),
      path.join(options.repoRoot, 'native', 'dss-fast', 'target', 'debug', binaryName),
    );
  }

  // Both packages/core-graph/src/rust-bridge.ts and packages/core-graph/dist/rust-bridge.js
  // sit three levels below the monorepo root. Never fall back to untrusted process.cwd().
  candidates.push(
    path.resolve(
      moduleDir,
      '..',
      '..',
      '..',
      'native',
      'dss-fast',
      'target',
      'release',
      binaryName,
    ),
    path.resolve(moduleDir, '..', '..', '..', 'native', 'dss-fast', 'target', 'debug', binaryName),
  );

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Compares two strings in Unicode scalar value (equivalently UTF-8 byte) order,
 * matching Rust `str::cmp` identically across ASCII, BMP (Korean/Japanese), and emoji.
 */
function compareUtf8(a: string, b: string): number {
  let ia = 0;
  let ib = 0;
  while (ia < a.length && ib < b.length) {
    const ca = a.codePointAt(ia)!;
    const cb = b.codePointAt(ib)!;
    if (ca !== cb) return ca < cb ? -1 : 1;
    ia += ca > 0xffff ? 2 : 1;
    ib += cb > 0xffff ? 2 : 1;
  }
  if (ia < a.length) return 1;
  if (ib < b.length) return -1;
  return 0;
}

function truncateChars(value: string, maxChars: number): string {
  let count = 0;
  let idx = 0;
  while (idx < value.length && count < maxChars) {
    const cp = value.codePointAt(idx)!;
    idx += cp > 0xffff ? 2 : 1;
    count += 1;
  }
  return idx < value.length ? value.slice(0, idx) : value;
}

function normalizeExcludes(exclude?: readonly string[]): Set<string> {
  if (exclude === undefined) {
    return new Set(DEFAULT_BATCH_EXCLUDES);
  }
  const set = new Set<string>();
  for (const entry of exclude) {
    const trimmed = entry.trim();
    if (trimmed.length > 0) {
      set.add(trimmed);
    }
  }
  return set;
}

function normalizeAllowedHex(allowedHex?: readonly string[]): Set<string> {
  const set = new Set<string>();
  if (!allowedHex) return set;
  for (const item of allowedHex) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    set.add(lower.startsWith('#') ? lower : `#${lower}`);
  }
  return set;
}

function assertDirectoryRoot(rootDir: string): void {
  const st = statSync(rootDir);
  if (!st.isDirectory()) {
    throw new Error(`Root path is not a directory: ${rootDir}`);
  }
}

interface WalkedEntry {
  relPath: string;
  fullPath: string;
}

function collectFilesRecursiveJs(rootDir: string, excludes: ReadonlySet<string>): WalkedEntry[] {
  assertDirectoryRoot(rootDir);
  const results: WalkedEntry[] = [];
  const stack: Array<{ relPrefix: string; dirPath: string }> = [
    { relPrefix: '', dirPath: rootDir },
  ];

  while (stack.length > 0) {
    const current = stack.pop()!;
    const entries = readdirSync(current.dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (excludes.has(entry.name)) {
        continue;
      }
      const relPath = current.relPrefix ? `${current.relPrefix}/${entry.name}` : entry.name;
      const fullPath = path.join(current.dirPath, entry.name);
      if (entry.isDirectory()) {
        stack.push({ relPrefix: relPath, dirPath: fullPath });
      } else if (entry.isFile()) {
        results.push({ relPath, fullPath });
      }
    }
  }

  results.sort((a, b) => compareUtf8(a.relPath, b.relPath));
  return results;
}

function decodeUtf8Text(buf: Buffer): string | null {
  const probeLen = Math.min(buf.length, 8192);
  for (let i = 0; i < probeLen; i += 1) {
    if (buf[i] === 0) return null;
  }
  try {
    return UTF8_FATAL_DECODER.decode(buf);
  } catch {
    return null;
  }
}

function isAsciiWordChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 95 // _
  );
}

function isSkTokenChar(code: number): boolean {
  return isAsciiWordChar(code) || code === 45; // -
}

function isAsciiAlphaNum(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function findSkTokenJs(line: string): string | null {
  if (line.length < 19) return null;
  let i = 0;
  while (i + 19 <= line.length) {
    if (line.startsWith('sk-', i)) {
      const boundaryOk = i === 0 || !isAsciiWordChar(line.charCodeAt(i - 1));
      if (boundaryOk) {
        let end = i + 3;
        while (end < line.length && isSkTokenChar(line.charCodeAt(end))) {
          end += 1;
        }
        if (end - (i + 3) >= 16) {
          return truncateChars(line.slice(i, end), 64);
        }
        i = end;
        continue;
      }
    }
    i += 1;
  }
  return null;
}

function findGhpTokenJs(line: string): string | null {
  if (line.length < 20) return null;
  let i = 0;
  while (i + 20 <= line.length) {
    if (line.startsWith('ghp_', i)) {
      const boundaryOk = i === 0 || !isAsciiWordChar(line.charCodeAt(i - 1));
      if (boundaryOk) {
        let end = i + 4;
        while (end < line.length && isAsciiAlphaNum(line.charCodeAt(end))) {
          end += 1;
        }
        if (end - (i + 4) >= 16) {
          return truncateChars(line.slice(i, end), 64);
        }
        i = end;
        continue;
      }
    }
    i += 1;
  }
  return null;
}

function findPrivateKeyHeaderJs(line: string): string | null {
  let searchFrom = 0;
  while (true) {
    const start = line.indexOf('BEGIN ', searchFrom);
    if (start < 0) return null;
    const afterBegin = start + 6;
    const pkPos = line.indexOf('PRIVATE KEY', afterBegin);
    if (pkPos >= 0 && pkPos - afterBegin <= 24) {
      let validMiddle = true;
      for (let i = afterBegin; i < pkPos; i += 1) {
        const c = line.charCodeAt(i);
        const ok = (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 32;
        if (!ok) {
          validMiddle = false;
          break;
        }
      }
      if (validMiddle) {
        return line.slice(start, pkPos + 'PRIVATE KEY'.length);
      }
    }
    searchFrom = afterBegin;
  }
}

const EXACT_SENSITIVE_ENV_KEYS = new Set([
  'API_KEY',
  'SECRET_KEY',
  'AUTH_TOKEN',
  'ACCESS_TOKEN',
  'PRIVATE_KEY',
  'DATABASE_URL',
  'AWS_SECRET_ACCESS_KEY',
]);

const SENSITIVE_ENV_SUFFIXES = [
  '_API_KEY',
  '_API_SECRET',
  '_SECRET_KEY',
  '_ACCESS_TOKEN',
  '_AUTH_TOKEN',
  '_PRIVATE_KEY',
  '_SECRET',
  '_TOKEN',
];

const PLACEHOLDER_ENV_PREFIXES = [
  'your_',
  'your-',
  'example',
  'placeholder',
  'changeme',
  'replace_',
  'dummy',
  'test_',
  'fake_',
  'xxx',
  '***',
];

function isSensitiveEnvKeyJs(key: string): boolean {
  if (EXACT_SENSITIVE_ENV_KEYS.has(key)) return true;
  for (const suffix of SENSITIVE_ENV_SUFFIXES) {
    if (key.endsWith(suffix)) return true;
  }
  return false;
}

function trimStartSpaceTab(value: string): string {
  let i = 0;
  while (i < value.length && (value.charCodeAt(i) === 32 || value.charCodeAt(i) === 9)) {
    i += 1;
  }
  return value.slice(i);
}

function trimSpaceTab(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && (value.charCodeAt(start) === 32 || value.charCodeAt(start) === 9)) {
    start += 1;
  }
  while (end > start && (value.charCodeAt(end - 1) === 32 || value.charCodeAt(end - 1) === 9)) {
    end -= 1;
  }
  return value.slice(start, end);
}

function findEnvSecretAssignmentJs(line: string): string | null {
  let rest = trimStartSpaceTab(line.replace(/^\uFEFF+/, ''));
  if (!rest || rest.startsWith('#') || rest.startsWith('//')) {
    return null;
  }
  if (rest.startsWith('export') && (rest[6] === ' ' || rest[6] === '\t')) {
    rest = trimStartSpaceTab(rest.slice(6));
  }

  let keyEnd = 0;
  while (keyEnd < rest.length) {
    const c = rest.charCodeAt(keyEnd);
    const ok = (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95;
    if (!ok) break;
    keyEnd += 1;
  }
  if (keyEnd === 0) return null;

  const key = rest.slice(0, keyEnd);
  if (!isSensitiveEnvKeyJs(key)) return null;

  const afterKey = trimStartSpaceTab(rest.slice(keyEnd));
  if (!afterKey.startsWith('=')) return null;

  let val = trimSpaceTab(afterKey.slice(1));
  if (
    val.length >= 2 &&
    ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
  ) {
    val = val.slice(1, -1);
  }

  if (Array.from(val).length < 8) return null;
  if (val.includes(' ') || val.includes('\t')) return null;
  if (
    val.startsWith('$') ||
    val.startsWith('<') ||
    val.startsWith('{') ||
    val.startsWith('process.env') ||
    val.startsWith('import.meta')
  ) {
    return null;
  }

  const lowerVal = val.toLowerCase();
  for (const prefix of PLACEHOLDER_ENV_PREFIXES) {
    if (lowerVal.startsWith(prefix)) return null;
  }

  return truncateChars(`${key}=${val}`, 64);
}

const UNIX_PATH_RULES: ReadonlyArray<readonly [string, string]> = [
  ['unix-users-path', '/Users/'],
  ['unix-home-path', '/home/'],
  ['unix-private-var-path', '/private/var/'],
  ['unix-private-tmp-path', '/private/tmp/'],
  ['unix-volumes-path', '/Volumes/'],
  ['unix-root-path', '/root/'],
];

const WINDOWS_ESCAPED_USERS_RE = /[A-Za-z]:\\\\users/i;
const WINDOWS_RAW_USERS_RE = /[A-Za-z]:\\users/i;
const WINDOWS_SLASH_USERS_RE = /[A-Za-z]:\/users/i;

function scanTextLeaksJs(relPath: string, text: string, out: BatchLeakFinding[]): void {
  const normalizedText = text.replace(/^\uFEFF+/, '');
  const lines = normalizedText.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx]!;
    if (line.length === 0) continue;
    const lineNum = idx + 1;

    for (const [rule, needle] of UNIX_PATH_RULES) {
      if (line.includes(needle)) {
        out.push({
          filePath: relPath,
          line: lineNum,
          code: 'ABSOLUTE_LOCAL_PATH',
          rule,
          severity: 'error',
          matched: needle,
        });
      }
    }

    const winEsc = WINDOWS_ESCAPED_USERS_RE.exec(line);
    if (winEsc) {
      out.push({
        filePath: relPath,
        line: lineNum,
        code: 'ABSOLUTE_LOCAL_PATH',
        rule: 'windows-escaped-users-path',
        severity: 'error',
        matched: winEsc[0],
      });
    }

    const winRaw = WINDOWS_RAW_USERS_RE.exec(line);
    if (winRaw) {
      out.push({
        filePath: relPath,
        line: lineNum,
        code: 'ABSOLUTE_LOCAL_PATH',
        rule: 'windows-raw-users-path',
        severity: 'error',
        matched: winRaw[0],
      });
    }

    const winSlash = WINDOWS_SLASH_USERS_RE.exec(line);
    if (winSlash) {
      out.push({
        filePath: relPath,
        line: lineNum,
        code: 'ABSOLUTE_LOCAL_PATH',
        rule: 'windows-slash-users-path',
        severity: 'error',
        matched: winSlash[0],
      });
    }

    const sk = findSkTokenJs(line);
    if (sk !== null) {
      out.push({
        filePath: relPath,
        line: lineNum,
        code: 'SECRET_LEAK',
        rule: 'secret-sk-token',
        severity: 'error',
        matched: sk,
      });
    }

    const ghp = findGhpTokenJs(line);
    if (ghp !== null) {
      out.push({
        filePath: relPath,
        line: lineNum,
        code: 'SECRET_LEAK',
        rule: 'secret-ghp-token',
        severity: 'error',
        matched: ghp,
      });
    }

    const privKey = findPrivateKeyHeaderJs(line);
    if (privKey !== null) {
      out.push({
        filePath: relPath,
        line: lineNum,
        code: 'SECRET_LEAK',
        rule: 'secret-private-key',
        severity: 'error',
        matched: privKey,
      });
    }

    const envSecret = findEnvSecretAssignmentJs(line);
    if (envSecret !== null) {
      out.push({
        filePath: relPath,
        line: lineNum,
        code: 'SECRET_LEAK',
        rule: 'secret-env-token',
        severity: 'error',
        matched: envSecret,
      });
    }
  }
}

const AUDIT_EXTENSIONS = new Set(['.tsx', '.jsx', '.ts', '.css', '.html']);
const RAW_HEX_RE = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
const HARDCODED_RADIUS_RE = /border-?[rR]adius[ \t\x0b\x0c]*[:=][ \t\x0b\x0c]*['"]?\d+px/;
const JSX_INLINE_STYLE_RE =
  /style=\{\{[^}]*(?:padding|margin|background|color)[ \t\x0b\x0c]*:[ \t\x0b\x0c]*['"](?!var\(--dss-)/i;
const HTML_INLINE_STYLE_RE =
  /style=(?:"[^"]*(?:padding|margin|background|color)[ \t\x0b\x0c]*:[ \t\x0b\x0c]*(?!var\(--dss-)[^"; \t\x0b\x0c][^"]*"|'[^']*(?:padding|margin|background|color)[ \t\x0b\x0c]*:[ \t\x0b\x0c]*(?!var\(--dss-)[^'; \t\x0b\x0c][^']*')/i;

function hasAuditExtension(relPath: string): boolean {
  const dot = relPath.lastIndexOf('.');
  if (dot < 0) return false;
  return AUDIT_EXTENSIONS.has(relPath.slice(dot).toLowerCase());
}

function auditTextTokensJs(
  relPath: string,
  text: string,
  allowedHex: ReadonlySet<string>,
  out: BatchTokenAuditFinding[],
): void {
  if (relPath.endsWith('tokens.css') || relPath.endsWith('tokens.dtcg.json')) {
    return;
  }

  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx]!;
    if (line.length === 0) continue;
    const lineNum = idx + 1;

    if (!line.includes('--dss-')) {
      RAW_HEX_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = RAW_HEX_RE.exec(line)) !== null) {
        const raw = match[0];
        if (!allowedHex.has(raw.toLowerCase())) {
          out.push({
            filePath: relPath,
            line: lineNum,
            rule: 'raw-color-literal',
            severity: 'error',
            found: raw,
          });
        }
      }
    }

    if (!line.includes('var(--dss-radius')) {
      const radiusMatch = HARDCODED_RADIUS_RE.exec(line);
      if (radiusMatch) {
        out.push({
          filePath: relPath,
          line: lineNum,
          rule: 'hardcoded-radius',
          severity: 'warning',
          found: radiusMatch[0],
        });
      }
    }

    if (JSX_INLINE_STYLE_RE.test(line) || HTML_INLINE_STYLE_RE.test(line)) {
      out.push({
        filePath: relPath,
        line: lineNum,
        rule: 'inline-untokenized-style',
        severity: 'warning',
        found: truncateChars(line.trim(), 80),
      });
    }
  }
}

function invokeRustJson<T>(
  subcommand: 'hash-tree' | 'scan-leaks' | 'audit-tokens',
  rootDir: string,
  options: BatchAuditTokensOptions | undefined,
): T | null {
  const mode = options?.forceEngine ?? 'auto';
  if (mode === 'js') return null;
  if (mode === 'auto' && isRustDisabled(options?.env)) return null;

  const binPath = resolveRustBinaryPath({
    binaryPath: options?.binaryPath,
    repoRoot: options?.repoRoot,
    env: options?.env,
  });

  if (!binPath) {
    if (mode === 'rust') {
      throw new Error(
        'Rust accelerator binary (dss-fast) was requested with forceEngine="rust" but could not be found.',
      );
    }
    return null;
  }

  const args: string[] = [subcommand, '--root', rootDir];
  if (options?.exclude !== undefined) {
    const trimmedEntries = options.exclude
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    if (trimmedEntries.length === 0) {
      args.push('--exclude', '');
    } else {
      for (const entry of trimmedEntries) {
        args.push('--exclude-item', entry);
      }
    }
  }
  if (subcommand === 'audit-tokens' && options?.allowedHex && options.allowedHex.length > 0) {
    args.push('--allowed-hex', options.allowedHex.join(','));
  }

  try {
    const stdout = execFileSync(binPath, args, {
      encoding: 'utf8',
      maxBuffer: MAX_EXEC_BUFFER_BYTES,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(stdout) as T;
  } catch (err) {
    if (mode === 'rust') {
      throw err;
    }
    return null;
  }
}

export function batchHashDirectory(
  rootDir: string,
  options?: BatchDirectoryOptions,
): BatchHashDirectoryResult {
  assertDirectoryRoot(rootDir);

  const rustResult = invokeRustJson<{
    files: Record<string, BatchHashFileEntry>;
    fileCount: number;
  }>('hash-tree', rootDir, options);

  if (rustResult !== null) {
    const files = Object.create(null) as Record<string, BatchHashFileEntry>;
    for (const [key, entry] of Object.entries(rustResult.files)) {
      Object.defineProperty(files, key, {
        value: entry,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return {
      files,
      fileCount: rustResult.fileCount,
      engine: 'rust',
    };
  }

  const excludes = normalizeExcludes(options?.exclude);
  const walked = collectFilesRecursiveJs(rootDir, excludes);
  const files = Object.create(null) as Record<string, BatchHashFileEntry>;

  for (const entry of walked) {
    const buf = readFileSync(entry.fullPath);
    Object.defineProperty(files, entry.relPath, {
      value: {
        sha256: createHash('sha256').update(buf).digest('hex'),
        bytes: buf.length,
      },
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return {
    files,
    fileCount: walked.length,
    engine: 'js-fallback',
  };
}

export function batchScanDirectoryLeaks(
  rootDir: string,
  options?: BatchDirectoryOptions,
): BatchScanLeaksResult {
  assertDirectoryRoot(rootDir);

  const rustResult = invokeRustJson<{
    findings: BatchLeakFinding[];
    filesScanned: number;
  }>('scan-leaks', rootDir, options);

  if (rustResult !== null) {
    return {
      findings: rustResult.findings,
      filesScanned: rustResult.filesScanned,
      engine: 'rust',
    };
  }

  const excludes = normalizeExcludes(options?.exclude);
  const walked = collectFilesRecursiveJs(rootDir, excludes);
  const findings: BatchLeakFinding[] = [];
  let filesScanned = 0;

  for (const entry of walked) {
    const buf = readFileSync(entry.fullPath);
    const text = decodeUtf8Text(buf);
    if (text === null) continue;
    filesScanned += 1;
    scanTextLeaksJs(entry.relPath, text, findings);
  }

  findings.sort(
    (a, b) =>
      compareUtf8(a.filePath, b.filePath) ||
      a.line - b.line ||
      compareUtf8(a.code, b.code) ||
      compareUtf8(a.rule, b.rule) ||
      compareUtf8(a.matched, b.matched),
  );

  return {
    findings,
    filesScanned,
    engine: 'js-fallback',
  };
}

export function batchAuditTokenViolations(
  rootDir: string,
  options?: BatchAuditTokensOptions,
): BatchAuditTokensResult {
  assertDirectoryRoot(rootDir);

  const rustResult = invokeRustJson<{
    findings: BatchTokenAuditFinding[];
    filesScanned: number;
  }>('audit-tokens', rootDir, options);

  if (rustResult !== null) {
    return {
      findings: rustResult.findings,
      filesScanned: rustResult.filesScanned,
      engine: 'rust',
    };
  }

  const excludes = normalizeExcludes(options?.exclude);
  const allowedHex = normalizeAllowedHex(options?.allowedHex);
  const walked = collectFilesRecursiveJs(rootDir, excludes);
  const findings: BatchTokenAuditFinding[] = [];
  let filesScanned = 0;

  for (const entry of walked) {
    if (!hasAuditExtension(entry.relPath)) continue;
    const buf = readFileSync(entry.fullPath);
    const text = decodeUtf8Text(buf);
    if (text === null) continue;
    filesScanned += 1;
    auditTextTokensJs(entry.relPath, text, allowedHex, findings);
  }

  findings.sort(
    (a, b) =>
      compareUtf8(a.filePath, b.filePath) ||
      a.line - b.line ||
      compareUtf8(a.rule, b.rule) ||
      compareUtf8(a.severity, b.severity) ||
      compareUtf8(a.found, b.found),
  );

  return {
    findings,
    filesScanned,
    engine: 'js-fallback',
  };
}

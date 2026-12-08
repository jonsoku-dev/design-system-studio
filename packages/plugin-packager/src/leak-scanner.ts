import path from 'node:path';
import type { LeakScanResult, LeakViolation, ZipArchiveEntry } from './types.js';
import { readZipEntries } from './zip-builder.js';

const TEXT_EXTENSIONS = new Set([
  '.mjs',
  '.js',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.json',
  '.md',
  '.txt',
  '.css',
  '.scss',
  '.html',
  '.svg',
  '.yml',
  '.yaml',
  '.sh',
  '.toml',
  '.xml',
  '.csv',
  '.tsv',
  '.env',
]);

const TEXT_BASENAMES = new Set(['LICENSE', 'VERSION', 'README', 'NOTICE']);

const ALLOWED_LICENSE_METADATA_FILES = new Set([
  'runtime/knowledge/v1.0.0/licenses.json',
  'runtime/knowledge/v1.0.0/catalog.json',
  'runtime/knowledge/v1.0.0/analyses.json',
  'runtime/knowledge/v1.0.0/comparisons.json',
  'runtime/knowledge/v1.0.0/knowledge-graph.json',
]);

const FORBIDDEN_PATH_RULES: ReadonlyArray<{ ruleId: string; regex: RegExp; detail: string }> = [
  {
    ruleId: 'FORBIDDEN_BENCHMARK_WORKSPACE',
    regex: /(^|\/)\.benchmark-workspace(\/|$)/i,
    detail: 'Raw benchmark workspace directory must never be packaged.',
  },
  {
    ruleId: 'FORBIDDEN_INTERVIEW_DOCS',
    regex: /(^|\/)(docs\/interview(\/|$)|users\.md$|round-[1-4]\.md$)/i,
    detail: 'Private interview source records must not be packaged in distribution archives.',
  },
  {
    ruleId: 'FORBIDDEN_AUDIT_ARTIFACTS',
    regex: /(^|\/)(\.audit(\/|$)|decisions\.tsv$)/i,
    detail: 'Internal audit/decision logs must not be packaged.',
  },
  {
    ruleId: 'FORBIDDEN_DOTENV',
    regex: /(^|\/)\.env($|\.)/i,
    detail: 'Dotenv secret files must never be packaged.',
  },
  {
    ruleId: 'FORBIDDEN_RAW_OSS_TREE',
    regex:
      /(^|\/)(node_modules\/|\.git\/|__MACOSX\/|\.DS_Store$|radix-ui\/|tailwindlabs\/|shadcn-ui\/|material-ui\/|seed-design\/|magicui\/|astryx\/|toss-tds\/|line-design-system\/)/i,
    detail:
      'Raw cloned OSS repositories, node_modules, VCS metadata, or macOS junk must not be packaged.',
  },
  {
    ruleId: 'FORBIDDEN_RESTRICTED_PROPRIETARY_ASSET',
    regex:
      /(toss[-_]?tds|@toss\/|line[-_]?design[-_]?system).*\.(tsx|ts|jsx|js|mjs|css|scss|svg|png|woff2?|ttf)$/i,
    detail:
      'Copied restricted Toss TDS or LINE Design System code/assets are strictly forbidden (Q44).',
  },
  {
    ruleId: 'FORBIDDEN_VISUAL_EVIDENCE_SCREENSHOT',
    regex: /(^|\/)(visual-evidence\/|docs\/release\/|.*-(desktop|mobile)\.png$)/i,
    detail:
      'Verification screenshots and release evidence artifacts must stay outside plugin .zip archives.',
  },
];

const FORBIDDEN_CONTENT_RULES: ReadonlyArray<{ ruleId: string; regex: RegExp; detail: string }> = [
  {
    ruleId: 'LEAK_ABSOLUTE_MACHINE_PATH',
    regex:
      /(\/Users\/[^\s"'`<>)]+|\/home\/[^\s"'`<>)]+|\/private\/var\/[^\s"'`<>)]+|\/private\/tmp\/[^\s"'`<>)]+|\/Volumes\/[^\s"'`<>)]+|\/root\/[^\s"'`<>)]+|[cC]:\\{1,2}[uU]sers\\{1,2}[^\s"'`<>)]+|[cC]:\/[uU]sers\/[^\s"'`<>)]+)/,
    detail: 'Absolute local machine path detected inside archive content.',
  },
  {
    ruleId: 'LEAK_BENCHMARK_WORKSPACE_REF',
    regex: /\.benchmark-workspace(?:\/|\\\\|\\)[A-Za-z0-9._-]+/,
    detail:
      'Reference to a concrete local .benchmark-workspace/<repo> path detected inside archive content.',
  },
  {
    ruleId: 'LEAK_INTERVIEW_PRIVATE_CONTENT',
    regex:
      /(docs\/interview\/(users|round-[1-4]|graph)|인터뷰 종료 · 4개 라운드|사용자 승인 U[1-5]|orca_session_id:)/,
    detail: 'Private interview or internal orchestration session reference detected.',
  },
  {
    ruleId: 'LEAK_AUDIT_OR_DECISIONS',
    regex: /(^|[\s"'`/])(\.audit\/|decisions\.tsv)([\s"'`]|$)/,
    detail: 'Internal .audit/ or decisions.tsv reference detected.',
  },
  {
    ruleId: 'LEAK_SECRET_OR_PRIVATE_KEY',
    regex:
      /(-----BEGIN [A-Z ]*PRIVATE KEY-----|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})/,
    detail: 'Potential credential, API token, or private key material detected.',
  },
  {
    ruleId: 'LEAK_RESTRICTED_PROPRIETARY_CODE',
    regex:
      /(from\s+['"]@toss\/tds|import\s+[^;\n]+@toss\/tds|@toss\/tds-mobile|from\s+['"]@line\/design-system|Copyright\s+\(c\)\s+\d{4}\s+Viva Republica|Copyright\s+\(c\)\s+\d{4}\s+LINE Corporation)/i,
    detail: 'Copied restricted Toss TDS or LINE Design System code/copyright detected (Q44).',
  },
];

function isTextEntry(entry: ZipArchiveEntry): boolean {
  const base = path.posix.basename(entry.archivePath);
  if (TEXT_BASENAMES.has(base)) return true;
  const ext = path.posix.extname(entry.archivePath).toLowerCase();
  if (TEXT_EXTENSIONS.has(ext)) return true;
  // Detect NUL bytes to avoid scanning binary PNG/etc.
  const sampleLen = Math.min(entry.content.length, 512);
  for (let i = 0; i < sampleLen; i += 1) {
    if (entry.content[i] === 0) return false;
  }
  return entry.content.length > 0;
}

function makeSnippet(text: string, index: number, matchLen: number): string {
  const start = Math.max(0, index - 30);
  const end = Math.min(text.length, index + matchLen + 30);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

function verifyRestrictedLicenseBoundary(
  archivePath: string,
  text: string,
  violations: LeakViolation[],
): boolean {
  if (archivePath !== 'runtime/knowledge/v1.0.0/licenses.json') {
    return false;
  }
  try {
    const parsed = JSON.parse(text) as Array<Record<string, unknown>>;
    if (!Array.isArray(parsed)) {
      violations.push({
        ruleId: 'INVALID_LICENSES_JSON',
        severity: 'error',
        archivePath,
        detail: 'licenses.json must be a JSON array.',
      });
      return false;
    }
    const restrictedSlugs = ['toss-tds', 'line-design-system'];
    for (const slug of restrictedSlugs) {
      const entry = parsed.find((item) => item['slug'] === slug);
      if (entry) {
        if (entry['redistributionAllowed'] !== false) {
          violations.push({
            ruleId: 'RESTRICTED_SOURCE_MISLABELED',
            severity: 'error',
            archivePath,
            detail: `Restricted source "${slug}" must have redistributionAllowed: false.`,
          });
        }
        const guard = entry['guardRules'] as Record<string, unknown> | undefined;
        if (
          guard &&
          (guard['allowSourceCodeCopy'] !== false || guard['allowAssetRedistribution'] !== false)
        ) {
          violations.push({
            ruleId: 'RESTRICTED_SOURCE_GUARD_RELAXED',
            severity: 'error',
            archivePath,
            detail: `Restricted source "${slug}" must keep allowSourceCodeCopy=false and allowAssetRedistribution=false.`,
          });
        }
      }
    }
    return true;
  } catch (err) {
    violations.push({
      ruleId: 'INVALID_LICENSES_JSON',
      severity: 'error',
      archivePath,
      detail: `Failed to parse licenses.json: ${err instanceof Error ? err.message : String(err)}`,
    });
    return false;
  }
}

/**
 * Inspects actual `.zip` archive bytes (every entry path + inflated text contents)
 * and fails if any forbidden local path, private interview data, raw OSS tree,
 * secret, audit file, or restricted Toss/LINE code/asset appears.
 */
export function scanZipArchiveForLeaks(
  zipInput: Buffer | string,
  archiveLabel = typeof zipInput === 'string' ? path.basename(zipInput) : 'in-memory.zip',
): LeakScanResult {
  const entries = readZipEntries(zipInput);
  const violations: LeakViolation[] = [];
  let scannedTextEntries = 0;
  let scannedTextBytes = 0;
  let licenseBoundaryVerified = false;

  for (const entry of entries) {
    const relPath = entry.archivePath;

    for (const pathRule of FORBIDDEN_PATH_RULES) {
      if (pathRule.regex.test(relPath)) {
        violations.push({
          ruleId: pathRule.ruleId,
          severity: 'error',
          archivePath: relPath,
          detail: pathRule.detail,
        });
      }
    }

    if (!isTextEntry(entry)) {
      continue;
    }

    scannedTextEntries += 1;
    scannedTextBytes += entry.content.length;
    const text = entry.content.toString('utf8');

    if (ALLOWED_LICENSE_METADATA_FILES.has(relPath)) {
      if (verifyRestrictedLicenseBoundary(relPath, text, violations)) {
        licenseBoundaryVerified = true;
      }
    }

    for (const contentRule of FORBIDDEN_CONTENT_RULES) {
      const match = contentRule.regex.exec(text);
      if (match) {
        violations.push({
          ruleId: contentRule.ruleId,
          severity: 'error',
          archivePath: relPath,
          detail: contentRule.detail,
          snippet: makeSnippet(text, match.index, match[0].length),
        });
      }
    }
  }

  return {
    passed: violations.length === 0,
    archiveLabel,
    scannedEntries: entries.length,
    scannedTextEntries,
    scannedTextBytes,
    licenseBoundaryVerified,
    violations,
  };
}

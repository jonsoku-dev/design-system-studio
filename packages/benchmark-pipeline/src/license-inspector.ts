import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  LicenseClassification,
  LicenseGuardRules,
  LicenseInspectionResult,
  OssRepoBenchmarkTarget,
  RestrictedReferenceTarget,
} from './types.js';

const LICENSE_FILE_CANDIDATES_LOWER = new Set([
  'license',
  'license.md',
  'license.txt',
  'licence',
  'licence.md',
  'licence.txt',
  'copying',
  'copying.md',
  'copying.txt',
]);

interface LicenseMatch {
  spdxId: string;
  licenseName: string;
  permissive: boolean;
}

const PERMISSIVE_SPDX_MAP: Record<string, { spdxId: string; licenseName: string }> = {
  MIT: { spdxId: 'MIT', licenseName: 'MIT License' },
  'APACHE-2.0': { spdxId: 'Apache-2.0', licenseName: 'Apache License 2.0' },
  'BSD-3-CLAUSE': { spdxId: 'BSD-3-Clause', licenseName: 'BSD 3-Clause License' },
  'BSD-2-CLAUSE': { spdxId: 'BSD-2-Clause', licenseName: 'BSD 2-Clause License' },
  ISC: { spdxId: 'ISC', licenseName: 'ISC License' },
  '0BSD': { spdxId: '0BSD', licenseName: 'BSD Zero Clause License' },
  UNLICENSE: { spdxId: 'Unlicense', licenseName: 'The Unlicense' },
  'CC0-1.0': { spdxId: 'CC0-1.0', licenseName: 'Creative Commons Zero v1.0 Universal' },
};

const SINGLE_LICENSE_ALIASES: Record<string, { spdxId: string; licenseName: string }> = {
  'MIT LICENSE': PERMISSIVE_SPDX_MAP.MIT!,
  'APACHE 2.0': PERMISSIVE_SPDX_MAP['APACHE-2.0']!,
  'APACHE LICENSE 2.0': PERMISSIVE_SPDX_MAP['APACHE-2.0']!,
  'BSD 3-CLAUSE': PERMISSIVE_SPDX_MAP['BSD-3-CLAUSE']!,
  'BSD 2-CLAUSE': PERMISSIVE_SPDX_MAP['BSD-2-CLAUSE']!,
};

const RESTRICTIVE_EXCEPTION_REGEX =
  /(?:noncommercial|non-commercial|commercial|proprietary|restricted|nc(?:-|$))/i;

type SpdxToken =
  | { type: 'LPAREN' }
  | { type: 'RPAREN' }
  | { type: 'AND' }
  | { type: 'OR' }
  | { type: 'WITH' }
  | { type: 'IDENT'; value: string };

function tokenizeSpdxExpression(expr: string): SpdxToken[] | null {
  const tokens: SpdxToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'LPAREN' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN' });
      i += 1;
      continue;
    }
    let start = i;
    while (i < expr.length && !/[\s()]/.test(expr[i]!)) {
      i += 1;
    }
    const word = expr.slice(start, i);
    const upper = word.toUpperCase();
    if (upper === 'AND') {
      tokens.push({ type: 'AND' });
    } else if (upper === 'OR') {
      tokens.push({ type: 'OR' });
    } else if (upper === 'WITH') {
      tokens.push({ type: 'WITH' });
    } else {
      tokens.push({ type: 'IDENT', value: word });
    }
  }
  return tokens.length > 0 ? tokens : null;
}

function classifyAtomicSpdxId(atom: string): LicenseMatch {
  const cleaned = atom.trim().replace(/\+$/, '');
  const upper = cleaned.toUpperCase();
  const exact = PERMISSIVE_SPDX_MAP[upper];
  if (exact) {
    return {
      spdxId: exact.spdxId,
      licenseName: exact.licenseName,
      permissive: true,
    };
  }
  if (
    upper === 'UNLICENSED' ||
    upper === 'PROPRIETARY' ||
    upper === 'COMMERCIAL' ||
    upper.startsWith('SEE')
  ) {
    return {
      spdxId: 'PROPRIETARY',
      licenseName: cleaned,
      permissive: false,
    };
  }
  return {
    spdxId: cleaned,
    licenseName: cleaned,
    permissive: false,
  };
}

export function evaluateSpdxExpression(fieldValue: string): LicenseMatch | null {
  const normalized = fieldValue.trim();
  if (!normalized) return null;

  // Handle legacy human-readable single license names (no compound operators/parens)
  const upperWhole = normalized.toUpperCase();
  if (SINGLE_LICENSE_ALIASES[upperWhole]) {
    const alias = SINGLE_LICENSE_ALIASES[upperWhole]!;
    return {
      spdxId: alias.spdxId,
      licenseName: alias.licenseName,
      permissive: true,
    };
  }
  if (/^SEE\s+LICENSE\s+IN\s+/i.test(normalized)) {
    return {
      spdxId: 'PROPRIETARY',
      licenseName: normalized,
      permissive: false,
    };
  }

  const tokens = tokenizeSpdxExpression(normalized);
  if (!tokens) return null;

  let pos = 0;

  const parseOr = (): { permissive: boolean; spdxId: string; licenseName: string } | null => {
    let left = parseAnd();
    if (!left) return null;
    while (pos < tokens.length && tokens[pos]?.type === 'OR') {
      pos += 1;
      const right = parseAnd();
      if (!right) return null;
      left = {
        permissive: left.permissive || right.permissive,
        spdxId: `${left.spdxId} OR ${right.spdxId}`,
        licenseName: `${left.licenseName} OR ${right.licenseName}`,
      };
    }
    return left;
  };

  const parseAnd = (): { permissive: boolean; spdxId: string; licenseName: string } | null => {
    let left = parseWith();
    if (!left) return null;
    while (pos < tokens.length && tokens[pos]?.type === 'AND') {
      pos += 1;
      const right = parseWith();
      if (!right) return null;
      // AND is permissive ONLY if ALL constituent expressions are permissive
      left = {
        permissive: left.permissive && right.permissive,
        spdxId: `${left.spdxId} AND ${right.spdxId}`,
        licenseName: `${left.licenseName} AND ${right.licenseName}`,
      };
    }
    return left;
  };

  const parseWith = (): { permissive: boolean; spdxId: string; licenseName: string } | null => {
    const base = parsePrimary();
    if (!base) return null;
    if (pos < tokens.length && tokens[pos]?.type === 'WITH') {
      pos += 1;
      const excTok = tokens[pos];
      if (!excTok || excTok.type !== 'IDENT') return null;
      pos += 1;
      const exceptionPermissive = !RESTRICTIVE_EXCEPTION_REGEX.test(excTok.value);
      return {
        permissive: base.permissive && exceptionPermissive,
        spdxId: `${base.spdxId} WITH ${excTok.value}`,
        licenseName: `${base.licenseName} WITH ${excTok.value}`,
      };
    }
    return base;
  };

  const parsePrimary = (): { permissive: boolean; spdxId: string; licenseName: string } | null => {
    const tok = tokens[pos];
    if (!tok) return null;
    if (tok.type === 'LPAREN') {
      pos += 1;
      const inner = parseOr();
      if (!inner || tokens[pos]?.type !== 'RPAREN') return null;
      pos += 1;
      return {
        permissive: inner.permissive,
        spdxId: `(${inner.spdxId})`,
        licenseName: `(${inner.licenseName})`,
      };
    }
    if (tok.type === 'IDENT') {
      pos += 1;
      return classifyAtomicSpdxId(tok.value);
    }
    return null;
  };

  const parsed = parseOr();
  if (!parsed || pos !== tokens.length) {
    // Malformed or unparseable SPDX expression fails closed as non-permissive
    return {
      spdxId: normalized,
      licenseName: normalized,
      permissive: false,
    };
  }

  return parsed;
}

function detectLicenseFromSpdxField(fieldValue: string): LicenseMatch | null {
  return evaluateSpdxExpression(fieldValue);
}

export function detectLicenseFromText(text: string): LicenseMatch | null {
  const sample = text.slice(0, 8000);
  const lower = sample.toLowerCase();

  if (
    lower.includes('permission is hereby granted, free of charge') &&
    (lower.includes('mit license') || lower.includes('without restriction'))
  ) {
    return { spdxId: 'MIT', licenseName: 'MIT License', permissive: true };
  }
  if (
    lower.includes('apache license') &&
    (lower.includes('version 2.0') || lower.includes('apache.org/licenses/license-2.0'))
  ) {
    return { spdxId: 'Apache-2.0', licenseName: 'Apache License 2.0', permissive: true };
  }
  if (
    lower.includes('redistribution and use in source and binary forms') &&
    lower.includes('neither the name of')
  ) {
    return { spdxId: 'BSD-3-Clause', licenseName: 'BSD 3-Clause License', permissive: true };
  }
  if (
    lower.includes('redistribution and use in source and binary forms') &&
    lower.includes('redistributions in binary form')
  ) {
    return { spdxId: 'BSD-2-Clause', licenseName: 'BSD 2-Clause License', permissive: true };
  }
  if (
    lower.includes('isc license') ||
    lower.includes('permission to use, copy, modify, and/or distribute this software for any purpose with or without fee')
  ) {
    return { spdxId: 'ISC', licenseName: 'ISC License', permissive: true };
  }
  if (lower.includes('gnu general public license') || lower.includes('gnu lesser general public license')) {
    return { spdxId: 'GPL-Family', licenseName: 'GNU GPL/LGPL License', permissive: false };
  }
  if (lower.includes('mozilla public license')) {
    return { spdxId: 'MPL-2.0', licenseName: 'Mozilla Public License 2.0', permissive: false };
  }
  if (lower.includes('all rights reserved') && !lower.includes('free of charge')) {
    return { spdxId: 'PROPRIETARY', licenseName: 'Proprietary / Restricted', permissive: false };
  }
  return null;
}

function extractCopyrightNotice(text: string): string | undefined {
  const lines = text.split(/\r?\n/).slice(0, 60);
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^copyright\s*(?:\(c\)|©|\d{4})/i.test(trimmed) || /^©\s*\d{4}/.test(trimmed)) {
      return trimmed.slice(0, 200);
    }
  }
  return undefined;
}

interface ManifestLicenseEntry {
  relPath: string;
  licenseField: string;
  match: LicenseMatch;
}

const SKIPPED_PACKAGE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'fixtures',
  '__fixtures__',
]);

function extractLicenseFieldFromPkgJson(pkgPath: string): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { license?: unknown };
    if (typeof pkg.license === 'string' && pkg.license.trim().length > 0) {
      return pkg.license.trim();
    }
    if (pkg.license && typeof pkg.license === 'object') {
      const typeField = (pkg.license as { type?: unknown }).type;
      if (typeof typeField === 'string' && typeField.trim().length > 0) {
        return typeField.trim();
      }
    }
  } catch {
    // Ignore malformed package.json and continue checking license files
  }
  return undefined;
}

function collectPackageManifestLicenses(repoDir: string): {
  rootLicenseField?: string;
  rootMatch: LicenseMatch | null;
  subPackageEntries: ManifestLicenseEntry[];
} {
  const rootPkgPath = path.join(repoDir, 'package.json');
  const rootLicenseField = existsSync(rootPkgPath)
    ? extractLicenseFieldFromPkgJson(rootPkgPath)
    : undefined;
  const rootMatch = rootLicenseField ? detectLicenseFromSpdxField(rootLicenseField) : null;

  const subPackageEntries: ManifestLicenseEntry[] = [];
  const packagesDir = path.join(repoDir, 'packages');

  const scanPackagesDir = (dir: string, depth: number): void => {
    if (depth > 2 || !existsSync(dir)) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || SKIPPED_PACKAGE_DIRS.has(entry.name)) continue;
      const subDir = path.join(dir, entry.name);
      const subPkgPath = path.join(subDir, 'package.json');
      if (existsSync(subPkgPath)) {
        const field = extractLicenseFieldFromPkgJson(subPkgPath);
        if (field) {
          const match = detectLicenseFromSpdxField(field);
          if (match) {
            subPackageEntries.push({
              relPath: path.relative(repoDir, subPkgPath).split(path.sep).join('/'),
              licenseField: field,
              match,
            });
          }
        }
      }
      if (depth < 2) {
        scanPackagesDir(subDir, depth + 1);
      }
    }
  };

  if (existsSync(packagesDir)) {
    scanPackagesDir(packagesDir, 1);
  }

  return { rootLicenseField, rootMatch, subPackageEntries };
}

function buildGuardRules(
  classification: LicenseClassification,
  extraNotes: string[] = [],
): LicenseGuardRules {
  if (classification === 'redistributable-knowledge-only') {
    return {
      allowSourceCodeCopy: false,
      allowAssetRedistribution: false,
      allowAbstractKnowledgePublication: true,
      allowPublicCatalogEntry: true,
      requiredAttribution: true,
      notes: [
        'Permissive OSS license verified; publish abstracted architectural knowledge, patterns, and comparison metadata only.',
        'Never copy raw upstream source files or binary assets into published knowledge or plugin artifacts (Q44).',
        ...extraNotes,
      ],
    };
  }
  return {
    allowSourceCodeCopy: false,
    allowAssetRedistribution: false,
    allowAbstractKnowledgePublication: false,
    allowPublicCatalogEntry: true,
    requiredAttribution: true,
    notes: [
      'Restricted or non-permissive source; record metadata reference pointer and license boundary only.',
      'Strictly prohibit copying source code, design tokens, icons, illustrations, or proprietary documentation text (Q6, Q44).',
      ...extraNotes,
    ],
  };
}

export function inspectRepoLicense(
  target: OssRepoBenchmarkTarget,
  repoDir: string,
  options?: { now?: () => string },
): LicenseInspectionResult {
  const inspectedAt = (options?.now ?? (() => new Date().toISOString()))();
  const licenseFilesFound: string[] = [];
  const textMatches: Array<{ file: string; match: LicenseMatch }> = [];
  let copyrightNotice: string | undefined;

  if (existsSync(repoDir)) {
    const entries = readdirSync(repoDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && LICENSE_FILE_CANDIDATES_LOWER.has(entry.name.toLowerCase()))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
    for (const filename of entries) {
      const fullPath = path.join(repoDir, filename);
      licenseFilesFound.push(filename);
      const content = readFileSync(fullPath, 'utf8');
      if (!copyrightNotice) {
        copyrightNotice = extractCopyrightNotice(content);
      }
      const detected = detectLicenseFromText(content);
      if (detected) {
        textMatches.push({ file: filename, match: detected });
      }
    }
    if (!copyrightNotice) {
      const noticePath = path.join(repoDir, 'NOTICE');
      if (existsSync(noticePath)) {
        copyrightNotice = extractCopyrightNotice(readFileSync(noticePath, 'utf8'));
      }
    }
  }

  const { rootLicenseField, rootMatch, subPackageEntries } = existsSync(repoDir)
    ? collectPackageManifestLicenses(repoDir)
    : { rootLicenseField: undefined, rootMatch: null, subPackageEntries: [] };

  const nonPermissiveNotes: string[] = [];
  let firstNonPermissive: LicenseMatch | null = null;

  for (const tm of textMatches) {
    if (!tm.match.permissive) {
      if (!firstNonPermissive) firstNonPermissive = tm.match;
      nonPermissiveNotes.push(
        `Non-permissive license detected in root file ${tm.file}: ${tm.match.spdxId}.`,
      );
    }
  }

  if (rootMatch && !rootMatch.permissive) {
    if (!firstNonPermissive) firstNonPermissive = rootMatch;
    nonPermissiveNotes.push(
      `Non-permissive license expression declared in root package.json: "${rootLicenseField}".`,
    );
  }

  for (const sub of subPackageEntries) {
    if (!sub.match.permissive) {
      if (!firstNonPermissive) firstNonPermissive = sub.match;
      nonPermissiveNotes.push(
        `Non-permissive license detected in analyzed package manifest ${sub.relPath}: "${sub.licenseField}".`,
      );
    }
  }

  const packageLicenseField =
    rootLicenseField ??
    subPackageEntries.find((e) => !e.match.permissive)?.licenseField ??
    subPackageEntries[0]?.licenseField;

  const firstPermissive =
    textMatches.find((t) => t.match.permissive)?.match ??
    (rootMatch?.permissive ? rootMatch : null) ??
    subPackageEntries.find((e) => e.match.permissive)?.match ??
    null;

  let classification: LicenseClassification = 'unknown-restricted';
  let redistributionAllowed = false;
  let spdxId = 'UNKNOWN';
  let licenseName = 'Unknown License (Treated as Restricted)';

  if (firstNonPermissive) {
    spdxId = firstNonPermissive.spdxId;
    licenseName = firstNonPermissive.licenseName;
    classification = 'restricted-reference-only';
    redistributionAllowed = false;
  } else if (firstPermissive) {
    spdxId = firstPermissive.spdxId;
    licenseName = firstPermissive.licenseName;
    classification = 'redistributable-knowledge-only';
    redistributionAllowed = true;
  }

  return {
    sourceId: target.id,
    slug: target.slug,
    name: target.name,
    repoOrUrl: target.repoUrl,
    spdxId,
    licenseName,
    classification,
    redistributionAllowed,
    licenseFilesFound,
    packageLicenseField,
    copyrightNotice,
    guardRules: buildGuardRules(classification, nonPermissiveNotes),
    inspectedAt,
  };
}

export function inspectRestrictedReference(
  target: RestrictedReferenceTarget,
  options?: { now?: () => string },
): LicenseInspectionResult {
  const inspectedAt = (options?.now ?? (() => new Date().toISOString()))();
  return {
    sourceId: target.id,
    slug: target.slug,
    name: target.name,
    repoOrUrl: target.referenceUrl,
    spdxId: 'PROPRIETARY',
    licenseName: target.licenseSummary,
    classification: 'restricted-reference-only',
    redistributionAllowed: false,
    licenseFilesFound: [],
    guardRules: buildGuardRules('restricted-reference-only', [target.restrictionTerms]),
    inspectedAt,
  };
}

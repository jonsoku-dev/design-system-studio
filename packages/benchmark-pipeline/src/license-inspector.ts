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

const PERMISSIVE_SPDX_MAP: Record<string, string> = {
  MIT: 'MIT License',
  'APACHE-2.0': 'Apache License 2.0',
  'BSD-3-CLAUSE': 'BSD 3-Clause License',
  'BSD-2-CLAUSE': 'BSD 2-Clause License',
  ISC: 'ISC License',
  '0BSD': 'BSD Zero Clause License',
  UNLICENSE: 'The Unlicense',
};

function detectLicenseFromSpdxField(fieldValue: string): LicenseMatch | null {
  const normalized = fieldValue.trim();
  if (!normalized) return null;
  const upper = normalized.toUpperCase();
  if (PERMISSIVE_SPDX_MAP[upper]) {
    const canonicalSpdx =
      upper === 'APACHE-2.0'
        ? 'Apache-2.0'
        : upper === 'BSD-3-CLAUSE'
          ? 'BSD-3-Clause'
          : upper === 'BSD-2-CLAUSE'
            ? 'BSD-2-Clause'
            : upper;
    return {
      spdxId: canonicalSpdx,
      licenseName: PERMISSIVE_SPDX_MAP[upper],
      permissive: true,
    };
  }
  if (upper.includes('MIT')) {
    return { spdxId: 'MIT', licenseName: 'MIT License', permissive: true };
  }
  if (upper.includes('APACHE') && upper.includes('2.0')) {
    return { spdxId: 'Apache-2.0', licenseName: 'Apache License 2.0', permissive: true };
  }
  if (upper.includes('BSD-3') || upper.includes('BSD 3')) {
    return { spdxId: 'BSD-3-Clause', licenseName: 'BSD 3-Clause License', permissive: true };
  }
  if (upper.includes('BSD-2') || upper.includes('BSD 2')) {
    return { spdxId: 'BSD-2-Clause', licenseName: 'BSD 2-Clause License', permissive: true };
  }
  if (upper === 'ISC') {
    return { spdxId: 'ISC', licenseName: 'ISC License', permissive: true };
  }
  if (upper.includes('UNLICENSED') || upper.includes('PROPRIETARY') || upper.includes('COMMERCIAL')) {
    return {
      spdxId: 'PROPRIETARY',
      licenseName: normalized,
      permissive: false,
    };
  }
  return {
    spdxId: normalized,
    licenseName: normalized,
    permissive: false,
  };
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

function readPackageLicenseField(repoDir: string): string | undefined {
  const rootPkgPath = path.join(repoDir, 'package.json');
  if (existsSync(rootPkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(rootPkgPath, 'utf8')) as { license?: unknown };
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
  }

  // Monorepo fallback: check first-level packages/*/package.json if root lacks license
  const packagesDir = path.join(repoDir, 'packages');
  if (existsSync(packagesDir)) {
    try {
      for (const entry of readdirSync(packagesDir, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name),
      )) {
        if (!entry.isDirectory()) continue;
        const subPkgPath = path.join(packagesDir, entry.name, 'package.json');
        if (!existsSync(subPkgPath)) continue;
        const subPkg = JSON.parse(readFileSync(subPkgPath, 'utf8')) as { license?: unknown };
        if (typeof subPkg.license === 'string' && subPkg.license.trim().length > 0) {
          return subPkg.license.trim();
        }
      }
    } catch {
      // Ignore read errors
    }
  }

  return undefined;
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
  let textMatch: LicenseMatch | null = null;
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
      if (!textMatch) {
        textMatch = detectLicenseFromText(content);
      }
    }
    if (!copyrightNotice) {
      const noticePath = path.join(repoDir, 'NOTICE');
      if (existsSync(noticePath)) {
        copyrightNotice = extractCopyrightNotice(readFileSync(noticePath, 'utf8'));
      }
    }
  }

  const packageLicenseField = existsSync(repoDir)
    ? readPackageLicenseField(repoDir)
    : undefined;
  const pkgMatch = packageLicenseField
    ? detectLicenseFromSpdxField(packageLicenseField)
    : null;

  const resolved = textMatch ?? pkgMatch;

  let classification: LicenseClassification = 'unknown-restricted';
  let redistributionAllowed = false;
  let spdxId = 'UNKNOWN';
  let licenseName = 'Unknown License (Treated as Restricted)';

  if (resolved) {
    spdxId = resolved.spdxId;
    licenseName = resolved.licenseName;
    if (resolved.permissive) {
      classification = 'redistributable-knowledge-only';
      redistributionAllowed = true;
    } else {
      classification = 'restricted-reference-only';
      redistributionAllowed = false;
    }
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
    guardRules: buildGuardRules(classification),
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

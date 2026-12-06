import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  LicenseClassification,
  LicenseGuardRules,
  LicenseInspectionResult,
  LicenseTriageCategory,
  LicenseTriageInput,
  LicenseTriageResult,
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
  classificationOverride?: LicenseClassification;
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
  /(?:commons(?:[-_ ]?clause)?|non[-_ ]?commercial|commercial|proprietary|restricted|nc(?:-|$))/i;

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

const COMMONS_CLAUSE_REGEX =
  /(?:commons[- ]?clause|does\s+not\s+grant\s+you\s+the\s+right\s+to\s+sell\s+the\s+software|without\s+limiting\s+other\s+conditions[\s\S]{0,160}sell\s+the\s+software|the\s+software\s+itself[\s\S]{0,160}(?:commons[- ]?clause|prohibited|not\s+sell|commercial\s+resale))/i;

const NON_COMMERCIAL_RIDER_REGEX =
  /(?:\bnon[- ]?commercial\b|commercial\s+(?:use|purposes?)\s+(?:is|are)\s+(?:prohibited|forbidden|not\s+permitted|restricted)|(?:may|shall|must)\s+not\s+be\s+used\s+for\s+(?:any\s+)?commercial\s+(?:use|purposes?)|(?:cannot|can\s+not|may\s+not|shall\s+not|must\s+not)\s+be\s+used\s+commercially|excludes?\s+commercial\s+(?:use|purposes?|distribution|exploitation)|requires?\s+(?:a\s+)?(?:separate\s+)?(?:commercial|paid|enterprise)\s+license|\bsource[- ]available\b|\bbusiness\s+source\s+license\b|\bbsl[- ]?1\.1\b|\belastic\s+license\b|\bserver\s+side\s+public\s+license\b|\bsspl(?:-?1(?:\.0)?)?\b|\bfunctional\s+source\s+license\b|\bfsl[- ]?1\.1\b|\bdo\s+not\s+redistribute\b|(?:no|prohibit(?:s|ed)?|forbid(?:s|den)?)\s+(?:any\s+)?commercial\s+(?:use|purposes?|exploitation)|not\s+(?:permitted|allowed|licensed|authorized)?\s*for\s+(?:any\s+)?commercial\s+(?:use|purposes?)|(?:personal|educational|academic|internal(?:\s+(?:business|company|evaluation))?)\s+(?:or\s+(?:educational|academic|research)\s+)?(?:use|purposes?)\s+only|for\s+internal\s+use\s+only|(?:may|shall|must)\s+not\s+(?:sell|resell|redistribute|sublicense)\b[\s\S]{0,100}?(?:components?|software|library|kit|template|theme|ui\s+library|design\s+system|product)|(?:may|shall|must)\s+not\s+(?:use|include|embed|bundle|package|offer|distribute)\b[\s\S]{0,100}?(?:as\s+part\s+of\s+(?:a|any)\s+(?:ui|component)\s+library|in\s+(?:a|any)\s+(?:competing|commercial)\s+(?:ui\s+library|design\s+system|component\s+library|kit|template))|(?:may|shall|must)\s+not\s+(?:create|build|develop|offer|publish|distribute)\s+(?:a\s+|any\s+)?competing\s+(?:product|service|library|kit|framework|design\s+system)|redistribution\s+(?:is\s+)?(?:prohibited|forbidden|not\s+permitted|not\s+allowed)|\bno\s+(?:commercial\s+)?(?:resale|redistribution)\b|limited\s+to\s+(?:internal\s+)?evaluation\s+purposes?|\b(?:for\s+)?evaluation\s+(?:use|purposes?)\s+only\b|비상업적|(?:상업적|영리)(?:인)?\s*(?:목적|이용|사용|활용)?[\s\S]{0,24}?(?:금지|불가|제한|불허|할\s*수\s*없|허용되지\s*않|허가되지\s*않)|평가\s*(?:목적|용도)|재배포[\s\S]{0,24}?(?:금지|불가|제한|불허|할\s*수\s*없|허용되지\s*않|허가되지\s*않)|경쟁\s*(?:제품|서비스|라이브러리)[\s\S]{0,24}?(?:금지|불가|제한|할\s*수\s*없|허용되지\s*않)|(?:내부|개인|학술)\s*(?:사용|이용|목적)[\s\S]{0,16}?(?:한정|전용|에\s*한|으로만)|非商用|(?:商用|営利)(?:目的|利用|使用)?[\s\S]{0,24}?(?:禁止|不可|できません|出来ません|認められません|許可されません|許諾されません|お断り|禁じ)|再配布[\s\S]{0,24}?(?:禁止|不可|できません|出来ません|認められません|許可されません|お断り|禁じ)|競合(?:製品|サービス)[\s\S]{0,24}?(?:禁止|不可|できません|禁じ)|評価(?:目的|用)(?:のみ|限定)?|(?:社内|個人|学術)(?:利用|使用|目的)[\s\S]{0,16}?(?:のみ|限定|に限))/i;

const SPLIT_LICENSE_ASSETS_REGEX =
  /(?:(?:code|source)\s+(?:is\s+)?(?:licensed\s+under\s+)?mit[\s\S]{0,240}(?:sound|audio|icon|asset|brand|logo|trademark|font|illustration|media)s?[\s\S]{0,120}(?:all\s+rights\s+reserved|proprietary|restricted|non-commercial|not\s+covered|separate\s+license)|(?:sound|audio|icon|asset|brand|logo|trademark|font|illustration|media)s?\s+(?:are\s+)?(?:not\s+covered|restricted|proprietary|all\s+rights\s+reserved|licensed\s+separately))/i;

const CREDIT_METERED_REGEX =
  /(?:credit[- ]?metered|requires?\s+(?:paid\s+)?credits?|metered\s+(?:api|credits?|billing)|hosted\s+credit|pay[- ]as[- ]you[- ]go\s+credits?|credits?\s+per\s+(?:generation|render|call|request))/i;

const PROPRIETARY_PRO_REGEX =
  /(?:pro\s+(?:tier|plan|license|edition)|commercial\s+license\s+required|paid\s+(?:commercial\s+)?license|enterprise\s+license\s+only|source[- ]available|proprietary\s+license)/i;

export function detectLicenseFromText(text: string): LicenseMatch | null {
  const sample = text.slice(0, 12000);
  const lower = sample.toLowerCase();

  // Check restrictive / modified clauses BEFORE matching permissive MIT/Apache boilerplate!
  if (
    COMMONS_CLAUSE_REGEX.test(sample) ||
    (lower.includes('the software itself') && (lower.includes('sell') || lower.includes('commons clause')))
  ) {
    return {
      spdxId: 'MIT-Commons-Clause',
      licenseName: 'MIT with Commons Clause (Restricted Commercial Sale)',
      permissive: false,
    };
  }

  if (
    lower.includes('gnu affero general public license') ||
    /\bagpl(?:-?3\.0)?\b/i.test(sample)
  ) {
    return { spdxId: 'AGPL-3.0', licenseName: 'GNU Affero General Public License', permissive: false };
  }
  if (
    lower.includes('gnu lesser general public license') ||
    /\blgpl(?:-?[23]\.[01])?\b/i.test(sample)
  ) {
    return { spdxId: 'LGPL-Family', licenseName: 'GNU Lesser General Public License', permissive: false };
  }
  if (
    lower.includes('gnu general public license') ||
    /\bgpl(?:-?[23]\.0)?\b/i.test(sample)
  ) {
    const isV3 = /version\s+3|gpl-?3/i.test(sample);
    return {
      spdxId: isV3 ? 'GPL-3.0' : 'GPL-Family',
      licenseName: isV3 ? 'GNU General Public License v3.0' : 'GNU GPL License',
      permissive: false,
    };
  }

  if (SPLIT_LICENSE_ASSETS_REGEX.test(sample)) {
    return {
      spdxId: 'MIT-Split-Assets',
      licenseName: 'Split License (Permissive Code + Restricted Assets/Brand)',
      permissive: false,
      classificationOverride: 'split-license-restricted-assets',
    };
  }

  if (PROPRIETARY_PRO_REGEX.test(sample)) {
    return {
      spdxId: 'PROPRIETARY-PRO',
      licenseName: 'Proprietary / Commercial Pro License',
      permissive: false,
    };
  }

  if (NON_COMMERCIAL_RIDER_REGEX.test(sample)) {
    const hasMitBoilerplate =
      lower.includes('mit license') || lower.includes('permission is hereby granted');
    return {
      spdxId: hasMitBoilerplate ? 'MIT-NonCommercial' : 'PROPRIETARY',
      licenseName: hasMitBoilerplate
        ? 'Modified MIT (Non-Commercial / Commercial Use Prohibited)'
        : 'Non-Commercial / Restricted Commercial Use License',
      permissive: false,
    };
  }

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
  if (lower.includes('mozilla public license')) {
    return { spdxId: 'MPL-2.0', licenseName: 'Mozilla Public License 2.0', permissive: false };
  }
  if (lower.includes('all rights reserved') && !lower.includes('free of charge')) {
    return { spdxId: 'PROPRIETARY', licenseName: 'Proprietary / Restricted', permissive: false };
  }
  return null;
}

export function triageLicenseCompliance(input: LicenseTriageInput): LicenseTriageResult {
  const warnings: string[] = [];
  const licenseText = (input.licenseText ?? '').trim();
  const licenseField = (input.licenseField ?? '').trim();
  const readmeText = (input.readmeText ?? '').trim();
  const pricingNotes = (input.pricingNotes ?? '').trim();

  const combinedContext = [licenseText, licenseField, readmeText, pricingNotes].filter(Boolean).join('\n');
  const textMatch = licenseText ? detectLicenseFromText(licenseText) : null;
  const fieldMatch = licenseField ? evaluateSpdxExpression(licenseField) : null;
  const hasCreditDependency = CREDIT_METERED_REGEX.test(`${readmeText}\n${pricingNotes}\n${licenseText}`);

  if (
    textMatch?.spdxId === 'MIT-Commons-Clause' ||
    COMMONS_CLAUSE_REGEX.test(combinedContext) ||
    /commons[- ]?clause/i.test(licenseField)
  ) {
    warnings.push(
      'Commons Clause detected: prohibits selling the software or offering it as a hosted/managed service.',
    );
    return {
      name: input.name,
      category: 'commons-clause',
      spdxId: 'MIT-Commons-Clause',
      licenseName: 'MIT with Commons Clause',
      redistributionAllowed: false,
      commercialSaaSAllowed: false,
      selfHostedKitResaleAllowed: false,
      creditDependency: hasCreditDependency,
      warnings,
    };
  }

  const isCopyleft =
    (textMatch && /^(?:A|L)?GPL/i.test(textMatch.spdxId)) ||
    (fieldMatch && !fieldMatch.permissive && /\b(?:A|L)?GPL/i.test(fieldMatch.spdxId)) ||
    /\b(?:gnu\s+(?:affero\s+|lesser\s+)?general\s+public\s+license|agpl-?3|gpl-?[23]\.0|lgpl-?[23])\b/i.test(
      `${licenseText}\n${licenseField}`,
    );
  if (isCopyleft) {
    const spdxId =
      textMatch?.spdxId ??
      fieldMatch?.spdxId ??
      (/agpl/i.test(combinedContext) ? 'AGPL-3.0' : 'GPL-3.0');
    warnings.push(
      `Copyleft license (${spdxId}) detected: redistribution requires reciprocal source disclosure under compatible copyleft terms.`,
    );
    return {
      name: input.name,
      category: 'copyleft-gpl',
      spdxId,
      licenseName: textMatch?.licenseName ?? fieldMatch?.licenseName ?? 'GNU GPL/AGPL/LGPL Copyleft License',
      redistributionAllowed: false,
      commercialSaaSAllowed: false,
      selfHostedKitResaleAllowed: false,
      creditDependency: hasCreditDependency,
      warnings,
    };
  }

  const isSplitLicense =
    textMatch?.classificationOverride === 'split-license-restricted-assets' ||
    SPLIT_LICENSE_ASSETS_REGEX.test(combinedContext) ||
    (fieldMatch !== null &&
      !fieldMatch.permissive &&
      /\bAND\b/i.test(licenseField) &&
      /\b(MIT|Apache-2\.0|BSD)\b/i.test(licenseField));
  if (isSplitLicense) {
    warnings.push(
      'Split license detected: source code may be permissive, but bundled assets/sounds/icons/brand materials carry separate restrictions and MUST NOT be redistributed.',
    );
    return {
      name: input.name,
      category: 'split-license',
      spdxId: textMatch?.spdxId ?? fieldMatch?.spdxId ?? 'MIT-Split-Assets',
      licenseName: 'Split License (Permissive Code + Restricted Assets/Brand)',
      redistributionAllowed: false,
      commercialSaaSAllowed: true,
      selfHostedKitResaleAllowed: false,
      creditDependency: hasCreditDependency,
      warnings,
    };
  }

  const hasNonCommercialRider =
    textMatch?.spdxId === 'MIT-NonCommercial' ||
    NON_COMMERCIAL_RIDER_REGEX.test(combinedContext);

  const isProprietaryPro =
    hasNonCommercialRider ||
    textMatch?.spdxId === 'PROPRIETARY' ||
    textMatch?.spdxId === 'PROPRIETARY-PRO' ||
    (fieldMatch !== null && fieldMatch.spdxId === 'PROPRIETARY') ||
    PROPRIETARY_PRO_REGEX.test(combinedContext);
  if (isProprietaryPro) {
    warnings.push(
      hasNonCommercialRider
        ? 'Non-commercial / restricted commercial use rider detected: redistribution, commercial SaaS, and kit resale are prohibited.'
        : 'Proprietary or paid Pro license detected: reference metadata only; copying code, tokens, or assets is prohibited.',
    );
    return {
      name: input.name,
      category: 'proprietary-pro',
      spdxId:
        textMatch?.spdxId ??
        (hasNonCommercialRider ? 'MIT-NonCommercial' : undefined) ??
        fieldMatch?.spdxId ??
        'PROPRIETARY-PRO',
      licenseName:
        textMatch?.licenseName ??
        (hasNonCommercialRider
          ? 'Modified MIT / Non-Commercial License'
          : 'Proprietary / Commercial Pro Tier'),
      redistributionAllowed: false,
      commercialSaaSAllowed: false,
      selfHostedKitResaleAllowed: false,
      creditDependency: hasCreditDependency,
      warnings,
    };
  }

  if (hasCreditDependency) {
    warnings.push(
      'Hosted credit-metered dependency detected: requires external paid credits/billing and cannot ship as an offline zero-dependency kit.',
    );
    return {
      name: input.name,
      category: 'credit-metered',
      spdxId: textMatch?.spdxId ?? fieldMatch?.spdxId ?? 'CREDIT-METERED',
      licenseName: 'Hosted Credit-Metered Service / Dependency',
      redistributionAllowed: false,
      commercialSaaSAllowed: false,
      selfHostedKitResaleAllowed: false,
      creditDependency: true,
      warnings,
    };
  }

  // Fail closed as unverified whenever full license text is not obtained
  if (!licenseText) {
    warnings.push(
      'License full text was not obtained; failing closed as "unverified" until the upstream LICENSE file is inspected directly.',
    );
    return {
      name: input.name,
      category: 'unverified',
      spdxId: fieldMatch?.spdxId ?? 'UNVERIFIED',
      licenseName: 'Unverified License (Full Text Missing)',
      redistributionAllowed: false,
      commercialSaaSAllowed: false,
      selfHostedKitResaleAllowed: false,
      creditDependency: false,
      warnings,
    };
  }

  if (textMatch?.permissive && (!fieldMatch || fieldMatch.permissive)) {
    return {
      name: input.name,
      category: 'mit-permissive',
      spdxId: textMatch.spdxId,
      licenseName: textMatch.licenseName,
      redistributionAllowed: true,
      commercialSaaSAllowed: true,
      selfHostedKitResaleAllowed: true,
      creditDependency: false,
      warnings,
    };
  }

  warnings.push(
    'Unable to verify a clean permissive SPDX license from the supplied license text; failing closed as "unverified".',
  );
  const fallbackCategory: LicenseTriageCategory = 'unverified';
  return {
    name: input.name,
    category: fallbackCategory,
    spdxId: textMatch?.spdxId ?? fieldMatch?.spdxId ?? 'UNVERIFIED',
    licenseName: textMatch?.licenseName ?? fieldMatch?.licenseName ?? 'Unverified License',
    redistributionAllowed: false,
    commercialSaaSAllowed: false,
    selfHostedKitResaleAllowed: false,
    creditDependency: false,
    warnings,
  };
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

  if (existsSync(repoDir)) {
    const readmeCandidates = readdirSync(repoDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /^readme(?:\.(?:md|txt|rst))?$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
    for (const readmeFile of readmeCandidates) {
      const readmeContent = readFileSync(path.join(repoDir, readmeFile), 'utf8').slice(0, 12000);
      if (COMMONS_CLAUSE_REGEX.test(readmeContent)) {
        const match: LicenseMatch = {
          spdxId: 'MIT-Commons-Clause',
          licenseName: 'MIT with Commons Clause (Restricted Commercial Sale)',
          permissive: false,
        };
        if (!firstNonPermissive) firstNonPermissive = match;
        nonPermissiveNotes.push(
          `Commons Clause restriction detected in ${readmeFile}: commercial sale/redistribution prohibited.`,
        );
      } else if (NON_COMMERCIAL_RIDER_REGEX.test(readmeContent)) {
        const match: LicenseMatch = {
          spdxId: 'MIT-NonCommercial',
          licenseName: 'Non-Commercial / Restricted Commercial Use License',
          permissive: false,
        };
        if (!firstNonPermissive) firstNonPermissive = match;
        nonPermissiveNotes.push(
          `Non-commercial / restricted commercial use rider detected in ${readmeFile}: redistribution prohibited.`,
        );
      }
    }
  }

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
    classification = firstNonPermissive.classificationOverride ?? 'restricted-reference-only';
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

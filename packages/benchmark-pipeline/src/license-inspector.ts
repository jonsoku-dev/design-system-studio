import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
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

const LICENSE_FILE_BASENAME_REGEX = /^(?:licen[cs]e|copying|unlicense)(?:[._-].*)?$/i;
const LICENSES_DIR_BASENAME_REGEX = /^licen[cs]es$/i;
const MAX_LICENSE_SCAN_DEPTH = 4;
const MAX_LICENSE_SCAN_DIRS = 2000;
const SKIPPED_LICENSE_SCAN_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  'out',
  'coverage',
  '.turbo',
  '.cache',
  'vendor',
  'third_party',
  'test',
  'tests',
  '__tests__',
  'fixtures',
  '__fixtures__',
  'examples',
  'docs',
]);

function isContainedInCanonicalDir(canonicalRoot: string, canonicalTarget: string): boolean {
  const rel = path.relative(canonicalRoot, canonicalTarget);
  return (
    rel === '' ||
    (rel !== '..' &&
      !rel.startsWith(`..${path.sep}`) &&
      !rel.startsWith('../') &&
      !path.isAbsolute(rel))
  );
}

function readContainedRegularFile(
  fullPath: string,
  displayPath: string,
  canonicalRepoDir: string,
): { ok: true; content: string } | { ok: false; reason: string } {
  let realTarget: string;
  try {
    realTarget = realpathSync(fullPath);
  } catch {
    return { ok: false, reason: `is a dangling or unreadable symlink ("${displayPath}")` };
  }
  if (!isContainedInCanonicalDir(canonicalRepoDir, realTarget)) {
    return { ok: false, reason: `escapes repository root via symlink ("${displayPath}")` };
  }
  let st;
  try {
    st = statSync(realTarget);
  } catch {
    return { ok: false, reason: `cannot be verified on disk ("${displayPath}")` };
  }
  if (!st.isFile()) {
    return { ok: false, reason: `does not resolve to a regular file ("${displayPath}")` };
  }
  try {
    return { ok: true, content: readFileSync(realTarget, 'utf8') };
  } catch {
    return { ok: false, reason: `could not be read ("${displayPath}")` };
  }
}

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

const ALLOWED_PERMISSIVE_SPDX_EXCEPTIONS: ReadonlySet<string> = new Set([
  'LLVM-EXCEPTION',
  'GCC-EXCEPTION-3.1',
  'GCC-EXCEPTION-2.0',
  'CLASSPATH-EXCEPTION-2.0',
  'AUTOCONF-EXCEPTION-3.0',
  'BISON-EXCEPTION-2.2',
  'FONT-EXCEPTION-2.0',
  'LIBTOOL-EXCEPTION',
  'OPENVPN-OPENSSL-EXCEPTION',
  'WXWINDOWS-EXCEPTION-3.1',
  'U-BOOT-EXCEPTION-2.0',
  'SWIFT-EXCEPTION',
  'UNIVERSAL-FOSS-EXCEPTION-1.0',
]);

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
      const exceptionPermissive = ALLOWED_PERMISSIVE_SPDX_EXCEPTIONS.has(
        excTok.value.trim().toUpperCase(),
      );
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
  /(?:\bnon[- ]?commercial\b|commercial\s+(?:use|purposes?)\s+(?:is|are)\s+(?:prohibited|forbidden|not\s+permitted|restricted)|(?:may|shall|must)\s+not\s+be\s+used\s+for\s+(?:any\s+)?commercial\s+(?:use|purposes?)|(?:cannot|can\s+not|may\s+not|shall\s+not|must\s+not)\s+be\s+used\s+commercially|excludes?\s+commercial\s+(?:use|purposes?|distribution|exploitation)|requires?\s+(?:a\s+)?(?:separate\s+)?(?:commercial|paid|enterprise)\s+license|\bsource[- ]available\b|\bbusiness\s+source\s+license\b|\bbusl[- ]?1\.1\b|\bbsl[- ]?1\.1\b|\belastic\s+license\b|\belastic[- ]?2\.0\b|\bserver\s+side\s+public\s+license\b|\bsspl(?:-?1(?:\.0)?)?\b|\bfunctional\s+source\s+license\b|\bfsl[- ]?1\.1(?:-(?:mit|apache-2\.0))?\b|\bcc-by-nc(?:-[a-z0-9.]+)?\b|\bdo\s+not\s+redistribute\b|(?:no|prohibit(?:s|ed)?|forbid(?:s|den)?)\s+(?:any\s+)?commercial\s+(?:use|purposes?|exploitation)|not\s+(?:permitted|allowed|licensed|authorized)?\s*for\s+(?:any\s+)?commercial\s+(?:use|purposes?)|(?:personal|educational|academic|internal(?:\s+(?:business|company|evaluation))?)\s+(?:or\s+(?:educational|academic|research)\s+)?(?:use|purposes?)\s+only|for\s+internal\s+use\s+only|(?:may|shall|must)\s+not\s+(?:sell|resell|redistribute|sublicense)\b[\s\S]{0,120}?(?:components?|software|library|kit|template|theme|ui\s+(?:kit|library)|design\s+system|product)|(?:may|shall|must)\s+not\s+be\s+(?:sold|resold|redistributed|sublicensed|used|included|bundled|packaged)\b[\s\S]{0,140}?(?:ui\s+kit|ui\s+library|component\s+library|design\s+system|competing|commercial)|(?:may|shall|must)\s+not\s+(?:use|include|embed|bundle|package|offer|distribute)\b[\s\S]{0,120}?(?:as\s+part\s+of\s+(?:a|any)\s+(?:ui\s+kit|(?:ui|component)\s+library)|in\s+(?:a|any)\s+(?:competing|commercial)\s+(?:ui\s+kit|ui\s+library|design\s+system|component\s+library|kit|template))|(?:may|shall|must)\s+not\s+(?:create|build|develop|offer|publish|distribute)\s+(?:a\s+|any\s+)?competing\s+(?:product|service|library|kit|framework|design\s+system)|(?:may|shall|must|cannot|can\s+not)\s+(?:not\s+)?(?:use|build|create|develop|offer|publish|distribute)\b[\s\S]{0,120}?\bcompetes?\s+with\b|redistribution\s+(?:is\s+)?(?:prohibited|forbidden|not\s+permitted|not\s+allowed)|\bno\s+(?:commercial\s+)?(?:resale|redistribution)\b|limited\s+to\s+(?:internal\s+)?evaluation\s+purposes?|\b(?:for\s+)?evaluation\s+(?:use|purposes?)\s+only\b|비상업적|(?:상업적|영리)(?:인)?\s*(?:목적|용도|이용|사용|활용)?[\s\S]{0,28}?(?:금지|불가|제한|불허|하(?:실|기)?\s*수\s*없|할\s*수\s*없|허용되지\s*않|허가되지\s*않|인정하지\s*않)|평가\s*(?:목적|용도)|재배포[\s\S]{0,28}?(?:금지|불가|제한|불허|하(?:실|기)?\s*수\s*없|할\s*수\s*없|허용되지\s*않|허가되지\s*않)|경쟁\s*(?:제품|서비스|라이브러리)[\s\S]{0,28}?(?:금지|불가|제한|하(?:실|기)?\s*수\s*없|할\s*수\s*없|허용되지\s*않)|(?:내부|개인|학술)\s*(?:사용|이용|목적|용도)[\s\S]{0,16}?(?:한정|전용|에\s*한|으로만)|非商用|(?:商用|営利)(?:目的|利用|使用|用途)?[\s\S]{0,28}?(?:禁止|不可|できません|出来ません|認められません|認めて(?:おり|い)?ません|認めません|許可されません|許可して(?:おり|い)?ません|許諾されません|許諾して(?:おり|い)?ません|お断り|禁じ)|再配布[\s\S]{0,28}?(?:禁止|不可|できません|出来ません|認められません|認めて(?:おり|い)?ません|認めません|許可されません|お断り|禁じ)|競合(?:製品|サービス)[\s\S]{0,28}?(?:禁止|不可|できません|禁じ)|評価(?:目的|用)(?:のみ|限定)?|(?:社内|個人|学術)(?:利用|使用|目的)[\s\S]{0,16}?(?:のみ|限定|に限))/i;

const SPLIT_LICENSE_ASSETS_REGEX =
  /(?:(?:code|source)\s+(?:is\s+)?(?:licensed\s+under\s+)?mit[\s\S]{0,240}(?:sound|audio|icon|asset|brand|logo|trademark|font|illustration|media)s?[\s\S]{0,120}(?:all\s+rights\s+reserved|proprietary|restricted|non-commercial|not\s+covered|separate\s+license)|(?:sound|audio|icon|asset|brand|logo|trademark|font|illustration|media)s?\s+(?:are\s+)?(?:not\s+covered|restricted|proprietary|all\s+rights\s+reserved|licensed\s+separately))/i;

const CREDIT_METERED_REGEX =
  /(?:credit[- ]?metered|requires?\s+(?:paid\s+)?credits?|metered\s+(?:api|credits?|billing)|hosted\s+credit|pay[- ]as[- ]you[- ]go\s+credits?|credits?\s+per\s+(?:generation|render|call|request))/i;

const PROPRIETARY_PRO_REGEX =
  /(?:pro\s+(?:tier|plan|license|edition)|commercial\s+license\s+required|paid\s+(?:commercial\s+)?license|enterprise\s+license\s+only|source[- ]available|proprietary\s+license)/i;

function normalizeLicenseForCanonicalCheck(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/^[ \t]*[=#*-]{3,}[ \t]*$/gm, '')
    .replace(/^[ \t]*(?:#+\s*|>\s*)/gm, '');
}

function stripStandardCopyrightAndSpdxLines(text: string, allowedSpdxPattern: RegExp): string {
  const lines = text.split('\n');
  const kept: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const spdxLine = trimmed.match(/^SPDX-License-Identifier:\s*(.+)$/i);
    if (spdxLine && allowedSpdxPattern.test(spdxLine[1]!.trim())) {
      continue;
    }
    // Clean copyright notice line only (rejects smuggled trailing sentences on copyright lines)
    if (
      /^(?:copyright\s*(?:\(c\)|©)?|©)\s*(?:\[yyyy\]|\d{4}(?:\s*[-,]\s*(?:\d{4}|present))?)?(?:\s+by)?\s+(?:\[name of copyright owner\]|(?:[A-Za-z0-9,._@/+&()'"<>:-]+\s*){1,18}?)(?:\.\s*(?:all\s+rights\s+reserved\.?)?|\.?)$/i.test(
        trimmed,
      ) &&
      !/\.\s+(?!all\s+rights\s+reserved\b|inc\.?|ltd\.?|llc\.?|corp\.?|co\.?|gmbh\.?|s\.a\.?)[A-Za-z]/i.test(
        trimmed,
      )
    ) {
      continue;
    }
    if (/^all\s+rights\s+reserved\.?$/i.test(trimmed)) {
      continue;
    }
    kept.push(trimmed);
  }
  return kept.join('\n');
}

function makeClauseRegex(template: string): RegExp {
  const escaped = template
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+');
  return new RegExp(escaped, 'gi');
}

const MIT_CANONICAL_PATTERNS: RegExp[] = [
  /^\s*(?:the\s+)?mit\s+license(?:\s*\(mit\))?\s*$/gim,
  // Standard MIT grant paragraph (verbatim or canonical truncated fixture with no trailing clauses)
  /permission\s+is\s+hereby\s+granted,\s+free\s+of\s+charge,\s+to\s+any\s+person\s+obtaining\s+a\s+copy\s+of\s+this\s+software\s+and\s+associated\s+documentation\s+files\s+\(the\s+"software"\),\s+to\s+deal\s+in\s+the\s+software\s+without\s+restriction,\s+including\s+without\s+limitation\s+the\s+rights\s+to\s+use,\s+copy,\s+modify,\s+merge,\s+publish,\s+distribute,\s+sublicense,\s+and\/or\s+sell\s+copies\s+of\s+the\s+software,\s+and\s+to\s+permit\s+persons\s+to\s+whom\s+the\s+software\s+is\s+furnished\s+to\s+do\s+so,\s+subject\s+to\s+the\s+following\s+conditions:?/gi,
  /permission\s+is\s+hereby\s+granted,\s+free\s+of\s+charge,\s+to\s+any\s+person\s+obtaining\s+a\s+copy(?:\s+of\s+this\s+software(?:,\s*|\s+)without\s+restriction\.?|\s+without\s+restriction\.?|\s*\.\.\.)/gi,
  /permission\s+is\s+hereby\s+granted,\s+free\s+of\s+charge,\s+without\s+restriction(?:\.|\.\.\.)?/gi,
  /the\s+above\s+copyright\s+notice\s+and\s+this\s+permission\s+notice(?:\s+\(including\s+the\s+next\s+paragraph\))?\s+shall\s+be\s+included\s+in\s+all\s+copies\s+or\s+substantial\s+portions\s+of\s+the\s+software\.?/gi,
  /the\s+software\s+is\s+provided\s+"as\s+is",\s+without\s+warranty\s+of\s+any\s+kind,\s+express\s+or\s+implied,\s+including\s+but\s+not\s+limited\s+to\s+the\s+warranties\s+of\s+merchantability,\s+fitness\s+for\s+a\s+particular\s+purpose\s+and\s+non-?infringement\.\s+in\s+no\s+event\s+shall\s+the\s+authors\s+or\s+copyright\s+holders\s+be\s+liable\s+for\s+any\s+claim,\s+damages\s+or\s+other\s+liability,\s+whether\s+in\s+an\s+action\s+of\s+contract,\s+tort\s+or\s+otherwise,\s+arising\s+from,\s+out\s+of,?\s+or\s+in\s+connection\s+with\s+the\s+software\s+or\s+the\s+use\s+or\s+other\s+dealings\s+in\s+the\s+software\.?/gi,
];

const BSD_CANONICAL_PATTERNS: RegExp[] = [
  /^\s*(?:the\s+)?bsd\s+[23]-clause(?:\s+"new"|\s+"simplified"|\s+"revised")?\s+license\s*$/gim,
  /redistribution\s+and\s+use\s+in\s+source\s+and\s+binary\s+forms,\s+with\s+or\s+without\s+modification,\s+are\s+permitted(?:\s+provided\s+that\s+the\s+following\s+conditions\s+are\s+met:?|\.)/gi,
  /(?:^|\s)(?:[123]\.|[-*•])?\s*redistributions\s+of\s+source\s+code\s+must\s+retain\s+the\s+above\s+copyright\s+notice,\s+this\s+list\s+of\s+conditions\s+and\s+the\s+following\s+disclaimer\.?/gi,
  /(?:^|\s)(?:[123]\.|[-*•])?\s*redistributions\s+in\s+binary\s+form\s+must\s+reproduce\s+the\s+above\s+copyright\s+notice,\s+this\s+list\s+of\s+conditions\s+and\s+the\s+following\s+disclaimer\s+in\s+the\s+documentation\s+and\/or\s+other\s+materials\s+provided\s+with\s+the\s+distribution\.?/gi,
  /(?:^|\s)(?:3\.|[-*•])?\s*neither\s+the\s+name\s+of\s+[^.\n]{1,120}?\s+nor\s+the\s+names\s+of\s+its\s+contributors\s+may\s+be\s+used\s+to\s+endorse\s+or\s+promote\s+products\s+derived\s+from\s+this\s+software\s+without\s+specific\s+prior\s+written\s+permission\.?/gi,
  /this\s+software\s+is\s+provided\s+by\s+[^"\n]{1,120}?\s+"as\s+is"\s+and\s+any\s+express\s+or\s+implied\s+warranties,\s+including,\s+but\s+not\s+limited\s+to,\s+the\s+implied\s+warranties\s+of\s+merchantability\s+and\s+fitness\s+for\s+a\s+particular\s+purpose\s+are\s+disclaimed\.\s+in\s+no\s+event\s+shall\s+[^.\n]{1,140}?\s+be\s+liable\s+for\s+any\s+direct,\s+indirect,\s+incidental,\s+special,\s+exemplary,\s+or\s+consequential\s+damages\s+\(including,\s+but\s+not\s+limited\s+to,\s+procurement\s+of\s+substitute\s+goods\s+or\s+services;\s+loss\s+of\s+use,\s+data,\s+or\s+profits;\s+or\s+business\s+interruption\)\s+however\s+caused\s+and\s+on\s+any\s+theory\s+of\s+liability,\s+whether\s+in\s+contract,\s+strict\s+liability,\s+or\s+tort\s+\(including\s+negligence\s+or\s+otherwise\)\s+arising\s+in\s+any\s+way\s+out\s+of\s+the\s+use\s+of\s+this\s+software,\s+even\s+if\s+advised\s+of\s+the\s+possibility\s+of\s+such\s+damage\.?/gi,
];

const ISC_CANONICAL_PATTERNS: RegExp[] = [
  /^\s*(?:the\s+)?isc\s+license(?:\s*\(isc\))?\s*$/gim,
  /permission\s+to\s+use,\s+copy,\s+modify,\s+and\/or\s+distribute\s+this\s+software\s+for\s+any\s+purpose\s+with\s+or\s+without\s+fee\s+is\s+hereby\s+granted,\s+provided\s+that\s+the\s+above\s+copyright\s+notice\s+and\s+this\s+permission\s+notice\s+appear\s+in\s+all\s+copies\.?/gi,
  /the\s+software\s+is\s+provided\s+"as\s+is"\s+and\s+[^.\n]{1,120}?\s+disclaims\s+all\s+warranties\s+with\s+regard\s+to\s+this\s+software\s+including\s+all\s+implied\s+warranties\s+of\s+merchantability\s+and\s+fitness\.\s+in\s+no\s+event\s+shall\s+[^.\n]{1,120}?\s+be\s+liable\s+for\s+any\s+special,\s+direct,\s+indirect,\s+or\s+consequential\s+damages\s+or\s+any\s+damages\s+whatsoever\s+resulting\s+from\s+loss\s+of\s+use,\s+data\s+or\s+profits,\s+whether\s+in\s+an\s+action\s+of\s+contract,\s+negligence\s+or\s+other\s+tortious\s+action,\s+arising\s+out\s+of\s+or\s+in\s+connection\s+with\s+the\s+use\s+or\s+performance\s+of\s+this\s+software\.?/gi,
];

const APACHE_2_CANONICAL_CLAUSES: string[] = [
  'Apache License',
  'Version 2.0, January 2004',
  'TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION',
  '1. Definitions.',
  '"License" shall mean the terms and conditions for use, reproduction, and distribution as defined by Sections 1 through 9 of this document.',
  '"Licensor" shall mean the copyright owner or entity authorized by the copyright owner that is granting the License.',
  '"Legal Entity" shall mean the union of the acting entity and all other entities that control, are controlled by, or are under common control with that entity. For the purposes of this definition, "control" means (i) the power, direct or indirect, to cause the direction or management of such entity, whether by contract or otherwise, or (ii) ownership of fifty percent (50%) or more of the outstanding shares, or (iii) beneficial ownership of such entity.',
  '"You" (or "Your") shall mean an individual or Legal Entity exercising permissions granted by this License.',
  '"Source" form shall mean the preferred form for making modifications, including but not limited to software source code, documentation source, and configuration files.',
  '"Object" form shall mean any form resulting from mechanical transformation or translation of a Source form, including but not limited to compiled object code, generated documentation, and conversions to other media types.',
  '"Work" shall mean the work of authorship, whether in Source or Object form, made available under the License, as indicated by a copyright notice that is included in or attached to the work (an example is provided in the Appendix below).',
  '"Derivative Works" shall mean any work, whether in Source or Object form, that is based on (or derived from) the Work and for which the editorial revisions, annotations, elaborations, or other modifications represent, as a whole, an original work of authorship. For the purposes of this License, Derivative Works shall not include works that remain separable from, or merely link (or bind by name) to the interfaces of, the Work and Derivative Works thereof.',
  '"Contribution" shall mean any work of authorship, including the original version of the Work and any modifications or additions to that Work or Derivative Works thereof, that is intentionally submitted to Licensor for inclusion in the Work by the copyright owner or by an individual or Legal Entity authorized to submit on behalf of the copyright owner. For the purposes of this definition, "submitted" means any form of electronic, verbal, or written communication sent to the Licensor or its representatives, including but not limited to communication on electronic mailing lists, source code control systems, and issue tracking systems that are managed by, or on behalf of, the Licensor for the purpose of discussing and improving the Work, but excluding communication that is conspicuously marked or otherwise designated in writing by the copyright owner as "Not a Contribution."',
  '"Contributor" shall mean Licensor and any individual or Legal Entity on behalf of whom a Contribution has been received by Licensor and subsequently incorporated within the Work.',
  '2. Grant of Copyright License. Subject to the terms and conditions of this License, each Contributor hereby grants to You a perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable copyright license to reproduce, prepare Derivative Works of, publicly display, publicly perform, sublicense, and distribute the Work and such Derivative Works in Source or Object form.',
  '3. Grant of Patent License. Subject to the terms and conditions of this License, each Contributor hereby grants to You a perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable (except as stated in this section) patent license to make, have made, use, offer to sell, sell, import, and otherwise transfer the Work, where such license applies only to those patent claims licensable by such Contributor that are necessarily infringed by their Contribution(s) alone or by combination of their Contribution(s) with the Work to which such Contribution(s) was submitted. If You institute patent litigation against any entity (including a cross-claim or counterclaim in a lawsuit) alleging that the Work or a Contribution incorporated within the Work constitutes direct or contributory patent infringement, then any patent licenses granted to You under this License for that Work shall terminate as of the date such litigation is filed.',
  '4. Redistribution. You may reproduce and distribute copies of the Work or Derivative Works thereof in any medium, with or without modifications, and in Source or Object form, provided that You meet the following conditions:',
  '(a) You must give any other recipients of the Work or Derivative Works a copy of this License; and',
  '(b) You must cause any modified files to carry prominent notices stating that You changed the files; and',
  '(c) You must retain, in the Source form of any Derivative Works that You distribute, all copyright, patent, trademark, and attribution notices from the Source form of the Work, excluding those notices that do not pertain to any part of the Derivative Works; and',
  '(d) If the Work includes a "NOTICE" text file as part of its distribution, then any Derivative Works that You distribute must include a readable copy of the attribution notices contained within such NOTICE file, excluding those notices that do not pertain to any part of the Derivative Works, in at least one of the following places: within a NOTICE text file distributed as part of the Derivative Works; within the Source form or documentation, if provided along with the Derivative Works; or, within a display generated by the Derivative Works, if and wherever such third-party notices normally appear. The contents of the NOTICE file are for informational purposes only and do not modify the License. You may add Your own attribution notices within Derivative Works that You distribute, alongside or as an addendum to the NOTICE text from the Work, provided that such additional attribution notices cannot be construed as modifying the License.',
  'You may add Your own copyright statement to Your modifications and may provide additional or different license terms and conditions for use, reproduction, or distribution of Your modifications, or for any such Derivative Works as a whole, provided Your use, reproduction, and distribution of the Work otherwise complies with the conditions stated in this License.',
  '5. Submission of Contributions. Unless You explicitly state otherwise, any Contribution intentionally submitted for inclusion in the Work by You to the Licensor shall be under the terms and conditions of this License, without any additional terms or conditions. Notwithstanding the above, nothing herein shall supersede or modify the terms of any separate license agreement you may have executed with Licensor regarding such Contributions.',
  '6. Trademarks. This License does not grant permission to use the trade names, trademarks, service marks, or product names of the Licensor, except as required for reasonable and customary use in describing the origin of the Work and reproducing the content of the NOTICE file.',
  '7. Disclaimer of Warranty. Unless required by applicable law or agreed to in writing, Licensor provides the Work (and each Contributor provides its Contributions) on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied, including, without limitation, any warranties or conditions of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A PARTICULAR PURPOSE. You are solely responsible for determining the appropriateness of using or redistributing the Work and assume any risks associated with Your exercise of permissions under this License.',
  '8. Limitation of Liability. In no event and under no legal theory, whether in tort (including negligence), contract, or otherwise, unless required by applicable law (such as deliberate and grossly negligent acts) or agreed to in writing, shall any Contributor be liable to You for damages, including any direct, indirect, special, incidental, or consequential damages of any character arising as a result of this License or out of the use or inability to use the Work (including but not limited to damages for loss of goodwill, work stoppage, computer failure or malfunction, or any and all other commercial damages or losses), even if such Contributor has been advised of the possibility of such damages.',
  '9. Accepting Warranty or Additional Liability. While redistributing the Work or Derivative Works thereof, You may choose to offer, and charge a fee for, acceptance of support, warranty, indemnity, or other liability obligations and/or rights consistent with this License. However, in accepting such obligations, You may act only on Your own behalf and on Your sole responsibility, and not on behalf of any other Contributor, and only if You agree to indemnify, defend, and hold each Contributor harmless for any liability incurred by, or claims asserted against, such Contributor by reason of your accepting any such warranty or additional liability.',
  'END OF TERMS AND CONDITIONS',
  'APPENDIX: How to apply the Apache License to your work.',
  'To apply the Apache License to your work, attach the following boilerplate notice, with the fields enclosed by brackets "[]" replaced with your own identifying information. (Don\'t include the brackets!) The text should be enclosed in the appropriate comment syntax for the file format. We also recommend that you include a file or class name and description of purpose on the same "printed page" as the copyright notice for easier identification within third-party archives.',
  'Licensed under the Apache License, Version 2.0 (the "License");',
  'you may not use this file except in compliance with the License.',
  'You may obtain a copy of the License at',
  'Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for the specific language governing permissions and limitations under the License.',
  'copyright notice that is included in or attached to the work',
];

const APACHE_2_CANONICAL_PATTERNS: RegExp[] = [
  /https?:\/\/www\.apache\.org\/licenses\/(?:LICENSE-2\.0)?/gi,
  ...APACHE_2_CANONICAL_CLAUSES.map(makeClauseRegex),
];

function verifyCanonicalPermissiveText(
  rawText: string,
  allowedSpdxPattern: RegExp,
  canonicalPatterns: RegExp[],
): boolean {
  let remaining = stripStandardCopyrightAndSpdxLines(
    normalizeLicenseForCanonicalCheck(rawText),
    allowedSpdxPattern,
  );
  for (const pattern of canonicalPatterns) {
    remaining = remaining.replace(pattern, ' ');
  }
  const residual = remaining.replace(/[\s.,;:()[\]"'#*_-]+/g, '');
  return residual.length === 0;
}

export function detectLicenseFromText(text: string): LicenseMatch | null {
  const sample = text;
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
    if (verifyCanonicalPermissiveText(sample, /^MIT$/i, MIT_CANONICAL_PATTERNS)) {
      return { spdxId: 'MIT', licenseName: 'MIT License', permissive: true };
    }
    return {
      spdxId: 'MIT-Modified',
      licenseName: 'Modified MIT License (Unrecognized Extra Clauses)',
      permissive: false,
      classificationOverride: 'restricted-modified-license',
    };
  }
  if (
    lower.includes('apache license') &&
    (lower.includes('version 2.0') || lower.includes('apache.org/licenses/license-2.0'))
  ) {
    if (verifyCanonicalPermissiveText(sample, /^Apache-2\.0$/i, APACHE_2_CANONICAL_PATTERNS)) {
      return { spdxId: 'Apache-2.0', licenseName: 'Apache License 2.0', permissive: true };
    }
    return {
      spdxId: 'Apache-2.0-Modified',
      licenseName: 'Modified Apache License 2.0 (Unrecognized Extra Clauses)',
      permissive: false,
      classificationOverride: 'restricted-modified-license',
    };
  }
  if (
    lower.includes('redistribution and use in source and binary forms') &&
    lower.includes('neither the name of')
  ) {
    if (verifyCanonicalPermissiveText(sample, /^BSD-3-Clause$/i, BSD_CANONICAL_PATTERNS)) {
      return { spdxId: 'BSD-3-Clause', licenseName: 'BSD 3-Clause License', permissive: true };
    }
    return {
      spdxId: 'BSD-3-Clause-Modified',
      licenseName: 'Modified BSD 3-Clause License (Unrecognized Extra Clauses)',
      permissive: false,
      classificationOverride: 'restricted-modified-license',
    };
  }
  if (
    lower.includes('redistribution and use in source and binary forms') &&
    lower.includes('redistributions in binary form')
  ) {
    if (verifyCanonicalPermissiveText(sample, /^BSD-2-Clause$/i, BSD_CANONICAL_PATTERNS)) {
      return { spdxId: 'BSD-2-Clause', licenseName: 'BSD 2-Clause License', permissive: true };
    }
    return {
      spdxId: 'BSD-2-Clause-Modified',
      licenseName: 'Modified BSD 2-Clause License (Unrecognized Extra Clauses)',
      permissive: false,
      classificationOverride: 'restricted-modified-license',
    };
  }
  if (
    lower.includes('isc license') ||
    lower.includes('permission to use, copy, modify, and/or distribute this software for any purpose with or without fee')
  ) {
    if (verifyCanonicalPermissiveText(sample, /^ISC$/i, ISC_CANONICAL_PATTERNS)) {
      return { spdxId: 'ISC', licenseName: 'ISC License', permissive: true };
    }
    return {
      spdxId: 'ISC-Modified',
      licenseName: 'Modified ISC License (Unrecognized Extra Clauses)',
      permissive: false,
      classificationOverride: 'restricted-modified-license',
    };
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
    (!fieldMatch || fieldMatch.permissive) &&
    (textMatch?.classificationOverride === 'split-license-restricted-assets' ||
      SPLIT_LICENSE_ASSETS_REGEX.test(combinedContext));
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
        (textMatch && !textMatch.permissive ? textMatch.spdxId : undefined) ??
        (fieldMatch && !fieldMatch.permissive ? fieldMatch.spdxId : undefined) ??
        (hasNonCommercialRider ? 'MIT-NonCommercial' : undefined) ??
        textMatch?.spdxId ??
        fieldMatch?.spdxId ??
        'PROPRIETARY-PRO',
      licenseName:
        (textMatch && !textMatch.permissive ? textMatch.licenseName : undefined) ??
        (fieldMatch && !fieldMatch.permissive ? fieldMatch.licenseName : undefined) ??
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

  if (textMatch?.classificationOverride === 'restricted-modified-license') {
    warnings.push(
      'Modified permissive license text detected (unrecognized extra clauses outside canonical license template): failing closed.',
    );
    return {
      name: input.name,
      category: 'proprietary-pro',
      spdxId: textMatch.spdxId,
      licenseName: textMatch.licenseName,
      redistributionAllowed: false,
      commercialSaaSAllowed: false,
      selfHostedKitResaleAllowed: false,
      creditDependency: hasCreditDependency,
      warnings,
    };
  }

  if (fieldMatch && !fieldMatch.permissive) {
    warnings.push(
      `Non-permissive SPDX expression declared (${fieldMatch.spdxId}): failing closed for redistribution, commercial SaaS, and kit resale.`,
    );
    return {
      name: input.name,
      category: 'proprietary-pro',
      spdxId: fieldMatch.spdxId,
      licenseName: fieldMatch.licenseName,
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

function extractLicenseFieldFromPkgJsonContent(content: string): string | undefined {
  try {
    const pkg = JSON.parse(content) as { license?: unknown };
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

function collectPackageManifestLicenses(
  repoDir: string,
  canonicalRepoDir: string,
  unrecognizedLicenseFiles: Array<{ file: string; reason: string }>,
): {
  rootLicenseField?: string;
  rootMatch: LicenseMatch | null;
  subPackageEntries: ManifestLicenseEntry[];
} {
  const seenUnrecognized = new Set(unrecognizedLicenseFiles.map((u) => u.file));
  const recordUnrecognized = (relPath: string, reason: string): void => {
    const normalized = relPath.split(path.sep).join('/');
    if (seenUnrecognized.has(normalized)) return;
    seenUnrecognized.add(normalized);
    unrecognizedLicenseFiles.push({ file: normalized, reason });
  };

  const readContainedManifestContent = (pkgPath: string, relPath: string): string | null => {
    try {
      lstatSync(pkgPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return null;
      }
      recordUnrecognized(relPath, `could not be inspected ("${relPath}")`);
      return null;
    }
    const readRes = readContainedRegularFile(pkgPath, relPath, canonicalRepoDir);
    if (!readRes.ok) {
      recordUnrecognized(relPath, readRes.reason);
      return null;
    }
    return readRes.content;
  };

  const resolveContainedSubpackageDir = (
    dirPath: string,
    relPath: string,
  ): string | null => {
    let st;
    try {
      st = lstatSync(dirPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return null;
      }
      recordUnrecognized(relPath, `could not be inspected ("${relPath}")`);
      return null;
    }

    if (st.isSymbolicLink()) {
      let realDir: string;
      try {
        realDir = realpathSync(dirPath);
      } catch {
        recordUnrecognized(
          relPath,
          `is a dangling or unreadable subpackage symlink ("${relPath}")`,
        );
        return null;
      }
      if (!isContainedInCanonicalDir(canonicalRepoDir, realDir)) {
        recordUnrecognized(
          relPath,
          `escapes repository root via subpackage symlink ("${relPath}")`,
        );
        return null;
      }
      let targetStat;
      try {
        targetStat = statSync(realDir);
      } catch {
        recordUnrecognized(relPath, `cannot be verified on disk ("${relPath}")`);
        return null;
      }
      return targetStat.isDirectory() ? realDir : null;
    }

    if (!st.isDirectory()) return null;
    let realDir: string;
    try {
      realDir = realpathSync(dirPath);
    } catch {
      recordUnrecognized(relPath, `cannot be resolved on disk ("${relPath}")`);
      return null;
    }
    if (!isContainedInCanonicalDir(canonicalRepoDir, realDir)) {
      recordUnrecognized(
        relPath,
        `escapes repository root via symlink ("${relPath}")`,
      );
      return null;
    }
    return realDir;
  };

  const rootPkgContent = readContainedManifestContent(
    path.join(repoDir, 'package.json'),
    'package.json',
  );
  const rootLicenseField =
    rootPkgContent !== null
      ? extractLicenseFieldFromPkgJsonContent(rootPkgContent)
      : undefined;
  const rootMatch = rootLicenseField ? detectLicenseFromSpdxField(rootLicenseField) : null;

  const subPackageEntries: ManifestLicenseEntry[] = [];
  const subPackageRoots = ['packages', 'apps', 'registry'] as const;
  const visitedRealDirs = new Set<string>();

  const inspectManifestPath = (subPkgPath: string, relPath: string): void => {
    const content = readContainedManifestContent(subPkgPath, relPath);
    if (content === null) return;
    const field = extractLicenseFieldFromPkgJsonContent(content);
    if (!field) return;
    const match = detectLicenseFromSpdxField(field);
    if (!match) return;
    subPackageEntries.push({
      relPath: relPath.split(path.sep).join('/'),
      licenseField: field,
      match,
    });
  };

  const scanPackagesDir = (dir: string, relPrefix: string, depth: number): void => {
    if (depth > 2) return;
    const realDir = resolveContainedSubpackageDir(dir, relPrefix);
    if (!realDir || visitedRealDirs.has(realDir)) return;
    visitedRealDirs.add(realDir);

    let entries;
    try {
      entries = readdirSync(realDir, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
    } catch {
      return;
    }
    for (const entry of entries) {
      if (SKIPPED_PACKAGE_DIRS.has(entry.name)) continue;
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const subDir = path.join(realDir, entry.name);
      const subRel = `${relPrefix}/${entry.name}`;
      const resolvedSubDir = resolveContainedSubpackageDir(subDir, subRel);
      if (!resolvedSubDir) continue;
      inspectManifestPath(path.join(resolvedSubDir, 'package.json'), `${subRel}/package.json`);
      if (depth < 2) {
        scanPackagesDir(resolvedSubDir, subRel, depth + 1);
      }
    }
  };

  for (const rootSubdir of subPackageRoots) {
    const rootSubdirPath = path.join(repoDir, rootSubdir);
    const resolvedRootSubdir = resolveContainedSubpackageDir(rootSubdirPath, rootSubdir);
    if (resolvedRootSubdir) {
      inspectManifestPath(
        path.join(resolvedRootSubdir, 'package.json'),
        `${rootSubdir}/package.json`,
      );
      scanPackagesDir(resolvedRootSubdir, rootSubdir, 1);
    }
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
  const seenLicenseRelPaths = new Set<string>();
  const textMatches: Array<{ file: string; match: LicenseMatch }> = [];
  const unrecognizedLicenseFiles: Array<{ file: string; reason: string }> = [];
  let rootLicenseFilesCount = 0;
  let copyrightNotice: string | undefined;

  let canonicalRepoDir: string | null = null;
  if (existsSync(repoDir)) {
    try {
      canonicalRepoDir = realpathSync(repoDir);
    } catch {
      canonicalRepoDir = null;
    }
  }

  if (canonicalRepoDir !== null) {
    const repoRootCanonical = canonicalRepoDir;
    const visitedRealDirs = new Set<string>([repoRootCanonical]);
    let visitedDirsCount = 0;

    const recordAndInspectLicenseFile = (
      fullPath: string,
      relPath: string,
      isRoot: boolean,
    ): void => {
      const normalizedRel = relPath.split(path.sep).join('/');
      if (seenLicenseRelPaths.has(normalizedRel)) return;
      seenLicenseRelPaths.add(normalizedRel);
      licenseFilesFound.push(normalizedRel);
      if (isRoot) {
        rootLicenseFilesCount += 1;
      }
      const readResult = readContainedRegularFile(fullPath, normalizedRel, repoRootCanonical);
      if (!readResult.ok) {
        unrecognizedLicenseFiles.push({ file: normalizedRel, reason: readResult.reason });
        return;
      }
      const content = readResult.content;
      if (!copyrightNotice) {
        copyrightNotice = extractCopyrightNotice(content);
      }
      const detected = content.trim().length > 0 ? detectLicenseFromText(content) : null;
      if (detected) {
        textMatches.push({ file: normalizedRel, match: detected });
      } else {
        unrecognizedLicenseFiles.push({
          file: normalizedRel,
          reason: 'is empty or contains unrecognized/custom license text',
        });
      }
    };

    const walkLicensesDirectory = (
      dirPath: string,
      relPrefix: string,
      isSymlink: boolean,
    ): void => {
      const normalizedRel = relPrefix.split(path.sep).join('/');
      let realDir: string;
      try {
        realDir = realpathSync(dirPath);
      } catch {
        if (isSymlink && !seenLicenseRelPaths.has(normalizedRel)) {
          seenLicenseRelPaths.add(normalizedRel);
          licenseFilesFound.push(normalizedRel);
          unrecognizedLicenseFiles.push({
            file: normalizedRel,
            reason: `is a dangling or unreadable LICENSES directory symlink ("${normalizedRel}")`,
          });
        }
        return;
      }
      if (!isContainedInCanonicalDir(repoRootCanonical, realDir)) {
        if (!seenLicenseRelPaths.has(normalizedRel)) {
          seenLicenseRelPaths.add(normalizedRel);
          licenseFilesFound.push(normalizedRel);
          unrecognizedLicenseFiles.push({
            file: normalizedRel,
            reason: `escapes repository root via LICENSES directory symlink ("${normalizedRel}")`,
          });
        }
        return;
      }
      let dirStat;
      try {
        dirStat = statSync(realDir);
      } catch {
        return;
      }
      if (!dirStat.isDirectory()) {
        if (isSymlink && !seenLicenseRelPaths.has(normalizedRel)) {
          seenLicenseRelPaths.add(normalizedRel);
          licenseFilesFound.push(normalizedRel);
          unrecognizedLicenseFiles.push({
            file: normalizedRel,
            reason: `does not resolve to a directory ("${normalizedRel}")`,
          });
        }
        return;
      }
      if (visitedRealDirs.has(realDir) || visitedDirsCount >= MAX_LICENSE_SCAN_DIRS) {
        return;
      }
      visitedRealDirs.add(realDir);
      visitedDirsCount += 1;

      let entries;
      try {
        entries = readdirSync(realDir, { withFileTypes: true }).sort((a, b) =>
          a.name.localeCompare(b.name),
        );
      } catch {
        return;
      }

      for (const entry of entries) {
        const childFull = path.join(realDir, entry.name);
        const childRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walkLicensesDirectory(childFull, childRel, false);
        } else if (entry.isFile()) {
          recordAndInspectLicenseFile(childFull, childRel, false);
        } else if (entry.isSymbolicLink()) {
          let realChild: string;
          try {
            realChild = realpathSync(childFull);
          } catch {
            recordAndInspectLicenseFile(childFull, childRel, false);
            continue;
          }
          if (!isContainedInCanonicalDir(repoRootCanonical, realChild)) {
            recordAndInspectLicenseFile(childFull, childRel, false);
            continue;
          }
          let childStat;
          try {
            childStat = statSync(realChild);
          } catch {
            recordAndInspectLicenseFile(childFull, childRel, false);
            continue;
          }
          if (childStat.isDirectory()) {
            walkLicensesDirectory(childFull, childRel, true);
          } else {
            recordAndInspectLicenseFile(childFull, childRel, false);
          }
        }
      }
    };

    const walkWorkspaceDir = (dirPath: string, relPrefix: string, depth: number): void => {
      if (depth > MAX_LICENSE_SCAN_DEPTH || visitedDirsCount >= MAX_LICENSE_SCAN_DIRS) return;
      let realDir: string;
      try {
        realDir = realpathSync(dirPath);
      } catch {
        return;
      }
      if (!isContainedInCanonicalDir(repoRootCanonical, realDir)) return;
      if (depth > 0) {
        if (visitedRealDirs.has(realDir)) return;
        visitedRealDirs.add(realDir);
        visitedDirsCount += 1;
      }

      let entries;
      try {
        entries = readdirSync(dirPath, { withFileTypes: true }).sort((a, b) =>
          a.name.localeCompare(b.name),
        );
      } catch {
        return;
      }

      for (const entry of entries) {
        if (
          (entry.isFile() || entry.isSymbolicLink()) &&
          LICENSE_FILE_BASENAME_REGEX.test(entry.name)
        ) {
          const childFull = path.join(dirPath, entry.name);
          const childRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
          recordAndInspectLicenseFile(childFull, childRel, depth === 0);
        }
      }

      for (const entry of entries) {
        if (
          (entry.isDirectory() || entry.isSymbolicLink()) &&
          LICENSES_DIR_BASENAME_REGEX.test(entry.name)
        ) {
          const childFull = path.join(dirPath, entry.name);
          const childRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
          walkLicensesDirectory(childFull, childRel, entry.isSymbolicLink());
        }
      }

      if (depth < MAX_LICENSE_SCAN_DEPTH) {
        for (const entry of entries) {
          if (
            !entry.isDirectory() ||
            LICENSES_DIR_BASENAME_REGEX.test(entry.name) ||
            SKIPPED_LICENSE_SCAN_DIRS.has(entry.name)
          ) {
            continue;
          }
          if (visitedDirsCount >= MAX_LICENSE_SCAN_DIRS) break;
          const childFull = path.join(dirPath, entry.name);
          const childRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
          walkWorkspaceDir(childFull, childRel, depth + 1);
        }
      }
    };

    walkWorkspaceDir(repoDir, '', 0);

    if (!copyrightNotice) {
      const noticePath = path.join(repoDir, 'NOTICE');
      if (existsSync(noticePath)) {
        const noticeRes = readContainedRegularFile(noticePath, 'NOTICE', repoRootCanonical);
        if (noticeRes.ok) {
          copyrightNotice = extractCopyrightNotice(noticeRes.content);
        }
      }
    }
  }

  const { rootLicenseField, rootMatch, subPackageEntries } =
    canonicalRepoDir !== null
      ? collectPackageManifestLicenses(repoDir, canonicalRepoDir, unrecognizedLicenseFiles)
      : { rootLicenseField: undefined, rootMatch: null, subPackageEntries: [] };

  const nonPermissiveNotes: string[] = [];
  let firstNonPermissive: LicenseMatch | null = null;

  if (canonicalRepoDir !== null) {
    const readmeCandidates = readdirSync(repoDir, { withFileTypes: true })
      .filter(
        (entry) =>
          (entry.isFile() || entry.isSymbolicLink()) &&
          /^readme(?:\.(?:md|txt|rst))?$/i.test(entry.name),
      )
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
    for (const readmeFile of readmeCandidates) {
      const readmeRes = readContainedRegularFile(
        path.join(repoDir, readmeFile),
        readmeFile,
        canonicalRepoDir,
      );
      if (!readmeRes.ok) {
        const match: LicenseMatch = {
          spdxId: 'CUSTOM-UNVERIFIED',
          licenseName: 'Unrecognized / Custom License Text',
          permissive: false,
          classificationOverride: 'unknown-restricted',
        };
        if (!firstNonPermissive) firstNonPermissive = match;
        nonPermissiveNotes.push(
          `Root README file "${readmeFile}" ${readmeRes.reason}; failing closed.`,
        );
        continue;
      }
      const readmeContent = readmeRes.content;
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
        `Non-permissive license detected in license file ${tm.file}: ${tm.match.spdxId}.`,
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

  for (const unrecognized of unrecognizedLicenseFiles) {
    const match: LicenseMatch = {
      spdxId: 'CUSTOM-UNVERIFIED',
      licenseName: 'Unrecognized / Custom License Text',
      permissive: false,
      classificationOverride: 'unknown-restricted',
    };
    if (!firstNonPermissive) firstNonPermissive = match;
    nonPermissiveNotes.push(
      `License file "${unrecognized.file}" ${unrecognized.reason}; failing closed so manifest metadata cannot override it.`,
    );
  }

  if (rootLicenseFilesCount === 0 && !firstNonPermissive) {
    nonPermissiveNotes.push(
      'No root LICENSE/COPYING/UNLICENSE file found; failing closed rather than trusting package.json license metadata alone.',
    );
  }

  const packageLicenseField =
    rootLicenseField ??
    subPackageEntries.find((e) => !e.match.permissive)?.licenseField ??
    subPackageEntries[0]?.licenseField;

  const firstPermissive =
    rootLicenseFilesCount > 0
      ? (textMatches.find((t) => t.match.permissive)?.match ?? null)
      : null;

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

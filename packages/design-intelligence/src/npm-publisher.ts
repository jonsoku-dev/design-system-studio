import { execFileSync } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DesignSystemSpec } from '@dss/core-graph';
import { validateDesignMd } from './anti-slop.js';
import { slugify } from './types.js';

function isPathInsideCanonicalRoot(canonicalRoot: string, candidate: string): boolean {
  const rel = path.relative(canonicalRoot, candidate);
  return (
    rel === '' ||
    (rel !== '..' &&
      !rel.startsWith(`..${path.sep}`) &&
      !rel.startsWith('../') &&
      !path.isAbsolute(rel))
  );
}

export function ensureSafeWriteRootDir(rootDir: string): string {
  const absRoot = path.resolve(rootDir);
  try {
    const st = lstatSync(absRoot);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to write into symlinked root directory: "${absRoot}".`);
    }
    if (!st.isDirectory()) {
      throw new Error(`Write root path is not a directory: "${absRoot}".`);
    }
    return realpathSync(absRoot);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      throw err;
    }
  }

  const missingSegments: string[] = [];
  let cursor = absRoot;
  while (true) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    missingSegments.unshift(path.basename(cursor));
    cursor = parent;
    try {
      const st = lstatSync(cursor);
      if (st.isSymbolicLink()) {
        try {
          realpathSync(cursor);
        } catch {
          throw new Error(`Refusing to create directory under dangling symlink: "${cursor}".`);
        }
      }
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw err;
    }
  }

  const baseReal = realpathSync(cursor);
  let buildCursor = baseReal;
  for (const segment of missingSegments) {
    buildCursor = path.join(buildCursor, segment);
    try {
      const st = lstatSync(buildCursor);
      if (st.isSymbolicLink()) {
        throw new Error(
          `Refusing to traverse symlink while creating root directory: "${buildCursor}".`,
        );
      }
      if (!st.isDirectory()) {
        throw new Error(`Refusing to create directory over non-directory path: "${buildCursor}".`);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw err;
      mkdirSync(buildCursor);
    }
  }
  return realpathSync(absRoot);
}

export function assertSafeRegularWriteTarget(
  rootDir: string,
  targetFilePath: string,
  options?: { allowDirectory?: boolean },
): string {
  const absRoot = path.resolve(rootDir);
  let rootStat;
  try {
    rootStat = lstatSync(absRoot);
  } catch {
    throw new Error(`Write root directory does not exist: "${absRoot}".`);
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error(`Write root must be a real directory (not a symlink): "${absRoot}".`);
  }
  const canonicalRoot = realpathSync(absRoot);

  const absTarget = path.resolve(targetFilePath);
  let lexicalRel: string;
  if (isPathInsideCanonicalRoot(canonicalRoot, absTarget)) {
    lexicalRel = path.relative(canonicalRoot, absTarget);
  } else if (isPathInsideCanonicalRoot(absRoot, absTarget)) {
    lexicalRel = path.relative(absRoot, absTarget);
  } else {
    throw new Error(
      `Refusing to write outside root boundary: "${targetFilePath}" escapes "${canonicalRoot}".`,
    );
  }

  if (!lexicalRel || lexicalRel === '.') {
    if (options?.allowDirectory) {
      return canonicalRoot;
    }
    throw new Error(`Refusing to overwrite root directory as a file: "${targetFilePath}".`);
  }

  const segments = lexicalRel.split(path.sep).filter(Boolean);
  let probe = canonicalRoot;
  for (let i = 0; i < segments.length; i += 1) {
    const isLast = i === segments.length - 1;
    probe = path.join(probe, segments[i]!);
    let st;
    try {
      st = lstatSync(probe);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        break;
      }
      throw new Error(
        `Unable to inspect write target segment "${probe}": ${(err as Error).message}`,
      );
    }
    if (st.isSymbolicLink()) {
      throw new Error(
        `Refusing to write through symlink (including dangling symlinks) at "${probe}" inside "${canonicalRoot}".`,
      );
    }
    if (!isLast && !st.isDirectory()) {
      throw new Error(`Refusing to traverse non-directory segment "${probe}".`);
    }
    if (isLast) {
      if (options?.allowDirectory) {
        if (!st.isDirectory()) {
          throw new Error(`Expected directory at "${probe}" inside "${canonicalRoot}".`);
        }
      } else if (!st.isFile()) {
        throw new Error(`Refusing to overwrite non-regular file target "${probe}".`);
      }
    }
    const realProbe = realpathSync(probe);
    if (!isPathInsideCanonicalRoot(canonicalRoot, realProbe)) {
      throw new Error(`Resolved path "${realProbe}" escapes canonical root "${canonicalRoot}".`);
    }
  }

  const canonicalTarget = path.join(canonicalRoot, ...segments);
  const parentDir = path.dirname(canonicalTarget);
  if (existsSync(parentDir)) {
    const realParent = realpathSync(parentDir);
    if (!isPathInsideCanonicalRoot(canonicalRoot, realParent)) {
      throw new Error(`Resolved parent "${realParent}" escapes canonical root "${canonicalRoot}".`);
    }
  }
  return canonicalTarget;
}

export interface NpmPublishCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type NpmPublishCommandRunner = (
  command: string,
  args: string[],
  cwd: string,
) => NpmPublishCommandResult;

export interface PrepareNpmPackageOptions {
  packageName?: string;
  version?: string;
  visibility?: 'public' | 'personal' | 'private';
  allowPublicPrivateOverride?: boolean;
  skipCompile?: boolean;
  compilerResolver?: (name: 'typescript' | 'esbuild') => unknown;
}

export interface PrepareNpmPackageResult {
  packageDir: string;
  packageName: string;
  version: string;
  compiled: boolean;
  compiledFiles: string[];
  tarballFiles: string[];
  privateLocked: true;
  compilerUsed: 'typescript-api' | 'esbuild-fallback' | 'none-compiler-required';
  diagnostics: string[];
  warnings: string[];
}

export interface PlanNpmPublishOptions {
  packageName?: string;
  registry?: string;
  access?: 'public' | 'restricted';
  allowPublicPrivateOverride?: boolean;
  visibility?: 'public' | 'personal' | 'private';
  compilerResolver?: PrepareNpmPackageOptions['compilerResolver'];
}

export interface PlanNpmPublishResult {
  readyToPublish: boolean;
  packageName: string;
  version: string;
  access: 'public' | 'restricted';
  registry: string;
  tarballFiles: string[];
  publishPlanDigest: string;
  warnings: string[];
  blockers: string[];
  manualCommand: string;
  published: false;
  dryRun: true;
}

export interface ExecuteNpmPublishOptions extends PlanNpmPublishOptions {
  dryRun?: boolean;
  userExplicitlyApproved?: boolean;
  approvedBy?: string;
  confirmationToken?: string;
  expectedConfirmationToken?: string;
  keepUnlocked?: boolean;
  commandRunner?: NpmPublishCommandRunner;
}

export interface ExecuteNpmPublishResult {
  published: boolean;
  dryRun: boolean;
  packageName: string;
  version: string;
  access: 'public' | 'restricted';
  registry: string;
  exitCode: number;
  auditNote: string;
  blockers: string[];
  warnings: string[];
  manualCommand: string;
}

const DEFAULT_NPM_REGISTRY = 'https://registry.npmjs.org/';

const NON_HUMAN_EXACT_TOKENS: ReadonlySet<string> = new Set([
  // AI assistants / coding agents / automation actors
  'antigravity',
  'anthropic',
  'codex',
  'openai',
  'chatgpt',
  'llm',
  'bot',
  'agent',
  'worker',
  'system',
  'assistant',
  'automation',
  'autopilot',
  'orchestrator',
  'copilot',
  'cursor',
  'devin',
  'claudecode',
  'claudeopus',
  'claudesonnet',
  'claudehaiku',
  'githubactions',
  'gitlabci',
  'travisci',
  'snykbot',
  'cibot',
  'o4mini',
  // CI / dependency bots
  'dependabot',
  'renovate',
  'circleci',
  'jenkins',
  'buildkite',
  'teamcity',
  // Model families (standalone or with version/tier words)
  'opus',
  'sonnet',
  'haiku',
  'gpt',
  'gemini',
  'grok',
  'llama',
  'mistral',
  'qwen',
  'deepseek',
  'kimi',
  'fable',
  'o1',
  'o3',
  'o4',
]);

const NON_HUMAN_FUSED_DIGIT_TOKEN_PATTERN =
  /^(?:gpt|opus|sonnet|haiku|claude|gemini|grok|llama|mistral|qwen|deepseek|kimi|fable|codex|antigravity|anthropic|copilot|cursor|devin|chatgpt|openai|llm|bot|agent|worker|assistant|automation|orchestrator|system|ai|auto|o[134])\d+[a-z0-9]*$/i;

const CLAUDE_NON_HUMAN_COMPANION_TOKENS: ReadonlySet<string> = new Set([
  'code',
  'opus',
  'sonnet',
  'haiku',
  'fable',
  'kimi',
  'gpt',
  'gemini',
  'grok',
  'llama',
  'mistral',
  'qwen',
  'deepseek',
  'o1',
  'o3',
  'o4',
  'bot',
  'agent',
  'cli',
  'ai',
  'auto',
  'worker',
  'assistant',
  'automation',
  'orchestrator',
  'system',
  'pro',
  'ultra',
  'flash',
  'turbo',
  'mini',
  'nano',
  'max',
  'instant',
  'desktop',
  'studio',
  'api',
  'sdk',
  'dev',
  'model',
  'llm',
]);

// Automation/tool/model words that identify "ai ..." or "auto ..." as non-human,
// while allowing genuine human names like "Ai Tanaka" or "Auto Nakamura".
const AI_AUTO_NON_HUMAN_COMPANION_TOKENS: ReadonlySet<string> = new Set([
  'run',
  'runner',
  'approve',
  'approver',
  'approval',
  'merge',
  'merger',
  'publish',
  'publisher',
  'deploy',
  'deployer',
  'release',
  'script',
  'task',
  'job',
  'pipeline',
  'workflow',
  'ops',
  'ci',
  'cd',
  'cli',
  'api',
  'sdk',
  'dev',
  'code',
  'coder',
  'model',
  'engine',
  'service',
  'tool',
  'pilot',
  'gen',
  'generated',
  'generator',
  'review',
  'reviewer',
  'eval',
  'evaluator',
  'test',
  'tester',
  'check',
  'checker',
  'guard',
  'sync',
  'watch',
  'watcher',
  'daemon',
  'cron',
  'hook',
  'trigger',
  'action',
  'actions',
  'pro',
  'ultra',
  'flash',
  'turbo',
  'mini',
  'nano',
  'max',
  'plus',
  'studio',
  'desktop',
  'cloud',
  'server',
  'client',
  'helper',
  'mode',
  'exec',
  'executor',
  'process',
  'processor',
  'handler',
  'manager',
  'controller',
  'monitor',
  'scanner',
  'analyzer',
  'builder',
  'compiler',
  'fixer',
  'linter',
  'formatter',
  'user',
  'account',
  'actor',
  'admin',
  'chat',
  'design',
  'mcp',
  'plugin',
  'github',
  'gitlab',
  'bitbucket',
  'azure',
  'travis',
  'snyk',
  'claude',
]);

const O4_MODEL_TIER_TOKENS: ReadonlySet<string> = new Set([
  'mini',
  'pro',
  'preview',
  'high',
  'turbo',
  'nano',
]);

const DOTTED_MODEL_VERSION_REGEX =
  /(?:^|[\s._:/@-])\p{L}[\p{L}\p{N}_-]*\s+\d+\.\d+(?:\.\d+)?(?=$|[\s._:/@-])/iu;
const BOT_BRACKET_SUFFIX_REGEX = /\[bot\]$/i;

const INVISIBLE_APPROVER_FORMAT_CHARS_REGEX =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\uFFA0\p{Cf}]/gu;

const CONFUSABLE_APPROVER_HOMOGLYPH_MAP: Readonly<Record<string, string>> = {
  // Cyrillic lowercase confusables
  '\u0430': 'a',
  '\u0435': 'e',
  '\u043E': 'o',
  '\u0440': 'p',
  '\u0441': 'c',
  '\u0443': 'y',
  '\u0445': 'x',
  '\u0456': 'i',
  '\u0458': 'j',
  '\u0455': 's',
  '\u04CF': 'l',
  // Cyrillic uppercase confusables
  '\u0410': 'A',
  '\u0412': 'B',
  '\u0415': 'E',
  '\u041A': 'K',
  '\u041C': 'M',
  '\u041D': 'H',
  '\u041E': 'O',
  '\u0420': 'P',
  '\u0421': 'C',
  '\u0422': 'T',
  '\u0425': 'X',
  '\u0406': 'I',
  '\u0408': 'J',
  '\u0405': 'S',
  '\u04C0': 'I',
  // Greek lowercase confusables
  '\u03B1': 'a',
  '\u03B5': 'e',
  '\u03B9': 'i',
  '\u03BA': 'k',
  '\u03BD': 'v',
  '\u03BF': 'o',
  '\u03C1': 'p',
  '\u03C4': 't',
  '\u03C5': 'u',
  '\u03C7': 'x',
  // Greek uppercase confusables
  '\u0391': 'A',
  '\u0392': 'B',
  '\u0395': 'E',
  '\u0396': 'Z',
  '\u0397': 'H',
  '\u0399': 'I',
  '\u039A': 'K',
  '\u039C': 'M',
  '\u039D': 'N',
  '\u039F': 'O',
  '\u03A1': 'P',
  '\u03A4': 'T',
  '\u03A7': 'X',
};

function foldConfusableApproverHomoglyphs(input: string): string {
  let out = '';
  for (const ch of input) {
    out += CONFUSABLE_APPROVER_HOMOGLYPH_MAP[ch] ?? ch;
  }
  return out;
}

function isNonHumanApproverCandidate(normalized: string): boolean {
  if (!normalized) return true;
  if (!/\p{L}/u.test(normalized)) return true;
  if (BOT_BRACKET_SUFFIX_REGEX.test(normalized)) return true;
  if (DOTTED_MODEL_VERSION_REGEX.test(normalized)) return true;

  const rawTokens = normalized
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((tok) => tok.length > 0);
  if (rawTokens.length === 0) return true;

  const camelSplitTokens = normalized
    .replace(/([\p{Ll}\p{N}])([\p{Lu}])/gu, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((tok) => tok.length > 0);

  for (const tokenList of [rawTokens, camelSplitTokens]) {
    for (const tok of tokenList) {
      if (NON_HUMAN_EXACT_TOKENS.has(tok)) return true;
      if (NON_HUMAN_FUSED_DIGIT_TOKEN_PATTERN.test(tok)) return true;
      if (/^o[134](?:mini|pro|preview|high|turbo|nano|\d.*)$/i.test(tok)) return true;
    }

    for (let i = 0; i < tokenList.length; i += 1) {
      const cur = tokenList[i]!;
      const next = tokenList[i + 1];
      if (cur === 'github' && (next === 'actions' || next === 'action')) return true;
      if (cur === 'gitlab' && (next === 'ci' || next === 'runner')) return true;
      if (cur === 'travis' && next === 'ci') return true;
      if (cur === 'bitbucket' && (next === 'pipelines' || next === 'pipeline')) return true;
      if (cur === 'azure' && (next === 'pipelines' || next === 'pipeline')) return true;
      if (cur === 'snyk' && next === 'bot') return true;
      if (cur === 'ci' && next === 'bot') return true;
      if (cur === 'o4' && next && (O4_MODEL_TIER_TOKENS.has(next) || /^\d/.test(next))) {
        return true;
      }
    }

    if (tokenList.includes('claude')) {
      if (tokenList.length === 1) return true;
      for (let i = 0; i < tokenList.length; i += 1) {
        if (tokenList[i] !== 'claude') continue;
        const otherTokens = tokenList.filter((_, idx) => idx !== i);
        if (
          otherTokens.some(
            (other) =>
              CLAUDE_NON_HUMAN_COMPANION_TOKENS.has(other) ||
              NON_HUMAN_EXACT_TOKENS.has(other) ||
              /^\d/.test(other) ||
              /^v\d/.test(other),
          )
        ) {
          return true;
        }
      }
    }

    if (tokenList.includes('ai') || tokenList.includes('auto')) {
      if (tokenList.length === 1) return true;
      for (let i = 0; i < tokenList.length; i += 1) {
        if (tokenList[i] !== 'ai' && tokenList[i] !== 'auto') continue;
        const otherTokens = tokenList.filter((_, idx) => idx !== i);
        if (
          otherTokens.some(
            (other) =>
              AI_AUTO_NON_HUMAN_COMPANION_TOKENS.has(other) ||
              NON_HUMAN_EXACT_TOKENS.has(other) ||
              /^\d/.test(other) ||
              /^v\d/.test(other),
          )
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

export function isNonHumanApproverId(id: string | undefined): boolean {
  const normalized =
    typeof id === 'string'
      ? id.normalize('NFKC').replace(INVISIBLE_APPROVER_FORMAT_CHARS_REGEX, '').trim()
      : '';
  if (!normalized) return true;
  if (isNonHumanApproverCandidate(normalized)) return true;
  const folded = foldConfusableApproverHomoglyphs(normalized);
  return folded !== normalized && isNonHumanApproverCandidate(folded);
}

const SECRET_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'npm auth token', regex: /npm_[A-Za-z0-9]{16,}/ },
  {
    label: 'npmrc auth token',
    regex:
      /(?:^|[\s:])_authToken\s*=\s*['"]?(?!\$\{)(?!(?:your[_-]|example|placeholder|changeme|replace[_-]|dummy|test[_-]|fake[_-]|xxx|\*\*\*))[^\s'"`]{4,}/i,
  },
  { label: 'GitHub fine-grained PAT', regex: /github_pat_[A-Za-z0-9_]{20,}/ },
  { label: 'GitHub PAT', regex: /gh[pousr]_[A-Za-z0-9_]{16,}/ },
  { label: 'GitLab PAT', regex: /glpat-[A-Za-z0-9_-]{16,}/ },
  {
    label: 'OpenAI/Anthropic API key',
    regex: /sk-(?:ant-[A-Za-z0-9_-]{10,}|proj-[A-Za-z0-9_-]{12,}|[A-Za-z0-9_-]{16,})/,
  },
  { label: 'Stripe live key', regex: /\b(?:sk|rk)_live_[A-Za-z0-9]{8,}/ },
  { label: 'Slack token', regex: /\bxox[baprs]-[A-Za-z0-9-]{6,}/ },
  { label: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{30,}/ },
  { label: 'Figma access token', regex: /\bfigd_[A-Za-z0-9_-]{12,}/ },
  {
    label: 'JWT bearer token',
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  },
  {
    label: 'Credentialed database URL',
    regex:
      /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^/\s:@]+:[^@\s]+@[^\s]+/i,
  },
  { label: 'AWS access key', regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { label: 'Azure Storage account key', regex: /\bAccountKey=[A-Za-z0-9+/=]{16,}/ },
  {
    label: 'Private key block',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/,
  },
  {
    label: 'Named secret assignment',
    regex:
      /(?<![-A-Za-z0-9_])(?:[A-Z0-9_]*?(?:DB_PASSWORD|AWS_SECRET_ACCESS_KEY|DATABASE_URL|API_KEY|SECRET_KEY|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|SIGNING_KEY|CLIENT_SECRET|WEBHOOK_SECRET|JWT_SECRET|SESSION_SECRET|NEXTAUTH_SECRET|STRIPE_SECRET_KEY|PASSWORD|PASSWD|SECRET|TOKEN)|[A-Z0-9]+_PASS)(?:_[A-Z0-9]+)*\s*(?:=|:|\\":\s*\\"|":\s*")\s*['"]?(?!(?:your[_-]|example|placeholder|changeme|replace[_-]|dummy|test[_-]|fake[_-]|xxx|\*\*\*|\$|process\.env|import\.meta|true|false|null|undefined|string|number|boolean|PASS|FAIL|WAIVED|UNVERIFIED))[^\s'",}\\]{4,}/,
  },
  {
    label: 'Named secret env assignment',
    regex:
      /(?<![-A-Za-z0-9_])(?:[A-Za-z0-9_]*?(?:db_password|db_pass|aws_secret_access_key|database_url|api_key|secret_key|access_token|auth_token|private_key|nextauth_secret|client_secret|jwt_secret|stripe_secret_key|passwd|password))\s*=\s*['"]?(?!(?:your[_-]|example|placeholder|changeme|replace[_-]|dummy|test[_-]|fake[_-]|xxx|\*\*\*|\$|process\.env|import\.meta))[^\s'",}\\]{4,}/i,
  },
  {
    label: 'JSON/JS key-value secret',
    regex:
      /["'](?:password|passwd|apiKey|api_key|secret|secretKey|secret_key|token|accessToken|access_token|authToken|auth_token|privateKey|private_key|clientSecret|client_secret|signingKey|signing_key|jwtSecret|sessionSecret|webhookSecret|dbPassword|dbPass)["']\s*:\s*["'](?!(?:your[_-]|example|placeholder|changeme|replace[_-]|dummy|test[_-]|fake[_-]|xxx|\*\*\*|\$|process\.env|import\.meta|true|false|null|undefined|string|number|boolean|var\(--|--|#))[^"'\r\n]{4,}["']/i,
  },
  {
    label: 'YAML/config key-value secret',
    regex:
      /(?:^|[\r\n])\s*(?:password|passwd|apiKey|api_key|secret|secretKey|secret_key|token|accessToken|access_token|authToken|auth_token|privateKey|private_key|clientSecret|client_secret|signingKey|signing_key|jwtSecret|sessionSecret|webhookSecret|dbPassword|dbPass)\s*:\s*['"]?(?!(?:your[_-]|example|placeholder|changeme|replace[_-]|dummy|test[_-]|fake[_-]|xxx|\*\*\*|\$|process\.env|import\.meta|true|false|null|undefined|string|number|boolean|var\(--|--|#))[^\s'",}\]\r\n]{4,}/i,
  },
];

const RESTRICTED_TARBALL_BASENAME_REGEX =
  /^(?:\.npmrc|\.env(?:\..+)?|\.pypirc|\.netrc|\.htpasswd|id_(?:rsa|ed25519|ecdsa|dsa)(?:\..*)?)$/i;
const RESTRICTED_TARBALL_EXT_REGEX = /\.(?:pem|key|p12|pfx)$/i;
const ALLOWED_PUBLISH_CONFIG_KEYS: ReadonlySet<string> = new Set([
  'access',
  'registry',
  'tag',
  'provenance',
]);
const RISKY_NPM_LIFECYCLE_SCRIPTS = [
  'preinstall',
  'install',
  'postinstall',
  'preuninstall',
  'uninstall',
  'postuninstall',
  'prepublish',
  'prepare',
  'prepublishOnly',
  'prepack',
  'postpack',
  'publish',
  'postpublish',
  'preversion',
  'version',
  'postversion',
  'dependencies',
] as const;
const BUNDLED_DEPENDENCY_FIELDS = ['bundleDependencies', 'bundledDependencies'] as const;
const NODE_MODULES_SEGMENT_REGEX = /(^|\/)node_modules(\/|$)/i;

function isRestrictedSecretTarballFile(relPath: string): boolean {
  const base = path.posix.basename(relPath.replace(/\\/g, '/'));
  return RESTRICTED_TARBALL_BASENAME_REGEX.test(base) || RESTRICTED_TARBALL_EXT_REGEX.test(base);
}

function timingSafeTokenMatch(actual: string, expected: string): boolean {
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

const MACHINE_PATH_REGEX =
  /(?:[/]Users[/][A-Za-z0-9._-]+[/]|[/]home[/][A-Za-z0-9._-]+[/]|[/]root[/]|[/]var[/]folders[/]|[/]private[/](?:var|tmp)[/]|[/]Volumes[/]|[A-Za-z]:\\{1,2}[Uu]sers\\{1,2}[A-Za-z0-9._-]+\\{1,2}|[A-Za-z]:[/][Uu]sers[/][A-Za-z0-9._-]+[/])/;

function normalizeRegistryForCompare(raw: string): string {
  try {
    const parsed = new URL(raw);
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return raw.trim().replace(/\/+$/, '').toLowerCase();
  }
}

function validateRegistryUrl(raw: string): { valid: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { valid: false, reason: `Invalid npm registry URL "${raw}".` };
  }
  if (parsed.protocol === 'https:') {
    return { valid: true };
  }
  if (parsed.protocol === 'http:') {
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost' || host === '::1') {
      return { valid: true };
    }
    return {
      valid: false,
      reason: `Insecure non-loopback HTTP registry URL "${raw}" is not permitted; use https: or explicit loopback (http://127.0.0.1 / http://localhost).`,
    };
  }
  return {
    valid: false,
    reason: `Unsupported npm registry protocol "${parsed.protocol}" in "${raw}"; only https: (or explicit loopback http:) is permitted.`,
  };
}

const AMBIENT_REACT_SHIM_DTS = `
declare module 'react' {
  export type ReactNode =
    | string
    | number
    | boolean
    | null
    | undefined
    | ReactElement
    | ReadonlyArray<ReactNode>;
  export interface ReactElement<P = any, T = any> {
    type: T;
    props: P;
    key: string | null;
  }
  export type ElementType<P = any> = string | ((props: P) => ReactElement | null);
  export interface CSSProperties {
    [key: string]: string | number | undefined;
  }
  export interface SyntheticEvent<T = Element> {
    target: EventTarget & T;
    currentTarget: EventTarget & T;
    preventDefault(): void;
    stopPropagation(): void;
  }
  export interface KeyboardEvent<T = Element> extends SyntheticEvent<T> {
    key: string;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
  }
  export interface MouseEvent<T = Element> extends SyntheticEvent<T> {}
  export interface ChangeEvent<T = Element> extends SyntheticEvent<T> {}
  export interface FocusEvent<T = Element> extends SyntheticEvent<T> {}
  export interface HTMLAttributes<T = HTMLElement> {
    id?: string;
    className?: string;
    style?: CSSProperties;
    role?: string;
    tabIndex?: number;
    hidden?: boolean;
    title?: string;
    children?: ReactNode;
    onClick?: (event: MouseEvent<T>) => void;
    onKeyDown?: (event: KeyboardEvent<T>) => void;
    onFocus?: (event: FocusEvent<T>) => void;
    onBlur?: (event: FocusEvent<T>) => void;
    [dataOrAria: string]: any;
  }
  export interface ButtonHTMLAttributes<T = HTMLButtonElement> extends HTMLAttributes<T> {
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    name?: string;
    value?: string | number;
  }
  export interface InputHTMLAttributes<T = HTMLInputElement> extends HTMLAttributes<T> {
    type?: string;
    disabled?: boolean;
    readOnly?: boolean;
    required?: boolean;
    name?: string;
    value?: string | number;
    defaultValue?: string | number;
    placeholder?: string;
    onChange?: (event: ChangeEvent<T>) => void;
  }
  export interface MutableRefObject<T> {
    current: T;
  }
  export type ComponentPropsWithoutRef<T extends ElementType> =
    T extends 'button'
      ? ButtonHTMLAttributes<HTMLButtonElement>
      : T extends 'input'
        ? InputHTMLAttributes<HTMLInputElement>
        : HTMLAttributes<HTMLElement>;
  export function useState<S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void];
  export function useRef<T>(initial: T): MutableRefObject<T>;
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useId(): string;
  export function useCallback<T extends (...args: any[]) => any>(fn: T, deps: readonly unknown[]): T;
  export function useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  const ReactDefault: Record<string, any>;
  export default ReactDefault;
}
declare module 'react/jsx-runtime' {
  export function jsx(type: any, props: any, key?: any): any;
  export function jsxs(type: any, props: any, key?: any): any;
  export const Fragment: any;
}
declare namespace JSX {
  interface Element {
    type: any;
    props: any;
    key: string | null;
  }
  interface IntrinsicElements {
    [elemName: string]: any;
  }
}
`;

export function buildNpmPackageManifest(options: {
  systemId: string;
  brandName: string;
  version: string;
  styleMode?: string;
  visibility?: 'public' | 'personal' | 'private';
  npmPackageName?: string;
}): Record<string, unknown> {
  const pkgName = options.npmPackageName?.trim() || `@${slugify(options.systemId)}/design-system`;
  const access = options.visibility === 'private' ? 'restricted' : 'public';
  return {
    name: pkgName,
    version: options.version,
    description: `${options.brandName} design system component package${options.styleMode ? ` (${options.styleMode})` : ''}`,
    license: 'MIT',
    private: true,
    type: 'module',
    main: './dist/index.js',
    module: './dist/index.js',
    types: './dist/index.d.ts',
    exports: {
      '.': {
        types: './dist/index.d.ts',
        import: './dist/index.js',
        default: './dist/index.js',
      },
      './tokens.css': './tokens/tokens.css',
      './tailwind-v4.css': './tokens/tailwind-v4.css',
      './tokens.dtcg.json': './tokens/tokens.dtcg.json',
      './package.json': './package.json',
    },
    sideEffects: ['./tokens/tokens.css', './tokens/tailwind-v4.css'],
    files: ['dist', 'tokens', 'DESIGN.md', 'README.md', 'LICENSE'],
    scripts: {
      build: 'tsc -p tsconfig.build.json',
      'pack:dry-run': 'npm pack --dry-run --ignore-scripts',
    },
    publishConfig: {
      access,
    },
    peerDependencies: {
      react: '>=18.0.0',
      'react-dom': '>=18.0.0',
    },
    devDependencies: {
      typescript: '^5.7.0',
      '@types/react': '^19.0.0',
      '@types/react-dom': '^19.0.0',
    },
  };
}

export function buildTsconfigBuildJson(): Record<string, unknown> {
  return {
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      jsx: 'react-jsx',
      strict: true,
      declaration: true,
      declarationMap: true,
      skipLibCheck: true,
      esModuleInterop: true,
      outDir: './dist',
      rootDir: './components',
    },
    include: ['components/**/*'],
  };
}

export function buildNpmPackageReadme(options: {
  brandName: string;
  packageName: string;
  version: string;
}): string {
  return `# ${options.brandName} (\`${options.packageName}\`)

Version \`${options.version}\` — Design System Studio generated React + Tailwind v4 component package.

## Install & Usage

\`\`\`bash
npm install ${options.packageName}
\`\`\`

\`\`\`tsx
import '${options.packageName}/tokens.css';
import { Button, Dialog, Tabs, Select } from '${options.packageName}';
\`\`\`

For Tailwind v4 projects, import the unified single-source theme foundation:

\`\`\`css
@import "${options.packageName}/tailwind-v4.css";
\`\`\`

## Publishing Policy (Strict Human Opt-In Only)

This package defaults to \`"private": true\` as a fail-safe lock to prevent accidental publication.

1. Build and inspect the tarball contents locally:
   \`\`\`bash
   npm run pack:dry-run
   \`\`\`
2. Verify \`DESIGN.md\` is complete and all 6-Contract Anti-Slop checks are reviewed.
3. Only after explicit human decision, set \`"private": false\` (or use the opt-in confirmed \`executeNpmPublish\` workflow) and publish:
   \`\`\`bash
   npm publish --access public --ignore-scripts
   \`\`\`
`;
}

export function buildMitLicenseText(brandName: string): string {
  const year = new Date().getUTCFullYear();
  return `MIT License

Copyright (c) ${year} ${brandName}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
}

export function buildNpmIgnoreText(): string {
  return `examples/
docs-site/
figma/
tests/
spec/
registry/
SOURCE_COPY_USAGE.md
components.json
tsconfig.build.json
*.test.*
`;
}

function readBundleSpec(bundleDir: string): DesignSystemSpec | null {
  const absDir = path.resolve(bundleDir);
  if (!isConfinedRegularFile(absDir, 'spec/design-system.spec.json')) {
    return null;
  }
  const specPath = path.join(absDir, 'spec', 'design-system.spec.json');
  try {
    return JSON.parse(readFileSync(specPath, 'utf8')) as DesignSystemSpec;
  } catch {
    return null;
  }
}

const FALLBACK_ALWAYS_IGNORED_DIRS = new Set(['.git', 'node_modules']);
const FALLBACK_ALWAYS_IGNORED_FILES = new Set(['.DS_Store', 'Thumbs.db']);

function listFilesRecursive(dir: string, baseDir: string, skipDefaultIgnored = false): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    if (skipDefaultIgnored) {
      if (entry.isDirectory() && FALLBACK_ALWAYS_IGNORED_DIRS.has(entry.name)) continue;
      if (
        entry.isFile() &&
        (FALLBACK_ALWAYS_IGNORED_FILES.has(entry.name) || entry.name.endsWith('.tgz'))
      ) {
        continue;
      }
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, baseDir, skipDefaultIgnored));
    } else if (entry.isFile()) {
      results.push(path.relative(baseDir, full).split(path.sep).join('/'));
    }
  }
  return results;
}

function globToRegExp(pattern: string): RegExp {
  let normalized = pattern.replace(/\\/g, '/').replace(/^\.\//, '');
  let regexStr = '^';
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i]!;
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          regexStr += '(?:.*/)?';
          i += 3;
          continue;
        }
        regexStr += '.*';
        i += 2;
        continue;
      }
      regexStr += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      regexStr += '[^/]';
      i += 1;
      continue;
    }
    if (/[.+^${}()|[\]\\]/.test(ch)) {
      regexStr += `\\${ch}`;
    } else {
      regexStr += ch;
    }
    i += 1;
  }
  regexStr += '$';
  return new RegExp(regexStr);
}

function matchesNpmPattern(relPath: string, rawPattern: string, bundleDir: string): boolean {
  const cleaned = rawPattern.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleaned) return false;
  const hasGlob = /[*?]/.test(cleaned);
  const trimmedTrailingSlash = cleaned.replace(/\/+$/, '');
  if (!trimmedTrailingSlash) return false;

  if (!hasGlob) {
    if (relPath === trimmedTrailingSlash || relPath.startsWith(`${trimmedTrailingSlash}/`)) {
      return true;
    }
    const full = path.join(bundleDir, trimmedTrailingSlash);
    if (existsSync(full)) {
      try {
        if (statSync(full).isDirectory()) {
          return relPath.startsWith(`${trimmedTrailingSlash}/`);
        }
      } catch {
        // Ignore stat error
      }
    }
    return false;
  }

  // Exact glob match against relative path
  const directRe = globToRegExp(trimmedTrailingSlash);
  if (directRe.test(relPath)) return true;

  // In npm `files` / `.npmignore`, a pattern without a slash (e.g. "*" or "*.md")
  // can match top-level directories (including their contents) or basename files.
  if (!trimmedTrailingSlash.includes('/')) {
    const firstSegment = relPath.split('/')[0] ?? relPath;
    if (directRe.test(firstSegment)) return true;
    const baseName = path.posix.basename(relPath);
    if (cleaned.startsWith('*.') && directRe.test(baseName)) return true;
  } else {
    // Match directory glob prefix (e.g. "dist/*" matching files inside matching subdir)
    const dirPrefixRe = globToRegExp(`${trimmedTrailingSlash}/**`);
    if (dirPrefixRe.test(relPath)) return true;
  }

  return false;
}

function readIgnorePatterns(bundleDir: string): string[] {
  const npmIgnorePath = path.join(bundleDir, '.npmignore');
  const gitIgnorePath = path.join(bundleDir, '.gitignore');
  const ignorePath = existsSync(npmIgnorePath)
    ? npmIgnorePath
    : existsSync(gitIgnorePath)
      ? gitIgnorePath
      : null;
  if (!ignorePath) return [];
  try {
    return readFileSync(ignorePath, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
  } catch {
    return [];
  }
}

function tryNpmPackDryRunFiles(bundleDir: string): string[] | null {
  if (!existsSync(path.join(bundleDir, 'package.json'))) {
    return null;
  }
  try {
    const stdout = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: bundleDir,
      encoding: 'utf8',
      timeout: 15_000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        npm_config_loglevel: 'silent',
        npm_config_update_notifier: 'false',
      },
    });
    const trimmed = stdout.trim();
    const arrayStart = trimmed.indexOf('[');
    if (arrayStart < 0) return null;
    const parsed = JSON.parse(trimmed.slice(arrayStart)) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const first = parsed[0] as { files?: Array<{ path?: unknown }> } | undefined;
    if (!first || !Array.isArray(first.files)) return null;
    const paths = first.files
      .map((entry) =>
        typeof entry?.path === 'string' ? entry.path.replace(/\\/g, '/').replace(/^\.\//, '') : '',
      )
      .filter((p) => p.length > 0);
    return [...new Set(paths)].sort((a, b) => a.localeCompare(b));
  } catch {
    return null;
  }
}

function collectTarballFilesFallback(bundleDir: string, filesList?: string[]): string[] {
  const allFiles = listFilesRecursive(bundleDir, bundleDir, true);
  const collected = new Set<string>();

  if (existsSync(path.join(bundleDir, 'package.json'))) {
    collected.add('package.json');
  }
  for (const rel of allFiles) {
    const baseLower = path.posix.basename(rel).toLowerCase();
    if (
      !rel.includes('/') &&
      (baseLower === 'readme' ||
        baseLower.startsWith('readme.') ||
        baseLower === 'license' ||
        baseLower.startsWith('license.') ||
        baseLower === 'licence' ||
        baseLower.startsWith('licence.'))
    ) {
      collected.add(rel);
    }
  }

  if (filesList === undefined) {
    const ignorePatterns = readIgnorePatterns(bundleDir);
    for (const rel of allFiles) {
      let ignored = false;
      for (const pat of ignorePatterns) {
        if (pat.startsWith('!')) {
          if (matchesNpmPattern(rel, pat.slice(1), bundleDir)) {
            ignored = false;
          }
        } else if (matchesNpmPattern(rel, pat, bundleDir)) {
          ignored = true;
        }
      }
      if (!ignored) {
        collected.add(rel);
      }
    }
  } else {
    for (const rawEntry of filesList) {
      const entry = rawEntry.trim();
      if (!entry) continue;
      if (entry.startsWith('!')) {
        const negPattern = entry.slice(1);
        for (const rel of [...collected]) {
          if (rel === 'package.json') continue;
          if (matchesNpmPattern(rel, negPattern, bundleDir)) {
            collected.delete(rel);
          }
        }
      } else {
        for (const rel of allFiles) {
          if (matchesNpmPattern(rel, entry, bundleDir)) {
            collected.add(rel);
          }
        }
      }
    }
  }

  return [...collected].sort((a, b) => a.localeCompare(b));
}

function collectTarballFiles(bundleDir: string, filesList?: string[]): string[] {
  const npmPackFiles = tryNpmPackDryRunFiles(bundleDir);
  if (npmPackFiles !== null) {
    return npmPackFiles;
  }
  return collectTarballFilesFallback(bundleDir, filesList);
}

interface TypeScriptApiLike {
  JsxEmit: { ReactJSX: number };
  ModuleKind: { NodeNext: number; ESNext: number };
  ModuleResolutionKind: { NodeNext: number };
  ScriptTarget: { ES2022: number };
  createCompilerHost(options: Record<string, unknown>): Record<string, unknown>;
  createSourceFile(name: string, text: string, version: unknown): unknown;
  createProgram(
    rootNames: string[],
    options: Record<string, unknown>,
    host?: Record<string, unknown>,
  ): {
    emit(): { emitSkipped: boolean; diagnostics: unknown[] };
    getSemanticDiagnostics(): unknown[];
    getSyntacticDiagnostics(): unknown[];
  };
  flattenDiagnosticMessageText(msg: unknown, newLine: string): string;
}

interface EsbuildApiLike {
  transformSync(input: string, opts: Record<string, unknown>): { code: string };
}

function tryLoadCompiler<T>(
  moduleName: 'typescript' | 'esbuild',
  _bundleDir: string,
  customResolver?: PrepareNpmPackageOptions['compilerResolver'],
): T | null {
  if (customResolver) {
    const resolved = customResolver(moduleName);
    return (resolved as T | null | undefined) ?? null;
  }

  // Resolve verifying compiler strictly from trusted host package context; NEVER load
  // untrusted bundleDir/node_modules or arbitrary cwd modules (R6 M8).
  try {
    const req = createRequire(import.meta.url);
    const loaded = req(moduleName) as T | undefined;
    if (loaded) return loaded;
  } catch {
    // Host compiler unavailable; fail closed
  }
  return null;
}

function isEmptyStubJsModule(source: string): boolean {
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '')
    .trim();
  if (withoutComments.length === 0) return true;
  if (/^export\s*\{\s*\}\s*;?$/.test(withoutComments)) return true;

  const hasNamedExportBinding =
    /\bexport\s+(?:default\b|(?:async\s+)?function\b|const\b|let\b|var\b|class\b|\*)/.test(
      withoutComments,
    );
  const hasNonEmptyExportBrace = /\bexport\s*\{\s*[^}\s][^}]*\}/.test(withoutComments);
  const hasCjsExport = /\b(?:module\.exports\s*=|exports\.[A-Za-z_$][A-Za-z0-9_$]*\s*=)/.test(
    withoutComments,
  );
  return !(hasNamedExportBinding || hasNonEmptyExportBrace || hasCjsExport);
}

function compileComponentsWithTypeScript(
  bundleDir: string,
  sourceFiles: string[],
  customResolver?: PrepareNpmPackageOptions['compilerResolver'],
  options?: { emit?: boolean; captureInMemory?: boolean },
): {
  compiledFiles: string[];
  emittedFiles: Map<string, string>;
  diagnostics: string[];
  ok: boolean;
  compilerFound: boolean;
} {
  const shouldEmit = options?.emit ?? true;
  const captureInMemory = options?.captureInMemory ?? false;
  const ts = tryLoadCompiler<TypeScriptApiLike>('typescript', bundleDir, customResolver);
  if (!ts) {
    return {
      compiledFiles: [],
      emittedFiles: new Map<string, string>(),
      diagnostics: [],
      ok: false,
      compilerFound: false,
    };
  }

  const absDir = path.resolve(bundleDir);
  let canonicalAbsDir: string | null = null;
  try {
    canonicalAbsDir = realpathSync(absDir);
  } catch {
    canonicalAbsDir = null;
  }

  let tsLibDir: string | null = null;
  try {
    const req = createRequire(import.meta.url);
    const tsEntry = req.resolve('typescript');
    tsLibDir = realpathSync(path.dirname(tsEntry));
  } catch {
    tsLibDir = null;
  }

  const distDir = path.join(absDir, 'dist');
  if (shouldEmit && !captureInMemory) {
    const safeDistDir = assertSafeRegularWriteTarget(absDir, distDir, { allowDirectory: true });
    mkdirSync(safeDistDir, { recursive: true });
  }

  const findTrustedAncestorNodeModules = (startDir: string): string | null => {
    let current = path.dirname(path.resolve(startDir));
    while (true) {
      const candidate = path.join(current, 'node_modules', '@types', 'react', 'index.d.ts');
      if (existsSync(candidate)) {
        try {
          const realNodeModules = realpathSync(path.join(current, 'node_modules'));
          if (!canonicalAbsDir || !isPathInsideCanonicalRoot(canonicalAbsDir, realNodeModules)) {
            return realNodeModules;
          }
        } catch {
          return null;
        }
      }
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  };
  const trustedAncestorNodeModulesDir = findTrustedAncestorNodeModules(absDir);
  const hasLocalReactTypes = trustedAncestorNodeModulesDir !== null;

  const isAllowedCompilerReadPath = (rawFileName: string): boolean => {
    const resolved = path.resolve(rawFileName);
    const lexicalInsideAbs = isPathInsideCanonicalRoot(absDir, resolved);
    const lexicalInsideCanonical =
      canonicalAbsDir !== null && isPathInsideCanonicalRoot(canonicalAbsDir, resolved);

    if (lexicalInsideAbs || lexicalInsideCanonical) {
      const rel = lexicalInsideAbs
        ? path.relative(absDir, resolved)
        : path.relative(canonicalAbsDir!, resolved);
      if (!rel || rel === '.') return false;
      return isConfinedRegularFile(absDir, rel);
    }

    let realFile: string;
    try {
      realFile = realpathSync(resolved);
    } catch {
      return false;
    }

    const base = path.basename(realFile);
    if (
      tsLibDir &&
      isPathInsideCanonicalRoot(tsLibDir, realFile) &&
      /^lib(?:\.[^/\\]+)*\.d\.ts$/i.test(base)
    ) {
      return true;
    }

    if (
      trustedAncestorNodeModulesDir &&
      isPathInsideCanonicalRoot(trustedAncestorNodeModulesDir, realFile) &&
      (realFile.endsWith('.d.ts') || base === 'package.json')
    ) {
      return true;
    }

    return false;
  };

  const shimVirtualPath = path.join(absDir, 'components', '__dss_ambient_react__.d.ts');
  const compilerOptions: Record<string, unknown> = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    declaration: true,
    declarationMap: true,
    skipLibCheck: true,
    esModuleInterop: true,
    outDir: distDir,
    rootDir: path.join(absDir, 'components'),
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  };

  const host = ts.createCompilerHost(compilerOptions) as Record<
    string,
    (...args: unknown[]) => unknown
  >;
  const origFileExists = host['fileExists']?.bind(host);
  const origReadFile = host['readFile']?.bind(host);
  const origGetSourceFile = host['getSourceFile']?.bind(host);
  const origWriteFile = host['writeFile']?.bind(host);

  const written: string[] = [];
  const emittedFiles = new Map<string, string>();
  host['fileExists'] = (fileName: unknown): unknown => {
    const f = String(fileName);
    if (!hasLocalReactTypes && f === shimVirtualPath) return true;
    if (!isAllowedCompilerReadPath(f)) return false;
    return origFileExists ? origFileExists(fileName) : false;
  };
  host['readFile'] = (fileName: unknown): unknown => {
    const f = String(fileName);
    if (!hasLocalReactTypes && f === shimVirtualPath) return AMBIENT_REACT_SHIM_DTS;
    if (!isAllowedCompilerReadPath(f)) return undefined;
    return origReadFile ? origReadFile(fileName) : undefined;
  };
  host['getSourceFile'] = (
    fileName: unknown,
    languageVersion: unknown,
    ...rest: unknown[]
  ): unknown => {
    const f = String(fileName);
    if (!hasLocalReactTypes && f === shimVirtualPath) {
      return ts.createSourceFile(shimVirtualPath, AMBIENT_REACT_SHIM_DTS, languageVersion);
    }
    if (!isAllowedCompilerReadPath(f)) return undefined;
    return origGetSourceFile ? origGetSourceFile(fileName, languageVersion, ...rest) : undefined;
  };
  host['writeFile'] = (fileName: unknown, data: unknown, ...rest: unknown[]): unknown => {
    if (!shouldEmit) return undefined;
    const outPath = String(fileName);
    const relPath = path.relative(bundleDir, outPath).split(path.sep).join('/');
    written.push(relPath);
    emittedFiles.set(relPath, String(data));
    if (captureInMemory) return undefined;
    const safeOutPath = assertSafeRegularWriteTarget(bundleDir, outPath);
    return origWriteFile ? origWriteFile(safeOutPath, data, ...rest) : undefined;
  };

  const rootFiles = hasLocalReactTypes ? [...sourceFiles] : [...sourceFiles, shimVirtualPath];
  const program = ts.createProgram(rootFiles, compilerOptions, host);
  const formatDiagnostics = (raw: unknown[]): string[] =>
    (raw as Array<{ file?: { fileName: string }; messageText: unknown }>)
      .filter((d) => !d.file || !d.file.fileName.includes('__dss_ambient_react__'))
      .map((d) => {
        const fileLabel = d.file ? path.relative(bundleDir, d.file.fileName) : 'tsconfig';
        return `${fileLabel}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
      });

  const preEmitDiagnostics = formatDiagnostics([
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ]);

  if (!shouldEmit || preEmitDiagnostics.length > 0) {
    return {
      compiledFiles: [],
      emittedFiles,
      diagnostics: preEmitDiagnostics,
      ok: preEmitDiagnostics.length === 0,
      compilerFound: true,
    };
  }

  const emitRes = program.emit();
  const emitDiagnostics = formatDiagnostics(emitRes.diagnostics);
  const diagnostics = [...preEmitDiagnostics, ...emitDiagnostics];

  return {
    compiledFiles: written.sort((a, b) => a.localeCompare(b)),
    emittedFiles,
    diagnostics,
    ok: !emitRes.emitSkipped && written.length > 0 && diagnostics.length === 0,
    compilerFound: true,
  };
}

function normalizeEmittedText(content: string): string {
  return content.replace(/\r\n/g, '\n').trimEnd();
}

export function prepareNpmPackage(
  bundleDir: string,
  options: PrepareNpmPackageOptions = {},
): PrepareNpmPackageResult {
  const absDir = path.resolve(bundleDir);
  if (!existsSync(absDir)) {
    throw new Error(`Bundle directory does not exist: "${absDir}".`);
  }
  const safetyScan = scanBundleTreeForSafety(absDir);
  if (
    safetyScan.absDirIsSymlink ||
    safetyScan.scanFailed ||
    safetyScan.symlinkRelPaths.length > 0
  ) {
    const details =
      safetyScan.symlinkRelPaths.length > 0
        ? `symbolic link(s) detected: ${safetyScan.symlinkRelPaths.join(', ')}`
        : safetyScan.absDirIsSymlink
          ? 'bundleDir root is a symbolic link'
          : 'bundle tree safety scan failed';
    const err = new Error(
      `prepareNpmPackage rejected unsafe symlink in bundle directory "${absDir}" (${details}). Remove all symbolic links before preparing an npm package.`,
    ) as Error & { code?: string };
    err.code = 'NPM_BUNDLE_SYMLINK_REJECTED';
    throw err;
  }

  const spec = readBundleSpec(absDir);
  const pkgPath = assertSafeRegularWriteTarget(absDir, path.join(absDir, 'package.json'));
  const existingPkg = existsSync(pkgPath)
    ? (JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>)
    : null;

  const systemId = spec?.id ?? slugify(path.basename(absDir));
  const brandName = spec?.name ?? systemId;
  const version =
    options.version ??
    (typeof existingPkg?.['version'] === 'string' ? existingPkg['version'] : undefined) ??
    spec?.version ??
    '1.0.0';
  const existingPublishConfig =
    existingPkg &&
    typeof existingPkg['publishConfig'] === 'object' &&
    existingPkg['publishConfig'] !== null
      ? (existingPkg['publishConfig'] as Record<string, unknown>)
      : null;
  const existingAccess = existingPublishConfig?.['access'];
  const specVisibility = spec?.metadata?.['visibility'] as
    | 'public'
    | 'personal'
    | 'private'
    | undefined;
  const isPersistedPrivate = existingAccess === 'restricted' || specVisibility === 'private';

  const visibility: 'public' | 'personal' | 'private' =
    isPersistedPrivate &&
    !(options.visibility === 'public' && options.allowPublicPrivateOverride === true)
      ? 'private'
      : (options.visibility ?? specVisibility ?? 'public');

  const baseManifest = buildNpmPackageManifest({
    systemId,
    brandName,
    version,
    visibility,
    npmPackageName:
      options.packageName ??
      (typeof existingPkg?.['name'] === 'string' ? existingPkg['name'] : undefined),
  });

  // Always preserve fail-safe private: true lock and any configured publishConfig.registry when preparing a package,
  // but NEVER preserve bundleDependencies/bundledDependencies from an existing package.json (R10 M1).
  const mergedPublishConfig: Record<string, unknown> = {
    ...(existingPublishConfig ?? {}),
    ...(baseManifest['publishConfig'] as Record<string, unknown>),
  };
  const sanitizedExistingPkg: Record<string, unknown> = existingPkg ? { ...existingPkg } : {};
  for (const bundledField of BUNDLED_DEPENDENCY_FIELDS) {
    delete sanitizedExistingPkg[bundledField];
  }
  const finalManifest: Record<string, unknown> = {
    ...sanitizedExistingPkg,
    ...baseManifest,
    publishConfig: mergedPublishConfig,
    private: true,
  };
  for (const bundledField of BUNDLED_DEPENDENCY_FIELDS) {
    delete finalManifest[bundledField];
  }
  writeFileSync(
    assertSafeRegularWriteTarget(absDir, pkgPath),
    `${JSON.stringify(finalManifest, null, 2)}\n`,
    'utf8',
  );

  const tsconfigPath = assertSafeRegularWriteTarget(
    absDir,
    path.join(absDir, 'tsconfig.build.json'),
  );
  if (!existsSync(tsconfigPath)) {
    writeFileSync(tsconfigPath, `${JSON.stringify(buildTsconfigBuildJson(), null, 2)}\n`, 'utf8');
  }

  const readmePath = assertSafeRegularWriteTarget(absDir, path.join(absDir, 'README.md'));
  if (!existsSync(readmePath)) {
    writeFileSync(
      readmePath,
      buildNpmPackageReadme({
        brandName,
        packageName: String(finalManifest['name']),
        version,
      }),
      'utf8',
    );
  }

  const licensePath = assertSafeRegularWriteTarget(absDir, path.join(absDir, 'LICENSE'));
  if (!existsSync(licensePath)) {
    writeFileSync(licensePath, buildMitLicenseText(brandName), 'utf8');
  }

  const npmIgnorePath = assertSafeRegularWriteTarget(absDir, path.join(absDir, '.npmignore'));
  if (!existsSync(npmIgnorePath)) {
    writeFileSync(npmIgnorePath, buildNpmIgnoreText(), 'utf8');
  }

  const componentsDir = path.join(absDir, 'components');
  const componentFiles: string[] = [];
  if (existsSync(componentsDir)) {
    const compDirStat = lstatSync(componentsDir);
    if (compDirStat.isSymbolicLink() || !compDirStat.isDirectory()) {
      const err = new Error(
        `prepareNpmPackage rejected unsafe components directory in "${absDir}": components must be a regular directory.`,
      ) as Error & { code?: string };
      err.code = 'NPM_BUNDLE_SYMLINK_REJECTED';
      throw err;
    }
    const rawComponentFiles = readdirSync(componentsDir)
      .filter((f) => /\.(?:tsx?|mts|cts)$/.test(f) && !f.endsWith('.d.ts'))
      .sort((a, b) => a.localeCompare(b));
    for (const file of rawComponentFiles) {
      const relCompPath = path.posix.join('components', file);
      if (!isConfinedRegularFile(absDir, relCompPath)) {
        const err = new Error(
          `prepareNpmPackage rejected non-regular or symlinked component file "${relCompPath}" in "${absDir}".`,
        ) as Error & { code?: string };
        err.code = 'NPM_BUNDLE_SYMLINK_REJECTED';
        throw err;
      }
      componentFiles.push(path.join(componentsDir, file));
    }
  }

  let compiled = false;
  let compiledFiles: string[] = [];
  let diagnostics: string[] = [];
  const warnings: string[] = [];
  let compilerUsed: PrepareNpmPackageResult['compilerUsed'] = 'none-compiler-required';

  if (options.skipCompile) {
    warnings.push(
      'Compilation skipped (skipCompile: true); run "npm run build" (with TypeScript or esbuild) before publishing.',
    );
  } else if (componentFiles.length > 0) {
    const tsCompile = compileComponentsWithTypeScript(
      absDir,
      componentFiles,
      options.compilerResolver,
    );
    if (tsCompile.ok) {
      compiled = true;
      compiledFiles = tsCompile.compiledFiles;
      diagnostics = tsCompile.diagnostics;
      compilerUsed = 'typescript-api';
    } else if (tsCompile.compilerFound) {
      compiled = false;
      compiledFiles = [];
      diagnostics = tsCompile.diagnostics;
      compilerUsed = 'typescript-api';
      warnings.push(
        `TypeScript compilation failed with ${diagnostics.length} diagnostic(s); fix component TypeScript errors before publishing.`,
      );
    } else {
      diagnostics = tsCompile.diagnostics;
      const esbuildMod = tryLoadCompiler<EsbuildApiLike>(
        'esbuild',
        absDir,
        options.compilerResolver,
      );
      compiled = false;
      compiledFiles = [];
      compilerUsed = 'none-compiler-required';
      if (esbuildMod) {
        warnings.push(
          'TypeScript compiler (tsc) could not be resolved. esbuild-only fallback is disabled for publishable packages because it cannot verify TypeScript types or emit real .d.ts declarations; run "npm run build" (tsc) before publishing.',
        );
      } else {
        warnings.push(
          'Neither TypeScript (tsc) nor esbuild could be resolved in this runtime environment. TypeScript/TSX sources were preserved without emitting empty dist/ stubs; run "npm run build" (tsc) before publishing.',
        );
      }
    }
  }

  const filesField = Array.isArray(finalManifest['files'])
    ? (finalManifest['files'] as string[])
    : undefined;
  const tarballFiles = collectTarballFiles(absDir, filesField);

  return {
    packageDir: absDir,
    packageName: String(finalManifest['name']),
    version,
    compiled,
    compiledFiles,
    tarballFiles,
    privateLocked: true,
    compilerUsed,
    diagnostics,
    warnings,
  };
}

function normalizePackageEntrypointTarget(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (path.isAbsolute(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed)) return null;
  const slashNormalized = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  const posixNormalized = path.posix.normalize(slashNormalized);
  if (
    !posixNormalized ||
    posixNormalized === '.' ||
    posixNormalized === '..' ||
    posixNormalized.startsWith('../') ||
    posixNormalized.startsWith('/')
  ) {
    return null;
  }
  return posixNormalized;
}

function isConfinedRegularFile(absDir: string, relPath: string): boolean {
  const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalizedRel || path.isAbsolute(normalizedRel) || /^[A-Za-z]:[\\/]/.test(normalizedRel)) {
    return false;
  }
  const segments = normalizedRel.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    return false;
  }
  let rootStat;
  try {
    rootStat = lstatSync(absDir);
  } catch {
    return false;
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    return false;
  }
  let canonicalRoot: string;
  try {
    canonicalRoot = realpathSync(absDir);
  } catch {
    return false;
  }

  let probe = canonicalRoot;
  for (let i = 0; i < segments.length; i += 1) {
    probe = path.join(probe, segments[i]!);
    let st;
    try {
      st = lstatSync(probe);
    } catch {
      return false;
    }
    if (st.isSymbolicLink()) {
      return false;
    }
    const isLast = i === segments.length - 1;
    if (!isLast) {
      if (!st.isDirectory()) return false;
    } else if (!st.isFile()) {
      return false;
    }
    try {
      const realProbe = realpathSync(probe);
      if (!isPathInsideCanonicalRoot(canonicalRoot, realProbe)) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

function isAllowedStyleOrTokenExportTarget(relPath: string, absDir: string): boolean {
  if (!(relPath.startsWith('tokens/') || relPath.startsWith('styles/'))) return false;
  if (!/\.(?:css|json)$/i.test(relPath)) return false;
  return isConfinedRegularFile(absDir, relPath);
}

interface BundleTreeSafetyScan {
  absDirIsSymlink: boolean;
  symlinkRelPaths: string[];
  npmrcRelPaths: string[];
  rootDotfileRelPaths: string[];
  scanFailed: boolean;
}

function scanBundleTreeForSafety(absDir: string): BundleTreeSafetyScan {
  const symlinkRelPaths: string[] = [];
  const npmrcRelPaths: string[] = [];
  const rootDotfileRelPaths: string[] = [];

  if (!existsSync(absDir)) {
    return {
      absDirIsSymlink: false,
      symlinkRelPaths,
      npmrcRelPaths,
      rootDotfileRelPaths,
      scanFailed: false,
    };
  }

  try {
    const rootStat = lstatSync(absDir);
    if (rootStat.isSymbolicLink()) {
      return {
        absDirIsSymlink: true,
        symlinkRelPaths: ['.'],
        npmrcRelPaths,
        rootDotfileRelPaths,
        scanFailed: false,
      };
    }
    if (!rootStat.isDirectory()) {
      return {
        absDirIsSymlink: false,
        symlinkRelPaths,
        npmrcRelPaths,
        rootDotfileRelPaths,
        scanFailed: true,
      };
    }
  } catch {
    return {
      absDirIsSymlink: false,
      symlinkRelPaths,
      npmrcRelPaths,
      rootDotfileRelPaths,
      scanFailed: true,
    };
  }

  const walk = (dir: string, isRoot: boolean): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(absDir, full).split(path.sep).join('/');
      if (entry.isSymbolicLink()) {
        symlinkRelPaths.push(rel);
        if (isRoot && entry.name.startsWith('.')) {
          rootDotfileRelPaths.push(rel);
        }
        if (entry.name.toLowerCase() === '.npmrc') {
          npmrcRelPaths.push(rel);
        }
        continue;
      }
      if (entry.isDirectory() && FALLBACK_ALWAYS_IGNORED_DIRS.has(entry.name)) continue;
      if (entry.isDirectory()) {
        walk(full, false);
        continue;
      }
      if (isRoot && entry.name.startsWith('.')) {
        rootDotfileRelPaths.push(rel);
      }
      if (entry.name.toLowerCase() === '.npmrc') {
        npmrcRelPaths.push(rel);
      }
    }
  };

  try {
    walk(absDir, true);
  } catch {
    return {
      absDirIsSymlink: false,
      symlinkRelPaths: symlinkRelPaths.sort((a, b) => a.localeCompare(b)),
      npmrcRelPaths: npmrcRelPaths.sort((a, b) => a.localeCompare(b)),
      rootDotfileRelPaths: rootDotfileRelPaths.sort((a, b) => a.localeCompare(b)),
      scanFailed: true,
    };
  }

  symlinkRelPaths.sort((a, b) => a.localeCompare(b));
  npmrcRelPaths.sort((a, b) => a.localeCompare(b));
  rootDotfileRelPaths.sort((a, b) => a.localeCompare(b));
  return {
    absDirIsSymlink: false,
    symlinkRelPaths,
    npmrcRelPaths,
    rootDotfileRelPaths,
    scanFailed: false,
  };
}

function collectExportLeafTargets(
  node: unknown,
  currentPath: string,
  out: Array<{ pathLabel: string; exportKey?: string; target: unknown }>,
  exportKey?: string,
): void {
  if (typeof node === 'string') {
    out.push({ pathLabel: currentPath, exportKey, target: node });
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      collectExportLeafTargets(node[i], `${currentPath}[${i}]`, out, exportKey);
    }
    return;
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const nextExportKey = k.startsWith('.') ? k : exportKey;
      collectExportLeafTargets(v, `${currentPath}["${k}"]`, out, nextExportKey);
    }
    return;
  }
  if (node !== null && node !== undefined) {
    out.push({ pathLabel: currentPath, exportKey, target: node });
  }
}

export function planNpmPublish(
  bundleDir: string,
  options: PlanNpmPublishOptions = {},
): PlanNpmPublishResult {
  const absDir = path.resolve(bundleDir);
  const blockers: string[] = [];
  const warnings: string[] = [];

  const spec = readBundleSpec(absDir);
  const pkgPath = path.join(absDir, 'package.json');
  let pkg: Record<string, unknown> | null = null;
  let pkgTargetSafe = true;
  try {
    assertSafeRegularWriteTarget(absDir, pkgPath);
  } catch (err) {
    pkgTargetSafe = false;
    blockers.push(
      `package.json failed symlink/containment safety check: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (pkgTargetSafe) {
    if (existsSync(pkgPath)) {
      try {
        pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
      } catch {
        blockers.push('package.json is malformed JSON.');
      }
    } else {
      blockers.push('package.json is missing; run prepareNpmPackage(bundleDir) first.');
    }
  }

  const manifestPackageName =
    typeof pkg?.['name'] === 'string' && pkg['name'].trim().length > 0
      ? pkg['name'].trim()
      : undefined;
  const requestedPackageName = options.packageName?.trim() || undefined;
  if (manifestPackageName && requestedPackageName && requestedPackageName !== manifestPackageName) {
    blockers.push(
      `Package name mismatch: options.packageName ("${requestedPackageName}") does not match package.json name ("${manifestPackageName}"). Update package.json via prepareNpmPackage() before publishing.`,
    );
  }
  const packageName =
    manifestPackageName ??
    requestedPackageName ??
    `@${spec?.id ?? slugify(path.basename(absDir))}/design-system`;
  const version =
    (typeof pkg?.['version'] === 'string' ? pkg['version'] : undefined) ?? spec?.version ?? '1.0.0';

  const specVisibility = spec?.metadata?.['visibility'] as
    | 'public'
    | 'personal'
    | 'private'
    | undefined;
  let hasBundleDependencies = false;
  let hasBundledDependencies = false;
  if (pkg) {
    for (const bundledField of BUNDLED_DEPENDENCY_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(pkg, bundledField)) {
        if (bundledField === 'bundleDependencies') hasBundleDependencies = true;
        if (bundledField === 'bundledDependencies') hasBundledDependencies = true;
        blockers.push(
          `package.json defines forbidden "${bundledField}"; remove "${bundledField}" unconditionally before publishing so bundled dependency files cannot bypass explicit file approval.`,
        );
      }
    }
  }
  const rawPublishConfig = pkg?.['publishConfig'];
  if (
    rawPublishConfig !== undefined &&
    (typeof rawPublishConfig !== 'object' ||
      rawPublishConfig === null ||
      Array.isArray(rawPublishConfig))
  ) {
    blockers.push('package.json publishConfig must be a plain object with allowlisted keys only.');
  }
  const pkgPublishConfig =
    rawPublishConfig && typeof rawPublishConfig === 'object' && !Array.isArray(rawPublishConfig)
      ? (rawPublishConfig as Record<string, unknown>)
      : null;
  if (pkgPublishConfig) {
    for (const key of Object.keys(pkgPublishConfig)) {
      if (/^@[^:]+:registry$/i.test(key) || /:registry$/i.test(key)) {
        blockers.push(
          `package.json publishConfig contains forbidden scoped registry override "${key}"; remove scoped registry overrides before publishing.`,
        );
      } else if (!ALLOWED_PUBLISH_CONFIG_KEYS.has(key)) {
        blockers.push(
          `package.json publishConfig contains unapproved key "${key}"; allowed keys are: access, registry, tag, provenance.`,
        );
      }
    }
  }
  const pkgRegistry =
    typeof pkgPublishConfig?.['registry'] === 'string' &&
    pkgPublishConfig['registry'].trim().length > 0
      ? pkgPublishConfig['registry'].trim()
      : undefined;
  const requestedRegistry =
    typeof options.registry === 'string' && options.registry.trim().length > 0
      ? options.registry.trim()
      : undefined;
  if (
    requestedRegistry &&
    pkgRegistry &&
    normalizeRegistryForCompare(requestedRegistry) !== normalizeRegistryForCompare(pkgRegistry)
  ) {
    blockers.push(
      `Registry mismatch: options.registry ("${requestedRegistry}") does not match package.json publishConfig.registry ("${pkgRegistry}"). Align package.json publishConfig.registry or pass the matching registry before publishing.`,
    );
  }
  const registry = (requestedRegistry ?? pkgRegistry ?? DEFAULT_NPM_REGISTRY).trim();
  const registryValidation = validateRegistryUrl(registry);
  if (!registryValidation.valid && registryValidation.reason) {
    blockers.push(registryValidation.reason);
  }
  const pkgRestricted = pkgPublishConfig?.['access'] === 'restricted';
  const persistedVisibility: 'public' | 'personal' | 'private' =
    specVisibility === 'private' || pkgRestricted ? 'private' : (specVisibility ?? 'public');

  const attemptedPrivatePublicOverride =
    persistedVisibility === 'private' &&
    (options.visibility === 'public' || options.access === 'public') &&
    options.allowPublicPrivateOverride !== true;
  const attemptedExplicitPrivateToPublic =
    persistedVisibility !== 'private' &&
    options.visibility === 'private' &&
    options.access === 'public' &&
    options.allowPublicPrivateOverride !== true;

  if (attemptedPrivatePublicOverride || attemptedExplicitPrivateToPublic) {
    blockers.push(
      'Private/internal design system cannot be published with public access or visibility override without explicit allowPublicPrivateOverride: true.',
    );
  }

  const effectiveVisibility: 'public' | 'personal' | 'private' =
    persistedVisibility === 'private' && options.allowPublicPrivateOverride !== true
      ? 'private'
      : (options.visibility ?? persistedVisibility);
  const defaultAccess: 'public' | 'restricted' =
    effectiveVisibility === 'private' ? 'restricted' : 'public';
  const requestedAccess = options.access ?? defaultAccess;
  const access: 'public' | 'restricted' =
    effectiveVisibility === 'private' && options.allowPublicPrivateOverride !== true
      ? 'restricted'
      : requestedAccess;

  // (a) Validate DESIGN.md exists and is complete (blocks Draft (no DESIGN.md))
  const designMdPath = path.join(absDir, 'DESIGN.md');
  const designMdContent = existsSync(designMdPath) ? readFileSync(designMdPath, 'utf8') : null;
  const designMdCheck = validateDesignMd(designMdContent);
  if (!designMdCheck.valid) {
    blockers.push(
      `Publishing blocked: ${designMdCheck.draftLabel ?? 'Draft (no DESIGN.md)'} (missing: ${designMdCheck.missingSections.join(', ')}).`,
    );
  }

  // Check compiled dist/ artifacts exist and match TypeScript emit of components/ sources (unskippable)
  const componentsDir = path.join(absDir, 'components');
  const componentFiles = existsSync(componentsDir)
    ? readdirSync(componentsDir)
        .filter((f) => /\.(?:tsx?|mts|cts)$/.test(f) && !f.endsWith('.d.ts'))
        .sort((a, b) => a.localeCompare(b))
        .map((f) => path.join(componentsDir, f))
    : [];
  const hasComponentSources = componentFiles.length > 0;

  const distDir = path.join(absDir, 'dist');
  const distIndexPath = path.join(distDir, 'index.js');
  const distDtsPath = path.join(distDir, 'index.d.ts');
  const expectedDistArtifacts = new Map<string, string>();

  if (!hasComponentSources) {
    blockers.push(
      'Source-to-dist verification failed: components/ directory is missing or contains no .ts/.tsx source files; cannot verify dist/ artifacts.',
    );
  } else {
    const tsCheck = compileComponentsWithTypeScript(
      absDir,
      componentFiles,
      options.compilerResolver,
      {
        emit: true,
        captureInMemory: true,
      },
    );
    if (!tsCheck.compilerFound) {
      blockers.push(
        'TypeScript compiler (tsc) could not be resolved to verify component types and dist/ build integrity; install TypeScript before publishing.',
      );
    } else if (tsCheck.diagnostics.length > 0) {
      for (const diag of tsCheck.diagnostics) {
        blockers.push(`TypeScript compile diagnostic: ${diag}`);
      }
    } else if (!tsCheck.ok || tsCheck.emittedFiles.size === 0) {
      blockers.push(
        'TypeScript compiler verification failed to produce valid ESM/declaration output for components/ sources.',
      );
    } else {
      for (const [rel, emittedContent] of tsCheck.emittedFiles.entries()) {
        const normalizedRel = rel.replace(/\\/g, '/');
        if (normalizedRel.startsWith('dist/')) {
          expectedDistArtifacts.set(normalizedRel, emittedContent);
        }
      }

      if (existsSync(distDir)) {
        for (const [rel, expectedContent] of expectedDistArtifacts.entries()) {
          const diskPath = path.join(absDir, rel);
          if (!existsSync(diskPath)) {
            blockers.push(
              `Dist integrity mismatch: expected compiled artifact "${rel}" is missing from dist/; run "npm run build" before publishing.`,
            );
            continue;
          }
          const diskContent = readFileSync(diskPath, 'utf8');
          if (normalizeEmittedText(diskContent) !== normalizeEmittedText(expectedContent)) {
            blockers.push(
              `Dist integrity mismatch: "${rel}" does not match TypeScript emit of components/ sources; re-run prepareNpmPackage() or "npm run build" before publishing.`,
            );
          }
        }

        // Scan EVERY file inside dist/ regardless of extension (.mjs, .cjs, .d.mts, .d.cts, etc.)
        const actualDistArtifacts = listFilesRecursive(distDir, absDir);
        for (const rel of actualDistArtifacts) {
          if (!expectedDistArtifacts.has(rel)) {
            blockers.push(
              `Dist integrity mismatch: unexpected uncompiled file "${rel}" in dist/ does not match components/ sources.`,
            );
          }
        }
      }
    }
  }

  // Validate package.json entrypoints (main, module, types, typings, bin, exports)
  const declaredEntrypointTargets: Array<{
    fieldLabel: string;
    rawTarget: string;
    normalized: string;
  }> = [];
  if (pkg) {
    const checkCodeOrTypeEntry = (fieldLabel: string, rawTarget: unknown): void => {
      if (rawTarget === undefined) return;
      if (typeof rawTarget !== 'string') {
        blockers.push(
          `Entrypoint validation failed: package.json "${fieldLabel}" must be a string pointing to an expected dist/ artifact.`,
        );
        return;
      }
      const norm = normalizePackageEntrypointTarget(rawTarget);
      if (!norm || !expectedDistArtifacts.has(norm)) {
        blockers.push(
          `Entrypoint validation failed: package.json "${fieldLabel}" ("${rawTarget}") does not point to an expected TypeScript-emitted file in dist/.`,
        );
        return;
      }
      declaredEntrypointTargets.push({
        fieldLabel: `"${fieldLabel}"`,
        rawTarget,
        normalized: norm,
      });
    };

    checkCodeOrTypeEntry('main', pkg['main']);
    checkCodeOrTypeEntry('module', pkg['module']);
    checkCodeOrTypeEntry('types', pkg['types']);
    checkCodeOrTypeEntry('typings', pkg['typings']);

    const pkgBin = pkg['bin'];
    if (pkgBin !== undefined) {
      if (typeof pkgBin === 'string') {
        checkCodeOrTypeEntry('bin', pkgBin);
      } else if (pkgBin && typeof pkgBin === 'object' && !Array.isArray(pkgBin)) {
        for (const [binName, binTarget] of Object.entries(pkgBin as Record<string, unknown>)) {
          checkCodeOrTypeEntry(`bin.${binName}`, binTarget);
        }
      } else {
        blockers.push(
          'Entrypoint validation failed: package.json "bin" must be a string or object map.',
        );
      }
    }

    const pkgExports = pkg['exports'];
    if (pkgExports !== undefined) {
      const leafTargets: Array<{ pathLabel: string; exportKey?: string; target: unknown }> = [];
      collectExportLeafTargets(pkgExports, 'exports', leafTargets);
      for (const leaf of leafTargets) {
        if (typeof leaf.target !== 'string') {
          blockers.push(
            `Entrypoint validation failed: package.json ${leaf.pathLabel} must be a string target.`,
          );
          continue;
        }
        const norm = normalizePackageEntrypointTarget(leaf.target);
        if (!norm) {
          blockers.push(
            `Entrypoint validation failed: package.json ${leaf.pathLabel} ("${leaf.target}") is not a valid package-relative path.`,
          );
          continue;
        }
        if (expectedDistArtifacts.has(norm)) {
          declaredEntrypointTargets.push({
            fieldLabel: leaf.pathLabel,
            rawTarget: leaf.target,
            normalized: norm,
          });
          continue;
        }
        if (leaf.exportKey === './package.json' && norm === 'package.json') {
          declaredEntrypointTargets.push({
            fieldLabel: leaf.pathLabel,
            rawTarget: leaf.target,
            normalized: norm,
          });
          continue;
        }
        if (isAllowedStyleOrTokenExportTarget(norm, absDir)) {
          declaredEntrypointTargets.push({
            fieldLabel: leaf.pathLabel,
            rawTarget: leaf.target,
            normalized: norm,
          });
          continue;
        }
        blockers.push(
          `Entrypoint validation failed: package.json ${leaf.pathLabel} ("${leaf.target}") must point strictly to an expected TypeScript-emitted dist/ file or allowed tokens/styles asset.`,
        );
      }
    }
  }
  let distRuntimeValid = existsSync(distIndexPath);
  if (distRuntimeValid) {
    const indexContent = readFileSync(distIndexPath, 'utf8');
    if (isEmptyStubJsModule(indexContent)) {
      distRuntimeValid = false;
    } else if (hasComponentSources && existsSync(distDir)) {
      const distJsFiles = listFilesRecursive(distDir, absDir).filter((f) => f.endsWith('.js'));
      if (
        distJsFiles.length === 0 ||
        distJsFiles.some((f) => isEmptyStubJsModule(readFileSync(path.join(absDir, f), 'utf8')))
      ) {
        distRuntimeValid = false;
      }
    }
  }
  if (!distRuntimeValid) {
    blockers.push(
      'Compiled ESM runtime exports are missing or empty stubs in dist/; run "npm run build" (with TypeScript or esbuild) before publishing.',
    );
  }
  if (!existsSync(distDtsPath)) {
    blockers.push(
      'Compiled TypeScript declaration file dist/index.d.ts is missing; run "npm run build" before publishing.',
    );
  }

  // (a1) Check for risky publish/pack lifecycle scripts in package.json
  const pkgScripts =
    pkg && typeof pkg['scripts'] === 'object' && pkg['scripts'] !== null
      ? (pkg['scripts'] as Record<string, unknown>)
      : null;
  if (pkgScripts) {
    for (const hookName of RISKY_NPM_LIFECYCLE_SCRIPTS) {
      const hookVal = pkgScripts[hookName];
      if (typeof hookVal === 'string' && hookVal.trim().length > 0) {
        blockers.push(
          `Risky npm lifecycle script "${hookName}" is defined in package.json; remove publish/pack lifecycle hooks before publishing.`,
        );
      }
    }
  }

  // (a2) Unconditionally reject ANY symbolic link or .npmrc file anywhere inside bundleDir (root or nested)
  const safetyScan = scanBundleTreeForSafety(absDir);
  const { symlinkRelPaths, npmrcRelPaths, rootDotfileRelPaths } = safetyScan;
  if (safetyScan.scanFailed) {
    blockers.push(
      'Unable to scan bundle directory for symbolic links and .npmrc files safely; verify bundle contents before publishing.',
    );
  }
  if (safetyScan.absDirIsSymlink) {
    blockers.push(
      `Bundle contains symbolic link "."; remove all symbolic links before publishing.`,
    );
  } else {
    for (const relSymlink of symlinkRelPaths) {
      blockers.push(
        `Bundle contains symbolic link "${relSymlink}"; remove all symbolic links before publishing.`,
      );
    }
  }

  for (const relNpmrc of npmrcRelPaths) {
    blockers.push(
      `Bundle contains a .npmrc file (${relNpmrc}); remove all .npmrc files before publishing.`,
    );
    const fullNpmrc = path.join(absDir, relNpmrc);
    if (!isConfinedRegularFile(absDir, relNpmrc)) {
      continue;
    }
    try {
      const npmrcRaw = readFileSync(fullNpmrc, 'utf8');
      for (const rawLine of npmrcRaw.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#') || line.startsWith(';')) continue;
        if (/(?:^|:)_(?:authToken|auth|password)\s*=\s*(?!\$\{).+/i.test(line)) {
          blockers.push(
            `Bundle .npmrc (${relNpmrc}) contains embedded authentication credentials (_authToken/_auth/_password); remove credentials before publishing.`,
          );
        }
        if (/^['"]?@[^:=]+:registry['"]?\s*=/i.test(line)) {
          blockers.push(
            `Bundle .npmrc (${relNpmrc}) defines forbidden scoped registry override ("${line}"); remove scoped registry overrides before publishing.`,
          );
          continue;
        }
        const regMatch = /^['"]?registry['"]?\s*=\s*(.+)$/i.exec(line);
        if (regMatch?.[1]) {
          const npmrcReg = regMatch[1].trim().replace(/^['"]|['"]$/g, '');
          if (
            npmrcReg.length > 0 &&
            normalizeRegistryForCompare(npmrcReg) !== normalizeRegistryForCompare(registry)
          ) {
            blockers.push(
              `Bundle .npmrc (${relNpmrc}) defines unapproved registry override ("${npmrcReg}") conflicting with planned registry ("${registry}").`,
            );
          }
        }
      }
    } catch {
      blockers.push(
        `Unable to inspect bundle .npmrc (${relNpmrc}) safely; remove all .npmrc files before publishing.`,
      );
    }
  }

  // (b) Scan all publishable files for secrets, restricted dotfiles/keyfiles, or local machine paths
  const filesField = Array.isArray(pkg?.['files']) ? (pkg['files'] as string[]) : undefined;
  const tarballFiles = safetyScan.absDirIsSymlink ? [] : collectTarballFiles(absDir, filesField);
  const tarballFileSet = new Set(tarballFiles);

  for (const declared of declaredEntrypointTargets) {
    if (!tarballFileSet.has(declared.normalized)) {
      blockers.push(
        `Entrypoint validation failed: package.json ${declared.fieldLabel} ("${declared.rawTarget}") is not included in the publishable tarball (check "files" and ".npmignore").`,
      );
    } else if (!isConfinedRegularFile(absDir, declared.normalized)) {
      blockers.push(
        `Entrypoint validation failed: package.json ${declared.fieldLabel} ("${declared.rawTarget}") is not a confined regular file inside the bundle directory.`,
      );
    }
  }

  for (const rel of tarballFiles) {
    if (NODE_MODULES_SEGMENT_REGEX.test(rel)) {
      blockers.push(
        `Publishable tarball includes forbidden node_modules path "${rel}"; remove node_modules/ inclusions and bundleDependencies/bundledDependencies before publishing.`,
      );
    }
    if (isRestrictedSecretTarballFile(rel)) {
      blockers.push(
        `Restricted secret/config dotfile or keyfile "${rel}" must not be included in publishable tarball.`,
      );
    }
    if (!isConfinedRegularFile(absDir, rel)) {
      if (!symlinkRelPaths.includes(rel)) {
        blockers.push(
          `Bundle contains symbolic link "${rel}"; remove all symbolic links before publishing.`,
        );
      }
      continue;
    }
    const full = path.join(absDir, rel);
    let content = '';
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    if (MACHINE_PATH_REGEX.test(content)) {
      blockers.push(`Local machine path leak detected in publishable file "${rel}".`);
    }
    for (const secret of SECRET_PATTERNS) {
      if (secret.regex.test(content)) {
        blockers.push(`Potential secret (${secret.label}) detected in publishable file "${rel}".`);
      }
    }
  }

  if (pkg?.['private'] === true) {
    warnings.push(
      'package.json currently enforces "private": true safety lock (temporarily unlocked only during explicit human-approved publish).',
    );
  }

  const pkgJsonSha256 = isConfinedRegularFile(absDir, 'package.json')
    ? createHash('sha256').update(readFileSync(pkgPath)).digest('hex')
    : '';
  const tarballFileHashes: Record<string, string> = {};
  for (const rel of [...tarballFiles].sort((a, b) => a.localeCompare(b))) {
    if (!isConfinedRegularFile(absDir, rel)) {
      tarballFileHashes[rel] = 'NON_REGULAR_OR_SYMLINK';
      continue;
    }
    const full = path.join(absDir, rel);
    try {
      tarballFileHashes[rel] = createHash('sha256').update(readFileSync(full)).digest('hex');
    } catch {
      // Skip unreadable file for hashing
    }
  }
  const bundleDotfileHashes: Record<string, string> = {};
  const dotfileTargets = [...new Set([...rootDotfileRelPaths, ...npmrcRelPaths])].sort((a, b) =>
    a.localeCompare(b),
  );
  for (const rel of dotfileTargets) {
    if (!isConfinedRegularFile(absDir, rel)) {
      bundleDotfileHashes[rel] = 'NON_REGULAR_OR_SYMLINK';
      continue;
    }
    const full = path.join(absDir, rel);
    try {
      bundleDotfileHashes[rel] = createHash('sha256').update(readFileSync(full)).digest('hex');
    } catch {
      bundleDotfileHashes[rel] = 'UNREADABLE';
    }
  }
  const publishPlanDigest = createHash('sha256')
    .update(
      JSON.stringify({
        packageName,
        version,
        access,
        registry,
        pkgJsonSha256,
        hasBundleDependencies,
        hasBundledDependencies,
        symlinkRelPaths,
        tarballFileHashes,
        bundleDotfileHashes,
      }),
    )
    .digest('hex');

  const scopeSlashIdx = packageName.indexOf('/');
  const packageScope =
    packageName.startsWith('@') && scopeSlashIdx > 1 ? packageName.slice(0, scopeSlashIdx) : null;
  const manualCommand = packageScope
    ? `npm publish --access ${access} --ignore-scripts --registry ${registry} --${packageScope}:registry=${registry}`
    : `npm publish --access ${access} --ignore-scripts --registry ${registry}`;

  return {
    readyToPublish: blockers.length === 0,
    packageName,
    version,
    access,
    registry,
    tarballFiles,
    publishPlanDigest,
    warnings,
    blockers,
    manualCommand,
    published: false,
    dryRun: true,
  };
}

function defaultNpmCommandRunner(
  command: string,
  args: string[],
  cwd: string,
): NpmPublishCommandResult {
  try {
    const stdout = execFileSync(command, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { exitCode: 0, stdout, stderr: '' };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: typeof e.status === 'number' ? e.status : 1,
      stdout: typeof e.stdout === 'string' ? e.stdout : '',
      stderr: typeof e.stderr === 'string' ? e.stderr : (e.message ?? String(err)),
    };
  }
}

export function executeNpmPublish(
  bundleDir: string,
  options: ExecuteNpmPublishOptions = {},
): ExecuteNpmPublishResult {
  const absDir = path.resolve(bundleDir);
  const dryRun = options.dryRun ?? true;
  const plan = planNpmPublish(absDir, options);

  const gateBlockers = [...plan.blockers];
  if (dryRun) {
    return {
      published: false,
      dryRun: true,
      packageName: plan.packageName,
      version: plan.version,
      access: plan.access,
      registry: plan.registry,
      exitCode: 0,
      auditNote:
        'Dry-run only (default fail-safe). No network publish executed; explicit human approval (dryRun: false, userExplicitlyApproved: true, human approvedBy, and confirmationToken) is required.',
      blockers: gateBlockers,
      warnings: plan.warnings,
      manualCommand: plan.manualCommand,
    };
  }

  if (options.userExplicitlyApproved !== true) {
    gateBlockers.push('Publish refused: options.userExplicitlyApproved must be explicitly true.');
  }

  const approver = (options.approvedBy ?? '').trim();
  if (!approver) {
    gateBlockers.push(
      'Publish refused: options.approvedBy must identify a non-empty human operator.',
    );
  } else if (isNonHumanApproverId(approver)) {
    gateBlockers.push(
      `Publish refused: AI/automation actor "${approver}" cannot approve npm publication; human operator confirmation is required.`,
    );
  }

  const token = (options.confirmationToken ?? '').trim();
  const expectedToken = (options.expectedConfirmationToken ?? '').trim();
  if (!expectedToken || expectedToken.length < 6) {
    gateBlockers.push(
      'Publish refused: non-empty expectedConfirmationToken (>= 6 chars) is mandatory when dryRun is false.',
    );
  }
  if (!token || token.length < 6) {
    gateBlockers.push(
      'Publish refused: non-empty human confirmationToken (>= 6 chars) is required.',
    );
  } else if (expectedToken.length >= 6 && !timingSafeTokenMatch(token, expectedToken)) {
    gateBlockers.push(
      'Publish refused: confirmationToken does not match expectedConfirmationToken.',
    );
  }

  if (gateBlockers.length > 0) {
    return {
      published: false,
      dryRun: false,
      packageName: plan.packageName,
      version: plan.version,
      access: plan.access,
      registry: plan.registry,
      exitCode: 1,
      auditNote: `Publish blocked by fail-closed opt-in gate (${gateBlockers.length} blocker(s)).`,
      blockers: gateBlockers,
      warnings: plan.warnings,
      manualCommand: plan.manualCommand,
    };
  }

  const liveBundledBlockers: string[] = [];
  const liveSafetyScan = scanBundleTreeForSafety(absDir);
  if (liveSafetyScan.scanFailed) {
    liveBundledBlockers.push(
      'Publish refused: unable to scan bundle directory for symbolic links before publishing.',
    );
  }
  for (const relSymlink of liveSafetyScan.symlinkRelPaths) {
    liveBundledBlockers.push(
      `Bundle contains symbolic link "${relSymlink}"; remove all symbolic links before publishing.`,
    );
  }

  let pkgPath = path.join(absDir, 'package.json');
  let originalPkgRaw = '';
  let pkgObj: Record<string, unknown> = {};
  if (liveBundledBlockers.length === 0) {
    try {
      pkgPath = assertSafeRegularWriteTarget(absDir, path.join(absDir, 'package.json'));
      originalPkgRaw = readFileSync(pkgPath, 'utf8');
      pkgObj = JSON.parse(originalPkgRaw) as Record<string, unknown>;
    } catch (err) {
      liveBundledBlockers.push(
        `Publish refused: package.json failed regular-file safety check (${err instanceof Error ? err.message : String(err)}).`,
      );
    }
  }

  for (const bundledField of BUNDLED_DEPENDENCY_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(pkgObj, bundledField)) {
      liveBundledBlockers.push(
        `Publish refused: package.json defines forbidden "${bundledField}"; remove it before publishing.`,
      );
    }
  }
  for (const rel of plan.tarballFiles) {
    if (NODE_MODULES_SEGMENT_REGEX.test(rel)) {
      liveBundledBlockers.push(
        `Publish refused: tarball includes forbidden node_modules path "${rel}".`,
      );
    }
    if (!isConfinedRegularFile(absDir, rel)) {
      liveBundledBlockers.push(
        `Publish refused: tarball entry "${rel}" is not a confined regular file (symbolic links are forbidden).`,
      );
    }
  }
  const liveExports = pkgObj['exports'];
  if (liveExports !== undefined) {
    const liveLeafTargets: Array<{ pathLabel: string; exportKey?: string; target: unknown }> = [];
    collectExportLeafTargets(liveExports, 'exports', liveLeafTargets);
    for (const leaf of liveLeafTargets) {
      if (typeof leaf.target !== 'string') continue;
      const norm = normalizePackageEntrypointTarget(leaf.target);
      if (!norm) {
        liveBundledBlockers.push(
          `Publish refused: package.json ${leaf.pathLabel} ("${leaf.target}") is not a valid package-relative path.`,
        );
        continue;
      }
      if (norm.startsWith('tokens/') || norm.startsWith('styles/')) {
        if (!isAllowedStyleOrTokenExportTarget(norm, absDir)) {
          liveBundledBlockers.push(
            `Publish refused: package.json ${leaf.pathLabel} ("${leaf.target}") failed confined regular-file export safety check.`,
          );
        }
      } else if (!isConfinedRegularFile(absDir, norm)) {
        liveBundledBlockers.push(
          `Publish refused: package.json ${leaf.pathLabel} ("${leaf.target}") is not a confined regular file.`,
        );
      }
    }
  }
  if (liveBundledBlockers.length > 0) {
    return {
      published: false,
      dryRun: false,
      packageName: plan.packageName,
      version: plan.version,
      access: plan.access,
      registry: plan.registry,
      exitCode: 1,
      auditNote: `Publish refused: live pre-publish safety check failed (${liveBundledBlockers.length} blocker(s)).`,
      blockers: liveBundledBlockers,
      warnings: plan.warnings,
      manualCommand: plan.manualCommand,
    };
  }
  const wasPrivate = pkgObj['private'] === true;

  const runner = options.commandRunner ?? defaultNpmCommandRunner;
  const scopeSlashIdx = plan.packageName.indexOf('/');
  const scope =
    plan.packageName.startsWith('@') && scopeSlashIdx > 1
      ? plan.packageName.slice(0, scopeSlashIdx)
      : null;
  const publishArgs = [
    'publish',
    '--access',
    plan.access,
    '--ignore-scripts',
    '--registry',
    plan.registry,
    ...(scope ? [`--${scope}:registry=${plan.registry}`] : []),
  ];

  try {
    if (wasPrivate) {
      const unlocked = { ...pkgObj, private: false };
      writeFileSync(
        assertSafeRegularWriteTarget(absDir, pkgPath),
        `${JSON.stringify(unlocked, null, 2)}\n`,
        'utf8',
      );
    }

    const res = runner('npm', publishArgs, absDir);
    if (res.exitCode !== 0) {
      return {
        published: false,
        dryRun: false,
        packageName: plan.packageName,
        version: plan.version,
        access: plan.access,
        registry: plan.registry,
        exitCode: res.exitCode,
        auditNote: `npm publish exited with code ${res.exitCode}: ${(res.stderr || res.stdout).trim() || 'command failed'}.${wasPrivate && options.keepUnlocked !== true ? ' Restored private: true lock.' : ''}`,
        blockers: [`npm publish command failed (exit ${res.exitCode}).`],
        warnings: plan.warnings,
        manualCommand: plan.manualCommand,
      };
    }

    return {
      published: true,
      dryRun: false,
      packageName: plan.packageName,
      version: plan.version,
      access: plan.access,
      registry: plan.registry,
      exitCode: 0,
      auditNote: `Published ${plan.packageName}@${plan.version} (${plan.access}) to ${plan.registry} with explicit human approval by "${approver}".${wasPrivate && options.keepUnlocked !== true ? ' Restored private: true lock.' : ''}`,
      blockers: [],
      warnings: plan.warnings,
      manualCommand: plan.manualCommand,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      published: false,
      dryRun: false,
      packageName: plan.packageName,
      version: plan.version,
      access: plan.access,
      registry: plan.registry,
      exitCode: 1,
      auditNote: `npm publish threw an error: ${msg}.${wasPrivate && options.keepUnlocked !== true ? ' Restored private: true lock.' : ''}`,
      blockers: [msg],
      warnings: plan.warnings,
      manualCommand: plan.manualCommand,
    };
  } finally {
    if (wasPrivate && options.keepUnlocked !== true) {
      writeFileSync(assertSafeRegularWriteTarget(absDir, pkgPath), originalPkgRaw, 'utf8');
    }
  }
}

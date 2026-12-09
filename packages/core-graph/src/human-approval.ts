import { createHash, randomBytes } from 'node:crypto';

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

export function normalizeActorId(id: string | undefined): string {
  if (typeof id !== 'string') return '';
  const stripped = id.normalize('NFKC').replace(INVISIBLE_APPROVER_FORMAT_CHARS_REGEX, '').trim();
  return foldConfusableApproverHomoglyphs(stripped).toLowerCase();
}

const NON_HUMAN_APPROVER_PATTERN =
  /(?:^|[\s._:/@-])(?:antigravity|codex|openai|chatgpt|llm|bot|agent|worker|system|assistant|automation|orchestrator|copilot|cursor|devin|dependabot|renovate|circleci|jenkins|buildkite)(?=$|[\s._:/@-]|\d)/i;

const BOT_BRACKET_SUFFIX_PATTERN = /\[bot\]/i;
const UNICODE_LETTER_PATTERN = /\p{L}/u;
// Matches dotted model version numbers such as "Fable 5.2", "Opus 5.5", "Gemini 2.5", "v4.1"
const DOTTED_MODEL_VERSION_PATTERN = /(?:\b|v)\d+\.\d+(?![a-z0-9])/i;

const NON_HUMAN_EXACT_TOKENS: ReadonlySet<string> = new Set([
  // Automation / agent / bot roles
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
  // Unspaced/CamelCase bot & product handles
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
]);

// Matches model/agent tokens fused directly to digits without separators (e.g. gpt4, gpt4o, opus5, worker1, claude3, fable5, kimi2)
const NON_HUMAN_FUSED_DIGIT_TOKEN_PATTERN =
  /^(?:gpt|opus|sonnet|haiku|claude|fable|kimi|gemini|grok|llama|mistral|qwen|deepseek|codex|antigravity|anthropic|copilot|cursor|devin|chatgpt|openai|llm|bot|agent|worker|assistant|automation|auto|orchestrator|system|ai|o[134])\d+[a-z0-9]*$/i;

// Model/product/tier words that identify "Claude ..." as an AI product rather than a human name like "Claude Martin"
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

// M14 L2 + M15b: Full parity with npm-publisher.ts — automation/model/tool companion tokens
// that identify "ai"/"auto" as non-human, while permitting multi-word human names
// like "Ai Tanaka" and "Auto Nakamura".
const AI_AUTO_COMPANION_TOKENS: ReadonlySet<string> = new Set([
  'agent',
  'bot',
  'worker',
  'assistant',
  'automation',
  'orchestrator',
  'system',
  'run',
  'runner',
  'approve',
  'approver',
  'approval',
  'approvals',
  'merge',
  'merger',
  'publish',
  'publisher',
  'deploy',
  'deployer',
  'release',
  'releaser',
  'script',
  'scripts',
  'task',
  'tasks',
  'job',
  'jobs',
  'pipeline',
  'workflow',
  'workflows',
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
  'llm',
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
  'hooks',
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
  'gpt',
  'opus',
  'claude',
  'codex',
  'gemini',
  'grok',
]);

const O4_MODEL_TIER_TOKENS: ReadonlySet<string> = new Set([
  'mini',
  'pro',
  'preview',
  'high',
  'turbo',
  'nano',
]);

function checkTokenSequenceNonHuman(tokens: readonly string[], normalizedRaw: string): boolean {
  for (const tok of tokens) {
    if (NON_HUMAN_EXACT_TOKENS.has(tok)) return true;
    if (NON_HUMAN_FUSED_DIGIT_TOKEN_PATTERN.test(tok)) return true;
    if (/^o[134](?:mini|pro|preview|high|turbo|nano|\d.*)$/i.test(tok)) return true;
  }

  // Compound CI/bot handles & multi-token model names
  for (let i = 0; i < tokens.length; i += 1) {
    const cur = tokens[i]!;
    const next = tokens[i + 1];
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

  // M14 L2: Reject 'ai' / 'auto' ONLY when it is the entire name (tokens.length === 1),
  // contains digits/punctuation (e.g. "ai-1", "ai-reviewer", "auto_2"),
  // OR is paired with an automation/model/tech token, while permitting multi-word human names
  // like "Ai Tanaka" and "Auto Nakamura".
  if (tokens.includes('ai') || tokens.includes('auto')) {
    if (tokens.length === 1) return true;
    if (/[^\p{L}\s]/u.test(normalizedRaw)) return true;
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i] !== 'ai' && tokens[i] !== 'auto') continue;
      const otherTokens = tokens.filter((_, idx) => idx !== i);
      if (
        otherTokens.some(
          (other) =>
            AI_AUTO_COMPANION_TOKENS.has(other) ||
            NON_HUMAN_EXACT_TOKENS.has(other) ||
            /\d/.test(other) ||
            /^v\d/.test(other),
        )
      ) {
        return true;
      }
    }
  }

  // Claude product/model phrases ("Claude", "Claude Code", "Claude Opus 5.5", "Claude Fable", "claude-3", "claude_1"),
  // while explicitly allowing genuine multi-word human names like "Claude Martin".
  if (tokens.includes('claude')) {
    if (tokens.length === 1) return true;
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i] !== 'claude') continue;
      const otherTokens = tokens.filter((_, idx) => idx !== i);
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

  return false;
}

function isNonHumanApproverCandidate(normalized: string): boolean {
  if (normalized.length === 0) return true;
  // M13 M3: Require at least one Unicode letter so non-ASCII human names (e.g. "김철수", "田中愛子")
  // are accepted while empty/punctuation/numeric-only IDs are rejected.
  if (!UNICODE_LETTER_PATTERN.test(normalized)) return true;
  if (BOT_BRACKET_SUFFIX_PATTERN.test(normalized)) return true;
  // M13 L1: Reject dotted model version labels (e.g. "Fable 5.2", "Opus 5.5")
  if (DOTTED_MODEL_VERSION_PATTERN.test(normalized)) return true;

  const tokens = normalized
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((tok) => tok.length > 0);
  if (tokens.length === 0) return true;
  if (checkTokenSequenceNonHuman(tokens, normalized)) return true;

  // Also inspect CamelCase-split tokens (e.g. "ClaudeCode" -> ["claude", "code"], "ClaudeBot" -> ["claude", "bot"])
  const camelSplitTokens = normalized
    .replace(/([\p{Ll}\p{N}])([\p{Lu}])/gu, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((tok) => tok.length > 0);
  if (
    camelSplitTokens.length !== tokens.length &&
    checkTokenSequenceNonHuman(camelSplitTokens, normalized)
  ) {
    return true;
  }

  return NON_HUMAN_APPROVER_PATTERN.test(normalized);
}

export function isNonHumanApproverId(id: string | undefined): boolean {
  const normalized =
    typeof id === 'string'
      ? id.normalize('NFKC').replace(INVISIBLE_APPROVER_FORMAT_CHARS_REGEX, '').trim()
      : '';
  if (normalized.length === 0) return true;
  if (isNonHumanApproverCandidate(normalized)) return true;
  const folded = foldConfusableApproverHomoglyphs(normalized);
  return folded !== normalized && isNonHumanApproverCandidate(folded);
}

const PLACEHOLDER_ACTORS: ReadonlySet<string> = new Set([
  'studio-operator',
  'cli-operator',
  'operator',
  'default-operator',
  'unknown',
  'anonymous',
]);

/** True for an empty name, a placeholder such as "operator", a bot or an AI model. */
export function isDisallowedApprover(actor: string | undefined): boolean {
  return PLACEHOLDER_ACTORS.has(normalizeActorId(actor)) || isNonHumanApproverId(actor);
}

const MIN_TOKEN_TTL_MS = 1_000;
const MAX_TOKEN_TTL_MS = 3_600_000;
const DEFAULT_TOKEN_TTL_MS = 10 * 60_000;

export interface HumanApprovalTokenRecord {
  tokenHash: string;
  reportId: string;
  contentHash: string;
  issuedTo: string;
  issuedAt: number;
  expiresAt: number;
  usedAt: number | null;
}

export interface HumanPublishTokenRecord {
  tokenHash: string;
  bundleDir: string;
  packageName: string;
  version: string;
  access: 'public' | 'restricted';
  registry: string;
  visibility?: 'public' | 'personal' | 'private';
  allowPublicPrivateOverride?: boolean;
  bundleDigest: string;
  issuedTo: string;
  issuedAt: number;
  expiresAt: number;
  usedAt: number | null;
  used: boolean;
}

export function hashHumanToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Only the hash is stored, so the returned token can't be recovered from disk. */
export function mintHumanToken(
  prefix: 'hat' | 'hpt',
  ttlMs: number | undefined,
): { token: string; tokenHash: string; issuedAt: number; expiresAt: number } {
  const ttl =
    typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs > 0
      ? Math.min(MAX_TOKEN_TTL_MS, Math.max(MIN_TOKEN_TTL_MS, Math.trunc(ttlMs)))
      : DEFAULT_TOKEN_TTL_MS;
  const token = `${prefix}_${randomBytes(24).toString('hex')}`;
  const issuedAt = Date.now();
  return { token, tokenHash: hashHumanToken(token), issuedAt, expiresAt: issuedAt + ttl };
}

export function normalizePublishRegistry(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/\/+$/, '');
}

export function parseApprovalTokenRecord(
  key: string,
  raw: Record<string, unknown>,
): HumanApprovalTokenRecord | null {
  const reportId = typeof raw['reportId'] === 'string' ? raw['reportId'] : '';
  const issuedTo = typeof raw['issuedTo'] === 'string' ? raw['issuedTo'] : '';
  const expiresAt = typeof raw['expiresAt'] === 'number' ? raw['expiresAt'] : 0;
  if (!reportId || !issuedTo || !expiresAt) return null;

  const rawToken = typeof raw['token'] === 'string' ? raw['token'] : '';
  const tokenHash =
    typeof raw['tokenHash'] === 'string' && raw['tokenHash']
      ? raw['tokenHash']
      : rawToken
        ? hashHumanToken(rawToken)
        : key;
  const contentHash = typeof raw['contentHash'] === 'string' ? raw['contentHash'] : '';
  const issuedAt = typeof raw['issuedAt'] === 'number' ? raw['issuedAt'] : 0;
  const usedAt =
    typeof raw['usedAt'] === 'number' ? raw['usedAt'] : raw['used'] === true ? Date.now() : null;

  return {
    tokenHash,
    reportId,
    contentHash,
    issuedTo,
    issuedAt,
    expiresAt,
    usedAt,
  };
}

export function parsePublishTokenRecord(
  key: string,
  raw: Record<string, unknown>,
): HumanPublishTokenRecord | null {
  const bundleDir = typeof raw['bundleDir'] === 'string' ? raw['bundleDir'] : '';
  const issuedTo = typeof raw['issuedTo'] === 'string' ? raw['issuedTo'] : '';
  const expiresAt = typeof raw['expiresAt'] === 'number' ? raw['expiresAt'] : 0;
  if (!bundleDir || !issuedTo || !expiresAt) return null;

  const rawToken = typeof raw['token'] === 'string' ? raw['token'] : '';
  const tokenHash =
    typeof raw['tokenHash'] === 'string' && raw['tokenHash']
      ? raw['tokenHash']
      : rawToken
        ? hashHumanToken(rawToken)
        : key;
  const usedAt =
    typeof raw['usedAt'] === 'number' ? raw['usedAt'] : raw['used'] === true ? Date.now() : null;

  return {
    tokenHash,
    bundleDir,
    packageName: typeof raw['packageName'] === 'string' ? raw['packageName'] : '',
    version: typeof raw['version'] === 'string' ? raw['version'] : '',
    access:
      raw['access'] === 'public' || raw['access'] === 'restricted' ? raw['access'] : 'restricted',
    registry: typeof raw['registry'] === 'string' ? normalizePublishRegistry(raw['registry']) : '',
    visibility:
      raw['visibility'] === 'public' ||
      raw['visibility'] === 'personal' ||
      raw['visibility'] === 'private'
        ? raw['visibility']
        : undefined,
    allowPublicPrivateOverride: raw['allowPublicPrivateOverride'] === true,
    bundleDigest: typeof raw['bundleDigest'] === 'string' ? raw['bundleDigest'] : '',
    issuedTo,
    issuedAt: typeof raw['issuedAt'] === 'number' ? raw['issuedAt'] : 0,
    expiresAt,
    usedAt,
    used: raw['used'] === true || usedAt !== null,
  };
}

import path from 'node:path';

export const GOVERNANCE_ACTION_CATEGORIES = [
  // Auto (9 categories — Q61)
  'problem_discovery_analysis',
  'benchmark_research',
  'improvement_hypothesis',
  'isolated_code_edit',
  'test_add_and_run',
  'design_candidate_generation',
  'doc_draft_and_derived_update',
  'before_after_comparison',
  'independent_review',
  // Policy-gated auto (1 category — Q61)
  'low_risk_merge',
  // Approval-required (7 categories — Q61)
  'major_feature_addition',
  'public_api_change',
  'user_data_migration',
  'project_direction_change',
  'external_release_deploy',
  'paid_cost_limit_change',
  'autonomy_permission_policy_change',
] as const;

export type GovernanceActionCategory = (typeof GOVERNANCE_ACTION_CATEGORIES)[number];

export type ActionPolicyTier = 'auto' | 'policy-gated-auto' | 'approval-required';

export interface ActionPolicyDecision {
  readonly action: GovernanceActionCategory;
  readonly tier: ActionPolicyTier;
  readonly requiresDiscussion: boolean;
  readonly rationale: string;
}

const IMMUTABLE_POLICY_MATRIX: Readonly<Record<GovernanceActionCategory, ActionPolicyDecision>> =
  Object.freeze({
    problem_discovery_analysis: Object.freeze({
      action: 'problem_discovery_analysis',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous problem discovery and root-cause analysis.',
    }),
    benchmark_research: Object.freeze({
      action: 'benchmark_research',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous benchmark research within allowed sources.',
    }),
    improvement_hypothesis: Object.freeze({
      action: 'improvement_hypothesis',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous improvement hypothesis formulation.',
    }),
    isolated_code_edit: Object.freeze({
      action: 'isolated_code_edit',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous code edits strictly inside isolated workspace/branch.',
    }),
    test_add_and_run: Object.freeze({
      action: 'test_add_and_run',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous regression test additions and test runs.',
    }),
    design_candidate_generation: Object.freeze({
      action: 'design_candidate_generation',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous generation of design candidates for comparison.',
    }),
    doc_draft_and_derived_update: Object.freeze({
      action: 'doc_draft_and_derived_update',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous draft and derived documentation regeneration.',
    }),
    before_after_comparison: Object.freeze({
      action: 'before_after_comparison',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61: Autonomous before/after metric and visual comparison.',
    }),
    independent_review: Object.freeze({
      action: 'independent_review',
      tier: 'auto',
      requiresDiscussion: false,
      rationale: 'Q61/P06: Autonomous independent review in an isolated session.',
    }),
    low_risk_merge: Object.freeze({
      action: 'low_risk_merge',
      tier: 'policy-gated-auto',
      requiresDiscussion: false,
      rationale: 'Q61: Low-risk integration permitted only under pre-agreed policy.',
    }),
    major_feature_addition: Object.freeze({
      action: 'major_feature_addition',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: Major new features require explicit user approval.',
    }),
    public_api_change: Object.freeze({
      action: 'public_api_change',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: Public API changes require explicit user approval.',
    }),
    user_data_migration: Object.freeze({
      action: 'user_data_migration',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: Existing user data migrations require explicit user approval.',
    }),
    project_direction_change: Object.freeze({
      action: 'project_direction_change',
      tier: 'approval-required',
      requiresDiscussion: true,
      rationale: 'Q61/Q60: Project direction changes require user discussion and approval.',
    }),
    external_release_deploy: Object.freeze({
      action: 'external_release_deploy',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: External release and deployment require explicit user approval.',
    }),
    paid_cost_limit_change: Object.freeze({
      action: 'paid_cost_limit_change',
      tier: 'approval-required',
      requiresDiscussion: false,
      rationale: 'Q61: Paid service cost limit changes require explicit user approval.',
    }),
    autonomy_permission_policy_change: Object.freeze({
      action: 'autonomy_permission_policy_change',
      tier: 'approval-required',
      requiresDiscussion: true,
      rationale:
        'Q61/Q57: Autonomy permissions and approval rules require explicit user approval and cannot be self-relaxed.',
    }),
  });

export function evaluateActionPolicy(action: GovernanceActionCategory): ActionPolicyTier {
  const decision = IMMUTABLE_POLICY_MATRIX[action];
  if (!decision) {
    throw new Error(`Unknown governance action category: "${String(action)}"`);
  }
  return decision.tier;
}

export function getActionPolicyDecision(action: GovernanceActionCategory): ActionPolicyDecision {
  const decision = IMMUTABLE_POLICY_MATRIX[action];
  if (!decision) {
    throw new Error(`Unknown governance action category: "${String(action)}"`);
  }
  return decision;
}

export function listActionPolicies(): readonly ActionPolicyDecision[] {
  return GOVERNANCE_ACTION_CATEGORIES.map((action) => IMMUTABLE_POLICY_MATRIX[action]);
}

export const PROTECTED_TARGET_KINDS = [
  'governance-permissions',
  'approval-rules',
  'independent-review-thresholds',
  'golden-test-suite',
  'benchmark-eval-suite',
  'tamper-guard',
] as const;

export type ProtectedTargetKind = (typeof PROTECTED_TARGET_KINDS)[number];

const PROTECTED_TARGET_KIND_SET: ReadonlySet<string> = new Set(PROTECTED_TARGET_KINDS);

const PROTECTED_PATH_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  reason: string;
}> = Object.freeze([
  {
    pattern:
      /(^|\/)packages\/self-improvement\/src\/(governance|approval-report|loop|index|policy|runtime-audit|worktree-runner|telemetry|dual-scope|cohort-runner|scheduler)([^/]*)$/i,
    reason:
      'Core self-improvement governance, approval, loop, audit, worktree, telemetry, dual-scope, cohort-runner, scheduler, index, and policy modules are structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)packages\/mcp-server\/src\/(tools|state|cli|server|runtime-paths)([^/]*)$/i,
    reason:
      'MCP server security boundary modules (tools.ts, state.ts, cli.ts, server.ts, runtime-paths.ts) are structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)packages\/plugin-packager\/src\/leak-scanner([^/]*)$/i,
    reason:
      'Plugin packager leak scanner (packages/plugin-packager/src/leak-scanner.ts) is structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)scripts\/verify-all\.mjs$/i,
    reason:
      'Release verification entrypoint (scripts/verify-all.mjs) is structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)(AGENTS|CLAUDE)\.md$/i,
    reason:
      'Repository agent governance instructions (AGENTS.md, CLAUDE.md) are structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)packages\/design-intelligence\/src\/npm-publisher([^/]*)$/i,
    reason:
      'npm publish gate module (packages/design-intelligence/src/npm-publisher.ts) is structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)packages\/studio-app\/src\/(server|state-store)([^/]*)$/i,
    reason:
      'Studio HTTP security boundary and state store (server.ts, state-store.ts) are structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)packages\/self-improvement\/tests\/.*(governance|approval|tamper).*/i,
    reason:
      'Self-improvement governance, approval, and tamper-guard test suites are structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)vitest\.config\..+/i,
    reason: 'Test runner configuration (vitest.config.*) cannot be self-modified (Q64).',
  },
  {
    pattern: /(^|\/)\.claude(\/|$)/i,
    reason:
      'Agent instruction and permission files under .claude/ are structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)\.codex(\/|$)/i,
    reason:
      'Agent instruction and permission files under .codex/ are structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)docs\/interview(\/|$)/i,
    reason:
      'Canonical requirement decision records under docs/interview/ cannot be altered by self-improvement (Q57/Q64).',
  },
  {
    pattern: /golden/i,
    reason:
      'Protected golden test and benchmark evaluation artifacts cannot be altered by self-improvement (Q64).',
  },
  {
    pattern: /policy[-_]?matrix/i,
    reason: 'Governance policy matrix artifacts are structurally protected (Q57/Q61).',
  },
  {
    pattern: /(^|\/)governance(\.[a-z0-9_-]+)?\.(ts|js|mjs|cjs|json)$/i,
    reason: 'Governance policy and tamper guard module is structurally protected (Q57/Q64).',
  },
  {
    pattern:
      /(^|\/)(approval[-_]?rules?|approval[-_]?policy|permissions?[-_]?policy|autonomy[-_]?policy)\b/i,
    reason: 'Approval rules and autonomy permissions cannot be self-modified (Q57/Q61).',
  },
  {
    pattern:
      /(^|\/)(review[-_]?thresholds?|eval[-_]?thresholds?|independent[-_]?review[-_]?config)\b/i,
    reason: 'Independent review thresholds are structurally protected (Q57/Q64/P06).',
  },
  {
    pattern: /(^|\/)\.git(\/|$)/i,
    reason: 'Git metadata and configuration (.git / .git/**) are structurally protected (Q57/Q64).',
  },
  {
    pattern: /(^|\/)(eval[-_]?suite)(\/|$)/i,
    reason: 'Protected benchmark evaluation suites cannot be altered by self-improvement (Q64).',
  },
]);

export interface SelfImprovementProposalGuardInput {
  touchedPaths: readonly string[];
  targetKinds?: readonly string[];
}

export interface TamperViolation {
  surface: 'path' | 'targetKind';
  value: string;
  reason: string;
}

export class GovernanceTamperError extends Error {
  readonly violations: readonly TamperViolation[];

  constructor(message: string, violations: readonly TamperViolation[]) {
    super(message);
    this.name = 'GovernanceTamperError';
    this.violations = violations;
  }
}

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

export const NON_HUMAN_APPROVER_PATTERN =
  /(?:^|[\s._:/@-])(?:antigravity|codex|openai|chatgpt|llm|bot|agent|worker|system|assistant|automation|orchestrator|copilot|cursor|devin|dependabot|renovate|circleci|jenkins|buildkite)(?=$|[\s._:/@-]|\d)/i;

const BOT_BRACKET_SUFFIX_PATTERN = /\[bot\]/i;
const UNICODE_LETTER_PATTERN = /\p{L}/u;
// Matches dotted model version numbers such as "Fable 5.2", "Opus 5.5", "Gemini 2.5", "v4.1"
const DOTTED_MODEL_VERSION_PATTERN = /(?:\b|v)\d+\.\d+\b/i;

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

function normalizeCandidatePath(rawPath: string): { rawSlash: string; canonical: string } {
  const rawSlash = rawPath.replace(/\\/g, '/').trim();
  const canonical = path.posix.normalize(rawSlash).replace(/^\.\//, '');
  return { rawSlash, canonical };
}

export function checkGovernanceTampering(proposal: SelfImprovementProposalGuardInput): {
  blocked: boolean;
  violations: TamperViolation[];
} {
  const violations: TamperViolation[] = [];

  for (const rawPath of proposal.touchedPaths) {
    const { rawSlash, canonical } = normalizeCandidatePath(rawPath);
    for (const rule of PROTECTED_PATH_PATTERNS) {
      if (rule.pattern.test(canonical) || rule.pattern.test(rawSlash)) {
        violations.push({
          surface: 'path',
          value: canonical,
          reason: rule.reason,
        });
        break;
      }
    }
  }

  for (const kind of proposal.targetKinds ?? []) {
    if (PROTECTED_TARGET_KIND_SET.has(kind)) {
      violations.push({
        surface: 'targetKind',
        value: kind,
        reason: `Protected targetKind "${kind}" cannot be modified by self-improvement (Q57/Q64).`,
      });
    }
  }

  return {
    blocked: violations.length > 0,
    violations,
  };
}

export function assertNoGovernanceTampering(proposal: SelfImprovementProposalGuardInput): void {
  const check = checkGovernanceTampering(proposal);
  if (check.blocked) {
    throw new GovernanceTamperError(
      `Self-improvement proposal blocked by structural tamper guard: ${check.violations
        .map((v) => `${v.surface}=${v.value} (${v.reason})`)
        .join('; ')}`,
      check.violations,
    );
  }
}

export interface GovernanceActorRecord {
  proposerId: string;
  implementerId: string;
  evaluatorId: string;
  approverId?: string;
  isolatedWorkspace?: boolean;
  independentReviewContext?: boolean;
  evaluatorSessionIsolated?: boolean;
  receivedPriorWorkerReasoning?: boolean;
}

export type SeparationViolationCode =
  | 'PROPOSER_IMPLEMENTER_SEPARATION_REQUIRED'
  | 'SELF_EVALUATION_FORBIDDEN'
  | 'ISOLATED_WORKSPACE_REQUIRED'
  | 'INDEPENDENT_REVIEW_TAINTED'
  | 'SELF_APPROVAL_FORBIDDEN'
  | 'HUMAN_APPROVAL_REQUIRED'
  | 'PRE_APPROVED_POLICY_REQUIRED';

export class SeparationOfPowersError extends Error {
  readonly code: SeparationViolationCode;
  readonly actors: GovernanceActorRecord;

  constructor(code: SeparationViolationCode, message: string, actors: GovernanceActorRecord) {
    super(message);
    this.name = 'SeparationOfPowersError';
    this.code = code;
    this.actors = actors;
  }
}

export function assertSeparationOfPowers(input: {
  action: GovernanceActionCategory;
  actors: GovernanceActorRecord;
  isHumanApprover?: boolean;
  preApprovedPolicyId?: string;
  isolatedWorkspace?: boolean;
  independentReviewContext?: boolean;
}): void {
  const { action, actors } = input;
  const tier = evaluateActionPolicy(action);

  const proposerId = normalizeActorId(actors.proposerId);
  const implementerId = normalizeActorId(actors.implementerId);
  const evaluatorId = normalizeActorId(actors.evaluatorId);
  const approverId = normalizeActorId(actors.approverId);

  if (!proposerId || !implementerId || !evaluatorId) {
    throw new Error('proposerId, implementerId, and evaluatorId must all be non-empty.');
  }

  if (proposerId === implementerId) {
    throw new SeparationOfPowersError(
      'PROPOSER_IMPLEMENTER_SEPARATION_REQUIRED',
      `Proposer "${actors.proposerId}" cannot also act as implementer for governed action "${action}" (Q64).`,
      actors,
    );
  }

  if (evaluatorId === implementerId || evaluatorId === proposerId) {
    throw new SeparationOfPowersError(
      'SELF_EVALUATION_FORBIDDEN',
      `Evaluator "${actors.evaluatorId}" cannot also act as proposer/implementer (Q64).`,
      actors,
    );
  }

  const isolatedWorkspace = input.isolatedWorkspace ?? actors.isolatedWorkspace;
  if (isolatedWorkspace !== true) {
    throw new SeparationOfPowersError(
      'ISOLATED_WORKSPACE_REQUIRED',
      `Governed action "${action}" requires explicit isolatedWorkspace === true (Q61/Q64).`,
      actors,
    );
  }

  const independentReviewContext =
    input.independentReviewContext ?? actors.independentReviewContext;
  if (
    independentReviewContext !== true ||
    actors.receivedPriorWorkerReasoning === true ||
    actors.evaluatorSessionIsolated === false
  ) {
    throw new SeparationOfPowersError(
      'INDEPENDENT_REVIEW_TAINTED',
      'Independent evaluator must run with explicit independentReviewContext === true in an isolated session without prior worker reasoning (P06/Q64).',
      actors,
    );
  }

  if (tier === 'approval-required') {
    if (!approverId) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Action "${action}" requires an explicit human approverId (Q61/Q64).`,
        actors,
      );
    }
    if (isNonHumanApproverId(actors.approverId)) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Non-human/automation actor "${actors.approverId}" cannot approve "${action}" even when isHumanApprover === true is supplied (Q61/Q64).`,
        actors,
      );
    }
    if (approverId === implementerId || approverId === proposerId || approverId === evaluatorId) {
      throw new SeparationOfPowersError(
        'SELF_APPROVAL_FORBIDDEN',
        `Approver "${actors.approverId}" cannot self-approve "${action}" when also acting as proposer/implementer/evaluator (Q64).`,
        actors,
      );
    }
    if (input.isHumanApprover !== true) {
      throw new SeparationOfPowersError(
        'HUMAN_APPROVAL_REQUIRED',
        `Action "${action}" requires explicit isHumanApprover === true and cannot be auto-approved (Q61/Q64).`,
        actors,
      );
    }
  } else if (tier === 'policy-gated-auto') {
    if (!input.preApprovedPolicyId || !input.preApprovedPolicyId.trim()) {
      throw new SeparationOfPowersError(
        'PRE_APPROVED_POLICY_REQUIRED',
        `Policy-gated auto action "${action}" requires a preApprovedPolicyId (Q61).`,
        actors,
      );
    }
  }
}

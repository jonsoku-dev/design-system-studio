import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GraphUrn } from '@dss/core-graph';

export const TELEMETRY_SIGNAL_TYPES = [
  'generation_outcome',
  'direction_accepted',
  'direction_rejected',
  'edit_iteration',
  'component_usage',
  'agent_mistake',
  'test_result',
  'visual_regression',
  'a11y_audit',
  'blind_eval',
  'benchmark_compare',
  'cost_latency',
  'upstream_change',
  'git_issue',
  'integration_failure',
] as const;

export type TelemetrySignalType = (typeof TELEMETRY_SIGNAL_TYPES)[number];

export type TelemetryVisibility =
  | 'local-only'
  | 'project-private'
  | 'company-private'
  | 'shareable-aggregate';

export type TelemetrySeverity = 'info' | 'warning' | 'error' | 'critical';

export interface TelemetryEvent {
  id: string;
  signalType: TelemetrySignalType;
  timestamp: string;
  scopeId: string;
  visibility: TelemetryVisibility;
  severity?: TelemetrySeverity;
  summary: string;
  outcome?: 'success' | 'failure' | 'partial';
  locale?: string;
  componentId?: string;
  defectKey?: string;
  featureRequestKey?: string;
  metrics?: Record<string, number>;
  tags?: string[];
  targetUrns?: GraphUrn[];
  payload?: Record<string, unknown>;
  containsRawChat?: boolean;
  containsCompanyPrivate?: boolean;
  containsCredentials?: boolean;
}

export interface PrivacyViolation {
  path: string;
  reason:
    | 'RAW_CHAT_TRANSCRIPT'
    | 'COMPANY_PRIVATE_DATA'
    | 'CREDENTIAL_LEAK'
    | 'PII_DETECTED'
    | 'RESTRICTED_VISIBILITY';
  detail: string;
}

export class PrivacyViolationError extends Error {
  readonly violations: readonly PrivacyViolation[];

  constructor(message: string, violations: readonly PrivacyViolation[]) {
    super(message);
    this.name = 'PrivacyViolationError';
    this.violations = violations;
  }
}

export interface ShareableTelemetryAggregate {
  schema: 'dss-telemetry-aggregate-v1';
  exportedAt: string;
  totalEventsEvaluated: number;
  includedEvents: number;
  strippedEvents: number;
  countsBySignalType: Partial<Record<TelemetrySignalType, number>>;
  countsByTag: Record<string, number>;
  numericAverages: Record<string, number>;
}

const SIGNAL_TYPE_SET: ReadonlySet<string> = new Set(TELEMETRY_SIGNAL_TYPES);

const SENSITIVE_KEY_PATTERNS: Array<{
  regex: RegExp;
  reason: PrivacyViolation['reason'];
}> = [
  {
    regex:
      /(raw[_-]?chat|chat[_-]?transcript|conversation[_-]?transcript|user[_-]?prompt[_-]?raw|raw[_-]?messages)/i,
    reason: 'RAW_CHAT_TRANSCRIPT',
  },
  {
    regex:
      /(company[_-]?private|internal[_-]?repo|private[_-]?file|confidential|proprietary[_-]?source)/i,
    reason: 'COMPANY_PRIVATE_DATA',
  },
  {
    regex:
      /(api[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?token|secret|password|passwd|db[_-]?pass|database[_-]?url|authorization|private[_-]?key|figma[_-]?token|bearer|auth[_-]?token)/i,
    reason: 'CREDENTIAL_LEAK',
  },
  {
    regex:
      /(user[_-]?email|email[_-]?address|phone[_-]?number|mobile[_-]?number|social[_-]?security|\bssn\b)/i,
    reason: 'PII_DETECTED',
  },
];

const CREDENTIAL_VALUE_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/i,
  /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bglpat-[A-Za-z0-9._-]{10,}(?![A-Za-z0-9._-])/i,
  /\bsk-ant-[A-Za-z0-9_-]{8,}\b/i,
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\bsk_(live|test)_[A-Za-z0-9]{12,}\b/,
  /\bfigd_[A-Za-z0-9_-]{12,}\b/,
  /\b(glpat|npm)_[A-Za-z0-9_-]{10,}\b/i,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  // Database / broker connection URIs (e.g. DATABASE_URL=postgres://user:pass@host/db)
  /\b(?:DATABASE_URL|DB_URL|CONNECTION_STRING)\s*[:=]\s*(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s"'`,;)}\]]+)/i,
  /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql):\/\/[^\s"'`,;)}\]]+/i,
  // Escaped JSON key-value secrets (including prefixed env-style keys like DB_PASSWORD, DB_PASS, AWS_SECRET_ACCESS_KEY, AWS_SESSION_TOKEN)
  /\\["'](?:[A-Za-z0-9_-]*(?:client[_-]?secret|password|passwd|db[_-]?pass|database[_-]?url|session[_-]?token|secret[_-]?access[_-]?key|secret[_-]?key|secret|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|figma[_-]?token|private[_-]?key)[A-Za-z0-9_-]*|token)\\["']\s*:\s*\\["'][^"'\r\n\\]+\\["']/i,
  // Standard JSON key-value secrets (including prefixed env-style keys like {"DB_PASSWORD":"..."})
  /["'](?:[A-Za-z0-9_-]*(?:client[_-]?secret|password|passwd|db[_-]?pass|database[_-]?url|session[_-]?token|secret[_-]?access[_-]?key|secret[_-]?key|secret|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|figma[_-]?token|private[_-]?key)[A-Za-z0-9_-]*|token)["']\s*:\s*(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s"'`,;)}\]]+)/i,
  // Env & YAML key-value secrets (e.g. DB_PASSWORD=x, DB_PASS=x, AWS_SESSION_TOKEN=y, AWS_SECRET_ACCESS_KEY: y)
  /\b[A-Za-z0-9_-]*(?:client[_-]?secret|password|passwd|db[_-]?pass|database[_-]?url|session[_-]?token|secret[_-]?access[_-]?key|secret[_-]?key|secret|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|figma[_-]?token|private[_-]?key)[A-Za-z0-9_-]*\s*[:=]\s*(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s"'`,;)}\]]+)/i,
  /\b[A-Z0-9_]*TOKEN[A-Z0-9_]*\s*[:=]\s*(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s"'`,;)}\]]+)/,
  /\bAWS_SESSION_TOKEN\b/,
];

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?=$|[^A-Za-z0-9.-]|_)/;
const PHONE_PATTERN =
  /(?:(?:\+|00)\d{1,3}[\s.\u2011\u2013-]\(?\d{1,4}\)?[\s.\u2011\u2013-]\d{3,4}[\s.\u2011\u2013-]\d{4}\b|(?<![A-Za-z0-9_+])\+[1-9]\d{9,14}\b|(?:(?:\+|00)\d{1,3}[\s.\u2011\u2013-]?|\b1[\s.\u2011\u2013-])?(?:\(\d{2,4}\)|\b0\d{1,3}|\b[2-9]\d{2})[\s.\u2011\u2013-]\d{3,4}[\s.\u2011\u2013-]\d{4}\b|\b010\d{8}\b)/;
// Covers Korean resident (1-4) AND foreigner registration (5-8) numbers with hyphen, space, non-breaking hyphen, or en-dash (M7/L4/M14 M4)
const KOREAN_RRN_HYPHEN_PATTERN = /\b\d{6}[ \u2011\u2013-][1-8]\d{6}\b/;
const KOREAN_RRN_UNHYPHEN_CANDIDATE_PATTERN = /\b(\d{2})(\d{2})(\d{2})([1-8]\d{6})\b/g;
const FORMATTED_CARD_PATTERN = /\b(?:\d{4}[\s-]){3}\d{4}\b/;
const CANDIDATE_CARD_SPAN_PATTERN = /\b(?:\d[\s-]?){13,19}\b/g;
// Character-class slashes avoid embedding literal machine-path substrings in bundled artifacts.
const LOCAL_MACHINE_PATH_PATTERN =
  /(?:[/]Users[/]|[/]home[/]|[/]root[/]|[/]private[/]var[/]|[/]private[/]tmp[/]|[/]Volumes[/]|[/]var[/]folders[/]|[A-Za-z]:(?:\\{1,2}|[/])[Uu]sers(?:\\{1,2}|[/]))[^\s"'`,;)}\]]+/;

function isValidRrnDate(mmStr: string, ddStr: string): boolean {
  const mm = Number.parseInt(mmStr, 10);
  const dd = Number.parseInt(ddStr, 10);
  return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31;
}

function containsKoreanRrn(value: string): boolean {
  if (KOREAN_RRN_HYPHEN_PATTERN.test(value)) return true;
  KOREAN_RRN_UNHYPHEN_CANDIDATE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = KOREAN_RRN_UNHYPHEN_CANDIDATE_PATTERN.exec(value)) !== null) {
    if (isValidRrnDate(match[2]!, match[3]!)) {
      return true;
    }
  }
  return false;
}

function scrubKoreanRrns(value: string): string {
  let out = value.replace(new RegExp(KOREAN_RRN_HYPHEN_PATTERN.source, 'g'), '[REDACTED_RRN]');
  out = out.replace(
    new RegExp(KOREAN_RRN_UNHYPHEN_CANDIDATE_PATTERN.source, 'g'),
    (matched, _yy: string, mm: string, dd: string) =>
      isValidRrnDate(mm, dd) ? '[REDACTED_RRN]' : matched,
  );
  return out;
}

function isValidLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19 || !/^\d+$/.test(digits)) {
    return false;
  }
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = digits.charCodeAt(i) - 48;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function containsLuhnCardNumber(value: string): boolean {
  if (FORMATTED_CARD_PATTERN.test(value)) return true;
  CANDIDATE_CARD_SPAN_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CANDIDATE_CARD_SPAN_PATTERN.exec(value)) !== null) {
    const digits = match[0].replace(/[\s-]/g, '');
    if (isValidLuhn(digits)) {
      return true;
    }
  }
  return false;
}

function scrubPaymentCardNumbers(value: string): string {
  let out = value.replace(new RegExp(FORMATTED_CARD_PATTERN.source, 'g'), '[REDACTED_CARD]');
  out = out.replace(new RegExp(CANDIDATE_CARD_SPAN_PATTERN.source, 'g'), (matched) => {
    const digits = matched.replace(/[\s-]/g, '');
    return isValidLuhn(digits) ? '[REDACTED_CARD]' : matched;
  });
  return out;
}

const PII_VALUE_PATTERNS: Array<{ test: (value: string) => boolean; detail: string }> = [
  { test: (v) => EMAIL_PATTERN.test(v), detail: 'String contains an email address (PII).' },
  {
    test: (v) => containsKoreanRrn(v),
    detail: 'String contains a Korean resident registration number (PII).',
  },
  {
    test: (v) => containsLuhnCardNumber(v),
    detail: 'String contains a payment card number (PII).',
  },
  {
    test: (v) => LOCAL_MACHINE_PATH_PATTERN.test(v),
    detail: 'String contains a local user machine path (PII).',
  },
  { test: (v) => PHONE_PATTERN.test(v), detail: 'String contains a phone number (PII).' },
];

export function containsSensitiveData(value: string): boolean {
  if (CREDENTIAL_VALUE_PATTERNS.some((p) => p.test(value))) return true;
  if (PII_VALUE_PATTERNS.some((p) => p.test(value))) return true;
  if (SENSITIVE_KEY_PATTERNS.some((p) => p.regex.test(value))) return true;
  return false;
}

export function scrubSensitiveText(value: string): string {
  let scrubbed = value;
  for (const pattern of CREDENTIAL_VALUE_PATTERNS) {
    const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
    scrubbed = scrubbed.replace(new RegExp(pattern.source, flags), '[REDACTED_SECRET]');
  }
  scrubbed = scrubbed.replace(
    new RegExp(LOCAL_MACHINE_PATH_PATTERN.source, 'g'),
    '[REDACTED_PATH]',
  );
  scrubbed = scrubKoreanRrns(scrubbed);
  scrubbed = scrubPaymentCardNumbers(scrubbed);
  scrubbed = scrubbed.replace(new RegExp(EMAIL_PATTERN.source, 'g'), '[REDACTED_EMAIL]');
  scrubbed = scrubbed.replace(new RegExp(PHONE_PATTERN.source, 'g'), '[REDACTED_PHONE]');
  return scrubbed;
}

export function isTelemetrySignalType(value: unknown): value is TelemetrySignalType {
  return typeof value === 'string' && SIGNAL_TYPE_SET.has(value);
}

function scanStringForViolations(
  value: string,
  currentPath: string,
  violations: PrivacyViolation[],
): void {
  for (const pattern of CREDENTIAL_VALUE_PATTERNS) {
    if (pattern.test(value)) {
      violations.push({
        path: currentPath,
        reason: 'CREDENTIAL_LEAK',
        detail: 'String value matches a credential/secret token pattern.',
      });
      break;
    }
  }
  for (const piiRule of PII_VALUE_PATTERNS) {
    if (piiRule.test(value)) {
      violations.push({
        path: currentPath,
        reason: 'PII_DETECTED',
        detail: piiRule.detail,
      });
      break;
    }
  }
}

function scanForPrivacyViolations(
  value: unknown,
  currentPath: string,
  violations: PrivacyViolation[],
): void {
  if (typeof value === 'string') {
    scanStringForViolations(value, currentPath, violations);
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanForPrivacyViolations(value[i], `${currentPath}[${i}]`, violations);
    }
    return;
  }

  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;

    if (record['containsRawChat'] === true) {
      violations.push({
        path: `${currentPath}.containsRawChat`,
        reason: 'RAW_CHAT_TRANSCRIPT',
        detail: 'Record explicitly flagged as containing raw user chat transcripts.',
      });
    }
    if (record['containsCompanyPrivate'] === true) {
      violations.push({
        path: `${currentPath}.containsCompanyPrivate`,
        reason: 'COMPANY_PRIVATE_DATA',
        detail: 'Record explicitly flagged as containing company-private data.',
      });
    }
    if (record['containsCredentials'] === true) {
      violations.push({
        path: `${currentPath}.containsCredentials`,
        reason: 'CREDENTIAL_LEAK',
        detail: 'Record explicitly flagged as containing credentials.',
      });
    }
    if (
      record['visibility'] === 'local-only' ||
      record['visibility'] === 'project-private' ||
      record['visibility'] === 'company-private'
    ) {
      violations.push({
        path: `${currentPath}.visibility`,
        reason: 'RESTRICTED_VISIBILITY',
        detail: `Visibility "${String(record['visibility'])}" cannot be exported to shared aggregation.`,
      });
    }

    for (const [key, entry] of Object.entries(record)) {
      const nextPath = `${currentPath}.${key}`;
      for (const rule of SENSITIVE_KEY_PATTERNS) {
        if (rule.regex.test(key)) {
          violations.push({
            path: nextPath,
            reason: rule.reason,
            detail: `Sensitive field "${key}" is prohibited in exportable payloads.`,
          });
          break;
        }
      }
      scanStringForViolations(key, nextPath, violations);
      scanForPrivacyViolations(entry, nextPath, violations);
    }
  }
}

export function assertPrivacySafeExport(payload: unknown): void {
  const violations: PrivacyViolation[] = [];
  scanForPrivacyViolations(payload, '$', violations);
  if (violations.length > 0) {
    throw new PrivacyViolationError(
      `Export blocked due to ${violations.length} privacy violation(s): ${violations
        .map((v) => `${v.path} (${v.reason})`)
        .join('; ')}`,
      violations,
    );
  }
}

function isEventShareable(event: TelemetryEvent): boolean {
  if (event.visibility !== 'shareable-aggregate') return false;
  if (event.containsRawChat || event.containsCompanyPrivate || event.containsCredentials) {
    return false;
  }
  const probeViolations: PrivacyViolation[] = [];
  scanForPrivacyViolations(
    {
      summary: event.summary,
      payload: event.payload,
      defectKey: event.defectKey,
      featureRequestKey: event.featureRequestKey,
    },
    '$',
    probeViolations,
  );
  return probeViolations.length === 0;
}

function isSensitiveAggregateKey(key: string): boolean {
  return containsSensitiveData(key);
}

export function buildPrivacySafeAggregate(
  events: readonly TelemetryEvent[],
  exportedAt = new Date().toISOString(),
): ShareableTelemetryAggregate {
  const countsBySignalType: Partial<Record<TelemetrySignalType, number>> = {};
  const countsByTag: Record<string, number> = {};
  const metricSums: Record<string, { sum: number; count: number }> = {};

  let includedEvents = 0;
  let strippedEvents = 0;

  for (const event of events) {
    if (!isEventShareable(event)) {
      strippedEvents += 1;
      continue;
    }
    includedEvents += 1;
    countsBySignalType[event.signalType] = (countsBySignalType[event.signalType] ?? 0) + 1;

    for (const tag of event.tags ?? []) {
      if (isSensitiveAggregateKey(tag)) continue;
      countsByTag[tag] = (countsByTag[tag] ?? 0) + 1;
    }
    for (const [metricKey, metricVal] of Object.entries(event.metrics ?? {})) {
      if (typeof metricVal !== 'number' || !Number.isFinite(metricVal)) continue;
      if (isSensitiveAggregateKey(metricKey)) continue;
      const bucket = metricSums[metricKey] ?? { sum: 0, count: 0 };
      bucket.sum += metricVal;
      bucket.count += 1;
      metricSums[metricKey] = bucket;
    }
  }

  const numericAverages: Record<string, number> = {};
  for (const [key, bucket] of Object.entries(metricSums).sort(([a], [b]) => a.localeCompare(b))) {
    numericAverages[key] = Number((bucket.sum / bucket.count).toFixed(4));
  }

  const aggregate: ShareableTelemetryAggregate = {
    schema: 'dss-telemetry-aggregate-v1',
    exportedAt,
    totalEventsEvaluated: events.length,
    includedEvents,
    strippedEvents,
    countsBySignalType,
    countsByTag,
    numericAverages,
  };

  assertPrivacySafeExport(aggregate);
  return aggregate;
}

function atomicWriteFile(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tempPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  writeFileSync(tempPath, content, 'utf8');
  renameSync(tempPath, filePath);
}

export class TelemetryStore {
  private readonly events: TelemetryEvent[] = [];
  private sequence = 0;

  private nextId(): string {
    this.sequence += 1;
    return `tel_${String(this.sequence).padStart(5, '0')}`;
  }

  record(
    input: Omit<TelemetryEvent, 'id' | 'timestamp' | 'visibility'> & {
      id?: string;
      timestamp?: string;
      visibility?: TelemetryVisibility;
    },
  ): TelemetryEvent {
    if (!isTelemetrySignalType(input.signalType)) {
      throw new Error(`Unsupported telemetry signalType: "${String(input.signalType)}"`);
    }
    const event: TelemetryEvent = {
      ...input,
      id: input.id ?? this.nextId(),
      timestamp: input.timestamp ?? new Date().toISOString(),
      visibility: input.visibility ?? 'local-only',
      tags: input.tags ? [...new Set(input.tags)].sort() : undefined,
      targetUrns: input.targetUrns ? [...new Set(input.targetUrns)].sort() : undefined,
      metrics: input.metrics ? { ...input.metrics } : undefined,
      payload: input.payload ? { ...input.payload } : undefined,
    };
    this.events.push(event);
    return event;
  }

  list(filter?: {
    signalType?: TelemetrySignalType;
    scopeId?: string;
    visibility?: TelemetryVisibility;
    outcome?: TelemetryEvent['outcome'];
    tag?: string;
    since?: string;
  }): TelemetryEvent[] {
    return this.events.filter((evt) => {
      if (filter?.signalType && evt.signalType !== filter.signalType) return false;
      if (filter?.scopeId && evt.scopeId !== filter.scopeId) return false;
      if (filter?.visibility && evt.visibility !== filter.visibility) return false;
      if (filter?.outcome && evt.outcome !== filter.outcome) return false;
      if (filter?.tag && !(evt.tags ?? []).includes(filter.tag)) return false;
      if (filter?.since && evt.timestamp < filter.since) return false;
      return true;
    });
  }

  exportShareableAggregate(exportedAt?: string): ShareableTelemetryAggregate {
    return buildPrivacySafeAggregate(this.events, exportedAt);
  }

  saveJsonl(filePath: string): void {
    const content =
      this.events.map((e) => JSON.stringify(e)).join('\n') + (this.events.length > 0 ? '\n' : '');
    atomicWriteFile(filePath, content);
  }

  saveJson(filePath: string): void {
    atomicWriteFile(filePath, JSON.stringify(this.events, null, 2) + '\n');
  }

  static loadJsonl(filePath: string): TelemetryStore {
    const store = new TelemetryStore();
    if (!existsSync(filePath)) return store;
    const raw = readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parsed = JSON.parse(trimmed) as TelemetryEvent;
      store.record(parsed);
    }
    return store;
  }

  static loadJson(filePath: string): TelemetryStore {
    const store = new TelemetryStore();
    if (!existsSync(filePath)) return store;
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('Telemetry JSON file must contain an array of TelemetryEvent.');
    }
    for (const item of parsed) {
      store.record(item as TelemetryEvent);
    }
    return store;
  }
}

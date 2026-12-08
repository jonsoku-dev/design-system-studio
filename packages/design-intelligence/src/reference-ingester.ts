import { createHash } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { deflateSync, inflateRawSync, inflateSync } from 'node:zlib';
import type {
  ImageGenerationProvider,
  ImageGenerationRequest,
  ImageGenerationResult,
} from './culture-type-motion-writing.js';
import {
  type CompetitorInsight,
  type DomainWebFetcher,
  type DomainWebFetcherResult,
  type ExternalResearchFinding,
  type ParsedReference,
  parseReferences,
  type RawReferenceInput,
  type ReferenceAspect,
} from './intake.js';
import { escapeHtml } from './types.js';

export type EffectiveReferenceAspect = Exclude<ReferenceAspect, 'all'>;

const ALL_EFFECTIVE_ASPECTS: readonly EffectiveReferenceAspect[] = [
  'typography',
  'interaction',
  'layout',
  'color',
  'motion',
  'writing',
];

export class ReferencePathTraversalError extends Error {
  readonly attemptedSource: string;
  readonly baseDir: string;

  constructor(attemptedSource: string, baseDir: string) {
    super(`Path traversal rejected: "${attemptedSource}" escapes allowed baseDir "${baseDir}".`);
    this.name = 'ReferencePathTraversalError';
    this.attemptedSource = attemptedSource;
    this.baseDir = baseDir;
  }
}

export class ReferenceSsrfError extends Error {
  readonly code = 'SSRF_BLOCKED';
  readonly attemptedUrl: string;
  readonly reason: string;

  constructor(attemptedUrl: string, reason: string) {
    super(`SSRF guard rejected target URL "${attemptedUrl}": ${reason}`);
    this.name = 'ReferenceSsrfError';
    this.attemptedUrl = attemptedUrl;
    this.reason = reason;
  }
}

export class ReferenceSizeLimitError extends Error {
  readonly code = 'RESPONSE_TOO_LARGE';
  readonly attemptedUrl: string;
  readonly maxBytes: number;
  readonly receivedBytes: number;

  constructor(attemptedUrl: string, maxBytes: number, receivedBytes: number) {
    super(
      `HTTP response from "${attemptedUrl}" exceeded maximum allowed size of ${maxBytes} bytes (received ${receivedBytes} bytes).`,
    );
    this.name = 'ReferenceSizeLimitError';
    this.attemptedUrl = attemptedUrl;
    this.maxBytes = maxBytes;
    this.receivedBytes = receivedBytes;
  }
}

export class ReferenceSecretFileError extends Error {
  readonly code = 'SECRET_FILE_BLOCKED';
  readonly attemptedSource: string;

  constructor(attemptedSource: string) {
    const safeName = path.basename(attemptedSource) || 'secret-file';
    super(`Refusing to ingest restricted secret/credential file "${safeName}" by default.`);
    this.name = 'ReferenceSecretFileError';
    this.attemptedSource = safeName;
  }
}

const RESTRICTED_SECRET_BASENAME_REGEX =
  /^(?:\.env(?:\..+)?|\.npmrc|\.pypirc|\.netrc|\.htpasswd|id_(?:rsa|ed25519|ecdsa|dsa)(?:\..*)?)$/i;
const RESTRICTED_SECRET_EXTENSION_REGEX = /\.(?:pem|key|p12|pfx)$/i;

function isRestrictedSecretFilePath(filePath: string): boolean {
  const normalized = filePath.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalized) return false;
  const base = path.posix.basename(normalized);
  if (!base) return false;
  return (
    RESTRICTED_SECRET_BASENAME_REGEX.test(base) || RESTRICTED_SECRET_EXTENSION_REGEX.test(base)
  );
}

const INGEST_SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /npm_[A-Za-z0-9]{16,}/g,
  /(?:^|[\s:])_authToken\s*=\s*(?!\$\{)[^\s'"]{4,}/gi,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /gh[pousr]_[A-Za-z0-9_]{16,}/g,
  /glpat-[A-Za-z0-9_-]{16,}/g,
  /sk-(?:ant-[A-Za-z0-9_-]{10,}|proj-[A-Za-z0-9_-]{12,}|[A-Za-z0-9_-]{16,})/g,
  /\b(?:sk|rk)_live_[A-Za-z0-9]{8,}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{6,}/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bfigd_[A-Za-z0-9_-]{12,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^/\s:@]+:[^@\s]+@[^\s]+/gi,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bAccountKey=[A-Za-z0-9+/=]{16,}/g,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----|$)/g,
  /(?<![-A-Za-z0-9_])(?:[A-Z0-9_]*?(?:DB_PASSWORD|AWS_SECRET_ACCESS_KEY|DATABASE_URL|API_KEY|SECRET_KEY|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|NEXTAUTH_SECRET|STRIPE_SECRET_KEY|PASSWORD|PASSWD|SECRET|TOKEN))\s*(?:=|:)\s*['"]?(?!\$\{)(?!(?:your[_-]|example|placeholder|changeme|replace[_-]|dummy|test[_-]|fake[_-]|xxx|\*\*\*))[^\s'",}\\]{4,}/g,
  /["'](?:password|passwd|apiKey|api_key|secret|secretKey|secret_key|token|accessToken|access_token|authToken|auth_token|privateKey|private_key|clientSecret|client_secret)["']\s*:\s*["'](?!(?:your[_-]|example|placeholder|changeme|replace[_-]|dummy|test[_-]|fake[_-]|xxx|\*\*\*|\$|var\(--|--|#))[^"'\r\n]{4,}["']/gi,
  /(?:^|[\r\n])\s*(?:password|passwd|apiKey|api_key|secret|secretKey|secret_key|token|accessToken|access_token|authToken|auth_token|privateKey|private_key|clientSecret|client_secret)\s*[:=]\s*['"]?(?!(?:your[_-]|example|placeholder|changeme|replace[_-]|dummy|test[_-]|fake[_-]|xxx|\*\*\*|\$|var\(--|--|#))[^\s'",}\]\r\n]{4,}/gi,
];

function containsPotentialSecretText(value: string): boolean {
  return INGEST_SECRET_VALUE_PATTERNS.some((rx) => {
    rx.lastIndex = 0;
    return rx.test(value);
  });
}

function scrubSecretText(value: string): string {
  let scrubbed = value;
  for (const rx of INGEST_SECRET_VALUE_PATTERNS) {
    rx.lastIndex = 0;
    scrubbed = scrubbed.replace(rx, '[REDACTED_SECRET]');
  }
  return scrubbed;
}

function scrubSecretValueDeep<T>(value: T): T {
  if (typeof value === 'string') {
    return scrubSecretText(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubSecretValueDeep(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = scrubSecretValueDeep(v);
    }
    return out as T;
  }
  return value;
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (err instanceof SyntaxError || /JSON|Unexpected token/i.test(raw)) {
    return 'Malformed JSON payload.';
  }
  if (containsPotentialSecretText(raw)) {
    return 'Reference ingestion failed (sensitive details redacted).';
  }
  return raw;
}

export const DEFAULT_MAX_HTTP_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_HTTP_REDIRECT_HOPS = 3;

export interface SafeHttpTargetOptions {
  allowPrivateNetwork?: boolean;
  dnsLookupFn?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => Number.parseInt(p, 10));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = nums as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 & 192.0.2.0/24
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function expandIpv6Hextets(rawIp: string): number[] | null {
  const ip = rawIp.split('%')[0]!.toLowerCase();
  if (ip.includes('.')) {
    // Handle IPv4-embedded IPv6 such as ::ffff:127.0.0.1
    const lastColon = ip.lastIndexOf(':');
    if (lastColon === -1) return null;
    const ipv4Part = ip.slice(lastColon + 1);
    const octets = ipv4Part.split('.').map((p) => Number.parseInt(p, 10));
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((octets[0]! << 8) | octets[1]!).toString(16);
    const lo = ((octets[2]! << 8) | octets[3]!).toString(16);
    return expandIpv6Hextets(`${ip.slice(0, lastColon)}:${hi}:${lo}`);
  }

  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 0) return null;

  const full = [...left, ...Array.from({ length: Math.max(0, missing) }, () => '0'), ...right];
  if (full.length !== 8) return null;
  const hextets = full.map((h) => Number.parseInt(h, 16));
  if (hextets.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
  return hextets;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const cleaned = rawIp
    .replace(/^\[|\]$/g, '')
    .split('%')[0]!
    .trim();
  const family = isIP(cleaned);
  if (family === 4) {
    return isPrivateOrReservedIpv4(cleaned);
  }
  if (family === 6) {
    const lower = cleaned.toLowerCase();
    // Explicitly reject IPv4-mapped IPv6 addresses (::ffff:...)
    if (lower.startsWith('::ffff:')) {
      return true;
    }
    const hextets = expandIpv6Hextets(lower);
    if (!hextets) return true;
    // Unspecified (::), loopback (::1), and IPv4-compatible IPv6 (::/96, i.e., ::a.b.c.d / 0:0:0:0:0:0:xxxx:xxxx)
    const firstSixZero = hextets.slice(0, 6).every((h) => h === 0);
    if (firstSixZero) {
      return true;
    }
    // IPv4-mapped ::ffff:0:0/96 in expanded form
    if (hextets.slice(0, 5).every((h) => h === 0) && hextets[5] === 0xffff) {
      return true;
    }
    // IPv6 NAT64 well-known prefix 64:ff9b::/96 and local-use prefix 64:ff9b:1::/48
    if (
      hextets[0] === 0x0064 &&
      hextets[1] === 0xff9b &&
      ((hextets[2] === 0 && hextets[3] === 0 && hextets[4] === 0 && hextets[5] === 0) ||
        hextets[2] === 0x0001)
    ) {
      return true;
    }
    // 6to4 transition relay prefix 2002::/16 (embeds IPv4 addresses)
    if (hextets[0] === 0x2002) {
      return true;
    }
    // Teredo tunneling prefix 2001::/32
    if (hextets[0] === 0x2001 && hextets[1] === 0x0000) {
      return true;
    }
    // Unique local fc00::/7
    if ((hextets[0]! & 0xfe00) === 0xfc00) {
      return true;
    }
    // Link-local fe80::/10 and deprecated site-local fec0::/10
    if ((hextets[0]! & 0xffc0) === 0xfe80 || (hextets[0]! & 0xffc0) === 0xfec0) {
      return true;
    }
    // Multicast ff00::/8
    if ((hextets[0]! & 0xff00) === 0xff00) {
      return true;
    }
    return false;
  }
  return true;
}

interface ResolvedSafeTarget {
  url: URL;
  pinnedAddress?: { address: string; family: number };
}

const SENSITIVE_REDIRECT_HEADER_SET = new Set<string>([
  'authorization',
  'cookie',
  'set-cookie',
  'proxy-authorization',
  'x-api-key',
  'x-figma-token',
  'x-auth-token',
  'private-token',
  'x-access-token',
  'x-session-id',
  'x-credential',
]);

const SENSITIVE_REDIRECT_HEADER_KEYWORD_REGEX =
  /(?:token|secret|auth|cred|session|cookie|key|pass)/i;

function isSensitiveRedirectHeader(headerName: string): boolean {
  const lower = headerName.trim().toLowerCase();
  return (
    SENSITIVE_REDIRECT_HEADER_SET.has(lower) || SENSITIVE_REDIRECT_HEADER_KEYWORD_REGEX.test(lower)
  );
}

async function resolveAndAssertSafeHttpTarget(
  rawUrl: string,
  options?: SafeHttpTargetOptions,
): Promise<ResolvedSafeTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ReferenceSsrfError(rawUrl, 'Malformed URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ReferenceSsrfError(
      rawUrl,
      `Disallowed protocol "${parsed.protocol}"; only http: and https: are permitted.`,
    );
  }

  const rawHost = parsed.hostname
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
    .replace(/\.+$/, '');
  const ipFamily = isIP(rawHost);

  if (options?.allowPrivateNetwork === true) {
    if (ipFamily === 4 || ipFamily === 6) {
      return { url: parsed, pinnedAddress: { address: rawHost, family: ipFamily } };
    }
    if (options.dnsLookupFn && rawHost) {
      const records = await options.dnsLookupFn(rawHost);
      if (Array.isArray(records) && records.length > 0 && records[0]) {
        return {
          url: parsed,
          pinnedAddress: { address: records[0].address, family: records[0].family },
        };
      }
    }
    return { url: parsed };
  }

  if (!rawHost) {
    throw new ReferenceSsrfError(rawUrl, 'Missing hostname.');
  }

  if (
    rawHost === 'localhost' ||
    rawHost.endsWith('.localhost') ||
    rawHost.endsWith('.local') ||
    rawHost.endsWith('.internal') ||
    rawHost === 'metadata.google.internal' ||
    rawHost === 'metadata.goog'
  ) {
    throw new ReferenceSsrfError(rawUrl, `Blocked private/local hostname "${rawHost}".`);
  }

  if (ipFamily === 4 || ipFamily === 6) {
    if (isPrivateOrReservedIp(rawHost)) {
      throw new ReferenceSsrfError(rawUrl, `Blocked private/loopback/link-local IP "${rawHost}".`);
    }
    return { url: parsed, pinnedAddress: { address: rawHost, family: ipFamily } };
  }

  const lookupFn =
    options?.dnsLookupFn ?? (async (hostname: string) => dnsLookup(hostname, { all: true }));
  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupFn(rawHost);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new ReferenceSsrfError(rawUrl, `DNS resolution failed for "${rawHost}": ${message}`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new ReferenceSsrfError(rawUrl, `DNS resolution returned no addresses for "${rawHost}".`);
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new ReferenceSsrfError(
        rawUrl,
        `Hostname "${rawHost}" resolved to private/loopback/link-local IP "${record.address}".`,
      );
    }
  }

  return {
    url: parsed,
    pinnedAddress: { address: records[0]!.address, family: records[0]!.family },
  };
}

export async function assertSafeHttpTarget(
  rawUrl: string,
  options?: SafeHttpTargetOptions,
): Promise<URL> {
  const resolved = await resolveAndAssertSafeHttpTarget(rawUrl, options);
  return resolved.url;
}

function pinnedNodeHttpFetch(
  targetUrl: URL,
  init: RequestInit,
  pinnedAddress?: { address: string; family: number },
): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    const isHttps = targetUrl.protocol === 'https:';
    const headersObj: Record<string, string> = {};
    const initHeaders = new Headers(init.headers);
    initHeaders.forEach((value, key) => {
      headersObj[key] = value;
    });
    if (!Object.keys(headersObj).some((k) => k.toLowerCase() === 'host')) {
      headersObj['Host'] = targetUrl.host;
    }

    const customLookup = pinnedAddress
      ? (
          _hostname: string,
          opts: unknown,
          cb?: (err: NodeJS.ErrnoException | null, address: unknown, family?: number) => void,
        ) => {
          const callback = typeof opts === 'function' ? (opts as typeof cb) : cb;
          const allRequested =
            typeof opts === 'object' && opts !== null && (opts as { all?: boolean }).all === true;
          if (!callback) return;
          if (allRequested) {
            callback(null, [{ address: pinnedAddress.address, family: pinnedAddress.family }]);
          } else {
            callback(null, pinnedAddress.address, pinnedAddress.family);
          }
        }
      : undefined;

    const reqOptions: https.RequestOptions = {
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port ? Number(targetUrl.port) : isHttps ? 443 : 80,
      path: `${targetUrl.pathname}${targetUrl.search}`,
      method: init.method ?? 'GET',
      headers: headersObj,
      ...(customLookup ? { lookup: customLookup as never } : {}),
      ...(isHttps ? { servername: targetUrl.hostname } : {}),
    };

    const transport = isHttps ? https : http;
    const req = transport.request(reqOptions, (res) => {
      const responseHeaders = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (Array.isArray(v)) {
          for (const item of v) responseHeaders.append(k, item);
        } else if (v !== undefined) {
          responseHeaders.set(k, v);
        }
      }
      const status = res.statusCode ?? 200;
      const webBody =
        status === 204 || status === 304 || (init.method ?? 'GET').toUpperCase() === 'HEAD'
          ? null
          : (Readable.toWeb(res) as ReadableStream);
      resolve(
        new Response(webBody, {
          status,
          statusText: res.statusMessage ?? '',
          headers: responseHeaders,
        }),
      );
    });

    const onAbort = (): void => {
      req.destroy(
        init.signal?.reason instanceof Error ? init.signal.reason : new Error('Request aborted'),
      );
    };
    if (init.signal) {
      if (init.signal.aborted) {
        onAbort();
        reject(
          init.signal.reason instanceof Error ? init.signal.reason : new Error('Request aborted'),
        );
        return;
      }
      init.signal.addEventListener('abort', onAbort, { once: true });
      req.on('close', () => init.signal?.removeEventListener('abort', onAbort));
    }

    req.on('error', reject);

    if (
      typeof init.body === 'string' ||
      Buffer.isBuffer(init.body) ||
      init.body instanceof Uint8Array
    ) {
      req.write(init.body);
    }
    req.end();
  });
}

async function readResponseBufferWithLimit(
  response: Response,
  urlForError: string,
  maxBytes: number = DEFAULT_MAX_HTTP_RESPONSE_BYTES,
): Promise<Buffer> {
  const limit =
    Number.isFinite(maxBytes) && maxBytes > 0
      ? Math.floor(maxBytes)
      : DEFAULT_MAX_HTTP_RESPONSE_BYTES;
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > limit) {
      try {
        await response.body?.cancel();
      } catch {
        // Ignore stream cancellation error
      }
      throw new ReferenceSizeLimitError(urlForError, limit, declared);
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let receivedBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        receivedBytes += value.byteLength;
        if (receivedBytes > limit) {
          await reader.cancel().catch(() => {});
          throw new ReferenceSizeLimitError(urlForError, limit, receivedBytes);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks, receivedBytes);
  }

  const arrayBuf = await response.arrayBuffer();
  if (arrayBuf.byteLength > limit) {
    throw new ReferenceSizeLimitError(urlForError, limit, arrayBuf.byteLength);
  }
  return Buffer.from(arrayBuf);
}

async function fetchWithSafeRedirects(
  rawUrl: string,
  init: RequestInit,
  options: {
    fetchImpl?: typeof fetch;
    allowPrivateNetwork?: boolean;
    maxRedirects?: number;
    dnsLookupFn?: SafeHttpTargetOptions['dnsLookupFn'];
  },
): Promise<{ response: Response; finalUrl: string }> {
  const maxRedirects = options.maxRedirects ?? MAX_HTTP_REDIRECT_HOPS;
  let currentUrl = rawUrl;
  let currentHeaders = new Headers(init.headers);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const resolved = await resolveAndAssertSafeHttpTarget(currentUrl, {
      allowPrivateNetwork: options.allowPrivateNetwork,
      dnsLookupFn: options.dnsLookupFn,
    });
    const hopInit: RequestInit = {
      ...init,
      headers: currentHeaders,
      redirect: 'manual',
    };
    const response = options.fetchImpl
      ? await options.fetchImpl(currentUrl, hopInit)
      : await pinnedNodeHttpFetch(resolved.url, hopInit, resolved.pinnedAddress);

    if (
      response.status === 301 ||
      response.status === 302 ||
      response.status === 303 ||
      response.status === 307 ||
      response.status === 308
    ) {
      const location = response.headers.get('location');
      try {
        await response.body?.cancel();
      } catch {
        // Ignore body cancellation error
      }
      if (!location) {
        return { response, finalUrl: currentUrl };
      }
      if (hop >= maxRedirects) {
        throw new ReferenceSsrfError(
          currentUrl,
          `Redirect limit exceeded (max ${maxRedirects} hops).`,
        );
      }
      const nextUrl = new URL(location, currentUrl);
      // Strip all sensitive credentials whenever redirecting across origins
      if (resolved.url.origin !== nextUrl.origin) {
        const sanitized = new Headers(currentHeaders);
        for (const headerName of [...sanitized.keys()]) {
          if (isSensitiveRedirectHeader(headerName)) {
            sanitized.delete(headerName);
          }
        }
        currentHeaders = sanitized;
      }
      currentUrl = nextUrl.toString();
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new ReferenceSsrfError(currentUrl, `Redirect limit exceeded (max ${maxRedirects} hops).`);
}

export interface IngestReferenceOptions {
  baseDir?: string;
  offline?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  allowPrivateNetwork?: boolean;
  allowSecretFiles?: boolean;
  dnsLookupFn?: SafeHttpTargetOptions['dnsLookupFn'];
  fetchImpl?: typeof fetch;
}

export interface IngestedSvgStats {
  pathCount: number;
  shapeCount: number;
  viewBox?: string;
  strokeWidths: string[];
  colors: string[];
}

export interface IngestedStructuralCues {
  buttons: number;
  cards: number;
  navs: number;
  headings: number;
  forms: number;
}

export interface IngestedReferenceSignals {
  includedAspects: EffectiveReferenceAspect[];
  excludedAspects: EffectiveReferenceAspect[];
  sourceFormat:
    | 'css'
    | 'json-tokens'
    | 'figma-json'
    | 'tsx-component'
    | 'svg'
    | 'markdown'
    | 'pdf'
    | 'html'
    | 'text'
    | 'metadata';
  title?: string;
  colors: string[];
  fontFamilies: string[];
  cssCustomProperties: Record<string, string>;
  tokenKeys: string[];
  componentExports: string[];
  propNames: string[];
  ariaRoles: string[];
  headings: string[];
  textExcerpts: string[];
  motionCues: string[];
  structuralCues: IngestedStructuralCues;
  svgStats?: IngestedSvgStats;
  pdfText?: string;
  byAspect: Partial<Record<EffectiveReferenceAspect, Record<string, unknown>>>;
}

export interface IngestedReferenceResult {
  reference: ParsedReference;
  status: 'ingested' | 'offline-skipped' | 'metadata-only' | 'error';
  sourceKind: 'local-file' | 'http-url' | 'metadata';
  resolvedLocation?: string;
  httpStatus?: number;
  contentType?: string;
  byteLength?: number;
  extractedSignals: IngestedReferenceSignals;
  warnings: string[];
  error?: string;
}

interface RawExtractedData {
  sourceFormat: IngestedReferenceSignals['sourceFormat'];
  title?: string;
  colors: string[];
  fontFamilies: string[];
  cssCustomProperties: Record<string, string>;
  tokenKeys: string[];
  componentExports: string[];
  propNames: string[];
  ariaRoles: string[];
  headings: string[];
  textExcerpts: string[];
  motionCues: string[];
  structuralCues: IngestedStructuralCues;
  svgStats?: IngestedSvgStats;
  pdfText?: string;
}

function emptyRawData(
  sourceFormat: IngestedReferenceSignals['sourceFormat'] = 'metadata',
): RawExtractedData {
  return {
    sourceFormat,
    colors: [],
    fontFamilies: [],
    cssCustomProperties: {},
    tokenKeys: [],
    componentExports: [],
    propNames: [],
    ariaRoles: [],
    headings: [],
    textExcerpts: [],
    motionCues: [],
    structuralCues: { buttons: 0, cards: 0, navs: 0, headings: 0, forms: 0 },
  };
}

function dedupeStrings(values: readonly string[], limit = 100): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const trimmed = val.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= limit) break;
  }
  return out;
}

function normalizeHex(hex: string): string {
  const clean = hex.trim();
  if (/^#[0-9a-f]{3}$/i.test(clean)) {
    const r = clean[1]!;
    const g = clean[2]!;
    const b = clean[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return clean.toUpperCase();
}

function extractHexColors(text: string): string[] {
  const matches = text.match(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) ?? [];
  return dedupeStrings(matches.map(normalizeHex), 64);
}

function extractCssCustomProperties(text: string): Record<string, string> {
  const props: Record<string, string> = {};
  const rx = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}\n]+)/g;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(text)) !== null) {
    const key = match[1]?.trim();
    const val = match[2]?.trim();
    if (key && val) {
      props[key] = val;
    }
  }
  return props;
}

function extractFontFamilies(text: string): string[] {
  const families: string[] = [];
  const rx = /font-family\s*:\s*([^;{}\n]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(text)) !== null) {
    const val = match[1]?.trim();
    if (val) families.push(val);
  }
  return dedupeStrings(families, 24);
}

function extractMotionCues(text: string): string[] {
  const cues: string[] = [];
  const rx =
    /(?:transition(?:-duration|-timing-function)?|animation(?:-duration)?|cubic-bezier\([^)]+\)|prefers-reduced-motion)\s*:?\s*[^;{}\n]*/gi;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(text)) !== null) {
    const val = match[0]?.trim();
    if (val) cues.push(val.slice(0, 120));
  }
  return dedupeStrings(cues, 24);
}

function rgbaObjectToHex(obj: Record<string, unknown>): string | null {
  const r = obj['r'];
  const g = obj['g'];
  const b = obj['b'];
  if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number') {
    return null;
  }
  const scale = r <= 1 && g <= 1 && b <= 1 ? 255 : 1;
  const toByte = (n: number): string =>
    Math.max(0, Math.min(255, Math.round(n * scale)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function parseCssContent(content: string): RawExtractedData {
  const data = emptyRawData('css');
  data.cssCustomProperties = extractCssCustomProperties(content);
  data.tokenKeys = Object.keys(data.cssCustomProperties);
  data.colors = extractHexColors(content);
  data.fontFamilies = extractFontFamilies(content);
  data.motionCues = extractMotionCues(content);

  // Also scan CSS custom properties for font/motion hints
  for (const [k, v] of Object.entries(data.cssCustomProperties)) {
    const lower = k.toLowerCase();
    if ((lower.includes('font') || lower.includes('type')) && !v.startsWith('#')) {
      data.fontFamilies = dedupeStrings([...data.fontFamilies, v], 24);
    }
    if (lower.includes('motion') || lower.includes('duration') || lower.includes('ease')) {
      data.motionCues = dedupeStrings([...data.motionCues, `${k}: ${v}`], 24);
    }
  }
  return data;
}

function parseJsonTokensOrFigma(content: string, sourceLabel?: string): RawExtractedData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    // Fail closed without echoing raw malformed JSON text or potential secrets into title/excerpts
    const fallback = emptyRawData('json-tokens');
    fallback.title = sourceLabel ? path.basename(sourceLabel) : 'malformed-json';
    fallback.colors = extractHexColors(content);
    return fallback;
  }

  const isFigma =
    Boolean(parsed && typeof parsed === 'object') &&
    (Object.prototype.hasOwnProperty.call(parsed, 'variableCollections') ||
      Object.prototype.hasOwnProperty.call(parsed, 'variables') ||
      Object.prototype.hasOwnProperty.call(parsed, 'styles') ||
      Object.prototype.hasOwnProperty.call(parsed, 'document'));

  const data = emptyRawData(isFigma ? 'figma-json' : 'json-tokens');
  const colors: string[] = [];
  const fonts: string[] = [];
  const tokenKeys: string[] = [];
  const motionCues: string[] = [];
  const cssProps: Record<string, string> = {};

  const recordToken = (keyPath: string, value: unknown, typeHint?: string): void => {
    const cleanKey = keyPath.replace(/^\.+/, '');
    if (
      /(?:password|secret|api[_-]?key|auth[_-]?token|access[_-]?token|private[_-]?key)/i.test(
        cleanKey,
      )
    ) {
      return;
    }
    if (typeof value === 'string' && containsPotentialSecretText(value)) {
      return;
    }
    if (cleanKey) tokenKeys.push(cleanKey);
    const lowerKey = cleanKey.toLowerCase();
    const lowerType = (typeHint ?? '').toLowerCase();

    if (typeof value === 'string') {
      const hexes = extractHexColors(value);
      colors.push(...hexes);
      if (
        lowerType.includes('font') ||
        lowerKey.includes('font') ||
        lowerKey.includes('typeface') ||
        lowerKey.includes('typography.family')
      ) {
        fonts.push(value);
      }
      if (
        lowerType.includes('duration') ||
        lowerType.includes('cubicbezier') ||
        lowerKey.includes('motion') ||
        lowerKey.includes('duration') ||
        lowerKey.includes('easing')
      ) {
        motionCues.push(`${cleanKey}: ${value}`);
      }
      if (cleanKey) {
        cssProps[`--${cleanKey.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase()}`] = value;
      }
    } else if (typeof value === 'number') {
      if (lowerKey.includes('duration') || lowerKey.includes('motion')) {
        motionCues.push(`${cleanKey}: ${value}ms`);
      }
      if (cleanKey) {
        cssProps[`--${cleanKey.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase()}`] = String(value);
      }
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const obj = value as Record<string, unknown>;
      const hex = rgbaObjectToHex(obj);
      if (hex) {
        colors.push(hex);
        if (cleanKey) {
          cssProps[`--${cleanKey.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase()}`] = hex;
        }
      }
      if (typeof obj['fontFamily'] === 'string') {
        fonts.push(obj['fontFamily']);
      }
    }
  };

  const walk = (node: unknown, prefix: string): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const item = node[i];
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const itemObj = item as Record<string, unknown>;
          const itemName =
            typeof itemObj['name'] === 'string'
              ? itemObj['name']
              : typeof itemObj['id'] === 'string'
                ? itemObj['id']
                : String(i);
          walk(itemObj, prefix ? `${prefix}.${itemName}` : itemName);
        }
      }
      return;
    }

    const obj = node as Record<string, unknown>;

    // Figma variable entry: { name, resolvedType, valuesByMode }
    if (
      typeof obj['name'] === 'string' &&
      obj['valuesByMode'] &&
      typeof obj['valuesByMode'] === 'object'
    ) {
      const varName = obj['name'].replace(/\//g, '.');
      const resolvedType =
        typeof obj['resolvedType'] === 'string' ? obj['resolvedType'] : undefined;
      for (const modeVal of Object.values(obj['valuesByMode'] as Record<string, unknown>)) {
        recordToken(varName, modeVal, resolvedType);
      }
      return;
    }

    // DTCG token leaf: { $value, $type } or { value, type }
    if (Object.prototype.hasOwnProperty.call(obj, '$value')) {
      const typeHint = typeof obj['$type'] === 'string' ? obj['$type'] : undefined;
      recordToken(prefix, obj['$value'], typeHint);
      return;
    }
    if (
      Object.prototype.hasOwnProperty.call(obj, 'value') &&
      (typeof obj['value'] === 'string' ||
        typeof obj['value'] === 'number' ||
        (typeof obj['value'] === 'object' &&
          obj['value'] !== null &&
          rgbaObjectToHex(obj['value'] as Record<string, unknown>) !== null))
    ) {
      const typeHint = typeof obj['type'] === 'string' ? obj['type'] : undefined;
      recordToken(prefix, obj['value'], typeHint);
      return;
    }

    // Figma style color fills or typography style object
    const directHex = rgbaObjectToHex(obj);
    if (directHex) {
      recordToken(prefix, directHex, 'color');
      return;
    }
    if (typeof obj['fontFamily'] === 'string') {
      recordToken(prefix || 'typography.fontFamily', obj['fontFamily'], 'fontFamily');
    }

    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith('$')) continue;
      const nextPrefix = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'string') {
        const hexes = extractHexColors(v);
        if (hexes.length > 0 || /font|color|motion|duration|ease|radius|space/i.test(nextPrefix)) {
          recordToken(nextPrefix, v);
        }
      } else if (v && typeof v === 'object') {
        walk(v, nextPrefix);
      }
    }
  };

  walk(parsed, '');

  data.colors = dedupeStrings(colors, 64);
  data.fontFamilies = dedupeStrings(fonts, 24);
  data.tokenKeys = dedupeStrings(tokenKeys, 120);
  data.motionCues = dedupeStrings(motionCues, 24);
  data.cssCustomProperties = cssProps;
  return data;
}

function parseTsxComponentContent(content: string): RawExtractedData {
  const data = emptyRawData('tsx-component');
  const exportsList: string[] = [];
  const propNames: string[] = [];
  const ariaRoles: string[] = [];

  const exportRx =
    /export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Z][A-Za-z0-9_]*)/g;
  let match: RegExpExecArray | null;
  while ((match = exportRx.exec(content)) !== null) {
    if (match[1]) exportsList.push(match[1]);
  }

  // Extract prop names from interface/type *Props blocks
  const propsBlockRx = /(?:interface|type)\s+[A-Za-z0-9_]*Props[^{]*\{([\s\S]*?)\}/g;
  while ((match = propsBlockRx.exec(content)) !== null) {
    const body = match[1] ?? '';
    const propRx = /^\s*(?:readonly\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\??\s*:/gm;
    let pm: RegExpExecArray | null;
    while ((pm = propRx.exec(body)) !== null) {
      if (pm[1]) propNames.push(pm[1]);
    }
  }

  // Extract ARIA roles
  const roleRx = /role\s*=\s*["'`]([a-z-]+)["'`]/gi;
  while ((match = roleRx.exec(content)) !== null) {
    if (match[1]) ariaRoles.push(match[1].toLowerCase());
  }

  data.componentExports = dedupeStrings(exportsList, 64);
  data.propNames = dedupeStrings(propNames, 64);
  data.ariaRoles = dedupeStrings(ariaRoles, 32);
  data.colors = extractHexColors(content);
  data.fontFamilies = extractFontFamilies(content);
  data.cssCustomProperties = extractCssCustomProperties(content);
  data.motionCues = extractMotionCues(content);
  data.structuralCues = {
    buttons: (content.match(/<button\b/gi) ?? []).length,
    cards: (content.match(/card|article/gi) ?? []).length,
    navs: (content.match(/<nav\b|role=["']navigation["']/gi) ?? []).length,
    headings: (content.match(/<h[1-6]\b/gi) ?? []).length,
    forms: (content.match(/<form\b|<input\b/gi) ?? []).length,
  };
  return data;
}

function parseSvgContent(content: string): RawExtractedData {
  const data = emptyRawData('svg');
  const pathCount = (content.match(/<path\b/gi) ?? []).length;
  const shapeCount =
    pathCount + (content.match(/<(?:circle|rect|ellipse|polygon|polyline|line)\b/gi) ?? []).length;
  const viewBoxMatch = /viewBox\s*=\s*["']([^"']+)["']/i.exec(content);
  const strokeWidths: string[] = [];
  const swRx = /stroke-width\s*=\s*["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = swRx.exec(content)) !== null) {
    if (match[1]) strokeWidths.push(match[1]);
  }
  const colors = extractHexColors(content);
  const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(content);

  data.title = titleMatch?.[1]?.trim();
  data.colors = colors;
  data.svgStats = {
    pathCount,
    shapeCount,
    ...(viewBoxMatch?.[1] ? { viewBox: viewBoxMatch[1].trim() } : {}),
    strokeWidths: dedupeStrings(strokeWidths, 16),
    colors,
  };
  return data;
}

function parseMarkdownContent(content: string): RawExtractedData {
  const data = emptyRawData('markdown');
  const scrubbedContent = scrubSecretText(content);
  const headings: string[] = [];
  const excerpts: string[] = [];
  for (const line of scrubbedContent.split(/\r?\n/)) {
    const trimmed = line.trim();
    const hMatch = /^#{1,6}\s+(.+)$/.exec(trimmed);
    if (hMatch?.[1]) {
      const heading = scrubSecretText(hMatch[1].trim());
      if (heading.length > 0 && heading !== '[REDACTED_SECRET]') {
        headings.push(heading);
      }
    } else if (trimmed.length >= 16 && !trimmed.startsWith('```') && !trimmed.startsWith('|')) {
      const cleaned = scrubSecretText(trimmed);
      if (cleaned.length > 0 && cleaned !== '[REDACTED_SECRET]') {
        excerpts.push(cleaned.slice(0, 180));
      }
    }
  }
  data.title = headings[0];
  data.headings = dedupeStrings(headings, 40);
  data.textExcerpts = dedupeStrings(excerpts, 12);
  data.colors = extractHexColors(scrubbedContent);
  data.fontFamilies = extractFontFamilies(scrubbedContent);
  data.cssCustomProperties = extractCssCustomProperties(scrubbedContent);
  data.structuralCues.headings = data.headings.length;
  return data;
}

function decodePdfLiteralString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1]!;
      if (next === 'n') {
        out += '\n';
        i += 1;
      } else if (next === 'r') {
        out += '\r';
        i += 1;
      } else if (next === 't') {
        out += '\t';
        i += 1;
      } else if (next === '(' || next === ')' || next === '\\') {
        out += next;
        i += 1;
      } else if (/[0-7]/.test(next)) {
        const oct = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? next;
        out += String.fromCharCode(parseInt(oct, 8));
        i += oct.length;
      } else {
        out += next;
        i += 1;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function extractTextFromPdfOperatorStream(streamText: string): string[] {
  const chunks: string[] = [];
  const btEtRx = /BT([\s\S]*?)ET/g;
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = btEtRx.exec(streamText)) !== null) {
    const block = blockMatch[1] ?? '';
    const lineParts: string[] = [];

    // Extract parenthesized PDF strings including escaped parens
    let i = 0;
    while (i < block.length) {
      if (block[i] === '(') {
        let depth = 1;
        let j = i + 1;
        let escaped = false;
        while (j < block.length && depth > 0) {
          const c = block[j]!;
          if (escaped) {
            escaped = false;
          } else if (c === '\\') {
            escaped = true;
          } else if (c === '(') {
            depth += 1;
          } else if (c === ')') {
            depth -= 1;
          }
          j += 1;
        }
        const literal = block.slice(i + 1, j - 1);
        const decoded = decodePdfLiteralString(literal).trim();
        if (decoded) lineParts.push(decoded);
        i = j;
      } else {
        i += 1;
      }
    }

    if (lineParts.length > 0) {
      chunks.push(lineParts.join(' '));
    }
  }
  return chunks;
}

function isBufferTooLargeError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  const message = (err as { message?: unknown }).message;
  return (
    code === 'ERR_BUFFER_TOO_LARGE' ||
    (typeof message === 'string' &&
      /cannot create a buffer larger than|maxOutputLength/i.test(message))
  );
}

function parsePdfBuffer(
  buf: Buffer,
  maxBytes: number = DEFAULT_MAX_HTTP_RESPONSE_BYTES,
  sourceLabel = 'pdf-stream',
): RawExtractedData {
  const limit =
    Number.isFinite(maxBytes) && maxBytes > 0
      ? Math.floor(maxBytes)
      : DEFAULT_MAX_HTTP_RESPONSE_BYTES;
  const data = emptyRawData('pdf');
  const latin1 = buf.toString('latin1');
  const extractedTexts: string[] = [];
  let totalInflatedBytes = 0;

  // 1. Uncompressed BT ... ET blocks directly in PDF
  extractedTexts.push(...extractTextFromPdfOperatorStream(latin1));

  // 2. Compressed FlateDecode streams using node:zlib
  const streamToken = Buffer.from('stream');
  const endstreamToken = Buffer.from('endstream');
  let searchPos = 0;
  while (searchPos < buf.length) {
    const streamIdx = buf.indexOf(streamToken, searchPos);
    if (streamIdx < 0) break;

    // Skip "endstream" or non-delimiter occurrences of "stream"
    const precededByEnd =
      streamIdx >= 3 && buf.subarray(streamIdx - 3, streamIdx).toString('latin1') === 'end';
    const afterToken = buf[streamIdx + streamToken.length];
    if (precededByEnd || (afterToken !== 0x0a && afterToken !== 0x0d)) {
      searchPos = streamIdx + streamToken.length;
      continue;
    }

    const headerStart = Math.max(0, streamIdx - 320);
    const dictSlice = buf.subarray(headerStart, streamIdx).toString('latin1');
    let dataStart = streamIdx + streamToken.length;
    if (buf[dataStart] === 0x0d && buf[dataStart + 1] === 0x0a) {
      dataStart += 2;
    } else if (buf[dataStart] === 0x0a || buf[dataStart] === 0x0d) {
      dataStart += 1;
    }
    const endIdx = buf.indexOf(endstreamToken, dataStart);
    if (endIdx < 0) break;

    const candidates: Buffer[] = [buf.subarray(dataStart, endIdx)];
    if (endIdx >= dataStart + 2 && buf[endIdx - 2] === 0x0d && buf[endIdx - 1] === 0x0a) {
      candidates.unshift(buf.subarray(dataStart, endIdx - 2));
    } else if (endIdx >= dataStart + 1 && (buf[endIdx - 1] === 0x0a || buf[endIdx - 1] === 0x0d)) {
      candidates.unshift(buf.subarray(dataStart, endIdx - 1));
    }

    if (/\/FlateDecode\b/.test(dictSlice)) {
      const remainingBudget = Math.max(1, limit - totalInflatedBytes);
      let inflated: Buffer | null = null;
      for (const rawStream of candidates) {
        try {
          inflated = inflateSync(rawStream, { maxOutputLength: remainingBudget });
          break;
        } catch (err) {
          if (isBufferTooLargeError(err)) {
            throw new ReferenceSizeLimitError(
              sourceLabel,
              limit,
              totalInflatedBytes + remainingBudget + 1,
            );
          }
          try {
            inflated = inflateRawSync(rawStream, { maxOutputLength: remainingBudget });
            break;
          } catch (rawErr) {
            if (isBufferTooLargeError(rawErr)) {
              throw new ReferenceSizeLimitError(
                sourceLabel,
                limit,
                totalInflatedBytes + remainingBudget + 1,
              );
            }
            // try next candidate
          }
        }
      }
      if (inflated) {
        totalInflatedBytes += inflated.byteLength;
        if (totalInflatedBytes > limit) {
          throw new ReferenceSizeLimitError(sourceLabel, limit, totalInflatedBytes);
        }
        extractedTexts.push(...extractTextFromPdfOperatorStream(inflated.toString('latin1')));
      }
    }
    searchPos = endIdx + endstreamToken.length;
  }

  const combinedText = dedupeStrings(extractedTexts, 120).join('\n');
  data.pdfText = combinedText;
  data.colors = extractHexColors(combinedText);

  // Extract embedded PDF font declarations (/BaseFont /Name) + any font mentions in text
  const pdfFonts: string[] = [];
  const baseFontRx = /\/BaseFont\s*\/([A-Za-z0-9_+.-]+)/g;
  let fm: RegExpExecArray | null;
  while ((fm = baseFontRx.exec(latin1)) !== null) {
    if (fm[1]) pdfFonts.push(fm[1].replace(/^[A-Z]{6}\+/, ''));
  }
  pdfFonts.push(...extractFontFamilies(combinedText));
  data.fontFamilies = dedupeStrings(pdfFonts, 24);

  const lines = combinedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  data.title = lines[0];
  data.headings = dedupeStrings(lines.slice(0, 6), 12);
  data.textExcerpts = dedupeStrings(lines, 16);
  data.structuralCues.headings = data.headings.length;
  return data;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseHtmlContent(content: string): RawExtractedData {
  const data = emptyRawData('html');
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(content);
  if (titleMatch?.[1]) {
    data.title = stripHtmlTags(titleMatch[1]);
  }

  const headings: string[] = [];
  const hRx = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = hRx.exec(content)) !== null) {
    const text = stripHtmlTags(match[2] ?? '');
    if (text) headings.push(text);
  }
  data.headings = dedupeStrings(headings, 32);

  const excerpts: string[] = [];
  const pRx = /<(?:p|li)\b[^>]*>([\s\S]*?)<\/(?:p|li)>/gi;
  while ((match = pRx.exec(content)) !== null) {
    const text = stripHtmlTags(match[1] ?? '');
    if (text.length >= 12) excerpts.push(text.slice(0, 200));
  }
  data.textExcerpts = dedupeStrings(excerpts, 16);

  data.cssCustomProperties = extractCssCustomProperties(content);
  data.tokenKeys = Object.keys(data.cssCustomProperties);
  data.colors = extractHexColors(content);
  data.fontFamilies = extractFontFamilies(content);
  data.motionCues = extractMotionCues(content);

  const roles: string[] = [];
  const roleRx = /role\s*=\s*["']([a-z-]+)["']/gi;
  while ((match = roleRx.exec(content)) !== null) {
    if (match[1]) roles.push(match[1].toLowerCase());
  }
  data.ariaRoles = dedupeStrings(roles, 24);

  data.structuralCues = {
    buttons: (content.match(/<button\b|role=["']button["']/gi) ?? []).length,
    cards: (content.match(/class=["'][^"']*\bcard\b[^"']*["']|<article\b/gi) ?? []).length,
    navs: (content.match(/<nav\b|role=["']navigation["']/gi) ?? []).length,
    headings: data.headings.length,
    forms: (content.match(/<form\b|<input\b/gi) ?? []).length,
  };
  return data;
}

function parsePlainTextContent(content: string, sourceLabel?: string): RawExtractedData {
  const data = emptyRawData('text');
  const scrubbedContent = scrubSecretText(content);
  data.colors = extractHexColors(scrubbedContent);
  data.fontFamilies = extractFontFamilies(scrubbedContent);
  data.cssCustomProperties = extractCssCustomProperties(scrubbedContent);
  data.motionCues = extractMotionCues(scrubbedContent);
  const safeLines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !containsPotentialSecretText(l))
    .map((l) => scrubSecretText(l));
  const firstSafeLine = safeLines[0];
  const looksLikeRawConfigOrJson =
    firstSafeLine !== undefined &&
    (/^\s*[{[]/.test(firstSafeLine) || /^[A-Z0-9_]{3,}\s*=/.test(firstSafeLine));
  data.title =
    firstSafeLine && !looksLikeRawConfigOrJson
      ? firstSafeLine.slice(0, 120)
      : sourceLabel
        ? path.basename(sourceLabel)
        : undefined;
  data.textExcerpts = dedupeStrings(
    safeLines.filter((l) => !/^[A-Z0-9_]{3,}\s*=/.test(l)),
    12,
  );
  return data;
}

function resolveEffectiveAspects(ref: ParsedReference): {
  included: EffectiveReferenceAspect[];
  excluded: EffectiveReferenceAspect[];
} {
  const excludedSet = new Set<EffectiveReferenceAspect>(ref.excludeAspects);
  const base: EffectiveReferenceAspect[] = ref.aspects.includes('all')
    ? [...ALL_EFFECTIVE_ASPECTS]
    : ref.aspects.filter((a): a is EffectiveReferenceAspect => a !== 'all');
  const included = base.filter((a) => !excludedSet.has(a));
  return {
    included,
    excluded: [...excludedSet],
  };
}

function applyAspectScope(raw: RawExtractedData, ref: ParsedReference): IngestedReferenceSignals {
  const { included, excluded } = resolveEffectiveAspects(ref);
  const has = (aspect: EffectiveReferenceAspect): boolean => included.includes(aspect);

  const scopedColors = has('color') ? raw.colors : [];
  const scopedFonts = has('typography') ? raw.fontFamilies : [];
  const scopedMotion = has('motion') ? raw.motionCues : [];
  const scopedExports = has('interaction') ? raw.componentExports : [];
  const scopedProps = has('interaction') ? raw.propNames : [];
  const scopedRoles = has('interaction') ? raw.ariaRoles : [];
  const safeTitle = raw.title ? scrubSecretText(raw.title) : undefined;
  const scopedHeadings = (has('writing') || has('layout') ? raw.headings : []).map((h) =>
    scrubSecretText(h),
  );
  const scopedExcerpts = (has('writing') ? raw.textExcerpts : []).map((ex) => scrubSecretText(ex));
  const scopedPdfText = has('writing') && raw.pdfText ? scrubSecretText(raw.pdfText) : undefined;

  // Scope CSS custom properties by aspect keyword so excluded aspects never leak
  const scopedCssProps: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw.cssCustomProperties)) {
    if (containsPotentialSecretText(`${k}: ${v}`)) continue;
    const lk = k.toLowerCase();
    const isColor =
      /color|bg|background|ink|surface|brand|accent|border/.test(lk) || /^#[0-9a-f]{3,8}$/i.test(v);
    const isTypo = /font|type|text|line-height|letter-spacing/.test(lk);
    const isMotion = /motion|duration|ease|transition|spring/.test(lk);
    const isLayout = /space|spacing|gap|grid|radius|width|padding|margin/.test(lk);

    if (isColor && !has('color')) continue;
    if (isTypo && !has('typography')) continue;
    if (isMotion && !has('motion')) continue;
    if (isLayout && !has('layout')) continue;
    scopedCssProps[k] = scrubSecretText(v);
  }

  const scopedStructuralCues: IngestedStructuralCues = {
    buttons: has('interaction') || has('layout') ? raw.structuralCues.buttons : 0,
    cards: has('layout') ? raw.structuralCues.cards : 0,
    navs: has('layout') || has('interaction') ? raw.structuralCues.navs : 0,
    headings: has('layout') || has('writing') ? raw.structuralCues.headings : 0,
    forms: has('interaction') || has('layout') ? raw.structuralCues.forms : 0,
  };

  const scopedSvgStats: IngestedSvgStats | undefined = raw.svgStats
    ? {
        ...raw.svgStats,
        colors: has('color') ? raw.svgStats.colors : [],
      }
    : undefined;

  const byAspect: Partial<Record<EffectiveReferenceAspect, Record<string, unknown>>> = {};
  if (has('color')) {
    byAspect.color = { colors: scopedColors };
  }
  if (has('typography')) {
    byAspect.typography = { fontFamilies: scopedFonts };
  }
  if (has('layout')) {
    byAspect.layout = {
      structuralCues: scopedStructuralCues,
      headingsCount: raw.structuralCues.headings,
    };
  }
  if (has('interaction')) {
    byAspect.interaction = {
      componentExports: scopedExports,
      propNames: scopedProps,
      ariaRoles: scopedRoles,
      buttons: scopedStructuralCues.buttons,
    };
  }
  if (has('motion')) {
    byAspect.motion = { motionCues: scopedMotion };
  }
  if (has('writing')) {
    byAspect.writing = {
      title: safeTitle,
      headings: scopedHeadings,
      textExcerpts: scopedExcerpts,
      ...(scopedPdfText ? { pdfText: scopedPdfText } : {}),
    };
  }

  return {
    includedAspects: included,
    excludedAspects: excluded,
    sourceFormat: raw.sourceFormat,
    ...(safeTitle ? { title: safeTitle } : {}),
    colors: scopedColors,
    fontFamilies: scopedFonts,
    cssCustomProperties: scopedCssProps,
    tokenKeys: raw.tokenKeys.filter((tk) => {
      const l = tk.toLowerCase();
      if (/color|bg|surface|ink|brand/.test(l) && !has('color')) return false;
      if (/font|typo|lineheight/.test(l) && !has('typography')) return false;
      if (/motion|duration|ease/.test(l) && !has('motion')) return false;
      if (/space|radius|grid|layout/.test(l) && !has('layout')) return false;
      return true;
    }),
    componentExports: scopedExports,
    propNames: scopedProps,
    ariaRoles: scopedRoles,
    headings: scopedHeadings,
    textExcerpts: scopedExcerpts,
    motionCues: scopedMotion,
    structuralCues: scopedStructuralCues,
    ...(scopedSvgStats ? { svgStats: scopedSvgStats } : {}),
    ...(scopedPdfText ? { pdfText: scopedPdfText } : {}),
    byAspect,
  };
}

function isHttpUrl(source: string): boolean {
  return /^https?:\/\//i.test(source.trim());
}

function looksLikeLocalFilePath(source: string, ref: ParsedReference): boolean {
  const s = source.trim();
  if (isHttpUrl(s)) return false;
  if (isRestrictedSecretFilePath(s) && !/\s{2,}/.test(s)) {
    return true;
  }
  if (
    ref.type === 'natural-language' &&
    !/[\\/]|\.(css|scss|json|tsx?|jsx?|svg|md|mdx|pdf|html?|txt)$/i.test(s)
  ) {
    return false;
  }
  if (s.startsWith('./') || s.startsWith('../') || s.startsWith('/') || /^[A-Za-z]:[\\/]/.test(s)) {
    return true;
  }
  if (/\.(css|scss|json|tsx?|jsx?|svg|md|mdx|pdf|html?|txt)$/i.test(s) && !/\s{2,}/.test(s)) {
    return true;
  }
  return false;
}

function canonicalizePathWithMissingTail(targetPath: string): string {
  const abs = path.resolve(targetPath);
  try {
    return realpathSync(abs);
  } catch {
    // Walk up to the deepest existing ancestor, canonicalize it, and re-append missing segments.
  }

  const tailSegments: string[] = [];
  let cursor = abs;
  while (true) {
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      return abs;
    }
    tailSegments.unshift(path.basename(cursor));
    cursor = parent;
    try {
      return path.join(realpathSync(cursor), ...tailSegments);
    } catch {
      // Continue walking up to an existing ancestor
    }
  }
}

function resolveBoundedLocalPath(source: string, baseDir?: string): string {
  const cleanSource = source.trim();
  if (!baseDir) {
    return path.resolve(cleanSource);
  }

  const absBase = path.resolve(baseDir);
  const resolvedBase = canonicalizePathWithMissingTail(absBase);

  let candidateInResolvedBase: string;
  if (path.isAbsolute(cleanSource)) {
    const absSource = path.resolve(cleanSource);
    const relFromResolvedBase = path.relative(resolvedBase, absSource);
    const relFromAbsBase = path.relative(absBase, absSource);
    if (
      relFromResolvedBase !== '..' &&
      !relFromResolvedBase.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relFromResolvedBase)
    ) {
      candidateInResolvedBase = absSource;
    } else if (
      relFromAbsBase !== '..' &&
      !relFromAbsBase.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relFromAbsBase)
    ) {
      candidateInResolvedBase = path.resolve(resolvedBase, relFromAbsBase);
    } else {
      throw new ReferencePathTraversalError(cleanSource, resolvedBase);
    }
  } else {
    candidateInResolvedBase = path.resolve(resolvedBase, cleanSource);
  }

  const lexicalRel = path.relative(resolvedBase, candidateInResolvedBase);
  if (
    lexicalRel === '..' ||
    lexicalRel.startsWith(`..${path.sep}`) ||
    path.isAbsolute(lexicalRel)
  ) {
    throw new ReferencePathTraversalError(cleanSource, resolvedBase);
  }

  // Walk every segment from resolvedBase down with lstatSync so any symlink
  // (including dangling symlinks whose realpathSync throws ENOENT) is caught immediately.
  const relSegments = lexicalRel ? lexicalRel.split(path.sep).filter(Boolean) : [];
  let probe = resolvedBase;
  for (const segment of relSegments) {
    probe = path.join(probe, segment);
    let st;
    try {
      st = lstatSync(probe);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        break;
      }
      throw new ReferencePathTraversalError(cleanSource, resolvedBase);
    }
    if (st.isSymbolicLink()) {
      let realProbe: string;
      try {
        realProbe = realpathSync(probe);
      } catch {
        throw new ReferencePathTraversalError(cleanSource, resolvedBase);
      }
      const probeRel = path.relative(resolvedBase, realProbe);
      if (probeRel === '..' || probeRel.startsWith(`..${path.sep}`) || path.isAbsolute(probeRel)) {
        throw new ReferencePathTraversalError(cleanSource, resolvedBase);
      }
      probe = realProbe;
    }
  }

  const canonicalCandidate = canonicalizePathWithMissingTail(candidateInResolvedBase);
  const rel = path.relative(resolvedBase, canonicalCandidate);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new ReferencePathTraversalError(cleanSource, resolvedBase);
  }

  return canonicalCandidate;
}

function parseLocalBuffer(
  filePath: string,
  buf: Buffer,
  maxBytes: number = DEFAULT_MAX_HTTP_RESPONSE_BYTES,
): RawExtractedData {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.pdf' || buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    return parsePdfBuffer(buf, maxBytes, filePath);
  }
  const text = buf.toString('utf8');
  if (ext === '.css' || ext === '.scss') return parseCssContent(text);
  if (ext === '.json') return parseJsonTokensOrFigma(text, filePath);
  if (ext === '.tsx' || ext === '.ts' || ext === '.jsx' || ext === '.js') {
    return parseTsxComponentContent(text);
  }
  if (ext === '.svg') return parseSvgContent(text);
  if (ext === '.md' || ext === '.mdx') return parseMarkdownContent(text);
  if (ext === '.html' || ext === '.htm') return parseHtmlContent(text);
  return parsePlainTextContent(text, filePath);
}

export async function ingestReference(
  rawInput: string | RawReferenceInput,
  options: IngestReferenceOptions = {},
): Promise<IngestedReferenceResult> {
  const [parsedRef] = parseReferences([rawInput]);
  if (!parsedRef) {
    throw new Error('Failed to parse reference input.');
  }
  const source = parsedRef.source;
  const warnings: string[] = [];

  // 1. HTTP/HTTPS URL ingestion
  if (isHttpUrl(source)) {
    if (options.offline) {
      return {
        reference: parsedRef,
        status: 'offline-skipped',
        sourceKind: 'http-url',
        resolvedLocation: source,
        extractedSignals: applyAspectScope(emptyRawData('metadata'), parsedRef),
        warnings: ['Offline mode enabled; skipped network fetch for HTTP reference.'],
      };
    }

    const timeoutMs = options.timeoutMs ?? 10_000;
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_HTTP_RESPONSE_BYTES;
    try {
      const { response, finalUrl } = await fetchWithSafeRedirects(
        source,
        {
          method: 'GET',
          headers: {
            Accept:
              'text/html, application/json, text/css, image/svg+xml, text/plain;q=0.9, */*;q=0.5',
          },
          signal: AbortSignal.timeout(timeoutMs),
        },
        {
          fetchImpl: options.fetchImpl,
          allowPrivateNetwork: options.allowPrivateNetwork,
          dnsLookupFn: options.dnsLookupFn,
        },
      );

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (!response.ok) {
        return {
          reference: parsedRef,
          status: 'error',
          sourceKind: 'http-url',
          resolvedLocation: finalUrl,
          httpStatus: response.status,
          contentType,
          extractedSignals: applyAspectScope(emptyRawData('metadata'), parsedRef),
          warnings,
          error: `HTTP ${response.status} fetching reference URL "${source}".`,
        };
      }

      const buf = await readResponseBufferWithLimit(response, finalUrl, maxBytes);
      let raw: RawExtractedData;
      if (
        contentType.includes('application/pdf') ||
        buf.subarray(0, 5).toString('latin1') === '%PDF-'
      ) {
        raw = parsePdfBuffer(buf, maxBytes, finalUrl);
      } else {
        const text = buf.toString('utf8');
        if (contentType.includes('application/json') || finalUrl.toLowerCase().endsWith('.json')) {
          raw = parseJsonTokensOrFigma(text, finalUrl);
        } else if (contentType.includes('text/css') || finalUrl.toLowerCase().endsWith('.css')) {
          raw = parseCssContent(text);
        } else if (
          contentType.includes('image/svg+xml') ||
          finalUrl.toLowerCase().endsWith('.svg')
        ) {
          raw = parseSvgContent(text);
        } else if (contentType.includes('text/html') || /<html|<head|<body|<h1/i.test(text)) {
          raw = parseHtmlContent(text);
        } else {
          raw = parsePlainTextContent(text, finalUrl);
        }
      }

      return {
        reference: parsedRef,
        status: 'ingested',
        sourceKind: 'http-url',
        resolvedLocation: finalUrl,
        httpStatus: response.status,
        contentType,
        byteLength: buf.byteLength,
        extractedSignals: applyAspectScope(raw, parsedRef),
        warnings,
      };
    } catch (err) {
      if (err instanceof ReferenceSsrfError || err instanceof ReferenceSizeLimitError) {
        throw err;
      }
      const message = sanitizeErrorMessage(err);
      return {
        reference: parsedRef,
        status: 'error',
        sourceKind: 'http-url',
        resolvedLocation: source,
        extractedSignals: applyAspectScope(emptyRawData('metadata'), parsedRef),
        warnings,
        error: `Failed to fetch HTTP reference "${source}": ${message}`,
      };
    }
  }

  // 2. Local file ingestion (bounded by baseDir)
  if (looksLikeLocalFilePath(source, parsedRef)) {
    const resolvedPath = resolveBoundedLocalPath(source, options.baseDir);
    if (
      options.allowSecretFiles !== true &&
      (isRestrictedSecretFilePath(source) || isRestrictedSecretFilePath(resolvedPath))
    ) {
      throw new ReferenceSecretFileError(source);
    }
    if (!existsSync(resolvedPath)) {
      return {
        reference: parsedRef,
        status: 'error',
        sourceKind: 'local-file',
        resolvedLocation: resolvedPath,
        extractedSignals: applyAspectScope(emptyRawData('metadata'), parsedRef),
        warnings,
        error: `Local reference file not found: "${source}".`,
      };
    }
    const stat = statSync(resolvedPath);
    if (!stat.isFile()) {
      return {
        reference: parsedRef,
        status: 'error',
        sourceKind: 'local-file',
        resolvedLocation: resolvedPath,
        extractedSignals: applyAspectScope(emptyRawData('metadata'), parsedRef),
        warnings,
        error: `Local reference path is not a file: "${source}".`,
      };
    }

    const maxBytes = options.maxBytes ?? DEFAULT_MAX_HTTP_RESPONSE_BYTES;
    const limit =
      Number.isFinite(maxBytes) && maxBytes > 0
        ? Math.floor(maxBytes)
        : DEFAULT_MAX_HTTP_RESPONSE_BYTES;
    if (stat.size > limit) {
      throw new ReferenceSizeLimitError(resolvedPath, limit, stat.size);
    }

    const buf = readFileSync(resolvedPath);
    const raw = parseLocalBuffer(resolvedPath, buf, limit);
    return {
      reference: parsedRef,
      status: 'ingested',
      sourceKind: 'local-file',
      resolvedLocation: resolvedPath,
      byteLength: buf.byteLength,
      extractedSignals: applyAspectScope(raw, parsedRef),
      warnings,
    };
  }

  // 3. Natural-language / non-file metadata reference
  const raw = parsePlainTextContent(`${source} ${parsedRef.notes ?? ''}`.trim());
  raw.sourceFormat = 'metadata';
  return {
    reference: parsedRef,
    status: 'metadata-only',
    sourceKind: 'metadata',
    extractedSignals: applyAspectScope(raw, parsedRef),
    warnings: ['Reference treated as metadata/natural-language description (no file or HTTP URL).'],
  };
}

export async function ingestReferences(
  refs: ReadonlyArray<string | RawReferenceInput>,
  options: IngestReferenceOptions = {},
): Promise<IngestedReferenceResult[]> {
  const results: IngestedReferenceResult[] = [];
  for (const ref of refs) {
    results.push(await ingestReference(ref, options));
  }
  return results;
}

// ============================================================================
// Q14: Pluggable HTTP Web Research Connector
// ============================================================================

export interface HttpWebFetcherOptions {
  endpointUrl: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  allowPrivateNetwork?: boolean;
  fetchImpl?: typeof fetch;
}

export function createHttpWebFetcher(options: HttpWebFetcherOptions): DomainWebFetcher {
  const endpointUrl = options.endpointUrl?.trim();
  if (!endpointUrl || !/^https?:\/\//i.test(endpointUrl)) {
    throw new Error(`Invalid endpointUrl for createHttpWebFetcher: "${options.endpointUrl}"`);
  }

  return async (query: string): Promise<DomainWebFetcherResult> => {
    const timeoutMs = options.timeoutMs ?? 10_000;
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_HTTP_RESPONSE_BYTES;
    const url = new URL(endpointUrl);
    url.searchParams.set('q', query);

    const { response, finalUrl } = await fetchWithSafeRedirects(
      url.toString(),
      {
        method: 'GET',
        headers: {
          Accept: 'application/json, text/html;q=0.9, text/plain;q=0.5',
          ...(options.headers ?? {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      },
      {
        fetchImpl: options.fetchImpl,
        allowPrivateNetwork: options.allowPrivateNetwork,
      },
    );

    if (!response.ok) {
      throw new Error(`Web research endpoint returned HTTP ${response.status} for "${finalUrl}".`);
    }

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    const buf = await readResponseBufferWithLimit(response, finalUrl, maxBytes);
    const bodyText = buf.toString('utf8');

    if (contentType.includes('application/json') || /^\s*[{[]/.test(bodyText)) {
      try {
        const parsed = JSON.parse(bodyText) as DomainWebFetcherResult;
        return scrubSecretValueDeep(parsed);
      } catch {
        throw new Error(`Web research endpoint returned malformed JSON for "${finalUrl}".`);
      }
    }

    // Parse HTML response into structured DomainWebFetcherResult and scrub all secret-bearing text fields
    const htmlData = parseHtmlContent(bodyText);
    const safeTitle = htmlData.title ? scrubSecretText(htmlData.title) : undefined;
    const safeTextExcerpts = htmlData.textExcerpts.map((ex) => scrubSecretText(ex));
    const safeHeadings = htmlData.headings.map((h) => scrubSecretText(h));
    const safeQuery = scrubSecretText(query);
    const findings: ExternalResearchFinding[] = [];
    const competitors: CompetitorInsight[] = [];
    const differentiators: string[] = [];

    if (safeTitle || safeTextExcerpts.length > 0) {
      findings.push({
        title: safeTitle ?? safeQuery,
        url: scrubSecretText(url.toString()),
        summary: safeTextExcerpts[0] ?? safeHeadings.join(' · ') ?? safeQuery,
        patterns: safeHeadings.slice(0, 6),
      });
    }

    for (const heading of safeHeadings.slice(0, 5)) {
      const compMatch = /^(?:competitor|benchmark|product)\s*:\s*(.+)$/i.exec(heading);
      if (compMatch?.[1]) {
        competitors.push({
          name: scrubSecretText(compMatch[1].trim()),
          market: 'en-US',
          designPatterns: safeHeadings.slice(0, 3),
          strengths: [safeTextExcerpts[0] ?? 'Observed in live web research HTML'],
          differentiationOpportunity: scrubSecretText(
            `Differentiate from ${compMatch[1].trim()} with domain-tuned UX clarity.`,
          ),
        });
      } else if (/differentiator|opportunity|gap/i.test(heading)) {
        differentiators.push(scrubSecretText(heading));
      }
    }

    return scrubSecretValueDeep({
      summary: safeTitle
        ? `${safeTitle}${safeTextExcerpts[0] ? ` — ${safeTextExcerpts[0]}` : ''}`
        : (safeTextExcerpts[0] ?? `HTML research retrieved from ${url.hostname}`),
      findings,
      competitors,
      differentiators,
    });
  };
}

// ============================================================================
// Q37: Pure-Node Raster PNG + Art-Directed SVG & HTTP Image Providers
// ============================================================================

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function hexToRgbTuple(
  hex: string | undefined,
  fallback: [number, number, number],
): [number, number, number] {
  if (!hex) return fallback;
  const normalized = normalizeHex(hex);
  const m = /^#([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})/i.exec(normalized);
  if (!m) return fallback;
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}

function dimensionsForAspectRatio(aspectRatio: ImageGenerationRequest['aspectRatio']): {
  width: number;
  height: number;
} {
  switch (aspectRatio) {
    case '1:1':
      return { width: 128, height: 128 };
    case '16:9':
      return { width: 160, height: 90 };
    case '3:4':
      return { width: 120, height: 160 };
    case '4:3':
    default:
      return { width: 160, height: 120 };
  }
}

function encodeDeterministicPng(request: ImageGenerationRequest): {
  pngBuffer: Buffer;
  width: number;
  height: number;
  svgMarkup: string;
} {
  const { width, height } = dimensionsForAspectRatio(request.aspectRatio);
  const seedHash = createHash('sha256')
    .update(
      `${request.kind}|${request.subject}|${request.artDirectionPrompt}|${request.palette.join(',')}`,
    )
    .digest();

  const bgHex = request.palette[0] ?? '#F8FAFC';
  const primaryHex = request.palette[1] ?? '#1D4ED8';
  const accentHex = request.palette[2] ?? '#0EA5E9';
  const inkHex = request.palette[3] ?? '#0F172A';

  const bgRgb = hexToRgbTuple(bgHex, [248, 250, 252]);
  const primaryRgb = hexToRgbTuple(primaryHex, [29, 78, 216]);
  const accentRgb = hexToRgbTuple(accentHex, [14, 165, 233]);
  const inkRgb = hexToRgbTuple(inkHex, [15, 23, 42]);

  // Deterministic geometric layout derived from hash
  const cx = Math.round(width * (0.62 + (seedHash[0]! % 18) / 100));
  const cy = Math.round(height * (0.38 + (seedHash[1]! % 22) / 100));
  const radius = Math.round(Math.min(width, height) * (0.18 + (seedHash[2]! % 10) / 100));
  const cardX = Math.round(width * 0.1);
  const cardY = Math.round(height * 0.16);
  const cardW = Math.round(width * 0.48);
  const cardH = Math.round(height * 0.68);

  // Build RGB scanlines (filter byte 0 + width*3 bytes per row)
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0; // None filter
    for (let x = 0; x < width; x += 1) {
      let rgb: [number, number, number] = bgRgb;

      // Subtle border frame
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        rgb = inkRgb;
      } else if (x >= cardX && x < cardX + cardW && y >= cardY && y < cardY + cardH) {
        // Card surface + inner header bar
        if (y < cardY + Math.max(10, Math.round(cardH * 0.24))) {
          rgb = primaryRgb;
        } else if (
          y >= cardY + Math.round(cardH * 0.42) &&
          y <= cardY + Math.round(cardH * 0.5) &&
          x >= cardX + 8 &&
          x <= cardX + cardW - 12
        ) {
          rgb = inkRgb;
        } else if (
          y >= cardY + Math.round(cardH * 0.62) &&
          y <= cardY + Math.round(cardH * 0.68) &&
          x >= cardX + 8 &&
          x <= cardX + Math.round(cardW * 0.65)
        ) {
          rgb = accentRgb;
        } else {
          rgb = [
            Math.min(255, Math.round((bgRgb[0] + 255) / 2)),
            Math.min(255, Math.round((bgRgb[1] + 255) / 2)),
            Math.min(255, Math.round((bgRgb[2] + 255) / 2)),
          ];
        }
      }

      const dx = x - cx;
      const dy = y - cy;
      const distSq = dx * dx + dy * dy;
      if (distSq <= radius * radius) {
        rgb = distSq <= radius * 0.55 * (radius * 0.55) ? primaryRgb : accentRgb;
      }

      const px = rowOffset + 1 + x * 3;
      raw[px] = rgb[0];
      raw[px + 1] = rgb[1];
      raw[px + 2] = rgb[2];
    }
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: Truecolor RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = deflateSync(raw, { level: 6 });
  const pngBuffer = Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);

  const svgMarkup = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(request.subject)} (${escapeHtml(request.kind)})">`,
    `<title>${escapeHtml(request.subject)}</title>`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${escapeHtml(bgHex)}" stroke="${escapeHtml(inkHex)}" stroke-width="1"/>`,
    `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="8" fill="#FFFFFF" stroke="${escapeHtml(inkHex)}" stroke-opacity="0.18"/>`,
    `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${Math.max(10, Math.round(cardH * 0.24))}" rx="6" fill="${escapeHtml(primaryHex)}"/>`,
    `<rect x="${cardX + 8}" y="${cardY + Math.round(cardH * 0.42)}" width="${Math.max(16, cardW - 20)}" height="8" rx="3" fill="${escapeHtml(inkHex)}"/>`,
    `<rect x="${cardX + 8}" y="${cardY + Math.round(cardH * 0.62)}" width="${Math.max(12, Math.round(cardW * 0.55))}" height="6" rx="3" fill="${escapeHtml(accentHex)}"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${escapeHtml(accentHex)}" fill-opacity="0.32"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${Math.round(radius * 0.55)}" fill="${escapeHtml(primaryHex)}"/>`,
    `</svg>`,
  ].join('');

  return { pngBuffer, width, height, svgMarkup };
}

export interface RasterSvgImageGenerationResult extends ImageGenerationResult {
  svgMarkup?: string;
  width?: number;
  height?: number;
}

export class LocalRasterSvgImageProvider implements ImageGenerationProvider {
  readonly name = 'local-raster-svg-provider';

  async generate(request: ImageGenerationRequest): Promise<RasterSvgImageGenerationResult> {
    const { pngBuffer, width, height, svgMarkup } = encodeDeterministicPng(request);
    return {
      status: 'generated',
      mimeType: 'image/png',
      uriOrData: `data:image/png;base64,${pngBuffer.toString('base64')}`,
      appliedArtDirection: `${request.artDirectionPrompt} [deterministic-png ${width}x${height}; palette: ${request.palette.join(', ')}]`,
      svgMarkup,
      width,
      height,
    };
  }
}

export interface HttpImageGenerationProviderOptions {
  name?: string;
  endpointUrl: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  allowPrivateNetwork?: boolean;
  fetchImpl?: typeof fetch;
  fallbackProvider?: ImageGenerationProvider;
}

export class HttpImageGenerationProvider implements ImageGenerationProvider {
  readonly name: string;
  private readonly endpointUrl: string;
  private readonly headers: Record<string, string>;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
  private readonly allowPrivateNetwork: boolean;
  private readonly fetchImpl?: typeof fetch;
  private readonly fallbackProvider?: ImageGenerationProvider;

  constructor(options: HttpImageGenerationProviderOptions) {
    if (!options.endpointUrl || !/^https?:\/\//i.test(options.endpointUrl.trim())) {
      throw new Error(
        `Invalid endpointUrl for HttpImageGenerationProvider: "${options.endpointUrl}"`,
      );
    }
    this.name = options.name?.trim() || 'http-image-generation-provider';
    this.endpointUrl = options.endpointUrl.trim();
    this.headers = { ...(options.headers ?? {}) };
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_HTTP_RESPONSE_BYTES;
    this.allowPrivateNetwork = options.allowPrivateNetwork === true;
    this.fetchImpl = options.fetchImpl;
    this.fallbackProvider = options.fallbackProvider;
  }

  async generate(request: ImageGenerationRequest): Promise<RasterSvgImageGenerationResult> {
    const resolved = await resolveAndAssertSafeHttpTarget(this.endpointUrl, {
      allowPrivateNetwork: this.allowPrivateNetwork,
    });
    const reqInit: RequestInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...this.headers,
      },
      body: JSON.stringify(request),
      redirect: 'error',
      signal: AbortSignal.timeout(this.timeoutMs),
    };
    try {
      const response = this.fetchImpl
        ? await this.fetchImpl(this.endpointUrl, reqInit)
        : await pinnedNodeHttpFetch(resolved.url, reqInit, resolved.pinnedAddress);

      if (!response.ok) {
        throw new Error(`HTTP image provider returned status ${response.status}`);
      }

      const buf = await readResponseBufferWithLimit(response, this.endpointUrl, this.maxBytes);
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(buf.toString('utf8')) as Record<string, unknown>;
      } catch {
        throw new Error('HTTP image provider returned malformed JSON payload.');
      }
      const mimeType = payload['mimeType'];
      const uriOrData = payload['uriOrData'];
      const appliedArtDirection = payload['appliedArtDirection'];
      const status = payload['status'];

      if (
        typeof mimeType !== 'string' ||
        mimeType.trim().length === 0 ||
        typeof uriOrData !== 'string' ||
        uriOrData.trim().length === 0 ||
        typeof appliedArtDirection !== 'string' ||
        appliedArtDirection.trim().length === 0
      ) {
        throw new Error(
          'HTTP image provider returned malformed JSON: expected non-empty strings "mimeType", "uriOrData", and "appliedArtDirection".',
        );
      }

      return {
        status: status === 'deferred-to-svg-fallback' ? 'deferred-to-svg-fallback' : 'generated',
        mimeType: mimeType.trim(),
        uriOrData: uriOrData.trim(),
        appliedArtDirection: appliedArtDirection.trim(),
        ...(typeof payload['svgMarkup'] === 'string' ? { svgMarkup: payload['svgMarkup'] } : {}),
      };
    } catch (err) {
      if (this.fallbackProvider) {
        const fallback = await this.fallbackProvider.generate(request);
        const reason = err instanceof Error ? err.message : String(err);
        return {
          ...fallback,
          status: 'deferred-to-svg-fallback',
          appliedArtDirection: `${fallback.appliedArtDirection} (fallback after HTTP provider error: ${reason})`,
        };
      }
      throw err instanceof Error ? err : new Error(String(err));
    }
  }
}

export interface ImageProviderRegistry {
  register(provider: ImageGenerationProvider): void;
  get(name: string): ImageGenerationProvider | undefined;
  list(): string[];
  getDefault(): ImageGenerationProvider;
  generate(
    request: ImageGenerationRequest,
    providerName?: string,
  ): Promise<{ provider: string; result: RasterSvgImageGenerationResult }>;
}

export interface CreateImageProviderRegistryOptions {
  httpEndpointUrl?: string;
  httpHeaders?: Record<string, string>;
  httpTimeoutMs?: number;
  httpMaxBytes?: number;
  allowPrivateNetwork?: boolean;
  httpFallbackToLocal?: boolean;
  defaultProvider?: string;
}

export function createImageProviderRegistry(
  options: CreateImageProviderRegistryOptions = {},
): ImageProviderRegistry {
  const providers = new Map<string, ImageGenerationProvider>();
  const localProvider = new LocalRasterSvgImageProvider();
  providers.set(localProvider.name, localProvider);

  if (options.httpEndpointUrl) {
    const httpProvider = new HttpImageGenerationProvider({
      endpointUrl: options.httpEndpointUrl,
      headers: options.httpHeaders,
      timeoutMs: options.httpTimeoutMs,
      maxBytes: options.httpMaxBytes,
      allowPrivateNetwork: options.allowPrivateNetwork,
      fallbackProvider: options.httpFallbackToLocal ? localProvider : undefined,
    });
    providers.set(httpProvider.name, httpProvider);
  }

  let defaultName =
    options.defaultProvider && providers.has(options.defaultProvider)
      ? options.defaultProvider
      : options.httpEndpointUrl
        ? 'http-image-generation-provider'
        : localProvider.name;

  return {
    register(provider: ImageGenerationProvider): void {
      providers.set(provider.name, provider);
    },
    get(name: string): ImageGenerationProvider | undefined {
      return providers.get(name);
    },
    list(): string[] {
      return [...providers.keys()];
    },
    getDefault(): ImageGenerationProvider {
      return providers.get(defaultName) ?? localProvider;
    },
    async generate(
      request: ImageGenerationRequest,
      providerName?: string,
    ): Promise<{ provider: string; result: RasterSvgImageGenerationResult }> {
      const target = providerName ? providers.get(providerName) : providers.get(defaultName);
      if (!target) {
        throw new Error(
          `Image provider "${providerName ?? defaultName}" not registered. Available: ${[...providers.keys()].join(', ')}`,
        );
      }
      const result = (await target.generate(request)) as RasterSvgImageGenerationResult;
      return { provider: target.name, result };
    },
  };
}

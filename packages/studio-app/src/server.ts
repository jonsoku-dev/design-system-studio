import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { URL } from 'node:url';
import type { ChannelChangeInput } from '@dss/core-graph';
import { PrivacyIsolationError } from '@dss/benchmark-pipeline';
import {
  ReferencePathTraversalError,
  ReferenceSizeLimitError,
  ReferenceSsrfError,
} from '@dss/design-intelligence';
import { ExtensionConflictError, PermissionDeniedError } from '@dss/integrations';
import {
  ExternalProjectNotOptedInError,
  InvalidApprovalTransitionError,
  ScopeIsolationError,
  ScopePermissionDeniedError,
  SeparationOfPowersError,
  TELEMETRY_SIGNAL_TYPES,
  isTelemetrySignalType,
  type CohortMetricsSnapshot,
} from '@dss/self-improvement';
import { StudioStateStore } from './state-store.js';
import type {
  AiAuditRequestInput,
  ExternalOptInUpdateInput,
  FigmaResolveRequestInput,
  FigmaSyncRequestInput,
  GenerateDirectionsInput,
  GenerateFeedbackInput,
  GenerateRemixInput,
  GenerateSystemInput,
  RegisterBenchmarkInput,
  RegisterExtensionInput,
  SelfImprovementDecideInput,
  SsotEditInput,
  StudioServerHandle,
  StudioServerOptions,
  StudioSseEvent,
} from './types.js';
import { renderStudioHtml } from './ui-html.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024;

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendHtml(
  res: ServerResponse,
  statusCode: number,
  html: string,
  extraHeaders?: Record<string, string>,
): void {
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(html),
    ...(extraHeaders ?? {}),
  });
  res.end(html);
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (name) out[name] = val;
  }
  return out;
}

function safeTokenEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

async function readJsonBody<T extends Record<string, unknown>>(
  req: IncomingMessage,
): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new HttpBoundaryError(413, 'Request payload exceeds 2MB limit.');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {} as T;
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new HttpBoundaryError(400, 'Request JSON body must be an object.');
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof HttpBoundaryError) throw err;
    throw new HttpBoundaryError(400, 'Malformed JSON request body.');
  }
}

class HttpBoundaryError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'HttpBoundaryError';
    this.statusCode = statusCode;
  }
}

function sendMappedError(res: ServerResponse, err: unknown): void {
  if (err instanceof HttpBoundaryError) {
    sendJson(res, err.statusCode, { error: err.message });
    return;
  }
  if (err instanceof PermissionDeniedError) {
    sendJson(res, 403, {
      error: err.message,
      code: err.code,
      operation: err.operation,
      fileKey: err.fileKey,
    });
    return;
  }
  if (err instanceof PrivacyIsolationError) {
    sendJson(res, 403, {
      error: err.message,
      code: err.code,
      violations: err.violations,
    });
    return;
  }
  if (err instanceof ReferencePathTraversalError) {
    sendJson(res, 403, {
      error: err.message,
      code: 'PATH_TRAVERSAL_REJECTED',
      attemptedSource: err.attemptedSource,
    });
    return;
  }
  if (err instanceof ReferenceSsrfError) {
    sendJson(res, 403, {
      error: err.message,
      code: err.code,
      attemptedUrl: err.attemptedUrl,
    });
    return;
  }
  if (err instanceof ReferenceSizeLimitError) {
    sendJson(res, 413, {
      error: err.message,
      code: err.code,
      maxBytes: err.maxBytes,
      receivedBytes: err.receivedBytes,
    });
    return;
  }
  if (err instanceof ExtensionConflictError) {
    sendJson(res, 409, {
      error: err.message,
      extensionKind: err.extensionKind,
      extensionId: err.extensionId,
    });
    return;
  }
  if (err instanceof InvalidApprovalTransitionError) {
    sendJson(res, 409, {
      error: err.message,
      from: err.from,
      to: err.to,
    });
    return;
  }
  if (err instanceof SeparationOfPowersError) {
    sendJson(res, 403, {
      error: err.message,
      code: err.code,
      name: err.name,
    });
    return;
  }
  if (
    err instanceof ExternalProjectNotOptedInError ||
    err instanceof ScopePermissionDeniedError ||
    err instanceof ScopeIsolationError
  ) {
    sendJson(res, 403, { error: err.message, name: err.name });
    return;
  }
  if (
    err instanceof Error &&
    (err as Error & { code?: string }).code === 'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED'
  ) {
    sendJson(res, 403, {
      error: err.message,
      code: 'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED',
    });
    return;
  }
  if (
    err instanceof Error &&
    (err as Error & { code?: string }).code === 'NPM_BUNDLE_SYMLINK_REJECTED'
  ) {
    sendJson(res, 403, {
      error: err.message,
      code: 'NPM_BUNDLE_SYMLINK_REJECTED',
    });
    return;
  }

  const message = err instanceof Error ? err.message : String(err);
  const status = /not found/i.test(message) ? 404 : 400;
  sendJson(res, status, { error: message });
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export async function startStudioServer(
  options: StudioServerOptions & { allowNonLoopback?: boolean },
): Promise<StudioServerHandle> {
  const host = options.host ?? '127.0.0.1';
  const formattedHost =
    host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const listenHost =
    host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  const normalizedRequestedHost = host.trim().toLowerCase();
  if (!options.allowNonLoopback && !LOOPBACK_HOSTS.has(normalizedRequestedHost)) {
    throw new Error(
      `Refusing to bind Studio server to non-loopback host "${host}". Studio only listens on loopback (127.0.0.1, localhost, ::1) unless allowNonLoopback: true is explicitly passed.`,
    );
  }
  const requestedPort = options.port ?? 0;

  const store = new StudioStateStore({
    workspaceRoot: options.workspaceRoot,
    projectDir: options.projectDir,
    stateDir: options.stateDir,
    knowledgeDir: options.knowledgeDir,
    allowPrivateNetwork: options.allowPrivateNetwork,
    npmCommandRunner: options.npmCommandRunner,
  });

  // L8 + M12: Per-session HttpOnly cookie secret + HTML meta header nonce delivered ONLY on GET /,
  // plus out-of-band operatorSecret that is NEVER embedded in HTML, NEVER exposed via /api/state or SSE,
  // and NEVER returned by MCP dss_studio_start.
  const sessionCookieSecret = randomBytes(24).toString('hex');
  const sessionHeaderNonce = randomBytes(24).toString('hex');
  const operatorSecret =
    (typeof options.operatorSecret === 'string' && options.operatorSecret.trim()) ||
    (typeof process.env['DSS_STUDIO_OPERATOR_SECRET'] === 'string' &&
      process.env['DSS_STUDIO_OPERATOR_SECRET'].trim()) ||
    randomBytes(24).toString('hex');

  const PRIVILEGED_OPERATOR_ENDPOINTS = new Set([
    '/api/approvals/issue-token',
    '/api/npm/issue-publish-token',
    '/api/integrations/figma/permissions',
    '/api/figma/permissions',
    '/api/self-improvement/external-opt-in',
  ]);
  const SENSITIVE_STUDIO_ENDPOINTS = new Set([
    '/api/approvals/issue-token',
    '/api/self-improvement/decide',
    '/api/npm/prepare',
    '/api/npm/issue-publish-token',
    '/api/npm/publish',
    '/api/integrations/figma/permissions',
    '/api/figma/permissions',
    '/api/self-improvement/external-opt-in',
  ]);

  const allowedHosts = new Set<string>();
  const allowedOrigins = new Set<string>();
  const registerAllowedLoopbackPort = (port: number): void => {
    allowedHosts.clear();
    allowedOrigins.clear();
    const candidates = new Set<string>([
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      `[::1]:${port}`,
    ]);
    const normalizedHost = host.trim().toLowerCase();
    if (normalizedHost) {
      const hostWithBrackets =
        normalizedHost.includes(':') && !normalizedHost.startsWith('[')
          ? `[${normalizedHost}]`
          : normalizedHost;
      candidates.add(`${hostWithBrackets}:${port}`);
    }
    for (const candidate of candidates) {
      allowedHosts.add(candidate);
      allowedOrigins.add(`http://${candidate}`);
    }
  };

  const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

  const assertStudioSessionAuth = (
    req: IncomingMessage,
    pathname: string,
  ): void => {
    const rawSessionHeader = req.headers['x-dss-studio-session'];
    const headerVal = Array.isArray(rawSessionHeader)
      ? (rawSessionHeader[0] ?? '').trim()
      : (rawSessionHeader ?? '').trim();
    const cookies = parseCookies(req.headers.cookie);
    const cookieVal = (cookies['dss_studio_session'] ?? '').trim();

    const hasValidHeader = safeTokenEquals(headerVal, sessionHeaderNonce);
    const hasValidCookie = safeTokenEquals(cookieVal, sessionCookieSecret);

    if (!hasValidHeader || !hasValidCookie) {
      throw new HttpBoundaryError(
        403,
        `Forbidden: "${pathname}" requires a valid dss_studio_session cookie and X-DSS-Studio-Session nonce.`,
      );
    }
  };

  const assertPrivilegedOperatorAuth = (
    req: IncomingMessage,
    pathname: string,
    hasValidSameOrigin: boolean,
  ): void => {
    const rawSessionHeader = req.headers['x-dss-studio-session'];
    const headerVal = Array.isArray(rawSessionHeader)
      ? (rawSessionHeader[0] ?? '').trim()
      : (rawSessionHeader ?? '').trim();
    const cookies = parseCookies(req.headers.cookie);
    const cookieVal = (cookies['dss_studio_session'] ?? '').trim();
    const rawOperatorHeader = req.headers['x-dss-operator-secret'];
    const operatorVal = Array.isArray(rawOperatorHeader)
      ? (rawOperatorHeader[0] ?? '').trim()
      : (rawOperatorHeader ?? '').trim();

    const hasValidHeader = safeTokenEquals(headerVal, sessionHeaderNonce);
    const hasValidCookie = safeTokenEquals(cookieVal, sessionCookieSecret);
    const hasValidOperatorSecret = safeTokenEquals(operatorVal, operatorSecret);

    if (!hasValidSameOrigin || !hasValidHeader || !hasValidCookie || !hasValidOperatorSecret) {
      throw new HttpBoundaryError(
        403,
        `Forbidden: "${pathname}" requires a loopback Origin/Referer, valid dss_studio_session cookie, X-DSS-Studio-Session nonce, and out-of-band X-DSS-Operator-Secret header.`,
      );
    }
  };

  const validateRequestBoundary = (
    req: IncomingMessage,
    method: string,
    pathname: string,
  ): { hasValidSameOrigin: boolean } => {
    const rawHost = req.headers.host;
    if (typeof rawHost !== 'string' || !allowedHosts.has(rawHost.trim().toLowerCase())) {
      throw new HttpBoundaryError(
        403,
        `Forbidden Host header "${String(rawHost ?? '')}"; Studio only accepts bound loopback requests.`,
      );
    }

    const rawOrigin = req.headers.origin;
    let hasValidSameOrigin = false;
    if (rawOrigin !== undefined) {
      const originVal = Array.isArray(rawOrigin) ? rawOrigin[0] ?? '' : rawOrigin;
      if (!allowedOrigins.has(originVal.trim().toLowerCase())) {
        throw new HttpBoundaryError(
          403,
          `Forbidden cross-origin Origin header "${originVal}".`,
        );
      }
      hasValidSameOrigin = true;
    } else if (STATE_CHANGING_METHODS.has(method)) {
      const rawReferer = req.headers.referer;
      if (rawReferer !== undefined) {
        const refererVal = Array.isArray(rawReferer) ? rawReferer[0] ?? '' : rawReferer;
        let refererOrigin = '';
        try {
          refererOrigin = new URL(refererVal).origin.toLowerCase();
        } catch {
          throw new HttpBoundaryError(403, 'Forbidden malformed Referer header.');
        }
        if (!allowedOrigins.has(refererOrigin)) {
          throw new HttpBoundaryError(
            403,
            `Forbidden cross-origin Referer header "${refererOrigin}".`,
          );
        }
        hasValidSameOrigin = true;
      }
    }

    // L8 + H7 + M8 + M12: Privileged human-gate endpoints strictly require loopback Origin/Referer,
    // HttpOnly dss_studio_session cookie, X-DSS-Studio-Session nonce, AND out-of-band X-DSS-Operator-Secret.
    if (STATE_CHANGING_METHODS.has(method) && PRIVILEGED_OPERATOR_ENDPOINTS.has(pathname)) {
      assertPrivilegedOperatorAuth(req, pathname, hasValidSameOrigin);
    } else if (STATE_CHANGING_METHODS.has(method) && SENSITIVE_STUDIO_ENDPOINTS.has(pathname)) {
      if (pathname === '/api/npm/prepare') {
        // Carbon R6 D5: ALL /api/npm/prepare calls strictly require dss_studio_session cookie + X-DSS-Studio-Session nonce.
        assertStudioSessionAuth(req, pathname);
      } else {
        // H7: Other sensitive endpoints require either a validated same-origin Origin/Referer
        // header OR the per-session X-DSS-Studio-Session nonce.
        const rawSession = req.headers['x-dss-studio-session'];
        const sessionVal = Array.isArray(rawSession)
          ? (rawSession[0] ?? '').trim()
          : (rawSession ?? '').trim();
        const hasValidSession = safeTokenEquals(sessionVal, sessionHeaderNonce);
        if (!hasValidSameOrigin && !hasValidSession) {
          throw new HttpBoundaryError(
            403,
            `Forbidden: "${pathname}" requires a same-origin Origin/Referer header or valid X-DSS-Studio-Session token.`,
          );
        }
      }
    }

    if (STATE_CHANGING_METHODS.has(method) && pathname.startsWith('/api/')) {
      const rawContentType = req.headers['content-type'];
      const contentTypeVal = Array.isArray(rawContentType)
        ? (rawContentType[0] ?? '')
        : (rawContentType ?? '');
      const mediaType = contentTypeVal.split(';')[0]!.trim().toLowerCase();
      if (mediaType !== 'application/json') {
        throw new HttpBoundaryError(
          415,
          `Unsupported Media Type "${contentTypeVal || '(missing)'}": POST/mutating /api/* endpoints require Content-Type: application/json.`,
        );
      }
    }

    return { hasValidSameOrigin };
  };

  const htmlPage = renderStudioHtml({ sessionToken: sessionHeaderNonce });
  const sseClients = new Set<ServerResponse>();

  const unsubscribe = store.subscribe((event: StudioSseEvent) => {
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  });

  const keepaliveTimer = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': keepalive\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 25000);
  keepaliveTimer.unref();

  const server: Server = createServer(async (req, res) => {
    try {
      const method = (req.method ?? 'GET').toUpperCase();
      const parsedUrl = new URL(req.url ?? '/', `http://${formattedHost}`);
      const pathname = parsedUrl.pathname;

      const boundary = validateRequestBoundary(req, method, pathname);

      // 1. UI Shell (L8: Set HttpOnly SameSite=Strict session cookie + meta nonce ONLY here)
      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        sendHtml(res, 200, htmlPage, {
          'Set-Cookie': `dss_studio_session=${sessionCookieSecret}; HttpOnly; SameSite=Strict; Path=/`,
        });
        return;
      }

      // 2. Live SSE Stream
      if (method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders?.();
        sseClients.add(res);

        const hello: StudioSseEvent = {
          type: 'connected',
          timestamp: new Date().toISOString(),
          payload: store.getStateSummary(),
        };
        res.write(`data: ${JSON.stringify(hello)}\n\n`);

        req.on('close', () => {
          sseClients.delete(res);
        });
        return;
      }

      // 3. Bootstrap State (L8: NEVER expose session secrets in /api/state)
      if (method === 'GET' && pathname === '/api/state') {
        store.reloadFromDiskIfChanged();
        sendJson(res, 200, store.getBootstrapState());
        return;
      }

      // 4. Generation & Direction Workflows
      if (method === 'POST' && pathname === '/api/generate/directions') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (typeof body['prompt'] !== 'string' || !body['prompt'].trim()) {
          throw new HttpBoundaryError(400, 'Field "prompt" must be a non-empty string.');
        }
        const result = store.generateDirections(body as unknown as GenerateDirectionsInput);
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/generate/remix') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const selection = (body['selection'] ?? body) as GenerateRemixInput['selection'];
        if (!selection || typeof selection.atmosphereFrom !== 'string') {
          throw new HttpBoundaryError(
            400,
            'Remix requires "selection.atmosphereFrom" candidate id.',
          );
        }
        const result = store.remix({ selection });
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/generate/feedback') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (typeof body['feedback'] !== 'string' || !body['feedback'].trim()) {
          throw new HttpBoundaryError(400, 'Field "feedback" must be a non-empty string.');
        }
        const result = store.applyEmotionalFeedback(body as unknown as GenerateFeedbackInput);
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/generate/system') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.generateSystem(body as unknown as GenerateSystemInput);
        sendJson(res, 200, result);
        return;
      }

      // 5. Direct SSOT Edit & Undo
      if (method === 'POST' && pathname === '/api/ssot/edit') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.editSsot(body as unknown as SsotEditInput);
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/ssot/undo') {
        const result = store.undoSsot();
        sendJson(res, 200, result);
        return;
      }

      // 6. Graph SSOT Explorer & NL Query
      if (method === 'POST' && pathname === '/api/graph/query') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.queryGraph({
          query: typeof body['query'] === 'string' ? body['query'] : undefined,
          status:
            body['status'] === 'all' ||
            body['status'] === 'verified' ||
            body['status'] === 'stale' ||
            body['status'] === 'failed' ||
            body['status'] === 'unknown'
              ? body['status']
              : undefined,
        });
        sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname.startsWith('/api/graph/node/')) {
        const encodedUrn = pathname.slice('/api/graph/node/'.length);
        const urn = decodeURIComponent(encodedUrn);
        const details = store.getGraphNode(urn);
        if (!details) {
          sendJson(res, 404, { error: `Graph node not found: ${urn}` });
          return;
        }
        sendJson(res, 200, details);
        return;
      }

      // 7. Benchmarks & Knowledge Catalog
      if (method === 'GET' && pathname === '/api/benchmarks') {
        sendJson(res, 200, store.getBenchmarks());
        return;
      }

      if (method === 'POST' && pathname === '/api/benchmarks/register') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.registerBenchmark(body as unknown as RegisterBenchmarkInput);
        sendJson(res, 200, result);
        return;
      }

      // 8. Integrations (Figma Flow, Extensions, AI Consumer Audit)
      if (
        method === 'POST' &&
        (pathname === '/api/integrations/figma/permissions' ||
          pathname === '/api/figma/permissions')
      ) {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const policy = store.updateFigmaPermissions(body);
        sendJson(res, 200, { policy });
        return;
      }

      if (method === 'POST' && pathname === '/api/integrations/figma/sync') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.syncFigma(body as unknown as FigmaSyncRequestInput);
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/integrations/figma/resolve') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (typeof body['conflictId'] !== 'string' || !body['conflictId'].trim()) {
          throw new HttpBoundaryError(400, 'Field "conflictId" is required.');
        }
        const result = store.resolveFigmaConflict(body as unknown as FigmaResolveRequestInput);
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/integrations/extensions/register') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.registerExtension(body as unknown as RegisterExtensionInput);
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/integrations/audit') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.runAiAudit(body as unknown as AiAuditRequestInput);
        sendJson(res, 200, result);
        return;
      }

      // 9. Self-Improvement Loop, Approvals & Q67 External Opt-In
      if (method === 'POST' && pathname === '/api/telemetry') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const rawEvents = Array.isArray(body['events'])
          ? body['events']
          : body['event'] && typeof body['event'] === 'object'
            ? [body['event']]
            : typeof body['signalType'] === 'string' && typeof body['summary'] === 'string'
              ? [body]
              : null;
        if (!rawEvents || rawEvents.length === 0) {
          throw new HttpBoundaryError(
            400,
            'POST /api/telemetry requires "events" (non-empty array) or a telemetry event with "signalType" and "summary".',
          );
        }
        for (const item of rawEvents) {
          if (!item || typeof item !== 'object') {
            throw new HttpBoundaryError(400, 'Each telemetry event must be an object.');
          }
          const ev = item as Record<string, unknown>;
          if (!isTelemetrySignalType(ev['signalType'])) {
            throw new HttpBoundaryError(
              400,
              `Invalid telemetry signalType "${String(ev['signalType'] ?? '')}". Allowed values: ${TELEMETRY_SIGNAL_TYPES.join(', ')}.`,
            );
          }
          if (typeof ev['summary'] !== 'string' || !ev['summary'].trim()) {
            throw new HttpBoundaryError(
              400,
              'Each telemetry event requires a non-empty string "summary".',
            );
          }
        }
        const result = store.recordTelemetry(
          rawEvents as Parameters<StudioStateStore['recordTelemetry']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/self-improvement/scan') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.runSelfImprovementScan(
          body as Parameters<StudioStateStore['runSelfImprovementScan']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/approvals/issue-token') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (typeof body['reportId'] !== 'string' || !body['reportId'].trim()) {
          throw new HttpBoundaryError(400, 'Field "reportId" must be a non-empty string.');
        }
        if (typeof body['issuedTo'] !== 'string' || !body['issuedTo'].trim()) {
          throw new HttpBoundaryError(400, 'Field "issuedTo" must be a non-empty string.');
        }
        const ttlMs = typeof body['ttlMs'] === 'number' ? body['ttlMs'] : undefined;
        const issued = store.issueHumanApprovalToken({
          reportId: body['reportId'].trim(),
          issuedTo: body['issuedTo'].trim(),
          ttlMs,
        });
        sendJson(res, 200, issued);
        return;
      }

      if (method === 'POST' && pathname === '/api/self-improvement/decide') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (typeof body['reportId'] !== 'string' || typeof body['nextStatus'] !== 'string') {
          throw new HttpBoundaryError(400, 'Fields "reportId" and "nextStatus" are required.');
        }
        assertPrivilegedOperatorAuth(req, pathname, boundary.hasValidSameOrigin);
        const result = store.decideApprovalReport(
          body as unknown as SelfImprovementDecideInput & { humanApprovalToken?: string },
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/metrics') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const snapshot = (body['snapshot'] ?? body) as unknown as CohortMetricsSnapshot;
        if (
          !snapshot ||
          typeof snapshot.version !== 'string' ||
          typeof snapshot.taskSetId !== 'string' ||
          !snapshot.metrics
        ) {
          throw new HttpBoundaryError(
            400,
            'POST /api/metrics requires a CohortMetricsSnapshot with version, taskSetId, and metrics.',
          );
        }
        const result = store.recordCohortSnapshot(snapshot);
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/self-improvement/external-opt-in') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (typeof body['enabled'] !== 'boolean') {
          throw new HttpBoundaryError(400, 'Field "enabled" (boolean) is required.');
        }
        const externalOptIn = store.updateExternalOptIn(
          body as unknown as ExternalOptInUpdateInput,
        );
        sendJson(res, 200, { externalOptIn });
        return;
      }

      // 10. Q13 Reference Ingestion, Q14 Domain Research, Q37 Raster/SVG Asset Generation
      if (method === 'POST' && pathname === '/api/references/ingest') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (!Array.isArray(body['references']) || body['references'].length === 0) {
          throw new HttpBoundaryError(400, 'Field "references" must be a non-empty array.');
        }
        const offline = typeof body['offline'] === 'boolean' ? body['offline'] : true;
        const result = await store.ingestReferencesForStudio({
          ...(body as Parameters<StudioStateStore['ingestReferencesForStudio']>[0]),
          offline,
        });
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/research/domain') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = await store.researchDomainForStudio(
          body as Parameters<StudioStateStore['researchDomainForStudio']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/assets/generate') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (typeof body['subject'] !== 'string' || !body['subject'].trim()) {
          throw new HttpBoundaryError(400, 'Field "subject" must be a non-empty string.');
        }
        const result = await store.generateAssetForStudio(
          body as Parameters<StudioStateStore['generateAssetForStudio']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      // 11. Q53 In-Process Live Change Watcher (no global OS service)
      if (method === 'GET' && pathname === '/api/watch/status') {
        sendJson(res, 200, store.getWatchStatus());
        return;
      }

      if (method === 'POST' && pathname === '/api/watch/scan') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const channelChange =
          body['channelChange'] && typeof body['channelChange'] === 'object'
            ? (body['channelChange'] as ChannelChangeInput)
            : undefined;
        const result = store.scanWatchChanges(channelChange ? { channelChange } : undefined);
        sendJson(res, 200, result);
        return;
      }

      // 12. Anti-Slop 67-Check Audit, DESIGN.md, Ecosystem Triage & Opt-In npm Publish
      if (method === 'POST' && pathname === '/api/anti-slop/audit') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.runAntiSlopAudit(
          body as Parameters<StudioStateStore['runAntiSlopAudit']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/anti-slop/fix') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.runAntiSlopFix(
          body as Parameters<StudioStateStore['runAntiSlopFix']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/design-md') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.handleDesignMd(
          body as Parameters<StudioStateStore['handleDesignMd']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/triage/ecosystem') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.runEcosystemTriage(
          body as Parameters<StudioStateStore['runEcosystemTriage']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/npm/prepare') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (body['allowPublicPrivateOverride'] === true) {
          assertPrivilegedOperatorAuth(req, pathname, boundary.hasValidSameOrigin);
        }
        const result = store.prepareNpmPackageForStudio(
          body as Parameters<StudioStateStore['prepareNpmPackageForStudio']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/npm/dry-run') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const result = store.dryRunNpmPublishForStudio(
          body as Parameters<StudioStateStore['dryRunNpmPublishForStudio']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      if (method === 'POST' && pathname === '/api/npm/issue-publish-token') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        if (typeof body['issuedTo'] !== 'string' || !body['issuedTo'].trim()) {
          throw new HttpBoundaryError(400, 'Field "issuedTo" must be a non-empty string.');
        }
        const issued = store.issueHumanPublishToken({
          bundleDir: typeof body['bundleDir'] === 'string' ? body['bundleDir'] : undefined,
          packageName: typeof body['packageName'] === 'string' ? body['packageName'] : undefined,
          version: typeof body['version'] === 'string' ? body['version'] : undefined,
          access:
            body['access'] === 'public' || body['access'] === 'restricted'
              ? body['access']
              : undefined,
          registry: typeof body['registry'] === 'string' ? body['registry'] : undefined,
          visibility:
            body['visibility'] === 'public' ||
            body['visibility'] === 'personal' ||
            body['visibility'] === 'private'
              ? body['visibility']
              : undefined,
          allowPublicPrivateOverride:
            typeof body['allowPublicPrivateOverride'] === 'boolean'
              ? body['allowPublicPrivateOverride']
              : undefined,
          issuedTo: body['issuedTo'].trim(),
          ttlMs: typeof body['ttlMs'] === 'number' ? body['ttlMs'] : undefined,
        });
        sendJson(res, 200, issued);
        return;
      }

      if (method === 'POST' && pathname === '/api/npm/publish') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const isDryRun = body['dryRun'] === undefined ? true : body['dryRun'] === true;
        if (!isDryRun) {
          assertPrivilegedOperatorAuth(req, pathname, boundary.hasValidSameOrigin);
        }
        const result = store.publishNpmPackageForStudio(
          body as Parameters<StudioStateStore['publishNpmPackageForStudio']>[0],
        );
        sendJson(res, 200, result);
        return;
      }

      sendJson(res, 404, { error: `Route not found: ${method} ${pathname}` });
    } catch (err) {
      sendMappedError(res, err);
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, listenHost, () => {
      server.off('error', reject);
      const boundAddr = server.address() as AddressInfo;
      registerAllowedLoopbackPort(boundAddr.port);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const boundPort = addr.port;
  const url = `http://${formattedHost}:${boundPort}`;
  let closed = false;

  return {
    url,
    port: boundPort,
    host,
    sessionToken: sessionHeaderNonce,
    operatorSecret,
    getStateSummary: () => store.getStateSummary(),
    close: async () => {
      if (closed) return;
      closed = true;
      clearInterval(keepaliveTimer);
      unsubscribe();
      for (const client of sseClients) {
        try {
          client.end();
        } catch {
          // Ignore closing errors
        }
      }
      sseClients.clear();
      store.close();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    },
  };
}

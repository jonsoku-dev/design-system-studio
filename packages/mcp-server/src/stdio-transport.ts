import type { Readable, Writable } from 'node:stream';

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result?: unknown;
  error?: JsonRpcErrorObject;
}

export type FramingMode = 'ndjson' | 'content-length';

export type JsonRpcMessageHandler = (
  message: JsonRpcRequest,
) => Promise<JsonRpcResponse | null> | JsonRpcResponse | null;

export interface StdioTransportOptions {
  input?: Readable;
  output?: Writable;
  onError?: (err: Error) => void;
}

export const JSON_RPC_ERRORS = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export function makeErrorResponse(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

export function encodeFramedMessage(payload: JsonRpcResponse, mode: FramingMode): Buffer {
  const json = JSON.stringify(payload);
  if (mode === 'content-length') {
    const body = Buffer.from(json, 'utf8');
    const header = Buffer.from(`Content-Length: ${body.byteLength}\r\n\r\n`, 'utf8');
    return Buffer.concat([header, body]);
  }
  return Buffer.from(`${json}\n`, 'utf8');
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Dual-mode JSON-RPC 2.0 stdio transport supporting BOTH:
 * - Newline-delimited JSON-RPC (standard MCP CLI / Claude Code / Codex)
 * - Content-Length framed JSON-RPC (LSP-style framing)
 */
export class StdioJsonRpcTransport {
  private readonly input: Readable;
  private readonly output: Writable;
  private readonly onError?: (err: Error) => void;
  private buffer: Buffer = Buffer.alloc(0);
  private started = false;
  private closed = false;
  private handler: JsonRpcMessageHandler | null = null;
  private pendingChain: Promise<void> = Promise.resolve();

  private readonly handleDataBound: (chunk: Buffer | string) => void;
  private readonly handleEndBound: () => void;
  private readonly handleErrorBound: (err: Error) => void;

  constructor(options: StdioTransportOptions = {}) {
    this.input = options.input ?? process.stdin;
    this.output = options.output ?? process.stdout;
    this.onError = options.onError;

    this.handleDataBound = (chunk) => this.onData(chunk);
    this.handleEndBound = () => this.close();
    this.handleErrorBound = (err) => {
      this.onError?.(err);
    };
  }

  start(handler: JsonRpcMessageHandler): void {
    if (this.started) return;
    this.started = true;
    this.handler = handler;
    this.input.on('data', this.handleDataBound);
    this.input.on('end', this.handleEndBound);
    this.input.on('error', this.handleErrorBound);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.input.off('data', this.handleDataBound);
    this.input.off('end', this.handleEndBound);
    this.input.off('error', this.handleErrorBound);
  }

  send(response: JsonRpcResponse, mode: FramingMode = 'ndjson'): void {
    if (this.closed) return;
    const encoded = encodeFramedMessage(response, mode);
    this.output.write(encoded);
  }

  private onData(chunk: Buffer | string): void {
    const incoming = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    this.buffer = this.buffer.byteLength === 0 ? incoming : Buffer.concat([this.buffer, incoming]);
    this.drainBuffer();
  }

  private drainBuffer(): void {
    while (this.buffer.byteLength > 0) {
      // Skip leading CR/LF/whitespace between messages
      let leading = 0;
      while (
        leading < this.buffer.byteLength &&
        (this.buffer[leading] === 0x0d ||
          this.buffer[leading] === 0x0a ||
          this.buffer[leading] === 0x20 ||
          this.buffer[leading] === 0x09)
      ) {
        leading += 1;
      }
      if (leading > 0) {
        this.buffer = this.buffer.subarray(leading);
      }
      if (this.buffer.byteLength === 0) return;

      // Detect Content-Length header vs newline-delimited JSON
      const startsLikeHeader =
        this.buffer.byteLength >= 15 &&
        this.buffer.subarray(0, 15).toString('ascii').toLowerCase() === 'content-length:';
      const partialHeaderPrefix =
        this.buffer.byteLength < 15 &&
        'content-length:'.startsWith(this.buffer.toString('ascii').toLowerCase());

      if (partialHeaderPrefix) {
        // Wait for more bytes to know if this is Content-Length
        return;
      }

      if (startsLikeHeader) {
        const crlfSep = this.buffer.indexOf('\r\n\r\n');
        const lfSep = this.buffer.indexOf('\n\n');
        let headerEnd = -1;
        let sepLen = 0;
        if (crlfSep !== -1 && (lfSep === -1 || crlfSep < lfSep)) {
          headerEnd = crlfSep;
          sepLen = 4;
        } else if (lfSep !== -1) {
          headerEnd = lfSep;
          sepLen = 2;
        }
        if (headerEnd === -1) {
          // Incomplete header
          return;
        }

        const headerText = this.buffer.subarray(0, headerEnd).toString('ascii');
        const match = /content-length\s*:\s*(\d+)/i.exec(headerText);
        if (!match?.[1]) {
          this.buffer = this.buffer.subarray(headerEnd + sepLen);
          this.send(
            makeErrorResponse(null, JSON_RPC_ERRORS.PARSE_ERROR, 'Invalid Content-Length header.'),
            'content-length',
          );
          continue;
        }

        const contentLength = Number.parseInt(match[1], 10);
        const bodyStart = headerEnd + sepLen;
        const totalRequired = bodyStart + contentLength;
        if (this.buffer.byteLength < totalRequired) {
          // Wait for full message body
          return;
        }

        const rawBody = this.buffer.subarray(bodyStart, totalRequired).toString('utf8');
        this.buffer = this.buffer.subarray(totalRequired);
        this.enqueueRawMessage(rawBody, 'content-length');
      } else {
        // Newline-delimited JSON-RPC
        const nlIndex = this.buffer.indexOf(0x0a);
        if (nlIndex === -1) {
          // Wait for trailing newline
          return;
        }
        const rawLine = this.buffer.subarray(0, nlIndex).toString('utf8').trim();
        this.buffer = this.buffer.subarray(nlIndex + 1);
        if (!rawLine) continue;
        this.enqueueRawMessage(rawLine, 'ndjson');
      }
    }
  }

  private enqueueRawMessage(rawText: string, mode: FramingMode): void {
    this.pendingChain = this.pendingChain
      .then(async () => {
        await this.dispatchRawMessage(rawText, mode);
      })
      .catch((err) => {
        this.onError?.(err instanceof Error ? err : new Error(String(err)));
      });
  }

  private async dispatchRawMessage(rawText: string, mode: FramingMode): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      this.send(
        makeErrorResponse(null, JSON_RPC_ERRORS.PARSE_ERROR, 'Parse error: invalid JSON payload.'),
        mode,
      );
      return;
    }

    if (
      !isObjectRecord(parsed) ||
      parsed['jsonrpc'] !== '2.0' ||
      typeof parsed['method'] !== 'string'
    ) {
      const id =
        isObjectRecord(parsed) &&
        (typeof parsed['id'] === 'string' ||
          typeof parsed['id'] === 'number' ||
          parsed['id'] === null)
          ? (parsed['id'] as JsonRpcId)
          : null;
      this.send(
        makeErrorResponse(id, JSON_RPC_ERRORS.INVALID_REQUEST, 'Invalid JSON-RPC 2.0 request.'),
        mode,
      );
      return;
    }

    const req: JsonRpcRequest = {
      jsonrpc: '2.0',
      id: parsed['id'] as JsonRpcId | undefined,
      method: parsed['method'],
      params: isObjectRecord(parsed['params']) ? parsed['params'] : undefined,
    };

    if (!this.handler) return;

    try {
      const response = await this.handler(req);
      // Only send a response when the message has an id (requests, not notifications)
      if (response && req.id !== undefined) {
        this.send(response, mode);
      }
    } catch (err) {
      if (req.id !== undefined) {
        const message = err instanceof Error ? err.message : String(err);
        this.send(makeErrorResponse(req.id, JSON_RPC_ERRORS.INTERNAL_ERROR, message), mode);
      }
    }
  }
}

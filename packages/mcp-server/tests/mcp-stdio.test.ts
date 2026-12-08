import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import rootPackage from '../../../package.json' with { type: 'json' };
import {
  createMcpServer,
  encodeFramedMessage,
  type FramingMode,
  type JsonRpcResponse,
  runMcpStdio,
} from '../src/index.js';
import { resolveBuiltOrBundledEntry } from './entry-helper.js';

const releaseVersion = rootPackage.version;

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '..', '..', '..');

interface StdioRpcClient {
  sendRequest: (
    method: string,
    params?: Record<string, unknown>,
    mode?: FramingMode,
  ) => Promise<JsonRpcResponse>;
  sendNotification: (method: string, params?: Record<string, unknown>, mode?: FramingMode) => void;
  close: () => Promise<void>;
}

function createChildMcpClient(entryPath: string, extraArgs: string[] = []): StdioRpcClient {
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [entryPath, ...extraArgs], {
    cwd: repoRoot,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let nextId = 1;
  let buffer = Buffer.alloc(0);
  const pending = new Map<
    number,
    { resolve: (res: JsonRpcResponse) => void; reject: (err: Error) => void }
  >();
  let stderrLog = '';

  child.stderr.on('data', (chunk: Buffer) => {
    stderrLog += chunk.toString('utf8');
  });

  const handleMessage = (rawJson: string): void => {
    const parsed = JSON.parse(rawJson) as JsonRpcResponse;
    if (typeof parsed.id === 'number') {
      const entry = pending.get(parsed.id);
      if (entry) {
        pending.delete(parsed.id);
        entry.resolve(parsed);
      }
    }
  };

  child.stdout.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.byteLength > 0) {
      let lead = 0;
      while (lead < buffer.byteLength && (buffer[lead] === 0x0d || buffer[lead] === 0x0a)) {
        lead += 1;
      }
      if (lead > 0) buffer = buffer.subarray(lead);
      if (buffer.byteLength === 0) break;

      if (
        buffer.byteLength >= 15 &&
        buffer.subarray(0, 15).toString('ascii').toLowerCase() === 'content-length:'
      ) {
        const sep = buffer.indexOf('\r\n\r\n');
        if (sep === -1) break;
        const header = buffer.subarray(0, sep).toString('ascii');
        const match = /content-length:\s*(\d+)/i.exec(header);
        if (!match?.[1]) break;
        const len = Number.parseInt(match[1], 10);
        const start = sep + 4;
        if (buffer.byteLength < start + len) break;
        const body = buffer.subarray(start, start + len).toString('utf8');
        buffer = buffer.subarray(start + len);
        handleMessage(body);
      } else {
        const nl = buffer.indexOf(0x0a);
        if (nl === -1) break;
        const line = buffer.subarray(0, nl).toString('utf8').trim();
        buffer = buffer.subarray(nl + 1);
        if (line) handleMessage(line);
      }
    }
  });

  child.on('exit', (code) => {
    for (const [, entry] of pending) {
      entry.reject(
        new Error(`MCP child exited prematurely with code ${String(code)}: ${stderrLog}`),
      );
    }
    pending.clear();
  });

  const writeRaw = (payload: Record<string, unknown>, mode: FramingMode): void => {
    const json = JSON.stringify(payload);
    if (mode === 'content-length') {
      const body = Buffer.from(json, 'utf8');
      child.stdin.write(`Content-Length: ${body.byteLength}\r\n\r\n`);
      child.stdin.write(body);
    } else {
      child.stdin.write(`${json}\n`);
    }
  };

  return {
    sendRequest(method, params, mode = 'ndjson') {
      const id = nextId++;
      return new Promise<JsonRpcResponse>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        writeRaw({ jsonrpc: '2.0', id, method, params }, mode);
      });
    },
    sendNotification(method, params, mode = 'ndjson') {
      writeRaw({ jsonrpc: '2.0', method, params }, mode);
    },
    async close() {
      child.stdin.end();
      await new Promise<void>((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        child.once('exit', () => resolve());
        setTimeout(() => {
          child.kill('SIGTERM');
          resolve();
        }, 2000);
      });
    },
  };
}

function parseToolPayload(res: JsonRpcResponse): {
  isError: boolean;
  data: Record<string, unknown>;
} {
  const result = res.result as {
    content: Array<{ type: string; text: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  expect(result).toBeDefined();
  expect(result.content.length).toBeGreaterThan(0);
  const parsed = JSON.parse(result.content[0]!.text) as Record<string, unknown>;
  return { isError: Boolean(result.isError), data: parsed };
}

describe('MCP Server over real child stdio', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('handles initialize, ping, tools/list (>=30), real E2E tool flows, and resources over NDJSON stdio', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dss-mcp-e2e-'));
    tempDirs.push(tmpDir);

    const client = createChildMcpClient(resolveBuiltOrBundledEntry('cli-entry'), [
      'mcp',
      '--workspace',
      repoRoot,
      '--state-dir',
      path.join(tmpDir, 'state'),
    ]);

    try {
      // 1. initialize + notification + ping
      const initRes = await client.sendRequest('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'vitest-client', version: '1.0.0' },
      });
      expect(initRes.error).toBeUndefined();
      const initResult = initRes.result as {
        protocolVersion: string;
        capabilities: { tools: object; resources: object };
        serverInfo: { name: string; version: string };
      };
      expect(initResult.protocolVersion).toBe('2024-11-05');
      expect(initResult.serverInfo).toEqual({
        name: 'design-system-studio',
        version: releaseVersion,
      });
      expect(initResult.capabilities.tools).toBeDefined();
      expect(initResult.capabilities.resources).toBeDefined();

      client.sendNotification('notifications/initialized');

      const pingRes = await client.sendRequest('ping');
      expect(pingRes.result).toEqual({});

      // 2. tools/list (48 tools)
      const listRes = await client.sendRequest('tools/list');
      const toolsList = (listRes.result as { tools: Array<{ name: string }> }).tools;
      expect(toolsList).toHaveLength(48);
      const toolNames = new Set(toolsList.map((t) => t.name));
      for (const required of [
        'dss_classify_and_interview',
        'dss_research',
        'dss_propose_directions',
        'dss_remix_directions',
        'dss_apply_feedback',
        'dss_generate_system',
        'dss_extract_codebase',
        'dss_audit_project',
        'dss_generate_migration',
        'dss_edit_ssot',
        'dss_history_rollback',
        'dss_preferences',
        'dss_evaluate_design',
        'dss_check_cliches',
        'dss_check_similarity',
        'dss_auto_improve_design',
        'dss_blind_compare',
        'dss_record_decision',
        'dss_benchmark_query',
        'dss_benchmark_compare',
        'dss_benchmark_register',
        'dss_graph_status',
        'dss_graph_impact',
        'dss_graph_query',
        'dss_graph_consistency',
        'dss_figma_sync',
        'dss_figma_resolve_conflict',
        'dss_ai_consume',
        'dss_extensions',
        'dss_improve_scan',
        'dss_improve_report',
        'dss_improve_decide',
        'dss_metrics_trend',
        'dss_studio_start',
        'dss_studio_status',
        'dss_anti_slop_audit',
        'dss_anti_slop_fix',
        'dss_design_md',
        'dss_solve_contrast',
        'dss_triage_ecosystem',
        'dss_npm_publish',
      ]) {
        expect(toolNames.has(required)).toBe(true);
      }

      // 3. dss_propose_directions
      const dirsRes = await client.sendRequest('tools/call', {
        name: 'dss_propose_directions',
        arguments: {
          prompt: '일본의 20대 여성을 대상으로 하는 뷰티 커머스 디자인 시스템',
          locale: 'ja-JP',
          domain: 'beauty-commerce',
        },
      });
      const dirsPayload = parseToolPayload(dirsRes);
      expect(dirsPayload.isError).toBe(false);
      const directions = dirsPayload.data['directions'] as Array<{ id: string }>;
      expect(directions).toHaveLength(3);
      expect((dirsPayload.data['diversity'] as { valid: boolean }).valid).toBe(true);

      // 4. dss_remix_directions
      const remixRes = await client.sendRequest('tools/call', {
        name: 'dss_remix_directions',
        arguments: {
          atmosphereFrom: directions[0]!.id,
          buttonsFrom: directions[1]!.id,
          cardsFrom: directions[2]!.id,
          motionAdjustment: 'more-restrained',
        },
      });
      const remixPayload = parseToolPayload(remixRes);
      expect(remixPayload.isError).toBe(false);
      const remixedId = (remixPayload.data['candidate'] as { id: string }).id;
      expect(remixedId).toContain('remix-');

      // 5. dss_generate_system (bounded inside stateDir)
      const outDir = path.join(tmpDir, 'state', 'generated-beauty-ds');
      const genRes = await client.sendRequest('tools/call', {
        name: 'dss_generate_system',
        arguments: {
          prompt: '일본 20대 여성 뷰티 커머스 디자인 시스템',
          locale: 'ja-JP',
          domain: 'beauty-commerce',
          scale: 'starter',
          directionId: remixedId,
          outDir,
        },
      });
      const genPayload = parseToolPayload(genRes);
      expect(genPayload.isError).toBe(false);
      expect(existsSync(path.join(outDir, 'spec', 'design-system.spec.json'))).toBe(true);
      expect(existsSync(path.join(outDir, 'tokens', 'tokens.css'))).toBe(true);
      expect(existsSync(path.join(outDir, 'docs-site', 'index.html'))).toBe(true);

      // 5b. Fail-closed dss_npm_publish over real stdio MCP (prepare + dry-run succeed; publish refused!)
      const prepStdio = parseToolPayload(
        await client.sendRequest('tools/call', {
          name: 'dss_npm_publish',
          arguments: { action: 'prepare', bundleDir: outDir, packageName: '@stdio-demo/beauty-ui' },
        }),
      );
      expect(prepStdio.isError).toBe(false);
      expect(prepStdio.data['privateLocked']).toBe(true);

      const dryStdio = parseToolPayload(
        await client.sendRequest('tools/call', {
          name: 'dss_npm_publish',
          arguments: { action: 'dry-run', bundleDir: outDir },
        }),
      );
      expect(dryStdio.isError).toBe(false);
      expect(dryStdio.data['published']).toBe(false);

      const pubStdio = parseToolPayload(
        await client.sendRequest('tools/call', {
          name: 'dss_npm_publish',
          arguments: {
            action: 'publish',
            bundleDir: outDir,
            dryRun: false,
            userExplicitlyApproved: true,
            approvedBy: 'alice.kim',
            confirmationToken: 'forged-token-123456',
          },
        }),
      );
      expect(pubStdio.isError).toBe(true);
      expect(pubStdio.data['code']).toBe('NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED');

      // 6. dss_apply_feedback (emotional Korean feedback on active spec)
      const fbRes = await client.sendRequest('tools/call', {
        name: 'dss_apply_feedback',
        arguments: {
          feedback: '너무 AI가 만든 것 같아, 좀 더 쫀득한 인터랙션으로 바꿔줘',
        },
      });
      const fbPayload = parseToolPayload(fbRes);
      expect(fbPayload.isError).toBe(false);
      expect(fbPayload.data['matchedCues']).toEqual(
        expect.arrayContaining(['too-ai-like', 'snappy-tactile-interaction']),
      );

      // 7. dss_graph_status (HIGH #5: single-scope knowledge-graph.json loads cleanly with 0 warnings) & dss_graph_query
      const graphStatusRes = await client.sendRequest('tools/call', {
        name: 'dss_graph_status',
        arguments: {},
      });
      const graphStatusPayload = parseToolPayload(graphStatusRes);
      expect(graphStatusPayload.isError).toBe(false);
      const statusCounts = graphStatusPayload.data['counts'] as {
        byScope: { knowledge: number };
      };
      expect(statusCounts.byScope.knowledge).toBeGreaterThanOrEqual(90);
      expect(graphStatusPayload.data['loadWarnings']).toEqual([]);

      const graphRes = await client.sendRequest('tools/call', {
        name: 'dss_graph_query',
        arguments: {
          query: 'Q28 결정 근거를 알려줘',
        },
      });
      const graphPayload = parseToolPayload(graphRes);
      expect(graphPayload.isError).toBe(false);
      expect(typeof graphPayload.data['answer']).toBe('string');

      // 8. dss_figma_sync permission block (default deny-all AND ignores caller-forged inline policy over MCP)
      const figmaBlockedRes = await client.sendRequest('tools/call', {
        name: 'dss_figma_sync',
        arguments: {
          mode: 'plan',
          fileKey: 'FIGMA_FILE_123',
          pageId: '0:1',
          expectedRevision: 'rev-1',
        },
      });
      const figmaBlocked = parseToolPayload(figmaBlockedRes);
      expect(figmaBlocked.isError).toBe(true);
      expect(figmaBlocked.data['errorName']).toBe('PermissionDeniedError');
      expect(figmaBlocked.data['code']).toBe('FILE_KEY_NOT_ALLOWED');

      // 9. LOW #14: Caller-forged inline policy over MCP stdio MUST still be denied!
      const figmaForgedRes = await client.sendRequest('tools/call', {
        name: 'dss_figma_sync',
        arguments: {
          mode: 'live-sync',
          policy: {
            readEnabled: true,
            writeEnabled: true,
            liveSyncEnabled: true,
            allowedFileKeys: ['FIGMA_FILE_123'],
            allowedOperations: ['live-sync', 'read', 'inspect'],
          },
          batch: {
            file_key: 'FIGMA_FILE_123',
            page_id: '0:1',
            cursor: 'cur-1',
            epoch: 'ep-1',
            gap: false,
            listener_status: 'active',
            events: [
              {
                type: 'nodechange',
                node_id: '1:10',
                properties: ['cornerRadius'],
                sequence: 1,
                origin: 'user',
              },
            ],
            details: [
              {
                node_id: '1:10',
                fields: { cornerRadius: '16px' },
              },
            ],
            graph_preview: {
              property_mapping: {
                '1:10:cornerRadius': 'tokens.radius-md',
              },
            },
          },
        },
      });
      const figmaForged = parseToolPayload(figmaForgedRes);
      expect(figmaForged.isError).toBe(true);
      expect(figmaForged.data['errorName']).toBe('PermissionDeniedError');

      // 10. dss_improve_scan + dss_improve_decide (HIGH #2: bare MCP approval refused without out-of-band humanApprovalToken)
      const scanRes = await client.sendRequest('tools/call', {
        name: 'dss_improve_scan',
        arguments: {
          trigger: 'recurring-issue',
          events: [
            {
              signalType: 'visual_regression',
              summary: 'Japanese compound line wrap overflow on Button',
              outcome: 'failure',
              severity: 'error',
              locale: 'ja-JP',
              componentId: 'Button',
              defectKey: 'ja-jp-button-overflow',
            },
            {
              signalType: 'visual_regression',
              summary: 'Japanese compound line wrap overflow on Button (repeat)',
              outcome: 'failure',
              severity: 'error',
              locale: 'ja-JP',
              componentId: 'Button',
              defectKey: 'ja-jp-button-overflow',
            },
          ],
        },
      });
      const scanPayload = parseToolPayload(scanRes);
      expect(scanPayload.isError).toBe(false);
      const reportIds = scanPayload.data['storedReportIds'] as string[];
      expect(reportIds.length).toBeGreaterThan(0);

      // Bare "Alice" / "product-owner" approval over MCP without out-of-band token MUST be rejected
      const bareApproveRes = await client.sendRequest('tools/call', {
        name: 'dss_improve_decide',
        arguments: {
          reportId: reportIds[0]!,
          nextStatus: 'approved',
          decidedBy: 'Alice',
          note: 'Attempted impersonation without token.',
        },
      });
      const bareApprovePayload = parseToolPayload(bareApproveRes);
      expect(bareApprovePayload.isError).toBe(true);
      expect(bareApprovePayload.data['code']).toBe('HUMAN_APPROVAL_REQUIRED');

      // M13 M5b: ALL dss_improve_decide transitions over MCP (including non-terminal needs_improvement/on_hold/discussing)
      // MUST fail closed without an out-of-band humanApprovalToken!
      for (const nonTerminalStatus of ['needs_improvement', 'on_hold', 'discussing'] as const) {
        const bareNonTermRes = await client.sendRequest('tools/call', {
          name: 'dss_improve_decide',
          arguments: {
            reportId: reportIds[0]!,
            nextStatus: nonTerminalStatus,
            decidedBy: 'product-owner',
            note: `Attempt ${nonTerminalStatus} without token.`,
          },
        });
        const bareNonTermPayload = parseToolPayload(bareNonTermRes);
        expect(bareNonTermPayload.isError).toBe(true);
        expect(bareNonTermPayload.data['code']).toBe('HUMAN_APPROVAL_REQUIRED');
      }

      // 11. resources/list + resources/read
      const resList = await client.sendRequest('resources/list');
      const resources = (resList.result as { resources: Array<{ uri: string }> }).resources;
      expect(resources.map((r) => r.uri)).toEqual([
        'dss://knowledge/v1.0.0/catalog',
        'dss://knowledge/v1.0.0/licenses',
        'dss://graph/summary',
      ]);

      for (const uri of resources.map((r) => r.uri)) {
        const readRes = await client.sendRequest('resources/read', { uri });
        expect(readRes.error).toBeUndefined();
        const contents = (readRes.result as { contents: Array<{ uri: string; text: string }> })
          .contents;
        expect(contents).toHaveLength(1);
        expect(contents[0]!.uri).toBe(uri);
        expect(() => JSON.parse(contents[0]!.text)).not.toThrow();
      }
    } finally {
      await client.close();
    }
  }, 30_000);

  it('supports Content-Length framed messages with multi-byte UTF-8 payloads on mcp-entry.js', async () => {
    const client = createChildMcpClient(resolveBuiltOrBundledEntry('mcp-entry'), [
      '--workspace',
      repoRoot,
    ]);
    try {
      const initRes = await client.sendRequest(
        'initialize',
        { protocolVersion: '2024-11-05' },
        'content-length',
      );
      expect((initRes.result as { serverInfo: { name: string } }).serverInfo.name).toBe(
        'design-system-studio',
      );

      const interviewRes = await client.sendRequest(
        'tools/call',
        {
          name: 'dss_classify_and_interview',
          arguments: {
            input: '한국 핀테크 송금 앱을 위한 신뢰감 있는 디자인 시스템을 만들어줘',
          },
        },
        'content-length',
      );
      const parsed = parseToolPayload(interviewRes);
      expect(parsed.isError).toBe(false);
      expect((parsed.data['classification'] as { level: number }).level).toBeGreaterThanOrEqual(2);
    } finally {
      await client.close();
    }
  });

  it('supports injected Studio loader and graceful fallback for dss_studio_start / dss_studio_status', async () => {
    let closed = false;
    const mockOperatorSecret = 'op_secret_never_leak_via_mcp_123456';
    const serverWithMock = createMcpServer({
      workspaceRoot: repoRoot,
      studioLoader: async () => ({
        startStudioServer: async (opts) => ({
          url: `http://${opts.host ?? '127.0.0.1'}:4321`,
          host: opts.host ?? '127.0.0.1',
          port: 4321,
          operatorSecret: mockOperatorSecret,
          close: async () => {
            closed = true;
          },
          getStateSummary: () => ({ workspaceRoot: opts.workspaceRoot, mode: 'mock-studio' }),
        }),
      }),
    });

    const startRes = await serverWithMock.callTool('dss_studio_start', { port: 4321 });
    expect(startRes.isError).toBe(false);
    expect((startRes.structuredContent as { url: string }).url).toBe('http://127.0.0.1:4321');
    // Directive: dss_studio_start MUST NEVER return operatorSecret in MCP response!
    expect(JSON.stringify(startRes)).not.toContain(mockOperatorSecret);

    const statusRes = await serverWithMock.callTool('dss_studio_status', {});
    expect((statusRes.structuredContent as { running: boolean }).running).toBe(true);
    expect(JSON.stringify(statusRes)).not.toContain(mockOperatorSecret);

    await serverWithMock.close();
    expect(closed).toBe(true);

    // Graceful fallback when studioLoader returns null
    const serverUnavailable = createMcpServer({
      workspaceRoot: repoRoot,
      studioLoader: async () => null,
    });
    const fallbackRes = await serverUnavailable.callTool('dss_studio_start', {});
    expect(fallbackRes.isError).toBe(false);
    expect((fallbackRes.structuredContent as { status: string }).status).toBe('unavailable');
  });

  it('handles in-process transport with mixed framing and parse errors cleanly', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks: Buffer[] = [];
    output.on('data', (c: Buffer) => chunks.push(c));

    const { close } = runMcpStdio({
      workspaceRoot: repoRoot,
      input,
      output,
    });

    input.write('not-valid-json\n');
    const validPing = encodeFramedMessage({ jsonrpc: '2.0', id: 7, result: {} }, 'ndjson');
    void validPing;
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`);
    input.end();

    await new Promise((r) => setTimeout(r, 80));
    await close();

    const lines = Buffer.concat(chunks)
      .toString('utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as JsonRpcResponse);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.error?.code).toBe(-32700);
    expect(lines[1]!.id).toBe(1);
    expect(lines[1]!.result).toEqual({});
  });
});

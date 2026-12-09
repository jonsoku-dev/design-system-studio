import { getExplorerSummary, KNOWLEDGE_VERSION } from '@dss/core-graph';
import { cleanupIsolatedTempSandbox } from './runtime-paths.js';
import {
  type CreateRuntimeStateOptions,
  createRuntimeState,
  type StudioRuntimeState,
} from './state.js';
import {
  JSON_RPC_ERRORS,
  type JsonRpcRequest,
  type JsonRpcResponse,
  makeErrorResponse,
  StdioJsonRpcTransport,
  type StdioTransportOptions,
} from './stdio-transport.js';
import { createToolRegistry, type McpToolDefinition, type RegisteredMcpTool } from './tools.js';

export const MCP_SERVER_NAME = 'design-system-studio';
export const MCP_SERVER_VERSION = '1.0.2';
const DEFAULT_MCP_PROTOCOL_VERSION = '2024-11-05';

interface McpResourceDescriptor {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface CreateMcpServerOptions extends CreateRuntimeStateOptions {
  state?: StudioRuntimeState;
}

export interface McpServerInstance {
  readonly state: StudioRuntimeState;
  readonly tools: Map<string, RegisteredMcpTool>;
  listTools: () => McpToolDefinition[];
  listResources: () => McpResourceDescriptor[];
  readResource: (uri: string) => { uri: string; mimeType: string; text: string };
  callTool: (
    name: string,
    args?: Record<string, unknown>,
  ) => Promise<{
    content: Array<{ type: 'text'; text: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  }>;
  handleRequest: (request: JsonRpcRequest) => Promise<JsonRpcResponse | null>;
  close: () => Promise<void>;
}

const RESOURCES: readonly McpResourceDescriptor[] = [
  {
    uri: `dss://knowledge/v${KNOWLEDGE_VERSION}/catalog`,
    name: `Benchmark Knowledge Catalog (v${KNOWLEDGE_VERSION})`,
    description:
      'Versioned Design System Studio benchmark knowledge catalog (sources, patterns, anti-patterns).',
    mimeType: 'application/json',
  },
  {
    uri: `dss://knowledge/v${KNOWLEDGE_VERSION}/licenses`,
    name: `Benchmark License Registry (v${KNOWLEDGE_VERSION})`,
    description:
      'SPDX license classifications and redistribution guard rules for benchmarked UI libraries.',
    mimeType: 'application/json',
  },
  {
    uri: 'dss://graph/summary',
    name: 'Triple-Graph SSOT Summary',
    description:
      'Live explorer summary and scope counts for the Project, Knowledge, and Design System graphs.',
    mimeType: 'application/json',
  },
];

function serializeErrorPayload(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    const rec: Record<string, unknown> = {
      error: err.message,
      errorName: err.name,
    };
    const withCode = err as Error & { code?: unknown; operation?: unknown; fileKey?: unknown };
    if (withCode.code !== undefined) rec['code'] = withCode.code;
    if (withCode.operation !== undefined) rec['operation'] = withCode.operation;
    if (withCode.fileKey !== undefined) rec['fileKey'] = withCode.fileKey;
    return rec;
  }
  return { error: String(err) };
}

export function createMcpServer(options: CreateMcpServerOptions = {}): McpServerInstance {
  const state = options.state ?? createRuntimeState(options);
  const tools = createToolRegistry();

  const listTools = (): McpToolDefinition[] => [...tools.values()].map((entry) => entry.definition);

  const listResources = (): McpResourceDescriptor[] => [...RESOURCES];

  const readResource = (uri: string): { uri: string; mimeType: string; text: string } => {
    if (uri === `dss://knowledge/v${KNOWLEDGE_VERSION}/catalog`) {
      return {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify(state.catalog, null, 2),
      };
    }
    if (uri === `dss://knowledge/v${KNOWLEDGE_VERSION}/licenses`) {
      return {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify(state.licenses, null, 2),
      };
    }
    if (uri === 'dss://graph/summary') {
      const payload = {
        bundleVersion: state.graphStore.getBundleVersion(),
        scopeVersions: {
          project: state.graphStore.getScopeVersion('project'),
          knowledge: state.graphStore.getScopeVersion('knowledge'),
          'design-system': state.graphStore.getScopeVersion('design-system'),
        },
        summary: getExplorerSummary(state.graphStore),
      };
      return {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify(payload, null, 2),
      };
    }
    throw new Error(`Unknown MCP resource URI: "${uri}".`);
  };

  const callTool = async (
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<{
    content: Array<{ type: 'text'; text: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  }> => {
    const entry = tools.get(name);
    if (!entry) {
      const errPayload = { error: `Unknown tool: "${name}".`, code: 'UNKNOWN_TOOL' };
      return {
        content: [{ type: 'text', text: JSON.stringify(errPayload, null, 2) }],
        structuredContent: errPayload,
        isError: true,
      };
    }
    try {
      const result = await entry.handler(args, state);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
        isError: false,
      };
    } catch (err) {
      const errPayload = serializeErrorPayload(err);
      return {
        content: [{ type: 'text', text: JSON.stringify(errPayload, null, 2) }],
        structuredContent: errPayload,
        isError: true,
      };
    }
  };

  const handleRequest = async (request: JsonRpcRequest): Promise<JsonRpcResponse | null> => {
    const { method, id, params } = request;

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null;
    }

    if (id === undefined) {
      // Unknown notification -> ignore per JSON-RPC 2.0 spec
      return null;
    }

    switch (method) {
      case 'initialize': {
        const requestedVersion =
          typeof params?.['protocolVersion'] === 'string' && params['protocolVersion'].trim()
            ? params['protocolVersion'].trim()
            : DEFAULT_MCP_PROTOCOL_VERSION;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: requestedVersion,
            capabilities: {
              tools: {},
              resources: {},
            },
            serverInfo: {
              name: MCP_SERVER_NAME,
              version: MCP_SERVER_VERSION,
            },
          },
        };
      }

      case 'ping': {
        return {
          jsonrpc: '2.0',
          id,
          result: {},
        };
      }

      case 'tools/list': {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: listTools(),
          },
        };
      }

      case 'tools/call': {
        const toolName = typeof params?.['name'] === 'string' ? params['name'] : '';
        if (!toolName) {
          return makeErrorResponse(
            id,
            JSON_RPC_ERRORS.INVALID_PARAMS,
            'tools/call requires "name".',
          );
        }
        const toolArgs =
          typeof params?.['arguments'] === 'object' &&
          params['arguments'] !== null &&
          !Array.isArray(params['arguments'])
            ? (params['arguments'] as Record<string, unknown>)
            : {};
        if (!tools.has(toolName)) {
          return makeErrorResponse(
            id,
            JSON_RPC_ERRORS.INVALID_PARAMS,
            `Unknown tool: "${toolName}".`,
          );
        }
        const callResult = await callTool(toolName, toolArgs);
        return {
          jsonrpc: '2.0',
          id,
          result: callResult,
        };
      }

      case 'resources/list': {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: listResources(),
          },
        };
      }

      case 'resources/read': {
        const uri = typeof params?.['uri'] === 'string' ? params['uri'] : '';
        if (!uri) {
          return makeErrorResponse(
            id,
            JSON_RPC_ERRORS.INVALID_PARAMS,
            'resources/read requires "uri".',
          );
        }
        try {
          const item = readResource(uri);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [item],
            },
          };
        } catch (err) {
          return makeErrorResponse(
            id,
            JSON_RPC_ERRORS.INVALID_PARAMS,
            err instanceof Error ? err.message : String(err),
          );
        }
      }

      default:
        return makeErrorResponse(
          id,
          JSON_RPC_ERRORS.METHOD_NOT_FOUND,
          `Method not found: "${method}".`,
        );
    }
  };

  const close = async (): Promise<void> => {
    if (state.studioHandle) {
      await state.studioHandle.close();
      state.studioHandle = null;
    }
    if (state.paths.usingPluginRootTempFallback) {
      cleanupIsolatedTempSandbox(state.paths.workspaceRoot);
    }
    for (const tempDir of state.paths.ownedTempDirs ?? []) {
      cleanupIsolatedTempSandbox(tempDir);
    }
  };

  return {
    state,
    tools,
    listTools,
    listResources,
    readResource,
    callTool,
    handleRequest,
    close,
  };
}

export interface RunMcpStdioOptions extends CreateMcpServerOptions, StdioTransportOptions {}

export function runMcpStdio(options: RunMcpStdioOptions = {}): {
  server: McpServerInstance;
  transport: StdioJsonRpcTransport;
  close: () => Promise<void>;
} {
  const server = createMcpServer(options);
  const transport = new StdioJsonRpcTransport({
    input: options.input,
    output: options.output,
    onError: options.onError,
  });

  transport.start((request) => server.handleRequest(request));

  const close = async (): Promise<void> => {
    transport.close();
    await server.close();
  };

  return { server, transport, close };
}

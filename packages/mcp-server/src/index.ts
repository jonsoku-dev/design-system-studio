export const MCP_SERVER_PACKAGE = '@dss/mcp-server';

export {
  isPluginInstallDirectory,
  resolveRuntimePaths,
  loadStudioModule,
  type ResolvedRuntimePaths,
  type ResolveRuntimePathsOptions,
  type StudioModule,
  type StudioModuleLoader,
  type StudioServerHandle,
  type StudioStartOptions,
} from './runtime-paths.js';

export {
  StdioJsonRpcTransport,
  encodeFramedMessage,
  makeErrorResponse,
  JSON_RPC_ERRORS,
  type FramingMode,
  type JsonRpcErrorObject,
  type JsonRpcId,
  type JsonRpcMessageHandler,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type StdioTransportOptions,
} from './stdio-transport.js';

export {
  consumeHumanApprovalToken,
  consumeHumanPublishToken,
  createRuntimeState,
  getGovernanceStatePath,
  GOVERNANCE_STATE_FILENAME,
  isDisallowedHumanApprovalActor,
  isNonHumanPublishActor,
  issueHumanApprovalToken,
  issueHumanPublishToken,
  persistGovernanceState,
  saveApprovalReport,
  syncGovernanceStateFromDisk,
  type CreateRuntimeStateOptions,
  type HumanApprovalTokenRecord,
  type HumanPublishTokenRecord,
  type PersistedGovernanceState,
  type SpecRevisionEntry,
  type StudioRuntimeState,
} from './state.js';

export {
  createToolRegistry,
  resolveSafeInputPath,
  resolveSafeOutputPath,
  validateWorktreeTestCommand,
  type McpToolAnnotations,
  type McpToolDefinition,
  type McpToolHandler,
  type RegisteredMcpTool,
} from './tools.js';

export {
  createMcpServer,
  runMcpStdio,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  DEFAULT_MCP_PROTOCOL_VERSION,
  type CreateMcpServerOptions,
  type McpResourceDescriptor,
  type McpServerInstance,
  type RunMcpStdioOptions,
} from './server.js';

export {
  parseCliArgs,
  runCli,
  type ParsedCliArgs,
  type RunCliOptions,
} from './cli.js';

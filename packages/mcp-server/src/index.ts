export const MCP_SERVER_PACKAGE = '@dss/mcp-server';

export {
  type ParsedCliArgs,
  parseCliArgs,
  type RunCliOptions,
  runCli,
} from './cli.js';
export {
  isPluginInstallDirectory,
  loadStudioModule,
  type ResolvedRuntimePaths,
  type ResolveRuntimePathsOptions,
  resolveRuntimePaths,
  type StudioModule,
  type StudioModuleLoader,
  type StudioServerHandle,
  type StudioStartOptions,
} from './runtime-paths.js';
export {
  type CreateMcpServerOptions,
  createMcpServer,
  DEFAULT_MCP_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  type McpResourceDescriptor,
  type McpServerInstance,
  type RunMcpStdioOptions,
  runMcpStdio,
} from './server.js';
export {
  type CreateRuntimeStateOptions,
  consumeHumanApprovalToken,
  consumeHumanPublishToken,
  createRuntimeState,
  GOVERNANCE_STATE_FILENAME,
  getGovernanceStatePath,
  type HumanApprovalTokenRecord,
  type HumanPublishTokenRecord,
  isDisallowedHumanApprovalActor,
  isNonHumanPublishActor,
  issueHumanApprovalToken,
  issueHumanPublishToken,
  type PersistedGovernanceState,
  persistGovernanceState,
  type SpecRevisionEntry,
  type StudioRuntimeState,
  saveApprovalReport,
  syncGovernanceStateFromDisk,
} from './state.js';
export {
  encodeFramedMessage,
  type FramingMode,
  JSON_RPC_ERRORS,
  type JsonRpcErrorObject,
  type JsonRpcId,
  type JsonRpcMessageHandler,
  type JsonRpcRequest,
  type JsonRpcResponse,
  makeErrorResponse,
  StdioJsonRpcTransport,
  type StdioTransportOptions,
} from './stdio-transport.js';
export {
  createToolRegistry,
  type McpToolAnnotations,
  type McpToolDefinition,
  type McpToolHandler,
  type RegisteredMcpTool,
  resolveSafeInputPath,
  resolveSafeOutputPath,
  validateWorktreeTestCommand,
} from './tools.js';

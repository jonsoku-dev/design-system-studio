export const STUDIO_APP_PACKAGE = '@dss/studio-app';

export type {
  AiAuditRequestInput,
  ExternalOptInUpdateInput,
  FigmaResolveRequestInput,
  FigmaSyncRequestInput,
  GenerateDirectionsInput,
  GenerateFeedbackInput,
  GenerateRemixInput,
  GenerateSystemInput,
  LoadedKnowledgeBundle,
  PersistedStudioState,
  RegisterBenchmarkInput,
  RegisterExtensionInput,
  SelfImprovementDecideInput,
  SsotEditInput,
  StudioBootstrapPayload,
  StudioExtensionRecord,
  StudioFigmaSyncRecord,
  StudioGeneratedBundleSummary,
  StudioGraphSummaryPayload,
  StudioHistoryEntry,
  StudioServerHandle,
  StudioServerOptions,
  StudioSseEvent,
  StudioUndoSnapshot,
} from './types.js';

export { StudioKnowledgeService, resolveKnowledgeDir } from './knowledge-loader.js';
export { StudioStateStore } from './state-store.js';
export { STUDIO_CLIENT_JS } from './ui-client.js';
export { renderStudioHtml } from './ui-html.js';
export { startStudioServer } from './server.js';

export const STUDIO_APP_PACKAGE = '@dss/studio-app';

export { resolveKnowledgeDir, StudioKnowledgeService } from './knowledge-loader.js';
export { startStudioServer } from './server.js';
export { StudioStateStore } from './state-store.js';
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
export { STUDIO_CLIENT_JS } from './ui-client.js';
export { renderStudioHtml } from './ui-html.js';

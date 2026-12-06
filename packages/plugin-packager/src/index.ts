export const PLUGIN_PACKAGER_PACKAGE = '@dss/plugin-packager';

export type {
  BuildReleaseOptions,
  BuildReleaseResult,
  BundledRuntimeArtifact,
  BundleRuntimeOptions,
  BundleRuntimeResult,
  LeakScanResult,
  LeakViolation,
  PackagedArchiveRecord,
  PluginTargetHost,
  ReleaseManifest,
  ZipArchiveEntry,
  ZipBuildResult,
  ZipInputEntry,
} from './types.js';

export { generateDeterministicPluginIconPng, type DeterministicIconOptions } from './png-icon.js';
export {
  bundlePluginRuntimes,
  loadWorkspaceEsbuild,
  writeDeterministicPluginIcons,
} from './bundler.js';
export {
  buildDeterministicZipBuffer,
  computeCrc32,
  DETERMINISTIC_DOS_DATE,
  DETERMINISTIC_DOS_TIME,
  DETERMINISTIC_ZIP_TIMESTAMP_ISO,
  extractZipArchive,
  readZipEntries,
  UNIX_MODE_EXECUTABLE,
  UNIX_MODE_REGULAR,
  writeDeterministicZip,
} from './zip-builder.js';
export { scanZipArchiveForLeaks } from './leak-scanner.js';
export { buildReleaseArtifacts, renderReleaseInstallGuideKo } from './packager.js';

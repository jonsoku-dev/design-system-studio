export type PluginTargetHost = 'claude' | 'codex';

export interface BundledRuntimeArtifact {
  relativePath: string;
  entryPoint: string;
  content: Buffer;
  sizeBytes: number;
  sha256: string;
}

export interface BundleRuntimeOptions {
  workspaceRoot: string;
  outDir?: string;
}

export interface BundleRuntimeResult {
  artifacts: BundledRuntimeArtifact[];
  esbuildVersion: string;
}

export interface ZipInputEntry {
  archivePath: string;
  content: Buffer;
  executable?: boolean;
}

export interface ZipArchiveEntry {
  archivePath: string;
  content: Buffer;
  compressedSize: number;
  uncompressedSize: number;
  crc32: number;
  compressionMethod: number;
  dosTime: number;
  dosDate: number;
  unixMode: number;
}

export interface ZipBuildResult {
  archivePath: string;
  sizeBytes: number;
  sha256: string;
  fileCount: number;
  entries: string[];
}

export interface LeakViolation {
  ruleId: string;
  severity: 'error';
  archivePath: string;
  detail: string;
  snippet?: string;
}

export interface LeakScanResult {
  passed: boolean;
  archiveLabel: string;
  scannedEntries: number;
  scannedTextEntries: number;
  scannedTextBytes: number;
  licenseBoundaryVerified: boolean;
  violations: LeakViolation[];
}

export interface PackagedArchiveRecord {
  host: PluginTargetHost;
  fileName: string;
  relativePath: string;
  sha256FileName: string;
  sha256: string;
  sizeBytes: number;
  fileCount: number;
  entries: string[];
  leakScan: LeakScanResult;
  reproducibleMatch: boolean;
}

export interface ReleaseManifest {
  schemaVersion: '1.0.0';
  name: string;
  version: string;
  releaseDate: string;
  knowledgeVersion: string;
  buildConfig: {
    nodeTarget: string;
    format: 'esm';
    deterministicTimestamp: string;
    normalizedUnixPermissions: {
      regular: string;
      executable: string;
    };
    esbuildVersion: string;
    externalRuntimeDependencies: number;
  };
  reproducibility: {
    dualBuildVerified: boolean;
    allArchivesByteIdentical: boolean;
    buildsCompared: 2;
  };
  leakScan: {
    allPassed: boolean;
    totalViolations: number;
    archivesChecked: number;
  };
  archives: Record<PluginTargetHost, PackagedArchiveRecord>;
}

export interface BuildReleaseOptions {
  workspaceRoot: string;
  version?: string;
  outputDir?: string;
  docsReleaseDir?: string;
  syncPluginIcons?: boolean;
  verifyReproducibility?: boolean;
}

export interface BuildReleaseResult {
  outputDir: string;
  docsReleaseDir?: string;
  manifest: ReleaseManifest;
  checksumsText: string;
  installGuideMarkdown: string;
}

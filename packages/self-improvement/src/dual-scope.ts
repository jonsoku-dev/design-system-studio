import path from 'node:path';

export type SelfImprovementScopeKind =
  | 'plugin-self-improvement'
  | 'external-design-system-self-improvement';

export interface ExternalProjectPermissionGrant {
  readTelemetry: boolean;
  proposeComponentFixes: boolean;
  proposeTokenUpdates: boolean;
  detectUnusedOrDuplicateComponents: boolean;
  runA11yAudits: boolean;
  autoApplyLowRisk: boolean;
}

export const DEFAULT_EXTERNAL_PROJECT_PERMISSIONS: Readonly<ExternalProjectPermissionGrant> =
  Object.freeze({
    readTelemetry: false,
    proposeComponentFixes: false,
    proposeTokenUpdates: false,
    detectUnusedOrDuplicateComponents: false,
    runA11yAudits: false,
    autoApplyLowRisk: false,
  });

export interface ExternalProjectOptIn {
  projectId: string;
  designSystemId: string;
  enabled: boolean;
  optedInAt?: string;
  optedInBy?: string;
  dataDir: string;
  permissions: ExternalProjectPermissionGrant;
  allowedPaths: string[];
}

export interface IsolatedStoragePaths {
  scope: SelfImprovementScopeKind;
  rootDataDir: string;
  telemetryPath: string;
  reportsPath: string;
  failuresPath: string;
}

export class ExternalProjectNotOptedInError extends Error {
  readonly projectId: string;

  constructor(projectId: string) {
    super(
      `External project "${projectId}" has not explicitly opted in to self-improvement (Scope B is off by default per Q67).`,
    );
    this.name = 'ExternalProjectNotOptedInError';
    this.projectId = projectId;
  }
}

export class ScopePermissionDeniedError extends Error {
  readonly projectId: string;
  readonly permission: keyof ExternalProjectPermissionGrant;

  constructor(projectId: string, permission: keyof ExternalProjectPermissionGrant) {
    super(
      `External project "${projectId}" does not grant permission "${permission}" under Scope B.`,
    );
    this.name = 'ScopePermissionDeniedError';
    this.projectId = projectId;
    this.permission = permission;
  }
}

export class ScopeIsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScopeIsolationError';
  }
}

function isSameOrNestedPath(parentPath: string, candidatePath: string): boolean {
  const rel = path.relative(path.resolve(parentPath), path.resolve(candidatePath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function pathsOverlap(a: string, b: string): boolean {
  return isSameOrNestedPath(a, b) || isSameOrNestedPath(b, a);
}

export class DualScopeManager {
  readonly pluginDataDir: string;
  private readonly externalProjects = new Map<string, ExternalProjectOptIn>();

  constructor(options: { pluginDataDir: string }) {
    if (!options.pluginDataDir || !options.pluginDataDir.trim()) {
      throw new Error('pluginDataDir must be a non-empty path.');
    }
    this.pluginDataDir = path.resolve(options.pluginDataDir);
  }

  isExternalProjectEnabled(projectId: string): boolean {
    const manifest = this.externalProjects.get(projectId);
    return Boolean(manifest && manifest.enabled);
  }

  getExternalProjectManifest(projectId: string): ExternalProjectOptIn | undefined {
    const manifest = this.externalProjects.get(projectId);
    return manifest
      ? {
          ...manifest,
          permissions: { ...manifest.permissions },
          allowedPaths: [...manifest.allowedPaths],
        }
      : undefined;
  }

  listExternalProjects(): ExternalProjectOptIn[] {
    return [...this.externalProjects.values()]
      .map((m) => ({
        ...m,
        permissions: { ...m.permissions },
        allowedPaths: [...m.allowedPaths],
      }))
      .sort((a, b) => a.projectId.localeCompare(b.projectId));
  }

  optInExternalProject(manifest: ExternalProjectOptIn): ExternalProjectOptIn {
    if (!manifest.projectId.trim() || !manifest.designSystemId.trim()) {
      throw new Error('ExternalProjectOptIn requires non-empty projectId and designSystemId.');
    }
    const resolvedDataDir = path.resolve(manifest.dataDir);

    if (pathsOverlap(this.pluginDataDir, resolvedDataDir)) {
      throw new ScopeIsolationError(
        `External project "${manifest.projectId}" dataDir "${resolvedDataDir}" overlaps with Scope A pluginDataDir "${this.pluginDataDir}" (Q67).`,
      );
    }

    for (const [otherId, other] of this.externalProjects.entries()) {
      if (otherId === manifest.projectId) continue;
      if (pathsOverlap(other.dataDir, resolvedDataDir)) {
        throw new ScopeIsolationError(
          `External project "${manifest.projectId}" dataDir "${resolvedDataDir}" overlaps with project "${otherId}" dataDir "${other.dataDir}" (Q67).`,
        );
      }
    }

    const stored: ExternalProjectOptIn = {
      projectId: manifest.projectId,
      designSystemId: manifest.designSystemId,
      enabled: manifest.enabled,
      optedInAt: manifest.optedInAt ?? new Date().toISOString(),
      optedInBy: manifest.optedInBy,
      dataDir: resolvedDataDir,
      permissions: {
        ...DEFAULT_EXTERNAL_PROJECT_PERMISSIONS,
        ...manifest.permissions,
      },
      allowedPaths: [...new Set(manifest.allowedPaths)],
    };

    this.externalProjects.set(stored.projectId, stored);
    return {
      ...stored,
      permissions: { ...stored.permissions },
      allowedPaths: [...stored.allowedPaths],
    };
  }

  optOutExternalProject(projectId: string): boolean {
    const existing = this.externalProjects.get(projectId);
    if (!existing) return false;
    this.externalProjects.set(projectId, {
      ...existing,
      enabled: false,
    });
    return true;
  }

  assertScopeActionAllowed(request: {
    scope: SelfImprovementScopeKind;
    projectId?: string;
    requiredPermission?: keyof ExternalProjectPermissionGrant;
    targetDataPath?: string;
  }): void {
    if (request.scope === 'plugin-self-improvement') {
      if (request.targetDataPath && !isSameOrNestedPath(this.pluginDataDir, request.targetDataPath)) {
        throw new ScopeIsolationError(
          `Scope A path "${request.targetDataPath}" escapes pluginDataDir "${this.pluginDataDir}".`,
        );
      }
      return;
    }

    if (!request.projectId) {
      throw new Error('Scope B actions require a projectId.');
    }

    const manifest = this.externalProjects.get(request.projectId);
    if (!manifest || !manifest.enabled) {
      throw new ExternalProjectNotOptedInError(request.projectId);
    }

    if (request.requiredPermission && !manifest.permissions[request.requiredPermission]) {
      throw new ScopePermissionDeniedError(request.projectId, request.requiredPermission);
    }

    if (request.targetDataPath && !isSameOrNestedPath(manifest.dataDir, request.targetDataPath)) {
      throw new ScopeIsolationError(
        `Scope B path "${request.targetDataPath}" escapes isolated project dataDir "${manifest.dataDir}".`,
      );
    }
  }

  getIsolatedStoragePaths(
    scope: SelfImprovementScopeKind,
    projectId?: string,
  ): IsolatedStoragePaths {
    if (scope === 'plugin-self-improvement') {
      return {
        scope,
        rootDataDir: this.pluginDataDir,
        telemetryPath: path.join(this.pluginDataDir, 'telemetry.jsonl'),
        reportsPath: path.join(this.pluginDataDir, 'approval-reports.json'),
        failuresPath: path.join(this.pluginDataDir, 'failures.json'),
      };
    }

    if (!projectId) {
      throw new Error('projectId is required for Scope B isolated storage paths.');
    }
    const manifest = this.externalProjects.get(projectId);
    if (!manifest || !manifest.enabled) {
      throw new ExternalProjectNotOptedInError(projectId);
    }

    return {
      scope,
      rootDataDir: manifest.dataDir,
      telemetryPath: path.join(manifest.dataDir, 'telemetry.jsonl'),
      reportsPath: path.join(manifest.dataDir, 'approval-reports.json'),
      failuresPath: path.join(manifest.dataDir, 'failures.json'),
    };
  }
}

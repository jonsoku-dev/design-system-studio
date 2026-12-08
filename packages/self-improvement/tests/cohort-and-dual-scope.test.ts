import path from 'node:path';
import {
  CohortMetricsTracker,
  type CohortMetricValues,
  DEFAULT_EXTERNAL_PROJECT_PERMISSIONS,
  DualScopeManager,
  ExternalProjectNotOptedInError,
  ScopeIsolationError,
  ScopePermissionDeniedError,
} from '@dss/self-improvement';
import { describe, expect, it } from 'vitest';

describe('Cohort Longitudinal Metrics (Q66)', () => {
  const baseMetrics: CohortMetricValues = {
    blindEvalScore: 81.5,
    excessiveSimilarityRate: 0.18,
    requirementSatisfactionRate: 0.88,
    humanInterventions: 6,
    regressionRate: 0.08,
    firstPassApprovalRate: 0.65,
    editsToCompletion: 4.5,
    missingEvidenceRate: 0.12,
    avgDurationMs: 42_000,
    avgCostUnits: 14.2,
    docCodeMismatchCount: 5,
    recurrenceRate: 0.22,
  };

  it('tracks all 11 Q66 metric areas (12 fields), computes deltas, and evaluates the primary Q66 success criterion', () => {
    const tracker = new CohortMetricsTracker();
    tracker.recordSnapshot({
      version: '1.0.0',
      taskSetId: 'fixed-cohort-v1',
      taskCount: 20,
      recordedAt: '2026-12-01T00:00:00Z',
      metrics: baseMetrics,
    });

    tracker.recordSnapshot({
      version: '1.1.0',
      taskSetId: 'fixed-cohort-v1',
      taskCount: 20,
      recordedAt: '2026-12-06T00:00:00Z',
      metrics: {
        blindEvalScore: 87.2,
        excessiveSimilarityRate: 0.09,
        requirementSatisfactionRate: 0.94,
        humanInterventions: 2,
        regressionRate: 0.03,
        firstPassApprovalRate: 0.82,
        editsToCompletion: 2.1,
        missingEvidenceRate: 0.02,
        avgDurationMs: 31_000,
        avgCostUnits: 10.5,
        docCodeMismatchCount: 0,
        recurrenceRate: 0.05,
      },
    });

    const comparison = tracker.compareVersions('fixed-cohort-v1', '1.0.0', '1.1.0');
    expect(comparison.deltas.humanInterventions.delta).toBe(-4);
    expect(comparison.deltas.humanInterventions.status).toBe('improved');
    expect(comparison.deltas.blindEvalScore.delta).toBe(5.7);
    expect(comparison.deltas.blindEvalScore.status).toBe('improved');
    expect(comparison.improvedMetrics).toHaveLength(12);
    expect(comparison.regressedMetrics).toHaveLength(0);
    expect(comparison.primarySuccess.interventionsReduced).toBe(true);
    expect(comparison.primarySuccess.qualityMaintainedOrImproved).toBe(true);
    expect(comparison.primarySuccess.met).toBe(true);
    expect(comparison.primarySuccess.verdict).toBe('improved');

    // Verify regression detection when interventions drop but quality degrades
    tracker.recordSnapshot({
      version: '1.2.0-bad',
      taskSetId: 'fixed-cohort-v1',
      taskCount: 20,
      recordedAt: '2026-12-07T00:00:00Z',
      metrics: {
        ...baseMetrics,
        humanInterventions: 1,
        blindEvalScore: 62.0,
        regressionRate: 0.25,
      },
    });
    const regressed = tracker.compareVersions('fixed-cohort-v1', '1.0.0', '1.2.0-bad');
    expect(regressed.primarySuccess.interventionsReduced).toBe(true);
    expect(regressed.primarySuccess.qualityMaintainedOrImproved).toBe(false);
    expect(regressed.primarySuccess.met).toBe(false);
    expect(regressed.primarySuccess.verdict).toBe('regressed');

    // Serialization roundtrip
    const restored = CohortMetricsTracker.fromJSON(tracker.toJSON());
    expect(restored.listSnapshots('fixed-cohort-v1')).toHaveLength(3);
  });
});

describe('Dual-Scope Isolation: Scope A vs Scope B (Q67)', () => {
  it('keeps external projects OFF by default, enforces explicit opt-in, isolates data dirs, and checks per-project permissions', () => {
    const manager = new DualScopeManager({
      pluginDataDir: '/var/dss/scope-a-plugin',
    });

    // Scope A works by default inside pluginDataDir
    const scopeAPaths = manager.getIsolatedStoragePaths('plugin-self-improvement');
    expect(scopeAPaths.rootDataDir).toBe(path.resolve('/var/dss/scope-a-plugin'));
    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'plugin-self-improvement',
        targetDataPath: '/var/dss/scope-a-plugin/telemetry.jsonl',
      }),
    ).not.toThrow();

    // Scope B external project is OFF by default
    expect(manager.isExternalProjectEnabled('shop-web')).toBe(false);
    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
        requiredPermission: 'readTelemetry',
      }),
    ).toThrow(ExternalProjectNotOptedInError);

    // Overlapping dataDir with Scope A must be blocked
    expect(() =>
      manager.optInExternalProject({
        projectId: 'shop-web',
        designSystemId: 'shop-ds',
        enabled: true,
        dataDir: '/var/dss/scope-a-plugin/nested-shop',
        permissions: { ...DEFAULT_EXTERNAL_PROJECT_PERMISSIONS, readTelemetry: true },
        allowedPaths: ['src/components'],
      }),
    ).toThrow(ScopeIsolationError);

    // Explicit opt-in with isolated directory succeeds
    manager.optInExternalProject({
      projectId: 'shop-web',
      designSystemId: 'shop-ds',
      enabled: true,
      optedInBy: 'shop-owner',
      dataDir: '/var/dss/external/shop-web',
      permissions: {
        ...DEFAULT_EXTERNAL_PROJECT_PERMISSIONS,
        readTelemetry: true,
        runA11yAudits: true,
      },
      allowedPaths: ['packages/ui'],
    });

    expect(manager.isExternalProjectEnabled('shop-web')).toBe(true);
    const shopPaths = manager.getIsolatedStoragePaths(
      'external-design-system-self-improvement',
      'shop-web',
    );
    expect(shopPaths.telemetryPath).toBe(
      path.resolve('/var/dss/external/shop-web/telemetry.jsonl'),
    );

    // Granted permission passes
    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
        requiredPermission: 'runA11yAudits',
        targetDataPath: '/var/dss/external/shop-web/telemetry.jsonl',
      }),
    ).not.toThrow();

    // Ungranted permission is refused
    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
        requiredPermission: 'autoApplyLowRisk',
      }),
    ).toThrow(ScopePermissionDeniedError);

    // Path traversal out of isolated project dataDir is refused
    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
        requiredPermission: 'readTelemetry',
        targetDataPath: '/var/dss/scope-a-plugin/telemetry.jsonl',
      }),
    ).toThrow(ScopeIsolationError);

    // allowedPaths enforcement: nested path allowed, outside/sibling/traversal/absolute paths refused
    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
        requiredPermission: 'runA11yAudits',
        targetPath: 'packages/ui/src/Button.tsx',
      }),
    ).not.toThrow();

    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
        requiredPermission: 'runA11yAudits',
        targetPath: 'packages/billing/src/charge.ts',
      }),
    ).toThrow(ScopeIsolationError);

    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
        requiredPermission: 'runA11yAudits',
        targetPath: 'packages/ui-admin/Panel.tsx',
      }),
    ).toThrow(ScopeIsolationError);

    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
        requiredPermission: 'runA11yAudits',
        targetPaths: ['packages/ui/Button.tsx', 'packages/ui/../secrets/keys.ts'],
      }),
    ).toThrow(ScopeIsolationError);

    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
        requiredPermission: 'runA11yAudits',
        targetPath: '/etc/passwd',
      }),
    ).toThrow(ScopeIsolationError);

    // Second project cannot overlap first external project's dataDir
    expect(() =>
      manager.optInExternalProject({
        projectId: 'admin-web',
        designSystemId: 'admin-ds',
        enabled: true,
        dataDir: '/var/dss/external/shop-web',
        permissions: { ...DEFAULT_EXTERNAL_PROJECT_PERMISSIONS, readTelemetry: true },
        allowedPaths: ['src'],
      }),
    ).toThrow(ScopeIsolationError);

    // Opt-out immediately disables Scope B again
    expect(manager.optOutExternalProject('shop-web')).toBe(true);
    expect(manager.isExternalProjectEnabled('shop-web')).toBe(false);
    expect(() =>
      manager.assertScopeActionAllowed({
        scope: 'external-design-system-self-improvement',
        projectId: 'shop-web',
      }),
    ).toThrow(ExternalProjectNotOptedInError);
  });
});

import {
  analyzeImpact,
  ChangeDetector,
  invalidateEvidence,
  TripleGraphStore,
  type ChangeEvent,
  type GraphDocument,
  type GraphNode,
  type GraphUrn,
  type KnowledgeCatalog,
  type KnowledgePatternEntry,
} from '@dss/core-graph';
import type {
  AnalyzedComponentRecord,
  LibraryAnalysisResult,
} from './types.js';

export type SemverBump = 'patch' | 'minor' | 'major';

export interface ComponentDiffEntry {
  componentName: string;
  changeKind: 'added' | 'removed' | 'modified';
  apiChanges: string[];
  a11yChanges: string[];
  behaviorChanges: string[];
  stylingChanges: string[];
}

export interface LibraryUpdateDiff {
  sourceId: string;
  libraryName: string;
  previousCommitSha: string;
  currentCommitSha: string;
  commitChanged: boolean;
  licenseChanged: boolean;
  previousLicense: string;
  currentLicense: string;
  redistributionDowngraded: boolean;
  componentDiffs: ComponentDiffEntry[];
  conflicts: string[];
  affectedPatternIds: string[];
}

export interface KnowledgeUpdatePlan {
  fromVersion: string;
  toVersion: string;
  detectedAt: string;
  changedSources: LibraryUpdateDiff[];
  unchangedSources: string[];
  changeEvents: ChangeEvent[];
  flaggedPatternUrns: GraphUrn[];
  flaggedPatternIds: string[];
  unaffectedPatternIds: string[];
  invalidatedEvidenceUrns: GraphUrn[];
  conflicts: string[];
  requiresRevalidation: boolean;
}

export interface VersionedKnowledgeReleaseResult {
  previousVersion: string;
  newVersion: string;
  preservedPreviousVersion: string;
  plan: KnowledgeUpdatePlan;
  updatedGraph: GraphDocument;
  updatedCatalog: KnowledgeCatalog;
}

export function bumpSemver(version: string, bump: SemverBump = 'patch'): string {
  const clean = version.replace(/^v/i, '');
  const parts = clean.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n) || n < 0)) {
    throw new Error(`Invalid semantic version "${version}". Expected MAJOR.MINOR.PATCH.`);
  }
  const [major, minor, patch] = parts as [number, number, number];
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function diffStringSets(
  before: readonly string[],
  after: readonly string[],
  label: string,
): string[] {
  const prevSet = new Set(before);
  const nextSet = new Set(after);
  const changes: string[] = [];
  for (const item of [...nextSet].sort()) {
    if (!prevSet.has(item)) {
      changes.push(`added ${label}: ${item}`);
    }
  }
  for (const item of [...prevSet].sort()) {
    if (!nextSet.has(item)) {
      changes.push(`removed ${label}: ${item}`);
    }
  }
  return changes;
}

function diffComponent(
  prev: AnalyzedComponentRecord,
  next: AnalyzedComponentRecord,
): ComponentDiffEntry | null {
  const apiChanges = [
    ...diffStringSets(prev.exportedSymbols, next.exportedSymbols, 'export'),
    ...diffStringSets(prev.propsDetected, next.propsDetected, 'prop'),
    ...diffStringSets(prev.variantProps, next.variantProps, 'variant'),
    ...diffStringSets(prev.sizeTokens, next.sizeTokens, 'size'),
  ];
  const a11yChanges = [
    ...diffStringSets(prev.ariaAttributes, next.ariaAttributes, 'aria'),
    ...diffStringSets(prev.keyboardInteractions, next.keyboardInteractions, 'keyboard'),
  ];
  const behaviorChanges = [
    ...diffStringSets(prev.stateHooks, next.stateHooks, 'stateHook'),
  ];
  if (prev.supportsLoading !== next.supportsLoading) {
    behaviorChanges.push(
      `loading support changed (${String(prev.supportsLoading)} -> ${String(next.supportsLoading)})`,
    );
  }
  if (prev.supportsAsChildOrPolymorphic !== next.supportsAsChildOrPolymorphic) {
    behaviorChanges.push(
      `polymorphic composition changed (${String(prev.supportsAsChildOrPolymorphic)} -> ${String(next.supportsAsChildOrPolymorphic)})`,
    );
  }
  const stylingChanges = diffStringSets(
    prev.stylingMechanisms,
    next.stylingMechanisms,
    'styling',
  );

  if (
    apiChanges.length === 0 &&
    a11yChanges.length === 0 &&
    behaviorChanges.length === 0 &&
    stylingChanges.length === 0
  ) {
    return null;
  }

  return {
    componentName: next.canonicalName,
    changeKind: 'modified',
    apiChanges,
    a11yChanges,
    behaviorChanges,
    stylingChanges,
  };
}

export function diffLibraryAnalyses(
  previous: LibraryAnalysisResult,
  current: LibraryAnalysisResult,
  existingPatterns: readonly KnowledgePatternEntry[] = [],
): LibraryUpdateDiff {
  const commitChanged = previous.commitSha !== current.commitSha;
  const licenseChanged =
    previous.license.spdxId !== current.license.spdxId ||
    previous.redistributable !== current.redistributable;
  const redistributionDowngraded =
    previous.redistributable && !current.redistributable;

  const prevComps = new Map(
    previous.components.map((c) => [c.canonicalName.toLowerCase(), c]),
  );
  const nextComps = new Map(
    current.components.map((c) => [c.canonicalName.toLowerCase(), c]),
  );

  const componentDiffs: ComponentDiffEntry[] = [];
  const conflicts: string[] = [];

  for (const key of [...new Set([...prevComps.keys(), ...nextComps.keys()])].sort()) {
    const prev = prevComps.get(key);
    const next = nextComps.get(key);
    if (!prev && next) {
      componentDiffs.push({
        componentName: next.canonicalName,
        changeKind: 'added',
        apiChanges: next.propsDetected.map((p) => `added prop: ${p}`),
        a11yChanges: next.ariaAttributes.map((a) => `added aria: ${a}`),
        behaviorChanges: next.stateHooks.map((h) => `added stateHook: ${h}`),
        stylingChanges: next.stylingMechanisms.map((s) => `added styling: ${s}`),
      });
    } else if (prev && !next) {
      componentDiffs.push({
        componentName: prev.canonicalName,
        changeKind: 'removed',
        apiChanges: [`component removed: ${prev.canonicalName}`],
        a11yChanges: [],
        behaviorChanges: [],
        stylingChanges: [],
      });
      conflicts.push(
        `Component "${prev.canonicalName}" removed in ${current.sourceId}@${current.commitSha.slice(0, 8)}`,
      );
    } else if (prev && next) {
      const diff = diffComponent(prev, next);
      if (diff) {
        componentDiffs.push(diff);
        if (diff.a11yChanges.some((c) => c.startsWith('removed '))) {
          conflicts.push(
            `Accessibility regression signal in ${current.sourceId} ${next.canonicalName}: ${diff.a11yChanges.filter((c) => c.startsWith('removed ')).join(', ')}`,
          );
        }
      }
    }
  }

  if (redistributionDowngraded) {
    conflicts.push(
      `License redistribution downgraded for ${current.sourceId} (${previous.license.spdxId} -> ${current.license.spdxId}); derived knowledge must be re-reviewed and restricted.`,
    );
  }

  const changedComponentNames = new Set(
    componentDiffs.map((d) => d.componentName.toLowerCase()),
  );

  const affectedPatternIds = existingPatterns
    .filter((pattern) => {
      if (!pattern.sourceIds.includes(current.sourceId)) return false;
      if (redistributionDowngraded || licenseChanged) return true;
      if (changedComponentNames.size === 0) return commitChanged;
      const tagsLower = new Set(pattern.tags.map((t) => t.toLowerCase()));
      for (const compName of changedComponentNames) {
        if (tagsLower.has(compName) || pattern.id.toLowerCase().includes(compName)) {
          return true;
        }
      }
      // Architecture / global source patterns depend on overall library commit
      return (
        tagsLower.has('architecture') ||
        tagsLower.has('global') ||
        tagsLower.has(current.sourceId.toLowerCase())
      );
    })
    .map((p) => p.id)
    .sort();

  return {
    sourceId: current.sourceId,
    libraryName: current.name,
    previousCommitSha: previous.commitSha,
    currentCommitSha: current.commitSha,
    commitChanged,
    licenseChanged,
    previousLicense: previous.license.spdxId,
    currentLicense: current.license.spdxId,
    redistributionDowngraded,
    componentDiffs,
    conflicts,
    affectedPatternIds,
  };
}

export function planKnowledgeUpdate(params: {
  previousVersion: string;
  previousAnalyses: readonly LibraryAnalysisResult[];
  currentAnalyses: readonly LibraryAnalysisResult[];
  previousCatalog: KnowledgeCatalog;
  graphStore: TripleGraphStore;
  bump?: SemverBump;
  nextVersion?: string;
  now?: () => string;
}): KnowledgeUpdatePlan {
  const detectedAt = (params.now ?? (() => new Date().toISOString()))();
  const prevBySource = new Map(params.previousAnalyses.map((a) => [a.sourceId, a]));
  const currBySource = new Map(params.currentAnalyses.map((a) => [a.sourceId, a]));

  const allPatterns = [
    ...params.previousCatalog.patterns,
    ...params.previousCatalog.antiPatterns,
  ];
  const detector = new ChangeDetector();
  const changedSources: LibraryUpdateDiff[] = [];
  const unchangedSources: string[] = [];
  const changedOriginUrns = new Set<GraphUrn>();
  const flaggedPatternIdSet = new Set<string>();
  const allConflicts: string[] = [];

  for (const sourceId of [...new Set([...prevBySource.keys(), ...currBySource.keys()])].sort()) {
    const prev = prevBySource.get(sourceId);
    const curr = currBySource.get(sourceId);

    if (!prev || !curr) {
      const target = curr ?? prev;
      if (!target) continue;
      const sourceNodes = params.graphStore
        .listNodes({ scope: 'knowledge', kind: 'BenchmarkSource' })
        .filter((n) => n.slug === sourceId);
      for (const node of sourceNodes) {
        changedOriginUrns.add(node.id);
      }
      detector.recordEvent({
        channel: 'external-library',
        kind: !prev ? 'added' : 'deleted',
        actor: 'benchmark-update-tracker',
        timestamp: detectedAt,
        targetUrns: sourceNodes.map((n) => n.id),
        beforeHash: prev?.commitSha,
        afterHash: curr?.commitSha,
        summary: `Benchmark source "${sourceId}" ${!prev ? 'added' : 'removed'}`,
      });
      changedSources.push({
        sourceId,
        libraryName: target.name,
        previousCommitSha: prev?.commitSha ?? 'none',
        currentCommitSha: curr?.commitSha ?? 'removed',
        commitChanged: true,
        licenseChanged: true,
        previousLicense: prev?.license.spdxId ?? 'none',
        currentLicense: curr?.license.spdxId ?? 'removed',
        redistributionDowngraded: Boolean(prev?.redistributable && !curr),
        componentDiffs: [],
        conflicts: !curr ? [`Benchmark source "${sourceId}" was removed.`] : [],
        affectedPatternIds: allPatterns
          .filter((p) => p.sourceIds.includes(sourceId))
          .map((p) => p.id),
      });
      for (const p of allPatterns.filter((pat) => pat.sourceIds.includes(sourceId))) {
        flaggedPatternIdSet.add(p.id);
      }
      continue;
    }

    const diff = diffLibraryAnalyses(prev, curr, allPatterns);
    const hasMeaningfulChange =
      diff.commitChanged || diff.licenseChanged || diff.componentDiffs.length > 0;

    if (!hasMeaningfulChange) {
      unchangedSources.push(sourceId);
      continue;
    }

    changedSources.push(diff);
    allConflicts.push(...diff.conflicts);
    for (const id of diff.affectedPatternIds) {
      flaggedPatternIdSet.add(id);
    }

    const sourceNodes = params.graphStore
      .listNodes({ scope: 'knowledge', kind: 'BenchmarkSource' })
      .filter((n) => n.slug === sourceId);
    for (const node of sourceNodes) {
      changedOriginUrns.add(node.id);
    }

    detector.recordEvent({
      channel: 'external-library',
      kind: 'updated',
      actor: 'benchmark-update-tracker',
      timestamp: detectedAt,
      targetUrns: sourceNodes.map((n) => n.id),
      beforeHash: prev.commitSha,
      afterHash: curr.commitSha,
      summary: `Upstream ${sourceId} changed (${prev.commitSha.slice(0, 8)} -> ${curr.commitSha.slice(0, 8)}), ${diff.componentDiffs.length} component diff(s)`,
      metadata: {
        sourceId,
        componentChanges: diff.componentDiffs.length,
        conflicts: diff.conflicts.length,
      },
    });
  }

  // Use @dss/core-graph impact engine to compute selectively impacted pattern URNs & evidence invalidation
  const flaggedPatternUrns = new Set<GraphUrn>();
  const invalidatedEvidenceUrns = new Set<GraphUrn>();

  if (changedOriginUrns.size > 0) {
    const origins = [...changedOriginUrns];
    const impact = analyzeImpact(params.graphStore, origins);
    for (const urn of impact.allImpactedUrns) {
      const node = params.graphStore.getNode(urn);
      if (node && (node.kind === 'KnowledgePattern' || node.kind === 'AntiPattern')) {
        flaggedPatternUrns.add(urn);
        flaggedPatternIdSet.add(node.slug);
      }
    }
    const inv = invalidateEvidence(params.graphStore, origins, {
      reason: `Upstream benchmark update from ${params.previousVersion}`,
      timestamp: detectedAt,
    });
    for (const evUrn of inv.invalidatedUrns) {
      invalidatedEvidenceUrns.add(evUrn);
    }
  }

  // Also map flaggedPatternIds directly to their graph nodes if present
  for (const node of params.graphStore.listNodes({ scope: 'knowledge' })) {
    if (
      (node.kind === 'KnowledgePattern' || node.kind === 'AntiPattern') &&
      flaggedPatternIdSet.has(node.slug)
    ) {
      flaggedPatternUrns.add(node.id);
    }
  }

  const flaggedPatternIds = [...flaggedPatternIdSet].sort();
  const unaffectedPatternIds = allPatterns
    .map((p) => p.id)
    .filter((id) => !flaggedPatternIdSet.has(id))
    .sort();

  const inferredBump: SemverBump =
    params.bump ??
    (allConflicts.length > 0
      ? 'minor'
      : changedSources.some((s) =>
            s.componentDiffs.some((d) => d.changeKind === 'added'),
          )
        ? 'minor'
        : 'patch');

  const toVersion =
    params.nextVersion ??
    (changedSources.length > 0
      ? bumpSemver(params.previousVersion, inferredBump)
      : params.previousVersion);

  return {
    fromVersion: params.previousVersion,
    toVersion,
    detectedAt,
    changedSources,
    unchangedSources: unchangedSources.sort(),
    changeEvents: detector.getHistory(),
    flaggedPatternUrns: [...flaggedPatternUrns].sort((a, b) => a.localeCompare(b)),
    flaggedPatternIds,
    unaffectedPatternIds,
    invalidatedEvidenceUrns: [...invalidatedEvidenceUrns].sort((a, b) =>
      a.localeCompare(b),
    ),
    conflicts: allConflicts,
    requiresRevalidation: changedSources.length > 0,
  };
}

export function applySelectiveRevalidation(params: {
  plan: KnowledgeUpdatePlan;
  previousCatalog: KnowledgeCatalog;
  graphStore: TripleGraphStore;
  revalidatedPatternIds?: readonly string[];
  now?: () => string;
}): VersionedKnowledgeReleaseResult {
  const timestamp = (params.now ?? (() => new Date().toISOString()))();
  const flaggedSet = new Set(params.plan.flaggedPatternIds);
  const revalidatedSet = new Set(params.revalidatedPatternIds ?? []);

  // Clone store into a fresh store for the new version so the caller's old snapshot isn't mutated destructively
  const nextStore = TripleGraphStore.fromJSON(params.graphStore.toBundle());
  nextStore.setScopeVersion('knowledge', params.plan.toVersion);
  nextStore.setScopeMetadata('knowledge', { generatedAt: timestamp });

  for (const node of nextStore.listNodes({ scope: 'knowledge' })) {
    if (node.kind !== 'KnowledgePattern' && node.kind !== 'AntiPattern') continue;
    const isFlagged =
      flaggedSet.has(node.slug) || params.plan.flaggedPatternUrns.includes(node.id);
    if (!isFlagged) continue;
    const nextStatus = revalidatedSet.has(node.slug) ? 'verified' : 'stale';
    const updatedNode: GraphNode = {
      ...node,
      status: nextStatus,
      updatedAt: timestamp,
      metadata: {
        ...node.metadata,
        revalidationRequired: nextStatus === 'stale',
        lastUpdateFromVersion: params.plan.fromVersion,
      },
    };
    nextStore.upsertNode(updatedNode);
  }

  const updatePattern = (entry: KnowledgePatternEntry): KnowledgePatternEntry => {
    if (!flaggedSet.has(entry.id)) {
      return { ...entry };
    }
    return {
      ...entry,
      verified: revalidatedSet.has(entry.id),
    };
  };

  const commitBySource = new Map(
    params.plan.changedSources.map((s) => [s.sourceId, s.currentCommitSha]),
  );
  const licenseBySource = new Map(
    params.plan.changedSources.map((s) => [s.sourceId, s]),
  );

  const updatedCatalog: KnowledgeCatalog = {
    version: params.plan.toVersion,
    generatedAt: timestamp,
    sources: params.previousCatalog.sources.map((src) => {
      const nextCommit = commitBySource.get(src.id);
      const diff = licenseBySource.get(src.id);
      return {
        ...src,
        version: nextCommit ? nextCommit.slice(0, 12) : src.version,
        license: diff ? diff.currentLicense : src.license,
        redistributable: diff?.redistributionDowngraded ? false : src.redistributable,
        analyzedAt: nextCommit ? timestamp : src.analyzedAt,
      };
    }),
    patterns: params.previousCatalog.patterns.map(updatePattern),
    antiPatterns: params.previousCatalog.antiPatterns.map(updatePattern),
    decisions: params.previousCatalog.decisions.map((d) => ({ ...d })),
  };

  return {
    previousVersion: params.plan.fromVersion,
    newVersion: params.plan.toVersion,
    preservedPreviousVersion: params.plan.fromVersion,
    plan: params.plan,
    updatedGraph: nextStore.getScopeGraph('knowledge'),
    updatedCatalog,
  };
}

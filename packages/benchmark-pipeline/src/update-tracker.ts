import {
  analyzeImpact,
  ChangeDetector,
  formatGraphUrn,
  hashContent,
  invalidateEvidence,
  TripleGraphStore,
  type BenchmarkSourceSummary,
  type ChangeEvent,
  type DecisionRationale,
  type GraphDocument,
  type GraphNode,
  type GraphUrn,
  type KnowledgeCatalog,
  type KnowledgePatternEntry,
} from '@dss/core-graph';
import { buildCrossComparisonReport } from './cross-compare.js';
import { scanKnowledgeForLeaks } from './knowledge-publisher.js';
import type {
  AnalyzedComponentRecord,
  CrossComparisonReport,
  LeakScanResult,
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
  updatedComparisons?: CrossComparisonReport;
  leakScan: LeakScanResult;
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

function decisionSourceMatchesId(
  sourceRef: string,
  sourceId: string,
  repoOrUrl?: string,
): boolean {
  const ref = sourceRef.trim();
  if (!ref) return false;
  if (ref === sourceId || ref.startsWith(`${sourceId}@`)) return true;
  if (repoOrUrl && (ref === repoOrUrl || ref.startsWith(`${repoOrUrl}@`))) {
    return true;
  }
  return false;
}

function pruneDecisionForDowngradedSources(
  decision: DecisionRationale,
  downgradedSources: ReadonlyMap<string, { repoOrUrl?: string }>,
): DecisionRationale | null {
  if (downgradedSources.size === 0) return { ...decision };

  const refs = decision.sources ?? [];
  if (refs.length > 0) {
    const remaining = refs.filter((ref) => {
      for (const [sid, meta] of downgradedSources.entries()) {
        if (decisionSourceMatchesId(ref, sid, meta.repoOrUrl)) {
          return false;
        }
      }
      return true;
    });
    if (remaining.length === 0) {
      return null;
    }
    return {
      ...decision,
      sources: remaining,
    };
  }

  for (const sid of downgradedSources.keys()) {
    if (
      decision.id === `dec-${sid}` ||
      decision.id === `dec-benchmark-${sid}` ||
      decision.id.endsWith(`-${sid}`)
    ) {
      return null;
    }
  }
  return { ...decision };
}

function pruneComparisonsForDowngradedSources(
  previousComparisons: CrossComparisonReport,
  downgradedSourceIds: ReadonlySet<string>,
  newVersion: string,
  timestamp: string,
  currentAnalyses?: readonly LibraryAnalysisResult[],
): CrossComparisonReport {
  // If full currentAnalyses are provided and cover all sources, build fresh comparisons
  // with downgraded sources removed from cells and recommendations.
  if (currentAnalyses && currentAnalyses.length > 0) {
    const filteredAnalyses = currentAnalyses.filter(
      (a) => !downgradedSourceIds.has(a.sourceId),
    );
    return buildCrossComparisonReport(filteredAnalyses, {
      version: newVersion,
      now: () => timestamp,
    });
  }

  const comparisons = previousComparisons.comparisons.map((comp) => {
    const libraries = comp.libraries.filter(
      (cell) => !downgradedSourceIds.has(cell.sourceId),
    );
    const purposeRecommendations = comp.purposeRecommendations.map((rec) => ({
      ...rec,
      recommendedSources: rec.recommendedSources.filter(
        (sid) => !downgradedSourceIds.has(sid),
      ),
    }));
    const supported = libraries.filter((c) => c.supported);
    const supportedNames = supported.map((c) => c.libraryName).join(', ') || 'None';
    const polymorphicCount = supported.filter((c) =>
      c.axes.apiDesign.toLowerCase().includes('polymorphic'),
    ).length;
    const withSizes = supported.filter((c) =>
      c.axes.sizeScale.toLowerCase().includes('explicit size tokens'),
    );
    const withLoading = supported.filter((c) =>
      c.axes.loadingFeedback.toLowerCase().includes('explicit loading'),
    );

    return {
      ...comp,
      libraries,
      axisHighlights: {
        ...comp.axisHighlights,
        apiDesign: `${supported.length} redistributable library(ies) implement ${comp.component} (${supportedNames}); ${polymorphicCount} expose polymorphic/slot delegation.`,
        sizeScale:
          withSizes.length > 0
            ? `Explicit size scales detected in ${withSizes.map((c) => c.libraryName).join(', ')}.`
            : 'Sizing primarily delegated to consumer tokens or utility classes.',
        loadingFeedback:
          withLoading.length > 0
            ? `Explicit loading feedback signals observed in ${withLoading.map((c) => c.libraryName).join(', ')}.`
            : 'Loading feedback is generally composed via external spinner/aria-busy wrappers.',
      },
      purposeRecommendations,
    };
  });

  const overallRecommendations = previousComparisons.overallRecommendations.map((rec) => ({
    ...rec,
    recommendedSources: rec.recommendedSources.filter(
      (sid) => !downgradedSourceIds.has(sid),
    ),
  }));

  return {
    ...previousComparisons,
    version: newVersion,
    generatedAt: timestamp,
    comparisons,
    overallRecommendations,
  };
}

export function applySelectiveRevalidation(params: {
  plan: KnowledgeUpdatePlan;
  previousCatalog: KnowledgeCatalog;
  graphStore: TripleGraphStore;
  revalidatedPatternIds?: readonly string[];
  currentAnalyses?: readonly LibraryAnalysisResult[];
  previousComparisons?: CrossComparisonReport;
  throwOnLeak?: boolean;
  now?: () => string;
}): VersionedKnowledgeReleaseResult {
  const timestamp = (params.now ?? (() => new Date().toISOString()))();
  const version = params.plan.toVersion;
  const flaggedSet = new Set(params.plan.flaggedPatternIds);
  const revalidatedSet = new Set(params.revalidatedPatternIds ?? []);

  const currBySource = new Map(
    (params.currentAnalyses ?? []).map((a) => [a.sourceId, a]),
  );
  const diffBySource = new Map(
    params.plan.changedSources.map((s) => [s.sourceId, s]),
  );

  // Determine sources whose license downgraded to redistributable: false
  const downgradedSources = new Map<string, { repoOrUrl?: string }>();
  const nonRedistributableSourceIds = new Set<string>();

  for (const prevSrc of params.previousCatalog.sources) {
    const diff = diffBySource.get(prevSrc.id);
    const curr = currBySource.get(prevSrc.id);
    const isNowRedistributable =
      curr !== undefined
        ? curr.redistributable
        : diff?.redistributionDowngraded
          ? false
          : prevSrc.redistributable;

    if (!isNowRedistributable) {
      nonRedistributableSourceIds.add(prevSrc.id);
      if (prevSrc.redistributable || diff?.redistributionDowngraded) {
        downgradedSources.set(prevSrc.id, {
          repoOrUrl: curr?.repoOrUrl ?? prevSrc.repoOrUrl,
        });
      }
    }
  }

  for (const diff of params.plan.changedSources) {
    if (diff.redistributionDowngraded) {
      nonRedistributableSourceIds.add(diff.sourceId);
      if (!downgradedSources.has(diff.sourceId)) {
        const curr = currBySource.get(diff.sourceId);
        downgradedSources.set(diff.sourceId, { repoOrUrl: curr?.repoOrUrl });
      }
    }
  }

  for (const curr of params.currentAnalyses ?? []) {
    if (!curr.redistributable) {
      nonRedistributableSourceIds.add(curr.sourceId);
    }
  }

  // Clone store into a fresh store for the new version so the caller's old snapshot isn't mutated destructively
  const nextStore = TripleGraphStore.fromJSON(params.graphStore.toBundle());
  nextStore.setScopeVersion('knowledge', version);
  nextStore.setScopeMetadata('knowledge', { generatedAt: timestamp });

  // Update existing catalog sources, clearing componentsAnalyzed when downgraded
  const existingSourceIds = new Set<string>();
  const updatedSources: BenchmarkSourceSummary[] = params.previousCatalog.sources.map((src) => {
    existingSourceIds.add(src.id);
    const diff = diffBySource.get(src.id);
    const curr = currBySource.get(src.id);
    const nextCommit = curr?.commitSha ?? diff?.currentCommitSha;
    const isRedistributable = !nonRedistributableSourceIds.has(src.id);

    const updatedVersion = nextCommit
      ? nextCommit === 'reference-only'
        ? 'reference-only'
        : nextCommit.slice(0, 12)
      : src.version;

    return {
      ...src,
      version: updatedVersion,
      license: curr?.license.spdxId ?? diff?.currentLicense ?? src.license,
      redistributable: isRedistributable,
      componentsAnalyzed: isRedistributable
        ? curr
          ? curr.components.map((c) => c.canonicalName)
          : [...src.componentsAnalyzed]
        : [],
      analyzedAt: curr?.analyzedAt ?? (nextCommit ? timestamp : src.analyzedAt),
      summary: curr?.summary ?? src.summary,
    };
  });

  // Update BenchmarkSource graph nodes for downgraded sources
  const downgradedSourceUrns = new Set<GraphUrn>();
  for (const node of nextStore.listNodes({ scope: 'knowledge', kind: 'BenchmarkSource' })) {
    const srcId =
      typeof node.metadata?.['sourceId'] === 'string'
        ? node.metadata['sourceId']
        : node.slug;
    if (nonRedistributableSourceIds.has(srcId)) {
      downgradedSourceUrns.add(node.id);
      const curr = currBySource.get(srcId);
      const diff = diffBySource.get(srcId);
      nextStore.upsertNode({
        ...node,
        updatedAt: timestamp,
        tags: (node.tags ?? [])
          .filter((t) => t !== 'redistributable')
          .concat((node.tags ?? []).includes('restricted') ? [] : ['restricted']),
        metadata: {
          ...node.metadata,
          license: curr?.license.spdxId ?? diff?.currentLicense ?? node.metadata?.['license'],
          redistributable: false,
          componentsAnalyzed: [],
        },
      });
    }
  }

  // Prune existing patterns & anti-patterns derived from non-redistributable/downgraded sources
  const pruneAndUpdatePattern = (
    entry: KnowledgePatternEntry,
  ): KnowledgePatternEntry | null => {
    const remainingSourceIds = entry.sourceIds.filter(
      (sid) => !nonRedistributableSourceIds.has(sid),
    );
    if (remainingSourceIds.length === 0) {
      return null;
    }
    const wasPruned = remainingSourceIds.length < entry.sourceIds.length;
    const isFlagged = flaggedSet.has(entry.id) || wasPruned;
    return {
      ...entry,
      sourceIds: remainingSourceIds,
      verified: isFlagged ? revalidatedSet.has(entry.id) : entry.verified,
    };
  };

  const keptPatternMap = new Map<string, KnowledgePatternEntry>();
  const keptAntiPatternMap = new Map<string, KnowledgePatternEntry>();

  for (const pat of params.previousCatalog.patterns) {
    const nextPat = pruneAndUpdatePattern(pat);
    if (nextPat) {
      keptPatternMap.set(nextPat.id, nextPat);
    }
  }
  for (const anti of params.previousCatalog.antiPatterns) {
    const nextAnti = pruneAndUpdatePattern(anti);
    if (nextAnti) {
      keptAntiPatternMap.set(nextAnti.id, nextAnti);
    }
  }

  // Sync pattern & anti-pattern nodes in graph store (remove deleted, prune edges & update remaining)
  for (const node of nextStore.listNodes({ scope: 'knowledge' })) {
    if (node.kind !== 'KnowledgePattern' && node.kind !== 'AntiPattern') continue;
    const kept =
      node.kind === 'KnowledgePattern'
        ? keptPatternMap.get(node.slug)
        : keptAntiPatternMap.get(node.slug);

    if (!kept) {
      // Pattern was deleted (0 redistributable sources left) -> remove from graph store
      nextStore.removeNode(node.id);
      continue;
    }

    // Prune derives_from edges pointing to downgraded/non-redistributable sources
    for (const edge of nextStore.listEdges({ source: node.id, relation: 'derives_from' })) {
      if (downgradedSourceUrns.has(edge.target)) {
        nextStore.removeEdge(edge.id);
      }
    }

    const isFlagged =
      flaggedSet.has(node.slug) || params.plan.flaggedPatternUrns.includes(node.id);
    const nextStatus = isFlagged
      ? revalidatedSet.has(node.slug)
        ? 'verified'
        : 'stale'
      : node.status;

    const updatedNode: GraphNode = {
      ...node,
      status: nextStatus,
      updatedAt: timestamp,
      metadata: {
        ...node.metadata,
        sourceIds: kept.sourceIds,
        revalidationRequired: nextStatus === 'stale',
        lastUpdateFromVersion: params.plan.fromVersion,
      },
    };
    nextStore.upsertNode(updatedNode);
  }

  // Prune decisions exclusively derived from downgraded sources
  const updatedDecisions: DecisionRationale[] = [];
  const decisionIds = new Set<string>();
  for (const dec of params.previousCatalog.decisions) {
    const pruned = pruneDecisionForDowngradedSources(dec, downgradedSources);
    if (pruned) {
      updatedDecisions.push(pruned);
      decisionIds.add(pruned.id);
    }
  }

  // Ingest newly introduced sources (and patterns/anti-patterns/decisions for redistributable sources) from currentAnalyses
  const sourceUrnById = new Map<string, GraphUrn>();
  for (const node of nextStore.listNodes({ scope: 'knowledge', kind: 'BenchmarkSource' })) {
    const sid =
      typeof node.metadata?.['sourceId'] === 'string'
        ? node.metadata['sourceId']
        : node.slug;
    sourceUrnById.set(sid, node.id);
  }

  for (const lib of [...(params.currentAnalyses ?? [])].sort((a, b) =>
    a.sourceId.localeCompare(b.sourceId),
  )) {
    const isNewSource = !existingSourceIds.has(lib.sourceId);
    if (isNewSource) {
      const sourceUrn = formatGraphUrn({
        scope: 'knowledge',
        kind: 'BenchmarkSource',
        slug: lib.slug,
        version,
      });
      sourceUrnById.set(lib.sourceId, sourceUrn);
      updatedSources.push({
        id: lib.sourceId,
        name: lib.name,
        kind: lib.kind,
        repoOrUrl: lib.repoOrUrl,
        version: lib.commitSha === 'reference-only' ? 'reference-only' : lib.commitSha.slice(0, 12),
        license: lib.license.spdxId,
        redistributable: lib.redistributable,
        visibility: lib.visibility,
        analyzedAt: lib.analyzedAt,
        componentsAnalyzed: lib.redistributable
          ? lib.components.map((c) => c.canonicalName)
          : [],
        summary: lib.summary,
        urn: sourceUrn,
      });
      nextStore.upsertNode({
        id: sourceUrn,
        scope: 'knowledge',
        kind: 'BenchmarkSource',
        slug: lib.slug,
        version,
        title: lib.name,
        summary: lib.summary,
        status: 'verified',
        sourcePath: `docs/benchmarks/libraries/${lib.slug}.md`,
        sha256: hashContent(`${lib.sourceId}:${lib.commitSha}:${lib.license.spdxId}`),
        tags: [lib.category, lib.license.spdxId, lib.redistributable ? 'redistributable' : 'restricted'],
        metadata: {
          sourceId: lib.sourceId,
          repoOrUrl: lib.repoOrUrl,
          commitSha: lib.commitSha,
          branch: lib.branch,
          license: lib.license.spdxId,
          licenseClassification: lib.license.classification,
          redistributable: lib.redistributable,
          visibility: lib.visibility,
          componentsAnalyzed: lib.redistributable
            ? lib.components.map((c) => c.canonicalName)
            : [],
        },
        createdAt: lib.analyzedAt,
        updatedAt: lib.analyzedAt,
      });
    }

    if (lib.redistributable) {
      const srcUrn = sourceUrnById.get(lib.sourceId);
      for (const pat of lib.patterns) {
        if (keptPatternMap.has(pat.id)) continue;
        const patUrn = formatGraphUrn({
          scope: 'knowledge',
          kind: 'KnowledgePattern',
          slug: pat.id,
          version,
        });
        const nextPat: KnowledgePatternEntry = { ...pat, urn: patUrn };
        keptPatternMap.set(pat.id, nextPat);
        nextStore.upsertNode({
          id: patUrn,
          scope: 'knowledge',
          kind: 'KnowledgePattern',
          slug: pat.id,
          version,
          title: pat.title,
          summary: pat.summary,
          status: pat.verified ? 'verified' : 'stale',
          tags: pat.tags,
          metadata: {
            category: pat.category,
            visibility: pat.visibility,
            sourceIds: pat.sourceIds,
          },
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        if (srcUrn) {
          nextStore.addEdge({
            source: patUrn,
            relation: 'derives_from',
            target: srcUrn,
            createdAt: timestamp,
          });
        }
      }

      for (const anti of lib.antiPatterns) {
        if (keptAntiPatternMap.has(anti.id)) continue;
        const antiUrn = formatGraphUrn({
          scope: 'knowledge',
          kind: 'AntiPattern',
          slug: anti.id,
          version,
        });
        const nextAnti: KnowledgePatternEntry = { ...anti, urn: antiUrn };
        keptAntiPatternMap.set(anti.id, nextAnti);
        nextStore.upsertNode({
          id: antiUrn,
          scope: 'knowledge',
          kind: 'AntiPattern',
          slug: anti.id,
          version,
          title: anti.title,
          summary: anti.summary,
          status: anti.verified ? 'verified' : 'stale',
          tags: anti.tags,
          metadata: {
            category: anti.category,
            visibility: anti.visibility,
            sourceIds: anti.sourceIds,
          },
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        if (srcUrn) {
          nextStore.addEdge({
            source: antiUrn,
            relation: 'derives_from',
            target: srcUrn,
            createdAt: timestamp,
          });
        }
      }

      if (isNewSource) {
        for (const dec of lib.decisions) {
          if (decisionIds.has(dec.id)) continue;
          decisionIds.add(dec.id);
          updatedDecisions.push({
            ...dec,
            decisionUrn: formatGraphUrn({
              scope: 'knowledge',
              kind: 'DesignDecision',
              slug: dec.id,
              version,
            }),
          });
        }
      }
    }
  }

  updatedSources.sort((a, b) => a.id.localeCompare(b.id));
  const updatedPatterns = [...keptPatternMap.values()].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const updatedAntiPatterns = [...keptAntiPatternMap.values()].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  updatedDecisions.sort((a, b) => a.id.localeCompare(b.id));

  const updatedCatalog: KnowledgeCatalog = {
    version,
    generatedAt: timestamp,
    sources: updatedSources,
    patterns: updatedPatterns,
    antiPatterns: updatedAntiPatterns,
    decisions: updatedDecisions,
  };

  const updatedComparisons = params.previousComparisons
    ? pruneComparisonsForDowngradedSources(
        params.previousComparisons,
        new Set(downgradedSources.keys()),
        version,
        timestamp,
        params.currentAnalyses,
      )
    : undefined;

  const updatedGraph = nextStore.getScopeGraph('knowledge');

  const leakScan = scanKnowledgeForLeaks({
    catalog: updatedCatalog,
    graph: updatedGraph,
    comparisons: updatedComparisons,
  });

  if (!leakScan.clean && (params.throwOnLeak ?? true)) {
    throw new Error(
      `Export Leak Scanner blocked revalidated catalog (${leakScan.findings.length} finding(s)): ${leakScan.findings.map((f) => `${f.code}@${f.location}: ${f.detail}`).join('; ')}`,
    );
  }

  return {
    previousVersion: params.plan.fromVersion,
    newVersion: version,
    preservedPreviousVersion: params.plan.fromVersion,
    plan: params.plan,
    updatedGraph,
    updatedCatalog,
    updatedComparisons,
    leakScan,
  };
}

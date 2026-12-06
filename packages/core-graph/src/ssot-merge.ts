import type {
  EditChannel,
  GraphUrn,
  IncomingPropertyChange,
  MergeConflict,
  PropertyOwner,
  PropertyOwnership,
} from './contracts.js';
import type { TripleGraphStore } from './graph-store.js';
import { analyzeImpact } from './impact-engine.js';

export interface PropertyEditProposal {
  propertyPath: string;
  change: IncomingPropertyChange;
  targetUrns?: GraphUrn[];
}

export interface SsotMergeInput {
  baseProperties: Record<string, unknown>;
  ownershipRules?: PropertyOwnership[];
  proposals: PropertyEditProposal[];
  graphStore?: TripleGraphStore;
  autoResolveByExclusiveOwner?: boolean;
}

export interface AutoMergedProperty {
  propertyPath: string;
  owner: PropertyOwner;
  beforeValue: unknown;
  afterValue: unknown;
  appliedFrom: IncomingPropertyChange[];
}

export interface SsotMergeResult {
  status: 'merged' | 'conflicts';
  mergedProperties: Record<string, unknown>;
  autoMerged: AutoMergedProperty[];
  conflicts: MergeConflict[];
}

export interface ConflictResolutionInput {
  chosenValue: unknown;
  chosenActor: string;
  rationale: string;
  resolvedAt?: string;
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function escapeSegmentPattern(segmentPattern: string): string {
  return segmentPattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[^.]+');
}

export function matchesOwnershipPattern(pattern: string, propertyPath: string): boolean {
  if (!pattern || !propertyPath) return false;
  if (pattern === propertyPath) return true;
  if (!pattern.includes('*')) return false;

  if (pattern.endsWith('.*')) {
    const prefixPattern = pattern.slice(0, -2);
    if (!prefixPattern) return false;
    const prefixRegex = escapeSegmentPattern(prefixPattern);
    return new RegExp(`^${prefixRegex}\\.[^.]+(?:\\.[^.]+)*$`).test(propertyPath);
  }

  return new RegExp(`^${escapeSegmentPattern(pattern)}$`).test(propertyPath);
}

function compareWildcardSpecificity(a: PropertyOwnership, b: PropertyOwnership): number {
  const aLiteralLen = a.propertyPath.replace(/\*/g, '').length;
  const bLiteralLen = b.propertyPath.replace(/\*/g, '').length;
  if (bLiteralLen !== aLiteralLen) return bLiteralLen - aLiteralLen;

  const aWildcards = a.propertyPath.split('*').length - 1;
  const bWildcards = b.propertyPath.split('*').length - 1;
  if (aWildcards !== bWildcards) return aWildcards - bWildcards;

  return b.propertyPath.length - a.propertyPath.length;
}

export function resolvePropertyOwnership(
  propertyPath: string,
  rules: PropertyOwnership[] = [],
): PropertyOwnership {
  // Exact match takes precedence over wildcard match, then most specific pattern wins
  const exact = rules.find((r) => r.propertyPath === propertyPath);
  if (exact) return exact;

  const wildcardMatches = rules
    .filter((r) => matchesOwnershipPattern(r.propertyPath, propertyPath))
    .sort(compareWildcardSpecificity);
  if (wildcardMatches[0]) return wildcardMatches[0];

  return {
    propertyPath,
    owner: 'shared',
  };
}

function isChannelAuthorized(
  ownership: PropertyOwnership,
  channel: EditChannel,
): boolean {
  if (ownership.owner === 'shared') return true;
  if (ownership.owner === channel) return true;
  if (ownership.allowOverrideBy?.includes(channel)) return true;
  return false;
}

function computeImpactedUrns(
  proposals: PropertyEditProposal[],
  graphStore?: TripleGraphStore,
): GraphUrn[] {
  const seedUrns = new Set<GraphUrn>();
  for (const proposal of proposals) {
    for (const urn of proposal.targetUrns ?? []) {
      seedUrns.add(urn);
    }
  }
  if (!graphStore || seedUrns.size === 0) {
    return [...seedUrns].sort((a, b) => a.localeCompare(b));
  }
  const report = analyzeImpact(graphStore, [...seedUrns]);
  return [...new Set([...seedUrns, ...report.allImpactedUrns])].sort((a, b) =>
    a.localeCompare(b),
  );
}

export function mergeSpecChanges(input: SsotMergeInput): SsotMergeResult {
  const mergedProperties: Record<string, unknown> = { ...input.baseProperties };
  const autoMerged: AutoMergedProperty[] = [];
  const conflicts: MergeConflict[] = [];

  const grouped = new Map<string, PropertyEditProposal[]>();
  for (const proposal of input.proposals) {
    const list = grouped.get(proposal.propertyPath) ?? [];
    list.push(proposal);
    grouped.set(proposal.propertyPath, list);
  }

  let conflictSeq = 0;

  for (const propertyPath of [...grouped.keys()].sort()) {
    const proposals = grouped.get(propertyPath) ?? [];
    const baseValue = input.baseProperties[propertyPath];
    const ownership = resolvePropertyOwnership(propertyPath, input.ownershipRules);

    // Filter out no-op changes that equal baseValue
    const effective = proposals.filter((p) => !deepEqual(p.change.value, baseValue));
    if (effective.length === 0) continue;

    // Check unauthorized single/multi channel edits against exclusive ownership
    const unauthorized = effective.filter(
      (p) => !isChannelAuthorized(ownership, p.change.channel),
    );

    const uniqueValues: unknown[] = [];
    for (const item of effective) {
      if (!uniqueValues.some((v) => deepEqual(v, item.change.value))) {
        uniqueValues.push(item.change.value);
      }
    }

    // Case 1: All proposals agree on the exact same value
    if (uniqueValues.length === 1) {
      if (unauthorized.length > 0 && unauthorized.length === effective.length) {
        conflictSeq += 1;
        conflicts.push({
          id: `conflict_${String(conflictSeq).padStart(4, '0')}`,
          propertyPath,
          owner: ownership.owner,
          reason: 'ownership_violation',
          baseValue,
          incomingChanges: effective.map((p) => p.change),
          impactedUrns: computeImpactedUrns(effective, input.graphStore),
          status: 'unresolved',
        });
        continue;
      }
      const nextValue = uniqueValues[0];
      mergedProperties[propertyPath] = nextValue;
      autoMerged.push({
        propertyPath,
        owner: ownership.owner,
        beforeValue: baseValue,
        afterValue: nextValue,
        appliedFrom: effective.map((p) => p.change),
      });
      continue;
    }

    // Case 2: Multiple conflicting values on the same property
    if (input.autoResolveByExclusiveOwner && ownership.owner !== 'shared') {
      const ownerEdits = effective.filter((p) => p.change.channel === ownership.owner);
      const uniqueOwnerValues: unknown[] = [];
      for (const oe of ownerEdits) {
        if (!uniqueOwnerValues.some((v) => deepEqual(v, oe.change.value))) {
          uniqueOwnerValues.push(oe.change.value);
        }
      }
      if (uniqueOwnerValues.length === 1) {
        const chosen = uniqueOwnerValues[0];
        mergedProperties[propertyPath] = chosen;
        autoMerged.push({
          propertyPath,
          owner: ownership.owner,
          beforeValue: baseValue,
          afterValue: chosen,
          appliedFrom: ownerEdits.map((p) => p.change),
        });
        continue;
      }
    }

    conflictSeq += 1;
    conflicts.push({
      id: `conflict_${String(conflictSeq).padStart(4, '0')}`,
      propertyPath,
      owner: ownership.owner,
      reason: 'concurrent_edit',
      baseValue,
      incomingChanges: effective.map((p) => p.change),
      impactedUrns: computeImpactedUrns(effective, input.graphStore),
      status: 'unresolved',
    });
  }

  return {
    status: conflicts.length === 0 ? 'merged' : 'conflicts',
    mergedProperties,
    autoMerged,
    conflicts,
  };
}

export function resolveMergeConflict(
  result: SsotMergeResult,
  conflictId: string,
  resolution: ConflictResolutionInput,
): SsotMergeResult {
  const resolvedAt = resolution.resolvedAt ?? new Date().toISOString();
  let found = false;
  const nextProperties: Record<string, unknown> = { ...result.mergedProperties };

  const nextConflicts: MergeConflict[] = result.conflicts.map((conflict) => {
    if (conflict.id !== conflictId) return conflict;
    found = true;
    nextProperties[conflict.propertyPath] = resolution.chosenValue;
    return {
      ...conflict,
      status: 'resolved',
      resolution: {
        chosenValue: resolution.chosenValue,
        chosenActor: resolution.chosenActor,
        rationale: resolution.rationale,
        resolvedAt,
      },
    };
  });

  if (!found) {
    throw new Error(`Merge conflict not found: ${conflictId}`);
  }

  const remainingUnresolved = nextConflicts.some((c) => c.status === 'unresolved');

  return {
    status: remainingUnresolved ? 'conflicts' : 'merged',
    mergedProperties: nextProperties,
    autoMerged: [...result.autoMerged],
    conflicts: nextConflicts,
  };
}

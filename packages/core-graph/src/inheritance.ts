import type {
  ComponentSpec,
  DesignSystemSpec,
  InheritancePolicy,
  TokenEntry,
} from './contracts.js';

export interface InheritedSystemRecord {
  id: string;
  name: string;
  version: string;
  policy: InheritancePolicy;
  tokenOverrides: Record<string, Partial<TokenEntry>>;
  localTokens: TokenEntry[];
  componentOverrides: Record<string, Partial<ComponentSpec>>;
  localComponents: ComponentSpec[];
  appliedUpstreamPaths: string[];
  pinnedKnowledgeVersion?: string;
}

export type UpstreamChangeKind = 'added' | 'modified' | 'removed';

export interface UpstreamChangeItem {
  path: string;
  entityType: 'token' | 'component';
  entityId: string;
  kind: UpstreamChangeKind;
  beforeValue?: unknown;
  afterValue?: unknown;
  conflictsWithOverride: boolean;
  isProtected: boolean;
  isBreaking: boolean;
}

export interface UpstreamUpdatePlan {
  baseSystemId: string;
  fromVersion: string;
  toVersion: string;
  safeChanges: UpstreamChangeItem[];
  conflictingChanges: UpstreamChangeItem[];
  breakingChanges: UpstreamChangeItem[];
  allChanges: UpstreamChangeItem[];
}

export interface SelectiveUpdateSelection {
  includePaths?: string[];
  excludePaths?: string[];
  acceptConflictingPaths?: string[];
  advancePinnedVersion?: boolean;
}

export interface SelectiveUpdateResult {
  updatedChild: InheritedSystemRecord;
  effectiveSpec: DesignSystemSpec;
  appliedPaths: string[];
  skippedPaths: string[];
  preservedOverrides: string[];
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isPathProtected(changePath: string, protectedPaths: string[]): boolean {
  return protectedPaths.some((pattern) => {
    if (pattern === changePath) return true;
    if (pattern.endsWith('.*')) {
      return changePath.startsWith(pattern.slice(0, -1));
    }
    return false;
  });
}

export function createInheritedSystem(
  baseSpec: DesignSystemSpec,
  config: {
    id: string;
    name: string;
    version: string;
    protectedPaths?: string[];
    tokenOverrides?: Record<string, Partial<TokenEntry>>;
    localTokens?: TokenEntry[];
    componentOverrides?: Record<string, Partial<ComponentSpec>>;
    localComponents?: ComponentSpec[];
  },
): InheritedSystemRecord {
  return {
    id: config.id,
    name: config.name,
    version: config.version,
    policy: {
      baseSystemId: baseSpec.id,
      pinnedVersion: baseSpec.version,
      autoAcceptNonConflicting: false,
      protectedPaths: config.protectedPaths ? [...config.protectedPaths] : [],
      requireApprovalForBreaking: true,
    },
    tokenOverrides: { ...(config.tokenOverrides ?? {}) },
    localTokens: [...(config.localTokens ?? [])],
    componentOverrides: { ...(config.componentOverrides ?? {}) },
    localComponents: [...(config.localComponents ?? [])],
    appliedUpstreamPaths: [],
    pinnedKnowledgeVersion: baseSpec.knowledgeVersion,
  };
}

export function resolveEffectiveSpec(
  baseSpec: DesignSystemSpec,
  child: InheritedSystemRecord,
): DesignSystemSpec {
  const tokenMap = new Map<string, TokenEntry>();
  for (const token of baseSpec.tokens) {
    const override = child.tokenOverrides[token.id];
    tokenMap.set(token.id, override ? { ...token, ...override } : { ...token });
  }
  for (const localToken of child.localTokens) {
    tokenMap.set(localToken.id, { ...localToken });
  }

  const componentMap = new Map<string, ComponentSpec>();
  for (const comp of baseSpec.components) {
    const override = child.componentOverrides[comp.id];
    componentMap.set(comp.id, override ? { ...comp, ...override } : { ...comp });
  }
  for (const localComp of child.localComponents) {
    componentMap.set(localComp.id, { ...localComp });
  }

  return {
    ...baseSpec,
    id: child.id,
    name: child.name,
    version: child.version,
    extends: {
      baseSystemId: child.policy.baseSystemId,
      pinnedVersion: child.policy.pinnedVersion,
    },
    knowledgeVersion: child.pinnedKnowledgeVersion ?? baseSpec.knowledgeVersion,
    tokens: [...tokenMap.values()].sort((a, b) => a.id.localeCompare(b.id)),
    components: [...componentMap.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

export function planUpstreamUpdate(
  currentBaseSpec: DesignSystemSpec,
  targetBaseSpec: DesignSystemSpec,
  child: InheritedSystemRecord,
): UpstreamUpdatePlan {
  if (currentBaseSpec.id !== targetBaseSpec.id || currentBaseSpec.id !== child.policy.baseSystemId) {
    throw new Error(
      `Base system mismatch: expected ${child.policy.baseSystemId}, got ${currentBaseSpec.id} -> ${targetBaseSpec.id}`,
    );
  }

  const allChanges: UpstreamChangeItem[] = [];

  // Diff tokens
  const oldTokens = new Map(currentBaseSpec.tokens.map((t) => [t.id, t]));
  const newTokens = new Map(targetBaseSpec.tokens.map((t) => [t.id, t]));
  const tokenIds = [...new Set([...oldTokens.keys(), ...newTokens.keys()])].sort();

  for (const id of tokenIds) {
    const prev = oldTokens.get(id);
    const next = newTokens.get(id);
    if (deepEqual(prev, next)) continue;

    const changePath = `tokens.${id}`;
    const hasOverride = Object.prototype.hasOwnProperty.call(child.tokenOverrides, id);
    const isProtected = isPathProtected(changePath, child.policy.protectedPaths);
    const kind: UpstreamChangeKind = !prev ? 'added' : !next ? 'removed' : 'modified';
    const referencedByLocal = child.localComponents.some((c) => c.tokenRefs.includes(id));
    const isBreaking = kind === 'removed' && (hasOverride || referencedByLocal);

    allChanges.push({
      path: changePath,
      entityType: 'token',
      entityId: id,
      kind,
      beforeValue: prev,
      afterValue: next,
      conflictsWithOverride: hasOverride,
      isProtected,
      isBreaking,
    });
  }

  // Diff components
  const oldComps = new Map(currentBaseSpec.components.map((c) => [c.id, c]));
  const newComps = new Map(targetBaseSpec.components.map((c) => [c.id, c]));
  const compIds = [...new Set([...oldComps.keys(), ...newComps.keys()])].sort();

  for (const id of compIds) {
    const prev = oldComps.get(id);
    const next = newComps.get(id);
    if (deepEqual(prev, next)) continue;

    const changePath = `components.${id}`;
    const hasOverride = Object.prototype.hasOwnProperty.call(child.componentOverrides, id);
    const isProtected = isPathProtected(changePath, child.policy.protectedPaths);
    const kind: UpstreamChangeKind = !prev ? 'added' : !next ? 'removed' : 'modified';
    const isBreaking = kind === 'removed' && hasOverride;

    allChanges.push({
      path: changePath,
      entityType: 'component',
      entityId: id,
      kind,
      beforeValue: prev,
      afterValue: next,
      conflictsWithOverride: hasOverride,
      isProtected,
      isBreaking,
    });
  }

  const safeChanges = allChanges.filter(
    (c) => !c.conflictsWithOverride && !c.isProtected && !c.isBreaking,
  );
  const conflictingChanges = allChanges.filter(
    (c) => c.conflictsWithOverride || c.isProtected,
  );
  const breakingChanges = allChanges.filter((c) => c.isBreaking);

  return {
    baseSystemId: currentBaseSpec.id,
    fromVersion: currentBaseSpec.version,
    toVersion: targetBaseSpec.version,
    safeChanges,
    conflictingChanges,
    breakingChanges,
    allChanges,
  };
}

export function applySelectiveUpdate(
  currentBaseSpec: DesignSystemSpec,
  targetBaseSpec: DesignSystemSpec,
  child: InheritedSystemRecord,
  selection: SelectiveUpdateSelection,
): SelectiveUpdateResult {
  const plan = planUpstreamUpdate(currentBaseSpec, targetBaseSpec, child);
  const includeSet = selection.includePaths ? new Set(selection.includePaths) : null;
  const excludeSet = new Set(selection.excludePaths ?? []);
  const acceptConflictSet = new Set(selection.acceptConflictingPaths ?? []);

  const nextTokenOverrides: Record<string, Partial<TokenEntry>> = {
    ...child.tokenOverrides,
  };
  const nextComponentOverrides: Record<string, Partial<ComponentSpec>> = {
    ...child.componentOverrides,
  };
  const appliedPaths: string[] = [];
  const skippedPaths: string[] = [];
  const preservedOverrides: string[] = [];

  // Build synthetic base reflecting selective adoption while keeping skipped changes at currentBaseSpec
  const syntheticTokens = new Map(currentBaseSpec.tokens.map((t) => [t.id, { ...t }]));
  const syntheticComponents = new Map(
    currentBaseSpec.components.map((c) => [c.id, { ...c }]),
  );

  for (const change of plan.allChanges) {
    const explicitlyIncluded = includeSet === null || includeSet.has(change.path);
    const explicitlyExcluded = excludeSet.has(change.path);

    if (!explicitlyIncluded || explicitlyExcluded) {
      skippedPaths.push(change.path);
      if (change.conflictsWithOverride) {
        preservedOverrides.push(change.path);
      }
      continue;
    }

    if ((change.conflictsWithOverride || change.isProtected) && !acceptConflictSet.has(change.path)) {
      // Preserve child's override by default when a conflict exists
      skippedPaths.push(change.path);
      if (change.conflictsWithOverride) {
        preservedOverrides.push(change.path);
      }
      continue;
    }

    if (change.entityType === 'token') {
      if (change.kind === 'removed') {
        syntheticTokens.delete(change.entityId);
      } else if (change.afterValue) {
        syntheticTokens.set(change.entityId, { ...(change.afterValue as TokenEntry) });
      }
      if (acceptConflictSet.has(change.path)) {
        delete nextTokenOverrides[change.entityId];
      }
    } else {
      if (change.kind === 'removed') {
        syntheticComponents.delete(change.entityId);
      } else if (change.afterValue) {
        syntheticComponents.set(change.entityId, {
          ...(change.afterValue as ComponentSpec),
        });
      }
      if (acceptConflictSet.has(change.path)) {
        delete nextComponentOverrides[change.entityId];
      }
    }

    appliedPaths.push(change.path);
  }

  // Record any untouched existing overrides as preserved
  for (const tokenId of Object.keys(nextTokenOverrides)) {
    const p = `tokens.${tokenId}`;
    if (!preservedOverrides.includes(p)) preservedOverrides.push(p);
  }
  for (const compId of Object.keys(nextComponentOverrides)) {
    const p = `components.${compId}`;
    if (!preservedOverrides.includes(p)) preservedOverrides.push(p);
  }

  const nextPinnedVersion = selection.advancePinnedVersion
    ? targetBaseSpec.version
    : child.policy.pinnedVersion;

  const updatedChild: InheritedSystemRecord = {
    ...child,
    policy: {
      ...child.policy,
      pinnedVersion: nextPinnedVersion,
    },
    tokenOverrides: nextTokenOverrides,
    componentOverrides: nextComponentOverrides,
    appliedUpstreamPaths: [
      ...new Set([...child.appliedUpstreamPaths, ...appliedPaths]),
    ].sort(),
  };

  const syntheticBase: DesignSystemSpec = {
    ...currentBaseSpec,
    version: nextPinnedVersion,
    tokens: [...syntheticTokens.values()],
    components: [...syntheticComponents.values()],
  };

  const effectiveSpec = resolveEffectiveSpec(syntheticBase, updatedChild);

  return {
    updatedChild,
    effectiveSpec,
    appliedPaths: appliedPaths.sort(),
    skippedPaths: skippedPaths.sort(),
    preservedOverrides: preservedOverrides.sort(),
  };
}

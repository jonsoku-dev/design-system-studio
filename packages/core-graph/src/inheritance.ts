import type {
  ComponentSpec,
  DesignSystemSpec,
  InheritancePolicy,
  TokenEntry,
} from './contracts.js';

export interface UpstreamEntitySnapshot {
  tokens: Record<string, TokenEntry | null>;
  components: Record<string, ComponentSpec | null>;
}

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
  adoptedUpstreamPaths?: string[];
  excludedUpstreamPaths?: string[];
  adoptedUpstreamSnapshot?: UpstreamEntitySnapshot;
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
  breakingReasons?: string[];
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
  approvalGranted?: boolean;
  approvedBreakingPaths?: string[];
}

export interface SelectiveUpdateResult {
  updatedChild: InheritedSystemRecord;
  effectiveSpec: DesignSystemSpec;
  appliedPaths: string[];
  skippedPaths: string[];
  preservedOverrides: string[];
  blockedBreaking: UpstreamChangeItem[];
  pendingApprovalPaths: string[];
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function cloneEntity<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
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

function applyUpstreamSnapshotToBase(
  baseSpec: DesignSystemSpec,
  snapshot?: UpstreamEntitySnapshot,
): DesignSystemSpec {
  if (!snapshot) return baseSpec;

  const tokenMap = new Map<string, TokenEntry>(
    baseSpec.tokens.map((t) => [t.id, cloneEntity(t)]),
  );
  for (const [tokenId, entry] of Object.entries(snapshot.tokens ?? {})) {
    if (entry === null) {
      tokenMap.delete(tokenId);
    } else {
      tokenMap.set(tokenId, cloneEntity(entry));
    }
  }

  const componentMap = new Map<string, ComponentSpec>(
    baseSpec.components.map((c) => [c.id, cloneEntity(c)]),
  );
  for (const [compId, entry] of Object.entries(snapshot.components ?? {})) {
    if (entry === null) {
      componentMap.delete(compId);
    } else {
      componentMap.set(compId, cloneEntity(entry));
    }
  }

  return {
    ...baseSpec,
    tokens: [...tokenMap.values()],
    components: [...componentMap.values()],
  };
}

function collectTokenReferenceSet(child: InheritedSystemRecord): Set<string> {
  const refs = new Set<string>(Object.keys(child.tokenOverrides));
  for (const localToken of child.localTokens) {
    for (const ref of localToken.references ?? []) {
      refs.add(ref);
    }
  }
  for (const comp of child.localComponents) {
    for (const ref of comp.tokenRefs) {
      refs.add(ref);
    }
    for (const state of comp.states) {
      for (const tokenRef of Object.values(state.tokenOverrides ?? {})) {
        refs.add(tokenRef);
      }
    }
  }
  for (const override of Object.values(child.componentOverrides)) {
    for (const ref of override.tokenRefs ?? []) {
      refs.add(ref);
    }
    for (const state of override.states ?? []) {
      for (const tokenRef of Object.values(state.tokenOverrides ?? {})) {
        refs.add(tokenRef);
      }
    }
  }
  return refs;
}

function detectComponentBreakingReasons(
  prev: ComponentSpec | undefined,
  next: ComponentSpec | undefined,
  child: InheritedSystemRecord,
  hasOverride: boolean,
  isProtected: boolean,
): string[] {
  const reasons: string[] = [];
  if (prev && !next) {
    const referencedByLocal = child.localComponents.some(
      (c) =>
        (c.anatomy ?? []).includes(prev.id) ||
        (c.anatomy ?? []).includes(prev.name),
    );
    const contextTags: string[] = [];
    if (hasOverride) contextTags.push('overridden');
    if (isProtected) contextTags.push('protected');
    if (referencedByLocal) contextTags.push('referenced by local component');
    const detail = contextTags.length > 0 ? ` (${contextTags.join(', ')})` : '';
    reasons.push(`Component "${prev.id}" was removed upstream${detail}`);
    return reasons;
  }
  if (!prev || !next) return reasons;

  if (prev.category !== next.category) {
    reasons.push(
      `Component "${prev.id}" category changed (${prev.category} -> ${next.category})`,
    );
  }

  const nextPropsByName = new Map(next.props.map((p) => [p.name, p]));
  const prevPropsByName = new Map(prev.props.map((p) => [p.name, p]));
  for (const prevProp of prev.props) {
    const nextProp = nextPropsByName.get(prevProp.name);
    if (!nextProp) {
      reasons.push(`Prop "${prev.id}.${prevProp.name}" was removed`);
    } else {
      if (prevProp.type !== nextProp.type) {
        reasons.push(
          `Prop "${prev.id}.${prevProp.name}" type changed (${prevProp.type} -> ${nextProp.type})`,
        );
      }
      if (!prevProp.required && nextProp.required && nextProp.defaultValue === undefined) {
        reasons.push(`Prop "${prev.id}.${prevProp.name}" became required without default`);
      }
    }
  }
  for (const nextProp of next.props) {
    if (
      !prevPropsByName.has(nextProp.name) &&
      nextProp.required &&
      nextProp.defaultValue === undefined
    ) {
      reasons.push(`New required prop "${prev.id}.${nextProp.name}" added without default`);
    }
  }

  const nextVariantsByName = new Map(next.variants.map((v) => [v.name, v]));
  for (const prevVariant of prev.variants) {
    const nextVariant = nextVariantsByName.get(prevVariant.name);
    if (!nextVariant) {
      reasons.push(`Variant "${prev.id}.${prevVariant.name}" was removed`);
    } else {
      const nextValSet = new Set(nextVariant.values);
      const removedValues = prevVariant.values.filter((v) => !nextValSet.has(v));
      if (removedValues.length > 0) {
        reasons.push(
          `Variant "${prev.id}.${prevVariant.name}" removed values: ${removedValues.join(', ')}`,
        );
      }
    }
  }

  const nextStateNames = new Set(next.states.map((s) => s.name));
  for (const prevState of prev.states) {
    if (!nextStateNames.has(prevState.name)) {
      reasons.push(`State "${prev.id}.${prevState.name}" was removed`);
    }
  }

  const nextTokenRefSet = new Set(next.tokenRefs);
  const childTokenRefs = collectTokenReferenceSet(child);
  for (const prevRef of prev.tokenRefs) {
    if (!nextTokenRefSet.has(prevRef) && childTokenRefs.has(prevRef)) {
      reasons.push(
        `Component "${prev.id}" removed locally referenced tokenRef "${prevRef}"`,
      );
    }
  }

  return reasons;
}

export function createInheritedSystem(
  baseSpec: DesignSystemSpec,
  config: {
    id: string;
    name: string;
    version: string;
    protectedPaths?: string[];
    requireApprovalForBreaking?: boolean;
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
      requireApprovalForBreaking: config.requireApprovalForBreaking ?? true,
    },
    tokenOverrides: { ...(config.tokenOverrides ?? {}) },
    localTokens: [...(config.localTokens ?? [])],
    componentOverrides: { ...(config.componentOverrides ?? {}) },
    localComponents: [...(config.localComponents ?? [])],
    appliedUpstreamPaths: [],
    adoptedUpstreamPaths: [],
    excludedUpstreamPaths: [],
    adoptedUpstreamSnapshot: {
      tokens: {},
      components: {},
    },
    pinnedKnowledgeVersion: baseSpec.knowledgeVersion,
  };
}

export function resolveEffectiveSpec(
  baseSpec: DesignSystemSpec,
  child: InheritedSystemRecord,
): DesignSystemSpec {
  const effectiveBase = applyUpstreamSnapshotToBase(
    baseSpec,
    child.adoptedUpstreamSnapshot,
  );

  const tokenMap = new Map<string, TokenEntry>();
  for (const token of effectiveBase.tokens) {
    const override = child.tokenOverrides[token.id];
    tokenMap.set(token.id, override ? { ...token, ...override } : { ...token });
  }
  for (const localToken of child.localTokens) {
    tokenMap.set(localToken.id, { ...localToken });
  }

  const componentMap = new Map<string, ComponentSpec>();
  for (const comp of effectiveBase.components) {
    const override = child.componentOverrides[comp.id];
    componentMap.set(comp.id, override ? { ...comp, ...override } : { ...comp });
  }
  for (const localComp of child.localComponents) {
    componentMap.set(localComp.id, { ...localComp });
  }

  return {
    ...effectiveBase,
    id: child.id,
    name: child.name,
    version: child.version,
    extends: {
      baseSystemId: child.policy.baseSystemId,
      pinnedVersion: child.policy.pinnedVersion,
    },
    knowledgeVersion: child.pinnedKnowledgeVersion ?? effectiveBase.knowledgeVersion,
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

  const effectiveCurrentBase = applyUpstreamSnapshotToBase(
    currentBaseSpec,
    child.adoptedUpstreamSnapshot,
  );
  const allChanges: UpstreamChangeItem[] = [];
  const childTokenRefs = collectTokenReferenceSet(child);

  // Diff tokens
  const oldTokens = new Map(effectiveCurrentBase.tokens.map((t) => [t.id, t]));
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
    const referencedByChild = childTokenRefs.has(id);
    const referencedByTargetComponent = targetBaseSpec.components.some((c) =>
      c.tokenRefs.includes(id),
    );
    const breakingReasons: string[] = [];
    if (kind === 'removed') {
      if (hasOverride || isProtected || referencedByChild || referencedByTargetComponent) {
        breakingReasons.push(`Token "${id}" was removed upstream while still referenced`);
      }
    } else if (kind === 'modified' && prev && next) {
      if (
        (hasOverride || referencedByChild) &&
        (prev.category !== next.category || typeof prev.value !== typeof next.value)
      ) {
        breakingReasons.push(
          `Token "${id}" changed signature (${prev.category}/${typeof prev.value} -> ${next.category}/${typeof next.value})`,
        );
      }
    }
    const isBreaking = breakingReasons.length > 0;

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
      breakingReasons: isBreaking ? breakingReasons : undefined,
    });
  }

  // Diff components
  const oldComps = new Map(effectiveCurrentBase.components.map((c) => [c.id, c]));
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
    const breakingReasons = detectComponentBreakingReasons(
      prev,
      next,
      child,
      hasOverride,
      isProtected,
    );
    const isBreaking = breakingReasons.length > 0;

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
      breakingReasons: isBreaking ? breakingReasons : undefined,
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
  const approvedBreakingSet = new Set(selection.approvedBreakingPaths ?? []);
  const requireApprovalForBreaking = Boolean(child.policy.requireApprovalForBreaking);

  const nextTokenOverrides: Record<string, Partial<TokenEntry>> = {
    ...child.tokenOverrides,
  };
  const nextComponentOverrides: Record<string, Partial<ComponentSpec>> = {
    ...child.componentOverrides,
  };
  const nextSnapshot: UpstreamEntitySnapshot = {
    tokens: { ...(child.adoptedUpstreamSnapshot?.tokens ?? {}) },
    components: { ...(child.adoptedUpstreamSnapshot?.components ?? {}) },
  };
  const adoptedPathSet = new Set<string>(
    child.adoptedUpstreamPaths ?? child.appliedUpstreamPaths,
  );
  const excludedPathSet = new Set<string>(child.excludedUpstreamPaths ?? []);

  const appliedPaths: string[] = [];
  const skippedPaths: string[] = [];
  const preservedOverrides: string[] = [];
  const blockedBreaking: UpstreamChangeItem[] = [];
  const pendingApprovalPaths: string[] = [];

  const effectiveCurrentBase = applyUpstreamSnapshotToBase(
    currentBaseSpec,
    child.adoptedUpstreamSnapshot,
  );

  // Build synthetic base reflecting selective adoption while keeping skipped changes at effectiveCurrentBase
  const syntheticTokens = new Map(
    effectiveCurrentBase.tokens.map((t) => [t.id, cloneEntity(t)]),
  );
  const syntheticComponents = new Map(
    effectiveCurrentBase.components.map((c) => [c.id, cloneEntity(c)]),
  );

  const pinSkippedChange = (change: UpstreamChangeItem): void => {
    adoptedPathSet.delete(change.path);
    excludedPathSet.add(change.path);
    if (change.entityType === 'token') {
      nextSnapshot.tokens[change.entityId] =
        change.beforeValue !== undefined
          ? cloneEntity(change.beforeValue as TokenEntry)
          : null;
    } else {
      nextSnapshot.components[change.entityId] =
        change.beforeValue !== undefined
          ? cloneEntity(change.beforeValue as ComponentSpec)
          : null;
    }
  };

  for (const change of plan.allChanges) {
    const explicitlyIncluded = includeSet === null || includeSet.has(change.path);
    const explicitlyExcluded = excludeSet.has(change.path);

    if (!explicitlyIncluded || explicitlyExcluded) {
      skippedPaths.push(change.path);
      if (change.conflictsWithOverride) {
        preservedOverrides.push(change.path);
      }
      pinSkippedChange(change);
      continue;
    }

    const breakingApproved =
      selection.approvalGranted === true || approvedBreakingSet.has(change.path);
    if (change.isBreaking && requireApprovalForBreaking && !breakingApproved) {
      blockedBreaking.push(change);
      pendingApprovalPaths.push(change.path);
      skippedPaths.push(change.path);
      if (change.conflictsWithOverride) {
        preservedOverrides.push(change.path);
      }
      pinSkippedChange(change);
      continue;
    }

    const allowConflictOverwrite =
      acceptConflictSet.has(change.path) ||
      (change.isBreaking &&
        (approvedBreakingSet.has(change.path) ||
          (selection.approvalGranted === true && change.kind === 'removed')));

    if ((change.conflictsWithOverride || change.isProtected) && !allowConflictOverwrite) {
      // Preserve child's override by default when a conflict exists
      skippedPaths.push(change.path);
      if (change.conflictsWithOverride) {
        preservedOverrides.push(change.path);
      }
      pinSkippedChange(change);
      continue;
    }

    if (change.entityType === 'token') {
      if (change.kind === 'removed') {
        syntheticTokens.delete(change.entityId);
        nextSnapshot.tokens[change.entityId] = null;
        delete nextTokenOverrides[change.entityId];
      } else if (change.afterValue) {
        const adopted = cloneEntity(change.afterValue as TokenEntry);
        syntheticTokens.set(change.entityId, adopted);
        nextSnapshot.tokens[change.entityId] = adopted;
      }
      if (allowConflictOverwrite) {
        delete nextTokenOverrides[change.entityId];
      }
    } else {
      if (change.kind === 'removed') {
        syntheticComponents.delete(change.entityId);
        nextSnapshot.components[change.entityId] = null;
        delete nextComponentOverrides[change.entityId];
      } else if (change.afterValue) {
        const adopted = cloneEntity(change.afterValue as ComponentSpec);
        syntheticComponents.set(change.entityId, adopted);
        nextSnapshot.components[change.entityId] = adopted;
      }
      if (allowConflictOverwrite) {
        delete nextComponentOverrides[change.entityId];
      }
    }

    excludedPathSet.delete(change.path);
    adoptedPathSet.add(change.path);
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
    adoptedUpstreamPaths: [...adoptedPathSet].sort(),
    excludedUpstreamPaths: [...excludedPathSet].sort(),
    adoptedUpstreamSnapshot: nextSnapshot,
  };

  const syntheticBase: DesignSystemSpec = {
    ...effectiveCurrentBase,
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
    blockedBreaking: blockedBreaking.sort((a, b) => a.path.localeCompare(b.path)),
    pendingApprovalPaths: pendingApprovalPaths.sort(),
  };
}

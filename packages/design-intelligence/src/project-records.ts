import { randomUUID } from 'node:crypto';
import type { DecisionRationale, DesignSystemSpec, TokenEntry } from '@dss/core-graph';
import type { DirectionCandidate } from './directions.js';
import { slugify, type ProjectBrief } from './types.js';

/** Changes asked for on one direction, or on a system made without a direction (`directionId: null`). */
export interface ProjectFeedback {
  directionId: string | null;
  tokens: TokenEntry[];
  decisions: DecisionRationale[];
}

/** Everything remembered about one project. MCP sessions and Studio keep a list of these, most recently used first. */
export interface ProjectRecord {
  brief: ProjectBrief;
  directions: DirectionCandidate[];
  /** The direction to generate from next. */
  directionId: string | null;
  /** Directions that systems were generated from since they were proposed. */
  generatedFrom: Array<string | null>;
  feedback: ProjectFeedback[];
  /** Changes when a direction is replaced under the same ID. The key for "no direction" is "". */
  directionVersions: Record<string, string>;
}

/** The feedback of a project at one point in its spec history. */
export type FeedbackSnapshot = Pick<ProjectRecord, 'feedback' | 'directionVersions'>;

export type ProjectIdentity = Partial<Pick<ProjectBrief, 'domain' | 'locale' | 'name' | 'projectId'>>;

export interface ProjectRequest {
  /** Only what the caller said, never a default or a guess. */
  stated: ProjectIdentity;
  /** Whether the caller described a project in any way other than naming it. */
  statesBrief: boolean;
  directionId?: string;
  /** Directions that belong to no project yet, such as remixed inline candidates. */
  looseDirections?: DirectionCandidate[];
  /** Builds the full brief, filling what was not stated from the continued brief. */
  resolveBrief: (continued?: ProjectBrief) => ProjectBrief;
}

export interface ResolvedProject<R extends ProjectRecord> {
  brief: ProjectBrief;
  /** The existing record of this project. */
  record: R | undefined;
  /** The record that supplies the directions and feedback: the project itself, or the one it continues from. */
  source: ProjectRecord | undefined;
  direction: DirectionCandidate | undefined;
  feedback: ProjectFeedback | undefined;
}

const versionDirections = (directions: readonly DirectionCandidate[]): Record<string, string> =>
  Object.fromEntries(['', ...directions.map((direction) => direction.id)].map((id) => [id, randomUUID()]));

const nameSlug = (identity: ProjectIdentity): string | undefined =>
  identity.name ? slugify(identity.name) : undefined;

/** The most recently used project that has directions. */
export function findDirectionsRecord<R extends ProjectRecord>(records: readonly R[]): R | undefined {
  return records.find((record) => record.directions.length > 0);
}

/**
 * Finds the earlier project that a call continues. A project that contradicts what was stated never matches. A stated
 * name or project ID identifies the project. Otherwise the domain and locale must match, stated or inferred.
 */
function findContinued<R extends ProjectRecord>(
  records: readonly R[],
  { stated, statesBrief, resolveBrief }: ProjectRequest,
): R | undefined {
  const slug = nameSlug(stated);
  const possible = records.filter(
    ({ brief }) =>
      (!stated.domain || brief.domain === stated.domain) &&
      (!stated.locale || brief.locale === stated.locale) &&
      (!stated.projectId || brief.projectId === stated.projectId) &&
      (!slug || !brief.name || nameSlug(brief) === slug),
  );
  const sameName = slug ? possible.filter(({ brief }) => brief.name) : [];
  const identified = sameName.length > 0 || !stated.projectId ? sameName : possible;
  const inferred = resolveBrief();
  const sharesSetting = ({ brief }: R): boolean =>
    brief.domain === inferred.domain && brief.locale === inferred.locale;
  return (
    identified.find(sharesSetting) ?? identified[0] ?? (statesBrief ? possible.find(sharesSetting) : undefined)
  );
}

/** Decides which project a call means, and which direction and feedback apply to it. */
export function resolveProject<R extends ProjectRecord>(
  records: readonly R[],
  request: ProjectRequest,
): ResolvedProject<R> {
  const { stated, statesBrief, directionId } = request;
  const hasDirection = (record: ProjectRecord | undefined): boolean =>
    Boolean(record?.directions.some((direction) => direction.id === directionId));
  const proposed = findDirectionsRecord(records);

  let continued = statesBrief || stated.name ? findContinued(records, request) : records[0];
  if (directionId) {
    const identified = continued && (stated.name || stated.projectId || (stated.domain && stated.locale));
    if (!identified && !hasDirection(continued)) continued = proposed;
  } else if (!statesBrief) {
    // Only a new name was stated, so it renames the current project.
    continued ??= records[0];
  }

  const brief = request.resolveBrief(continued?.brief);
  const sameSetting = (known: ProjectBrief): boolean =>
    known.domain === brief.domain && known.locale === brief.locale && known.projectId === brief.projectId;
  const isContinued = (known: ProjectBrief): boolean =>
    sameSetting(known) && (!known.name || nameSlug(known) === nameSlug(brief));
  const record =
    continued && isContinued(continued.brief)
      ? continued
      : records.find((other) => sameSetting(other.brief) && nameSlug(other.brief) === nameSlug(brief));

  const loose: ProjectRecord | undefined =
    !proposed && request.looseDirections?.length
      ? {
          brief,
          directions: request.looseDirections,
          directionId: request.looseDirections.at(-1)!.id,
          generatedFrom: [],
          feedback: [],
          directionVersions: versionDirections(request.looseDirections),
        }
      : undefined;
  const source = directionId
    ? [record, continued, proposed, ...records, loose].find(hasDirection)
    : (findDirectionsRecord([record, continued, loose].filter((r): r is R => r !== undefined)) ?? record ?? continued);
  const wantedId = directionId ?? source?.directionId;
  const direction = source?.directions.find((candidate) => candidate.id === wantedId);
  const feedback = source?.feedback.find((entry) => entry.directionId === (direction?.id ?? null));
  return { brief, record, source, direction, feedback };
}

/** Returns the records after new directions were proposed for a project. */
export function commitProposal<R extends ProjectRecord>(
  records: readonly R[],
  { brief, record }: ResolvedProject<R>,
  proposal: Omit<R, 'brief' | 'generatedFrom' | 'feedback' | 'directionVersions'>,
): R[] {
  const next = {
    ...proposal,
    brief,
    generatedFrom: [],
    feedback: [],
    directionVersions: versionDirections(proposal.directions),
  } as unknown as R;
  return [next, ...records.filter((other) => other !== record)];
}

/** Returns the records after a system was generated. A renamed project takes over what it continues from. */
export function commitGeneration<R extends ProjectRecord>(
  records: readonly R[],
  { brief, record, source, direction }: ResolvedProject<R>,
  extras: Omit<R, keyof ProjectRecord>,
): R[] {
  const base = structuredClone(
    source ?? { directions: [], generatedFrom: [], feedback: [], directionVersions: versionDirections([]) },
  );
  const directionId = direction?.id ?? null;
  const next = {
    ...extras,
    ...base,
    brief,
    directionId,
    generatedFrom: [...new Set([...base.generatedFrom, directionId])],
  } as unknown as R;
  return [next, ...records.filter((other) => other !== record)];
}

/** Adds a remixed direction to a project and selects it. */
export function applyRemix(record: ProjectRecord, directions: DirectionCandidate[], remixedId: string): void {
  record.directions = directions;
  record.directionId = remixedId;
  record.generatedFrom = record.generatedFrom.filter((id) => id !== remixedId);
  record.feedback = record.feedback.filter((entry) => entry.directionId !== remixedId);
  record.directionVersions[remixedId] = randomUUID();
}

/** Finds the project that a generated spec, or a preview spec made from a direction, belongs to. */
export function findRecordOfSpec<R extends ProjectRecord>(
  records: readonly R[],
  spec: DesignSystemSpec,
): R | undefined {
  const proposed = findDirectionsRecord(records);
  if (proposed?.directions.some((direction) => direction.id === spec.id)) return proposed;
  const metadata = spec.metadata ?? {};
  return records.find(
    ({ brief }) =>
      brief.projectId === metadata['projectId'] &&
      brief.domain === metadata['domain'] &&
      brief.locale === metadata['locale'] &&
      (metadata['autoNamed'] === true || nameSlug(brief) === spec.id),
  );
}

/** Finds the direction that a spec shows or was generated from, if it still exists. */
export function findDirectionOfSpec(
  records: readonly ProjectRecord[],
  spec: DesignSystemSpec,
): DirectionCandidate | undefined {
  const record = findRecordOfSpec(records, spec);
  const generatedFrom = record?.generatedFrom.find((id) => id !== null && id === spec.metadata?.['directionId']);
  return record?.directions.find((direction) => direction.id === spec.id || direction.id === generatedFrom);
}

/** Copies the feedback of the project a spec belongs to, to restore together with that spec. */
export function snapshotFeedback(
  records: readonly ProjectRecord[],
  spec: DesignSystemSpec,
): FeedbackSnapshot | undefined {
  const record = findRecordOfSpec(records, spec);
  return record && structuredClone({ feedback: record.feedback, directionVersions: record.directionVersions });
}

/** Restores the feedback of a spec's project, except for directions that were replaced since the snapshot. */
export function restoreFeedback(
  records: readonly ProjectRecord[],
  spec: DesignSystemSpec,
  snapshot: FeedbackSnapshot | undefined,
): void {
  const record = findRecordOfSpec(records, spec);
  if (!record || !snapshot) return;
  const isUnchanged = ({ directionId }: ProjectFeedback): boolean =>
    record.directionVersions[directionId ?? ''] === snapshot.directionVersions[directionId ?? ''];
  record.feedback = [
    ...record.feedback.filter((entry) => !isUnchanged(entry)),
    ...structuredClone(snapshot.feedback.filter(isUnchanged)),
  ];
}

/** Remembers feedback given on a spec, so that generating the project again keeps it. */
export function addFeedback(
  records: readonly ProjectRecord[],
  spec: DesignSystemSpec,
  tokens: readonly TokenEntry[],
  decisions: readonly DecisionRationale[],
): void {
  const record = findRecordOfSpec(records, spec);
  if (!record) return;
  const isDirection = record.directions.some((direction) => direction.id === spec.id);
  const generatedFrom = spec.metadata?.['directionId'];
  const directionId = isDirection ? spec.id : typeof generatedFrom === 'string' ? generatedFrom : null;
  // A system made before the current directions were proposed no longer affects the next generation.
  if (!isDirection && !record.generatedFrom.includes(directionId)) return;

  const earlier = record.feedback.find((entry) => entry.directionId === directionId);
  const next: ProjectFeedback = {
    directionId,
    tokens: overlayTokens(earlier?.tokens ?? [], tokens),
    decisions: [...(earlier?.decisions ?? []), ...structuredClone(decisions)],
  };
  record.feedback = [...record.feedback.filter((entry) => entry !== earlier), next];
  if (isDirection) record.directionId = directionId;
}

/** Replaces tokens by name and appends new ones. */
export function overlayTokens(base: readonly TokenEntry[], changes: readonly TokenEntry[]): TokenEntry[] {
  const byName = new Map(base.map((token) => [token.name, token]));
  for (const token of changes) byName.set(token.name, structuredClone(token));
  return [...byName.values()];
}

import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { FailureStore } from '@dss/core-graph';
import {
  type ImprovementTrigger,
  type LoopExecutionConfig,
  type LoopGovernanceContext,
  type LoopRunResult,
  type LoopStopReason,
  SelfImprovementLoop,
} from './loop.js';
import { type TelemetryEvent, TelemetryStore } from './telemetry.js';

export const SCHEDULER_TRIGGERS = [
  'post-task',
  'on-change',
  'recurring-issue',
  'benchmark-added',
  'periodic-tick',
  'release-prep',
  'idle-window',
] as const;

export type SchedulerTrigger = (typeof SCHEDULER_TRIGGERS)[number];
export type SchedulerTriggerInput = SchedulerTrigger | ImprovementTrigger;

export interface ScheduledRunRecord {
  runId: string;
  trigger: SchedulerTrigger;
  loopTrigger: ImprovementTrigger;
  status: 'executed' | 'skipped_cooldown';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  cooldownRemainingMs?: number;
  stopReason?: LoopStopReason;
  iterationsExecuted?: number;
  budgetUnitsSpent?: number;
  defectsFoundCount?: number;
  featureCandidatesCount?: number;
  approvalReportIds?: string[];
  note?: string;
}

export interface TriggerRunContext {
  force?: boolean;
  events?: readonly TelemetryEvent[];
  maxIterations?: number;
  maxBudgetUnits?: number;
  maxWallMs?: number;
  stopOnNoNewEvidence?: boolean;
  environmentContext?: Record<string, string>;
  note?: string;
}

export interface TriggerExecutionOutput {
  record: ScheduledRunRecord;
  loopResult?: LoopRunResult;
}

export interface TriggerSchedulerOptions {
  historyPath?: string;
  installOsService?: false;
  cooldownMsByTrigger?: Partial<Record<SchedulerTrigger, number>>;
  defaultCooldownMs?: number;
  loop?: SelfImprovementLoop;
  telemetryStore?: TelemetryStore;
  failureStore?: FailureStore;
  governance?: LoopGovernanceContext;
  defaultLoopConfig?: Partial<Omit<LoopExecutionConfig, 'trigger'>>;
  nowMs?: () => number;
  onRun?: (output: TriggerExecutionOutput) => void;
}

export interface TriggerSchedulerStatus {
  running: boolean;
  installOsService: false;
  osServiceInstalled: false;
  registeredTriggers: readonly SchedulerTrigger[];
  tickIntervalMs: number | null;
  cooldownMsByTrigger: Record<SchedulerTrigger, number>;
  lastRunAtByTrigger: Partial<Record<SchedulerTrigger, string>>;
  totalRuns: number;
  historyPath: string | null;
}

export function normalizeSchedulerTrigger(trigger: SchedulerTriggerInput): SchedulerTrigger {
  if (trigger === 'periodic') return 'periodic-tick';
  if (trigger === 'idle') return 'idle-window';
  if ((SCHEDULER_TRIGGERS as readonly string[]).includes(trigger)) {
    return trigger as SchedulerTrigger;
  }
  throw new Error(
    `Unknown scheduler trigger "${String(trigger)}". Expected one of: ${SCHEDULER_TRIGGERS.join(', ')}.`,
  );
}

export function toLoopTrigger(trigger: SchedulerTrigger): ImprovementTrigger {
  if (trigger === 'periodic-tick') return 'periodic';
  if (trigger === 'idle-window') return 'idle';
  return trigger;
}

export class TriggerScheduler {
  readonly installOsService = false as const;
  readonly historyPath: string | null;

  private readonly loop: SelfImprovementLoop;
  private readonly telemetryStore: TelemetryStore;
  private readonly failureStore: FailureStore;
  private readonly governance?: LoopGovernanceContext;
  private readonly defaultLoopConfig: {
    maxIterations: number;
    maxBudgetUnits: number;
    maxWallMs: number;
    stopOnNoNewEvidence: boolean;
  };
  private readonly cooldownMsByTrigger: Record<SchedulerTrigger, number>;
  private readonly nowMs: () => number;
  private readonly onRun?: (output: TriggerExecutionOutput) => void;

  private readonly lastExecutedMsByTrigger = new Map<SchedulerTrigger, number>();
  private readonly lastRunAtByTrigger: Partial<Record<SchedulerTrigger, string>> = {};
  private readonly memoryHistory: ScheduledRunRecord[] = [];

  private intervalHandle: ReturnType<typeof setInterval> | null = null;
  private tickIntervalMs: number | null = null;
  private running = false;

  constructor(options: TriggerSchedulerOptions = {}) {
    if ((options as { installOsService?: boolean }).installOsService === true) {
      throw new Error(
        'TriggerScheduler forbids OS service / LaunchAgent / cron installation (installOsService must be false).',
      );
    }

    this.historyPath = options.historyPath ? path.resolve(options.historyPath) : null;
    this.loop = options.loop ?? new SelfImprovementLoop();
    this.telemetryStore = options.telemetryStore ?? new TelemetryStore();
    this.failureStore = options.failureStore ?? new FailureStore();
    this.governance = options.governance;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.onRun = options.onRun;

    this.defaultLoopConfig = {
      maxIterations: options.defaultLoopConfig?.maxIterations ?? 3,
      maxBudgetUnits: options.defaultLoopConfig?.maxBudgetUnits ?? 20,
      maxWallMs: options.defaultLoopConfig?.maxWallMs ?? 10_000,
      stopOnNoNewEvidence: options.defaultLoopConfig?.stopOnNoNewEvidence ?? true,
    };

    const defaultCooldown = options.defaultCooldownMs ?? 0;
    this.cooldownMsByTrigger = {} as Record<SchedulerTrigger, number>;
    for (const t of SCHEDULER_TRIGGERS) {
      this.cooldownMsByTrigger[t] = options.cooldownMsByTrigger?.[t] ?? defaultCooldown;
    }

    if (this.historyPath && existsSync(this.historyPath)) {
      const loaded = this.readHistoryFromDisk();
      this.memoryHistory.push(...loaded);
      for (const rec of loaded) {
        if (rec.status === 'executed') {
          const parsedMs = Date.parse(rec.completedAt);
          if (Number.isFinite(parsedMs)) {
            const prev = this.lastExecutedMsByTrigger.get(rec.trigger) ?? -Infinity;
            if (parsedMs > prev) {
              this.lastExecutedMsByTrigger.set(rec.trigger, parsedMs);
              this.lastRunAtByTrigger[rec.trigger] = rec.completedAt;
            }
          }
        }
      }
    }
  }

  private readHistoryFromDisk(): ScheduledRunRecord[] {
    if (!this.historyPath || !existsSync(this.historyPath)) return [];
    const content = readFileSync(this.historyPath, 'utf8');
    const records: ScheduledRunRecord[] = [];
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      try {
        records.push(JSON.parse(line) as ScheduledRunRecord);
      } catch {
        // Ignore malformed trailing lines
      }
    }
    return records;
  }

  private appendRecord(record: ScheduledRunRecord): void {
    this.memoryHistory.push(record);
    if (this.historyPath) {
      mkdirSync(path.dirname(this.historyPath), { recursive: true });
      appendFileSync(this.historyPath, `${JSON.stringify(record)}\n`, 'utf8');
    }
  }

  setCooldown(trigger: SchedulerTriggerInput, cooldownMs: number): void {
    if (!Number.isFinite(cooldownMs) || cooldownMs < 0) {
      throw new Error(`Cooldown must be a non-negative finite number, got ${String(cooldownMs)}.`);
    }
    const normalized = normalizeSchedulerTrigger(trigger);
    this.cooldownMsByTrigger[normalized] = cooldownMs;
  }

  triggerNow(
    triggerInput: SchedulerTriggerInput,
    context: TriggerRunContext = {},
  ): TriggerExecutionOutput {
    const trigger = normalizeSchedulerTrigger(triggerInput);
    const loopTrigger = toLoopTrigger(trigger);
    const startedMs = this.nowMs();
    const startedAt = new Date(startedMs).toISOString();
    const runId = `sched_${randomUUID().slice(0, 8)}`;

    const cooldownMs = this.cooldownMsByTrigger[trigger] ?? 0;
    const lastExecutedMs = this.lastExecutedMsByTrigger.get(trigger);
    if (
      !context.force &&
      cooldownMs > 0 &&
      lastExecutedMs !== undefined &&
      startedMs - lastExecutedMs < cooldownMs
    ) {
      const remaining = Math.max(0, cooldownMs - (startedMs - lastExecutedMs));
      const record: ScheduledRunRecord = {
        runId,
        trigger,
        loopTrigger,
        status: 'skipped_cooldown',
        startedAt,
        completedAt: startedAt,
        durationMs: 0,
        cooldownRemainingMs: remaining,
        note: context.note ?? `Skipped due to trigger cooldown (${remaining}ms remaining).`,
      };
      this.appendRecord(record);
      const output: TriggerExecutionOutput = { record };
      this.onRun?.(output);
      return output;
    }

    const telemetryEvents: TelemetryEvent[] = [
      ...this.telemetryStore.list(),
      ...(context.events ?? []),
    ];

    const loopResult = this.loop.run({
      config: {
        trigger: loopTrigger,
        maxIterations: context.maxIterations ?? this.defaultLoopConfig.maxIterations,
        maxBudgetUnits: context.maxBudgetUnits ?? this.defaultLoopConfig.maxBudgetUnits,
        maxWallMs: context.maxWallMs ?? this.defaultLoopConfig.maxWallMs,
        stopOnNoNewEvidence:
          context.stopOnNoNewEvidence ?? this.defaultLoopConfig.stopOnNoNewEvidence,
        environmentContext: context.environmentContext,
        nowMs: this.nowMs,
      },
      telemetryEvents,
      failureStore: this.failureStore,
      governance: this.governance,
    });

    const completedMs = this.nowMs();
    const completedAt = new Date(completedMs).toISOString();
    this.lastExecutedMsByTrigger.set(trigger, completedMs);
    this.lastRunAtByTrigger[trigger] = completedAt;

    const approvalReportIds = [
      ...loopResult.defectsFound.map((d) => d.approvalReport.id),
      ...loopResult.featureCandidates
        .map((c) => c.approvalReport?.id)
        .filter((id): id is string => typeof id === 'string'),
    ];

    const record: ScheduledRunRecord = {
      runId,
      trigger,
      loopTrigger,
      status: 'executed',
      startedAt,
      completedAt,
      durationMs: Math.max(0, completedMs - startedMs),
      stopReason: loopResult.stopReason,
      iterationsExecuted: loopResult.iterationsExecuted,
      budgetUnitsSpent: loopResult.budgetUnitsSpent,
      defectsFoundCount: loopResult.defectsFound.length,
      featureCandidatesCount: loopResult.featureCandidates.length,
      approvalReportIds,
      note: context.note,
    };

    this.appendRecord(record);
    const output: TriggerExecutionOutput = { record, loopResult };
    this.onRun?.(output);
    return output;
  }

  start(options: {
    tickIntervalMs: number;
    trigger?: SchedulerTriggerInput;
  }): TriggerSchedulerStatus {
    if (!Number.isFinite(options.tickIntervalMs) || options.tickIntervalMs <= 0) {
      throw new Error(
        `TriggerScheduler.start requires positive finite tickIntervalMs, got ${String(options.tickIntervalMs)}.`,
      );
    }
    if (this.running) {
      return this.getStatus();
    }
    const tickTrigger = normalizeSchedulerTrigger(options.trigger ?? 'periodic-tick');
    this.tickIntervalMs = options.tickIntervalMs;
    this.running = true;
    this.intervalHandle = setInterval(() => {
      if (!this.running) return;
      this.triggerNow(tickTrigger);
    }, options.tickIntervalMs);
    return this.getStatus();
  }

  stop(): TriggerSchedulerStatus {
    this.running = false;
    if (this.intervalHandle !== null) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
    this.tickIntervalMs = null;
    return this.getStatus();
  }

  getRunHistory(options?: {
    trigger?: SchedulerTriggerInput;
    limit?: number;
    reloadFromDisk?: boolean;
  }): ScheduledRunRecord[] {
    const source =
      this.historyPath && (options?.reloadFromDisk ?? true)
        ? this.readHistoryFromDisk()
        : [...this.memoryHistory];

    const normalizedFilter = options?.trigger
      ? normalizeSchedulerTrigger(options.trigger)
      : undefined;

    const filtered = normalizedFilter
      ? source.filter((r) => r.trigger === normalizedFilter)
      : source;

    if (typeof options?.limit === 'number' && options.limit >= 0) {
      return filtered.slice(-options.limit);
    }
    return filtered;
  }

  getStatus(): TriggerSchedulerStatus {
    return {
      running: this.running,
      installOsService: false,
      osServiceInstalled: false,
      registeredTriggers: [...SCHEDULER_TRIGGERS],
      tickIntervalMs: this.tickIntervalMs,
      cooldownMsByTrigger: { ...this.cooldownMsByTrigger },
      lastRunAtByTrigger: { ...this.lastRunAtByTrigger },
      totalRuns: this.getRunHistory().length,
      historyPath: this.historyPath,
    };
  }
}

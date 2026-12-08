import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DomainKind, LocaleCode } from '@dss/design-intelligence';
import { afterAll, describe, expect, it } from 'vitest';
import { StudioStateStore } from '../src/index.js';

const root = mkdtempSync(path.join(os.tmpdir(), 'dss-studio-isolation-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

type Brief = { prompt?: string; domain?: DomainKind; locale?: LocaleCode; brandName?: string };
/** `full` introduces a project. `short` is the least a later call has to say to mean the same project. */
const PROJECTS: Array<{ full: Brief & { prompt: string }; short: Brief }> = [
  {
    full: { prompt: '정산 서비스', domain: 'fintech', locale: 'ko-KR', brandName: '한결 페이' },
    short: { brandName: '한결 페이' },
  },
  {
    full: {
      prompt: '브랜드명: 바른 은행 정산 앱',
      domain: 'fintech',
      locale: 'ko-KR',
      brandName: '바른 은행',
    },
    short: { brandName: '바른 은행' },
  },
  {
    full: { prompt: 'Learning', domain: 'education', locale: 'en-US', brandName: 'Acme' },
    short: { brandName: 'Acme', domain: 'education' },
  },
  {
    full: { prompt: 'Settlement', domain: 'fintech', locale: 'en-US', brandName: 'Acme' },
    short: { brandName: 'Acme', domain: 'fintech' },
  },
  {
    full: { prompt: '学習サービス', domain: 'education', locale: 'ja-JP' },
    short: { domain: 'education', locale: 'ja-JP' },
  },
  {
    full: { prompt: 'Modern web design system', domain: 'universal', locale: 'en-US' },
    short: { domain: 'universal', locale: 'en-US' },
  },
];
const ACTIONS = [
  'generate',
  'propose',
  'generateDirection',
  'remix',
  'pickDirection',
  'promptDirection',
  'feedback',
  'undoFeedback',
  'undoAfterPropose',
  'audit',
  'restart',
] as const;
const FORMS = ['full', 'short', 'reworded'] as const;
type Step = { project: number; action: (typeof ACTIONS)[number]; form: (typeof FORMS)[number] };

let workspaces = 0;

/** Runs the steps in one workspace and returns, per project, what each of its generations produced. */
function runWorkspace(steps: Step[]): Map<number, unknown[]> {
  workspaces += 1;
  const projectDir = path.join(root, `run-${workspaces}`, 'studio');
  const open = () => new StudioStateStore({ workspaceRoot: path.dirname(projectDir), projectDir });
  let store = open();
  const results = new Map<number, unknown[]>();
  const introduced = new Set<number>();
  const proposed = new Set<number>();
  for (const { project: index, action, form } of steps) {
    const { full, short } = PROJECTS[index]!;
    const reworded = { ...short, prompt: 'Make it calmer' };
    const isFull = form === 'full' || !introduced.has(index);
    const brief = isFull ? full : form === 'short' ? short : reworded;
    if (action !== 'restart') introduced.add(index);
    if (action === 'restart') {
      store.close();
      store = open();
    }
    if (
      action === 'propose' ||
      action === 'generateDirection' ||
      action === 'remix' ||
      action === 'promptDirection'
    ) {
      store.generateDirections(isFull ? full : reworded);
      proposed.add(index);
    }
    if (action === 'remix') {
      store.remix({ selection: { atmosphereFrom: 'direction-a', colorsFrom: 'direction-c' } });
    }
    if (!['propose', 'remix', 'restart'].includes(action)) {
      if (action === 'promptDirection') {
        store.generateDirections(isFull ? full : reworded);
        proposed.add(index);
      }
      const picksDirection =
        action === 'generateDirection' || (action === 'pickDirection' && proposed.has(index));
      const { outputDir, spec } = store.generateSystem({
        ...(action === 'promptDirection'
          ? { prompt: '결제 화면을 더 강조해줘', directionId: 'direction-b' }
          : brief),
        scale: 'starter',
        ...(picksDirection
          ? { directionId: action === 'pickDirection' ? 'direction-b' : 'direction-c' }
          : {}),
      });
      results.set(index, [
        ...(results.get(index) ?? []),
        {
          name: spec.name,
          folder: path.relative(projectDir, outputDir),
          tokens: spec.tokens.map((t) => [t.name, t.value]),
        },
      ]);
      if (action === 'feedback' || action === 'undoFeedback')
        store.applyEmotionalFeedback({ feedback: '답답해' });
      if (action === 'undoFeedback') store.undoSsot();
      if (action === 'undoAfterPropose') {
        store.applyEmotionalFeedback({ feedback: '답답해' });
        store.applyEmotionalFeedback({ feedback: '좀 더 쫀득하게' });
        store.generateDirections(reworded);
        proposed.add(index);
        store.undoSsot();
      }
      if (action === 'audit') {
        const { checks } = store.runAntiSlopAudit();
        results.get(index)!.push(checks.map((check) => [check.id, check.status, check.detail]));
      }
    }
  }
  store.close();
  return results;
}

function randomSteps(seed: number): Step[] {
  let x = seed;
  const next = (bound: number): number => {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    return (x >>> 16) % bound;
  };
  const steps = Array.from({ length: 10 }, () => ({
    project: next(PROJECTS.length),
    action: ACTIONS[next(ACTIONS.length)]!,
    form: FORMS[next(FORMS.length)]!,
  }));
  return [
    ...steps,
    ...PROJECTS.map((_, index) => ({
      project: index,
      action: 'generate' as const,
      form: 'short' as const,
    })),
  ];
}

describe('Studio project isolation', () => {
  it('gives every project the same result in a shared workspace as in a workspace of its own', () => {
    const seeds = Number(process.env['DSS_ISOLATION_SEEDS'] ?? 6);
    for (let seed = 1; seed <= seeds; seed += 1) {
      const steps = randomSteps(seed);
      const shared = runWorkspace(steps);
      for (const index of shared.keys()) {
        const alone = runWorkspace(steps.filter((step) => step.project === index));
        expect(
          shared.get(index),
          `seed ${seed}, project ${index}: ${JSON.stringify(steps)}`,
        ).toEqual(alone.get(index));
      }
    }
  }, 600_000);
});

import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { DomainKind, LocaleCode } from '@dss/design-intelligence';
import { StudioStateStore } from '../src/index.js';

const root = mkdtempSync(path.join(os.tmpdir(), 'dss-studio-isolation-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const project = (prompt: string, domain: DomainKind, locale: LocaleCode, brandName?: string) => ({
  prompt,
  domain,
  locale,
  brandName,
});
const PROJECTS = [
  project('정산 서비스', 'fintech', 'ko-KR', '한결 페이'),
  project('정산 서비스', 'fintech', 'ko-KR', '바른 은행'),
  project('Learning', 'education', 'en-US', 'Acme'),
  project('Settlement', 'fintech', 'en-US', 'Acme'),
  project('学習サービス', 'education', 'ja-JP'),
];
const ACTIONS = ['generate', 'propose', 'generateDirection', 'remix', 'restart'] as const;
type Step = { project: number; action: (typeof ACTIONS)[number] };

let workspaces = 0;

/** Runs the steps in one workspace and returns, per project, what each of its generations produced. */
function runWorkspace(steps: Step[]): Map<number, unknown[]> {
  workspaces += 1;
  const projectDir = path.join(root, `run-${workspaces}`, 'studio');
  const open = () => new StudioStateStore({ workspaceRoot: path.dirname(projectDir), projectDir });
  let store = open();
  const results = new Map<number, unknown[]>();
  for (const { project: index, action } of steps) {
    const brief = PROJECTS[index]!;
    if (action === 'restart') {
      store.close();
      store = open();
    }
    if (action === 'propose' || action === 'generateDirection' || action === 'remix') store.generateDirections(brief);
    if (action === 'remix') {
      store.remix({ selection: { atmosphereFrom: 'direction-a', colorsFrom: 'direction-c' } });
    }
    if (action === 'generate' || action === 'generateDirection') {
      const { outputDir, spec } = store.generateSystem({
        ...brief,
        scale: 'starter',
        ...(action === 'generateDirection' ? { directionId: 'direction-c' } : {}),
      });
      results.set(index, [
        ...(results.get(index) ?? []),
        { name: spec.name, folder: path.relative(projectDir, outputDir), tokens: spec.tokens.map((t) => [t.name, t.value]) },
      ]);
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
  }));
  return [...steps, ...PROJECTS.map((_, index) => ({ project: index, action: 'generate' as const }))];
}

describe('Studio project isolation', () => {
  it('gives every project the same result in a shared workspace as in a workspace of its own', () => {
    const seeds = Number(process.env['DSS_ISOLATION_SEEDS'] ?? 6);
    for (let seed = 1; seed <= seeds; seed += 1) {
      const steps = randomSteps(seed);
      const shared = runWorkspace(steps);
      for (const index of shared.keys()) {
        const alone = runWorkspace(steps.filter((step) => step.project === index));
        expect(shared.get(index), `seed ${seed}, project ${index}: ${JSON.stringify(steps)}`).toEqual(alone.get(index));
      }
    }
  }, 600_000);
});

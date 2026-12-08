import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createMcpServer } from '../src/index.js';

const root = mkdtempSync(path.join(os.tmpdir(), 'dss-project-isolation-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** `full` introduces a project. `short` is the least a later call has to say to mean the same project. */
const PROJECTS: Array<{ full: Record<string, unknown>; short: Record<string, unknown> }> = [
  {
    full: {
      prompt: '정산 서비스',
      domain: 'fintech',
      locale: 'ko-KR',
      systemName: '한결 페이',
      brief: { visibility: 'private' },
    },
    short: { systemName: '한결 페이' },
  },
  {
    // The prompt has a name label that reads differently from the stated name.
    full: {
      prompt: '브랜드명: 바른 은행 정산 앱',
      domain: 'fintech',
      locale: 'ko-KR',
      systemName: '바른 은행',
    },
    short: { systemName: '바른 은행' },
  },
  {
    full: {
      prompt: 'Settlement',
      domain: 'fintech',
      locale: 'ko-KR',
      systemName: 'Acme',
      brief: { projectId: 'p1' },
    },
    short: { brief: { projectId: 'p1' } },
  },
  {
    full: {
      prompt: 'Settlement',
      domain: 'fintech',
      locale: 'ko-KR',
      systemName: 'Acme',
      brief: { projectId: 'p2' },
    },
    short: { brief: { projectId: 'p2' } },
  },
  {
    full: { prompt: 'Learning', domain: 'education', locale: 'en-US', systemName: 'Acme' },
    short: { systemName: 'Acme', domain: 'education' },
  },
  {
    full: { prompt: '学習サービス', domain: 'education', locale: 'ja-JP' },
    short: { domain: 'education', locale: 'ja-JP' },
  },
  // Unnamed, with the domain and locale a call without a brief would default to.
  { full: { prompt: 'Modern web design system' }, short: { domain: 'universal', locale: 'en-US' } },
];
const ACTIONS = [
  'generate',
  'propose',
  'generateDirection',
  'feedback',
  'directionFeedback',
  'remix',
  'pickDirection',
  'promptDirection',
  'rename',
  'rollback',
  'rollbackToFirst',
  'edit',
  'decide',
  'evaluate',
] as const;
const FORMS = ['full', 'short', 'reworded'] as const;
type Step = { project: number; action: (typeof ACTIONS)[number]; form: (typeof FORMS)[number] };

let sessions = 0;

/** Runs the steps in one session and returns, per project, what each of its generations produced. */
async function runSession(steps: Step[]): Promise<Map<number, unknown[]>> {
  sessions += 1;
  const stateDir = path.join(root, `state-${sessions}`);
  const server = createMcpServer({ workspaceRoot: root, stateDir });
  const call = async (tool: string, args: Record<string, unknown>) => {
    const res = await server.callTool(tool, args);
    expect(res.isError, `${tool}: ${JSON.stringify(res.content)}`).toBe(false);
    return res.structuredContent as Record<string, any>;
  };
  const results = new Map<number, unknown[]>();
  try {
    const introduced = new Set<number>();
    const proposed = new Set<number>();
    const firstRevision = new Map<number, number>();
    for (const { project, action, form } of steps) {
      const { full, short } = PROJECTS[project]!;
      const brief =
        form === 'full' || !introduced.has(project)
          ? full
          : form === 'short'
            ? short
            : { ...short, prompt: 'Make it calmer' };
      introduced.add(project);
      const generate = async (
        extra: Record<string, unknown> = {},
        stated: Record<string, unknown> = brief,
      ) => {
        const made = await call('dss_generate_system', { ...stated, scale: 'starter', ...extra });
        if (!firstRevision.has(project)) firstRevision.set(project, made['revision']);
        if (stated === brief && brief['systemName'])
          expect(made['systemName']).toBe(full['systemName']);
        results.set(project, [
          ...(results.get(project) ?? []),
          {
            name: made['systemName'],
            folder: path.relative(stateDir, made['outputDir']),
            direction: made['appliedDirectionId'],
            visibility: made['spec'].metadata.visibility,
            tokens: made['spec'].tokens.map((t: { name: string; value: unknown }) => [
              t.name,
              t.value,
            ]),
            decisions: made['spec'].decisions.map((d: { title: string }) => d.title),
          },
        ]);
        return made;
      };
      if (action === 'generate') await generate();
      if (action === 'rename') {
        await generate();
        await generate({}, { systemName: `Renamed ${project}` });
      }
      if (action === 'rollback') {
        const { revision } = await generate();
        await call('dss_apply_feedback', { feedback: '답답해' });
        await call('dss_history_rollback', { action: 'rollback', targetRevision: revision });
      }
      if (action === 'rollbackToFirst') {
        if (!firstRevision.has(project)) await generate();
        await call('dss_history_rollback', {
          action: 'rollback',
          targetRevision: firstRevision.get(project),
        });
        await call('dss_apply_feedback', { feedback: '좀 더 쫀득하게' });
      }
      if (action === 'edit') {
        await generate();
        await call('dss_apply_feedback', { feedback: '답답해' });
        await call('dss_edit_ssot', {
          edits: [
            {
              propertyPath: 'tokens.color-brand-primary',
              value: '#0F4C81',
              channel: 'studio',
              rationale: 'Test',
            },
          ],
        });
      }
      if (action === 'decide') {
        await generate();
        await call('dss_apply_feedback', { feedback: '좀 더 쫀득하게' });
        await call('dss_record_decision', {
          title: 'Keep it',
          purpose: 'Test',
          chosen: 'Yes',
          alternatives: [],
        });
      }
      if (action === 'evaluate') {
        await generate();
        const { evaluation } = await call('dss_evaluate_design', {});
        expect(evaluation.overallScore).toBeTypeOf('number');
        results.get(project)!.push({ score: evaluation.overallScore });
      }
      if (action === 'feedback') {
        await generate();
        await call('dss_apply_feedback', { feedback: project % 2 ? '답답해' : '좀 더 쫀득하게' });
      }
      if (['propose', 'generateDirection', 'directionFeedback', 'remix'].includes(action)) {
        await call('dss_propose_directions', brief);
        proposed.add(project);
      }
      if (action === 'pickDirection')
        await generate(proposed.has(project) ? { directionId: 'direction-b' } : {});
      if (action === 'promptDirection') {
        await call('dss_propose_directions', brief);
        proposed.add(project);
        await generate({}, { directionId: 'direction-b', prompt: '결제 화면을 더 강조해줘' });
      }
      if (action === 'generateDirection') await generate({ directionId: 'direction-a' });
      if (action === 'directionFeedback') {
        const { revision } = await call('dss_apply_feedback', {
          directionId: 'direction-b',
          feedback: '답답해',
        });
        if (!firstRevision.has(project)) firstRevision.set(project, revision);
      }
      if (action === 'remix') {
        await call('dss_remix_directions', {
          atmosphereFrom: 'direction-a',
          colorsFrom: 'direction-c',
        });
      }
    }
  } finally {
    await server.close();
  }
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
    ...PROJECTS.map((_, project) => ({
      project,
      action: 'generate' as const,
      form: 'short' as const,
    })),
  ];
}

describe('project isolation', () => {
  it('gives every project the same result in a shared session as in a session of its own', async () => {
    const seeds = Number(process.env['DSS_ISOLATION_SEEDS'] ?? 12);
    for (let seed = 1; seed <= seeds; seed += 1) {
      const steps = randomSteps(seed);
      const shared = await runSession(steps);
      for (const project of shared.keys()) {
        const alone = await runSession(steps.filter((step) => step.project === project));
        expect(
          shared.get(project),
          `seed ${seed}, project ${project}: ${JSON.stringify(steps)}`,
        ).toEqual(alone.get(project));
      }
    }
  }, 600_000);
});

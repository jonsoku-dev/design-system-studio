import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type { DesignSystemSpec } from '@dss/core-graph';
import { afterAll, describe, expect, it } from 'vitest';
import { createMcpServer, runCli } from '../src/index.js';

const root = mkdtempSync(path.join(os.tmpdir(), 'dss-inherit-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('dss_inherit', () => {
  it('extends a base system, keeps local overrides and holds breaking changes for a person', async () => {
    const workspace = path.join(root, 'workspace');
    const stateDir = path.join(root, 'state');
    mkdirSync(workspace);
    const server = createMcpServer({ workspaceRoot: workspace, stateDir });

    const generated = await server.callTool('dss_generate_system', {
      prompt: 'Company design system',
      systemName: 'Acme Base',
    });
    expect(generated.isError).toBe(false);
    const baseSpecPath = (generated.structuredContent as { specPath: string }).specPath;
    const v1 = JSON.parse(readFileSync(baseSpecPath, 'utf8')) as DesignSystemSpec;

    const [safeToken, overriddenToken] = v1.tokens.filter((t) => typeof t.value === 'string');
    const component = v1.components.find((c) => c.props.length > 0)!;
    const v2: DesignSystemSpec = structuredClone({ ...v1, version: '1.1.0' });
    v2.tokens.find((t) => t.id === safeToken!.id)!.value = '#101010';
    v2.tokens.find((t) => t.id === overriddenToken!.id)!.value = '#202020';
    v2.components.find((c) => c.id === component.id)!.props.shift();
    const v2Path = path.join(workspace, 'base-v2.json');
    writeFileSync(v2Path, JSON.stringify(v2));

    const created = await server.callTool('dss_inherit', {
      action: 'create',
      childId: 'partner-app',
      specPath: baseSpecPath,
      tokenOverrides: { [overriddenToken!.id]: { value: '#ff0000' } },
    });
    expect(created.isError).toBe(false);
    expect(
      (created.structuredContent as { child: { policy: { pinnedVersion: string } } }).child,
    ).toMatchObject({ policy: { pinnedVersion: v1.version } });

    const planned = await server.callTool('dss_inherit', {
      action: 'plan',
      childId: 'partner-app',
      specPath: v2Path,
    });
    const plan = planned.structuredContent as Record<string, Array<{ path: string }>>;
    expect(plan['safeChanges']!.map((c) => c.path)).toContain(`tokens.${safeToken!.id}`);
    expect(plan['conflictingChanges']!.map((c) => c.path)).toContain(
      `tokens.${overriddenToken!.id}`,
    );
    expect(plan['breakingChanges']!.map((c) => c.path)).toEqual([`components.${component.id}`]);

    const applied = await server.callTool('dss_inherit', {
      action: 'apply',
      childId: 'partner-app',
      specPath: v2Path,
      approvalGranted: true,
      approvedBreakingPaths: [`components.${component.id}`],
    });
    const result = applied.structuredContent as {
      pendingApprovalPaths: string[];
      effectiveSpec: DesignSystemSpec;
    };
    expect(result.pendingApprovalPaths).toEqual([`components.${component.id}`]);
    const tokenValue = (id: string): unknown =>
      result.effectiveSpec.tokens.find((t) => t.id === id)?.value;
    expect(tokenValue(safeToken!.id)).toBe('#101010');
    expect(tokenValue(overriddenToken!.id)).toBe('#ff0000');
    expect(result.effectiveSpec.components.find((c) => c.id === component.id)?.props).toEqual(
      component.props,
    );

    const forged = await server.callTool('dss_inherit', {
      action: 'apply',
      childId: 'partner-app',
      specPath: v2Path,
      decidedBy: 'Aiko Tanaka',
      humanApprovalToken: 'hat_forged',
    });
    expect(forged.isError).toBe(true);

    expect(existsSync(path.join(stateDir, 'inherited', 'partner-app.json'))).toBe(true);
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (chunk: Buffer) => chunks.push(chunk));
    const prompts: string[] = [];
    const exitCode = await runCli(
      [
        'inherit',
        'apply',
        '--child-id',
        'partner-app',
        '--spec',
        v2Path,
        '--decided-by',
        'Aiko Tanaka',
        '--workspace',
        workspace,
        '--state-dir',
        stateDir,
      ],
      {
        stdout: out,
        stderr: new PassThrough(),
        isInteractiveTty: true,
        interactiveConfirm: async (prompt) => {
          prompts.push(prompt);
          return true;
        },
      },
    );
    expect(exitCode).toBe(0);
    expect(prompts).toHaveLength(1);
    const approved = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      appliedPaths: string[];
      pendingApprovalPaths: string[];
      effectiveSpec: DesignSystemSpec;
    };
    expect(approved.appliedPaths).toEqual([`components.${component.id}`]);
    expect(approved.pendingApprovalPaths).toEqual([]);
    expect(approved.effectiveSpec.tokens.find((t) => t.id === overriddenToken!.id)?.value).toBe(
      '#ff0000',
    );
  }, 60_000);
});

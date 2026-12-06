import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { formatGraphUrn, TripleGraphStore } from '@dss/core-graph';
import { resolveRuntimePaths, runCli } from '../src/index.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '..', '..', '..');
const cliDistPath = path.resolve(testDir, '..', 'dist', 'cli-entry.js');

function ensureWorkspaceWithProjectGraph(tmpDir: string): string {
  const existingGraph = path.join(repoRoot, 'graph', 'project-graph.json');
  if (existsSync(existingGraph)) {
    return repoRoot;
  }

  // Isolated review snapshot compatibility: seed a minimal valid TripleGraphStore fixture
  const fixtureWorkspace = path.join(tmpDir, 'isolated-graph-workspace');
  const graphFile = path.join(fixtureWorkspace, 'graph', 'project-graph.json');
  const store = new TripleGraphStore({ version: '1.0.0' });
  const reqUrn = formatGraphUrn({
    scope: 'project',
    kind: 'Requirement',
    slug: 'design-direction-diversity',
    version: '1',
  });
  const decUrn = formatGraphUrn({
    scope: 'project',
    kind: 'DesignDecision',
    slug: 'Q23',
    version: '1',
  });
  const modUrn = formatGraphUrn({
    scope: 'project',
    kind: 'Module',
    slug: 'packages/mcp-server',
    version: '1.0.0',
  });
  store.upsertNodes([
    {
      id: reqUrn,
      scope: 'project',
      kind: 'Requirement',
      slug: 'design-direction-diversity',
      version: '1',
      title: 'Design direction diversity requirement',
      summary: 'Propose 3 distinct design direction candidates.',
      status: 'verified',
    },
    {
      id: decUrn,
      scope: 'project',
      kind: 'DesignDecision',
      slug: 'Q23',
      version: '1',
      title: 'Q23: Design direction diversity threshold',
      summary: 'Enforce >=3 distinct directions with measurable visual separation.',
      status: 'verified',
    },
    {
      id: modUrn,
      scope: 'project',
      kind: 'Module',
      slug: 'packages/mcp-server',
      version: '1.0.0',
      title: '@dss/mcp-server runtime',
      summary: 'CLI and MCP runtime package.',
      status: 'verified',
    },
  ]);
  store.addEdges([
    { id: 'e-q23-req', source: decUrn, relation: 'derives_from', target: reqUrn },
    { id: 'e-mod-q23', source: modUrn, relation: 'implements', target: decUrn },
  ]);
  store.saveToFile(graphFile);
  return fixtureWorkspace;
}

async function captureCli(
  argv: string[],
  extra?: Parameters<typeof runCli>[1],
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const stdoutStream = new PassThrough();
  const stderrStream = new PassThrough();
  const outChunks: Buffer[] = [];
  const errChunks: Buffer[] = [];
  stdoutStream.on('data', (c: Buffer) => outChunks.push(c));
  stderrStream.on('data', (c: Buffer) => errChunks.push(c));

  const exitCode = await runCli(argv, {
    ...extra,
    stdout: stdoutStream,
    stderr: stderrStream,
  });

  return {
    exitCode,
    stdout: Buffer.concat(outChunks).toString('utf8'),
    stderr: Buffer.concat(errChunks).toString('utf8'),
  };
}

describe('CLI subcommands & runtime path resolution', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('resolves bundled sibling ./knowledge/v1.0.0 cleanly while separating pluginRuntimeDir from userWorkspaceRoot (HIGH #3)', () => {
    const tmpPluginDir = mkdtempSync(path.join(os.tmpdir(), 'dss-plugin-layout-'));
    const userProjectDir = mkdtempSync(path.join(os.tmpdir(), 'dss-user-proj-'));
    tempDirs.push(tmpPluginDir, userProjectDir);
    const runtimeDir = path.join(tmpPluginDir, 'runtime');
    const bundledKnowledge = path.join(runtimeDir, 'knowledge', 'v1.0.0');
    mkdirSync(bundledKnowledge, { recursive: true });
    writeFileSync(path.join(bundledKnowledge, 'catalog.json'), '{"version":"1.0.0","sources":[],"patterns":[],"antiPatterns":[],"decisions":[]}');

    const resolved = resolveRuntimePaths({
      runtimeDir,
      cwd: userProjectDir,
      env: {},
    });
    expect(resolved.knowledgeDir).toBe(bundledKnowledge);
    // workspaceRoot MUST stay at userProjectDir, NEVER fall back to plugin runtimeDir!
    expect(resolved.workspaceRoot).toBe(path.resolve(userProjectDir));
    expect(resolved.stateDir).toBe(path.join(path.resolve(userProjectDir), '.dss'));
  });

  it('runs version and help via real node dist/cli-entry.js process', () => {
    const verOut = execFileSync(process.execPath, [cliDistPath, 'version'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(verOut.trim()).toBe('design-system-studio 1.0.0');

    const helpOut = execFileSync(process.execPath, [cliDistPath, 'help'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(helpOut).toContain('Commands:');
    expect(helpOut).toContain('benchmark <list|compare|register>');
  });

  it('executes directions, generate, extract, audit, graph, benchmark, and improve CLI subcommands', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dss-cli-flow-'));
    tempDirs.push(tmpDir);
    const stateDir = path.join(tmpDir, 'state');

    // 1. directions
    const dirOut = path.join(stateDir, 'dirs');
    const dirsRes = await captureCli([
      'directions',
      '--prompt',
      'Fintech mobile app design system',
      '--locale',
      'ko-KR',
      '--out-dir',
      dirOut,
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(dirsRes.exitCode).toBe(0);
    const dirsJson = JSON.parse(dirsRes.stdout) as { directions: unknown[]; writtenFiles: string[] };
    expect(dirsJson.directions).toHaveLength(3);
    expect(dirsJson.writtenFiles.length).toBeGreaterThanOrEqual(4);

    // 2. generate
    const genOut = path.join(stateDir, 'gen-ds');
    const genRes = await captureCli([
      'generate',
      '--prompt',
      'B2B SaaS analytics dashboard design system',
      '--scale',
      'starter',
      '--locale',
      'en-US',
      '--out-dir',
      genOut,
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(genRes.exitCode).toBe(0);
    const specPath = path.join(genOut, 'spec', 'design-system.spec.json');
    expect(existsSync(specPath)).toBe(true);

    // 3. extract + audit against a sample project
    const sampleApp = path.join(tmpDir, 'sample-app');
    mkdirSync(sampleApp, { recursive: true });
    writeFileSync(
      path.join(sampleApp, 'Card.tsx'),
      'export function CustomCard() { return <div style={{ color: "#ff00aa", borderRadius: "14px" }} />; }\n',
      'utf8',
    );
    const extractedSpecOut = path.join(stateDir, 'extracted.spec.json');
    const extractRes = await captureCli([
      'extract',
      '--project-dir',
      sampleApp,
      '--out',
      extractedSpecOut,
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(extractRes.exitCode).toBe(0);
    expect(existsSync(extractedSpecOut)).toBe(true);

    const auditRes = await captureCli([
      'audit',
      '--project-dir',
      sampleApp,
      '--spec',
      specPath,
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(auditRes.exitCode).toBe(0);
    const auditJson = JSON.parse(auditRes.stdout) as { passed: boolean; violations: unknown[] };
    expect(auditJson.passed).toBe(false);
    expect(auditJson.violations.length).toBeGreaterThan(0);

    // 4. graph query & consistency
    const graphWorkspace = ensureWorkspaceWithProjectGraph(tmpDir);
    const graphStatus = await captureCli([
      'graph',
      'status',
      '--workspace',
      graphWorkspace,
      '--knowledge-dir',
      path.join(repoRoot, 'knowledge', 'v1.0.0'),
      '--state-dir',
      stateDir,
    ]);
    expect(graphStatus.exitCode).toBe(0);
    expect(JSON.parse(graphStatus.stdout).summary.counts.totalNodes).toBeGreaterThan(0);

    const graphConsistency = await captureCli([
      'graph',
      'consistency',
      '--workspace',
      graphWorkspace,
      '--knowledge-dir',
      path.join(repoRoot, 'knowledge', 'v1.0.0'),
      '--state-dir',
      stateDir,
    ]);
    expect(graphConsistency.exitCode).toBe(0);
    expect(['pass', 'blocked']).toContain(JSON.parse(graphConsistency.stdout).verdict);

    // 5. benchmark list, compare, register
    const benchList = await captureCli([
      'benchmark',
      'list',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(benchList.exitCode).toBe(0);
    expect(JSON.parse(benchList.stdout).counts.sources).toBeGreaterThan(0);

    const benchCompare = await captureCli([
      'benchmark',
      'compare',
      '--component',
      'Button',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(benchCompare.exitCode).toBe(0);
    expect(JSON.parse(benchCompare.stdout).component).toBe('Button');

    const benchReg = await captureCli([
      'benchmark',
      'register',
      '--slug',
      'my-private-ui',
      '--name',
      'My Private UI',
      '--source-kind',
      'local-library',
      '--location',
      './internal-ui',
      '--visibility',
      'private',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(benchReg.exitCode).toBe(0);
    expect(JSON.parse(benchReg.stdout).entry.visibility).toBe('private');

    // 6. improve scan & metrics
    const impScan = await captureCli([
      'improve',
      'scan',
      '--trigger',
      'periodic',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(impScan.exitCode).toBe(0);
    expect(JSON.parse(impScan.stdout).stopReason).toBe('completed');

    // 7. studio command with injected mock loader (--once for fast non-blocking CLI test)
    const studioRes = await captureCli(
      ['studio', '--port', '4444', '--once', '--workspace', repoRoot, '--state-dir', stateDir],
      {
        studioLoader: async () => ({
          startStudioServer: async (opts) => ({
            url: `http://127.0.0.1:${opts.port ?? 4444}`,
            host: '127.0.0.1',
            port: opts.port ?? 4444,
            close: async () => {},
            getStateSummary: () => ({ ok: true }),
          }),
        }),
      },
    );
    expect(studioRes.exitCode).toBe(0);
    expect(JSON.parse(studioRes.stdout).port).toBe(4444);
  });
});

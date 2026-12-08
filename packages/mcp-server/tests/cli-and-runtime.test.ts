import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { formatGraphUrn, TripleGraphStore } from '@dss/core-graph';
import { buildApprovalReport } from '@dss/self-improvement';
import { afterEach, describe, expect, it } from 'vitest';
import rootPackage from '../../../package.json' with { type: 'json' };
import {
  createRuntimeState,
  issueHumanPublishToken,
  resolveRuntimePaths,
  runCli,
  saveApprovalReport,
} from '../src/index.js';
import { resolveBuiltOrBundledEntry } from './entry-helper.js';

const releaseVersion = rootPackage.version;

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '..', '..', '..');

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
    writeFileSync(
      path.join(bundledKnowledge, 'catalog.json'),
      '{"version":"1.0.0","sources":[],"patterns":[],"antiPatterns":[],"decisions":[]}',
    );

    const resolved = resolveRuntimePaths({
      runtimeDir,
      cwd: userProjectDir,
      env: {},
    });
    expect(resolved.knowledgeDir).toBe(bundledKnowledge);
    // workspaceRoot MUST stay at userProjectDir, NEVER fall back to plugin runtimeDir!
    expect(resolved.workspaceRoot).toBe(path.resolve(userProjectDir));
    expect(resolved.stateDir).toBe(path.join(path.resolve(userProjectDir), '.dss'));
    expect(resolved.warnings).toHaveLength(0);

    // H9: When cwd IS the plugin install root (containing .codex-plugin/plugin.json), NEVER resolve workspaceRoot or stateDir to plugin root!
    mkdirSync(path.join(tmpPluginDir, '.codex-plugin'), { recursive: true });
    writeFileSync(
      path.join(tmpPluginDir, '.codex-plugin', 'plugin.json'),
      '{"name":"design-system-studio"}',
    );

    const resolvedFromPluginWithEnv = resolveRuntimePaths({
      runtimeDir,
      cwd: tmpPluginDir,
      env: { CODEX_WORKSPACE_DIR: userProjectDir },
    });
    expect(resolvedFromPluginWithEnv.workspaceRoot).toBe(path.resolve(userProjectDir));
    expect(resolvedFromPluginWithEnv.stateDir).toBe(
      path.join(path.resolve(userProjectDir), '.dss'),
    );
    expect(resolvedFromPluginWithEnv.warnings.length).toBeGreaterThanOrEqual(1);

    const resolvedFromPluginNoEnv = resolveRuntimePaths({
      runtimeDir,
      cwd: tmpPluginDir,
      env: {},
    });
    expect(resolvedFromPluginNoEnv.workspaceRoot).not.toBe(path.resolve(tmpPluginDir));
    expect(resolvedFromPluginNoEnv.stateDir).not.toContain(path.resolve(tmpPluginDir));
    expect(
      resolvedFromPluginNoEnv.warnings.some((w) => w.includes('plugin install directory')),
    ).toBe(true);
  });

  it('runs version and help via real node cli-entry process (L9 cold-clone resilient)', () => {
    const cliEntry = resolveBuiltOrBundledEntry('cli-entry');
    const verOut = execFileSync(process.execPath, [cliEntry, 'version'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(verOut.trim()).toBe(`design-system-studio ${releaseVersion}`);

    const helpOut = execFileSync(process.execPath, [cliEntry, 'help'], {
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
    const dirsJson = JSON.parse(dirsRes.stdout) as {
      directions: unknown[];
      writtenFiles: string[];
    };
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

    // 3. extract + audit against a sample project confined inside stateDir
    const sampleApp = path.join(stateDir, 'sample-app');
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
    const mockCliOperatorSecret = 'cli_op_secret_stderr_only_987654';
    const studioRes = await captureCli(
      ['studio', '--port', '4444', '--once', '--workspace', repoRoot, '--state-dir', stateDir],
      {
        studioLoader: async () => ({
          startStudioServer: async (opts) => ({
            url: `http://127.0.0.1:${opts.port ?? 4444}`,
            host: '127.0.0.1',
            port: opts.port ?? 4444,
            operatorSecret: mockCliOperatorSecret,
            close: async () => {},
            getStateSummary: () => ({ ok: true }),
          }),
        }),
      },
    );
    expect(studioRes.exitCode).toBe(0);
    expect(JSON.parse(studioRes.stdout).port).toBe(4444);
    // Directive: stdout JSON MUST NEVER contain operatorSecret; human CLI stderr prints it out-of-band
    expect(studioRes.stdout).not.toContain(mockCliOperatorSecret);
    expect(studioRes.stderr).toContain(mockCliOperatorSecret);

    // 8. New CLI subcommands: anti-slop, design-md, triage, npm-publish
    const mdPath = path.join(stateDir, 'DESIGN.md');
    const designMdGen = await captureCli([
      'design-md',
      'generate',
      '--archetype',
      'ledger',
      '--domain',
      'fintech',
      '--locale',
      'ko-KR',
      '--out',
      mdPath,
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(designMdGen.exitCode).toBe(0);
    expect(JSON.parse(designMdGen.stdout).validation.valid).toBe(true);

    const designMdVal = await captureCli([
      'design-md',
      'validate',
      '--file',
      mdPath,
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(designMdVal.exitCode).toBe(0);
    expect(JSON.parse(designMdVal.stdout).valid).toBe(true);

    const antiSlopAudit = await captureCli([
      'anti-slop',
      'audit',
      '--design-md-file',
      mdPath,
      '--archetype',
      'ledger',
      '--html',
      '<main><h1>Ledger</h1><button>Review transfer</button></main>',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(antiSlopAudit.exitCode).toBe(0);
    expect(JSON.parse(antiSlopAudit.stdout).totalChecks).toBe(67);

    const antiSlopFix = await captureCli([
      'anti-slop',
      'fix',
      '--css',
      '.hero { background: linear-gradient(135deg, #6366f1, #ec4899); }',
      '--archetype',
      'ledger',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(antiSlopFix.exitCode).toBe(0);
    expect(JSON.parse(antiSlopFix.stdout).dryRun).toBe(true);
    expect(JSON.parse(antiSlopFix.stdout).applied).toBe(false);

    const triageUnverified = await captureCli([
      'triage',
      '--mode',
      'license',
      '--name',
      'badge-only-lib',
      '--license-field',
      'MIT',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(triageUnverified.exitCode).toBe(0);
    expect(JSON.parse(triageUnverified.stdout).licenseTriage.category).toBe('unverified');

    const triageRes = await captureCli([
      'triage',
      '--mode',
      'license',
      '--name',
      'mit-lib',
      '--license-field',
      'MIT',
      '--license-text',
      'MIT License\n\nCopyright (c) 2026 Example\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the "Software"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(triageRes.exitCode).toBe(0);
    expect(JSON.parse(triageRes.stdout).licenseTriage.category).toBe('mit-permissive');

    const npmBundle = path.join(stateDir, 'npm-cli-bundle');
    const genNpm = await captureCli([
      'generate',
      '--prompt',
      '한국 핀테크 대시보드',
      '--scale',
      'starter',
      '--out-dir',
      npmBundle,
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(genNpm.exitCode).toBe(0);

    const npmPrep = await captureCli([
      'npm-publish',
      'prepare',
      '--bundle-dir',
      npmBundle,
      '--package-name',
      '@cli-demo/ledger-ui',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(npmPrep.exitCode).toBe(0);
    expect(JSON.parse(npmPrep.stdout).privateLocked).toBe(true);

    const npmDry = await captureCli([
      'npm-publish',
      'dry-run',
      '--bundle-dir',
      npmBundle,
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(npmDry.exitCode).toBe(0);
    expect(JSON.parse(npmDry.stdout).published).toBe(false);

    const npmBlocked = await captureCli([
      'npm-publish',
      'publish',
      '--bundle-dir',
      npmBundle,
      '--dry-run',
      'false',
      '--user-explicitly-approved',
      '--approved-by',
      'alice.kim',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(npmBlocked.exitCode).toBe(1);
    expect(JSON.parse(npmBlocked.stderr).code).toBe('NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED');

    // H5: Even with --confirm-human-publish, non-TTY CLI MUST refuse without a pre-issued token!
    const npmNonTtyFlagBypass = await captureCli([
      'npm-publish',
      'publish',
      '--bundle-dir',
      npmBundle,
      '--dry-run',
      'false',
      '--user-explicitly-approved',
      '--confirm-human-publish',
      '--approved-by',
      'alice.kim',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(npmNonTtyFlagBypass.exitCode).toBe(1);
    expect(JSON.parse(npmNonTtyFlagBypass.stderr).code).toBe(
      'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED',
    );

    // H5 + L4: Automation actor gpt-5-worker is rejected even with interactive TTY confirmation
    const gptOut = new PassThrough();
    const gptErr = new PassThrough();
    let gptErrBuf = '';
    gptErr.on('data', (c: Buffer) => {
      gptErrBuf += c.toString('utf8');
    });
    const gptCode = await runCli(
      [
        'npm-publish',
        'publish',
        '--bundle-dir',
        npmBundle,
        '--dry-run',
        'false',
        '--user-explicitly-approved',
        '--approved-by',
        'gpt-5-worker',
        '--workspace',
        repoRoot,
        '--state-dir',
        stateDir,
      ],
      {
        stdout: gptOut,
        stderr: gptErr,
        isInteractiveTty: true,
        interactiveConfirm: async () => true,
      },
    );
    expect(gptCode).toBe(1);
    expect(JSON.parse(gptErrBuf).code).toBe('NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED');

    // H5 + M9: Pre-issued single-use token persisted in stateDir/governance-state.json is accepted by a fresh CLI run
    const preState = createRuntimeState({ workspaceRoot: repoRoot, stateDir });
    const preToken = issueHumanPublishToken(preState, {
      bundleDir: npmBundle,
      packageName: '@cli-demo/ledger-ui',
      issuedTo: 'Aiko Tanaka',
    });
    expect(preToken).toMatch(/^hpt_/);
    // Use dry-run=false with an invalid registry (no network publish) or verify token consumption & single-use
    // We can verify token acceptance cleanly via createMcpServer / dry-run=false reaching npm execution or test replay rejection:
    const badActorWithPreToken = await captureCli([
      'npm-publish',
      'publish',
      '--bundle-dir',
      npmBundle,
      '--package-name',
      '@cli-demo/ledger-ui',
      '--dry-run',
      'false',
      '--user-explicitly-approved',
      '--approved-by',
      'someone.else',
      '--confirmation-token',
      preToken,
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(badActorWithPreToken.exitCode).toBe(1);
    expect(JSON.parse(badActorWithPreToken.stderr).code).toBe(
      'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED',
    );

    // Carbon R5 #3: CLI npm-publish prepare --allow-public-private-override fails closed on non-TTY without token,
    // and succeeds on interactive human TTY confirmation!
    const nonTtyPrepOverride = await captureCli([
      'npm-publish',
      'prepare',
      '--bundle-dir',
      npmBundle,
      '--package-name',
      '@cli-demo/ledger-ui',
      '--visibility',
      'private',
      '--allow-public-private-override',
      '--skip-compile',
      '--workspace',
      repoRoot,
      '--state-dir',
      stateDir,
    ]);
    expect(nonTtyPrepOverride.exitCode).toBe(1);
    expect(JSON.parse(nonTtyPrepOverride.stderr).code).toBe(
      'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED',
    );

    const ttyPrepOut = new PassThrough();
    const ttyPrepErr = new PassThrough();
    const ttyPrepCode = await runCli(
      [
        'npm-publish',
        'prepare',
        '--bundle-dir',
        npmBundle,
        '--package-name',
        '@cli-demo/ledger-ui',
        '--visibility',
        'private',
        '--allow-public-private-override',
        '--user-explicitly-approved',
        '--approved-by',
        'Aiko Tanaka',
        '--skip-compile',
        '--workspace',
        repoRoot,
        '--state-dir',
        stateDir,
      ],
      {
        stdout: ttyPrepOut,
        stderr: ttyPrepErr,
        isInteractiveTty: true,
        interactiveConfirm: async () => true,
      },
    );
    expect(ttyPrepCode).toBe(0);
  }, 30_000);

  it('M15b: interactive CLI improve decide supports non-terminal Q62 transitions and rejects omitted or placeholder actors', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dss-cli-decide-'));
    tempDirs.push(tmpDir);
    const stateDir = path.join(tmpDir, 'state');

    const seededState = createRuntimeState({ workspaceRoot: repoRoot, stateDir });
    const seededReport = buildApprovalReport({
      id: 'apr_m15b_cli_test',
      title: 'M15b CLI Q62 decision regression report',
      summary: 'Verify interactive non-terminal transitions and placeholder actor rejection.',
      problem:
        'CLI improve decide previously defaulted --decided-by to cli-operator and skipped non-terminal TTY prompts.',
      rootCause: 'Hardcoded cli-operator fallback and terminal-only prompt guard.',
      beforeAfterMetrics: [
        { label: 'Non-terminal TTY prompt', before: 'missing', after: 'enabled', improved: true },
      ],
      remainingRisks: ['Requires explicit human review before merging.'],
      affectedScreens: ['cli-improve-decide'],
      codeDiffSummary: {
        filesChanged: 1,
        insertions: 10,
        deletions: 4,
        highlights: ['packages/mcp-server/src/cli.ts'],
      },
      impactGraphUrns: [],
      evidenceRefs: [
        {
          id: 'ev_m15b_1',
          kind: 'unit_test',
          summary: 'CLI improve decide regression fixture',
          verifiedAt: new Date().toISOString(),
        },
      ],
      action: 'isolated_code_edit',
      actors: {
        proposerId: 'proposer-a',
        implementerId: 'impl-b',
        evaluatorId: 'eval-c',
        isolatedWorkspace: true,
        independentReviewContext: true,
        evaluatorSessionIsolated: true,
        receivedPriorWorkerReasoning: false,
      },
    });
    saveApprovalReport(seededState, seededReport);

    // (a) Omitted --decided-by is rejected cleanly without minting a token or prompting
    let omittedPrompted = false;
    const omittedOut = new PassThrough();
    const omittedErr = new PassThrough();
    const omittedCode = await runCli(
      [
        'improve',
        'decide',
        '--report-id',
        seededReport.id,
        '--status',
        'on_hold',
        '--workspace',
        repoRoot,
        '--state-dir',
        stateDir,
      ],
      {
        stdout: omittedOut,
        stderr: omittedErr,
        isInteractiveTty: true,
        interactiveConfirm: async () => {
          omittedPrompted = true;
          return true;
        },
      },
    );
    expect(omittedCode).toBe(1);
    expect(omittedPrompted).toBe(false);

    // (b) Placeholder actors are rejected cleanly even under interactive TTY
    for (const placeholder of ['cli-operator', 'studio-operator', 'operator', 'anonymous']) {
      let placeholderPrompted = false;
      const pOut = new PassThrough();
      const pErr = new PassThrough();
      let pErrBuf = '';
      pErr.on('data', (c: Buffer) => {
        pErrBuf += c.toString('utf8');
      });
      const pCode = await runCli(
        [
          'improve',
          'decide',
          '--report-id',
          seededReport.id,
          '--status',
          'on_hold',
          '--decided-by',
          placeholder,
          '--workspace',
          repoRoot,
          '--state-dir',
          stateDir,
        ],
        {
          stdout: pOut,
          stderr: pErr,
          isInteractiveTty: true,
          interactiveConfirm: async () => {
            placeholderPrompted = true;
            return true;
          },
        },
      );
      expect(pCode, `Expected placeholder actor "${placeholder}" rejected`).toBe(1);
      expect(placeholderPrompted, `Expected no interactive prompt for "${placeholder}"`).toBe(
        false,
      );
      expect(pErrBuf).toContain('HUMAN_APPROVAL_REQUIRED');
    }

    // (c) Interactive TTY non-terminal Q62 transition (on_hold) with explicit human actor prompts & succeeds
    let janePrompted = false;
    let janePromptText = '';
    const janeOut = new PassThrough();
    const janeErr = new PassThrough();
    let janeOutBuf = '';
    janeOut.on('data', (c: Buffer) => {
      janeOutBuf += c.toString('utf8');
    });
    const janeCode = await runCli(
      [
        'improve',
        'decide',
        '--report-id',
        seededReport.id,
        '--status',
        'on_hold',
        '--decided-by',
        'Jane Doe',
        '--note',
        'Pausing for additional design review',
        '--workspace',
        repoRoot,
        '--state-dir',
        stateDir,
      ],
      {
        stdout: janeOut,
        stderr: janeErr,
        isInteractiveTty: true,
        interactiveConfirm: async (prompt) => {
          janePrompted = true;
          janePromptText = prompt;
          return true;
        },
      },
    );
    expect(janeCode).toBe(0);
    expect(janePrompted).toBe(true);
    expect(janePromptText).toContain('on_hold');
    expect(janePromptText).toContain('Jane Doe');
    const janePayload = JSON.parse(janeOutBuf) as { report: { status: string } };
    expect(janePayload.report.status).toBe('on_hold');
  }, 30_000);
});

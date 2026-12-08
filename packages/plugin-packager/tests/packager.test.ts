import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import rootPackage from '../../../package.json' with { type: 'json' };
import {
  buildDeterministicZipBuffer,
  buildReleaseArtifacts,
  bundlePluginRuntimes,
  DETERMINISTIC_DOS_DATE,
  DETERMINISTIC_DOS_TIME,
  extractZipArchive,
  generateDeterministicPluginIconPng,
  readZipEntries,
  scanZipArchiveForLeaks,
  UNIX_MODE_EXECUTABLE,
  UNIX_MODE_REGULAR,
  writeDeterministicZip,
} from '../src/index.js';

const releaseVersion = rootPackage.version;

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('@dss/plugin-packager', () => {
  it('generates deterministic 512x512 RGBA PNG plugin icons using pure node:zlib', () => {
    const iconA = generateDeterministicPluginIconPng({ size: 512, accent: 'claude' });
    const iconB = generateDeterministicPluginIconPng({ size: 512, accent: 'claude' });
    const iconCodex = generateDeterministicPluginIconPng({ size: 512, accent: 'codex' });

    expect(iconA.equals(iconB)).toBe(true);
    expect(iconA.equals(iconCodex)).toBe(false);
    // Valid PNG signature + 512x512 IHDR dimensions
    expect(iconA.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(iconA.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(iconA.readUInt32BE(16)).toBe(512);
    expect(iconA.readUInt32BE(20)).toBe(512);
    expect(iconA.length).toBeGreaterThan(2048);
    expect(iconA.length).toBeLessThan(2 * 1024 * 1024);
  });

  it('builds byte-identical deterministic ZIP archives across separate directories with fixed timestamps and normalized permissions', () => {
    const dirA = makeTempDir('dss-zip-a-');
    const dirB = makeTempDir('dss-zip-b-');

    const entriesA = [
      { archivePath: 'z-last.txt', content: Buffer.from('last file\n', 'utf8') },
      {
        archivePath: 'runtime/cli.mjs',
        content: Buffer.from('#!/usr/bin/env node\nconsole.log("ok");\n', 'utf8'),
      },
      { archivePath: 'a-first.json', content: Buffer.from('{"ok":true}\n', 'utf8') },
    ];
    // Reverse input order to prove sorting determinism
    const entriesB = [...entriesA].reverse();

    const builtA = writeDeterministicZip(entriesA, path.join(dirA, 'out.zip'));
    const builtB = writeDeterministicZip(entriesB, path.join(dirB, 'out.zip'));

    expect(builtA.sha256).toBe(builtB.sha256);
    expect(builtA.entries).toEqual(['a-first.json', 'runtime/cli.mjs', 'z-last.txt']);

    const parsed = readZipEntries(builtA.archivePath);
    expect(parsed.map((e) => e.archivePath)).toEqual([
      'a-first.json',
      'runtime/cli.mjs',
      'z-last.txt',
    ]);
    for (const entry of parsed) {
      expect(entry.dosDate).toBe(DETERMINISTIC_DOS_DATE);
      expect(entry.dosTime).toBe(DETERMINISTIC_DOS_TIME);
    }
    expect(parsed[0]!.unixMode).toBe(UNIX_MODE_REGULAR);
    expect(parsed[1]!.unixMode).toBe(UNIX_MODE_EXECUTABLE);

    const extractDir = makeTempDir('dss-zip-ext-');
    extractZipArchive(builtA.archivePath, extractDir);
    expect(readFileSync(path.join(extractDir, 'a-first.json'), 'utf8')).toBe('{"ok":true}\n');
    expect(readFileSync(path.join(extractDir, 'runtime/cli.mjs'), 'utf8')).toContain(
      '#!/usr/bin/env node',
    );

    expect(() =>
      buildDeterministicZipBuffer([{ archivePath: '.DS_Store', content: Buffer.from('junk') }]),
    ).toThrow(/macOS metadata/);
    expect(() =>
      buildDeterministicZipBuffer([{ archivePath: '../escape.txt', content: Buffer.from('bad') }]),
    ).toThrow(/Unsafe archive entry path/);
  });

  it('rejects archives containing forbidden repos, interview docs, local paths, Windows paths, secrets, audit logs, or restricted code', () => {
    const licensesJson = readFileSync(
      path.join(workspaceRoot, 'knowledge', 'v1.0.0', 'licenses.json'),
      'utf8',
    );

    // 1. Clean archive including restricted license boundary metadata passes
    const cleanZip = buildDeterministicZipBuffer([
      { archivePath: 'README.md', content: Buffer.from('# Design System Studio\n', 'utf8') },
      {
        archivePath: 'runtime/knowledge/v1.0.0/licenses.json',
        content: Buffer.from(licensesJson, 'utf8'),
      },
    ]).buffer;
    const cleanScan = scanZipArchiveForLeaks(cleanZip, 'clean.zip');
    expect(cleanScan.passed).toBe(true);
    expect(cleanScan.licenseBoundaryVerified).toBe(true);
    expect(cleanScan.violations).toEqual([]);

    // 2. Dirty archive fails every forbidden leak category
    const dirtyZip = buildDeterministicZipBuffer([
      {
        archivePath: '.benchmark-workspace/radix-ui/Button.tsx',
        content: Buffer.from('export const Button = () => null;\n'),
      },
      {
        archivePath: 'docs/interview/users.md',
        content: Buffer.from('최초 요청 사용자 승인 U1\n'),
      },
      { archivePath: 'round-1.md', content: Buffer.from('인터뷰 종료 · 4개 라운드\n') },
      { archivePath: '.audit/log.txt', content: Buffer.from('audit\n') },
      { archivePath: 'decisions.tsv', content: Buffer.from('id\tdecision\n') },
      {
        archivePath: '.env',
        content: Buffer.from('OPENAI_API_KEY=sk-1234567890abcdefghijklmno\n'),
      },
      {
        archivePath: 'runtime/leaked-mac.mjs',
        content: Buffer.from('const p = "/Users/alice/project";\n'),
      },
      {
        archivePath: 'runtime/leaked-win.mjs',
        content: Buffer.from('const p = "C:\\\\Users\\\\alice\\\\repo";\n'),
      },
      {
        archivePath: 'runtime/leaked-key.txt',
        content: Buffer.from('-----BEGIN RSA PRIVATE KEY-----\nabc\n'),
      },
      {
        archivePath: 'runtime/leaked-toss.mjs',
        content: Buffer.from("import { Button } from '@toss/tds-mobile';\n"),
      },
      {
        archivePath: 'runtime/knowledge/v1.0.0/licenses.json',
        content: Buffer.from(
          JSON.stringify([{ slug: 'toss-tds', redistributionAllowed: true }]),
          'utf8',
        ),
      },
    ]).buffer;

    const dirtyScan = scanZipArchiveForLeaks(dirtyZip, 'dirty.zip');
    expect(dirtyScan.passed).toBe(false);
    const ruleIds = new Set(dirtyScan.violations.map((v) => v.ruleId));
    expect(ruleIds.has('FORBIDDEN_BENCHMARK_WORKSPACE')).toBe(true);
    expect(ruleIds.has('FORBIDDEN_INTERVIEW_DOCS')).toBe(true);
    expect(ruleIds.has('FORBIDDEN_AUDIT_ARTIFACTS')).toBe(true);
    expect(ruleIds.has('FORBIDDEN_DOTENV')).toBe(true);
    expect(ruleIds.has('LEAK_ABSOLUTE_MACHINE_PATH')).toBe(true);
    expect(ruleIds.has('LEAK_SECRET_OR_PRIVATE_KEY')).toBe(true);
    expect(ruleIds.has('LEAK_RESTRICTED_PROPRIETARY_CODE')).toBe(true);
    expect(ruleIds.has('RESTRICTED_SOURCE_MISLABELED')).toBe(true);
  });

  it('bundles all 3 self-contained ESM runtimes with zero machine paths and externalized @dss/studio-app', async () => {
    const bundled = await bundlePluginRuntimes({ workspaceRoot });
    expect(bundled.esbuildVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(bundled.artifacts.map((a) => a.relativePath)).toEqual([
      'runtime/mcp-server.mjs',
      'runtime/cli.mjs',
      'runtime/studio-server.mjs',
    ]);

    for (const art of bundled.artifacts) {
      expect(art.sizeBytes).toBeGreaterThan(10_000);
      const text = art.content.toString('utf8');
      expect(text).not.toMatch(/\/Users\//);
      expect(text).not.toMatch(/\/home\//);
      expect(text).not.toMatch(/C:\\Users/i);
    }
    const mcpText = bundled.artifacts[0]!.content.toString('utf8');
    expect(mcpText).toContain('studio-server.mjs');
    expect(bundled.artifacts[2]!.content.toString('utf8')).toContain('startStudioServer');
  }, 30_000);

  it('executes bundled runtime/{cli,mcp-server,studio-server}.mjs in empty temp cwds with zero side effects and byte-0 JSON-RPC stdout', async () => {
    const bundleDir = makeTempDir('dss-bundled-c1-');
    await bundlePluginRuntimes({ workspaceRoot, outDir: bundleDir });
    // Simulate extracted plugin WITH bundled runtime/knowledge/v1.0.0/catalog.json & knowledge-graph.json (HIGH #3 & #5)
    cpSync(
      path.join(workspaceRoot, 'knowledge', 'v1.0.0'),
      path.join(bundleDir, 'runtime', 'knowledge', 'v1.0.0'),
      { recursive: true },
    );
    const runtimeSnapshotBefore = readdirSync(path.join(bundleDir, 'runtime')).sort();

    const cliScript = path.join(bundleDir, 'runtime', 'cli.mjs');
    const mcpScript = path.join(bundleDir, 'runtime', 'mcp-server.mjs');
    const studioScript = path.join(bundleDir, 'runtime', 'studio-server.mjs');

    const emptyCwd = makeTempDir('dss-empty-cwd-');
    const studioStateDir = makeTempDir('dss-empty-studio-state-');

    // 1. cli.mjs --help, version, and directions WITHOUT --workspace
    const helpRes = spawnSync(process.execPath, [cliScript, '--help'], {
      cwd: emptyCwd,
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(helpRes.status).toBe(0);
    expect(helpRes.stdout).toContain('Commands:');
    expect(helpRes.stderr).not.toMatch(/unknown command/i);
    expect(readdirSync(emptyCwd)).toEqual([]);
    expect(readdirSync(path.join(bundleDir, 'runtime')).sort()).toEqual(runtimeSnapshotBefore);

    const verRes = spawnSync(process.execPath, [cliScript, 'version'], {
      cwd: emptyCwd,
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(verRes.status).toBe(0);
    expect(verRes.stdout.trim()).toBe(`design-system-studio ${releaseVersion}`);
    expect(verRes.stderr).not.toMatch(/unknown command/i);
    expect(readdirSync(emptyCwd)).toEqual([]);
    expect(readdirSync(path.join(bundleDir, 'runtime')).sort()).toEqual(runtimeSnapshotBefore);

    const dirsRes = spawnSync(
      process.execPath,
      [cliScript, 'directions', '--prompt', 'Korean fintech app', '--locale', 'ko-KR'],
      {
        cwd: emptyCwd,
        encoding: 'utf8',
        timeout: 20_000,
      },
    );
    expect(dirsRes.status).toBe(0);
    expect(JSON.parse(dirsRes.stdout).directions).toHaveLength(3);
    expect(readdirSync(emptyCwd)).toEqual([]);
    expect(readdirSync(path.join(bundleDir, 'runtime')).sort()).toEqual(runtimeSnapshotBefore);

    // 2. mcp-server.mjs raw JSON-RPC over stdio WITHOUT --workspace (initialize + tools/list + dss_graph_status + dss_studio_status)
    const mcpResult = await new Promise<{
      stdout: string;
      stderr: string;
      exitCode: number | null;
    }>((resolve, reject) => {
      const proc = spawn(process.execPath, [mcpScript], {
        cwd: emptyCwd,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      let responses = 0;
      const timer = setTimeout(() => {
        proc.kill('SIGTERM');
        reject(new Error(`Bundled mcp-server.mjs timed out. Stdout: ${stdout}\nStderr: ${stderr}`));
      }, 20_000);

      proc.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      proc.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
        const lines = stdout.split('\n').filter((line) => line.trim().length > 0);
        responses = lines.length;
        if (responses >= 4) {
          proc.stdin.end();
        }
      });
      proc.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      proc.once('exit', (code) => {
        clearTimeout(timer);
        resolve({ stdout, stderr, exitCode: code });
      });

      proc.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', clientInfo: { name: 'c1-test', version: '1.0.0' } } })}\n`,
      );
      proc.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`,
      );
      proc.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'dss_studio_status', arguments: {} } })}\n`,
      );
      proc.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'dss_graph_status', arguments: {} } })}\n`,
      );
    });

    expect(mcpResult.stdout.startsWith('{')).toBe(true);
    const jsonLines = mcpResult.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    expect(jsonLines.length).toBe(4);
    const initResp = JSON.parse(jsonLines[0]!) as { result?: { serverInfo?: { name?: string } } };
    const toolsResp = JSON.parse(jsonLines[1]!) as { result?: { tools?: unknown[] } };
    const studioStatusResp = JSON.parse(jsonLines[2]!) as {
      result?: { structuredContent?: { workspaceRoot?: string; knowledgeDir?: string } };
    };
    const graphStatusResp = JSON.parse(jsonLines[3]!) as {
      result?: {
        structuredContent?: {
          loadWarnings?: string[];
          counts?: { byScope?: { knowledge?: number } };
        };
      };
    };
    expect(initResp.result?.serverInfo?.name).toBe('design-system-studio');
    expect(toolsResp.result?.tools?.length).toBe(48);
    // HIGH #3: workspaceRoot resolves to user emptyCwd (NOT plugin bundleDir/runtime), while knowledgeDir resolves from plugin runtime
    expect(realpathSync(studioStatusResp.result?.structuredContent?.workspaceRoot ?? '')).toBe(
      realpathSync(emptyCwd),
    );
    expect(realpathSync(studioStatusResp.result?.structuredContent?.knowledgeDir ?? '')).toBe(
      realpathSync(path.join(bundleDir, 'runtime', 'knowledge', 'v1.0.0')),
    );
    // HIGH #5: single-scope knowledge-graph.json loads >= 90 nodes with 0 loadWarnings
    expect(
      graphStatusResp.result?.structuredContent?.counts?.byScope?.knowledge,
    ).toBeGreaterThanOrEqual(90);
    expect(graphStatusResp.result?.structuredContent?.loadWarnings).toEqual([]);
    // Zero stray files created in BOTH emptyCwd and plugin runtime/
    expect(readdirSync(emptyCwd)).toEqual([]);
    expect(readdirSync(path.join(bundleDir, 'runtime')).sort()).toEqual(runtimeSnapshotBefore);

    // 3. studio-server.mjs direct execution no-op + startStudioServer import
    const studioDirect = spawnSync(process.execPath, [studioScript], {
      cwd: emptyCwd,
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(studioDirect.status).toBe(0);
    expect(studioDirect.stdout).toBe('');
    expect(readdirSync(emptyCwd)).toEqual([]);

    const studioMod = (await import(pathToFileURL(studioScript).href)) as {
      startStudioServer: (opts: {
        host: string;
        port: number;
        workspaceRoot: string;
        projectDir: string;
      }) => Promise<{ url: string; close: () => Promise<void> }>;
    };
    const handle = await studioMod.startStudioServer({
      host: '127.0.0.1',
      port: 0,
      workspaceRoot: emptyCwd,
      projectDir: studioStateDir,
    });
    try {
      const stateRes = await fetch(`${handle.url}/api/state`);
      expect(stateRes.status).toBe(200);
    } finally {
      await handle.close();
    }
    expect(readdirSync(emptyCwd)).toEqual([]);
    // L8: Read-only Studio startup + GET /api/state + close MUST create 0 files in studioStateDir too!
    expect(readdirSync(studioStateDir)).toEqual([]);

    // 4. H9: Running bundled Codex runtime/mcp-server.mjs from cwd = plugin root (containing .codex-plugin/plugin.json)
    // BOTH with DSS_WORKSPACE=userDir and WITHOUT DSS_WORKSPACE MUST create 0 stray files inside bundleDir!
    mkdirSync(path.join(bundleDir, '.codex-plugin'), { recursive: true });
    writeFileSync(
      path.join(bundleDir, '.codex-plugin', 'plugin.json'),
      JSON.stringify({ name: 'design-system-studio', version: '1.0.0' }),
    );
    const pluginRootBefore = readdirSync(bundleDir).sort();
    const h9UserDir = makeTempDir('dss-codex-h9-user-');

    for (const [mode, envOverride] of [
      ['with-env', { ...process.env, DSS_WORKSPACE: h9UserDir }],
      [
        'without-env',
        Object.fromEntries(
          Object.entries(process.env).filter(
            ([k]) =>
              k !== 'DSS_WORKSPACE' &&
              k !== 'CODEX_WORKSPACE_DIR' &&
              k !== 'CLAUDE_PROJECT_DIR' &&
              k !== 'INIT_CWD',
          ),
        ),
      ],
    ] as const) {
      const h9Out = await new Promise<string>((resolve, reject) => {
        const proc = spawn(process.execPath, [mcpScript], {
          cwd: bundleDir,
          env: envOverride,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
          proc.kill('SIGTERM');
          reject(new Error(`H9 (${mode}) timed out. Stdout: ${stdout}\nStderr: ${stderr}`));
        }, 20_000);
        proc.stderr.on('data', (chunk: Buffer) => {
          stderr += chunk.toString('utf8');
        });
        proc.stdout.on('data', (chunk: Buffer) => {
          stdout += chunk.toString('utf8');
          if (stdout.split('\n').filter((l) => l.trim().length > 0).length >= 2) {
            proc.stdin.end();
          }
        });
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve(stdout);
        });
        proc.stdin.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } })}\n`,
        );
        proc.stdin.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'dss_studio_status', arguments: {} } })}\n`,
        );
      });
      const lines = h9Out
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const statusMsg = JSON.parse(lines[1]!) as {
        result?: { structuredContent?: { workspaceRoot?: string } };
      };
      const resolvedWs = statusMsg.result?.structuredContent?.workspaceRoot ?? '';
      expect(resolvedWs).not.toBe('');
      expect(path.resolve(resolvedWs)).not.toBe(path.resolve(bundleDir));
      if (mode === 'with-env') {
        expect(realpathSync(resolvedWs)).toBe(realpathSync(h9UserDir));
      }
      expect(readdirSync(bundleDir).sort()).toEqual(pluginRootBefore);
    }
  }, 45_000);

  it('builds reproducible Claude & Codex release archives, passes leak scan, and writes manifest/checksums/guide', async () => {
    const outDir = makeTempDir('dss-release-out-');
    const docsDir = makeTempDir('dss-release-docs-');

    const result = await buildReleaseArtifacts({
      workspaceRoot,
      version: releaseVersion,
      outputDir: outDir,
      docsReleaseDir: docsDir,
      syncPluginIcons: false,
      verifyReproducibility: true,
    });

    expect(result.manifest.reproducibility.dualBuildVerified).toBe(true);
    expect(result.manifest.reproducibility.allArchivesByteIdentical).toBe(true);
    expect(result.manifest.leakScan.allPassed).toBe(true);
    expect(result.manifest.leakScan.totalViolations).toBe(0);

    const claudeZip = path.join(outDir, `design-system-studio-claude-v${releaseVersion}.zip`);
    const codexZip = path.join(outDir, `design-system-studio-codex-v${releaseVersion}.zip`);
    expect(existsSync(claudeZip)).toBe(true);
    expect(existsSync(codexZip)).toBe(true);
    expect(existsSync(path.join(outDir, 'CHECKSUMS.sha256'))).toBe(true);
    expect(existsSync(path.join(outDir, 'RELEASE_MANIFEST.json'))).toBe(true);
    expect(existsSync(path.join(outDir, 'INSTALL_GUIDE.ko.md'))).toBe(true);
    expect(existsSync(path.join(docsDir, 'RELEASE_MANIFEST.json'))).toBe(true);

    const claudeEntries = result.manifest.archives.claude.entries;
    expect(claudeEntries).toContain('.claude-plugin/plugin.json');
    expect(claudeEntries).toContain('.mcp.json');
    expect(claudeEntries).toContain('runtime/mcp-server.mjs');
    expect(claudeEntries).toContain('runtime/cli.mjs');
    expect(claudeEntries).toContain('runtime/studio-server.mjs');
    expect(claudeEntries).toContain('runtime/knowledge/v1.0.0/licenses.json');
    expect(claudeEntries).toContain('LICENSE');
    expect(claudeEntries).toContain('VERSION');

    const codexEntries = result.manifest.archives.codex.entries;
    expect(codexEntries).toContain('.codex-plugin/plugin.json');
    expect(codexEntries).toContain('.agents/plugins/marketplace.json');
    expect(codexEntries).toContain('.mcp.json');
    expect(codexEntries).toContain('runtime/mcp-server.mjs');
    expect(codexEntries).toContain('runtime/cli.mjs');
    expect(codexEntries).toContain('runtime/studio-server.mjs');
    expect(codexEntries).toContain('runtime/knowledge/v1.0.0/catalog.json');
    expect(codexEntries).toContain('LICENSE');
    expect(codexEntries).toContain('VERSION');

    // M11 + M14 L5: Install docs clearly state DSS_WORKSPACE is Required and document DSS_STUDIO_OPERATOR_SECRET
    const installClaudeMd = readFileSync(
      path.join(workspaceRoot, 'plugins', 'claude', 'INSTALL_CLAUDE.ko.md'),
      'utf8',
    );
    expect(installClaudeMd).toContain('DSS_STUDIO_OPERATOR_SECRET');
    expect(installClaudeMd).toContain('X-DSS-Operator-Secret');

    const installCodexMd = readFileSync(
      path.join(workspaceRoot, 'plugins', 'codex', 'INSTALL_CODEX.ko.md'),
      'utf8',
    );
    expect(installCodexMd).toContain('필수(Required)');
    expect(installCodexMd).toContain('"DSS_WORKSPACE": "/abs/path/to/your-project"');
    expect(installCodexMd).toContain('DSS_STUDIO_OPERATOR_SECRET');
    expect(installCodexMd).toContain('X-DSS-Operator-Secret');

    const releaseGuideMd = readFileSync(path.join(outDir, 'INSTALL_GUIDE.ko.md'), 'utf8');
    expect(releaseGuideMd).toContain('필수(Required)');
    expect(releaseGuideMd).toContain('"DSS_WORKSPACE": "/abs/path/to/your-project"');
    expect(releaseGuideMd).toContain('DSS_STUDIO_OPERATOR_SECRET');
    expect(releaseGuideMd).toContain('X-DSS-Operator-Secret');
    expect(releaseGuideMd).toContain('typescript');
    expect(releaseGuideMd).toContain('tsc');
  }, 60_000);
});

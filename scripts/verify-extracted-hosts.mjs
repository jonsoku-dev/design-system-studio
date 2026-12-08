#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import {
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
import { extractZipArchive } from '../packages/plugin-packager/dist/index.js';
import { archiveName, releaseDistDir, releaseVersion } from './release-info.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_RELEASE_DIR = releaseDistDir;
const FALLBACK_RELEASE_DIR = path.join(rootDir, 'release-archives');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--report-json' && argv[i + 1]) {
      out.reportJson = path.resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--release-dir' && argv[i + 1]) {
      out.releaseDir = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return out;
}

function resolveReleaseDir(cliReleaseDir) {
  if (cliReleaseDir) return cliReleaseDir;
  const defaultClaude = path.join(DEFAULT_RELEASE_DIR, archiveName('claude'));
  const defaultCodex = path.join(DEFAULT_RELEASE_DIR, archiveName('codex'));
  if (existsSync(defaultClaude) && existsSync(defaultCodex)) {
    return DEFAULT_RELEASE_DIR;
  }
  const fallbackClaude = path.join(FALLBACK_RELEASE_DIR, archiveName('claude'));
  const fallbackCodex = path.join(FALLBACK_RELEASE_DIR, archiveName('codex'));
  if (existsSync(fallbackClaude) && existsSync(fallbackCodex)) {
    return FALLBACK_RELEASE_DIR;
  }
  return DEFAULT_RELEASE_DIR;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Extracted-host verification failed: ${message}`);
  }
}

function stripAnsi(str) {
  return String(str || '')
    .replace(/\x1B\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\r/g, '');
}

function runCmd(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    encoding: 'utf8',
    timeout: options.timeoutMs ?? 45_000,
  });
  return {
    command: `${cmd} ${args.join(' ')}`,
    exitCode: res.status ?? -1,
    stdout: stripAnsi(res.stdout || '').trim(),
    stderr: stripAnsi(res.stderr || '').trim(),
  };
}

class StdioMcpClient {
  constructor(scriptPath, cwd, env = process.env, passWorkspaceFlag = true) {
    this.scriptPath = scriptPath;
    this.cwd = cwd;
    this.env = env;
    this.passWorkspaceFlag = passWorkspaceFlag;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.stderr = '';
    this.rawStdout = '';
    this.framingError = null;
  }

  start() {
    const spawnArgs = this.passWorkspaceFlag
      ? [this.scriptPath, '--workspace', this.cwd]
      : [this.scriptPath];
    this.proc = spawn(process.execPath, spawnArgs, {
      cwd: this.cwd,
      env: this.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc.stderr.on('data', (chunk) => {
      this.stderr += chunk.toString('utf8');
    });
    this.proc.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      this.rawStdout += text;
      this.buffer += text;
      try {
        this.drainBuffer();
      } catch (err) {
        this.recordFramingError(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  recordFramingError(err) {
    if (!this.framingError) {
      this.framingError = err;
    }
    for (const [id, entry] of this.pending.entries()) {
      this.pending.delete(id);
      entry.reject(err);
    }
  }

  drainBuffer() {
    while (true) {
      // Support both Content-Length framed and newline-delimited JSON-RPC
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (this.buffer.startsWith('Content-Length:') && headerEnd !== -1) {
        const header = this.buffer.slice(0, headerEnd);
        const match = /Content-Length:\s*(\d+)/i.exec(header);
        if (!match) {
          throw new Error(
            `MCP stdout JSON-RPC framing violation: malformed Content-Length header ${JSON.stringify(header)}`,
          );
        }
        const len = Number(match[1]);
        const bodyStart = headerEnd + 4;
        if (Buffer.byteLength(this.buffer.slice(bodyStart), 'utf8') < len) break;
        const bodyBuf = Buffer.from(this.buffer.slice(bodyStart), 'utf8');
        const msgText = bodyBuf.subarray(0, len).toString('utf8');
        this.buffer = bodyBuf.subarray(len).toString('utf8');
        this.dispatchMessage(msgText);
        continue;
      }

      const nlIdx = this.buffer.indexOf('\n');
      if (nlIdx === -1) break;
      const line = this.buffer.slice(0, nlIdx).trim();
      this.buffer = this.buffer.slice(nlIdx + 1);
      if (!line) continue;
      if (!line.startsWith('{')) {
        throw new Error(
          `MCP stdout JSON-RPC framing violation: unexpected non-JSON line on stdout: ${JSON.stringify(line)}`,
        );
      }
      this.dispatchMessage(line);
    }
  }

  dispatchMessage(jsonText) {
    let msg;
    try {
      msg = JSON.parse(jsonText);
    } catch (err) {
      throw new Error(
        `MCP stdout JSON-RPC framing violation: invalid JSON payload (${err instanceof Error ? err.message : String(err)}): ${JSON.stringify(jsonText.slice(0, 200))}`,
      );
    }
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) {
        reject(new Error(`JSON-RPC error ${msg.error.code}: ${msg.error.message}`));
      } else {
        resolve(msg.result);
      }
    }
  }

  assertCleanFraming() {
    if (this.framingError) {
      throw this.framingError;
    }
    const trimmed = this.rawStdout.trimStart();
    if (trimmed.length > 0 && !trimmed.startsWith('{') && !trimmed.startsWith('Content-Length:')) {
      throw new Error(
        `MCP stdout JSON-RPC framing violation at byte 0: ${JSON.stringify(trimmed.slice(0, 120))}`,
      );
    }
  }

  request(method, params = {}) {
    if (this.framingError) {
      return Promise.reject(this.framingError);
    }
    const id = this.nextId;
    this.nextId += 1;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request timeout for ${method}. Stderr:\n${this.stderr}`));
      }, 25_000);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.proc.stdin.write(`${payload}\n`);
    });
  }

  async callTool(name, args = {}) {
    return this.request('tools/call', { name, arguments: args });
  }

  async close() {
    if (!this.proc) return;
    try {
      this.proc.stdin.end();
    } catch {
      // Ignore
    }
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.proc.exitCode === null) this.proc.kill('SIGTERM');
        resolve();
      }, 2000);
      this.proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

async function run() {
  const cliArgs = parseArgs(process.argv.slice(2));
  const releaseDir = resolveReleaseDir(cliArgs.releaseDir);
  const CLAUDE_ZIP = path.join(releaseDir, archiveName('claude'));
  const CODEX_ZIP = path.join(releaseDir, archiveName('codex'));
  assert(existsSync(CLAUDE_ZIP), `Missing Claude release archive: ${CLAUDE_ZIP}`);
  assert(existsSync(CODEX_ZIP), `Missing Codex release archive: ${CODEX_ZIP}`);

  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dss-hosts-verify-'));
  const claudeExtDir = path.join(tempRoot, 'claude-ext');
  const claudeCfgDir = path.join(tempRoot, 'claude-cfg');
  const claudeProjDir = path.join(tempRoot, 'claude-project');
  const codexExtDir = path.join(tempRoot, 'codex-ext');
  const codexHomeDir = path.join(tempRoot, 'codex-home');
  const codexProjDir = path.join(tempRoot, 'codex-project');

  for (const d of [
    claudeExtDir,
    claudeCfgDir,
    claudeProjDir,
    codexExtDir,
    codexHomeDir,
    codexProjDir,
  ]) {
    mkdirSync(d, { recursive: true });
  }

  const report = {
    passed: false,
    sectionA_realHostRecognition: {
      claude: { isolatedConfigDirUsed: true, commands: [], verifiedChecks: [] },
      codex: { isolatedCodexHomeUsed: true, commands: [], verifiedChecks: [], openGates: [] },
    },
    sectionB_standaloneNodeBundle: {
      emptyCwdSideEffectChecks: [],
      claude: { mcpChecks: [], studioHttpChecks: [] },
      codex: { cliChecks: [], mcpChecks: [], studioHttpChecks: [] },
    },
  };

  try {
    extractZipArchive(CLAUDE_ZIP, claudeExtDir);
    extractZipArchive(CODEX_ZIP, codexExtDir);

    // =========================================================================
    // SECTION A: REAL HOST RECOGNITION PROOF (isolated config dirs only!)
    // =========================================================================
    console.log('\n=== SECTION A: Real Host Recognition Proof (Isolated Config Dirs) ===');

    const claudeEnv = { ...process.env, CLAUDE_CONFIG_DIR: claudeCfgDir };

    // A1. Claude validate --strict --json
    const cValStrict = runCmd(
      'claude',
      ['plugin', 'validate', '--strict', '--json', claudeExtDir],
      { env: claudeEnv },
    );
    assert(
      cValStrict.exitCode === 0,
      `claude plugin validate --strict failed: ${cValStrict.stdout}\n${cValStrict.stderr}`,
    );
    const cValJson = JSON.parse(cValStrict.stdout);
    assert(cValJson.success === true, 'Expected claude plugin validate success=true');
    assert((cValJson.manifest?.errors ?? []).length === 0, 'Expected 0 manifest errors');
    assert((cValJson.manifest?.warnings ?? []).length === 0, 'Expected 0 manifest warnings');
    report.sectionA_realHostRecognition.claude.commands.push({
      label: 'claude plugin validate --strict --json <extracted>',
      exitCode: cValStrict.exitCode,
      summary: `success=${cValJson.success}, errors=0, warnings=0, skills=${cValJson.provides?.skills?.length ?? 0}, mcpServers=${cValJson.provides?.mcpServers?.length ?? 0}`,
    });
    console.log(
      `  [PASS] Claude validate --strict --json (skills=${cValJson.provides?.skills?.length}, mcp=${cValJson.provides?.mcpServers?.length})`,
    );

    // A2. Claude validate --strict --json --profile directory
    const cValDir = runCmd(
      'claude',
      ['plugin', 'validate', '--strict', '--json', '--profile', 'directory', claudeExtDir],
      { env: claudeEnv },
    );
    assert(
      cValDir.exitCode === 0,
      `claude plugin validate --profile directory failed: ${cValDir.stdout}\n${cValDir.stderr}`,
    );
    const cValDirJson = JSON.parse(cValDir.stdout);
    assert(
      cValDirJson.success === true && (cValDirJson.directory?.findings ?? []).length === 0,
      'Expected 0 directory profile findings',
    );
    report.sectionA_realHostRecognition.claude.commands.push({
      label: 'claude plugin validate --strict --json --profile directory <extracted>',
      exitCode: cValDir.exitCode,
      summary: `success=true, directory.findings=0 (512x512 icon & manifest verified)`,
    });
    console.log('  [PASS] Claude validate --strict --json --profile directory (0 findings)');

    // A3. Claude marketplace add + install + list + details + mcp list
    const cMktAdd = runCmd('claude', ['plugin', 'marketplace', 'add', claudeExtDir], {
      env: claudeEnv,
    });
    assert(
      cMktAdd.exitCode === 0,
      `claude plugin marketplace add failed: ${cMktAdd.stdout}\n${cMktAdd.stderr}`,
    );
    report.sectionA_realHostRecognition.claude.commands.push({
      label: 'CLAUDE_CONFIG_DIR=<tmp> claude plugin marketplace add <extracted>',
      exitCode: cMktAdd.exitCode,
      summary: cMktAdd.stdout.split('\n').pop() || 'Added marketplace',
    });

    const cInstall = runCmd(
      'claude',
      ['plugin', 'install', 'design-system-studio@design-system-studio-local'],
      { env: claudeEnv },
    );
    assert(
      cInstall.exitCode === 0,
      `claude plugin install failed: ${cInstall.stdout}\n${cInstall.stderr}`,
    );
    report.sectionA_realHostRecognition.claude.commands.push({
      label:
        'CLAUDE_CONFIG_DIR=<tmp> claude plugin install design-system-studio@design-system-studio-local',
      exitCode: cInstall.exitCode,
      summary: cInstall.stdout.split('\n').filter(Boolean).slice(-2).join(' '),
    });

    const cList = runCmd('claude', ['plugin', 'list', '--json'], { env: claudeEnv });
    assert(cList.exitCode === 0, `claude plugin list --json failed: ${cList.stderr}`);
    const cListJson = JSON.parse(cList.stdout);
    const installedClaude = cListJson.find(
      (p) => p.id === 'design-system-studio@design-system-studio-local',
    );
    assert(
      Boolean(installedClaude && installedClaude.enabled === true),
      'Expected design-system-studio enabled in claude plugin list --json',
    );
    assert(
      Boolean(installedClaude.mcpServers?.['design-system-studio']),
      'Expected design-system-studio MCP server entry in claude plugin list --json',
    );
    report.sectionA_realHostRecognition.claude.commands.push({
      label: 'CLAUDE_CONFIG_DIR=<tmp> claude plugin list --json',
      exitCode: cList.exitCode,
      summary: `Recognized id=${installedClaude.id}, version=${installedClaude.version}, enabled=${installedClaude.enabled}, mcpServers=[design-system-studio]`,
    });

    const cDetails = runCmd('claude', ['plugin', 'details', 'design-system-studio'], {
      env: claudeEnv,
    });
    assert(cDetails.exitCode === 0, `claude plugin details failed: ${cDetails.stderr}`);
    assert(
      cDetails.stdout.includes('Skills(5)') || cDetails.stdout.includes('Skills (5)'),
      `Expected 5 skills in claude plugin details, got:\n${cDetails.stdout}`,
    );
    assert(
      cDetails.stdout.includes('design-system-studio') &&
        cDetails.stdout.includes('ds-create') &&
        cDetails.stdout.includes('ds-audit') &&
        cDetails.stdout.includes('ds-graph') &&
        cDetails.stdout.includes('ds-improve'),
      'Expected all 5 skill names in details',
    );
    report.sectionA_realHostRecognition.claude.commands.push({
      label: 'CLAUDE_CONFIG_DIR=<tmp> claude plugin details design-system-studio',
      exitCode: cDetails.exitCode,
      summary:
        'Recognized 5 skills (design-system-studio, ds-audit, ds-create, ds-graph, ds-improve) and 1 MCP server (design-system-studio)',
    });

    // Claude Code 2.1.339 and later start plugin servers only in a trusted folder. Trust an empty folder in the
    // throwaway config: https://code.claude.com/docs/en/permissions.md#what-runs-before-you-trust-a-folder
    const trustedDir = path.join(realpathSync(claudeCfgDir), 'trusted-folder');
    mkdirSync(trustedDir);
    const claudeJsonPath = path.join(claudeCfgDir, '.claude.json');
    const claudeJson = existsSync(claudeJsonPath)
      ? JSON.parse(readFileSync(claudeJsonPath, 'utf8'))
      : {};
    claudeJson.projects = {
      ...claudeJson.projects,
      [trustedDir]: { hasTrustDialogAccepted: true },
    };
    writeFileSync(claudeJsonPath, JSON.stringify(claudeJson));
    const cMcpList = runCmd('claude', ['mcp', 'list'], { env: claudeEnv, cwd: trustedDir });
    assert(cMcpList.exitCode === 0, `claude mcp list failed: ${cMcpList.stderr}`);
    assert(
      cMcpList.stdout.includes('design-system-studio') && cMcpList.stdout.includes('Connected'),
      `Expected Connected MCP server in claude mcp list, got:\n${cMcpList.stdout}`,
    );
    report.sectionA_realHostRecognition.claude.commands.push({
      label: 'CLAUDE_CONFIG_DIR=<tmp> claude mcp list',
      exitCode: cMcpList.exitCode,
      summary:
        'Claude Code spawned and health-checked plugin:design-system-studio:design-system-studio -> Connected',
    });
    report.sectionA_realHostRecognition.claude.verifiedChecks.push(
      'Manifest + directory profile strict validation (0 errors, 0 warnings, 0 findings)',
      'Isolated marketplace registration and plugin installation',
      'Host plugin registry recognizes enabled plugin + 5 skills + 1 MCP server',
      'Claude Code host `claude mcp list` spawned runtime/mcp-server.mjs and confirmed Connected',
    );
    console.log(
      '  [PASS] Claude Code host recognized plugin, 5 skills, and live-connected MCP server!',
    );

    // A4. Codex isolated CODEX_HOME recognition
    const codexEnv = { ...process.env, CODEX_HOME: codexHomeDir };

    const xMktAdd = runCmd('codex', ['plugin', 'marketplace', 'add', codexExtDir], {
      env: codexEnv,
    });
    assert(
      xMktAdd.exitCode === 0,
      `codex plugin marketplace add failed: ${xMktAdd.stdout}\n${xMktAdd.stderr}`,
    );
    report.sectionA_realHostRecognition.codex.commands.push({
      label: 'CODEX_HOME=<tmp> codex plugin marketplace add <extracted>',
      exitCode: xMktAdd.exitCode,
      summary: xMktAdd.stdout.split('\n')[0] || 'Added local marketplace',
    });

    const xAdd = runCmd(
      'codex',
      ['plugin', 'add', 'design-system-studio@design-system-studio-local', '--json'],
      { env: codexEnv },
    );
    assert(xAdd.exitCode === 0, `codex plugin add failed: ${xAdd.stdout}\n${xAdd.stderr}`);
    const xAddJson = JSON.parse(xAdd.stdout);
    assert(
      xAddJson.pluginId === 'design-system-studio@design-system-studio-local',
      'Expected Codex pluginId match',
    );
    report.sectionA_realHostRecognition.codex.commands.push({
      label:
        'CODEX_HOME=<tmp> codex plugin add design-system-studio@design-system-studio-local --json',
      exitCode: xAdd.exitCode,
      summary: `Installed pluginId=${xAddJson.pluginId}, version=${xAddJson.version}`,
    });

    const xList = runCmd('codex', ['plugin', 'list', '--json'], { env: codexEnv });
    assert(xList.exitCode === 0, `codex plugin list --json failed: ${xList.stderr}`);
    const xListJson = JSON.parse(xList.stdout);
    const installedCodex = (xListJson.installed ?? []).find(
      (p) => p.pluginId === 'design-system-studio@design-system-studio-local',
    );
    assert(
      Boolean(
        installedCodex && installedCodex.installed === true && installedCodex.enabled === true,
      ),
      'Expected enabled plugin in codex plugin list --json',
    );
    report.sectionA_realHostRecognition.codex.commands.push({
      label: 'CODEX_HOME=<tmp> codex plugin list --json',
      exitCode: xList.exitCode,
      summary: `installed=true, enabled=true, marketplace=${installedCodex.marketplaceName}`,
    });

    const xMcpList = runCmd('codex', ['mcp', 'list', '--json'], { env: codexEnv });
    assert(xMcpList.exitCode === 0, `codex mcp list --json failed: ${xMcpList.stderr}`);
    const xMcpJson = JSON.parse(xMcpList.stdout);
    const codexMcp = xMcpJson.find((m) => m.name === 'design-system-studio');
    assert(
      Boolean(codexMcp && codexMcp.enabled === true && codexMcp.transport?.type === 'stdio'),
      'Expected design-system-studio stdio server in codex mcp list --json',
    );
    report.sectionA_realHostRecognition.codex.commands.push({
      label: 'CODEX_HOME=<tmp> codex mcp list --json',
      exitCode: xMcpList.exitCode,
      summary: `Recognized stdio MCP server "design-system-studio" (enabled=true, command=${codexMcp.transport.command}, args=${JSON.stringify(codexMcp.transport.args)})`,
    });

    // Verify exact installed files in isolated CODEX_HOME cache
    const cachedPluginRoot = xAddJson.installedPath;
    assert(
      existsSync(path.join(cachedPluginRoot, '.codex-plugin', 'plugin.json')),
      'Missing cached .codex-plugin/plugin.json',
    );
    assert(existsSync(path.join(cachedPluginRoot, '.mcp.json')), 'Missing cached .mcp.json');
    for (const skill of [
      'design-system-studio',
      'ds-create',
      'ds-audit',
      'ds-graph',
      'ds-improve',
    ]) {
      assert(
        existsSync(path.join(cachedPluginRoot, 'skills', skill, 'SKILL.md')),
        `Missing cached Codex skill ${skill}`,
      );
    }
    assert(
      existsSync(path.join(cachedPluginRoot, 'runtime', 'mcp-server.mjs')),
      'Missing cached Codex runtime/mcp-server.mjs',
    );
    assert(
      existsSync(path.join(cachedPluginRoot, 'runtime', 'studio-server.mjs')),
      'Missing cached Codex runtime/studio-server.mjs',
    );
    assert(
      existsSync(path.join(cachedPluginRoot, 'runtime', 'knowledge', 'v1.0.0', 'catalog.json')),
      'Missing cached Codex knowledge/v1.0.0/catalog.json',
    );

    report.sectionA_realHostRecognition.codex.verifiedChecks.push(
      'Isolated CODEX_HOME marketplace registration & plugin installation',
      'Codex host `codex plugin list --json` confirms installed=true, enabled=true',
      'Codex host `codex mcp list --json` recognizes stdio MCP server `design-system-studio`',
      'Cached plugin directory inside isolated CODEX_HOME contains manifest, .mcp.json, all 5 skills, runtime bundles, and knowledge/v1.0.0',
    );
    report.sectionA_realHostRecognition.codex.openGates.push(
      'Live paid LLM chat turn inside Claude Code / Codex invoking MCP tools interactively is intentionally not executed in automated CI to avoid paid API spend.',
    );
    console.log('  [PASS] Codex host recognized plugin, 5 cached skills, and MCP server config!');

    // =========================================================================
    // SECTION B: STANDALONE EXTRACTED NODE BUNDLE PROOF
    // =========================================================================
    console.log('\n=== SECTION B: Standalone Extracted Node Bundle Proof ===');

    // B0. Empty-Cwd Side-Effect & Raw Byte-0 JSON-RPC Framing Check (C1 Guard)
    for (const [hostLabel, extDir] of [
      ['claude', claudeExtDir],
      ['codex', codexExtDir],
    ]) {
      const emptyCwd = path.join(tempRoot, `empty-cwd-${hostLabel}`);
      const isolatedStudioStateDir = path.join(tempRoot, `studio-state-${hostLabel}`);
      mkdirSync(emptyCwd, { recursive: true });
      mkdirSync(isolatedStudioStateDir, { recursive: true });

      const runtimeDir = path.join(extDir, 'runtime');
      const runtimeEntriesBefore = readdirSync(runtimeDir).sort();
      const cliScript = path.join(runtimeDir, 'cli.mjs');
      const mcpScript = path.join(runtimeDir, 'mcp-server.mjs');
      const studioScript = path.join(runtimeDir, 'studio-server.mjs');

      // 1) cli.mjs --help
      const helpRes = runCmd(process.execPath, [cliScript, '--help'], { cwd: emptyCwd });
      assert(
        helpRes.exitCode === 0,
        `${hostLabel} cli.mjs --help failed (${helpRes.exitCode}): ${helpRes.stderr}`,
      );
      assert(
        helpRes.stdout.includes('Commands:'),
        `${hostLabel} cli.mjs --help missing Commands: output`,
      );
      assert(
        !/unknown command/i.test(helpRes.stderr),
        `${hostLabel} cli.mjs --help emitted Unknown command stderr: ${helpRes.stderr}`,
      );
      assert(
        readdirSync(emptyCwd).length === 0,
        `${hostLabel} cli.mjs --help polluted empty cwd: ${JSON.stringify(readdirSync(emptyCwd))}`,
      );
      assert(
        JSON.stringify(readdirSync(runtimeDir).sort()) === JSON.stringify(runtimeEntriesBefore),
        `${hostLabel} cli.mjs --help wrote stray files into <extracted>/runtime/`,
      );

      // 2) cli.mjs version & directions WITHOUT --workspace (HIGH #3)
      const verRes = runCmd(process.execPath, [cliScript, 'version'], { cwd: emptyCwd });
      assert(
        verRes.exitCode === 0,
        `${hostLabel} cli.mjs version failed (${verRes.exitCode}): ${verRes.stderr}`,
      );
      assert(
        verRes.stdout.trim() === `design-system-studio ${releaseVersion}`,
        `${hostLabel} cli.mjs version unexpected stdout: ${JSON.stringify(verRes.stdout)}`,
      );
      assert(
        !/unknown command/i.test(verRes.stderr),
        `${hostLabel} cli.mjs version emitted Unknown command stderr: ${verRes.stderr}`,
      );
      assert(
        readdirSync(emptyCwd).length === 0,
        `${hostLabel} cli.mjs version polluted empty cwd: ${JSON.stringify(readdirSync(emptyCwd))}`,
      );

      const dirsNoWsRes = runCmd(
        process.execPath,
        [cliScript, 'directions', '--prompt', 'Korean fintech mobile app', '--locale', 'ko-KR'],
        { cwd: emptyCwd },
      );
      assert(
        dirsNoWsRes.exitCode === 0,
        `${hostLabel} cli.mjs directions (no --workspace) failed: ${dirsNoWsRes.stderr}`,
      );
      assert(
        readdirSync(emptyCwd).length === 0,
        `${hostLabel} cli.mjs directions polluted empty cwd`,
      );
      assert(
        JSON.stringify(readdirSync(runtimeDir).sort()) === JSON.stringify(runtimeEntriesBefore),
        `${hostLabel} cli.mjs directions wrote stray files into <extracted>/runtime/`,
      );

      // 3) mcp-server.mjs WITHOUT --workspace (initialize + tools/list + dss_studio_status + dss_graph_status) with byte-0 JSON-RPC check
      const emptyMcp = new StdioMcpClient(mcpScript, emptyCwd, process.env, false);
      emptyMcp.start();
      try {
        const initRes = await emptyMcp.request('initialize', {
          protocolVersion: '2024-11-05',
          clientInfo: { name: `empty-cwd-${hostLabel}`, version: '1.0.0' },
        });
        assert(
          initRes.serverInfo?.name === 'design-system-studio',
          `${hostLabel} empty-cwd MCP serverInfo mismatch`,
        );
        const toolsRes = await emptyMcp.request('tools/list');
        assert(
          toolsRes.tools.length === 48,
          `${hostLabel} empty-cwd MCP expected 48 tools, got ${toolsRes.tools.length}`,
        );

        const stRes = await emptyMcp.callTool('dss_studio_status', {});
        assert(!stRes.isError, `${hostLabel} empty-cwd dss_studio_status failed`);
        assert(
          realpathSync(stRes.structuredContent.workspaceRoot) === realpathSync(emptyCwd),
          `${hostLabel} workspaceRoot must stay at user cwd (${emptyCwd}), got ${stRes.structuredContent.workspaceRoot}`,
        );

        const gRes = await emptyMcp.callTool('dss_graph_status', {});
        assert(!gRes.isError, `${hostLabel} empty-cwd dss_graph_status failed`);
        assert(
          (gRes.structuredContent.counts?.byScope?.knowledge ?? 0) === 92,
          `${hostLabel} expected 92 knowledge nodes from bundled knowledge-graph.json, got ${gRes.structuredContent.counts?.byScope?.knowledge}`,
        );
        assert(
          Array.isArray(gRes.structuredContent.loadWarnings) &&
            gRes.structuredContent.loadWarnings.length === 0,
          `${hostLabel} expected 0 loadWarnings on bundled knowledge-graph.json, got ${JSON.stringify(gRes.structuredContent.loadWarnings)}`,
        );

        emptyMcp.assertCleanFraming();
        assert(
          emptyMcp.rawStdout.startsWith('{'),
          `${hostLabel} mcp-server.mjs stdout must start with '{' at byte 0, got: ${JSON.stringify(emptyMcp.rawStdout.slice(0, 80))}`,
        );
      } finally {
        await emptyMcp.close();
      }
      assert(
        readdirSync(emptyCwd).length === 0,
        `${hostLabel} mcp-server.mjs polluted empty cwd: ${JSON.stringify(readdirSync(emptyCwd))}`,
      );
      assert(
        JSON.stringify(readdirSync(runtimeDir).sort()) === JSON.stringify(runtimeEntriesBefore),
        `${hostLabel} mcp-server.mjs wrote stray files into <extracted>/runtime/`,
      );

      // 4) cli.mjs studio live keep-alive + HTTP 200 workbench check + clean SIGTERM shutdown (HIGH #4)
      const cliStudioDir = path.join(tempRoot, `cli-studio-${hostLabel}`);
      mkdirSync(cliStudioDir, { recursive: true });
      await new Promise((resolve, reject) => {
        const proc = spawn(
          process.execPath,
          [
            cliScript,
            'studio',
            '--port',
            '0',
            '--host',
            '127.0.0.1',
            '--project-dir',
            cliStudioDir,
          ],
          { cwd: cliStudioDir, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let stdoutBuf = '';
        let stderrBuf = '';
        let verified = false;
        const timer = setTimeout(() => {
          proc.kill('SIGKILL');
          reject(
            new Error(
              `${hostLabel} cli.mjs studio timed out. stdout=${stdoutBuf}\nstderr=${stderrBuf}`,
            ),
          );
        }, 20_000);
        proc.stderr.on('data', (chunk) => {
          stderrBuf += chunk.toString('utf8');
        });
        proc.stdout.on('data', async (chunk) => {
          stdoutBuf += chunk.toString('utf8');
          const nlIdx = stdoutBuf.indexOf('\n');
          if (!verified && nlIdx !== -1) {
            verified = true;
            try {
              const firstLine = stdoutBuf.slice(0, nlIdx).trim();
              const info = JSON.parse(firstLine);
              assert(
                info.status === 'running' && typeof info.url === 'string',
                `${hostLabel} cli.mjs studio unexpected JSON: ${firstLine}`,
              );
              const resp = await fetch(info.url);
              const html = await resp.text();
              assert(
                resp.status === 200,
                `${hostLabel} cli.mjs studio GET / returned ${resp.status}`,
              );
              assert(
                html.includes('data-studio-workbench="true"'),
                `${hostLabel} cli.mjs studio HTML missing data-studio-workbench="true"`,
              );
              proc.kill('SIGTERM');
            } catch (err) {
              clearTimeout(timer);
              proc.kill('SIGKILL');
              reject(err);
            }
          }
        });
        proc.once('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
        proc.once('exit', (code) => {
          clearTimeout(timer);
          if (!verified) {
            reject(
              new Error(
                `${hostLabel} cli.mjs studio exited prematurely with code ${code}. stdout=${stdoutBuf}\nstderr=${stderrBuf}`,
              ),
            );
            return;
          }
          if (code !== 0) {
            reject(
              new Error(
                `${hostLabel} cli.mjs studio expected exit 0 after SIGTERM, got ${code}. stderr=${stderrBuf}`,
              ),
            );
            return;
          }
          resolve();
        });
      });
      // L8: cli.mjs studio read-only startup + GET / (200) + SIGTERM MUST leave 0 stray files in empty cwd!
      assert(
        readdirSync(cliStudioDir).length === 0,
        `${hostLabel} cli.mjs studio polluted empty cwd with stray files: ${JSON.stringify(readdirSync(cliStudioDir))}`,
      );
      assert(
        JSON.stringify(readdirSync(runtimeDir).sort()) === JSON.stringify(runtimeEntriesBefore),
        `${hostLabel} cli.mjs studio wrote stray files into <extracted>/runtime/`,
      );

      // 5) studio-server.mjs (direct execution no-op + startStudioServer in empty cwd)
      const studioDirect = runCmd(process.execPath, [studioScript], { cwd: emptyCwd });
      assert(
        studioDirect.exitCode === 0,
        `${hostLabel} direct node studio-server.mjs failed (${studioDirect.exitCode}): ${studioDirect.stderr}`,
      );
      assert(
        studioDirect.stdout === '',
        `${hostLabel} direct node studio-server.mjs emitted unexpected stdout: ${studioDirect.stdout}`,
      );
      assert(
        readdirSync(emptyCwd).length === 0,
        `${hostLabel} direct node studio-server.mjs polluted empty cwd: ${JSON.stringify(readdirSync(emptyCwd))}`,
      );

      const studioMod = await import(pathToFileURL(studioScript).href);
      const studioHandle = await studioMod.startStudioServer({
        host: '127.0.0.1',
        port: 0,
        workspaceRoot: emptyCwd,
        projectDir: isolatedStudioStateDir,
        knowledgeDir: path.join(extDir, 'runtime', 'knowledge', 'v1.0.0'),
      });
      try {
        const res = await fetch(`${studioHandle.url}/api/state`);
        assert(
          res.status === 200,
          `${hostLabel} empty-cwd studio-server.mjs GET /api/state returned ${res.status}`,
        );
      } finally {
        await studioHandle.close();
      }
      assert(
        readdirSync(emptyCwd).length === 0,
        `${hostLabel} startStudioServer polluted empty cwd: ${JSON.stringify(readdirSync(emptyCwd))}`,
      );

      report.sectionB_standaloneNodeBundle.emptyCwdSideEffectChecks.push(
        `${hostLabel}: cli.mjs (--help, version) + mcp-server.mjs (byte-0 JSON-RPC) + studio-server.mjs created 0 files in empty cwd`,
      );
      console.log(
        `  [PASS] ${hostLabel} empty-cwd side-effect & byte-0 JSON-RPC framing check passed (0 files created)!`,
      );
    }

    // B1. Claude extracted runtime/mcp-server.mjs over real stdio JSON-RPC
    const hostOperatorSecret = 'verify-hosts-op-secret-0123456789abcdef';
    const claudeMcp = new StdioMcpClient(
      path.join(claudeExtDir, 'runtime', 'mcp-server.mjs'),
      claudeProjDir,
      { ...process.env, DSS_STUDIO_OPERATOR_SECRET: hostOperatorSecret },
    );
    claudeMcp.start();
    try {
      const initRes = await claudeMcp.request('initialize', {
        protocolVersion: '2024-11-05',
        clientInfo: { name: 'verify-hosts', version: '1.0.0' },
      });
      assert(initRes.serverInfo?.name === 'design-system-studio', 'Unexpected MCP serverInfo.name');

      const toolsRes = await claudeMcp.request('tools/list');
      assert(toolsRes.tools.length === 48, `Expected 48 MCP tools, got ${toolsRes.tools.length}`);

      const resourcesRes = await claudeMcp.request('resources/list');
      assert(
        resourcesRes.resources.length === 3,
        `Expected 3 MCP resources, got ${resourcesRes.resources.length}`,
      );

      const licRes = await claudeMcp.request('resources/read', {
        uri: 'dss://knowledge/v1.0.0/licenses',
      });
      const licData = JSON.parse(licRes.contents[0].text);
      assert(
        licData.length === 9,
        `Expected 9 benchmark licenses in resource, got ${licData.length}`,
      );
      report.sectionB_standaloneNodeBundle.claude.mcpChecks.push(
        `initialize + tools/list (48) + resources/list (3) + resources/read (9 licenses)`,
      );

      // Directions -> Remix -> Feedback -> Generate System
      const dirsRes = await claudeMcp.callTool('dss_propose_directions', {
        prompt: '한국 핀테크 송금 앱 디자인 시스템',
        domain: 'fintech',
        locale: 'ko-KR',
      });
      assert(
        !dirsRes.isError && dirsRes.structuredContent.directions.length === 3,
        'Expected 3 directions from MCP',
      );

      const d0 = dirsRes.structuredContent.directions[0].id;
      const d1 = dirsRes.structuredContent.directions[1].id;
      const remixRes = await claudeMcp.callTool('dss_remix_directions', {
        atmosphereFrom: d0,
        buttonsFrom: d1,
        cardsFrom: d0,
        motionFrom: d1,
      });
      assert(
        !remixRes.isError && Boolean(remixRes.structuredContent.candidate),
        `Expected remix candidate, got ${JSON.stringify(remixRes)}`,
      );

      const genOutDir = path.join(claudeProjDir, 'generated-ds');
      const genRes = await claudeMcp.callTool('dss_generate_system', {
        prompt: '한국 핀테크 송금 앱 디자인 시스템',
        domain: 'fintech',
        locale: 'ko-KR',
        scale: 'standard',
        outDir: genOutDir,
      });
      assert(!genRes.isError, `dss_generate_system error: ${JSON.stringify(genRes)}`);

      const fbRes = await claudeMcp.callTool('dss_apply_feedback', {
        feedback: '고급스럽지만 올드하지 않게, 좀 더 쫀득한 인터랙션',
      });
      assert(
        !fbRes.isError && fbRes.structuredContent.matchedCues.length >= 1,
        `Expected matched cues from feedback, got ${JSON.stringify(fbRes)}`,
      );
      for (const relFile of [
        'tokens/tokens.css',
        'tokens/tokens.dtcg.json',
        'components/Button.tsx',
        'components/Dialog.tsx',
        'docs-site/index.html',
        'examples/desktop.html',
        'examples/mobile.html',
      ]) {
        assert(existsSync(path.join(genOutDir, relFile)), `Missing generated artifact ${relFile}`);
      }
      report.sectionB_standaloneNodeBundle.claude.mcpChecks.push(
        `dss_propose_directions -> dss_remix_directions -> dss_apply_feedback -> dss_generate_system (${genRes.structuredContent.writtenFilesCount} files on disk)`,
      );

      // Smoke-test new M9 Anti-Slop, DESIGN.md, Ecosystem Triage, and fail-closed npm publish tools
      const designMdRes = await claudeMcp.callTool('dss_design_md', {
        action: 'generate',
        archetype: 'ledger',
        domain: 'fintech',
        locale: 'ko-KR',
      });
      assert(
        !designMdRes.isError && designMdRes.structuredContent.validation?.valid === true,
        'Expected valid dss_design_md output',
      );

      const antiSlopRes = await claudeMcp.callTool('dss_anti_slop_audit', {
        html: readFileSync(path.join(genOutDir, 'docs-site', 'index.html'), 'utf8'),
        css: `${readFileSync(path.join(genOutDir, 'tokens', 'tokens.css'), 'utf8')}\n${readFileSync(path.join(genOutDir, 'docs-site', 'styles.css'), 'utf8')}`,
        designMd: readFileSync(path.join(genOutDir, 'DESIGN.md'), 'utf8'),
        archetype: 'ledger',
      });
      assert(
        !antiSlopRes.isError &&
          antiSlopRes.structuredContent.totalChecks === 67 &&
          antiSlopRes.structuredContent.counts.fail === 0,
        `Expected 67-check Anti-Slop audit with 0 fails, got ${JSON.stringify(antiSlopRes.structuredContent?.counts)}`,
      );

      const triageRes = await claudeMcp.callTool('dss_triage_ecosystem', {
        mode: 'both',
        name: 'demo-kit',
        licenseField: 'MIT',
        licenseText:
          'MIT License\n\nCopyright (c) 2026 Example\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the "Software"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.',
        skillMarkdown: 'Read locally before attaching.',
      });
      assert(
        !triageRes.isError &&
          triageRes.structuredContent.licenseTriage?.category === 'mit-permissive' &&
          triageRes.structuredContent.skillRisk?.riskTier === 'low',
        'Expected clean dss_triage_ecosystem result',
      );

      const npmPrep = await claudeMcp.callTool('dss_npm_publish', {
        action: 'prepare',
        bundleDir: genOutDir,
        packageName: '@extracted-host-demo/ledger-ui',
      });
      assert(
        !npmPrep.isError && npmPrep.structuredContent.privateLocked === true,
        'Expected dss_npm_publish prepare privateLocked=true',
      );

      const npmDry = await claudeMcp.callTool('dss_npm_publish', {
        action: 'dry-run',
        bundleDir: genOutDir,
      });
      assert(
        !npmDry.isError &&
          npmDry.structuredContent.published === false &&
          npmDry.structuredContent.dryRun === true,
        'Expected dss_npm_publish dry-run PASS',
      );

      const npmBarePub = await claudeMcp.callTool('dss_npm_publish', {
        action: 'publish',
        bundleDir: genOutDir,
        dryRun: false,
        userExplicitlyApproved: true,
        approvedBy: 'alice.kim',
      });
      assert(
        npmBarePub.isError === true &&
          npmBarePub.structuredContent?.code === 'NPM_PUBLISH_HUMAN_CONFIRMATION_REQUIRED',
        `Expected bare MCP publish refusal, got ${JSON.stringify(npmBarePub)}`,
      );
      report.sectionB_standaloneNodeBundle.claude.mcpChecks.push(
        'dss_design_md + dss_anti_slop_audit (67 checks, 0 fails) + dss_triage_ecosystem + dss_npm_publish (dry-run PASS; bare MCP publish REFUSED)',
      );

      // Audit project
      mkdirSync(path.join(claudeProjDir, 'src'), { recursive: true });
      writeFileSync(
        path.join(claudeProjDir, 'src', 'LeakyCard.tsx'),
        'export const LeakyCard = () => <div style={{ color: "#ff00aa", borderRadius: "19px" }}>Hi</div>;\n',
        'utf8',
      );
      const auditRes = await claudeMcp.callTool('dss_audit_project', {
        projectDir: path.join(claudeProjDir, 'src'),
        specPath: genRes.structuredContent.specPath,
      });
      assert(
        !auditRes.isError && auditRes.structuredContent.violations.length > 0,
        'Expected audit to detect raw hex/radius violations',
      );

      // Graph query
      const graphRes = await claudeMcp.callTool('dss_graph_query', {
        query: '검증되지 않은 기능만 보여줘',
      });
      assert(
        !graphRes.isError && Boolean(graphRes.structuredContent.answer),
        'Expected graph query answer',
      );

      // Figma sync: 1) default deny-all refusal; 2) caller-forged inline policy over MCP ALSO refused (LOW #14)
      const figmaDenied = await claudeMcp.callTool('dss_figma_sync', {
        mode: 'plan',
        fileKey: 'figma-demo-key',
      });
      assert(figmaDenied.isError === true, 'Expected default deny-all Figma sync to refuse');

      const figmaForgedDenied = await claudeMcp.callTool('dss_figma_sync', {
        mode: 'live-sync',
        policy: {
          allowedFileKeys: ['figma-demo-key'],
          allowedOperations: ['read', 'live-sync'],
          readEnabled: true,
          writeEnabled: false,
          liveSyncEnabled: true,
          includeTextOptIn: false,
        },
        batch: {
          file_key: 'figma-demo-key',
          page_id: '0:1',
          cursor: 'c-1',
          epoch: 'e-1',
          gap: false,
          listener_status: 'active',
          events: [
            {
              type: 'nodechange',
              node_id: '1:2',
              change_kind: 'PROPERTY_CHANGE',
              properties: ['cornerRadius'],
              sequence: 1,
              origin: 'user',
              timestamp: '2026-12-06T00:00:00Z',
            },
          ],
          details: [{ node_id: '1:2', fields: { cornerRadius: '18px' } }],
          graph_preview: {
            property_mapping: {
              '1:2:cornerRadius': 'tokens.radius.md',
            },
          },
        },
      });
      assert(
        figmaForgedDenied.isError === true,
        'Expected caller-forged inline Figma policy over MCP to be refused',
      );

      // Self-improvement scan & decide (HIGH #2: bare MCP approval refused without out-of-band human token)
      const impScan = await claudeMcp.callTool('dss_improve_scan', {
        trigger: 'periodic',
        events: [
          {
            signalType: 'a11y_audit',
            scopeId: 'plugin',
            outcome: 'failure',
            severity: 'error',
            defectKey: 'badge-contrast-low',
            locale: 'ko-KR',
            summary: 'Low contrast on muted badge',
            tags: ['a11y', 'contrast'],
          },
          {
            signalType: 'a11y_audit',
            scopeId: 'plugin',
            outcome: 'failure',
            severity: 'error',
            defectKey: 'badge-contrast-low',
            locale: 'ja-JP',
            summary: 'Low contrast on muted badge',
            tags: ['a11y', 'contrast'],
          },
          {
            signalType: 'a11y_audit',
            scopeId: 'plugin',
            outcome: 'failure',
            severity: 'error',
            defectKey: 'badge-contrast-low',
            locale: 'en-US',
            summary: 'Low contrast on muted badge',
            tags: ['a11y', 'contrast'],
          },
        ],
      });
      assert(
        !impScan.isError && impScan.structuredContent.storedReportIds.length >= 1,
        'Expected approval report from dss_improve_scan',
      );
      const reportId = impScan.structuredContent.storedReportIds[0];
      const impBareApprove = await claudeMcp.callTool('dss_improve_decide', {
        reportId,
        nextStatus: 'approved',
        decidedBy: 'Alice',
        note: 'Bare MCP impersonation attempt without human token',
      });
      assert(
        impBareApprove.isError === true,
        'Expected bare MCP dss_improve_decide approved with "Alice" to be refused',
      );
      const impInlineOverwrite = await claudeMcp.callTool('dss_improve_decide', {
        reportId,
        nextStatus: 'on_hold',
        decidedBy: 'Alice',
        report: {
          id: reportId,
          title: 'Forged inline report',
          status: 'pending',
        },
        note: 'Attempt caller-forged inline report overwrite over MCP',
      });
      assert(
        impInlineOverwrite.isError === true,
        'Expected caller-forged inline report overwrite in dss_improve_decide to be refused (H8)',
      );
      report.sectionB_standaloneNodeBundle.claude.mcpChecks.push(
        `dss_audit_project + dss_graph_query + dss_figma_sync (deny-all + forged-policy refusal) + dss_improve_scan + dss_improve_decide (bare MCP approval & inline report overwrite refused)`,
      );

      // Studio start from extracted runtime/studio-server.mjs + real human browser channel approval & Figma permissions
      const studioStart = await claudeMcp.callTool('dss_studio_start', {
        host: '127.0.0.1',
        port: 0,
        projectDir: claudeProjDir,
      });
      assert(
        !studioStart.isError && studioStart.structuredContent.status === 'running',
        `Expected Studio running, got ${JSON.stringify(studioStart)}`,
      );
      assert(
        !JSON.stringify(studioStart).includes(hostOperatorSecret),
        'dss_studio_start MUST NEVER expose out-of-band operatorSecret',
      );
      const studioUrl = studioStart.structuredContent.url;
      const htmlResp = await fetch(`${studioUrl}/`);
      const htmlText = await htmlResp.text();
      assert(
        !htmlText.includes(hostOperatorSecret),
        'Studio GET / HTML MUST NEVER embed out-of-band operatorSecret',
      );
      const setCookieRaw = htmlResp.headers.get('set-cookie') || '';
      const cookieMatch = /dss_studio_session=([^;]+)/.exec(setCookieRaw);
      const nonceMatch = /<meta name="dss-studio-session" content="([^"]+)"/.exec(htmlText);
      assert(
        cookieMatch?.[1] && nonceMatch?.[1],
        'Expected dss_studio_session HttpOnly cookie and meta nonce on GET / (L8)',
      );
      const studioSessionHeaders = {
        Cookie: `dss_studio_session=${cookieMatch[1]}`,
        'X-DSS-Studio-Session': nonceMatch[1],
      };
      const studioOperatorHeaders = {
        ...studioSessionHeaders,
        'X-DSS-Operator-Secret': hostOperatorSecret,
      };

      const stateResp = await fetch(`${studioUrl}/api/state`);
      assert(
        htmlResp.status === 200 && stateResp.status === 200,
        'Expected HTTP 200 on Studio / and /api/state',
      );
      const stateJson = await stateResp.json();
      assert(
        stateJson.studioSessionToken === undefined,
        'Expected /api/state NOT to expose session secrets (L8)',
      );
      assert(
        !JSON.stringify(stateJson).includes(hostOperatorSecret),
        'Expected /api/state NOT to expose out-of-band operatorSecret',
      );
      assert(
        stateJson.knowledge?.sourceCount === 9,
        `Expected 9 bundled knowledge sources in extracted Studio, got ${stateJson.knowledge?.sourceCount}`,
      );

      // Verify human approval channel via Studio HTTP (/api/self-improvement/scan -> /api/approvals/issue-token -> /api/self-improvement/decide)
      const studioScanResp = await fetch(`${studioUrl}/api/self-improvement/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: studioUrl, ...studioSessionHeaders },
        body: JSON.stringify({
          trigger: 'periodic',
          extraTelemetry: [
            {
              signalType: 'visual_regression',
              scopeId: 'plugin-core',
              severity: 'error',
              outcome: 'failure',
              locale: 'ja-JP',
              componentId: 'Button',
              defectKey: 'host-verifier-wrap',
              summary: 'Host verifier wrap #1',
            },
            {
              signalType: 'visual_regression',
              scopeId: 'plugin-core',
              severity: 'error',
              outcome: 'failure',
              locale: 'ja-JP',
              componentId: 'Button',
              defectKey: 'host-verifier-wrap',
              summary: 'Host verifier wrap #2',
            },
          ],
        }),
      });
      assert(
        studioScanResp.status === 200,
        `Expected 200 on Studio /api/self-improvement/scan, got ${studioScanResp.status}`,
      );
      const studioScanJson = await studioScanResp.json();
      assert(studioScanJson.reports?.length >= 1, 'Expected at least 1 report from Studio scan');
      const studioReportId = studioScanJson.reports[0].id;

      // L8 + M12: Spoofed Origin or GET /-only session headers WITHOUT out-of-band X-DSS-Operator-Secret MUST be refused (403)
      const spoofedTokResp = await fetch(`${studioUrl}/api/approvals/issue-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: studioUrl },
        body: JSON.stringify({ reportId: studioReportId, issuedTo: 'host-verifier' }),
      });
      assert(
        spoofedTokResp.status === 403,
        `Expected 403 on spoofed-Origin /api/approvals/issue-token without session secrets, got ${spoofedTokResp.status}`,
      );

      const sessionOnlyTokResp = await fetch(`${studioUrl}/api/approvals/issue-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: studioUrl, ...studioSessionHeaders },
        body: JSON.stringify({ reportId: studioReportId, issuedTo: 'host-verifier' }),
      });
      assert(
        sessionOnlyTokResp.status === 403,
        `Expected 403 on /api/approvals/issue-token without X-DSS-Operator-Secret, got ${sessionOnlyTokResp.status}`,
      );

      const studioTokResp = await fetch(`${studioUrl}/api/approvals/issue-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: studioUrl,
          ...studioOperatorHeaders,
        },
        body: JSON.stringify({ reportId: studioReportId, issuedTo: 'host-verifier' }),
      });
      assert(
        studioTokResp.status === 200,
        `Expected 200 on Studio /api/approvals/issue-token, got ${studioTokResp.status}`,
      );
      const studioTokJson = await studioTokResp.json();
      assert(
        typeof studioTokJson.token === 'string' && studioTokJson.token.startsWith('hat_'),
        'Expected hat_ human approval token',
      );

      const studioDecideResp = await fetch(`${studioUrl}/api/self-improvement/decide`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: studioUrl,
          ...studioOperatorHeaders,
        },
        body: JSON.stringify({
          reportId: studioReportId,
          nextStatus: 'approved',
          decidedBy: 'host-verifier',
          humanApprovalToken: studioTokJson.token,
          note: 'Approved via Studio human browser channel',
        }),
      });
      assert(
        studioDecideResp.status === 200,
        `Expected 200 on Studio /api/self-improvement/decide, got ${studioDecideResp.status}`,
      );
      const studioDecideJson = await studioDecideResp.json();
      assert(
        studioDecideJson.report?.status === 'approved',
        'Expected Studio report status=approved',
      );

      report.sectionB_standaloneNodeBundle.claude.studioHttpChecks.push(
        `dss_studio_start loaded sibling ./studio-server.mjs at ${studioUrl} -> GET / (200), GET /api/state (200, 9 knowledge sources), human approval via /api/approvals/issue-token + /api/self-improvement/decide (200)`,
      );
      claudeMcp.assertCleanFraming();
      console.log(
        '  [PASS] Claude extracted standalone MCP server & sibling studio-server.mjs verified end-to-end!',
      );
    } finally {
      await claudeMcp.close();
    }

    // B2. Codex extracted runtime/cli.mjs + runtime/mcp-server.mjs
    const codexCliPath = path.join(codexExtDir, 'runtime', 'cli.mjs');
    const codexGenDir = path.join(codexProjDir, 'generated-ds');
    mkdirSync(path.join(codexProjDir, 'src'), { recursive: true });
    writeFileSync(
      path.join(codexProjDir, 'src', 'BadWidget.tsx'),
      'export const BadWidget = () => <button style={{ background: "#123456", borderRadius: "23px" }}>Go</button>;\n',
      'utf8',
    );

    const cliSequence = [
      { label: 'help', args: ['help'], expectExit: 0 },
      {
        label: 'directions',
        args: [
          'directions',
          '--prompt',
          '일본 20대 여성 뷰티 커머스',
          '--locale',
          'ja-JP',
          '--workspace',
          codexProjDir,
        ],
        expectExit: 0,
      },
      {
        label: 'generate',
        args: [
          'generate',
          '--prompt',
          'B2B SaaS 분석 대시보드',
          '--scale',
          'standard',
          '--out-dir',
          codexGenDir,
          '--workspace',
          codexProjDir,
        ],
        expectExit: 0,
      },
      {
        label: 'audit',
        args: [
          'audit',
          '--project-dir',
          path.join(codexProjDir, 'src'),
          '--spec',
          path.join(codexGenDir, 'spec', 'design-system.spec.json'),
          '--workspace',
          codexProjDir,
        ],
        expectExit: 0,
      },
      {
        label: 'graph status',
        args: ['graph', 'status', '--workspace', codexProjDir],
        expectExit: 0,
      },
      {
        label: 'benchmark compare',
        args: ['benchmark', 'compare', '--component', 'Button', '--workspace', codexProjDir],
        expectExit: 0,
      },
      {
        label: 'figma sync (deny-all refusal)',
        args: [
          'figma',
          'sync',
          '--mode',
          'plan',
          '--spec',
          path.join(codexGenDir, 'spec', 'design-system.spec.json'),
          '--file-key',
          'demo-key',
          '--workspace',
          codexProjDir,
        ],
        expectExit: 1,
      },
      {
        label: 'improve scan',
        args: ['improve', 'scan', '--trigger', 'periodic', '--workspace', codexProjDir],
        expectExit: 0,
      },
    ];

    for (const step of cliSequence) {
      const res = runCmd(process.execPath, [codexCliPath, ...step.args], { cwd: codexProjDir });
      assert(
        res.exitCode === step.expectExit,
        `Codex CLI "${step.label}" expected exit ${step.expectExit}, got ${res.exitCode}:\n${res.stdout}\n${res.stderr}`,
      );
      report.sectionB_standaloneNodeBundle.codex.cliChecks.push(
        `cli.mjs ${step.label} -> exit ${res.exitCode}`,
      );
    }
    assert(
      existsSync(path.join(codexGenDir, 'tokens', 'tokens.css')),
      'Missing Codex CLI generated tokens.css',
    );
    assert(
      existsSync(path.join(codexGenDir, 'components', 'Button.tsx')),
      'Missing Codex CLI generated Button.tsx',
    );

    // Codex extracted runtime/mcp-server.mjs + studio_start HTTP 200
    const codexMcpClient = new StdioMcpClient(
      path.join(codexExtDir, 'runtime', 'mcp-server.mjs'),
      codexProjDir,
    );
    codexMcpClient.start();
    try {
      const initRes = await codexMcpClient.request('initialize', {
        protocolVersion: '2024-11-05',
        clientInfo: { name: 'codex-verify', version: '1.0.0' },
      });
      assert(
        initRes.serverInfo?.name === 'design-system-studio',
        'Unexpected Codex MCP server name',
      );
      const toolsRes = await codexMcpClient.request('tools/list');
      assert(
        toolsRes.tools.length === 48,
        `Expected 48 tools from Codex MCP server, got ${toolsRes.tools.length}`,
      );
      report.sectionB_standaloneNodeBundle.codex.mcpChecks.push(
        'initialize + tools/list (48 tools)',
      );

      const studioStart = await codexMcpClient.callTool('dss_studio_start', {
        host: '127.0.0.1',
        port: 0,
        projectDir: codexProjDir,
      });
      assert(
        !studioStart.isError && studioStart.structuredContent.status === 'running',
        'Expected Codex extracted Studio running',
      );
      const studioUrl = studioStart.structuredContent.url;
      const htmlResp = await fetch(`${studioUrl}/`);
      const stateResp = await fetch(`${studioUrl}/api/state`);
      assert(
        htmlResp.status === 200 && stateResp.status === 200,
        'Expected HTTP 200 from Codex extracted Studio',
      );
      report.sectionB_standaloneNodeBundle.codex.studioHttpChecks.push(
        `dss_studio_start loaded sibling ./studio-server.mjs at ${studioUrl} -> GET / (200), GET /api/state (200)`,
      );
      codexMcpClient.assertCleanFraming();
      console.log(
        '  [PASS] Codex extracted standalone CLI (8 subcommands), MCP server & Studio HTTP 200 verified!',
      );
    } finally {
      await codexMcpClient.close();
    }

    // B3. H9 Guard: Running Codex runtime/mcp-server.mjs with cwd = codexExtDir (plugin root)
    // BOTH with DSS_WORKSPACE=userProjDir AND without DSS_WORKSPACE MUST create 0 files in codexExtDir!
    const codexRootEntriesBefore = readdirSync(codexExtDir).sort();
    const codexH9UserDir = path.join(tempRoot, 'codex-h9-user-proj');
    mkdirSync(codexH9UserDir, { recursive: true });
    for (const [label, extraEnv] of [
      ['with DSS_WORKSPACE', { ...process.env, DSS_WORKSPACE: codexH9UserDir }],
      [
        'without DSS_WORKSPACE',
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
    ]) {
      const h9Client = new StdioMcpClient(
        path.join(codexExtDir, 'runtime', 'mcp-server.mjs'),
        codexExtDir,
        extraEnv,
        false,
      );
      h9Client.start();
      try {
        await h9Client.request('initialize', {
          protocolVersion: '2024-11-05',
          clientInfo: { name: `codex-h9-${label}`, version: '1.0.0' },
        });
        const statusRes = await h9Client.callTool('dss_studio_status', {});
        assert(!statusRes.isError, `H9 (${label}) dss_studio_status failed`);
        const rawWs = statusRes.structuredContent.workspaceRoot;
        const resolvedWs = existsSync(rawWs) ? realpathSync(rawWs) : path.resolve(rawWs);
        assert(
          resolvedWs !== realpathSync(codexExtDir),
          `H9 (${label}): workspaceRoot MUST NOT equal extracted plugin root (${codexExtDir})`,
        );
        if (label === 'with DSS_WORKSPACE') {
          assert(
            resolvedWs === realpathSync(codexH9UserDir),
            `H9 (${label}): expected workspaceRoot=${codexH9UserDir}, got ${rawWs}`,
          );
        }
        h9Client.assertCleanFraming();
      } finally {
        await h9Client.close();
      }
      assert(
        JSON.stringify(readdirSync(codexExtDir).sort()) === JSON.stringify(codexRootEntriesBefore),
        `H9 (${label}): running Codex MCP from plugin root created stray files in codexExtDir`,
      );
    }
    report.sectionB_standaloneNodeBundle.codex.mcpChecks.push(
      'H9 plugin-root cwd guard (with & without DSS_WORKSPACE) -> 0 writes into extracted plugin root',
    );
    console.log(
      '  [PASS] Codex H9 plugin-root cwd isolation verified (0 stray files in codexExtDir)!',
    );

    report.passed = true;
    if (cliArgs.reportJson) {
      mkdirSync(path.dirname(cliArgs.reportJson), { recursive: true });
      writeFileSync(cliArgs.reportJson, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }
    console.log(
      '\n[verify-extracted-hosts] ALL Section A (Real Host Recognition) & Section B (Standalone Extracted Node Bundle) checks PASSED!',
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('[verify-extracted-hosts] FAILED:', err);
  process.exit(1);
});

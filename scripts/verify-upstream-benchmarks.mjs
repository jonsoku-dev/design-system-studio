#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildRestrictedReferenceRuntimeItems,
  cloneBenchmarks,
  DEFAULT_OSS_BENCHMARKS,
  renderRuntimeBenchmarksMarkdown,
  scanKnowledgeForLeaks,
} from '../packages/benchmark-pipeline/dist/index.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LICENSES_JSON_PATH = path.join(rootDir, 'knowledge', 'v1.0.0', 'licenses.json');
const RUNTIME_JSON_PATH = path.join(rootDir, 'knowledge', 'v1.0.0', 'runtime-benchmarks.json');
const RUNTIME_MD_PATH = path.join(rootDir, 'docs', 'benchmarks', 'RUNTIME_BENCHMARKS.md');
const PERMITTED_SPDX = new Set(['MIT', 'Apache-2.0']);
const RESTRICTED_IDS = new Set(['toss-tds', 'line-design-system']);

function parseArgs(argv) {
  const out = {
    benchmarkWorkspace: null,
    reportJson: null,
    writeKnowledge: false,
    noClone: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--benchmark-workspace' && argv[i + 1]) {
      out.benchmarkWorkspace = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--report-json' && argv[i + 1]) {
      out.reportJson = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--write-knowledge') {
      out.writeKnowledge = true;
    } else if (arg === '--no-clone') {
      out.noClone = true;
    }
  }
  return out;
}

function sanitizeText(raw, extraPaths = []) {
  let out = String(raw ?? '');
  for (const p of extraPaths) {
    if (!p) continue;
    out = out.split(p).join('<isolated>');
    const resolved = path.resolve(p);
    if (resolved !== p) out = out.split(resolved).join('<isolated>');
  }
  out = out.split(rootDir).join('<repo>');
  out = out.replace(/\/Users\/[^\s"'`<>)]+/g, '<local-path>');
  out = out.replace(/\/home\/[^\s"'`<>)]+/g, '<local-path>');
  out = out.replace(/\/private\/var\/[^\s"'`<>)]+/g, '<tmp>');
  out = out.replace(/\/private\/tmp\/[^\s"'`<>)]+/g, '<tmp>');
  out = out.replace(/\/var\/folders\/[^\s"'`<>)]+/g, '<tmp>');
  out = out.replace(/\/tmp\/[^\s"'`<>)]+/g, '<tmp>');
  out = out.replace(/[a-zA-Z]:[\\/]{1,2}[uU]sers[\\/]{1,2}[^\s"'`<>)]+/g, '<local-path>');
  out = out.replace(/\.benchmark-workspace(?:\/|\\\\|\\)[A-Za-z0-9._-]+/g, '<upstream-repo>');
  out = out.replace(/(?:\.\.\/)*(?:\.\.)?<isolated>\/[A-Za-z0-9._-]+\//g, '');
  out = out.replace(/(?:\.\.\/)*(?:\.\.)?<isolated>\//g, '');
  return out.replace(/\s+/g, ' ').trim();
}

function hasAnyPermittedRepo(dir) {
  if (!dir || !existsSync(dir)) return false;
  return DEFAULT_OSS_BENCHMARKS.some((t) => existsSync(path.join(dir, t.slug, '.git')));
}

function resolveBenchmarkWorkspace(cliArgs) {
  const candidates = [];
  if (cliArgs.benchmarkWorkspace) {
    candidates.push({ dir: cliArgs.benchmarkWorkspace, origin: 'cli-flag' });
  }
  candidates.push({
    dir: path.join(rootDir, '.benchmark-workspace'),
    origin: 'local-workspace',
  });
  candidates.push({
    dir: path.resolve(rootDir, '..', 'r1-fix-benchmarks', '.benchmark-workspace'),
    origin: 'sibling-readonly',
  });
  candidates.push({
    dir: path.resolve(rootDir, '..', 'm2-benchmarks', '.benchmark-workspace'),
    origin: 'sibling-readonly',
  });

  for (const cand of candidates) {
    if (hasAnyPermittedRepo(cand.dir)) {
      return { workspaceDir: cand.dir, available: true, origin: cand.origin };
    }
  }

  if (!cliArgs.noClone) {
    const targetDir = path.join(rootDir, '.benchmark-workspace');
    console.log(
      '[upstream-bench] No existing permitted OSS workspace found; cloning permitted MIT/Apache-2.0 repos into gitignored workspace...',
    );
    cloneBenchmarks(DEFAULT_OSS_BENCHMARKS, { workspaceRoot: rootDir });
    if (hasAnyPermittedRepo(targetDir)) {
      return { workspaceDir: targetDir, available: true, origin: 'fresh-clone' };
    }
  }

  return { workspaceDir: null, available: false, origin: 'none' };
}

function getGitHeadCommit(repoDir) {
  const res = spawnSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (res.status !== 0) return null;
  const sha = (res.stdout || '').trim();
  return /^[0-9a-f]{40}$/i.test(sha) ? sha : null;
}

async function loadEsbuild() {
  const req = createRequire(path.join(rootDir, 'package.json'));
  const resolved = req.resolve('esbuild');
  const mod = await import(pathToFileURL(resolved).href);
  return typeof mod.build === 'function' ? mod : mod.default;
}

async function launchChrome(userDataDir) {
  const proc = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-extensions',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const wsBrowserUrl = await new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools URL. Stderr:\n${stderrBuf}`));
    }, 20_000);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited prematurely with code ${code}. Stderr:\n${stderrBuf}`));
    });
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderrBuf);
      if (match && match[1]) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
  });

  const debugPort = new URL(wsBrowserUrl).port;
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!pageTarget) throw new Error('Could not find Chrome page target');

  return {
    proc,
    wsUrl: pageTarget.webSocketDebuggerUrl,
    close: async () => {
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await new Promise((r) => setTimeout(r, 350));
        if (proc.exitCode === null) proc.kill('SIGKILL');
      }
    },
  };
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP error ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  off(method, fn) {
    const arr = this.listeners.get(method);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  }

  send(method, params = {}, timeoutMs = 15_000) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout after ${timeoutMs}ms on ${method}`));
        }
      }, timeoutMs);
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
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          'Runtime exception',
      );
    }
    return res.result?.value;
  }

  async setViewport(width, height, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
    await new Promise((r) => setTimeout(r, 80));
  }

  async pressKey(key, code, keyCode) {
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
    });
    if (key === 'Enter') {
      await this.send('Input.dispatchKeyEvent', {
        type: 'char',
        text: '\r',
        unmodifiedText: '\r',
        key,
        code,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
      });
    } else if (key === ' ') {
      await this.send('Input.dispatchKeyEvent', {
        type: 'char',
        text: ' ',
        unmodifiedText: ' ',
        key,
        code,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
      });
    }
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
    });
    await new Promise((r) => setTimeout(r, 110));
  }

  async navigateAndWait(url) {
    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.off('Page.loadEventFired', handler);
        reject(new Error(`Timed out waiting for Page.loadEventFired on ${url}`));
      }, 15_000);
      const handler = () => {
        clearTimeout(timer);
        this.off('Page.loadEventFired', handler);
        resolve();
      };
      this.on('Page.loadEventFired', handler);
    });
    await this.send('Page.navigate', { url });
    await done;
    await new Promise((r) => setTimeout(r, 280));
  }

  async close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

function scanWorkspacePackages(dirs) {
  const pkgMap = new Map();
  for (const baseDir of dirs) {
    if (!existsSync(baseDir)) continue;
    for (const entry of readdirSync(baseDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgDir = path.join(baseDir, entry.name);
      const pkgJsonPath = path.join(pkgDir, 'package.json');
      if (!existsSync(pkgJsonPath)) continue;
      try {
        const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
        if (pkg.name) {
          pkgMap.set(pkg.name, { dir: pkgDir, pkg });
        }
      } catch {
        // Ignore malformed package.json
      }
    }
  }
  return pkgMap;
}

function resolveFileWithExts(basePath) {
  if (existsSync(basePath) && statSync(basePath).isFile()) return basePath;
  const exts = ['.tsx', '.ts', '.mts', '.mjs', '.jsx', '.js', '.cjs', '.css', '.json'];
  for (const ext of exts) {
    const cand = basePath + ext;
    if (existsSync(cand) && statSync(cand).isFile()) return cand;
  }
  if (existsSync(basePath) && statSync(basePath).isDirectory()) {
    for (const idx of [
      'index.tsx',
      'index.ts',
      'index.mts',
      'index.mjs',
      'index.jsx',
      'index.js',
    ]) {
      const cand = path.join(basePath, idx);
      if (existsSync(cand) && statSync(cand).isFile()) return cand;
    }
  }
  return null;
}

function resolvePackageEntry(pkgDir, pkg, subpath) {
  if (!subpath) {
    const candidates = [
      pkg.source ? path.resolve(pkgDir, pkg.source) : null,
      path.join(pkgDir, 'src', 'index.ts'),
      path.join(pkgDir, 'src', 'index.tsx'),
      path.join(pkgDir, 'src', 'index.js'),
      pkg.module ? path.resolve(pkgDir, pkg.module) : null,
      pkg.main ? path.resolve(pkgDir, pkg.main) : null,
    ].filter(Boolean);
    for (const c of candidates) {
      const hit = resolveFileWithExts(c);
      if (hit) return hit;
    }
    return null;
  }

  const cleanSub = subpath.replace(/^\/+/, '');
  if (pkg.exports && typeof pkg.exports === 'object') {
    const expKey = `./${cleanSub}`;
    const expVal = pkg.exports[expKey];
    const expTarget =
      typeof expVal === 'string'
        ? expVal
        : expVal && typeof expVal === 'object'
          ? expVal.source || expVal.import?.default || expVal.import || expVal.default
          : null;
    if (typeof expTarget === 'string') {
      const hit = resolveFileWithExts(path.resolve(pkgDir, expTarget));
      if (hit) return hit;
    }
  }
  const subCandidates = [path.join(pkgDir, 'src', cleanSub), path.join(pkgDir, cleanSub)];
  for (const c of subCandidates) {
    const hit = resolveFileWithExts(c);
    if (hit) return hit;
  }
  return null;
}

function createMonorepoResolvePlugin(name, pkgMap, extraResolvers = []) {
  return {
    name,
    setup(build) {
      for (const extra of extraResolvers) {
        build.onResolve({ filter: extra.filter }, extra.handler);
      }

      // Resolve workspace package imports (exact and subpath)
      build.onResolve({ filter: /^(@[^/]+\/[^/]+|[^./][^/]*)(?:\/(.*))?$/ }, (args) => {
        const match = /^(@[^/]+\/[^/]+|[^./][^/]*)(?:\/(.*))?$/.exec(args.path);
        if (!match) return null;
        const pkgName = match[1];
        const subpath = match[2] || '';
        const found = pkgMap.get(pkgName);
        if (!found) return null;
        const resolved = resolvePackageEntry(found.dir, found.pkg, subpath);
        if (resolved) {
          return { path: resolved };
        }
        return null;
      });
    },
  };
}

function buildLibraryTargets(workspaceDir, sandboxDir) {
  const cnHelperPath = path.join(sandboxDir, 'cn-helper.ts');
  writeFileSync(
    cnHelperPath,
    `import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`,
    'utf8',
  );

  return [
    {
      libraryId: 'radix-primitives',
      entries: [
        'packages/react/primitive/src/index.ts',
        'packages/react/dialog/src/index.ts',
        'packages/react/tabs/src/index.ts',
      ],
      hasDialog: true,
      hasTabs: true,
      buildNotes:
        'Compiled directly from upstream packages/react/{primitive,dialog,tabs}/src/index.ts with esbuild workspace resolution across internal @radix-ui/* packages and isolated temp react@19 + react-remove-scroll.',
      createPlugin(repoDir) {
        const pkgMap = scanWorkspacePackages([
          path.join(repoDir, 'packages', 'react'),
          path.join(repoDir, 'packages', 'core'),
        ]);
        return createMonorepoResolvePlugin('radix-workspace', pkgMap);
      },
      renderHarnessSource(repoDir) {
        const pPrim = JSON.stringify(path.join(repoDir, 'packages/react/primitive/src/index.ts'));
        const pDialog = JSON.stringify(path.join(repoDir, 'packages/react/dialog/src/index.ts'));
        const pTabs = JSON.stringify(path.join(repoDir, 'packages/react/tabs/src/index.ts'));
        return `import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { Primitive } from ${pPrim};
import * as Dialog from ${pDialog};
import * as Tabs from ${pTabs};

function App() {
  const [clicks, setClicks] = React.useState(0);
  return (
    <main className="bench-shell">
      <h1>Radix UI Primitives — Real Upstream Source</h1>
      <div className="bench-row">
        <Primitive.button id="btn-primary" type="button" className="bench-btn" onClick={() => setClicks((c) => c + 1)}>
          Primary Action ({clicks})
        </Primitive.button>
        <Dialog.Root>
          <Dialog.Trigger asChild>
            <button id="btn-open-dialog" type="button" className="bench-btn bench-btn-primary">
              Open Upstream Dialog
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="bench-overlay" />
            <Dialog.Content id="upstream-dialog" className="bench-dialog">
              <Dialog.Title>Radix Dialog Title</Dialog.Title>
              <Dialog.Description>Executed directly from upstream @radix-ui/react-dialog source.</Dialog.Description>
              <Dialog.Close asChild>
                <button id="btn-close-dialog" type="button" className="bench-btn">Close</button>
              </Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
      <Tabs.Root defaultValue="overview" className="bench-tabs">
        <Tabs.List aria-label="Radix Tabs" className="bench-tablist">
          <Tabs.Trigger id="tab-0" value="overview" className="bench-tab">Overview</Tabs.Trigger>
          <Tabs.Trigger id="tab-1" value="tokens" className="bench-tab">Tokens</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content id="panel-0" value="overview" className="bench-panel">Overview panel content rendered by Radix Tabs.</Tabs.Content>
        <Tabs.Content id="panel-1" value="tokens" className="bench-panel">Tokens panel content rendered by Radix Tabs.</Tabs.Content>
      </Tabs.Root>
    </main>
  );
}

createRoot(document.getElementById('upstream-root')!).render(<App />);
`;
      },
    },
    {
      libraryId: 'headlessui',
      entries: [
        'packages/@headlessui-react/src/components/button/button.tsx',
        'packages/@headlessui-react/src/components/dialog/dialog.tsx',
        'packages/@headlessui-react/src/components/tabs/tabs.tsx',
      ],
      hasDialog: true,
      hasTabs: true,
      buildNotes:
        'Compiled directly from upstream packages/@headlessui-react/src/components/{button,dialog,tabs}/*.tsx with isolated temp react@19, @floating-ui/react, @react-aria/focus, @react-aria/interactions, use-sync-external-store.',
      createPlugin() {
        return { name: 'headlessui-direct', setup() {} };
      },
      renderHarnessSource(repoDir) {
        const pBtn = JSON.stringify(
          path.join(repoDir, 'packages/@headlessui-react/src/components/button/button.tsx'),
        );
        const pDialog = JSON.stringify(
          path.join(repoDir, 'packages/@headlessui-react/src/components/dialog/dialog.tsx'),
        );
        const pTabs = JSON.stringify(
          path.join(repoDir, 'packages/@headlessui-react/src/components/tabs/tabs.tsx'),
        );
        return `import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from ${pBtn};
import { Dialog, DialogPanel, DialogTitle } from ${pDialog};
import { Tab, TabGroup, TabList, TabPanel, TabPanels } from ${pTabs};

function App() {
  const [open, setOpen] = React.useState(false);
  const [clicks, setClicks] = React.useState(0);
  return (
    <main className="bench-shell">
      <h1>Headless UI — Real Upstream Source</h1>
      <div className="bench-row">
        <Button id="btn-primary" type="button" className="bench-btn" onClick={() => setClicks((c) => c + 1)}>
          Primary Action ({clicks})
        </Button>
        <Button id="btn-open-dialog" type="button" className="bench-btn bench-btn-primary" onClick={() => setOpen(true)}>
          Open Upstream Dialog
        </Button>
      </div>
      <Dialog id="upstream-dialog" open={open} onClose={() => setOpen(false)} className="bench-overlay">
        <DialogPanel className="bench-dialog">
          <DialogTitle>Headless UI Dialog Title</DialogTitle>
          <p>Executed directly from upstream @headlessui/react source.</p>
          <Button id="btn-close-dialog" type="button" className="bench-btn" onClick={() => setOpen(false)}>Close</Button>
        </DialogPanel>
      </Dialog>
      <TabGroup className="bench-tabs">
        <TabList className="bench-tablist">
          <Tab id="tab-0" className="bench-tab">Overview</Tab>
          <Tab id="tab-1" className="bench-tab">Tokens</Tab>
        </TabList>
        <TabPanels>
          <TabPanel id="panel-0" className="bench-panel">Overview panel content rendered by Headless UI Tabs.</TabPanel>
          <TabPanel id="panel-1" className="bench-panel">Tokens panel content rendered by Headless UI Tabs.</TabPanel>
        </TabPanels>
      </TabGroup>
    </main>
  );
}

createRoot(document.getElementById('upstream-root')!).render(<App />);
`;
      },
    },
    {
      libraryId: 'shadcn-ui',
      entries: [
        'apps/v4/registry/new-york-v4/ui/button.tsx',
        'apps/v4/registry/new-york-v4/ui/dialog.tsx',
        'apps/v4/registry/new-york-v4/ui/tabs.tsx',
      ],
      hasDialog: true,
      hasTabs: true,
      buildNotes:
        'Compiled directly from upstream apps/v4/registry/new-york-v4/ui/{button,dialog,tabs}.tsx; aliased peer utility "cn" to standard clsx+tailwind-merge and resolved radix-ui, class-variance-authority, lucide-react from isolated temp sandbox.',
      createPlugin(repoDir) {
        const buttonAbs = path.join(repoDir, 'apps/v4/registry/new-york-v4/ui/button.tsx');
        return {
          name: 'shadcn-resolve',
          setup(build) {
            build.onResolve({ filter: /^cn$/ }, () => ({ path: cnHelperPath }));
            build.onResolve({ filter: /^@\/registry\/new-york-v4\/ui\/button$/ }, () => ({
              path: buttonAbs,
            }));
          },
        };
      },
      renderHarnessSource(repoDir) {
        const pBtn = JSON.stringify(
          path.join(repoDir, 'apps/v4/registry/new-york-v4/ui/button.tsx'),
        );
        const pDialog = JSON.stringify(
          path.join(repoDir, 'apps/v4/registry/new-york-v4/ui/dialog.tsx'),
        );
        const pTabs = JSON.stringify(
          path.join(repoDir, 'apps/v4/registry/new-york-v4/ui/tabs.tsx'),
        );
        return `import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from ${pBtn};
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription } from ${pDialog};
import { Tabs, TabsList, TabsTrigger, TabsContent } from ${pTabs};

function App() {
  const [clicks, setClicks] = React.useState(0);
  return (
    <main className="bench-shell">
      <h1>shadcn/ui — Real Upstream Registry Source</h1>
      <div className="bench-row">
        <Button id="btn-primary" type="button" className="bench-btn" onClick={() => setClicks((c) => c + 1)}>
          Primary Action ({clicks})
        </Button>
        <Dialog>
          <DialogTrigger asChild>
            <Button id="btn-open-dialog" type="button" className="bench-btn bench-btn-primary">
              Open Upstream Dialog
            </Button>
          </DialogTrigger>
          <DialogContent id="upstream-dialog" className="bench-dialog">
            <DialogHeader>
              <DialogTitle>shadcn/ui Dialog Title</DialogTitle>
              <DialogDescription>Executed directly from upstream shadcn/ui v4 registry source.</DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>
      </div>
      <Tabs defaultValue="overview" className="bench-tabs">
        <TabsList className="bench-tablist">
          <TabsTrigger id="tab-0" value="overview" className="bench-tab">Overview</TabsTrigger>
          <TabsTrigger id="tab-1" value="tokens" className="bench-tab">Tokens</TabsTrigger>
        </TabsList>
        <TabsContent id="panel-0" value="overview" className="bench-panel">Overview panel content rendered by shadcn/ui Tabs.</TabsContent>
        <TabsContent id="panel-1" value="tokens" className="bench-panel">Tokens panel content rendered by shadcn/ui Tabs.</TabsContent>
      </Tabs>
    </main>
  );
}

createRoot(document.getElementById('upstream-root')!).render(<App />);
`;
      },
    },
    {
      libraryId: 'material-ui',
      entries: [
        'packages/mui-material/src/Button/index.js',
        'packages/mui-material/src/Dialog/index.js',
        'packages/mui-material/src/DialogTitle/index.js',
        'packages/mui-material/src/DialogContent/index.js',
        'packages/mui-material/src/DialogActions/index.js',
        'packages/mui-material/src/Tabs/index.js',
        'packages/mui-material/src/Tab/index.js',
      ],
      hasDialog: true,
      hasTabs: true,
      esbuildOptions: {
        loader: { '.js': 'jsx' },
      },
      buildNotes:
        'Compiled directly from upstream packages/mui-material/src/{Button,Dialog,Tabs,Tab} with esbuild workspace resolution across @mui/{material,system,utils,private-theming,styled-engine} and isolated temp @emotion/react, @emotion/styled, react-transition-group.',
      createPlugin(repoDir) {
        const pkgMap = scanWorkspacePackages([path.join(repoDir, 'packages')]);
        return createMonorepoResolvePlugin('mui-workspace', pkgMap);
      },
      renderHarnessSource(repoDir) {
        const pBtn = JSON.stringify(
          path.join(repoDir, 'packages/mui-material/src/Button/index.js'),
        );
        const pDialog = JSON.stringify(
          path.join(repoDir, 'packages/mui-material/src/Dialog/index.js'),
        );
        const pDialogTitle = JSON.stringify(
          path.join(repoDir, 'packages/mui-material/src/DialogTitle/index.js'),
        );
        const pDialogContent = JSON.stringify(
          path.join(repoDir, 'packages/mui-material/src/DialogContent/index.js'),
        );
        const pDialogActions = JSON.stringify(
          path.join(repoDir, 'packages/mui-material/src/DialogActions/index.js'),
        );
        const pTabs = JSON.stringify(path.join(repoDir, 'packages/mui-material/src/Tabs/index.js'));
        const pTab = JSON.stringify(path.join(repoDir, 'packages/mui-material/src/Tab/index.js'));
        return `import * as React from 'react';
import { createRoot } from 'react-dom/client';
import Button from ${pBtn};
import Dialog from ${pDialog};
import DialogTitle from ${pDialogTitle};
import DialogContent from ${pDialogContent};
import DialogActions from ${pDialogActions};
import Tabs from ${pTabs};
import Tab from ${pTab};

function App() {
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState(0);
  const [clicks, setClicks] = React.useState(0);
  return (
    <main className="bench-shell">
      <h1>MUI Material UI — Real Upstream Source</h1>
      <div className="bench-row">
        <Button id="btn-primary" variant="outlined" onClick={() => setClicks((c) => c + 1)}>
          Primary Action ({clicks})
        </Button>
        <Button id="btn-open-dialog" variant="contained" onClick={() => setOpen(true)}>
          Open Upstream Dialog
        </Button>
      </div>
      <Dialog id="upstream-dialog" open={open} onClose={() => setOpen(false)}>
        <DialogTitle>MUI Dialog Title</DialogTitle>
        <DialogContent>Executed directly from upstream @mui/material source.</DialogContent>
        <DialogActions>
          <Button id="btn-close-dialog" onClick={() => setOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>
      <div className="bench-tabs">
        <Tabs value={tab} onChange={(_e, next) => setTab(next)} aria-label="MUI Tabs">
          <Tab id="tab-0" label="Overview" />
          <Tab id="tab-1" label="Tokens" />
        </Tabs>
        <div role="tabpanel" id="panel-0" hidden={tab !== 0} className="bench-panel">Overview panel content rendered by MUI Tabs.</div>
        <div role="tabpanel" id="panel-1" hidden={tab !== 1} className="bench-panel">Tokens panel content rendered by MUI Tabs.</div>
      </div>
    </main>
  );
}

createRoot(document.getElementById('upstream-root')!).render(<App />);
`;
      },
    },
    {
      libraryId: 'magicui',
      entries: [
        'apps/www/registry/magicui/shimmer-button.tsx',
        'apps/www/registry/magicui/interactive-hover-button.tsx',
        'apps/www/registry/magicui/ripple-button.tsx',
        'apps/www/registry/magicui/hero-video-dialog.tsx',
      ],
      hasDialog: true,
      hasTabs: false,
      customDialogTriggerSelector: 'button[aria-label="Play video"]',
      customDialogOpenCheck: `Boolean(document.querySelector('iframe[title="Hero Video player"]'))`,
      customDialogEscapeTarget: `document.querySelector('div[role="button"][tabindex="0"]')`,
      buildNotes:
        'Compiled directly from upstream apps/www/registry/magicui/{shimmer-button,interactive-hover-button,ripple-button,hero-video-dialog}.tsx; aliased "@/lib/utils" to standard clsx+tailwind-merge helper (omitting Next.js site metadata helper) with isolated temp motion/react and lucide-react. Magic UI registry has no Tabs primitive (tabsArrowPassed=null).',
      createPlugin() {
        return {
          name: 'magicui-resolve',
          setup(build) {
            build.onResolve({ filter: /^@\/lib\/utils$/ }, () => ({ path: cnHelperPath }));
          },
        };
      },
      renderHarnessSource(repoDir) {
        const pShimmer = JSON.stringify(
          path.join(repoDir, 'apps/www/registry/magicui/shimmer-button.tsx'),
        );
        const pHover = JSON.stringify(
          path.join(repoDir, 'apps/www/registry/magicui/interactive-hover-button.tsx'),
        );
        const pRipple = JSON.stringify(
          path.join(repoDir, 'apps/www/registry/magicui/ripple-button.tsx'),
        );
        const pHeroDialog = JSON.stringify(
          path.join(repoDir, 'apps/www/registry/magicui/hero-video-dialog.tsx'),
        );
        return `import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { ShimmerButton } from ${pShimmer};
import { InteractiveHoverButton } from ${pHover};
import { RippleButton } from ${pRipple};
import { HeroVideoDialog } from ${pHeroDialog};

const THUMB_SVG = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#0F172A"/><text x="24" y="96" fill="#FFFFFF" font-family="sans-serif" font-size="18">Magic UI Preview</text></svg>');

function App() {
  const [clicks, setClicks] = React.useState(0);
  return (
    <main className="bench-shell">
      <h1>Magic UI — Real Upstream Registry Source</h1>
      <div className="bench-row">
        <ShimmerButton id="btn-primary" type="button" className="bench-btn bench-btn-primary" onClick={() => setClicks((c) => c + 1)}>
          Shimmer Action ({clicks})
        </ShimmerButton>
        <InteractiveHoverButton id="btn-secondary" type="button" className="bench-btn">
          Hover Action
        </InteractiveHoverButton>
        <RippleButton id="btn-ripple" type="button" className="bench-btn">
          Ripple Action
        </RippleButton>
      </div>
      <div style={{ maxWidth: '320px' }}>
        <HeroVideoDialog
          videoSrc="about:blank"
          thumbnailSrc={THUMB_SVG}
          thumbnailAlt="Magic UI video trigger"
        />
      </div>
    </main>
  );
}

createRoot(document.getElementById('upstream-root')!).render(<App />);
`;
      },
    },
    {
      libraryId: 'seed-design',
      entries: [
        'packages/react/src/components/ActionButton/index.ts',
        'packages/react/src/components/Dialog/index.ts',
        'packages/react/src/components/Tabs/index.ts',
        'packages/css/all.css',
      ],
      hasDialog: true,
      hasTabs: true,
      buildNotes:
        'Compiled directly from upstream packages/react/src/components/{ActionButton,Dialog,Tabs}/index.ts and packages/css/all.css with esbuild workspace resolution across @seed-design/{react-*,css,dom-utils,react-scale-feedback} and isolated temp @radix-ui/* peer utilities.',
      createPlugin(repoDir) {
        const pkgMap = scanWorkspacePackages([
          path.join(repoDir, 'packages'),
          path.join(repoDir, 'packages', 'react-headless'),
          path.join(repoDir, 'packages', 'utils'),
        ]);
        const cssDir = path.join(repoDir, 'packages', 'css');
        return createMonorepoResolvePlugin('seed-workspace', pkgMap, [
          {
            filter: /^@seed-design\/css\/(.+)$/,
            handler(args) {
              const sub = args.path.slice('@seed-design/css/'.length);
              const direct = resolveFileWithExts(path.join(cssDir, sub));
              if (direct) return { path: direct };
              return null;
            },
          },
        ]);
      },
      renderHarnessSource(repoDir) {
        const pCss = JSON.stringify(path.join(repoDir, 'packages/css/all.css'));
        const pActionBtn = JSON.stringify(
          path.join(repoDir, 'packages/react/src/components/ActionButton/index.ts'),
        );
        const pDialog = JSON.stringify(
          path.join(repoDir, 'packages/react/src/components/Dialog/index.ts'),
        );
        const pTabs = JSON.stringify(
          path.join(repoDir, 'packages/react/src/components/Tabs/index.ts'),
        );
        return `import * as React from 'react';
import { createRoot } from 'react-dom/client';
import ${pCss};
import { ActionButton } from ${pActionBtn};
import {
  DialogRoot,
  DialogTrigger,
  DialogBackdrop,
  DialogPositioner,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogAction,
} from ${pDialog};
import { TabsRoot, TabsList, TabsTrigger, TabsContent } from ${pTabs};

function App() {
  const [clicks, setClicks] = React.useState(0);
  return (
    <main className="bench-shell" data-seed="" data-seed-user-color-scheme="light" data-seed-color-mode="system" data-seed-color-scheme="light">
      <h1>SEED Design — Real Upstream Source</h1>
      <div className="bench-row">
        <ActionButton id="btn-primary" variant="neutralSolid" size="medium" onClick={() => setClicks((c) => c + 1)}>
          Action ({clicks})
        </ActionButton>
        <DialogRoot>
          <DialogTrigger asChild>
            <ActionButton id="btn-open-dialog" variant="brandSolid" size="medium">
              Open Upstream Dialog
            </ActionButton>
          </DialogTrigger>
          <DialogBackdrop />
          <DialogPositioner>
            <DialogContent id="upstream-dialog">
              <DialogHeader>
                <DialogTitle>SEED Dialog Title</DialogTitle>
                <DialogDescription>Executed directly from upstream @seed-design/react source.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogAction id="btn-close-dialog" variant="neutralSolid">Close</DialogAction>
              </DialogFooter>
            </DialogContent>
          </DialogPositioner>
        </DialogRoot>
      </div>
      <TabsRoot defaultValue="overview" triggerLayout="hug" size="medium" className="bench-tabs">
        <TabsList>
          <TabsTrigger id="tab-0" value="overview">Overview</TabsTrigger>
          <TabsTrigger id="tab-1" value="tokens">Tokens</TabsTrigger>
        </TabsList>
        <TabsContent id="panel-0" value="overview" className="bench-panel">Overview panel content rendered by SEED Tabs.</TabsContent>
        <TabsContent id="panel-1" value="tokens" className="bench-panel">Tokens panel content rendered by SEED Tabs.</TabsContent>
      </TabsRoot>
    </main>
  );
}

createRoot(document.getElementById('upstream-root')!).render(<App />);
`;
      },
    },
    {
      libraryId: 'astryx',
      entries: [
        'packages/core/src/Button/index.ts',
        'packages/core/src/Dialog/index.ts',
        'packages/core/src/TabList/index.ts',
        'packages/core/src/reset.css',
      ],
      hasDialog: true,
      hasTabs: true,
      buildNotes:
        'Copied read-only upstream Astryx repo into isolated temp copy and executed official upstream build scripts: `node scripts/generate-i18n-runtime.mjs`, `node packages/core/scripts/build-pseudo-locale.mjs`, `@astryxdesign/core` Babel+StyleX `build:esm` (`packages/core/babel.config.json`), and `node scripts/build-css.mjs` (`packages/core/dist/astryx.css`), then bundled compiled upstream `packages/core/dist/{Button,Dialog,TabList}/index.js` + `packages/core/src/reset.css` + `packages/core/dist/astryx.css` with zero hand-written stubs.',
      prepareUpstreamCopy(repoDir, tempRoot, sandboxDir) {
        const workDir = path.join(sandboxDir, 'astryx-upstream-copy');
        cpSync(repoDir, workDir, {
          recursive: true,
          filter: (srcPath) => {
            const rel = path.relative(repoDir, srcPath);
            if (!rel) return true;
            const segs = rel.split(path.sep);
            return !segs.includes('.git') && !segs.includes('node_modules');
          },
        });

        const sandboxNodeModules = path.join(sandboxDir, 'node_modules');
        const env = {
          ...process.env,
          NODE_PATH: sandboxNodeModules,
        };
        const completedSteps = [];

        const runOfficialStep = (label, cmd, args, cwd, timeoutMs = 120_000) => {
          const res = spawnSync(cmd, args, {
            cwd,
            env,
            encoding: 'utf8',
            timeout: timeoutMs,
          });
          if (res.status !== 0) {
            const rawErr = (res.stderr || res.stdout || `exit code ${res.status}`).trim();
            const prefix =
              completedSteps.length > 0
                ? `Official upstream pre-build succeeded for [${completedSteps.join(', ')}], then failed at ${label}: `
                : `Official upstream pre-build failed at ${label}: `;
            return {
              ok: false,
              workDir,
              reason: `${prefix}${rawErr}`,
            };
          }
          completedSteps.push(label);
          return {
            ok: true,
            stdout: (res.stdout || '').trim(),
          };
        };

        const step1 = runOfficialStep(
          'node scripts/generate-i18n-runtime.mjs',
          'node',
          ['scripts/generate-i18n-runtime.mjs'],
          workDir,
          90_000,
        );
        if (!step1.ok) return step1;

        const step2 = runOfficialStep(
          'node packages/core/scripts/build-pseudo-locale.mjs',
          'node',
          ['packages/core/scripts/build-pseudo-locale.mjs'],
          workDir,
          60_000,
        );
        if (!step2.ok) return step2;

        const babelBin = path.join(sandboxNodeModules, '.bin', 'babel');
        const step3 = runOfficialStep(
          'packages/core babel build:esm (babel.config.json + @stylexjs/babel-plugin)',
          babelBin,
          [
            'src',
            '--out-dir',
            'dist',
            '--extensions',
            '.ts,.tsx',
            '--out-file-extension',
            '.js',
            '--ignore',
            '**/*.test.ts,**/*.test.tsx,**/__tests__/**,**/*.perf.test.*,**/*.doc.mjs,**/*.d.ts,**/*.css,**/*.css.d.ts',
            '--config-file',
            './babel.config.json',
          ],
          path.join(workDir, 'packages', 'core'),
          120_000,
        );
        if (!step3.ok) return step3;

        const step4 = runOfficialStep(
          'node scripts/build-css.mjs',
          'node',
          ['scripts/build-css.mjs'],
          workDir,
          120_000,
        );
        if (!step4.ok) return step4;

        const builtCss = path.join(workDir, 'packages', 'core', 'dist', 'astryx.css');
        if (!existsSync(builtCss)) {
          return {
            ok: false,
            workDir,
            reason: `Official upstream pre-build succeeded for [${completedSteps.join(', ')}], but expected packages/core/dist/astryx.css was not produced.`,
          };
        }

        console.log(
          `  [PREBUILD OK] astryx: ${step1.stdout}; ${step2.stdout}; ${step4.stdout.replace(/\s+/g, ' ')}`,
        );
        return {
          ok: true,
          effectiveRepoDir: workDir,
        };
      },
      createPlugin(effectiveRepoDir) {
        const pkgMap = scanWorkspacePackages([path.join(effectiveRepoDir, 'packages')]);
        return createMonorepoResolvePlugin('astryx-workspace', pkgMap);
      },
      renderHarnessSource(effectiveRepoDir) {
        const pResetCss = JSON.stringify(
          path.join(effectiveRepoDir, 'packages/core/src/reset.css'),
        );
        const pAstryxCss = JSON.stringify(
          path.join(effectiveRepoDir, 'packages/core/dist/astryx.css'),
        );
        const pBtn = JSON.stringify(
          path.join(effectiveRepoDir, 'packages/core/dist/Button/index.js'),
        );
        const pDialog = JSON.stringify(
          path.join(effectiveRepoDir, 'packages/core/dist/Dialog/index.js'),
        );
        const pTabs = JSON.stringify(
          path.join(effectiveRepoDir, 'packages/core/dist/TabList/index.js'),
        );
        return `import * as React from 'react';
import { createRoot } from 'react-dom/client';
import ${pResetCss};
import ${pAstryxCss};
import { Button } from ${pBtn};
import { Dialog, DialogHeader } from ${pDialog};
import { TabList, Tab } from ${pTabs};

function App() {
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState('overview');
  return (
    <main className="bench-shell">
      <h1>Astryx — Real Upstream Source</h1>
      <div className="bench-row">
        <Button id="btn-primary" variant="primary" label="Primary Action" />
        <Button id="btn-open-dialog" variant="secondary" label="Open Upstream Dialog" onClick={() => setOpen(true)} />
      </div>
      <Dialog id="upstream-dialog" isOpen={open} onOpenChange={setOpen}>
        <DialogHeader title="Astryx Dialog" onOpenChange={setOpen} />
        <div style={{ padding: '12px 0' }}>
          <p>Dialog rendered directly from upstream Astryx Core built with official i18n, Babel/StyleX, and CSS scripts.</p>
          <Button id="btn-close-dialog" variant="secondary" label="Close" onClick={() => setOpen(false)} />
        </div>
      </Dialog>
      <TabList value={tab} onChange={setTab} role="tablist" aria-label="Astryx Tabs" hasDivider>
        <Tab id="tab-0" value="overview" label="Overview" panelId="panel-0" />
        <Tab id="tab-1" value="tokens" label="Tokens" panelId="panel-1" />
      </TabList>
      <div id="panel-0" role="tabpanel" className="bench-panel" hidden={tab !== 'overview'}>
        Overview panel content rendered with Astryx TabList.
      </div>
      <div id="panel-1" role="tabpanel" className="bench-panel" hidden={tab !== 'tokens'}>
        Tokens panel content rendered with Astryx TabList.
      </div>
    </main>
  );
}

createRoot(document.getElementById('upstream-root')!).render(<App />);
`;
      },
    },
  ];
}

const HARNESS_BASE_CSS = `
* { box-sizing: border-box; }
img { max-width: 100%; height: auto; display: block; }
html, body {
  margin: 0;
  padding: 0;
  background: #F8FAFC;
  color: #0F172A;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.5;
}
.bench-shell {
  max-width: 760px;
  margin: 0 auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.bench-shell h1 {
  margin: 0;
  font-size: 20px;
  color: #0F172A;
}
.bench-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}
.bench-btn {
  min-height: 44px;
  padding: 10px 16px;
  border-radius: 8px;
  border: 1px solid #334155;
  background: #FFFFFF;
  color: #0F172A;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.bench-btn-primary {
  background: #0F172A;
  color: #FFFFFF;
  border-color: #0F172A;
}
.bench-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 40;
}
.bench-dialog {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: min(440px, calc(100vw - 32px));
  background: #FFFFFF;
  color: #0F172A;
  border: 1px solid #CBD5E1;
  border-radius: 12px;
  padding: 20px;
  z-index: 50;
}
.bench-tabs {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.bench-tablist {
  display: flex;
  gap: 8px;
  border-bottom: 1px solid #CBD5E1;
  padding-bottom: 8px;
}
.bench-tab {
  min-height: 44px;
  padding: 8px 14px;
  border-radius: 6px;
  border: 1px solid #CBD5E1;
  background: #FFFFFF;
  color: #0F172A;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.bench-tab[aria-selected="true"] {
  background: #0F172A;
  color: #FFFFFF;
  border-color: #0F172A;
}
.bench-panel {
  padding: 14px;
  background: #FFFFFF;
  color: #0F172A;
  border: 1px solid #CBD5E1;
  border-radius: 8px;
}
`;

const PROBE_SNIPPET = `(() => {
  function parseColor(str) {
    if (!str) return null;
    const m = str.match(/rgba?\\(\\s*(\\d+\\.?\\d*)[,\\s]+(\\d+\\.?\\d*)[,\\s]+(\\d+\\.?\\d*)(?:[,\\s/]+(\\d*\\.?\\d+))?\\s*\\)/i);
    if (!m) return null;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
  }
  function blend(fg, bg) {
    const a = fg.a;
    return {
      r: fg.r * a + bg.r * (1 - a),
      g: fg.g * a + bg.g * (1 - a),
      b: fg.b * a + bg.b * (1 - a),
      a: 1,
    };
  }
  function effectiveBg(el) {
    let cur = el;
    const layers = [];
    while (cur && cur.nodeType === 1) {
      const c = parseColor(getComputedStyle(cur).backgroundColor);
      if (c && c.a > 0) layers.push(c);
      cur = cur.parentElement;
    }
    let acc = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i -= 1) acc = blend(layers[i], acc);
    return acc;
  }
  function relLum(c) {
    const toLin = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLin(c.r) + 0.7152 * toLin(c.g) + 0.0722 * toLin(c.b);
  }
  function contrastRatio(fg, bg) {
    const l1 = relLum(fg);
    const l2 = relLum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  const root = document.getElementById('upstream-root');
  const rootMounted = Boolean(root && root.children.length > 0);
  const allBodyEls = Array.from(document.body.querySelectorAll('*')).filter(
    (el) => el.tagName !== 'SCRIPT' && el.tagName !== 'STYLE' && el.tagName !== 'LINK',
  );
  const visibleInteractive = allBodyEls.filter((el) => {
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') || '';
    const isCtrl = ['button', 'a', 'input', 'select', 'textarea'].includes(tag) || ['button', 'tab', 'link', 'menuitem'].includes(role);
    if (!isCtrl) return false;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  });
  const roles = Array.from(
    new Set(
      allBodyEls
        .map((el) => el.getAttribute('role'))
        .filter((r) => typeof r === 'string' && r.trim().length > 0),
    ),
  );

  let minContrast = 21;
  let checkedContrast = 0;
  for (const el of allBodyEls) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    const hasDirectText = Array.from(el.childNodes).some(
      (n) => n.nodeType === 3 && (n.textContent || '').trim().length > 0,
    );
    if (!hasDirectText) continue;
    const fgRaw = parseColor(cs.color);
    if (!fgRaw) continue;
    const bg = effectiveBg(el);
    const fg = fgRaw.a < 1 ? blend(fgRaw, bg) : fgRaw;
    const cr = contrastRatio(fg, bg);
    checkedContrast += 1;
    if (cr < minContrast) minContrast = cr;
  }

  const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
  return {
    rootMounted,
    domNodeCount: allBodyEls.length,
    interactiveControlCount: visibleInteractive.length,
    ariaRolesPresent: roles,
    minComputedContrastRatio: checkedContrast > 0 ? Number(minContrast.toFixed(2)) : 0,
    overflowPx,
  };
})()`;

const RAF_SAMPLE_SNIPPET = `(async () => {
  return await new Promise((resolve) => {
    const deltas = [];
    let start = 0;
    let prev = 0;
    let done = false;
    function finish() {
      if (done) return;
      done = true;
      const avg = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 16.67;
      resolve({ avgFrameMs: Number(avg.toFixed(2)) });
    }
    const guard = setTimeout(finish, 1200);
    function step(ts) {
      if (done) return;
      if (!start) {
        start = ts;
        prev = ts;
      } else {
        deltas.push(ts - prev);
        prev = ts;
      }
      if (ts - start < 240 && deltas.length < 16) {
        requestAnimationFrame(step);
      } else {
        clearTimeout(guard);
        finish();
      }
    }
    requestAnimationFrame(step);
  });
})()`;

async function run() {
  const cliArgs = parseArgs(process.argv.slice(2));
  const licenses = JSON.parse(readFileSync(LICENSES_JSON_PATH, 'utf8'));
  const licenseById = new Map(licenses.map((l) => [l.sourceId || l.slug, l]));

  // Strict license pre-flight check
  for (const target of DEFAULT_OSS_BENCHMARKS) {
    if (RESTRICTED_IDS.has(target.id)) {
      throw new Error(
        `Security boundary violation: restricted ID "${target.id}" appeared in OSS benchmark list.`,
      );
    }
    const lic = licenseById.get(target.id);
    if (!lic || lic.redistributionAllowed !== true || !PERMITTED_SPDX.has(lic.spdxId)) {
      throw new Error(
        `License boundary check failed for "${target.id}": expected MIT or Apache-2.0 with redistributionAllowed=true.`,
      );
    }
  }

  const wsInfo = resolveBenchmarkWorkspace(cliArgs);
  const manifestPath = wsInfo.workspaceDir ? path.join(wsInfo.workspaceDir, 'manifest.json') : null;
  const manifest =
    manifestPath && existsSync(manifestPath)
      ? JSON.parse(readFileSync(manifestPath, 'utf8'))
      : null;

  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dss-upstream-bench-'));
  const sandboxDir = path.join(tempRoot, 'sandbox');
  const distDir = path.join(tempRoot, 'dist');
  const chromeProfileDir = path.join(tempRoot, 'chrome-profile');
  mkdirSync(sandboxDir, { recursive: true });
  mkdirSync(distDir, { recursive: true });
  mkdirSync(chromeProfileDir, { recursive: true });

  let httpServer = null;
  let chrome = null;
  let cdp = null;

  const permittedItems = [];

  try {
    if (wsInfo.available && wsInfo.workspaceDir) {
      console.log(
        `[upstream-bench] Using read-only permitted OSS workspace (origin=${wsInfo.origin}).`,
      );
      console.log('[upstream-bench] Installing isolated runtime peer deps in temporary sandbox...');
      writeFileSync(
        path.join(sandboxDir, 'package.json'),
        `${JSON.stringify({ name: 'dss-upstream-sandbox', private: true, type: 'module' }, null, 2)}\n`,
        'utf8',
      );

      const peerDeps = [
        'react@19',
        'react-dom@19',
        'clsx',
        'tailwind-merge',
        'class-variance-authority',
        'lucide-react',
        'react-remove-scroll',
        'aria-hidden',
        '@floating-ui/react',
        '@react-aria/focus',
        '@react-aria/interactions',
        '@tanstack/react-virtual',
        'use-sync-external-store',
        'radix-ui',
        '@emotion/react',
        '@emotion/styled',
        '@popperjs/core',
        'prop-types',
        'react-is',
        'react-transition-group',
        '@babel/runtime',
        'motion',
        '@radix-ui/react-compose-refs',
        '@radix-ui/react-focus-scope',
        '@radix-ui/react-slot',
        '@radix-ui/react-use-callback-ref',
        '@radix-ui/react-use-controllable-state',
        '@radix-ui/react-use-layout-effect',
        '@radix-ui/react-use-size',
        'embla-carousel-react',
        'embla-carousel-auto-height',
        'unicode-segmenter',
        '@stylexjs/stylex@^0.19.1',
        '@stylexjs/babel-plugin@^0.19.1',
        'intl-messageformat',
        'prettier@^3.9.10',
        'typescript@^6.0.3',
        '@babel/cli@^7.29.7',
        '@babel/core@^7.29.7',
        '@babel/preset-react@^7.29.7',
        '@babel/preset-typescript@^7.29.7',
        'fast-glob@^3.3.0',
      ];

      const installRes = spawnSync(
        'npm',
        [
          'install',
          '--no-save',
          '--no-audit',
          '--no-fund',
          '--prefer-offline',
          '--legacy-peer-deps',
          ...peerDeps,
        ],
        { cwd: sandboxDir, encoding: 'utf8', timeout: 180_000 },
      );
      if (installRes.status !== 0) {
        throw new Error(
          `Isolated temp sandbox npm install failed: ${sanitizeText(installRes.stderr || installRes.stdout, [tempRoot, wsInfo.workspaceDir])}`,
        );
      }

      const esbuild = await loadEsbuild();
      const targets = buildLibraryTargets(wsInfo.workspaceDir, sandboxDir);
      const compiledTargets = new Map();

      // Step 1: Compile each upstream OSS target independently
      for (const spec of targets) {
        const reg = DEFAULT_OSS_BENCHMARKS.find((b) => b.id === spec.libraryId);
        const lic = licenseById.get(spec.libraryId);
        const repoDir = path.join(wsInfo.workspaceDir, spec.libraryId);
        const manifestEntry = manifest?.entries?.[spec.libraryId];
        const commitSha = getGitHeadCommit(repoDir) || manifestEntry?.commitSha || null;

        if (!existsSync(repoDir)) {
          permittedItems.push({
            libraryId: spec.libraryId,
            libraryName: reg.name,
            category: reg.category,
            evidenceType: 'unverified-upstream-build',
            redistributable: true,
            executed: false,
            upstreamCommit: commitSha,
            licenseSpdx: lic.spdxId,
            compiledUpstreamEntries: [],
            attemptedUpstreamEntries: [...spec.entries],
            unverifiedReason: 'Upstream repository directory is missing from benchmark workspace.',
            bundleSizeBytes: null,
            domNodeCount: null,
            interactiveControlCount: null,
            ariaRolesPresent: [],
            keyboardChecks: null,
            minComputedContrastRatio: null,
            desktopOverflowPx: null,
            mobileOverflowPx: null,
            avgFrameMs: null,
            consoleErrors: [],
          });
          continue;
        }

        const missingEntries = spec.entries.filter((rel) => !existsSync(path.join(repoDir, rel)));
        if (missingEntries.length > 0) {
          permittedItems.push({
            libraryId: spec.libraryId,
            libraryName: reg.name,
            category: reg.category,
            evidenceType: 'unverified-upstream-build',
            redistributable: true,
            executed: false,
            upstreamCommit: commitSha,
            licenseSpdx: lic.spdxId,
            compiledUpstreamEntries: [],
            attemptedUpstreamEntries: [...spec.entries],
            unverifiedReason: `Expected upstream entry file(s) not found at commit ${commitSha?.slice(0, 8) ?? 'unknown'}: ${missingEntries.join(', ')}`,
            bundleSizeBytes: null,
            domNodeCount: null,
            interactiveControlCount: null,
            ariaRolesPresent: [],
            keyboardChecks: null,
            minComputedContrastRatio: null,
            desktopOverflowPx: null,
            mobileOverflowPx: null,
            avgFrameMs: null,
            consoleErrors: [],
          });
          continue;
        }

        let effectiveRepoDir = repoDir;
        if (typeof spec.prepareUpstreamCopy === 'function') {
          const prep = spec.prepareUpstreamCopy(repoDir, tempRoot, sandboxDir);
          if (!prep.ok) {
            const msg = sanitizeText(prep.reason, [
              tempRoot,
              wsInfo.workspaceDir,
              repoDir,
              prep.workDir,
            ]).slice(0, 420);
            console.log(`  [PREBUILD UNVERIFIED] ${spec.libraryId}: ${msg}`);
            permittedItems.push({
              libraryId: spec.libraryId,
              libraryName: reg.name,
              category: reg.category,
              evidenceType: 'unverified-upstream-build',
              redistributable: true,
              executed: false,
              upstreamCommit: commitSha,
              licenseSpdx: lic.spdxId,
              compiledUpstreamEntries: [],
              attemptedUpstreamEntries: [...spec.entries],
              unverifiedReason: msg,
              bundleSizeBytes: null,
              domNodeCount: null,
              interactiveControlCount: null,
              ariaRolesPresent: [],
              keyboardChecks: null,
              minComputedContrastRatio: null,
              desktopOverflowPx: null,
              mobileOverflowPx: null,
              avgFrameMs: null,
              consoleErrors: [],
            });
            continue;
          }
          effectiveRepoDir = prep.effectiveRepoDir;
        }

        const harnessPath = path.join(sandboxDir, `harness-${spec.libraryId}.tsx`);
        writeFileSync(harnessPath, spec.renderHarnessSource(effectiveRepoDir), 'utf8');
        const outJsPath = path.join(distDir, `${spec.libraryId}.js`);
        const outCssPath = path.join(distDir, `${spec.libraryId}.css`);

        try {
          await esbuild.build({
            absWorkingDir: sandboxDir,
            entryPoints: [harnessPath],
            bundle: true,
            platform: 'browser',
            format: 'esm',
            target: 'es2022',
            jsx: 'automatic',
            outfile: outJsPath,
            nodePaths: [path.join(sandboxDir, 'node_modules')],
            define: {
              'process.env.NODE_ENV': '"production"',
            },
            plugins: [spec.createPlugin(effectiveRepoDir)],
            logLevel: 'silent',
            ...(spec.esbuildOptions || {}),
          });

          const jsBytes = statSync(outJsPath).size;
          const cssBytes = existsSync(outCssPath) ? statSync(outCssPath).size : 0;
          const bundleSizeBytes = jsBytes + cssBytes;

          const cssLink = existsSync(outCssPath)
            ? `<link rel="stylesheet" href="/${spec.libraryId}.css" />`
            : '';
          writeFileSync(
            path.join(distDir, `${spec.libraryId}.html`),
            `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${reg.name} Upstream Benchmark</title>
  <style>${HARNESS_BASE_CSS}</style>
  ${cssLink}
</head>
<body>
  <div id="upstream-root"></div>
  <script type="module" src="/${spec.libraryId}.js"></script>
</body>
</html>`,
            'utf8',
          );

          compiledTargets.set(spec.libraryId, {
            spec,
            reg,
            lic,
            commitSha,
            repoDir: effectiveRepoDir,
            bundleSizeBytes,
          });
          console.log(
            `  [BUILD OK] ${spec.libraryId} (${bundleSizeBytes} bytes, commit=${commitSha?.slice(0, 8) ?? 'n/a'})`,
          );
        } catch (err) {
          let rawMsg;
          if (
            err &&
            typeof err === 'object' &&
            Array.isArray(err.errors) &&
            err.errors.length > 0
          ) {
            const total = err.errors.length;
            const summary = err.errors
              .slice(0, 2)
              .map((e) => {
                const loc = e.location?.file ? `${e.location.file}:${e.location.line}: ` : '';
                return `${loc}${e.text}`;
              })
              .join('; ');
            rawMsg = `Build failed with ${total} error(s): ${summary}${total > 2 ? ` (+${total - 2} more)` : ''}`;
          } else {
            rawMsg = err instanceof Error ? err.message : String(err);
          }
          const msg = sanitizeText(rawMsg, [
            tempRoot,
            wsInfo.workspaceDir,
            repoDir,
            effectiveRepoDir,
          ]).slice(0, 360);
          console.log(`  [BUILD UNVERIFIED] ${spec.libraryId}: ${msg}`);
          permittedItems.push({
            libraryId: spec.libraryId,
            libraryName: reg.name,
            category: reg.category,
            evidenceType: 'unverified-upstream-build',
            redistributable: true,
            executed: false,
            upstreamCommit: commitSha,
            licenseSpdx: lic.spdxId,
            compiledUpstreamEntries: [],
            attemptedUpstreamEntries: [...spec.entries],
            unverifiedReason: `Isolated esbuild compilation failed: ${msg}`,
            bundleSizeBytes: null,
            domNodeCount: null,
            interactiveControlCount: null,
            ariaRolesPresent: [],
            keyboardChecks: null,
            minComputedContrastRatio: null,
            desktopOverflowPx: null,
            mobileOverflowPx: null,
            avgFrameMs: null,
            consoleErrors: [],
          });
        }
      }

      // Step 2: Execute compiled bundles in headless Google Chrome CDP
      httpServer = createServer((req, res) => {
        const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
        const file = pathname === '/' ? '' : pathname.replace(/^\/+/, '');
        const full = path.join(distDir, file);
        if (!file || !existsSync(full) || !statSync(full).isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(full);
        const ct =
          ext === '.html'
            ? 'text/html; charset=utf-8'
            : ext === '.js'
              ? 'application/javascript; charset=utf-8'
              : ext === '.css'
                ? 'text/css; charset=utf-8'
                : 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': ct });
        res.end(readFileSync(full));
      });

      await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
      const serverAddr = httpServer.address();
      const baseUrl = `http://127.0.0.1:${serverAddr.port}`;

      console.log(`[upstream-bench] Launching headless Chrome CDP against ${baseUrl}...`);
      chrome = await launchChrome(chromeProfileDir);
      cdp = new CdpClient(chrome.wsUrl);
      await cdp.connect();
      await cdp.send('Page.enable');
      await cdp.send('Runtime.enable');
      console.log('[upstream-bench] Connected to headless Chrome CDP.');

      let activeErrors = [];
      cdp.on('Runtime.consoleAPICalled', (params) => {
        if (params.type === 'error') {
          const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
          if (text) activeErrors.push(text);
        }
      });
      cdp.on('Runtime.exceptionThrown', (params) => {
        const desc =
          params.exceptionDetails?.exception?.description ||
          params.exceptionDetails?.text ||
          'Uncaught page exception';
        activeErrors.push(desc);
      });

      for (const spec of targets) {
        const built = compiledTargets.get(spec.libraryId);
        if (!built) continue;

        activeErrors = [];
        await cdp.setViewport(1440, 900, false);
        await cdp.navigateAndWait(`${baseUrl}/${spec.libraryId}.html`);
        // Allow React 19 concurrent mount to settle
        await new Promise((r) => setTimeout(r, 220));

        const initialProbe = await cdp.evaluate(PROBE_SNIPPET);
        const sanitizedErrors = activeErrors.map((e) =>
          sanitizeText(e, [tempRoot, wsInfo.workspaceDir, built.repoDir]).slice(0, 260),
        );

        if (!initialProbe.rootMounted || sanitizedErrors.length > 0) {
          const reason =
            sanitizedErrors.length > 0
              ? `Runtime execution failed in headless Chrome: ${sanitizedErrors[0]}`
              : 'Compiled bundle did not mount any DOM elements inside #upstream-root.';
          console.log(`  [RUNTIME UNVERIFIED] ${spec.libraryId}: ${reason}`);
          permittedItems.push({
            libraryId: spec.libraryId,
            libraryName: built.reg.name,
            category: built.reg.category,
            evidenceType: 'unverified-upstream-build',
            redistributable: true,
            executed: false,
            upstreamCommit: built.commitSha,
            licenseSpdx: built.lic.spdxId,
            compiledUpstreamEntries: [],
            attemptedUpstreamEntries: [...spec.entries],
            unverifiedReason: reason,
            bundleSizeBytes: built.bundleSizeBytes,
            domNodeCount: null,
            interactiveControlCount: null,
            ariaRolesPresent: [],
            keyboardChecks: null,
            minComputedContrastRatio: null,
            desktopOverflowPx: null,
            mobileOverflowPx: null,
            avgFrameMs: null,
            consoleErrors: sanitizedErrors,
          });
          continue;
        }

        // Keyboard Test 1: Tab navigation from #btn-primary to next interactive control
        await cdp.evaluate(`document.getElementById('btn-primary')?.focus()`);
        const beforeTabId = await cdp.evaluate(
          `document.activeElement?.id || document.activeElement?.tagName || ''`,
        );
        await cdp.pressKey('Tab', 'Tab', 9);
        const afterTabDesc = await cdp.evaluate(
          `document.activeElement ? (document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.tagName) : ''`,
        );
        const tabNavigationPassed = Boolean(
          beforeTabId === 'btn-primary' &&
            afterTabDesc &&
            afterTabDesc !== 'btn-primary' &&
            afterTabDesc !== 'BODY',
        );

        // Keyboard Test 2: Dialog Enter open & Escape close
        let dialogEnterEscapePassed = null;
        const observedRoles = new Set(initialProbe.ariaRolesPresent);
        if (spec.hasDialog) {
          const triggerSel = spec.customDialogTriggerSelector || '#btn-open-dialog';
          await cdp.evaluate(`document.querySelector(${JSON.stringify(triggerSel)})?.focus()`);
          await cdp.pressKey('Enter', 'Enter', 13);
          await new Promise((r) => setTimeout(r, 180));

          const openCheckExpr =
            spec.customDialogOpenCheck ||
            `(() => {
              const el = document.querySelector('[role="dialog"], [role="alertdialog"], #upstream-dialog');
              if (!el) return false;
              const cs = getComputedStyle(el);
              return cs.display !== 'none' && cs.visibility !== 'hidden' && !el.hidden && !el.hasAttribute('data-hidden') && el.getAttribute('aria-hidden') !== 'true' && el.getAttribute('data-state') !== 'closed';
            })()`;
          let isOpen = false;
          for (let attempt = 0; attempt < 10; attempt += 1) {
            isOpen = Boolean(await cdp.evaluate(openCheckExpr));
            if (isOpen) break;
            await new Promise((r) => setTimeout(r, 60));
          }

          const openRoles = await cdp.evaluate(
            `Array.from(new Set(Array.from(document.body.querySelectorAll('[role]')).map((e) => e.getAttribute('role')).filter(Boolean)))`,
          );
          for (const r of openRoles || []) observedRoles.add(r);

          if (spec.customDialogEscapeTarget) {
            await cdp.evaluate(`(${spec.customDialogEscapeTarget})?.focus()`);
          }
          await cdp.pressKey('Escape', 'Escape', 27);
          let stillOpen = true;
          for (let attempt = 0; attempt < 16; attempt += 1) {
            stillOpen = Boolean(await cdp.evaluate(openCheckExpr));
            if (!stillOpen) break;
            await new Promise((r) => setTimeout(r, 60));
          }
          dialogEnterEscapePassed = Boolean(isOpen && !stillOpen);
        }

        // Keyboard Test 3: Tabs ArrowRight navigation
        let tabsArrowPassed = null;
        if (spec.hasTabs) {
          await cdp.evaluate(`document.getElementById('tab-0')?.focus()`);
          await cdp.pressKey('ArrowRight', 'ArrowRight', 39);
          await new Promise((r) => setTimeout(r, 120));
          let tab1Active = await cdp.evaluate(
            `document.getElementById('tab-1')?.getAttribute('aria-selected') === 'true' || document.activeElement?.id === 'tab-1'`,
          );
          // If manual activation focused tab-1 without auto-selecting, press Enter/Space to select
          const tab1SelectedBeforeEnter = await cdp.evaluate(
            `document.getElementById('tab-1')?.getAttribute('aria-selected') === 'true'`,
          );
          if (tab1Active && !tab1SelectedBeforeEnter) {
            await cdp.pressKey('Enter', 'Enter', 13);
            await new Promise((r) => setTimeout(r, 100));
            tab1Active = await cdp.evaluate(
              `document.getElementById('tab-1')?.getAttribute('aria-selected') === 'true'`,
            );
          }
          tabsArrowPassed = Boolean(tab1Active);
        }

        const rafStats = await cdp.evaluate(RAF_SAMPLE_SNIPPET);

        // Mobile viewport overflow check (390x844)
        await cdp.setViewport(390, 844, true);
        const mobileOverflowPx = await cdp.evaluate(
          `Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))`,
        );

        const finalErrors = activeErrors.map((e) =>
          sanitizeText(e, [tempRoot, wsInfo.workspaceDir, built.repoDir]).slice(0, 260),
        );

        if (finalErrors.length > 0) {
          const reason = `Runtime error during interaction in headless Chrome: ${finalErrors[0]}`;
          console.log(`  [RUNTIME UNVERIFIED] ${spec.libraryId}: ${reason}`);
          permittedItems.push({
            libraryId: spec.libraryId,
            libraryName: built.reg.name,
            category: built.reg.category,
            evidenceType: 'unverified-upstream-build',
            redistributable: true,
            executed: false,
            upstreamCommit: built.commitSha,
            licenseSpdx: built.lic.spdxId,
            compiledUpstreamEntries: [],
            attemptedUpstreamEntries: [...spec.entries],
            unverifiedReason: reason,
            bundleSizeBytes: built.bundleSizeBytes,
            domNodeCount: null,
            interactiveControlCount: null,
            ariaRolesPresent: [],
            keyboardChecks: null,
            minComputedContrastRatio: null,
            desktopOverflowPx: null,
            mobileOverflowPx: null,
            avgFrameMs: null,
            consoleErrors: finalErrors,
          });
          continue;
        }

        const allApplicablePassed =
          tabNavigationPassed &&
          (dialogEnterEscapePassed === null || dialogEnterEscapePassed) &&
          (tabsArrowPassed === null || tabsArrowPassed);

        const item = {
          libraryId: spec.libraryId,
          libraryName: built.reg.name,
          category: built.reg.category,
          evidenceType: 'real-upstream-source-build',
          redistributable: true,
          executed: true,
          upstreamCommit: built.commitSha,
          licenseSpdx: built.lic.spdxId,
          compiledUpstreamEntries: [...spec.entries],
          buildNotes: spec.buildNotes,
          unverifiedReason: null,
          bundleSizeBytes: built.bundleSizeBytes,
          domNodeCount: initialProbe.domNodeCount,
          interactiveControlCount: initialProbe.interactiveControlCount,
          ariaRolesPresent: Array.from(observedRoles).sort(),
          keyboardChecks: {
            tabNavigationPassed,
            dialogEnterEscapePassed,
            tabsArrowPassed,
            allApplicablePassed,
          },
          minComputedContrastRatio: initialProbe.minComputedContrastRatio,
          desktopOverflowPx: initialProbe.overflowPx,
          mobileOverflowPx,
          avgFrameMs: rafStats.avgFrameMs,
          consoleErrors: [],
        };

        permittedItems.push(item);
        console.log(
          `  [EXECUTED] ${spec.libraryId}: bundle=${item.bundleSizeBytes}B, dom=${item.domNodeCount}, ctrl=${item.interactiveControlCount}, roles=[${item.ariaRolesPresent.join(',')}], kb=${JSON.stringify(item.keyboardChecks)}, contrast=${item.minComputedContrastRatio}:1, overflow=${item.desktopOverflowPx}/${item.mobileOverflowPx}px, frame=${item.avgFrameMs}ms`,
        );
      }
    } else {
      for (const reg of DEFAULT_OSS_BENCHMARKS) {
        const lic = licenseById.get(reg.id);
        permittedItems.push({
          libraryId: reg.id,
          libraryName: reg.name,
          category: reg.category,
          evidenceType: 'unverified-upstream-build',
          redistributable: true,
          executed: false,
          upstreamCommit: null,
          licenseSpdx: lic.spdxId,
          compiledUpstreamEntries: [],
          attemptedUpstreamEntries: [],
          unverifiedReason: 'No permitted OSS benchmark workspace was available on this machine.',
          bundleSizeBytes: null,
          domNodeCount: null,
          interactiveControlCount: null,
          ariaRolesPresent: [],
          keyboardChecks: null,
          minComputedContrastRatio: null,
          desktopOverflowPx: null,
          mobileOverflowPx: null,
          avgFrameMs: null,
          consoleErrors: [],
        });
      }
    }

    // Preserve canonical order from DEFAULT_OSS_BENCHMARKS
    const orderedPermitted = DEFAULT_OSS_BENCHMARKS.map((reg) =>
      permittedItems.find((item) => item.libraryId === reg.id),
    ).filter(Boolean);
    const restrictedItems = buildRestrictedReferenceRuntimeItems();

    const verifiedExecutedCount = orderedPermitted.filter(
      (i) => i.evidenceType === 'real-upstream-source-build' && i.executed,
    ).length;
    const unverifiedCount = orderedPermitted.filter(
      (i) => i.evidenceType === 'unverified-upstream-build' && !i.executed,
    ).length;

    const upstreamTrack = {
      generatedAt: new Date().toISOString(),
      sourceMode: wsInfo.available ? 'live-upstream-build' : 'no-workspace-available',
      benchmarkWorkspaceAvailable: wsInfo.available,
      viewportDesktop: '1440x900',
      viewportMobile: '390x844',
      attemptedCount: orderedPermitted.length,
      verifiedExecutedCount,
      unverifiedCount,
      restrictedUnexecutedCount: restrictedItems.length,
      items: [...orderedPermitted, ...restrictedItems],
    };

    const trackJsonText = `${JSON.stringify(upstreamTrack, null, 2)}\n`;
    const trackLeakScan = scanKnowledgeForLeaks({
      documents: {
        'upstream-source-execution.json': trackJsonText,
      },
    });
    if (!trackLeakScan.clean) {
      throw new Error(
        `Leak scan failed on upstreamSourceExecution output: ${JSON.stringify(trackLeakScan.findings)}`,
      );
    }

    if (cliArgs.reportJson) {
      mkdirSync(path.dirname(cliArgs.reportJson), { recursive: true });
      writeFileSync(cliArgs.reportJson, trackJsonText, 'utf8');
    }

    if (cliArgs.writeKnowledge) {
      const existing = existsSync(RUNTIME_JSON_PATH)
        ? JSON.parse(readFileSync(RUNTIME_JSON_PATH, 'utf8'))
        : null;

      const cleanRoomResults = (
        existing?.cleanRoomReconstructedSpecimens?.results ??
        existing?.results ??
        []
      ).map((r) => ({
        ...r,
        evidenceType: 'clean-room-reconstructed-specimen',
      }));
      const cleanRoomSummary = existing?.cleanRoomReconstructedSpecimens?.summary ??
        existing?.summary ?? {
          avgDomNodes: 0,
          avgFrameMs: 0,
          minContrastAcrossAll: 0,
          keyboardPassCount: 0,
          reducedMotionPassCount: 0,
          zeroOverflowCount: 0,
        };
      const cleanRoomMethodology =
        existing?.cleanRoomReconstructedSpecimens?.methodology ??
        existing?.methodology ??
        'Live headless Google Chrome CDP runtime evaluation across 7 Studio-authored clean-room behavioral HTML specimens (non-upstream control).';

      const mergedReport = {
        schemaVersion: '1.0.0',
        generatedAt: upstreamTrack.generatedAt,
        methodology:
          'Two-track headless Google Chrome CDP runtime evaluation: Track 1 compiles and executes real upstream MIT/Apache-2.0 OSS React components in an isolated temporary sandbox; Track 2 evaluates 7 Studio-authored clean-room behavioral control specimens; restricted proprietary references (toss-tds, line-design-system) remain strictly unexecuted metadata pointers.',
        viewportDesktop: '1440x900',
        viewportMobile: '390x844',
        upstreamSourceExecution: upstreamTrack,
        cleanRoomReconstructedSpecimens: {
          specimenCount: cleanRoomResults.length,
          allPassed:
            existing?.cleanRoomReconstructedSpecimens?.allPassed ?? existing?.allPassed ?? true,
          methodology: cleanRoomMethodology,
          evidenceType: 'clean-room-reconstructed-specimen',
          summary: cleanRoomSummary,
          results: cleanRoomResults,
        },
        specimenCount: cleanRoomResults.length,
        allPassed:
          existing?.cleanRoomReconstructedSpecimens?.allPassed ?? existing?.allPassed ?? true,
        summary: cleanRoomSummary,
        results: cleanRoomResults,
      };

      const mergedJsonText = `${JSON.stringify(mergedReport, null, 2)}\n`;
      const mergedMdText = `${renderRuntimeBenchmarksMarkdown(mergedReport)}\n`;

      const fullLeakScan = scanKnowledgeForLeaks({
        documents: {
          'knowledge/v1.0.0/runtime-benchmarks.json': mergedJsonText,
          'docs/benchmarks/RUNTIME_BENCHMARKS.md': mergedMdText,
        },
      });
      if (!fullLeakScan.clean) {
        throw new Error(
          `Leak scan failed on runtime benchmark knowledge files: ${JSON.stringify(fullLeakScan.findings)}`,
        );
      }

      mkdirSync(path.dirname(RUNTIME_JSON_PATH), { recursive: true });
      mkdirSync(path.dirname(RUNTIME_MD_PATH), { recursive: true });
      writeFileSync(RUNTIME_JSON_PATH, mergedJsonText, 'utf8');
      writeFileSync(RUNTIME_MD_PATH, mergedMdText, 'utf8');
      console.log(
        `[upstream-bench] Updated knowledge/v1.0.0/runtime-benchmarks.json and docs/benchmarks/RUNTIME_BENCHMARKS.md (leakScan.clean=true).`,
      );
    }

    console.log(
      `\n[upstream-bench] SUMMARY: executed=${verifiedExecutedCount}/${orderedPermitted.length}, unverified=${unverifiedCount}/${orderedPermitted.length}, restricted-unexecuted=${restrictedItems.length}`,
    );
    for (const item of orderedPermitted) {
      if (item.executed) {
        console.log(
          `  - ${item.libraryId}: real-upstream-source-build (EXECUTED, ${item.bundleSizeBytes}B, DOM=${item.domNodeCount}, kb=${item.keyboardChecks?.allApplicablePassed})`,
        );
      } else {
        console.log(
          `  - ${item.libraryId}: unverified-upstream-build (NOT EXECUTED) — ${item.unverifiedReason}`,
        );
      }
    }
    for (const r of restrictedItems) {
      console.log(
        `  - ${r.libraryId}: ${r.evidenceType} (redistributable=${r.redistributable}, executed=${r.executed})`,
      );
    }
  } finally {
    if (cdp) await cdp.close().catch(() => {});
    if (chrome) await chrome.close().catch(() => {});
    if (httpServer) {
      httpServer.closeAllConnections?.();
      await new Promise((resolve) => httpServer.close(resolve));
    }
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('[upstream-bench] FAILED:', err);
  process.exit(1);
});

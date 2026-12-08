#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  executeNpmPublish,
  generateDesignSystemBundle,
  planNpmPublish,
  prepareNpmPackage,
} from '../packages/design-intelligence/dist/index.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--report-json' && argv[i + 1]) {
      out.reportJson = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return out;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Consumer E2E assertion failed: ${message}`);
  }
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

  send(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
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
        `Browser evaluate exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`,
      );
    }
    return res.result?.value;
  }

  async dispatchKey(key, options = {}) {
    const KEY_META = {
      Tab: { code: 'Tab', keyCode: 9 },
      Enter: { code: 'Enter', keyCode: 13 },
      Escape: { code: 'Escape', keyCode: 27 },
      ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
      ArrowUp: { code: 'ArrowUp', keyCode: 38 },
      ArrowRight: { code: 'ArrowRight', keyCode: 39 },
      ArrowDown: { code: 'ArrowDown', keyCode: 40 },
      Home: { code: 'Home', keyCode: 36 },
      End: { code: 'End', keyCode: 35 },
    };
    const meta = KEY_META[key];
    if (!meta) throw new Error(`Unsupported dispatchKey: ${key}`);
    const modifiers = options.shift ? 8 : 0;
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key,
      code: meta.code,
      windowsVirtualKeyCode: meta.keyCode,
      nativeVirtualKeyCode: meta.keyCode,
      modifiers,
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code: meta.code,
      windowsVirtualKeyCode: meta.keyCode,
      nativeVirtualKeyCode: meta.keyCode,
      modifiers,
    });
    await new Promise((r) => setTimeout(r, 80));
  }

  async navigateAndWait(url) {
    const done = new Promise((resolve) => this.on('Page.loadEventFired', () => resolve()));
    await this.send('Page.navigate', { url });
    await done;
    await new Promise((r) => setTimeout(r, 200));
  }

  async close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

async function run() {
  const cliArgs = parseArgs(process.argv.slice(2));
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dss-consumer-e2e-'));
  const appDir = path.join(tempRoot, 'consumer-app');
  const dsDir = path.join(appDir, 'design-system');
  const distDir = path.join(appDir, 'dist');
  const chromeProfile = path.join(tempRoot, 'chrome-profile');

  const assertions = [];
  const consoleErrors = [];
  const pageExceptions = [];

  let httpServer = null;
  let chrome = null;
  let cdp = null;

  const record = (area, name, detail) => {
    assertions.push({ area, name, detail, passed: true });
    console.log(`  [PASS] (${area}) ${name}: ${detail}`);
  };

  try {
    console.log('[consumer-e2e] Generating fresh package-mode Design System bundle...');
    const brief = {
      projectId: 'fintech-consumer-e2e',
      prompt: '한국 핀테크 송금 및 자산관리 디자인 시스템 (패키지 배포)',
      domain: 'fintech',
      locale: 'ko-KR',
      typeAxes: {
        purpose: 'service-dedicated',
        styleMode: 'styled',
        distribution: 'package',
        expression: 'web-css',
        platforms: ['web-desktop', 'web-mobile'],
      },
    };
    const generated = generateDesignSystemBundle(
      { brief, version: '1.0.0', scale: 'standard' },
      dsDir,
    );
    assert(existsSync(path.join(dsDir, 'package.json')), 'Expected generated package.json');
    assert(existsSync(path.join(dsDir, 'components', 'Button.tsx')), 'Expected Button.tsx');
    assert(existsSync(path.join(dsDir, 'components', 'Dialog.tsx')), 'Expected Dialog.tsx');
    assert(existsSync(path.join(dsDir, 'components', 'Select.tsx')), 'Expected Select.tsx');
    assert(existsSync(path.join(dsDir, 'components', 'Tabs.tsx')), 'Expected Tabs.tsx');
    record(
      'generate',
      'Package bundle created',
      `${generated.spec.name} (${generated.writtenFiles.length} files)`,
    );

    // Create isolated React TypeScript consumer app
    mkdirSync(path.join(appDir, 'src'), { recursive: true });
    mkdirSync(distDir, { recursive: true });
    mkdirSync(chromeProfile, { recursive: true });

    writeFileSync(
      path.join(appDir, 'package.json'),
      `${JSON.stringify(
        {
          name: 'dss-consumer-e2e-app',
          private: true,
          type: 'module',
          dependencies: {
            react: '^18.3.1',
            'react-dom': '^18.3.1',
          },
          devDependencies: {
            '@types/react': '^18.3.12',
            '@types/react-dom': '^18.3.1',
          },
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    writeFileSync(
      path.join(appDir, 'tsconfig.json'),
      `${JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2022',
            module: 'ESNext',
            moduleResolution: 'Bundler',
            lib: ['ES2022', 'DOM', 'DOM.Iterable'],
            jsx: 'react-jsx',
            strict: true,
            noUncheckedIndexedAccess: true,
            skipLibCheck: true,
            noEmit: true,
          },
          include: [
            'src/**/*.ts',
            'src/**/*.tsx',
            'design-system/components/**/*.ts',
            'design-system/components/**/*.tsx',
          ],
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    writeFileSync(
      path.join(appDir, 'src', 'App.tsx'),
      `import * as React from 'react';
import { useState } from 'react';
import '../design-system/tokens/tokens.css';
import { Button, Dialog, Select, Tabs } from '../design-system/components/index.js';

export function App(): React.ReactElement {
  const [selectedBank, setSelectedBank] = useState<string>('kbank');
  const [activeTab, setActiveTab] = useState<string>('overview');

  return (
    <main style={{ padding: '24px', maxWidth: '760px', margin: '0 auto', fontFamily: 'var(--dss-font-body, system-ui, sans-serif)' }}>
      <h1>Consumer App E2E</h1>

      <section aria-label="Buttons" style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
        <Button id="btn-primary" variant="primary">송금하기</Button>
        <Button id="btn-secondary" variant="secondary">내역 보기</Button>
        <Button id="btn-ghost" variant="ghost">취소</Button>
        <Button id="btn-outline" variant="outline">상세</Button>
        <Button id="btn-destructive" variant="destructive">해지</Button>
        <Button id="btn-loading" variant="primary" loading>보내기</Button>
      </section>

      <section aria-label="Dialog Test" style={{ marginBottom: '20px' }}>
        <Dialog
          title="송금 확인"
          description="받는 계좌와 금액을 확인해 주세요."
          trigger={<Button id="dialog-trigger" variant="primary">확인 모달 열기</Button>}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <input id="dialog-input" type="text" defaultValue="100,000원" aria-label="송금 금액" />
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <Button id="dialog-confirm" variant="primary">최종 확인</Button>
            </div>
          </div>
        </Dialog>
      </section>

      <section aria-label="Select Test" style={{ marginBottom: '20px', maxWidth: '320px' }}>
        <Select
          label="출금 은행"
          value={selectedBank}
          onValueChange={setSelectedBank}
          options={[
            { value: 'kbank', label: '케이뱅크' },
            { value: 'shinhan', label: '신한은행' },
            { value: 'woori', label: '우리은행' },
          ]}
        />
        <output id="selected-bank-out">{selectedBank}</output>
      </section>

      <section aria-label="Tabs Test">
        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          items={[
            { id: 'overview', label: '개요', content: <p id="panel-overview">총 자산 요약 화면</p> },
            { id: 'transfers', label: '이체', content: <p id="panel-transfers">최근 이체 내역 화면</p> },
            { id: 'security', label: '보안', content: <p id="panel-security">인증 및 한도 설정 화면</p> },
          ]}
        />
      </section>
    </main>
  );
}
`,
      'utf8',
    );

    writeFileSync(
      path.join(appDir, 'src', 'main.tsx'),
      `import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<App />);
}
`,
      'utf8',
    );

    console.log('[consumer-e2e] Installing React dependencies in isolated temp consumer app...');
    const installRes = spawnSync(
      'npm',
      ['install', '--no-audit', '--no-fund', '--prefer-offline'],
      { cwd: appDir, encoding: 'utf8', timeout: 120_000 },
    );
    if (installRes.status !== 0) {
      throw new Error(
        `npm install in temp consumer app failed:\n${installRes.stderr || installRes.stdout}`,
      );
    }
    record(
      'install',
      'Isolated temp React install',
      'Installed react, react-dom, @types/react, @types/react-dom in /tmp only',
    );

    // Run strict TypeScript check
    const tscBin = path.join(rootDir, 'node_modules', '.bin', 'tsc');
    const tscRes = spawnSync(tscBin, ['-p', path.join(appDir, 'tsconfig.json'), '--noEmit'], {
      cwd: appDir,
      encoding: 'utf8',
      timeout: 60_000,
    });
    if (tscRes.status !== 0) {
      throw new Error(`Consumer strict tsc --noEmit FAILED:\n${tscRes.stdout}\n${tscRes.stderr}`);
    }
    record(
      'typecheck',
      'Strict consumer tsc --noEmit',
      '0 TypeScript errors across generated Design System + consumer App.tsx',
    );

    // Bundle with esbuild for browser
    const esbuild = await loadEsbuild();
    await esbuild.build({
      absWorkingDir: appDir,
      entryPoints: ['src/main.tsx'],
      bundle: true,
      platform: 'browser',
      format: 'esm',
      target: 'es2022',
      jsx: 'automatic',
      outfile: path.join(distDir, 'bundle.js'),
      nodePaths: [path.join(appDir, 'node_modules')],
      logLevel: 'silent',
    });

    writeFileSync(
      path.join(distDir, 'index.html'),
      `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <title>DSS Consumer Keyboard E2E</title>
  <link rel="stylesheet" href="/bundle.css" />
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/bundle.js"></script>
</body>
</html>`,
      'utf8',
    );
    record(
      'bundle',
      'esbuild browser bundle',
      'Bundled consumer React app + generated components & tokens.css',
    );

    // Serve dist via local HTTP
    httpServer = createServer((req, res) => {
      const p = new URL(req.url || '/', 'http://127.0.0.1').pathname;
      const file = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
      const full = path.join(distDir, file);
      if (!existsSync(full)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(full);
      const type =
        ext === '.html'
          ? 'text/html; charset=utf-8'
          : ext === '.css'
            ? 'text/css; charset=utf-8'
            : 'application/javascript; charset=utf-8';
      res.writeHead(200, { 'Content-Type': type });
      res.end(readFileSync(full));
    });
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const port = httpServer.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Launch real Headless Chrome & test keyboard E2E
    chrome = await launchChrome(chromeProfile);
    cdp = new CdpClient(chrome.wsUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        consoleErrors.push(
          (params.args || []).map((a) => a.value ?? a.description ?? '').join(' '),
        );
      }
    });
    cdp.on('Runtime.exceptionThrown', (params) => {
      pageExceptions.push(
        params.exceptionDetails?.exception?.description ||
          params.exceptionDetails?.text ||
          'Exception',
      );
    });

    await cdp.navigateAndWait(baseUrl);
    const mounted = await cdp.evaluate(`Boolean(document.getElementById('btn-primary'))`);
    assert(mounted, 'Consumer React app failed to mount in Chrome');

    // 1. Button variants & localized loading label
    const btnCheck = await cdp.evaluate(`(() => {
      const ids = ['btn-primary', 'btn-secondary', 'btn-ghost', 'btn-outline', 'btn-destructive'];
      const styles = ids.map((id) => {
        const el = document.getElementById(id);
        const cs = getComputedStyle(el);
        return { id, bg: cs.backgroundColor, color: cs.color, border: cs.borderColor };
      });
      const loadingEl = document.getElementById('btn-loading');
      return {
        styles,
        loadingText: loadingEl.textContent.trim(),
        loadingBusy: loadingEl.getAttribute('aria-busy'),
        loadingDisabled: loadingEl.disabled,
      };
    })()`);
    const uniqueStyleSigs = new Set(btnCheck.styles.map((s) => `${s.bg}|${s.color}|${s.border}`));
    assert(
      uniqueStyleSigs.size >= 3,
      `Expected distinct variant button styles, got ${JSON.stringify(btnCheck.styles)}`,
    );
    assert(
      btnCheck.loadingBusy === 'true' && btnCheck.loadingDisabled === true,
      'Expected loading button aria-busy=true & disabled',
    );
    assert(
      btnCheck.loadingText.includes('로딩 중'),
      `Expected localized Korean loading label, got "${btnCheck.loadingText}"`,
    );
    record(
      'Button',
      'Distinct variant styles & localized loading',
      `${uniqueStyleSigs.size} distinct visual styles; loading="${btnCheck.loadingText}"`,
    );

    // 2. Dialog keyboard E2E (ARIA + focus trap Tab / Shift+Tab + Escape close & focus restore)
    await cdp.evaluate(`(() => {
      const trig = document.getElementById('dialog-trigger');
      trig.focus();
      trig.click();
    })()`);
    await new Promise((r) => setTimeout(r, 120));

    const dialogOpenState = await cdp.evaluate(`(() => {
      const dlg = document.querySelector('[role="dialog"]');
      if (!dlg) return null;
      const labelledBy = dlg.getAttribute('aria-labelledby');
      const titleEl = labelledBy ? document.getElementById(labelledBy) : null;
      return {
        ariaModal: dlg.getAttribute('aria-modal'),
        labelledBy,
        titleText: titleEl ? titleEl.textContent.trim() : '',
        focusInside: dlg.contains(document.activeElement),
        activeTag: document.activeElement?.tagName,
      };
    })()`);
    assert(
      dialogOpenState && dialogOpenState.ariaModal === 'true',
      'Expected role=dialog with aria-modal=true',
    );
    assert(
      dialogOpenState.titleText === '송금 확인',
      `Expected aria-labelledby title "송금 확인", got "${dialogOpenState?.titleText}"`,
    );
    assert(dialogOpenState.focusInside === true, 'Expected initial focus inside Dialog');

    // Cycle Tab forward through all focusables and ensure focus remains trapped inside dialog
    const tabTrace = [];
    for (let i = 0; i < 5; i += 1) {
      await cdp.dispatchKey('Tab');
      const state = await cdp.evaluate(`(() => {
        const dlg = document.querySelector('[role="dialog"]');
        return { inside: Boolean(dlg && dlg.contains(document.activeElement)), id: document.activeElement?.id || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName };
      })()`);
      assert(state.inside, `Focus escaped Dialog on forward Tab #${i + 1}: ${state.id}`);
      tabTrace.push(state.id);
    }
    // Cycle Shift+Tab backward and ensure focus remains trapped inside dialog
    for (let i = 0; i < 4; i += 1) {
      await cdp.dispatchKey('Tab', { shift: true });
      const state = await cdp.evaluate(`(() => {
        const dlg = document.querySelector('[role="dialog"]');
        return { inside: Boolean(dlg && dlg.contains(document.activeElement)), id: document.activeElement?.id || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName };
      })()`);
      assert(state.inside, `Focus escaped Dialog on Shift+Tab #${i + 1}: ${state.id}`);
    }

    // Dispatch Escape -> dialog closes & focus restores to trigger button
    await cdp.dispatchKey('Escape');
    const afterEsc = await cdp.evaluate(`(() => ({
      dialogPresent: Boolean(document.querySelector('[role="dialog"]')),
      activeId: document.activeElement?.id || '',
    }))()`);
    assert(afterEsc.dialogPresent === false, 'Expected Dialog to close on Escape');
    assert(
      afterEsc.activeId === 'dialog-trigger',
      `Expected focus restored to dialog-trigger, got "${afterEsc.activeId}"`,
    );
    record(
      'Dialog',
      'ARIA, Tab/Shift+Tab focus trap, Escape close & focus restore',
      `Forward Tab trace=[${tabTrace.join(' -> ')}], focus restored to #dialog-trigger`,
    );

    // 3. Select keyboard E2E (Enter/ArrowDown open, ArrowDown+Enter select, Escape close)
    await cdp.evaluate(`document.querySelector('button[role="combobox"]').focus()`);
    await cdp.dispatchKey('Enter');
    const selOpened = await cdp.evaluate(`(() => {
      const btn = document.querySelector('button[role="combobox"]');
      const lb = document.querySelector('[role="listbox"]');
      return { expanded: btn.getAttribute('aria-expanded'), listboxOpen: Boolean(lb) };
    })()`);
    assert(
      selOpened.expanded === 'true' && selOpened.listboxOpen,
      'Expected Select combobox to open listbox on Enter',
    );

    await cdp.dispatchKey('ArrowDown');
    await cdp.dispatchKey('Enter');
    const selChosen = await cdp.evaluate(`(() => {
      const btn = document.querySelector('button[role="combobox"]');
      return {
        expanded: btn.getAttribute('aria-expanded'),
        buttonText: btn.textContent.trim(),
        outputVal: document.getElementById('selected-bank-out').textContent.trim(),
      };
    })()`);
    assert(
      selChosen.expanded === 'false',
      'Expected Select listbox to close after Enter selection',
    );
    assert(
      selChosen.outputVal === 'shinhan',
      `Expected selected option "shinhan", got "${selChosen.outputVal}"`,
    );

    // Re-open with ArrowDown and close with Escape
    await cdp.dispatchKey('ArrowDown');
    const selReopened = await cdp.evaluate(
      `document.querySelector('button[role="combobox"]').getAttribute('aria-expanded')`,
    );
    assert(selReopened === 'true', 'Expected Select to re-open on ArrowDown');
    await cdp.dispatchKey('Escape');
    const selClosedEsc = await cdp.evaluate(
      `document.querySelector('button[role="combobox"]').getAttribute('aria-expanded')`,
    );
    assert(selClosedEsc === 'false', 'Expected Select to close on Escape');
    record(
      'Select',
      'Enter/ArrowDown open, ArrowDown+Enter select & Escape close',
      `Selected "${selChosen.outputVal}" (${selChosen.buttonText}), closed cleanly on Escape`,
    );

    // 4. Tabs keyboard E2E (ArrowRight, End, ArrowLeft, Home)
    await cdp.evaluate(`document.querySelector('[role="tab"][aria-selected="true"]').focus()`);
    await cdp.dispatchKey('ArrowRight');
    const tabRight = await cdp.evaluate(`(() => ({
      selectedText: document.querySelector('[role="tab"][aria-selected="true"]').textContent.trim(),
      panelText: document.querySelector('[role="tabpanel"]:not([hidden])').textContent.trim(),
    }))()`);
    assert(
      tabRight.selectedText === '이체' && tabRight.panelText.includes('최근 이체'),
      `Expected ArrowRight -> 이체, got ${JSON.stringify(tabRight)}`,
    );

    await cdp.dispatchKey('End');
    const tabEnd = await cdp.evaluate(`(() => ({
      selectedText: document.querySelector('[role="tab"][aria-selected="true"]').textContent.trim(),
      panelText: document.querySelector('[role="tabpanel"]:not([hidden])').textContent.trim(),
    }))()`);
    assert(
      tabEnd.selectedText === '보안' && tabEnd.panelText.includes('인증'),
      `Expected End -> 보안, got ${JSON.stringify(tabEnd)}`,
    );

    await cdp.dispatchKey('ArrowLeft');
    const tabLeft = await cdp.evaluate(
      `document.querySelector('[role="tab"][aria-selected="true"]').textContent.trim()`,
    );
    assert(tabLeft === '이체', `Expected ArrowLeft -> 이체, got "${tabLeft}"`);

    await cdp.dispatchKey('Home');
    const tabHome = await cdp.evaluate(`(() => ({
      selectedText: document.querySelector('[role="tab"][aria-selected="true"]').textContent.trim(),
      panelText: document.querySelector('[role="tabpanel"]:not([hidden])').textContent.trim(),
    }))()`);
    assert(
      tabHome.selectedText === '개요' && tabHome.panelText.includes('총 자산'),
      `Expected Home -> 개요, got ${JSON.stringify(tabHome)}`,
    );
    record(
      'Tabs',
      'ArrowRight / End / ArrowLeft / Home keyboard navigation',
      '개요 -> 이체 -> 보안 -> 이체 -> 개요 with synced aria-selected & visible tabpanel',
    );

    assert(
      consoleErrors.length === 0,
      `Expected 0 console errors, got ${JSON.stringify(consoleErrors)}`,
    );
    assert(
      pageExceptions.length === 0,
      `Expected 0 page exceptions, got ${JSON.stringify(pageExceptions)}`,
    );
    record(
      'runtime-health',
      'Zero consumer browser errors',
      '0 console errors, 0 uncaught page exceptions',
    );

    // 5. Real Consumer npm Package Verification: distribution: 'package' -> tsc -p tsconfig.build.json -> npm pack --dry-run --json -> fail-closed publish gate
    // Placed inside appDir so real tsc resolves the isolated temp consumer app's @types/react without mutating the workspace!
    const npmPkgDir = path.join(appDir, 'consumer-npm-pkg');
    generateDesignSystemBundle(
      {
        brief: {
          projectId: 'consumer-npm-fintech',
          name: 'K-Ledger Consumer UI',
          prompt: '한국 핀테크 자산관리 컴포넌트 패키지 디자인 시스템',
          domain: 'fintech',
          locale: 'ko-KR',
          targetAudience: 'fintech product engineers',
          platforms: ['web'],
          accessibilityTarget: 'WCAG-AA',
          constraints: [],
        },
        version: '1.0.0',
        scale: 'starter',
        distribution: 'package',
      },
      npmPkgDir,
    );

    const preparedPkg = prepareNpmPackage(npmPkgDir, {
      packageName: '@dss-e2e/k-ledger-ui',
      version: '1.0.0',
    });
    assert(
      preparedPkg.privateLocked === true,
      'Expected package.json private: true fail-safe lock',
    );
    assert(
      preparedPkg.compiled === true &&
        (preparedPkg.compilerUsed === 'typescript-api' ||
          preparedPkg.compilerUsed === 'esbuild-fallback'),
      `Expected real compiler execution (H3), got compiled=${preparedPkg.compiled}, compilerUsed=${preparedPkg.compilerUsed}`,
    );
    const pkgJson = JSON.parse(readFileSync(path.join(npmPkgDir, 'package.json'), 'utf8'));
    assert(
      pkgJson.private === true,
      'Expected package.json on disk to have private: true by default',
    );

    // Run real tsc -p tsconfig.build.json
    const pkgTscBin = path.join(
      rootDir,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'tsc.cmd' : 'tsc',
    );
    const tscRun = spawnSync(pkgTscBin, ['-p', 'tsconfig.build.json'], {
      cwd: npmPkgDir,
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert(
      tscRun.status === 0,
      `Real tsc -p tsconfig.build.json failed (exit ${tscRun.status}):\n${tscRun.stdout}\n${tscRun.stderr}`,
    );
    assert(existsSync(path.join(npmPkgDir, 'dist', 'index.js')), 'Missing compiled dist/index.js');
    assert(
      existsSync(path.join(npmPkgDir, 'dist', 'index.d.ts')),
      'Missing compiled dist/index.d.ts',
    );
    assert(
      existsSync(path.join(npmPkgDir, 'dist', 'Button.d.ts')),
      'Missing compiled dist/Button.d.ts',
    );
    record(
      'npm-package-tsc',
      'Real tsc -p tsconfig.build.json build',
      'Compiled dist/index.js, dist/index.d.ts, and component .d.ts with 0 TypeScript errors',
    );

    // Run real npm pack --dry-run --json
    const packRun = spawnSync('npm', ['pack', '--dry-run', '--json'], {
      cwd: npmPkgDir,
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert(
      packRun.status === 0,
      `Real npm pack --dry-run --json failed (exit ${packRun.status}):\n${packRun.stdout}\n${packRun.stderr}`,
    );
    const packEntriesRaw = JSON.parse(packRun.stdout.trim());
    const packEntry = Array.isArray(packEntriesRaw) ? packEntriesRaw[0] : packEntriesRaw;
    const packedFiles = (packEntry?.files ?? []).map((f) => String(f.path));
    assert(
      packedFiles.length >= 6,
      `Expected >= 6 packed tarball files, got ${packedFiles.length}`,
    );
    const ALLOWED_TARBALL_PREFIXES = [
      'dist/',
      'tokens/',
      'DESIGN.md',
      'README.md',
      'LICENSE',
      'package.json',
    ];
    for (const fileRel of packedFiles) {
      const allowed = ALLOWED_TARBALL_PREFIXES.some((p) => fileRel === p || fileRel.startsWith(p));
      assert(allowed, `Unexpected non-whitelisted file in npm pack tarball: "${fileRel}"`);
      const content = readFileSync(path.join(npmPkgDir, fileRel), 'utf8');
      assert(
        !/\/Users\/|\/home\/|[A-Za-z]:\\Users\\/.test(content),
        `Machine path leaked in packed file "${fileRel}"`,
      );
      assert(
        !/npm_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,}/.test(content),
        `Secret leaked in packed file "${fileRel}"`,
      );
    }
    const plan = planNpmPublish(npmPkgDir, { packageName: '@dss-e2e/k-ledger-ui' });
    assert(
      plan.dryRun === true && plan.published === false,
      'Expected planNpmPublish dryRun=true, published=false',
    );
    record(
      'npm-pack-dry-run',
      'Real npm pack --dry-run --json whitelist & leak scan',
      `${packedFiles.length} whitelisted files (dist/, tokens/, DESIGN.md, README.md, LICENSE, package.json), 0 leaked paths/secrets`,
    );

    // Fail-closed opt-in publish gate verification (NEVER runs real npm publish!)
    const blockedNoApproval = executeNpmPublish(npmPkgDir, {
      dryRun: false,
      userExplicitlyApproved: false,
      approvedBy: 'claude-agent',
    });
    assert(
      blockedNoApproval.published === false &&
        blockedNoApproval.exitCode !== 0 &&
        blockedNoApproval.blockers.length >= 2,
      `Expected executeNpmPublish to fail closed without human opt-in, got ${JSON.stringify(blockedNoApproval)}`,
    );
    // M8: Verify executeNpmPublish finally restores private: true lock after mock publish (both success & failure, NEVER real npm publish!)
    const mockSuccessRes = executeNpmPublish(npmPkgDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'release-operator',
      confirmationToken: 'mock-confirm-token-01',
      expectedConfirmationToken: 'mock-confirm-token-01',
      commandRunner: (_cmd, _args, cwd) => {
        const duringPkg = JSON.parse(readFileSync(path.join(cwd, 'package.json'), 'utf8'));
        assert(
          duringPkg.private === false,
          'Expected package.json private: false temporarily during mock publish',
        );
        return { exitCode: 0, stdout: '+ @dss-e2e/k-ledger-ui@1.0.0 (mock)', stderr: '' };
      },
    });
    assert(
      mockSuccessRes.published === true && mockSuccessRes.exitCode === 0,
      'Expected mock executeNpmPublish to succeed',
    );
    const pkgAfterMockSuccess = JSON.parse(
      readFileSync(path.join(npmPkgDir, 'package.json'), 'utf8'),
    );
    assert(
      pkgAfterMockSuccess.private === true,
      'M8: Expected finally to restore private: true after mock publish success',
    );

    const mockFailRes = executeNpmPublish(npmPkgDir, {
      dryRun: false,
      userExplicitlyApproved: true,
      approvedBy: 'release-operator',
      confirmationToken: 'mock-confirm-token-02',
      expectedConfirmationToken: 'mock-confirm-token-02',
      commandRunner: () => ({ exitCode: 1, stdout: '', stderr: 'mock registry error' }),
    });
    assert(
      mockFailRes.published === false && mockFailRes.exitCode === 1,
      'Expected mock failing executeNpmPublish to return exitCode 1',
    );
    const pkgAfterMockFail = JSON.parse(readFileSync(path.join(npmPkgDir, 'package.json'), 'utf8'));
    assert(
      pkgAfterMockFail.private === true,
      'M8: Expected finally to restore private: true after mock publish failure',
    );
    record(
      'npm-publish-gate',
      'Fail-closed user-opt-in-only npm publish gate & M8 private lock restore',
      `Blocked unauthorized/automation publish with ${blockedNoApproval.blockers.length} blocker(s); mock publish restored private: true in finally (success & failure)`,
    );

    const report = {
      passed: true,
      totalAssertions: assertions.length,
      assertions,
      npmPackageVerification: {
        packageName: pkgJson.name,
        version: pkgJson.version,
        privateLocked: pkgAfterMockFail.private === true,
        compilerUsed: preparedPkg.compilerUsed,
        tscExitCode: tscRun.status,
        npmPackExitCode: packRun.status,
        tarballFileCount: packedFiles.length,
        tarballFiles: packedFiles,
        failClosedPublishBlocked: blockedNoApproval.published === false,
        privateLockRestoredAfterMockPublish:
          pkgAfterMockSuccess.private === true && pkgAfterMockFail.private === true,
      },
      consoleErrors,
      pageExceptions,
    };
    if (cliArgs.reportJson) {
      mkdirSync(path.dirname(cliArgs.reportJson), { recursive: true });
      writeFileSync(cliArgs.reportJson, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }

    console.log(
      `[consumer-e2e] ALL ${assertions.length} consumer build & real Chrome keyboard E2E checks PASSED!`,
    );
  } finally {
    if (cdp) await cdp.close().catch(() => {});
    if (chrome) await chrome.close().catch(() => {});
    if (httpServer) await new Promise((r) => httpServer.close(() => r()));
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('[consumer-e2e] FAILED:', err);
  process.exit(1);
});

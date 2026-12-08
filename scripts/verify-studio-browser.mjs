#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStudioServer } from '../packages/studio-app/dist/index.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const VISUAL_DIR = path.join(rootDir, 'docs', 'release', 'current', 'visual-evidence');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--report-json' && argv[i + 1]) {
      out.reportJson = path.resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--visual-dir' && argv[i + 1]) {
      out.visualDir = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return out;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Studio Chrome E2E assertion failed: ${message}`);
  }
}

async function launchChrome(userDataDir) {
  if (!existsSync(CHROME_PATH)) {
    throw new Error(`Google Chrome binary not found at ${CHROME_PATH}`);
  }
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
  const targetsRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!pageTarget) {
    throw new Error('Could not locate Chrome page target WebSocket URL.');
  }

  return {
    proc,
    wsUrl: pageTarget.webSocketDebuggerUrl,
    close: async () => {
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await new Promise((r) => setTimeout(r, 400));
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
        if (msg.error) {
          reject(new Error(`CDP error ${msg.error.code}: ${msg.error.message}`));
        } else {
          resolve(msg.result);
        }
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method) ?? [];
        for (const fn of handlers) fn(msg.params);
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

  async waitFor(expression, label, timeoutMs = 15_000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const val = await this.evaluate(expression);
      if (val) return val;
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error(`Timed out waiting for condition: ${label}`);
  }

  async navigateAndWait(url) {
    const loadPromise = new Promise((resolve) => {
      const handler = () => resolve();
      this.on('Page.loadEventFired', handler);
    });
    await this.send('Page.navigate', { url });
    await loadPromise;
    await new Promise((r) => setTimeout(r, 250));
  }

  async setViewport(width, height, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
    await new Promise((r) => setTimeout(r, 150));
  }

  async capturePng(outPath) {
    const res = await this.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, Buffer.from(res.data, 'base64'));
  }

  async close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

function getContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.js' || ext === '.mjs') return 'application/javascript; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.png') return 'image/png';
  return 'application/octet-stream';
}

async function startArtifactPreviewServer(directionsHtmlMap, bundleDir) {
  const server = createServer((req, res) => {
    const urlPath = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    if (directionsHtmlMap.has(urlPath)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(directionsHtmlMap.get(urlPath));
      return;
    }
    if (bundleDir) {
      const cleanRel = urlPath.replace(/^\/+/, '');
      const abs = path.resolve(bundleDir, cleanRel);
      if (abs.startsWith(path.resolve(bundleDir)) && existsSync(abs)) {
        res.writeHead(200, { 'Content-Type': getContentType(abs) });
        res.end(readFileSync(abs));
        return;
      }
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

async function run() {
  const cliArgs = parseArgs(process.argv.slice(2));
  const visualDir = cliArgs.visualDir ?? VISUAL_DIR;
  mkdirSync(visualDir, { recursive: true });

  const tempBase = mkdtempSync(path.join(os.tmpdir(), 'dss-chrome-e2e-'));
  const projectDir = path.join(tempBase, 'project');
  const chromeProfileDir = path.join(tempBase, 'chrome-profile');
  mkdirSync(projectDir, { recursive: true });
  mkdirSync(chromeProfileDir, { recursive: true });

  const assertions = [];
  const screenshots = [];
  const consoleErrors = [];
  const pageExceptions = [];

  let studio = null;
  let chrome = null;
  let cdp = null;
  let previewServer = null;

  const recordAssertion = (tab, name, detail) => {
    assertions.push({ tab, name, detail, passed: true });
    console.log(`  [PASS] (${tab}) ${name}: ${detail}`);
  };

  const captureStudioPair = async (tabSlug) => {
    const desktopFile = `studio-${tabSlug}-desktop.png`;
    const mobileFile = `studio-${tabSlug}-mobile.png`;
    await cdp.setViewport(1440, 900, false);
    await cdp.capturePng(path.join(visualDir, desktopFile));
    screenshots.push({ name: desktopFile, viewport: '1440x900', category: 'studio' });

    await cdp.setViewport(390, 844, true);
    // Compare with 390, not innerWidth: mobile emulation widens innerWidth to fit overflowing content.
    const mobileWidth = await cdp.evaluate('document.documentElement.scrollWidth');
    if (mobileWidth > 390) {
      throw new Error(`Studio ${tabSlug} tab is ${mobileWidth}px wide in a 390px mobile viewport.`);
    }
    await cdp.capturePng(path.join(visualDir, mobileFile));
    screenshots.push({ name: mobileFile, viewport: '390x844', category: 'studio' });

    await cdp.setViewport(1440, 900, false);
  };

  try {
    console.log('[studio-e2e] Starting real Studio server & Headless Google Chrome...');
    studio = await startStudioServer({
      host: '127.0.0.1',
      port: 0,
      workspaceRoot: rootDir,
      projectDir,
      knowledgeDir: path.join(rootDir, 'knowledge', 'v1.0.0'),
    });

    chrome = await launchChrome(chromeProfileDir);
    cdp = new CdpClient(chrome.wsUrl);
    await cdp.connect();

    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.setViewport(1440, 900, false);

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
    });
    cdp.on('Runtime.exceptionThrown', (params) => {
      pageExceptions.push(
        params.exceptionDetails?.exception?.description ||
          params.exceptionDetails?.text ||
          'Unknown page exception',
      );
    });

    await cdp.navigateAndWait(studio.url);
    await cdp.waitFor(
      `document.querySelector('[data-studio-workbench="true"]') && document.getElementById('header-system-name')?.textContent !== 'Loading…'`,
      'Studio bootstrap loaded',
    );
    // M12 security invariant: out-of-band operatorSecret MUST NOT appear in GET / HTML or /api/state
    assert(
      typeof studio.operatorSecret === 'string' && studio.operatorSecret.length >= 24,
      'Expected out-of-band studio.operatorSecret on StudioServerHandle',
    );
    const htmlLeaksSecret = await cdp.evaluate(
      `document.documentElement.outerHTML.includes(${JSON.stringify(studio.operatorSecret)})`,
    );
    assert(htmlLeaksSecret === false, 'Studio HTML MUST NOT embed out-of-band operatorSecret');
    const apiStateLeaksSecret = await cdp.evaluate(`(async () => {
      const txt = await (await fetch('/api/state', { credentials: 'same-origin' })).text();
      return txt.includes(${JSON.stringify(studio.operatorSecret)});
    })()`);
    assert(
      apiStateLeaksSecret === false,
      'GET /api/state MUST NOT expose out-of-band operatorSecret',
    );

    // Simulate human operator entering out-of-band operatorSecret + explicit human operator name (M13 L7)
    await cdp.evaluate(`(() => {
      const nameEl = document.querySelector('[data-testid="input-operator-name"]');
      if (!nameEl) throw new Error('Missing input-operator-name');
      nameEl.value = 'Alice Kim';
      nameEl.dispatchEvent(new Event('input', { bubbles: true }));
      const opEl = document.querySelector('[data-testid="input-operator-secret"]');
      if (!opEl) throw new Error('Missing input-operator-secret');
      opEl.value = ${JSON.stringify(studio.operatorSecret)};
      opEl.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    recordAssertion(
      'bootstrap',
      'Initial render',
      `Loaded ${studio.url} with active SSOT and verified out-of-band operatorSecret isolation`,
    );

    // =========================================================================
    // TAB 1: Generate & Remix
    // =========================================================================
    await cdp.evaluate(`(() => {
      const promptEl = document.querySelector('[data-testid="input-prompt"]');
      promptEl.value = '일본 20대 여성 대상 뷰티 커머스 디자인 시스템';
      promptEl.dispatchEvent(new Event('input', { bubbles: true }));
      const localeEl = document.querySelector('[data-testid="select-locale"]');
      localeEl.value = 'ja-JP';
      localeEl.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-testid="btn-generate-directions"]').click();
    })()`);

    const directionCount = await cdp.waitFor(
      `document.querySelectorAll('#directions-grid .direction-card').length === 3 ? 3 : 0`,
      '3 generated direction cards',
    );
    assert(directionCount === 3, 'Expected 3 rendered direction previews');
    recordAssertion(
      'tab-generate',
      '3-Direction generation',
      'Rendered 3 direction cards for ja-JP beauty commerce',
    );

    // Click Remix
    await cdp.evaluate(`document.querySelector('[data-testid="btn-remix"]').click()`);
    const remixConcept = await cdp.waitFor(
      `(() => {
        const el = document.getElementById('remix-result');
        return el && !el.hidden && el.textContent.includes('Remixed Candidate') ? el.textContent.trim().slice(0, 80) : '';
      })()`,
      'Remix result rendered',
    );
    recordAssertion('tab-generate', 'Partial direction remix', remixConcept);

    // Emotional Feedback
    await cdp.evaluate(`(() => {
      const fb = document.querySelector('[data-testid="input-feedback"]');
      fb.value = '고급스럽지만 올드하지 않게, 좀 더 쫀득한 인터랙션';
      fb.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-testid="btn-apply-feedback"]').click();
    })()`);
    const deltaRowCount = await cdp.waitFor(
      `(() => {
        const el = document.getElementById('feedback-result');
        if (!el || el.hidden) return 0;
        return el.querySelectorAll('tbody tr').length;
      })()`,
      'Emotional feedback delta table',
    );
    assert(deltaRowCount >= 1, 'Expected emotional feedback variable delta rows');
    recordAssertion(
      'tab-generate',
      'Emotional feedback interpreter',
      `Rendered ${deltaRowCount} variable delta row(s)`,
    );

    // Generate Full System
    await cdp.evaluate(`document.querySelector('[data-testid="btn-generate-system"]').click()`);
    const bundleBanner = await cdp.waitFor(
      `(() => {
        const el = document.getElementById('generated-bundle-banner');
        return el && !el.hidden && el.textContent.includes('files written') ? el.textContent.trim() : '';
      })()`,
      'Full system artifact summary banner',
    );
    recordAssertion('tab-generate', 'Full system generation', bundleBanner);

    await captureStudioPair('generate');

    // Fetch state snapshot to capture generated Directions A/B/C & bundle path later
    const stateRes = await fetch(`${studio.url}/api/state`);
    const stateAfterGen = await stateRes.json();
    const generatedDirections = stateAfterGen.directions ?? [];
    const generatedBundleDir = stateAfterGen.lastGeneratedBundle?.outputDir ?? null;
    assert(generatedDirections.length === 3, 'Expected 3 direction candidates in /api/state');
    assert(Boolean(generatedBundleDir), 'Expected generated bundle outputDir in /api/state');

    // =========================================================================
    // TAB 2: Foundations & Motion (Direct edit -> Reload -> Persist -> Undo)
    // =========================================================================
    await cdp.evaluate(`document.querySelector('[data-testid="tab-foundations"]').click()`);
    const priorValues = await cdp.evaluate(`(() => ({
      primary: document.querySelector('[data-testid="input-primary-color"]').value.toLowerCase(),
      radius: document.querySelector('[data-testid="input-radius"]').value,
    }))()`);

    await cdp.evaluate(`(() => {
      const c = document.querySelector('[data-testid="input-primary-color"]');
      c.value = '#0f766e';
      c.dispatchEvent(new Event('input', { bubbles: true }));
      const r = document.querySelector('[data-testid="input-radius"]');
      r.value = '14';
      r.dispatchEvent(new Event('input', { bubbles: true }));
      const rm = document.querySelector('[data-testid="toggle-reduced-motion"]');
      if (!rm.checked) {
        rm.checked = true;
        rm.dispatchEvent(new Event('change', { bubbles: true }));
      }
      document.querySelector('[data-testid="btn-save-token-edit"]').click();
    })()`);

    await cdp.waitFor(
      `document.getElementById('input-primary-color-hex')?.textContent?.toLowerCase() === '#0f766e' && document.getElementById('input-radius-val')?.textContent === '14px' && !document.getElementById('btn-header-undo').disabled`,
      'Saved token edit reflected in UI',
    );
    await captureStudioPair('foundations');
    const compare = await cdp.evaluate(`(() => {
      document.querySelector('[data-bottom-tab="compare"]').click();
      const el = document.getElementById('bottom-drawer-content');
      const after = [...el.querySelectorAll('code')].at(-1);
      after?.scrollIntoView({ block: 'nearest' });
      const box = el.getBoundingClientRect();
      const last = after?.getBoundingClientRect();
      const result = { text: el.textContent, visible: Boolean(last) && last.right <= box.right + 1 && last.bottom <= box.bottom + 1 && box.bottom <= innerHeight };
      document.querySelector('[data-bottom-tab="changes"]').click();
      return result;
    })()`);
    assert(
      compare.visible && compare.text.includes('→ After "#0f766e"'),
      `Compare drawer must show the saved color and reach the last After value, got: ${JSON.stringify(compare)}`,
    );
    recordAssertion(
      'tab-foundations',
      'Compare drawer shows Before and After values',
      compare.text.slice(0, 160),
    );

    // Reload browser page and verify persistence
    const reloadDone = new Promise((resolve) => cdp.on('Page.loadEventFired', () => resolve()));
    await cdp.send('Page.reload', { ignoreCache: true });
    await reloadDone;
    await cdp.waitFor(
      `document.getElementById('header-system-name')?.textContent !== 'Loading…'`,
      'Studio reloaded bootstrap',
    );
    const restoredForm = await cdp.evaluate(`(async () => {
      const { currentBrief } = await (await fetch('/api/state')).json();
      const value = (id) => document.getElementById(id).value;
      return {
        currentBrief,
        matches:
          Boolean(currentBrief) &&
          value('input-prompt') === currentBrief.prompt &&
          value('select-domain') === currentBrief.domain &&
          value('select-locale') === currentBrief.locale &&
          value('input-system-name') === (currentBrief.name ?? ''),
      };
    })()`);
    assert(
      restoredForm.matches,
      `Generate form must be restored after a reload, got: ${JSON.stringify(restoredForm)}`,
    );
    recordAssertion(
      'tab-generate',
      'Generate form restored after reload',
      JSON.stringify(restoredForm.currentBrief),
    );
    // Re-enter out-of-band operatorSecret + human operator name into the topbar inputs after Page.reload
    await cdp.evaluate(`(() => {
      const nameEl = document.querySelector('[data-testid="input-operator-name"]');
      if (!nameEl) throw new Error('Missing input-operator-name after reload');
      nameEl.value = 'Alice Kim';
      nameEl.dispatchEvent(new Event('input', { bubbles: true }));
      const opEl = document.querySelector('[data-testid="input-operator-secret"]');
      if (!opEl) throw new Error('Missing input-operator-secret after reload');
      if (opEl.value !== '') throw new Error('Expected operatorSecret input to clear across Page.reload');
      opEl.value = ${JSON.stringify(studio.operatorSecret)};
      opEl.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await cdp.evaluate(`document.querySelector('[data-testid="tab-foundations"]').click()`);
    const afterReload = await cdp.evaluate(`(() => ({
      primary: document.querySelector('[data-testid="input-primary-color"]').value.toLowerCase(),
      radius: document.querySelector('[data-testid="input-radius"]').value,
      reducedMotion: document.querySelector('[data-testid="toggle-reduced-motion"]').checked,
    }))()`);
    assert(
      afterReload.primary === '#0f766e',
      `Expected #0f766e after reload, got ${afterReload.primary}`,
    );
    assert(
      afterReload.radius === '14',
      `Expected radius 14 after reload, got ${afterReload.radius}`,
    );
    assert(afterReload.reducedMotion === true, 'Expected reduced-motion true after reload');
    recordAssertion(
      'tab-foundations',
      'Direct edit persistence across Page.reload',
      `Persisted ${afterReload.primary}, radius=${afterReload.radius}px, reducedMotion=true`,
    );

    // Undo rollback
    await cdp.evaluate(`document.querySelector('[data-testid="btn-undo-edit"]').click()`);
    await cdp.waitFor(
      `document.querySelector('[data-testid="input-primary-color"]').value.toLowerCase() === '${priorValues.primary}' && document.querySelector('[data-testid="input-radius"]').value === '${priorValues.radius}'`,
      'Undo restored prior token values',
    );
    recordAssertion(
      'tab-foundations',
      'Undo rollback',
      `Restored primary=${priorValues.primary}, radius=${priorValues.radius}px`,
    );

    // =========================================================================
    // TAB 3: Components & Diff
    // =========================================================================
    await cdp.evaluate(`document.querySelector('[data-testid="tab-components"]').click()`);
    const compInfo = await cdp.waitFor(
      `(() => {
        const items = document.querySelectorAll('#components-list .comp-list-item').length;
        const stage = document.querySelector('#component-live-preview .component-stage-canvas');
        const varSel = document.getElementById('comp-preview-variant');
        const stSel = document.getElementById('comp-preview-state');
        const diffBox = document.querySelector('#component-live-preview .comp-diff-box');
        return items > 0 && stage && varSel && stSel && diffBox
          ? { items, variantOptions: varSel.options.length, stateOptions: stSel.options.length, diffRows: diffBox.querySelectorAll('.history-row').length }
          : null;
      })()`,
      'Components preview & diff rendered',
    );
    // Change variant & state controls
    await cdp.evaluate(`(() => {
      const varSel = document.getElementById('comp-preview-variant');
      if (varSel && varSel.options.length > 1) {
        varSel.selectedIndex = 1;
        varSel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const stSel = document.getElementById('comp-preview-state');
      if (stSel && stSel.options.length > 1) {
        stSel.selectedIndex = 1;
        stSel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    await captureStudioPair('components');
    recordAssertion(
      'tab-components',
      'Component preview, variant/state controls & history diff',
      `${compInfo.items} components, ${compInfo.variantOptions} variant options, ${compInfo.stateOptions} states, ${compInfo.diffRows} history diff rows`,
    );

    // =========================================================================
    // TAB 4: Graph SSOT Explorer
    // =========================================================================
    await cdp.evaluate(`document.querySelector('[data-testid="tab-graph"]').click()`);
    await cdp.evaluate(`document.querySelector('[data-testid="filter-graph-verified"]').click()`);
    const verifiedRows = await cdp.evaluate(
      `document.querySelectorAll('#graph-node-list .graph-node-row').length`,
    );
    await cdp.evaluate(`document.querySelector('[data-testid="filter-graph-all"]').click()`);
    const allRows = await cdp.evaluate(
      `document.querySelectorAll('#graph-node-list .graph-node-row').length`,
    );
    assert(allRows > 0, 'Expected graph nodes rendered');

    await cdp.evaluate(`(() => {
      const q = document.querySelector('[data-testid="input-graph-query"]');
      q.value = '지난 버전 이후 무엇이 바뀌었어?';
      q.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-testid="btn-graph-query"]').click();
    })()`);
    const nlSummary = await cdp.waitFor(
      `(() => {
        const el = document.getElementById('graph-nl-result');
        return el && !el.hidden && el.textContent.trim().length > 10 ? el.textContent.trim().slice(0, 100) : '';
      })()`,
      'Graph NL query result rendered',
    );
    await captureStudioPair('graph');
    recordAssertion(
      'tab-graph',
      'Status filters & NL query',
      `verified=${verifiedRows}, all=${allRows}; NL="${nlSummary}"`,
    );

    // =========================================================================
    // TAB 5: Benchmarks & Knowledge
    // =========================================================================
    await cdp.evaluate(`document.querySelector('[data-testid="tab-benchmarks"]').click()`);
    const bmStats = await cdp.waitFor(
      `(() => {
        const cards = [...document.querySelectorAll('#benchmark-sources-grid .source-card')];
        if (cards.length < 9) return null;
        const text = document.getElementById('benchmark-sources-grid').textContent || '';
        const hasToss = text.includes('Toss TDS') && text.includes('redistributable: false');
        const hasLine = text.includes('LINE Design System') && text.includes('redistributable: false');
        const hasRadix = text.includes('Radix');
        const hasMui = text.includes('MUI');
        const hasSeed = text.includes('SEED');
        const sel = document.querySelector('[data-testid="select-compare-component"]');
        return hasToss && hasLine && hasRadix && hasMui && hasSeed && sel && sel.options.length >= 2
          ? { count: cards.length, compareOptions: sel.options.length }
          : null;
      })()`,
      '9 benchmark entries including restricted Toss/LINE',
    );
    await cdp.evaluate(`(() => {
      const sel = document.querySelector('[data-testid="select-compare-component"]');
      sel.selectedIndex = sel.options.length > 1 ? 1 : 0;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    const compareRows = await cdp.waitFor(
      `document.querySelectorAll('#benchmark-compare-table tbody tr').length`,
      'Cross-comparison table rendered',
    );
    await captureStudioPair('benchmarks');
    recordAssertion(
      'tab-benchmarks',
      '9 benchmark entries & comparison switch',
      `${bmStats.count} sources (Toss/LINE marked redistributable: false), ${compareRows} comparison rows`,
    );

    // =========================================================================
    // TAB 6: Figma & Integrations
    // =========================================================================
    await cdp.evaluate(`document.querySelector('[data-testid="tab-integrations"]').click()`);
    const figmaWriteDefault = await cdp.evaluate(
      `document.querySelector('[data-testid="toggle-figma-write"]').checked`,
    );
    assert(figmaWriteDefault === false, 'Expected toggle-figma-write to default OFF');

    // Click sync while permissions OFF -> verify permission-denied message
    await cdp.evaluate(`document.querySelector('[data-testid="btn-figma-sync"]').click()`);
    const refusedText = await cdp.waitFor(
      `(() => {
        const el = document.getElementById('figma-sync-status');
        return el && el.textContent.includes('Permission Refused') ? el.textContent.trim() : '';
      })()`,
      'Permission refused alert rendered',
    );
    recordAssertion('tab-integrations', 'Default-OFF Figma write refusal', refusedText);

    // Toggle writeEnabled ON and run write-plan
    await cdp.evaluate(`(() => {
      const w = document.querySelector('[data-testid="toggle-figma-write"]');
      w.checked = true;
      w.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 250));
    await cdp.evaluate(`(() => {
      const mode = document.getElementById('select-figma-mode');
      mode.value = 'write-plan';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-testid="btn-figma-sync"]').click();
    })()`);
    const writePlanText = await cdp.waitFor(
      `(() => {
        const el = document.getElementById('figma-sync-status');
        return el && el.textContent.includes('Last Sync (write-plan)') ? el.textContent.trim() : '';
      })()`,
      'Figma write-plan sync completed',
    );

    // Also enable read + liveSync to verify live conflict handling renders
    await cdp.evaluate(`(() => {
      const rd = document.querySelector('[data-testid="toggle-figma-read"]');
      rd.checked = true;
      rd.dispatchEvent(new Event('change', { bubbles: true }));
      const ls = document.querySelector('[data-testid="toggle-figma-livesync"]');
      ls.checked = true;
      ls.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 250));
    await cdp.evaluate(`(() => {
      const mode = document.getElementById('select-figma-mode');
      mode.value = 'live-sync';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-testid="btn-figma-sync"]').click();
    })()`);
    const conflictCount = await cdp.waitFor(
      `document.querySelectorAll('#figma-conflicts-list .conflict-card').length`,
      'Figma live-sync conflict card rendered',
    );
    recordAssertion(
      'tab-integrations',
      'Authorized Figma write-plan & conflict merge',
      `${writePlanText}; live-sync conflicts=${conflictCount}`,
    );

    // Register Extension
    await cdp.evaluate(`(() => {
      document.getElementById('input-ext-id').value = 'e2e-token-exporter';
      document.getElementById('input-ext-name').value = 'E2E Token Exporter';
      document.querySelector('[data-testid="btn-register-extension"]').click();
    })()`);
    await cdp.waitFor(
      `document.getElementById('extensions-list').textContent.includes('E2E Token Exporter')`,
      'Custom extension registered',
    );

    // AI Consumer Audit
    await cdp.evaluate(`document.querySelector('[data-testid="btn-ai-audit"]').click()`);
    const auditText = await cdp.waitFor(
      `(() => {
        const el = document.getElementById('ai-audit-result');
        return el && el.textContent.includes('Audit Result:') ? el.textContent.trim().slice(0, 90) : '';
      })()`,
      'AI audit output rendered',
    );
    await captureStudioPair('integrations');
    recordAssertion(
      'tab-integrations',
      'Extension registration & AI consumer audit',
      `Registered E2E Token Exporter; ${auditText}`,
    );

    // =========================================================================
    // TAB 7: Self-Improvement & Approvals
    // =========================================================================
    await cdp.evaluate(`document.querySelector('[data-testid="tab-approvals"]').click()`);
    // M10: Fresh empty Studio workspace MUST yield 0 fabricated reports before real telemetry is ingested
    await cdp.evaluate(`document.querySelector('[data-testid="btn-improve-scan"]').click()`);
    const emptyScanCount = await cdp.evaluate(`(async () => {
      await new Promise((r) => setTimeout(r, 250));
      return document.querySelectorAll('#approval-reports-list .approval-card').length;
    })()`);
    assert(
      emptyScanCount === 0,
      `Expected 0 fabricated approval reports on empty workspace scan (M10), got ${emptyScanCount}`,
    );

    // Ingest real test telemetry events via POST /api/telemetry, then trigger scan via UI button
    await cdp.evaluate(`(async () => {
      const nonce = document.querySelector('meta[name="dss-studio-session"]')?.getAttribute('content') || '';
      const res = await fetch('/api/telemetry', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-DSS-Studio-Session': nonce },
        body: JSON.stringify({
          events: [
            {
              signalType: 'visual_regression',
              scopeId: 'plugin-core',
              severity: 'error',
              outcome: 'failure',
              locale: 'ja-JP',
              componentId: 'Button',
              defectKey: 'ja-jp-line-break-overflow',
              summary: 'Observed mobile Japanese CTA overflow in Studio E2E run #1.',
              tags: ['ja-JP', 'typography', 'line-break'],
            },
            {
              signalType: 'visual_regression',
              scopeId: 'plugin-core',
              severity: 'error',
              outcome: 'failure',
              locale: 'ja-JP',
              componentId: 'Button',
              defectKey: 'ja-jp-line-break-overflow',
              summary: 'Observed mobile Japanese CTA overflow in Studio E2E run #2.',
              tags: ['ja-JP', 'typography', 'line-break'],
            },
          ],
        }),
      });
      if (!res.ok) throw new Error('POST /api/telemetry failed: ' + res.status);
    })()`);

    await cdp.evaluate(`document.querySelector('[data-testid="btn-improve-scan"]').click()`);
    const reportCount = await cdp.waitFor(
      `document.querySelectorAll('#approval-reports-list .approval-card').length`,
      'Approval reports rendered after ingesting real telemetry and scanning',
    );
    const hasTableAndRisks = await cdp.evaluate(`(() => {
      const el = document.getElementById('approval-reports-list');
      return Boolean(el.querySelector('table.data-table')) && el.textContent.includes('Remaining Risks:');
    })()`);
    assert(hasTableAndRisks, 'Expected before/after table & remaining risks in approval report');

    // M10 honest cohort state: seed cohort snapshots start empty until real cohort eval runs
    const cohortText = await cdp.evaluate(
      `document.getElementById('cohort-metrics-panel')?.textContent || ''`,
    );
    assert(
      cohortText.includes('No live cohort runs recorded yet') &&
        !cohortText.includes('1.0.0 → 1.1.0'),
      `Expected honest empty cohort panel before cohort eval, got "${cohortText.slice(0, 120)}"`,
    );

    // Transition status via Hold button, then approve via updated Studio UI (/api/approvals/issue-token -> decide)
    await cdp.evaluate(
      `document.querySelector('#approval-reports-list [data-decide-status="on_hold"]').click()`,
    );
    await cdp.waitFor(
      `document.querySelector('#approval-reports-list .badge-status-on_hold') !== null`,
      'Approval report transitioned to on_hold',
    );

    await cdp.evaluate(
      `document.querySelector('#approval-reports-list [data-decide-status="approved"]').click()`,
    );
    await cdp.waitFor(
      `document.querySelector('#approval-reports-list .badge-status-approved') !== null`,
      'Approval report transitioned to approved via /api/approvals/issue-token + session cookie & X-DSS-Studio-Session',
    );

    // Toggle Q67 External Opt-In
    await cdp.evaluate(`(() => {
      const opt = document.querySelector('[data-testid="toggle-external-opt-in"]');
      opt.checked = true;
      opt.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await cdp.waitFor(
      `document.getElementById('external-opt-in-meta').textContent.includes('Opted In (Active)')`,
      'External opt-in toggled ON',
    );
    await captureStudioPair('approvals');
    recordAssertion(
      'tab-approvals',
      'Self-improvement scan, honest empty cohort, approval flow & Q67 opt-in',
      `${reportCount} report(s), honest empty cohort UI, on_hold -> approved via issue-token, external opt-in active`,
    );

    await cdp.evaluate(`(() => {
      document.querySelector('[data-testid="tab-generate"]').click();
      document.querySelector('[data-testid="input-system-name"]').value = '한결 페이';
      document.querySelector('[data-action="generate-from-direction"]').click();
    })()`);
    await cdp.waitFor(
      `document.getElementById('header-system-name')?.textContent.includes('한결 페이')`,
      'System generated from a direction card uses the System Name field',
    );
    recordAssertion(
      'tab-generate',
      'Direction card uses the System Name field',
      'Generated 한결 페이',
    );

    // =========================================================================
    // Visual Captures: Generated Directions A/B/C, Docs Site, Service Examples
    // =========================================================================
    console.log('[studio-e2e] Capturing Directions A/B/C, Docs Site, and Service Examples...');
    const dirHtmlMap = new Map([
      ['/direction-a.html', generatedDirections[0].prototypeHtml],
      ['/direction-b.html', generatedDirections[1].prototypeHtml],
      ['/direction-c.html', generatedDirections[2].prototypeHtml],
    ]);
    previewServer = await startArtifactPreviewServer(dirHtmlMap, generatedBundleDir);

    for (const label of ['a', 'b', 'c']) {
      await cdp.setViewport(1440, 900, false);
      await cdp.navigateAndWait(`${previewServer.url}/direction-${label}.html`);
      const deskFile = `direction-${label}-desktop.png`;
      await cdp.capturePng(path.join(visualDir, deskFile));
      screenshots.push({ name: deskFile, viewport: '1440x900', category: 'direction' });

      await cdp.setViewport(390, 844, true);
      await cdp.navigateAndWait(`${previewServer.url}/direction-${label}.html`);
      const overflowPx = await cdp.evaluate(
        `document.documentElement.scrollWidth - document.documentElement.clientWidth`,
      );
      assert(
        overflowPx <= 2,
        `Direction ${label.toUpperCase()} overflowed horizontally on 390x844 mobile by ${overflowPx}px`,
      );
      const mobFile = `direction-${label}-mobile.png`;
      await cdp.capturePng(path.join(visualDir, mobFile));
      screenshots.push({ name: mobFile, viewport: '390x844', category: 'direction' });
    }

    // Docs Site desktop
    await cdp.setViewport(1440, 900, false);
    await cdp.navigateAndWait(`${previewServer.url}/docs-site/index.html`);
    await cdp.capturePng(path.join(visualDir, 'docs-site-desktop.png'));
    screenshots.push({
      name: 'docs-site-desktop.png',
      viewport: '1440x900',
      category: 'docs-site',
    });

    // Service Example desktop + mobile
    await cdp.setViewport(1440, 900, false);
    await cdp.navigateAndWait(`${previewServer.url}/examples/desktop.html`);
    await cdp.capturePng(path.join(visualDir, 'example-desktop.png'));
    screenshots.push({ name: 'example-desktop.png', viewport: '1440x900', category: 'example' });

    await cdp.setViewport(390, 844, true);
    await cdp.navigateAndWait(`${previewServer.url}/examples/mobile.html`);
    await cdp.capturePng(path.join(visualDir, 'example-mobile.png'));
    screenshots.push({ name: 'example-mobile.png', viewport: '390x844', category: 'example' });

    recordAssertion(
      'visual-captures',
      'Generated directions, docs site & service examples',
      `Captured ${screenshots.length} PNGs into docs/release/current/visual-evidence/`,
    );

    assert(
      consoleErrors.length === 0,
      `Expected 0 Chrome console errors, got: ${JSON.stringify(consoleErrors)}`,
    );
    assert(
      pageExceptions.length === 0,
      `Expected 0 Chrome page exceptions, got: ${JSON.stringify(pageExceptions)}`,
    );
    recordAssertion(
      'runtime-health',
      'Zero browser errors',
      '0 console errors, 0 uncaught page exceptions',
    );

    const report = {
      passed: true,
      chromeBinary: CHROME_PATH,
      totalAssertions: assertions.length,
      assertions,
      consoleErrors,
      pageExceptions,
      visualEvidenceDir: 'docs/release/current/visual-evidence',
      screenshots,
    };

    if (cliArgs.reportJson) {
      mkdirSync(path.dirname(cliArgs.reportJson), { recursive: true });
      writeFileSync(cliArgs.reportJson, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }

    console.log(
      `[studio-e2e] ALL ${assertions.length} assertions passed with 0 console errors & 0 exceptions (${screenshots.length} screenshots captured).`,
    );
  } finally {
    if (cdp) await cdp.close().catch(() => {});
    if (chrome) await chrome.close().catch(() => {});
    if (previewServer) await previewServer.close().catch(() => {});
    if (studio) await studio.close().catch(() => {});
    rmSync(tempBase, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('[studio-e2e] FAILED:', err);
  process.exit(1);
});

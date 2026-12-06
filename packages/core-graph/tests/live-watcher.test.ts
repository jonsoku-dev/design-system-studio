import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  formatGraphUrn,
  LiveChangeWatcher,
  TripleGraphStore,
  type LiveWatchEvent,
} from '../src/index.js';

function initTempGitRepo(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dss-live-watcher-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });

  mkdirSync(path.join(dir, 'tokens'), { recursive: true });
  mkdirSync(path.join(dir, 'components'), { recursive: true });
  mkdirSync(path.join(dir, 'docs'), { recursive: true });

  writeFileSync(path.join(dir, 'tokens', 'color.json'), '{"primary":"#0055FF"}\n', 'utf8');
  writeFileSync(path.join(dir, 'components', 'Button.tsx'), 'export const Button = () => null;\n', 'utf8');
  writeFileSync(path.join(dir, 'docs', 'button.md'), '# Button\n', 'utf8');

  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

function createSampleStore() {
  const store = new TripleGraphStore();
  const tokenUrn = formatGraphUrn({
    scope: 'design-system',
    kind: 'DesignToken',
    slug: 'color-primary',
    version: '1',
  });
  const buttonUrn = formatGraphUrn({
    scope: 'design-system',
    kind: 'Component',
    slug: 'Button',
    version: '1',
  });
  const docUrn = formatGraphUrn({
    scope: 'design-system',
    kind: 'Documentation',
    slug: 'button-doc',
    version: '1',
  });
  const testUrn = formatGraphUrn({
    scope: 'project',
    kind: 'TestCase',
    slug: 'button-contrast-test',
    version: '1',
  });

  store.upsertNodes([
    {
      id: tokenUrn,
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'color-primary',
      version: '1',
      title: 'Primary Color Token',
      status: 'verified',
      sourcePath: 'tokens/color.json',
    },
    {
      id: buttonUrn,
      scope: 'design-system',
      kind: 'Component',
      slug: 'Button',
      version: '1',
      title: 'Button Component',
      status: 'verified',
      sourcePath: 'components/Button.tsx',
    },
    {
      id: docUrn,
      scope: 'design-system',
      kind: 'Documentation',
      slug: 'button-doc',
      version: '1',
      title: 'Button Docs',
      status: 'verified',
      sourcePath: 'docs/button.md',
    },
    {
      id: testUrn,
      scope: 'project',
      kind: 'TestCase',
      slug: 'button-contrast-test',
      version: '1',
      title: 'Button Contrast Test',
      status: 'verified',
    },
  ]);

  store.addEdges([
    { id: 'e1', source: buttonUrn, relation: 'depends_on', target: tokenUrn },
    { id: 'e2', source: docUrn, relation: 'documents', target: buttonUrn },
    { id: 'e3', source: testUrn, relation: 'tests', target: buttonUrn },
  ]);

  return { store, tokenUrn, buttonUrn, docUrn, testUrn };
}

describe('Q53 LiveChangeWatcher', () => {
  const cleanupDirs: string[] = [];
  const activeWatchers: LiveChangeWatcher[] = [];

  afterEach(() => {
    while (activeWatchers.length > 0) {
      activeWatchers.pop()!.stop();
    }
    while (cleanupDirs.length > 0) {
      rmSync(cleanupDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('detects live file writes on disk in a real git repo and propagates ImpactEngine graph impact', async () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);
    const { store, tokenUrn, buttonUrn, docUrn, testUrn } = createSampleStore();

    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      watchPaths: ['tokens', 'components', 'docs'],
      debounceMs: 25,
      pollIntervalMs: 80,
      useFsWatch: true,
    });
    activeWatchers.push(watcher);

    const received: LiveWatchEvent[] = [];
    const unsubscribe = watcher.onEvent((evt) => {
      received.push(evt);
    });

    const startedStatus = watcher.start();
    expect(startedStatus.running).toBe(true);
    expect(startedStatus.osServiceInstalled).toBe(false);
    expect(startedStatus.watchedDirsCount).toBeGreaterThanOrEqual(3);
    expect(startedStatus.trackedFileCount).toBeGreaterThanOrEqual(3);

    // Trigger real file write on disk
    writeFileSync(path.join(repoDir, 'tokens', 'color.json'), '{"primary":"#0033AA"}\n', 'utf8');

    // Wait up to 1.5s for fs.watch or poll interval to emit
    const deadline = Date.now() + 1500;
    while (received.length === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 30));
    }

    expect(received.length).toBeGreaterThanOrEqual(1);
    const first = received[0]!;
    expect(first.events.some((e) => e.sourcePath === 'tokens/color.json' && e.kind === 'modified')).toBe(
      true,
    );
    expect(first.affectedUrns).toContain(tokenUrn);
    expect(first.impactReport.allImpactedUrns).toContain(buttonUrn);
    expect(first.impactReport.affectedComponents).toContain(buttonUrn);
    expect(first.impactReport.affectedDocs).toContain(docUrn);
    expect(first.impactReport.affectedTests).toContain(testUrn);

    // Unsubscribe and stop cleanly with zero leaked watchers/timers
    unsubscribe();
    const stoppedStatus = watcher.stop();
    expect(stoppedStatus.running).toBe(false);
    expect(stoppedStatus.osServiceInstalled).toBe(false);
    expect(stoppedStatus.watchedDirsCount).toBe(0);
    expect(stoppedStatus.totalScans).toBeGreaterThanOrEqual(1);
    expect(stoppedStatus.totalEvents).toBeGreaterThanOrEqual(1);
    expect(stoppedStatus.lastScanAt).not.toBeNull();

    const scansAfterStop = stoppedStatus.totalScans;
    writeFileSync(path.join(repoDir, 'tokens', 'color.json'), '{"primary":"#001155"}\n', 'utf8');
    await new Promise((r) => setTimeout(r, 150));
    expect(watcher.getStatus().totalScans).toBe(scansAfterStop);
  });

  it('supports manual scanOnce for git working-tree changes and direct Studio/Figma channel ingestion', () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);
    const { store, tokenUrn, buttonUrn, docUrn } = createSampleStore();

    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      trackedRelativePaths: ['tokens/color.json'],
      useFsWatch: false,
      pollIntervalMs: 0,
    });
    activeWatchers.push(watcher);

    const emitted: LiveWatchEvent[] = [];
    watcher.onEvent((evt) => emitted.push(evt));

    // No changes yet
    expect(watcher.scanOnce()).toBeNull();

    // Modify a tracked-by-git file that wasn't in trackedRelativePaths to exercise git-diff detection
    writeFileSync(
      path.join(repoDir, 'components', 'Button.tsx'),
      'export const Button = () => "v2";\n',
      'utf8',
    );
    const gitScan = watcher.scanOnce();
    expect(gitScan).not.toBeNull();
    expect(gitScan!.affectedUrns).toContain(buttonUrn);
    expect(gitScan!.impactReport.affectedDocs).toContain(docUrn);

    // Immediate next scanOnce() must NOT emit a spurious source-file 'added' event for the git-diff file
    expect(watcher.scanOnce()).toBeNull();

    // Direct Figma readback / Studio edit channel ingestion
    const figmaEvt = watcher.ingestChannelChange({
      channel: 'figma-readback',
      kind: 'updated',
      sourcePath: 'tokens/color.json',
      summary: 'Figma primary token updated by designer',
      actor: 'figma-sync',
    });
    expect(figmaEvt.scanKind).toBe('channel-ingest');
    expect(figmaEvt.events[0]!.channel).toBe('figma-readback');
    expect(figmaEvt.affectedUrns).toContain(tokenUrn);
    expect(figmaEvt.impactReport.affectedComponents).toContain(buttonUrn);

    const studioEvt = watcher.ingestChannelChange({
      channel: 'studio-edit',
      kind: 'modified',
      targetUrns: [buttonUrn],
      summary: 'Studio button padding tweaked',
      actor: 'studio-ui',
    });
    expect(studioEvt.affectedUrns).toContain(buttonUrn);
    expect(studioEvt.impactReport.affectedDocs).toContain(docUrn);
    expect(emitted.length).toBe(3);
  });

  it('dynamically attaches fs.watch to newly created subdirectories after start() up to maxWatchedDirs', () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);
    const { store } = createSampleStore();

    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      watchPaths: ['tokens'],
      useFsWatch: true,
      pollIntervalMs: 0,
      maxWatchedDirs: 8,
    });
    activeWatchers.push(watcher);

    const beforeStatus = watcher.start();
    const initialDirCount = beforeStatus.watchedDirsCount;
    expect(beforeStatus.osServiceInstalled).toBe(false);

    // Create a brand-new nested subdirectory and file AFTER start()
    const nestedDir = path.join(repoDir, 'tokens', 'themes');
    mkdirSync(nestedDir, { recursive: true });
    writeFileSync(path.join(nestedDir, 'dark.json'), '{"bg":"#0B1120"}\n', 'utf8');

    const scan1 = watcher.scanOnce('manual-scan');
    expect(scan1).not.toBeNull();
    expect(scan1!.events.some((e) => e.sourcePath === 'tokens/themes/dark.json')).toBe(true);
    expect(watcher.getStatus().watchedDirsCount).toBeGreaterThan(initialDirCount);

    // Subsequent edit inside the newly watched subdirectory is detected
    writeFileSync(path.join(nestedDir, 'dark.json'), '{"bg":"#020617"}\n', 'utf8');
    const scan2 = watcher.scanOnce('manual-scan');
    expect(scan2).not.toBeNull();
    expect(
      scan2!.events.some((e) => e.sourcePath === 'tokens/themes/dark.json' && e.kind === 'modified'),
    ).toBe(true);
  });

  it('handles async fs.watch post-start mkdirSync("tokens/themes") without EISDIR crash and watches files inside it', async () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);
    const { store } = createSampleStore();

    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      watchPaths: ['tokens'],
      useFsWatch: true,
      debounceMs: 25,
      pollIntervalMs: 0,
      maxWatchedDirs: 8,
    });
    activeWatchers.push(watcher);

    const events: LiveWatchEvent[] = [];
    watcher.onEvent((evt) => events.push(evt));

    const beforeStatus = watcher.start();
    const initialDirs = beforeStatus.watchedDirsCount;

    // Create a brand-new subdirectory AFTER start() and let fs.watch debounce fire (previously crashed with EISDIR)
    const themesDir = path.join(repoDir, 'tokens', 'themes');
    mkdirSync(themesDir, { recursive: true });

    // Wait robustly for macOS FSEvents/kqueue to register the new directory under parallel CPU load
    const dirDeadline = Date.now() + 2000;
    let nudged = false;
    while (watcher.getStatus().watchedDirsCount <= initialDirs && Date.now() < dirDeadline) {
      if (!nudged && Date.now() > dirDeadline - 1400) {
        nudged = true;
        // Touch a file inside tokens/ to wake coalesced macOS FSEvents if needed
        writeFileSync(path.join(repoDir, 'tokens', '.watch-nudge'), '1\n', 'utf8');
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(watcher.getStatus().watchedDirsCount).toBeGreaterThan(initialDirs);

    // Allow newly attached fs.watch handle on tokens/themes to settle before writing inside it
    await new Promise((r) => setTimeout(r, 120));

    // Now write a file inside the newly created directory and verify async watcher detects it without crashing
    const accentPath = path.join(themesDir, 'accent.json');
    writeFileSync(accentPath, '{"accent":"#0EA5E9"}\n', 'utf8');
    const deadline = Date.now() + 3000;
    let retried = false;
    while (
      !events.some((ev) => ev.events.some((e) => e.sourcePath === 'tokens/themes/accent.json')) &&
      Date.now() < deadline
    ) {
      if (!retried && Date.now() > deadline - 2200) {
        retried = true;
        writeFileSync(accentPath, '{"accent":"#0284C7"}\n', 'utf8');
      }
      await new Promise((r) => setTimeout(r, 35));
    }

    expect(watcher.getStatus().watchedDirsCount).toBeGreaterThan(initialDirs);
    expect(
      events.some((ev) => ev.events.some((e) => e.sourcePath === 'tokens/themes/accent.json')),
    ).toBe(true);
  });
});

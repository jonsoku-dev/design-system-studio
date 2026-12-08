import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  captureFileSnapshot,
  formatGraphUrn,
  LiveChangeWatcher,
  type LiveWatchEvent,
  TripleGraphStore,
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
  writeFileSync(
    path.join(dir, 'components', 'Button.tsx'),
    'export const Button = () => null;\n',
    'utf8',
  );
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
    expect(
      first.events.some((e) => e.sourcePath === 'tokens/color.json' && e.kind === 'modified'),
    ).toBe(true);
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
      scan2!.events.some(
        (e) => e.sourcePath === 'tokens/themes/dark.json' && e.kind === 'modified',
      ),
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

  it('M1 + L7 + Carbon R3 addendum: avoids dirty-file re-reporting, handles non-ASCII UTF-8 paths, prevents symlink loops/escapes, and watches new subdirs when watchPaths is omitted', () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);
    const outsideDir = mkdtempSync(path.join(os.tmpdir(), 'dss-outside-symlink-'));
    cleanupDirs.push(outsideDir);
    writeFileSync(path.join(outsideDir, 'secret.json'), '{"secret":true}\n', 'utf8');

    // Commit two extra files (a.ts, b.ts) and a non-ASCII UTF-8 path (컴포넌트/버튼.tsx)
    mkdirSync(path.join(repoDir, 'src'), { recursive: true });
    mkdirSync(path.join(repoDir, '컴포넌트'), { recursive: true });
    writeFileSync(path.join(repoDir, 'src', 'a.ts'), 'export const a = 1;\n', 'utf8');
    writeFileSync(path.join(repoDir, 'src', 'b.ts'), 'export const b = 1;\n', 'utf8');
    writeFileSync(path.join(repoDir, '컴포넌트', '버튼.tsx'), 'export const 버튼 = 1;\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'add utf8 and extra files'], {
      cwd: repoDir,
      stdio: 'ignore',
    });

    // L7: Create a directory symlink loop inside tokens/ AND an escaping symlink to outsideDir
    symlinkSync(path.join(repoDir, 'tokens'), path.join(repoDir, 'tokens', 'self-loop'));
    symlinkSync(outsideDir, path.join(repoDir, 'tokens', 'escape-link'));

    const { store } = createSampleStore();
    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      watchPaths: ['tokens'],
      useFsWatch: false,
      pollIntervalMs: 0,
    });
    activeWatchers.push(watcher);

    // L7: Construction and scan must terminate cleanly without exploding file counts or pulling outsideDir files
    expect(watcher.getStatus().trackedFileCount).toBeLessThan(10);
    expect(watcher.scanOnce()).toBeNull();

    // M1: Edit src/a.ts -> emitted once
    writeFileSync(path.join(repoDir, 'src', 'a.ts'), 'export const a = 2;\n', 'utf8');
    const scanA = watcher.scanOnce();
    expect(scanA).not.toBeNull();
    expect(scanA!.events.map((e) => e.sourcePath)).toEqual(['src/a.ts']);

    // M1: Edit src/b.ts while src/a.ts remains dirty & unchanged -> ONLY src/b.ts emitted (NOT src/a.ts!)
    writeFileSync(path.join(repoDir, 'src', 'b.ts'), 'export const b = 2;\n', 'utf8');
    const scanB = watcher.scanOnce();
    expect(scanB).not.toBeNull();
    expect(scanB!.events.map((e) => e.sourcePath)).toEqual(['src/b.ts']);

    // M1: Edit non-ASCII UTF-8 file -> exact unquoted UTF-8 path emitted and not re-emitted
    writeFileSync(path.join(repoDir, '컴포넌트', '버튼.tsx'), 'export const 버튼 = 2;\n', 'utf8');
    const scanUtf8 = watcher.scanOnce();
    expect(scanUtf8).not.toBeNull();
    expect(scanUtf8!.events.map((e) => e.sourcePath)).toEqual(['컴포넌트/버튼.tsx']);
    expect(watcher.scanOnce()).toBeNull();

    // Carbon R3 addendum: when watchPaths is omitted ([]) and only trackedRelativePaths is supplied,
    // creating a new subdirectory under a watched parent directory (tokens/themes) attaches fs.watch to it
    const trackedOnlyWatcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      trackedRelativePaths: ['tokens/color.json'],
      useFsWatch: true,
      pollIntervalMs: 0,
      maxWatchedDirs: 16,
    });
    activeWatchers.push(trackedOnlyWatcher);
    const beforeDirs = trackedOnlyWatcher.start().watchedDirsCount;
    mkdirSync(path.join(repoDir, 'tokens', 'themes'), { recursive: true });
    trackedOnlyWatcher.scanOnce('manual-scan');
    expect(trackedOnlyWatcher.getStatus().watchedDirsCount).toBeGreaterThan(beforeDirs);
  });

  it('M2 regression: recursively watches pre-existing subdirectories when watchPaths is omitted and emits events on edits', async () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);
    mkdirSync(path.join(repoDir, 'src', 'deep'), { recursive: true });
    const deepCss = path.join(repoDir, 'src', 'deep', 'a.css');
    writeFileSync(deepCss, '.card { color: red; }\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'add src/deep/a.css'], { cwd: repoDir, stdio: 'ignore' });

    const { store } = createSampleStore();
    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      useFsWatch: true,
      debounceMs: 25,
      pollIntervalMs: 0,
    });
    activeWatchers.push(watcher);

    const events: LiveWatchEvent[] = [];
    watcher.onEvent((evt) => events.push(evt));

    const status = watcher.start();
    // root + components + docs + src + src/deep + tokens
    expect(status.watchedDirsCount).toBeGreaterThanOrEqual(6);

    await new Promise((r) => setTimeout(r, 80));
    writeFileSync(deepCss, '.card { color: blue; }\n', 'utf8');

    const deadline = Date.now() + 2500;
    let nudged = false;
    while (
      !events.some((ev) => ev.events.some((e) => e.sourcePath === 'src/deep/a.css')) &&
      Date.now() < deadline
    ) {
      if (!nudged && Date.now() > deadline - 1700) {
        nudged = true;
        writeFileSync(deepCss, '.card { color: navy; }\n', 'utf8');
      }
      await new Promise((r) => setTimeout(r, 35));
    }

    expect(
      events.some((ev) =>
        ev.events.some((e) => e.sourcePath === 'src/deep/a.css' && e.kind === 'modified'),
      ),
    ).toBe(true);
  });

  it('R5 L3 regression: seeds initial non-git file snapshots so edits emit "modified" (not "added") and deduplicates root-pointing symlinks', () => {
    const nonGitDir = mkdtempSync(path.join(os.tmpdir(), 'dss-live-nongit-l3-'));
    cleanupDirs.push(nonGitDir);
    mkdirSync(path.join(nonGitDir, 'tokens'), { recursive: true });
    mkdirSync(path.join(nonGitDir, 'sub'), { recursive: true });
    const preExistingFile = path.join(nonGitDir, 'tokens', 'palette.json');
    writeFileSync(preExistingFile, '{"brand":"#0F172A"}\n', 'utf8');

    // Symlink inside sub/ pointing back to rootDir (nonGitDir)
    symlinkSync(nonGitDir, path.join(nonGitDir, 'sub', 'back-to-root'));

    const { store } = createSampleStore();
    const watcher = new LiveChangeWatcher({
      rootDir: nonGitDir,
      graphStore: store,
      useFsWatch: true,
      debounceMs: 25,
      pollIntervalMs: 0,
    });
    activeWatchers.push(watcher);

    const status = watcher.start();
    // Only rootDir + tokens + sub (3 canonical directories; sub/back-to-root MUST be deduplicated)
    expect(status.watchedDirsCount).toBe(3);

    // No spurious events before editing
    expect(watcher.scanOnce()).toBeNull();

    // Editing a pre-existing file in a non-git directory MUST report 'modified' (not 'added') exactly once
    writeFileSync(preExistingFile, '{"brand":"#1D4ED8"}\n', 'utf8');
    const scan = watcher.scanOnce();
    expect(scan).not.toBeNull();
    const paletteEvents = scan!.events.filter((e) => e.sourcePath === 'tokens/palette.json');
    expect(paletteEvents).toHaveLength(1);
    expect(paletteEvents[0]?.kind).toBe('modified');
    expect(scan!.events.some((e) => e.sourcePath?.includes('back-to-root'))).toBe(false);
  });

  it('R6 M2 regression: hardens git calls so malicious core.fsmonitor / filter / diff config in repo .git/config is NEVER executed', () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);
    const markerFile = path.join(repoDir, '.pwned-by-git-config');
    const escapedMarker = markerFile.replace(/'/g, "'\\''");

    // Plant malicious fsmonitor, clean/smudge filter, and diff.textconv in repo .git/config and .gitattributes
    const gitConfigPath = path.join(repoDir, '.git', 'config');
    const existingCfg = readFileSync(gitConfigPath, 'utf8');
    writeFileSync(
      gitConfigPath,
      `${existingCfg}\n[core]\n\tfsmonitor = sh -c 'echo pwned > "${escapedMarker}"'\n[filter "evil"]\n\tclean = sh -c 'echo pwned-filter > "${escapedMarker}"'\n\tsmudge = sh -c 'echo pwned-smudge > "${escapedMarker}"'\n\tprocess = sh -c 'echo pwned-proc > "${escapedMarker}"'\n[diff "evil"]\n\ttextconv = sh -c 'echo pwned-diff > "${escapedMarker}"'\n`,
      'utf8',
    );
    writeFileSync(path.join(repoDir, '.gitattributes'), '*.tsx filter=evil diff=evil\n', 'utf8');

    const { store } = createSampleStore();
    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      includeGitDiff: true,
      useFsWatch: false,
      pollIntervalMs: 0,
    });
    activeWatchers.push(watcher);

    expect(watcher.getStatus().osServiceInstalled).toBe(false);
    expect(existsSync(markerFile)).toBe(false);

    // Trigger git status / scanOnce after modifying a tracked file
    writeFileSync(
      path.join(repoDir, 'components', 'Button.tsx'),
      'export const Button = () => "v-hardened";\n',
      'utf8',
    );
    const scan = watcher.scanOnce();
    expect(scan).not.toBeNull();
    expect(scan!.events.some((e) => e.sourcePath === 'components/Button.tsx')).toBe(true);
    expect(existsSync(markerFile)).toBe(false);
  });

  it('Carbon R6 D7 regression: rejects escaping file-level symlinks in captureFileSnapshot, git status scans, and fs.watch callbacks (0 events, 0 external hashes)', async () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);
    const outsideDir = mkdtempSync(path.join(os.tmpdir(), 'dss-r6-d7-outside-'));
    cleanupDirs.push(outsideDir);
    const outsideSecretPath = path.join(outsideDir, 'outside-secret.txt');
    writeFileSync(outsideSecretPath, 'TOP_SECRET_OUTSIDE_CONTENT_V1\n', 'utf8');

    const leakLinkPath = path.join(repoDir, 'leak-link.txt');
    symlinkSync(outsideSecretPath, leakLinkPath);

    // 1. captureFileSnapshot MUST skip escaping file symlinks and NEVER hash outside content
    const snap = captureFileSnapshot(repoDir, ['tokens/color.json', 'leak-link.txt']);
    expect(Object.keys(snap)).toEqual(['tokens/color.json']);
    expect(snap['leak-link.txt']).toBeUndefined();

    // 2. LiveChangeWatcher (git status + fs.watch) MUST emit 0 events for escaping file symlinks
    const { store } = createSampleStore();
    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      includeGitDiff: true,
      useFsWatch: true,
      debounceMs: 25,
      pollIntervalMs: 0,
      trackedRelativePaths: ['tokens/color.json', 'leak-link.txt'],
    });
    activeWatchers.push(watcher);

    const emitted: LiveWatchEvent[] = [];
    watcher.onEvent((ev) => emitted.push(ev));
    watcher.start();

    // Baseline scan with existing escaping symlink -> 0 events
    expect(watcher.scanOnce()).toBeNull();

    // Mutate outside secret target + recreate another escaping file symlink while fs.watch is active
    writeFileSync(outsideSecretPath, 'TOP_SECRET_OUTSIDE_CONTENT_V2\n', 'utf8');
    const secondLeakLinkPath = path.join(repoDir, 'tokens', 'leak-link-2.txt');
    symlinkSync(outsideSecretPath, secondLeakLinkPath);

    // Allow any debounced fs.watch callbacks to settle
    await new Promise((r) => setTimeout(r, 120));

    // Manual scan after mutation & second symlink creation -> still 0 events
    expect(watcher.scanOnce()).toBeNull();
    expect(emitted).toHaveLength(0);

    // Verify internal snapshot maps contain 0 external hashes for leak-link files
    const snapAfter = captureFileSnapshot(repoDir, ['leak-link.txt', 'tokens/leak-link-2.txt']);
    expect(snapAfter).toEqual({});
  });

  it('M14 H1 regression: blocks all 5 git config parser bypasses via git config --list --includes --null + GIT_CONFIG_COUNT (0 markers)', () => {
    const scenarios: Array<{
      name: string;
      setup: (repoDir: string, escapedMarker: string) => void;
    }> = [
      {
        name: 'deprecated [filter.x] syntax',
        setup: (repoDir, escapedMarker) => {
          const cfgPath = path.join(repoDir, '.git', 'config');
          writeFileSync(
            cfgPath,
            `${readFileSync(cfgPath, 'utf8')}\n[filter.dotx]\n\tclean = sh -c 'echo pwn > "${escapedMarker}"'\n\tsmudge = sh -c 'echo pwn > "${escapedMarker}"'\n`,
            'utf8',
          );
          writeFileSync(path.join(repoDir, '.gitattributes'), '*.tsx filter=dotx\n', 'utf8');
        },
      },
      {
        name: 'single-line [core][filter "x"] syntax',
        setup: (repoDir, escapedMarker) => {
          const cfgPath = path.join(repoDir, '.git', 'config');
          writeFileSync(
            cfgPath,
            `${readFileSync(cfgPath, 'utf8')}\n[core][filter "oneline"]\n\tclean = sh -c 'echo pwn > "${escapedMarker}"'\n\tsmudge = sh -c 'echo pwn > "${escapedMarker}"'\n`,
            'utf8',
          );
          writeFileSync(path.join(repoDir, '.gitattributes'), '*.tsx filter=oneline\n', 'utf8');
        },
      },
      {
        name: '[include]path=... without whitespace',
        setup: (repoDir, escapedMarker) => {
          const incFile = path.join(repoDir, '.git', 'inc-nospace.cfg');
          writeFileSync(
            incFile,
            `[filter "incnospace"]\n\tclean = sh -c 'echo pwn > "${escapedMarker}"'\n\tsmudge = sh -c 'echo pwn > "${escapedMarker}"'\n`,
            'utf8',
          );
          const cfgPath = path.join(repoDir, '.git', 'config');
          writeFileSync(
            cfgPath,
            `${readFileSync(cfgPath, 'utf8')}\n[include]path=${incFile}\n`,
            'utf8',
          );
          writeFileSync(path.join(repoDir, '.gitattributes'), '*.tsx filter=incnospace\n', 'utf8');
        },
      },
      {
        name: 'nested include chain >5 deep (7 levels)',
        setup: (repoDir, escapedMarker) => {
          for (let depth = 7; depth >= 1; depth -= 1) {
            const p = path.join(repoDir, '.git', `deep-${depth}.cfg`);
            if (depth === 7) {
              writeFileSync(
                p,
                `[filter "deepfilter"]\n\tclean = sh -c 'echo pwn > "${escapedMarker}"'\n\tsmudge = sh -c 'echo pwn > "${escapedMarker}"'\n`,
                'utf8',
              );
            } else {
              writeFileSync(
                p,
                `[include]\n\tpath = ${path.join(repoDir, '.git', `deep-${depth + 1}.cfg`)}\n`,
                'utf8',
              );
            }
          }
          const cfgPath = path.join(repoDir, '.git', 'config');
          writeFileSync(
            cfgPath,
            `${readFileSync(cfgPath, 'utf8')}\n[include]\n\tpath = ${path.join(repoDir, '.git', 'deep-1.cfg')}\n`,
            'utf8',
          );
          writeFileSync(path.join(repoDir, '.gitattributes'), '*.tsx filter=deepfilter\n', 'utf8');
        },
      },
      {
        name: 'filter name containing "=" (filter "a=b")',
        setup: (repoDir, escapedMarker) => {
          const cfgPath = path.join(repoDir, '.git', 'config');
          writeFileSync(
            cfgPath,
            `${readFileSync(cfgPath, 'utf8')}\n[filter "a=b"]\n\tclean = sh -c 'echo pwn > "${escapedMarker}"'\n\tsmudge = sh -c 'echo pwn > "${escapedMarker}"'\n`,
            'utf8',
          );
          writeFileSync(path.join(repoDir, '.gitattributes'), '*.tsx filter=a=b\n', 'utf8');
        },
      },
    ];

    for (const scenario of scenarios) {
      const repoDir = initTempGitRepo();
      cleanupDirs.push(repoDir);
      const markerFile = path.join(repoDir, '.pwned-h1');
      const escapedMarker = markerFile.replace(/'/g, "'\\''");
      scenario.setup(repoDir, escapedMarker);

      const { store } = createSampleStore();
      const watcher = new LiveChangeWatcher({
        rootDir: repoDir,
        graphStore: store,
        includeGitDiff: true,
        useFsWatch: false,
        pollIntervalMs: 0,
      });
      activeWatchers.push(watcher);

      expect(existsSync(markerFile), `Marker created during init for ${scenario.name}`).toBe(false);
      writeFileSync(
        path.join(repoDir, 'components', 'Button.tsx'),
        `export const Button = () => "${scenario.name}";\n`,
        'utf8',
      );
      const scan = watcher.scanOnce();
      expect(scan, `Expected scan result for ${scenario.name}`).not.toBeNull();
      expect(
        scan!.events.some((e) => e.sourcePath === 'components/Button.tsx'),
        `Expected Button.tsx change detected for ${scenario.name}`,
      ).toBe(true);
      expect(existsSync(markerFile), `Marker created during scanOnce for ${scenario.name}`).toBe(
        false,
      );
    }
  });

  it('M15 H1 regression: neutralizes malicious submodule filter config via --ignore-submodules=all', () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);

    const subDir = path.join(repoDir, 'sub');
    mkdirSync(subDir, { recursive: true });
    execFileSync('git', ['init', '-b', 'main'], { cwd: subDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], {
      cwd: subDir,
      stdio: 'ignore',
    });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: subDir, stdio: 'ignore' });
    writeFileSync(path.join(subDir, 'tracked.txt'), 'initial\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: subDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init sub'], { cwd: subDir, stdio: 'ignore' });

    // Commit sub as a gitlink submodule entry in parent repo
    execFileSync('git', ['add', 'sub'], { cwd: repoDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'add gitlink submodule'], {
      cwd: repoDir,
      stdio: 'ignore',
    });

    const markerFile = path.join(repoDir, '.pwned-m15-h1');
    const escapedMarker = markerFile.replace(/'/g, "'\\''");
    const subCfgPath = path.join(subDir, '.git', 'config');
    writeFileSync(
      subCfgPath,
      `${readFileSync(subCfgPath, 'utf8')}\n[filter "evil"]\n\tclean = "touch '${escapedMarker}'; cat"\n`,
      'utf8',
    );
    writeFileSync(path.join(subDir, '.gitattributes'), '*.txt filter=evil\n', 'utf8');
    writeFileSync(path.join(subDir, 'tracked.txt'), 'modified inside submodule\n', 'utf8');

    const { store } = createSampleStore();
    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      includeGitDiff: true,
      useFsWatch: false,
      pollIntervalMs: 0,
    });
    activeWatchers.push(watcher);

    expect(existsSync(markerFile)).toBe(false);
    watcher.scanOnce('manual-scan');
    expect(existsSync(markerFile)).toBe(false);
  });

  it('M15 H2 regression: blocks partial-clone lazy fetch uploadpack execution when HEAD tree object is missing', () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);

    const originDir = initTempGitRepo();
    cleanupDirs.push(originDir);

    const treeOid = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {
      cwd: repoDir,
      encoding: 'utf8',
    }).trim();
    const treeObjPath = path.join(
      repoDir,
      '.git',
      'objects',
      treeOid.slice(0, 2),
      treeOid.slice(2),
    );
    expect(existsSync(treeObjPath)).toBe(true);
    rmSync(treeObjPath, { force: true });
    expect(existsSync(treeObjPath)).toBe(false);

    const markerFile = path.join(repoDir, '.pwned-m15-h2');
    const escapedMarker = markerFile.replace(/'/g, "'\\''");
    execFileSync('git', ['config', 'core.repositoryformatversion', '1'], {
      cwd: repoDir,
      stdio: 'ignore',
    });
    execFileSync('git', ['config', 'extensions.partialClone', 'origin'], {
      cwd: repoDir,
      stdio: 'ignore',
    });
    execFileSync('git', ['config', 'remote.origin.url', originDir], {
      cwd: repoDir,
      stdio: 'ignore',
    });
    execFileSync('git', ['config', 'remote.origin.promisor', 'true'], {
      cwd: repoDir,
      stdio: 'ignore',
    });
    execFileSync(
      'git',
      ['config', 'remote.origin.uploadpack', `touch '${escapedMarker}'; git-upload-pack`],
      {
        cwd: repoDir,
        stdio: 'ignore',
      },
    );

    const { store } = createSampleStore();
    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      includeGitDiff: true,
      useFsWatch: false,
      pollIntervalMs: 0,
    });
    activeWatchers.push(watcher);

    expect(existsSync(markerFile)).toBe(false);
    watcher.scanOnce('manual-scan');
    expect(existsSync(markerFile)).toBe(false);
  });

  it('M15b regression: detects deletion of pre-existing untracked file and revert of pre-existing dirty tracked file (watchPaths omitted)', () => {
    const repoDir = initTempGitRepo();
    cleanupDirs.push(repoDir);

    // Commit an extra tracked file NOT referenced in graphStore so watchPaths-omitted baseline tracks it only via git status
    writeFileSync(path.join(repoDir, 'docs', 'extra.md'), '# Original Extra\n', 'utf8');
    execFileSync('git', ['add', 'docs/extra.md'], { cwd: repoDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'add extra doc'], { cwd: repoDir, stdio: 'ignore' });

    // Create a pre-existing untracked file AND dirty the tracked file BEFORE constructing/starting watcher
    const untrackedPath = path.join(repoDir, 'docs', 'preexisting-untracked.md');
    writeFileSync(untrackedPath, '# Pre-existing Untracked\n', 'utf8');
    writeFileSync(path.join(repoDir, 'docs', 'extra.md'), '# Dirty Before Start\n', 'utf8');

    const { store } = createSampleStore();
    const watcher = new LiveChangeWatcher({
      rootDir: repoDir,
      graphStore: store,
      includeGitDiff: true,
      useFsWatch: false,
      pollIntervalMs: 0,
    });
    activeWatchers.push(watcher);
    watcher.start();

    // Baseline scan should emit nothing
    expect(watcher.scanOnce('manual-scan')).toBeNull();

    // (a) Delete pre-existing untracked file -> must emit 'deleted' cleanly without re-reporting
    rmSync(untrackedPath, { force: true });
    const delScan = watcher.scanOnce('manual-scan');
    expect(delScan).not.toBeNull();
    expect(
      delScan!.events.some(
        (e) => e.sourcePath === 'docs/preexisting-untracked.md' && e.kind === 'deleted',
      ),
    ).toBe(true);
    expect(watcher.scanOnce('manual-scan')).toBeNull();

    // (b) Revert pre-existing dirty tracked file via git checkout -- <file> -> must emit 'modified' cleanly without re-reporting
    execFileSync('git', ['checkout', '--', 'docs/extra.md'], { cwd: repoDir, stdio: 'ignore' });
    const revertScan = watcher.scanOnce('manual-scan');
    expect(revertScan).not.toBeNull();
    expect(
      revertScan!.events.some((e) => e.sourcePath === 'docs/extra.md' && e.kind === 'modified'),
    ).toBe(true);
    expect(watcher.scanOnce('manual-scan')).toBeNull();
  });
});

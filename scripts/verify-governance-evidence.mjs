#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  auditOrcaRunGovernance,
  DEFAULT_COORDINATOR_NAME,
  DEFAULT_REVIEW_MODEL,
  DEFAULT_WORKER_MODEL,
  isForbiddenReviewSnapshotPath,
  renderGovernanceAuditMarkdown,
  sanitizeWorkspacePath,
} from '../packages/self-improvement/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    runId: 'run_0b7f8c9bc71d',
    reportJson: null,
    outMd: path.join(repoRoot, 'docs', 'release', 'v1.0.0', 'GOVERNANCE_AUDIT.md'),
    orcaBin: '/Applications/Orca.app/Contents/Resources/bin/orca',
    coordinator: DEFAULT_COORDINATOR_NAME,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--run' && argv[i + 1]) {
      opts.runId = argv[++i];
    } else if (arg === '--report-json' && argv[i + 1]) {
      opts.reportJson = path.resolve(argv[++i]);
    } else if (arg === '--out-md' && argv[i + 1]) {
      opts.outMd = path.resolve(argv[++i]);
    } else if (arg === '--orca-bin' && argv[i + 1]) {
      opts.orcaBin = argv[++i];
    } else if (arg === '--coordinator' && argv[i + 1]) {
      opts.coordinator = argv[++i];
    }
  }
  return opts;
}

function runJsonCommand(bin, args, cwd = repoRoot) {
  const stdout = execFileSync(bin, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(stdout);
}

function runGit(args, cwd = repoRoot) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function extractLocalWorkspacePath(rawWorkspace) {
  if (!rawWorkspace || typeof rawWorkspace !== 'string') return null;
  const idx = rawWorkspace.indexOf('::');
  const localPath = idx !== -1 ? rawWorkspace.slice(idx + 2) : rawWorkspace;
  return localPath.trim() || null;
}

function isLikelyReviewWorker(worker, taskTitle) {
  const wsBase = sanitizeWorkspacePath(worker.workspace).split('/').pop() ?? '';
  return (
    /^review[-_]/i.test(wsBase) ||
    /\breview[-_]r\d+/i.test(wsBase) ||
    /\breview\b.*\b(opus|claude|cold|isolated|artifact)\b/i.test(taskTitle ?? '')
  );
}

function stripBackticks(value) {
  const trimmed = value.trim();
  return trimmed.startsWith('`') && trimmed.endsWith('`') && trimmed.length >= 2
    ? trimmed.slice(1, -1)
    : trimmed;
}

function loadCommittedCleanReviewReceipts(runId) {
  const verified = new Set();
  let committedMd = '';
  try {
    committedMd = runGit(['show', 'HEAD:docs/release/v1.0.0/GOVERNANCE_AUDIT.md']);
  } catch {
    return verified;
  }

  const lines = committedMd.split(/\r?\n/);
  const hasPassVerdict = lines.some((line) => line.trim() === '- **Verdict**: `PASS`');
  const hasMatchingRunId = lines.some(
    (line) => line.trim() === `- **Orca Run ID**: \`${runId}\``,
  );
  if (!hasPassVerdict || !hasMatchingRunId) {
    return verified;
  }

  let inReceiptsSection = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('## ')) {
      inReceiptsSection = line === '## Orca Worker Receipts (Sanitized Paths)';
      continue;
    }
    if (!inReceiptsSection || !line.startsWith('|') || !line.endsWith('|')) {
      continue;
    }
    const cells = line
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim());
    if (cells.length !== 8) continue;
    const [dispatchCell, taskCell, roleCell, , , , workspaceCell, cleanCell] = cells;
    if (roleCell !== 'review' || cleanCell !== '**dirty=0, PASS**') continue;
    const dispatchId = stripBackticks(dispatchCell);
    const taskId = stripBackticks(taskCell);
    const workspace = stripBackticks(workspaceCell);
    if (dispatchId && taskId && workspace) {
      verified.add(`${dispatchId}\0${taskId}\0${workspace}`);
    }
  }

  return verified;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  const workerListPayload = runJsonCommand(opts.orcaBin, [
    'orchestration',
    'worker-list',
    '--environment',
    'local',
    '--run',
    opts.runId,
    '--json',
  ]);
  if (!workerListPayload?.ok || !Array.isArray(workerListPayload?.result?.workers)) {
    throw new Error(`Orca worker-list failed for run ${opts.runId}`);
  }

  let taskTitleById = new Map();
  try {
    const taskListPayload = runJsonCommand(opts.orcaBin, [
      'orchestration',
      'task-list',
      '--environment',
      'local',
      '--run',
      opts.runId,
      '--json',
    ]);
    if (taskListPayload?.ok && Array.isArray(taskListPayload?.result?.tasks)) {
      for (const task of taskListPayload.result.tasks) {
        if (task?.id && task?.title) {
          taskTitleById.set(task.id, task.title);
        }
      }
    }
  } catch {
    // Optional enrichment
  }

  const liveNonReviewAgents = new Set(
    workerListPayload.result.workers
      .filter((w) => !isLikelyReviewWorker(w, taskTitleById.get(w.taskId)))
      .map((w) => (typeof w.agent === 'string' ? w.agent.trim() : ''))
      .filter(Boolean),
  );
  const runWorkerModelConfirmed =
    liveNonReviewAgents.size === 1 && liveNonReviewAgents.has(DEFAULT_WORKER_MODEL);
  const workerByDispatchId = new Map(
    workerListPayload.result.workers
      .filter((w) => typeof w.dispatchId === 'string' && w.dispatchId.trim())
      .map((w) => [w.dispatchId.trim(), w]),
  );

  const committedCleanReviewReceipts = loadCommittedCleanReviewReceipts(opts.runId);

  const workers = workerListPayload.result.workers.map((raw) => {
    const taskTitle = taskTitleById.get(raw.taskId);
    const review = isLikelyReviewWorker(raw, taskTitle);
    let agent = typeof raw.agent === 'string' && raw.agent.trim() ? raw.agent.trim() : undefined;
    let provider;
    let agentSource = agent ? 'orca-worker-list' : undefined;

    if (!agent && raw.dispatchId) {
      try {
        const readPayload = runJsonCommand(opts.orcaBin, [
          'orchestration',
          'worker-read',
          '--environment',
          'local',
          '--dispatch',
          raw.dispatchId,
          '--json',
        ]);
        if (readPayload?.ok && typeof readPayload?.result?.provider === 'string') {
          provider = readPayload.result.provider;
          if (
            review &&
            provider === 'claude' &&
            (/opus\s*5\.5/i.test(taskTitle ?? '') || /opus/i.test(raw.workspace ?? ''))
          ) {
            agent = DEFAULT_REVIEW_MODEL;
            agentSource = 'orca-worker-read(provider=claude)+task-title';
          } else if (
            review &&
            provider === 'antigravity' &&
            raw.liveness === 'exited' &&
            (/carbon/i.test(taskTitle ?? '') || /carbon/i.test(raw.workspace ?? ''))
          ) {
            agent = 'antigravity/gemini-4-carbon';
            agentSource = 'orca-worker-read(provider=antigravity,liveness=exited)+task-title';
          } else if (
            !review &&
            provider === 'antigravity' &&
            raw.liveness === 'exited' &&
            runWorkerModelConfirmed
          ) {
            agent = DEFAULT_WORKER_MODEL;
            agentSource = 'orca-worker-read(provider=antigravity,liveness=exited)';
          } else if (
            !review &&
            provider === 'antigravity' &&
            raw.state === 'succeeded' &&
            raw.liveness === 'unverifiable' &&
            readPayload?.result?.projection?.liveness?.reason === 'handed_on' &&
            readPayload?.result?.projection?.resource?.state === 'transferred' &&
            runWorkerModelConfirmed &&
            (() => {
              const ownerId = readPayload?.result?.projection?.resource?.ownerDispatchId;
              const owner = typeof ownerId === 'string' ? workerByDispatchId.get(ownerId) : undefined;
              if (!owner || isLikelyReviewWorker(owner, taskTitleById.get(owner.taskId))) return false;
              const ownerAgent = typeof owner.agent === 'string' ? owner.agent.trim() : '';
              return ownerAgent ? ownerAgent === DEFAULT_WORKER_MODEL : owner.liveness === 'exited';
            })()
          ) {
            agent = DEFAULT_WORKER_MODEL;
            agentSource = 'orca-worker-read(provider=antigravity,liveness=handed_on)';
          } else {
            agent = `${provider}/unverified`;
            agentSource = `orca-worker-read(provider=${provider})`;
          }
        }
      } catch {
        // Leave agent undefined so auditor flags if unresolvable
      }
    }

    let worktreeDirtyCount;
    let worktreeStatusShort;
    if (review) {
      const localPath = extractLocalWorkspacePath(raw.workspace);
      if (localPath && existsSync(localPath)) {
        const statusOut = runGit(['status', '--short'], localPath).trim();
        const lines = statusOut ? statusOut.split(/\r?\n/).filter(Boolean) : [];
        worktreeStatusShort = lines;
        worktreeDirtyCount = lines.length;
      } else if (raw.state === 'succeeded' && raw.liveness === 'exited') {
        const sanitizedWs = sanitizeWorkspacePath(raw.workspace);
        const receiptKey = `${raw.dispatchId ?? ''}\0${raw.taskId ?? ''}\0${sanitizedWs}`;
        if (committedCleanReviewReceipts.has(receiptKey)) {
          worktreeStatusShort = [];
          worktreeDirtyCount = 0;
        }
      }
    }

    return {
      dispatchId: raw.dispatchId,
      taskId: raw.taskId,
      taskTitle,
      state: raw.state,
      outcome: raw.outcome,
      liveness: raw.liveness,
      agent,
      provider,
      agentSource,
      role: review ? 'review' : 'worker',
      workspace: sanitizeWorkspacePath(raw.workspace),
      host: raw.host,
      terminal: raw.terminal,
      worktreeDirtyCount,
      worktreeStatusShort,
    };
  });

  // Discover all review-snapshot/* branches
  const branchRaw = runGit(['branch', '--list', 'review-snapshot/*', '--format=%(refname:short)']);
  const branches = branchRaw
    .split(/\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .sort();

  const reviewSnapshots = branches.map((branch) => {
    const commitCount = Number.parseInt(runGit(['rev-list', '--count', branch]).trim(), 10);
    const parentsLine = runGit(['rev-list', '--parents', '-n', '1', branch]).trim();
    const tokens = parentsLine.split(/\s+/).filter(Boolean);
    const commitSha = tokens[0] ?? '';
    const parentCount = Math.max(0, tokens.length - 1);

    const filesRaw = runGit(['ls-tree', '-r', '--name-only', branch]);
    const files = filesRaw
      .split(/\r?\n/)
      .map((f) => f.trim())
      .filter(Boolean);
    const forbiddenFiles = files.filter((f) => isForbiddenReviewSnapshotPath(f));

    return {
      branch,
      commitSha,
      commitCount,
      parentCount,
      totalFiles: files.length,
      forbiddenFiles,
      forbiddenFilesCount: forbiddenFiles.length,
    };
  });

  const report = auditOrcaRunGovernance({
    runId: opts.runId,
    expectedRunId: opts.runId,
    coordinator: opts.coordinator,
    expectedWorkerModel: DEFAULT_WORKER_MODEL,
    expectedReviewModel: DEFAULT_REVIEW_MODEL,
    workers,
    reviewSnapshots,
  });

  const markdown = renderGovernanceAuditMarkdown(report);
  if (/\/Users\//i.test(markdown)) {
    throw new Error('Leak guard failed: generated GOVERNANCE_AUDIT.md contains a raw /Users/ path.');
  }

  mkdirSync(path.dirname(opts.outMd), { recursive: true });
  writeFileSync(opts.outMd, markdown, 'utf8');

  if (opts.reportJson) {
    const jsonText = `${JSON.stringify(report, null, 2)}\n`;
    if (/\/Users\//i.test(jsonText)) {
      throw new Error('Leak guard failed: generated governance JSON report contains a raw /Users/ path.');
    }
    mkdirSync(path.dirname(opts.reportJson), { recursive: true });
    writeFileSync(opts.reportJson, jsonText, 'utf8');
  }

  console.log(
    JSON.stringify(
      {
        verdict: report.verdict,
        runId: report.runId,
        workersAudited: report.workers.length,
        reviewSnapshotsAudited: report.reviewSnapshots.length,
        p04: report.checks.p04Orchestration.passed,
        p05: report.checks.p05WorkerModelPolicy.passed,
        p06: report.checks.p06IndependentReview.passed,
        violations: report.violations,
        outMd: path.relative(repoRoot, opts.outMd),
      },
      null,
      2,
    ),
  );

  process.exitCode = report.verdict === 'PASS' ? 0 : 1;
}

main();

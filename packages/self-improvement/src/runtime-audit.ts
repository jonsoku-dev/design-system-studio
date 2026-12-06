export interface OrcaWorkerReceipt {
  dispatchId: string;
  taskId: string;
  taskTitle?: string;
  state?: string;
  outcome?: string;
  liveness?: string;
  agent?: string;
  provider?: string;
  agentSource?: string;
  role?: 'worker' | 'review';
  workspace?: string;
  host?: string;
  terminal?: string;
  worktreeDirtyCount?: number;
  worktreeStatusShort?: string[];
}

export interface ReviewSnapshotEvidence {
  branch: string;
  commitSha?: string;
  commitCount: number;
  parentCount: number;
  totalFiles: number;
  forbiddenFiles: string[];
  forbiddenFilesCount: number;
}

export interface OrcaGovernanceAuditInput {
  runId: string;
  coordinator: string;
  expectedRunId?: string;
  expectedWorkerModel?: string;
  expectedReviewModel?: string;
  allowedSupplementalReviewModels?: readonly string[];
  workers: readonly OrcaWorkerReceipt[];
  reviewSnapshots: readonly ReviewSnapshotEvidence[];
  auditedAt?: string;
}

export interface SanitizedWorkerAuditRow {
  dispatchId: string;
  taskId: string;
  taskTitle?: string;
  role: 'worker' | 'review';
  agent: string;
  provider?: string;
  agentSource?: string;
  state?: string;
  outcome?: string;
  workspace: string;
  worktreeDirtyCount?: number;
  compliant: boolean;
  reason?: string;
}

export interface OrcaGovernanceAuditReport {
  verdict: 'PASS' | 'FAIL';
  auditedAt: string;
  runId: string;
  coordinator: string;
  expectedWorkerModel: string;
  expectedReviewModel: string;
  checks: {
    p04Orchestration: {
      passed: boolean;
      coordinatorDeclared: boolean;
      validRunId: boolean;
      workerCount: number;
      details: string;
    };
    p05WorkerModelPolicy: {
      passed: boolean;
      nonReviewWorkerCount: number;
      compliantCount: number;
      unauthorizedFallbackCount: number;
      unauthorizedWorkers: string[];
      details: string;
    };
    p06IndependentReview: {
      passed: boolean;
      reviewWorkerCount: number;
      distinctNonAntigravityModel: boolean;
      reviewModels: string[];
      reviewWorktreeClean: boolean;
      dirtyReviewWorkers: string[];
      orphanSnapshotCount: number;
      allSnapshotsOrphan: boolean;
      totalForbiddenFiles: number;
      details: string;
    };
  };
  workers: SanitizedWorkerAuditRow[];
  reviewSnapshots: ReviewSnapshotEvidence[];
  violations: string[];
}

export const DEFAULT_COORDINATOR_NAME = 'Antigravity Orchestrator (Neon)';
export const DEFAULT_WORKER_MODEL = 'antigravity/gemini-4-neon';
export const DEFAULT_REVIEW_MODEL = 'claude/claude-opus-5-5';
export const DEFAULT_SUPPLEMENTAL_REVIEW_MODELS: readonly string[] = Object.freeze([
  'antigravity/gemini-4-carbon',
]);

export const REVIEW_SNAPSHOT_FORBIDDEN_PATTERNS: readonly RegExp[] = Object.freeze([
  /^docs\/interview(\/|$)/,
  /^docs\/coverage(\/|$)/,
  /^graph(\/|$)/,
  /^\.audit(\/|$)/,
  /(^|\/)decisions\.tsv$/,
  /(^|\/)VERIFICATION_REPORT\.md$/,
  /^\.benchmark-workspace(\/|$)/,
]);

export function isForbiddenReviewSnapshotPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  return REVIEW_SNAPSHOT_FORBIDDEN_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function sanitizeWorkspacePath(rawPath: string | undefined): string {
  if (!rawPath || !rawPath.trim()) return '(unspecified)';
  let cleaned = rawPath.trim();
  const sepIdx = cleaned.indexOf('::');
  if (sepIdx !== -1) {
    cleaned = cleaned.slice(sepIdx + 2);
  }
  cleaned = cleaned.replace(/\\/g, '/');

  // Redact machine-local /Users/<name>/... or /home/<name>/... or C:/Users/<name>/...
  const workspacesIdx = cleaned.indexOf('/workspaces/');
  if (workspacesIdx !== -1) {
    return cleaned.slice(workspacesIdx + 1);
  }

  cleaned = cleaned
    .replace(/^\/Users\/[^/]+\//i, '<local>/')
    .replace(/^\/home\/[^/]+\//i, '<local>/')
    .replace(/^[A-Za-z]:\/Users\/[^/]+\//i, '<local>/');

  return cleaned;
}

function classifyWorkerRole(worker: OrcaWorkerReceipt): 'worker' | 'review' {
  if (worker.role === 'review' || worker.role === 'worker') {
    return worker.role;
  }
  const wsBase = sanitizeWorkspacePath(worker.workspace).split('/').pop() ?? '';
  const title = worker.taskTitle ?? '';
  if (
    /^review[-_]/i.test(wsBase) ||
    /\breview[-_]r\d+/i.test(wsBase) ||
    /\breview\b.*\b(opus|claude|carbon|cold|isolated|artifact)\b/i.test(title)
  ) {
    return 'review';
  }
  return 'worker';
}

export function auditOrcaRunGovernance(
  input: OrcaGovernanceAuditInput,
): OrcaGovernanceAuditReport {
  const auditedAt = input.auditedAt ?? new Date().toISOString();
  const expectedWorkerModel = input.expectedWorkerModel ?? DEFAULT_WORKER_MODEL;
  const expectedReviewModel = input.expectedReviewModel ?? DEFAULT_REVIEW_MODEL;
  const allowedSupplementalReviewModels = new Set(
    (input.allowedSupplementalReviewModels ?? DEFAULT_SUPPLEMENTAL_REVIEW_MODELS)
      .map((model) => model.trim())
      .filter((model) => model.length > 0 && model !== expectedWorkerModel),
  );
  const violations: string[] = [];

  // P04 checks
  const coordinatorDeclared = input.coordinator.trim() === DEFAULT_COORDINATOR_NAME;
  const validRunIdFormat = /^run_[a-z0-9]+$/i.test(input.runId.trim());
  const matchesExpectedRunId = input.expectedRunId
    ? input.runId.trim() === input.expectedRunId.trim()
    : true;
  const validRunId = validRunIdFormat && matchesExpectedRunId;
  const hasWorkers = input.workers.length > 0;
  const p04Passed = coordinatorDeclared && validRunId && hasWorkers;

  if (!coordinatorDeclared) {
    violations.push(
      `P04: Coordinator must be "${DEFAULT_COORDINATOR_NAME}", got "${input.coordinator}".`,
    );
  }
  if (!validRunId) {
    violations.push(`P04: Invalid or mismatched Orca runId "${input.runId}".`);
  }
  if (!hasWorkers) {
    violations.push('P04: Orca run has zero worker receipts.');
  }

  // Classify & audit each worker receipt
  const sanitizedWorkers: SanitizedWorkerAuditRow[] = [];
  const nonReviewWorkers: SanitizedWorkerAuditRow[] = [];
  const reviewWorkers: SanitizedWorkerAuditRow[] = [];
  const unauthorizedWorkers: string[] = [];
  const dirtyReviewWorkers: string[] = [];

  for (const raw of input.workers) {
    const role = classifyWorkerRole(raw);
    const agent = (raw.agent ?? '').trim();
    const workspace = sanitizeWorkspacePath(raw.workspace);
    let compliant = true;
    let reason: string | undefined;

    if (role === 'worker') {
      if (agent !== expectedWorkerModel) {
        compliant = false;
        reason = `Expected "${expectedWorkerModel}", got "${agent || '(missing)'}".`;
        unauthorizedWorkers.push(`${raw.dispatchId} (${workspace}: ${agent || 'missing'})`);
      }
    } else {
      const isPrimaryReviewModel =
        agent.length > 0 &&
        !agent.toLowerCase().startsWith('antigravity/') &&
        agent !== expectedWorkerModel &&
        (!expectedReviewModel || agent === expectedReviewModel);
      const isSupplementalReviewModel =
        agent.length > 0 &&
        agent !== expectedWorkerModel &&
        allowedSupplementalReviewModels.has(agent);
      const isAllowedReviewModel = isPrimaryReviewModel || isSupplementalReviewModel;
      const dirtyCount = raw.worktreeDirtyCount ?? (raw.worktreeStatusShort?.length ?? 0);
      const isCleanWorktree =
        raw.worktreeDirtyCount !== undefined
          ? raw.worktreeDirtyCount === 0
          : raw.worktreeStatusShort !== undefined
            ? raw.worktreeStatusShort.length === 0
            : false;

      if (!isAllowedReviewModel) {
        compliant = false;
        const supplementalNote =
          allowedSupplementalReviewModels.size > 0
            ? ` (or supplemental read-only model ${[...allowedSupplementalReviewModels].join(', ')})`
            : '';
        reason = `Review worker must use distinct non-Antigravity model "${expectedReviewModel}"${supplementalNote} and never dev model "${expectedWorkerModel}", got "${agent || '(missing)'}".`;
      } else if (!isCleanWorktree) {
        compliant = false;
        reason = `Review worktree is not verified clean (dirtyCount=${dirtyCount}).`;
        dirtyReviewWorkers.push(`${raw.dispatchId} (${workspace})`);
      }
    }

    const row: SanitizedWorkerAuditRow = {
      dispatchId: raw.dispatchId,
      taskId: raw.taskId,
      taskTitle: raw.taskTitle,
      role,
      agent: agent || '(missing)',
      provider: raw.provider,
      agentSource: raw.agentSource,
      state: raw.state,
      outcome: raw.outcome,
      workspace,
      worktreeDirtyCount: raw.worktreeDirtyCount,
      compliant,
      reason,
    };

    sanitizedWorkers.push(row);
    if (role === 'worker') nonReviewWorkers.push(row);
    else reviewWorkers.push(row);
  }

  // P05 checks
  const p05Passed = nonReviewWorkers.length > 0 && unauthorizedWorkers.length === 0;
  if (nonReviewWorkers.length === 0) {
    violations.push('P05: No non-review implementation/test/fix/packaging worker receipts found.');
  }
  if (unauthorizedWorkers.length > 0) {
    violations.push(
      `P05: Unauthorized worker model fallback(s) detected: ${unauthorizedWorkers.join(', ')}.`,
    );
  }

  // P06 / Q47 / Q64 checks
  const isPrimaryReviewAgent = (agent: string): boolean =>
    agent !== '(missing)' &&
    !agent.toLowerCase().startsWith('antigravity/') &&
    agent !== expectedWorkerModel &&
    (!expectedReviewModel || agent === expectedReviewModel);
  const isSupplementalReviewAgent = (agent: string): boolean =>
    agent !== '(missing)' &&
    agent !== expectedWorkerModel &&
    allowedSupplementalReviewModels.has(agent);

  const hasPrimaryNonAntigravityReviewer = reviewWorkers.some((w) =>
    isPrimaryReviewAgent(w.agent),
  );
  const allReviewersUseAllowedModels =
    reviewWorkers.length > 0 &&
    reviewWorkers.every(
      (w) => isPrimaryReviewAgent(w.agent) || isSupplementalReviewAgent(w.agent),
    );
  const distinctNonAntigravityModel =
    hasPrimaryNonAntigravityReviewer && allReviewersUseAllowedModels;
  const reviewWorktreeClean =
    reviewWorkers.length > 0 &&
    dirtyReviewWorkers.length === 0 &&
    reviewWorkers.every((w) => w.worktreeDirtyCount === 0);

  const orphanSnapshots = input.reviewSnapshots;
  const allSnapshotsOrphan =
    orphanSnapshots.length > 0 &&
    orphanSnapshots.every((s) => s.parentCount === 0 && s.commitCount === 1);
  const totalForbiddenFiles = orphanSnapshots.reduce(
    (sum, s) => sum + Math.max(s.forbiddenFilesCount, s.forbiddenFiles.length),
    0,
  );

  if (reviewWorkers.length === 0) {
    violations.push('P06/Q47/Q64: No independent cold review worker receipt found.');
  }
  if (reviewWorkers.length > 0 && !distinctNonAntigravityModel) {
    if (!hasPrimaryNonAntigravityReviewer) {
      violations.push(
        `P06/Q47/Q64: Missing required independent non-Antigravity reviewer using "${expectedReviewModel}" (supplemental models cannot replace the primary reviewer).`,
      );
    } else {
      violations.push(
        `P06/Q47/Q64: Review worker(s) failed distinct review model check (expected "${expectedReviewModel}" and optional supplemental models only; dev model "${expectedWorkerModel}" is forbidden).`,
      );
    }
  }
  if (reviewWorkers.length > 0 && !reviewWorktreeClean) {
    violations.push(
      `P06/Q47/Q64: Independent review worktree(s) not verified clean (0 tracked file writes required).`,
    );
  }
  if (orphanSnapshots.length === 0) {
    violations.push('P06/Q47/Q64: No review-snapshot/* orphan branch evidence provided.');
  } else {
    if (!allSnapshotsOrphan) {
      violations.push(
        'P06/Q47/Q64: One or more review-snapshot/* branches are not single-commit orphans (parentCount === 0, commitCount === 1).',
      );
    }
    if (totalForbiddenFiles > 0) {
      violations.push(
        `P06/Q47/Q64: ${totalForbiddenFiles} forbidden file(s) leaked into review-snapshot/* branch(es).`,
      );
    }
  }

  const p06Passed =
    reviewWorkers.length > 0 &&
    distinctNonAntigravityModel &&
    reviewWorktreeClean &&
    allSnapshotsOrphan &&
    totalForbiddenFiles === 0;

  const verdict: 'PASS' | 'FAIL' =
    p04Passed && p05Passed && p06Passed && violations.length === 0 ? 'PASS' : 'FAIL';

  return {
    verdict,
    auditedAt,
    runId: input.runId.trim(),
    coordinator: input.coordinator.trim(),
    expectedWorkerModel,
    expectedReviewModel,
    checks: {
      p04Orchestration: {
        passed: p04Passed,
        coordinatorDeclared,
        validRunId,
        workerCount: input.workers.length,
        details: p04Passed
          ? `Coordinator "${input.coordinator.trim()}" verified with run ${input.runId.trim()} and ${input.workers.length} worker receipt(s).`
          : 'P04 orchestration requirements not satisfied.',
      },
      p05WorkerModelPolicy: {
        passed: p05Passed,
        nonReviewWorkerCount: nonReviewWorkers.length,
        compliantCount: nonReviewWorkers.filter((w) => w.compliant).length,
        unauthorizedFallbackCount: unauthorizedWorkers.length,
        unauthorizedWorkers,
        details: p05Passed
          ? `All ${nonReviewWorkers.length} non-review worker receipts used ${expectedWorkerModel} (0 unauthorized fallbacks).`
          : `${unauthorizedWorkers.length} non-review worker(s) violated ${expectedWorkerModel} policy.`,
      },
      p06IndependentReview: {
        passed: p06Passed,
        reviewWorkerCount: reviewWorkers.length,
        distinctNonAntigravityModel,
        reviewModels: [...new Set(reviewWorkers.map((w) => w.agent))],
        reviewWorktreeClean,
        dirtyReviewWorkers,
        orphanSnapshotCount: orphanSnapshots.length,
        allSnapshotsOrphan,
        totalForbiddenFiles,
        details: p06Passed
          ? `${reviewWorkers.length} independent review worker(s) on ${[...new Set(reviewWorkers.map((w) => w.agent))].join(', ')} with ${orphanSnapshots.length} verified orphan snapshot(s) (0 parents, 0 forbidden files, 0 worktree writes).`
          : 'P06/Q47/Q64 independent review isolation requirements not satisfied.',
      },
    },
    workers: sanitizedWorkers,
    reviewSnapshots: orphanSnapshots.map((s) => ({
      ...s,
      forbiddenFiles: [...s.forbiddenFiles],
    })),
    violations,
  };
}

export function renderGovernanceAuditMarkdown(report: OrcaGovernanceAuditReport): string {
  const lines: string[] = [
    '# Runtime Governance & Model-Policy Audit Report (P04 / P05 / P06 / Q47 / Q64)',
    '',
    `- **Verdict**: \`${report.verdict}\``,
    `- **Audited At**: \`${report.auditedAt}\``,
    `- **Orca Run ID**: \`${report.runId}\``,
    `- **Coordinator**: ${report.coordinator}`,
    `- **Worker Model Policy (P05)**: \`${report.expectedWorkerModel}\``,
    `- **Independent Review Model Policy (P06)**: \`${report.expectedReviewModel}\``,
    '',
    '## Policy Check Summary',
    '',
    '| Policy | Status | Details |',
    '| :--- | :--- | :--- |',
    `| P04 Orca Orchestration | **${report.checks.p04Orchestration.passed ? 'PASS' : 'FAIL'}** | ${report.checks.p04Orchestration.details} |`,
    `| P05 Worker Model Policy | **${report.checks.p05WorkerModelPolicy.passed ? 'PASS' : 'FAIL'}** | ${report.checks.p05WorkerModelPolicy.details} |`,
    `| P06 / Q47 / Q64 Independent Cold Review | **${report.checks.p06IndependentReview.passed ? 'PASS' : 'FAIL'}** | ${report.checks.p06IndependentReview.details} |`,
    '',
    '## Orphan Review Snapshot Isolation (`review-snapshot/*`)',
    '',
    '| Branch | Commit Count | Parent Count | Total Files | Forbidden Files | Status |',
    '| :--- | ---: | ---: | ---: | ---: | :--- |',
  ];

  for (const snap of report.reviewSnapshots) {
    const ok = snap.commitCount === 1 && snap.parentCount === 0 && snap.forbiddenFilesCount === 0;
    lines.push(
      `| \`${snap.branch}\` | ${snap.commitCount} | ${snap.parentCount} | ${snap.totalFiles} | ${snap.forbiddenFilesCount} | **${ok ? 'PASS' : 'FAIL'}** |`,
    );
  }

  lines.push(
    '',
    '## Orca Worker Receipts (Sanitized Paths)',
    '',
    '| Dispatch ID | Task ID | Role | Model / Agent | Evidence Source | State | Workspace | Clean / Compliant |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
  );

  for (const w of report.workers) {
    const cleanText =
      w.role === 'review'
        ? `dirty=${w.worktreeDirtyCount ?? 'unknown'}, ${w.compliant ? 'PASS' : 'FAIL'}`
        : w.compliant
          ? 'PASS'
          : 'FAIL';
    lines.push(
      `| \`${w.dispatchId}\` | \`${w.taskId}\` | ${w.role} | \`${w.agent}\` | ${w.agentSource ?? 'receipt'} | ${w.state ?? '-'} | \`${sanitizeWorkspacePath(w.workspace)}\` | **${cleanText}** |`,
    );
  }

  if (report.violations.length > 0) {
    lines.push('', '## Violations', '');
    for (const v of report.violations) {
      lines.push(`- ${v}`);
    }
  } else {
    lines.push('', '## Violations', '', '- None (0 policy violations detected).');
  }

  lines.push('');
  return lines.join('\n');
}

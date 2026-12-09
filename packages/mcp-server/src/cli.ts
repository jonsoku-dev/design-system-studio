import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { isDisallowedApprover } from '@dss/core-graph';
import type { FigmaPermissionPolicy } from '@dss/integrations';
import type { StudioModuleLoader } from './runtime-paths.js';
import { createMcpServer, MCP_SERVER_NAME, MCP_SERVER_VERSION, runMcpStdio } from './server.js';
import { issueHumanApprovalToken, issueHumanPublishToken } from './state.js';

const ALLOWED_Q62_STATUSES: ReadonlySet<string> = new Set([
  'approved',
  'rejected',
  'on_hold',
  'discussing',
  'needs_improvement',
  'pending',
]);

export interface ParsedCliArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const stripped = token.slice(2);
      const eqIdx = stripped.indexOf('=');
      if (eqIdx !== -1) {
        flags[stripped.slice(0, eqIdx)] = stripped.slice(eqIdx + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          flags[stripped] = next;
          i += 1;
        } else {
          flags[stripped] = true;
        }
      }
    } else if (token === '-h') {
      flags['help'] = true;
    } else if (token === '-v') {
      flags['version'] = true;
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

function getStringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
}

function getNumberFlag(flags: Record<string, string | boolean>, key: string): number | undefined {
  const str = getStringFlag(flags, key);
  if (!str) return undefined;
  const num = Number(str);
  return Number.isFinite(num) ? num : undefined;
}

function getBoolFlag(flags: Record<string, string | boolean>, key: string): boolean {
  const val = flags[key];
  if (val === true) return true;
  if (typeof val === 'string') return val.toLowerCase() === 'true' || val === '1';
  return false;
}

function formatHelpText(): string {
  return [
    `${MCP_SERVER_NAME} CLI v${MCP_SERVER_VERSION}`,
    '',
    'Usage:',
    '  dss <command> [subcommand] [options]',
    '',
    'Commands:',
    '  mcp                                   Start JSON-RPC 2.0 MCP server over stdio',
    '  studio [--port N] [--host H] [--once] Start local Design System Studio workbench',
    '  directions --prompt "..."             Generate 3 distinct design direction prototypes',
    '  generate --prompt "..." [--scale S]   Generate full Design System bundle',
    '  audit --project-dir DIR --spec FILE   Audit project code against a DesignSystemSpec',
    '  extract --project-dir DIR [--out F]   Extract draft tokens/components from codebase',
    '  anti-slop <audit|fix>                 Run 67-check Anti-Slop craft audit or dry-run safe fixer',
    '  design-md <generate|validate>         Generate or validate a concrete DESIGN.md contract',
    '  triage [--mode license|skill|both]    Run 7-tier license compliance & skill install risk triage',
    '  npm-publish <prepare|dry-run|publish> Prepare, dry-run plan (default), or opt-in publish npm package',
    '  graph <status|query|impact|consistency>  Inspect/check Triple-Graph SSOT',
    '  inherit <create|plan|apply> --child-id ID --spec FILE  Extend a shared base design system',
    '  benchmark <list|compare|register>     Query, compare, or register UI library benchmarks',
    '  figma <sync|resolve>                  Run permission-gated Figma Flow sync or resolve conflicts',
    '  improve <scan|report|decide|metrics>  Run self-improvement loop, review reports, or track metrics',
    '  improve-schedule <status|record|run|history>  Manage in-process Q63 TriggerScheduler & JSONL history',
    '  cohort-eval --input-json FILE         Run Q66 multi-version longitudinal cohort evaluation',
    '  governance-audit [--input-json FILE]  Audit P04/P05/P06/Q47/Q64 Orca runtime governance receipts',
    '  version                               Print CLI/MCP server version',
    '  help                                  Show this help message',
    '',
    'Global Options:',
    '  --workspace <dir>                     Workspace root directory (env: DSS_WORKSPACE)',
    '  --knowledge-dir <dir>                 Knowledge catalog directory (env: DSS_KNOWLEDGE_DIR)',
    '  --state-dir <dir>                     Local runtime state directory (env: DSS_STATE_DIR)',
  ].join('\n');
}

export interface RunCliOptions {
  stdout?: Writable;
  stderr?: Writable;
  stdin?: Readable;
  cwd?: string;
  studioLoader?: StudioModuleLoader;
  keepAlive?: boolean;
  isInteractiveTty?: boolean;
  interactiveConfirm?: (prompt: string) => Promise<boolean>;
}

function isInteractiveTtyPair(input: Readable, output: Writable): boolean {
  return Boolean(
    (input as { isTTY?: boolean }).isTTY === true && (output as { isTTY?: boolean }).isTTY === true,
  );
}

function writeOut(stream: Writable, text: string): void {
  stream.write(text.endsWith('\n') ? text : `${text}\n`);
}

function writeJson(stream: Writable, payload: unknown): void {
  writeOut(stream, JSON.stringify(payload, null, 2));
}

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
  options: RunCliOptions = {},
): Promise<number> {
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const stdin = options.stdin ?? process.stdin;
  const isTty = options.isInteractiveTty ?? isInteractiveTtyPair(stdin, stdout);

  const confirmYes = async (prompt: string): Promise<boolean> => {
    if (options.interactiveConfirm) return await options.interactiveConfirm(prompt);
    const rl = readline.createInterface({ input: stdin, output: stderr });
    try {
      const answer = await new Promise<string>((resolve) => {
        rl.question(prompt, resolve);
      });
      return answer.trim().toLowerCase() === 'yes';
    } finally {
      rl.close();
    }
  };
  const { positionals, flags } = parseCliArgs(argv);

  const command = positionals[0] ?? (getBoolFlag(flags, 'version') ? 'version' : 'help');

  if (command === 'help' || getBoolFlag(flags, 'help')) {
    writeOut(stdout, formatHelpText());
    return 0;
  }

  if (command === 'version') {
    writeOut(stdout, `${MCP_SERVER_NAME} ${MCP_SERVER_VERSION}`);
    return 0;
  }

  const workspaceRoot = getStringFlag(flags, 'workspace');
  const knowledgeDir = getStringFlag(flags, 'knowledge-dir');
  const stateDir = getStringFlag(flags, 'state-dir');

  if (command === 'mcp') {
    const input = options.stdin ?? process.stdin;
    const { close } = runMcpStdio({
      workspaceRoot,
      knowledgeDir,
      stateDir,
      cwd: options.cwd,
      studioLoader: options.studioLoader,
      input,
      output: stdout,
      onError: (err) => {
        writeOut(stderr, `[mcp-server] ${err.message}`);
      },
    });

    await new Promise<void>((resolve) => {
      const done = (): void => {
        void close().finally(resolve);
      };
      input.once('end', done);
      input.once('close', done);
    });
    return 0;
  }

  const server = createMcpServer({
    workspaceRoot,
    knowledgeDir,
    stateDir,
    cwd: options.cwd,
    studioLoader: options.studioLoader,
  });

  const invokeTool = async (
    toolName: string,
    toolArgs: Record<string, unknown>,
  ): Promise<number> => {
    const res = await server.callTool(toolName, toolArgs);
    if (res.isError) {
      writeJson(stderr, res.structuredContent ?? { error: res.content[0]?.text ?? 'Tool error' });
      return 1;
    }
    writeJson(stdout, res.structuredContent);
    return 0;
  };

  try {
    switch (command) {
      case 'studio': {
        const res = await server.callTool('dss_studio_start', {
          host: getStringFlag(flags, 'host'),
          port: getNumberFlag(flags, 'port'),
          projectDir: getStringFlag(flags, 'project-dir'),
          knowledgeDir,
        });
        if (res.isError) {
          writeJson(
            stderr,
            res.structuredContent ?? { error: res.content[0]?.text ?? 'Tool error' },
          );
          return 1;
        }
        writeOut(stdout, JSON.stringify(res.structuredContent));
        const operatorSecret = server.state.studioHandle?.operatorSecret;
        if (operatorSecret) {
          writeOut(
            stderr,
            `[dss studio] Operator secret (enter in Studio topbar for privileged actions): ${operatorSecret}`,
          );
        }
        const runOnce = getBoolFlag(flags, 'once') || options.keepAlive === false;
        if (!runOnce) {
          await new Promise<void>((resolve) => {
            const onSignal = (): void => {
              process.off('SIGINT', onSignal);
              process.off('SIGTERM', onSignal);
              resolve();
            };
            process.once('SIGINT', onSignal);
            process.once('SIGTERM', onSignal);
          });
        }
        return 0;
      }

      case 'directions': {
        const prompt = getStringFlag(flags, 'prompt') ?? positionals.slice(1).join(' ');
        if (!prompt) {
          writeOut(stderr, 'Error: directions requires --prompt "<description>".');
          return 1;
        }
        return await invokeTool('dss_propose_directions', {
          prompt,
          locale: getStringFlag(flags, 'locale'),
          domain: getStringFlag(flags, 'domain'),
          outDir: getStringFlag(flags, 'out-dir'),
        });
      }

      case 'generate': {
        const prompt = getStringFlag(flags, 'prompt') ?? positionals.slice(1).join(' ');
        if (!prompt) {
          writeOut(stderr, 'Error: generate requires --prompt "<description>".');
          return 1;
        }
        return await invokeTool('dss_generate_system', {
          prompt,
          scale: getStringFlag(flags, 'scale'),
          locale: getStringFlag(flags, 'locale'),
          domain: getStringFlag(flags, 'domain'),
          outDir: getStringFlag(flags, 'out-dir'),
        });
      }

      case 'audit': {
        const projectDir = getStringFlag(flags, 'project-dir');
        const specPath = getStringFlag(flags, 'spec');
        if (!projectDir || !specPath) {
          writeOut(stderr, 'Error: audit requires --project-dir <dir> and --spec <spec.json>.');
          return 1;
        }
        return await invokeTool('dss_audit_project', {
          projectDir,
          specPath,
        });
      }

      case 'extract': {
        const projectDir = getStringFlag(flags, 'project-dir');
        if (!projectDir) {
          writeOut(stderr, 'Error: extract requires --project-dir <dir>.');
          return 1;
        }
        return await invokeTool('dss_extract_codebase', {
          projectDir,
          outPath: getStringFlag(flags, 'out'),
        });
      }

      case 'graph': {
        const sub = positionals[1] ?? 'status';
        if (sub === 'status') {
          return await invokeTool('dss_graph_status', {
            scope: getStringFlag(flags, 'scope'),
            search: getStringFlag(flags, 'search'),
          });
        }
        if (sub === 'query') {
          const query = getStringFlag(flags, 'query') ?? positionals.slice(2).join(' ');
          return await invokeTool('dss_graph_query', {
            query: query || undefined,
            urn: getStringFlag(flags, 'urn'),
            sinceVersion: getStringFlag(flags, 'since-version'),
          });
        }
        if (sub === 'impact') {
          const urn = getStringFlag(flags, 'urn') ?? positionals[2];
          return await invokeTool('dss_graph_impact', {
            urn,
            maxDepth: getNumberFlag(flags, 'max-depth'),
            invalidate: getBoolFlag(flags, 'invalidate'),
          });
        }
        if (sub === 'consistency') {
          return await invokeTool('dss_graph_consistency', {
            strictImplementedDocs: getBoolFlag(flags, 'strict'),
          });
        }
        writeOut(
          stderr,
          `Error: unknown graph subcommand "${sub}". Use status|query|impact|consistency.`,
        );
        return 1;
      }

      case 'benchmark': {
        const sub = positionals[1] ?? 'list';
        if (sub === 'list' || sub === 'query') {
          return await invokeTool('dss_benchmark_query', {
            query: getStringFlag(flags, 'query') ?? positionals[2],
            kind: getStringFlag(flags, 'kind') ?? 'all',
            visibility: getStringFlag(flags, 'visibility'),
            limit: getNumberFlag(flags, 'limit'),
          });
        }
        if (sub === 'compare') {
          const component = getStringFlag(flags, 'component') ?? positionals[2];
          return await invokeTool('dss_benchmark_compare', {
            component,
          });
        }
        if (sub === 'register') {
          return await invokeTool('dss_benchmark_register', {
            slug: getStringFlag(flags, 'slug'),
            name: getStringFlag(flags, 'name'),
            sourceKind: getStringFlag(flags, 'source-kind') ?? 'github-repo',
            location: getStringFlag(flags, 'location'),
            visibility: getStringFlag(flags, 'visibility') ?? 'personal',
            license: getStringFlag(flags, 'license'),
            notes: getStringFlag(flags, 'notes'),
          });
        }
        writeOut(
          stderr,
          `Error: unknown benchmark subcommand "${sub}". Use list|compare|register.`,
        );
        return 1;
      }

      case 'figma': {
        const sub = positionals[1] ?? 'sync';
        if (sub === 'sync') {
          const policyRaw = getStringFlag(flags, 'policy-json');
          const batchRaw = getStringFlag(flags, 'batch-json');
          if (policyRaw) {
            server.state.figmaPolicy = JSON.parse(policyRaw) as FigmaPermissionPolicy;
          }
          return await invokeTool('dss_figma_sync', {
            mode: getStringFlag(flags, 'mode') ?? 'plan',
            specPath: getStringFlag(flags, 'spec'),
            fileKey: getStringFlag(flags, 'file-key'),
            pageId: getStringFlag(flags, 'page-id'),
            expectedRevision: getStringFlag(flags, 'expected-revision'),
            batch: batchRaw ? (JSON.parse(batchRaw) as Record<string, unknown>) : undefined,
          });
        }
        if (sub === 'resolve') {
          const mergeRaw = getStringFlag(flags, 'merge-json');
          return await invokeTool('dss_figma_resolve_conflict', {
            mergeId: getStringFlag(flags, 'merge-id'),
            mergeResult: mergeRaw ? (JSON.parse(mergeRaw) as Record<string, unknown>) : undefined,
            specPath: getStringFlag(flags, 'spec'),
            conflictId: getStringFlag(flags, 'conflict-id'),
            chosenValue: getStringFlag(flags, 'chosen-value'),
            chosenActor: getStringFlag(flags, 'chosen-actor') ?? 'cli-operator',
            rationale: getStringFlag(flags, 'rationale') ?? 'Resolved via CLI',
          });
        }
        writeOut(stderr, `Error: unknown figma subcommand "${sub}". Use sync|resolve.`);
        return 1;
      }

      case 'inherit': {
        const action = positionals[1];
        const list = (key: string): string[] | undefined =>
          getStringFlag(flags, key)
            ?.split(',')
            .map((item) => item.trim())
            .filter(Boolean);
        const overridesRaw = getStringFlag(flags, 'overrides-json');
        const toolArgs: Record<string, unknown> = {
          ...(overridesRaw ? (JSON.parse(overridesRaw) as Record<string, unknown>) : {}),
          action,
          childId: getStringFlag(flags, 'child-id'),
          name: getStringFlag(flags, 'name'),
          version: getStringFlag(flags, 'version'),
          specPath: getStringFlag(flags, 'spec'),
          protectedPaths: list('protect'),
          includePaths: list('include'),
          excludePaths: list('exclude'),
          acceptConflictingPaths: list('accept-conflicts'),
        };
        const decidedBy = getStringFlag(flags, 'decided-by') ?? '';
        if (action === 'apply' && decidedBy && !isDisallowedApprover(decidedBy) && isTty) {
          const planRes = await server.callTool('dss_inherit', { ...toolArgs, action: 'plan' });
          const plan = planRes.structuredContent as {
            breakingChanges?: Array<{ path: string }>;
            approval?: { reportId: string; contentHash: string };
          };
          const breakingPaths = plan.breakingChanges?.map((change) => change.path) ?? [];
          if (
            !planRes.isError &&
            plan.approval &&
            breakingPaths.length > 0 &&
            (await confirmYes(
              `Approve breaking upstream changes ${breakingPaths.join(', ')} for "${toolArgs['childId']}" as "${decidedBy}"? Type "yes" to proceed: `,
            ))
          ) {
            toolArgs['humanApprovalToken'] = issueHumanApprovalToken(server.state, {
              ...plan.approval,
              issuedTo: decidedBy,
            });
            toolArgs['decidedBy'] = decidedBy;
          }
        }
        return await invokeTool('dss_inherit', toolArgs);
      }

      case 'improve': {
        const sub = positionals[1] ?? 'scan';
        if (sub === 'scan') {
          const eventsRaw = getStringFlag(flags, 'events-json');
          return await invokeTool('dss_improve_scan', {
            trigger: getStringFlag(flags, 'trigger') ?? 'periodic',
            scope: getStringFlag(flags, 'scope') ?? 'plugin-self-improvement',
            projectId: getStringFlag(flags, 'project-id'),
            events: eventsRaw ? (JSON.parse(eventsRaw) as unknown[]) : undefined,
          });
        }
        if (sub === 'report') {
          return await invokeTool('dss_improve_report', {
            reportId: getStringFlag(flags, 'report-id') ?? positionals[2],
            status: getStringFlag(flags, 'status'),
          });
        }
        if (sub === 'decide') {
          const reportRaw = getStringFlag(flags, 'report-json');
          const reportId = getStringFlag(flags, 'report-id');
          const nextStatus = getStringFlag(flags, 'status') ?? getStringFlag(flags, 'next-status');
          const decidedBy = getStringFlag(flags, 'decided-by')?.trim() ?? '';
          let humanApprovalToken = getStringFlag(flags, 'human-token');
          if (
            !humanApprovalToken &&
            nextStatus &&
            ALLOWED_Q62_STATUSES.has(nextStatus) &&
            reportId &&
            !isDisallowedApprover(decidedBy) &&
            isTty
          ) {
            const confirmed = await confirmYes(
              `Confirm human decision "${nextStatus}" for report "${reportId}" as "${decidedBy}"? Type "yes" to proceed: `,
            );
            if (confirmed) {
              humanApprovalToken = issueHumanApprovalToken(server.state, {
                reportId,
                issuedTo: decidedBy,
              });
            }
          }
          return await invokeTool('dss_improve_decide', {
            reportId,
            report: reportRaw ? (JSON.parse(reportRaw) as Record<string, unknown>) : undefined,
            nextStatus,
            decidedBy,
            humanApprovalToken,
            note: getStringFlag(flags, 'note'),
          });
        }
        if (sub === 'metrics') {
          return await invokeTool('dss_metrics_trend', {
            action: getStringFlag(flags, 'action') ?? 'list',
            taskSetId: getStringFlag(flags, 'task-set-id'),
            baselineVersion: getStringFlag(flags, 'baseline-version'),
            candidateVersion: getStringFlag(flags, 'candidate-version'),
          });
        }
        writeOut(
          stderr,
          `Error: unknown improve subcommand "${sub}". Use scan|report|decide|metrics.`,
        );
        return 1;
      }

      case 'improve-schedule': {
        const sub = positionals[1] ?? 'status';
        const eventsRaw = getStringFlag(flags, 'events-json');
        return await invokeTool('dss_improve_schedule', {
          action: sub,
          trigger: getStringFlag(flags, 'trigger'),
          events: eventsRaw ? (JSON.parse(eventsRaw) as unknown[]) : undefined,
          cooldownMs: getNumberFlag(flags, 'cooldown-ms'),
          force: getBoolFlag(flags, 'force'),
          maxIterations: getNumberFlag(flags, 'max-iterations'),
          maxBudgetUnits: getNumberFlag(flags, 'max-budget-units'),
          maxWallMs: getNumberFlag(flags, 'max-wall-ms'),
          limit: getNumberFlag(flags, 'limit'),
          note: getStringFlag(flags, 'note'),
          historyPath: getStringFlag(flags, 'history-path'),
        });
      }

      case 'cohort-eval': {
        const inputJsonPath = getStringFlag(flags, 'input-json');
        let filePayload: Record<string, unknown> = {};
        if (inputJsonPath) {
          if (!existsSync(inputJsonPath)) {
            writeOut(stderr, `Error: cohort-eval input JSON not found: "${inputJsonPath}".`);
            return 1;
          }
          filePayload = JSON.parse(readFileSync(inputJsonPath, 'utf8')) as Record<string, unknown>;
        }
        const versionsRaw = getStringFlag(flags, 'versions-json');
        const tasksRaw = getStringFlag(flags, 'tasks-json');
        return await invokeTool('dss_cohort_eval', {
          taskSetId: getStringFlag(flags, 'task-set-id') ?? filePayload['taskSetId'],
          versions: versionsRaw ? (JSON.parse(versionsRaw) as unknown[]) : filePayload['versions'],
          tasks: tasksRaw ? (JSON.parse(tasksRaw) as unknown[]) : filePayload['tasks'],
          historyFilePath: getStringFlag(flags, 'history-file') ?? filePayload['historyFilePath'],
          qualityTolerance:
            getNumberFlag(flags, 'quality-tolerance') ?? filePayload['qualityTolerance'],
        });
      }

      case 'governance-audit': {
        const workersRaw = getStringFlag(flags, 'workers-json');
        const snapshotsRaw = getStringFlag(flags, 'snapshots-json');
        return await invokeTool('dss_governance_audit', {
          inputJsonPath: getStringFlag(flags, 'input-json'),
          runId: getStringFlag(flags, 'run-id') ?? getStringFlag(flags, 'run'),
          coordinator: getStringFlag(flags, 'coordinator'),
          expectedRunId: getStringFlag(flags, 'expected-run-id'),
          expectedWorkerModel: getStringFlag(flags, 'expected-worker-model'),
          expectedReviewModel: getStringFlag(flags, 'expected-review-model'),
          workers: workersRaw ? (JSON.parse(workersRaw) as unknown[]) : undefined,
          reviewSnapshots: snapshotsRaw ? (JSON.parse(snapshotsRaw) as unknown[]) : undefined,
        });
      }

      case 'anti-slop': {
        const sub = positionals[1] ?? 'audit';
        const readFlagFile = (key: string): string | undefined => {
          const p = getStringFlag(flags, key);
          if (!p) return undefined;
          return readFileSync(p, 'utf8');
        };
        const html = getStringFlag(flags, 'html') ?? readFlagFile('html-file');
        const css = getStringFlag(flags, 'css') ?? readFlagFile('css-file');
        const designMd = getStringFlag(flags, 'design-md') ?? readFlagFile('design-md-file');
        const archetype = getStringFlag(flags, 'archetype');
        if (sub === 'audit') {
          const evidenceRaw = getStringFlag(flags, 'evidence-json');
          const waiversRaw = getStringFlag(flags, 'waivers-json');
          return await invokeTool('dss_anti_slop_audit', {
            html,
            css,
            designMd,
            specPath: getStringFlag(flags, 'spec'),
            archetype,
            scope: getStringFlag(flags, 'scope'),
            target: getStringFlag(flags, 'target'),
            mode: getStringFlag(flags, 'mode') ?? 'after',
            strict: getBoolFlag(flags, 'strict'),
            evidence: evidenceRaw
              ? (JSON.parse(evidenceRaw) as Record<string, unknown>)
              : undefined,
            waivers: waiversRaw ? (JSON.parse(waiversRaw) as unknown[]) : undefined,
          });
        }
        if (sub === 'fix') {
          const dryRunFlag = flags['dry-run'];
          const dryRun =
            dryRunFlag === undefined
              ? true
              : typeof dryRunFlag === 'string'
                ? dryRunFlag.toLowerCase() !== 'false' && dryRunFlag !== '0'
                : Boolean(dryRunFlag);
          return await invokeTool('dss_anti_slop_fix', {
            html,
            css,
            designMd,
            archetype,
            dryRun,
            approved: getBoolFlag(flags, 'approved'),
          });
        }
        writeOut(stderr, `Error: unknown anti-slop subcommand "${sub}". Use audit|fix.`);
        return 1;
      }

      case 'design-md': {
        const sub = positionals[1] ?? 'generate';
        if (sub === 'generate') {
          return await invokeTool('dss_design_md', {
            action: 'generate',
            prompt: getStringFlag(flags, 'prompt'),
            domain: getStringFlag(flags, 'domain'),
            locale: getStringFlag(flags, 'locale'),
            archetype: getStringFlag(flags, 'archetype'),
            outPath: getStringFlag(flags, 'out') ?? getStringFlag(flags, 'out-path'),
          });
        }
        if (sub === 'validate') {
          return await invokeTool('dss_design_md', {
            action: 'validate',
            markdown: getStringFlag(flags, 'markdown'),
            filePath: getStringFlag(flags, 'file') ?? getStringFlag(flags, 'in') ?? positionals[2],
          });
        }
        writeOut(stderr, `Error: unknown design-md subcommand "${sub}". Use generate|validate.`);
        return 1;
      }

      case 'triage': {
        const readOpt = (key: string): string | undefined => {
          const p = getStringFlag(flags, key);
          return p ? readFileSync(p, 'utf8') : undefined;
        };
        return await invokeTool('dss_triage_ecosystem', {
          mode: getStringFlag(flags, 'mode'),
          name: getStringFlag(flags, 'name'),
          licenseField: getStringFlag(flags, 'license-field') ?? getStringFlag(flags, 'spdx'),
          licenseText: getStringFlag(flags, 'license-text') ?? readOpt('license-file'),
          readmeText: getStringFlag(flags, 'readme-text') ?? readOpt('readme-file'),
          pricingNotes: getStringFlag(flags, 'pricing-notes'),
          skillMarkdown: getStringFlag(flags, 'skill-markdown') ?? readOpt('skill-file'),
          skillPath: getStringFlag(flags, 'skill-path'),
        });
      }

      case 'npm-publish': {
        const sub = positionals[1] ?? 'dry-run';
        const bundleDir = getStringFlag(flags, 'bundle-dir') ?? positionals[2];
        if (!bundleDir) {
          writeOut(stderr, 'Error: npm-publish requires --bundle-dir <dir>.');
          return 1;
        }
        if (sub === 'prepare') {
          const packageName = getStringFlag(flags, 'package-name');
          const version = getStringFlag(flags, 'version');
          const visibility = getStringFlag(flags, 'visibility') as
            | 'public'
            | 'personal'
            | 'private'
            | undefined;
          const allowPublicPrivateOverride = getBoolFlag(flags, 'allow-public-private-override');
          const approvedBy = getStringFlag(flags, 'approved-by');
          const userExplicitlyApproved = getBoolFlag(flags, 'user-explicitly-approved');
          let confirmationToken =
            getStringFlag(flags, 'confirmation-token') ?? getStringFlag(flags, 'human-token');

          if (allowPublicPrivateOverride) {
            if (
              !confirmationToken &&
              userExplicitlyApproved &&
              approvedBy &&
              !isDisallowedApprover(approvedBy) &&
              isTty
            ) {
              const targetDesc = `${packageName ?? path.basename(bundleDir)}${version ? `@${version}` : ''} (prepare allowPublicPrivateOverride=true)`;
              const confirmed = await confirmYes(
                `Confirm private->public prepare override for ${targetDesc} as "${approvedBy}"? Type "yes" to proceed: `,
              );
              if (confirmed) {
                confirmationToken = issueHumanPublishToken(server.state, {
                  bundleDir: path.resolve(server.state.paths.workspaceRoot, bundleDir),
                  packageName,
                  version,
                  visibility,
                  allowPublicPrivateOverride: true,
                  issuedTo: approvedBy,
                });
              }
            }
          }

          return await invokeTool('dss_npm_publish', {
            action: 'prepare',
            bundleDir,
            packageName,
            version,
            visibility,
            allowPublicPrivateOverride: allowPublicPrivateOverride || undefined,
            userExplicitlyApproved: allowPublicPrivateOverride ? userExplicitlyApproved : undefined,
            approvedBy: allowPublicPrivateOverride ? approvedBy : undefined,
            confirmationToken: allowPublicPrivateOverride ? confirmationToken : undefined,
            skipCompile: getBoolFlag(flags, 'skip-compile'),
          });
        }
        if (sub === 'dry-run') {
          return await invokeTool('dss_npm_publish', {
            action: 'dry-run',
            bundleDir,
            packageName: getStringFlag(flags, 'package-name'),
            registry: getStringFlag(flags, 'registry'),
            access: getStringFlag(flags, 'access'),
            visibility: getStringFlag(flags, 'visibility'),
            allowPublicPrivateOverride: getBoolFlag(flags, 'allow-public-private-override'),
          });
        }
        if (sub === 'publish') {
          const approvedBy = getStringFlag(flags, 'approved-by');
          const packageName = getStringFlag(flags, 'package-name');
          const version = getStringFlag(flags, 'version');
          const registry = getStringFlag(flags, 'registry');
          const access = getStringFlag(flags, 'access') as 'public' | 'restricted' | undefined;
          const visibility = getStringFlag(flags, 'visibility') as
            | 'public'
            | 'personal'
            | 'private'
            | undefined;
          const allowPublicPrivateOverride = getBoolFlag(flags, 'allow-public-private-override');
          const dryRunFlag = flags['dry-run'];
          const dryRun =
            dryRunFlag === undefined
              ? !getBoolFlag(flags, 'execute')
              : typeof dryRunFlag === 'string'
                ? dryRunFlag.toLowerCase() !== 'false' && dryRunFlag !== '0'
                : Boolean(dryRunFlag);
          const userExplicitlyApproved = getBoolFlag(flags, 'user-explicitly-approved');
          let confirmationToken =
            getStringFlag(flags, 'confirmation-token') ?? getStringFlag(flags, 'human-token');

          if (
            !confirmationToken &&
            !dryRun &&
            userExplicitlyApproved &&
            approvedBy &&
            !isDisallowedApprover(approvedBy) &&
            isTty
          ) {
            const targetDesc = `${packageName ?? path.basename(bundleDir)}${version ? `@${version}` : ''} (access=${access ?? 'default'}${registry ? `, registry=${registry}` : ''})`;
            const confirmed = await confirmYes(
              `Confirm human npm publish of ${targetDesc} as "${approvedBy}"? Type "yes" to proceed: `,
            );
            if (confirmed) {
              confirmationToken = issueHumanPublishToken(server.state, {
                bundleDir: path.resolve(server.state.paths.workspaceRoot, bundleDir),
                packageName,
                version,
                access,
                registry,
                visibility,
                allowPublicPrivateOverride,
                issuedTo: approvedBy,
              });
            }
          }
          return await invokeTool('dss_npm_publish', {
            action: 'publish',
            bundleDir,
            packageName,
            version,
            registry,
            access,
            visibility,
            allowPublicPrivateOverride,
            dryRun,
            userExplicitlyApproved,
            approvedBy,
            confirmationToken,
          });
        }
        writeOut(
          stderr,
          `Error: unknown npm-publish subcommand "${sub}". Use prepare|dry-run|publish.`,
        );
        return 1;
      }

      default:
        writeOut(
          stderr,
          `Error: unknown command "${command}". Run "help" to see available commands.`,
        );
        return 1;
    }
  } finally {
    await server.close();
  }
}

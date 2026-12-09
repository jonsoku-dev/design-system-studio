#!/usr/bin/env node
import { parseCliArgs } from './cli.js';
import { runMcpStdio } from './server.js';

const { flags } = parseCliArgs(process.argv.slice(2));
const getStr = (k: string): string | undefined =>
  typeof flags[k] === 'string' && (flags[k] as string).trim().length > 0
    ? (flags[k] as string).trim()
    : undefined;

const { close } = runMcpStdio({
  workspaceRoot: getStr('workspace'),
  knowledgeDir: getStr('knowledge-dir'),
  stateDir: getStr('state-dir'),
  onError: (err) => {
    process.stderr.write(`[design-system-studio-mcp] ${err.message}\n`);
  },
});

const shutdown = (): void => {
  void close().finally(() => {
    process.exit(0);
  });
};

process.stdin.once('end', shutdown);
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

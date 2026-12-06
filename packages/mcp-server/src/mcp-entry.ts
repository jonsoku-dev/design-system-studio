#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCliArgs } from './cli.js';
import { runMcpStdio } from './server.js';

function startFromArgs(argv: readonly string[]): void {
  const { flags } = parseCliArgs(argv);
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
}

function isDirectEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(entry));
  } catch {
    return fileURLToPath(import.meta.url) === path.resolve(entry);
  }
}

if (isDirectEntry()) {
  startFromArgs(process.argv.slice(2));
}

#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const run = (command, args) => {
  const { status } = spawnSync(command, args, { stdio: 'inherit' });
  if (status !== 0) {
    console.error(
      `\n[release] "${command} ${args.join(' ')}" failed. Nothing was committed or tagged.`,
    );
    process.exit(status ?? 1);
  }
};
const read = (args) => spawnSync('git', args, { encoding: 'utf8' }).stdout.trim();

const options = process.argv.slice(2);
if (options.includes('--dry-run')) {
  run('pnpm', ['exec', 'commit-and-tag-version', ...options]);
  process.exit();
}
if (read(['branch', '--show-current']) !== 'main' || read(['status', '--porcelain'])) {
  console.error('[release] Run this on main with no uncommitted changes.');
  process.exit(1);
}

run('pnpm', ['exec', 'commit-and-tag-version', '--skip.commit', '--skip.tag', ...options]);
for (const script of ['build', 'typecheck', 'graph:sync', 'verify:all', 'graph:check'])
  run('pnpm', ['run', script]);
run('git', ['add', '--all']);
run('pnpm', ['exec', 'commit-and-tag-version', '--skip.bump', '--skip.changelog', '--commit-all']);

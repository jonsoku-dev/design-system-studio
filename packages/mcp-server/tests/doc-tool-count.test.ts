import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createToolRegistry } from '../src/tools.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const DOCS_THAT_COUNT_TOOLS: Array<[file: string, pattern: RegExp]> = [
  ['AGENTS.md', /(\d+) MCP tools/g],
  ['docs/architecture/ARCHITECTURE.md', /\((\d+) (?:MCP )?tools/g],
  ['plugins/claude/INSTALL_CLAUDE.ko.md', /(\d+)개 MCP 도구/g],
  ['plugins/codex/INSTALL_CODEX.ko.md', /(\d+)개 MCP 도구/g],
  ['plugins/claude/skills/design-system-studio/SKILL.md', /\((\d+) total\)/g],
  ['plugins/codex/skills/design-system-studio/SKILL.md', /\((\d+) total\)/g],
];

describe('documented MCP tool count', () => {
  const actual = createToolRegistry().size;

  it.each(DOCS_THAT_COUNT_TOOLS)('%s states the real tool count', (file, pattern) => {
    const counts = [...readFileSync(path.join(repoRoot, file), 'utf8').matchAll(pattern)].map(
      (match) => Number(match[1]),
    );
    expect(counts.length).toBeGreaterThan(0);
    expect(counts).toEqual(counts.map(() => actual));
  });
});

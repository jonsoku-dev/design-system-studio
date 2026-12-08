#!/usr/bin/env node
// Writes the tool reference from the MCP server itself. Run `pnpm run build` in the repository root first.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMcpServer } from '../../packages/mcp-server/dist/index.js';

const workspaceRoot = mkdtempSync(path.join(os.tmpdir(), 'dss-docs-'));
const server = createMcpServer({ workspaceRoot });
const tools = server.listTools();
await server.close();
rmSync(workspaceRoot, { recursive: true, force: true });

// The source cites internal decision IDs such as (Q30) or "Q62 ApprovalReports".
const text = (value) =>
  value
    .replace(/ \((?:[PQ]\d+[-/–, ]*)+\)/g, '')
    .replace(/\b[PQ]\d+(?:[-/–][PQ]\d+)* /g, '')
    .replace(/[<>{}|]/g, (char) => `&#${char.charCodeAt(0)};`);

const type = ({ type, enum: values }) =>
  values ? values.map((value) => `\`${value}\``).join(', ') : `${type ?? 'any'}`;

const sections = tools.map(({ name, description, annotations, inputSchema }) => {
  const access = [
    annotations.readOnlyHint ? 'read' : 'write',
    ...(annotations.openWorldHint ? ['network'] : []),
  ];
  const required = new Set(inputSchema.required);
  const parameters = Object.entries(inputSchema.properties ?? {}).map(
    ([parameter, schema]) =>
      `| \`${parameter}\` | ${type(schema)} | ${required.has(parameter) ? '✓' : ''} | ${text(schema.description ?? '')} |`,
  );
  return [
    `### \`${name}\``,
    `**Access:** ${access.map((item) => `\`${item}\``).join(', ')}`,
    text(description),
    parameters.length > 0 &&
      ['| Parameter | Type or values | Required | Description |', '| --- | --- | :-: | --- |']
        .concat(parameters)
        .join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
});

writeFileSync(
  new URL('../docs/reference/_mcp-tools.mdx', import.meta.url),
  `${sections.join('\n\n')}\n`,
);
console.log(`[website] Wrote ${tools.length} MCP tools.`);

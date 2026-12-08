const replaceOnce = (pattern) => ({
  readVersion: (contents) => contents.match(pattern)[2],
  writeVersion: (contents, value) => contents.replace(pattern, `$1${value}$3`),
});
const versionConstant = replaceOnce(/(MCP_SERVER_VERSION = ')([^']+)(')/);
const releaseDate = replaceOnce(/(DETERMINISTIC_ZIP_TIMESTAMP_ISO = ')([^T]+)(T)/);

module.exports = {
  bumpFiles: [
    'package.json',
    { filename: 'plugins/claude/.claude-plugin/plugin.json', type: 'json' },
    { filename: 'plugins/codex/.codex-plugin/plugin.json', type: 'json' },
    { filename: 'packages/mcp-server/src/server.ts', updater: versionConstant },
    {
      filename: 'packages/plugin-packager/src/zip-builder.ts',
      updater: {
        ...releaseDate,
        writeVersion: (contents) =>
          releaseDate.writeVersion(contents, new Date().toISOString().slice(0, 10)),
      },
    },
  ],
  header:
    '# 변경 이력\n\n커밋 기록에서 자동으로 만듭니다. 규칙은 [CONTRIBUTING.md](./CONTRIBUTING.md)에 있습니다.\n',
  types: [
    { type: 'feat', section: '새 기능' },
    { type: 'fix', section: '고친 문제' },
    { type: 'perf', section: '성능 개선' },
    { type: 'revert', section: '되돌린 변경' },
    ...['build', 'chore', 'ci', 'docs', 'refactor', 'style', 'test'].map((type) => ({
      type,
      hidden: true,
    })),
  ],
};

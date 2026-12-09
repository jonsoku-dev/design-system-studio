export const HARDENED_GIT_CONFIG_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  ['core.fsmonitor', 'false'],
  ['core.hooksPath', '/dev/null'],
  ['core.sshCommand', 'false'],
  ['core.editor', 'false'],
  ['core.pager', 'cat'],
  ['core.askPass', 'false'],
  ['core.gitProxy', 'false'],
  ['core.alternateRefsCommand', 'false'],
  ['credential.helper', ''],
  ['diff.external', ''],
  ['protocol.ext.allow', 'never'],
  ['protocol.allow', 'never'],
  ['protocol.file.allow', 'never'],
  ['protocol.ssh.allow', 'never'],
  ['protocol.http.allow', 'never'],
  ['protocol.https.allow', 'never'],
  ['submodule.recurse', 'false'],
  ['gpg.program', 'false'],
  ['gpg.ssh.program', 'false'],
  ['gpg.x509.program', 'false'],
];

export const HARDENED_GIT_ARGS: readonly string[] = [
  '--no-pager',
  ...HARDENED_GIT_CONFIG_ENTRIES.flatMap(([key, value]) => ['-c', `${key}=${value}`]),
];

export function buildHardenedGitEnv(
  configOverrides: Iterable<readonly [string, string]> = [],
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env['GIT_CONFIG'];
  delete env['GIT_CONFIG_COUNT'];
  for (const key of Object.keys(env)) {
    if (/^GIT_CONFIG_(?:KEY|VALUE)_/.test(key)) {
      delete env[key];
    }
  }
  env['GIT_CONFIG_NOSYSTEM'] = '1';
  env['GIT_CONFIG_GLOBAL'] = '/dev/null';
  env['GIT_TERMINAL_PROMPT'] = '0';
  env['GIT_NO_LAZY_FETCH'] = '1';
  env['GIT_ALLOW_PROTOCOL'] = '';
  env['GIT_SSH'] = 'false';
  env['GIT_SSH_COMMAND'] = 'false';
  env['GIT_ASKPASS'] = '';
  env['GIT_EXTERNAL_DIFF'] = '';
  env['GIT_PAGER'] = 'cat';
  env['GIT_ATTR_NOSYSTEM'] = '1';
  env['GIT_CONFIG_PARAMETERS'] = '';

  const entries = [...configOverrides];
  if (entries.length > 0) {
    env['GIT_CONFIG_COUNT'] = String(entries.length);
    for (let i = 0; i < entries.length; i += 1) {
      const [key, value] = entries[i]!;
      env[`GIT_CONFIG_KEY_${i}`] = key;
      env[`GIT_CONFIG_VALUE_${i}`] = value;
    }
  }

  return env;
}

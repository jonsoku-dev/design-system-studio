import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const releaseVersion = JSON.parse(
  readFileSync(path.join(rootDir, 'package.json'), 'utf8'),
).version;
export const releaseDistDir = path.join(rootDir, 'dist', 'releases', `v${releaseVersion}`);
export const releaseDocsDir = path.join(rootDir, 'docs', 'release', 'current');
export const archiveName = (host) => `design-system-studio-${host}-v${releaseVersion}.zip`;

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The release version. The root package.json is its only source; `pnpm run release` changes it. */
export const releaseVersion = JSON.parse(
  readFileSync(path.join(rootDir, 'package.json'), 'utf8'),
).version;
export const releaseDistDir = path.join(rootDir, 'dist', 'releases', `v${releaseVersion}`);
/** Documents of the latest release. Earlier ones are in the Git tags. */
export const releaseDocsDir = path.join(rootDir, 'docs', 'release', 'current');
export const archiveName = (host) => `design-system-studio-${host}-v${releaseVersion}.zip`;

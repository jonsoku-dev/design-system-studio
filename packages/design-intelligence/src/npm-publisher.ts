import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DesignSystemSpec } from '@dss/core-graph';
import { validateDesignMd } from './anti-slop.js';
import { slugify } from './types.js';

export interface NpmPublishCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type NpmPublishCommandRunner = (
  command: string,
  args: string[],
  cwd: string,
) => NpmPublishCommandResult;

export interface PrepareNpmPackageOptions {
  packageName?: string;
  version?: string;
  visibility?: 'public' | 'personal' | 'private';
  allowPublicPrivateOverride?: boolean;
  skipCompile?: boolean;
  compilerResolver?: (name: 'typescript' | 'esbuild') => unknown;
}

export interface PrepareNpmPackageResult {
  packageDir: string;
  packageName: string;
  version: string;
  compiled: boolean;
  compiledFiles: string[];
  tarballFiles: string[];
  privateLocked: true;
  compilerUsed: 'typescript-api' | 'esbuild-fallback' | 'none-compiler-required';
  diagnostics: string[];
  warnings: string[];
}

export interface PlanNpmPublishOptions {
  packageName?: string;
  registry?: string;
  access?: 'public' | 'restricted';
  allowPublicPrivateOverride?: boolean;
  visibility?: 'public' | 'personal' | 'private';
}

export interface PlanNpmPublishResult {
  readyToPublish: boolean;
  packageName: string;
  version: string;
  access: 'public' | 'restricted';
  registry: string;
  tarballFiles: string[];
  warnings: string[];
  blockers: string[];
  manualCommand: string;
  published: false;
  dryRun: true;
}

export interface ExecuteNpmPublishOptions extends PlanNpmPublishOptions {
  dryRun?: boolean;
  userExplicitlyApproved?: boolean;
  approvedBy?: string;
  confirmationToken?: string;
  expectedConfirmationToken?: string;
  keepUnlocked?: boolean;
  commandRunner?: NpmPublishCommandRunner;
}

export interface ExecuteNpmPublishResult {
  published: boolean;
  dryRun: boolean;
  packageName: string;
  version: string;
  access: 'public' | 'restricted';
  registry: string;
  exitCode: number;
  auditNote: string;
  blockers: string[];
  warnings: string[];
  manualCommand: string;
}

const DEFAULT_NPM_REGISTRY = 'https://registry.npmjs.org/';

const HUMAN_FIRST_NAME_COLLISIONS = new Set(['claude']);
const NON_HUMAN_EXACT_OR_TOKEN_REGEX =
  /(?:^|[\s._:/@-])(?:antigravity|codex|openai|gpt|chatgpt|gemini|grok|opus|sonnet|llm|ai|bot|agent|worker|system|assistant|automation|auto|orchestrator|copilot|cursor|devin)(?=$|[\s._:/@-]|\d)/i;
const NON_HUMAN_MODEL_PREFIX_REGEX =
  /(?:^|[\s._:/@-])(?:gpt|opus|grok|gemini|sonnet|claude)(?:[-_./]\S+|\s*\d+)(?=$|[\s._:/@-])/i;
const BOT_BRACKET_SUFFIX_REGEX = /\[bot\]$/i;

export function isNonHumanApproverId(id: string | undefined): boolean {
  const normalized = typeof id === 'string' ? id.trim() : '';
  if (!normalized) return true;
  if (BOT_BRACKET_SUFFIX_REGEX.test(normalized)) return true;
  if (NON_HUMAN_EXACT_OR_TOKEN_REGEX.test(normalized)) return true;
  if (NON_HUMAN_MODEL_PREFIX_REGEX.test(normalized)) return true;
  if (HUMAN_FIRST_NAME_COLLISIONS.has(normalized.toLowerCase())) return true;
  return false;
}

const SECRET_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'npm auth token', regex: /npm_[A-Za-z0-9]{16,}/ },
  { label: 'GitHub fine-grained PAT', regex: /github_pat_[A-Za-z0-9_]{20,}/ },
  { label: 'GitHub PAT', regex: /gh[pousr]_[A-Za-z0-9_]{16,}/ },
  { label: 'GitLab PAT', regex: /glpat-[A-Za-z0-9_-]{16,}/ },
  {
    label: 'OpenAI/Anthropic API key',
    regex: /sk-(?:ant-[A-Za-z0-9_-]{10,}|proj-[A-Za-z0-9_-]{12,}|[A-Za-z0-9_-]{16,})/,
  },
  { label: 'AWS access key', regex: /AKIA[0-9A-Z]{16}/ },
  {
    label: 'Private key block',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  },
  {
    label: 'Named secret assignment',
    regex:
      /\b(?:DB_PASSWORD|AWS_SECRET_ACCESS_KEY|DATABASE_URL|API_KEY|SECRET_KEY|ACCESS_TOKEN|PRIVATE_KEY)\s*(?:=|:|\\":\s*\\"|":\s*")\s*['"]?(?!(?:your[_-]|example|placeholder|changeme|replace[_-]|dummy|test[_-]|fake[_-]|xxx|\*\*\*|\$|process\.env|import\.meta))[^\s'",}\\]{4,}/,
  },
];

const MACHINE_PATH_REGEX =
  /(?:[/]Users[/][A-Za-z0-9._-]+[/]|[/]home[/][A-Za-z0-9._-]+[/]|[/]root[/]|[/]private[/](?:var|tmp)[/]|[/]Volumes[/][A-Za-z0-9._-]+[/]|[A-Za-z]:\\{1,2}[Uu]sers\\{1,2}[A-Za-z0-9._-]+\\{1,2}|[A-Za-z]:[/][Uu]sers[/][A-Za-z0-9._-]+[/])/;

const AMBIENT_REACT_SHIM_DTS = `
declare module 'react' {
  export type ReactNode =
    | string
    | number
    | boolean
    | null
    | undefined
    | ReactElement
    | ReadonlyArray<ReactNode>;
  export interface ReactElement<P = any, T = any> {
    type: T;
    props: P;
    key: string | null;
  }
  export type ElementType<P = any> = string | ((props: P) => ReactElement | null);
  export interface CSSProperties {
    [key: string]: string | number | undefined;
  }
  export interface SyntheticEvent<T = Element> {
    target: EventTarget & T;
    currentTarget: EventTarget & T;
    preventDefault(): void;
    stopPropagation(): void;
  }
  export interface KeyboardEvent<T = Element> extends SyntheticEvent<T> {
    key: string;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
  }
  export interface MouseEvent<T = Element> extends SyntheticEvent<T> {}
  export interface ChangeEvent<T = Element> extends SyntheticEvent<T> {}
  export interface FocusEvent<T = Element> extends SyntheticEvent<T> {}
  export interface HTMLAttributes<T = HTMLElement> {
    id?: string;
    className?: string;
    style?: CSSProperties;
    role?: string;
    tabIndex?: number;
    hidden?: boolean;
    title?: string;
    children?: ReactNode;
    onClick?: (event: MouseEvent<T>) => void;
    onKeyDown?: (event: KeyboardEvent<T>) => void;
    onFocus?: (event: FocusEvent<T>) => void;
    onBlur?: (event: FocusEvent<T>) => void;
    [dataOrAria: string]: any;
  }
  export interface ButtonHTMLAttributes<T = HTMLButtonElement> extends HTMLAttributes<T> {
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    name?: string;
    value?: string | number;
  }
  export interface InputHTMLAttributes<T = HTMLInputElement> extends HTMLAttributes<T> {
    type?: string;
    disabled?: boolean;
    readOnly?: boolean;
    required?: boolean;
    name?: string;
    value?: string | number;
    defaultValue?: string | number;
    placeholder?: string;
    onChange?: (event: ChangeEvent<T>) => void;
  }
  export interface MutableRefObject<T> {
    current: T;
  }
  export type ComponentPropsWithoutRef<T extends ElementType> =
    T extends 'button'
      ? ButtonHTMLAttributes<HTMLButtonElement>
      : T extends 'input'
        ? InputHTMLAttributes<HTMLInputElement>
        : HTMLAttributes<HTMLElement>;
  export function useState<S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void];
  export function useRef<T>(initial: T): MutableRefObject<T>;
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useId(): string;
  export function useCallback<T extends (...args: any[]) => any>(fn: T, deps: readonly unknown[]): T;
  export function useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  const ReactDefault: Record<string, any>;
  export default ReactDefault;
}
declare module 'react/jsx-runtime' {
  export function jsx(type: any, props: any, key?: any): any;
  export function jsxs(type: any, props: any, key?: any): any;
  export const Fragment: any;
}
declare namespace JSX {
  interface Element {
    type: any;
    props: any;
    key: string | null;
  }
  interface IntrinsicElements {
    [elemName: string]: any;
  }
}
`;

export function buildNpmPackageManifest(options: {
  systemId: string;
  brandName: string;
  version: string;
  styleMode?: string;
  visibility?: 'public' | 'personal' | 'private';
  npmPackageName?: string;
}): Record<string, unknown> {
  const pkgName = options.npmPackageName?.trim() || `@${slugify(options.systemId)}/design-system`;
  const access = options.visibility === 'private' ? 'restricted' : 'public';
  return {
    name: pkgName,
    version: options.version,
    description: `${options.brandName} design system component package${options.styleMode ? ` (${options.styleMode})` : ''}`,
    license: 'MIT',
    private: true,
    type: 'module',
    main: './dist/index.js',
    module: './dist/index.js',
    types: './dist/index.d.ts',
    exports: {
      '.': {
        types: './dist/index.d.ts',
        import: './dist/index.js',
        default: './dist/index.js',
      },
      './tokens.css': './tokens/tokens.css',
      './tailwind-v4.css': './tokens/tailwind-v4.css',
      './tokens.dtcg.json': './tokens/tokens.dtcg.json',
      './package.json': './package.json',
    },
    sideEffects: ['./tokens/tokens.css', './tokens/tailwind-v4.css'],
    files: ['dist', 'tokens', 'DESIGN.md', 'README.md', 'LICENSE'],
    scripts: {
      build: 'tsc -p tsconfig.build.json',
      'pack:dry-run': 'npm pack --dry-run --ignore-scripts',
    },
    publishConfig: {
      access,
    },
    peerDependencies: {
      react: '>=18.0.0',
      'react-dom': '>=18.0.0',
    },
    devDependencies: {
      typescript: '^5.7.0',
      '@types/react': '^19.0.0',
      '@types/react-dom': '^19.0.0',
    },
  };
}

export function buildTsconfigBuildJson(): Record<string, unknown> {
  return {
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      jsx: 'react-jsx',
      strict: true,
      declaration: true,
      declarationMap: true,
      skipLibCheck: true,
      esModuleInterop: true,
      outDir: './dist',
      rootDir: './components',
    },
    include: ['components/**/*'],
  };
}

export function buildNpmPackageReadme(options: {
  brandName: string;
  packageName: string;
  version: string;
}): string {
  return `# ${options.brandName} (\`${options.packageName}\`)

Version \`${options.version}\` — Design System Studio generated React + Tailwind v4 component package.

## Install & Usage

\`\`\`bash
npm install ${options.packageName}
\`\`\`

\`\`\`tsx
import '${options.packageName}/tokens.css';
import { Button, Dialog, Tabs, Select } from '${options.packageName}';
\`\`\`

For Tailwind v4 projects, import the unified single-source theme foundation:

\`\`\`css
@import "${options.packageName}/tailwind-v4.css";
\`\`\`

## Publishing Policy (Strict Human Opt-In Only)

This package defaults to \`"private": true\` as a fail-safe lock to prevent accidental publication.

1. Build and inspect the tarball contents locally:
   \`\`\`bash
   npm run pack:dry-run
   \`\`\`
2. Verify \`DESIGN.md\` is complete and all 6-Contract Anti-Slop checks are reviewed.
3. Only after explicit human decision, set \`"private": false\` (or use the opt-in confirmed \`executeNpmPublish\` workflow) and publish:
   \`\`\`bash
   npm publish --access public --ignore-scripts
   \`\`\`
`;
}

export function buildMitLicenseText(brandName: string): string {
  const year = new Date().getUTCFullYear();
  return `MIT License

Copyright (c) ${year} ${brandName}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
}

export function buildNpmIgnoreText(): string {
  return `examples/
docs-site/
figma/
tests/
spec/
registry/
SOURCE_COPY_USAGE.md
components.json
tsconfig.build.json
*.test.*
`;
}

function readBundleSpec(bundleDir: string): DesignSystemSpec | null {
  const specPath = path.join(bundleDir, 'spec', 'design-system.spec.json');
  if (!existsSync(specPath)) return null;
  try {
    return JSON.parse(readFileSync(specPath, 'utf8')) as DesignSystemSpec;
  } catch {
    return null;
  }
}

const FALLBACK_ALWAYS_IGNORED_DIRS = new Set(['.git', 'node_modules']);
const FALLBACK_ALWAYS_IGNORED_FILES = new Set(['.DS_Store', 'Thumbs.db']);

function listFilesRecursive(
  dir: string,
  baseDir: string,
  skipDefaultIgnored = false,
): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (skipDefaultIgnored) {
      if (entry.isDirectory() && FALLBACK_ALWAYS_IGNORED_DIRS.has(entry.name)) continue;
      if (entry.isFile() && (FALLBACK_ALWAYS_IGNORED_FILES.has(entry.name) || entry.name.endsWith('.tgz'))) {
        continue;
      }
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, baseDir, skipDefaultIgnored));
    } else if (entry.isFile()) {
      results.push(path.relative(baseDir, full).split(path.sep).join('/'));
    }
  }
  return results;
}

function globToRegExp(pattern: string): RegExp {
  let normalized = pattern.replace(/\\/g, '/').replace(/^\.\//, '');
  let regexStr = '^';
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i]!;
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          regexStr += '(?:.*/)?';
          i += 3;
          continue;
        }
        regexStr += '.*';
        i += 2;
        continue;
      }
      regexStr += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      regexStr += '[^/]';
      i += 1;
      continue;
    }
    if (/[.+^${}()|[\]\\]/.test(ch)) {
      regexStr += `\\${ch}`;
    } else {
      regexStr += ch;
    }
    i += 1;
  }
  regexStr += '$';
  return new RegExp(regexStr);
}

function matchesNpmPattern(relPath: string, rawPattern: string, bundleDir: string): boolean {
  const cleaned = rawPattern.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleaned) return false;
  const hasGlob = /[*?]/.test(cleaned);
  const trimmedTrailingSlash = cleaned.replace(/\/+$/, '');
  if (!trimmedTrailingSlash) return false;

  if (!hasGlob) {
    if (relPath === trimmedTrailingSlash || relPath.startsWith(`${trimmedTrailingSlash}/`)) {
      return true;
    }
    const full = path.join(bundleDir, trimmedTrailingSlash);
    if (existsSync(full)) {
      try {
        if (statSync(full).isDirectory()) {
          return relPath.startsWith(`${trimmedTrailingSlash}/`);
        }
      } catch {
        // Ignore stat error
      }
    }
    return false;
  }

  // Exact glob match against relative path
  const directRe = globToRegExp(trimmedTrailingSlash);
  if (directRe.test(relPath)) return true;

  // In npm `files` / `.npmignore`, a pattern without a slash (e.g. "*" or "*.md")
  // can match top-level directories (including their contents) or basename files.
  if (!trimmedTrailingSlash.includes('/')) {
    const firstSegment = relPath.split('/')[0] ?? relPath;
    if (directRe.test(firstSegment)) return true;
    const baseName = path.posix.basename(relPath);
    if (cleaned.startsWith('*.') && directRe.test(baseName)) return true;
  } else {
    // Match directory glob prefix (e.g. "dist/*" matching files inside matching subdir)
    const dirPrefixRe = globToRegExp(`${trimmedTrailingSlash}/**`);
    if (dirPrefixRe.test(relPath)) return true;
  }

  return false;
}

function readIgnorePatterns(bundleDir: string): string[] {
  const npmIgnorePath = path.join(bundleDir, '.npmignore');
  const gitIgnorePath = path.join(bundleDir, '.gitignore');
  const ignorePath = existsSync(npmIgnorePath)
    ? npmIgnorePath
    : existsSync(gitIgnorePath)
      ? gitIgnorePath
      : null;
  if (!ignorePath) return [];
  try {
    return readFileSync(ignorePath, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
  } catch {
    return [];
  }
}

function tryNpmPackDryRunFiles(bundleDir: string): string[] | null {
  if (!existsSync(path.join(bundleDir, 'package.json'))) {
    return null;
  }
  try {
    const stdout = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: bundleDir,
      encoding: 'utf8',
      timeout: 15_000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        npm_config_loglevel: 'silent',
        npm_config_update_notifier: 'false',
      },
    });
    const trimmed = stdout.trim();
    const arrayStart = trimmed.indexOf('[');
    if (arrayStart < 0) return null;
    const parsed = JSON.parse(trimmed.slice(arrayStart)) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const first = parsed[0] as { files?: Array<{ path?: unknown }> } | undefined;
    if (!first || !Array.isArray(first.files)) return null;
    const paths = first.files
      .map((entry) => (typeof entry?.path === 'string' ? entry.path.replace(/\\/g, '/').replace(/^\.\//, '') : ''))
      .filter((p) => p.length > 0);
    return [...new Set(paths)].sort((a, b) => a.localeCompare(b));
  } catch {
    return null;
  }
}

function collectTarballFilesFallback(bundleDir: string, filesList?: string[]): string[] {
  const allFiles = listFilesRecursive(bundleDir, bundleDir, true);
  const collected = new Set<string>();

  if (existsSync(path.join(bundleDir, 'package.json'))) {
    collected.add('package.json');
  }
  for (const rel of allFiles) {
    const baseLower = path.posix.basename(rel).toLowerCase();
    if (
      !rel.includes('/') &&
      (baseLower === 'readme' ||
        baseLower.startsWith('readme.') ||
        baseLower === 'license' ||
        baseLower.startsWith('license.') ||
        baseLower === 'licence' ||
        baseLower.startsWith('licence.'))
    ) {
      collected.add(rel);
    }
  }

  if (filesList === undefined) {
    const ignorePatterns = readIgnorePatterns(bundleDir);
    for (const rel of allFiles) {
      let ignored = false;
      for (const pat of ignorePatterns) {
        if (pat.startsWith('!')) {
          if (matchesNpmPattern(rel, pat.slice(1), bundleDir)) {
            ignored = false;
          }
        } else if (matchesNpmPattern(rel, pat, bundleDir)) {
          ignored = true;
        }
      }
      if (!ignored) {
        collected.add(rel);
      }
    }
  } else {
    for (const rawEntry of filesList) {
      const entry = rawEntry.trim();
      if (!entry) continue;
      if (entry.startsWith('!')) {
        const negPattern = entry.slice(1);
        for (const rel of [...collected]) {
          if (rel === 'package.json') continue;
          if (matchesNpmPattern(rel, negPattern, bundleDir)) {
            collected.delete(rel);
          }
        }
      } else {
        for (const rel of allFiles) {
          if (matchesNpmPattern(rel, entry, bundleDir)) {
            collected.add(rel);
          }
        }
      }
    }
  }

  return [...collected].sort((a, b) => a.localeCompare(b));
}

function collectTarballFiles(bundleDir: string, filesList?: string[]): string[] {
  const npmPackFiles = tryNpmPackDryRunFiles(bundleDir);
  if (npmPackFiles !== null) {
    return npmPackFiles;
  }
  return collectTarballFilesFallback(bundleDir, filesList);
}

interface TypeScriptApiLike {
  JsxEmit: { ReactJSX: number };
  ModuleKind: { NodeNext: number; ESNext: number };
  ModuleResolutionKind: { NodeNext: number };
  ScriptTarget: { ES2022: number };
  createCompilerHost(options: Record<string, unknown>): Record<string, unknown>;
  createSourceFile(name: string, text: string, version: unknown): unknown;
  createProgram(
    rootNames: string[],
    options: Record<string, unknown>,
    host?: Record<string, unknown>,
  ): {
    emit(): { emitSkipped: boolean; diagnostics: unknown[] };
    getSemanticDiagnostics(): unknown[];
    getSyntacticDiagnostics(): unknown[];
  };
  flattenDiagnosticMessageText(msg: unknown, newLine: string): string;
}

interface EsbuildApiLike {
  transformSync(input: string, opts: Record<string, unknown>): { code: string };
}

function tryLoadCompiler<T>(
  moduleName: 'typescript' | 'esbuild',
  bundleDir: string,
  customResolver?: PrepareNpmPackageOptions['compilerResolver'],
): T | null {
  if (customResolver) {
    const resolved = customResolver(moduleName);
    return (resolved as T | null | undefined) ?? null;
  }

  const anchorCandidates = [
    path.join(bundleDir, 'package.json'),
    import.meta.url,
    path.join(process.cwd(), 'package.json'),
  ];

  for (const anchor of anchorCandidates) {
    try {
      const req = createRequire(anchor);
      const loaded = req(moduleName) as T | undefined;
      if (loaded) return loaded;
    } catch {
      // Try next resolution root
    }
  }
  return null;
}

function isEmptyStubJsModule(source: string): boolean {
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '')
    .trim();
  if (withoutComments.length === 0) return true;
  if (/^export\s*\{\s*\}\s*;?$/.test(withoutComments)) return true;

  const hasNamedExportBinding =
    /\bexport\s+(?:default\b|(?:async\s+)?function\b|const\b|let\b|var\b|class\b|\*)/.test(
      withoutComments,
    );
  const hasNonEmptyExportBrace = /\bexport\s*\{\s*[^}\s][^}]*\}/.test(withoutComments);
  const hasCjsExport = /\b(?:module\.exports\s*=|exports\.[A-Za-z_$][A-Za-z0-9_$]*\s*=)/.test(
    withoutComments,
  );
  return !(hasNamedExportBinding || hasNonEmptyExportBrace || hasCjsExport);
}

function compileComponentsWithTypeScript(
  bundleDir: string,
  sourceFiles: string[],
  customResolver?: PrepareNpmPackageOptions['compilerResolver'],
  options?: { emit?: boolean },
): { compiledFiles: string[]; diagnostics: string[]; ok: boolean; compilerFound: boolean } {
  const shouldEmit = options?.emit ?? true;
  const ts = tryLoadCompiler<TypeScriptApiLike>('typescript', bundleDir, customResolver);
  if (!ts) {
    return { compiledFiles: [], diagnostics: [], ok: false, compilerFound: false };
  }

  const distDir = path.join(bundleDir, 'dist');
  if (shouldEmit) {
    mkdirSync(distDir, { recursive: true });
  }

  const hasReactTypesInAncestors = (startDir: string): boolean => {
    let current = path.resolve(startDir);
    while (true) {
      if (existsSync(path.join(current, 'node_modules', '@types', 'react', 'index.d.ts'))) {
        return true;
      }
      const parent = path.dirname(current);
      if (parent === current) return false;
      current = parent;
    }
  };
  const hasLocalReactTypes = hasReactTypesInAncestors(path.join(bundleDir, 'components'));

  const shimVirtualPath = path.join(bundleDir, 'components', '__dss_ambient_react__.d.ts');
  const compilerOptions: Record<string, unknown> = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    declaration: true,
    declarationMap: true,
    skipLibCheck: true,
    esModuleInterop: true,
    outDir: distDir,
    rootDir: path.join(bundleDir, 'components'),
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  };

  const host = ts.createCompilerHost(compilerOptions) as Record<string, (...args: unknown[]) => unknown>;
  const origFileExists = host['fileExists']?.bind(host);
  const origReadFile = host['readFile']?.bind(host);
  const origGetSourceFile = host['getSourceFile']?.bind(host);
  const origWriteFile = host['writeFile']?.bind(host);

  const written: string[] = [];
  host['fileExists'] = (fileName: unknown): unknown => {
    if (!hasLocalReactTypes && String(fileName) === shimVirtualPath) return true;
    return origFileExists ? origFileExists(fileName) : false;
  };
  host['readFile'] = (fileName: unknown): unknown => {
    if (!hasLocalReactTypes && String(fileName) === shimVirtualPath) return AMBIENT_REACT_SHIM_DTS;
    return origReadFile ? origReadFile(fileName) : undefined;
  };
  host['getSourceFile'] = (fileName: unknown, languageVersion: unknown, ...rest: unknown[]): unknown => {
    if (!hasLocalReactTypes && String(fileName) === shimVirtualPath) {
      return ts.createSourceFile(shimVirtualPath, AMBIENT_REACT_SHIM_DTS, languageVersion);
    }
    return origGetSourceFile ? origGetSourceFile(fileName, languageVersion, ...rest) : undefined;
  };
  host['writeFile'] = (fileName: unknown, data: unknown, ...rest: unknown[]): unknown => {
    if (!shouldEmit) return undefined;
    const outPath = String(fileName);
    written.push(path.relative(bundleDir, outPath).split(path.sep).join('/'));
    return origWriteFile ? origWriteFile(fileName, data, ...rest) : undefined;
  };

  const rootFiles = hasLocalReactTypes ? [...sourceFiles] : [...sourceFiles, shimVirtualPath];
  const program = ts.createProgram(rootFiles, compilerOptions, host);
  const formatDiagnostics = (raw: unknown[]): string[] =>
    (raw as Array<{ file?: { fileName: string }; messageText: unknown }>)
      .filter((d) => !d.file || !d.file.fileName.includes('__dss_ambient_react__'))
      .map((d) => {
        const fileLabel = d.file ? path.relative(bundleDir, d.file.fileName) : 'tsconfig';
        return `${fileLabel}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
      });

  const preEmitDiagnostics = formatDiagnostics([
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ]);

  if (!shouldEmit || preEmitDiagnostics.length > 0) {
    return {
      compiledFiles: [],
      diagnostics: preEmitDiagnostics,
      ok: preEmitDiagnostics.length === 0,
      compilerFound: true,
    };
  }

  const emitRes = program.emit();
  const emitDiagnostics = formatDiagnostics(emitRes.diagnostics);
  const diagnostics = [...preEmitDiagnostics, ...emitDiagnostics];

  return {
    compiledFiles: written.sort((a, b) => a.localeCompare(b)),
    diagnostics,
    ok: !emitRes.emitSkipped && written.length > 0 && diagnostics.length === 0,
    compilerFound: true,
  };
}

function compileComponentsWithEsbuild(
  bundleDir: string,
  sourceFiles: string[],
  customResolver?: PrepareNpmPackageOptions['compilerResolver'],
): { compiledFiles: string[]; ok: boolean } {
  const esbuildMod = tryLoadCompiler<EsbuildApiLike>('esbuild', bundleDir, customResolver);
  if (!esbuildMod) {
    return { compiledFiles: [], ok: false };
  }

  const distDir = path.join(bundleDir, 'dist');
  mkdirSync(distDir, { recursive: true });

  const compiledFiles: string[] = [];
  for (const absPath of sourceFiles) {
    const relFromComponents = path.relative(path.join(bundleDir, 'components'), absPath);
    const parsed = path.parse(relFromComponents);
    const sourceText = readFileSync(absPath, 'utf8');
    const jsRel = path.join('dist', parsed.dir, `${parsed.name}.js`).split(path.sep).join('/');
    const dtsRel = path.join('dist', parsed.dir, `${parsed.name}.d.ts`).split(path.sep).join('/');

    const jsOut = path.join(bundleDir, jsRel);
    const dtsOut = path.join(bundleDir, dtsRel);
    mkdirSync(path.dirname(jsOut), { recursive: true });

    const transformed = esbuildMod.transformSync(sourceText, {
      loader: parsed.ext === '.tsx' ? 'tsx' : 'ts',
      format: 'esm',
      jsx: 'automatic',
      target: 'es2022',
    });
    writeFileSync(jsOut, transformed.code, 'utf8');
    compiledFiles.push(jsRel);

    // Emit clean declaration stubs preserving exported component / props symbols
    const exportNames = [...sourceText.matchAll(/export\s+(?:function|const)\s+([A-Za-z0-9_]+)/g)]
      .map((m) => m[1]!)
      .filter(Boolean);
    const exportTypes = [...sourceText.matchAll(/export\s+(?:interface|type)\s+([A-Za-z0-9_]+)/g)]
      .map((m) => m[1]!)
      .filter(Boolean);
    const reExports = sourceText
      .split(/\r?\n/)
      .filter((line) => /^\s*export\s+(?:type\s+)?\{[^}]+\}\s+from\s+['"][^'"]+['"];?\s*$/.test(line));
    const dtsLines = [
      ...reExports,
      ...exportTypes.map((t) => `export type ${t} = Record<string, unknown>;`),
      ...exportNames.map((n) => `export declare function ${n}(props?: Record<string, unknown>): unknown;`),
    ];
    writeFileSync(dtsOut, `${dtsLines.join('\n') || 'export {};'}\n`, 'utf8');
    compiledFiles.push(dtsRel);
  }

  return {
    compiledFiles: compiledFiles.sort((a, b) => a.localeCompare(b)),
    ok: compiledFiles.length > 0,
  };
}

export function prepareNpmPackage(
  bundleDir: string,
  options: PrepareNpmPackageOptions = {},
): PrepareNpmPackageResult {
  const absDir = path.resolve(bundleDir);
  if (!existsSync(absDir)) {
    throw new Error(`Bundle directory does not exist: "${absDir}".`);
  }

  const spec = readBundleSpec(absDir);
  const pkgPath = path.join(absDir, 'package.json');
  const existingPkg = existsSync(pkgPath)
    ? (JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>)
    : null;

  const systemId = spec?.id ?? slugify(path.basename(absDir));
  const brandName = spec?.name ?? systemId;
  const version =
    options.version ??
    (typeof existingPkg?.['version'] === 'string' ? existingPkg['version'] : undefined) ??
    spec?.version ??
    '1.0.0';
  const existingPublishConfig =
    existingPkg &&
    typeof existingPkg['publishConfig'] === 'object' &&
    existingPkg['publishConfig'] !== null
      ? (existingPkg['publishConfig'] as Record<string, unknown>)
      : null;
  const existingAccess = existingPublishConfig?.['access'];
  const specVisibility = spec?.metadata?.['visibility'] as
    | 'public'
    | 'personal'
    | 'private'
    | undefined;
  const isPersistedPrivate = existingAccess === 'restricted' || specVisibility === 'private';

  const visibility: 'public' | 'personal' | 'private' =
    isPersistedPrivate &&
    !(options.visibility === 'public' && options.allowPublicPrivateOverride === true)
      ? 'private'
      : (options.visibility ?? specVisibility ?? 'public');

  const baseManifest = buildNpmPackageManifest({
    systemId,
    brandName,
    version,
    visibility,
    npmPackageName:
      options.packageName ??
      (typeof existingPkg?.['name'] === 'string' ? existingPkg['name'] : undefined),
  });

  // Always preserve fail-safe private: true lock when preparing a package
  const finalManifest: Record<string, unknown> = {
    ...existingPkg,
    ...baseManifest,
    private: true,
  };
  writeFileSync(pkgPath, `${JSON.stringify(finalManifest, null, 2)}\n`, 'utf8');

  const tsconfigPath = path.join(absDir, 'tsconfig.build.json');
  if (!existsSync(tsconfigPath)) {
    writeFileSync(tsconfigPath, `${JSON.stringify(buildTsconfigBuildJson(), null, 2)}\n`, 'utf8');
  }

  const readmePath = path.join(absDir, 'README.md');
  if (!existsSync(readmePath)) {
    writeFileSync(
      readmePath,
      buildNpmPackageReadme({
        brandName,
        packageName: String(finalManifest['name']),
        version,
      }),
      'utf8',
    );
  }

  const licensePath = path.join(absDir, 'LICENSE');
  if (!existsSync(licensePath)) {
    writeFileSync(licensePath, buildMitLicenseText(brandName), 'utf8');
  }

  const npmIgnorePath = path.join(absDir, '.npmignore');
  if (!existsSync(npmIgnorePath)) {
    writeFileSync(npmIgnorePath, buildNpmIgnoreText(), 'utf8');
  }

  const componentsDir = path.join(absDir, 'components');
  const componentFiles = existsSync(componentsDir)
    ? readdirSync(componentsDir)
        .filter((f) => /\.(?:tsx?|mts|cts)$/.test(f) && !f.endsWith('.d.ts'))
        .sort((a, b) => a.localeCompare(b))
        .map((f) => path.join(componentsDir, f))
    : [];

  let compiled = false;
  let compiledFiles: string[] = [];
  let diagnostics: string[] = [];
  const warnings: string[] = [];
  let compilerUsed: PrepareNpmPackageResult['compilerUsed'] = 'none-compiler-required';

  if (options.skipCompile) {
    warnings.push(
      'Compilation skipped (skipCompile: true); run "npm run build" (with TypeScript or esbuild) before publishing.',
    );
  } else if (componentFiles.length > 0) {
    const tsCompile = compileComponentsWithTypeScript(absDir, componentFiles, options.compilerResolver);
    if (tsCompile.ok) {
      compiled = true;
      compiledFiles = tsCompile.compiledFiles;
      diagnostics = tsCompile.diagnostics;
      compilerUsed = 'typescript-api';
    } else if (tsCompile.compilerFound) {
      compiled = false;
      compiledFiles = [];
      diagnostics = tsCompile.diagnostics;
      compilerUsed = 'typescript-api';
      warnings.push(
        `TypeScript compilation failed with ${diagnostics.length} diagnostic(s); fix component TypeScript errors before publishing.`,
      );
    } else {
      diagnostics = tsCompile.diagnostics;
      const esbuildCompile = compileComponentsWithEsbuild(absDir, componentFiles, options.compilerResolver);
      if (esbuildCompile.ok) {
        compiled = true;
        compiledFiles = esbuildCompile.compiledFiles;
        compilerUsed = 'esbuild-fallback';
      } else {
        compiled = false;
        compiledFiles = [];
        compilerUsed = 'none-compiler-required';
        warnings.push(
          'Neither TypeScript (tsc) nor esbuild could be resolved in this runtime environment. TypeScript/TSX sources were preserved without emitting empty dist/ stubs; run "npm run build" (tsc) or install esbuild before publishing.',
        );
      }
    }
  }

  const filesField = Array.isArray(finalManifest['files'])
    ? (finalManifest['files'] as string[])
    : undefined;
  const tarballFiles = collectTarballFiles(absDir, filesField);

  return {
    packageDir: absDir,
    packageName: String(finalManifest['name']),
    version,
    compiled,
    compiledFiles,
    tarballFiles,
    privateLocked: true,
    compilerUsed,
    diagnostics,
    warnings,
  };
}

export function planNpmPublish(
  bundleDir: string,
  options: PlanNpmPublishOptions = {},
): PlanNpmPublishResult {
  const absDir = path.resolve(bundleDir);
  const blockers: string[] = [];
  const warnings: string[] = [];

  const spec = readBundleSpec(absDir);
  const pkgPath = path.join(absDir, 'package.json');
  let pkg: Record<string, unknown> | null = null;
  if (existsSync(pkgPath)) {
    try {
      pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
    } catch {
      blockers.push('package.json is malformed JSON.');
    }
  } else {
    blockers.push('package.json is missing; run prepareNpmPackage(bundleDir) first.');
  }

  const manifestPackageName =
    typeof pkg?.['name'] === 'string' && pkg['name'].trim().length > 0 ? pkg['name'].trim() : undefined;
  const requestedPackageName = options.packageName?.trim() || undefined;
  if (manifestPackageName && requestedPackageName && requestedPackageName !== manifestPackageName) {
    blockers.push(
      `Package name mismatch: options.packageName ("${requestedPackageName}") does not match package.json name ("${manifestPackageName}"). Update package.json via prepareNpmPackage() before publishing.`,
    );
  }
  const packageName =
    manifestPackageName ??
    requestedPackageName ??
    `@${spec?.id ?? slugify(path.basename(absDir))}/design-system`;
  const version =
    (typeof pkg?.['version'] === 'string' ? pkg['version'] : undefined) ?? spec?.version ?? '1.0.0';
  const registry = (options.registry ?? DEFAULT_NPM_REGISTRY).trim();

  const specVisibility = spec?.metadata?.['visibility'] as 'public' | 'personal' | 'private' | undefined;
  const pkgPublishConfig =
    pkg && typeof pkg['publishConfig'] === 'object' && pkg['publishConfig'] !== null
      ? (pkg['publishConfig'] as Record<string, unknown>)
      : null;
  const pkgRestricted = pkgPublishConfig?.['access'] === 'restricted';
  const persistedVisibility: 'public' | 'personal' | 'private' =
    specVisibility === 'private' || pkgRestricted ? 'private' : (specVisibility ?? 'public');

  const attemptedPrivatePublicOverride =
    persistedVisibility === 'private' &&
    (options.visibility === 'public' || options.access === 'public') &&
    options.allowPublicPrivateOverride !== true;
  const attemptedExplicitPrivateToPublic =
    persistedVisibility !== 'private' &&
    options.visibility === 'private' &&
    options.access === 'public' &&
    options.allowPublicPrivateOverride !== true;

  if (attemptedPrivatePublicOverride || attemptedExplicitPrivateToPublic) {
    blockers.push(
      'Private/internal design system cannot be published with public access or visibility override without explicit allowPublicPrivateOverride: true.',
    );
  }

  const effectiveVisibility: 'public' | 'personal' | 'private' =
    persistedVisibility === 'private' && options.allowPublicPrivateOverride !== true
      ? 'private'
      : (options.visibility ?? persistedVisibility);
  const defaultAccess: 'public' | 'restricted' = effectiveVisibility === 'private' ? 'restricted' : 'public';
  const requestedAccess = options.access ?? defaultAccess;
  const access: 'public' | 'restricted' =
    effectiveVisibility === 'private' && options.allowPublicPrivateOverride !== true
      ? 'restricted'
      : requestedAccess;

  // (a) Validate DESIGN.md exists and is complete (blocks Draft (no DESIGN.md))
  const designMdPath = path.join(absDir, 'DESIGN.md');
  const designMdContent = existsSync(designMdPath) ? readFileSync(designMdPath, 'utf8') : null;
  const designMdCheck = validateDesignMd(designMdContent);
  if (!designMdCheck.valid) {
    blockers.push(
      `Publishing blocked: ${designMdCheck.draftLabel ?? 'Draft (no DESIGN.md)'} (missing: ${designMdCheck.missingSections.join(', ')}).`,
    );
  }

  // Check compiled dist/ artifacts exist and are NOT empty export stubs
  const componentsDir = path.join(absDir, 'components');
  const componentFiles = existsSync(componentsDir)
    ? readdirSync(componentsDir)
        .filter((f) => /\.(?:tsx?|mts|cts)$/.test(f) && !f.endsWith('.d.ts'))
        .sort((a, b) => a.localeCompare(b))
        .map((f) => path.join(componentsDir, f))
    : [];
  const hasComponentSources = componentFiles.length > 0;

  if (hasComponentSources) {
    const tsCheck = compileComponentsWithTypeScript(absDir, componentFiles, undefined, {
      emit: false,
    });
    if (tsCheck.compilerFound && tsCheck.diagnostics.length > 0) {
      for (const diag of tsCheck.diagnostics) {
        blockers.push(`TypeScript compile diagnostic: ${diag}`);
      }
    }
  }

  const distDir = path.join(absDir, 'dist');
  const distIndexPath = path.join(distDir, 'index.js');
  const distDtsPath = path.join(distDir, 'index.d.ts');
  let distRuntimeValid = existsSync(distIndexPath);
  if (distRuntimeValid) {
    const indexContent = readFileSync(distIndexPath, 'utf8');
    if (isEmptyStubJsModule(indexContent)) {
      distRuntimeValid = false;
    } else if (hasComponentSources && existsSync(distDir)) {
      const distJsFiles = listFilesRecursive(distDir, absDir).filter((f) => f.endsWith('.js'));
      if (
        distJsFiles.length === 0 ||
        distJsFiles.some((f) => isEmptyStubJsModule(readFileSync(path.join(absDir, f), 'utf8')))
      ) {
        distRuntimeValid = false;
      }
    }
  }
  if (!distRuntimeValid) {
    blockers.push(
      'Compiled ESM runtime exports are missing or empty stubs in dist/; run "npm run build" (with TypeScript or esbuild) before publishing.',
    );
  }
  if (!existsSync(distDtsPath)) {
    blockers.push(
      'Compiled TypeScript declaration file dist/index.d.ts is missing; run "npm run build" before publishing.',
    );
  }

  // (b) Scan all publishable files for secrets or local machine paths (/Users/, /home/, C:\Users\)
  const filesField = Array.isArray(pkg?.['files']) ? (pkg['files'] as string[]) : undefined;
  const tarballFiles = collectTarballFiles(absDir, filesField);

  for (const rel of tarballFiles) {
    const full = path.join(absDir, rel);
    if (!existsSync(full)) continue;
    let content = '';
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    if (MACHINE_PATH_REGEX.test(content)) {
      blockers.push(`Local machine path leak detected in publishable file "${rel}".`);
    }
    for (const secret of SECRET_PATTERNS) {
      if (secret.regex.test(content)) {
        blockers.push(`Potential secret (${secret.label}) detected in publishable file "${rel}".`);
      }
    }
  }

  if (pkg?.['private'] === true) {
    warnings.push(
      'package.json currently enforces "private": true safety lock (temporarily unlocked only during explicit human-approved publish).',
    );
  }

  const registryFlag = registry !== DEFAULT_NPM_REGISTRY ? ` --registry ${registry}` : '';
  const manualCommand = `npm publish --access ${access} --ignore-scripts${registryFlag}`;

  return {
    readyToPublish: blockers.length === 0,
    packageName,
    version,
    access,
    registry,
    tarballFiles,
    warnings,
    blockers,
    manualCommand,
    published: false,
    dryRun: true,
  };
}

function defaultNpmCommandRunner(command: string, args: string[], cwd: string): NpmPublishCommandResult {
  try {
    const stdout = execFileSync(command, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { exitCode: 0, stdout, stderr: '' };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: typeof e.status === 'number' ? e.status : 1,
      stdout: typeof e.stdout === 'string' ? e.stdout : '',
      stderr: typeof e.stderr === 'string' ? e.stderr : (e.message ?? String(err)),
    };
  }
}

export function executeNpmPublish(
  bundleDir: string,
  options: ExecuteNpmPublishOptions = {},
): ExecuteNpmPublishResult {
  const absDir = path.resolve(bundleDir);
  const dryRun = options.dryRun ?? true;
  const plan = planNpmPublish(absDir, options);

  const gateBlockers = [...plan.blockers];
  if (dryRun) {
    return {
      published: false,
      dryRun: true,
      packageName: plan.packageName,
      version: plan.version,
      access: plan.access,
      registry: plan.registry,
      exitCode: 0,
      auditNote:
        'Dry-run only (default fail-safe). No network publish executed; explicit human approval (dryRun: false, userExplicitlyApproved: true, human approvedBy, and confirmationToken) is required.',
      blockers: gateBlockers,
      warnings: plan.warnings,
      manualCommand: plan.manualCommand,
    };
  }

  if (options.userExplicitlyApproved !== true) {
    gateBlockers.push('Publish refused: options.userExplicitlyApproved must be explicitly true.');
  }

  const approver = (options.approvedBy ?? '').trim();
  if (!approver) {
    gateBlockers.push('Publish refused: options.approvedBy must identify a non-empty human operator.');
  } else if (isNonHumanApproverId(approver)) {
    gateBlockers.push(
      `Publish refused: AI/automation actor "${approver}" cannot approve npm publication; human operator confirmation is required.`,
    );
  }

  const token = (options.confirmationToken ?? '').trim();
  if (!token || token.length < 6) {
    gateBlockers.push('Publish refused: non-empty human confirmationToken (>= 6 chars) is required.');
  } else if (
    options.expectedConfirmationToken !== undefined &&
    token !== options.expectedConfirmationToken.trim()
  ) {
    gateBlockers.push('Publish refused: confirmationToken does not match expectedConfirmationToken.');
  }

  if (gateBlockers.length > 0) {
    return {
      published: false,
      dryRun: false,
      packageName: plan.packageName,
      version: plan.version,
      access: plan.access,
      registry: plan.registry,
      exitCode: 1,
      auditNote: `Publish blocked by fail-closed opt-in gate (${gateBlockers.length} blocker(s)).`,
      blockers: gateBlockers,
      warnings: plan.warnings,
      manualCommand: plan.manualCommand,
    };
  }

  const pkgPath = path.join(absDir, 'package.json');
  const originalPkgRaw = readFileSync(pkgPath, 'utf8');
  const pkgObj = JSON.parse(originalPkgRaw) as Record<string, unknown>;
  const wasPrivate = pkgObj['private'] === true;

  const runner = options.commandRunner ?? defaultNpmCommandRunner;
  const publishArgs = ['publish', '--access', plan.access, '--ignore-scripts'];
  if (plan.registry !== DEFAULT_NPM_REGISTRY) {
    publishArgs.push('--registry', plan.registry);
  }

  try {
    if (wasPrivate) {
      const unlocked = { ...pkgObj, private: false };
      writeFileSync(pkgPath, `${JSON.stringify(unlocked, null, 2)}\n`, 'utf8');
    }

    const res = runner('npm', publishArgs, absDir);
    if (res.exitCode !== 0) {
      return {
        published: false,
        dryRun: false,
        packageName: plan.packageName,
        version: plan.version,
        access: plan.access,
        registry: plan.registry,
        exitCode: res.exitCode,
        auditNote: `npm publish exited with code ${res.exitCode}: ${(res.stderr || res.stdout).trim() || 'command failed'}.${wasPrivate && options.keepUnlocked !== true ? ' Restored private: true lock.' : ''}`,
        blockers: [`npm publish command failed (exit ${res.exitCode}).`],
        warnings: plan.warnings,
        manualCommand: plan.manualCommand,
      };
    }

    return {
      published: true,
      dryRun: false,
      packageName: plan.packageName,
      version: plan.version,
      access: plan.access,
      registry: plan.registry,
      exitCode: 0,
      auditNote: `Published ${plan.packageName}@${plan.version} (${plan.access}) to ${plan.registry} with explicit human approval by "${approver}".${wasPrivate && options.keepUnlocked !== true ? ' Restored private: true lock.' : ''}`,
      blockers: [],
      warnings: plan.warnings,
      manualCommand: plan.manualCommand,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      published: false,
      dryRun: false,
      packageName: plan.packageName,
      version: plan.version,
      access: plan.access,
      registry: plan.registry,
      exitCode: 1,
      auditNote: `npm publish threw an error: ${msg}.${wasPrivate && options.keepUnlocked !== true ? ' Restored private: true lock.' : ''}`,
      blockers: [msg],
      warnings: plan.warnings,
      manualCommand: plan.manualCommand,
    };
  } finally {
    if (wasPrivate && options.keepUnlocked !== true) {
      writeFileSync(pkgPath, originalPkgRaw, 'utf8');
    }
  }
}

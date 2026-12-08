import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { DecisionRationale, KnowledgePatternEntry } from '@dss/core-graph';
import {
  type AnalyzedComponentRecord,
  CORE_COMPONENTS,
  type CoreComponentName,
  type DimensionEvidence,
  type LibraryAnalysisResult,
  type LibraryAnalysisStats,
  type LicenseInspectionResult,
  type OssRepoBenchmarkTarget,
  type Q41DimensionKey,
  type RestrictedReferenceTarget,
} from './types.js';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.turbo',
  '.cache',
  'coverage',
  '__snapshots__',
  'storybook-static',
  '.vercel',
  '.astro',
  'public',
  'out',
]);

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const DOC_EXTENSIONS = new Set(['.md', '.mdx']);

const CORE_COMPONENT_MATCHERS: Record<CoreComponentName, readonly RegExp[]> = {
  Button: [
    /(?:^|\/)(?:button|action-?button|close-?button|shiny-?button|shimmer-?button|rainbow-?button|pulsating-?button|ripple-?button|animated-subscribe-button|interactive-hover-button)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Button|ActionButton|ButtonBase)\/(?:Button|ActionButton|ButtonBase|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
  Dialog: [
    /(?:^|\/)(?:dialog|alert-?dialog)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Dialog|AlertDialog)\/(?:Dialog|AlertDialog|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
  Input: [
    /(?:^|\/)(?:input|text-?field|text-?input|outlined-?input|input-?base)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Input|TextField|TextInput|InputBase|OutlinedInput)\/(?:Input|TextField|TextInput|InputBase|OutlinedInput|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
  Select: [
    /(?:^|\/)(?:select|select-?input|listbox|combobox|native-?select|select-?box)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Select|Listbox|Combobox|NativeSelect|SelectBox|ComplexSelector)\/(?:Select|SelectInput|Listbox|Combobox|NativeSelect|SelectBox|ComplexSelector|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
  Tabs: [
    /(?:^|\/)(?:tabs?|chip-?tabs)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Tabs?|ChipTabs)\/(?:Tabs?|ChipTabs|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
  Sheet: [
    /(?:^|\/)(?:sheet|drawer|bottom-?sheet)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Sheet|Drawer|BottomSheet)\/(?:Sheet|Drawer|BottomSheet|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
  Toast: [
    /(?:^|\/)(?:toast|snackbar|sonner|toaster)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Toast|Snackbar|Toaster)\/(?:Toast|Snackbar|Toaster|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
  Card: [
    /(?:^|\/)(?:card|magic-?card|neon-gradient-card|clickable-?card|client-tweet-card)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Card|ClickableCard)\/(?:Card|ClickableCard|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
  Table: [
    /(?:^|\/)(?:table|data-?table)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Table|DataTable)\/(?:Table|DataTable|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
  Badge: [
    /(?:^|\/)(?:badge|chip)(?:\/index)?(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
    /(?:^|\/)(?:Badge|Chip)\/(?:Badge|Chip|index)(?:\.d)?\.(?:tsx|ts|jsx|js)$/i,
  ],
};

const KNOWN_PROP_NAMES = [
  'variant',
  'size',
  'disabled',
  'loading',
  'isLoading',
  'asChild',
  'as',
  'open',
  'defaultOpen',
  'onOpenChange',
  'value',
  'defaultValue',
  'onValueChange',
  'onChange',
  'slots',
  'slotProps',
  'className',
  'sx',
  'startIcon',
  'endIcon',
  'leadingIcon',
  'trailingIcon',
  'tone',
  'color',
  'radius',
  'modal',
  'side',
  'orientation',
  'dir',
  'invalid',
  'required',
  'readOnly',
  'placeholder',
  'fullWidth',
  'elevation',
  'duration',
  'native',
  'MenuProps',
] as const;

const KNOWN_KEYBOARD_KEYS = [
  'Escape',
  'Enter',
  'Space',
  'Tab',
  'ArrowDown',
  'ArrowUp',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Backspace',
] as const;

const KNOWN_STATE_PRIMITIVES = [
  'useControllableState',
  'useControlled',
  'useState',
  'useReducer',
  'useContext',
  'createContext',
  'useId',
  'useTransition',
  'useFocusScope',
  'FocusScope',
  'FocusTrap',
  'DismissableLayer',
  'DismissibleLayer',
  'Portal',
  'Presence',
  'RemoveScroll',
  'Slot',
  'forwardRef',
  'useComposedRefs',
  'useEvent',
  'useFloating',
] as const;

const KNOWN_SIZES = [
  'xs',
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  'xsmall',
  'small',
  'medium',
  'large',
  'xlarge',
  'icon',
  'compact',
] as const;

const KNOWN_VARIANTS = [
  'primary',
  'secondary',
  'destructive',
  'danger',
  'critical',
  'outline',
  'outlined',
  'contained',
  'ghost',
  'link',
  'text',
  'solid',
  'subtle',
  'soft',
  'weak',
  'brandSolid',
  'neutralSolid',
  'neutralWeak',
  'criticalSolid',
  'default',
] as const;

interface WalkedRepoIndex {
  sourceFiles: string[];
  testFiles: string[];
  docFiles: string[];
  packageJsonFiles: string[];
  configFiles: string[];
  styleFiles: string[];
}

function isTestFilePath(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  return (
    lower.includes('.test.') ||
    lower.includes('.spec.') ||
    lower.includes('.type-test.') ||
    lower.includes('__tests__/') ||
    lower.startsWith('e2e/') ||
    lower.includes('/e2e/') ||
    lower.includes('/tests/')
  );
}

function isPreferredComponentSourcePath(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  if (isTestFilePath(lower)) return false;
  if (
    lower.includes('/stories/') ||
    lower.includes('.stories.') ||
    lower.includes('/examples/') ||
    lower.includes('/demos/') ||
    lower.includes('/playgrounds/') ||
    lower.includes('/fixtures/') ||
    lower.includes('/__mocks__/') ||
    lower.includes('/codemod/')
  ) {
    return false;
  }
  return (
    lower.startsWith('packages/') ||
    lower.startsWith('src/') ||
    lower.startsWith('apps/v4/registry/') ||
    lower.startsWith('apps/www/registry/') ||
    lower.startsWith('registry/') ||
    lower.startsWith('components/')
  );
}

function walkRepo(repoDir: string, maxFiles = 16000): WalkedRepoIndex {
  const index: WalkedRepoIndex = {
    sourceFiles: [],
    testFiles: [],
    docFiles: [],
    packageJsonFiles: [],
    configFiles: [],
    styleFiles: [],
  };

  if (!existsSync(repoDir)) return index;

  let visited = 0;
  const stack: string[] = [''];

  while (stack.length > 0 && visited < maxFiles) {
    const currentRel = stack.pop();
    if (currentRel === undefined) break;
    const currentAbs = currentRel ? path.join(repoDir, currentRel) : repoDir;

    let entries;
    try {
      entries = readdirSync(currentAbs, { withFileTypes: true });
    } catch {
      continue;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (visited >= maxFiles) break;
      if (entry.name.startsWith('.') && entry.name !== '.storybook') continue;
      const relPath = currentRel ? `${currentRel}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        stack.push(relPath);
        continue;
      }

      if (!entry.isFile()) continue;
      visited += 1;

      const ext = path.extname(entry.name).toLowerCase();
      const lowerName = entry.name.toLowerCase();

      if (lowerName === 'package.json') {
        index.packageJsonFiles.push(relPath);
      }
      if (
        lowerName.includes('vitest.config') ||
        lowerName.includes('jest.config') ||
        lowerName.includes('playwright') ||
        lowerName.includes('tailwind.config') ||
        lowerName.includes('tsconfig') ||
        lowerName.includes('storybook') ||
        lowerName === 'registry.json'
      ) {
        index.configFiles.push(relPath);
      }
      if (ext === '.css' || ext === '.scss') {
        index.styleFiles.push(relPath);
      }

      if (DOC_EXTENSIONS.has(ext)) {
        index.docFiles.push(relPath);
        continue;
      }

      if (SOURCE_EXTENSIONS.has(ext)) {
        if (isTestFilePath(relPath)) {
          index.testFiles.push(relPath);
        } else {
          index.sourceFiles.push(relPath);
        }
      }
    }
  }

  index.sourceFiles.sort();
  index.testFiles.sort();
  index.docFiles.sort();
  index.packageJsonFiles.sort();
  index.configFiles.sort();
  index.styleFiles.sort();
  return index;
}

function safeReadSnippet(repoDir: string, relPath: string, maxBytes = 65_536): string {
  const fullPath = path.join(repoDir, relPath);
  try {
    const st = statSync(fullPath);
    if (!st.isFile() || st.size === 0) return '';
    const buf = readFileSync(fullPath);
    return buf.subarray(0, maxBytes).toString('utf8');
  } catch {
    return '';
  }
}

function extractSignalsFromSource(content: string): {
  exports: string[];
  props: string[];
  aria: string[];
  keyboard: string[];
  stateHooks: string[];
  styling: string[];
  sizes: string[];
  variants: string[];
  supportsLoading: boolean;
  supportsIcon: boolean;
  supportsPolymorphic: boolean;
} {
  const exports = new Set<string>();
  const exportRegex =
    /\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z_][A-Za-z0-9_]*)/g;
  let match: RegExpExecArray | null;
  while ((match = exportRegex.exec(content)) !== null) {
    if (match[1]) exports.add(match[1]);
    if (exports.size >= 24) break;
  }

  const props = new Set<string>();
  for (const prop of KNOWN_PROP_NAMES) {
    const propRegex = new RegExp(`\\b${prop}\\b\\s*[?:=,]`);
    if (propRegex.test(content)) {
      props.add(prop);
    }
  }

  const aria = new Set<string>();
  const ariaRegex = /\b(aria-[a-z]+)\b/g;
  while ((match = ariaRegex.exec(content)) !== null) {
    if (match[1]) aria.add(match[1]);
    if (aria.size >= 20) break;
  }
  const roleRegex = /\brole\s*[:=]\s*['"`]([a-z]+)['"`]/g;
  while ((match = roleRegex.exec(content)) !== null) {
    if (match[1]) aria.add(`role=${match[1]}`);
    if (aria.size >= 24) break;
  }

  const keyboard = new Set<string>();
  for (const key of KNOWN_KEYBOARD_KEYS) {
    if (
      content.includes(`'${key}'`) ||
      content.includes(`"${key}"`) ||
      content.includes(`Keys.${key}`) ||
      content.includes(`Key.${key}`)
    ) {
      keyboard.add(key);
    }
  }

  const stateHooks = new Set<string>();
  for (const hook of KNOWN_STATE_PRIMITIVES) {
    if (new RegExp(`\\b${hook}\\b`).test(content)) {
      stateHooks.add(hook);
    }
  }

  const styling = new Set<string>();
  if (/\bcva\s*\(/.test(content) || content.includes('class-variance-authority')) {
    styling.add('cva');
  }
  if (
    content.includes('data-state') ||
    content.includes('data-slot') ||
    content.includes('data-disabled') ||
    content.includes('data-open') ||
    content.includes('data-focus')
  ) {
    styling.add('data-attributes');
  }
  if (content.includes('var(--')) {
    styling.add('css-variables');
  }
  if (
    content.includes('styled(') ||
    content.includes('@mui/styled-engine') ||
    content.includes('@emotion/')
  ) {
    styling.add('styled-engine');
  }
  if (content.includes('@stylexjs/') || content.includes('stylex.create')) {
    styling.add('stylex');
  }
  if (content.includes('qvism') || content.includes('recipe(') || content.includes('useRecipe')) {
    styling.add('qvism-recipes');
  }
  if (
    /\bcn\s*\(/.test(content) ||
    /\bclassName\s*=\s*["'`][^"'`]*\b(?:inline-flex|rounded-[a-z0-9]+|px-\d|py-\d|bg-[a-z]+-\d|text-[a-z]+-\d)/.test(
      content,
    )
  ) {
    styling.add('tailwind-utilities');
  }
  if (
    content.includes('framer-motion') ||
    content.includes('motion/react') ||
    content.includes('AnimatePresence')
  ) {
    styling.add('motion');
  }
  if (/\bsx\s*[?:]/.test(content)) {
    styling.add('sx-prop');
  }

  const sizes = new Set<string>();
  const sizeDeclChunks: string[] = [];
  const sizeDeclRegex = /\bsize\b\s*[?:=]\s*[\s\S]{0,240}?(?:[;\n}]|\))/g;
  while ((match = sizeDeclRegex.exec(content)) !== null) {
    sizeDeclChunks.push(match[0]);
  }
  const sizeDeclJoined = sizeDeclChunks.join('\n');
  for (const sz of KNOWN_SIZES) {
    if (
      new RegExp(
        `['"\`]${sz}['"\`]\\s*:|size\\s*===\\s*['"\`]${sz}['"\`]|\\b${sz}\\s*:\\s*['"\`]|\\bsize\\s*:\\s*['"\`]${sz}['"\`]`,
      ).test(content) ||
      new RegExp(`['"\`]${sz}['"\`]`).test(sizeDeclJoined)
    ) {
      sizes.add(sz);
    }
  }

  const variants = new Set<string>();
  const variantDeclChunks: string[] = [];
  const variantDeclRegex = /\bvariant\b\s*[?:=]\s*[\s\S]{0,240}?(?:[;\n}]|\))/g;
  while ((match = variantDeclRegex.exec(content)) !== null) {
    variantDeclChunks.push(match[0]);
  }
  const variantDeclJoined = variantDeclChunks.join('\n');
  for (const variant of KNOWN_VARIANTS) {
    if (
      new RegExp(
        `['"\`]${variant}['"\`]\\s*:|variant\\s*===\\s*['"\`]${variant}['"\`]|\\b${variant}\\s*:\\s*['"\`]|\\bvariant\\s*:\\s*['"\`]${variant}['"\`]`,
      ).test(content) ||
      new RegExp(`['"\`]${variant}['"\`]`).test(variantDeclJoined)
    ) {
      variants.add(variant);
    }
  }

  const supportsLoading = /\b(loading|isLoading|aria-busy|loadingIndicator|Pending|Spinner)\b/.test(
    content,
  );
  const supportsIcon =
    /\b(startIcon|endIcon|leadingIcon|trailingIcon|icon|PrefixIcon|SuffixIcon|svg)\b/i.test(
      content,
    );
  const supportsPolymorphic = /\b(asChild|Slot|as\?:|component\?:|ElementType|Polymorphic)\b/.test(
    content,
  );

  return {
    exports: [...exports].sort(),
    props: [...props].sort(),
    aria: [...aria].sort(),
    keyboard: [...keyboard].sort(),
    stateHooks: [...stateHooks].sort(),
    styling: [...styling].sort(),
    sizes: [...sizes].sort(),
    variants: [...variants].sort(),
    supportsLoading,
    supportsIcon,
    supportsPolymorphic,
  };
}

function scoreComponentCandidate(relPath: string, slug: string): number {
  const lower = relPath.toLowerCase();
  let score = 0;
  if (slug === 'shadcn-ui' && lower.includes('apps/v4/registry/new-york-v4/ui/')) score += 100;
  if (slug === 'magicui' && lower.includes('apps/www/registry/magicui/')) score += 100;
  if (slug === 'material-ui' && lower.startsWith('packages/mui-material/src/')) score += 100;
  if (slug === 'radix-primitives' && lower.startsWith('packages/react/')) score += 100;
  if (slug === 'headlessui' && lower.startsWith('packages/@headlessui-react/src/components/'))
    score += 100;
  if (slug === 'seed-design' && lower.startsWith('packages/react/src/components/')) score += 100;
  if (slug === 'seed-design' && lower.startsWith('packages/react-headless/')) score += 60;
  if (slug === 'astryx' && lower.startsWith('packages/core/src/')) score += 100;
  if (lower.includes('/src/')) score += 20;
  if (lower.endsWith('.tsx')) score += 10;
  else if (lower.endsWith('.js') || lower.endsWith('.jsx')) score += 8;
  else if (lower.endsWith('.d.ts')) score += 5;
  if (lower.includes('/select/select.')) score += 15;
  if (lower.includes('/select/selectinput.')) score += 15;
  if (lower.includes('/button/button.')) score += 15;
  if (lower.includes('/index.')) score -= 10;
  score -= relPath.split('/').length;
  return score;
}

function analyzeCoreComponents(
  repoDir: string,
  slug: string,
  walked: WalkedRepoIndex,
): AnalyzedComponentRecord[] {
  const preferredSources = walked.sourceFiles.filter(isPreferredComponentSourcePath);
  const records: AnalyzedComponentRecord[] = [];

  for (const canonicalName of CORE_COMPONENTS) {
    const matchers = CORE_COMPONENT_MATCHERS[canonicalName];
    const matchedSources = preferredSources
      .filter((relPath) => matchers.some((rx) => rx.test(relPath)))
      .sort(
        (a, b) =>
          scoreComponentCandidate(b, slug) - scoreComponentCandidate(a, slug) || a.localeCompare(b),
      )
      .slice(0, 6);

    if (matchedSources.length === 0) continue;

    const compLower = canonicalName.toLowerCase();
    const relatedTests = walked.testFiles
      .filter((f) => f.toLowerCase().includes(compLower))
      .slice(0, 5);
    const relatedDocs = walked.docFiles
      .filter((f) => f.toLowerCase().includes(compLower))
      .slice(0, 5);

    const exportSet = new Set<string>();
    const propSet = new Set<string>();
    const ariaSet = new Set<string>();
    const keySet = new Set<string>();
    const hookSet = new Set<string>();
    const styleSet = new Set<string>();
    const sizeSet = new Set<string>();
    const variantSet = new Set<string>();
    let supportsLoading = false;
    let supportsIconComposition = false;
    let supportsAsChildOrPolymorphic = false;

    for (const relPath of matchedSources) {
      const content = safeReadSnippet(repoDir, relPath);
      if (!content) continue;
      const sig = extractSignalsFromSource(content);
      sig.exports.forEach((x) => exportSet.add(x));
      sig.props.forEach((x) => propSet.add(x));
      sig.aria.forEach((x) => ariaSet.add(x));
      sig.keyboard.forEach((x) => keySet.add(x));
      sig.stateHooks.forEach((x) => hookSet.add(x));
      sig.styling.forEach((x) => styleSet.add(x));
      sig.sizes.forEach((x) => sizeSet.add(x));
      sig.variants.forEach((x) => variantSet.add(x));
      if (sig.supportsLoading) supportsLoading = true;
      if (sig.supportsIcon) supportsIconComposition = true;
      if (sig.supportsPolymorphic) supportsAsChildOrPolymorphic = true;
    }

    records.push({
      name: canonicalName,
      canonicalName,
      sourceFiles: matchedSources,
      testFiles: relatedTests,
      docFiles: relatedDocs,
      exportedSymbols: [...exportSet].sort().slice(0, 16),
      propsDetected: [...propSet].sort(),
      ariaAttributes: [...ariaSet].sort(),
      keyboardInteractions: [...keySet].sort(),
      stateHooks: [...hookSet].sort(),
      stylingMechanisms: [...styleSet].sort(),
      sizeTokens: [...sizeSet].sort(
        (a, b) =>
          KNOWN_SIZES.indexOf(a as (typeof KNOWN_SIZES)[number]) -
          KNOWN_SIZES.indexOf(b as (typeof KNOWN_SIZES)[number]),
      ),
      variantProps: [...variantSet].sort(),
      supportsLoading,
      supportsIconComposition,
      supportsAsChildOrPolymorphic,
    });
  }

  return records;
}

const PLACEHOLDER_VERSIONS = new Set(['0.0.0', '0.0.1', '0.1.0']);

const PREFERRED_WORKSPACE_PACKAGE_PATHS: readonly string[] = [
  'packages/react/radix-ui/package.json',
  'packages/react/dialog/package.json',
  'packages/mui-material/package.json',
  'packages/@headlessui-react/package.json',
  'packages/shadcn/package.json',
  'packages/react/package.json',
  'packages/core/package.json',
];

function parseSemverTuple(version: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!m) return null;
  return [Number.parseInt(m[1]!, 10), Number.parseInt(m[2]!, 10), Number.parseInt(m[3]!, 10)];
}

function compareSemverDesc(a: string, b: string): number {
  const ta = parseSemverTuple(a);
  const tb = parseSemverTuple(b);
  if (!ta && !tb) return 0;
  if (!ta) return 1;
  if (!tb) return -1;
  for (let i = 0; i < 3; i += 1) {
    if (ta[i]! !== tb[i]!) return tb[i]! - ta[i]!;
  }
  return a.localeCompare(b);
}

function readGitTagVersion(repoDir: string): string | null {
  try {
    const out = execFileSync(
      'git',
      [
        '--no-pager',
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'core.sshCommand=false',
        '-c',
        'protocol.allow=never',
        '-c',
        'protocol.ext.allow=never',
        '-c',
        'submodule.recurse=false',
        'describe',
        '--tags',
        '--abbrev=0',
      ],
      {
        cwd: repoDir,
        env: {
          ...process.env,
          GIT_NO_LAZY_FETCH: '1',
          GIT_ALLOW_PROTOCOL: '',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_TERMINAL_PROMPT: '0',
          GIT_SSH_COMMAND: 'false',
        },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 5000,
      },
    ).trim();
    const cleaned = out.replace(/^.*@/, '').replace(/^v/i, '');
    return parseSemverTuple(cleaned) ? cleaned : null;
  } catch {
    return null;
  }
}

function readRootPackageMeta(
  repoDir: string,
  walked?: WalkedRepoIndex,
): {
  version: string;
  versionSource?: string;
  allDeps: string[];
  scripts: string[];
} {
  const pkgPath = path.join(repoDir, 'package.json');
  let rootVersion = '0.0.0';
  let rootPrivate = false;
  let rootName: string | undefined;
  let allDeps: string[] = [];
  let scripts: string[] = [];

  if (existsSync(pkgPath)) {
    try {
      const raw = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
        name?: string;
        private?: boolean;
        version?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
      };
      rootPrivate = Boolean(raw.private);
      rootName = typeof raw.name === 'string' ? raw.name : undefined;
      rootVersion =
        typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '0.0.0';
      const deps = new Set<string>([
        ...Object.keys(raw.dependencies ?? {}),
        ...Object.keys(raw.devDependencies ?? {}),
        ...Object.keys(raw.peerDependencies ?? {}),
      ]);
      allDeps = [...deps].sort();
      scripts = Object.keys(raw.scripts ?? {}).sort();
    } catch {
      // Ignore malformed root package.json
    }
  }

  let resolvedVersion = rootVersion;
  let versionSource = !rootPrivate && rootName ? rootName : undefined;

  // For private monorepo roots or placeholder root versions (0.0.0 / 0.0.1 / 0.1.0),
  // resolve the real published package version from workspace packages or git tags.
  if (rootPrivate || PLACEHOLDER_VERSIONS.has(rootVersion)) {
    const readSubManifest = (relPath: string): { name?: string; version: string } | null => {
      const fullPath = path.join(repoDir, relPath);
      if (!existsSync(fullPath)) return null;
      try {
        const sub = JSON.parse(readFileSync(fullPath, 'utf8')) as {
          name?: string;
          private?: boolean;
          version?: string;
        };
        if (sub.private) return null;
        if (
          typeof sub.version === 'string' &&
          sub.version.trim() &&
          parseSemverTuple(sub.version) &&
          !PLACEHOLDER_VERSIONS.has(sub.version.trim())
        ) {
          return {
            name: typeof sub.name === 'string' ? sub.name : undefined,
            version: sub.version.trim(),
          };
        }
      } catch {
        // Ignore malformed sub-package manifest
      }
      return null;
    };

    let found: { name?: string; version: string } | null = null;
    for (const relPath of PREFERRED_WORKSPACE_PACKAGE_PATHS) {
      found = readSubManifest(relPath);
      if (found) break;
    }

    if (!found && walked) {
      const candidates: Array<{ name?: string; version: string; priority: number }> = [];
      for (const relPath of walked.packageJsonFiles) {
        if (!relPath.startsWith('packages/')) continue;
        const manifest = readSubManifest(relPath);
        if (!manifest) continue;
        const priority = relPath.startsWith('packages/react/') ? 2 : 1;
        candidates.push({ ...manifest, priority });
      }
      candidates.sort((a, b) => b.priority - a.priority || compareSemverDesc(a.version, b.version));
      if (candidates[0]) {
        found = { name: candidates[0].name, version: candidates[0].version };
      }
    }

    if (found) {
      resolvedVersion = found.version;
      versionSource = found.name;
    } else if (PLACEHOLDER_VERSIONS.has(rootVersion)) {
      const gitTagVer = readGitTagVersion(repoDir);
      if (gitTagVer) {
        resolvedVersion = gitTagVer;
        versionSource = 'git-tag';
      }
    }
  }

  return {
    version: resolvedVersion,
    versionSource,
    allDeps,
    scripts,
  };
}

function collectKeyEvidenceFiles(
  walked: WalkedRepoIndex,
  predicates: Array<(relPath: string) => boolean>,
  limit = 6,
): string[] {
  const all = [
    ...walked.docFiles,
    ...walked.configFiles,
    ...walked.packageJsonFiles,
    ...walked.sourceFiles,
    ...walked.testFiles,
  ];
  const matched: string[] = [];
  const seen = new Set<string>();
  for (const pred of predicates) {
    for (const file of all) {
      if (seen.has(file)) continue;
      if (pred(file)) {
        seen.add(file);
        matched.push(file);
        if (matched.length >= limit) return matched;
      }
    }
  }
  return matched;
}

function buildTwelveDimensions(
  target: OssRepoBenchmarkTarget,
  walked: WalkedRepoIndex,
  components: AnalyzedComponentRecord[],
  pkgMeta: { version: string; versionSource?: string; allDeps: string[]; scripts: string[] },
  stats: LibraryAnalysisStats,
  commitSha: string,
): Record<Q41DimensionKey, DimensionEvidence> {
  const allProps = [...new Set(components.flatMap((c) => c.propsDetected))].sort();
  const allAria = [...new Set(components.flatMap((c) => c.ariaAttributes))].sort();
  const allKeyboard = [...new Set(components.flatMap((c) => c.keyboardInteractions))].sort();
  const allHooks = [...new Set(components.flatMap((c) => c.stateHooks))].sort();
  const allStyling = [...new Set(components.flatMap((c) => c.stylingMechanisms))].sort();
  const componentFiles = components.flatMap((c) => c.sourceFiles).slice(0, 6);

  const hasAsChild = components.some((c) => c.propsDetected.includes('asChild'));
  const hasSlotProps = components.some(
    (c) => c.propsDetected.includes('slotProps') || c.propsDetected.includes('slots'),
  );
  const hasControllable = allHooks.some((h) => h.includes('Controllable') || h === 'useControlled');
  const hasFocusManagement =
    allHooks.some((h) => h.includes('Focus')) ||
    walked.sourceFiles.some((f) => /focus-(scope|trap|guard)/i.test(f));
  const hasDismissable = walked.sourceFiles.some((f) =>
    /dismiss(a|i)ble-layer|click-?away/i.test(f),
  );
  const hasPortal =
    allHooks.includes('Portal') || walked.sourceFiles.some((f) => /portal/i.test(f));
  const hasRtl = walked.sourceFiles.some((f) => /direction|rtl/i.test(f));
  const hasImeGuard =
    walked.docFiles.some((f) => /(?:^|[^a-z])ime(?:[^a-z]|$)/i.test(f)) ||
    walked.sourceFiles.some((f) => /(?:^|[^a-z])ime(?:[^a-z]|$)/i.test(f));
  const hasSsrTest =
    walked.sourceFiles.some((f) => /ssr/i.test(f)) ||
    walked.configFiles.some((f) => /ssr/i.test(f));
  const hasPlaywright = walked.configFiles.some((f) => f.toLowerCase().includes('playwright'));
  const hasVitest = walked.configFiles.some((f) => f.toLowerCase().includes('vitest'));
  const hasJest = walked.configFiles.some((f) => f.toLowerCase().includes('jest'));
  const hasPerfConfig = walked.configFiles.some((f) => f.toLowerCase().includes('perf'));
  const hasChangelog = walked.docFiles.some((f) => /changelog|release/i.test(f));
  const hasCodemod =
    walked.packageJsonFiles.some((f) => /codemod|migration/i.test(f)) ||
    walked.sourceFiles.some((f) => /codemod/i.test(f));

  const api: DimensionEvidence = {
    dimension: 'api',
    summary:
      components.length > 0
        ? `Analyzed ${components.length} core component families exposing ${allProps.length} recurring API props (${allProps.slice(0, 8).join(', ') || 'standard props'}). ${hasAsChild ? 'Supports Slot/asChild delegation.' : hasSlotProps ? 'Supports slot/slotProps customization.' : 'Uses direct React component composition.'}`
        : `Inspected ${stats.totalSourceFiles} source files across ${stats.packageCount} workspace packages.`,
    signals: [
      ...allProps.slice(0, 10).map((p) => `prop:${p}`),
      hasAsChild
        ? 'composition:asChild-slot'
        : hasSlotProps
          ? 'composition:slotProps'
          : 'composition:compound-or-direct',
    ],
    evidenceFiles: componentFiles.length > 0 ? componentFiles : walked.sourceFiles.slice(0, 4),
    metrics: {
      coreComponentsFound: components.length,
      uniquePropsDetected: allProps.length,
      polymorphicComponents: components.filter((c) => c.supportsAsChildOrPolymorphic).length,
    },
  };

  const architectureFiles = collectKeyEvidenceFiles(walked, [
    (f) => /architecture\.md|tech\.md|philosophy\.md/i.test(f),
    (f) => f === 'package.json' || (f.startsWith('packages/') && f.endsWith('/package.json')),
  ]);
  const architecture: DimensionEvidence = {
    dimension: 'architecture',
    summary: `Structured as a ${stats.packageCount > 1 ? `multi-package workspace (${stats.packageCount} package.json manifests)` : 'single-package repository'} in the "${target.category}" category with ${stats.totalSourceFiles} source files and ${stats.hasTypeScript ? 'TypeScript-first' : 'JavaScript'} implementation.`,
    signals: [
      `category:${target.category}`,
      stats.packageCount > 1 ? `monorepo:${stats.packageCount}-packages` : 'single-package',
      walked.packageJsonFiles.some((f) => /headless/i.test(f))
        ? 'headless-styled-split'
        : 'unified-layer',
      walked.configFiles.some((f) => f.endsWith('registry.json')) ||
      walked.sourceFiles.some((f) => f.includes('registry/'))
        ? 'source-registry-distribution'
        : 'npm-package-distribution',
    ],
    evidenceFiles: architectureFiles,
    metrics: {
      packageCount: stats.packageCount,
      totalSourceFiles: stats.totalSourceFiles,
      hasTypeScript: stats.hasTypeScript,
    },
  };

  const state: DimensionEvidence = {
    dimension: 'state',
    summary: `${hasControllable ? 'Uses explicit controlled/uncontrolled state synchronization hooks' : 'Uses React local/context state hooks'} (${allHooks.slice(0, 8).join(', ') || 'standard React hooks'}) across interactive component families.`,
    signals: [
      hasControllable ? 'controlled-and-uncontrolled-state' : 'react-state-hooks',
      ...allHooks.slice(0, 8).map((h) => `primitive:${h}`),
    ],
    evidenceFiles: collectKeyEvidenceFiles(walked, [
      (f) =>
        /controllable|use-?controlled|state|context/i.test(f) &&
        SOURCE_EXTENSIONS.has(path.extname(f)),
      (f) => componentFiles.includes(f),
    ]),
    metrics: {
      statePrimitivesDetected: allHooks.length,
      hasControllableStateHook: hasControllable,
    },
  };

  const accessibility: DimensionEvidence = {
    dimension: 'accessibility',
    summary: `Detected ${allAria.length} WAI-ARIA attributes/roles and ${allKeyboard.length} explicit keyboard interaction keys across analyzed components${hasFocusManagement ? ', backed by dedicated focus-scope/focus-trap primitives' : ''}.`,
    signals: [
      ...allAria.slice(0, 10),
      ...allKeyboard.slice(0, 6).map((k) => `key:${k}`),
      ...(hasFocusManagement ? ['dedicated-focus-management'] : []),
    ],
    evidenceFiles: collectKeyEvidenceFiles(walked, [
      (f) =>
        /focus-(scope|trap|guard)|accessible|aria|keyboard/i.test(f) &&
        SOURCE_EXTENSIONS.has(path.extname(f)),
      (f) => componentFiles.includes(f),
    ]),
    metrics: {
      ariaAttributesCount: allAria.length,
      keyboardKeysCount: allKeyboard.length,
      hasFocusManagement,
    },
  };

  const interaction: DimensionEvidence = {
    dimension: 'interaction',
    summary: `Interaction layer combines ${hasDismissable ? 'dismissable-layer / outside-click handling' : 'component-level event handlers'}${hasPortal ? ', portal layering' : ''}${allKeyboard.length > 0 ? `, keyboard triggers (${allKeyboard.slice(0, 6).join(', ')})` : ''}${stats.hasAnimationPrimitives ? ', and motion/animation primitives' : ''}.`,
    signals: [
      ...(hasDismissable ? ['dismissable-layer'] : []),
      ...(hasPortal ? ['portal-layering'] : []),
      ...(stats.hasAnimationPrimitives ? ['motion-primitives'] : []),
      ...allKeyboard.slice(0, 6).map((k) => `keyboard:${k}`),
    ],
    evidenceFiles: collectKeyEvidenceFiles(walked, [
      (f) => /dismiss(a|i)ble|portal|popper|floating|prevent-scroll|presence/i.test(f),
      (f) => componentFiles.includes(f),
    ]),
    metrics: {
      hasDismissableLayer: hasDismissable,
      hasPortal,
      hasAnimationPrimitives: stats.hasAnimationPrimitives,
    },
  };

  const styling: DimensionEvidence = {
    dimension: 'styling',
    summary:
      allStyling.length > 0
        ? `Styling mechanisms detected: ${allStyling.join(', ')} (${walked.styleFiles.length} CSS/SCSS files; CSS variables: ${String(stats.hasCssVariables)}; Tailwind: ${String(stats.hasTailwind)}).`
        : `Unstyled or minimal-CSS surface (${walked.styleFiles.length} CSS/SCSS files) delegating visual presentation to consumers.`,
    signals: [
      ...(allStyling.length > 0 ? allStyling : ['unstyled-consumer-owned']),
      ...(stats.hasCssVariables ? ['css-custom-properties'] : []),
      ...(stats.hasDataAttributes ? ['data-state-styling-hooks'] : []),
    ],
    evidenceFiles: collectKeyEvidenceFiles(walked, [
      (f) => /theme|token|recipe|qvism|stylex|tailwind|styled/i.test(f),
      (f) => walked.styleFiles.includes(f),
    ]),
    metrics: {
      styleFileCount: walked.styleFiles.length,
      hasCssVariables: stats.hasCssVariables,
      hasTailwind: stats.hasTailwind,
      hasDataAttributes: stats.hasDataAttributes,
    },
  };

  const edgeCases: DimensionEvidence = {
    dimension: 'edgeCases',
    summary: `Edge-case handling signals: ${
      [
        hasRtl ? 'RTL/direction support' : null,
        hasImeGuard ? 'CJK/IME composition guard' : null,
        hasSsrTest ? 'SSR hydration checks' : null,
        hasPortal ? 'nested portal/z-index layering' : null,
        hasDismissable ? 'nested overlay dismissal' : null,
      ]
        .filter(Boolean)
        .join(', ') || 'standard component boundary handling'
    }.`,
    signals: [
      ...(hasRtl ? ['rtl-direction-support'] : []),
      ...(hasImeGuard ? ['ime-composition-guard'] : []),
      ...(hasSsrTest ? ['ssr-hydration-testing'] : []),
      ...(hasPortal ? ['nested-overlay-portal'] : []),
    ],
    evidenceFiles: collectKeyEvidenceFiles(walked, [
      (f) => /(?:^|[^a-z])ime(?:[^a-z]|$)|direction|rtl|ssr|hydration|prevent-scroll/i.test(f),
      (f) => componentFiles.includes(f),
    ]),
    metrics: {
      hasRtl,
      hasImeGuard,
      hasSsrTest,
    },
  };

  const testing: DimensionEvidence = {
    dimension: 'testing',
    summary: `Found ${stats.totalTestFiles} test files using ${
      [hasVitest ? 'Vitest' : null, hasJest ? 'Jest' : null, hasPlaywright ? 'Playwright' : null]
        .filter(Boolean)
        .join(' + ') || 'repository test scripts'
    }.`,
    signals: [
      ...(hasVitest ? ['runner:vitest'] : []),
      ...(hasJest ? ['runner:jest'] : []),
      ...(hasPlaywright ? ['runner:playwright-e2e'] : []),
      `test-files:${stats.totalTestFiles}`,
    ],
    evidenceFiles: collectKeyEvidenceFiles(walked, [
      (f) => /vitest|jest|playwright/i.test(f),
      (f) => walked.testFiles.includes(f),
    ]),
    metrics: {
      totalTestFiles: stats.totalTestFiles,
      hasVitest,
      hasJest,
      hasPlaywright,
    },
  };

  const performance: DimensionEvidence = {
    dimension: 'performance',
    summary: `Performance posture: ${stats.packageCount > 5 ? 'fine-grained per-package tree-shaking' : 'modular component imports'}; ${allStyling.includes('styled-engine') ? 'runtime CSS-in-JS (with zero-runtime Pigment option if present)' : 'zero-runtime CSS/Tailwind/unstyled overhead'}${hasPerfConfig ? '; dedicated Playwright perf suite present' : ''}.`,
    signals: [
      stats.packageCount > 5 ? 'per-package-treeshaking' : 'module-level-imports',
      allStyling.includes('styled-engine')
        ? 'runtime-css-in-js-cost'
        : 'low-runtime-style-overhead',
      ...(hasPerfConfig ? ['perf-benchmark-suite'] : []),
    ],
    evidenceFiles: collectKeyEvidenceFiles(walked, [
      (f) => /perf|pigment|stylex|treeshak|bundle/i.test(f),
      (f) => f === 'package.json',
    ]),
    metrics: {
      hasPerfSuite: hasPerfConfig,
      usesRuntimeCssInJs: allStyling.includes('styled-engine'),
      packageCount: stats.packageCount,
    },
  };

  const documentation: DimensionEvidence = {
    dimension: 'documentation',
    summary: `Repository includes ${stats.totalDocFiles} Markdown/MDX documentation files${stats.hasStorybook ? ', Storybook interactive catalog' : ''}${walked.docFiles.some((f) => f.endsWith('AGENTS.md')) ? ', and AI agent documentation (AGENTS.md)' : ''}.`,
    signals: [
      `doc-files:${stats.totalDocFiles}`,
      ...(stats.hasStorybook ? ['storybook-catalog'] : []),
      ...(walked.docFiles.some((f) => f.endsWith('AGENTS.md')) ? ['ai-agents-guide'] : []),
      ...(walked.sourceFiles.some((f) => f.includes('mcp')) ||
      walked.packageJsonFiles.some((f) => f.includes('mcp'))
        ? ['mcp-docs-integration']
        : []),
    ],
    evidenceFiles: collectKeyEvidenceFiles(walked, [
      (f) => /^readme\.md$/i.test(f) || /architecture\.md|philosophy\.md|agents\.md/i.test(f),
      (f) => walked.docFiles.includes(f),
    ]),
    metrics: {
      totalDocFiles: stats.totalDocFiles,
      hasStorybook: stats.hasStorybook,
    },
  };

  const evolution: DimensionEvidence = {
    dimension: 'evolution',
    summary: `Inspected at commit ${commitSha.slice(0, 12)} (${pkgMeta.versionSource ? `${pkgMeta.versionSource} ` : 'package '}v${pkgMeta.version}). ${hasChangelog ? 'Maintains explicit release/changelog history' : 'Tracks evolution via git history'}${hasCodemod ? ' and automated codemods/migration tooling' : ''}.`,
    signals: [
      `commit:${commitSha.slice(0, 12)}`,
      ...(hasChangelog ? ['changelog-or-release-docs'] : []),
      ...(hasCodemod ? ['automated-codemods'] : []),
      ...(pkgMeta.allDeps.some((d) => d.includes('changeset')) ? ['changesets-versioning'] : []),
    ],
    evidenceFiles: collectKeyEvidenceFiles(walked, [
      (f) => /changelog|release|migration|codemod|contributing/i.test(f),
      (f) => f === 'package.json',
    ]),
    metrics: {
      commitShortSha: commitSha.slice(0, 12),
      hasChangelog,
      hasCodemod,
    },
  };

  const tradeoffs: DimensionEvidence = {
    dimension: 'tradeoffs',
    summary: buildTradeoffSummary(target.category, stats, allStyling, hasAsChild, hasSlotProps),
    signals: [
      `category-tradeoff:${target.category}`,
      ...(allStyling.includes('styled-engine') ? ['tradeoff:rich-theming-vs-runtime-weight'] : []),
      ...(target.category === 'headless' ? ['tradeoff:max-visual-control-vs-design-effort'] : []),
      ...(target.category === 'source-distribution'
        ? ['tradeoff:full-code-ownership-vs-manual-upgrades']
        : []),
      ...(target.category === 'creative'
        ? ['tradeoff:high-visual-impact-vs-a11y-and-motion-budget']
        : []),
      ...(target.category === 'product'
        ? ['tradeoff:opinionated-ergonomics-vs-brand-coupling']
        : []),
    ],
    evidenceFiles: architectureFiles.slice(0, 4),
    metrics: {
      category: target.category,
      coreCoverageCount: components.length,
    },
  };

  return {
    api,
    architecture,
    state,
    accessibility,
    interaction,
    styling,
    edgeCases,
    testing,
    performance,
    documentation,
    evolution,
    tradeoffs,
  };
}

function buildTradeoffSummary(
  category: OssRepoBenchmarkTarget['category'],
  stats: LibraryAnalysisStats,
  styling: string[],
  hasAsChild: boolean,
  hasSlotProps: boolean,
): string {
  switch (category) {
    case 'headless':
      return `Excels at accessibility, keyboard behavior, and ${hasAsChild ? 'asChild slot composition' : 'zero style lock-in'}, but requires teams to build their own token, styling, and visual craft layer.`;
    case 'source-distribution':
      return `Provides immediate full source ownership and Tailwind+CVA ergonomics with zero opaque wrapper lock-in, trading away automated semver upgrades in favor of local maintenance.`;
    case 'creative':
      return `Delivers high visual craft and motion-rich hero/marketing components (${stats.totalSourceFiles} source files), but requires strict reduced-motion and accessibility verification before core product adoption.`;
    case 'product':
      return `Encodes real-world product ergonomics, semantic tokens, and mobile/Korean UX patterns out of the box, trading off some brand neutrality for opinionated defaults.`;
    case 'component':
      return `Provides comprehensive component coverage (${hasSlotProps ? 'slot/slotProps extensibility' : 'typed component APIs'}) and ready-to-ship visual consistency, with ${styling.includes('styled-engine') ? 'higher theming abstraction and runtime style overhead' : 'structured theme/token conventions'} to manage.`;
  }
}

function synthesizePatternsAndDecisions(
  target: OssRepoBenchmarkTarget,
  commitSha: string,
  components: AnalyzedComponentRecord[],
  dimensions: Record<Q41DimensionKey, DimensionEvidence>,
  analyzedAt: string,
): {
  patterns: KnowledgePatternEntry[];
  antiPatterns: KnowledgePatternEntry[];
  decisions: DecisionRationale[];
} {
  const shortSha = commitSha.slice(0, 12);
  const evidenceRef = (relPaths: string[]): string =>
    relPaths.length > 0
      ? relPaths
          .slice(0, 3)
          .map((p) => `${target.slug}@${shortSha}:${p}`)
          .join(', ')
      : `${target.slug}@${shortSha}`;

  const patterns: KnowledgePatternEntry[] = [
    {
      id: `${target.slug}-architecture-pattern`,
      title: `${target.name}: ${target.category} Architecture & Composition`,
      category: 'component-pattern',
      summary: dimensions.architecture.summary,
      guidance: `${dimensions.api.summary} Evidence: ${evidenceRef(dimensions.api.evidenceFiles)}.`,
      tradeoffs: {
        pros: [dimensions.api.summary, dimensions.performance.summary],
        cons: [dimensions.tradeoffs.summary],
      },
      sourceIds: [target.id],
      visibility: target.visibility,
      tags: [
        'architecture',
        target.category,
        target.slug,
        ...components.map((c) => c.canonicalName.toLowerCase()),
      ],
      verified: true,
    },
    {
      id: `${target.slug}-a11y-interaction-pattern`,
      title: `${target.name}: Accessibility & Interaction Discipline`,
      category: 'interaction-pattern',
      summary: dimensions.accessibility.summary,
      guidance: `${dimensions.interaction.summary} Evidence: ${evidenceRef(dimensions.accessibility.evidenceFiles)}.`,
      tradeoffs: {
        pros: ['Grounded WAI-ARIA roles/attributes and keyboard interaction model.'],
        cons: ['Requires preserving semantic props and focus guards when wrapping components.'],
      },
      sourceIds: [target.id],
      visibility: target.visibility,
      tags: ['accessibility', 'interaction', target.slug, 'global'],
      verified: true,
    },
    {
      id: `${target.slug}-styling-token-pattern`,
      title: `${target.name}: Styling & Token Extensibility`,
      category: 'visual-pattern',
      summary: dimensions.styling.summary,
      guidance: `Adopt matching styling contract (${dimensions.styling.signals.slice(0, 5).join(', ')}) aligned with project distribution goals. Evidence: ${evidenceRef(dimensions.styling.evidenceFiles)}.`,
      tradeoffs: {
        pros: [dimensions.styling.summary],
        cons: [dimensions.tradeoffs.summary],
      },
      sourceIds: [target.id],
      visibility: target.visibility,
      tags: ['styling', 'tokens', target.slug],
      verified: true,
    },
  ];

  // Add component-specific patterns for core interactive components found (Dialog, Button, Select, Sheet)
  for (const comp of components) {
    if (!['Button', 'Dialog', 'Select', 'Sheet', 'Tabs'].includes(comp.canonicalName)) {
      continue;
    }
    patterns.push({
      id: `${target.slug}-${comp.canonicalName.toLowerCase()}-pattern`,
      title: `${target.name}: ${comp.canonicalName} Component Pattern`,
      category: 'component-pattern',
      summary: `${comp.canonicalName} exposes ${comp.propsDetected.length} detected API props (${comp.propsDetected.slice(0, 6).join(', ') || 'standard props'}) with ${comp.ariaAttributes.length} ARIA signals and ${comp.keyboardInteractions.length} keyboard hooks.`,
      guidance: `Reference ${evidenceRef(comp.sourceFiles)} for ${comp.canonicalName} composition, state (${comp.stateHooks.slice(0, 4).join(', ') || 'React state'}), and styling (${comp.stylingMechanisms.join(', ') || 'unstyled'}).`,
      tradeoffs: {
        pros: [
          comp.supportsAsChildOrPolymorphic
            ? 'Supports polymorphic / slot composition.'
            : 'Explicit predictable component API.',
          comp.ariaAttributes.length > 0
            ? `Explicit ARIA coverage (${comp.ariaAttributes.slice(0, 4).join(', ')}).`
            : 'Lightweight semantic HTML wrapper.',
        ],
        cons: [
          comp.supportsLoading
            ? 'Requires consistent loading state token contract.'
            : 'Loading state feedback must be layered explicitly by design system.',
        ],
      },
      sourceIds: [target.id],
      visibility: target.visibility,
      tags: [comp.canonicalName.toLowerCase(), target.category, target.slug],
      verified: true,
    });
  }

  const antiPatterns: KnowledgePatternEntry[] = [
    {
      id: `${target.slug}-anti-pattern-copy-without-abstraction`,
      title: `Avoid Blindly Copying ${target.name} Internals Without Boundary Abstraction`,
      category: 'anti-pattern',
      summary: `Directly cloning ${target.name} implementation details or coupling brand tokens to upstream internals creates brittle upgrades and breaks Q7 originality / Q44 clean-room boundaries.`,
      guidance: `Extract behavioral contracts (accessibility, state, keyboard, edge cases) from ${target.slug}@${shortSha} into Design System Studio specs instead of copying raw upstream files.`,
      tradeoffs: {
        pros: ['Preserves brand originality and legal/license cleanliness.'],
        cons: ['Requires explicit spec authoring for generated components.'],
      },
      sourceIds: [target.id],
      visibility: target.visibility,
      tags: ['anti-pattern', 'governance', target.slug],
      verified: true,
    },
  ];

  const decisions: DecisionRationale[] = [
    {
      id: `dec-benchmark-${target.slug}`,
      title: `Benchmark Adoption Strategy for ${target.name}`,
      purpose: `Determine how Design System Studio extracts architectural lessons from ${target.name} (${target.category}) while honoring Q41-Q44 boundaries.`,
      chosen: `Use ${target.name}@${shortSha} as a redistributable knowledge reference for ${target.category} patterns (${components.map((c) => c.canonicalName).join(', ') || 'architecture'}).`,
      alternatives: [
        {
          option: `Bundle raw ${target.name} source files directly into generated plugin artifacts`,
          pros: ['Immediate copy-paste fidelity'],
          cons: [
            'Violates Q44 source separation',
            'Bloats plugin distribution',
            'Couples downstream design systems to upstream internals',
          ],
          rejectedReason:
            'Q44 mandates separating raw benchmark clones in .benchmark-workspace/ from published versioned knowledge.',
        },
      ],
      impact: [
        `Informs ${target.category} design system generation`,
        `Provides verified Q41 12-dimension evidence from commit ${shortSha}`,
      ],
      verificationStatus: 'verified',
      sources: [
        target.repoUrl,
        ...dimensions.architecture.evidenceFiles
          .slice(0, 3)
          .map((f) => `${target.slug}@${shortSha}:${f}`),
      ],
      decidedAt: analyzedAt,
      author: 'dss-benchmark-pipeline',
    },
  ];

  return { patterns, antiPatterns, decisions };
}

export function analyzeOssRepository(
  target: OssRepoBenchmarkTarget,
  repoDir: string,
  commitSha: string,
  license: LicenseInspectionResult,
  options?: { branch?: string; now?: () => string },
): LibraryAnalysisResult {
  const analyzedAt = (options?.now ?? (() => new Date().toISOString()))();
  const walked = walkRepo(repoDir);
  const pkgMeta = readRootPackageMeta(repoDir, walked);
  const components = analyzeCoreComponents(repoDir, target.slug, walked);

  const hasTailwind =
    walked.configFiles.some((f) => f.toLowerCase().includes('tailwind')) ||
    pkgMeta.allDeps.some((d) => d.includes('tailwind')) ||
    components.some((c) => c.stylingMechanisms.includes('tailwind-utilities'));

  const hasCssVariables =
    components.some((c) => c.stylingMechanisms.includes('css-variables')) ||
    walked.styleFiles.slice(0, 8).some((f) => safeReadSnippet(repoDir, f, 8192).includes('--'));

  const hasDataAttributes = components.some((c) => c.stylingMechanisms.includes('data-attributes'));

  const hasAnimationPrimitives =
    pkgMeta.allDeps.some((d) => d === 'motion' || d === 'framer-motion') ||
    components.some((c) => c.stylingMechanisms.includes('motion'));

  const stats: LibraryAnalysisStats = {
    totalSourceFiles: walked.sourceFiles.length,
    totalTestFiles: walked.testFiles.length,
    totalDocFiles: walked.docFiles.length,
    packageCount: walked.packageJsonFiles.length,
    hasTypeScript:
      walked.sourceFiles.some((f) => f.endsWith('.ts') || f.endsWith('.tsx')) ||
      walked.configFiles.some((f) => f.includes('tsconfig')),
    hasStorybook:
      walked.configFiles.some((f) => f.toLowerCase().includes('storybook')) ||
      walked.sourceFiles.some((f) => f.includes('.stories.')),
    hasCssVariables,
    hasTailwind,
    hasDataAttributes,
    hasAnimationPrimitives,
  };

  const rawDimensions = buildTwelveDimensions(
    target,
    walked,
    components,
    pkgMeta,
    stats,
    commitSha,
  );
  const dimensions: Record<Q41DimensionKey, DimensionEvidence> = license.redistributionAllowed
    ? rawDimensions
    : {
        api: { ...rawDimensions.api, evidenceFiles: [] },
        architecture: { ...rawDimensions.architecture, evidenceFiles: [] },
        state: { ...rawDimensions.state, evidenceFiles: [] },
        accessibility: { ...rawDimensions.accessibility, evidenceFiles: [] },
        interaction: { ...rawDimensions.interaction, evidenceFiles: [] },
        styling: { ...rawDimensions.styling, evidenceFiles: [] },
        edgeCases: { ...rawDimensions.edgeCases, evidenceFiles: [] },
        testing: { ...rawDimensions.testing, evidenceFiles: [] },
        performance: { ...rawDimensions.performance, evidenceFiles: [] },
        documentation: { ...rawDimensions.documentation, evidenceFiles: [] },
        evolution: { ...rawDimensions.evolution, evidenceFiles: [] },
        tradeoffs: { ...rawDimensions.tradeoffs, evidenceFiles: [] },
      };

  const { patterns, antiPatterns, decisions } = license.redistributionAllowed
    ? synthesizePatternsAndDecisions(target, commitSha, components, dimensions, analyzedAt)
    : { patterns: [], antiPatterns: [], decisions: [] };

  return {
    sourceId: target.id,
    slug: target.slug,
    name: target.name,
    kind: target.kind,
    category: target.category,
    repoOrUrl: target.repoUrl,
    commitSha,
    branch: options?.branch,
    packageVersion: pkgMeta.version,
    license,
    redistributable: license.redistributionAllowed,
    visibility: target.visibility,
    analyzedAt,
    summary: target.summary,
    dimensions,
    components: license.redistributionAllowed ? components : [],
    patterns,
    antiPatterns,
    decisions,
    stats,
  };
}

export function analyzeRestrictedReference(
  target: RestrictedReferenceTarget,
  license: LicenseInspectionResult,
  options?: { now?: () => string },
): LibraryAnalysisResult {
  const analyzedAt = (options?.now ?? (() => new Date().toISOString()))();
  const boundaryNote = `Restricted non-redistributable reference (${license.licenseName}). No source files, tokens, or proprietary assets inspected or copied.`;

  const makeRestrictedDim = (dimension: Q41DimensionKey): DimensionEvidence => ({
    dimension,
    summary: boundaryNote,
    signals: ['restricted-reference-only', 'metadata-pointer-only'],
    evidenceFiles: [],
    metrics: {
      redistributable: false,
      sourceCopied: false,
    },
  });

  const dimensions: Record<Q41DimensionKey, DimensionEvidence> = {
    api: makeRestrictedDim('api'),
    architecture: makeRestrictedDim('architecture'),
    state: makeRestrictedDim('state'),
    accessibility: makeRestrictedDim('accessibility'),
    interaction: makeRestrictedDim('interaction'),
    styling: makeRestrictedDim('styling'),
    edgeCases: makeRestrictedDim('edgeCases'),
    testing: makeRestrictedDim('testing'),
    performance: makeRestrictedDim('performance'),
    documentation: {
      dimension: 'documentation',
      summary: `Official reference URL recorded as metadata pointer only (${target.referenceUrl}). ${target.restrictionTerms}`,
      signals: ['restricted-reference-only', 'external-url-pointer'],
      evidenceFiles: [],
      metrics: { redistributable: false },
    },
    evolution: makeRestrictedDim('evolution'),
    tradeoffs: {
      dimension: 'tradeoffs',
      summary: `Usage boundary: ${target.restrictionTerms}`,
      signals: ['restricted-reference-only', 'legal-usage-boundary'],
      evidenceFiles: [],
      metrics: { redistributable: false },
    },
  };

  const decision: DecisionRationale = {
    id: `dec-boundary-${target.slug}`,
    title: `Non-Redistribution Boundary for ${target.name}`,
    purpose: `Document why ${target.name} is recorded strictly as a non-redistributable metadata reference under Q6 and Q44.`,
    chosen: `Record ${target.name} with redistributable: false and exclude all source code, tokens, icons, and proprietary documentation text from Design System Studio knowledge.`,
    alternatives: [
      {
        option: `Scrape or extract component code and assets from ${target.name}`,
        pros: ['Direct component parity'],
        cons: ['Violates upstream terms of use and Q6/Q44 license hygiene'],
        rejectedReason: target.restrictionTerms,
      },
    ],
    impact: [
      `Guarantees zero proprietary code/asset leakage from ${target.name}`,
      'Documents external reference URL and usage boundaries for human reviewers',
    ],
    verificationStatus: 'verified',
    sources: [target.referenceUrl],
    decidedAt: analyzedAt,
    author: 'dss-benchmark-pipeline',
  };

  return {
    sourceId: target.id,
    slug: target.slug,
    name: target.name,
    kind: target.kind,
    category: target.category,
    repoOrUrl: target.referenceUrl,
    commitSha: 'reference-only',
    packageVersion: 'reference-only',
    license,
    redistributable: false,
    visibility: target.visibility,
    analyzedAt,
    summary: target.summary,
    dimensions,
    components: [],
    patterns: [],
    antiPatterns: [],
    decisions: [decision],
    stats: {
      totalSourceFiles: 0,
      totalTestFiles: 0,
      totalDocFiles: 0,
      packageCount: 0,
      hasTypeScript: false,
      hasStorybook: false,
      hasCssVariables: false,
      hasTailwind: false,
      hasDataAttributes: false,
      hasAnimationPrimitives: false,
    },
  };
}

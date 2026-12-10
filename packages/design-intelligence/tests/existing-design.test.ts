import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deriveFoundation,
  emptyObservations,
  generateDesignSystemBundle,
  observeComponentSource,
  observeProject,
  observeStyleText,
  observeWebsite,
  ReferenceSsrfError,
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function writeSampleProject(): string {
  const dir = makeTempDir('dss-existing-');
  const write = (relative: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true });
    writeFileSync(path.join(dir, relative), text);
  };
  write(
    'src/styles.css',
    `:root { --brand: #E8590C; --ink: #1D3557; --font-body: "Pretendard", sans-serif; }
body { font-family: var(--font-body); color: var(--ink); }
.btn { background:#E8590C; border-radius:6px }
.btn:hover { background:#e9590d }
.card { border-radius:12px; padding:24px }
.tag { border-radius:999px; background:#F1FAEE }
`,
  );
  write(
    'src/Button.tsx',
    `interface ButtonProps {
  variant?: 'primary' | 'ghost';
  size?: 'sm' | 'md';
}
export function Button({ variant = 'primary', size = 'md' }: ButtonProps) {
  return <button className={variant}>저장하기</button>;
}
`,
  );
  write(
    'src/Home.tsx',
    'export const Home = () => <main><h1>디자인 시스템을 만들어요</h1></main>;\n',
  );
  write('node_modules/lib/index.css', '.x { background: #00FF00; }');
  write('.cache/a.css', '.x { background: #0000FF; }');
  return dir;
}

describe('adopting an existing design from code', () => {
  it('keeps the brand color, ink, radii, font, locale and components of a project', () => {
    const projectDir = writeSampleProject();
    const observations = observeProject(projectDir);
    const foundation = deriveFoundation(observations, {
      generatedComponentNames: ['Button', 'Card', 'Badge'],
    });
    const token = (name: string) => foundation.mapping.find((entry) => entry.token === name);

    expect(token('color.brand.primary')?.value).toBe('#E8590C');
    expect(token('color.brand.primary')?.from.map((from) => from.value)).toEqual(
      expect.arrayContaining(['#E8590C', '#E9590D']),
    );
    expect(token('color.ink.primary')?.value).toBe('#1D3557');
    expect(token('color.surface.default')?.value).toBe('#F1FAEE');
    expect(token('radius.sm')?.value).toBe('6px');
    expect(token('radius.md')?.value).toBe('6px');
    expect(token('radius.lg')?.value).toBe('12px');
    expect(token('space.cardPadding')?.value).toBe('24px');
    expect(token('typography.font.body')?.value).toBe('"Pretendard", sans-serif');
    expect(foundation.locale).toBe('ko-KR');
    expect(foundation.components).toContainEqual(
      expect.objectContaining({
        name: 'Button',
        variants: { variant: ['primary', 'ghost'], size: ['sm', 'md'] },
        generatedAs: 'Button',
      }),
    );
    expect(observations.colors.map((color) => color.value)).not.toContain('#00FF00');
    expect(observations.colors.map((color) => color.value)).not.toContain('#0000FF');
    expect(foundation.unresolved).toContain(
      "No second brand color was found. The direction's accent color is used.",
    );
    expect(foundation.sources).toEqual([{ kind: 'code', origin: projectDir }]);

    const outDir = makeTempDir('dss-existing-bundle-');
    generateDesignSystemBundle(
      {
        brief: {
          projectId: 'adopt',
          prompt: 'Keep our brand',
          domain: 'commerce',
          locale: 'ko-KR',
        },
        tokenOverrides: foundation.tokenOverrides,
      },
      outDir,
    );
    const css = readFileSync(path.join(outDir, 'tokens', 'tokens.css'), 'utf8');
    expect(css).toContain('--dss-color-brand-primary: #E8590C;');
    expect(css).toContain('--dss-color-ink-primary: #1D3557;');
    expect(css).toContain('--dss-radius-md: 6px;');
    expect(css).toContain('--dss-radius-lg: 12px;');
    expect(css).toContain('--dss-space-cardPadding: 24px;');
    expect(css).toContain('--dss-typography-font-body: "Pretendard", sans-serif;');
  });

  it('never picks a generic family such as sans-serif as the brand font', () => {
    const observations = emptyObservations();
    observeStyleText(
      'body { font-family: sans-serif; } p { font-family: system-ui; } .x { font-family: "Pretendard", sans-serif; } code { font-family: monospace; }',
      'app.css',
      observations,
    );
    const fonts = Object.fromEntries(
      deriveFoundation(observations).mapping.map((entry) => [entry.token, entry.value]),
    );
    expect(fonts['typography.font.body']).toBe('"Pretendard", sans-serif');
    expect(fonts['typography.font.mono']).toBeUndefined();
  });

  it('never picks white as the brand color or a pill radius as the largest radius', () => {
    const observations = emptyObservations();
    observeStyleText(
      ':root { --button-primary: #FFFFFF; } .cta { background: #533AFD; border-radius: 4px; } .pill { border-radius: 100px; } .card { border-radius: 12px; }',
      'site.css',
      observations,
    );
    const tokens = Object.fromEntries(
      deriveFoundation(observations).mapping.map((entry) => [entry.token, entry.value]),
    );
    expect(tokens['color.brand.primary']).toBe('#533AFD');
    expect(tokens['radius.lg']).toBe('12px');
  });

  it('reads inline styles, Tailwind classes and cva variants', () => {
    const observations = emptyObservations();
    const source = `import { cva } from 'class-variance-authority';
const badgeVariants = cva('rounded-md px-2', {
  variants: {
    tone: { neutral: 'bg-[#F1F5F9]', danger: 'bg-[#DC2626] hover:bg-red-700' },
    size: { sm: 'p-[4px]', lg: 'p-[24px]' },
  },
});
export function Badge() {
  return <span style={{ background: 'rgb(29, 53, 87)', borderRadius: 6, padding: 12 }} className="text-[#1D3557] rounded-[10px]" />;
}
`;
    observeStyleText(source, 'Badge.tsx', observations);
    observeComponentSource(source, 'Badge.tsx', observations);

    const roles = (value: string) =>
      observations.colors.find((color) => color.value === value)?.roles ?? [];
    expect(roles('#1D3557')).toEqual(expect.arrayContaining(['background', 'text']));
    expect(roles('#DC2626')).toEqual(['background']);
    expect(observations.radii.map((radius) => radius.value).sort((a, b) => a - b)).toEqual([6, 10]);
    expect(observations.spacings.map((spacing) => spacing.value).sort((a, b) => a - b)).toEqual([
      4, 12, 24,
    ]);
    expect(observations.components).toEqual([
      {
        name: 'Badge',
        variants: { tone: ['neutral', 'danger'], size: ['sm', 'lg'] },
        origins: ['Badge.tsx'],
      },
    ]);
  });
});

describe('reading hostile or broken input', () => {
  const timed = (run: () => void) => {
    const started = performance.now();
    run();
    return performance.now() - started;
  };

  it('does not expand nested variables without limit', () => {
    const refs = (name: string) => Array.from({ length: 80 }, () => `var(${name})`).join(' ');
    const css = `:root{--e:#ABCDEF;--d:${refs('--e')};--c:${refs('--d')};--b:${refs('--c')};--a:${refs('--b')}} .x{background:var(--a)}`;
    expect(timed(() => observeStyleText(css, 'bomb.css', emptyObservations()))).toBeLessThan(2000);
  });

  it('reads large malformed files in linear time', () => {
    const cases = [
      'font-family:x;'.repeat(150_000),
      `${'<style '.repeat(60_000)}</`,
      `${'<!-- '.repeat(60_000)}`,
    ];
    for (const text of cases) {
      expect(timed(() => observeStyleText(text, 'bad.html', emptyObservations()))).toBeLessThan(
        2000,
      );
    }
    const tsx = 'interface AProps {'.repeat(30_000);
    expect(timed(() => observeComponentSource(tsx, 'Bad.tsx', emptyObservations()))).toBeLessThan(
      2000,
    );
    expect(
      timed(() =>
        observeComponentSource('interface AProps '.repeat(30_000), 'B.tsx', emptyObservations()),
      ),
    ).toBeLessThan(2000);
  });

  it('writes only safe font names into the generated CSS', () => {
    const observations = emptyObservations();
    observeStyleText(
      'body { font-family: Evil\\ ; } p { font-family: ""; }',
      'a.css',
      observations,
    );
    const body = deriveFoundation(observations).mapping.find(
      (entry) => entry.token === 'typography.font.body',
    );
    expect(body?.value).toBe('"Evil", sans-serif');
  });
});

describe('adopting an existing design from a website', () => {
  const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];

  it('reads the page and its linked stylesheet through the safe fetcher', async () => {
    const requested: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      requested.push(url);
      if (url === 'https://brand.example/') {
        return new Response(
          `<html><head>
<link rel="stylesheet" href="/assets/site.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;700&display=swap">
<link rel="stylesheet" href="/missing.css">
<style>h1 { color: #1D3557 }</style></head>
<body><p>Hello world</p></body></html>`,
          { headers: { 'content-type': 'text/html' } },
        );
      }
      if (url === 'https://brand.example/assets/site.css') {
        return new Response('.cta { background-color: #E8590C; border-radius: 8px }', {
          headers: { 'content-type': 'text/css' },
        });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const observations = await observeWebsite('https://brand.example/', {
      fetchImpl,
      dnsLookupFn: publicDns,
    });

    expect(requested).not.toContain(
      'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;700&display=swap',
    );
    expect(observations.colors.map((color) => color.value)).toEqual(
      expect.arrayContaining(['#E8590C', '#1D3557']),
    );
    expect(observations.fontFamilies.map((family) => family.value)).toContain('Noto Sans KR');
    expect(observations.radii.map((radius) => radius.value)).toContain(8);
    expect(
      observations.sources.find((source) => source.origin.endsWith('/missing.css'))?.note,
    ).toMatch(/HTTP 404/);
    expect(deriveFoundation(observations).mapping[0]).toMatchObject({
      token: 'color.brand.primary',
      value: '#E8590C',
    });
  });

  it('refuses a private-network address and offline mode', async () => {
    const fetchImpl = (async () => new Response('<html></html>')) as typeof fetch;
    await expect(observeWebsite('http://127.0.0.1:8080/', { fetchImpl })).rejects.toBeInstanceOf(
      ReferenceSsrfError,
    );
    await expect(
      observeWebsite('https://intranet.example/', {
        fetchImpl,
        dnsLookupFn: async () => [{ address: '10.0.0.5', family: 4 }],
      }),
    ).rejects.toBeInstanceOf(ReferenceSsrfError);
    await expect(
      observeWebsite('https://brand.example/', { fetchImpl, offline: true }),
    ).rejects.toThrow(/Offline/);
  });
});

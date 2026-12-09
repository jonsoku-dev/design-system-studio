import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import type { DesignSystemSpec, KnowledgeCatalog } from '@dss/core-graph';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type BrowserRenderMetrics,
  createHttpWebFetcher,
  createImageProviderRegistry,
  HttpImageGenerationProvider,
  type ImageGenerationRequest,
  ingestReference,
  ingestReferences,
  LocalRasterSvgImageProvider,
  type ProjectBrief,
  ReferencePathTraversalError,
  ReferenceSecretFileError,
  ReferenceSizeLimitError,
  ReferenceSsrfError,
  researchDomain,
  resolveAndAssertSafeHttpTarget,
  runBrowserVerifiedImprovementLoop,
} from '../src/index.js';

const tempDirs: string[] = [];
const activeServers: Server[] = [];

function makeTempDir(prefix = 'dss-m7c-test-'): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startLocalServer(
  handler: Parameters<typeof createServer>[0],
): Promise<{ url: string; server: Server }> {
  const server = createServer(handler);
  activeServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${addr.port}`, server };
}

function makeMinimalPdfWithFlateStream(plainLine: string, compressedLine: string): Buffer {
  const compressedOps = deflateSync(
    Buffer.from(`BT /F1 14 Tf (${compressedLine}) Tj ET`, 'latin1'),
  );
  const part1 = Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Font /BaseFont /Helvetica-Bold >> endobj\n2 0 obj << /Length 64 >>\nstream\nBT /F1 18 Tf (${plainLine}) Tj ET\nendstream\nendobj\n3 0 obj << /Filter /FlateDecode /Length ${compressedOps.length} >>\nstream\n`,
    'latin1',
  );
  const part2 = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
  return Buffer.concat([part1, compressedOps, part2]);
}

function makeMinimalCatalog(): KnowledgeCatalog {
  return {
    version: '1.0.0',
    generatedAt: '2026-12-06T00:00:00.000Z',
    sources: [],
    patterns: [],
    antiPatterns: [],
  };
}

function makeTestSpec(): DesignSystemSpec {
  return {
    id: 'm7c-test-ds',
    name: 'M7c Test System',
    version: '1.0.0',
    description: 'Clean design system spec for testing async Chrome-verified refinement.',
    principles: ['Accessible contrast first', 'Responsive mobile ergonomics'],
    tokens: [
      {
        id: 'c-surf',
        name: 'color.surface.default',
        category: 'color',
        tier: 'semantic',
        value: '#FFFFFF',
        modes: { light: '#FFFFFF', dark: '#111418' },
      },
      {
        id: 'c-ink',
        name: 'color.ink.primary',
        category: 'color',
        tier: 'semantic',
        value: '#111827',
        modes: { light: '#111827', dark: '#F3F4F6' },
      },
      {
        id: 'c-brand',
        name: 'color.brand.primary',
        category: 'color',
        tier: 'semantic',
        value: '#1D3557',
        modes: { light: '#1D3557', dark: '#60A5FA' },
      },
      {
        id: 'c-on',
        name: 'color.brand.onPrimary',
        category: 'color',
        tier: 'semantic',
        value: '#FFFFFF',
        modes: { light: '#FFFFFF', dark: '#111418' },
      },
      {
        id: 't-disp',
        name: 'typography.font.display',
        category: 'typography',
        tier: 'semantic',
        value: '"Plus Jakarta Sans", sans-serif',
      },
      {
        id: 't-body',
        name: 'typography.font.body',
        category: 'typography',
        tier: 'semantic',
        value: '"IBM Plex Sans", sans-serif',
      },
      {
        id: 't-lh',
        name: 'typography.lineHeight.body',
        category: 'typography',
        tier: 'semantic',
        value: '1.6',
      },
      { id: 's-1', name: 'space.1', category: 'spacing', tier: 'semantic', value: '4px' },
      { id: 's-2', name: 'space.2', category: 'spacing', tier: 'semantic', value: '8px' },
      { id: 's-4', name: 'space.4', category: 'spacing', tier: 'semantic', value: '16px' },
      { id: 's-6', name: 'space.6', category: 'spacing', tier: 'semantic', value: '24px' },
      {
        id: 'm-fast',
        name: 'motion.duration.fast',
        category: 'motion',
        tier: 'semantic',
        value: '140ms',
      },
      {
        id: 'm-norm',
        name: 'motion.duration.normal',
        category: 'motion',
        tier: 'semantic',
        value: '220ms',
      },
      {
        id: 'm-ease',
        name: 'motion.easing.standard',
        category: 'motion',
        tier: 'semantic',
        value: 'cubic-bezier(0.2, 0, 0, 1)',
      },
    ],
    components: [
      {
        id: 'Button',
        name: 'Button',
        category: 'component',
        description: 'Primary action button',
        variants: [{ name: 'size', values: ['md', 'lg'] }],
        states: [{ name: 'hover', description: 'Hover elevation' }],
        accessibility: {
          role: 'button',
          keyboardInteractions: ['Enter', 'Space'],
          ariaAttributes: ['aria-disabled'],
        },
        tokenRefs: ['color.brand.primary'],
      },
      {
        id: 'Dialog',
        name: 'Dialog',
        category: 'component',
        description: 'Accessible dialog',
        variants: [{ name: 'size', values: ['md'] }],
        states: [{ name: 'open', description: 'Visible' }],
        accessibility: {
          role: 'dialog',
          keyboardInteractions: ['Escape'],
          ariaAttributes: ['aria-modal'],
        },
        tokenRefs: ['color.surface.default'],
      },
      {
        id: 'Tabs',
        name: 'Tabs',
        category: 'component',
        description: 'Accessible tabs',
        variants: [{ name: 'variant', values: ['underline'] }],
        states: [{ name: 'selected', description: 'Active tab' }],
        accessibility: {
          role: 'tablist',
          keyboardInteractions: ['ArrowRight', 'ArrowLeft'],
          ariaAttributes: ['aria-selected'],
        },
        tokenRefs: ['color.brand.primary'],
      },
    ],
    decisions: [
      {
        id: 'dec-1',
        title: 'Adopt WCAG AA contrast tokens',
        purpose: 'Ensure readable contrast on light and dark modes',
        chosen: 'High-contrast navy and slate tokens',
        alternatives: [{ option: 'Pastel gray text', rejectedReason: 'Fails 4.5:1 ratio' }],
        impact: ['color', 'accessibility'],
        verificationStatus: 'verified',
        createdAt: '2026-12-06T00:00:00.000Z',
      },
    ],
    metadata: { identityAnchorHash: 'anchor-m7c' },
  };
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Q13 real reference ingester', () => {
  it('parses local CSS, DTCG/Figma JSON, TSX, SVG, Markdown, and PDF (including FlateDecode) with aspect scoping', async () => {
    const baseDir = makeTempDir();
    writeFileSync(
      path.join(baseDir, 'tokens.css'),
      `:root {
        --color-brand-primary: #1D4ED8;
        --color-surface-base: #F8FAFC;
        --font-body: "IBM Plex Sans", sans-serif;
        --motion-fast: 150ms;
      }
      body { font-family: "IBM Plex Sans", sans-serif; color: #0F172A; transition: transform 180ms ease; }`,
    );
    writeFileSync(
      path.join(baseDir, 'figma-vars.json'),
      JSON.stringify({
        variableCollections: [{ id: 'col-1', name: 'Brand' }],
        variables: [
          {
            name: 'color/accent',
            resolvedType: 'COLOR',
            valuesByMode: { light: { r: 0.06, g: 0.46, b: 0.43, a: 1 } },
          },
          {
            name: 'typography/family',
            resolvedType: 'STRING',
            valuesByMode: { light: 'Pretendard Variable, sans-serif' },
          },
        ],
      }),
    );
    writeFileSync(
      path.join(baseDir, 'ActionButton.tsx'),
      `export interface ActionButtonProps {
        variant?: 'primary' | 'secondary';
        disabled?: boolean;
        onPress: () => void;
      }
      export function ActionButton(props: ActionButtonProps) {
        return <button role="button" style={{ background: '#1D4ED8' }}>Save</button>;
      }`,
    );
    writeFileSync(
      path.join(baseDir, 'logo.svg'),
      `<svg viewBox="0 0 64 64"><title>Acme Mark</title><rect width="64" height="64" fill="#111827"/><path d="M8 32L32 8L56 32" stroke="#38BDF8" stroke-width="3"/></svg>`,
    );
    writeFileSync(
      path.join(baseDir, 'guide.md'),
      `# Brand Editorial Guide\n## Voice and Tone\nWrite direct, trustworthy sentences with clear pricing like #0F766E.\n`,
    );
    writeFileSync(
      path.join(baseDir, 'brand-guide.pdf'),
      makeMinimalPdfWithFlateStream(
        'Aurora Brand Guideline #1D3557',
        'FlateDecode Typography Spec font-family: Plus Jakarta Sans',
      ),
    );

    const results = await ingestReferences(
      [
        { source: './tokens.css', aspects: ['color', 'typography', 'motion'] },
        { source: './figma-vars.json' },
        { source: './ActionButton.tsx', aspects: ['interaction'], excludeAspects: ['color'] },
        { source: './logo.svg' },
        { source: './guide.md', aspects: ['writing'] },
        { source: './brand-guide.pdf' },
      ],
      { baseDir },
    );

    expect(results).toHaveLength(6);
    expect(results.every((r) => r.status === 'ingested')).toBe(true);

    // CSS
    expect(results[0]!.extractedSignals.colors).toContain('#1D4ED8');
    expect(results[0]!.extractedSignals.fontFamilies.some((f) => f.includes('IBM Plex Sans'))).toBe(
      true,
    );
    expect(results[0]!.extractedSignals.cssCustomProperties['--color-brand-primary']).toBe(
      '#1D4ED8',
    );
    expect(results[0]!.extractedSignals.motionCues.length).toBeGreaterThan(0);

    // Figma JSON
    expect(results[1]!.extractedSignals.sourceFormat).toBe('figma-json');
    expect(results[1]!.extractedSignals.colors).toContain('#0F756E');
    expect(results[1]!.extractedSignals.fontFamilies).toContain('Pretendard Variable, sans-serif');

    // TSX with color excluded
    expect(results[2]!.extractedSignals.componentExports).toContain('ActionButton');
    expect(results[2]!.extractedSignals.propNames).toEqual(
      expect.arrayContaining(['variant', 'disabled', 'onPress']),
    );
    expect(results[2]!.extractedSignals.ariaRoles).toContain('button');
    expect(results[2]!.extractedSignals.colors).toEqual([]);
    expect(results[2]!.extractedSignals.excludedAspects).toContain('color');

    // SVG
    expect(results[3]!.extractedSignals.svgStats?.pathCount).toBe(1);
    expect(results[3]!.extractedSignals.svgStats?.shapeCount).toBe(2);
    expect(results[3]!.extractedSignals.svgStats?.colors).toEqual(
      expect.arrayContaining(['#111827', '#38BDF8']),
    );

    // Markdown
    expect(results[4]!.extractedSignals.headings).toEqual([
      'Brand Editorial Guide',
      'Voice and Tone',
    ]);
    expect(results[4]!.extractedSignals.colors).toEqual([]); // writing only -> color omitted

    // PDF (uncompressed + FlateDecode)
    expect(results[5]!.extractedSignals.sourceFormat).toBe('pdf');
    expect(results[5]!.extractedSignals.pdfText).toContain('Aurora Brand Guideline #1D3557');
    expect(results[5]!.extractedSignals.pdfText).toContain('FlateDecode Typography Spec');
    expect(results[5]!.extractedSignals.colors).toContain('#1D3557');
    expect(results[5]!.extractedSignals.fontFamilies).toContain('Helvetica-Bold');
  });

  it('rejects local path traversal and symlink escapes outside baseDir', async () => {
    const outerDir = makeTempDir('dss-outer-');
    const baseDir = makeTempDir('dss-inner-');
    const secretFile = path.join(outerDir, 'secret.css');
    writeFileSync(secretFile, ':root { --secret: #FF0000; }');
    symlinkSync(secretFile, path.join(baseDir, 'escape-link.css'));

    await expect(ingestReference('../secret.css', { baseDir })).rejects.toThrow(
      ReferencePathTraversalError,
    );
    await expect(ingestReference(secretFile, { baseDir })).rejects.toThrow(
      ReferencePathTraversalError,
    );
    await expect(ingestReference('./escape-link.css', { baseDir })).rejects.toThrow(
      ReferencePathTraversalError,
    );

    // Carbon R4 regression: uncanonicalized absolute path inside a symlinked baseDir (e.g. macOS /tmp -> /private/tmp)
    // must canonicalize candidate before checking containment against resolvedBase
    const linkParent = makeTempDir('dss-sym-parent-');
    const symlinkedBaseDir = path.join(linkParent, 'alias-base');
    symlinkSync(baseDir, symlinkedBaseDir);
    const validCssPath = path.join(symlinkedBaseDir, 'a.css');
    writeFileSync(path.join(baseDir, 'a.css'), ':root { --brand: #0B5D4E; }\n', 'utf8');

    const ingestedThroughSymlink = await ingestReference(validCssPath, {
      baseDir: symlinkedBaseDir,
    });
    expect(ingestedThroughSymlink.status).toBe('ingested');
    expect(ingestedThroughSymlink.extractedSignals.colors).toContain('#0B5D4E');

    // Non-existent path inside symlinked baseDir canonicalizes its deepest existing ancestor (returns not-found error, not traversal)
    const missingInsideSymlink = await ingestReference(
      path.join(symlinkedBaseDir, 'nested', 'missing.css'),
      { baseDir: symlinkedBaseDir },
    );
    expect(missingInsideSymlink.status).toBe('error');
    expect(missingInsideSymlink.error).toMatch(/not found/i);

    // Symlinked directory escaping baseDir MUST still throw ReferencePathTraversalError even for missing child paths
    symlinkSync(outerDir, path.join(baseDir, 'escape-dir'));
    await expect(
      ingestReference(path.join(symlinkedBaseDir, 'escape-dir', 'future.css'), {
        baseDir: symlinkedBaseDir,
      }),
    ).rejects.toThrow(ReferencePathTraversalError);
    await expect(
      ingestReference(path.join(symlinkedBaseDir, 'escape-link.css'), {
        baseDir: symlinkedBaseDir,
      }),
    ).rejects.toThrow(ReferencePathTraversalError);

    // M14 H3 regression: dangling symlinks pointing to nonexistent outside paths MUST throw ReferencePathTraversalError
    symlinkSync('/nonexistent/outside/pwn.css', path.join(baseDir, 'dangling.css'));
    await expect(ingestReference('dangling.css', { baseDir })).rejects.toThrow(
      ReferencePathTraversalError,
    );
    await expect(
      ingestReference(path.join(symlinkedBaseDir, 'dangling.css'), { baseDir: symlinkedBaseDir }),
    ).rejects.toThrow(ReferencePathTraversalError);

    symlinkSync('/nonexistent/outside-dir', path.join(baseDir, 'dangling-dir'));
    await expect(ingestReference('dangling-dir/pwn.css', { baseDir })).rejects.toThrow(
      ReferencePathTraversalError,
    );
  });

  it('fetches real HTTP HTML references and respects offline: true', async () => {
    let hitCount = 0;
    const { url } = await startLocalServer((_req, res) => {
      hitCount += 1;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>Nordic Fintech Reference</title>
        <style>:root { --brand-primary: #0F766E; --surface: #FFFFFF; } body { font-family: "Inter", sans-serif; color: #0F172A; }</style>
      </head><body><nav><a href="#">Home</a></nav><main><h1>Instant Transfer</h1><div class="card"><button>Send</button></div></main></body></html>`);
    });

    const skipped = await ingestReference(url, { offline: true });
    expect(skipped.status).toBe('offline-skipped');
    expect(hitCount).toBe(0);

    const live = await ingestReference(
      { source: url, aspects: ['typography', 'layout', 'writing'], excludeAspects: ['color'] },
      { offline: false, timeoutMs: 5000, allowPrivateNetwork: true },
    );
    expect(hitCount).toBe(1);
    expect(live.status).toBe('ingested');
    expect(live.httpStatus).toBe(200);
    expect(live.extractedSignals.title).toBe('Nordic Fintech Reference');
    expect(live.extractedSignals.headings).toContain('Instant Transfer');
    expect(live.extractedSignals.fontFamilies.some((f) => f.includes('Inter'))).toBe(true);
    expect(live.extractedSignals.structuralCues.buttons).toBe(1);
    expect(live.extractedSignals.structuralCues.cards).toBe(1);
    expect(live.extractedSignals.structuralCues.navs).toBe(1);
    expect(live.extractedSignals.colors).toEqual([]); // excluded aspect respected
  });

  it('rejects loopback/private/metadata SSRF targets by default and enforces streaming maxBytes response cap', async () => {
    let hitCount = 0;
    const { url } = await startLocalServer((req, res) => {
      hitCount += 1;
      if (req.url === '/oversized') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('A'.repeat(4096));
        return;
      }
      if (req.url === '/chunked-oversized') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        for (let i = 0; i < 8; i += 1) {
          res.write('B'.repeat(512));
        }
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body>ok</body></html>');
    });

    // Strict default SSRF rejection for loopback, localhost, IPv6 loopback, cloud metadata, IPv4-mapped IPv6, and DNS resolving to private IP
    await expect(ingestReference(url, { offline: false })).rejects.toThrow(ReferenceSsrfError);
    await expect(resolveAndAssertSafeHttpTarget('http://localhost:8080/secret')).rejects.toThrow(
      ReferenceSsrfError,
    );
    await expect(
      resolveAndAssertSafeHttpTarget('http://169.254.169.254/latest/meta-data/'),
    ).rejects.toThrow(ReferenceSsrfError);
    await expect(
      resolveAndAssertSafeHttpTarget('http://metadata.google.internal/computeMetadata/v1/'),
    ).rejects.toThrow(ReferenceSsrfError);
    await expect(resolveAndAssertSafeHttpTarget('http://[::1]:8080/')).rejects.toThrow(
      ReferenceSsrfError,
    );
    await expect(resolveAndAssertSafeHttpTarget('http://[::ffff:127.0.0.1]/')).rejects.toThrow(
      ReferenceSsrfError,
    );
    // M7: IPv6 NAT64, IPv4-compatible ::/96, 6to4 2002::/16, and Teredo 2001::/32 SSRF bypasses
    await expect(resolveAndAssertSafeHttpTarget('http://[64:ff9b::127.0.0.1]/')).rejects.toThrow(
      ReferenceSsrfError,
    );
    await expect(resolveAndAssertSafeHttpTarget('http://[64:ff9b:1::10.0.0.1]/')).rejects.toThrow(
      ReferenceSsrfError,
    );
    await expect(resolveAndAssertSafeHttpTarget('http://[::127.0.0.1]/')).rejects.toThrow(
      ReferenceSsrfError,
    );
    await expect(resolveAndAssertSafeHttpTarget('http://[0:0:0:0:0:0:7f00:1]/')).rejects.toThrow(
      ReferenceSsrfError,
    );
    await expect(resolveAndAssertSafeHttpTarget('http://[2002:7f00:1::1]/')).rejects.toThrow(
      ReferenceSsrfError,
    );
    await expect(
      resolveAndAssertSafeHttpTarget('http://[2001:0000:4136:e378:8000:63bf:3fff:fdd2]/'),
    ).rejects.toThrow(ReferenceSsrfError);
    await expect(resolveAndAssertSafeHttpTarget('file:///etc/passwd')).rejects.toThrow(
      ReferenceSsrfError,
    );
    await expect(
      resolveAndAssertSafeHttpTarget('https://rebind.example.test/data', {
        dnsLookupFn: async () => [{ address: '10.0.0.42', family: 4 }],
      }),
    ).rejects.toThrow(ReferenceSsrfError);

    // Web fetcher & image provider also reject loopback SSRF by default
    const blockedFetcher = createHttpWebFetcher({ endpointUrl: url });
    await expect(blockedFetcher('fintech')).rejects.toThrow(ReferenceSsrfError);
    const blockedImageProvider = new HttpImageGenerationProvider({
      endpointUrl: url,
      fallbackProvider: new LocalRasterSvgImageProvider(),
    });
    await expect(
      blockedImageProvider.generate({
        kind: 'illustration',
        subject: 'test',
        artDirectionPrompt: 'test',
        palette: ['#000000'],
        aspectRatio: '1:1',
      }),
    ).rejects.toThrow(ReferenceSsrfError);
    expect(hitCount).toBe(0);

    // Streaming maxBytes cap rejects both Content-Length and chunked oversized responses
    await expect(
      ingestReference(`${url}/oversized`, {
        offline: false,
        allowPrivateNetwork: true,
        maxBytes: 1024,
      }),
    ).rejects.toThrow(ReferenceSizeLimitError);

    await expect(
      ingestReference(`${url}/chunked-oversized`, {
        offline: false,
        allowPrivateNetwork: true,
        maxBytes: 1024,
      }),
    ).rejects.toThrow(ReferenceSizeLimitError);
  });

  it('strips Authorization/Cookie across cross-origin redirects, pins DNS IP, and rejects PDF zip-bombs & oversized local files', async () => {
    // 1. Cross-origin redirect strips sensitive credentials (Authorization, Cookie, X-Api-Key)
    let capturedOrigin2Headers: Record<string, string | string[] | undefined> = {};
    const destServer = await startLocalServer((req, res) => {
      capturedOrigin2Headers = req.headers;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          summary: 'redirected ok',
          findings: [],
          competitors: [],
          differentiators: [],
        }),
      );
    });
    const sourceServer = await startLocalServer((_req, res) => {
      res.writeHead(302, { Location: `${destServer.url}/landing` });
      res.end();
    });

    const fetcher = createHttpWebFetcher({
      endpointUrl: `${sourceServer.url}/start`,
      allowPrivateNetwork: true,
      headers: {
        Authorization: 'Bearer super-secret-token',
        Cookie: 'session=secret-cookie',
        'X-Api-Key': 'key-12345',
        'X-Figma-Token': 'figd_secret_123',
        'X-Auth-Token': 'auth_secret_456',
        'Private-Token': 'glpat_secret_789',
        'X-Access-Token': 'acc_secret_000',
        'Proxy-Authorization': 'Basic dXNlcjpwYXNz',
        'X-Custom-Secret': 'top-secret',
        'X-User-Password': 'hunter2',
        'X-Session-Id': 'sess_999999',
        'X-Credential': 'cred_888888',
        'X-My-Cookie': 'cookie_777',
        'X-Pass-Header': 'pass_666',
        'X-Custom-Safe': 'preserved-value',
      },
    });
    const res = await fetcher('ledger');
    expect(res.summary).toBe('redirected ok');
    expect(capturedOrigin2Headers['authorization']).toBeUndefined();
    expect(capturedOrigin2Headers['cookie']).toBeUndefined();
    expect(capturedOrigin2Headers['x-api-key']).toBeUndefined();
    expect(capturedOrigin2Headers['x-figma-token']).toBeUndefined();
    expect(capturedOrigin2Headers['x-auth-token']).toBeUndefined();
    expect(capturedOrigin2Headers['private-token']).toBeUndefined();
    expect(capturedOrigin2Headers['x-access-token']).toBeUndefined();
    expect(capturedOrigin2Headers['proxy-authorization']).toBeUndefined();
    expect(capturedOrigin2Headers['x-custom-secret']).toBeUndefined();
    expect(capturedOrigin2Headers['x-user-password']).toBeUndefined();
    expect(capturedOrigin2Headers['x-session-id']).toBeUndefined();
    expect(capturedOrigin2Headers['x-credential']).toBeUndefined();
    expect(capturedOrigin2Headers['x-my-cookie']).toBeUndefined();
    expect(capturedOrigin2Headers['x-pass-header']).toBeUndefined();
    expect(capturedOrigin2Headers['x-custom-safe']).toBe('preserved-value');

    // 2. Pinned DNS lookup prevents TOCTOU DNS rebinding (dnsLookupFn called once; Host header preserved)
    let seenHostHeader = '';
    const pinnedTarget = await startLocalServer((req, res) => {
      seenHostHeader = String(req.headers.host ?? '');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        '<html><head><title>Pinned OK</title></head><body><h1>Pinned Host</h1></body></html>',
      );
    });
    const pinnedPort = new URL(pinnedTarget.url).port;
    let dnsCalls = 0;
    const pinnedResult = await ingestReference(
      `http://pinned-host.example.test:${pinnedPort}/page`,
      {
        offline: false,
        allowPrivateNetwork: true,
        dnsLookupFn: async () => {
          dnsCalls += 1;
          return [{ address: '127.0.0.1', family: 4 }];
        },
      },
    );
    expect(pinnedResult.status).toBe('ingested');
    expect(dnsCalls).toBe(1);
    expect(seenHostHeader).toBe(`pinned-host.example.test:${pinnedPort}`);

    // 3. Compressed PDF /FlateDecode zip-bomb stream exceeding maxBytes throws ReferenceSizeLimitError
    const dir = makeTempDir('dss-pdf-bomb-');
    const hugeUncompressed = Buffer.from(`BT (${'A'.repeat(200_000)}) Tj ET`, 'latin1');
    const tinyCompressed = deflateSync(hugeUncompressed);
    const pdfBombPath = path.join(dir, 'bomb.pdf');
    const pdfBombBytes = Buffer.concat([
      Buffer.from(
        '%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length ' +
          tinyCompressed.length +
          ' >>\nstream\n',
        'latin1',
      ),
      tinyCompressed,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ]);
    expect(pdfBombBytes.byteLength).toBeLessThan(2048); // tiny file on disk!
    writeFileSync(pdfBombPath, pdfBombBytes);

    await expect(
      ingestReference('bomb.pdf', {
        baseDir: dir,
        maxBytes: 4096,
      }),
    ).rejects.toThrow(ReferenceSizeLimitError);

    // 4. Oversized local file exceeding maxBytes throws ReferenceSizeLimitError before reading
    const bigLocalPath = path.join(dir, 'oversized.css');
    writeFileSync(bigLocalPath, `/* ${'X'.repeat(8192)} */`, 'utf8');
    await expect(
      ingestReference('oversized.css', {
        baseDir: dir,
        maxBytes: 1024,
      }),
    ).rejects.toThrow(ReferenceSizeLimitError);
  });

  it('R5 M7 regression: rejects secret dotfiles/keyfiles by default and never echoes raw contents or secrets from malformed JSON/text', async () => {
    const dir = makeTempDir('dss-r5-m7-secrets-');
    const secretVal = `${'sk_live_'}${'99SuperSecretTokenValue'}`;

    // 1. Secret dotfiles and keyfiles MUST be rejected by default before reading
    const secretFiles = [
      '.env',
      '.env.local',
      '.env.json',
      '.npmrc',
      'tls.pem',
      'server.key',
      'id_rsa',
      'id_ed25519',
    ];
    for (const fileName of secretFiles) {
      writeFileSync(path.join(dir, fileName), `SECRET=${secretVal}\n`, 'utf8');
      await expect(ingestReference(fileName, { baseDir: dir })).rejects.toThrow(
        ReferenceSecretFileError,
      );
      try {
        await ingestReference(fileName, { baseDir: dir });
      } catch (err) {
        expect(String(err)).not.toContain(secretVal);
      }
    }

    // 2. Malformed JSON file containing a secret MUST NOT echo raw file content or secret into title/excerpts
    writeFileSync(
      path.join(dir, 'broken.json'),
      `{ "primary": "#1D4ED8", "apiKey": "${secretVal}"`,
      'utf8',
    );
    const brokenJsonRes = await ingestReference('broken.json', { baseDir: dir });
    expect(brokenJsonRes.status).toBe('ingested');
    const serializedJsonRes = JSON.stringify(brokenJsonRes);
    expect(serializedJsonRes).not.toContain(secretVal);
    expect(brokenJsonRes.extractedSignals.title).toBe('broken.json');
    expect(brokenJsonRes.extractedSignals.colors).toContain('#1D4ED8');

    // 3. Plain text file containing a secret line MUST NOT echo secret into title or textExcerpts
    writeFileSync(
      path.join(dir, 'notes.txt'),
      `API_KEY=${secretVal}\nClean heading for fintech UI\n`,
      'utf8',
    );
    const txtRes = await ingestReference('notes.txt', { baseDir: dir });
    expect(txtRes.status).toBe('ingested');
    expect(JSON.stringify(txtRes)).not.toContain(secretVal);

    // 4. R6 L8 regression: .md and .txt files with inline/embedded secrets (including AWS ASIA, Azure AccountKey, JSON/YAML keys, sk-proj, ghp_) MUST scrub secrets from headings, title, excerpts, and tokens
    const mdSecrets = [
      `${'sk-proj-'}${'AbCdEfGhIjKlMnOpQrSt1234'}`,
      `${'ghp_'}${'1234567890abcdef1234567890abcd'}`,
      `${'ASIA'}IOSFODNN7EXAMPLE`,
      `AccountKey=AbCdEfGhIjKlMnOpQrStUvWxYz012345==`,
      'supersecret_yaml_pass_99',
    ];
    writeFileSync(
      path.join(dir, 'design-notes.md'),
      [
        `# Brand Guide ${mdSecrets[0]}`,
        `Use #0F172A for primary surfaces and keep token ${mdSecrets[1]} out of screenshots.`,
        `Temporary STS credential ${mdSecrets[2]} and Azure ${mdSecrets[3]} for staging notes.`,
        `password: ${mdSecrets[4]}`,
        `:root { --brand-primary: #0F172A; --leak-tok: ${mdSecrets[0]}; }`,
      ].join('\n'),
      'utf8',
    );
    const mdRes = await ingestReference('design-notes.md', { baseDir: dir });
    expect(mdRes.status).toBe('ingested');
    const serializedMd = JSON.stringify(mdRes);
    for (const sec of mdSecrets) {
      expect(serializedMd, `Expected .md ingestion to scrub secret: ${sec}`).not.toContain(sec);
    }
    expect(mdRes.extractedSignals.colors).toContain('#0F172A');

    writeFileSync(
      path.join(dir, 'guidelines.txt'),
      [
        `Typography guide with inline key ${mdSecrets[0]} and clean body guidance`,
        `{"apiKey":"live_txt_secret_987654"}`,
        `Secondary surface color #334155 and Inter font family`,
      ].join('\n'),
      'utf8',
    );
    const txtRes2 = await ingestReference('guidelines.txt', { baseDir: dir });
    expect(txtRes2.status).toBe('ingested');
    const serializedTxt2 = JSON.stringify(txtRes2);
    expect(serializedTxt2).not.toContain(mdSecrets[0]);
    expect(serializedTxt2).not.toContain('live_txt_secret_987654');
    expect(txtRes2.extractedSignals.colors).toContain('#334155');
  });
});

describe('Q14 pluggable HTTP web research connector', () => {
  it('merges structured JSON and HTML responses in researchDomain and blocks network when offline: true', async () => {
    let requestCount = 0;
    const { url } = await startLocalServer((req, res) => {
      requestCount += 1;
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (reqUrl.pathname === '/json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            summary: 'Live fintech benchmark synthesis.',
            findings: [
              {
                title: 'Tabular transfer ledger',
                url: 'https://example.test/ledger',
                summary: 'Use tabular-nums and sticky primary CTA for transfer confirmation.',
                patterns: ['tabular-nums', 'sticky-cta'],
              },
            ],
            competitors: [
              {
                name: 'NordicPay Live',
                market: 'en-US',
                designPatterns: ['high-contrast-ledger'],
                strengths: ['Fast transfer receipts'],
                differentiationOpportunity: 'Clearer multi-currency fee preview',
              },
            ],
            differentiators: ['Instant fee transparency card'],
          }),
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>HTML UX Research Feed</title></head>
        <body><h1>Competitor: AeroBank</h1><h2>Differentiator: Calm editorial clarity</h2>
        <p>Users trust transparent confirmation bars with unambiguous totals.</p></body></html>`);
    });

    const brief: ProjectBrief = {
      projectId: 'fintech-research-test',
      prompt: 'Build a calm fintech banking design system',
      domain: 'fintech',
      locale: 'en-US',
      targetAudience: 'retail banking users',
      platforms: ['web'],
      accessibilityTarget: 'WCAG-AA',
      constraints: [],
    };
    const catalog = makeMinimalCatalog();

    // Offline guard must block network
    const offlineReport = await researchDomain(brief, catalog, {
      offline: true,
      webFetcher: createHttpWebFetcher({ endpointUrl: `${url}/json`, allowPrivateNetwork: true }),
    });
    expect(offlineReport.externalNetworkUsed).toBe(false);
    expect(requestCount).toBe(0);

    // Live JSON endpoint
    const jsonReport = await researchDomain(brief, catalog, {
      offline: false,
      webFetcher: createHttpWebFetcher({ endpointUrl: `${url}/json`, allowPrivateNetwork: true }),
    });
    expect(requestCount).toBe(1);
    expect(jsonReport.externalNetworkUsed).toBe(true);
    expect(jsonReport.externalFindings?.length).toBe(1);
    expect(jsonReport.competitors.some((c) => c.name === 'NordicPay Live')).toBe(true);
    expect(jsonReport.differentiationDirections).toContain('Instant fee transparency card');

    // Live HTML endpoint
    const htmlReport = await researchDomain(brief, catalog, {
      offline: false,
      webFetcher: createHttpWebFetcher({ endpointUrl: `${url}/html`, allowPrivateNetwork: true }),
    });
    expect(requestCount).toBe(2);
    expect(htmlReport.externalNetworkUsed).toBe(true);
    expect(htmlReport.competitors.some((c) => c.name === 'AeroBank')).toBe(true);
    expect(
      htmlReport.differentiationDirections.some((d) => d.includes('Calm editorial clarity')),
    ).toBe(true);
  });

  it('M15b: scrubs embedded secrets in both JSON and HTML responses from createHttpWebFetcher', async () => {
    const leakedToken = 'sk-proj-1234567890abcdefghijklmnop';
    const { url } = await startLocalServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (reqUrl.pathname === '/json-secret') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            summary: `Benchmark summary with leaked key ${leakedToken}`,
            findings: [
              {
                title: `Finding ${leakedToken}`,
                url: 'https://example.test/findings',
                summary: `Details carrying ${leakedToken}`,
                patterns: [`pattern-${leakedToken}`],
              },
            ],
            competitors: [
              {
                name: `Comp ${leakedToken}`,
                market: 'en-US',
                designPatterns: [`dp-${leakedToken}`],
                strengths: [`strength-${leakedToken}`],
                differentiationOpportunity: `diff-${leakedToken}`,
              },
            ],
            differentiators: [`Differentiator ${leakedToken}`],
          }),
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>Feed ${leakedToken}</title></head>
        <body><h1>Competitor: LeakCorp ${leakedToken}</h1><h2>Differentiator: Clarity ${leakedToken}</h2>
        <p>Excerpt containing raw key ${leakedToken} in HTML body.</p></body></html>`);
    });

    const jsonFetcher = createHttpWebFetcher({
      endpointUrl: `${url}/json-secret`,
      allowPrivateNetwork: true,
    });
    const jsonRes = await jsonFetcher('fintech');
    const jsonSerialized = JSON.stringify(jsonRes);
    expect(jsonSerialized).not.toContain(leakedToken);
    expect(jsonSerialized).toContain('[REDACTED_SECRET]');

    const htmlFetcher = createHttpWebFetcher({
      endpointUrl: `${url}/html-secret`,
      allowPrivateNetwork: true,
    });
    const htmlRes = await htmlFetcher('fintech');
    const htmlSerialized = JSON.stringify(htmlRes);
    expect(htmlSerialized).not.toContain(leakedToken);
    expect(htmlSerialized).toContain('[REDACTED_SECRET]');
  });
});

describe('Q37 raster PNG + HTTP image provider adapters', () => {
  const sampleReq: ImageGenerationRequest = {
    kind: 'illustration',
    subject: 'Calm fintech wallet onboarding',
    artDirectionPrompt: 'Editorial geometric composition, high contrast, restrained palette',
    palette: ['#F8FAFC', '#1D4ED8', '#0EA5E9', '#0F172A'],
    aspectRatio: '16:9',
  };

  it('generates deterministic pure-Node valid PNG data URLs and matching SVG markup', async () => {
    const provider = new LocalRasterSvgImageProvider();
    const res1 = await provider.generate(sampleReq);
    const res2 = await provider.generate(sampleReq);

    expect(res1.status).toBe('generated');
    expect(res1.mimeType).toBe('image/png');
    expect(res1.uriOrData).toBe(res2.uriOrData);
    expect(res1.uriOrData.startsWith('data:image/png;base64,')).toBe(true);

    const pngBytes = Buffer.from(res1.uriOrData.slice('data:image/png;base64,'.length), 'base64');
    expect(
      pngBytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe(true);
    // Verify IHDR dimensions (16:9 -> 160x90)
    expect(pngBytes.readUInt32BE(16)).toBe(160);
    expect(pngBytes.readUInt32BE(20)).toBe(90);
    expect(res1.svgMarkup).toContain('<svg');
    expect(res1.svgMarkup).toContain('#1D4ED8');
  });

  it('POSTs ImageGenerationRequest to HTTP provider, validates responses, and handles errors/fallbacks', async () => {
    let lastPosted: ImageGenerationRequest | null = null;
    const { url } = await startLocalServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(Buffer.from(c)));
      req.on('end', () => {
        if (req.url === '/ok') {
          lastPosted = JSON.parse(Buffer.concat(chunks).toString('utf8')) as ImageGenerationRequest;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              status: 'generated',
              mimeType: 'image/png',
              uriOrData: 'data:image/png;base64,iVBORw0KGgo=',
              appliedArtDirection: `Remote rendered: ${lastPosted.subject}`,
            }),
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ invalid: true }));
      });
    });

    const registry = createImageProviderRegistry({
      httpEndpointUrl: `${url}/ok`,
      allowPrivateNetwork: true,
      httpFallbackToLocal: false,
    });
    expect(registry.list()).toEqual(
      expect.arrayContaining(['local-raster-svg-provider', 'http-image-generation-provider']),
    );

    const generated = await registry.generate(sampleReq);
    expect(generated.provider).toBe('http-image-generation-provider');
    expect(generated.result.mimeType).toBe('image/png');
    expect(generated.result.appliedArtDirection).toContain('Calm fintech wallet onboarding');
    expect(lastPosted?.aspectRatio).toBe('16:9');

    // Misconfigured endpoint throws clear error without fallback
    const badProvider = new HttpImageGenerationProvider({
      endpointUrl: `${url}/bad`,
      allowPrivateNetwork: true,
    });
    await expect(badProvider.generate(sampleReq)).rejects.toThrow(/malformed JSON/i);

    // Misconfigured endpoint falls back cleanly when fallbackProvider is set
    const fallbackProvider = new HttpImageGenerationProvider({
      endpointUrl: `${url}/bad`,
      allowPrivateNetwork: true,
      fallbackProvider: new LocalRasterSvgImageProvider(),
    });
    const fallbackRes = await fallbackProvider.generate(sampleReq);
    expect(fallbackRes.status).toBe('deferred-to-svg-fallback');
    expect(fallbackRes.uriOrData.startsWith('data:image/png;base64,')).toBe(true);
  });
});

describe('Q48 async browser-verified auto-improvement loop', () => {
  it('incorporates real DOM defects into evaluation, repairs them, and rolls back regressions', async () => {
    const spec = makeTestSpec();
    const flawedHtml = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"/><style>body{background:#f3f4f6;color:#9ca3af;} .wide{width:1600px;}</style></head><body><main><h1>Draft</h1><div class="wide"><button style="height:24px;">Tiny</button></div></main></body></html>`;

    const probeCalls: number[] = [];
    const repairResult = await runBrowserVerifiedImprovementLoop(
      { spec, renderedHtml: flawedHtml },
      {
        purpose: 'fintech',
        qualityTarget: 85,
        maxIterations: 3,
        browserProbe: async (state, iteration): Promise<BrowserRenderMetrics> => {
          probeCalls.push(iteration);
          const hasFixed = state.renderedHtml.includes('Browser-verified auto-repair');
          return hasFixed
            ? {
                viewport: '390x844',
                contrastViolations: 0,
                horizontalOverflowPx: 0,
                minTapTargetPx: 44,
                focusableInteractiveCount: 3,
                avgFrameMs: 14.2,
                reducedMotionRespected: true,
                loadedFontsCount: 2,
              }
            : {
                viewport: '390x844',
                contrastViolations: 2,
                horizontalOverflowPx: 420,
                minTapTargetPx: 24,
                focusableInteractiveCount: 1,
                avgFrameMs: 24.5,
                reducedMotionRespected: false,
                loadedFontsCount: 1,
              };
        },
      },
    );

    expect(probeCalls).toEqual([0, 1]);
    expect(repairResult.initialBrowserMetrics.contrastViolations).toBe(2);
    expect(repairResult.bestBrowserMetrics.contrastViolations).toBe(0);
    expect(repairResult.bestBrowserMetrics.horizontalOverflowPx).toBe(0);
    expect(repairResult.bestScore).toBeGreaterThan(repairResult.initialScore);
    expect(repairResult.bestEvaluation.passed).toBe(true);
    expect(repairResult.rolledBackToBest).toBe(false);

    // Regression rollback test
    const regressionResult = await runBrowserVerifiedImprovementLoop(repairResult.bestState, {
      purpose: 'fintech',
      qualityTarget: 99,
      maxIterations: 3,
      refineStep: (current) => ({
        spec: current.spec,
        renderedHtml: current.renderedHtml + '<!-- injected-regression -->',
      }),
      browserProbe: async (state): Promise<BrowserRenderMetrics> => {
        const broken = state.renderedHtml.includes('injected-regression');
        return broken
          ? {
              viewport: '390x844',
              contrastViolations: 3,
              horizontalOverflowPx: 240,
              minTapTargetPx: 20,
              focusableInteractiveCount: 1,
              avgFrameMs: 28,
              reducedMotionRespected: false,
              loadedFontsCount: 1,
            }
          : {
              viewport: '390x844',
              contrastViolations: 0,
              horizontalOverflowPx: 0,
              minTapTargetPx: 44,
              focusableInteractiveCount: 3,
              avgFrameMs: 13.5,
              reducedMotionRespected: true,
              loadedFontsCount: 2,
            };
      },
    });

    expect(regressionResult.rolledBackToBest).toBe(true);
    expect(regressionResult.stopReason).toBe('rolled_back_regression');
    expect(regressionResult.bestState.renderedHtml).not.toContain('injected-regression');
    expect(regressionResult.bestBrowserMetrics.contrastViolations).toBe(0);
  });
});

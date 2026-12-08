import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { KnowledgeCatalog } from '@dss/core-graph';
import { afterEach, describe, expect, it } from 'vitest';
import {
  answerInterviewQuestion,
  assertIsolatedScope,
  classifyInputSpecificity,
  composeStyles,
  composeTypes,
  createInterviewSession,
  createTypeAndStyleRegistry,
  extractExplicitBrandNameFromPrompt,
  finalizeInterviewToBrief,
  PreferenceIsolationError,
  PreferenceStore,
  type ProjectBrief,
  parseReferences,
  REFERENCE_TYPES,
  researchDomain,
  slugify,
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('intake (Q5, Q11-Q14)', () => {
  it('classifies all 5 Q11 input specificity levels accurately', () => {
    const l1 = classifyInputSpecificity('예쁜 디자인 시스템 만들어줘.');
    expect(l1.level).toBe(1);
    expect(l1.category).toBe('abstract');
    expect(l1.recommendedMode).toBe('guided');

    const l2 = classifyInputSpecificity(
      '일본의 20대 여성을 대상으로 하는 뷰티 커머스 서비스를 만들 거야.',
    );
    expect(l2.level).toBe(2);
    expect(l2.category).toBe('service');
    expect(l2.signals.domain).toBe('beauty-commerce');
    expect(l2.signals.locale).toBe('ja-JP');

    const l3 = classifyInputSpecificity('Toss의 정보 전달 방식과 무신사의 브랜드 감성을 조합해줘.');
    expect(l3.level).toBe(3);
    expect(l3.category).toBe('reference');
    expect(l3.signals.references.length).toBeGreaterThanOrEqual(2);

    const l4 = classifyInputSpecificity(
      'React 기반의 B2B SaaS 디자인 시스템을 만들어줘. 데이터 밀도가 높고 WCAG AA를 준수해야 해.',
    );
    expect(l4.level).toBe(4);
    expect(l4.category).toBe('concrete');
    expect(l4.canStartAutonomously).toBe(true);
    expect(l4.signals.accessibilityTargets).toContain('WCAG-AA');

    const l5 = classifyInputSpecificity(
      '이 Figma 파일과 기존 프로젝트 코드를 분석해서 우리 회사의 디자인 시스템을 정립해줘.',
    );
    expect(l5.level).toBe(5);
    expect(l5.category).toBe('existing-assets');
    expect(l5.canStartAutonomously).toBe(true);
  });

  it('supports quick, guided (3-7 questions), deep, and autonomous interview sessions', () => {
    const guided = createInterviewSession('주식 투자 앱을 위한 디자인 시스템 만들어줘.');
    expect(guided.mode).toBe('guided');
    expect(guided.questions.length).toBeGreaterThanOrEqual(3);
    expect(guided.questions.length).toBeLessThanOrEqual(7);
    expect(guided.readyToGenerate).toBe(false);

    let progressed = guided;
    for (const q of guided.questions) {
      progressed = answerInterviewQuestion(progressed, q.id, q.suggestedOptions[0] ?? 'default');
    }
    expect(progressed.readyToGenerate).toBe(true);
    const brief = finalizeInterviewToBrief(progressed);
    expect(brief.domain).toBe('fintech');
    expect(brief.locale).toBe('ko-KR');

    const quick = createInterviewSession('예쁜 디자인 시스템 만들어줘.', 'quick');
    expect(quick.questions.length).toBeLessThanOrEqual(2);

    const deep = createInterviewSession('예쁜 디자인 시스템 만들어줘.', 'deep');
    expect(deep.questions.length).toBeGreaterThan(guided.questions.length);

    const autonomous = createInterviewSession('예쁜 디자인 시스템 만들어줘.', 'autonomous');
    expect(autonomous.mode).toBe('autonomous');
    expect(autonomous.readyToGenerate).toBe(true);
    expect(autonomous.questions).toHaveLength(0);
    expect(autonomous.autonomousPlan?.length).toBeGreaterThan(0);

    // Concrete Level 4 input starts autonomously when mode is omitted
    const concreteAuto = createInterviewSession(
      'React 기반 B2B SaaS 디자인 시스템, 높은 데이터 밀도, 다크 모드, WCAG AA 필수',
    );
    expect(concreteAuto.readyToGenerate).toBe(true);
    expect(concreteAuto.skipInterviewReason).toBeTruthy();

    // M18 regression: explicit locale + explicit brand/system name extraction & propagation
    expect(
      extractExplicitBrandNameFromPrompt('브랜드명: "K-Ledger Studio" 한국 B2B 정산 디자인 시스템'),
    ).toBe('K-Ledger Studio');
    expect(
      extractExplicitBrandNameFromPrompt('Build a B2B SaaS design system for "WCAG"'),
    ).toBeUndefined();
    expect(
      extractExplicitBrandNameFromPrompt('React 기반 B2B SaaS 디자인 시스템 만들어줘'),
    ).toBeUndefined();

    const namedSession = createInterviewSession(
      '브랜드명: "K-Ledger Studio" 한국 B2B 정산 디자인 시스템',
      'autonomous',
      { locale: 'ko-KR' },
    );
    expect(namedSession.classification.signals.locale).toBe('ko-KR');
    const namedBrief = finalizeInterviewToBrief(namedSession, 'proj-k-ledger', {
      locale: 'ko-KR',
    });
    expect(namedBrief.locale).toBe('ko-KR');
    expect(namedBrief.name).toBe('K-Ledger Studio');
  });

  it('parses all 12 Q13 reference types with per-reference aspect scoping', () => {
    const parsed = parseReferences([
      { source: 'https://example.com', notes: '타이포그래피만 참고하고 컬러는 제외' },
      { source: 'https://github.com/radix-ui/primitives', aspects: ['interaction'] },
      { source: 'npm:@radix-ui/react-dialog', aspects: ['interaction'] },
      { source: 'https://www.figma.com/file/abc123/BrandKit', aspects: ['color', 'typography'] },
      { source: './screens/home-screenshot.png', aspects: ['layout'] },
      { source: './captures/ios-mobile-screen.png', aspects: ['layout', 'motion'] },
      { source: './brand/company-logo.svg', aspects: ['color'] },
      { source: './brand/brand-guidelines.pdf', aspects: ['writing', 'color'] },
      { source: './design/tokens.dtcg.json', aspects: ['all'] },
      { source: './packages/web-app', aspects: ['layout'] },
      { source: 'https://docs.example-ds.dev/docs/button', aspects: ['writing'] },
      { source: '차분한 일본 매거진 감성과 쫀득한 모션', aspects: ['motion', 'typography'] },
    ]);

    expect(parsed).toHaveLength(12);
    const seenTypes = new Set(parsed.map((r) => r.type));
    for (const refType of REFERENCE_TYPES) {
      expect(seenTypes.has(refType)).toBe(true);
    }
    expect(parsed[0]?.aspects).toContain('typography');
    expect(parsed[0]?.excludeAspects).toContain('color');
    expect(parsed[1]?.aspects).toEqual(['interaction']);
  });

  it('researches domain using KnowledgeCatalog and respects offline local-only mode', () => {
    const brief: ProjectBrief = {
      projectId: 'jp-beauty-1',
      prompt: '일본 20대 여성 뷰티 커머스',
      domain: 'beauty-commerce',
      locale: 'ja-JP',
    };

    const catalog: KnowledgeCatalog = {
      version: '2.0.0',
      generatedAt: new Date().toISOString(),
      sources: [
        {
          id: 'src-radix',
          name: 'Radix Primitives',
          kind: 'ui-library',
          repoOrUrl: 'https://github.com/radix-ui/primitives',
          version: '1.1.0',
          license: 'MIT',
          redistributable: true,
          visibility: 'public',
          analyzedAt: new Date().toISOString(),
          componentsAnalyzed: ['Dialog', 'Tabs'],
        },
        {
          id: 'src-private-org',
          name: 'Private Internal DS',
          kind: 'internal-library',
          repoOrUrl: 'internal://secret',
          version: '1.0.0',
          license: 'Proprietary',
          redistributable: false,
          visibility: 'private',
          analyzedAt: new Date().toISOString(),
          componentsAnalyzed: ['SecretCard'],
        },
      ],
      patterns: [
        {
          id: 'pat-swatch',
          title: 'Beauty Shade Swatch Accessibility',
          category: 'domain-knowledge',
          summary: 'Pair color dots with text labels and skin-tone metadata for beauty commerce.',
          guidance: 'Always render visible shade code alongside pigment dot.',
          sourceIds: ['src-radix'],
          visibility: 'public',
          tags: ['beauty-commerce', 'ja-JP', 'swatch'],
          verified: true,
        },
      ],
      antiPatterns: [
        {
          id: 'anti-popup',
          title: 'Aggressive Discount Modal Overload',
          category: 'anti-pattern',
          summary: 'Interrupts browsing on Japanese beauty storefronts.',
          guidance: 'Use restrained inline announcements instead of blocking modals.',
          sourceIds: ['src-radix'],
          visibility: 'public',
          tags: ['beauty-commerce', 'ja-JP'],
          verified: true,
        },
      ],
      decisions: [],
    };

    const offlineReport = researchDomain(brief, catalog, { offline: true });
    expect(offlineReport.mode).toBe('offline-local-only');
    expect(offlineReport.externalNetworkUsed).toBe(false);
    expect(offlineReport.competitors.length).toBeGreaterThan(0);
    expect(offlineReport.catalogMatches.patterns.map((p) => p.id)).toContain('pat-swatch');
    // Private source excluded by default visibility
    expect(offlineReport.catalogMatches.sources.map((s) => s.id)).not.toContain('src-private-org');
  });

  it('provides tailored domain profiles (no blind B2B SaaS fallback) and executes webFetcher honestly', async () => {
    const emptyCatalog: KnowledgeCatalog = {
      version: '1.0.0',
      generatedAt: new Date().toISOString(),
      sources: [],
      patterns: [],
      antiPatterns: [],
      decisions: [],
    };

    const domains = [
      'healthcare',
      'fintech',
      'commerce',
      'gaming',
      'education',
      'travel',
      'developer-tools',
      'general',
    ] as const;
    const reports = domains.map((domain) =>
      researchDomain(
        { projectId: `p-${domain}`, prompt: `${domain} platform`, domain, locale: 'en-US' },
        emptyCatalog,
      ),
    );

    // None of the non-SaaS domains should blindly fall back to Linear / Stripe Dashboard B2B SaaS copy
    for (const r of reports) {
      expect(r.externalNetworkUsed).toBe(false);
      expect(r.competitors.length).toBeGreaterThan(0);
      expect(r.marketSummary).not.toContain('Modern B2B SaaS prioritizes');
    }
    const summaries = new Set(reports.map((r) => r.marketSummary));
    expect(summaries.size).toBe(domains.length);

    // Online mode with webFetcher executes external lookup and sets externalNetworkUsed: true
    let fetchedQuery = '';
    const onlineReport = await researchDomain(
      {
        projectId: 'health-1',
        prompt: 'Patient appointment and lab results portal',
        domain: 'healthcare',
        locale: 'en-US',
      },
      emptyCatalog,
      {
        offline: false,
        webFetcher: async (query) => {
          fetchedQuery = query;
          return [
            {
              title: 'NHS Digital Service Manual',
              url: 'https://service-manual.nhs.uk/',
              summary: 'Plain-language clinical content and high-contrast accessible components.',
              competitorName: 'NHS Digital',
              patterns: ['Action links', 'Warning callouts'],
            },
          ];
        },
      },
    );
    expect(fetchedQuery).toContain('healthcare');
    expect(onlineReport.externalNetworkUsed).toBe(true);
    expect(onlineReport.externalFindings).toHaveLength(1);
    expect(onlineReport.competitors.some((c) => c.name === 'NHS Digital')).toBe(true);

    // Offline mode with webFetcher MUST NOT invoke network fetcher
    let calledOffline = false;
    const blockedOfflineReport = await researchDomain(
      { projectId: 'health-2', prompt: 'Patient portal', domain: 'healthcare', locale: 'en-US' },
      emptyCatalog,
      {
        offline: true,
        webFetcher: async () => {
          calledOffline = true;
          return [];
        },
      },
    );
    expect(calledOffline).toBe(false);
    expect(blockedOfflineReport.externalNetworkUsed).toBe(false);
    expect(blockedOfflineReport.mode).toBe('offline-local-only');
  });
});

describe('type-and-style matrix & extensible registries (Q3, Q34)', () => {
  it('supports all 6 presets, all 12 style families, custom registration, and multi-axis composition', () => {
    const registry = createTypeAndStyleRegistry();
    expect(registry.listTypes().map((t) => t.id)).toEqual(
      expect.arrayContaining([
        'headless',
        'component-library',
        'source-distribution',
        'creative-ui',
        'product-system',
        'domain-system',
      ]),
    );
    expect(registry.listStyles().map((s) => s.id)).toEqual(
      expect.arrayContaining([
        'minimal',
        'editorial',
        'corporate',
        'consumer',
        'experimental',
        'material',
        'decorative',
        'game',
        'cultural',
        'creative',
        'data',
        'platform',
      ]),
    );

    // Custom type + custom style registration (no hardcoded closed enum)
    registry.registerType({
      id: 'spatial-xr',
      name: 'Spatial XR System',
      description: 'Depth-layered spatial interface system',
      matrix: {
        purpose: 'domain-specific',
        style: 'custom',
        distribution: 'registry',
        expression: 'motion-centric',
        platforms: ['multi-platform', 'vision-os'],
      },
      capabilities: ['spatial-depth', 'gaze-focus'],
      recommendedFor: ['Spatial apps'],
      defaultStyleIds: ['material'],
    });

    registry.registerStyle({
      id: 'hanji-editorial',
      family: 'Custom Cultural',
      name: 'Korean Hanji Editorial',
      description: 'Warm textured Korean paper ground with ink typography',
      subStyles: ['Craft', 'Museum'],
      grammar: {
        typographyTone: 'editorial-mix',
        density: 'airy',
        radiusPx: { sm: 2, md: 4, lg: 8, pill: 9999 },
        elevation: 'flat',
        borderWidthPx: 1,
        surfaceTreatment: 'paper',
        motionEnergy: 'restrained',
        colorStrategy: 'warm-editorial',
      },
      tags: ['hanji', 'korean', 'editorial'],
    });

    // Q3 scenario: Radix accessibility + shadcn source distribution + Toss mobile UX + Magic UI motion
    const composed = composeTypes(
      ['headless', 'source-distribution', 'product-system', 'creative-ui'],
      undefined,
      registry,
    );
    expect(composed.matrix.distribution).toBe('registry');
    expect(composed.matrix.expression).toBe('motion-centric');
    expect(composed.matrix.platforms).toEqual(expect.arrayContaining(['web', 'mobile']));
    expect(composed.capabilities).toEqual(
      expect.arrayContaining(['wcag-aa', 'full-source-ownership', 'spring-physics']),
    );

    const blendedStyle = composeStyles(['hanji-editorial', 'minimal'], undefined, registry);
    expect(blendedStyle.sourceStyleIds).toEqual(['hanji-editorial', 'minimal']);
    expect(blendedStyle.grammar.surfaceTreatment).toBe('paper');
    expect(blendedStyle.grammar.elevation).toBe('hairline');
    expect(blendedStyle.grammar.radiusPx.md).toBe(5);
  });
});

describe('preferences store & cross-project isolation (Q18)', () => {
  it('supports 3-scope CRUD, JSON persistence, precedence resolution, and strict org/project isolation', () => {
    const store = new PreferenceStore();
    const p1 = store.upsert({
      scope: 'personal',
      ownerId: 'user-lee',
      key: 'avoid-purple-gradients',
      value: true,
      polarity: 'avoid',
      category: 'visual',
    });
    const orgA = store.upsert({
      scope: 'organization',
      ownerId: 'org-alpha',
      key: 'brand-grid-unit',
      value: 8,
      polarity: 'rule',
      category: 'layout',
      confidential: true,
    });
    const projA = store.upsert({
      scope: 'project',
      ownerId: 'proj-alpha-1',
      key: 'brand-grid-unit',
      value: 4,
      polarity: 'rule',
      category: 'layout',
    });

    // Persistence round-trip
    const dir = makeTempDir('dss-prefs-');
    const file = path.join(dir, 'preferences.json');
    store.saveToFile(file);
    const reloaded = PreferenceStore.loadFromFile(file);

    // Default-deny: no context MUST NOT expose confidential/personal/org/project entries
    expect(() => reloaded.get(p1.id)).toThrow(PreferenceIsolationError);
    expect(() => reloaded.get(orgA.id)).toThrow(PreferenceIsolationError);
    expect(() => reloaded.delete(orgA.id)).toThrow(PreferenceIsolationError);
    expect(reloaded.list()).toHaveLength(0);
    expect(reloaded.toJSON().entries).toHaveLength(0);

    // Explicit matching context grants access cleanly
    expect(reloaded.get(p1.id, { userId: 'user-lee' })?.value).toBe(true);
    expect(
      reloaded.list({
        context: { userId: 'user-lee', organizationId: 'org-alpha', projectId: 'proj-alpha-1' },
      }),
    ).toHaveLength(3);
    expect(reloaded.toJSON({ context: { userId: 'user-lee' } }).entries.map((e) => e.id)).toEqual([
      p1.id,
    ]);

    // Non-confidential personal entry MUST NOT leak to another user or missing userId
    expect(() => reloaded.get(p1.id, { userId: 'user-other' })).toThrow(PreferenceIsolationError);
    expect(() => reloaded.get(p1.id, {})).toThrow(PreferenceIsolationError);

    // Confidential personal entry requires exact matching userId (missing userId MUST deny!)
    const secretPersonal = reloaded.upsert({
      scope: 'personal',
      ownerId: 'user-lee',
      key: 'private-client-note',
      value: 'confidential',
      confidential: true,
    });
    expect(() => reloaded.get(secretPersonal.id, {})).toThrow(PreferenceIsolationError);
    expect(() => reloaded.get(secretPersonal.id, { userId: 'user-other' })).toThrow(
      PreferenceIsolationError,
    );
    expect(reloaded.get(secretPersonal.id, { userId: 'user-lee' })?.value).toBe('confidential');

    // Cross-owner hijack via upsert on existing id MUST throw PreferenceIsolationError
    expect(() =>
      reloaded.upsert({
        id: orgA.id,
        scope: 'organization',
        ownerId: 'org-evil',
        key: 'brand-grid-unit',
        value: 99,
      }),
    ).toThrow(PreferenceIsolationError);
    expect(() =>
      reloaded.upsert({
        id: orgA.id,
        scope: 'project',
        ownerId: 'proj-evil',
        key: 'brand-grid-unit',
        value: 99,
      }),
    ).toThrow(PreferenceIsolationError);
    expect(() =>
      reloaded.upsert(
        {
          id: orgA.id,
          scope: 'organization',
          ownerId: 'org-alpha',
          key: 'brand-grid-unit',
          value: 99,
        },
        { organizationId: 'org-evil' },
      ),
    ).toThrow(PreferenceIsolationError);
    // Authorized owner can update existing id
    const updatedOrg = reloaded.upsert(
      {
        id: orgA.id,
        scope: 'organization',
        ownerId: 'org-alpha',
        key: 'brand-grid-unit',
        value: 12,
        confidential: true,
      },
      { organizationId: 'org-alpha' },
    );
    expect(updatedOrg.value).toBe(12);

    // Effective resolution: project overrides org for same key
    const effective = reloaded.resolveEffectivePreferences({
      userId: 'user-lee',
      organizationId: 'org-alpha',
      projectId: 'proj-alpha-1',
    });
    expect(effective.find((e) => e.key === 'brand-grid-unit')?.value).toBe(4);

    // Cross-organization isolation guard must throw PreferenceIsolationError
    expect(() =>
      assertIsolatedScope(
        { userId: 'user-lee', organizationId: 'org-beta', projectId: 'proj-beta-1' },
        orgA,
      ),
    ).toThrow(PreferenceIsolationError);

    expect(() =>
      reloaded.get(orgA.id, {
        userId: 'user-lee',
        organizationId: 'org-beta',
        projectId: 'proj-beta-1',
      }),
    ).toThrow(PreferenceIsolationError);

    expect(() =>
      assertIsolatedScope(
        { userId: 'user-lee', organizationId: 'org-alpha', projectId: 'proj-alpha-2' },
        projA,
      ),
    ).toThrow(PreferenceIsolationError);

    // Delete works for owner
    expect(reloaded.delete(projA.id, { projectId: 'proj-alpha-1' })).toBe(true);
    expect(reloaded.get(projA.id, { projectId: 'proj-alpha-1' })).toBeUndefined();

    // R1 regression: fromJSON sequence uses max(existing numeric suffixes) + 1 (no collision on non-contiguous IDs)
    const sparse = PreferenceStore.fromJSON({
      entries: [
        {
          id: 'pref_personal_0002',
          scope: 'personal',
          ownerId: 'user-a',
          key: 'k1',
          value: 'v1',
          polarity: 'prefer',
          category: 'visual',
          confidential: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'pref_personal_0015',
          scope: 'personal',
          ownerId: 'user-a',
          key: 'k2',
          value: 'v2',
          polarity: 'prefer',
          category: 'visual',
          confidential: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    const nextEntry = sparse.upsert({
      scope: 'personal',
      ownerId: 'user-a',
      key: 'k3',
      value: 'v3',
    });
    expect(nextEntry.id).toBe('pref_personal_0016');
  });
});

describe('M19 multi-turn interview systemName preservation', () => {
  it('preserves systemName and locale across createInterviewSession -> answerInterviewQuestion -> finalizeInterviewToBrief', () => {
    const session = createInterviewSession('한국 핀테크 디자인 시스템', 'guided', {
      locale: 'ko-KR',
      systemName: 'K-Ledger Studio',
    });
    expect(session.systemName).toBe('K-Ledger Studio');
    expect(session.classification.signals.locale).toBe('ko-KR');

    const firstQ = session.questions[0];
    const answered = firstQ
      ? answerInterviewQuestion(session, firstQ.id, 'High-Density Precision')
      : session;
    expect(answered.systemName).toBe('K-Ledger Studio');

    const brief = finalizeInterviewToBrief(answered);
    expect(brief.locale).toBe('ko-KR');
    expect(brief.name).toBe('K-Ledger Studio');
  });

  it.each([
    ['brand name: Café Lumière', 'Café Lumière'],
    ['brand name: Café Noir, a coffee shop', 'Café Noir'],
    ['brand name: Élan Pay', 'Élan Pay'],
    ['brand name: São Paulo', 'São Paulo'],
    ['brand name: Disney+', 'Disney+'],
    ['brand name: Acme. Build a fintech app', 'Acme'],
    ['brand name: St. Marks', 'St. Marks'],
    ['브랜드명: 代々木カフェ', '代々木カフェ'],
    ['ブランド名：静謐スキンケア、敏感肌向け', '静謐スキンケア'],
    ['시스템명: 한결 페이, 정산 서비스', '한결 페이'],
    ["시스템명은 '한결 페이'", '한결 페이'],
    ['브랜드명은 “바른 은행”, 앱 디자인', '바른 은행'],
    ['브랜드명: 한결 페이. 핀테크 앱', '한결 페이'],
    ['"신뢰"를 주는 핀테크 앱. 브랜드명은 "한결 페이"', '한결 페이'],
    ['「安心」できるアプリ。ブランド名は「静謐ペイ」', '静謐ペイ'],
    ['A "trustworthy" fintech app; brand name is "Acme Pay"', 'Acme Pay'],
    ['Brand name: Acme for a fintech app', 'Acme'],
    ['brand name: J. Crew', 'J. Crew'],
    ['Brand name: "Tools for Humanity"', 'Tools for Humanity'],
    ['brand name: "A.P.C."', 'A.P.C.'],
    ['브랜드명: 숨', '숨'],
    ['브랜드명: "숨"', '숨'],
    ['"송금하기" 버튼을 더 크게 해주세요', undefined],
    ['"송금하기"라는 버튼을 더 크게', undefined],
    ['with a "Send money" button', undefined],
    ['Add a button called "Send money"', undefined],
    ['「購入する」ボタンを大きく', undefined],
    ['"결제 완료"라는 제목', undefined],
    ['「送信」という青いボタン', undefined],
    ['a modal called "Confirm transfer"', undefined],
    ['The brand name is shown in the header', undefined],
    ['브랜드명은 크게 보여주세요', undefined],
    ['subsystem name: Foo', undefined],
    ['rebrand name: Foo', undefined],
    ["brand name: 'Levi's Kit', for retail", "Levi's Kit"],
    ["Our users don't trust banks and it's a fintech app for savers", undefined],
    ["The users' needs and the banks' rules", undefined],
    ['Our users don’t trust banks and it’s hard', undefined],
  ])('reads the stated name from %j', (prompt, expected) => {
    expect(extractExplicitBrandNameFromPrompt(prompt)).toBe(expected);
  });

  it('gives names that differ only by symbols or script distinct slugs, and keeps plain names unchanged', () => {
    const names = ['Disney', 'Disney+', 'C++', 'C#', '🍎', '🍊', 'Café', 'Cafe', '한결', '바른'];
    expect(new Set(names.map(slugify)).size).toBe(names.length);
    expect(slugify('K-Ledger Studio')).toBe('k-ledger-studio');
    expect(slugify('color.brand.primary')).toBe('color-brand-primary');
    expect(slugify('Café')).toBe(slugify('Café'));
  });

  it('keeps interview sessions with the same opening words apart', () => {
    const korea = createInterviewSession('Fintech app for savers in Korea');
    const japan = createInterviewSession('Fintech app for savers in Japan');
    expect(korea.id).not.toBe(japan.id);
  });

  it.each([
    ['もっと落ち着いた感じにしてください', 'ja-JP'],
    ['「しずく」 서비스 화면을 차분하게', 'ko-KR'],
    ['Make it calmer', 'en-US'],
  ])('infers the language of %j from its script', (prompt, locale) => {
    expect(classifyInputSpecificity(prompt).signals.locale).toBe(locale);
  });
});

import type {
  OssRepoBenchmarkTarget,
  RestrictedReferenceTarget,
} from './types.js';

export const DEFAULT_OSS_BENCHMARKS: readonly OssRepoBenchmarkTarget[] = [
  {
    sourceType: 'oss-git-repo',
    id: 'radix-primitives',
    slug: 'radix-primitives',
    name: 'Radix UI Primitives',
    kind: 'ui-library',
    category: 'headless',
    repoUrl: 'https://github.com/radix-ui/primitives.git',
    homepage: 'https://www.radix-ui.com/primitives',
    summary:
      'Unstyled, accessible React primitives emphasizing compound composition, asChild slot delegation, and WAI-ARIA compliance.',
    visibility: 'public',
  },
  {
    sourceType: 'oss-git-repo',
    id: 'headlessui',
    slug: 'headlessui',
    name: 'Headless UI',
    kind: 'ui-library',
    category: 'headless',
    repoUrl: 'https://github.com/tailwindlabs/headlessui.git',
    homepage: 'https://headlessui.com/',
    summary:
      'Completely unstyled, fully accessible UI primitives designed by Tailwind Labs for seamless Tailwind CSS integration.',
    visibility: 'public',
  },
  {
    sourceType: 'oss-git-repo',
    id: 'shadcn-ui',
    slug: 'shadcn-ui',
    name: 'shadcn/ui',
    kind: 'ui-library',
    category: 'source-distribution',
    repoUrl: 'https://github.com/shadcn-ui/ui.git',
    homepage: 'https://ui.shadcn.com/',
    summary:
      'Source-distributed component registry combining accessible primitives with Tailwind CSS, CVA variants, and direct code ownership.',
    visibility: 'public',
  },
  {
    sourceType: 'oss-git-repo',
    id: 'material-ui',
    slug: 'material-ui',
    name: 'MUI Material UI',
    kind: 'ui-library',
    category: 'component',
    repoUrl: 'https://github.com/mui/material-ui.git',
    homepage: 'https://mui.com/material-ui/',
    summary:
      'Comprehensive React component suite implementing Material Design with theme tokens, slot customization, and enterprise-scale API coverage.',
    visibility: 'public',
  },
  {
    sourceType: 'oss-git-repo',
    id: 'magicui',
    slug: 'magicui',
    name: 'Magic UI',
    kind: 'ui-library',
    category: 'creative',
    repoUrl: 'https://github.com/magicuidesign/magicui.git',
    homepage: 'https://magicui.design/',
    summary:
      'Creative, motion-rich UI components and landing-page effects distributed as source snippets built with React, Tailwind CSS, and Motion.',
    visibility: 'public',
  },
  {
    sourceType: 'oss-git-repo',
    id: 'seed-design',
    slug: 'seed-design',
    name: 'SEED Design (Karrot / Daangn)',
    kind: 'product-system',
    category: 'product',
    repoUrl: 'https://github.com/daangn/seed-design.git',
    homepage: 'https://seed-design.io/',
    summary:
      'Open-source Korean product design system from Daangn (Karrot) featuring semantic tokens, recipes, mobile-first ergonomics, and multi-platform specs.',
    visibility: 'public',
  },
  {
    sourceType: 'oss-git-repo',
    id: 'astryx',
    slug: 'astryx',
    name: 'Astryx',
    kind: 'ui-library',
    category: 'component',
    repoUrl: 'https://github.com/meta/astryx.git',
    homepage: 'https://github.com/meta/astryx',
    summary:
      'Meta open-source UI library benchmark inspected directly from upstream git source for architecture, component patterns, and engineering tradeoffs.',
    visibility: 'public',
  },
] as const;

export const DEFAULT_RESTRICTED_REFERENCES: readonly RestrictedReferenceTarget[] = [
  {
    sourceType: 'restricted-reference',
    id: 'toss-tds',
    slug: 'toss-tds',
    name: 'Toss TDS (Apps in Toss)',
    kind: 'product-system',
    category: 'product',
    referenceUrl:
      'https://developers-apps-in-toss.toss.im/landing-page/landing-page-en/design/components',
    licenseSummary: 'Proprietary / Apps in Toss Terms of Use (Non-Redistributable)',
    restrictionTerms:
      'Official Toss Design System assets and components are restricted to Apps in Toss services. Do not copy code, tokens, icons, or visual assets into Design System Studio knowledge or generated outputs; record metadata pointer only.',
    summary:
      'Non-redistributable product design system reference pointer (Apps in Toss terms). Recorded strictly as metadata with usage boundary guardrails.',
    visibility: 'public',
  },
  {
    sourceType: 'restricted-reference',
    id: 'line-design-system',
    slug: 'line-design-system',
    name: 'LINE Design System',
    kind: 'product-system',
    category: 'product',
    referenceUrl: 'https://designsystem.line.me/',
    licenseSummary: 'Proprietary / LINE Corporation Terms of Use (Non-Redistributable)',
    restrictionTerms:
      'LINE Design System documentation, guidelines, and brand/component assets are proprietary to LINE Corporation. Do not mirror, scrape, or redistribute code or visual assets; record metadata pointer only.',
    summary:
      'Non-redistributable product design system reference pointer (LINE Design System terms). Recorded strictly as metadata with usage boundary guardrails.',
    visibility: 'public',
  },
] as const;

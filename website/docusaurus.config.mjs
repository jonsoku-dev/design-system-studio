import { themes } from 'prism-react-renderer';

const repository = 'https://github.com/jonsoku-dev/design-system-studio';
const locale = process.env.DOCUSAURUS_CURRENT_LOCALE ?? 'en';

const taglines = {
  en: 'Create design systems from a short description, in Claude Code and Codex',
  ko: 'Claude Code와 Codex에서 짧은 설명만으로 디자인 시스템을 만듭니다',
  ja: 'Claude CodeとCodexで、短い説明からデザインシステムを作成',
};

export default {
  title: 'Design System Studio',
  tagline: taglines[locale] ?? taglines.en,
  favicon: 'img/icon.png',
  url: 'https://jonsoku-dev.github.io',
  baseUrl: '/design-system-studio/',
  organizationName: 'jonsoku-dev',
  projectName: 'design-system-studio',
  trailingSlash: false,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'ko', 'ja'],
    localeConfigs: {
      en: { label: 'English' },
      ko: { label: '한국어' },
      ja: { label: '日本語' },
    },
  },
  future: { v4: true, faster: true },
  markdown: {
    format: 'detect',
    mermaid: true,
    // Fixed heading IDs keep links the same in every language.
    mdx1Compat: { headingIds: true },
    hooks: { onBrokenMarkdownLinks: 'throw', onBrokenMarkdownImages: 'throw' },
  },
  themes: [
    '@docusaurus/theme-mermaid',
    [
      '@easyops-cn/docusaurus-search-local',
      { hashed: true, indexBlog: false, docsRouteBasePath: '/', language: ['en', 'ko', 'ja'] },
    ],
  ],
  plugins: [
    [
      'docusaurus-plugin-llms',
      {
        docsDir: locale === 'en' ? 'docs' : `i18n/${locale}/docusaurus-plugin-content-docs/current`,
        generateMarkdownFiles: true,
        includeOrder: ['index.md', 'getting-started/*', 'guides/*', 'reference/*', 'concepts/*'],
      },
    ],
  ],
  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: '/',
          sidebarPath: './sidebars.mjs',
          editUrl: `${repository}/edit/main/website/`,
          editLocalizedFiles: true,
        },
        blog: false,
        theme: { customCss: './src/css/custom.css' },
      },
    ],
  ],
  themeConfig: {
    image: 'img/studio-generate.png',
    colorMode: { respectPrefersColorScheme: true },
    navbar: {
      title: 'Design System Studio',
      logo: { alt: '', src: 'img/icon.png' },
      items: [
        { type: 'doc', docId: 'getting-started/install', label: 'Install' },
        { type: 'doc', docId: 'getting-started/uninstall', label: 'Uninstall' },
        { type: 'localeDropdown', position: 'right' },
        { href: repository, label: 'GitHub', position: 'right' },
      ],
    },
    footer: {
      links: [
        { label: 'Releases', href: `${repository}/releases` },
        { label: 'Issues', href: `${repository}/issues` },
        { label: 'llms.txt', href: 'pathname:///llms.txt' },
        { label: 'MIT License', href: `${repository}/blob/main/LICENSE` },
      ],
      copyright: '© 2026 Design System Studio Contributors',
    },
    prism: {
      theme: themes.github,
      darkTheme: themes.dracula,
      additionalLanguages: ['bash', 'json', 'powershell'],
    },
  },
};

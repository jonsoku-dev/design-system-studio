export default {
  docs: [
    'index',
    {
      type: 'category',
      label: 'Get started',
      collapsed: false,
      items: [
        'getting-started/install',
        'getting-started/quick-start',
        'getting-started/update',
        'getting-started/uninstall',
      ],
    },
    {
      type: 'category',
      label: 'Guides',
      collapsed: false,
      items: [
        'guides/create',
        'guides/existing-design',
        'guides/studio',
        'guides/audit',
        'guides/share',
        'guides/figma',
        'guides/publish',
        'guides/self-improvement',
      ],
    },
    {
      type: 'category',
      label: 'Reference',
      items: ['reference/cli', 'reference/configuration', 'reference/mcp-tools'],
    },
    {
      type: 'category',
      label: 'Concepts',
      items: ['concepts/architecture', 'concepts/privacy'],
    },
    'troubleshooting',
  ],
};

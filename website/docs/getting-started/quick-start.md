---
title: Quick start
description: Make your first design system with Design System Studio in about five minutes.
---

# Quick start

This page takes about five minutes. [Install the plugin](./install.md) first.

## 1. Ask for three directions

Start Claude Code or Codex in your project and describe your product:

> Propose three design directions for a beauty shop app for women in their 20s in Japan. Call it Lume.

Give the project a name, as in "Call it Lume". The name keeps it separate from your other projects.

The plugin can ask a few questions before it continues. If you want to skip them, say "Decide for me".

## 2. Choose and react

Compare the three directions. Then say what you like and what you don't:

> Use the typography of A and the layout of C. It still feels cramped.

You can use ordinary words. The plugin turns them into changes to spacing, type, shape and motion, and shows you what changed.

## 3. Generate the files

> Generate the full design system for Lume in `./design-system`.

The plugin writes about 45 files. If you don't name a folder, they go to `.dss/generated/` in your project.

## 4. Look at the result

Open these files in your browser:

- `design-system/docs-site/index.html` is the documentation site.
- `design-system/examples/desktop.html` and `mobile.html` are example screens.

## 5. Use it in your app

Copy `tokens/` and `components/` into a `design-system` folder next to your app file, and import the styles once:

```tsx
import './design-system/tokens/tokens.css';
import { Button } from './design-system/components';

export function App() {
  return <Button>Add to bag</Button>;
}
```

If you use Tailwind v4, import `tokens/tailwind-v4.css` in your main CSS file instead.

## Next

- [Edit it in Studio](../guides/studio.md)
- [Learn more about directions and feedback](../guides/create.md)
- [Check your code against the design system](../guides/audit.md)

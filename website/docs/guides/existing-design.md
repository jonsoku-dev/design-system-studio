---
title: Start from an existing design
description: Build a design system from the screens, code, website, Figma files or screenshots a product already has, and keep its brand.
---

# Start from an existing design

Use this when a product has no design system yet, but it already has a look: screens in code, a live website, Figma files or screenshots. The plugin reads what is there, keeps the brand colors, fonts, corner radii, spacing and component names, and fills in only what is missing.

In Claude Code or Codex, ask for it in your own words:

> Make a design system from this project's current design.

> Make a design system that looks like https://example.com and our Figma export in `./design/app.json`.

> Here are screenshots of our app in `./screens`. Keep the look and make a design system from it.

## What it can read

| Source | How to give it | What it reads |
| --- | --- | --- |
| Code in the project | "this project" | Colors, fonts, font sizes, radii, spacing and shadows from CSS, SCSS, HTML, inline styles, Tailwind radius classes and values in brackets such as `bg-[#E8590C]`, and `tailwind.config`. Component names and variants from React files. |
| A live website | Its address | The page and up to 8 of its stylesheets. Font names from Google Fonts links. |
| Figma | A JSON file in the project | A file export from the Figma API, a Variables export, or a DTCG or Tokens Studio token file. Colors, text styles, radii, auto layout spacing, shadows and component variants. |
| Screenshots | PNG files in the project | The main colors and whether each is a background, text or fill color. A screenshot cannot show fonts or radii reliably, so they are not read. |

The plugin cannot decode JPEG files. Claude or Codex looks at a JPEG screenshot itself and passes on the colors and fonts it sees. You can also convert the file to PNG.

Files must be inside the project folder. Websites on a private network are not read. Some websites refuse requests that do not come from a browser. Then save the page with its stylesheets into the project, or take a PNG screenshot, and use that instead.

## What you get back

Before anything is generated, the plugin shows:

- which existing value becomes which token, for example `#E8590C` (used 12 times, with `#E9590D` merged into it) becomes the brand color,
- which of your components match generated components, for example your `Button` with `primary` and `ghost` variants,
- what it could not find. The chosen direction fills those parts.

If the brand color is wrong, say so before you continue.

The generated design system then uses your values. The plugin writes `spec/existing-design.json` into the design system with the full list, including the CSS variable for each value, so you can replace old values in your code, for example `#e9590d` with `var(--dss-color-brand-primary)`.

## Where it is stored

The values the plugin read are saved in `.dss/existing-design.json`. Reading again replaces the file. See [Configuration](../reference/configuration.md).

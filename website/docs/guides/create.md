---
title: Create a design system
description: Describe a product, compare three directions, mix them, give feedback in plain words, and generate the design system.
---

# Create a design system

## Describe the product

One sentence is enough. These details help the most:

- What the product does, and for whom
- The country or language
- Sites or files you like, and what you like about them
- Anything you must keep, such as a brand color

If the description is short, the plugin asks a few questions. To control that, say "Ask me more questions" or "Decide for me".

## Name each project {#name-each-project}

Say the name when you start, and again when you come back to it:

> Continue Lume. Make the buttons rounder.

The plugin remembers the description, the direction and the feedback of each project separately. If you leave out the name, it continues the project with the same kind of product and language. That can be the wrong one if you have several.

In chat, you can say the name in any way. On the command line, write it after a label in `--prompt`, such as `brand name: Lume`. Korean and Japanese names work too.

## Compare directions

Every direction shows the same content, so you compare the design and not the text. Directions come from seven styles:

| Style | Character |
| --- | --- |
| `atelier` | Photography, warm paper tones, calm serif type |
| `ledger` | Tables, precise numbers, thin lines |
| `press` | Reading first, with classic newspaper typography |
| `instrument` | Dense, dark tool interface |
| `nordic` | Quiet, spacious and soft |
| `brutalist` | Raw, high contrast, hard edges |
| `glass` | Translucent layers, used sparingly |

To keep the pages, ask the plugin to save the directions to a folder.

## Mix and give feedback

You can take parts from different directions, such as the atmosphere, typography, buttons, cards, layout, colors and motion. If two parts don't fit together, the plugin adjusts them and tells you how.

Then react in your own words:

> It looks too much like AI made it.
>
> Make the interactions bouncier.

## Generate

Tell the plugin where to write the files, and how much you need:

| Size | When to use it |
| --- | --- |
| `starter` | A small project or a prototype |
| `standard` | A typical product |
| `professional` | A product with many screens |
| `enterprise` | Several products or teams |
| `adaptive` | Let the plugin decide. This is the default. |

Generating again in the same folder overwrites the generated files. Commit your work first if you changed them by hand.

## Check the quality {#check-the-quality}

Every design system comes with an audit of 67 checks. The plugin can run 25 of them by itself. The other 42 need a real browser or a person, and the report marks them `UNVERIFIED` until someone checks them. That is why a new design system says `INCOMPLETE` and not `PASS`.

## Go back

Ask for the history and the version you want:

> Show the history and go back to the version before the color change.

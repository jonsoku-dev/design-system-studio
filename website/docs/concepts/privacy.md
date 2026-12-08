---
title: Privacy and security
description: What Design System Studio stores, when it uses the network, and what needs your approval.
---

# Privacy and security

## Where your data goes

Design System Studio has no server and sends no usage data to its developers. It saves its data in `.dss` in your project.

Claude Code and Codex are separate products. What you type, and the results they read from this plugin, are handled under the terms of Anthropic or OpenAI.

## When the plugin uses the network

| When | What it connects to |
| --- | --- |
| You give it a web address as a reference | That address |
| You ask for web research and provide a research service | That service |
| You publish a package | The npm registry |

Studio listens only on your own computer, at `127.0.0.1`. It refuses to start on a network address.

## What needs your approval

| Action | Protection |
| --- | --- |
| Publish to npm | A person must confirm in a terminal or in Studio |
| Make an edit plan for Figma | Refused until you allow the file and the operation in a terminal |
| Accept an improvement | A person must confirm |
| Look at another project for improvements | Off until you turn it on |

The plugin does not write to `.git`, `.env` files or `.npmrc`, and it refuses output folders outside your project.

These protections reduce mistakes. They do not replace the permission settings of Claude Code or Codex, so read what those tools ask before you approve it.

## Other companies' design systems

The bundled knowledge describes how well-known UI libraries are designed. It does not contain their source code, icons or images.

For proprietary design systems, such as LINE Design System and Toss TDS, it contains only a link and the license information. The names belong to their owners, who are not connected with this project and do not endorse it.

## Report a security problem

Don't open a public issue. Follow the [security policy](https://github.com/jonsoku-dev/design-system-studio/blob/main/SECURITY.md).

import { type DesignObservations, emptyObservations, observe } from './existing-design.js';
import { observeStyleText } from './existing-design-styles.js';
import { fetchSafeHttpText, type SafeHttpTextOptions } from './reference-ingester.js';

export interface ObserveWebsiteOptions extends Omit<SafeHttpTextOptions, 'accept'> {
  offline?: boolean;
}

const MAX_STYLESHEETS = 8;
const STYLESHEET_MAX_BYTES = 1024 * 1024;

function stylesheetHrefs(html: string, baseUrl: string): string[] {
  const hrefs: string[] = [];
  for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/\brel\s*=\s*["']?[^"'>]*\bstylesheet\b/i.test(tag[0])) continue;
    const href = tag[0].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const raw = href?.[1] ?? href?.[2] ?? href?.[3];
    if (!raw) continue;
    try {
      hrefs.push(new URL(raw.replace(/&amp;/g, '&'), baseUrl).toString());
    } catch {}
  }
  return [...new Set(hrefs)].slice(0, MAX_STYLESHEETS);
}

// Google Fonts names the families in the URL, and its CSS only repeats them.
function googleFontFamilies(url: string): string[] {
  const parsed = new URL(url);
  if (parsed.hostname !== 'fonts.googleapis.com') return [];
  return parsed.searchParams
    .getAll('family')
    .flatMap((value) => value.split('|'))
    .map((value) => value.split(':')[0]!.replace(/\+/g, ' ').trim())
    .filter(Boolean);
}

export async function observeWebsite(
  url: string,
  options: ObserveWebsiteOptions = {},
): Promise<DesignObservations> {
  if (options.offline) {
    throw new Error(`Offline mode is on, so "${url}" was not fetched.`);
  }
  const observations = emptyObservations();
  const page = await fetchSafeHttpText(url, options);
  observeStyleText(page.text, page.finalUrl, observations);
  observations.sources.push({ kind: 'url', origin: page.finalUrl });

  for (const href of stylesheetHrefs(page.text, page.finalUrl)) {
    const families = googleFontFamilies(href);
    if (families.length > 0) {
      for (const family of families) {
        observe(observations, 'fontFamilies', family, href, { role: 'text' });
      }
      observations.sources.push({ kind: 'url', origin: href });
      continue;
    }
    try {
      const sheet = await fetchSafeHttpText(href, {
        ...options,
        accept: 'text/css, */*;q=0.5',
        maxBytes: Math.min(options.maxBytes ?? STYLESHEET_MAX_BYTES, STYLESHEET_MAX_BYTES),
      });
      observeStyleText(sheet.text, sheet.finalUrl, observations);
      observations.sources.push({ kind: 'url', origin: sheet.finalUrl });
    } catch (error) {
      observations.sources.push({
        kind: 'url',
        origin: href,
        note: `Stylesheet skipped: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  return observations;
}

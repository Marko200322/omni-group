import { parse } from 'node-html-parser';

export type SeoPageSignals = {
  title: string | null;
  metaDescription: string | null;
  metaRobots: string | null;
  canonical: string | null;
  lang: string | null;
  hasViewport: boolean;
  h1: string[];
  h2: string[];
  wordCount: number;
  imagesTotal: number;
  imagesMissingAlt: number;
  structuredDataTypes: string[];
  hreflangCount: number;
  ogTitle: boolean;
  links: Array<{ href: string; nofollow: boolean }>;
  /** Visible text of title, headings and first paragraphs — used for the on-page term comparison. */
  topicText: string;
  bodyText: string;
};

const clean = (s: string | undefined | null): string => (s ?? '').replace(/\s+/g, ' ').trim();

function jsonLdTypes(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    const out: string[] = [];
    const walk = (node: unknown) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      const record = node as Record<string, unknown>;
      const type = record['@type'];
      if (typeof type === 'string') out.push(type);
      else if (Array.isArray(type)) type.forEach((t) => typeof t === 'string' && out.push(t));
      if (record['@graph']) walk(record['@graph']);
    };
    walk(parsed);
    return out;
  } catch {
    return [];
  }
}

export function extractPageSignals(html: string): SeoPageSignals {
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: true, noscript: false } });
  const meta = (name: string) =>
    clean(root.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ??
      root.querySelector(`meta[name="${name.toUpperCase()}"]`)?.getAttribute('content')) || null;

  const structuredDataTypes = root
    .querySelectorAll('script[type="application/ld+json"]')
    .flatMap((s) => jsonLdTypes(s.rawText));
  for (const el of root.querySelectorAll('[itemtype]')) {
    const t = el.getAttribute('itemtype')?.split('/').pop();
    if (t) structuredDataTypes.push(t);
  }

  for (const el of root.querySelectorAll('script, style, noscript, template, svg')) el.remove();
  const body = root.querySelector('body') ?? root;
  const bodyText = clean(body.textContent);
  const words = bodyText ? bodyText.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)) : [];

  const images = root.querySelectorAll('img');
  const h1 = root.querySelectorAll('h1').map((h) => clean(h.textContent)).filter(Boolean);
  const h2 = root.querySelectorAll('h2').map((h) => clean(h.textContent)).filter(Boolean);
  const title = clean(root.querySelector('title')?.textContent) || null;
  const metaDescription = meta('description');
  const paragraphs = root
    .querySelectorAll('p')
    .slice(0, 6)
    .map((p) => clean(p.textContent));

  return {
    title,
    metaDescription,
    metaRobots: meta('robots'),
    canonical: clean(root.querySelector('link[rel="canonical"]')?.getAttribute('href')) || null,
    lang: clean(root.querySelector('html')?.getAttribute('lang')) || null,
    hasViewport: Boolean(root.querySelector('meta[name="viewport"]')),
    h1,
    h2,
    wordCount: words.length,
    imagesTotal: images.length,
    imagesMissingAlt: images.filter((img) => !img.hasAttribute('alt')).length,
    structuredDataTypes: [...new Set(structuredDataTypes)],
    hreflangCount: root.querySelectorAll('link[rel="alternate"][hreflang]').length,
    ogTitle: Boolean(root.querySelector('meta[property="og:title"]')),
    links: root
      .querySelectorAll('a[href]')
      .map((a) => ({
        href: (a.getAttribute('href') ?? '').trim(),
        nofollow: /\bnofollow\b/i.test(a.getAttribute('rel') ?? ''),
      }))
      .filter((l) => l.href && !/^(mailto:|tel:|javascript:|#|data:)/i.test(l.href)),
    topicText: [title, metaDescription, ...h1, ...h2, ...paragraphs].filter(Boolean).join(' \n '),
    bodyText: bodyText.slice(0, 20_000),
  };
}

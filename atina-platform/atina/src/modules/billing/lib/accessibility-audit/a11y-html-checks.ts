import { parse, type HTMLElement } from 'node-html-parser';
import { scanClientText } from '../client-text-hygiene';

export type WcagLevel = 'A' | 'AA' | 'best-practice';
export type A11ySeverity = 'high' | 'medium' | 'low';

export type A11yRule = {
  id: string;
  title: string;
  /** WCAG 2.2 success criteria, e.g. ['1.1.1']; empty for best practices. */
  wcag: string[];
  level: WcagLevel;
  severity: A11ySeverity;
  /** Who is blocked or slowed down when this fails. */
  impact: string;
  fix: string;
};

/** Checks we can decide from the HTML alone. Contrast, focus order and keyboard traps need a rendered page or a person. */
export const A11Y_HTML_RULES: Record<string, A11yRule> = {
  'html-lang': {
    id: 'html-lang',
    title: 'Page language is not declared',
    wcag: ['3.1.1'],
    level: 'A',
    severity: 'medium',
    impact: 'Screen readers pick the wrong voice and pronunciation.',
    fix: 'Add a lang attribute to the html element, for example <html lang="de"> or <html lang="en">.',
  },
  'document-title': {
    id: 'document-title',
    title: 'Page has no title',
    wcag: ['2.4.2'],
    level: 'A',
    severity: 'medium',
    impact: 'Screen reader users cannot tell pages and browser tabs apart.',
    fix: 'Give every page a unique, descriptive <title>.',
  },
  'image-alt': {
    id: 'image-alt',
    title: 'Images without a text alternative',
    wcag: ['1.1.1'],
    level: 'A',
    severity: 'high',
    impact: 'Blind visitors hear the file name or nothing, and miss what the image shows.',
    fix: 'Add alt text that says what the image shows; use alt="" only for purely decorative images.',
  },
  'input-image-alt': {
    id: 'input-image-alt',
    title: 'Image buttons without a text alternative',
    wcag: ['1.1.1', '4.1.2'],
    level: 'A',
    severity: 'high',
    impact: 'Screen reader users cannot tell what the button does.',
    fix: 'Add an alt attribute that names the action, for example alt="Search".',
  },
  'link-name': {
    id: 'link-name',
    title: 'Links with no accessible name',
    wcag: ['2.4.4', '4.1.2'],
    level: 'A',
    severity: 'high',
    impact: 'Screen reader users hear "link" with no destination, typically on icon-only links.',
    fix: 'Put visible text inside the link, or add aria-label, or give the icon image a meaningful alt.',
  },
  'link-vague': {
    id: 'link-vague',
    title: 'Links that only say "click here", "read more" or similar',
    wcag: ['2.4.4'],
    level: 'A',
    severity: 'low',
    impact: 'Users who list all links on a page hear several identical, meaningless links.',
    fix: 'Name the destination in the link text, for example "Read more about boiler repair". Check each one: surrounding text can be enough.',
  },
  'button-name': {
    id: 'button-name',
    title: 'Buttons with no accessible name',
    wcag: ['4.1.2'],
    level: 'A',
    severity: 'high',
    impact: 'Screen reader users hear "button" and cannot tell what it does (menus, search, sliders).',
    fix: 'Put text inside the button or add aria-label describing the action.',
  },
  'form-label': {
    id: 'form-label',
    title: 'Form fields without a label',
    wcag: ['1.3.1', '4.1.2'],
    level: 'A',
    severity: 'high',
    impact: 'Screen reader users cannot tell what to type; contact, booking and checkout forms become unusable.',
    fix: 'Connect a visible <label for="..."> to every field, or wrap the field in its label. A placeholder is not a label.',
  },
  'frame-title': {
    id: 'frame-title',
    title: 'Embedded frames without a title',
    wcag: ['4.1.2'],
    level: 'A',
    severity: 'medium',
    impact: 'Screen reader users cannot tell what an embedded map, video or widget is.',
    fix: 'Add a title attribute to every iframe, for example title="Map to our office".',
  },
  'meta-viewport-zoom': {
    id: 'meta-viewport-zoom',
    title: 'Zooming is disabled on mobile',
    wcag: ['1.4.4'],
    level: 'AA',
    severity: 'high',
    impact: 'Visitors with low vision cannot enlarge text on phones.',
    fix: 'Remove user-scalable=no and any maximum-scale below 2 from the viewport meta tag.',
  },
  'meta-refresh': {
    id: 'meta-refresh',
    title: 'Page refreshes or redirects on a timer',
    wcag: ['2.2.1'],
    level: 'A',
    severity: 'medium',
    impact: 'Users who read or navigate slowly lose their place.',
    fix: 'Remove the timed meta refresh; redirect on the server instead.',
  },
  'autoplay-audio': {
    id: 'autoplay-audio',
    title: 'Media that plays sound automatically',
    wcag: ['1.4.2'],
    level: 'A',
    severity: 'medium',
    impact: 'Sound starting on its own drowns out the screen reader.',
    fix: 'Do not autoplay media with sound; add muted or let the visitor start playback.',
  },
  'video-captions': {
    id: 'video-captions',
    title: 'Videos without a captions track',
    wcag: ['1.2.2'],
    level: 'A',
    severity: 'medium',
    impact: 'Deaf and hard-of-hearing visitors miss spoken content.',
    fix: 'Add a captions track (<track kind="captions">) or confirm the captions are burned into the video. Check each one: embedded players are not covered by this check.',
  },
  'bypass-blocks': {
    id: 'bypass-blocks',
    title: 'No main landmark or skip link',
    wcag: ['2.4.1'],
    level: 'A',
    severity: 'medium',
    impact: 'Keyboard and screen reader users must step through the whole menu on every page.',
    fix: 'Wrap the page content in <main> and add a "Skip to content" link as the first focusable element.',
  },
  'table-headers': {
    id: 'table-headers',
    title: 'Data tables without header cells',
    wcag: ['1.3.1'],
    level: 'A',
    severity: 'medium',
    impact: 'Screen reader users hear cell values without knowing which column or row they belong to.',
    fix: 'Mark header cells with <th> (and scope), or add role="presentation" to layout-only tables.',
  },
  'aria-hidden-focus': {
    id: 'aria-hidden-focus',
    title: 'Focusable elements hidden from screen readers',
    wcag: ['4.1.2'],
    level: 'A',
    severity: 'medium',
    impact: 'Keyboard users land on controls that the screen reader says nothing about.',
    fix: 'Remove aria-hidden="true" from links, buttons and fields, or take them out of the tab order.',
  },
  'positive-tabindex': {
    id: 'positive-tabindex',
    title: 'Elements forced into a custom tab order',
    wcag: ['2.4.3'],
    level: 'A',
    severity: 'low',
    impact: 'Keyboard focus jumps around the page in an order that does not match what is on screen.',
    fix: 'Use tabindex="0" or "-1" only; let the page order decide focus order.',
  },
  'heading-missing-h1': {
    id: 'heading-missing-h1',
    title: 'Page has no main heading (H1)',
    wcag: [],
    level: 'best-practice',
    severity: 'low',
    impact: 'Screen reader users who jump by headings cannot find where the content starts.',
    fix: 'Give every page one H1 that says what the page is about.',
  },
  'heading-order': {
    id: 'heading-order',
    title: 'Heading levels are skipped',
    wcag: [],
    level: 'best-practice',
    severity: 'low',
    impact: 'The outline that screen reader users navigate by has gaps.',
    fix: 'Use heading levels in order (H2 under H1, H3 under H2) without skipping levels.',
  },
  'empty-heading': {
    id: 'empty-heading',
    title: 'Empty headings',
    wcag: ['1.3.1', '2.4.6'],
    level: 'AA',
    severity: 'low',
    impact: 'Screen readers announce a heading with nothing in it.',
    fix: 'Remove empty heading tags or put the heading text in them.',
  },
};

export type A11yHtmlFinding = {
  ruleId: string;
  count: number;
  /** Short element descriptions (tag, id, class, src/href) — never page text. */
  examples: string[];
};

export type A11yPageResult = {
  url: string;
  lang: string | null;
  hasTitle: boolean;
  elementsChecked: { images: number; links: number; buttons: number; formFields: number; iframes: number; headings: number };
  findings: A11yHtmlFinding[];
};

const clean = (s: string | undefined | null): string => (s ?? '').replace(/\s+/g, ' ').trim();

const VAGUE_LINK =
  /^(click here|here|read more|more|learn more|details|more info|this link|link|continue|hier|hier klicken|mehr|weiterlesen|mehr erfahren|klikni ovde|ovde|više|saznaj više|en savoir plus|ici|leer más|aquí)$/i;

const LANG_RE = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;

function describe(el: HTMLElement): string {
  const tag = el.tagName?.toLowerCase() ?? 'element';
  const id = el.getAttribute('id');
  const cls = clean(el.getAttribute('class')).split(' ').filter(Boolean).slice(0, 2).join('.');
  const ref = el.getAttribute('src') ?? el.getAttribute('href') ?? el.getAttribute('name') ?? el.getAttribute('type');
  const parts = [tag, id ? `#${id}` : '', cls ? `.${cls}` : ''].join('');
  const tail = ref ? ` ${tag === 'a' ? 'href' : tag === 'img' || tag === 'iframe' ? 'src' : 'attr'}="${clean(ref).slice(0, 80)}"` : '';
  return `${parts}${tail}`.replace(/\s+/g, ' ').trim().slice(0, 140);
}

function hasAriaName(el: HTMLElement, root: HTMLElement): boolean {
  if (clean(el.getAttribute('aria-label'))) return true;
  if (clean(el.getAttribute('title'))) return true;
  const labelledBy = clean(el.getAttribute('aria-labelledby'));
  if (!labelledBy) return false;
  return labelledBy.split(' ').some((id) => clean(root.querySelector(`[id="${id.replace(/"/g, '')}"]`)?.textContent));
}

function isHiddenFromAt(el: HTMLElement): boolean {
  let node: HTMLElement | null = el;
  while (node && node.tagName) {
    if (node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('hidden')) return true;
    node = node.parentNode as HTMLElement | null;
  }
  return false;
}

function accessibleText(el: HTMLElement): string {
  const imgAlt = el
    .querySelectorAll('img[alt], svg title, [aria-label], [title]')
    .map((n) =>
      clean(
        n.tagName?.toLowerCase() === 'title'
          ? n.textContent
          : n.getAttribute('alt') ?? n.getAttribute('aria-label') ?? n.getAttribute('title'),
      ),
    )
    .join(' ');
  return clean(`${clean(el.textContent)} ${imgAlt}`);
}

function isFocusable(el: HTMLElement): boolean {
  const tag = el.tagName?.toLowerCase();
  if (el.getAttribute('tabindex') === '-1') return false;
  if (tag === 'a') return el.hasAttribute('href');
  if (tag === 'button' || tag === 'select' || tag === 'textarea') return !el.hasAttribute('disabled');
  if (tag === 'input') return el.getAttribute('type')?.toLowerCase() !== 'hidden' && !el.hasAttribute('disabled');
  return el.hasAttribute('tabindex');
}

export function checkPageHtml(url: string, html: string): A11yPageResult {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false } });
  for (const el of root.querySelectorAll('template')) el.remove();
  const findings = new Map<string, A11yHtmlFinding>();
  const flag = (ruleId: string, el?: HTMLElement) => {
    const f = findings.get(ruleId) ?? { ruleId, count: 0, examples: [] };
    f.count += 1;
    if (el && f.examples.length < 5) {
      const d = describe(el);
      // Site markup can carry strings (e.g. "todo" classes) the delivery hygiene gate would reject.
      if (!f.examples.includes(d) && !scanClientText(d).length) f.examples.push(d);
    }
    findings.set(ruleId, f);
  };

  const htmlEl = root.querySelector('html');
  const lang = clean(htmlEl?.getAttribute('lang') ?? htmlEl?.getAttribute('xml:lang')) || null;
  if (!lang || !LANG_RE.test(lang)) flag('html-lang', htmlEl ?? undefined);

  const title = clean(root.querySelector('head title')?.textContent ?? root.querySelector('title')?.textContent);
  if (!title) flag('document-title');

  const images = root.querySelectorAll('img');
  for (const img of images) {
    const role = img.getAttribute('role');
    if (role === 'presentation' || role === 'none' || isHiddenFromAt(img)) continue;
    const w = clean(img.getAttribute('width'));
    const h = clean(img.getAttribute('height'));
    // Zero-size spacers and 1×1 tracking pixels are never perceived, so they need no alternative.
    if (w === '0' || h === '0' || (w === '1' && h === '1')) continue;
    if (!img.hasAttribute('alt') && !hasAriaName(img, root)) flag('image-alt', img);
  }

  for (const input of root.querySelectorAll('input[type="image" i]')) {
    if (!clean(input.getAttribute('alt')) && !hasAriaName(input, root)) flag('input-image-alt', input);
  }

  const links = root.querySelectorAll('a[href]');
  for (const a of links) {
    if (isHiddenFromAt(a)) continue;
    const text = accessibleText(a);
    if (!text && !hasAriaName(a, root)) {
      flag('link-name', a);
      continue;
    }
    if (VAGUE_LINK.test(clean(a.textContent).replace(/[.…›»→>]+$/u, '').trim()) && !hasAriaName(a, root)) {
      flag('link-vague', a);
    }
  }

  const buttons = [
    ...root.querySelectorAll('button'),
    ...root.querySelectorAll('[role="button"]').filter((el) => el.tagName?.toLowerCase() !== 'button'),
  ];
  for (const b of buttons) {
    if (isHiddenFromAt(b)) continue;
    if (!accessibleText(b) && !clean(b.getAttribute('value')) && !hasAriaName(b, root)) flag('button-name', b);
  }
  for (const input of root.querySelectorAll('input[type="submit" i], input[type="button" i], input[type="reset" i]')) {
    const type = input.getAttribute('type')?.toLowerCase();
    // Browsers label submit/reset buttons without a value ("Submit"/"Reset"); plain buttons get no name.
    if (type === 'button' && !clean(input.getAttribute('value')) && !hasAriaName(input, root)) flag('button-name', input);
  }

  const labelFor = new Set(
    root
      .querySelectorAll('label[for]')
      .filter((l) => clean(l.textContent))
      .map((l) => clean(l.getAttribute('for'))),
  );
  const fields = root
    .querySelectorAll('input, select, textarea')
    .filter((el) => !/^(hidden|submit|button|reset|image)$/i.test(el.getAttribute('type') ?? ''));
  for (const field of fields) {
    if (isHiddenFromAt(field)) continue;
    const id = clean(field.getAttribute('id'));
    const wrapped = Boolean(field.closest('label') && clean(field.closest('label')!.textContent));
    if ((id && labelFor.has(id)) || wrapped || hasAriaName(field, root)) continue;
    flag('form-label', field);
  }

  const iframes = root.querySelectorAll('iframe');
  for (const f of iframes) {
    if (isHiddenFromAt(f)) continue;
    if (!clean(f.getAttribute('title')) && !clean(f.getAttribute('aria-label'))) flag('frame-title', f);
  }

  const viewport = clean(root.querySelector('meta[name="viewport" i]')?.getAttribute('content')).toLowerCase();
  if (viewport) {
    const maxScale = viewport.match(/maximum-scale\s*=\s*([\d.]+)/);
    if (/user-scalable\s*=\s*(no|0)\b/.test(viewport) || (maxScale && Number(maxScale[1]) < 2)) {
      flag('meta-viewport-zoom');
    }
  }

  const refresh = root.querySelector('meta[http-equiv="refresh" i]');
  if (refresh) {
    const delay = Number.parseInt(clean(refresh.getAttribute('content')), 10);
    if (Number.isFinite(delay) && delay > 0) flag('meta-refresh', refresh);
  }

  for (const media of root.querySelectorAll('video[autoplay], audio[autoplay]')) {
    if (!media.hasAttribute('muted')) flag('autoplay-audio', media);
  }
  for (const video of root.querySelectorAll('video')) {
    if (!video.querySelector('track[kind="captions" i], track[kind="subtitles" i]')) flag('video-captions', video);
  }

  const hasMain = Boolean(root.querySelector('main, [role="main"]'));
  const skipLink = root
    .querySelectorAll('a[href^="#"]')
    .slice(0, 5)
    .some((a) => /skip|zum inhalt|preskoči|aller au contenu|saltar/i.test(clean(a.textContent)));
  if (!hasMain && !skipLink) flag('bypass-blocks');

  for (const table of root.querySelectorAll('table')) {
    const role = table.getAttribute('role');
    if (role === 'presentation' || role === 'none') continue;
    const rows = table.querySelectorAll('tr');
    if (rows.length < 2) continue;
    if (!table.querySelector('th, [role="columnheader"], [role="rowheader"]')) flag('table-headers', table);
  }

  for (const el of root.querySelectorAll('[aria-hidden="true"]')) {
    const focusables = [el, ...el.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')].filter(isFocusable);
    for (const f of focusables) flag('aria-hidden-focus', f);
  }

  for (const el of root.querySelectorAll('[tabindex]')) {
    if (Number.parseInt(el.getAttribute('tabindex') ?? '', 10) > 0) flag('positive-tabindex', el);
  }

  const headings = root.querySelectorAll('h1, h2, h3, h4, h5, h6');
  if (!headings.some((h) => h.tagName.toLowerCase() === 'h1')) flag('heading-missing-h1');
  let prev = 0;
  for (const h of headings) {
    const level = Number(h.tagName.slice(1));
    if (!accessibleText(h)) flag('empty-heading', h);
    if (prev && level > prev + 1) flag('heading-order', h);
    prev = level;
  }

  return {
    url,
    lang,
    hasTitle: Boolean(title),
    elementsChecked: {
      images: images.length,
      links: links.length,
      buttons: buttons.length,
      formFields: fields.length,
      iframes: iframes.length,
      headings: headings.length,
    },
    findings: [...findings.values()],
  };
}

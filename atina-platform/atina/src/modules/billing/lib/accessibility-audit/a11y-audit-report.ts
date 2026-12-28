import type { StructuredDeliverableDoc } from '../../service/deliverable-document-generator.service';
import type { A11yIssue, AccessibilityAuditMeasurement } from './a11y-audit-measurement';
import type { A11yLighthouseResult } from './a11y-lighthouse';

const fmtUtc = (iso: string): string => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
const bullets = (lines: string[]) => lines.map((l) => `- ${l}`).join('\n');
const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};
const pathOf = (url: string): string => {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}` || '/';
  } catch {
    return url;
  }
};

const wcagLabel = (i: Pick<A11yIssue, 'wcag' | 'level'>): string =>
  i.wcag.length ? `WCAG 2.2 ${i.wcag.join(', ')} (level ${i.level})` : 'best practice (not a WCAG failure on its own)';

/** EAA service categories a site in this industry most often falls under; the buyer confirms scope. */
const EAA_SCOPE_HINT: Record<string, string> = {
  ecommerce: 'If you sell to consumers online, the site is an e-commerce service under the EAA.',
  retail: 'If customers can order or pay online, the site is an e-commerce service under the EAA.',
  travel: 'Online booking of passenger transport and selling trips to consumers online are named EAA services.',
  logistics: 'If consumers book or pay for transport online, parts of the site may be EAA services.',
  finance: 'Consumer banking and payment services are named EAA services.',
  finance_accounting: 'Selling services to consumers online can make parts of the site an e-commerce service under the EAA.',
  hospitality: 'Taking paid bookings or orders from consumers online can make the site an e-commerce service under the EAA.',
  media: 'Websites that give access to audiovisual media services and e-books are named EAA services.',
  entertainment: 'Selling tickets to consumers online can make the site an e-commerce service under the EAA.',
  education_training: 'Selling courses to consumers online can make the site an e-commerce service under the EAA.',
  government: 'Public-sector websites fall under the EU Web Accessibility Directive and national rules, which also use WCAG.',
};

function scopeHint(industrySlug: string | null | undefined): string {
  const key = (industrySlug ?? '').trim().toLowerCase().replace(/-/g, '_');
  return (
    EAA_SCOPE_HINT[key] ??
    'Sites that only present services and take enquiries are often outside the EAA list of services, but the same fixes lower legal risk in the US and help every visitor.'
  );
}

function lighthouseSection(runs: A11yLighthouseResult[]): string {
  if (!runs.length) {
    return 'No page could be loaded in a browser, so no browser test ran. Colour contrast and other rendered checks are not reported because they were not measured.';
  }
  const lines: string[] = [];
  for (const r of runs) {
    if (r.status !== 'measured') {
      lines.push(`${pathOf(r.url)}: NOT MEASURED at ${fmtUtc(r.attemptedAt)} — ${r.reason}.`);
      continue;
    }
    lines.push(
      `${pathOf(r.url)}: accessibility score ${r.score ?? 'n/a'}/100, ${r.failures.length} failing rule(s), ${r.passedAudits} passing. Tool: ${r.tool}, ${fmtUtc(r.measuredAt)}.`,
    );
    for (const f of r.failures.slice(0, 8)) {
      lines.push(`   - ${f.title} — ${f.elements} element(s); ${f.wcag.length ? `WCAG ${f.wcag.join(', ')}` : 'best practice'}`);
    }
    if (r.failures.length > 8) lines.push(`   - ...and ${r.failures.length - 8} more in the attached CSV.`);
  }
  lines.push(
    '',
    'The score is Lighthouse’s weighted share of passed automated rules. A score of 100 does not mean the page is accessible: automated rules cover only part of WCAG, so the manual checklist below still applies.',
  );
  return lines.join('\n');
}

function issueLine(i: A11yIssue, n: number): string {
  const where = i.pages.length === 1 ? pathOf(i.pages[0]) : `${i.pages.length} pages (e.g. ${i.pages.slice(0, 3).map(pathOf).join(', ')})`;
  const ex = i.examples.length ? `\n   Elements: ${i.examples.slice(0, 3).join('; ')}` : '';
  return `${n}. [${i.severity.toUpperCase()}] ${i.title} — ${wcagLabel(i)}\n   Found: ${i.occurrences} occurrence(s) on ${where}.\n   Who it affects: ${i.impact}\n   Fix: ${i.fix}${ex}`;
}

function remediationPlan(m: AccessibilityAuditMeasurement, clientName: string): string {
  const high = m.issues.filter((i) => i.severity === 'high');
  const medium = m.issues.filter((i) => i.severity === 'medium');
  const low = m.issues.filter((i) => i.severity === 'low');
  const names = (list: A11yIssue[], fallback: string) => (list.length ? list.map((i) => i.title.toLowerCase()).join('; ') : fallback);
  const baseline = m.lighthouse
    .filter((l) => l.status === 'measured')
    .map((l) => `${pathOf(l.url)} ${l.status === 'measured' ? l.score ?? 'n/a' : ''}`)
    .join(', ');
  return [
    `1. Week 1: fix the high-priority items in the site template, so every page benefits: ${names(high, 'no high-priority items were found; start with the medium list')}.`,
    `2. Week 2: ${names(medium, 'no medium-priority items; move on to the manual checklist')}.`,
    '3. Week 3: work through the manual checklist below with a keyboard and a free screen reader (NVDA on Windows or VoiceOver on Mac/iPhone).',
    `4. Week 4: ${names(low.slice(0, 5), 'tidy remaining best-practice items')}; then publish the accessibility statement.`,
    `5. Re-test: run the same crawl and browser test again and compare. Baseline scores to beat: ${baseline || 'none yet (browser test did not run)'}; ${m.issues.length} issue type(s) today.`,
    '',
    `Milestone: Week 1 — all high-priority template fixes live on ${host(m.intake.siteUrl)}. We do not have access to edit the site for ${clientName}; these are instructions for your web developer or a follow-up order.`,
  ].join('\n');
}

const MANUAL_CHECKLIST = [
  '☐ Keyboard only: reach and use every link, menu, form and button with Tab, Shift+Tab, Enter and Space; nothing traps focus (WCAG 2.1.1, 2.1.2).',
  '☐ Focus is always visible and not hidden behind sticky headers or cookie banners (2.4.7, 2.4.11).',
  '☐ Focus order follows the visual order (2.4.3).',
  '☐ Zoom to 200% and view at 320 px width: no text is cut off and no sideways scrolling is needed (1.4.4, 1.4.10).',
  '☐ Screen reader pass on the home page, a service page and the contact or checkout form (1.3.1, 4.1.2).',
  '☐ Form errors are announced, say what went wrong and how to fix it (3.3.1, 3.3.3).',
  '☐ Videos have accurate captions; audio has a transcript (1.2.1, 1.2.2).',
  '☐ Information is not given by colour alone, e.g. required fields or error states (1.4.1).',
  '☐ Text spacing can be increased without breaking the layout (1.4.12).',
  '☐ Moving content (sliders, tickers) can be paused (2.2.2).',
  '☐ Login and checkout do not rely on puzzles or memory tests (3.3.8).',
  '☐ Downloadable PDFs (menus, price lists, forms) are tagged and readable, or offered as web pages.',
];

export function buildAccessibilityAuditDoc(input: {
  clientName: string;
  industryLabel?: string | null;
  industrySlug?: string | null;
  measurement: AccessibilityAuditMeasurement;
}): StructuredDeliverableDoc {
  const m = input.measurement;
  const counts = { high: 0, medium: 0, low: 0 };
  m.issues.forEach((i) => (counts[i.severity] += 1));
  const measuredRuns = m.lighthouse.filter((l) => l.status === 'measured');
  const totals = m.pages.reduce(
    (acc, p) => {
      acc.images += p.elementsChecked.images;
      acc.links += p.elementsChecked.links;
      acc.buttons += p.elementsChecked.buttons;
      acc.fields += p.elementsChecked.formFields;
      return acc;
    },
    { images: 0, links: 0, buttons: 0, fields: 0 },
  );
  const levelA = m.issues.filter((i) => i.level === 'A');
  const levelAA = m.issues.filter((i) => i.level === 'AA');
  const contrast = m.issues.find((i) => i.id === 'color-contrast');

  const sections: StructuredDeliverableDoc['sections'] = [
    {
      heading: 'Executive summary',
      body: [
        `Website: ${m.intake.siteUrl}${input.industryLabel ? ` (${input.industryLabel})` : ''}. Prepared for ${input.clientName}.`,
        `Tested: ${fmtUtc(m.startedAt)} to ${fmtUtc(m.finishedAt)} against WCAG 2.2 level AA. Every finding below comes from that test run.`,
        '',
        m.crawl.reachable
          ? `We checked ${m.pages.length} page(s) (limit ${m.crawl.pageLimit}${m.crawl.pageLimitReached ? ', more pages exist' : ''}): ${totals.images} images, ${totals.links} links, ${totals.buttons} buttons and ${totals.fields} form fields.`
          : `The site could not be checked: ${m.crawl.error ?? 'no response'}.`,
        measuredRuns.length
          ? `Browser test (Lighthouse with axe-core) on ${measuredRuns.length} key page(s): scores ${measuredRuns.map((r) => `${pathOf(r.url)} ${r.status === 'measured' ? r.score ?? 'n/a' : ''}/100`).join(', ')}.`
          : 'Browser test: NOT MEASURED, so colour contrast and other rendered checks are not reported.',
        `Issue types found: ${counts.high} high, ${counts.medium} medium, ${counts.low} low priority (${levelA.length} at WCAG level A, ${levelAA.length} at level AA).`,
        contrast ? `Text contrast fails on ${contrast.pages.length} tested page(s).` : measuredRuns.length ? 'Text contrast passed on the pages the browser test covered.' : '',
        '',
        m.issues.length
          ? `Fix first:\n${m.issues.slice(0, 3).map((i, n) => `${n + 1}. ${i.title} — ${i.occurrences} occurrence(s)`).join('\n')}`
          : 'No failures were detected by the automated checks. Complete the manual checklist before claiming conformance.',
        '',
        'This is an automated audit with a manual checklist. It is not a certificate of conformance and not legal advice.',
      ]
        .filter((l, idx, arr) => !(l === '' && arr[idx - 1] === ''))
        .join('\n'),
    },
    {
      heading: 'Standard, laws and what this audit covers',
      body: [
        'Standard: WCAG 2.2 level AA (W3C). It includes every WCAG 2.1 AA criterion, which is the level used by the EU harmonised standard EN 301 549.',
        '',
        'Why it matters now:',
        bullets([
          'EU: the European Accessibility Act (Directive 2019/882) applies since 28 June 2025 to named consumer services, including e-commerce, consumer banking, passenger transport booking and e-books. Germany implements it as the BFSG. Micro-enterprises providing services (fewer than 10 staff and at most EUR 2 million turnover or balance sheet) are exempt.',
          'US: lawsuits under the ADA routinely cite WCAG 2.1 AA for business websites.',
          `For this site: ${scopeHint(input.industrySlug)}`,
        ]),
        '',
        'Covered: the automated checks listed in the method section, run on the pages above, plus a browser test on key pages.',
        'Not covered: manual testing with assistive technology, native mobile apps, PDF documents, content behind a login, and third-party widgets loaded after the page (chat, booking, payment). Whether the EAA or ADA applies to your business is a legal question; ask your lawyer.',
      ].join('\n'),
    },
    {
      heading: 'Browser test results (Lighthouse accessibility)',
      body: lighthouseSection(m.lighthouse),
    },
    {
      heading: 'Prioritized fix list',
      body: m.issues.length
        ? m.issues.map((i, n) => issueLine(i, n + 1)).join('\n\n')
        : `No failures were detected on the ${m.pages.length} checked page(s) by the automated checks in the method section. Keep this baseline by re-testing after design changes, and complete the manual checklist.`,
    },
    {
      heading: 'Page-by-page results',
      body: m.pages.length
        ? [
            'Issue types found on each checked page (details per element in the attached CSV):',
            bullets(
              m.pages.slice(0, 25).map((p) => {
                const ids = p.findings.map((f) => f.ruleId);
                return `${pathOf(p.url)} — ${ids.length ? `${ids.length} issue type(s): ${ids.slice(0, 6).join(', ')}${ids.length > 6 ? ', ...' : ''}` : 'no automated failures'}; lang ${p.lang ?? 'missing'}`;
              }),
            ),
          ].join('\n')
        : 'No page could be checked, so there are no page results.',
    },
    {
      heading: 'Manual checklist (what automated tests cannot decide)',
      body: [
        'Automated tools find only part of the barriers people meet. These checks need a person; tick each one after testing the home page, a key service or product page, and the contact or checkout form:',
        ...MANUAL_CHECKLIST,
      ].join('\n'),
    },
    { heading: 'Remediation plan', body: remediationPlan(m, input.clientName) },
    {
      heading: 'Accessibility statement',
      body: [
        'The EAA asks service providers to publish how their service meets the accessibility requirements; in Germany this is the "Erklärung zur Barrierefreiheit". A draft built from this audit is attached (accessibility-statement-draft.md).',
        'Before publishing it: complete the manual checklist, fix or list the remaining known issues, add a contact address for accessibility feedback, and name the market surveillance authority for your country.',
        'Publish it on a page linked from every footer, and update it after each re-test.',
      ].join('\n'),
    },
    {
      heading: 'Method and data sources',
      body: [
        `Crawler: our own crawler (user agent "OmniSEOAudit/1.0"), same host only, breadth-first from the home page plus sitemap URLs, up to ${m.crawl.pageLimit} pages and 3 links deep, respecting robots.txt. ${m.crawl.pagesFetched} URL(s) fetched.`,
        'HTML checks on every checked page: page language, page title, image text alternatives, image buttons, link names, vague link text, button names, form labels, frame titles, zoom blocking, timed refresh, autoplaying sound, video captions tracks, main landmark or skip link, data-table headers, hidden focusable elements, custom tab order, headings.',
        `Browser test: ${measuredRuns.length ? measuredRuns.map((r) => (r.status === 'measured' ? `${r.tool} on ${pathOf(r.url)}` : '')).join('; ') : 'not measured'}. It runs the axe-core rules in a real browser, which adds colour contrast, ARIA validity, tap target size and lists.`,
        'Attached files: issues CSV (one row per issue per page), raw measurements JSON (every value in this PDF) and the accessibility statement draft.',
      ].join('\n'),
    },
  ];

  return {
    title: `Accessibility audit (WCAG 2.2 AA) — ${host(m.intake.siteUrl)}`,
    subtitle: `${input.clientName} · tested ${fmtUtc(m.startedAt)}`,
    sections,
  };
}

/** Draft for the buyer to complete; the open fields are named in plain words, not placeholders. */
export function buildAccessibilityStatementDraft(input: {
  clientName: string;
  measurement: AccessibilityAuditMeasurement;
}): string {
  const m = input.measurement;
  const known = m.issues.filter((i) => i.level !== 'best-practice');
  const status = known.length ? 'partially conformant' : 'conformant according to the automated checks (confirm with the manual checklist)';
  return [
    `# Accessibility statement — ${host(m.intake.siteUrl)}`,
    '',
    `${input.clientName} wants ${m.intake.siteUrl} to be usable by everyone, including people who use screen readers, keyboards, magnification or captions.`,
    '',
    '## Standard',
    'We aim to meet WCAG 2.2 level AA, which includes the WCAG 2.1 AA requirements of EN 301 549.',
    '',
    '## Conformance status',
    `Based on an audit on ${m.startedAt.slice(0, 10)}, this website is ${status}.`,
    '',
    '## Known limitations',
    known.length
      ? known.map((i) => `- ${i.title} (WCAG ${i.wcag.join(', ')}). We are fixing this; planned date: fill in.`).join('\n')
      : '- No known failures from the automated audit. Manual testing: fill in the date it was completed.',
    '',
    '## How we tested',
    `Automated checks on ${m.pages.length} page(s) and a browser test with Lighthouse (axe-core), plus a manual checklist. Last reviewed: ${m.startedAt.slice(0, 10)}.`,
    '',
    '## Feedback and contact',
    'If you meet a barrier on this site, tell us and we will provide the information in another way.',
    '- Email for accessibility feedback: fill in',
    '- Phone: fill in',
    '- We reply within: fill in (for example 5 working days)',
    '',
    '## Enforcement',
    'If you are not satisfied with our reply, you can contact the market surveillance authority responsible for accessibility in your country: fill in the authority name and website.',
    '',
  ].join('\n');
}

/** Returned when the order has no website URL: nothing was tested, and the order must not pass QA. */
export function buildAccessibilityAuditIntakeMissingDoc(clientName: string): StructuredDeliverableDoc {
  return {
    title: 'Accessibility audit — website URL needed',
    subtitle: clientName,
    sections: [
      {
        heading: 'Status',
        body: 'This order has no website URL, so no page was tested and this document contains no findings. Reply with the site URL and we will run the audit.',
      },
    ],
  };
}

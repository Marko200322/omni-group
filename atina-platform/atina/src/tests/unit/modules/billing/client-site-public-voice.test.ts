const mockAi: {
  configured: boolean;
  content: string;
  calls: Array<{ messages: Array<{ role: string; content: string }> }>;
} = { configured: false, content: '', calls: [] };

jest.mock('../../../../integrations', () => ({
  getAiClient: () => ({
    isConfigured: () => mockAi.configured,
    chatCompletions: async (req: { messages: Array<{ role: string; content: string }> }) => {
      mockAi.calls.push(req);
      return { content: mockAi.content };
    },
  }),
}));

import { listFullPackageCatalog } from '../../../../modules/billing/lib/deliverable-catalog';
import { resolveBaseDeliverableId } from '../../../../modules/billing/lib/industry-package-id';
import { buildOrderIdentity } from '../../../../modules/billing/lib/order-identity';
import { getIndustryCategory } from '../../../../modules/billing/lib/category-pricing';
import { resolveVerticalDeliveryPack } from '../../../../modules/autonomy-loop/lib/vertical-delivery-resolver';
import {
  normalizeCategorySlug,
  resolveVerticalSlug,
} from '../../../../shared/industry/industry-catalog';
import {
  DeliverableContentGeneratorService,
  assessGeneratedSiteQuality,
  englishNicheLabel,
  type GeneratedSitePage,
} from '../../../../modules/billing/service/deliverable-content-generator.service';

/** Mirrors website.handler verticalContext so the niche label matches production. */
function verticalContext(industryCategory: string) {
  const raw = industryCategory.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-') || 'professional';
  const resolved = resolveVerticalSlug(raw);
  if (resolved) {
    return resolveVerticalDeliveryPack({
      slug: resolved.verticalSlug,
      category: resolved.category,
      subtype: resolved.subtype,
      name: resolved.name,
    });
  }
  const category = normalizeCategorySlug(raw);
  const meta = getIndustryCategory(category);
  return resolveVerticalDeliveryPack({
    slug: meta?.slug ?? category,
    category: meta?.slug ?? category,
    subtype: null,
    name: meta?.name ?? category.replace(/_/g, ' '),
  });
}

const SITE_BASE_IDS = new Set([
  'landing',
  'website-business',
  'website-ecommerce',
  'white-label-setup',
  'bundle-portal-presence',
  'bundle-sales-launch',
]);

function pageDeliverableFor(baseId: string): 'landing' | 'website-business' | 'website-ecommerce' {
  return baseId === 'website-business' || baseId === 'website-ecommerce' ? baseId : 'landing';
}

const FORBIDDEN_ANYWHERE: Array<string | RegExp> = [
  'demo clone',
  'invoice trail',
  'ORD-',
  'boring in the best way',
  '— Founder',
  '— Operations lead',
  '— Studio manager',
  'Live preview URL',
  'live URL',
  'Live landing URL',
  'live site you can share',
  'handoff pack',
  'Delivery scope',
  'not tool licenses',
  'agency template',
  'Is this a template',
  'CONFIGURATION REQUIRED',
  'Stripe',
  'when enabled',
  /led by /i,
  /platform resale|not (medical|legal|financial) advice|Portal, (landing|audit)/i,
  /"[^"\n]{12,}"\s*—\s*\w/,
];

/** Omni's own billing wording; finance businesses may still sell invoicing services. */
const FORBIDDEN_OFF_SHOP: RegExp[] = [/invoices in EUR/i, /invoice \//i, /payment reference/i, /bank transfer/i];

function leaksIn(pages: GeneratedSitePage[], brand: string, hasShop: boolean): string[] {
  const hits: string[] = [];
  const builtSelf = `${brand} built ${brand}`.toLowerCase();
  for (const p of pages) {
    const text = `${p.title}\n${p.body}`;
    for (const f of FORBIDDEN_ANYWHERE) {
      if (typeof f === 'string' ? text.includes(f) : f.test(text)) hits.push(`${p.slug}:${String(f)}`);
    }
    if (text.toLowerCase().includes(builtSelf)) hits.push(`${p.slug}:built-self`);
    const ordersExplainedHere = hasShop && ['shop', 'faq'].includes(p.slug);
    if (!ordersExplainedHere && p.kind !== 'shop') {
      for (const f of FORBIDDEN_OFF_SHOP) {
        if (f.test(text)) hits.push(`${p.slug}:${String(f)}`);
      }
    }
  }
  return hits;
}

describe('client site pages speak for the buyer, not for Omni', () => {
  const svc = new DeliverableContentGeneratorService();
  const brand = 'Bramwell & Oake';

  beforeEach(() => {
    mockAi.configured = false;
    mockAi.content = '';
    mockAi.calls = [];
  });

  it('every site package × industry fallback is client-voiced, order-free, and passes QA', async () => {
    const combos = listFullPackageCatalog().filter((pkg) =>
      SITE_BASE_IDS.has(pkg.baseDeliverableId ?? resolveBaseDeliverableId(pkg.id)),
    );
    expect(combos.length).toBe(300);

    const failures: string[] = [];
    for (const pkg of combos) {
      const baseId = pkg.baseDeliverableId ?? resolveBaseDeliverableId(pkg.id);
      const industry = pkg.industrySlug ?? 'professional';
      const deliverableId = pageDeliverableFor(baseId);
      const pack = verticalContext(industry);
      const order = buildOrderIdentity(`pay-${industry}-${baseId}`.slice(0, 36), `job-${baseId}`);
      const pages = await svc.generateWebsitePages({
        deliverableId,
        title: brand,
        clientName: brand,
        industryCategory: industry,
        verticalPack: pack,
        generationHints: { orderIdentity: order },
      });

      const tag = `${pkg.id}`;
      const leaks = leaksIn(pages, brand, deliverableId === 'website-ecommerce');
      if (leaks.length) failures.push(`${tag} leaks ${leaks.join(', ')}`);
      const blob = pages.map((p) => `${p.title}\n${p.body}`).join('\n');
      if (blob.includes(order.shortRef) || blob.includes(order.paymentId)) failures.push(`${tag} order ref`);

      const niche = englishNicheLabel({ verticalPack: pack, industryCategory: industry }).toLowerCase();
      const home = pages.find((p) => p.kind === 'home' || p.slug === 'home');
      if (!home?.body.toLowerCase().includes(niche)) failures.push(`${tag} home missing niche "${niche}"`);

      const aq = assessGeneratedSiteQuality({ pages, brandName: brand, deliverableId });
      if (!aq.ok) failures.push(`${tag} QA thin=${aq.thinPages.join(',')} brandInHome=${aq.brandInHome}`);

      if (deliverableId === 'website-business') {
        const testimonials = pages.find((p) => p.slug === 'testimonials');
        if (!testimonials) failures.push(`${tag} testimonials page missing`);
        else if (!/ask/i.test(testimonials.body) || /"/.test(testimonials.body)) {
          failures.push(`${tag} testimonials not honest`);
        }
      }
    }
    expect(failures).toEqual([]);
  }, 180000);

  it('never repeats the brand as its own founder or leader', async () => {
    const pages = await svc.generateWebsitePages({
      deliverableId: 'website-business',
      title: brand,
      clientName: brand,
      industryCategory: 'admin_support',
    });
    const about = pages.find((p) => p.slug === 'about');
    const team = pages.find((p) => p.slug === 'team');
    expect(about?.body).not.toContain(`${brand} built ${brand}`);
    expect(team?.body).not.toMatch(/led by/i);
    expect(team?.body).toContain(`The ${brand} team`);
  });

  it('keeps bank-transfer ordering instructions on e-commerce shop and FAQ pages', async () => {
    const pages = await svc.generateWebsitePages({
      deliverableId: 'website-ecommerce',
      title: 'Harbor Goods',
      clientName: 'Harbor Goods',
      industryCategory: 'ecommerce',
    });
    const shop = pages.find((p) => p.slug === 'shop');
    expect(shop?.body).toMatch(/bank transfer/i);
    expect(shop?.body).toMatch(/payment reference/i);
    const faq = pages.find((p) => p.slug === 'faq');
    expect(faq?.body).toMatch(/shop order/i);
  });

  it('scrubs order data from AI pages and keeps it out of the AI prompt', async () => {
    const order = buildOrderIdentity('pay-ai-scrub-7777', 'job-ai-scrub');
    const filler = 'We help local teams with clear plans, honest timelines, and friendly support. '.repeat(6);
    mockAi.configured = true;
    mockAi.content = JSON.stringify({
      pages: [
        {
          slug: 'home',
          title: `${brand} · ${order.shortRef}`,
          kind: 'home',
          body: `# ${brand}\n\n${filler}\n\nReference ${order.shortRef} for this build.\n\n## Delivery scope\nOrder **${order.shortRef}** for **${brand}** — tied to payment ${order.paymentId}.\n\n## Next step\nCall ${brand} today.`,
        },
      ],
    });

    const pages = await svc.generateWebsitePages({
      deliverableId: 'landing',
      title: brand,
      clientName: brand,
      industryCategory: 'admin_support',
      generationHints: { orderIdentity: order },
    });

    expect(mockAi.calls).toHaveLength(1);
    const home = pages.find((p) => p.slug === 'home');
    expect(home?.body).toContain(filler.trim());
    expect(home?.body).toContain('## Next step');
    expect(`${home?.title}\n${home?.body}`).not.toMatch(/ORD-|Delivery scope|pay-ai-scrub/);
    expect(home?.title).toBe(brand);

    const userMsg = mockAi.calls[0]!.messages.find((m) => m.role === 'user')!.content;
    expect(userMsg).not.toContain(order.shortRef);
    expect(userMsg).not.toContain(order.paymentId);
    const systemMsg = mockAi.calls[0]!.messages.find((m) => m.role === 'system')!.content;
    expect(systemMsg).toMatch(/do not invent testimonials/i);
  });
});

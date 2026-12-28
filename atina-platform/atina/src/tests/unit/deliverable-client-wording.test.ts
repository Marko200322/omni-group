jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

import { DeliverableDocumentGeneratorService } from '../../modules/billing/service/deliverable-document-generator.service';
import { injectProblemsCoveredSection } from '../../modules/billing/lib/deliverable-handlers/artifact-helpers';
import { LEGACY_SMB_DELIVERY_PROFILES } from '../../modules/autonomy-loop/lib/vertical-delivery-profiles';
import { INDUSTRY_CATEGORIES, LEGACY_SMB_INDUSTRY_CATEGORIES } from '../../modules/billing/lib/category-pricing';
import { bindDocToOrder, buildOrderIdentity, docBodyBlob } from '../../modules/billing/lib/order-identity';
import { withCustomScopedScopeCap } from '../../modules/billing/lib/deliverable-handlers/consulting-doc.handler';
import { toClientDocumentPack } from '../../modules/billing/lib/client-document-pack';
import { resolveIndustryDocumentSubstance } from '../../modules/billing/lib/industry-document-substance';
import { resolveVerticalDeliveryPack } from '../../modules/autonomy-loop/lib/vertical-delivery-resolver';
import { renderPipelineWorkspaceMarkdown, buildSequenceTemplates } from '../../modules/billing/lib/lead-gen-ops-pack';
import type { StructuredDeliverableDoc } from '../../modules/billing/service/deliverable-document-generator.service';

const INTERNAL_PHRASES = [
  /OmniTrix/i,
  /do not oversell/i,
  /Honesty boundaries/i,
  /Modules referenced/i,
  /Industry hooks to mention/i,
  /\bHonesty:/,
  /Honesty rule/i,
  /System Admin/,
  /value thesis/i,
  /domain tokens/i,
  /\w+ honesty:/i,
  /Same delivery as|Alias of/,
  /target 5–10/,
];

function docText(doc: { title: string; subtitle?: string; sections: { heading: string; body: string }[] }) {
  return [doc.title, doc.subtitle ?? '', ...doc.sections.map((s) => `${s.heading}\n${s.body}`)].join('\n');
}

describe('client-facing wording in delivered packs', () => {
  const docs = new DeliverableDocumentGeneratorService();

  it('legacy SMB industries use the English industry name in hooks and keywords', () => {
    for (const meta of LEGACY_SMB_INDUSTRY_CATEGORIES) {
      const profile = LEGACY_SMB_DELIVERY_PROFILES[meta.slug];
      if (meta.name === meta.nameSr || !profile.outreachHooks[0]?.startsWith('Turnkey delivery for')) continue;
      const printed = [...profile.outreachHooks, ...profile.baseKeywords, ...profile.researchFocus].join(' | ');
      expect(printed).toContain(`Turnkey delivery for ${meta.name}`);
      const serbian = new RegExp(`(^|[^\\p{L}])${meta.nameSr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'iu');
      expect(printed).not.toMatch(serbian);
    }
  });

  it('problems section reads as client copy, not an internal gate note', () => {
    const doc = injectProblemsCoveredSection(
      { title: 'Audit', sections: [{ heading: 'Summary', body: 'x' }] },
      'audit',
      'fitness',
    );
    const body = doc.sections[0].body;
    expect(doc.sections[0].heading).toBe('Problems this package addresses');
    expect(body).toMatch(/^The \d+ problems this pack works through for Fitness:/);
    expect(body).not.toMatch(/OmniTrix|× industry|target 5/);
  });

  it.each(['quick', 'full', 'custom'] as const)('setup-%s pack has no internal seller notes', async (tier) => {
    const doc = await docs.generateSetupPack({ tier, clientName: 'Buyer GmbH', industryCategory: 'professional' });
    const text = docText(doc);
    for (const re of INTERNAL_PHRASES) expect(text).not.toMatch(re);
    expect(text).not.toContain('Profesionalne usluge');
  });

  it('SEO, email and reputation packs drop the generic CRM/lead-gen value thesis', async () => {
    const packs = await Promise.all([
      docs.generateSeoAuditReport({ clientName: 'Buyer GmbH', industryCategory: 'hospitality' }),
      docs.generateEmailMarketingPack({ clientName: 'Buyer GmbH', industryCategory: 'hospitality' }),
      docs.generateReputationManagementPack({ clientName: 'Buyer GmbH', industryCategory: 'hospitality' }),
    ]);
    for (const doc of packs) {
      const text = docText(doc);
      expect(text).not.toMatch(/Industry context: End-to-end delivery/);
      for (const re of INTERNAL_PHRASES) expect(text).not.toMatch(re);
    }
  });

  it('SEO pack does not claim measured Core Web Vitals values it does not contain', async () => {
    const doc = await docs.generateSeoAuditReport({ clientName: 'Buyer GmbH', industryCategory: 'hospitality' });
    const text = docText(doc);
    expect(text).not.toMatch(/includes current value/i);
    expect(text).toMatch(/record the current value/i);
  });

  it('site handoff, white-label pack and order scope carry no internal QA or operator notes', async () => {
    const site = await docs.generateSiteDeliveryPack({
      deliverableId: 'landing',
      clientName: 'Buyer GmbH',
      industryCategory: 'retail',
      publicUrl: '/sites/buyer-gmbh',
      absoluteUrl: 'https://omnigrouptech.com/sites/buyer-gmbh',
    });
    const whiteLabel = await docs.generateWhiteLabelPack({ clientName: 'Buyer GmbH', industryCategory: 'retail' });
    const bound = bindDocToOrder(site, buildOrderIdentity('76c01c9c-92cc-4c3c-b3a6-554e4ca6470a', 'job-1ddc'), 'Buyer GmbH');
    for (const doc of [site, whiteLabel, bound]) {
      const text = docText(doc);
      for (const re of INTERNAL_PHRASES) expect(text).not.toMatch(re);
    }
    expect(docText(bound)).toContain('Order delivery scope');
    expect(docText(bound)).not.toMatch(/rediscover against this order/);
    expect(docText(bound)).not.toMatch(/76c01c9c|job-1ddc|since the last engagement|Payment id/);
  });

  it.each(['legal', 'finance'])('audit for %s has no Serbian alias or seller positioning labels', async (industry) => {
    const doc = await docs.generateAuditReport({ clientName: 'Buyer GmbH', industryCategory: industry });
    const text = docText(doc);
    for (const re of INTERNAL_PHRASES) expect(text).not.toMatch(re);
    expect(text).not.toMatch(/Pravne usluge|Finansije/);
  });

  it('integration guide and the custom-scoped scope cap read as client copy', async () => {
    const guide = await docs.generateIntegrationGuide({ clientName: 'Buyer GmbH', industryCategory: 'professional' });
    const scoped = withCustomScopedScopeCap(guide, 'Buyer GmbH');
    for (const doc of [guide, scoped]) {
      const text = docText(doc);
      for (const re of INTERNAL_PHRASES) expect(text).not.toMatch(re);
    }
    expect(scoped.sections[0].heading).toBe('Scope cap & exclusions');
    expect(scoped.sections[0].body).toMatch(/one bounded workflow or one connector map for Buyer GmbH/);
    expect(scoped.sections[0].body).toMatch(/penetration test/);
    expect(scoped.sections).toHaveLength(guide.sections.length + 1);
  });
});

/** Wording from Omni's internal factory pipeline that must never reach a client document. */
const INTERNAL_MARKERS: Array<[string, RegExp]> = [
  ['factory quality gate', /research_data|TAM \+ competition|Dynamic pricing quote|verticalSlug|\(domain warmup\)|before client delivery/i],
  ['factory wording', /deterministic baseline|research lenses|Quality gates used|Outreach hooks validated|vertical pack\b/i],
  ['resale positioning', /no platform resale|only finished output/i],
  ['internal module slug', /\((?:client-hunter|titanis|craftor|validator|scraper|proxy-rotation|omnitube|template-engine|deal-offer|ai-rag|ai-memory)\)/],
  ['internal step', /Titanis|Proxy warm-?up|Scrape competitors/i],
  ['env var', /\b[A-Z][A-Z0-9]+_[A-Z0-9_]*\*|\bMARKETING_ADS_LIVE_SYNC\b|\bLINKEDIN_ADS_/],
  ['honesty note', /\b(?:channel|avatar|runbook &) honesty\b|truthfully|no invented|never invented/i],
  ['upsell note', /\bupsell path\b/i],
  ['admin-only instruction', /payment from Admin/i],
  ['catalog price', /€\s?\d[\d,.]*\s*(?:one-time|per month|\/mo)/i],
];

function markerHits(doc: StructuredDeliverableDoc): string[] {
  const text = docText(doc);
  return INTERNAL_MARKERS.filter(([, re]) => re.test(text)).map(([name, re]) => `${name}: ${text.match(re)?.[0]}`);
}

describe('client wording across all 50 checkout industries', () => {
  const docs = new DeliverableDocumentGeneratorService();
  const industries = INDUSTRY_CATEGORIES.map((c) => c.slug);

  it('covers all 50 checkout industries', () => {
    expect(industries).toHaveLength(50);
  });

  it('maps the factory vertical pack to client-facing labels', () => {
    for (const slug of industries) {
      const raw = resolveVerticalDeliveryPack({ slug, category: slug, name: slug });
      const pack = toClientDocumentPack(raw, resolveIndustryDocumentSubstance(slug));
      const blob = JSON.stringify({
        valueProp: pack.valueProp,
        gates: pack.qualityGates,
        steps: pack.workflowSteps,
        modules: pack.coreModules,
        focus: pack.researchFocus,
        hooks: pack.outreachHooks,
      });
      expect(blob).not.toMatch(/no platform resale|research_data|verticalSlug|\(domain warmup\)|client-hunter|titanis|proxy|craftor/i);
      expect(pack.qualityGates.length).toBeGreaterThanOrEqual(5);
      expect(pack.researchFocus.length).toBeGreaterThanOrEqual(3);
      expect(pack.workflowSteps.length).toBeGreaterThan(0);
    }
  });

  const generators: Array<[string, (industry: string) => Promise<StructuredDeliverableDoc>]> = [
    ['audit', (i) => docs.generateAuditReport({ clientName: 'Northwind Studio', industryCategory: i })],
    ['workflow-design', (i) => docs.generateWorkflowDesign({ clientName: 'Northwind Studio', industryCategory: i })],
    ['integration', (i) => docs.generateIntegrationGuide({ clientName: 'Northwind Studio', industryCategory: i })],
    ['setup-quick', (i) => docs.generateSetupPack({ tier: 'quick', clientName: 'Northwind Studio', industryCategory: i })],
    ['setup-full', (i) => docs.generateSetupPack({ tier: 'full', clientName: 'Northwind Studio', industryCategory: i })],
    ['setup-custom', (i) => docs.generateSetupPack({ tier: 'custom', clientName: 'Northwind Studio', industryCategory: i })],
    ['sales-enablement', (i) => docs.generateSalesEnablement({ clientName: 'Northwind Studio', industryCategory: i })],
    ['white-label-setup', (i) => docs.generateWhiteLabelPack({ clientName: 'Northwind Studio', industryCategory: i })],
    ['email-marketing', (i) => docs.generateEmailMarketingPack({ clientName: 'Northwind Studio', industryCategory: i })],
    ['reputation-management', (i) => docs.generateReputationManagementPack({ clientName: 'Northwind Studio', industryCategory: i })],
    ['vertical-package', (i) => docs.generateVerticalPackBrief({ clientName: 'Northwind Studio', industryCategory: i })],
    ['site-delivery', (i) =>
      docs.generateSiteDeliveryPack({
        deliverableId: 'landing',
        clientName: 'Northwind Studio',
        industryCategory: i,
        publicUrl: '/sites/northwind',
        absoluteUrl: 'https://omnigrouptech.com/sites/northwind',
      })],
    ...(['support-priority', 'support-dedicated', 'lead-gen-retainer', 'ai-support-retainer'] as const).map(
      (id) =>
        [
          id,
          (i: string) => docs.generateRetainerWelcome({ deliverableId: id, clientName: 'Northwind Studio', industryCategory: i }),
        ] as [string, (industry: string) => Promise<StructuredDeliverableDoc>],
    ),
  ];

  it.each(generators)('%s fallback has no internal factory wording in any industry', async (_id, generate) => {
    const failures: string[] = [];
    for (const industry of industries) {
      const hits = markerHits(await generate(industry));
      if (hits.length) failures.push(`${industry}: ${hits.join('; ')}`);
    }
    expect(failures).toEqual([]);
  });

  it('retainer welcome describes the package in client wording, not the internal catalog note', async () => {
    const doc = await docs.generateRetainerWelcome({
      deliverableId: 'lead-gen-retainer',
      clientName: 'Northwind Studio',
      industryCategory: 'admin_support',
    });
    expect(docBodyBlob(doc)).not.toMatch(/PRODUCT\/SERVICE:|not report-only/);
  });

  it.each([
    ['support-priority', /within 24 hours/],
    ['support-dedicated', /within 8 hours/],
    ['ai-support-retainer', /knowledge base/],
  ] as const)('%s welcome plans support work, not the vertical sales workflow', async (id, promise) => {
    const failures: string[] = [];
    for (const industry of industries) {
      const blob = docBodyBlob(
        await docs.generateRetainerWelcome({ deliverableId: id, clientName: 'Northwind Studio', industryCategory: industry }),
      );
      if (/Pipeline snapshot|find matching prospects|Outbound messages reviewed/i.test(blob) || !promise.test(blob)) {
        failures.push(industry);
      }
    }
    expect(failures).toEqual([]);
  });

  it.each(industries)('lead-gen workspace for %s has readable channel status and no factory hooks', (slug) => {
    const pack = resolveVerticalDeliveryPack({ slug, category: slug, name: slug });
    const md = renderPipelineWorkspaceMarkdown({
      clientName: 'Northwind Studio',
      pack,
      mode: 'kickoff_pack_only',
      channelStatuses: [
        { channel: 'linkedin', status: 'NOT CONNECTED', detail: 'LINKEDIN_ADS_* incomplete or missing (CONFIGURATION REQUIRED)' },
        { channel: 'apollo', status: 'NOT CONNECTED', detail: 'APOLLO_API_KEY missing' },
      ],
      leadsGenerated: 0,
      generatedAt: '2027-01-15T09:00:00.000Z',
    });
    expect(md).not.toMatch(/[A-Z]+_[A-Z_]*\*|APOLLO_API_KEY|no platform resale|Turnkey delivery|kickoff_pack_only|Honesty/);
    expect(md).toContain('LinkedIn Ads account not connected yet (CONFIGURATION REQUIRED)');
    for (const seq of buildSequenceTemplates(pack)) expect(seq.body.length).toBeGreaterThan(20);
  });
});

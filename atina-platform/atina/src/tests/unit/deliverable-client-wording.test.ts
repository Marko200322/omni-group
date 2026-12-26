jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

import { DeliverableDocumentGeneratorService } from '../../modules/billing/service/deliverable-document-generator.service';
import { injectProblemsCoveredSection } from '../../modules/billing/lib/deliverable-handlers/artifact-helpers';
import { LEGACY_SMB_DELIVERY_PROFILES } from '../../modules/autonomy-loop/lib/vertical-delivery-profiles';
import { LEGACY_SMB_INDUSTRY_CATEGORIES } from '../../modules/billing/lib/category-pricing';
import { bindDocToOrder, buildOrderIdentity } from '../../modules/billing/lib/order-identity';
import { withCustomScopedScopeCap } from '../../modules/billing/lib/deliverable-handlers/consulting-doc.handler';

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

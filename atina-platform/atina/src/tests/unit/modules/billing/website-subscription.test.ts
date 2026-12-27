jest.mock('../../../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

jest.mock('../../../../modules/autonomy-loop/service/autonomy-orchestrator.service', () => ({
  AutonomyOrchestratorService: class AutonomyOrchestratorServiceStub {},
}));

import { getBaseDeliverable } from '../../../../modules/billing/lib/base-deliverable-catalog';
import { INDUSTRY_CATEGORIES } from '../../../../modules/billing/lib/category-pricing';
import { applyCountryPriceIndex } from '../../../../modules/billing/lib/country-pricing';
import { getAcceptanceContract } from '../../../../modules/billing/lib/deliverable-acceptance-contract';
import { listFullPackageCatalog } from '../../../../modules/billing/lib/deliverable-catalog';
import { resolveDeliverableFulfillmentHandler } from '../../../../modules/billing/lib/deliverable-handlers/registry';
import {
  DOC_SUBSTANCE_THRESHOLDS,
  assessDocumentQuality,
  documentSubstancePasses,
  injectProblemsCoveredSection,
} from '../../../../modules/billing/lib/deliverable-handlers/artifact-helpers';
import { SERVICE_COMPANION_IDS } from '../../../../modules/billing/lib/deliverable-handlers/commercial-companion';
import { runFulfillmentQualityChecklist } from '../../../../modules/billing/lib/fulfillment-quality-checklist';
import { industryBuyerPainsForPackage } from '../../../../modules/billing/lib/industry-buyer-pains';
import { buildOrderIdentity, docBodyBlob } from '../../../../modules/billing/lib/order-identity';
import { getPackageAnchorEur, getPackageDeliverySpec } from '../../../../modules/billing/lib/package-delivery-spec';
import { PACKAGE_PROBLEM_SPECS } from '../../../../modules/billing/lib/package-industry-problems';
import { scanClientText } from '../../../../modules/billing/lib/client-text-hygiene';
import { getMaintenanceTiersForPackage } from '../../../../modules/billing/lib/package-maintenance-tiers';
import { DeliverableDocumentGeneratorService } from '../../../../modules/billing/service/deliverable-document-generator.service';
import {
  DeliverableContentGeneratorService,
  assessGeneratedSiteQuality,
} from '../../../../modules/billing/service/deliverable-content-generator.service';
import type { FulfillmentResult } from '../../../../modules/billing/lib/deliverable-handlers/types';

const ID = 'website-subscription';

/** Extra rules of the package x industry audit scorer (beyond client_text_hygiene). */
const CATALOG_PRICE = /€\s?\d[\d,.]*\s*(?:one-time|per month)/;
const ORDER_LEAK = /Payment id: `?[0-9a-f]{8}-|Fulfillment job: `?[0-9a-f]{8}-|since the last engagement|for payment [0-9a-f]{8}/;
const NON_ISO_DATE =
  /\b\d{1,2}[./]\d{1,2}[./]\d{4}\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b/;
const SITE_OMNI_VOICE =
  /not a reusable demo clone|EUR invoice trail|Live landing URL you can share|Why we publish live URLs|Stripe Connect|CONFIGURATION REQUIRED/i;

describe('website-subscription package', () => {
  it('is a monthly growth package at €99 with spec, contract, problems, handler and companion', () => {
    const base = getBaseDeliverable(ID);
    expect(base?.billing).toBe('monthly');
    expect(base?.anchorEur).toBe(99);
    expect(getPackageDeliverySpec(ID)?.anchorByPhase.M6).toBe(99);
    expect(getAcceptanceContract(ID)?.billing).toBe('monthly');
    expect(getAcceptanceContract(ID)?.criteria.map((c) => c.id)).toEqual(
      expect.arrayContaining(['public_url', 'page_count', 'kickoff_ticket', 'service_companion', 'custom_domain_setup']),
    );
    const problems = PACKAGE_PROBLEM_SPECS[ID]!;
    expect(1 + problems.secondaryProblems.length).toBeGreaterThanOrEqual(5);
    expect(1 + problems.secondaryProblems.length).toBeLessThanOrEqual(10);
    expect(SERVICE_COMPANION_IDS.has(ID)).toBe(true);
    expect(resolveDeliverableFulfillmentHandler(`${ID}__dental`)).toBeTruthy();
    expect(getMaintenanceTiersForPackage(ID, 'monthly')).toBeNull();
  });

  it('prices €79–119 across all 50 industries (multiplier capped 0.8–1.2×) and applies the country index', () => {
    const skus = listFullPackageCatalog().filter((d) => d.baseDeliverableId === ID);
    expect(skus).toHaveLength(INDUSTRY_CATEGORIES.length);
    const prices = skus.map((d) => getPackageAnchorEur(d.id));
    expect(Math.min(...prices)).toBeGreaterThanOrEqual(79);
    expect(Math.max(...prices)).toBeLessThanOrEqual(119);
    expect(applyCountryPriceIndex(99, 'RS')).toBe(45);
    expect(applyCountryPriceIndex(99, 'DE')).toBe(99);
  });

  it('is offered wherever a business-website pain exists (49 of 50 industries; shops map to e-commerce)', () => {
    let covered = 0;
    for (const cat of INDUSTRY_CATEGORIES) {
      const business = industryBuyerPainsForPackage(cat.slug, 'website-business');
      const subscription = industryBuyerPainsForPackage(cat.slug, ID);
      expect({ slug: cat.slug, missing: business.filter((p) => !subscription.includes(p)) }).toEqual({
        slug: cat.slug,
        missing: [],
      });
      if (subscription.length) covered += 1;
    }
    expect(covered).toBeGreaterThanOrEqual(INDUSTRY_CATEGORIES.length - 1);
  });
});

describe('website-subscription QA checklist', () => {
  function result(customDomainSetup: Record<string, unknown> | undefined): FulfillmentResult {
    return {
      status: 'completed',
      publicUrl: '/sites/kestrel-vale-abc',
      projectId: 'proj-1',
      artifacts: [
        { type: 'site_delivery_pack', filename: 'website-subscription-delivery.pdf', storagePath: '/p' },
        { type: 'commercial_companion', filename: 'commercial-delivery-pack.md', storagePath: '/c' },
      ],
      metadata: {
        kickoffTicketId: 'ticket-1',
        pageCount: 6,
        customDomainSetup,
      },
    };
  }
  const item = (r: FulfillmentResult, id: string) =>
    runFulfillmentQualityChecklist(ID, r).items.find((i) => i.id === id);

  it('passes when the DNS records and connect path ship and the domain is not claimed live', () => {
    const r = result({
      dnsTarget: 'omnigrouptech.com',
      recordsInDoc: true,
      connectPath: '/dashboard/deliveries',
      domainVerified: false,
      domainLive: false,
    });
    expect(item(r, 'custom_domain_setup')?.passed).toBe(true);
    expect(item(r, 'kickoff_ticket')?.passed).toBe(true);
    expect(item(r, 'page_count')?.passed).toBe(true);
  });

  it('fails when the domain is claimed live without a DNS check or the records are missing', () => {
    const base = { dnsTarget: 'omnigrouptech.com', recordsInDoc: true, connectPath: '/dashboard/deliveries' };
    expect(item(result({ ...base, domainLive: true, domainVerified: false }), 'custom_domain_setup')?.passed).toBe(false);
    expect(item(result({ ...base, dnsTarget: '' }), 'custom_domain_setup')?.passed).toBe(false);
    expect(item(result({ ...base, recordsInDoc: false }), 'custom_domain_setup')?.passed).toBe(false);
    expect(item(result(undefined), 'custom_domain_setup')?.passed).toBe(false);
  });
});

describe('website-subscription × 50 industries (delivery pack + site, client text hygiene)', () => {
  const docs = new DeliverableDocumentGeneratorService();
  const sites = new DeliverableContentGeneratorService();
  const dnsTarget = { hostname: 'omnigrouptech.com', ipv4: ['203.0.113.10'] };

  it('ships a substantial, clean pack with the domain steps for every industry', async () => {
    const failures: string[] = [];
    for (const cat of INDUSTRY_CATEGORIES) {
      const client = 'Kestrel Vale Ltd';
      const order = buildOrderIdentity(`pay-${cat.slug}-ws`.slice(0, 36), 'job-ws');
      const hints = { orderIdentity: order };
      const pages = await sites.generateWebsitePages({
        deliverableId: ID,
        title: client,
        clientName: client,
        industryCategory: cat.slug,
        generationHints: hints,
      });
      const rawDoc = await docs.generateSiteDeliveryPack({
        deliverableId: ID,
        clientName: client,
        industryCategory: cat.slug,
        publicUrl: `/sites/kestrel-${order.shortRef.toLowerCase()}`,
        absoluteUrl: `https://omnigrouptech.com/sites/kestrel-${order.shortRef.toLowerCase()}`,
        pageCount: pages.length,
        generationHints: hints,
        customDomain: { dnsTarget, connectPath: '/dashboard/deliveries' },
      });
      const doc = injectProblemsCoveredSection(rawDoc, ID, cat.slug);
      const md = [`# ${doc.title}`, doc.subtitle ?? '', ...doc.sections.flatMap((s) => [`## ${s.heading}`, s.body])].join(
        '\n',
      );
      const fail = (why: string) => failures.push(`${cat.slug}: ${why}`);

      const q = assessDocumentQuality(doc, { clientName: client, industryCategory: cat.slug });
      if (!documentSubstancePasses(q, DOC_SUBSTANCE_THRESHOLDS[ID]!)) fail('doc_substance');
      if (!md.includes('Connect your domain') || !md.includes('203.0.113.10')) fail('domain_steps_missing');
      if (/Custom domain DNS is not included/.test(md)) fail('contradicts_domain_included');
      if (!docBodyBlob(doc).includes(order.shortRef)) fail('order_unbound');
      for (const f of scanClientText(md, `${ID}-delivery.md`)) fail(`client_text_hygiene:${f.rule}:${f.sample}`);
      if (CATALOG_PRICE.test(md)) fail('catalog_price');
      if (ORDER_LEAK.test(md)) fail('order_leak');
      if (NON_ISO_DATE.test(md)) fail('non_iso_date');

      const siteQ = assessGeneratedSiteQuality({ pages, brandName: client, deliverableId: ID });
      if (!siteQ.ok || pages.length < 5) fail(`site_quality:${siteQ.thinPages.join(',')}`);
      const siteText = pages.map((p) => `${p.title}\n${p.body}`).join('\n');
      for (const f of scanClientText(siteText, 'site.html')) fail(`site_hygiene:${f.rule}:${f.sample}`);
      if (SITE_OMNI_VOICE.test(siteText)) fail('site_omni_voice');
    }
    expect(failures).toEqual([]);
  }, 300000);
});

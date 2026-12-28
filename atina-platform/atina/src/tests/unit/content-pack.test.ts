import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

jest.mock('../../modules/autonomy-loop/service/autonomy-orchestrator.service', () => ({
  AutonomyOrchestratorService: class AutonomyOrchestratorServiceStub {},
}));

jest.mock('../../modules/billing/service/deliverable-artifact-store.service', () => {
  const nodeFs = jest.requireActual<typeof import('fs')>('fs');
  const nodePath = jest.requireActual<typeof import('path')>('path');
  const root = (jest.requireActual<typeof import('os')>('os').tmpdir as () => string)();
  return {
    DeliverableArtifactStoreService: jest.fn().mockImplementation(() => {
      const dir = (u: string, p: string) => nodePath.join(root, 'content-pack-artifacts', u, p);
      const save = (input: {
        userId: string;
        paymentId: string;
        filename: string;
        type: string;
        downloadLabel?: string;
        content?: string;
        buffer?: Buffer;
      }) => {
        const d = dir(input.userId, input.paymentId);
        nodeFs.mkdirSync(d, { recursive: true });
        const full = nodePath.join(d, input.filename);
        nodeFs.writeFileSync(full, input.buffer ?? input.content ?? '');
        return { type: input.type, filename: input.filename, storagePath: full, downloadLabel: input.downloadLabel };
      };
      return { saveBuffer: save, saveText: save, dir };
    }),
  };
});

import { INDUSTRY_CATEGORIES } from '../../modules/billing/lib/category-pricing';
import { applyCountryPriceIndex } from '../../modules/billing/lib/country-pricing';
import { getDeliverable } from '../../modules/billing/lib/deliverable-catalog';
import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';
import { isComboPartBaseId } from '../../modules/billing/lib/custom-combo-checkout';
import {
  INDUSTRY_BUYER_PAINS,
  industryBuyerPainsForPackage,
  industryContentPains,
} from '../../modules/billing/lib/industry-buyer-pains';
import { scanClientText } from '../../modules/billing/lib/client-text-hygiene';
import {
  CONTENT_TOPIC_KEYS,
  EMPTY_CONTENT_HISTORY,
  contentHistoryFromResults,
  hasContentProfile,
  topicByKey,
  writeTemplateArticle,
  type ContentPackHistory,
} from '../../modules/billing/lib/content-pack';
import { writeContentPack } from '../../modules/billing/lib/content-pack-writer';
import {
  fulfillContentPack,
  type ContentPackHandlerDeps,
} from '../../modules/billing/lib/deliverable-handlers/content-pack.handler';
import { resolveDeliverableFulfillmentHandler } from '../../modules/billing/lib/deliverable-handlers/registry';
import { runFulfillmentQualityChecklist } from '../../modules/billing/lib/fulfillment-quality-checklist';
import { buildOrderIdentity } from '../../modules/billing/lib/order-identity';
import type { FulfillmentContext, FulfillmentResult } from '../../modules/billing/lib/deliverable-handlers/types';
import type { AiClient } from '../../integrations/ai-client';
import { config } from '../../config';

const NOW = new Date('2027-02-10T09:00:00Z');

function ctxFor(industry: string, n = 1): FulfillmentContext {
  const paymentId = `pay-content-${industry}-${n}`;
  const jobId = `job-content-${industry}-${n}`;
  return {
    paymentId,
    jobId,
    userId: `user-${industry}`,
    deliverableId: 'content-pack',
    clientName: 'Harbour Lane Co',
    industryCategory: industry,
    purchaseType: 'deliverable',
    generationHints: { orderIdentity: buildOrderIdentity(paymentId, jobId) },
  };
}

function deps(history: ContentPackHistory = EMPTY_CONTENT_HISTORY): ContentPackHandlerDeps {
  return {
    loadHistory: async () => history,
    write: (ctx, h) =>
      writeContentPack({ clientName: ctx.clientName, industryCategory: ctx.industryCategory, history: h, now: NOW }),
    createProject: async () => 'proj-content',
    openTicket: async () => 'ticket-content',
  };
}

function withInvoice(result: FulfillmentResult): FulfillmentResult {
  return {
    ...result,
    metadata: {
      ...result.metadata,
      invoiceLinked: true,
      commercialInvoice: { invoiceId: 'inv-1', invoiceNumber: 'INV-202702-0001' },
    },
  };
}

afterAll(() => {
  fs.rmSync(path.join(os.tmpdir(), 'content-pack-artifacts'), { recursive: true, force: true });
});

describe('monthly content pack — catalog and price', () => {
  it('is a monthly growth package at €249 with the capped industry multiplier', () => {
    const base = getDeliverable('content-pack');
    expect(base?.billing).toBe('monthly');
    expect(base?.anchorEur).toBe(249);
    expect(getPackageAnchorEur('content-pack')).toBe(249);
    for (const cat of INDUSTRY_CATEGORIES) {
      const id = `content-pack__${cat.slug}`;
      const price = getPackageAnchorEur(id);
      expect(price).toBeGreaterThanOrEqual(Math.round(249 * 0.8));
      expect(price).toBeLessThanOrEqual(Math.round(249 * 1.2));
      expect(getDeliverable(id)?.anchorEur).toBe(price);
      expect(resolveDeliverableFulfillmentHandler(id)).not.toBeNull();
    }
  });

  it('applies the country index once, like every other package', () => {
    expect(applyCountryPriceIndex(249, 'DE')).toBe(249);
    expect(applyCountryPriceIndex(249, 'RS')).toBeLessThan(249);
  });

  it('stays out of custom combos (one-time only)', () => {
    expect(isComboPartBaseId('content-pack')).toBe(false);
  });
});

describe('monthly content pack — buyer problems', () => {
  it('maps two audience-phrased content problems to the pack in every industry, outside the landing lists', () => {
    const landingTexts = new Set(Object.values(INDUSTRY_BUYER_PAINS).flat().map((p) => p.text));
    for (const cat of INDUSTRY_CATEGORIES) {
      const pains = industryContentPains(cat.slug);
      expect(pains).toHaveLength(2);
      for (const p of pains) {
        expect(p.packages).toEqual(['content-pack']);
        expect(p.text.length).toBeLessThanOrEqual(100);
        expect(p.text).not.toMatch(/\d|automatic|automated|guarantee|reviews?\b/i);
        expect(landingTexts.has(p.text)).toBe(false);
      }
      expect(industryBuyerPainsForPackage(cat.slug, 'content-pack')).toEqual(pains.map((p) => p.text));
      expect(industryBuyerPainsForPackage(cat.slug, 'landing')).not.toContain(pains[0]!.text);
    }
  });
});

describe('monthly content pack — template writer', () => {
  it('has a writing profile for all 50 industries and 500+ word, clean articles for every topic', () => {
    expect(INDUSTRY_CATEGORIES).toHaveLength(50);
    for (const cat of INDUSTRY_CATEGORIES) {
      expect({ slug: cat.slug, profile: hasContentProfile(cat.slug) }).toEqual({ slug: cat.slug, profile: true });
      for (const key of CONTENT_TOPIC_KEYS) {
        const a = writeTemplateArticle(topicByKey(key)!, 'Harbour Lane Co', cat.slug);
        expect({ slug: cat.slug, key, ok: a.wordCount >= 500 }).toEqual({ slug: cat.slug, key, ok: true });
        expect(a.metaDescription.length).toBeLessThanOrEqual(160);
        expect(scanClientText(`${a.title}\n${a.metaDescription}\n${a.body}`, 'article.md')).toEqual([]);
      }
    }
  });
});

describe('monthly content pack — fulfillment', () => {
  it('delivers a month that passes the full QA checklist in all 50 industries, including client text hygiene', async () => {
    for (const cat of INDUSTRY_CATEGORIES) {
      const ctx = ctxFor(cat.slug);
      const result = withInvoice(await fulfillContentPack(ctx, deps()));
      const checklist = runFulfillmentQualityChecklist(`content-pack__${cat.slug}`, result);
      const fails = checklist.items.filter((i) => !i.passed).map((i) => `${i.id}: ${i.message}`);
      expect({ slug: cat.slug, fails }).toEqual({ slug: cat.slug, fails: [] });
      const ids = checklist.items.map((i) => i.id);
      expect(ids).toEqual(
        expect.arrayContaining([
          'client_text_hygiene',
          'doc_substance',
          'order_bound_content',
          'min_problems_covered',
          'content_pack_items',
          'content_pack_files',
          'content_pack_fresh_topics',
        ]),
      );
      const csv = result.artifacts.find((a) => a.type === 'content_pack_posts')!;
      const rows = fs.readFileSync(csv.storagePath, 'utf8').trim().split('\n');
      expect(rows[0]).toBe('week,suggested_date,channel,text,links_to_article');
      expect(result.metadata?.contentPack).toMatchObject({ articleCount: 4, socialPostCount: 8, gbpPostCount: 4 });
    }
  }, 300000);

  it('schedules four weeks starting the Monday after delivery', async () => {
    const pack = await writeContentPack({
      clientName: 'Harbour Lane Co',
      industryCategory: 'home_services',
      history: EMPTY_CONTENT_HISTORY,
      now: NOW,
    });
    expect(pack.weekStarts).toEqual(['2027-02-15', '2027-02-22', '2027-03-01', '2027-03-08']);
    expect(pack.calendar).toHaveLength(16);
    expect(pack.calendar.filter((e) => e.channel === 'Blog').map((e) => e.date)).toEqual([
      '2027-02-16',
      '2027-02-23',
      '2027-03-02',
      '2027-03-09',
    ]);
  });

  it('never repeats a topic across paid months; flags the month when template topics run out', async () => {
    const results: Array<{ paymentId: string; metadata: Record<string, unknown> }> = [];
    const seen = new Set<string>();
    for (let month = 1; month <= 4; month += 1) {
      const ctx = ctxFor('beauty', month);
      const history = contentHistoryFromResults(results, ctx.paymentId);
      const result = withInvoice(await fulfillContentPack(ctx, deps(history)));
      const meta = result.metadata!.contentPack as { monthNumber: number; articleTitles: string[]; freshTopics: boolean };
      expect(meta.monthNumber).toBe(month);
      const checklist = runFulfillmentQualityChecklist('content-pack__beauty', result);
      if (month <= 3) {
        for (const t of meta.articleTitles) {
          expect(seen.has(t)).toBe(false);
          seen.add(t);
        }
        expect(meta.freshTopics).toBe(true);
        expect(result.status).toBe('completed');
        expect(checklist.passed).toBe(true);
      } else {
        expect(meta.freshTopics).toBe(false);
        expect(result.status).toBe('partial');
        expect(result.metadata?.reason).toBe('content_pack_topics_exhausted');
        expect(checklist.items.find((i) => i.id === 'content_pack_fresh_topics')?.passed).toBe(false);
      }
      results.push({ paymentId: ctx.paymentId, metadata: result.metadata! });
    }
  }, 60000);

  it('ignores a retry of the same payment when counting earlier months', () => {
    const history = contentHistoryFromResults(
      [
        { paymentId: 'pay-1', metadata: { contentPack: { articleTitles: ['A title'], topicKeys: ['faq'] } } },
        { paymentId: 'pay-2', metadata: { contentPack: { articleTitles: ['B title'], topicKeys: ['myths'] } } },
      ],
      'pay-2',
    );
    expect(history).toEqual({ previousMonths: 1, usedTopicKeys: ['faq'], previousTitles: ['A title'] });
  });
});

describe('monthly content pack — AI writer', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i % 50}`).join(' ');

  function fakeAi(opts: { shortArticle?: string; repeatTitle?: string }) {
    const models: Array<string | undefined> = [];
    const ai = {
      isConfigured: () => true,
      chatCompletions: jest.fn(async (input: { model?: string; messages: Array<{ role: string; content: string }> }) => {
        models.push(input.model);
        const system = input.messages[0]!.content;
        const user = JSON.parse(input.messages[1]!.content) as { title?: string; articles?: unknown[] };
        if (system.includes('You plan a month')) {
          const titles = ['How to plan a first visit', 'What to ask before booking', 'Caring for results at home', opts.repeatTitle ?? 'A season-by-season guide'];
          return { content: JSON.stringify({ ideas: titles.map((t) => ({ title: t, angle: 'practical' })) }) };
        }
        if (system.includes('You write one blog article')) {
          const short = user.title === opts.shortArticle;
          const body = `Intro paragraph.\n\n## Section one\n\n${words(short ? 120 : 700)}\n\n1. Checklist item`;
          return { content: JSON.stringify({ title: user.title, metaDescription: `About ${user.title}`, body }) };
        }
        const posts = (user.articles ?? []).map((_, i) => ({
          article: i + 1,
          linkedin: words(60),
          instagram: `${words(30)} Link in bio.`,
          google: words(60),
        }));
        return { content: JSON.stringify({ posts }) };
      }),
    };
    return { ai: ai as unknown as AiClient, models };
  }

  it('uses the configured AI model, keeps valid AI articles and falls back per article when one is too short', async () => {
    const { ai, models } = fakeAi({ shortArticle: 'What to ask before booking' });
    const pack = await writeContentPack({
      clientName: 'Harbour Lane Co',
      industryCategory: 'beauty',
      history: EMPTY_CONTENT_HISTORY,
      now: NOW,
      ai,
    });
    expect(models.every((m) => m === config.aggregators.aiModel)).toBe(true);
    expect(pack.writing).toEqual({ aiArticles: 3, aiPosts: true });
    expect(pack.articles.map((a) => a.source)).toEqual(['ai', 'ai', 'ai', 'template']);
    expect(pack.articles.every((a) => a.wordCount >= 500)).toBe(true);
    expect(pack.social).toHaveLength(8);
    expect(pack.gbp).toHaveLength(4);
    expect(pack.freshTopics).toBe(true);
  });

  it('drops AI ideas that repeat an earlier month', async () => {
    const { ai } = fakeAi({ repeatTitle: 'Used last month' });
    const pack = await writeContentPack({
      clientName: 'Harbour Lane Co',
      industryCategory: 'beauty',
      history: { previousMonths: 1, usedTopicKeys: [], previousTitles: ['Used last month'] },
      now: NOW,
      ai,
    });
    expect(pack.monthNumber).toBe(2);
    expect(pack.articles.map((a) => a.title)).not.toContain('Used last month');
    expect(pack.articles).toHaveLength(4);
  });
});

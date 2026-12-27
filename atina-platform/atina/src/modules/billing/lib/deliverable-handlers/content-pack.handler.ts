import { DeliverableDocumentGeneratorService } from '../../service/deliverable-document-generator.service';
import { ClientDeliverableBootstrapService } from '../../service/client-deliverable-bootstrap.service';
import { ProductFactoryService } from '../../../product-factory/service/product-factory.service';
import { DeliverableFulfillmentRepository } from '../../repository/deliverable-fulfillment.repository';
import { resolveBaseDeliverableId } from '../industry-package-id';
import {
  CONTENT_PACK_BASE_ID,
  CONTENT_PACK_MIN_ARTICLE_WORDS,
  articleMarkdown,
  buildPostsCsv,
  contentHistoryFromResults,
  slugify,
  type ContentCalendarEntry,
  type ContentPackHistory,
} from '../content-pack';
import { contentPackCountsOk, writeContentPack, type ContentPackWritten } from '../content-pack-writer';
import {
  buildDocumentQualityMetadata,
  persistDeliverablePdf,
  persistMarkdownBundle,
  persistTextArtifact,
} from './artifact-helpers';
import type { DeliverableFulfillmentHandler, FulfillmentContext, FulfillmentResult } from './types';
import logger from '../../../../utils/logger';

const docs = new DeliverableDocumentGeneratorService();
const bootstrap = new ClientDeliverableBootstrapService();
const factory = new ProductFactoryService();
const jobs = new DeliverableFulfillmentRepository();

export type ContentPackHandlerDeps = {
  loadHistory: (ctx: FulfillmentContext) => Promise<ContentPackHistory>;
  write: (ctx: FulfillmentContext, history: ContentPackHistory) => Promise<ContentPackWritten>;
  createProject: (ctx: FulfillmentContext, title: string, description: string) => Promise<string | undefined>;
  openTicket: (ctx: FulfillmentContext) => Promise<string | undefined>;
};

/** Earlier paid months for this client, from completed content-pack jobs (not this payment). */
async function loadContentHistory(ctx: FulfillmentContext): Promise<ContentPackHistory> {
  const rows = await jobs.listByUserId(ctx.userId, 500);
  return contentHistoryFromResults(
    rows
      .filter(
        (r) =>
          r.status === 'completed' &&
          r.review_status !== 'rejected' &&
          resolveBaseDeliverableId(r.deliverable_id ?? '') === CONTENT_PACK_BASE_ID,
      )
      .map((r) => ({
        paymentId: r.payment_id,
        metadata: (r.result?.metadata as Record<string, unknown> | undefined) ?? null,
      })),
    ctx.paymentId,
  );
}

const defaultDeps: ContentPackHandlerDeps = {
  loadHistory: loadContentHistory,
  write: (ctx, history) =>
    writeContentPack({
      clientName: ctx.clientName,
      industryCategory: ctx.industryCategory,
      history,
      generationHints: ctx.generationHints,
    }),
  createProject: async (ctx, title, description) => {
    const pipeline = await factory.runAutomatedClientOrder({
      userId: ctx.userId,
      paymentId: ctx.paymentId,
      deliverableId: ctx.deliverableId,
      slug: `content-pack-${ctx.paymentId.replace(/-/g, '').slice(0, 12)}`,
      name: title,
      description,
      clientName: ctx.clientName,
      clientEmail: ctx.clientEmail ?? null,
      industryCategory: ctx.industryCategory ?? null,
      publishSite: false,
      skipWebsite: true,
      generationHints: ctx.generationHints,
    });
    return pipeline.projectId as string | undefined;
  },
  openTicket: (ctx) =>
    bootstrap.openKickoffSupportTicket({
      userId: ctx.userId,
      clientName: ctx.clientName,
      deliverableId: ctx.deliverableId,
      slaHours: 48,
      industryCategory: ctx.industryCategory,
    }),
};

function calendarCsv(entries: ContentCalendarEntry[]): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `${[
    'week,date,channel,item',
    ...entries.map((e) => [e.week, e.date, e.channel, e.item].map(cell).join(',')),
  ].join('\n')}\n`;
}

export async function fulfillContentPack(
  ctx: FulfillmentContext,
  deps: ContentPackHandlerDeps = defaultDeps,
): Promise<FulfillmentResult> {
  const history = await deps.loadHistory(ctx).catch((err: unknown) => {
    logger.warn('Content pack history lookup failed — treating as first month', {
      paymentId: ctx.paymentId,
      error: err instanceof Error ? err.message : String(err),
    });
    return { previousMonths: 0, usedTopicKeys: [], previousTitles: [] } as ContentPackHistory;
  });
  const pack = await deps.write(ctx, history);
  const month = pack.monthNumber;

  const doc = docs.buildContentPackDoc({
    clientName: ctx.clientName,
    industryCategory: ctx.industryCategory,
    pack,
    generationHints: ctx.generationHints,
  });
  const pdf = await persistDeliverablePdf({
    ctx,
    doc,
    artifactType: 'content_pack',
    filename: `content-pack-month-${month}.pdf`,
  });
  const enriched = pdf.doc;
  const md = await persistMarkdownBundle({ ctx, doc: enriched, artifactType: 'content_pack_md' });
  const articleFiles = pack.articles.map((a, i) =>
    persistTextArtifact({
      ctx,
      filename: `content-pack-month-${month}-article-${i + 1}-${slugify(a.slug, 60)}.md`,
      content: articleMarkdown(a),
      type: 'content_pack_article',
      downloadLabel: `Article ${i + 1}: ${a.title} (Markdown)`,
    }),
  );
  const postsCsv = persistTextArtifact({
    ctx,
    filename: `content-pack-month-${month}-posts.csv`,
    content: buildPostsCsv([...pack.social, ...pack.gbp]),
    type: 'content_pack_posts',
    downloadLabel: `Month ${month}: social and Google Business Profile posts (CSV)`,
  });
  const calendar = persistTextArtifact({
    ctx,
    filename: `content-pack-month-${month}-calendar.csv`,
    content: calendarCsv(pack.calendar),
    type: 'content_pack_calendar',
    downloadLabel: `Month ${month}: posting calendar (CSV)`,
  });
  const docMeta = buildDocumentQualityMetadata(enriched, ctx, {
    pdfBytes: pdf.pdfBytes,
    pdfPageCount: pdf.pdfPageCount,
  });

  const projectId = await deps.createProject(
    ctx,
    `Content pack: month ${month}`,
    pack.articles.map((a, i) => `Week ${i + 1}: ${a.title}`).join('\n'),
  );
  const kickoffTicketId = await deps.openTicket(ctx);

  const countsOk = contentPackCountsOk(pack);
  const reason =
    docMeta.documentSubstanceOk === false
      ? 'document_substance_below_threshold'
      : !countsOk
        ? 'content_pack_counts_short'
        : !pack.freshTopics
          ? 'content_pack_topics_exhausted'
          : !kickoffTicketId
            ? 'kickoff_ticket_missing'
            : null;

  return {
    projectId,
    artifacts: [pdf.artifact, md, ...articleFiles, postsCsv, calendar],
    status: reason ? 'partial' : 'completed',
    metadata: {
      ...docMeta,
      kickoffTicketId,
      contentPack: {
        monthNumber: month,
        weekStarts: pack.weekStarts,
        articleCount: pack.articles.length,
        socialPostCount: pack.social.length,
        gbpPostCount: pack.gbp.length,
        minArticleWords: Math.min(...pack.articles.map((a) => a.wordCount)),
        requiredArticleWords: CONTENT_PACK_MIN_ARTICLE_WORDS,
        articleTitles: pack.articles.map((a) => a.title),
        topicKeys: pack.articles.map((a) => a.topicKey),
        articleFiles: articleFiles.length,
        postsCsv: true,
        calendarCsv: true,
        freshTopics: pack.freshTopics,
        writing: pack.writing,
        publishedByUs: false,
      },
      ...(reason ? { reason } : {}),
    },
  };
}

/**
 * Monthly content pack: each paid month (one PayPal order or bank transfer) is one
 * fulfillment job. No scheduler regenerates it — an unpaid month delivers nothing.
 */
export const contentPackHandler: DeliverableFulfillmentHandler = {
  ids: [CONTENT_PACK_BASE_ID],
  fulfill: (ctx) => fulfillContentPack(ctx),
};

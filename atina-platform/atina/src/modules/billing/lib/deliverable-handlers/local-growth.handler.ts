import path from 'path';
import { DeliverableDocumentGeneratorService } from '../../service/deliverable-document-generator.service';
import { ClientDeliverableBootstrapService } from '../../service/client-deliverable-bootstrap.service';
import { DeliverableArtifactStoreService } from '../../service/deliverable-artifact-store.service';
import { resolveIndustryDocumentSubstance } from '../industry-document-substance';
import { placesClientFromEnv } from '../local-growth/google-places';
import { loadLocalGrowthHistory, type LocalGrowthHistory } from '../local-growth/local-growth-history';
import { loadLocalGrowthIntake, type LocalGrowthIntake } from '../local-growth/local-growth-intake';
import {
  getOrRunLocalGrowthMeasurement,
  measurementForDelivery,
  snapshotOf,
  siteSignalCount,
  type LocalGrowthMeasurement,
} from '../local-growth/local-growth-measurement';
import { LOCAL_GROWTH_BASE_IDS, localGrowthPlanFor, type LocalGrowthPlan } from '../local-growth/local-growth-plans';
import {
  buildDocumentQualityMetadata,
  persistDeliverablePdf,
  persistJsonArtifact,
  persistMarkdownBundle,
  persistTextArtifact,
} from './artifact-helpers';
import { attachServiceAndCommercialCompanion, mergeServiceCompanion } from './commercial-companion';
import type { DeliverableFulfillmentHandler, FulfillmentContext, FulfillmentResult } from './types';
import logger from '../../../../utils/logger';

const docs = new DeliverableDocumentGeneratorService();
const bootstrap = new ClientDeliverableBootstrapService();
const artifactStore = new DeliverableArtifactStoreService();

export type LocalGrowthHandlerDeps = {
  loadIntake: (paymentId: string) => Promise<LocalGrowthIntake | null>;
  loadHistory: (userId: string, paymentId: string) => Promise<LocalGrowthHistory>;
  measure: (
    input: { intake: LocalGrowthIntake; plan: LocalGrowthPlan; industryCategory?: string | null },
    cacheFile: string,
  ) => Promise<{ measurement: LocalGrowthMeasurement; cached: boolean }>;
};

const defaultDeps: LocalGrowthHandlerDeps = {
  loadIntake: loadLocalGrowthIntake,
  loadHistory: loadLocalGrowthHistory,
  measure: (input, cacheFile) => getOrRunLocalGrowthMeasurement(input, cacheFile, { places: placesClientFromEnv() }),
};

function slaMarkdown(input: {
  plan: LocalGrowthPlan;
  clientName: string;
  businessName: string;
  city: string;
  industryLabel: string;
  monthNumber: number;
  period: string;
  kickoffTicketId?: string;
}): string {
  const { plan } = input;
  return `# SLA & onboarding pack — ${input.clientName}

Plan: ${plan.name} (monthly, month ${input.monthNumber}, period ${input.period})
Business measured: ${input.businessName}, ${input.city}
Industry: ${input.industryLabel}

## Service level
- Response target: **${plan.responseHours} business hours** on the kickoff ticket
- Channel: client portal Tasks (kickoff ticket) and email
- Kickoff ticket: ${input.kickoffTicketId ?? 'opened in portal Tasks'}

## Each paid month you receive
- A measured Google profile snapshot and Google Maps positions for ${plan.searchPhrases} local search phrases
- A website local-signal check
- ${plan.postsPerMonth} ready-to-publish Google Business Profile posts and reply drafts for your newest reviews
${plan.competitors ? `- A benchmark against the top ${plan.competitors} competing places for your main phrase\n` : ''}${plan.servicePageDrafts ? `- ${plan.servicePageDrafts} local service page drafts for your website\n` : ''}- From the second month: a comparison with the previous month

## Onboarding checklist
1. Download this month's pack and the post file from Deliveries.
2. Confirm the kickoff ticket is visible under Tasks.
3. Reply on the ticket if the business name, city, website or search phrases should change.
4. Publish one post a week and reply to new reviews.

## What is not included
- Logging into or editing your Google Business Profile for you
- Sending review requests to your customers
- Paid ads, removing reviews, or guaranteed positions
- Automatic renewal: the next pack is prepared when the next month is paid
`;
}

function intakeMissingResult(ctx: FulfillmentContext): FulfillmentResult {
  return {
    artifacts: [],
    status: 'partial',
    metadata: {
      localGrowthDelivered: false,
      localGrowthMeasurement: { status: 'not_measured', placeFound: false, phrasesMeasured: 0 },
      reason: 'local_growth_intake_missing',
      billing: 'monthly',
      deliverableId: ctx.deliverableId,
    },
  };
}

export async function fulfillLocalGrowth(
  ctx: FulfillmentContext,
  deps: LocalGrowthHandlerDeps = defaultDeps,
): Promise<FulfillmentResult> {
  const plan = localGrowthPlanFor(ctx.deliverableId);
  if (!plan) throw new Error(`Not a Local Growth package: ${ctx.deliverableId}`);

  const intake = await deps.loadIntake(ctx.paymentId).catch((err: unknown) => {
    logger.warn('Local Growth intake lookup failed', {
      paymentId: ctx.paymentId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  });
  if (!intake) return intakeMissingResult(ctx);

  const history = await deps.loadHistory(ctx.userId, ctx.paymentId).catch((err: unknown) => {
    logger.warn('Local Growth history lookup failed', {
      paymentId: ctx.paymentId,
      error: err instanceof Error ? err.message : String(err),
    });
    return { monthNumber: 1, previous: null } satisfies LocalGrowthHistory;
  });

  const cacheFile = path.join(artifactStore.dir(ctx.userId, ctx.paymentId), 'local-growth-measurement-cache.json');
  const { measurement, cached } = await deps.measure(
    { intake, plan, industryCategory: ctx.industryCategory },
    cacheFile,
  );
  const industryLabel = resolveIndustryDocumentSubstance(ctx.industryCategory).labelEn;
  const report = docs.generateLocalGrowthMonthPack({
    clientName: ctx.clientName,
    industryLabel,
    industryCategory: ctx.industryCategory,
    plan,
    measurement,
    monthNumber: history.monthNumber,
    previous: history.previous,
    generationHints: ctx.generationHints,
  });

  const pdf = await persistDeliverablePdf({
    ctx,
    doc: report.doc,
    artifactType: 'local_growth_report',
    filename: `local-growth-${report.period}.pdf`,
  });
  const enriched = pdf.doc;
  const md = await persistMarkdownBundle({ ctx, doc: enriched, artifactType: 'local_growth_report_md' });
  const postsFile = persistTextArtifact({
    ctx,
    filename: `google-profile-posts-${report.period}.md`,
    content: report.postsMarkdown,
    type: 'local_growth_posts',
    downloadLabel: `Google Business Profile posts — ${report.period}`,
  });
  const json = persistJsonArtifact({
    ctx,
    filename: `local-growth-measurements-${report.period}.json`,
    data: measurementForDelivery(measurement, report.period, history.monthNumber),
    type: 'local_growth_measurements',
    downloadLabel: `${plan.name} — measurements ${report.period} (JSON)`,
  });

  const kickoffTicketId = await bootstrap.openKickoffSupportTicket({
    userId: ctx.userId,
    clientName: ctx.clientName,
    deliverableId: ctx.deliverableId,
    slaHours: plan.responseHours,
    industryCategory: ctx.industryCategory,
  });
  const sla = persistTextArtifact({
    ctx,
    filename: `${plan.id}-sla-onboarding.md`,
    content: slaMarkdown({
      plan,
      clientName: ctx.clientName,
      businessName: intake.businessName,
      city: intake.city,
      industryLabel,
      monthNumber: history.monthNumber,
      period: report.period,
      kickoffTicketId,
    }),
    type: 'sla_onboarding_pack',
    downloadLabel: 'SLA & onboarding pack',
  });

  const docMeta = buildDocumentQualityMetadata(enriched, ctx, {
    pdfBytes: pdf.pdfBytes,
    pdfPageCount: pdf.pdfPageCount,
  });
  const measured = measurement.status === 'measured';
  const reason = !measured
    ? 'local_growth_not_measured'
    : docMeta.documentSubstanceOk === false
      ? 'document_substance_below_threshold'
      : !kickoffTicketId
        ? 'kickoff_ticket_missing'
        : null;

  const base: FulfillmentResult = {
    artifacts: [pdf.artifact, md, postsFile, json, sla],
    status: reason ? 'partial' : 'completed',
    metadata: {
      ...docMeta,
      billing: 'monthly',
      kickoffTicketId: kickoffTicketId ?? null,
      localGrowthDelivered: measured,
      localGrowthMonth: history.monthNumber,
      localGrowthPeriod: report.period,
      localGrowthPosts: report.posts.length,
      localGrowthMeasurement: {
        status: measurement.status,
        measuredAt: measurement.measuredAt,
        businessName: intake.businessName,
        city: intake.city,
        placeFound: Boolean(measurement.place),
        rating: measurement.place?.rating ?? null,
        reviewCount: measurement.place?.reviewCount ?? null,
        phrasesMeasured: measurement.rankings.length,
        positions: measurement.rankings.map((r) => r.position),
        competitorsMeasured: measurement.competitors.length,
        siteChecked: Boolean(measurement.site?.reachable),
        siteSignals: siteSignalCount(measurement.site),
        apiCalls: cached ? 0 : measurement.apiCalls,
        cached,
        notMeasuredReason: measurement.reason,
      },
      localGrowthSnapshot: measured ? snapshotOf(measurement, report.period, history.monthNumber) : null,
      ...(reason ? { reason } : {}),
    },
  };
  const companion = await attachServiceAndCommercialCompanion(ctx, base, {
    slaHours: plan.responseHours,
    responseTargetLine: `Response target: ${plan.responseHours} business hours on the kickoff ticket`,
  });
  const merged = mergeServiceCompanion(base, companion);
  return reason ? { ...merged, metadata: { ...merged.metadata, reason } } : merged;
}

export const localGrowthFulfillmentHandler: DeliverableFulfillmentHandler = {
  ids: LOCAL_GROWTH_BASE_IDS,
  fulfill: (ctx) => fulfillLocalGrowth(ctx),
};

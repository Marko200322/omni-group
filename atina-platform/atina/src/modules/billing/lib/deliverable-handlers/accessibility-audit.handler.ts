import path from 'path';
import { DeliverableArtifactStoreService } from '../../service/deliverable-artifact-store.service';
import { DeliverableDocumentGeneratorService } from '../../service/deliverable-document-generator.service';
import {
  getOrRunAccessibilityAuditMeasurement,
  issuesCsv,
  loadAccessibilityAuditIntake,
  type AccessibilityAuditIntake,
  type AccessibilityAuditMeasurement,
} from '../accessibility-audit/a11y-audit-measurement';
import {
  buildAccessibilityAuditIntakeMissingDoc,
  buildAccessibilityStatementDraft,
} from '../accessibility-audit/a11y-audit-report';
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

const artifactStore = new DeliverableArtifactStoreService();
const documents = new DeliverableDocumentGeneratorService();

export type AccessibilityAuditHandlerDeps = {
  loadIntake: (paymentId: string) => Promise<AccessibilityAuditIntake | null>;
  measure: (
    intake: AccessibilityAuditIntake,
    cacheFile: string,
  ) => Promise<{ measurement: AccessibilityAuditMeasurement; cached: boolean }>;
};

const defaultDeps: AccessibilityAuditHandlerDeps = {
  loadIntake: loadAccessibilityAuditIntake,
  measure: (intake, cacheFile) => getOrRunAccessibilityAuditMeasurement(intake, cacheFile),
};

/**
 * Accessibility audit (one-time): crawls the buyer's site, runs HTML checks on every page and a
 * Lighthouse/axe browser test on key pages, then delivers a WCAG 2.2 AA report, issues CSV,
 * raw measurements and an accessibility statement draft. Partial (blocked by QA) when nothing was measured.
 */
export async function fulfillAccessibilityAudit(
  ctx: FulfillmentContext,
  deps: AccessibilityAuditHandlerDeps = defaultDeps,
): Promise<FulfillmentResult> {
  const intake = await deps.loadIntake(ctx.paymentId).catch((err: unknown) => {
    logger.warn('Accessibility audit intake lookup failed', {
      paymentId: ctx.paymentId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  });

  if (!intake) {
    const doc = buildAccessibilityAuditIntakeMissingDoc(ctx.clientName);
    const pdf = await persistDeliverablePdf({
      ctx,
      doc,
      artifactType: 'accessibility_audit',
      filename: 'accessibility-audit-report.pdf',
    });
    return {
      artifacts: [pdf.artifact],
      status: 'partial',
      metadata: {
        accessibilityAuditDelivered: false,
        accessibilityMeasurement: { siteUrl: null, pagesChecked: 0, browserTestsMeasured: 0 },
        reason: 'accessibility_site_url_missing',
      },
    };
  }

  const cacheFile = path.join(artifactStore.dir(ctx.userId, ctx.paymentId), 'accessibility-measurement-cache.json');
  const { measurement, cached } = await deps.measure(intake, cacheFile);
  const doc = await documents.generateAccessibilityAuditReport({
    clientName: ctx.clientName,
    industryCategory: ctx.industryCategory,
    measurement,
    generationHints: ctx.generationHints,
  });
  const pdf = await persistDeliverablePdf({
    ctx,
    doc,
    artifactType: 'accessibility_audit',
    filename: 'accessibility-audit-report.pdf',
  });
  const enriched = pdf.doc;
  const md = await persistMarkdownBundle({ ctx, doc: enriched, artifactType: 'accessibility_audit_md' });
  const csv = persistTextArtifact({
    ctx,
    filename: 'accessibility-issues.csv',
    content: issuesCsv(measurement),
    type: 'accessibility_issues_csv',
    downloadLabel: 'Accessibility audit — issues by page (CSV)',
  });
  const statement = persistTextArtifact({
    ctx,
    filename: 'accessibility-statement-draft.md',
    content: buildAccessibilityStatementDraft({ clientName: ctx.clientName, measurement }),
    type: 'accessibility_statement_draft',
    downloadLabel: 'Accessibility statement — draft (Markdown)',
  });
  const json = persistJsonArtifact({
    ctx,
    filename: 'accessibility-measurements.json',
    data: measurement,
    type: 'accessibility_measurements',
    downloadLabel: 'Accessibility audit — raw measurements (JSON)',
  });
  const meta = buildDocumentQualityMetadata(enriched, ctx, {
    pdfBytes: pdf.pdfBytes,
    pdfPageCount: pdf.pdfPageCount,
  });
  const browserTestsMeasured = measurement.lighthouse.filter((l) => l.status === 'measured').length;
  const reason = !measurement.crawl.reachable
    ? 'accessibility_site_unreachable'
    : browserTestsMeasured === 0
      ? 'accessibility_browser_test_not_measured'
      : meta.documentSubstanceOk === false
        ? 'document_substance_below_threshold'
        : null;
  const base: FulfillmentResult = {
    artifacts: [pdf.artifact, md, csv, statement, json],
    status: reason ? 'partial' : 'completed',
    metadata: {
      ...meta,
      accessibilityAuditDelivered: measurement.complete,
      accessibilityMeasurement: {
        siteUrl: measurement.intake.siteUrl,
        measuredAt: measurement.startedAt,
        pagesChecked: measurement.pages.length,
        browserTestsMeasured,
        browserTestsAttempted: measurement.lighthouse.length,
        lowestScore: measurement.lighthouse.reduce<number | null>(
          (min, l) => (l.status === 'measured' && l.score != null ? (min == null ? l.score : Math.min(min, l.score)) : min),
          null,
        ),
        issues: measurement.issues.length,
        highIssues: measurement.issues.filter((i) => i.severity === 'high').length,
        cached,
      },
      ...(reason ? { reason } : {}),
    },
  };
  const companion = await attachServiceAndCommercialCompanion(ctx, base);
  return mergeServiceCompanion(base, companion);
}

export const accessibilityAuditFulfillmentHandler: DeliverableFulfillmentHandler = {
  ids: ['accessibility-audit'] as const,
  fulfill: (ctx) => fulfillAccessibilityAudit(ctx),
};

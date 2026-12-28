import fs from 'fs';
import { config } from '../../../config';
import { getDeliverable } from '../lib/deliverable-catalog';
import { resolveDeliverableFulfillmentHandler } from '../lib/deliverable-handlers/registry';
import type { FulfillmentContext, FulfillmentEnqueueInput, FulfillmentResult } from '../lib/deliverable-handlers/types';
import type { FulfillmentGenerationHints } from '../lib/fulfillment-generation-hints';
import {
  formatChecklistFailures,
  runFulfillmentQualityChecklist,
  type FulfillmentChecklistResult,
} from '../lib/fulfillment-quality-checklist';
import { buildOrderIdentity } from '../lib/order-identity';
import { industrySlugFromDeliverableId } from '../lib/industry-package-id';
import { getPackageIndustryContext } from '../lib/package-industry-problems';
import {
  DeliverableFulfillmentRepository,
  type FulfillmentJobRow,
} from '../repository/deliverable-fulfillment.repository';
import { BillingRepository } from '../repository/billing.repository';
import { PaymentNotificationsService } from '../../payments/service/payment-notifications.service';
import { adminOpsNotifier } from '../../admin/service/admin-ops-notifier.service';
import { PublicSiteRepository } from '../../public-site/repository/public-site.repository';
import { TasksService } from '../../tasks/service/tasks.service';
import { FulfillmentMemoryService } from './fulfillment-memory.service';
import { resolvePlanDeliverableId } from '../lib/plan-deliverable-map';
import logger from '../../../utils/logger';

export type { FulfillmentEnqueueInput };

/** A pending/running job not updated for this long is treated as orphaned (process restart mid-run). */
export const STALE_JOB_MINUTES = 15;

type FulfillmentRunOutcome = {
  result: FulfillmentResult;
  checklist: FulfillmentChecklistResult | null;
  attemptNumber: number;
  /** When the handler run that produced `result` began. */
  startedAt: Date;
};

/** Empty / whitespace industry from Stripe metadata must not become a silent blank. */
export function normalizeFulfillmentIndustry(raw?: string | null): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed.length > 0 ? trimmed : null;
}

function industryFromResultMetadata(result: Record<string, unknown> | null | undefined): string | null {
  if (!result) return null;
  const meta = (result.metadata ?? {}) as Record<string, unknown>;
  return normalizeFulfillmentIndustry(
    typeof meta.industryCategory === 'string'
      ? meta.industryCategory
      : typeof result.industryCategory === 'string'
        ? result.industryCategory
        : null,
  );
}

export class DeliverableFulfillmentService {
  private readonly repo = new DeliverableFulfillmentRepository();
  private readonly billingRepo = new BillingRepository();
  private readonly notifications = new PaymentNotificationsService();
  private readonly publicSites = new PublicSiteRepository();
  private readonly tasks = new TasksService();
  private readonly fulfillmentMemory = new FulfillmentMemoryService();

  /** Link paid invoice/receipt onto fulfillment metadata so clients always see commercial proof. */
  private async attachCommercialInvoice(
    ctx: FulfillmentContext,
    result: FulfillmentResult,
  ): Promise<FulfillmentResult> {
    try {
      const { rows } = await this.billingRepo.getInvoiceByPaymentId(ctx.paymentId);
      const inv = rows[0] as
        | {
            id?: string;
            invoice_number?: string;
            status?: string;
            total_amount?: number | string;
            currency?: string;
            billing_details?: Record<string, unknown> | string | null;
          }
        | undefined;
      if (!inv?.id) {
        return {
          ...result,
          metadata: {
            ...(result.metadata ?? {}),
            commercialInvoice: null,
            invoiceLinked: false,
          },
        };
      }
      const details =
        typeof inv.billing_details === 'string'
          ? (() => {
              try {
                return JSON.parse(inv.billing_details) as Record<string, unknown>;
              } catch {
                return {};
              }
            })()
          : (inv.billing_details ?? {});
      const documentKind =
        typeof details.documentKind === 'string' ? details.documentKind : 'payment_receipt';
      const commercialInvoice = {
        invoiceId: inv.id,
        invoiceNumber: inv.invoice_number ?? null,
        status: inv.status ?? 'paid',
        totalAmount: inv.total_amount != null ? Number(inv.total_amount) : null,
        currency: inv.currency ?? null,
        documentKind,
        billingPortalPath: '/dashboard/billing',
      };
      return {
        ...result,
        metadata: {
          ...(result.metadata ?? {}),
          commercialInvoice,
          invoiceId: commercialInvoice.invoiceId,
          invoiceNumber: commercialInvoice.invoiceNumber,
          invoiceLinked: true,
        },
      };
    } catch (err) {
      logger.warn('Commercial invoice attach failed', {
        paymentId: ctx.paymentId,
        error: err instanceof Error ? err.message : String(err),
      });
      return {
        ...result,
        metadata: {
          ...(result.metadata ?? {}),
          commercialInvoice: null,
          invoiceLinked: false,
        },
      };
    }
  }

  isEnabled(): boolean {
    return config.deliverableFulfillment.enabled;
  }

  /** Fire-and-forget after payment confirm — idempotent per payment_id. */
  dispatchAfterPaymentConfirm(input: FulfillmentEnqueueInput): void {
    if (!this.isEnabled()) {
      logger.info('Deliverable fulfillment disabled — skipping', { paymentId: input.paymentId });
      return;
    }

    void this.enqueueAndRun(input).catch((err: unknown) => {
      logger.error('Deliverable fulfillment dispatch failed', {
        paymentId: input.paymentId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  private resolveDeliverableId(input: FulfillmentEnqueueInput): string | null {
    if (input.purchaseType === 'deliverable' && input.deliverableId) {
      return input.deliverableId.trim();
    }
    if (input.purchaseType === 'platform_plan' && input.planSlug) {
      return resolvePlanDeliverableId(input.planSlug);
    }
    return null;
  }

  private canReleaseToClient(checklist: FulfillmentChecklistResult | null): boolean {
    if (!config.deliverableFulfillment.blockReleaseUntilChecklistPasses) return true;
    if (!config.deliverableFulfillment.autoChecklistEnabled) return true;
    return checklist?.passed === true;
  }

  private scheduleQualityRetry(
    input: FulfillmentEnqueueInput,
    attemptNumber: number,
    retryNotes: string,
  ): void {
    void this.enqueueAndRun(input, { retryNotes, attemptNumber }).catch((err: unknown) => {
      logger.error('Automated quality retry failed', {
        paymentId: input.paymentId,
        attemptNumber,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  private buildGenerationHints(input: {
    attemptNumber: number;
    retryNotes?: string | null;
    paymentId: string;
    jobId: string;
    clientName: string;
    deliverableId: string;
    industryCategory?: string | null;
  }): FulfillmentGenerationHints {
    const industry = (input.industryCategory || '').trim();
    const ctx = industry
      ? getPackageIndustryContext(input.deliverableId, industry)
      : null;
    return {
      attemptNumber: input.attemptNumber,
      retryNotes: input.retryNotes?.trim() || undefined,
      orderIdentity: buildOrderIdentity(input.paymentId, input.jobId),
      uniquenessBrief: {
        clientName: input.clientName.trim() || 'Client',
        industryLabel: ctx?.industryLabel ?? (industry || 'general'),
        primaryProblem: ctx?.primaryProblem ?? `${input.clientName} needs scoped delivery for ${input.deliverableId}`,
        secondaryProblems: ctx?.secondaryProblems?.slice(0, 8) ?? [],
        industryPainPoints: ctx?.industryPainPoints?.slice(0, 6) ?? [],
        businessOutcome: ctx?.businessOutcome ?? 'Order-specific pack delivered to portal',
      },
    };
  }

  private async attachMemoryHints(
    hints: FulfillmentGenerationHints,
    userId: string,
    deliverableId: string,
  ): Promise<FulfillmentGenerationHints> {
    const memoryHints = await this.fulfillmentMemory.recallHints(userId, deliverableId);
    if (!memoryHints.length) return hints;
    return { ...hints, memoryHints };
  }

  private resolveAttemptNumber(job: FulfillmentJobRow | null, override?: number): number {
    if (override != null && override >= 1) return override;
    return DeliverableFulfillmentRepository.readAttemptNumber(job?.result);
  }

  private async runFulfillmentWithChecklist(
    ctx: FulfillmentContext,
    handler: NonNullable<ReturnType<typeof resolveDeliverableFulfillmentHandler>>,
    attemptNumber: number,
    retryNotes?: string | null,
  ): Promise<FulfillmentRunOutcome> {
    const maxChecklistRetries = Math.max(0, config.deliverableFulfillment.maxChecklistRetries);
    let lastResult: FulfillmentResult | null = null;
    let lastChecklist: FulfillmentChecklistResult | null = null;
    let currentAttempt = attemptNumber;
    let notes = retryNotes ?? null;
    let startedAt = new Date();

    for (let checklistTry = 0; checklistTry <= maxChecklistRetries; checklistTry += 1) {
      const hints = await this.attachMemoryHints(
        this.buildGenerationHints({
          attemptNumber: currentAttempt,
          retryNotes: notes,
          paymentId: ctx.paymentId,
          jobId: ctx.jobId,
          clientName: ctx.clientName,
          deliverableId: ctx.deliverableId,
          industryCategory: ctx.industryCategory,
        }),
        ctx.userId,
        ctx.deliverableId,
      );

      const runCtx: FulfillmentContext = { ...ctx, generationHints: hints };
      startedAt = new Date();
      lastResult = await this.attachCommercialInvoice(ctx, await handler.fulfill(runCtx));

      if (!config.deliverableFulfillment.autoChecklistEnabled) {
        return { result: lastResult, checklist: null, attemptNumber: currentAttempt, startedAt };
      }

      lastChecklist = runFulfillmentQualityChecklist(ctx.deliverableId, lastResult);
      if (lastChecklist.passed) {
        return { result: lastResult, checklist: lastChecklist, attemptNumber: currentAttempt, startedAt };
      }

      if (checklistTry >= maxChecklistRetries) {
        logger.warn('Fulfillment checklist failed after retries', {
          paymentId: ctx.paymentId,
          deliverableId: ctx.deliverableId,
          score: lastChecklist.score,
        });
        break;
      }

      notes = [notes, formatChecklistFailures(lastChecklist)].filter(Boolean).join('\n\n');
      currentAttempt += 1;
      logger.info('Fulfillment checklist retry', {
        paymentId: ctx.paymentId,
        deliverableId: ctx.deliverableId,
        attempt: currentAttempt,
      });
    }

    return {
      result: lastResult!,
      checklist: lastChecklist,
      attemptNumber: currentAttempt,
      startedAt,
    };
  }

  async enqueueAndRun(
    input: FulfillmentEnqueueInput,
    opts?: { retryNotes?: string | null; attemptNumber?: number },
  ): Promise<Record<string, unknown> | null> {
    const deliverableId = this.resolveDeliverableId(input);
    if (!deliverableId) {
      logger.warn('No deliverable mapping for fulfillment', input);
      return null;
    }

    const existing = await this.repo.getByPaymentId(input.paymentId);
    if (existing?.status === 'completed' && existing.review_status !== 'rejected') {
      return existing.result;
    }

    let job = existing;
    if (!job) {
      job = await this.repo.createJob({
        paymentId: input.paymentId,
        userId: input.userId,
        purchaseType: input.purchaseType,
        deliverableId,
        planSlug: input.planSlug ?? null,
      });
    }
    if (!job) {
      job = await this.repo.getByPaymentId(input.paymentId);
    }
    if (!job) return null;
    if (job.status === 'completed' && job.review_status !== 'rejected') return job.result;
    if (job.status === 'running') return null;

    await this.repo.markRunning(job.id);

    let failureRecorded = false;
    try {
      const clientName = (input.clientName ?? 'Client').trim();
      const attemptNumber = this.resolveAttemptNumber(job, opts?.attemptNumber);
      const retryNotes = opts?.retryNotes ?? job.review_notes;

      // Industry packages (`landing__healthcare`) lock industry into the SKU itself.
      const lockedIndustry = industrySlugFromDeliverableId(deliverableId);
      const industryCategory =
        lockedIndustry ?? normalizeFulfillmentIndustry(input.industryCategory);
      if (!lockedIndustry && input.industryCategory != null && industryCategory == null) {
        logger.warn('Fulfillment received blank industryCategory — treating as unset', {
          paymentId: input.paymentId,
          deliverableId,
        });
      }

      const ctx: FulfillmentContext = {
        paymentId: input.paymentId,
        userId: input.userId,
        deliverableId,
        jobId: job.id,
        clientName: clientName.length >= 2 ? clientName : 'Client',
        clientEmail: input.clientEmail ?? null,
        industryCategory,
        planSlug: input.planSlug ?? null,
        purchaseType: input.purchaseType,
        comboComponentPackageIds: input.comboComponentPackageIds ?? null,
      };

      const handler = resolveDeliverableFulfillmentHandler(deliverableId);
      if (!handler) {
        throw new Error(`No fulfillment handler for deliverable: ${deliverableId}`);
      }

      const outcome = await this.runFulfillmentWithChecklist(ctx, handler, attemptNumber, retryNotes);

      if (!this.canReleaseToClient(outcome.checklist)) {
        const maxAttempts = Math.max(1, config.deliverableFulfillment.maxRetryAttempts);
        if (attemptNumber < maxAttempts && outcome.checklist) {
          await this.repo.resetForAutomatedRetry(job.id);
          logger.info('Automated quality gate failed — scheduling retry', {
            paymentId: input.paymentId,
            nextAttempt: attemptNumber + 1,
            score: outcome.checklist.score,
          });
          this.scheduleQualityRetry(
            input,
            attemptNumber + 1,
            formatChecklistFailures(outcome.checklist),
          );
          return null;
        }
        const failMsg = outcome.checklist
          ? `Automated quality gate failed: ${formatChecklistFailures(outcome.checklist)}`
          : 'Automated quality gate failed';
        await this.repo.markFailed(job.id, failMsg, {
          deliverableId,
          fulfillmentMeta: { attemptNumber, checklist: outcome.checklist },
        });
        failureRecorded = true;
        await this.alertAdminFailed(input, deliverableId, failMsg);
        throw new Error(failMsg);
      }

      const supersededSiteSlugs = await this.archiveSupersededSites(input.paymentId, outcome.startedAt);
      await this.createAuditTask(ctx, outcome.result);

      const requireQa = config.deliverableFulfillment.requireQaBeforeRelease;
      const reviewStatus = requireQa ? 'pending_review' : 'approved';

      const payload = {
        jobId: job.id,
        deliverableId,
        projectId: outcome.result.projectId ?? null,
        publicUrl: outcome.result.publicUrl ?? null,
        artifacts: outcome.result.artifacts.map((a) => ({
          type: a.type,
          filename: a.filename,
          downloadLabel: a.downloadLabel,
          storagePath: a.storagePath,
        })),
        status: outcome.result.status,
        automated: true,
        reviewStatus,
        // Always persist industry on job result when provided (remote admin verify).
        industryCategory,
        metadata: {
          ...(outcome.result.metadata ?? {}),
          industryCategory,
          ...(supersededSiteSlugs.length ? { supersededSiteSlugs } : {}),
        },
        fulfillmentMeta: {
          attemptNumber: outcome.attemptNumber,
          checklist: outcome.checklist,
          learningLoopEnabled: config.deliverableFulfillment.learningLoopEnabled,
        },
      };

      await this.repo.markCompleted(job.id, payload, reviewStatus);

      if (requireQa) {
        await this.notifyAdminQaPending(ctx, outcome.result, outcome.checklist);
      } else {
        await this.notifyClient(ctx, outcome.result);
        await this.fulfillmentMemory.rememberSuccess({
          userId: ctx.userId,
          deliverableId,
          industryCategory: ctx.industryCategory,
          paymentId: ctx.paymentId,
          result: outcome.result,
          checklist: outcome.checklist ?? undefined,
        });
      }

      return payload;
    } catch (err) {
      if (!failureRecorded) {
        const message = err instanceof Error ? err.message : String(err);
        await this.repo.markFailed(job.id, message);
        await this.alertAdminFailed(input, deliverableId, message);
      }
      throw err;
    }
  }

  /** Sites published by earlier runs of this payment (admin or automated retries) go offline. */
  private async archiveSupersededSites(paymentId: string, createdBefore: Date): Promise<string[]> {
    try {
      const slugs = await this.publicSites.archiveSupersededPaymentSites(paymentId, createdBefore);
      if (slugs.length) {
        logger.info('Archived superseded client sites after re-delivery', { paymentId, slugs });
      }
      return slugs;
    } catch (err) {
      logger.warn('Could not archive superseded client sites', {
        paymentId,
        error: err instanceof Error ? err.message : String(err),
      });
      return [];
    }
  }

  /** One alert per final failure: admin email when an address is set, Telegram when configured. */
  private async alertAdminFailed(
    input: FulfillmentEnqueueInput,
    deliverableId: string,
    error: string,
  ): Promise<void> {
    const notifyEmail = config.paymentNotifyEmail.trim() || config.admin.email.trim() || null;
    try {
      await this.notifications.sendDeliverableFailedToAdmin({
        toEmail: notifyEmail,
        clientName: (input.clientName ?? 'Client').trim() || 'Client',
        deliverableName: getDeliverable(deliverableId)?.name ?? deliverableId,
        paymentId: input.paymentId,
        error,
      });
    } catch (err) {
      logger.warn('Fulfillment failure admin email skipped', {
        paymentId: input.paymentId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private async createAuditTask(ctx: FulfillmentContext, result: FulfillmentResult): Promise<void> {
    const deliverable = getDeliverable(ctx.deliverableId);
    try {
      await this.tasks.createTask(ctx.userId, {
        type: 'deliverable_fulfillment',
        name: `Deliver ${deliverable?.name ?? ctx.deliverableId}`,
        description: `Automated fulfillment completed — ${result.artifacts.length} artifact(s), status ${result.status}.`,
        payload: {
          paymentId: ctx.paymentId,
          deliverableId: ctx.deliverableId,
          projectId: result.projectId,
          publicUrl: result.publicUrl,
          artifactCount: result.artifacts.length,
        },
      }, { enforcePlanLimit: false });
    } catch (err) {
      logger.warn('Fulfillment audit task skipped', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private async notifyAdminQaPending(
    ctx: FulfillmentContext,
    result: FulfillmentResult,
    checklist: FulfillmentChecklistResult | null,
  ): Promise<void> {
    const deliverable = getDeliverable(ctx.deliverableId);
    const notifyEmail = config.paymentNotifyEmail.trim() || config.admin.email;
    if (!notifyEmail) return;
    try {
      await this.notifications.sendDeliverableQaPendingToAdmin({
        toEmail: notifyEmail,
        clientName: ctx.clientName,
        deliverableName: deliverable?.name ?? ctx.deliverableId,
        paymentId: ctx.paymentId,
        artifactCount: result.artifacts.length,
        publicUrl: result.publicUrl ?? undefined,
      });
      if (checklist && !checklist.passed) {
        logger.warn('Fulfillment sent to QA with checklist warnings', {
          paymentId: ctx.paymentId,
          score: checklist.score,
          failures: formatChecklistFailures(checklist),
        });
      }
    } catch (err) {
      logger.warn('QA pending admin notify skipped', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async approveRelease(paymentId: string): Promise<Record<string, unknown> | null> {
    const job = await this.repo.getByPaymentId(paymentId);
    if (!job || job.status !== 'completed') return null;
    if (job.review_status === 'approved') return job.result;

    const updated = await this.repo.setReviewStatus(paymentId, 'approved');
    if (!updated) return null;

    const result = updated.result as Record<string, unknown>;
    const artifacts = Array.isArray(result.artifacts) ? result.artifacts : [];
    const user = await this.lookupUser(job.user_id);
    const meta = (result.fulfillmentMeta as Record<string, unknown> | undefined) ?? {};
    const checklist = meta.checklist as FulfillmentChecklistResult | undefined;
    const industryCategory = industryFromResultMetadata(result);

    const ctx: FulfillmentContext = {
      paymentId,
      userId: job.user_id,
      deliverableId: job.deliverable_id ?? 'unknown',
      jobId: job.id,
      clientName: this.resolveBrandFromUser(user),
      clientEmail: user?.email ?? null,
      industryCategory,
      planSlug: job.plan_slug,
      purchaseType: job.purchase_type,
    };

    const fulfillmentResult: FulfillmentResult = {
      artifacts: artifacts
        .map((a) => {
          const art = a as Record<string, unknown>;
          return {
            type: String(art.type ?? 'file'),
            filename: String(art.filename ?? ''),
            storagePath: String(art.storagePath ?? ''),
            downloadLabel: typeof art.downloadLabel === 'string' ? art.downloadLabel : undefined,
          };
        })
        .filter((a) => a.filename && a.storagePath),
      status: 'completed',
      publicUrl: typeof result.publicUrl === 'string' ? result.publicUrl : null,
      metadata: {
        ...((result.metadata as Record<string, unknown>) ?? {}),
        industryCategory,
      },
      projectId: typeof result.projectId === 'string' ? result.projectId : undefined,
    };

    if (user?.email) {
      await this.notifyClient(ctx, fulfillmentResult);
    }

    await this.fulfillmentMemory.rememberSuccess({
      userId: job.user_id,
      deliverableId: job.deliverable_id ?? 'unknown',
      industryCategory,
      paymentId,
      result: fulfillmentResult,
      checklist,
    });

    logger.info('Fulfillment QA approved', { paymentId, deliverable: job.deliverable_id });
    return updated.result;
  }

  async rejectRelease(paymentId: string, notes?: string): Promise<boolean> {
    const job = await this.repo.getByPaymentId(paymentId);
    if (!job || job.status !== 'completed') return false;

    const updated = await this.repo.setReviewStatus(paymentId, 'rejected', notes ?? null);
    if (!updated) return false;

    const attemptNumber = DeliverableFulfillmentRepository.readAttemptNumber(updated.result);
    const maxRetries = Math.max(0, config.deliverableFulfillment.maxRetryAttempts);

    if (!config.deliverableFulfillment.learningLoopEnabled || attemptNumber >= maxRetries) {
      logger.info('Fulfillment QA rejected — no auto retry', {
        paymentId,
        attemptNumber,
        maxRetries,
      });
      return true;
    }

    const reset = await this.repo.resetForRetry(paymentId, notes ?? null);
    if (!reset) return true;

    const user = await this.lookupUser(job.user_id);
    const nextAttempt = attemptNumber + 1;

    logger.info('Fulfillment QA rejected — scheduling retry', {
      paymentId,
      nextAttempt,
      maxRetries,
    });

    void this.enqueueAndRun(
      {
        paymentId,
        userId: job.user_id,
        purchaseType: job.purchase_type,
        deliverableId: job.deliverable_id,
        planSlug: job.plan_slug,
        industryCategory: industryFromResultMetadata(job.result),
        clientName: this.resolveBrandFromUser(user),
        clientEmail: user?.email ?? null,
      },
      { retryNotes: notes ?? null, attemptNumber: nextAttempt },
    ).catch((err: unknown) => {
      logger.error('Fulfillment QA retry failed', {
        paymentId,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    return true;
  }

  /** Admin "retry delivery" for a failed or stuck job; the run itself continues in the background. */
  async retryDelivery(paymentId: string): Promise<boolean> {
    const job = await this.repo.resetForManualRetry(paymentId, STALE_JOB_MINUTES);
    if (!job) return false;

    const [user, industryCategory] = await Promise.all([
      this.lookupUser(job.user_id),
      this.repo.getPaymentIndustryCategory(paymentId),
    ]);
    logger.info('Fulfillment manual retry queued', { paymentId, deliverable: job.deliverable_id });

    void this.enqueueAndRun({
      paymentId,
      userId: job.user_id,
      purchaseType: job.purchase_type,
      deliverableId: job.deliverable_id,
      planSlug: job.plan_slug,
      industryCategory,
      clientName: this.resolveBrandFromUser(user),
      clientEmail: user?.email ?? null,
    }).catch((err: unknown) => {
      logger.error('Fulfillment manual retry failed', {
        paymentId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
    return true;
  }

  private async lookupUser(
    userId: string,
  ): Promise<{ email: string; name: string; company: string | null } | null> {
    try {
      const { query } = await import('../../../database/connection');
      const { rows } = await query<{ email: string; name: string; company: string | null }>(
        `SELECT email, name, company FROM users WHERE id = $1 LIMIT 1`,
        [userId],
      );
      return rows[0] ?? null;
    } catch {
      return null;
    }
  }

  private resolveBrandFromUser(user: { name?: string | null; company?: string | null } | null): string {
    const company = user?.company?.trim() ?? '';
    if (company.length >= 2) return company;
    const name = user?.name?.trim() ?? '';
    if (name.length >= 2 && !/^(system\s*admin|admin|administrator)$/i.test(name)) return name;
    return 'Client';
  }

  private async notifyClient(ctx: FulfillmentContext, result: FulfillmentResult): Promise<void> {
    if (!ctx.clientEmail) return;

    const deliverable = getDeliverable(ctx.deliverableId);
    const pdfAttachments = result.artifacts
      .filter((a) => a.filename.endsWith('.pdf') && fs.existsSync(a.storagePath))
      .map((a) => ({
        filename: a.filename,
        content: fs.readFileSync(a.storagePath),
        contentType: 'application/pdf',
      }));

    const inv = result.metadata?.commercialInvoice as
      | { invoiceNumber?: string | null; billingPortalPath?: string }
      | undefined;
    const invoiceHint = inv?.invoiceNumber
      ? `Invoice ${inv.invoiceNumber} is in Billing (${inv.billingPortalPath ?? '/dashboard/billing'}).`
      : 'Your paid invoice / payment receipt is available under Billing in the client portal.';

    // The job is already completed and downloadable in the portal; a failed email must not
    // flip a paid delivery to failed (callers mark the job failed on any throw).
    try {
      await this.notifications.sendDeliverableReadyToClient({
        toEmail: ctx.clientEmail,
        toName: ctx.clientName,
        deliverableName: deliverable?.name ?? ctx.deliverableId,
        deliverableId: ctx.deliverableId,
        publicUrl: result.publicUrl ?? undefined,
        paymentId: ctx.paymentId,
        artifactLabels: [
          ...result.artifacts.map((a) => a.downloadLabel ?? a.filename),
          invoiceHint,
        ],
        attachments: pdfAttachments.length ? pdfAttachments : undefined,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn('Delivery email to client failed — deliverable remains available in portal', {
        paymentId: ctx.paymentId,
        deliverableId: ctx.deliverableId,
        error: message,
      });
      void adminOpsNotifier.notify('system_error', [
        `Delivery email failed (client can still download in portal)`,
        `Payment: ${ctx.paymentId}`,
        `Deliverable: ${ctx.deliverableId}`,
        message,
      ]);
    }
  }
}

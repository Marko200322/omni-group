import { DeliverableDocumentGeneratorService } from '../../service/deliverable-document-generator.service';
import { ClientDeliverableBootstrapService } from '../../service/client-deliverable-bootstrap.service';
import { AutonomyOrchestratorService } from '../../../autonomy-loop/service/autonomy-orchestrator.service';
import { ProductFactoryService } from '../../../product-factory/service/product-factory.service';
import { getDeliverable } from '../deliverable-catalog';
import { carePlanScope } from '../package-maintenance-tiers';
import { loadPaidCareTierId } from '../care-plan-tier';
import {
  buildDocumentQualityMetadata,
  persistDeliverablePdf,
  persistMarkdownBundle,
  persistSupportHealthCheck,
} from './artifact-helpers';
import type { DeliverableFulfillmentHandler, FulfillmentContext, FulfillmentResult } from './types';
import { industryCategoryToClosedLoopSlug } from '../../../../shared/industry/industry-catalog';
import logger from '../../../../utils/logger';

const docs = new DeliverableDocumentGeneratorService();
const autonomy = new AutonomyOrchestratorService();
const bootstrap = new ClientDeliverableBootstrapService();
const factory = new ProductFactoryService();

async function createRetainerProject(ctx: FulfillmentContext, title: string, description: string) {
  const pipeline = await factory.runAutomatedClientOrder({
    userId: ctx.userId,
    paymentId: ctx.paymentId,
    deliverableId: ctx.deliverableId,
    slug: `retainer-${ctx.paymentId.replace(/-/g, '').slice(0, 16)}`,
    name: title,
    description,
    clientName: ctx.clientName,
    clientEmail: ctx.clientEmail ?? null,
    industryCategory: ctx.industryCategory ?? null,
    publishSite: false,
    skipWebsite: true,
    generationHints: ctx.generationHints,
  });
  return pipeline.projectId as string;
}

export const retainerFulfillmentHandler: DeliverableFulfillmentHandler = {
  ids: ['support-priority', 'support-dedicated', 'lead-gen-retainer', 'ai-support-retainer'] as const,

  async fulfill(ctx: FulfillmentContext): Promise<FulfillmentResult> {
    const deliverable = getDeliverable(ctx.deliverableId)!;
    const doc = await docs.generateRetainerWelcome({
      deliverableId: ctx.deliverableId,
      clientName: ctx.clientName,
      industryCategory: ctx.industryCategory,
    });
    const pdf = await persistDeliverablePdf({
      ctx,
      doc,
      artifactType: 'retainer_welcome',
      filename: `${ctx.deliverableId}-welcome.pdf`,
    });
    const enriched = pdf.doc;
    const md = await persistMarkdownBundle({ ctx, doc: enriched, artifactType: 'retainer_welcome_md' });
    const docMeta = buildDocumentQualityMetadata(enriched, ctx, {
      pdfBytes: pdf.pdfBytes,
      pdfPageCount: pdf.pdfPageCount,
    });

    const projectId = await createRetainerProject(
      ctx,
      enriched.title,
      enriched.sections.map((s) => `${s.heading}: ${s.body.slice(0, 100)}`).join('\n'),
    );

    const modules = deliverable.modules ?? [];
    const artifacts = [pdf.artifact, md];
    let leadGenStats = null as Awaited<ReturnType<typeof bootstrap.runLeadGenKickoff>> | null;
    let crmBootstrap = null as Awaited<ReturnType<typeof bootstrap.seedCrmPipeline>> | null;
    let modulesActivated: string[] = [];
    let supportAutomation: {
      modulesActivated: string[];
      slaHours: number;
      kickoffTicketId?: string;
      ticketCategories?: string[];
    } | null = null;
    let kickoffTicketId: string | undefined;

    const carePlan = ctx.deliverableId === 'support-priority' ? carePlanScope(await loadPaidCareTierId(ctx.paymentId)) : null;

    if (ctx.deliverableId === 'support-priority' || ctx.deliverableId === 'support-dedicated') {
      supportAutomation = await bootstrap.bootstrapAutomatedSupport({
        userId: ctx.userId,
        clientName: ctx.clientName,
        deliverableId: ctx.deliverableId,
        industryCategory: ctx.industryCategory,
        paymentId: ctx.paymentId,
        ...(carePlan ? { slaHours: carePlan.slaHours } : {}),
      });
      modulesActivated = supportAutomation.modulesActivated;
      kickoffTicketId = supportAutomation.kickoffTicketId;
      artifacts.push(
        ...(await persistSupportHealthCheck({
          ctx,
          slaHours: supportAutomation.slaHours,
          kickoffTicketId,
        })),
        bootstrap.saveSlaOnboardingPack({
          userId: ctx.userId,
          paymentId: ctx.paymentId,
          clientName: ctx.clientName,
          deliverableId: ctx.deliverableId,
          slaHours: supportAutomation.slaHours,
          modulesActivated,
          ticketCategories: supportAutomation.ticketCategories,
          kickoffTicketId,
          industryCategory: ctx.industryCategory,
          ...(carePlan ? { careTierId: carePlan.tierId } : {}),
        }),
        bootstrap.saveSupportFaqSeed({
          userId: ctx.userId,
          paymentId: ctx.paymentId,
          clientName: ctx.clientName,
          industryCategory: ctx.industryCategory,
        }),
      );
    }

    if (ctx.deliverableId === 'lead-gen-retainer') {
      const pack = bootstrap.resolvePack(ctx.industryCategory);
      leadGenStats = await bootstrap.runLeadGenKickoff({
        userId: ctx.userId,
        industryCategory: ctx.industryCategory,
        pack,
      });
      crmBootstrap = await bootstrap.seedCrmPipeline({
        userId: ctx.userId,
        clientName: ctx.clientName,
        clientEmail: ctx.clientEmail,
        industryCategory: ctx.industryCategory,
        pack,
      });
      leadGenStats = {
        ...leadGenStats,
        sampleLeadsSeeded: crmBootstrap.importedLeads,
      };
      const opsTaskIds = await bootstrap.seedLeadGenOpsTasks({
        userId: ctx.userId,
        clientName: ctx.clientName,
        pack,
        channelStatuses: leadGenStats.channelStatuses,
      });
      kickoffTicketId = await bootstrap.openKickoffSupportTicket({
        userId: ctx.userId,
        clientName: ctx.clientName,
        deliverableId: ctx.deliverableId,
        slaHours: 48,
        industryCategory: ctx.industryCategory,
      });
      artifacts.push(
        bootstrap.saveLeadGenAnalysisPack({
          userId: ctx.userId,
          paymentId: ctx.paymentId,
          clientName: ctx.clientName,
          stats: leadGenStats,
        }),
        bootstrap.saveLeadGenReport({
          userId: ctx.userId,
          paymentId: ctx.paymentId,
          pack,
          stats: leadGenStats,
          clientName: ctx.clientName,
          sampleLeadsSeeded: crmBootstrap.importedLeads,
        }),
        bootstrap.saveLeadGenPipelineWorkspace({
          userId: ctx.userId,
          paymentId: ctx.paymentId,
          pack,
          clientName: ctx.clientName,
          stats: leadGenStats,
        }),
        bootstrap.saveSlaOnboardingPack({
          userId: ctx.userId,
          paymentId: ctx.paymentId,
          clientName: ctx.clientName,
          deliverableId: ctx.deliverableId,
          slaHours: 48,
          modulesActivated: modules,
          kickoffTicketId,
          industryCategory: ctx.industryCategory,
          channelStatuses: leadGenStats.channelStatuses,
          extras: {
            mode: leadGenStats.mode,
            workspaceId: leadGenStats.workspaceId ?? null,
            liveLeadsGenerated: leadGenStats.leadsGenerated,
            sampleLeadsSeeded: crmBootstrap.importedLeads,
            analysisRules: leadGenStats.analysis.rulesVersion,
            huntReady: leadGenStats.analysis.huntReady,
            huntGate: leadGenStats.hunt.gate.reason,
            rawFetched: leadGenStats.hunt.rawFetched,
            hotLeads: leadGenStats.hunt.hotCount,
            opsTaskIds,
            note: 'Analysis→hot hunt — live Apollo/Hunter only when analysis huntReady + LEAD_LIVE_HARVEST_ON_KICKOFF + enrichment keys; ads stay CONFIGURATION REQUIRED until CONNECTED.',
          },
        }),
      );
      modulesActivated = await bootstrap.activateModules({
        userId: ctx.userId,
        moduleSlugs: modules,
        clientName: ctx.clientName,
        industryCategory: ctx.industryCategory,
      });
    }

    let aiSupportSetup: {
      modulesActivated: string[];
      ragSeeded: boolean;
      ragRecallHits?: number;
      avatarProvider?: string;
      avatarConfigured?: boolean;
      configurationRequired?: string[];
    } | null = null;

    if (ctx.deliverableId === 'ai-support-retainer') {
      const aiSetup = await bootstrap.bootstrapAiSupportRetainer({
        userId: ctx.userId,
        clientName: ctx.clientName,
        paymentId: ctx.paymentId,
        industryCategory: ctx.industryCategory,
        moduleSlugs: modules,
      });
      modulesActivated = aiSetup.modulesActivated;
      kickoffTicketId = aiSetup.kickoffTicketId;
      aiSupportSetup = {
        modulesActivated: aiSetup.modulesActivated,
        ragSeeded: aiSetup.ragSeeded,
        ragRecallHits: aiSetup.ragRecallHits,
        avatarProvider: aiSetup.avatarProvision?.provider,
        avatarConfigured: aiSetup.avatarProvision?.configured,
        configurationRequired: aiSetup.configurationRequired,
      };
      artifacts.push(
        aiSetup.setupArtifact,
        aiSetup.knowledgeBaseArtifact,
        aiSetup.faqArtifact,
        bootstrap.saveSlaOnboardingPack({
          userId: ctx.userId,
          paymentId: ctx.paymentId,
          clientName: ctx.clientName,
          deliverableId: ctx.deliverableId,
          slaHours: 24,
          modulesActivated,
          kickoffTicketId,
          industryCategory: ctx.industryCategory,
          extras: {
            ragSeeded: aiSetup.ragSeeded,
            avatarConfigured: aiSetup.avatarProvision?.configured ?? false,
            avatarProvider: aiSetup.avatarProvision?.provider ?? null,
            configurationRequired: aiSetup.configurationRequired,
            note: aiSetup.avatarProvision?.configured
              ? 'Avatar + RAG + ticket queue provisioned.'
              : 'CONFIGURATION REQUIRED for HeyGen/D-ID — KB + FAQ + ticket queue still delivered.',
          },
        }),
      );
    }

    if (
      modules.includes('outreach') ||
      modules.includes('client-hunter') ||
      ctx.deliverableId === 'lead-gen-retainer'
    ) {
      try {
        const verticalSlug = industryCategoryToClosedLoopSlug(ctx.industryCategory);
        await autonomy.runClosedLoopForVertical(ctx.userId, verticalSlug, { runDeploy: false });
      } catch (err) {
        logger.warn('Retainer autonomy bootstrap skipped', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const resolvedTicketId = kickoffTicketId ?? supportAutomation?.kickoffTicketId;
    let status: 'completed' | 'partial' = 'completed';
    if (
      (ctx.deliverableId === 'support-priority' ||
        ctx.deliverableId === 'support-dedicated' ||
        ctx.deliverableId === 'ai-support-retainer') &&
      !resolvedTicketId
    ) {
      status = 'partial';
    }
    if (ctx.deliverableId === 'ai-support-retainer') {
      const hits = Number(aiSupportSetup?.ragRecallHits ?? 0);
      if (!aiSupportSetup?.ragSeeded || hits < 1) status = 'partial';
    }

    return {
      projectId,
      artifacts,
      status,
      metadata: {
        ...docMeta,
        modulesActivated,
        crmBootstrap,
        billing: deliverable.billing,
        industryCategory: ctx.industryCategory ?? null,
        leadGenStats,
        lastMonthlyLeadGenAt:
          ctx.deliverableId === 'lead-gen-retainer' ? new Date().toISOString() : undefined,
        supportAutomation,
        carePlan: carePlan ?? undefined,
        aiSupportSetup: aiSupportSetup ?? undefined,
        kickoffTicketId: resolvedTicketId ?? null,
        clientName: ctx.clientName,
        lastMonthlyHealthCheckAt:
          ctx.deliverableId === 'support-priority' || ctx.deliverableId === 'support-dedicated'
            ? new Date().toISOString()
            : undefined,
        retainerWorkspace: true,
        ...(status === 'partial'
          ? {
              reason: !resolvedTicketId
                ? 'kickoff_ticket_missing'
                : 'support_kb_recall_failed',
            }
          : {}),
      },
    };
  },
};

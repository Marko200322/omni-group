import logger from '../../utils/logger';
import { runDominusSwarmBatch } from '../dominus-swarm/dominus-swarm.runner';
import { SupportTicketAgentService } from '../support/service/support-ticket-agent.service';
import {
  executeExportData,
  executeGenerateReport,
  executeOmnigameValidate,
  executeOmnitubePipeline,
  executeScrapeUrl,
  executeSendEmail,
  executeTitanixPipeline,
  executeCrmPipeline,
} from './task-executors';

/**
 * Audit-trail tasks written by deliverable fulfillment / client bootstrap. The work already happened
 * in the caller; the queue only moves them to `completed`, so there is nothing to execute.
 */
export const RECORD_ONLY_TASK_TYPES = new Set([
  'deliverable_fulfillment',
  'module_activation',
  'setup_quick_onboarding',
  'lead_gen_ops',
  'support_window',
]);

export async function executeTaskByType(
  type: string,
  payload: Record<string, unknown>
): Promise<unknown> {
  switch (type) {
    case 'send_email':
      return executeSendEmail(payload);
    case 'scrape_url':
      return executeScrapeUrl(payload);
    case 'titanix_pipeline':
      return executeTitanixPipeline(payload);
    case 'omnitube_pipeline':
      return executeOmnitubePipeline(payload);
    case 'omnigame_validate':
      return executeOmnigameValidate(payload);
    case 'export_data':
      return executeExportData(payload);
    case 'generate_report':
      return executeGenerateReport(payload);
    case 'crm_pipeline':
      return executeCrmPipeline(payload);
    case 'dominus_swarm_batch':
      return runDominusSwarmBatch(payload as Parameters<typeof runDominusSwarmBatch>[0]);
    case 'support_ticket':
    case 'support_automation':
    case 'ai_support_ops':
      // Fresh agent per job so AI client/config is read at solve time (not module load).
      return new SupportTicketAgentService().solveFromJobPayload(type, payload);
    default:
      if (RECORD_ONLY_TASK_TYPES.has(type)) {
        return { executed: true, type, recordOnly: true };
      }
      logger.warn(`Unknown task type: ${type}`);
      return { executed: true, type };
  }
}

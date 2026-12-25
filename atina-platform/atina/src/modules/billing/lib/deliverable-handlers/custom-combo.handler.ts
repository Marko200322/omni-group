import type { DeliverableFulfillmentHandler, FulfillmentContext, FulfillmentResult } from './types';
import { CUSTOM_COMBO_BASE_ID } from '../custom-combo-checkout';
import { resolveBaseDeliverableId } from '../industry-package-id';
import { websiteFulfillmentHandler } from './website.handler';
import { consultingDocFulfillmentHandler } from './consulting-doc.handler';
import { setupFulfillmentHandler } from './setup.handler';
import { retainerFulfillmentHandler } from './retainer.handler';
import {
  verticalPackFulfillmentHandler,
  growthFulfillmentHandler,
} from './vertical-growth.handler';
import { customSoftwareFulfillmentHandler } from './custom-software.handler';
import { bundleFulfillmentHandler } from './bundle.handler';
import { marketingRetainerFulfillmentHandler } from './marketing-retainer.handler';
import { summarizeBundleStep } from './bundle.handler';
import { mergeBundleResults } from './bundle-steps';
import logger from '../../../../utils/logger';

const CHILD_HANDLERS: DeliverableFulfillmentHandler[] = [
  websiteFulfillmentHandler,
  consultingDocFulfillmentHandler,
  setupFulfillmentHandler,
  retainerFulfillmentHandler,
  verticalPackFulfillmentHandler,
  growthFulfillmentHandler,
  customSoftwareFulfillmentHandler,
  bundleFulfillmentHandler,
  marketingRetainerFulfillmentHandler,
];

const CHILD_BY_ID = new Map<string, DeliverableFulfillmentHandler>();
for (const handler of CHILD_HANDLERS) {
  for (const id of handler.ids) {
    CHILD_BY_ID.set(id, handler);
  }
}

function resolveChildHandler(deliverableId: string): DeliverableFulfillmentHandler | null {
  const raw = deliverableId.trim();
  const baseId = resolveBaseDeliverableId(raw);
  const handler = CHILD_BY_ID.get(baseId) ?? null;
  if (!handler) return null;
  if (baseId === raw) return handler;
  return {
    ids: handler.ids,
    async fulfill(ctx) {
      return handler.fulfill({ ...ctx, deliverableId: baseId });
    },
  };
}

export const customComboFulfillmentHandler: DeliverableFulfillmentHandler = {
  ids: [CUSTOM_COMBO_BASE_ID] as const,

  async fulfill(ctx: FulfillmentContext): Promise<FulfillmentResult> {
    const componentIds = ctx.comboComponentPackageIds ?? [];
    if (componentIds.length < 2) {
      return {
        artifacts: [],
        status: 'partial',
        metadata: {
          reason: 'missing_combo_components',
          deliverableId: ctx.deliverableId,
          expectedMinParts: 2,
        },
      };
    }

    const parts: FulfillmentResult[] = [];
    const stepResults = [];
    for (const componentId of componentIds) {
      const handler = resolveChildHandler(componentId);
      if (!handler) {
        logger.warn('Custom combo child has no handler', { componentId, paymentId: ctx.paymentId });
        continue;
      }
      try {
        const part = await handler.fulfill({ ...ctx, deliverableId: componentId });
        parts.push(part);
        stepResults.push(summarizeBundleStep(componentId, part));
      } catch (err) {
        logger.error('Custom combo child step failed', {
          componentId,
          paymentId: ctx.paymentId,
          error: err instanceof Error ? err.message : String(err),
        });
        stepResults.push({
          deliverableId: componentId,
          status: 'partial' as const,
          artifactCount: 0,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return mergeBundleResults(ctx.deliverableId, componentIds, parts, stepResults);
  },
};
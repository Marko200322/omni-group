import type { NextFunction, Request, Response } from 'express';
import { config } from '../../../config';
import { getFinanceClient } from '../../../integrations/finance-client';
import { getKriptomanClient } from '../../../integrations/kriptoman-client';
import { NotFoundError } from '../../../utils/errors';

/**
 * Checkout providers beyond PayPal and IBAN transfer. Each needs its own `*_ENABLED=true` on top of its keys:
 * a key alone (for example the shared FINANCE_KEY) must not open a checkout path.
 */
export type OptionalPaymentProvider = 'stripe' | 'wise' | 'kriptoman';

export function isOptionalProviderEnabled(provider: OptionalPaymentProvider): boolean {
  switch (provider) {
    case 'stripe':
      return config.stripe.enabled && Boolean(config.stripe.secretKey?.trim());
    case 'wise':
      return config.wise.enabled && getFinanceClient().isConfigured();
    case 'kriptoman':
      return config.kriptoman.enabled && getKriptomanClient().isConfigured();
  }
}

const OPTIONAL_PROVIDER_ROUTE = /^\/(stripe|wise|kriptoman)(\/|$)/;

/** Routes of a disabled provider (checkout, webhooks, portal) answer like routes that do not exist. */
export function optionalProviderRouteGate(req: Request, _res: Response, next: NextFunction): void {
  const match = OPTIONAL_PROVIDER_ROUTE.exec(req.path);
  if (match && !isOptionalProviderEnabled(match[1] as OptionalPaymentProvider)) {
    next(new NotFoundError('Route'));
    return;
  }
  next();
}

const sendDeliverableReadyToClient = jest.fn();
const adminNotify = jest.fn().mockResolvedValue(true);

jest.mock('../../database/connection');
jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../modules/payments/service/payment-notifications.service', () => ({
  PaymentNotificationsService: jest.fn().mockImplementation(() => ({
    sendDeliverableReadyToClient: (...args: unknown[]) => sendDeliverableReadyToClient(...args),
  })),
}));
jest.mock('../../modules/admin/service/admin-ops-notifier.service', () => ({
  adminOpsNotifier: { notify: (...args: unknown[]) => adminNotify(...args) },
}));

import logger from '../../utils/logger';
import { DeliverableFulfillmentService } from '../../modules/billing/service/deliverable-fulfillment.service';
import type { FulfillmentContext, FulfillmentResult } from '../../modules/billing/lib/deliverable-handlers/types';

const ctx: FulfillmentContext = {
  paymentId: 'pay-1',
  userId: 'user-1',
  deliverableId: 'setup-quick',
  jobId: 'job-1',
  clientName: 'Acme',
  clientEmail: 'client@acme.test',
  purchaseType: 'deliverable',
};

const result: FulfillmentResult = {
  status: 'completed',
  artifacts: [{ type: 'setup_pack', filename: 'setup-quick.pdf', storagePath: '/nonexistent/setup-quick.pdf' }],
  metadata: {},
};

type NotifyClient = (c: FulfillmentContext, r: FulfillmentResult) => Promise<void>;

describe('DeliverableFulfillmentService client delivery email', () => {
  beforeEach(() => jest.clearAllMocks());

  it('does not throw when the delivery email fails, so a completed job is not marked failed', async () => {
    sendDeliverableReadyToClient.mockRejectedValueOnce(
      new Error('Email with attachments not sent — Resend failed and SMTP not configured'),
    );
    const service = new DeliverableFulfillmentService();
    const notifyClient = (service as unknown as { notifyClient: NotifyClient }).notifyClient.bind(service);

    await expect(notifyClient(ctx, result)).resolves.toBeUndefined();
    expect(sendDeliverableReadyToClient).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Delivery email to client failed'),
      expect.objectContaining({ paymentId: 'pay-1' }),
    );
    expect(adminNotify).toHaveBeenCalledWith('system_error', expect.arrayContaining(['Payment: pay-1']));
  });

  it('sends the delivery email when delivery works', async () => {
    sendDeliverableReadyToClient.mockResolvedValueOnce(undefined);
    const service = new DeliverableFulfillmentService();
    const notifyClient = (service as unknown as { notifyClient: NotifyClient }).notifyClient.bind(service);

    await notifyClient(ctx, result);
    expect(sendDeliverableReadyToClient).toHaveBeenCalledWith(
      expect.objectContaining({ toEmail: 'client@acme.test', paymentId: 'pay-1' }),
    );
    expect(adminNotify).not.toHaveBeenCalled();
  });
});

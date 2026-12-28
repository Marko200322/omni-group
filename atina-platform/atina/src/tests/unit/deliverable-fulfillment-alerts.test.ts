const repo = {
  getByPaymentId: jest.fn(),
  createJob: jest.fn(),
  markRunning: jest.fn(),
  markFailed: jest.fn(),
  markCompleted: jest.fn(),
  resetForAutomatedRetry: jest.fn(),
};
const sendDeliverableFailedToAdmin = jest.fn();
const archiveSupersededPaymentSites = jest.fn();
const adminNotify = jest.fn().mockResolvedValue(true);

jest.mock('../../database/connection');
jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../modules/billing/repository/deliverable-fulfillment.repository', () => {
  const actual = jest.requireActual('../../modules/billing/repository/deliverable-fulfillment.repository');
  return {
    ...actual,
    DeliverableFulfillmentRepository: Object.assign(jest.fn().mockImplementation(() => repo), {
      readAttemptNumber: actual.DeliverableFulfillmentRepository.readAttemptNumber,
    }),
  };
});
jest.mock('../../modules/payments/service/payment-notifications.service', () => ({
  PaymentNotificationsService: jest.fn().mockImplementation(() => ({
    sendDeliverableFailedToAdmin: (...args: unknown[]) => sendDeliverableFailedToAdmin(...args),
  })),
}));
jest.mock('../../modules/public-site/repository/public-site.repository', () => ({
  PublicSiteRepository: jest.fn().mockImplementation(() => ({
    archiveSupersededPaymentSites: (...args: unknown[]) => archiveSupersededPaymentSites(...args),
  })),
}));
jest.mock('../../modules/admin/service/admin-ops-notifier.service', () => ({
  adminOpsNotifier: { notify: (...args: unknown[]) => adminNotify(...args) },
}));

import { config } from '../../config';
import logger from '../../utils/logger';
import { DeliverableFulfillmentService } from '../../modules/billing/service/deliverable-fulfillment.service';

const job = {
  id: 'job-1',
  payment_id: 'pay-1',
  user_id: 'user-1',
  purchase_type: 'deliverable',
  deliverable_id: 'landing',
  plan_slug: null,
  status: 'pending',
  review_status: 'pending_review',
  review_notes: null,
  result: null,
};

const input = {
  paymentId: 'pay-1',
  userId: 'user-1',
  purchaseType: 'deliverable' as const,
  deliverableId: 'landing',
  industryCategory: 'retail',
  clientName: 'Acme Retail',
  clientEmail: 'owner@acme.test',
};

type Internals = {
  runFulfillmentWithChecklist: (...args: unknown[]) => Promise<unknown>;
  canReleaseToClient: (...args: unknown[]) => boolean;
  createAuditTask: (...args: unknown[]) => Promise<void>;
  notifyAdminQaPending: (...args: unknown[]) => Promise<void>;
  notifyClient: (...args: unknown[]) => Promise<void>;
};

function serviceWith(outcome: unknown | Error, releasable = true) {
  const service = new DeliverableFulfillmentService();
  const internals = service as unknown as Internals;
  if (outcome instanceof Error) {
    jest.spyOn(internals, 'runFulfillmentWithChecklist').mockRejectedValue(outcome);
  } else {
    jest.spyOn(internals, 'runFulfillmentWithChecklist').mockResolvedValue(outcome);
  }
  jest.spyOn(internals, 'canReleaseToClient').mockReturnValue(releasable);
  jest.spyOn(internals, 'createAuditTask').mockResolvedValue(undefined);
  jest.spyOn(internals, 'notifyAdminQaPending').mockResolvedValue(undefined);
  jest.spyOn(internals, 'notifyClient').mockResolvedValue(undefined);
  return service;
}

describe('DeliverableFulfillmentService failed-job alerts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    repo.getByPaymentId.mockResolvedValue(null);
    repo.createJob.mockResolvedValue(job);
    sendDeliverableFailedToAdmin.mockResolvedValue(undefined);
    archiveSupersededPaymentSites.mockResolvedValue([]);
  });

  it('alerts the admin exactly once when the handler throws', async () => {
    const service = serviceWith(new Error('Site not live after publish'));

    await expect(service.enqueueAndRun(input)).rejects.toThrow('Site not live after publish');

    expect(repo.markFailed).toHaveBeenCalledTimes(1);
    expect(sendDeliverableFailedToAdmin).toHaveBeenCalledTimes(1);
    expect(sendDeliverableFailedToAdmin).toHaveBeenCalledWith({
      toEmail: config.paymentNotifyEmail.trim() || config.admin.email.trim(),
      clientName: 'Acme Retail',
      deliverableName: expect.stringMatching(/landing/i),
      paymentId: 'pay-1',
      error: 'Site not live after publish',
    });
  });

  it('alerts the admin exactly once when the final quality gate fails (no second alert from the catch)', async () => {
    const checklist = { passed: false, score: 40, items: [] };
    const service = serviceWith(
      { result: { status: 'partial', artifacts: [] }, checklist, attemptNumber: 99, startedAt: new Date() },
      false,
    );

    await expect(service.enqueueAndRun(input, { attemptNumber: 99 })).rejects.toThrow(/quality gate failed/);

    expect(repo.markFailed).toHaveBeenCalledTimes(1);
    expect(sendDeliverableFailedToAdmin).toHaveBeenCalledTimes(1);
    expect(sendDeliverableFailedToAdmin.mock.calls[0][0].error).toMatch(/quality gate failed/);
    expect(adminNotify).not.toHaveBeenCalledWith('fulfillment_failed', expect.anything());
  });

  it('keeps the job failed (and logs) when the admin alert itself fails', async () => {
    sendDeliverableFailedToAdmin.mockRejectedValueOnce(new Error('Resend failed and SMTP not configured'));
    const service = serviceWith(new Error('boom'));

    await expect(service.enqueueAndRun(input)).rejects.toThrow('boom');

    expect(repo.markFailed).toHaveBeenCalledWith('job-1', 'boom');
    expect(logger.warn).toHaveBeenCalledWith(
      'Fulfillment failure admin email skipped',
      expect.objectContaining({ paymentId: 'pay-1' }),
    );
  });
});

describe('DeliverableFulfillmentService superseded client sites', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    repo.getByPaymentId.mockResolvedValue(null);
    repo.createJob.mockResolvedValue(job);
  });

  it('archives sites from earlier runs of the payment once a re-run passes, and records them', async () => {
    const startedAt = new Date('2026-12-26T10:00:00Z');
    archiveSupersededPaymentSites.mockResolvedValueOnce(['acme-retail-pay1-old']);
    const service = serviceWith({
      result: { status: 'completed', artifacts: [], publicUrl: '/sites/acme-retail-pay1-new' },
      checklist: { passed: true, score: 100, items: [] },
      attemptNumber: 1,
      startedAt,
    });

    await service.enqueueAndRun(input);

    expect(archiveSupersededPaymentSites).toHaveBeenCalledWith('pay-1', startedAt);
    const payload = repo.markCompleted.mock.calls[0][1] as { metadata: Record<string, unknown> };
    expect(payload.metadata.supersededSiteSlugs).toEqual(['acme-retail-pay1-old']);
  });

  it('does not archive anything when the re-run fails', async () => {
    sendDeliverableFailedToAdmin.mockResolvedValue(undefined);
    const service = serviceWith(new Error('publish failed'));

    await expect(service.enqueueAndRun(input)).rejects.toThrow('publish failed');
    expect(archiveSupersededPaymentSites).not.toHaveBeenCalled();
  });

  it('still completes the delivery when archiving fails', async () => {
    archiveSupersededPaymentSites.mockRejectedValueOnce(new Error('db down'));
    const service = serviceWith({
      result: { status: 'completed', artifacts: [] },
      checklist: { passed: true, score: 100, items: [] },
      attemptNumber: 1,
      startedAt: new Date(),
    });

    await service.enqueueAndRun(input);
    expect(repo.markCompleted).toHaveBeenCalledTimes(1);
    const payload = repo.markCompleted.mock.calls[0][1] as { metadata: Record<string, unknown> };
    expect(payload.metadata.supersededSiteSlugs).toBeUndefined();
  });
});

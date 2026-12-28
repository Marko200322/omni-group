const createNotification = jest.fn();
const createTask = jest.fn();
const ensureOrganization = jest.fn();
const claimPortalWelcomeNotification = jest.fn();
const releasePortalWelcomeNotification = jest.fn();
const grantUserModules = jest.fn();
const dbQuery = jest.fn();

jest.mock('../../database/connection', () => ({
  query: (...args: unknown[]) => dbQuery(...args),
  pool: { query: jest.fn(), connect: jest.fn(), end: jest.fn() },
}));
jest.mock('../../utils/logger', () => ({ __esModule: true, default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.mock('../../utils/plan-module-access', () => ({ grantUserModules: (...args: unknown[]) => grantUserModules(...args) }));
jest.mock('../../modules/ai-memory/service/ai-memory.service', () => ({
  AiMemoryService: jest.fn().mockImplementation(() => ({ remember: jest.fn().mockResolvedValue(undefined) })),
}));
jest.mock('../../modules/crm/service/crm.service', () => ({ CrmService: jest.fn().mockImplementation(() => ({})) }));
jest.mock('../../modules/titanis/service/titanis.service', () => ({ TitanisService: jest.fn().mockImplementation(() => ({})) }));
jest.mock('../../modules/tasks/service/tasks.service', () => ({
  TasksService: jest.fn().mockImplementation(() => ({ createTask: (...args: unknown[]) => createTask(...args) })),
}));
jest.mock('../../modules/notifications/service/notifications.service', () => ({
  NotificationsService: jest.fn().mockImplementation(() => ({
    createNotification: (...args: unknown[]) => createNotification(...args),
  })),
}));
jest.mock('../../modules/billing/service/deliverable-artifact-store.service', () => ({
  DeliverableArtifactStoreService: jest.fn().mockImplementation(() => ({})),
}));

import { AuthRepository } from '../../modules/auth/repository/auth.repository';
import { ClientDeliverableBootstrapService } from '../../modules/billing/service/client-deliverable-bootstrap.service';

const USER = '11111111-1111-4111-8111-111111111111';
const input = {
  userId: USER,
  moduleSlugs: ['notifications', 'billing', 'tasks'],
  clientName: 'Acme GmbH',
  industryCategory: 'retail',
  seedWelcomeNotification: true,
};

function serviceWithAuthRepo() {
  const service = new ClientDeliverableBootstrapService();
  (service as unknown as { authRepo: unknown }).authRepo = {
    ensureOrganization,
    claimPortalWelcomeNotification,
    releasePortalWelcomeNotification,
  };
  return service;
}

describe('"Portal ready" welcome notification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    grantUserModules.mockResolvedValue(['notifications', 'billing', 'tasks']);
    ensureOrganization.mockResolvedValue({ role: 'owner' });
    createNotification.mockResolvedValue({ id: 'n-1' });
    createTask.mockResolvedValue({ id: 't-1' });
    releasePortalWelcomeNotification.mockResolvedValue(undefined);
  });

  it('is sent on the first fulfillment run for a client', async () => {
    claimPortalWelcomeNotification.mockResolvedValue({ alreadyNotified: false });
    const result = await serviceWithAuthRepo().grantPortalEntitlements(input);
    expect(claimPortalWelcomeNotification).toHaveBeenCalledWith(USER);
    expect(createNotification).toHaveBeenCalledTimes(1);
    expect(createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER, type: 'portal_setup', title: 'Portal ready — Acme GmbH' }),
    );
    expect(result).toMatchObject({ notificationSeeded: true, portalReady: true });
  });

  it('is not sent again on later runs, and the portal still counts as ready for QA', async () => {
    claimPortalWelcomeNotification.mockResolvedValue(null);
    const result = await serviceWithAuthRepo().grantPortalEntitlements(input);
    expect(createNotification).not.toHaveBeenCalled();
    expect(result).toMatchObject({ notificationSeeded: true, portalReady: true });
  });

  it('is not sent to clients who already got one before the marker existed', async () => {
    claimPortalWelcomeNotification.mockResolvedValue({ alreadyNotified: true });
    const result = await serviceWithAuthRepo().grantPortalEntitlements(input);
    expect(createNotification).not.toHaveBeenCalled();
    expect(result.notificationSeeded).toBe(true);
  });

  it('releases the claim when the notification cannot be written, so the next run retries', async () => {
    claimPortalWelcomeNotification.mockResolvedValue({ alreadyNotified: false });
    createNotification.mockRejectedValueOnce(new Error('db down'));
    const result = await serviceWithAuthRepo().grantPortalEntitlements(input);
    expect(releasePortalWelcomeNotification).toHaveBeenCalledWith(USER);
    expect(result).toMatchObject({ notificationSeeded: false, portalReady: false });
  });

  it('skips the claim entirely when the run does not seed the welcome', async () => {
    await serviceWithAuthRepo().grantPortalEntitlements({ ...input, seedWelcomeNotification: false });
    expect(claimPortalWelcomeNotification).not.toHaveBeenCalled();
    expect(createNotification).not.toHaveBeenCalled();
  });

  it('many runs for one client, sequential and concurrent, produce exactly one notification', async () => {
    let marker = false;
    claimPortalWelcomeNotification.mockImplementation(async () => {
      if (marker) return null;
      marker = true;
      return { alreadyNotified: false };
    });
    const service = serviceWithAuthRepo();
    await Promise.all(Array.from({ length: 6 }, () => service.grantPortalEntitlements(input)));
    for (let i = 0; i < 6; i += 1) await service.grantPortalEntitlements(input);
    expect(claimPortalWelcomeNotification).toHaveBeenCalledTimes(12);
    expect(createNotification).toHaveBeenCalledTimes(1);
  });
});

describe('AuthRepository portal welcome marker', () => {
  beforeEach(() => dbQuery.mockReset());

  it('claims with one conditional UPDATE on users.metadata and reports an older welcome', async () => {
    dbQuery.mockResolvedValueOnce({ rows: [{ already_notified: false }] });
    const repo = new AuthRepository();
    await expect(repo.claimPortalWelcomeNotification(USER)).resolves.toEqual({ alreadyNotified: false });
    const [sql, params] = dbQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/UPDATE users\s+SET metadata = jsonb_set\(COALESCE\(metadata, '\{\}'::jsonb\), '\{portalWelcomeNotifiedAt\}'/);
    expect(sql).toMatch(/WHERE id = \$1 AND NOT \(COALESCE\(metadata, '\{\}'::jsonb\) \? 'portalWelcomeNotifiedAt'\)/);
    expect(sql).toMatch(/FROM notifications WHERE user_id = \$1 AND type = 'portal_setup'/);
    expect(params).toEqual([USER]);

    dbQuery.mockResolvedValueOnce({ rows: [{ already_notified: true }] });
    await expect(repo.claimPortalWelcomeNotification(USER)).resolves.toEqual({ alreadyNotified: true });
  });

  it('returns null when the marker is already set (no row updated)', async () => {
    dbQuery.mockResolvedValueOnce({ rows: [] });
    await expect(new AuthRepository().claimPortalWelcomeNotification(USER)).resolves.toBeNull();
  });

  it('release removes only the marker key', async () => {
    dbQuery.mockResolvedValueOnce({ rows: [] });
    await new AuthRepository().releasePortalWelcomeNotification(USER);
    const [sql, params] = dbQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/SET metadata = metadata - 'portalWelcomeNotifiedAt' WHERE id = \$1/);
    expect(params).toEqual([USER]);
  });
});

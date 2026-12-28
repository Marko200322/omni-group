// eslint-disable-next-line no-var
var atinaSystemRepo: {
  listByUser: jest.Mock;
  create: jest.Mock;
  getOwned: jest.Mock;
  createRun: jest.Mock;
  updateAfterRun: jest.Mock;
};

jest.mock('../../../../modules/atina-system/repository/atina-system.repository', () => {
  atinaSystemRepo = {
    listByUser: jest.fn(),
    create: jest.fn(),
    getOwned: jest.fn(),
    createRun: jest.fn(),
    updateAfterRun: jest.fn(),
  };
  return {
    AtinaSystemRepository: jest.fn().mockImplementation(() => atinaSystemRepo),
  };
});

import { AtinaSystemService } from '../../../../modules/atina-system/service/atina-system.service';

describe('AtinaSystemService', () => {
  let service: AtinaSystemService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AtinaSystemService();
  });

  describe('list', () => {
    it('returns rows from repository', async () => {
      atinaSystemRepo.listByUser.mockResolvedValue({ rows: [{ id: 'a' }, { id: 'b' }] });
      await expect(service.list('user-1')).resolves.toEqual([{ id: 'a' }, { id: 'b' }]);
      expect(atinaSystemRepo.listByUser).toHaveBeenCalledWith('user-1');
    });
  });

  describe('create', () => {
    it('returns first inserted row', async () => {
      atinaSystemRepo.create.mockResolvedValue({
        rows: [{ id: 'new', name: 'W' }],
      });
      const dto = { name: 'W', budgetAllocated: 100, operatingMode: 'growth' as const };
      await expect(service.create('u1', dto)).resolves.toEqual({ id: 'new', name: 'W' });
      expect(atinaSystemRepo.create).toHaveBeenCalledWith('u1', 'W', 100, 'growth');
    });
  });

  describe('run', () => {
    beforeEach(() => {
      atinaSystemRepo.getOwned.mockResolvedValue({ rows: [{ id: 'sid' }] });
      atinaSystemRepo.createRun.mockResolvedValue({ rows: [{ id: 'run-1' }] });
      atinaSystemRepo.updateAfterRun.mockResolvedValue({ rows: [] });
    });

    it('throws NotFoundError when workspace not owned', async () => {
      atinaSystemRepo.getOwned.mockResolvedValueOnce({ rows: [] });
      await expect(
        service.run('missing', 'u1', { mode: 'sync', intensity: 10 })
      ).rejects.toMatchObject({ message: 'Atina System workspace not found' });
      expect(atinaSystemRepo.createRun).not.toHaveBeenCalled();
    });

    it('sync mode uses linear throughput, default quality and revenue (branch: else / else)', async () => {
      const out = await service.run('sid', 'u1', { mode: 'sync', intensity: 11 });
      expect(out).toEqual({ id: 'run-1' });
      expect(atinaSystemRepo.createRun).toHaveBeenCalledWith(
        'sid',
        'atina-system_sync',
        expect.objectContaining({
          throughput: 11,
          qualityScore: 78,
          estimatedRevenue: 11,
          mode: 'sync',
          intensity: 11,
        })
      );
      expect(atinaSystemRepo.updateAfterRun).toHaveBeenCalledWith('sid', 11, 'sync', 11);
    });

    it('optimize mode scales throughput x2 and revenue x2 (branch: optimize)', async () => {
      await service.run('sid', 'u1', { mode: 'optimize', intensity: 10 });
      expect(atinaSystemRepo.createRun).toHaveBeenCalledWith(
        'sid',
        'atina-system_optimize',
        expect.objectContaining({
          throughput: 20,
          qualityScore: 86,
          estimatedRevenue: 40,
          mode: 'optimize',
          intensity: 10,
        })
      );
      expect(atinaSystemRepo.updateAfterRun).toHaveBeenCalledWith('sid', 40, 'optimize', 10);
    });

    it('execute mode scales throughput x3 and revenue x4 (branch: execute)', async () => {
      await service.run('sid', 'u1', { mode: 'execute', intensity: 5 });
      expect(atinaSystemRepo.createRun).toHaveBeenCalledWith(
        'sid',
        'atina-system_execute',
        expect.objectContaining({
          throughput: 15,
          qualityScore: 94,
          estimatedRevenue: 60,
          mode: 'execute',
          intensity: 5,
        })
      );
      expect(atinaSystemRepo.updateAfterRun).toHaveBeenCalledWith('sid', 60, 'execute', 5);
    });
  });

  describe('status', () => {
    const envSnapshot = { ...process.env };

    afterEach(() => {
      process.env = { ...envSnapshot };
    });

    it('returns validated status payload and prod env readiness (CEO §G.4)', async () => {
      process.env.NODE_ENV = 'production';
      process.env.DB_SSL = 'true';
      process.env.JWT_SECRET = 'rotate-me-in-prod';
      process.env.JWT_REFRESH_SECRET = 'rotate-refresh-in-prod';
      process.env.DB_PASSWORD = 'not-atina_password';
      process.env.ADMIN_PASSWORD = 'NotAdmin@123456';
      process.env.SMTP_ENABLED = 'true';
      process.env.SMTP_USER = 'smtp-user';
      process.env.SMTP_PASSWORD = 'smtp-pass';
      process.env.COMPANY_LEGAL_NAME = 'Omni Group Tech DOO';
      process.env.COMPANY_TAX_ID = '123456789';
      process.env.COMPANY_ADDRESS = 'Beograd';
      delete process.env.COMPANY_REGISTRATION_NUMBER;

      const s = await service.status(true);
      expect(s.providers).toEqual(['core', 'cloud', 'partner']);
      expect(s.nextProvider).toBe('core');
      expect(s.capacity).toEqual({ total: 1000, available: 1000 });
      expect(s.recentEvents).toEqual([]);
      expect(s.prodEnvReadiness).toEqual({
        nodeEnv: 'production',
        isProduction: true,
        dbSsl: true,
        jwtSecretUsesDocumentedPlaceholder: false,
        jwtRefreshSecretUsesDocumentedPlaceholder: false,
        dbPasswordUsesDocumentedPlaceholder: false,
        adminPasswordUsesDocumentedPlaceholder: false,
        smtpEnabled: true,
        smtpHasCredentials: true,
        transactionalEmailConfigured: true,
        missingCompanyLegalFields: ['COMPANY_REGISTRATION_NUMBER'],
      });
    });

    it('omits prodEnvReadiness unless explicitly requested for an admin caller', async () => {
      const s = await service.status();
      expect(s).not.toHaveProperty('prodEnvReadiness');
      expect(s.capacity).toEqual({ total: 1000, available: 1000 });
    });

    it('flags documented JWT / DB / admin placeholders and unset SMTP as disabled', async () => {
      delete process.env.NODE_ENV;
      delete process.env.DB_SSL;
      delete process.env.JWT_SECRET;
      delete process.env.JWT_REFRESH_SECRET;
      delete process.env.DB_PASSWORD;
      delete process.env.ADMIN_PASSWORD;
      delete process.env.SMTP_ENABLED;
      delete process.env.SMTP_USER;
      delete process.env.SMTP_PASSWORD;

      const s = await service.status(true);
      expect(s.prodEnvReadiness).toMatchObject({
        nodeEnv: 'development',
        isProduction: false,
        dbSsl: false,
        jwtSecretUsesDocumentedPlaceholder: true,
        jwtRefreshSecretUsesDocumentedPlaceholder: true,
        dbPasswordUsesDocumentedPlaceholder: true,
        adminPasswordUsesDocumentedPlaceholder: true,
        smtpEnabled: false,
        smtpHasCredentials: false,
      });
    });
  });
});

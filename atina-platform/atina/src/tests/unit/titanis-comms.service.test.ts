import { TitanisService } from '../../modules/titanis/service/titanis.service';
import { config } from '../../config';

// eslint-disable-next-line no-var
var titanisRepo: {
  getOwned: jest.Mock;
  createRun: jest.Mock;
  updateAfterRun: jest.Mock;
  auditRunCompleted: jest.Mock;
};

const mockComms = {
  isConfigured: jest.fn().mockReturnValue(true),
  request: jest.fn().mockResolvedValue({ ok: true }),
};

jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false, fetchRecommendations: jest.fn() }),
  getCommsClient: () => mockComms,
}));

jest.mock('../../modules/titanis/repository/titanis.repository', () => {
  titanisRepo = {
    getOwned: jest.fn().mockResolvedValue({
      rows: [{ id: 'w1', config: { outreach_channel: 'email' } }],
    }),
    createRun: jest.fn().mockResolvedValue({ rows: [{ id: 'run-1' }] }),
    updateAfterRun: jest.fn().mockResolvedValue({ rowCount: 1 }),
    auditRunCompleted: jest.fn().mockResolvedValue(undefined),
  };
  return {
    TitanisRepository: jest.fn().mockImplementation(() => titanisRepo),
  };
});

describe('TitanisService COMMS', () => {
  const originalSendEnabled = config.outreach.sendEnabled;

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    config.outreach.sendEnabled = originalSendEnabled;
  });

  it('does not dispatch outreach while OUTREACH_SEND_ENABLED is off', async () => {
    config.outreach.sendEnabled = false;
    await new TitanisService().run('w1', 'u1', { mode: 'follow-up', targetCount: 10 });
    const payload = titanisRepo.createRun.mock.calls[0][2] as { comms_dispatched?: boolean };
    expect(payload.comms_dispatched).toBe(false);
    expect(mockComms.request).not.toHaveBeenCalled();
  });

  it('dispatches comms on follow-up mode once sending is enabled', async () => {
    config.outreach.sendEnabled = true;
    const service = new TitanisService();
    await service.run('w1', 'u1', { mode: 'follow-up', targetCount: 10 });
    const payload = titanisRepo.createRun.mock.calls[0][2] as { comms_dispatched?: boolean };
    expect(payload.comms_dispatched).toBe(true);
    expect(mockComms.request).toHaveBeenCalled();
  });
});

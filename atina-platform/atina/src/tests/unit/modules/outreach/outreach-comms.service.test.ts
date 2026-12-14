import { OutreachService } from '../../../../modules/outreach/service/outreach.service';
import { config } from '../../../../config';

// eslint-disable-next-line no-var
var outreachRepo: {
  getOwned: jest.Mock;
  createRun: jest.Mock;
  updateAfterRun: jest.Mock;
};

const mockComms = {
  isConfigured: jest.fn().mockReturnValue(true),
  request: jest.fn().mockResolvedValue({ ok: true }),
};

jest.mock('../../../../integrations', () => ({
  getCommsClient: () => mockComms,
}));

jest.mock('../../../../modules/outreach/repository/outreach.repository', () => {
  outreachRepo = {
    getOwned: jest.fn().mockResolvedValue({ rows: [{ id: 'sid' }] }),
    createRun: jest.fn().mockResolvedValue({ rows: [{ id: 'run-1' }] }),
    updateAfterRun: jest.fn().mockResolvedValue({ rowCount: 1 }),
  };
  return {
    OutreachRepository: jest.fn().mockImplementation(() => outreachRepo),
  };
});

describe('OutreachService COMMS', () => {
  const originalSendEnabled = config.outreach.sendEnabled;

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    config.outreach.sendEnabled = originalSendEnabled;
  });

  it('does not dispatch to comms while OUTREACH_SEND_ENABLED is off and reports zero sent', async () => {
    config.outreach.sendEnabled = false;
    const service = new OutreachService();
    await service.run('sid', 'u1', { mode: 'send', intensity: 50 });
    const payload = outreachRepo.createRun.mock.calls[0][2] as {
      comms_dispatched?: boolean;
      messagesSent?: number;
      messagesPlanned?: number;
      send_blocked_reason?: string;
    };
    expect(mockComms.request).not.toHaveBeenCalled();
    expect(payload.comms_dispatched).toBe(false);
    expect(payload.messagesSent).toBe(0);
    expect(payload.messagesPlanned).toBeGreaterThan(0);
    expect(payload.send_blocked_reason).toBe('OUTREACH_SEND_ENABLED=false');
    expect(outreachRepo.updateAfterRun).toHaveBeenCalledWith('sid', 50, 'send', 50, 0);
  });

  it('sets comms_dispatched on send mode once sending is enabled', async () => {
    config.outreach.sendEnabled = true;
    const service = new OutreachService();
    await service.run('sid', 'u1', { mode: 'send', intensity: 50 });
    const payload = outreachRepo.createRun.mock.calls[0][2] as { comms_dispatched?: boolean; messagesSent?: number };
    expect(payload.comms_dispatched).toBe(true);
    expect(payload.messagesSent).toBeGreaterThan(0);
    expect(mockComms.request).toHaveBeenCalledWith('POST', '/v1/outreach/dispatch', expect.any(Object));
  });
});

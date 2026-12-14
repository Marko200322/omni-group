import { config } from '../../config';
import { LiveSessionOrchestratorService } from '../../modules/live-call-avatar/service/live-session-orchestrator.service';
import {
  AVATAR_DURATION_LIMIT_MESSAGE,
  AVATAR_WEEKLY_LIMIT_MESSAGE,
} from '../../modules/video-meetings/lib/meeting-quota';

const countBillableSince = jest.fn();
const getByIdForUser = jest.fn();
const updateStatus = jest.fn();
const createSession = jest.fn();

jest.mock('../../modules/live-call-avatar/repository/live-sessions.repository', () => ({
  LiveCallSessionsRepository: jest.fn().mockImplementation(() => ({
    countBillableSince,
    getByIdForUser,
    updateStatus,
  })),
}));

jest.mock('../../modules/live-call-avatar/providers/live-provider.registry', () => ({
  resolveLiveProvider: jest.fn(() => ({
    id: 'heygen',
    createSession,
    sendTextTurn: jest.fn(),
  })),
  listLiveProviderStatus: jest.fn(() => []),
  hasRealLiveProvider: jest.fn(() => true),
}));

jest.mock('../../modules/video-meetings/avatar/avatar-agent.config', () => ({
  getAvatarAgentAsync: jest.fn(async () => ({
    id: 'mila',
    name: 'Mila',
    title: 'Support',
    avatarUrl: '',
    photoUrl: '',
    voiceId: '',
    greeting: 'Hello',
    persona: '',
    backgroundUrl: '',
  })),
}));

jest.mock('../../modules/video-meetings/providers/avatar-ai-chat.provider', () => ({
  generateAgentReply: jest.fn(),
}));

describe('live avatar weekly quota', () => {
  beforeEach(() => {
    countBillableSince.mockReset();
    getByIdForUser.mockReset();
    updateStatus.mockReset();
    createSession.mockReset();
    config.liveCallAvatar.enabled = true;
    config.liveCallAvatar.freeSessionsPerWeek = 1;
  });

  it('does not open a paid avatar session after the weekly one is used', async () => {
    countBillableSince.mockResolvedValue({ rows: [{ count: '1' }] });

    await expect(
      new LiveSessionOrchestratorService().startSession('user-1', {
        agentId: 'mila',
        agentType: 'support',
        platform: 'browser',
        liveProvider: 'heygen',
      }),
    ).rejects.toThrow(AVATAR_WEEKLY_LIMIT_MESSAGE);

    expect(createSession).not.toHaveBeenCalled();
  });

  it('stops a live avatar call when the paid minutes run out', async () => {
    getByIdForUser.mockResolvedValue({
      rows: [
        {
          id: 'session-1',
          status: 'active',
          started_at: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
          created_at: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
          max_duration_minutes: 30,
          live_provider: 'heygen',
        },
      ],
    });
    updateStatus.mockResolvedValue({ rows: [] });

    await expect(
      new LiveSessionOrchestratorService().processTurn('user-1', 'session-1', { message: 'hello' }),
    ).rejects.toThrow(AVATAR_DURATION_LIMIT_MESSAGE);

    expect(updateStatus).toHaveBeenCalledWith('session-1', 'ended', { endedReason: 'max_duration' });
  });
});

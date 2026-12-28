import { config } from '../../config';
import { VideoMeetingsService } from '../../modules/video-meetings/service/video-meetings.service';
import { MEETING_WEEKLY_LIMIT_MESSAGE } from '../../modules/video-meetings/lib/meeting-quota';

const countOpenSince = jest.fn();
const insertRequest = jest.fn();
const getUserContact = jest.fn();

jest.mock('../../modules/video-meetings/repository/video-meetings.repository', () => ({
  VideoMeetingsRepository: jest.fn().mockImplementation(() => ({
    countOpenSince,
    insertRequest,
    getUserContact,
  })),
}));

jest.mock('../../modules/video-meetings/service/meeting-notifications.service', () => ({
  MeetingNotificationsService: jest.fn().mockImplementation(() => ({
    dispatch: jest.fn(),
    notifySupportTeamNewRequest: jest.fn().mockResolvedValue(undefined),
    sendMeetingPendingToClient: jest.fn().mockResolvedValue(undefined),
    sendMeetingScheduledToClient: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../modules/video-meetings/service/avatar-agent.service', () => ({
  AvatarAgentService: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('../../modules/live-call-avatar/service/live-meeting-bridge.service', () => ({
  LiveMeetingBridgeService: jest.fn().mockImplementation(() => ({})),
}));

describe('VideoMeetingsService weekly free call', () => {
  beforeEach(() => {
    countOpenSince.mockReset();
    insertRequest.mockReset();
    getUserContact.mockReset();
    config.videoMeetings.freeMeetingsPerWeek = 1;
    config.videoMeetings.freeMaxMinutes = 30;
    config.videoMeetings.salesEnabled = true;
  });

  it('blocks a second call in the same week before a room is created', async () => {
    countOpenSince.mockResolvedValue({ rows: [{ count: '1' }] });

    await expect(
      new VideoMeetingsService().book('user-1', 'support', {
        topic: 'Need help',
        provider: 'manual',
        hostType: 'human',
        liveProvider: 'auto',
      }),
    ).rejects.toThrow(MEETING_WEEKLY_LIMIT_MESSAGE);

    expect(insertRequest).not.toHaveBeenCalled();
  });

  it('books the first call and keeps it inside the free length', async () => {
    countOpenSince.mockResolvedValue({ rows: [{ count: '0' }] });
    insertRequest.mockResolvedValue({ rows: [{ id: 'meeting-1' }] });
    getUserContact.mockResolvedValue({ rows: [] });

    await new VideoMeetingsService().book('user-1', 'support', {
      topic: 'Need help',
      provider: 'manual',
      hostType: 'human',
      liveProvider: 'auto',
      durationMinutes: 180,
    });

    expect(insertRequest).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', durationMinutes: 30, provider: 'manual' }),
    );
  });
});

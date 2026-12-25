import { OmiOwnerInboundService } from '../../../modules/owner-inbound/service/omi-owner-inbound.service';
import { config } from '../../../config';

const mockChat = jest.fn();
const mockStartSession = jest.fn();
const mockFindSession = jest.fn();
const mockSendTelegram = jest.fn();
const mockQuery = jest.fn();

jest.mock('../../../modules/video-meetings/service/avatar-agent.service', () => ({
  AvatarAgentService: jest.fn().mockImplementation(() => ({
    chat: mockChat,
    startSession: mockStartSession,
  })),
}));

jest.mock('../../../modules/owner-inbound/repository/owner-inbound-sessions.repository', () => ({
  OwnerInboundSessionsRepository: jest.fn().mockImplementation(() => ({
    findActiveSession: mockFindSession,
  })),
}));

jest.mock('../../../modules/owner-inbound/service/owner-inbound-delivery.service', () => ({
  OwnerInboundDeliveryService: jest.fn().mockImplementation(() => ({
    sendTelegramReply: mockSendTelegram,
    sendEmailReply: jest.fn().mockResolvedValue({ ok: true, dryRun: true }),
  })),
}));

jest.mock('../../../database/connection', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

describe('OmiOwnerInboundService', () => {
  const adminId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  beforeEach(() => {
    jest.clearAllMocks();
    config.ownerInbound.enabled = true;
    config.autonomy.telegram.chatId = '12345';
    mockQuery.mockResolvedValue({ rows: [{ id: adminId }], rowCount: 1 });
    mockFindSession.mockResolvedValue({ rows: [] });
    mockStartSession.mockResolvedValue({ sessionId: 'sess-new' });
    mockChat.mockResolvedValue({
      message: { text: 'Admin, ovde je Omi — pitajte o paketima ili statusu.' },
    });
    mockSendTelegram.mockResolvedValue({ ok: true, dryRun: true });
  });

  it('ignores Telegram messages from non-owner chats', async () => {
    const svc = new OmiOwnerInboundService();
    const result = await svc.handleTelegramMessage('99999', 'hi');
    expect(result).toEqual({ replied: false, ignored: true, reason: 'not_owner_chat' });
    expect(mockChat).not.toHaveBeenCalled();
  });

  it('routes owner Telegram text through Omi and dry-run delivery', async () => {
    const svc = new OmiOwnerInboundService();
    const result = await svc.handleTelegramMessage('12345', 'Status?');
    expect(mockChat).toHaveBeenCalledWith(
      adminId,
      'support',
      'sess-new',
      'Status?',
      { path: '/admin' },
      expect.objectContaining({ ownerInbound: true }),
    );
    expect(mockSendTelegram).toHaveBeenCalledWith(
      'Admin, ovde je Omi — pitajte o paketima ili statusu.',
    );
    expect(result.replied).toBe(true);
  });
});
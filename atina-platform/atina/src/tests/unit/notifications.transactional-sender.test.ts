const mockSendMail = jest.fn().mockResolvedValue({ messageId: 'smtp-1' });
jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({ sendMail: mockSendMail, verify: jest.fn() })),
}));
jest.mock('../../database/connection');

const mockCommsSendEmail = jest.fn();
const mockCommsConfigured = jest.fn();
jest.mock('../../integrations', () => ({
  getCommsClient: () => ({ isConfigured: mockCommsConfigured, sendEmail: mockCommsSendEmail }),
}));

import { config } from '../../config';
import {
  NotificationsService,
  transactionalSender,
} from '../../modules/notifications/service/notifications.service';

describe('transactional email sender', () => {
  const original = {
    resendKey: config.resend.apiKey,
    resendFrom: config.resend.from,
    smtpFrom: config.smtp.from,
    smtpFromName: config.smtp.fromName,
    smtpEnabled: config.smtp.enabled,
    smtpUser: config.smtp.user,
  };
  const realFetch = global.fetch;

  beforeEach(() => {
    config.smtp.from = 'billing@omnigrouptech.com';
    config.resend.from = 'billing@omnigrouptech.com';
    config.smtp.fromName = 'Omni Group Tech';
    mockCommsConfigured.mockReturnValue(false);
  });

  afterEach(() => {
    Object.assign(config.resend, { apiKey: original.resendKey, from: original.resendFrom });
    Object.assign(config.smtp, {
      from: original.smtpFrom,
      fromName: original.smtpFromName,
      enabled: original.smtpEnabled,
      user: original.smtpUser,
    });
    global.fetch = realFetch;
    jest.clearAllMocks();
  });

  it('falls back to the Omni identity, never the ATINA platform defaults', () => {
    config.smtp.from = '';
    config.resend.from = '';
    config.smtp.fromName = '';
    expect(transactionalSender()).toEqual({
      name: 'Omni Group Tech',
      email: 'noreply@omnigrouptech.com',
      header: '"Omni Group Tech" <noreply@omnigrouptech.com>',
    });
  });

  it('strips quotes and line breaks from the display name', () => {
    config.smtp.fromName = 'Omni "Group"\r\nBcc: x@evil.test';
    expect(transactionalSender().header).toBe('"Omni GroupBcc: x@evil.test" <billing@omnigrouptech.com>');
  });

  it('prefers Resend over the shared comms relay and sends from the Omni sender', async () => {
    config.resend.apiKey = 're_test';
    mockCommsConfigured.mockReturnValue(true);
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'e1' }) });
    global.fetch = fetchMock as unknown as typeof fetch;

    await new NotificationsService().sendEmail('client@example.de', 'Verify', '<p>x</p>');

    expect(mockCommsSendEmail).not.toHaveBeenCalled();
    const body = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
    expect(body.from).toBe('"Omni Group Tech" <billing@omnigrouptech.com>');
  });

  it('passes the Omni sender to the comms relay when Resend is not configured', async () => {
    config.resend.apiKey = '';
    mockCommsConfigured.mockReturnValue(true);
    mockCommsSendEmail.mockResolvedValue({ ok: true });

    await new NotificationsService().sendEmail('client@example.de', 'Hello', '<p>x</p>', 'x');

    expect(mockCommsSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'client@example.de',
        from: '"Omni Group Tech" <billing@omnigrouptech.com>',
        fromName: 'Omni Group Tech',
        fromEmail: 'billing@omnigrouptech.com',
      }),
    );
  });

  it('sends SMTP mail from the Omni sender', async () => {
    config.resend.apiKey = '';
    config.smtp.enabled = true;
    config.smtp.user = 'mailer@smtp-provider.net';

    await new NotificationsService().sendEmail('client@example.de', 'Invoice', '<p>x</p>', 'x', [
      { filename: 'INV-1.pdf', content: Buffer.from('pdf') },
    ]);

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: '"Omni Group Tech" <billing@omnigrouptech.com>', to: 'client@example.de' }),
    );
  });
});

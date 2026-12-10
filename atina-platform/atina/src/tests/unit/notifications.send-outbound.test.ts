const mockSendMail = jest.fn().mockResolvedValue({ messageId: 'smtp-1' });
jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({ sendMail: mockSendMail, verify: jest.fn() })),
}));
jest.mock('../../database/connection');

import { config } from '../../config';
import { NotificationsService } from '../../modules/notifications/service/notifications.service';

const input = {
  to: 'info@firma.de',
  subject: 'Betreff',
  html: '<p>Hallo</p>',
  text: 'Hallo',
  from: 'hello@outreach.example-sender.rs',
  fromName: 'Omni Group',
  headers: {
    'List-Unsubscribe': '<https://api.example.rs/u?token=t>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  },
};

describe('NotificationsService.sendOutboundEmail', () => {
  const original = {
    resendKey: config.resend.apiKey,
    smtpEnabled: config.smtp.enabled,
    smtpUser: config.smtp.user,
  };
  const realFetch = global.fetch;

  afterEach(() => {
    config.resend.apiKey = original.resendKey;
    config.smtp.enabled = original.smtpEnabled;
    config.smtp.user = original.smtpUser;
    global.fetch = realFetch;
    jest.clearAllMocks();
  });

  it('sends through Resend with the List-Unsubscribe headers', async () => {
    config.resend.apiKey = 're_test';
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'email_1' }) });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await new NotificationsService().sendOutboundEmail(input);

    expect(result).toEqual({ provider: 'resend', providerMessageId: 'email_1' });
    const body = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
    expect(body.headers).toEqual(input.headers);
    expect(body.from).toBe('"Omni Group" <hello@outreach.example-sender.rs>');
  });

  it('throws on a Resend rejection instead of degrading silently', async () => {
    config.resend.apiKey = 're_test';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403, text: async () => 'domain not verified' }) as unknown as typeof fetch;
    await expect(new NotificationsService().sendOutboundEmail(input)).rejects.toThrow(/403/);
  });

  it('falls back to SMTP with headers when Resend is not configured', async () => {
    config.resend.apiKey = '';
    config.smtp.enabled = true;
    config.smtp.user = 'mailer@smtp-provider.net';
    const result = await new NotificationsService().sendOutboundEmail(input);
    expect(result).toEqual({ provider: 'smtp', providerMessageId: 'smtp-1' });
    expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({ headers: input.headers, to: 'info@firma.de' }));
  });

  it('throws when no provider is configured (the old path logged a warning and the queue marked it sent)', async () => {
    config.resend.apiKey = '';
    config.smtp.enabled = false;
    await expect(new NotificationsService().sendOutboundEmail(input)).rejects.toThrow(/No outbound email provider/);
    expect(mockSendMail).not.toHaveBeenCalled();
  });
});

jest.mock('../../../../database/connection');

const mockSendEmail = jest.fn().mockResolvedValue(undefined);
const mockSendOutboundEmail = jest.fn().mockResolvedValue({ provider: 'resend', providerMessageId: 're_1' });
jest.mock('../../../../modules/notifications/service/notifications.service', () => ({
  NotificationsService: jest.fn().mockImplementation(() => ({
    sendEmail: mockSendEmail,
    sendOutboundEmail: mockSendOutboundEmail,
  })),
}));

const mockVerifyEmail = jest.fn();
jest.mock('../../../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
  getLeadDatabaseService: () => ({
    verifyEmail: mockVerifyEmail,
    getStatus: () => ({ verifyEmailsAvailable: true }),
  }),
}));

jest.mock('../../../../modules/autonomy-loop/lib/vertical-delivery-resolver', () => ({
  resolveVerticalDeliveryPack: () => ({ subtype: 'generic', verticalPackageQuoteEur: 0, displayName: 'Logistics' }),
}));
jest.mock('../../../../modules/autonomy-loop/templates/vertical-templates', () => ({
  renderOutreachEmailMarkdown: () => '# Outreach\n\n**Subject A:** Hallo\n\n---\n\nBody\n\n---\n',
}));

import { OutboundQueueService } from '../../../../modules/autonomy-loop/service/outbound-queue.service';
import { buildUnsubscribeToken } from '../../../../modules/autonomy-loop/lib/outbound-compliance';

jest.mock('../../../../config', () => ({
  config: {
    app: { env: 'test' },
    jwt: { secret: 'test-jwt-secret' },
    payments: {
      manual: {
        companyLegalName: 'Omni Group d.o.o.',
        companyAddress: 'Knez Mihailova 1, 11000 Beograd, Srbija',
        companyTaxId: '112233445',
        companyRegistrationNumber: '21998877',
      },
    },
    outreach: {
      sendEnabled: false,
      domainWarmupComplete: false,
      warmupMode: true,
      dailyCap: 20,
      fallbackNotifyEmail: 'ops@example.com',
      devSendToFallback: false,
      emailProvider: 'resend',
      fromEmail: 'hello@outreach.omnigroup-test.rs',
      fromName: 'Omni Group',
      unsubscribeBaseUrl: 'https://api.omnigroup-test.rs/api/v1/outreach/unsubscribe',
      unsubscribeMailto: 'unsubscribe@omnigroup-test.rs',
      unsubscribeSecret: '',
      perDomainDailyCap: 1,
      requireVerifiedEmail: true,
      allowCatchAll: false,
      allowedRoleLocalParts: '',
      defaultLawfulBasis: 'legitimate_interest_b2b',
      dachAllowLegitimateInterest: false,
    },
    hunt: { companyEmailsOnly: true },
    instantly: { apiKey: '', campaignId: '', baseUrl: 'https://api.instantly.ai' },
    autonomy: { enabled: false },
    features: { scraper: false },
    factoryPhase: 'M0',
    prodMode: 'lean',
  },
}));

jest.mock('../../../../modules/billing/lib/factory-phase-guard', () => ({
  assertFactoryModule: jest.fn(),
}));

const mockRepo = {
  countSentToday: jest.fn(),
  countSentTodayToDomain: jest.fn(),
  countByStatus: jest.fn(),
  listQueued: jest.fn(),
  claimQueued: jest.fn(),
  claimDrafts: jest.fn(),
  listDrafts: jest.fn(),
  updateStatus: jest.fn().mockResolvedValue({ rows: [] }),
  recordTransientFailure: jest.fn().mockResolvedValue({ rows: [] }),
  insert: jest.fn(),
};

jest.mock('../../../../modules/autonomy-loop/repository/outbound-queue.repository', () => ({
  OutboundQueueRepository: jest.fn().mockImplementation(() => mockRepo),
}));

const mockSuppressions = {
  findMatch: jest.fn(),
  findMatches: jest.fn(),
  addEmail: jest.fn().mockResolvedValue({ rows: [{ id: 's1' }] }),
  addDomain: jest.fn().mockResolvedValue({ rows: [{ id: 's2' }] }),
  list: jest.fn().mockResolvedValue({ rows: [] }),
};
jest.mock('../../../../modules/autonomy-loop/repository/outreach-suppression.repository', () => ({
  OutreachSuppressionRepository: jest.fn().mockImplementation(() => mockSuppressions),
}));

type MockConfig = {
  config: {
    app: { env: string };
    payments: { manual: Record<string, string> };
    outreach: Record<string, unknown> & { sendEnabled: boolean; domainWarmupComplete: boolean };
  };
};

const cfg = () => (jest.requireMock('../../../../config') as MockConfig).config;

const queuedMessage = (over: Record<string, unknown> = {}) => ({
  id: 'out-1',
  lead_email: 'info@acme-industries.com',
  lead_name: 'Acme',
  lead_company: 'Acme Industries Ltd',
  subject: 'Subject',
  body_html: '<p>Body</p>',
  body_text: 'Body',
  lawful_basis: 'legitimate_interest_b2b',
  source_url: 'https://acme-industries.com/contact',
  metadata: {},
  ...over,
});

function enableSending() {
  cfg().outreach.sendEnabled = true;
  cfg().outreach.domainWarmupComplete = true;
}

describe('outbound-queue.service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRepo.countSentToday.mockResolvedValue({ rows: [{ count: '3' }] });
    mockRepo.countSentTodayToDomain.mockResolvedValue({ rows: [{ count: '0' }] });
    mockRepo.countByStatus.mockResolvedValue({
      rows: [
        { status: 'draft', count: '12' },
        { status: 'queued', count: '2' },
      ],
    });
    mockRepo.claimQueued.mockResolvedValue({ rows: [] });
    mockRepo.claimQueued.mockResolvedValue({ rows: [] });
    mockRepo.claimDrafts.mockResolvedValue({ rows: [] });
    mockRepo.listDrafts.mockResolvedValue({ rows: [] });
    mockSuppressions.findMatch.mockResolvedValue({ rows: [] });
    mockSuppressions.findMatches.mockImplementation(async (emails: string[]) => {
      const rows = [];
      for (const email of emails) {
        const match = await mockSuppressions.findMatch(email);
        if (match.rows[0]) rows.push({ ...match.rows[0], email: match.rows[0].email ?? email });
      }
      return { rows };
    });
    mockVerifyEmail.mockResolvedValue({ email: 'x', status: 'valid', provider: 'neverbounce', deliverable: true });
    mockSendEmail.mockResolvedValue(undefined);
    mockSendOutboundEmail.mockResolvedValue({ provider: 'resend', providerMessageId: 're_1' });
    const c = cfg();
    c.app.env = 'test';
    c.outreach.sendEnabled = false;
    c.outreach.domainWarmupComplete = false;
    c.outreach.dachAllowLegitimateInterest = false;
    c.outreach.requireVerifiedEmail = true;
    c.outreach.unsubscribeBaseUrl = 'https://api.omnigroup-test.rs/api/v1/outreach/unsubscribe';
    c.payments.manual.companyTaxId = '112233445';
  });

  it('returns stats with warmup gate, daily cap and compliance readiness', async () => {
    const stats = await new OutboundQueueService().getStats();
    expect(stats.warmupComplete).toBe(false);
    expect(stats.sentToday).toBe(3);
    expect(stats.remainingToday).toBe(17);
    expect(stats.byStatus.draft).toBe(12);
    expect(stats.compliance).toMatchObject({ ready: true, missing: [], perDomainDailyCap: 1 });
  });

  it('rejects process-send when OUTREACH_SEND_ENABLED is false', async () => {
    await expect(new OutboundQueueService().processSendQueue()).rejects.toThrow(/OUTREACH_SEND_ENABLED=false/);
    expect(mockSendOutboundEmail).not.toHaveBeenCalled();
  });

  it('blocks send processing when warmup is incomplete but send is enabled', async () => {
    cfg().outreach.sendEnabled = true;
    const result = await new OutboundQueueService().processSendQueue();
    expect(result).toEqual({ processed: 0, sent: 0, blocked: 0, deferred: 0, failed: 0 });
  });

  it('refuses to send at all without sender identification or an unsubscribe endpoint', async () => {
    enableSending();
    cfg().payments.manual.companyTaxId = '';
    cfg().outreach.unsubscribeBaseUrl = '';
    mockRepo.claimQueued.mockResolvedValue({ rows: [queuedMessage()] });

    await expect(new OutboundQueueService().processSendQueue()).rejects.toThrow(
      /COMPANY_TAX_ID.*OUTREACH_UNSUBSCRIBE_BASE_URL/,
    );
    expect(mockSendOutboundEmail).not.toHaveBeenCalled();
    const stats = await new OutboundQueueService().getStats();
    expect(stats.compliance.ready).toBe(false);
  });

  it('requires an https unsubscribe URL in production', async () => {
    enableSending();
    cfg().app.env = 'production';
    cfg().outreach.unsubscribeBaseUrl = 'http://127.0.0.1:3002/api/v1/outreach/unsubscribe';
    await expect(new OutboundQueueService().processSendQueue()).rejects.toThrow(/OUTREACH_UNSUBSCRIBE_BASE_URL/);
  });

  it('sends a compliant message with footer, one-click List-Unsubscribe headers and provenance', async () => {
    enableSending();
    mockRepo.claimQueued.mockResolvedValue({ rows: [queuedMessage()] });

    const result = await new OutboundQueueService().processSendQueue();

    expect(result).toEqual({ processed: 1, sent: 1, blocked: 0, deferred: 0, failed: 0 });
    const sent = mockSendOutboundEmail.mock.calls[0][0] as {
      to: string;
      from: string;
      html: string;
      text: string;
      headers: Record<string, string>;
    };
    const token = buildUnsubscribeToken('info@acme-industries.com', 'test-jwt-secret');
    expect(sent.to).toBe('info@acme-industries.com');
    expect(sent.from).toBe('hello@outreach.omnigroup-test.rs');
    expect(sent.headers['List-Unsubscribe']).toBe(
      `<https://api.omnigroup-test.rs/api/v1/outreach/unsubscribe?token=${encodeURIComponent(token)}>, <mailto:unsubscribe@omnigroup-test.rs?subject=unsubscribe>`,
    );
    expect(sent.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(sent.text).toContain('Omni Group d.o.o.');
    expect(sent.text).toContain('PIB');
    expect(sent.text).toContain('21998877');
    expect(sent.text).toContain('https://acme-industries.com/contact');
    expect(sent.html).toContain('Unsubscribe</a>');
    expect(mockRepo.updateStatus).toHaveBeenCalledWith(
      'out-1',
      'sent',
      expect.objectContaining({
        metadata: expect.objectContaining({
          provider: 'resend',
          compliance: expect.objectContaining({
            footer: true,
            list_unsubscribe: true,
            lawful_basis: 'legitimate_interest_b2b',
            source_url: 'https://acme-industries.com/contact',
            verification: 'valid',
          }),
        }),
      }),
    );
  });

  it.each([
    ['bewerbung@acme-industries.com', 'application_address'],
    ['karriere@acme-industries.com', 'application_address'],
    ['max.mustermann@acme-industries.com', 'personal_or_unknown_local_part'],
    ['datenschutz@acme-industries.com', 'system_address'],
    ['info@gmail.com', 'blocked_recipient_policy'],
  ])('blocks %s permanently (%s) without sending', async (email, reason) => {
    enableSending();
    mockRepo.claimQueued.mockResolvedValue({ rows: [queuedMessage({ lead_email: email })] });

    const result = await new OutboundQueueService().processSendQueue();

    expect(result).toMatchObject({ sent: 0, blocked: 1 });
    expect(mockSendOutboundEmail).not.toHaveBeenCalled();
    expect(mockVerifyEmail).not.toHaveBeenCalled();
    expect(mockRepo.updateStatus).toHaveBeenCalledWith(
      'out-1',
      'blocked',
      expect.objectContaining({ metadata: expect.objectContaining({ blocked_reason: reason }) }),
    );
  });

  it('blocks suppressed recipients (unsubscribe / objection) before verification', async () => {
    enableSending();
    mockRepo.claimQueued.mockResolvedValue({ rows: [queuedMessage()] });
    mockSuppressions.findMatch.mockResolvedValue({ rows: [{ id: 's1', reason: 'unsubscribe' }] });

    const result = await new OutboundQueueService().processSendQueue();

    expect(result).toMatchObject({ sent: 0, blocked: 1 });
    expect(mockSuppressions.findMatch).toHaveBeenCalledWith('info@acme-industries.com');
    expect(mockVerifyEmail).not.toHaveBeenCalled();
    expect(mockRepo.updateStatus).toHaveBeenCalledWith(
      'out-1',
      'blocked',
      expect.objectContaining({ metadata: expect.objectContaining({ blocked_reason: 'suppressed:unsubscribe' }) }),
    );
  });

  it('blocks messages without a recorded lawful basis or source URL', async () => {
    enableSending();
    mockRepo.claimQueued.mockResolvedValue({
      rows: [queuedMessage({ source_url: null }), queuedMessage({ id: 'out-2', lawful_basis: null })],
    });

    const result = await new OutboundQueueService().processSendQueue();

    expect(result).toMatchObject({ sent: 0, blocked: 2 });
    const reasons = mockRepo.updateStatus.mock.calls.map((c) => (c[2] as { metadata: { blocked_reason: string } }).metadata.blocked_reason);
    expect(reasons).toEqual(['missing_source_url', 'missing_lawful_basis']);
  });

  it('blocks German recipients on legitimate interest unless counsel enables it; consent passes', async () => {
    enableSending();
    mockRepo.claimQueued.mockResolvedValue({
      rows: [
        queuedMessage({ lead_email: 'info@mueller-logistik.de' }),
        queuedMessage({ id: 'out-2', lead_email: 'kontakt@beispiel-bau.de', lawful_basis: 'consent' }),
      ],
    });

    const result = await new OutboundQueueService().processSendQueue();

    expect(result).toMatchObject({ sent: 1, blocked: 1 });
    expect(mockRepo.updateStatus).toHaveBeenCalledWith(
      'out-1',
      'blocked',
      expect.objectContaining({ metadata: expect.objectContaining({ blocked_reason: 'dach_requires_consent' }) }),
    );
    expect(mockSendOutboundEmail.mock.calls[0][0].to).toBe('kontakt@beispiel-bau.de');
    expect(mockSendOutboundEmail.mock.calls[0][0].text).toContain('Absender:');
  });

  it('defers (keeps queued) when the per-domain daily cap is reached', async () => {
    enableSending();
    mockRepo.claimQueued.mockResolvedValue({ rows: [queuedMessage()] });
    mockRepo.countSentTodayToDomain.mockResolvedValue({ rows: [{ count: '1' }] });

    const result = await new OutboundQueueService().processSendQueue();

    expect(result).toMatchObject({ sent: 0, deferred: 1 });
    expect(mockRepo.countSentTodayToDomain).toHaveBeenCalledWith('acme-industries.com');
    expect(mockRepo.updateStatus).toHaveBeenCalledWith(
      'out-1',
      'queued',
      expect.objectContaining({ metadata: expect.objectContaining({ deferred_reason: 'per_domain_daily_cap' }) }),
    );
  });

  it('defers when no verifier is configured and blocks invalid / catch-all results', async () => {
    enableSending();
    mockRepo.claimQueued.mockResolvedValue({ rows: [queuedMessage()] });
    mockVerifyEmail.mockResolvedValueOnce(null);
    expect(await new OutboundQueueService().processSendQueue()).toMatchObject({ sent: 0, deferred: 1 });

    mockVerifyEmail.mockResolvedValueOnce({ email: 'x', status: 'invalid', provider: 'neverbounce', deliverable: false });
    expect(await new OutboundQueueService().processSendQueue()).toMatchObject({ sent: 0, blocked: 1 });

    mockVerifyEmail.mockResolvedValueOnce({ email: 'x', status: 'catch_all', provider: 'neverbounce', deliverable: true });
    expect(await new OutboundQueueService().processSendQueue()).toMatchObject({ sent: 0, blocked: 1 });
    expect(mockSendOutboundEmail).not.toHaveBeenCalled();
  });

  it('requeues transient provider failures through the retry policy (never marks them sent)', async () => {
    enableSending();
    mockRepo.claimQueued.mockResolvedValueOnce({ rows: [queuedMessage()] });
    mockSendOutboundEmail.mockRejectedValueOnce(new Error('No outbound email provider configured'));

    const result = await new OutboundQueueService().processSendQueue();

    expect(result).toMatchObject({ processed: 1, sent: 0, failed: 1 });
    expect(mockRepo.recordTransientFailure).toHaveBeenCalledWith('out-1', 'No outbound email provider configured');
    expect(mockRepo.updateStatus).not.toHaveBeenCalledWith('out-1', 'sent', expect.anything());
  });

  it('unsubscribes via a valid token and rejects forged tokens', async () => {
    const svc = new OutboundQueueService();
    const token = buildUnsubscribeToken('Info@Acme-Industries.com', 'test-jwt-secret');
    await expect(svc.unsubscribeByToken(token)).resolves.toEqual({ email: 'info@acme-industries.com' });
    expect(mockSuppressions.addEmail).toHaveBeenCalledWith('info@acme-industries.com', 'unsubscribe', 'unsubscribe_link');

    const forged = buildUnsubscribeToken('info@acme-industries.com', 'other-secret');
    await expect(svc.unsubscribeByToken(forged)).rejects.toThrow(/Invalid unsubscribe link/);
  });

  it('drafts from lead databases skip personal, application and suppressed addresses and log provenance', async () => {
    mockRepo.insert.mockImplementation(async (row: Record<string, unknown>) => ({ rows: [{ id: `d-${String(row.leadEmail)}`, ...row }] }));
    mockSuppressions.findMatch.mockImplementation(async (email: string) => ({
      rows: email === 'office@suppressed-co.com' ? [{ id: 's', reason: 'objection' }] : [],
    }));

    const result = await new OutboundQueueService().createDraftsFromLeads({
      userId: 'u1',
      verticalSlug: 'logistics',
      category: 'logistics',
      verticalName: 'Logistics',
      locale: 'de',
      leads: [
        { email: 'jane.doe@acme-industries.com', firstName: 'Jane', lastName: 'Doe', title: null, company: 'Acme', companyDomain: 'acme-industries.com', phone: null, linkedinUrl: null, provider: 'apollo', verified: true },
        { email: 'bewerbung@acme-industries.com', firstName: null, lastName: null, title: null, company: 'Acme', companyDomain: 'acme-industries.com', phone: null, linkedinUrl: null, provider: 'hunter', verified: true },
        { email: 'office@suppressed-co.com', firstName: null, lastName: null, title: null, company: 'S', companyDomain: 'suppressed-co.com', phone: null, linkedinUrl: null, provider: 'hunter', verified: true },
        { email: 'info@acme-industries.com', firstName: null, lastName: null, title: null, company: 'Acme', companyDomain: 'acme-industries.com', phone: null, linkedinUrl: null, provider: 'hunter', verified: true },
      ],
    });

    expect(result.created).toBe(1);
    expect(result.skipped.map((s) => s.reason)).toEqual([
      'personal_or_unknown_local_part',
      'application_address',
      'suppressed',
    ]);
    expect(mockRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        leadEmail: 'info@acme-industries.com',
        // locale de + DACH flags off → no default legitimate_interest on drafts
        lawfulBasis: null,
        sourceUrl: 'https://acme-industries.com',
        metadata: expect.objectContaining({ locale: 'de' }),
      }),
    );

    mockRepo.insert.mockClear();
    await new OutboundQueueService().createDraftsFromLeads({
      userId: 'u1',
      verticalSlug: 'logistics',
      category: 'logistics',
      verticalName: 'Logistics',
      locale: 'en',
      leads: [
        {
          email: 'info@acme-industries.com',
          firstName: null,
          lastName: null,
          title: null,
          company: 'Acme',
          companyDomain: 'acme-industries.com',
          phone: null,
          linkedinUrl: null,
          provider: 'hunter',
          verified: true,
        },
      ],
    });
    expect(mockRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        leadEmail: 'info@acme-industries.com',
        lawfulBasis: 'legitimate_interest_b2b',
      }),
    );
  });
});

jest.mock('../../config', () => ({
  config: { app: { webUrl: 'https://omnigroup.example' } },
}));

const chatCompletions = jest.fn();
const isConfigured = jest.fn();
jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured, chatCompletions }),
}));

import { BASE_DELIVERABLE_CATALOG } from '../../modules/billing/lib/base-deliverable-catalog';
import { buildFallbackJobHuntEmail, generateJobHuntEmail } from '../../modules/client-hunter/lib/job-hunt-copy';
import {
  findForbiddenClaims,
  pricingPageUrl,
  selectPitchPackages,
} from '../../modules/client-hunter/lib/package-pitch';

describe('package-pitch', () => {
  it('only pitches packages that exist in the live base catalog', () => {
    const ids = new Set(BASE_DELIVERABLE_CATALOG.map((d) => d.id));
    expect(ids.size).toBe(BASE_DELIVERABLE_CATALOG.length);
    const roles = ['Datenerfassung', 'Kundenservice', 'Online Marketing', 'Vertrieb Innendienst', 'Webdesigner', 'Backend Developer', 'Lagerist'];
    for (const roleTitle of roles) {
      const pkgs = selectPitchPackages({ roleTitle }, 'de');
      expect(pkgs.length).toBeGreaterThanOrEqual(2);
      for (const p of pkgs) expect(ids.has(p.id)).toBe(true);
    }
  });

  it('maps roles to relevant packages and localizes names', () => {
    expect(selectPitchPackages({ roleTitle: 'Kundenservice (m/w/d)' }, 'de').map((p) => p.name)).toEqual([
      'KI-Support (monatlich)',
      'Priority-Support',
      'Workflow-Design',
    ]);
    expect(selectPitchPackages({ roleTitle: 'Sales Manager' }, 'en')[0].id).toBe('sales-enablement');
    expect(selectPitchPackages({ roleTitle: 'Lagerist' }, 'en').map((p) => p.id)).toEqual(['workflow-design', 'audit', 'integration']);
  });

  it('falls back to the posting text when the title is generic', () => {
    expect(selectPitchPackages({ roleTitle: 'Mitarbeiter (m/w/d)', jobPostingText: 'Pflege unseres Onlineshops (Shopify)' }, 'de')[0].id).toBe(
      'website-business',
    );
  });

  it('flags unverifiable or staff-replacement claims', () => {
    expect(findForbiddenClaims('Unser Bot arbeitet 24/7 und fehlerfrei')).toHaveLength(2);
    expect(findForbiddenClaims('works around the clock, error-free, guaranteed')).toHaveLength(2);
    expect(findForbiddenClaims('ersetzt Ihre Stelle')).toHaveLength(1);
    expect(findForbiddenClaims('Pakete mit festem Leistungsumfang')).toEqual([]);
  });

  it('builds the pricing link from the site url', () => {
    expect(pricingPageUrl('https://omnigroup.example/')).toBe('https://omnigroup.example/pricing');
  });
});

describe('buildFallbackJobHuntEmail (EN)', () => {
  it('pitches catalog packages without prices or unverifiable claims', () => {
    const email = buildFallbackJobHuntEmail({ jobPostingText: 'We are hiring a Customer Support Agent in Berlin.', roleTitle: 'Customer Support Agent', city: 'Berlin', locale: 'en' });
    expect(email.locale).toBe('en');
    expect(email.body).toMatch(/^Hello,/);
    expect(email.packages.map((p) => p.id)).toEqual(['ai-support-retainer', 'support-priority', 'workflow-design']);
    expect(email.body).toContain('https://omnigroup.example/pricing');
    expect(email.body).not.toMatch(/Atina|€|EUR/);
    expect(findForbiddenClaims(email.body)).toEqual([]);
    expect(email.cta).toMatch(/will not contact you again/);
  });
});

describe('generateJobHuntEmail claims filter', () => {
  const ctx = { jobPostingText: 'Stellenanzeige: Datenerfassung (m/w/d) in Köln, SAP-Erfassung von Lieferscheinen.', roleTitle: 'Datenerfassung', locale: 'de' };

  beforeEach(() => {
    chatCompletions.mockReset();
    isConfigured.mockReset();
  });

  it('uses the deterministic template when AI is not configured', async () => {
    isConfigured.mockReturnValue(false);
    const email = await generateJobHuntEmail(ctx);
    expect(email.source).toBe('template');
    expect(chatCompletions).not.toHaveBeenCalled();
  });

  it('discards model output containing forbidden claims', async () => {
    isConfigured.mockReturnValue(true);
    chatCompletions.mockResolvedValue({
      content: JSON.stringify({
        subject: 'Ihre Anzeige',
        icebreaker: 'Ich habe Ihre Anzeige gesehen.',
        offer: 'Unser System arbeitet 24/7 ohne Fehler.',
        cta: 'Kurzer Austausch?',
      }),
    });
    const email = await generateJobHuntEmail(ctx);
    expect(email.source).toBe('template');
    expect(findForbiddenClaims(email.body)).toEqual([]);
    expect(email.rawModelOutput).toContain('24/7');
  });

  it('accepts clean model output and keeps catalog packages', async () => {
    isConfigured.mockReturnValue(true);
    chatCompletions.mockResolvedValue({
      content: JSON.stringify({
        subject: 'Ihre Anzeige Datenerfassung',
        icebreaker: 'ich habe Ihre Anzeige gesehen.',
        offer: 'Wir bieten Workflow-Design und Individuelle Integration an.',
        cta: 'Wäre ein kurzer Austausch interessant?',
      }),
    });
    const email = await generateJobHuntEmail(ctx);
    expect(email.source).toBe('ai');
    expect(email.packages.map((p) => p.id)).toEqual(['workflow-design', 'integration', 'bundle-ops-clarity']);
    const { messages } = chatCompletions.mock.calls[0][0];
    expect(messages[0].content).toMatch(/FORBIDDEN/);
    expect(messages[1].content).toContain('Workflow-Design');
    expect(messages[1].content).toContain('https://omnigroup.example/pricing');
  });
});

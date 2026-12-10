import { findForbiddenClaims } from '../../modules/client-hunter/lib/package-pitch';
import {
  EXAMPLE_GERMAN_JOB_POSTING,
  assembleGermanJobHuntBody,
  buildFallbackGermanJobHuntEmail,
  germanJobHuntToOutboundMarkdown,
  isGermanJobPostingContext,
  normalizeGermanJobPostingContext,
  parseGermanJobHuntModelJson,
  parseSalaryFromGermanPosting,
} from '../../modules/client-hunter/lib/german-job-hunt-copy';

describe('german-job-hunt-copy', () => {
  it('parses €3.200 brutto from example posting', () => {
    expect(parseSalaryFromGermanPosting(EXAMPLE_GERMAN_JOB_POSTING)).toBe(3200);
  });

  it('parses model JSON with German fields', () => {
    const parsed = parseGermanJobHuntModelJson(
      JSON.stringify({
        betreff: 'Bezüglich Ihrer Stellenanzeige für Datenerfassung in Frankfurt / Automatisierung',
        icebreaker: 'Ich sehe, dass Sie manuell SAP befüllen.',
        offer: 'Wir bieten Workflow-Design an.',
        cta: 'Wäre ein kurzer Austausch interessant?',
      }),
    );
    expect(parsed?.subject).toContain('Frankfurt');
    expect(parsed?.offer).toContain('Workflow-Design');
  });

  it('rejects model JSON without an offer', () => {
    expect(parseGermanJobHuntModelJson(JSON.stringify({ subject: 'S', icebreaker: 'I', cta: 'C' }))).toBeNull();
  });

  it('builds Sie-form fallback pitching catalog packages without prices or unverifiable claims', () => {
    const email = buildFallbackGermanJobHuntEmail({
      jobPostingText: EXAMPLE_GERMAN_JOB_POSTING,
      companyName: 'Müller Logistik GmbH',
      city: 'Frankfurt am Main',
      roleTitle: 'Datenerfassung',
      salaryGrossMonthlyEur: 3200,
    });
    expect(email.betreff).toMatch(/Stellenanzeige „Datenerfassung“/);
    expect(email.bodyDe).toMatch(/^Guten Tag,/);
    expect(email.bodyDe).toMatch(/Ihre Stellenanzeige/);
    expect(email.bodyDe).not.toMatch(/\b(du|dich|dir|dein)\b/i);
    expect(email.packages.map((p) => p.id)).toEqual(['workflow-design', 'integration', 'bundle-ops-clarity']);
    expect(email.bodyDe).toContain('Workflow-Design, Individuelle Integration, Paket Prozessklarheit');
    expect(email.bodyDe).toContain(email.pricingUrl);
    expect(email.pricingUrl).toMatch(/\/pricing$/);
    expect(email.bodyDe).not.toMatch(/Atina|€|EUR|\b800\b|90-Sekunden/i);
    expect(findForbiddenClaims(`${email.betreff}\n${email.bodyDe}`)).toEqual([]);
    expect(email.cta).toMatch(/melden wir uns nicht wieder/);
    expect(email.source).toBe('template');
  });

  it('detects german job scrape context', () => {
    expect(isGermanJobPostingContext({ hunt_mode: 'job_intercept' })).toBe(true);
    expect(isGermanJobPostingContext({ hunt_mode: 'german_job_intercept' })).toBe(true);
    expect(isGermanJobPostingContext({ job_posting_text: 'Stellenanzeige: Mitarbeiter/in Datenerfassung (m/w/d) in Frankfurt — manuelle SAP-Erfassung.' })).toBe(true);
    expect(isGermanJobPostingContext({ platforms: ['linkedin'] })).toBe(false);
  });

  it('normalizes scrape context and renders outbound markdown', () => {
    const ctx = normalizeGermanJobPostingContext({
      hunt_mode: 'german_job_intercept',
      job_posting_text: EXAMPLE_GERMAN_JOB_POSTING,
      company_name: 'Müller Logistik GmbH',
      city: 'Frankfurt am Main',
      role_title: 'Datenerfassung',
    });
    expect(ctx.salaryGrossMonthlyEur).toBe(3200);
    const email = buildFallbackGermanJobHuntEmail(ctx);
    const md = germanJobHuntToOutboundMarkdown({
      ...email,
      subject: email.betreff,
      body: email.bodyDe,
      locale: 'de',
    });
    expect(md).toContain('**Subject A:**');
    expect(md).toContain('job_intercept');
    expect(md).toContain('packages: workflow-design,integration,bundle-ops-clarity');
    expect(md).not.toMatch(/atina_eur|savings_eur/);
  });

  it('assembles body with sign-off', () => {
    const body = assembleGermanJobHuntBody({
      icebreaker: 'A',
      offer: 'B',
      cta: 'C',
      senderName: 'Test Sender',
    });
    expect(body).toContain('Mit freundlichen Grüßen');
    expect(body).toContain('Test Sender');
  });
});

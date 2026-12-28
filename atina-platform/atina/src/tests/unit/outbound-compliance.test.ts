import {
  buildListUnsubscribeHeaders,
  buildUnsubscribeToken,
  buildUnsubscribeUrl,
  classifyRecipientAddress,
  evaluateLawfulBasis,
  resolveDraftLawfulBasis,
  isDachRecipient,
  parseRoleLocalParts,
  renderComplianceFooter,
  resolveSenderIdentity,
  verifyUnsubscribeToken,
} from '../../modules/autonomy-loop/lib/outbound-compliance';

const identity = {
  legalName: 'Omni Group d.o.o.',
  address: 'Knez Mihailova 1, 11000 Beograd, Srbija',
  taxId: '112233445',
  registrationNumber: '21998877',
  contactEmail: 'hello@outreach.example-sender.rs',
};

describe('outbound-compliance', () => {
  describe('classifyRecipientAddress', () => {
    it.each(['info@firma.de', 'kontakt@firma.de', 'office@firma.at', 'info.berlin@firma.de', 'Vertrieb+x@Firma.de'])(
      'allows role inbox %s',
      (email) => {
        expect(classifyRecipientAddress(email).ok).toBe(true);
      },
    );

    it.each([
      ['bewerbung@firma.de', 'application_address'],
      ['bewerbungen@firma.de', 'application_address'],
      ['jobs@firma.de', 'application_address'],
      ['karriere.muenchen@firma.de', 'application_address'],
      ['hr@firma.de', 'application_address'],
      ['datenschutz@firma.de', 'system_address'],
      ['noreply@firma.de', 'system_address'],
      ['max.mustermann@firma.de', 'personal_or_unknown_local_part'],
      ['m.mustermann@firma.de', 'personal_or_unknown_local_part'],
      ['anna@firma.de', 'personal_or_unknown_local_part'],
      ['not-an-email', 'invalid_address'],
    ])('refuses %s (%s)', (email, reason) => {
      expect(classifyRecipientAddress(email)).toEqual({ ok: false, reason });
    });

    it('honours a custom allow-list', () => {
      const parts = parseRoleLocalParts('hello, welcome');
      expect(classifyRecipientAddress('welcome@firma.de', parts).ok).toBe(true);
      expect(classifyRecipientAddress('info@firma.de', parts).ok).toBe(false);
      expect(parseRoleLocalParts('')).toContain('info');
    });
  });

  it('detects DACH recipients by TLD or locale', () => {
    expect(isDachRecipient('info@firma.de')).toBe(true);
    expect(isDachRecipient('info@firma.ch')).toBe(true);
    expect(isDachRecipient('info@firma.com', 'de')).toBe(true);
    expect(isDachRecipient('info@firma.com', 'en')).toBe(false);
  });

  it('evaluates lawful basis with the DACH consent rule', () => {
    const base = { sourceUrl: 'https://firma.de/impressum', dachAllowLegitimateInterest: false };
    expect(evaluateLawfulBasis({ ...base, lawfulBasis: 'legitimate_interest_b2b', dach: false })).toEqual({
      ok: true,
      basis: 'legitimate_interest_b2b',
    });
    expect(evaluateLawfulBasis({ ...base, lawfulBasis: 'legitimate_interest_b2b', dach: true })).toEqual({
      ok: false,
      reason: 'dach_requires_consent',
    });
    expect(evaluateLawfulBasis({ ...base, lawfulBasis: 'consent', dach: true }).ok).toBe(true);
    expect(
      evaluateLawfulBasis({ ...base, lawfulBasis: 'legitimate_interest_b2b', dach: true, dachAllowLegitimateInterest: true }).ok,
    ).toBe(true);
    expect(
      evaluateLawfulBasis({
        ...base,
        lawfulBasis: 'legitimate_interest_b2b',
        dach: true,
        dachAllowLegitimateInterest: false,
        dachOwnerB2bPublicOverride: true,
      }).ok,
    ).toBe(true);
    expect(evaluateLawfulBasis({ ...base, lawfulBasis: 'scraped', dach: false })).toEqual({
      ok: false,
      reason: 'missing_lawful_basis',
    });
    expect(evaluateLawfulBasis({ ...base, sourceUrl: ' ', lawfulBasis: 'consent', dach: false })).toEqual({
      ok: false,
      reason: 'missing_source_url',
    });
  });

  it('resolveDraftLawfulBasis omits default legitimate interest for DACH when flags are off', () => {
    expect(
      resolveDraftLawfulBasis({
        explicitBasis: null,
        leadEmail: 'info@firma.de',
        locale: 'de',
        defaultLawfulBasis: 'legitimate_interest_b2b',
        dachAllowLegitimateInterest: false,
      }),
    ).toBeNull();
    expect(
      resolveDraftLawfulBasis({
        explicitBasis: 'consent',
        leadEmail: 'info@firma.de',
        locale: 'de',
        defaultLawfulBasis: 'legitimate_interest_b2b',
        dachAllowLegitimateInterest: false,
      }),
    ).toBe('consent');
    expect(
      resolveDraftLawfulBasis({
        explicitBasis: null,
        leadEmail: 'info@company.com',
        locale: 'en',
        defaultLawfulBasis: 'legitimate_interest_b2b',
        dachAllowLegitimateInterest: false,
      }),
    ).toBe('legitimate_interest_b2b');
  });

  it('round-trips unsubscribe tokens and rejects tampering', () => {
    const token = buildUnsubscribeToken(' Info@Firma.de ', 'secret-1');
    expect(verifyUnsubscribeToken(token, 'secret-1')).toBe('info@firma.de');
    expect(verifyUnsubscribeToken(token, 'secret-2')).toBeNull();
    const [, sig] = token.split('.');
    const swapped = `${Buffer.from('ceo@firma.de').toString('base64url')}.${sig}`;
    expect(verifyUnsubscribeToken(swapped, 'secret-1')).toBeNull();
    expect(verifyUnsubscribeToken('garbage', 'secret-1')).toBeNull();
    expect(verifyUnsubscribeToken(undefined, 'secret-1')).toBeNull();
  });

  it('builds RFC 8058 one-click headers', () => {
    const url = buildUnsubscribeUrl('https://api.example.rs/api/v1/outreach/unsubscribe', 'abc.def');
    expect(url).toBe('https://api.example.rs/api/v1/outreach/unsubscribe?token=abc.def');
    expect(buildListUnsubscribeHeaders(url)).toEqual({
      'List-Unsubscribe': `<${url}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(buildListUnsubscribeHeaders(url, 'unsub@example.rs')['List-Unsubscribe']).toBe(
      `<${url}>, <mailto:unsub@example.rs?subject=unsubscribe>`,
    );
  });

  it('requires every sender identification field', () => {
    expect(resolveSenderIdentity({ ...identity, taxId: '', contactEmail: ' ' })).toEqual({
      ok: false,
      missing: ['COMPANY_TAX_ID', 'OUTREACH_FROM_EMAIL'],
    });
    expect(resolveSenderIdentity(identity)).toMatchObject({ ok: true, legalName: 'Omni Group d.o.o.' });
  });

  it('renders a German footer with sender data, source, objection right and unsubscribe link', () => {
    const footer = renderComplianceFooter({
      identity,
      unsubscribeUrl: 'https://api.example.rs/u?token=t',
      sourceUrl: 'https://firma.de/impressum',
      locale: 'de',
    });
    expect(footer.text).toContain('Absender: Omni Group d.o.o., Knez Mihailova 1, 11000 Beograd, Srbija');
    expect(footer.text).toContain('Steuer-Nr. (PIB) 112233445');
    expect(footer.text).toContain('MB, APR Serbien) 21998877');
    expect(footer.text).toContain('https://firma.de/impressum');
    expect(footer.text).toContain('Art. 21 DSGVO');
    expect(footer.text).toContain('https://api.example.rs/u?token=t');
    expect(footer.html).toContain('<a href="https://api.example.rs/u?token=t">Abmelden</a>');
  });

  it('escapes HTML in footer values', () => {
    const footer = renderComplianceFooter({
      identity: { ...identity, legalName: 'A<script>' },
      unsubscribeUrl: 'https://x/u?token=t',
      locale: 'en',
    });
    expect(footer.html).not.toContain('<script>');
    expect(footer.html).toContain('A&lt;script&gt;');
  });
});

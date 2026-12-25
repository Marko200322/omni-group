import { buildOmiCommerceFacts } from '../../modules/omi/omi-commerce-facts';
import {
  OMI_DETERMINISTIC_REPLY_LANGUAGE_CODES,
  buildOmiResponseMeta,
  describeOmiReplyLanguageLimit,
  detectOmiOutsideLocaleHint,
  detectOmiReplyLanguage,
  omiLanguageInstruction,
  omiLanguageInstructionForTurn,
  omiOutsideDeterministicLocaleReply,
} from '../../modules/omi/omi-extras';
import { buildOmiConsultPacket } from '../../modules/omi/omi-page-context';
import { omiFinalizeScript, omiKeepLatin, omiToLatin } from '../../modules/omi/omi-script';

jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
}));

function facts() {
  return buildOmiCommerceFacts({ introRedeemed: 0, payments: null, env: {}, reverseChargeEnabled: true });
}

describe('Omi reply language detection', () => {
  it.each([
    ['Hi, I run a small dental clinic in Belgrade. Which Omni package should I buy?', 'en'],
    ['Zdravo, imam mali restoran u Novom Sadu. Šta mi preporučujete?', 'sr'],
    ['Zdravo, imam mali restoran i treba mi sajt, koliko kosta?', 'sr'],
    ['Здраво, имамо фризерски салон. Колико кошта сајт?', 'sr'],
    ['Guten Tag, welches Paket empfehlen Sie für mehr Anfragen über die Website?', 'de'],
    ['Wie lange dauert die Lieferung und kann ich per Überweisung zahlen?', 'de'],
    ['Can I pay by card or bank transfer?', 'en'],
  ])('%s → %s', (message, lang) => {
    expect(detectOmiReplyLanguage(message)).toBe(lang);
  });

  it('does not mistake German "Paket" for Serbian', () => {
    expect(detectOmiReplyLanguage('Welches Paket empfehlen Sie, und was kostet es?')).toBe('de');
  });

  it('keeps the previous language for short turns that carry no signal', () => {
    expect(detectOmiReplyLanguage('OK', ['Guten Tag, wir sind ein Handwerksbetrieb.'])).toBe('de');
    expect(detectOmiReplyLanguage('👍', ['Imam mali restoran u Novom Sadu.'])).toBe('sr');
  });

  it('marks Cyrillic Serbian in response metadata (unit)', () => {
    const empty = { products: [], noSuitable: true, confidence: 'low' } as unknown as Parameters<typeof buildOmiResponseMeta>[0];
    expect(buildOmiResponseMeta(empty, 'Здраво, колико кошта сајт за ресторан?')).toMatchObject({
      replyLanguage: 'sr',
      replyScript: 'cyrillic',
    });
    expect(buildOmiResponseMeta(empty, 'Zdravo, koliko košta sajt?').replyScript).toBeUndefined();
    expect(buildOmiResponseMeta(empty, 'OK', 1, ['Guten Tag, was kostet das?']).replyLanguage).toBe('de');
  });

  it('gives the AI a per-language instruction (formal German, same Serbian script)', () => {
    expect(omiLanguageInstruction('de')).toMatch(/German.*formal "Sie"/);
    expect(omiLanguageInstruction('sr')).toMatch(/same language and script/);
    expect(omiLanguageInstruction('en')).toMatch(/English/);
  });

  it('marks Cyrillic Serbian in response metadata', () => {
    const packet = buildOmiConsultPacket('Здраво, колико кошта сајт за ресторан?', {}, [], 0, facts());
    expect(packet.meta.replyLanguage).toBe('sr');
    expect(packet.meta.replyScript).toBe('cyrillic');
    expect(packet.context).toMatch(/Reply in Serbian \(same language and script/);
  });

  it('tells the AI to use formal German', () => {
    const packet = buildOmiConsultPacket('Was kostet eine Website für meinen Betrieb?', {}, [], 0, facts());
    expect(packet.context).toMatch(/Reply in German.*formal "Sie"/);
  });

  it('marks French as outside deterministic locales and documents the en/sr/de limit', () => {
    const message = 'Bonjour, combien coûte un site web pour mon restaurant à Lyon ?';
    expect(detectOmiOutsideLocaleHint(message)).toBe('fr');
    const empty = { products: [], noSuitable: true, confidence: 'low' } as unknown as Parameters<typeof buildOmiResponseMeta>[0];
    expect(buildOmiResponseMeta(empty, message)).toMatchObject({
      replyLanguageLimit: OMI_DETERMINISTIC_REPLY_LANGUAGE_CODES,
      visitorOutsideDeterministicLocales: true,
      outsideLocaleHint: 'fr',
    });
    expect(describeOmiReplyLanguageLimit(false)).toMatch(/English, Serbian.*German only/);
    expect(omiOutsideDeterministicLocaleReply('fr')).toMatch(/anglais, serbe ou allemand/);
  });

  it('uses a same-language model instruction when the visitor writes outside en/sr/de', () => {
    const message = 'Bonjour, combien coûte un site web ?';
    expect(omiLanguageInstructionForTurn('en', message)).toMatch(/same language as the visitor/);
    expect(omiLanguageInstructionForTurn('en', 'Hi, how much is Launch?')).toMatch(/Reply in English/);
  });

  it('does not treat clear English consult turns as outside deterministic locales', () => {
    const message =
      'Our employees spend all day copying data. Two people, 200 hours per month, €30 per hour.';
    expect(detectOmiReplyLanguage(message)).toBe('en');
    expect(detectOmiOutsideLocaleHint(message)).toBeNull();
  });

  it('puts a same-language model instruction in the consult packet for French', () => {
    const packet = buildOmiConsultPacket(
      'Bonjour, combien coûte un site web pour mon restaurant à Lyon ?',
      {},
      [],
      0,
      facts(),
    );
    expect(packet.context).toMatch(/same language as the visitor/i);
    expect(packet.meta.visitorOutsideDeterministicLocales).toBe(true);
  });
});

describe('Omi Serbian script conversion', () => {
  it('round-trips Cyrillic ⇄ Latin including digraphs', () => {
    expect(omiToLatin('Љубљана, њива, џеп, ђак')).toBe('Ljubljana, njiva, džep, đak');
    expect(omiFinalizeScript('Ljubljana, njiva, džep, đak', true)).toBe('Љубљана, њива, џеп, ђак');
  });

  it('keeps protected names, URLs and SKU ids in Latin', () => {
    const out = omiFinalizeScript(`Paket ${omiKeepLatin('Landing + copy')} je na /products#landing (seo-audit).`, true);
    expect(out).toBe('Пакет Landing + copy је на /products#landing (seo-audit).');
  });
});

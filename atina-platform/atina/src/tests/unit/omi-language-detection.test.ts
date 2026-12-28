import { buildOmiCommerceFacts } from '../../modules/omi/omi-commerce-facts';
import {
  buildOmiResponseMeta,
  detectOmiOutsideLocaleHint,
  detectOmiReplyLanguage,
  omiLanguageInstructionForTurn,
} from '../../modules/omi/omi-extras';
import { isOmiModelPathConfigured } from '../../modules/omi/omi-llm-router';
import { classifyOmiVisitorLanguage, detectOmiVisitorLanguage } from '../../modules/omi/omi-language';
import { buildOmiConsultPacket } from '../../modules/omi/omi-page-context';
import { generateAgentReply } from '../../modules/video-meetings/providers/avatar-ai-chat.provider';

jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
  getFinanceClient: () => ({ isConfigured: () => false }),
  getKriptomanClient: () => ({ isConfigured: () => false }),
}));

jest.mock('../../modules/omi/omi-llm-router', () => {
  const actual = jest.requireActual('../../modules/omi/omi-llm-router');
  return { ...actual, isOmiModelPathConfigured: jest.fn(() => false) };
});

const modelConfigured = isOmiModelPathConfigured as jest.MockedFunction<typeof isOmiModelPathConfigured>;

function facts() {
  return buildOmiCommerceFacts({ introRedeemed: 0, payments: null, env: {}, reverseChargeEnabled: true });
}

async function ask(message: string, prior: string[] = []) {
  const packet = buildOmiConsultPacket(message, {}, prior, prior.length, facts());
  const reply = await generateAgentReply({
    agentType: 'support',
    systemPersona: '',
    history: prior.map((content) => ({ role: 'user' as const, content })),
    userMessage: message,
    audience: 'public',
    verifiedContext: packet.context,
    allowAi: false,
  });
  return { packet, text: reply.content };
}

const ENGLISH_LIMIT = /automatic replies .* are in English, Serbian, or German/;
const SERBIAN_REPLY = /[\u0400-\u04FF]|Zdravo|Na osnovu|preporuč|Pogledajte|paket/i;

/** [language, visitor message, detected visitor language] */
const SAMPLES: Array<[string, string, string]> = [
  ['ru', 'Здравствуйте! Сколько стоит сайт для небольшого ресторана?', 'ru'],
  ['ru', 'Нам нужен лендинг для кафе, какой пакет вы посоветуете?', 'ru'],
  ['ru', 'Можно оплатить картой или только банковским переводом?', 'ru'],
  ['ru', 'Сколько стоит?', 'ru'],
  ['uk', 'Добрий день! Скільки коштує сайт для невеликого ресторану?', 'uk'],
  ['uk', 'Яку програму ви порадите для нашої компанії?', 'uk'],
  ['uk', 'Привіт, нам потрібен сайт для кав’ярні', 'uk'],
  ['bg', 'Здравейте, колко струва уебсайт за малък ресторант?', 'bg'],
  ['bg', 'Какъв пакет препоръчвате за зъболекарска клиника?', 'bg'],
  ['bg', 'Колко струва сайт?', 'bg'],
  ['es', 'Hola, ¿cuánto cuesta una página web para mi restaurante?', 'es'],
  ['es', 'Necesito un sitio web para mi negocio, ¿qué paquete me recomienda?', 'es'],
  ['es', 'Quiero más clientes para mi clínica dental en Madrid', 'es'],
  ['es', 'Tengo una pequeña empresa y mi problema es que no tengo tiempo', 'es'],
  ['pt', 'Olá, quanto custa um site para o meu restaurante em Lisboa?', 'pt'],
  ['pt', 'Preciso de um site para a minha empresa, qual pacote vocês recomendam?', 'pt'],
  ['pt', 'Posso pagar com cartão de crédito?', 'pt'],
  ['fr', 'Bonjour, combien coûte un site web pour mon restaurant à Lyon ?', 'fr'],
  ['fr', 'Je voudrais un site pour mon cabinet dentaire, que me conseillez-vous ?', 'fr'],
  ['fr', 'Est-ce que je peux payer par carte bancaire ?', 'fr'],
  ['it', 'Ciao, quanto costa un sito web per il mio ristorante a Milano?', 'it'],
  ['it', 'Vorrei più clienti per il mio studio dentistico, quale pacchetto consigliate?', 'it'],
  ['it', 'Posso pagare con bonifico bancario?', 'it'],
  ['pl', 'Dzień dobry, ile kosztuje strona internetowa dla małej restauracji?', 'pl'],
  ['pl', 'Potrzebuję strony dla mojej firmy, jaki pakiet polecacie?', 'pl'],
  ['pl', 'Czy mogę zapłacić kartą?', 'pl'],
  ['tr', 'Merhaba, küçük bir restoran için web sitesi ne kadar?', 'tr'],
  ['tr', 'Diş kliniğimiz için hangi paketi önerirsiniz?', 'tr'],
  ['tr', 'Kredi kartı ile ödeme yapabilir miyim?', 'tr'],
  ['ar', 'مرحبا، كم تكلفة موقع إلكتروني لمطعم صغير؟', 'ar'],
  ['ar', 'هل يمكنني الدفع بالبطاقة أو بالتحويل البنكي؟', 'ar'],
  ['ar', 'كم سعر Launch؟', 'ar'],
  ['zh', '你好，一个小餐厅的网站多少钱？', 'zh'],
  ['zh', '你们推荐哪个套餐？可以用信用卡付款吗？', 'zh'],
  ['sr-Latn', 'Zdravo, imam mali restoran u Novom Sadu. Šta mi preporučujete?', 'sr'],
  ['sr-Latn', 'Zdravo, imam mali restoran i treba mi sajt, koliko kosta?', 'sr'],
  ['sr-Latn', 'Da li mogu da platim karticom?', 'sr'],
  ['sr-Latn', 'Treba mi sajt i online rezervacije za restoran.', 'sr'],
  ['sr-Cyrl', 'Здраво, имамо фризерски салон. Колико кошта сајт?', 'sr'],
  ['sr-Cyrl', 'Добар дан, треба нам сајт за ординацију.', 'sr'],
  ['sr-Cyrl', 'Колико кошта?', 'sr'],
  ['sr-Cyrl', 'Здраво! Треба ми помоћ.', 'sr'],
  ['de', 'Guten Tag, welches Paket empfehlen Sie für mehr Anfragen über die Website?', 'de'],
  ['de', 'Wie lange dauert die Lieferung und kann ich per Überweisung zahlen?', 'de'],
  ['de', 'Ich brauche eine Website für meine Praxis', 'de'],
  ['en', 'Hi, I run a small dental clinic in Belgrade. Which Omni package should I buy?', 'en'],
  ['en', 'Can I pay by card or bank transfer?', 'en'],
  ['en', 'I need a website for my café in Lisbon', 'en'],
  ['en', 'We are a restaurant and need online reservations', 'en'],
];

describe('Omi visitor language detection (real sentences)', () => {
  it.each(SAMPLES)('%s: %s', (_lang, message, expected) => {
    expect(classifyOmiVisitorLanguage(message)).toBe(expected);
    const reply = expected === 'sr' || expected === 'de' ? expected : 'en';
    expect(detectOmiReplyLanguage(message)).toBe(reply);
    const hint = detectOmiOutsideLocaleHint(message);
    if (expected === 'en' || expected === 'sr' || expected === 'de') expect(hint).toBeNull();
    else expect(hint).toBe(['fr', 'es', 'it', 'pt'].includes(expected) ? expected : 'other');
  });

  it('never maps Russian, Ukrainian or Bulgarian Cyrillic to Serbian or the Cyrillic reply script', () => {
    const empty = { products: [], noSuitable: true, confidence: 'low' } as unknown as Parameters<typeof buildOmiResponseMeta>[0];
    for (const [lang, message] of SAMPLES.filter(([l]) => l === 'ru' || l === 'uk' || l === 'bg')) {
      const meta = buildOmiResponseMeta(empty, message);
      expect(meta.replyLanguage).toBe('en');
      expect(meta.replyScript).toBeUndefined();
      expect(meta).toMatchObject({ visitorOutsideDeterministicLocales: true, outsideLocaleHint: 'other', visitorLanguage: lang });
    }
  });

  it('does not let the shared word "mi" turn Spanish into Serbian', () => {
    expect(classifyOmiVisitorLanguage('para mi restaurante')).toBe('es');
    expect(classifyOmiVisitorLanguage('Hola, necesito ayuda con mi tienda online')).toBe('es');
    expect(detectOmiReplyLanguage('Buenos dias, tienen paquetes para mi clinica?')).toBe('en');
  });

  it('keeps owner-style Serbian (Latin, no diacritics) as Serbian', () => {
    for (const message of [
      'Koliko je bilo uplata danas?',
      'Pokreni outreach za DACH',
      'Daj mi listu otvorenih tiketa',
      'Koji paket da ponudim klijentu?',
      'Proveri da li je klijent Petrović platio poslednju fakturu',
    ]) {
      expect(detectOmiReplyLanguage(message)).toBe('sr');
      expect(detectOmiOutsideLocaleHint(message)).toBeNull();
    }
  });

  it('treats short signal-free turns as undecided and inherits the last decisive turn', () => {
    expect(classifyOmiVisitorLanguage('OK')).toBeNull();
    expect(classifyOmiVisitorLanguage('Launch')).toBeNull();
    expect(detectOmiVisitorLanguage('OK', ['Сколько стоит сайт для ресторана?'])).toBe('ru');
    expect(detectOmiOutsideLocaleHint('OK', ['Сколько стоит сайт для ресторана?'])).toBe('other');
    expect(detectOmiReplyLanguage('👍', ['Imam mali restoran u Novom Sadu.'])).toBe('sr');
  });

  it('a decisive current turn overrides the earlier language', () => {
    const serbian = ['Zdravo, imam mali restoran u Novom Sadu.'];
    expect(detectOmiReplyLanguage('Здравствуйте! Сколько стоит сайт?', serbian)).toBe('en');
    expect(detectOmiOutsideLocaleHint('Can I pay by card?', ['Bonjour, combien coûte un site ?'])).toBeNull();
  });

  it('sends other Latin-script languages without templates to English, not Serbian or German', () => {
    for (const message of [
      'Kolik stojí webová stránka pro restauraci?',
      'Bună ziua, cât costă un site pentru restaurant?',
      'Hej, vad kostar en hemsida för en restaurang?',
      'Berapa harga website untuk restoran saya?',
    ]) {
      expect(detectOmiReplyLanguage(message)).toBe('en');
      expect(detectOmiOutsideLocaleHint(message)).toBe('other');
    }
  });
});

describe('Omi replies by visitor language without a model', () => {
  beforeEach(() => modelConfigured.mockReturnValue(false));

  it.each([
    ['ru', 'Здравствуйте! Сколько стоит сайт для небольшого ресторана?'],
    ['uk', 'Добрий день! Скільки коштує сайт для невеликого ресторану?'],
    ['bg', 'Здравейте, колко струва уебсайт за малък ресторант?'],
    ['pl', 'Dzień dobry, ile kosztuje strona internetowa dla małej restauracji?'],
    ['tr', 'Merhaba, küçük bir restoran için web sitesi ne kadar?'],
    ['ar', 'مرحبا، كم تكلفة موقع إلكتروني لمطعم صغير؟'],
    ['zh', '你好，一个小餐厅的网站多少钱？'],
  ])('%s gets the English en/sr/de notice, not a Serbian reply', async (_lang, message) => {
    const { text, packet } = await ask(message);
    expect(packet.meta.replyLanguage).toBe('en');
    expect(text).toMatch(ENGLISH_LIMIT);
    expect(text).toMatch(/\/contact/);
    expect(text).not.toMatch(SERBIAN_REPLY);
  });

  it('Spanish with "mi" gets the Spanish limit notice instead of a Serbian reply', async () => {
    const { text, packet } = await ask('Necesito un sitio web para mi negocio, ¿qué paquete me recomienda?');
    expect(packet.meta.outsideLocaleHint).toBe('es');
    expect(text).toMatch(/inglés, serbio o alemán/);
    expect(text).not.toMatch(/Na osnovu|preporuč/);
  });

  it.each([
    ['pt', 'Olá, quanto custa um site para o meu restaurante em Lisboa?', /inglês, sérvio ou alemão/],
    ['fr', 'Bonjour, combien coûte un site web pour mon restaurant à Lyon ?', /anglais, serbe ou allemand/],
    ['it', 'Ciao, quanto costa un sito web per il mio ristorante a Milano?', /inglese, serbo o tedesco/],
  ])('%s keeps its localized limit notice', async (_lang, message, notice) => {
    expect((await ask(message)).text).toMatch(notice);
  });

  it('Serbian Latin, Serbian Cyrillic, German and English still get full template replies', async () => {
    const latn = await ask('Zdravo, imam mali restoran u Novom Sadu. Treba mi sajt. Šta mi preporučujete i koliko košta?');
    expect(latn.packet.meta.replyLanguage).toBe('sr');
    expect(latn.text).toMatch(/Na osnovu onoga što ste napisali/);
    const cyrl = await ask('Здраво, имамо фризерски салон у Београду. Који пакет препоручујете за сајт и колико кошта?');
    expect(cyrl.packet.meta.replyScript).toBe('cyrillic');
    expect(cyrl.text).toMatch(/На основу онога што сте написали/);
    const de = await ask('Guten Tag, welches Paket empfehlen Sie für mehr Anfragen über die Website, und was kostet es?');
    expect(de.packet.meta.replyLanguage).toBe('de');
    expect(de.text).toMatch(/Nach Ihrer Beschreibung/);
    const en = await ask('Can I pay by card or bank transfer?');
    expect(en.packet.meta.replyLanguage).toBe('en');
    expect(en.text).toMatch(/payment methods are shown at checkout/i);
    for (const r of [latn, cyrl, de, en]) expect(r.packet.meta.visitorOutsideDeterministicLocales).toBeUndefined();
  });
});

describe('Omi model instruction by visitor language', () => {
  afterEach(() => modelConfigured.mockReturnValue(false));

  it.each([
    ['Здравствуйте! Сколько стоит сайт для небольшого ресторана?', 'Russian'],
    ['Добрий день! Скільки коштує сайт для невеликого ресторану?', 'Ukrainian'],
    ['Здравейте, колко струва уебсайт за малък ресторант?', 'Bulgarian'],
    ['Necesito un sitio web para mi negocio, ¿qué paquete me recomienda?', 'Spanish'],
    ['Merhaba, küçük bir restoran için web sitesi ne kadar?', 'Turkish'],
    ['مرحبا، كم تكلفة موقع إلكتروني لمطعم صغير؟', 'Arabic'],
    ['你好，一个小餐厅的网站多少钱？', 'Chinese'],
  ])('asks the model to answer %s in %s', (message, name) => {
    const instruction = omiLanguageInstructionForTurn(detectOmiReplyLanguage(message), message);
    expect(instruction).toContain(`Reply in ${name}`);
    expect(instruction).not.toMatch(/Reply in (English|Serbian)/);
  });

  it('keeps the language across a short follow-up', () => {
    expect(omiLanguageInstructionForTurn('en', 'OK', ['Сколько стоит сайт для ресторана?'])).toContain('Reply in Russian');
  });

  it('keeps the en/sr/de instructions for those languages', () => {
    expect(omiLanguageInstructionForTurn('sr', 'Здраво, колико кошта сајт?')).toMatch(/Reply in Serbian \(same language and script/);
    expect(omiLanguageInstructionForTurn('de', 'Was kostet eine Website?')).toMatch(/formal "Sie"/);
    expect(omiLanguageInstructionForTurn('en', 'How much is Launch?')).toMatch(/Reply in English/);
  });

  it('with a model configured the visitor reply is not replaced by the limit notice', () => {
    modelConfigured.mockReturnValue(true);
    const packet = buildOmiConsultPacket('Здравствуйте! Сколько стоит сайт для небольшого ресторана?', {}, [], 0, facts());
    expect(packet.context).toContain('Reply in Russian');
    expect(packet.context).not.toMatch(ENGLISH_LIMIT);
  });
});

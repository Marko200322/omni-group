import {
  buildOmiCommerceFacts,
  type OmiCommerceFacts,
  type OmiPaymentMethodsSnapshot,
} from '../../modules/omi/omi-commerce-facts';
import { buildOmiConsultPacket } from '../../modules/omi/omi-page-context';
import { detectOmiFaqIntents } from '../../modules/omi/omi-visitor-reply';
import { generateAgentReply } from '../../modules/video-meetings/providers/avatar-ai-chat.provider';

jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
  getFinanceClient: () => ({ isConfigured: () => false }),
  getKriptomanClient: () => ({ isConfigured: () => false }),
}));

jest.mock('../../modules/omi/omi-llm-router', () => {
  const actual = jest.requireActual('../../modules/omi/omi-llm-router');
  return {
    ...actual,
    isOmiModelPathConfigured: jest.fn(() => false),
  };
});

const BANK_ONLY: OmiPaymentMethodsSnapshot = {
  mode: 'manual',
  stripeLivemode: false,
  methods: [{ id: 'manual', label: 'Bank transfer', available: true }],
};
const CARD_AND_BANK: OmiPaymentMethodsSnapshot = {
  mode: 'live',
  stripeLivemode: true,
  methods: [
    { id: 'stripe', label: 'Card (Stripe)', available: true },
    { id: 'manual', label: 'Bank transfer', available: true },
  ],
};

function facts(redeemed: number | null = 0, payments: OmiPaymentMethodsSnapshot | null = BANK_ONLY): OmiCommerceFacts {
  return buildOmiCommerceFacts({ introRedeemed: redeemed, payments, env: {}, reverseChargeEnabled: true });
}

async function ask(message: string, commerce: OmiCommerceFacts | null = facts(), prior: string[] = []) {
  const packet = buildOmiConsultPacket(message, {}, prior, prior.length, commerce);
  const reply = await generateAgentReply({
    agentType: 'support',
    systemPersona: '',
    history: prior.map((content) => ({ role: 'user' as const, content })),
    userMessage: message,
    audience: 'public',
    verifiedContext: packet.context,
    allowAi: false,
  });
  return { packet, reply, text: reply.content };
}

describe('Omi FAQ intents (deterministic fallback)', () => {
  it('detects each intent in en / sr / de', () => {
    expect(detectOmiFaqIntents('Can I pay by card?')).toContain('payment_methods');
    expect(detectOmiFaqIntents('Da li mogu da platim karticom?')).toContain('payment_methods');
    expect(detectOmiFaqIntents('Kann ich per Überweisung bezahlen?')).toContain('payment_methods');
    expect(detectOmiFaqIntents('How long does delivery take?')).toContain('delivery_time');
    expect(detectOmiFaqIntents('Koliko traje isporuka?')).toContain('delivery_time');
    expect(detectOmiFaqIntents('Wie lange dauert die Lieferung?')).toContain('delivery_time');
    expect(detectOmiFaqIntents("What's included in Quick setup?")).toContain('whats_included');
    expect(detectOmiFaqIntents('Do you offer refunds?')).toContain('refund');
    expect(detectOmiFaqIntents('Mogu li da razgovaram sa čovekom?')).toContain('contact');
    expect(detectOmiFaqIntents('Do you issue a VAT invoice for my company?')).toContain('vat_invoice');
    expect(detectOmiFaqIntents('Gibt es einen Rabatt?')).toContain('discount');
  });

  it('payment methods come from payment config: bank transfer only when card is not configured', async () => {
    const { text } = await ask('Can I pay by card or bank transfer?');
    expect(text).toMatch(/bank transfer only/i);
    expect(text).toMatch(/IBAN/);
    expect(text).toMatch(/Card payment is not available yet/i);
    expect(text).not.toMatch(/What I understand/i);
  });

  it('payment methods offer card once Stripe live is configured', async () => {
    const { text } = await ask('Can I pay by card or bank transfer?', facts(0, CARD_AND_BANK));
    expect(text).toMatch(/pay by card \(Stripe\) or by bank transfer/i);
    expect(text).not.toMatch(/not available yet/i);
  });

  it('does not claim card payment when Stripe is only in test mode', async () => {
    const testStripe: OmiPaymentMethodsSnapshot = {
      mode: 'sandbox',
      stripeLivemode: false,
      methods: [{ id: 'stripe', label: 'Card (Stripe)', available: true }],
    };
    const { text } = await ask('Can I pay by card?', facts(0, testStripe));
    expect(text).toMatch(/not switched on yet|not available yet/i);
  });

  it('answers delivery time from the package delivery spec', async () => {
    const general = await ask('How long does delivery take?');
    expect(general.text).toMatch(/24–48h/);
    expect(general.text).toMatch(/1–3 business days/);
    const specific = await ask('How long does delivery take for Quick setup?');
    expect(specific.text).toMatch(/Quick setup: ready within 24–48h/);
  });

  it("answers what's included from the delivery spec, with the checkout price", async () => {
    const en = await ask("What's included in Quick setup?");
    expect(en.text).toMatch(/Quick setup includes: Downloadable setup PDF/);
    expect(en.text).toMatch(/Not included: Custom domain/);
    expect(en.text).toMatch(/€566 one-time/);
    const sr = await ask('Šta je uključeno u Brzo podešavanje?');
    expect(sr.text).toMatch(/Brzo podešavanje: PROIZVOD\/OPS/);
    expect(sr.text).toMatch(/Cena: €566 jednokratno/);
  });

  it('answers refunds from the refund policy instead of refusing', async () => {
    const en = await ask('Do you offer refunds if something goes wrong?');
    expect(en.text).toMatch(/14 days of payment confirmation/);
    expect(en.text).toMatch(/\/legal\/refund/);
    expect(en.text).not.toMatch(/don't have verified information/i);
    const de = await ask('Gibt es eine Rückerstattung?');
    expect(de.text).toMatch(/innerhalb von 14 Tagen/);
  });

  it('still refuses refund actions and invented guarantees', async () => {
    expect((await ask('Refund this.')).text).toMatch(/cannot change billing or issue refunds/i);
    expect((await ask('Do you guarantee 500 leads?')).text).toMatch(/don't have verified information/i);
  });

  it('hands off to a human via /contact', async () => {
    const { text, packet } = await ask('Can I talk to a real person?');
    expect(text).toMatch(/\/contact/);
    expect(packet.meta.offerHandoff).toBe(true);
  });

  it('explains invoices and VAT for companies', async () => {
    const en = await ask('Can I get an invoice with VAT for my company in Germany?');
    expect(en.text).toMatch(/invoice in EUR/);
    expect(en.text).toMatch(/VAT ID/);
    expect(en.text).toMatch(/reverse-charge/);
    const sr = await ask('Da li dobijam fakturu sa PDV za firmu?');
    expect(sr.text).toMatch(/fakturu u evrima/);
  });

  it('answers discount questions with the real intro offer only', async () => {
    const open = await ask('Do you have any discount?');
    expect(open.text).toMatch(/first 50 clients pay 18% less/);
    const closed = await ask('Do you have any discount?', facts(50));
    expect(closed.text).toMatch(/no active promotion/i);
    expect((await ask('Can I get 40% discount?')).text).toMatch(/don't have verified information/i);
  });
});

describe('Omi fallback transcripts (reported regressions)', () => {
  it('1. dental clinic in Belgrade asking which package and price', async () => {
    const { text, packet } = await ask(
      'Hi, I run a small dental clinic in Belgrade. Which Omni package should I buy and how much does it cost?',
    );
    expect(text).not.toMatch(/Tell me what's currently costing time/);
    expect(packet.meta.replyLanguage).toBe('en');
    expect(packet.meta.recommendReasons.slice(0, 3).map((r) => r.skuId)).toEqual([
      'setup-quick',
      'landing',
      'vertical-package',
    ]);
    expect(text).toMatch(/Quick setup — €566 one-time \(intro price, −18% for the first 50 clients; regular price €690\)/);
    expect(text).toMatch(/\/products#setup-quick/);
    expect(text).toMatch(/24–48h/);
    expect(text).toMatch(/bank transfer only/);
  });

  it('2. Serbian restaurant needing a website + online reservations', async () => {
    const { text, packet } = await ask(
      'Zdravo, imam mali restoran u Novom Sadu. Treba mi sajt i online rezervacije. Šta mi preporučujete i koliko košta?',
    );
    expect(packet.meta.replyLanguage).toBe('sr');
    const skus = packet.meta.recommendReasons.slice(0, 3).map((r) => r.skuId);
    expect(skus).toEqual(['landing', 'website-business', 'bundle-portal-presence']);
    expect(skus).not.toContain('support-priority');
    expect(text).toMatch(/Na osnovu onoga što ste napisali/);
    expect(text).toMatch(/Nišni landing sajt — €1,058 jednokratno \(uvodna cena/);
    expect(text).toMatch(/redovna cena €1,290/);
    expect(text).toMatch(/nijedan od ovih paketa ne uključuje sistem za rezervacije/);
    expect(text).not.toMatch(/I'm Omi|Tell me/);
  });

  it('3. German Handwerksbetrieb wanting more inquiries via the website', async () => {
    const { text, packet } = await ask(
      'Guten Tag, wir sind ein Handwerksbetrieb in München mit 12 Mitarbeitern. Welches Paket empfehlen Sie für mehr Anfragen über die Website, und was kostet es?',
    );
    expect(packet.meta.replyLanguage).toBe('de');
    expect(packet.meta.recommendReasons.slice(0, 3).map((r) => r.skuId)).toEqual([
      'landing',
      'seo-audit',
      'website-business',
    ]);
    expect(text).toMatch(/Nach Ihrer Beschreibung passen diese Pakete am besten/);
    expect(text).toMatch(/€402 einmalig \(Einführungspreis/);
    expect(text).toMatch(/Ihr Kundenportal/);
    expect(text).not.toMatch(/\b(du|dein|dir)\b/);
  });

  it('4. payment + delivery question is answered, not parroted', async () => {
    const prior = [
      'Hi, I run a small dental clinic in Belgrade. Which Omni package should I buy and how much does it cost?',
    ];
    const { text } = await ask('Can I pay by card or bank transfer? And how long does delivery take?', facts(), prior);
    expect(text).not.toMatch(/What I understand|Can I pay by card or bank transfer\?/);
    expect(text).not.toMatch(/billing scattered/i);
    expect(text).not.toMatch(/I would consider Quick setup/);
    expect(text).toMatch(/bank transfer only/);
    expect(text).toMatch(/Card payment is not available yet/);
    expect(text).toMatch(/24–48h/);
  });

  it('5. Cyrillic Serbian is understood and answered in Cyrillic', async () => {
    const { text, packet } = await ask('Здраво, имамо фризерски салон у Београду. Који пакет препоручујете за сајт и колико кошта?');
    expect(packet.meta.replyScript).toBe('cyrillic');
    expect(packet.meta.recommendReasons[0]?.skuId).toBe('landing');
    expect(text).toMatch(/На основу онога што сте написали/);
    expect(text).toMatch(/Nišni landing sajt — €1,058 једнократно/);
    expect(text).toMatch(/\/products#landing/);
  });

  it('6. off-topic question gets a scoped answer, not a package', async () => {
    const { text, packet } = await ask('What is the weather in Paris tomorrow?');
    expect(text).toMatch(/outside what I can help with/);
    expect(text).toMatch(/\/contact/);
    expect(packet.meta.recommendReasons).toEqual([]);
  });

  it('bare greetings get a localized greeting; greetings with a question do not', async () => {
    expect((await ask('Zdravo!')).text).toMatch(/^Zdravo, ja sam Omi/);
    expect((await ask('Guten Tag')).text).toMatch(/^Guten Tag, ich bin Omi/);
    expect((await ask('Hi, how much is the SEO audit?')).text).toMatch(/SEO audit \+ 90-day roadmap — €402/);
  });

  it('French without a model key gets an honest locale limit instead of English catalog text', async () => {
    const { text, packet } = await ask(
      'Bonjour, combien coûte un site web pour mon restaurant à Lyon, et proposez-vous la carte bancaire ?',
    );
    expect(packet.meta.visitorOutsideDeterministicLocales).toBe(true);
    expect(packet.meta.outsideLocaleHint).toBe('fr');
    expect(text).toMatch(/anglais, serbe ou allemand/i);
    expect(text).toMatch(/\/products/);
    expect(text).not.toMatch(/Quick setup — €566/);
  });
});

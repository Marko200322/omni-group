import { getDeliverable } from '../billing/lib/deliverable-catalog';
import { getPackageDeliverySpec } from '../billing/lib/package-delivery-spec';
import {
  omiDeliveryFor,
  omiPaymentReality,
  omiSpecExcludes,
  omiSpecIncludes,
  quoteOmiPackage,
  type OmiCommerceFacts,
  type OmiPackageQuote,
} from './omi-commerce-facts';
import type { OmiReplyLanguage } from './omi-extras';
import type { OmiProblemConcept } from './omi-problem-model';
import { omiFinalizeScript, omiKeepLatin as keep, omiToLatin } from './omi-script';

/**
 * Deterministic visitor replies in the visitor's language (en / sr / de, German uses "Sie").
 * Direct questions get direct answers: package + price, payment methods, delivery, scope, refunds,
 * contact, VAT/invoices. Every number comes from the catalog, checkout pricing, or payment config.
 */

export type OmiFaqIntent =
  | 'payment_methods'
  | 'delivery_time'
  | 'whats_included'
  | 'refund'
  | 'contact'
  | 'vat_invoice'
  | 'discount';

export type OmiReplyProduct = { id: string; name: string; href: string };

export type OmiComposeInput = {
  message: string;
  lang: OmiReplyLanguage;
  cyrillic?: boolean;
  commerce?: OmiCommerceFacts | null;
  products: OmiReplyProduct[];
  concepts: OmiProblemConcept[];
  consultStage?: string;
  intent?: string;
  noSuitable: boolean;
  /** Product the visitor is looking at or named explicitly. */
  focusedId?: string;
  /** Any industry / problem signal in the conversation. */
  hasSignal: boolean;
  topicDropped?: boolean;
};

const FAQ_PATTERNS: Record<OmiFaqIntent, RegExp> = {
  payment_methods:
    /\b(pay(ing|ment)?\s+(by|with|via|using)|payment (method|option)s?|can i pay|how (do|can) i pay|credit card|debit card|by card|bank transfer|wire transfer|paypal|iban|nacin\w* placanja|placanj\w*|platiti|platim|kartic\w*|uplat\w*|virman\w*|zahlen|bezahlen|zahlung\w*|kreditkarte|uberweisung\w*|vorkasse)\b/,
  delivery_time:
    /\b(how long|delivery (time|take)|when (will|do) i (get|receive)|turnaround|lead time|timeline|how fast|how quickly|delivered|koliko traje|rok isporuke|isporuk\w*|za koliko (dana|vremena)|kada (dobijam|cu dobiti)|wie lange|lieferzeit\w*|lieferung\w*|dauert|bis wann)\b/,
  whats_included:
    /\b(what('?s| is| does)? (included|include)|what do i get|what exactly (would|do) i get|scope|deliverables?|sta (je )?ukljuc\w*|sta dobijam|sta sadrz\w*|sadrzaj paketa|enthalten|inbegriffen|leistungsumfang|was bekomme)\b/,
  refund:
    /\b(refund policy|refunds?\b(?! this)|money[- ]back|get (my )?money back|guarantee\w*|warranty|cancel(lation)? policy|povracaj\w*|vracate novac|vracanje novca|garancij\w*|reklamacij\w*|ruckerstattung\w*|erstattung\w*|geld zuruck|garantie\w*|gewahrleistung|widerruf\w*|stornierung)\b/,
  contact:
    /\b(human|real person|talk to (a |someone)|speak (to|with)|contact (you|someone|sales|support)|phone|call me|email you|kontakt\w*|razgovar\w* sa|covek\w*|ziv\w* osob\w*|pozovite|ansprechpartner|mensch\w*|anrufen|kontaktieren|ruckruf)\b/,
  vat_invoice:
    /\b(vat|tax invoice|invoices?|reverse charge|company invoice|for (my|our) company|pdv\w*|racun za firmu|faktur\w*|mehrwertsteuer|ust[- ]?id\w*|umsatzsteuer\w*|rechnung\w*|reverse[- ]charge)\b/,
  discount: /\b(discounts?|promo(tion)?s?|coupons?|cheaper|popust\w*|akcij[ae]|snizenj\w*|rabatt\w*|gunstiger)\b/,
};

const PACKAGE_ASK =
  /\b(which (omni )?(package|plan|service|one)|what (package|plan) should|what should i (buy|choose|get)|recommend\w*|suggest\w*|how much|prices?|pricing|cost|costs|koji paket\w*|koje pakete|sta (mi )?preporuc\w*|preporuc\w*|preporuk\w*|koliko kost\w*|koliko bi kost\w*|cena|cene|cijena|welche[sn]? (paket\w*|leistung\w*)|empfehl\w*|was kostet|wie ?viel|preis\w*|kosten)\b/;
const GREETING_ONLY =
  /^(hi|hello|hey|good (morning|afternoon|evening)|zdravo|[cć]ao|hej|pozdrav|dobar dan|dobro jutro|dobro ve[cč]e|hallo|guten (tag|morgen|abend)|servus|moin|gr[uü](ss|ß) gott)[\s!.,?]*(omi)?[\s!.,?]*$/i;

/** Latin, lower-case, no diacritics — so `\b` boundaries work on Serbian/German input. */
export function foldOmiText(message: string): string {
  return omiToLatin(message)
    .replace(/ß/g, 'ss')
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

export function detectOmiFaqIntents(message: string): OmiFaqIntent[] {
  const text = foldOmiText(message);
  const out = (Object.keys(FAQ_PATTERNS) as OmiFaqIntent[]).filter((k) => FAQ_PATTERNS[k].test(text));
  // "pay by card … invoice" is a payment question; only treat invoice as VAT topic when VAT/company is mentioned.
  if (
    out.includes('vat_invoice') &&
    out.includes('payment_methods') &&
    !/\b(vat|pdv|mehrwertsteuer|ust|umsatzsteuer|reverse|company|firm|unternehmen)\b/i.test(text)
  ) {
    return out.filter((k) => k !== 'vat_invoice');
  }
  return out;
}

export function isOmiPackagePriceAsk(message: string): boolean {
  return PACKAGE_ASK.test(foldOmiText(message));
}

export function isOmiBareGreeting(message: string): boolean {
  return GREETING_ONLY.test(foldOmiText(message).trim());
}

type L<T = string> = Record<OmiReplyLanguage, T>;

const SKU_BLURB: Record<string, L> = {
  'setup-quick': {
    en: 'client portal with billing, notifications, CRM view and onboarding tasks',
    sr: 'klijentski portal sa naplatom, obaveštenjima, CRM pregledom i zadacima za početak rada',
    de: 'Kundenportal mit Abrechnung, Benachrichtigungen, CRM-Ansicht und Onboarding-Aufgaben',
  },
  'setup-full': {
    en: 'full onboarding: CRM with industry samples, automation module, CSV data migration, training and 30 days of support',
    sr: 'pun onboarding: CRM sa primerima za vašu delatnost, modul automatizacija, migracija podataka (CSV), obuka i 30 dana podrške',
    de: 'komplettes Onboarding: CRM mit Branchenbeispielen, Automatisierungsmodul, CSV-Datenmigration, Schulung und 30 Tage Support',
  },
  'setup-custom': {
    en: 'production go-live runbook your team executes (DNS, SSL, backup, monitoring)',
    sr: 'priručnik za produkcijsko puštanje koji sprovodi vaš tim (DNS, SSL, bekap, nadzor)',
    de: 'Go-live-Runbook für die Produktion, das Ihr Team umsetzt (DNS, SSL, Backup, Monitoring)',
  },
  audit: {
    en: 'technical audit of your current setup with risks and a prioritised 90-day plan',
    sr: 'tehnički audit postojećeg sistema sa rizicima i prioritetnim planom za 90 dana',
    de: 'technisches Audit Ihres aktuellen Setups mit Risiken und priorisiertem 90-Tage-Plan',
  },
  integration: {
    en: 'documented integration plan and config for the tools you already use (your developer wires it up)',
    sr: 'dokumentovan plan i konfiguracija za povezivanje alata koje već koristite (povezuje vaš programer)',
    de: 'dokumentierter Integrationsplan samt Konfiguration für Ihre bestehenden Tools (Umsetzung durch Ihren Entwickler)',
  },
  'workflow-design': {
    en: 'your intake, review and handoff steps mapped as written procedures',
    sr: 'vaši procesi (prijem, provera, predaja) opisani kao pisane procedure',
    de: 'Ihre Abläufe (Eingang, Prüfung, Übergabe) als schriftliche Arbeitsanweisungen',
  },
  'support-priority': {
    en: 'Care plan: monthly support queue with a 24h response target, AI ticket triage and a monthly health check',
    sr: 'Care plan: mesečna podrška sa ciljem odgovora u roku od 24h, AI razvrstavanjem tiketa i mesečnom proverom',
    de: 'Care-Plan: monatlicher Support mit 24-Stunden-Reaktionsziel, KI-Ticket-Triage und monatlichem Health-Check',
  },
  'support-dedicated': {
    en: 'dedicated monthly support with an 8h response target and human escalation',
    sr: 'posvećena mesečna podrška sa ciljem odgovora u roku od 8h i prosleđivanjem čoveku',
    de: 'dedizierter monatlicher Support mit 8-Stunden-Reaktionsziel und Eskalation an einen Menschen',
  },
  landing: {
    en: 'live branded landing page with sales copy for your niche and a contact section',
    sr: 'objavljena landing stranica sa prodajnim tekstom za vašu delatnost i kontakt sekcijom',
    de: 'live geschaltete Landingpage mit branchenspezifischem Verkaufstext und Kontaktbereich',
  },
  'website-business': {
    en: 'multi-page business website (5+ pages: services, pricing, contact)',
    sr: 'poslovni sajt sa 5+ strana (usluge, cene, kontakt)',
    de: 'mehrseitige Unternehmenswebsite (5+ Seiten: Leistungen, Preise, Kontakt)',
  },
  'website-ecommerce': {
    en: 'online shop with catalog, cart and orders (card payments need your own Stripe account)',
    sr: 'internet prodavnica sa katalogom, korpom i porudžbinama (plaćanje karticom traži vaš Stripe nalog)',
    de: 'Onlineshop mit Katalog, Warenkorb und Bestellungen (Kartenzahlung erfordert Ihr eigenes Stripe-Konto)',
  },
  'white-label-setup': {
    en: 'brand pack plus a live partner landing page for resale under your brand',
    sr: 'brend paket i partnerska landing stranica za preprodaju pod vašim brendom',
    de: 'Markenpaket plus Partner-Landingpage für den Weiterverkauf unter Ihrer Marke',
  },
  'sales-enablement': {
    en: 'sales scripts, FAQ and a closing checklist for your team',
    sr: 'prodajne skripte, česta pitanja i lista koraka za zatvaranje prodaje',
    de: 'Verkaufsskripte, FAQ und Abschluss-Checkliste für Ihr Team',
  },
  'vertical-package': {
    en: 'CRM and automation modules pre-set for your industry (monthly)',
    sr: 'CRM i moduli automatizacije podešeni za vašu delatnost (mesečno)',
    de: 'CRM- und Automatisierungsmodule, vorkonfiguriert für Ihre Branche (monatlich)',
  },
  'lead-gen-retainer': {
    en: 'one-time outbound setup: CRM pipeline, sequences and a weekly plan (you connect your ad accounts; no monthly fee)',
    sr: 'jednokratno podešavanje outbound prodaje: CRM tok, sekvence poruka i nedeljni plan (oglasne naloge povezujete vi; bez mesečne naplate)',
    de: 'einmaliges Outbound-Setup: CRM-Pipeline, Sequenzen und Wochenplan (Werbekonten verbinden Sie selbst; keine Monatsgebühr)',
  },
  'ai-support-retainer': {
    en: 'AI support: knowledge base, ticket queue and AI answers to common questions (monthly)',
    sr: 'AI podrška: baza znanja, red tiketa i AI odgovori na česta pitanja (mesečno)',
    de: 'KI-Support: Wissensdatenbank, Ticket-Warteschlange und KI-Antworten auf häufige Fragen (monatlich)',
  },
  'custom-software': {
    en: 'Node API + web app starter codebase with handoff (not a finished custom product)',
    sr: 'početni kod (Node API + veb aplikacija) sa primopredajom, nije gotov softver po meri',
    de: 'Starter-Codebasis (Node-API + Web-App) mit Übergabe, kein fertiges Individualprodukt',
  },
  'bundle-portal-presence': {
    en: 'client portal plus a live landing page in one purchase',
    sr: 'klijentski portal i landing stranica u jednoj kupovini',
    de: 'Kundenportal plus Landingpage in einem Paket',
  },
  'bundle-sales-launch': {
    en: 'live landing page plus a sales kit (scripts, FAQ) in one purchase',
    sr: 'landing stranica i prodajni komplet (skripte, česta pitanja) u jednoj kupovini',
    de: 'Landingpage plus Verkaufspaket (Skripte, FAQ) in einem Paket',
  },
  'bundle-ops-clarity': {
    en: 'technical audit plus a workflow plan together',
    sr: 'tehnički audit i plan procesa zajedno',
    de: 'technisches Audit plus Prozessplan zusammen',
  },
  'seo-audit': {
    en: 'technical SEO audit, AI search readiness check (can AI crawlers read your site), keyword gaps, competitor benchmark and a 90-day roadmap',
    sr: 'tehnički SEO audit, provera spremnosti za AI pretragu (da li AI pretraživači mogu da čitaju sajt), analiza ključnih reči i konkurencije i plan za 90 dana',
    de: 'technisches SEO-Audit, Check der KI-Suchbereitschaft (dürfen KI-Crawler Ihre Website lesen), Keyword-Lücken, Wettbewerbsvergleich und 90-Tage-Roadmap',
  },
  'email-marketing': {
    en: 'one-time email/SMS setup: campaign strategy, sequence templates and audience segmentation',
    sr: 'jednokratno podešavanje imejl/SMS kampanja: strategija, šabloni sekvenci i segmentacija publike',
    de: 'einmaliges E-Mail-/SMS-Setup: Kampagnenstrategie, Sequenzvorlagen und Zielgruppensegmentierung',
  },
  'reputation-management': {
    en: 'one-time reviews setup: review funnel, response templates and a Google Business profile audit',
    sr: 'jednokratno podešavanje: sistem za prikupljanje recenzija, šabloni odgovora i audit Google Business profila',
    de: 'einmaliges Bewertungs-Setup: Bewertungs-Funnel, Antwortvorlagen und Audit Ihres Google-Unternehmensprofils',
  },
  'website-subscription': {
    en: 'business website on your own domain for a monthly fee: hosting, HTTPS and small edits included, no setup fee, cancel any month',
    sr: 'poslovni sajt na vašem domenu uz mesečnu pretplatu: hosting, HTTPS i sitne izmene uključeni, bez troška na startu, otkaz bilo kog meseca',
    de: 'Unternehmenswebsite auf Ihrer eigenen Domain zum Monatspreis: Hosting, HTTPS und kleine Änderungen inklusive, keine Einrichtungsgebühr, monatlich kündbar',
  },
  'accessibility-audit': {
    en: 'one-time accessibility audit: automated WCAG 2.2 AA checks of up to 20 pages, a browser test for contrast, a prioritized fix list and an accessibility statement draft (not a legal certificate)',
    sr: 'jednokratni audit pristupačnosti: automatska WCAG 2.2 AA provera do 20 stranica, test kontrasta u pregledaču, lista ispravki po prioritetu i nacrt izjave o pristupačnosti (nije pravni sertifikat)',
    de: 'einmaliges Barrierefreiheits-Audit: automatische WCAG-2.2-AA-Prüfung von bis zu 20 Seiten, Kontrasttest im Browser, priorisierte Mängelliste und Entwurf einer Erklärung zur Barrierefreiheit (kein Rechtszertifikat)',
  },
};

const CONCEPT_TEXT: Record<OmiProblemConcept, L> = {
  REPETITIVE_MANUAL_WORK: { en: 'manual data transfer', sr: 'ručno prepisivanje podataka', de: 'manuelle Datenübertragung' },
  SYSTEMS_NOT_CONNECTED: { en: 'systems that do not talk to each other', sr: 'sistemi koji nisu povezani', de: 'nicht verbundene Systeme' },
  TRAFFIC_WITHOUT_CONVERSION: { en: 'visitors who do not convert', sr: 'posete bez kupovine', de: 'Besucher ohne Abschluss' },
  WEAK_WEB_PRESENCE: { en: 'a weak or missing website', sr: 'slab ili nepostojeći sajt', de: 'fehlende oder schwache Website' },
  MISSED_INQUIRIES: { en: 'missed inquiries and follow-up', sr: 'propušteni upiti i praćenje', de: 'verpasste Anfragen und Nachverfolgung' },
  POOR_REPORTING: { en: 'no operational visibility', sr: 'nema pregleda poslovanja', de: 'fehlende Übersicht über den Betrieb' },
  REPETITIVE_CUSTOMER_QUESTIONS: { en: 'repetitive customer questions', sr: 'ista pitanja klijenata', de: 'wiederkehrende Kundenfragen' },
  BOOKING_FRICTION: { en: 'reservations / bookings', sr: 'rezervacije i zakazivanje', de: 'Reservierungen / Terminbuchung' },
  BILLING_SCATTERED: { en: 'billing spread across tools', sr: 'naplata razbacana po alatima', de: 'verstreute Abrechnung' },
  DEMAND_UNSPECIFIED: { en: 'more customers (channel not yet clear)', sr: 'više klijenata (kanal još nije jasan)', de: 'mehr Kunden (Kanal noch unklar)' },
  PROCESS_ERRORS_OR_CHURN: { en: 'errors or lost customers in the process', sr: 'greške ili gubitak klijenata u procesu', de: 'Fehler oder Kundenverluste im Ablauf' },
  WEAK_REPUTATION: { en: 'weak online reviews', sr: 'slabe recenzije na internetu', de: 'schwache Online-Bewertungen' },
  WEBSITE_ACCESSIBILITY: { en: 'website accessibility (WCAG)', sr: 'pristupačnost sajta (WCAG)', de: 'Barrierefreiheit der Website (WCAG)' },
};

function nameFor(id: string, lang: OmiReplyLanguage, fallback: string): string {
  const d = getDeliverable(id);
  if (!d) return fallback;
  return lang === 'sr' && d.nameSr ? d.nameSr : d.name;
}

function blurbFor(id: string, lang: OmiReplyLanguage): string | null {
  return SKU_BLURB[id.split('__')[0]]?.[lang] ?? null;
}

function eur(n: number): string {
  return `€${n.toLocaleString('en-US')}`;
}

export function formatOmiQuote(q: OmiPackageQuote, lang: OmiReplyLanguage): string {
  const monthly = q.billing === 'monthly';
  const per: L = monthly
    ? { en: '/month', sr: ' mesečno', de: ' pro Monat' }
    : { en: ' one-time', sr: ' jednokratno', de: ' einmalig' };
  if (!q.introApplied) return `${eur(q.chargeEur)}${per[lang]}`;
  const tail: L = {
    en: `intro price, −${q.discountPct}% for the first ${q.maxSlots} clients; regular price ${eur(q.listPriceEur)}`,
    sr: `uvodna cena, −${q.discountPct}% za prvih ${q.maxSlots} klijenata; redovna cena ${eur(q.listPriceEur)}`,
    de: `Einführungspreis, −${q.discountPct} % für die ersten ${q.maxSlots} Kunden; regulärer Preis ${eur(q.listPriceEur)}`,
  };
  return `${eur(q.chargeEur)}${per[lang]} (${tail[lang]})`;
}

function deliveryText(id: string, lang: OmiReplyLanguage): string {
  const d = omiDeliveryFor(id);
  if (d.kind === 'explicit' && d.window) {
    const w = keep(d.window);
    return { en: `ready within ${w} of payment confirmation`, sr: `isporuka za ${w} od potvrde uplate`, de: `Lieferung innerhalb von ${w} nach Zahlungseingang` }[lang];
  }
  if (d.kind === 'monthly') {
    return { en: 'monthly service, starts once payment is confirmed', sr: 'mesečna usluga, počinje po potvrdi uplate', de: 'monatliche Leistung, Start nach Zahlungseingang' }[lang];
  }
  if (d.kind === 'scoped') {
    return { en: 'timeline agreed by email after a short scoping step', sr: 'rok se dogovara imejlom posle kratke procene obima', de: 'Zeitplan wird nach kurzer Abstimmung per E-Mail vereinbart' }[lang];
  }
  return {
    en: 'produced automatically once payment is confirmed and delivered to your client portal',
    sr: 'pravi se automatski po potvrdi uplate i stiže u vaš klijentski portal',
    de: 'wird nach Zahlungseingang automatisch erstellt und in Ihr Kundenportal geliefert',
  }[lang];
}

function packageLine(p: OmiReplyProduct, index: number, input: OmiComposeInput): string | null {
  const q = quoteOmiPackage(p.id, input.commerce);
  if (!q) return null;
  const { lang } = input;
  const name = keep(nameFor(p.id, lang, p.name));
  const blurb = blurbFor(p.id, lang);
  const link = q.selfServeCheckout ? p.href : '/contact';
  return `${index}) ${name} — ${formatOmiQuote(q, lang)}.${blurb ? ` ${capitalize(blurb)}.` : ''} ${capitalize(
    deliveryText(p.id, lang),
  )}. ${link}`;
}

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function introNote(input: OmiComposeInput, ids: string[]): string | null {
  const quotes = ids.map((id) => quoteOmiPackage(id, input.commerce)).filter((q): q is OmiPackageQuote => Boolean(q));
  const q = quotes.find((x) => x.introApplied);
  if (!q) return null;
  return {
    en: `The intro price is what checkout charges now — ${q.remainingSlots} of ${q.maxSlots} intro slots are left; after that the regular price applies.`,
    sr: `Uvodnu cenu naplaćujemo pri kupovini sada — ostalo je još ${q.remainingSlots} od ${q.maxSlots} mesta; posle toga važi redovna cena.`,
    de: `Der Einführungspreis wird jetzt an der Kasse berechnet — ${q.remainingSlots} von ${q.maxSlots} Plätzen sind noch frei; danach gilt der reguläre Preis.`,
  }[input.lang];
}

function paymentSentence(input: OmiComposeInput, detailed: boolean): string {
  const pay = omiPaymentReality(input.commerce);
  const { lang } = input;
  if (!pay.known) {
    return {
      en: 'Available payment methods are shown at checkout; if anything is unclear, ask us via /contact.',
      sr: 'Dostupni načini plaćanja prikazani su pri kupovini; ako nešto nije jasno, pišite nam preko /contact.',
      de: 'Die verfügbaren Zahlungsarten sehen Sie an der Kasse; bei Fragen erreichen Sie uns über /contact.',
    }[lang];
  }
  const parts: string[] = [];
  if (pay.cardLive && pay.bankTransfer) {
    parts.push({
      en: `You can pay by card (${keep('Stripe')}) or by bank transfer.`,
      sr: `Možete platiti karticom (${keep('Stripe')}) ili uplatom na račun.`,
      de: `Sie können per Karte (${keep('Stripe')}) oder per Banküberweisung bezahlen.`,
    }[lang]);
  } else if (pay.cardLive) {
    parts.push({
      en: `You can pay by card (${keep('Stripe')}); fulfillment starts right after the payment is confirmed.`,
      sr: `Plaćanje je karticom (${keep('Stripe')}); isporuka kreće čim se uplata potvrdi.`,
      de: `Sie bezahlen per Karte (${keep('Stripe')}); die Lieferung beginnt direkt nach Zahlungsbestätigung.`,
    }[lang]);
  } else if (pay.bankTransfer) {
    parts.push({
      en: 'Right now payment is by bank transfer only.',
      sr: 'Trenutno je plaćanje moguće samo uplatom na račun.',
      de: 'Derzeit ist nur die Zahlung per Banküberweisung möglich.',
    }[lang]);
  } else {
    parts.push({
      en: 'Online payment is not switched on yet — use /contact and we will send you an invoice.',
      sr: 'Plaćanje preko sajta još nije uključeno — pišite nam preko /contact i poslaćemo vam fakturu.',
      de: 'Die Online-Zahlung ist noch nicht freigeschaltet — schreiben Sie uns über /contact, dann senden wir Ihnen eine Rechnung.',
    }[lang]);
  }
  if (pay.paypal) {
    parts.push({ en: `${keep('PayPal')} is also available.`, sr: `Dostupan je i ${keep('PayPal')}.`, de: `${keep('PayPal')} ist ebenfalls möglich.` }[lang]);
  }
  if (detailed && pay.bankTransfer) {
    parts.push({
      en: 'After checkout you get an invoice with our IBAN and a payment reference; we confirm the funds manually and your order starts then (bank transfers usually clear in 1–3 business days).',
      sr: 'Posle porudžbine dobijate fakturu sa IBAN-om i pozivom na broj; uplatu potvrđujemo ručno i tada porudžbina kreće (prenos obično traje 1–3 radna dana).',
      de: 'Nach der Bestellung erhalten Sie eine Rechnung mit unserer IBAN und einem Verwendungszweck; wir bestätigen den Zahlungseingang manuell, danach startet Ihr Auftrag (Überweisungen dauern meist 1–3 Werktage).',
    }[lang]);
  }
  if (detailed && !pay.cardLive) {
    parts.push({
      en: 'Card payment is not available yet.',
      sr: 'Plaćanje karticom još nije dostupno.',
      de: 'Kartenzahlung ist noch nicht verfügbar.',
    }[lang]);
  }
  return parts.join(' ');
}

function deliveryAnswer(input: OmiComposeInput, ids: string[]): string {
  const { lang } = input;
  const general = {
    en: `Fulfillment starts automatically once your payment is confirmed: most packages are produced right away and land in your client portal (/dashboard/deliveries); Quick setup takes ${keep('24–48h')}, monthly services start on confirmation, and the Software starter kit timeline is agreed by email.`,
    sr: `Isporuka kreće automatski čim se uplata potvrdi: većina paketa se izrađuje odmah i stiže u vaš klijentski portal (/dashboard/deliveries); Brzo podešavanje traje ${keep('24–48h')}, mesečne usluge počinju po potvrdi, a rok za Softver starter kit dogovaramo imejlom.`,
    de: `Die Lieferung startet automatisch, sobald Ihre Zahlung bestätigt ist: Die meisten Pakete werden sofort erstellt und in Ihrem Kundenportal (/dashboard/deliveries) bereitgestellt; Quick setup dauert ${keep('24–48h')}, monatliche Leistungen starten mit der Bestätigung, und beim Software starter kit wird der Zeitplan per E-Mail vereinbart.`,
  }[lang];
  const pay = omiPaymentReality(input.commerce);
  const bankNote =
    pay.known && pay.bankTransfer && !pay.cardLive
      ? {
          en: ' With bank transfer, add the 1–3 business days the transfer needs to clear.',
          sr: ' Kod uplate na račun računajte i 1–3 radna dana dok uplata ne legne.',
          de: ' Bei Überweisung kommen 1–3 Werktage für den Zahlungseingang hinzu.',
        }[lang]
      : '';
  const specific = ids
    .slice(0, 3)
    .map((id) => `${keep(nameFor(id, lang, id))}: ${deliveryText(id, lang)}`)
    .join('; ');
  return `${general}${bankNote}${specific ? ` ${specific}.` : ''}`;
}

function includedAnswer(input: OmiComposeInput, id: string | undefined): string {
  const { lang } = input;
  if (!id) {
    return {
      en: 'Each package card on /products lists exactly what is included and what is not. Tell me which package you mean and I will summarise it.',
      sr: 'Na /products svaka kartica paketa navodi tačno šta je uključeno, a šta nije. Recite mi koji paket vas zanima i ukratko ću ga opisati.',
      de: 'Auf /products ist bei jedem Paket genau aufgeführt, was enthalten ist und was nicht. Nennen Sie mir das Paket, dann fasse ich es für Sie zusammen.',
    }[lang];
  }
  const name = keep(nameFor(id, lang, id));
  const q = quoteOmiPackage(id, input.commerce);
  const priceTail = q
    ? ` ${{ en: 'Price', sr: 'Cena', de: 'Preis' }[lang]}: ${formatOmiQuote(q, lang)}. ${q.selfServeCheckout ? `/products#${id}` : '/contact'}`
    : '';
  return `${includedBody(lang, id, name)}${priceTail}`;
}

function includedBody(lang: OmiReplyLanguage, id: string, name: string): string {
  const spec = getPackageDeliverySpec(id);
  const inc = omiSpecIncludes(id, 4);
  const exc = omiSpecExcludes(id, 2);
  if (lang === 'sr' && spec?.descriptionSr) {
    return `${name}: ${keep(spec.descriptionSr)}${exc.length ? ` Nije uključeno: ${keep(exc.join('; '))}.` : ''}`;
  }
  if (lang === 'de') {
    return `${name} umfasst (laut Paketbeschreibung): ${keep(inc.join('; '))}.${exc.length ? ` Nicht enthalten: ${keep(exc.join('; '))}.` : ''}`;
  }
  return `${name} includes: ${inc.join('; ')}.${exc.length ? ` Not included: ${exc.join('; ')}.` : ''}`;
}

function refundAnswer(lang: OmiReplyLanguage): string {
  return {
    en: 'Refunds (see /legal/refund): if we cannot deliver a package as described, contact us within 14 days of payment confirmation and we will offer a revision, a partial or a full refund depending on what was already delivered. Once fulfillment of a digital package has started it is otherwise non-refundable, and monthly services can be cancelled before the next billing period. We do not promise specific business results.',
    sr: 'Povraćaj novca (vidi /legal/refund): ako ne možemo da isporučimo paket kako je opisan, javite nam se u roku od 14 dana od potvrde uplate i ponudićemo doradu, delimičan ili pun povraćaj, u zavisnosti od toga šta je već isporučeno. Kada izrada digitalnog paketa počne, inače nema povraćaja, a mesečne usluge možete otkazati pre sledećeg obračunskog perioda. Ne obećavamo konkretne poslovne rezultate.',
    de: 'Erstattungen (siehe /legal/refund): Wenn wir ein Paket nicht wie beschrieben liefern können, melden Sie sich innerhalb von 14 Tagen nach Zahlungsbestätigung; wir bieten dann je nach bereits Geliefertem eine Nachbesserung, eine Teil- oder eine volle Erstattung an. Nach Beginn der Erstellung eines digitalen Pakets ist eine Erstattung ansonsten ausgeschlossen; monatliche Leistungen können Sie vor dem nächsten Abrechnungszeitraum kündigen. Konkrete Geschäftsergebnisse versprechen wir nicht.',
  }[lang];
}

function contactAnswer(lang: OmiReplyLanguage): string {
  return {
    en: 'You can reach a person from our team via /contact — mention your business and question and we will reply by email. Existing clients can also open a ticket under Support after signing in at /login.',
    sr: 'Čoveka iz našeg tima dobijate preko /contact — napišite čime se bavite i šta vas zanima, odgovorićemo imejlom. Postojeći klijenti mogu i da otvore tiket u delu Podrška posle prijave na /login.',
    de: 'Einen Menschen aus unserem Team erreichen Sie über /contact — nennen Sie kurz Ihr Unternehmen und Ihre Frage, wir antworten per E-Mail. Bestehende Kunden können nach der Anmeldung unter /login auch ein Support-Ticket eröffnen.',
  }[lang];
}

function vatAnswer(input: OmiComposeInput): string {
  const rc = input.commerce?.reverseChargeEnabled ?? true;
  return {
    en: `Every order gets an invoice in EUR (available under /dashboard/documents). Enter your company name and VAT ID at checkout and they are printed on the invoice.${
      rc
        ? ' Omni invoices from Serbia: EU businesses with a valid VAT ID get a reverse-charge invoice (you account for the VAT), and other foreign businesses are invoiced without Serbian VAT.'
        : ''
    } Your accountant decides the local treatment.`,
    sr: `Za svaku porudžbinu dobijate fakturu u evrima (u /dashboard/documents). Pri kupovini unesite naziv firme i PIB/PDV broj i biće navedeni na fakturi.${
      rc
        ? ' Firme iz EU sa važećim PDV brojem dobijaju fakturu sa obrnutim obračunom (PDV obračunava primalac), a ostale strane firme fakturu bez srpskog PDV-a.'
        : ''
    } Za domaći poreski tretman konsultujte svog knjigovođu.`,
    de: `Für jede Bestellung erhalten Sie eine Rechnung in EUR (unter /dashboard/documents). Geben Sie an der Kasse Firmennamen und USt-IdNr. an, dann stehen diese auf der Rechnung.${
      rc
        ? ' Omni rechnet aus Serbien ab: Unternehmen in der EU mit gültiger USt-IdNr. erhalten eine Rechnung im Reverse-Charge-Verfahren (Sie führen die Umsatzsteuer selbst ab), andere ausländische Unternehmen eine Rechnung ohne serbische Mehrwertsteuer.'
        : ''
    } Die steuerliche Behandlung bei Ihnen klärt Ihr Steuerberater.`,
  }[input.lang];
}

function discountAnswer(input: OmiComposeInput): string {
  const f = input.commerce;
  const open = f && f.introRedeemed != null && f.intro.enabled && f.intro.maxSlots - f.introRedeemed > 0;
  if (open && f) {
    const left = f.intro.maxSlots - (f.introRedeemed ?? 0);
    return {
      en: `Yes — the intro offer: the first ${f.intro.maxSlots} clients pay ${f.intro.discountPct}% less on expert packages, applied automatically at checkout (${left} slots left). There are no other discount codes.`,
      sr: `Da — uvodna ponuda: prvih ${f.intro.maxSlots} klijenata plaća ${f.intro.discountPct}% manje za ekspertske pakete, automatski pri kupovini (ostalo je ${left} mesta). Drugih kodova za popust nema.`,
      de: `Ja — das Einführungsangebot: Die ersten ${f.intro.maxSlots} Kunden zahlen für Expertenpakete ${f.intro.discountPct} % weniger, automatisch an der Kasse abgezogen (noch ${left} Plätze frei). Weitere Rabattcodes gibt es nicht.`,
    }[input.lang];
  }
  return {
    en: 'There is no active promotion right now — checkout charges the regular list price shown on /products.',
    sr: 'Trenutno nema aktivne promocije — pri kupovini važi redovna cena sa /products.',
    de: 'Derzeit gibt es keine aktive Aktion — an der Kasse gilt der reguläre Listenpreis von /products.',
  }[input.lang];
}

export function formatOmiGreeting(lang: OmiReplyLanguage, cyrillic = false): string {
  return omiFinalizeScript(greeting(lang), cyrillic && lang === 'sr');
}

function greeting(lang: OmiReplyLanguage): string {
  return {
    en: "Hi, I'm Omi, Omni Group's AI assistant (not a human). Tell me about your business and what you need — or ask me directly about packages, prices, payment or delivery.",
    sr: 'Zdravo, ja sam Omi, AI asistent Omni Group-a (nisam čovek). Recite mi čime se bavite i šta vam treba — ili me direktno pitajte za pakete, cene, plaćanje ili isporuku.',
    de: 'Guten Tag, ich bin Omi, der KI-Assistent von Omni Group (kein Mensch). Erzählen Sie mir kurz von Ihrem Unternehmen und Ihrem Bedarf — oder fragen Sie mich direkt nach Paketen, Preisen, Zahlung oder Lieferung.',
  }[lang];
}

function offTopic(lang: OmiReplyLanguage): string {
  return {
    en: "That's outside what I can help with — I'm Omi, Omni Group's AI assistant for websites, client portals, automation and support packages. Tell me about your business and I'll suggest a package with its price, or ask about payment, delivery or invoices. For anything else: /contact.",
    sr: 'To je van onoga u čemu mogu da pomognem — ja sam Omi, AI asistent Omni Group-a za sajtove, klijentske portale, automatizaciju i podršku. Recite mi čime se bavite i predložiću paket sa cenom, ili pitajte za plaćanje, isporuku ili fakture. Za sve ostalo: /contact.',
    de: 'Dabei kann ich leider nicht helfen — ich bin Omi, der KI-Assistent von Omni Group für Websites, Kundenportale, Automatisierung und Support-Pakete. Erzählen Sie mir von Ihrem Unternehmen, dann schlage ich Ihnen ein Paket mit Preis vor, oder fragen Sie nach Zahlung, Lieferung oder Rechnungen. Für alles andere: /contact.',
  }[lang];
}

function noFit(lang: OmiReplyLanguage): string {
  return {
    en: 'Omni does not currently have a verified package for that. I will not force a nearby package — use /contact if you want a person to look at it.',
    sr: 'Omni trenutno nema provereni paket za to. Neću vam nuditi nešto približno — pišite preko /contact ako želite da to pogleda neko iz tima.',
    de: 'Dafür hat Omni derzeit kein geprüftes Paket. Ich biete Ihnen nichts „Ähnliches“ an — über /contact kann sich gern jemand aus dem Team das ansehen.',
  }[lang];
}

function recommendationBlock(input: OmiComposeInput): { text: string; ids: string[] } {
  const { lang } = input;
  const focused = input.focusedId ? input.products.find((p) => p.id === input.focusedId) : undefined;
  const picks = focused ? [focused] : input.products.slice(0, 3);
  if (!picks.length || input.noSuitable) return { text: noFit(lang), ids: [] };
  const lead = {
    en: picks.length > 1 ? 'Based on what you wrote, these packages fit best:' : 'Based on what you wrote, this package fits best:',
    sr: picks.length > 1 ? 'Na osnovu onoga što ste napisali, ovo su najbolji paketi:' : 'Na osnovu onoga što ste napisali, ovo je najbolji paket:',
    de: picks.length > 1 ? 'Nach Ihrer Beschreibung passen diese Pakete am besten:' : 'Nach Ihrer Beschreibung passt dieses Paket am besten:',
  }[lang];
  const lines = picks.map((p, i) => packageLine(p, i + 1, input)).filter((l): l is string => Boolean(l));
  const parts = [lead, ...lines];
  if (input.concepts.includes('BOOKING_FRICTION')) {
    parts.push({
      en: 'Honest note: none of these includes an online reservation/booking engine — guests send reservation requests through the contact section, and you confirm them.',
      sr: 'Iskreno: nijedan od ovih paketa ne uključuje sistem za rezervacije preko interneta — gosti šalju zahtev za rezervaciju kroz kontakt sekciju, a vi ga potvrđujete.',
      de: 'Ehrlicher Hinweis: Keines dieser Pakete enthält ein Online-Reservierungs- oder Buchungssystem — Anfragen kommen über den Kontaktbereich, und Sie bestätigen sie.',
    }[lang]);
  }
  const ids = picks.map((p) => p.id);
  const intro = introNote(input, ids);
  if (intro) parts.push(intro);
  return { text: parts.join('\n'), ids };
}

function closingQuestion(input: OmiComposeInput): string {
  return {
    en: 'What matters most for you right now — so I can narrow this down to one package?',
    sr: 'Šta vam je trenutno najvažnije, da bih suzio izbor na jedan paket?',
    de: 'Was ist Ihnen im Moment am wichtigsten, damit ich die Auswahl auf ein Paket eingrenzen kann?',
  }[input.lang];
}

function localizedConsult(input: OmiComposeInput): string {
  const { lang } = input;
  const heard = input.concepts.slice(0, 2).map((c) => CONCEPT_TEXT[c][lang]);
  if (input.intent === 'deny') {
    return {
      en: 'Understood — I will drop that package assumption. What is actually going wrong: time, money, customers, errors, or day-to-day friction?',
      sr: 'Razumem — odbacujem tu pretpostavku o paketu. Šta zapravo ne funkcioniše: vreme, novac, klijenti, greške ili svakodnevni zastoji?',
      de: 'Verstanden — diese Paketannahme lasse ich fallen. Was läuft tatsächlich schief: Zeit, Geld, Kunden, Fehler oder Reibung im Alltag?',
    }[lang];
  }
  if (input.topicDropped) {
    return {
      en: 'Understood — previous topic dropped. What is the new bottleneck?',
      sr: 'Važi — prethodnu temu ostavljamo. Šta je sada glavni problem?',
      de: 'Verstanden — das vorherige Thema lassen wir. Was ist jetzt der wichtigste Engpass?',
    }[lang];
  }
  if (input.consultStage === 'discover' || !input.products.length) {
    const hint = heard.length
      ? { en: ` I hear: ${heard.join(' and ')}.`, sr: ` Čujem: ${heard.join(' i ')}.`, de: ` Ich höre heraus: ${heard.join(' und ')}.` }[lang]
      : '';
    return {
      en: `Happy to help.${hint} What is costing you the most right now — time, money, missed customers, errors, or visibility? If you already want prices, just ask "which package and how much?".`,
      sr: `Rado ću pomoći.${hint} Šta vas trenutno najviše košta — vreme, novac, propušteni klijenti, greške ili nedostatak pregleda? Ako odmah želite cene, samo pitajte „koji paket i koliko košta?“.`,
      de: `Gern helfe ich Ihnen.${hint} Was kostet Sie im Moment am meisten — Zeit, Geld, verpasste Kunden, Fehler oder fehlende Übersicht? Wenn Sie direkt Preise möchten, fragen Sie einfach „Welches Paket und was kostet es?“.`,
    }[lang];
  }
  const p = input.products[0];
  const q = quoteOmiPackage(p.id, input.commerce);
  const name = keep(nameFor(p.id, lang, p.name));
  const price = q ? ` — ${formatOmiQuote(q, lang)}` : '';
  const problem = heard[0];
  return {
    en: `${problem ? `The main problem I hear: ${problem}. ` : ''}The package that maps to it is ${name}${price}. ${p.href} Does that match your situation, or is something else the real bottleneck?`,
    sr: `${problem ? `Glavni problem koji čujem: ${problem}. ` : ''}Paket koji tome odgovara je ${name}${price}. ${p.href} Da li to odgovara vašoj situaciji ili je pravi problem nešto drugo?`,
    de: `${problem ? `Das Hauptproblem, das ich höre: ${problem}. ` : ''}Dazu passt das Paket ${name}${price}. ${p.href} Trifft das Ihre Situation, oder liegt der eigentliche Engpass woanders?`,
  }[lang];
}

/** A question with no business signal ("what's the weather?") — as opposed to an unmet business need. */
function isOffTopicQuestion(input: OmiComposeInput): boolean {
  if (input.topicDropped || (input.intent && input.intent !== 'other')) return false;
  const text = foldOmiText(input.message);
  const question =
    text.includes('?') || /^(what|who|when|where|why|how|is|are|do|does|can|sta|ko|kada|gde|zasto|kako|da li|was|wer|wann|wo|warum|wie)\b/.test(text.trim());
  const need = /\b(need|want|looking for|require|solution|treba|trebam|trebaju|resenje|brauche\w*|suche\w*|losung)\b/.test(text);
  return question && !need;
}

/**
 * Returns the visitor reply, or null when the legacy English consult formatter should answer
 * (English, no direct question, conversation already carries a diagnosed problem).
 */
export function composeOmiVisitorReply(input: OmiComposeInput): string | null {
  const { lang } = input;
  const finalize = (text: string) => omiFinalizeScript(text, Boolean(input.cyrillic && lang === 'sr'));
  if (isOmiBareGreeting(input.message)) return finalize(greeting(lang));

  const faq = detectOmiFaqIntents(input.message);
  const ask = isOmiPackagePriceAsk(input.message) || input.intent === 'buy' || input.intent === 'price';
  const namedFocus = input.focusedId ?? null;

  if (faq.length) {
    const parts: string[] = [];
    let ids: string[] = namedFocus ? [namedFocus] : [];
    const faqNeedsPackages = faq.includes('whats_included') || faq.includes('delivery_time');
    if (ask && input.hasSignal && !faq.every((f) => f === 'discount')) {
      const block = recommendationBlock(input);
      parts.push(block.text);
      ids = block.ids;
    } else if (faqNeedsPackages && !ids.length && input.products[0] && input.hasSignal && input.focusedId) {
      ids = [input.products[0].id];
    }
    for (const intent of faq) {
      if (intent === 'payment_methods') parts.push(paymentSentence(input, true));
      if (intent === 'delivery_time') parts.push(deliveryAnswer(input, ids));
      if (intent === 'whats_included') parts.push(includedAnswer(input, ids[0]));
      if (intent === 'refund') parts.push(refundAnswer(lang));
      if (intent === 'contact') parts.push(contactAnswer(lang));
      if (intent === 'vat_invoice') parts.push(vatAnswer(input));
      if (intent === 'discount') parts.push(discountAnswer(input));
    }
    return finalize(parts.join('\n'));
  }

  if (ask) {
    if (!input.hasSignal) {
      const askBusiness = {
        en: 'Happy to point you to the right package and price. What kind of business do you run, and what should the package fix first (website, client portal, automation, support)? All prices are on /products.',
        sr: 'Rado ću vas uputiti na pravi paket i cenu. Čime se bavite i šta paket treba prvo da reši (sajt, klijentski portal, automatizacija, podrška)? Sve cene su na /products.',
        de: 'Gern nenne ich Ihnen das passende Paket mit Preis. In welcher Branche sind Sie tätig, und was soll das Paket zuerst lösen (Website, Kundenportal, Automatisierung, Support)? Alle Preise finden Sie auf /products.',
      }[lang];
      return finalize(askBusiness);
    }
    if (lang === 'en' && input.concepts.length > 0 && !input.concepts.every((c) => c === 'WEAK_WEB_PRESENCE' || c === 'BOOKING_FRICTION')) {
      return null;
    }
    const block = recommendationBlock(input);
    const parts = [block.text];
    if (block.ids.length) {
      parts.push(paymentSentence(input, false));
      parts.push(closingQuestion(input));
    }
    return finalize(parts.join('\n'));
  }

  if (!input.hasSignal && input.noSuitable && isOffTopicQuestion(input)) {
    return finalize(offTopic(lang));
  }
  if (lang === 'en') return null;
  if (input.consultStage === 'unavailable') return finalize(noFit(lang));
  return finalize(localizedConsult(input));
}

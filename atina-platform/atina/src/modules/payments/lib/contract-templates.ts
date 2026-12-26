import type { ContractDocumentKind, InvoiceDocumentSection } from './invoice-pdf-layout';

/**
 * Bilingual contract clauses (Serbian legal text left, English right). Wording is a working draft:
 * every template stays `lawyerApproved: false` until counsel signs off, and the PDF then carries
 * `CONTRACT_DRAFT_NOTE`. Bump `version` whenever the text changes; the version is stored per order.
 */
export type ContractTemplate = {
  kind: ContractDocumentKind;
  version: string;
  lawyerApproved: boolean;
  sections: (ctx: ContractTemplateContext) => InvoiceDocumentSection[];
};

export type ContractTemplateContext = {
  termsVersion: string;
  termsUrl: string;
  refundUrl: string;
  privacyUrl: string;
  /** One-time packages only, or a recurring SaaS plan / retainer. */
  billing: 'one_time' | 'monthly' | 'yearly';
  /** Deliverable processes personal data on the buyer's behalf (CRM, support, lead gen, hosting). */
  dpaRequired: boolean;
  /** Retainer / support tiers that promise response times. */
  slaIncluded: boolean;
  proformaNumber?: string;
  /** Prevailing language when the two texts differ. */
  prevailingLanguage: 'sr' | 'en';
  enterprise?: {
    termMonths: number;
    noticeDays: number;
    responseHoursCritical: number;
    availabilityPercent: string;
    creditCapPercent: number;
    liabilityCapMonths: number;
    acceptanceDays: number;
    paymentDays: number;
  };
  partner?: {
    commissionPercent: number;
    laterRetainerPercent: number;
    payoutDays: number;
    noticeDays: number;
    liabilityCapMonths: number;
    whiteLabel: boolean;
  };
};

export const CONTRACT_DRAFT_NOTE =
  'NACRT – tekst ugovora čeka pravnu proveru i nije za potpis. / DRAFT – contract wording pending legal review; not for signature.';

const L = (sr: string, en: string) => ({ sr, en });

function prevailing(ctx: ContractTemplateContext): [string, string] {
  return ctx.prevailingLanguage === 'sr'
    ? ['Ugovor je sačinjen na srpskom i engleskom jeziku; u slučaju razlike merodavan je tekst na srpskom jeziku.',
       'This agreement is made in Serbian and English; if the texts differ, the Serbian text prevails.']
    : ['Ugovor je sačinjen na srpskom i engleskom jeziku; u slučaju razlike merodavan je tekst na engleskom jeziku.',
       'This agreement is made in Serbian and English; if the texts differ, the English text prevails.'];
}

function governingLaw(ctx: ContractTemplateContext, seat: [string, string] = ['Prodavca', 'Seller']): InvoiceDocumentSection {
  const [langSr, langEn] = prevailing(ctx);
  return {
    heading: L('Merodavno pravo i jezik', 'Governing law and language'),
    sr: [
      `Na Ugovor se primenjuje pravo Republike Srbije, uz isključenje Konvencije UN o ugovorima o međunarodnoj prodaji robe (CISG). Za sporove je nadležan sud prema sedištu ${seat[0]}, osim ako prinudni propisi određuju drugačije.`,
      langSr,
    ],
    en: [
      `This agreement is governed by the law of the Republic of Serbia, excluding the UN Convention on Contracts for the International Sale of Goods (CISG). The courts competent for the ${seat[1]}’s registered seat have jurisdiction, unless mandatory law provides otherwise.`,
      langEn,
    ],
  };
}

function annexesSr(ctx: ContractTemplateContext, start: number): string[] {
  const out: string[] = [];
  let n = start;
  if (ctx.slaIncluded) out.push(`Prilog ${n++}: Nivo usluge (SLA)`);
  if (ctx.dpaRequired) out.push(`Prilog ${n++}: Ugovor o obradi podataka o ličnosti (DPA, čl. 28 GDPR)`);
  return out;
}

function annexesEn(ctx: ContractTemplateContext, start: number): string[] {
  const out: string[] = [];
  let n = start;
  if (ctx.slaIncluded) out.push(`Annex ${n++}: Service level agreement (SLA)`);
  if (ctx.dpaRequired) out.push(`Annex ${n++}: Data processing agreement (DPA, Art. 28 GDPR)`);
  return out;
}

const ORDER_FORM: ContractTemplate = {
  kind: 'order_form',
  version: '2027-02-05-draft',
  lawyerApproved: false,
  sections: (ctx) => {
    const sr = annexesSr(ctx, 1);
    const en = annexesEn(ctx, 1);
    const recurring = ctx.billing !== 'one_time';
    const period = ctx.billing === 'yearly' ? ['godišnji', 'annual'] : ['mesečni', 'monthly'];
    return [
      {
        heading: L('Ugovorna dokumenta', 'Contract documents'),
        sr: [
          `Ova narudžbenica, Opšti uslovi poslovanja za pravna lica (B2B) verzija ${ctx.termsVersion} (${ctx.termsUrl}) i Politika povraćaja (${ctx.refundUrl}) zajedno čine ugovor između Prodavca i Kupca.${sr.length ? ` Sastavni deo ugovora su i: ${sr.join('; ')}.` : ''}`,
          'U slučaju neslaganja prednost ima ova narudžbenica, zatim prilozi, pa Opšti uslovi.',
        ],
        en: [
          `This order form, the B2B Terms of Service version ${ctx.termsVersion} (${ctx.termsUrl}) and the Refund Policy (${ctx.refundUrl}) together form the agreement between the Seller and the Buyer.${en.length ? ` The following also form part of it: ${en.join('; ')}.` : ''}`,
          'If they conflict, this order form prevails, then the annexes, then the Terms.',
        ],
      },
      {
        heading: L('Predmet i obim', 'Scope'),
        sr: [
          'Prodavac isporučuje usluge iz tabele stavki u obimu opisanom na stranici cenovnika i u predračunu na dan porudžbine. Sopstveni domen, posvećeni server, povezivanje sistema trećih lica i rad van navedenog obima nisu uključeni, osim ako su ovde posebno navedeni.',
        ],
        en: [
          'The Seller delivers the services in the item table, in the scope described on the pricing page and in the proforma invoice on the order date. Custom domains, dedicated servers, live third-party wiring and work outside that scope are not included unless listed here.',
        ],
      },
      {
        heading: L('Zaključenje ugovora i plaćanje', 'Formation and payment'),
        sr: [
          `Ugovor je zaključen i isporuka počinje kada iznos iz predračuna${ctx.proformaNumber ? ` ${ctx.proformaNumber}` : ''} bude uplaćen na račun Prodavca i povezan sa porudžbinom putem poziva na broj. Troškove svoje i posredničkih banaka snosi Kupac.`,
        ],
        en: [
          `The agreement is formed and delivery starts once the amount of proforma invoice${ctx.proformaNumber ? ` ${ctx.proformaNumber}` : ''} is credited to the Seller’s account and matched to the order by its payment reference. The Buyer bears its own and intermediary bank charges.`,
        ],
      },
      {
        heading: L('Trajanje i otkaz', 'Term and cancellation'),
        sr: [
          recurring
            ? `Pretplata se obnavlja na ${period[0]} period dok je Kupac pisanim putem ne otkaže pre početka narednog perioda. Jednokratne stavke završavaju se isporukom.`
            : 'Ugovor traje do isporuke i isteka roka od 14 dana za reklamaciju iz Politike povraćaja.',
        ],
        en: [
          recurring
            ? `The subscription renews for each ${period[1]} period until the Buyer cancels it in writing before the next period starts. One-time items end on delivery.`
            : 'The agreement runs until delivery and the end of the 14-day claim window in the Refund Policy.',
        ],
      },
      {
        heading: L('Odgovornost', 'Liability'),
        sr: [
          'Ukupna odgovornost Prodavca po ovoj narudžbenici ograničena je na iznos koji je Kupac platio za nju. Prodavac ne odgovara za posrednu štetu i izgubljenu dobit. Ograničenja ne važe za nameru i krajnju nepažnju.',
        ],
        en: [
          'The Seller’s aggregate liability under this order form is limited to the amount the Buyer paid for it. The Seller is not liable for indirect damage or lost profit. These limits do not apply to intent or gross negligence.',
        ],
      },
      governingLaw(ctx),
    ];
  },
};

const ENTERPRISE: ContractTemplate = {
  kind: 'enterprise_agreement',
  version: '2027-02-05-draft',
  lawyerApproved: false,
  sections: (ctx) => {
    const e = ctx.enterprise ?? {
      termMonths: 12,
      noticeDays: 60,
      responseHoursCritical: 4,
      availabilityPercent: '99,5',
      creditCapPercent: 25,
      liabilityCapMonths: 12,
      acceptanceDays: 10,
      paymentDays: 15,
    };
    const availEn = e.availabilityPercent.replace(',', '.');
    return [
      {
        heading: L('Ugovorna dokumenta', 'Contract documents'),
        sr: [
          `Ovaj ugovor o pružanju usluga sa specifikacijom iznad i prilozima čini celokupan ugovor između Pružaoca i Naručioca: ${['Prilog 1: Specifikacija obima i rokova (SOW)', ...annexesSr(ctx, 2)].join('; ')}. Opšti uslovi B2B verzija ${ctx.termsVersion} primenjuju se samo na pitanja koja ovde nisu uređena.`,
        ],
        en: [
          `This services agreement with the specification above and its annexes is the entire agreement between the Provider and the Customer: ${['Annex 1: Statement of work (SOW)', ...annexesEn(ctx, 2)].join('; ')}. The B2B Terms version ${ctx.termsVersion} apply only to matters not covered here.`,
        ],
      },
      {
        heading: L('Trajanje', 'Term'),
        sr: [`Ugovor traje ${e.termMonths} meseci od potpisa i obnavlja se za isti period, osim ako ga jedna strana otkaže pisanim putem najmanje ${e.noticeDays} dana pre isteka.`],
        en: [`The agreement runs for ${e.termMonths} months from signature and renews for the same period unless either party gives written notice at least ${e.noticeDays} days before it ends.`],
      },
      {
        heading: L('Plaćanje', 'Payment'),
        sr: [`Pružalac izdaje predračun za svaku fazu ili obračunski period; rok plaćanja je ${e.paymentDays} dana od izdavanja. Rad na fazi počinje po uplati. Faktura se izdaje po prijemu uplate.`],
        en: [`The Provider issues a proforma invoice for each milestone or billing period, payable within ${e.paymentDays} days of issue. Work on a milestone starts once it is paid. The invoice is issued on receipt of payment.`],
      },
      {
        heading: L('Prijem isporuke i izmene', 'Acceptance and changes'),
        sr: [
          `Isporuka se smatra prihvaćenom ako Naručilac u roku od ${e.acceptanceDays} radnih dana ne dostavi pisanu reklamaciju sa opisom nedostataka u odnosu na SOW.`,
          'Izmene obima ugovaraju se pisanim zahtevom za izmenu sa cenom i rokom, koji potpisuju obe strane.',
        ],
        en: [
          `A delivery is accepted unless the Customer sends a written claim describing defects against the SOW within ${e.acceptanceDays} business days.`,
          'Scope changes are agreed in a written change request with price and timeline, signed by both parties.',
        ],
      },
      {
        heading: L('Nivo usluge', 'Service levels'),
        sr: [`Vreme odziva za kritične incidente je ${e.responseHoursCritical} radna sata, a za ostale jedan radni dan. Ciljna mesečna dostupnost hostovanih usluga je ${e.availabilityPercent}%. Za svaki započeti 0,5% ispod cilja Naručilac dobija kredit od 5% mesečne naknade, najviše ${e.creditCapPercent}%; kredit je jedina naknada za nedostupnost.`],
        en: [`Response time is ${e.responseHoursCritical} business hours for critical incidents and one business day otherwise. Target monthly availability of hosted services is ${availEn}%. For each started 0.5% below target the Customer receives a credit of 5% of the monthly fee, up to ${e.creditCapPercent}%; credits are the sole remedy for unavailability.`],
      },
      {
        heading: L('Zaštita podataka i poverljivost', 'Data protection and confidentiality'),
        sr: [
          `Kada Pružalac obrađuje podatke o ličnosti za račun Naručioca, primenjuje se Ugovor o obradi podataka (čl. 28 GDPR i Zakon o zaštiti podataka o ličnosti RS). Spisak podobrađivača je na ${ctx.privacyUrl}.`,
          'Strane čuvaju poverljive informacije druge strane tokom trajanja ugovora i tri godine nakon prestanka.',
        ],
        en: [
          `Where the Provider processes personal data on the Customer’s behalf, the data processing agreement applies (Art. 28 GDPR and the Serbian Personal Data Protection Act). The sub-processor list is at ${ctx.privacyUrl}.`,
          'Each party keeps the other’s confidential information confidential during the agreement and for three years after it ends.',
        ],
      },
      {
        heading: L('Intelektualna svojina', 'Intellectual property'),
        sr: ['Po potpunoj uplati Naručilac stiče pravo korišćenja isporuka za svoje poslovanje. Pružalac zadržava prava na postojeće alate, šablone i znanje.'],
        en: ['Once paid in full, the Customer may use the deliverables for its business. The Provider keeps the rights in its pre-existing tools, templates and know-how.'],
      },
      {
        heading: L('Odgovornost', 'Liability'),
        sr: [`Ukupna odgovornost svake strane ograničena je na naknade plaćene u prethodnih ${e.liabilityCapMonths} meseci. Nijedna strana ne odgovara za posrednu štetu i izgubljenu dobit. Ograničenja ne važe za nameru, krajnju nepažnju i povredu poverljivosti.`],
        en: [`Each party’s aggregate liability is limited to the fees paid in the preceding ${e.liabilityCapMonths} months. Neither party is liable for indirect damage or lost profit. These limits do not apply to intent, gross negligence or breach of confidentiality.`],
      },
      governingLaw(ctx, ['Pružaoca', 'Provider']),
    ];
  },
};

const PARTNER: ContractTemplate = {
  kind: 'partner_agreement',
  version: '2027-02-05-draft',
  lawyerApproved: false,
  sections: (ctx) => {
    const p = ctx.partner ?? {
      commissionPercent: 25,
      laterRetainerPercent: 0,
      payoutDays: 14,
      noticeDays: 14,
      liabilityCapMonths: 3,
      whiteLabel: false,
    };
    return [
      {
        heading: L('Predmet', 'Subject'),
        sr: [
          p.whiteLabel
            ? 'Partner preprodaje pakete Pružaoca krajnjim klijentima pod svojim brendom (white-label). Pružalac isporučuje uslugu i ugovara je i naplaćuje direktno od krajnjeg klijenta, osim ako je pisanim aneksom ugovoreno da Partner fakturiše klijentu.'
            : 'Partner preporučuje i prodaje pakete Pružaoca krajnjim klijentima. Pružalac isporučuje uslugu i naplaćuje je direktno od krajnjeg klijenta.',
        ],
        en: [
          p.whiteLabel
            ? 'The Partner resells the Provider’s packages to end clients under its own brand (white label). The Provider delivers the service and contracts and invoices the end client directly, unless a written annex lets the Partner invoice the client.'
            : 'The Partner refers and sells the Provider’s packages to end clients. The Provider delivers the service and invoices the end client directly.',
        ],
      },
      {
        heading: L('Provizija i isplata', 'Commission and payout'),
        sr: [
          `Partneru pripada ${p.commissionPercent}% od naplaćenog i potvrđenog iznosa (bez PDV-a) za jednokratni paket i prvi mesec retainera iz istog posla; za kasnije retainere ${p.laterRetainerPercent}%.`,
          `Provizija se isplaćuje u roku od ${p.payoutDays} dana od potvrde uplate klijenta, na osnovu računa Partnera. Ako se klijentu izvrši povraćaj, provizija za taj iznos se umanjuje ili vraća.`,
        ],
        en: [
          `The Partner earns ${p.commissionPercent}% of the collected and confirmed amount (net of VAT) for the one-time package and the first retainer month of the same deal; ${p.laterRetainerPercent}% on later retainers.`,
          `Commission is paid within ${p.payoutDays} days of the client payment being confirmed, against the Partner’s invoice. If the client is refunded, the commission on that amount is reduced or repaid.`,
        ],
      },
      {
        heading: L('Obaveze strana', 'Obligations'),
        sr: [
          'Partner predstavlja ponudu istinito, bez garancija rezultata, broja leadova ili funkcija koje nisu uključene, i označava svaki lead dogovorenim partner kodom.',
          'Pružalac isporučuje pakete prema javnom opisu, obaveštava Partnera o statusu (lead, ponuda, uplata, potvrda) i isplaćuje proviziju.',
        ],
        en: [
          'The Partner presents the offer truthfully, without guarantees of results, lead volumes or features not included, and tags every lead with the agreed partner code.',
          'The Provider delivers packages as publicly described, keeps the Partner informed of status (lead, quote, payment, confirmation) and pays the commission.',
        ],
      },
      {
        heading: L('Brend i podaci', 'Brand and data'),
        sr: [
          'Pružalac daje Partneru neisključivu, neprenosivu licencu da koristi naziv i logo Pružaoca radi promocije paketa, dok ugovor traje.',
          'Svaka strana je samostalni rukovalac za podatke o ličnosti svojih kontakata. Ako Partner obrađuje podatke klijenata za račun Pružaoca, strane zaključuju ugovor o obradi podataka.',
        ],
        en: [
          'The Provider grants the Partner a non-exclusive, non-transferable licence to use the Provider’s name and logo to promote the packages while this agreement runs.',
          'Each party is an independent controller of its own contacts’ personal data. If the Partner processes client data on the Provider’s behalf, the parties sign a data processing agreement.',
        ],
      },
      {
        heading: L('Trajanje, odgovornost i poverljivost', 'Term, liability and confidentiality'),
        sr: [
          `Ugovor važi od potpisa na neodređeno vreme; svaka strana ga može raskinuti pisanim putem uz otkazni rok od ${p.noticeDays} dana. Stečene provizije ostaju dospele.`,
          `Ukupna odgovornost svake strane ograničena je na provizije isplaćene u prethodnih ${p.liabilityCapMonths} meseca, osim za nameru i krajnju nepažnju. Cenovnici, marže i podaci klijenata su poverljivi dve godine nakon raskida.`,
        ],
        en: [
          `The agreement runs from signature for an indefinite term; either party may terminate it in writing with ${p.noticeDays} days’ notice. Earned commissions remain due.`,
          `Each party’s aggregate liability is limited to the commission paid in the preceding ${p.liabilityCapMonths} months, except for intent and gross negligence. Price lists, margins and client data stay confidential for two years after termination.`,
        ],
      },
      governingLaw(ctx, ['Pružaoca', 'Provider']),
    ];
  },
};

export const CONTRACT_TEMPLATES: Readonly<Record<ContractDocumentKind, ContractTemplate>> = {
  order_form: ORDER_FORM,
  enterprise_agreement: ENTERPRISE,
  partner_agreement: PARTNER,
};

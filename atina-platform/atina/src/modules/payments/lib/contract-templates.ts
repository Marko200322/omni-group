import type { ContractDocumentKind, InvoiceDocumentSection } from './invoice-pdf-layout';

/**
 * Bilingual contract clauses (Serbian legal text left, English right). Wording is a working draft:
 * every template stays `lawyerApproved: false` until counsel signs off, and the PDF then carries
 * `CONTRACT_DRAFT_NOTE`. Bump `version` whenever the text changes; the version is stored per order.
 */
export type ContractTemplate = {
  kind: ContractDocumentKind | 'dpa';
  version: string;
  lawyerApproved: boolean;
  sections: (ctx: ContractTemplateContext) => InvoiceDocumentSection[];
};

export type PrevailingLanguage = 'sr' | 'en';

export type ContractTemplateContext = {
  termsVersion: string;
  termsUrl: string;
  refundUrl: string;
  privacyUrl: string;
  /** ISO 3166-1 alpha-2 of the counterparty; decides the prevailing language. */
  buyerCountry?: string;
  /** One-time packages only, or a recurring SaaS plan / retainer. */
  billing: 'one_time' | 'monthly' | 'yearly';
  proformaNumber?: string;
  enterprise?: EnterpriseTerms;
  partner?: PartnerTerms;
};

export type EnterpriseTerms = {
  termMonths: number;
  noticeDays: number;
  responseHoursCritical: number;
  availabilityPercent: string;
  creditCapPercent: number;
  liabilityCapMonths: number;
  acceptanceDays: number;
  paymentDays: number;
};

export type PartnerTerms = {
  commissionPercent: number;
  laterRetainerPercent: number;
  payoutDays: number;
  noticeDays: number;
  liabilityCapMonths: number;
  whiteLabel: boolean;
};

export const DEFAULT_ENTERPRISE_TERMS: EnterpriseTerms = {
  termMonths: 12,
  noticeDays: 60,
  responseHoursCritical: 4,
  availabilityPercent: '99,5',
  creditCapPercent: 25,
  liabilityCapMonths: 12,
  acceptanceDays: 10,
  paymentDays: 15,
};

export const DEFAULT_PARTNER_TERMS: PartnerTerms = {
  commissionPercent: 25,
  laterRetainerPercent: 0,
  payoutDays: 14,
  noticeDays: 14,
  liabilityCapMonths: 3,
  whiteLabel: false,
};

/** Orders whose total is above this amount get the enterprise services agreement instead of the order form. */
export const ENTERPRISE_AGREEMENT_THRESHOLD_EUR = 5000;

/** Contract for a checkout order; amounts in other currencies are compared at face value. */
export function contractKindForOrder(total: number): Extract<ContractDocumentKind, 'order_form' | 'enterprise_agreement'> {
  return total > ENTERPRISE_AGREEMENT_THRESHOLD_EUR ? 'enterprise_agreement' : 'order_form';
}

/** Serbian prevails for counterparties registered in Serbia, English for everyone else. */
export function prevailingLanguageFor(country: string | null | undefined): PrevailingLanguage {
  return (country ?? '').trim().toUpperCase() === 'RS' ? 'sr' : 'en';
}

export const CONTRACT_DRAFT_NOTE =
  'NACRT – tekst ugovora čeka pravnu proveru i nije za potpis. / DRAFT – contract wording pending legal review; not for signature.';

const L = (sr: string, en: string) => ({ sr, en });

function languageClause(ctx: ContractTemplateContext): [string, string] {
  const country = (ctx.buyerCountry ?? '').trim().toUpperCase();
  const applied = prevailingLanguageFor(country);
  const seat = country ? ` (sedište: ${country})` : '';
  const seatEn = country ? ` (registered in ${country})` : '';
  return [
    `Ugovor je sačinjen na srpskom i engleskom jeziku. Ako druga ugovorna strana ima sedište u Republici Srbiji, u slučaju razlike merodavan je tekst na srpskom jeziku, a ako ima sedište van Srbije, tekst na engleskom jeziku. Za ovaj ugovor${seat} merodavan je tekst na ${applied === 'sr' ? 'srpskom' : 'engleskom'} jeziku.`,
    `This agreement is made in Serbian and English. If the other party is registered in the Republic of Serbia, the Serbian text prevails in case of discrepancy; if it is registered outside Serbia, the English text prevails. For this agreement${seatEn} the ${applied === 'sr' ? 'Serbian' : 'English'} text prevails.`,
  ];
}

function governingLaw(ctx: ContractTemplateContext, seat: [string, string] = ['Prodavca', 'Seller']): InvoiceDocumentSection {
  const [langSr, langEn] = languageClause(ctx);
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

const DPA_ANNEX_SR = 'Prilog 1: Ugovor o obradi podataka o ličnosti (DPA, čl. 28 GDPR)';
const DPA_ANNEX_EN = 'Annex 1: Data processing agreement (DPA, Art. 28 GDPR)';

const ORDER_FORM: ContractTemplate = {
  kind: 'order_form',
  version: '2027-02-05-draft.2',
  lawyerApproved: false,
  sections: (ctx) => {
    const recurring = ctx.billing !== 'one_time';
    const period = ctx.billing === 'yearly' ? ['godišnji', 'annual'] : ['mesečni', 'monthly'];
    return [
      {
        heading: L('Ugovorna dokumenta', 'Contract documents'),
        sr: [
          `Ova narudžbenica, Opšti uslovi poslovanja za pravna lica (B2B) verzija ${ctx.termsVersion} (${ctx.termsUrl}), Politika povraćaja (${ctx.refundUrl}) i ${DPA_ANNEX_SR} zajedno čine ugovor između Prodavca i Kupca.`,
          'U slučaju neslaganja prednost ima ova narudžbenica, zatim prilog, pa Opšti uslovi; u pitanjima zaštite podataka prednost ima prilog.',
        ],
        en: [
          `This order form, the B2B Terms of Service version ${ctx.termsVersion} (${ctx.termsUrl}), the Refund Policy (${ctx.refundUrl}) and ${DPA_ANNEX_EN} together form the agreement between the Seller and the Buyer.`,
          'If they conflict, this order form prevails, then the annex, then the Terms; on data protection the annex prevails.',
        ],
      },
      {
        heading: L('Predmet i obim', 'Scope'),
        sr: [
          'Prodavac isporučuje usluge iz tabele stavki u obimu opisanom na stranici cenovnika i u predračunu na dan porudžbine. Sopstveni domen, posvećeni server, povezivanje sistema trećih lica i rad van navedenog obima nisu uključeni, osim ako su ovde posebno navedeni.',
          'Rokovi odziva iz opisa paketa podrške su ciljevi, a ne ugovoreni nivo usluge; ugovoreni nivo usluge (SLA) daje samo ugovor o uslugama.',
        ],
        en: [
          'The Seller delivers the services in the item table, in the scope described on the pricing page and in the proforma invoice on the order date. Custom domains, dedicated servers, live third-party wiring and work outside that scope are not included unless listed here.',
          'Response times in support package descriptions are targets, not a committed service level; a service level agreement (SLA) is only part of the services agreement.',
        ],
      },
      {
        heading: L('Zaključenje ugovora i plaćanje', 'Formation and payment'),
        sr: [
          `Kupac prihvata ovu narudžbenicu potpisom ili elektronskim prihvatanjem. Isporuka počinje kada iznos iz predračuna${ctx.proformaNumber ? ` ${ctx.proformaNumber}` : ''} bude uplaćen na račun Prodavca i povezan sa porudžbinom putem poziva na broj. Troškove svoje i posredničkih banaka snosi Kupac.`,
        ],
        en: [
          `The Buyer accepts this order form by signature or electronic acceptance. Delivery starts once the amount of proforma invoice${ctx.proformaNumber ? ` ${ctx.proformaNumber}` : ''} is credited to the Seller’s account and matched to the order by its payment reference. The Buyer bears its own and intermediary bank charges.`,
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
  version: '2027-02-05-draft.2',
  lawyerApproved: false,
  sections: (ctx) => {
    const e = ctx.enterprise ?? DEFAULT_ENTERPRISE_TERMS;
    const availEn = e.availabilityPercent.replace(',', '.');
    return [
      {
        heading: L('Ugovorna dokumenta', 'Contract documents'),
        sr: [
          `Ovaj ugovor o pružanju usluga, specifikacija usluga u tabeli iznad (obim i cena, SOW) i ${DPA_ANNEX_SR} čine celokupan ugovor između Pružaoca i Naručioca. Opšti uslovi B2B verzija ${ctx.termsVersion} (${ctx.termsUrl}) primenjuju se samo na pitanja koja ovde nisu uređena.`,
        ],
        en: [
          `This services agreement, the service specification in the table above (scope and price, SOW) and ${DPA_ANNEX_EN} are the entire agreement between the Provider and the Customer. The B2B Terms version ${ctx.termsVersion} (${ctx.termsUrl}) apply only to matters not covered here.`,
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
          `Isporuka se smatra prihvaćenom ako Naručilac u roku od ${e.acceptanceDays} radnih dana ne dostavi pisanu reklamaciju sa opisom nedostataka u odnosu na specifikaciju.`,
          'Izmene obima ugovaraju se pisanim zahtevom za izmenu sa cenom i rokom, koji potpisuju obe strane.',
        ],
        en: [
          `A delivery is accepted unless the Customer sends a written claim describing defects against the specification within ${e.acceptanceDays} business days.`,
          'Scope changes are agreed in a written change request with price and timeline, signed by both parties.',
        ],
      },
      {
        heading: L('Nivo usluge (SLA)', 'Service levels (SLA)'),
        sr: [`Vreme odziva za kritične incidente je ${e.responseHoursCritical} radna sata, a za ostale jedan radni dan. Ciljna mesečna dostupnost hostovanih usluga je ${e.availabilityPercent}%. Za svaki započeti 0,5% ispod cilja Naručilac dobija kredit od 5% mesečne naknade, najviše ${e.creditCapPercent}%; kredit je jedina naknada za nedostupnost.`],
        en: [`Response time is ${e.responseHoursCritical} business hours for critical incidents and one business day otherwise. Target monthly availability of hosted services is ${availEn}%. For each started 0.5% below target the Customer receives a credit of 5% of the monthly fee, up to ${e.creditCapPercent}%; credits are the sole remedy for unavailability.`],
      },
      {
        heading: L('Poverljivost i intelektualna svojina', 'Confidentiality and intellectual property'),
        sr: [
          'Strane čuvaju poverljive informacije druge strane tokom trajanja ugovora i tri godine nakon prestanka.',
          'Po potpunoj uplati Naručilac stiče pravo korišćenja isporuka za svoje poslovanje. Pružalac zadržava prava na postojeće alate, šablone i znanje.',
        ],
        en: [
          'Each party keeps the other’s confidential information confidential during the agreement and for three years after it ends.',
          'Once paid in full, the Customer may use the deliverables for its business. The Provider keeps the rights in its pre-existing tools, templates and know-how.',
        ],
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
  version: '2027-02-05-draft.2',
  lawyerApproved: false,
  sections: (ctx) => {
    const p = ctx.partner ?? DEFAULT_PARTNER_TERMS;
    return [
      {
        heading: L('Predmet', 'Subject'),
        sr: [
          p.whiteLabel
            ? `Partner preprodaje pakete Pružaoca krajnjim klijentima pod svojim brendom (white-label). Pružalac isporučuje uslugu i ugovara je i naplaćuje direktno od krajnjeg klijenta, osim ako je pisanim aneksom ugovoreno da Partner fakturiše klijentu. ${DPA_ANNEX_SR} je sastavni deo ovog ugovora.`
            : `Partner preporučuje i prodaje pakete Pružaoca krajnjim klijentima. Pružalac isporučuje uslugu i naplaćuje je direktno od krajnjeg klijenta. ${DPA_ANNEX_SR} je sastavni deo ovog ugovora.`,
        ],
        en: [
          p.whiteLabel
            ? `The Partner resells the Provider’s packages to end clients under its own brand (white label). The Provider delivers the service and contracts and invoices the end client directly, unless a written annex lets the Partner invoice the client. ${DPA_ANNEX_EN} forms part of this agreement.`
            : `The Partner refers and sells the Provider’s packages to end clients. The Provider delivers the service and invoices the end client directly. ${DPA_ANNEX_EN} forms part of this agreement.`,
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
          'Svaka strana je samostalni rukovalac za podatke o ličnosti svojih kontakata. Kada Pružalac obrađuje podatke za račun Partnera, primenjuje se Prilog 1.',
        ],
        en: [
          'The Provider grants the Partner a non-exclusive, non-transferable licence to use the Provider’s name and logo to promote the packages while this agreement runs.',
          'Each party is an independent controller of its own contacts’ personal data. Where the Provider processes personal data on the Partner’s behalf, Annex 1 applies.',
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

/** Standard data processing agreement (GDPR Art. 28(3)), appended as Annex 1 to every contract. */
export const DPA_TEMPLATE: ContractTemplate = {
  kind: 'dpa',
  version: '2027-02-05-draft.1',
  lawyerApproved: false,
  sections: (ctx) => [
    {
      heading: L('Predmet i uloge', 'Subject and roles'),
      sr: [
        'Ovaj prilog uređuje obradu podataka o ličnosti koju Omni (obrađivač) vrši za račun druge ugovorne strane (rukovalac) pri pružanju ugovorenih usluga, u skladu sa čl. 28 Opšte uredbe o zaštiti podataka (GDPR), UK GDPR i čl. 45 Zakona o zaštiti podataka o ličnosti Republike Srbije (ZZPL).',
        `Za podatke koje Omni obrađuje za sopstvene svrhe (nalog, naplata, komunikacija) Omni je rukovalac i primenjuje se Politika privatnosti (${ctx.privacyUrl}).`,
      ],
      en: [
        'This annex governs the personal data that Omni (processor) processes on behalf of the other party (controller) when providing the contracted services, in line with Art. 28 of the General Data Protection Regulation (GDPR), the UK GDPR and Art. 45 of the Serbian Personal Data Protection Act (ZZPL).',
        `For data Omni processes for its own purposes (account, billing, communication) Omni is the controller and the Privacy Policy applies (${ctx.privacyUrl}).`,
      ],
    },
    {
      heading: L('Priroda, svrha i trajanje', 'Nature, purpose and duration'),
      sr: ['Obrada obuhvata hostovanje, čuvanje, organizovanje i prenos podataka u meri potrebnoj za ugovorene usluge (platforma, CRM, podrška, automatizacije, sajtovi, generisanje leadova). Obrada traje dok traje ugovor i do brisanja podataka prema tački 9.'],
      en: ['Processing covers hosting, storage, organisation and transmission of data to the extent needed for the contracted services (platform, CRM, support, automations, websites, lead generation). It lasts for the term of the agreement and until deletion under clause 9.'],
    },
    {
      heading: L('Vrste podataka i lica', 'Data and data subjects'),
      sr: ['Kontakt podaci, sadržaj komunikacije, CRM zapisi i podaci o korišćenju, koji se odnose na zaposlene, klijente, potencijalne klijente i posetioce sajta rukovaoca. Posebne vrste podataka (čl. 9 GDPR) obrađuju se samo ako je to pisano ugovoreno.'],
      en: ['Contact data, communication content, CRM records and usage data relating to the controller’s employees, customers, leads and website visitors. Special categories of data (Art. 9 GDPR) are processed only if agreed in writing.'],
    },
    {
      heading: L('Uputstva i poverljivost', 'Instructions and confidentiality'),
      sr: ['Omni obrađuje podatke samo po dokumentovanim uputstvima rukovaoca, uključujući prenose, i obaveštava rukovaoca ako smatra da je uputstvo nezakonito. Lica koja imaju pristup podacima obavezana su na poverljivost.'],
      en: ['Omni processes the data only on the controller’s documented instructions, including transfers, and tells the controller if it considers an instruction unlawful. Persons with access to the data are bound by confidentiality.'],
    },
    {
      heading: L('Bezbednost', 'Security'),
      sr: ['Omni primenjuje tehničke i organizacione mere iz čl. 32 GDPR: šifrovanje u prenosu, kontrolu pristupa sa dvofaktorskom prijavom za administratore, najmanja potrebna ovlašćenja, evidenciju pristupa i redovne rezervne kopije.'],
      en: ['Omni applies technical and organisational measures under Art. 32 GDPR: encryption in transit, access control with two-factor login for administrators, least privilege, access logging and regular backups.'],
    },
    {
      heading: L('Podobrađivači', 'Sub-processors'),
      sr: [`Rukovalac daje opšte ovlašćenje za angažovanje podobrađivača navedenih na ${ctx.privacyUrl}. Omni obaveštava rukovaoca najmanje 30 dana pre dodavanja ili zamene podobrađivača; rukovalac može da uloži prigovor i raskine pogođenu uslugu. Omni podobrađivačima nameće iste obaveze i odgovara za njih.`],
      en: [`The controller gives general authorisation for the sub-processors listed at ${ctx.privacyUrl}. Omni notifies the controller at least 30 days before adding or replacing a sub-processor; the controller may object and terminate the affected service. Omni imposes the same obligations on sub-processors and remains liable for them.`],
    },
    {
      heading: L('Pomoć rukovaocu i povreda podataka', 'Assistance and personal data breaches'),
      sr: [
        'Omni pomaže rukovaocu u ostvarivanju prava lica na koja se podaci odnose i u obavezama iz čl. 32–36 GDPR (bezbednost, procena uticaja, prethodne konsultacije).',
        'Omni obaveštava rukovaoca o povredi podataka bez nepotrebnog odlaganja, a najkasnije 48 sati od saznanja, sa podacima koji su tada dostupni.',
      ],
      en: [
        'Omni assists the controller with data subject requests and with its obligations under Art. 32–36 GDPR (security, impact assessments, prior consultation).',
        'Omni notifies the controller of a personal data breach without undue delay and at the latest 48 hours after becoming aware of it, with the information then available.',
      ],
    },
    {
      heading: L('Prenos podataka', 'International transfers'),
      sr: ['Omni ima sedište u Republici Srbiji, za koju ne postoji odluka o adekvatnosti EU. Za rukovaoce na koje se primenjuje GDPR ili UK GDPR ovim se uključuju Standardne ugovorne klauzule EU (Odluka (EU) 2021/914), Modul 2 (rukovalac – obrađivač), i po potrebi UK Addendum, sa Omni kao uvoznikom podataka. Dalji prenosi podobrađivačima vrše se uz odgovarajuće zaštitne mere.'],
      en: ['Omni is established in the Republic of Serbia, which has no EU adequacy decision. For controllers subject to the GDPR or UK GDPR, the EU Standard Contractual Clauses (Decision (EU) 2021/914), Module 2 (controller to processor), and where needed the UK Addendum are incorporated by reference, with Omni as data importer. Onward transfers to sub-processors use appropriate safeguards.'],
    },
    {
      heading: L('Brisanje, povraćaj i revizija', 'Deletion, return and audits'),
      sr: [
        'Po prestanku ugovora Omni, po izboru rukovaoca, vraća ili briše podatke u roku od 30 dana, osim ako zakon nalaže čuvanje; rezervne kopije se prepisuju u roku od 90 dana.',
        'Omni stavlja na raspolaganje informacije potrebne za dokazivanje usklađenosti i omogućava reviziju jednom godišnje, uz najavu od 30 dana i o trošku rukovaoca.',
      ],
      en: [
        'When the agreement ends Omni returns or deletes the data within 30 days, as the controller chooses, unless law requires storage; backups are overwritten within 90 days.',
        'Omni makes available the information needed to demonstrate compliance and allows one audit per year on 30 days’ notice at the controller’s cost.',
      ],
    },
    {
      heading: L('Odgovornost i prednost', 'Liability and precedence'),
      sr: ['Odgovornost po ovom prilogu podleže ograničenjima iz glavnog ugovora, osim ako propisi zabranjuju ograničenje. U pitanjima zaštite podataka ovaj prilog ima prednost nad glavnim ugovorom; Standardne ugovorne klauzule imaju prednost nad oba.'],
      en: ['Liability under this annex is subject to the limits in the main agreement unless law forbids the limit. On data protection this annex prevails over the main agreement; the Standard Contractual Clauses prevail over both.'],
    },
  ],
};

export const CONTRACT_TEMPLATES: Readonly<Record<ContractDocumentKind, ContractTemplate>> = {
  order_form: ORDER_FORM,
  enterprise_agreement: ENTERPRISE,
  partner_agreement: PARTNER,
};

/** Exact template identity stored with each issued contract (main template plus the DPA annex). */
export function contractTemplateVersion(kind: ContractDocumentKind): string {
  return `${kind}@${CONTRACT_TEMPLATES[kind].version}+dpa@${DPA_TEMPLATE.version}`;
}

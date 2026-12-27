/**
 * Honest public copy for base + industry packages — problem, deliverable, exclusions.
 */
import type { DeliverableDefinition } from './base-deliverable-catalog';
import { getPackageDeliverySpec } from './package-delivery-spec';
import { isRegulatedHonestIndustry } from './industry-buyer-catalog';

export type BasePublicCopy = {
  problemSr: string;
  problemEn: string;
  deliverableSr: string;
  deliverableEn: string;
  notIncludedSr: string;
  notIncludedEn: string;
};

export const BASE_PUBLIC_COPY: Record<string, BasePublicCopy> = {
  'setup-quick': {
    problemEn: 'Onboarding and billing are scattered across inboxes and spreadsheets.',
    problemSr: 'Onboarding i billing su rasuti — nema jednog portala za klijente i tim.',
    deliverableEn: 'Client portal (billing, CRM view, tasks), welcome tasks, and setup PDF.',
    deliverableSr: 'Klijentski portal (billing, CRM pregled, taskovi), welcome taskovi i setup PDF.',
    notIncludedEn: 'Custom domain DNS, live automations, legal/compliance sign-off.',
    notIncludedSr: 'Custom domen, žive automatizacije, pravni/compliance potpis.',
  },
  audit: {
    problemEn: 'Stack risk and next steps are unclear before buying more software.',
    problemSr: 'Tehnički rizik i sledeći koraci nisu jasni pre novih alata.',
    deliverableEn: 'Kickoff, workspace, invoice, and technical audit PDF with a 90-day plan.',
    deliverableSr: 'Kickoff, workspace, faktura i tehnički audit PDF sa 90-dnevnim planom.',
    notIncludedEn: 'Penetration test, legal advice, regulatory certification, on-site visit.',
    notIncludedSr: 'Pentest, pravni savet, regulatorna sertifikacija, onsite poseta.',
  },
  'workflow-design': {
    problemEn: 'Processes live in people’s heads — handoffs break under volume.',
    problemSr: 'Procesi su u glavama — preuzimanja pucaju pod opterećenjem.',
    deliverableEn: 'Workflow/SOP PDF, roles, KPIs, and rollout plan with kickoff service.',
    deliverableSr: 'Workflow/SOP PDF, uloge, KPI i plan uvođenja uz kickoff uslugu.',
    notIncludedEn: 'Building live automations in your external tools.',
    notIncludedSr: 'Izgradnja živih automatizacija u vašim eksternim alatima.',
  },
  landing: {
    problemEn: 'Weak online presence — leads bounce before they contact you.',
    problemSr: 'Slabo online prisustvo — leadovi odlaze pre kontakta.',
    deliverableEn: 'Live landing at /sites/{slug} with niche copy and contact section.',
    deliverableSr: 'Live landing na /sites/{slug} sa nišnim copy-jem i kontakt sekcijom.',
    notIncludedEn: 'Custom domain, photo/video production, unlimited revision rounds.',
    notIncludedSr: 'Custom domen, foto/video produkcija, neograničene revizije.',
  },
  'setup-full': {
    problemEn: 'CRM and ops run on tabs instead of one seeded workspace.',
    problemSr: 'CRM i operativa idu preko tabova umesto jednog workspace-a.',
    deliverableEn: 'Full portal onboarding, DEMO CRM seed, migration CSV, training outline, 30d support window.',
    deliverableSr: 'Pun portal onboarding, DEMO CRM seed, migration CSV, training outline, 30d support.',
    notIncludedEn: 'Live external connector wiring, hands-on legacy migration, unlimited dev hours.',
    notIncludedSr: 'Živo povezivanje eksternih konektora, migracija iz legacy alata, neograničeni dev sati.',
  },
  integration: {
    problemEn: 'Your tools do not share data — engineers lack an integration map.',
    problemSr: 'Alati ne dele podatke — inženjerima nedostaje mapa integracije.',
    deliverableEn: 'Integration guide PDF + integration-config.json (documented, not pre-wired).',
    deliverableSr: 'Integration vodič PDF + integration-config.json (dokumentovano, nije pre-povezano).',
    notIncludedEn: 'OAuth apps on your behalf, live ERP/CRM wiring without your API keys.',
    notIncludedSr: 'OAuth registracije umesto vas, živo ERP/CRM povezivanje bez vaših API ključeva.',
  },
  'custom-scoped': {
    problemEn: 'You need a bounded custom scope — not an open-ended software project.',
    problemSr: 'Potreban je ograničen custom scope — ne neograničen softverski projekat.',
    deliverableEn:
      'Scoped Po meri pack: written scope cap, integration guide + config JSON, kickoff — max one bounded workflow or connector map.',
    deliverableSr:
      'Po meri paket: pisan cap obima, integration vodič + config JSON, kickoff — najviše jedan ograničen workflow ili mapa konektora.',
    notIncludedEn: 'Unlimited custom development, production go-live on your infra, legal/medical certification.',
    notIncludedSr: 'Neograničen custom razvoj, production go-live na vašoj infrastrukturi, pravna/medicinska sertifikacija.',
  },
  'sales-enablement': {
    problemEn: 'Sales messaging is inconsistent — demos and closes vary by rep.',
    problemSr: 'Prodajni messaging je nekonzistentan — demo i zatvaranje zavise od osobe.',
    deliverableEn: 'Sales scripts, FAQ, closing checklist PDF with kickoff.',
    deliverableSr: 'Prodajne skripte, FAQ, closing checklist PDF uz kickoff.',
    notIncludedEn: 'CRM license, live call coaching, MLS or regulated data integrations.',
    notIncludedSr: 'CRM licenca, live call coaching, MLS ili regulisane data integracije.',
  },
  'website-ecommerce': {
    problemEn: 'Products cannot be sold online with a credible shop flow.',
    problemSr: 'Proizvodi se ne mogu prodavati online sa verodostojnim shop tokom.',
    deliverableEn: 'Live shop with catalog, cart, bank-transfer orders — hosted on Omni.',
    deliverableSr: 'Live shop sa katalogom, korpom, bank-transfer porudžbinama — hostovano na Omni.',
    notIncludedEn: 'Stripe LIVE/Connect on your merchant account without your configuration.',
    notIncludedSr: 'Stripe LIVE/Connect na vašem merchant nalogu bez vaše konfiguracije.',
  },
};

const MAINTENANCE_FOLLOWON_EN =
  'After delivery, an optional Care plan can be added at checkout: Care Basic €250, Care Plus €450 or Care Pro €750 per month, the same in every country (monitoring, daily backups, updates, support and 2, 5 or 10 hours of changes a month — not unlimited build hours).';
const MAINTENANCE_FOLLOWON_SR =
  'Posle isporuke, na checkout-u možete dodati Care plan: Care Basic €250, Care Plus €450 ili Care Pro €750 mesečno, ista cena u svakoj zemlji (monitoring, dnevni backup, ažuriranja, podrška i 2, 5 ili 10 sati izmena mesečno — nije neograničen razvoj).';

const REGULATED_DISCLAIMER_EN =
  'Documents and portal setup only — not legal, medical, or financial advice; no compliance certification or pentest.';
const REGULATED_DISCLAIMER_SR =
  'Samo dokumenti i portal setup — nije pravni, medicinski ili finansijski savet; nema compliance sertifikacije ni pentesta.';

function fallbackCopy(base: DeliverableDefinition): BasePublicCopy {
  const spec = getPackageDeliverySpec(base.id);
  const excl = spec?.excludes?.slice(0, 3).join('; ') ?? 'Custom domain; unlimited revisions; live connectors without your keys.';
  return {
    problemEn: `Teams in this niche need ${base.name.toLowerCase()} without vapor promises.`,
    problemSr: `Timovima u niši treba ${base.nameSr.toLowerCase()} bez preuranjenih obećanja.`,
    deliverableEn: base.description,
    deliverableSr: base.description,
    notIncludedEn: excl,
    notIncludedSr: excl,
  };
}

export function getBasePublicCopy(baseId: string, base?: DeliverableDefinition): BasePublicCopy {
  return BASE_PUBLIC_COPY[baseId] ?? (base ? fallbackCopy(base) : fallbackCopy({ id: baseId, name: baseId, nameSr: baseId, description: baseId, billing: 'one_time', category: 'consulting', anchorEur: 0, resources: { aiTokensK: 0, scraperRuns: 0, infraHours: 0, supportHours: 0, storageGbMonth: 0, deployComplexity: 0 } }));
}

export function buildIndustryPackagePublicText(input: {
  base: DeliverableDefinition;
  industrySlug: string;
  label: string;
  labelSr: string;
  problemsSolved: string[];
}): { name: string; nameSr: string; description: string } {
  const copy = getBasePublicCopy(input.base.id, input.base);
  const primaryProblem = input.problemsSolved[0]?.replace(/^[^:]+:\s*/, '') ?? copy.problemEn;
  const regulated = isRegulatedHonestIndustry(input.industrySlug);
  const maintenance =
    input.base.billing === 'one_time' ? ` ${MAINTENANCE_FOLLOWON_EN}` : '';
  const disclaimer = regulated ? ` ${REGULATED_DISCLAIMER_EN}` : '';

  const name = `${input.label} — ${input.base.name}`;
  const nameSr = `${input.labelSr} — ${input.base.nameSr}`;

  const description = [
    `Problem: ${primaryProblem}`,
    `Deliverable: ${copy.deliverableEn}`,
    `Not included: ${copy.notIncludedEn}.`,
    disclaimer.trim(),
    maintenance.trim(),
  ]
    .filter(Boolean)
    .join(' ');

  return { name, nameSr, description };
}

export const MAINTENANCE_CATALOG_NOTE_SR = MAINTENANCE_FOLLOWON_SR;
export const MAINTENANCE_CATALOG_NOTE_EN = MAINTENANCE_FOLLOWON_EN;
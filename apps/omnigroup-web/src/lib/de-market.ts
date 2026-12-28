/**
 * German market pages (/de, /de/impressum, /de/datenschutz).
 * Gated by NEXT_PUBLIC_DE_MARKET_ENABLED (inlined at `next build`, set in .env.production).
 * Standalone on purpose (no imports) so scripts/test-de-market.mjs can load it directly.
 */

export function isDeMarketEnabled(): boolean {
  return process.env.NEXT_PUBLIC_DE_MARKET_ENABLED?.trim().toLowerCase() === 'true';
}

export type DeCategory = 'implementation' | 'consulting' | 'retainer' | 'growth' | 'vertical';

export const DE_CATEGORY_ORDER: readonly DeCategory[] = [
  'implementation',
  'consulting',
  'growth',
  'retainer',
  'vertical',
];

export const DE_CATEGORY_LABELS: Record<DeCategory, string> = {
  implementation: 'Einrichtung & Umsetzung',
  consulting: 'Beratung & Audits',
  retainer: 'Monatlicher Support',
  growth: 'Wachstum & Marketing',
  vertical: 'Branchenlösungen',
};

export type DePackageCopy = { title: string; description: string };

/**
 * German copy for the 25 base packages in deliverable-catalog.ts — same scope as the English descriptions,
 * including their limits. Prices are never stored here; they come from getPublicListPriceEur.
 */
export const DE_PACKAGE_COPY: Record<string, DePackageCopy> = {
  'setup-quick': {
    title: 'Schnelleinrichtung',
    description:
      'Kundenportal mit Benachrichtigungen, Abrechnung, CRM-Ansicht und Aufgaben, Onboarding-Aufgaben und Einrichtungs-PDF – automatisiert innerhalb von 24–48 Stunden. Externe Automationen sind nicht angebunden.',
  },
  'setup-full': {
    title: 'Komplettes Onboarding',
    description:
      'CRM mit gekennzeichneten Demo- bzw. Branchen-Vorlagenkontakten, aktiviertes Automationsmodul (externe Automationen nicht angebunden), Migrations-CSV, Schulungsübersicht und 30 Tage Support.',
  },
  'setup-custom': {
    title: 'Produktions-Runbook',
    description:
      'Von Ihrem Team ausführbares Runbook für den Produktivbetrieb (DNS, SSL, Backup und Monitoring als offene Punkte markiert), CRM-Grunddaten, Berechtigungen und Einrichtungs-PDF. Den Go-live führt Ihr IT-Team durch.',
  },
  audit: {
    title: 'Technisches Audit',
    description:
      'Workspace, Kickoff-Ticket, Rechnung, Angebotsunterlagen und ein KI-gestützter Audit-Bericht als PDF. Kein Penetrationstest.',
  },
  integration: {
    title: 'Individuelle Integration',
    description:
      'Kickoff und Workspace, dokumentierte Integrationskonfiguration (integration-config.json, nicht live geschaltet) und Leitfaden-PDF. Ihre Tools werden nicht vorab verbunden.',
  },
  'workflow-design': {
    title: 'Workflow-Design',
    description:
      'Kickoff-Ticket, Workspace und Rechnung sowie Workflow- und SOP-Dokumentation als PDF, begleitend zum Projekt.',
  },
  'support-priority': {
    title: 'Care-Plan',
    description:
      'Monatlicher Care-Plan (Care Plus, Preis in jedem Land gleich), monatlich kündbar: bis zu 5 Stunden Änderungen pro Monat, Uptime-Monitoring, tägliche Backups, Sicherheitsupdates, Support-Queue mit Antwortziel von 24 Stunden, vierteljährlicher SEO- und KI-Sichtbarkeits-Check, monatlicher Health-Check und vierteljährliches Review-Gespräch. Care Basic und Care Pro gibt es als Zusatz zu einmaligen Paketen. Antworten erfolgen durch unser Team.',
  },
  'support-dedicated': {
    title: 'Dedizierter Support',
    description:
      'Antwortziel von 8 Stunden, SLA-Paket, Kickoff-Ticket, Videomeeting-Modul und monatlicher Health-Check; Slack-Benachrichtigung, sofern eingerichtet.',
  },
  landing: {
    title: 'Landingpage mit Texten',
    description:
      'Live-Landingpage in Ihrem Branding unter /sites/{slug} mit branchenspezifischen Verkaufstexten (KI-gestützt erstellt).',
  },
  'website-business': {
    title: 'Unternehmenswebsite',
    description:
      'Mehrseitige Website in Ihrem Branding (mindestens 5 Seiten), live unter /sites/{slug}, mit Kickoff-Ticket, Lieferunterlagen sowie Abrechnung und Aufgaben im Portal.',
  },
  'website-ecommerce': {
    title: 'E-Commerce-Shop',
    description:
      'Live-Shop in Ihrem Branding unter /sites/{slug} mit Branchenkatalog (mindestens 4 Produkte), Warenkorb, Lagerbestand je Artikel, konfigurierbaren Steuern und Versandkosten sowie Bestellablauf per Banküberweisung. Kartenzahlungen im Live-Betrieb erfordern eine separate Einrichtung.',
  },
  'white-label-setup': {
    title: 'White-Label-Paket',
    description: 'White-Label-Markenunterlagen als PDF und eine Live-Partner-Landingpage in Ihrem Branding.',
  },
  'sales-enablement': {
    title: 'Sales Enablement',
    description:
      'Kickoff-Ticket, Workspace und Rechnung sowie Verkaufsskripte, FAQ und Abschluss-Checkliste als PDF.',
  },
  'vertical-package': {
    title: 'Branchenlösung',
    description:
      'Monatlich: Branchen-Briefing als PDF, CRM-Grunddaten, SLA- und Onboarding-Paket, Workspace-Projekt sowie CRM-, Automations- und Abrechnungsmodule für Ihre Branche.',
  },
  'lead-gen-retainer': {
    title: 'Outbound-Setup (einmalig)',
    description:
      'Einmalige Einrichtung ohne Monatsgebühr: CRM-Pipeline-Stufen, Sequenzvorlagen, Wochenplan und Kanal-Board. Werbekonten und Live-Recherche von Kontakten nur nach separater Anbindung – ohne diese werden keine Leads erzeugt.',
  },
  'ai-support-retainer': {
    title: 'KI-Support (monatlich)',
    description:
      'Einrichtungs-PDF, Wissensbasis für den KI-Assistenten, SLA- und Onboarding-Paket und Workspace-Projekt. Video-Avatare (HeyGen/D-ID) erst nach Hinterlegung Ihrer eigenen Zugangsschlüssel.',
  },
  'custom-software': {
    title: 'Software-Starterkit',
    description:
      'Herunterladbares Grundgerüst (Node-API und Single-Page-App, tar.gz) mit README, .env.example, Smoke-Tests und Übergabe-PDF. Kein fertiges Individualprodukt und keine unbegrenzten Entwicklungsstunden.',
  },
  'bundle-portal-presence': {
    title: 'Paket Portal + Präsenz',
    description:
      'Schnelles Kundenportal (Login, Abrechnung, CRM-Ansicht, Aufgaben, Einrichtungs-PDF) plus Live-Landingpage – günstiger als beide Leistungen einzeln.',
  },
  'bundle-sales-launch': {
    title: 'Paket Vertriebsstart',
    description: 'Live-Landingpage plus Sales Enablement (Begleitservice und PDF) – Vertrieb und Marketing gemeinsam starten.',
  },
  'bundle-ops-clarity': {
    title: 'Paket Prozessklarheit',
    description: 'Audit- und Workflow-Dokumentation als PDF mit Kickoff, Begleitservice und Rechnung.',
  },
  'seo-audit': {
    title: 'SEO- & KI-Sichtbarkeits-Audit',
    description:
      'Technischer SEO-Crawl, Core Web Vitals, Prüfung der KI-Suchbereitschaft (Zugriff von KI-Crawlern, llms.txt), Keyword-Lückenanalyse, Wettbewerbsvergleich und 90-Tage-Roadmap als PDF (einmalig). Nennungen in KI-Assistenten werden nicht gemessen. Änderungen in Ihrem CMS erst nach Freigabe des Zugangs.',
  },
  'email-marketing': {
    title: 'E-Mail- & SMS-Flows (Einrichtung)',
    description:
      'Einmalige Einrichtung ohne Monatsgebühr: Kampagnenstrategie, 4 E-Mail-Sequenzen, 2 SMS-Vorlagen, Zielgruppensegmentierung und Compliance-Checkliste. Für den Versand muss ein Versanddienst eingerichtet werden.',
  },
  'reputation-management': {
    title: 'Bewertungen & Reputation (Einrichtung)',
    description:
      'Einmalige Einrichtung ohne Monatsgebühr: Konzept für Bewertungsanfragen, Antwortvorlagen, Prüfung Ihres Google-Unternehmensprofils und Monitoring-Plan. Automatisierte Bewertungsanfragen sind nicht enthalten und erfordern die Anbindung der jeweiligen Plattform.',
  },
  'custom-scoped': {
    title: 'Individuell / nach Maß (begrenzter Umfang)',
    description:
      'Fest definierter Po-meri-Umfang mit schriftlichem Leistungsdeckel (max. ein Workflow oder eine Connector-Karte), Kickoff, Integrationsleitfaden und Konfigurationsdatei – kein unbegrenzter Softwareentwicklungsvertrag.',
  },
  'local-growth': {
    title: 'Local Growth (monatlich)',
    description:
      'Monatliches Paket für lokale Sichtbarkeit: gemessener Stand Ihres Google-Unternehmensprofils, Google-Maps-Positionen für bis zu 3 lokale Suchbegriffe, Prüfung der lokalen Signale Ihrer Website, 4 fertige Beiträge für Ihr Profil und Antwortentwürfe für neue Bewertungen. Im ersten Monat zusätzlich ein Optimierungsblatt für das Profil und ein Set für Bewertungsanfragen. Beiträge veröffentlichen und Bewertungen anfragen Sie selbst; wir melden uns nicht in Ihrem Google-Profil an und garantieren keine Platzierungen.',
  },
  'local-growth-plus': {
    title: 'Local Growth Plus (monatlich)',
    description:
      'Alles aus Local Growth für umkämpfte lokale Märkte: Google-Maps-Positionen für bis zu 5 Suchbegriffe, 8 Profilbeiträge pro Monat, Vergleich mit den 3 stärksten Wettbewerbern für Ihren wichtigsten Suchbegriff und 2 Entwürfe für lokale Leistungsseiten pro Monat, Antwortziel 24 Stunden. Keine Platzierungsgarantie.',
  },
  'custom-combo': {
    title: 'Individuelles Paket (Kombination)',
    description:
      'Wählen Sie 2–5 einmalige Leistungen für Ihre Branche; die Kasse berechnet die Summe der Listenpreise der jeweiligen Branchen-SKUs – ohne erfundenen Bundle-Rabatt.',
  },
  'content-pack': {
    title: 'Monatliches Content-Paket',
    description:
      'Jeden bezahlten Monat: 4 Blogartikel (ab 500 Wörtern), 8 Social-Media-Beiträge, 4 Beiträge für Ihr Google-Unternehmensprofil und ein Redaktionsplan für 4 Wochen – Entwürfe auf Englisch, die Sie prüfen und selbst veröffentlichen. Monatlich kündbar.',
  },
  'website-subscription': {
    title: 'Website im Abo (mit eigener Domain)',
    description:
      'Monatlicher Plan ohne Einrichtungsgebühr: Unternehmenswebsite mit 5+ Seiten unter Ihrer Marke, Hosting mit HTTPS, Ihre eigene Domain angebunden (wir prüfen die DNS-Einträge und stellen das Zertifikat aus; noch keine Domain? Wir registrieren eine auf Ihr Unternehmen, Jahresgebühr inklusive, solange der Plan läuft) und kleine Änderungen bis 1 Stunde pro Monat mit 24-Stunden-Reaktionsziel. Monatlich kündbar.',
  },
  'accessibility-audit': {
    title: 'Barrierefreiheits-Audit (WCAG 2.2 AA)',
    description:
      'Automatische Prüfung von bis zu 20 Seiten Ihrer Website nach WCAG 2.2 AA plus Browsertest mit Lighthouse/axe (inkl. Farbkontrast) auf wichtigen Seiten, priorisierte Mängelliste, Checkliste für manuelle Tests und Entwurf einer Erklärung zur Barrierefreiheit für BFSG und European Accessibility Act (einmalig). Keine manuelle Expertenprüfung, keine Rechtsberatung, kein Zertifikat; Korrekturen an der Website sind nicht enthalten.',
  },
};

export function deBillingLabel(billing: string): string {
  if (billing === 'monthly') return 'pro Monat';
  if (billing === 'yearly') return 'pro Jahr';
  return 'einmalig';
}

export function deSaleStatusLabel(saleStatus: string): string {
  if (saleStatus === 'READY_TO_BUY') return 'Sofort buchbar';
  if (saleStatus === 'REQUEST_QUOTE') return 'Auf Anfrage';
  return 'Demnächst verfügbar';
}

export function formatEurDe(amount: number): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export type DeImpressumFields = {
  legalName: string;
  address: string;
  taxId: string;
  registrationNumber: string;
  representative: string;
  supportEmail: string;
};

/** § 5 DDG minimum the env must provide before NEXT_PUBLIC_DE_MARKET_ENABLED is switched on. */
export function deImpressumMissing(fields: DeImpressumFields): string[] {
  const missing: string[] = [];
  if (!fields.legalName) missing.push('NEXT_PUBLIC_COMPANY_LEGAL_NAME');
  if (!fields.address) missing.push('NEXT_PUBLIC_COMPANY_ADDRESS');
  if (!fields.representative) missing.push('NEXT_PUBLIC_COMPANY_REPRESENTATIVE');
  if (!fields.registrationNumber) missing.push('NEXT_PUBLIC_COMPANY_REGISTRATION_NUMBER');
  if (!fields.taxId) missing.push('NEXT_PUBLIC_COMPANY_TAX_ID');
  if (!fields.supportEmail) missing.push('NEXT_PUBLIC_SUPPORT_EMAIL');
  return missing;
}

export const DE_ROUTES = {
  landing: '/de',
  impressum: '/de/impressum',
  datenschutz: '/de/datenschutz',
} as const;

/** True for the German market pages only (`/de` and `/de/...`). */
export function isGermanMarketPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === DE_ROUTES.landing || pathname.startsWith(`${DE_ROUTES.landing}/`);
}

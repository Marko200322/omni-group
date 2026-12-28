import type { DataProcessor } from './data-processors';

/**
 * German wording for the processor inventory in data-processors.ts (same rows, same conditions).
 * Keyed by DataProcessor.id; scripts/test-de-market.mjs fails if a processor is missing here.
 */
export const DATA_PROCESSORS_DE: Record<DataProcessor['id'], { name: string; purpose: string; data: string; when: string }> = {
  'vps-hosting': {
    name: 'Hosting / Server',
    purpose: 'Betrieb der Website, des Kundenportals und der Anwendungsprotokolle',
    data: 'Technische Protokolle, Sitzungs-Cookies, Konto- und Bestelldaten auf demselben System',
    when: 'Immer, solange die Website online ist',
  },
  postgres: {
    name: 'Anwendungsdatenbank',
    purpose: 'Konten, Organisationen, Bestellungen, Projekte, CRM-Kontakte',
    data: 'Name, E-Mail, Unternehmen, Bestellübersichten, Metadaten zu Projektdateien',
    when: 'Nach Registrierung, Bestellung oder einer Kontaktanfrage, die im CRM erfasst wird',
  },
  stripe: {
    name: 'Stripe',
    purpose: 'Kartenzahlung, Zahlungsbestätigung und Abrechnung von Abonnements',
    data: 'E-Mail, Name, Zahlungsreferenzen, Stripe-Kunden- und Sitzungs-IDs',
    when: 'Wenn Sie eine Kartenzahlung starten',
  },
  resend: {
    name: 'Resend',
    purpose: 'Transaktions-E-Mails und Weiterleitung von Kontaktanfragen',
    data: 'Name, E-Mail, Nachricht, Bestell- oder Kontaktmetadaten',
    when: 'Wenn der E-Mail-Versand konfiguriert ist',
  },
  slack: {
    name: 'Slack (Incoming Webhook)',
    purpose: 'Interne Benachrichtigung über neue Kontaktanfragen',
    data: 'Felder des Kontaktformulars',
    when: 'Wenn ein Slack-Webhook konfiguriert ist',
  },
  telegram: {
    name: 'Telegram (Bot-Benachrichtigung)',
    purpose: 'Interne Benachrichtigung über neue Kontaktanfragen',
    data: 'Felder des Kontaktformulars',
    when: 'Wenn Telegram-Zugangsdaten konfiguriert sind',
  },
  openrouter: {
    name: 'Konfigurierter KI-Anbieter (OpenRouter o. ä.)',
    purpose: 'Entwürfe des Assistenten im Kundenportal für angemeldete Nutzer',
    data: 'Eingaben, die angemeldete Nutzer an den Assistenten senden',
    when: 'Wenn ein angemeldeter Nutzer den Assistenten verwendet und ein Anbieter-Schlüssel hinterlegt ist',
  },
  'video-providers': {
    name: 'HeyGen / D-ID (optional)',
    purpose: 'Video-Avatare für den KI-Support-Retainer',
    data: 'Skripttext und Render-Metadaten',
    when: 'Nur wenn diese Anbieter-Schlüssel hinterlegt sind und der Retainer aktiv ist',
  },
  'marketing-pixels': {
    name: 'Google Tag Manager / Google Ads / Meta Pixel',
    purpose: 'Messung von Marketing-Kampagnen und Conversions',
    data: 'Seitenaufrufe, UTM-Parameter, Ereignisse wie begin_checkout / generate_lead',
    when: 'Nur wenn die jeweiligen IDs gesetzt sind und Sie Analyse-Cookies zugestimmt haben',
  },
};

/** German wording for DATA_CATEGORIES (same seven categories, same order). */
export const DATA_CATEGORIES_DE: readonly string[] = [
  'Felder des Kontaktformulars (Name, E-Mail, Unternehmen, Branche, Budget, Zeitrahmen, Nachricht, Einwilligung)',
  'Registrierung (Name, E-Mail, Passwort-Hash, Zugehörigkeit zu einer Organisation)',
  'Abrechnungsdaten (Produkt-ID, Preis zum Bestellzeitpunkt, Währung, Zahlungsstatus; bei Rechnungen ggf. Firmenname, USt-IdNr. und Rechnungsanschrift)',
  'Inhalte, die angemeldete Nutzer im Portal anlegen (Bestellungen, Projekte, Dokument-Metadaten, Support-Anfragen)',
  'Technische Protokolle (aufgerufener Pfad, Status, IP-Adresse zur Begrenzung von Anfragen, User-Agent)',
  'Cookie- und Sitzungskennungen (og_session, og_csrf, Cookie-Einstellung)',
  'Optionale Analyse- und Werbe-Pixel, wenn öffentliche IDs konfiguriert sind und Sie zugestimmt haben',
];

/**
 * Map a job posting to 2–3 packages from the live 23-package catalog for outreach copy.
 * Copy never quotes prices (they are dynamic per industry/phase) — it links to the pricing page.
 */

import { getBaseDeliverable } from '../../billing/lib/base-deliverable-catalog';

/** German titles — must match DE_PACKAGE_COPY in apps/omnigroup-web/src/lib/de-market.ts (the /de page). */
const PACKAGE_LABELS_DE: Record<string, string> = {
  'setup-quick': 'Schnelleinrichtung',
  'setup-full': 'Komplettes Onboarding',
  'setup-custom': 'Produktions-Runbook',
  audit: 'Technisches Audit',
  integration: 'Individuelle Integration',
  'workflow-design': 'Workflow-Design',
  'support-priority': 'Care-Plan',
  'support-dedicated': 'Dedizierter Support',
  landing: 'Landingpage mit Texten',
  'website-business': 'Unternehmenswebsite',
  'website-ecommerce': 'E-Commerce-Shop',
  'white-label-setup': 'White-Label-Paket',
  'sales-enablement': 'Sales Enablement',
  'vertical-package': 'Branchenlösung',
  'lead-gen-retainer': 'Outbound-Setup (einmalig)',
  'ai-support-retainer': 'KI-Support (monatlich)',
  'custom-software': 'Software-Starterkit',
  'bundle-portal-presence': 'Paket Portal + Präsenz',
  'bundle-sales-launch': 'Paket Vertriebsstart',
  'bundle-ops-clarity': 'Paket Prozessklarheit',
  'seo-audit': 'SEO- & KI-Sichtbarkeits-Audit',
  'email-marketing': 'E-Mail- & SMS-Flows (Einrichtung)',
  'reputation-management': 'Bewertungen & Reputation (Einrichtung)',
  'website-subscription': 'Website im Abo (mit eigener Domain)',
  'accessibility-audit': 'Barrierefreiheits-Audit (WCAG 2.2 AA)',
};

const RULES: Array<{ re: RegExp; packages: string[] }> = [
  {
    re: /(datenerfass|sachbearbeit|buchhalt|rechnung|lieferschein|sap|erp|backoffice|back office|data entry|bookkeep|invoice|admin(istrat)?|verwaltung|disponent)/i,
    packages: ['workflow-design', 'integration', 'bundle-ops-clarity'],
  },
  {
    re: /(kundenservice|kundenbetreuung|customer service|customer support|support|helpdesk|service desk|call ?center)/i,
    packages: ['ai-support-retainer', 'support-priority', 'workflow-design'],
  },
  {
    re: /(seo|social media|content|online.?marketing|performance marketing|marketing)/i,
    packages: ['seo-audit', 'landing', 'email-marketing'],
  },
  {
    re: /(vertrieb|akquise|sales|business development|account (executive|manager)|außendienst|innendienst)/i,
    packages: ['sales-enablement', 'bundle-sales-launch', 'lead-gen-retainer'],
  },
  {
    re: /(webdesign|web designer|website|homepage|e-?commerce|online.?shop|shopify|woocommerce)/i,
    packages: ['website-business', 'website-ecommerce', 'landing'],
  },
  {
    re: /(entwickler|developer|software|programmier|devops|it-?administr|fullstack|backend|frontend)/i,
    packages: ['custom-software', 'integration', 'audit'],
  },
];

const DEFAULT_PACKAGES = ['workflow-design', 'audit', 'integration'];

export type PitchPackage = { id: string; name: string };

export function selectPitchPackages(
  ctx: { roleTitle?: string | null; jobPostingText?: string | null },
  locale: string,
): PitchPackage[] {
  const haystack = `${ctx.roleTitle ?? ''}\n${ctx.jobPostingText ?? ''}`;
  const ids = RULES.find((r) => r.re.test(ctx.roleTitle ?? ''))?.packages ??
    RULES.find((r) => r.re.test(haystack))?.packages ??
    DEFAULT_PACKAGES;
  const de = locale.toLowerCase().startsWith('de');
  return ids
    .map((id) => getBaseDeliverable(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d))
    .map((d) => ({ id: d.id, name: de ? PACKAGE_LABELS_DE[d.id] ?? d.name : d.name }));
}

/** Claims we cannot substantiate (UWG §5 / misleading advertising) or that imply replacing staff. */
const FORBIDDEN_CLAIMS: RegExp[] = [
  /24\s*\/\s*7/i,
  /rund um die uhr/i,
  /fehlerfrei/i,
  /ohne fehler/i,
  /error[- ]?free/i,
  /without (any )?errors?/i,
  /garantier/i,
  /guarantee/i,
  /\b100\s*%/i,
  /ersetzt (ihre|die|eine) (stelle|mitarbeiter|einstellung)/i,
  /replace[sd]? (the|your|a) (hire|employee|position|staff)/i,
];

export function findForbiddenClaims(text: string): string[] {
  return FORBIDDEN_CLAIMS.filter((re) => re.test(text)).map((re) => re.source);
}

export function pricingPageUrl(siteUrl: string): string {
  return `${siteUrl.replace(/\/$/, '')}/pricing`;
}

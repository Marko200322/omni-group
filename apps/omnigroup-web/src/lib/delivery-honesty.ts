/**
 * Honest delivery contract for public marketing.
 * Do not claim AUTOMATED unless the factory ships the listed artifacts
 * without a human finishing the commercial scope.
 * External Stripe LIVE / ads API / firma / provider keys = CONFIGURATION REQUIRED,
 * not an incomplete-product HYBRID label.
 */
export type AutomationLevel = 'AUTOMATED' | 'SEMI_AUTOMATED' | 'HUMAN_DELIVERY';

export type DeliveryHonesty = {
  deliverableId: string;
  automationLevel: AutomationLevel;
  humanIntervention: string;
  nameMatchesScope: boolean;
  publicNameNote: string;
  label: string;
  /** Shown on the card before Buy now when a dependency changes what ships. */
  prePurchaseWarning?: string;
};

const ROWS: DeliveryHonesty[] = [
  {
    deliverableId: 'setup-quick',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for PRODUCT/OPS portal entitlements (notifications + billing + CRM view + tasks), welcome onboarding tasks, and setup PDF. Automations stay NOT CONNECTED.',
    nameMatchesScope: true,
    publicNameNote: 'CRM DEMO seed and live connectors are Full onboarding / Integration — not Quick setup.',
    label: 'COMPLETE · PRODUCT/OPS portal entitlements',
  },
  {
    deliverableId: 'setup-full',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the COMPLETE onboarding pack (labeled DEMO CRM samples, entitlements, migration CSV, training outline). External automations stay NOT CONNECTED. Hands-on migration/training calls remain out of scope.',
    nameMatchesScope: true,
    publicNameNote: 'CRM samples are labeled DEMO/industry templates — not live customer data.',
    label: 'COMPLETE onboarding pack · external automations NOT CONNECTED',
  },
  {
    deliverableId: 'setup-custom',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the COMPLETE deploy runbook pack (JSON checklist, CRM seed, entitlements, enterprise PDF). DNS/SSL/backup/monitoring stay PENDING for client ops — not remote go-live.',
    nameMatchesScope: true,
    publicNameNote: 'Pack is executable documentation; client ops perform go-live.',
    label: 'COMPLETE runbook pack · DNS/SSL PENDING on client',
  },
  {
    deliverableId: 'audit',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the listed engagement: workspace project, kickoff ticket, Billing invoice, commercial pack + audit PDF. PDF alone cannot PASS.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — docs accompany the engagement; not PDF-only theater.',
    label: 'SERVICE + DOCS · audit engagement',
  },
  {
    deliverableId: 'integration',
    automationLevel: 'SEMI_AUTOMATED',
    humanIntervention:
      'Kickoff + workspace + config map + guide PDF ship. Live third-party wiring is CONFIGURATION REQUIRED (external credentials).',
    nameMatchesScope: true,
    publicNameNote:
      'SERVICE + DOCS + config. Name is “Custom integration”; tools are not pre-connected.',
    label: 'SERVICE + DOCS + config · not live connected',
  },
  {
    deliverableId: 'workflow-design',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the listed engagement: workspace, kickoff ticket, invoice, commercial pack + SOP/workflow PDF.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — docs accompany the engagement; not PDF-only theater.',
    label: 'SERVICE + DOCS · workflow engagement',
  },
  {
    deliverableId: 'support-priority',
    automationLevel: 'HUMAN_DELIVERY',
    humanIntervention: 'A person answers inside the stated response window.',
    nameMatchesScope: true,
    publicNameNote: '',
    label: 'Human support retainer',
    prePurchaseWarning:
      '24-hour response target for a person — not an automated SLA clock, business-hours timer, or breach dashboard.',
  },
  {
    deliverableId: 'support-dedicated',
    automationLevel: 'HUMAN_DELIVERY',
    humanIntervention: 'A person runs the monthly health-check and the faster response-target queue.',
    nameMatchesScope: true,
    publicNameNote: '',
    label: 'Human support retainer',
    prePurchaseWarning:
      '8-hour response target for a person — not an automated SLA clock, business-hours timer, or breach dashboard.',
  },
  {
    deliverableId: 'landing',
    automationLevel: 'AUTOMATED',
    humanIntervention: 'None for the listed live landing and niche copy pack.',
    nameMatchesScope: true,
    publicNameNote: '',
    label: 'Automated after payment',
  },
  {
    deliverableId: 'website-business',
    automationLevel: 'AUTOMATED',
    humanIntervention: 'None for the listed multi-page hosted site. Custom domain is out of scope.',
    nameMatchesScope: true,
    publicNameNote: 'Hosted on omnigrouptech.com — not a custom-domain production site.',
    label: 'Hosted site automated · domain out of scope',
  },
  {
    deliverableId: 'website-ecommerce',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the listed storefront (catalog, cart, inventory, tax/shipping settings, bank-transfer orders). Stripe LIVE / Connect is EXTERNAL CONFIGURATION REQUIRED.',
    nameMatchesScope: true,
    publicNameNote:
      'Complete sellable storefront. Stripe LIVE / Connect is external configuration — not an incomplete HYBRID shop.',
    label: 'Storefront automated · Stripe LIVE/Connect EXTERNAL CONFIGURATION REQUIRED',
    prePurchaseWarning:
      'Storefront ships complete (catalog, cart, inventory, tax/shipping, bank-transfer orders). Stripe LIVE / Connect merchant wiring is EXTERNAL CONFIGURATION REQUIRED and is not claimed as included.',
  },
  {
    deliverableId: 'white-label-setup',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for brand PDF and hosted partner landing. Partner legal agreements are CONFIGURATION REQUIRED (external counsel).',
    nameMatchesScope: true,
    publicNameNote: '',
    label: 'Packaging automated · legal CONFIGURATION REQUIRED',
  },
  {
    deliverableId: 'sales-enablement',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the listed engagement: kickoff ticket, workspace, invoice, commercial pack + sales PDF.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — docs accompany the engagement; not PDF-only theater.',
    label: 'SERVICE + DOCS · sales enablement',
  },
  {
    deliverableId: 'vertical-package',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for CRM/automation seed and vertical brief. Live ads APIs are CONFIGURATION REQUIRED for CONNECTED channels.',
    nameMatchesScope: true,
    publicNameNote: '',
    label: 'Ops pack automated · ads APIs CONFIGURATION REQUIRED',
  },
  {
    deliverableId: 'lead-gen-retainer',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the setup kit (PDF, CRM, sequences, weekly plan, channel status). LinkedIn, Google Ads and Apollo are CONFIGURATION REQUIRED and stay not connected until you add your own accounts; until then the report shows zero leads, never invented contacts.',
    nameMatchesScope: true,
    publicNameNote: 'Does not guarantee qualified meetings.',
    label: 'Setup kit complete · ads/Apollo CONFIGURATION REQUIRED',
    prePurchaseWarning:
      'The setup kit is complete on delivery. LinkedIn, Google Ads and Apollo stay not connected until you connect your own accounts (CONFIGURATION REQUIRED); until then the report shows zero leads. No guaranteed meetings.',
  },
  {
    deliverableId: 'ai-support-retainer',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the support pack (inbox, knowledge base, FAQ, ticket queue). The HeyGen/D-ID video avatar is CONFIGURATION REQUIRED and stays off until you connect your own account.',
    nameMatchesScope: true,
    publicNameNote: '',
    label: 'Support pack complete · video avatar CONFIGURATION REQUIRED',
    prePurchaseWarning:
      'The full support pack is delivered at the same price without a video avatar. The avatar stays off until you connect your own HeyGen or D-ID account (CONFIGURATION REQUIRED).',
  },
  {
    deliverableId: 'custom-software',
    automationLevel: 'SEMI_AUTOMATED',
    humanIntervention: 'Factory ships a starter API + SPA scaffold. Production features still need a person.',
    nameMatchesScope: true,
    publicNameNote: 'Name is starter kit, not a finished custom product.',
    label: 'Starter kit automated · not a finished product',
  },
  {
    deliverableId: 'bundle-portal-presence',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for PRODUCT/OPS portal entitlements (incl. CRM view + welcome tasks) plus live niche landing.',
    nameMatchesScope: true,
    publicNameNote: '',
    label: 'COMPLETE · PRODUCT/OPS portal + live landing',
  },
  {
    deliverableId: 'bundle-sales-launch',
    automationLevel: 'AUTOMATED',
    humanIntervention: 'None for hosted landing plus sales enablement engagement (kickoff + PDF). Live sales calls are out of scope.',
    nameMatchesScope: true,
    publicNameNote: 'Landing is PRODUCT; sales half is SERVICE + DOCS.',
    label: 'PRODUCT landing + SERVICE/DOCS sales pack',
  },
  {
    deliverableId: 'bundle-ops-clarity',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for dual consulting engagement: service companion + invoice + audit/workflow PDFs. PDF alone cannot PASS.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — dual consulting pack with kickoff/companion, not PDF theater.',
    label: 'SERVICE + DOCS · ops clarity dual pack',
  },
  {
    deliverableId: 'seo-audit',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for SEO audit PDF + service companion. Monthly on-page improvements require CMS access — CONFIGURATION REQUIRED.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — technical SEO crawl, keyword gaps, 90-day roadmap.',
    label: 'SERVICE + DOCS · SEO audit engagement',
    prePurchaseWarning:
      'Monthly SEO improvements require CMS access — CONFIGURATION REQUIRED. Audit report is automated.',
  },
  {
    deliverableId: 'email-marketing',
    automationLevel: 'SEMI_AUTOMATED',
    humanIntervention:
      'Campaign strategy and sequence templates are automated. Sending infrastructure (Resend/Twilio) requires manual API key configuration — CONFIGURATION REQUIRED.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — campaign blueprints + sequence templates, not live sends.',
    label: 'SERVICE + DOCS · email/SMS campaign strategy',
    prePurchaseWarning:
      'Email/SMS sending requires Resend or Twilio API keys — CONFIGURATION REQUIRED. Strategy + templates delivered automatically.',
  },
  {
    deliverableId: 'reputation-management',
    automationLevel: 'SEMI_AUTOMATED',
    humanIntervention:
      'Review funnel design and response templates are automated. Automated review requests require Google Business / Yelp API keys — CONFIGURATION REQUIRED.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — review funnel + response templates, not live review requests.',
    label: 'SERVICE + DOCS · reviews & reputation setup',
    prePurchaseWarning:
      'Automated review requests require Google Business / Yelp API keys — CONFIGURATION REQUIRED. Templates + monitoring plan delivered automatically.',
  },
  {
    deliverableId: 'content-pack',
    automationLevel: 'SEMI_AUTOMATED',
    humanIntervention:
      'Articles, posts and the calendar are written automatically after each monthly payment and checked before release. The client reviews and publishes them; we do not post to their website or accounts.',
    nameMatchesScope: true,
    publicNameNote: 'Monthly drafts to review and publish — not a managed posting service.',
    label: 'Monthly content · articles, social and Google posts',
    prePurchaseWarning:
      'Drafts in English for you to review and publish. Each month is a separate payment; nothing is posted for you.',
  },
  {
    deliverableId: 'website-subscription',
    automationLevel: 'SEMI_AUTOMATED',
    humanIntervention:
      'Site, hosting, DNS check and HTTPS certificate are automated. You add the DNS records at your registrar; monthly edits and domain registration on request are done by our team.',
    nameMatchesScope: true,
    publicNameNote: 'Your own domain is served once its DNS records point to us and pass the check in the portal.',
    label: 'Hosted site + your domain · monthly edits by our team',
    prePurchaseWarning:
      'Your domain goes live after you set the DNS records shown in the portal and the check passes (usually minutes to a few hours).',
  },
  {
    deliverableId: 'accessibility-audit',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the measured audit PDF + service companion. Fixing the site and manual expert testing are not included.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — automated WCAG 2.2 AA checks, browser contrast test, fix list and statement draft.',
    label: 'SERVICE + DOCS · accessibility audit',
    prePurchaseWarning:
      'Automated checks cover only part of WCAG; not a manual expert audit, legal opinion or certificate. Site fixes are not included.',
  },
  {
    deliverableId: 'local-growth',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the monthly pack: Google profile and Maps positions are measured from Google Places, website signals are crawled, posts and reply drafts are generated. You publish posts and ask for reviews yourself.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — measured monthly pack; we do not log into or post to your Google profile.',
    label: 'SERVICE + DOCS · monthly local visibility pack',
    prePurchaseWarning:
      'Each month is paid and delivered separately (no automatic renewal). We do not post to your Google profile or send review requests for you, and rankings are not guaranteed.',
  },
  {
    deliverableId: 'local-growth-plus',
    automationLevel: 'AUTOMATED',
    humanIntervention:
      'None for the monthly pack: Google profile, Maps positions and competitor benchmark are measured from Google Places; posts, reply drafts and service page drafts are generated. You publish them yourself.',
    nameMatchesScope: true,
    publicNameNote: 'SERVICE + DOCS — measured monthly pack with competitor benchmark; we do not post or publish for you.',
    label: 'SERVICE + DOCS · monthly local visibility pack + competitor benchmark',
    prePurchaseWarning:
      'Each month is paid and delivered separately (no automatic renewal). We do not post to your Google profile or publish pages for you, and rankings are not guaranteed.',
  },
];

const BY_ID = new Map(ROWS.map((row) => [row.deliverableId, row]));

export function getDeliveryHonesty(deliverableId: string): DeliveryHonesty | null {
  return BY_ID.get(deliverableId) ?? null;
}

export function listDeliveryHonesty(): DeliveryHonesty[] {
  return ROWS;
}

export function listNameScopeMismatches(): DeliveryHonesty[] {
  return ROWS.filter((row) => !row.nameMatchesScope);
}

export function deliveryLevelShort(level: AutomationLevel): string {
  switch (level) {
    case 'AUTOMATED':
      return 'Automated';
    case 'SEMI_AUTOMATED':
      return 'Partly automated';
    default:
      return 'Human delivery';
  }
}

/** Legacy platform plan metadata — INTERNAL ONLY, not sold publicly. Use deliverable-catalog for client pricing. */
import {
  BASE_PLAN_PRICES,
  formatEur,
  type PlanSlug,
} from './category-pricing';
import { getPublicListPriceEur } from './client-offers';

export { formatEur };

export type MarketingPlan = {
  slug: PlanSlug;
  name: string;
  tagline: string;
  priceMonthly: number;
  priceYearly: number;
  currency: 'EUR';
  highlight: boolean;
  forWho: string;
  features: string[];
  cta: string;
  href: string;
};

const MARKETING_PLAN_META: Omit<MarketingPlan, 'priceMonthly' | 'priceYearly'>[] = [
  {
    slug: 'starter',
    name: 'Business',
    tagline: 'For founders and solo teams',
    currency: 'EUR',
    highlight: false,
    forWho: 'Business owners, freelancers, or small agencies who want one panel instead of chaos in spreadsheets and chat apps.',
    features: [
      'Client dashboard and account',
      'Basic CRM and notifications',
      'Manual / bank transfer billing (no Stripe company required)',
      'Email support',
      '1 user · up to 50 tasks per month',
    ],
    cta: 'Get started — Business',
    href: '/login?next=/dashboard/billing',
  },
  {
    slug: 'pro',
    name: 'Growth',
    tagline: 'For teams automating sales and operations',
    currency: 'EUR',
    highlight: true,
    forWho: 'Teams of 3–15 selling services, managing clients, and wanting AI support plus automations.',
    features: [
      'Everything in Business',
      'Automations, contracts, analytics',
      'Web scraper and CRM pipeline',
      'AI avatar for support and sales',
      'Up to 10 team members',
    ],
    cta: 'Most popular — Growth',
    href: '/login?next=/dashboard/billing',
  },
  {
    slug: 'enterprise',
    name: 'Partner',
    tagline: 'For larger teams and white-label partners',
    currency: 'EUR',
    highlight: false,
    forWho: 'Agencies, larger SMBs, and partners reselling the platform under their own brand.',
    features: [
      'All platform modules',
      'White-label and priority support',
      'Unlimited tasks',
      'Custom integrations by agreement; SLA with the services agreement for orders above €5,000',
      'Onboarding with our team',
    ],
    cta: 'Book a demo',
    href: '/contact',
  },
];

/** Marketing plans at the SaaS card price (same in every industry). */
export const MARKETING_PLANS: MarketingPlan[] = MARKETING_PLAN_META.map((meta) => ({
  ...meta,
  priceMonthly: BASE_PLAN_PRICES[meta.slug].monthly,
  priceYearly: BASE_PLAN_PRICES[meta.slug].yearly,
}));

export const IMPLEMENTATION_ADDONS = [
  {
    id: 'setup-quick',
    name: 'Quick setup',
    price: formatEur(getPublicListPriceEur('setup-quick')),
    once: true,
    desc: 'Env, login, manual billing, contact form — ready for first clients in 1–2 days.',
  },
  {
    id: 'setup-full',
    name: 'Full onboarding',
    price: formatEur(getPublicListPriceEur('setup-full')),
    once: true,
    desc: 'Data migration, CRM, automations, team training, and 30 days of support.',
  },
  {
    id: 'setup-custom',
    name: 'Production runbook',
    price: formatEur(getPublicListPriceEur('setup-custom')),
    once: true,
    desc: 'Executable production deploy runbook (DNS/SSL/backup PENDING) + CRM seed — you deploy; not remote go-live.',
  },
];

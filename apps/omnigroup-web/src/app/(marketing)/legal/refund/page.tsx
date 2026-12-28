import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { FadeIn } from '@/components/motion/FadeIn';
import { getSiteCompany } from '@/lib/site-company';
import { marketingOpenGraph, marketingTwitter } from '@/lib/site-metadata';

const LAST_UPDATED = 'December 2026';

export const metadata: Metadata = {
  title: 'Refund Policy',
  description: 'Refund and cancellation policy for Omni Group Tech business customers.',
  openGraph: marketingOpenGraph('Refund Policy', 'Refund and cancellation policy for Omni Group Tech business customers.'),
  twitter: marketingTwitter('Refund Policy', 'Refund and cancellation policy for Omni Group Tech business customers.'),
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold text-white">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed">{children}</div>
    </section>
  );
}

export default function RefundPage() {
  const company = getSiteCompany();

  return (
    <div className="px-4 py-16">
      <FadeIn className="mx-auto max-w-3xl">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-violet-300">Legal</p>
        <h1 className="mt-2 font-display text-4xl font-bold text-gradient">Refund Policy</h1>
        <p className="mt-3 text-sm text-slate-500">
          This policy is part of our{' '}
          <Link href="/legal/terms" className="text-violet-300 hover:text-white">
            Terms of Service
          </Link>{' '}
          and applies to business customers only.
        </p>
        <p className="mt-1 text-xs text-slate-600">Last updated: {LAST_UPDATED}</p>

        <div className="prose prose-invert mt-10 max-w-none space-y-8 text-slate-300">
          <Section title="1. No statutory right of withdrawal">
            <p>
              {company.brand} sells to businesses only. The 14-day right of withdrawal that consumer law gives to
              consumers in the EU, the UK, and elsewhere does not apply to our orders. Refunds are available only as
              described below or where mandatory law requires them.
            </p>
          </Section>

          <Section title="2. Before fulfillment starts">
            <p>
              Fulfillment starts once your bank transfer is credited to our account and matched to your order. If you
              cancel in writing before that point, we return any amount we received in full. If you cancel after
              fulfillment has started, we refund the part of the price for work not yet performed, minus costs we
              already incurred for your order.
            </p>
          </Section>

          <Section title="3. If we do not deliver as described">
            <p>
              If a deliverable does not match the package description on the pricing page or proforma invoice, tell us
              within <strong>14 days</strong> of delivery, describing what is missing. We will first fix or redo the
              affected work. If we cannot do so within a reasonable time, we refund the price of the affected part —
              or the full price if nothing usable was delivered.
            </p>
          </Section>

          <Section title="4. Subscriptions and retainers">
            <p>
              Monthly retainers may be cancelled with written notice before the next billing period. You keep access
              through the end of the paid period. Fees already paid for a started period are not prorated unless we
              agree otherwise in writing.
            </p>
          </Section>

          <Section title="5. How refunds are paid">
            <p>
              Refunds are paid by bank transfer to the account the payment came from, in the currency you paid, within
              14 days of our approval. We refund the amount we received; we cover the outgoing transfer charges when the
              refund is due to our failure to deliver. Currency conversion differences and charges from your bank are not
              refunded.
            </p>
            <p>
              We cannot pay a refund to a different account, a third party, or where sanctions or anti-money-laundering
              law prohibits it.
            </p>
          </Section>

          <Section title="6. Payment disputes">
            <p>
              Please contact us before asking your bank to recall a transfer, so we can resolve the issue directly. We
              may suspend work on an order while a recall or dispute is open.
            </p>
          </Section>

          <Section title="7. How to request">
            <p>
              Email{' '}
              <a href={`mailto:${company.supportEmail}`} className="text-violet-300 hover:text-white">
                {company.supportEmail}
              </a>{' '}
              or use the{' '}
              <Link href="/contact" className="text-violet-300 hover:text-white">
                contact form
              </Link>
              . Include your company name, the invoice or payment reference, and a short description of the issue.
            </p>
            <p className="text-sm text-slate-500">{company.impressumLine()}</p>
          </Section>
        </div>
      </FadeIn>
    </div>
  );
}

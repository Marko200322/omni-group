/**
 * B2B Terms of Service, version 2027-02-05 — archived text. Never edit this file: buyers accepted
 * exactly this source, identified by `B2B_TERMS_SHA256` (scripts/test-legal-consistency.mjs checks it).
 * New wording goes into a new file with a new version.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { SiteCompany } from '@/lib/site-company';
import { SANCTIONED_REGIONS } from '@/lib/legal-policy';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold text-white">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed">{children}</div>
    </section>
  );
}

export default function TermsBody({ company }: { company: SiteCompany }) {
  return (
    <>
      <Section title="1. Business customers only">
        <p>
          We sell to businesses only — companies, sole traders, public bodies, and other organisations acting for
          purposes related to their trade, business, craft, or profession. We do not sell to consumers.
        </p>
        <p>
          By registering or placing an order you confirm that you act for such a business, that you are authorised
          to bind it, and that the company details you give us (legal name, address, and VAT or tax number where
          applicable) are correct. We may ask for proof and may refuse or cancel an order that does not meet this
          requirement; any amount already paid for a cancelled order is returned.
        </p>
        <p>
          Because our customers are businesses, consumer rights such as the 14-day right of withdrawal under EU or
          UK consumer law do not apply. Nothing in these terms limits rights that cannot be excluded by law.
        </p>
      </Section>

      <Section title="2. Services">
        <p>
          {company.brand} provides productized digital services (setup, audits, websites, retainers, and related
          deliverables). Each package is described on the pricing page and in the proforma invoice at the time of
          the order; that description defines the scope.
        </p>
      </Section>

      <Section title="3. Orders and payment">
        <p>
          Payment is by manual bank transfer. After you place an order we issue a proforma invoice with the amount,
          currency, our bank details, and a payment reference. Please pay the full amount and quote the reference. If
          no payment arrives within a reasonable time, we may cancel the order after notifying you.
        </p>
        <p>
          The contract is formed and fulfillment starts once the funds are credited to our account and matched to
          your order. You bear your own bank’s charges and any intermediary bank charges, so that we receive the
          invoiced amount in full. We issue the final invoice after payment.
        </p>
      </Section>

      <Section title="4. Prices and taxes">
        <p>
          Prices are shown in the currency of the package and are net amounts. Where VAT or a similar tax applies
          to our supply, it is shown on the invoice. If the reverse-charge mechanism applies, you account for VAT in
          your country. You are responsible for any import taxes, duties, or withholding taxes in your country;
          contact us before paying if your law requires you to withhold tax.
        </p>
      </Section>

      <Section title="5. Delivery">
        <p>
          After payment is confirmed, fulfillment starts for the package you bought. Some packages ship documents
          or a hosted demo automatically. Others are partly automated or need a person — the pricing card for that
          package is the source of truth. Custom domains, dedicated VPS, live third-party wiring, and work outside
          the listed scope are not included unless stated. You agree to provide the access, content, and feedback
          we reasonably need; delays caused by missing input extend delivery times accordingly.
        </p>
      </Section>

      <Section title="6. Sanctions and export controls">
        <p>
          We do not sell to, or accept payment from, any person or organisation that is located, incorporated, or
          ordinarily resident in, or acting on behalf of someone in, the following countries and regions:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          {SANCTIONED_REGIONS.map((region) => (
            <li key={region}>{region}</li>
          ))}
        </ul>
        <p>
          We also do not deal with anyone listed on, or owned or controlled by someone listed on, a sanctions list
          of the United Nations, the European Union, the United Kingdom, the United States (OFAC), or the Republic
          of Serbia. By ordering you confirm that none of this applies to your company, its owners, or the payer.
          We may refuse, suspend, or cancel an order, and we may hold or return funds as the applicable law
          requires, if we have reason to believe these rules are breached.
        </p>
      </Section>

      <Section title="7. Acceptable use">
        <p>
          You may not use our services for illegal activity, spam, fraud, or to infringe third-party rights. We may
          suspend accounts that violate these terms.
        </p>
      </Section>

      <Section title="8. Your materials and deliverables">
        <p>
          You keep all rights in the materials you provide and confirm you may let us use them for the order. Once
          an order is paid in full, you may use the deliverables for your business. We keep the rights in our
          pre-existing tools, templates, and know-how, and in anything we create independently of your order.
        </p>
      </Section>

      <Section title="9. Refunds and cancellation">
        <p>
          Refunds are governed by our{' '}
          <Link href="/legal/refund" className="text-violet-300 hover:text-white">
            Refund Policy
          </Link>
          . In short: if we cannot deliver as described, contact us within 14 days of delivery for a revision or a
          refund of the undelivered part. Subscription retainers may be cancelled before the next billing period
          with written notice.
        </p>
      </Section>

      <Section title="10. Liability">
        <p>
          Services are provided on a best-effort basis. To the maximum extent permitted by law, {company.brand} is
          not liable for indirect or consequential damages, lost profit, or lost data. Aggregate liability for a
          purchase is limited to the amount paid for that purchase. These limits do not apply to liability for
          intent, gross negligence, or anything else that cannot be limited by law.
        </p>
      </Section>

      <Section title="11. Data protection">
        <p>
          We process personal data as described in our{' '}
          <Link href="/legal/privacy" className="text-violet-300 hover:text-white">
            Privacy Policy
          </Link>
          . Where we process personal data on your behalf as part of a deliverable, we will sign a data processing
          agreement with you on request (Art. 28 GDPR / UK GDPR).
        </p>
      </Section>

      <Section title="12. Governing law and disputes">
        <p>
          These terms and every order are governed by the law of the Republic of Serbia, excluding the UN
          Convention on Contracts for the International Sale of Goods (CISG). The courts competent for our
          registered seat have exclusive jurisdiction, unless mandatory law provides otherwise. We will first try to
          resolve any dispute with you directly.
        </p>
      </Section>

      <Section title="13. Changes">
        <p>
          We may update these terms. The version in force when you place an order applies to that order; changes to
          running retainers take effect from the next billing period after we notify you.
        </p>
      </Section>

      <Section title="14. Contact">
        <p>
          Questions:{' '}
          <a href={`mailto:${company.supportEmail}`} className="text-violet-300 hover:text-white">
            {company.supportEmail}
          </a>
          {' · '}
          <Link href="/contact" className="text-violet-300 hover:text-white">
            Contact form
          </Link>
          .
        </p>
        {company.legalName ? (
          <p className="text-sm text-slate-500">{company.impressumLine()}</p>
        ) : (
          <p className="text-xs text-slate-600">
            Company registration details will be published here after formal incorporation.
          </p>
        )}
      </Section>
    </>
  );
}

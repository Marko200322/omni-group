import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { FadeIn } from '@/components/motion/FadeIn';
import { DATA_CATEGORIES, DATA_PROCESSORS } from '@/lib/data-processors';
import { getSiteCompany } from '@/lib/site-company';
import { marketingOpenGraph, marketingTwitter } from '@/lib/site-metadata';

const LAST_UPDATED = 'December 2026';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'Privacy Policy for Omni Group Tech — who controls your data, why we use it, and your rights.',
  openGraph: marketingOpenGraph('Privacy Policy', 'Privacy Policy for Omni Group Tech — who controls your data, why we use it, and your rights.'),
  twitter: marketingTwitter('Privacy Policy', 'Privacy Policy for Omni Group Tech — who controls your data, why we use it, and your rights.'),
};

const LEGAL_BASES = [
  {
    purpose: 'Answering inquiries, preparing quotes, creating accounts, issuing proforma invoices, delivering purchased packages, and support',
    basis: 'Performance of a contract or steps before entering into one — Art. 6(1)(b) GDPR / UK GDPR',
  },
  {
    purpose: 'Invoicing, bookkeeping, tax records, and checks required by sanctions and anti-money-laundering law',
    basis: 'Compliance with a legal obligation — Art. 6(1)(c) GDPR / UK GDPR',
  },
  {
    purpose: 'Matching incoming bank transfers to orders and preventing fraud',
    basis: 'Contract (Art. 6(1)(b)) and our legitimate interest in secure payment handling (Art. 6(1)(f))',
  },
  {
    purpose: 'Platform security and stability (technical logs, rate limits per IP address)',
    basis: 'Legitimate interest in operating a secure service — Art. 6(1)(f) GDPR / UK GDPR',
  },
  {
    purpose: 'Contacting businesses at their published company inbox about our services (business-to-business outreach)',
    basis: 'Legitimate interest in direct marketing to businesses — Art. 6(1)(f) GDPR / UK GDPR; you can object at any time',
  },
  {
    purpose: 'Essential cookies (session, CSRF protection) and storing your cookie choice',
    basis: 'Strictly necessary to provide the service you request (ePrivacy rules; Art. 6(1)(b) or (f))',
  },
  {
    purpose: 'Analytics and advertising pixels (only when configured)',
    basis: 'Your consent — Art. 6(1)(a) GDPR / UK GDPR; you can withdraw it at any time',
  },
];

const RETENTION = [
  {
    data: 'Invoices, payment records, and the order data they contain',
    period: 'For the period required by Serbian accounting and tax law (up to 10 years after the end of the financial year).',
  },
  {
    data: 'Account and workspace data (orders, projects, documents metadata, support threads)',
    period: 'While your account is active. After closure we delete or anonymize it, except records we must keep by law.',
  },
  {
    data: 'Inquiries and contact form messages that do not lead to a contract',
    period: 'Up to 24 months after our last exchange, unless you ask us to delete them sooner.',
  },
  {
    data: 'Business outreach records (company name, published inbox, opt-out status)',
    period: 'Until you object; we keep a minimal suppression record so we do not contact you again.',
  },
  {
    data: 'Technical and security logs',
    period: 'Only as long as needed for security and troubleshooting, then deleted or overwritten.',
  },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold text-white">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  const company = getSiteCompany();
  const mail = (
    <a href={`mailto:${company.supportEmail}`} className="text-violet-300 hover:text-white">
      {company.supportEmail}
    </a>
  );
  const contactForm = (
    <Link href="/contact" className="text-violet-300 hover:text-white">
      contact form
    </Link>
  );

  return (
    <div className="px-4 py-16">
      <FadeIn className="mx-auto max-w-3xl">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-violet-300">Legal</p>
        <h1 className="mt-2 font-display text-4xl font-bold text-gradient">Privacy Policy</h1>
        <p className="mt-3 text-sm text-slate-500">
          This policy explains who is responsible for your personal data, what we collect, why, on which legal basis,
          where it goes, how long we keep it, and how to exercise your rights. We sell our services to businesses
          only, so most of the data we handle belongs to people acting for their company.
        </p>
        <p className="mt-1 text-xs text-slate-600">Last updated: {LAST_UPDATED}</p>

        <div className="prose prose-invert mt-10 max-w-none space-y-8 text-slate-300">
          <Section title="1. Controller">
            <p>
              {company.legalName ? <strong>{company.legalName}</strong> : <span>{company.brand}</span>}
              {company.address ? (
                <>
                  <br />
                  {company.address}
                </>
              ) : null}
              {company.registrationNumber ? (
                <>
                  <br />
                  Registration no.: {company.registrationNumber}
                </>
              ) : null}
              {company.taxId ? (
                <>
                  <br />
                  Tax ID: {company.taxId}
                </>
              ) : null}
              {company.representative ? (
                <>
                  <br />
                  Represented by: {company.representative}
                </>
              ) : null}
              <br />
              Email: {mail}
            </p>
            {company.legalName ? null : (
              <p className="text-sm text-slate-400">
                Company registration details will be published here after formal incorporation.
              </p>
            )}
            <p>
              We are established in the Republic of Serbia. Our processing is governed by the Serbian Law on Personal
              Data Protection and, because we offer services to people in the European Union and the United Kingdom,
              also by the EU General Data Protection Regulation (GDPR, Art. 3(2)) and the UK GDPR. We have not
              appointed a data protection officer; send privacy requests to {mail}.
            </p>
          </Section>

          <Section title="2. Representatives in the EU and the UK">
            <p>
              <strong className="text-white">EU representative (Art. 27 GDPR):</strong>{' '}
              {company.euRepresentative ||
                'We are appointing a representative in the European Union. Their name and address will be published here before we accept orders from the EU.'}
            </p>
            <p>
              <strong className="text-white">UK representative (Art. 27 UK GDPR):</strong>{' '}
              {company.ukRepresentative ||
                'We are appointing a representative in the United Kingdom. Their name and address will be published here before we accept orders from the UK.'}
            </p>
            <p className="text-sm text-slate-400">
              You can contact a representative instead of us about any question on how we process your data.
            </p>
          </Section>

          <Section title="3. What we collect">
            <p>The public product collects only the categories below.</p>
            <ul className="list-disc space-y-1 pl-5">
              {DATA_CATEGORIES.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p>
              For business outreach we also collect publicly listed company details — company name, website, and a
              generic company inbox such as info@ or office@ — from public business sources. We do not use personal
              mailboxes, HR or application inboxes for outreach, and every outreach message contains an opt-out link.
            </p>
            <p>
              We do not collect payment card data. Payment is by manual bank transfer, so we receive the payer name,
              bank account details, and payment reference that your bank sends with the transfer.
            </p>
          </Section>

          <Section title="4. Purposes and legal bases">
            <ul className="space-y-3">
              {LEGAL_BASES.map((row) => (
                <li key={row.purpose} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <p className="text-sm">{row.purpose}</p>
                  <p className="mt-1 text-xs text-slate-500">{row.basis}</p>
                </li>
              ))}
            </ul>
            <p>
              Where we rely on legitimate interests, we have balanced them against your rights. We do not make decisions
              based solely on automated processing, including profiling, that have legal or similarly significant effects
              on you (Art. 22 GDPR). The in-app AI assistant only prepares drafts for signed-in users.
            </p>
          </Section>

          <Section title="5. Recipients and processors">
            <p>
              These are the processors the current {company.brand} stack can actually send data to. A row being listed
              does not mean the integration is always on — see the “When” line.
            </p>
            <ul className="space-y-3">
              {DATA_PROCESSORS.map((row) => (
                <li key={row.id} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <p className="font-medium text-white">{row.name}</p>
                  <p className="mt-1 text-sm">{row.purpose}</p>
                  <p className="mt-1 text-xs text-slate-500">Data: {row.data}</p>
                  <p className="mt-1 text-xs text-slate-500">When: {row.when}</p>
                </li>
              ))}
            </ul>
            <p>
              {company.hostingProvider
                ? `The website, client portal, and database run at: ${company.hostingProvider}.`
                : 'The website, client portal, and database run on a server rented from a hosting provider; we will name the provider here before launch.'}
            </p>
            <p>
              Our bank, your bank, and any intermediary banks process payment data as independent controllers when
              they execute a transfer. We also disclose data to our accountants, tax authorities, courts, or other
              public bodies where the law requires it. We do not sell personal data.
            </p>
          </Section>

          <Section title="6. International data transfers">
            <p>
              Your data is stored and processed in Serbia and wherever our hosting provider and the processors listed
              above operate, which can include the United States. The European Commission and the UK government have
              not adopted an adequacy decision for Serbia. Data you send us from the EU or the UK is collected directly
              by us in Serbia and protected under the GDPR and UK GDPR as described in this policy.
            </p>
            <p>
              When we pass data on to a processor in a country without an adequacy decision, we use an approved
              safeguard: the EU Standard Contractual Clauses (Art. 46(2)(c) GDPR), the UK International Data Transfer
              Addendum, the standard contractual clauses adopted by the Serbian Commissioner, or the provider’s
              certification under the EU-U.S. Data Privacy Framework and its UK Extension where it applies. You can ask
              us for a copy of the relevant safeguard at {mail}.
            </p>
          </Section>

          <Section title="7. Retention">
            <ul className="space-y-3">
              {RETENTION.map((row) => (
                <li key={row.data} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <p className="text-sm text-white">{row.data}</p>
                  <p className="mt-1 text-xs text-slate-400">{row.period}</p>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="8. Your rights (EU, UK, and Serbia)">
            <p>
              You have the right to access your data, to have it corrected or deleted, to restrict processing, to data
              portability, and to object to processing based on legitimate interests — including outreach, which we
              stop as soon as you object. Where processing is based on consent, you can withdraw it at any time
              without affecting earlier processing.
            </p>
            <p>
              To exercise a right, email {mail} or use the {contactForm}. We answer within one month (45 days for
              California requests); we may ask you to confirm your identity first.
            </p>
          </Section>

          <Section title="9. Supervisory authorities">
            <p>You can lodge a complaint with a data protection supervisory authority, in particular:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                in Serbia, the Commissioner for Information of Public Importance and Personal Data Protection
                (Poverenik, poverenik.rs);
              </li>
              <li>
                in the EU, the supervisory authority of the member state where you live, work, or where the alleged
                infringement occurred;
              </li>
              <li>in the United Kingdom, the Information Commissioner’s Office (ICO, ico.org.uk).</li>
            </ul>
            <p>We would appreciate the chance to resolve your concern first at {mail}.</p>
          </Section>

          <Section title="10. United Kingdom (UK GDPR)">
            <p>
              If you are in the United Kingdom, the UK GDPR and the Data Protection Act 2018 apply. The purposes, legal
              bases, retention periods, and rights in this policy apply in the same way under UK law. Transfers out of the
              UK use the UK International Data Transfer Addendum or another safeguard recognised under UK law. Our UK
              representative is shown in section 2, and you can complain to the ICO.
            </p>
          </Section>

          <Section title="11. California (CCPA / CPRA)">
            <p>
              If you are a California resident and the California Consumer Privacy Act, as amended by the CPRA, applies
              to us, you have the following information and rights.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <strong className="text-white">Categories collected in the last 12 months:</strong> identifiers (name,
                email, IP address, account ID); commercial information (orders, invoices, payment references);
                professional information (company, role); internet activity (pages viewed, technical logs, and —
                only with consent — analytics events). Sources, purposes, and retention are described in sections 3, 4,
                and 7.
              </li>
              <li>
                <strong className="text-white">Sale and sharing:</strong> we do not sell personal information. If
                advertising pixels (Google Ads, Meta Pixel) are configured and you accept analytics cookies, the
                resulting data may count as “sharing” for cross-context behavioral advertising. You opt out by
                choosing Essential only, or later through Cookie settings as described in our{' '}
                <Link href="/legal/cookies" className="text-violet-300 hover:text-white">
                  Cookie Policy
                </Link>
                . We do not knowingly sell or share data of anyone under 16.
              </li>
              <li>
                <strong className="text-white">Sensitive personal information:</strong> we do not use or disclose it
                for purposes that would give you the right to limit its use.
              </li>
              <li>
                <strong className="text-white">Your rights:</strong> to know and access, to delete, to correct, and to
                opt out of sale or sharing. We will not discriminate against you for exercising them. Send requests to{' '}
                {mail} or through the {contactForm}; an authorized agent may submit a request with your signed
                permission. We verify requests by matching the information you give us with what we hold.
              </li>
            </ul>
          </Section>

          <Section title="12. Security and children">
            <p>
              We protect data with access controls, encrypted connections (HTTPS), hashed passwords, and secure session
              cookies. Our services are intended for businesses and are not directed at children; we do not knowingly
              collect data from anyone under 16.
            </p>
          </Section>

          <Section title="13. Changes and related policies">
            <p>
              We will update this page when our processing changes and change the “Last updated” date. See also our{' '}
              <Link href="/legal/terms" className="text-violet-300 hover:text-white">
                Terms of Service
              </Link>
              ,{' '}
              <Link href="/legal/cookies" className="text-violet-300 hover:text-white">
                Cookie Policy
              </Link>
              , and{' '}
              <Link href="/legal/impressum" className="text-violet-300 hover:text-white">
                company details
              </Link>
              .
            </p>
          </Section>
        </div>
      </FadeIn>
    </div>
  );
}

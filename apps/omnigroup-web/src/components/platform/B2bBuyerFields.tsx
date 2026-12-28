'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  B2B_BUYER_ERROR_MESSAGES,
  BUYER_REGIONS,
  b2bBuyerError,
  countryOptions,
  countryRequiresRegion,
  countryRequiresVatId,
  normalizeCountryCode,
  normalizeRegionCode,
  vatIdExample,
  type B2bBuyerErrorCode,
} from '@/lib/b2b-buyer';
import { CHECKOUT_SELECT_CLASS } from '@/lib/checkout-select-class';
import { csrfFetch } from '@/lib/csrf-fetch';
import { BusinessOnlyNotice } from '@/components/marketing/BusinessOnlyNotice';

export type B2bBuyerState = {
  company: string;
  country: string;
  region: string;
  vatId: string;
  billingAddress: string;
  acceptTerms: boolean;
};

export type B2bBuyerPayload = {
  buyerCompany: string;
  buyerCountry: string;
  buyerRegion?: string;
  buyerVatId?: string;
  buyerBillingAddress?: string;
  acceptB2bTerms: true;
};

const EMPTY: B2bBuyerState = {
  company: '',
  country: '',
  region: '',
  vatId: '',
  billingAddress: '',
  acceptTerms: false,
};

/** Checkout buyer form state, prefilled from the account's stored B2B profile. */
export function useB2bBuyerForm() {
  const [buyer, setBuyer] = useState<B2bBuyerState>(EMPTY);
  const [showErrors, setShowErrors] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await csrfFetch('/api/atina/billing/buyer-profile');
        const json = (await res.json()) as {
          ok?: boolean;
          data?: { company: string | null; country: string | null; region: string | null; vatId: string | null };
        };
        if (cancelled || !json.ok || !json.data) return;
        const profile = json.data;
        setBuyer((prev) => ({
          ...prev,
          company: prev.company || profile.company || '',
          country: prev.country || normalizeCountryCode(profile.country) || '',
          region: prev.region || profile.region || '',
          vatId: prev.vatId || profile.vatId || '',
        }));
      } catch {
        /* prefill is optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const problem: B2bBuyerErrorCode | null = useMemo(
    () =>
      b2bBuyerError({
        company: buyer.company,
        country: buyer.country,
        region: buyer.region,
        vatId: buyer.vatId,
        termsAccepted: buyer.acceptTerms,
      }),
    [buyer],
  );

  const update = useCallback(<K extends keyof B2bBuyerState>(key: K, value: B2bBuyerState[K]) => {
    setBuyer((prev) => ({ ...prev, [key]: value }));
  }, []);

  /** Returns the checkout payload, or null (and shows what is missing) when the buyer is incomplete. */
  const payload = useCallback((): B2bBuyerPayload | null => {
    if (problem) {
      setShowErrors(true);
      return null;
    }
    const vatId = buyer.vatId.trim();
    const address = buyer.billingAddress.trim();
    const country = normalizeCountryCode(buyer.country) as string;
    const region = normalizeRegionCode(country, buyer.region);
    return {
      buyerCompany: buyer.company.trim(),
      buyerCountry: country,
      ...(region ? { buyerRegion: region } : {}),
      ...(vatId ? { buyerVatId: vatId } : {}),
      ...(address ? { buyerBillingAddress: address } : {}),
      acceptB2bTerms: true,
    };
  }, [buyer, problem]);

  return { buyer, update, problem, showErrors, payload };
}

type Props = {
  form: ReturnType<typeof useB2bBuyerForm>;
  disabled?: boolean;
  /** Extra hint under the heading (e.g. reverse-charge note for manual invoices). */
  hint?: string;
};

export function B2bBuyerFields({ form, disabled, hint }: Props) {
  const { buyer, update, problem, showErrors } = form;
  const options = useMemo(() => countryOptions(), []);
  const vatRequired = countryRequiresVatId(buyer.country);
  const regions = countryRequiresRegion(buyer.country) ? BUYER_REGIONS[buyer.country.toUpperCase()] : null;
  const example = vatIdExample(buyer.country);
  const error = showErrors && problem ? B2B_BUYER_ERROR_MESSAGES[problem] : null;

  return (
    <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-3" data-b2b-buyer-fields>
      <BusinessOnlyNotice compact />
      <p className="text-xs font-medium text-slate-300">Company billing details</p>
      {hint ? <p className="text-[11px] text-slate-500">{hint}</p> : null}
      <label className="block text-sm">
        <span className="text-slate-400">Company name *</span>
        <input
          className={CHECKOUT_SELECT_CLASS}
          value={buyer.company}
          onChange={(e) => update('company', e.target.value)}
          disabled={disabled}
          placeholder="Acme GmbH"
          maxLength={120}
          required
          autoComplete="organization"
          aria-invalid={showErrors && problem === 'b2b_company_required'}
        />
      </label>
      <label className="block text-sm">
        <span className="text-slate-400">Country of registration *</span>
        <select
          className={CHECKOUT_SELECT_CLASS}
          value={buyer.country}
          onChange={(e) => update('country', e.target.value)}
          disabled={disabled}
          required
          autoComplete="country"
          aria-invalid={showErrors && (problem === 'b2b_country_required' || problem === 'b2b_country_invalid')}
        >
          <option value="">Select country…</option>
          {options.map((o) => (
            <option key={o.code} value={o.code}>
              {o.name} ({o.code})
            </option>
          ))}
        </select>
      </label>
      {regions ? (
        <label className="block text-sm">
          <span className="text-slate-400">Region *</span>
          <select
            className={CHECKOUT_SELECT_CLASS}
            value={buyer.region}
            onChange={(e) => update('region', e.target.value)}
            disabled={disabled}
            required
            aria-invalid={showErrors && (problem === 'b2b_region_required' || problem === 'b2b_region_invalid')}
          >
            <option value="">Select region…</option>
            {regions.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="block text-sm">
        <span className="text-slate-400">
          {vatRequired ? 'VAT ID *' : 'VAT / tax ID (optional)'}
        </span>
        <input
          className={CHECKOUT_SELECT_CLASS}
          value={buyer.vatId}
          onChange={(e) => update('vatId', e.target.value)}
          disabled={disabled}
          placeholder={example ?? 'e.g. EIN, ABN, GSTIN'}
          maxLength={64}
          required={vatRequired}
          aria-invalid={showErrors && (problem === 'b2b_vat_id_required' || problem === 'b2b_vat_id_invalid')}
        />
      </label>
      <label className="block text-sm">
        <span className="text-slate-400">Billing address</span>
        <input
          className={CHECKOUT_SELECT_CLASS}
          value={buyer.billingAddress}
          onChange={(e) => update('billingAddress', e.target.value)}
          disabled={disabled}
          placeholder="Street, city, postcode"
          maxLength={240}
          autoComplete="street-address"
        />
      </label>
      <label className="flex items-start gap-2 text-xs text-slate-300">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 rounded border-white/20 bg-black/40 accent-emerald-500"
          checked={buyer.acceptTerms}
          onChange={(e) => update('acceptTerms', e.target.checked)}
          disabled={disabled}
          required
          aria-invalid={showErrors && problem === 'b2b_terms_required'}
        />
        <span>
          I am buying on behalf of the company above, not as a consumer, and I accept the{' '}
          <Link href="/legal/terms" target="_blank" className="text-cyan-300 underline-offset-2 hover:underline">
            B2B terms
          </Link>
          .
        </span>
      </label>
      {error ? (
        <p className="text-xs text-rose-300" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

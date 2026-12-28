export type DeliverableIntroPromoPublic = {
  enabled: boolean;
  active: boolean;
  discountPct: number;
  maxSlots: number;
  remaining: number;
  redeemed: number;
  label: string;
};

export async function fetchDeliverableIntroPromoStatus(): Promise<DeliverableIntroPromoPublic | null> {
  const res = await fetch('/api/atina/payments/deliverable-intro-promo', { cache: 'no-store' });
  const json = (await res.json()) as { ok?: boolean; data?: DeliverableIntroPromoPublic };
  if (!res.ok || !json.ok || !json.data) return null;
  return json.data;
}

/** Server list + charge for one package — the exact amount checkout will put on the payment. */
export type DeliverablePriceQuote = {
  deliverableId: string;
  billing: string;
  currency: 'EUR';
  /** Company country the list price was localized for (null = list price, index 1). */
  buyerCountry?: string | null;
  countryPriceIndex?: number;
  listPriceEur: number;
  chargeEur: number;
  introApplied: boolean;
  discountPct: number;
  remainingSlots: number;
  comboLineItems?: Array<{ deliverableId: string; listPriceEur: number }>;
};

export async function fetchDeliverablePriceQuote(
  deliverableId: string,
  opts?: { comboParts?: string[]; industryCategory?: string | null },
  buyerCountry?: string | null,
): Promise<DeliverablePriceQuote | null> {
  const params = new URLSearchParams();
  if (opts?.comboParts?.length) params.set('comboParts', opts.comboParts.join(','));
  if (opts?.industryCategory) params.set('industryCategory', opts.industryCategory);
  if (buyerCountry) params.set('buyerCountry', buyerCountry);
  const qs = params.size ? `?${params}` : '';
  try {
    const res = await fetch(`/api/atina/payments/deliverable-price/${encodeURIComponent(deliverableId)}${qs}`, {
      cache: 'no-store',
    });
    const json = (await res.json()) as { ok?: boolean; data?: DeliverablePriceQuote };
    if (!res.ok || !json.ok || !json.data) return null;
    return json.data;
  } catch {
    return null;
  }
}

/** Display helper — intro charge from list when promo active (server is source of truth at checkout). */
export function introDisplayPriceEur(listEur: number, promo: DeliverableIntroPromoPublic | null, floorEur = 0): number {
  if (!promo?.active || !promo.discountPct) return listEur;
  const intro = Math.max(9, Math.round(listEur * (1 - promo.discountPct / 100)));
  return intro >= floorEur ? intro : listEur;
}

import { ConflictError, NotFoundError, ValidationError } from '../../../utils/errors';
import { config } from '../../../config';
import { resolveVerticalDeliveryPack } from '../../autonomy-loop/lib/vertical-delivery-resolver';
import {
  DeliverableContentGeneratorService,
  englishNicheLabel,
  resolveClientBrandName,
} from '../../billing/service/deliverable-content-generator.service';
import { CrmService } from '../../crm/service/crm.service';
import { isOptionalProviderEnabled } from '../../payments/lib/payment-provider-gate';
import type {
  CreateClientSiteDtoType,
  ListSolutionsQueryDtoType,
  ClientSiteShopOrderDtoType,
} from '../dto/public-site.dto';
import { PublicSiteRepository } from '../repository/public-site.repository';
import {
  computeShopOrderTotals,
  decrementCatalogStock,
  defaultEcommerceShopSettings,
  priceShopItemsFromCatalog,
  shopSettingsFromBranding,
} from '../lib/shop-order';
import {
  checkCustomDomainDns,
  customDomainDnsInstructions,
  customDomainHostAliases,
  isCustomDomainEligibleDeliverable,
  isPlatformDomain,
  normalizeCustomDomain,
  resolveCustomDomainDnsTarget,
  type DnsResolver,
} from '../lib/custom-domain';
import {
  applySubscriptionPayment,
  parseSubscriptionState,
  pickRenewalSite,
  type SubscriptionPeriod,
} from '../lib/subscription-periods';

const contentGenerator = new DeliverableContentGeneratorService();

export { priceShopItemsFromCatalog } from '../lib/shop-order';

/** Soft portfolio bursts republish many near-identical slugs for the same payment hash. */
export function clientSiteDeliveryFamily(slug: string): string {
  const m = String(slug).match(/^(.+?-[a-f0-9]{8,})(?:-[a-z0-9]+)?$/i);
  return (m?.[1] || slug).toLowerCase();
}

export function dedupeClientSiteFamilies<
  T extends { slug: string; publishedAt?: Date | string | null; updatedAt?: Date | string | null },
>(sites: T[]): T[] {
  const byFamily = new Map<string, T>();
  const ts = (v: Date | string | null | undefined) => {
    if (!v) return 0;
    if (v instanceof Date) return v.getTime();
    return Date.parse(v) || 0;
  };
  for (const site of sites) {
    const fam = clientSiteDeliveryFamily(site.slug);
    const prev = byFamily.get(fam);
    if (!prev) {
      byFamily.set(fam, site);
      continue;
    }
    const prevTs = Math.max(ts(prev.publishedAt), ts(prev.updatedAt));
    const nextTs = Math.max(ts(site.publishedAt), ts(site.updatedAt));
    if (nextTs > prevTs || (nextTs === prevTs && site.slug > prev.slug)) {
      byFamily.set(fam, site);
    }
  }
  return Array.from(byFamily.values()).sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Fallback only — prefer content-generator pages. No Omni marketing chrome. */
const DEFAULT_BUSINESS_PAGES = (title: string, tagline?: string) => [
  {
    slug: 'home',
    title,
    kind: 'home',
    body: [
      `# ${title}`,
      '',
      tagline ?? `${title} delivers clear offers, transparent pricing, and a real contact path.`,
      '',
      '## What you get',
      '- Scoped work with written acceptance criteria',
      '- Practical delivery — not tool licenses or slideware',
      '- A single accountable owner from kickoff to handoff',
      '',
      '## Next step',
      'Send a short brief. We reply within one business day with next steps and EUR pricing.',
    ].join('\n'),
  },
  {
    slug: 'services',
    title: 'Services',
    kind: 'services',
    body: [
      '# Services',
      '',
      `${title} focuses on finished outcomes:`,
      '',
      '- Discovery and scoped proposal',
      '- Delivery in visible milestones',
      '- Documentation and handoff you can operate',
      '',
      'Contact us for a personalized quote — every engagement starts with a written plan.',
    ].join('\n'),
  },
  {
    slug: 'contact',
    title: 'Contact',
    kind: 'contact',
    body: [
      `# Contact ${title}`,
      '',
      'Tell us what you need and the outcome you want in the next 30–60 days.',
      '',
      '- Response within one business day',
      '- Written proposal before any paid work',
      '- EUR pricing with a clear invoice reference',
    ].join('\n'),
  },
];

function bankTransferInstructions(paymentReference: string): {
  paymentMethod: 'manual';
  instructions: string;
  bankDetails: {
    accountName: string | null;
    iban: string | null;
    bankName: string | null;
    swift: string | null;
    currency: string;
    reference: string;
  };
} {
  const manual = config.payments.manual;
  const accountName = manual.accountName?.trim() || null;
  const iban = manual.iban?.trim() || null;
  const bankName = manual.bankName?.trim() || null;
  const swift = manual.swift?.trim() || null;
  const currency = manual.currency?.trim() || 'EUR';
  const lines = [
    'Complete payment via bank transfer using the reference above.',
    accountName ? `Account name: ${accountName}` : null,
    iban ? `IBAN: ${iban}` : null,
    bankName ? `Bank: ${bankName}` : null,
    swift ? `SWIFT/BIC: ${swift}` : null,
    'The store owner will confirm your order after funds arrive.',
  ].filter(Boolean);
  return {
    paymentMethod: 'manual',
    instructions: lines.join(' '),
    bankDetails: {
      accountName,
      iban,
      bankName,
      swift,
      currency,
      reference: paymentReference,
    },
  };
}

function mapShopOrderRow(row: {
  id: string;
  site_id: string;
  site_slug: string;
  site_title: string;
  buyer_name: string;
  buyer_email: string;
  items: unknown;
  total_eur: string;
  subtotal_eur: string | null;
  tax_eur: string;
  shipping_eur: string;
  tax_rate_percent: string;
  totals: Record<string, unknown>;
  status: string;
  payment_method: string;
  payment_reference: string | null;
  notes: string | null;
  created_at: Date;
}) {
  return {
    id: row.id,
    siteId: row.site_id,
    siteSlug: row.site_slug,
    siteTitle: row.site_title,
    buyerName: row.buyer_name,
    buyerEmail: row.buyer_email,
    items: row.items,
    totalEur: Number(row.total_eur),
    subtotalEur: row.subtotal_eur != null ? Number(row.subtotal_eur) : Number(row.total_eur),
    taxEur: Number(row.tax_eur ?? 0),
    shippingEur: Number(row.shipping_eur ?? 0),
    taxRatePercent: Number(row.tax_rate_percent ?? 0),
    totals: row.totals ?? {},
    status: row.status,
    paymentMethod: row.payment_method,
    paymentReference: row.payment_reference,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

export class PublicSiteService {
  private readonly repo = new PublicSiteRepository();
  private readonly crm = new CrmService();

  async listSolutions(query: ListSolutionsQueryDtoType) {
    const { rows, total, page, limit } = await this.repo.listPublishedSolutions(query);
    return {
      items: rows.map((r) => {
        const research = r.research_data ?? {};
        const valueProp =
          typeof research.value_proposition === 'string' ? research.value_proposition : null;
        return {
          slug: r.slug,
          name: r.name,
          category: r.category,
          status: r.status,
          valueProp,
          href: `/solutions/${r.slug}`,
          updatedAt: r.updated_at,
        };
      }),
      meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async getSolution(slug: string) {
    const vertical = await this.repo.getVerticalBySlug(slug);
    if (!vertical) throw new NotFoundError('Solution vertical');
    const pack = resolveVerticalDeliveryPack({
      slug,
      category: vertical.category,
      name: vertical.name,
      researchData: vertical.research_data ?? {},
    });
    return {
      slug,
      name: vertical.name,
      category: vertical.category,
      status: vertical.status,
      deliveryPack: pack,
    };
  }

  async getClientSite(slug: string) {
    const site = await this.repo.getPublishedClientSite(slug);
    if (!site) throw new NotFoundError('Client public site');
    return this.mapClientSite(site);
  }

  /** Public sitemap/index — slug + title only (no private owner/pages). */
  async listPublishedClientSitesIndex(limit = 100) {
    // Over-fetch then collapse soft-test republish families so public portfolio/API
    // do not list 20 near-identical /sites for the same payment hash.
    const fetchLimit = Math.min(200, Math.max(1, limit * 4));
    const rows = await this.repo.listPublishedClientSites(fetchLimit);
    const mapped = rows.map((row) => ({
      slug: row.slug,
      title: row.title,
      siteType: row.site_type,
      publicUrl: `/sites/${row.slug}`,
      publishedAt: row.published_at,
      updatedAt: row.updated_at,
    }));
    const deduped = dedupeClientSiteFamilies(mapped).slice(0, Math.min(200, Math.max(1, limit)));
    return {
      sites: deduped,
      meta: {
        uniqueFamilies: deduped.length,
        rawFetched: mapped.length,
        softRepublishesHidden: Math.max(0, mapped.length - deduped.length),
      },
    };
  }

  async createClientSite(userId: string, dto: CreateClientSiteDtoType) {
    const pages =
      dto.pages && dto.pages.length > 0
        ? dto.pages
        : DEFAULT_BUSINESS_PAGES(dto.title, dto.tagline);
    const site = await this.repo.createClientSite({
      ownerUserId: userId,
      projectId: dto.projectId ?? null,
      slug: dto.slug,
      title: dto.title,
      tagline: dto.tagline ?? null,
      siteType: dto.siteType ?? 'business',
      branding: dto.branding ?? {},
      pages,
      publish: dto.publish ?? false,
    });
    return this.mapClientSite(site);
  }

  async publishClientSite(userId: string, slug: string, publish: boolean) {
    const site = await this.repo.setClientSiteStatus(slug, userId, publish);
    if (!site) throw new NotFoundError('Client public site');
    return this.mapClientSite(site);
  }

  async replaceClientSiteContent(
    userId: string,
    slug: string,
    input: {
      title: string;
      tagline?: string | null;
      branding?: Record<string, unknown>;
      pages: Array<{ slug: string; title: string; body: string; kind?: string }>;
    },
  ) {
    if (!input.pages?.length) throw new ValidationError('pages required');
    const site = await this.repo.updateClientSiteContent(slug, userId, {
      title: input.title,
      tagline: input.tagline ?? null,
      branding: input.branding,
      pages: input.pages,
    });
    if (!site) throw new NotFoundError('Client public site');
    return this.mapClientSite(site);
  }

  /** Scaffold from product factory project + optional deliverable type. */
  async scaffoldFromProject(input: {
    userId: string;
    projectId: string;
    slug: string;
    title: string;
    clientName?: string | null;
    deliverableId?: string | null;
    industryCategory?: string | null;
    publish?: boolean;
  }) {
    const deliverableId = input.deliverableId ?? 'website-business';
    const siteType =
      deliverableId === 'website-ecommerce'
        ? 'ecommerce'
        : deliverableId === 'landing'
          ? 'landing'
          : 'business';

    const brandTitle = resolveClientBrandName({
      clientName: input.clientName,
      title: input.title,
      industryCategory: input.industryCategory,
    });
    const niche = englishNicheLabel({ industryCategory: input.industryCategory });
    const pageDeliverable =
      siteType === 'ecommerce'
        ? 'website-ecommerce'
        : siteType === 'landing'
          ? 'landing'
          : 'website-business';

    let pages = await contentGenerator.generateWebsitePages({
      deliverableId: pageDeliverable,
      title: brandTitle,
      clientName: brandTitle,
      industryCategory: input.industryCategory,
    });

    if (siteType === 'business' && pages.length < 3) {
      pages = DEFAULT_BUSINESS_PAGES(brandTitle).map((p) => ({
        slug: p.slug,
        title: p.title,
        kind: p.kind,
        body: p.body,
      }));
    }

    const catalog =
      siteType === 'ecommerce'
        ? contentGenerator.generateEcommerceCatalog({
            clientName: brandTitle,
            industryCategory: input.industryCategory ?? null,
          })
        : [];

    const shopSettings = siteType === 'ecommerce' ? defaultEcommerceShopSettings() : null;

    const site = await this.repo.createClientSite({
      ownerUserId: input.userId,
      projectId: input.projectId,
      slug: input.slug,
      title: brandTitle,
      tagline: `${brandTitle} — ${niche.toLowerCase()} with clear offers and a real contact path.`,
      siteType,
      branding: {
        clientName: brandTitle,
        niche,
        ...(catalog.length ? { catalog } : {}),
        ...(shopSettings
          ? {
              shopSettings,
              checkout: {
                currency: shopSettings.currency,
                provider: 'manual_bank_transfer',
                taxRatePercent: shopSettings.taxRatePercent,
                shippingFlatEur: shopSettings.shippingFlatEur,
              },
            }
          : {}),
      },
      pages: pages.map((p) => ({
        slug: p.slug,
        title: p.title,
        body: p.body,
        kind: p.kind,
      })),
      publish: input.publish ?? false,
    });
    return this.mapClientSite(site);
  }

  async listMyClientSites(userId: string, limit = 20) {
    const rows = await this.repo.listByOwner(userId, limit);
    return {
      sites: rows.map((r) => ({
        ...this.mapClientSite(r),
        customDomainEligible: isCustomDomainEligibleDeliverable(r.deliverable_id),
      })),
    };
  }

  private async requireCustomDomainSite(userId: string, slug: string) {
    const site = await this.repo.getOwnedClientSite(slug, userId);
    if (!site) throw new NotFoundError('Client public site');
    if (!isCustomDomainEligibleDeliverable(site.deliverable_id)) {
      throw new ValidationError('Custom domains are part of the Website subscription plan');
    }
    return site;
  }

  private async customDomainStatus(
    site: import('../repository/public-site.repository').ClientPublicSiteRow,
    resolver?: DnsResolver,
  ) {
    const target = await resolveCustomDomainDnsTarget(resolver);
    const domain = site.custom_domain?.trim().toLowerCase() || null;
    return {
      slug: site.slug,
      domain,
      verified: Boolean(domain && site.custom_domain_verified_at),
      verifiedAt: site.custom_domain_verified_at ?? null,
      liveUrl: domain && site.custom_domain_verified_at && site.status === 'published' ? `https://${domain}` : null,
      dnsTarget: target,
      instructions: domain ? customDomainDnsInstructions(domain, target) : [],
    };
  }

  async getCustomDomain(userId: string, slug: string) {
    return this.customDomainStatus(await this.requireCustomDomainSite(userId, slug));
  }

  async setCustomDomain(userId: string, slug: string, rawDomain: string) {
    const site = await this.requireCustomDomainSite(userId, slug);
    const domain = normalizeCustomDomain(rawDomain);
    if (!domain) throw new ValidationError('Enter a domain like yourcompany.com');
    if (isPlatformDomain(domain)) throw new ValidationError('That domain belongs to the platform');
    if (site.custom_domain?.toLowerCase() === domain) return this.customDomainStatus(site);
    try {
      const updated = await this.repo.setCustomDomain(site.id, domain);
      return this.customDomainStatus(updated ?? site);
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        throw new ConflictError('This domain is already connected to another site');
      }
      throw err;
    }
  }

  async removeCustomDomain(userId: string, slug: string) {
    const site = await this.requireCustomDomainSite(userId, slug);
    const updated = await this.repo.setCustomDomain(site.id, null);
    return this.customDomainStatus(updated ?? site);
  }

  async verifyCustomDomain(userId: string, slug: string, resolver?: DnsResolver) {
    const site = await this.requireCustomDomainSite(userId, slug);
    const domain = site.custom_domain?.trim().toLowerCase();
    if (!domain) throw new ValidationError('Add your domain first');
    const target = await resolveCustomDomainDnsTarget(resolver);
    const check = await checkCustomDomainDns(domain, resolver, target);
    const updated = check.ok ? await this.repo.markCustomDomainVerified(site.id, domain) : null;
    return {
      ...(await this.customDomainStatus(updated ?? site, resolver)),
      check: {
        ok: check.ok,
        reason: check.reason ?? null,
        foundA: check.foundA,
        foundAAAA: check.foundAAAA,
        foundCname: check.foundCname,
      },
    };
  }

  async adminUpdateClientSitePage(slug: string, pageSlug: string, input: { title?: string; body: string }) {
    const site = await this.repo.getClientSiteBySlug(slug);
    if (!site) throw new NotFoundError('Client public site');
    const pages = Array.isArray(site.pages) ? (site.pages as Array<Record<string, unknown>>) : [];
    const idx = pages.findIndex((p) => p?.slug === pageSlug);
    if (idx < 0) throw new NotFoundError('Client site page');
    const next = pages.map((p, i) =>
      i === idx ? { ...p, body: input.body, ...(input.title ? { title: input.title } : {}) } : p,
    );
    const updated = await this.repo.replaceClientSitePages(site.id, next);
    return this.mapClientSite(updated ?? site);
  }

  /** Staff: take a site offline when its plan lapses (its custom domain stops resolving to it too), or back online. */
  async adminSetClientSitePublished(slug: string, publish: boolean) {
    const site = await this.repo.getClientSiteBySlug(slug);
    if (!site) throw new NotFoundError('Client public site');
    const updated = await this.repo.setClientSiteStatusById(site.id, publish);
    return this.mapClientSite(updated ?? site);
  }

  /**
   * Lapse / renewal hook for website-subscription plans: unpublishing also stops the custom domain
   * (the TLS allowlist and host lookup only answer for published sites). `paymentId` = the plan's
   * first order payment (stored on the factory project); omit it to cover every plan site of the owner.
   */
  async setSubscriptionSitesPublished(input: { userId: string; publish: boolean; paymentId?: string | null }) {
    const rows = await this.repo.listOwnerSitesWithOrder(input.userId);
    const targets = rows.filter(
      (row) =>
        isCustomDomainEligibleDeliverable(row.deliverable_id) &&
        (!input.paymentId || row.order_payment_id === input.paymentId),
    );
    const sites = [];
    for (const row of targets) {
      const updated = await this.repo.setClientSiteStatusById(row.id, input.publish);
      sites.push(this.mapClientSite(updated ?? row));
    }
    return { sites };
  }

  /** True when the owner already has a website-subscription site, published or taken offline at a lapse. */
  async hasSubscriptionSite(userId: string): Promise<boolean> {
    const rows = await this.repo.listOwnerSitesWithOrder(userId);
    return rows.some((row) => isCustomDomainEligibleDeliverable(row.deliverable_id));
  }

  /** Caddy on-demand TLS `ask`: certificates are issued only for verified domains of published sites. */
  async isCustomDomainAllowed(rawHost: string): Promise<boolean> {
    const host = normalizeCustomDomain(rawHost);
    if (!host || isPlatformDomain(host)) return false;
    return Boolean(await this.repo.findLiveSiteByCustomDomain(customDomainHostAliases(host)));
  }

  async getClientSiteByDomain(rawHost: string) {
    const host = normalizeCustomDomain(rawHost);
    if (!host || isPlatformDomain(host)) throw new NotFoundError('Client public site');
    const site = await this.repo.findLiveSiteByCustomDomain(customDomainHostAliases(host));
    if (!site) throw new NotFoundError('Client public site');
    return this.mapClientSite(site);
  }

  /**
   * Website subscription paid month by month (PayPal order / bank transfer): a new month renews the buyer's
   * existing plan site — same slug, domain and pages — instead of building another one. Records the paid
   * period with its edit allowance and republishes a site taken offline at a lapse. Null = no site to renew.
   */
  async renewSubscriptionSite(input: { userId: string; paymentId: string; deliverableId: string; paidAt?: Date }) {
    const rows = await this.repo.listOwnerSubscriptionSites(input.userId);
    const site = pickRenewalSite(rows, input);
    if (!site?.project_id) return null;
    const recorded = await this.recordSubscriptionPayment(site.project_id, input.paymentId, input.paidAt ?? new Date(), {
      paymentId: site.order_payment_id,
      start: new Date(site.created_at),
    });
    const republished = site.status !== 'published';
    const row = republished ? ((await this.repo.setClientSiteStatusById(site.id, true)) ?? site) : site;
    const pages = Array.isArray(row.pages) ? (row.pages as Array<{ slug?: unknown }>) : [];
    return {
      site: {
        ...this.mapClientSite(row),
        projectId: site.project_id,
        deliverableId: site.deliverable_id ?? null,
        pageSlugs: pages.map((p) => (typeof p.slug === 'string' ? p.slug : '')).filter(Boolean),
      },
      period: recorded.period,
      paidThrough: recorded.state.paidThrough,
      alreadyRecorded: recorded.alreadyRecorded,
      republished,
    };
  }

  /** Records one paid month on the site's project (idempotent per payment); also used for the first month. */
  async recordSubscriptionPayment(
    projectId: string,
    paymentId: string,
    paidAt: Date,
    baseline?: { paymentId: string | null; start: Date },
  ): Promise<{ period: SubscriptionPeriod; state: { paidThrough: string }; alreadyRecorded: boolean }> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const raw = await this.repo.getProjectSubscriptionState(projectId);
      const next = applySubscriptionPayment(parseSubscriptionState(raw), { paymentId, paidAt, baseline });
      if (next.alreadyRecorded) return next;
      if (await this.repo.writeProjectSubscriptionState(projectId, raw, next.state)) return next;
    }
    throw new ConflictError('Website subscription period changed while recording a payment — retry');
  }

  async listMyShopOrders(userId: string, limit = 50) {
    const rows = await this.repo.listShopOrdersByOwner(userId, limit);
    return { orders: rows.map(mapShopOrderRow) };
  }

  async listSiteShopOrders(userId: string, slug: string, limit = 50) {
    const rows = await this.repo.listShopOrdersBySite(slug, userId, limit);
    return { orders: rows.map(mapShopOrderRow) };
  }

  async placeShopOrder(slug: string, body: ClientSiteShopOrderDtoType) {
    const site = await this.repo.getPublishedClientSite(slug);
    if (!site || site.site_type !== 'ecommerce') {
      throw new NotFoundError('E-commerce site');
    }

    const settings = shopSettingsFromBranding(site.branding);
    const pricedItems = priceShopItemsFromCatalog(site.branding, body.items);
    const totals = computeShopOrderTotals(pricedItems, settings);

    const paymentReference = `SHOP-${slug.slice(0, 8).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
    const order = await this.repo.createShopOrder({
      siteId: site.id,
      ownerUserId: site.owner_user_id,
      buyerName: body.buyerName,
      buyerEmail: body.buyerEmail,
      buyerPhone: body.buyerPhone ?? null,
      items: pricedItems,
      totalEur: totals.totalEur,
      subtotalEur: totals.subtotalEur,
      taxEur: totals.taxEur,
      shippingEur: totals.shippingEur,
      taxRatePercent: totals.taxRatePercent,
      totals: { ...totals },
      paymentReference,
      notes: body.notes ?? null,
    });

    // Decrement per-SKU stock on the live catalog (simple inventory).
    try {
      const branding =
        site.branding && typeof site.branding === 'object'
          ? (site.branding as Record<string, unknown>)
          : {};
      const nextBranding = decrementCatalogStock(
        branding,
        pricedItems.map((i) => ({ id: i.id, quantity: i.quantity })),
      );
      await this.repo.updateSiteBranding(site.id, nextBranding);
    } catch {
      /* non-fatal — order already recorded */
    }

    const nameParts = body.buyerName.trim().split(/\s+/);
    try {
      await this.crm.createContact(site.owner_user_id, {
        firstName: nameParts[0] ?? 'Shop',
        lastName: nameParts.slice(1).join(' ') || 'Customer',
        email: body.buyerEmail,
        phone: body.buyerPhone,
        status: 'prospect',
        source: `shop:${slug}`,
        tags: ['shop-order', slug],
        notes: `Order ${paymentReference} — EUR ${totals.totalEur.toFixed(2)} (subtotal ${totals.subtotalEur.toFixed(2)} + tax ${totals.taxEur.toFixed(2)} + shipping ${totals.shippingEur.toFixed(2)})`,
        customFields: {
          orderId: order.id,
          paymentReference,
          totals,
          items: pricedItems,
        },
      });
    } catch {
      /* non-fatal */
    }

    try {
      const { NotificationsService } = await import(
        '../../notifications/service/notifications.service'
      );
      const notifications = new NotificationsService();
      await notifications.createNotification({
        userId: site.owner_user_id,
        type: 'shop_order',
        title: `New shop order — ${paymentReference}`,
        message: `${body.buyerName} ordered EUR ${totals.totalEur.toFixed(2)} on ${site.title}`,
        actionUrl: '/dashboard/deliveries',
        metadata: {
          orderId: order.id,
          paymentReference,
          siteSlug: slug,
          totalEur: totals.totalEur,
          buyerEmail: body.buyerEmail,
        },
      });
    } catch {
      /* non-fatal */
    }

    const stripeReady = isOptionalProviderEnabled('stripe');
    const bank = bankTransferInstructions(order.payment_reference);

    if (stripeReady) {
      try {
        const { PaymentsService } = await import('../../payments/service/payments.service');
        const payments = new PaymentsService();
        const checkout = await payments.createShopCheckoutSession({
          orderId: order.id,
          siteSlug: slug,
          siteTitle: site.title,
          ownerUserId: site.owner_user_id,
          buyerEmail: body.buyerEmail,
          buyerName: body.buyerName,
          items: [
            ...pricedItems.map((i) => ({
              name: i.name,
              priceEur: i.priceEur,
              quantity: i.quantity,
            })),
            ...(totals.taxEur > 0
              ? [{ name: `Tax (${totals.taxRatePercent}%)`, priceEur: totals.taxEur, quantity: 1 }]
              : []),
            ...(totals.shippingEur > 0
              ? [{ name: 'Shipping', priceEur: totals.shippingEur, quantity: 1 }]
              : []),
          ],
          totalEur: totals.totalEur,
        });
        if (checkout.sessionId) {
          await this.repo.updateShopOrderStripe(order.id, checkout.sessionId);
        }
        return {
          orderId: order.id,
          paymentReference: order.payment_reference,
          totalEur: totals.totalEur,
          subtotalEur: totals.subtotalEur,
          taxEur: totals.taxEur,
          shippingEur: totals.shippingEur,
          taxRatePercent: totals.taxRatePercent,
          currency: totals.currency,
          status: order.status,
          paymentMethod: 'stripe',
          checkoutUrl: checkout.url,
          bankTransfer: bank,
          instructions: 'Redirecting to secure card checkout (Stripe TEST/LIVE keys as configured). Bank transfer remains available with the payment reference.',
        };
      } catch {
        /* fall through to manual bank transfer */
      }
    }

    return {
      orderId: order.id,
      paymentReference: order.payment_reference,
      totalEur: totals.totalEur,
      subtotalEur: totals.subtotalEur,
      taxEur: totals.taxEur,
      shippingEur: totals.shippingEur,
      taxRatePercent: totals.taxRatePercent,
      currency: totals.currency,
      status: order.status,
      ...bank,
    };
  }

  private mapClientSite(row: import('../repository/public-site.repository').ClientPublicSiteRow) {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      tagline: row.tagline,
      siteType: row.site_type,
      branding: row.branding,
      pages: row.pages,
      status: row.status,
      publishedAt: row.published_at,
      customDomain: row.custom_domain,
      customDomainVerified: Boolean(row.custom_domain && row.custom_domain_verified_at),
      publicUrl: `/sites/${row.slug}`,
    };
  }
}

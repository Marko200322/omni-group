import { config } from '../../../../config';
import { getDeliverable } from '../deliverable-catalog';
import {
  DeliverableContentGeneratorService,
  isPlaceholderBrand,
  resolveClientBrandName,
} from '../../service/deliverable-content-generator.service';
import { DeliverableDocumentGeneratorService } from '../../service/deliverable-document-generator.service';
import { ProductFactoryService } from '../../../product-factory/service/product-factory.service';
import { resolveVerticalDeliveryPack } from '../../../autonomy-loop/lib/vertical-delivery-resolver';
import {
  normalizeCategorySlug,
  resolveVerticalSlug,
} from '../../../../shared/industry/industry-catalog';
import { getIndustryCategory } from '../category-pricing';
import logger from '../../../../utils/logger';
import {
  buildDocumentQualityMetadata,
  persistDeliverablePdf,
  persistMarkdownBundle,
} from './artifact-helpers';
import {
  attachServiceAndCommercialCompanion,
  mergeServiceCompanion,
} from './commercial-companion';
import type { DeliverableFulfillmentHandler, FulfillmentContext, FulfillmentResult } from './types';
import { resolveCustomDomainDnsTarget } from '../../../public-site/lib/custom-domain';

const CUSTOM_DOMAIN_CONNECT_PATH = '/dashboard/deliveries';

const content = new DeliverableContentGeneratorService();
const docs = new DeliverableDocumentGeneratorService();
const factory = new ProductFactoryService();

const OMNI_CHROME_HTML_RE =
  /ask\s*omi\b|powered by omni|omni group tech(?!\s+intake)|omnigrouptech\.com\/(login|pricing|products|register)\b/i;

function verticalContext(industryCategory?: string | null) {
  const raw =
    industryCategory?.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-') || 'professional';
  const resolved = resolveVerticalSlug(raw);
  if (resolved) {
    return resolveVerticalDeliveryPack({
      slug: resolved.verticalSlug,
      category: resolved.category,
      subtype: resolved.subtype,
      name: resolved.name,
    });
  }
  const category = normalizeCategorySlug(raw);
  const meta = getIndustryCategory(category);
  return resolveVerticalDeliveryPack({
    slug: meta?.slug ?? category,
    category: meta?.slug ?? category,
    subtype: null,
    name: meta?.name ?? category.replace(/_/g, ' '),
  });
}

function absoluteSiteUrl(publicUrl: string): string {
  const base = String(config.app.webUrl || config.app.url || 'https://omnigrouptech.com').replace(/\/+$/, '');
  if (publicUrl.startsWith('http')) return publicUrl;
  return `${base}${publicUrl.startsWith('/') ? '' : '/'}${publicUrl}`;
}

function extractHtmlTitle(html: string): string {
  const m = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  return (m?.[1] ?? '').replace(/\s+/g, ' ').trim();
}

async function assertSiteLive(absoluteUrl: string): Promise<{
  ok: boolean;
  status: number;
  bytes: number;
  detectedTitle: string;
  omniChrome: boolean;
  snippet: string;
}> {
  try {
    const res = await fetch(absoluteUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
      headers: { Accept: 'text/html' },
    });
    const text = await res.text();
    const bytes = Buffer.byteLength(text, 'utf8');
    const detectedTitle = extractHtmlTitle(text);
    // Judge visible page text only — ignore scripts, styles, comments, and tag attributes
    // (Next.js/RSC payloads and prefetch links can embed omnigrouptech.com URLs in markup).
    const bodyMatch = text.match(/<body[^>]*>([\s\S]*)<\/body>/i);
    const rawBody = bodyMatch?.[1] ?? text;
    const visible = rawBody
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/?[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const snippet = visible.slice(0, 4000);
    const titleLooksPlaceholder =
      isPlaceholderBrand(detectedTitle) ||
      /system\s*admin/i.test(detectedTitle) ||
      /omni\s*group/i.test(detectedTitle);
    const omniChrome = OMNI_CHROME_HTML_RE.test(snippet) || titleLooksPlaceholder;
    return {
      ok: res.status === 200 && bytes >= 800,
      status: res.status,
      bytes,
      detectedTitle,
      omniChrome,
      snippet: snippet.slice(0, 500),
    };
  } catch (err) {
    logger.warn('Site live probe failed', {
      absoluteUrl,
      error: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, status: 0, bytes: 0, detectedTitle: '', omniChrome: false, snippet: '' };
  }
}

export const websiteFulfillmentHandler: DeliverableFulfillmentHandler = {
  ids: ['landing', 'website-business', 'website-ecommerce', 'website-subscription'] as const,

  async fulfill(ctx: FulfillmentContext): Promise<FulfillmentResult> {
    const deliverable = getDeliverable(ctx.deliverableId)!;
    const pack = verticalContext(ctx.industryCategory);
    const brandTitle = resolveClientBrandName({
      clientName: ctx.clientName,
      // Never use SKU/catalog names as the client brand.
      title: null,
      industryCategory: ctx.industryCategory,
      verticalPack: pack,
    });
    const baseSlug =
      brandTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'site';
    const slug = `${baseSlug}-${ctx.paymentId.replace(/-/g, '').slice(0, 12)}-${Date.now().toString(36)}`.slice(
      0,
      128,
    );

    const brief = await content.generateProjectBrief({
      deliverableId: ctx.deliverableId,
      clientName: brandTitle,
      industryCategory: ctx.industryCategory,
      verticalPack: pack,
      generationHints: ctx.generationHints,
    });

    const pipeline = await factory.runAutomatedClientOrder({
      userId: ctx.userId,
      paymentId: ctx.paymentId,
      deliverableId: ctx.deliverableId,
      slug,
      name: brandTitle,
      description: brief,
      clientName: brandTitle,
      clientEmail: ctx.clientEmail ?? null,
      industryCategory: ctx.industryCategory ?? null,
      publishSite: true,
      verticalPack: pack,
      generationHints: ctx.generationHints,
    });

    const publicUrl = (pipeline.publicUrl as string) ?? null;
    if (!publicUrl?.trim()) {
      throw new Error('Website fulfillment published without publicUrl');
    }
    const abs = absoluteSiteUrl(publicUrl);
    const live = await assertSiteLive(abs);
    if (!live.ok) {
      throw new Error(
        `Published site not reachable (http=${live.status}, bytes=${live.bytes}): ${abs}`,
      );
    }
    if (live.omniChrome || isPlaceholderBrand(brandTitle)) {
      throw new Error(
        `Published site rejected: Omni chrome / System Admin brand detected (title=${live.detectedTitle || brandTitle})`,
      );
    }

    const pageCount = (pipeline.pageCount as number) ?? null;
    const catalog = pipeline.ecommerceCatalog ?? null;
    const catalogCount = Array.isArray(catalog) ? catalog.length : null;
    const contentQuality = pipeline.contentQuality as
      | { ok?: boolean; thinPages?: string[]; omniChrome?: boolean; brandInHome?: boolean }
      | null
      | undefined;
    const hasShopPage = Boolean(
      pipeline.hasShopPage === true ||
        (Array.isArray(pipeline.pageSlugs) &&
          (pipeline.pageSlugs as string[]).some((s) => /shop/i.test(String(s)))),
    );
    const catalogVisible =
      ctx.deliverableId === 'website-ecommerce' ? Boolean(catalogCount && catalogCount >= 4) : false;

    if (contentQuality && contentQuality.ok === false) {
      throw new Error(
        `Site content quality failed (thin=${(contentQuality.thinPages ?? []).join(',') || 'n/a'}, brandInHome=${contentQuality.brandInHome}, omniChrome=${contentQuality.omniChrome})`,
      );
    }

    if (ctx.deliverableId === 'website-ecommerce') {
      if (!hasShopPage) {
        throw new Error('E-commerce fulfillment missing shop page');
      }
      if (!catalogVisible) {
        throw new Error('E-commerce fulfillment missing visible catalog (need 4+ products)');
      }
    }

    const isSubscription = ctx.deliverableId === 'website-subscription';
    const dnsTarget = isSubscription ? await resolveCustomDomainDnsTarget() : null;

    const doc = await docs.generateSiteDeliveryPack({
      deliverableId: ctx.deliverableId,
      clientName: brandTitle,
      industryCategory: ctx.industryCategory,
      publicUrl,
      absoluteUrl: abs,
      pageCount,
      catalogCount,
      generationHints: ctx.generationHints,
      ...(dnsTarget
        ? { customDomain: { dnsTarget, connectPath: CUSTOM_DOMAIN_CONNECT_PATH } }
        : {}),
    });
    const pdf = await persistDeliverablePdf({
      ctx,
      doc,
      artifactType: 'site_delivery_pack',
      filename: `${ctx.deliverableId}-delivery.pdf`,
    });
    const enriched = pdf.doc;
    const md = await persistMarkdownBundle({
      ctx,
      doc: enriched,
      artifactType: 'site_delivery_pack_md',
    });
    const docMeta = buildDocumentQualityMetadata(enriched, ctx, {
      pdfBytes: pdf.pdfBytes,
      pdfPageCount: pdf.pdfPageCount,
    });
    const substanceFailed = docMeta.documentSubstanceOk === false;

    let result: FulfillmentResult = {
      projectId: pipeline.projectId as string,
      publicUrl,
      artifacts: [pdf.artifact, md],
      status: substanceFailed ? 'partial' : 'completed',
      metadata: {
        ...docMeta,
        ...(substanceFailed ? { reason: 'document_substance_below_threshold' } : {}),
        verticalSlug: pack.verticalSlug,
        keywords: pack.keywords,
        qualityGates: pack.qualityGates,
        pageCount,
        pageSlugs: pipeline.pageSlugs ?? null,
        contentQuality: contentQuality ?? null,
        siteContentOk: contentQuality?.ok !== false,
        ecommerceCatalog: catalog,
        hasShopPage: ctx.deliverableId === 'website-ecommerce' ? hasShopPage : undefined,
        catalogVisible: ctx.deliverableId === 'website-ecommerce' ? catalogVisible : undefined,
        siteTitle: brandTitle,
        brandTitle,
        ecommerceScope: ctx.deliverableId === 'website-ecommerce' ? 'complete' : undefined,
        ecommerceHonesty: ctx.deliverableId === 'website-ecommerce' ? true : undefined,
        ecommerceHonestyNote:
          ctx.deliverableId === 'website-ecommerce'
            ? 'Complete sellable storefront: industry catalog, cart, inventory, tax/shipping settings, bank-transfer orders; Stripe TEST when platform keys configured. EXTERNAL CONFIGURATION REQUIRED for Stripe LIVE / Connect.'
            : undefined,
        claimsFullMerchantStore: false,
        ...(dnsTarget
          ? {
              customDomainSetup: {
                dnsTarget: dnsTarget.hostname,
                dnsIpv4: dnsTarget.ipv4,
                recordsInDoc: true,
                connectPath: CUSTOM_DOMAIN_CONNECT_PATH,
                domainVerified: false,
                domainLive: false,
              },
            }
          : {}),
        liveProbe: {
          url: abs,
          status: live.status,
          bytes: live.bytes,
          ok: true,
          detectedTitle: live.detectedTitle,
          omniChrome: live.omniChrome,
          snippet: live.snippet,
        },
      },
    };

    // High-ticket site SKUs must ship service companion (kickoff + commercial pack + portal),
    // not live URL + PDF alone — justifies €2k+ list prices (F-14).
    if (
      !substanceFailed &&
      (ctx.deliverableId === 'website-business' || ctx.deliverableId === 'website-ecommerce')
    ) {
      const companion = await attachServiceAndCommercialCompanion(ctx, result);
      result = mergeServiceCompanion(result, companion);
    }
    if (!substanceFailed && isSubscription) {
      const companion = await attachServiceAndCommercialCompanion(ctx, result, {
        slaHours: 24,
        responseTargetLine: 'Response target: 24 hours for edit requests (up to 1 hour of edits per month)',
      });
      result = mergeServiceCompanion(result, companion);
    }

    return result;
  },
};

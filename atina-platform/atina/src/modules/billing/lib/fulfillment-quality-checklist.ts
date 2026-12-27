import { getDeliverable } from './deliverable-catalog';
import { getAcceptanceContract } from './deliverable-acceptance-contract';
import {
  documentSubstancePasses,
  pdfSubstancePasses,
  substanceThresholdFor,
  type DocumentQualityMetrics,
  type PdfQualityMetrics,
} from './deliverable-handlers/artifact-helpers';
import { expectedBundleStepIds } from './deliverable-handlers/bundle-steps';
import {
  hasCommercialCompanionArtifact,
  SERVICE_COMPANION_IDS,
} from './deliverable-handlers/commercial-companion';
import { resolveBaseDeliverableId } from './industry-package-id';
import { MIN_PROBLEMS_COVERED } from './package-industry-problems';
import { isPlaceholderBrand } from '../service/deliverable-content-generator.service';
import { scanArtifactsForClientHygiene } from './client-text-hygiene';
import { CARE_PLAN_MIN_MONTHLY_EUR, type CarePlanScope } from './package-maintenance-tiers';
import type { FulfillmentResult } from './deliverable-handlers/types';
import {
  CONTENT_PACK_ARTICLES,
  CONTENT_PACK_GBP_POSTS,
  CONTENT_PACK_MIN_ARTICLE_WORDS,
  CONTENT_PACK_SOCIAL_POSTS,
} from './content-pack';

export type ChecklistItemResult = {
  id: string;
  passed: boolean;
  message: string;
};

export type FulfillmentChecklistResult = {
  passed: boolean;
  score: number;
  items: ChecklistItemResult[];
};

const WEBSITE_IDS = new Set([
  'landing',
  'website-business',
  'website-ecommerce',
  'bundle-portal-presence',
  'bundle-sales-launch',
  'website-subscription',
]);

/** Packages that must ship a live URL (incl. white-label landing). */
const LIVE_URL_IDS = new Set([...WEBSITE_IDS, 'white-label-setup']);

const PDF_CATALOG_IDS = new Set([
  'audit',
  'workflow-design',
  'integration',
  'setup-quick',
  'setup-full',
  'setup-custom',
  'support-priority',
  'support-dedicated',
  'lead-gen-retainer',
  'ai-support-retainer',
  'vertical-package',
  'white-label-setup',
  'sales-enablement',
  'custom-software',
  'bundle-portal-presence',
  'bundle-sales-launch',
  'bundle-ops-clarity',
  'landing',
  'website-business',
  'website-ecommerce',
  'seo-audit',
  'email-marketing',
  'reputation-management',
  'custom-scoped',
  'custom-combo',
  'content-pack',
  'website-subscription',
  'accessibility-audit',
  'local-growth',
  'local-growth-plus',
]);

/** Consulting / doc / site-handoff packs with minimum PDF+markdown body floors. */
const DOC_SUBSTANCE_IDS = new Set([
  'audit',
  'workflow-design',
  'integration',
  'custom-scoped',
  'setup-quick',
  'setup-full',
  'setup-custom',
  'sales-enablement',
  'custom-software',
  'bundle-ops-clarity',
  'white-label-setup',
  'vertical-package',
  'landing',
  'website-business',
  'website-ecommerce',
  'seo-audit',
  'email-marketing',
  'reputation-management',
  'content-pack',
  'website-subscription',
  'accessibility-audit',
  'local-growth',
  'local-growth-plus',
]);

const OMNI_CHROME_HTML_RE =
  /ask\s*omi|omni\s*group\s*tech|client\s*site|digital\s*presence\s*—|powered by omni/i;

function hasPdfArtifact(result: FulfillmentResult): boolean {
  return result.artifacts.some((a) => a.filename.toLowerCase().endsWith('.pdf'));
}

function hasMarkdownArtifact(result: FulfillmentResult): boolean {
  return result.artifacts.some((a) => a.filename.toLowerCase().endsWith('.md'));
}

const MODULE_BOOTSTRAP_IDS = new Set([
  'vertical-package',
  'lead-gen-retainer',
  'ai-support-retainer',
  'setup-full',
  'setup-custom',
  'email-marketing',
  'reputation-management',
]);

const SETUP_IDS = new Set(['setup-quick', 'setup-full', 'setup-custom', 'bundle-portal-presence']);

function crmBootstrapOk(result: FulfillmentResult): boolean {
  const crm = result.metadata?.crmBootstrap as {
    importedLeads?: number;
    labeledDemo?: boolean;
    sampleKind?: string;
  } | undefined;
  // Require real seeded leads — modulesActivated / portalReady alone must not pass.
  if (!crm || Number(crm.importedLeads ?? 0) <= 0) return false;
  if (crm.labeledDemo === false) return false;
  return true;
}

function kickoffTicketOk(result: FulfillmentResult): boolean {
  const id = result.metadata?.kickoffTicketId;
  return typeof id === 'string' && id.trim().length > 0;
}

function commercialInvoiceOk(result: FulfillmentResult): boolean {
  if (result.metadata?.invoiceLinked === true) {
    const inv = result.metadata?.commercialInvoice as
      | { invoiceId?: string; invoiceNumber?: string | null }
      | null
      | undefined;
    if (inv && (inv.invoiceId?.trim() || inv.invoiceNumber?.trim())) return true;
  }
  const inv = result.metadata?.commercialInvoice as
    | { invoiceId?: string; invoiceNumber?: string | null }
    | null
    | undefined;
  if (inv && (typeof inv.invoiceId === 'string' && inv.invoiceId.trim())) return true;
  const invoiceId = result.metadata?.invoiceId;
  const invoiceNumber = result.metadata?.invoiceNumber;
  return (
    (typeof invoiceId === 'string' && invoiceId.trim().length > 0) ||
    (typeof invoiceNumber === 'string' && invoiceNumber.trim().length > 0)
  );
}

function serviceCompanionOk(result: FulfillmentResult): boolean {
  return (
    kickoffTicketOk(result) &&
    Boolean(result.projectId?.trim()) &&
    hasCommercialCompanionArtifact(result) &&
    result.metadata?.serviceCompanion === true
  );
}

/** Product/service must exist — PDF alone is never enough. */
function productOrServicePresent(baseId: string, result: FulfillmentResult): boolean {
  if (LIVE_URL_IDS.has(baseId)) return Boolean(result.publicUrl?.trim());
  if (SETUP_IDS.has(baseId)) {
    return Boolean(result.projectId?.trim()) && portalEntitlementsOk(result, baseId === 'setup-quick' || baseId === 'bundle-portal-presence');
  }
  if (
    baseId === 'support-priority' ||
    baseId === 'support-dedicated' ||
    baseId === 'lead-gen-retainer' ||
    baseId === 'ai-support-retainer' ||
    baseId === 'vertical-package' ||
    baseId === 'email-marketing' ||
    baseId === 'reputation-management'
  ) {
    return Boolean(result.projectId?.trim()) && kickoffTicketOk(result);
  }
  if (baseId === 'custom-software') {
    return (
      Boolean(result.projectId?.trim()) &&
      result.artifacts.some(
        (a) =>
          a.type === 'software_scaffold' ||
          /\.tar\.gz$/i.test(a.filename) ||
          /\.zip$/i.test(a.filename),
      )
    );
  }
  if (SERVICE_COMPANION_IDS.has(baseId)) {
    return serviceCompanionOk(result);
  }
  if (baseId === 'content-pack') {
    return contentPackFilesOk(result) && Boolean(result.projectId?.trim()) && kickoffTicketOk(result);
  }
  return (
    Boolean(result.publicUrl?.trim()) ||
    Boolean(result.projectId?.trim()) ||
    kickoffTicketOk(result) ||
    modulesOk(result)
  );
}

type ContentPackMeta = {
  articleCount?: number;
  socialPostCount?: number;
  gbpPostCount?: number;
  minArticleWords?: number;
  freshTopics?: boolean;
};

function contentPackMeta(result: FulfillmentResult): ContentPackMeta | undefined {
  return result.metadata?.contentPack as ContentPackMeta | undefined;
}

function contentPackItemsOk(result: FulfillmentResult): boolean {
  const meta = contentPackMeta(result);
  return (
    meta?.articleCount === CONTENT_PACK_ARTICLES &&
    meta.socialPostCount === CONTENT_PACK_SOCIAL_POSTS &&
    meta.gbpPostCount === CONTENT_PACK_GBP_POSTS &&
    Number(meta.minArticleWords ?? 0) >= CONTENT_PACK_MIN_ARTICLE_WORDS
  );
}

/** The articles and posts are the product; the PDF only collects them. */
function contentPackFilesOk(result: FulfillmentResult): boolean {
  const articles = result.artifacts.filter((a) => a.type === 'content_pack_article' && a.filename.endsWith('.md'));
  const posts = result.artifacts.some((a) => a.type === 'content_pack_posts' && a.filename.endsWith('.csv'));
  const calendar = result.artifacts.some((a) => a.type === 'content_pack_calendar' && a.filename.endsWith('.csv'));
  return articles.length === CONTENT_PACK_ARTICLES && posts && calendar;
}

function modulesOk(result: FulfillmentResult): boolean {
  const automation = result.metadata?.automationHonesty as
    | { automationConnected?: boolean; status?: string }
    | undefined;
  if (automation?.automationConnected === true) return false;
  if (
    automation &&
    automation.status &&
    automation.status !== 'MODULE_ENABLED_NOT_CONNECTED'
  ) {
    return false;
  }
  const mods = result.metadata?.modulesActivated;
  if (Array.isArray(mods) && mods.length > 0) return true;
  // portalReady alone is insufficient (anti task-theater / flag-only completion).
  if (result.metadata?.portalReady === true && !(Array.isArray(mods) && mods.length > 0)) {
    return false;
  }
  if (result.metadata?.aiSupportSetup) return true;
  return false;
}

function portalEntitlementsOk(result: FulfillmentResult, requireQuickThickness = false): boolean {
  const mods = Array.isArray(result.metadata?.modulesActivated)
    ? (result.metadata.modulesActivated as string[])
    : [];
  const entitlements = result.metadata?.portalEntitlements as
    | {
        entitlementSource?: string;
        userModulesGranted?: string[];
        billingAccess?: boolean;
        notificationSeeded?: boolean;
        portalReady?: boolean;
        onboardingTasksSeeded?: boolean;
      }
    | undefined;
  const granted = entitlements?.userModulesGranted ?? [];
  const hasCore =
    (mods.includes('notifications') || granted.includes('notifications')) &&
    (mods.includes('billing') || granted.includes('billing'));
  if (!hasCore) return false;
  // portalReady flag alone is never enough.
  if (!entitlements) return false;
  const base =
    entitlements.entitlementSource === 'user_modules+org' &&
    entitlements.billingAccess === true &&
    entitlements.notificationSeeded === true &&
    granted.includes('notifications') &&
    granted.includes('billing');
  if (!base) return false;
  if (requireQuickThickness) {
    const hasCrm = mods.includes('crm') || granted.includes('crm');
    if (!hasCrm) return false;
    if (entitlements.onboardingTasksSeeded !== true) return false;
  }
  return true;
}

function productionManifestOk(result: FulfillmentResult): boolean {
  const hasArtifact = result.artifacts.some(
    (a) => a.type === 'production_deploy_manifest' || a.filename.includes('production-deploy'),
  );
  if (!hasArtifact) return false;
  const honesty = result.metadata?.deployHonesty as
    | {
        sslProvisioned?: boolean;
        domainConfigured?: boolean;
        runbookExecutable?: boolean;
      }
    | undefined;
  const prep = result.metadata?.deployPrep as
    | { skipped?: boolean; sslProvisioned?: boolean; domainConfigured?: boolean }
    | undefined;
  // Fail if SSL/domain falsely claimed done (especially when deploy prep skipped).
  if (honesty?.sslProvisioned === true || honesty?.domainConfigured === true) return false;
  if (prep?.sslProvisioned === true || prep?.domainConfigured === true) return false;
  if (prep?.skipped === true) {
    // ssl/domain already proven not claimed true above
    return honesty?.runbookExecutable === true;
  }
  // Require honesty metadata so skipped-deploy theater cannot pass via artifact filename alone.
  return honesty?.runbookExecutable === true;
}

function docSubstanceOk(deliverableId: string, result: FulfillmentResult): boolean {
  const threshold = substanceThresholdFor(deliverableId);
  if (!threshold) return true;
  const quality = result.metadata?.documentQuality as DocumentQualityMetrics | undefined;
  // Require measurable metrics — a lone boolean flag is not enough (anti-stub).
  if (!quality) return false;
  if (!documentSubstancePasses(quality, threshold)) return false;
  // Thin downloadable PDFs must fail even when markdown body metrics look fine.
  if (threshold.minPdfBytes != null || threshold.minPdfPages != null) {
    const pdfBytes = Number(result.metadata?.pdfBytes ?? 0);
    const pdfPageCount = Number(result.metadata?.pdfPageCount ?? 0);
    const pdf: PdfQualityMetrics = { pdfBytes, pdfPageCount };
    if (!pdfSubstancePasses(pdf, threshold)) return false;
  }
  return true;
}

function liveProbeMeta(result: FulfillmentResult): {
  ok?: boolean;
  status?: number;
  bytes?: number;
  detectedTitle?: string;
  omniChrome?: boolean;
  snippet?: string;
} | undefined {
  return result.metadata?.liveProbe as
    | {
        ok?: boolean;
        status?: number;
        bytes?: number;
        detectedTitle?: string;
        omniChrome?: boolean;
        snippet?: string;
      }
    | undefined;
}

function omniChromeDetected(result: FulfillmentResult): boolean {
  const live = liveProbeMeta(result);
  if (live?.omniChrome === true) return true;
  if (live?.snippet && OMNI_CHROME_HTML_RE.test(live.snippet)) return true;

  const titles = [
    result.metadata?.siteTitle,
    result.metadata?.brandTitle,
    live?.detectedTitle,
  ]
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean);

  if (titles.some((t) => isPlaceholderBrand(t))) return true;

  const publicUrl = result.publicUrl?.toLowerCase() ?? '';
  if (/\/sites\/system-admin/.test(publicUrl)) return true;

  return false;
}

function subscriptionRenewalOk(result: FulfillmentResult): boolean {
  const renewal = result.metadata?.subscriptionRenewal as { siteReused?: boolean; siteSlug?: string } | undefined;
  const period = result.metadata?.subscriptionPeriod as
    | { periodStart?: string; periodEnd?: string; editMinutes?: number }
    | undefined;
  if (renewal?.siteReused !== true || !renewal.siteSlug?.trim()) return false;
  if (!result.publicUrl?.endsWith(`/sites/${renewal.siteSlug}`)) return false;
  const start = Date.parse(period?.periodStart ?? '');
  const end = Date.parse(period?.periodEnd ?? '');
  return Number.isFinite(start) && Number.isFinite(end) && end > start && Number(period?.editMinutes) > 0;
}

function customDomainSetupOk(result: FulfillmentResult): boolean {
  const setup = result.metadata?.customDomainSetup as
    | { dnsTarget?: string; recordsInDoc?: boolean; connectPath?: string; domainVerified?: boolean; domainLive?: boolean }
    | undefined;
  if (!setup?.dnsTarget?.trim() || !setup.connectPath?.trim() || setup.recordsInDoc !== true) return false;
  return setup.domainLive !== true || setup.domainVerified === true;
}

function ecommerceHonestyOk(result: FulfillmentResult): boolean {
  if (result.metadata?.claimsFullMerchantStore === true) return false;
  const scope = String(result.metadata?.ecommerceScope ?? '').toLowerCase();
  // Accept complete/storefront (preferred) and legacy hybrid/demo markers during transition.
  if (
    scope === 'complete' ||
    scope === 'storefront' ||
    scope === 'hybrid' ||
    scope === 'demo' ||
    scope === 'demo_catalog'
  ) {
    return true;
  }
  if (result.metadata?.ecommerceHonestyNote) return true;
  if (result.metadata?.ecommerceHonesty === true) return true;
  return false;
}

/** Deterministic package promise checks — aligned with deliverable-acceptance-contract. */
export function runFulfillmentQualityChecklist(
  deliverableId: string,
  result: FulfillmentResult,
): FulfillmentChecklistResult {
  const baseId = resolveBaseDeliverableId(deliverableId);
  const deliverable = getDeliverable(deliverableId) ?? getDeliverable(baseId);
  const contract = getAcceptanceContract(baseId);
  const items: ChecklistItemResult[] = [];

  items.push({
    id: 'status_completed',
    passed: result.status === 'completed',
    message:
      result.status === 'completed'
        ? 'Fulfillment status is completed'
        : `Expected completed status, got ${result.status}`,
  });

  // Commercial proof: paid invoice/receipt must be linked so clients see seriousness in Billing.
  {
    const ok = commercialInvoiceOk(result);
    const inv = result.metadata?.commercialInvoice as
      | { invoiceNumber?: string | null; invoiceId?: string }
      | undefined;
    items.push({
      id: 'commercial_invoice_linked',
      passed: ok,
      message: ok
        ? `Invoice/receipt linked (${inv?.invoiceNumber ?? inv?.invoiceId ?? result.metadata?.invoiceNumber ?? 'ok'}) — visible in Billing`
        : 'Package requires a paid invoice or payment_receipt linked to this payment (Billing) — docs alone are not commercial delivery',
    });
  }

  // Product/service present — documents may accompany but never replace.
  {
    const ok = productOrServicePresent(baseId, result);
    items.push({
      id: 'product_or_service_present',
      passed: ok,
      message: ok
        ? 'Non-document product/service proof present (URL, portal, ticket, scaffold, or service companion)'
        : 'Package must deliver a product or service — PDF/MD alone is rejected',
    });
  }

  if (SERVICE_COMPANION_IDS.has(baseId)) {
    const ok = serviceCompanionOk(result);
    items.push({
      id: 'service_companion',
      passed: ok,
      message: ok
        ? `Service companion delivered (project=${result.projectId}, ticket=${String(result.metadata?.kickoffTicketId)}, commercial pack)`
        : 'Document-primary packages require service companion: workspace project + kickoff ticket + commercial-delivery-pack.md (docs accompany service)',
    });
  }

  // Gate: every sellable package must list/cover ≥5 concrete problems in fulfillment
  // metadata AND embed them in MD/PDF artifacts. Catalog depth alone must NOT pass
  // (industry packages included — fail-closed).
  {
    const metaProblems = Array.isArray(result.metadata?.problemsCovered)
      ? (result.metadata!.problemsCovered as unknown[]).filter(
          (p): p is string => typeof p === 'string' && p.trim().length >= 8,
        )
      : [];
    const declaredRaw = result.metadata?.problemsCoveredCount ?? result.metadata?.problemsListed;
    const declaredCount = Number(declaredRaw);
    // Count from fulfillment metadata only — never inflate via catalog problemsSolved.
    // Declared count without a real array is treated as 0 (anti theater).
    const problemsCoveredCount =
      metaProblems.length > 0
        ? Number.isFinite(declaredCount)
          ? Math.min(declaredCount, metaProblems.length)
          : metaProblems.length
        : 0;
    const countOk = problemsCoveredCount >= MIN_PROBLEMS_COVERED;
    // Embedding must be proven via artifact-helpers (MD/PDF section), not by array length alone.
    const embedded = result.metadata?.problemsEmbeddedInDoc === true;
    const passed = countOk && embedded;
    items.push({
      id: 'min_problems_covered',
      passed,
      message: passed
        ? `Problems listed/covered: ${problemsCoveredCount} embedded in MD/PDF (min ${MIN_PROBLEMS_COVERED})`
        : `Package must list and embed ≥${MIN_PROBLEMS_COVERED} problems in MD/PDF artifacts (got problemsCoveredCount=${problemsCoveredCount}, problemsEmbeddedInDoc=${embedded})`,
    });
  }

  if (LIVE_URL_IDS.has(baseId)) {
    items.push({
      id: 'public_url',
      passed: Boolean(result.publicUrl?.trim()),
      message: result.publicUrl?.trim()
        ? `Live site URL: ${result.publicUrl}`
        : 'Website deliverable requires a published public URL',
    });
    if (baseId === 'website-ecommerce') {
      const catalog = result.metadata?.ecommerceCatalog;
      const count = Array.isArray(catalog) ? catalog.length : 0;
      items.push({
        id: 'ecommerce_catalog',
        passed: count >= 4,
        message:
          count >= 4
            ? `E-commerce catalog has ${count} products`
            : 'E-commerce package requires catalog metadata with at least 4 products',
      });
      const hasShop =
        result.metadata?.hasShopPage === true ||
        (Array.isArray(result.metadata?.pageSlugs) &&
          (result.metadata.pageSlugs as string[]).some((s) => /shop/i.test(String(s))));
      items.push({
        id: 'ecommerce_shop_page',
        passed: Boolean(hasShop),
        message: hasShop
          ? 'Shop page present on storefront'
          : 'E-commerce package requires a visible shop page',
      });
      const catalogVisible =
        count >= 4 && result.metadata?.catalogVisible !== false && result.metadata?.catalogVisible !== 0;
      items.push({
        id: 'ecommerce_catalog_visible',
        passed: Boolean(catalogVisible),
        message: catalogVisible
          ? 'Catalog marked visible on storefront'
          : 'E-commerce catalog must be visible on the shop page',
      });
      const honesty = ecommerceHonestyOk(result);
      items.push({
        id: 'ecommerce_honesty',
        passed: honesty,
        message: honesty
          ? 'E-commerce honesty: complete storefront; Stripe Connect/LIVE = CONFIGURATION REQUIRED'
          : 'website-ecommerce must disclose Stripe Connect/LIVE as CONFIGURATION REQUIRED (not claim live Connect)',
      });
    }
    if (baseId === 'website-business' || baseId === 'website-subscription') {
      items.push({
        id: 'business_site_project',
        passed: Boolean(result.projectId?.trim()),
        message: result.projectId
          ? 'Product factory project linked'
          : 'Business website requires a built project',
      });
      const pageCount = Number(result.metadata?.pageCount ?? 0);
      items.push({
        id: 'page_count',
        passed: pageCount >= 5,
        message:
          pageCount >= 5
            ? `Business site has ${pageCount} pages`
            : 'Business website requires at least 5 pages in metadata',
      });
    }
    if (baseId === 'landing') {
      items.push({
        id: 'landing_live',
        passed: Boolean(result.publicUrl?.trim()),
        message: result.publicUrl?.trim() ? 'Landing page published' : 'Landing requires live URL',
      });
    }

    const contentOk =
      result.metadata?.siteContentOk === true ||
      (result.metadata?.contentQuality as { ok?: boolean } | undefined)?.ok === true;
    // When contentQuality is present, require a pass; older fixtures without it still rely on live probe / chrome checks.
    if (result.metadata?.contentQuality != null || result.metadata?.siteContentOk != null) {
      items.push({
        id: 'site_content_quality',
        passed: Boolean(contentOk),
        message: contentOk
          ? 'Generated site pages meet brand/length/chrome quality gates'
          : 'Site content quality failed (thin pages, missing brand, or Omni chrome)',
      });
    }
  }

  if (LIVE_URL_IDS.has(baseId)) {
    const live = liveProbeMeta(result);
    const hasUrl = Boolean(result.publicUrl?.trim());
    items.push({
      id: 'live_http_probe',
      passed: hasUrl && Boolean(live?.ok),
      message: !hasUrl
        ? 'Live HTTP probe required — missing publicUrl'
        : live?.ok
          ? `Live HTTP probe ok (status=${live.status ?? 200}, bytes=${live.bytes ?? 0})`
          : 'Live HTTP probe required for published publicUrl (missing or failed)',
    });

    const chrome = hasUrl ? omniChromeDetected(result) : true;
    items.push({
      id: 'no_omni_chrome',
      passed: hasUrl && !chrome,
      message: !hasUrl
        ? 'Client brand check requires a published publicUrl'
        : chrome
          ? 'Site title/HTML looks like Omni chrome or System Admin — client brand required'
          : 'Client brand title — no Omni chrome / System Admin detected',
    });
  }

  if (baseId === 'seo-audit') {
    const m = result.metadata?.seoMeasurement as
      | { siteUrl?: string; pagesCrawled?: number; performanceStatus?: string; performanceSource?: string; measuredAt?: string }
      | undefined;
    const crawled = Number(m?.pagesCrawled ?? 0) > 0;
    const measured = m?.performanceStatus === 'measured';
    items.push({
      id: 'seo_measured',
      passed: crawled && measured,
      message:
        crawled && measured
          ? `SEO audit measured ${m?.siteUrl}: ${m?.pagesCrawled} pages crawled, performance via ${m?.performanceSource} at ${m?.measuredAt}`
          : !m?.siteUrl
            ? 'SEO audit requires the buyer site URL — nothing was crawled or measured'
            : `SEO audit must crawl the site and measure performance (pagesCrawled=${m?.pagesCrawled ?? 0}, performance=${m?.performanceStatus ?? 'missing'})`,
    });
  }

  if (baseId === 'accessibility-audit') {
    const m = result.metadata?.accessibilityMeasurement as
      | { siteUrl?: string | null; pagesChecked?: number; browserTestsMeasured?: number; measuredAt?: string }
      | undefined;
    const checked = Number(m?.pagesChecked ?? 0) > 0;
    const browser = Number(m?.browserTestsMeasured ?? 0) > 0;
    items.push({
      id: 'a11y_measured',
      passed: checked && browser,
      message:
        checked && browser
          ? `Accessibility audit measured ${m?.siteUrl}: ${m?.pagesChecked} pages checked, ${m?.browserTestsMeasured} browser test(s) at ${m?.measuredAt}`
          : !m?.siteUrl
            ? 'Accessibility audit requires the buyer site URL — nothing was tested'
            : `Accessibility audit must check pages and run at least one browser test (pagesChecked=${m?.pagesChecked ?? 0}, browserTests=${m?.browserTestsMeasured ?? 0})`,
    });
  }

  if (baseId === 'local-growth' || baseId === 'local-growth-plus') {
    const m = result.metadata?.localGrowthMeasurement as
      | { status?: string; placeFound?: boolean; phrasesMeasured?: number; measuredAt?: string; notMeasuredReason?: string | null }
      | undefined;
    const measured = m?.status === 'measured' && Number(m.phrasesMeasured ?? 0) > 0;
    items.push({
      id: 'local_growth_measured',
      passed: measured,
      message: measured
        ? `Google profile ${m?.placeFound ? 'found' : 'not found'}; Maps positions measured for ${m?.phrasesMeasured} phrase(s) at ${m?.measuredAt}`
        : `Local Growth needs a live Google Places measurement (status=${m?.status ?? 'missing'}${m?.notMeasuredReason ? `, ${m.notMeasuredReason}` : ''})`,
    });
    const posts = Number(result.metadata?.localGrowthPosts ?? 0);
    const minPosts = baseId === 'local-growth-plus' ? 8 : 4;
    const packOk =
      posts >= minPosts &&
      result.artifacts.some((a) => a.type === 'local_growth_posts') &&
      result.artifacts.some((a) => a.type === 'local_growth_measurements');
    items.push({
      id: 'local_growth_pack',
      passed: packOk,
      message: packOk
        ? `Month ${String(result.metadata?.localGrowthMonth ?? 1)} pack: ${posts} profile posts + measurements file`
        : `Local Growth pack requires ${minPosts} profile posts and the measurements file (posts=${posts})`,
    });
    const hasSla = result.artifacts.some((a) => a.type === 'sla_onboarding_pack' || a.filename.includes('sla-onboarding'));
    items.push({
      id: 'sla_pack',
      passed: hasSla,
      message: hasSla ? 'SLA / onboarding pack artifact delivered' : 'Package requires downloadable SLA/onboarding pack',
    });
    const ticketOk = kickoffTicketOk(result);
    items.push({
      id: 'kickoff_ticket',
      passed: ticketOk,
      message: ticketOk
        ? `Kickoff ticket persisted (${String(result.metadata?.kickoffTicketId)})`
        : 'Local Growth requires a persisted kickoff ticket for monthly questions',
    });
  }

  if (baseId === 'white-label-setup') {
    const hasLive = Boolean(result.publicUrl?.trim());
    items.push({
      id: 'white_label_live',
      passed: hasLive,
      message: hasLive
        ? `White-label partner landing: ${result.publicUrl}`
        : 'White-label requires published partner landing (publicUrl) — brand PDF alone is insufficient',
    });
  }

  if (SETUP_IDS.has(baseId)) {
    items.push({
      id: 'setup_project',
      passed: Boolean(result.projectId?.trim()),
      message: result.projectId ? 'Setup project scaffold verified' : 'Setup requires verified project scaffold',
    });
    if (baseId === 'setup-quick' || baseId === 'bundle-portal-presence') {
      const ok = portalEntitlementsOk(result, true);
      const mods = Array.isArray(result.metadata?.modulesActivated)
        ? (result.metadata.modulesActivated as string[])
        : [];
      items.push({
        id: 'portal_modules',
        passed: ok,
        message: ok
          ? `Portal entitlements granted (user_modules+org): ${mods.join(', ') || 'notifications, billing, crm'} + onboarding tasks`
          : 'Portal entitlements require user_modules (notifications+billing+crm), billing access, welcome notification, and seeded onboarding tasks — portalReady / notifications+billing alone is insufficient',
      });
    }
    if (baseId === 'setup-full') {
      items.push({
        id: 'migration_template',
        passed: result.artifacts.some((a) => a.type === 'migration_template' || a.filename.includes('migration')),
        message: 'CRM migration template included',
      });
      items.push({
        id: 'training_outline',
        passed: result.artifacts.some((a) => a.type === 'training_outline' || a.filename.includes('training')),
        message: 'Training outline included',
      });
      items.push({
        id: 'crm_bootstrap',
        passed: crmBootstrapOk(result),
        message: crmBootstrapOk(result)
          ? 'CRM pipeline seeded with labeled demo/industry samples'
          : 'Full onboarding requires CRM bootstrap with imported demo/industry leads (not modules-only)',
      });
    }
    if (baseId === 'setup-custom') {
      const manifestOk = productionManifestOk(result);
      items.push({
        id: 'production_manifest',
        passed: manifestOk,
        message: manifestOk
          ? 'Production deploy runbook included with honest PENDING SSL/domain status'
          : 'Production deploy manifest must be an executable runbook — skipped deploy cannot claim SSL/domain done',
      });
      items.push({
        id: 'crm_bootstrap',
        passed: crmBootstrapOk(result),
        message: crmBootstrapOk(result)
          ? 'CRM pipeline seeded with labeled demo/industry samples'
          : 'Custom deploy requires CRM bootstrap with imported leads (not modules-only)',
      });
    }
  }

  if (baseId === 'lead-gen-retainer') {
    const stats = result.metadata?.leadGenStats as {
      leadsGenerated?: number;
      sampleLeadsSeeded?: number;
      workspaceId?: string;
      mode?: string;
      channelStatuses?: Array<{ channel: string; status: string }>;
    } | undefined;
    const hasReport = result.artifacts.some(
      (a) => a.type === 'lead_gen_report' || a.filename.includes('lead-gen-kickoff'),
    );
    const hasPipelineWorkspace = result.artifacts.some(
      (a) =>
        a.type === 'lead_gen_pipeline_workspace' ||
        a.filename.includes('lead-gen-pipeline-workspace'),
    );
    const hasAnalysis = result.artifacts.some(
      (a) =>
        a.type === 'lead_gen_analysis' ||
        a.filename.includes('lead-gen-analysis'),
    );
    const analysisMeta = (stats as { analysis?: { huntReady?: boolean; rulesVersion?: string } } | undefined)
      ?.analysis;
    const huntMeta = (stats as { hunt?: { gate?: { shouldHunt?: boolean; reason?: string } } } | undefined)
      ?.hunt;
    const modeOk =
      stats?.mode === 'kickoff_pack_only' ||
      stats?.mode === 'channels_ready' ||
      stats?.mode === 'live_harvest';
    const kickoffOk =
      hasReport &&
      hasPipelineWorkspace &&
      hasAnalysis &&
      modeOk &&
      Boolean(analysisMeta?.rulesVersion) &&
      (Boolean(stats?.workspaceId) || Number(stats?.sampleLeadsSeeded ?? 0) > 0);
    items.push({
      id: 'lead_gen_kickoff',
      passed: kickoffOk,
      message: kickoffOk
        ? `Outbound setup kit + analysis delivered (mode=${stats?.mode ?? 'unknown'}, live_hot=${stats?.leadsGenerated ?? 0}, samples=${stats?.sampleLeadsSeeded ?? 0}, hunt=${huntMeta?.gate?.shouldHunt ? 'yes' : 'no'})`
        : 'Outbound setup kit requires analysis pack + pipeline workspace + kickoff report (honest mode) — not blind harvest',
    });
    items.push({
      id: 'lead_gen_analysis_before_hunt',
      passed: hasAnalysis && Boolean(analysisMeta?.rulesVersion),
      message:
        hasAnalysis && analysisMeta?.rulesVersion
          ? `ICP analysis artifact present (rules=${analysisMeta.rulesVersion}, huntReady=${analysisMeta.huntReady ?? false})`
          : 'Outbound setup kit must persist Phase A ICP analysis before any live hunt claim',
    });
    const channels = stats?.channelStatuses;
    const honestyOk =
      Array.isArray(channels) &&
      channels.length > 0 &&
      channels.every(
        (c) => c.status === 'CONNECTED' || c.status === 'NOT CONNECTED',
      );
    items.push({
      id: 'channel_status_honesty',
      passed: honestyOk,
      message: honestyOk
        ? `Channel statuses recorded: ${channels!.map((c) => `${c.channel}=${c.status}`).join(', ')}`
        : 'Outbound setup kit must mark LinkedIn/Google Ads/etc CONNECTED or NOT CONNECTED',
    });

    // Anti-theater: simulated/invented harvest cannot PASS.
    // Only mode=live_harvest + CONNECTED enrichment may claim leadsGenerated > 0.
    const liveClaimed = Number(stats?.leadsGenerated ?? 0);
    const enrichmentConnected = Array.isArray(channels)
      ? channels.some(
          (c) =>
            (c.channel === 'linkedin' || c.channel === 'google_ads' || c.channel === 'apollo') &&
            c.status === 'CONNECTED',
        )
      : false;
    const harvestAllowed =
      stats?.mode === 'live_harvest' && enrichmentConnected && honestyOk;
    const simulatedHarvest = liveClaimed > 0 && !harvestAllowed;
    items.push({
      id: 'no_simulated_harvest',
      passed: !simulatedHarvest,
      message: simulatedHarvest
        ? `Rejected simulated harvest: leadsGenerated=${liveClaimed} without live_harvest + CONNECTED enrichment`
        : liveClaimed > 0
          ? `Live harvest recorded (${liveClaimed}) with CONNECTED enrichment channel`
          : 'No simulated harvest — live leads=0 until real adapter returns contacts',
    });
  }

  if (
    baseId === 'support-priority' ||
    baseId === 'support-dedicated' ||
    baseId === 'lead-gen-retainer' ||
    baseId === 'ai-support-retainer' ||
    baseId === 'vertical-package' ||
    baseId === 'email-marketing' ||
    baseId === 'reputation-management'
  ) {
    items.push({
      id: 'retainer_project',
      passed: Boolean(result.projectId?.trim()),
      message: result.projectId
        ? 'Package project scaffold in client workspace'
        : 'Setup, Care plan and support packages require a client-visible project',
    });
    const hasSla = result.artifacts.some(
      (a) =>
        a.type === 'sla_onboarding_pack' ||
        a.filename.includes('sla-onboarding') ||
        a.filename.includes('-sla-'),
    );
    items.push({
      id: 'sla_pack',
      passed: hasSla,
      message: hasSla
        ? 'SLA / onboarding pack artifact delivered'
        : 'Package requires downloadable SLA/onboarding pack',
    });
  }

  if (baseId === 'support-priority' || baseId === 'support-dedicated') {
    const support = result.metadata?.supportAutomation as
      | { slaHours?: number; modulesActivated?: string[] }
      | undefined;
    items.push({
      id: 'support_automation',
      passed: Boolean(support?.slaHours),
      message: support?.slaHours
        ? `Automated support active (SLA ${support.slaHours}h)`
        : 'Care plan / support package requires automated support queue',
    });
    const hasFaq = result.artifacts.some(
      (a) => a.type === 'support_faq_seed' || a.filename.includes('support-faq'),
    );
    items.push({
      id: 'support_faq',
      passed: hasFaq,
      message: hasFaq
        ? 'Support FAQ seed delivered'
        : 'Care plan / support package requires downloadable FAQ seed',
    });
    const hasHealth = result.artifacts.some(
      (a) => a.type === 'health_check' || a.filename.toLowerCase().includes('health-check'),
    );
    items.push({
      id: 'health_check_artifact',
      passed: hasHealth,
      message: hasHealth
        ? 'Health-check PDF delivered (kickoff snapshot; Care plan scheduler refreshes monthly)'
        : 'Care plan / support package requires a downloadable health-check PDF — a task title is not the check',
    });
    if (baseId === 'support-priority') {
      const care = result.metadata?.carePlan as CarePlanScope | undefined;
      const careOk =
        Boolean(care?.changeHoursPerMonth && care.changeHoursPerMonth > 0) &&
        (care?.monthlyEur ?? 0) >= CARE_PLAN_MIN_MONTHLY_EUR &&
        care?.slaHours === support?.slaHours;
      items.push({
        id: 'care_plan_scope',
        passed: careOk,
        message: careOk
          ? `Care plan scope recorded (${care!.label}: ${care!.slaHours}h target, ${care!.changeHoursPerMonth}h of changes a month)`
          : 'Care plan requires its tier scope (change hours, response target matching the queue, price at or above the Care floor)',
      });
    }
    const ticketOk = kickoffTicketOk(result);
    items.push({
      id: 'kickoff_ticket',
      passed: ticketOk,
      message: ticketOk
        ? `Kickoff ticket persisted (${String(result.metadata?.kickoffTicketId)})`
        : 'Care plan / support package requires a persisted kickoff ticket id — PDF + SLA hours alone is not a queue',
    });
  }

  if (baseId === 'ai-support-retainer') {
    const ai = result.metadata?.aiSupportSetup as {
      ragSeeded?: boolean;
      ragRecallHits?: number;
      modulesActivated?: string[];
      avatarConfigured?: boolean;
      configurationRequired?: string[];
    } | undefined;
    const hasArtifact = result.artifacts.some(
      (a) => a.type === 'ai_support_setup' || a.filename.includes('ai-support-setup'),
    );
    const hasKb = result.artifacts.some(
      (a) =>
        a.type === 'ai_support_knowledge_base' ||
        a.filename.includes('ai-support-knowledge') ||
        a.type === 'support_faq_seed',
    );
    const recallHits = Number(ai?.ragRecallHits ?? 0);
    const ragLive = ai?.ragSeeded === true && recallHits >= 1;
    items.push({
      id: 'ai_support_setup',
      passed: Boolean(hasArtifact && hasKb && ragLive),
      message:
        hasArtifact && hasKb && ragLive
          ? `AI support KB recalled (${recallHits} hit(s)); avatarConfigured=${Boolean(ai?.avatarConfigured)}`
          : 'AI support retainer requires setup + KB plus a successful support-kb recall (write-only memory is not RAG)',
    });
    const ticketOk = kickoffTicketOk(result);
    items.push({
      id: 'kickoff_ticket',
      passed: ticketOk,
      message: ticketOk
        ? `Kickoff ticket persisted (${String(result.metadata?.kickoffTicketId)})`
        : 'AI support retainer requires a persisted kickoff ticket — KB markdown alone is not a queue',
    });
    // Avatar missing keys must be honest — not a silent fail.
    const avatarHonest =
      ai?.avatarConfigured === true ||
      (Array.isArray(ai?.configurationRequired) && ai!.configurationRequired!.length > 0) ||
      ai?.avatarConfigured === false;
    items.push({
      id: 'ai_avatar_honesty',
      passed: Boolean(hasArtifact && avatarHonest),
      message:
        ai?.avatarConfigured === true
          ? 'Video avatar CONNECTED'
          : 'Avatar CONFIGURATION REQUIRED recorded honestly (ops pack still complete)',
    });
  }

  if (baseId === 'email-marketing' || baseId === 'reputation-management') {
    const ticketOk = kickoffTicketOk(result);
    items.push({
      id: 'kickoff_ticket',
      passed: ticketOk,
      message: ticketOk
        ? `Kickoff ticket persisted (${String(result.metadata?.kickoffTicketId)})`
        : `${baseId} setup requires a persisted kickoff ticket — docs alone are not a service queue`,
    });
  }

  if (baseId === 'content-pack') {
    const ticketOk = kickoffTicketOk(result);
    items.push({
      id: 'kickoff_ticket',
      passed: ticketOk,
      message: ticketOk
        ? `Monthly ticket persisted (${String(result.metadata?.kickoffTicketId)})`
        : 'Content pack requires a persisted ticket for questions about the month',
    });
    const meta = contentPackMeta(result);
    const itemsOk = contentPackItemsOk(result);
    items.push({
      id: 'content_pack_items',
      passed: itemsOk,
      message: itemsOk
        ? `Month delivered: ${meta?.articleCount} articles (shortest ${meta?.minArticleWords} words), ${meta?.socialPostCount} social posts, ${meta?.gbpPostCount} Google Business Profile posts`
        : `Content pack must deliver ${CONTENT_PACK_ARTICLES} articles of ${CONTENT_PACK_MIN_ARTICLE_WORDS}+ words, ${CONTENT_PACK_SOCIAL_POSTS} social and ${CONTENT_PACK_GBP_POSTS} Google posts — got articles=${meta?.articleCount ?? 0}, shortest=${meta?.minArticleWords ?? 0}, social=${meta?.socialPostCount ?? 0}, google=${meta?.gbpPostCount ?? 0}`,
    });
    const filesOk = contentPackFilesOk(result);
    items.push({
      id: 'content_pack_files',
      passed: filesOk,
      message: filesOk
        ? 'Per-article Markdown files, posts CSV and calendar CSV delivered'
        : `Content pack requires ${CONTENT_PACK_ARTICLES} article Markdown files plus posts and calendar CSV`,
    });
    const fresh = meta?.freshTopics === true;
    items.push({
      id: 'content_pack_fresh_topics',
      passed: fresh,
      message: fresh
        ? 'No article title repeats an earlier month'
        : 'Article topics repeat an earlier month — the template topics are used up; configure the AI writer or write this month by hand',
    });
  }

  if (baseId === 'website-subscription') {
    const ticketOk = kickoffTicketOk(result);
    items.push({
      id: 'kickoff_ticket',
      passed: ticketOk,
      message: ticketOk
        ? `Kickoff ticket persisted (${String(result.metadata?.kickoffTicketId)}) — monthly edits go through it`
        : 'Website subscription requires a persisted kickoff ticket for the monthly edit requests',
    });
    const domainOk = customDomainSetupOk(result);
    items.push({
      id: 'custom_domain_setup',
      passed: domainOk,
      message: domainOk
        ? 'Custom domain DNS records and connect path are in the delivery pack; domain shown live only after the DNS check'
        : 'Website subscription must ship the DNS records and connect path for the client domain, and must not claim the domain is live before the DNS check',
    });
    if (result.metadata?.subscriptionRenewal != null) {
      const renewalOk = subscriptionRenewalOk(result);
      items.push({
        id: 'subscription_period_recorded',
        passed: renewalOk,
        message: renewalOk
          ? 'Renewal kept the existing site and recorded the paid month with its edit allowance'
          : 'Website subscription renewal must reuse the existing site and record the paid month (start, end, edit minutes)',
      });
    }
  }

  if (PDF_CATALOG_IDS.has(baseId)) {
    items.push({
      id: 'pdf_artifact',
      passed: hasPdfArtifact(result),
      message: hasPdfArtifact(result)
        ? 'At least one PDF artifact delivered'
        : 'Package requires a downloadable PDF deliverable',
    });
  }

  if (DOC_SUBSTANCE_IDS.has(baseId)) {
    const threshold = substanceThresholdFor(deliverableId);
    const substance = docSubstanceOk(deliverableId, result);
    const mdOk = hasMarkdownArtifact(result);
    const quality = result.metadata?.documentQuality as DocumentQualityMetrics | undefined;
    const chars = quality?.totalBodyChars ?? 0;
    const pdfBytes = Number(result.metadata?.pdfBytes ?? 0);
    const pdfPages = Number(result.metadata?.pdfPageCount ?? 0);
    const pdfFloor = threshold?.minPdfBytes;
    const pageFloor = threshold?.minPdfPages;
    items.push({
      id: 'doc_substance',
      passed: substance && mdOk,
      message:
        substance && mdOk
          ? `Document substance ok (${chars} body chars, PDF ${pdfBytes}B / ${pdfPages}p, markdown present)`
          : `Doc/PDF pack requires substantial body (min ${threshold?.minTotalChars ?? '?'} chars` +
            (pdfFloor != null ? `, PDF ≥${pdfFloor}B` : '') +
            (pageFloor != null ? `, ≥${pageFloor} pages` : '') +
            ') — stub rejected',
    });

    // Fail-closed when fulfillment stamped an order ref: body must embed it (anti clone-across-orders).
    const orderRef =
      typeof result.metadata?.contentOrderRef === 'string'
        ? result.metadata.contentOrderRef.trim()
        : '';
    if (orderRef.length >= 8) {
      const bound = result.metadata?.orderBoundInDoc === true;
      items.push({
        id: 'order_bound_content',
        passed: bound,
        message: bound
          ? `Deliverable bound to order ${orderRef} (fingerprint=${String(result.metadata?.contentFingerprint ?? '')})`
          : `Order ref ${orderRef} missing from document body — clone/template across payments rejected`,
      });
    }
  }

  const expectedBundleSteps = expectedBundleStepIds(baseId);
  if (expectedBundleSteps.length > 0 || baseId === 'custom-combo') {
    const steps = result.metadata?.bundleSteps as
      | Array<{ deliverableId?: string; status?: string }>
      | undefined;
    const stepsOk =
      baseId === 'custom-combo'
        ? Array.isArray(steps) &&
          steps.length >= 2 &&
          steps.every((s) => s.status === 'completed' && Boolean(s.deliverableId))
        : Array.isArray(steps) &&
          steps.length === expectedBundleSteps.length &&
          expectedBundleSteps.every(
            (id, i) => steps[i]?.deliverableId === id && steps[i]?.status === 'completed',
          );
    items.push({
      id: 'bundle_steps_complete',
      passed: stepsOk,
      message: stepsOk
        ? baseId === 'custom-combo'
          ? `Custom combo steps completed: ${(steps ?? []).map((s) => s.deliverableId).join(' + ')}`
          : `All bundle steps completed: ${expectedBundleSteps.join(' + ')}`
        : baseId === 'custom-combo'
          ? `Custom combo requires ≥2 completed child steps — got ${
              Array.isArray(steps)
                ? steps.map((s) => `${s.deliverableId}:${s.status}`).join(', ') || 'empty'
                : 'missing bundleSteps metadata'
            }`
          : `Bundle requires completed child steps [${expectedBundleSteps.join(', ')}] — got ${
              Array.isArray(steps)
                ? steps.map((s) => `${s.deliverableId}:${s.status}`).join(', ') || 'empty'
                : 'missing bundleSteps metadata'
            }`,
    });
  }

  if (baseId === 'bundle-ops-clarity') {
    const pdfs = result.artifacts.filter((a) => a.filename.toLowerCase().endsWith('.pdf'));
    const hasAudit = pdfs.some((a) => /audit/i.test(a.filename) || a.type.includes('audit'));
    const hasWorkflow = pdfs.some(
      (a) => /workflow|sop/i.test(a.filename) || a.type.includes('workflow'),
    );
    const dualOk = pdfs.length >= 2 && hasAudit && hasWorkflow;
    items.push({
      id: 'dual_pdf_artifacts',
      passed: dualOk,
      message: dualOk
        ? `Audit + workflow PDFs delivered (${pdfs.length} PDFs)`
        : 'Ops clarity bundle requires both technical-audit.pdf and workflow-sop-pack.pdf',
    });
  }

  if (baseId === 'custom-software') {
    items.push({
      id: 'software_project',
      passed: Boolean(result.projectId?.trim()),
      message: result.projectId
        ? 'Greenfield software project created'
        : 'Custom software requires a built project',
    });
    const hasScaffoldArchive = result.artifacts.some(
      (a) =>
        a.type === 'software_scaffold' ||
        /\.tar\.gz$/i.test(a.filename) ||
        /\.zip$/i.test(a.filename),
    );
    items.push({
      id: 'software_scaffold_archive',
      passed: hasScaffoldArchive,
      message: hasScaffoldArchive
        ? 'Downloadable software scaffold archive attached (client can run locally)'
        : 'Custom software requires downloadable scaffold archive (tar.gz/zip) — PDF pointing at VPS path is not a product',
    });
    items.push({
      id: 'handoff_pdf',
      passed: hasPdfArtifact(result),
      message: hasPdfArtifact(result)
        ? 'Software handoff PDF included'
        : 'Custom software requires handoff PDF',
    });
    items.push({
      id: 'software_test_gate',
      passed: result.metadata?.testsPassed === true,
      message:
        result.metadata?.testsPassed === true
          ? 'Tests passed recorded'
          : 'Custom software requires testsPassed=true (buildStatus alone is insufficient)',
    });
  }

  if (baseId === 'integration' || baseId === 'custom-scoped') {
    items.push({
      id: 'integration_config',
      passed: result.artifacts.some((a) => a.type.includes('integration') || a.filename.includes('integration')),
      message: 'Integration package includes config artifact with webhooks',
    });
  }

  if (MODULE_BOOTSTRAP_IDS.has(baseId)) {
    items.push({
      id: 'modules_metadata',
      passed: modulesOk(result),
      message: modulesOk(result)
        ? 'Industry modules or CRM bootstrap recorded'
        : 'Package requires module activation or CRM bootstrap',
    });
    if (baseId === 'vertical-package' || baseId === 'lead-gen-retainer') {
      items.push({
        id: 'crm_bootstrap',
        passed: crmBootstrapOk(result),
        message: crmBootstrapOk(result) ? 'CRM pipeline seeded' : 'Vertical/lead-gen requires CRM bootstrap',
      });
    }
    if (baseId === 'vertical-package') {
      const ticketOk = kickoffTicketOk(result);
      items.push({
        id: 'kickoff_ticket',
        passed: ticketOk,
        message: ticketOk
          ? `Kickoff ticket persisted (${String(result.metadata?.kickoffTicketId)})`
          : 'Vertical package requires a persisted kickoff ticket in the portal queue',
      });
    }
  }

  const hygiene = scanArtifactsForClientHygiene(result.artifacts);
  if (hygiene.scannedFiles > 0) {
    const shown = hygiene.findings
      .slice(0, 3)
      .map((f) => `${f.file} [${f.rule}] "${f.sample}"`)
      .join('; ');
    items.push({
      id: 'client_text_hygiene',
      passed: hygiene.findings.length === 0,
      message:
        hygiene.findings.length === 0
          ? `Client text clean in ${hygiene.scannedFiles} file(s): no placeholders, internal notes, env flags, mojibake, brand or language slips`
          : `${hygiene.findings.length} client text issue(s): ${shown}`,
    });
  }

  if (deliverable) {
    items.push({
      id: 'catalog_description',
      passed: Boolean(deliverable.description.trim()),
      message: `Catalog promise: ${deliverable.description.slice(0, 120)}…`,
    });
  }

  if (contract) {
    const requiredIds = new Set(contract.criteria.filter((c) => c.required).map((c) => c.id));
    for (const reqId of requiredIds) {
      if (!items.some((i) => i.id === reqId)) {
        items.push({
          id: reqId,
          passed: false,
          message: `Missing checklist evaluator for contract criterion: ${reqId}`,
        });
      }
    }
  }

  const passedCount = items.filter((i) => i.passed).length;
  const requiredFails = items.filter((i) => !i.passed && i.id !== 'catalog_description');
  const passed = requiredFails.length === 0;
  const score = items.length ? Math.round((passedCount / items.length) * 100) : 0;

  return { passed, score, items };
}

export function formatChecklistFailures(checklist: FulfillmentChecklistResult): string {
  return checklist.items
    .filter((i) => !i.passed && i.id !== 'catalog_description')
    .map((i) => `${i.id}: ${i.message}`)
    .join('\n');
}

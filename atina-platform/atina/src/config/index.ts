import './bootstrap-env';
import path from 'path';
import { envFirst } from './env-first';
import { optional, optionalBool, optionalNumber } from './env';
import { parseTrustProxy } from '../utils/trust-proxy';
import {
  DEFAULT_BRAND_NAME,
  DEFAULT_EMAIL_FROM,
  DEFAULT_PAYMENT_REFERENCE_PREFIX,
  launchEnvWarnings,
} from './launch-env';

if (process.env.NODE_ENV === 'production') {
  const jwt = process.env.JWT_SECRET?.trim();
  if (!jwt || jwt.length < 32) {
    throw new Error(
      'JWT_SECRET must be set and at least 32 characters when NODE_ENV=production.'
    );
  }
  if (jwt === 'change-me-in-production') {
    throw new Error('JWT_SECRET must not use the default placeholder in production.');
  }
  const refresh = process.env.JWT_REFRESH_SECRET?.trim();
  if (!refresh || refresh.length < 32) {
    throw new Error(
      'JWT_REFRESH_SECRET must be set and at least 32 characters when NODE_ENV=production.'
    );
  }
  const dbPass = process.env.DB_PASSWORD?.trim();
  if (!dbPass || dbPass === 'atina_password') {
    throw new Error(
      'DB_PASSWORD must be set and must not use the development default when NODE_ENV=production.'
    );
  }
  const adminPass = process.env.ADMIN_PASSWORD?.trim();
  if (!adminPass || adminPass === 'Admin@123456') {
    throw new Error(
      'ADMIN_PASSWORD must be set and must not use the development default when NODE_ENV=production.'
    );
  }
  const redisPass = process.env.REDIS_PASSWORD?.trim();
  if (!redisPass) {
    throw new Error(
      'REDIS_PASSWORD must be set when NODE_ENV=production (Redis auth is required in docker-compose.prod).'
    );
  }
  if (!process.env.FACTORY_PHASE?.trim()) {
    // Without it the phase is inferred (autonomy+scraper off → M0/M1), so checkout prices
    // silently diverge from the web build (NEXT_PUBLIC_FACTORY_PHASE, default M6).
    console.warn(
      '[config] FACTORY_PHASE is not set in production; set FACTORY_PHASE=M6 (same as NEXT_PUBLIC_FACTORY_PHASE).'
    );
  }
  for (const warning of launchEnvWarnings(process.env)) {
    console.warn(`[config] ${warning}`);
  }
}

const defaultForgeVaultPath = path.resolve(process.cwd(), 'data', 'vault.db');

export type PaymentsMode = 'manual' | 'sandbox' | 'live';

function resolvePaymentsMode(): PaymentsMode {
  const raw = optional('PAYMENTS_MODE', '').trim().toLowerCase();
  const stripeKey = envFirst('FINANCE_KEY', 'STRIPE_SECRET_KEY').trim();

  // Never report live charges when the secret key is test/missing.
  if (raw === 'live' && !stripeKey.startsWith('sk_live_')) {
    if (stripeKey.startsWith('sk_test_') || stripeKey || optional('PAYPAL_CLIENT_ID', '').trim()) {
      return 'sandbox';
    }
    return optional('NODE_ENV', 'development') === 'production' ? 'sandbox' : 'manual';
  }

  if (raw === 'manual' || raw === 'sandbox' || raw === 'live') {
    return raw;
  }
  if (stripeKey.startsWith('sk_live_')) return 'live';
  if (stripeKey || optional('PAYPAL_CLIENT_ID', '').trim()) return 'sandbox';
  return optional('NODE_ENV', 'development') === 'production' ? 'sandbox' : 'manual';
}

function parseCsvList(raw: string, fallback: string[]): string[] {
  const items = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return items.length ? items : fallback;
}

export function resolveForgeVaultPath(rawPath?: string): string {
  if (typeof rawPath === 'undefined') {
    return defaultForgeVaultPath;
  }

  const trimmedPath = rawPath.trim();
  if (!trimmedPath) {
    throw new Error('FORGE_VAULT_PATH is set but empty. Set a valid SQLite file path or remove the variable.');
  }

  const resolvedPath = path.isAbsolute(trimmedPath)
    ? path.normalize(trimmedPath)
    : path.resolve(process.cwd(), trimmedPath);

  if (path.extname(resolvedPath).toLowerCase() !== '.db') {
    throw new Error(
      `FORGE_VAULT_PATH must point to a .db SQLite file. Received: "${rawPath}".`
    );
  }

  return resolvedPath;
}

export const config = {
  app: {
    env: optional('NODE_ENV', 'development'),
    port: optionalNumber('PORT', 3000),
    url: optional('APP_URL', 'http://localhost:3000'),
    /** Next.js marketing/dashboard URL (Stripe/PayPal return links). */
    webUrl: optional('WEB_APP_URL', optional('NEXT_PUBLIC_SITE_URL', 'http://localhost:3010')),
    name: optional('APP_NAME', 'ATINA'),
    /** Customer-facing company brand on invoices and transactional emails (APP_NAME stays the internal name). */
    brandName: optional('BRAND_NAME', DEFAULT_BRAND_NAME),
    isDev: optional('NODE_ENV', 'development') === 'development',
    isProd: optional('NODE_ENV', 'development') === 'production',
    /** Express `trust proxy` (see utils/trust-proxy.ts). */
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  },
  webPush: {
    publicKey: optional('VAPID_PUBLIC_KEY', ''),
    privateKey: optional('VAPID_PRIVATE_KEY', ''),
    subject: optional('VAPID_SUBJECT', 'mailto:admin@omnigroup.io'),
  },
  jwt: {
    secret: optional('JWT_SECRET', 'change-me-in-production'),
    expiresIn: optional('JWT_EXPIRES_IN', '15m'),
    refreshSecret: optional('JWT_REFRESH_SECRET', 'refresh-change-me'),
    refreshExpiresIn: optional('JWT_REFRESH_EXPIRES_IN', '30d'),
    /** A rotated refresh token presented again within this window is a race, not theft. */
    refreshReuseGraceSeconds: optionalNumber('JWT_REFRESH_REUSE_GRACE_SECONDS', 30),
  },
  security: {
    /**
     * Platform admins must sign in with a second factor. Always on in production; elsewhere
     * opt-in with ADMIN_REQUIRE_2FA=true so local fixtures and E2E scripts keep working.
     */
    adminRequireTwoFactor:
      process.env.NODE_ENV === 'production' || optionalBool('ADMIN_REQUIRE_2FA', false),
  },
  database: {
    host: optional('DB_HOST', 'localhost'),
    port: optionalNumber('DB_PORT', 5432),
    name: optional('DB_NAME', 'atina_saas_db'),
    user: optional('DB_USER', 'atina_user'),
    password: optional('DB_PASSWORD', 'atina_password'),
    ssl: optionalBool('DB_SSL', false),
    pool: {
      min: optionalNumber('DB_POOL_MIN', 2),
      max: optionalNumber('DB_POOL_MAX', 10),
    },
  },
  redis: {
    host: optional('REDIS_HOST', 'localhost'),
    port: optionalNumber('REDIS_PORT', 6379),
    password: optional('REDIS_PASSWORD', ''),
    db: optionalNumber('REDIS_DB', 0),
  },
  aggregators: {
    ai: {
      url: optional('AI_URL', ''),
      key: envFirst('AI_KEY', 'OPENROUTER_API_KEY'),
    },
    aiModel: optional('AI_MODEL', 'openrouter/auto'),
    /**
     * OMI chat model routing (server-side only). Empty → fall back to AI_MODEL.
     * Conceptual defaults: Luna (simple), Sol (primary consult), Astra (rare expert).
     * Set real provider IDs for your AI_URL (OpenRouter / OpenAI-compatible).
     */
    omiSimpleModel: optional('OMI_SIMPLE_MODEL', ''),
    omiPrimaryModel: optional('OMI_PRIMARY_MODEL', ''),
    omiExpertModel: optional('OMI_EXPERT_MODEL', ''),
    /** CRO recommend stage: Sonnet writer (falls back to OMI_PRIMARY_MODEL → AI_MODEL). */
    omiRecommendWriterModel: optional('OMI_RECOMMEND_WRITER_MODEL', ''),
    /** CRO recommend stage: Fable corrector (falls back to OMI_SIMPLE_MODEL → anthropic/claude-fable-5-2). */
    omiRecommendCorrectorModel: optional('OMI_RECOMMEND_CORRECTOR_MODEL', ''),
    omiHistoryTurns: optionalNumber('OMI_HISTORY_TURNS', 6),
    omiMaxContextChars: optionalNumber('OMI_MAX_CONTEXT_CHARS', 3500),
    /** Dedicated Omi chat API (separate from factory OpenRouter key). Empty → falls back to main AI_KEY/AI_URL. */
    omiApiKey: optional('OMI_API_KEY', ''),
    omiApiUrl: optional('OMI_API_URL', ''),
    businessDev: {
      url: optional('BUSINESS_AND_DEV_URL', ''),
      key: optional('BUSINESS_AND_DEV_KEY', ''),
    },
    scraper: {
      url: optional('SCRAPER_URL', ''),
      key: optional('SCRAPER_KEY', ''),
    },
    finance: {
      url: optional('FINANCE_URL', ''),
      key: optional('FINANCE_KEY', ''),
    },
    comms: {
      url: optional('COMMS_URL', ''),
      key: optional('COMMS_KEY', ''),
    },
    infrastructure: {
      url: optional('INFRASTRUCTURE_URL', ''),
      key: optional('INFRASTRUCTURE_KEY', ''),
    },
    /** Kad nema remote infra agregatora — lokalni test/git prep (checklist A/F). */
    infrastructureLocalFallback: optionalBool('INFRASTRUCTURE_LOCAL_FALLBACK', true),
    storage: {
      url: optional('STORAGE_URL', ''),
      key: optional('STORAGE_KEY', ''),
    },
    domain: {
      url: optional('DOMAIN_URL', ''),
      key: optional('DOMAIN_KEY', ''),
    },
    web3Storage: {
      url: optional('WEB3_STORAGE_URL', ''),
      key: optional('WEB3_STORAGE_KEY', ''),
    },
  },
  phase: {
    env: optional('PHASE', ''),
  },
  factory: {
    phase: (() => {
      const raw = optional('FACTORY_PHASE', 'M0').trim().toUpperCase();
      if (raw === 'AUTO') return 'M6' as const;
      const allowed = ['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6'] as const;
      return (allowed.includes(raw as (typeof allowed)[number]) ? raw : 'M0') as
        | 'M0'
        | 'M1'
        | 'M2'
        | 'M3'
        | 'M4'
        | 'M5'
        | 'M6';
    })(),
    autoEnabled: optionalBool('FACTORY_PHASE_AUTO', false) || optional('FACTORY_PHASE', '').trim().toUpperCase() === 'AUTO',
    monthlyBudgetEur: optionalNumber('OWNER_MONTHLY_BUDGET_EUR', 200),
  },
  pipelines: {
    youtubeWorkerUrl: optional('YOUTUBE_PIPELINE_URL', ''),
    elevenLabsKey: optional('ELEVENLABS_API_KEY', ''),
    elevenLabsDefaultVoiceId: optional('ELEVENLABS_DEFAULT_VOICE_ID', 'pNInz6obpgDQGcFmaJgB'),
    youtubeClientId: optional('YOUTUBE_CLIENT_ID', ''),
    youtubeClientSecret: optional('YOUTUBE_CLIENT_SECRET', ''),
    youtubeRefreshToken: optional('YOUTUBE_REFRESH_TOKEN', ''),
  },
  craftor: {
    useRealScraper: optionalBool('CRAFTOR_USE_REAL_SCRAPER', false),
    deployPath: optional('CRAFTOR_DEPLOY_PATH', ''),
  },
  productFactory: {
    enabled: optionalBool('PRODUCT_FACTORY_ENABLED', true),
    outputDir: optional('PRODUCT_FACTORY_OUTPUT_DIR', 'data/product-factory'),
    runTestsOnBuild: optionalBool('PRODUCT_FACTORY_RUN_TESTS', true),
    internalLaneEnabled: optionalBool('PRODUCT_FACTORY_INTERNAL_LANE', true),
    maxInternalPerTick: optionalNumber('PRODUCT_FACTORY_MAX_INTERNAL_PER_TICK', 1),
  },
  /** Admin-only reinvestment engine. Always registered; dry_run default true in DB policy. */
  reinvestment: {
    enabled: optionalBool('REINVESTMENT_ENABLED', true),
    bankProvider: optional('REINVESTMENT_BANK_PROVIDER', 'mock'),
  },
  deliverableFulfillment: {
    enabled: optionalBool('DELIVERABLE_FULFILLMENT_ENABLED', true),
    /** false = fully automatic client delivery (no admin QA gate). */
    requireQaBeforeRelease: optionalBool('DELIVERABLE_FULFILLMENT_REQUIRE_QA', false),
    learningLoopEnabled: optionalBool('DELIVERABLE_FULFILLMENT_LEARNING_LOOP', true),
    autoChecklistEnabled: optionalBool('DELIVERABLE_FULFILLMENT_AUTO_CHECKLIST', true),
    /** Block client email until automated checklist passes. */
    blockReleaseUntilChecklistPasses: optionalBool('DELIVERABLE_FULFILLMENT_BLOCK_UNTIL_CHECKLIST', true),
    maxRetryAttempts: optionalNumber('DELIVERABLE_FULFILLMENT_MAX_RETRY_ATTEMPTS', 3),
    maxChecklistRetries: optionalNumber('DELIVERABLE_FULFILLMENT_MAX_CHECKLIST_RETRIES', 3),
    memoryNamespace: optional('DELIVERABLE_FULFILLMENT_MEMORY_NAMESPACE', 'fulfillment'),
  },
  steam: {
    webApiKey: optional('STEAM_WEB_API_KEY', ''),
  },
  stripe: {
    /** Card checkout stays off at launch (PayPal + IBAN only) even when a Stripe/finance key is present. */
    enabled: optionalBool('STRIPE_ENABLED', false),
    secretKey: envFirst('FINANCE_KEY', 'STRIPE_SECRET_KEY'),
    webhookSecret: optional('STRIPE_WEBHOOK_SECRET', ''),
    publishableKey: optional('STRIPE_PUBLISHABLE_KEY', ''),
    priceIds: {
      starter: optional('STARTER_PRICE_ID', 'price_starter'),
      pro: optional('PRO_PRICE_ID', 'price_pro'),
      enterprise: optional('ENTERPRISE_PRICE_ID', 'price_enterprise'),
      starterYearly: optional('STARTER_YEARLY_PRICE_ID', ''),
      proYearly: optional('PRO_YEARLY_PRICE_ID', ''),
      enterpriseYearly: optional('ENTERPRISE_YEARLY_PRICE_ID', ''),
    },
    foundingCouponId: optional('FOUNDING_STRIPE_COUPON_ID', ''),
  },
  paypal: {
    clientId: optional('PAYPAL_CLIENT_ID', ''),
    clientSecret: optional('PAYPAL_CLIENT_SECRET', ''),
    mode: (optional('PAYPAL_MODE', 'sandbox').trim().toLowerCase() === 'live' ? 'live' : 'sandbox') as
      | 'sandbox'
      | 'live',
    /** Webhook id from the PayPal app (Developer Dashboard → app → Webhooks); required to verify webhook signatures. */
    webhookId: optional('PAYPAL_WEBHOOK_ID', ''),
    /** Mock PayPal API host for local end-to-end tests; ignored when NODE_ENV=production. */
    apiBaseUrl:
      optional('NODE_ENV', 'development') === 'production' ? '' : optional('PAYPAL_API_BASE_URL', ''),
    /** Automatic renewal through PayPal Subscriptions; `false` leaves only the per-period PayPal order and IBAN. */
    subscriptionsEnabled: optionalBool('PAYPAL_SUBSCRIPTIONS_ENABLED', true),
    /** Days after the paid period ends (cancelled, suspended or expired) before plans run their lapse hook. */
    subscriptionGraceDays: Math.max(0, optionalNumber('PAYPAL_SUBSCRIPTION_GRACE_DAYS', 7)),
  },
  wise: {
    apiKey: optional('WISE_API_KEY', ''),
    profileId: optional('WISE_PROFILE_ID', ''),
    /** Wise transfer checkout stays off at launch even when the finance aggregator is configured. */
    enabled: optionalBool('WISE_ENABLED', false),
  },
  cursor: {
    apiKey: optional('CURSOR_API_KEY', ''),
    model: optional('CURSOR_MODEL', 'composer-2.5'),
    runtime: optional('CURSOR_RUNTIME', 'local') as 'local' | 'cloud',
    repoPath: optional('CURSOR_REPO_PATH', ''),
    cloudRepo: optional('CURSOR_CLOUD_REPO_URL', ''),
    evolutionEnabled: optionalBool('CURSOR_EVOLUTION_ENABLED', false),
    agentEnabled: optionalBool('CURSOR_AGENT_ENABLED', false),
  },
  kriptoman: {
    enabled: optionalBool('KRIPTOMAN_ENABLED', false),
    url: optional('KRIPTOMAN_URL', ''),
    apiKey: optional('KRIPTOMAN_API_KEY', ''),
    webhookSecret: optional('KRIPTOMAN_WEBHOOK_SECRET', ''),
    merchantId: optional('KRIPTOMAN_MERCHANT_ID', ''),
    defaultCrypto: optional('KRIPTOMAN_DEFAULT_CRYPTO', 'USDT'),
    devMock: optionalBool('KRIPTOMAN_DEV_MOCK', false),
  },
  payments: {
    mode: resolvePaymentsMode(),
    allowManualInProduction: optionalBool('ALLOW_MANUAL_PAYMENTS_IN_PRODUCTION', false),
    manual: {
      accountName: optional('MANUAL_PAYMENT_ACCOUNT_NAME', ''),
      iban: optional('MANUAL_PAYMENT_IBAN', ''),
      bankName: optional('MANUAL_PAYMENT_BANK', ''),
      swift: optional('MANUAL_PAYMENT_SWIFT', ''),
      referencePrefix: optional('MANUAL_PAYMENT_REFERENCE_PREFIX', DEFAULT_PAYMENT_REFERENCE_PREFIX),
      currency: optional('MANUAL_PAYMENT_CURRENCY', 'EUR'),
      note: optional(
        'MANUAL_PAYMENT_NOTE',
        'Include the payment reference in the transfer description. Your order is activated after we confirm the payment (usually within 24h).'
      ),
      companyLegalName: optional('COMPANY_LEGAL_NAME', ''),
      companyTaxId: optional('COMPANY_TAX_ID', ''),
      companyAddress: optional('COMPANY_ADDRESS', ''),
      /** Serbian matični broj (MB); `COMPANY_TAX_ID` carries the PIB. */
      companyRegistrationNumber: optional('COMPANY_REGISTRATION_NUMBER', ''),
    },
  },
  /** Per-order contract PDFs (order form / services agreement / partner agreement) — modules/payments/service/order-documents.service.ts. */
  contracts: {
    enabled: optionalBool('CONTRACT_DOCUMENTS_ENABLED', true),
    storageDir: optional('CONTRACT_DOCUMENTS_DIR', path.resolve(process.cwd(), 'data', 'order-documents')),
  },
  /**
   * External e-signature for contracts. Active when `YOUSIGN_API_KEY` and `YOUSIGN_WEBHOOK_SECRET` are
   * set (and `ESIGN_PROVIDER` is empty or `yousign`); otherwise buyers accept by click in the portal.
   */
  esign: {
    provider: optional('ESIGN_PROVIDER', ''),
    yousign: {
      apiKey: optional('YOUSIGN_API_KEY', ''),
      webhookSecret: optional('YOUSIGN_WEBHOOK_SECRET', ''),
      baseUrl: optional('YOUSIGN_API_BASE_URL', 'https://api-sandbox.yousign.app/v3'),
      /** `advanced_electronic_signature` (needs the signer's phone, AES enabled on the account) or `electronic_signature`. */
      signatureLevel: optional('YOUSIGN_SIGNATURE_LEVEL', 'advanced_electronic_signature'),
    },
    /** Signs enterprise and partner agreements for the company; empty → the buyer signs alone. */
    sellerSignerName: optional('ESIGN_SELLER_SIGNER_NAME', ''),
    sellerSignerEmail: optional('ESIGN_SELLER_SIGNER_EMAIL', ''),
  },
  /** Invoice tax notes for foreign business buyers — see modules/payments/lib/invoice-tax-notes.ts. */
  invoice: {
    reverseChargeEnabled: optionalBool('INVOICE_REVERSE_CHARGE_ENABLED', true),
    /** EU business buyer (EU VAT id). Empty → built-in EN + SR default. */
    reverseChargeNote: optional('INVOICE_REVERSE_CHARGE_NOTE', ''),
    /** Non-EU, non-UK foreign business buyer (export of services). Empty → built-in EN + SR default. */
    foreignB2bNote: optional('INVOICE_FOREIGN_B2B_NOTE', ''),
    /** UK (GB) business buyer. Empty → built-in EN + SR default (outside scope + UK reverse charge). */
    ukReverseChargeNote: optional('INVOICE_UK_REVERSE_CHARGE_NOTE', ''),
    /**
     * Seller VAT status (accountant decides): `in_vat_system` or `not_in_vat_system`. Drives VAT on
     * invoices to Serbian buyers. Empty → read from INVOICE_VAT_STATUS_NOTE when that is a preset key.
     */
    vatStatus: optional('INVOICE_VAT_STATUS', ''),
    /**
     * Seller VAT status line on every proforma/invoice (accountant decides): `not_in_vat_system`,
     * `in_vat_system`, or custom text. Empty → preset text for INVOICE_VAT_STATUS, else no line.
     * See modules/payments/lib/invoice-legal-notes.ts.
     */
    vatStatusNote: optional('INVOICE_VAT_STATUS_NOTE', ''),
    /** VAT rate (%) on invoices to Serbian buyers while in the VAT system (opšta stopa, čl. 23 ZPDV). */
    domesticVatRate: optionalNumber('INVOICE_DOMESTIC_VAT_RATE', 20),
    /** VAT note for Serbian (RS) buyers. Empty → built-in SR + EN text for the seller VAT status. */
    domesticNote: optional('INVOICE_DOMESTIC_NOTE', ''),
    /**
     * SEF (e-faktura) line on invoices to Serbian buyers. Empty → built-in text while in the VAT system,
     * nothing otherwise; `off` → never; any other value is printed as written. No SEF API integration.
     */
    sefNote: optional('INVOICE_SEF_NOTE', ''),
    /** Mesto izdavanja (place of issue). Empty → city from COMPANY_ADDRESS. */
    placeOfIssue: optional('INVOICE_PLACE_OF_ISSUE', ''),
  },
  invoicePdf: {
    /** Unicode body font for invoice/proforma PDFs. Empty → bundled DejaVu Sans. */
    fontPath: optional('INVOICE_PDF_FONT_PATH', ''),
    /** Optional font for glyphs the body font lacks (e.g. Noto Sans CJK for Chinese/Japanese/Korean names). */
    fallbackFontPath: optional('INVOICE_PDF_FALLBACK_FONT_PATH', ''),
  },
  smtp: {
    enabled: optionalBool('SMTP_ENABLED', true),
    host: optional('SMTP_HOST', 'smtp.gmail.com'),
    port: optionalNumber('SMTP_PORT', 587),
    secure: optionalBool('SMTP_SECURE', false),
    user: optional('SMTP_USER', ''),
    password: optional('SMTP_PASSWORD', ''),
    from: optional('EMAIL_FROM', optional('CONTACT_EMAIL_FROM', DEFAULT_EMAIL_FROM)),
    fromName: optional('EMAIL_FROM_NAME', optional('BRAND_NAME', DEFAULT_BRAND_NAME)),
  },
  resend: {
    apiKey: optional('RESEND_API_KEY', ''),
    from: optional('CONTACT_EMAIL_FROM', optional('EMAIL_FROM', DEFAULT_EMAIL_FROM)),
  },
  admin: {
    email: optional('ADMIN_EMAIL', 'admin@atina.io'),
    password: optional('ADMIN_PASSWORD', 'Admin@123456'),
    name: optional('ADMIN_NAME', 'System Admin'),
  },
  paymentNotifyEmail: optional('PAYMENT_NOTIFY_EMAIL', ''),
  videoMeetings: {
    supportNotifyEmail: optional('SUPPORT_NOTIFY_EMAIL', ''),
    salesEnabled: optionalBool('SALES_MEETINGS_ENABLED', false),
    supportAvatarEnabled: optionalBool('SUPPORT_AVATAR_ENABLED', true),
    salesAvatarEnabled: optionalBool('SALES_AVATAR_ENABLED', true),
    avatarUseAiAggregator: optionalBool('AVATAR_USE_AI_AGGREGATOR', false),
    supportAgentsJson: optional('SUPPORT_AGENTS_JSON', ''),
    salesAgentsJson: optional('SALES_AGENTS_JSON', ''),
    defaultDurationMinutes: optionalNumber('MEETING_DEFAULT_DURATION_MIN', 30),
    /** Free booked calls per account per rolling week. One keeps the calendar open for everyone. */
    freeMeetingsPerWeek: optionalNumber('MEETING_FREE_PER_WEEK', 1),
    /** A free call cannot run longer than this, even if the client asks for more. */
    freeMaxMinutes: optionalNumber('MEETING_FREE_MAX_MINUTES', 30),
    support: {
      agentName: optional('SUPPORT_AGENT_NAME', 'Mila'),
      agentTitle: optional('SUPPORT_AGENT_TITLE', 'Technical support'),
      agentAvatarUrl: optional('SUPPORT_AGENT_AVATAR_URL', ''),
      voiceId: optional('SUPPORT_AGENT_VOICE_ID', ''),
      persona: optional('SUPPORT_AGENT_PERSONA', ''),
      greeting: optional('SUPPORT_AGENT_GREETING', ''),
    },
    sales: {
      agentName: optional('SALES_AGENT_NAME', 'Nikola'),
      agentTitle: optional('SALES_AGENT_TITLE', 'Prodajni konsultant'),
      agentAvatarUrl: optional('SALES_AGENT_AVATAR_URL', ''),
      voiceId: optional('SALES_AGENT_VOICE_ID', ''),
      persona: optional('SALES_AGENT_PERSONA', ''),
      greeting: optional('SALES_AGENT_GREETING', ''),
    },
    zoom: {
      accountId: optional('ZOOM_ACCOUNT_ID', ''),
      clientId: optional('ZOOM_CLIENT_ID', ''),
      clientSecret: optional('ZOOM_CLIENT_SECRET', ''),
    },
    googleMeet: {
      supportRoomUrl: optional('SUPPORT_GOOGLE_MEET_URL', ''),
      salesRoomUrl: optional('SALES_GOOGLE_MEET_URL', ''),
    },
    avatarMedia: {
      /** Redosled TTS provajdera: elevenlabs,cartesia */
      ttsChain: optional('AVATAR_TTS_PROVIDER_CHAIN', 'elevenlabs,cartesia'),
      /** Redosled video provajdera: heygen,d-id,live_portrait */
      videoChain: optional('AVATAR_VIDEO_PROVIDER_CHAIN', 'heygen,d-id,live_portrait'),
      clientMemoryEnabled: optionalBool('AVATAR_CLIENT_MEMORY_ENABLED', true),
      heygenApiKey: optional('HEYGEN_API_KEY', ''),
      didApiKey: optional('DID_API_KEY', ''),
      cartesiaApiKey: optional('CARTESIA_API_KEY', ''),
      cartesiaVoiceId: optional('CARTESIA_VOICE_ID', ''),
      cartesiaModelId: optional('CARTESIA_MODEL_ID', 'sonic-2'),
      /** APEX_LIVE_PORTRAIT_* is the legacy name, still read so existing deployments keep working. */
      livePortraitUrl: envFirst('LIVE_PORTRAIT_API_URL', 'APEX_LIVE_PORTRAIT_API_URL'),
      livePortraitKey: envFirst('LIVE_PORTRAIT_API_KEY', 'APEX_LIVE_PORTRAIT_API_KEY'),
    },
  },
  rateLimit: {
    windowMs: optionalNumber('RATE_LIMIT_WINDOW_MS', 900000),
    max: optionalNumber('RATE_LIMIT_MAX', 2000),
  },
  /** OMI assistant spend guards — see modules/omi/omi-usage-config.ts for full env list. */
  omiUsage: {
    monthlyBudgetUsd: optionalNumber('OMI_MONTHLY_BUDGET_USD', 50),
    dailyBudgetUsd: optionalNumber('OMI_DAILY_BUDGET_USD', 5),
    budgetReservePercent: optionalNumber('OMI_BUDGET_RESERVE_PERCENT', 20),
    anonymousDailyMessages: optionalNumber('OMI_ANONYMOUS_DAILY_MESSAGES', 20),
    anonymousHourlyMessages: optionalNumber('OMI_ANONYMOUS_HOURLY_MESSAGES', 24),
    authDailyMessages: optionalNumber('OMI_AUTH_DAILY_MESSAGES', 60),
    authMonthlyMessages: optionalNumber('OMI_AUTH_MONTHLY_MESSAGES', 500),
    ipPerMinute: optionalNumber('OMI_IP_PER_MINUTE', 6),
    ipPerHour: optionalNumber('OMI_IP_PER_HOUR', 40),
    maxMessagesPerConversation: optionalNumber('OMI_MAX_MESSAGES_PER_CONVERSATION', 40),
    maxConcurrency: optionalNumber('OMI_MAX_CONCURRENCY', 2),
  },
  logging: {
    level: optional('LOG_LEVEL', 'info'),
    file: optional('LOG_FILE', 'logs/atina.log'),
  },
  forge: {
    vaultPath: resolveForgeVaultPath(process.env.FORGE_VAULT_PATH),
    minReserveRsd: optionalNumber('FORGE_MIN_RESERVE_RSD', 0),
    hardStopMode: optionalBool('FORGE_HARD_STOP_MODE', false),
  },
  monitoring: {
    enabled: optionalBool('MONITORING_ENABLED', true),
    /** Periodic probe suite so admin Monitoring stays fresh (default every 5 min). */
    schedulerEnabled: optionalBool('MONITORING_SCHEDULER_ENABLED', true),
    schedulerIntervalMs: optionalNumber('MONITORING_SCHEDULER_INTERVAL_MS', 300_000),
    workflowTemplateSuccessAlertThreshold: optionalNumber(
      'WORKFLOW_TEMPLATE_SUCCESS_ALERT_THRESHOLD',
      80
    ),
    /** Bearer token for GET /metrics from outside the internal network (empty = internal only). */
    metricsToken: optional('METRICS_TOKEN', ''),
  },
  /** Admin marketing intelligence — observe/recommend only (autonomyLevel default 1). */
  marketing: {
    enabled: optionalBool('MARKETING_ENGINE_ENABLED', true),
    autonomyLevel: optionalNumber('MARKETING_AUTONOMY_LEVEL', 1),
    /** When true + credentials present, Google/Meta adapters pull LIVE spend. */
    adsLiveSync: optionalBool('MARKETING_ADS_LIVE_SYNC', false),
    resendWebhookSecret: optional('RESEND_WEBHOOK_SECRET', ''),
  },
  features: {
    scraper: optionalBool('ENABLE_SCRAPER', true),
    scraperDirectFallbackEnabled: optionalBool('SCRAPER_DIRECT_FALLBACK_ENABLED', false),
    automation: optionalBool('ENABLE_AUTOMATION', true),
    crm: optionalBool('ENABLE_CRM', true),
    analytics: optionalBool('ENABLE_ANALYTICS', true),
  },
  pricing: {
    eurUsdRate: optionalNumber('PRICING_EUR_USD_RATE', 0.92),
    targetMarginPct: optionalNumber('PRICING_TARGET_MARGIN_PCT', 35),
    yearlyInfraDiscount: optionalNumber('PRICING_YEARLY_INFRA_DISCOUNT', 0.85),
    defaultTamUsd: optionalNumber('PRICING_DEFAULT_TAM_USD', 50_000),
    competitionDiscountMax: optionalNumber('PRICING_COMPETITION_DISCOUNT_MAX', 0.25),
    resourceUnitCosts: {
      aiUsdPer1kTokens: optionalNumber('PRICING_COST_AI_USD_PER_1K_TOKENS', 0.002),
      scraperUsdPerRun: optionalNumber('PRICING_COST_SCRAPER_USD_PER_RUN', 0.05),
      infraUsdPerHour: optionalNumber('PRICING_COST_INFRA_USD_PER_HOUR', 2),
      supportUsdPerHour: optionalNumber('PRICING_COST_SUPPORT_USD_PER_HOUR', 25),
      storageUsdPerGbMonth: optionalNumber('PRICING_COST_STORAGE_USD_PER_GB', 0.1),
    },
    paymentProviders: {
      manual: {
        feeRate: optionalNumber('PRICING_FEE_MANUAL_RATE', 0),
        fixedEur: optionalNumber('PRICING_FEE_MANUAL_FIXED_EUR', 0),
      },
      kriptoman: {
        feeRate: optionalNumber('PRICING_FEE_KRIPTOMAN_RATE', 0.015),
        fixedEur: optionalNumber('PRICING_FEE_KRIPTOMAN_FIXED_EUR', 0),
      },
      stripe: {
        feeRate: optionalNumber('PRICING_FEE_STRIPE_RATE', 0.029),
        fixedEur: optionalNumber('PRICING_FEE_STRIPE_FIXED_EUR', 0.25),
      },
      paypal: {
        feeRate: optionalNumber('PRICING_FEE_PAYPAL_RATE', 0.034),
        fixedEur: optionalNumber('PRICING_FEE_PAYPAL_FIXED_EUR', 0.35),
      },
      wise: {
        feeRate: optionalNumber('PRICING_FEE_WISE_RATE', 0),
        fixedEur: optionalNumber('PRICING_FEE_WISE_FIXED_EUR', 0),
      },
    },
    tierMultipliers: {
      budget: optionalNumber('PRICING_TIER_BUDGET', 0.7),
      standard: optionalNumber('PRICING_TIER_STANDARD', 0.92),
      premium: optionalNumber('PRICING_TIER_PREMIUM', 1.22),
      regulated: optionalNumber('PRICING_TIER_REGULATED', 1.5),
      nonprofit: optionalNumber('PRICING_TIER_NONPROFIT', 0.58),
    },
  },
  /** Split client payments: resources, tax reserve, fees, owner net, system reinvest. */
  revenueAllocation: {
    ownerTaxReserveRate: optionalNumber('OWNER_TAX_RESERVE_RATE', 0),
    systemReinvestRate: optionalNumber('REVENUE_SYSTEM_REINVEST_RATE', 0.2),
    planResourceReservePct: optionalNumber('REVENUE_PLAN_RESOURCE_RESERVE_PCT', 0.18),
  },
  autonomy: {
    enabled: optionalBool('AUTONOMY_ENABLED', false),
    autoStartScheduler: optionalBool('AUTONOMY_AUTO_START_SCHEDULER', false),
    tickIntervalMs: optionalNumber('AUTONOMY_TICK_INTERVAL_MS', 300_000),
    autoDeploy: optionalBool('AUTONOMY_AUTO_DEPLOY', false),
    gitRepoPath: optional('AUTONOMY_GIT_REPO_PATH', ''),
    generatedDir: optional('AUTONOMY_GENERATED_DIR', 'data/generated-verticals'),
    maxVerticalsPerTick: optionalNumber('AUTONOMY_MAX_VERTICALS_PER_TICK', 3),
    realEcosystemRuns: optionalBool('AUTONOMY_REAL_ECOSYSTEM_RUNS', true),
    categoryRolloutEnabled: optionalBool('AUTONOMY_CATEGORY_ROLLOUT_ENABLED', true),
    categoryRolloutMaxCategoriesPerTick: optionalNumber('AUTONOMY_CATEGORY_ROLLOUT_MAX_CATEGORIES', 1),
    categoryRolloutBatchSize: optionalNumber('AUTONOMY_CATEGORY_ROLLOUT_BATCH_SIZE', 8),
    /** freelance = samo online poslovi (#1–25); legacy_smb = SMB dodatak; all = svih 50 */
    rolloutSegment: optional('AUTONOMY_ROLLOUT_SEGMENT', 'freelance'),
    /** Closed-loop vertical growth after vertical/retainer fulfillment (AI spend). Off by default. */
    closedLoopVerticalGrowthEnabled: optionalBool('CLOSED_LOOP_VERTICAL_GROWTH_ENABLED', false),
    closedLoopMonthlyAiCapUsd: optionalNumber('CLOSED_LOOP_MONTHLY_AI_CAP_USD', 25),
    evolutionRunTestsOnDeploy: optionalBool('AUTONOMY_EVOLUTION_RUN_TESTS', true),
    evolutionCodeEditEnabled: optionalBool('AUTONOMY_EVOLUTION_CODE_EDIT', true),
    /** Optional absolute path to generated-verticals-index.json on host monorepo */
    webGeneratedIndexPath: optional('AUTONOMY_WEB_GENERATED_INDEX_PATH', ''),
    budget: {
      initialUsd: optionalNumber('AUTONOMY_INITIAL_BUDGET_USD', 50),
      maxSpendPerTickUsd: optionalNumber('AUTONOMY_MAX_SPEND_PER_TICK_USD', 2),
      maxSpendPerDayUsd: optionalNumber('AUTONOMY_MAX_SPEND_PER_DAY_USD', 10),
      minReserveUsd: optionalNumber('AUTONOMY_MIN_RESERVE_USD', 15),
      revenueReinvestRate: optionalNumber('AUTONOMY_REVENUE_REINVEST_RATE', 0.2),
      marketingEnabled: optionalBool('AUTONOMY_MARKETING_ENABLED', false),
      marketingMinPriority: optionalNumber('AUTONOMY_MARKETING_MIN_PRIORITY', 40),
      costs: {
        research: optionalNumber('AUTONOMY_COST_RESEARCH_USD', 0.2),
        generate: optionalNumber('AUTONOMY_COST_GENERATE_USD', 0.05),
        deploy: optionalNumber('AUTONOMY_COST_DEPLOY_USD', 0.1),
        aiLearn: optionalNumber('AUTONOMY_COST_AI_LEARN_USD', 0.08),
        marketing: optionalNumber('AUTONOMY_COST_MARKETING_USD', 0.5),
      },
    },
    telegram: {
      botToken: optional('TELEGRAM_BOT_TOKEN', ''),
      chatId: optional('TELEGRAM_CHAT_ID', ''),
      notifyAutonomy: optionalBool('AUTONOMY_TELEGRAM_NOTIFY', true),
    },
  },
  outreach: {
    /** Explicit go-live for cold/warm mass send (process-send). Default false — STATUS-KANON safety lock. */
    sendEnabled: optionalBool('OUTREACH_SEND_ENABLED', false),
    warmupMode: optionalBool('OUTREACH_WARMUP_MODE', true),
    domainWarmupComplete: optionalBool('OUTREACH_DOMAIN_WARMUP_COMPLETE', false),
    dailyCap: optionalNumber('OUTREACH_DAILY_CAP', 20),
    fallbackNotifyEmail: optional('OUTREACH_FALLBACK_EMAIL', optional('ADMIN_EMAIL', '')),
    /** Dev: šalji draftove na fallback email bez domain warmup (ne za produkciju). */
    devSendToFallback: optionalBool('OUTREACH_DEV_SEND_TO_FALLBACK', false),
    /** resend = direct SMTP/Resend send · instantly = push leads to Instantly campaign */
    emailProvider: optional('OUTREACH_EMAIL_PROVIDER', 'resend'),
    /** Cold outbound From (use a separate, warmed sending domain — never the transactional one). */
    fromEmail: optional('OUTREACH_FROM_EMAIL', ''),
    fromName: optional('OUTREACH_FROM_NAME', ''),
    /** Public HTTPS endpoint of GET/POST /api/v1/outreach/unsubscribe — required before any cold send. */
    unsubscribeBaseUrl: optional('OUTREACH_UNSUBSCRIBE_BASE_URL', ''),
    /** Optional mailto for List-Unsubscribe (in addition to the one-click URL). */
    unsubscribeMailto: optional('OUTREACH_UNSUBSCRIBE_MAILTO', ''),
    /** HMAC secret for unsubscribe tokens. Empty → JWT_SECRET. */
    unsubscribeSecret: optional('OUTREACH_UNSUBSCRIBE_SECRET', ''),
    /** Max cold emails per recipient domain per UTC day. */
    perDomainDailyCap: optionalNumber('OUTREACH_PER_DOMAIN_DAILY_CAP', 1),
    /** Require a NeverBounce/ZeroBounce `valid` result before each cold send (no verifier → nothing is sent). */
    requireVerifiedEmail: optionalBool('OUTREACH_REQUIRE_VERIFIED_EMAIL', true),
    /** Accept catch-all verification results (higher bounce risk). */
    allowCatchAll: optionalBool('OUTREACH_ALLOW_CATCH_ALL', false),
    /** Comma list of allowed role local-parts (info, kontakt, …). Empty → built-in list. */
    allowedRoleLocalParts: optional('OUTREACH_ALLOWED_ROLE_LOCALPARTS', ''),
    /** Lawful basis recorded on drafts whose source does not set one. */
    defaultLawfulBasis: optional('OUTREACH_DEFAULT_LAWFUL_BASIS', 'legitimate_interest_b2b'),
    /**
     * DE/AT/CH: UWG §7(2) Nr. 3 requires prior consent for advertising email, B2B included.
     * Keep false unless counsel signs off; then only consent/existing_customer leads are sent there.
     */
    dachAllowLegitimateInterest: optionalBool('OUTREACH_DACH_ALLOW_LEGITIMATE_INTEREST', false),
    /**
     * Owner override (off by default): allow legitimate_interest_b2b to public role inboxes in DE/AT/CH.
     * Requires working unsubscribe URL + sender Impressum on every cold email (existing compliance gates).
     */
    dachOwnerB2bPublicOverride: optionalBool('OUTREACH_DACH_OWNER_B2B_PUBLIC_OVERRIDE', false),
  },
  instantly: {
    apiKey: optional('INSTANTLY_API_KEY', ''),
    campaignId: optional('INSTANTLY_CAMPAIGN_ID', ''),
    baseUrl: optional('INSTANTLY_API_BASE', 'https://api.instantly.ai'),
  },
  hunt: {
    /** Comma list of JobBoardKind to skip (default: government). */
    excludePlatformKinds: parseCsvList(optional('HUNT_EXCLUDE_PLATFORM_KINDS', 'government'), [
      'government',
    ]),
    /** Only create outbound/CRM rows with company (non-free-mail) emails. */
    companyEmailsOnly: optionalBool('HUNT_COMPANY_EMAILS_ONLY', true),
    /**
     * LinkedIn Jobs / Indeed and other aggregators often restrict automated scraping.
     * Default false — hunts skip aggregator platforms unless this is explicitly true.
     */
    scrapeAggregatorsEnabled: optionalBool('HUNT_SCRAPE_AGGREGATORS_ENABLED', false),
    /**
     * LinkedIn, Upwork and Fiverr forbid automated scraping in their terms, and no robots.txt check exists.
     * LEGAL REVIEW REQUIRED before setting this to true; it unblocks those hosts for every scraper path.
     */
    restrictedPlatformsEnabled: optionalBool('SCRAPE_RESTRICTED_PLATFORMS_ENABLED', false),
    /** Rank public job postings by heat score before persisting hot_clients (no send). */
    hotRankEnabled: optionalBool('HUNT_HOT_RANK_ENABLED', false),
    /** Max postings per platform when HUNT_HOT_RANK_ENABLED (0 = no limit). */
    hotRankMaxPerPlatform: optionalNumber('HUNT_HOT_RANK_MAX_PER_PLATFORM', 25),
  },
  /**
   * External AI vendor stack (Clay, Intercom, Make, Jasper, Devin, …).
   * Keys + connection URLs only — product adapters land later.
   * Catalog/status: modules/billing/lib/external-ai-stack.ts
   */
  externalAiStack: {
    clayApiKey: optional('CLAY_API_KEY', ''),
    salesforgeApiKey: optional('SALESFORGE_API_KEY', ''),
    intercomApiKey: optional('INTERCOM_API_KEY', ''),
    intercomAppId: optional('INTERCOM_APP_ID', ''),
    sierraApiKey: optional('SIERRA_API_KEY', ''),
    makeApiKey: optional('MAKE_API_KEY', ''),
    makeWebhookUrl: optional('MAKE_WEBHOOK_URL', ''),
    n8nApiKey: optional('N8N_API_KEY', ''),
    n8nBaseUrl: optional('N8N_BASE_URL', ''),
    rampApiKey: optional('RAMP_API_KEY', ''),
    vicAiApiKey: optional('VIC_AI_API_KEY', ''),
    jasperApiKey: optional('JASPER_API_KEY', ''),
    predisApiKey: optional('PREDIS_API_KEY', ''),
    devinApiKey: optional('DEVIN_API_KEY', ''),
    replitAgentApiKey: optional('REPLIT_AGENT_API_KEY', ''),
    crewaiApiKey: optional('CREWAI_API_KEY', ''),
    crewaiBaseUrl: optional('CREWAI_BASE_URL', ''),
    langchainApiKey: optional('LANGCHAIN_API_KEY', ''),
    langchainProject: optional('LANGCHAIN_PROJECT', ''),
    instantlyApiKey: optional('INSTANTLY_API_KEY', ''),
  },
  /** B2B lead baze (Apollo, Hunter, …) + email verify — fazno paljenje LEAD_DATABASE_ROLLOUT_PHASE F0–F5 */
  leadDatabases: {
    enabled: optionalBool('LEAD_DATABASE_ENABLED', false),
    rolloutPhase: optional('LEAD_DATABASE_ROLLOUT_PHASE', 'F0'),
    enrichOnHuntOverride: optionalBool('LEAD_ENRICH_ON_HUNT', false),
    maxPerRun: optionalNumber('LEAD_ENRICH_MAX_PER_RUN', 10),
    providerChain: parseCsvList(
      optional('LEAD_DATABASE_PROVIDER_CHAIN', 'apollo,hunter,lusha,snov'),
      ['apollo', 'hunter', 'lusha', 'snov']
    ),
    emailVerifyChain: parseCsvList(
      optional('EMAIL_VERIFICATION_PROVIDER_CHAIN', 'neverbounce,zerobounce'),
      ['neverbounce', 'zerobounce']
    ),
    apolloApiKey: optional('APOLLO_API_KEY', ''),
    hunterApiKey: optional('HUNTER_API_KEY', ''),
    lushaApiKey: optional('LUSHA_API_KEY', ''),
    snovApiKey: optional('SNOV_API_KEY', ''),
    snovUserId: optional('SNOV_USER_ID', ''),
    zoominfoApiKey: optional('ZOOMINFO_API_KEY', ''),
    zoominfoApiUrl: optional('ZOOMINFO_API_URL', ''),
    neverbounceApiKey: optional('NEVERBOUNCE_API_KEY', ''),
    zerobounceApiKey: optional('ZEROBOUNCE_API_KEY', ''),
  },
  slack: {
    webhookUrl: optional('SLACK_WEBHOOK_URL', ''),
  },
  retainerScheduler: {
    enabled: optionalBool('RETAINER_SCHEDULER_ENABLED', true),
    /** Daily check for monthly lead-gen retainer runs */
    intervalMs: optionalNumber('RETAINER_SCHEDULER_INTERVAL_MS', 86_400_000),
  },
  /**
   * Continuous lead machine (1000-package catalog industries).
   * When funded + lead DB on, rotates industries without stalling on single failures.
   */
  leadMachine: {
    continuousEnabled: optionalBool('LEAD_MACHINE_CONTINUOUS', false),
    autoWhenFunded: optionalBool('LEAD_MACHINE_AUTO_WHEN_FUNDED', true),
    monthlyBudgetEur: optionalNumber('OWNER_MONTHLY_BUDGET_EUR', 0),
    industriesPerTick: optionalNumber('LEAD_MACHINE_INDUSTRIES_PER_TICK', 2),
    dailyIndustryCap: optionalNumber('LEAD_MACHINE_DAILY_INDUSTRY_CAP', 40),
    intervalMs: optionalNumber('LEAD_MACHINE_INTERVAL_MS', 900_000),
  },
  ownerInbound: {
    /** Owner Telegram + email → Omi reply (internal ops; no outreach). */
    enabled: optionalBool('OMI_OWNER_INBOUND_ENABLED', false),
    /** When true, webhooks compute replies but do not call Telegram/Resend send APIs. */
    dryRun: optionalBool('OMI_OWNER_INBOUND_DRY_RUN', false),
    telegramWebhookSecret: optional('TELEGRAM_WEBHOOK_SECRET', ''),
    /** Comma-separated sender emails allowed for inbound owner mail. Empty → ADMIN_EMAIL + CONTACT_EMAIL_TO. */
    allowedSenderEmails: parseCsvList(optional('OMI_OWNER_INBOUND_EMAILS', ''), []),
    /** Resend inbound webhook signing secret (falls back to RESEND_WEBHOOK_SECRET). */
    resendInboundWebhookSecret: optional(
      'RESEND_INBOUND_WEBHOOK_SECRET',
      optional('RESEND_WEBHOOK_SECRET', ''),
    ),
    /** Inbound mailbox on your Resend receiving domain (for documentation / routing checks). */
    inboundMailbox: optional('OMI_OWNER_INBOUND_MAILBOX', ''),
  },
  liveCallAvatar: {
    enabled: optionalBool('LIVE_CALL_AVATAR_ENABLED', false),
    allowStub: optionalBool('LIVE_CALL_AVATAR_ALLOW_STUB', true),
    providerChain: optional('LIVE_AVATAR_PROVIDER_CHAIN', 'heygen,d-id,stub'),
    maxDurationMinutes: optionalNumber('LIVE_CALL_MAX_MINUTES', 30),
    /** Real HeyGen / D-ID sessions per account per rolling week. Stub sessions do not count. */
    freeSessionsPerWeek: optionalNumber('LIVE_AVATAR_FREE_SESSIONS_PER_WEEK', 1),
    humanHandoffEnabled: optionalBool('LIVE_CALL_HUMAN_HANDOFF_ENABLED', true),
    heygenLiveApiKey: optional('HEYGEN_LIVE_API_KEY', ''),
    heygenDefaultAvatarId: optional('HEYGEN_DEFAULT_AVATAR_ID', ''),
    didAgentsApiKey: optional('DID_AGENTS_API_KEY', ''),
    didDefaultAgentId: optional('DID_DEFAULT_AGENT_ID', ''),
    didAgentIdByPersona: {
      mila: optional('DID_AGENT_ID_MILA', ''),
      stefan: optional('DID_AGENT_ID_STEFAN', ''),
      nikola: optional('DID_AGENT_ID_NIKOLA', ''),
    },
    recallApiKey: optional('RECALL_API_KEY', ''),
    recallApiBase: optional('RECALL_API_BASE', 'https://api.recall.ai/api/v1'),
    recallWebhookUrl: optional('RECALL_WEBHOOK_URL', ''),
    recallWebhookSecret: optional('RECALL_WEBHOOK_SECRET', ''),
    deepgramApiKey: optional('DEEPGRAM_API_KEY', ''),
    sttProvider: optional('LIVE_STT_PROVIDER', 'deepgram'),
    ttsStreaming: optionalBool('LIVE_TTS_STREAMING', true),
  },
};

export type Config = typeof config;

if (
  config.app.isProd &&
  config.payments.mode === 'manual' &&
  !config.payments.allowManualInProduction
) {
  throw new Error(
    'PAYMENTS_MODE=manual is blocked in production. Set ALLOW_MANUAL_PAYMENTS_IN_PRODUCTION=true if intentional.'
  );
}

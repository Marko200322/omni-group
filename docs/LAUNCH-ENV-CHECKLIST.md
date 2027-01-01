# Launch env checklist (production)

Names, purpose, and whether each variable is required for launch. **No values here** — real values
live only in the VPS `.env` files (`atina-platform/atina/.env.docker.prod`, `apps/omnigroup-web/.env.production`,
root `.env.docker.prod`), which are never committed.

Sources: `.env.docker.prod.example`, `atina-platform/atina/.env.example`, `atina-platform/atina/.env.docker.prod.example`,
`apps/omnigroup-web/.env.production.example`, `apps/omnigroup-web/.env.example`, plus the actual reads in
`atina-platform/atina/src/config/index.ts` and `process.env.*` in Atina and web code (phase-10 branch).

Legend: **REQUIRED** = launch blocker if missing/wrong · **REQUIRED\*** = required for the stated feature to work ·
optional = safe default or feature stays off.

## 1. Atina API (`atina-platform/atina/.env.docker.prod`)

### Core runtime and secrets

| Variable | Purpose | Status |
| --- | --- | --- |
| `NODE_ENV` | Must be `production` (enables prod guards, hides dev reset tokens). | REQUIRED |
| `PORT` | API port inside the container (compose maps it). | optional (3000) |
| `APP_URL` | Public API base URL (`https://api.<domain>`), used in links. | REQUIRED |
| `WEB_APP_URL` | Public web URL; used in emails (reset links, delivery links, portal paths). | REQUIRED |
| `JWT_SECRET` | Access-token signing; ≥32 chars, not the placeholder (API refuses to boot otherwise). Also verifies rate-limit user keys. | REQUIRED |
| `JWT_REFRESH_SECRET` | Refresh-token signing; ≥32 chars, different from `JWT_SECRET`. | REQUIRED |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | Token lifetimes. Access tokens are stateless: logout, password change and 2FA enable do not revoke them, so a leaked token works until it expires. The web refreshes silently (middleware, ~2 min before expiry, and again on any 401), so a short access lifetime costs nothing. Refresh tokens rotate on every use; "remember me" keeps 90 days. | `15m` / `30d` (code default) |
| `JWT_REFRESH_REUSE_GRACE_SECONDS` | A rotated refresh token presented again within this many seconds is treated as a parallel-tab race (request refused, session kept). Later reuse revokes the whole login session (audit event `auth_refresh_token_reuse`). | optional (`30`) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | Seeded admin account; password must not be the dev default (boot guard). | REQUIRED |
| `DB_HOST` / `DB_PORT` / `DB_NAME` / `DB_USER` / `DB_PASSWORD` / `DB_SSL` | Postgres connection; `DB_PASSWORD` must not be the dev default (boot guard). | REQUIRED |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` / `REDIS_DB` | Redis (queues, health). | REQUIRED |
| `OAUTH_BRIDGE_SECRET` | Shared secret for web → API OAuth login bridge (falls back to `JWT_SECRET`). Must match the web value. | REQUIRED\* (OAuth) |
| (2FA) | No extra variable: 2FA challenge tokens and the AES key for stored TOTP secrets are derived from `JWT_SECRET`. **Rotating `JWT_SECRET` makes every enrolled 2FA secret undecryptable** — users would need 2FA reset by an admin. | — |

### Payments (Serbian company — plan for manual IBAN first)

Stripe does **not** onboard Serbian (RS) companies directly (verify at stripe.com/global before relying on it).
For launch, manual IBAN transfer is the primary path; PayPal and Wise are the realistic card/online options.

| Variable | Purpose | Status |
| --- | --- | --- |
| `PAYMENTS_MODE` | `manual` for IBAN-only launch (`sandbox`/`live` only with a working card provider). | REQUIRED |
| `ALLOW_MANUAL_PAYMENTS_IN_PRODUCTION` | Must be `true` when `PAYMENTS_MODE=manual` in production, or the API refuses to boot. | REQUIRED |
| `MANUAL_PAYMENT_ACCOUNT_NAME` | Account holder shown on proforma; checkout returns 402 "Manual bank transfer is not enabled" without it. | REQUIRED |
| `MANUAL_PAYMENT_IBAN` | IBAN shown on proforma; required together with the account name. | REQUIRED |
| `MANUAL_PAYMENT_BANK` / `MANUAL_PAYMENT_SWIFT` | Bank name and SWIFT/BIC for foreign (EUR) clients. | REQUIRED (SWIFT for non-RS clients) |
| `MANUAL_PAYMENT_CURRENCY` | Currency in client-site shop transfer instructions. Package and plan checkouts use their own currency (packages are always EUR, plans follow the checkout currency), so this no longer relabels EUR amounts on proformas/invoices. | optional (`EUR`) |
| `MANUAL_PAYMENT_REFERENCE_PREFIX` | Transfer reference prefix (poziv na broj). Older `ATINA-…` references stay valid; payments are matched by id, not by prefix. | optional (`OMNI`) |
| `MANUAL_PAYMENT_NOTE` | Extra note on payment instructions. | optional |
| `PAYMENTS_MANUAL_ENABLED` | Set `false` only to hide the manual method. | optional |
| `COMPANY_LEGAL_NAME` / `COMPANY_TAX_ID` / `COMPANY_ADDRESS` | Issuer block on proforma and invoices (`COMPANY_TAX_ID` = PIB, registered address). | REQUIRED (legal invoices) |
| `COMPANY_REGISTRATION_NUMBER` | Matični broj (MB), printed as "Matični broj / Reg. no." in the seller block and the PDF footer. | REQUIRED (legal invoices) |
| `INVOICE_REVERSE_CHARGE_ENABLED` | VAT note on proforma + invoice for **foreign** buyers, chosen by the buyer's country (checkout `buyer_country`; older orders: the VAT ID prefix). EU + valid VAT ID → EU reverse charge, GB → UK reverse charge, other countries → outside scope (čl. 12. st. 4. ZPDV). `false` hides the foreign notes only; Serbian buyers always get the domestic treatment. Full table and accountant checklist: [INVOICE-TAX-TREATMENT.md](INVOICE-TAX-TREATMENT.md). | optional (`true`) |
| `INVOICE_REVERSE_CHARGE_NOTE` | Note for **EU** business buyers with a valid VAT ID (the default text adds "PDV broj primaoca / Customer VAT ID: …"). Empty → built-in SR + EN text: "Promet nije predmet oporezivanja PDV-om u Republici Srbiji – mesto prometa usluge je u inostranstvu (član 12. stav 4. ZPDV) … / Not subject to Serbian VAT – place of supply is abroad … Reverse charge (Art. 196 Directive 2006/112/EC)". **TODO (accountant): confirm wording before the first foreign invoice.** | optional (default text) |
| `INVOICE_UK_REVERSE_CHARGE_NOTE` | Note for **UK** buyers (GB, `XI…`). Empty → "Outside the scope of Serbian VAT – place of supply is abroad (čl. 12. st. 4. ZPDV) … UK reverse charge (section 8 VAT Act 1994)" in SR + EN. **TODO (accountant): confirm wording.** | optional (default text) |
| `INVOICE_FOREIGN_B2B_NOTE` | Note for other foreign business buyers (US, CH, NO, …) and EU buyers without a valid VAT ID. Empty → the same "not subject to Serbian VAT, place of supply abroad (čl. 12. st. 4. ZPDV)" text in SR + EN, without the EU Directive reference. **TODO (accountant): confirm wording.** | optional (default text) |
| `INVOICE_VAT_STATUS` | Seller VAT status: `not_in_vat_system` or `in_vat_system`. For **Serbian buyers** it decides the VAT: outside the system → "PDV nije obračunat … (član 33. ZPDV)"; in the system → VAT at `INVOICE_DOMESTIC_VAT_RATE` split out of the paid amount (subtotal + VAT row) and a SEF line on invoices. Any other value → production boot warning. **TODO (accountant): choose before launch.** | REQUIRED (legal invoices, or a preset in `INVOICE_VAT_STATUS_NOTE`) |
| `INVOICE_VAT_STATUS_NOTE` | Seller VAT status line printed on every proforma, invoice and invoice email. `not_in_vat_system` → "Obveznik nije u sistemu PDV-a. / The supplier is not registered for VAT in Serbia.", `in_vat_system` → "Obveznik je u sistemu PDV-a. / …registered for VAT…" (a preset key here also sets the status when `INVOICE_VAT_STATUS` is empty), anything else is printed as written. Empty → the preset text for `INVOICE_VAT_STATUS`; both empty → no line (production boot warning). | REQUIRED unless `INVOICE_VAT_STATUS` is set |
| `INVOICE_DOMESTIC_VAT_RATE` / `INVOICE_DOMESTIC_NOTE` | Serbian buyers only: VAT rate while in the VAT system (prices are treated as VAT-inclusive), and an optional replacement for the domestic VAT box text. **TODO (accountant): confirm rate, wording and VAT-inclusive pricing.** | optional (`20`, default text) |
| `INVOICE_SEF_NOTE` | SEF (e-faktura) line on final invoices to Serbian buyers. Empty → "Faktura se izdaje i u Sistemu elektronskih faktura (SEF); ovaj PDF je informativna kopija." while in the VAT system; `off` → never; other text → printed as written. There is **no SEF integration**: the invoice must be issued in SEF by hand. | optional |
| `INVOICE_PLACE_OF_ISSUE` | Mesto izdavanja on proforma/invoice. Empty → the city in `COMPANY_ADDRESS` (last comma-separated part, postal code and "Srbija" stripped). | optional |
| `INVOICE_PDF_FONT_PATH` / `INVOICE_PDF_FALLBACK_FONT_PATH` | Proforma/invoice PDF font. Empty → bundled DejaVu Sans (Latin incl. č/ć/đ/ä/ö/ü/ß, Greek, Cyrillic, Hebrew). The fallback font is used only for characters the body font lacks — point it at a Noto Sans CJK file if you invoice Chinese/Japanese/Korean buyers. Dates on PDFs and invoice emails are ISO `YYYY-MM-DD`. Preview the layout with `npm run invoice:samples -- <outDir>` in `atina-platform/atina` (placeholder company data). | optional |
| `PAYMENT_NOTIFY_EMAIL` | Where "payment pending review" mails go, and the contact address printed on every invoice and proforma. Falls back to `ADMIN_EMAIL`, which would print the admin login on client documents, so set a public billing address (e.g. `billing@omnigrouptech.com`). | REQUIRED |
| `CONTRACT_DOCUMENTS_ENABLED` / `CONTRACT_DOCUMENTS_DIR` | Every manual checkout issues an order form (a services agreement above €5,000), with the DPA as an annex, attached to the proforma email and again to the invoice email; proforma and contract are listed under Dashboard → Documents. Files live in `CONTRACT_DOCUMENTS_DIR` (Docker volume `order_documents`, backed up by `scripts/vps-atina-pg-backup.sh`). Contracts carry a NACRT · DRAFT watermark until counsel approves the templates (`lawyerApproved` in `contract-templates.ts`). | optional (`true`, `data/order-documents`) |
| `ESIGN_PROVIDER` / `YOUSIGN_API_KEY` / `YOUSIGN_WEBHOOK_SECRET` | E-signature through Yousign (eIDAS). Without a key, buyers accept the contract by click in the portal; both paths record time, IP, user agent, template version and the SHA-256 of the accepted PDF (`order_document_events`). Register the webhook `https://<api-host>/api/v1/payments/esign/yousign/webhook` (events `signature_request.done`, `.declined`, `.expired`) and copy its secret. While templates are drafts, signature requests are sent only against the sandbox URL; production signing starts once the templates are approved. | optional (click acceptance) |
| `YOUSIGN_API_BASE_URL` / `YOUSIGN_SIGNATURE_LEVEL` | `https://api-sandbox.yousign.app/v3` (default) or `https://api.yousign.app/v3`. Level `advanced_electronic_signature` (default, eIDAS AES: SMS code, needs a mobile number in E.164 on the buyer's profile, otherwise that request falls back to `electronic_signature`), `electronic_signature` or `qualified_electronic_signature` (AES/QES must be enabled on the Yousign plan). | optional |
| `ESIGN_SELLER_SIGNER_NAME` / `ESIGN_SELLER_SIGNER_EMAIL` | Company signatory added as second signer on services and partner agreements. Empty → only the buyer signs. | optional |
| `PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET` / `PAYPAL_WEBHOOK_ID` / `PAYPAL_MODE` | PayPal checkout for packages and plans (`PAYPAL_MODE=live` for real money). Offered only when all three keys are set; webhook `https://<api>/api/v1/payments/paypal/webhook` (setup: `docs/DEPLOY-NEW-SERVER.md` §6.4). | REQUIRED\* (PayPal) |
| `PAYPAL_SUBSCRIPTIONS_ENABLED` / `PAYPAL_SUBSCRIPTION_GRACE_DAYS` | Automatic monthly renewal through PayPal Subscriptions for the Care plan, SaaS plans and the monthly packages (default `true` when PayPal is on; `false` hides the renew buttons, existing subscriptions keep billing). Grace days after a cancelled/suspended subscription's paid period before the product's lapse hook runs (default `7`). Needs the 8 subscription webhook events (`docs/DEPLOY-NEW-SERVER.md` §6.4 and §6.6). | optional |
| `WISE_API_KEY` / `WISE_PROFILE_ID` | Wise payment instructions / reconciliation. | REQUIRED\* (Wise) |
| `FINANCE_KEY` or `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PUBLISHABLE_KEY` | Stripe card checkout + webhook verification. Leave unset unless a Stripe account exists for the legal entity. | optional (likely unavailable for RS) |
| `STARTER_PRICE_ID` … `ENTERPRISE_YEARLY_PRICE_ID`, `FOUNDING_STRIPE_COUPON_ID` | Stripe price/coupon ids for platform plans. | optional (Stripe only) |
| `KRIPTOMAN_*` | Crypto checkout. | optional (off) |
| `PRICING_FEE_*_RATE` / `PRICING_FEE_*_FIXED_EUR` | Provider fee assumptions used in margin math. | optional |

### Email (Resend) and notifications

| Variable | Purpose | Status |
| --- | --- | --- |
| `RESEND_API_KEY` | Transactional email: password reset, proforma/receipt, delivery email with PDF attachments. Without it (and without SMTP) clients get **no** reset links or delivery emails; deliveries still complete and are downloadable in the portal. | REQUIRED |
| `CONTACT_EMAIL_FROM` / `EMAIL_FROM` / `EMAIL_FROM_NAME` | Sender address/name for all client mail (Resend, SMTP and the comms relay); the domain must be verified in Resend. Unset → `"Omni Group Tech" <noreply@omnigrouptech.com>`. `EMAIL_FROM` wins over `CONTACT_EMAIL_FROM`. | REQUIRED |
| `BRAND_NAME` | Customer-facing company name on invoices, proformas and as the default sender name. `APP_NAME` stays the internal platform name. | optional (`Omni Group Tech`) |
| (boot warnings) | With `NODE_ENV=production` the API logs `[config]` warnings (it still boots) when neither `RESEND_API_KEY` nor `SMTP_USER` is set, when `EMAIL_FROM`/`CONTACT_EMAIL_FROM` are empty, when any of `COMPANY_LEGAL_NAME`, `COMPANY_TAX_ID`, `COMPANY_ADDRESS`, `COMPANY_REGISTRATION_NUMBER` is empty, when both `INVOICE_VAT_STATUS` and `INVOICE_VAT_STATUS_NOTE` are empty, when `INVOICE_VAT_STATUS` is not a recognised value, or when the status is unknown because `INVOICE_VAT_STATUS_NOTE` is custom text. The admin readiness payload exposes the same as `transactionalEmailConfigured` / `missingCompanyLegalFields`. | — |
| `RESEND_WEBHOOK_SECRET` | Verifies Resend delivery/bounce webhooks. | optional |
| `SMTP_ENABLED` / `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASSWORD` | SMTP fallback when Resend fails. | optional (recommended fallback) |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | Owner alerts: payment pending (confirm in admin), fulfillment failed, delivery email failed, QA. Without them the owner may miss bank transfers waiting for confirmation. | REQUIRED (operationally) |
| `ADMIN_TELEGRAM_NOTIFY` | Set `false` to mute admin Telegram alerts. | optional |
| `AUTONOMY_TELEGRAM_NOTIFY` | Autonomy-loop Telegram messages. | optional |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web push notifications. | optional |
| `SUPPORT_NOTIFY_EMAIL` | Support ticket notifications. | optional |

### AI (document generation, OMI assistant)

| Variable | Purpose | Status |
| --- | --- | --- |
| `AI_URL` | OpenAI-compatible endpoint (e.g. OpenRouter). Without AI, packages use deterministic templates (still pass QA, less tailored). | REQUIRED (quality) |
| `AI_KEY` (or `OPENROUTER_API_KEY`) | Key for `AI_URL`. | REQUIRED (quality) |
| `AI_MODEL` | Default model id. | optional (`openrouter/auto`) |
| `OMI_API_URL` / `OMI_API_KEY` | Separate key for the OMI chat assistant (falls back to `AI_*`). | optional |
| `OMI_SIMPLE_MODEL` / `OMI_PRIMARY_MODEL` / `OMI_EXPERT_MODEL` | OMI model routing. | optional |
| `OMI_DAILY_BUDGET_USD` / `OMI_MONTHLY_BUDGET_USD` / `OMI_*_MESSAGES` / `OMI_IP_PER_*` | OMI spend and abuse guards. | optional (set budgets before launch) |
| `TAVILY_API_KEY` | Web search for research-heavy packages. | optional |

### Factory phase, pricing, intro promo

Launch runs **M6**: set `FACTORY_PHASE=M6` in `atina-platform/atina/.env.docker.prod` and `NEXT_PUBLIC_FACTORY_PHASE=M6`
in the root `.env.docker.prod` (web build arg). `docker-compose.prod.yml` defaults both the API (`FACTORY_PHASE`) and
the web (`NEXT_PUBLIC_FACTORY_PHASE`) to `M6`; the web Dockerfile does the same. Keep the env files at `M6` as well so
API and web stay aligned if compose defaults are overridden. Without `FACTORY_PHASE` the API infers the phase:
`AUTONOMY_ENABLED=false` + `ENABLE_SCRAPER=false` → M0 (budget ≤ €250) or M1; otherwise M6. Autonomy is now off by
default, so a missing `FACTORY_PHASE` would charge M0/M1 prices while the web shows M6. The API logs a warning at
boot in production when it is missing.

| Variable | Purpose | Status |
| --- | --- | --- |
| `FACTORY_PHASE` (and web `NEXT_PUBLIC_FACTORY_PHASE`) | Price/feature phase `M0`–`M6` (or `AUTO`); API and web must match. | REQUIRED |
| `FACTORY_PHASE_AUTO` / `FACTORY_PHASE_AUTO_STATE_PATH` | Auto-advance phase from revenue. | optional (off) |
| `OWNER_MONTHLY_BUDGET_EUR` (web `NEXT_PUBLIC_MONTHLY_BUDGET_EUR`) | Owner budget; influences inferred phase and lean mode. | REQUIRED (set to the real budget, e.g. 550–600) |
| `OWNER_TAX_RESERVE_RATE` | Tax reserve share in revenue allocation (e.g. `0.25`). | optional (0) |
| `DELIVERABLE_INTRO_PROMO` | First-N clients intro discount on packages (default ON). | optional (default on) |
| `DELIVERABLE_INTRO_DISCOUNT_PCT` | Intro discount % (default 18). | optional |
| `DELIVERABLE_INTRO_MAX_SLOTS` | Number of intro clients (default 50). | optional |
| `DELIVERABLE_INTRO_START_ISO` | Only payments after this date count toward the slots (default 2026-10-09). Set to launch day so test payments do not consume slots. | REQUIRED (set to launch date) |
| `FOUNDING_CLIENT_PROMO` / `NEXT_PUBLIC_FOUNDING_CLIENT_*` | Platform-plan founding promo. | optional |
| `ANCHOR_MULTIPLIER` / `NEXT_PUBLIC_ANCHOR_MULTIPLIER` | Global anchor price multiplier; API and web must match. | optional (1) |
| `PHASE` | Legacy product phase label (`v2`). | optional |

### Fulfillment, monitoring, schedulers

| Variable | Purpose | Status |
| --- | --- | --- |
| `DELIVERABLE_FULFILLMENT_ENABLED` | Automated delivery after payment confirmation. | optional (true) |
| `DELIVERABLE_FULFILLMENT_REQUIRE_QA` | Hold deliveries for admin approval before the client sees them. Recommended `true` for the first clients. | optional (false) |
| `DELIVERABLE_FULFILLMENT_AUTO_CHECKLIST` / `_BLOCK_UNTIL_CHECKLIST` / `_MAX_CHECKLIST_RETRIES` / `_MAX_RETRY_ATTEMPTS` / `_LEARNING_LOOP` / `_MEMORY_NAMESPACE` | Quality-gate behaviour. | optional (safe defaults) |
| `MONITORING_ENABLED` / `MONITORING_SCHEDULER_ENABLED` / `MONITORING_SCHEDULER_INTERVAL_MS` | Health probes + admin Monitoring panel (compose passes the interval). | optional (on, 300000) |
| `METRICS_TOKEN` | `GET /metrics` answers only direct internal connections (loopback/private network, no proxy headers) or callers sending `Authorization: Bearer <token>` / `X-Metrics-Token`. Caddy drops untokened `/metrics` with 404. Set it only for an external scraper. Public `/health` returns `status`, `db`, `redis`, `timestamp` only; details stay at admin `/api/v1/admin/health`. | optional (internal only) |
| `RETAINER_SCHEDULER_ENABLED` / `RETAINER_SCHEDULER_INTERVAL_MS` | Monthly retainer deliverable refresh (does not charge). | optional (on, daily) |
| `UPLOAD_STORAGE` / `UPLOAD_DIR` / `UPLOAD_MAX_BYTES` | Client document uploads (needs the upload volume). | optional |
| `FORGE_VAULT_PATH` | Titan Forge SQLite vault path; must not be set to an empty string. | optional |
| `LOG_LEVEL` / `LOG_FILE` | Logging. | optional |

### Autonomy, outreach, lead machine (keep OFF at launch unless budgeted)

| Variable | Purpose | Status |
| --- | --- | --- |
| `AUTONOMY_ENABLED` / `AUTONOMY_AUTO_START_SCHEDULER` / `AUTONOMY_EVOLUTION_CODE_EDIT` | Autonomy loop; keep `false`. `docker-compose.prod.yml` now defaults both to `false` (it used to force `true` over the env file); turn on only by setting them in the root `.env.docker.prod`. | optional (off) |
| `ENABLE_SCRAPER` | Scraper feature (default true; affects inferred phase). | optional |
| `SCRAPER_ALLOW_PRIVATE_HOSTS` | `true` lets the scraper / URL preview fetch loopback, private and link-local addresses. Local development only — **never set in production** (SSRF into Postgres/Redis/Astra/metadata). | leave unset |
| `OUTREACH_SEND_ENABLED` / `OUTREACH_EMAIL_PROVIDER` / `OUTREACH_DAILY_CAP` / `OUTREACH_WARMUP_MODE` / `OUTREACH_DOMAIN_WARMUP_COMPLETE` / `INSTANTLY_*` | Cold outreach sending; only after domain warm-up and with a separate sending domain. | optional |
| `LEAD_DATABASE_ENABLED` / `LEAD_DATABASE_ROLLOUT_PHASE` / `LEAD_LIVE_HARVEST_ON_KICKOFF` / `APOLLO_API_KEY` / `HUNTER_API_KEY` / `SNOV_*` / `LEAD_MACHINE_*` | Lead enrichment / kickoff harvest / continuous lead machine (costs money per lookup). Keep harvest and `LEAD_MACHINE_CONTINUOUS` **false** at launch. | optional (off) |
| `MARKETING_ENGINE_ENABLED` / `MARKETING_ADS_LIVE_SYNC` / `GOOGLE_ADS_*` / `META_ADS_*` / `LINKEDIN_*` | Marketing engine and ads sync. | optional (off) |
| `REINVESTMENT_ENABLED` / `REINVESTMENT_BANK_PROVIDER` | Reinvestment engine. | optional (off) |
| `LIVE_CALL_AVATAR_*`, `HEYGEN_*`, `DID_*`, `ELEVENLABS_*`, `CARTESIA_*`, `DEEPGRAM_API_KEY`, `RECALL_*` | Live-call / avatar providers. | optional (off) |

### Rate limits and auth safety (must NOT be set in production)

| Variable | Purpose | Status |
| --- | --- | --- |
| `RATE_LIMIT_DISABLED` | Disables every limiter — local E2E only. | must be **unset** |
| `AUTH_EXPOSE_RESET_TOKEN` / `AUTH_EXPOSE_RESET_TOKEN_ON_EMAIL_FAIL` | Return reset tokens in HTTP responses — dev only; ignored when `NODE_ENV=production`. | must be **unset** |
| `TRUST_PROXY` | Express `trust proxy` so `req.ip` is the visitor behind Caddy / the web BFF. Unset = `loopback, linklocal, uniquelocal` (trust only loopback + private Docker peers; a client hitting a published port from the internet cannot spoof `X-Forwarded-For`). Also accepts `false`, a hop count (`1`), or an IP/CIDR list. Avoid `true`. | optional (default is right for `docker-compose.prod.yml`) |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS`, `AUTH_RATE_LIMIT_*`, `PAYMENTS_RATE_LIMIT_*`, `PASSWORD_RESET_*`, `PUBLIC_CHAT_RATE_LIMIT_*` | Limiter tuning. | optional |

## 2. Web (`apps/omnigroup-web/.env.production`)

`NEXT_PUBLIC_*` values are baked in at **build** time — rebuild the image after changing them.

| Variable | Purpose | Status |
| --- | --- | --- |
| `NODE_ENV` | `production`. | REQUIRED |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL (SEO, links). | REQUIRED |
| `NEXT_PUBLIC_ATINA_API_BASE` | Public API URL for browser calls. | REQUIRED |
| `ATINA_API_BASE` | Server-side BFF → API URL inside Docker (`http://atina-api:3000`). | REQUIRED |
| `SESSION_SECRET` (or `AUTH_SESSION_SECRET`) | Session cookie signing; the web throws in production without it. | REQUIRED |
| `COOKIE_SECURE` | `true` on HTTPS. | REQUIRED |
| `REGISTRATION_ENABLED` / `NEXT_PUBLIC_REGISTRATION_ENABLED` | Self-serve registration; in production it is **closed unless `true`** — required for self-serve purchases. | REQUIRED |
| `NEXT_PUBLIC_PROD_MODE` | `lean` (minimal API spend) or `full`. | optional (`lean`) |
| `NEXT_PUBLIC_FACTORY_PHASE` / `NEXT_PUBLIC_FACTORY_PHASE_AUTO` | Must match the API phase so displayed prices equal charged prices. | REQUIRED |
| `NEXT_PUBLIC_MONTHLY_BUDGET_EUR` | Mirrors `OWNER_MONTHLY_BUDGET_EUR`. | optional |
| `NEXT_PUBLIC_COMPANY_LEGAL_NAME` / `NEXT_PUBLIC_COMPANY_TAX_ID` / `NEXT_PUBLIC_COMPANY_ADDRESS` | Legal footer / imprint. | REQUIRED (legal) |
| `NEXT_PUBLIC_COMPANY_REGISTRATION_NUMBER` / `NEXT_PUBLIC_COMPANY_REPRESENTATIVE` | MB and the authorised representative (direktor) — required by the German Impressum (§ 5 DDG, § 18 Abs. 2 MStV). | REQUIRED\* (DE market) |
| `NEXT_PUBLIC_COMPANY_REGISTER` / `NEXT_PUBLIC_COMPANY_PHONE` | Register name (empty → "Agentur für Wirtschaftsregister der Republik Serbien (APR)") and optional phone on the Impressum. | optional |
| `NEXT_PUBLIC_HOSTING_PROVIDER` / `NEXT_PUBLIC_GDPR_EU_REPRESENTATIVE` | Hosting provider (name + address) and GDPR Art. 27 EU representative, shown in `/de/datenschutz` and `/legal/privacy` when set. | REQUIRED\* (DE market: hosting) / open question (Art. 27) |
| `NEXT_PUBLIC_GDPR_UK_REPRESENTATIVE` | UK GDPR Art. 27 UK representative (name + address), shown in `/legal/privacy` when set; empty → "will be published before launch" placeholder. | open question (UK Art. 27) |
| `NEXT_PUBLIC_DE_MARKET_ENABLED` | `true` publishes `/de`, `/de/impressum`, `/de/datenschutz`, the DE footer links and sitemap entries; otherwise those routes 404. Baked at `next build`. **TODO (lawyer): review Impressum + Datenschutz before enabling.** The Impressum shows an "incomplete" notice while any § 5 DDG field above is empty. | optional (`false`) |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Support address shown on the site. | REQUIRED |
| `RESEND_API_KEY` / `CONTACT_EMAIL_FROM` / `CONTACT_EMAIL_TO` | Contact-form email. | REQUIRED |
| `CONTACT_CRM_INGRESS_EMAIL` / `CONTACT_CRM_INGRESS_PASSWORD` / `CONTACT_SLACK_WEBHOOK_URL` | Fallback lead capture when Resend is down (at least one recommended). | optional |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` / `ADMIN_TELEGRAM_NOTIFY` | Telegram ping on new contact. | optional (recommended) |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | Google sign-in (button appears only when both set). | optional |
| `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` | GitHub sign-in. | optional |
| `OAUTH_BRIDGE_SECRET` | Must equal the API value when OAuth is on. | REQUIRED\* (OAuth) |
| `ATINA_JWT_SECRET` / `JWT_SECRET` | Optional local verification of API tokens. | optional |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` / `STRIPE_SECRET_KEY` | Stripe on the web side (shop). | optional (Stripe only) |
| `NEXT_PUBLIC_DELIVERABLE_INTRO_*` / `NEXT_PUBLIC_FOUNDING_CLIENT_*` / `NEXT_PUBLIC_ANCHOR_MULTIPLIER` | Must mirror the API promo/anchor settings. | optional |
| `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` / `NEXT_PUBLIC_GTM_ID` / `NEXT_PUBLIC_GOOGLE_ADS_ID` / `NEXT_PUBLIC_META_PIXEL_ID` | Analytics / ads pixels (cookie consent applies). | optional |
| `UPLOAD_STORAGE` / `UPLOAD_DIR` / `UPLOAD_MAX_BYTES` | Document uploads via BFF. | optional |
| `BFF_AUTH_RATE_LIMIT_MAX` / `BFF_CONTACT_RATE_LIMIT_MAX` | BFF limiter tuning. | optional |
| `BFF_FORWARD_CLIENT_IP` | `true` = server-side BFF calls send the visitor IP (right-most `X-Forwarded-For` from Caddy) to the API. Without it every anonymous BFF call (login, register, reset, OMI public chat, contact, and the server-rendered public client sites `/sites/*` and `/solutions/*`) shares the web container IP and one rate-limit bucket (OMI public chat: 6/min for the whole site). It is also the IP stored with B2B terms and contract acceptances (`b2b_terms_acceptances`); without it they record the web container's address. Enable **only** when web is reachable solely via Caddy (`WEB_PORT=127.0.0.1:3010`). | REQUIRED (behind Caddy) |
| `ALLOW_DEMO_AUTH` | Demo login — must be unset in production. | must be **unset** |

## 3. Root compose (`.env.docker.prod`)

| Variable | Purpose | Status |
| --- | --- | --- |
| `DB_NAME` / `DB_USER` / `DB_PASSWORD` | Postgres container credentials (must match the Atina values). | REQUIRED |
| `ATINA_PORT` / `WEB_PORT` | Host port bindings. With Caddy (`--profile tls`) bind to loopback: `127.0.0.1:3000` / `127.0.0.1:3010` (Docker-published ports bypass ufw). Public ports only for `-SkipTls` staging. | REQUIRED |
| `SITE_DOMAIN` / `API_DOMAIN` | Caddy TLS profile domains (only if using Caddy instead of host nginx). | REQUIRED\* (Caddy) |
| `AUTONOMY_ENABLED` / `AUTONOMY_AUTO_START_SCHEDULER` | Keep `false`. | optional |
| `MONITORING_SCHEDULER_INTERVAL_MS` | Passed to `atina-api`. | optional |

## 4. Pre-launch verification

Step-by-step fresh-server procedure (Serbian): [`DEPLOY-NEW-SERVER.md`](./DEPLOY-NEW-SERVER.md).

1. API boots with `NODE_ENV=production` (boot guards cover JWT, DB, and admin secrets and the manual-payment flag) and
   logs no `[config]` warning about the email provider, `EMAIL_FROM` or `COMPANY_*`.
2. `GET /api/v1/payments/methods` lists `manual` as available (IBAN + account name set).
3. Register → login → manual checkout → admin confirm → delivery completes → client downloads artifacts
   (`python3 scripts/e2e-fulfillment-all-packages.py --web-base https://<domain> --ids setup-quick`, run with a
   throw-away client against production only if you accept a real fulfillment record).
4. Forgot-password sends an email (Resend domain verified) and the HTTP response contains **no** token.
5. Telegram receives "payment pending" when a client marks a transfer as sent.
6. Web prices match API checkout amounts (same `FACTORY_PHASE`, intro promo and anchor settings).
7. Real client IP reaches the API: `docker compose -f docker-compose.prod.yml --env-file .env.docker.prod logs atina-api | grep "trust proxy"`
   shows the expected value, and login audit rows / rate-limit buckets show visitor IPs, not `172.x` Docker addresses.

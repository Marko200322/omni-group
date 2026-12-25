import { config } from '../../../config';
import { AuthorizationError, ValidationError } from '../../../utils/errors';
import { assertFactoryModule } from '../../billing/lib/factory-phase-guard';
import { getAiClient, getLeadDatabaseService } from '../../../integrations';
import type { EmailVerifyResult, LeadRecord } from '../../../integrations/lead-databases/types';
import { NotificationsService } from '../../notifications/service/notifications.service';
import { resolveVerticalDeliveryPack } from '../lib/vertical-delivery-resolver';
import { renderOutreachEmailMarkdown } from '../templates/vertical-templates';
import { OutboundQueueRepository, type OutboundMessageRow, type OutboundStatus } from '../repository/outbound-queue.repository';
import {
  generateJobHuntEmail,
  isJobPostingContext,
  jobHuntToOutboundMarkdown,
  normalizeJobPostingContext,
} from '../../client-hunter/lib/job-hunt-copy';
import { getInstantlyClient } from '../../../integrations/instantly-client';
import { isCompanyEmail } from '../../client-hunter/lib/company-email';
import {
  buildListUnsubscribeHeaders,
  buildUnsubscribeToken,
  buildUnsubscribeUrl,
  classifyRecipientAddress,
  evaluateLawfulBasis,
  isDachRecipient,
  normalizeLawfulBasis,
  resolveDraftLawfulBasis,
  parseRoleLocalParts,
  renderComplianceFooter,
  resolveSenderIdentity,
  verifyUnsubscribeToken,
  type SenderIdentityInput,
} from '../lib/outbound-compliance';
import {
  OutreachSuppressionRepository,
  type SuppressionReason,
} from '../repository/outreach-suppression.repository';

function suppressionMatches(
  row: { email: string | null; domain: string | null },
  email: string,
): boolean {
  const normalized = email.trim().toLowerCase();
  if (row.email && row.email.trim().toLowerCase() === normalized) return true;
  if (row.email || !row.domain) return false;
  const domain = normalized.slice(normalized.lastIndexOf('@') + 1);
  const blocked = row.domain.trim().toLowerCase();
  return domain === blocked || domain.endsWith(`.${blocked}`);
}

function splitLeadName(full?: string | null): { firstName?: string; lastName?: string } {
  const parts = (full ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { firstName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export type OutboundQueueStats = {
  emailProvider: string;
  instantlyConfigured: boolean;
  sendEnabled: boolean;
  warmupComplete: boolean;
  warmupMode: boolean;
  dailyCap: number;
  sentToday: number;
  remainingToday: number;
  byStatus: Record<string, number>;
  compliance: {
    ready: boolean;
    missing: string[];
    perDomainDailyCap: number;
    requireVerifiedEmail: boolean;
    verifierConfigured: boolean;
    dachAllowLegitimateInterest: boolean;
    dachOwnerB2bPublicOverride: boolean;
  };
};

function parseOutreachMarkdown(md: string): { subject: string; bodyText: string; bodyHtml: string } {
  const subjectMatch =
    md.match(/\*\*Subject A:\*\*\s*(.+)/) ?? md.match(/\*\*Betreff:\*\*\s*(.+)/);
  const subject = subjectMatch?.[1]?.trim() ?? 'Angebot — Atina Automatisierung';
  const parts = md.split('---');
  const bodySection = parts.length >= 2 ? parts[1] : md;
  const bodyText = bodySection
    .replace(/\*\*Subject [AB]:\*\*.*\n/g, '')
    .replace(/\{\{[^}]+\}\}/g, '')
    .trim();
  const bodyHtml = bodyText
    .split('\n\n')
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('\n');
  return { subject, bodyText, bodyHtml };
}

export type OutboundSendResult = {
  processed: number;
  sent: number;
  blocked: number;
  deferred: number;
  failed: number;
};

export type RecipientGateResult =
  | { action: 'send'; verification: EmailVerifyResult | null }
  | { action: 'block'; reason: string }
  | { action: 'defer'; reason: string };

type OutboundComplianceContext = {
  identity: SenderIdentityInput;
  unsubscribeBaseUrl: string;
  unsubscribeSecret: string;
};

function resolveUnsubscribeSecret(): string {
  return config.outreach.unsubscribeSecret.trim() || config.jwt.secret;
}

/** Fail closed: no cold send without sender identification and a working public unsubscribe endpoint. */
export function resolveOutboundComplianceContext(): OutboundComplianceContext {
  const company = config.payments.manual;
  const identity = resolveSenderIdentity({
    legalName: company.companyLegalName,
    address: company.companyAddress,
    taxId: company.companyTaxId,
    registrationNumber: company.companyRegistrationNumber,
    contactEmail: config.outreach.fromEmail,
  });
  const missing = identity.ok ? [] : [...identity.missing];
  const unsubscribeBaseUrl = config.outreach.unsubscribeBaseUrl.trim();
  const isProd = config.app.env === 'production';
  if (!unsubscribeBaseUrl || (isProd && !unsubscribeBaseUrl.startsWith('https://'))) {
    missing.push('OUTREACH_UNSUBSCRIBE_BASE_URL (public https URL of /api/v1/outreach/unsubscribe)');
  }
  const secret = resolveUnsubscribeSecret();
  if (isProd && (!secret || secret === 'change-me-in-production')) {
    missing.push('OUTREACH_UNSUBSCRIBE_SECRET');
  }
  if (!identity.ok || missing.length) {
    throw new ValidationError(`Outbound send blocked — compliance config missing: ${missing.join(', ')}`, {
      missing,
    });
  }
  return { identity, unsubscribeBaseUrl, unsubscribeSecret: secret };
}

function describeComplianceReadiness(): OutboundQueueStats['compliance'] {
  let missing: string[] = [];
  try {
    resolveOutboundComplianceContext();
  } catch (err) {
    const details = (err as { details?: { missing?: string[] } }).details;
    missing = details?.missing ?? [err instanceof Error ? err.message : String(err)];
  }
  const verifierConfigured = getLeadDatabaseService().getStatus().verifyEmailsAvailable;
  if (config.outreach.requireVerifiedEmail && !verifierConfigured) {
    missing.push('NEVERBOUNCE_API_KEY or ZEROBOUNCE_API_KEY (+ lead database verify phase)');
  }
  return {
    ready: missing.length === 0,
    missing,
    perDomainDailyCap: config.outreach.perDomainDailyCap,
    requireVerifiedEmail: config.outreach.requireVerifiedEmail,
    verifierConfigured,
    dachAllowLegitimateInterest: config.outreach.dachAllowLegitimateInterest,
    dachOwnerB2bPublicOverride: config.outreach.dachOwnerB2bPublicOverride,
  };
}

function messageLawfulBasis(msg: OutboundMessageRow): string | null {
  const fromMeta = msg.metadata?.lawful_basis;
  return msg.lawful_basis ?? (typeof fromMeta === 'string' ? fromMeta : null);
}

function messageSourceUrl(msg: OutboundMessageRow): string | null {
  const fromMeta = msg.metadata?.source_url;
  return msg.source_url ?? (typeof fromMeta === 'string' ? fromMeta : null);
}

function messageLocale(msg: OutboundMessageRow): string | null {
  const v = msg.metadata?.locale;
  return typeof v === 'string' ? v : null;
}

export class OutboundQueueService {
  private readonly repo = new OutboundQueueRepository();
  private readonly notifications = new NotificationsService();
  private readonly suppressions = new OutreachSuppressionRepository();

  async getStats(): Promise<OutboundQueueStats> {
    const sentTodayResult = await this.repo.countSentToday();
    const sentToday = parseInt(sentTodayResult.rows[0]?.count ?? '0', 10);
    const statusRows = await this.repo.countByStatus();
    const byStatus: Record<string, number> = {};
    for (const row of statusRows.rows as Array<{ status?: string; count: string }>) {
      if (row.status) byStatus[row.status] = parseInt(row.count, 10);
    }
    const dailyCap = config.outreach.dailyCap;
    const instantly = getInstantlyClient();
    return {
      emailProvider: config.outreach.emailProvider,
      instantlyConfigured: instantly.isConfigured(),
      sendEnabled: config.outreach.sendEnabled,
      warmupComplete: config.outreach.domainWarmupComplete,
      warmupMode: config.outreach.warmupMode,
      dailyCap,
      sentToday,
      remainingToday: Math.max(0, dailyCap - sentToday),
      byStatus,
      compliance: describeComplianceReadiness(),
    };
  }

  async createDraftFromVertical(input: {
    userId?: string | null;
    verticalSlug: string;
    category: string;
    name: string;
    researchData?: Record<string, unknown> | null;
    leadEmail?: string | null;
    leadName?: string | null;
    leadCompany?: string | null;
    source?: string;
    scrapeContext?: Record<string, unknown>;
    /** Where the address was found (public page / provider) — logged per lead. */
    sourceUrl?: string | null;
    lawfulBasis?: string | null;
    locale?: string | null;
  }): Promise<OutboundMessageRow> {
    const pack = resolveVerticalDeliveryPack({
      slug: input.verticalSlug,
      category: input.category,
      name: input.name,
      researchData: input.researchData ?? null,
    });

    let markdown = renderOutreachEmailMarkdown(pack);
    const ai = getAiClient();
    if (input.scrapeContext && isJobPostingContext(input.scrapeContext)) {
      const jobCtx = normalizeJobPostingContext(input.scrapeContext);
      const email = await generateJobHuntEmail(jobCtx, {
        model: process.env.HUNT_GEMINI_MODEL?.trim(),
      });
      markdown = jobHuntToOutboundMarkdown(email);
    } else if (ai.isConfigured() && input.scrapeContext) {
      try {
        const rec = await ai.fetchRecommendations({
          mode: 'outreach-email',
          verticalSlug: input.verticalSlug,
          category: input.category,
          query: `Write a short cold email for ${pack.displayName}. Context: ${JSON.stringify(input.scrapeContext).slice(0, 500)}`,
          intensity: 60,
        });
        if (rec?.recommendations?.[0]) {
          markdown = `${markdown}\n\n<!-- AI variant -->\n${rec.recommendations[0]}`;
        }
      } catch {
        /* template-only outreach when AI unavailable */
      }
    }

    const parsed = parseOutreachMarkdown(markdown);
    const initialStatus: OutboundStatus = config.outreach.domainWarmupComplete ? 'queued' : 'draft';

    const { rows } = await this.repo.insert({
      userId: input.userId,
      verticalSlug: input.verticalSlug,
      category: input.category,
      leadEmail: input.leadEmail,
      leadName: input.leadName,
      leadCompany: input.leadCompany,
      subject: parsed.subject,
      bodyHtml: parsed.bodyHtml,
      bodyText: parsed.bodyText,
      status: initialStatus,
      source: input.source ?? 'vertical_delivery',
      lawfulBasis: resolveDraftLawfulBasis({
        explicitBasis: input.lawfulBasis,
        leadEmail: input.leadEmail,
        locale: input.locale,
        defaultLawfulBasis: config.outreach.defaultLawfulBasis,
        dachAllowLegitimateInterest: config.outreach.dachAllowLegitimateInterest,
        dachOwnerB2bPublicOverride: config.outreach.dachOwnerB2bPublicOverride,
      }),
      sourceUrl: input.sourceUrl?.trim() || null,
      metadata: {
        ...(input.locale ? { locale: input.locale } : {}),
        warmup_blocked: !config.outreach.domainWarmupComplete,
        subtype: pack.subtype,
        vertical_package_eur: pack.verticalPackageQuoteEur,
        outreach_markdown_preview: markdown.slice(0, 2000),
      },
    });
    return rows[0];
  }

  async createDraftsFromLeads(input: {
    userId: string;
    verticalSlug: string;
    category: string;
    verticalName: string;
    leads: LeadRecord[];
    source?: string;
    locale?: string | null;
  }): Promise<{ created: number; ids: string[]; skipped: Array<{ email: string | null; reason: string }> }> {
    const ids: string[] = [];
    const skipped: Array<{ email: string | null; reason: string }> = [];
    const companyOnly = config.hunt.companyEmailsOnly !== false;
    const roleParts = parseRoleLocalParts(config.outreach.allowedRoleLocalParts);
    const candidates: LeadRecord[] = [];
    for (const lead of input.leads) {
      if (!(companyOnly ? isCompanyEmail(lead.email) : Boolean(lead.email?.trim()))) {
        skipped.push({ email: lead.email, reason: 'not_company_email' });
        continue;
      }
      const role = classifyRecipientAddress(lead.email, roleParts);
      if (!role.ok) {
        skipped.push({ email: lead.email, reason: role.reason });
        continue;
      }
      candidates.push(lead);
    }
    const { rows: suppressionRows } = await this.suppressions.findMatches(
      candidates.map((lead) => lead.email!),
    );
    const eligible: LeadRecord[] = [];
    for (const lead of candidates) {
      if (suppressionRows.some((row) => suppressionMatches(row, lead.email!))) {
        skipped.push({ email: lead.email, reason: 'suppressed' });
        continue;
      }
      eligible.push(lead);
    }
    for (const lead of eligible.slice(0, 5)) {
      const raw = (lead.raw ?? {}) as Record<string, unknown>;
      const sourceUrl =
        (typeof raw.source_url === 'string' && raw.source_url) ||
        lead.linkedinUrl ||
        (lead.companyDomain ? `https://${lead.companyDomain}` : null) ||
        `lead-database:${lead.provider}`;
      const row = await this.createDraftFromVertical({
        userId: input.userId,
        verticalSlug: input.verticalSlug,
        category: input.category,
        name: input.verticalName,
        source: input.source ?? 'lead_database',
        leadEmail: lead.email,
        leadName: [lead.firstName, lead.lastName].filter(Boolean).join(' ') || null,
        leadCompany: lead.company,
        sourceUrl,
        lawfulBasis: typeof raw.lawful_basis === 'string' ? raw.lawful_basis : null,
        locale: input.locale ?? null,
        scrapeContext: {
          provider: lead.provider,
          title: lead.title,
          company_domain: lead.companyDomain,
          verified: lead.verified,
        },
      });
      ids.push(row.id);
    }
    return { created: ids.length, ids, skipped };
  }

  async processSendQueue(): Promise<OutboundSendResult> {
    if (!config.outreach.sendEnabled) {
      throw new AuthorizationError(
        'Outbound send is disabled (OUTREACH_SEND_ENABLED=false). Enable only after P3-A04 go-live.',
      );
    }
    if (!config.outreach.devSendToFallback) {
      assertFactoryModule('outbound_send', 'Outbound send requires factory phase M4+ and domain warmup.');
    }
    const devFallback =
      config.outreach.devSendToFallback && Boolean(config.outreach.fallbackNotifyEmail?.trim());
    const instantlyMode =
      config.outreach.emailProvider === 'instantly' &&
      getInstantlyClient().isConfigured() &&
      !devFallback;
    const empty: OutboundSendResult = { processed: 0, sent: 0, blocked: 0, deferred: 0, failed: 0 };

    if (!config.outreach.domainWarmupComplete && !devFallback && !instantlyMode) {
      return empty;
    }

    const compliance = devFallback ? null : resolveOutboundComplianceContext();

    const stats = await this.getStats();
    const slots = stats.remainingToday;
    if (slots <= 0) {
      return empty;
    }

    const { rows: queued } = devFallback
      ? await this.repo.claimDrafts(Math.min(slots, 10))
      : await this.repo.claimQueued(slots);
    let sent = 0;
    let failed = 0;
    let blocked = 0;
    let deferred = 0;

    for (const msg of queued) {
      const to = devFallback
        ? config.outreach.fallbackNotifyEmail!.trim()
        : msg.lead_email?.trim() || '';
      if (!to) {
        await this.repo.updateStatus(msg.id, 'dead_letter', {
          metadata: { error: 'no_recipient' },
        });
        failed += 1;
        continue;
      }

      const subject = msg.subject;
      let html = msg.body_html;
      let text = msg.body_text ?? '';
      let headers: Record<string, string> = {};
      let verification: EmailVerifyResult | null = null;

      if (compliance) {
        const gate = await this.evaluateRecipientGate(msg, to);
        if (gate.action === 'block') {
          await this.repo.updateStatus(msg.id, 'blocked', {
            metadata: { blocked_reason: gate.reason, blocked_at: new Date().toISOString(), to },
          });
          blocked += 1;
          continue;
        }
        if (gate.action === 'defer') {
          await this.repo.updateStatus(msg.id, 'queued', {
            metadata: { deferred_reason: gate.reason, deferred_at: new Date().toISOString() },
          });
          deferred += 1;
          continue;
        }
        verification = gate.verification;
        const unsubscribeUrl = buildUnsubscribeUrl(
          compliance.unsubscribeBaseUrl,
          buildUnsubscribeToken(to, compliance.unsubscribeSecret),
        );
        const footer = renderComplianceFooter({
          identity: compliance.identity,
          unsubscribeUrl,
          sourceUrl: messageSourceUrl(msg),
          locale: messageLocale(msg) ?? (isDachRecipient(to) ? 'de' : null),
        });
        html = `${html}${footer.html}`;
        text = `${text}${footer.text}`;
        headers = buildListUnsubscribeHeaders(unsubscribeUrl, config.outreach.unsubscribeMailto);
      }

      try {
        let provider: string;
        if (instantlyMode) {
          const name = splitLeadName(msg.lead_name);
          await getInstantlyClient().addLeadsToCampaign([
            {
              email: to,
              firstName: name.firstName ?? null,
              lastName: name.lastName ?? null,
              companyName: msg.lead_company,
              personalization: text.slice(0, 2000) || null,
              customVariables: {
                subject,
                body_html: html,
                outbound_id: msg.id,
                vertical_slug: msg.vertical_slug ?? '',
              },
            },
          ]);
          provider = 'instantly';
        } else if (compliance) {
          const result = await this.notifications.sendOutboundEmail({
            to,
            subject,
            html,
            text,
            from: compliance.identity.contactEmail,
            fromName: config.outreach.fromName.trim() || compliance.identity.legalName,
            headers,
          });
          provider = result.provider;
        } else {
          await this.notifications.sendEmail(to, subject, html, text || undefined);
          provider = 'dev_fallback';
        }
        await this.repo.updateStatus(msg.id, 'sent', {
          sentAt: new Date(),
          metadata: {
            provider,
            ...(compliance
              ? {
                  compliance: {
                    footer: true,
                    list_unsubscribe: Boolean(headers['List-Unsubscribe']),
                    lawful_basis: messageLawfulBasis(msg),
                    source_url: messageSourceUrl(msg),
                    verification: verification ? verification.status : null,
                  },
                }
              : {}),
          },
        });
        sent += 1;
      } catch (err) {
        await this.repo.recordTransientFailure(
          msg.id,
          err instanceof Error ? err.message : String(err),
        );
        failed += 1;
      }
    }

    return { processed: queued.length, sent, blocked, deferred, failed };
  }

  /** Every cold message passes these gates in order; cheap checks first, paid verification last. */
  async evaluateRecipientGate(msg: OutboundMessageRow, to: string): Promise<RecipientGateResult> {
    if (!isCompanyEmail(to)) return { action: 'block', reason: 'blocked_recipient_policy' };
    const role = classifyRecipientAddress(to, parseRoleLocalParts(config.outreach.allowedRoleLocalParts));
    if (!role.ok) return { action: 'block', reason: role.reason };
    const { rows: suppressed } = await this.suppressions.findMatch(to);
    if (suppressed[0]) return { action: 'block', reason: `suppressed:${suppressed[0].reason}` };
    const basis = evaluateLawfulBasis({
      lawfulBasis: messageLawfulBasis(msg),
      sourceUrl: messageSourceUrl(msg),
      dach: isDachRecipient(to, messageLocale(msg)),
      dachAllowLegitimateInterest: config.outreach.dachAllowLegitimateInterest,
      dachOwnerB2bPublicOverride: config.outreach.dachOwnerB2bPublicOverride,
    });
    if (!basis.ok) return { action: 'block', reason: basis.reason };
    const { rows: domainRows } = await this.repo.countSentTodayToDomain(role.domain);
    if (parseInt(domainRows[0]?.count ?? '0', 10) >= Math.max(0, config.outreach.perDomainDailyCap)) {
      return { action: 'defer', reason: 'per_domain_daily_cap' };
    }
    if (!config.outreach.requireVerifiedEmail) return { action: 'send', verification: null };
    const verification = await getLeadDatabaseService().verifyEmail(to);
    if (!verification) return { action: 'defer', reason: 'verification_unavailable' };
    const accepted =
      verification.status === 'valid' ||
      (verification.status === 'catch_all' && config.outreach.allowCatchAll);
    if (!accepted) return { action: 'block', reason: `verification_${verification.status}` };
    return { action: 'send', verification };
  }

  /** One-click / link unsubscribe — idempotent; unknown or forged tokens are rejected. */
  async unsubscribeByToken(token: string | null | undefined, source = 'unsubscribe_link'): Promise<{ email: string }> {
    const email = verifyUnsubscribeToken(token, resolveUnsubscribeSecret());
    if (!email) throw new ValidationError('Invalid unsubscribe link');
    await this.suppressions.addEmail(email, 'unsubscribe', source);
    return { email };
  }

  async addSuppression(input: { email?: string; domain?: string; reason?: SuppressionReason; note?: string }) {
    const reason = input.reason ?? 'manual';
    if (input.email?.trim()) {
      const { rows } = await this.suppressions.addEmail(input.email, reason, 'admin', input.note);
      return { created: rows.length > 0, email: input.email.trim().toLowerCase() };
    }
    if (input.domain?.trim()) {
      const { rows } = await this.suppressions.addDomain(input.domain, reason, 'admin', input.note);
      return { created: rows.length > 0, domain: input.domain.trim().toLowerCase() };
    }
    throw new ValidationError('email or domain is required');
  }

  async listSuppressions(limit = 200) {
    const { rows } = await this.suppressions.list(limit);
    return rows;
  }

  async queueDraftsForWarmupComplete(): Promise<{ queued: number }> {
    if (!config.outreach.domainWarmupComplete) {
      return { queued: 0 };
    }
    const { rows } = await this.repo.promoteDraftsToQueued(200);
    return { queued: rows.length };
  }
}

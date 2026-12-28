import { config } from '../../../config';
import { getAiClient } from '../../../integrations';
import { resolveHuntLocale } from '../data/hunt-locales';
import { findForbiddenClaims, pricingPageUrl, selectPitchPackages, type PitchPackage } from './package-pitch';

const DEFAULT_SENDER = 'Omni Group';

export const EXAMPLE_GERMAN_JOB_POSTING = `Stellenanzeige: Mitarbeiter/in Datenerfassung (m/w/d)
Firma: Müller Logistik GmbH
Standort: Frankfurt am Main
Gehalt: 3.200 € brutto/Monat

Wir suchen ab sofort eine/n zuverlässige/n Mitarbeiter/in für die manuelle Erfassung von Lieferscheinen und Rechnungen in unser SAP-System.
Ihre Aufgaben: Eingangsrechnungen prüfen, Daten in SAP übertragen, Lieferanten per E-Mail kontaktieren, Fehler in Belegen korrigieren, monatliche Reports erstellen.
Voraussetzungen: Sorgfalt, MS Office, erste SAP-Erfahrung von Vorteil. Vollzeit, unbefristet.
Bewerbungen an: bewerbung@mueller-logistik.de`;

export type JobPostingContext = {
  jobPostingText: string;
  locale?: string;
  companyName?: string;
  city?: string;
  roleTitle?: string;
  platformSlug?: string;
  jobUrl?: string;
  salaryGrossMonthlyEur?: number;
  senderName?: string;
};

export type JobHuntEmail = {
  subject: string;
  icebreaker: string;
  offer: string;
  cta: string;
  body: string;
  locale: string;
  /** Packages from the live catalog that the offer names (never the retired "Atina bot" pricing). */
  packages: PitchPackage[];
  pricingUrl: string;
  /** 'ai' when the model output passed the claims filter, otherwise the deterministic template. */
  source: 'ai' | 'template';
  rawModelOutput?: string;
};

const SALARY_PATTERNS: RegExp[] = [
  /(\d{1,2}[.,]\d{3})\s*€?\s*brutto/i,
  /Gehalt:\s*(\d{1,2}[.,]?\d{0,3})\s*€/i,
  /(\d{1,2}[.,]\d{3})\s*€\s*brutto/i,
  /(\d{3,5})\s*€\s*\/\s*Monat/i,
  /€\s*(\d{1,2}[.,]?\d{2,3})\s*(?:per month|\/mo|monthly|mes|mois)/i,
  /(\d{1,2}[.,]?\d{2,3})\s*(?:EUR|€)\s*(?:gross|brutto|monthly)/i,
  /salary[:\s]+€?\s*(\d{1,2}[.,]?\d{2,3})/i,
];

export function parseSalaryFromJobPosting(text: string): number | null {
  for (const re of SALARY_PATTERNS) {
    const m = text.match(re);
    if (!m?.[1]) continue;
    const normalized = m[1].replace(/\./g, '').replace(',', '.');
    const n = Number.parseFloat(normalized);
    if (Number.isFinite(n) && n >= 800 && n <= 25000) return Math.round(n);
  }
  return null;
}

export function buildJobHuntSystemPrompt(localeCode: string): string {
  const locale = resolveHuntLocale(localeCode);
  return `You write ONE short, factual B2B email in ${locale.language} to a company that publicly posted a job ad.

CONTEXT:
- Sender: Omni Group, a software/services company based in Serbia, selling fixed-scope packages.
- Offer ONLY the packages listed in the user JSON ("packages"). Do not invent other products, prices or numbers.
- Position the packages as support for the process behind the role (documentation, integration, tooling) — not as a replacement for the hire.
- Tone: ${locale.formality}. Polite, specific, no pressure, no hype.

FORBIDDEN (legal — misleading advertising): "24/7", "rund um die Uhr", "fehlerfrei", "error-free", "without errors",
guarantees, percentages, savings figures, salary comparisons, claims of replacing employees.

OUTPUT (JSON only, no markdown fences):
{
  "subject": "short subject referencing the job ad",
  "icebreaker": "one sentence: the role/process from the ad",
  "offer": "2-3 sentences naming the listed packages and linking pricing_url",
  "cta": "low-friction question; offer that a short 'no' reply means no further contact"
}

RULES:
- Subject pattern hint: ${locale.subjectPattern}
- Max 120 words total body.
- Write entirely in ${locale.language}.`;
}

export function buildJobHuntUserPrompt(ctx: JobPostingContext, packages: PitchPackage[], pricingUrl: string): string {
  return JSON.stringify(
    {
      job_posting: ctx.jobPostingText.slice(0, 4000),
      company: ctx.companyName ?? null,
      city: ctx.city ?? null,
      role: ctx.roleTitle ?? null,
      platform: ctx.platformSlug ?? null,
      job_url: ctx.jobUrl ?? null,
      locale: ctx.locale ?? 'en',
      packages: packages.map((p) => p.name),
      pricing_url: pricingUrl,
      sender: ctx.senderName ?? DEFAULT_SENDER,
    },
    null,
    2,
  );
}

export function parseJobHuntModelJson(
  content: string,
): Pick<JobHuntEmail, 'subject' | 'icebreaker' | 'offer' | 'cta'> | null {
  const jsonMatch = content.trim().match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    const subject = String(parsed.subject ?? parsed.betreff ?? '').trim();
    const icebreaker = String(parsed.icebreaker ?? '').trim();
    const offer = String(parsed.offer ?? parsed.offer_and_math ?? '').trim();
    const cta = String(parsed.cta ?? '').trim();
    if (!subject || !icebreaker || !offer) return null;
    return { subject, icebreaker, offer, cta };
  } catch {
    return null;
  }
}

export function assembleJobHuntBody(parts: {
  icebreaker: string;
  offer: string;
  cta: string;
  locale: string;
  senderName?: string;
}): string {
  const meta = resolveHuntLocale(parts.locale);
  const greeting = meta.code === 'de' ? 'Guten Tag,' : 'Hello,';
  return [greeting, parts.icebreaker, parts.offer, parts.cta, `${meta.signOff}\n${parts.senderName ?? DEFAULT_SENDER}`].join('\n\n');
}

export function jobHuntToOutboundMarkdown(email: JobHuntEmail): string {
  return `# Outreach — job intercept (${email.locale})

**Subject A:** ${email.subject}

---

${email.body}

---
hunt_mode: job_intercept
locale: ${email.locale}
packages: ${email.packages.map((p) => p.id).join(',')}
`;
}

export function buildFallbackJobHuntEmail(ctx: JobPostingContext): JobHuntEmail {
  const locale = resolveHuntLocale(ctx.locale);
  const de = locale.code === 'de';
  const packages = selectPitchPackages(ctx, locale.code);
  const pricingUrl = pricingPageUrl(config.app.webUrl);
  const role = ctx.roleTitle ?? (de ? 'die ausgeschriebene Stelle' : 'the advertised role');
  const city = ctx.city ?? (de ? 'Ihrer Region' : 'your region');
  const subject = de
    ? `Ihre Stellenanzeige „${role}“ – Unterstützung für den Prozess dahinter`
    : `Your "${role}" job ad – support for the process behind it`;
  const packageList = packages.map((p) => p.name).join(', ');

  const icebreaker = de
    ? `ich habe Ihre Stellenanzeige für ${role} in ${city} gesehen. Bei solchen Aufgaben hilft es oft, den Ablauf zu dokumentieren und wiederkehrende Schritte technisch zu unterstützen – unabhängig davon, wie Sie die Stelle besetzen.`
    : `I saw your job ad for ${role} in ${city}. For this kind of work it often helps to document the process and support repetitive steps with tooling – whichever way you fill the role.`;
  const offer = de
    ? `Wir sind Omni Group, ein Softwaredienstleister aus Serbien, und bieten dafür Pakete mit festem Leistungsumfang an, zum Beispiel: ${packageList}. Leistungen und Listenpreise finden Sie unter ${pricingUrl}.`
    : `We are Omni Group, a software services company based in Serbia, offering fixed-scope packages for this, for example: ${packageList}. Scope and list prices: ${pricingUrl}.`;
  const cta = de
    ? 'Wäre ein kurzer Austausch dazu für Sie interessant? Falls nicht, genügt eine kurze Antwort – dann melden wir uns nicht wieder.'
    : 'Would a short conversation be useful? If not, a one-line reply is enough and we will not contact you again.';

  return {
    subject,
    icebreaker,
    offer,
    cta,
    body: assembleJobHuntBody({ icebreaker, offer, cta, locale: locale.code, senderName: ctx.senderName }),
    locale: locale.code,
    packages,
    pricingUrl,
    source: 'template',
  };
}

export function isJobPostingContext(ctx: Record<string, unknown> | null | undefined): boolean {
  if (!ctx) return false;
  if (ctx.hunt_mode === 'job_intercept' || ctx.hunt_mode === 'german_job_intercept') return true;
  if (typeof ctx.job_posting_text === 'string' && ctx.job_posting_text.length > 40) return true;
  if (typeof ctx.jobPostingText === 'string' && ctx.jobPostingText.length > 40) return true;
  return false;
}

export function normalizeJobPostingContext(scrapeContext: Record<string, unknown>): JobPostingContext {
  const text = String(scrapeContext.job_posting_text ?? scrapeContext.jobPostingText ?? '');
  const locale = String(
    scrapeContext.locale ?? scrapeContext.language ?? (scrapeContext.hunt_mode === 'german_job_intercept' ? 'de' : 'en'),
  )
    .toLowerCase()
    .split('-')[0];
  const salary =
    typeof scrapeContext.salary_gross_monthly_eur === 'number'
      ? scrapeContext.salary_gross_monthly_eur
      : typeof scrapeContext.salaryGrossMonthlyEur === 'number'
        ? scrapeContext.salaryGrossMonthlyEur
        : parseSalaryFromJobPosting(text) ?? 3200;
  return {
    jobPostingText: text,
    locale,
    companyName: scrapeContext.company_name
      ? String(scrapeContext.company_name)
      : scrapeContext.companyName
        ? String(scrapeContext.companyName)
        : undefined,
    city: scrapeContext.city ? String(scrapeContext.city) : undefined,
    roleTitle: scrapeContext.role_title
      ? String(scrapeContext.role_title)
      : scrapeContext.roleTitle
        ? String(scrapeContext.roleTitle)
        : undefined,
    platformSlug: scrapeContext.platform_slug
      ? String(scrapeContext.platform_slug)
      : scrapeContext.platformSlug
        ? String(scrapeContext.platformSlug)
        : undefined,
    jobUrl: scrapeContext.job_url ? String(scrapeContext.job_url) : scrapeContext.jobUrl ? String(scrapeContext.jobUrl) : undefined,
    salaryGrossMonthlyEur: salary,
    senderName: scrapeContext.sender_name ? String(scrapeContext.sender_name) : DEFAULT_SENDER,
  };
}

export async function generateJobHuntEmail(
  ctx: JobPostingContext,
  opts?: { model?: string },
): Promise<JobHuntEmail> {
  const locale = resolveHuntLocale(ctx.locale).code;
  const fullCtx = { ...ctx, locale };
  const fallback = buildFallbackJobHuntEmail(fullCtx);
  const ai = getAiClient();
  if (!ai.isConfigured()) return fallback;

  const model = opts?.model ?? (process.env.HUNT_GEMINI_MODEL?.trim() || 'google/gemini-2.5-flash');

  try {
    const chat = await ai.chatCompletions({
      model,
      maxTokens: 700,
      temperature: 0.3,
      messages: [
        { role: 'system', content: buildJobHuntSystemPrompt(locale) },
        { role: 'user', content: buildJobHuntUserPrompt(fullCtx, fallback.packages, fallback.pricingUrl) },
      ],
    });
    const raw = chat?.content?.trim() ?? '';
    const parsed = parseJobHuntModelJson(raw);
    if (!parsed) return fallback;
    const body = assembleJobHuntBody({ ...parsed, locale, senderName: ctx.senderName });
    if (findForbiddenClaims(`${parsed.subject}\n${body}`).length) return { ...fallback, rawModelOutput: raw };

    return { ...parsed, body, locale, packages: fallback.packages, pricingUrl: fallback.pricingUrl, source: 'ai', rawModelOutput: raw };
  } catch {
    return fallback;
  }
}

// Backward-compatible aliases (German module)
export type GermanJobPostingContext = JobPostingContext;
export type GermanJobHuntEmail = JobHuntEmail & { betreff: string; bodyDe: string };

export const parseSalaryFromGermanPosting = parseSalaryFromJobPosting;
export const isGermanJobPostingContext = isJobPostingContext;
export const normalizeGermanJobPostingContext = normalizeJobPostingContext;
export const generateGermanJobHuntEmail = async (
  ctx: JobPostingContext,
  opts?: { model?: string },
): Promise<GermanJobHuntEmail> => {
  const email = await generateJobHuntEmail({ ...ctx, locale: ctx.locale ?? 'de' }, opts);
  return {
    ...email,
    betreff: email.subject,
    bodyDe: email.body,
  };
};
export const germanJobHuntToOutboundMarkdown = jobHuntToOutboundMarkdown;
export const assembleGermanJobHuntBody = (parts: {
  icebreaker: string;
  offer: string;
  cta: string;
  senderName?: string;
}) => assembleJobHuntBody({ ...parts, locale: 'de' });
export const buildFallbackGermanJobHuntEmail = (ctx: JobPostingContext) => {
  const email = buildFallbackJobHuntEmail({ ...ctx, locale: 'de' });
  return { ...email, betreff: email.subject, bodyDe: email.body };
};
export const parseGermanJobHuntModelJson = parseJobHuntModelJson;
export const buildGermanJobHuntSystemPrompt = () => buildJobHuntSystemPrompt('de');
export const buildGermanJobHuntUserPrompt = buildJobHuntUserPrompt;

import { getAiClient } from '../../../integrations';
import { getDeliverable } from '../lib/deliverable-catalog';
import { resolveVerticalDeliveryPack } from '../../autonomy-loop/lib/vertical-delivery-resolver';
import { getIndustryCategory } from '../lib/category-pricing';
import {
  normalizeCategorySlug,
  resolveVerticalSlug,
} from '../../../shared/industry/industry-catalog';
import logger from '../../../utils/logger';
import type { DeliverablePdfSection } from './deliverable-document-pdf.service';
import {
  mergeHintsIntoPayload,
  type FulfillmentGenerationHints,
} from '../lib/fulfillment-generation-hints';
import { bindDocToOrder } from '../lib/order-identity';
import { clientModuleLabel, clientPackFor } from '../lib/client-document-pack';
import {
  AI_DOC_ACCEPTANCE_FLOOR,
  assessDocumentQuality,
  documentSubstancePasses,
} from '../lib/deliverable-handlers/artifact-helpers';
import {
  resolveIndustryDocumentSubstance,
  type IndustryDocumentSubstance,
} from '../lib/industry-document-substance';
import {
  CONTENT_PACK_MIN_ARTICLE_WORDS,
  articlePlainText,
  contentIndustryLabel,
  contentProfileFor,
  readableDate,
  type ContentPost,
} from '../lib/content-pack';
import type { ContentPackWritten } from '../lib/content-pack-writer';
import { buildAccessibilityAuditDoc } from '../lib/accessibility-audit/a11y-audit-report';
import type { AccessibilityAuditMeasurement } from '../lib/accessibility-audit/a11y-audit-measurement';
import {
  buildLocalGrowthReport,
  type LocalGrowthReport,
  type LocalGrowthReportInput,
} from '../lib/local-growth/local-growth-report';

export type StructuredDeliverableDoc = {
  title: string;
  subtitle?: string;
  sections: DeliverablePdfSection[];
};

type VerticalPack = ReturnType<typeof verticalPackForIndustry>;

const RETAINER_SCOPE: Record<string, string> = {
  'support-priority':
    'Care plan (Care Plus): a ticket queue answered within 24 hours, AI triage that resolves routine tickets from your knowledge base, up to 5 hours of changes a month, uptime monitoring and daily backups of what we delivered, security and platform updates, a quarterly SEO + AI visibility check, a monthly health check and a quarterly review call.',
  'support-dedicated':
    'Dedicated support: an 8-hour response queue, AI triage with human escalation, a kickoff session, monthly health checks and video meetings. Slack alerts are added once you connect a Slack webhook.',
  'lead-gen-retainer':
    'One-time outbound setup: CRM pipeline stages, outreach sequence templates, a weekly plan and a channel status board, with no monthly fee. Live lead sourcing and ad sync start once those lead and ad accounts are connected.',
  'ai-support-retainer':
    'Monthly AI support: a knowledge base seeded from your answers, a ticket queue with an AI problem-solver, and an FAQ. The HeyGen/D-ID video avatar is added once that provider account is connected.',
};

type SupportPlan = {
  recurring: string[];
  firstSteps: (sub: IndustryDocumentSubstance) => string[];
  checks: string[];
};

/** Support retainers deliver a ticket service, not the vertical's sales workflow. */
const SUPPORT_PLANS: Record<string, SupportPlan> = {
  'support-priority': {
    recurring: [
      'Health-check PDF at kickoff, refreshed every month',
      'Ticket summary: volume, response times against the 24-hour target, open items',
      'Up to 5 hours of changes (text, images, prices, small layout edits); unused hours do not carry over',
      'Uptime monitoring, daily backups kept 14 days, security and platform updates',
      'SEO + AI visibility check every quarter: titles, descriptions, broken pages, structured data, AI crawler access and llms.txt, with a list of fixes',
      'FAQ updates drawn from recurring tickets',
      'Recommended fixes for the next month and a 30-minute review call every quarter',
    ],
    firstSteps: (sub) => [
      'Open the kickoff ticket in Tasks and confirm who on your team receives support updates',
      `Send the 10 questions your customers ask most (for ${sub.labelEn}: ${sub.distinctiveTokens.slice(0, 2).join(', ')}) so the FAQ uses your wording`,
      'Submit a test ticket and check the first response arrives within 24 hours',
      'Review the AI first responses on your first real tickets and correct any answer',
      'Send your first change request as a ticket; each one is logged against the 5 hours of changes for the month',
      'Read the kickoff health-check PDF and agree the first fixes',
    ],
    checks: [
      'Test ticket answered within 24 hours',
      'FAQ seed reviewed and corrected by your team',
      'Support contact and escalation contact confirmed',
    ],
  },
  'support-dedicated': {
    recurring: [
      'Health-check PDF at kickoff, refreshed every month',
      'Ticket summary: volume, response times against the 8-hour target, escalations',
      'Monthly review call over video meetings',
      'FAQ updates drawn from recurring tickets',
    ],
    firstSteps: (sub) => [
      'Book the kickoff session and name the people who can escalate tickets',
      `Send the 10 questions your customers ask most (for ${sub.labelEn}: ${sub.distinctiveTokens.slice(0, 2).join(', ')}) so the FAQ uses your wording`,
      'Submit a test ticket and check the first response arrives within 8 hours',
      'Test one escalation from the AI first response to a person on our team',
      'Connect a Slack webhook if you want ticket alerts in Slack',
    ],
    checks: [
      'Test ticket answered within 8 hours',
      'Escalation path tested end to end',
      'FAQ seed reviewed and corrected by your team',
    ],
  },
  'ai-support-retainer': {
    recurring: [
      'Knowledge base updates from new answers and resolved tickets',
      'Ticket summary: volume, share resolved by the AI first response, open items',
      'List of questions the AI could not answer, with suggested knowledge base entries',
    ],
    firstSteps: (sub) => [
      'Open the kickoff ticket in Tasks and confirm who approves knowledge base answers',
      `Send your existing help articles, policies and price list so the knowledge base covers ${sub.distinctiveTokens.slice(0, 2).join(' and ')}`,
      'Submit three test tickets and review the AI answers',
      'Correct any wrong answer; corrections go into the knowledge base',
      'Connect a HeyGen or D-ID account if you want the video avatar',
    ],
    checks: [
      'Three test tickets answered correctly from the knowledge base',
      'Knowledge base sources approved by your team',
      'Support contact confirmed',
    ],
  },
};

function verticalPackForIndustry(industryCategory?: string | null) {
  return clientPackFor(resolveVerticalPackForIndustry(industryCategory));
}

/**
 * Resolve either a vertical slug (e.g. healthcare-dental) or a category slug (healthcare).
 * Category-only inputs must NOT fall through to general_business.
 */
function resolveVerticalPackForIndustry(industryCategory?: string | null) {
  const raw =
    industryCategory?.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-') || 'professional';
  const asVertical = resolveVerticalSlug(raw);
  if (asVertical) {
    return resolveVerticalDeliveryPack({
      slug: asVertical.verticalSlug,
      category: asVertical.category,
      subtype: asVertical.subtype,
      name: asVertical.name,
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

function substanceForPack(pack: VerticalPack): IndustryDocumentSubstance {
  return resolveIndustryDocumentSubstance(pack.category || pack.verticalSlug);
}

function bullets(items: string[]): string {
  return items.map((i) => `• ${i}`).join('\n');
}

function numbered(items: string[]): string {
  return items.map((i, idx) => `${idx + 1}. ${i}`).join('\n');
}

function parseDocJson(raw: string): StructuredDeliverableDoc | null {
  try {
    const parsed = JSON.parse(raw) as StructuredDeliverableDoc;
    if (!parsed.title || !Array.isArray(parsed.sections) || parsed.sections.length < 4) return null;
    const ok = parsed.sections.every((s) => s.heading?.trim() && s.body?.trim());
    if (!ok) return null;
    const quality = assessDocumentQuality(parsed);
    if (!documentSubstancePasses(quality, AI_DOC_ACCEPTANCE_FLOOR)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function fallbackAudit(
  clientName: string,
  industry: string,
  pack: VerticalPack,
): StructuredDeliverableDoc {
  const modules = pack.coreModules.join(', ');
  const focus = pack.researchFocus;
  const sub = substanceForPack(pack);
  const industryLabel = sub.labelEn || industry;
  return {
    title: 'Technical & Digital Readiness Audit',
    subtitle: `${clientName} — ${industryLabel}`,
    sections: [
      {
        heading: 'Executive summary',
        body: [
          `${clientName} operates in ${industryLabel}. This audit evaluates stack readiness, security posture, conversion funnel integrity, and operational automation maturity against ${pack.displayName} peer benchmarks.`,
          '',
          `${industryLabel}-specific audit lenses:`,
          bullets(sub.auditLenses),
          '',
          'Headline findings (baseline before discovery — confirm each one in the kickoff):',
          bullets([
            `Focus: ${pack.valueProp}`,
            `Recommended core modules: ${modules}`,
            `Focus areas: ${focus.slice(0, 3).join('; ')}`,
            `Industry terms in scope: ${sub.distinctiveTokens.slice(0, 4).join(', ')}`,
            '90-day outcome target: portal live, CRM pipeline seeded, first automation closed-loop, measurable lead response SLA',
          ]),
          '',
          `Risk posture (preliminary) for ${industryLabel}: Medium until auth, backup, and payment-confirm paths are evidence-checked. Priority risks:`,
          bullets(sub.operationalRisks.slice(0, 3)),
        ].join('\n'),
      },
      {
        heading: 'Current state assessment',
        body: [
          `Industry focus areas for ${industryLabel}:`,
          bullets(focus.map((f) => `${f} — score current maturity (1–5) and evidence location`)),
          '',
          'Capability scorecard (fill during kickoff):',
          bullets([
            'Identity & access (SSO/MFA, admin least-privilege)',
            'CRM hygiene (stages, owners, SLA clocks)',
            'Outbound/inbound attribution',
            'Billing / fulfillment handoff reliability',
            'Content & SEO basics for acquisition pages',
            ...sub.auditLenses.slice(0, 2).map((l) => `${l} — evidence note`),
          ]),
          '',
          'Acceptance steps for this engagement:',
          bullets(pack.qualityGates),
        ].join('\n'),
      },
      {
        heading: 'Security & compliance',
        body: [
          `Checklist for ${industryLabel} — mark each item Pass / Fail / N/A with evidence:`,
          numbered([
            'TLS everywhere (no mixed content); HSTS where applicable',
            'Secrets not in client bundles; rotation cadence documented',
            'Auth: password reset, session expiry, role separation for admin vs client',
            'Backup: encrypted at rest, restore drill within last 90 days',
            'Audit log for payment confirm and privilege changes',
            'Rate limits / abuse controls on public forms and APIs',
            'Dependency and image patch policy for production hosts',
            ...sub.complianceChecklist,
          ]),
          '',
          'Milestone: complete this checklist before any production DNS cutover (Phase 1).',
        ].join('\n'),
      },
      {
        heading: 'Recommended stack & integrations',
        body: [
          `For ${clientName} in ${industryLabel}, prioritize:`,
          bullets([
            `Modules: ${modules}`,
            `Optional follow-on packages: ${pack.recommendedDeliverables.map((d) => d.name).join('; ') || 'setup and workflow design'}`,
            `Keywords / positioning: ${pack.keywords.slice(0, 8).join(', ')}`,
            ...sub.integrationNotes.slice(0, 2),
          ]),
          '',
          'Integration order (avoid big-bang):',
          numbered([
            'Portal auth + notifications',
            'CRM pipeline + lead source tags',
            'Payment confirm → fulfillment webhook',
            'Outreach / follow-up only after CRM stages are stable',
          ]),
        ].join('\n'),
      },
      {
        heading: '90-day roadmap',
        body: [
          'Phase 1 — Days 1–30 (foundations)',
          bullets([
            'Kickoff + access inventory',
            'Portal/auth smoke tests',
            `Security checklist baseline (${industryLabel} compliance items)`,
            ...sub.setupMilestones.slice(0, 1),
          ]),
          '',
          'Phase 2 — Days 31–60 (revenue path)',
          bullets(pack.workflowSteps.slice(0, 4).map((s) => `${s.step}: ${s.action} (${s.moduleSlug})`)),
          '',
          'Phase 3 — Days 61–90 (scale & measure)',
          bullets([
            ...pack.workflowSteps.slice(4).map((s) => `${s.step}: ${s.action}`),
            `KPI review (${industryLabel}): ${sub.kpiSet.slice(0, 3).join('; ')}`,
            'Acceptance: owner sign-off against quality gates',
          ]),
          '',
          'Milestones:',
          numbered([
            'M1 Go-live checklist green',
            'M2 First closed automation loop',
            'M3 ROI dashboard reviewed with client',
            ...sub.setupMilestones.map((m, i) => `M${i + 4} ${m}`),
          ]),
        ].join('\n'),
      },
      {
        heading: 'ROI estimate & acceptance checklist',
        body: [
          `Conservative model for ${industryLabel} assumes 15–25% operational improvement and reduced admin hours from automation within 90 days. Track weekly KPIs:`,
          bullets(sub.kpiSet),
          '',
          'Acceptance checklist (purchase justification):',
          bullets([
            `☐ Executive summary names client + ${industryLabel}`,
            '☐ Security checklist completed with evidence notes',
            `☐ Industry compliance items covered: ${sub.distinctiveTokens.slice(0, 3).join(', ')}`,
            '☐ Stack recommendations map to activated modules',
            '☐ 90-day roadmap has dated phases + milestones',
            '☐ ROI metrics owners assigned',
            '☐ Positioning notes reviewed with the owner',
          ]),
        ].join('\n'),
      },
      {
        heading: 'Discovery agenda & evidence requests',
        body: [
          `Kickoff discovery for ${clientName} (${industryLabel}) — capture answers with owner + evidence links:`,
          numbered(sub.discoveryQuestions),
          '',
          'Evidence pack to attach before Phase 2:',
          bullets([
            'Current CRM export or stage screenshot',
            'Auth / admin role matrix (who can confirm payments)',
            'Public site URL + analytics property IDs (if any)',
            `Domain risk notes for: ${sub.operationalRisks.slice(0, 2).join('; ')}`,
            `Sales pains to validate: ${sub.salesPains.slice(0, 3).join('; ')}`,
          ]),
          '',
          'Milestone: discovery notes filed in kickoff ticket within 5 business days.',
        ].join('\n'),
      },
      {
        heading: 'Competitive & positioning notes',
        body: [
          `${industryLabel} positioning for ${clientName} against peer SMB benchmarks:`,
          bullets([
            `Positioning: ${pack.valueProp}`,
            `Keywords to own: ${pack.keywords.slice(0, 10).join(', ')}`,
            ...(pack.outreachHooks.length ? [`Messages to test with prospects: ${pack.outreachHooks.join('; ')}`] : []),
            `Industry terms to keep in your copy: ${sub.distinctiveTokens.join(', ')}`,
          ]),
          '',
          'Competitive checklist:',
          bullets([
            '☐ List 3 local/regional peers and their primary CTA',
            '☐ Note pricing transparency (menu / package / quote-only)',
            '☐ Capture review volume + response SLA on Google/Facebook if present',
            `☐ Map peer gaps to ${industryLabel} lenses: ${sub.auditLenses.slice(0, 3).join('; ')}`,
          ]),
          '',
          'Acceptance: positioning one-pager reviewed with owner before paid ads or outbound.',
        ].join('\n'),
      },
    ],
  };
}

function fallbackWorkflow(clientName: string, pack: VerticalPack): StructuredDeliverableDoc {
  const sub = substanceForPack(pack);
  const industryLabel = sub.labelEn || pack.displayName;
  const stepSections: DeliverablePdfSection[] = pack.workflowSteps.map((s, idx) => ({
    heading: `Process step ${idx + 1}: ${s.step}`,
    body: [
      `Action: ${s.action}`,
      `Primary module: ${s.moduleSlug}`,
      `Owner role: ${idx === 0 ? 'Growth / ops lead' : idx === pack.workflowSteps.length - 1 ? 'Account owner' : 'Specialist + reviewer'}`,
      `SLA: respond or advance stage within ${idx === 0 ? '4 business hours' : '1 business day'}`,
      '',
      `${industryLabel} nuance:`,
      bullets(sub.workflowNuances.slice(0, 2)),
      '',
      'SOP snippet:',
      numbered([
        'Trigger condition documented in CRM or automation rule',
        'Required inputs validated (contact, source, consent)',
        `Execute ${s.action} via ${s.moduleSlug}`,
        'Log outcome + next stage; escalate exceptions to human queue',
      ]),
      '',
      `Tools available in this vertical: ${pack.coreModules.join(', ')}`,
      `Industry terms: ${sub.distinctiveTokens.slice(0, 3).join(', ')}`,
    ].join('\n'),
  }));

  return {
    title: 'Workflow Design & SOP Pack',
    subtitle: `${clientName} — ${industryLabel}`,
    sections: [
      {
        heading: 'Process map overview',
        body: [
          `${clientName} (${industryLabel}) end-to-end flow:`,
          numbered(pack.workflowSteps.map((s) => `${s.step} → ${s.action}`)),
          '',
          `Value proposition this workflow protects: ${pack.valueProp}`,
          '',
          `${industryLabel} workflow nuances:`,
          bullets(sub.workflowNuances),
          '',
          'RACI (default): Responsible = module operator; Accountable = client admin; Consulted = Omni Group Tech delivery team; Informed = finance on paid events.',
        ].join('\n'),
      },
      ...stepSections.slice(0, 4),
      {
        heading: 'Automations, KPIs & rollout checklist',
        body: [
          'Automations to enable after manual dry-run:',
          bullets(pack.workflowSteps.map((s) => `${s.step}: auto-${s.action} with human override`)),
          '',
          `${industryLabel} KPI set:`,
          bullets(sub.kpiSet),
          '',
          'Operational risks to watch:',
          bullets(sub.operationalRisks.slice(0, 3)),
          '',
          'Rollout checklist:',
          bullets([
            '☐ Day 1: map stages in CRM',
            '☐ Day 3: dry-run with sample lead',
            '☐ Week 2: enable first automation',
            '☐ Week 4: KPI review + SOP sign-off',
            ...sub.setupMilestones.map((m) => `☐ Milestone: ${m}`),
            ...pack.qualityGates.map((g) => `☐ Gate: ${g}`),
          ]),
        ].join('\n'),
      },
    ],
  };
}

function fallbackIntegration(clientName: string, pack: VerticalPack): StructuredDeliverableDoc {
  const sub = substanceForPack(pack);
  const industryLabel = sub.labelEn || pack.displayName;
  return {
    title: 'Custom Integration Guide',
    subtitle: `${clientName} — ${industryLabel}`,
    sections: [
      {
        heading: 'API overview',
        body: [
          `${clientName} (${industryLabel}) integrations should treat Omni REST surfaces as the system of record for payments, deliverables, and portal identity.`,
          '',
          'Scope note: this package is a documented map + integration-config.json — tools are NOT already connected until your developer adds API keys.',
          '',
          bullets([
            'Base path: /api/v1 (JWT bearer)',
            'Idempotency: send Idempotency-Key on payment-confirm and webhook retries',
            `Portal modules in scope: ${pack.coreModules.map((m) => m.replace(/-/g, ' ')).join(', ')}`,
            `Industry terms: ${sub.distinctiveTokens.slice(0, 4).join(', ')}`,
            'Error contract: JSON { error, code, requestId } — log requestId for support',
            'Download integration-config.json for envMap, webhookEndpoints, retryPolicy, and onboardingChecklist',
          ]),
          '',
          'Sequence (happy path): Auth → create/update CRM contact → attach payment reference → await payment.completed webhook → unlock deliverable artifacts.',
        ].join('\n'),
      },
      {
        heading: 'Authentication',
        body: [
          numbered([
            'Issue user JWT via login; store refresh token server-side only',
            'Scope admin vs client roles; never embed admin tokens in frontends',
            'Rotate API keys quarterly; revoke on staff offboarding (Day 0 checklist)',
            'Prefer short-lived access tokens (≤1h) with refresh rotation',
          ]),
          '',
          'Acceptance: login, refresh, and forbidden-role probes documented with timestamps.',
        ].join('\n'),
      },
      {
        heading: 'Webhooks',
        body: [
          'Subscribe at minimum to: payment.completed, deliverable.ready, support.ticket.created.',
          '',
          numbered([
            'Verify HMAC signature header before mutating CRM',
            'Return 2xx quickly; process async if heavy',
            'Apply retryPolicy from integration-config.json (exponential backoff + dead-letter)',
            'Map payment_id ↔ external invoice id in a durable table',
          ]),
          '',
          `${industryLabel} integration notes:`,
          bullets(sub.integrationNotes),
          '',
          `Industry note: tag webhook payloads with source=${pack.verticalSlug} for reporting (never embed sensitive ${sub.distinctiveTokens[0]} payloads).`,
        ].join('\n'),
      },
      {
        heading: 'Email, notifications & payments',
        body: [
          bullets([
            'Transactional mail: payment received, deliverable ready, password reset',
            'Admin notify on failed webhook or stuck fulfillment job',
            'Manual bank-transfer path remains first-class; Stripe optional',
            'Never invent merchant IDs — leave placeholders until credentials exist (see envMap)',
          ]),
          '',
          'Payment confirm checklist:',
          bullets([
            '☐ Reference code unique',
            '☐ Amount/currency match quote',
            '☐ Fulfillment job enqueued',
            '☐ Client can download artifacts',
          ]),
        ].join('\n'),
      },
      {
        heading: 'Onboarding when you add API keys',
        body: [
          'Execute this checklist with integration-config.json open (also delivered as integration-onboarding-checklist.md):',
          '',
          numbered([
            'Store webhookSecret as INTEGRATION_WEBHOOK_SECRET in your vault — never commit it',
            'Register webhookEndpoints in Stripe/provider dashboards',
            'Fill only the envMap keys you need (Stripe, email, AI) — unused stay blank',
            'Implement HMAC verify + retryPolicy; send Idempotency-Key on retries',
            'Sandbox E2E: Auth → CRM → payment → artifact unlock using sampleEvents',
            'Production cutover: rotate secrets, swap live keys, monitor 24h',
          ]),
          '',
          `${industryLabel} compliance before cutover:`,
          bullets(sub.complianceChecklist.slice(0, 3).map((c) => `☐ ${c}`)),
          '',
          'Done when: staging E2E green and live keys are not mixed with sandbox.',
        ].join('\n'),
      },
      {
        heading: 'Testing & go-live checklist',
        body: [
          'Quality gates:',
          bullets(pack.qualityGates),
          '',
          'Go-live milestones:',
          numbered([
            'Sandbox webhook echo verified',
            'Staging end-to-end purchase → artifact',
            'Production keys rotated + secrets scan clean',
            'Rollback: disable webhook consumer flag',
            ...sub.setupMilestones,
          ]),
          '',
          'Day-1 ops: monitor error rate, p95 webhook latency, failed fulfillment count.',
        ].join('\n'),
      },
      {
        heading: 'Security & support runbook',
        body: [
          bullets([
            'Rotate webhook secrets after any suspected leak',
            'Rate-limit public endpoints; CAPTCHA on lead forms if abuse appears',
            'Escalation: dashboard support → on-call email → incident channel',
            `ROI hook for ${clientName}: fewer manual reconciliations after webhook automation`,
            ...sub.operationalRisks.slice(0, 2),
          ]),
          '',
          'Acceptance checklist:',
          bullets([
            '☐ Auth probes pass',
            '☐ Webhook signature verified in staging',
            '☐ Payment → deliverable E2E green',
            '☐ Runbook contacts confirmed',
            `☐ ${industryLabel} integration notes reviewed`,
          ]),
        ].join('\n'),
      },
    ],
  };
}

function fallbackSetup(
  tier: 'quick' | 'full' | 'custom',
  clientName: string,
  pack: VerticalPack,
): StructuredDeliverableDoc {
  const sub = substanceForPack(pack);
  const industry = sub.labelEn || pack.displayName;
  const commonKickoff = [
    {
      heading: 'Kickoff scope & owners',
      body: [
        `${clientName} — ${industry} — ${tier} setup tier.`,
        '',
        bullets([
          `Domain focus: ${sub.distinctiveTokens.slice(0, 4).join(', ')}`,
          'Owners: client admin (access), Omni Group Tech (configuration), finance (invoices)',
        ]),
        '',
        'Day 1 checklist:',
        bullets([
          '☐ Access list collected',
          '☐ Brand/legal name confirmed',
          `☐ Industry confirmed: ${industry}`,
          '☐ Success metric agreed (e.g. first paid delivery < 7 days)',
          ...sub.setupMilestones.slice(0, 2).map((m) => `☐ ${m}`),
        ]),
      ].join('\n'),
    },
  ];

  if (tier === 'quick') {
    return {
      title: 'Quick Setup — Go-Live Checklist',
      subtitle: `${clientName} — ${industry}`,
      sections: [
        ...commonKickoff,
        {
          heading: 'Portal & auth',
          body: [
            numbered([
              'Create client portal user; verify login + password reset email',
              'Confirm admin vs client role separation',
              'Smoke-test session expiry and logout',
              'Bookmark dashboard URL for handoff',
              'Document recovery contacts if MFA/email delivery fails',
            ]),
            '',
            'Acceptance: client can log in without Omni assistance (Milestone M1).',
            `KPI (${industry}): ${sub.kpiSet[0]}`,
          ].join('\n'),
        },
        {
          heading: 'Payments & notifications',
          body: [
            bullets([
              'Manual bank-transfer reference flow tested end-to-end',
              'Admin confirm → fulfillment notification observed',
              'Invoice / receipt email path verified',
              'Contact form delivers to support inbox',
              'Failed-notify path surfaces in admin ops inbox',
            ]),
            '',
            'Day 2 checklist: ☐ payment notify ☐ invoice ☐ contact form ☐ failure alert ☐ client download path',
          ].join('\n'),
        },
        {
          heading: 'CRM seed & industry templates',
          body: [
            `Quick setup seeds labeled DEMO / industry-template CRM rows for ${industry} so the team can practice stages without inventing live leads.`,
            '',
            bullets([
              `Domain focus: ${sub.distinctiveTokens.join(', ')}`,
              'DEMO_SAMPLE tags must remain visible until replaced with a real export',
              'Primary account row kept for the buying contact',
              `Workflow nuances: ${sub.workflowNuances.slice(0, 2).join('; ')}`,
            ]),
            '',
            'Checklist: ☐ open CRM ☐ identify DEMO rows ☐ advance one sample lead ☐ decide import vs stay-on-samples',
            `Milestone: first ${industry} stage practice complete before Day 5 hypercare ends.`,
          ].join('\n'),
        },
        {
          heading: 'Launch & SLA',
          body: [
            numbered([
              'DNS/HTTPS smoke (or hosted path) green',
              'Record go-live timestamp',
              'Share dashboard + this checklist PDF',
              'Agree 5-business-day hypercare window',
              'Schedule Day 5 check-in for open issues',
            ]),
            '',
            `${industry} compliance reminders:`,
            bullets(sub.complianceChecklist.slice(0, 3)),
            '',
            'Go-live acceptance: ☐ smoke green ☐ client login ☐ payment path ☐ hypercare calendar invite',
          ].join('\n'),
        },
        {
          heading: 'Day-5 hypercare & acceptance',
          body: [
            `Hypercare window for ${clientName} (${industry}) — close these items before marking setup done:`,
            numbered([
              'Owner can download this PDF from Deliveries without Omni help',
              'Billing invoice / payment history visible to entitled users',
              'Notifications bell shows the welcome / fulfillment notice',
              `KPI snapshot started: ${sub.kpiSet.slice(0, 3).join('; ')}`,
              `Risk watchlist logged: ${sub.operationalRisks.slice(0, 2).join('; ')}`,
            ]),
            '',
            'Day-5 checklist:',
            bullets([
              '☐ Open issues listed with owners',
              '☐ DEMO CRM cleanup decision recorded',
              `☐ Setup milestones: ${sub.setupMilestones.join('; ')}`,
            ]),
            '',
            'Acceptance: hypercare calendar invite sent; KPI snapshot uses real portal data only.',
          ].join('\n'),
        },
        {
          heading: 'Owner runbook & escalation',
          body: [
            `Day-to-day runbook for ${clientName} operators in ${industry}:`,
            numbered([
              'Login → Notifications → Billing → Deliveries (download this PDF + markdown pack)',
              'Check Billing for invoices and payment status before each month-end',
              'Open a support ticket with payment/order ID if fulfillment artifacts are missing',
              `Escalate ${industry} compliance questions using: ${sub.complianceChecklist.slice(0, 2).join('; ')}`,
              `Revisit discovery prompts when scope changes: ${sub.discoveryQuestions.slice(0, 2).join('; ')}`,
            ]),
            '',
            'Scope boundaries:',
            bullets([
              'Portal entitlements + setup PDF are COMPLETE for this package',
              'External ads / Apollo / LinkedIn APIs remain NOT CONNECTED unless separately wired',
              'Custom domain DNS stays with the client registrar',
              `Integration notes for later packages: ${sub.integrationNotes.slice(0, 2).join('; ')}`,
            ]),
            '',
            'Checklist: ☐ operators named ☐ escalation email known ☐ Deliveries download verified',
          ].join('\n'),
        },
      ],
    };
  }

  if (tier === 'full') {
    return {
      title: 'Full Onboarding — Implementation Pack',
      subtitle: `${clientName} — ${industry}`,
      sections: [
        ...commonKickoff,
        {
          heading: 'CRM & pipeline',
          body: [
            `Seed pipeline for ${industry} with stages aligned to ${clientName}'s buying motion:`,
            numbered(pack.workflowSteps.map((s) => s.step)),
            '',
            `${industry} workflow nuances:`,
            bullets(sub.workflowNuances),
            '',
            bullets([
              'Assign stage owners and SLA clocks before Week 1 ends',
              'Tag lead source for attribution (never invent live lead counts)',
              'Create at least one DEMO opportunity through to won/lost',
              `Industry terms to keep on records: ${sub.distinctiveTokens.slice(0, 4).join(', ')}`,
              `Sales pains to validate: ${sub.salesPains.slice(0, 3).join('; ')}`,
            ]),
            '',
            'Week 1 checklist: ☐ stage owners ☐ SLA clocks ☐ DEMO won/lost ☐ source tags ☐ no fake live leads',
            'Acceptance: ≥1 demo lead per stage + owner assigned (Week 1 milestone).',
          ].join('\n'),
        },
        {
          heading: 'Data migration',
          body: [
            `Migration runbook for ${clientName} (${industry}) — use the CSV template shipped with this pack:`,
            bullets([
              'Use provided CSV migration template (contacts, deals, history)',
              'Map legacy fields → CRM schema before import',
              'Dry-run import on staging; spot-check 10 records',
              'Production import with rollback snapshot',
              'Preserve DEMO_SAMPLE tags until a real export replaces them',
              ...sub.operationalRisks.slice(0, 3).map((r) => `Watch: ${r}`),
            ]),
            '',
            'Phase checklist: ☐ mapping sheet ☐ dry-run ☐ spot-check ☐ prod import ☐ SLA clock starts ☐ rollback tested',
            `Milestone M2: first production import complete for ${industry} contacts.`,
          ].join('\n'),
        },
        {
          heading: 'Automations & training',
          body: [
            'Automation note: portal module may be entitled while external connectors stay NOT CONNECTED until keys exist.',
            '',
            bullets([
              'Payment confirm → fulfillment job',
              'Invoice email + task creation',
              'Follow-up sequence after lead stage change',
              'Support ticket open → SLA clock',
              ...sub.integrationNotes.slice(0, 2),
            ]),
            '',
            'Training outline (30–45 min) — NOT CONNECTED systems must be called out verbally:',
            numbered([
              'Portal tour (Notifications, Billing, Deliveries)',
              'CRM stages and DEMO vs live rows',
              'Confirming a payment',
              'Downloading deliverables (this PDF + markdown)',
              'Opening a support ticket',
              ...sub.discoveryQuestions.slice(0, 3).map((q) => `Discuss: ${q}`),
            ]),
            '',
            'Support window: 30 days priority email; response SLA 24h business days.',
            'Checklist: ☐ training booked ☐ attendees named ☐ recording optional ☐ FAQ seed reviewed',
          ].join('\n'),
        },
        {
          heading: 'Quality gates, KPIs & acceptance',
          body: [
            bullets(pack.qualityGates.map((g) => `☐ ${g}`)),
            '',
            `${industry} KPIs:`,
            bullets(sub.kpiSet.map((k) => `☐ Track: ${k}`)),
            '',
            `${industry} compliance reminders:`,
            bullets(sub.complianceChecklist.slice(0, 4).map((c) => `☐ ${c}`)),
            '',
            `Milestones: M1 portal live · M2 CRM seeded · M3 automation dry-run · M4 training complete · ${sub.setupMilestones.map((m, i) => `M${i + 5} ${m}`).join(' · ')}.`,
            '',
            'Day 30 acceptance: ☐ migration signed ☐ training done ☐ KPI baseline from real data ☐ Deliveries pack verified',
          ].join('\n'),
        },
        {
          heading: '30-day hypercare & owner runbook',
          body: [
            `Hypercare for ${clientName} in ${industry} — close these before marking full onboarding done:`,
            numbered([
              'Owner downloads this PDF + migration CSV + training outline without Omni help',
              'Billing + notifications entitlements verified for entitled users',
              `KPI snapshot started: ${sub.kpiSet.slice(0, 3).join('; ')}`,
              `Risk watchlist logged: ${sub.operationalRisks.slice(0, 2).join('; ')}`,
              'Escalate only with payment/order ID in the support ticket',
            ]),
            '',
            'Scope boundaries:',
            bullets([
              'CRM DEMO rows are samples — not live harvested leads',
              'Ads / Apollo / LinkedIn APIs remain NOT CONNECTED unless separately wired',
              'Automation module entitled ≠ external automations connected',
              `Integration notes for later packages: ${sub.integrationNotes.slice(0, 2).join('; ')}`,
            ]),
            '',
            `Modules: ${pack.coreModules.join(', ')}`,
            `Keywords: ${pack.keywords.slice(0, 8).join(', ')}`,
            '',
            'Checklist: ☐ operators named ☐ escalation email ☐ Deliveries verified ☐ Week-4 ROI snapshot booked',
          ].join('\n'),
        },
      ],
    };
  }

  return {
    title: 'Custom Production Deploy',
    subtitle: `${clientName} — ${industry}`,
    sections: [
      ...commonKickoff,
      {
        heading: 'Infrastructure',
        body: [
          `Production deploy prep for ${clientName} (${industry}) — client-executable until Omni-managed infra is contracted:`,
          numbered([
            'Provision VPS/Docker prod stack with TLS terminator',
            'Firewall: only 80/443 (+ SSH allowlist)',
            'Automated backups + restore drill documented',
            'Monitoring hooks (uptime + error rate) with alert contacts',
            'Staging parity checklist signed before prod promote',
            `Label env with vertical=${pack.verticalSlug} / category=${sub.categorySlug}`,
          ]),
          '',
          `Domain focus: ${sub.distinctiveTokens.slice(0, 4).join(', ')}`,
          'Milestone M1: staging parity checklist signed before prod promote.',
          'Checklist: ☐ host sized ☐ TLS path ☐ backup cron ☐ alert contacts ☐ SSH allowlist',
        ].join('\n'),
      },
      {
        heading: 'Security hardening',
        body: [
          bullets([
            'Secrets rotation; no default admin passwords',
            'Rate limits on auth and public APIs',
            'Audit log review cadence (weekly for first month)',
            'Dependency/image patch window defined',
            'Least-privilege service accounts for deploy + backups',
            ...sub.complianceChecklist.slice(0, 4),
          ]),
          '',
          `Operational risks to log for ${industry}:`,
          bullets(sub.operationalRisks.slice(0, 3)),
          '',
          'Day 0 go-live security checklist: ☐ secrets ☐ TLS ☐ backups ☐ alerts ☐ least privilege ☐ compliance notes',
        ].join('\n'),
      },
      {
        heading: 'SLA, ops & handoff',
        body: [
          bullets([
            'Uptime target 99.5% measured monthly',
            'Incident contact matrix + rollback procedure',
            'Runbook + env template + deploy script access for client ops',
            'Note: domainConfigured / sslProvisioned stay false until client completes DNS/TLS',
            `Vertical modules: ${pack.coreModules.join(', ')}`,
            `Industry terms: ${sub.distinctiveTokens.slice(0, 4).join(', ')}`,
            `Integration notes: ${sub.integrationNotes.slice(0, 2).join('; ')}`,
          ]),
          '',
          'Acceptance: production deploy manifest attached; restore drill date recorded; KPI owners named.',
          'Checklist: ☐ runbook executable ☐ every PENDING step has an owner ☐ rollback owner ☐ restore drill date',
        ].join('\n'),
      },
      {
        heading: '90-day optimization checklist',
        body: [
          numbered([
            'Week 2: review error budgets',
            'Week 4: automation ROI snapshot',
            'Day 60: capacity / cost review',
            'Day 90: SLA report + next-quarter backlog',
            ...sub.setupMilestones.map((m) => `Track: ${m}`),
          ]),
          '',
          `${industry} KPIs:`,
          bullets(sub.kpiSet),
          '',
          bullets(pack.qualityGates.map((g) => `☐ ${g}`)),
          '',
          `Discovery prompts to revisit: ${sub.discoveryQuestions.slice(0, 3).join('; ')}`,
          '',
          'Day 90 acceptance: ☐ SLA report ☐ cost review ☐ backlog prioritized ☐ uptime taken from monitoring data',
        ].join('\n'),
      },
      {
        heading: 'Client-executable runbook & scope',
        body: [
          `This custom deploy pack for ${clientName} is COMPLETE as a runbook — not a claim that Omni already configured DNS/SSL.`,
          '',
          numbered([
            'Download production-deploy manifest from Deliveries',
            'Complete PENDING_CLIENT DNS/TLS steps at the registrar',
            'Confirm backups + restore drill date in writing',
            `Apply ${industry} compliance items: ${sub.complianceChecklist.slice(0, 2).join('; ')}`,
            'Open a support ticket with payment ID if any artifact is missing',
          ]),
          '',
          'Scope boundaries:',
          bullets([
            'sslProvisioned / domainConfigured must remain false until client work is done',
            'External ads / Apollo / LinkedIn stay NOT CONNECTED unless separately wired',
            'Do not invent live lead or uptime metrics in handoff emails',
          ]),
          '',
          `Keywords: ${pack.keywords.slice(0, 8).join(', ')}`,
          'Checklist: ☐ manifest downloaded ☐ PENDING items owned ☐ restore drill dated ☐ escalation path tested',
        ].join('\n'),
      },
    ],
  };
}

/**
 * Kit for the buyer's own sales team selling the buyer's offer to its customers in the industry.
 * Never pitch our packages, prices, or fulfillment flow here — the client is the seller.
 */
function fallbackSales(clientName: string, pack: VerticalPack): StructuredDeliverableDoc {
  const sub = substanceForPack(pack);
  const industryLabel = sub.labelEn || pack.displayName;
  const genericKeywords = new Set(['smb', 'local business', 'automation', 'workflow', 'portal']);
  const keywords = pack.keywords.filter(
    (k) => !k.includes('_') && !genericKeywords.has(k.trim().toLowerCase()),
  );
  // Lowercase only a leading capitalised word so acronyms (SLA, PHI, RFI) survive mid-sentence.
  const inSentence = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);
  const firstPain = sub.salesPains[0];
  const firstKpi = inSentence(sub.kpiSet[0] ?? 'the outcome the prospect cares about most');
  return {
    title: 'Sales Enablement Pack',
    subtitle: `${clientName} — ${industryLabel}`,
    sections: [
      {
        heading: 'How to use this kit',
        body: [
          `This kit is for the ${clientName} sales team selling ${clientName}'s own ${industryLabel} services to its customers.`,
          'Fill the merge fields once, then reuse them across calls and emails:',
          bullets([
            '{{offer}} — the service or package you are proposing',
            '{{price}} — your price or price range, from your own rate card',
            '{{outcome}} — the result the customer buys (in their words)',
            '{{proof}} — a real, verifiable example, reference, or before/after you are allowed to share',
            '{{onboarding_time}} — your realistic time from signature to first delivery',
            `{{pain}} — the problem the prospect confirmed, e.g. ${sub.salesPains.slice(0, 2).map((p) => `"${p}"`).join(' or ')}`,
            '{{name}}, {{company}}, {{date}}, {{blocker}} — prospect details per conversation',
          ]),
          '',
          `Domain language ${industryLabel} buyers expect you to use correctly: ${sub.distinctiveTokens.join(', ')}.`,
          ...(keywords.length ? [`Search and positioning terms: ${keywords.join(', ')}.`] : []),
          '',
          'Checklist: ☐ merge fields filled ☐ rate card current ☐ proof points approved for external use ☐ script rehearsed once out loud',
        ].join('\n'),
      },
      {
        heading: 'Demo script (15 minutes)',
        body: [
          `Use for a first meeting, product demo, or consultation where a rep from ${clientName} presents {{offer}} to a prospect (${industryLabel}). One goal: agree a concrete next step.`,
          '',
          numbered([
            '0:00–2:00 — Agenda and permission: "In 15 minutes I want to understand where you are today, show how we handle it, and agree whether a next step makes sense."',
            `2:00–5:00 — Their situation: ask 2–3 discovery questions (see next section). Listen for issues common in ${industryLabel}, for example: ${sub.salesPains.join('; ')}.`,
            `5:00–9:00 — Show, don't tell: walk through how ${clientName} delivers {{offer}} step by step, using the prospect's own example. Tie each step to {{outcome}}.`,
            '9:00–12:00 — Proof and fit: share {{proof}}, state what is included and what is not, and how long onboarding takes ({{onboarding_time}}).',
            '12:00–15:00 — Next step: confirm the decision process, who else must be involved, and book the follow-up or proposal review with a date.',
          ]),
          '',
          'Rules for the rep:',
          bullets([
            'Talk less than half the time; summarise what you heard before presenting.',
            'Only mention problems the prospect confirms — not every prospect has them.',
            'Never quote results you cannot back up; describe how you will measure them instead.',
          ]),
        ].join('\n'),
      },
      {
        heading: 'Discovery questions & objection handling',
        body: [
          `${industryLabel} discovery (adapt wording to the prospect's role):`,
          bullets([
            ...sub.discoveryQuestions,
            firstPain
              ? `Probe a common issue — "${firstPain}": does this apply to you, and what have you tried so far?`
              : 'What is the biggest operational headache you want solved this quarter?',
            'Who else is involved in choosing a provider, and what would they need to see?',
            'What would make this a clear success 90 days from now?',
            'Is there a budget or timing constraint we should plan around?',
          ]),
          '',
          'Objection handling (acknowledge → ask → answer):',
          bullets([
            '"It\'s too expensive" → Ask what they are comparing against. Break {{price}} down against the cost of the problem in their own numbers; offer a smaller first scope only if you genuinely provide one.',
            '"We already have someone / do it in-house" → Ask what works and what doesn\'t. Position {{offer}} where the current setup falls short, not as a full replacement.',
            '"Now isn\'t a good time" → Ask what is driving the timing. Agree a date to revisit and what should change by then.',
            '"We need to think about it" → Ask which part is unclear or who else must weigh in; offer a short follow-up with that person.',
            `"How do I know it will work for us?" → Share {{proof}} from comparable ${industryLabel} work and explain how you will track ${firstKpi} from day one.`,
            ...sub.operationalRisks
              .slice(0, 2)
              .map(
                (r) =>
                  `"We're fine as we are" → If relevant to your offer, ask whether they have run into: ${inSentence(r)}. Let them size the impact.`,
              ),
          ]),
        ].join('\n'),
      },
      {
        heading: 'FAQ & offer map',
        body: [
          `Questions ${industryLabel} prospects commonly ask ${clientName}. Fill the answers with your real terms before the first call.`,
          '',
          `Q: How much does it cost?\nA: "Our pricing for {{offer}} is {{price}}." State what is included, how billing works (one-off, monthly, per project), and what would change the price.`,
          '',
          'Q: How long until we see something?\nA: "Onboarding takes {{onboarding_time}}." List the first milestone the customer will see and what you need from them to hit it.',
          '',
          `Q: How do you handle our data and ${industryLabel} compliance?\nA: Answer only with what ${clientName} actually does. Points ${industryLabel} buyers typically check:`,
          bullets(sub.complianceChecklist.slice(0, 3)),
          '',
          `Q: What results can we expect?\nA: Do not promise numbers. Agree a baseline and the metric you will report on together, e.g. ${sub.kpiSet.slice(0, 3).join('; ')}.`,
          '',
          'Q: What if it does not work out?\nA: Explain your real contract terms: notice period, cancellation, and what happens to their data.',
          '',
          'Offer map (fill in per tier):',
          bullets([
            'Entry option: {{offer}} for {{price}} — who it fits, what is included',
            'Core option: {{offer}} for {{price}} — the one most customers choose',
            'Extended option: {{offer}} for {{price}} — for larger or more complex needs',
          ]),
        ].join('\n'),
      },
      {
        heading: 'Email templates',
        body: [
          'Template A — Follow-up after the call:',
          `"Hi {{name}}, thanks for walking me through how {{company}} works today. You mentioned {{pain}} — here is how ${clientName} would handle it with {{offer}}: {{outcome}}. Proposed next step: {{date}} to review a written proposal. Does that work?"`,
          '',
          'Template B — Nudge (Day 3):',
          '"Hi {{name}}, just checking in — is {{blocker}} still the main thing holding this up? If it helps, I can send a one-page summary for anyone else who needs to weigh in."',
          '',
          'Template C — Proposal / close (Week 1):',
          `"Hi {{name}}, attached is the proposal for {{offer}} at {{price}}, with what is included, onboarding timeline ({{onboarding_time}}) and how we will track ${firstKpi}. If you are happy to proceed, reply to confirm and we will schedule kickoff for {{date}}."`,
          '',
          'Template D — Re-engage (Day 30):\n"Hi {{name}}, we spoke last month about {{pain}}. Has anything changed on your side? Happy to pick it up whenever timing suits {{company}}."',
          '',
          'Checklist: ☐ every merge field replaced ☐ one clear ask per email ☐ no claims you cannot prove ☐ opt-out respected for marketing email',
        ].join('\n'),
      },
      {
        heading: 'Closing checklist & KPIs',
        body: [
          `Before asking any ${industryLabel} prospect to sign:`,
          bullets([
            '☐ Problem confirmed in the prospect\'s own words and written down',
            '☐ Success metric and baseline agreed',
            '☐ Decision-maker and everyone who signs off identified',
            '☐ Scope, {{price}}, and payment terms stated in writing',
            '☐ Onboarding timeline and first milestone agreed',
            '☐ Data handling / compliance questions answered',
            '☐ Start date proposed and next meeting booked',
          ]),
          '',
          `Team KPIs for the ${clientName} sales team (track weekly):`,
          bullets([
            'Conversations booked and held',
            'Discovery-to-proposal rate',
            'Proposal-to-signed rate',
            'Average days from first call to signature',
            'Average deal value',
            'Follow-up sent within one business day',
          ]),
          '',
          `Customer outcome KPIs common in ${industryLabel} — agree which apply with each new customer:`,
          bullets(sub.kpiSet),
        ].join('\n'),
      },
    ],
  };
}

function fallbackSoftwareHandoff(input: {
  clientName: string;
  projectName: string;
  description: string;
  outputDir: string;
  industry?: string;
}): StructuredDeliverableDoc {
  const industry = input.industry ?? 'general business';
  return {
    title: 'Custom Software — Handoff Documentation',
    subtitle: `${input.projectName} — ${input.clientName}`,
    sections: [
      {
        heading: 'Project overview',
        body: [
          input.description.trim() ||
            `Greenfield application for ${input.clientName} (${industry}).`,
          '',
          bullets([
            `Client: ${input.clientName}`,
            `Industry context: ${industry}`,
            `Project: ${input.projectName}`,
            'Stack baseline: Node.js API + static SPA shell (productized starter)',
            'Scope: starter deliverable complete — not unlimited custom build hours',
          ]),
        ].join('\n'),
      },
      {
        heading: 'Delivered artifacts',
        body: [
          numbered([
            'Download software-scaffold.tar.gz from your portal fulfillment artifacts (primary product)',
            `Extract / open: ${input.outputDir}`,
            'README.md — local run + deploy steps',
            '.env.example — copy to .env before start (no secrets committed)',
            'tests/enhanced.test.js — smoke tests; fulfillment records testsPassed from real run',
            'Handoff PDF + markdown bundle for operators',
          ]),
          '',
          'Acceptance: downloadable archive present; testsPassed=true from factory test run; build status completed.',
          'Note: a PDF that only names a VPS path is not the product — the tar.gz archive is.',
        ].join('\n'),
      },
      {
        heading: 'How to run the scaffold',
        body: [
          numbered([
            'Download software-scaffold.tar.gz from the portal and extract it locally',
            'cd into the extracted folder (see README inside the archive)',
            'cp .env.example .env  (set JWT_SECRET before shared deploys)',
            'npm test',
            'npm start',
            'Open http://localhost:4100 — curl /health and /api/v1/meta',
          ]),
          '',
          'Day-0 checklist: ☐ archive downloaded ☐ .env filled ☐ npm test green ☐ /health 200 ☐ SPA loads',
        ].join('\n'),
      },
      {
        heading: 'Architecture',
        body: [
          bullets([
            'API routes under src/routes/api.js',
            'Schema / migrations under src/db/schema.sql',
            'Config via env (.env.example) — never hardcode credentials',
            'Static client shell in public/; CORS via CORS_ORIGIN in prod',
            'Health endpoint /health for uptime probes; structured JSON errors',
          ]),
          '',
          'Extend carefully: add feature flags for risky paths; keep healthz for uptime probes.',
          'Architecture acceptance: ☐ route map ☐ env list ☐ no secrets in git ☐ healthz green',
        ].join('\n'),
      },
      {
        heading: 'Deployment runbook',
        body: [
          numbered([
            'Copy tree to host or containerize (Node 20+)',
            'Set PORT, DATABASE_URL, JWT_SECRET, CORS_ORIGIN, NODE_ENV=production from .env.example',
            'Apply src/db/schema.sql if using Postgres',
            'npm test && npm start under systemd/PM2/Docker',
            'TLS terminator in front; confirm /health and backup job',
            'Record deploy timestamp and rollback tag',
          ]),
          '',
          'Rollback: previous image/tag + DB migration down plan. Milestone: first prod deploy with monitored error budget.',
          'Day 0 checklist: ☐ env set ☐ migrate ☐ healthz ☐ TLS ☐ backup job scheduled',
        ].join('\n'),
      },
      {
        heading: 'Test plan & milestones',
        body: [
          'Checklist:',
          bullets([
            '☐ Unit/smoke tests green in CI/local (npm test)',
            '☐ Auth happy/fail paths when you add auth',
            '☐ Critical business flow E2E',
            '☐ Backup/restore note for Day 0',
            '☐ Week 2: performance snapshot',
            '☐ Day 30: change-request backlog triage',
          ]),
          '',
          'Milestones: M1 code delivery · M2 deploy · M3 acceptance sign-off.',
        ].join('\n'),
      },
      {
        heading: 'Support & change control',
        body: [
          `Prepared for ${input.clientName}. Route change requests via dashboard support with acceptance criteria and KPI impact.`,
          '',
          bullets([
            'SLA: acknowledge within 1 business day unless retainer says otherwise',
            'Security issues: escalate immediately; rotate secrets if needed',
            'Do not ship with placeholder credentials from .env.example',
          ]),
        ].join('\n'),
      },
    ],
  };
}

export class DeliverableDocumentGeneratorService {
  private finishDoc(
    doc: StructuredDeliverableDoc,
    payload: Record<string, unknown>,
    generationHints?: FulfillmentGenerationHints,
  ): StructuredDeliverableDoc {
    const identity = generationHints?.orderIdentity;
    if (!identity) return doc;
    const clientName =
      typeof payload.clientName === 'string' && payload.clientName.trim().length >= 2
        ? payload.clientName.trim()
        : 'Client';
    return bindDocToOrder(doc, identity, clientName);
  }

  private async aiDoc(
    system: string,
    payload: Record<string, unknown>,
    fallback: StructuredDeliverableDoc,
    generationHints?: FulfillmentGenerationHints,
  ): Promise<StructuredDeliverableDoc> {
    const ai = getAiClient();
    if (!ai.isConfigured()) return this.finishDoc(fallback, payload, generationHints);
    try {
      const chat = await ai.chatCompletions({
        maxTokens: 4500,
        temperature: generationHints?.orderIdentity ? 0.72 : 0.45,
        messages: [
          {
            role: 'system',
            content: `${system}

Hard requirements: JSON only {"title","subtitle","sections":[{"heading","body"}]}.
Minimum 5 sections; each body ≥ 120 chars; include checklists or numbered milestones.
Name the client and industry in the title/subtitle and in at least 3 section bodies.
No lorem ipsum. No stub one-liners. No interchangeable agency boilerplate.
${
  generationHints?.orderIdentity
    ? `UNIQUENESS (mandatory): order ${generationHints.orderIdentity.shortRef} for this buyer only.
- Weave order ${generationHints.orderIdentity.shortRef} into discovery questions and acceptance criteria.
- Address mustSolveProblems / industryPainPoints from the user JSON with concrete owners, tools, and 30-day KPIs for THIS client — not generic "portal + CRM" filler that fits any niche.
- Never write a reusable blank template another payment could reuse verbatim.
- If two different clients in the same industry ordered the same package, their packs must still differ in examples, risks, and next actions.`
    : ''
}`,
          },
          { role: 'user', content: JSON.stringify(mergeHintsIntoPayload(payload, generationHints)) },
        ],
      });
      if (chat?.content) {
        const parsed = parseDocJson(chat.content);
        if (parsed) return this.finishDoc(parsed, payload, generationHints);
      }
    } catch (err) {
      logger.warn('AI deliverable document generation failed — fallback', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return this.finishDoc(fallback, payload, generationHints);
  }

  async generateAuditReport(input: {
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    const industry = pack.displayName;
    return this.aiDoc(
      `Senior consultant. Sections: Executive summary, Current state, Security, Stack recommendations, 90-day roadmap, ROI & acceptance checklist.`,
      { clientName: input.clientName, industry, verticalPack: pack },
      fallbackAudit(input.clientName, industry, pack),
      input.generationHints,
    );
  }

  async generateWorkflowDesign(input: {
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    return this.aiDoc(
      `Business process architect. Include process map, per-step SOPs with SLA/RACI, automations, KPIs, rollout checklist.`,
      { clientName: input.clientName, workflowSteps: pack.workflowSteps, industry: pack.displayName },
      fallbackWorkflow(input.clientName, pack),
      input.generationHints,
    );
  }

  async generateIntegrationGuide(input: {
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    return this.aiDoc(
      `Integration architect. Sections: API overview, Auth, Webhooks, Email/Payments, Onboarding when you add API keys, Testing & go-live checklist, Security runbook. Never claim tools are already connected.`,
      { clientName: input.clientName, modules: pack.coreModules, industry: pack.displayName },
      fallbackIntegration(input.clientName, pack),
      input.generationHints,
    );
  }

  async generateSetupPack(input: {
    tier: 'quick' | 'full' | 'custom';
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    const fb = fallbackSetup(input.tier, input.clientName, pack);
    return this.aiDoc(
      `DevOps/onboarding lead. Expand ${input.tier} setup with actionable Day/Week checklists, milestones, and industry-specific module activation for ${pack.displayName}.`,
      {
        tier: input.tier,
        clientName: input.clientName,
        industry: pack.displayName,
        modules: pack.coreModules,
        workflowSteps: pack.workflowSteps,
      },
      fb,
      input.generationHints,
    );
  }

  async generateRetainerWelcome(input: {
    deliverableId: string;
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const d = getDeliverable(input.deliverableId);
    const pack = verticalPackForIndustry(input.industryCategory);
    const support = SUPPORT_PLANS[input.deliverableId];
    const sections: DeliverablePdfSection[] = [
      {
        heading: 'What is included',
        body: [
          RETAINER_SCOPE[input.deliverableId] ?? 'Services per agreement.',
          '',
          `Industry framing (${pack.displayName}): ${pack.valueProp}`,
        ].join('\n'),
      },
      {
        heading: 'Modules activated',
        body: bullets(
          d?.modules?.length
            ? Array.from(new Set(d.modules.map(clientModuleLabel).filter((m): m is string => Boolean(m))))
            : pack.coreModules.length
              ? pack.coreModules
              : ['Standard support modules'],
        ),
      },
      {
        heading: 'How to reach us',
        body: [
          'Dashboard support tab, kickoff ticket in Tasks, and email per SLA tier. Escalation via admin contact.',
          '',
          'Checklist: ☐ support channel tested ☐ escalation contact saved ☐ first ticket triage SLA understood',
        ].join('\n'),
      },
      {
        heading: 'What you will see in the portal',
        body: bullets([
          'Workspace project linked to this payment',
          'Downloadable welcome PDF + SLA/onboarding pack',
          'Open kickoff support ticket',
          'Deliveries panel with every artifact',
        ]),
      },
      support
        ? {
            heading: 'Every month',
            body: [
              bullets(support.recurring),
              '',
              'Cadence: kickoff in week 1 · ticket review every week · health check and summary every month.',
            ].join('\n'),
          }
        : {
            heading: 'Setup deliverables',
            body: [
              bullets(['Performance summary', 'Pipeline snapshot', 'Recommended next actions tied to KPIs']),
              '',
              'Setup cadence: Week 1 baseline · Week 2 tuning · handoff with next actions. One-time setup, no monthly fee.',
            ].join('\n'),
          },
      {
        heading: 'Getting started',
        body: support
          ? [numbered(support.firstSteps(substanceForPack(pack))), '', bullets(support.checks.map((g) => `☐ ${g}`))].join('\n')
          : [
              numbered(pack.workflowSteps.slice(0, 5).map((s) => `${s.step} (${s.action})`)),
              '',
              bullets(pack.qualityGates.map((g) => `☐ ${g}`)),
            ].join('\n'),
      },
    ];
    if (input.deliverableId === 'lead-gen-retainer') {
      sections.splice(3, 0, {
        heading: 'Channel status',
        body: [
          'LinkedIn Ads and Google Ads stay NOT CONNECTED until you grant access to those ad accounts and live sync is switched on.',
          'Kickoff still delivers the CRM seed, outreach workspace, SLA pack and a channel status report. Lead counts appear only from connected sources.',
        ].join('\n'),
      });
    }
    if (input.deliverableId === 'ai-support-retainer') {
      sections.splice(3, 0, {
        heading: 'Video avatar status',
        body: [
          'RAG knowledge seed and support modules activate immediately.',
          'The HeyGen/D-ID video avatar stays NOT CONNECTED until that provider account is connected; the setup file shows whether the avatar is configured.',
        ].join('\n'),
      });
    }
    return this.finishDoc(
      {
        title: `${d?.name ?? 'Retainer'} — Welcome & Service Scope`,
        subtitle: `${input.clientName} — ${pack.displayName}`,
        sections,
      },
      { clientName: input.clientName },
      input.generationHints,
    );
  }

  async generateSalesEnablement(input: {
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    const sub = substanceForPack(pack);
    const industry = sub.labelEn || pack.displayName;
    return this.aiDoc(
      `Sales enablement lead writing a sales kit for the client's OWN sales team. The client (clientName) is the seller: its reps sell the client's own services to the client's customers in the given industry. Sections: Demo script (15 minutes), Discovery questions & objection handling, FAQ & offer map, Email templates, Closing checklist & KPIs.
- FAQ = questions the client's prospects in this industry ask (pricing model, onboarding time, data/privacy/compliance, results). Answer as guidance or merge fields such as {{offer}}, {{price}}, {{onboarding_time}}, {{proof}}; keep {{name}}, {{date}}, {{blocker}} in email templates.
- Do not mention or price the vendor who produced this kit, its packages, portal, payment flow, or internal process. Never invent prices, statistics, case studies, or guaranteed results.
- Use industrySubstance (sales pains, discovery questions, risks, KPIs, compliance points) as industry context the reps must be fluent in, framed as topics to confirm with each prospect.`,
      {
        clientName: input.clientName,
        industry,
        audience: `${input.clientName} sales reps selling to ${industry} customers`,
        industrySubstance: {
          salesPains: sub.salesPains,
          discoveryQuestions: sub.discoveryQuestions,
          operationalRisks: sub.operationalRisks,
          kpiSet: sub.kpiSet,
          complianceChecklist: sub.complianceChecklist,
          domainTerms: sub.distinctiveTokens,
        },
        keywords: pack.keywords,
      },
      fallbackSales(input.clientName, pack),
      input.generationHints,
    );
  }

  async generateWhiteLabelPack(input: {
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    const niche = pack.displayName;
    return this.aiDoc(
      `Brand strategist. Sections: Brand voice, Partner DNS checklist (partner-owned, not automated), Email setup, Sales collateral, Launch checklist with milestones.`,
      { clientName: input.clientName, industry: niche },
      {
        title: 'White-Label Launch Pack',
        subtitle: `${input.clientName} — ${niche}`,
        sections: [
          {
            heading: 'Brand kit',
            body: [
              `Position ${input.clientName} as a trusted ${niche} delivery partner — not a platform reseller.`,
              '',
              `Value story: ${pack.valueProp}`,
              '',
              bullets([
                'Logo usage: clear space, dark/light variants, favicon, social avatar crop',
                'Primary + accent palette with WCAG AA contrast notes for web and PDF',
                'Type pairing: display for headlines, sans for body, max two families',
                `Tone: confident, specific, outcome-led — ${niche} buyers hate vague SaaS pitch`,
                'Forbidden claims: fake automation, invented staff, unverified delivery dates',
                'Partner one-pager must name the real deliverable SKUs you resell with Omni fulfillment',
              ]),
              '',
              'Milestone: brand kit signed off before any paid ads or cold outreach (Day 0–2).',
            ].join('\n'),
          },
          {
            heading: 'Partner DNS checklist (not automated)',
            body: [
              `Omni does not register or automate custom domain DNS for ${input.clientName}. Your delivered public asset is the hosted partner landing under /sites/{slug}.`,
              '',
              'If you later point your own domain (partner keeps DNS control), use this checklist:',
              '',
              numbered([
                'Choose apex + www strategy (prefer https://www or apex with a single canonical)',
                'Lower TTL, then point A/AAAA or CNAME to the host you control — Omni does not change your registrar',
                'Enable HTTPS on your edge and verify certificate auto-renew',
                'Optional api. subdomain only after TLS is green — do not advertise until live',
                'Keep demos on the Omni /sites/{slug} URL until your custom domain is verified',
              ]),
              '',
              'Checklist: ☐ registrar access ☐ DNS TTL lowered ☐ TLS green ☐ canonical URL decided ☐ /sites landing still works as fallback',
              'Note: custom domain is partner-owned configuration — not part of automated white-label delivery.',
            ].join('\n'),
          },
          {
            heading: 'Email identity',
            body: [
              'Outbound identity must match the partner brand. Shared Gmail or Omni inboxes kill trust.',
              '',
              bullets([
                'Primary: hello@ or sales@ on the partner domain via Resend/SMTP',
                'Verify SPF, DKIM, and DMARC (p=none → quarantine as volume grows)',
                'Warm the domain with low-volume 1:1 mail before any sequence >20/day',
                'Keep a shared ops alias for Omni fulfillment updates (not for client-facing sales)',
                'Test: send to Gmail + Outlook + company catch-all; confirm no spam folder',
              ]),
              '',
              'Checklist: ☐ DNS ☐ SPF ☐ DKIM ☐ DMARC ☐ external inbox test ☐ signature with partner brand',
            ].join('\n'),
          },
          {
            heading: 'Partner one-pager & collateral',
            body: [
              `Collateral package for ${niche} conversations — short enough for a call, specific enough to close.`,
              '',
              bullets([
                'Resale positioning pitch (problem → outcome → proof → next step)',
                'Pricing table tied to recommended packages (EUR, delivery model AUTOMATED / CONFIGURATION REQUIRED / HUMAN)',
                'Onboarding email sequence for partner demos (3 touches max)',
                'Objection sheet: timeline, scope boundaries, what is not included',
                ...pack.outreachHooks.slice(0, 4).map((h) => `Hook: ${h}`),
              ]),
              '',
              'Do not invent case studies. Use only verified client results or clearly labeled examples.',
            ].join('\n'),
          },
          {
            heading: 'Launch checklist',
            body: [
              `Week-0 to Week-2 operating checklist for ${input.clientName}.`,
              '',
              bullets([
                '☐ Brand kit approved by partner owner',
                '☐ Landing published and HTTP 200 with partner brand (no Omni chrome)',
                '☐ Email identity verified (SPF/DKIM + external test)',
                '☐ Demo script rehearsed (15 minutes, one CTA)',
                '☐ First 5 target accounts listed with problem + offer',
                '☐ Week 1 pipeline review booked with Omni ops',
                ...pack.qualityGates.slice(0, 4).map((g) => `☐ ${g}`),
              ]),
              '',
              'Exit criteria: partner can send the live URL + one-pager without Omni staff on the call.',
            ].join('\n'),
          },
          {
            heading: 'Handoff & support boundaries',
            body: [
              'What Omni automates vs what the partner owns after launch.',
              '',
              bullets([
                'Automated: partner landing publish at /sites/{slug}, brand PDF pack, fulfillment kickoff for sold SKUs',
                'Partner-owned: legal entity, local pricing markups, human sales calls, custom domain DNS (not automated)',
                'Escalation: support ticket with payment/order ID when a sold package needs rework',
                'Selling rule: never claim a custom domain or LinkedIn/Google Ads are live until they are configured',
              ]),
              '',
              `Prepared for ${input.clientName} · vertical ${niche} · white-label-setup`,
            ].join('\n'),
          },
        ],
      },
      input.generationHints,
    );
  }

  async generateSiteDeliveryPack(input: {
    deliverableId: string;
    clientName: string;
    industryCategory?: string | null;
    publicUrl: string;
    absoluteUrl: string;
    pageCount?: number | null;
    catalogCount?: number | null;
    generationHints?: FulfillmentGenerationHints;
    /** website-subscription: where the client's domain must point and where they connect it. */
    customDomain?: { dnsTarget: { hostname: string; ipv4: string[] }; connectPath: string };
    /** website-subscription months 2+: the paid month this pack confirms (same site, renewed). */
    subscriptionPeriod?: {
      periodNumber: number;
      periodStart: string;
      periodEnd: string;
      editMinutes: number;
      connectedDomain?: string | null;
    };
  }): Promise<StructuredDeliverableDoc> {
    const d = getDeliverable(input.deliverableId);
    const pack = verticalPackForIndustry(input.industryCategory);
    const sub = substanceForPack(pack);
    const industry = sub.labelEn || pack.displayName;
    const isSubscription = input.deliverableId === 'website-subscription';
    const kind =
      input.deliverableId === 'website-ecommerce'
        ? 'ecommerce storefront (complete)'
        : input.deliverableId === 'website-business'
          ? 'multi-page business website'
          : isSubscription
            ? 'multi-page business website on a monthly plan (hosting, your own domain and monthly edits included)'
            : 'landing page';
    const sections: DeliverablePdfSection[] = [
      {
        heading: 'What shipped',
        body: [
          `${kind} for ${input.clientName} in ${industry}.`,
          `Live URL (path): ${input.publicUrl}`,
          `Open in browser: ${input.absoluteUrl}`,
          input.pageCount ? `Pages generated: ${input.pageCount}` : 'Pages generated: see live site navigation',
          input.catalogCount ? `Catalog products: ${input.catalogCount}` : null,
          '',
          `Positioning: ${pack.valueProp}`,
          `Industry terms in copy scope: ${sub.distinctiveTokens.join(', ')}`,
          `Focus areas: ${pack.researchFocus.slice(0, 4).join('; ')}`,
        ]
          .filter((line) => line !== null)
          .join('\n'),
      },
      {
        heading: 'Brand & messaging checklist',
        body: [
          `Confirm the live page reads as ${input.clientName} — not a platform placeholder.`,
          '',
          bullets([
            `☐ Brand/title shows ${input.clientName}`,
            `☐ Primary offer language fits ${industry}`,
            `☐ CTA matches sales path (contact / book / buy)`,
            `☐ Industry phrases present: ${sub.distinctiveTokens.slice(0, 4).join(', ')}`,
            `☐ Pain points reflected: ${sub.salesPains.slice(0, 3).join('; ')}`,
          ]),
          '',
          'Milestone M1: owner screenshots the hero + CTA for kickoff ticket evidence.',
        ].join('\n'),
      },
      {
        heading: 'How to share with clients',
        body: [
          `Send ${input.absoluteUrl} as your hosted presence under omnigrouptech.com.`,
          isSubscription
            ? 'Your own domain is part of this plan (see "Connect your domain"). Share this URL until the DNS check passes, then switch every link to your domain.'
            : 'Custom domain DNS is not included — keep this URL or add a redirect / CNAME at your registrar when ready.',
          '',
          'Share checklist:',
          numbered([
            'Paste the absolute URL into email signature and social bios',
            'Add to proposals as “live preview” before custom domain',
            'Share with sales so demos use the same CTA as the site',
            `Mention ${industry} positioning: ${pack.outreachHooks.slice(0, 2).join(' | ')}`,
          ]),
          '',
          'Acceptance: one outbound message with the live URL sent by the client team.',
        ].join('\n'),
      },
      {
        heading: 'SEO & social basics',
        body: [
          'Title/meta and Open Graph tags are set on the published page. Favicon is served from the site shell.',
          '',
          bullets([
            `Primary keywords to monitor: ${pack.keywords.slice(0, 8).join(', ')}`,
            'Verify link previews (Slack/WhatsApp/LinkedIn) after first share',
            'Keep NAP consistent if you also claim Google Business Profile',
            `Avoid inventing review counts or ${industry} certifications not yet earned`,
          ]),
          '',
          'Day-7 checklist: ☐ preview card OK ☐ title unique ☐ no Omni chrome in visible copy',
        ].join('\n'),
      },
      {
        heading: 'Analytics snippet guide (you add the ID)',
        body: [
          'This package prepares placement guidance — it does not create a live analytics property for you.',
          '',
          'Plausible:',
          'Add <script defer data-domain="YOUR_DOMAIN" src="https://plausible.io/js/script.js"></script> via a future content refresh, or track outbound clicks to this URL in your existing analytics.',
          '',
          'GA4:',
          'Create a property, copy Measurement ID (G-XXXX), and paste into your marketing stack when ready. Until then, treat contact CTA clicks as the conversion event.',
          '',
          `${industry} KPIs to wire once analytics is live:`,
          bullets(sub.kpiSet),
          '',
          'Checklist: ☐ property created ☐ ID stored in password manager ☐ goal/event named for primary CTA',
        ].join('\n'),
      },
      {
        heading: 'Retargeting pixel placement guide',
        body: [
          'Meta/Google remarketing pixels require your ad account ID. Do not invent pixel IDs.',
          '',
          numbered([
            'Create the pixel / tag in your ads account',
            'Place it on the live page only after credentials are live',
            'Map the primary CTA as the conversion event',
            `Align creative with ${industry} pains: ${sub.salesPains.slice(0, 2).join('; ')}`,
          ]),
          '',
          'Note: ad channels stay NOT CONNECTED until you add your own keys — the site CTA works without pixels.',
          'Milestone: pixel plan documented even if install is deferred.',
        ].join('\n'),
      },
      {
        heading: 'Launch QA & acceptance',
        body: [
          `QA gate for ${input.clientName} (${industry}) before paid traffic:`,
          bullets([
            '☐ Mobile viewport: hero + CTA readable without horizontal scroll',
            '☐ Contact / checkout path returns success feedback',
            '☐ Your brand name (not a placeholder or ours) in the page title and body',
            ...pack.qualityGates.slice(0, 4).map((g) => `☐ ${g}`),
            ...sub.complianceChecklist.slice(0, 2).map((c) => `☐ ${c}`),
          ]),
          '',
          'Acceptance: owner signs kickoff ticket that the live URL is shareable.',
        ].join('\n'),
      },
    ];
    if (input.deliverableId === 'website-ecommerce') {
      sections.push({
        heading: 'Checkout & shop operations',
        body: [
          'Buyers get a live shop page, industry catalog with per-SKU stock, cart, configurable tax/shipping, and a working order path.',
          '',
          bullets([
            'Bank transfer always works (payment reference on each order)',
            'Card checkout uses Stripe TEST when platform keys are configured',
            'Orders create a CRM contact + in-app notification; stock decrements on success',
            `Catalog count shipped: ${input.catalogCount ?? 'see shop page'}`,
            `Industry merchandising tokens: ${sub.distinctiveTokens.slice(0, 4).join(', ')}`,
          ]),
          '',
          'EXTERNAL CONFIGURATION REQUIRED: Stripe LIVE keys and client Stripe Connect / own merchant account are not wired by this package.',
          '',
          'Ops checklist: ☐ place test bank-transfer order ☐ confirm CRM contact ☐ verify stock decrement ☐ record tax/shipping defaults',
        ].join('\n'),
      });
    }
    if (isSubscription && input.subscriptionPeriod) {
      const period = input.subscriptionPeriod;
      const from = period.periodStart.slice(0, 10);
      const to = period.periodEnd.slice(0, 10);
      sections.push({
        heading: 'This paid month',
        body: [
          `Month ${period.periodNumber} of your website plan for ${input.clientName} is paid from ${from} to ${to}.`,
          'Your site keeps the same address, pages and domain settings; nothing was rebuilt or replaced.',
          '',
          bullets([
            `Site: ${input.absoluteUrl}`,
            period.connectedDomain
              ? `Your domain: https://${period.connectedDomain} (connected, HTTPS on)`
              : 'Your domain: not connected yet (see "Connect your domain")',
            `Edits this month: up to ${period.editMinutes} minutes, requested in this month's edit ticket in portal Tasks`,
            'Response target for edit requests: 24 hours',
          ]),
          '',
          `Checklist: ☐ site opens ☐ domain opens over HTTPS ☐ edit requests for ${from} to ${to} sent in the ticket`,
          'Acceptance: the site stays online through the paid month and requested edits are done within the edit time.',
        ].join('\n'),
      });
    }
    if (isSubscription) {
      const target = input.customDomain?.dnsTarget;
      const connectPath = input.customDomain?.connectPath ?? '/dashboard/deliveries';
      const aLine = target?.ipv4.length
        ? `A record for host "@" → ${target.ipv4.join(', ')}`
        : 'A record for host "@" → the server address shown next to your site after you add the domain';
      const cnameLine = `CNAME record for host "www" → ${target?.hostname || 'the target host shown next to your site'}`;
      sections.push({
        heading: 'Connect your domain',
        body: [
          `Your site for ${input.clientName} runs on your own domain once the DNS records point to our server. We check the records and issue the HTTPS certificate automatically.`,
          '',
          numbered([
            `Open the client portal → Deliveries → Your live sites (${connectPath}) and type your domain, for example yourcompany.com`,
            `At your domain registrar or DNS host add: ${aLine}`,
            `Also add: ${cnameLine}`,
            'Delete any other A or AAAA records on the same hosts (old hosting), otherwise visitors may land on the old site',
            'Press "Check DNS" in the portal; DNS changes can take from a few minutes to a few hours',
            'When the check passes, open https:// plus your domain — the certificate is issued on the first visit',
          ]),
          '',
          'Checklist: ☐ domain added in portal ☐ A record set ☐ www CNAME set ☐ old records removed ☐ DNS check passed ☐ https opens without a warning',
          'Acceptance: your domain opens this site over HTTPS; the /sites/ address keeps working as a backup link.',
        ].join('\n'),
      });
      sections.push({
        heading: 'Your monthly plan',
        body: [
          'What every month of the plan includes:',
          bullets([
            'Hosting, HTTPS certificate renewal and platform updates for this site',
            'Your domain connected and kept on HTTPS while the plan is active',
            'Small content edits up to 1 hour per month (texts, prices, opening hours, photos you send)',
            'Edit requests go through your kickoff ticket in portal Tasks; response target 24 hours',
            'Unused edit time does not carry over to the next month',
          ]),
          '',
          'Payment: one payment per month by card, PayPal or bank transfer, as chosen at checkout. Cancel any month — there is no minimum term.',
          'When the plan ends, the site goes offline at the end of the paid month. On request we export the page texts so you can reuse them elsewhere; a domain you registered yourself always stays yours.',
          '',
          'Milestone M1: first edit request filed in the kickoff ticket (or confirmation that none is needed this month).',
        ].join('\n'),
      });
      sections.push({
        heading: 'No domain yet?',
        body: [
          'Reply in your kickoff ticket with two or three names you like. We check availability and register a standard domain (.com, .net, .eu or your country domain) in your company name.',
          '',
          bullets([
            'The yearly registration fee is included while the plan is active',
            'Premium or already-taken names are not included; we suggest close alternatives',
            'If you cancel, we transfer the domain to you (or to your registrar) on request',
            'Email mailboxes on the domain are not part of this plan; any email provider can be added with its own records',
          ]),
          '',
          'Checklist: ☐ name chosen ☐ company details confirmed for the registration ☐ domain connected in the portal',
        ].join('\n'),
      });
    }
    if (input.deliverableId === 'website-business' || isSubscription) {
      sections.push({
        heading: 'Google Business Profile checklist',
        body: [
          `Align GBP with the ${industry} multi-page site for ${input.clientName}:`,
          numbered([
            'Claim GBP for the exact business name',
            'Match NAP to the contact page',
            'Add services/pricing categories from the live site',
            'Link the live URL in the GBP website field',
            'Upload 3+ real photos (client-owned — not stock placeholders)',
            `Reflect differentiators: ${sub.distinctiveTokens.slice(0, 3).join(', ')}`,
          ]),
          '',
          'Milestone: GBP website field points at the hosted URL before local ads.',
        ].join('\n'),
      });
    }
    sections.push({
      heading: '30-day content & CRM follow-through',
      body: [
        `After launch, keep ${industry} momentum without inventing metrics:`,
        bullets([
          ...sub.setupMilestones.map((m) => `☐ ${m}`),
          `☐ Review KPIs weekly: ${sub.kpiSet.slice(0, 3).join('; ')}`,
          `☐ Watch risks: ${sub.operationalRisks.slice(0, 2).join('; ')}`,
          '☐ Log inbound leads in CRM with source = site CTA',
        ]),
        '',
        'Discovery prompts for the first optimization call:',
        numbered(sub.discoveryQuestions.slice(0, 3)),
        '',
        `Industry focus: ${pack.researchFocus.slice(0, 3).join('; ')}.`,
        isSubscription
          ? 'Optional next steps: local SEO, review requests, audit, or CRM sync once inbound leads arrive.'
          : 'Optional next steps: custom domain, content refresh, audit, or CRM sync once inbound leads arrive.',
      ].join('\n'),
    });
    sections.push({
      heading: 'Next upgrades',
      body: [
        bullets([
          isSubscription
            ? 'Email mailboxes on your domain (separate email provider)'
            : 'Custom domain DNS (client-owned registrar)',
          'Content refresh retainer for seasonal offers',
          `Deeper ${industry} audit if stack/security questions remain`,
          'Integration package when third-party APIs must be wired',
        ]),
        '',
        `Prepared for ${input.clientName} · ${industry} · ${input.deliverableId}`,
        'Note: this PDF mirrors the live handoff — downloadable proof in Deliveries, not a one-page stub.',
      ].join('\n'),
    });
    return this.finishDoc(
      {
        title: `${d?.name ?? 'Site'} — Delivery pack`,
        subtitle: `${input.clientName} — ${industry}`,
        sections,
      },
      { clientName: input.clientName },
      input.generationHints,
    );
  }

  async generateSoftwareHandoff(input: {
    clientName: string;
    projectName: string;
    description: string;
    outputDir: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    const fb = fallbackSoftwareHandoff({
      clientName: input.clientName,
      projectName: input.projectName,
      description: input.description,
      outputDir: input.outputDir,
      industry: pack.displayName,
    });
    return this.aiDoc(
      `Staff engineer writing client handoff. Sections: overview, artifacts, how to run the scaffold, architecture, deployment runbook, test plan & milestones, support. Document npm test/start, .env.example, and deploy steps explicitly.`,
      {
        clientName: input.clientName,
        projectName: input.projectName,
        description: input.description,
        outputDir: input.outputDir,
        industry: pack.displayName,
      },
      fb,
      input.generationHints,
    );
  }

  async generateVerticalPackBrief(input: {
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    const sub = substanceForPack(pack);
    const industry = sub.labelEn || pack.displayName;
    return this.finishDoc(
      {
      title: `Vertical Solution — ${pack.displayName}`,
      subtitle: `${input.clientName} — ${industry}`,
      sections: [
        {
          heading: 'Value proposition',
          body: [
            pack.valueProp,
            '',
            `Prepared for ${input.clientName} in ${industry}.`,
            `Domain focus: ${sub.distinctiveTokens.slice(0, 5).join(', ')}`,
            '',
            'Sales pains this pack addresses:',
            bullets(sub.salesPains.slice(0, 4)),
            '',
            'Milestone M1: align on primary offer + success KPI within kickoff week.',
            'Checklist: ☐ primary offer named ☐ KPI owner ☐ kickoff week booked ☐ lead counts only from connected sources',
          ].join('\n'),
        },
        {
          heading: 'Optional follow-on packages',
          body: [
            pack.recommendedDeliverables.length
              ? pack.recommendedDeliverables.map((d) => `• ${d.name}`).join('\n')
              : '• Full onboarding, Technical audit',
            '',
            'Sequencing guidance:',
            numbered([
              'Confirm portal entitlements + CRM DEMO seed (this pack)',
              'Add Full onboarding or a Technical audit if migration or stack review is needed',
              'Keep LinkedIn/Google Ads NOT CONNECTED until API credentials exist',
            ]),
            '',
            'Checklist: ☐ sequence agreed ☐ follow-on packages are optional',
          ].join('\n'),
        },
        {
          heading: 'Implementation workflow',
          body: [
            numbered(pack.workflowSteps.map((s) => `${s.step} — ${s.action} (${s.moduleSlug})`)),
            '',
            `${industry} workflow nuances:`,
            bullets(sub.workflowNuances),
            '',
            'Checklist: ☐ stages in CRM ☐ first automation dry-run ☐ owner training ☐ DEMO vs live rows labeled',
            `Milestone M2: first ${industry} stage practice complete.`,
          ].join('\n'),
        },
        {
          heading: 'Quality gates & compliance',
          body: [
            bullets(pack.qualityGates.map((g) => `☐ ${g}`)),
            '',
            `${industry} compliance reminders:`,
            bullets(sub.complianceChecklist.slice(0, 4).map((c) => `☐ ${c}`)),
            '',
            `Operational risks: ${sub.operationalRisks.slice(0, 3).join('; ')}`,
            '',
            'Acceptance: SLA/onboarding pack + FAQ seed downloaded; kickoff ticket open.',
          ].join('\n'),
        },
        {
          heading: 'Keywords, modules & 90-day focus',
          body: [
            `Keywords: ${pack.keywords.join(', ')}`,
            `Modules: ${pack.coreModules.join(', ')}`,
            '',
            'Research focus:',
            bullets(pack.researchFocus),
            '',
            `${industry} KPIs:`,
            bullets(sub.kpiSet.map((k) => `☐ Track: ${k}`)),
            '',
            'Day 30 / Day 60 / Day 90: review KPI pack and backlog with client.',
            `Setup milestones: ${sub.setupMilestones.join('; ')}`,
            '',
            'Checklist: ☐ Day-30 review ☐ Day-60 backlog ☐ Day-90 ROI ☐ channel status reviewed',
          ].join('\n'),
        },
        {
          heading: 'Kickoff runbook & channel status',
          body: [
            `Day-to-day runbook for ${input.clientName} operators:`,
            numbered([
              'Login → Notifications → Billing → Deliveries (download this PDF + SLA pack)',
              'Confirm CRM DEMO seed; do not treat samples as live leads',
              'Use the kickoff support ticket for blockers (include payment/order ID)',
              `Revisit discovery prompts: ${sub.discoveryQuestions.slice(0, 2).join('; ')}`,
              `Integration notes for later wiring: ${sub.integrationNotes.slice(0, 2).join('; ')}`,
            ]),
            '',
            'Scope boundaries:',
            bullets([
              'LinkedIn Ads / Google Ads / Apollo remain NOT CONNECTED until APIs are wired',
              'Automation module entitled ≠ external automations connected',
              'Lead counts appear only once a lead source is connected',
            ]),
            '',
            'Checklist: ☐ SLA pack verified ☐ FAQ seed reviewed ☐ operators named ☐ escalation email known',
          ].join('\n'),
        },
      ],
      },
      { clientName: input.clientName },
      input.generationHints,
    );
  }

  /** Built only from a real measurement: there is no template version, so nothing is claimed that was not tested. */
  async generateAccessibilityAuditReport(input: {
    clientName: string;
    industryCategory?: string | null;
    measurement: AccessibilityAuditMeasurement;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const industry = getIndustryCategory(input.industryCategory ?? '');
    return this.finishDoc(
      buildAccessibilityAuditDoc({
        clientName: input.clientName,
        industryLabel: industry?.name ?? null,
        industrySlug: industry?.slug ?? input.industryCategory ?? null,
        measurement: input.measurement,
      }),
      { clientName: input.clientName },
      input.generationHints,
    );
  }

  async generateSeoAuditReport(input: {
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    const sub = substanceForPack(pack);
    const industry = sub.labelEn || pack.displayName;
    return this.finishDoc(
      {
        title: `SEO Audit & 90-Day Optimization Plan`,
        subtitle: `${input.clientName} — ${industry}`,
        sections: [
          {
            heading: 'Executive summary',
            body: [
              `Technical SEO audit for ${input.clientName} in ${industry}.`,
              '',
              `This report covers: crawlability, Core Web Vitals, mobile-first indexing, keyword gap analysis, competitor benchmark, and a 90-day improvement roadmap.`,
              '',
              'Key deliverables: prioritized fix list, keyword opportunity map, 90-day SEO task calendar.',
              'Milestone: Week 1 — implement critical technical fixes. Month 1 — baseline rankings recorded.',
            ].join('\n'),
          },
          {
            heading: 'Technical SEO crawl',
            body: [
              'Crawlability and indexing assessment:',
              '',
              bullets([
                'robots.txt + XML sitemap validation — ensure all key pages are discoverable',
                'Canonical tags: check for duplicate content and canonical chain issues',
                'HTTP status codes: identify 404s, redirect chains (3xx), and soft 404s',
                'Crawl budget: page count vs indexed count ratio analysis',
                `Internal linking structure for ${industry} service pages`,
                'Structured data / Schema.org markup (LocalBusiness, Service, FAQ, Review)',
                'Hreflang tags if multi-language/region applies',
              ]),
              '',
              `Checklist: ☐ sitemap submitted ☐ robots.txt reviewed ☐ canonical tags audited ☐ redirect chains resolved`,
            ].join('\n'),
          },
          {
            heading: 'Core Web Vitals & page speed',
            body: [
              'Performance metrics against Google CWV thresholds:',
              '',
              bullets([
                'LCP (Largest Contentful Paint) — target < 2.5s on mobile',
                'FID / INP (Interaction to Next Paint) — target < 200ms',
                'CLS (Cumulative Layout Shift) — target < 0.1',
                'TTFB (Time to First Byte) — hosting/CDN assessment',
                'Image optimization: WebP/AVIF, lazy loading, responsive srcset',
                'JavaScript bundle analysis: render-blocking scripts, unused code',
                'Font loading strategy: FOUT vs FOIT, preload critical fonts',
              ]),
              '',
              `This pack sets the targets and fix actions; record the current value for each metric from PageSpeed Insights or Search Console for ${input.clientName}'s site.`,
              'Checklist: ☐ LCP measured ☐ INP measured ☐ CLS measured ☐ image audit done ☐ JS bundle reviewed',
            ].join('\n'),
          },
          {
            heading: 'Keyword gap analysis',
            body: [
              `Keyword opportunity mapping for ${input.clientName} in ${industry}:`,
              '',
              bullets([
                'Current ranking keywords: position distribution (1-3, 4-10, 11-20, 20+)',
                'Competitor keyword overlap: terms they rank for that you don\'t',
                'Long-tail opportunities: low-competition, high-intent keywords',
                `Industry-specific terms: ${sub.distinctiveTokens.slice(0, 6).join(', ')}`,
                'Content gap: topics competitors cover with no matching page on your site',
                'Featured snippet opportunities: question-based queries in your niche',
              ]),
              '',
              'Action: prioritize by search volume × conversion intent × ranking difficulty.',
              `Milestone: keyword target list finalized by Week 2 for ${input.clientName}.`,
            ].join('\n'),
          },
          {
            heading: 'Competitor SEO benchmark',
            body: [
              'Benchmark against top 3 organic competitors:',
              '',
              bullets([
                'Domain authority / domain rating comparison',
                'Backlink profile: referring domains count, quality, anchor text distribution',
                'Content velocity: how often competitors publish and update',
                'Top-performing pages: which competitor content drives the most organic traffic',
                `${industry}-specific directories and citations they leverage`,
              ]),
              '',
              'Deliverable: competitor comparison matrix with actionable gaps.',
              'Checklist: ☐ 3 competitors identified ☐ backlink profiles compared ☐ content gaps mapped',
            ].join('\n'),
          },
          {
            heading: 'On-page optimization recommendations',
            body: [
              'Page-by-page optimization priorities:',
              '',
              bullets([
                'Title tags: include primary keyword, brand, and value proposition (50-60 chars)',
                'Meta descriptions: compelling CTAs with secondary keywords (150-160 chars)',
                'H1-H3 hierarchy: one H1 per page, logical heading nesting',
                'Internal linking: hub-and-spoke model for service clusters',
                'Content depth: thin pages flagged with minimum 800-word target for key pages',
                'Image alt text: descriptive, keyword-aware, accessibility-compliant',
                'URL structure: clean, keyword-bearing, no parameter pollution',
              ]),
              '',
              `Focus: ${input.clientName}'s highest-traffic pages first, then expand to ${industry} landing pages.`,
            ].join('\n'),
          },
          {
            heading: '90-day SEO roadmap',
            body: [
              'Month 1 — Foundation:',
              numbered([
                'Implement all critical technical fixes (crawl, speed, mobile)',
                'Submit corrected sitemap to Google Search Console',
                'Set up rank tracking for 30 target keywords',
                'Baseline Core Web Vitals scores recorded',
              ]),
              '',
              'Month 2 — Content & on-page:',
              numbered([
                'Publish/update 4 optimized pages targeting keyword gaps',
                'Internal linking restructure for top service pages',
                'Schema markup implementation (LocalBusiness, FAQ)',
                'First backlink outreach campaign (5 targets)',
              ]),
              '',
              'Month 3 — Growth & measure:',
              numbered([
                'Keyword position delta report vs baseline',
                'Core Web Vitals re-test after optimizations',
                'Content calendar for next quarter based on results',
                'Competitor re-benchmark to track gap closure',
              ]),
              '',
              'Note: on-page improvements require CMS access — NOT CONNECTED until credentials provided.',
              `Checklist: ☐ GSC access ☐ analytics baseline ☐ rank tracker configured ☐ ${input.clientName} CMS access pending`,
            ].join('\n'),
          },
        ],
      },
      { clientName: input.clientName },
      input.generationHints,
    );
  }

  async generateEmailMarketingPack(input: {
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    const sub = substanceForPack(pack);
    const industry = sub.labelEn || pack.displayName;
    return this.finishDoc(
      {
        title: `Email & SMS Flows Setup`,
        subtitle: `${input.clientName} — ${industry}`,
        sections: [
          {
            heading: 'Campaign strategy overview',
            body: [
              `Email & SMS flows setup for ${input.clientName} in ${industry}. One-time setup, no monthly fee.`,
              '',
              'This pack delivers:',
              bullets([
                'Audience segmentation framework with lifecycle stages',
                '4 ready-to-customize email sequence templates',
                '2 SMS campaign blueprints for high-intent triggers',
                'Compliance checklist (CAN-SPAM / GDPR / TCPA)',
                'KPI dashboard template for open rate, CTR, conversion tracking',
              ]),
              '',
              'Note: sending infrastructure is CONFIGURATION REQUIRED. Resend or Twilio API keys must be provided before live sends.',
              'Milestone: sequences loaded into send tool within kickoff week.',
            ].join('\n'),
          },
          {
            heading: 'Audience segmentation',
            body: [
              `Segmentation model for ${input.clientName}:`,
              '',
              bullets([
                'New leads (0-7 days): welcome + value demonstration sequence',
                'Engaged prospects (opened 2+ emails): nurture + case study drip',
                'Inactive contacts (90+ days no open): re-engagement or sunset',
                'Customers: onboarding, upsell, review request, renewal reminder',
                `${industry}-specific segments: ${sub.salesPains.slice(0, 3).join('; ')}`,
              ]),
              '',
              'Each segment has: entry trigger, exit criteria, max frequency cap, and a suppression list rule.',
              'Checklist: ☐ segments defined ☐ entry/exit triggers mapped ☐ frequency caps set ☐ suppression rules active',
            ].join('\n'),
          },
          {
            heading: 'Email sequence templates',
            body: [
              '4 ready-to-customize sequences:',
              '',
              '**Sequence 1 — Welcome (5 emails, 14 days)**',
              bullets([
                'Day 0: Welcome + what to expect + quick win CTA',
                'Day 2: Problem-aware content (industry pain point #1)',
                'Day 5: Case study / social proof',
                'Day 9: Value offer + FAQ answers',
                'Day 14: Direct CTA + reply trigger',
              ]),
              '',
              '**Sequence 2 — Nurture (4 emails, 30 days)**',
              bullets([
                'Week 1: Educational content on top industry challenge',
                'Week 2: How-to guide with actionable steps',
                'Week 3: Comparison / buying guide',
                'Week 4: Limited-time offer or consultation CTA',
              ]),
              '',
              '**Sequence 3 — Re-engagement (3 emails, 10 days)**',
              bullets([
                'Day 0: "We miss you" + new value since last visit',
                'Day 4: Exclusive offer for returning contacts',
                'Day 10: Final notice + unsubscribe option (list hygiene)',
              ]),
              '',
              '**Sequence 4 — Post-purchase (4 emails, 30 days)**',
              bullets([
                'Day 0: Thank you + onboarding quick-start',
                'Day 7: Tips & best practices for their purchase',
                'Day 21: Review / testimonial request',
                'Day 30: Upsell / cross-sell recommendation',
              ]),
              '',
              `All templates use ${input.clientName} brand voice and ${industry} terminology.`,
              'Checklist: ☐ brand voice applied ☐ subject lines A/B variants written ☐ preview text included ☐ unsubscribe link present',
            ].join('\n'),
          },
          {
            heading: 'SMS campaign blueprints',
            body: [
              '2 SMS blueprints for high-intent triggers:',
              '',
              '**SMS Blueprint 1 — Appointment / demo reminder**',
              bullets([
                '24h before: "Hi {name}, your {service} is tomorrow at {time}. Reply YES to confirm."',
                '1h before: "Reminder: {service} in 1 hour. Need to reschedule? Reply CHANGE."',
                'No-show follow-up: "We missed you. Reply REBOOK for a new slot."',
              ]),
              '',
              '**SMS Blueprint 2 — Flash offer / urgency**',
              bullets([
                'Trigger: new product/service launch or seasonal promotion',
                'Template: "{name}, {offer} ends {date}. {link} to claim. Reply STOP to opt out."',
                'Follow-up (48h): "Last chance: {offer}. {link}"',
              ]),
              '',
              'Compliance: TCPA opt-in required before any SMS. Every message includes opt-out instructions.',
              'Note: SMS sending requires Twilio or equivalent — CONFIGURATION REQUIRED.',
            ].join('\n'),
          },
          {
            heading: 'Compliance & deliverability',
            body: [
              'Legal and deliverability requirements:',
              '',
              bullets([
                'CAN-SPAM: physical address in footer, working unsubscribe, no misleading headers',
                'GDPR: explicit consent record, data processing basis documented, right to erasure flow',
                'TCPA (SMS): prior express written consent, opt-out honored within 10 business days',
                'Domain warmup: start at 50 emails/day, increase 25% daily for 2 weeks',
                'SPF + DKIM + DMARC configured on sending domain',
                'Bounce handling: auto-suppress hard bounces, monitor soft bounce rate < 2%',
                'Spam complaint rate: target < 0.1% (Google postmaster threshold)',
              ]),
              '',
              'Checklist: ☐ SPF ☐ DKIM ☐ DMARC ☐ unsubscribe tested ☐ physical address in footer ☐ SMS consent flow built',
            ].join('\n'),
          },
          {
            heading: 'KPI tracking & reporting',
            body: [
              'Metrics to track each month in your own analytics tool:',
              '',
              bullets([
                'Open rate: target 25-40% (industry-adjusted)',
                'Click-through rate: target 3-8%',
                'Conversion rate: form fill / purchase from email traffic',
                'Unsubscribe rate: healthy < 0.5% per campaign',
                'List growth rate: new subscribers vs churned',
                'Revenue per email: total email-attributed revenue / emails sent',
                'SMS response rate: target 15-25% for appointment confirmations',
              ]),
              '',
              `Dashboard template provided for ${input.clientName} to track in their analytics tool.`,
              'Milestone: first campaign sent within 2 weeks of send tool configuration.',
            ].join('\n'),
          },
        ],
      },
      { clientName: input.clientName },
      input.generationHints,
    );
  }

  async generateReputationManagementPack(input: {
    clientName: string;
    industryCategory?: string | null;
    generationHints?: FulfillmentGenerationHints;
  }): Promise<StructuredDeliverableDoc> {
    const pack = verticalPackForIndustry(input.industryCategory);
    const sub = substanceForPack(pack);
    const industry = sub.labelEn || pack.displayName;
    return this.finishDoc(
      {
        title: `Reviews & Reputation Setup`,
        subtitle: `${input.clientName} — ${industry}`,
        sections: [
          {
            heading: 'Reputation strategy overview',
            body: [
              `Reviews and reputation setup for ${input.clientName} in ${industry}. One-time setup, no monthly fee.`,
              '',
              'This pack delivers:',
              bullets([
                'Google Business Profile audit and optimization recommendations',
                'Review funnel design: trigger → ask → respond → amplify',
                'Response template library (positive, neutral, negative reviews)',
                'Monitoring dashboard setup for review alerts',
                'Competitor review benchmark analysis',
                'Monthly review growth targets and tracking framework',
              ]),
              '',
              'Note: automated review requests require Google Business / Yelp API keys — CONFIGURATION REQUIRED.',
              'Milestone: review funnel active within first 2 weeks of API configuration.',
            ].join('\n'),
          },
          {
            heading: 'Google Business Profile audit',
            body: [
              `Current-state assessment of ${input.clientName}'s online presence:`,
              '',
              bullets([
                'GBP listing completeness: name, address, phone, hours, categories, description',
                'Photo count and quality: exterior, interior, team, products (target 25+ photos)',
                'Category accuracy: primary and secondary categories for maximum visibility',
                'Service area and attributes: ensure all relevant attributes are claimed',
                'Q&A section: seed with common customer questions and answers',
                `${industry}-specific attributes: appointment links, service menus, booking buttons`,
              ]),
              '',
              'Action items prioritized by impact on local pack ranking.',
              'Checklist: ☐ NAP consistency verified ☐ categories optimized ☐ photos uploaded ☐ Q&A seeded ☐ attributes complete',
            ].join('\n'),
          },
          {
            heading: 'Review funnel design',
            body: [
              'Automated review request workflow:',
              '',
              '**Step 1 — Trigger identification**',
              bullets([
                'Post-purchase / post-service completion (best conversion window: 1-24 hours)',
                'Positive CSAT score or NPS response (promoters only)',
                'Milestone completion (e.g., project delivered, support ticket resolved)',
              ]),
              '',
              '**Step 2 — Review ask sequence**',
              bullets([
                'SMS (primary): short, direct, one-tap Google review link',
                'Email (secondary): branded template with embedded star selector',
                'In-person: QR code at point of service / on receipts',
              ]),
              '',
              '**Step 3 — Sentiment gate**',
              bullets([
                'Happy path → direct to Google / Yelp / industry directory',
                'Unhappy path → redirect to private feedback form (prevent public negative review)',
                'Neutral → follow up with "how can we do better" before asking for public review',
              ]),
              '',
              '**Step 4 — Amplification**',
              bullets([
                'Share positive reviews on website testimonials widget',
                'Social media highlights for 5-star reviews',
                'Case study extraction from detailed positive reviews',
              ]),
              '',
              `Designed for ${input.clientName}'s ${industry} customer journey.`,
              'Checklist: ☐ trigger events defined ☐ SMS template written ☐ email template written ☐ sentiment gate configured ☐ amplification channel chosen',
            ].join('\n'),
          },
          {
            heading: 'Response template library',
            body: [
              '15 response templates organized by review type:',
              '',
              '**Positive reviews (5 templates)**',
              bullets([
                'Generic thank-you with personal touch',
                'Highlight-specific: "We\'re glad you loved {specific service}"',
                'Referral prompt: thank + gentle referral suggestion',
                'Return customer: acknowledge loyalty',
                'Team mention: credit specific team member if named',
              ]),
              '',
              '**Neutral reviews (5 templates)**',
              bullets([
                'Acknowledge + ask what would make it 5 stars',
                'Offer to make it right with specific next step',
                'Request private conversation for detailed feedback',
                'Thank for honesty + share improvement already made',
                'Invite to try again with specific value proposition',
              ]),
              '',
              '**Negative reviews (5 templates)**',
              bullets([
                'Empathize + apologize + offer resolution (take offline)',
                'Factual correction (when review contains inaccuracies)',
                'Service recovery offer with direct contact info',
                'Systematic issue acknowledgment + fix timeline',
                'Professional close when resolution is impossible',
              ]),
              '',
              'All templates include: owner name, response within 24h guideline, no defensive language rule.',
              `Language adapted for ${industry} customer expectations and ${input.clientName} brand voice.`,
            ].join('\n'),
          },
          {
            heading: 'Monitoring & alerts',
            body: [
              'Review monitoring setup:',
              '',
              bullets([
                'Google Business Profile: real-time notifications for new reviews',
                'Yelp / industry directories: daily scan for new reviews',
                'Social media mentions: brand name monitoring on key platforms',
                'Competitor review tracking: monthly benchmark template',
                'Response time target: < 24 hours for all reviews, < 4 hours for negative',
                'Alert routing: negative → owner/manager immediately, positive → marketing for amplification',
              ]),
              '',
              'Dashboard metrics: review count, average rating, response rate, response time, sentiment trend.',
              '',
              'Note: automated monitoring requires API access — CONFIGURATION REQUIRED. Manual monitoring workflow provided as fallback.',
              'Checklist: ☐ GBP notifications enabled ☐ alert routing configured ☐ response time SLA set ☐ dashboard template deployed',
            ].join('\n'),
          },
          {
            heading: 'Monthly targets & self-tracking',
            body: [
              'Review growth framework:',
              '',
              bullets([
                'Month 1: baseline current review count, rating, and response rate',
                'Monthly target: 4-8 new Google reviews (realistic for most SMBs)',
                'Rating target: maintain or improve average (4.5+ stars)',
                'Response rate target: 100% of reviews responded to',
                'Competitor gap: close rating/count gap by 10% per quarter',
              ]),
              '',
              'Monthly report template covers:',
              numbered([
                'New reviews this month (count + average rating)',
                'Response rate and average response time',
                'Sentiment trend (positive / neutral / negative split)',
                'Competitor comparison update',
                'Top quotes for marketing amplification',
                'Action items for next month',
              ]),
              '',
              `Tracking template customized for ${input.clientName} in ${industry}.`,
              'Milestone: fill in the first monthly report 30 days after the review funnel goes live.',
            ].join('\n'),
          },
        ],
      },
      { clientName: input.clientName },
      input.generationHints,
    );
  }

  /** One paid month of the content pack: articles, posts and calendar as a PDF/Markdown pack. */
  buildContentPackDoc(input: {
    clientName: string;
    industryCategory?: string | null;
    pack: ContentPackWritten;
    generationHints?: FulfillmentGenerationHints;
  }): StructuredDeliverableDoc {
    const { pack } = input;
    const industry = contentIndustryLabel(input.industryCategory);
    const profile = contentProfileFor(input.industryCategory);
    const first = pack.weekStarts[0];
    const lastWeek = pack.weekStarts[pack.weekStarts.length - 1];
    const last = new Date(Date.parse(`${lastWeek}T00:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10);
    const postLine = (p: ContentPost, i: number) =>
      `${i + 1}. Week ${p.week}, ${readableDate(p.date)} (${p.channel})\n${p.text}`;
    return this.finishDoc(
      {
        title: `Monthly content pack: month ${pack.monthNumber}`,
        subtitle: `${input.clientName} (${industry}): posting weeks ${readableDate(first)} to ${readableDate(last)}`,
        sections: [
          {
            heading: 'This month’s content pack',
            body: [
              `Content for ${input.clientName}, written for ${profile.audience} in ${industry}. This is month ${pack.monthNumber} of your content pack${
                pack.freshTopics ? '; topics from earlier months are not repeated.' : '.'
              }`,
              '',
              'Inside this pack:',
              bullets([
                `${pack.articles.length} blog articles of ${CONTENT_PACK_MIN_ARTICLE_WORDS}+ words, each with a title, meta description and URL slug (also as separate Markdown files)`,
                `${pack.social.length} social media posts: a LinkedIn / Facebook and an Instagram version for each article`,
                `${pack.gbp.length} Google Business Profile posts, one per week`,
                'A 4-week posting calendar with suggested dates, and every post in a CSV file you can import into a scheduling tool',
              ]),
              '',
              'How to use it:',
              numbered([
                'Read each article and adjust anything that does not match how you work',
                'Publish one article per week on your website, using the suggested title, slug and meta description',
                'Post the social and Google Business Profile updates on the suggested dates, linking to the article once it is live',
                'Reply to the ticket in your portal if you have a question about this month’s pack',
              ]),
            ].join('\n'),
          },
          {
            heading: 'Posting calendar',
            body: [
              `Suggested dates for weeks 1 to 4. Move them to suit your schedule; the order matters more than the exact day.`,
              '',
              ...pack.calendar.map(
                (e) => `Week ${e.week}, ${readableDate(e.date)}: ${e.channel}: ${e.item}`,
              ),
            ].join('\n'),
          },
          ...pack.articles.map((a, i) => ({
            heading: `Article ${i + 1}: ${a.title}`,
            body: [
              `Meta description: ${a.metaDescription}`,
              `URL slug: ${a.slug}`,
              `Length: ${a.wordCount} words. Suggested publishing date: ${readableDate(
                pack.calendar.find((e) => e.channel === 'Blog' && e.item === a.title)?.date ?? pack.weekStarts[i] ?? first,
              )}`,
              '',
              articlePlainText(a.body),
            ].join('\n'),
          })),
          {
            heading: 'Social media posts',
            body: [
              'Post these after the matching article is live, and add the article link where it says so. Instagram does not make links in captions clickable, so put the link in your bio for that week.',
              '',
              pack.social.map(postLine).join('\n\n'),
            ].join('\n'),
          },
          {
            heading: 'Google Business Profile posts',
            body: [
              'Add these as updates on your Google Business Profile, with a photo and the "Learn more" button pointing to the article.',
              '',
              pack.gbp.map(postLine).join('\n\n'),
            ].join('\n'),
          },
          {
            heading: 'Before you publish: checklist',
            body: [
              `You stay the editor. These drafts are ${
                pack.writing.aiArticles > 0 ? 'written with AI assistance and ' : ''
              }tailored to your industry, but only you know your exact services, prices and policies.`,
              '',
              numbered([
                'Check every statement against how you actually work, and remove anything that does not apply',
                'Add the details only you know where they help: your area, prices, opening hours, team',
                profile.regulated
                  ? 'Have a qualified person check anything that could read as professional advice before it goes live'
                  : 'Make sure nothing reads as a promise you cannot keep',
                'Add your own photos to the articles and to each Google Business Profile post',
                'Link each social and Google post to its article once the article is published',
              ]),
            ].join('\n'),
          },
          {
            heading: 'What this pack does not include',
            body: bullets([
              'Publishing: we do not post to your website, social accounts or Google Business Profile',
              'Images, video or graphic design',
              'Languages other than English',
              'Guaranteed search rankings, traffic or enquiries',
              'Automatic charging: each month is paid separately, and next month’s pack is delivered once that month is paid',
            ]),
          },
        ],
      },
      { clientName: input.clientName },
      input.generationHints,
    );
  }

  /** Local Growth month pack: measured Google data plus ready-to-publish content, bound to the order. */
  generateLocalGrowthMonthPack(
    input: LocalGrowthReportInput & { generationHints?: FulfillmentGenerationHints },
  ): LocalGrowthReport {
    const report = buildLocalGrowthReport({
      ...input,
      orderRef: input.orderRef ?? input.generationHints?.orderIdentity?.shortRef ?? null,
    });
    return {
      ...report,
      doc: this.finishDoc(report.doc, { clientName: input.clientName }, input.generationHints),
    };
  }
}

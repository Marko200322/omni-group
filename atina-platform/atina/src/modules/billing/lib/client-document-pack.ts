import type { VerticalDeliveryPack } from '../../autonomy-loop/lib/vertical-delivery-resolver';
import { resolveIndustryDocumentSubstance, type IndustryDocumentSubstance } from './industry-document-substance';

/**
 * The vertical delivery profiles also drive Omni's own prospecting (market research lenses,
 * outreach hooks, factory quality gates, internal module slugs). Client documents read the
 * same profile, so they must only see the client-facing parts of it.
 */

const MODULE_LABELS: Record<string, string | null> = {
  crm: 'CRM',
  automation: 'Automations',
  tasks: 'Tasks',
  notifications: 'Notifications',
  billing: 'Billing',
  outreach: 'Outreach sequences',
  analytics: 'Analytics',
  'client-hunter': 'Lead sourcing',
  titanis: 'Lead sourcing',
  scraper: 'Market research',
  'proxy-rotation': null,
  craftor: 'Proposal and content drafting',
  validator: 'Quality checks',
  'template-engine': 'Document templates',
  'deal-offer': 'Offers and proposals',
  'ai-rag': 'AI knowledge base',
  'ai-memory': 'Client notes',
  omnitube: 'Video content',
  'support-avatar': 'AI support assistant',
  'lead-scoring': 'Lead scoring',
  'follow-up-automation': 'Follow-up automation',
  'follow-up': 'Follow-ups',
  'workflow-chain': 'Workflow automation',
  compliance: 'Compliance records',
  contracts: 'Contracts',
  'video-meetings': 'Video meetings',
};

const ACTION_LABELS: Record<string, string | null> = {
  'create-contact': 'add or update the contact',
  create: 'create the record',
  run: 'run the automation',
  send: 'send the message',
  invoice: 'issue the invoice',
  discover: 'find matching prospects',
  hunt: 'source new leads',
  'lead-hunt': 'source new leads',
  score: 'score and prioritise',
  track: 'track the result',
  render: 'generate the document',
  sequence: 'run the follow-up sequence',
  draft: 'draft the offer',
  record: 'record consent and checks',
  remember: 'save notes on the account',
  validate: 'check against the brief',
  schedule: 'schedule the next touchpoint',
  proposal: 'draft the proposal',
  outreach: 'draft the outreach message',
  rotate: null,
};

const STEP_RENAMES: Array<[RegExp, string | null]> = [
  [/^titanis hunt$/i, 'Lead sourcing'],
  [/^proxy warm-?up$/i, null],
  [/^scrape competitors$/i, 'Competitor research'],
  [/^market discover$/i, 'Market research'],
  [/^discover$/i, 'Find prospects'],
  [/^notify$/i, 'Notify the client'],
  [/^validator pass$/i, 'Quality check'],
];

/** Factory gates for Omni's own pipeline, phrased as acceptance steps the client can run. */
const CLIENT_ACCEPTANCE_GATES = [
  'Discovery answers and evidence links filed in the kickoff ticket',
  'Every document in this pack reviewed by the owner',
  'CRM pipeline stages and lead sources defined',
  'Outbound messages reviewed before the first send',
  'Owner sign-off before go-live',
];

const INTERNAL_GATE_RE =
  /research_data|\bTAM\b|artifacts generated|dynamic pricing|verticalSlug|domain warmup|smoke test|client delivery|audit pdf|states exclusions/i;

const INTERNAL_FOCUS_RE = /\bmarket\b|\bSMB\b|outsourcing|\badoption\b|resale|\bTAM\b|lead generation/i;

const INTERNAL_HOOK_RE =
  /platform resale|turnkey|\bPDF\b|technical audit|client portal|\bOmni\b|not (?:hipaa|medical|legal|financial)|certification|\bSOP docs\b/i;

export function clientModuleLabel(slug: string): string | null {
  const key = slug.trim().toLowerCase();
  if (key in MODULE_LABELS) return MODULE_LABELS[key];
  return key.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function clientActionLabel(action: string): string | null {
  const key = action.trim().toLowerCase();
  if (key in ACTION_LABELS) return ACTION_LABELS[key];
  return key.replace(/[-_]+/g, ' ');
}

const STEP_WORDS: Array<[RegExp, string]> = [
  [/\bCraftor\b/gi, 'Draft'],
  [/\bTitanis\b/gi, 'Lead'],
  [/\bValidator\b/gi, 'Quality'],
  [/\bOmnitube\b/gi, 'Video'],
];

function clientStepName(step: string): string | null {
  const trimmed = step.trim();
  for (const [re, label] of STEP_RENAMES) {
    if (re.test(trimmed)) return label;
  }
  if (/\bproxy\b/i.test(trimmed)) return null;
  return STEP_WORDS.reduce((acc, [re, word]) => acc.replace(re, word), trimmed);
}

function unique(items: string[]): string[] {
  return Array.from(new Set(items.filter(Boolean)));
}

export function clientValueProp(valueProp: string, label: string): string {
  if (/platform resale|end-to-end delivery for|turnkey delivery/i.test(valueProp)) {
    return `${label}: CRM, automations, lead follow-up and client support organised in one place.`;
  }
  return valueProp;
}

export function toClientDocumentPack(
  pack: VerticalDeliveryPack,
  substance: IndustryDocumentSubstance,
): VerticalDeliveryPack {
  const label = substance.labelEn || pack.displayName;
  const workflowSteps = pack.workflowSteps.flatMap((s) => {
    const step = clientStepName(s.step);
    const moduleLabel = clientModuleLabel(s.moduleSlug);
    const action = clientActionLabel(s.action);
    if (!step || !moduleLabel || !action) return [];
    return [{ ...s, step, moduleSlug: moduleLabel, action }];
  });
  const coreModules = unique(
    pack.coreModules.map((m) => clientModuleLabel(m)).filter((m): m is string => Boolean(m)),
  );
  const extraGates = pack.qualityGates.filter((g) => !INTERNAL_GATE_RE.test(g));
  const extraNotStandard = extraGates.filter(
    (g) => !/^CRM pipeline and lead source defined$/i.test(g.trim()),
  );
  const focus = pack.researchFocus.filter((f) => !INTERNAL_FOCUS_RE.test(f));
  const researchFocus = unique([...focus, ...substance.auditLenses]).slice(0, Math.max(3, focus.length));
  const outreachHooks = pack.outreachHooks.filter((h) => !INTERNAL_HOOK_RE.test(h));
  return {
    ...pack,
    displayName: pack.displayName,
    valueProp: clientValueProp(pack.valueProp, label),
    coreModules,
    workflowSteps,
    qualityGates: unique([...CLIENT_ACCEPTANCE_GATES, ...extraNotStandard]),
    researchFocus,
    outreachHooks,
  };
}

export function clientPackFor(pack: VerticalDeliveryPack): VerticalDeliveryPack {
  return toClientDocumentPack(pack, resolveIndustryDocumentSubstance(pack.category || pack.verticalSlug));
}

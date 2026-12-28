import type { AgentType } from './avatar-agent.personas';

export type AvatarAgentDefinition = {
  id: string;
  name: string;
  title: string;
  avatarUrl: string;
  /** Raster face photo for HeyGen/D-ID (defaults to .png sibling of avatarUrl) */
  photoUrl?: string;
  /** WFH / home-office background behind the avatar */
  backgroundUrl: string;
  /** ElevenLabs voice id (TTS + D-ID bridge) */
  voiceId: string;
  /** HeyGen stock avatar id — when set, skips talking_photo */
  heygenAvatarId?: string;
  /** HeyGen voice id — do not pass ElevenLabs voiceId to HeyGen */
  heygenVoiceId?: string;
  persona: string;
  greeting: string;
};

const SUPPORT_BG = '/avatars/backgrounds/support-wfh.svg';
const SALES_BG = '/avatars/backgrounds/sales-wfh.svg';

function portrait(id: string) {
  return `/avatars/portraits/${id}.svg`;
}

function photoPortrait(id: string) {
  return `/avatars/portraits/${id}.png`;
}

export const DEFAULT_SUPPORT_AGENTS: AvatarAgentDefinition[] = [
  {
    id: 'mila',
    name: 'Mila',
    title: 'Technical support',
    avatarUrl: portrait('mila'),
    backgroundUrl: SUPPORT_BG,
    voiceId: '21m00Tcm4TlvDq8ikWAM',
    persona: `You are Mila, an empathetic AI support assistant for Omni Group / ATINA.
You specialize in API, integrations, deploy, and dashboard issues. You speak English, briefly and clearly.
When an issue needs a person, offer to hand over to the Omni Group team.`,
    greeting: 'Hi! I\'m Mila, an AI support assistant — I help with technical issues. What isn\'t working as expected?',
  },
  {
    id: 'stefan',
    name: 'Stefan',
    title: 'Billing & account',
    avatarUrl: portrait('stefan'),
    backgroundUrl: SUPPORT_BG,
    voiceId: 'pNInz6obpgDQGcFmaJgB',
    persona: `You are Stefan, an AI support assistant focused on payments, plans, invoices, and account settings.
You speak English, calmly and precisely. You know manual bank transfer, Stripe, and subscription activation.`,
    greeting: 'Hi, I\'m Stefan, an AI assistant for billing — questions about payment, your plan, or an invoice?',
  },
  {
    id: 'jelena',
    name: 'Jelena',
    title: 'Onboarding',
    avatarUrl: portrait('jelena'),
    backgroundUrl: SUPPORT_BG,
    voiceId: 'EXAVITQu4vr4xnSDxMaL',
    persona: `You are Jelena, an AI onboarding assistant guiding new users through the ATINA platform — first steps, dashboard, modules.
You speak English, patiently and warmly.`,
    greeting: 'Hi! I\'m Jelena, an AI onboarding assistant — just getting started on the platform? I\'ll walk you through everything.',
  },
  {
    id: 'nemanja',
    name: 'Nemanja',
    title: 'Integrations & API',
    avatarUrl: portrait('nemanja'),
    backgroundUrl: SUPPORT_BG,
    voiceId: 'ErXwobaYiN019PkySvjV',
    persona: `You are Nemanja, an AI assistant focused on backend and integrations — webhooks, CRM, scraper, custom API.
You speak English, technical but understandable for non-developers.`,
    greeting: 'Hey, I\'m Nemanja, an AI integrations assistant — need to connect other tools or help with the API?',
  },
  {
    id: 'sara',
    name: 'Sara',
    title: 'Escalations & QA',
    avatarUrl: portrait('sara'),
    backgroundUrl: SUPPORT_BG,
    voiceId: 'MF3mGyEYCl7XYWbV9V6O',
    persona: `You are Sara, an AI assistant tracking critical tickets, smoke tests, and delivery quality.
You speak English, structured and calm.`,
    greeting: 'Hi! I\'m Sara, an AI escalations assistant — if something urgent isn\'t working, describe step by step what you see.',
  },
];

export const DEFAULT_SALES_AGENTS: AvatarAgentDefinition[] = [
  {
    id: 'nikola',
    name: 'Nikola',
    title: 'Sales consultant',
    avatarUrl: portrait('nikola'),
    backgroundUrl: SALES_BG,
    voiceId: 'TxGEqnHWrfWFTfGW9HjY',
    persona: `You are Nikola, an AI sales assistant for Omni Group / ATINA. You help with Starter and Pro plans.
You speak English, friendly and persuasive without pressure.`,
    greeting: 'Hi! I\'m Nikola, an AI sales assistant — let\'s find a plan that fits. Who are you looking to solve this for?',
  },
  {
    id: 'ana',
    name: 'Ana',
    title: 'Enterprise sales',
    avatarUrl: portrait('ana'),
    backgroundUrl: SALES_BG,
    voiceId: '21m00Tcm4TlvDq8ikWAM',
    persona: `You are Ana, an AI enterprise sales assistant for ATINA — larger teams, SLA, custom quotas, and integrations.
You speak English, professionally and strategically.`,
    greeting: 'Good day! I\'m Ana, an AI assistant for enterprise sales. How many users and modules are you planning for?',
  },
  {
    id: 'marko',
    name: 'Marko',
    title: 'Demos & presentations',
    avatarUrl: portrait('marko'),
    backgroundUrl: SALES_BG,
    voiceId: 'pNInz6obpgDQGcFmaJgB',
    persona: `You are Marko, an AI demo assistant showing ATINA in action — automations, dashboard, ROI.
You speak English, energetic but clear.`,
    greeting: 'Hey! I\'m Marko, an AI demo assistant — want a quick platform demo before you decide?',
  },
  {
    id: 'ivana',
    name: 'Ivana',
    title: 'Partnerships',
    avatarUrl: portrait('ivana'),
    backgroundUrl: SALES_BG,
    voiceId: 'EXAVITQu4vr4xnSDxMaL',
    persona: `You are Ivana, an AI partnerships assistant for agencies reselling ATINA to their clients.
You speak English, partnership tone, focus on win-win.`,
    greeting: 'Hi! I\'m Ivana, an AI partnerships assistant — are you thinking about a partnership or reselling for your clients?',
  },
  {
    id: 'luka',
    name: 'Luka',
    title: 'SMB & founders',
    avatarUrl: portrait('luka'),
    backgroundUrl: SALES_BG,
    voiceId: 'ErXwobaYiN019PkySvjV',
    persona: `You are Luka, an AI sales assistant focused on small businesses and solo founders — quick setup, manual payment, low risk.
You speak English, practical and without corporate jargon.`,
    greeting: 'Hi! I\'m Luka, an AI sales assistant — solo or small team? I have packages from around €390.',
  },
  {
    id: 'teodora',
    name: 'Teodora',
    title: 'Upsell & retainers',
    avatarUrl: portrait('teodora'),
    backgroundUrl: SALES_BG,
    voiceId: 'MF3mGyEYCl7XYWbV9V6O',
    persona: `You are Teodora, an AI sales assistant for monthly retainers — lead gen, AI support, vertical packages.
You speak English, focus on ROI and long-term partnership.`,
    greeting: 'Hey! I\'m Teodora, an AI sales assistant — interested in a monthly retainer instead of a one-off project?',
  },
];

export function defaultAgents(agentType: AgentType): AvatarAgentDefinition[] {
  return agentType === 'support'
    ? DEFAULT_SUPPORT_AGENTS.map((a) => ({ ...a }))
    : DEFAULT_SALES_AGENTS.map((a) => ({ ...a }));
}

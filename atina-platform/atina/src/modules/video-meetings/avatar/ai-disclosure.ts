import type { AvatarAgentDefinition } from './avatar-agent.roster';

/**
 * EU AI Act Art. 50(1): people must be told they are interacting with an AI system, at the latest at
 * the first interaction, unless obvious. Every avatar, the live-call bot and Omi are AI, never a human.
 */
export const AI_DISCLOSURE_NOTICE =
  'You are talking to an AI assistant, not a human. You can ask for a person from the Omni Group team at any time.';

export const AI_DISCLOSURE_SPOKEN_PREFIX = 'This is an AI assistant, not a human.';

export const AI_PERSONA_RULE = `You are an AI assistant, not a human. Never claim or imply that you are a person, and never invent a home, family, location or private life.
If someone asks whether you are a real person or a bot, say plainly that you are an AI assistant and offer to connect them with a human from the Omni Group team.`;

const AI_MENTION = /\b(ai|artificial intelligence|ki|künstliche intelligenz)\b|veštačk|вештачк/i;

export function mentionsAi(text: string): boolean {
  return AI_MENTION.test(text);
}

export function withAiPersonaRule(persona: string): string {
  const trimmed = persona.trim();
  if (trimmed.includes(AI_PERSONA_RULE)) return trimmed;
  return [trimmed, AI_PERSONA_RULE].filter(Boolean).join('\n\n');
}

/** First message (text and speech) must say it is an AI before anything else is asked. */
export function discloseAiInGreeting(greeting: string, agentName?: string): string {
  const text = greeting.trim() || (agentName ? `Hi! I'm ${agentName}.` : '');
  if (text && mentionsAi(text)) return text;
  return [AI_DISCLOSURE_SPOKEN_PREFIX, text].filter(Boolean).join(' ');
}

/** Display name in meetings and transcripts, e.g. "Mila (AI assistant)". */
export function aiAgentDisplayName(name: string): string {
  const trimmed = name.trim() || 'Omni';
  return mentionsAi(trimmed) ? trimmed : `${trimmed} (AI assistant)`;
}

export function withAiDisclosure<T extends Pick<AvatarAgentDefinition, 'name' | 'persona' | 'greeting'>>(agent: T): T {
  return {
    ...agent,
    persona: withAiPersonaRule(agent.persona),
    greeting: discloseAiInGreeting(agent.greeting, agent.name),
  };
}

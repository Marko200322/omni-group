const completeOmiLlmTurnMock = jest.fn();
jest.mock('../../modules/omi/omi-llm-router', () => ({
  ...jest.requireActual('../../modules/omi/omi-llm-router'),
  completeOmiLlmTurn: (...a: unknown[]) => completeOmiLlmTurnMock(...a),
}));

import {
  AI_DISCLOSURE_SPOKEN_PREFIX,
  AI_PERSONA_RULE,
  aiAgentDisplayName,
  discloseAiInGreeting,
  mentionsAi,
  withAiDisclosure,
} from '../../modules/video-meetings/avatar/ai-disclosure';
import { DEFAULT_SALES_AGENTS, DEFAULT_SUPPORT_AGENTS } from '../../modules/video-meetings/avatar/avatar-agent.roster';
import {
  DEFAULT_PUBLIC_GREETING,
  DEFAULT_SALES_GREETING,
  DEFAULT_SALES_PERSONA,
  DEFAULT_SUPPORT_GREETING,
  DEFAULT_SUPPORT_PERSONA,
} from '../../modules/video-meetings/avatar/avatar-agent.personas';
import { runConversationTurn } from '../../modules/video-meetings/providers/avatar-ai-aggregator.provider';
import { generateAgentReply } from '../../modules/video-meetings/providers/avatar-ai-chat.provider';
import { formatOmiGreeting } from '../../modules/omi/omi-visitor-reply';

const HUMAN_CLAIMS = /real person|not a bot|home office|like a helpful colleague/i;

describe('EU AI Act Art. 50 — AI disclosure', () => {
  beforeEach(() => completeOmiLlmTurnMock.mockReset());

  it.each([...DEFAULT_SUPPORT_AGENTS, ...DEFAULT_SALES_AGENTS].map((a) => [a.name, a] as const))(
    '%s greets as an AI and never claims to be human',
    (_name, agent) => {
      expect(mentionsAi(agent.greeting)).toBe(true);
      expect(agent.persona).toMatch(/\bAI\b/);
      expect(agent.persona).not.toMatch(HUMAN_CLAIMS);
    },
  );

  it('default greetings and personas disclose AI', () => {
    for (const greeting of [DEFAULT_PUBLIC_GREETING, DEFAULT_SUPPORT_GREETING, DEFAULT_SALES_GREETING]) {
      expect(mentionsAi(greeting)).toBe(true);
    }
    for (const persona of [DEFAULT_SUPPORT_PERSONA, DEFAULT_SALES_PERSONA]) {
      expect(persona).not.toMatch(HUMAN_CLAIMS);
    }
  });

  it('Omi greets as an AI in English, Serbian and German', () => {
    expect(formatOmiGreeting('en')).toContain("Omni Group's AI assistant");
    expect(formatOmiGreeting('sr')).toContain('AI asistent');
    expect(formatOmiGreeting('de')).toContain('KI-Assistent');
    expect(formatOmiGreeting('sr', true)).toMatch(/АИ асистент/);
  });

  it('prefixes a disclosure to greetings from the DB or the aggregator that lack one', () => {
    expect(discloseAiInGreeting("Hi! I'm Mila — what isn't working?")).toBe(
      `${AI_DISCLOSURE_SPOKEN_PREFIX} Hi! I'm Mila — what isn't working?`,
    );
    expect(discloseAiInGreeting('', 'Stefan')).toBe(`${AI_DISCLOSURE_SPOKEN_PREFIX} Hi! I'm Stefan.`);
    expect(discloseAiInGreeting("Hi, I'm Ana, an AI assistant.")).toBe("Hi, I'm Ana, an AI assistant.");
    expect(mentionsAi('Main idea')).toBe(false);
  });

  it('adds the AI persona rule once and labels meeting bots', () => {
    const agent = withAiDisclosure({ name: 'Mila', persona: 'You help.', greeting: 'Hello there.' });
    expect(agent.persona).toContain(AI_PERSONA_RULE);
    expect(withAiDisclosure(agent).persona.split(AI_PERSONA_RULE)).toHaveLength(2);
    expect(agent.greeting.startsWith(AI_DISCLOSURE_SPOKEN_PREFIX)).toBe(true);
    expect(aiAgentDisplayName('Mila')).toBe('Mila (AI assistant)');
    expect(aiAgentDisplayName('Omi AI')).toBe('Omi AI');
  });

  it('first spoken turn discloses AI even for a custom roster greeting', async () => {
    const turn = await runConversationTurn({
      agentType: 'support',
      agentId: 'custom',
      sessionId: 'sess-1',
      mode: 'greeting',
      agent: {
        id: 'custom',
        name: 'Petra',
        title: 'Support',
        avatarUrl: '',
        backgroundUrl: '',
        voiceId: '',
        persona: 'You are Petra.',
        greeting: "Hi, I'm Petra from the team!",
      },
      history: [],
      allowAi: false,
    });
    expect(turn.text).toBe(`${AI_DISCLOSURE_SPOKEN_PREFIX} Hi, I'm Petra from the team!`);
  });

  it('every LLM reply prompt tells the model it is an AI and must say so', async () => {
    completeOmiLlmTurnMock.mockResolvedValue({ content: 'Sure — let me check that.', tier: 'primary' });
    await generateAgentReply({
      agentType: 'support',
      systemPersona: 'You are Mila.',
      history: [],
      userMessage: 'Are you a real person?',
    });
    const call = completeOmiLlmTurnMock.mock.calls[0]?.[0] as { systemPersona: string };
    expect(call.systemPersona).toContain(AI_PERSONA_RULE);
  });
});

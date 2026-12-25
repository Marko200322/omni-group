import { config } from '../../config';
import { AiClient, getAiClient, type AiChatMessage } from '../../integrations';
import { guardOmiAssistantReply } from './omi-extras';
import { scrubOmiLlmSecrets } from './omi-llm-router';

export type OmiRecommendCroStage = 'discover' | 'diagnose' | 'recommend' | 'unavailable' | 'page';

export type OmiRecommendCroView = {
  consultStage: OmiRecommendCroStage;
  hasVerifiedCatalog: boolean;
  noSuitable: boolean;
};

const CONSULT_STAGE_RE = /Consult stage: (discover|diagnose|recommend|unavailable|page)/i;

export function parseOmiRecommendCroView(verifiedContext?: string): OmiRecommendCroView | null {
  if (!verifiedContext?.trim()) return null;
  const stageMatch = CONSULT_STAGE_RE.exec(verifiedContext);
  if (!stageMatch) return null;
  return {
    consultStage: stageMatch[1].toLowerCase() as OmiRecommendCroStage,
    hasVerifiedCatalog: /VERIFIED Omni catalog/i.test(verifiedContext),
    noSuitable: /No verified Omni package/i.test(verifiedContext),
  };
}

export function shouldRunOmiRecommendCro(verifiedContext?: string): boolean {
  const view = parseOmiRecommendCroView(verifiedContext);
  if (!view?.hasVerifiedCatalog) return false;
  if (view.noSuitable || view.consultStage === 'unavailable') return false;
  return view.consultStage === 'recommend';
}

function fallbackModel(): string {
  return (config.aggregators.aiModel || 'openrouter/auto').trim() || 'openrouter/auto';
}

/** Claude Sonnet (writer) — empty env → OMI_PRIMARY_MODEL → AI_MODEL. */
export function resolveOmiRecommendWriterModel(): string {
  const mapped = config.aggregators.omiRecommendWriterModel?.trim();
  if (mapped) return mapped;
  const primary = config.aggregators.omiPrimaryModel?.trim();
  if (primary) return primary;
  return fallbackModel();
}

/** Claude Fable (corrector) — empty env → OMI_SIMPLE_MODEL → documented OpenRouter-style default. */
export function resolveOmiRecommendCorrectorModel(): string {
  const mapped = config.aggregators.omiRecommendCorrectorModel?.trim();
  if (mapped) return mapped;
  const simple = config.aggregators.omiSimpleModel?.trim();
  if (simple) return simple;
  return 'anthropic/claude-fable-5-2';
}

export type OmiRecommendModelConnectivity = {
  apiConfigured: boolean;
  writerModelId: string;
  correctorModelId: string;
  /** True when an API key is set (writer can run). */
  writerReachable: boolean;
  /** True when an API key is set (corrector can run). */
  correctorReachable: boolean;
};

export function describeOmiRecommendModelConnectivity(): OmiRecommendModelConnectivity {
  const omiKey = config.aggregators.omiApiKey?.trim();
  const client = omiKey
    ? new AiClient({ url: config.aggregators.omiApiUrl?.trim() || 'https://api.deepseek.com/v1', key: omiKey })
    : getAiClient();
  const apiConfigured = client.isConfigured();
  return {
    apiConfigured,
    writerModelId: resolveOmiRecommendWriterModel(),
    correctorModelId: resolveOmiRecommendCorrectorModel(),
    writerReachable: apiConfigured,
    correctorReachable: apiConfigured,
  };
}

function omiAiClient(): AiClient | null {
  const omiKey = config.aggregators.omiApiKey?.trim();
  const omiUrl = config.aggregators.omiApiUrl?.trim() || 'https://api.deepseek.com/v1';
  const ai = omiKey ? new AiClient({ url: omiUrl, key: omiKey }) : getAiClient();
  return ai.isConfigured() ? ai : null;
}

const WRITER_PERSONA = `You are Omi, Omni Group's sales assistant on the public website.
Write ONE visitor-facing recommendation message (plain text, no JSON).
Rules:
- Use ONLY packages, prices, problems, and exclusions from the VERIFIED backend block.
- Name the primary package by its catalog name and id in parentheses.
- State the buyer-specific problem you are solving (from Identified problems or their words).
- State price source: checkout list price or intro checkout price exactly as given — never invent discounts.
- State what is NOT included using the "Not included" lines when present.
- Do not invent legal advice, certifications, partnerships, case studies, or guaranteed results.
- Do not mention SKUs or euro amounts that are not in the verified block.
- Keep under 180 words. End with /products or /contact as next step.`;

const CORRECTOR_PERSONA = `You are a fact-check editor for Omni's public chat.
You receive a draft recommendation and the VERIFIED catalog block.
Output ONLY the corrected visitor message (plain text).
Remove or fix any package id, price, promise, or capability not supported by the VERIFIED block.
If the draft invents SKUs or prices, replace with the deterministic baseline text provided.
Never add new packages or prices. Keep the visitor's language. Under 180 words.`;

async function oneShot(
  ai: AiClient,
  model: string,
  messages: AiChatMessage[],
  maxTokens: number,
  temperature: number,
): Promise<string | null> {
  try {
    const result = await ai.chatCompletions({ model, messages, maxTokens, temperature });
    const raw = result?.content?.trim();
    return raw ? scrubOmiLlmSecrets(raw) : null;
  } catch {
    return null;
  }
}

export type OmiRecommendCroInput = {
  userMessage: string;
  verifiedContext: string;
  /** Deterministic catalog-grounded reply — always used if AI fails or corrector rejects. */
  deterministicBaseline: string;
  langInstruction?: string;
  maxTokens?: number;
};

export type OmiRecommendCroResult = {
  content: string;
  writerModel: string;
  correctorModel: string;
};

/**
 * CRO recommend path: Sonnet-class writer personalizes; Fable-class corrector enforces catalog truth.
 */
export async function runOmiRecommendationCro(input: OmiRecommendCroInput): Promise<OmiRecommendCroResult | null> {
  const ai = omiAiClient();
  if (!ai) return null;

  const baseline = input.deterministicBaseline.trim();
  if (!baseline) return null;

  const writerModel = resolveOmiRecommendWriterModel();
  const correctorModel = resolveOmiRecommendCorrectorModel();
  const catalogExcerpt = input.verifiedContext.slice(0, 2800);

  const writerMessages: AiChatMessage[] = [
    {
      role: 'system',
      content: [WRITER_PERSONA, input.langInstruction].filter(Boolean).join('\n\n'),
    },
    {
      role: 'user',
      content: [
        `Visitor message:\n${input.userMessage.trim()}`,
        `VERIFIED backend:\n${catalogExcerpt}`,
        `Deterministic baseline (must stay factually consistent with VERIFIED):\n${baseline}`,
        'Write the personalized recommendation for THIS visitor.',
      ].join('\n\n'),
    },
  ];

  const draft = await oneShot(ai, writerModel, writerMessages, input.maxTokens ?? 420, 0.5);
  if (!draft) return null;

  const correctorMessages: AiChatMessage[] = [
    { role: 'system', content: CORRECTOR_PERSONA },
    {
      role: 'user',
      content: [
        `VERIFIED backend:\n${catalogExcerpt}`,
        `Deterministic baseline:\n${baseline}`,
        `Draft to correct:\n${draft}`,
      ].join('\n\n'),
    },
  ];

  const corrected =
    (await oneShot(ai, correctorModel, correctorMessages, input.maxTokens ?? 420, 0.25)) ?? draft;

  const guarded = guardOmiAssistantReply(corrected, input.verifiedContext);
  const normalized = guarded.trim();
  if (!normalized || normalized === baseline) {
    return { content: baseline, writerModel, correctorModel };
  }
  return { content: normalized, writerModel, correctorModel };
}
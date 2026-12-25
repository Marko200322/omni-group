import { config } from '../../config';
import {
  describeOmiRecommendModelConnectivity,
  parseOmiRecommendCroView,
  resolveOmiRecommendCorrectorModel,
  resolveOmiRecommendWriterModel,
  runOmiRecommendationCro,
  shouldRunOmiRecommendCro,
} from '../../modules/omi/omi-recommendation-cro';
import { buildOmiConsultPacket } from '../../modules/omi/omi-page-context';
import { recommendOmiProducts } from '../../modules/omi/omi-recommend';
import { generateAgentReply } from '../../modules/video-meetings/providers/avatar-ai-chat.provider';

const chatCompletions = jest.fn();

jest.mock('../../integrations', () => ({
  getAiClient: () => ({
    isConfigured: () => true,
    chatCompletions: (...args: unknown[]) => chatCompletions(...args),
  }),
}));

describe('OMI CRO recommendation pipeline', () => {
  const prevWriter = config.aggregators.omiRecommendWriterModel;
  const prevCorrector = config.aggregators.omiRecommendCorrectorModel;
  const prevPrimary = config.aggregators.omiPrimaryModel;

  beforeEach(() => {
    chatCompletions.mockReset();
    config.aggregators.omiRecommendWriterModel = 'anthropic/claude-sonnet-test';
    config.aggregators.omiRecommendCorrectorModel = 'anthropic/claude-fable-test';
    config.aggregators.omiPrimaryModel = '';
  });

  afterEach(() => {
    config.aggregators.omiRecommendWriterModel = prevWriter;
    config.aggregators.omiRecommendCorrectorModel = prevCorrector;
    config.aggregators.omiPrimaryModel = prevPrimary;
  });

  it('detects recommend stage from verified context', () => {
    const packet = buildOmiConsultPacket(
      'Which package should I buy?',
      {},
      [
        'We copy customer data manually between Excel and email every week.',
        'Yes, that is the main problem.',
        'Roughly 40 hours a month, €35 per hour loaded cost.',
      ],
      4,
    );
    expect(parseOmiRecommendCroView(packet.context)?.consultStage).toBe('recommend');
    expect(shouldRunOmiRecommendCro(packet.context)).toBe(true);
  });

  it('does not run CRO on discover stage', () => {
    const packet = buildOmiConsultPacket('I need a new website.', {}, [], 0);
    expect(shouldRunOmiRecommendCro(packet.context)).toBe(false);
  });

  it('writer and corrector resolve to configured Sonnet and Fable ids', () => {
    expect(resolveOmiRecommendWriterModel()).toBe('anthropic/claude-sonnet-test');
    expect(resolveOmiRecommendCorrectorModel()).toBe('anthropic/claude-fable-test');
  });

  it('connectivity reports API configured without exposing secrets', () => {
    const c = describeOmiRecommendModelConnectivity();
    expect(c.apiConfigured).toBe(true);
    expect(c.writerReachable).toBe(true);
    expect(c.correctorReachable).toBe(true);
    expect(c.writerModelId).toContain('sonnet');
    expect(c.correctorModelId).toContain('fable');
  });

  it('runOmiRecommendationCro uses writer then corrector models', async () => {
    chatCompletions
      .mockResolvedValueOnce({ content: 'Draft: Landing + copy (landing) at €990 for missed inquiries.' })
      .mockResolvedValueOnce({
        content:
          'For missed inquiries and manual follow-up, start with Landing + copy (landing) at €990 one-time from /products — not a booking engine. /products#landing',
      });

    const verified = [
      'VERIFIED Omni catalog (do not invent other SKUs or prices):',
      'Consult stage: recommend.',
      'Identified problems: missed inquiries.',
      '- Landing + copy (landing) €990 one_time — Professional landing page. Not included: ongoing ads. Link: /products#landing',
    ].join('\n');
    const baseline =
      'The main problem: missed inquiries. What I would consider: Landing + copy (landing) at €990 one-time. /products#landing';

    const out = await runOmiRecommendationCro({
      userMessage: 'Which package should I buy?',
      verifiedContext: verified,
      deterministicBaseline: baseline,
    });
    expect(out?.writerModel).toBe('anthropic/claude-sonnet-test');
    expect(out?.correctorModel).toBe('anthropic/claude-fable-test');
    expect(chatCompletions).toHaveBeenCalledTimes(2);
    expect(out?.content).toMatch(/landing/i);
    expect(out?.content).toMatch(/€990/);
    expect(out?.content).not.toMatch(/guarantee/i);
  });

  it('falls back to deterministic baseline when AI returns empty', async () => {
    chatCompletions.mockResolvedValueOnce({ content: '' });
    const baseline = 'Landing + copy (landing) at €990 one-time — /products#landing';
    const out = await runOmiRecommendationCro({
      userMessage: 'price?',
      verifiedContext: 'Consult stage: recommend.\nVERIFIED Omni catalog',
      deterministicBaseline: baseline,
    });
    expect(out).toBeNull();
  });
});

describe('generateAgentReply CRO vs fallback', () => {
  beforeEach(() => {
    chatCompletions.mockReset();
  });

  it('uses deterministic fallback when AI is off but names a real SKU and price', async () => {
    const msg =
      'I own a small restaurant. We receive repetitive questions, lose leads and do not have a proper digital system. I have €2000. Which package should I buy?';
    const packet = buildOmiConsultPacket(msg, {}, [], 0);
    const reply = await generateAgentReply({
      agentType: 'support',
      systemPersona: '',
      history: [],
      userMessage: msg,
      audience: 'public',
      verifiedContext: packet.context,
      allowAi: false,
    });
    expect(reply.source).toBe('fallback');
    expect(reply.content).toMatch(/€\d+/);
    expect(reply.content).toMatch(/landing|setup-quick|repetitive|upit|klijent/i);
    expect(packet.meta.recommendReasons[0]?.skuId).toBeTruthy();
    expect(packet.meta.recommendReasons.every((r) => r.priceEur > 0)).toBe(true);
  });

  it('maps manual-work scenario to workflow/integration SKUs in recommend engine', () => {
    const result = recommendOmiProducts({
      message:
        'We spend 35 hours a month copying client data between Excel and our inbox. What should I buy?',
      priorUserMessages: ['That is exactly the bottleneck.', 'About €30/hour loaded.'],
    });
    expect(result.consultStage).toBe('recommend');
    expect(result.products.some((p) => /^(workflow-design|integration|setup-full)$/.test(p.id))).toBe(true);
    expect(result.products[0]?.why || result.products[0]?.description).toBeTruthy();
  });
});
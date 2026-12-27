import { config } from '../../../config';
import { getAiClient } from '../../../integrations';
import type { AiClient } from '../../../integrations/ai-client';
import logger from '../../../utils/logger';
import { scanClientText } from './client-text-hygiene';
import {
  CONTENT_PACK_ARTICLES,
  CONTENT_PACK_GBP_POSTS,
  CONTENT_PACK_MIN_ARTICLE_WORDS,
  CONTENT_PACK_SOCIAL_POSTS,
  CONTENT_TOPIC_KEYS,
  buildContentCalendar,
  buildTemplatePosts,
  clampMetaDescription,
  contentIndustryLabel,
  contentProfileFor,
  contentWeekStarts,
  countWords,
  pickFallbackTopics,
  slugify,
  titleKey,
  writeTemplateArticle,
  type ContentArticle,
  type ContentCalendarEntry,
  type ContentPackHistory,
  type ContentPost,
  type ContentPostChannel,
} from './content-pack';
import type { FulfillmentGenerationHints } from './fulfillment-generation-hints';

/** AI drafts must clear the floor with room to spare after light client edits. */
const AI_ARTICLE_MIN_WORDS = CONTENT_PACK_MIN_ARTICLE_WORDS + 50;
const SOCIAL_MAX_CHARS = 2200;
const GBP_MAX_CHARS = 1500;

export type ContentPackWriteInput = {
  clientName: string;
  industryCategory?: string | null;
  history: ContentPackHistory;
  generationHints?: FulfillmentGenerationHints;
  now?: Date;
  ai?: AiClient;
};

export type ContentPackWritten = {
  monthNumber: number;
  weekStarts: string[];
  articles: ContentArticle[];
  social: ContentPost[];
  gbp: ContentPost[];
  calendar: ContentCalendarEntry[];
  /** False when no unused topic was left (template path only) — QA fails the month. */
  freshTopics: boolean;
  writing: { aiArticles: number; aiPosts: boolean };
};

type ArticleIdea = { title: string; angle: string };

function parseJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function isClean(text: string): boolean {
  return scanClientText(text, 'content.md').length === 0;
}

async function chatJson(ai: AiClient, system: string, user: unknown, maxTokens: number) {
  const chat = await ai.chatCompletions({
    model: config.aggregators.aiModel,
    maxTokens,
    temperature: 0.7,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify(user) },
    ],
  });
  return chat?.content ? parseJsonObject(chat.content) : null;
}

function briefFor(input: ContentPackWriteInput) {
  const p = contentProfileFor(input.industryCategory);
  return {
    business: input.clientName,
    industry: contentIndustryLabel(input.industryCategory),
    audience: p.audience,
    businessType: p.provider,
    whatCustomersBuy: p.offer,
    firstStep: p.firstStep,
    customerQuestion: p.question,
    customerPains: input.generationHints?.uniquenessBrief?.industryPainPoints?.slice(0, 4) ?? [],
    adviceSensitive: Boolean(p.regulated),
  };
}

const VOICE_RULES = `Write in plain British English for the business's own blog, in the first person plural ("we").
Never invent facts about the business: no prices, addresses, years in business, awards, staff names, statistics or results.
Never promise outcomes or use words like "guaranteed". No medical, legal or financial advice for a specific case.
No placeholders such as [insert], TODO, TBD or lorem ipsum. No mention of AI, templates or this brief.`;

async function planIdeas(ai: AiClient, input: ContentPackWriteInput, avoidTitles: string[]): Promise<ArticleIdea[]> {
  const parsed = await chatJson(
    ai,
    `You plan a month of blog articles for a small business. ${VOICE_RULES}
Reply with JSON only: {"ideas":[{"title":"...","angle":"one sentence"}]} with exactly ${CONTENT_PACK_ARTICLES} ideas.
Each idea answers a real question the business's customers have before or after buying. Titles under 80 characters.
Do not reuse or closely rephrase any title in avoidTitles.`,
    { ...briefFor(input), avoidTitles: avoidTitles.slice(-48) },
    800,
  );
  const ideas = Array.isArray(parsed?.ideas) ? (parsed!.ideas as unknown[]) : [];
  return ideas
    .map((i) => i as { title?: unknown; angle?: unknown })
    .filter((i) => typeof i.title === 'string' && i.title.trim().length >= 12 && i.title.length <= 110)
    .map((i) => ({ title: String(i.title).trim(), angle: typeof i.angle === 'string' ? i.angle.trim() : '' }));
}

async function writeAiArticle(
  ai: AiClient,
  input: ContentPackWriteInput,
  idea: ArticleIdea,
): Promise<ContentArticle | null> {
  const parsed = await chatJson(
    ai,
    `You write one blog article for a small business. ${VOICE_RULES}
Reply with JSON only: {"title":"...","metaDescription":"...","body":"..."}.
body is Markdown without the H1 title: an introduction, then 5 to 8 sections with "## " headings, including one numbered checklist, ending with a short invitation to contact the business by name.
Length: 650 to 900 words. metaDescription: under 155 characters.${
      input.generationHints?.retryNotes ? `\nA previous attempt failed review: ${input.generationHints.retryNotes.slice(0, 400)}` : ''
    }`,
    { ...briefFor(input), title: idea.title, angle: idea.angle },
    2200,
  );
  if (!parsed) return null;
  const title = typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : idea.title;
  const body = typeof parsed.body === 'string' ? parsed.body.replace(/^#\s+[^\n]*\n+/, '').trim() : '';
  const meta = typeof parsed.metaDescription === 'string' ? parsed.metaDescription : '';
  const wordCount = countWords(body);
  if (wordCount < AI_ARTICLE_MIN_WORDS || !meta.trim()) return null;
  if (!isClean(`${title}\n${meta}\n${body}`)) return null;
  return {
    topicKey: `ai:${slugify(title)}`,
    title,
    slug: slugify(title),
    metaDescription: clampMetaDescription(meta),
    body,
    wordCount,
    source: 'ai',
  };
}

async function writeAiPosts(
  ai: AiClient,
  input: ContentPackWriteInput,
  articles: ContentArticle[],
  template: { social: ContentPost[]; gbp: ContentPost[] },
): Promise<{ social: ContentPost[]; gbp: ContentPost[] } | null> {
  const parsed = await chatJson(
    ai,
    `You write social posts that promote a small business's new blog articles. ${VOICE_RULES}
Reply with JSON only: {"posts":[{"article":1,"linkedin":"...","instagram":"...","google":"..."}]} with one entry per article (article is 1-based).
linkedin: 60 to 120 words, ends with an invitation to read the article and two hashtags.
instagram: 30 to 70 words, ends with "Link in bio." and three hashtags.
google: a Google Business Profile update, 50 to 120 words, no hashtags, invites people to read the article or get in touch.`,
    {
      ...briefFor(input),
      articles: articles.map((a, i) => ({ article: i + 1, title: a.title, summary: a.metaDescription })),
    },
    2000,
  );
  const posts = Array.isArray(parsed?.posts) ? (parsed!.posts as unknown[]) : [];
  const byArticle = new Map<number, { linkedin: string; instagram: string; google: string }>();
  for (const raw of posts) {
    const p = raw as Record<string, unknown>;
    const n = Number(p.article);
    const li = typeof p.linkedin === 'string' ? p.linkedin.trim() : '';
    const ig = typeof p.instagram === 'string' ? p.instagram.trim() : '';
    const g = typeof p.google === 'string' ? p.google.trim() : '';
    if (!Number.isInteger(n) || n < 1 || n > articles.length) continue;
    if (countWords(li) < 25 || countWords(ig) < 12 || countWords(g) < 25) continue;
    if (li.length > SOCIAL_MAX_CHARS || ig.length > SOCIAL_MAX_CHARS || g.length > GBP_MAX_CHARS) continue;
    if (!isClean(`${li}\n${ig}\n${g}`)) continue;
    byArticle.set(n, { linkedin: li, instagram: ig, google: g });
  }
  if (byArticle.size !== articles.length) return null;
  const swap = (post: ContentPost, channel: ContentPostChannel): ContentPost => {
    const idx = articles.findIndex((a) => a.slug === post.articleSlug) + 1;
    const copy = byArticle.get(idx)!;
    const text =
      channel === 'Instagram' ? copy.instagram : channel === 'Google Business Profile' ? copy.google : copy.linkedin;
    return { ...post, text };
  };
  return {
    social: template.social.map((p) => swap(p, p.channel)),
    gbp: template.gbp.map((p) => swap(p, p.channel)),
  };
}

function isFresh(article: ContentArticle, seenTitles: Set<string>): boolean {
  return !seenTitles.has(titleKey(article.title));
}

export async function writeContentPack(input: ContentPackWriteInput): Promise<ContentPackWritten> {
  const now = input.now ?? new Date();
  const weekStarts = contentWeekStarts(now);
  const seenTitles = new Set(input.history.previousTitles.map(titleKey));
  const usedTopics = new Set(input.history.usedTopicKeys);
  const ai = input.ai ?? getAiClient();

  const articles: ContentArticle[] = [];
  let aiArticles = 0;
  if (ai.isConfigured()) {
    try {
      const ideas = (await planIdeas(ai, input, input.history.previousTitles))
        .filter((i) => !seenTitles.has(titleKey(i.title)))
        .slice(0, CONTENT_PACK_ARTICLES);
      const drafts = await Promise.all(
        ideas.map((idea) => writeAiArticle(ai, input, idea).catch(() => null)),
      );
      for (const d of drafts) {
        if (d && isFresh(d, seenTitles) && !articles.some((a) => a.slug === d.slug)) {
          articles.push(d);
          seenTitles.add(titleKey(d.title));
        }
      }
      aiArticles = articles.length;
    } catch (err) {
      logger.warn('Content pack AI writing failed — using template articles', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  let freshTopics = true;
  if (articles.length < CONTENT_PACK_ARTICLES) {
    const needed = CONTENT_PACK_ARTICLES - articles.length;
    let topics = pickFallbackTopics(input.industryCategory, usedTopics, needed);
    if (topics.length < needed) {
      freshTopics = false;
      const reuse = pickFallbackTopics(input.industryCategory, topics.map((t) => t.key), CONTENT_TOPIC_KEYS.length);
      topics = [...topics, ...reuse.slice(0, needed - topics.length)];
    }
    for (const t of topics) {
      const article = writeTemplateArticle(t, input.clientName, input.industryCategory);
      if (!isFresh(article, seenTitles)) freshTopics = false;
      seenTitles.add(titleKey(article.title));
      articles.push(article);
    }
  }

  const template = buildTemplatePosts({
    clientName: input.clientName,
    industryCategory: input.industryCategory,
    articles,
    weekStarts,
  });
  let posts = template;
  let aiPosts = false;
  if (aiArticles > 0) {
    const written = await writeAiPosts(ai, input, articles, template).catch(() => null);
    if (written) {
      posts = written;
      aiPosts = true;
    }
  }

  return {
    monthNumber: input.history.previousMonths + 1,
    weekStarts: weekStarts.map((d) => d.toISOString().slice(0, 10)),
    articles,
    social: posts.social,
    gbp: posts.gbp,
    calendar: buildContentCalendar({ articles, social: posts.social, gbp: posts.gbp, weekStarts }),
    freshTopics,
    writing: { aiArticles, aiPosts },
  };
}

export function contentPackCountsOk(pack: Pick<ContentPackWritten, 'articles' | 'social' | 'gbp'>): boolean {
  return (
    pack.articles.length === CONTENT_PACK_ARTICLES &&
    pack.social.length === CONTENT_PACK_SOCIAL_POSTS &&
    pack.gbp.length === CONTENT_PACK_GBP_POSTS &&
    pack.articles.every((a) => a.wordCount >= CONTENT_PACK_MIN_ARTICLE_WORDS)
  );
}

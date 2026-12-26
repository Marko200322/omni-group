/**
 * AI search readiness — what we can verify from public files only.
 * Measures whether AI crawlers may fetch the site (robots.txt) and whether llms.txt exists.
 * Does NOT measure how often AI assistants mention or cite the business.
 */

export type AiCrawler = { agent: string; owner: string; purpose: string };

export const AI_CRAWLERS: readonly AiCrawler[] = [
  { agent: 'OAI-SearchBot', owner: 'OpenAI', purpose: 'ChatGPT search results' },
  { agent: 'ChatGPT-User', owner: 'OpenAI', purpose: 'pages opened from ChatGPT on request' },
  { agent: 'GPTBot', owner: 'OpenAI', purpose: 'model training' },
  { agent: 'ClaudeBot', owner: 'Anthropic', purpose: 'Claude training and retrieval' },
  { agent: 'PerplexityBot', owner: 'Perplexity', purpose: 'Perplexity search results' },
  { agent: 'Google-Extended', owner: 'Google', purpose: 'Gemini use of Google-crawled content' },
];

/** Crawlers that feed live AI search answers (blocking them hides the site from those answers). */
export const AI_SEARCH_RESULT_AGENTS: ReadonlySet<string> = new Set(['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot']);

export type AiCrawlerAccessStatus = 'allowed' | 'partial' | 'blocked';

export type AiCrawlerAccess = AiCrawler & {
  status: AiCrawlerAccessStatus;
  /** Which robots.txt group decided the result. */
  matchedGroup: 'specific' | 'wildcard' | 'none';
  disallowRules: string[];
};

export type SeoAiSearchReadiness = {
  crawlers: AiCrawlerAccess[];
  llmsTxt: { url: string; status: number; present: boolean };
};

type RobotsGroup = { agents: string[]; allow: string[]; disallow: string[] };

function parseRobotsGroups(body: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let lastWasAgent = false;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current || !value) continue;
    if (key === 'disallow') current.disallow.push(value);
    if (key === 'allow') current.allow.push(value);
  }
  return groups;
}

/** Robots rules for each AI crawler: a group naming the crawler wins over `User-agent: *`. */
export function analyzeAiCrawlerAccess(robotsBody: string | null): AiCrawlerAccess[] {
  const groups = robotsBody ? parseRobotsGroups(robotsBody) : [];
  return AI_CRAWLERS.map((crawler) => {
    const token = crawler.agent.toLowerCase();
    const specific = groups.filter((g) => g.agents.includes(token));
    const wildcard = groups.filter((g) => g.agents.includes('*'));
    const chosen = specific.length ? specific : wildcard;
    const matchedGroup = specific.length ? 'specific' : wildcard.length ? 'wildcard' : 'none';
    const disallowRules = [...new Set(chosen.flatMap((g) => g.disallow))];
    const allowRoot = chosen.some((g) => g.allow.includes('/'));
    const status: AiCrawlerAccessStatus =
      disallowRules.includes('/') && !allowRoot ? 'blocked' : disallowRules.length ? 'partial' : 'allowed';
    return { ...crawler, status, matchedGroup, disallowRules };
  });
}

export function isLlmsTxtBody(status: number, body: string): boolean {
  return status === 200 && body.trim().length > 0 && !/<html/i.test(body.slice(0, 500));
}

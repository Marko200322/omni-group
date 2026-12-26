import { analyzeAiCrawlerAccess, isLlmsTxtBody } from '../../modules/billing/lib/seo-audit/seo-ai-visibility';

const statusOf = (robots: string | null) =>
  Object.fromEntries(analyzeAiCrawlerAccess(robots).map((c) => [c.agent, c.status]));

describe('AI crawler access from robots.txt', () => {
  it('allows every AI crawler when robots.txt is missing or has no rules for them', () => {
    expect(new Set(Object.values(statusOf(null)))).toEqual(new Set(['allowed']));
    expect(analyzeAiCrawlerAccess(null)[0].matchedGroup).toBe('none');
    expect(statusOf('User-agent: *\nDisallow:\n')).toMatchObject({ GPTBot: 'allowed', PerplexityBot: 'allowed' });
  });

  it('applies a named group instead of the wildcard group', () => {
    const robots = [
      'User-agent: *',
      'Disallow: /admin/',
      '',
      'User-agent: GPTBot',
      'User-agent: Google-Extended',
      'Disallow: /',
      '',
      'User-agent: PerplexityBot',
      'Allow: /',
    ].join('\n');
    const out = statusOf(robots);
    expect(out).toMatchObject({
      GPTBot: 'blocked',
      'Google-Extended': 'blocked',
      PerplexityBot: 'allowed',
      ClaudeBot: 'partial',
      'OAI-SearchBot': 'partial',
    });
    const claude = analyzeAiCrawlerAccess(robots).find((c) => c.agent === 'ClaudeBot');
    expect(claude).toMatchObject({ matchedGroup: 'wildcard', disallowRules: ['/admin/'] });
  });

  it('treats "Disallow: /" for everyone as blocked unless the root is re-allowed', () => {
    expect(statusOf('User-agent: *\nDisallow: /\n')['OAI-SearchBot']).toBe('blocked');
    expect(statusOf('User-agent: *\nDisallow: /\nAllow: /\n')['OAI-SearchBot']).toBe('partial');
  });

  it('matches user agents case-insensitively and ignores comments', () => {
    expect(statusOf('user-agent: claudebot # Anthropic\ndisallow: / # no thanks\n').ClaudeBot).toBe('blocked');
  });
});

describe('llms.txt detection', () => {
  it('accepts a non-empty plain-text 200 response only', () => {
    expect(isLlmsTxtBody(200, '# Acme\n> Plumbing in Belgrade\n')).toBe(true);
    expect(isLlmsTxtBody(200, '<!doctype html><html><body>Not found</body></html>')).toBe(false);
    expect(isLlmsTxtBody(200, '   ')).toBe(false);
    expect(isLlmsTxtBody(404, '# Acme')).toBe(false);
  });
});

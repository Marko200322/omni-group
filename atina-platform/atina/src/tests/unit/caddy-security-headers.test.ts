import fs from 'fs';
import path from 'path';

describe('infra/caddy/Caddyfile security headers', () => {
  const caddy = fs.readFileSync(
    path.resolve(__dirname, '../../../../../infra/caddy/Caddyfile'),
    'utf8',
  );

  it('defines and imports edge security headers on site blocks', () => {
    expect(caddy).toMatch(/\(security_headers\)/);
    expect(caddy).toMatch(/Strict-Transport-Security/);
    expect(caddy).toMatch(/X-Content-Type-Options/);
    expect(caddy).toMatch(/import security_headers/);
  });

  it('sets the same header values inside a Caddy header block', () => {
    const snippet = caddy.match(/\(security_headers\)\s*\{([\s\S]*?)\n\}/);
    expect(snippet).toBeTruthy();
    const body = snippet![1];
    expect(body).toMatch(/^\s*header\s*\{/m);
    expect(body).toContain(
      'Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"',
    );
    expect(body).toContain('X-Content-Type-Options "nosniff"');
    expect(body).toContain('X-Frame-Options "SAMEORIGIN"');
    expect(body).toContain('Referrer-Policy "strict-origin-when-cross-origin"');
    expect(body).toContain(
      'Permissions-Policy "geolocation=(), microphone=(), camera=(), payment=()"',
    );
    expect(body).toContain(
      'Content-Security-Policy "base-uri \'self\'; frame-ancestors \'self\'; form-action \'self\'; object-src \'none\'"',
    );
    // Header names are not valid Caddy directives; they must live inside header {}.
    const withoutHeaderBlock = body.replace(/header\s*\{[\s\S]*?\}/, '');
    expect(withoutHeaderBlock).not.toMatch(
      /Strict-Transport-Security|X-Content-Type-Options|X-Frame-Options|Referrer-Policy|Permissions-Policy|Content-Security-Policy/,
    );
  });

  it('does not restrict inline scripts/styles that Next.js pages need', () => {
    const csp = caddy.match(/Content-Security-Policy "([^"]*)"/);
    expect(csp).toBeTruthy();
    expect(csp![1]).not.toMatch(/(^|;\s*)(default-src|script-src|style-src)\b/);
  });

  it('blocks untokened /metrics on the API host', () => {
    expect(caddy).toMatch(/\(metrics_guard\)/);
    expect(caddy).toMatch(/respond @metrics_untokened 404/);
  });
});
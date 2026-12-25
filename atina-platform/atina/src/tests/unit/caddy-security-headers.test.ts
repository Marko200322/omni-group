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

  it('blocks untokened /metrics on the API host', () => {
    expect(caddy).toMatch(/\(metrics_guard\)/);
    expect(caddy).toMatch(/respond @metrics_untokened 404/);
  });
});
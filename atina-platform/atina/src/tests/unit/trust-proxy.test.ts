import request from 'supertest';
import express from 'express';
import { DEFAULT_TRUST_PROXY, parseTrustProxy } from '../../utils/trust-proxy';

describe('parseTrustProxy', () => {
  it('defaults to loopback + private + link-local when unset or blank', () => {
    expect(parseTrustProxy(undefined)).toBe(DEFAULT_TRUST_PROXY);
    expect(parseTrustProxy('')).toBe(DEFAULT_TRUST_PROXY);
    expect(parseTrustProxy('   ')).toBe(DEFAULT_TRUST_PROXY);
  });

  it.each(['false', 'FALSE', 'off', 'no', 'none', '0'])('"%s" disables trust', (raw) => {
    expect(parseTrustProxy(raw)).toBe(false);
  });

  it.each(['true', 'on', 'yes', 'all'])('"%s" trusts every hop', (raw) => {
    expect(parseTrustProxy(raw)).toBe(true);
  });

  it('parses hop counts as numbers', () => {
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy(' 2 ')).toBe(2);
  });

  it('normalizes comma lists of names / IPs / CIDRs', () => {
    expect(parseTrustProxy('loopback')).toBe('loopback');
    expect(parseTrustProxy('loopback,172.18.0.0/16 ,, 10.0.0.2')).toBe('loopback, 172.18.0.0/16, 10.0.0.2');
  });
});

describe('trust proxy + rate limiting behind Caddy / BFF', () => {
  afterEach(() => {
    delete process.env.AUTH_RATE_LIMIT_WINDOW_MS;
    delete process.env.AUTH_RATE_LIMIT_MAX;
    delete process.env.PUBLIC_CHAT_RATE_LIMIT_WINDOW_MS;
    delete process.env.PUBLIC_CHAT_RATE_LIMIT_MAX;
    jest.resetModules();
  });

  function appWith(trust: ReturnType<typeof parseTrustProxy>, ...handlers: express.RequestHandler[]) {
    const app = express();
    app.set('trust proxy', trust);
    app.use(express.json());
    app.post('/t', ...handlers, (req, res) => res.status(200).json({ ip: req.ip }));
    return app;
  }

  it('req.ip is the visitor IP from X-Forwarded-For when the peer is a trusted proxy', async () => {
    const app = appWith(parseTrustProxy(undefined));
    const res = await request(app).post('/t').set('x-forwarded-for', '203.0.113.50').send({});
    expect(res.body.ip).toBe('203.0.113.50');
  });

  it('a client cannot spoof by prepending entries: the right-most untrusted hop wins', async () => {
    const app = appWith(parseTrustProxy(undefined));
    const res = await request(app)
      .post('/t')
      .set('x-forwarded-for', '1.2.3.4, 203.0.113.50')
      .send({});
    expect(res.body.ip).toBe('203.0.113.50');
  });

  it('X-Forwarded-For is ignored when the peer is not trusted', async () => {
    const app = appWith(parseTrustProxy('10.9.9.9'));
    const res = await request(app).post('/t').set('x-forwarded-for', '203.0.113.50').send({});
    expect(res.body.ip).toMatch(/127\.0\.0\.1|::1/);
  });

  it('TRUST_PROXY=false keeps the socket address', async () => {
    const app = appWith(parseTrustProxy('false'));
    const res = await request(app).post('/t').set('x-forwarded-for', '203.0.113.50').send({});
    expect(res.body.ip).toMatch(/127\.0\.0\.1|::1/);
  });

  it('public chat limiter buckets visitors separately behind the proxy', async () => {
    process.env.PUBLIC_CHAT_RATE_LIMIT_WINDOW_MS = '60000';
    process.env.PUBLIC_CHAT_RATE_LIMIT_MAX = '1';
    const { publicChatLimiter } = await import('../../api/middleware/rate-limit.middleware');
    const app = appWith(parseTrustProxy(undefined), publicChatLimiter);

    await request(app).post('/t').set('x-forwarded-for', '203.0.113.1').send({}).expect(200);
    await request(app).post('/t').set('x-forwarded-for', '203.0.113.2').send({}).expect(200);
    await request(app).post('/t').set('x-forwarded-for', '203.0.113.1').send({}).expect(429);
  });

  it('auth limiter cannot be dodged by rotating X-Forwarded-For from an untrusted peer', async () => {
    process.env.AUTH_RATE_LIMIT_WINDOW_MS = '60000';
    process.env.AUTH_RATE_LIMIT_MAX = '1';
    const { authLimiter } = await import('../../api/middleware/rate-limit.middleware');
    const app = appWith(parseTrustProxy('10.9.9.9'), authLimiter);

    await request(app).post('/t').set('x-forwarded-for', '198.51.100.10').send({ email: 'a@b.io' }).expect(200);
    await request(app).post('/t').set('x-forwarded-for', '198.51.100.11').send({ email: 'a@b.io' }).expect(429);
  });
});

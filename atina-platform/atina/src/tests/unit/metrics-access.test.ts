import type { Request } from 'express';
import { isDirectInternalRequest, metricsAccessAllowed } from '../../utils/metrics-access';

function req(remoteAddress: string, headers: Record<string, string> = {}): Request {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    socket: { remoteAddress },
    headers: lower,
    get: (name: string) => lower[name.toLowerCase()],
  } as unknown as Request;
}

describe('metrics access', () => {
  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1', '10.0.3.7', '172.18.0.5', '192.168.1.20', '::ffff:172.18.0.5', 'fd00::5'])(
    'treats a direct connection from %s as internal',
    (ip) => {
      expect(isDirectInternalRequest(req(ip))).toBe(true);
      expect(metricsAccessAllowed(req(ip), '')).toBe(true);
    },
  );

  it.each(['203.0.113.9', '8.8.8.8', '2a00:1450::1', ''])('rejects a direct connection from public address %p', (ip) => {
    expect(metricsAccessAllowed(req(ip), '')).toBe(false);
  });

  it.each(['X-Forwarded-For', 'X-Real-IP', 'Forwarded', 'CF-Connecting-IP'])(
    'treats a private-socket request relayed with %s as external',
    (header) => {
      expect(metricsAccessAllowed(req('172.18.0.2', { [header]: '203.0.113.9' }), '')).toBe(false);
    },
  );

  it('does not let a spoofed X-Forwarded-For from a public socket look internal', () => {
    expect(metricsAccessAllowed(req('203.0.113.9', { 'X-Forwarded-For': '127.0.0.1' }), '')).toBe(false);
  });

  it('accepts METRICS_TOKEN as a Bearer token or X-Metrics-Token from anywhere', () => {
    expect(metricsAccessAllowed(req('203.0.113.9', { Authorization: 'Bearer s3cret' }), 's3cret')).toBe(true);
    expect(metricsAccessAllowed(req('203.0.113.9', { 'X-Metrics-Token': 's3cret' }), 's3cret')).toBe(true);
    expect(metricsAccessAllowed(req('172.18.0.2', { 'X-Forwarded-For': '1.2.3.4', Authorization: 'bearer s3cret' }), 's3cret')).toBe(true);
  });

  it('rejects wrong or empty tokens, and never matches when no token is configured', () => {
    expect(metricsAccessAllowed(req('203.0.113.9', { Authorization: 'Bearer wrong' }), 's3cret')).toBe(false);
    expect(metricsAccessAllowed(req('203.0.113.9', { Authorization: 'Bearer ' }), 's3cret')).toBe(false);
    expect(metricsAccessAllowed(req('203.0.113.9', { Authorization: 'Bearer anything' }), '')).toBe(false);
    expect(metricsAccessAllowed(req('203.0.113.9', {}), '')).toBe(false);
  });
});

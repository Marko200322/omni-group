import http from 'http';
import type { AddressInfo } from 'net';
import type dns from 'dns';
import {
  BLOCKED_DESTINATION_MESSAGE,
  assertPublicHttpUrl,
  createPublicOnlyLookup,
  isBlockedAddress,
  publicDestinationAxiosConfig,
} from '../../utils/ssrf-guard';
import { previewUrl, scrapeWithAxios } from '../../modules/scraper/service/scraper-engine';
import { scrapeWithAxiosDirect } from '../../integrations/scrape-direct';

jest.mock('../../integrations', () => ({
  getScraperClient: () => ({ isConfigured: () => false }),
}));

describe('ssrf-guard', () => {
  const savedAllow = process.env.SCRAPER_ALLOW_PRIVATE_HOSTS;
  afterEach(() => {
    if (savedAllow === undefined) delete process.env.SCRAPER_ALLOW_PRIVATE_HOSTS;
    else process.env.SCRAPER_ALLOW_PRIVATE_HOSTS = savedAllow;
  });

  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.5',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    'fd00::1',
    'fe80::1%eth0',
    'not-an-ip',
  ])('blocks non-public address %s', (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each(['8.8.8.8', '1.1.1.1', '2a00:1450:4001:80b::200e', '::ffff:8.8.8.8'])('allows public address %s', (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });

  it.each([
    'http://127.0.0.1:3000/metrics',
    'http://[::1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/',
    'http://[::ffff:127.0.0.1]/',
    'http://0x7f000001/',
    'http://2130706433/',
  ])('rejects IP-literal URL %s before connecting', (url) => {
    expect(() => assertPublicHttpUrl(url)).toThrow(BLOCKED_DESTINATION_MESSAGE);
  });

  it('accepts hostnames (resolved and checked at connect time) and public literals', () => {
    expect(() => assertPublicHttpUrl('https://example.com/a')).not.toThrow();
    expect(() => assertPublicHttpUrl('http://8.8.8.8/')).not.toThrow();
    expect(() => assertPublicHttpUrl('ftp://example.com/')).toThrow('URL must use http or https');
  });

  it('lookup fails when any resolved address is private (DNS rebinding / localhost names)', (done) => {
    const resolver = ((_h: string, _o: unknown, cb: (e: Error | null, a: dns.LookupAddress[]) => void) =>
      cb(null, [
        { address: '93.184.216.34', family: 4 },
        { address: '127.0.0.1', family: 4 },
      ])) as unknown as typeof dns.lookup;
    const lookup = createPublicOnlyLookup(resolver) as unknown as (
      h: string,
      o: dns.LookupOptions,
      cb: (e: Error | null, a?: unknown, f?: number) => void,
    ) => void;
    lookup('rebind.example', {}, (err) => {
      expect(err?.message).toBe(BLOCKED_DESTINATION_MESSAGE);
      done();
    });
  });

  it('lookup passes public results through in single and all modes', (done) => {
    const resolver = ((_h: string, _o: unknown, cb: (e: Error | null, a: dns.LookupAddress[]) => void) =>
      cb(null, [{ address: '93.184.216.34', family: 4 }])) as unknown as typeof dns.lookup;
    const lookup = createPublicOnlyLookup(resolver) as unknown as (
      h: string,
      o: dns.LookupOptions,
      cb: (e: Error | null, a?: unknown, f?: number) => void,
    ) => void;
    lookup('example.com', {}, (err, address, family) => {
      expect(err).toBeNull();
      expect(address).toBe('93.184.216.34');
      expect(family).toBe(4);
      lookup('example.com', { all: true }, (err2, all) => {
        expect(err2).toBeNull();
        expect(all).toEqual([{ address: '93.184.216.34', family: 4 }]);
        done();
      });
    });
  });

  it('redirect hook rejects a hop to a private IP literal', () => {
    const { beforeRedirect } = publicDestinationAxiosConfig();
    expect(() => beforeRedirect({ href: 'http://169.254.169.254/latest/meta-data/' })).toThrow(
      BLOCKED_DESTINATION_MESSAGE,
    );
    expect(() => beforeRedirect({ protocol: 'http:', hostname: '127.0.0.1' })).toThrow(BLOCKED_DESTINATION_MESSAGE);
    expect(() => beforeRedirect({ href: 'https://example.com/next' })).not.toThrow();
  });

  describe('scrapers against a real loopback server', () => {
    let server: http.Server;
    let port: number;
    beforeAll(async () => {
      server = http.createServer((_req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.end('<title>internal-secret</title>');
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      port = (server.address() as AddressInfo).port;
    });
    afterAll(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('scrapeWithAxios refuses loopback by literal and by hostname', async () => {
      await expect(scrapeWithAxios(`http://127.0.0.1:${port}/`, { leak: '(.*)' })).rejects.toThrow(
        BLOCKED_DESTINATION_MESSAGE,
      );
      await expect(scrapeWithAxios(`http://localhost:${port}/`)).rejects.toThrow(BLOCKED_DESTINATION_MESSAGE);
    });

    it('previewUrl reports a uniform blocked error instead of probing internal ports', async () => {
      const out = await previewUrl(`http://localhost:${port}/`);
      expect(out).toMatchObject({ accessible: false, error: BLOCKED_DESTINATION_MESSAGE });
      expect(JSON.stringify(out)).not.toContain('internal-secret');
    });

    it('scrapeWithAxiosDirect refuses loopback', async () => {
      await expect(scrapeWithAxiosDirect({ url: `http://localhost:${port}/` })).rejects.toThrow(
        BLOCKED_DESTINATION_MESSAGE,
      );
    });

    it('SCRAPER_ALLOW_PRIVATE_HOSTS=true re-enables private targets for local development', async () => {
      process.env.SCRAPER_ALLOW_PRIVATE_HOSTS = 'true';
      const out = await scrapeWithAxios(`http://localhost:${port}/`);
      expect(out.title).toBe('internal-secret');
    });
  });
});

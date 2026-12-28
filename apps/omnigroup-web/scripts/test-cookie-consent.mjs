/**
 * Cookie consent — banner on every route, reopen via "Cookie settings", optional scripts gated, withdrawal.
 * Run: node scripts/test-cookie-consent.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

async function loadTs(rel) {
  const { outputText } = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
}

function installBrowser(hostname = 'www.omnigrouptech.com') {
  const store = new Map();
  const jar = new Map();
  const writes = [];
  const events = [];
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    location: { hostname },
    dispatchEvent: (event) => {
      events.push(event.type);
      return true;
    },
  };
  globalThis.document = {
    documentElement: { dataset: {} },
    get cookie() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(value) {
      writes.push(value);
      const [pair] = value.split(';');
      const [name, ...rest] = pair.split('=');
      if (/Max-Age=0/i.test(value)) jar.delete(name.trim());
      else jar.set(name.trim(), rest.join('='));
    },
  };
  return { store, jar, writes, events };
}

function uninstallBrowser() {
  delete globalThis.window;
  delete globalThis.document;
}

const consent = await loadTs('src/lib/cookie-consent.ts');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
  } finally {
    uninstallBrowser();
  }
  passed += 1;
  console.log(`ok - ${name}`);
}

await test('no stored choice means no analytics consent (server and browser)', () => {
  assert.equal(consent.readCookieConsent(), null);
  assert.equal(consent.hasAnalyticsConsent(), false);
  installBrowser();
  assert.equal(consent.readCookieConsent(), null);
  assert.equal(consent.hasAnalyticsConsent(), false);
});

await test('unknown stored values are ignored', () => {
  const { store } = installBrowser();
  store.set(consent.COOKIE_CONSENT_KEY, 'yes');
  assert.equal(consent.readCookieConsent(), null);
  assert.equal(consent.hasAnalyticsConsent(), false);
});

await test('choices persist under the documented key and notify listeners', () => {
  const { store, events } = installBrowser();
  assert.equal(consent.COOKIE_CONSENT_KEY, 'ogt_cookie_consent');
  assert.equal(consent.writeCookieConsent('essential'), false);
  assert.equal(store.get('ogt_cookie_consent'), 'essential');
  assert.equal(consent.hasAnalyticsConsent(), false);
  assert.equal(consent.writeCookieConsent('analytics'), false);
  assert.equal(consent.hasAnalyticsConsent(), true);
  assert.deepEqual(events, [consent.COOKIE_CONSENT_EVENT, consent.COOKIE_CONSENT_EVENT]);
});

await test('openCookieSettings fires the reopen event', () => {
  const { events } = installBrowser();
  consent.openCookieSettings();
  assert.deepEqual(events, [consent.COOKIE_SETTINGS_OPEN_EVENT]);
});

await test('banner open state is read from the html data attribute', () => {
  installBrowser();
  assert.equal(consent.isCookieBannerOpen(), false);
  document.documentElement.dataset.cookieBanner = 'open';
  assert.equal(consent.isCookieBannerOpen(), true);
});

await test('only tracker cookies count as optional; essential cookies never match', () => {
  for (const name of ['_ga', '_ga_ABC123', '_gid', '_gat', '_gat_UA123', '_gcl_au', '_fbp', '_fbc']) {
    assert.equal(consent.isOptionalCookieName(name), true, name);
  }
  for (const name of ['og_session', 'og_refresh', 'og_csrf', 'ogt_cookie_consent', 'ga', '_gac', 'session']) {
    assert.equal(consent.isOptionalCookieName(name), false, name);
  }
});

await test('cookie domains cover host-only and parent domains, not IPs or localhost', () => {
  assert.deepEqual(consent.cookieDomainCandidates('www.omnigrouptech.com'), [
    '',
    '.www.omnigrouptech.com',
    '.omnigrouptech.com',
  ]);
  assert.deepEqual(consent.cookieDomainCandidates('localhost'), ['']);
  assert.deepEqual(consent.cookieDomainCandidates('127.0.0.1'), ['']);
});

await test('withdrawing analytics clears tracker cookies and keeps essential cookies', () => {
  const { jar, writes } = installBrowser();
  consent.writeCookieConsent('analytics');
  for (const name of ['_ga', '_ga_XYZ', '_fbp', '_gcl_au', 'og_session', 'og_csrf']) jar.set(name, '1');
  assert.equal(consent.writeCookieConsent('essential'), true);
  assert.deepEqual([...jar.keys()].sort(), ['og_csrf', 'og_session']);
  assert.ok(writes.some((w) => w.startsWith('_ga=;') && w.includes('Domain=.omnigrouptech.com')));
  assert.ok(writes.every((w) => !w.startsWith('og_')), 'essential cookies must never be rewritten');
});

await test('choosing essential first or re-confirming does not count as withdrawal', () => {
  const { jar } = installBrowser();
  jar.set('og_session', '1');
  assert.equal(consent.writeCookieConsent('essential'), false);
  assert.equal(consent.writeCookieConsent('essential'), false);
  assert.deepEqual([...jar.keys()], ['og_session']);
});

const rootLayout = read('src/app/layout.tsx');
const marketingShell = read('src/components/marketing/MarketingShell.tsx');
const banner = read('src/components/marketing/CookieBanner.tsx');
const analytics = read('src/components/marketing/MarketingAnalytics.tsx');
const pixels = read('src/components/marketing/MarketingPixels.tsx');
const assistant = read('src/components/platform/ClientAiAssistant.tsx');

await test('banner mounts once, in the root layout, next to the optional scripts', () => {
  assert.match(rootLayout, /<CookieBanner \/>/);
  assert.match(rootLayout, /<MarketingAnalytics \/>/);
  assert.match(rootLayout, /<MarketingPixels \/>/);
  assert.ok(!marketingShell.includes('CookieBanner'), 'marketing shell must not render a second banner');
});

await test('no route layout opts out of the root layout (DE, auth, portal, admin)', () => {
  for (const rel of [
    'src/app/de/layout.tsx',
    'src/app/login/layout.tsx',
    'src/app/register/layout.tsx',
    'src/app/forgot-password/layout.tsx',
    'src/app/reset-password/layout.tsx',
    'src/app/dashboard/layout.tsx',
    'src/app/admin/layout.tsx',
    'src/app/(marketing)/layout.tsx',
  ]) {
    assert.ok(existsSync(join(root, rel)), `${rel} exists`);
    assert.ok(!/<html[\s>]/.test(read(rel)), `${rel} must not render its own <html> root`);
  }
});

await test('optional scripts render nothing until analytics consent', () => {
  for (const [name, src] of Object.entries({ analytics, pixels })) {
    assert.match(src, /useState\(false\)/, `${name} must start blocked`);
    assert.match(src, /hasAnalyticsConsent\(\)/, `${name} must check consent`);
    assert.match(src, /if \([^)]*!allowed\) return null;/, `${name} must render nothing without consent`);
    assert.match(src, /COOKIE_CONSENT_EVENT/, `${name} must react to consent changes`);
  }
  assert.match(assistant, /hasAnalyticsConsent\(\)\) return;/, 'Omi tracking must respect consent');
});

await test('banner keeps the legal copy and reopens from Cookie settings', () => {
  assert.ok(banner.includes('Essential cookies keep login and checkout working.'));
  assert.ok(banner.includes('href="/legal/cookies"'));
  assert.ok(banner.includes('Essential only') && banner.includes('Accept analytics'));
  assert.match(banner, /addEventListener\(COOKIE_SETTINGS_OPEN_EVENT/);
  assert.match(banner, /if \(withdrawn\) window\.location\.reload\(\)/, 'withdrawal must unload tracker scripts');
  assert.match(banner, /dataset\.cookieBanner = 'open'/);
});

await test('persistent "Cookie settings" control in footers, portal and auth pages', () => {
  const surfaces = {
    'src/components/Footer.tsx': null,
    'src/components/marketing/DeFooter.tsx': 'Cookie-Einstellungen',
    'src/components/platform/PlatformShell.tsx': 'Cookie settings',
    'src/app/login/page.tsx': null,
    'src/app/register/page.tsx': null,
  };
  for (const [rel, label] of Object.entries(surfaces)) {
    const src = read(rel);
    assert.match(src, /<CookieSettingsButton\b/, `${rel} must render CookieSettingsButton`);
    if (label) assert.ok(src.includes(label), `${rel} must label the control "${label}"`);
  }
  const shell = read('src/components/platform/PlatformShell.tsx');
  assert.equal(shell.match(/<CookieSettingsButton\b/g)?.length, 2, 'portal: desktop and mobile sidebar');
  const button = read('src/components/marketing/CookieSettingsButton.tsx');
  assert.match(button, /children = 'Cookie settings'/);
  assert.match(button, /onClick=\{openCookieSettings\}/);
});

await test('Omi launcher moves above the banner on every surface, portal included', () => {
  assert.match(assistant, /useCookieBannerVisible\(\)/);
  assert.match(assistant, /cookieBannerVisible\s*\?\s*'bottom-\[7\.75rem\]/);
  assert.ok(!assistant.includes('cookieBannerVisible && !isClientPortal'));
});

console.log(`\n${passed} cookie consent tests passed`);

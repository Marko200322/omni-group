/**
 * BFF client-IP forwarding (src/lib/client-ip.ts), loaded from the real TS source.
 * Run: node scripts/test-client-ip.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src/lib/client-ip.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const mod = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const { pickClientIp, isPlausibleIp, clientIpForwardHeadersFrom, isClientIpForwardingEnabled } = mod;

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

test('right-most X-Forwarded-For entry wins (client-supplied prefix ignored)', () => {
  assert.equal(pickClientIp('1.2.3.4, 203.0.113.9'), '203.0.113.9');
  assert.equal(pickClientIp('203.0.113.9'), '203.0.113.9');
  assert.equal(pickClientIp(' 203.0.113.9 ,'), '203.0.113.9');
});

test('IPv6 and bracketed IPv6 accepted', () => {
  assert.equal(pickClientIp('2001:db8::1'), '2001:db8::1');
  assert.equal(pickClientIp('[2001:db8::1]'), '2001:db8::1');
  assert.equal(pickClientIp('::ffff:192.0.2.1'), '::ffff:192.0.2.1');
});

test('missing or malformed values yield null', () => {
  assert.equal(pickClientIp(null), null);
  assert.equal(pickClientIp(undefined), null);
  assert.equal(pickClientIp(''), null);
  assert.equal(pickClientIp(' , '), null);
  assert.equal(pickClientIp('evil.example.com'), null);
  assert.equal(pickClientIp('999.1.1.1'), null);
  assert.equal(pickClientIp('1.2.3.4\r\nX-Injected: 1'), null);
  assert.equal(isPlausibleIp('unknown'), false);
});

test('forwarding is opt-in via BFF_FORWARD_CLIENT_IP=true', () => {
  assert.equal(isClientIpForwardingEnabled({}), false);
  assert.equal(isClientIpForwardingEnabled({ BFF_FORWARD_CLIENT_IP: 'false' }), false);
  assert.equal(isClientIpForwardingEnabled({ BFF_FORWARD_CLIENT_IP: ' TRUE ' }), true);
  assert.deepEqual(clientIpForwardHeadersFrom('203.0.113.9', {}), {});
  assert.deepEqual(clientIpForwardHeadersFrom('203.0.113.9', { BFF_FORWARD_CLIENT_IP: 'true' }), {
    'X-Forwarded-For': '203.0.113.9',
  });
  assert.deepEqual(clientIpForwardHeadersFrom('garbage', { BFF_FORWARD_CLIENT_IP: 'true' }), {});
  assert.deepEqual(clientIpForwardHeadersFrom(null, { BFF_FORWARD_CLIENT_IP: 'true' }), {});
});

console.log(`\n${passed} passed`);

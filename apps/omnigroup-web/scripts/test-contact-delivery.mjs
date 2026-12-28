/**
 * Contact delivery check (src/lib/contact-delivery.ts), loaded from the real TS source.
 * Run: node scripts/test-contact-delivery.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src/lib/contact-delivery.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const { contactDeliveredByAnyChannel } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);

const skipped = { ok: true, skipped: true };

assert.equal(contactDeliveredByAnyChannel([skipped, skipped, skipped]), false, 'all channels unconfigured is not delivery');
assert.equal(contactDeliveredByAnyChannel([{ ok: false }, skipped, skipped]), false, 'failed CRM plus skipped is not delivery');
assert.equal(contactDeliveredByAnyChannel([{ ok: true }, skipped, skipped]), true, 'CRM hand-off counts');
assert.equal(contactDeliveredByAnyChannel([skipped, { ok: false }, { ok: true }]), true, 'Telegram hand-off counts');
assert.equal(contactDeliveredByAnyChannel([]), false, 'no channels is not delivery');

const route = readFileSync(join(root, 'src/app/api/contact/route.ts'), 'utf8');
assert.ok(route.includes('contactDeliveredByAnyChannel(['), 'contact route must use the delivery check');
assert.ok(!/crm\.ok \|\| slack\.ok/.test(route), 'contact route must not treat skipped channels as delivered');

console.log('test-contact-delivery: ok');

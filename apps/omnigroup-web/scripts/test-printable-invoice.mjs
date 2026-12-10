/**
 * Printable dashboard invoice (src/lib/printable-invoice.ts), loaded from the real TS source.
 * Run: node scripts/test-printable-invoice.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = mkdtempSync(join(tmpdir(), 'printable-invoice-'));
for (const name of ['invoice-email-template', 'printable-invoice']) {
  const source = readFileSync(join(root, `src/lib/${name}.ts`), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  writeFileSync(join(outDir, `${name}.mjs`), outputText.replace(/from '\.\/([\w-]+)'/g, "from './$1.mjs'"));
}
const { renderPrintableInvoice } = await import(pathToFileURL(join(outDir, 'printable-invoice.mjs')).href);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const base = {
  id: 'inv-1',
  invoice_number: 'INV-202612-0001',
  total_amount: 730,
  currency: 'EUR',
  status: 'paid',
  created_at: '2026-12-10T10:00:00.000Z',
  line_items: [{ description: 'Technical audit', amount: 730, quantity: 1 }],
};

test('tax invoice shows issuer identity, buyer company / VAT ID / address and the reverse-charge note', () => {
  const html = renderPrintableInvoice(
    {
      ...base,
      billing_details: {
        documentKind: 'tax_invoice',
        clientName: 'Anna',
        clientEmail: 'anna@acme.de',
        issuer: {
          companyLegalName: 'Omni Group d.o.o.',
          companyTaxId: '100000001',
          companyRegistrationNumber: '20000001',
          companyAddress: 'Beograd',
        },
        buyerCompany: 'Acme GmbH',
        buyerVatId: 'DE123456789',
        buyerBillingAddress: 'Hauptstr. 1, Berlin',
        taxNote: 'Reverse charge – VAT to be accounted for by the recipient.',
      },
    },
    'viewer@example.com',
  );
  assert.match(html, /<title>Invoice INV-202612-0001/);
  for (const needle of [
    'Legal name: Omni Group d.o.o.',
    'Tax ID / PIB: 100000001',
    'Reg. no. / MB: 20000001',
    'Company: Acme GmbH',
    'VAT ID: DE123456789',
    'Address: Hauptstr. 1, Berlin',
    'Reverse charge – VAT to be accounted for by the recipient.',
  ]) {
    assert.ok(html.includes(needle), `missing ${needle}`);
  }
});

test('receipt without buyer details renders no empty detail lines or tax note', () => {
  const html = renderPrintableInvoice(
    { ...base, billing_details: { documentKind: 'payment_receipt', clientName: 'Client' } },
    'viewer@example.com',
  );
  assert.match(html, /<title>Payment receipt INV-202612-0001/);
  assert.ok(!html.includes('VAT ID:'));
  assert.ok(!html.includes('Tax note:'));
  assert.ok(!html.includes('Legal name:'));
});

test('buyer-supplied values are HTML-escaped', () => {
  const html = renderPrintableInvoice(
    { ...base, billing_details: { buyerCompany: '<script>x</script> GmbH', taxNote: 'a & b' } },
    'viewer@example.com',
  );
  assert.ok(!html.includes('<script>x</script>'));
  assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt; GmbH'));
  assert.ok(html.includes('a &amp; b'));
});

console.log(`\n${passed} passed`);

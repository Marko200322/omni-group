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
const { renderPrintableInvoice, buyerCountryLabel } = await import(pathToFileURL(join(outDir, 'printable-invoice.mjs')).href);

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
        buyerCountry: 'DE',
        taxNote: 'Reverse charge – VAT to be accounted for by the recipient.',
        placeOfIssue: 'Beograd',
        supplyDate: '2026-12-09T00:00:00.000Z',
        paymentReference: 'ATINA-REF-1',
        legalNotes: ['Obveznik nije u sistemu PDV-a.', 'Faktura je punovažna bez pečata i potpisa.'],
      },
    },
    'viewer@example.com',
  );
  assert.match(html, /<title>Invoice INV-202612-0001/);
  assert.match(html, /<h1>Faktura<\/h1>/);
  for (const needle of [
    '<h2>Omni Group d.o.o.</h2>',
    'PIB / Tax ID:</span> 100000001',
    'Matični broj / Reg. no.:</span> 20000001',
    '<h2>Acme GmbH</h2>',
    'Kontakt / Contact:</span> Anna',
    'PIB / PDV broj / VAT ID:</span> DE123456789',
    'Adresa / Address:</span> Hauptstr. 1, Berlin',
    'Država / Country:</span> Nemačka / Germany (DE)',
    'Reverse charge – VAT to be accounted for by the recipient.',
    'Mesto izdavanja<small>Place of issue</small></div><strong>Beograd</strong>',
    'Datum prometa<small>Date of supply</small></div><strong>2026-12-09</strong>',
    'Poziv na broj / Payment reference:</span> ATINA-REF-1',
    '<li>Obveznik nije u sistemu PDV-a.</li>',
    '<li>Faktura je punovažna bez pečata i potpisa.</li>',
    'PIB 100000001 · MB 20000001',
    'aria-label="Omni Group Tech"',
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
  assert.ok(!html.includes('PDV / VAT'));
  assert.ok(!html.includes('PIB / Tax ID:'));
  assert.ok(!html.includes('Mesto izdavanja'));
  assert.ok(html.includes('Potvrda o uplati – nije poreska faktura'), 'old receipts keep the not-a-tax-invoice note');
  assert.ok(html.includes('Datum prometa<small>Date of supply</small></div><strong>2026-12-10</strong>'));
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

test('buyer country label: ISO code from B2B checkout, legacy VAT-prefix values skipped', () => {
  assert.equal(buyerCountryLabel('de'), 'Nemačka / Germany (DE)');
  assert.match(buyerCountryLabel('US'), / \/ United States \(US\)$/);
  assert.equal(buyerCountryLabel('EL'), undefined);
  assert.equal(buyerCountryLabel(''), undefined);
  assert.equal(buyerCountryLabel(null), undefined);
  const html = renderPrintableInvoice({ ...base, billing_details: { buyerCompany: 'Old GmbH', buyerCountry: 'EL' } }, 'v@example.com');
  assert.ok(!html.includes('Država / Country'));
});

test('Serbian buyer while in the VAT system: subtotal, VAT row and VAT-inclusive item columns', () => {
  const html = renderPrintableInvoice(
    {
      ...base,
      total_amount: 549,
      amount: 457.5,
      line_items: [{ description: 'Website Pro', amount: 549, quantity: 1 }],
      billing_details: {
        documentKind: 'tax_invoice',
        buyerCompany: 'Čačak Digital DOO',
        buyerVatId: '109876543',
        buyerCountry: 'RS',
        taxNote: 'PDV obračunat po stopi od 20% (član 23. ZPDV); iznos za uplatu sadrži PDV.',
        vatRate: 20,
        vatAmount: 91.5,
        subtotal: 457.5,
        legalNotes: [
          'Obveznik je u sistemu PDV-a. / The supplier is registered for VAT in Serbia.',
          'Faktura se izdaje i u Sistemu elektronskih faktura (SEF); ovaj PDF je informativna kopija.',
        ],
      },
    },
    'v@example.com',
  );
  assert.ok(html.includes('Osnovica / Subtotal</span><span>€457.50</span>'), 'subtotal without VAT');
  assert.ok(html.includes('PDV 20% / VAT 20%</span><span>€91.50</span>'), 'VAT row');
  assert.ok(html.includes('Cena sa PDV<small>Unit price incl. VAT</small>'));
  assert.ok(html.includes('<strong>€549.00</strong>'), 'grand total is the amount paid');
  assert.ok(html.includes('Sistemu elektronskih faktura (SEF)'));
});

test('snapshots without VAT fields render exactly as before (subtotal = total, no VAT row)', () => {
  const html = renderPrintableInvoice(
    { ...base, billing_details: { documentKind: 'tax_invoice', buyerCountry: 'DE', taxNote: 'Reverse charge' } },
    'v@example.com',
  );
  assert.ok(html.includes('Osnovica / Subtotal</span><span>€730.00</span>'));
  assert.ok(!html.includes('PDV 20%'));
  assert.ok(html.includes('Cena<small>Unit price</small>'));
  const zero = renderPrintableInvoice(
    { ...base, billing_details: { vatRate: 20, vatAmount: 0, subtotal: 730 } },
    'v@example.com',
  );
  assert.ok(!zero.includes('VAT 20%'));
});

test('currency label follows the invoice currency', () => {
  const html = renderPrintableInvoice({ ...base, currency: 'usd' }, 'v@example.com');
  assert.ok(html.includes('Valuta<small>Currency</small></div><strong>USD</strong>'));
  assert.ok(html.includes('$730.00'));
  assert.ok(!html.includes('€'));
});

test('paid invoices show the payment date; older rows without paid_at omit the row', () => {
  const html = renderPrintableInvoice({ ...base, paid_at: '2026-12-11T09:30:00.000Z' }, 'v@example.com');
  assert.ok(html.includes('Datum plaćanja / Date of payment'));
  assert.ok(html.includes('2026-12-11'));
  const legacy = renderPrintableInvoice({ ...base, paid_at: null }, 'v@example.com');
  assert.ok(!legacy.includes('Date of payment'));
});

test('PayPal invoices show the payment method, paid date and capture id', () => {
  const html = renderPrintableInvoice(
    {
      ...base,
      paid_at: '2027-02-05T10:15:00.000Z',
      billing_details: {
        paymentMethod: 'PayPal',
        paymentTransactionId: '2GG279541U471931P',
        paymentReference: 'OMNI-1A2B3C4D-1770287400000',
      },
    },
    'v@example.com',
  );
  assert.ok(html.includes('Način plaćanja / Payment method'));
  assert.ok(html.includes('PayPal'));
  assert.ok(html.includes('2027-02-05'));
  assert.ok(html.includes('ID transakcije / Transaction ID'));
  assert.ok(html.includes('2GG279541U471931P'));
  assert.ok(html.includes('OMNI-1A2B3C4D-1770287400000'));
  const bank = renderPrintableInvoice({ ...base }, 'v@example.com');
  assert.ok(!bank.includes('Payment method'));
});

console.log(`\n${passed} passed`);

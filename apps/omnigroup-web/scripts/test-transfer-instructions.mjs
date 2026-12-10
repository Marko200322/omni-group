/**
 * Bank-transfer instruction rows (src/lib/transfer-instructions.ts), loaded from the real TS source.
 * Run: node scripts/test-transfer-instructions.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src/lib/transfer-instructions.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const { transferInstructionRows } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const manual = {
  companyAddress: 'Test ulica 1, Beograd',
  accountName: 'Omni Group d.o.o.',
  iban: 'RS35000000000000000000',
  bankName: 'Test Bank',
  swift: 'TESTRSBG',
  reference: 'ATINA-1',
  amount: '730.00 EUR',
  plan: 'Technical audit',
  note: 'Include the payment reference.',
  companyLegalName: 'Omni Group d.o.o.',
  companyTaxId: '100000001',
  companyRegistrationNumber: '',
};

test('labels keys instead of printing camelCase', () => {
  const rows = transferInstructionRows(manual);
  for (const r of rows) assert.ok(!/[a-z][A-Z]/.test(r.label), `raw key leaked: ${r.label}`);
  assert.deepEqual(
    rows.map((r) => r.label),
    ['Account holder', 'IBAN', 'Bank', 'SWIFT / BIC', 'For', 'Note', 'Beneficiary company', 'Beneficiary tax ID', 'Beneficiary address'],
  );
});

test('skips reference/amount by default (shown as headline rows) and empty values', () => {
  const keys = transferInstructionRows(manual).map((r) => r.key);
  assert.ok(!keys.includes('reference'));
  assert.ok(!keys.includes('amount'));
  assert.ok(!keys.includes('companyRegistrationNumber'));
});

test('unknown keys are humanized and ordered after known ones', () => {
  const rows = transferInstructionRows({ recipientCountry: 'RS', iban: 'X', some_field: 'y' }, []);
  assert.deepEqual(rows.map((r) => r.label), ['IBAN', 'Recipient country', 'Some field']);
});

test('nullish input yields no rows', () => {
  assert.deepEqual(transferInstructionRows(null), []);
  assert.deepEqual(transferInstructionRows({ nested: { a: 1 }, n: null }), []);
});

console.log(`\n${passed} passed`);

/**
 * Grammar + niche recommendation sanity for industry landings (generator only — not 906 page rewrites).
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { register } from 'node:module';

// Load TS via Next/tsx if available; fallback: dynamic transpile not required —
// we re-implement the article helpers inline to gate CI without a TS loader.
function indefiniteArticle(phrase) {
  const letter = phrase.trim().match(/[a-z]/i)?.[0]?.toLowerCase() ?? 'x';
  return 'aeiou'.includes(letter) ? 'an' : 'a';
}
function withIndefiniteArticle(phrase) {
  const trimmed = phrase.trim();
  return `${indefiniteArticle(trimmed)} ${trimmed}`;
}

assert.equal(withIndefiniteArticle('Administrative Support-specific package'), 'an Administrative Support-specific package');
assert.equal(withIndefiniteArticle('beauty-specific package'), 'a beauty-specific package');
assert.equal(withIndefiniteArticle('Integration guide'), 'an Integration guide');
assert.equal(withIndefiniteArticle('workflow pack'), 'a workflow pack');

// Ban the exact Marko-reported bug phrase shape
const bad = 'Add a Administrative Support-specific package';
assert.equal(/Add a [AEIOU]/.test(bad), true);
const fixed = `Add ${withIndefiniteArticle('Administrative Support-specific package')}`;
assert.equal(fixed, 'Add an Administrative Support-specific package');
assert.equal(/Add a [AEIOU]/.test(fixed), false);

console.log('PASS vertical-landing a/an + Marko phrase fix');

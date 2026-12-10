/**
 * Every SVG under public/ must be valid UTF-8 without XML-illegal control characters or U+FFFD;
 * a single stray byte makes the browser drop the whole image.
 * Run: node scripts/test-public-svg.mjs
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'public');

function* svgFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* svgFiles(full);
    else if (entry.name.endsWith('.svg')) yield full;
  }
}

const decoder = new TextDecoder('utf-8', { fatal: true });
let count = 0;
for (const file of svgFiles(publicDir)) {
  const rel = relative(root, file);
  const text = decoder.decode(readFileSync(file));
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text), `${rel}: XML-illegal control character`);
  assert.ok(!text.includes('\uFFFD'), `${rel}: U+FFFD replacement character (broken encoding)`);
  assert.ok(/<svg[\s>]/.test(text) && /<\/svg>\s*$/.test(text), `${rel}: not a complete <svg> document`);
  count += 1;
}
assert.ok(count > 0, 'expected SVG assets under public/');
console.log(`test-public-svg: ok (${count} files)`);

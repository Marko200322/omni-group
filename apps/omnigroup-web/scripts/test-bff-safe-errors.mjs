/**
 * BFF must not echo upstream messages to clients in production-sensitive routes.
 * Run: node scripts/test-bff-safe-errors.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const mediaStack = readFileSync(
  join(root, 'src/app/api/atina/video-meetings/avatar/media-stack/route.ts'),
  'utf8',
);
assert.ok(
  mediaStack.includes('clientSafeBffError('),
  'media-stack route must use clientSafeBffError on failures',
);
assert.ok(
  !/error:\s*r\.message/.test(mediaStack),
  'media-stack route must not return r.message in JSON error field',
);

const adminPatch = readFileSync(join(root, 'src/lib/admin-enterprise-bff.ts'), 'utf8');
assert.ok(
  adminPatch.includes("process.env.NODE_ENV !== 'production'") &&
    /return NextResponse\.json\(success\)/.test(adminPatch),
  'admin enterprise PATCH must omit upstream message in production success responses',
);

const contact = readFileSync(join(root, 'src/app/api/contact/route.ts'), 'utf8');
assert.ok(
  contact.includes('AbortSignal.timeout(15_000)'),
  'contact Resend fetch must use a 15s timeout',
);

console.log('test-bff-safe-errors: ok');
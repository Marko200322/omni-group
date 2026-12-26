/**
 * Order intake + fulfillment alert guards:
 *  - package checkout needs an industry (no silent "Professional services" default),
 *  - failed / stuck fulfillment jobs are visible to the admin (nav badge + panel banner),
 *  - failed jobs never offer "Approve & release",
 *  - archived client sites drop out of the sitemap quickly.
 * Run: node scripts/test-order-intake-alerts.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const quote = read('src/components/platform/DeliverableQuotePanel.tsx');
assert.match(
  quote,
  /const industryMissing = !parseIndustryPackageId\(deliverableId\)\?\.industrySlug && !industryCategory;/,
  'checkout must know when no industry is locked or chosen',
);
assert.match(quote, /if \(industryMissing\) \{\s*setError\(/, 'startCheckout must stop without an industry');
assert.match(
  quote,
  /onClick=\{startCheckout\}\s*disabled=\{[^}]*\bindustryMissing\b[^}]*\}/,
  'checkout button must be disabled without an industry',
);
assert.match(quote, /emptyLabel="Choose your industry…"/, 'empty option must not read like a valid default');
assert.doesNotMatch(quote, /Standard \(typical SMB\)/);
assert.match(quote, /code === 'industry_required' \|\| code === 'industry_unknown'/, 'API industry refusal is explained');
const upstream = read('src/lib/checkout-upstream-error.ts');
assert.match(upstream, /new Set\(\['INDUSTRY_REQUIRED', 'INDUSTRY_UNKNOWN'\]\)/, 'BFF keeps the industry error code');

const panel = read('src/components/platform/AdminFulfillmentPanel.tsx');
assert.match(
  panel,
  /const canApprove = job\.status === 'completed' && job\.reviewStatus === 'pending_review';/,
  'failed jobs keep review_status pending_review and must not be approvable',
);
assert.match(panel, /\/api\/atina\/billing\/fulfillment\/jobs\/admin\/alerts/);
assert.match(panel, /data-testid="fulfillment-alert-banner"/);
assert.match(panel, /setStatusFilter\('failed'\)/);

const nav = read('src/lib/platform-nav.ts');
assert.match(nav, /badgeCount: fulfillmentAlerts/, 'Billing nav item carries the alert count');
const shell = read('src/components/platform/PlatformShell.tsx');
assert.equal((shell.match(/<NavBadge item=\{item\} \/>/g) ?? []).length, 2, 'badge in desktop and mobile nav');
assert.match(shell, /if \(!item\.badgeCount \|\| item\.badgeCount <= 0\) return null;/);

const pageData = read('src/lib/admin-page-data.ts');
assert.match(pageData, /'\/api\/v1\/billing\/fulfillment\/jobs\/admin\/alerts'/);
const admin = read('src/app/admin/AdminClient.tsx');
assert.match(admin, /fulfillmentAlerts: fulfillmentAlerts\?\.needsAttention \?\? 0/);

const route = read('src/app/api/atina/billing/fulfillment/jobs/admin/alerts/route.ts');
assert.match(route, /isAdminRole\(session\.user\.role\)/, 'alerts BFF route is admin-only');

const sitemap = read('src/app/sitemap.ts');
assert.match(sitemap, /client-sites\?limit=200`, \{[\s\S]*?revalidate: 300/, 'sitemap refreshes client sites within 5 min');

console.log('test-order-intake-alerts: ok');

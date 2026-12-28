/** Download job.json + text artifacts for 7 audited families (no checkout). */
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve('docs/evidence/_portfolio-full-20261025-gtm', '../../..');
const outDir = path.resolve('docs/evidence/_portfolio-full-20261025-gtm');
const cfgRaw = fs.readFileSync(path.join(repoRoot, 'deploy-secrets.local/deploy.config.json'), 'utf8');
const cfg = JSON.parse(cfgRaw.replace(/^\uFEFF/, ''));
const api = 'https://api.omnigrouptech.com';
const targets = new Set([
  'website-business',
  'website-ecommerce',
  'email-marketing',
  'reputation-management',
  'seo-audit',
  'audit',
  'setup-quick',
]);

const queue = JSON.parse(
  fs.readFileSync(path.join(outDir, 'queue.json'), 'utf8').replace(/^\uFEFF/, ''),
);

async function login() {
  const res = await fetch(`${api}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: cfg.adminEmail, password: cfg.adminPassword }),
  });
  const j = await res.json();
  const token = j?.data?.accessToken;
  if (!token) throw new Error('login failed');
  return token;
}

async function main() {
  const token = await login();
  const h = { Authorization: `Bearer ${token}` };
  for (const q of queue) {
    if (q.status !== 'confirmed' || !targets.has(q.id)) continue;
    const label = q.label;
    const payId = q.paymentId;
    const packDir = path.join(outDir, label);
    fs.mkdirSync(packDir, { recursive: true });
    const resp = await fetch(`${api}/api/v1/billing/fulfillment/jobs/${payId}`, { headers: h });
    const body = await resp.json();
    const job = body.data;
    fs.writeFileSync(path.join(packDir, 'job.json'), JSON.stringify(job, null, 2));
    for (const a of job.artifacts ?? []) {
      const name = a.filename || a.name;
      if (!name) continue;
      const isText =
        /\.(md|txt|json)$/i.test(name) ||
        /md|markdown|companion|json|sla/i.test(String(a.type ?? ''));
      if (!isText) continue;
      const safe = name.replace(/[^\w.-]+/g, '_');
      const url = `${api}/api/v1/billing/fulfillment/jobs/${payId}/artifacts/${encodeURIComponent(name)}`;
      const ar = await fetch(url, { headers: h });
      if (!ar.ok) {
        console.warn('fail', label, name, ar.status);
        continue;
      }
      fs.writeFileSync(path.join(packDir, safe), Buffer.from(await ar.arrayBuffer()));
    }
    console.log('ok', label, (job.artifacts ?? []).length);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

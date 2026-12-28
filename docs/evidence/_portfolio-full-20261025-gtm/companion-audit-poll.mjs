/**
 * Poll GTM portfolio dir for target package job.json folders; write COMPANION-CHECK.md
 */
import fs from 'node:fs';
import path from 'node:path';

const GTM = path.resolve('docs/evidence/_portfolio-full-20261025-gtm');
const FALLBACK = path.resolve('docs/evidence/_portfolio-multi-20261025-0013');
const FAMILIES = [
  'website-business',
  'website-ecommerce',
  'email-marketing',
  'reputation-management',
  'seo-audit',
  'audit',
  'setup-quick',
];

/** GTM queue labels (one canonical example per family) */
const GTM_LABELS = {
  'website-business': 'website-business__education',
  'website-ecommerce': 'website-ecommerce__ecommerce',
  'email-marketing': 'email-marketing__nonprofit',
  'reputation-management': 'reputation-management__home_services',
  'seo-audit': 'seo-audit__media',
  audit: 'audit__legal',
  'setup-quick': 'setup-quick__healthcare',
};

const NEEDS_SERVICE_COMPANION = new Set([
  'website-business',
  'website-ecommerce',
  'email-marketing',
  'reputation-management',
  'seo-audit',
  'audit',
]);

const NEEDS_KICKOFF = new Set([
  'website-business',
  'website-ecommerce',
  'email-marketing',
  'reputation-management',
]);

const NEEDS_SLA = new Set(['email-marketing', 'reputation-management']);

const NEEDS_SETUP_PACK = new Set(['setup-quick']);

const DELIVERABLE_MD = {
  audit: 'audit_report_md.md',
  'seo-audit': 'seo_audit_md.md',
  'website-business': 'site_delivery_pack_md.md',
  'website-ecommerce': 'site_delivery_pack_md.md',
  'email-marketing': 'email_marketing_md.md',
  'reputation-management': 'reputation_management_md.md',
};

function listDirs(root) {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

function filesInDir(root, folder) {
  const p = path.join(root, folder);
  if (!fs.existsSync(p)) return null;
  return fs.readdirSync(p).filter((f) => fs.statSync(path.join(p, f)).isFile());
}

function readJob(root, folder) {
  const p = path.join(root, folder, 'job.json');
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
}

function pickFolder(family, gtmDirs, fallbackDirs) {
  const label = GTM_LABELS[family];
  if (gtmDirs.includes(label) && fs.existsSync(path.join(GTM, label, 'job.json'))) {
    return { root: GTM, folder: label, source: 'gtm' };
  }
  const prefix = `${family}__`;
  const gtmMatch = gtmDirs.filter((d) => d.startsWith(prefix) && fs.existsSync(path.join(GTM, d, 'job.json')));
  if (gtmMatch.length) {
    return { root: GTM, folder: gtmMatch[0], source: 'gtm' };
  }
  const fb = fallbackDirs.filter((d) => d.startsWith(prefix) && fs.existsSync(path.join(FALLBACK, d, 'job.json')));
  fb.sort();
  if (fb.length) {
    return { root: FALLBACK, folder: fb[fb.length - 1], source: 'prior-multi-0013' };
  }
  return null;
}

function evaluate(family, root, folder) {
  const files = filesInDir(root, folder) ?? [];
  const job = readJob(root, folder);
  const notes = [];
  let pass = true;

  if (!job) {
    return { pass: false, files, job: null, notes: ['missing job.json'] };
  }

  const ops = job.opsEvidence ?? {};
  if (!ops.invoiceLinked || !ops.invoiceId) {
    pass = false;
    notes.push('invoice not linked in opsEvidence');
  }

  if (job.checklistPassed !== true) {
    pass = false;
    notes.push(`checklistPassed=${job.checklistPassed} failed=${JSON.stringify(job.checklistFailedIds ?? [])}`);
  }

  const companionFile = files.includes('commercial-delivery-pack.md');
  const deliverableMd = DELIVERABLE_MD[family];
  if (deliverableMd && !files.includes(deliverableMd)) {
    pass = false;
    notes.push(`missing deliverable md: ${deliverableMd}`);
  }

  if (NEEDS_SERVICE_COMPANION.has(family)) {
    if (!companionFile) {
      pass = false;
      notes.push('missing commercial-delivery-pack.md on disk');
    }
    if (ops.serviceCompanion !== true) {
      pass = false;
      notes.push(`opsEvidence.serviceCompanion=${ops.serviceCompanion}`);
    }
  }

  if (NEEDS_KICKOFF.has(family)) {
    if (!ops.kickoffTicketId) {
      pass = false;
      notes.push('missing kickoffTicketId');
    }
  }

  if (NEEDS_SLA.has(family)) {
    const sla = files.find((f) => f.includes('sla-onboarding'));
    if (!sla) {
      pass = false;
      notes.push('missing SLA/onboarding pack md');
    }
  }

  if (NEEDS_SETUP_PACK.has(family)) {
    if (!files.includes('setup_pack_md.md')) {
      pass = false;
      notes.push('missing setup_pack_md.md');
    }
    if (!files.includes('portal-modules.json')) {
      pass = false;
      notes.push('missing portal-modules.json');
    }
    if (!job.projectId) {
      pass = false;
      notes.push('missing projectId (setup product)');
    }
  }

  if (family === 'website-business' || family === 'website-ecommerce') {
    if (!job.publicUrl) {
      pass = false;
      notes.push('missing publicUrl (live site product)');
    }
    if (!job.projectId) {
      pass = false;
      notes.push('missing projectId');
    }
  }

  if (family === 'audit' || family === 'seo-audit') {
    if (!job.projectId) {
      pass = false;
      notes.push('missing projectId (audit workspace)');
    }
  }

  if (family === 'email-marketing' || family === 'reputation-management') {
    if (!job.projectId) {
      pass = false;
      notes.push('missing retainer projectId');
    }
  }

  const pdfTheater =
    files.length <= 2 &&
    files.every((f) => f === 'job.json' || f.endsWith('.pdf')) &&
    !companionFile;
  if (pdfTheater) {
    pass = false;
    notes.push('PDF-theater pattern: only job + pdf stubs');
  }

  if (pass && notes.length === 0) notes.push('SERVICE+DOCS OK');
  return { pass, files, job, notes };
}

function allGtmTargetsReady(gtmDirs) {
  return FAMILIES.every((f) => {
    const label = GTM_LABELS[f];
    return gtmDirs.includes(label) && fs.existsSync(path.join(GTM, label, 'job.json'));
  });
}

function buildReport(sourceNote) {
  const gtmDirs = listDirs(GTM);
  const fallbackDirs = listDirs(FALLBACK);
  const lines = [];
  lines.push('# COMPANION-CHECK — SERVICE+DOCS vs PDF theater');
  lines.push('');
  lines.push(`**Generated:** ${new Date().toISOString()}`);
  lines.push(`**Primary evidence:** \`${GTM}\``);
  lines.push(`**Fallback:** \`${FALLBACK}\``);
  if (sourceNote) lines.push(`**Note:** ${sourceNote}`);
  lines.push('');
  lines.push('## Pass / fail by package family');
  lines.push('');
  lines.push('| Family | Verdict | Source folder |');
  lines.push('|--------|---------|---------------|');

  const results = {};
  for (const family of FAMILIES) {
    const pick = pickFolder(family, gtmDirs, fallbackDirs);
    if (!pick) {
      results[family] = { pass: false, pick: null };
      lines.push(`| ${family} | **FAIL** | (no folder) |`);
      continue;
    }
    const ev = evaluate(family, pick.root, pick.folder);
    results[family] = { pass: ev.pass, pick, ev };
    const src =
      pick.source === 'gtm' ? 'GTM run' : 'from prior evidence (_portfolio-multi-20261025-0013)';
    lines.push(
      `| ${family} | **${ev.pass ? 'PASS' : 'FAIL'}** | \`${pick.folder}\` (${src}) |`,
    );
  }

  lines.push('');
  lines.push('## Per-folder artifact lists');
  lines.push('');

  for (const family of FAMILIES) {
    const r = results[family];
    lines.push(`### ${family}`);
    if (!r.pick) {
      lines.push('_No evidence folder found._');
      lines.push('');
      continue;
    }
    const { root, folder, source } = r.pick;
    const ev = r.ev;
    lines.push(`- **Path:** \`${path.join(root, folder)}\``);
    lines.push(`- **Provenance:** ${source === 'gtm' ? 'live GTM portfolio' : 'from prior evidence'}`);
    lines.push(`- **Checks:** ${ev.notes.join('; ')}`);
    if (ev.job?.opsEvidence) {
      const o = ev.job.opsEvidence;
      lines.push(
        `- **Commercial:** invoice \`${o.invoiceNumber ?? '?'}\` linked=${o.invoiceLinked}; serviceCompanion=${o.serviceCompanion}; kickoff=${o.kickoffTicketId ?? 'null'}`,
      );
    }
    if (ev.job) {
      lines.push(
        `- **Product/service:** projectId=${ev.job.projectId ?? 'null'}; publicUrl=${ev.job.publicUrl ?? 'null'}; checklistPassed=${ev.job.checklistPassed}`,
      );
    }
    lines.push('- **Files:**');
    for (const f of ev.files.sort()) {
      lines.push(`  - \`${f}\``);
    }
    lines.push('');
  }

  lines.push('## Multi-0013 coverage (all examples for audited families)');
  lines.push('');
  for (const family of FAMILIES) {
    const prefix = `${family}__`;
    const folders = fallbackDirs.filter((d) => d.startsWith(prefix)).sort();
    lines.push(`### ${family} (${folders.length} folders in multi-0013)`);
    for (const folder of folders) {
      const files = filesInDir(FALLBACK, folder) ?? [];
      const job = readJob(FALLBACK, folder);
      const companion = files.includes('commercial-delivery-pack.md');
      const sc = job?.opsEvidence?.serviceCompanion;
      const ko = job?.opsEvidence?.kickoffTicketId ? 'kickoff✓' : 'kickoff✗';
      const inv = job?.opsEvidence?.invoiceLinked ? 'inv✓' : 'inv✗';
      lines.push(
        `- \`${folder}\`: ${files.filter((f) => f !== 'job.json').join(', ') || '(empty)'} | ${inv} companion=${sc} ${ko}`,
      );
    }
    lines.push('');
  }

  const allPass = FAMILIES.every((f) => results[f].pass);
  lines.push('## Overall');
  lines.push('');
  lines.push(allPass ? '**ALL FAMILIES PASS** (canonical example each).' : '**SOME FAMILIES FAIL** — see tables above.');
  lines.push('');

  fs.writeFileSync(path.join(GTM, 'COMPANION-CHECK.md'), lines.join('\n'), 'utf8');
  return { allPass, results, gtmDirs };
}

const maxMs = 40 * 60 * 1000;
const intervalMs = 90 * 1000;
const start = Date.now();
let lastNote = '';

while (Date.now() - start < maxMs) {
  const gtmDirs = listDirs(GTM);
  const ready = allGtmTargetsReady(gtmDirs);
  if (ready) {
    lastNote = 'All 7 GTM queue labels have job.json; audit used live GTM folders.';
    break;
  }
  const pending = FAMILIES.filter((f) => !gtmDirs.includes(GTM_LABELS[f])).map((f) => GTM_LABELS[f]);
  const waiting = FAMILIES.filter(
    (f) => gtmDirs.includes(GTM_LABELS[f]) && !fs.existsSync(path.join(GTM, GTM_LABELS[f], 'job.json')),
  ).map((f) => GTM_LABELS[f]);
  fs.writeFileSync(
    path.join(GTM, 'STATUS.md'),
    `# Portfolio run status (companion audit poll)\n\n**Updated:** ${new Date().toISOString()}\n\nWaiting for GTM job.json: ${[...pending, ...waiting].join(', ') || '(none)'}\n\nElapsed: ${Math.round((Date.now() - start) / 1000)}s\n`,
    'utf8',
  );
  if (Date.now() - start + intervalMs >= maxMs) break;
  await new Promise((r) => setTimeout(r, intervalMs));
}

const gtmDirs = listDirs(GTM);
if (!allGtmTargetsReady(gtmDirs)) {
  lastNote =
    'GTM run incomplete after poll window; canonical rows use GTM where present, else **from prior evidence** (_portfolio-multi-20261025-0013).';
}

const { allPass, results } = buildReport(lastNote);
console.log(JSON.stringify({ allPass, families: Object.fromEntries(FAMILIES.map((f) => [f, results[f].pass])) }));

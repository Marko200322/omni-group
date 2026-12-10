const BASE = "https://omnigrouptech.com";
const routes = [
  "/",
  "/pricing",
  "/products",
  "/solutions",
  "/services",
  "/status",
  "/contact",
  "/login",
  "/register",
  "/legal/terms",
  "/legal/privacy",
  "/legal/cookies",
  "/legal/impressum",
  "/legal/refund",
];
const TIMEOUT = 60_000;

async function fetchOne(path, attempt) {
  const url = BASE + path;
  const t0 = Date.now();
  try {
    const c = new AbortController();
    const tid = setTimeout(() => c.abort(), TIMEOUT);
    const r = await fetch(url, {
      redirect: "follow",
      signal: c.signal,
      headers: { "User-Agent": "gtm-web-smoke/20261025" },
    });
    clearTimeout(tid);
    const ms = Date.now() - t0;
    return { path, status: r.status, ms, attempt, error: null };
  } catch (e) {
    const ms = Date.now() - t0;
    const isTimeout =
      e.name === "AbortError" || /timeout|aborted/i.test(String(e.message || e));
    return {
      path,
      status: null,
      ms,
      attempt,
      error: isTimeout ? "TIMEOUT" : String(e.message || e).slice(0, 120),
    };
  }
}

async function fetchWithRetry(path) {
  let r = await fetchOne(path, 1);
  if (r.error === "TIMEOUT") r = await fetchOne(path, 2);
  return r;
}

function discoverSolutionPaths(html) {
  const slugs = new Set();
  const re = /href=["'](\/solutions\/[^"'#?]+)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null) slugs.add(m[1]);
  const all = [...slugs];
  const deep = all.filter((s) => {
    const rest = s.replace(/^\/solutions\/?/, "");
    return rest.length > 0 && rest !== "";
  });
  const picks = (deep.length ? deep : all).slice(0, 3);
  if (picks.length >= 3) return picks;
  const known = [
    "/solutions/healthcare",
    "/solutions/finance",
    "/solutions/retail",
    "/solutions/legal",
    "/solutions/construction",
  ];
  const out = [...picks];
  for (const k of known) {
    if (out.length >= 3) break;
    if (!out.includes(k)) out.push(k);
  }
  return out.slice(0, 3);
}

const critical = [];
for (const p of routes) {
  critical.push(await fetchWithRetry(p));
}

let discovered = [];
let niche = [];
try {
  const r = await fetch(BASE + "/solutions", {
    headers: { "User-Agent": "gtm-web-smoke/20261025" },
  });
  const html = await r.text();
  discovered = discoverSolutionPaths(html);
  for (const p of discovered) {
    niche.push({ ...(await fetchWithRetry(p)), kind: "niche" });
  }
} catch {
  for (const p of ["/solutions/healthcare", "/solutions/finance", "/solutions/retail"]) {
    niche.push({ ...(await fetchWithRetry(p)), kind: "niche" });
  }
}

const hasBad = [...critical, ...niche].some(
  (x) => x.error === "TIMEOUT" || (x.status != null && x.status >= 500),
);
const criticalOk = critical.every((x) => x.status === 200 && !x.error);
const verdict = criticalOk && !hasBad ? "WEB_OK" : "WEB_DEGRADED";

const out = {
  base: BASE,
  at: new Date().toISOString(),
  timeoutMs: TIMEOUT,
  discoveredNiche: discovered,
  critical,
  niche,
  verdict,
};
console.log(JSON.stringify(out, null, 2));

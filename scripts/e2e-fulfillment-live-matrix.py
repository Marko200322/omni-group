#!/usr/bin/env python3
"""Live package x industry matrix through the web BFF, with artifact CONTENT checks.

For every industry SKU (`base__industry`, 23 x 50 = 1,150) a per-industry client with a unique company name
checks out by bank transfer with buyer billing details, marks the transfer sent, the admin confirms, and the
automated fulfillment must finish with a passing checklist. Every artifact is downloaded and its text
(PDF via pdftotext, tar.gz members, markdown/json/html) is scanned for:
  placeholders / lorem / TODO, leaked internals (paths, stack traces, secrets), Serbian copy in English docs,
  missing client or industry, other clients' names (cross-tenant leak), and the invoice / price binding.
Published sites (publicUrl) are fetched and their same-site links probed.

Requires: omnigroup-web (:3010) + Atina API with RATE_LIMIT_DISABLED=true and manual payments configured,
`pdftotext` (poppler-utils).

  python3 scripts/e2e-fulfillment-live-matrix.py --industries healthcare retail --workers 4 --out /tmp/matrix
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import importlib.util
import io
import json
import re
import subprocess
import sys
import tarfile
import threading
import time
import uuid
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, urljoin, urlparse

import requests

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("e2e_all", HERE / "e2e-fulfillment-all-packages.py")
e2e = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(e2e)  # type: ignore[union-attr]

PLACEHOLDER_PATTERNS = {
    "lorem": re.compile(r"lorem ipsum|dolor sit amet", re.I),
    "todo": re.compile(r"\b(TODO|FIXME|TBD)\b"),
    "template_braces": re.compile(r"\{\{[^}]*\}\}|\$\{[^}]*\}"),
    "bracket_placeholder": re.compile(r"\[(?:client|company|your|insert|name|industry|placeholder)[^\]]{0,30}\]", re.I),
    "undefined_nan": re.compile(r"\bundefined\b|\bNaN\b|\[object Object\]"),
    "sample_names": re.compile(r"\bAcme\b|John Doe|Jane Doe|Your Company Name", re.I),
}
LEAK_PATTERNS = {
    "fs_path": re.compile(r"/agent/repos|/home/ubuntu|/var/lib/omni|[A-Z]:\\\\Users|storagePath"),
    "stack_trace": re.compile(r"at \w+ \(/|Traceback \(most recent|TypeError:|ReferenceError:"),
    "secret_shape": re.compile(r"sk_(live|test)_[A-Za-z0-9]{6,}|re_[A-Za-z0-9]{20,}|BEGIN (RSA )?PRIVATE KEY"),
    "internal_note": re.compile(r"internal note|do not share|admin-only|\(admin only\)|not for client(?!-facing)", re.I),
}
SERBIAN_WORDS = re.compile(
    r"\b(Poštovani|uplat[aeiu]|podešavanj[ae]|nakon|preduzeć[ae]|faktur[ae]|Uključi|klijent[a-z]*|"
    r"mesečn[a-z]+|usluga|dokument[a-z]*\s+je)\b",
    re.I,
)
SERBIAN_ALLOWED_CONTEXT = re.compile(r"Promet usluga nije oporeziv|Zakona o porezu", re.I)


def pdf_text(data: bytes) -> str:
    proc = subprocess.run(["pdftotext", "-layout", "-", "-"], input=data, capture_output=True, timeout=60)
    return proc.stdout.decode("utf-8", "replace")


def artifact_text(name: str, data: bytes) -> str:
    low = name.lower()
    if low.endswith(".pdf"):
        return pdf_text(data)
    if low.endswith((".tar.gz", ".tgz")):
        parts = []
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
            for m in tar.getmembers():
                if m.isfile() and m.size < 400_000 and not m.name.endswith((".png", ".jpg", ".ico", ".woff2")):
                    f = tar.extractfile(m)
                    if f:
                        parts.append(f"\n=== {m.name}\n" + f.read().decode("utf-8", "replace"))
        return "".join(parts)
    if low.endswith(".zip"):
        parts = []
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for n in z.namelist():
                if not n.endswith("/") and z.getinfo(n).file_size < 400_000:
                    parts.append(f"\n=== {n}\n" + z.read(n).decode("utf-8", "replace"))
        return "".join(parts)
    return data.decode("utf-8", "replace")


class _Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[str] = []
        self.text: list[str] = []
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self._skip += 1
        if tag == "a":
            href = dict(attrs).get("href")
            if href:
                self.links.append(href)

    def handle_endtag(self, tag):
        if tag in ("script", "style") and self._skip:
            self._skip -= 1

    def handle_data(self, data):
        if not self._skip:
            self.text.append(data)


def scan_text(text: str, *, company: str, industry: str, other_companies: list[str], english: bool = True) -> list[str]:
    issues = []
    for key, pat in {**PLACEHOLDER_PATTERNS, **LEAK_PATTERNS}.items():
        m = pat.search(text)
        if m:
            issues.append(f"{key}:{m.group(0)[:40]!r}")
    if english:
        stripped = SERBIAN_ALLOWED_CONTEXT.sub("", text)
        m = SERBIAN_WORDS.search(stripped)
        if m:
            issues.append(f"serbian:{m.group(0)!r}")
    for other in other_companies:
        if other in text:
            issues.append(f"other_client_leak:{other}")
            break
    return issues


def industry_tokens(slug: str) -> list[str]:
    words = [w for w in re.split(r"[_\-]", slug) if len(w) >= 3]
    return [w[:5].lower() for w in words] or [slug.lower()]


class Ctx:
    def __init__(self, web: str, admin: requests.Session, out: Path, companies: dict[str, str]):
        self.web = web
        self.admin = admin
        self.out = out
        self.companies = companies
        self.lock = threading.Lock()


def register(web: str, company: str, tag: str) -> tuple[requests.Session, str]:
    email = f"fulfillment-{tag}-{uuid.uuid4().hex[:6]}@example.com"
    s = requests.Session()
    res = e2e.call(s, "POST", f"{web}/api/auth/register", "register",
                   {"name": f"{company} Owner", "email": email, "password": "FtClient!2026", "company": company,
                    "country": "US", "acceptB2bTerms": True})
    if res.get("ok") is not True:
        raise RuntimeError(f"register failed: {json.dumps(res)[:200]}")
    return e2e.login(web, email, "FtClient!2026"), email


def run_sku(ctx: Ctx, client: requests.Session, sku: dict, save_raw: bool) -> dict:
    web, industry, company = ctx.web, sku["ind"], ctx.companies[sku["ind"]]
    started = time.time()
    body = {
        "deliverableId": sku["id"],
        "paymentProvider": "manual",
        "buyerCompany": company,
        "buyerVatId": "DE123456789",
        "buyerBillingAddress": "Teststrasse 1, 10115 Berlin, DE",
    }
    dco = e2e.call(client, "POST", f"{web}/api/atina/payments/manual/deliverable-checkout", "checkout", body)
    data = dco["data"]
    pid = data["paymentId"]
    amount = data.get("amount")
    e2e.call(client, "POST", f"{web}/api/atina/payments/manual/mark-sent/{pid}", "mark-sent", {})
    e2e.call(ctx.admin, "POST", f"{web}/api/atina/payments/manual/confirm/{pid}", "confirm", {})
    job = None
    deadline = time.time() + 300
    while time.time() < deadline:
        time.sleep(2)
        job = e2e.call(client, "GET", f"{web}/api/atina/billing/fulfillment/jobs/{pid}", "job").get("data")
        if job and job.get("status") in ("completed", "failed"):
            break
    if not job or job.get("status") != "completed":
        raise RuntimeError(f"fulfillment status={job and job.get('status')} error={job and job.get('error')}")
    gate, score = e2e.quality_gate(web, job)
    if job.get("reviewStatus") == "pending_review":
        e2e.call(ctx.admin, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{pid}/approve", "approve", {})
        job = e2e.call(client, "GET", f"{web}/api/atina/billing/fulfillment/jobs/{pid}", "job").get("data")
    if not job.get("clientVisible"):
        raise RuntimeError("not client-visible after release")

    others = [c for ind, c in ctx.companies.items() if ind != industry]
    issues: list[str] = []
    files = []
    alltext = []
    raw_dir = ctx.out / "raw" / sku["id"]
    for a in job.get("artifacts") or []:
        name = a["filename"]
        r = client.get(f"{web}/api/atina/billing/fulfillment/jobs/{pid}/artifacts/{quote(name)}", timeout=120)
        if r.status_code != 200 or not r.content:
            issues.append(f"download_http_{r.status_code}:{name}")
            continue
        if name.lower().endswith(".pdf") and not r.content.startswith(b"%PDF"):
            issues.append(f"not_pdf:{name}")
        try:
            text = artifact_text(name, r.content)
        except Exception as exc:  # noqa: BLE001
            issues.append(f"unreadable:{name}:{exc}")
            continue
        if len(text.strip()) < 200:
            issues.append(f"near_empty:{name}:{len(text.strip())}")
        for i in scan_text(text, company=company, industry=industry, other_companies=others):
            issues.append(f"{name}:{i}")
        alltext.append(text)
        files.append({"filename": name, "bytes": len(r.content), "chars": len(text)})
        if save_raw:
            raw_dir.mkdir(parents=True, exist_ok=True)
            (raw_dir / name).write_bytes(r.content)
            (raw_dir / f"{name}.txt").write_text(text, encoding="utf-8")

    blob = "\n".join(alltext)
    if company not in blob:
        issues.append("client_company_missing_in_artifacts")
    if not any(t in blob.lower() for t in industry_tokens(industry)):
        issues.append("industry_missing_in_artifacts")

    site = None
    if job.get("publicUrl"):
        site = probe_site(web, job["publicUrl"], company, others)
        issues += [f"site:{i}" for i in site["issues"]]

    inv = check_invoice(web, client, pid, amount, company)
    issues += [f"invoice:{i}" for i in inv["issues"]]

    return {
        "sku": sku["id"], "base": sku["base"], "industry": industry, "paymentId": pid, "amount": amount,
        "listPriceEur": data.get("listPriceEur"), "anchor": sku["anchor"], "gate": gate, "score": score,
        "reviewStatus": job.get("reviewStatus"), "files": files, "publicUrl": job.get("publicUrl"),
        "site": site, "invoice": inv, "issues": issues, "seconds": round(time.time() - started, 1),
        "result": "PASS" if not issues else "WARN",
    }


def probe_site(web: str, public_url: str, company: str, others: list[str]) -> dict:
    url = public_url if public_url.startswith("http") else f"{web}{public_url}"
    r = requests.get(url, timeout=60)
    out = {"url": url, "status": r.status_code, "issues": [], "links": 0, "brokenLinks": []}
    if r.status_code != 200:
        out["issues"].append(f"http_{r.status_code}")
        return out
    p = _Links()
    p.feed(r.text)
    text = " ".join(p.text)
    for i in scan_text(text, company=company, industry="", other_companies=others):
        out["issues"].append(i)
    if company not in r.text:
        out["issues"].append("company_missing_on_site")
    base = urlparse(url)
    seen = set()
    for href in p.links:
        if href.startswith(("mailto:", "tel:", "#", "javascript:")):
            continue
        full = urljoin(url, href)
        pu = urlparse(full)
        if pu.netloc != base.netloc or full in seen:
            continue
        seen.add(full)
        try:
            lr = requests.get(full, timeout=30, allow_redirects=True)
            if lr.status_code >= 400:
                out["brokenLinks"].append(f"{pu.path}:{lr.status_code}")
        except requests.RequestException as exc:
            out["brokenLinks"].append(f"{pu.path}:{type(exc).__name__}")
    out["links"] = len(seen)
    if out["brokenLinks"]:
        out["issues"].append(f"broken_links:{out['brokenLinks'][:5]}")
    return out


def check_invoice(web: str, client: requests.Session, payment_id: str, amount, company: str) -> dict:
    out: dict = {"issues": []}
    r = client.get(f"{web}/api/atina/billing/invoices", timeout=60, headers={"Accept": "application/json"})
    try:
        payload = r.json()
    except ValueError:
        out["issues"].append(f"list_http_{r.status_code}")
        return out
    items = payload.get("data")
    if isinstance(items, dict):
        items = items.get("invoices") or items.get("items") or items.get("data") or []
    mine = [i for i in items or [] if i.get("payment_id") == payment_id]
    out["count"] = len(mine)
    if len(mine) != 1:
        out["issues"].append(f"invoice_count_{len(mine)}")
        return out
    inv = mine[0]
    total = float(inv.get("total_amount") or inv.get("amount") or 0)
    out["number"] = inv.get("invoice_number")
    out["total"] = total
    if amount is not None and abs(total - float(amount)) > 0.01:
        out["issues"].append(f"total_{total}_vs_charged_{amount}")
    html = client.get(f"{web}/api/atina/billing/invoices/{inv['id']}", timeout=60, headers={"Accept": "text/html"})
    out["htmlStatus"] = html.status_code
    if html.status_code != 200:
        out["issues"].append(f"html_http_{html.status_code}")
        return out
    for needle, label in ((company, "buyer_company"), ("DE123456789", "buyer_vat_id"),
                          ("Reverse charge", "reverse_charge_note"), ("100000001", "supplier_tax_id")):
        if needle not in html.text:
            out["issues"].append(f"html_missing_{label}")
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--skus", required=True, help="JSON list of {id, base, ind, anchor} (listFullPackageCatalog)")
    ap.add_argument("--industries", nargs="*", default=[])
    ap.add_argument("--bases", nargs="*", default=[])
    ap.add_argument("--web-base", default="http://127.0.0.1:3010")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--save-raw-industries", nargs="*", default=[], help="industries whose raw artifacts are kept")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    skus = json.loads(Path(args.skus).read_text())
    if args.industries:
        skus = [s for s in skus if s["ind"] in args.industries]
    if args.bases:
        skus = [s for s in skus if s["base"] in args.bases]
    web = args.web_base.rstrip("/")
    industries = sorted({s["ind"] for s in skus})
    companies = {ind: f"Zq{ind.replace('_', ' ').replace('-', ' ').title().replace(' ', '')}{uuid.uuid4().hex[:4]} GmbH"
                 for ind in industries}
    admin = e2e.login(web, *e2e.admin_credentials())
    ctx = Ctx(web, admin, out, companies)
    results: list[dict] = []
    res_path = out / "results.jsonl"

    def run_industry(ind: str) -> None:
        try:
            client, _ = register(web, companies[ind], ind.replace("_", "-")[:12])
        except Exception as exc:  # noqa: BLE001
            for s in [s for s in skus if s["ind"] == ind]:
                record({"sku": s["id"], "base": s["base"], "industry": ind, "result": "FAIL", "error": f"register: {exc}"})
            return
        for s in [s for s in skus if s["ind"] == ind]:
            try:
                rec = run_sku(ctx, client, s, save_raw=ind in args.save_raw_industries)
            except Exception as exc:  # noqa: BLE001
                rec = {"sku": s["id"], "base": s["base"], "industry": ind, "result": "FAIL", "error": str(exc)[:400]}
            record(rec)

    def record(rec: dict) -> None:
        with ctx.lock:
            results.append(rec)
            with res_path.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(rec) + "\n")
            print(f"[{len(results)}/{len(skus)}] {rec['sku']:<44} {rec['result']}"
                  + (f" {rec.get('error')}" if rec.get("error") else "")
                  + (f" issues={rec['issues'][:4]}" if rec.get("issues") else ""), flush=True)

    with cf.ThreadPoolExecutor(max_workers=args.workers) as pool:
        list(pool.map(run_industry, industries))

    counts = {k: sum(r["result"] == k for r in results) for k in ("PASS", "WARN", "FAIL")}
    print(f"\nlive-matrix: {len(results)} cells  {counts}")
    (out / "summary.json").write_text(json.dumps({"counts": counts, "companies": companies}, indent=2))
    return 1 if counts["FAIL"] else 0


if __name__ == "__main__":
    sys.exit(main())

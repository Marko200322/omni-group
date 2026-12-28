#!/usr/bin/env python3
"""E2E: every self-serve deliverable package through the web BFF, as a real client would.

Cross-platform counterpart of e2e-fulfillment-all-packages.ps1 (Linux / CI / Cloud Agent).
Flow per package:
  fresh client registers (+ immediate login) -> manual (IBAN) checkout -> client marks transfer sent
  -> admin confirms payment -> automated fulfillment -> quality checklist must pass
  -> admin QA release when REQUIRE_QA is on -> client downloads every artifact (PDF magic checked).

Expects omnigroup-web (:3010) and Atina API (:3000) already running; it does not restart them.
Run Atina with RATE_LIMIT_DISABLED=true or a full run will be throttled.
Package ids default to the web deliverable catalog (apps/omnigroup-web/src/lib/deliverable-catalog.ts).

Examples:
  python3 scripts/e2e-fulfillment-all-packages.py
  python3 scripts/e2e-fulfillment-all-packages.py --ids setup-quick landing
  python3 scripts/e2e-fulfillment-all-packages.py --skip-slow --json-out /tmp/e2e.json
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
import uuid
from pathlib import Path
from urllib.parse import quote, urlparse

import requests

CSRF_COOKIE = "og_csrf"
CSRF_HEADER = "x-csrf-token"
# Keep in sync with apps/omnigroup-web/src/lib/bff-csrf.ts CSRF_EXEMPT_PATHS
CSRF_EXEMPT_PATHS = {
    "/api/auth/login",
    "/api/auth/login/2fa",
    "/api/auth/register",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/auth/demo",
    "/api/auth/oauth/providers",
    "/api/contact",
    "/api/atina/billing/quote",
    "/api/atina/billing/quotes",
}

REPO_ROOT = Path(__file__).resolve().parent.parent
WEB_CATALOG = REPO_ROOT / "apps" / "omnigroup-web" / "src" / "lib" / "deliverable-catalog.ts"
SLOW_PREFIXES = ("website-", "white-label-setup", "custom-software", "setup-custom", "bundle-", "vertical-package")


def catalog_ids() -> list[str]:
    text = WEB_CATALOG.read_text(encoding="utf-8")
    return re.findall(r"\{\s*id:\s*'([^']+)'", text)


def admin_credentials() -> tuple[str, str]:
    email = os.environ.get("ADMIN_EMAIL", "admin@atina.io")
    password = os.environ.get("ADMIN_PASSWORD", "Admin@123456")
    creds_file = REPO_ROOT / "atina-platform" / "atina" / "ADMIN-CREDENTIALS.local.txt"
    if creds_file.exists():
        for line in creds_file.read_text(encoding="utf-8").splitlines():
            m = re.match(r"^ADMIN_(EMAIL|PASSWORD)=(.+)$", line)
            if m and m.group(1) == "EMAIL":
                email = m.group(2).strip()
            elif m:
                password = m.group(2).strip()
    docker_atina = REPO_ROOT / "atina-platform" / "atina" / ".env.docker.prod"
    if docker_atina.exists():
        for line in docker_atina.read_text(encoding="utf-8").splitlines():
            m = re.match(r"^ADMIN_(EMAIL|PASSWORD)=(.*)$", line)
            if m and m.group(1) == "EMAIL" and m.group(2).strip():
                candidate = m.group(2).strip()
                # Zod rejects admin@localhost; prepare-docker-prod uses admin@atina.io
                if "@" in candidate and not candidate.endswith("@localhost"):
                    email = candidate
            elif m and m.group(2).strip():
                password = m.group(2).strip()
    return email, password


def admin_totp_code() -> str:
    """Current TOTP for seeded admin (docker DB + Atina encrypt helper)."""
    atina_root = REPO_ROOT / "atina-platform" / "atina"
    env_path = atina_root / ".env.docker.prod"
    env = os.environ.copy()
    for line in env_path.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, _, v = line.partition("=")
            env.setdefault(k.strip(), v.strip())
    secret_enc = subprocess.check_output(
        [
            "sudo",
            "docker",
            "compose",
            "-f",
            str(REPO_ROOT / "docker-compose.prod.yml"),
            "--env-file",
            str(REPO_ROOT / ".env.docker.prod"),
            "exec",
            "-T",
            "postgres",
            "psql",
            "-U",
            "atina_user",
            "-d",
            "atina_saas_db",
            "-tAc",
            "SELECT metadata->'twoFactor'->>'secretEnc' FROM users WHERE email='admin@atina.io' LIMIT 1;",
        ],
        text=True,
    ).strip()
    if not secret_enc:
        raise RuntimeError("admin TOTP secretEnc missing — enroll 2FA first")
    script = f"""
import {{ decryptTotpSecret }} from './src/modules/auth/lib/totp-secret';
import {{ generateTotpCode }} from './src/modules/auth/lib/totp';
const secret = decryptTotpSecret({json.dumps(secret_enc)});
process.stdout.write(generateTotpCode(secret));
"""
    return subprocess.check_output(
        ["npx", "tsx", "-e", script],
        cwd=atina_root,
        env=env,
        text=True,
    ).strip()


def bootstrap_csrf(session: requests.Session, web: str) -> None:
    """Production BFF sets og_csrf on first HTML GET; mutating /api/* needs x-csrf-token + Origin."""
    session.get(f"{web}/", timeout=120)


def bff_request_headers(session: requests.Session, web: str, method: str, url: str) -> dict[str, str]:
    headers: dict[str, str] = {"Origin": web}
    if method in ("GET", "HEAD"):
        return headers
    path = urlparse(url).path
    if path in CSRF_EXEMPT_PATHS:
        return headers
    token = session.cookies.get(CSRF_COOKIE)
    if token:
        headers[CSRF_HEADER] = token
    return headers


def call(session: requests.Session, method: str, url: str, label: str, body: dict | None = None,
         attempts: int = 4) -> dict:
    for attempt in range(1, attempts + 1):
        headers = bff_request_headers(session, urlparse(url).scheme + "://" + urlparse(url).netloc, method, url)
        r = session.request(method, url, json=body, headers=headers, timeout=180)
        if r.status_code == 429 and attempt < attempts:
            wait = int(r.headers.get("Retry-After") or 15 * attempt)
            print(f"  {label}: 429, retry in {wait}s")
            time.sleep(wait)
            continue
        try:
            data = r.json()
        except ValueError:
            raise RuntimeError(f"{label}: HTTP {r.status_code} non-JSON response: {r.text[:200]}")
        if r.status_code >= 400:
            raise RuntimeError(f"{label}: HTTP {r.status_code} {json.dumps(data)[:300]}")
        return data
    raise RuntimeError(f"{label}: rate limited after {attempts} attempts")


def login(web: str, email: str, password: str) -> requests.Session:
    s = requests.Session()
    bootstrap_csrf(s, web)
    res = call(s, "POST", f"{web}/api/auth/login", f"login {email}", {"email": email, "password": password})
    if res.get("requiresTwoFactor") and res.get("challengeToken"):
        code = admin_totp_code()
        res = call(
            s,
            "POST",
            f"{web}/api/auth/login/2fa",
            f"login 2fa {email}",
            {"challengeToken": res["challengeToken"], "code": code},
        )
    if res.get("ok") is not True:
        raise RuntimeError(f"login failed for {email}: {json.dumps(res)[:200]}")
    bootstrap_csrf(s, web)
    return s


def register_client(web: str) -> tuple[requests.Session, str]:
    email = f"e2e-client-{uuid.uuid4().hex[:8]}@example.com"
    password = "E2eClient!2026"
    s = requests.Session()
    bootstrap_csrf(s, web)
    res = call(s, "POST", f"{web}/api/auth/register", "register",
               {"name": "E2E Client", "email": email, "password": password, "company": "E2E Client d.o.o.",
                "country": "RS", "vatId": "123456789", "acceptB2bTerms": True})
    if res.get("ok") is not True:
        raise RuntimeError(f"register failed: {json.dumps(res)[:200]}")
    # Same-second login used to collide on refresh_tokens.token_hash (HTTP 500).
    return login(web, email, password), email


def quality_gate(web: str, job: dict) -> tuple[str, object]:
    if job.get("checklistPassed") is not None:
        if job.get("checklistScore") is None:
            raise RuntimeError("checklistPassed set but checklistScore missing — refusing fake PASS")
        if not job["checklistPassed"]:
            raise RuntimeError(f"Checklist failed ({job['checklistScore']}pct): {job.get('checklistFailedIds')}")
        return "checklist", job["checklistScore"]
    if job.get("documentSubstanceOk") is True:
        return "documentSubstanceOk", (job.get("documentQuality") or {}).get("totalBodyChars")
    if job.get("publicUrl"):
        url = job["publicUrl"] if job["publicUrl"].startswith("http") else f"{web}{job['publicUrl']}"
        live = requests.get(url, timeout=60)
        if live.status_code != 200:
            raise RuntimeError(f"Live publicUrl HTTP {live.status_code}")
        return "livePublicUrl", "live200"
    raise RuntimeError("No quality evidence (checklist/substance/publicUrl) — refusing fake PASS")


def download_artifacts(web: str, client: requests.Session, payment_id: str, artifacts: list[dict]) -> list[dict]:
    if not artifacts:
        raise RuntimeError("Completed job has no artifacts to download")
    out = []
    for a in artifacts:
        name = a["filename"]
        r = client.get(f"{web}/api/atina/billing/fulfillment/jobs/{payment_id}/artifacts/{quote(name)}", timeout=120)
        if r.status_code != 200 or not r.content:
            raise RuntimeError(f"artifact {name}: HTTP {r.status_code} ({len(r.content)} bytes) {r.text[:160]}")
        if name.lower().endswith(".pdf") and not r.content.startswith(b"%PDF"):
            raise RuntimeError(f"artifact {name}: not a PDF (starts {r.content[:8]!r})")
        out.append({"filename": name, "bytes": len(r.content)})
    return out


def run_package(web: str, client: requests.Session, admin: requests.Session, deliverable_id: str,
                industry: str, poll_sec: int) -> dict:
    dco = call(client, "POST", f"{web}/api/atina/payments/manual/deliverable-checkout", f"checkout-{deliverable_id}",
               {"deliverableId": deliverable_id, "industryCategory": industry, "paymentProvider": "manual"})
    if not dco.get("ok"):
        raise RuntimeError(f"checkout failed: {json.dumps(dco)[:300]}")
    data = dco["data"]
    payment_id = data["paymentId"]
    amount = data.get("amount") or data.get("amountEur") or (data.get("payment") or {}).get("amount")

    call(client, "POST", f"{web}/api/atina/payments/manual/mark-sent/{payment_id}", f"mark-sent-{deliverable_id}", {})
    call(admin, "POST", f"{web}/api/atina/payments/manual/confirm/{payment_id}", f"confirm-{deliverable_id}", {})

    deadline = time.time() + poll_sec
    job = None
    while time.time() < deadline:
        time.sleep(3)
        job = call(client, "GET", f"{web}/api/atina/billing/fulfillment/jobs/{payment_id}", f"job-{deliverable_id}").get("data")
        if job and job.get("status") in ("completed", "failed"):
            break
    if not job:
        raise RuntimeError("No fulfillment job")
    if job["status"] == "failed":
        raise RuntimeError(f"Fulfillment failed: {job.get('error')}")
    if job["status"] != "completed":
        raise RuntimeError(f"Timeout - status={job['status']}")

    gate, score = quality_gate(web, job)

    if job.get("reviewStatus") == "pending_review":
        call(admin, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{payment_id}/approve", f"approve-{deliverable_id}", {})
        job = call(client, "GET", f"{web}/api/atina/billing/fulfillment/jobs/{payment_id}", f"job-{deliverable_id}").get("data")
    if not job.get("clientVisible"):
        raise RuntimeError(f"Job not client-visible after release (reviewStatus={job.get('reviewStatus')})")

    downloads = download_artifacts(web, client, payment_id, job.get("artifacts") or [])
    return {
        "paymentId": payment_id,
        "amount": amount,
        "status": job["status"],
        "reviewStatus": job.get("reviewStatus"),
        "gate": gate,
        "score": score,
        "artifacts": len(downloads),
        "downloadedBytes": sum(d["bytes"] for d in downloads),
        "artifactFiles": [d["filename"] for d in downloads],
        "publicUrl": job.get("publicUrl"),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ids", nargs="*", default=[], help="deliverable ids (default: whole web catalog)")
    ap.add_argument("--web-base", default="http://127.0.0.1:3010")
    ap.add_argument("--industry", default="marketing")
    ap.add_argument("--skip-slow", action="store_true")
    ap.add_argument("--poll-sec", type=int, default=120)
    ap.add_argument("--slow-poll-sec", type=int, default=300)
    ap.add_argument("--pause-sec", type=int, default=1, help="pause between packages")
    ap.add_argument("--json-out", help="write per-package results as JSON")
    args = ap.parse_args()

    web = args.web_base.rstrip("/")
    ids = args.ids or catalog_ids()
    if args.skip_slow:
        ids = [i for i in ids if not i.startswith(SLOW_PREFIXES)]

    admin = login(web, *admin_credentials())
    client, client_email = register_client(web)

    print("== E2E fulfillment all packages ==")
    print(f"  Packages: {len(ids)}  Industry: {args.industry}  Client: {client_email}")
    results = []
    for deliverable_id in ids:
        print(f"\n-- {deliverable_id} --", flush=True)
        started = time.time()
        poll = args.slow_poll_sec if deliverable_id.startswith(SLOW_PREFIXES) else args.poll_sec
        try:
            res = run_package(web, client, admin, deliverable_id, args.industry, poll)
            res.update(deliverableId=deliverable_id, result="PASS", seconds=round(time.time() - started, 1))
            print(f"  PASS amount={res['amount']} gate={res['gate']} score={res['score']} review={res['reviewStatus']} "
                  f"downloaded={res['artifacts']} files/{res['downloadedBytes']}B ({res['seconds']}s)", flush=True)
        except Exception as exc:  # noqa: BLE001 — report and continue with the next package
            res = {"deliverableId": deliverable_id, "result": "FAIL", "error": str(exc),
                   "seconds": round(time.time() - started, 1)}
            print(f"  FAIL {exc}", flush=True)
        results.append(res)
        time.sleep(args.pause_sec)

    passed = sum(r["result"] == "PASS" for r in results)
    failed = len(results) - passed
    print(f"\ne2e-fulfillment-all-packages: {passed} passed, {failed} failed")
    for r in results:
        print(f"  {r['deliverableId']:<24} {r['result']:<5} amount={r.get('amount')} gate={r.get('gate')} "
              f"score={r.get('score')} files={r.get('artifacts')}" + (f" error={r['error']}" if r.get("error") else ""))
    if args.json_out:
        Path(args.json_out).write_text(json.dumps(results, indent=2), encoding="utf-8")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""QA gate + recovery E2E through the web BFF against an Atina started with DELIVERABLE_FULFILLMENT_REQUIRE_QA=true.

1. QA gate: a completed delivery stays hidden from the client until the admin approves it.
2. Reject & regenerate: admin notes trigger attempt 2, which returns to QA; approve releases it.
3. Handler failure: with the artifact store broken the job fails; admin retry recovers once the store is back.
4. Stuck job: a job left 'running' by a dead process is retryable after the stale window, a fresh one is not.
5. Retry on a completed job is refused.

--artifact-root must be the `data/client-deliverables` dir of THAT Atina instance (cwd-relative), and
--psql a psql command line for the shared database (used to age a job's updated_at).

  python3 scripts/e2e-fulfillment-qa-recovery.py --web-base http://127.0.0.1:3410 \
      --artifact-root atina-platform/atina/data/client-deliverables \
      --psql "psql -h localhost -U atina_user atina_saas_db"
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote

import requests

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("e2e_all", HERE / "e2e-fulfillment-all-packages.py")
e2e = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(e2e)  # type: ignore[union-attr]


def raw(s: requests.Session, method: str, url: str, body: dict | None = None) -> tuple[int, dict]:
    r = s.request(method, url, json=body, timeout=120)
    try:
        return r.status_code, r.json()
    except ValueError:
        return r.status_code, {"text": r.text[:200]}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--web-base", required=True)
    ap.add_argument("--artifact-root", required=True)
    ap.add_argument("--psql", required=True)
    ap.add_argument("--json-out")
    args = ap.parse_args()
    web = args.web_base.rstrip("/")
    store = Path(args.artifact_root)
    checks: list[dict] = []

    def check(name: str, ok: bool, detail: object = None) -> None:
        checks.append({"check": name, "result": "PASS" if ok else "FAIL", "detail": detail})
        print(f"{'PASS' if ok else 'FAIL'}  {name}: {json.dumps(detail, default=str)[:260]}", flush=True)

    def sql(statement: str) -> str:
        cmd = shlex.split(args.psql) + ["-tAc", statement]
        return subprocess.run(cmd, capture_output=True, text=True, check=True,
                              env={**os.environ, "PGPASSWORD": os.environ.get("PGPASSWORD", "atina_password")}).stdout.strip()

    admin = e2e.login(web, *e2e.admin_credentials())
    client, _ = e2e.register_client(web)

    def job_of(pid: str) -> dict:
        return (raw(client, "GET", f"{web}/api/atina/billing/fulfillment/jobs/{pid}")[1].get("data")) or {}

    def wait(pid: str, pred, timeout: int = 180) -> dict:
        deadline = time.time() + timeout
        job: dict = {}
        while time.time() < deadline:
            time.sleep(2)
            job = job_of(pid)
            if pred(job):
                return job
        return job

    def buy(deliverable_id: str) -> str:
        d = e2e.call(client, "POST", f"{web}/api/atina/payments/manual/deliverable-checkout", "checkout",
                     {"deliverableId": deliverable_id, "industryCategory": "legal", "paymentProvider": "manual"})["data"]
        e2e.call(client, "POST", f"{web}/api/atina/payments/manual/mark-sent/{d['paymentId']}", "mark-sent", {})
        e2e.call(admin, "POST", f"{web}/api/atina/payments/manual/confirm/{d['paymentId']}", "confirm", {})
        return d["paymentId"]

    def attempt(job: dict) -> int | None:
        return ((job.get("fulfillmentMeta") or {}).get("attemptNumber")
                or ((job.get("result") or {}).get("fulfillmentMeta") or {}).get("attemptNumber"))

    # 1. QA gate
    pid = buy("audit")
    job = wait(pid, lambda j: j.get("status") in ("completed", "failed"))
    check("qa_gate_pending_review", job.get("status") == "completed" and job.get("reviewStatus") == "pending_review",
          {"status": job.get("status"), "review": job.get("reviewStatus")})
    check("qa_gate_hidden_from_client", job.get("clientVisible") is False, {"clientVisible": job.get("clientVisible")})
    names = [a["filename"] for a in job.get("artifacts") or []]
    if names:
        r = client.get(f"{web}/api/atina/billing/fulfillment/jobs/{pid}/artifacts/{quote(names[0])}", timeout=60)
        check("qa_gate_download_blocked", r.status_code >= 400, {"status": r.status_code})
    else:
        check("qa_gate_artifacts_withheld_in_listing", True, {"artifacts": 0})
    code, _ = raw(client, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{pid}/approve", {})
    check("client_cannot_approve", code in (401, 403), {"status": code})

    # 2. Reject & regenerate, then approve
    code, body = raw(admin, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{pid}/reject",
                     {"notes": "Add a section on GDPR data retention for legal clients."})
    check("admin_reject_accepted", code == 200, {"status": code, "body": body})
    notes = sql(f"SELECT review_notes FROM deliverable_fulfillment_jobs WHERE payment_id = '{pid}'")
    job = wait(pid, lambda j: j.get("status") == "completed" and j.get("reviewStatus") == "pending_review"
               and (sql(f"SELECT result->'fulfillmentMeta'->>'attemptNumber' FROM deliverable_fulfillment_jobs WHERE payment_id = '{pid}'") or "1") != "1")
    att = sql(f"SELECT result->'fulfillmentMeta'->>'attemptNumber' FROM deliverable_fulfillment_jobs WHERE payment_id = '{pid}'")
    check("reject_regenerates_attempt_2", job.get("reviewStatus") == "pending_review" and att == "2",
          {"attempt": att, "review": job.get("reviewStatus"), "notesStored": bool(notes)})
    code, _ = raw(admin, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{pid}/approve", {})
    job = job_of(pid)
    check("approve_releases_to_client", code == 200 and job.get("clientVisible") is True,
          {"status": code, "clientVisible": job.get("clientVisible")})
    ok_downloads = all(client.get(f"{web}/api/atina/billing/fulfillment/jobs/{pid}/artifacts/{quote(a['filename'])}",
                                  timeout=60).status_code == 200 for a in job.get("artifacts") or [])
    check("approved_artifacts_downloadable", ok_downloads and bool(job.get("artifacts")), {"n": len(job.get("artifacts") or [])})
    code, _ = raw(admin, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{pid}/retry", {})
    check("retry_completed_job_refused", code == 404, {"status": code})

    # 3. Handler failure -> retry
    backup = store.with_name(store.name + ".bak")
    if store.exists():
        store.rename(backup)
    store.write_text("artifact store deliberately broken by e2e")
    try:
        fpid = buy("seo-audit")
        job = wait(fpid, lambda j: j.get("status") in ("completed", "failed"))
        check("handler_failure_marks_failed", job.get("status") == "failed", {"status": job.get("status"), "error": (job.get("error") or "")[:120]})
        code, body = raw(admin, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{fpid}/retry", {})
        job = wait(fpid, lambda j: j.get("status") in ("completed", "failed") and j.get("updatedAt") != None, timeout=60)
        check("retry_while_broken_fails_again", code == 200 and job.get("status") == "failed", {"status": code, "job": job.get("status")})
    finally:
        store.unlink()
        if backup.exists():
            backup.rename(store)
    code, body = raw(admin, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{fpid}/retry", {})
    job = wait(fpid, lambda j: j.get("status") == "completed")
    check("retry_after_fix_completes", code == 200 and job.get("status") == "completed" and job.get("reviewStatus") == "pending_review",
          {"status": code, "job": job.get("status"), "review": job.get("reviewStatus")})

    # 4. Stuck running job
    spid = buy("sales-enablement")
    wait(spid, lambda j: j.get("status") == "completed")
    sql(f"UPDATE deliverable_fulfillment_jobs SET status = 'running', updated_at = NOW() WHERE payment_id = '{spid}'")
    code, _ = raw(admin, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{spid}/retry", {})
    check("retry_fresh_running_refused", code == 404, {"status": code})
    sql(f"UPDATE deliverable_fulfillment_jobs SET updated_at = NOW() - INTERVAL '20 minutes' WHERE payment_id = '{spid}'")
    code, _ = raw(admin, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{spid}/retry", {})
    job = wait(spid, lambda j: j.get("status") == "completed")
    check("retry_stale_running_recovers", code == 200 and job.get("status") == "completed", {"status": code, "job": job.get("status")})

    code, _ = raw(client, "POST", f"{web}/api/atina/billing/fulfillment/jobs/{spid}/retry", {})
    check("client_cannot_retry", code in (401, 403), {"status": code})

    failed = [c for c in checks if c["result"] == "FAIL"]
    print(f"\nqa-recovery: {len(checks) - len(failed)} passed, {len(failed)} failed")
    if args.json_out:
        Path(args.json_out).write_text(json.dumps(checks, indent=2, default=str))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

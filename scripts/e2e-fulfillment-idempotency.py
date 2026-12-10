#!/usr/bin/env python3
"""Idempotency / edge probes for deliverable checkout -> confirm -> fulfillment (web BFF).

Checks: concurrent double admin confirm yields exactly one invoice + one fulfillment job; a repeated confirm is
rejected; double checkout creates independent pending payments; a client cannot confirm their own payment;
mark-sent by another client is refused; confirming a cancelled/unknown payment fails cleanly.

  python3 scripts/e2e-fulfillment-idempotency.py --json-out /tmp/idem.json
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import importlib.util
import json
import sys
import time
import uuid
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("e2e_all", HERE / "e2e-fulfillment-all-packages.py")
e2e = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(e2e)  # type: ignore[union-attr]


def raw(session: requests.Session, method: str, url: str, body: dict | None = None) -> tuple[int, dict]:
    r = session.request(method, url, json=body, timeout=120)
    try:
        return r.status_code, r.json()
    except ValueError:
        return r.status_code, {"text": r.text[:200]}


def invoices_for(web: str, client: requests.Session, payment_id: str) -> list[dict]:
    _, payload = raw(client, "GET", f"{web}/api/atina/billing/invoices")
    items = payload.get("data")
    if isinstance(items, dict):
        items = items.get("invoices") or items.get("items") or items.get("data") or []
    return [i for i in items or [] if i.get("payment_id") == payment_id]


def wait_job(web: str, client: requests.Session, payment_id: str, timeout: int = 120) -> dict | None:
    deadline = time.time() + timeout
    job = None
    while time.time() < deadline:
        time.sleep(2)
        _, payload = raw(client, "GET", f"{web}/api/atina/billing/fulfillment/jobs/{payment_id}")
        job = payload.get("data")
        if job and job.get("status") in ("completed", "failed"):
            return job
    return job


def checkout(web: str, client: requests.Session, deliverable_id: str = "audit") -> dict:
    return e2e.call(client, "POST", f"{web}/api/atina/payments/manual/deliverable-checkout", "checkout",
                    {"deliverableId": deliverable_id, "industryCategory": "retail", "paymentProvider": "manual"})["data"]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--web-base", default="http://127.0.0.1:3010")
    ap.add_argument("--json-out")
    args = ap.parse_args()
    web = args.web_base.rstrip("/")
    admin = e2e.login(web, *e2e.admin_credentials())
    checks: list[dict] = []

    def check(name: str, ok: bool, detail: object) -> None:
        checks.append({"check": name, "result": "PASS" if ok else "FAIL", "detail": detail})
        print(f"{'PASS' if ok else 'FAIL'}  {name}: {json.dumps(detail)[:300]}", flush=True)

    client, _ = e2e.register_client(web)
    other, _ = e2e.register_client(web)

    # 1. Concurrent double confirm.
    pay = checkout(web, client)
    pid = pay["paymentId"]
    e2e.call(client, "POST", f"{web}/api/atina/payments/manual/mark-sent/{pid}", "mark-sent", {})
    with cf.ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(raw, admin, "POST", f"{web}/api/atina/payments/manual/confirm/{pid}", {})
                   for _ in range(4)]
        statuses = sorted(f.result()[0] for f in futures)
    job = wait_job(web, client, pid)
    time.sleep(3)
    invs = invoices_for(web, client, pid)
    check("concurrent_confirm_single_success", statuses.count(200) == 1, statuses)
    check("concurrent_confirm_single_invoice", len(invs) == 1, [i.get("invoice_number") for i in invs])
    check("concurrent_confirm_job_completed", bool(job and job.get("status") == "completed"), job and job.get("status"))

    # 2. Repeated confirm after completion.
    code, body = raw(admin, "POST", f"{web}/api/atina/payments/manual/confirm/{pid}", {})
    check("repeat_confirm_rejected", code >= 400, {"status": code, "body": body})
    check("repeat_confirm_no_new_invoice", len(invoices_for(web, client, pid)) == 1, None)

    # 3. Double checkout -> two independent pending payments, nothing charged twice.
    a = checkout(web, client, "seo-audit")
    b = checkout(web, client, "seo-audit")
    check("double_checkout_distinct_payments", a["paymentId"] != b["paymentId"] and a["reference"] != b["reference"],
          {"a": a["paymentId"][:8], "b": b["paymentId"][:8]})

    # 4. Client cannot confirm their own payment.
    code, body = raw(client, "POST", f"{web}/api/atina/payments/manual/confirm/{a['paymentId']}", {})
    check("client_cannot_confirm", code in (401, 403), {"status": code})

    # 5. Other client cannot mark-sent / read job / download artifacts of someone else.
    code, _ = raw(other, "POST", f"{web}/api/atina/payments/manual/mark-sent/{a['paymentId']}", {})
    check("other_client_mark_sent_refused", code >= 400, {"status": code})
    code, body = raw(other, "GET", f"{web}/api/atina/billing/fulfillment/jobs/{pid}")
    check("other_client_job_hidden", code >= 400 or not body.get("data"), {"status": code})
    if job and job.get("artifacts"):
        name = job["artifacts"][0]["filename"]
        r = other.get(f"{web}/api/atina/billing/fulfillment/jobs/{pid}/artifacts/{name}", timeout=60)
        check("other_client_artifact_refused", r.status_code >= 400, {"status": r.status_code})

    # 6. Confirm unknown payment id.
    code, _ = raw(admin, "POST", f"{web}/api/atina/payments/manual/confirm/{uuid.uuid4()}", {})
    check("confirm_unknown_404", code == 404, {"status": code})

    # 7. Confirm without client mark-sent (admin sees money arrive first) still works exactly once.
    c = checkout(web, client, "sales-enablement")
    code, _ = raw(admin, "POST", f"{web}/api/atina/payments/manual/confirm/{c['paymentId']}", {})
    cj = wait_job(web, client, c["paymentId"])
    check("confirm_without_mark_sent", code == 200 and bool(cj and cj.get("status") == "completed"),
          {"status": code, "job": cj and cj.get("status")})

    # 8. Mark-sent after completion is refused (no state regression).
    code, _ = raw(client, "POST", f"{web}/api/atina/payments/manual/mark-sent/{pid}", {})
    check("mark_sent_after_completed_refused", code >= 400, {"status": code})

    failed = [c for c in checks if c["result"] == "FAIL"]
    print(f"\nidempotency: {len(checks) - len(failed)} passed, {len(failed)} failed")
    if args.json_out:
        Path(args.json_out).write_text(json.dumps(checks, indent=2))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

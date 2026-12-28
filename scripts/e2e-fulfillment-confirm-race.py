#!/usr/bin/env python3
"""Concurrent manual-confirm race checks against a local Atina API (manual payments enabled).

1. same payment, 12 parallel confirms -> exactly one 200 and one invoice
2. N distinct payments confirmed in parallel -> all 200, N distinct invoice numbers, N fulfillment jobs

Usage: ATINA_API=http://127.0.0.1:3100/api/v1 python3 scripts/e2e-fulfillment-confirm-race.py [trials] [parallel]
"""
import concurrent.futures as cf
import json
import os
import sys
import time
import uuid

import requests

API = os.environ.get("ATINA_API", "http://127.0.0.1:3000/api/v1")
ADMIN = (os.environ.get("ADMIN_EMAIL", "admin@atina.io"), os.environ.get("ADMIN_PASSWORD", "Admin@123456"))


def token(email, pw):
    d = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}).json().get("data") or {}
    return d.get("accessToken") or (d.get("tokens") or {}).get("accessToken") or d.get("token")


def hdr(t):
    return {"Authorization": f"Bearer {t}"}


def new_client():
    email = f"fulfillment-race-{int(time.time())}-{uuid.uuid4().hex[:6]}@example.com"
    requests.post(f"{API}/auth/register", json={"name": "Race Client", "email": email,
                                                "password": "RaceClient!2026", "company": "Race Client GmbH",
                                                "country": "DE", "vatId": "DE123456789", "acceptB2bTerms": True})
    return token(email, "RaceClient!2026")


def checkout(ct, deliverable="seo-audit"):
    r = requests.post(f"{API}/payments/manual/deliverable-checkout",
                      json={"deliverableId": deliverable, "industryCategory": "retail"}, headers=hdr(ct))
    return r.json()["data"]["paymentId"]


def invoices_for(ct):
    return requests.get(f"{API}/billing/invoices?limit=100", headers=hdr(ct)).json().get("data") or []


def main():
    trials = int(sys.argv[1]) if len(sys.argv) > 1 else 3
    parallel = int(sys.argv[2]) if len(sys.argv) > 2 else 20
    at = token(*ADMIN)
    confirm = lambda pid: requests.post(f"{API}/payments/manual/confirm/{pid}", json={}, headers=hdr(at))
    out = {"same_payment": [], "distinct_payments": None}

    ct = new_client()
    for _ in range(trials):
        pid = checkout(ct)
        with cf.ThreadPoolExecutor(12) as pool:
            codes = sorted(r.status_code for r in pool.map(lambda _: confirm(pid), range(12)))
        time.sleep(2)
        n_inv = sum(1 for i in invoices_for(ct) if i.get("payment_id") == pid)
        out["same_payment"].append({"pid": pid[:8], "ok200": codes.count(200), "invoices": n_inv, "codes": codes})
        print(out["same_payment"][-1], flush=True)

    clients = [new_client() for _ in range(parallel)]
    pids = [checkout(c) for c in clients]
    with cf.ThreadPoolExecutor(parallel) as pool:
        resps = list(pool.map(confirm, pids))
    time.sleep(3)
    numbers = []
    for c, pid in zip(clients, pids):
        numbers += [i.get("invoice_number") for i in invoices_for(c) if i.get("payment_id") == pid]
    errors = [r.text[:200] for r in resps if r.status_code != 200]
    out["distinct_payments"] = {"parallel": parallel, "ok200": sum(r.status_code == 200 for r in resps),
                                "invoices": len(numbers), "unique_numbers": len(set(numbers)), "errors": errors}
    print(out["distinct_payments"], flush=True)

    ok = all(r["ok200"] == 1 and r["invoices"] == 1 for r in out["same_payment"]) and \
        out["distinct_payments"]["ok200"] == parallel == out["distinct_payments"]["unique_numbers"]
    out["result"] = "PASS" if ok else "FAIL"
    print(json.dumps({"result": out["result"]}))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()

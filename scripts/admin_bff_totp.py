#!/usr/bin/env python3
"""Print current admin TOTP code for docker prod E2E (reads DB + Atina decrypt)."""
from __future__ import annotations

import importlib.util
from pathlib import Path

e2e = Path(__file__).resolve().parent / "e2e-fulfillment-all-packages.py"
spec = importlib.util.spec_from_file_location("e2e_fulfillment", e2e)
mod = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(mod)
print(mod.admin_totp_code())
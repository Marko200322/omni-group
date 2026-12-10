#!/usr/bin/env python3
"""Soft-home: sync OAuth bridge secret + expose reset token for email-less soft testing."""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path("/opt/omni-group")


def set_kv(path: Path, key: str, value: str) -> None:
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    pattern = re.compile(rf"^{re.escape(key)}=.*$", re.M)
    line = f"{key}={value}"
    if pattern.search(text):
        text = pattern.sub(line, text)
    else:
        text = text.rstrip() + f"\n\n{line}\n"
    path.write_text(text, encoding="utf-8")
    print(f"set {key} -> {path}")


def main() -> None:
    atina = ROOT / "atina-platform/atina/.env.vps.prod"
    m = re.search(r"^JWT_SECRET=(.+)$", atina.read_text(encoding="utf-8"), re.M)
    if not m or not m.group(1).strip():
        raise SystemExit("JWT_SECRET missing in atina .env.vps.prod")
    secret = m.group(1).strip()

    for path in (
        ROOT / "apps/omnigroup-web/.env.vps.production",
        ROOT / "apps/omnigroup-web/.env.production",
    ):
        set_kv(path, "OAUTH_BRIDGE_SECRET", secret)

    for path in (
        ROOT / "atina-platform/atina/.env.vps.prod",
        ROOT / "atina-platform/atina/.env.docker.prod",
    ):
        set_kv(path, "AUTH_EXPOSE_RESET_TOKEN", "true")


if __name__ == "__main__":
    main()

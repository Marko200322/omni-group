"""Pack repo with Python tarfile (Windows tar crashes) and upload to staging VPS."""
from __future__ import annotations

import os
import subprocess
import tarfile
from pathlib import Path

REPO = Path(r"C:\dev\omni group")
PACK_DIR = Path(r"C:\dev\.omni-deploy-pack")
PACK_DIR.mkdir(parents=True, exist_ok=True)
TAR_PATH = PACK_DIR / "omni-staging.tar.gz"
KEY = REPO / "deploy-secrets.local" / "id_ed25519_omni_vps"
HOST = "164.68.127.15"
REMOTE = "/opt/omni-group"
REMOTE_TAR = "/tmp/omni-staging.tar.gz"

INCLUDE_TOP = [
    "docker-compose.prod.yml",
    "infra",
    "scripts",
    "atina-platform/atina",
    "apps/omnigroup-web",
]

EXCLUDE_DIR_NAMES = {
    "node_modules",
    ".git",
    ".next",
    "dist",
    "coverage",
    ".npm-cache",
    "__pycache__",
    ".turbo",
}
# Runtime on VPS only — not module source trees named .../data/*.ts
RUNTIME_DATA_PREFIXES = (
    Path("atina-platform/atina/data"),
)
EXCLUDE_SUFFIXES = {".log", ".pyc"}


def should_skip(rel: Path) -> bool:
    for prefix in RUNTIME_DATA_PREFIXES:
        try:
            rel.relative_to(prefix)
            return True
        except ValueError:
            pass
    parts = set(rel.parts)
    if parts & EXCLUDE_DIR_NAMES:
        return True
    if rel.suffix.lower() in EXCLUDE_SUFFIXES:
        return True
    name = rel.name
    if name.startswith("_tmp") and "evidence" in rel.parts:
        return True
    if name in {".env.docker.prod", ".env.vps.prod", ".env.production", ".env.vps.production"}:
        return True
    return False


def pack() -> None:
    if TAR_PATH.exists():
        TAR_PATH.unlink()
    count = 0
    with tarfile.open(TAR_PATH, "w:gz", compresslevel=6) as tar:
        for top in INCLUDE_TOP:
            src = REPO / top
            if not src.exists():
                print("MISSING", top)
                continue
            if src.is_file():
                tar.add(src, arcname=top.replace("\\", "/"))
                count += 1
                continue
            for path in src.rglob("*"):
                if path.is_dir():
                    continue
                rel = path.relative_to(REPO)
                if should_skip(rel):
                    continue
                tar.add(path, arcname=str(rel).replace("\\", "/"))
                count += 1
                if count % 2000 == 0:
                    print("packed", count, flush=True)
    mb = TAR_PATH.stat().st_size / (1024 * 1024)
    print(f"PACK_OK files={count} size_mb={mb:.1f}", flush=True)


def scp_and_extract() -> None:
    key = str(KEY)
    scp = [
        "scp",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=accept-new",
        "-i",
        key,
        str(TAR_PATH),
        f"root@{HOST}:{REMOTE_TAR}",
    ]
    print("SCP...", flush=True)
    subprocess.check_call(scp)
    remote = f"""
set -e
mkdir -p {REMOTE}
tar --warning=no-unknown-keyword --overwrite -xzf {REMOTE_TAR} -C {REMOTE}
rm -f {REMOTE_TAR}
# env files from laptop prep (uploaded separately if present)
test -f {REMOTE}/scripts/deploy-to-vps.ps1 || test -f {REMOTE}/docker-compose.prod.yml
echo EXTRACT_OK
ls -la {REMOTE} | head -20
"""
    ssh = [
        "ssh",
        "-o",
        "BatchMode=yes",
        "-i",
        key,
        f"root@{HOST}",
        remote,
    ]
    print("EXTRACT...", flush=True)
    subprocess.check_call(ssh)


if __name__ == "__main__":
    os.chdir(REPO)
    pack()
    scp_and_extract()
    print("UPLOAD_DONE", flush=True)

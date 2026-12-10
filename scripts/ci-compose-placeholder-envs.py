#!/usr/bin/env python3
"""CI only: create placeholder files for every `env_file` referenced by the given compose files.

Real env files hold secrets and are not in git, so `docker compose config` in CI would fail with
"env file ... not found". For each missing file this copies `<file>.example` when it exists, otherwise
creates an empty file. Existing files are never touched. Never run this on a server: a missing
production env file must keep failing there.

Usage: python3 scripts/ci-compose-placeholder-envs.py docker-compose.prod.yml [more.yml ...]
"""
from __future__ import annotations

import re
import shutil
import sys
from pathlib import Path

ITEM = re.compile(r"^\s*-\s*(?:path:\s*)?(.+?)\s*$")
INLINE = re.compile(r"^(\s*)env_file:\s*(.*?)\s*$")


def unquote(value: str) -> str:
    value = value.split(" #", 1)[0].strip()
    return value[1:-1] if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"" else value


def env_files(compose: Path) -> list[str]:
    found: list[str] = []
    lines = compose.read_text(encoding="utf-8").splitlines()
    i = 0
    while i < len(lines):
        m = INLINE.match(lines[i])
        i += 1
        if not m:
            continue
        indent, rest = len(m.group(1)), m.group(2)
        if rest.startswith("["):
            found += [unquote(p) for p in rest.strip("[]").split(",") if p.strip()]
        elif rest and not rest.startswith("#"):
            found.append(unquote(rest))
        else:
            while i < len(lines):
                line = lines[i]
                if not line.strip() or line.strip().startswith("#"):
                    i += 1
                    continue
                if len(line) - len(line.lstrip()) <= indent:
                    break
                item = ITEM.match(line)
                if item:
                    found.append(unquote(item.group(1)))
                i += 1
    keys = sum(1 for line in lines if INLINE.match(line))
    if keys and not found:
        raise SystemExit(f"{compose}: has env_file keys but no paths were parsed — update this script")
    return found


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    for name in argv:
        compose = Path(name).resolve()
        for rel in env_files(compose):
            if "$" in rel:
                raise SystemExit(f"{compose}: interpolated env_file path not supported: {rel}")
            target = (compose.parent / rel).resolve()
            if target.exists():
                print(f"exists       {target}")
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            example = target.with_name(target.name + ".example")
            if example.exists():
                shutil.copyfile(example, target)
                print(f"from example {target}")
            else:
                target.touch()
                print(f"empty        {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

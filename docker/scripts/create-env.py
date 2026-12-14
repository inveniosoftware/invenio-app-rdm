#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Create local .env files from the .env.example templates.

Fills the empty secret fields with random values. Existing .env files are
never overwritten. Run from the repository root:

    python3 docker/scripts/create-env.py
"""

import secrets
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SECRET_KEYS = {"INVENIO_SECRET_KEY", "POSTGRES_PASSWORD", "RABBITMQ_DEFAULT_PASS"}


def render(example: Path) -> str:
    lines = []
    for line in example.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep and key.strip() in SECRET_KEYS and not value.strip():
            line = f"{key}={secrets.token_urlsafe(32)}"
        lines.append(line)
    return "\n".join(lines) + "\n"


def main() -> int:
    for component in ("backend", "frontend"):
        example = ROOT / "docker" / component / ".env.example"
        target = example.with_name(".env")
        if target.exists():
            print(f"skip: {target.relative_to(ROOT)} already exists")
            continue
        target.write_text(render(example), encoding="utf-8")
        target.chmod(0o600)
        print(f"created: {target.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

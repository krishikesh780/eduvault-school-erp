"""Fail when a top-level requirement is missing from the pinned lock.

`requirements.txt` is the input list a human edits; `requirements.lock.txt` is
what the production image installs. They drifted twice already (`qrcode` and
then `pymupdf` were in one and not the other), and each time the failure only
appeared at runtime in a deployed image.

Usage:
    python scripts/check_lock.py
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REQUIREMENTS = BACKEND_DIR / "requirements.txt"
LOCK = BACKEND_DIR / "requirements.lock.txt"

_NAME = re.compile(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)")


def canonical(name: str) -> str:
    """PEP 503 normalisation, so `pdfminer.six` == `pdfminer-six`."""
    return re.sub(r"[-_.]+", "-", name).strip().lower()


def names_from(path: Path) -> dict[str, str]:
    """Map canonical name -> original spelling, skipping comments/options."""
    found: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if not line or line.startswith("-"):
            continue
        match = _NAME.match(line)
        if match:
            name = match.group(1)
            found[canonical(name)] = name
    return found


def main() -> int:
    for path in (REQUIREMENTS, LOCK):
        if not path.exists():
            print(f"missing file: {path}", file=sys.stderr)
            return 1

    wanted = names_from(REQUIREMENTS)
    locked = names_from(LOCK)
    missing = sorted(name for key, name in wanted.items() if key not in locked)

    if not missing:
        print(f"lock OK — all {len(wanted)} requirements pinned ({len(locked)} packages locked)")
        return 0

    print("lock drift — present in requirements.txt but NOT in requirements.lock.txt:", file=sys.stderr)
    for name in missing:
        print(f"  {name}", file=sys.stderr)
    print(
        "\nAdd a matching `name==version` pin to backend/requirements.lock.txt "
        "(and to requirements-dev.txt only when it is test-only).",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())

"""Local dev entrypoint.

A dev server must never silently serve a throwaway database. Running the test
suite exports `DATABASE_URL=sqlite:///./_pytest_plugins.db`; if that variable
survives into the shell that starts the server, every login fails with
"Invalid email or password." against an empty file. This guard turns that silent
trap into a hard, explicit stop.
"""

from __future__ import annotations

import os
import sys

SCRATCH_MARKERS = ("_pytest", "_prodtmp", "_tmp", "test_", "_scratch")
# Set this only when you really mean to serve a scratch file (never for a demo).
ALLOW_SCRATCH_DB = "ALLOW_SCRATCH_DB"


def _resolved_database_url() -> str:
    from app.core.config import get_settings

    return str(get_settings().DATABASE_URL or "")


def _is_scratch_sqlite(url: str) -> bool:
    if not url.startswith("sqlite"):
        return False
    name = url.rsplit("/", 1)[-1].strip().lower()
    return any(marker in name for marker in SCRATCH_MARKERS)


def describe_backend(url: str) -> str:
    """One line for the console: which database this process actually uses."""
    if not url.startswith("sqlite"):
        try:
            from sqlalchemy.engine import make_url

            parsed = make_url(url)
            return f"{parsed.get_backend_name()} {parsed.host or ''}/{parsed.database or ''}".strip()
        except Exception:  # noqa: BLE001 - diagnostics only
            return url.split("@")[-1]
    return f"sqlite {url.rsplit('/', 1)[-1]}"


def _abort(message: str) -> None:
    banner = "=" * 78
    print(f"\n{banner}\nDATABASE GUARD: {message}\n{banner}\n", file=sys.stderr)
    raise SystemExit(2)


def main() -> None:
    url = _resolved_database_url()
    if _is_scratch_sqlite(url) and os.environ.get(ALLOW_SCRATCH_DB) != "1":
        _abort(
            "refusing to start on a scratch SQLite file "
            f"({url.rsplit('/', 1)[-1]}).\n"
            "A test DATABASE_URL has leaked into this shell.\n\n"
            "Fix it in this window, then start again:\n"
            "  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue\n"
            "  python run.py\n\n"
            f"To serve a scratch file on purpose (never for a demo), set {ALLOW_SCRATCH_DB}=1."
        )
    print(f"[db] backend: {describe_backend(url)}", flush=True)

    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8020, reload=False)


if __name__ == "__main__":
    main()

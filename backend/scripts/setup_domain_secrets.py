"""Create the optional domain-automation secrets in Google Secret Manager.

Nothing secret lives in this repo: the values are read from the environment and
piped straight into Secret Manager. Run it once per environment, then re-run the
Deploy workflow — `deploy.yml` mounts a secret only if it already exists.

    # 1. Hostinger (0-click writes when the client's NS is Hostinger)
    $env:HOSTINGER_API_TOKEN="hpanel token"
    # 2. Cloudflare (universal nameserver delegation for ANY registrar)
    $env:CLOUDFLARE_API_TOKEN="token with Zone:Edit"
    $env:CLOUDFLARE_ACCOUNT_ID="account id"

    python backend/scripts/setup_domain_secrets.py            # create/update
    python backend/scripts/setup_domain_secrets.py --dry-run  # show the plan

Exit codes: 0 = all requested secrets are present, 1 = at least one failed.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys

# name -> (env var, what it unlocks, where to get it)
SECRETS: dict[str, tuple[str, str, str]] = {
    "HOSTINGER_API_TOKEN": (
        "HOSTINGER_API_TOKEN",
        "Records written straight into the client's Hostinger zone (zero client action).",
        "hPanel -> Profile -> API tokens",
    ),
    "CLOUDFLARE_API_TOKEN": (
        "CLOUDFLARE_API_TOKEN",
        "Nameserver delegation: one NS paste at GoDaddy/Google/AWS/Squarespace/BigRock.",
        "dash.cloudflare.com -> My Profile -> API Tokens -> template 'Edit zone DNS'",
    ),
    "CLOUDFLARE_ACCOUNT_ID": (
        "CLOUDFLARE_ACCOUNT_ID",
        "Account that owns the delegated zones (required with the API token).",
        "dash.cloudflare.com -> any domain -> Overview -> Account ID (right sidebar)",
    ),
}


def _run(args: list[str], *, stdin: str | None = None) -> tuple[int, str]:
    try:
        proc = subprocess.run(
            args,
            input=stdin,
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        return 127, "gcloud was not found on PATH"
    return proc.returncode, (proc.stdout + proc.stderr).strip()


def project() -> str:
    code, out = _run(["gcloud", "config", "get-value", "project"])
    return out.splitlines()[0].strip() if code == 0 and out else ""


def exists(name: str, proj: str) -> bool:
    code, _ = _run(["gcloud", "secrets", "describe", name, f"--project={proj}"])
    return code == 0


def upsert(name: str, value: str, proj: str) -> tuple[bool, str]:
    """Create the secret or append a new version. Returns (ok, message)."""
    if not exists(name, proj):
        code, out = _run(
            ["gcloud", "secrets", "create", name, f"--project={proj}", "--replication-policy=automatic"],
            stdin="",
        )
        if code != 0:
            return False, f"create failed: {out}"
    code, out = _run(
        ["gcloud", "secrets", "versions", "add", name, f"--project={proj}", "--data-file=-"],
        stdin=value,
    )
    if code != 0:
        return False, f"version add failed: {out}"
    return True, "set"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", default="", help="GCP project (default: gcloud's current)")
    parser.add_argument("--dry-run", action="store_true", help="Report only, write nothing")
    args = parser.parse_args()

    proj = args.project or project()
    if not proj:
        print("No GCP project. Pass --project=NAME or run `gcloud config set project NAME`.")
        return 1
    print(f"project: {proj}")

    failures = 0
    for name, (env_var, unlocks, source) in SECRETS.items():
        value = (os.environ.get(env_var) or "").strip()
        present = exists(name, proj)
        if not value:
            state = "already present" if present else "MISSING"
            print(f"- {name}: no {env_var} in env -> skipped ({state})")
            if not present:
                print(f"    get it: {source}")
            continue
        if args.dry_run:
            print(f"- {name}: would write {len(value)} chars ({'update' if present else 'create'})")
            continue
        ok, message = upsert(name, value, proj)
        print(f"- {name}: {'ok' if ok else message} — {unlocks}")
        if not ok:
            failures += 1

    print("done. Re-run the Deploy workflow to mount the new secrets.")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

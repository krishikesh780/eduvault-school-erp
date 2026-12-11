#!/usr/bin/env python3
"""EduVault pharmacy stock sync agent — Marg / Vyapar closing-stock pusher.

Runs on the shop's own counter PC, next to the billing software. It watches a
folder for the export Marg or Vyapar writes and POSTs the newest one to
EduVault, so the public price list, QR page and FSDA stock disclosure stay
current without anyone logging in.

Why a folder watcher and not a direct database read: Marg lives on the counter
LAN (SQL Server / Firebird) and is not reachable from the cloud. Its own report
export is the one stable, supported interface, and exporting is one click.

No install, no dependencies — Python 3.8+ standard library only.

    python agent.py --check     # validate config and reach the server, then exit
    python agent.py             # watch forever (this is what the scheduled task runs)
"""

from __future__ import annotations

import argparse
import glob
import hashlib
import json
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.request
import uuid
from typing import Optional

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(HERE, "agent.json")
LOG_PATH = os.path.join(HERE, "sync-agent.log")
STATE_PATH = os.path.join(HERE, ".agent-state.json")

DEFAULTS = {
    "api_base": "http://127.0.0.1:8020",
    "sync_key": "",
    "watch_dir": "",
    "pattern": ["*.csv", "*.xlsx"],
    "source": "marg",          # marg | vyapar
    "interval_seconds": 60,
    "force": False,            # true re-applies the same file every time
    "max_mb": 15,
}


def log(message: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')}  {message}"
    print(line, flush=True)
    try:
        with open(LOG_PATH, "a", encoding="utf-8") as handle:
            handle.write(line + "\n")
    except OSError:
        pass


def load_config() -> dict:
    if not os.path.exists(CONFIG_PATH):
        raise SystemExit(
            f"Missing {CONFIG_PATH}. Copy agent.example.json to agent.json and fill in the sync key."
        )
    with open(CONFIG_PATH, encoding="utf-8") as handle:
        raw = json.load(handle)
    config = {**DEFAULTS, **{k: v for k, v in raw.items() if v not in (None, "")}}
    if not config.get("sync_key"):
        raise SystemExit("agent.json: 'sync_key' is empty. Generate one on Dashboard → Stock Sync.")
    if not config.get("watch_dir"):
        raise SystemExit("agent.json: 'watch_dir' is empty. Point it at the ERP export folder.")
    if isinstance(config["pattern"], str):
        config["pattern"] = [config["pattern"]]
    return config


def load_state() -> dict:
    try:
        with open(STATE_PATH, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


def save_state(state: dict) -> None:
    try:
        with open(STATE_PATH, "w", encoding="utf-8") as handle:
            json.dump(state, handle)
    except OSError:
        pass


def newest_export(config: dict) -> Optional[str]:
    files = []
    for pattern in config["pattern"]:
        files.extend(glob.glob(os.path.join(config["watch_dir"], pattern)))
    # Ignore Excel lock files (~$Book.xlsx) that Office leaves behind.
    files = [f for f in files if os.path.isfile(f) and not os.path.basename(f).startswith("~$")]
    if not files:
        return None
    return max(files, key=os.path.getmtime)


def sha256_of(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 256), b""):
            digest.update(chunk)
    return digest.hexdigest()


def post_file(config: dict, path: str) -> dict:
    boundary = "----eduvault" + uuid.uuid4().hex
    filename = os.path.basename(path)
    content_type = mimetypes.guess_type(path)[0] or "application/octet-stream"
    with open(path, "rb") as handle:
        blob = handle.read()
    if len(blob) > int(config["max_mb"]) * 1024 * 1024:
        raise ValueError(f"{filename} is larger than {config['max_mb']} MB")

    parts = []
    for name, value in (("source", config["source"]), ("force", "true" if config["force"] else "false")):
        parts.append(
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n".encode()
        )
    parts.append(
        (
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\n"
            f"Content-Type: {content_type}\r\n\r\n"
        ).encode()
    )
    parts.append(blob)
    parts.append(f"\r\n--{boundary}--\r\n".encode())
    body = b"".join(parts)

    url = config["api_base"].rstrip("/") + "/api/v1/pharmacy/sync/import"
    request = urllib.request.Request(url, data=body, method="POST")
    request.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    request.add_header("X-Sync-Key", config["sync_key"])
    request.add_header("User-Agent", "EduVault-PharmacySync/1.0")
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.loads(response.read().decode("utf-8") or "{}")


def describe_error(exc: Exception) -> str:
    if isinstance(exc, urllib.error.HTTPError):
        try:
            payload = json.loads(exc.read().decode("utf-8") or "{}")
            detail = payload.get("detail") or payload.get("message")
        except Exception:  # noqa: BLE001
            detail = ""
        if exc.code == 401:
            return "401 Unauthorized — the sync key is wrong or was revoked on the dashboard."
        if exc.code == 403:
            return f"403 Forbidden — {detail or 'the inventory module is disabled for this store.'}"
        if exc.code == 429:
            return "429 Too many calls — the agent is running more than once per minute."
        return f"{exc.code} {detail or exc.reason}"
    return f"{type(exc).__name__}: {exc}"


def run_once(config: dict) -> bool:
    """One pass. Returns True when a file was uploaded."""
    path = newest_export(config)
    if not path:
        return False
    digest = sha256_of(path)
    state = load_state()
    if not config["force"] and state.get("last_hash") == digest and state.get("last_path") == path:
        return False
    log(f"uploading {os.path.basename(path)} ({os.path.getsize(path) // 1024} KB)")
    try:
        result = post_file(config, path)
    except Exception as exc:  # noqa: BLE001 - keep the agent alive
        log(f"FAILED  {describe_error(exc)}")
        return False
    if result.get("skipped"):
        log(f"skipped  {result.get('message') or 'server already applied this file'}")
    else:
        log(
            "ok       rows={rows} new={new} updated={upd} zeroed={zero} published={pub}".format(
                rows=result.get("rows_saved", 0),
                new=result.get("new", 0),
                upd=result.get("updated", 0),
                zero=result.get("zeroed", 0),
                pub=result.get("published", False),
            )
        )
        if result.get("publish_error"):
            log(f"note     price list not published: {result['publish_error']}")
    save_state({"last_hash": digest, "last_path": path, "at": int(time.time())})
    return True


def check(config: dict) -> int:
    path = newest_export(config)
    print(f"watch_dir   {config['watch_dir']}")
    print(f"newest file {os.path.basename(path) if path else '(none found)'}")
    print(f"api_base    {config['api_base']}")
    print(f"source      {config['source']}")
    if not path:
        print("Nothing to upload yet. Export the stock report into that folder.")
        return 1
    try:
        result = post_file(config, path)
    except Exception as exc:  # noqa: BLE001
        print(f"FAILED      {describe_error(exc)}")
        return 2
    print(f"OK          {json.dumps(result)[:300]}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="EduVault pharmacy stock sync agent")
    parser.add_argument("--check", action="store_true", help="upload once, print the result and exit")
    args = parser.parse_args()

    config = load_config()
    if args.check:
        return check(config)

    log(
        f"agent started  watch={config['watch_dir']}  source={config['source']}  "
        f"every={config['interval_seconds']}s  api={config['api_base']}"
    )
    backoff = 0
    while True:
        try:
            uploaded = run_once(config)
            backoff = 0
            sleep_for = 20 if uploaded else int(config["interval_seconds"])
        except KeyboardInterrupt:
            log("agent stopped by user")
            return 0
        except Exception as exc:  # noqa: BLE001 - never die on a transient error
            backoff = min(600, (backoff or 30) * 2)
            log(f"ERROR   {describe_error(exc)} — retrying in {backoff}s")
            sleep_for = backoff
        try:
            time.sleep(max(5, sleep_for))
        except KeyboardInterrupt:
            log("agent stopped by user")
            return 0


if __name__ == "__main__":
    sys.exit(main())

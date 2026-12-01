from __future__ import annotations

import time
from collections import defaultdict, deque
from threading import Lock

from app.core.config import get_settings

_hits: dict[str, deque] = defaultdict(deque)
_lock = Lock()


def _limit() -> int:
    return int(getattr(get_settings(), "LOGIN_RATE_LIMIT_PER_MIN", 5) or 5)


def check_rate_limit(key: str, limit: int | None = None, window: int = 60) -> tuple[bool, int]:
    """In-memory sliding window. Returns (allowed, retry_after_seconds)."""
    max_hits = limit if limit is not None else _limit()
    now = time.time()
    with _lock:
        bucket = _hits[key]
        while bucket and now - bucket[0] > window:
            bucket.popleft()
        if len(bucket) >= max_hits:
            retry_after = int(window - (now - bucket[0])) + 1
            return False, max(retry_after, 1)
        bucket.append(now)
        return True, 0


def reset_rate_limit(key: str) -> None:
    with _lock:
        _hits.pop(key, None)

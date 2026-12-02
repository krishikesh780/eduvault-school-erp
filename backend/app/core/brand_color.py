"""Brand colour extraction — logo uploads drive the website theme.

A school uploads its logo once; the dominant brand colour is detected from the
image and mapped to the closest built-in website theme so the public site and
dashboard match the logo automatically (no manual colour picking).
"""

from __future__ import annotations

import colorsys
import io
from typing import Dict, List, Optional, Tuple

from PIL import Image

# Built-in theme anchors: (theme key, r, g, b)
THEME_ANCHORS: List[Tuple[str, int, int, int]] = [
    ("royal", 30, 58, 138),  # Oxford navy
    ("emerald", 15, 81, 50),  # Cambridge forest
    ("crimson", 136, 19, 55),  # Harvard burgundy
    ("indigo", 49, 46, 129),  # Modern STEM slate
]

# Perceptual-ish weights for the RGB distance (green matters most to the eye).
_WEIGHTS = (0.30, 0.59, 0.11)


def _to_hex(r: int, g: int, b: int) -> str:
    return f"#{max(0, min(255, r)):02x}{max(0, min(255, g)):02x}{max(0, min(255, b)):02x}"


def dominant_hex(data: bytes) -> Optional[str]:
    """Most representative brand colour of a logo, ignoring white/black backdrops.

    Returns ``None`` when the logo has no usable colour (e.g. pure black on white).
    """
    try:
        im = Image.open(io.BytesIO(data))
        im = im.convert("RGBA")
    except Exception:
        return None

    im.thumbnail((160, 160))

    buckets: Dict[Tuple[int, int, int], float] = {}
    total = 0
    for r, g, b, a in im.getdata():
        if a < 140:  # transparent padding
            continue
        bright = (r + g + b) / 3.0
        if bright > 244 or bright < 12:  # near-white / near-black backdrop
            continue
        _, light, sat = colorsys.rgb_to_hls(r / 255.0, g / 255.0, b / 255.0)
        # Grey text/shadow should not win over an actual brand hue.
        weight = 0.35 + (sat ** 1.4) * (1.35 if 0.12 < light < 0.92 else 0.5)
        key = (r // 24 * 24 + 12, g // 24 * 24 + 12, b // 24 * 24 + 12)
        buckets[key] = buckets.get(key, 0.0) + weight
        total += 1

    if not buckets or total == 0:
        return None

    key, _ = max(buckets.items(), key=lambda kv: kv[1])
    return _to_hex(*key)


def nearest_theme(hex_color: str, allowed: Optional[List[str]] = None) -> Optional[str]:
    """Closest built-in theme for a brand colour, restricted to enabled themes."""
    raw = (hex_color or "").strip().lstrip("#")
    if len(raw) != 6:
        return None
    try:
        r, g, b = int(raw[0:2], 16), int(raw[2:4], 16), int(raw[4:6], 16)
    except ValueError:
        return None

    candidates = THEME_ANCHORS
    if allowed:
        allowed_set = {a.lower() for a in allowed}
        narrowed = [t for t in THEME_ANCHORS if t[0] in allowed_set]
        if narrowed:
            candidates = narrowed

    best: Optional[str] = None
    best_dist = float("inf")
    for key, ar, ag, ab in candidates:
        dist = (
            _WEIGHTS[0] * (r - ar) ** 2
            + _WEIGHTS[1] * (g - ag) ** 2
            + _WEIGHTS[2] * (b - ab) ** 2
        )
        if dist < best_dist:
            best, best_dist = key, dist
    return best


def brand_from_image(data: bytes, allowed: Optional[List[str]] = None) -> Dict[str, str]:
    """One-shot helper used by the logo upload endpoint."""
    color = dominant_hex(data)
    if not color:
        return {}
    theme = nearest_theme(color, allowed)
    return {"brand_color": color, "suggested_theme": theme or ""}

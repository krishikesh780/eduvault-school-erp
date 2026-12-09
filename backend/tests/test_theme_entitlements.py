"""Theme entitlements: the plan ladder is enforced exactly as the pricing says.

Pure functions, no DB: `resolve_limits` / `usage_summary` are stubbed so each
plan row is tested in isolation. A locked tier must fail with 402 (upgrade), not
403 (forbidden) — the client UI shows an upgrade dialog on 402.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.core import plans as P


def _limits(**overrides):
    base = {k: 0 for k in P.QUOTA_KEYS}
    base.update({k: False for k in P.FEATURE_KEYS})
    base.update(overrides)
    return base


def _patch(monkeypatch, limits, used_themes=0):
    monkeypatch.setattr(P, "resolve_limits", lambda db, school_id: (limits, {"name": "Test plan", "assigned": True}))
    monkeypatch.setattr(
        P,
        "usage_summary",
        lambda db, school_id, period=None: {
            "period": "2026-12",
            "theme_edits_used": used_themes,
            "themes_edited": [f"t{i}" for i in range(used_themes)],
            "ai_builds_used": 0,
        },
    )


def _rows(category="school", count=8):
    return [SimpleNamespace(theme_key=f"t{i}", category=category) for i in range(count)]


@pytest.mark.parametrize(
    "code,edits,themes,editor",
    [("free", 0, 1, True), ("starter", 5, 5, True), ("growth", 0, 0, True)],
)
def test_plan_ladder_matches_pricing(code, edits, themes, editor):
    import json
    from pathlib import Path

    seed = json.loads((Path(__file__).resolve().parents[1] / "app" / "db" / "seed" / "plans.json").read_text(encoding="utf-8"))
    plans = seed["plans"] if isinstance(seed, dict) else seed
    row = next(p for p in plans if p["code"] == code)
    assert row["limits"]["theme_edits_per_month"] == edits
    assert row["limits"]["themes_available"] == themes
    assert row["limits"]["theme_editor"] is editor


def test_free_plan_can_design_its_one_theme(monkeypatch):
    """Free = any one theme of your industry, and unlimited edits on it."""
    _patch(monkeypatch, _limits(theme_edits_per_month=0, themes_available=1, theme_editor=True), used_themes=0)
    ok, reason, _usage = P.theme_can_be_edited(None, 1, "royal", require_editor=True)
    assert ok is True, reason


def test_free_plan_can_still_switch_theme(monkeypatch):
    _patch(monkeypatch, _limits(theme_edits_per_month=0, themes_available=1, theme_editor=True), used_themes=0)
    ok, _reason, _usage = P.theme_can_be_edited(None, 1, "royal")
    assert ok is True


def test_starter_quota_is_five_distinct_themes(monkeypatch):
    _patch(monkeypatch, _limits(theme_edits_per_month=5, themes_available=5, theme_editor=True), used_themes=4)
    assert P.theme_can_be_edited(None, 1, "t9", require_editor=True)[0] is True
    monkeypatch.setattr(
        P,
        "usage_summary",
        lambda db, school_id, period=None: {
            "period": "2026-12",
            "theme_edits_used": 5,
            "themes_edited": ["t0", "t1", "t2", "t3", "t4"],
            "ai_builds_used": 0,
        },
    )
    ok, reason, _usage = P.theme_can_be_edited(None, 1, "t9", require_editor=True)
    assert ok is False and "limit" in reason.lower()


def test_reediting_the_same_theme_does_not_spend_the_quota(monkeypatch):
    _patch(monkeypatch, _limits(theme_edits_per_month=5, themes_available=5, theme_editor=True), used_themes=5)
    monkeypatch.setattr(
        P,
        "usage_summary",
        lambda db, school_id, period=None: {
            "period": "2026-12",
            "theme_edits_used": 5,
            "themes_edited": ["royal"],
            "ai_builds_used": 0,
        },
    )
    assert P.theme_can_be_edited(None, 1, "royal", require_editor=True)[0] is True


def test_growth_is_unlimited(monkeypatch):
    _patch(monkeypatch, _limits(theme_edits_per_month=0, themes_available=0, theme_editor=True), used_themes=99)
    assert P.theme_can_be_edited(None, 1, "brand-new", require_editor=True)[0] is True


def test_allowed_theme_keys_offer_any_design_until_the_cap_is_spent(monkeypatch):
    """The cap is how many you may keep, not which ones — free gets a choice."""
    _patch(monkeypatch, _limits(themes_available=1))
    assert P.allowed_theme_keys(None, 1, "school", _rows()) == [f"t{i}" for i in range(8)]
    monkeypatch.setattr(
        P,
        "usage_summary",
        lambda db, school_id, period=None: {
            "period": "2026-12",
            "theme_edits_used": 1,
            "themes_edited": ["t5"],
            "ai_builds_used": 0,
        },
    )
    assert P.allowed_theme_keys(None, 1, "school", _rows()) == ["t5"]


def test_allowed_theme_keys_follow_the_cap(monkeypatch):
    _patch(monkeypatch, _limits(themes_available=5))
    assert P.allowed_theme_keys(None, 1, "school", _rows()) == [f"t{i}" for i in range(8)]
    monkeypatch.setattr(
        P,
        "usage_summary",
        lambda db, school_id, period=None: {
            "period": "2026-12",
            "theme_edits_used": 5,
            "themes_edited": ["t0", "t1", "t2", "t3", "t4"],
            "ai_builds_used": 0,
        },
    )
    assert P.allowed_theme_keys(None, 1, "school", _rows()) == ["t0", "t1", "t2", "t3", "t4"]


def test_unlimited_plan_unlocks_every_theme(monkeypatch):
    _patch(monkeypatch, _limits(themes_available=0))
    assert P.allowed_theme_keys(None, 1, "school", _rows()) == [f"t{i}" for i in range(8)]


def test_allowed_theme_keys_stay_in_category(monkeypatch):
    _patch(monkeypatch, _limits(themes_available=0))
    rows = _rows("school", 2) + _rows("pharmacy", 2)
    assert P.allowed_theme_keys(None, 1, "pharmacy", rows) == ["t0", "t1"]


def test_locked_tier_is_402_not_403():
    assert P.entitlement_error("upgrade please").status_code == 402

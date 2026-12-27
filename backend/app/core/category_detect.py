"""Guess a client's business category from the words they already wrote.

The category decides the vocabulary of the generated copy ("parents" vs
"members") and which designs are recommended. Today it is captured once at
signup, so a client who writes "NEET coaching institute in Pune" still gets a
school worded website. This module closes that gap without spending an AI call
and without ever touching the stored `school.business_category` (which drives the
public URL prefix).

Two layers of knowledge:
- the built-in keyword buckets below (every shipped vertical, including the
  `local` catch-all for law firms, photography, hotels and other unnamed businesses), and
- per-category `keywords` from the DB catalog, so a Super Admin can teach a new
  vertical without a deploy.
"""

from __future__ import annotations

import re
from typing import Any, Dict, Iterable, List, Optional

# Word-boundary keyword sets per category. Every shipped vertical gets its own
# bucket — including `school`, which used to have none (it was the blind
# fallback, so even "CBSE school in Jaipur" scored zero confidence).
CATEGORY_KEYWORDS: Dict[str, List[str]] = {
    "school": [
        "school", "cbse", "icse", "igcse", "ib school", "k-12", "k12",
        "kindergarten", "nursery", "pre primary", "pre-primary", "play school",
        "board results", "board topper", "principal", "class xii", "class 12",
        "academic session", "admissions open",
    ],
    "coaching": [
        "coaching", "jee", "neet", "cuet", "iit", "test prep", "tuition", "tuitions",
        "batch", "batches", "crash course", "doubt", "mock test", "rank", "air",
        "foundation course", "study material", "syllabus", "ielts", "spoken english",
        "computer training", "ssc", "railway exam",
    ],
    "university": [
        "university", "college", "campus", "b.tech", "btech", "mba", "bca", "mca",
        "ba ", "b.sc", "bsc", "placement", "placements", "semester", "ugc", "aicte",
        "faculty", "research", "degree", "undergraduate", "postgraduate",
    ],
    "digital_marketing": [
        "digital marketing", "marketing agency", "seo", "social media", "ppc", "ads",
        "branding agency", "content marketing", "google ads", "meta ads", "leads",
        "campaign", "clients", "case study", "performance marketing", "influencer",
    ],
    "real_estate": [
        "real estate", "property", "properties", "flats", "apartment", "apartments",
        "villa", "plots", "builder", "broker", "site visit", "possession", "rera",
        "2bhk", "3bhk", "commercial space", "residential", "land", "developer",
    ],
    "pharmacy": [
        "pharmacy", "medical store", "chemist", "medicine", "medicines", "drug",
        "tablet", "prescription", "otc", "distributor", "druggist", "refill", "wellness",
    ],
    "pathology": [
        "pathology", "path lab", "lab test", "blood test", "diagnostic", "diagnostics",
        "sample collection", "report", "radiology", "sonography", "ecg", "nabl",
        "home collection", "thyroid", "full body checkup",
    ],
    "tax": [
        "tax", "gst", "income tax", "itr", "audit", "accounting", "accountant",
        "ca ", "chartered", "compliance", "return filing", "bookkeeping", "tds",
        "cpa", "payroll", "invoicing",
    ],
    "it_consultancy": [
        "it company", "it services", "software", "software development", "web development",
        "app development", "cloud", "devops", "aws", "azure", "gcp", "saas", "erp",
        "managed services", "cybersecurity", "data engineering", "machine learning",
        "it consulting", "consultancy", "consulting", "systems integrator", "fractional cto",
    ],
    "gym": [
        "gym", "fitness", "crossfit", "yoga", "zumba", "trainer", "workout",
        "membership", "strength", "cardio", "gymnasium", "pilates", "aerobics",
        "weight loss", "personal training",
    ],
    "hospital": [
        "hospital", "clinic", "opd", "doctor", "doctors", "surgeon", "patient",
        "patients", "icu", "emergency", "specialist", "ortho", "dental", "physiotherapy",
        "multispeciality", "pediatric", "gynec", "cardiology", "diagnostic centre",
    ],
    "factory": [
        "factory", "factories", "manufacturer", "manufacturers", "manufacturing", "msme",
        "industrial works", "transformer", "transformers", "electrical panel",
        "plywood", "plyboard", "fabrication", "welding", "auto parts", "tyre",
        "machinery", "tiles", "ceramic", "leather", "footwear", "textile",
        "handloom", "foundry",
    ],
    "local_service": [
        "salon", "salons", "spa", "beauty parlour", "beauty parlor", "hair studio", "makeup",
        "bridal makeup", "boutique", "boutiques", "tailor", "saree", "restaurant",
        "restaurants", "cafe", "sweet shop", "bakery", "car wash",
        "ac repair", "appliance repair",
    ],
    "pg": [
        "pg", "paying guest", "paying-guest", "girls pg", "boys pg", "ladies pg",
        "hostel", "girls hostel", "boys hostel", "co living", "co-living", "coliving",
        "shared room", "room rent", "pg accommodation",
    ],
    "food": [
        "tiffin", "tiffins", "tiffin service", "home tiffin", "dabba", "meal plan",
        "catering", "caterer", "caterers", "cloud kitchen tiffin", "veg tiffin",
        "lunch box", "home cooked", "mess", "canteen",
    ],
    "professional": [
        "construction", "contractor", "contractors", "interior", "interiors",
        "aluminium", "aluminum", "glass shop", "glass works", "cctv", "laptop shop",
        "travel consultant", "visa consultant", "visa",
    ],
    # Catch-all for everything that is not one of the named verticals. It is
    # a real category with its own designs, never a silent school fallback.
    "local": [
        "coffee shop", "cloud kitchen",
        "law firm", "advocate", "lawyer", "legal", "chartered firm", "consultant",
        "retail", "store", "shop", "showroom", "jewellery", "jewelry",
        "tour", "tours", "trip", "honeymoon", "photography", "photographer",
        "photo studio", "event planner", "wedding", "hotel", "resort", "guest house",
        "plumber", "plumbing", "electrician", "carpenter", "cleaning",
        "laundry", "courier", "printing", "furniture", "hardware",
        "pet clinic", "veterinary", "daycare", "preschool", "driving school",
    ],
}

# A word appearing in the business NAME outweighs the same word in prose, because
# "Sunrise Coaching Classes" is unambiguous in a way a long description is not.
_NAME_WEIGHT = 3
_TEXT_WEIGHT = 1

# Below this share of the evidence the winner is only a hint, never a decision.
CONFIDENCE_FLOOR = 0.45


def _normalize(text: str) -> str:
    return f" {re.sub(r'[^a-z0-9]+', ' ', (text or '').lower())} "


def _score(text: str, weight: int, keywords: Optional[Dict[str, List[str]]] = None) -> Dict[str, int]:
    low = _normalize(text)
    out: Dict[str, int] = {}
    for key, words in (keywords or CATEGORY_KEYWORDS).items():
        total = 0
        for word in words:
            needle = f" {word.strip()} "
            if needle in low:
                # Longer phrases are stronger evidence than a single broad word.
                total += weight * (2 if " " in word.strip() else 1)
        if total:
            out[key] = total
    return out


def _db_keywords(db: Any) -> Dict[str, List[str]]:
    """Built-in buckets + the Super Admin's per-category `keywords` config."""
    merged: Dict[str, List[str]] = {k: list(v) for k, v in CATEGORY_KEYWORDS.items()}
    if db is None:
        return merged
    try:
        from app.core.catalog import catalog_rows

        for row in catalog_rows(db):
            key = str(row.get("key") or "").strip().lower()
            extra = [str(w).strip().lower() for w in (row.get("keywords") or []) if str(w).strip()]
            if not key or not extra:
                continue
            merged[key] = list(dict.fromkeys([*(merged.get(key) or []), *extra]))
    except Exception:  # noqa: BLE001 - the catalog is optional at detection time
        pass
    return merged


def _known_keys(db: Any = None) -> List[str]:
    """Active catalog keys when the DB is available, else the shipped verticals."""
    if db is not None:
        try:
            from app.core.catalog import catalog_rows

            keys = [str(r.get("key") or "") for r in catalog_rows(db) if r.get("key")]
            if keys:
                return keys
        except Exception:  # noqa: BLE001
            pass
    from app.core import site_categories

    return list(site_categories.CATEGORY_KEYS)


def label_for(key: str, db: Any = None) -> str:
    """Human label for a category key; empty for an unknown key."""
    low = (key or "").strip().lower()
    if not low:
        return ""
    if db is not None:
        try:
            from app.core.catalog import catalog_map

            row = catalog_map(db).get(low)
            if row:
                return str(row.get("label") or "")
        except Exception:  # noqa: BLE001
            pass
    from app.core import site_categories

    return str((site_categories.CATEGORY_BY_KEY.get(low) or {}).get("label") or "")


def _result(
    key: str,
    confidence: float,
    alternatives: List[str],
    confident: bool,
    current: str,
    db: Any = None,
    evidence: Optional[List[str]] = None,
) -> Dict[str, Any]:
    # A guess below the confidence floor is not a label the client should see:
    # the studio prints "Detected: …" straight from this payload.
    label = (label_for(key, db) or "") if confident else ""
    if not label:
        label = "Not sure yet" if not confident else (label_for(key, db) or "Not sure yet")
    return {
        "key": key,
        "label": label,
        "confidence": confidence,
        "alternatives": alternatives,
        "confident": bool(confident),
        "evidence": evidence or [],
    }


def detect_category(
    description: str = "",
    name: str = "",
    services: str = "",
    current: str = "school",
    db: Any = None,
) -> Dict[str, Any]:
    """Deterministic category guess with a confidence score.

    Returns `{key, label, confidence, alternatives, confident, evidence}`.
    Confidence is the share of evidence backing the winner, so a single
    ambiguous keyword stays low and the caller can keep the stored category
    instead of switching it.
    """
    known = _known_keys(db)
    fallback = (current or "").strip().lower()
    if fallback not in known:
        fallback = "school" if "school" in known else (known[0] if known else "school")

    keywords = _db_keywords(db)
    # Only score categories this platform actually ships.
    keywords = {k: v for k, v in keywords.items() if k in known}

    scores: Dict[str, int] = {}
    for bucket in (
        _score(name, _NAME_WEIGHT, keywords),
        _score(services, _TEXT_WEIGHT, keywords),
        _score(description, _TEXT_WEIGHT, keywords),
    ):
        for key, val in bucket.items():
            scores[key] = scores.get(key, 0) + val

    if not scores:
        return _result(fallback, 0.0, [], False, fallback, db)

    ranked = sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))
    total = sum(scores.values())
    top_key, top_score = ranked[0]
    confidence = round(min(1.0, top_score / max(1, total)), 2)
    alternatives = [key for key, _ in ranked[1:4]]
    # A tie is not a decision: keep what the account already says.
    tied = len(ranked) > 1 and ranked[1][1] == top_score
    if tied and fallback != top_key:
        return _result(fallback, confidence, alternatives, False, fallback, db)
    return _result(
        top_key,
        confidence,
        alternatives,
        confidence >= CONFIDENCE_FLOOR,
        fallback,
        db,
    )


def category_label(key: str, db: Any = None) -> str:
    return label_for(key, db)


def valid_category(key: str, fallback: str = "school", allowed: Optional[Iterable[str]] = None) -> str:
    """`key` when it is a real category on this platform, else `fallback`."""
    low = (key or "").strip().lower()
    keys = list(allowed) if allowed is not None else _known_keys()
    if low and low in keys:
        return low
    # A category the DB catalog knows but the caller did not allowlist still
    # beats returning "school" for a restaurant.
    if low and label_for(low):
        return low
    return fallback


def category_choices(db: Any = None) -> List[Dict[str, str]]:
    """Active verticals for the studio's industry picker (emoji/short included)."""
    if db is not None:
        try:
            from app.core.catalog import catalog_rows

            rows = [
                {
                    "key": str(r.get("key") or ""),
                    "label": str(r.get("label") or ""),
                    "short": str(r.get("short") or r.get("label") or ""),
                    "emoji": str(r.get("emoji") or ""),
                    "blurb": str(r.get("blurb") or ""),
                }
                for r in catalog_rows(db)
                if r.get("key")
            ]
            if rows:
                return rows
        except Exception:  # noqa: BLE001
            pass
    from app.core import site_categories

    return [
        {
            "key": k,
            "label": r.get("label") or k,
            "short": r.get("short") or r.get("label") or k,
            "emoji": "",
            "blurb": r.get("blurb") or "",
        }
        for k in site_categories.CATEGORY_KEYS
        for r in [site_categories.CATEGORY_BY_KEY.get(k) or {}]
    ]


def _iter_words(text: str) -> Iterable[str]:
    return re.findall(r"[a-z]{3,}", (text or "").lower())

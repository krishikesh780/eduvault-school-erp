"""Per-industry Notice Board vocabulary (types + wording + seeded notice).

The Notice Board is a shared Communication module for every vertical, so a tax
firm must never be offered "Exam / Result / Holiday / Circular" or be seeded an
"Admissions Open" notice. This module is the single built-in source of truth:

- `notice_copy_for(category)` -> {board_label, heading, intro, search_placeholder,
  empty, types, default_notice}
- `notice_types_for(category)` -> list of type labels

The DB catalog (`core/catalog.py`) seeds these into each category row so Super
Admin can edit them per vertical (Website Themes -> Categories) without a
deploy, and `api/v1/catalog.py` exposes them on `/public/catalog`.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

# Generic business wording — every unknown / future category inherits this.
GENERIC: Dict[str, Any] = {
    "board_label": "Announcements",
    "heading": "News & Updates",
    "intro": "Service updates, deadlines and announcements — published directly by our team.",
    "search_placeholder": "Search announcements…",
    "empty": "No announcements yet.",
    "types": ["General", "Update", "Offer", "Circular", "Holiday"],
    "default_notice": {
        "title": "Welcome to our new website",
        "category": "General",
        "points": [
            "We are accepting new enquiries — reach us through the contact form.",
            "Call or message us for a quick quote.",
        ],
    },
}

NOTICE_COPY: Dict[str, Dict[str, Any]] = {
    "school": {
        "board_label": "Notice Board",
        "heading": "Notices & Updates",
        "intro": (
            "Examination schedules, result announcements, holidays and campus activities — "
            "published directly by the school office."
        ),
        "search_placeholder": "Search notices…",
        "empty": "No notices in this category yet.",
        "types": ["Exam", "Result", "Event", "Holiday", "Admission", "Circular", "General"],
        "default_notice": {
            "title": "Admissions Open — Session {session}",
            "category": "Admission",
            "points": [
                "Admissions open for Session {session}",
            ],
        },
    },
    "coaching": {
        "board_label": "Notice Board",
        "heading": "Batch Notices & Updates",
        "intro": (
            "Test schedules, result announcements, batch timings and centre circulars — "
            "published directly by the academic office."
        ),
        "search_placeholder": "Search notices…",
        "empty": "No notices in this batch yet.",
        "types": ["Test", "Result", "Batch", "Holiday", "Admission", "Circular", "General"],
        "default_notice": {
            "title": "New Batch Admissions Open — {session}",
            "category": "Admission",
            "points": [
                "Admissions open for the {session} session",
            ],
        },
    },
    "university": {
        "board_label": "Notice Board",
        "heading": "Notices & Circulars",
        "intro": (
            "Examination schedules, result declarations, admission circulars and campus "
            "events — published directly by the registrar's office."
        ),
        "search_placeholder": "Search notices…",
        "empty": "No notices in this department yet.",
        "types": ["Exam", "Result", "Admission", "Event", "Circular", "Holiday", "General"],
        "default_notice": {
            "title": "Admissions Open — Academic Year {session}",
            "category": "Admission",
            "points": [
                "Applications open for the {session} academic year",
            ],
        },
    },
    "gym": {
        "board_label": "Announcements",
        "heading": "Studio Updates",
        "intro": "Batch timings, class changes, offers and studio holidays — posted by your coaches.",
        "search_placeholder": "Search studio updates…",
        "empty": "No studio updates yet.",
        "types": ["Batch", "Timetable", "Offer", "Event", "Holiday", "General"],
        "default_notice": {
            "title": "New batch memberships open",
            "category": "Offer",
            "points": [
                "Free trial session for new members",
                "Certified coaches, small batches",
            ],
        },
    },
    "hospital": {
        "board_label": "Announcements",
        "heading": "Hospital Notices",
        "intro": "OPD timings, health camps, doctor availability and circulars — posted by the hospital office.",
        "search_placeholder": "Search hospital notices…",
        "empty": "No hospital notices yet.",
        "types": ["OPD", "Camp", "Doctor Roster", "Circular", "Holiday", "General"],
        "default_notice": {
            "title": "OPD timings and appointments",
            "category": "OPD",
            "points": [
                "Walk-in and online appointments available",
                "24x7 emergency support",
            ],
        },
    },
    "pathology": {
        "board_label": "Announcements",
        "heading": "Lab Notices",
        "intro": "Home collection timings, turnaround updates, camp schedules and circulars — posted by the lab.",
        "search_placeholder": "Search lab notices…",
        "empty": "No lab notices yet.",
        "types": ["Collection", "Report Update", "Camp", "Circular", "Holiday", "General"],
        "default_notice": {
            "title": "Home sample collection available",
            "category": "Collection",
            "points": [
                "Book a home collection slot",
                "Reports delivered online and by email",
            ],
        },
    },
    "pharmacy": {
        "board_label": "Announcements",
        "heading": "Store Updates",
        "intro": "Stock and refill updates, delivery timings, offers and circulars — posted by the store.",
        "search_placeholder": "Search store updates…",
        "empty": "No store updates yet.",
        "types": ["Stock", "Delivery", "Offer", "Circular", "Holiday", "General"],
        "default_notice": {
            "title": "Home delivery and refill orders open",
            "category": "Delivery",
            "points": [
                "Order refills over phone or WhatsApp",
                "Same-day delivery in the city",
            ],
        },
    },
    "tax": {
        "board_label": "Announcements",
        "heading": "Deadlines & Client Updates",
        "intro": "Compliance deadlines, service updates, notices and circulars — posted by the firm.",
        "search_placeholder": "Search announcements…",
        "empty": "No announcements yet.",
        "types": ["Deadline", "Compliance", "Service Update", "Circular", "Holiday", "General"],
        "default_notice": {
            "title": "Filing season is open — book your slot",
            "category": "Deadline",
            "points": [
                "Book your filing slot early to avoid the last-minute rush",
                "Reach out for a no-obligation consultation",
            ],
        },
    },
    "real_estate": {
        "board_label": "Announcements",
        "heading": "Project Updates",
        "intro": "Project launches, possession schedules, site-visit windows and circulars — posted by the developer.",
        "search_placeholder": "Search project updates…",
        "empty": "No project updates yet.",
        "types": ["Launch", "Site Visit", "Possession", "Circular", "Holiday", "General"],
        "default_notice": {
            "title": "Site visits open for the new project",
            "category": "Site Visit",
            "points": [
                "Book a guided site visit",
                "Possession and payment plans available on request",
            ],
        },
    },
    "digital_marketing": {
        "board_label": "Announcements",
        "heading": "Agency Updates",
        "intro": "Service updates, campaign notes, hiring updates and circulars — posted by the agency.",
        "search_placeholder": "Search agency updates…",
        "empty": "No agency updates yet.",
        "types": ["Service Update", "Case Study", "Hiring", "Circular", "Holiday", "General"],
        "default_notice": {
            "title": "Taking on new clients for this quarter",
            "category": "Service Update",
            "points": [
                "Limited onboarding slots each quarter",
                "Ask for a free growth audit",
            ],
        },
    },
    "factory": {
        "board_label": "Announcements",
        "heading": "Factory & Dispatch Updates",
        "intro": "Production slots, dispatch dates, buyer visits and holiday notices — posted by the works office.",
        "search_placeholder": "Search factory updates…",
        "empty": "No factory updates yet.",
        "types": ["Dispatch", "Production", "Buyer Visit", "Holiday", "General"],
        "default_notice": {
            "title": "Bulk quotes open this week",
            "category": "Production",
            "points": [
                "Share the drawing and monthly quantity for a written quote",
                "Factory visits by appointment on working days",
            ],
        },
    },
    "local_service": {
        "board_label": "Announcements",
        "heading": "Studio & Service Updates",
        "intro": "Opening hours, seasonal offers, menu changes and holiday notices — posted by the studio.",
        "search_placeholder": "Search studio updates…",
        "empty": "No studio updates yet.",
        "types": ["Offer", "Hours", "Booking", "Menu", "Holiday", "General"],
        "default_notice": {
            "title": "Book a slot or walk in",
            "category": "Booking",
            "points": [
                "Rate card and menu prices are listed on the website",
                "Call or WhatsApp to confirm the same-day slot",
            ],
        },
    },
    "pg": {
        "board_label": "Announcements",
        "heading": "PG & Hostel Notices",
        "intro": "Gate timings, meal changes, visitor hours and holiday notices — posted by the warden.",
        "search_placeholder": "Search PG notices…",
        "empty": "No PG notices yet.",
        "types": ["Rooms", "Meals", "Visitors", "Gate", "Holiday", "General"],
        "default_notice": {
            "title": "Room visits open this week",
            "category": "Rooms",
            "points": [
                "Share the room type and a visit date on the enquiry form",
                "Parents may visit on Sunday between 11 AM and 5 PM",
            ],
        },
    },
    "food": {
        "board_label": "Announcements",
        "heading": "Kitchen & Delivery Updates",
        "intro": "Weekly menus, pause rules, delivery slots and holiday notices — posted by the kitchen.",
        "search_placeholder": "Search kitchen updates…",
        "empty": "No kitchen updates yet.",
        "types": ["Menu", "Delivery", "Pause", "Catering", "Holiday", "General"],
        "default_notice": {
            "title": "This week's tiffin menu is posted",
            "category": "Menu",
            "points": [
                "Lunch leaves the kitchen by 11:30 AM",
                "Pause a dabba on WhatsApp before 8 PM the previous day",
            ],
        },
    },
    "professional": {
        "board_label": "Announcements",
        "heading": "Project & Consultation Updates",
        "intro": "Site visits, package changes, handover notes and holiday notices — posted by the practice.",
        "search_placeholder": "Search project updates…",
        "empty": "No project updates yet.",
        "types": ["Consultation", "Site Visit", "Handover", "Holiday", "General"],
        "default_notice": {
            "title": "Free consultation this week",
            "category": "Consultation",
            "points": [
                "Share the site or service you need on the enquiry form",
                "Written packages are confirmed before work starts",
            ],
        },
    },
    "local": {
        "board_label": "Announcements",
        "heading": "Shop & Service Updates",
        "intro": "Opening hours, seasonal offers, new arrivals and holiday notices — posted by the business.",
        "search_placeholder": "Search updates…",
        "empty": "No updates yet.",
        "types": ["Offer", "Hours", "New Stock", "Booking", "Holiday", "General"],
        "default_notice": {
            "title": "Walk in or book a slot",
            "category": "Booking",
            "points": [
                "Open six days a week — call ahead for large orders",
                "Home service and bulk bookings available on request",
            ],
        },
    },
}


def category_key(category: Optional[str]) -> str:
    return str(category or "school").strip().lower() or "school"


def notice_copy_for(category: Optional[str]) -> Dict[str, Any]:
    """Built-in notice vocabulary for one vertical (generic fallback)."""
    row = NOTICE_COPY.get(category_key(category))
    out = dict(GENERIC)
    out.update(row or {})
    types = out.get("types")
    if not isinstance(types, list) or not types:
        out["types"] = list(GENERIC["types"])
    else:
        out["types"] = [str(t) for t in types if str(t).strip()][:20] or list(GENERIC["types"])
    default = out.get("default_notice")
    if not isinstance(default, dict):
        default = dict(GENERIC["default_notice"])
    else:
        default = {**GENERIC["default_notice"], **default}
    out["default_notice"] = default
    return out


def notice_types_for(category: Optional[str]) -> List[str]:
    return list(notice_copy_for(category)["types"])

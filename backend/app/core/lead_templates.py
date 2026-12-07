"""Default lead-automation sequences, one per industry category.

Copy is deliberately written as short, merge-tag driven paragraphs so the same
three-step drip works for every tenant: an instant acknowledgement, a value /
proof email, and a polite close. Tenants can edit their own copy later; super
admin edits the system template.

Merge tags: {name} {brand} {phone} {category}
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List

from sqlalchemy.orm import Session

log = logging.getLogger("eduvault.lead_templates")

CATEGORY_LEAD_COPY: Dict[str, Dict[str, str]] = {
    "school": {
        "ack": "Thank you for your admission enquiry at {brand}.",
        "hook": "Admissions are open from Nursery to Class XII for the new session.",
        "proof": "Parents choose us for a 98% board pass rate, a 1:18 teacher-student ratio and teachers who know every child by name.",
        "cta": "Book a campus tour",
        "cta_note": "Campus tours run Monday to Saturday, 9 AM to 4 PM.",
    },
    "coaching": {
        "ack": "Thank you for your interest in {brand}.",
        "hook": "New batches for JEE, NEET and CUET begin every month with a free demo class.",
        "proof": "Our batches stay small so every doubt is heard, and weekly tests rank students against the national curve.",
        "cta": "Book a free demo class",
        "cta_note": "Demo classes are held on weekdays at 6 PM and Sundays at 11 AM.",
    },
    "university": {
        "ack": "Thank you for your interest in {brand}.",
        "hook": "Applications for the next intake are open across our degree programmes.",
        "proof": "We run a 92% placement rate with 180+ recruiting partners, and every programme includes an industry internship.",
        "cta": "Speak to an admission counsellor",
        "cta_note": "Counsellors answer calls Monday to Saturday, 10 AM to 6 PM.",
    },
    "digital_marketing": {
        "ack": "Thank you for reaching out to {brand}.",
        "hook": "We start every engagement with a free growth audit before proposing any retainer.",
        "proof": "Our senior-only pods have shipped 240+ growth programmes and report against pipeline, not impressions.",
        "cta": "Get a free growth audit",
        "cta_note": "The audit takes 30 minutes and you keep the findings either way.",
    },
    "real_estate": {
        "ack": "Thank you for your property enquiry at {brand}.",
        "hook": "We shortlist RERA-verified inventory and arrange site visits within 24 hours.",
        "proof": "Every recommendation starts with a title check and a price comparison against recent registrations, so you decide with evidence.",
        "cta": "Schedule a site visit",
        "cta_note": "Advisors are available all seven days, 10 AM to 7 PM.",
    },
    "pharmacy": {
        "ack": "Thank you for contacting {brand}.",
        "hook": "Prescriptions and wellness orders are verified by a registered pharmacist before dispatch.",
        "proof": "Locally placed orders before 6 PM are delivered the same day with a GST invoice for reimbursement claims.",
        "cta": "Place an order",
        "cta_note": "For refills, just reply with your prescription and we will set a monthly reminder.",
    },
    "pathology": {
        "ack": "Thank you for your test enquiry at {brand}.",
        "hook": "Home sample collection is available from 6 AM to 8 PM across the city.",
        "proof": "Routine reports are released within six hours on WhatsApp and email, with reference ranges explained.",
        "cta": "Book a test or home collection",
        "cta_note": "Most blood panels need 10 to 12 hours of fasting; water is fine.",
    },
    "tax": {
        "ack": "Thank you for contacting {brand}.",
        "hook": "We are accepting filings for the current season with a free document check.",
        "proof": "Every return is prepared by a credentialed accountant and reviewed before e-filing, so notices are handled by the same team.",
        "cta": "Book a free tax review",
        "cta_note": "Fees are quoted in writing before any work begins.",
    },
    "gym": {
        "ack": "Thank you for your interest in {brand}.",
        "hook": "Your first session is free and includes a body-composition scan.",
        "proof": "Every new member starts with a movement screen and a 12-week plan built around one clear goal, with coaches on the floor all day.",
        "cta": "Claim a free trial session",
        "cta_note": "The gym is open 6 AM to 11 PM, all seven days.",
    },
    "hospital": {
        "ack": "Thank you for your appointment enquiry at {brand}.",
        "hook": "OPD slots are open from 8 AM to 9 PM, seven days a week.",
        "proof": "Diagnostics, consultants and the ICU sit on one campus, so most patients leave with a plan the same day.",
        "cta": "Book an appointment",
        "cta_note": "For emergencies our ambulance line is answered 24x7.",
    },
}

DEFAULT_CATEGORY = "school"

MERGE_TAGS = ("{name}", "{brand}", "{phone}", "{category}")


def copy_for(category: str) -> Dict[str, str]:
    return CATEGORY_LEAD_COPY.get((category or "").strip().lower(), CATEGORY_LEAD_COPY[DEFAULT_CATEGORY])


def category_title(category: str) -> str:
    labels = {
        "school": "School",
        "coaching": "Coaching",
        "university": "University",
        "digital_marketing": "Digital Marketing",
        "real_estate": "Real Estate",
        "pharmacy": "Pharmacy",
        "pathology": "Pathology",
        "tax": "Tax & Accounting",
        "gym": "Gym & Fitness",
        "hospital": "Hospital & Clinic",
    }
    return labels.get((category or "").strip().lower(), "Business")


def merge(text: str, ctx: Dict[str, Any]) -> str:
    out = text or ""
    for key, value in {
        "{name}": ctx.get("name") or "there",
        "{brand}": ctx.get("brand") or "our team",
        "{phone}": ctx.get("phone") or "",
        "{category}": ctx.get("category") or "",
    }.items():
        out = out.replace(key, str(value))
    return out


def steps_for(category: str) -> List[Dict[str, Any]]:
    """Three steps: instant ack (0h), proof (48h), polite close (7 days)."""
    copy = copy_for(category)
    ack = (
        f"Hi {{name}},\n\n"
        f"{copy['ack']}\n\n"
        f"{copy['hook']}\n\n"
        f"If it is easier, reply to this email and our team will call you on {{phone}} at a time that suits you.\n\n"
        f"{copy['cta_note']}\n\n"
        f"Warm regards,\n{{brand}}"
    )
    value = (
        f"Hi {{name}},\n\n"
        f"{copy['proof']}\n\n"
        f"If it helps, we can share the full details before you decide — no obligation at all.\n\n"
        f"{copy['cta']}: just reply to this email and we will send it over.\n\n"
        f"Warm regards,\n{{brand}}"
    )
    close = (
        "Hi {name},\n\n"
        "I did not want to keep filling your inbox, so this is a short one.\n\n"
        "If you are still considering {brand}, reply with a single question and we will answer it properly.\n\n"
        "And if the timing is not right, tell us and we will close your enquiry with no follow-ups.\n\n"
        "Warm regards,\n{brand}"
    )
    subject_tail = category_title(category)
    return [
        {
            "step_no": 1,
            "delay_hours": 0,
            "subject": "Thank you for your enquiry - {brand}",
            "body": ack,
        },
        {
            "step_no": 2,
            "delay_hours": 48,
            "subject": f"Why {subject_tail.lower()} families choose {{brand}}",
            "body": value,
        },
        {
            "step_no": 3,
            "delay_hours": 168,
            "subject": "Still thinking about {brand}?",
            "body": close,
        },
    ]


def seed_lead_sequences(db: Session) -> int:
    """Create the platform system sequence per category. Idempotent."""
    from app.models.models import LeadSequence, LeadSequenceStep

    created = 0
    for category in CATEGORY_LEAD_COPY:
        name = f"{category_title(category)} - new lead follow-up"
        seq = (
            db.query(LeadSequence)
            .filter(
                LeadSequence.owner_key == "platform",
                LeadSequence.category == category,
                LeadSequence.is_system.is_(True),
            )
            .first()
        )
        if seq is None:
            seq = LeadSequence(
                school_id=None,
                owner_key="platform",
                category=category,
                name=name,
                trigger="new_lead",
                is_active=True,
                is_system=True,
            )
            db.add(seq)
            db.flush()
            created += 1
        existing = {s.step_no for s in db.query(LeadSequenceStep).filter(LeadSequenceStep.sequence_id == seq.id)}
        for step in steps_for(category):
            if step["step_no"] in existing:
                continue
            db.add(
                LeadSequenceStep(
                    sequence_id=seq.id,
                    step_no=step["step_no"],
                    delay_hours=step["delay_hours"],
                    channel="email",
                    subject=step["subject"],
                    body=step["body"],
                )
            )
    db.commit()
    if created:
        log.info("Seeded %s lead sequence(s)", created)
    return created


def sequence_for_category(db: Session, category: str):
    """The active system sequence for a category (or the school default)."""
    from app.models.models import LeadSequence

    key = (category or "").strip().lower()
    for candidate in (key, DEFAULT_CATEGORY):
        seq = (
            db.query(LeadSequence)
            .filter(
                LeadSequence.owner_key == "platform",
                LeadSequence.category == candidate,
                LeadSequence.is_system.is_(True),
                LeadSequence.is_active.is_(True),
            )
            .first()
        )
        if seq is not None:
            return seq
    return None


def text_to_paragraphs(body: str) -> List[str]:
    return [chunk.strip() for chunk in (body or "").split("\n\n") if chunk.strip()]

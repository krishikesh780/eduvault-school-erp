"""Validation for public website enquiry / newsletter submits."""

from __future__ import annotations

import re

_PHONE_DIGITS_MIN = 10
_PHONE_DIGITS_MAX = 15
_NAME_MIN = 2
_NAME_MAX = 140
_EMAIL_MAX = 160
_MESSAGE_MIN = 10
_MESSAGE_MAX = 5000
_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", re.IGNORECASE)


def _phone_digits(phone: str) -> str:
    return re.sub(r"\D", "", phone or "")


def validate_public_inquiry_lead(
    *,
    name: str,
    phone: str,
    email: str,
    message: str,
    is_newsletter: bool = False,
) -> str | None:
    """Return user-facing error detail, or None when valid."""
    if is_newsletter:
        lead_email = (email or "").strip()
        if not lead_email:
            return "Please enter your email address."
        if len(lead_email) > _EMAIL_MAX or not _EMAIL_RE.match(lead_email):
            return "Please enter a valid email address."
        return None

    lead_name = (name or "").strip()
    lead_phone = (phone or "").strip()
    lead_email = (email or "").strip()
    lead_message = (message or "").strip()

    if len(lead_name) < _NAME_MIN:
        return f"Please enter your name (at least {_NAME_MIN} characters)."
    if len(lead_name) > _NAME_MAX:
        return f"Name is too long (max {_NAME_MAX} characters)."
    if not lead_phone:
        return "Please enter your phone number."
    digits = _phone_digits(lead_phone)
    if len(digits) < _PHONE_DIGITS_MIN or len(digits) > _PHONE_DIGITS_MAX:
        return f"Enter a valid phone number ({_PHONE_DIGITS_MIN}–{_PHONE_DIGITS_MAX} digits)."
    if not lead_email:
        return "Please enter a valid email address."
    if len(lead_email) > _EMAIL_MAX or not _EMAIL_RE.match(lead_email):
        return "Please enter a valid email address."
    if len(lead_message) < _MESSAGE_MIN:
        return f"Please describe your inquiry (at least {_MESSAGE_MIN} characters)."
    if len(lead_message) > _MESSAGE_MAX:
        return f"Message is too long (max {_MESSAGE_MAX} characters)."
    return None
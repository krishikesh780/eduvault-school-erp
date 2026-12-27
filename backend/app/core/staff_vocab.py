"""Per-industry Staff & Roles vocabulary (roles, permission labels, field label).

The Staff & Roles module is shared by every vertical, so a gym must never be
offered "Principal / Accountant" or be asked for a "Subject / Dept", and a tax
firm must not see "View students". Permission **codes** stay stable
(`module.action`) because every guard, `LEGACY_PERM_TO_CODES` mapping and
existing `RolePermission` row is keyed by them — only the labels, groups, role
presets and the profile field label are per-category data.

Source of truth order:
  built-in defaults (this file)  ->  website_categories.config_json (Super Admin)
  ->  theme_controls.lists (per client override)
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

# ---------------------------------------------------------------------------
# The supported code set. Codes are the contract; labels are data.
# (code, module, fallback label, fallback group)
# ---------------------------------------------------------------------------
CODE_CATALOG: List[tuple] = [
    ("students.read", "students", "View students", "Campus"),
    ("students.write", "students", "Create / edit students", "Campus"),
    ("students.export", "students", "Export student data", "Campus"),
    ("admissions.read", "admissions", "View admission applications", "Campus"),
    ("admissions.write", "admissions", "Create / edit admission applications", "Campus"),
    ("admissions.enroll", "admissions", "Enroll an applicant", "Campus"),
    ("attendance.read", "attendance", "View attendance", "Campus"),
    ("attendance.write", "attendance", "Mark / edit attendance", "Campus"),
    ("fees.read", "fees", "View fee register", "Finance"),
    ("fees.write", "fees", "Create / edit fee records", "Finance"),
    ("fees.collect", "fees", "Collect fee payments", "Finance"),
    ("notices.read", "notices", "View notices", "Communication"),
    ("notices.write", "notices", "Publish / edit notices", "Communication"),
    ("inventory.read", "inventory", "View stock & expiry", "Stock"),
    ("inventory.write", "inventory", "Add / edit stock & batches", "Stock"),
    ("purchases.read", "purchases", "View purchase bills", "Stock"),
    ("purchases.write", "purchases", "Enter / import purchase bills", "Stock"),
    ("sales.read", "sales", "View sales bills", "Billing"),
    ("sales.write", "sales", "Create / edit sales bills", "Billing"),
    ("catalog.read", "catalog", "View public price list draft", "Public List"),
    ("catalog.publish", "catalog", "Publish / unpublish price list", "Public List"),
    ("staff.read", "staff", "View staff", "Administration"),
    ("staff.write", "staff", "Invite / manage staff", "Administration"),
    ("website.read", "website", "View website", "Growth"),
    ("website.request", "website", "Request website changes", "Growth"),
    ("website.manage", "website", "Manage website", "Growth"),
    ("website.reviews", "website", "Moderate customer reviews", "Growth"),
    ("inquiries.read", "inquiries", "View enquiries", "Inquiries"),
    ("inquiries.write", "inquiries", "Reply / convert enquiries", "Inquiries"),
    ("materials.read", "materials", "View study materials", "Academics"),
    ("materials.write", "materials", "Upload / edit study materials", "Academics"),
    ("diary.read", "diary", "View daily diary", "Academics"),
    ("diary.write", "diary", "Write daily diary", "Academics"),
    ("reports.read", "reports", "View reports & analytics", "Reports"),
    ("auth.users.manage", "auth", "Manage users", "Administration"),
    ("auth.roles.manage", "auth", "Manage custom roles", "Administration"),
    ("audit.read", "audit", "View audit log", "Administration"),
]

ALL_CODES: List[str] = [row[0] for row in CODE_CATALOG]

# Legacy flag <-> codes lives in ONE place (`core/perm_codes.py`) so this vocab
# cannot disagree with the guards when a code moves between modules.
from app.core.perm_codes import LEGACY_PERM_TO_CODES as LEGACY_BY_CODE  # noqa: E402

# Which legacy flags a code turns on (inverse map).
_LEGACY_FOR: Dict[str, tuple] = {}
for _key, _codes in LEGACY_BY_CODE.items():
    for _code in _codes:
        _LEGACY_FOR.setdefault(_code, ())
        _LEGACY_FOR[_code] = _LEGACY_FOR[_code] + (_key,)


GENERIC: Dict[str, Any] = {
    "role_field_label": "Team / Desk",
    "default_role": "enquiry_desk",
    "roles": [
        {"key": "manager", "label": "Manager", "is_system": True,
         "permissions": ["staff.read", "staff.write", "reports.read", "notices.read", "notices.write"]},
        {"key": "member", "label": "Team Member", "is_system": True,
         "permissions": ["notices.read", "reports.read"]},
        {"key": "front_desk", "label": "Front Desk", "is_system": True,
         "permissions": ["students.read", "admissions.read", "notices.read"]},
        {"key": "viewer", "label": "Viewer", "is_system": True,
         "permissions": ["notices.read", "reports.read"]},
    ],
    "permissions": {},
}

# ---------------------------------------------------------------------------
# Minimum role model.
#
# Every business category runs the same three website jobs — edit the website,
# publish notices, answer enquiries — plus one admin for the team itself. Those
# four cards are shown first; the category's domain roles (Teacher, Trainer,
# Doctor, Accountant ...) stay available under "More roles".
#
# Keyed by `module.action`. Labels are per-vertical data.
# ---------------------------------------------------------------------------
_ESSENTIAL_LABELS: Dict[str, Dict[str, str]] = {
    "school": {
        "website_editor": "Website & Content",
        "notice_publisher": "Notice Board",
        "enquiry_desk": "Admission Enquiry",
        "team_admin": "Office Admin",
    },
    "coaching": {
        "website_editor": "Website & Content",
        "notice_publisher": "Notice Board",
        "enquiry_desk": "Batch Enquiry",
        "team_admin": "Academy Admin",
    },
    "university": {
        "website_editor": "Website & Content",
        "notice_publisher": "Notice Board",
        "enquiry_desk": "Admissions Desk",
        "team_admin": "Department Admin",
    },
    "gym": {
        "website_editor": "Website & Content",
        "notice_publisher": "Studio Updates",
        "enquiry_desk": "Enquiry Desk",
        "team_admin": "Studio Admin",
    },
    "hospital": {
        "website_editor": "Website & Content",
        "notice_publisher": "Hospital Notices",
        "enquiry_desk": "Patient Enquiry",
        "team_admin": "Hospital Admin",
    },
    "pathology": {
        "website_editor": "Website & Content",
        "notice_publisher": "Lab Notices",
        "enquiry_desk": "Test Enquiry",
        "team_admin": "Lab Admin",
    },
    "pharmacy": {
        "website_editor": "Website & Content",
        "notice_publisher": "Store Updates",
        "enquiry_desk": "Enquiry Desk",
        "team_admin": "Store Admin",
    },
    "tax": {
        "website_editor": "Website & Content",
        "notice_publisher": "Client Announcements",
        "enquiry_desk": "Client Enquiry",
        "team_admin": "Firm Admin",
    },
    "real_estate": {
        "website_editor": "Website & Content",
        "notice_publisher": "Project Updates",
        "enquiry_desk": "Site Visit Desk",
        "team_admin": "Sales Admin",
    },
    "digital_marketing": {
        "website_editor": "Website & Content",
        "notice_publisher": "Announcements",
        "enquiry_desk": "Lead Desk",
        "team_admin": "Agency Admin",
    },
    "factory": {
        "website_editor": "Website & Content",
        "notice_publisher": "Dispatch Updates",
        "enquiry_desk": "Buyer Enquiry",
        "team_admin": "Works Admin",
    },
    "local_service": {
        "website_editor": "Website & Content",
        "notice_publisher": "Studio Updates",
        "enquiry_desk": "Booking Desk",
        "team_admin": "Studio Admin",
    },
    "professional": {
        "website_editor": "Website & Content",
        "notice_publisher": "Project Updates",
        "enquiry_desk": "Consultation Desk",
        "team_admin": "Practice Admin",
    },
}

# Enquiry wording per vertical: (view label, reply label, group label).
_INQUIRY_COPY: Dict[str, tuple] = {
    "school": ("View admission enquiries", "Reply / convert enquiries", "Enquiries"),
    "coaching": ("View batch enquiries", "Reply / convert enquiries", "Enquiries"),
    "university": ("View admission enquiries", "Reply / convert enquiries", "Enquiries"),
    "gym": ("View membership enquiries", "Reply / convert enquiries", "Enquiries"),
    "hospital": ("View patient enquiries", "Reply / convert enquiries", "Patient Enquiries"),
    "pathology": ("View test enquiries", "Reply / convert enquiries", "Enquiries"),
    "pharmacy": ("View refill enquiries", "Reply / convert enquiries", "Enquiries"),
    "tax": ("View client enquiries", "Reply / convert enquiries", "Enquiries"),
    "real_estate": ("View property enquiries", "Reply / convert enquiries", "Enquiries"),
    "digital_marketing": ("View lead enquiries", "Reply / convert enquiries", "Enquiries"),
    "factory": ("View buyer enquiries", "Reply / convert enquiries", "Buyer Enquiries"),
    "local_service": ("View booking enquiries", "Reply / convert enquiries", "Enquiries"),
    "professional": ("View consultation leads", "Reply / convert enquiries", "Enquiries"),
    "pg": ("View stay enquiries", "Reply / convert enquiries", "Enquiries"),
    "food": ("View order enquiries", "Reply / convert enquiries", "Enquiries"),
}

_ESSENTIAL_DEFAULT_LABELS = {
    "website_editor": "Website & Content",
    "notice_publisher": "Notice Board",
    "enquiry_desk": "Enquiry Desk",
    "team_admin": "Office Admin",
}

_ESSENTIAL_PERMISSIONS: Dict[str, List[str]] = {
    # Kept deliberately non-overlapping: the three website jobs must not bleed
    # into each other, otherwise `manage_notices` / `manage_inquiries` would
    # light up for the wrong person.
    "website_editor": ["website.read", "website.manage", "website.reviews"],
    "notice_publisher": ["notices.read", "notices.write"],
    "enquiry_desk": ["inquiries.read", "inquiries.write", "students.read", "admissions.read"],
    "team_admin": [
        "staff.read", "staff.write", "auth.users.manage", "auth.roles.manage",
        "audit.read", "reports.read",
        "website.read", "website.manage", "website.reviews",
        "notices.read", "notices.write",
        "inquiries.read", "inquiries.write",
    ],
}

_ESSENTIAL_META: Dict[str, Dict[str, Any]] = {
    "website_editor": {
        "job_title": "Keeps the website current",
        "caps": ["Edit website pages", "Publish changes", "Moderate reviews"],
    },
    "notice_publisher": {
        "job_title": "Runs the notice board",
        "caps": ["Post notices", "Pin important news", "Edit / remove notices"],
    },
    "enquiry_desk": {
        "job_title": "Answers new enquiries",
        "caps": ["See enquiries", "Reply / convert", "Open contact records"],
    },
    "team_admin": {
        "job_title": "Runs the account",
        "caps": ["Invite staff", "Create custom roles", "View audit log"],
    },
}


def _essential_roles(key: str = "") -> List[Dict[str, Any]]:
    """The four minimum roles, labelled for one business category."""
    labels = _ESSENTIAL_LABELS.get(key) or _ESSENTIAL_DEFAULT_LABELS
    tiers = ("website_editor", "notice_publisher", "enquiry_desk", "team_admin")
    return [
        {
            "key": role_key,
            "label": labels[role_key],
            "tier": "essential",
            "job_title": _ESSENTIAL_META[role_key]["job_title"],
            "caps": list(_ESSENTIAL_META[role_key]["caps"]),
            "is_system": True,
            "permissions": list(_ESSENTIAL_PERMISSIONS[role_key]),
        }
        for role_key in tiers
    ]


def _as_extra(role: Dict[str, Any]) -> Dict[str, Any]:
    """Domain role (Teacher, Trainer, Doctor ...) shown under "More roles"."""
    return {
        **role,
        "tier": role.get("tier") or "extra",
        "job_title": role.get("job_title") or "",
        "caps": list(role.get("caps") or []),
    }


def _edu_roles() -> List[Dict[str, Any]]:
    return [
        {"key": "principal", "label": "Principal", "is_system": True, "permissions": [
            "students.read", "students.write", "students.export",
            "admissions.read", "admissions.write", "admissions.enroll",
            "attendance.read", "attendance.write",
            "fees.read",
            "notices.read", "notices.write",
            "staff.read", "staff.write",
            "website.read", "website.request",
            "materials.read", "materials.write",
            "diary.read", "diary.write",
            "reports.read", "audit.read",
        ]},
        {"key": "coordinator", "label": "Coordinator", "is_system": True, "permissions": [
            "students.read", "students.write",
            "admissions.read", "admissions.write", "admissions.enroll",
            "attendance.read", "attendance.write",
            "notices.read", "notices.write",
            "materials.read", "materials.write",
            "diary.read", "diary.write",
            "reports.read",
        ]},
        {"key": "teacher", "label": "Teacher", "is_system": True, "permissions": [
            "students.read", "attendance.read", "attendance.write",
            "materials.read", "materials.write",
            "diary.read", "diary.write",
            "notices.read", "fees.read",
        ]},
        {"key": "accountant", "label": "Accountant", "is_system": True, "permissions": [
            "students.read", "fees.read", "fees.write", "fees.collect", "reports.read",
        ]},
        {"key": "front_desk", "label": "Front Desk", "is_system": True, "permissions": [
            "students.read", "admissions.read", "admissions.write",
            "notices.read", "website.read",
        ]},
        {"key": "viewer", "label": "Viewer", "is_system": True, "permissions": [
            "students.read", "admissions.read", "attendance.read", "fees.read",
            "notices.read", "staff.read", "materials.read", "diary.read", "website.read",
        ]},
    ]


def _gym_roles() -> List[Dict[str, Any]]:
    return [
        {"key": "owner", "label": "Owner", "is_system": True, "permissions": [
            "students.read", "students.write", "students.export",
            "attendance.read", "attendance.write",
            "fees.read", "fees.write", "fees.collect",
            "notices.read", "notices.write",
            "staff.read", "staff.write",
            "website.read", "website.request", "website.manage",
            "reports.read", "auth.users.manage", "auth.roles.manage",
        ]},
        {"key": "manager", "label": "Studio Manager", "is_system": True, "permissions": [
            "students.read", "students.write",
            "attendance.read", "attendance.write",
            "fees.read", "fees.write", "fees.collect",
            "notices.read", "notices.write",
            "staff.read", "reports.read",
        ]},
        {"key": "trainer", "label": "Trainer", "is_system": True, "permissions": [
            "students.read", "attendance.read", "attendance.write", "notices.read",
        ]},
        {"key": "front_desk", "label": "Reception", "is_system": True, "permissions": [
            "students.read", "students.write", "fees.read", "fees.collect",
            "attendance.read", "notices.read",
        ]},
        {"key": "viewer", "label": "Viewer", "is_system": True, "permissions": [
            "students.read", "attendance.read", "fees.read", "notices.read", "reports.read",
        ]},
    ]


def _clinic_roles() -> List[Dict[str, Any]]:
    return [
        {"key": "owner", "label": "Owner / Director", "is_system": True, "permissions": [
            "students.read", "students.write", "students.export",
            "attendance.read", "attendance.write",
            "fees.read", "fees.write", "fees.collect",
            "notices.read", "notices.write",
            "staff.read", "staff.write",
            "website.read", "website.request", "website.manage",
            "reports.read", "auth.users.manage", "auth.roles.manage",
        ]},
        {"key": "manager", "label": "Practice Manager", "is_system": True, "permissions": [
            "students.read", "students.write", "attendance.read",
            "fees.read", "fees.write", "fees.collect",
            "notices.read", "notices.write", "staff.read", "reports.read",
        ]},
        {"key": "doctor", "label": "Doctor / Consultant", "is_system": True, "permissions": [
            "students.read", "attendance.read", "notices.read", "reports.read",
        ]},
        {"key": "front_desk", "label": "Front Desk", "is_system": True, "permissions": [
            "students.read", "students.write", "admissions.read", "admissions.write",
            "fees.read", "fees.collect", "notices.read",
        ]},
        {"key": "viewer", "label": "Viewer", "is_system": True, "permissions": [
            "students.read", "notices.read", "reports.read",
        ]},
    ]


def _pharmacy_roles() -> List[Dict[str, Any]]:
    """Pharmacy store: owner, store manager, pharmacist, counter, viewer.

    Inventory / purchase / sale / catalog codes are granted here so the store
    gets working job cards the moment the module is switched on, while every
    one of them stays grantable to a custom role too.
    """
    stock_read = ["inventory.read", "purchases.read", "sales.read"]
    return [
        {"key": "owner", "label": "Store Owner", "is_system": True, "permissions": [
            "students.read", "students.write", "students.export",
            "inventory.read", "inventory.write",
            "purchases.read", "purchases.write",
            "sales.read", "sales.write",
            "catalog.read", "catalog.publish",
            "fees.read", "fees.write", "fees.collect",
            "notices.read", "notices.write",
            "staff.read", "staff.write",
            "website.read", "website.request", "website.manage",
            "reports.read", "auth.users.manage", "auth.roles.manage",
        ]},
        {"key": "manager", "label": "Store Manager", "is_system": True, "permissions": [
            "students.read", "students.write",
            "inventory.read", "inventory.write",
            "purchases.read", "purchases.write",
            "sales.read", "sales.write",
            "catalog.read",
            "fees.read", "fees.write", "fees.collect",
            "notices.read", "notices.write", "staff.read", "reports.read",
        ]},
        {"key": "pharmacist", "label": "Pharmacist", "is_system": True, "permissions": [
            *stock_read, "inventory.write", "sales.write", "catalog.read",
            "students.read", "notices.read", "reports.read",
        ]},
        {"key": "counter", "label": "Counter / Billing", "is_system": True, "permissions": [
            "students.read", "sales.read", "sales.write", "fees.collect", "inventory.read", "notices.read",
        ]},
        {"key": "viewer", "label": "Viewer", "is_system": True, "permissions": [
            *stock_read, "students.read", "notices.read", "reports.read",
        ]},
    ]


def _professional_roles() -> List[Dict[str, Any]]:
    """Tax, accounting, agency, real estate — client + project work, no campus."""
    return [
        {"key": "owner", "label": "Owner / Partner", "is_system": True, "permissions": [
            "students.read", "students.write", "students.export",
            "fees.read", "fees.write", "fees.collect",
            "notices.read", "notices.write",
            "staff.read", "staff.write",
            "website.read", "website.request", "website.manage",
            "reports.read", "auth.users.manage", "auth.roles.manage",
        ]},
        {"key": "manager", "label": "Manager", "is_system": True, "permissions": [
            "students.read", "students.write",
            "fees.read", "fees.write", "fees.collect",
            "notices.read", "notices.write", "staff.read", "reports.read",
        ]},
        {"key": "associate", "label": "Associate", "is_system": True, "permissions": [
            "students.read", "students.write", "fees.read", "notices.read", "reports.read",
        ]},
        {"key": "front_desk", "label": "Front Desk", "is_system": True, "permissions": [
            "students.read", "admissions.read", "admissions.write",
            "fees.read", "fees.collect", "notices.read",
        ]},
        {"key": "viewer", "label": "Viewer", "is_system": True, "permissions": [
            "students.read", "fees.read", "notices.read", "reports.read",
        ]},
    ]


STAFF_VOCAB: Dict[str, Dict[str, Any]] = {
    "school": {
        "role_field_label": "Subject / Dept",
        "default_role": "teacher",
        "roles": _edu_roles(),
        "permissions": {
            "students.read": {"label": "View students", "group": "Students"},
            "students.write": {"label": "Create / edit students", "group": "Students"},
            "students.export": {"label": "Export student data", "group": "Students"},
            "admissions.read": {"label": "View admission applications", "group": "Admissions"},
            "admissions.write": {"label": "Create / edit applications", "group": "Admissions"},
            "admissions.enroll": {"label": "Enroll an applicant", "group": "Admissions"},
            "attendance.read": {"label": "View attendance", "group": "Attendance"},
            "attendance.write": {"label": "Mark / edit attendance", "group": "Attendance"},
            "fees.read": {"label": "View fee register", "group": "Fees"},
            "fees.write": {"label": "Create / edit fee records", "group": "Fees"},
            "fees.collect": {"label": "Collect fee payments", "group": "Fees"},
            "notices.read": {"label": "View notices", "group": "Notices"},
            "notices.write": {"label": "Publish / edit notices", "group": "Notices"},
            "staff.read": {"label": "View staff", "group": "Staff"},
            "staff.write": {"label": "Invite / manage staff", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "website.manage": {"label": "Manage website", "group": "Website"},
            "website.reviews": {"label": "Moderate reviews", "group": "Website"},
            "materials.read": {"label": "View study materials", "group": "Study Material"},
            "materials.write": {"label": "Upload / edit study materials", "group": "Study Material"},
            "diary.read": {"label": "View daily diary", "group": "Diary"},
            "diary.write": {"label": "Write daily diary", "group": "Diary"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "auth.users.manage": {"label": "Manage users", "group": "Administration"},
            "auth.roles.manage": {"label": "Manage custom roles", "group": "Administration"},
            "audit.read": {"label": "View audit log", "group": "Administration"},
        },
    },
    "coaching": {
        "role_field_label": "Subject / Batch",
        "default_role": "faculty",
        "roles": [
            {"key": "director", "label": "Director", "is_system": True, "permissions": [
                "students.read", "students.write", "students.export",
                "admissions.read", "admissions.write", "admissions.enroll",
                "attendance.read", "attendance.write", "fees.read", "fees.write", "fees.collect",
                "notices.read", "notices.write", "staff.read", "staff.write",
                "website.read", "website.request", "reports.read", "audit.read",
            ]},
            {"key": "faculty", "label": "Faculty", "is_system": True, "permissions": [
                "students.read", "attendance.read", "attendance.write",
                "materials.read", "materials.write", "diary.read", "diary.write", "notices.read",
            ]},
            {"key": "counsellor", "label": "Counsellor", "is_system": True, "permissions": [
                "students.read", "admissions.read", "admissions.write", "notices.read", "reports.read",
            ]},
            {"key": "accountant", "label": "Accountant", "is_system": True, "permissions": [
                "students.read", "fees.read", "fees.write", "fees.collect", "reports.read",
            ]},
            {"key": "front_desk", "label": "Front Desk", "is_system": True, "permissions": [
                "students.read", "admissions.read", "admissions.write", "notices.read",
            ]},
        ],
        "permissions": {
            "students.read": {"label": "View students", "group": "Students"},
            "students.write": {"label": "Create / edit students", "group": "Students"},
            "students.export": {"label": "Export student data", "group": "Students"},
            "admissions.read": {"label": "View enquiries", "group": "Admissions"},
            "admissions.write": {"label": "Create / edit enquiries", "group": "Admissions"},
            "admissions.enroll": {"label": "Enroll a student", "group": "Admissions"},
            "attendance.read": {"label": "View attendance", "group": "Attendance"},
            "attendance.write": {"label": "Mark attendance", "group": "Attendance"},
            "fees.read": {"label": "View fee register", "group": "Fees"},
            "fees.write": {"label": "Create / edit fee records", "group": "Fees"},
            "fees.collect": {"label": "Collect fee payments", "group": "Fees"},
            "notices.read": {"label": "View notices", "group": "Notices"},
            "notices.write": {"label": "Publish notices", "group": "Notices"},
            "staff.read": {"label": "View faculty", "group": "Staff"},
            "staff.write": {"label": "Invite / manage faculty", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "materials.read": {"label": "View study material", "group": "Study Material"},
            "materials.write": {"label": "Upload study material", "group": "Study Material"},
            "diary.read": {"label": "View diary", "group": "Diary"},
            "diary.write": {"label": "Write diary", "group": "Diary"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "audit.read": {"label": "View audit log", "group": "Administration"},
        },
    },
    "university": {
        "role_field_label": "Department",
        "default_role": "faculty",
        "roles": [
            {"key": "registrar", "label": "Registrar", "is_system": True, "permissions": [
                "students.read", "students.write", "students.export",
                "admissions.read", "admissions.write", "admissions.enroll",
                "notices.read", "notices.write", "staff.read", "staff.write",
                "website.read", "website.request", "reports.read", "audit.read",
            ]},
            {"key": "faculty", "label": "Faculty", "is_system": True, "permissions": [
                "students.read", "attendance.read", "attendance.write",
                "materials.read", "materials.write", "notices.read", "reports.read",
            ]},
            {"key": "hod", "label": "HOD", "is_system": True, "permissions": [
                "students.read", "attendance.read", "attendance.write",
                "materials.read", "materials.write", "notices.read", "notices.write", "reports.read",
            ]},
            {"key": "accountant", "label": "Accounts Officer", "is_system": True, "permissions": [
                "students.read", "fees.read", "fees.write", "fees.collect", "reports.read",
            ]},
            {"key": "front_desk", "label": "Front Desk", "is_system": True, "permissions": [
                "students.read", "admissions.read", "admissions.write", "notices.read",
            ]},
        ],
        "permissions": {
            "students.read": {"label": "View students", "group": "Students"},
            "students.write": {"label": "Create / edit student records", "group": "Students"},
            "students.export": {"label": "Export student data", "group": "Students"},
            "admissions.read": {"label": "View applications", "group": "Admissions"},
            "admissions.write": {"label": "Create / edit applications", "group": "Admissions"},
            "admissions.enroll": {"label": "Enroll an applicant", "group": "Admissions"},
            "attendance.read": {"label": "View attendance", "group": "Attendance"},
            "attendance.write": {"label": "Mark / edit attendance", "group": "Attendance"},
            "fees.read": {"label": "View fee register", "group": "Fees"},
            "fees.write": {"label": "Create / edit fee records", "group": "Fees"},
            "fees.collect": {"label": "Collect fee payments", "group": "Fees"},
            "notices.read": {"label": "View notices", "group": "Notices"},
            "notices.write": {"label": "Publish circulars", "group": "Notices"},
            "staff.read": {"label": "View staff", "group": "Staff"},
            "staff.write": {"label": "Invite / manage staff", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "materials.read": {"label": "View course material", "group": "Academics"},
            "materials.write": {"label": "Upload course material", "group": "Academics"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "audit.read": {"label": "View audit log", "group": "Administration"},
        },
    },
    "gym": {
        "role_field_label": "Batch / Shift",
        "default_role": "trainer",
        "roles": _gym_roles(),
        "permissions": {
            "students.read": {"label": "View members", "group": "Members"},
            "students.write": {"label": "Add / edit members", "group": "Members"},
            "students.export": {"label": "Export member list", "group": "Members"},
            "attendance.read": {"label": "View class attendance", "group": "Attendance"},
            "attendance.write": {"label": "Mark class attendance", "group": "Attendance"},
            "fees.read": {"label": "View memberships & dues", "group": "Memberships"},
            "fees.write": {"label": "Create / edit membership plans", "group": "Memberships"},
            "fees.collect": {"label": "Collect membership payments", "group": "Memberships"},
            "notices.read": {"label": "View studio updates", "group": "Announcements"},
            "notices.write": {"label": "Post studio updates", "group": "Announcements"},
            "staff.read": {"label": "View trainers & staff", "group": "Staff"},
            "staff.write": {"label": "Invite / manage trainers", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "website.manage": {"label": "Manage website", "group": "Website"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "auth.users.manage": {"label": "Manage logins", "group": "Administration"},
            "auth.roles.manage": {"label": "Manage custom roles", "group": "Administration"},
        },
    },
    "hospital": {
        "role_field_label": "Speciality / OPD",
        "default_role": "doctor",
        "roles": _clinic_roles(),
        "permissions": {
            "students.read": {"label": "View patients", "group": "Patients"},
            "students.write": {"label": "Add / edit patients", "group": "Patients"},
            "students.export": {"label": "Export patient list", "group": "Patients"},
            "admissions.read": {"label": "View appointments", "group": "Appointments"},
            "admissions.write": {"label": "Book / edit appointments", "group": "Appointments"},
            "attendance.read": {"label": "View OPD roster", "group": "OPD"},
            "attendance.write": {"label": "Update OPD roster", "group": "OPD"},
            "fees.read": {"label": "View billing", "group": "Billing"},
            "fees.write": {"label": "Create / edit bills", "group": "Billing"},
            "fees.collect": {"label": "Collect payments", "group": "Billing"},
            "notices.read": {"label": "View hospital notices", "group": "Announcements"},
            "notices.write": {"label": "Post hospital notices", "group": "Announcements"},
            "staff.read": {"label": "View doctors & staff", "group": "Staff"},
            "staff.write": {"label": "Invite / manage staff", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "website.manage": {"label": "Manage website", "group": "Website"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "auth.users.manage": {"label": "Manage logins", "group": "Administration"},
            "auth.roles.manage": {"label": "Manage custom roles", "group": "Administration"},
        },
    },
    "pathology": {
        "role_field_label": "Department",
        "default_role": "doctor",
        "roles": _clinic_roles(),
        "permissions": {
            "students.read": {"label": "View patients", "group": "Patients"},
            "students.write": {"label": "Add / edit patients", "group": "Patients"},
            "students.export": {"label": "Export patient list", "group": "Patients"},
            "admissions.read": {"label": "View test bookings", "group": "Bookings"},
            "admissions.write": {"label": "Book / edit tests", "group": "Bookings"},
            "attendance.read": {"label": "View collection schedule", "group": "Collection"},
            "attendance.write": {"label": "Update collection schedule", "group": "Collection"},
            "fees.read": {"label": "View billing", "group": "Billing"},
            "fees.write": {"label": "Create / edit bills", "group": "Billing"},
            "fees.collect": {"label": "Collect payments", "group": "Billing"},
            "notices.read": {"label": "View lab notices", "group": "Announcements"},
            "notices.write": {"label": "Post lab notices", "group": "Announcements"},
            "staff.read": {"label": "View lab staff", "group": "Staff"},
            "staff.write": {"label": "Invite / manage staff", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "website.manage": {"label": "Manage website", "group": "Website"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "auth.users.manage": {"label": "Manage logins", "group": "Administration"},
            "auth.roles.manage": {"label": "Manage custom roles", "group": "Administration"},
        },
    },
    "pharmacy": {
        "role_field_label": "Counter / Shift",
        "default_role": "counter",
        "roles": _pharmacy_roles(),
        "permissions": {
            "students.read": {"label": "View customers", "group": "Customers"},
            "inventory.read": {"label": "View stock & expiry", "group": "Stock"},
            "inventory.write": {"label": "Add / edit stock & batches", "group": "Stock"},
            "purchases.read": {"label": "View purchase bills", "group": "Stock"},
            "purchases.write": {"label": "Enter / import purchase bills", "group": "Stock"},
            "sales.read": {"label": "View sales bills", "group": "Billing"},
            "sales.write": {"label": "Create / edit sales bills", "group": "Billing"},
            "catalog.read": {"label": "View public price list draft", "group": "Public List"},
            "catalog.publish": {"label": "Publish / unpublish price list", "group": "Public List"},
            "students.write": {"label": "Add / edit customers", "group": "Customers"},
            "students.export": {"label": "Export customer list", "group": "Customers"},
            "admissions.read": {"label": "View refill requests", "group": "Orders"},
            "admissions.write": {"label": "Process refill requests", "group": "Orders"},
            "fees.read": {"label": "View sales & invoices", "group": "Billing"},
            "fees.write": {"label": "Create / edit invoices", "group": "Billing"},
            "fees.collect": {"label": "Collect payments", "group": "Billing"},
            "notices.read": {"label": "View store updates", "group": "Announcements"},
            "notices.write": {"label": "Post store updates", "group": "Announcements"},
            "staff.read": {"label": "View counter staff", "group": "Staff"},
            "staff.write": {"label": "Invite / manage staff", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "website.manage": {"label": "Manage website", "group": "Website"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "auth.users.manage": {"label": "Manage logins", "group": "Administration"},
            "auth.roles.manage": {"label": "Manage custom roles", "group": "Administration"},
        },
    },
    "tax": {
        "role_field_label": "Desk / Portfolio",
        "default_role": "associate",
        "roles": _professional_roles(),
        "permissions": {
            "students.read": {"label": "View clients", "group": "Clients"},
            "students.write": {"label": "Add / edit clients", "group": "Clients"},
            "students.export": {"label": "Export client list", "group": "Clients"},
            "admissions.read": {"label": "View intake requests", "group": "Intake"},
            "admissions.write": {"label": "Process intake requests", "group": "Intake"},
            "fees.read": {"label": "View engagements & invoices", "group": "Billing"},
            "fees.write": {"label": "Create / edit invoices", "group": "Billing"},
            "fees.collect": {"label": "Collect payments", "group": "Billing"},
            "notices.read": {"label": "View client announcements", "group": "Announcements"},
            "notices.write": {"label": "Post client announcements", "group": "Announcements"},
            "staff.read": {"label": "View team", "group": "Staff"},
            "staff.write": {"label": "Invite / manage team", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "website.manage": {"label": "Manage website", "group": "Website"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "auth.users.manage": {"label": "Manage logins", "group": "Administration"},
            "auth.roles.manage": {"label": "Manage custom roles", "group": "Administration"},
        },
    },
    "real_estate": {
        "role_field_label": "Project / Desk",
        "default_role": "associate",
        "roles": _professional_roles(),
        "permissions": {
            "students.read": {"label": "View leads & buyers", "group": "Leads"},
            "students.write": {"label": "Add / edit leads", "group": "Leads"},
            "students.export": {"label": "Export lead list", "group": "Leads"},
            "admissions.read": {"label": "View site-visit requests", "group": "Site Visits"},
            "admissions.write": {"label": "Schedule site visits", "group": "Site Visits"},
            "fees.read": {"label": "View bookings & payments", "group": "Payments"},
            "fees.write": {"label": "Create / edit bookings", "group": "Payments"},
            "fees.collect": {"label": "Collect payments", "group": "Payments"},
            "notices.read": {"label": "View project updates", "group": "Announcements"},
            "notices.write": {"label": "Post project updates", "group": "Announcements"},
            "staff.read": {"label": "View sales team", "group": "Staff"},
            "staff.write": {"label": "Invite / manage team", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "website.manage": {"label": "Manage website", "group": "Website"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "auth.users.manage": {"label": "Manage logins", "group": "Administration"},
            "auth.roles.manage": {"label": "Manage custom roles", "group": "Administration"},
        },
    },
    "digital_marketing": {
        "role_field_label": "Pod / Function",
        "default_role": "associate",
        "roles": _professional_roles(),
        "permissions": {
            "students.read": {"label": "View clients", "group": "Clients"},
            "students.write": {"label": "Add / edit clients", "group": "Clients"},
            "students.export": {"label": "Export client list", "group": "Clients"},
            "admissions.read": {"label": "View enquiries", "group": "Enquiries"},
            "admissions.write": {"label": "Qualify enquiries", "group": "Enquiries"},
            "fees.read": {"label": "View retainers & invoices", "group": "Billing"},
            "fees.write": {"label": "Create / edit invoices", "group": "Billing"},
            "fees.collect": {"label": "Collect payments", "group": "Billing"},
            "notices.read": {"label": "View team updates", "group": "Announcements"},
            "notices.write": {"label": "Post team updates", "group": "Announcements"},
            "staff.read": {"label": "View team", "group": "Staff"},
            "staff.write": {"label": "Invite / manage team", "group": "Staff"},
            "website.read": {"label": "View website", "group": "Website"},
            "website.request": {"label": "Request website changes", "group": "Website"},
            "website.manage": {"label": "Manage website", "group": "Website"},
            "reports.read": {"label": "View reports", "group": "Reports"},
            "auth.users.manage": {"label": "Manage logins", "group": "Administration"},
            "auth.roles.manage": {"label": "Manage custom roles", "group": "Administration"},
        },
    },
}

# Category aliases so a legacy/unknown key still resolves to a sensible family.
_FAMILY = {
    "clinic": "hospital",
    "lab": "pathology",
    "agency": "digital_marketing",
    "accounting": "tax",
    "realty": "real_estate",
    "fitness": "gym",
}


def category_key(category: Optional[str]) -> str:
    key = str(category or "school").strip().lower().replace("-", "_") or "school"
    return _FAMILY.get(key, key)


def _sanitize_roles(rows: Any, fallback: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    seen: set = set()
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        key = str(row.get("key") or row.get("label") or "").strip().lower()
        key = "".join(ch if ch.isalnum() or ch in "_" else "_" for ch in key).strip("_")[:40]
        label = str(row.get("label") or "").strip()[:60]
        if not key or not label or key in seen:
            continue
        seen.add(key)
        codes = [
            str(c) for c in (row.get("permissions") or [])
            if str(c).strip() in ALL_CODES
        ]
        out.append({
            "key": key,
            "label": label,
            "is_system": bool(row.get("is_system", True)),
            "permissions": list(dict.fromkeys(codes)),
            "tier": "essential" if row.get("tier") == "essential" else "extra",
            "job_title": str(row.get("job_title") or "").strip()[:80],
            "caps": [str(c).strip()[:40] for c in (row.get("caps") or []) if str(c).strip()][:4],
        })
    return out[:20] or fallback


def _sanitize_permission_labels(raw: Any, base: Dict[str, Dict[str, str]]) -> Dict[str, Dict[str, str]]:
    out = {code: dict(meta) for code, meta in base.items()}
    if isinstance(raw, dict):
        for code, meta in list(raw.items())[:60]:
            if code not in out or not isinstance(meta, dict):
                continue
            label = str(meta.get("label") or "").strip()[:80]
            group = str(meta.get("group") or "").strip()[:40]
            if label:
                out[code]["label"] = label
            if group:
                out[code]["group"] = group
    return out


def _catalog_role(role: Dict[str, Any], allowed: Dict[str, Any]) -> Dict[str, Any]:
    """One role card, with its codes reconciled against the RBAC catalogue.

    A role whose key exists in `SYSTEM_ROLES` (principal, teacher, accountant,
    front desk, viewer, coordinator, ...) is the *same* role the guards bind by
    `role_id`. Its card must therefore never be a second, hand-written list: the
    catalogue's codes come first and anything the vertical still declares is
    merged on top, both filtered to the codes this category may grant. A role
    that is not in the catalogue (trainer, faculty, doctor, ...) stays vertical
    data and keeps its own list.

    Before this, a card promised `materials.write` to a Principal while the
    bound role did not grant it, and a newly added catalog code never reached
    any card.
    """
    key = str(role.get("key") or "").strip().lower()
    shared = [code for code in _shared_role_codes().get(key, ()) if code in allowed]
    declared = [str(code) for code in (role.get("permissions") or []) if str(code) in allowed]
    if not shared:
        return {**role, "permissions": list(dict.fromkeys(declared))}
    return {**role, "permissions": list(dict.fromkeys(shared + declared))}


_SHARED_ROLE_CACHE: Optional[Dict[str, List[str]]] = None


def _shared_role_codes() -> Dict[str, List[str]]:
    """System-role slug -> codes, cached (the catalogue is import-time static)."""
    global _SHARED_ROLE_CACHE
    if _SHARED_ROLE_CACHE is None:
        from app.core.perm_codes import system_roles

        _SHARED_ROLE_CACHE = {
            slug: list(codes) for slug, (_name, codes) in system_roles().items()
        }
    return _SHARED_ROLE_CACHE


def staff_vocab_for(category: Optional[str]) -> Dict[str, Any]:
    """Built-in staff vocabulary for one vertical (generic fallback, no gaps).

    A vertical only offers the permission codes it declares, so a tax firm is
    never offered "Mark attendance" and a gym never sees `materials.write`.
    Codes stay `module.action`; only labels/groups change.
    """
    key = category_key(category)
    row = STAFF_VOCAB.get(key) or {}
    generic_labels = {
        code: {"label": label, "group": group} for code, _module, label, group in CODE_CATALOG
    }
    declared = row.get("permissions") or {}
    if declared:
        permissions = {
            code: {**generic_labels.get(code, {}), **meta}
            for code, meta in declared.items()
        }
    else:
        permissions = dict(generic_labels)
    # Universal minimum: every vertical can edit its own website, publish
    # notices and answer enquiries, even if its older seed forgot the code.
    read_label, write_label, group = _INQUIRY_COPY.get(
        key, ("View enquiries", "Reply / convert enquiries", "Enquiries")
    )
    universal = {
        "website.manage": {"label": "Manage website", "group": "Website"},
        "website.reviews": {"label": "Moderate reviews", "group": "Website"},
        "inquiries.read": {"label": read_label, "group": group},
        "inquiries.write": {"label": write_label, "group": group},
    }
    for code, meta in universal.items():
        permissions.setdefault(code, {**generic_labels.get(code, {}), **meta})
    roles = [
        _catalog_role(role, permissions)
        for role in (_essential_roles(key) + [_as_extra(r) for r in (row.get("roles") or GENERIC["roles"])])
    ]
    return {
        "role_field_label": row.get("role_field_label") or GENERIC["role_field_label"],
        "default_role": "enquiry_desk",
        "roles": roles,
        "permissions": permissions,
        "codes": list(permissions.keys()),
    }


def permission_catalog_for(category: Optional[str]) -> List[Dict[str, str]]:
    """Ordered (code, module, label, group) rows this vertical may grant."""
    vocab = staff_vocab_for(category)
    rows = []
    for code, module, _label, _group in CODE_CATALOG:
        meta = vocab["permissions"].get(code)
        if not meta:
            continue
        rows.append({
            "code": code,
            "module": module,
            "label": meta["label"],
            "group": meta["group"],
        })
    return rows


def allowed_codes_for(category: Optional[str]) -> set:
    return set(staff_vocab_for(category)["codes"])


def legacy_from_codes(codes) -> Dict[str, bool]:
    """Inverse of `LEGACY_PERM_TO_CODES`: codes -> the legacy flags nav reads."""
    granted = set(codes or ())
    out: Dict[str, bool] = {}
    for flag, required in LEGACY_BY_CODE.items():
        out[flag] = any(code in granted for code in required)
    return out


def codes_for_role_key(category: Optional[str], role_key: str) -> List[str]:
    vocab = staff_vocab_for(category)
    for role in vocab["roles"]:
        if role["key"] == role_key:
            return list(role["permissions"])
    return []

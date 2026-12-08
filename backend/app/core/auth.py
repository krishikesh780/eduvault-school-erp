from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Optional

from app.core.config import get_settings
from app.db.database import get_db
from app.models.auth_models import AuthUser, RefreshSession, Role, RolePermission, UserRole
from app.models.models import AdminTeamMember, School, SchoolStaffMember
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

security = HTTPBearer(auto_error=False)


def _access_ttl() -> int:
    return int(getattr(get_settings(), "ACCESS_TOKEN_TTL", 900) or 900)


ALL_ADMIN_PERMS = (
    "manage_saas_website",
    "manage_schools",
    "manage_domains",
    "manage_leads",
    "manage_team",
    "manage_db",
    "manage_automation",
    "manage_billing",
    "manage_themes",
    "manage_ai_studio",
    "manage_security",
)

ROLE_PERM_PRESETS = {
    "manager": {
        "manage_saas_website": True,
        "manage_schools": True,
        "manage_domains": True,
        "manage_leads": True,
        "manage_team": False,
        "manage_db": False,
        "manage_automation": True,
        "manage_billing": True,
        "manage_themes": True,
        "manage_ai_studio": True,
        "manage_security": False,
    },
    "editor": {
        "manage_saas_website": True,
        "manage_schools": False,
        "manage_domains": False,
        "manage_leads": True,
        "manage_team": False,
        "manage_db": False,
        "manage_automation": False,
        "manage_billing": False,
        "manage_themes": True,
        "manage_ai_studio": True,
        "manage_security": False,
    },
    "support": {
        "manage_saas_website": False,
        "manage_schools": True,
        "manage_domains": False,
        "manage_leads": True,
        "manage_team": False,
        "manage_db": False,
        "manage_automation": False,
        "manage_billing": False,
        "manage_themes": False,
        "manage_ai_studio": False,
        "manage_security": False,
    },
    "viewer": {
        "manage_saas_website": False,
        "manage_schools": True,
        "manage_domains": False,
        "manage_leads": False,
        "manage_team": False,
        "manage_db": False,
        "manage_automation": False,
        "manage_billing": False,
        "manage_themes": False,
        "manage_ai_studio": False,
        "manage_security": False,
    },
}


def full_admin_perms() -> dict:
    return {k: True for k in ALL_ADMIN_PERMS}


# ── Client (school) dashboard roles ─────────────────────────────────────────
ALL_SCHOOL_PERMS = (
    "manage_students",
    "manage_fees",
    "manage_materials",
    "manage_diary",
    "manage_attendance",
    "manage_staff",
    "manage_website",
    "manage_notices",
    "manage_inquiries",
)

SCHOOL_ROLE_PRESETS = {
    "school_admin": {
        "manage_students": True,
        "manage_fees": True,
        "manage_materials": True,
        "manage_diary": True,
        "manage_attendance": True,
        "manage_staff": True,
        "manage_website": True,
    },
    "teacher": {
        "manage_students": False,
        "manage_fees": False,
        "manage_materials": True,
        "manage_diary": True,
        "manage_attendance": True,
        "manage_staff": False,
        "manage_website": False,
    },
    "coordinator": {
        "manage_students": True,
        "manage_fees": False,
        "manage_materials": True,
        "manage_diary": True,
        "manage_attendance": True,
        "manage_staff": False,
        "manage_website": False,
    },
    "accountant": {
        "manage_students": True,
        "manage_fees": True,
        "manage_materials": False,
        "manage_diary": False,
        "manage_attendance": False,
        "manage_staff": False,
        "manage_website": False,
    },
    "viewer": {
        "manage_students": True,
        "manage_fees": False,
        "manage_materials": False,
        "manage_diary": False,
        "manage_attendance": False,
        "manage_staff": False,
        "manage_website": False,
    },
}


def parse_school_permissions(raw: Optional[str], role_label: str = "teacher") -> dict:
    base = dict(SCHOOL_ROLE_PRESETS.get(role_label, SCHOOL_ROLE_PRESETS["teacher"]))
    if not raw:
        return base
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            for k in ALL_SCHOOL_PERMS:
                if k in data:
                    base[k] = bool(data[k])
    except Exception:
        pass
    return base


def parse_permissions(raw: Optional[str], role_label: str = "manager") -> dict:
    base = dict(ROLE_PERM_PRESETS.get(role_label, ROLE_PERM_PRESETS["manager"]))
    if not raw:
        return base
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            for k in ALL_ADMIN_PERMS:
                if k in data:
                    base[k] = bool(data[k])
    except Exception:
        pass
    return base


# ── Passwords: Argon2id for new writes, PBKDF2 accepted for existing hashes ──
try:  # pragma: no cover - optional dependency
    from argon2 import PasswordHasher
    from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

    _hasher: Optional["PasswordHasher"] = PasswordHasher()
except Exception:  # pragma: no cover
    _hasher = None


def hash_password(password: str) -> str:
    if _hasher is not None:
        return _hasher.hash(password)
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2${salt}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    stored = stored or ""
    if stored.startswith("$argon2"):
        if _hasher is None:
            return False
        try:
            return _hasher.verify(stored, password)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False
        except Exception:
            return False
    try:
        _, salt, digest = stored.split("$", 2)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
        return hmac.compare_digest(dk.hex(), digest)
    except Exception:
        return False


# ── Access tokens (HMAC, same wire format as before) ────────────────────────
def create_access_token(
    user_id: int,
    role: str,
    kind: str = "school",
    *,
    uid: Optional[str] = None,
    school_id: Optional[int] = None,
    perms_version: Optional[int] = None,
) -> str:
    payload = {
        "sub": user_id,
        "role": role,
        "kind": kind,
        "exp": int(time.time()) + _access_ttl(),
    }
    if perms_version is not None:
        # v2 token: sub = auth_users.id (identity), authorization resolved per request.
        payload.update({"v": 2, "uid": uid or "", "school_id": school_id, "pv": int(perms_version)})
    raw = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
    sig = hmac.new(_signing_secret(), raw.encode(), hashlib.sha256).hexdigest()
    return f"{raw}.{sig}"


def _signing_secret() -> bytes:
    """Active platform key (database-backed, rotatable) — never a code constant."""
    from app.core.secrets_store import active_secret

    return active_secret("token_signing").encode()


def _verification_secrets() -> list:
    """Every key that may still verify a token (active + grace + legacy .env)."""
    from app.core.secrets_store import verification_secrets

    return [s.encode() for s in verification_secrets("token_signing")]


def decode_access_token(token: str) -> Optional[dict]:
    try:
        raw, sig = token.split(".", 1)
        valid = False
        for secret in _verification_secrets():
            expected = hmac.new(secret, raw.encode(), hashlib.sha256).hexdigest()
            if hmac.compare_digest(sig, expected):
                valid = True
                break
        if not valid:
            return None
        padded = raw + "=" * (-len(raw) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode()).decode())
        if payload.get("exp", 0) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


# ── Refresh sessions (rotating, hashed at rest) ─────────────────────────────
def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def create_refresh_session(db: Session, user_id: int, device: str = "", ip: str = "") -> str:
    raw = secrets.token_urlsafe(48)
    ttl = int(getattr(get_settings(), "REFRESH_TOKEN_TTL", 2592000) or 2592000)
    db.add(
        RefreshSession(
            user_id=user_id,
            token_hash=_hash_token(raw),
            device=(device or "")[:150],
            ip=(ip or "")[:60],
            expires_at=datetime.now(timezone.utc) + timedelta(seconds=ttl),
        )
    )
    db.commit()
    return raw


def find_refresh_session(db: Session, raw: str) -> Optional[RefreshSession]:
    if not raw:
        return None
    sess = db.query(RefreshSession).filter(RefreshSession.token_hash == _hash_token(raw)).first()
    if not sess or sess.revoked_at is not None:
        return None
    if (_aware(sess.expires_at) or datetime.now(timezone.utc)) < datetime.now(timezone.utc):
        return None
    return sess


def rotate_refresh_session(db: Session, raw: str, device: str = "", ip: str = "") -> Optional[tuple[str, RefreshSession]]:
    sess = find_refresh_session(db, raw)
    if not sess:
        return None
    sess.revoked_at = datetime.now(timezone.utc)
    db.commit()
    new_raw = create_refresh_session(db, sess.user_id, device=sess.device or device, ip=ip or sess.ip)
    return new_raw, sess


def revoke_refresh_session(db: Session, raw: str) -> bool:
    sess = find_refresh_session(db, raw)
    if not sess:
        return False
    sess.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return True


def revoke_all_sessions(db: Session, user_id: int) -> int:
    rows = (
        db.query(RefreshSession)
        .filter(RefreshSession.user_id == user_id, RefreshSession.revoked_at.is_(None))
        .all()
    )
    now = datetime.now(timezone.utc)
    for row in rows:
        row.revoked_at = now
    db.commit()
    return len(rows)


# ── Authorization: permission codes derived from RBAC tables + legacy presets ─
LEGACY_PERM_TO_CODES = {
    "manage_students": ("students.read", "students.write"),
    "manage_fees": ("fees.read", "fees.write", "fees.collect"),
    "manage_materials": ("materials.read", "materials.write"),
    "manage_diary": ("diary.read", "diary.write"),
    "manage_attendance": ("attendance.read", "attendance.write"),
    "manage_staff": ("staff.read", "staff.write"),
    "manage_website": ("website.read", "website.request", "website.manage", "website.reviews"),
    "manage_notices": ("notices.read", "notices.write"),
    "manage_inquiries": ("inquiries.read", "inquiries.write"),
    "manage_saas_website": ("platform.websites.manage",),
    "manage_schools": ("platform.tenants.manage",),
    "manage_domains": ("platform.domains.manage",),
    "manage_leads": ("platform.leads.manage",),
    "manage_team": ("platform.team.manage",),
    "manage_db": ("platform.db.manage",),
    "manage_automation": ("platform.automation.manage",),
    "manage_billing": ("platform.billing.manage",),
    "manage_themes": ("platform.themes.manage",),
    "manage_ai_studio": ("platform.ai_studio.manage",),
    "manage_security": ("platform.security.manage",),
}


def codes_from_legacy(perms: dict) -> set[str]:
    codes: set[str] = set()
    for key, enabled in (perms or {}).items():
        if enabled:
            codes.update(LEGACY_PERM_TO_CODES.get(key, ()))
    return codes


def legacy_perms_view(actor: dict) -> dict:
    """One view of "what may this actor do", shared by API guards and nav menus.

    A legacy key saved as `False` is an explicit revocation and wins. Otherwise
    the key is True when either the saved flag or a granted permission code says
    so — so a custom role that grants `students.write` also lights up the
    Students menu instead of leaving the sidebar empty.
    """
    legacy = dict(actor.get("permissions") or {})
    codes = set(actor.get("perms") or ())
    bound = bool(actor.get("role_bound"))
    for key, required in LEGACY_PERM_TO_CODES.items():
        if key in legacy and legacy[key] is False and not bound:
            continue
        if set(required) & codes:
            legacy[key] = True
    return legacy


def role_slugs(db: Session, user_id: int) -> list[str]:
    rows = (
        db.query(Role.slug)
        .join(UserRole, UserRole.role_id == Role.id)
        .filter(UserRole.user_id == user_id)
        .all()
    )
    return [r[0] for r in rows]


def permission_codes(db: Session, user_id: int) -> set[str]:
    rows = (
        db.query(RolePermission.permission_code)
        .join(UserRole, UserRole.role_id == RolePermission.role_id)
        .filter(UserRole.user_id == user_id)
        .all()
    )
    return {r[0] for r in rows}


def actor_permission_codes(db: Session, user: AuthUser, legacy_perms: dict) -> set[str]:
    return codes_from_legacy(legacy_perms) | permission_codes(db, user.id)


def role_permission_codes(db: Session, role_id: Optional[int]) -> set[str]:
    """Permission codes attached directly to one role (a member's `role_id`)."""
    if not role_id:
        return set()
    rows = db.query(RolePermission.permission_code).filter(RolePermission.role_id == role_id).all()
    return {r[0] for r in rows}


def _json_code_list(raw: Optional[str]) -> set[str]:
    try:
        data = json.loads(raw or "[]")
    except (TypeError, ValueError):
        return set()
    if isinstance(data, list):
        return {str(c).strip() for c in data if str(c).strip()}
    return set()


def legacy_from_codes(codes) -> dict:
    """Inverse of LEGACY_PERM_TO_CODES: granted codes -> the flags nav reads."""
    granted = set(codes or ())
    return {key: bool(set(mapped) & granted) for key, mapped in LEGACY_PERM_TO_CODES.items()}


def _role_grantable(db: Session, role_id: Optional[int], school_id: Optional[int]) -> set[str]:
    """Codes of a role the tenant may actually hold (never platform / other tenants)."""
    if not role_id:
        return set()
    role = db.query(Role).filter(Role.id == role_id).first()
    if not role:
        return set()
    if role.is_system and role.school_id is None:
        if (role.slug or "").startswith("platform_"):
            return set()
    elif role.school_id != school_id:
        return set()
    return role_permission_codes(db, role_id)


def school_staff_access(db: Session, staff) -> dict:
    """One resolver for a tenant staff member's real access.

    Grant = codes of the bound Role (`role_id`) ∪ explicitly ticked codes.
    A row with no role and no explicit codes keeps working from the flags it
    already saved, so nothing needs a data migration. `permissions` is the
    derived legacy view the sidebar and nav gating read.
    """
    raw = {}
    try:
        parsed = json.loads(getattr(staff, "permissions_json", "{}") or "{}")
        if isinstance(parsed, dict):
            raw = parsed
    except (TypeError, ValueError):
        raw = {}
    legacy_saved = parse_school_permissions(
        getattr(staff, "permissions_json", None), getattr(staff, "role_label", "teacher")
    )
    role_id = getattr(staff, "role_id", None)
    explicit = _json_code_list(getattr(staff, "permission_codes_json", "[]"))
    if role_id or explicit:
        # Modern row: the granted codes are the whole truth (no widening).
        codes = _role_grantable(db, role_id, getattr(staff, "school_id", None)) | explicit
    else:
        # Legacy row (created before role binding): derive from saved flags.
        codes = codes_from_legacy(legacy_saved)
    # TODO(compat): notices + enquiries used to share the `manage_website` flag.
    # Rows saved before the split have no `manage_notices` / `manage_inquiries`
    # key at all, so keep them working until they are re-saved (a re-save now
    # writes both keys explicitly, which stops this widening).
    if "manage_notices" not in raw and "manage_inquiries" not in raw and legacy_saved.get("manage_website"):
        codes |= set(LEGACY_PERM_TO_CODES["manage_notices"])
        codes |= set(LEGACY_PERM_TO_CODES["manage_inquiries"])
    legacy = legacy_from_codes(codes)
    # An explicit False in the saved flags is a deliberate revocation and wins.
    for key, value in raw.items():
        if key in legacy and value is False:
            legacy[key] = False
    return {
        "perms": codes,
        "permissions": legacy,
        "role_id": role_id,
        "codes": sorted(codes),
        "role_bound": bool(role_id) or bool(explicit),
    }


# ── Actor resolution ───────────────────────────────────────────────────────
def _actor_from_auth_user(db: Session, user: AuthUser) -> dict:
    if not user.team_member_id and not user.staff_member_id and not user.school_id and user.email:
        # Deleting a team member nulls the FK on its auth row, so a re-invite with
        # the same email would otherwise fall through to 401. Re-adopt the live row.
        adopted = (
            db.query(AdminTeamMember)
            .filter(AdminTeamMember.email == (user.email or "").lower())
            .first()
        )
        if adopted and adopted.is_active:
            user.team_member_id = adopted.id
    if user.team_member_id:
        member = db.query(AdminTeamMember).filter(AdminTeamMember.id == user.team_member_id).first()
        if not member and user.email:
            # Deleted member left a dangling id on the auth row; a re-invite
            # reuses the same email, so heal the link instead of returning 401.
            member = (
                db.query(AdminTeamMember)
                .filter(AdminTeamMember.email == (user.email or "").lower())
                .first()
            )
            if member:
                user.team_member_id = member.id
        if member and member.is_active:
            perms = parse_permissions(member.permissions_json, member.role_label)
            actor = {
                "kind": "team",
                "member": member,
                "staff": None,
                "school": None,
                "permissions": perms,
            }
            actor["user"] = user
            actor["perms"] = actor_permission_codes(db, user, perms) | role_permission_codes(
                db, getattr(member, "role_id", None)
            )
            actor["roles"] = role_slugs(db, user.id)
            actor["role_bound"] = bool(getattr(member, "role_id", None))
            return actor

    if user.staff_member_id:
        staff = db.query(SchoolStaffMember).filter(SchoolStaffMember.id == user.staff_member_id).first()
        if staff and staff.is_active:
            school = db.query(School).filter(School.id == staff.school_id).first()
            if school and school.is_active:
                access = school_staff_access(db, staff)
                actor = {
                    "kind": "staff",
                    "staff": staff,
                    "member": None,
                    "school": school,
                    "permissions": access["permissions"],
                }
                actor["user"] = user
                actor["perms"] = access["perms"]
                actor["roles"] = role_slugs(db, user.id)
                actor["role_bound"] = access["role_bound"]
                return actor

    school = db.query(School).filter(School.id == user.school_id).first() if user.school_id else None
    if not school or not school.is_active:
        # The identity authenticated fine; the *data* is wrong. A 401 here made a
        # broken tenant link look like a wrong password, and left no trace because
        # the login handler never reached its success audit.
        try:
            from app.core.audit import write_audit

            write_audit(
                db,
                "auth.login.actor_failed",
                actor_user_id=user.id,
                school_id=user.school_id,
                target=(user.email or "")[:180],
                meta={
                    "reason": "no_active_school",
                    "school_id": user.school_id,
                    "active": bool(school and school.is_active),
                },
            )
        except Exception:  # noqa: BLE001 - diagnostics must never mask the error
            pass
        raise HTTPException(status_code=403, detail="Account is not linked to an active school.")
    perms = full_admin_perms() if school.role == "super_admin" or user.team_member_id else {}
    actor = {
        "kind": "school",
        "staff": None,
        "school": school,
        "member": db.query(AdminTeamMember).filter(AdminTeamMember.id == user.team_member_id).first()
        if user.team_member_id
        else None,
        "permissions": perms,
    }
    actor["user"] = user
    actor["perms"] = actor_permission_codes(db, user, perms)
    actor["roles"] = role_slugs(db, user.id)
    return actor


def get_current_actor(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> dict:
    if not creds or not creds.credentials:
        raise HTTPException(status_code=401, detail="Authentication required.")
    payload = decode_access_token(creds.credentials)
    if not payload or not payload.get("sub"):
        raise HTTPException(status_code=401, detail="Invalid or expired session token.")

    if payload.get("v") == 2:
        user = db.query(AuthUser).filter(AuthUser.id == int(payload["sub"])).first()
        if not user or not user.is_active:
            raise HTTPException(status_code=401, detail="User account is inactive or not found.")
        return _actor_from_auth_user(db, user)

    kind = payload.get("kind") or "school"
    if kind == "team":
        member = db.query(AdminTeamMember).filter(AdminTeamMember.id == int(payload["sub"])).first()
        if not member or not member.is_active:
            raise HTTPException(status_code=401, detail="Team account is inactive or not found.")
        perms = parse_permissions(member.permissions_json, member.role_label)
        return {
            "kind": "team",
            "member": member,
            "school": None,
            "permissions": perms,
            "perms": codes_from_legacy(perms) | role_permission_codes(db, getattr(member, "role_id", None)),
            "roles": [],
            "role_bound": bool(getattr(member, "role_id", None)),
            "user": None,
        }
    if kind == "staff":
        staff = db.query(SchoolStaffMember).filter(SchoolStaffMember.id == int(payload["sub"])).first()
        if not staff or not staff.is_active:
            raise HTTPException(status_code=401, detail="Staff account is inactive or not found.")
        school = db.query(School).filter(School.id == staff.school_id).first()
        if not school or not school.is_active:
            raise HTTPException(status_code=401, detail="School account is inactive.")
        access = school_staff_access(db, staff)
        return {
            "kind": "staff",
            "staff": staff,
            "member": None,
            "school": school,
            "permissions": access["permissions"],
            "perms": access["perms"],
            "roles": [],
            "role_bound": access["role_bound"],
            "user": None,
        }
    school = db.query(School).filter(School.id == int(payload["sub"])).first()
    if not school or not school.is_active:
        raise HTTPException(status_code=401, detail="School account is inactive or not found.")
    perms = full_admin_perms() if school.role == "super_admin" else {}
    return {
        "kind": "school",
        "staff": None,
        "school": school,
        "member": None,
        "permissions": perms,
        "perms": codes_from_legacy(perms),
        "roles": [],
        "user": None,
    }


def get_current_school(
    actor: dict = Depends(get_current_actor),
) -> School:
    if actor["kind"] not in ("school", "staff") or not actor["school"]:
        raise HTTPException(status_code=403, detail="School account required.")
    ensure_school_approved(actor["school"])
    return actor["school"]


def get_school_actor(actor: dict = Depends(get_current_actor)) -> dict:
    if actor["kind"] not in ("school", "staff") or not actor["school"]:
        raise HTTPException(status_code=403, detail="School account required.")
    return actor


def tenant_status(school) -> str:
    """Canonical lifecycle state for a tenant school."""
    if school is None:
        return "active"
    return (getattr(school, "status", None) or "active").lower()


def school_is_approved(school) -> bool:
    """True only for tenants a platform admin has approved.

    Super-admin/platform accounts are always allowed.
    """
    if school is None:
        return True
    if getattr(school, "role", "") == "super_admin":
        return True
    return tenant_status(school) == "active"


def ensure_school_approved(school) -> None:
    """Raise 403 with a human message when a tenant is not approved yet."""
    if school_is_approved(school):
        return
    status = tenant_status(school)
    detail = {
        "pending": "Your school account is awaiting platform approval. You will be notified once it is verified.",
        "rejected": "Your school registration was not approved. Please contact EduVault support.",
        "suspended": "This school account is suspended. Please contact EduVault support.",
    }.get(status, "This school account is not active.")
    raise HTTPException(status_code=403, detail=detail)


def require_active_school(actor: dict = Depends(get_school_actor)) -> School:
    """Hard gate: a pending/rejected/suspended tenant can sign in but can do nothing."""
    school = actor.get("school")
    ensure_school_approved(school)
    return school


def _staff_may(actor: dict, perm: str) -> bool:
    """Legacy flag OR any permission code mapped to it (custom-role staff)."""
    if actor.get("kind") == "school":
        # The account owner holds every tenant permission.
        return True
    if (actor.get("permissions") or {}).get(perm):
        return True
    return bool(set(LEGACY_PERM_TO_CODES.get(perm, ())) & set(actor.get("perms") or ()))


# Public alias: pages that need a *map* of capabilities (e.g. the dashboard
# overview, which must not leak fees to a Notice Board user) resolve through
# the same rule the API guards use — never a second implementation.
staff_may = _staff_may


def require_school_perm(perm: str):
    def _dep(actor: dict = Depends(get_school_actor)) -> dict:
        ensure_school_approved(actor.get("school"))
        if actor["kind"] == "school":
            return actor
        if _staff_may(actor, perm):
            return actor
        raise HTTPException(status_code=403, detail=f"Permission '{perm}' required.")

    return _dep


def require_school_perm_school(perm: str):
    """Same as require_school_perm but returns the School object."""
    def _dep(actor: dict = Depends(get_school_actor)) -> School:
        ensure_school_approved(actor.get("school"))
        if actor["kind"] == "school":
            return actor["school"]
        if _staff_may(actor, perm):
            return actor["school"]
        raise HTTPException(status_code=403, detail=f"Permission '{perm}' required.")

    return _dep


def require_school_codes_school(*codes: str):
    """Same as require_school_perm_school, but any one of `codes` is enough.

    Lets `fees.collect` go to a cashier without also handing them the whole
    `manage_fees` bundle (read + write + delete).
    """
    def _dep(actor: dict = Depends(get_school_actor)) -> School:
        ensure_school_approved(actor.get("school"))
        if actor["kind"] == "school":
            return actor["school"]
        perms = set(actor.get("perms") or ())
        legacy = actor.get("permissions") or {}
        for code in codes:
            if code in perms:
                return actor["school"]
            if any(legacy.get(key) for key, mapped in LEGACY_PERM_TO_CODES.items() if code in mapped):
                return actor["school"]
        raise HTTPException(status_code=403, detail=f"Permission '{codes[0]}' required.")

    return _dep


def require_admin_any(*perms: str):
    """Platform gate that accepts any one of several legacy preset keys.

    A page often reads data owned by another module (AI Studio needs the client
    list owned by Schools); requiring both would lock out roles that
    legitimately hold only one of them.
    """

    def _dep(actor: dict = Depends(require_super_admin)) -> dict:
        if actor["kind"] == "school" and actor["school"].role == "super_admin":
            return actor
        legacy = actor.get("permissions") or {}
        role_bound = bool(actor.get("role_bound"))
        actor_codes = actor.get("perms") or set()
        for perm in perms:
            # An explicit False saved in the Users pane is a revocation: that
            # perm — and the codes it maps to — simply stop counting here.
            if perm in legacy and not legacy[perm] and not role_bound:
                continue
            if legacy.get(perm):
                return actor
            if role_bound or perm not in legacy:
                if set(LEGACY_PERM_TO_CODES.get(perm, ())) & actor_codes:
                    return actor
        raise HTTPException(
            status_code=403,
            detail="Permission required: " + " or ".join(f"'{p}'" for p in perms),
        )

    return _dep


def require_super_admin(actor: dict = Depends(get_current_actor)) -> dict:
    if actor["kind"] == "school" and actor["school"] and actor["school"].role == "super_admin":
        return actor
    if actor["kind"] == "team" and actor["member"] and actor["member"].is_active:
        return actor
    raise HTTPException(status_code=403, detail="Super Admin access required.")


def require_admin_perm(perm: str):
    """Platform gate. Accepts a legacy preset key (`manage_schools`) *or* the
    equivalent permission code (`platform.tenants.manage`), so RBAC roles and
    legacy presets both work while call sites stay untouched."""

    def _dep(actor: dict = Depends(require_super_admin)) -> dict:
        if actor["kind"] == "school" and actor["school"].role == "super_admin":
            return actor
        legacy = actor.get("permissions") or {}
        # An explicit False saved in the Users pane is a revocation and must win
        # over whatever the role label would otherwise grant — unless an RBAC
        # role was deliberately bound to this member, in which case the role's
        # own codes are the stronger, more recent signal.
        if perm in legacy and not legacy[perm] and not actor.get("role_bound"):
            raise HTTPException(status_code=403, detail=f"Permission '{perm}' required.")
        if legacy.get(perm):
            return actor
        required = set(LEGACY_PERM_TO_CODES.get(perm, ()))
        if required and required & (actor.get("perms") or set()):
            return actor
        raise HTTPException(status_code=403, detail=f"Permission '{perm}' required.")

    return _dep


def require_permission(code: str):
    """Enforce a permission *code* (e.g. "fees.collect") — never a role name."""

    def _dep(actor: dict = Depends(get_current_actor)) -> dict:
        if code in (actor.get("perms") or set()):
            return actor
        raise HTTPException(status_code=403, detail=f"Permission '{code}' required.")

    return _dep


def require_website_reviews(actor: dict = Depends(get_current_actor)) -> dict:
    """Tenant account owner is always allowed; staff need `website.reviews`."""
    if actor.get("kind") == "school":
        ensure_school_approved(actor.get("school"))
        return actor
    if "website.reviews" in (actor.get("perms") or set()):
        ensure_school_approved(actor.get("school"))
        return actor
    raise HTTPException(status_code=403, detail="Permission 'website.reviews' required.")


def build_actor(db: Session, user: AuthUser) -> dict:
    """Public wrapper: resolve an auth_users row into the actor dict used by guards."""
    return _actor_from_auth_user(db, user)

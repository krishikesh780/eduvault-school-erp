from __future__ import annotations

import logging
import secrets
from datetime import datetime, timezone
from typing import Optional

from app.core import firebase_auth as fb
from app.core import site_categories
from app.core.audit import write_audit
from app.core.auth import (
    build_actor,
    create_access_token,
    create_refresh_session,
    get_current_actor,
    hash_password,
    revoke_all_sessions,
    revoke_refresh_session,
    role_slugs,
    rotate_refresh_session,
    verify_password,
)
from app.core.config import get_settings
from app.core.mailer import is_configured
from app.core.mailer import send_email as send_mail
from app.core.perm_codes import PLATFORM_LABEL_ALIASES
from app.core.rate_limit import check_rate_limit, reset_rate_limit
from app.db.auth_seed import LEGACY_ROLE_MAP, assign_role_slug, safe_legacy_uid
from app.db.database import get_db
from app.models.auth_models import AuthUser
from app.models.models import AdminTeamMember, School, SchoolStaffMember, SchoolWebsite
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["Auth"])


class LoginIn(BaseModel):
    email: str
    password: str


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str


class RefreshIn(BaseModel):
    refresh_token: Optional[str] = ""


class LogoutIn(BaseModel):
    refresh_token: Optional[str] = ""


class ForgotPasswordIn(BaseModel):
    email: str


class ResetPasswordIn(BaseModel):
    oob_code: str
    new_password: str


class RegisterSchoolIn(BaseModel):
    school_name: str
    principal_name: str
    email: str
    password: str
    phone: Optional[str] = ""
    city: Optional[str] = ""
    board: Optional[str] = "CBSE"
    affiliation_no: Optional[str] = ""
    business_category: Optional[str] = "school"
    # Chosen on the pricing card. `free` activates immediately; a paid tier is a
    # sales conversation, so the tenant waits for platform approval.
    plan_code: Optional[str] = ""


def _pick_category(value: Optional[str]) -> str:
    key = (value or "").strip().lower().replace(" ", "_").replace("&", "")
    key = key.replace("__", "_").strip("_")
    return key if key in site_categories.CATEGORY_KEYS else "school"


# ── serializers (response shape kept backwards-compatible) ─────────────────
def _school_out(s: School) -> dict:
    return {
        "id": s.id,
        "school_name": s.school_name,
        "principal_name": s.principal_name,
        "email": s.email,
        "phone": s.phone or "",
        "city": s.city or "",
        "board": s.board
        or ("CBSE" if (getattr(s, "business_category", "") or "school") in ("school", "coaching", "university") else ""),
        "business_category": (getattr(s, "business_category", "") or "school"),
        "affiliation_no": s.affiliation_no or "",
        "school_code": s.school_code or "",
        "role": s.role,
        # Approval lifecycle — the dashboard gates every module on this.
        "status": (getattr(s, "status", None) or "active"),
        "review_note": getattr(s, "review_note", "") or "",
        "approved_at": s.approved_at.isoformat() if getattr(s, "approved_at", None) else None,
        "created_at": s.created_at.isoformat() if getattr(s, "created_at", None) else None,
        "account_type": "owner" if s.role == "super_admin" else "school",
        "team_role": "super_admin" if s.role == "super_admin" else "",
    }


def _team_out(m: AdminTeamMember) -> dict:
    return {
        "id": m.id,
        "school_name": m.name,
        "principal_name": (m.role_label or "manager").title(),
        "email": m.email,
        "phone": "",
        "city": "",
        "board": "",
        "affiliation_no": "",
        "school_code": "",
        "role": "super_admin",
        "account_type": "team",
        "team_role": m.role_label or "manager",
    }


def _staff_out(m, s: School, actor: Optional[dict] = None) -> dict:
    return {
        "id": s.id,
        "school_id": s.id,
        "school_name": s.school_name,
        "principal_name": m.name,
        "staff_id": m.id,
        "staff_name": m.name,
        "staff_phone": m.phone or "",
        "staff_subject": m.subject or "",
        "email": m.email,
        "phone": s.phone or "",
        "city": s.city or "",
        # A board is education-only data; never report "CBSE" for a gym/clinic.
        "board": s.board
        or ("CBSE" if (getattr(s, "business_category", "") or "school") in ("school", "coaching", "university") else ""),
        "affiliation_no": s.affiliation_no or "",
        "school_code": s.school_code or "",
        "role": s.role,
        "status": (getattr(s, "status", None) or "active"),
        "review_note": getattr(s, "review_note", "") or "",
        "account_type": "staff",
        "team_role": m.role_label or "teacher",
        "role_id": getattr(m, "role_id", None),
        "permission_codes": list(sorted((actor or {}).get("perms") or ())),
    }


def _site_hint(db, school_id) -> dict:
    """Public website slug + theme colour, so clients land back on their own site."""
    if db is None or not school_id:
        return {}
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school_id).first()
    if not site:
        return {}
    return {
        "website_slug": site.slug,
        "website_theme": site.theme_color or "",
        "website_published": bool(site.is_published),
    }


def _plan_hint(db, school_id) -> dict:
    """Current plan code/name on the auth payload.

    One cheap read so the client shell can show "Free plan · Upgrade" without a
    second request. Entitlements themselves still come from /billing/me/entitlements.
    """
    if db is None or not school_id:
        return {}
    try:
        from app.core import plans as _plans
        from app.models.models import ClientSubscription

        # Self-heal: every tenant must land on a plan. A session for a school
        # with no subscription row gets the free tier provisioned here, so the
        # dashboard never shows "No plan assigned" after a deleted/backfilled
        # row. An existing plan (paid or free) is never touched.
        has_sub = (
            db.query(ClientSubscription.id)
            .filter(ClientSubscription.school_id == int(school_id))
            .first()
        )
        if not has_sub:
            _plans.ensure_entry_plan(db, school_id)

        # A lapse must be visible on the very first request after it happens, not
        # only when the scheduler next ticks. Cheap for one tenant, idempotent.
        try:
            from app.core.subscriptions import ensure_current

            ensure_current(db, school_id)
        except Exception:  # noqa: BLE001 - never break login on lifecycle sync
            db.rollback()

        limits, meta = _plans.resolve_limits(db, school_id)
        if not meta.get("assigned"):
            return {"plan_code": "", "plan_name": "", "plan_assigned": False}
        return {
            "plan_code": (meta.get("code") or "").strip().lower(),
            "plan_name": meta.get("name") or "",
            "plan_assigned": True,
            "plan_features": {
                key: bool(limits.get(key))
                for key in ("email_send", "team_roles", "theme_reports", "email_automation")
            },
        }
    except Exception:  # noqa: BLE001 - never break login on billing
        return {}


def _payload_from_actor(actor: dict, db=None) -> dict:
    kind = actor["kind"]
    if kind == "team":
        payload = _team_out(actor["member"])
    elif kind == "staff":
        payload = _staff_out(actor["staff"], actor["school"], actor)
    else:
        payload = _school_out(actor["school"])
    payload["permission_codes"] = sorted(actor.get("perms") or [])
    payload["roles"] = actor.get("roles") or []
    school = actor.get("school")
    payload.update(_site_hint(db, school.id if school else None))
    payload.update(_plan_hint(db, school.id if school else None))
    user = actor.get("user")
    payload["user_id"] = user.id if user else payload.get("id")
    payload["auth_provider"] = "firebase" if user and user.firebase_uid and not user.firebase_uid.startswith("legacy:") else "local"
    return payload


# ── helpers ────────────────────────────────────────────────────────────────
def _client_meta(request: Optional[Request]) -> tuple[str, str]:
    if request is None:
        return "", ""
    ua = (request.headers.get("user-agent") or "")[:150]
    ip = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if not ip and request.client:
        ip = request.client.host or ""
    return ua, ip[:60]


def _user_kind(user: AuthUser) -> str:
    if user.team_member_id:
        return "team"
    if user.staff_member_id:
        return "staff"
    return "school"


def _primary_role(db: Session, user: AuthUser) -> str:
    slugs = role_slugs(db, user.id)
    return slugs[0] if slugs else "viewer"


def _issue_tokens(db: Session, user: AuthUser, request: Optional[Request]) -> dict:
    ua, ip = _client_meta(request)
    access = create_access_token(
        user.id,
        _primary_role(db, user),
        kind=_user_kind(user),
        uid=user.firebase_uid,
        school_id=user.school_id,
        perms_version=user.perms_version or 1,
    )
    refresh = create_refresh_session(db, user.id, device=ua, ip=ip)
    return {
        "access_token": access,
        "refresh_token": refresh,
        "token_type": "bearer",
        "expires_in": int(getattr(get_settings(), "ACCESS_TOKEN_TTL", 900) or 900),
    }


def _legacy_lookup(db: Session, email: str) -> Optional[tuple[object, str]]:
    school = db.query(School).filter(School.email == email).first()
    if school:
        return school, "school"
    staff = db.query(SchoolStaffMember).filter(SchoolStaffMember.email == email).first()
    if staff:
        return staff, "staff"
    member = db.query(AdminTeamMember).filter(AdminTeamMember.email == email).first()
    if member:
        return member, "team"
    return None


def _link_legacy(db: Session, email: str, target, kind: str, password: str) -> AuthUser:
    """Auto-link a legacy account into auth_users (+ Firebase user when configured)."""
    user = db.query(AuthUser).filter(AuthUser.email == email).first()
    if kind == "school":
        school_id, staff_id, team_id = target.id, None, None
        role_slug = "platform_owner" if target.role == "super_admin" else "school_admin"
    elif kind == "staff":
        school_id, staff_id, team_id = target.school_id, target.id, None
        role_slug = LEGACY_ROLE_MAP.get(target.role_label or "teacher", "teacher")
    else:
        school_id, staff_id, team_id = None, None, target.id
        # Platform labels ("viewer", "manager") must resolve inside the platform
        # tier: a bare `LEGACY_ROLE_MAP` lookup would bind the *tenant* viewer to
        # a platform team member and hand it tenant codes.
        label = (target.role_label or "manager").strip().lower()
        role_slug = PLATFORM_LABEL_ALIASES.get(label) or LEGACY_ROLE_MAP.get(label, "platform_manager")

    if not user:
        user = AuthUser(
            firebase_uid=safe_legacy_uid(db, kind, target.id),
            email=email,
            school_id=school_id,
            staff_member_id=staff_id,
            team_member_id=team_id,
            is_active=True,
        )
        db.add(user)
        db.flush()
    else:
        user.school_id = user.school_id or school_id
        # A re-created member reuses the same email row, so the link must follow
        # the *new* id instead of keeping a dangling pointer to the deleted one.
        if staff_id is not None:
            user.staff_member_id = staff_id
        if team_id is not None:
            user.team_member_id = team_id

    if fb.is_configured():
        # get_user_by_email() returns a dict, create_user() returns a uid string.
        existing = fb.get_user_by_email(email)
        uid = (existing or {}).get("uid") or ""
        if uid:
            # Keep Firebase aligned with the password that just signed in locally.
            fb.set_password(uid, password)
        elif not user.firebase_uid or user.firebase_uid.startswith("legacy:"):
            uid = fb.create_user(email, password) or ""
        if uid:
            user.firebase_uid = uid
    db.commit()
    assign_role_slug(db, user.id, role_slug)
    return user


def issue_sandbox_token(
    db: Session,
    school: "School",
    request: Optional[Request] = None,
    ttl_seconds: int = 1800,
) -> dict:
    """Mint a scoped bearer token for a Plugins-console sandbox tenant.

    Hard-refuses anything that is not a sandbox account: the console must never
    be able to obtain a tenant token for a real client, so the sandbox check is
    here (server-side) and not only in the caller.
    """
    from app.core.auth import _access_ttl  # local: avoids a circular import at module load
    from app.core.plugin_registry import is_sandbox_school

    if not is_sandbox_school(school):
        raise HTTPException(status_code=403, detail="Only sandbox tenants can be previewed from the console.")
    if not school.is_active:
        raise HTTPException(status_code=403, detail="Sandbox tenant is disabled.")

    email = (school.email or "").strip().lower()
    user = db.query(AuthUser).filter(AuthUser.email == email).first()
    if not user:
        # Two panels opening at once must not race into a duplicate identity:
        # the losing insert rolls back and reuses the winner's row.
        from sqlalchemy.exc import IntegrityError

        try:
            user = _link_legacy(db, email, school, "school", secrets.token_urlsafe(18))
        except IntegrityError:
            db.rollback()
            user = db.query(AuthUser).filter(AuthUser.email == email).first()
            if not user:
                raise HTTPException(status_code=409, detail="Sandbox identity could not be created. Retry.")
    elif user.school_id != school.id:
        user.school_id = school.id
        db.commit()
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Sandbox identity is disabled.")

    from app.core.auth import create_access_token  # already imported above; kept explicit for clarity

    access = create_access_token(
        user.id,
        _primary_role(db, user),
        kind=_user_kind(user),
        uid=user.firebase_uid,
        school_id=user.school_id,
        perms_version=user.perms_version or 1,
    )
    return {
        "access_token": access,
        "token_type": "bearer",
        # Preview tokens are deliberately shorter than a real session.
        "expires_in": min(int(ttl_seconds or 1800), _access_ttl()),
        "school_id": school.id,
        "email": email,
    }


def _firebase_should_fallback(code: str, email: str) -> bool:
    """Decide whether a Firebase sign-in failure should fall back to the legacy path.

    Hard-fail only when Firebase positively knows the account (real wrong password).
    Every configuration/operational problem (provider disabled, invalid API key,
    network, quota) falls back so dual-mode logins never lock users out.
    """
    if code in ("USER_DISABLED", "TOO_MANY_ATTEMPTS_TRY_LATER"):
        return False
    # Sandbox tenants created by the Super Admin Plugins console are QA accounts
    # whose password lives only in this database; never let an auth-provider
    # identity shadow them.
    from app.core.plugin_registry import SANDBOX_EMAIL_PREFIX

    normalized = (email or "").strip().lower()
    if normalized.startswith(SANDBOX_EMAIL_PREFIX) and normalized.endswith("@eduvault.in"):
        return True
    if code in ("INVALID_LOGIN_CREDENTIALS", "INVALID_PASSWORD", "INVALID_EMAIL", "EMAIL_NOT_FOUND"):
        return fb.get_user_by_email(email) is None
    return True


# ── endpoints ──────────────────────────────────────────────────────────────
@router.get("/demo-accounts")
def get_demo_accounts():
    return {
        "accounts": [
            {"label": "Delhi Public International Academy (CBSE · New Delhi)", "email": "dpia@eduvault.in", "role": "school"},
            {"label": "St. Xavier's Global School (ICSE · Lucknow)", "email": "xaviers@eduvault.in", "role": "school"},
            {"label": "Greenwood International Academy (IB · Bengaluru)", "email": "greenwood@eduvault.in", "role": "school"},
        ]
    }


@router.post("/login")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    email = (body.email or "").strip().lower()
    password = body.password or ""
    cfg = get_settings()
    mode = (cfg.AUTH_MODE or "dual").strip().lower()
    ua, ip = _client_meta(request)

    allowed, retry_after = check_rate_limit(f"login:{ip}:{email}")
    if not allowed:
        write_audit(db, "auth.login.rate_limited", target=email, ip=ip)
        raise HTTPException(
            status_code=429,
            detail=f"Too many login attempts. Try again in {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )

    user: Optional[AuthUser] = None

    # 1. Firebase identity path (skipped in legacy mode / when unconfigured)
    if mode != "legacy" and fb.is_configured() and cfg.FIREBASE_API_KEY:
        try:
            signed = fb.sign_in_with_password(email, password)
            uid = signed.get("uid") or ""
            user = db.query(AuthUser).filter(AuthUser.firebase_uid == uid).first() if uid else None
            if not user:
                user = db.query(AuthUser).filter(AuthUser.email == email).first()
            if user and uid and user.firebase_uid != uid:
                user.firebase_uid = uid
            if user and not user.is_active:
                write_audit(db, "auth.login.failed", actor_user_id=user.id, target=email, ip=ip,
                            meta={"reason": "account_disabled", "provider": "firebase"})
                raise HTTPException(status_code=403, detail="Account is disabled.")
            if not user:
                legacy = _legacy_lookup(db, email)
                if legacy:
                    user = _link_legacy(db, email, legacy[0], legacy[1], password)
        except fb.FirebaseAuthError as exc:
            if exc.code == "USER_DISABLED":
                write_audit(db, "auth.login.failed", target=email, ip=ip,
                            meta={"reason": "user_disabled", "provider": "firebase"})
                raise HTTPException(status_code=403, detail="Account is disabled.")
            if exc.code == "TOO_MANY_ATTEMPTS_TRY_LATER":
                raise HTTPException(status_code=429, detail="Too many attempts. Try again later.")
            if mode == "firebase" or not _firebase_should_fallback(exc.code, email):
                # Admin password resets update the local hash first. If Firebase
                # still has the previous password, dual mode must accept the
                # verified local password instead of locking the client out.
                local_ok = False
                if mode != "firebase" and exc.code in (
                    "INVALID_LOGIN_CREDENTIALS",
                    "INVALID_PASSWORD",
                    "INVALID_EMAIL",
                    "EMAIL_NOT_FOUND",
                ):
                    legacy = _legacy_lookup(db, email)
                    local_ok = bool(legacy and verify_password(password, legacy[0].password_hash))
                if not local_ok:
                    write_audit(db, "auth.login.failed", target=email, ip=ip,
                                meta={"reason": exc.code, "provider": "firebase"})
                    raise HTTPException(status_code=401, detail="Invalid email or password.")

    # 2. Legacy password path (dual-mode migration / Firebase not configured)
    if user is None:
        legacy = _legacy_lookup(db, email)
        if not legacy:
            write_audit(db, "auth.login.failed", target=email, ip=ip, meta={"reason": "not_found"})
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        target, kind = legacy
        if not verify_password(password, target.password_hash):
            write_audit(db, "auth.login.failed", target=email, ip=ip, meta={"reason": "bad_password", "kind": kind})
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        if not target.is_active:
            write_audit(db, "auth.login.failed", target=email, ip=ip, meta={"reason": "disabled", "kind": kind})
            raise HTTPException(status_code=403, detail="Account is disabled.")
        school = None
        if kind == "staff":
            school = db.query(School).filter(School.id == target.school_id).first()
        elif kind == "school":
            school = target
        if kind in ("staff", "school") and (not school or not school.is_active):
            raise HTTPException(status_code=403, detail="School account is disabled.")
        user = _link_legacy(db, email, target, kind, password)

    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is disabled.")

    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    reset_rate_limit(f"login:{ip}:{email}")

    tokens = _issue_tokens(db, user, request)
    actor = build_actor(db, user)
    write_audit(
        db,
        "auth.login.success",
        actor_user_id=user.id,
        school_id=user.school_id,
        target=email,
        ip=ip,
        meta={"provider": "firebase" if user.firebase_uid and not user.firebase_uid.startswith("legacy:") else "local"},
    )
    return {**tokens, "school": _payload_from_actor(actor, db)}


@router.post("/refresh")
def refresh_token(body: RefreshIn, request: Request, db: Session = Depends(get_db)):
    raw = (body.refresh_token or "").strip()
    if not raw:
        raise HTTPException(status_code=401, detail="Refresh token required.")
    rotated = rotate_refresh_session(db, raw)
    if not rotated:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token.")
    new_raw, sess = rotated
    user = db.query(AuthUser).filter(AuthUser.id == sess.user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User account is inactive.")
    ua, ip = _client_meta(request)
    access = create_access_token(
        user.id,
        _primary_role(db, user),
        kind=_user_kind(user),
        uid=user.firebase_uid,
        school_id=user.school_id,
        perms_version=user.perms_version or 1,
    )
    write_audit(db, "auth.refresh", actor_user_id=user.id, school_id=user.school_id, ip=ip)
    return {
        "access_token": access,
        "refresh_token": new_raw,
        "token_type": "bearer",
        "expires_in": int(getattr(get_settings(), "ACCESS_TOKEN_TTL", 900) or 900),
    }


@router.post("/logout")
def logout(body: LogoutIn, request: Request, db: Session = Depends(get_db)):
    _, ip = _client_meta(request)
    revoked = revoke_refresh_session(db, (body.refresh_token or "").strip())
    write_audit(db, "auth.logout", ip=ip, meta={"revoked": revoked})
    return {"message": "Logged out."}


@router.post("/logout-all")
def logout_all(
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_current_actor),
):
    _, ip = _client_meta(request)
    user = actor.get("user")
    if not user:
        raise HTTPException(status_code=400, detail="Session is not managed by the auth service.")
    count = revoke_all_sessions(db, user.id)
    if fb.is_configured():
        fb.revoke_refresh_tokens(user.firebase_uid)
    write_audit(db, "auth.logout_all", actor_user_id=user.id, school_id=user.school_id, ip=ip,
                meta={"sessions": count})
    return {"message": "All sessions revoked.", "sessions": count}


@router.post("/forgot-password")
def forgot_password(body: ForgotPasswordIn, request: Request, db: Session = Depends(get_db)):
    email = (body.email or "").strip().lower()
    _, ip = _client_meta(request)
    if not email or "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Enter a valid email address to receive the reset link.")
    allowed, retry_after = check_rate_limit(f"forgot:{ip}:{email}", limit=1, window=60)
    if not allowed:
        # Silent cooldown: the email is already on its way. Do not send a
        # second mail and do not leak whether the account exists.
        return {
            "delivered": True,
            "cooldown": retry_after,
            "message": (
                f"A reset link was already sent to {email}. Check your inbox "
                f"(and Spam / Junk) before asking again — you can retry in {retry_after}s."
            ),
        }

    known = bool(db.query(AuthUser).filter(AuthUser.email == email).first()) or bool(_legacy_lookup(db, email))
    sent = False
    email_error = "UNKNOWN_ACCOUNT"
    if known:
        # Firebase's built-in mailer is the single delivery path.
        sent, email_error = fb.send_password_reset_email(email)
        # Legacy accounts may not exist in Firebase yet — provision them,
        # otherwise Firebase has no one to mail.
        if not sent and email_error == "EMAIL_NOT_FOUND":
            if fb.create_user(email, secrets.token_urlsafe(24)):
                sent, email_error = fb.send_password_reset_email(email)

    # Never disclose whether the account exists: an "unknown account" answer
    # must look exactly like a successful send. Infrastructure failures
    # (missing API key, network) are reported honestly so nobody waits for a
    # mail that can never arrive.
    unknown_account = (not known) or email_error in ("UNKNOWN_ACCOUNT", "EMAIL_NOT_FOUND")
    delivered = sent or unknown_account
    write_audit(
        db,
        "auth.password_reset.requested",
        target=email,
        ip=ip,
        meta={"known": known, "sent": sent, "delivered": delivered, "email_error": email_error},
    )
    if not delivered:
        log.warning("Password reset email NOT delivered for %s: %s", email, email_error)
        return {
            "delivered": False,
            "reason": "MAILER_UNAVAILABLE",
            "message": (
                "We could not send the reset email right now. Please try again in a "
                "few minutes, or contact your school administrator for help."
            ),
        }
    return {
        "delivered": True,
        "message": (
            f"Password reset link sent to {email}. Open the email and tap the link "
            "to set a new password. Check Spam / Junk if it does not arrive in 2 minutes."
        ),
    }


@router.get("/reset-password/verify")
def verify_reset_code(oob_code: str, db: Session = Depends(get_db)):
    """Called by the reset page so the user sees a clear error before typing a password."""
    code = (oob_code or "").strip()
    if not code:
        raise HTTPException(status_code=400, detail="This reset link is incomplete.")
    email = fb.check_reset_code(code)
    if not email:
        raise HTTPException(
            status_code=400,
            detail="This reset link is invalid or has already been used. Please request a new one.",
        )
    return {"email": email, "valid": True}


@router.post("/reset-password")
def reset_password(body: ResetPasswordIn, request: Request, db: Session = Depends(get_db)):
    code = (body.oob_code or "").strip()
    new_pw = body.new_password or ""
    _, ip = _client_meta(request)
    if not code:
        raise HTTPException(status_code=400, detail="This reset link is incomplete.")
    if len(new_pw) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters.")

    try:
        email = fb.confirm_password_reset(code, new_pw)
    except fb.FirebaseAuthError as exc:
        write_audit(db, "auth.password_reset.failed", ip=ip, meta={"reason": exc.code})
        if exc.code in ("EXPIRED_OOB_CODE", "INVALID_OOB_CODE"):
            raise HTTPException(
                status_code=400,
                detail="This reset link has expired or was already used. Please request a new one.",
            )
        if exc.code == "WEAK_PASSWORD":
            raise HTTPException(status_code=400, detail="That password is too weak. Use at least 8 characters.")
        if exc.code == "NOT_CONFIGURED":
            raise HTTPException(status_code=503, detail="Password reset is temporarily unavailable.")
        raise HTTPException(status_code=400, detail="Could not reset the password. Please request a new link.")

    if not email:
        raise HTTPException(status_code=400, detail="Could not identify the account for this link.")

    user = db.query(AuthUser).filter(AuthUser.email == email).first()
    if not user:
        raise HTTPException(status_code=400, detail="This account no longer exists. Please contact support.")

    # Keep the local credential in sync so the legacy path keeps working.
    target = None
    if user.team_member_id:
        target = db.query(AdminTeamMember).filter(AdminTeamMember.id == user.team_member_id).first()
    elif user.staff_member_id:
        target = db.query(SchoolStaffMember).filter(SchoolStaffMember.id == user.staff_member_id).first()
    elif user.school_id:
        target = db.query(School).filter(School.id == user.school_id).first()
    if target:
        target.password_hash = hash_password(new_pw)

    user.is_active = True
    user.perms_version = (user.perms_version or 1) + 1
    db.commit()
    revoke_all_sessions(db, user.id)
    if fb.is_configured():
        fb.revoke_refresh_tokens(user.firebase_uid)

    write_audit(db, "auth.password_reset.completed", actor_user_id=user.id,
                school_id=user.school_id, target=email, ip=ip)
    return {"message": f"Password updated for {email}. You can sign in now."}


def _send_reset_email(email: str, link: str) -> bool:
    if not is_configured():
        log.info("SMTP not configured; password reset link generated for %s", email)
        return False
    ok, detail = send_mail(
        email,
        "Reset your EduVault password",
        f"Reset your EduVault password using this link:\n\n{link}\n\n"
        "If you did not request this, you can ignore this email.",
        from_name="EduVault",
    )
    if not ok:
        log.warning("password reset email failed for %s: %s", email, detail)
    return ok


@router.post("/register")
def register_school(body: RegisterSchoolIn, request: Request, db: Session = Depends(get_db)):
    email = (body.email or "").strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Valid school email is required.")
    if len(body.password or "") < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    if (
        db.query(School).filter(School.email == email).first()
        or db.query(AdminTeamMember).filter(AdminTeamMember.email == email).first()
        or db.query(SchoolStaffMember).filter(SchoolStaffMember.email == email).first()
    ):
        raise HTTPException(status_code=409, detail="This email is already registered.")

    # Free is self-serve: the visitor clicked "Start free" on the pricing card, so
    # the tenant must be usable the moment registration returns. Any paid tier is
    # a sales conversation and keeps the platform-approval gate.
    plan_code = (body.plan_code or "").strip().lower()
    free_signup = plan_code in ("", "free")
    cat_key = _pick_category(body.business_category)
    is_edu_signup = cat_key in ("school", "coaching", "university")

    school = School(
        school_name=body.school_name.strip(),
        principal_name=body.principal_name.strip(),
        email=email,
        password_hash=hash_password(body.password),
        phone=(body.phone or "").strip(),
        city=(body.city or "").strip(),
        # A board only exists for education tenants — the register form always
        # posts "CBSE", which must never leak onto a gym/tax/hospital account.
        board=((body.board or "CBSE").strip() if is_edu_signup else ""),
        affiliation_no=(body.affiliation_no or "").strip(),
        business_category=cat_key,
        role="school",
        # Never grant production features on self-registration — except the free
        # tier, which is a real plan and needs a usable account from minute one.
        status="active" if free_signup else "pending",
        approved_at=datetime.now(timezone.utc) if free_signup else None,
    )
    db.add(school)
    db.commit()
    db.refresh(school)

    # Entry plan on a trial, so the studio's build button works from minute one.
    # Never fatal: a tenant without a plan still logs in and is told plainly.
    try:
        from app.core import plans as _plans

        _plans.ensure_entry_plan(db, school.id)
    except Exception as exc:  # noqa: BLE001 - signup must not fail on billing setup
        # Not fatal: `_plan_hint` provisions the free tier on the first login.
        log.warning("free plan provisioning failed for school %s: %s", school.id, exc)
        db.rollback()

    firebase_uid = fb.create_user(email, body.password) if fb.is_configured() else None
    user = AuthUser(
        firebase_uid=firebase_uid or f"legacy:school:{school.id}",
        email=email,
        school_id=school.id,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    assign_role_slug(db, user.id, "school_admin")

    # Auto-build the tenant's website from the data they just typed (business
    # name, owner, phone, email, city, category) so My Website opens populated
    # instead of a blank school template. Never fatal: signup must not depend
    # on website seeding.
    try:
        from app.api.v1.website import build_website_for_school

        build_website_for_school(db, school)
        db.commit()
    except Exception as exc:  # noqa: BLE001 - signup must never fail on site seeding
        log.warning("website seed failed for school %s: %s", school.id, exc)
        db.rollback()

    tokens = _issue_tokens(db, user, request)
    _, ip = _client_meta(request)
    write_audit(db, "auth.register.school", actor_user_id=user.id, school_id=school.id,
                target=email, ip=ip, meta={"school": school.school_name, "plan_code": plan_code})

    # Paid tiers are a sales conversation: record the intent so the desk can call.
    # Free self-activates, so nothing is queued for it.
    if not free_signup:
        try:
            from app.models.models import SaasDemoEnquiry

            db.add(
                SaasDemoEnquiry(
                    name=(school.principal_name or school.school_name or "")[:140],
                    school_name=(school.school_name or "")[:180],
                    phone=(school.phone or "")[:40] or "—",
                    email=(school.email or "")[:160],
                    category=(school.business_category or "")[:40],
                    plan_code=plan_code[:40],
                    source="signup",
                    status="new",
                    notes=f"Requested {plan_code} at signup. Awaiting platform approval.",
                )
            )
            db.commit()
        except Exception:  # noqa: BLE001 - the lead row must never fail signup
            db.rollback()

    # Data-receipt alert: the platform hears about every new client signup.
    import threading

    from app.core.jobs import send_platform_alert

    threading.Thread(
        target=send_platform_alert,
        args=(
            "new_client",
            {
                "name": school.principal_name or school.school_name,
                "brand": school.school_name,
                "phone": school.phone or "",
                "summary": (
                    f"New client signup from {school.city or 'unknown city'} ({school.board})."
                    + (f" Plan: {plan_code}." if plan_code and not free_signup else " Plan: free.")
                ),
            },
        ),
        daemon=True,
        name="platform-alert-signup",
    ).start()
    return {**tokens, "school": _payload_from_actor(build_actor(db, user), db)}


@router.get("/me")
def get_me(db: Session = Depends(get_db), actor: dict = Depends(get_current_actor)):
    return _payload_from_actor(actor, db)


@router.get("/permissions")
def get_permissions(db: Session = Depends(get_db), actor: dict = Depends(get_current_actor)):
    """The caller's capability set. Codes are the only shape on the wire."""
    return {
        "permission_codes": sorted(actor.get("perms") or []),
        "roles": actor.get("roles") or [],
    }


@router.post("/change-password")
def change_password(
    body: ChangePasswordIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_current_actor),
):
    if len(body.new_password or "") < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")
    target = actor["member"] if actor["kind"] == "team" else (actor.get("staff") or actor["school"])
    if not target or not verify_password(body.current_password, target.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    target.password_hash = hash_password(body.new_password)
    db.commit()

    user = actor.get("user")
    if user and fb.is_configured() and user.firebase_uid and not user.firebase_uid.startswith("legacy:"):
        fb.set_password(user.firebase_uid, body.new_password)
    if user:
        revoke_all_sessions(db, user.id)

    _, ip = _client_meta(request)
    write_audit(db, "auth.password.changed", actor_user_id=user.id if user else None,
                school_id=actor["school"].id if actor.get("school") else None,
                target=getattr(target, "email", ""), ip=ip)
    return {"message": "Password updated successfully."}

"""Create / repair a platform super admin identity.

Usage (from backend/):
    python scripts/setup_super_admin.py <email> <password> ["Display Name"]

Creates (idempotently):
  1. admin_team_members row with full platform permissions
  2. Firebase user (when FIREBASE_CREDENTIALS is available) with the same password
  3. auth_users row linked to the team member
  4. platform_owner role assignment
"""

from __future__ import annotations

import json
import sys

from app.core.auth import full_admin_perms, hash_password
from app.core.firebase_auth import create_user, get_user_by_email, is_configured, set_password
from app.db.auth_seed import assign_role_slug
from app.db.database import SessionLocal
from app.models.auth_models import AuthUser
from app.models.models import AdminTeamMember


def main(argv: list[str]) -> int:
    if len(argv) < 3:
        print("usage: python scripts/setup_super_admin.py <email> <password> [name]")
        return 2
    email = argv[1].strip().lower()
    password = argv[2]
    name = argv[3].strip() if len(argv) > 3 else "Selection AIM (Platform Owner)"
    if len(password) < 8:
        print("password must be at least 8 characters")
        return 2

    db = SessionLocal()
    try:
        perms = json.dumps(full_admin_perms())

        member = db.query(AdminTeamMember).filter(AdminTeamMember.email == email).first()
        if not member:
            member = AdminTeamMember(
                name=name,
                email=email,
                password_hash=hash_password(password),
                role_label="manager",
                permissions_json=perms,
                is_active=True,
            )
            db.add(member)
            db.flush()
            print(f"created team member id={member.id}")
        else:
            print(f"existing team member id={member.id}")
        member.name = name
        member.role_label = "manager"
        member.permissions_json = perms
        member.is_active = True
        member.password_hash = hash_password(password)

        user = db.query(AuthUser).filter(AuthUser.email == email).first()
        if not user:
            user = AuthUser(email=email, firebase_uid=f"legacy:team:{member.id}", is_active=True)
            db.add(user)
            db.flush()
            print(f"created auth_user id={user.id}")
        user.team_member_id = member.id
        user.school_id = None
        user.staff_member_id = None
        user.is_active = True
        user.perms_version = (user.perms_version or 1) + 1
        db.commit()

        uid = None
        if is_configured():
            existing = get_user_by_email(email)
            if existing:
                uid = existing.get("uid")
                set_password(uid, password) if uid else None
                print("firebase user exists -> password reset")
            else:
                uid = create_user(email, password)
                print("firebase user created" if uid else "firebase user creation FAILED")
            if uid:
                user.firebase_uid = uid
                db.commit()
        else:
            print("FIREBASE_CREDENTIALS not set in this shell -> legacy password only")

        assign_role_slug(db, user.id, "platform_owner")
        print(f"done: {email} | team_member={member.id} | auth_user={user.id} | firebase={'yes' if uid else 'no'}")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main(sys.argv))

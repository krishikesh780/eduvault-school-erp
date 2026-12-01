from __future__ import annotations

from datetime import datetime, timezone

from app.models.models import Base
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)


def _now():
    return datetime.now(timezone.utc)


class AuthUser(Base):
    """Identity record: Firebase uid -> local user -> tenant (school_id)."""

    __tablename__ = "auth_users"

    id = Column(Integer, primary_key=True, index=True)
    firebase_uid = Column(String(128), unique=True, index=True, nullable=False)
    email = Column(String(160), unique=True, index=True, nullable=False)
    school_id = Column(Integer, ForeignKey("schools.id", ondelete="CASCADE"), index=True, nullable=True)
    staff_member_id = Column(
        Integer, ForeignKey("school_staff_members.id", ondelete="SET NULL"), index=True, nullable=True
    )
    team_member_id = Column(
        Integer, ForeignKey("admin_team_members.id", ondelete="SET NULL"), index=True, nullable=True
    )
    is_active = Column(Boolean, default=True)
    perms_version = Column(Integer, default=1)
    created_at = Column(DateTime(timezone=True), default=_now)
    last_login_at = Column(DateTime(timezone=True), nullable=True)


class Role(Base):
    __tablename__ = "roles"
    __table_args__ = (UniqueConstraint("school_id", "slug", name="uq_roles_school_slug"),)

    id = Column(Integer, primary_key=True, index=True)
    school_id = Column(Integer, ForeignKey("schools.id", ondelete="CASCADE"), index=True, nullable=True)
    slug = Column(String(60), index=True, nullable=False)
    name = Column(String(120), nullable=False)
    is_system = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=_now)


class Permission(Base):
    __tablename__ = "permissions"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(80), unique=True, index=True, nullable=False)
    module = Column(String(40), default="")
    label = Column(String(140), default="")


class RolePermission(Base):
    __tablename__ = "role_permissions"

    role_id = Column(Integer, ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True)
    permission_code = Column(String(80), primary_key=True)


class UserRole(Base):
    __tablename__ = "user_roles"

    user_id = Column(Integer, ForeignKey("auth_users.id", ondelete="CASCADE"), primary_key=True)
    role_id = Column(Integer, ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True)


class RefreshSession(Base):
    __tablename__ = "refresh_sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("auth_users.id", ondelete="CASCADE"), index=True, nullable=False)
    token_hash = Column(String(128), index=True, nullable=False)
    device = Column(String(160), default="")
    ip = Column(String(64), default="")
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    school_id = Column(Integer, index=True, nullable=True)
    actor_user_id = Column(Integer, index=True, nullable=True)
    action = Column(String(80), index=True, nullable=False)
    target = Column(String(180), default="")
    ip = Column(String(64), default="")
    meta_json = Column(Text, default="{}")
    created_at = Column(DateTime(timezone=True), default=_now)

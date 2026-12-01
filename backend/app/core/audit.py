from __future__ import annotations

import json
import logging
from typing import Optional

from app.models.auth_models import AuditLog
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)


def write_audit(
    db: Session,
    action: str,
    *,
    school_id: Optional[int] = None,
    actor_user_id: Optional[int] = None,
    target: str = "",
    ip: str = "",
    meta: Optional[dict] = None,
) -> None:
    """Best-effort audit trail. Never breaks the caller's request."""
    try:
        db.add(
            AuditLog(
                school_id=school_id,
                actor_user_id=actor_user_id,
                action=action[:80],
                target=(target or "")[:180],
                ip=(ip or "")[:60],
                meta_json=json.dumps(meta or {}, ensure_ascii=False, default=str)[:4000],
            )
        )
        db.commit()
    except Exception as exc:  # pragma: no cover - audit must never fail a request
        db.rollback()
        log.warning("audit write failed (%s): %s", action, exc)

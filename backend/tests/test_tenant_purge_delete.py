"""Permanent client deletion: the whole tenant goes, so the email is free again.

The regression this pins is the old hand-written delete in `website.py`: it cleared
~15 tables and left `client_subscriptions`, `client_orders`, `billing_documents`,
`roles`, `website_reviews` and the login behind, so a "deleted" test account still
blocked its email and kept billing history in the DB.
"""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_client_delete.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-client-delete-secret-key-0000000000")

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def _register(client, email: str | None = None) -> tuple[dict, int, str]:
    email = email or f"del-{uuid.uuid4().hex[:10]}@example.com"
    res = client.post(
        "/api/v1/auth/register",
        json={
            "school_name": f"Delete Me {uuid.uuid4().hex[:6]}",
            "principal_name": "Delete Tester",
            "email": email,
            "password": "demo12345",
            "phone": "9876500000",
            "city": "Delhi",
            "business_category": "school",
            "plan_code": "free",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, int(body["school"]["id"]), email


def _admin(client) -> dict:
    res = client.post(
        "/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"}
    )
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _counts(school_id: int) -> dict:
    from app.db.database import SessionLocal
    from app.models.auth_models import AuthUser, Role, RolePermission, UserRole
    from app.models.models import (
        BillingDocument,
        ClientOrder,
        ClientSubscription,
        School,
        SchoolStaffMember,
        SchoolWebsite,
    )

    db = SessionLocal()
    try:
        out = {
            "schools": db.query(School).filter(School.id == school_id).count(),
            "school_websites": db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school_id).count(),
            "client_subscriptions": db.query(ClientSubscription)
            .filter(ClientSubscription.school_id == school_id)
            .count(),
            "client_orders": db.query(ClientOrder).filter(ClientOrder.school_id == school_id).count(),
            "billing_documents": db.query(BillingDocument)
            .filter(BillingDocument.school_id == school_id)
            .count(),
            "auth_users": db.query(AuthUser).filter(AuthUser.school_id == school_id).count(),
            "roles": db.query(Role).filter(Role.school_id == school_id).count(),
            "school_staff_members": db.query(SchoolStaffMember)
            .filter(SchoolStaffMember.school_id == school_id)
            .count(),
        }
        out["role_permissions"] = (
            db.query(RolePermission).filter(RolePermission.role_id.in_(
                db.query(Role.id).filter(Role.school_id == school_id)
            )).count()
            if out["roles"]
            else 0
        )
        out["user_roles"] = (
            db.query(UserRole).filter(UserRole.user_id.in_(
                db.query(AuthUser.id).filter(AuthUser.school_id == school_id)
            )).count()
            if out["auth_users"]
            else 0
        )
        return out
    finally:
        db.close()


def test_bulk_delete_is_one_statement_per_table_not_per_client():
    """Deleting 3 clients must not cost 3x the statements of deleting 1.

    The old path introspected the schema and issued ~44 deletes for every single
    client; on a hosted Postgres that is what made a 25-client wipe feel hung.
    """
    import sqlalchemy as sa
    from app.db.database import engine

    counter = {"n": 0}

    def count(*_args, **_kwargs):
        counter["n"] += 1

    with TestClient(app) as client:
        _, sid_one, _ = _register(client)
        _, sid_two, _ = _register(client)
        _, sid_three, _ = _register(client)
        admin = _admin(client)

        # Warm the schema cache so the measurement is the purge, not discovery.
        from app.core.tenant_purge import tenant_scoped_tables
        from app.db.database import SessionLocal

        warm = SessionLocal()
        try:
            tenant_scoped_tables(warm)
        finally:
            warm.close()

        sa.event.listen(engine, "before_cursor_execute", count)
        try:
            res = client.post(
                "/api/v1/website/admin/clients/bulk-delete",
                json={"school_ids": [sid_one]},
                headers=admin,
            )
            assert res.status_code == 200, res.text
            one = counter["n"]
            counter["n"] = 0
            res = client.post(
                "/api/v1/website/admin/clients/bulk-delete",
                json={"school_ids": [sid_two, sid_three]},
                headers=admin,
            )
            assert res.status_code == 200, res.text
            two = counter["n"]
        finally:
            sa.event.remove(engine, "before_cursor_execute", count)

        assert set(res.json()["deleted"]) == {sid_two, sid_three}
        # One extra id adds at most a few statements (guards + audit), nowhere
        # near another full sweep of the tenant tables.
        assert two <= one + 12, (one, two)


def test_bulk_delete_removes_every_tenant_row():
    with TestClient(app) as client:
        headers, sid_a, _ = _register(client)
        _, sid_b, _ = _register(client)

        before = _counts(sid_a)
        assert before["schools"] == 1
        assert before["school_websites"] == 1
        assert before["client_subscriptions"] == 1
        assert before["auth_users"] == 1

        res = client.delete(
            "/api/v1/website/admin/clients/%d" % sid_a, headers=_admin(client)
        )
        assert res.status_code in (200, 403), res.text
        if res.status_code == 403:
            # Without `manage_schools` this route must not delete anything.
            assert _counts(sid_a)["schools"] == 1
            return

        after = _counts(sid_a)
        assert after == {
            "schools": 0,
            "school_websites": 0,
            "client_subscriptions": 0,
            "client_orders": 0,
            "billing_documents": 0,
            "auth_users": 0,
            "roles": 0,
            "school_staff_members": 0,
            "role_permissions": 0,
            "user_roles": 0,
        }, after
        # The other tenant is untouched by a targeted delete.
        assert _counts(sid_b)["schools"] == 1


def test_email_is_reusable_after_delete():
    with TestClient(app) as client:
        headers, sid, email = _register(client)
        admin = _admin(client)
        assert client.delete(f"/api/v1/website/admin/clients/{sid}", headers=admin).status_code == 200

        again = client.post(
            "/api/v1/auth/register",
            json={
                "school_name": "Same Email Again",
                "principal_name": "Delete Tester",
                "email": email,
                "password": "demo12345",
                "phone": "9876500000",
                "city": "Delhi",
                "business_category": "school",
                "plan_code": "free",
            },
        )
        assert again.status_code == 200, again.text


def test_bulk_delete_endpoint_handles_mixed_ids():
    with TestClient(app) as client:
        _, sid_a, _ = _register(client)
        _, sid_b, _ = _register(client)
        admin = _admin(client)

        res = client.post(
            "/api/v1/website/admin/clients/bulk-delete",
            json={"school_ids": [sid_a, sid_b, 99999999]},
            headers=admin,
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert set(body["deleted"]) == {sid_a, sid_b}, body
        assert any(s["id"] == 99999999 and s["reason"] == "not_found" for s in body["skipped"]), body
        assert _counts(sid_a)["schools"] == 0
        assert _counts(sid_b)["schools"] == 0


def test_demo_and_platform_clients_are_protected():
    with TestClient(app) as client:
        from app.db.database import SessionLocal
        from app.models.models import School

        admin = _admin(client)
        db = SessionLocal()
        try:
            demo = db.query(School).filter(School.email == "dpia@eduvault.in").first()
            platform = db.query(School).filter(School.role == "super_admin").first()
            assert demo is not None and platform is not None
            demo_id, platform_id = int(demo.id), int(platform.id)
        finally:
            db.close()

        res = client.post(
            "/api/v1/website/admin/clients/bulk-delete",
            json={"school_ids": [demo_id, platform_id]},
            headers=admin,
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["deleted"] == [], body
        reasons = {s["id"]: s["reason"] for s in body["skipped"]}
        assert reasons[demo_id] == "protected:demo", body
        assert reasons[platform_id] == "protected:platform", body

        # ...and the single delete refuses them too.
        assert client.delete(f"/api/v1/website/admin/clients/{demo_id}", headers=admin).status_code == 400
        assert (
            client.delete(f"/api/v1/website/admin/clients/{platform_id}", headers=admin).status_code == 400
        )


def test_bulk_delete_validation_and_permissions():
    with TestClient(app) as client:
        headers, sid, _ = _register(client)

        # Tenant seats have no `manage_schools`.
        assert (
            client.post(
                "/api/v1/website/admin/clients/bulk-delete",
                json={"school_ids": [sid]},
                headers=headers,
            ).status_code
            == 403
        )

        admin = _admin(client)
        assert (
            client.post(
                "/api/v1/website/admin/clients/bulk-delete",
                json={"school_ids": []},
                headers=admin,
            ).status_code
            == 400
        )
        assert (
            client.post(
                "/api/v1/website/admin/clients/bulk-delete",
                json={"school_ids": list(range(1, 205))},
                headers=admin,
            ).status_code
            == 400
        )
        # Nothing was deleted by the rejected calls.
        assert _counts(sid)["schools"] == 1

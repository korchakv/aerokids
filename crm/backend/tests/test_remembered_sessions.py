from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.db.session import SessionLocal
from app.models.core import AuthSession, User


def remembered_login(client):
    bootstrap = client.post("/auth/bootstrap", json={
        "organization_name": "Remembered CRM", "organization_slug": "remembered-crm",
        "full_name": "Test Owner", "email": "owner@example.test",
        "password": "remembered-test-password",
    })
    assert bootstrap.status_code == 201
    login = client.post("/auth/login", json={
        "email": "owner@example.test", "password": "remembered-test-password",
        "remember_me": True,
    })
    assert login.status_code == 200
    return login.json()


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def test_remembered_session_can_refresh_and_logout_revokes_access(client):
    login = remembered_login(client)
    raw = login["refresh_token"]
    assert raw and client.get("/auth/me", headers=bearer(login["access_token"])).status_code == 200
    with SessionLocal() as db:
        row = db.scalar(select(AuthSession))
        assert row.token_hash != raw
    assert client.get("/auth/me", headers=bearer(raw)).status_code == 401
    refreshed = client.post("/auth/refresh", json={"refresh_token": raw})
    assert refreshed.status_code == 200
    assert refreshed.json()["user"]["id"] == login["user"]["id"]
    assert client.post("/auth/logout", json={"refresh_token": raw}).status_code == 204
    assert client.post("/auth/refresh", json={"refresh_token": raw}).status_code == 401
    assert client.get("/auth/me", headers=bearer(login["access_token"])).status_code == 401
    assert client.get("/auth/me", headers=bearer(refreshed.json()["access_token"])).status_code == 401


def test_remembered_session_expires_after_inactivity(client):
    login = remembered_login(client)
    with SessionLocal() as db:
        row = db.scalar(select(AuthSession))
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert client.post("/auth/refresh", json={"refresh_token": login["refresh_token"]}).status_code == 401
    assert client.get("/auth/me", headers=bearer(login["access_token"])).status_code == 401


def test_password_change_invalidates_remembered_session(client):
    login = remembered_login(client)
    from app.core.security import hash_password
    with SessionLocal() as db:
        user = db.scalar(select(User))
        user.password_hash = hash_password("different-test-password")
        db.commit()
    assert client.post("/auth/refresh", json={"refresh_token": login["refresh_token"]}).status_code == 401
    assert client.get("/auth/me", headers=bearer(login["access_token"])).status_code == 401


def test_opt_out_does_not_issue_refresh_token(client):
    remembered_login(client)
    login = client.post("/auth/login", json={
        "email": "owner@example.test", "password": "remembered-test-password",
        "remember_me": False,
    })
    assert login.status_code == 200
    assert login.json()["refresh_token"] is None

"""Server-side remembered sessions. Only hashes of refresh credentials are stored."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.auth.schemas import AuthTokenResponse
from app.auth.service import auth_user_info, authenticate_user, get_user
from app.core.security import create_access_token, credential_fingerprint
from app.models.core import AuthSession, User

REMEMBER_IDLE = timedelta(days=90)


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _active(row: AuthSession | None, user: User) -> bool:
    if row is None or row.user_id != user.id:
        return False
    expires = row.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    return expires > datetime.now(timezone.utc) and row.credential_version == credential_fingerprint(user.password_hash)


def issue(db: Session, user: User) -> tuple[str, str]:
    now = datetime.now(timezone.utc)
    raw = secrets.token_urlsafe(48)
    db.execute(delete(AuthSession).where(AuthSession.expires_at <= now))
    row = AuthSession(
        user_id=user.id,
        token_hash=_digest(raw),
        credential_version=credential_fingerprint(user.password_hash),
        expires_at=now + REMEMBER_IDLE,
    )
    db.add(row)
    db.flush()
    access = create_access_token(user.id, user.password_hash, row.id)
    db.commit()
    return access, raw


def login_response(db: Session, email: str, password: str, remember_me: bool) -> AuthTokenResponse:
    user = authenticate_user(db, email, password)
    info = auth_user_info(db, user)
    if remember_me and info.memberships:
        access, raw = issue(db, user)
        return AuthTokenResponse(access_token=access, user=info, refresh_token=raw)
    return AuthTokenResponse(access_token=create_access_token(user.id, user.password_hash), user=info)


def refresh(db: Session, raw: str):
    row = db.scalar(select(AuthSession).where(AuthSession.token_hash == _digest(raw)).with_for_update())
    if row is None:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    user = get_user(db, row.user_id)
    if not _active(row, user):
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    info = auth_user_info(db, user)
    if not info.memberships:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    row.expires_at = datetime.now(timezone.utc) + REMEMBER_IDLE
    access = create_access_token(user.id, user.password_hash, row.id)
    db.commit()
    return access, info


def revoke(db: Session, raw: str) -> None:
    db.execute(delete(AuthSession).where(AuthSession.token_hash == _digest(raw)))
    db.commit()


def validate(db: Session, session_id: UUID | None, user: User) -> None:
    # Older, non-remembered access tokens retain their normal short lifetime.
    if session_id is not None and not _active(db.get(AuthSession, session_id), user):
        raise HTTPException(status_code=401, detail="Invalid or expired session")

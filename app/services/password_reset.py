import hashlib
import logging
import secrets
import time

from sqlalchemy import delete, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import mail
from app.core.security import password_version
from app.db.session import LocalSession
from app.models.auth import PasswordReset
from app.models.user import UserModel
from app.services import user_service

RESET_LIFETIME = 30 * 60
RESEND_INTERVAL = 60
logger = logging.getLogger(__name__)


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def issue_reset(db: Session, user: UserModel) -> str | None:
    now = int(time.time())
    token = secrets.token_urlsafe(32)
    values = {
        "token_digest": token_digest(token),
        "password_version": password_version(user.hashed_password),
        "expires_at": now + RESET_LIFETIME,
        "sent_at": now,
    }
    user_id = user.id
    if db.get(PasswordReset, user_id) is None:
        db.add(PasswordReset(user_id=user_id, **values))
        try:
            db.commit()
            return token
        except IntegrityError:
            db.rollback()

    updated = db.execute(
        update(PasswordReset)
        .where(PasswordReset.user_id == user_id, PasswordReset.sent_at <= now - RESEND_INTERVAL)
        .values(**values)
    ).rowcount
    db.commit()
    return token if updated else None


def send_reset(email: str) -> None:
    with LocalSession() as db:
        user = user_service.get_user_by_email(db, email)
        if user is None:
            return
        recipient = user.email
        token = issue_reset(db, user)
    if token is not None:
        try:
            mail.send_password_reset_email(recipient, token)
        except (OSError, ValueError) as error:
            logger.warning("Password reset email delivery failed (%s).", type(error).__name__)


def reset_password(db: Session, token: str, password: str) -> UserModel | None:
    digest = token_digest(token)
    reset = db.query(PasswordReset).filter_by(token_digest=digest).first()
    if reset is None or reset.expires_at <= int(time.time()):
        return None
    user = db.get(UserModel, reset.user_id)
    if user is None or not user_service.stage_password_change(db, user, password, reset.password_version):
        return None

    consumed = db.execute(
        delete(PasswordReset).where(
            PasswordReset.user_id == user.id,
            PasswordReset.token_digest == digest,
            PasswordReset.expires_at > int(time.time()),
        )
    ).rowcount
    if consumed != 1:
        db.rollback()
        return None
    db.commit()
    return user

from sqlalchemy import func, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from pydantic import EmailStr
import secrets

from app.core.google_oauth import GoogleAccount
from app.models.auth import GoogleIdentity
from app.models.user import UserModel
from app.schemas.user import UserCreate
from app.core.security import hash_password, password_version, verify_password

def get_user_by_email(db: Session, email: EmailStr):
    user = db.query(UserModel).filter(UserModel.email == email).first()
    if user is not None:
        return user
    matches = db.query(UserModel).filter(func.lower(UserModel.email) == email.lower()).limit(2).all()
    return matches[0] if len(matches) == 1 else None

def get_user_by_id(db: Session, user_id: int):
    user = db.query(UserModel).filter(UserModel.id==user_id).first()
    return user
    
def register_user(db: Session, body: UserCreate):
    
    if db.query(UserModel.id).filter(func.lower(UserModel.email) == body.email.lower()).first():
        return None

    hash_pass = hash_password(body.password)
    
    new_user = UserModel(email=body.email, hashed_password=hash_pass)
    
    db.add(new_user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return None
    db.refresh(new_user)
    
    return new_user

def authenticate_user(db: Session, email: EmailStr, password: str):
    user = get_user_by_email(db, email)
    if not user:
        return None
    
    if not verify_password(password, user.hashed_password):
        return None
    
    return user


class GoogleAccountConflict(Exception):
    pass


class GoogleLinkRequired(Exception):
    def __init__(self, user: UserModel):
        self.user = user
        super().__init__()


def google_subject(db: Session, user_id: int) -> str | None:
    return db.query(GoogleIdentity.subject).filter_by(user_id=user_id).scalar()


def existing_google_login_account(db: Session, email: str) -> None:
    user = get_user_by_email(db, email)
    if user is not None:
        if google_subject(db, user.id):
            raise GoogleAccountConflict("Choose the Google account already connected to this Linkline account.")
        raise GoogleLinkRequired(user)
    if db.query(UserModel.id).filter(func.lower(UserModel.email) == email.lower()).first():
        raise GoogleAccountConflict("Sign in with the email and password for your Linkline account.")


def sign_in_with_google(db: Session, account: GoogleAccount) -> UserModel:
    identity = db.get(GoogleIdentity, account.subject)
    if identity:
        return db.get(UserModel, identity.user_id)

    existing_google_login_account(db, account.email)

    user = UserModel(email=account.email.lower(), hashed_password=hash_password(secrets.token_urlsafe(48)))
    try:
        db.add(user)
        db.flush()
        db.add(GoogleIdentity(subject=account.subject, user_id=user.id))
        db.commit()
    except IntegrityError:
        db.rollback()
        identity = db.get(GoogleIdentity, account.subject)
        if identity:
            return db.get(UserModel, identity.user_id)
        existing_google_login_account(db, account.email)
        raise
    return user


def connect_google(db: Session, user: UserModel, account: GoogleAccount) -> UserModel:
    if account.email.lower() != user.email.lower():
        raise GoogleAccountConflict("Choose the Google account that uses your Linkline email.")
    identity = db.get(GoogleIdentity, account.subject)
    if identity and identity.user_id == user.id:
        return user
    if identity or google_subject(db, user.id):
        raise GoogleAccountConflict("A Google account is already connected.")

    db.add(GoogleIdentity(subject=account.subject, user_id=user.id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        identity = db.get(GoogleIdentity, account.subject)
        if not identity or identity.user_id != user.id:
            raise GoogleAccountConflict("Linkline could not connect Google. Start sign-in again.") from None
    return user


def stage_password_change(db: Session, user: UserModel, password: str, version: str) -> bool:
    current_hash = user.hashed_password
    if password_version(current_hash) != version:
        return False
    updated = db.execute(
        update(UserModel)
        .where(UserModel.id == user.id, UserModel.hashed_password == current_hash)
        .values(hashed_password=hash_password(password))
    )
    return updated.rowcount == 1

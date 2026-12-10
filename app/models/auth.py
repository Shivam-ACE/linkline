from sqlalchemy import BigInteger, Column, ForeignKey, Integer, String

from app.db.base import Base


class PasswordReset(Base):
    __tablename__ = "password_resets"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    token_digest = Column(String(64), nullable=False, unique=True)
    password_version = Column(String(64), nullable=False)
    expires_at = Column(BigInteger, nullable=False)
    sent_at = Column(BigInteger, nullable=False)


class GoogleIdentity(Base):
    __tablename__ = "google_identities"

    subject = Column(String(255), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True)

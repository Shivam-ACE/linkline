from pwdlib import PasswordHash
import hmac
import jwt
from datetime import datetime, timedelta, timezone
from app.core.config import settings

password_hash = PasswordHash.recommended()

def hash_password(password):
    return password_hash.hash(password)

def verify_password(plain_password, hashed_password):
    return password_hash.verify(plain_password, hashed_password)

def password_version(hashed_password: str) -> str:
    return hmac.digest(settings.SECRET_KEY.encode(), hashed_password.encode(), "sha256").hex()

def create_access_token(data: dict):
    temp_data = data.copy()
    exp_time = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    temp_data["exp"] = exp_time
    
    token = jwt.encode(temp_data, settings.SECRET_KEY, settings.ALGORITHM)
    
    return token

import hmac
import logging
from ipaddress import ip_address

from fastapi import Depends, HTTPException, status, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import jwt
from sqlalchemy.orm import Session
from redis.exceptions import RedisError

from app.core.config import settings
from app.core.security import password_version
from app.db.session import get_db
from app.services.user_service import get_user_by_id
from app.models.user import UserModel
from app.core.cache import redis_client

scheme = HTTPBearer(auto_error=False)
logger = logging.getLogger(__name__)
exception = HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="could not validate credentials..", headers={"WWW-Authenticate": "Bearer"})

def get_current_user(credentials: HTTPAuthorizationCredentials | None = Depends(scheme), db: Session = Depends(get_db)):
    if credentials is None:
        raise exception
    
    token = credentials.credentials
    
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=settings.ALGORITHM)
    except jwt.InvalidTokenError:
        raise exception
    
    user_id_str = payload.get("sub")
    if user_id_str is None:
        raise exception
    
    try:
        user_id = int(user_id_str)
    except ValueError:
        raise exception
          
    user = get_user_by_id(db, user_id)

    if user is None:
        raise exception
    version = payload.get("pwd")
    if version is not None and version != password_version(user.hashed_password):
        raise exception
    return user

def check_rate_limit(key: str, max_requests: int, window_seconds: int) -> None:
    pipe = redis_client.pipeline()
    pipe.incr(key)
    pipe.expire(key, window_seconds, nx=True)
    count, _ = pipe.execute()
    if count > max_requests:
        ttl = redis_client.ttl(key)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Try again shortly.",
            headers={"Retry-After": str(ttl if ttl > 0 else window_seconds)},
        )


def client_address(request: Request) -> str:
    """The visitor's address as reported by the trusted hosting proxy, or the socket peer."""
    header = settings.client_ip_header
    if header:
        # A proxy may list several addresses; the first is the original client.
        return request.headers.get(header, "").split(",")[0].strip()
    return request.client.host if request.client else ""


def limit_guest_links(request: Request) -> None:
    unavailable = "Guest shortening is temporarily unavailable. Try again shortly."
    if not settings.GUEST_LINKS_ENABLED:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=unavailable)

    try:
        client_ip = ip_address(client_address(request))
    except ValueError:
        logger.warning("Guest rate limit could not determine the client address")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=unavailable) from None

    address = getattr(client_ip, "ipv4_mapped", None) or client_ip
    client_key = hmac.digest(settings.SECRET_KEY.encode(), address.packed, "sha256").hex()
    try:
        check_rate_limit(f"limit:guest:{client_key}", 5, 60)
    except RedisError as error:
        logger.warning("Guest rate limit could not use Redis (%s)", type(error).__name__)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=unavailable) from None


def rate_limit(max_requests: int, window_seconds: int):
    def dependency(
        request: Request,
        current_user: UserModel = Depends(get_current_user)
    ):
        key = f"limit:{current_user.id}:{request.url.path}"
        
        try:
            check_rate_limit(key, max_requests, window_seconds)
        except RedisError:
            return
        
    return dependency

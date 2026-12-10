import base64
import hashlib
import hmac
import json
import logging
import secrets
import time
from dataclasses import dataclass
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

import jwt
from pydantic import validate_email

from app.core.config import settings

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
FLOW_LIFETIME = 10 * 60
logger = logging.getLogger(__name__)


class InvalidGoogleLogin(Exception):
    pass


class GoogleUnavailable(Exception):
    pass


class RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


@dataclass(frozen=True)
class GoogleAccount:
    subject: str
    email: str


def google_configured() -> bool:
    return bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET)


def redirect_uri(origin: str | None = None) -> str:
    """The callback on the origin that started sign-in, if allowed, else the public URL.

    Google accepts only redirect URIs registered for the OAuth client, so each origin
    used for sign-in needs its /auth/google/callback URL registered there.
    """
    origin = (origin or "").rstrip("/")
    base = origin if origin in settings.allowed_origins else settings.public_url
    return f"{base}/auth/google/callback"


def flow_key() -> bytes:
    return hmac.digest(settings.SECRET_KEY.encode(), b"linkline/google-oauth", "sha256")


def start_google_flow(user_id: int | None = None, origin: str | None = None) -> dict[str, str]:
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    now = int(time.time())
    callback = redirect_uri(origin)
    flow = jwt.encode(
        {
            "redirect_uri": callback,
            "state": state,
            "nonce": nonce,
            "verifier": verifier,
            "user_id": user_id,
            "iat": now,
            "exp": now + FLOW_LIFETIME,
        },
        flow_key(),
        algorithm="HS256",
    )
    query = urlencode({
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": callback,
        "response_type": "code",
        "scope": "openid email",
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "prompt": "select_account",
    })
    return {"authorization_url": f"{AUTHORIZE_URL}?{query}", "state": state, "flow_token": flow}


def read_google_flow(token: str, state: str) -> dict:
    try:
        flow = jwt.decode(token, flow_key(), algorithms=["HS256"], options={
            "require": ["exp", "iat", "state", "nonce", "verifier"],
        })
    except jwt.InvalidTokenError:
        raise InvalidGoogleLogin("Start Google sign-in again to get a fresh session.") from None
    if flow["state"] != state:
        raise InvalidGoogleLogin("Google sign-in could not be matched to this session.")
    return flow


def password_challenge(action: str, user_id: int, account: GoogleAccount, version: str) -> str:
    now = int(time.time())
    return jwt.encode({
        "action": action, "user_id": user_id, "subject": account.subject,
        "email": account.email, "pwd": version, "iat": now, "exp": now + FLOW_LIFETIME,
    }, flow_key(), algorithm="HS256")


def read_password_challenge(token: str, action: str) -> dict:
    try:
        claims = jwt.decode(token, flow_key(), algorithms=["HS256"], options={
            "require": ["exp", "iat", "action", "user_id", "subject", "email", "pwd"],
        })
        if claims["action"] != action:
            raise jwt.InvalidTokenError("Incorrect action")
    except jwt.InvalidTokenError:
        raise InvalidGoogleLogin("This request expired. Continue with Google to try again.") from None
    return claims


def fetch_id_token(code: str, verifier: str, callback: str) -> str:
    body = urlencode({
        "client_id": settings.GOOGLE_CLIENT_ID,
        "client_secret": settings.GOOGLE_CLIENT_SECRET,
        "code": code,
        "code_verifier": verifier,
        "redirect_uri": callback,
        "grant_type": "authorization_code",
    }).encode()
    request = Request(TOKEN_URL, data=body, headers={
        "Accept": "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
    })
    try:
        with build_opener(RejectRedirects()).open(request, timeout=8) as response:
            return json.load(response)["id_token"]
    except HTTPError as error:
        if error.code == 400:
            raise InvalidGoogleLogin("Google did not accept this sign-in. Start again and try a fresh code.") from None
        logger.warning("Google OAuth token endpoint rejected the request with HTTP %s.", error.code)
        if error.code == 401:
            raise GoogleUnavailable("Google rejected Linkline’s OAuth credentials.") from None
        raise GoogleUnavailable("Google’s sign-in service returned an error. Try again later.") from None
    except (URLError, OSError) as error:
        cause = error.reason if isinstance(error, URLError) else error
        logger.warning(
            "Could not connect to the Google OAuth token endpoint (%s, OS error %s).",
            type(cause).__name__,
            getattr(cause, "winerror", None) or getattr(cause, "errno", None),
        )
        raise GoogleUnavailable("Linkline’s server could not connect to Google to finish signing you in.") from None
    except (ValueError, KeyError, TypeError):
        logger.warning("Google OAuth token endpoint returned a response without an ID token.")
        raise GoogleUnavailable("Google returned an unexpected sign-in response. Try again later.") from None


def exchange_google_code(code: str, flow: dict) -> GoogleAccount:
    # OIDC permits relying on the validated TLS connection for an ID token received
    # directly from the token endpoint. The browser can supply only a code and flow.
    # The signed flow records the callback used to start sign-in. Flows started
    # before this field existed used the public URL.
    id_token = fetch_id_token(code, flow["verifier"], flow.get("redirect_uri") or redirect_uri())
    try:
        claims = jwt.decode(
            id_token, audience=settings.GOOGLE_CLIENT_ID,
            issuer=["https://accounts.google.com", "accounts.google.com"],
            options={
                "verify_signature": False, "verify_exp": True, "verify_iat": True,
                "verify_nbf": True, "verify_aud": True, "verify_iss": True, "verify_sub": True,
                "require": ["iss", "aud", "exp", "iat", "sub", "nonce", "email", "email_verified"],
            },
        )
        if claims.get("azp", settings.GOOGLE_CLIENT_ID) != settings.GOOGLE_CLIENT_ID:
            raise ValueError("Invalid authorized party")
        if claims["aud"] not in (settings.GOOGLE_CLIENT_ID, [settings.GOOGLE_CLIENT_ID]):
            raise ValueError("Invalid audience")
        if claims["nonce"] != flow["nonce"] or claims["iat"] < flow["iat"] - 60:
            raise ValueError("Invalid Google session")
        if claims["email_verified"] is not True or not claims["sub"] or len(claims["sub"]) > 255:
            raise ValueError("Unverified identity")
        _, email = validate_email(claims["email"])
    except (jwt.InvalidTokenError, ValueError, TypeError, AttributeError):
        raise InvalidGoogleLogin("Google could not verify the identity for this sign-in.") from None
    return GoogleAccount(claims["sub"], email)

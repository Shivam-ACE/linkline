from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, scheme
from app.core import google_oauth, mail
from app.core.security import create_access_token, password_version, verify_password
from app.db.session import get_db
from app.models.auth import PasswordReset
from app.models.user import UserModel
from app.schemas.user import (
    GoogleCallbackRequest,
    GoogleFlowResponse,
    GooglePasswordAction,
    GooglePasswordConfirmation,
    GoogleStatusResponse,
    PasswordResetConfirmation,
    PasswordResetRequest,
    ProfileResponse,
    TokenResponse,
    UserCreate,
    UserResponse,
)
from app.services import password_reset, user_service

auth_routes = APIRouter(prefix="/auth", tags=["Auth"])


def session_token(user: UserModel) -> TokenResponse:
    return TokenResponse(access_token=create_access_token({
        "sub": str(user.id), "pwd": password_version(user.hashed_password),
    }))


@auth_routes.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(body: UserCreate, db: Session = Depends(get_db)):
    user = user_service.register_user(db, body)
    if not user:
        raise HTTPException(400, "An account already uses this email. Sign in instead.")
    return user


@auth_routes.post("/login", response_model=TokenResponse)
def login(body: UserCreate, db: Session = Depends(get_db)):
    user = user_service.authenticate_user(db, body.email, body.password)
    if not user:
        raise HTTPException(401, "The email or password is incorrect. If you signed up with Google, continue with Google.")
    return session_token(user)


@auth_routes.post("/password/forgot")
def forgot_password(body: PasswordResetRequest, background_tasks: BackgroundTasks):
    if not mail.mail_configured():
        raise HTTPException(
            503,
            "Email resets require outgoing mail. If you use Google, sign in with Google and set a password from My Links.",
        )
    background_tasks.add_task(password_reset.send_reset, body.email)
    return {"message": "If the address belongs to a Linkline account, a reset link will arrive shortly."}


@auth_routes.post("/password/reset", response_model=TokenResponse)
def reset_password(body: PasswordResetConfirmation, db: Session = Depends(get_db)):
    user = password_reset.reset_password(db, body.token, body.password)
    if user is None:
        raise HTTPException(400, "This reset link expired or was already used. Request a new link.")
    return session_token(user)


@auth_routes.get("/me", response_model=ProfileResponse)
def me(user: UserModel = Depends(get_current_user), db: Session = Depends(get_db)):
    return ProfileResponse(
        id=user.id, email=user.email, created_at=user.created_at,
        google_connected=user_service.google_subject(db, user.id) is not None,
    )


def require_google() -> None:
    if not google_oauth.google_configured():
        raise HTTPException(503, "Google sign-in is temporarily unavailable.")


@auth_routes.get("/google/status", response_model=GoogleStatusResponse)
def google_status():
    return GoogleStatusResponse(enabled=google_oauth.google_configured())


@auth_routes.post("/google/start", response_model=GoogleFlowResponse)
def google_start(request: Request):
    require_google()
    return google_oauth.start_google_flow(origin=request.headers.get("origin"))


@auth_routes.post("/google/password/start", response_model=GoogleFlowResponse)
def google_password_start(
    request: Request, user: UserModel = Depends(get_current_user), db: Session = Depends(get_db),
):
    require_google()
    if not user_service.google_subject(db, user.id):
        raise HTTPException(409, "Connect your Google account through Continue with Google first.")
    return google_oauth.start_google_flow(user.id, origin=request.headers.get("origin"))


def password_action(action, user, account):
    return GooglePasswordAction(
        action=action, email=user.email,
        challenge=google_oauth.password_challenge(action, user.id, account, password_version(user.hashed_password)),
    )


@auth_routes.post("/google/finish", response_model=TokenResponse | GooglePasswordAction)
def google_finish(
    body: GoogleCallbackRequest,
    credentials: HTTPAuthorizationCredentials | None = Depends(scheme),
    db: Session = Depends(get_db),
):
    require_google()
    try:
        flow = google_oauth.read_google_flow(body.flow_token, body.state)
        user = None
        if flow.get("user_id") is not None:
            user = get_current_user(credentials, db)
            if user.id != flow["user_id"]:
                raise HTTPException(401, "Sign in to the account where you started this password change.")

        account = google_oauth.exchange_google_code(body.code, flow)
        if user is not None:
            if user_service.google_subject(db, user.id) != account.subject:
                raise HTTPException(409, "Choose the Google account connected to your Linkline account.")
            return password_action("set_password", user, account)
        try:
            return session_token(user_service.sign_in_with_google(db, account))
        except user_service.GoogleLinkRequired as error:
            return password_action("link_google", error.user, account)
    except google_oauth.InvalidGoogleLogin as error:
        raise HTTPException(401, str(error)) from None
    except google_oauth.GoogleUnavailable as error:
        raise HTTPException(503, str(error)) from None
    except user_service.GoogleAccountConflict as error:
        raise HTTPException(409, str(error)) from None


def read_challenge(body: GooglePasswordConfirmation, action: str, db: Session):
    try:
        claims = google_oauth.read_password_challenge(body.challenge, action)
    except google_oauth.InvalidGoogleLogin as error:
        raise HTTPException(401, str(error)) from None
    user = user_service.get_user_by_id(db, claims["user_id"])
    if user is None or password_version(user.hashed_password) != claims["pwd"]:
        raise HTTPException(401, "Start again with Google to get a fresh session.")
    return claims, user


@auth_routes.post("/google/link", response_model=TokenResponse)
def google_link(body: GooglePasswordConfirmation, db: Session = Depends(get_db)):
    claims, user = read_challenge(body, "link_google", db)
    if not verify_password(body.password, user.hashed_password):
        raise HTTPException(401, "The Linkline password is incorrect.")
    try:
        account = google_oauth.GoogleAccount(claims["subject"], claims["email"])
        return session_token(user_service.connect_google(db, user, account))
    except user_service.GoogleAccountConflict as error:
        raise HTTPException(409, str(error)) from None


@auth_routes.post("/password/set", response_model=TokenResponse)
def set_password(body: GooglePasswordConfirmation, db: Session = Depends(get_db)):
    claims, user = read_challenge(body, "set_password", db)
    if user_service.google_subject(db, user.id) != claims["subject"]:
        raise HTTPException(401, "Choose the Google account connected to your Linkline account.")
    if not user_service.stage_password_change(db, user, body.password, claims["pwd"]):
        db.rollback()
        raise HTTPException(409, "Start again with Google to set your password.")
    db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
    db.commit()
    return session_token(user)

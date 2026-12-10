import os
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

# Vercel sets this system variable in every deployment, including at function runtime.
ON_VERCEL = os.environ.get("VERCEL") == "1"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    DATABASE_URL: str
    SECRET_KEY: str
    ALGORITHM: str
    ACCESS_TOKEN_EXPIRE_MINUTES: int
    REDIS_URL: str
    # Extra origins that may call the API and start Google sign-in, such as a preview
    # deployment's branch URL. The app's own public origin is always allowed. Register
    # each origin's /auth/google/callback URL with Google.
    FRONTEND_ORIGINS: list[str] = ["http://127.0.0.1:8000", "http://localhost:8000"]
    # Leave empty on Vercel to use the project's production domain.
    FRONTEND_PUBLIC_URL: str = ""
    GUEST_LINKS_ENABLED: bool = True
    # Request header that carries the visitor's address, set by the hosting proxy.
    # Defaults to x-vercel-forwarded-for on Vercel. Never set it where clients
    # can supply the header themselves.
    CLIENT_IP_HEADER: str = ""
    GUEST_TRUST_RENDER_CLIENT_IP: bool = False
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_SECURITY: Literal["starttls", "tls", "none"] = "starttls"
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""

    @property
    def public_url(self) -> str:
        if self.FRONTEND_PUBLIC_URL:
            return self.FRONTEND_PUBLIC_URL.rstrip("/")
        if ON_VERCEL and os.environ.get("VERCEL_PROJECT_PRODUCTION_URL"):
            return "https://" + os.environ["VERCEL_PROJECT_PRODUCTION_URL"]
        return "http://127.0.0.1:8000"

    @property
    def allowed_origins(self) -> list[str]:
        origins = [self.public_url, *(origin.rstrip("/") for origin in self.FRONTEND_ORIGINS)]
        return list(dict.fromkeys(origins))

    @property
    def client_ip_header(self) -> str:
        if self.GUEST_TRUST_RENDER_CLIENT_IP:
            # Render overwrites this header at its public Cloudflare ingress.
            return "cf-connecting-ip"
        if self.CLIENT_IP_HEADER:
            return self.CLIENT_IP_HEADER.lower()
        # Vercel overwrites this header at its edge, so clients cannot spoof it.
        return "x-vercel-forwarded-for" if ON_VERCEL else ""


settings = Settings()

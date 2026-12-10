from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    DATABASE_URL: str
    SECRET_KEY: str
    ALGORITHM: str
    ACCESS_TOKEN_EXPIRE_MINUTES: int
    REDIS_URL: str
    FRONTEND_ORIGINS: list[str] = ["http://127.0.0.1:5173", "http://localhost:5173"]
    FRONTEND_PUBLIC_URL: str = "http://127.0.0.1:5173"
    GUEST_LINKS_ENABLED: bool = True
    GUEST_TRUST_RENDER_CLIENT_IP: bool = False
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_SECURITY: Literal["starttls", "tls", "none"] = "starttls"
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""

settings = Settings()

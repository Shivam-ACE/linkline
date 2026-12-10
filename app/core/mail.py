import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import quote

from app.core.config import settings


def mail_configured() -> bool:
    return bool(settings.SMTP_HOST and settings.SMTP_FROM_EMAIL)


def send_password_reset_email(recipient: str, token: str) -> None:
    reset_url = f"{settings.FRONTEND_PUBLIC_URL.rstrip('/')}/reset-password#token={quote(token)}"
    message = EmailMessage()
    message["Subject"] = "Reset your Linkline password"
    message["From"] = settings.SMTP_FROM_EMAIL
    message["To"] = recipient
    message.set_content(
        "Open this link to choose a new Linkline password.\n\n"
        f"{reset_url}\n\n"
        "This link expires in 30 minutes. If you did not request it, you can ignore this email."
    )

    if settings.SMTP_SECURITY == "tls":
        client = smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=8, context=ssl.create_default_context())
    else:
        client = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=8)
    with client:
        if settings.SMTP_SECURITY == "starttls":
            client.starttls(context=ssl.create_default_context())
        if settings.SMTP_USERNAME:
            client.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
        client.send_message(message)

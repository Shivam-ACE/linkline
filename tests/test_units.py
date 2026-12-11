from urllib.parse import parse_qs, urlsplit

from app.core import google_oauth
from app.core.base62 import RESERVED_CODES, encode_id, short_code
from app.core.config import settings


def test_reserved_codes_get_a_prefix_that_cannot_collide():
    for code in RESERVED_CODES:
        n = 0
        for character in code:
            n = n * 62 + "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ".index(character)
        assert encode_id(n) == code
        assert short_code(n) == "0" + code
    assert short_code(12345) == encode_id(12345)


def test_google_redirect_uses_only_allowed_origins(monkeypatch):
    monkeypatch.setattr(settings, "FRONTEND_PUBLIC_URL", "https://linkline.example")
    monkeypatch.setattr(settings, "FRONTEND_ORIGINS", ["https://preview.linkline.example/"])
    assert google_oauth.redirect_uri("https://preview.linkline.example") == \
        "https://preview.linkline.example/auth/google/callback"
    for untrusted in (None, "", "https://evil.example", "null"):
        assert google_oauth.redirect_uri(untrusted) == "https://linkline.example/auth/google/callback"


def test_google_flow_records_its_redirect_for_the_code_exchange(monkeypatch):
    monkeypatch.setattr(settings, "FRONTEND_PUBLIC_URL", "https://linkline.example")
    monkeypatch.setattr(settings, "FRONTEND_ORIGINS", ["https://preview.linkline.example"])
    flow = google_oauth.start_google_flow(origin="https://preview.linkline.example")
    query = parse_qs(urlsplit(flow["authorization_url"]).query)
    claims = google_oauth.read_google_flow(flow["flow_token"], flow["state"])
    assert query["redirect_uri"] == [claims["redirect_uri"]] == ["https://preview.linkline.example/auth/google/callback"]

    captured = {}
    monkeypatch.setattr(google_oauth, "fetch_id_token", lambda code, verifier, callback: captured.setdefault("uri", callback) and "x")
    try:
        google_oauth.exchange_google_code("code", claims)
    except google_oauth.InvalidGoogleLogin:
        pass
    assert captured["uri"] == claims["redirect_uri"]


def test_client_ip_header_selection(monkeypatch):
    monkeypatch.setattr(settings, "GUEST_TRUST_RENDER_CLIENT_IP", False)
    monkeypatch.setattr(settings, "CLIENT_IP_HEADER", "X-Vercel-Forwarded-For")
    assert settings.client_ip_header == "x-vercel-forwarded-for"
    monkeypatch.setattr(settings, "GUEST_TRUST_RENDER_CLIENT_IP", True)
    assert settings.client_ip_header == "cf-connecting-ip"


def test_click_sources_devices_and_browsers():
    from app.services.analytics import browser_name, device_type, referrer_source

    iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    edge = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0"
    tablet = "Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36"
    assert (device_type(iphone), browser_name(iphone)) == ("Mobile", "Safari")
    assert (device_type(edge), browser_name(edge)) == ("Desktop", "Edge")
    assert device_type(tablet) == "Tablet"
    assert device_type("Slackbot-LinkExpanding 1.0") == browser_name("Twitterbot/1.0") == "Bot"
    assert device_type(None) == browser_name("") == "Unknown"
    assert referrer_source(None) == "Direct"
    assert referrer_source("https://www.linkedin.com/feed/") == "linkedin.com"
    assert referrer_source("android-app://com.slack") == "com.slack"
    assert referrer_source("not a url") == "Other"

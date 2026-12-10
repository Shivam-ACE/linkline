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

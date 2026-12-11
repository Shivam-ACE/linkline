import json
import os
from ipaddress import IPv6Address
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.engine import make_url

if os.environ.get("LINKLINE_INTEGRATION_TESTS") != "1":
    pytest.skip("Integration tests require disposable local services.", allow_module_level=True)

database = make_url(os.environ["DATABASE_URL"])
redis = urlsplit(os.environ["REDIS_URL"])
if database.host != "127.0.0.1" or database.database != "linkline_test" or redis.hostname != "127.0.0.1":
    raise RuntimeError("Run the integration suite against the local test services.")

from app.api import deps
from app.core.cache import redis_client
from app.core.config import settings
from app.db.migrate_guest_links import migrate_guest_links
from app.db.session import LocalSession, engine
from app.main import app
from app.models.click import ClickModel
from app.models.link import LinkModel

DESTINATION = {"original_url": "https://example.com/docs"}


@pytest.fixture
def client():
    address = str(IPv6Address(uuid4().int))
    with TestClient(app, client=(address, 5000), follow_redirects=False) as test_client:
        yield test_client


def test_migration_preserves_existing_owner_and_accepts_guest():
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        connection.exec_driver_sql("CREATE TEMP TABLE links (id integer, user_id integer NOT NULL)")
        try:
            connection.exec_driver_sql("INSERT INTO pg_temp.links VALUES (1, 42)")
            assert migrate_guest_links(connection) is True
            assert migrate_guest_links(connection) is False
            connection.exec_driver_sql("INSERT INTO pg_temp.links VALUES (2, NULL)")
            rows = connection.exec_driver_sql("SELECT * FROM pg_temp.links ORDER BY id").all()
            assert rows == [(1, 42), (2, None)]
        finally:
            connection.exec_driver_sql("DROP TABLE pg_temp.links")


def test_guest_link_redirects_without_click_records(client):
    assert client.post("/api/links/guest", json={"original_url": "file:///tmp/test"}).status_code == 422
    response = client.post("/api/links/guest", json=DESTINATION)
    assert response.status_code == 201
    code = response.json()["short_code"]
    cache_key = f"link:{code}"

    with LocalSession() as session:
        link = session.scalar(select(LinkModel).where(LinkModel.short_code == code))
        assert link.user_id is None
        link_id = link.id

    # A cache entry written by the previous release has no tracking flag.
    redis_client.setex(cache_key, 60, json.dumps({"id": link_id, **DESTINATION}))
    redirected = client.get(f"/{code}")
    assert redirected.status_code == 302
    assert redirected.headers["location"] == DESTINATION["original_url"]
    assert json.loads(redis_client.get(cache_key))["track_clicks"] is False
    assert client.get(f"/{code}").status_code == 302
    with LocalSession() as session:
        assert session.scalar(select(ClickModel).where(ClickModel.link_id == link_id)) is None


def test_guest_quota_cannot_be_changed_by_client_headers_locally(client):
    for _ in range(5):
        assert client.post("/api/links/guest", json=DESTINATION).status_code == 201
    limited = client.post("/api/links/guest", json=DESTINATION, headers={
        "CF-Connecting-IP": "192.0.2.42",
        "X-Forwarded-For": "192.0.2.43",
    })
    assert limited.status_code == 429
    assert 1 <= int(limited.headers["Retry-After"]) <= 60


def test_vercel_client_ip_header_sets_the_guest_quota(client, monkeypatch):
    monkeypatch.setattr(settings, "CLIENT_IP_HEADER", "X-Vercel-Forwarded-For")
    assert client.post("/api/links/guest", json=DESTINATION).status_code == 503
    address = str(IPv6Address(uuid4().int))
    for _ in range(5):
        response = client.post("/api/links/guest", json=DESTINATION, headers={"X-Vercel-Forwarded-For": address})
        assert response.status_code == 201
    other = client.post("/api/links/guest", json=DESTINATION, headers={
        "X-Vercel-Forwarded-For": str(IPv6Address(uuid4().int)),
    })
    assert other.status_code == 201
    limited = client.post("/api/links/guest", json=DESTINATION, headers={"X-Vercel-Forwarded-For": address})
    assert limited.status_code == 429


def test_app_pages_and_short_links_share_the_root(client):
    for page in ("/", "/login", "/dashboard", "/auth/google/callback", "/links/12"):
        response = client.get(page)
        assert response.status_code == 200
        assert "<title>Linkline" in response.text
    assert client.get("/src/app.js").status_code == 200
    for name, kind in (("favicon.svg", "image/svg+xml"), ("favicon.ico", "image/"), ("apple-touch-icon.png", "image/png")):
        response = client.get("/" + name)
        assert response.status_code == 200
        assert response.headers["content-type"].startswith(kind)
    assert client.get("/api/docs").status_code == 200
    assert client.get("/zzzzzzzz").status_code == 404


def test_trailing_slashes_redirect_to_the_page_without_one(client):
    for path, target in (
        ("/login/", "/login"),
        ("/dashboard//", "/dashboard"),
        ("/links/12/", "/links/12"),
        ("/auth/google/callback/?code=a&state=b", "/auth/google/callback?code=a&state=b"),
        # Decoded, these paths are //evil.example/ and /\\evil.example/.
        ("/%2F%2Fevil.example/", "/evil.example"),
        ("/%5Cevil.example/", "/evil.example"),
    ):
        response = client.get(path)
        assert response.status_code == 308, path
        assert response.headers["location"] == target, path
    # The API keeps its trailing slash.
    assert client.get("/api/links/").status_code == 401


def test_vercel_does_not_strip_slashes_the_api_needs():
    # Vercel's trailingSlash: false would redirect /api/links/ to /api/links, and
    # FastAPI would redirect it back, so the browser loops until the request fails.
    config = json.loads((Path(__file__).resolve().parents[1] / "vercel.json").read_text())
    slash_routes = [path for path in app.openapi()["paths"] if path.startswith("/api/") and path.endswith("/")]
    assert slash_routes, "expected the link collection route to keep its trailing slash"
    assert config.get("trailingSlash") is not False


def test_render_client_ip_mode_requires_ingress_header(client, monkeypatch):
    monkeypatch.setattr(settings, "GUEST_TRUST_RENDER_CLIENT_IP", True)
    assert client.post("/api/links/guest", json=DESTINATION).status_code == 503
    address = str(IPv6Address(uuid4().int))
    for _ in range(5):
        response = client.post("/api/links/guest", json=DESTINATION, headers={"CF-Connecting-IP": address})
        assert response.status_code == 201
    limited = client.post("/api/links/guest", json=DESTINATION, headers={
        "CF-Connecting-IP": address,
        "X-Forwarded-For": "192.0.2.42",
    })
    assert limited.status_code == 429


def test_guest_create_requires_redis_and_existing_redirects_continue(client, monkeypatch):
    created = client.post("/api/links/guest", json=DESTINATION)
    assert created.status_code == 201

    def redis_unavailable(*_args, **_kwargs):
        raise RedisError("test connection failure")

    monkeypatch.setattr(deps.redis_client, "pipeline", redis_unavailable)
    monkeypatch.setattr(deps.redis_client, "get", redis_unavailable)
    monkeypatch.setattr(deps.redis_client, "setex", redis_unavailable)
    assert client.post("/api/links/guest", json=DESTINATION).status_code == 503
    assert client.get(f"/{created.json()['short_code']}").status_code == 302


def test_signed_in_links_keep_analytics_and_deactivation(client):
    guest_response = client.post("/api/links/guest", json=DESTINATION)
    assert guest_response.status_code == 201
    credentials = {"email": f"user-{uuid4().hex}@example.com", "password": "linkline-test-password"}
    assert client.post("/api/auth/register", json=credentials).status_code == 201
    login = client.post("/api/auth/login", json=credentials)
    assert login.status_code == 200
    auth = {"Authorization": f"Bearer {login.json()['access_token']}"}

    owned = client.post("/api/links/", headers=auth, json=DESTINATION)
    assert owned.status_code == 201
    link = owned.json()
    assert [entry["id"] for entry in client.get("/api/links/", headers=auth).json()] == [link["id"]]
    assert client.get(f"/{link['short_code']}").status_code == 302
    assert client.get(f"/{link['short_code']}").status_code == 302
    stats = client.get(f"/api/links/{link['id']}/stats", headers=auth)
    assert stats.status_code == 200
    assert stats.json()["total_clicks"] == 2
    assert client.patch(f"/api/links/{link['id']}/deactivate", headers=auth).status_code == 200
    assert client.get(f"/{link['short_code']}").status_code == 404


def test_link_list_and_stats_report_aggregates(client):
    credentials = {"email": f"stats-{uuid4().hex}@example.com", "password": "linkline-test-password"}
    assert client.post("/api/auth/register", json=credentials).status_code == 201
    auth = {"Authorization": f"Bearer {client.post('/api/auth/login', json=credentials).json()['access_token']}"}
    link = client.post("/api/links/", headers=auth, json=DESTINATION).json()
    other = client.post("/api/links/", headers=auth, json=DESTINATION).json()
    iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    for referer in ("https://www.linkedin.com/feed/", "https://www.linkedin.com/", None):
        headers = {"User-Agent": iphone, **({"Referer": referer} if referer else {})}
        assert client.get(f"/{link['short_code']}", headers=headers).status_code == 302

    listed = {entry["id"]: entry for entry in client.get("/api/links/", headers=auth).json()}
    assert (listed[link["id"]]["click_count"], listed[link["id"]]["clicks_7d"]) == (3, 3)
    assert listed[other["id"]]["click_count"] == 0

    stats = client.get(f"/api/links/{link['id']}/stats?days=7", headers=auth).json()
    assert (stats["total_clicks"], stats["clicks_in_range"], stats["clicks_previous"]) == (3, 3, 0)
    assert len(stats["daily"]) == 7 and stats["daily"][-1]["clicks"] == 3
    assert stats["referrers"] == [{"name": "linkedin.com", "clicks": 2}, {"name": "Direct", "clicks": 1}]
    assert stats["devices"] == [{"name": "Mobile", "clicks": 3}]
    assert stats["browsers"] == [{"name": "Safari", "clicks": 3}]
    assert stats["clicks"][0]["device"] == "Mobile"
    assert client.get(f"/api/links/{link['id']}/stats?days=400", headers=auth).status_code == 422

    activity = client.get("/api/links/activity?days=30", headers=auth).json()
    assert activity["days"] == 30 and len(activity["daily"]) == 30
    assert activity["daily"][-1]["clicks"] == 3

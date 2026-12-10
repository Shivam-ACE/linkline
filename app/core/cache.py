import json

import redis
from redis.exceptions import RedisError

from app.core.config import settings

redis_client = redis.from_url(
    settings.REDIS_URL,
    decode_responses=True,
)

CACHE_TTL_SECONDS = 3600


def _cache_key(code: str):
    return f"link:{code}"


def get_cached_link(code: str):
    try:
        raw = redis_client.get(_cache_key(code))
    except RedisError:
        return None

    if raw is None:
        return None

    try:
        payload = json.loads(raw)
    except ValueError:
        return None

    if not isinstance(payload, dict) or not isinstance(payload.get("track_clicks"), bool):
        return None
    return payload


def cache_link(code: str, link_id: int, original_url: str, *, track_clicks: bool) -> None:
    payload = json.dumps({
        "id": link_id,
        "original_url": original_url,
        "track_clicks": track_clicks,
    })
    try:
        redis_client.setex(_cache_key(code), CACHE_TTL_SECONDS, payload)
    except RedisError:
        pass


def delete_cached_link(code: str) -> None:
    try:
        redis_client.delete(_cache_key(code))
    except RedisError:
        pass

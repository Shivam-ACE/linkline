"""Click aggregates for the dashboard and link analytics pages.

Dates are bucketed by the database's own clock, the same clock that stamps
clicked_at, so the window boundaries and the stored times always agree.
"""
import re
from collections import Counter
from datetime import date, timedelta
from urllib.parse import urlsplit

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.click import ClickModel
from app.models.link import LinkModel

TOP_ITEMS = 5

_BOT = re.compile(r"bot|crawl|spider|slurp|facebookexternalhit|curl|wget|python-|httpx|go-http|preview", re.I)
_TABLET = re.compile(r"iPad|Tablet|PlayBook|Silk|Kindle")
_MOBILE = re.compile(r"Mobi|iPhone|iPod|Android")
_BROWSERS = (
    ("Edge", re.compile(r"Edg(?:e|A|iOS)?/")),
    ("Opera", re.compile(r"OPR/|Opera")),
    ("Samsung Internet", re.compile(r"SamsungBrowser/")),
    ("Firefox", re.compile(r"Firefox/|FxiOS/")),
    ("Chrome", re.compile(r"Chrome/|CriOS/")),
    ("Safari", re.compile(r"Safari/")),
)


def device_type(user_agent: str | None) -> str:
    if not user_agent:
        return "Unknown"
    if _BOT.search(user_agent):
        return "Bot"
    if _TABLET.search(user_agent) or ("Android" in user_agent and "Mobile" not in user_agent):
        return "Tablet"
    if _MOBILE.search(user_agent):
        return "Mobile"
    return "Desktop"


def browser_name(user_agent: str | None) -> str:
    if not user_agent:
        return "Unknown"
    if _BOT.search(user_agent):
        return "Bot"
    for name, pattern in _BROWSERS:
        if pattern.search(user_agent):
            return name
    return "Other"


def referrer_source(referer: str | None) -> str:
    if not referer:
        return "Direct"
    try:
        host = urlsplit(referer).hostname
    except ValueError:
        host = None
    if not host:
        return "Other"
    return host[4:] if host.startswith("www.") else host


def user_links(user_id: int):
    return ClickModel.link_id.in_(select(LinkModel.id).where(LinkModel.user_id == user_id))


def one_link(link_id: int):
    return ClickModel.link_id == link_id


def window(db: Session, days: int) -> tuple[date, date]:
    today = db.scalar(select(func.current_date()))
    return today - timedelta(days=days - 1), today


def daily_clicks(db: Session, scope, days: int) -> list[dict]:
    start, today = window(db, days)
    day = func.date(ClickModel.clicked_at)
    counts = dict(db.execute(
        select(day, func.count()).where(scope, ClickModel.clicked_at >= start).group_by(day)
    ).all())
    return [
        {"date": start + timedelta(days=offset), "clicks": counts.get(start + timedelta(days=offset), 0)}
        for offset in range(days)
    ]


def count_clicks(db: Session, scope, start: date | None = None, end: date | None = None) -> int:
    query = select(func.count()).select_from(ClickModel).where(scope)
    if start is not None:
        query = query.where(ClickModel.clicked_at >= start)
    if end is not None:
        query = query.where(ClickModel.clicked_at < end)
    return db.scalar(query)


def _top(counter: Counter) -> list[dict]:
    ranked = sorted(counter.items(), key=lambda item: (-item[1], item[0]))
    top = [{"name": name, "clicks": clicks} for name, clicks in ranked[:TOP_ITEMS]]
    rest = sum(clicks for _, clicks in ranked[TOP_ITEMS:])
    if rest:
        top.append({"name": "Other", "clicks": rest})
    return top


def breakdowns(db: Session, scope, start: date) -> dict:
    in_range = (scope, ClickModel.clicked_at >= start)
    referrers, devices, browsers = Counter(), Counter(), Counter()
    for referer, clicks in db.execute(
        select(ClickModel.referer, func.count()).where(*in_range).group_by(ClickModel.referer)
    ):
        referrers[referrer_source(referer)] += clicks
    for user_agent, clicks in db.execute(
        select(ClickModel.user_agent, func.count()).where(*in_range).group_by(ClickModel.user_agent)
    ):
        devices[device_type(user_agent)] += clicks
        browsers[browser_name(user_agent)] += clicks
    unique = db.scalar(select(func.count(func.distinct(ClickModel.ip_address))).where(*in_range))
    return {
        "referrers": _top(referrers), "devices": _top(devices), "browsers": _top(browsers),
        "unique_visitors": unique,
    }


def link_click_counts(db: Session, user_id: int) -> dict[int, tuple[int, int]]:
    """Total and last-7-day clicks for each of a user's links that has any."""
    start, _ = window(db, 7)
    rows = db.execute(
        select(ClickModel.link_id, func.count(), func.count().filter(ClickModel.clicked_at >= start))
        .where(user_links(user_id))
        .group_by(ClickModel.link_id)
    )
    return {link_id: (total, recent) for link_id, total, recent in rows}

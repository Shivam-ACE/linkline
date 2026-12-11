from datetime import timedelta

from fastapi import APIRouter, Depends, status, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, limit_guest_links, rate_limit

from app.db.session import get_db

from app.models.user import UserModel
from app.models.link import LinkModel

from app.schemas.link import GuestLinkResponse, LinkCreate, LinkResponse
from app.schemas.click import ActivityResponse, LinkStatsResponse

from app.services.link_service import create_link, get_link_by_id, get_links_by_user, deactivate_link
from app.services import analytics
from app.services.click_service import recent_clicks

from app.core.cache import delete_cached_link

link_routes = APIRouter(prefix="/links", tags=["Links"])

@link_routes.post(
    "/guest",
    response_model=GuestLinkResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(limit_guest_links)],
)
def shorten_guest_link(data: LinkCreate, db: Session = Depends(get_db)):
    return create_link(db, data, user_id=None)

@link_routes.post("/", response_model=LinkResponse, status_code= status.HTTP_201_CREATED, dependencies=[Depends(rate_limit(10, 60))])
def shorten_link(data: LinkCreate, db: Session= Depends(get_db), current_user: UserModel= Depends(get_current_user)):
    return create_link(db, data, current_user.id)

# Date ranges the analytics pages offer.
RangeDays = Query(30, ge=7, le=90, description="Number of days to report, ending today")


@link_routes.get("/activity", response_model=ActivityResponse)
def link_activity(days: int = RangeDays, db: Session = Depends(get_db), current_user: UserModel = Depends(get_current_user)):
    return ActivityResponse(days=days, daily=analytics.daily_clicks(db, analytics.user_links(current_user.id), days))


@link_routes.get("/{link_id}/stats", response_model=LinkStatsResponse)
def link_stats(
    link_id: int, days: int = RangeDays,
    db: Session = Depends(get_db), current_user: UserModel = Depends(get_current_user),
):
    link = get_link_by_id(db, link_id)

    if link is None or link.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Link not found..")

    scope = analytics.one_link(link.id)
    start, _ = analytics.window(db, days)
    return LinkStatsResponse(
        link_id=link.id,
        short_code=link.short_code,
        original_url=link.original_url,
        is_active=link.is_active,
        created_at=link.created_at,
        total_clicks=analytics.count_clicks(db, scope),
        clicks=recent_clicks(db, link.id),
        days=days,
        clicks_in_range=analytics.count_clicks(db, scope, start),
        clicks_previous=analytics.count_clicks(db, scope, start - timedelta(days=days), start),
        daily=analytics.daily_clicks(db, scope, days),
        **analytics.breakdowns(db, scope, start),
    )


@link_routes.get("/", response_model=list[LinkResponse])
def get_links(db: Session = Depends(get_db), current_user: UserModel = Depends(get_current_user)):
    counts = analytics.link_click_counts(db, current_user.id)
    return [
        LinkResponse.model_validate(link, from_attributes=True).model_copy(update={
            "click_count": counts.get(link.id, (0, 0))[0], "clicks_7d": counts.get(link.id, (0, 0))[1],
        })
        for link in get_links_by_user(db, current_user.id)
    ]

@link_routes.patch("/{link_id}/deactivate", response_model=LinkResponse)
def deactivate_my_link(link_id: int, db: Session = Depends(get_db), current_user: UserModel = Depends(get_current_user)):
    link = get_link_by_id(db, link_id)
    
    if link is None or link.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Link not found..")
    
    updated = deactivate_link(db, link)
    delete_cached_link(link.short_code)
    return updated

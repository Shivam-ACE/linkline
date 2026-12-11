from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, computed_field

from app.services.analytics import browser_name, device_type, referrer_source


class ClickResponse(BaseModel):
    id: int
    link_id: int
    clicked_at: datetime
    ip_address: str | None = None
    user_agent: str | None = None
    referer: str | None = None

    model_config = ConfigDict(from_attributes=True)

    @computed_field
    @property
    def source(self) -> str:
        return referrer_source(self.referer)

    @computed_field
    @property
    def device(self) -> str:
        return device_type(self.user_agent)

    @computed_field
    @property
    def browser(self) -> str:
        return browser_name(self.user_agent)


class DailyClicks(BaseModel):
    date: date
    clicks: int


class ClickShare(BaseModel):
    name: str
    clicks: int


class ActivityResponse(BaseModel):
    days: int
    daily: list[DailyClicks]


class LinkStatsResponse(BaseModel):
    link_id: int
    short_code: str
    original_url: str
    is_active: bool
    created_at: datetime
    total_clicks: int
    # The most recent clicks, newest first, regardless of the date range.
    clicks: list[ClickResponse]
    days: int
    clicks_in_range: int
    clicks_previous: int
    unique_visitors: int
    daily: list[DailyClicks]
    referrers: list[ClickShare]
    devices: list[ClickShare]
    browsers: list[ClickShare]

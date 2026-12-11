import logging

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.click import ClickModel

logger = logging.getLogger(__name__)


def record_click(db: Session, link_id: int, ip_address: str | None, user_agent: str | None, referer: str | None):
    # Runs inside the request: serverless hosts may stop work scheduled after the response.
    # A failed insert must not stop the visitor from reaching the destination.
    try:
        db.add(ClickModel(link_id=link_id, ip_address=ip_address, user_agent=user_agent, referer=referer))
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        logger.warning("Could not record a click for link %s (%s)", link_id, type(error).__name__)


def recent_clicks(db: Session, link_id: int, limit: int = 25):
    return (
        db.query(ClickModel)
        .filter(ClickModel.link_id == link_id)
        .order_by(ClickModel.clicked_at.desc(), ClickModel.id.desc())
        .limit(limit)
        .all()
    )

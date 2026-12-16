"""Inbox, unread count, alert settings on a wishlist item, notification settings (#51)."""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.alerts import check
from app.db import get_session
from app.grades import GRADES
from app.models import Notification, User, ZipCode
from app.routers.me import user_settings
from app.routers.stock import get_now
from app.routers.wishlist import own_item
from app.sessions import current_user

router = APIRouter(prefix="/api/me", tags=["notifications"])

DB = Annotated[Session, Depends(get_session)]
Me = Annotated[User, Depends(current_user)]
Now = Annotated[datetime, Depends(get_now)]


class NotificationView(BaseModel):
    id: int
    kind: Literal["stock", "price", "store", "hold"]
    title: str
    body: str
    link: str
    created_at: datetime
    read: bool


class Inbox(BaseModel):
    unread: int
    items: list[NotificationView]


class Unread(BaseModel):
    unread: int


def _delivered(user: User, now: datetime):
    return (Notification.user_id == user.id, Notification.deliver_at <= now)


def _unread(db: Session, user: User, now: datetime) -> int:
    return db.scalar(select(func.count()).select_from(Notification).where(
        *_delivered(user, now), Notification.read_at.is_(None))) or 0


@router.get("/notifications/unread", response_model=Unread)
def unread(user: Me, db: DB, now: Now) -> Unread:
    """The header's count. Also where new matches are found (at most once a minute)."""
    check(db, user, user_settings(db, user), now)
    return Unread(unread=_unread(db, user, now))


@router.get("/notifications", response_model=Inbox)
def inbox(user: Me, db: DB, now: Now) -> Inbox:
    check(db, user, user_settings(db, user), now)
    rows = db.scalars(select(Notification).where(*_delivered(user, now))
                      .order_by(Notification.deliver_at.desc(), Notification.id.desc()).limit(100)).all()
    return Inbox(unread=_unread(db, user, now), items=[
        NotificationView(id=n.id, kind=n.kind, title=n.title, body=n.body, link=n.link,
                         created_at=n.deliver_at, read=n.read_at is not None) for n in rows])


@router.post("/notifications/{notification_id}/read", response_model=Unread)
def mark_read(notification_id: int, user: Me, db: DB, now: Now) -> Unread:
    row = db.get(Notification, notification_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(404, "Notification not found")
    row.read_at = row.read_at or now
    db.commit()
    return Unread(unread=_unread(db, user, now))


@router.post("/notifications/read", response_model=Unread)
def mark_all_read(user: Me, db: DB, now: Now) -> Unread:
    db.execute(update(Notification).where(*_delivered(user, now), Notification.read_at.is_(None)).values(read_at=now))
    db.commit()
    return Unread(unread=0)


class AlertChange(BaseModel):
    """Rule 1: price and condition are the wishlist item's own; distance and on/off are the alert's."""

    on: bool
    max_price: float | None = Field(default=None, gt=0, le=100_000)
    radius_mi: Literal[10, 25, 50, 100] | None = None  # None: any distance
    min_condition: str | None = None


class AlertView(BaseModel):
    on: bool
    max_price: float | None
    radius_mi: int | None
    min_condition: str | None
    home_zip: str | None


@router.post("/wishlist/{item_id}/alert", response_model=AlertView)
def set_alert(item_id: int, body: AlertChange, user: Me, db: DB) -> AlertView:
    item = own_item(db, user, item_id)
    if body.min_condition is not None and body.min_condition not in GRADES:
        raise HTTPException(422, f"Minimum condition must be one of {', '.join(GRADES)}")
    if body.on and (not user.home_zip or db.get(ZipCode, user.home_zip) is None):
        raise HTTPException(422, "Set your home ZIP in You › Settings first")
    item.alert_on, item.alert_radius_mi = body.on, body.radius_mi
    item.max_price, item.min_condition = body.max_price, body.min_condition
    user_settings(db, user).notifications_checked_at = None  # look again now, not in a minute
    db.commit()
    return AlertView(on=item.alert_on, max_price=float(item.max_price) if item.max_price is not None else None,
                     radius_mi=item.alert_radius_mi, min_condition=item.min_condition, home_zip=user.home_zip)

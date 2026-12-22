"""Notifications for the bell next to the user avatar.

Everything is worked out when asked for; the only thing stored is when each user last
opened the bell (users.notifications_seen_at). Two kinds of item:

- deadlines: open 受注台帳 orders whose 納期 has passed or falls within DEADLINE_WINDOW_DAYS,
  and 納品台帳 rows whose 完了日 falls within the same window;
- activity: business operations that other users recorded in 操作ログ.

Every signed-in user sees the same deadlines and everyone else's activity, whatever their role.
"""

from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from ..auth import get_current_user
from ..database import get_db
from ..models import OperationLog, Order, SalesRecord, User, utcnow

router = APIRouter(prefix="/notifications", tags=["notifications"])

# Japan has no daylight saving time, so a fixed offset is exact (the server itself runs in UTC).
JST = timezone(timedelta(hours=9))

DEADLINE_WINDOW_DAYS = 7
DEADLINE_LIMIT = 50
ACTIVITY_DAYS = 14
ACTIVITY_LIMIT = 30

OPEN_ORDER_STATUSES = ("open", "in_progress")

# Operations on business records; logins and account changes are left out.
ACTIVITY_ACTIONS = (
    "create_quote",
    "update_quote",
    "delete_quote",
    "convert_quote_to_order",
    "create_order",
    "update_order",
    "delete_order",
    "create_delivery",
    "delete_delivery",
    "create_invoice",
    "update_invoice",
    "delete_invoice",
    "create_sales",
    "update_sales",
    "delete_sales",
    "data_import",
)


def _aware(value: datetime | None) -> datetime | None:
    # SQLite returns naive datetimes; the app stores them in UTC.
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _newer(value: datetime | None, seen_at: datetime | None) -> bool:
    value = _aware(value)
    return seen_at is None or (value is not None and value > seen_at)


def _order_title(order: Order) -> str:
    if order.project_name:
        return order.project_name
    names = [line.item_name for line in order.lines if line.item_name]
    if not names:
        return ""
    return names[0] if len(names) == 1 else f"{names[0]} 他{len(names) - 1}件"


@router.get("")
def list_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    now = utcnow()
    today: date = now.astimezone(JST).date()
    horizon = today + timedelta(days=DEADLINE_WINDOW_DAYS)
    seen_at = _aware(current_user.notifications_seen_at)
    # Deadlines are a daily reminder: they count as unread again each day until opened.
    deadlines_unread = seen_at is None or seen_at < datetime.combine(today, time.min, tzinfo=JST)

    orders = (
        db.query(Order)
        .options(selectinload(Order.customer), selectinload(Order.lines))
        .filter(
            Order.status.in_(OPEN_ORDER_STATUSES),
            Order.due_date.isnot(None),
            Order.due_date <= horizon,
        )
        .order_by(Order.due_date.asc(), Order.id.asc())
        .limit(DEADLINE_LIMIT)
        .all()
    )
    sales = (
        db.query(SalesRecord)
        .filter(
            SalesRecord.completion_date.isnot(None),
            SalesRecord.completion_date >= today,
            SalesRecord.completion_date <= horizon,
        )
        .order_by(SalesRecord.completion_date.asc(), SalesRecord.id.asc())
        .limit(DEADLINE_LIMIT)
        .all()
    )

    deadlines = [
        {
            "key": f"order-{order.id}",
            "kind": "order",
            "id": order.id,
            "label": order.order_no,
            "title": _order_title(order),
            "customer_name": order.customer_name,
            "due_date": order.due_date,
            "days_left": (order.due_date - today).days,
            "quantity": order.remaining_quantity if order.lines else None,
            "unit": "個",
            "unread": deadlines_unread or _newer(order.created_at, seen_at),
        }
        for order in orders
    ] + [
        {
            "key": f"sales-{record.id}",
            "kind": "sales",
            "id": record.id,
            "label": record.customer_order_no or "",
            "title": record.item_name or "",
            "customer_name": record.customer_name or "",
            "due_date": record.completion_date,
            "days_left": (record.completion_date - today).days,
            "quantity": record.quantity,
            "unit": record.unit or "個",
            "unread": deadlines_unread,
        }
        for record in sales
    ]
    deadlines.sort(key=lambda item: (item["due_date"], item["kind"] != "order", item["id"]))

    logs = (
        db.query(OperationLog)
        .filter(
            OperationLog.action.in_(ACTIVITY_ACTIONS),
            OperationLog.created_at >= now - timedelta(days=ACTIVITY_DAYS),
            or_(OperationLog.user_id.is_(None), OperationLog.user_id != current_user.id),
        )
        .order_by(OperationLog.created_at.desc(), OperationLog.id.desc())
        .limit(ACTIVITY_LIMIT)
        .all()
    )
    activities = [
        {
            "id": log.id,
            "action": log.action,
            "user_name": log.user_name,
            "target_type": log.target_type,
            "target_id": log.target_id,
            "target_label": log.target_label,
            "detail": log.detail,
            "created_at": _aware(log.created_at),
            "unread": _newer(log.created_at, seen_at),
        }
        for log in logs
    ]

    unread_count = sum(1 for item in deadlines if item["unread"]) + sum(
        1 for item in activities if item["unread"]
    )
    return {
        "today": today,
        "window_days": DEADLINE_WINDOW_DAYS,
        "seen_at": seen_at,
        "unread_count": unread_count,
        "deadlines": deadlines,
        "activities": activities,
    }


@router.post("/seen")
def mark_notifications_seen(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    current_user.notifications_seen_at = utcnow()
    db.commit()
    return {"seen_at": current_user.notifications_seen_at}

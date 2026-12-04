from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import Customer, Item, Order, Quote
from ..schemas import DashboardStats

router = APIRouter(
    prefix="/dashboard",
    tags=["dashboard"],
    dependencies=[Depends(get_current_user)],
)


@router.get("", response_model=DashboardStats)
def get_dashboard(db: Session = Depends(get_db)) -> DashboardStats:
    customers = db.query(Customer).count()
    active_customers = db.query(Customer).filter(Customer.is_active.is_(True)).count()
    items = db.query(Item).filter(Item.is_active.is_(True)).count()
    open_orders = db.query(Order).filter(Order.status.in_(["open", "in_progress"])).count()
    quote_count = db.query(Quote).count()
    order_total = (
        db.query(func.coalesce(func.sum(Order.total_amount), 0))
        .filter(Order.status != "cancelled")
        .scalar()
        or 0
    )
    recent_orders = (
        db.query(Order)
        .filter(Order.status.in_(["open", "in_progress"]))
        .order_by(Order.due_date.is_(None), Order.due_date.asc(), Order.id.asc())
        .limit(5)
        .all()
    )

    return DashboardStats(
        customers=customers,
        active_customers=active_customers,
        items=items,
        open_orders=open_orders,
        quote_count=quote_count,
        order_total=int(order_total),
        recent_orders=recent_orders,
    )

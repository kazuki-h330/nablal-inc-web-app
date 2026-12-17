from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import OperationLog, User
from ..schemas import OperationLogRead

router = APIRouter(prefix="/logs", tags=["logs"])


@router.get("")
def list_logs(
    action: str | None = None,
    user_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = Query(default=200, le=1000),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(OperationLog)

    if current_user.role == "staff":
        q = q.filter(OperationLog.user_id == current_user.id)

    if action:
        q = q.filter(OperationLog.action == action)
    if user_id is not None:
        q = q.filter(OperationLog.user_id == user_id)
    if date_from:
        q = q.filter(func.date(OperationLog.created_at) >= date_from)
    if date_to:
        q = q.filter(func.date(OperationLog.created_at) <= date_to)

    total = q.count()
    items = q.order_by(OperationLog.created_at.desc()).offset(offset).limit(limit).all()
    return {
        "items": [OperationLogRead.model_validate(i) for i in items],
        "total": total,
    }


@router.get("/actions", response_model=list[str])
def list_action_types(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[str]:
    rows = db.query(OperationLog.action).distinct().order_by(OperationLog.action).all()
    return [r[0] for r in rows]


@router.get("/login-history")
def login_history(
    limit: int = Query(default=100, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    q = db.query(OperationLog).filter(OperationLog.action == "login")
    total = q.count()
    items = q.order_by(OperationLog.created_at.desc()).offset(offset).limit(limit).all()
    return {
        "items": [OperationLogRead.model_validate(i) for i in items],
        "total": total,
    }

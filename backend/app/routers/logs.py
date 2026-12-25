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
    _user: User = Depends(get_current_user),
):
    # Every signed-in user sees the whole log, staff included (client request, 2026-12-22).
    # Logins and failed logins are in it too (client request, 2026-12-25: 二段階認証 work).
    q = db.query(OperationLog)

    if action:
        q = q.filter(OperationLog.action == action)
    if user_id is not None:
        q = q.filter(OperationLog.user_id == user_id)
    if date_from:
        q = q.filter(func.date(OperationLog.created_at) >= date_from)
    if date_to:
        q = q.filter(func.date(OperationLog.created_at) <= date_to)

    total = q.count()
    # id breaks ties so entries saved in the same instant never repeat or vanish across pages.
    items = (
        q.order_by(OperationLog.created_at.desc(), OperationLog.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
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

    user_cache: dict[int, User | None] = {}
    result = []
    for log in items:
        if log.user_id not in user_cache:
            user_cache[log.user_id] = db.get(User, log.user_id) if log.user_id else None
        u = user_cache[log.user_id]
        entry = OperationLogRead.model_validate(log).model_dump()
        entry["user_position"] = u.position if u else None
        entry["user_email"] = u.email if u else None
        result.append(entry)
    return {"items": result, "total": total}

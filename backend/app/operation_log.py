from __future__ import annotations

from fastapi import Request
from sqlalchemy.orm import Session

from .models import OperationLog, User


def log_operation(
    db: Session,
    *,
    user: User | None = None,
    user_id: int | None = None,
    user_name: str = "",
    action: str,
    target_type: str | None = None,
    target_id: int | None = None,
    target_label: str | None = None,
    detail: str | None = None,
    request: Request | None = None,
) -> OperationLog:
    if user is not None:
        user_id = user.id
        user_name = user.name

    ip = None
    if request is not None:
        ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if not ip and request.client:
            ip = request.client.host

    entry = OperationLog(
        user_id=user_id,
        user_name=user_name,
        action=action,
        target_type=target_type,
        target_id=target_id,
        target_label=target_label,
        detail=detail,
        ip_address=ip,
    )
    db.add(entry)
    db.flush()
    return entry

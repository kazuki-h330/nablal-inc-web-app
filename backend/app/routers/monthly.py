from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import MonthlyRecord
from ..schemas import MonthlyPoint

router = APIRouter(
    prefix="/monthly",
    tags=["monthly"],
    dependencies=[Depends(get_current_user)],
)


@router.get("", response_model=list[MonthlyPoint])
def list_monthly(db: Session = Depends(get_db)) -> list[MonthlyPoint]:
    records = db.query(MonthlyRecord).order_by(MonthlyRecord.year_month).all()
    months: dict[str, dict[str, int]] = {}
    for record in records:
        months.setdefault(record.year_month, {"actual": 0, "forecast": 0})[record.kind] = record.sales
    return [
        MonthlyPoint(
            year_month=year_month,
            actual=values.get("actual", 0),
            forecast=values.get("forecast", 0),
        )
        for year_month, values in sorted(months.items())
    ]

import re

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import Customer, Order, Quote
from ..schemas import CustomerCreate, CustomerRead, CustomerUpdate

def next_customer_code(db: Session) -> str:
    numbers = []
    for (code,) in db.query(Customer.code).all():
        match = re.fullmatch(r"C(\d+)", code or "")
        if match:
            numbers.append(int(match.group(1)))
    return f"C{(max(numbers) + 1) if numbers else 1:03d}"


router = APIRouter(
    prefix="/customers",
    tags=["customers"],
    dependencies=[Depends(get_current_user)],
)


@router.get("", response_model=list[CustomerRead])
def list_customers(q: str | None = None, db: Session = Depends(get_db)) -> list[Customer]:
    query = db.query(Customer)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(or_(Customer.code.ilike(needle), Customer.name.ilike(needle)))
    return query.order_by(
        Customer.is_active.desc(),
        func.coalesce(Customer.total_amount, 0).desc(),
        Customer.code,
    ).all()


@router.get("/next-code")
def get_next_customer_code(db: Session = Depends(get_db)) -> dict[str, str]:
    return {"code": next_customer_code(db)}


@router.post("", response_model=CustomerRead, status_code=status.HTTP_201_CREATED)
def create_customer(payload: CustomerCreate, db: Session = Depends(get_db)) -> Customer:
    data = payload.model_dump()
    data["code"] = (data.get("code") or "").strip() or next_customer_code(db)
    if db.query(Customer).filter(Customer.code == data["code"]).first():
        raise HTTPException(status_code=400, detail="この顧客コードはすでに使われています。")
    customer = Customer(**data)
    db.add(customer)
    db.commit()
    db.refresh(customer)
    return customer


@router.get("/{customer_id}", response_model=CustomerRead)
def get_customer(customer_id: int, db: Session = Depends(get_db)) -> Customer:
    customer = db.get(Customer, customer_id)
    if not customer:
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")
    return customer


@router.put("/{customer_id}", response_model=CustomerRead)
def update_customer(customer_id: int, payload: CustomerUpdate, db: Session = Depends(get_db)) -> Customer:
    customer = db.get(Customer, customer_id)
    if not customer:
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")

    data = payload.model_dump(exclude_unset=True)
    if "code" in data:
        duplicate = (
            db.query(Customer)
            .filter(Customer.code == data["code"], Customer.id != customer_id)
            .first()
        )
        if duplicate:
            raise HTTPException(status_code=400, detail="この顧客コードはすでに使われています。")

    for key, value in data.items():
        setattr(customer, key, value)
    db.commit()
    db.refresh(customer)
    return customer


@router.delete("/{customer_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_customer(customer_id: int, db: Session = Depends(get_db)) -> None:
    customer = db.get(Customer, customer_id)
    if not customer:
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")
    if db.query(Order).filter(Order.customer_id == customer_id).first() or db.query(Quote).filter(
        Quote.customer_id == customer_id
    ).first():
        raise HTTPException(
            status_code=400,
            detail="この顧客には受注・見積が紐づいているため削除できません。無効化してください。",
        )
    db.delete(customer)
    db.commit()

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import Customer, Item
from ..schemas import ItemCreate, ItemRead, ItemUpdate

router = APIRouter(
    prefix="/items",
    tags=["items"],
    dependencies=[Depends(get_current_user)],
)


def next_item_code(db: Session, customer_id: int | None) -> str:
    customer = db.get(Customer, customer_id) if customer_id else None
    prefix = f"{customer.code}-" if customer and customer.code else "P-"
    codes = (
        db.query(Item.code)
        .filter(Item.code.like(f"{prefix}%"))
        .all()
    )
    highest = 0
    for (code,) in codes:
        suffix = code[len(prefix) :]
        if suffix.isdigit():
            highest = max(highest, int(suffix))
    return f"{prefix}{highest + 1:03d}"


@router.get("", response_model=list[ItemRead])
def list_items(q: str | None = None, db: Session = Depends(get_db)) -> list[Item]:
    query = db.query(Item)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(or_(Item.code.ilike(needle), Item.name.ilike(needle)))
    return query.order_by(
        func.coalesce(Item.order_count, 0).desc(), Item.code.asc()
    ).all()


@router.get("/next-code")
def get_next_item_code(
    customer_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return {"code": next_item_code(db, customer_id)}


@router.post("", response_model=ItemRead, status_code=status.HTTP_201_CREATED)
def create_item(payload: ItemCreate, db: Session = Depends(get_db)) -> Item:
    data = payload.model_dump()
    code = (data.pop("code") or "").strip() or next_item_code(db, data.get("customer_id"))
    if db.query(Item).filter(Item.code == code).first():
        raise HTTPException(status_code=400, detail="この品名コードはすでに使われています。")
    if payload.customer_id and not db.get(Customer, payload.customer_id):
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")
    item = Item(code=code, **data)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.get("/{item_id}", response_model=ItemRead)
def get_item(item_id: int, db: Session = Depends(get_db)) -> Item:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="品名が見つかりません。")
    return item


@router.put("/{item_id}", response_model=ItemRead)
def update_item(item_id: int, payload: ItemUpdate, db: Session = Depends(get_db)) -> Item:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="品名が見つかりません。")

    data = payload.model_dump(exclude_unset=True)
    if "code" in data:
        code = (data.get("code") or "").strip() or item.code
        data["code"] = code
        duplicate = db.query(Item).filter(Item.code == code, Item.id != item_id).first()
        if duplicate:
            raise HTTPException(status_code=400, detail="この品名コードはすでに使われています。")
    if data.get("customer_id") and not db.get(Customer, data["customer_id"]):
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")

    for key, value in data.items():
        setattr(item, key, value)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(item_id: int, db: Session = Depends(get_db)) -> None:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="品名が見つかりません。")
    db.delete(item)
    db.commit()

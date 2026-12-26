from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..item_steps import (
    add_spelling,
    attach_steps,
    clean_step_prices,
    find_spelling_owner,
    find_step_group,
    item_spellings,
    rename_spelling_rows,
    spelling_usage,
    stored_step_prices,
)
from ..models import Customer, Item, OrderLine, QuoteLine, User
from ..operation_log import log_operation
from ..schemas import ItemCreate, ItemRead, ItemSpellingUsage, ItemUpdate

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
        # display_name too, so a 工程 spelling such as 「H2N2978_L2」 finds its entry.
        query = query.filter(
            or_(Item.code.ilike(needle), Item.name.ilike(needle), Item.display_name.ilike(needle))
        )
    items = query.order_by(
        func.coalesce(Item.order_count, 0).desc(), Item.code.asc()
    ).all()
    attach_steps(db, items)
    return items


@router.get("/next-code")
def get_next_item_code(
    customer_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return {"code": next_item_code(db, customer_id)}


@router.post("", response_model=ItemRead, status_code=status.HTTP_201_CREATED)
def create_item(payload: ItemCreate, db: Session = Depends(get_db)) -> Item:
    data = payload.model_dump()
    step_prices = data.pop("step_prices", None)
    group_steps = data.pop("group_steps", False)
    if payload.customer_id and not db.get(Customer, payload.customer_id):
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")
    name = payload.name.strip()
    if group_steps and payload.customer_id:
        owner = find_spelling_owner(db, payload.customer_id, name)
        if owner is not None:
            attach_steps(db, [owner])
            return owner
        group = find_step_group(db, payload.customer_id, name)
        if group is not None:
            add_spelling(group, name, payload.unit_price)
            db.commit()
            db.refresh(group)
            attach_steps(db, [group])
            group.__dict__["_grouped"] = True
            return group
    code = (data.pop("code") or "").strip() or next_item_code(db, data.get("customer_id"))
    if db.query(Item).filter(Item.code == code).first():
        raise HTTPException(status_code=400, detail="この品名コードはすでに使われています。")
    item = Item(code=code, **data)
    item.step_prices = clean_step_prices(item, step_prices)
    db.add(item)
    db.commit()
    db.refresh(item)
    attach_steps(db, [item])
    return item


@router.get("/{item_id}", response_model=ItemRead)
def get_item(item_id: int, db: Session = Depends(get_db)) -> Item:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="品名が見つかりません。")
    attach_steps(db, [item])
    return item


@router.get("/{item_id}/spelling-usage", response_model=list[ItemSpellingUsage])
def get_spelling_usage(item_id: int, db: Session = Depends(get_db)) -> list[dict]:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="品名が見つかりません。")
    return spelling_usage(db, item)


@router.put("/{item_id}", response_model=ItemRead)
def update_item(
    item_id: int,
    payload: ItemUpdate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Item:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="品名が見つかりません。")
    old_spellings = item_spellings(item)
    old_customer = item.customer

    data = payload.model_dump(exclude_unset=True)
    if "code" in data:
        code = (data.get("code") or "").strip() or item.code
        data["code"] = code
        duplicate = db.query(Item).filter(Item.code == code, Item.id != item_id).first()
        if duplicate:
            raise HTTPException(status_code=400, detail="この品名コードはすでに使われています。")
    if data.get("customer_id") and not db.get(Customer, data["customer_id"]):
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")

    step_prices = data.pop("step_prices", None)
    renames = data.pop("renames", None) or []
    rename_rows = data.pop("rename_rows", False)
    for key, value in data.items():
        setattr(item, key, value)
    # New prices if sent; otherwise keep the stored ones (minus spellings no longer listed).
    if step_prices is None:
        step_prices = stored_step_prices(item)
    item.step_prices = clean_step_prices(item, step_prices)

    new_spellings = item_spellings(item)
    olds = [rename["old"] for rename in renames]
    if len(set(olds)) != len(olds) or any(
        rename["old"] not in old_spellings or rename["new"] not in new_spellings or rename["old"] == rename["new"]
        for rename in renames
    ):
        raise HTTPException(status_code=400, detail="表記の変更内容が正しくありません。もう一度開き直してください。")
    align = bool(renames) and rename_rows and old_customer is not None
    counts = (
        rename_spelling_rows(db, old_customer, [(rename["old"], rename["new"]) for rename in renames])
        if align
        else [(0, 0)] * len(renames)
    )
    results = []
    for rename, (sales, orders) in zip(renames, counts):
        old, new = rename["old"], rename["new"]
        results.append({"old": old, "new": new, "sales": sales, "orders": orders})
        detail = f"「{old}」→「{new}」"
        if align:
            detail += f"（納品台帳 {sales}行・受注台帳 {orders}件も変更）"
        log_operation(
            db,
            user=current_user,
            action="rename_item_spelling",
            target_type="item",
            target_id=item.id,
            target_label=item.code,
            detail=detail,
            request=request,
        )
    db.commit()
    db.refresh(item)
    attach_steps(db, [item])
    item.__dict__["_renamed"] = results
    return item


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(item_id: int, db: Session = Depends(get_db)) -> None:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="品名が見つかりません。")
    # 受注・見積 lines that point at it keep the 品名 they show and lose only the link
    # (PostgreSQL refuses to delete a referenced row).
    for model in (OrderLine, QuoteLine):
        for line in db.query(model).filter(model.item_id == item.id).all():
            if not line.description:
                line.description = item.name
            line.item_id = None
    db.delete(item)
    db.commit()

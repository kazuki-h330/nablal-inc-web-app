from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import ItemSpec, SalesRecord
from ..schemas import (
    ItemSpecCreate,
    ItemSpecRead,
    ItemSpecUpdate,
    PriceListResponse,
    PriceListRow,
)

router = APIRouter(
    prefix="/price-list",
    tags=["price-list"],
    dependencies=[Depends(get_current_user)],
)


@router.get("", response_model=PriceListResponse)
def get_price_list(
    customer: str = Query(..., min_length=1),
    db: Session = Depends(get_db),
) -> dict:
    needle = f"%{customer.strip()}%"
    rows = (
        db.query(
            SalesRecord.item_name,
            SalesRecord.quantity,
            SalesRecord.unit_price,
            func.max(SalesRecord.completion_date).label("last_date"),
            func.count(SalesRecord.id).label("cnt"),
        )
        .filter(
            SalesRecord.customer_name.ilike(needle),
            SalesRecord.unit_price > 0,
        )
        .group_by(SalesRecord.item_name, SalesRecord.quantity, SalesRecord.unit_price)
        .order_by(SalesRecord.item_name, SalesRecord.unit_price.asc())
        .all()
    )

    item_names = list({r.item_name for r in rows if r.item_name})
    specs_map: dict[str, ItemSpec] = {}
    if item_names:
        specs = db.query(ItemSpec).filter(ItemSpec.item_name.in_(item_names)).all()
        for spec in specs:
            key = spec.item_name
            if spec.customer_name and customer.strip().lower() in (spec.customer_name or "").lower():
                specs_map[key] = spec
            elif key not in specs_map:
                specs_map[key] = spec

    result_rows = []
    for r in rows:
        spec = specs_map.get(r.item_name)
        result_rows.append(
            PriceListRow(
                item_name=r.item_name or "",
                drawing_no=spec.drawing_no if spec else None,
                quantity=r.quantity,
                unit_price=r.unit_price,
                last_delivery_date=r.last_date,
                delivery_count=r.cnt,
                outer_diameter=spec.outer_diameter if spec else None,
                inner_diameter=spec.inner_diameter if spec else None,
                total_length=spec.total_length if spec else None,
                rim_thickness=spec.rim_thickness if spec else None,
                weight_kg=spec.weight_kg if spec else None,
                material=spec.material if spec else None,
                heat_treatment=spec.heat_treatment if spec else None,
                notes=spec.notes if spec else None,
            )
        )

    return {"customer_name": customer.strip(), "rows": result_rows}


@router.get("/customers")
def list_price_list_customers(db: Session = Depends(get_db)) -> list[str]:
    rows = (
        db.query(SalesRecord.customer_name)
        .filter(SalesRecord.customer_name.isnot(None), SalesRecord.customer_name != "")
        .distinct()
        .order_by(SalesRecord.customer_name)
        .all()
    )
    return [r[0] for r in rows]


@router.get("/specs", response_model=list[ItemSpecRead])
def list_specs(
    customer: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[ItemSpec]:
    q = db.query(ItemSpec)
    if customer:
        q = q.filter(ItemSpec.customer_name.ilike(f"%{customer.strip()}%"))
    return q.order_by(ItemSpec.item_name).all()


@router.post("/specs", response_model=ItemSpecRead, status_code=status.HTTP_201_CREATED)
def create_spec(payload: ItemSpecCreate, db: Session = Depends(get_db)) -> ItemSpec:
    spec = ItemSpec(**payload.model_dump())
    db.add(spec)
    db.commit()
    db.refresh(spec)
    return spec


@router.put("/specs/{spec_id}", response_model=ItemSpecRead)
def update_spec(spec_id: int, payload: ItemSpecUpdate, db: Session = Depends(get_db)) -> ItemSpec:
    spec = db.get(ItemSpec, spec_id)
    if not spec:
        raise HTTPException(status_code=404, detail="仕様が見つかりません。")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(spec, key, value)
    db.commit()
    db.refresh(spec)
    return spec


@router.delete("/specs/{spec_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_spec(spec_id: int, db: Session = Depends(get_db)) -> None:
    spec = db.get(ItemSpec, spec_id)
    if not spec:
        raise HTTPException(status_code=404, detail="仕様が見つかりません。")
    db.delete(spec)
    db.commit()


@router.post("/import-specs")
def import_specs_from_excel(
    file: UploadFile,
    db: Session = Depends(get_db),
) -> dict:
    import io
    try:
        import openpyxl
    except ImportError:
        raise HTTPException(status_code=500, detail="openpyxl is not installed on the server.")

    content = file.file.read()
    wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
    ws = wb.active
    if not ws:
        raise HTTPException(status_code=400, detail="Excelファイルにシートがありません。")

    imported = 0
    skipped = 0
    for row in ws.iter_rows(min_row=2, values_only=False):
        vals = {c.column_letter: c.value for c in row}
        customer_name = vals.get("B")
        drawing_no = vals.get("C")
        if not customer_name or not drawing_no:
            skipped += 1
            continue

        customer_name = str(customer_name).strip().replace("\n", "")
        drawing_no = str(drawing_no).strip()
        item_name = drawing_no

        outer_d = vals.get("E")
        inner_d = vals.get("F")
        total_len = vals.get("G")
        rim = vals.get("H")
        weight = vals.get("I")
        material = vals.get("K")
        heat = vals.get("L")
        raw_mat = vals.get("M")

        def to_float(v):
            if v is None:
                return None
            try:
                return float(v)
            except (ValueError, TypeError):
                return None

        existing = (
            db.query(ItemSpec)
            .filter(ItemSpec.item_name == item_name, ItemSpec.customer_name == customer_name)
            .first()
        )
        if existing:
            existing.drawing_no = drawing_no
            if to_float(outer_d) is not None:
                existing.outer_diameter = to_float(outer_d)
            if to_float(inner_d) is not None:
                existing.inner_diameter = to_float(inner_d)
            if to_float(total_len) is not None:
                existing.total_length = to_float(total_len)
            if to_float(rim) is not None:
                existing.rim_thickness = to_float(rim)
            if to_float(weight) is not None:
                existing.weight_kg = to_float(weight)
            if material:
                existing.material = str(material).strip()
            if heat:
                existing.heat_treatment = str(heat).strip()
            if raw_mat:
                existing.raw_material = str(raw_mat).strip()
        else:
            spec = ItemSpec(
                item_name=item_name,
                customer_name=customer_name,
                drawing_no=drawing_no,
                outer_diameter=to_float(outer_d),
                inner_diameter=to_float(inner_d),
                total_length=to_float(total_len),
                rim_thickness=to_float(rim),
                weight_kg=to_float(weight),
                material=str(material).strip() if material else None,
                heat_treatment=str(heat).strip() if heat else None,
                raw_material=str(raw_mat).strip() if raw_mat else None,
            )
            db.add(spec)
        imported += 1

    db.commit()
    return {"imported": imported, "skipped": skipped}

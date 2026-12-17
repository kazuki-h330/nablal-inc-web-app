import hashlib
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy import or_
from sqlalchemy.orm import Session

from .. import ai_quote_service as ai
from ..ai_similarity import find_candidates, pricing_stats
from ..auth import get_current_user
from ..config import settings
from ..database import get_db
from ..models import AiDrawing, Customer, Item, Quote, User
from ..operation_log import log_operation

router = APIRouter(
    prefix="/ai-quote",
    tags=["ai-quote"],
    dependencies=[Depends(get_current_user)],
)

PART_COLUMNS = {
    # AiDrawing column -> DrawingPart field
    "title": "title",
    "drawing_no": "drawing_no",
    "part_type": "part_type",
    "shape_summary": "shape_summary",
    "material": "material",
    "outer_diameter": "outer_diameter_mm",
    "inner_diameter": "inner_diameter_mm",
    "overall_length": "length_mm",
    "rim_thickness": "rim_thickness_mm",
    "weight": "weight_kg",
}
SEARCH_FIELDS = set(PART_COLUMNS) | {"customer_id", "part_index"}
# A new drawing is read in one request; long PDFs belong in the library (read page by page).
MAX_ANALYZE_PAGES = 5


class AiStatus(BaseModel):
    enabled: bool
    model: str
    max_upload_mb: float
    month_runs: int
    month_cost_usd: float


class AiDrawingUpdate(BaseModel):
    customer_id: int | None = None
    quantity: int | None = None
    user_notes: str | None = None
    part_index: int | None = None
    title: str | None = None
    drawing_no: str | None = None
    part_type: str | None = None
    shape_summary: str | None = None
    material: str | None = None
    outer_diameter: float | None = None
    inner_diameter: float | None = None
    overall_length: float | None = None
    rim_thickness: float | None = None
    weight: float | None = None
    quote_id: int | None = None
    item_id: int | None = None
    price_note: str | None = None


# ----------------------------------------------------------------------------- helpers


async def read_upload(file: UploadFile) -> tuple[bytes, str]:
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="ファイルが空です。")
    limit = int(settings.ai_quote_max_upload_mb * 1024 * 1024)
    if len(data) > limit:
        raise HTTPException(
            status_code=413,
            detail=f"ファイルが大きすぎます（最大 {settings.ai_quote_max_upload_mb:g}MB）。ページを分けるか、解像度を下げてください。",
        )
    media_type = ai.detect_media_type(data)
    if media_type not in ai.MEDIA_TYPES:
        raise HTTPException(
            status_code=400,
            detail="PDF・PNG・JPEG・WEBP・GIF の図面ファイルを選択してください（DXFはPDFに変換してください）。",
        )
    return data, media_type


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def get_drawing(db: Session, drawing_id: int) -> AiDrawing:
    drawing = db.get(AiDrawing, drawing_id)
    if not drawing:
        raise HTTPException(status_code=404, detail="解析データが見つかりません。")
    return drawing


def validate_customer(db: Session, customer_id: int | None) -> None:
    if customer_id and not db.get(Customer, customer_id):
        raise HTTPException(status_code=404, detail="顧客が見つかりません。")


def apply_part(drawing: AiDrawing, part: dict) -> None:
    for column, field in PART_COLUMNS.items():
        value = part.get(field)
        if isinstance(value, str):
            value = value.strip() or None
        setattr(drawing, column, value)


def main_part(drawing: AiDrawing) -> dict:
    """The part being quoted: the AI reading, with any corrections made by the user."""
    parts = drawing.extraction.get("parts") or []
    base = dict(parts[drawing.part_index]) if 0 <= drawing.part_index < len(parts) else {}
    for column, field in PART_COLUMNS.items():
        base[field] = getattr(drawing, column)
    return base


def drawing_cost(drawing: AiDrawing) -> float:
    return round(sum(ai.usage_cost_usd(u) for u in drawing.usage), 4)


def summary(drawing: AiDrawing) -> dict:
    estimate = drawing.estimate or {}
    price = estimate.get("price") or {}
    return {
        "id": drawing.id,
        "kind": drawing.kind,
        "created_at": drawing.created_at.isoformat() if drawing.created_at else None,
        "file_name": drawing.file_name,
        "media_type": drawing.media_type,
        "file_size": drawing.file_size,
        "part_index": drawing.part_index,
        "source_page": drawing.source_page,
        "customer_id": drawing.customer_id,
        "customer_name": drawing.customer_name,
        "quantity": drawing.quantity,
        "user_notes": drawing.user_notes,
        "title": drawing.title,
        "drawing_no": drawing.drawing_no,
        "part_type": drawing.part_type,
        "shape_summary": drawing.shape_summary,
        "material": drawing.material,
        "outer_diameter": drawing.outer_diameter,
        "inner_diameter": drawing.inner_diameter,
        "overall_length": drawing.overall_length,
        "rim_thickness": drawing.rim_thickness,
        "weight": drawing.weight,
        "quote_id": drawing.quote_id,
        "quote_no": drawing.quote_no,
        "item_id": drawing.item_id,
        "item_name": drawing.item_name,
        "price_note": drawing.price_note,
        "model": drawing.model,
        "has_estimate": bool(estimate),
        "estimate_unit_mid": price.get("unit_mid"),
        "cost_usd": drawing_cost(drawing),
    }


def detail(drawing: AiDrawing) -> dict:
    data = summary(drawing)
    data.update(
        {
            "extraction": drawing.extraction,
            "candidates": drawing.candidates,
            "estimate": drawing.estimate,
        }
    )
    return data


def refresh_candidates(db: Session, drawing: AiDrawing) -> None:
    candidates = find_candidates(db, main_part(drawing), drawing.customer_id, exclude_drawing_id=drawing.id)
    drawing.candidates_json = json.dumps(candidates, ensure_ascii=False)


def compact(candidate: dict) -> dict:
    return {k: v for k, v in candidate.items() if v not in (None, "", [])}


# ----------------------------------------------------------------------------- routes


@router.get("/status", response_model=AiStatus)
def ai_status(db: Session = Depends(get_db)) -> AiStatus:
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    runs = 0
    cost = 0.0
    # Counts calls by the month of the drawing row; a re-estimate of an older row counts there.
    for drawing in db.query(AiDrawing).filter(AiDrawing.created_at >= month_start):
        for usage in drawing.usage:
            runs += 1
            cost += ai.usage_cost_usd(usage)
    return AiStatus(
        enabled=ai.ai_enabled(),
        model=settings.ai_quote_model,
        max_upload_mb=settings.ai_quote_max_upload_mb,
        month_runs=runs,
        month_cost_usd=round(cost, 2),
    )


@router.post("/analyze", status_code=status.HTTP_201_CREATED)
async def analyze_drawing(
    request: Request,
    file: UploadFile = File(...),
    customer_id: int | None = Form(None),
    quantity: int | None = Form(None),
    notes: str | None = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict:
    """Step 1: read a new drawing and find similar past records."""
    validate_customer(db, customer_id)
    data, media_type = await read_upload(file)
    if media_type == "application/pdf" and ai.pdf_page_count(data) > MAX_ANALYZE_PAGES:
        raise HTTPException(
            status_code=400,
            detail=f"見積する図面は {MAX_ANALYZE_PAGES} ページ以内のPDFにしてください（必要なページだけを保存してください）。",
        )
    # Claude calls block for up to a few minutes: keep them off the event loop.
    extraction, usage = await run_in_threadpool(ai.extract_drawing, data, media_type)
    if not extraction.parts:
        raise HTTPException(status_code=422, detail="図面から部品を読み取れませんでした。図面の向きや解像度を確認してください。")

    drawing = AiDrawing(
        kind="analysis",
        file_name=(file.filename or "drawing")[:300],
        media_type=media_type,
        file_size=len(data),
        file_sha256=sha256(data),
        part_index=0,
        customer_id=customer_id or None,
        quantity=quantity if quantity and quantity > 0 else None,
        user_notes=(notes or "").strip() or None,
        extraction_json=json.dumps(extraction.model_dump(), ensure_ascii=False),
        model=usage.get("model"),
        usage_json=json.dumps([{"step": "extract", **usage}]),
    )
    apply_part(drawing, extraction.parts[0].model_dump())
    db.add(drawing)
    db.flush()
    refresh_candidates(db, drawing)
    log_operation(db, user=current_user, action="ai_analyze", target_type="ai_drawing", target_id=drawing.id, target_label=drawing.file_name, request=request)
    db.commit()
    db.refresh(drawing)
    return detail(drawing)


@router.post("/analyses/{drawing_id}/estimate")
async def estimate_drawing(
    drawing_id: int,
    request: Request,
    file: UploadFile | None = File(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict:
    """Step 2: draft quote conditions, process hours and a price range."""
    drawing = get_drawing(db, drawing_id)
    if drawing.kind != "analysis":
        raise HTTPException(status_code=400, detail="過去図面ライブラリの登録データには見積案を作成できません。")

    data: bytes | None = None
    media_type: str | None = None
    if file is not None and file.filename:
        data, media_type = await read_upload(file)
        if drawing.file_sha256 and sha256(data) != drawing.file_sha256:
            raise HTTPException(status_code=400, detail="解析したときと別の図面ファイルです。同じファイルを選択してください。")

    if not drawing.candidates_json:
        refresh_candidates(db, drawing)
    candidates = drawing.candidates
    extraction = drawing.extraction
    context = {
        "担当者の入力": {
            "顧客": drawing.customer_name or "未選択",
            "数量": drawing.quantity or "未入力（1個として計算してください）",
            "メモ": drawing.user_notes or "",
        },
        "図面から読み取った内容": {
            **{k: v for k, v in main_part(drawing).items() if v not in (None, "", [])},
            "読みやすさ": extraction.get("readability"),
            "図面上の会社名": extraction.get("customer_hint") or None,
            "読み取りの補足": extraction.get("overall_notes") or None,
        },
        "過去データの候補": [compact(c) for c in candidates],
        "L加工見積の統計": pricing_stats(db, drawing.outer_diameter),
    }

    estimate, usage = await run_in_threadpool(ai.estimate_quote, context, data, media_type)
    result = estimate.model_dump()
    known = {c["key"] for c in candidates}
    result["references"] = [r for r in result.get("references", []) if r.get("key") in known]
    result["calc"] = ai.calc_preview(result, drawing.quantity or 1)
    result["created_at"] = datetime.now(timezone.utc).isoformat()

    drawing.usage_json = json.dumps([*drawing.usage, {"step": "estimate", **usage}])
    drawing.estimate_json = json.dumps(result, ensure_ascii=False)
    drawing.model = usage.get("model") or drawing.model
    log_operation(db, user=current_user, action="ai_estimate", target_type="ai_drawing", target_id=drawing.id, target_label=drawing.file_name, request=request)
    db.commit()
    db.refresh(drawing)
    return detail(drawing)


@router.post("/library")
async def register_library(
    file: UploadFile = File(...),
    customer_id: int | None = Form(None),
    notes: str | None = Form(None),
    page: int | None = Form(None),
    db: Session = Depends(get_db),
) -> dict:
    """Register a past drawing (or a catalog such as 断面図鑑) as reference for similarity search.

    A PDF with several pages is read one page per request (page = 1..page_count), so a long
    catalog stays inside the request time limit and a failed page can be retried on its own.
    """
    validate_customer(db, customer_id)
    data, media_type = await read_upload(file)
    digest = sha256(data)
    page_count = max(1, ai.pdf_page_count(data)) if media_type == "application/pdf" else 1
    source_page: int | None = None
    content = data
    if page_count > 1:
        source_page = page or 1
        if not 1 <= source_page <= page_count:
            raise HTTPException(status_code=400, detail=f"ページは 1〜{page_count} の範囲で指定してください。")
        content = ai.pdf_page(data, source_page - 1)

    result: dict = {"page": source_page, "page_count": page_count, "already_registered": False, "created": []}
    existing = db.query(AiDrawing).filter(AiDrawing.kind == "library", AiDrawing.file_sha256 == digest)
    if source_page is not None:
        existing = existing.filter(AiDrawing.source_page == source_page)
    if existing.first():
        result["already_registered"] = True
        return result

    extraction, usage = await run_in_threadpool(ai.extract_drawing, content, media_type, library=True)
    if not extraction.parts:
        raise HTTPException(status_code=422, detail="図面から部品を読み取れませんでした。")

    document = extraction.model_dump()
    created: list[AiDrawing] = []
    for index, part in enumerate(extraction.parts):
        drawing = AiDrawing(
            kind="library",
            file_name=(file.filename or "drawing")[:300],
            media_type=media_type,
            file_size=len(data),
            file_sha256=digest,
            part_index=index,
            source_page=source_page,
            customer_id=customer_id or None,
            user_notes=(notes or "").strip() or None,
            extraction_json=json.dumps(document, ensure_ascii=False),
            model=usage.get("model"),
            # Record the call once, on the first part.
            usage_json=json.dumps([{"step": "library", **usage}] if index == 0 else []),
        )
        apply_part(drawing, part.model_dump())
        db.add(drawing)
        created.append(drawing)
    db.commit()
    for drawing in created:
        db.refresh(drawing)
    result["created"] = [summary(d) for d in created]
    return result


@router.get("/analyses")
def list_drawings(
    kind: str = "analysis",
    q: str | None = None,
    limit: int = 200,
    db: Session = Depends(get_db),
) -> list[dict]:
    query = db.query(AiDrawing).filter(AiDrawing.kind == kind)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                AiDrawing.title.ilike(needle),
                AiDrawing.drawing_no.ilike(needle),
                AiDrawing.file_name.ilike(needle),
                AiDrawing.shape_summary.ilike(needle),
                AiDrawing.material.ilike(needle),
            )
        )
    rows = (
        query.order_by(AiDrawing.created_at.desc(), AiDrawing.part_index.asc())
        .limit(max(1, min(limit, 1000)))
        .all()
    )
    if kind == "library":
        # Newest file first, but keep a multi-page catalog in page order.
        latest: dict[str, datetime] = {}
        for drawing in rows:
            current = latest.get(drawing.file_sha256)
            if current is None or drawing.created_at > current:
                latest[drawing.file_sha256] = drawing.created_at
        rows.sort(
            key=lambda d: (
                -latest[d.file_sha256].timestamp(),
                d.file_sha256,
                d.source_page or 0,
                d.part_index,
            )
        )
    return [summary(d) for d in rows]


@router.get("/analyses/{drawing_id}")
def get_analysis(drawing_id: int, db: Session = Depends(get_db)) -> dict:
    return detail(get_drawing(db, drawing_id))


@router.put("/analyses/{drawing_id}")
def update_analysis(drawing_id: int, payload: AiDrawingUpdate, db: Session = Depends(get_db)) -> dict:
    """Correct the reading, change inputs, or link the drawing to a quote / item."""
    drawing = get_drawing(db, drawing_id)
    data = payload.model_dump(exclude_unset=True)

    if "customer_id" in data:
        validate_customer(db, data["customer_id"])
    if data.get("quote_id") and not db.get(Quote, data["quote_id"]):
        raise HTTPException(status_code=404, detail="見積が見つかりません。")
    if data.get("item_id") and not db.get(Item, data["item_id"]):
        raise HTTPException(status_code=404, detail="品名が見つかりません。")

    if "part_index" in data:
        parts = drawing.extraction.get("parts") or []
        index = data.pop("part_index")
        if index is None or not 0 <= index < len(parts):
            raise HTTPException(status_code=400, detail="部品の番号が正しくありません。")
        if index != drawing.part_index:
            drawing.part_index = index
            apply_part(drawing, parts[index])
            data["part_index"] = index  # keep it in the change set for the search refresh

    for key, value in data.items():
        if key == "part_index":
            continue
        if isinstance(value, str):
            value = value.strip() or None
        if key == "quantity" and value is not None and value < 1:
            value = None
        setattr(drawing, key, value)

    if drawing.kind == "analysis" and SEARCH_FIELDS & set(data):
        refresh_candidates(db, drawing)
    db.commit()
    db.refresh(drawing)
    return detail(drawing)


@router.delete("/analyses/{drawing_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_analysis(drawing_id: int, db: Session = Depends(get_db)) -> None:
    drawing = get_drawing(db, drawing_id)
    db.delete(drawing)
    db.commit()

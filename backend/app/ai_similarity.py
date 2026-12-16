"""Finds past records that resemble a drawing read by the AI quote assistant.

Matching is done in code (not by the model) so it is fast, repeatable and explainable:
  - drawing number tokens (repeat orders, same machine family)   -> quotes, deliveries, items, past drawings
  - dimensions / material / part type                             -> items with dimensions, past drawings
  - words from the part name                                      -> quotes, deliveries
  - the selected customer's recent L加工 quotes                    -> price level
"""

from __future__ import annotations

import re
import statistics
import unicodedata
from collections.abc import Iterable

from sqlalchemy import or_
from sqlalchemy.orm import Session

from .models import AiDrawing, Customer, Item, Quote, SalesRecord

TOKEN_RE = re.compile(r"[A-Z0-9]+(?:-[A-Z0-9]+)*")
WORD_RE = re.compile(r"[A-Z]{4,}|[ァ-ヶー]{3,}|[一-龥]{2,}")
STOP_WORDS = {
    "ASSY", "PART", "DRAWING", "SHEET", "ITEM", "REAR", "FRONT", "UPPER", "LOWER",
    "INNER", "OUTER", "SIDE", "LEFT", "RIGHT", "STAGE", "TYPE",
}

LIMITS = {"過去図面": 8, "品名マスタ": 8, "見積": 12, "納品実績": 8}


def normalize(text: str | None) -> str:
    return unicodedata.normalize("NFKC", text or "").upper().strip()


def drawing_tokens(*texts: str | None) -> list[tuple[str, int]]:
    """Return (token, strength) pairs found in drawing numbers / part names.

    95: the drawing number itself (first two hyphen segments, so revision suffixes such as
        "-00" are ignored: "TRG698-013-00" -> "TRG698-013").
    85: its first segment ("TRG698", "50F022" from "50F022-102"); either the same part with a
        different branch number or a part of the same machine family.
    """
    found: dict[str, int] = {}
    for text in texts:
        for raw in TOKEN_RE.findall(normalize(text)):
            if not any(ch.isdigit() for ch in raw) or len(raw.replace("-", "")) < 5:
                continue
            parts = raw.split("-")
            full = "-".join(parts[:2]) if len(parts) > 2 else raw
            if len(full.replace("-", "")) >= 5:
                found[full] = max(found.get(full, 0), 95)
            head = parts[0]
            if (
                head != full
                and len(head) >= 5
                and any(ch.isdigit() for ch in head)
                and any(ch.isalpha() for ch in head)
            ):
                found.setdefault(head, 85)
    ordered = sorted(found.items(), key=lambda kv: (-kv[1], -len(kv[0])))
    return ordered[:6]


def name_words(text: str | None) -> list[str]:
    words = []
    for word in WORD_RE.findall(normalize(text)):
        if word not in STOP_WORDS and word not in words:
            words.append(word)
    return words[:4]


def size_class(outer_diameter: float | None) -> str | None:
    if not outer_diameter:
        return None
    for limit in (300, 400, 500, 600, 800):
        if outer_diameter < limit:
            return f"＜{limit}"
    return "＜1000"


def _norm_size(value: str | None) -> str:
    text = unicodedata.normalize("NFKC", value or "").strip()
    if not text:
        return ""
    digits = re.sub(r"\D", "", text)
    return f"＜{digits}" if digits else text


def _material_family(text: str | None) -> str:
    match = re.match(r"[A-Z]+", normalize(text))
    return match.group(0) if match else normalize(text)[:3]


def _bigrams(text: str | None) -> set[str]:
    clean = re.sub(r"\s+", "", normalize(text))
    return {clean[i : i + 2] for i in range(len(clean) - 1)}


def dimension_similarity(a: dict, b: dict) -> tuple[float, int]:
    """Weighted closeness (0..1) of OD / ID / length / rim thickness, and how many were compared."""
    weights = {"od": 0.4, "id": 0.2, "length": 0.25, "rim": 0.15}
    score = 0.0
    total = 0.0
    compared = 0
    for key, weight in weights.items():
        x, y = a.get(key), b.get(key)
        if x and y and x > 0 and y > 0:
            relative = abs(x - y) / max(x, y)
            score += weight * max(0.0, 1.0 - relative * 2.5)  # 40% apart -> 0
            total += weight
            compared += 1
    if total == 0:
        return 0.0, 0
    return score / total, compared


def dims_label(od=None, inner=None, length=None, rim=None) -> str | None:
    parts = []
    if od:
        parts.append(f"外径φ{od:g}")
    if inner:
        parts.append(f"内径φ{inner:g}")
    if length:
        parts.append(f"全長{length:g}")
    if rim:
        parts.append(f"リム厚{rim:g}")
    return " / ".join(parts) or None


def part_features(part: dict) -> dict:
    return {
        "od": part.get("outer_diameter_mm"),
        "id": part.get("inner_diameter_mm"),
        "length": part.get("length_mm"),
        "rim": part.get("rim_thickness_mm"),
    }


def _unit(total: int | None, quantity: int | None) -> int | None:
    if not total:
        return None
    if quantity and quantity > 0:
        return round(total / quantity)
    return total


def _quote_candidate(quote: Quote, score: int, match: str) -> dict:
    conditions = "・".join(
        v
        for v in [_norm_size(quote.size), quote.competitor, quote.chuck, quote.difficulty]
        if v
    )
    return {
        "key": f"quote:{quote.id}",
        "type": "見積",
        "title": quote.project_name or quote.quote_no,
        "customer": quote.customer.name if quote.customer else None,
        "date": quote.quote_date.isoformat() if quote.quote_date else None,
        "score": score,
        "match": match,
        "quote_no": quote.quote_no,
        "origin": quote.origin,
        "judgment": quote.judgment,
        "quantity": quote.quantity,
        "charge": quote.charge,
        "amount": quote.total_amount,
        "unit_price": _unit(quote.total_amount, quote.quantity),
        "conditions": conditions or None,
    }


def _sale_candidate(record: SalesRecord, score: int, match: str) -> dict:
    return {
        "key": f"sale:{record.id}",
        "type": "納品実績",
        "title": record.item_name or "",
        "customer": record.customer_name,
        "date": record.sales_month,
        "score": score,
        "match": match,
        "quantity": record.quantity,
        "unit_price": record.unit_price,
        "amount": record.total,
        "process_type": record.process_type,
        "hours": (
            f"段取{record.setup_hours:g}h / 加工{record.work_hours:g}h"
            if record.setup_hours is not None and record.work_hours is not None
            else None
        ),
    }


def _item_candidate(item: Item, score: int, match: str) -> dict:
    material = " ".join(v for v in [item.material, item.tooth_hardening, item.material_form] if v)
    return {
        "key": f"item:{item.id}",
        "type": "品名マスタ",
        "title": item.name,
        "customer": item.customer.name if item.customer else None,
        "date": str(item.last_year) if item.last_year else None,
        "score": score,
        "match": match,
        "dims": dims_label(item.outer_diameter, item.inner_diameter, item.overall_length, item.rim_thickness),
        "material": material or None,
        "unit_price": item.unit_price or None,
        "order_count": item.order_count,
        "total_quantity": item.total_quantity,
        "remarks": item.remarks,
    }


def _drawing_candidate(drawing: AiDrawing, score: int, match: str) -> dict:
    linked = None
    if drawing.quote:
        linked = f"{drawing.quote.quote_no}（{drawing.quote.judgment or drawing.quote.status}・¥{drawing.quote.total_amount:,}）"
    return {
        "key": f"drawing:{drawing.id}",
        "type": "過去図面",
        "title": " ".join(v for v in [drawing.title, drawing.drawing_no] if v) or drawing.file_name,
        "customer": drawing.customer.name if drawing.customer else None,
        "date": drawing.created_at.date().isoformat() if drawing.created_at else None,
        "score": score,
        "match": match,
        "dims": dims_label(drawing.outer_diameter, drawing.inner_diameter, drawing.overall_length, drawing.rim_thickness),
        "material": drawing.material,
        "shape": drawing.shape_summary,
        "part_type": drawing.part_type,
        "file_name": drawing.file_name,
        "linked_quote": linked,
        "price_note": drawing.price_note,
    }


class _Collector:
    def __init__(self) -> None:
        self.by_key: dict[str, dict] = {}

    def add(self, candidate: dict) -> None:
        existing = self.by_key.get(candidate["key"])
        if existing is None:
            self.by_key[candidate["key"]] = candidate
            return
        if candidate["score"] > existing["score"]:
            candidate["match"] = f"{candidate['match']}／{existing['match']}"
            self.by_key[candidate["key"]] = candidate
        elif candidate["match"] not in existing["match"]:
            existing["match"] = f"{existing['match']}／{candidate['match']}"

    def result(self) -> list[dict]:
        # Newest first, then (stable) highest score first.
        ordered = sorted(self.by_key.values(), key=lambda c: c.get("date") or "", reverse=True)
        ordered.sort(key=lambda c: -c["score"])
        counts: dict[str, int] = {}
        kept = []
        for candidate in ordered:
            kind = candidate["type"]
            if counts.get(kind, 0) >= LIMITS.get(kind, 8):
                continue
            counts[kind] = counts.get(kind, 0) + 1
            kept.append(candidate)
        return kept


def _token_matches(db: Session, collector: _Collector, tokens: Iterable[tuple[str, int]], label: str, exclude_drawing_id: int | None) -> None:
    for token, strength in tokens:
        needle = f"%{token}%"
        if strength >= 95:
            match = f"{label}「{token}」一致"
        elif strength >= 85:
            match = f"{label}の先頭「{token}」一致"
        else:
            match = f"{label}「{token}」の実績"
        for quote in (
            db.query(Quote)
            .filter(Quote.project_name.ilike(needle))
            .order_by(Quote.quote_date.desc())
            .limit(8)
        ):
            collector.add(_quote_candidate(quote, strength, match))
        for record in (
            db.query(SalesRecord)
            .filter(SalesRecord.item_name.ilike(needle))
            .order_by(SalesRecord.sales_month.desc().nullslast(), SalesRecord.id.desc())
            .limit(6)
        ):
            collector.add(_sale_candidate(record, strength - 3, match))
        for item in (
            db.query(Item)
            .filter(or_(Item.name.ilike(needle), Item.display_name.ilike(needle)))
            .limit(4)
        ):
            collector.add(_item_candidate(item, strength - 2, match))
        drawing_query = db.query(AiDrawing).filter(
            or_(AiDrawing.drawing_no.ilike(needle), AiDrawing.title.ilike(needle)),
            or_(AiDrawing.kind == "library", AiDrawing.quote_id.isnot(None)),
        )
        if exclude_drawing_id:
            drawing_query = drawing_query.filter(AiDrawing.id != exclude_drawing_id)
        for drawing in drawing_query.limit(4):
            collector.add(_drawing_candidate(drawing, strength, match))


def pricing_stats(db: Session, outer_diameter: float | None) -> dict:
    rows = (
        db.query(Quote.size, Quote.charge, Quote.total_amount, Quote.quantity, Quote.judgment)
        .filter(Quote.origin == "L加工")
        .all()
    )

    def summarize(subset: list) -> dict:
        won = [r for r in subset if r.judgment in ("受注", "特急受注")]
        lost = [r for r in subset if r.judgment == "失注"]

        def median(values: list[float]) -> int | None:
            return round(statistics.median(values)) if values else None

        return {
            "件数": len(subset),
            "受注": len(won),
            "失注": len(lost),
            "受注の時間チャージ中央値": median([r.charge for r in won if r.charge]),
            "失注の時間チャージ中央値": median([r.charge for r in lost if r.charge]),
            "受注の単価中央値": median([_unit(r.total_amount, r.quantity) for r in won if r.total_amount]),
            "失注の単価中央値": median([_unit(r.total_amount, r.quantity) for r in lost if r.total_amount]),
        }

    stats = {"L加工見積全体": summarize(rows)}
    target = size_class(outer_diameter)
    if target:
        stats[f"サイズ{target}の見積"] = summarize([r for r in rows if _norm_size(r.size) == target])
    return stats


def find_candidates(
    db: Session,
    part: dict,
    customer_id: int | None = None,
    exclude_drawing_id: int | None = None,
) -> list[dict]:
    collector = _Collector()
    features = part_features(part)
    part_type = part.get("part_type") or ""
    material_family = _material_family(part.get("material"))
    shape_grams = _bigrams(part.get("shape_summary"))

    # 1. Drawing numbers on the new drawing.
    own_tokens = drawing_tokens(part.get("drawing_no"), part.get("title"))
    _token_matches(db, collector, own_tokens, "図番", exclude_drawing_id)

    # 2. Past drawings by shape and size.
    drawing_query = db.query(AiDrawing).filter(
        or_(AiDrawing.kind == "library", AiDrawing.quote_id.isnot(None))
    )
    if exclude_drawing_id:
        drawing_query = drawing_query.filter(AiDrawing.id != exclude_drawing_id)
    similar_tokens: list[tuple[int, str]] = []  # (similarity score, drawing-number token)
    for drawing in drawing_query.limit(2000):
        dim_score, compared = dimension_similarity(
            features,
            {
                "od": drawing.outer_diameter,
                "id": drawing.inner_diameter,
                "length": drawing.overall_length,
                "rim": drawing.rim_thickness,
            },
        )
        other = _bigrams(drawing.shape_summary)
        text_score = min(1.0, 2 * len(shape_grams & other) / max(1, len(shape_grams | other)))
        type_score = 1.0 if part_type and drawing.part_type == part_type else 0.0
        material_score = 1.0 if material_family and _material_family(drawing.material) == material_family else 0.0
        if compared:
            total = 0.45 * dim_score + 0.25 * text_score + 0.2 * type_score + 0.1 * material_score
        else:
            total = 0.55 * text_score + 0.35 * type_score + 0.1 * material_score
        score = round(total * 90)
        if score < 35:
            continue
        reasons = []
        if compared:
            reasons.append(f"寸法類似{round(dim_score * 100)}%")
        if type_score:
            reasons.append("同じ部品種別")
        if text_score >= 0.3:
            reasons.append("形状の説明が近い")
        collector.add(_drawing_candidate(drawing, score, "・".join(reasons) or "形状類似"))
        if score >= 55:
            similar_tokens.extend((score, t) for t, _ in drawing_tokens(drawing.drawing_no, drawing.title)[:1])

    # 3. Items with dimensions (mostly railway gear blanks).
    if any(features.values()):
        for item in db.query(Item).filter(Item.outer_diameter.isnot(None)).limit(2000):
            dim_score, compared = dimension_similarity(
                features,
                {
                    "od": item.outer_diameter,
                    "id": item.inner_diameter,
                    "length": item.overall_length,
                    "rim": item.rim_thickness,
                },
            )
            if compared < 2:
                continue
            item_type = "歯車・ギヤブランク" if (item.rim_thickness or item.tooth_hardening) else ""
            type_factor = 1.0 if not part_type or not item_type or item_type == part_type else 0.5
            material_bonus = 0.1 if material_family and _material_family(item.material) == material_family else 0.0
            score = round(min(1.0, dim_score * 0.9 + material_bonus) * type_factor * 90)
            if score < 45:
                continue
            collector.add(_item_candidate(item, score, f"寸法類似{round(dim_score * 100)}%"))
            if score >= 60:
                similar_tokens.extend((score, t) for t, _ in drawing_tokens(item.name)[:1])

    # 4. Price history (quotes, deliveries) of the most similar past parts.
    seen = {token for token, _ in own_tokens}
    related: list[tuple[str, int]] = []
    for score, token in sorted(similar_tokens, key=lambda st: -st[0]):
        if token not in seen:
            seen.add(token)
            related.append((token, min(70, score - 15)))
        if len(related) >= 4:
            break
    _token_matches(db, collector, related, "類似品", exclude_drawing_id)

    # 5. Words from the part name (same kind of part, e.g. DUCT / BELLMOUTH).
    for word in name_words(part.get("title")):
        needle = f"%{word}%"
        for quote in (
            db.query(Quote)
            .filter(Quote.project_name.ilike(needle), Quote.origin == "L加工")
            .order_by(Quote.quote_date.desc())
            .limit(5)
        ):
            collector.add(_quote_candidate(quote, 50, f"品名「{word}」"))
        for record in (
            db.query(SalesRecord)
            .filter(SalesRecord.item_name.ilike(needle))
            .order_by(SalesRecord.sales_month.desc().nullslast(), SalesRecord.id.desc())
            .limit(3)
        ):
            collector.add(_sale_candidate(record, 45, f"品名「{word}」"))

    # 6. The selected customer's recent L加工 quotes (price level).
    if customer_id:
        customer = db.get(Customer, customer_id)
        for quote in (
            db.query(Quote)
            .filter(Quote.customer_id == customer_id, Quote.origin == "L加工")
            .order_by(Quote.quote_date.desc())
            .limit(5)
        ):
            collector.add(_quote_candidate(quote, 40, f"同じ顧客（{customer.name if customer else ''}）の最近の見積"))

    return collector.result()

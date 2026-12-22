"""Import the client's Excel workbooks from the web upload screen.

The client keeps using Excel for data entry, but no longer needs to send files
to the developer: the files are uploaded, parsed here and written to PostgreSQL
in one transaction. Web-created orders (``ORD-``) and manual quotes are kept.

Design rules:
- Orders/quotes/sales are synchronised per dataset. Uploading a file replaces
  the rows that come from that file, and leaves unrelated web entries alone.
- Customers and items are upserted; missing ones are created automatically so
  an upload never fails because of a new customer or item name.
- Monthly actuals are recalculated from sales, and monthly forecasts from the
  order start/due dates and monthly amount.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from io import BytesIO
from pathlib import Path
import re
import unicodedata

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy import func
from sqlalchemy.orm import Session

from .models import (
    Customer,
    Delivery,
    DeliveryLine,
    Item,
    MonthlyRecord,
    Order,
    OrderLine,
    Quote,
    QuoteLine,
    SalesRecord,
)
from .order_numbers import split_customer_order_no
from .order_progress import recount_all
from .quote_choices import form_choice


class ImportErrorJP(Exception):
    """An error whose message can be shown to the client as-is."""




def norm(value) -> str:
    if value is None:
        return ""
    return unicodedata.normalize("NFKC", str(value)).strip()


def norm_key(value) -> str:
    return norm(value).replace(" ", "").replace("　", "")


def usable_name(value) -> bool:
    text = norm(value)
    if not text or text in {"0", "-", "—"}:
        return False
    if re.fullmatch(r"\d{1,2}:\d{2}(:\d{2})?", text):
        return False
    if re.fullmatch(r"\d{4}[-/]\d{1,2}[-/]\d{1,2}", text):
        return False
    return True


def as_int(value, default: int = 0) -> int:
    if value is None or value == "":
        return default
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def as_float(value) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def as_date(value) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if value is None or value == "":
        return None
    text = str(value).strip()
    if text.isdigit() and len(text) == 6:
        try:
            return datetime.strptime(text, "%y%m%d").date()
        except ValueError:
            pass
    if text.isdigit() and len(text) == 8:
        try:
            return datetime.strptime(text, "%Y%m%d").date()
        except ValueError:
            pass
    for fmt in ("%Y-%m-%d", "%Y/%m/%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def month_start(value) -> date | None:
    parsed = as_date(value)
    return date(parsed.year, parsed.month, 1) if parsed else None


def parse_year_month(value) -> date | None:
    text = norm(value)
    if len(text) == 4 and text.isdigit():
        try:
            return date(2000 + int(text[:2]), int(text[2:]), 1)
        except ValueError:
            return None
    parsed = as_date(value)
    return date(parsed.year, parsed.month, 1) if parsed else None


def month_range(start: date, end: date) -> list[date]:
    current = date(start.year, start.month, 1)
    last = date(end.year, end.month, 1)
    months: list[date] = []
    while current <= last and len(months) < 120:
        months.append(current)
        year = current.year + (current.month // 12)
        month = current.month % 12 + 1
        current = date(year, month, 1)
    return months




def open_workbook(path: Path):
    try:
        return openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception as exc:  # noqa: BLE001 - shown to the client
        raise ImportErrorJP(
            f"「{path.name}」を開けませんでした。Excel形式（.xlsx / .xlsm）か確認してください。"
        ) from exc


def read_rows(path: Path, sheet: str, header_row: int = 1) -> list[dict]:
    workbook = open_workbook(path)
    try:
        if sheet not in workbook.sheetnames:
            raise ImportErrorJP(
                f"「{path.name}」に「{sheet}」シートがありません。ファイルを確認してください。"
            )
        worksheet = workbook[sheet]
        iterator = worksheet.iter_rows(values_only=True)
        for _ in range(max(0, header_row - 1)):
            next(iterator, None)
        header = [norm(cell) for cell in next(iterator)]
        rows: list[dict] = []
        for row in iterator:
            if all(cell is None or str(cell).strip() == "" for cell in row):
                continue
            rows.append(dict(zip(header, row)))
        return rows
    finally:
        workbook.close()


def find_sales_sheet(path: Path) -> str:
    workbook = open_workbook(path)
    try:
        for worksheet in workbook.worksheets:
            iterator = worksheet.iter_rows(values_only=True)
            header = [norm(cell) for cell in next(iterator, [])]
            if "客先名" in header and "売上月" in header:
                return worksheet.title
        raise ImportErrorJP(
            f"「{path.name}」に売上データのシートが見つかりませんでした。"
            "「客先名」「売上月」の列があるファイルを選んでください。"
        )
    finally:
        workbook.close()


def sheet_exists(path: Path, sheet: str) -> bool:
    workbook = open_workbook(path)
    try:
        return sheet in workbook.sheetnames
    finally:
        workbook.close()




def new_customer_code(db: Session, value: str) -> str:
    base = f"AUTO-{value}"
    code = base
    index = 1
    while db.query(Customer.id).filter(Customer.code == code).first():
        index += 1
        code = f"{base}-{index}"
    return code


def new_item_code(db: Session, customer: Customer, value: str) -> str:
    base = f"{customer.code}-AUTO-{value}"
    code = base
    index = 1
    while db.query(Item.id).filter(Item.code == code).first():
        index += 1
        code = f"{base}-{index}"
    return code


def customer_maps(db: Session) -> dict[str, Customer]:
    mapping: dict[str, Customer] = {}
    for customer in db.query(Customer).all():
        for name in [customer.name, *str(customer.name_variants or "").split("|")]:
            key = norm_key(name)
            if key:
                mapping.setdefault(key, customer)
    return mapping


def item_maps(db: Session) -> dict[tuple[int, str], Item]:
    mapping: dict[tuple[int, str], Item] = {}
    for item in db.query(Item).all():
        for name in [item.name, *str(item.display_name or "").split("|")]:
            key = norm_key(name)
            if key and item.customer_id:
                mapping.setdefault((item.customer_id, key), item)
    return mapping


def resolve_customer(
    db: Session,
    name: str,
    customers: dict[str, Customer],
    stats: dict,
    auto_index: list[int],
) -> Customer:
    key = norm_key(name)
    found = customers.get(key)
    if found:
        return found
    auto_index[0] += 1
    customer = Customer(
        code=new_customer_code(db, f"{auto_index[0]:03d}"),
        name=norm(name),
        is_active=True,
        master_source="auto",
    )
    db.add(customer)
    db.flush()
    customers[key] = customer
    stats["customers_added"] += 1
    if len(stats["warnings"]) < 30:
        stats["warnings"].append(f"新しい顧客「{norm(name)}」を追加しました。")
    return customer


def resolve_item(
    db: Session,
    customer: Customer,
    name: str,
    items: dict[tuple[int, str], Item],
    stats: dict,
    auto_index: list[int],
) -> Item:
    key = (customer.id, norm_key(name))
    found = items.get(key)
    if found:
        return found
    auto_index[0] += 1
    item = Item(
        code=new_item_code(db, customer, f"{auto_index[0]:03d}"),
        name=norm(name),
        unit="個",
        unit_price=0,
        is_active=True,
        customer_id=customer.id,
    )
    db.add(item)
    db.flush()
    items[key] = item
    stats["items_added"] += 1
    if len(stats["warnings"]) < 30:
        stats["warnings"].append(f"新しい品名「{norm(name)}」を追加しました。")
    return item




def import_customers(db: Session, path: Path, stats: dict) -> None:
    rows = read_rows(path, "顧客マスタ")
    existing = {customer.code: customer for customer in db.query(Customer).all()}
    for row in rows:
        code = norm(row.get("顧客ID"))
        name = norm(row.get("正規顧客名"))
        if not code or not name:
            continue
        customer = existing.get(code)
        if customer is None:
            customer = Customer(code=code, name=name)
            db.add(customer)
            existing[code] = customer
            stats["customers_added"] += 1
        else:
            stats["customers_updated"] += 1
        customer.name = name
        customer.contact_name = norm(row.get("担当者表記")) or None
        customer.is_active = norm(row.get("状態")) == "活動中"
        customer.legacy_code = norm(row.get("代表客先コード")) or None
        customer.code_history = norm(row.get("全客先コード履歴")) or None
        customer.name_variants = norm(row.get("表記ゆれ")) or None
        customer.closing_day = norm(row.get("締日")) or None
        customer.first_year = as_int(row.get("初出年度")) or None
        customer.last_year = as_int(row.get("最終年度")) or None
        customer.total_quantity = as_int(row.get("累計数量")) or None
        customer.total_amount = as_int(row.get("累計金額")) or None
        customer.master_source = norm(row.get("マスタ由来")) or "master"
    db.flush()


def import_items(db: Session, path: Path, stats: dict) -> None:
    rows = read_rows(path, "品名マスタ")
    customers = {customer.code: customer for customer in db.query(Customer).all()}
    existing = {
        (item.customer_id, norm_key(item.name)): item for item in db.query(Item).all()
    }
    sequence: defaultdict[int, int] = defaultdict(int)
    for row in rows:
        customer_code = norm(row.get("顧客ID"))
        customer = customers.get(customer_code)
        base_name = norm(row.get("基準品名"))
        if not customer or not base_name:
            continue
        key = (customer.id, norm_key(base_name))
        item = existing.get(key)
        if item is None:
            sequence[customer.id] += 1
            code = f"{customer.code}-{sequence[customer.id]:03d}"
            suffix = 1
            while db.query(Item.id).filter(Item.code == code).first():
                suffix += 1
                code = f"{customer.code}-{sequence[customer.id]:03d}-{suffix}"
            item = Item(code=code, name=base_name, customer_id=customer.id, unit="個")
            db.add(item)
            existing[key] = item
            stats["items_added"] += 1
        else:
            stats["items_updated"] += 1
        item.name = base_name
        item.display_name = norm(row.get("品名表記")) or None
        item.category = norm(row.get("加工測定")) or None
        item.process_type = norm(row.get("加工測定")) or None
        item.unit_price = as_int(row.get("最新単価"))
        item.order_count = as_int(row.get("納品行回数")) or None
        item.total_quantity = as_int(row.get("累計数量")) or None
        item.total_amount = as_int(row.get("累計金額")) or None
        item.first_year = as_int(row.get("初出年度")) or None
        item.last_year = as_int(row.get("最終年度")) or None
        item.is_active = True
    db.flush()




def import_orders(db: Session, path: Path, stats: dict) -> None:
    rows = read_rows(path, "受注台帳")
    backlog_rows = read_rows(path, "受注残") if sheet_exists(path, "受注残") else []
    backlog_by_no = {
        norm(row.get("管理番号")): row for row in backlog_rows if norm(row.get("管理番号"))
    }
    backlog_by_key = {
        (norm(row.get("客先")), norm(row.get("品名"))): row
        for row in backlog_rows
        if not norm(row.get("管理番号"))
    }

    customers = customer_maps(db)
    items = item_maps(db)
    customer_auto = [0]
    item_auto = [0]
    existing_orders = {order.order_no: order for order in db.query(Order).all()}
    seen: set[str] = set()
    temp_index = 0
    skipped = 0

    for row in rows:
        if norm(row.get("管理番号")) == "集計":
            continue
        customer_name = norm(row.get("客先"))
        item_name = norm(row.get("品名"))
        if not usable_name(customer_name) or not usable_name(item_name):
            skipped += 1
            continue
        customer = resolve_customer(db, customer_name, customers, stats, customer_auto)
        item = resolve_item(db, customer, item_name, items, stats, item_auto)

        order_no = norm(row.get("管理番号"))
        numbering_status = "confirmed"
        if not order_no:
            match = (
                db.query(Order)
                .filter(Order.customer_id == customer.id, Order.project_name == item_name)
                .order_by(Order.id.desc())
                .first()
            )
            if match:
                order_no = match.order_no
                numbering_status = match.numbering_status
            else:
                temp_index += 1
                order_no = f"TMP-{order_date:%Y%m%d}-{temp_index:02d}"
                numbering_status = "proposed"
                stats["warnings"].append(
                    f"管理番号のない受注「{customer_name} / {item_name}」を仮番号 {order_no} で登録しました。"
                )

        backlog = backlog_by_no.get(order_no) or backlog_by_key.get((customer_name, item_name))
        imported_delivered = as_int(backlog.get("納品数")) if backlog else None
        remaining = as_int(backlog.get("残数量")) if backlog else None
        quantity = as_int(row.get("案件数"))
        unit_price = as_int(row.get("単価"))
        total = as_int(row.get("総売上"))
        if remaining is None:
            remaining = max(0, quantity - (imported_delivered or 0))
        status = "completed" if remaining == 0 else ("in_progress" if (imported_delivered or 0) > 0 else "open")
        order_date = month_start(row.get("受注年月")) or date.today()
        due_date = month_start(row.get("検収予定年月"))
        start_month = month_start(row.get("開始年月"))
        monthly_quantity = as_int(row.get("月産")) or None
        monthly_amount = as_int(row.get("月商")) or None
        if not monthly_amount and monthly_quantity and unit_price:
            monthly_amount = monthly_quantity * unit_price
        month_count = as_int(row.get("月数")) or None
        fiscal_year = (
            (due_date.year if due_date.month >= 5 else due_date.year - 1)
            if due_date
            else (as_int(row.get("年度")) or None)
        )

        order = existing_orders.get(order_no)
        if order is None:
            order = Order(
                order_no=order_no,
                customer_id=customer.id,
                project_name=item_name,
                order_date=order_date,
                due_date=due_date,
                status=status,
                total_amount=total,
                numbering_status=numbering_status,
                notes=(
                    f"年度 {fiscal_year or ''} / 月数 {norm(row.get('月数'))} / "
                    f"月産 {norm(row.get('月産'))} / 開始 {start_month.strftime('%Y-%m') if start_month else ''}"
                ),
                start_month=start_month,
                monthly_quantity=monthly_quantity,
                monthly_amount=monthly_amount,
                month_count=month_count,
                fiscal_year=fiscal_year,
                lines=[],
            )
            db.add(order)
            existing_orders[order_no] = order
            stats["orders_created"] += 1
        else:
            stats["orders_updated"] += 1
            order.customer_id = customer.id
            order.project_name = item_name
            order.order_date = order_date
            order.due_date = due_date
            order.status = status
            order.total_amount = total
            order.numbering_status = numbering_status
            order.start_month = start_month
            order.monthly_quantity = monthly_quantity
            order.monthly_amount = monthly_amount
            order.month_count = month_count
            order.fiscal_year = fiscal_year
            order.notes = (
                f"年度 {norm(row.get('年度'))} / 月数 {norm(row.get('月数'))} / "
                f"月産 {norm(row.get('月産'))} / 開始 {start_month.strftime('%Y-%m') if start_month else ''}"
            )

        delivered = imported_delivered
        if delivered is None:
            delivered = order.lines[0].delivered_quantity if order.lines else 0
        if order.lines:
            first = order.lines[0]
            first.item_id = item.id
            first.description = item_name
            first.quantity = quantity
            first.unit_price = unit_price
            first.delivered_quantity = delivered
            for extra in order.lines[1:]:
                db.delete(extra)
        else:
            order.lines.append(
                OrderLine(
                    item_id=item.id,
                    description=item_name,
                    quantity=quantity,
                    unit_price=unit_price,
                    delivered_quantity=delivered,
                )
            )
        seen.add(order_no)

    if skipped:
        stats["warnings"].append(
            f"受注台帳のうち、客先名・品名が空の{skipped}件は取り込みませんでした。"
        )

    for order_no, order in list(existing_orders.items()):
        if order_no in seen or order_no.startswith("ORD-"):
            continue
        has_delivery = (
            db.query(Delivery.id).filter(Delivery.order_id == order.id).first() is not None
            or any(line.delivered_quantity > 0 for line in order.lines)
        )
        if has_delivery:
            stats["orders_kept"] += 1
            stats["warnings"].append(
                f"受注 {order_no} は納品記録があるため、Excelから消えていても残しました。"
            )
            continue
        db.delete(order)
        stats["orders_deleted"] += 1
    db.flush()




def quote_date_key(value) -> str:
    if value is None:
        return ""
    if hasattr(value, "strftime"):
        return value.strftime("%Y%m%d")
    text = str(value).strip()
    if text.isdigit():
        if len(text) == 6:
            return "20" + text
        if len(text) == 8:
            return text
    return text


def read_quote_form_sources(path: Path) -> dict[tuple[str, str, str], dict[str, str]]:
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        worksheet = workbook["入力フォーム"]
        values = list(worksheet.iter_rows(min_row=1, max_col=3, values_only=True))
        result: dict[tuple[str, str, str], dict[str, str]] = {}
        for index, row in enumerate(values):
            if norm(row[0]) != "日付" or index + 4 >= len(values):
                continue
            quote_date = quote_date_key(row[2])
            project = norm(values[index + 1][2])
            customer = norm(values[index + 2][2])
            prime = norm(values[index + 3][2])
            source = norm(values[index + 4][2])
            if not quote_date or not customer or not project:
                continue
            result[(quote_date, customer, project)] = {
                "prime_contractor": prime,
                "order_source": source,
            }
        return result
    finally:
        workbook.close()


def quote_status(judgment: str) -> str:
    if judgment in {"受注", "特急受注"}:
        return "accepted"
    if judgment in {"失注", "断り見積", "見積辞退"}:
        return "rejected"
    if judgment == "保留":
        return "on_hold"
    return "draft"


def clear_legacy_quotes(db: Session, origin: str) -> None:
    old_ids = [
        quote.id
        for quote in db.query(Quote)
        .filter(Quote.source == "legacy", Quote.origin == origin)
        .all()
    ]
    if not old_ids:
        return
    db.query(QuoteLine).filter(QuoteLine.quote_id.in_(old_ids)).delete(synchronize_session=False)
    db.query(Quote).filter(Quote.id.in_(old_ids)).delete(synchronize_session=False)
    db.flush()


def import_l_quotes(db: Session, path: Path, stats: dict) -> None:
    rows = read_rows(path, "売れ筋管理表", header_row=2)
    sources = read_quote_form_sources(path)
    parse_quotes(
        db,
        rows,
        origin="L加工",
        amount_key="単価",
        quantity_key="数量",
        stats=stats,
        sources=sources,
    )


def import_3d_quotes(db: Session, path: Path, stats: dict) -> None:
    rows = read_rows(path, "テーブル化", header_row=2)
    sources = read_quote_form_sources(path)
    parse_quotes(
        db,
        rows,
        origin="3D",
        amount_key="見積金額",
        quantity_key=None,
        stats=stats,
        sources=sources,
    )


def parse_quotes(
    db: Session,
    rows: list[dict],
    origin: str,
    amount_key: str,
    quantity_key: str | None,
    stats: dict,
    sources: dict[tuple[str, str, str], dict[str, str]] | None = None,
) -> None:
    customers = customer_maps(db)
    customer_auto = [0]
    parsed: list[dict] = []
    skipped = 0
    draft_count = 0
    for row in rows:
        customer_name = norm(row.get("顧客"))
        project_name = norm(row.get("案件"))
        quote_date = as_date(row.get("日付"))
        judgment = norm(row.get("判定"))
        if judgment == "判定":
            continue
        if not usable_name(customer_name) or not usable_name(project_name) or not quote_date:
            skipped += 1
            continue
        if not judgment:
            judgment = "下書き"
            draft_count += 1
        source = (sources or {}).get(
            (quote_date_key(row.get("日付")), customer_name, project_name), {}
        )
        parsed.append(
            {
                "customer_name": customer_name,
                "project_name": project_name,
                "quote_date": quote_date,
                "quantity": as_int(row.get(quantity_key)) if quantity_key else 1,
                "charge": as_int(row.get("時間チャージ")),
                "amount": as_int(row.get(amount_key)),
                "judgment": judgment,
                "size": form_choice("size", norm(row.get("サイズ")) or None),
                "competitor": norm(row.get("競合")) or None,
                "chuck": norm(row.get("チャック")) or None,
                "business_model": form_choice("business_model", norm(row.get("ビジモデ")) or None),
                "difficulty": norm(row.get("難易度")) or None,
                "due_term": norm(row.get("納期")) or None,
                "busy": norm(row.get("繁忙")) or None,
                "track_record": norm(row.get("実績")) or None,
                "machine": form_choice("machine", norm(row.get("使用機器")) or None),
                "software": norm(row.get("使用ソフト")) or None,
                "travel": norm(row.get("旅費交通費")) or None,
                "contact_person": source.get("prime_contractor") or None,
                "order_source": source.get("order_source") or None,
            }
        )
    if skipped:
        stats["warnings"].append(
            f"{origin}の見積のうち、顧客名・案件名・日付が空の{skipped}件は取り込みませんでした。"
        )
    if draft_count:
        stats["warnings"].append(
            f"{origin}の見積のうち、判定が空の{draft_count}件は「下書き」として取り込みました。"
        )

    clear_legacy_quotes(db, origin)
    parsed.sort(key=lambda item: (item["quote_date"], item["customer_name"], item["project_name"]))
    sequence: defaultdict[str, int] = defaultdict(int)
    code = "L" if origin == "L加工" else "D"
    for row in parsed:
        customer = resolve_customer(
            db, row["customer_name"], customers, stats, customer_auto
        )
        month = row["quote_date"].strftime("%Y%m")
        sequence[month] += 1
        quantity = row["quantity"] or 1
        # The sheet's 見積金額 is for one piece (client, 2026-12-19); like every other quote,
        # the line and the quote hold 単価 × 数量 (client approved 2026-12-22).
        amount = row["amount"] * quantity
        quote = Quote(
            quote_no=f"Q-{month}-{code}{sequence[month]:03d}",
            customer_id=customer.id,
            project_name=row["project_name"],
            quote_date=row["quote_date"],
            status=quote_status(row["judgment"]),
            notes=origin,
            total_amount=amount,
            source="legacy",
            origin=origin,
            judgment=row["judgment"],
            quantity=quantity,
            charge=row["charge"] or None,
            size=row["size"],
            competitor=row["competitor"],
            chuck=row["chuck"],
            business_model=row["business_model"],
            difficulty=row["difficulty"],
            due_term=row["due_term"],
            busy=row["busy"],
            track_record=row["track_record"],
            machine=row["machine"],
            software=row["software"],
            travel=row["travel"],
            contact_person=row["contact_person"],
            order_source=row["order_source"],
            lines=[
                QuoteLine(
                    item_id=None,
                    description=row["project_name"],
                    quantity=quantity,
                    unit_price=row["charge"],
                    amount=amount,
                )
            ],
        )
        db.add(quote)
        if origin == "L加工":
            stats["quotes_l"] += 1
        else:
            stats["quotes_3d"] += 1
    db.flush()




def fiscal_year_of(month_text: str) -> str:
    """5月始まりの年度。5月〜翌年4月を同じ年度として扱う（4月決算）。"""
    year = int(month_text[:4])
    month = int(month_text[5:7])
    return str(year if month >= 5 else year - 1)


def import_sales(db: Session, path: Path, stats: dict) -> None:
    sheet = find_sales_sheet(path)
    rows = read_rows(path, sheet)
    customers = customer_maps(db)
    records: list[SalesRecord] = []
    fiscal_years: set[str] = set()
    for row in rows:
        sales_month = parse_year_month(row.get("売上月"))
        month_text = sales_month.strftime("%Y-%m") if sales_month else None
        if month_text:
            fiscal_years.add(fiscal_year_of(month_text))
        customer_name = norm(row.get("客先名"))
        customer = customers.get(norm_key(customer_name)) if customer_name else None
        total = as_int(row.get("合計"))
        raw_notes = norm(row.get("備考")) or None
        order_no, memo = split_customer_order_no(raw_notes)
        item_name = norm(row.get("品名・図番 等")) or None
        raw_process = norm(
            row.get("加工／測定")
            or row.get("加工／計測")
            or row.get("加工/測定")
            or row.get("加工/計測")
        )
        if item_name and any(word in item_name for word in ("測定", "計測", "スキャン")):
            process_type = "計測"
        elif raw_process in ("測定", "計測"):
            process_type = "計測"
        elif raw_process in ("加工", ""):
            process_type = "加工"
        else:
            process_type = "その他"
        records.append(
            SalesRecord(
                source_name=path.name,
                check_flag=norm(row.get("Check")) or None,
                customer_code=customer.code if customer else None,
                customer_name=customer_name or None,
                sales_month=month_text,
                completion_date=as_date(row.get("完成日")),
                item_name=item_name,
                quantity=as_int(row.get("数量")),
                unit_price=as_int(row.get("単価")),
                total=total,
                applied=norm(row.get("適用")) or None,
                customer_order_no=order_no,
                notes=memo,
                process_type=process_type,
                setup_hours=as_float(row.get("段取り(h)")),
                work_hours=as_float(row.get("加工(h)")),
                actual=as_float(row.get("実績")),
                balance=as_float(row.get("収支")),
                claw_3_4=norm(row.get("3爪/4爪")) or None,
                claw_3_5=norm(row.get("3爪/5爪")) or None,
                closing_day=norm(row.get("締日")) or None,
            )
        )
    if not records:
        raise ImportErrorJP(f"「{path.name}」に売上データがありませんでした。")

    existing: list[SalesRecord] = []
    for fiscal_year in fiscal_years:
        start = f"{fiscal_year}-05"
        end = f"{int(fiscal_year) + 1}-04"
        existing.extend(
            db.query(SalesRecord)
            .filter(SalesRecord.sales_month >= start, SalesRecord.sales_month <= end)
            .all()
        )
    existing.extend(
        db.query(SalesRecord)
        .filter(SalesRecord.sales_month.is_(None), SalesRecord.source_name == path.name)
        .all()
    )

    def sales_key(record: SalesRecord) -> tuple:
        return (
            record.sales_month,
            norm(record.customer_name),
            norm(record.item_name),
            record.completion_date,
            record.quantity,
        )

    existing_by_key = {sales_key(record): record for record in existing}
    fields = [
        "source_name",
        "check_flag",
        "customer_code",
        "customer_name",
        "sales_month",
        "completion_date",
        "item_name",
        "quantity",
        "unit_price",
        "total",
        "applied",
        "customer_order_no",
        "notes",
        "process_type",
        "setup_hours",
        "work_hours",
        "actual",
        "balance",
        "claw_3_4",
        "claw_3_5",
        "closing_day",
    ]
    added = 0
    updated = 0
    for record in records:
        match = existing_by_key.get(sales_key(record))
        if match is None:
            db.add(record)
            existing_by_key[sales_key(record)] = record
            added += 1
        else:
            for field in fields:
                setattr(match, field, getattr(record, field))
            updated += 1
    db.flush()
    stats["sales_rows"] += added + updated
    stats["sales_added"] = added
    stats["sales_updated"] = updated
    stats["sales_years"] = sorted(fiscal_years)




def recompute_monthly(db: Session, stats: dict) -> None:
    db.query(MonthlyRecord).filter(MonthlyRecord.kind == "actual").delete()
    actuals = (
        db.query(SalesRecord.sales_month, func.sum(SalesRecord.total))
        .filter(SalesRecord.sales_month.isnot(None))
        .group_by(SalesRecord.sales_month)
        .all()
    )
    for month, total in actuals:
        db.add(MonthlyRecord(year_month=month, kind="actual", sales=int(total or 0)))
    stats["monthly_actual_months"] = len(actuals)

    db.query(MonthlyRecord).filter(MonthlyRecord.kind == "forecast").delete()
    forecast: defaultdict[str, int] = defaultdict(int)
    for order in db.query(Order).all():
        start = order.start_month or order.order_date
        end = order.due_date
        if not start or not end or end < start:
            continue
        monthly = order.monthly_amount or 0
        if monthly <= 0:
            count = order.month_count or len(month_range(start, end))
            monthly = int(round((order.total_amount or 0) / count)) if count else 0
        if monthly <= 0:
            continue
        months = month_range(start, end)
        for index, month in enumerate(months):
            amount = monthly
            if index == len(months) - 1 and order.total_amount:
                amount = max(0, order.total_amount - monthly * (len(months) - 1))
            if amount:
                forecast[month.strftime("%Y-%m")] += amount
    for month, total in forecast.items():
        db.add(MonthlyRecord(year_month=month, kind="forecast", sales=total))
    stats["monthly_forecast_months"] = len(forecast)
    db.flush()




def empty_stats() -> dict:
    return {
        "customers_added": 0,
        "customers_updated": 0,
        "items_added": 0,
        "items_updated": 0,
        "orders_created": 0,
        "orders_updated": 0,
        "orders_deleted": 0,
        "orders_kept": 0,
        "quotes_l": 0,
        "quotes_3d": 0,
        "sales_rows": 0,
        "sales_added": 0,
        "sales_updated": 0,
        "sales_years": [],
        "monthly_actual_months": 0,
        "monthly_forecast_months": 0,
        "warnings": [],
    }


def run_import(
    db: Session,
    customer_file: Path | None = None,
    item_file: Path | None = None,
    order_file: Path | None = None,
    quote_l_file: Path | None = None,
    quote_3d_file: Path | None = None,
    sales_file: Path | None = None,
) -> dict:
    stats = empty_stats()
    if not any([customer_file, item_file, order_file, quote_l_file, quote_3d_file, sales_file]):
        raise ImportErrorJP("取り込むファイルを1つ以上選んでください。")

    try:
        if customer_file:
            import_customers(db, customer_file, stats)
        if item_file:
            import_items(db, item_file, stats)
        if order_file:
            import_orders(db, order_file, stats)
        if quote_l_file:
            import_l_quotes(db, quote_l_file, stats)
        if quote_3d_file:
            import_3d_quotes(db, quote_3d_file, stats)
        if sales_file:
            import_sales(db, sales_file, stats)
        if order_file or sales_file:
            # Orders' 納品済 follow the 納品台帳, oldest order first (order_progress.py).
            recount_all(db)
            recompute_monthly(db, stats)
        db.commit()
    except Exception:
        db.rollback()
        raise
    stats["warnings"] = stats["warnings"][:30]
    return stats




def _add_sheet(workbook, title: str, headers: list[str], rows: list[list]) -> None:
    worksheet = workbook.create_sheet(title=title)
    worksheet.append(headers)
    for row in rows:
        worksheet.append(row)
    header_fill = PatternFill("solid", fgColor="F1ECE3")
    for cell in worksheet[1]:
        cell.font = Font(bold=True)
        cell.fill = header_fill
        cell.alignment = Alignment(vertical="center")
    worksheet.freeze_panes = "A2"
    for index, header in enumerate(headers, start=1):
        width = max(10, min(40, len(header) * 2 + 4))
        worksheet.column_dimensions[get_column_letter(index)].width = width


def build_backup(db: Session) -> BytesIO:
    workbook = openpyxl.Workbook()
    workbook.remove(workbook.active)

    customers = db.query(Customer).order_by(Customer.code).all()
    _add_sheet(
        workbook,
        "顧客",
        ["ID", "顧客コード", "顧客名", "担当者", "メール", "電話", "住所", "有効", "表記ゆれ", "締日"],
        [
            [
                row.id,
                row.code,
                row.name,
                row.contact_name or "",
                row.email or "",
                row.phone or "",
                row.address or "",
                "はい" if row.is_active else "いいえ",
                row.name_variants or "",
                row.closing_day or "",
            ]
            for row in customers
        ],
    )

    items = db.query(Item).order_by(Item.code).all()
    _add_sheet(
        workbook,
        "品名",
        ["ID", "品名コード", "顧客", "品名", "表示名", "単位", "単価", "加工/測定"],
        [
            [
                row.id,
                row.code,
                row.customer_name,
                row.name,
                row.display_name or "",
                row.unit,
                row.unit_price,
                row.process_type or "",
            ]
            for row in items
        ],
    )

    orders = db.query(Order).order_by(Order.order_no).all()
    _add_sheet(
        workbook,
        "受注",
        [
            "ID",
            "管理番号",
            "顧客",
            "案件名",
            "受注日",
            "開始年月",
            "納期",
            "状態",
            "数量",
            "金額",
            "残数量",
            "採番",
            "メモ",
        ],
        [
            [
                row.id,
                row.order_no,
                row.customer_name,
                row.project_name or "",
                str(row.order_date),
                str(row.start_month or ""),
                str(row.due_date or ""),
                row.status,
                sum(line.quantity for line in row.lines),
                row.total_amount,
                row.remaining_quantity,
                row.numbering_status,
                row.notes or "",
            ]
            for row in orders
        ],
    )

    order_lines = []
    for order in orders:
        for line in order.lines:
            order_lines.append(
                [
                    order.order_no,
                    line.item_name,
                    line.description or "",
                    line.quantity,
                    line.unit_price,
                    line.delivered_quantity,
                    line.remaining_quantity,
                ]
            )
    _add_sheet(
        workbook,
        "受注明細",
        ["管理番号", "品名", "内容", "数量", "単価", "納品済", "残"],
        order_lines,
    )

    deliveries = db.query(Delivery).order_by(Delivery.delivery_no).all()
    _add_sheet(
        workbook,
        "納品",
        ["ID", "納品番号", "受注番号", "顧客", "納品日", "数量", "メモ"],
        [
            [
                row.id,
                row.delivery_no,
                row.order_no,
                row.customer_name,
                str(row.delivery_date),
                row.total_quantity,
                row.notes or "",
            ]
            for row in deliveries
        ],
    )

    quotes = db.query(Quote).order_by(Quote.quote_no).all()
    _add_sheet(
        workbook,
        "見積",
        [
            "ID",
            "見積番号",
            "顧客",
            "案件名",
            "見積日",
            "元",
            "判定",
            "状態",
            "数量",
            "時間チャージ",
            "金額",
            "サイズ",
            "競合",
            "チャック",
            "ビジモデ",
            "難易度",
            "納期",
            "繁忙",
            "実績",
            "使用機器",
            "使用ソフト",
            "旅費交通費",
            "メモ",
        ],
        [
            [
                row.id,
                row.quote_no,
                row.customer_name,
                row.project_name or "",
                str(row.quote_date),
                row.origin or "",
                row.judgment or "",
                row.status,
                row.quantity or "",
                row.charge or "",
                row.total_amount,
                row.size or "",
                row.competitor or "",
                row.chuck or "",
                row.business_model or "",
                row.difficulty or "",
                row.due_term or "",
                row.busy or "",
                row.track_record or "",
                row.machine or "",
                row.software or "",
                row.travel or "",
                row.notes or "",
            ]
            for row in quotes
        ],
    )

    quote_lines = []
    for quote in quotes:
        for line in quote.lines:
            quote_lines.append(
                [
                    quote.quote_no,
                    line.item_name,
                    line.description or "",
                    line.quantity,
                    line.unit_price,
                    line.amount if line.amount is not None else line.line_total,
                ]
            )
    _add_sheet(
        workbook,
        "見積明細",
        ["見積番号", "品名", "内容", "数量", "時間チャージ/単価", "金額"],
        quote_lines,
    )

    monthly = db.query(MonthlyRecord).order_by(MonthlyRecord.year_month, MonthlyRecord.kind).all()
    _add_sheet(
        workbook,
        "月別",
        ["年月", "区分", "売上"],
        [[row.year_month, "実績" if row.kind == "actual" else "予測", row.sales] for row in monthly],
    )

    sales = db.query(SalesRecord).order_by(SalesRecord.id).all()
    _add_sheet(
        workbook,
        "売上データ",
        [
            "ID",
            "取込元",
            "Check",
            "客先コード",
            "客先名",
            "売上月",
            "完成日",
            "品名・図番",
            "数量",
            "単価",
            "合計",
            "適用",
            "備考",
            "加工/測定",
            "段取り(h)",
            "加工(h)",
            "実績",
            "収支",
            "3爪/4爪",
            "3爪/5爪",
            "締日",
        ],
        [
            [
                row.id,
                row.source_name or "",
                row.check_flag or "",
                row.customer_code or "",
                row.customer_name or "",
                row.sales_month or "",
                str(row.completion_date or ""),
                row.item_name or "",
                row.quantity,
                row.unit_price,
                row.total,
                row.applied or "",
                row.notes or "",
                row.process_type or "",
                row.setup_hours if row.setup_hours is not None else "",
                row.work_hours if row.work_hours is not None else "",
                row.actual if row.actual is not None else "",
                row.balance if row.balance is not None else "",
                row.claw_3_4 or "",
                row.claw_3_5 or "",
                row.closing_day or "",
            ]
            for row in sales
        ],
    )

    stream = BytesIO()
    workbook.save(stream)
    stream.seek(0)
    return stream

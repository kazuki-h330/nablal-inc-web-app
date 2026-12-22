"""Import the client's real Excel data into the web database.

Usage (from webapp/backend):
    .venv\\Scripts\\python.exe scripts\\import_legacy.py --reset

This reads the original Excel files read-only. It never writes to them.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
import unicodedata
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path

import openpyxl

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.models import (  # noqa: E402
    Customer,
    Item,
    MonthlyRecord,
    Order,
    OrderLine,
    Quote,
    QuoteLine,
    SalesRecord,
)

ROOT = Path(r"D:\excel-project")
CUSTOMER_MASTER = ROOT / "dev" / "01_master" / "顧客マスタ.xlsx"
ITEM_MASTER = ROOT / "dev" / "01_master" / "品名マスタ.xlsx"
ORDER_LEDGER = (
    ROOT
    / "データベース等（共有用）"
    / "データベース等（共有用）"
    / "★データベース_受注台帳"
    / "受注台帳.xlsm"
)
INTEGRATED = ROOT / "dev" / "納品一式" / "03_統合台帳改修版" / "データベース結合260901_DEV.xlsx"
PROPOSAL_CSV = ROOT / "dev" / "02_id" / "管理番号採番提案.csv"
QUOTE_L_FILE = (
    ROOT
    / "dev"
    / "08_demo"
    / "キットビルド"
    / "Phase1_納品一式"
    / "01_ローカル検証キット"
    / "Ｌ加工見積根拠231130.xlsm"
)
QUOTE_3D_FILE = (
    ROOT
    / "dev"
    / "08_demo"
    / "キットビルド"
    / "Phase1_納品一式"
    / "01_ローカル検証キット"
    / "３D見積根拠250321.xlsm"
)


def norm(value) -> str:
    if value is None:
        return ""
    return unicodedata.normalize("NFKC", str(value)).strip()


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


def as_month(value) -> str:
    parsed = as_date(value)
    return parsed.strftime("%Y-%m") if parsed else norm(value)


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
    return None


def parse_yymm(value) -> str | None:
    parsed = parse_year_month(value)
    return parsed.strftime("%Y-%m") if parsed else None


def quote_date(value, year_month) -> date | None:
    parsed = as_date(value)
    if parsed:
        return parsed
    text = norm(year_month)
    if len(text) == 6 and text.isdigit():
        try:
            return datetime.strptime(text + "01", "%Y%m%d").date()
        except ValueError:
            return None
    return None


def read_rows(path: Path, sheet: str) -> list[dict]:
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[sheet]
    iterator = ws.iter_rows(values_only=True)
    header = [norm(cell) for cell in next(iterator)]
    rows: list[dict] = []
    for row in iterator:
        if all(cell is None or str(cell).strip() == "" for cell in row):
            continue
        rows.append(dict(zip(header, row)))
    wb.close()
    return rows


def read_table(path: Path, sheet: str, header_row: int = 1) -> list[dict]:
    """Read a sheet whose header is not on the first row (the quote workbooks)."""
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[sheet]
    iterator = ws.iter_rows(values_only=True)
    for _ in range(max(0, header_row - 1)):
        next(iterator, None)
    header = [norm(cell) for cell in next(iterator)]
    rows: list[dict] = []
    for row in iterator:
        if all(cell is None or str(cell).strip() == "" for cell in row):
            continue
        rows.append(dict(zip(header, row)))
    wb.close()
    return rows


def quote_detail_lookup() -> dict[tuple[str, str, str, int], tuple[str, dict]]:
    """Match each 見積統合 row to its L加工 / 3D 見積根拠 row.

    The integrated sheet only keeps 日付・顧客・案件・数量・時間チャージ・見積金額・判定・元.
    The original quote workbooks keep the full basis (size, competitor, chuck, ...).
    """
    lookup: dict[tuple[str, str, str, int], tuple[str, dict]] = {}

    if QUOTE_L_FILE.exists():
        for row in read_table(QUOTE_L_FILE, "売れ筋管理表", header_row=2):
            customer = norm(row.get("顧客"))
            project = norm(row.get("案件"))
            parsed = as_date(row.get("日付"))
            amount = as_int(row.get("単価"))
            if not customer or not project or not parsed:
                continue
            key = (parsed.isoformat(), customer, project, amount)
            lookup.setdefault(key, ("L加工", row))

    if QUOTE_3D_FILE.exists():
        for row in read_table(QUOTE_3D_FILE, "テーブル化", header_row=2):
            customer = norm(row.get("顧客"))
            project = norm(row.get("案件"))
            parsed = as_date(row.get("日付"))
            amount = as_int(row.get("見積金額"))
            if not customer or not project or not parsed:
                continue
            key = (parsed.isoformat(), customer, project, amount)
            lookup.setdefault(key, ("3D", row))

    return lookup


def read_numbering_proposals() -> list[dict]:
    if not PROPOSAL_CSV.exists():
        return []
    with PROPOSAL_CSV.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    return [
        row
        for row in rows
        if norm(row.get("区分")) == "新規採番" and norm(row.get("採番提案"))
    ]


def find_proposal(proposals: list[dict], customer_name: str, item_name: str) -> dict | None:
    for row in proposals:
        if norm(row.get("客先")) == customer_name and norm(row.get("品名")) == item_name:
            return row
    for row in proposals:
        if norm(row.get("客先")) == customer_name and item_name.startswith(norm(row.get("品名"))):
            return row
    return None


def reset_tables(db) -> None:
    db.query(QuoteLine).delete()
    db.query(Quote).delete()
    db.query(OrderLine).delete()
    db.query(Order).delete()
    db.query(Item).delete()
    db.query(Customer).delete()
    db.query(MonthlyRecord).delete()
    db.query(SalesRecord).delete()
    db.commit()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset", action="store_true", help="Delete existing business data first")
    args = parser.parse_args()

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    report: dict = {"missing_customers": [], "missing_items": [], "missing_backlog": []}
    try:
        if args.reset:
            reset_tables(db)

        customer_rows = read_rows(CUSTOMER_MASTER, "顧客マスタ")
        customer_by_code: dict[str, Customer] = {}
        customer_name_map: dict[str, str] = {}
        for row in customer_rows:
            code = norm(row.get("顧客ID"))
            if not code:
                continue
            customer = Customer(
                code=code,
                name=norm(row.get("正規顧客名")),
                contact_name=norm(row.get("担当者表記")) or None,
                is_active=norm(row.get("状態")) == "活動中",
                legacy_code=norm(row.get("代表客先コード")) or None,
                code_history=norm(row.get("全客先コード履歴")) or None,
                name_variants=norm(row.get("表記ゆれ")) or None,
                closing_day=norm(row.get("締日")) or None,
                first_year=as_int(row.get("初出年度")) or None,
                last_year=as_int(row.get("最終年度")) or None,
                total_quantity=as_int(row.get("累計数量")) or None,
                total_amount=as_int(row.get("累計金額")) or None,
                master_source=norm(row.get("マスタ由来")) or None,
            )
            db.add(customer)
            customer_by_code[code] = customer
            for name in [row.get("正規顧客名"), *str(row.get("表記ゆれ") or "").split("|")]:
                key = norm(name)
                if key and key not in customer_name_map:
                    customer_name_map[key] = code
        db.flush()

        item_rows = read_rows(ITEM_MASTER, "品名マスタ")
        item_by_variant: dict[tuple[str, str], Item] = {}
        item_seq: defaultdict[str, int] = defaultdict(int)
        items_created = 0
        for row in item_rows:
            customer_code = norm(row.get("顧客ID"))
            customer = customer_by_code.get(customer_code)
            if not customer:
                report["missing_customers"].append(customer_code)
                continue
            base_name = norm(row.get("基準品名"))
            if not base_name:
                continue
            item_seq[customer_code] += 1
            item = Item(
                code=f"{customer_code}-{item_seq[customer_code]:03d}",
                name=base_name,
                customer_id=customer.id,
                display_name=norm(row.get("品名表記")) or None,
                unit="個",
                category=norm(row.get("加工測定")) or None,
                process_type=norm(row.get("加工測定")) or None,
                unit_price=as_int(row.get("最新単価")),
                order_count=as_int(row.get("納品行回数")) or None,
                total_quantity=as_int(row.get("累計数量")) or None,
                total_amount=as_int(row.get("累計金額")) or None,
                first_year=as_int(row.get("初出年度")) or None,
                last_year=as_int(row.get("最終年度")) or None,
                is_active=True,
            )
            db.add(item)
            items_created += 1
            for variant in [base_name, *str(row.get("品名表記") or "").split("|")]:
                key = norm(variant)
                if key:
                    item_by_variant.setdefault((customer_code, key), item)
        db.flush()

        backlog_rows = read_rows(INTEGRATED, "受注残")
        backlog_by_no = {norm(row.get("管理番号")): row for row in backlog_rows if norm(row.get("管理番号"))}
        backlog_by_key = {
            (norm(row.get("客先")), norm(row.get("品名"))): row
            for row in backlog_rows
            if not norm(row.get("管理番号"))
        }

        proposals = read_numbering_proposals()

        order_rows = read_rows(ORDER_LEDGER, "受注台帳")
        orders_created = 0
        order_units = 0
        order_total = 0
        backlog_remaining = 0
        backlog_amount = 0
        for row in order_rows:
            order_no = norm(row.get("管理番号"))
            if order_no == "集計":
                continue
            customer_name = norm(row.get("客先"))
            numbering_status = "confirmed"
            proposal = None
            if not order_no:
                proposal = find_proposal(proposals, customer_name, norm(row.get("品名")))
                order_no = norm(proposal.get("採番提案")) if proposal else ""
                numbering_status = "proposed"
            if not order_no:
                report.setdefault("missing_order_numbers", []).append(
                    {"customer": customer_name, "item": norm(row.get("品名"))}
                )
                continue
            customer_code = customer_name_map.get(customer_name)
            if not customer_code:
                report["missing_customers"].append(customer_name)
                continue
            item_name = norm(row.get("品名"))
            item = item_by_variant.get((customer_code, item_name))
            if not item:
                report["missing_items"].append({"customer": customer_name, "item": item_name})
                continue

            backlog = backlog_by_no.get(order_no) or backlog_by_key.get((customer_name, item_name))
            if not backlog:
                report["missing_backlog"].append(order_no)
            delivered = as_int(backlog.get("納品数")) if backlog else 0
            remaining = as_int(backlog.get("残数量")) if backlog else 0
            remaining_amount = as_int(backlog.get("残金額")) if backlog else 0
            status = "completed" if remaining == 0 else ("in_progress" if delivered > 0 else "open")
            quantity = as_int(row.get("案件数"))
            unit_price = as_int(row.get("単価"))
            total = as_int(row.get("総売上"))

            order_date = month_start(row.get("受注年月"))
            if not order_date and proposal:
                order_date = parse_year_month(proposal.get("対象年月"))
            order_date = order_date or date.today()

            order = Order(
                order_no=order_no,
                customer_id=customer_by_code[customer_code].id,
                project_name=item_name or None,
                order_date=order_date,
                due_date=month_start(row.get("検収予定年月")),
                status=status,
                notes=(
                    f"年度 {norm(row.get('年度'))} / 月数 {norm(row.get('月数'))} / "
                    f"月産 {norm(row.get('月産'))} / 開始 {as_month(row.get('開始年月'))}"
                ),
                total_amount=total,
                numbering_status=numbering_status,
                start_month=month_start(row.get("開始年月")),
                monthly_quantity=as_int(row.get("月産")) or None,
                monthly_amount=as_int(row.get("月商")) or None,
                month_count=as_int(row.get("月数")) or None,
                fiscal_year=as_int(row.get("年度")) or None,
                lines=[
                    OrderLine(
                        item_id=item.id,
                        description=item_name,
                        quantity=quantity,
                        unit_price=unit_price,
                        delivered_quantity=delivered,
                    )
                ],
            )
            db.add(order)
            orders_created += 1
            order_units += quantity
            order_total += total
            backlog_remaining += remaining
            backlog_amount += remaining_amount

        quote_rows = read_rows(INTEGRATED, "見積統合")
        details = quote_detail_lookup()
        detail_matches = 0
        quote_seq: defaultdict[str, int] = defaultdict(int)
        quotes_created = 0
        quote_total = 0
        status_counts = Counter()
        status_map = {
            "受注": "accepted",
            "特急受注": "accepted",
            "失注": "rejected",
            "断り見積": "rejected",
            "見積辞退": "rejected",
            "保留": "on_hold",
        }
        for row in quote_rows:
            customer_code = norm(row.get("顧客ID"))
            customer = customer_by_code.get(customer_code)
            if not customer:
                report["missing_customers"].append(customer_code)
                continue
            judgment = norm(row.get("判定"))
            if judgment == "判定":
                continue
            year_month = norm(row.get("年月"))
            quote_seq[year_month] += 1
            status = status_map.get(judgment, "draft")
            status_counts[status] += 1
            amount = as_int(row.get("見積金額"))
            q_date = quote_date(row.get("日付"), row.get("年月"))
            if not q_date:
                continue

            project_name = norm(row.get("案件"))
            customer_name = norm(row.get("顧客"))
            detail_key = (q_date.isoformat(), customer_name, project_name, amount)
            matched = details.get(detail_key)
            origin = norm(row.get("元")) or None
            detail: dict = {}
            if matched:
                origin, detail = matched
                detail_matches += 1

            quantity = as_int(detail.get("数量")) if detail else as_int(row.get("数量"))
            charge = as_int(detail.get("時間チャージ")) if detail else as_int(row.get("時間チャージ"))
            # 見積金額 is for one piece; the quote holds 単価 × 数量 like every other quote.
            amount *= quantity or 1
            quote = Quote(
                quote_no=f"Q-{year_month}-{quote_seq[year_month]:03d}",
                customer_id=customer.id,
                project_name=project_name or None,
                quote_date=q_date,
                status=status,
                notes=norm(row.get("元")) or None,
                total_amount=amount,
                source="legacy",
                origin=origin,
                judgment=judgment or None,
                quantity=quantity or None,
                charge=charge or None,
                size=norm(detail.get("サイズ")) or None,
                competitor=norm(detail.get("競合")) or None,
                chuck=norm(detail.get("チャック")) or None,
                business_model=norm(detail.get("ビジモデ")) or None,
                difficulty=norm(detail.get("難易度")) or None,
                due_term=norm(detail.get("納期")) or None,
                busy=norm(detail.get("繁忙")) or None,
                track_record=norm(detail.get("実績")) or None,
                machine=norm(detail.get("使用機器")) or None,
                software=norm(detail.get("使用ソフト")) or None,
                travel=norm(detail.get("旅費交通費")) or None,
                lines=[
                    QuoteLine(
                        item_id=None,
                        description=project_name or None,
                        quantity=quantity or 1,
                        unit_price=charge,
                        amount=amount,
                    )
                ],
            )
            db.add(quote)
            quotes_created += 1
            quote_total += amount

        monthly_counts: Counter[str] = Counter()
        monthly_totals: Counter[str] = Counter()
        seen_months: set[tuple[str, str]] = set()
        for sheet, kind in [("月別実績", "actual"), ("月別予測取込", "forecast")]:
            for row in read_rows(INTEGRATED, sheet):
                year_month = parse_yymm(row.get("売上月"))
                if not year_month:
                    continue
                key = (year_month, kind)
                if key in seen_months:
                    continue
                seen_months.add(key)
                sales = as_int(row.get("売上"))
                db.add(MonthlyRecord(year_month=year_month, kind=kind, sales=sales))
                monthly_counts[kind] += 1
                monthly_totals[kind] += sales

        sales_rows = read_rows(INTEGRATED, "★データベース (4)")
        sales_created = 0
        sales_total = 0
        for row in sales_rows:
            sales_month = parse_yymm(row.get("売上月"))
            total = as_int(row.get("合計"))
            db.add(
                SalesRecord(
                    source_name=norm(row.get("Source.Name")) or None,
                    check_flag=norm(row.get("Check")) or None,
                    customer_code=norm(row.get("客先コード")) or None,
                    customer_name=norm(row.get("客先名")) or None,
                    sales_month=sales_month,
                    completion_date=as_date(row.get("完成日")),
                    item_name=norm(row.get("品名・図番 等")) or None,
                    quantity=as_int(row.get("数量")),
                    unit_price=as_int(row.get("単価")),
                    total=total,
                    applied=norm(row.get("適用")) or None,
                    notes=norm(row.get("備考")) or None,
                    process_type=norm(row.get("加工/測定")) or None,
                    setup_hours=as_float(row.get("段取り(h)")),
                    work_hours=as_float(row.get("加工(h)")),
                    actual=as_float(row.get("実績")),
                    balance=as_float(row.get("収支")),
                    claw_3_4=norm(row.get("3爪/4爪")) or None,
                    claw_3_5=norm(row.get("3爪/5爪")) or None,
                    closing_day=norm(row.get("締日")) or None,
                )
            )
            sales_created += 1
            sales_total += total

        db.commit()

        report.update(
            {
                "customers": len(customer_by_code),
                "items": items_created,
                "item_variants": len(item_by_variant),
                "orders": orders_created,
                "order_units": order_units,
                "order_total": order_total,
                "backlog_remaining": backlog_remaining,
                "backlog_amount": backlog_amount,
                "quotes": quotes_created,
                "quote_total": quote_total,
                "quote_detail_matches": detail_matches,
                "monthly_actual_months": monthly_counts["actual"],
                "monthly_actual_total": monthly_totals["actual"],
                "monthly_forecast_months": monthly_counts["forecast"],
                "monthly_forecast_total": monthly_totals["forecast"],
                "sales_records": sales_created,
                "sales_total": sales_total,
                "quote_statuses": dict(status_counts),
            }
        )
        output = BACKEND_ROOT.parent / "import_report.json"
        output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False, indent=2))
    finally:
        db.close()


if __name__ == "__main__":
    main()

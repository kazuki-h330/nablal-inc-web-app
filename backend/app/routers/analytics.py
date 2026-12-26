from collections import Counter, defaultdict
from datetime import date
import unicodedata

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..cache import get_cache, set_cache
from ..database import get_db
from ..models import Customer, Delivery, DeliveryLine, Item, Order, OrderLine, Quote, SalesRecord, User
from ..operation_log import log_operation
from ..order_progress import customer_for_record, find_customer, recount_item
from ..quote_transfer import check_transferable, mark_transferred
from ..naming import customer_display_name, customer_name_keys
from ..order_numbers import split_customer_order_no
from ..schemas import (
    AnalyticsResponse,
    BacklogCustomerPoint,
    CustomerItemPoint,
    CustomerTrendSeries,
    ForecastCustomerPoint,
    GanttPoint,
    NotationIssue,
    OrderScalePoint,
    ProductSharePoint,
    QuoteJudgmentPoint,
    QuoteJudgmentSharePoint,
    QuoteMachinePoint,
    QuoteMonthlyPoint,
    QuoteMonthlyStatusPoint,
    QuoteOriginPoint,
    QuotePricePoint,
    QuoteSoftwarePoint,
    SalesPage,
    SalesFiscalCustomerPoint,
    SalesFiscalMonthCustomerPoint,
    SalesFiscalResponse,
    SalesRecordCreate,
    SalesRecordRead,
    SalesRecordUpdate,
    SalesTrendPoint,
    SalesYearCustomerPoint,
    TopCustomerPoint,
    TrendPoint,
)
from .deliveries import update_order_status

router = APIRouter(
    prefix="/analytics",
    tags=["analytics"],
    dependencies=[Depends(get_current_user)],
)


def norm(value) -> str:
    if value is None:
        return ""
    return unicodedata.normalize("NFKC", str(value)).strip()


def add_months(value: date, months: int) -> date:
    year = value.year + (value.month - 1 + months) // 12
    month = (value.month - 1 + months) % 12 + 1
    return date(year, month, 1)


def month_range(start: date, end: date) -> list[date]:
    current = date(start.year, start.month, 1)
    last = date(end.year, end.month, 1)
    months: list[date] = []
    while current <= last and len(months) < 120:
        months.append(current)
        current = add_months(current, 1)
    return months


def order_display_customer(order: Order) -> str:
    if order.customer is not None:
        return customer_display_name(order.customer)
    return order.customer_name or "（顧客なし）"


@router.get("", response_model=AnalyticsResponse)
def get_analytics(response: Response, db: Session = Depends(get_db)) -> AnalyticsResponse:
    response.headers["Cache-Control"] = "private, max-age=0, must-revalidate"
    cached = get_cache("analytics")
    if cached is not None:
        return cached

    sales = db.query(SalesRecord).all()

    by_month: defaultdict[str, int] = defaultdict(int)
    by_customer: defaultdict[str, int] = defaultdict(int)
    by_item: defaultdict[str, list[int]] = defaultdict(lambda: [0, 0])
    giyatech_items: defaultdict[str, list[int]] = defaultdict(lambda: [0, 0])
    sales_origin_monthly: defaultdict[tuple[str, str], dict] = defaultdict(
        lambda: {"count": 0, "total": 0}
    )
    sales_origin_yearly: defaultdict[tuple[str, str], dict] = defaultdict(
        lambda: {"count": 0, "total": 0}
    )
    total_sales = 0
    monthly_sales = 0

    for row in sales:
        total = row.total or 0
        total_sales += total
        if row.sales_month:
            by_month[row.sales_month] += total
            monthly_sales += total
            process = norm(row.process_type)
            origin = "L加工" if process == "加工" else "計測" if process in {"計測", "測定"} else "その他"
            month_entry = sales_origin_monthly[(row.sales_month, origin)]
            month_entry["count"] += 1
            month_entry["total"] += total
            try:
                year = int(row.sales_month[:4])
                month = int(row.sales_month[5:7])
                fiscal_year = str(year if month >= 5 else year - 1)
                year_entry = sales_origin_yearly[(fiscal_year, origin)]
                year_entry["count"] += 1
                year_entry["total"] += total
            except (TypeError, ValueError):
                pass
        customer = norm(row.customer_name)
        if customer:
            by_customer[customer] += total
        item = norm(row.item_name) or "（品名なし）"
        by_item[item][0] += row.quantity or 0
        by_item[item][1] += total
        if "ギヤテック" in customer:
            giyatech_items[item][0] += row.quantity or 0
            giyatech_items[item][1] += total

    sales_trend = [
        SalesTrendPoint(year_month=month, total=value)
        for month, value in sorted(by_month.items())
    ]
    top_customers = [
        TopCustomerPoint(
            customer_name=name,
            total=value,
            share=round(value / total_sales * 100, 1) if total_sales else 0,
        )
        for name, value in sorted(by_customer.items(), key=lambda pair: pair[1], reverse=True)[:10]
    ]
    product_share = [
        ProductSharePoint(item_name=name, quantity=values[0], total=values[1])
        for name, values in sorted(by_item.items(), key=lambda pair: pair[1][1], reverse=True)[:20]
    ]
    giyatech = [
        ProductSharePoint(item_name=name, quantity=values[0], total=values[1])
        for name, values in sorted(giyatech_items.items(), key=lambda pair: pair[1][1], reverse=True)[:30]
    ]

    backlog: dict[str, dict] = {}
    for order in db.query(Order).all():
        remaining = sum(
            max(0, line.quantity - line.delivered_quantity) for line in order.lines
        )
        if remaining <= 0:
            continue
        amount = sum(
            max(0, line.quantity - line.delivered_quantity) * line.unit_price
            for line in order.lines
        )
        entry = backlog.setdefault(
            order_display_customer(order),
            {"orders": 0, "quantity": 0, "amount": 0},
        )
        entry["orders"] += 1
        entry["quantity"] += remaining
        entry["amount"] += amount
    backlog_by_customer = [
        BacklogCustomerPoint(
            customer_name=name,
            order_count=entry["orders"],
            remaining_quantity=entry["quantity"],
            remaining_amount=entry["amount"],
        )
        for name, entry in sorted(
            backlog.items(), key=lambda pair: pair[1]["amount"], reverse=True
        )
    ]

    quote_months: dict[tuple[str, str], dict] = {}
    for quote in db.query(Quote).all():
        month = quote.quote_date.strftime("%Y-%m")
        source = quote.origin or quote.notes or "その他"
        entry = quote_months.setdefault(
            (month, source),
            {"count": 0, "total": 0, "accepted": 0, "rejected": 0, "on_hold": 0},
        )
        entry["count"] += 1
        entry["total"] += quote.total_amount or 0
        if quote.status in entry:
            entry[quote.status] += 1
    quote_monthly = [
        QuoteMonthlyPoint(year_month=month, source=source, **values)
        for (month, source), values in sorted(quote_months.items())
    ]

    gantt = [
        GanttPoint(
            order_no=order.order_no,
            customer_name=order_display_customer(order),
            project_name=order.project_name,
            order_date=order.order_date,
            start_date=order.start_month or order.order_date,
            due_date=order.due_date,
            status=order.status,
            total_amount=order.total_amount,
        )
        for order in db.query(Order)
        .filter(Order.due_date.isnot(None))
        .order_by(Order.order_date.asc(), Order.id.asc())
        .all()
    ]

    customer_names = set()
    for customer in db.query(Customer).all():
        for name in [customer.name, *str(customer.name_variants or "").split("|")]:
            key = norm(name)
            if key:
                customer_names.add(key)
    item_names = set()
    for item in db.query(Item).all():
        for name in [item.name, *str(item.display_name or "").split("|")]:
            key = norm(name)
            if key:
                item_names.add(key)

    issues: Counter[tuple[str, str]] = Counter()
    for row in sales:
        customer = norm(row.customer_name)
        item = norm(row.item_name)
        if customer and customer not in customer_names:
            issues[("customer", customer)] += 1
        if item and item not in item_names:
            issues[("item", item)] += 1
    notation_issues = [
        NotationIssue(kind=kind, name=name, count=count)
        for (kind, name), count in issues.most_common(100)
    ]

    order_total = sum(order.total_amount for order in db.query(Order).all())
    quote_total = sum(quote.total_amount for quote in db.query(Quote).all())

    orders = db.query(Order).all()
    quotes = db.query(Quote).all()

    order_scale_map: dict[str, dict] = {}
    for order in orders:
        entry = order_scale_map.setdefault(
            order_display_customer(order), {"orders": 0, "quantity": 0, "amount": 0}
        )
        entry["orders"] += 1
        entry["quantity"] += sum(line.quantity for line in order.lines)
        entry["amount"] += order.total_amount or 0
    order_scale = [
        OrderScalePoint(
            customer_name=name,
            order_count=entry["orders"],
            quantity=entry["quantity"],
            total_amount=entry["amount"],
        )
        for name, entry in sorted(
            order_scale_map.items(), key=lambda pair: pair[1]["amount"], reverse=True
        )
    ]

    year_customer: dict[tuple[int, str], int] = defaultdict(int)
    for row in sales:
        if not row.sales_month or not row.sales_month[:4].isdigit():
            continue
        year = int(row.sales_month[:4])
        month = int(row.sales_month[5:7] or 0)
        fiscal_year = year if month >= 5 else year - 1
        year_customer[(fiscal_year, norm(row.customer_name) or "（顧客なし）")] += (
            row.total or 0
        )
    sales_by_year_customer = [
        SalesYearCustomerPoint(year=year, customer_name=name, total=total)
        for (year, name), total in sorted(year_customer.items())
    ]

    years = sorted({year for year, _ in year_customer})
    trend_defs = [
        ("giyatech", "ギヤテック", lambda row: "ギヤテック" in norm(row.customer_name)),
        (
            "seico_harada",
            "SEICO + 原田特殊鋼",
            lambda row: norm(row.customer_name) in {"SEICO", "原田特殊鋼"},
        ),
        ("tomson", "トムソン", lambda row: "トムソン" in norm(row.applied)),
        ("aino", "相野産業", lambda row: "相野" in norm(row.customer_name)),
    ]
    customer_trends: list[CustomerTrendSeries] = []
    for key, label, predicate in trend_defs:
        values: defaultdict[int, int] = defaultdict(int)
        for row in sales:
            if not row.sales_month or not row.sales_month[:4].isdigit():
                continue
            if predicate(row):
                year = int(row.sales_month[:4])
                month = int(row.sales_month[5:7] or 0)
                values[year if month >= 5 else year - 1] += row.total or 0
        customer_trends.append(
            CustomerTrendSeries(
                key=key,
                label=label,
                points=[TrendPoint(year=year, total=values.get(year, 0)) for year in years],
            )
        )

    forecast_map: dict[tuple[str, str], int] = defaultdict(int)
    for order in orders:
        end = order.due_date
        start = order.start_month or order.order_date
        if not end or not start or end < start:
            continue
        monthly = order.monthly_amount or 0
        if monthly <= 0:
            count = order.month_count or len(month_range(start, end))
            monthly = int(round((order.total_amount or 0) / count)) if count else 0
        if monthly <= 0:
            continue
        for month in month_range(start, end):
            forecast_map[(month.strftime("%Y-%m"), order_display_customer(order))] += monthly
    forecast_by_customer = [
        ForecastCustomerPoint(year_month=month, customer_name=name, total=total)
        for (month, name), total in sorted(forecast_map.items())
    ]

    status_label = {
        "accepted": "受注",
        "rejected": "失注",
        "on_hold": "保留",
    }
    three_d_quotes = [quote for quote in quotes if (quote.origin or "") == "3D"]
    year_judgment: dict[tuple[int, str], dict] = {}
    machine_stats: dict[str, dict] = {}
    software_stats: dict[str, dict] = {}
    judgment_share: dict[str, dict] = {}
    for quote in three_d_quotes:
        judgment = quote.judgment or status_label.get(quote.status, "下書き")
        amount = quote.total_amount or 0
        fiscal_year = (
            quote.quote_date.year if quote.quote_date.month >= 5 else quote.quote_date.year - 1
        )
        entry = year_judgment.setdefault(
            (fiscal_year, judgment), {"count": 0, "total": 0}
        )
        entry["count"] += 1
        entry["total"] += amount
        share = judgment_share.setdefault(judgment, {"count": 0, "total": 0})
        share["count"] += 1
        share["total"] += amount
        if quote.status == "accepted":
            if quote.machine:
                machine = machine_stats.setdefault(
                    quote.machine, {"count": 0, "accepted_count": 0, "total": 0, "accepted_total": 0}
                )
                machine["accepted_count"] += 1
                machine["accepted_total"] += amount
            if quote.software:
                software = software_stats.setdefault(
                    quote.software, {"count": 0, "accepted_total": 0}
                )
                software["accepted_total"] += amount
        if quote.machine:
            machine = machine_stats.setdefault(
                quote.machine, {"count": 0, "accepted_count": 0, "total": 0, "accepted_total": 0}
            )
            machine["count"] += 1
            machine["total"] += amount
        if quote.software:
            software = software_stats.setdefault(
                quote.software, {"count": 0, "accepted_total": 0}
            )
            software["count"] += 1

    quote_by_year_judgment = [
        QuoteJudgmentPoint(year=year, judgment=judgment, count=values["count"], total=values["total"])
        for (year, judgment), values in sorted(year_judgment.items())
    ]
    quote_by_machine = [
        QuoteMachinePoint(
            machine=machine,
            count=values["count"],
            accepted_count=values["accepted_count"],
            total=values["total"],
            accepted_total=values["accepted_total"],
        )
        for machine, values in sorted(
            machine_stats.items(), key=lambda pair: pair[1]["total"], reverse=True
        )
    ]
    quote_by_software = [
        QuoteSoftwarePoint(
            software=software, count=values["count"], accepted_total=values["accepted_total"]
        )
        for software, values in sorted(
            software_stats.items(), key=lambda pair: pair[1]["count"], reverse=True
        )
    ]
    quote_judgment_share = [
        QuoteJudgmentSharePoint(judgment=judgment, count=values["count"], total=values["total"])
        for judgment, values in sorted(
            judgment_share.items(), key=lambda pair: pair[1]["total"], reverse=True
        )
    ]

    l_quotes = [quote for quote in quotes if (quote.origin or "") == "L加工"]
    l_monthly: dict[str, dict] = {}
    l_price: dict[str, dict] = {}
    for quote in l_quotes:
        month = quote.quote_date.strftime("%Y-%m")
        amount = quote.total_amount or 0
        entry = l_monthly.setdefault(
            month,
            {
                "accepted": 0,
                "urgent": 0,
                "rejected": 0,
                "on_hold": 0,
                "accepted_total": 0,
                "rejected_total": 0,
            },
        )
        if quote.status == "accepted":
            entry["accepted"] += 1
            entry["accepted_total"] += amount
            if (quote.judgment or "") == "特急受注":
                entry["urgent"] += 1
        elif quote.status == "rejected":
            entry["rejected"] += 1
            entry["rejected_total"] += amount
        elif quote.status == "on_hold":
            entry["on_hold"] += 1
        price = l_price.setdefault(month, {"amount": 0, "charge": 0, "count": 0})
        price["amount"] += amount
        price["charge"] += quote.charge or 0
        price["count"] += 1
    quote_l_monthly = [
        QuoteMonthlyStatusPoint(year_month=month, **values)
        for month, values in sorted(l_monthly.items())
    ]
    quote_l_price_trend = [
        QuotePricePoint(
            year_month=month,
            average_amount=int(round(values["amount"] / values["count"])) if values["count"] else 0,
            average_charge=int(round(values["charge"] / values["count"])) if values["count"] else 0,
            count=values["count"],
        )
        for month, values in sorted(l_price.items())
    ]

    origin_monthly: dict[tuple[str, str], dict] = {}
    origin_yearly: dict[tuple[str, str], dict] = {}
    for quote in quotes:
        origin = "計測" if (quote.origin or "") == "3D" else (quote.origin or "その他")
        month = quote.quote_date.strftime("%Y-%m")
        fiscal_year = (
            quote.quote_date.year if quote.quote_date.month >= 5 else quote.quote_date.year - 1
        )
        amount = quote.total_amount or 0
        month_entry = origin_monthly.setdefault(
            (month, origin), {"count": 0, "total": 0}
        )
        month_entry["count"] += 1
        month_entry["total"] += amount
        year_entry = origin_yearly.setdefault(
            (str(fiscal_year), origin), {"count": 0, "total": 0}
        )
        year_entry["count"] += 1
        year_entry["total"] += amount
    quote_origin_monthly = [
        QuoteOriginPoint(period=period, origin=origin, **values)
        for (period, origin), values in sorted(origin_monthly.items())
    ]
    quote_origin_yearly = [
        QuoteOriginPoint(period=period, origin=origin, **values)
        for (period, origin), values in sorted(origin_yearly.items())
    ]
    sales_origin_monthly_rows = [
        QuoteOriginPoint(period=period, origin=origin, **values)
        for (period, origin), values in sorted(sales_origin_monthly.items())
    ]
    sales_origin_yearly_rows = [
        QuoteOriginPoint(period=period, origin=origin, **values)
        for (period, origin), values in sorted(sales_origin_yearly.items())
    ]

    response = AnalyticsResponse(
        sales_trend=sales_trend,
        top_customers=top_customers,
        product_share=product_share,
        giyatech_items=giyatech,
        backlog_by_customer=backlog_by_customer,
        quote_monthly=quote_monthly,
        gantt=gantt,
        notation_issues=notation_issues,
        order_scale=order_scale,
        sales_by_year_customer=sales_by_year_customer,
        customer_trends=customer_trends,
        forecast_by_customer=forecast_by_customer,
        quote_by_year_judgment=quote_by_year_judgment,
        quote_by_machine=quote_by_machine,
        quote_by_software=quote_by_software,
        quote_judgment_share=quote_judgment_share,
        quote_l_monthly=quote_l_monthly,
        quote_l_price_trend=quote_l_price_trend,
        quote_origin_monthly=quote_origin_monthly,
        quote_origin_yearly=quote_origin_yearly,
        sales_origin_monthly=sales_origin_monthly_rows,
        sales_origin_yearly=sales_origin_yearly_rows,
        totals={
            "sales_records": len(sales),
            "sales_total": total_sales,
            "monthly_sales_total": monthly_sales,
            "order_total": order_total,
            "quote_total": quote_total,
        },
    )
    set_cache("analytics", response)
    return response


@router.post("/sales", response_model=SalesRecordRead, status_code=201)
def create_sales(payload: SalesRecordCreate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> SalesRecord:
    # The form sends the short name, often derived rather than stored, so match every spelling.
    customer = find_customer(db, payload.customer_name)
    record_name = customer_display_name(customer) if customer else payload.customer_name
    total = payload.total if payload.total is not None else payload.quantity * payload.unit_price
    # Transferred (転記) from a quote: once per quote (quote_transfer.py).
    quote = check_transferable(db, payload.quote_id) if payload.quote_id else None
    duplicate_filters = [
            SalesRecord.source_name == "納品連携",
            SalesRecord.customer_name == record_name,
            SalesRecord.item_name == payload.item_name,
        ]
    if payload.completion_date:
        duplicate_filters.append(SalesRecord.completion_date == payload.completion_date)
    else:
        duplicate_filters.append(SalesRecord.sales_month == payload.sales_month)
    duplicate = db.query(SalesRecord).filter(*duplicate_filters).first()
    if duplicate:
        if quote is not None and duplicate.quote_id is None:
            duplicate.quote_id = quote.id
            mark_transferred(quote, linked=True)
            db.commit()
            db.refresh(duplicate)
        return duplicate
    split_order_no, split_memo = split_customer_order_no(payload.notes)
    order_no = (payload.customer_order_no or "").strip() or split_order_no
    notes = payload.notes if payload.customer_order_no else split_memo
    record = SalesRecord(
        source_name="手動",
        customer_code=customer.code if customer else None,
        customer_name=record_name,
        item_name=payload.item_name,
        # The form fills 売上月 from 納品日 and this 締日 (QuickSalesModal); it may be changed by hand.
        sales_month=payload.sales_month,
        closing_day=customer.closing_day if customer else None,
        completion_date=payload.completion_date,
        quantity=payload.quantity,
        unit=payload.unit or "個",
        unit_price=payload.unit_price,
        total=total,
        process_type=payload.process_type or "加工",
        customer_order_no=order_no,
        notes=notes,
        quote_id=quote.id if quote else None,
    )
    db.add(record)
    if quote is not None:
        mark_transferred(quote, linked=False)
    if customer is not None:
        # Counts against the oldest open order for this customer and 品名 (order_progress.py).
        recount_item(db, customer.id, payload.item_name)
    db.flush()
    log_operation(db, user=current_user, action="create_sales", target_type="sales", target_id=record.id, target_label=payload.item_name, detail=f"見積 {quote.quote_no} から転記" if quote else None, request=request)
    db.commit()
    db.refresh(record)
    return record


@router.get("/customer-items", response_model=list[CustomerItemPoint])
def customer_items(
    customer: str | None = None,
    db: Session = Depends(get_db),
) -> list[CustomerItemPoint]:
    query = db.query(SalesRecord).filter(
        SalesRecord.customer_name.isnot(None), SalesRecord.item_name.isnot(None)
    )
    if customer and customer.strip():
        matched = (
            db.query(Customer)
            .filter(or_(Customer.name == customer, Customer.display_name == customer))
            .first()
        )
        names = customer_name_keys(matched) if matched else {customer.strip()}
        query = query.filter(SalesRecord.customer_name.in_(names))
    records = query.order_by(SalesRecord.completion_date.asc(), SalesRecord.id.asc()).all()
    item_by_name: dict[str, Item] = {}
    for item in db.query(Item).all():
        for name in [item.name, *str(item.display_name or "").split("|")]:
            key = (name or "").strip()
            if key:
                item_by_name[key] = item

    totals: dict[tuple[str, str, int], dict] = {}
    for record in records:
        customer_name = record.customer_name or ""
        item_name = record.item_name or ""
        unit_price = record.unit_price or 0
        key = (customer_name, item_name, unit_price)
        item = item_by_name.get(item_name)
        entry = totals.setdefault(
            key,
            {
                "quantity": 0,
                "total": 0,
                "count": 0,
                "unit_price": unit_price,
                "last_date": None,
                "item": item,
            },
        )
        entry["quantity"] += record.quantity or 0
        entry["total"] += record.total or 0
        entry["count"] += 1
        entry["last_date"] = record.completion_date or entry["last_date"]
        if entry["item"] is None and item is not None:
            entry["item"] = item

    rows = [
        CustomerItemPoint(
            customer_name=customer_name,
            item_name=item_name,
            item_id=entry["item"].id if entry["item"] else None,
            quantity=entry["quantity"],
            unit_price=entry["unit_price"],
            total=entry["total"],
            count=entry["count"],
            last_date=entry["last_date"],
            outer_diameter=entry["item"].outer_diameter if entry["item"] else None,
            inner_diameter=entry["item"].inner_diameter if entry["item"] else None,
            overall_length=entry["item"].overall_length if entry["item"] else None,
            rim_thickness=entry["item"].rim_thickness if entry["item"] else None,
            weight=entry["item"].weight if entry["item"] else None,
            material=entry["item"].material if entry["item"] else None,
            tooth_hardening=entry["item"].tooth_hardening if entry["item"] else None,
            material_form=entry["item"].material_form if entry["item"] else None,
            remarks=entry["item"].remarks if entry["item"] else None,
        )
        for (customer_name, item_name, _), entry in totals.items()
    ]
    return sorted(rows, key=lambda row: (row.customer_name, row.item_name, -row.unit_price))


@router.get("/sales", response_model=SalesPage)
def list_sales(
    q: str | None = None,
    year: str | None = None,
    year_month: str | None = None,
    fiscal_year: str | None = None,
    month: str | None = None,
    customer: str | None = None,
    item: str | None = None,
    process_type: str | None = None,
    sort: str = "date_desc",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=500),
    db: Session = Depends(get_db),
) -> SalesPage:
    query = db.query(SalesRecord)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                SalesRecord.customer_name.ilike(needle),
                SalesRecord.item_name.ilike(needle),
                SalesRecord.source_name.ilike(needle),
                SalesRecord.notes.ilike(needle),
            )
        )
    if year_month and year_month.strip():
        query = query.filter(SalesRecord.sales_month == year_month.strip())
    elif fiscal_year and fiscal_year.strip():
        fiscal = int(fiscal_year.strip())
        start = f"{fiscal}-05"
        end = f"{fiscal + 1}-04"
        query = query.filter(SalesRecord.sales_month >= start, SalesRecord.sales_month <= end)
        if month and month.strip():
            month_number = int(month.strip())
            calendar_year = fiscal if month_number >= 5 else fiscal + 1
            query = query.filter(
                SalesRecord.sales_month == f"{calendar_year}-{month_number:02d}"
            )
    elif year and year.strip():
        query = query.filter(SalesRecord.sales_month.like(f"{year.strip()}-%"))
    if customer:
        matched_customer = (
            db.query(Customer)
            .filter(or_(Customer.name == customer, Customer.display_name == customer))
            .first()
        )
        names = customer_name_keys(matched_customer) if matched_customer else {customer.strip()}
        query = query.filter(
            or_(
                SalesRecord.customer_name.in_(names),
                *[SalesRecord.customer_name.ilike(f"%{name}%") for name in names if len(name) >= 3],
            )
        )
    if item:
        query = query.filter(SalesRecord.item_name == item)
    if process_type:
        query = query.filter(SalesRecord.process_type == process_type)

    total = query.count()
    total_amount = (
        query.with_entities(func.coalesce(func.sum(SalesRecord.total), 0)).scalar() or 0
    )
    monthly_totals = [
        SalesTrendPoint(year_month=month, total=int(value or 0))
        for month, value in (
            query.with_entities(
                SalesRecord.sales_month,
                func.coalesce(func.sum(SalesRecord.total), 0),
            )
            .filter(SalesRecord.sales_month.isnot(None))
            .group_by(SalesRecord.sales_month)
            .order_by(SalesRecord.sales_month.asc())
            .all()
        )
    ]
    if sort == "date_asc":
        ordering = (
            SalesRecord.completion_date.is_(None),
            SalesRecord.completion_date.asc(),
            SalesRecord.sales_month.is_(None),
            SalesRecord.sales_month.asc(),
            SalesRecord.id.asc(),
        )
    elif sort == "amount_desc":
        ordering = (
            SalesRecord.total.desc(),
            SalesRecord.completion_date.is_(None),
            SalesRecord.completion_date.desc(),
            SalesRecord.id.desc(),
        )
    elif sort == "amount_asc":
        ordering = (
            SalesRecord.total.asc(),
            SalesRecord.completion_date.is_(None),
            SalesRecord.completion_date.desc(),
            SalesRecord.id.desc(),
        )
    else:
        ordering = (
            SalesRecord.completion_date.is_(None),
            SalesRecord.completion_date.desc(),
            SalesRecord.sales_month.is_(None),
            SalesRecord.sales_month.desc(),
            SalesRecord.id.desc(),
        )
    items = (
        query.order_by(*ordering)
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return SalesPage(
        total=total,
        total_amount=int(total_amount),
        page=page,
        page_size=page_size,
        items=items,
        monthly_totals=monthly_totals,
    )


@router.get("/sales/record/{record_id}", response_model=SalesRecordRead)
def get_sales_record(record_id: int, db: Session = Depends(get_db)) -> SalesRecord:
    record = db.get(SalesRecord, record_id)
    if not record:
        raise HTTPException(status_code=404, detail="売上明細が見つかりません。")
    return record


@router.put("/sales/record/{record_id}", response_model=SalesRecordRead)
def update_sales_record(
    record_id: int, payload: SalesRecordUpdate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
) -> SalesRecord:
    record = db.get(SalesRecord, record_id)
    if not record:
        raise HTTPException(status_code=404, detail="売上データが見つかりません")
    data = payload.model_dump(exclude_unset=True)
    # A row not tied to a 納品 record counts against orders (order_progress.py), and may move
    # to another customer or 品名: recount the orders it counted for, then the ones it counts
    # for now. A tied row is counted through its 納品 record instead.
    counts_for_orders = record.delivery_line_id is None
    old_customer = customer_for_record(db, record) if counts_for_orders else None
    old_item = record.item_name
    for key, value in data.items():
        setattr(record, key, value)
    if "total" not in data and ("quantity" in data or "unit_price" in data):
        record.total = (record.quantity or 0) * (record.unit_price or 0)
    if counts_for_orders:
        if old_customer is not None:
            recount_item(db, old_customer.id, old_item, force=True)
        new_customer = customer_for_record(db, record)
        if new_customer is not None:
            recount_item(db, new_customer.id, record.item_name)
    log_operation(db, user=current_user, action="update_sales", target_type="sales", target_id=record.id, target_label=record.item_name, request=request)
    db.commit()
    db.refresh(record)
    return record


@router.delete("/sales/record/{record_id}", status_code=204)
def delete_sales_record(record_id: int, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> None:
    record = db.get(SalesRecord, record_id)
    if not record:
        raise HTTPException(status_code=404, detail="売上明細が見つかりません。")

    if record.delivery_line_id:
        line = db.get(DeliveryLine, record.delivery_line_id)
        if line:
            delivery = line.delivery
            order = delivery.order if delivery else None
            order_line = line.order_line
            if order_line:
                order_line.delivered_quantity = max(
                    0, order_line.delivered_quantity - line.quantity
                )
            db.delete(line)
            db.flush()
            if order:
                update_order_status(order)
            if delivery and not delivery.lines:
                db.delete(delivery)

    customer = customer_for_record(db, record)
    item_name = record.item_name
    # A row not tied to a 納品 record counted against orders: recount without it, even if it
    # was the 品名's last one.
    counted_for_orders = record.delivery_line_id is None
    log_operation(db, user=current_user, action="delete_sales", target_type="sales", target_id=record.id, target_label=record.item_name, request=request)
    db.delete(record)
    if customer is not None:
        recount_item(db, customer.id, item_name, force=counted_for_orders)
    db.commit()


@router.get("/sales-fiscal", response_model=SalesFiscalResponse)
def sales_fiscal(
    fiscal_year: int,
    customer: str | None = None,
    process_type: str | None = None,
    db: Session = Depends(get_db),
) -> SalesFiscalResponse:
    """年度（5月〜翌年4月）の売上を、月別・顧客別・月×顧客で返す。"""
    start = f"{fiscal_year}-05"
    end = f"{fiscal_year + 1}-04"
    query = db.query(
        SalesRecord.sales_month,
        SalesRecord.customer_name,
        func.sum(SalesRecord.total),
    ).filter(
        SalesRecord.sales_month >= start,
        SalesRecord.sales_month <= end,
        SalesRecord.customer_name.isnot(None),
    )
    if customer:
        matched_customer = (
            db.query(Customer)
            .filter(or_(Customer.name == customer, Customer.display_name == customer))
            .first()
        )
        names = customer_name_keys(matched_customer) if matched_customer else {customer.strip()}
        query = query.filter(
            or_(
                SalesRecord.customer_name.in_(names),
                *[SalesRecord.customer_name.ilike(f"%{name}%") for name in names if len(name) >= 3],
            )
        )
    if process_type:
        query = query.filter(SalesRecord.process_type == process_type)
    rows = (
        query.group_by(SalesRecord.sales_month, SalesRecord.customer_name)
        .order_by(SalesRecord.sales_month.asc(), SalesRecord.customer_name.asc())
        .all()
    )

    months: dict[str, int] = {}
    customers: dict[str, int] = {}
    monthly_by_customer: list[SalesFiscalMonthCustomerPoint] = []
    for year_month, customer_name, total in rows:
        customer = norm(customer_name)
        if not customer:
            continue
        value = int(total or 0)
        months[year_month] = months.get(year_month, 0) + value
        customers[customer] = customers.get(customer, 0) + value
        monthly_by_customer.append(
            SalesFiscalMonthCustomerPoint(
                year_month=year_month,
                customer_name=customer,
                total=value,
            )
        )

    total_sales = sum(customers.values())
    return SalesFiscalResponse(
        fiscal_year=fiscal_year,
        months=[
            SalesTrendPoint(year_month=month, total=value)
            for month, value in sorted(months.items())
        ],
        customers=[
            SalesFiscalCustomerPoint(
                customer_name=customer,
                total=value,
                share=round(value / total_sales * 100, 1) if total_sales else 0,
            )
            for customer, value in sorted(
                customers.items(), key=lambda pair: pair[1], reverse=True
            )
        ],
        monthly_by_customer=monthly_by_customer,
    )

from datetime import date, datetime, timezone
import json

from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, object_session, relationship

from .database import Base

_UNSET = object()


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(30), default="admin")
    position: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # Profile picture as a small data URL (data:image/jpeg;base64,...), resized in the browser.
    avatar: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(default=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_active_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Notifications from before this time count as read (set by "mark everything read").
    notifications_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 二段階認証 (two_factor.py): the authenticator secret, set at the first login after this was
    # added and in use once confirmed (otp_enabled_at). otp_last_step stops a code being used twice;
    # otp_recovery holds the hashed 復旧コード.
    otp_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)
    otp_enabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    otp_last_step: Mapped[int | None] = mapped_column(Integer, nullable=True)
    otp_recovery: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Wrong passwords or codes in a row; at 5 the account is locked for a while (locked_until).
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    @property
    def two_factor_enabled(self) -> bool:
        return self.otp_enabled_at is not None


class Customer(Base):
    __tablename__ = "customers"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    display_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    contact_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    address: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    legacy_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    code_history: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    name_variants: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    closing_day: Mapped[str | None] = mapped_column(String(20), nullable=True)
    first_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_amount: Mapped[int | None] = mapped_column(Integer, nullable=True)
    master_source: Mapped[str | None] = mapped_column(String(50), nullable=True)

    orders: Mapped[list["Order"]] = relationship(back_populates="customer")
    quotes: Mapped[list["Quote"]] = relationship(back_populates="customer")


class Item(Base):
    __tablename__ = "items"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    unit: Mapped[str] = mapped_column(String(20), default="個")
    category: Mapped[str | None] = mapped_column(String(100), nullable=True)
    unit_price: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    customer_id: Mapped[int | None] = mapped_column(
        ForeignKey("customers.id"), nullable=True, index=True
    )
    display_name: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    order_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_amount: Mapped[int | None] = mapped_column(Integer, nullable=True)
    first_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    process_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    outer_diameter: Mapped[float | None] = mapped_column(Float, nullable=True)
    inner_diameter: Mapped[float | None] = mapped_column(Float, nullable=True)
    overall_length: Mapped[float | None] = mapped_column(Float, nullable=True)
    rim_thickness: Mapped[float | None] = mapped_column(Float, nullable=True)
    weight: Mapped[float | None] = mapped_column(Float, nullable=True)
    material: Mapped[str | None] = mapped_column(String(100), nullable=True)
    tooth_hardening: Mapped[str | None] = mapped_column(String(100), nullable=True)
    material_form: Mapped[str | None] = mapped_column(String(100), nullable=True)
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 単価 per 工程 spelling (display_name "…_L1|…_L2"), JSON {spelling: price}; see item_steps.py.
    step_prices: Mapped[str | None] = mapped_column(Text, nullable=True)

    customer: Mapped[Customer | None] = relationship()

    @property
    def customer_name(self) -> str:
        return self.customer.name if self.customer else ""

    @property
    def steps(self) -> list[dict]:
        # Filled by item_steps.attach_steps; empty for an entry with a single spelling.
        return self.__dict__.get("_steps", [])

    @property
    def grouped(self) -> bool:
        # Set when a new 「…_L3」 was added to this existing entry instead of a new one.
        return self.__dict__.get("_grouped", False)

    @property
    def renamed(self) -> list[dict]:
        # Set by a save that renamed spellings: [{old, new, sales, orders}].
        return self.__dict__.get("_renamed", [])


class Order(Base):
    __tablename__ = "orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_no: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"))
    order_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(30), default="open")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    total_amount: Mapped[int] = mapped_column(Integer, default=0)
    quote_id: Mapped[int | None] = mapped_column(
        ForeignKey("quotes.id", ondelete="SET NULL"), nullable=True, unique=True, index=True
    )
    numbering_status: Mapped[str] = mapped_column(String(20), default="confirmed")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    project_name: Mapped[str | None] = mapped_column(String(500), nullable=True, index=True)
    start_month: Mapped[date | None] = mapped_column(Date, nullable=True)
    monthly_quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    monthly_amount: Mapped[int | None] = mapped_column(Integer, nullable=True)
    month_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fiscal_year: Mapped[int | None] = mapped_column(Integer, nullable=True)


    customer: Mapped[Customer] = relationship(back_populates="orders")
    quote: Mapped["Quote | None"] = relationship(back_populates="order")
    lines: Mapped[list["OrderLine"]] = relationship(
        back_populates="order", cascade="all, delete-orphan", order_by="OrderLine.id"
    )
    deliveries: Mapped[list["Delivery"]] = relationship(back_populates="order")

    @property
    def customer_name(self) -> str:
        return self.customer.name if self.customer else ""

    @property
    def line_count(self) -> int:
        return len(self.lines)

    @property
    def remaining_quantity(self) -> int:
        return sum(max(0, line.quantity - line.delivered_quantity) for line in self.lines)

    @property
    def quote_no(self) -> str | None:
        """The 見積番号 this order was transferred (転記) from."""
        return self.quote.quote_no if self.quote else None


class OrderLine(Base):
    __tablename__ = "order_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    item_id: Mapped[int | None] = mapped_column(ForeignKey("items.id"), nullable=True)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    unit_price: Mapped[int] = mapped_column(Integer, default=0)
    delivered_quantity: Mapped[int] = mapped_column(Integer, default=0)

    order: Mapped[Order] = relationship(back_populates="lines")
    item: Mapped[Item | None] = relationship()

    @property
    def item_name(self) -> str:
        if self.description:
            return self.description
        if self.item:
            return self.item.name
        return ""

    @property
    def line_total(self) -> int:
        return self.quantity * self.unit_price

    @property
    def remaining_quantity(self) -> int:
        return max(0, self.quantity - self.delivered_quantity)


class Quote(Base):
    __tablename__ = "quotes"

    id: Mapped[int] = mapped_column(primary_key=True)
    quote_no: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"))
    quote_date: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(30), default="draft")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    total_amount: Mapped[int] = mapped_column(Integer, default=0)
    source: Mapped[str] = mapped_column(String(20), default="manual")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    project_name: Mapped[str | None] = mapped_column(String(500), nullable=True, index=True)
    contact_person: Mapped[str | None] = mapped_column(String(200), nullable=True)
    order_source: Mapped[str | None] = mapped_column(String(200), nullable=True)
    origin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    judgment: Mapped[str | None] = mapped_column(String(30), nullable=True)
    quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    unit: Mapped[str] = mapped_column(String(20), default="個")
    charge: Mapped[int | None] = mapped_column(Integer, nullable=True)
    size: Mapped[str | None] = mapped_column(String(50), nullable=True)
    competitor: Mapped[str | None] = mapped_column(String(100), nullable=True)
    chuck: Mapped[str | None] = mapped_column(String(100), nullable=True)
    business_model: Mapped[str | None] = mapped_column(String(100), nullable=True)
    difficulty: Mapped[str | None] = mapped_column(String(50), nullable=True)
    due_term: Mapped[str | None] = mapped_column(String(50), nullable=True)
    busy: Mapped[str | None] = mapped_column(String(50), nullable=True)
    track_record: Mapped[str | None] = mapped_column(String(50), nullable=True)
    machine: Mapped[str | None] = mapped_column(String(100), nullable=True)
    software: Mapped[str | None] = mapped_column(String(100), nullable=True)
    travel: Mapped[str | None] = mapped_column(String(100), nullable=True)

    base_charge: Mapped[int | None] = mapped_column(Integer, nullable=True)
    p_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    outsourcing_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    process_rows_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    initial_items_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    initial_recovery_rate: Mapped[int] = mapped_column(Integer, default=100)
    initial_before: Mapped[int] = mapped_column(Integer, default=0)
    initial_adjustment: Mapped[int] = mapped_column(Integer, default=0)
    initial_after: Mapped[int] = mapped_column(Integer, default=0)
    final_amount: Mapped[int] = mapped_column(Integer, default=0)
    # Set when 「転記しない」 is chosen for an accepted quote, so entering the 受注 or 納品 by hand
    # does not ask about it again (quote_transfer.py).
    transfer_declined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Set when the quote was tied to a 受注 or 納品台帳 row entered by hand rather than transferred,
    # so undoing it only unties that row.
    transfer_linked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


    customer: Mapped[Customer] = relationship(back_populates="quotes")
    order: Mapped["Order | None"] = relationship(back_populates="quote", uselist=False)
    lines: Mapped[list["QuoteLine"]] = relationship(
        back_populates="quote", cascade="all, delete-orphan", order_by="QuoteLine.id"
    )

    @property
    def customer_name(self) -> str:
        return self.customer.name if self.customer else ""

    @property
    def line_count(self) -> int:
        return len(self.lines)

    @property
    def transfer_declined(self) -> bool:
        return self.transfer_declined_at is not None

    @property
    def transfer(self) -> dict | None:
        """The 受注台帳 or 納品台帳 row this quote was transferred (転記) to, if any.

        A list sets `_sales_transfer` for every quote in one query (routers/quotes.py); a single
        quote looks its row up here.
        """
        linked = self.transfer_linked_at is not None
        if self.order is not None:
            return {"kind": "order", "id": self.order.id, "label": self.order.order_no, "linked": linked}
        record = self.__dict__.get("_sales_transfer", _UNSET)
        if record is _UNSET:
            session = object_session(self)
            record = (
                session.query(SalesRecord).filter(SalesRecord.quote_id == self.id).first()
                if session is not None and self.id is not None
                else None
            )
        if record is None:
            return None
        day = record.completion_date.isoformat() if record.completion_date else record.sales_month or ""
        label = f"{day} {record.item_name or ''}".strip()
        return {"kind": "sales", "id": record.id, "label": label, "linked": linked}

    @property
    def piece_price(self) -> int | None:
        """見積単価: the 見積金額 for one piece. Only a single-line quote has one."""
        if len(self.lines) != 1:
            return None
        line = self.lines[0]
        return round(line.line_total / line.quantity) if line.quantity else None

    @property
    def process_rows(self) -> list[dict]:
        try:
            value = json.loads(self.process_rows_json or "[]")
        except (TypeError, ValueError):
            return []
        return value if isinstance(value, list) else []

    @property
    def initial_items(self) -> list[dict]:
        try:
            value = json.loads(self.initial_items_json or "[]")
        except (TypeError, ValueError):
            return []
        return value if isinstance(value, list) else []


class QuoteLine(Base):
    __tablename__ = "quote_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    quote_id: Mapped[int] = mapped_column(ForeignKey("quotes.id", ondelete="CASCADE"))
    item_id: Mapped[int | None] = mapped_column(ForeignKey("items.id"), nullable=True)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    unit_price: Mapped[int] = mapped_column(Integer, default=0)
    amount: Mapped[int | None] = mapped_column(Integer, nullable=True)

    quote: Mapped[Quote] = relationship(back_populates="lines")
    item: Mapped[Item | None] = relationship()

    @property
    def item_name(self) -> str:
        if self.description:
            return self.description
        if self.item:
            return self.item.name
        return ""

    @property
    def line_total(self) -> int:
        if self.amount is not None:
            return self.amount
        return self.quantity * self.unit_price


class Delivery(Base):
    __tablename__ = "deliveries"

    id: Mapped[int] = mapped_column(primary_key=True)
    delivery_no: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id"))
    delivery_date: Mapped[date] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    order: Mapped[Order] = relationship(back_populates="deliveries")
    lines: Mapped[list["DeliveryLine"]] = relationship(
        back_populates="delivery", cascade="all, delete-orphan", order_by="DeliveryLine.id"
    )

    @property
    def order_no(self) -> str:
        return self.order.order_no if self.order else ""

    @property
    def customer_name(self) -> str:
        return self.order.customer_name if self.order else ""

    @property
    def total_quantity(self) -> int:
        return sum(line.quantity for line in self.lines)


class DeliveryLine(Base):
    __tablename__ = "delivery_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    delivery_id: Mapped[int] = mapped_column(ForeignKey("deliveries.id", ondelete="CASCADE"))
    order_line_id: Mapped[int] = mapped_column(ForeignKey("order_lines.id"))
    quantity: Mapped[int] = mapped_column(Integer)

    delivery: Mapped[Delivery] = relationship(back_populates="lines")
    order_line: Mapped[OrderLine] = relationship()

    @property
    def item_name(self) -> str:
        return self.order_line.item_name if self.order_line else ""


class Invoice(Base):
    __tablename__ = "invoices"

    id: Mapped[int] = mapped_column(primary_key=True)
    invoice_no: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"))
    issue_date: Mapped[date] = mapped_column(Date)
    billing_month: Mapped[str | None] = mapped_column(String(7), nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    subject: Mapped[str | None] = mapped_column(String(300), nullable=True)
    contact_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    delivery_place: Mapped[str | None] = mapped_column(String(200), nullable=True)
    transaction_method: Mapped[str | None] = mapped_column(String(200), nullable=True)
    tax_rate: Mapped[int] = mapped_column(Integer, default=10)
    subtotal: Mapped[int] = mapped_column(Integer, default=0)
    tax_amount: Mapped[int] = mapped_column(Integer, default=0)
    rounding: Mapped[int] = mapped_column(Integer, default=0)
    total_amount: Mapped[int] = mapped_column(Integer, default=0)
    quote_amount: Mapped[int] = mapped_column(Integer, default=0)
    registration_number: Mapped[str | None] = mapped_column(String(50), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="draft")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    customer: Mapped[Customer] = relationship()
    lines: Mapped[list["InvoiceLine"]] = relationship(
        back_populates="invoice", cascade="all, delete-orphan", order_by="InvoiceLine.sort_order"
    )

    @property
    def customer_name(self) -> str:
        return self.customer.name if self.customer else ""

    @property
    def line_count(self) -> int:
        return len(self.lines)


class InvoiceLine(Base):
    __tablename__ = "invoice_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    invoice_id: Mapped[int] = mapped_column(ForeignKey("invoices.id", ondelete="CASCADE"))
    line_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    slip_no: Mapped[str | None] = mapped_column(String(50), nullable=True)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer, default=0)
    unit: Mapped[str] = mapped_column(String(20), default="個")
    unit_price: Mapped[int] = mapped_column(Integer, default=0)
    amount: Mapped[int] = mapped_column(Integer, default=0)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)

    invoice: Mapped[Invoice] = relationship(back_populates="lines")


class MonthlyRecord(Base):
    __tablename__ = "monthly_records"
    __table_args__ = (UniqueConstraint("year_month", "kind", name="uq_monthly_year_kind"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    year_month: Mapped[str] = mapped_column(String(7), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    sales: Mapped[int] = mapped_column(Integer, default=0)


class AiDrawing(Base):
    """A drawing read by the AI quote assistant.

    kind="analysis": a new drawing analysed for a quote (one row per upload).
    kind="library":  a past drawing registered as reference (one row per part; a catalog
                     page such as 断面図鑑 yields several rows sharing file_sha256).
    """

    __tablename__ = "ai_drawings"

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), default="analysis", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    file_name: Mapped[str] = mapped_column(String(300), default="")
    media_type: Mapped[str] = mapped_column(String(100), default="")
    file_size: Mapped[int] = mapped_column(Integer, default=0)
    file_sha256: Mapped[str] = mapped_column(String(64), default="", index=True)
    part_index: Mapped[int] = mapped_column(Integer, default=0)
    # 1-based page of a multi-page PDF read on its own (library catalogs); None = whole file.
    source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)

    customer_id: Mapped[int | None] = mapped_column(
        ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True
    )
    quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    user_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    title: Mapped[str | None] = mapped_column(String(300), nullable=True)
    drawing_no: Mapped[str | None] = mapped_column(String(200), nullable=True, index=True)
    part_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    shape_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    material: Mapped[str | None] = mapped_column(String(100), nullable=True)
    outer_diameter: Mapped[float | None] = mapped_column(Float, nullable=True)
    inner_diameter: Mapped[float | None] = mapped_column(Float, nullable=True)
    overall_length: Mapped[float | None] = mapped_column(Float, nullable=True)
    rim_thickness: Mapped[float | None] = mapped_column(Float, nullable=True)
    weight: Mapped[float | None] = mapped_column(Float, nullable=True)

    extraction_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    candidates_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    estimate_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    model: Mapped[str | None] = mapped_column(String(100), nullable=True)
    usage_json: Mapped[str | None] = mapped_column(Text, nullable=True)

    quote_id: Mapped[int | None] = mapped_column(
        ForeignKey("quotes.id", ondelete="SET NULL"), nullable=True, index=True
    )
    item_id: Mapped[int | None] = mapped_column(
        ForeignKey("items.id", ondelete="SET NULL"), nullable=True, index=True
    )
    price_note: Mapped[str | None] = mapped_column(String(300), nullable=True)

    customer: Mapped[Customer | None] = relationship()
    quote: Mapped[Quote | None] = relationship()
    item: Mapped[Item | None] = relationship()

    @staticmethod
    def _load(raw: str | None, default):
        try:
            value = json.loads(raw) if raw else default
        except (TypeError, ValueError):
            return default
        return value if isinstance(value, type(default)) else default

    @property
    def extraction(self) -> dict:
        return self._load(self.extraction_json, {})

    @property
    def candidates(self) -> list:
        return self._load(self.candidates_json, [])

    @property
    def estimate(self) -> dict | None:
        value = self._load(self.estimate_json, {})
        return value or None

    @property
    def usage(self) -> list:
        """One entry per Claude API call made for this row (extract, estimate, re-estimate...)."""
        return [u for u in self._load(self.usage_json, []) if isinstance(u, dict)]

    @property
    def customer_name(self) -> str:
        return self.customer.name if self.customer else ""

    @property
    def quote_no(self) -> str:
        return self.quote.quote_no if self.quote else ""

    @property
    def item_name(self) -> str:
        return self.item.name if self.item else ""


class OperationLog(Base):
    __tablename__ = "operation_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    user_name: Mapped[str] = mapped_column(String(100), default="")
    action: Mapped[str] = mapped_column(String(50), index=True)
    target_type: Mapped[str | None] = mapped_column(String(50), nullable=True, index=True)
    target_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_label: Mapped[str | None] = mapped_column(String(300), nullable=True)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    user: Mapped[User | None] = relationship()


class NotificationRead(Base):
    """A bell notification one user has marked read, keyed like 'log-12', 'order-5' or 'sales-9'."""

    __tablename__ = "notification_reads"
    __table_args__ = (UniqueConstraint("user_id", "item_key", name="uq_notification_reads_user_key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    item_key: Mapped[str] = mapped_column(String(40))
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class DataMigration(Base):
    """A one-time data fix that has run (see data_migrations.py), so it never runs twice."""

    __tablename__ = "data_migrations"

    name: Mapped[str] = mapped_column(String(100), primary_key=True)
    applied_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SalesRecord(Base):
    __tablename__ = "sales_records"

    id: Mapped[int] = mapped_column(primary_key=True)
    source_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    check_flag: Mapped[str | None] = mapped_column(String(20), nullable=True)
    customer_code: Mapped[str | None] = mapped_column(String(50), nullable=True, index=True)
    customer_name: Mapped[str | None] = mapped_column(String(200), nullable=True, index=True)
    sales_month: Mapped[str | None] = mapped_column(String(7), nullable=True, index=True)
    completion_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    item_name: Mapped[str | None] = mapped_column(String(500), nullable=True, index=True)
    quantity: Mapped[int] = mapped_column(Integer, default=0)
    unit: Mapped[str] = mapped_column(String(20), default="個")
    unit_price: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[int] = mapped_column(Integer, default=0)
    applied: Mapped[str | None] = mapped_column(String(200), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    customer_order_no: Mapped[str | None] = mapped_column(String(200), nullable=True, index=True)
    invoice_id: Mapped[int | None] = mapped_column(
        ForeignKey("invoices.id", ondelete="SET NULL"), nullable=True, index=True
    )
    process_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    setup_hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    work_hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    actual: Mapped[float | None] = mapped_column(Float, nullable=True)
    balance: Mapped[float | None] = mapped_column(Float, nullable=True)
    claw_3_4: Mapped[str | None] = mapped_column(String(20), nullable=True)
    claw_3_5: Mapped[str | None] = mapped_column(String(20), nullable=True)
    closing_day: Mapped[str | None] = mapped_column(String(20), nullable=True)
    delivery_line_id: Mapped[int | None] = mapped_column(
        Integer, nullable=True, unique=True, index=True
    )
    # The quote this row was transferred (転記) from; one row per quote (quote_transfer.py).
    quote_id: Mapped[int | None] = mapped_column(
        ForeignKey("quotes.id", ondelete="SET NULL"), nullable=True, index=True
    )

    @property
    def is_invoiced(self) -> bool:
        if self.invoice_id is not None:
            return True
        month = self.sales_month
        if not month and self.completion_date:
            month = self.completion_date.strftime("%Y-%m")
        return bool(month and month <= "2026-10")



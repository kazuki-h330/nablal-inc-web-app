from datetime import date, datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .closing_day import normalize_closing_day


# Passwords: at least 10 characters (a shorter one must be changed at the next login).
PASSWORD_MIN_LENGTH = 10


class LoginRequest(BaseModel):
    email: str
    password: str


class LoginCode(BaseModel):
    # A 6-digit code from the authenticator app, or a 復旧コード (xxxxx-xxxxx).
    code: str = Field(min_length=1, max_length=40)
    remember: bool = False


class LoginNewPassword(BaseModel):
    new_password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=200)


class UserRead(BaseModel):
    id: int
    email: str
    name: str
    role: str
    position: str | None = None
    avatar: str | None = None
    is_active: bool = True
    last_login_at: datetime | None = None
    last_active_at: datetime | None = None
    created_at: datetime | None = None
    two_factor_enabled: bool = False
    locked_until: datetime | None = None

    model_config = ConfigDict(from_attributes=True)

    @field_validator("locked_until")
    @classmethod
    def _locked_until_utc(cls, value: datetime | None) -> datetime | None:
        # Stored in UTC. SQLite hands it back without a timezone, and the browser would read that
        # as local time (9 hours off in Japan), so the lock would look already over.
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value


class LoginStep(BaseModel):
    """What the login screen shows next.

    done: logged in. otp: ask for the authenticator code. setup: first time, show the QR code (or
    the key) and ask for a code. password: the password is too short, set a new one.
    recovery_codes: shown once, right after setup.
    """

    step: Literal["done", "otp", "setup", "password"]
    user: UserRead | None = None
    otp_secret: str | None = None
    otp_uri: str | None = None
    otp_qr: str | None = None
    recovery_codes: list[str] | None = None


class AvatarUpdate(BaseModel):
    # data:image/(png|jpeg|webp);base64,... or null to remove. Checked in the router.
    avatar: str | None = Field(default=None, max_length=400_000)


class UserCreateAdmin(BaseModel):
    email: str = Field(min_length=1, max_length=255)
    name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=PASSWORD_MIN_LENGTH)
    role: str = Field(default="staff", pattern=r"^(admin|manager|staff)$")
    position: str | None = Field(default=None, max_length=200)


class UserUpdateAdmin(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    role: str | None = Field(default=None, pattern=r"^(admin|manager|staff)$")
    position: str | None = Field(default=None, max_length=200)
    is_active: bool | None = None


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=PASSWORD_MIN_LENGTH)


class PasswordReset(BaseModel):
    new_password: str = Field(min_length=PASSWORD_MIN_LENGTH)


class OperationLogRead(BaseModel):
    id: int
    user_id: int | None
    user_name: str
    action: str
    target_type: str | None
    target_id: int | None
    target_label: str | None
    detail: str | None
    ip_address: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class CustomerBase(BaseModel):
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=200)
    display_name: str | None = Field(default=None, max_length=200)
    contact_name: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None
    # 締日: None (未設定) or "31" is month end. Read back as stored; checked only on save.
    closing_day: str | None = Field(default=None, max_length=20)
    is_active: bool = True


class CustomerCreate(CustomerBase):
    code: str | None = Field(default=None, max_length=50)

    @field_validator("closing_day", mode="before")
    @classmethod
    def check_closing_day(cls, value: object) -> str | None:
        return normalize_closing_day(value)


class CustomerUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=50)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    display_name: str | None = Field(default=None, max_length=200)
    contact_name: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None
    closing_day: str | None = Field(default=None, max_length=20)
    is_active: bool | None = None

    @field_validator("closing_day", mode="before")
    @classmethod
    def check_closing_day(cls, value: object) -> str | None:
        return normalize_closing_day(value)


class CustomerRead(CustomerBase):
    id: int
    created_at: datetime
    total_amount: int | None = None
    total_quantity: int | None = None
    first_year: int | None = None
    last_year: int | None = None

    model_config = ConfigDict(from_attributes=True)


class ItemBase(BaseModel):
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=200)
    unit: str = Field(default="個", max_length=20)
    category: str | None = None
    unit_price: int = 0
    is_active: bool = True
    customer_id: int | None = None
    display_name: str | None = None
    order_count: int | None = None
    total_quantity: int | None = None
    total_amount: int | None = None
    first_year: int | None = None
    last_year: int | None = None
    process_type: str | None = None
    outer_diameter: float | None = None
    inner_diameter: float | None = None
    overall_length: float | None = None
    rim_thickness: float | None = None
    weight: float | None = None
    material: str | None = None
    tooth_hardening: str | None = None
    material_form: str | None = None
    remarks: str | None = None


class ItemCreate(ItemBase):
    code: str | None = Field(default=None, max_length=50)
    # 単価 per 工程 spelling, for an entry whose display_name holds several (…_L1|…_L2).
    step_prices: dict[str, int] | None = None
    # From a ledger or quote form: a 「…_L3」 joins the entry that has its L1/L2, and a
    # spelling the customer already has is not added twice.
    group_steps: bool = False


class ItemRename(BaseModel):
    old: str = Field(min_length=1, max_length=500)
    new: str = Field(min_length=1, max_length=500)


class ItemUpdate(BaseModel):
    code: str | None = Field(default=None, max_length=50)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    unit: str | None = Field(default=None, max_length=20)
    category: str | None = None
    unit_price: int | None = None
    is_active: bool | None = None
    customer_id: int | None = None
    display_name: str | None = None
    order_count: int | None = None
    total_quantity: int | None = None
    total_amount: int | None = None
    first_year: int | None = None
    last_year: int | None = None
    process_type: str | None = None
    outer_diameter: float | None = None
    inner_diameter: float | None = None
    overall_length: float | None = None
    rim_thickness: float | None = None
    weight: float | None = None
    material: str | None = None
    tooth_hardening: str | None = None
    material_form: str | None = None
    remarks: str | None = None
    step_prices: dict[str, int] | None = None
    # Spellings renamed in this save; rename_rows also renames the customer's 受注台帳・納品台帳 rows.
    renames: list[ItemRename] | None = None
    rename_rows: bool = False


class ItemRenameResult(BaseModel):
    old: str
    new: str
    sales: int
    orders: int


class ItemSpellingUsage(BaseModel):
    name: str
    sales: int
    orders: int


class ItemStepRead(BaseModel):
    """One 工程 spelling of an entry and its 単価 (set here / latest 納品台帳 / 標準単価)."""

    name: str
    unit_price: int
    source: Literal["set", "sales", "item"]
    sales_date: date | None = None


class ItemRead(ItemBase):
    id: int
    customer_name: str
    created_at: datetime
    steps: list[ItemStepRead] = []
    grouped: bool = False
    renamed: list[ItemRenameResult] = []

    model_config = ConfigDict(from_attributes=True)


class OrderLineCreate(BaseModel):
    item_id: int | None = None
    description: str | None = None
    quantity: int = Field(default=1, ge=1)
    unit_price: int = 0
    delivered_quantity: int = Field(default=0, ge=0)


class OrderLineRead(BaseModel):
    id: int
    item_id: int | None
    item_name: str
    description: str | None
    quantity: int
    unit_price: int
    delivered_quantity: int
    remaining_quantity: int
    line_total: int

    model_config = ConfigDict(from_attributes=True)


class OrderCreate(BaseModel):
    customer_id: int
    project_name: str | None = None
    order_date: date
    due_date: date | None = None
    status: str = "open"
    notes: str | None = None
    start_month: date | None = None
    monthly_quantity: int | None = None
    monthly_amount: int | None = None
    month_count: int | None = None
    fiscal_year: int | None = None
    # Set when the order is transferred (転記) from a quote (quote_transfer.py).
    quote_id: int | None = None
    lines: list[OrderLineCreate] = Field(min_length=1)


class OrderUpdate(BaseModel):
    customer_id: int | None = None
    project_name: str | None = None
    order_date: date | None = None
    due_date: date | None = None
    status: str | None = None
    notes: str | None = None
    start_month: date | None = None
    monthly_quantity: int | None = None
    monthly_amount: int | None = None
    month_count: int | None = None
    fiscal_year: int | None = None
    lines: list[OrderLineCreate] | None = None


class OrderRead(BaseModel):
    id: int
    order_no: str
    customer_id: int
    customer_name: str
    project_name: str | None
    order_date: date
    due_date: date | None
    status: str
    notes: str | None
    total_amount: int
    numbering_status: str
    line_count: int
    remaining_quantity: int
    start_month: date | None
    monthly_quantity: int | None
    monthly_amount: int | None
    month_count: int | None
    fiscal_year: int | None
    created_at: datetime
    quote_id: int | None = None
    quote_no: str | None = None
    lines: list[OrderLineRead]

    model_config = ConfigDict(from_attributes=True)


class QuoteLineCreate(BaseModel):
    item_id: int | None = None
    description: str | None = None
    quantity: int = Field(default=1, ge=1)
    unit_price: int = 0
    amount: int | None = None


class QuoteLineRead(BaseModel):
    id: int
    item_id: int | None
    item_name: str
    description: str | None
    quantity: int
    unit_price: int
    amount: int | None
    line_total: int

    model_config = ConfigDict(from_attributes=True)


class QuoteCreate(BaseModel):
    customer_id: int
    project_name: str | None = None
    contact_person: str | None = None
    order_source: str | None = None
    quote_date: date
    status: str = "draft"
    notes: str | None = None
    origin: str | None = None
    judgment: str | None = None
    quantity: int | None = None
    unit: str | None = None
    charge: int | None = None
    size: str | None = None
    competitor: str | None = None
    chuck: str | None = None
    business_model: str | None = None
    difficulty: str | None = None
    due_term: str | None = None
    busy: str | None = None
    track_record: str | None = None
    machine: str | None = None
    software: str | None = None
    travel: str | None = None
    base_charge: int | None = None
    p_value: float | None = None
    outsourcing_rate: float | None = None
    process_rows: list[dict] | None = None
    initial_items: list[dict] | None = None
    initial_recovery_rate: int | None = 100
    initial_before: int | None = 0
    initial_adjustment: int | None = 0
    initial_after: int | None = 0
    final_amount: int | None = 0
    lines: list[QuoteLineCreate] = Field(min_length=1)


class QuoteUpdate(BaseModel):
    customer_id: int | None = None
    project_name: str | None = None
    contact_person: str | None = None
    order_source: str | None = None
    quote_date: date | None = None
    status: str | None = None
    notes: str | None = None
    origin: str | None = None
    judgment: str | None = None
    quantity: int | None = None
    unit: str | None = None
    charge: int | None = None
    size: str | None = None
    competitor: str | None = None
    chuck: str | None = None
    business_model: str | None = None
    difficulty: str | None = None
    due_term: str | None = None
    busy: str | None = None
    track_record: str | None = None
    machine: str | None = None
    software: str | None = None
    travel: str | None = None
    base_charge: int | None = None
    p_value: float | None = None
    outsourcing_rate: float | None = None
    process_rows: list[dict] | None = None
    initial_items: list[dict] | None = None
    initial_recovery_rate: int | None = None
    initial_before: int | None = None
    initial_adjustment: int | None = None
    initial_after: int | None = None
    final_amount: int | None = None
    lines: list[QuoteLineCreate] | None = None
    # 「転記しない」 chosen (True), or that choice withdrawn (False).
    transfer_declined: bool | None = None


class QuoteTransferRead(BaseModel):
    """The 受注台帳 or 納品台帳 row a quote was transferred (転記) to."""

    kind: Literal["order", "sales"]
    id: int
    label: str
    # True when the quote was tied to a row entered by hand instead of transferred.
    linked: bool = False


class QuoteMatchRead(BaseModel):
    """An accepted quote not transferred yet, offered when a 受注 or 納品 is entered by hand."""

    id: int
    quote_no: str
    quote_date: date
    project_name: str | None
    judgment: str | None
    quantity: int | None
    total_amount: int
    piece_price: int | None = None

    model_config = ConfigDict(from_attributes=True)


class TransferRowRead(BaseModel):
    """A row entered by hand that a quote being transferred may be the same as."""

    kind: Literal["order", "sales"]
    id: int
    label: str
    day: date | None
    quantity: int
    amount: int


class QuoteLinkRequest(BaseModel):
    target: Literal["order", "sales"]
    id: int


class TransferUndoRead(BaseModel):
    message: str


class QuoteListRead(BaseModel):
    id: int
    quote_no: str
    customer_id: int
    customer_name: str
    project_name: str | None
    contact_person: str | None
    order_source: str | None
    quote_date: date
    status: str
    notes: str | None
    total_amount: int
    # 見積単価 (見積金額 ÷ 数量); None for a quote with several lines.
    piece_price: int | None = None
    source: str
    origin: str | None
    judgment: str | None
    quantity: int | None
    unit: str = "個"
    charge: int | None
    size: str | None
    competitor: str | None
    chuck: str | None
    business_model: str | None
    difficulty: str | None
    due_term: str | None
    busy: str | None
    track_record: str | None
    machine: str | None
    software: str | None
    travel: str | None
    base_charge: int | None = None
    final_amount: int = 0
    created_at: datetime
    transfer: QuoteTransferRead | None = None
    transfer_declined: bool = False

    model_config = ConfigDict(from_attributes=True)


class QuoteRead(QuoteListRead):
    line_count: int = 0
    p_value: float | None = None
    outsourcing_rate: float | None = None
    process_rows: list[dict] = Field(default_factory=list)
    initial_items: list[dict] = Field(default_factory=list)
    initial_recovery_rate: int = 100
    initial_before: int = 0
    initial_adjustment: int = 0
    initial_after: int = 0
    lines: list[QuoteLineRead]


class InvoiceLineCreate(BaseModel):
    line_date: date | None = None
    slip_no: str | None = None
    description: str | None = None
    quantity: int = 0
    unit: str = "個"
    unit_price: int = 0
    amount: int = 0


class InvoiceLineRead(BaseModel):
    id: int
    line_date: date | None
    slip_no: str | None
    description: str | None
    quantity: int
    unit: str
    unit_price: int
    amount: int

    model_config = ConfigDict(from_attributes=True)


class InvoiceCreate(BaseModel):
    customer_id: int
    issue_date: date
    billing_month: str | None = None
    due_date: date | None = None
    subject: str | None = None
    contact_name: str | None = None
    delivery_place: str | None = "ご指定のとおり"
    transaction_method: str | None = "ご指定のとおり"
    tax_rate: int = 10
    rounding: int = 0
    quote_amount: int = 0
    registration_number: str | None = "Ｔ1-1400-0205-3956"
    status: str = "draft"
    notes: str | None = None
    lines: list[InvoiceLineCreate] = Field(default_factory=list)


class InvoiceUpdate(BaseModel):
    customer_id: int | None = None
    issue_date: date | None = None
    billing_month: str | None = None
    due_date: date | None = None
    subject: str | None = None
    contact_name: str | None = None
    delivery_place: str | None = None
    transaction_method: str | None = None
    tax_rate: int | None = None
    rounding: int | None = None
    quote_amount: int | None = None
    registration_number: str | None = None
    status: str | None = None
    notes: str | None = None
    lines: list[InvoiceLineCreate] | None = None


class InvoiceRead(BaseModel):
    id: int
    invoice_no: str
    customer_id: int
    customer_name: str
    issue_date: date
    billing_month: str | None = None
    due_date: date | None
    subject: str | None
    contact_name: str | None
    delivery_place: str | None
    transaction_method: str | None
    tax_rate: int
    subtotal: int
    tax_amount: int
    rounding: int
    total_amount: int
    quote_amount: int
    registration_number: str | None
    status: str
    notes: str | None
    line_count: int
    created_at: datetime
    lines: list[InvoiceLineRead]

    model_config = ConfigDict(from_attributes=True)


class InvoiceSalesLine(BaseModel):
    line_date: date | None
    slip_no: str | None
    description: str
    quantity: int
    unit: str
    unit_price: int
    amount: int


class InvoiceSalesLines(BaseModel):
    lines: list[InvoiceSalesLine]
    subtotal: int
    closing_day: str | None = None
    period_start: date | None = None
    period_end: date | None = None


class DashboardStats(BaseModel):
    customers: int
    active_customers: int
    items: int
    open_orders: int
    quote_count: int
    order_total: int
    recent_orders: list[OrderRead]


class DeliveryLineCreate(BaseModel):
    order_line_id: int
    quantity: int = Field(ge=1)


class DeliveryCreate(BaseModel):
    order_id: int
    delivery_date: date
    notes: str | None = None
    process_type: str | None = "加工"
    lines: list[DeliveryLineCreate] = Field(min_length=1)


class DeliveryLineRead(BaseModel):
    id: int
    order_line_id: int
    item_name: str
    quantity: int

    model_config = ConfigDict(from_attributes=True)


class DeliveryRead(BaseModel):
    id: int
    delivery_no: str
    order_id: int
    order_no: str
    customer_name: str
    delivery_date: date
    notes: str | None
    total_quantity: int
    lines: list[DeliveryLineRead]

    model_config = ConfigDict(from_attributes=True)


class MonthlyPoint(BaseModel):
    year_month: str
    actual: int
    forecast: int


class SalesTrendPoint(BaseModel):
    year_month: str
    total: int


class TopCustomerPoint(BaseModel):
    customer_name: str
    total: int
    share: float


class SalesFiscalCustomerPoint(BaseModel):
    customer_name: str
    total: int
    share: float


class SalesFiscalMonthCustomerPoint(BaseModel):
    year_month: str
    customer_name: str
    total: int


class SalesFiscalResponse(BaseModel):
    fiscal_year: int
    months: list[SalesTrendPoint]
    customers: list[SalesFiscalCustomerPoint]
    monthly_by_customer: list[SalesFiscalMonthCustomerPoint]


class ProductSharePoint(BaseModel):
    item_name: str
    quantity: int
    total: int


class BacklogCustomerPoint(BaseModel):
    customer_name: str
    order_count: int
    remaining_quantity: int
    remaining_amount: int


class QuoteMonthlyPoint(BaseModel):
    year_month: str
    source: str
    count: int
    total: int
    accepted: int
    rejected: int
    on_hold: int


class GanttPoint(BaseModel):
    order_no: str
    customer_name: str
    project_name: str | None
    order_date: date
    start_date: date
    due_date: date | None
    status: str
    total_amount: int


class OrderScalePoint(BaseModel):
    customer_name: str
    order_count: int
    quantity: int
    total_amount: int


class SalesYearCustomerPoint(BaseModel):
    year: int
    customer_name: str
    total: int


class CustomerItemPoint(BaseModel):
    customer_name: str
    item_name: str
    item_id: int | None = None
    quantity: int
    unit_price: int
    total: int
    count: int
    last_date: date | None
    outer_diameter: float | None = None
    inner_diameter: float | None = None
    overall_length: float | None = None
    rim_thickness: float | None = None
    weight: float | None = None
    material: str | None = None
    tooth_hardening: str | None = None
    material_form: str | None = None
    remarks: str | None = None


class TrendPoint(BaseModel):
    year: int
    total: int


class CustomerTrendSeries(BaseModel):
    key: str
    label: str
    points: list[TrendPoint]


class ForecastCustomerPoint(BaseModel):
    year_month: str
    customer_name: str
    total: int


class QuoteJudgmentPoint(BaseModel):
    year: int
    judgment: str
    count: int
    total: int


class QuoteMachinePoint(BaseModel):
    machine: str
    count: int
    accepted_count: int
    total: int
    accepted_total: int


class QuoteSoftwarePoint(BaseModel):
    software: str
    count: int
    accepted_total: int


class QuoteJudgmentSharePoint(BaseModel):
    judgment: str
    count: int
    total: int


class QuoteMonthlyStatusPoint(BaseModel):
    year_month: str
    accepted: int
    urgent: int = 0
    rejected: int
    on_hold: int
    accepted_total: int
    rejected_total: int


class QuotePricePoint(BaseModel):
    year_month: str
    average_amount: int
    average_charge: int
    count: int


class NotationIssue(BaseModel):
    kind: str
    name: str
    count: int


class QuoteOriginPoint(BaseModel):
    period: str
    origin: str
    count: int
    total: int


class AnalyticsResponse(BaseModel):
    sales_trend: list[SalesTrendPoint]
    top_customers: list[TopCustomerPoint]
    product_share: list[ProductSharePoint]
    giyatech_items: list[ProductSharePoint]
    backlog_by_customer: list[BacklogCustomerPoint]
    quote_monthly: list[QuoteMonthlyPoint]
    gantt: list[GanttPoint]
    notation_issues: list[NotationIssue]
    order_scale: list[OrderScalePoint]
    sales_by_year_customer: list[SalesYearCustomerPoint]
    customer_trends: list[CustomerTrendSeries]
    forecast_by_customer: list[ForecastCustomerPoint]
    quote_by_year_judgment: list[QuoteJudgmentPoint]
    quote_by_machine: list[QuoteMachinePoint]
    quote_by_software: list[QuoteSoftwarePoint]
    quote_judgment_share: list[QuoteJudgmentSharePoint]
    quote_l_monthly: list[QuoteMonthlyStatusPoint]
    quote_l_price_trend: list[QuotePricePoint]
    quote_origin_monthly: list[QuoteOriginPoint]
    quote_origin_yearly: list[QuoteOriginPoint]
    sales_origin_monthly: list[QuoteOriginPoint]
    sales_origin_yearly: list[QuoteOriginPoint]
    totals: dict[str, int]


class SalesRecordCreate(BaseModel):
    customer_name: str = Field(min_length=1, max_length=200)
    item_name: str = Field(min_length=1, max_length=500)
    sales_month: str = Field(pattern=r"^\d{4}-\d{2}$")
    completion_date: date | None = None
    quantity: int = Field(default=1, ge=1)
    unit: str = Field(default="個", max_length=20)
    unit_price: int = 0
    total: int | None = None
    process_type: str | None = "加工"
    customer_order_no: str | None = None
    notes: str | None = None
    # Set when the row is transferred (転記) from a quote (quote_transfer.py).
    quote_id: int | None = None


class SalesRecordUpdate(BaseModel):
    customer_name: str | None = Field(default=None, min_length=1, max_length=200)
    item_name: str | None = Field(default=None, min_length=1, max_length=500)
    sales_month: str | None = Field(default=None, pattern=r"\d{4}-\d{2}$")
    completion_date: date | None = None
    quantity: int | None = Field(default=None, ge=1)
    unit: str | None = Field(default=None, max_length=20)
    unit_price: int | None = None
    total: int | None = None
    process_type: str | None = None
    customer_order_no: str | None = None
    notes: str | None = None


class SalesRecordRead(BaseModel):
    id: int
    source_name: str | None
    check_flag: str | None
    customer_code: str | None
    customer_name: str | None
    sales_month: str | None
    completion_date: date | None
    item_name: str | None
    quantity: int
    unit: str = "個"
    unit_price: int
    total: int
    applied: str | None
    notes: str | None
    customer_order_no: str | None = None
    process_type: str | None
    setup_hours: float | None
    work_hours: float | None
    actual: float | None
    balance: float | None
    claw_3_4: str | None
    claw_3_5: str | None
    closing_day: str | None
    delivery_line_id: int | None = None
    invoice_id: int | None = None
    is_invoiced: bool = False
    quote_id: int | None = None

    model_config = ConfigDict(from_attributes=True)


class SalesPage(BaseModel):
    total: int
    total_amount: int
    page: int
    page_size: int
    items: list[SalesRecordRead]
    monthly_totals: list[SalesTrendPoint] = []

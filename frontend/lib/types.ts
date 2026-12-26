export type User = {
  id: number;
  email: string;
  name: string;
  role: string;
  position?: string | null;
  avatar?: string | null;
  is_active?: boolean;
  last_login_at?: string | null;
  last_active_at?: string | null;
  created_at?: string;
  two_factor_enabled?: boolean;
  locked_until?: string | null;
};

/** What the login screen shows next (backend schemas.LoginStep). */
export type LoginStep = {
  step: "done" | "otp" | "setup" | "password";
  user?: User | null;
  otp_secret?: string | null;
  otp_uri?: string | null;
  otp_qr?: string | null;
  recovery_codes?: string[] | null;
};

export type OperationLog = {
  id: number;
  user_id: number | null;
  user_name: string;
  action: string;
  target_type: string | null;
  target_id: number | null;
  target_label: string | null;
  detail: string | null;
  ip_address: string | null;
  created_at: string;
};

export type Customer = {
  id: number;
  code: string;
  name: string;
  display_name: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  closing_day: string | null;
  is_active: boolean;
  total_amount: number | null;
  total_quantity: number | null;
  first_year: number | null;
  last_year: number | null;
  created_at: string;
};

export type Item = {
  id: number;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  unit_price: number;
  is_active: boolean;
  customer_id: number | null;
  customer_name: string;
  display_name: string | null;
  order_count: number | null;
  total_quantity: number | null;
  total_amount: number | null;
  first_year: number | null;
  last_year: number | null;
  process_type: string | null;
  outer_diameter: number | null;
  inner_diameter: number | null;
  overall_length: number | null;
  rim_thickness: number | null;
  weight: number | null;
  material: string | null;
  tooth_hardening: string | null;
  material_form: string | null;
  remarks: string | null;
  created_at: string;
  /** One row per 工程 spelling (…_L1|…_L2) with its own 単価; empty for a single spelling. */
  steps?: ItemStep[];
  /** POST with group_steps: the new 「…_L3」 was added to this existing entry. */
  grouped?: boolean;
  /** PUT with renames: what was renamed, and how many 納品台帳 rows / 受注 followed. */
  renamed?: { old: string; new: string; sales: number; orders: number }[];
};

/** How many 納品台帳 rows and 受注 use one spelling of an entry. */
export type ItemSpellingUsage = { name: string; sales: number; orders: number };

/** Where a step's 単価 comes from: set in 品名マスタ, the latest 納品台帳 row, or 標準単価. */
export type ItemStep = {
  name: string;
  unit_price: number;
  source: "set" | "sales" | "item";
  sales_date: string | null;
};

export type OrderLine = {
  id: number;
  item_id: number | null;
  item_name: string;
  description: string | null;
  quantity: number;
  unit_price: number;
  delivered_quantity: number;
  remaining_quantity: number;
  line_total: number;
};

export type Order = {
  id: number;
  order_no: string;
  customer_id: number;
  customer_name: string;
  project_name: string | null;
  order_date: string;
  due_date: string | null;
  status: string;
  notes: string | null;
  total_amount: number;
  numbering_status: string;
  line_count: number;
  remaining_quantity: number;
  start_month: string | null;
  monthly_quantity: number | null;
  monthly_amount: number | null;
  month_count: number | null;
  fiscal_year: number | null;
  created_at: string;
  // The quote it was transferred (転記) from.
  quote_id: number | null;
  quote_no: string | null;
  lines: OrderLine[];
};

export type QuoteLine = {
  id: number;
  item_id: number | null;
  item_name: string;
  description: string | null;
  quantity: number;
  unit_price: number;
  amount: number | null;
  line_total: number;
};

export type Quote = {
  id: number;
  quote_no: string;
  customer_id: number;
  customer_name: string;
  project_name: string | null;
  contact_person: string | null;
  order_source: string | null;
  quote_date: string;
  status: string;
  notes: string | null;
  total_amount: number;
  // 見積単価 (見積金額 ÷ 数量); null for a quote with several lines.
  piece_price: number | null;
  line_count: number;
  source: string;
  origin: string | null;
  judgment: string | null;
  quantity: number | null;
  unit: string;
  charge: number | null;
  size: string | null;
  competitor: string | null;
  chuck: string | null;
  business_model: string | null;
  difficulty: string | null;
  due_term: string | null;
  busy: string | null;
  track_record: string | null;
  machine: string | null;
  software: string | null;
  travel: string | null;
  base_charge: number | null;
  p_value: number | null;
  outsourcing_rate: number | null;
  process_rows: Array<Record<string, unknown>>;
  initial_items: Array<Record<string, unknown>>;
  initial_recovery_rate: number;
  initial_before: number;
  initial_adjustment: number;
  initial_after: number;
  final_amount: number;
  created_at: string;
  // The 受注台帳 or 納品台帳 row it was transferred (転記) to; 「転記しない」 chosen.
  transfer: QuoteTransfer | null;
  transfer_declined: boolean;
  lines: QuoteLine[];
};

export type InvoiceLine = {
  id: number;
  line_date: string | null;
  slip_no: string | null;
  description: string | null;
  quantity: number;
  unit: string;
  unit_price: number;
  amount: number;
};

export type Invoice = {
  id: number;
  invoice_no: string;
  customer_id: number;
  customer_name: string;
  issue_date: string;
  billing_month: string | null;
  due_date: string | null;
  subject: string | null;
  contact_name: string | null;
  delivery_place: string | null;
  transaction_method: string | null;
  tax_rate: number;
  subtotal: number;
  tax_amount: number;
  rounding: number;
  total_amount: number;
  quote_amount: number;
  registration_number: string | null;
  status: string;
  notes: string | null;
  line_count: number;
  created_at: string;
  lines: InvoiceLine[];
};

export type InvoiceSalesLine = {
  line_date: string | null;
  slip_no: string | null;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  amount: number;
};

export type InvoiceSalesLines = {
  lines: InvoiceSalesLine[];
  subtotal: number;
  closing_day: string | null;
  period_start: string | null;
  period_end: string | null;
};

export type DashboardStats = {
  customers: number;
  active_customers: number;
  items: number;
  open_orders: number;
  quote_count: number;
  order_total: number;
  recent_orders: Order[];
};

export type DeliveryLine = {
  id: number;
  order_line_id: number;
  item_name: string;
  quantity: number;
};

export type Delivery = {
  id: number;
  delivery_no: string;
  order_id: number;
  order_no: string;
  customer_name: string;
  delivery_date: string;
  notes: string | null;
  total_quantity: number;
  lines: DeliveryLine[];
};

export type MonthlyPoint = {
  year_month: string;
  actual: number;
  forecast: number;
};

export type SalesTrendPoint = {
  year_month: string;
  total: number;
};

export type SalesFiscalResponse = {
  fiscal_year: number;
  months: SalesTrendPoint[];
  customers: TopCustomerPoint[];
  monthly_by_customer: Array<{
    year_month: string;
    customer_name: string;
    total: number;
  }>;
};

export type TopCustomerPoint = {
  customer_name: string;
  total: number;
  share: number;
};

export type ProductSharePoint = {
  item_name: string;
  quantity: number;
  total: number;
};

export type BacklogCustomerPoint = {
  customer_name: string;
  order_count: number;
  remaining_quantity: number;
  remaining_amount: number;
};

export type QuoteMonthlyPoint = {
  year_month: string;
  source: string;
  count: number;
  total: number;
  accepted: number;
  rejected: number;
  on_hold: number;
};

export type GanttPoint = {
  order_no: string;
  customer_name: string;
  project_name: string | null;
  order_date: string;
  start_date: string;
  due_date: string | null;
  status: string;
  total_amount: number;
};

export type OrderScalePoint = {
  customer_name: string;
  order_count: number;
  quantity: number;
  total_amount: number;
};

export type SalesYearCustomerPoint = {
  year: number;
  customer_name: string;
  total: number;
};

export type TrendPoint = {
  year: number;
  total: number;
};

export type CustomerTrendSeries = {
  key: string;
  label: string;
  points: TrendPoint[];
};

export type ForecastCustomerPoint = {
  year_month: string;
  customer_name: string;
  total: number;
};

export type QuoteJudgmentPoint = {
  year: number;
  judgment: string;
  count: number;
  total: number;
};

export type QuoteMachinePoint = {
  machine: string;
  count: number;
  accepted_count: number;
  total: number;
  accepted_total: number;
};

export type QuoteSoftwarePoint = {
  software: string;
  count: number;
  accepted_total: number;
};

export type QuoteJudgmentSharePoint = {
  judgment: string;
  count: number;
  total: number;
};

export type QuoteMonthlyStatusPoint = {
  year_month: string;
  accepted: number;
  urgent: number;
  rejected: number;
  on_hold: number;
  accepted_total: number;
  rejected_total: number;
};

export type QuotePricePoint = {
  year_month: string;
  average_amount: number;
  average_charge: number;
  count: number;
};

export type NotationIssue = {
  kind: string;
  name: string;
  count: number;
};

export type QuoteOriginPoint = {
  period: string;
  origin: string;
  count: number;
  total: number;
};

export type Analytics = {
  sales_trend: SalesTrendPoint[];
  top_customers: TopCustomerPoint[];
  product_share: ProductSharePoint[];
  giyatech_items: ProductSharePoint[];
  backlog_by_customer: BacklogCustomerPoint[];
  quote_monthly: QuoteMonthlyPoint[];
  gantt: GanttPoint[];
  notation_issues: NotationIssue[];
  order_scale: OrderScalePoint[];
  sales_by_year_customer: SalesYearCustomerPoint[];
  customer_trends: CustomerTrendSeries[];
  forecast_by_customer: ForecastCustomerPoint[];
  quote_by_year_judgment: QuoteJudgmentPoint[];
  quote_by_machine: QuoteMachinePoint[];
  quote_by_software: QuoteSoftwarePoint[];
  quote_judgment_share: QuoteJudgmentSharePoint[];
  quote_l_monthly: QuoteMonthlyStatusPoint[];
  quote_l_price_trend: QuotePricePoint[];
  quote_origin_monthly: QuoteOriginPoint[];
  quote_origin_yearly: QuoteOriginPoint[];
  sales_origin_monthly: QuoteOriginPoint[];
  sales_origin_yearly: QuoteOriginPoint[];
  totals: Record<string, number>;
};

export type SalesRecord = {
  id: number;
  source_name: string | null;
  check_flag: string | null;
  customer_code: string | null;
  customer_name: string | null;
  sales_month: string | null;
  completion_date: string | null;
  item_name: string | null;
  quantity: number;
  unit: string;
  unit_price: number;
  total: number;
  applied: string | null;
  notes: string | null;
  customer_order_no: string | null;
  process_type: string | null;
  setup_hours: number | null;
  work_hours: number | null;
  actual: number | null;
  balance: number | null;
  claw_3_4: string | null;
  claw_3_5: string | null;
  closing_day: string | null;
  delivery_line_id: number | null;
  invoice_id: number | null;
  is_invoiced: boolean;
  quote_id: number | null;
};

// ---------------------------------------------------------------- 見積→受注台帳/納品台帳 転記

export type QuoteTransfer = {
  kind: "order" | "sales";
  id: number;
  label: string;
  // Tied to a row entered by hand instead of transferred: undoing only unties it.
  linked: boolean;
};

/** An accepted quote not transferred yet, offered when a 受注 or 納品 is entered by hand. */
export type QuoteMatch = {
  id: number;
  quote_no: string;
  quote_date: string;
  project_name: string | null;
  judgment: string | null;
  quantity: number | null;
  total_amount: number;
  piece_price: number | null;
};

export type TransferUndo = { message: string };

/** A row entered by hand that a quote being transferred may be the same as. */
export type TransferRow = {
  kind: "order" | "sales";
  id: number;
  label: string;
  day: string | null;
  quantity: number;
  amount: number;
};

export type SalesPage = {
  total: number;
  total_amount: number;
  page: number;
  page_size: number;
  items: SalesRecord[];
  monthly_totals: SalesTrendPoint[];
};

// ---------------------------------------------------------------- AI見積支援

export type AiStatus = {
  enabled: boolean;
  model: string;
  max_upload_mb: number;
  month_runs: number;
  month_cost_usd: number;
};

export type AiCandidateType = "見積" | "納品実績" | "品名マスタ" | "過去図面";

export type AiCandidate = {
  key: string;
  type: AiCandidateType;
  title: string;
  customer: string | null;
  date: string | null;
  score: number;
  match: string;
  quote_no?: string;
  origin?: string | null;
  judgment?: string | null;
  quantity?: number | null;
  charge?: number | null;
  amount?: number | null;
  unit_price?: number | null;
  conditions?: string | null;
  process_type?: string | null;
  hours?: string | null;
  dims?: string | null;
  material?: string | null;
  order_count?: number | null;
  total_quantity?: number | null;
  remarks?: string | null;
  shape?: string | null;
  part_type?: string | null;
  file_name?: string | null;
  linked_quote?: string | null;
  price_note?: string | null;
};

export type AiDrawingPart = {
  title: string;
  drawing_no: string;
  part_type: string;
  shape_summary: string;
  material: string;
  heat_treatment: string;
  material_form: string;
  outer_diameter_mm: number | null;
  inner_diameter_mm: number | null;
  length_mm: number | null;
  rim_thickness_mm: number | null;
  min_wall_thickness_mm: number | null;
  weight_kg: number | null;
  tightest_tolerance: string;
  surface_roughness: string;
  machining_features: string[];
  notes: string;
};

export type AiExtraction = {
  document_type?: string;
  readability?: string;
  customer_hint?: string;
  parts?: AiDrawingPart[];
  overall_notes?: string;
};

export type AiEstimateRow = {
  process: string;
  sub: string;
  name: string;
  setup_h: number;
  program_h: number;
  post_h: number;
  first_check_h: number;
  processing_h: number;
  basis: string;
};

export type AiEstimate = {
  project_name: string;
  summary: string;
  conditions: {
    material: string;
    size: string;
    machine: string;
    chuck: string;
    business_model: string;
    difficulty: string;
    due: string;
    busy: string;
    track_record: string;
    base_charge: number;
    p_value: number;
  };
  process_rows: AiEstimateRow[];
  price: { unit_low: number; unit_mid: number; unit_high: number; basis: string };
  references: Array<{ key: string; reason: string }>;
  reasoning: string[];
  risks: string[];
  confidence: "高" | "中" | "低";
  calc: {
    quantity: number;
    time_charge: number;
    total_hours: number;
    amount: number;
    unit_price: number;
    total: number;
  };
  created_at: string;
};

export type AiDrawingSummary = {
  id: number;
  kind: "analysis" | "library";
  created_at: string | null;
  file_name: string;
  media_type: string;
  file_size: number;
  part_index: number;
  source_page: number | null;
  customer_id: number | null;
  customer_name: string | null;
  quantity: number | null;
  user_notes: string | null;
  title: string | null;
  drawing_no: string | null;
  part_type: string | null;
  shape_summary: string | null;
  material: string | null;
  outer_diameter: number | null;
  inner_diameter: number | null;
  overall_length: number | null;
  rim_thickness: number | null;
  weight: number | null;
  quote_id: number | null;
  quote_no: string | null;
  item_id: number | null;
  item_name: string | null;
  price_note: string | null;
  model: string | null;
  has_estimate: boolean;
  estimate_unit_mid: number | null;
  cost_usd: number;
};

export type AiDrawingDetail = AiDrawingSummary & {
  extraction: AiExtraction;
  candidates: AiCandidate[];
  estimate: AiEstimate | null;
};

export type AiLibraryResult = {
  page: number | null;
  page_count: number;
  already_registered: boolean;
  created: AiDrawingSummary[];
};

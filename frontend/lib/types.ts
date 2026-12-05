export type User = {
  id: number;
  email: string;
  name: string;
  role: string;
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
  created_at: string;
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

export type PriceListRow = {
  item_name: string;
  drawing_no: string | null;
  quantity: number;
  unit_price: number;
  last_delivery_date: string | null;
  delivery_count: number;
  outer_diameter: number | null;
  inner_diameter: number | null;
  total_length: number | null;
  rim_thickness: number | null;
  weight_kg: number | null;
  material: string | null;
  heat_treatment: string | null;
  notes: string | null;
};

export type PriceListResponse = {
  customer_name: string;
  rows: PriceListRow[];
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
};

export type SalesPage = {
  total: number;
  total_amount: number;
  page: number;
  page_size: number;
  items: SalesRecord[];
  monthly_totals: SalesTrendPoint[];
};

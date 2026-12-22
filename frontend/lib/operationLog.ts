// Shared by 操作ログ and the notification bell, so both describe an operation the same way.

export const ACTION_LABELS: Record<string, string> = {
  create_quote: "見積作成",
  update_quote: "見積更新",
  delete_quote: "見積削除",
  convert_quote_to_order: "見積→受注転記",
  create_order: "受注作成",
  update_order: "受注更新",
  delete_order: "受注削除",
  create_delivery: "納品作成",
  delete_delivery: "納品削除",
  create_invoice: "請求書作成",
  update_invoice: "請求書更新",
  delete_invoice: "請求書削除",
  create_sales: "売上登録",
  update_sales: "売上更新",
  delete_sales: "売上削除",
  ai_analyze: "AI図面解析",
  ai_estimate: "AI見積作成",
  data_import: "データ取込",
  create_user: "ユーザー作成",
  update_user: "ユーザー更新",
  reset_password: "パスワードリセット",
  change_password: "パスワード変更",
  update_avatar: "プロフィール画像変更",
};

export const TARGET_ROUTES: Record<string, string> = {
  quote: "/quotes",
  order: "/orders",
  delivery: "/deliveries",
  invoice: "/invoices",
  sales: "/sales",
  ai_drawing: "/quotes",
};

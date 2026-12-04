"use client";

import ReportView, { CONSOLIDATED_TABS } from "@/components/ReportView";

export default function ConsolidatedPage() {
  return (
    <ReportView
      tabs={CONSOLIDATED_TABS}
      title="全年度台帳"
      subtitle="過去のデータベースを統合し、年度ごと（5月〜翌4月）の売上・顧客・品名の傾向を確認できます。"
    />
  );
}

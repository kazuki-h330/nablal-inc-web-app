"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function ReportsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace(`/consolidated${window.location.search}`);
  }, [router]);

  return (
    <div className="card">
      <div className="card-body">全年度台帳を開いています...</div>
    </div>
  );
}

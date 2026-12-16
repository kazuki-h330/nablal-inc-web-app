"use client";

import { yen } from "@/lib/format";
import type { AiCandidate } from "@/lib/types";

const TYPE_BADGE: Record<string, string> = {
  見積: "badge-open",
  納品実績: "badge-done",
  品名マスタ: "badge-progress",
  過去図面: "badge-cancel",
};

function priceLines(candidate: AiCandidate): string[] {
  const lines: string[] = [];
  if (candidate.unit_price) lines.push(`単価 ${yen(candidate.unit_price)}`);
  if (candidate.amount && candidate.amount !== candidate.unit_price) lines.push(`合計 ${yen(candidate.amount)}`);
  if (candidate.quantity) lines.push(`数量 ${candidate.quantity.toLocaleString("ja-JP")}`);
  if (candidate.charge) lines.push(`チャージ ${yen(candidate.charge)}/h`);
  if (candidate.order_count) lines.push(`受注 ${candidate.order_count}回`);
  if (candidate.linked_quote) lines.push(`見積 ${candidate.linked_quote}`);
  if (candidate.price_note) lines.push(candidate.price_note);
  return lines;
}

function detailLines(candidate: AiCandidate): string[] {
  return [
    candidate.quote_no && candidate.type === "見積" ? candidate.quote_no : null,
    candidate.judgment ? `判定: ${candidate.judgment}` : null,
    candidate.dims || null,
    candidate.material || null,
    candidate.conditions || null,
    candidate.process_type || null,
    candidate.hours || null,
    candidate.shape || null,
    candidate.remarks || null,
  ].filter((line): line is string => Boolean(line));
}

export default function AiCandidateTable({
  candidates,
  referenced,
}: {
  candidates: AiCandidate[];
  referenced?: Map<string, string>;
}) {
  if (candidates.length === 0) {
    return (
      <div className="empty">
        <div className="empty-title">似ている過去データが見つかりませんでした</div>
        <div>図番・寸法・材質を修正して再検索するか、過去図面ライブラリに図面を登録してください。</div>
      </div>
    );
  }

  return (
    <div className="ai-table-scroll">
      <table className="ai-candidate-table">
        <thead>
          <tr>
            <th>一致度</th>
            <th>種別</th>
            <th>件名・品名</th>
            <th>顧客</th>
            <th>時期</th>
            <th>価格・実績</th>
            <th>内容</th>
            <th>一致した理由</th>
          </tr>
        </thead>
        <tbody>
          {candidates.map((candidate) => {
            const reason = referenced?.get(candidate.key);
            return (
              <tr key={candidate.key} className={reason ? "ai-referenced" : undefined}>
                <td>
                  <span className={`ai-score${candidate.score >= 85 ? " high" : ""}`}>{candidate.score}</span>
                </td>
                <td>
                  <span className={`badge ${TYPE_BADGE[candidate.type] ?? "badge-cancel"}`}>{candidate.type}</span>
                  {reason ? <div className="ai-ref-flag">AIが参照</div> : null}
                </td>
                <td className="ai-cell-title">{candidate.title || "—"}</td>
                <td className="ai-cell-customer">{candidate.customer || "—"}</td>
                <td className="mono ai-cell-date">{candidate.date || "—"}</td>
                <td className="ai-cell-lines">
                  {priceLines(candidate).map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                </td>
                <td className="ai-cell-lines ai-cell-detail">
                  {detailLines(candidate).map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                </td>
                <td className="ai-cell-match">
                  {candidate.match}
                  {reason ? <div className="ai-ref-reason">AI: {reason}</div> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

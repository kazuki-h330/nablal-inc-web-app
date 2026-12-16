"use client";

import { yen } from "@/lib/format";
import { formatDateTime } from "@/lib/aiQuote";
import type { AiCandidate, AiEstimate } from "@/lib/types";

const CONFIDENCE_BADGE: Record<string, string> = {
  高: "badge-done",
  中: "badge-progress",
  低: "badge-danger",
};

function hours(value: number): string {
  return Number(value || 0).toLocaleString("ja-JP", { maximumFractionDigits: 2 });
}

export default function AiEstimateView({
  estimate,
  candidates,
}: {
  estimate: AiEstimate;
  candidates: AiCandidate[];
}) {
  const byKey = new Map(candidates.map((candidate) => [candidate.key, candidate]));
  const c = estimate.conditions;
  const conditionList: Array<[string, string]> = [
    ["材質", c.material],
    ["サイズ", c.size],
    ["機械", c.machine],
    ["チャック", c.chuck],
    ["ビジネスモデル", c.business_model],
    ["難易度", c.difficulty],
    ["納期", c.due],
    ["繁忙", c.busy],
    ["実績", c.track_record],
    ["ベース料金", yen(c.base_charge)],
    ["P値", String(c.p_value)],
  ];

  return (
    <div className="ai-estimate">
      <div className="ai-estimate-head">
        <div>
          <div className="ai-estimate-name">{estimate.project_name}</div>
          <div className="ai-muted-small">作成 {formatDateTime(estimate.created_at)}</div>
        </div>
        <span className={`badge ${CONFIDENCE_BADGE[estimate.confidence] ?? "badge-cancel"}`}>
          確度 {estimate.confidence}
        </span>
      </div>
      <p className="ai-estimate-summary">{estimate.summary}</p>

      <div className="ai-price-grid">
        <div className="ai-price">
          <div className="ai-price-label">単価 下限</div>
          <div className="ai-price-value">{yen(estimate.price.unit_low)}</div>
        </div>
        <div className="ai-price ai-price-main">
          <div className="ai-price-label">推奨単価（過去実績から）</div>
          <div className="ai-price-value">{yen(estimate.price.unit_mid)}</div>
        </div>
        <div className="ai-price">
          <div className="ai-price-label">単価 上限</div>
          <div className="ai-price-value">{yen(estimate.price.unit_high)}</div>
        </div>
        <div className="ai-price ai-price-calc">
          <div className="ai-price-label">L加工計算機での単価</div>
          <div className="ai-price-value">{yen(estimate.calc.unit_price)}</div>
          <div className="ai-muted-small">
            {yen(estimate.calc.time_charge)}/h × {hours(estimate.calc.total_hours)}h ÷ {estimate.calc.quantity}個
          </div>
        </div>
      </div>
      <p className="ai-basis">
        <strong>価格の根拠：</strong>
        {estimate.price.basis}
      </p>

      <h4 className="ai-subhead">見積条件の案</h4>
      <div className="ai-condition-list">
        {conditionList.map(([label, value]) => (
          <div key={label} className="ai-condition">
            <span className="ai-fact-label">{label}</span>
            <span className="ai-fact-value">{value}</span>
          </div>
        ))}
      </div>

      <h4 className="ai-subhead">工程と時間の案</h4>
      <div className="ai-table-scroll">
        <table className="ai-process-table">
          <thead>
            <tr>
              <th>工程</th>
              <th>内容</th>
              <th className="num">前段取 h</th>
              <th className="num">プログラム h</th>
              <th className="num">後段取 h</th>
              <th className="num">初品 h</th>
              <th className="num">加工 h/個</th>
              <th>根拠</th>
            </tr>
          </thead>
          <tbody>
            {estimate.process_rows.map((row, index) => (
              <tr key={`${row.process}-${row.sub}-${index}`}>
                <td className="mono">
                  {row.process}
                  {row.sub ? `-${row.sub}` : ""}
                </td>
                <td>{row.name}</td>
                <td className="num">{hours(row.setup_h)}</td>
                <td className="num">{hours(row.program_h)}</td>
                <td className="num">{hours(row.post_h)}</td>
                <td className="num">{hours(row.first_check_h)}</td>
                <td className="num">{hours(row.processing_h)}</td>
                <td className="ai-cell-detail">{row.basis}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="ai-two-col">
        <div>
          <h4 className="ai-subhead">判断の根拠</h4>
          <ul className="ai-list">
            {estimate.reasoning.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="ai-subhead">確認が必要な点</h4>
          {estimate.risks.length ? (
            <ul className="ai-list ai-risks">
              {estimate.risks.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="ai-muted-small">特になし</p>
          )}
        </div>
      </div>

      {estimate.references.length ? (
        <>
          <h4 className="ai-subhead">参考にした過去データ</h4>
          <ul className="ai-list">
            {estimate.references.map((reference) => {
              const candidate = byKey.get(reference.key);
              return (
                <li key={reference.key}>
                  <strong>
                    {candidate ? `${candidate.type}「${candidate.title}」` : reference.key}
                  </strong>
                  {candidate?.date ? `（${candidate.date}）` : ""}：{reference.reason}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}

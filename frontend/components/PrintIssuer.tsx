export default function PrintIssuer({
  issueDate,
  dateLabel = "発行日",
  showBank = false,
}: {
  issueDate?: string;
  dateLabel?: string;
  showBank?: boolean;
}) {
  return (
    <div className="invoice-issuer">
      {issueDate ? <div className="invoice-issue-date">{dateLabel}　{issueDate}</div> : null}
      <img className="invoice-logo" src="/nablal-logo.png" alt="Nablal" />
      <div className="invoice-issuer-body">
        <div className="invoice-issuer-text">
          <div className="invoice-issuer-name">有限会社 Nablal</div>
          <div>〒679-4204 兵庫県姫路市林田町上構333-3</div>
          <div className="invoice-issuer-contact">
            <span>TEL：</span>
            <span>079-261-2947</span>
          </div>
          <div className="invoice-issuer-contact">
            <span>FAX：</span>
            <span>079-261-3008</span>
          </div>
          <div className="invoice-issuer-contact">
            <span>E-Mail：</span>
            <span>info@nablal.com</span>
          </div>
        </div>
        <img className="invoice-seal" src="/nablal-seal.png" alt="" />
      </div>
      {showBank ? (
        <div className="invoice-bank-block">
          <div className="invoice-bank-title">振込先</div>
          <div className="invoice-bank">西兵庫信用金庫 林田支店 普通 0124254</div>
          <div className="invoice-bank">姫路信用金庫 龍野支店 普通 0376412</div>
        </div>
      ) : null}
    </div>
  );
}

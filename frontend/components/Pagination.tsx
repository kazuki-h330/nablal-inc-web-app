type PaginationProps = {
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
};

export default function Pagination({ page, total, pageSize, onPageChange }: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pages: Array<number | "ellipsis"> = [];

  if (totalPages <= 7) {
    for (let index = 1; index <= totalPages; index += 1) pages.push(index);
  } else {
    const start = Math.max(2, Math.min(page - 2, totalPages - 5));
    const end = Math.min(totalPages - 1, start + 4);
    pages.push(1);
    if (start > 2) pages.push("ellipsis");
    for (let index = start; index <= end; index += 1) pages.push(index);
    if (end < totalPages - 1) pages.push("ellipsis");
    pages.push(totalPages);
  }

  return (
    <div className="pagination">
      <span className="small muted">
        全 {total.toLocaleString("ja-JP")} 件 / {page} / {totalPages} ページ
      </span>
      {totalPages > 1 ? (
        <div className="pagination-buttons">
          <button
            className="btn btn-secondary btn-sm"
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
          >
            前へ
          </button>
          {pages.map((item, index) =>
            item === "ellipsis" ? (
              <span className="pagination-ellipsis" key={`ellipsis-${index}`}>
                …
              </span>
            ) : (
              <button
                className={`btn btn-sm pagination-page${
                  item === page ? " btn-primary active" : " btn-secondary"
                }`}
                type="button"
                key={item}
                aria-current={item === page ? "page" : undefined}
                onClick={() => onPageChange(item)}
              >
                {item}
              </button>
            ),
          )}
          <button
            className="btn btn-secondary btn-sm"
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          >
            次へ
          </button>
        </div>
      ) : null}
    </div>
  );
}

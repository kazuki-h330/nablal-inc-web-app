import { yen } from "@/lib/format";

type BarItem = {
  label: string;
  value: number;
  hint?: string;
  color?: string;
};

type BarListProps = {
  items: BarItem[];
  formatValue?: (value: number) => string;
  onSelect?: (label: string) => void;
};

export default function BarList({ items, formatValue = yen, onSelect }: BarListProps) {
  const peak = Math.max(1, ...items.map((item) => item.value));

  return (
    <div className="bar-list">
      {items.map((item) => (
        <div
          className={`bar-row${onSelect ? " bar-row-clickable" : ""}`}
          key={item.label}
          role={onSelect ? "button" : undefined}
          tabIndex={onSelect ? 0 : undefined}
          onClick={onSelect ? () => onSelect(item.label) : undefined}
          onKeyDown={
            onSelect
              ? (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(item.label);
                  }
                }
              : undefined
          }
        >
          <div className="bar-label" title={item.label}>
            {item.label}
          </div>
          <div className="bar-track">
            <div
              className="bar-fill"
              style={{
                width: `${Math.max(2, (item.value / peak) * 100)}%`,
                background: item.color,
              }}
            />
          </div>
          <div className="bar-value">
            {formatValue(item.value)}
            {item.hint ? <span className="bar-hint">{item.hint}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

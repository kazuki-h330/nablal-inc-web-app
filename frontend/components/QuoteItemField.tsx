"use client";

import type { ItemOption } from "@/lib/itemOptions";
import type { Item } from "@/lib/types";

/**
 * The 案件名（品名） of a 見積 form. It offers the customer's 品名マスタ spellings (so a quote
 * uses the same spelling as the ledgers) and, for a name not there yet, a box to add it to
 * 品名マスタ on save (client request 2026-12-26). The form does the saving.
 */
export default function QuoteItemField({
  id,
  className = "field",
  label,
  placeholder,
  value,
  onChange,
  customerId,
  options,
  matched,
  group,
  register,
  onRegisterChange,
}: {
  id: string;
  className?: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  customerId: number;
  /** The customer's 品名 (customerItemOptions). */
  options: ItemOption[];
  /** The option the typed name is (same spelling, ignoring spaces, width and case). */
  matched: ItemOption | null;
  /** The entry a new 「…_L3」 will join, for the hint. */
  group: Item | null;
  register: boolean;
  onRegisterChange: (value: boolean) => void;
}) {
  const listId = `${id}-items`;
  const typed = value.trim();
  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        list={customerId ? listId : undefined}
        autoComplete="off"
        required
      />
      {customerId ? (
        <datalist id={listId}>
          {options.map((option) => (
            <option key={option.name} value={option.name} />
          ))}
        </datalist>
      ) : null}
      {!customerId ? (
        <span className="hint">顧客を選ぶと、その顧客の品名マスタから選べます。</span>
      ) : !typed ? (
        <span className="hint">入力すると、この顧客の品名マスタの品名が候補に出ます。</span>
      ) : matched ? (
        <span className="hint">
          品名マスタの品名です{matched.name !== typed ? `（「${matched.name}」で保存します）` : ""}。
        </span>
      ) : (
        <>
          <label className="check-line" htmlFor={`${id}-register`}>
            <input
              id={`${id}-register`}
              type="checkbox"
              checked={register}
              onChange={(event) => onRegisterChange(event.target.checked)}
            />
            品名マスタに新しい品名として登録する
          </label>
          <span className="hint">
            {group
              ? `この顧客の品名マスタにまだありません。登録すると「${group.name}」の工程として追加され、受注台帳・納品台帳で選べるようになります。`
              : "この顧客の品名マスタにまだありません。登録すると、受注台帳・納品台帳で選べるようになります。"}
          </span>
        </>
      )}
    </div>
  );
}

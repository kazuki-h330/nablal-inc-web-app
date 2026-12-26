"use client";

import { useCallback, useEffect, useState } from "react";

import { apiFetch } from "./api";
import type { Item } from "./types";

/** 品名マスタ, loaded when a form opens (the 見積 forms offer the customer's 品名 from it). */
export function useItemList(enabled: boolean): { items: Item[]; reload: () => Promise<Item[]> } {
  const [items, setItems] = useState<Item[]>([]);
  const reload = useCallback(async () => {
    const list = await apiFetch<Item[]>("/items").catch(() => [] as Item[]);
    setItems(list);
    return list;
  }, []);
  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);
  return { items, reload };
}

// Сравнение товаров: список живёт в браузере покупателя (localStorage), вход не нужен.
import { useSyncExternalStore } from "react";

import type { ProductDetail } from "./types";

export const COMPARE_MAX = 4;
const KEY = "compare";
const EVENT = "compare-change";
const EMPTY: string[] = [];

let cache: { raw: string | null; list: string[] } = { raw: null, list: EMPTY };

/** Только адреса товаров, без повторов, не больше COMPARE_MAX — что бы ни лежало в хранилище */
export function cleanSlugs(value: unknown): string[] {
  if (!Array.isArray(value)) return EMPTY;
  return [...new Set(value.filter((s): s is string => typeof s === "string" && /^[\w-]{1,255}$/.test(s)))].slice(0, COMPARE_MAX);
}

function read(): string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
    // тот же массив, пока ничего не изменилось: useSyncExternalStore сравнивает по ссылке
    if (raw !== cache.raw) cache = { raw, list: raw ? cleanSlugs(JSON.parse(raw)) : EMPTY };
  } catch {
    cache = { raw, list: EMPTY }; // хранилище закрыто (приватный режим) или испорчено
  }
  return cache.list;
}

export function setCompare(list: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(cleanSlugs(list)));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Добавить или убрать. → false, если места больше нет */
export function toggleCompare(slug: string): boolean {
  const list = read();
  if (list.includes(slug)) setCompare(list.filter((s) => s !== slug));
  else if (list.length >= COMPARE_MAX) return false;
  else setCompare([...list, slug]);
  return true;
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange); // изменили в другой вкладке
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useCompare(): string[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function compareHref(slugs: string[]): string {
  return slugs.length ? `/compare?p=${slugs.join(",")}` : "/compare";
}

export interface CompareRow {
  name: string;
  values: string[];
  /** у всех товаров одинаково */
  same: boolean;
}

/** Характеристики строками: сначала те, что есть у большинства товаров; пустые клетки — «» */
export function compareRows(products: ProductDetail[], labels: { brand: string }): CompareRow[] {
  const sheets = products.map((p) => {
    const v = p.variants[0];
    const sheet = new Map<string, string>();
    if (v?.brand?.name) sheet.set(labels.brand, v.brand.name);
    for (const [name, value] of Object.entries(v?.attributes ?? {})) {
      if (value !== null && value !== "" && !sheet.has(name)) sheet.set(name, String(value));
    }
    return sheet;
  });
  const names = [...new Set(sheets.flatMap((s) => [...s.keys()]))];
  const filled = (name: string) => sheets.filter((s) => s.has(name)).length;
  return names
    .map((name, i) => ({ name, i, n: filled(name) }))
    .sort((a, b) => Number(b.name === labels.brand) - Number(a.name === labels.brand) || b.n - a.n || a.i - b.i)
    .map(({ name }) => {
      const values = sheets.map((s) => s.get(name) ?? "");
      return { name, values, same: values.every((v) => v.trim().toLowerCase() === values[0].trim().toLowerCase()) };
    });
}

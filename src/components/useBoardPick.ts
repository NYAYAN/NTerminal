import { useState } from "react";

import { isMac } from "../lib/platform";

/** Birden çok satır seçtiren tuş: Ctrl (macOS'ta ⌘) ya da Shift. */
export const isPicking = (e: React.MouseEvent) => (isMac() ? e.metaKey : e.ctrlKey) || e.shiftKey;

/**
 * "Tüm sessionlar"da seçili satırlar. Tek tık birini, Ctrl/⌘ tek tek, Shift
 * aralığı seçiyor.
 *
 * Satır kendini `data-row` (yeri), `data-key` (session ya da klasör) ve
 * `data-scope` ile tanıtıyor. Birlikte ancak aynı `scope`takiler seçiliyor:
 * session yalnızca kendi klasöründe taşınabiliyor.
 */
export function useBoardPick() {
  const [picked, setPicked] = useState<{
    scope: string;
    /** Satır → anahtarı; aynı session iki satırda durabiliyor. */
    rows: Map<string, string>;
    anchor: string;
  } | null>(null);

  const has = (row: string) => !!picked?.rows.has(row);

  const only = (el: HTMLElement) => {
    const { row = "", key = "", scope = "" } = el.dataset;
    setPicked({ scope, rows: new Map([[row, key]]), anchor: row });
  };

  const click = (e: React.MouseEvent<HTMLElement>) => {
    const { row = "", key = "", scope = "" } = e.currentTarget.dataset;
    if (!isPicking(e) || picked?.scope !== scope) return only(e.currentTarget);
    if (!e.shiftKey) {
      const rows = new Map(picked.rows);
      if (!rows.delete(row)) rows.set(row, key);
      setPicked(rows.size > 0 ? { scope, rows, anchor: row } : null);
      return;
    }
    // Aralık ekranda görünen sıradan: kapalı grubun satırları girmiyor.
    const panel = e.currentTarget.closest(".board");
    const shown = [...(panel?.querySelectorAll<HTMLElement>("[data-row]") ?? [])]
      .map((el) => el.dataset)
      .filter((item) => item.scope === scope);
    const ends = [picked.anchor, row].map((id) => shown.findIndex((item) => item.row === id));
    if (ends.includes(-1)) return;
    const range = shown.slice(Math.min(...ends), Math.max(...ends) + 1);
    setPicked({
      scope,
      rows: new Map(range.map((item) => [item.row ?? "", item.key ?? ""])),
      anchor: picked.anchor,
    });
  };

  return {
    has,
    only,
    click,
    clear: () => setPicked(null),
    /** Seçilenlerin `scope`u ve sayısı; iki satırdaki aynı session bir sayılıyor. */
    scope: picked?.scope,
    count: new Set(picked?.rows.values()).size,
    /** Seçili tek session'ın anahtarı; seçim yoksa, çoksa ya da klasörse null. */
    session: (() => {
      const keys = new Set(picked?.rows.values());
      return picked?.scope !== "folders" && keys.size === 1 ? [...keys][0] : null;
    })(),
    /** Satırla birlikte işlem görecekler: seçiliyse bütün seçim, değilse yalnızca o. */
    keysWith: (row: string, key: string): string[] =>
      picked && has(row) ? [...new Set(picked.rows.values())] : [key],
  };
}

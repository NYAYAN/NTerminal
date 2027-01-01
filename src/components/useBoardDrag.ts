import { useMemo, useRef, useState } from "react";

import type { AgentMeta } from "../lib/agentMeta";
import {
  buildBoard,
  dropOnBoard,
  type BoardDrag,
  type BoardDrop,
  type BoardFolderView,
} from "../lib/sessionBoard";
import type { AgentSession } from "../types";

/** Ana grup başlığının "önüne" sayılan üst kenarı (px); kalanı "içine". */
const EDGE = 6;
/** Session grubunun "önüne" ve "arkasına" sayılan kenarları: 25px'lik başlığın üçte biri. */
const GROUP_EDGE = 8;

/** Bir session grubuna bırakılan grup kenarlarda yanına, ortada altına. */
export function groupDropAt(e: React.DragEvent): BoardDrop["where"] {
  const { top, bottom } = e.currentTarget.getBoundingClientRect();
  if (e.clientY < top + GROUP_EDGE) return "before";
  return e.clientY > bottom - GROUP_EDGE ? "after" : "into";
}

/**
 * "Tüm sessionlar"da sürükle-bırak. İSTEK: "Sürükle bırak yapabilmeliyiz …
 * ana grup oluşturup bir kaç grubu altına taşıyabilmeliyim."
 *
 * Hedefi satır değil BÖLÜM belirliyor: klasör sürüklenirken imleç bir klasörün
 * session'ının üstündeyse hedef o klasör. Olay içten dışa çıkıyor, ilk ilgilenen
 * bölüm alıyor; hiçbiri almazsa oraya bırakılamıyor.
 */
export function useBoardDrag(
  sessions: readonly AgentSession[],
  meta: AgentMeta,
  query: string,
  arrange: (change: (meta: AgentMeta) => AgentMeta) => void,
  activity: AgentSession["activity"] = null,
) {
  const [drag, setDrag] = useState<(BoardDrag & { held: readonly AgentSession[] }) | null>(null);
  const [drop, setDrop] = useState<BoardDrop | null>(null);
  const ghost = useRef<HTMLDivElement>(null);

  // Sürerken liste bekletiliyor: 20 sn'lik tazeleme tutulan satırı kaldırırsa
  // tarayıcı sürüklemeyi yarıda bırakıyor.
  const listed = drag?.held ?? sessions;
  const view = useMemo(
    () => buildBoard(listed, meta, query, activity),
    [listed, meta, query, activity],
  );

  const apply = (m: AgentMeta) => (drag && drop ? dropOnBoard(m, view, drag, drop) : m);
  // Bırakınca bir şey değişmeyecekse işaret yok.
  const shown = apply(meta) === meta ? null : drop;

  const end = () => {
    setDrag(null);
    setDrop(null);
  };

  const aim = (e: React.DragEvent, where: BoardDrop["where"], id: string) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDrop((old) => (old?.id === id && old.where === where ? old : { where, id }));
  };

  /** Bölümün üst yarısı önü, alt yarısı arkası. */
  const beside = (e: React.DragEvent, id: string) => {
    const { top, height } = e.currentTarget.getBoundingClientRect();
    aim(e, e.clientY < top + height / 2 ? "before" : "after", id);
  };

  return {
    view,
    /** Birden çoğu sürüklenirken imlecin yanındaki yazı; panelde hazır duruyor. */
    ghost,
    isDragged: (id: string) => !!drag?.ids.includes(id),

    /** Bırakma yerinin işareti; satırları kaydırmıyor (CSS'te sözde öğe). */
    mark: (id: string) =>
      shown?.id !== id
        ? {}
        : shown.where === "into"
          ? { "data-into": "" }
          : { "data-drop": shown.where },

    /** Tutulup sürüklenen satır ya da başlık. */
    source: (what: BoardDrag, label: string) => ({
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", label);
        if (ghost.current && what.ids.length > 1) {
          e.dataTransfer.setDragImage(ghost.current, 12, 12);
        }
        // Öğenin KENDİSİNDEN dinleniyor: satır o arada kalktıysa `dragend`
        // belgeye çıkmıyor, React'in dinleyicisi onu hiç görmüyor.
        e.currentTarget.addEventListener("dragend", end, { once: true });
        setDrag({ ...what, held: sessions });
      },
    }),

    overMain: (id: string) => (e: React.DragEvent) => {
      if (drag?.kind === "main") return beside(e, id);
      if (drag?.kind !== "folder") return;
      const { top } = e.currentTarget.getBoundingClientRect();
      aim(e, e.clientY < top + EDGE ? "before" : "into", id);
    },

    overFolder: (folder: BoardFolderView) => (e: React.DragEvent) => {
      if (drag?.kind === "folder" || (drag?.kind === "main" && !folder.main)) {
        beside(e, folder.key);
      } else if (drag && drag.kind !== "main" && drag.folder === folder.key) {
        // Hepsi gruptayken "Grupsuz" çizilmiyor; gruptan (alt grubu da üstünden)
        // çıkarmanın yeri başlık.
        const head = e.target instanceof Element && e.target.closest(".board-head");
        if (head) aim(e, "into", folder.key);
      }
    },

    /** `id`: session grubu; "Grupsuz"da null, `loose` onun kimliği. */
    overGroup: (folder: BoardFolderView, id: string | null, loose: string) =>
      (e: React.DragEvent) => {
        if (drag?.folder !== folder.key) return;
        if (drag.kind === "session") aim(e, "into", id ?? loose);
        else if (id) aim(e, groupDropAt(e), id);
        else aim(e, "after", folder.groups.filter((item) => !item.parent).at(-1)!.group.id);
      },

    tree: {
      onDragOver: (e: React.DragEvent) => {
        // Listenin altındaki boşluk: en üst düzeyin sonu. Son klasör de seçiliyse
        // ötekiler onun yanına geliyor.
        const top = drag?.kind === "folder" || drag?.kind === "main";
        const last = view.nodes.filter((node) => !drag?.ids.includes(node.id)).at(-1);
        if (top && last && e.target === e.currentTarget) aim(e, "after", last.id);
        else setDrop(null);
      },
      onDragLeave: (e: React.DragEvent) => {
        // İç öğeler arasında geçerken de geliyor; `relatedTarget` WebKit'te boş.
        const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect();
        const inside =
          e.clientX > left && e.clientX < right && e.clientY > top && e.clientY < bottom;
        if (!inside) setDrop(null);
      },
      onDrop: (e: React.DragEvent) => {
        if (!drag) return;
        e.preventDefault();
        if (shown) arrange(apply);
        end();
      },
    },
  };
}

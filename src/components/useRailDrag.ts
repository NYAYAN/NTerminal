import { useRef, useState } from "react";

import { useStore } from "../store/useStore";
import type { Group, TabState } from "../types";

/** Ağaçta sürüklenen sekmenin bırakılacağı yer: grup ve o gruptaki sıra. */
type TabDrop = { groupId: string; index: number } | null;

/**
 * Grup listesinin sürükle-bırağı: Kokpit'in rayı ve Sıkı'nın ağacı. Gruplar
 * sıralanıyor, sekmeler sıra ya da grup değiştiriyor.
 *
 * İSTEK: "kokpit yapısında projeleri sürükle bırak ile yer değiştirmek önemli".
 * Bırakma yeri imlecin grupların ORTALARINA göre yerinden çıkıyor; grubun üstü
 * de aradaki boşluk da aynı yeri veriyor — çizgi boşluğa çiziliyor, bırakmak da
 * orada olabilmeli. Gruplanmamış kova sürüklenmiyor ve hep en üstte kalıyor
 * (bkz. `moveGroupTo`).
 *
 * `shown` ekrandaki gruplar, `itemSelector` listede bir grubun bütünü.
 */
export function useRailDrag(shown: Group[], itemSelector: string, onStart: () => void) {
  const groups = useStore((s) => s.groups);
  const store = useStore.getState;
  const listRef = useRef<HTMLDivElement | null>(null);
  const [dragGroupId, setDragGroupId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [dragTabId, setDragTabId] = useState<string | null>(null);
  const [tabDrop, setTabDrop] = useState<TabDrop>(null);

  const endDrag = () => {
    setDragGroupId(null);
    setDropAt(null);
    setDragTabId(null);
    setTabDrop(null);
  };

  /**
   * İmlecin bıraktığı yerin sırası: ortası imlecin altında kalan ilk grup.
   * Ağaçta grup karosuyla ve sekmeleriyle TEK parça: ortası bütününün ortası.
   */
  const dropIndexAt = (clientY: number): number => {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>(itemSelector) ?? [])];
    const below = items.findIndex((el) => {
      const rect = el.getBoundingClientRect();
      return clientY < rect.top + rect.height / 2;
    });
    const index = below === -1 ? items.length : below;
    // Kovanın önüne bırakılan grup onun arkasına düşüyor; çizgi de orada.
    return shown[0]?.ungrouped && index === 0 ? 1 : index;
  };

  /**
   * Görünen sıradaki yeri BÜTÜN listedeki yere çevirir. Süzgeç açıkken liste
   * kısa; görünen sırayla taşımak grubu gizli grupların arasında yanlış yere
   * koyardı (kenar çubuğundaki aynı gerekçe, `GroupSidebar`).
   */
  const fullIndex = (at: number): number =>
    at < shown.length
      ? groups.indexOf(shown[at])
      : groups.indexOf(shown[shown.length - 1]) + 1;

  // Bırakınca hiçbir şey değişmeyecekse çizgi yok: grubun kendi yerinin iki yanı.
  const from = dragGroupId ? shown.findIndex((g) => g.id === dragGroupId) : -1;
  const dropShown =
    dropAt !== null && from !== -1 && dropAt !== from && dropAt !== from + 1 ? dropAt : null;

  /** Sekmenin hedefini yazar; aynı yerse yeniden çizdirmiyor. */
  const aimTab = (groupId: string, index: number) =>
    setTabDrop((prev) =>
      prev && prev.groupId === groupId && prev.index === index ? prev : { groupId, index },
    );

  /** Sekme satırının üstünde: imleç üst yarıdaysa öncesine, alt yarıdaysa sonrasına. */
  const overTab = (e: React.DragEvent<HTMLElement>, groupId: string, index: number) => {
    if (!dragTabId) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    const rect = e.currentTarget.getBoundingClientRect();
    aimTab(groupId, e.clientY > rect.top + rect.height / 2 ? index + 1 : index);
  };

  /** Grubun karosu ya da "Sekme ekle" satırı: sekme o grubun sonuna. */
  const overGroupEnd = (e: React.DragEvent<HTMLElement>, group: Group) => {
    if (!dragTabId) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    aimTab(group.id, group.tabs.length);
  };

  // Sekme için de aynısı: kendi yerinin iki yanı hiçbir şey değiştirmiyor.
  const tabFrom = dragTabId
    ? groups
        .map((g) => ({ groupId: g.id, index: g.tabs.findIndex((x) => x.id === dragTabId) }))
        .find((at) => at.index !== -1)
    : undefined;
  const tabDropShown =
    tabDrop &&
    tabFrom &&
    !(
      tabDrop.groupId === tabFrom.groupId &&
      (tabDrop.index === tabFrom.index || tabDrop.index === tabFrom.index + 1)
    )
      ? tabDrop
      : null;

  const dropTab = (e: React.DragEvent) => {
    if (!dragTabId) return;
    e.preventDefault();
    e.stopPropagation();
    if (tabDropShown) store().moveTabTo(dragTabId, tabDropShown.groupId, tabDropShown.index);
    endDrag();
  };

  /** Satırdaki çizgi: hedefin önündeki satırın üstünde, sondaysa son satırın altında. */
  const tabMark = (group: Group, index: number): "before" | "after" | undefined => {
    if (tabDropShown?.groupId !== group.id) return undefined;
    if (tabDropShown.index === index) return "before";
    return tabDropShown.index === group.tabs.length && index === group.tabs.length - 1
      ? "after"
      : undefined;
  };

  const start = (e: React.DragEvent, id: string) => {
    onStart();
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  };

  /** Sekmenin grubun sonuna bırakılabildiği yer: grubun kendisi, "Sekme ekle" satırı. */
  const end = (group: Group) => ({
    onDragOver: (e: React.DragEvent<HTMLElement>) => overGroupEnd(e, group),
    onDrop: dropTab,
  });

  return {
    list: {
      ref: listRef,
      onDragOver: (e: React.DragEvent) => {
        if (!dragGroupId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const at = dropIndexAt(e.clientY);
        setDropAt((prev) => (prev === at ? prev : at));
      },
      onDrop: (e: React.DragEvent) => {
        if (!dragGroupId) return;
        e.preventDefault();
        if (dropShown !== null) store().moveGroupTo(dragGroupId, fullIndex(dropShown));
        endDrag();
      },
      onDragEnd: endDrag,
    },
    end,
    group: (group: Group) => ({
      draggable: !group.ungrouped,
      onDragStart: (e: React.DragEvent) => {
        start(e, group.id);
        setDragGroupId(group.id);
      },
      ...end(group),
    }),
    tab: (group: Group, tab: TabState, index: number) => ({
      "data-drop": tabMark(group, index),
      onDragStart: (e: React.DragEvent) => {
        start(e, tab.id);
        setDragTabId(tab.id);
      },
      onDragOver: (e: React.DragEvent<HTMLElement>) => overTab(e, group.id, index),
      onDrop: dropTab,
    }),
    dragging: (id: string) => id === dragGroupId || id === dragTabId,
    /**
     * Grubun çizgisi. Bir öğe değil, özniteliğe bağlı sözde öğe: sürüklerken
     * eklenen öğe grupları kaydırırdı (bkz. `GroupSidebar` testi).
     */
    groupMark: (index: number): "before" | "after" | undefined => {
      if (dropShown === index) return "before";
      return dropShown === shown.length && index === shown.length - 1 ? "after" : undefined;
    },
    /** Sekme bu grubun sonuna gidecek ve sekmeleri görünmüyor: işaret grubun kendisinde. */
    into: (group: Group) =>
      tabDropShown?.groupId === group.id && (group.collapsed || group.tabs.length === 0),
  };
}

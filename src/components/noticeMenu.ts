import { t } from "../lib/i18n";
import type { MsgKey } from "../lib/messages";
import { useStore } from "../store/useStore";
import type { Group, TabState } from "../types";
import type { MenuEntry } from "./ContextMenu";

/**
 * Bildirimleri aç/kapat: sekmenin ve grubun sağ tık menüsündeki satır, gruplar
 * şeridindeki zilin adı.
 *
 * Üçü de açık olmalı: zil (hepsi), grup, sekme. Üstteki kapalıyken alttaki satır
 * sönük ve nedenini söylüyor; orada açmak bildirimi geri getirmezdi.
 */
function entry(muted: boolean | undefined, off: MsgKey | null, set: (muted: boolean) => void): MenuEntry {
  return {
    kind: "item",
    label: off ? t(off) : noticesLabel(!muted),
    disabled: off !== null,
    run: () => set(!muted),
  };
}

const allOff = () => !useStore.getState().settings.behavior.notifyClaudeDone;

/** Düğmenin yapacağı iş; şu anki hâli simgesi gösteriyor. */
export const noticesLabel = (on: boolean) => t(on ? "menu.noticesOff" : "menu.noticesOn");

export const groupNotices = (group: Group) =>
  entry(group.muted, allOff() ? "menu.noticesAllOff" : null, (muted) =>
    useStore.getState().updateGroup(group.id, { muted }),
  );

export const tabNotices = (group: Group, tab: TabState) =>
  entry(
    tab.muted,
    allOff() ? "menu.noticesAllOff" : group.muted ? "menu.noticesGroupOff" : null,
    (muted) => useStore.getState().updateTab(tab.id, { muted }),
  );

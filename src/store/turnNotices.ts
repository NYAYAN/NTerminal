import { agentKey } from "../lib/agents";
import { baseName } from "../lib/format";
import { t } from "../lib/i18n";
import { api, onNoticeClick, onTurnEnded } from "../lib/ipc";
import { groupLabel, tabLabel } from "../lib/labels";
import type { Group, TabState, TurnEnded } from "../types";
import { useAgents } from "./useAgents";
import { useStore } from "./useStore";

/**
 * "Claude işini bitirdi" bildirimi ve ona tıklayınca sekmeye gitmek.
 *
 * İSTEK: "birden fazla projede claude çalıştırıyorum … bitmesini tek tek
 * tıklayarak bakıyorum … bildirim gönderelim, bildirime tıklayınca ilgili
 * session'a otomatik gitsin."
 *
 * Turun bittiğini Rust buluyor (`watch_turns`), pencereyi de o öne getiriyor.
 * Burada hangi sekmeye bakıldığı ve sekmenin adı var.
 */

/** Terminalin ekranını örten bir şey açık mı. */
function covered(): boolean {
  const { ui } = useStore.getState();
  return ui.page !== null || ui.settingsOpen || (ui.treeOpen && ui.viewerPath !== null);
}

/**
 * Kullanıcı bu sekmeyi görüyor mu. Odak şart: pencere başka bir programın
 * arkasında da "görünür" sayılıyor.
 */
function looking(tabId: string): boolean {
  if (document.hidden || !document.hasFocus() || covered()) return false;
  return useStore.getState().activeTab()?.tab.id === tabId;
}

function find(tabId: string) {
  for (const group of useStore.getState().groups) {
    const tab = group.tabs.find((item) => item.id === tabId);
    if (tab) return { tab, group };
  }
  return null;
}

/** Zil, grup ve sekme: biri kapalıysa bildirim yok. */
function silenced({ tab, group }: { tab: TabState; group: Group }): boolean {
  return !useStore.getState().settings.behavior.notifyClaudeDone || !!group.muted || !!tab.muted;
}

async function announce({ tabId, sessionId }: TurnEnded) {
  if (looking(tabId)) return;
  // Claude session'ın adını turun içinde veriyor; eldeki liste ondan eski.
  await useAgents.getState().refresh();
  const at = find(tabId);
  if (!at || silenced(at) || looking(tabId)) return;

  const { meta, scan } = useAgents.getState();
  const key = agentKey({ tool: "claude", id: sessionId });
  const session = meta.names[key] ?? scan?.sessions.find((s) => agentKey(s) === key)?.title;
  const label = tabLabel(at.tab);
  const folder = baseName(at.tab.cwd);
  // Elle ad verilmiş sekmenin projesi adından anlaşılmıyor.
  const place = [groupLabel(at.group), folder !== label && folder].filter(Boolean).join(" · ");
  const lines = [session, place].filter((line): line is string => !!line);
  await api.notifyShow(tabId, t("notify.claudeDone", { tab: label }), lines).catch(() => {});
}

/** Sekmeyi, üstünü örten ne varsa kapatarak açar. */
function show(tabId: string) {
  // Bildirim İşlem Merkezi'nde bekliyor olabilir; sekme o arada kapanmıştır.
  if (!find(tabId)) return;
  const store = useStore.getState();
  store.setUi({
    settingsOpen: false,
    paletteOpen: false,
    filePaletteOpen: false,
    dirPicker: null,
    branchPicker: null,
    ...(store.ui.viewerPath !== null && { treeOpen: false }),
  });
  store.setActiveTab(tabId);
}

export function startTurnNotices(): () => void {
  let disposed = false;
  const stops: (() => void)[] = [];
  const keep = (stop: () => void) => (disposed ? stop() : void stops.push(stop));
  void onTurnEnded((turn) => void announce(turn)).then(keep).catch(() => {});
  void onNoticeClick(show).then(keep).catch(() => {});
  return () => {
    disposed = true;
    for (const stop of stops) stop();
  };
}

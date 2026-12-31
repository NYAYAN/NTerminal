import { agentKey } from "../lib/agents";
import { baseName } from "../lib/format";
import { t } from "../lib/i18n";
import { api, onJobNotice, onNoticeClick, onTurnEnded } from "../lib/ipc";
import { noticeText } from "../lib/jobs";
import { groupLabel, tabLabel } from "../lib/labels";
import type { Group, JobNotice, TabState, TurnEnded } from "../types";
import { useAgents } from "./useAgents";
import { jobTab, showJob, useJobs } from "./useJobs";
import { useStore } from "./useStore";

/**
 * "Claude işini bitirdi" ve sıradaki işlerin bildirimleri; tıklayınca sekmeye ya
 * da işe gitmek.
 *
 * İSTEK: "birden fazla projede claude çalıştırıyorum … bitmesini tek tek
 * tıklayarak bakıyorum … bildirim gönderelim, bildirime tıklayınca ilgili
 * session'a otomatik gitsin."
 *
 * Turun bittiğini Rust buluyor (`watch_turns`), pencereyi de o öne getiriyor.
 * Burada hangi sekmeye bakıldığı ve sekmenin adı var. İşlerde de öyle: neyin
 * bildirileceğini sıra (`jobs.rs`) biliyor.
 */

/** İşin bildirim hedefi; sekmenin kimliğiyle karışmasın. */
const JOB = "job:";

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

/** İşler sayfasında ya da işin sekmesinde. */
function lookingAtJob(id: string): boolean {
  const { page, settingsOpen } = useStore.getState().ui;
  if (page === "jobs" && !settingsOpen) return !document.hidden && document.hasFocus();
  const job = useJobs.getState().view?.jobs.find((one) => one.id === id);
  const tab = job && jobTab(job);
  return !!tab && looking(tab);
}

function find(tabId: string) {
  for (const group of useStore.getState().groups) {
    const tab = group.tabs.find((item) => item.id === tabId);
    if (tab) return { tab, group };
  }
  return null;
}

/** Zil, grup ve sekme: biri kapalıysa bildirim yok. İşin sekmesi yok, grubu olabiliyor. */
function silenced({ tab, group }: { tab?: TabState; group?: Group }): boolean {
  return !useStore.getState().settings.behavior.notifyClaudeDone || !!group?.muted || !!tab?.muted;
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

async function announceJob(notice: JobNotice) {
  const { settings, groups, toast } = useStore.getState();
  const { title, lines } = noticeText(notice, groups);
  const group = groups.find(({ id }) => id === notice.groupId);
  const wanted = settings.behavior.jobNotify && !silenced({ group });
  if (wanted && !lookingAtJob(notice.jobId)) {
    await api.notifyShow(JOB + notice.jobId, title, lines).catch(() => {});
  } else if (notice.kind === "stopFailed") {
    // Ötekiler sayfada görünüyor; bu görünmüyor, iş çalışmayı sürdürüyor.
    toast(`${title}. ${lines[0]}`, "err");
  }
}

/** Sekmeyi ya da işi, üstünü örten ne varsa kapatarak açar. */
function show(target: string) {
  const job = target.startsWith(JOB) ? target.slice(JOB.length) : null;
  // Bildirim İşlem Merkezi'nde bekliyor olabilir; sekme o arada kapanmıştır.
  if (!job && !find(target)) return;
  const store = useStore.getState();
  store.setUi({
    settingsOpen: false,
    paletteOpen: false,
    filePaletteOpen: false,
    dirPicker: null,
    branchPicker: null,
    ...(store.ui.viewerPath !== null && { treeOpen: false }),
  });
  if (job) showJob(job);
  else store.setActiveTab(target);
}

export function startTurnNotices(): () => void {
  let disposed = false;
  const stops: (() => void)[] = [];
  const keep = (stop: () => void) => (disposed ? stop() : void stops.push(stop));
  void onTurnEnded((turn) => void announce(turn)).then(keep).catch(() => {});
  void onJobNotice((notice) => void announceJob(notice)).then(keep).catch(() => {});
  void onNoticeClick(show).then(keep).catch(() => {});
  return () => {
    disposed = true;
    for (const stop of stops) stop();
  };
}

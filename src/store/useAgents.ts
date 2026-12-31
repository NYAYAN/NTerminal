import { create } from "zustand";

import {
  emptyMeta,
  forgetSessions,
  linkSession,
  sanitizeMeta,
  setTool,
  type AgentMeta,
  type ReopenJob,
} from "../lib/agentMeta";
import { reopenCommand } from "../lib/agentReopen";
import {
  AGENT_TOOLS,
  agentKey,
  commandAgent,
  resumeCommand,
  type AgentCommand,
  type AgentKey,
} from "../lib/agents";
import { matchRuns, type AgentRun } from "../lib/agentSessions";
import { t, tp } from "../lib/i18n";
import { api } from "../lib/ipc";
import { opensShell } from "../lib/labels";
import type { TerminalSession } from "../terminal/TerminalSession";
import type {
  AgentOpenTool,
  AgentRunning,
  AgentScan,
  AgentSession,
  AgentTool,
  TabState,
} from "../types";
import { sessions as terminals, setBeforeUpdate, useStore, type ConfirmRequest } from "./useStore";

/**
 * "Sessions" bölümünün deposu: AI araçlarının oturumları, kullanıcının düzeni
 * ve hangi sekmede hangi oturumun açık olduğu.
 *
 * `useStore`u DİNLİYOR, onun içinde değil: komutun başlaması, bitmesi, sekmenin
 * değişmesi ve kabuğun isteme gelmesi zaten orada; terminal tarafına yeni bir
 * kanca gerekmiyor.
 */
interface AgentsState {
  meta: AgentMeta;
  /** Belge diskten okundu; okunmadan yazılmıyor (gerekçe `persistNow` içinde). */
  loaded: boolean;
  scan: AgentScan | null;
  /** Son başarılı okumanın zamanı; liste değişmese de ilerliyor. */
  refreshedAt: number;
  /** Sekme → içinde çalışan araç. */
  runs: Record<string, AgentRun>;
  /** Masaüstü uygulaması kurulu olan araçlar. */
  apps: AgentTool[];
  /** Güncellemeden sonra aracı geri açılan sekmeler: görünmeseler de başlıyorlar. */
  reopening: string[];

  /** Kullanıcının düzenini değiştirir ve kaydeder (işlevler `agentMeta.ts`). */
  changeMeta: (change: (meta: AgentMeta) => AgentMeta) => void;
  /** Oturumları diskten tazeler; söz, çağrıdan SONRA başlamış bir okumayla bitiyor. */
  refresh: () => Promise<void>;
  /** Oturumu açar: bir sekmede açıksa o sekme, değilse yeni sekmede sürdürme. */
  open: (session: AgentSession, groupId: string) => Promise<void>;
  /** Oturumu aracın masaüstü uygulamasında açar. */
  openInApp: (session: AgentSession) => Promise<void>;
  /** Yeni bir sekmede aracı baştan açar. */
  start: (tool: AgentTool, groupId: string) => void;
  /**
   * Oturumları sorup siler, silinenleri döndürür. Açık olanlar kalıyor: araç
   * yazmaya devam edip dosyayı yarım yeniden açardı.
   */
  remove: (sessions: readonly AgentSession[], ask?: Ask) => Promise<AgentKey[]>;
}

type Ask = (request: Omit<ConfirmRequest, "id">) => Promise<boolean>;

let scanning: Promise<void> | null = null;
let rescan = false;

export const useAgents = create<AgentsState>((set, get) => ({
  meta: emptyMeta(),
  loaded: false,
  scan: null,
  refreshedAt: 0,
  runs: {},
  apps: [],
  reopening: [],

  changeMeta(change) {
    const next = change(get().meta);
    if (next === get().meta) return;
    set({ meta: next });
    if (get().loaded) void api.agentMetaSave(next).catch(() => {});
  },

  refresh() {
    rescan = true;
    scanning ??= (async () => {
      while (rescan) {
        rescan = false;
        const since = get().scan?.revision ?? null;
        try {
          const next = await api.agentSessions(tabFolders(), since);
          set(next ? { scan: next, refreshedAt: Date.now() } : { refreshedAt: Date.now() });
        } catch {
          // Eski liste kalıyor; "Güncellendi" saati de ilerlemiyor.
        }
      }
      settle();
    })().finally(() => {
      scanning = null;
    });
    return scanning;
  },

  async open(session, groupId) {
    const store = useStore.getState();
    const key = agentKey(session);
    const shown = tabOf(key);
    if (shown) return store.setActiveTab(shown);

    const now = await latest(session);
    // İşin session'ını sürdürmek ona bağlanıyor, ikinci bir kopya açmıyor.
    if (now.open && now.open !== "background") {
      const ok = await store.askConfirm({
        title: t("agents.openElsewhereTitle"),
        message: t("agents.openElsewhere"),
        confirmLabel: t("agents.openAnyway"),
      });
      if (!ok) return;
    }
    // Beklerken ikinci bir tık aynı oturumu açmış olabilir.
    const opened = tabOf(key);
    if (opened) return store.setActiveTab(opened);

    // Klasörü silinmiş oturum (kaldırılmış worktree) projesinin kökünde
    // sürdürülüyor; Claude Code'un kendi kuralı da bu.
    const cwd = now.missing ? now.root : now.cwd;
    const command = resumeCommand(now);
    if (!cwd || !command) {
      store.toast(t("agents.folderMissing", { path: now.cwd }), "err");
      return;
    }
    launch(command, groupId, cwd, key);
  },

  async openInApp(session) {
    const store = useStore.getState();
    const now = await latest(session);
    const inTab = tabOf(agentKey(session)) !== null;
    // Uygulamanın kendisinde açıksa soru yok: bağlantı onu öne getiriyor.
    if (inTab || (now.open && now.open !== "app")) {
      const ok = await store.askConfirm({
        title: t(inTab ? "agents.openInTabTitle" : "agents.openElsewhereTitle"),
        message: t(inTab ? "agents.openInTab" : "agents.openElsewhere"),
        confirmLabel: t("agents.openAnyway"),
      });
      if (!ok) return;
    }
    await api.agentOpenApp(session.tool, session.id).catch(() => {
      store.toast(t("agents.appFailed", { tool: AGENT_TOOLS[session.tool].name }), "err");
    });
  },

  start(tool, groupId) {
    launch(AGENT_TOOLS[tool].command, groupId, null, null);
  },

  async remove(list, ask = useStore.getState().askConfirm) {
    const { toast } = useStore.getState();
    const closed = list.filter((session) => !session.open && !tabOf(agentKey(session)));
    if (closed.length === 0) {
      toast(t("agents.deleteOnlyOpen"), "err");
      return [];
    }
    const { names } = get().meta;
    const [one] = closed;
    const many = closed.length > 1;
    const notes = [
      list.length > closed.length && t("agents.deleteSkipped", { n: list.length - closed.length }),
      closed.some((session) => session.origin === "app") && t("agents.deleteApp"),
    ];
    const ok = await ask({
      title: many ? t("agents.deletePicked", { n: closed.length }) : t("agents.delete"),
      message: many
        ? t("agents.deleteManyMessage", { n: closed.length })
        : t("agents.deleteMessage", {
            name: names[agentKey(one)] ?? one.title ?? t("agents.untitled"),
            tool: AGENT_TOOLS[one.tool].name,
          }),
      detail: notes.filter(Boolean).join(" ") || undefined,
      confirmLabel: t("confirm.delete"),
      danger: true,
    });
    if (!ok) return [];

    const refs = closed.map(({ tool, id }) => ({ tool, id }));
    const deleted = (await api.agentDelete(refs).catch(() => [])).map(agentKey);
    get().changeMeta((meta) => forgetSessions(meta, deleted));
    await get().refresh();
    const failed = closed.length - deleted.length;
    if (failed > 0) toast(tp("agents.deleteFailed", failed), "err");
    return deleted;
  },
}));

/** Oturumun şimdiki hâli: liste birkaç saniye eski, bu arada açılmış olabilir. */
async function latest(session: AgentSession): Promise<AgentSession> {
  await useAgents.getState().refresh();
  const key = agentKey(session);
  return useAgents.getState().scan?.sessions.find((s) => agentKey(s) === key) ?? session;
}

// ----------------------------------------------------- yeni sekmede komut

/** Kabuğu açılmakta olan sekmelere yazılacak komutlar. */
interface PendingCommand extends ReopenJob {
  /** `false`: yalnızca yazılıyor, Enter kullanıcının. */
  run: boolean;
  sent: boolean;
  /** Güncellemeden sonra geri açılan: odağı almıyor. */
  quiet?: boolean;
}

const pending = new Map<string, PendingCommand>();

/** Oturumun açık olduğu (ya da açılmakta olduğu) sekme. */
export function tabOf(key: AgentKey): string | null {
  for (const run of Object.values(useAgents.getState().runs)) {
    if (run.sessionId && agentKey({ tool: run.tool, id: run.sessionId }) === key) return run.tabId;
  }
  for (const [tabId, job] of pending) if (job.key === key) return tabId;
  return null;
}

/** Komutu yeni bir sekmede çalıştırır; sekme açılamadıysa `null`. */
export function launch(
  command: string,
  groupId: string,
  cwd: string | null,
  key: AgentKey | null = null,
  run = true,
): string | null {
  const tabId = useStore.getState().addTab({ groupId, cwd });
  if (tabId) pending.set(tabId, { command, key, run, sent: false });
  reportTabs();
  return tabId;
}

/** Komutu var olan bir sekmede çalıştırır: kabuk istemdeyse hemen, değilse gelince. */
export function launchIn(tabId: string, command: string) {
  pending.set(tabId, { command, key: null, run: true, sent: false });
  sendPending();
}

/**
 * Bekleyen komutu kabuk isteme gelince yazar.
 *
 * Daha önce yazılsaydı `.zshrc` içinde bir şey soran kabuk onu yanıt
 * sayardı. Entegrasyonu olmayan kabuk (cmd) istemini bildirmiyor; orada
 * kabuğun doğmuş olması yetiyor.
 */
function sendPending() {
  for (const [tabId, job] of pending) {
    const terminal = terminals.get(tabId);
    if (job.sent || !terminal || terminal.pid === null) continue;
    const { atPrompt, integration } = terminal.inputSignals();
    if (!atPrompt && (integration || job.quiet)) continue;
    if (!job.run) {
      // Çalıştırmak kullanıcının: bitmesi beklenen bir komut yok.
      if (typeOnly(tabId, terminal, job.command)) pending.delete(tabId);
      continue;
    }
    job.sent = true;
    if (job.quiet) terminal.submitCommand(job.command);
    else terminal.insertCommand(job.command, true);
    // Entegrasyonlu kabuk komutun başladığını kendisi bildirecek.
    if (!integration) commandStarted(tabId, job.command);
  }
}

/**
 * Komutu satıra koyar, çalıştırmaz; `false`: henüz konamadı.
 *
 * Uygulama komut satırı açıkken satır kabukta değil kutuda, kutu da yalnızca
 * etkin sekmenin: başka sekmeye geçildiyse geri dönülene kadar bekliyor.
 */
function typeOnly(tabId: string, terminal: TerminalSession, command: string): boolean {
  const state = useStore.getState();
  const { settings, appInputSink } = state;
  if (!settings.behavior.appInput || !terminal.inputSignals().integration) {
    terminal.insertCommand(command, false);
    return true;
  }
  if (activeTabId(state) !== tabId || !appInputSink) return false;
  appInputSink(command, "replace");
  return true;
}

/** En son bildirilen; `null`: daha hiç. */
let reported: string | null = null;

/**
 * Sekmelerde açık Claude session'larını sıraya bildirir: iş onların arkasından
 * dürtülmesin. Çalışan bir işe bağlanan sekme süreç kaydı yazmıyor, Rust bunu
 * kendisi göremiyor.
 */
function reportTabs() {
  const runs = Object.values(useAgents.getState().runs);
  const keys = [
    ...runs.map(({ tool, sessionId }) => sessionId && agentKey({ tool, id: sessionId })),
    ...[...pending.values()].map(({ key }) => key),
  ];
  const claude = agentKey({ tool: "claude", id: "" });
  const ids = keys.filter((key) => !!key && key.startsWith(claude)) as AgentKey[];
  const list = [...new Set(ids)].map((key) => key.slice(claude.length)).sort();
  if (list.join() === reported) return;
  reported = list.join();
  void api.jobsTabs(list).catch(() => {});
}

// ------------------------------------------- güncellemeden sonra geri açma

/**
 * Sekmelerde açık araçları, geri açacak komutlarıyla belgeye yazar. Güncelleme
 * kurulmadan hemen önce koşuyor; yeniden açılışta `reopenNoted` okuyor.
 */
async function noteOpen() {
  const { runs, loaded } = useAgents.getState();
  const ids = Object.keys(runs);
  if (!loaded || ids.length === 0) return;
  const found = await api.agentOpenTools(ids).catch(() => []);
  const reopen: AgentMeta["reopen"] = {};
  for (const id of ids) {
    const job = reopenJob(id, found.find((item) => item.tabId === id));
    if (job) reopen[id] = job;
  }
  const meta = { ...useAgents.getState().meta, reopen };
  useAgents.setState({ meta });
  await api.agentMetaSave(meta);
}

function reopenJob(tabId: string, answer: AgentOpenTool | undefined): ReopenJob | null {
  const tab = tabById(tabId)?.tab;
  const run = useAgents.getState().runs[tabId];
  const terminal = terminals.get(tabId);
  // İstemini bildirmeyen kabukta aracı kabuğun kendisi açıyor olabilir: yeni
  // açılışta da açar ve komut ona istem olarak giderdi.
  if (!tab || !run || !terminal?.inputSignals().integration) return null;
  const typed = useStore.getState().running[tabId] ? tab.lastCommand : null;
  // Aracın çalıştırdığı başka araç (Gemini'nin `claude -p`si) sekmenin aracı değil.
  const own = answer?.tool === run.tool ? answer : null;
  const sessionId = own?.sessionId ?? run.sessionId;
  if (!sessionId || (!own && !typed)) return null;
  // Çalışan bir işe bağlanan Claude süreç kaydı yazmıyor: `saved` o zaman
  // komuttan bilinen session için değil, sekme boş bir Claude ile açılırdı.
  const saved = own?.sessionId ? own.saved : true;
  const folder = own && own.folderKey !== tabFolderKey(tabId) ? own.cwd : null;
  const agent = { tool: run.tool, sessionId, saved, typed, args: own?.args ?? [], folder };
  const command = reopenCommand(agent, terminal.family());
  return command
    ? { command, key: saved ? agentKey({ tool: run.tool, id: sessionId }) : null }
    : null;
}

function reopenNoted(jobs: AgentMeta["reopen"]) {
  if (Object.keys(jobs).length === 0) return;
  // Not önce siliniyor: yarıda kalan açılış aynı komutları bir daha çalıştırmasın.
  void api.agentMetaSave(useAgents.getState().meta).catch(() => {});
  const known = Object.entries(jobs).filter(([tabId]) => tabById(tabId));
  for (const [tabId, job] of known) {
    pending.set(tabId, { ...job, run: true, sent: false, quiet: true });
  }
  useAgents.setState({ reopening: known.map(([tabId]) => tabId) });
  sendPending();
}

// ------------------------------------------------------- çalışan araçlar

/** Komutu bilinen sekmelerde komutun başladığı an. */
const startedAt = new Map<string, number>();

/** Tanınmayan komut ne kadar izleniyor: takma ad ve betik aracı geç açabiliyor. */
const UNKNOWN_WATCH_MS = 10_000;
const FIRST_PROBE_MS = 1500;
const PROBE_MS = 5000;

function tabById(tabId: string): { tab: TabState; groupId: string } | null {
  for (const group of useStore.getState().groups) {
    const tab = group.tabs.find((item) => item.id === tabId);
    if (tab) return { tab, groupId: group.id };
  }
  return null;
}

function setRun(tabId: string, run: AgentRun | null) {
  const { runs } = useAgents.getState();
  if ((runs[tabId] ?? null) === run) return;
  const next = { ...runs };
  if (run) next[tabId] = run;
  else delete next[tabId];
  useAgents.setState({ runs: next });
  reportTabs();
  if (runs[tabId]?.tool !== run?.tool) followActive();
}

function newRun(tabId: string, groupId: string, command: AgentCommand): AgentRun {
  return {
    tabId,
    groupId,
    ...command,
    since: startedAt.get(tabId) ?? Date.now(),
    exact: false,
    folderKey: null,
  };
}

function commandStarted(tabId: string, command: string | null) {
  if (pending.get(tabId)?.sent) pending.delete(tabId);
  const at = tabById(tabId);
  if (!at) return;
  startedAt.set(tabId, Date.now());
  const agent = commandAgent(command);
  if (agent) setRun(tabId, newRun(tabId, at.groupId, agent));
  reportTabs();
  rearm();
}

function commandEnded(tabId: string) {
  startedAt.delete(tabId);
  if (pending.get(tabId)?.sent) pending.delete(tabId);
  reportTabs();
  const run = useAgents.getState().runs[tabId];
  if (!run) return;
  setRun(tabId, null);
  // Aracın son yazdıkları (başlık, son mesaj) ve hiç yoklanamadan kapanmış
  // kısa bir oturumun bağı.
  void useAgents
    .getState()
    .refresh()
    .then(() => settle({ ...run, folderKey: run.folderKey ?? tabFolderKey(tabId) }));
}

/**
 * Yoklanacak sekmeler.
 *
 *  * İçinde araç çalışan: oturumu değişebiliyor (`/clear`, `/resume`).
 *  * Yeni başlamış, tanınmayan komut: takma ad ya da betik olabilir.
 *  * İçindeki komutları bildirmeyen ETKİN sekme: entegrasyonsuz kabuk (cmd) ya
 *    da iç içe açılmış bir kabuk. Araç orada dakikalar sonra da açılabilir.
 */
function watched(): string[] {
  const store = useStore.getState();
  const active = store.activeTab()?.tab.id;
  return store.groups
    .flatMap((group) => group.tabs)
    .filter(({ id, lastCommand }) => {
      if (useAgents.getState().runs[id]) return true;
      if (store.running[id]) {
        if (id === active && opensShell(lastCommand)) return true;
        return Date.now() - (startedAt.get(id) ?? 0) < UNKNOWN_WATCH_MS;
      }
      return id === active && !!terminals.get(id)?.pid && !store.inputSignals[id]?.integration;
    })
    .map((tab) => tab.id);
}

async function probe() {
  const ids = watched();
  const found = ids.length ? await api.agentRunning(ids).catch(() => null) : null;
  if (!found) return;
  // Cevap gelene kadar komut bitmiş ya da sekme kapanmış olabilir.
  const live = new Set(watched());
  for (const id of ids) {
    if (live.has(id)) applyProbe(id, found.find((item) => item.tabId === id));
  }
}

function applyProbe(tabId: string, answer: AgentRunning | undefined) {
  const at = tabById(tabId);
  if (!at) return;
  const old = useAgents.getState().runs[tabId];
  const typed = useStore.getState().running[tabId] ? commandAgent(at.tab.lastCommand) : null;
  // Yazılan komut belliyken başka bir araç o aracın alt süreci (Gemini'nin
  // çalıştırdığı `claude -p`): sekmenin aracı değişmiyor.
  const found = typed && answer && answer.tool !== typed.tool ? undefined : answer;
  if (!found) {
    // Yazılan araç henüz açılmamış (`npx` indiriyor) ya da adı okunamıyor.
    if (old && !typed && Date.now() - old.since > UNKNOWN_WATCH_MS) setRun(tabId, null);
    else if (old) setRun(tabId, withFolder(old, old.folderKey ?? tabFolderKey(tabId)));
    return;
  }
  const run =
    old?.tool === found.tool
      ? old
      : newRun(tabId, at.groupId, { tool: found.tool, sessionId: null, resumes: false });
  const next = withFolder(run, found.folderKey ?? run.folderKey ?? tabFolderKey(tabId));
  setRun(tabId, found.sessionId ? withSession(next, found.sessionId, true) : next);
}

function withFolder(run: AgentRun, folderKey: string | null): AgentRun {
  return run.folderKey === folderKey ? run : { ...run, folderKey };
}

function withSession(run: AgentRun, sessionId: string, exact: boolean): AgentRun {
  if (run.sessionId === sessionId) return run.exact === exact ? run : { ...run, exact };
  // Araç içinde başka bir oturuma geçildi: onun açılışı şimdi.
  return { ...run, sessionId, exact, since: run.sessionId ? Date.now() : run.since };
}

/** İşin session'ı değişti (bağlı sekmede `/clear`): sekmesi yenisini gösteriyor. */
export function moveSession(from: string, to: string) {
  for (const run of Object.values(useAgents.getState().runs)) {
    if (run.tool === "claude" && run.sessionId === from) {
      setRun(run.tabId, withSession(run, to, false));
    }
  }
}

/**
 * Oturumu belli olan araçları kayıtlara bağlar: "bu oturum bu grupta
 * çalıştırıldı". `ended` az önce kapanan araç.
 */
function settle(ended?: AgentRun) {
  const { runs, scan } = useAgents.getState();
  const all = ended ? [...Object.values(runs), ended] : Object.values(runs);
  const found = matchRuns(all, scan?.sessions ?? []);
  for (const run of all) {
    const id = found.get(run);
    const now = id ? withSession(run, id, false) : run;
    if (run !== ended) setRun(run.tabId, now);
    if (!now.sessionId) continue;
    const key = agentKey({ tool: now.tool, id: now.sessionId });
    const group = tabById(now.tabId)?.groupId ?? now.groupId;
    useAgents.getState().changeMeta((meta) => linkSession(meta, key, group, now.since));
  }
}

/**
 * Bölüm, etkin sekmede çalışan aracın oturumlarına geçer.
 *
 * İSTEK: "bir sekmede claude açarsam o zaman bunlar gözükmeli, gemini
 * kullanırsam gemini, codex ise codex." Yalnızca araç ya da sekme DEĞİŞİNCE:
 * kullanıcının başlıktan seçtiği araç her yoklamada geri alınmasın.
 */
function followActive() {
  const active = useStore.getState().activeTab();
  const run = active && useAgents.getState().runs[active.tab.id];
  if (run) useAgents.getState().changeMeta((meta) => setTool(meta, active.group.id, run.tool));
}

// ------------------------------------------------------------- zamanlama

let timer: number | null = null;
let ticking = false;

/** İzlenecek bir şey varsa bir sonraki yoklamayı kurar; yoksa hiç zamanlayıcı yok. */
function arm() {
  if (timer !== null || ticking || document.hidden) return;
  const ids = watched();
  if (ids.length === 0) return;
  const fresh = ids.some((id) => Date.now() - (startedAt.get(id) ?? 0) < FIRST_PROBE_MS);
  timer = window.setTimeout(tick, fresh ? FIRST_PROBE_MS : PROBE_MS);
}

function rearm() {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  arm();
}

async function tick() {
  timer = null;
  ticking = true;
  try {
    await probe();
    if (Object.keys(useAgents.getState().runs).length > 0) await useAgents.getState().refresh();
  } finally {
    ticking = false;
    arm();
  }
}

// -------------------------------------------------------------- klasörler

function tabFolders(): string[] {
  const out = new Set<string>();
  const chosen = useAgents.getState().meta.folders;
  for (const group of useStore.getState().groups) {
    if (chosen[group.id]) out.add(chosen[group.id]);
    if (group.defaultCwd) out.add(group.defaultCwd);
    for (const tab of group.tabs) if (tab.cwd) out.add(tab.cwd);
  }
  return [...out];
}

function tabFolderKey(tabId: string): string | null {
  const cwd = tabById(tabId)?.tab.cwd;
  const folders = useAgents.getState().scan?.folders;
  return folders?.find((folder) => folder.path === cwd)?.folderKey ?? null;
}

let folderTimer: number | null = null;

/** `cd` ile gidilen yeni klasörün projesini sorar; art arda `cd`ler bir kez. */
function watchFolders() {
  if (folderTimer !== null) return;
  const known = new Set(useAgents.getState().scan?.folders.map((folder) => folder.path));
  if (tabFolders().every((path) => known.has(path))) return;
  folderTimer = window.setTimeout(() => {
    folderTimer = null;
    void useAgents.getState().refresh();
  }, 300);
}

// --------------------------------------------------------------- başlangıç

type StoreState = ReturnType<typeof useStore.getState>;

function onStoreChange(state: StoreState, prev: StoreState) {
  if (state.updateInstall !== prev.updateInstall && state.updateInstall.phase === "failed") {
    // Kurulamadı, araçlar hâlâ açık: not bir sonraki sıradan açılışa kalmasın.
    useAgents
      .getState()
      .changeMeta((meta) => (Object.keys(meta.reopen).length > 0 ? { ...meta, reopen: {} } : meta));
  }
  if (state.running !== prev.running) {
    for (const id of new Set([...Object.keys(state.running), ...Object.keys(prev.running)])) {
      if (!!state.running[id] === !!prev.running[id]) continue;
      if (!state.running[id]) commandEnded(id);
      // Depo önce `running`i, SONRA komutun metnini yazıyor (`onCommandStart`).
      else queueMicrotask(() => commandStarted(id, tabById(id)?.tab.lastCommand ?? null));
    }
  }
  if (state.inputSignals !== prev.inputSignals) {
    // Yazmak odağı terminale alıyor; dinleyicinin içinden değil.
    if (pending.size > 0) queueMicrotask(sendPending);
    arm();
  }
  const tabChanged = activeTabId(state) !== activeTabId(prev);
  // Kutu yeni sekmede kendini boşaltıyor; yazılacak komut ondan sonra.
  if (pending.size > 0 && (tabChanged || state.appInputSink !== prev.appInputSink)) {
    window.setTimeout(sendPending);
  }
  if (state.groups === prev.groups && state.activeGroupId === prev.activeGroupId) return;
  for (const id of pending.keys()) if (!tabById(id)) pending.delete(id);
  for (const id of Object.keys(useAgents.getState().runs)) if (!tabById(id)) commandEnded(id);
  if (reported) reportTabs();
  if (tabChanged) {
    followActive();
    arm();
  }
  watchFolders();
}

function activeTabId(state: StoreState): string | undefined {
  return state.groups.find((group) => group.id === state.activeGroupId)?.activeTabId ?? undefined;
}

function findApps() {
  void api
    .agentApps()
    .then((apps) => useAgents.setState({ apps }))
    .catch(() => {});
}

/** Açılış tamamlanınca bir kez; dönen işlev izlemeyi durdurur. */
export function startAgents(): () => void {
  void api
    .agentMetaLoad()
    .then((raw) => {
      const meta = sanitizeMeta(raw);
      useAgents.setState({ meta: { ...meta, reopen: {} }, loaded: true });
      reopenNoted(meta.reopen);
      // Seçilmiş ana klasörler belgede; ilk tarama onlardan önce başladı.
      if (Object.keys(useAgents.getState().meta.folders).length > 0) watchFolders();
    })
    .catch(() => {})
    // Boşsa da: işlerin sırası, geri açılan sekmeleri öğrenmeden iş başlatmıyor.
    .then(reportTabs);
  void useAgents.getState().refresh();
  findApps();
  setBeforeUpdate(noteOpen);
  const stop = useStore.subscribe(onStoreChange);
  // Pencereye dönüldü: başka bir uygulamada açılmış oturumlar ve bu arada
  // kurulmuş uygulamalar gelsin.
  const wake = () => {
    if (document.hidden) return;
    void useAgents.getState().refresh();
    findApps();
    arm();
  };
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  return () => {
    stop();
    setBeforeUpdate(async () => {});
    window.removeEventListener("focus", wake);
    document.removeEventListener("visibilitychange", wake);
    if (timer !== null) window.clearTimeout(timer);
    if (folderTimer !== null) window.clearTimeout(folderTimer);
    timer = null;
    folderTimer = null;
    startedAt.clear();
    pending.clear();
    reported = null;
  };
}

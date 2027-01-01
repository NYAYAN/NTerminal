import { create } from "zustand";

import { sameDir } from "../lib/dirs";
import { t } from "../lib/i18n";
import { api, onLanChanged } from "../lib/ipc";
import type { Waiting } from "../lib/portItems";
import {
  buildNeedsStop,
  commandRole,
  isHotReload,
  projectFolders,
  runsInDaemon,
  splitPorts,
  withGroups,
  type FoundProject,
  type TabRun,
} from "../lib/projects";
import type { Killed, LanStatus, OpenPort } from "../types";
import type { TerminalSession } from "../terminal/TerminalSession";
import { launch, launchIn } from "./useAgents";
import { markFinished, sessions as terminals, useStore } from "./useStore";

/** Projenin son derlemesi. */
export interface Build {
  ok: boolean;
  /** Bittiği an. */
  at: number;
}

/**
 * "Portlar ve projeler" sayfasının deposu. Kendi zamanlayıcısı yok: sayfa
 * açıkken o tazeliyor, kapalıyken hiçbir şey okunmuyor.
 */
interface PortsState {
  /** İlk okumaya kadar `null`. */
  ports: OpenPort[] | null;
  /** Ağdaki adres ve ağa açılan uygulamalar; sayfa kapalıyken de güncel (`startLan`). */
  lan: LanStatus | null;
  projects: FoundProject[] | null;
  /** Başlayan, duran ve yeniden başlayan sekmeler. */
  waiting: Record<string, Waiting>;
  /** Proje → son derlemesi. */
  built: Record<string, Build>;
  /** Proje → sayfadan en son başlatılan komutun sekmesi. */
  launched: Record<string, string>;

  refresh: () => Promise<void>;
  /** Grupların klasörlerindeki projeleri yeniden arar. */
  findProjects: () => Promise<void>;
  /** Projelerin son derlemesini komut geçmişinden okur. */
  findBuilds: () => Promise<void>;
  /**
   * Komutu projenin klasöründe çalıştırır: orada aynı işi yapmış boş bir sekme
   * varsa onda, yoksa grupta yeni bir sekmede. Dönen değer sekme.
   */
  run: (project: { path: string; groupId: string }, command: string) => string | null;
  /**
   * Projeyi derler, çalışırken de (İSTEK: "bir donet projesini çalıştırdığımda
   * onu derleme yapamıyorum"). Çıktısı açık olan program durduruluyor, derleme
   * başarılıysa aynı komutla yeniden başlıyor; `dotnet watch` kendi yeniden
   * derlemesini yapıyor. Dönen değer derlemenin sekmesi.
   */
  build: (
    project: { path: string; groupId: string; serving: TabRun | null },
    command: string,
  ) => string | null;
  /** Sekmedeki komutu Ctrl+C ile durdurur; durduysa `true`. */
  stop: (tabId: string) => Promise<boolean>;
  /** Durdurur ve aynı komutu (ya da `command`ı) aynı sekmede yeniden çalıştırır. */
  restart: (tabId: string, command?: string) => Promise<boolean>;
  /** Portu açan süreci kapatır; kapandıysa `true`. */
  kill: (port: OpenPort, asAdmin?: boolean) => Promise<Killed | null>;
}

/** `docker compose` kapsayıcıları kapatırken on saniye bekleyebiliyor. */
const STOP_MS = 15_000;
const POLL_MS = 200;
/** `dotnet watch`ın "yeniden derle ve başlat" tuşu: Ctrl+R. */
const WATCH_REBUILD = "\u0012";
/** Portu bu sürede açılmayan komut "başlıyor" değil, "çalışıyor". */
const OPEN_MS = 20_000;
/** Son derlemenin arandığı en yeni kayıtlar. */
const BUILD_SOURCE = 1000;

let reading: Promise<void> | null = null;

/** Gelen ağdan erişim olayları (bkz. `readLan`). */
let lanEvents = 0;

export const usePorts = create<PortsState>((set, get) => ({
  ports: null,
  lan: null,
  projects: null,
  waiting: {},
  built: {},
  launched: {},

  refresh() {
    void readLan();
    // Beklemesi okuma sürerken başlayan sekmede eski sürecin portu görünebilir.
    const awaited = [...opening];
    reading ??= api
      .openPorts()
      .then((read) => {
        const ports = claimed(read);
        set({ ports });
        for (const [tabId, done] of awaited) if (serverPorts(ports, tabId).length > 0) done();
      })
      .catch(() => {})
      .finally(() => {
        reading = null;
      });
    return reading;
  },

  async findProjects() {
    const folders = projectFolders(useStore.getState().groups);
    const asked = folders.map(({ path, deep }) => ({ path, deep }));
    const found = await api.projectsScan(asked).catch(() => null);
    if (found) set({ projects: withGroups(found, folders) });
  },

  async findBuilds() {
    const filter = { limit: BUILD_SOURCE, dedupe: false };
    const page = await api.historyQuery(filter).catch(() => null);
    const builds = page?.entries.filter(
      ({ command, exitCode }) => exitCode !== null && commandRole(command) === "build",
    );
    if (!builds) return;
    const built = { ...get().built };
    for (const { path } of get().projects ?? []) {
      const last = builds.find(({ cwd }) => cwd && sameDir(cwd, path));
      if (!last) continue;
      const at = last.startedAt + (last.durationMs ?? 0);
      // Az önce biten derleme geçmişe daha yazılmamış olabilir.
      if (!(built[path]?.at >= at)) built[path] = { ok: last.exitCode === 0, at };
    }
    set({ built });
  },

  run({ path, groupId }, command) {
    const { page } = useStore.getState().ui;
    const role = commandRole(command);
    const idle = idleTab(path, command);
    if (idle) {
      useStore.getState().setActiveTab(idle);
      launchIn(idle, command);
    }
    const tabId = idle ?? launch(command, groupId, path);
    // Sayfadan başlatan sayfada kalıyor; sekme arkada açılıyor.
    useStore.getState().setUi({ page });
    if (!tabId) return null;
    set({ launched: { ...get().launched, [path]: tabId } });
    if (role === "start") awaitPort(tabId, { kind: "starting", path, ports: [] });
    if (role === "build") onceEnded(tabId, () => void recordBuild(tabId, path));
    return tabId;
  },

  build(project, command) {
    const { path, groupId, serving } = project;
    if (!serving || !buildNeedsStop(serving.command, command)) {
      return get().run({ path, groupId }, command);
    }
    const { tabId } = serving;
    if (isHotReload(serving.command)) terminals.get(tabId)?.sendKeys(WATCH_REBUILD);
    else void rebuild(tabId, path, serving.command, command);
    return tabId;
  },

  stop: (tabId) => halt(tabId, { kind: "stopping", path: null, ports: [] }),

  async restart(tabId, next) {
    const command = next ?? tabById(tabId)?.lastCommand;
    const ports = (get().ports ?? []).filter((port) => port.tabId === tabId);
    const waiting: Waiting = { kind: "restarting", path: null, ports };
    if (!command || !(await halt(tabId, waiting))) return false;
    launchIn(tabId, command);
    if (ports.length > 0) awaitPort(tabId, waiting);
    return true;
  },

  async kill({ pid, port, process, service }, asAdmin = false) {
    const asked = asAdmin
      ? api.portKillAsAdmin(pid, port, service?.name ?? null)
      : api.portKill(pid, port);
    let result = await asked.catch(() => null);
    // Süren okuma kapanmadan önce başladı.
    await reading;
    await get().refresh();
    // İstek yanıtlanana kadar kendisi kapanmış olabilir.
    if (!get().ports?.some((open) => open.pid === pid && open.port === port)) result = "closed";
    const name = service?.display || process || `PID ${pid}`;
    const { toast } = useStore.getState();
    if (result === null) toast(t("ports.notKilled", { port, name }), "err");
    if (result === "declined") toast(t("ports.declined", { name }), "info");
    if (result === "dependents") toast(t("ports.dependents", { name }), "err");
    return result;
  },
}));

/** Okuma sürerken gelen olay ondan yeni. */
async function readLan() {
  const seen = lanEvents;
  const lan = await api.lanStatus().catch(() => null);
  if (lan && seen === lanEvents) usePorts.setState({ lan });
}

/**
 * Ağa açık uygulama sayfa kapalıyken de belli: Portlar simgesinde nokta var.
 * Açılışta da okunuyor: yeniden yüklenen arayüz açık kalanı bilsin.
 */
export function startLan(): () => void {
  const listening = onLanChanged((lan) => {
    lanEvents += 1;
    usePorts.setState({ lan });
  });
  void readLan();
  return () => void listening.then((stop) => stop()).catch(() => {});
}

/** Biten derlemenin sonucunu projeye yazar; başarılıysa `true`. */
function recordBuild(tabId: string, path: string): boolean {
  const code = terminals.get(tabId)?.commandRuns().at(-1)?.exitCode;
  if (typeof code !== "number") return false;
  const { built } = usePorts.getState();
  usePorts.setState({ built: { ...built, [path]: { ok: code === 0, at: Date.now() } } });
  return code === 0;
}

/**
 * Durdur, derle, başlat; hepsi sunucunun sekmesinde. Satır bu sürede yerinden
 * oynamıyor. Derleme bozulursa sunucu kapalı kalıyor, hatası sekmede.
 */
async function rebuild(tabId: string, path: string, start: string, build: string) {
  const { ports, launched } = usePorts.getState();
  const held = (ports ?? []).filter((port) => port.tabId === tabId);
  const waiting: Waiting = { kind: "building", path: null, ports: held };
  if (!(await halt(tabId, waiting))) return;
  usePorts.setState({ launched: { ...launched, [path]: tabId } });
  setWaiting(tabId, waiting);
  launchIn(tabId, build);
  onceEnded(tabId, () => {
    setWaiting(tabId, null);
    if (!recordBuild(tabId, path)) {
      if (tabById(tabId)) useStore.getState().toast(t("ports.rebuildFailed"), "err");
      return void usePorts.getState().refresh();
    }
    launchIn(tabId, start);
    awaitPort(tabId, { kind: "restarting", path: null, ports: held });
  });
}

async function halt(tabId: string, waiting: Waiting): Promise<boolean> {
  const { waiting: now, refresh } = usePorts.getState();
  if (now[tabId] && now[tabId].kind !== "starting") return false;
  opening.get(tabId)?.();
  setWaiting(tabId, waiting);
  const stopped = await interrupt(tabId);
  // Ctrl+C çoğu sunucuyu hata koduyla bitiriyor; durduran kullanıcı, haber değil.
  if (stopped) markFinished(tabId, null);
  if (waiting.kind === "stopping") {
    // Süren okuma durmadan önce başladı; kapanan portla satır yine "Çalışıyor" olurdu.
    await reading;
    await refresh();
  }
  setWaiting(tabId, null);
  if (!stopped) useStore.getState().toast(t("ports.notStopped"), "err");
  return stopped;
}

function setWaiting(tabId: string, next: Waiting | null) {
  const { [tabId]: _, ...waiting } = usePorts.getState().waiting;
  usePorts.setState({ waiting: next ? { ...waiting, [tabId]: next } : waiting });
}

/** Sekmede çalışan komutun çıktısına yazdığı portlar, yazdığı sırayla. */
export const announcedPorts = (tabId: string): number[] =>
  terminals.get(tabId)?.runPorts() ?? [];

/**
 * `gradlew bootRun` uygulamayı arkada yaşayan hizmetinden başlatıyor; önceki
 * bir komuttan kalmışsa sekmenin altında değil. Portu, onu yazan sekmenin.
 */
function claimed(ports: OpenPort[]): OpenPort[] {
  const { groups, running } = useStore.getState();
  const tabs = groups
    .flatMap((group) => group.tabs)
    .filter(({ id, lastCommand }) => running[id] && runsInDaemon(lastCommand));
  if (tabs.length === 0) return ports;
  return ports.map((port) => {
    if (port.tabId || port.system || port.own || !/^java$/i.test(port.process)) return port;
    const tab = tabs.find(({ id }) => announcedPorts(id).includes(port.port));
    return tab ? { ...port, tabId: tab.id } : port;
  });
}

/** Sekmedeki sunucunun portları; aracın kendi kullandıkları yok (bkz. `splitPorts`). */
export function serverPorts(ports: readonly OpenPort[], tabId: string): OpenPort[] {
  const command = useStore.getState().running[tabId] ? (tabById(tabId)?.lastCommand ?? null) : null;
  return splitPorts(ports.filter((p) => p.tabId === tabId), announcedPorts(tabId), command).ports;
}

/** Portu beklenen sekmeler ve beklemeyi bitiren işlev. */
const opening = new Map<string, () => void>();

/** Geçiş, port açılınca (`refresh`), komut bitince ya da süre dolunca sona eriyor. */
function awaitPort(tabId: string, waiting: Waiting) {
  opening.get(tabId)?.();
  const done = () => {
    window.clearTimeout(limit);
    unwatch();
    opening.delete(tabId);
    setWaiting(tabId, null);
  };
  const limit = window.setTimeout(done, OPEN_MS);
  const unwatch = onceEnded(tabId, done);
  opening.set(tabId, done);
  setWaiting(tabId, waiting);
}

function tabById(tabId: string) {
  return useStore
    .getState()
    .groups.flatMap((group) => group.tabs)
    .find((tab) => tab.id === tabId);
}

/** Projede en son bu işi (başlatma ya da derleme) yapmış, şimdi boş duran sekme. */
function idleTab(path: string, command: string): string | null {
  const { groups, activeGroupId, running, settings } = useStore.getState();
  const tabs = [...groups]
    .sort((a, b) => Number(b.id === activeGroupId) - Number(a.id === activeGroupId))
    .flatMap((group) => group.tabs);
  const role = commandRole(command);
  const idle = tabs.find((tab) => {
    if (running[tab.id] || !tab.lastCommand || commandRole(tab.lastCommand) !== role) return false;
    if (!tab.cwd || !sameDir(tab.cwd, path)) return false;
    const terminal = terminals.get(tab.id);
    // Hiç gösterilmemiş sekmenin kabuğu daha doğmadı.
    if (!terminal) return true;
    if (terminal.exited || !terminal.integration) return false;
    // Komut kutusu kapalıyken kullanıcının yazdığı kabuğun satırında duruyor.
    return settings.behavior.appInput || !terminal.readInputState().prefix.trim();
  });
  return idle?.id ?? null;
}

/** Sekmedeki (ya da orada başlayacak) komut bitince, sekme kapanınca da, bir kez. */
function onceEnded(tabId: string, done: () => void): () => void {
  let started = !!useStore.getState().running[tabId];
  const unwatch = useStore.subscribe(({ running }) => {
    if (running[tabId]) started = true;
    else if (started || !tabById(tabId)) {
      unwatch();
      done();
    }
  });
  return unwatch;
}

/** Bitişi yoklamıyor, dinliyor: hemen ardından başlayan komut "durmadı" sayılmasın. */
function interrupt(tabId: string): Promise<boolean> {
  const { running, stopRunning } = useStore.getState();
  if (!running[tabId]) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (stopped: boolean) => {
      unwatch();
      window.clearInterval(asking);
      window.clearTimeout(limit);
      resolve(stopped);
    };
    const asking = window.setInterval(() => {
      const terminal = terminals.get(tabId);
      if (terminal && asksToTerminate(terminal)) stopRunning(tabId);
    }, POLL_MS);
    const limit = window.setTimeout(() => finish(false), STOP_MS);
    const unwatch = onceEnded(tabId, () => finish(true));
    stopRunning(tabId);
  });
}

/**
 * Toplu iş dosyası (`npm.cmd`, `ng.cmd`) Ctrl+C'den sonra "Terminate batch job
 * (Y/N)?" diye soruyor ve cevap gelene kadar komut bitmiyor. İkinci Ctrl+C evet
 * demek; harfler Windows'un diline göre değişiyor.
 */
function asksToTerminate(terminal: TerminalSession): boolean {
  const { baseY, cursorY } = terminal.term.buffer.active;
  const line = terminal.readBlockText(baseY + cursorY, baseY + cursorY);
  return /\(\p{L}\/\p{L}\)\?\s*$/u.test(line);
}

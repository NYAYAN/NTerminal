import { create } from "zustand";

import { sameDir } from "../lib/dirs";
import { t } from "../lib/i18n";
import { api } from "../lib/ipc";
import { commandRole, projectFolders, withGroups, type FoundProject } from "../lib/projects";
import type { OpenPort } from "../types";
import type { TerminalSession } from "../terminal/TerminalSession";
import { launch, launchIn } from "./useAgents";
import { sessions as terminals, useStore } from "./useStore";

/**
 * "Portlar ve projeler" panelinin deposu. Kendi zamanlayıcısı yok: panel
 * açıkken o tazeliyor, kapalıyken hiçbir şey okunmuyor.
 */
interface PortsState {
  /** İlk okumaya kadar `null`. */
  ports: OpenPort[] | null;
  projects: FoundProject[] | null;
  /** Durdurulmakta olan sekmeler. */
  stopping: Record<string, boolean>;
  /** Proje → panelden başlatılmış son derlemesi başarılı mı. */
  built: Record<string, boolean>;

  refresh: () => Promise<void>;
  /** Grupların klasörlerindeki projeleri yeniden arar. */
  findProjects: () => Promise<void>;
  /**
   * Komutu projenin klasöründe çalıştırır: orada aynı işi yapmış boş bir sekme
   * varsa onda, yoksa grupta yeni bir sekmede. Dönen değer sekme.
   */
  run: (project: { path: string; groupId: string }, command: string) => string | null;
  /** Sekmedeki komutu Ctrl+C ile durdurur; durduysa `true`. */
  stop: (tabId: string) => Promise<boolean>;
  /** Durdurur ve aynı komutu aynı sekmede yeniden çalıştırır. */
  restart: (tabId: string) => Promise<boolean>;
}

/** `docker compose` kapsayıcıları kapatırken on saniye bekleyebiliyor. */
const STOP_MS = 15_000;
const POLL_MS = 200;

let reading: Promise<void> | null = null;

export const usePorts = create<PortsState>((set, get) => ({
  ports: null,
  projects: null,
  stopping: {},
  built: {},

  refresh() {
    reading ??= api
      .openPorts()
      .then((ports) => set({ ports }))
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

  run({ path, groupId }, command) {
    const idle = idleTab(path, command);
    if (idle) {
      useStore.getState().setActiveTab(idle);
      launchIn(idle, command);
    }
    const tabId = idle ?? launch(command, groupId, path);
    if (tabId && commandRole(command) === "build") {
      const { [path]: _, ...built } = get().built;
      set({ built });
      onceEnded(tabId, () => {
        const code = terminals.get(tabId)?.snapshotBlocks().at(-1)?.exitCode;
        if (typeof code === "number") set({ built: { ...get().built, [path]: code === 0 } });
      });
    }
    return tabId;
  },

  async stop(tabId) {
    if (get().stopping[tabId]) return false;
    set({ stopping: { ...get().stopping, [tabId]: true } });
    const stopped = await interrupt(tabId);
    const { [tabId]: _, ...stopping } = get().stopping;
    set({ stopping });
    void get().refresh();
    if (!stopped) useStore.getState().toast(t("ports.notStopped"), "err");
    return stopped;
  },

  async restart(tabId) {
    const command = tabById(tabId)?.lastCommand;
    if (!command || !(await get().stop(tabId))) return false;
    launchIn(tabId, command);
    return true;
  },
}));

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

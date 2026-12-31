// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AgentOpenTool,
  AgentRunning,
  AgentScan,
  AgentSession,
  AgentTool,
  Group,
  SessionRef,
  TabState,
} from "../types";

/**
 * "Sessions" bölümünün deposu: hangi sekmede hangi araç ve hangi oturum açık,
 * oturum hangi gruba yazılıyor, tıklanınca ne oluyor.
 *
 * Depo `useStore`u dinliyor; testler de gerçek yoldan gidiyor: komutun
 * başlaması `onCommandStart`ın yaptığı gibi önce `running`, sonra `lastCommand`.
 */

const h = vi.hoisted(() => ({
  scan: null as AgentScan | null,
  running: [] as AgentRunning[],
  openTools: vi.fn(async (_ids: string[]) => [] as AgentOpenTool[]),
  applyUpdate: vi.fn(async () => {}),
  meta: null as unknown,
  asked: [] as string[][],
  folders: [] as string[],
  scans: 0,
  metaSave: vi.fn(async (_meta: unknown) => {}),
  apps: [] as AgentTool[],
  openApp: vi.fn(async (_tool: AgentTool, _id: string) => {}),
  jobTabs: [] as string[][],
  remove: vi.fn(async (refs: SessionRef[]) => refs),
}));

vi.mock("../lib/ipc", () => ({
  api: new Proxy(
    {
      agentSessions: async (folders: string[], since: string | null) => {
        h.folders = folders;
        h.scans += 1;
        return h.scan && h.scan.revision !== since ? h.scan : null;
      },
      agentRunning: async (ids: string[]) => {
        h.asked.push(ids);
        return h.running.filter((r) => ids.includes(r.tabId));
      },
      agentOpenTools: (ids: string[]) => h.openTools(ids),
      downloadUpdate: async () => "0.5.0",
      applyUpdate: () => h.applyUpdate(),
      agentMetaLoad: async () => h.meta,
      agentMetaSave: (meta: unknown) => h.metaSave(meta),
      agentApps: async () => h.apps,
      agentOpenApp: (tool: AgentTool, id: string) => h.openApp(tool, id),
      agentDelete: (refs: SessionRef[]) => h.remove(refs),
      jobsTabs: async (ids: string[]) => void h.jobTabs.push(ids),
    } as Record<string, unknown>,
    { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
  ),
  onPtyData: async () => () => {},
  onPtyExit: async () => () => {},
}));

const { sessions: terminals, useStore } = await import("./useStore");
const { launch, startAgents, useAgents } = await import("./useAgents");
const { emptyMeta } = await import("../lib/agentMeta");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const START = Date.UTC(2026, 11, 1);

function tab(id: string, cwd = "/w/app"): TabState {
  return {
    id,
    title: id,
    customTitle: null,
    profileId: "p1",
    cwd,
    createdAt: 0,
    lastActiveAt: 0,
    hasScrollback: false,
    lastCommand: null,
    locked: false,
  };
}

function group(id: string, tabs: TabState[]): Group {
  return {
    id,
    name: id,
    color: null,
    icon: null,
    collapsed: false,
    favorite: false,
    ungrouped: false,
    defaultProfileId: "p1",
    defaultCwd: null,
    env: {},
    activeTabId: tabs[0]?.id ?? null,
    tabs,
  };
}

function session(id: string, patch: Partial<AgentSession> = {}): AgentSession {
  return {
    tool: "claude",
    id,
    title: id,
    cwd: "/w/app",
    folderKey: "/w/app",
    root: "/w/app",
    rootKey: "/w/app",
    branch: null,
    createdAt: START - 60_000,
    updatedAt: START - 50_000,
    origin: "terminal",
    open: null,
    activity: null,
    missing: false,
    ...patch,
  };
}

let revision = 0;
function scan(...list: AgentSession[]) {
  revision += 1;
  h.scan = {
    revision: String(revision),
    tools: ["claude", "codex"],
    folders: ["/w/app", "/w/web"].map((path) => ({
      path,
      folderKey: path,
      root: path,
      rootKey: path,
    })),
    sessions: list,
  };
}

/** Kabuğun bildirimi: `onCommandStart` / `onCommandEnd` ile aynı sıra. */
async function komut(tabId: string, command: string) {
  const store = useStore.getState();
  useStore.setState({ running: { ...store.running, [tabId]: true } });
  store.updateTab(tabId, { lastCommand: command });
  await vi.advanceTimersByTimeAsync(0);
}

async function bitti(tabId: string) {
  useStore.setState({ running: { ...useStore.getState().running, [tabId]: false } });
  await vi.advanceTimersByTimeAsync(0);
}

function terminal(signals: { atPrompt: boolean; integration: boolean }, pid: number | null = 1) {
  return {
    pid,
    inputSignals: () => ({ altScreen: false, program: null, ...signals }),
    insertCommand: vi.fn(),
    submitCommand: vi.fn(),
    family: () => "posix",
    hasUnsavedOutput: () => false,
  };
}

function sinyal(tabId: string, atPrompt: boolean, integration = true) {
  useStore.setState({
    inputSignals: {
      ...useStore.getState().inputSignals,
      [tabId]: { atPrompt, integration, altScreen: false },
    },
  });
}

const run = (tabId: string) => useAgents.getState().runs[tabId];
const meta = () => useAgents.getState().meta;
const activeTab = () => useStore.getState().activeTab()?.tab.id;

let stop = () => {};

async function basla() {
  stop = startAgents();
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  h.running = [];
  h.meta = null;
  h.asked = [];
  h.scans = 0;
  h.metaSave.mockClear();
  h.apps = ["claude"];
  h.openApp.mockClear();
  h.openTools.mockReset().mockResolvedValue([]);
  h.applyUpdate.mockReset().mockResolvedValue(undefined);
  h.jobTabs = [];
  scan();
  terminals.clear();
  useAgents.setState({ meta: emptyMeta(), loaded: false, scan: null, runs: {}, reopening: [] });
  const state = useStore.getState();
  useStore.setState({
    ready: true,
    running: {},
    exited: {},
    inputSignals: {},
    settings: {
      ...state.settings,
      defaultProfileId: "p1",
      behavior: { ...state.settings.behavior, inheritCwd: false },
    },
    groups: [group("app", [tab("t1"), tab("t2")]), group("web", [tab("w1", "/w/web")])],
    activeGroupId: "app",
  });
  for (const id of ["t1", "t2", "w1"]) {
    terminals.set(id, terminal({ atPrompt: true, integration: true }) as never);
    sinyal(id, true);
  }
});

afterEach(async () => {
  stop();
  await vi.advanceTimersByTimeAsync(20_000);
  vi.useRealTimers();
});

describe("ana klasör", () => {
  it("diskteki seçim açılışta taranıyor", async () => {
    // Belge ilk taramadan SONRA okunuyor: yeniden sorulmasa seçim, bir sekme
    // değişene kadar etkisiz kalırdı.
    h.meta = { folders: { app: "/w", silinmis: "/x" } };
    await basla();
    await vi.advanceTimersByTimeAsync(400);
    expect(h.folders).toContain("/w");
    expect(h.folders).not.toContain("/x");
  });
});

describe("sekmede çalışan araç", () => {
  it("komut başlar başlamaz bölüm o araca geçiyor", async () => {
    await basla();
    await komut("t1", "codex");
    expect(run("t1")).toMatchObject({ tool: "codex", groupId: "app", sessionId: null });
    expect(meta().tools).toEqual({ app: "codex" });
    await komut("t2", "ls -la");
    expect(run("t2")).toBeUndefined();
  });

  it("sekme değişince o sekmenin aracı; araçsız sekmede liste yerinde", async () => {
    await basla();
    await komut("t1", "claude");
    useStore.getState().setActiveTab("t2");
    expect(meta().tools.app).toBe("claude");
    await komut("t2", "gemini");
    expect(meta().tools.app).toBe("gemini");
    useStore.getState().setActiveTab("t1");
    expect(meta().tools.app).toBe("claude");
  });

  it("arkadaki sekmede açılan araç öndekinin listesini değiştirmiyor", async () => {
    await basla();
    await komut("t1", "claude");
    await komut("t2", "codex");
    expect(meta().tools.app).toBe("claude");
  });

  it("başlıktan seçilen araç yoklamada geri alınmıyor", async () => {
    await basla();
    await komut("t1", "claude");
    h.running = [{ tabId: "t1", tool: "claude", sessionId: A, folderKey: "/w/app" }];
    useAgents.getState().changeMeta((m) => ({ ...m, tools: { app: "codex" } }));
    await vi.advanceTimersByTimeAsync(12_000);
    expect(meta().tools.app).toBe("codex");
  });

  it("takma ad: komut tanınmıyor, araç süreçten bulunuyor", async () => {
    await basla();
    h.running = [{ tabId: "t1", tool: "claude", sessionId: A, folderKey: "/w/app" }];
    await komut("t1", "c");
    expect(run("t1")).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1500);
    expect(run("t1")).toMatchObject({ tool: "claude", sessionId: A, exact: true, since: START });
    expect(meta().tools.app).toBe("claude");
  });

  it("aracın çalıştırdığı başka araç sekmeyi ele geçirmiyor", async () => {
    await basla();
    await komut("t1", "gemini");
    // Gemini'nin alt süreci: `claude -p`.
    h.running = [{ tabId: "t1", tool: "claude", sessionId: A, folderKey: "/w/app" }];
    await vi.advanceTimersByTimeAsync(7000);
    expect(run("t1")).toMatchObject({ tool: "gemini", sessionId: null });
    expect(meta().links).toEqual({});
  });

  it("boşta ve uzun süren sıradan komutta yoklama yok", async () => {
    await basla();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.asked).toEqual([]);
    await komut("t1", "npm run dev");
    await vi.advanceTimersByTimeAsync(60_000);
    // Takma ad olabilir diye ilk on saniyede birkaç kez, sonra hiç.
    expect(h.asked.length).toBeGreaterThan(0);
    expect(h.asked.length).toBeLessThanOrEqual(3);
  });

  it("komutunu bildirmeyen kabukta (cmd) etkin sekme yoklanıyor", async () => {
    terminals.set("t1", terminal({ atPrompt: false, integration: false }) as never);
    await basla();
    sinyal("t1", false, false);
    h.running = [{ tabId: "t1", tool: "codex", sessionId: null, folderKey: "/w/app" }];
    await vi.advanceTimersByTimeAsync(5000);
    expect(run("t1")?.tool).toBe("codex");
    // Araç kapandı: bunu da yalnızca yoklama söylüyor.
    h.running = [];
    await vi.advanceTimersByTimeAsync(20_000);
    expect(run("t1")).toBeUndefined();
  });

  it("iç içe açılan kabukta dakikalar sonra başlayan araç da bulunuyor", async () => {
    await basla();
    await komut("t1", "bash");
    await vi.advanceTimersByTimeAsync(60_000);
    h.running = [{ tabId: "t1", tool: "claude", sessionId: A, folderKey: "/w/app" }];
    await vi.advanceTimersByTimeAsync(5000);
    expect(run("t1")?.tool).toBe("claude");
  });
});

describe("oturumun bağı", () => {
  it("Claude'un bildirdiği oturum sekmenin grubuna yazılıyor ve saklanıyor", async () => {
    await basla();
    await komut("t1", "claude");
    h.running = [{ tabId: "t1", tool: "claude", sessionId: A, folderKey: "/w/app" }];
    await vi.advanceTimersByTimeAsync(1500);
    expect(meta().links).toEqual({ [`claude:${A}`]: { group: "app", at: START } });
    expect(h.metaSave).toHaveBeenLastCalledWith(meta());
  });

  it("araç içinde oturum değişince (`/clear`) ikisi de bağlı", async () => {
    await basla();
    await komut("t1", "claude");
    h.running = [{ tabId: "t1", tool: "claude", sessionId: A, folderKey: "/w/app" }];
    await vi.advanceTimersByTimeAsync(1500);
    h.running = [{ tabId: "t1", tool: "claude", sessionId: B, folderKey: "/w/app" }];
    await vi.advanceTimersByTimeAsync(5000);
    expect(run("t1")?.sessionId).toBe(B);
    expect(Object.keys(meta().links)).toEqual([`claude:${A}`, `claude:${B}`]);
    // Yeni oturum sonradan açıldı: "son çalıştırılanlar"da onun üstünde.
    expect(meta().links[`claude:${B}`].at).toBeGreaterThan(meta().links[`claude:${A}`].at);
  });

  it("Codex'in oturumu kayıtlar arasından bulunuyor", async () => {
    await basla();
    await komut("t1", "codex");
    h.running = [{ tabId: "t1", tool: "codex", sessionId: null, folderKey: "/w/app" }];
    scan(session(A, { tool: "codex", createdAt: START + 1000, updatedAt: START + 1000 }));
    await vi.advanceTimersByTimeAsync(1500);
    expect(run("t1")?.sessionId).toBe(A);
    expect(meta().links[`codex:${A}`]).toEqual({ group: "app", at: START });
  });

  it("yoklanamadan kapanan kısa oturum da bağlanıyor", async () => {
    await basla();
    await komut("t1", "codex");
    scan(session(A, { tool: "codex", createdAt: START + 200, updatedAt: START + 300 }));
    await vi.advanceTimersByTimeAsync(500);
    await bitti("t1");
    expect(run("t1")).toBeUndefined();
    expect(meta().links[`codex:${A}`]?.group).toBe("app");
  });

  it("araç açıkken sekmesi kapanan oturum da bağını koruyor", async () => {
    await basla();
    await komut("w1", `claude --resume ${A}`);
    const groups = useStore.getState().groups;
    useStore.setState({ groups: [groups[0], { ...groups[1], tabs: [] }], running: {} });
    await vi.advanceTimersByTimeAsync(0);
    expect(run("w1")).toBeUndefined();
    expect(meta().links[`claude:${A}`]?.group).toBe("web");
  });

  it("sekme başka gruba taşınırsa oturumu da gidiyor", async () => {
    await basla();
    await komut("t1", "claude");
    h.running = [{ tabId: "t1", tool: "claude", sessionId: A, folderKey: "/w/app" }];
    await vi.advanceTimersByTimeAsync(1500);
    useStore.getState().moveTabToGroup("t1", "web");
    await vi.advanceTimersByTimeAsync(5000);
    expect(meta().links[`claude:${A}`].group).toBe("web");
  });
});

describe("oturumu açmak", () => {
  const S = session(A);

  it("yeni sekmede, oturumun klasöründe; komut kabuk isteme gelince", async () => {
    scan(S);
    await basla();
    await useAgents.getState().open(S, "app");
    const yeni = activeTab()!;
    const group = useStore.getState().groups[0];
    expect(group.tabs.map((t) => t.id)).toEqual(["t1", "t2", yeni]);
    expect(group.tabs[2].cwd).toBe("/w/app");

    const kabuk = terminal({ atPrompt: false, integration: true });
    terminals.set(yeni, kabuk as never);
    sinyal(yeni, false);
    await vi.advanceTimersByTimeAsync(0);
    expect(kabuk.insertCommand, "kabuk daha isteme gelmedi").not.toHaveBeenCalled();

    kabuk.inputSignals = () => ({ altScreen: false, program: null, atPrompt: true, integration: true });
    sinyal(yeni, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(kabuk.insertCommand).toHaveBeenCalledExactlyOnceWith(`claude --resume ${A}`, true);
    // Komut bittikten sonraki istemde yeniden yazılmıyor.
    await komut(yeni, `claude --resume ${A}`);
    await bitti(yeni);
    sinyal(yeni, false);
    sinyal(yeni, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(kabuk.insertCommand).toHaveBeenCalledTimes(1);
  });

  it("çift tık ve açılırken yeniden tık: tek sekme", async () => {
    scan(S);
    await basla();
    await Promise.all([useAgents.getState().open(S, "app"), useAgents.getState().open(S, "app")]);
    useStore.getState().setActiveTab("t1");
    await useAgents.getState().open(S, "app");
    expect(useStore.getState().groups[0].tabs).toHaveLength(3);
    expect(activeTab()).not.toBe("t1");
  });

  it("bir sekmede açıksa o sekmeye gidiliyor", async () => {
    scan({ ...S, open: "elsewhere" });
    await basla();
    await komut("w1", `claude --resume ${A}`);
    await useAgents.getState().open(S, "app");
    expect(activeTab()).toBe("w1");
    expect(useStore.getState().groups[0].tabs).toHaveLength(2);
  });

  it("başka bir yerde açıksa önce soruluyor; vazgeçilince açılmıyor", async () => {
    const ask = vi.fn(async () => false);
    useStore.setState({ askConfirm: ask });
    // Liste eski: "açık" bilgisi tıklayınca okunan taze kayıttan geliyor.
    scan(S);
    await basla();
    scan({ ...S, open: "app" });
    await useAgents.getState().open(S, "app");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(useStore.getState().groups[0].tabs).toHaveLength(2);
    ask.mockResolvedValue(true);
    await useAgents.getState().open(S, "app");
    expect(useStore.getState().groups[0].tabs).toHaveLength(3);
  });

  it("arka planda çalışan işe sormadan bağlanıyor", async () => {
    const ask = vi.fn(async () => false);
    useStore.setState({ askConfirm: ask });
    scan({ ...S, open: "background" });
    await basla();
    await useAgents.getState().open(S, "app");
    expect(ask).not.toHaveBeenCalled();
    expect(useStore.getState().groups[0].tabs).toHaveLength(3);
  });

  it("klasörü silinmiş oturum projesinin kökünde açılıyor", async () => {
    const eski = session(A, { cwd: "/w/app/.claude/worktrees/x", missing: true });
    scan(eski);
    await basla();
    await useAgents.getState().open(eski, "app");
    expect(useStore.getState().groups[0].tabs[2].cwd).toBe("/w/app");
  });

  it("gidecek klasör yoksa sekme açılmıyor, sebebi söyleniyor", async () => {
    const kayip = session(A, { cwd: "/yok", root: null, rootKey: null, missing: true });
    scan(kayip);
    await basla();
    await useAgents.getState().open(kayip, "app");
    expect(useStore.getState().groups[0].tabs).toHaveLength(2);
    expect(useStore.getState().ui.toast?.text).toContain("/yok");
  });

  it("entegrasyonu olmayan kabukta komut kabuk doğunca yazılıyor", async () => {
    scan(S);
    await basla();
    await useAgents.getState().open(S, "app");
    const yeni = activeTab()!;
    const kabuk = terminal({ atPrompt: false, integration: false }, null);
    terminals.set(yeni, kabuk as never);
    sinyal(yeni, false, false);
    await vi.advanceTimersByTimeAsync(0);
    expect(kabuk.insertCommand, "kabuk daha doğmadı").not.toHaveBeenCalled();
    kabuk.pid = 7;
    sinyal(yeni, false, false);
    await vi.advanceTimersByTimeAsync(0);
    expect(kabuk.insertCommand).toHaveBeenCalledTimes(1);
    expect(run(yeni)).toMatchObject({ tool: "claude", sessionId: A });
  });
});

/**
 * İSTEK: "ben claude session'larımı kapatmak istemiyorum; güncelleme yaptırınca
 * ilgili session'ı geri açmasını sağlamak gerekiyor."
 */
describe("güncellemeden sonra geri açmak", () => {
  const YOLO = "--dangerously-skip-permissions";
  const acik = (tabId: string, patch: Partial<AgentOpenTool> = {}): AgentOpenTool => ({
    tabId,
    tool: "claude",
    sessionId: A,
    saved: true,
    args: [],
    cwd: tabId === "w1" ? "/w/web" : "/w/app",
    folderKey: tabId === "w1" ? "/w/web" : "/w/app",
    ...patch,
  });
  /** Diske yazılan son not. */
  const not = () => (h.metaSave.mock.lastCall?.[0] as ReturnType<typeof meta>).reopen;

  async function guncelle() {
    useStore.setState({
      update: { version: "0.5.0", url: "", notes: "", installable: true },
      updateInstall: { phase: "idle" },
      askConfirm: async () => true,
    });
    await useStore.getState().installUpdate();
  }

  it("açık session'lar uygulama kapanmadan not ediliyor", async () => {
    await basla();
    await komut("t1", `claude ${YOLO} "şunu yap"`);
    await komut("t2", "npm run dev");
    await komut("w1", "cd /w/app && codex");
    // Claude içinde `/clear`: yoklamadan sonra değişen kimlik de doğru.
    h.running = [{ tabId: "t1", tool: "claude", sessionId: A, folderKey: "/w/app" }];
    scan(session(B, { tool: "codex", createdAt: START + 1000, updatedAt: START + 1000 }));
    await vi.advanceTimersByTimeAsync(5000);
    h.openTools.mockResolvedValue([
      acik("t1", { sessionId: B, args: [YOLO, "şunu yap"] }),
      acik("w1", { tool: "codex", sessionId: null, cwd: "/w/app", folderKey: "/w/app" }),
    ]);
    h.applyUpdate.mockImplementation(async () => {
      expect(not(), "uygulama not yazılmadan kapandı").toEqual({
        t1: { command: `claude --resume ${B} ${YOLO}`, key: `claude:${B}` },
        w1: { command: `cd /w/app && codex resume ${B}`, key: `codex:${B}` },
      });
    });
    await guncelle();
    expect(h.applyUpdate).toHaveBeenCalledTimes(1);
    expect(h.openTools).toHaveBeenCalledExactlyOnceWith(["t1", "w1"]);
  });

  it("hiç istem verilmemiş Claude baştan açılıyor: `--resume` onu bulamazdı", async () => {
    await basla();
    await komut("t1", `claude ${YOLO}`);
    h.openTools.mockResolvedValue([acik("t1", { saved: false, args: [YOLO] })]);
    await guncelle();
    expect(not()).toEqual({ t1: { command: `claude ${YOLO}`, key: null } });
  });

  it("çalışan bir işe bağlı sekme aynı session'la açılıyor", async () => {
    await basla();
    await komut("t1", `claude --resume ${A}`);
    // Bağlanan Claude'un kaydı yok, hangi session olduğunu bildirmiyor.
    h.openTools.mockResolvedValue([acik("t1", { sessionId: null, saved: false, args: ["--resume", A] })]);
    await guncelle();
    expect(not()).toEqual({ t1: { command: `claude --resume ${A}`, key: `claude:${A}` } });
  });

  it("hangi session olduğu bilinmiyorsa ve kabuk istemini bildirmiyorsa not yok", async () => {
    await basla();
    await komut("t1", "claude");
    terminals.set("t2", terminal({ atPrompt: false, integration: false }) as never);
    await komut("t2", `claude --resume ${A}`);
    h.openTools.mockResolvedValue([acik("t2")]);
    await guncelle();
    expect(not()).toEqual({});
    expect(h.applyUpdate).toHaveBeenCalledTimes(1);
  });

  it("aracın çalıştırdığı başka araç sekmenin yerine geçmiyor", async () => {
    await basla();
    await komut("t1", `gemini --resume ${B}`);
    h.openTools.mockResolvedValue([acik("t1", { args: ["-p", "özetle"] })]);
    await guncelle();
    expect(not()).toEqual({ t1: { command: `gemini --resume ${B}`, key: `gemini:${B}` } });
  });

  it("süreçler okunamasa da güncelleme sürüyor; yazılan komuttan bilinen açılıyor", async () => {
    await basla();
    await komut("t1", `claude --resume ${A} ${YOLO}`);
    h.openTools.mockRejectedValue("okunamadi");
    await guncelle();
    expect(not()).toEqual({ t1: { command: `claude --resume ${A} ${YOLO}`, key: `claude:${A}` } });
    h.metaSave.mockRejectedValueOnce("disk dolu");
    await guncelle();
    expect(h.applyUpdate).toHaveBeenCalledTimes(2);
  });

  it("güncelleme kurulamazsa not siliniyor: sıradan bir açılışta komut koşmasın", async () => {
    await basla();
    await komut("t1", `claude --resume ${A}`);
    h.applyUpdate.mockRejectedValue("kurucu açılmadı");
    await guncelle();
    expect(useStore.getState().updateInstall.phase).toBe("failed");
    expect(not()).toEqual({});
    expect(meta().reopen).toEqual({});
  });

  it("açılışta: her sekme başlıyor, komut kendi sekmesinde isteme gelince ve odağı almadan", async () => {
    scan(session(A));
    h.meta = {
      names: { [`claude:${A}`]: "Ödeme" },
      reopen: {
        w1: { command: `claude --resume ${A}`, key: `claude:${A}` },
        kapanmis: { command: "claude", key: null },
      },
    };
    const kabuk = terminal({ atPrompt: false, integration: true });
    terminals.set("w1", kabuk as never);
    await basla();
    expect(useAgents.getState().reopening).toEqual(["w1"]);
    // Not bir kez geçerli: ikinci açılış aynı komutları çalıştırmıyor.
    expect(not()).toEqual({});
    expect(meta()).toMatchObject({ names: { [`claude:${A}`]: "Ödeme" }, reopen: {} });
    expect(kabuk.submitCommand, "kabuk daha isteme gelmedi").not.toHaveBeenCalled();

    // Açılmakta olan session listeden tıklanınca ikinci kez açılmıyor.
    await useAgents.getState().open(session(A), "app");
    expect(activeTab()).toBe("w1");
    useStore.getState().setActiveTab("t1");

    kabuk.inputSignals = () => ({ altScreen: false, program: null, atPrompt: true, integration: true });
    sinyal("w1", true);
    await vi.advanceTimersByTimeAsync(0);
    expect(kabuk.submitCommand).toHaveBeenCalledExactlyOnceWith(`claude --resume ${A}`);
    expect(kabuk.insertCommand, "odak arkadaki sekmeye gitti").not.toHaveBeenCalled();
    expect(activeTab()).toBe("t1");
    await komut("w1", `claude --resume ${A}`);
    expect(run("w1")).toMatchObject({ tool: "claude", sessionId: A });
  });

  it("istemini bildirmeyen kabuğa hiç yazılmıyor", async () => {
    h.meta = { reopen: { t1: { command: "claude", key: null } } };
    const kabuk = terminal({ atPrompt: false, integration: false });
    terminals.set("t1", kabuk as never);
    await basla();
    sinyal("t1", false, false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(kabuk.submitCommand).not.toHaveBeenCalled();
  });

  it("not yoksa açılış eskisi gibi: hiçbir sekme kendiliğinden başlamıyor", async () => {
    h.meta = { names: {} };
    await basla();
    expect(useAgents.getState().reopening).toEqual([]);
    expect(h.metaSave).not.toHaveBeenCalled();
  });
});

describe("sekmeye yalnızca yazılan komut", () => {
  const YAZILAN = "claude auth login";
  const kutu = (acik: boolean) =>
    useStore.setState(({ settings }) => ({
      settings: { ...settings, behavior: { ...settings.behavior, appInput: acik } },
    }));

  /** Yeni sekmede bekleyen komut; kabuğu isteme gelmiş. */
  async function yaz() {
    await basla();
    const yeni = launch(YAZILAN, "app", null, null, false)!;
    const kabuk = terminal({ atPrompt: true, integration: true });
    terminals.set(yeni, kabuk as never);
    sinyal(yeni, true);
    await vi.advanceTimersByTimeAsync(0);
    return { yeni, kabuk };
  }

  afterEach(() => useStore.getState().setAppInputSink(null));

  it("Enter kullanıcının; ikinci istemde yeniden yazılmıyor", async () => {
    kutu(false);
    const { yeni, kabuk } = await yaz();
    sinyal(yeni, false);
    sinyal(yeni, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(kabuk.insertCommand).toHaveBeenCalledExactlyOnceWith(YAZILAN, false);
    expect(run(yeni)).toBe(undefined);
  });

  it("komut kutusu açıkken terminale değil kutuya; kutu çizilene kadar bekliyor", async () => {
    // Görülen: komut ızgarada duruyor, altındaki kutu "Komut yazın" diyordu.
    kutu(true);
    const { kabuk } = await yaz();
    const alici = vi.fn();
    useStore.getState().setAppInputSink(alici);
    await vi.advanceTimersByTimeAsync(0);
    expect(alici).toHaveBeenCalledExactlyOnceWith(YAZILAN, "replace");
    expect(kabuk.insertCommand).not.toHaveBeenCalled();
    useStore.getState().setAppInputSink(vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    expect(alici).toHaveBeenCalledTimes(1);
  });

  it("öteki sekmenin kutusuna düşmüyor, sekmeye dönülünce yazılıyor", async () => {
    kutu(true);
    const { yeni } = await yaz();
    const alici = vi.fn();
    useStore.getState().setActiveTab("t1");
    useStore.getState().setAppInputSink(alici);
    await vi.advanceTimersByTimeAsync(0);
    expect(alici).not.toHaveBeenCalled();
    useStore.getState().setActiveTab(yeni);
    await vi.advanceTimersByTimeAsync(0);
    expect(alici).toHaveBeenCalledExactlyOnceWith(YAZILAN, "replace");
  });
});

/**
 * Sıra, sekmede açık olan session'ı arkasından dürtmesin diye bunları biliyor;
 * bağlanan sekme süreç kaydı yazmadığı için Rust kendisi göremiyor.
 */
describe("işlerin sırasına bildirilen session'lar", () => {
  const S = session(A);

  it("açılır açılmaz ve kapanınca; değişmeyen liste yeniden gitmiyor", async () => {
    scan(S);
    await basla();
    await useAgents.getState().open(S, "app");
    const yeni = activeTab()!;
    // Boş ilk bildirim: sıra onu bekliyor. Sonraki, kabuk daha doğmadan.
    expect(h.jobTabs).toEqual([[], [A]]);
    terminals.set(yeni, terminal({ atPrompt: true, integration: true }) as never);
    sinyal(yeni, true);
    await komut(yeni, `claude --resume ${A}`);
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.jobTabs).toEqual([[], [A]]);
    await bitti(yeni);
    expect(h.jobTabs).toEqual([[], [A], []]);
  });

  it("güncellemeden sonra geri açılacaklar ilk bildirimde", async () => {
    h.meta = { reopen: { w1: { command: `claude --resume ${A}`, key: `claude:${A}` } } };
    await basla();
    expect(h.jobTabs).toEqual([[A]]);
  });

  it("sekme kapanınca da; başka araçların session'ı gitmiyor", async () => {
    await basla();
    await komut("t1", `codex resume ${B}`);
    expect(h.jobTabs).toEqual([[]]);
    await komut("w1", `claude --resume ${A}`);
    expect(h.jobTabs).toEqual([[], [A]]);
    useStore.setState({ groups: [group("app", [tab("t1"), tab("t2")]), group("web", [])] });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.jobTabs).toEqual([[], [A], []]);
  });
});

describe("kullanıcının düzeni", () => {
  it("okunmadan önce yazılmıyor, okununca olduğu gibi geliyor", async () => {
    h.meta = { names: { "claude:x": "Ad" } };
    useAgents.getState().changeMeta((m) => ({ ...m, open: true }));
    expect(h.metaSave).not.toHaveBeenCalled();
    await basla();
    expect(meta().names).toEqual({ "claude:x": "Ad" });
    useAgents.getState().changeMeta((m) => ({ ...m, open: true }));
    expect(h.metaSave).toHaveBeenCalledTimes(1);
    // Değişmeyen belge yazılmıyor.
    useAgents.getState().changeMeta((m) => m);
    expect(h.metaSave).toHaveBeenCalledTimes(1);
  });
});

describe("masaüstü uygulamasında açmak", () => {
  const S = session(A);
  const tabs = () => useStore.getState().groups.flatMap((g) => g.tabs);

  it("oturumun kimliği uygulamaya gidiyor, sekme açılmıyor", async () => {
    scan(S);
    await basla();
    await useAgents.getState().openInApp(S);
    expect(h.openApp).toHaveBeenCalledExactlyOnceWith("claude", A);
    expect(tabs()).toHaveLength(3);
  });

  it("bir sekmede ya da terminalde açıksa önce soruluyor", async () => {
    const ask = vi.fn(async (_request: { title: string }) => false);
    useStore.setState({ askConfirm: ask });
    scan(S);
    await basla();
    // Başka bir terminalde; liste eski, bilgi tıklayınca okunuyor.
    scan({ ...S, open: "elsewhere" });
    await useAgents.getState().openInApp(S);
    // Arka planda çalışan iş de: uygulama onu ikinci kez açardı.
    scan({ ...S, open: "background" });
    await useAgents.getState().openInApp(S);
    // Bir sekmede: süreç kaydı olmayan araçta (Codex) da biliniyor.
    scan(S);
    await komut("w1", `claude --resume ${A}`);
    await useAgents.getState().openInApp(S);
    expect(ask.mock.calls.map(([request]) => request.title)).toEqual([
      "Session başka bir yerde açık",
      "Session başka bir yerde açık",
      "Session bir sekmede açık",
    ]);
    expect(h.openApp, "vazgeçildi").not.toHaveBeenCalled();
    ask.mockResolvedValue(true);
    await useAgents.getState().openInApp(S);
    expect(h.openApp).toHaveBeenCalledTimes(1);
  });

  it("uygulamanın kendisinde açıksa sorulmuyor: o öne geliyor", async () => {
    const ask = vi.fn(async () => false);
    useStore.setState({ askConfirm: ask });
    scan({ ...S, open: "app" });
    await basla();
    await useAgents.getState().openInApp(S);
    expect(ask).not.toHaveBeenCalled();
    expect(h.openApp).toHaveBeenCalledTimes(1);
  });

  it("açılamazsa söyleniyor", async () => {
    h.openApp.mockRejectedValueOnce("uygulama kurulu degil");
    scan(S);
    await basla();
    await useAgents.getState().openInApp(S);
    expect(useStore.getState().ui.toast?.text).toContain("Claude uygulaması açılamadı");
  });

  it("sonradan kurulan uygulama pencereye dönünce görülüyor", async () => {
    h.apps = [];
    await basla();
    expect(useAgents.getState().apps).toEqual([]);
    h.apps = ["claude"];
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(useAgents.getState().apps).toEqual(["claude"]);
  });
});

describe("silmek", () => {
  const S = session(A);
  const ask = vi.fn(async (_request: { message: string; detail?: string }) => true);
  const remove = (...list: AgentSession[]) => useAgents.getState().remove(list);
  const listed = () => useAgents.getState().scan?.sessions.map((item) => item.id);

  beforeEach(() => {
    ask.mockClear().mockResolvedValue(true);
    h.remove.mockClear();
    useStore.setState({ askConfirm: ask });
  });

  it("sorduktan sonra; adı da unutuluyor, liste tazeleniyor", async () => {
    scan(S, session(B));
    h.meta = { names: { [`claude:${A}`]: "Ödeme", [`claude:${B}`]: "Giriş" } };
    await basla();
    h.remove.mockImplementationOnce(async (refs) => {
      scan(session(B));
      return refs;
    });
    expect(await remove(S)).toEqual([`claude:${A}`]);
    expect(ask.mock.calls[0][0].message).toContain('"Ödeme" silinecek');
    expect(h.remove).toHaveBeenCalledExactlyOnceWith([{ tool: "claude", id: A }]);
    expect(meta().names).toEqual({ [`claude:${B}`]: "Giriş" });
    expect(listed()).toEqual([B]);
  });

  it("vazgeçilince dokunulmuyor", async () => {
    scan(S);
    await basla();
    ask.mockResolvedValue(false);
    expect(await remove(S)).toEqual([]);
    expect(h.remove).not.toHaveBeenCalled();
  });

  it("bir sekmede ya da başka yerde açık olan silinmiyor", async () => {
    const other = session(B, { open: "elsewhere" });
    const closed = session("c", { origin: "app" });
    scan(S, other, closed);
    await basla();
    await komut("t1", `claude --resume ${A}`);
    await remove(S, other);
    expect(ask, "silinecek bir şey yokken soruldu").not.toHaveBeenCalled();
    expect(useStore.getState().ui.toast?.text).toContain("Açık session silinemez");

    await remove(S, other, closed);
    expect(ask.mock.calls[0][0].detail).toBe(
      "Açık olan 2 session silinmeyecek. Masaüstü uygulamasının kendi listesindeki satır kalır.",
    );
    expect(h.remove).toHaveBeenCalledExactlyOnceWith([{ tool: "claude", id: "c" }]);
  });

  it("çöpe taşınamayan yerinde, düzeniyle; kaç tane olduğu söyleniyor", async () => {
    scan(S, session(B));
    h.meta = { names: { [`claude:${A}`]: "Ödeme" } };
    await basla();
    h.remove.mockResolvedValueOnce([{ tool: "claude", id: B }]);
    await remove(S, session(B));
    expect(meta().names).toEqual({ [`claude:${A}`]: "Ödeme" });
    expect(useStore.getState().ui.toast?.text).toBe("1 session silinemedi");
    h.remove.mockRejectedValueOnce("ev klasoru bulunamadi");
    expect(await remove(S)).toEqual([]);
  });
});

describe("tazeleme", () => {
  it("yeni klasöre geçince projesi soruluyor; başlık değişince değil", async () => {
    await basla();
    const once = h.scans;
    useStore.getState().updateTab("t1", { title: "⠋ düşünüyor" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.scans).toBe(once);
    useStore.getState().updateTab("t1", { cwd: "/w/yeni" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.scans).toBe(once + 1);
  });

  it("pencereye dönünce", async () => {
    await basla();
    const once = h.scans;
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(h.scans).toBe(once + 1);
  });
});

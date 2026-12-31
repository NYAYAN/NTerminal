// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentRun } from "../lib/agentSessions";
import type { AgentScan, Group, JobNotice, JobView, TabState, TurnEnded } from "../types";

/**
 * Claude turunu bitirince bildirim çıkıyor mu ve tıklayınca sekme GÖRÜNÜYOR mu.
 *
 * İki ayrı hata sınıfı var: bakılan sekme için rahatsız etmek ve tıklayınca
 * açılan sekmenin bir sayfanın (Portlar, "Tüm sessionlar") altında kalması.
 */

const h = vi.hoisted(() => ({
  scan: null as AgentScan | null,
  shown: vi.fn(async (_tab: string, _title: string, _lines: string[]) => {}),
  ended: null as ((turn: TurnEnded) => void) | null,
  notice: null as ((notice: JobNotice) => void) | null,
  click: null as ((tabId: string) => void) | null,
  stopped: 0,
}));

vi.mock("../lib/ipc", () => ({
  api: new Proxy(
    { agentSessions: async () => h.scan, notifyShow: h.shown } as Record<string, unknown>,
    { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
  ),
  onTurnEnded: async (handler: typeof h.ended) => {
    h.ended = handler;
    return () => void h.stopped++;
  },
  onJobNotice: async (handler: typeof h.notice) => {
    h.notice = handler;
    return () => void h.stopped++;
  },
  onNoticeClick: async (handler: typeof h.click) => {
    h.click = handler;
    return () => void h.stopped++;
  },
  onPtyData: async () => () => {},
  onPtyExit: async () => () => {},
}));

const { useStore } = await import("./useStore");
const { useAgents } = await import("./useAgents");
const { useJobs } = await import("./useJobs");
const { startTurnNotices } = await import("./turnNotices");
const { emptyMeta, renameSession } = await import("../lib/agentMeta");

const tab = (id: string, cwd: string, customTitle: string | null = null) =>
  ({ id, title: "powershell", customTitle, cwd, lastCommand: "claude", profileId: "p" }) as TabState;
const group = (id: string, name: string, tabs: TabState[]) =>
  ({ id, name, tabs, activeTabId: tabs[0].id }) as Group;

let stop = () => {};
let focused = true;
const bitti = async (tabId: string) => {
  h.ended!({ tabId, sessionId: "s1" });
  await vi.waitFor(() => expect(h.shown).toHaveBeenCalled(), { interval: 5 });
};

beforeEach(() => {
  h.shown.mockClear();
  h.stopped = 0;
  focused = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  h.scan = {
    revision: "1",
    tools: ["claude"],
    folders: [],
    sessions: [{ tool: "claude", id: "s1", title: "Ödeme hatasını düzelt" }],
  } as unknown as AgentScan;
  useAgents.setState({ meta: emptyMeta(), scan: null, refreshedAt: 0 });
  useStore.setState({
    activeGroupId: "g1",
    groups: [
      group("g1", "Portal", [tab("t1", "C:/is/web"), tab("t2", "C:/is/api", "Sunucu")]),
      group("g2", "Survey", [tab("t3", "C:/is/anket")]),
    ],
  });
  useStore.getState().setUi({ page: null, settingsOpen: false, treeOpen: false, viewerPath: null });
  stop = startTurnNotices();
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe("Claude bitirdi bildirimi", () => {
  it("başka sekmedeki Claude için sekme, session, grup ve proje yazıyor", async () => {
    await bitti("t2");
    // Sekmenin elle verilmiş adı projeyi söylemiyor: klasör de satırda.
    expect(h.shown.mock.calls).toEqual([
      ["t2", "Sunucu: Claude bitirdi", ["Ödeme hatasını düzelt", "Portal · api"]],
    ]);
  });

  it("klasör sekmenin adıysa yinelenmiyor; session'a verilen ad kazanıyor", async () => {
    useAgents.setState({ meta: renameSession(emptyMeta(), "claude:s1", "Anket raporu") });
    await bitti("t3");
    expect(h.shown.mock.calls).toEqual([["t3", "anket: Claude bitirdi", ["Anket raporu", "Survey"]]]);
  });

  it("bakılan sekme için çıkmıyor", async () => {
    h.ended!({ tabId: "t1", sessionId: "s1" });
    await new Promise((r) => setTimeout(r, 20));
    expect(h.shown).not.toHaveBeenCalled();
  });

  it("etkin sekme görünmüyorsa çıkıyor", async () => {
    focused = false;
    await bitti("t1");
    expect(h.shown).toHaveBeenCalledTimes(1);
    focused = true;
    for (const ui of [
      { page: "ports" as const },
      { column: "sessions" as const, page: "session" as const },
      { column: "tabs" as const, page: null, settingsOpen: true },
      { settingsOpen: false, treeOpen: true, viewerPath: "C:/is/web/a.ts" },
    ]) {
      useStore.getState().setUi(ui);
      h.shown.mockClear();
      await bitti("t1");
      expect(h.shown, JSON.stringify(ui)).toHaveBeenCalledTimes(1);
    }
  });

  it("ad okunurken kapanan sekme için çıkmıyor", async () => {
    h.ended!({ tabId: "t3", sessionId: "s1" });
    useStore.setState({ groups: useStore.getState().groups.slice(0, 1) });
    await new Promise((r) => setTimeout(r, 20));
    expect(h.shown).not.toHaveBeenCalled();
  });
});

it("sekmede, grupta ya da zilde kapatılınca çıkmıyor; açılınca yine çıkıyor", async () => {
  const { updateTab, updateGroup, patchBehavior } = useStore.getState();
  const switches: [string, (on: boolean) => void][] = [
    ["sekme", (on) => updateTab("t2", { muted: !on })],
    ["grup", (on) => updateGroup("g1", { muted: !on })],
    ["zil", (on) => void patchBehavior({ notifyClaudeDone: on })],
  ];
  for (const [name, set] of switches) {
    h.ended!({ tabId: "t2", sessionId: "s1" });
    set(false); // Session'ın adı okunurken kapatılan da sayılıyor.
    await new Promise((r) => setTimeout(r, 20));
    expect(h.shown, name).not.toHaveBeenCalled();
    set(true);
    await bitti("t2");
    h.shown.mockClear();
  }
});

describe("bildirime tıklamak", () => {
  it("başka gruptaki sekmeyi açıyor, üstünü örtenleri kapatıyor", () => {
    for (const page of ["ports", "session"] as const) {
      useStore.setState({ activeGroupId: "g1" });
      useStore.getState().setUi({ column: page === "session" ? "sessions" : "tabs", page, settingsOpen: true, treeOpen: true, viewerPath: "a.ts" });
      h.click!("t3");
      expect(useStore.getState().activeTab()?.tab.id).toBe("t3");
      expect(useStore.getState().ui).toMatchObject({
        page: null,
        settingsOpen: false,
        treeOpen: false,
      });
    }
  });

  it("zaten etkin olan sekmenin üstündeki sayfayı da kapatıyor", () => {
    useStore.getState().setUi({ page: "ports" });
    h.click!("t1");
    expect(useStore.getState().ui.page).toBe(null);
  });

  it("dosya açık değilken klasör ağacına dokunmuyor", () => {
    useStore.getState().setUi({ treeOpen: true, viewerPath: null });
    h.click!("t2");
    expect(useStore.getState().ui.treeOpen).toBe(true);
  });

  it("kapanmış sekmenin bildirimi hiçbir şeyi değiştirmiyor", () => {
    useStore.getState().setUi({ page: "ports" });
    h.click!("yok");
    expect(useStore.getState().ui.page).toBe("ports");
    expect(useStore.getState().activeTab()?.tab.id).toBe("t1");
  });
});

describe("işlerin bildirimi", () => {
  const behavior = (jobNotify: boolean) => {
    const { settings } = useStore.getState();
    useStore.setState({
      settings: { ...settings, behavior: { ...settings.behavior, jobNotify } },
    });
  };
  /** Bildirimi verir ve gösterilenleri döner. */
  const haber = async (patch: Partial<JobNotice> = {}) => {
    h.shown.mockClear();
    h.notice!({
      kind: "question",
      jobId: "j1",
      title: "Fatura ekranı",
      groupId: "g2",
      projectPath: "C:/is/anket",
      problem: null,
      text: "KDV oranı kaç?",
      ...patch,
    });
    await Promise.resolve();
    return h.shown.mock.calls;
  };

  beforeEach(() => {
    behavior(true);
    useJobs.setState({
      chosen: null,
      view: {
        readOnly: false,
        trouble: null,
        at: 0,
        paused: false,
        reopened: null,
        jobs: [{ id: "j1", state: "question", sessionId: "s9" } as JobView],
      },
    });
  });

  it("işi hedef gösteriyor; sorunun kendisi ve projesi satırlarda", async () => {
    expect(await haber()).toEqual([
      ["job:j1", "“Fatura ekranı” soru sordu", ["KDV oranı kaç?", "Survey"]],
    ]);
  });

  it("ayar kapalıyken ve sayfaya bakılırken çıkmıyor", async () => {
    behavior(false);
    expect(await haber()).toEqual([]);
    behavior(true);
    useStore.getState().setUi({ page: "jobs" });
    expect(await haber()).toEqual([]);
    // Sayfa açık ama pencere arkada, ya da üstünde ayarlar var.
    focused = false;
    expect(await haber()).toHaveLength(1);
    focused = true;
    useStore.getState().setUi({ settingsOpen: true });
    expect(await haber()).toHaveLength(1);
  });

  it("zil ya da projenin grubu kapalıyken çıkmıyor; başka grubunki sayılmıyor", async () => {
    const { patchBehavior, updateGroup } = useStore.getState();
    void patchBehavior({ notifyClaudeDone: false });
    expect(await haber()).toEqual([]);
    void patchBehavior({ notifyClaudeDone: true });
    updateGroup("g2", { muted: true });
    expect(await haber()).toEqual([]);
    updateGroup("g2", { muted: false });
    updateGroup("g1", { muted: true });
    expect(await haber()).toHaveLength(1);
    updateGroup("g1", { muted: false });
  });

  it("durdurulamayan iş sayfaya bakılırken ve ayar kapalıyken de söyleniyor", async () => {
    const failed = {
      kind: "stopFailed",
      text: "",
      problem: { code: "timeout", text: "" },
    } as const;
    const toast = () => useStore.getState().ui.toast;
    useStore.getState().setUi({ toast: null });
    expect(await haber(failed)).toHaveLength(1);
    expect(toast()).toBe(null);
    behavior(false);
    expect(await haber(failed)).toEqual([]);
    const text = "“Fatura ekranı” durdurulamadı. Claude yanıt vermedi.";
    expect(toast()).toMatchObject({ tone: "err", text });
    behavior(true);
    useStore.getState().setUi({ page: "jobs", toast: null });
    expect(await haber(failed)).toEqual([]);
    expect(toast()?.text).toBe(text);
    useStore.getState().setUi({ toast: null });
  });

  it("işin sekmesine bakılırken çıkmıyor", async () => {
    const run = { tabId: "t1", groupId: "g1", tool: "claude", sessionId: "s9" } as AgentRun;
    useAgents.setState({ runs: { t1: run } });
    expect(await haber()).toEqual([]);
    useStore.setState({ activeGroupId: "g2" });
    expect(await haber()).toHaveLength(1);
    useAgents.setState({ runs: {} });
  });

  it("tıklayınca İşler sayfası o işle açılıyor, üstünü örtenler kapanıyor", () => {
    useStore.getState().setUi({ settingsOpen: true, treeOpen: true, viewerPath: "a.ts" });
    h.click!("job:j1");
    expect(useJobs.getState().chosen).toEqual({ kind: "job", id: "j1" });
    expect(useStore.getState().ui).toMatchObject({
      page: "jobs",
      settingsOpen: false,
      treeOpen: false,
    });
  });
});

it("durdurulunca dinleyicilerin üçü de bırakılıyor", async () => {
  await Promise.resolve();
  stop();
  expect(h.stopped).toBe(3);
});

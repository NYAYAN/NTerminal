// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentScan, Group, TabState, TurnEnded } from "../types";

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
  onNoticeClick: async (handler: typeof h.click) => {
    h.click = handler;
    return () => void h.stopped++;
  },
  onPtyData: async () => () => {},
  onPtyExit: async () => () => {},
}));

const { useStore } = await import("./useStore");
const { useAgents } = await import("./useAgents");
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

it("durdurulunca iki dinleyici de bırakılıyor", async () => {
  await Promise.resolve();
  stop();
  expect(h.stopped).toBe(2);
});

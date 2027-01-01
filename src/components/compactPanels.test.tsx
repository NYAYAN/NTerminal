// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AgentSession,
  Favorite,
  GitChange,
  Group,
  HistoryEntry,
  OpenPort,
  TabState,
} from "../types";

/**
 * Sıkı tasarımın yan paneli, sayfaları ve küçük parçaları. Ana ekran
 * `compact.test.tsx`te, Ayarlar `settingsPage.test.tsx`te.
 *
 * Kartların yerini tek satırlar aldı; satırdan kalkan her bilgi ve düğme ya
 * seçilenin ayrıntısında ya sağ tık menüsünde olmalı. Buradaki testler o
 * "sessizce kaybolmadı" sözünü bağlıyor.
 */

const h = vi.hoisted(() => ({
  entries: [] as unknown[],
  favorites: [] as unknown[],
  ports: [] as unknown[],
  picked: null as string | null,
}));

vi.mock("../lib/ipc", () => ({
  api: new Proxy(
    {
      historyQuery: async () => ({
        entries: h.entries,
        total: h.entries.length,
        grandTotal: h.entries.length,
      }),
      favoritesList: async () => h.favorites,
      openPorts: async () => h.ports,
      projectsScan: async () => [],
    } as Record<string, unknown>,
    { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
  ),
  onPtyData: async () => () => {},
  onPtyExit: async () => () => {},
}));
vi.mock("../lib/pickFolder", () => ({
  pickFolder: async () => h.picked,
  pickJson: async () => null,
}));

const { emptyMeta } = await import("../lib/agentMeta");
const { setLanguage } = await import("../lib/i18n");
const { sessions, useStore } = await import("../store/useStore");
const { useAgents } = await import("../store/useAgents");
const { usePorts } = await import("../store/usePorts");
const { BackupPanel } = await import("./BackupPanel");
const { CompactSidebar } = await import("./CompactSidebar");
const { PortsPage } = await import("./PortsPage");
const { SessionBoard } = await import("./SessionBoard");
const { SidePanel } = await import("./SidePanel");
const { Toast } = await import("./Toast");

const CWD = "C:\\Projeler\\web";
const initial = useStore.getState();
const agents = useAgents.getState();
const ports = usePorts.getState();

function tab(id: string, patch: Partial<TabState> = {}): TabState {
  return {
    id,
    title: id,
    customTitle: null,
    profileId: "p1",
    cwd: CWD,
    createdAt: 0,
    lastActiveAt: 0,
    hasScrollback: false,
    lastCommand: null,
    locked: false,
    ...patch,
  };
}

function group(id: string, tabs: TabState[], patch: Partial<Group> = {}): Group {
  return {
    id,
    name: id,
    color: null,
    icon: null,
    collapsed: false,
    favorite: false,
    ungrouped: false,
    defaultProfileId: null,
    defaultCwd: null,
    env: {},
    activeTabId: tabs[0]?.id ?? null,
    tabs,
    ...patch,
  };
}

const state = () => useStore.getState();
const ui = () => state().ui;
const texts = (els: Iterable<Element>) => [...els].map((el) => el.textContent);
const byName = (root: ParentNode, name: string) =>
  [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent === name || b.getAttribute("aria-label") === name || b.title === name,
  );
const press = (root: ParentNode, name: string) => {
  const button = byName(root, name);
  if (!button) throw new Error(`düğme yok: ${name}`);
  fireEvent.click(button);
};
const menuLabels = () => texts(document.querySelectorAll(".ctx-menu .ctx-label"));
const choose = (name: string) =>
  fireEvent.click(
    [...document.querySelectorAll<HTMLElement>(".ctx-menu .ctx-item")].find(
      (el) => el.querySelector(".ctx-label")?.textContent === name,
    )!,
  );

/** Seçilenin düğmeleri: panelin dibindeki çubuk. */
const acts = (root: ParentNode) => [
  ...root.querySelectorAll<HTMLButtonElement>(".panel-detail .panel-acts button"),
];

/** jsdom ölçü vermiyor; sayfanın genişliği buradan (14 px yazıyla rem'e bölünüyor). */
function widthOf(px: number) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px);
}

beforeEach(() => {
  setLanguage("tr");
  h.entries = [];
  h.favorites = [];
  h.ports = [];
  h.picked = null;
  const { appearance } = initial.settings;
  useStore.setState({
    ready: true,
    groups: [group("Web", [tab("t1")])],
    activeGroupId: "Web",
    running: {},
    favorites: [],
    settings: {
      ...initial.settings,
      // Sekme açmak bir kabuk profili istiyor.
      defaultProfileId: "p1",
      appearance: { ...appearance, design: "compact", uiFontSize: 14, sidebarCollapsed: false },
    },
    ui: { ...initial.ui, settingsOpen: false },
  });
});

afterEach(() => {
  cleanup();
  sessions.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useStore.setState({ ...initial }, true);
  useAgents.setState(agents, true);
  usePorts.setState(ports, true);
});

async function panel(panelMode: "git" | "history" | "favorites") {
  useStore.setState({ ui: { ...ui(), historyOpen: true, panelMode } });
  const { container } = render(<SidePanel />);
  await act(async () => {});
  return container;
}

describe("yan panel", () => {
  it("kip sekmesi yok; her panel kendi başlığıyla, sayısıyla ve kapat düğmesiyle", async () => {
    for (const [mode, title] of [
      ["git", "Değişiklikler"],
      ["history", "Geçmiş"],
      ["favorites", "Favoriler"],
    ] as const) {
      const c = await panel(mode);
      expect(c.querySelector(".panel-tabs")).toBe(null);
      expect(c.querySelectorAll(".panel-head")).toHaveLength(1);
      expect(c.querySelector(".panel-head h2")!.textContent).toBe(title);
      press(c, "Paneli kapat");
      expect(ui().historyOpen).toBe(false);
      cleanup();
    }
  });

  it("öteki tasarımlarda üç kipin sekmesi duruyor", async () => {
    const { settings } = state();
    for (const design of ["premium", "kokpit", "classic"] as const) {
      useStore.setState({
        settings: { ...settings, appearance: { ...settings.appearance, design } },
      });
      const c = await panel("git");
      expect(c.querySelectorAll(".panel-tabs button")).toHaveLength(3);
      expect(c.querySelector(".panel-head h2")).toBe(null);
      cleanup();
    }
  });

  it("değişiklik satırının bütün eylemleri sağ tıkta da var", async () => {
    const change = { status: "M", path: "src/sepet.ts", untracked: false } as GitChange;
    useStore.setState({
      gitInfo: {
        [CWD]: {
          branch: "main",
          detached: false,
          ahead: 0,
          behind: 0,
          upstream: null,
          unborn: false,
          staged: 0,
          stashCount: 0,
          changes: [change],
          root: CWD,
        },
      },
    });
    const c = await panel("git");
    expect(c.querySelector(".panel-head h2")!.textContent).toBe("Değişiklikler1");
    fireEvent.contextMenu(c.querySelector(".git-head")!);
    expect(menuLabels()).toEqual([
      "Dosyayı aç",
      "Farkı yeni pencerede göster",
      "Dosya yolunu kopyala",
      "Değişiklikleri geri al",
    ]);
  });
});

describe("geçmiş", () => {
  const entry = (id: string, command: string, startedAt: number, patch = {}): HistoryEntry => ({
    id,
    command,
    tabId: "t1",
    groupId: "Web",
    profileId: "p1",
    cwd: CWD,
    startedAt,
    durationMs: 4200,
    exitCode: 0,
    source: "shell",
    ...patch,
  });

  beforeEach(() => {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    h.entries = [
      entry("a", "npm test", noon.getTime(), { exitCode: 1 }),
      entry("b", "git status", noon.getTime() - 60_000),
      entry("c", "npm run build", noon.getTime() - 24 * 3600_000),
    ];
  });

  it("kayıtlar güne göre başlıklı, kayıt başına tek satır; hatanın kodu satırda", async () => {
    const c = await panel("history");
    const list = c.querySelector(".panel-list")!;
    expect(list.querySelectorAll(".panel-day")).toHaveLength(2);
    expect([...list.children].map((el) => el.classList[0])).toEqual([
      "panel-day",
      "nav-row",
      "nav-row",
      "panel-day",
      "nav-row",
    ]);
    const rows = list.querySelectorAll(".nav-row");
    expect(texts(list.querySelectorAll(".nav-name"))).toEqual([
      "npm test",
      "git status",
      "npm run build",
    ]);
    expect(rows[0].querySelector(".err")!.textContent).toContain("1");
    expect(rows[1].querySelector(".err")).toBe(null);
  });

  it("klasör, süre ve düğmeler yalnızca seçilenin ayrıntısında; çoklu seçimde tek kayıtlık işler yok", async () => {
    const c = await panel("history");
    const rows = c.querySelectorAll<HTMLElement>(".nav-row");
    const detail = c.querySelector(".panel-detail")!;
    expect(detail.textContent).not.toContain("web");

    fireEvent.click(rows[0]);
    expect(detail.textContent).toContain("web");
    expect(texts(detail.querySelectorAll(".panel-acts button:not(.icon-btn)"))).toEqual([
      "Yaz",
      "Çalıştır",
      "Kopyala",
    ]);
    expect(byName(detail, "Seçili kayıtları geçmişten sil")).toBeDefined();

    fireEvent.click(rows[1], { ctrlKey: true });
    expect(texts(c.querySelectorAll(".panel-acts button:not(.icon-btn)"))).toEqual([
      "Çalıştır",
      "Kopyala",
    ]);
  });

  /* Çubuk seçince açılsa dipteki satırın yerine "Çalıştır" geliyor: çift tıkın
     ikinci tıkı ona düşüyor ve komut koşuyordu. */
  it("düğmelerin çubuğu seçimden önce de yerinde ama basılmıyor; çift tık yalnız yazıyor", async () => {
    const insertCommand = vi.fn();
    useStore.setState({ insertCommand });
    sessions.set("t1", {} as never);
    const c = await panel("history");
    const bar = c.querySelector(".panel-detail");
    expect(acts(c).map((b) => b.disabled)).toEqual([true, true, true, true]);

    const last = c.querySelectorAll<HTMLElement>(".nav-row")[2];
    fireEvent.click(last);
    expect(c.querySelector(".panel-detail")).toBe(bar);
    expect(acts(c).some((b) => b.disabled)).toBe(false);
    fireEvent.doubleClick(last);
    expect(insertCommand.mock.calls).toEqual([["npm run build", false]]);
  });

  it("seyrek üç iş ⋯ menüsünde; tekrarları gizleme orada açılıp kapanıyor", async () => {
    const c = await panel("history");
    press(c, "Geçmiş seçenekleri");
    expect(menuLabels()).toEqual([
      "Tekrarları gizle",
      "Listedekilerin hepsini kopyala",
      "Bu kapsamdaki geçmişi temizle",
    ]);
    const before = state().settings.behavior.historyDedupe;
    await act(async () => void choose("Tekrarları gizle"));
    expect(state().settings.behavior.historyDedupe).toBe(!before);
  });
});

describe("favoriler", () => {
  const favorite = (id: string, command: string, patch: Partial<Favorite> = {}) =>
    ({
      id,
      command,
      label: null,
      note: null,
      groupId: null,
      folder: null,
      cwd: null,
      alias: null,
      usedCount: 0,
      lastUsedAt: null,
      createdAt: 0,
      ...patch,
    }) as Favorite;

  it("adın yanında komutu; klasör, not ve düzenleme seçilenin ayrıntısında", async () => {
    useStore.setState({
      favorites: [
        favorite("a", "npm run dev", { label: "Sunucu", note: "5173", usedCount: 3, cwd: CWD }),
        favorite("b", "git pull"),
      ],
    });
    const c = await panel("favorites");
    const rows = c.querySelectorAll<HTMLElement>(".fav-item");
    expect(texts(rows[0].querySelectorAll(".nav-name, .nav-note"))).toEqual([
      "Sunucu",
      "npm run dev",
    ]);
    expect(texts(rows[1].querySelectorAll(".nav-name, .nav-note"))).toEqual(["git pull"]);
    expect(c.querySelector(".panel-foot")).toBe(null);
    // Geçmişteki gibi: çubuk baştan yerinde, seçene kadar basılmıyor.
    const detail = c.querySelector<HTMLElement>(".panel-detail")!;
    expect(acts(c).map((b) => b.disabled)).toEqual([true, true, true, true]);

    fireEvent.click(rows[0]);
    expect(acts(c).some((b) => b.disabled)).toBe(false);
    for (const text of ["npm run dev", "web", "3×", "5173"]) {
      expect(detail.textContent).toContain(text);
    }
    fireEvent.click(within(detail).getByRole("button", { name: "Düzenle…" }));
    expect(c.querySelector<HTMLInputElement>(".fav-form input, .fav-form textarea")).not.toBe(null);
  });

  it("boşken ne yapılacağını başlıktaki düğmeyle birlikte söylüyor", async () => {
    const c = await panel("favorites");
    expect(c.querySelector(".hint")!.textContent).not.toBe("");
    press(c.querySelector(".panel-head")!, "+ Favori");
    expect(c.querySelector(".fav-form")).not.toBe(null);
  });
});

describe("Tüm sessionlar", () => {
  const MIN = 60_000;
  const session = (id: string, age: number, patch: Partial<AgentSession> = {}) =>
    ({
      tool: "claude",
      id,
      title: id,
      cwd: CWD,
      folderKey: CWD,
      root: CWD,
      rootKey: CWD,
      branch: "main",
      createdAt: Date.now() - age * MIN,
      updatedAt: Date.now() - age * MIN,
      origin: "app",
      open: null,
      activity: null,
      missing: false,
      ...patch,
    }) satisfies AgentSession;

  async function board(px: number) {
    widthOf(px);
    useStore.setState({ ui: { ...ui(), page: "session", column: "sessions" } });
    useAgents.setState({
      meta: emptyMeta(),
      apps: ["claude"],
      runs: {},
      refresh: async () => {},
      scan: {
        revision: "1",
        tools: ["claude"],
        folders: [{ path: CWD, folderKey: CWD, root: CWD, rootKey: CWD }],
        sessions: [
          session("Sepet hatası", 1, { activity: "waiting" }),
          session("Kargo ekranı", 5, { activity: "busy" }),
          session("Sürüm notu", 90),
        ],
      },
    });
    const { container } = render(<SessionBoard />);
    await act(async () => {});
    return container;
  }
  const names = (c: HTMLElement) => [...new Set(texts(c.querySelectorAll(".board-name")))];
  const filters = (c: HTMLElement) => c.querySelector('[role=group][aria-label="Duruma göre süz"]');
  const chosen = (c: HTMLElement) =>
    c.querySelector('.board-row[aria-pressed="true"] .board-name')?.textContent;

  it("tam sayfa: duruma göre süzülüyor, sayılar başlıkta, ilk satır seçili", async () => {
    const c = await board(1400);
    expect(c.querySelector(".page.board")).not.toBe(null);
    expect(texts(filters(c)!.querySelectorAll("button"))).toEqual([
      "Hepsi3",
      "Sizi bekliyor1",
      "Çalışıyor1",
    ]);
    // Ayrıntı boş açılmıyor.
    expect(chosen(c)).toBe("Sepet hatası");
    expect(c.querySelector(".board-detail")!.textContent).toContain("Sepet hatası");

    fireEvent.click(filters(c)!.querySelectorAll("button")[2]);
    expect(names(c)).toEqual(["Kargo ekranı"]);
    expect(chosen(c)).toBe("Kargo ekranı");
    // Süzgeç sayıları süzülmüş listeden değil, hepsinden.
    expect(filters(c)!.querySelector("button")!.textContent).toBe("Hepsi3");
  });

  it("dar pencerede süzgeç yok, ayrıntı seçince üste geliyor, Esc listeye döndürüyor", async () => {
    const c = await board(640);
    expect(filters(c)).toBe(null);
    expect(c.querySelector(".board-detail")).toBe(null);
    const row = [...c.querySelectorAll<HTMLElement>(".board-row")].at(-1)!;
    fireEvent.click(row);
    expect(c.querySelector(".board-detail.over")).not.toBe(null);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(c.querySelector(".board-detail")).toBe(null);
    expect(ui().page).toBe("session");
  });
});

describe("Portlar", () => {
  const port = (number: number): OpenPort => ({
    port: number,
    exposed: false,
    pid: number,
    process: "postgres",
    tabId: null,
    folder: null,
    own: false,
    system: false,
  });

  async function page(px: number) {
    widthOf(px);
    h.ports = [port(5432)];
    useAgents.setState({ meta: emptyMeta() });
    usePorts.setState({ ports: null, projects: null, lan: null, waiting: {}, built: {} });
    useStore.setState({ ui: { ...ui(), page: "ports" } });
    const { container } = render(<PortsPage />);
    await act(async () => {});
    return container;
  }
  const columns = (c: HTMLElement) => c.querySelectorAll(".ports-row:last-child > *").length;

  it("liste daralınca iki sütun kalkıyor; düğmeler ve ayrıntı duruyor", async () => {
    const wide = columns(await page(1900));
    cleanup();
    const c = await page(1100);
    expect(columns(c)).toBe(wide - 2);
    expect(c.querySelector(".ports-row .ports-tools button")).not.toBe(null);
    expect(c.querySelector(".ports-detail")!.textContent).toContain("5432");
  });
});

describe("ilk açılış", () => {
  const box = (c: HTMLElement) => c.querySelector<HTMLElement>(".first-steps");

  it("yalnızca proje eklenmemişken görünüyor", () => {
    const { container, rerender } = render(<CompactSidebar />);
    expect(box(container)).not.toBe(null);
    for (const groups of [
      [group("A", [tab("1")]), group("B", [])],
      [group("A", [tab("1")], { defaultCwd: CWD })],
      [group("A", [tab("1"), tab("2")])],
    ]) {
      act(() => useStore.setState({ groups }));
      rerender(<CompactSidebar />);
      expect(box(container)).toBe(null);
    }
  });

  it("klasör eklemek o klasörde çalışan bir grup ve içinde bir sekme açıyor", async () => {
    h.picked = "C:\\Projeler\\sepet";
    const { container } = render(<CompactSidebar />);
    await act(async () => press(box(container)!, "Klasör ekle…"));
    const added = state().groups.at(-1)!;
    expect([added.name, added.defaultCwd]).toEqual(["sepet", h.picked]);
    expect(added.tabs.map((t) => t.cwd)).toEqual([h.picked]);
    expect(box(container)).toBe(null);
  });

  it("klasör seçmekten vazgeçince hiçbir şey eklenmiyor", async () => {
    const { groups } = state();
    const { container } = render(<CompactSidebar />);
    await act(async () => press(box(container)!, "Klasör ekle…"));
    expect(state().groups).toBe(groups);
  });

  it("yedek bağlantısı Ayarlar'ı içe almayla açıyor, bir kez", async () => {
    const { container } = render(<CompactSidebar />);
    press(box(container)!, "Bir yedekten geri yükle");
    expect(ui()).toMatchObject({ settingsOpen: true, settingsSection: "backup" });
    cleanup();

    const pressed = () => document.querySelector('.backup-mode [aria-pressed="true"]')!.textContent;
    render(<BackupPanel />);
    await act(async () => {});
    expect(pressed()).toBe("İçe al");
    cleanup();
    render(<BackupPanel />);
    await act(async () => {});
    expect(pressed()).not.toBe("İçe al");
  });
});

describe("bildirim", () => {
  const show = (tone: "ok" | "err" | "info") =>
    useStore.setState({ ui: { ...ui(), toast: { text: "Kopyalandı", tone } } });

  it("türünün simgesi ve kapatma düğmesi var", () => {
    for (const tone of ["ok", "err", "info"] as const) {
      show(tone);
      const { container } = render(<Toast />);
      expect(container.querySelector(".toast > svg")).not.toBe(null);
      press(container, "Kapat");
      expect(ui().toast).toBe(null);
      cleanup();
    }
  });

  it("öteki tasarımlarda yalnızca metin", () => {
    const { settings } = state();
    useStore.setState({
      settings: { ...settings, appearance: { ...settings.appearance, design: "kokpit" } },
    });
    show("ok");
    const { container } = render(<Toast />);
    expect(container.innerHTML).toBe('<div class="toast ok">Kopyalandı</div>');
  });
});

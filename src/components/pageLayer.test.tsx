// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Group, OpenPort, Profile, TabState } from "../types";

/**
 * Terminalin üstünde açılan tam sayfa ("Portlar ve projeler").
 *
 * Sayfa bir KATMAN: altındaki sütun ve terminal yerinde duruyor. Sütun
 * kapansaydı terminalin genişliği değişir, kabuk ekranı yeniden çizerdi.
 * Altta kalan da tuş ve odak almamalı: görünmeyen terminale Ctrl+V gitmesin.
 */

const POSTGRES: OpenPort = {
  port: 5432,
  exposed: false,
  pid: 7,
  process: "postgres",
  tabId: null,
  folder: null,
  own: false,
  system: false,
};

vi.mock("../lib/ipc", async (original) => {
  const actual = await original<Record<string, unknown>>();
  const listeners = Object.keys(actual).filter((name) => /^on[A-Z]/.test(name));
  return {
    ...actual,
    ...Object.fromEntries(listeners.map((name) => [name, async () => () => {}])),
    api: new Proxy(
      {
        openPorts: async () => [POSTGRES],
        projectsScan: async () => [],
        jobsState: async () => ({ readOnly: false, trouble: null, at: 1, paused: false, reopened: null, jobs: [] }),
      } as Record<string, unknown>,
      { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
    ),
  };
});
vi.mock("@tauri-apps/api/window", () => {
  const listen = async () => () => {};
  const window_ = new Proxy(
    {},
    { get: (_, prop) => (String(prop).startsWith("on") ? listen : async () => false) },
  );
  return { getCurrentWindow: () => window_ };
});
// Kabuğu olmayan terminal alanı; odağı ve ölçüsü burada sınanmıyor.
vi.mock("./TerminalArea", () => ({ TerminalArea: () => <div data-testid="terminal" /> }));

const { setLanguage } = await import("../lib/i18n");
const { setPlatform } = await import("../lib/platform");
const { useStore } = await import("../store/useStore");
let App: typeof import("../App").App;
beforeAll(async () => {
  ({ App } = await import("../App"));
}, 60_000);

function tab(id: string): TabState {
  return {
    id,
    title: id,
    customTitle: null,
    profileId: "p1",
    cwd: null,
    createdAt: 0,
    lastActiveAt: 0,
    hasScrollback: false,
    lastCommand: null,
    locked: false,
  };
}

const group = (id: string, tabs: TabState[]): Group => ({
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
  activeTabId: tabs[0].id,
  tabs,
});

/** Windows'un varsayılanları (`model.rs`). */
const KEYS = {
  closeTab: "Ctrl+W",
  nextTab: "Ctrl+Tab",
  findInTerminal: "Ctrl+Shift+F",
  toggleLock: "Ctrl+Shift+L",
  clearTerminal: "Ctrl+Shift+K",
  copy: "Ctrl+Shift+C",
  paste: "Ctrl+Shift+V",
};

const PROFILE: Profile = {
  id: "p1",
  name: "PowerShell 7",
  kind: "pwsh",
  shell: "pwsh.exe",
  args: [],
  cwd: null,
  env: {},
  shellIntegration: true,
  color: "#58a6ff",
  icon: null,
  unavailable: false,
};

const start = useStore.getState();
const ui = () => useStore.getState().ui;
const activeTab = () => useStore.getState().activeTab()?.tab.id;
const tabs = () => useStore.getState().groups.flatMap((g) => g.tabs.map((item) => item.id));
const page = () => screen.queryByRole("region", { name: "Portlar ve projeler" });
const SEARCH = "Port, proje ya da program ara";
const row = () => document.querySelector(".ports-row")!;
const menu = () => document.querySelector(".ctx-menu");
const covered = (selector: string) => document.querySelector(selector)!.hasAttribute("inert");

async function app(design: "kokpit" | "classic" = "kokpit") {
  const { settings } = useStore.getState();
  const appearance = { ...settings.appearance, design, sidebarCollapsed: false };
  useStore.setState({ settings: { ...settings, appearance } });
  render(<App />);
  await act(async () => {});
}

const openPage = () => act(async () => useStore.getState().setUi({ page: "ports" }));
/** "Ctrl+Shift+W" ya da tek tuş, odaktaki öğede. */
const press = (combo: string) =>
  act(async () => {
    const key = combo.split("+").at(-1)!;
    const code = key.length === 1 ? `Key${key}` : key;
    const mods = { ctrlKey: combo.includes("Ctrl+"), shiftKey: combo.includes("Shift+") };
    fireEvent.keyDown(document.activeElement!, { key, code, ...mods });
  });

beforeEach(() => {
  setLanguage("tr");
  setPlatform("windows");
  useStore.setState({
    ...start,
    ready: true,
    bootError: null,
    groups: [group("is", [tab("web"), tab("api")]), group("ev", [tab("ev")])],
    activeGroupId: "is",
    settings: {
      ...start.settings,
      profiles: [PROFILE],
      defaultProfileId: "p1",
      keybindings: KEYS,
    },
    ui: { ...start.ui, page: null },
  });
});

afterEach(cleanup);

describe("altındakiler", () => {
  it("Kokpit'te sütun da terminal de yerinde duruyor, ikisi de etkisiz", async () => {
    await app();
    const sidebar = document.querySelector(".sidebar");
    const terminal = screen.getByTestId("terminal");
    expect(sidebar).not.toBe(null);
    await openPage();
    expect(page()).not.toBe(null);
    expect(document.querySelector(".sidebar")).toBe(sidebar);
    expect(screen.getByTestId("terminal")).toBe(terminal);
    expect([covered(".column-slot"), covered(".main")]).toEqual([true, true]);
    await act(async () => useStore.getState().setUi({ page: null }));
    expect([covered(".column-slot"), covered(".main")]).toEqual([false, false]);
  });

  /** Klasik'te ray yok: gruplar da sayfayı açan düğme de yalnızca sütunda. */
  it("Klasik'te sayfa yalnızca terminalin üstünde, sütun kullanılıyor", async () => {
    await app("classic");
    await openPage();
    expect([covered(".column-slot"), covered(".main")]).toEqual([false, true]);
  });
});

/** Basılabilen düğme TEK yerde (`SidebarToggle`); sekme çubuğundaki sayfanın altında kalıyor. */
describe("kenar çubuğu düğmesi", () => {
  const reachable = () =>
    [...document.querySelectorAll(".sidebar-toggle")].filter((el) => !el.closest("[inert]"));
  const place = () => reachable().map((el) => el.parentElement!.className);
  const push = () => act(async () => void fireEvent.click(reachable()[0]));

  it("Klasik'te çubuk gizlenince sayfanın başlığında; sayfa açık kalıyor", async () => {
    await app("classic");
    await openPage();
    expect(place()).toEqual(["sidebar-head"]);
    await push();
    expect([place(), ui().page]).toEqual([["page-bar"], "ports"]);
    await push();
    expect([place(), ui().page]).toEqual([["sidebar-head"], "ports"]);
  });

  it("Kokpit'te sayfa sütunu örtüyor: yalnızca raydaki ağacın düğmesi kalıyor", async () => {
    await app();
    await openPage();
    expect(place()).toEqual([]);
    const { patchAppearance } = useStore.getState();
    await act(async () => patchAppearance({ railExpanded: true, railTabs: true }));
    expect(place()).toEqual(["grail-head"]);
    await push();
    expect([place(), ui().page]).toEqual([[], "ports"]);
  });
});

/** İşler aynı katmanda; formdaki tuşlar altta kalan terminale gitmemeli. */
describe("İşler sayfası", () => {
  const jobs = () => screen.queryByRole("region", { name: "İşler" });

  it("sütunu ve terminali örtüyor; Esc ve Ctrl+W kapatıyor", async () => {
    await app();
    for (const combo of ["Escape", "Ctrl+W"]) {
      await act(async () => useStore.getState().setUi({ page: "jobs" }));
      expect(jobs()).not.toBe(null);
      expect([covered(".column-slot"), covered(".main")]).toEqual([true, true]);
      await press(combo);
      expect(jobs()).toBe(null);
      expect(tabs()).toEqual(["web", "api", "ev"]);
    }
  });
});

describe("bildirim", () => {
  it("düğmesi işini yapıp bildirimi kapatıyor", async () => {
    await app();
    const run = vi.fn();
    await act(async () => useStore.getState().toast("Çıkarıldı", "info", { label: "Geri al", run }));
    fireEvent.click(screen.getByRole("button", { name: "Geri al" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(ui().toast).toBe(null);
  });
});

describe("kapatan", () => {
  it("Esc: önce üstündeki pencere, sonra sayfa", async () => {
    await app();
    await openPage();
    await act(async () => useStore.getState().setUi({ paletteOpen: true }));
    await press("Escape");
    expect([ui().paletteOpen, ui().page]).toEqual([false, "ports"]);
    await press("Escape");
    expect(ui().page).toBe(null);
  });

  it("Esc sağ tık menüsünü ve aramayı kapatıyor, sayfayı değil", async () => {
    await app();
    await openPage();
    fireEvent.contextMenu(row());
    expect(menu()).not.toBe(null);
    await press("Escape");
    expect([menu(), ui().page]).toEqual([null, "ports"]);
    const search = screen.getByRole<HTMLInputElement>("textbox", { name: SEARCH });
    search.focus();
    fireEvent.change(search, { target: { value: "543" } });
    await press("Escape");
    expect([search.value, ui().page]).toEqual(["", "ports"]);
    await press("Escape");
    expect(ui().page).toBe(null);
  });

  /** Dar pencerede ayrıntı listenin üstünde: ilk Esc yalnızca onu kapatıyor. */
  it("Esc dar pencerede önce ayrıntıyı kapatıyor", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
    try {
      await app();
      await openPage();
      await act(async () => void fireEvent.click(row()));
      const detail = () => screen.queryByRole("complementary", { name: "Ayrıntı" });
      expect(detail()).not.toBe(null);
      await press("Escape");
      expect([detail(), ui().page]).toEqual([null, "ports"]);
      await press("Escape");
      expect(ui().page).toBe(null);
    } finally {
      width.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("Ctrl+W sayfayı kapatıyor, arkadaki sekmeyi değil", async () => {
    await app();
    await openPage();
    await press(KEYS.closeTab);
    expect(ui().page).toBe(null);
    expect(tabs()).toEqual(["web", "api", "ev"]);
  });

  it("sekmeye ya da gruba gitmek, yenisini açmak; zaten etkin olan da", async () => {
    await app();
    const { setActiveTab, setActiveGroup, addTab, addGroup } = useStore.getState();
    const ways: [string, () => unknown][] = [
      ["öteki sekme", () => setActiveTab("api")],
      ["etkin sekme", () => setActiveTab("api")],
      ["öteki grup", () => setActiveGroup("ev")],
      ["etkin grup", () => setActiveGroup("ev")],
      ["yeni sekme", () => addTab({ groupId: "is" })],
      ["yeni grup", () => addGroup("Yeni")],
    ];
    for (const [name, go] of ways) {
      await openPage();
      await act(async () => void go());
      expect(ui().page, name).toBe(null);
    }
    // Kapanmış sekmeye gitmek bir şey göstermiyor.
    await openPage();
    await act(async () => setActiveTab("yok"));
    expect(ui().page).toBe("ports");
  });

  /** Düğmesine basılan panel sayfanın altında açılırsa hiçbir şey olmamış gibi görünüyor. */
  it("altında kalan bir panelin açılması; kapanması değil", async () => {
    await app();
    const { setUi, toggleColumn } = useStore.getState();
    for (const patch of [{ historyOpen: true }, { treeOpen: true }, { findOpen: true }]) {
      await openPage();
      await act(async () => setUi(patch));
      expect(ui().page, JSON.stringify(patch)).toBe(null);
    }
    await openPage();
    await act(async () => setUi({ historyOpen: false, toast: null }));
    expect(ui().page).toBe("ports");
    // Sayfanın altında açık duran "Tüm sessionlar": düğmesi kapatmıyor, gösteriyor.
    await act(async () => setUi({ column: "sessions", page: "ports" }));
    await act(async () => toggleColumn("sessions"));
    expect([ui().column, ui().page]).toEqual(["sessions", "session"]);
    await act(async () => toggleColumn("sessions"));
    expect(ui().column).toBe("tabs");
  });
});

describe("kısayollar", () => {
  it("görünmeyen terminale gitmiyor", async () => {
    await app();
    const spies = {
      pasteClipboard: vi.fn(async () => {}),
      stopRunning: vi.fn(),
      armStop: vi.fn(),
      toggleTabLock: vi.fn(),
    };
    useStore.setState({ ...spies, running: { web: true } } as never);
    await openPage();
    const { paste, toggleLock, clearTerminal, copy } = KEYS;
    for (const combo of [paste, toggleLock, clearTerminal, copy, "Ctrl+C"]) await press(combo);
    for (const [name, spy] of Object.entries(spies)) expect(spy, name).not.toHaveBeenCalled();
    expect(ui().page).toBe("ports");
  });

  it("terminalde arama tuşu sayfanın kutusuna", async () => {
    await app();
    await openPage();
    await press(KEYS.findInTerminal);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: SEARCH }));
    expect(ui().findOpen).toBe(false);
  });

  it("sekme seçen tuş sekmeyi gösteriyor", async () => {
    await app();
    await openPage();
    await press(KEYS.nextTab);
    expect([activeTab(), ui().page]).toEqual(["api", null]);
  });
});

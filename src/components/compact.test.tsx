// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "../lib/i18n";
import { looking, markFinished, sessions, useStore } from "../store/useStore";
import type { Appearance, Group, TabState } from "../types";
import { CompactSidebar } from "./CompactSidebar";
import { CompactStatus } from "./CompactStatus";
import { TitleCrumb, TitleTools } from "./CompactTitle";
import { TerminalArea } from "./TerminalArea";

/**
 * Sıkı tasarımın ana ekranı: tek ağaç, başlık çubuğundaki yer ve düğmeler, tek
 * durum satırı. İSTEK: "Bunu yeni tasarım olarak ekleyelim … Kişi isterse
 * görünümde bu tasarımı seçebilir olsun."
 *
 * Sekme şeridi ve grup kartları bu tasarımda YOK; yani geçiş, menü, ad
 * değiştirme, kapatma, sıralama ve taşıma buradan yapılabilmeli.
 */

function tab(id: string, patch: Partial<TabState> = {}): TabState {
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

const initial = useStore.getState();

function seed(
  groups: Group[],
  options: {
    appearance?: Partial<Appearance>;
    onlyFavorites?: boolean;
    state?: Partial<ReturnType<typeof useStore.getState>>;
  } = {},
) {
  const s = initial.settings;
  useStore.setState({
    groups,
    activeGroupId: groups[0]?.id ?? null,
    running: {},
    exited: {},
    finished: {},
    runLinks: {},
    settings: {
      ...s,
      appearance: { ...s.appearance, design: "compact", sidebarCollapsed: false, ...options.appearance },
      behavior: { ...s.behavior, showOnlyFavoriteGroups: options.onlyFavorites ?? false },
    },
    ui: { ...initial.ui },
    ...options.state,
  });
}

const state = () => useStore.getState();
const byId = (id: string) => state().groups.find((g) => g.id === id)!;
const tabIds = (groupId: string) => byId(groupId).tabs.map((x) => x.id).join(",");
const heads = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".nav-row.head:not(.add)")];
const rows = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".nav-row.leaf:not(.add)")];
const nameOf = (el: HTMLElement) => el.querySelector(".nav-name")?.textContent;
const markOf = (el: HTMLElement) =>
  el.querySelector(".tab-mark")?.className.replace("tab-mark", "").trim() || null;
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(".ctx-menu button.ctx-item")].find(
    (el) => el.querySelector(".ctx-label")?.textContent === label,
  )!;
const renameBox = () => document.querySelector<HTMLInputElement>("input.rename-input");
/** Kabuğu açılmış sekme: işareti boş daire değil. */
const opened = (id: string, extra = {}) =>
  sessions.set(id, { pid: 1, runUrls: () => [], runPorts: () => [], ...extra } as never);

function dataTransfer() {
  const data = new Map<string, string>();
  return {
    effectAllowed: "none",
    dropEffect: "none",
    setData: (format: string, value: string) => void data.set(format, value),
    getData: (format: string) => data.get(format) ?? "",
    setDragImage: () => {},
    types: [] as string[],
    items: [] as unknown[],
    files: [] as unknown[],
    clearData: () => void data.clear(),
  };
}

function layOut(els: HTMLElement[], height: number) {
  els.forEach((el, i) => {
    const top = i * height;
    el.getBoundingClientRect = () =>
      ({ left: 0, top, width: 200, height, right: 200, bottom: top + height, x: 0, y: top }) as DOMRect;
  });
}

function dragOverAt(el: Element, dt: ReturnType<typeof dataTransfer>, clientY: number) {
  const event = new MouseEvent("dragover", { bubbles: true, cancelable: true, clientX: 30, clientY });
  Object.defineProperty(event, "dataTransfer", { value: dt });
  return fireEvent(el, event);
}

beforeEach(() => {
  setLanguage("tr");
});

afterEach(() => {
  cleanup();
  sessions.clear();
  vi.restoreAllMocks();
  useStore.setState({ ...initial, groups: [], activeGroupId: null });
});

describe("ağaç", () => {
  it("bütün grupların sekmeleri tek listede; etkin sekme ve kapalı grup belli", () => {
    seed([
      group("Web", [tab("dev"), tab("test")]),
      group("Servis", [tab("sunucu")]),
      group("Arşiv", [tab("eski")], { collapsed: true }),
    ]);
    const { container } = render(<CompactSidebar />);
    expect(heads(container).map(nameOf)).toEqual(["Web", "Servis", "Arşiv"]);
    expect(rows(container).map(nameOf)).toEqual(["dev", "test", "sunucu"]);
    expect(rows(container).filter((el) => el.matches(".on")).map(nameOf)).toEqual(["dev"]);
    // Kapalı grubun sayısı başlığında.
    expect(heads(container)[2].querySelector(".nav-end")!.textContent).toBe("1");

    fireEvent.click(rows(container)[2]);
    expect(state().activeGroupId).toBe("Servis");
    fireEvent.click(heads(container)[2].querySelector(".nav-caret")!);
    expect(byId("Arşiv").collapsed).toBe(false);
    // Ok yalnızca açıyor: grup etkin olmuyor.
    expect(state().activeGroupId).toBe("Servis");
    fireEvent.click(heads(container)[0]);
    expect(state().activeGroupId).toBe("Web");
    // Çift tık adı değiştirmiyor.
    fireEvent.doubleClick(heads(container)[0]);
    expect(renameBox()).toBeNull();
  });

  it("işaret: çalışan, hatayla biten, bitmiş, açılmamış; kapalı grup en acilini taşıyor", () => {
    for (const id of ["a", "b", "c", "e", "f"]) opened(id);
    seed(
      [
        group("G", [tab("a"), tab("b"), tab("c"), tab("d"), tab("e")]),
        group("K", [tab("f"), tab("g")], { collapsed: true }),
      ],
      { state: { running: { a: true, f: true }, finished: { b: "fail", c: "ok", g: "fail" } } },
    );
    const { container } = render(<CompactSidebar />);
    expect(rows(container).map(markOf)).toEqual(["run", "fail", "done", "off", null]);
    expect(markOf(heads(container)[1])).toBe("fail");
    // Açık grupta sekmelerin kendisi görünüyor, başlığa işaret konmuyor.
    expect(markOf(heads(container)[0])).toBeNull();
  });

  it("biten sekmenin işareti yalnızca bakılmıyorken konuyor, bakınca kalkıyor", () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    seed([group("G", [tab("a"), tab("b")])]);
    expect(looking("a")).toBe(true);
    markFinished("a", "ok");
    markFinished("b", "fail");
    expect(state().finished).toEqual({ b: "fail" });
    markFinished("b", null);
    expect(state().finished).toEqual({});
  });

  it("orta tık kapatıyor, kilitli sekmeyi kapatmıyor", () => {
    const closeTab = vi.fn();
    seed([group("G", [tab("a"), tab("b", { locked: true })])], { state: { closeTab } });
    const { container } = render(<CompactSidebar />);
    for (const row of rows(container)) {
      fireEvent(row, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
    }
    expect(closeTab.mock.calls).toEqual([["a"]]);
    // Kilitlide × yerine kilit var.
    expect(rows(container)[1].querySelector(".nav-acts")).toBeNull();
    expect(rows(container)[1].querySelector('[title^="Kilitli"]')).not.toBeNull();
  });

  it("ad sağ tıktan, satırın yanındaki kutuda değişiyor; boş ad özel adı kaldırıyor", () => {
    seed([group("G", [tab("a", { customTitle: "Özel" })])]);
    const { container } = render(<CompactSidebar />);
    fireEvent.contextMenu(rows(container)[0]);
    fireEvent.click(menuItem("Adı değiştir…"));
    expect(renameBox()!.value).toBe("Özel");
    fireEvent.change(renameBox()!, { target: { value: "Yeni ad" } });
    fireEvent.keyDown(renameBox()!, { key: "Enter" });
    expect(nameOf(rows(container)[0])).toBe("Yeni ad");

    fireEvent.contextMenu(heads(container)[0]);
    fireEvent.click(menuItem("Adı değiştir…"));
    fireEvent.change(renameBox()!, { target: { value: "Yeni grup adı" } });
    fireEvent.keyDown(renameBox()!, { key: "Enter" });
    expect(byId("G").name).toBe("Yeni grup adı");
  });

  it("grubun + düğmesi o grupta, gruplanmamışınki dışarıda sekme açıyor", () => {
    const addTab = vi.fn();
    const addLooseTab = vi.fn();
    seed([group("G", [tab("a")]), group("U", [tab("b")], { ungrouped: true })], {
      state: { addTab, addLooseTab },
    });
    const { container } = render(<CompactSidebar />);
    for (const head of heads(container)) {
      fireEvent.click(head.querySelector<HTMLElement>(".nav-acts .icon-btn")!);
    }
    expect(addTab.mock.calls).toEqual([[{ groupId: "G" }]]);
    expect(addLooseTab).toHaveBeenCalledTimes(1);
    // Gruplanmamış kovanın adı ve rengi yok: ⋯ da yok.
    expect(heads(container)[1].querySelectorAll(".nav-acts .icon-btn")).toHaveLength(1);
  });

  it("sekme sürüklenerek sıralanıyor ve başka gruba taşınıyor", () => {
    seed([group("G", [tab("a"), tab("b"), tab("c")]), group("H", [tab("x")])]);
    const { container } = render(<CompactSidebar />);
    const dt = dataTransfer();
    layOut(rows(container), 24);
    act(() => void fireEvent.dragStart(rows(container)[0], { dataTransfer: dt }));
    act(() => void dragOverAt(rows(container)[2], dt, 2 * 24 + 20));
    fireEvent.drop(rows(container)[2], { dataTransfer: dt });
    expect(tabIds("G")).toBe("b,c,a");

    layOut(rows(container), 24);
    act(() => void fireEvent.dragStart(rows(container)[0], { dataTransfer: dt }));
    act(() => void dragOverAt(rows(container)[3], dt, 3 * 24 + 2));
    fireEvent.drop(rows(container)[3], { dataTransfer: dt });
    expect(tabIds("G")).toBe("c,a");
    expect(tabIds("H")).toBe("b,x");
  });

  it("süzgeç favorileri bırakıyor; favori yoksa neden boş olduğu yazıyor", () => {
    seed([group("G", [tab("a")]), group("F", [tab("b")], { favorite: true })], {
      onlyFavorites: true,
    });
    const { container, rerender } = render(<CompactSidebar />);
    expect(heads(container).map(nameOf)).toEqual(["F"]);
    act(() => state().updateGroup("F", { favorite: false }));
    rerender(<CompactSidebar />);
    expect(heads(container)).toHaveLength(0);
    expect(container.querySelector(".hint")).not.toBeNull();
  });

  it("dosya ağacı açıkken altta kalan ağaç gizli", () => {
    seed([group("Web", [tab("dev")])]);
    const { container } = render(<CompactSidebar />);
    const covered = () => container.querySelector(".nav-tree")!.matches(".covered");
    expect(covered()).toBe(false);
    act(() => state().setUi({ treeOpen: true }));
    expect(covered()).toBe(true);
    act(() => state().setUi({ treeOpen: false }));
    expect(covered()).toBe(false);
  });

  it("kapatılınca yerinde baş harfli ray kalıyor, işaretler orada da var", () => {
    opened("a");
    seed([group("Mağaza Web", [tab("a")]), group("Servis", [tab("b")])], {
      appearance: { sidebarCollapsed: true },
      state: { running: { a: true } },
    });
    const { container } = render(<CompactSidebar />);
    expect(container.querySelector(".sidebar")).toBeNull();
    const tiles = [...container.querySelectorAll<HTMLElement>(".nav-tile:not(.add)")];
    expect(tiles.map((el) => el.textContent)).toEqual(["MW", "Se"]);
    expect(markOf(tiles[0])).toBe("run");
    fireEvent.click(tiles[1]);
    expect(state().activeGroupId).toBe("Servis");
    // Adı ve menüsü karoda da var.
    fireEvent.contextMenu(tiles[1]);
    expect(menuItem("Adı değiştir…")).toBeDefined();
  });

  it("rayda grup sona, \"+\"nın üstüne bırakılabiliyor; çizgi son grubun altında", () => {
    seed([group("A", []), group("B", []), group("C", [])], {
      appearance: { sidebarCollapsed: true },
    });
    const { container } = render(<CompactSidebar />);
    const tiles = [...container.querySelectorAll<HTMLElement>(".nav-tile")];
    layOut(tiles, 30);
    const add = tiles[3];
    const dt = dataTransfer();
    act(() => void fireEvent.dragStart(tiles[0], { dataTransfer: dt }));
    act(() => void dragOverAt(add, dt, 3 * 30 + 25));
    expect(tiles[2].dataset.drop).toBe("after");
    fireEvent.drop(add, { dataTransfer: dt });
    expect(state().groups.map((g) => g.id)).toEqual(["B", "C", "A"]);
  });
});

describe("başlık çubuğu", () => {
  it("bulunduğunuz yeri yazıyor, tık grubun sekmelerini listeliyor", () => {
    seed([group("Web", [tab("dev"), tab("test")])]);
    const { container } = render(<TitleCrumb />);
    const crumb = container.querySelector<HTMLElement>(".crumb")!;
    expect(crumb.textContent).toBe("Web›dev");
    fireEvent.click(crumb);
    fireEvent.click(menuItem("test"));
    expect(byId("Web").activeTabId).toBe("test");
    expect(crumb.textContent).toBe("Web›test");
  });

  it("kısayolla sekmenin adı burada değişiyor", () => {
    seed([group("Web", [tab("dev")])]);
    const { container } = render(<TitleCrumb />);
    act(() => state().setUi({ renamingTabId: "dev" }));
    fireEvent.change(renameBox()!, { target: { value: "Sunucu" } });
    fireEvent.keyDown(renameBox()!, { key: "Enter" });
    expect(container.querySelector(".crumb")!.textContent).toBe("Web›Sunucu");
    expect(state().ui.renamingTabId).toBeNull();
  });

  it("her ekranın düğmesi var; açık olanınki basılı, ikinci tık kapatıyor", () => {
    seed([group("Web", [tab("dev")])]);
    const { container } = render(<TitleTools />);
    const tools = [...container.querySelectorAll<HTMLButtonElement>(".title-tool")];
    expect(tools).toHaveLength(6);
    expect(tools.every((el) => !!el.title && el.title === el.getAttribute("aria-label"))).toBe(true);
    const pressed = () => tools.map((el) => el.getAttribute("aria-pressed") === "true").indexOf(true);

    fireEvent.click(tools[0]);
    expect(state().ui).toMatchObject({ historyOpen: true, panelMode: "git" });
    expect(pressed()).toBe(0);
    fireEvent.click(tools[1]);
    expect(state().ui).toMatchObject({ historyOpen: true, panelMode: "history" });
    expect(pressed()).toBe(1);
    fireEvent.click(tools[1]);
    expect(state().ui.historyOpen).toBe(false);
    fireEvent.click(tools[3]);
    expect(state().ui.page).toBe("ports");
    expect(pressed()).toBe(3);
  });
});

describe("durum satırı", () => {
  it("çalışan sunucunun adresi burada, fazlası listede; komut bitince kalkıyor", () => {
    opened("dev", { runUrls: () => ["http://localhost:5173/", "http://localhost:6006/"] });
    seed([group("Web", [tab("dev", { cwd: "C:\\Projeler\\web" })])], {
      state: { running: { dev: true } },
    });
    const { container } = render(<CompactStatus />);
    expect(container.querySelector(".run-link")!.textContent).toBe("localhost:5173");
    // Dar satırda sunucu adı gizleniyor (`compact.css`), port kalıyor.
    expect(container.querySelector(".run-host")!.textContent).toBe("localhost");
    fireEvent.click([...container.querySelectorAll<HTMLElement>(".status-btn")].find((b) => b.textContent === "+1")!);
    expect(menuItem("localhost:6006")).toBeDefined();
    act(() => useStore.setState({ running: {} }));
    expect(container.querySelector(".run-link")).toBeNull();
  });

  it("klasör ve kopyalama var, zil en sağda", () => {
    seed([group("Web", [tab("dev", { cwd: "C:\\Projeler\\web" })])]);
    const { container } = render(<CompactStatus />);
    const dir = container.querySelector(".ctx-chip.dir")!;
    expect(dir.textContent).toBe("C:\\Projeler\\web");
    // Yer yetmezse önü kısalıyor; son klasör ayrı öğe, hep okunuyor.
    expect(dir.querySelector(".ctx-last")!.textContent).toBe("\\web");
    expect(container.querySelector(".copy-cwd")).not.toBeNull();
    expect(container.querySelector(".statusbar")!.lastElementChild!.className).toContain("status-bell");
  });

  it("satır daralınca gizlenen Node sürümü ⋯ menüsünde", () => {
    const at = (width: number, uiFontSize = 14) => {
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
      seed([group("Web", [tab("dev", { cwd: "C:\\Projeler\\web" })])], {
        appearance: { uiFontSize },
        state: { nodeEnv: { manager: "nvm", current: "24.1.0", installed: ["24.1.0", "22.9.0"] } },
      });
      const { container, unmount } = render(<CompactStatus />);
      const narrow = container.querySelector(".statusbar")!.matches("[data-narrow]");
      fireEvent.click(container.querySelector(".status-more")!);
      const item = menuItem("Node sürümü (nvm)");
      if (item) fireEvent.click(item);
      unmount();
      return [narrow, !!item, state().ui.nodePicker];
    };
    // 48 rem; küçük yazıda en az 670 piksel.
    expect(at(673)).toEqual([false, false, false]);
    expect(at(672)).toEqual([true, true, true]);
    expect(at(800, 20)).toEqual([true, true, true]);
    expect(at(670, 12)).toEqual([true, true, true]);
  });
});

describe("bölme başlığı", () => {
  it("kilit ve çarpı simge; öteki tasarımlarda karakter", () => {
    const marks = (design: Appearance["design"]) => {
      seed([group("Web", [tab("dev"), tab("test", { locked: true })])], {
        appearance: { design, viewMode: "panes" },
        // Kabuk açılmıyor: xterm jsdom'da çizilemiyor.
        state: { ensureSession: async () => null },
      });
      const { container, unmount } = render(<TerminalArea />);
      const found = [".pane-close", ".pane-lock"].map((name) => {
        const el = container.querySelector(name)!;
        return el.querySelector("svg") ? "simge" : el.textContent;
      });
      unmount();
      return found;
    };
    expect(marks("compact")).toEqual(["simge", "simge"]);
    expect(marks("kokpit")).toEqual(["✕", "🔒"]);
  });
});

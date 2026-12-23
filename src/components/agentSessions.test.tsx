// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emptyMeta, type AgentMeta } from "../lib/agentMeta";
import { setLanguage } from "../lib/i18n";
import { useAgents } from "../store/useAgents";
import { useStore } from "../store/useStore";
import type { AgentSession, AgentTool, Group, TabState } from "../types";
import { AgentSessions } from "./AgentSessions";
import { GroupRail } from "./GroupRail";
import { GroupSidebar } from "./GroupSidebar";

/**
 * Sekmelerin altındaki "Sessions" bölümü.
 *
 * İSTEK: "sıralama her zaman en son session en üstte olmalı, yerleri
 * değişmemeli. Üstte bölme olsun, bu bölmede son çalıştırılan 5 session gelsin,
 * daha fazla diyerek genişletilebilir, daha az diyerek daraltılabilir. Burada
 * grup oluşturup sessionları gruplarda toplayabilmeliyim. Buradan session
 * isimlerini de değiştirebilmeliyim. Proje bazlı gösterilmeli."
 */

const NOW = Date.now();
const MIN = 60_000;

function tab(id: string, cwd: string): TabState {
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

function group(id: string, cwd: string): Group {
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
    activeTabId: `${id}-1`,
    tabs: [tab(`${id}-1`, cwd)],
  };
}

function session(id: string, patch: Partial<AgentSession> = {}): AgentSession {
  return {
    tool: "claude",
    id,
    title: `Başlık ${id}`,
    cwd: "/w/app",
    folderKey: "/w/app",
    root: "/w/app",
    rootKey: "/w/app",
    branch: null,
    createdAt: NOW - 100 * MIN,
    updatedAt: NOW - 100 * MIN,
    origin: "terminal",
    open: null,
    missing: false,
    ...patch,
  };
}

/** `n` oturum: `s1` en yeni açılan, ama en son kullanılan `s<n>`. */
function many(n: number): AgentSession[] {
  return Array.from({ length: n }, (_, i) =>
    session(`s${i + 1}`, {
      createdAt: NOW - (i + 1) * 1000 * MIN,
      updatedAt: NOW - (n - i) * MIN,
    }),
  );
}

function seed(sessions: AgentSession[], meta: Partial<AgentMeta> = {}) {
  useAgents.setState({
    meta: { ...emptyMeta(), ...meta },
    runs: {},
    scan: {
      revision: "1",
      tools: ["claude", "codex"],
      folders: ["/w/app", "/w/web"].map((path) => ({
        path,
        folderKey: path,
        root: path,
        rootKey: path,
      })),
      sessions,
    },
  });
}

const meta = () => useAgents.getState().meta;

/** Başlığıyla bir bölme ("Son çalıştırılanlar", "Tüm sessionlar", bir grup). */
function part(title: string): HTMLElement {
  const parts = [...document.querySelectorAll<HTMLElement>(".agents-part")];
  const found = parts.find((el) =>
    [...el.querySelectorAll(".agents-label, .agents-group-name")].some(
      (label) => label.textContent === title,
    ),
  );
  if (!found) throw new Error(`bölme yok: ${title}`);
  return found;
}

const names = (el: ParentNode) =>
  [...el.querySelectorAll(".agent-row-name")].map((node) => node.textContent);
const rowOf = (el: HTMLElement, name: string) =>
  within(el).getByText(name).closest<HTMLElement>(".agent-row")!;
const renameBox = () => document.querySelector<HTMLInputElement>(".agents input.rename-input");
/** Alt menü kısa bir beklemeyle açılıyor. */
function submenu(name: string) {
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("menuitem", { name }));
  act(() => void vi.advanceTimersByTime(500));
  vi.useRealTimers();
}

const menuItem = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(".ctx-item")].find(
    (el) => el.querySelector(".ctx-label")?.textContent === name,
  )!;

beforeEach(() => {
  setLanguage("tr");
  const state = useStore.getState();
  useStore.setState({
    ready: true,
    groups: [group("app", "/w/app"), group("web", "/w/web")],
    activeGroupId: "app",
    settings: {
      ...state.settings,
      appearance: { ...state.settings.appearance, design: "kokpit", railExpanded: false },
    },
  });
});

afterEach(() => {
  cleanup();
  useAgents.setState({ meta: emptyMeta(), scan: null, runs: {} });
  useStore.setState({ groups: [], activeGroupId: null });
});

describe("yeri", () => {
  it("kenar çubuğunda sekme listesinin hemen altında", () => {
    seed(many(1));
    const { container } = render(<GroupSidebar />);
    expect(container.querySelector(".sidebar-scroll + .agents")).not.toBe(null);
  });

  it("geniş grup bölmesinde sekme ağacının altında; sekmeler orada değilse yok", () => {
    seed(many(1));
    const { appearance } = useStore.getState().settings;
    const bolme = (railTabs: boolean) => {
      useStore.setState({
        settings: {
          ...useStore.getState().settings,
          appearance: { ...appearance, railExpanded: true, railTabs, sidebarCollapsed: false },
        },
      });
      const { container, unmount } = render(<GroupRail />);
      const found = container.querySelector(".grail-groups + .agents");
      unmount();
      return found;
    };
    expect(bolme(true)).not.toBe(null);
    expect(bolme(false)).toBe(null);
  });

  it("AI aracı hiç kullanılmamış makinede bölüm yok", () => {
    useAgents.setState({
      scan: { revision: "1", tools: [], folders: [], sessions: [] },
    });
    const { container } = render(<AgentSessions showGroup={false} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("son çalıştırılanlar", () => {
  it("beş session, en son kullanılan üstte; listede ise en yeni açılan üstte", () => {
    seed(many(7));
    render(<AgentSessions showGroup={false} />);
    expect(names(part("Son çalıştırılanlar"))).toEqual(
      ["s7", "s6", "s5", "s4", "s3"].map((id) => `Başlık ${id}`),
    );
    expect(names(part("Tüm sessionlar"))).toEqual(
      ["s1", "s2", "s3", "s4", "s5", "s6", "s7"].map((id) => `Başlık ${id}`),
    );
  });

  it("'Daha fazla' genişletiyor, 'Daha az' beşe döndürüyor", () => {
    seed(many(18));
    render(<AgentSessions showGroup={false} />);
    const son = part("Son çalıştırılanlar");
    const buton = (name: string) => within(son).queryByRole("button", { name });

    expect(names(son)).toHaveLength(5);
    expect(buton("Daha az")).toBe(null);
    fireEvent.click(buton("Daha fazla")!);
    expect(names(son)).toHaveLength(15);
    expect(buton("Daha az")).not.toBe(null);
    fireEvent.click(buton("Daha fazla")!);
    expect(names(son)).toHaveLength(18);
    expect(buton("Daha fazla")).toBe(null);
    fireEvent.click(buton("Daha az")!);
    expect(names(son)).toHaveLength(5);
  });

  it("beş ya da daha az session varken genişletme düğmesi yok", () => {
    seed(many(5));
    render(<AgentSessions showGroup={false} />);
    expect(screen.queryByRole("button", { name: "Daha fazla" })).toBe(null);
  });
});

describe("proje ve araç", () => {
  const web = { cwd: "/w/web", folderKey: "/w/web", root: "/w/web", rootKey: "/w/web" };

  it("yalnızca etkin grubun projesi; grup değişince liste de", () => {
    seed([session("a"), session("w", web)]);
    render(<AgentSessions showGroup />);
    expect(names(part("Tüm sessionlar"))).toEqual(["Başlık a"]);
    expect(document.querySelector(".agents-project")?.textContent).toBe("app");
    act(() => useStore.getState().setActiveGroup("web"));
    expect(names(part("Tüm sessionlar"))).toEqual(["Başlık w"]);
    expect(document.querySelector(".agents-project")?.textContent).toBe("web");
  });

  it("yalnızca kullanılan aracın sessionları; başlıktan ötekine geçiliyor", () => {
    seed([session("a"), session("x", { tool: "codex" })], { tools: { app: "claude" } });
    render(<AgentSessions showGroup={false} />);
    expect(names(part("Tüm sessionlar"))).toEqual(["Başlık a"]);
    fireEvent.click(screen.getByRole("button", { name: /Codex/ }));
    expect(names(part("Tüm sessionlar"))).toEqual(["Başlık x"]);
    expect(meta().tools).toEqual({ app: "codex" });
  });

  it("sekmede yeni açılan aracın hiç sessionı yoksa öteki aracınki gösterilmiyor", () => {
    seed([session("a")], { tools: { app: "gemini" } });
    render(<AgentSessions showGroup={false} />);
    expect(names(document)).toEqual([]);
    expect(screen.getByText("Bu projede henüz Gemini session yok.")).toBeTruthy();
  });

  it("masaüstünde açılanlar gizli, sayısı söyleniyor ve tek tıkla geliyor", () => {
    seed([session("m1", { origin: "app" }), session("m2", { origin: "app" })]);
    render(<AgentSessions showGroup={false} />);
    expect(names(document)).toEqual([]);
    expect(screen.getByText(/2 session gizli/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Göster" }));
    expect(names(part("Tüm sessionlar"))).toHaveLength(2);
  });
});

describe("yeniden adlandırma", () => {
  it("kalemle; ad değişiyor, sıra değişmiyor, boş ad aracın başlığına dönüyor", () => {
    seed(many(3));
    render(<AgentSessions showGroup={false} />);
    const adlandir = (from: string, to: string) => {
      const row = rowOf(part("Tüm sessionlar"), from);
      fireEvent.click(within(row).getByRole("button", { name: "Adı değiştir" }));
      expect(renameBox()?.value).toBe(from);
      fireEvent.change(renameBox()!, { target: { value: to } });
      fireEvent.keyDown(renameBox()!, { key: "Enter" });
    };
    adlandir("Başlık s2", "Giriş hatası");
    expect(names(part("Tüm sessionlar"))).toEqual(["Başlık s1", "Giriş hatası", "Başlık s3"]);
    // Aynı session üst bölmede de aynı adla.
    expect(names(part("Son çalıştırılanlar"))).toContain("Giriş hatası");
    adlandir("Giriş hatası", "");
    expect(names(part("Tüm sessionlar"))).toEqual(["Başlık s1", "Başlık s2", "Başlık s3"]);
    expect(meta().names).toEqual({});
  });

  it("Esc vazgeçiyor; dokunulmadan onaylanan başlık özel ad olmuyor", () => {
    seed(many(1));
    render(<AgentSessions showGroup={false} />);
    const kalem = () =>
      fireEvent.click(
        within(part("Tüm sessionlar")).getByRole("button", { name: "Adı değiştir" }),
      );
    kalem();
    fireEvent.change(renameBox()!, { target: { value: "x" } });
    fireEvent.keyDown(renameBox()!, { key: "Escape" });
    kalem();
    fireEvent.keyDown(renameBox()!, { key: "Enter" });
    expect(renameBox()).toBe(null);
    expect(meta().names).toEqual({});
  });

  it("sağ tık menüsünden açılan kutu odağı alıyor ve açık kalıyor", () => {
    seed(many(1));
    render(<AgentSessions showGroup={false} />);
    const row = rowOf(part("Tüm sessionlar"), "Başlık s1");
    act(() => row.focus());
    fireEvent.contextMenu(row);
    fireEvent.click(menuItem("Adı değiştir…"));
    // Menü kapanırken odağı satıra geri veriyor; kutu ondan sonra odaklanmalı.
    expect(renameBox()).not.toBe(null);
    expect(document.activeElement).toBe(renameBox());
  });
});

describe("gruplar", () => {
  const grup = (id: string, name: string, collapsed = false) => ({ id, name, collapsed });

  it("başlıktaki artı grup açıyor ve adını soruyor", () => {
    seed(many(2));
    render(<AgentSessions showGroup={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Yeni session grubu" }));
    expect(document.activeElement).toBe(renameBox());
    fireEvent.change(renameBox()!, { target: { value: "Ödeme" } });
    fireEvent.keyDown(renameBox()!, { key: "Enter" });
    expect(meta().groups.app).toMatchObject([{ name: "Ödeme" }]);
    expect(part("Ödeme").textContent).toContain("Sessionları buraya sürükleyin");
  });

  it("menüden gruba taşınıyor ve gruptan çıkarılıyor", () => {
    seed(many(3), { groups: { app: [grup("g1", "Ödeme"), grup("g2", "Giriş")] } });
    render(<AgentSessions showGroup={false} />);
    fireEvent.contextMenu(rowOf(part("Gruplanmamış"), "Başlık s2"));
    submenu("Gruba taşı");
    fireEvent.click(menuItem("Giriş"));
    expect(names(part("Giriş"))).toEqual(["Başlık s2"]);
    expect(names(part("Gruplanmamış"))).toEqual(["Başlık s1", "Başlık s3"]);

    fireEvent.contextMenu(rowOf(part("Giriş"), "Başlık s2"));
    submenu("Gruba taşı");
    fireEvent.click(menuItem("Gruptan çıkar"));
    expect(names(part("Gruplanmamış"))).toEqual(["Başlık s1", "Başlık s2", "Başlık s3"]);
  });

  it("menüdeki 'Yeni grup…' sessionı içine koyup adını soruyor", () => {
    seed(many(2));
    render(<AgentSessions showGroup={false} />);
    fireEvent.contextMenu(rowOf(part("Tüm sessionlar"), "Başlık s1"));
    submenu("Gruba taşı");
    fireEvent.click(menuItem("Yeni grup…"));
    fireEvent.change(renameBox()!, { target: { value: "Ödeme" } });
    fireEvent.keyDown(renameBox()!, { key: "Enter" });
    expect(names(part("Ödeme"))).toEqual(["Başlık s1"]);
  });

  it("sürükleyerek gruba konuyor; sürüklerken yerleşim değişmiyor", () => {
    seed(many(3), {
      groups: { app: [grup("g1", "Ödeme")] },
      members: { "claude:s3": "g1" },
    });
    render(<AgentSessions showGroup={false} />);
    const say = () => document.querySelectorAll(".agents *").length;
    const once = say();
    const dataTransfer = { setData: () => {}, effectAllowed: "" };
    fireEvent.dragStart(rowOf(part("Gruplanmamış"), "Başlık s1"), { dataTransfer });
    fireEvent.dragOver(part("Ödeme"), { dataTransfer });
    expect(part("Ödeme").hasAttribute("data-into")).toBe(true);
    expect(say(), "sürüklerken öğe eklendi").toBe(once);
    fireEvent.drop(part("Ödeme"), { dataTransfer });
    // Grubun içinde de sıra açılış zamanından, bırakma sırasından değil.
    expect(names(part("Ödeme"))).toEqual(["Başlık s1", "Başlık s3"]);
    expect(part("Ödeme").hasAttribute("data-into")).toBe(false);

    fireEvent.dragStart(rowOf(part("Ödeme"), "Başlık s3"), { dataTransfer });
    fireEvent.drop(part("Gruplanmamış"), { dataTransfer });
    expect(names(part("Gruplanmamış"))).toEqual(["Başlık s2", "Başlık s3"]);
  });

  it("katlanan grup saklanıyor; son çalıştırılanlar etkilenmiyor", () => {
    seed(many(2), { groups: { app: [grup("g1", "Ödeme")] }, members: { "claude:s1": "g1" } });
    render(<AgentSessions showGroup={false} />);
    fireEvent.click(within(part("Ödeme")).getByRole("button", { name: /Ödeme/ }));
    expect(names(part("Ödeme"))).toEqual([]);
    expect(meta().groups.app[0].collapsed).toBe(true);
    expect(names(part("Son çalıştırılanlar"))).toHaveLength(2);
  });

  it("silmek önce soruyor; sessionlar kalıyor", async () => {
    seed(many(2), { groups: { app: [grup("g1", "Ödeme")] }, members: { "claude:s1": "g1" } });
    const ask = vi.fn(async () => false);
    useStore.setState({ askConfirm: ask });
    render(<AgentSessions showGroup={false} />);
    const sil = async () => {
      fireEvent.contextMenu(part("Ödeme").querySelector(".agents-group-head")!);
      await act(async () => void fireEvent.click(menuItem("Grubu sil")));
    };
    await sil();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(names(part("Ödeme"))).toEqual(["Başlık s1"]);
    ask.mockResolvedValue(true);
    await sil();
    expect(names(part("Tüm sessionlar"))).toEqual(["Başlık s1", "Başlık s2"]);
  });

  it("bir grubun session grupları ötekinde görünmüyor", () => {
    seed(many(1), { groups: { web: [grup("g1", "Ödeme")] } });
    render(<AgentSessions showGroup={false} />);
    expect(document.querySelector(".agents-group")).toBe(null);
  });
});

describe("satır", () => {
  it("tık ve Enter sessionı açıyor; kalem açmıyor", () => {
    seed(many(1));
    const open = vi.fn(async () => {});
    const once = useAgents.getState().open;
    useAgents.setState({ open });
    render(<AgentSessions showGroup={false} />);
    const row = rowOf(part("Tüm sessionlar"), "Başlık s1");
    fireEvent.click(within(row).getByRole("button", { name: "Adı değiştir" }));
    expect(open).not.toHaveBeenCalled();
    fireEvent.keyDown(renameBox()!, { key: "Escape" });

    const taze = rowOf(part("Tüm sessionlar"), "Başlık s1");
    fireEvent.click(taze);
    fireEvent.keyDown(taze, { key: "Enter" });
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: "s1" }), "app");
    useAgents.setState({ open: once });
  });

  it("çift tıkın ikincisi altına kayan başka bir sessionı açmıyor", () => {
    // Ölçüldü: ilk tık yeni sekme açıyor, sekme listesi uzuyor ve bölüm aşağı
    // kayıyor; ikinci tık üstteki satıra düşüp ikinci bir session açıyordu.
    seed(many(2));
    const open = vi.fn(async () => {});
    const once = useAgents.getState().open;
    useAgents.setState({ open });
    render(<AgentSessions showGroup={false} />);
    fireEvent.click(rowOf(part("Tüm sessionlar"), "Başlık s2"), { detail: 1 });
    fireEvent.click(rowOf(part("Tüm sessionlar"), "Başlık s1"), { detail: 2 });
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: "s2" }), "app");
    useAgents.setState({ open: once });
  });

  it("ad yazılırken satırın kenarına tıklamak sessionı açmıyor", () => {
    // Basış kutudan odağı alsaydı ad kaydedilir, aynı tık da satırı açardı:
    // yanlışlıkla yeni sekmede bir `claude --resume`.
    seed(many(1));
    const open = vi.fn(async () => {});
    const once = useAgents.getState().open;
    useAgents.setState({ open });
    render(<AgentSessions showGroup={false} />);
    const row = rowOf(part("Tüm sessionlar"), "Başlık s1");
    fireEvent.click(within(row).getByRole("button", { name: "Adı değiştir" }));
    const dot = row.querySelector(".agent-dot")!;
    expect(fireEvent.mouseDown(dot)).toBe(false);
    fireEvent.click(dot);
    expect(open).not.toHaveBeenCalled();
    // Kutunun içinde imleç koymak engellenmiyor.
    expect(fireEvent.mouseDown(renameBox()!)).toBe(true);
    useAgents.setState({ open: once });
  });

  it("bir sekmede açık olan ile başka yerde açık olan ayrı işaretli", () => {
    seed([
      session("a", { open: "elsewhere" }),
      session("b", { open: "elsewhere" }),
      session("c"),
      session("d", { open: "app" }),
    ]);
    const run = (tool: AgentTool, id: string) => ({
      tabId: "app-1",
      groupId: "app",
      tool,
      since: NOW,
      sessionId: id,
      exact: true,
      resumes: false,
      folderKey: "/w/app",
    });
    useAgents.setState({ runs: { "app-1": run("claude", "a") } });
    render(<AgentSessions showGroup={false} />);
    const isaret = (id: string) => {
      const dot = rowOf(part("Tüm sessionlar"), `Başlık ${id}`).querySelector(".agent-dot")!;
      return [dot.className, dot.getAttribute("title")];
    };
    expect(["a", "b", "c", "d"].map(isaret)).toEqual([
      ["agent-dot here", "Bir sekmede açık"],
      ["agent-dot there", "Başka bir yerde açık"],
      ["agent-dot", null],
      ["agent-dot there", "Claude uygulamasında açık"],
    ]);
  });

  it("başlıksız session boş satır olmuyor", () => {
    seed([session("a", { title: null })]);
    render(<AgentSessions showGroup={false} />);
    expect(names(part("Tüm sessionlar"))).toEqual(["Adsız session"]);
  });
});

/** İSTEK: "Session'ı uygulamada açmak için ufak bir icon koy ve sağ tıklayınca da seçenek gelsin." */
describe("uygulamada aç", () => {
  const AC = "Claude uygulamasında aç";
  const once = useAgents.getState();
  const open = vi.fn(async () => {});
  const openInApp = vi.fn(async () => {});

  beforeEach(() => {
    open.mockClear();
    openInApp.mockClear();
    useAgents.setState({ open, openInApp, apps: ["claude"] });
  });
  afterEach(() => {
    useAgents.setState({ open: once.open, openInApp: once.openInApp, apps: [] });
  });

  it("satırdaki simge ve sağ tık seçeneği; satır terminalde açılmıyor", () => {
    seed(many(2));
    render(<AgentSessions showGroup={false} />);
    const row = rowOf(part("Tüm sessionlar"), "Başlık s2");
    const icon = within(row).getByRole("button", { name: AC });
    // Çift tık tek açılış: uygulama bilmediği session'ı iki kez eklerdi.
    fireEvent.click(icon, { detail: 1 });
    fireEvent.click(icon, { detail: 2 });
    fireEvent.contextMenu(row);
    fireEvent.click(menuItem(AC));
    expect(openInApp).toHaveBeenCalledTimes(2);
    for (const n of [1, 2]) {
      expect(openInApp).toHaveBeenNthCalledWith(n, expect.objectContaining({ id: "s2" }));
    }
    expect(open).not.toHaveBeenCalled();
  });

  it("simge klavyeyle de çalışıyor, Enter satırı açmıyor", () => {
    seed(many(1));
    render(<AgentSessions showGroup={false} />);
    const icon = within(part("Tüm sessionlar")).getByRole("button", { name: AC });
    fireEvent.keyDown(icon, { key: "Enter" });
    expect(open).not.toHaveBeenCalled();
  });

  it("uygulaması kurulu olmayan araçta ikisi de yok", () => {
    useAgents.setState({ apps: ["codex"] });
    seed(many(1));
    render(<AgentSessions showGroup={false} />);
    const row = rowOf(part("Tüm sessionlar"), "Başlık s1");
    expect(within(row).queryByRole("button", { name: AC })).toBe(null);
    fireEvent.contextMenu(row);
    expect(menuItem("Sürdür")).toBeTruthy();
    expect(menuItem(AC)).toBe(undefined);
  });
});

it("bölüm başlığından kapanıyor ve kapalı kalıyor", () => {
  seed(many(3));
  render(<AgentSessions showGroup={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Sessions" }));
  expect(document.querySelector(".agents.collapsed")).not.toBe(null);
  expect(names(document)).toEqual([]);
  expect(meta().collapsed).toBe(true);
});

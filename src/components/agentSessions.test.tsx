// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emptyMeta, setTool, type AgentMeta } from "../lib/agentMeta";
import { setLanguage } from "../lib/i18n";
import { useAgents } from "../store/useAgents";
import { useJobs } from "../store/useJobs";
import { sessions as terminals, useStore } from "../store/useStore";
import { dataTransfer as transfer, dragOverAt, withRect } from "../test/drag";
import type { AgentSession, AgentTool, Group, TabState } from "../types";
import { AgentSessions } from "./AgentSessions";
import { GroupRail } from "./GroupRail";
import { GroupSidebar } from "./GroupSidebar";

const dialog = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);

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
    activity: null,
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

/** Bölüm açık; kapalı başlaması kendi testinde. */
function seed(sessions: AgentSession[], meta: Partial<AgentMeta> = {}) {
  useAgents.setState({
    meta: { ...emptyMeta(), open: true, ...meta },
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
    // Alt grubun adı üstünde sayılmasın: yalnızca kendi başlığı.
    [...el.querySelectorAll(":scope > .agents-group-head .agents-group-name")].some(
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
  useStore.getState().setUi({ column: "tabs" });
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

  /** İSTEK: "Son oturumlar için göster gizle de yapılmalı." */
  it("menüden gizleniyor, geri geliyor; seçim bütün projelerde geçerli", () => {
    seed(many(7));
    render(<AgentSessions showGroup={false} />);
    const secenek = () => {
      fireEvent.click(screen.getByRole("button", { name: "Sessions menüsü" }));
      return menuItem("Son çalıştırılanları göster");
    };
    fireEvent.click(secenek());
    expect(meta().showRecent).toBe(false);
    for (const id of ["app", "web"]) {
      act(() => useStore.setState({ activeGroupId: id }));
      expect(document.body.textContent).not.toContain("Son çalıştırılanlar");
    }
    act(() => useStore.setState({ activeGroupId: "app" }));
    expect(names(document)).toHaveLength(7);
    fireEvent.click(secenek());
    expect(names(part("Son çalıştırılanlar"))).toHaveLength(5);
  });
});

/**
 * İSTEK: "sessions kısmında son çalıştırılan ve gruplanmamış sekmeleri aç kapa
 * yapabilmeliyim … aynı olduğu için göze fazla geliyor."
 */
describe("katlanan bölmeler", () => {
  const web = { cwd: "/w/web", folderKey: "/w/web", root: "/w/web", rootKey: "/w/web" };
  const baslik = (title: string) =>
    within(part(title)).getByRole("button", { name: new RegExp(`^${title}`) });

  it("ikisi de başlığından katlanıyor; yalnızca o projede, uzatma düğmeleriyle", () => {
    seed([...many(7), session("w1", web), session("w2", web)]);
    render(<AgentSessions showGroup={false} />);
    for (const title of ["Son çalıştırılanlar", "Tüm sessionlar"]) {
      expect(baslik(title).getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(baslik(title));
      expect(baslik(title).getAttribute("aria-expanded")).toBe("false");
      expect(names(part(title))).toEqual([]);
    }
    expect(screen.queryByRole("button", { name: "Daha fazla" })).toBe(null);
    // Kapalıyken içinde ne kadar olduğu başlıkta.
    expect(baslik("Tüm sessionlar").textContent).toBe("Tüm sessionlar7");

    act(() => useStore.setState({ activeGroupId: "web" }));
    expect(names(part("Tüm sessionlar"))).toHaveLength(2);
    act(() => useStore.setState({ activeGroupId: "app" }));
    fireEvent.click(baslik("Tüm sessionlar"));
    expect(names(part("Tüm sessionlar"))).toHaveLength(7);
    expect(names(part("Son çalıştırılanlar"))).toEqual([]);
  });

  it("katlanmış gruplanmamışlara bırakılan session gruptan çıkıyor", () => {
    seed(many(2), {
      groups: { app: [{ id: "g1", name: "Ödeme", collapsed: false }] },
      members: { "claude:s1": "g1" },
      looseClosed: ["app"],
    });
    render(<AgentSessions showGroup={false} />);
    const dataTransfer = { setData: () => {}, effectAllowed: "" };
    fireEvent.dragStart(rowOf(part("Ödeme"), "Başlık s1"), { dataTransfer });
    fireEvent.dragOver(part("Gruplanmamış"), { dataTransfer });
    fireEvent.drop(part("Gruplanmamış"), { dataTransfer });
    expect(meta().members).toEqual({});
    expect(baslik("Gruplanmamış").textContent).toBe("Gruplanmamış2");
  });
});

/**
 * İSTEK: "tüm sessionları göster iconu aslında sessions yazan yerin yanında
 * olması gerekiyor."
 */
it("'Tüm sessionlar' başlıktaki simgeden, bölüm kapalıyken de", () => {
  seed(many(1), { open: false });
  render(<AgentSessions showGroup={false} />);
  const simge = screen.getByRole("button", { name: "Tüm sessionlar" });
  expect(simge.closest(".agents-head")).not.toBe(null);
  const column = () => useStore.getState().ui.column;
  fireEvent.click(simge);
  expect(column()).toBe("sessions");
  expect(simge.getAttribute("aria-pressed")).toBe("true");
  expect(meta().open, "bölümü de açtı").toBe(false);
  fireEvent.click(simge);
  expect(column()).toBe("tabs");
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
    fireEvent.dragOver(part("Gruplanmamış"), { dataTransfer });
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

  it("'Tüm sessionlar'da verilen sıra burada da geçerli", () => {
    seed(many(1), { groups: { app: [grup("g1", "Ödeme"), grup("g2", "Giriş")] }, groupOrder: ["g2"] });
    render(<AgentSessions showGroup={false} />);
    const shown = [...document.querySelectorAll(".agents-group-name")].map((el) => el.textContent);
    expect(shown.slice(0, 3)).toEqual(["Son çalıştırılanlar", "Giriş", "Ödeme"]);
  });

  /** İSTEK: "grupları renklendirmeler yapabilmeliyiz." */
  it("rengi menüden; seçici açık kalıyor, renk başlıkta", () => {
    seed(many(1), { groups: { app: [grup("g1", "Ödeme")] } });
    render(<AgentSessions showGroup={false} />);
    const ink = () =>
      part("Ödeme").querySelector<HTMLElement>(".agents-toggle")!.style.getPropertyValue("--ink");
    expect(ink()).toBe("");
    fireEvent.contextMenu(part("Ödeme").querySelector(".agents-group-head")!);
    fireEvent.click(menuItem("Rengi değiştir"));
    fireEvent.click(within(part("Ödeme")).getByTitle("#3fb950"));
    expect(meta().groups.app[0].color).toBe("#3fb950");
    expect(ink()).toMatch(/^#[0-9a-f]{6}$/);
    fireEvent.click(within(part("Ödeme")).getByTitle("Rengi kaldır"));
    expect(ink()).toBe("");
    fireEvent.click(within(part("Ödeme")).getByTitle("Kapat"));
    expect(document.querySelector(".color-picker")).toBe(null);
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
      session("e", { open: "background", origin: "background" }),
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
    expect(["a", "b", "c", "d", "e"].map(isaret)).toEqual([
      ["agent-dot here", "Bir sekmede açık"],
      ["agent-dot there", "Başka bir yerde açık"],
      ["agent-dot", null],
      ["agent-dot there", "Claude uygulamasında açık"],
      ["agent-dot there", "Arka planda çalışıyor"],
    ]);
    // İşin session'ı kapalıyken de listeden ayırt ediliyor.
    const marked = [...part("Tüm sessionlar").querySelectorAll(".agent-job")];
    expect(marked.map((el) => el.closest(".agent-row")!.textContent)).toEqual([
      expect.stringContaining("Başlık e"),
    ]);
  });

  it("Sıkı'da nokta çalışanı ve sizi bekleyeni de söylüyor; öteki tasarımlarda değişmiyor", () => {
    const dots = (design: "compact" | "kokpit") => {
      const { settings } = useStore.getState();
      useStore.setState({
        settings: { ...settings, appearance: { ...settings.appearance, design } },
      });
      seed([
        session("s1", { open: "elsewhere", activity: "busy" }),
        session("s2", { open: "elsewhere", activity: "waiting", updatedAt: NOW - 200 * MIN }),
      ]);
      const { unmount } = render(<AgentSessions showGroup={false} />);
      const found = ["s1", "s2"].map((id) => {
        const dot = rowOf(part("Son çalıştırılanlar"), `Başlık ${id}`).querySelector(".agent-dot")!;
        return [dot.className, dot.getAttribute("title")];
      });
      unmount();
      return found;
    };
    const plain = dots("kokpit");
    expect(plain.map(([name]) => name)).toEqual(["agent-dot there", "agent-dot there"]);
    const [[busy, busyTitle], [waiting, waitingTitle]] = dots("compact");
    expect([busy, waiting]).toEqual(["agent-dot there busy", "agent-dot there waiting"]);
    // Nerede açık olduğu da duruyor, önüne durumu geliyor.
    expect(busyTitle).toBe(`Çalışıyor · ${plain[0][1]}`);
    expect(waitingTitle).toBe(`Sizi bekliyor · ${plain[1][1]}`);
  });

  it("sağ tıktan iş veriliyor; yalnızca Claude'a", () => {
    seed([session("s1"), session("s2", { tool: "codex" })]);
    render(<AgentSessions showGroup={false} />);
    fireEvent.contextMenu(rowOf(part("Tüm sessionlar"), "Başlık s1"));
    fireEvent.click(menuItem("İş ver…"));
    expect(useStore.getState().ui.page).toBe("jobs");
    expect(useJobs.getState()).toMatchObject({
      chosen: { kind: "form", key: "new" },
      forms: { new: { place: "session", sessionId: "s1", cwd: "/w/app", groupId: "app" } },
    });
    act(() => useAgents.getState().changeMeta((m) => setTool(m, "app", "codex")));
    fireEvent.contextMenu(rowOf(part("Tüm sessionlar"), "Başlık s2"));
    expect(menuItem("İş ver…")).toBe(undefined);
    useJobs.setState({ chosen: null, forms: {} });
  });

  /** İSTEK: "sessionları silebilmeliyim." */
  it("sağ tıktan siliniyor; açık olanda seçenek kapalı", () => {
    const remove = vi.fn(async () => []);
    const real = useAgents.getState().remove;
    useAgents.setState({ remove });
    seed([session("s1"), session("s2", { open: "elsewhere" })]);
    render(<AgentSessions showGroup={false} />);
    fireEvent.contextMenu(rowOf(part("Tüm sessionlar"), "Başlık s1"));
    fireEvent.click(menuItem("Sessionı sil"));
    expect(remove).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ id: "s1" })]);
    fireEvent.contextMenu(rowOf(part("Tüm sessionlar"), "Başlık s2"));
    expect((menuItem("Sessionı sil (açık)") as HTMLButtonElement).disabled).toBe(true);
    useAgents.setState({ remove: real });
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
    expect(menuItem("Yeni sekmede sürdür")).toBeTruthy();
    expect(menuItem(AC)).toBe(undefined);
  });
});

/**
 * İSTEK: "buraya bir buton koyalım, bana yazıyı kopyalasın sadece yeterli …
 * /resume <kimlik> bu şekilde kopyalasın, ben ona göre tek terminalde ilerlemek
 * istiyorum."
 */
describe("sürdürme komutunu kopyalamak", () => {
  const RESUME = "“/resume” komutunu kopyala";
  const once = useAgents.getState().open;
  const open = vi.fn(async () => {});
  const writeText = vi.fn(async (_text: string) => {});
  const toast = () => useStore.getState().ui.toast;
  let terminal: HTMLTextAreaElement;

  beforeEach(() => {
    open.mockClear();
    writeText.mockClear();
    useAgents.setState({ open });
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    terminal = document.body.appendChild(document.createElement("textarea"));
    terminals.set("app-1", { focus: () => terminal.focus() } as never);
  });
  afterEach(() => {
    useAgents.setState({ open: once });
    terminals.delete("app-1");
    terminal.remove();
  });

  /** Panonun cevabı ve ertelenen odak. */
  const settle = () => act(async () => void (await new Promise((done) => setTimeout(done))));
  const rowS2 = () => rowOf(part("Tüm sessionlar"), "Başlık s2");

  it("satırdaki düğme: yeni sekme açılmıyor, sıradaki Enter terminalin", async () => {
    seed(many(2));
    render(<AgentSessions showGroup={false} />);
    // WebKit'te düğmeye basmak odağı satıra veriyor; orada kalsaydı
    // yapıştırdıktan sonraki Enter session'ı yeni sekmede açardı.
    act(() => rowS2().focus());
    fireEvent.click(within(rowS2()).getByRole("button", { name: RESUME }));
    await settle();
    expect(writeText).toHaveBeenCalledExactlyOnceWith("/resume s2");
    expect(toast()).toEqual({ text: "Kopyalandı: /resume s2", tone: "ok" });
    expect(open).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(terminal);
  });

  it("sağ tık menüsünde iki komut da var; menü odağı satıra bırakmıyor", async () => {
    seed(many(2));
    render(<AgentSessions showGroup={false} />);
    for (const [label, text] of [
      [RESUME, "/resume s2"],
      ["“claude --resume” komutunu kopyala", "claude --resume s2"],
    ]) {
      act(() => rowS2().focus());
      fireEvent.contextMenu(rowS2());
      fireEvent.click(menuItem(label));
      await settle();
      expect(writeText).toHaveBeenLastCalledWith(text);
      // Menü kapanırken odağı açıldığı satıra veriyor; terminal ondan sonra alıyor.
      expect(document.activeElement).toBe(terminal);
    }
  });

  it("`/resume`u kimlik almayan araçta kabuk komutu, menüde de bir kez", () => {
    seed([session("g1", { tool: "gemini" })]);
    render(<AgentSessions showGroup={false} />);
    const row = rowOf(part("Tüm sessionlar"), "Başlık g1");
    expect(within(row).queryByRole("button", { name: RESUME })).toBe(null);
    fireEvent.click(within(row).getByRole("button", { name: "“gemini --resume” komutunu kopyala" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith("gemini --resume g1");
    fireEvent.contextMenu(row);
    expect(screen.getAllByRole("menuitem", { name: /komutunu kopyala/ })).toHaveLength(1);
  });

  it("pano reddederse söyleniyor", async () => {
    writeText.mockRejectedValueOnce(new Error("izin yok"));
    seed(many(2));
    render(<AgentSessions showGroup={false} />);
    fireEvent.click(within(rowS2()).getByRole("button", { name: RESUME }));
    await settle();
    expect(toast()).toEqual({ text: "Panoya kopyalanamadı", tone: "err" });
  });
});

/** İSTEK: "Sessionlar kapalı gelsin, kişi isterse açsın." */
describe("açık ve kapalı", () => {
  it("kapalı başlıyor; başlıktan açılıyor, seçim saklanıyor", () => {
    seed(many(3), { open: emptyMeta().open });
    render(<AgentSessions showGroup={false} />);
    const baslik = () => screen.getByRole("button", { name: "Sessions" });
    expect(document.querySelector(".agents.collapsed")).not.toBe(null);
    expect(baslik().getAttribute("aria-expanded")).toBe("false");
    expect(names(document)).toEqual([]);

    fireEvent.click(baslik());
    expect(document.querySelector(".agents.collapsed")).toBe(null);
    expect(names(part("Tüm sessionlar"))).toHaveLength(3);
    expect(meta().open).toBe(true);
    fireEvent.click(baslik());
    expect(names(document)).toEqual([]);
    expect(meta().open).toBe(false);
  });

  it("kapalıyken açılan session grubu bölümü de açıyor", () => {
    seed(many(1), { open: false });
    render(<AgentSessions showGroup={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Yeni session grubu" }));
    expect(document.activeElement).toBe(renameBox());
    expect(meta().open).toBe(true);
  });
});

/**
 * İSTEK: "bu sessions listesini küçültebilmeliyim, aynı sekmeleri sağa sola
 * sürüklediğimiz gibi."
 */
describe("yükseklik", () => {
  const section = () => document.querySelector<HTMLElement>(".agents")!;
  const handle = () => document.querySelector<HTMLElement>(".agents-resize");

  /** jsdom yerleşim hesaplamıyor: `auto` stilsiz yükseklik, `room` CSS'in bıraktığı yer. */
  function layout(auto: number, room = Infinity) {
    const el = section();
    el.getBoundingClientRect = () =>
      ({ height: Math.min(room, parseInt(el.style.height, 10) || auto) }) as DOMRect;
  }
  /** Tutamağı `from`dan tutup sırayla `to`lara götürür; bırakmaz. */
  function drag(from: number, ...to: number[]) {
    fireEvent.mouseDown(handle()!, { clientY: from, button: 0 });
    for (const clientY of to) fireEvent.mouseMove(window, { clientY });
  }
  const drop = () => act(() => void fireEvent.mouseUp(window));

  it("üst kenar aşağı sürüklenince küçülüyor; yalnızca bırakınca yazılıyor", () => {
    seed(many(3));
    render(<AgentSessions showGroup={false} />);
    // Seçilmemişken yükseklik yok: sekmelerden kalan yer.
    expect(section().className).toBe("agents");
    expect(section().style.height).toBe("");
    layout(400);
    drag(300, 350, 440);
    expect(section().style.height).toBe("260px");
    expect(meta().height, "sürüklerken yazıldı").toBe(null);
    drop();
    expect(meta().height).toBe(260);
    expect(section().className).toBe("agents sized");
    fireEvent.mouseMove(window, { clientY: 100 });
    expect(section().style.height, "bırakınca bitmedi").toBe("260px");
  });

  it("alt sınırda duruyor, yer yetmeyince ÇİZİLEN yazılıyor, tık bir şey yazmıyor", () => {
    seed(many(3), { height: 300 });
    render(<AgentSessions showGroup={false} />);
    expect(section().style.height).toBe("300px");
    layout(300, 280);
    drag(300);
    drop();
    expect(meta().height, "tık, seçilmiş yüksekliği sildi").toBe(300);
    drag(300, 900);
    drop();
    expect(meta().height).toBe(120);
    drag(480, -600);
    drop();
    expect(meta().height).toBe(280);
    expect(section().style.height).toBe("280px");
  });

  it("kapalıyken tutamak da yükseklik de yok; açılınca seçilen dönüyor", () => {
    seed(many(3), { open: false, height: 240 });
    render(<AgentSessions showGroup={false} />);
    expect(handle()).toBe(null);
    expect(section().style.height).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Sessions" }));
    expect(section().style.height).toBe("240px");
  });

  it("CSS'teki sınırlar koddakiyle aynı ve grup bölmesinde de geçerli", () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    const rule = (css: string, selector: string) => {
      const at = css.indexOf(`\n${selector} {`);
      return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
    };
    const min = /const MIN_HEIGHT = (\d+);/.exec(read("src/components/AgentSessions.tsx"))![1];
    const css = read("src/styles/global.css");
    expect(rule(css, ".agents.sized")).toContain(`min-height: ${min}px`);
    expect(rule(css, ".agents-resize")).toMatch(/position: absolute;[^]*cursor: row-resize/);
    // Tutamak mutlak konumlu: bölüm konumlandırılmamışsa sütuna tutunurdu.
    expect(rule(css, ".agents")).toContain("position: relative");

    // Sekmelere yer kalıyor. Grup bölmesinin kuralları `kokpit.css`te olmalı:
    // `global.css`tekileri `.grail-groups`un kendi `flex: 1`i eziyordu, kısa
    // sekme ağacı bile yerin yarısını tutuyordu.
    const rail = (state: string) =>
      rule(
        read("src/styles/kokpit.css"),
        `:root[data-layout="kokpit"] .grail-groups:has(+ .agents${state})`,
      );
    const side = (state: string) => rule(css, `.sidebar-scroll:has(+ .agents${state})`);
    for (const list of [side, rail]) {
      expect(list("")).toContain("flex: 0 1 auto");
      expect(list(".collapsed")).toContain("flex: 1;");
      expect(list(".sized")).toContain(`flex: 1 0 ${min}px`);
    }
    expect(css).not.toContain(".grail-groups:has(");
  });
});

/**
 * İSTEK: "Ana grup kapanınca alt grupları ve sessionları da gizlensin … açılınca
 * en son bırakıldıkları haliyle gelsin … alt gruba eklenen session kendiliğinden
 * girintili görünsün."
 */
describe("alt gruplar", () => {
  const JIRA = { id: "j", name: "JIRA MADDELERİ", collapsed: false };
  const LAYOUT: Partial<AgentMeta> = {
    groups: {
      app: [
        JIRA,
        { id: "k1", name: "ŞA", collapsed: false, parent: "j" },
        { id: "k2", name: "OKUL MODÜLÜ", collapsed: true, parent: "j" },
        { id: "d", name: "Diğer", collapsed: false },
      ],
    },
    members: { "claude:s1": "j", "claude:s2": "k1", "claude:s3": "k2" },
  };
  const show = (patch: Partial<AgentMeta> = {}) => {
    seed(many(4), { ...LAYOUT, ...patch });
    render(<AgentSessions showGroup={false} />);
  };
  const headOf = (title: string) => part(title).querySelector<HTMLElement>(".agents-group-head")!;
  const toggle = (title: string) =>
    fireEvent.click(headOf(title).querySelector(".agents-toggle")!);
  const shown = () =>
    [...document.querySelectorAll(".agents-group .agents-group-name")].map((el) => el.textContent);
  const parents = () =>
    Object.fromEntries(meta().groups.app.map((g) => [g.name, g.parent ?? null]));

  it("ana grup kapanınca hepsi gizli, açılınca alt gruplar bırakıldıkları hâlde", () => {
    show();
    expect(shown()).toEqual(["JIRA MADDELERİ", "ŞA", "OKUL MODÜLÜ", "Diğer"]);
    expect(names(part("JIRA MADDELERİ"))).toEqual(["Başlık s2", "Başlık s1"]);
    // Başlıktaki sayı alt gruplarla birlikte: kapalıyken içinde ne kadar olduğu belli.
    expect(headOf("JIRA MADDELERİ").querySelector(".agents-count")!.textContent).toBe("3");

    toggle("JIRA MADDELERİ");
    expect(shown()).toEqual(["JIRA MADDELERİ", "Diğer"]);
    expect(names(part("JIRA MADDELERİ"))).toEqual([]);

    toggle("JIRA MADDELERİ");
    expect(names(part("ŞA"))).toEqual(["Başlık s2"]);
    expect(names(part("OKUL MODÜLÜ"))).toEqual([]);
  });

  it("alt grup üstünün İÇİNDE çiziliyor ve CSS onu içeri alıyor", () => {
    show();
    const css = readFileSync(join(process.cwd(), "src/styles/global.css"), "utf8");
    expect(css).toMatch(/\.agents-group \.agents-group,\s*\.board-sub \.board-sub \{\s*margin-left: \d+px/);
    expect(part("JIRA MADDELERİ").contains(part("ŞA"))).toBe(true);
    expect(part("ŞA").contains(rowOf(part("ŞA"), "Başlık s2"))).toBe(true);
  });

  it("sağ tıktan 'Alt grup ekle': kapalı grup açılıyor, ad soruluyor", () => {
    show({ groups: { app: [{ ...JIRA, collapsed: true }] }, members: {} });
    fireEvent.contextMenu(headOf("JIRA MADDELERİ"));
    fireEvent.click(menuItem("Alt grup ekle"));
    expect(document.activeElement).toBe(renameBox());
    fireEvent.change(renameBox()!, { target: { value: "NPRTL-231" } });
    fireEvent.keyDown(renameBox()!, { key: "Enter" });
    expect(parents()).toEqual({ "JIRA MADDELERİ": null, "NPRTL-231": "j" });
    expect(part("JIRA MADDELERİ").contains(part("NPRTL-231"))).toBe(true);
  });

  it("menüden taşınıyor: kendi altı seçenek değil, session listesinde üstüyle yazıyor", () => {
    show();
    fireEvent.contextMenu(headOf("JIRA MADDELERİ"));
    submenu("Gruba taşı");
    const labels = () => [...document.querySelectorAll(".ctx-label")].map((el) => el.textContent);
    expect(labels()).toContain("Diğer");
    expect(labels()).not.toContain("ŞA");
    fireEvent.click(menuItem("Diğer"));
    expect(parents()).toMatchObject({ "JIRA MADDELERİ": "d", ŞA: "j" });

    fireEvent.contextMenu(headOf("JIRA MADDELERİ"));
    submenu("Gruba taşı");
    fireEvent.click(menuItem("Gruptan çıkar"));
    expect(parents()).toMatchObject({ "JIRA MADDELERİ": null });

    fireEvent.contextMenu(rowOf(part("Gruplanmamış"), "Başlık s4"));
    submenu("Gruba taşı");
    fireEvent.click(menuItem("JIRA MADDELERİ / OKUL MODÜLÜ"));
    expect(meta().members["claude:s4"]).toBe("k2");
  });

  it("sürükleyerek: ortası altına, kenarları yanına, gruplanmamışlar en üst düzeye", () => {
    show();
    const drag = (from: string, to: string, y: number) => {
      const dt = transfer();
      for (const el of document.querySelectorAll(".agents-group")) {
        withRect(el, { width: 200, height: 100 });
      }
      fireEvent.dragStart(headOf(from), { dataTransfer: dt });
      dragOverAt(part(to), dt, 50, y);
      const { into, drop } = part(to).dataset;
      fireEvent.drop(part(to), { dataTransfer: dt });
      fireEvent.dragEnd(headOf("Diğer"));
      return into === "" ? "içine" : drop;
    };
    expect(drag("Diğer", "JIRA MADDELERİ", 50)).toBe("içine");
    expect(parents()).toMatchObject({ Diğer: "j" });
    expect(drag("Diğer", "Gruplanmamış", 50)).toBe("içine");
    expect(parents()).toMatchObject({ Diğer: null });
    expect(drag("Diğer", "ŞA", 2)).toBe("before");
    expect(shown()).toEqual(["JIRA MADDELERİ", "Diğer", "ŞA", "OKUL MODÜLÜ"]);
    // Kendi altına bırakılamıyor: işaret de yok.
    const before = meta();
    expect(drag("JIRA MADDELERİ", "ŞA", 50)).toBeUndefined();
    expect(meta()).toBe(before);
  });

  it("silinen alt grubun sessionları ana gruba geçiyor; soru bunu söylüyor", async () => {
    show();
    const ask = vi.fn(async (_: { message: string }) => true);
    useStore.setState({ askConfirm: ask as never });
    fireEvent.contextMenu(headOf("ŞA"));
    await act(async () => void fireEvent.click(menuItem("Grubu sil")));
    expect(ask.mock.calls[0][0].message).toContain('"JIRA MADDELERİ" grubuna geçer');
    expect(names(part("JIRA MADDELERİ"))).toEqual(["Başlık s1", "Başlık s2"]);

    fireEvent.contextMenu(headOf("JIRA MADDELERİ"));
    await act(async () => void fireEvent.click(menuItem("Grubu sil")));
    expect(ask.mock.calls[1][0].message).toContain("alt gruplar kendi başına kalır");
    expect(shown()).toEqual(["OKUL MODÜLÜ", "Diğer"]);
    expect(names(part("Gruplanmamış"))).toEqual(["Başlık s1", "Başlık s2", "Başlık s4"]);
    expect(meta().members).toEqual({ "claude:s3": "k2" });
  });
});

describe("ana klasör", () => {
  const refresh = useAgents.getState().refresh;
  const ustte = session("ust", { cwd: "/w", folderKey: "/w", root: null, rootKey: null });

  beforeEach(() => {
    dialog.open.mockReset();
    // Arka uç sorulan klasörün anahtarını tarama sonucuyla veriyor.
    useAgents.setState({
      refresh: async () => {
        const scan = useAgents.getState().scan!;
        const folder = { path: "/w", folderKey: "/w", root: null, rootKey: null };
        useAgents.setState({ scan: { ...scan, folders: [...scan.folders, folder] } });
      },
    });
  });
  afterEach(() => useAgents.setState({ refresh }));

  it("boş listeden seçiliyor, oturumlar geliyor; menüden kaldırılıyor", async () => {
    seed([ustte]);
    render(<AgentSessions showGroup={false} />);
    dialog.open.mockResolvedValue("/w");
    const link = document.querySelector<HTMLElement>(".agents-hint .agents-link")!;
    await act(async () => void fireEvent.click(link));
    // Seçici etkin sekmenin klasöründen başlıyor.
    expect(dialog.open.mock.calls[0][0]).toMatchObject({ directory: true, defaultPath: "/w/app" });
    expect(meta().folders).toEqual({ app: "/w" });
    expect(names(document)).toContain("Başlık ust");
    expect(screen.getByRole("button", { name: "Ana klasör: /w" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Sessions menüsü" }));
    fireEvent.click(menuItem("Ana klasör seçimini kaldır"));
    expect(meta().folders).toEqual({});
    expect(names(document)).toEqual([]);
  });

  it("sonradan seçilince o klasörde önceden açılmış session grupları da geliyor", async () => {
    // Klasör kimsenin değilken panelden açılan grup klasörün kendi listesinde.
    seed([ustte], {
      groups: {
        "folder:/w": [
          { id: "g", name: "Ödeme", collapsed: false, folder: "/w" },
          { id: "k", name: "Boş alt", collapsed: false, folder: "/w", parent: "g" },
          { id: "x", name: "Boş", collapsed: false, folder: "/w" },
        ],
        "folder:/z": [{ id: "z", name: "Başka klasör", collapsed: false, folder: "/z" }],
      },
      members: { "claude:ust": "g" },
    });
    render(<AgentSessions showGroup={false} />);
    expect(document.querySelector(".agents-group")).toBe(null);
    dialog.open.mockResolvedValue("/w");
    const link = document.querySelector<HTMLElement>(".agents-hint .agents-link")!;
    await act(async () => void fireEvent.click(link));
    expect(
      [...document.querySelectorAll(".agents-group .agents-group-name")].map((el) => el.textContent),
    ).toEqual(["Ödeme", "Boş alt", "Boş"]);
    expect(names(part("Ödeme"))).toEqual(["Başlık ust"]);
  });

  it("vazgeçmek seçimi değiştirmiyor; kapalı bölümde seçince bölüm açılıyor", async () => {
    seed([ustte], { open: false });
    render(<AgentSessions showGroup={false} />);
    const button = () => screen.getByRole("button", { name: "Ana klasör seç…" });
    dialog.open.mockResolvedValue(null);
    await act(async () => void fireEvent.click(button()));
    expect(meta()).toMatchObject({ folders: {}, open: false });
    dialog.open.mockResolvedValue("/w");
    await act(async () => void fireEvent.click(button()));
    expect(meta()).toMatchObject({ folders: { app: "/w" }, open: true });
  });
});

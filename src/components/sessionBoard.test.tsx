// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emptyMeta, type AgentMeta } from "../lib/agentMeta";
import { setLanguage } from "../lib/i18n";
import { api } from "../lib/ipc";
import { useAgents } from "../store/useAgents";
import { resolveConfirm, useStore } from "../store/useStore";
import { dataTransfer, dragOverAt, withRect } from "../test/drag";
import type { AgentMessage, AgentSession, Group } from "../types";
import { GroupRail } from "./GroupRail";
import { SessionBoard } from "./SessionBoard";

const dialog = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);

/**
 * "Tüm sessionlar" paneli.
 *
 * İSTEK: "genel sessionlara bakabildiğimiz bir tane buton olmalı. Komut geçmişi
 * butonu üzerine bir buton … sekmeler kısmı yerinde açılması doğru olur";
 * "tek tık yalnızca seçsin"; "klasörleri daralt aç tekilleşsin, toggle olsun".
 */

const NOW = Date.now();
const MIN = 60_000;
const initial = useAgents.getState();
const store = useStore.getState();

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
    tabs: [
      {
        id: `${id}-1`,
        title: id,
        customTitle: null,
        profileId: "p1",
        cwd,
        createdAt: 0,
        lastActiveAt: 0,
        hasScrollback: false,
        lastCommand: null,
        locked: false,
      },
    ],
  };
}

/** `dir` klasöründe, `age` dakika önce çalışmış oturum. */
function session(id: string, dir: string, age: number, patch: Partial<AgentSession> = {}) {
  return {
    tool: "claude",
    id,
    title: id,
    cwd: dir,
    folderKey: dir,
    root: dir,
    rootKey: dir,
    branch: null,
    createdAt: NOW - age * MIN,
    updatedAt: NOW - age * MIN,
    origin: "app",
    open: null,
    activity: null,
    missing: false,
    ...patch,
  } satisfies AgentSession;
}

const LIST = [
  session("Çetele raporu", "/w/portal", 1),
  session("Giriş hatası", "/w/portal", 50, { branch: "fix/login" }),
  session("Sürüm notu", "/w/app", 10),
  session("Eski deneme", "/w/deneme", 900, { origin: "terminal" }),
];

const open = vi.fn(async () => {});
const openInApp = vi.fn(async () => {});

function seed(sessions: AgentSession[] = LIST, meta: Partial<AgentMeta> = {}) {
  useAgents.setState({
    meta: { ...emptyMeta(), ...meta },
    apps: ["claude"],
    runs: {},
    refresh: async () => {},
    open,
    openInApp,
    scan: {
      revision: "1",
      tools: ["claude"],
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
const tree = () => document.querySelector<HTMLElement>(".board-tree")!;
const recent = () => document.querySelector<HTMLElement>(".board-recent");
const names = (el: ParentNode) =>
  [...el.querySelectorAll(".board-name")].map((node) => node.textContent);
const folders = () =>
  [...tree().querySelectorAll(":scope > .board-folder")].map((el) => el.getAttribute("aria-label"));
const folder = (name: string) => within(tree()).getByRole("group", { name });
const toggle = (el: HTMLElement) => el.querySelector<HTMLElement>(".board-toggle")!;
const button = (name: string) => screen.getByRole("button", { name });
const row = (el: HTMLElement, name: string) =>
  within(el).getByText(name).closest<HTMLElement>(".board-row")!;
const choose = (name: string) => fireEvent.click(screen.getByText(name, { selector: ".ctx-label" }));

beforeEach(() => {
  setLanguage("tr");
  open.mockClear();
  openInApp.mockClear();
  useStore.setState({
    ready: true,
    groups: [group("app", "/w/app"), group("web", "/w/web")],
    activeGroupId: "web",
    settings: {
      ...store.settings,
      appearance: { ...store.settings.appearance, design: "kokpit", railExpanded: false },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useAgents.setState(initial, true);
  useStore.setState({ groups: [], activeGroupId: null, settings: store.settings, ui: store.ui });
});

describe("açmak ve kapatmak", () => {
  const column = () => useStore.getState().ui.column;
  const opened = () => act(() => useStore.getState().setUi({ column: "sessions" }));

  it("raydaki simge sekme listesi açıkken de, kapalıyken de", () => {
    render(<GroupRail />);
    const icon = () => screen.queryByRole("button", { name: "Tüm sessionlar" });
    const { settings } = useStore.getState();
    for (const sidebarCollapsed of [false, true]) {
      act(() =>
        useStore.setState({
          settings: { ...settings, appearance: { ...settings.appearance, sidebarCollapsed } },
        }),
      );
      fireEvent.click(icon()!);
      expect(column()).toBe("sessions");
      expect(icon()!.getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(icon()!);
      expect(column()).toBe("tabs");
    }
  });

  it("gruba basmak sekmelere döndürüyor, etkin gruba basmak da", () => {
    render(<GroupRail />);
    for (const at of [0, 0]) {
      opened();
      fireEvent.click(document.querySelectorAll(".grail-item")[at]);
      expect(column()).toBe("tabs");
    }
  });

  it("panelin kendi geri düğmesi", () => {
    seed();
    opened();
    render(<SessionBoard />);
    fireEvent.click(button("Sekmelere dön"));
    expect(column()).toBe("tabs");
  });
});

describe("klasör ağacı", () => {
  it("bütün projeler ada göre; masaüstü oturumları da var", () => {
    seed();
    render(<SessionBoard />);
    expect(folders()).toEqual(["app", "deneme", "portal"]);
    expect(names(tree())).toEqual([]);
    expect(screen.getByText("4 session · 3 klasör")).toBeTruthy();

    fireEvent.click(toggle(folder("portal")));
    expect(names(tree())).toEqual(["Çetele raporu", "Giriş hatası"]);
  });

  it("tek düğme: biri bile açıksa hepsini daraltıyor, değilse genişletiyor", () => {
    seed(LIST, { boardFolders: { "/w/app": { open: true } } });
    render(<SessionBoard />);
    expect(screen.queryByRole("button", { name: "Tüm klasörleri genişlet" })).toBe(null);
    fireEvent.click(button("Tüm klasörleri daralt"));
    expect(names(tree())).toEqual([]);
    fireEvent.click(button("Tüm klasörleri genişlet"));
    expect(names(tree())).toHaveLength(4);
    expect(button("Tüm klasörleri daralt")).toBeTruthy();
  });

  it("favori süzgeci, gizleme ve takma ad klasör menüsünden", () => {
    seed();
    render(<SessionBoard />);
    const pick = (name: string, entry: string) => {
      fireEvent.contextMenu(folder(name).querySelector(".board-head")!);
      choose(entry);
    };
    pick("portal", "Favorilere ekle");
    pick("deneme", "Klasörü gizle");
    expect(folders()).toEqual(["app", "portal"]);
    expect(screen.getByText("3 session · 2 klasör · 1 gizli")).toBeTruthy();

    fireEvent.click(button("Yalnızca favori klasörler"));
    expect(folders()).toEqual(["portal"]);
    fireEvent.click(button("Yalnızca favori klasörler"));

    fireEvent.click(button("Sessions menüsü"));
    choose("Gizli klasörleri göster");
    expect(folders()).toEqual(["app", "deneme", "portal"]);

    pick("app", "Adı değiştir…");
    const box = document.querySelector<HTMLInputElement>(".board input.rename-input")!;
    fireEvent.change(box, { target: { value: "Zeytin" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(folders()).toEqual(["deneme", "portal", "Zeytin"]);
  });

  it("aynı adlı klasörler yoluyla ayrılıyor, worktree projesine sayılıyor", () => {
    const eski = "D:\\Work\\app";
    const worktree = "/w/app/.claude/worktrees/adoring-feynman";
    seed([
      session("a", "/w/app", 1),
      session("b", worktree, 2, { root: null, rootKey: null }),
      session("e", `${worktree}-2`, 5),
      session("c", eski, 3, { folderKey: "d:/work/app", rootKey: "d:/work/app" }),
      session("d", "/w/web", 4),
    ]);
    render(<SessionBoard />);
    expect(folders()).toEqual(["app", "app", "web"]);
    expect([...tree().querySelectorAll(".board-place")].map((el) => el.textContent)).toEqual([
      "/w",
      "D:\\Work",
    ]);
    expect(screen.getByText("5 session · 3 klasör")).toBeTruthy();
  });

  it("kapalı klasörün başlığında durum: bekleyen, çalışanın önünde", () => {
    seed([
      session("a", "/w/app", 1, { activity: "busy" }),
      session("b", "/w/app", 2, { activity: "waiting" }),
    ]);
    render(<SessionBoard />);
    const dots = () =>
      [...tree().querySelectorAll("[role=img]")].map((el) => el.getAttribute("aria-label"));
    expect(dots()).toEqual(["Sizi bekliyor"]);
    fireEvent.click(toggle(folder("app")));
    expect(dots()).toEqual(["Çalışıyor", "Sizi bekliyor"]);
  });

  it("session grubu olan klasörde 'Grupsuz' da var, olmayanda yok", () => {
    seed(LIST, {
      groups: { "folder:/w/portal": [{ id: "x", name: "Rapor", collapsed: false }] },
      members: { "claude:Çetele raporu": "x" },
      boardFolders: { "/w/portal": { open: true }, "/w/app": { open: true } },
    });
    render(<SessionBoard />);
    expect(names(within(folder("portal")).getByRole("group", { name: "Rapor" }))).toEqual([
      "Çetele raporu",
    ]);
    expect(names(within(folder("portal")).getByRole("group", { name: "Grupsuz" }))).toEqual([
      "Giriş hatası",
    ]);
    expect(within(folder("app")).queryByRole("group", { name: "Grupsuz" })).toBe(null);
  });
});

it("klasör menüsünden açılan boş grup klasöründe duruyor, session içine taşınabiliyor", () => {
  seed();
  render(<SessionBoard />);
  fireEvent.contextMenu(folder("portal").querySelector(".board-head")!);
  choose("Yeni session grubu");
  const box = document.querySelector<HTMLInputElement>(".board input.rename-input")!;
  fireEvent.change(box, { target: { value: "Raporlar" } });
  fireEvent.keyDown(box, { key: "Enter" });
  const raporlar = () => within(folder("portal")).getByRole("group", { name: "Raporlar" });
  expect(names(raporlar())).toEqual([]);

  vi.useFakeTimers();
  fireEvent.contextMenu(row(folder("portal"), "Çetele raporu"));
  choose("Gruba taşı");
  act(() => void vi.advanceTimersByTime(500));
  choose("Raporlar");
  vi.useRealTimers();
  expect(names(raporlar())).toEqual(["Çetele raporu"]);
  fireEvent.click(toggle(raporlar()));
  expect(names(folder("portal"))).toEqual(["Giriş hatası"]);
});

describe("SessionBoard'dan içe aktarma", () => {
  const board = {
    state: {
      workspaces: { "\\w\\portal": { groups: [{ id: "a", name: "Raporlar" }] } },
      assignments: { local_1: "a" },
    },
    ids: { local_1: "Çetele raporu" },
  };
  const pick = (entry: string) => {
    vi.useFakeTimers();
    fireEvent.click(button("Sessions menüsü"));
    choose("SessionBoard'dan içe aktar");
    act(() => void vi.advanceTimersByTime(500));
    choose(entry);
    vi.useRealTimers();
  };
  const confirm = () => useStore.getState().ui.confirm;
  const answer = (ok: boolean) => act(async () => resolveConfirm(confirm()!.id, ok));

  it("önce ne geleceğini gösteriyor; vazgeçince hiçbir şey değişmiyor", async () => {
    const read = vi.spyOn(api, "sessionBoardRead").mockResolvedValue(board);
    seed();
    render(<SessionBoard />);
    pick("Bu bilgisayardaki kayıttan");
    await vi.waitFor(() => expect(confirm()?.message).toMatch(/1 grup, 1 session/));
    expect(read).toHaveBeenCalledWith(null);
    await answer(false);
    expect(meta().groups).toEqual({});

    pick("Bu bilgisayardaki kayıttan");
    await vi.waitFor(() => expect(confirm()).toBeTruthy());
    await answer(true);
    await vi.waitFor(() => expect(meta().members["claude:Çetele raporu"]).toBe("sb-a"));
  });

  it("kayıt yoksa ve dosya bozuksa söylüyor", async () => {
    const read = vi.spyOn(api, "sessionBoardRead").mockResolvedValue(null);
    seed();
    render(<SessionBoard />);
    const toast = () => useStore.getState().ui.toast?.text;
    pick("Bu bilgisayardaki kayıttan");
    await vi.waitFor(() => expect(toast()).toMatch(/kaydı yok/));

    dialog.open.mockResolvedValue("C:/x.json");
    read.mockRejectedValue("C:/x.json");
    pick("Dosya seçerek…");
    await vi.waitFor(() => expect(toast()).toMatch(/okunamadı: C:\/x\.json/));
    expect(read).toHaveBeenLastCalledWith("C:/x.json");
  });
});

describe("arama", () => {
  const search = (text: string) =>
    fireEvent.change(screen.getByLabelText("Session ara"), { target: { value: text } });

  it("Türkçe harf aranmıyor; ad, klasör ve dalda; kapalı klasör açılıyor", () => {
    seed();
    render(<SessionBoard />);
    search("cetele");
    expect(names(tree())).toEqual(["Çetele raporu"]);
    expect(recent()).toBe(null);
    search("PORTAL");
    expect(names(tree())).toHaveLength(2);
    search("fix/log");
    expect(names(tree())).toEqual(["Giriş hatası"]);
    search("yok böyle");
    expect(screen.getByText("Eşleşen session yok.")).toBeTruthy();
    search("");
    // Aramanın açtığı klasör kayda geçmedi.
    expect(names(tree())).toEqual([]);
  });
});

describe("son çalıştırılanlar", () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    session(`s${i}`, i % 2 ? "/w/app" : "/w/portal", i + 1),
  );

  it("beşer beşer uzuyor, 'Daha az' beşe döndürüyor", () => {
    seed(many);
    render(<SessionBoard />);
    expect(names(recent()!)).toEqual(["s0", "s1", "s2", "s3", "s4"]);
    fireEvent.click(button("Daha fazla"));
    fireEvent.click(button("Daha fazla"));
    expect(names(recent()!)).toHaveLength(12);
    expect(screen.queryByRole("button", { name: "Daha fazla" })).toBe(null);
    fireEvent.click(button("Daha az"));
    expect(names(recent()!)).toHaveLength(5);
  });

  it("menüden gizleniyor ve geri geliyor", () => {
    seed(many);
    render(<SessionBoard />);
    const flip = () => {
      fireEvent.click(button("Sessions menüsü"));
      choose("Son çalıştırılanları göster");
    };
    flip();
    expect(recent()).toBe(null);
    expect(meta().board.showRecent).toBe(false);
    flip();
    expect(recent()).not.toBe(null);
  });

  it("Grupla klasöre göre topluyor, en yeni klasör üstte", () => {
    seed(many);
    render(<SessionBoard />);
    fireEvent.click(button("Grupla"));
    expect(names(recent()!)).toEqual(["s0", "s2", "s4", "s1", "s3"]);
    expect(meta().board.grouped).toBe(true);
  });
});

describe("satır", () => {
  function portal() {
    seed(LIST, { boardFolders: { "/w/portal": { open: true }, "/w/app": { open: true } } });
    render(<SessionBoard />);
    return row(tree(), "Çetele raporu");
  }

  it("tek tık yalnızca seçiyor; çift tık ve Enter açıyor", () => {
    const el = portal();
    fireEvent.click(el);
    expect(el.getAttribute("aria-pressed")).toBe("true");
    expect(open).not.toHaveBeenCalled();
    fireEvent.doubleClick(el);
    fireEvent.keyDown(el, { key: "Enter" });
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("projesinin grubunda açılıyor, grubu yoksa etkin grupta", () => {
    portal();
    const resume = (name: string) =>
      fireEvent.click(
        within(row(tree(), name)).getByRole("button", { name: "Yeni sekmede sürdür" }),
      );
    resume("Çetele raporu");
    resume("Sürüm notu");
    expect(open.mock.calls.map((call) => (call as unknown[])[1])).toEqual(["web", "app"]);
  });

  it("uygulama düğmesi ve sağ tık menüsü", () => {
    const el = portal();
    fireEvent.click(within(el).getByRole("button", { name: "Claude uygulamasında aç" }));
    expect(openInApp).toHaveBeenCalledTimes(1);

    fireEvent.contextMenu(el);
    choose("Adı değiştir…");
    const box = document.querySelector<HTMLInputElement>(".board input.rename-input")!;
    fireEvent.change(box, { target: { value: "Yeni ad" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(meta().names["claude:Çetele raporu"]).toBe("Yeni ad");
    // Ağaçta ve üst şeritte aynı ad.
    expect(screen.getAllByText("Yeni ad")).toHaveLength(2);
  });

  it("kopyala düğmesi /resume komutunu kopyalıyor, kalem adı değiştiriyor", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    seed([session("abc-1", "/w/app", 1)], { boardFolders: { "/w/app": { open: true } } });
    render(<SessionBoard />);
    const el = row(tree(), "abc-1");
    fireEvent.click(within(el).getByRole("button", { name: "“/resume” komutunu kopyala" }));
    expect(writeText).toHaveBeenCalledWith("/resume abc-1");
    vi.unstubAllGlobals();

    fireEvent.click(within(el).getByRole("button", { name: "Adı değiştir" }));
    const box = el.querySelector<HTMLInputElement>("input.rename-input")!;
    fireEvent.change(box, { target: { value: "Yeni ad" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(meta().names["claude:abc-1"]).toBe("Yeni ad");
    expect(open).not.toHaveBeenCalled();
  });

  it("projesi bir grupta olan klasörün yeni session grubu sekmelerin altında da görünüyor", () => {
    portal();
    vi.useFakeTimers();
    const newGroup = (name: string) => {
      fireEvent.contextMenu(row(tree(), name));
      choose("Gruba taşı");
      act(() => void vi.advanceTimersByTime(500));
      choose("Yeni grup…");
    };
    newGroup("Sürüm notu");
    newGroup("Çetele raporu");
    vi.useRealTimers();
    expect(Object.keys(meta().groups)).toEqual(["app", "folder:/w/portal"]);
  });
});

/**
 * İSTEK: "Sürükle bırak yapabilmeliyiz"; "ana grup oluşturup, bir kaç grubu
 * altına taşıyabilmeliyim". Yer hesabının kendisi `lib/sessionBoard.test.ts`te.
 */
describe("sürükle-bırak ve ana grup", () => {
  const MAIN = { id: "m", name: "Ana", collapsed: false };
  const grup = (id: string, name: string) => ({ id, name, collapsed: false, folder: "/w/portal" });
  /** "Ana"nın içinde deneme; portal açık, iki session grubu var. */
  const LAYOUT: Partial<AgentMeta> = {
    mainGroups: [MAIN],
    boardFolders: { "/w/deneme": { main: "m" }, "/w/portal": { open: true } },
    groups: { "folder:/w/portal": [grup("g1", "Rapor"), grup("g2", "Hata")] },
    members: { "claude:Giriş hatası": "g1" },
  };
  const MORE = [
    ...LIST,
    session("Üçüncü iş", "/w/portal", 60),
    session("Dördüncü iş", "/w/portal", 70),
  ];

  const board = (patch: Partial<AgentMeta> = {}) => {
    seed(MORE, { ...LAYOUT, ...patch });
    render(<SessionBoard />);
  };
  const head = (name: string) => folder(name).querySelector<HTMLElement>(".board-head")!;
  const section = (el: ParentNode) =>
    [...el.querySelectorAll(":scope > div[role=group]")].map((e) => e.getAttribute("aria-label"));
  const inside = (name: string) => section(folder(name).querySelector(".board-kids, .board-nested")!);
  const pressed = () =>
    names(tree()).filter((_, at) =>
      tree().querySelectorAll(".board-row")[at].matches("[aria-pressed=true]"),
    );
  const search = (text: string) =>
    fireEvent.change(screen.getByLabelText("Session ara"), { target: { value: text } });
  const rename = (text: string) => {
    const box = document.querySelector<HTMLInputElement>(".board input.rename-input")!;
    fireEvent.change(box, { target: { value: text } });
    fireEvent.keyDown(box, { key: "Enter" });
  };
  const submenu = (name: string) => {
    vi.useFakeTimers();
    choose(name);
    act(() => void vi.advanceTimersByTime(500));
    vi.useRealTimers();
  };
  const entries = () =>
    [...document.querySelectorAll(".ctx-label, .ctx-header")].map((el) => el.textContent);

  /** Tutup hedefin üstüne götürür; `f`: imleç bölümün neresinde (0 üst, 1 alt). */
  function hold(from: Element, to: Element, f = 0.5) {
    const dt = dataTransfer();
    dt.setDragImage = vi.fn();
    fireEvent.dragStart(from, { dataTransfer: dt });
    for (const block of [".board-sub", ".board-folder", ".board-main"]) {
      const el = to.closest(block);
      if (el) withRect(el, { width: 200, height: 100 });
    }
    const accepted = dragOverAt(to, dt, 50, f * 100);
    const [mark] = document.querySelectorAll<HTMLElement>("[data-drop], [data-into]");
    return {
      accepted,
      ghost: vi.mocked(dt.setDragImage).mock.calls.map((call) => (call as Element[])[0].textContent),
      mark: mark && `${mark.getAttribute("aria-label")}: ${mark.dataset.drop ?? "içine"}`,
      drop: () => {
        fireEvent.drop(to, { dataTransfer: dt });
        fireEvent.dragEnd(from);
      },
    };
  }
  const drag = (from: Element, to: Element, f?: number) => {
    const held = hold(from, to, f);
    held.drop();
    return held.mark;
  };

  it("klasör ana grubun içine, iki klasörün arasına ve geri dışarı", () => {
    board();
    expect(section(tree())).toEqual(["Ana", "app", "portal"]);

    expect(drag(head("app"), folder("Ana").querySelector(".board-head")!)).toBe("Ana: içine");
    expect(inside("Ana")).toEqual(["app", "deneme"]);

    expect(drag(head("app"), head("portal"), 0.9)).toBe("portal: after");
    expect(section(tree())).toEqual(["Ana", "portal", "app"]);

    // Ana gruptaki klasörün yanına bırakmak da içeri alıyor.
    expect(drag(head("portal"), head("deneme"), 0.1)).toBe("deneme: before");
    expect(inside("Ana")).toEqual(["portal", "deneme"]);

    // Başlığın üst kenarı ve listenin altındaki boşluk: ana grubun dışı.
    expect(drag(head("app"), folder("Ana").querySelector(".board-head")!, 0.02)).toBe("Ana: before");
    expect(section(tree())).toEqual(["app", "Ana"]);
    expect(drag(head("deneme"), tree())).toBe("Ana: after");
    expect(section(tree())).toEqual(["app", "Ana", "deneme"]);
  });

  it("ana grup klasörleriyle taşınıyor, başka ana grubun içine girmiyor", () => {
    board({
      mainGroups: [MAIN, { id: "n", name: "Bakım", collapsed: false }],
      boardFolders: { "/w/deneme": { main: "m" }, "/w/portal": { main: "n" } },
    });
    const main = (name: string) => folder(name).querySelector(".board-head")!;
    expect(drag(main("Ana"), head("app"), 0.9)).toBe("app: after");
    expect(section(tree())).toEqual(["Bakım", "app", "Ana"]);
    // İçindeki klasörün üstünde de hedef ana grubun kendisi.
    expect(drag(main("Ana"), head("portal"), 0.1)).toBe("Bakım: before");
    expect(section(tree())).toEqual(["Ana", "Bakım", "app"]);
    expect(inside("Ana")).toEqual(["deneme"]);
    expect(inside("Bakım")).toEqual(["portal"]);
  });

  it("session kendi klasöründeki gruba giriyor, çıkıyor; başka klasöre bırakılamıyor", () => {
    board({ boardFolders: { "/w/app": { open: true }, "/w/portal": { open: true } } });
    const portal = () => folder("portal");
    const grouped = () => within(portal()).getByRole("group", { name: "Hata" });
    expect(drag(row(portal(), "Çetele raporu"), grouped())).toBe("Hata: içine");
    // Üstteki şeritten de tutuluyor.
    expect(drag(row(recent()!, "Dördüncü iş"), grouped())).toBe("Hata: içine");
    expect(names(grouped())).toEqual(["Çetele raporu", "Dördüncü iş"]);
    expect(drag(row(grouped(), "Dördüncü iş"), head("portal"))).toBe("portal: içine");

    expect(drag(row(grouped(), "Çetele raporu"), row(portal(), "Üçüncü iş"))).toBe("Grupsuz: içine");
    expect(names(grouped())).toEqual([]);

    // "Grupsuz" hiç çizilmiyorken de gruptan çıkarılabiliyor.
    expect(drag(row(portal(), "Giriş hatası"), head("portal"))).toBe("portal: içine");
    expect(meta().members).toEqual({});

    for (const target of [head("app"), row(tree(), "Sürüm notu"), tree()]) {
      expect(hold(row(portal(), "Üçüncü iş"), target).accepted).toBe(false);
    }
  });

  it("session grubu yalnızca kendi klasöründe sıralanıyor", () => {
    board();
    const sub = (name: string) =>
      within(folder("portal")).getByRole("group", { name }).querySelector(".board-head")!;
    expect(drag(sub("Hata"), sub("Rapor"), 0.05)).toBe("Rapor: before");
    expect(inside("portal")).toEqual(["Hata", "Rapor", "Grupsuz"]);
    // "Grupsuz" hep sonda: üstüne bırakmak son grubun ardı demek.
    expect(drag(sub("Hata"), sub("Grupsuz"), 0.1)).toBe("Rapor: after");
    expect(inside("portal")).toEqual(["Rapor", "Hata", "Grupsuz"]);
    expect(hold(sub("Hata"), head("app")).accepted).toBe(false);
  });

  it("alt grup: sürükleyerek giriyor, çıkıyor; ana grup kapanınca gizleniyor", () => {
    board({ members: { "claude:Giriş hatası": "g1", "claude:Üçüncü iş": "g2" } });
    const sub = (name: string) => within(folder("portal")).getByRole("group", { name });
    const top = (name: string) => sub(name).querySelector<HTMLElement>(".board-head")!;
    expect(drag(top("Hata"), top("Rapor"))).toBe("Rapor: içine");
    expect(inside("portal")).toEqual(["Rapor", "Grupsuz"]);
    expect(section(sub("Rapor"))).toEqual(["Hata"]);
    expect(names(sub("Rapor"))).toEqual(["Üçüncü iş", "Giriş hatası"]);
    expect(top("Rapor").querySelector(".board-count")!.textContent).toBe("2");
    // Kendi altına giremiyor.
    expect(drag(top("Rapor"), top("Hata"))).toBeUndefined();

    fireEvent.click(toggle(sub("Hata")));
    fireEvent.click(toggle(sub("Rapor")));
    expect(names(sub("Rapor"))).toEqual([]);
    expect(within(folder("portal")).queryByRole("group", { name: "Hata" })).toBe(null);
    // Alt grup bırakıldığı gibi, kapalı geliyor.
    fireEvent.click(toggle(sub("Rapor")));
    expect(names(sub("Rapor"))).toEqual(["Giriş hatası"]);

    expect(drag(top("Hata"), head("portal"))).toBe("portal: içine");
    expect(inside("portal")).toEqual(["Rapor", "Hata", "Grupsuz"]);
  });

  it("alt grup sağ tıktan açılıyor, sıralanıyor ve silinince sessionı üstüne geçiyor", async () => {
    useStore.setState({ askConfirm: async () => true });
    board();
    const sub = (name: string) => within(folder("portal")).getByRole("group", { name });
    const top = (name: string) => sub(name).querySelector<HTMLElement>(".board-head")!;
    for (const name of ["ŞA", "NPRTL-231"]) {
      fireEvent.contextMenu(top("Rapor"));
      choose("Alt grup ekle");
      rename(name);
    }
    expect(section(sub("Rapor"))).toEqual(["ŞA", "NPRTL-231"]);
    fireEvent.contextMenu(top("NPRTL-231"));
    choose("Yukarı taşı");
    expect(section(sub("Rapor"))).toEqual(["NPRTL-231", "ŞA"]);

    fireEvent.contextMenu(row(folder("portal"), "Üçüncü iş"));
    submenu("Gruba taşı");
    choose("Rapor / ŞA");
    expect(names(sub("ŞA"))).toEqual(["Üçüncü iş"]);
    fireEvent.contextMenu(top("ŞA"));
    await act(async () => choose("Grubu sil"));
    expect(section(sub("Rapor"))).toEqual(["NPRTL-231"]);
    expect(names(sub("Rapor"))).toEqual(["Giriş hatası", "Üçüncü iş"]);
  });

  it("yeri değiştirmeyecek bırakmada işaret yok, dosyaya da yazılmıyor", () => {
    board();
    const before = meta();
    expect(drag(head("app"), head("app"))).toBeUndefined();
    expect(drag(head("app"), head("portal"), 0.1)).toBeUndefined();
    expect(drag(head("deneme"), folder("Ana").querySelector(".board-head")!)).toBeUndefined();
    expect(meta()).toBe(before);
  });

  it("sürükleme satır eklemiyor; ağaçtan çıkınca işaret kalkıyor", () => {
    // WebKit, `dragstart`ta yerleşim kayarsa sürüklemeyi iptal ediyor.
    board();
    const count = () => document.querySelectorAll(".board *").length;
    const once = count();
    const held = hold(head("app"), folder("Ana").querySelector(".board-head")!);
    expect(count()).toBe(once);
    expect(head("app").parentElement!.className).toContain("dragging");
    fireEvent.dragLeave(tree());
    expect(document.querySelector("[data-into]")).toBe(null);
    held.drop();
    expect(section(tree())).toEqual(["Ana", "app", "portal"]);
    expect(document.querySelector(".dragging")).toBe(null);
  });

  it("sürerken tazelenen liste bekletiliyor: tutulan satır yerinden kalkmıyor", () => {
    board();
    const scan = useAgents.getState().scan!;
    const from = row(tree(), "Üçüncü iş");
    fireEvent.dragStart(from, { dataTransfer: dataTransfer() });
    act(() =>
      useAgents.setState({
        scan: { ...scan, sessions: scan.sessions.filter((s) => s.id !== "Üçüncü iş") },
      }),
    );
    expect(from.isConnected).toBe(true);
    fireEvent.dragEnd(from);
    expect(from.isConnected).toBe(false);
  });

  it("aramada başlıklar, ad yazılırken satırın kendisi sürüklenmiyor", () => {
    board();
    const draggable = () =>
      [...tree().querySelectorAll("[draggable=true]")].map(
        (el) => el.querySelector(".board-label, .board-name")?.textContent,
      );
    expect(draggable()).toEqual(expect.arrayContaining(["Ana", "app", "Rapor", "Üçüncü iş"]));
    expect(draggable()).not.toContain("Grupsuz");
    search("üçüncü");
    expect(draggable()).toEqual(["Üçüncü iş"]);
    fireEvent.click(within(row(tree(), "Üçüncü iş")).getByRole("button", { name: "Adı değiştir" }));
    expect(draggable()).toEqual([]);
  });

  it("Ctrl tek tek, Shift aralık seçiyor; sürükleyince hepsi gidiyor", () => {
    board();
    const at = (name: string) => row(tree(), name);
    fireEvent.click(at("Çetele raporu"));
    fireEvent.click(at("Dördüncü iş"), { ctrlKey: true });
    expect(pressed()).toEqual(["Çetele raporu", "Dördüncü iş"]);
    fireEvent.click(at("Dördüncü iş"), { ctrlKey: true });
    expect(pressed()).toEqual(["Çetele raporu"]);
    fireEvent.click(at("Çetele raporu"));
    fireEvent.click(at("Dördüncü iş"), { shiftKey: true });
    expect(pressed()).toEqual(["Çetele raporu", "Üçüncü iş", "Dördüncü iş"]);

    // Seçimin dışından tutulan satır tek başına gidiyor, seçim duruyor.
    const alone = hold(at("Giriş hatası"), at("Üçüncü iş"));
    expect(alone.ghost).toEqual([]);
    fireEvent.dragEnd(at("Giriş hatası"));
    expect(pressed()).toHaveLength(3);

    const held = hold(at("Üçüncü iş"), within(folder("portal")).getByRole("group", { name: "Hata" }));
    expect(held.ghost).toEqual(["3 session seçili"]);
    held.drop();
    expect(Object.values(meta().members)).toEqual(["g1", "g2", "g2", "g2"]);
    expect(pressed()).toEqual([]);
  });

  it("seçim klasörle sınırlı; Esc ve düz tık bırakıyor", () => {
    board({ boardFolders: { "/w/app": { open: true }, "/w/portal": { open: true } } });
    const at = (name: string) => row(tree(), name);
    fireEvent.click(at("Çetele raporu"));
    fireEvent.click(at("Üçüncü iş"), { ctrlKey: true });
    fireEvent.keyDown(at("Üçüncü iş"), { key: "Escape" });
    expect(pressed()).toEqual([]);
    fireEvent.click(at("Çetele raporu"));
    fireEvent.click(at("Sürüm notu"), { ctrlKey: true });
    expect(pressed()).toEqual(["Sürüm notu"]);
    fireEvent.click(toggle(folder("app")));
    expect(pressed()).toEqual([]);
  });

  it("birkaç klasör Ctrl ile seçilip birlikte taşınıyor; Ctrl'li tık klasörü açmıyor", () => {
    board();
    fireEvent.click(toggle(folder("app")), { ctrlKey: true });
    fireEvent.click(toggle(folder("portal")), { ctrlKey: true });
    expect(names(folder("app"))).toEqual([]);
    const held = hold(head("app"), folder("Ana").querySelector(".board-head")!);
    expect(held.ghost).toEqual(["2 klasör seçili"]);
    held.drop();
    expect(section(tree())).toEqual(["Ana"]);
    expect(inside("Ana")).toEqual(["app", "deneme", "portal"]);

    // Listenin altındaki boşluğa: biri zaten sondaysa öteki onun yanına.
    drag(head("app"), tree());
    drag(head("deneme"), tree());
    drag(head("portal"), tree());
    expect(section(tree())).toEqual(["Ana", "app", "deneme", "portal"]);
    fireEvent.click(head("app"), { ctrlKey: true });
    fireEvent.click(head("portal"), { ctrlKey: true });
    drag(head("app"), tree());
    expect(section(tree())).toEqual(["Ana", "deneme", "app", "portal"]);
  });

  it("seçilenlerin menüsü: hepsi birden gruba ya da ana gruba", () => {
    board();
    fireEvent.click(row(tree(), "Çetele raporu"));
    fireEvent.click(row(tree(), "Giriş hatası"), { ctrlKey: true });
    fireEvent.contextMenu(row(tree(), "Çetele raporu"));
    expect(entries()).toEqual(["2 session seçili", "Gruba taşı", "2 sessionı sil"]);
    submenu("Gruba taşı");
    choose("Hata");
    expect(meta().members).toEqual({ "claude:Çetele raporu": "g2", "claude:Giriş hatası": "g2" });

    fireEvent.click(head("app"), { ctrlKey: true });
    fireEvent.click(head("deneme"), { ctrlKey: true });
    fireEvent.contextMenu(head("deneme"));
    expect(entries()).toEqual(["2 klasör seçili", "Ana gruba taşı"]);
    submenu("Ana gruba taşı");
    choose("Yeni ana grup…");
    rename("Scratch");
    expect(inside("Scratch")).toEqual(["app", "deneme"]);
  });

  /** İSTEK: "sessionları silebilmeliyim." */
  it("silmek: biri menüden, seçilenler birden, Delete tuşuyla; seçim boşalıyor", async () => {
    const remove = vi.fn(async (list: readonly AgentSession[]) => list.map((s) => `claude:${s.id}`));
    useAgents.setState({ remove });
    board();
    const asked = () => remove.mock.lastCall![0].map((s) => s.id);
    fireEvent.contextMenu(row(tree(), "Giriş hatası"));
    await act(async () => choose("Sessionı sil"));
    expect(asked()).toEqual(["Giriş hatası"]);

    fireEvent.click(row(tree(), "Çetele raporu"));
    fireEvent.click(row(tree(), "Giriş hatası"), { ctrlKey: true });
    fireEvent.contextMenu(row(tree(), "Çetele raporu"));
    await act(async () => choose("2 sessionı sil"));
    expect(asked()).toHaveLength(2);
    expect(document.querySelector(".board-tree .selected")).toBe(null);

    // Vazgeçilen silmede seçim yerinde.
    remove.mockResolvedValueOnce([]);
    const el = row(tree(), "Çetele raporu");
    fireEvent.click(el);
    await act(async () => void fireEvent.keyDown(el, { key: "Delete" }));
    expect(asked()).toEqual(["Çetele raporu"]);
    expect(el.getAttribute("aria-pressed")).toBe("true");
  });

  it("aynı işler sağ tıktan: taşı, çıkar, yukarı ve aşağı, ada göre sırala", () => {
    board();
    const menu = (name: string) => fireEvent.contextMenu(folder(name).querySelector(".board-head")!);
    menu("app");
    submenu("Ana gruba taşı");
    choose("Ana");
    expect(inside("Ana")).toEqual(["app", "deneme"]);
    menu("deneme");
    choose("Yukarı taşı");
    expect(inside("Ana")).toEqual(["deneme", "app"]);
    // En üstteki daha yukarı gitmiyor.
    menu("deneme");
    choose("Yukarı taşı");
    expect(inside("Ana")).toEqual(["deneme", "app"]);
    fireEvent.keyDown(document.body, { key: "Escape" });
    menu("deneme");
    submenu("Ana gruba taşı");
    choose("Ana gruptan çıkar");
    expect(section(tree())).toEqual(["Ana", "deneme", "portal"]);
    menu("Ana");
    choose("Aşağı taşı");
    expect(section(tree())).toEqual(["deneme", "Ana", "portal"]);

    fireEvent.click(button("Sessions menüsü"));
    choose("Klasörleri ada göre sırala");
    expect(section(tree())).toEqual(["Ana", "deneme", "portal"]);
    fireEvent.click(button("Sessions menüsü"));
    expect(entries()).not.toContain("Klasörleri ada göre sırala");
  });

  it("boş ana grup açılıp adlandırılıyor; silmek soruyor, klasörler kalıyor", async () => {
    board();
    search("üçüncü");
    fireEvent.click(button("Sessions menüsü"));
    choose("Yeni ana grup");
    rename("Scratch");
    expect(section(tree())).toEqual(["Ana", "Scratch", "app", "portal"]);
    expect(folder("Scratch").textContent).toContain("Klasörleri buraya sürükleyin");

    // Klasörün boş session grubu da aramada görünmezdi.
    search("üçüncü");
    fireEvent.contextMenu(head("portal"));
    choose("Yeni session grubu");
    rename("Boş");
    expect(inside("portal")).toContain("Boş");

    const ask = vi.fn(async () => false);
    useStore.setState({ askConfirm: ask });
    const remove = async () => {
      fireEvent.contextMenu(folder("Ana").querySelector(".board-head")!);
      await act(async () => choose("Ana grubu sil"));
    };
    await remove();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(section(tree())).toContain("Ana");
    ask.mockResolvedValue(true);
    await remove();
    expect(section(tree())).toEqual(["Scratch", "app", "deneme", "portal"]);
    useStore.setState({ askConfirm: store.askConfirm });
  });

  /** İSTEK: "grupları renklendirmeler yapabilmeliyiz." */
  it("klasör, ana grup ve session grubu renklendiriliyor", () => {
    board({
      groups: { "folder:/w/portal": [{ id: "s", name: "Notlar", collapsed: false, folder: "/w/portal" }] },
      boardFolders: { "/w/portal": { open: true } },
    });
    const paint = (el: HTMLElement) => {
      const top = el.querySelector<HTMLElement>(".board-head")!;
      fireEvent.contextMenu(top);
      choose("Rengi değiştir");
      fireEvent.click(within(el).getByTitle("#bc8cff"));
      expect(top.style.getPropertyValue("--ink")).toMatch(/^#[0-9a-f]{6}$/);
      fireEvent.click(within(el).getByTitle("Kapat"));
    };
    paint(within(folder("portal")).getByRole("group", { name: "Notlar" }));
    paint(folder("portal"));
    paint(folder("Ana"));
    expect(meta().groups["folder:/w/portal"][0].color).toBe("#bc8cff");
    expect(meta().boardFolders["/w/portal"].color).toBe("#bc8cff");
    expect(meta().mainGroups[0].color).toBe("#bc8cff");
    expect(document.querySelector(".color-picker")).toBe(null);
  });

  it("kapalı ana grup: genişlet ve içine açılan session grubu onu da açıyor", () => {
    const closed = { mainGroups: [{ ...MAIN, collapsed: true }] };
    board({ ...closed, boardFolders: { "/w/deneme": { main: "m" } } });
    expect(folder("Ana").querySelector(".board-count")!.textContent).toBe("1");
    expect(folder("Ana").querySelector(".board-kids")).toBe(null);
    fireEvent.click(button("Tüm klasörleri genişlet"));
    expect(names(folder("Ana"))).toEqual(["Eski deneme"]);

    fireEvent.click(toggle(folder("Ana")));
    fireEvent.click(button("Daha fazla"));
    fireEvent.contextMenu(row(recent()!, "Eski deneme"));
    submenu("Gruba taşı");
    choose("Yeni grup…");
    rename("Notlar");
    expect(names(within(folder("deneme")).getByRole("group", { name: "Notlar" }))).toEqual([
      "Eski deneme",
    ]);
  });
});

it("açıkken liste tazeleniyor, kapanınca duruyor", () => {
  vi.useFakeTimers();
  const refresh = vi.fn(async () => {});
  seed();
  useAgents.setState({ refresh });
  const { unmount } = render(<SessionBoard />);
  expect(refresh).toHaveBeenCalledTimes(1);
  act(() => void vi.advanceTimersByTime(20_000));
  expect(refresh).toHaveBeenCalledTimes(2);
  unmount();
  vi.advanceTimersByTime(60_000);
  expect(refresh).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

it("kenarından boyutlanıyor, sınırda duruyor ve hatırlanıyor", () => {
  seed();
  const { container } = render(<SessionBoard />);
  const edge = container.querySelector(".sidebar-resize")!;
  fireEvent.mouseDown(edge, { clientX: 340 });
  fireEvent.mouseMove(window, { clientX: 400 });
  fireEvent.mouseUp(window);
  expect(meta().board.width).toBe(400);
  fireEvent.mouseDown(edge, { clientX: 400 });
  fireEvent.mouseMove(window, { clientX: 2000 });
  fireEvent.mouseUp(window);
  expect(meta().board.width).toBe(480);
});

/**
 * İSTEK: "Tüm sessionlar diyince sağ tarafta en son açık terminal kalıyor kafa
 * karıştırıyor."
 */
describe("sağdaki ayrıntı", () => {
  const ui = () => useStore.getState().ui;
  const detail = () => screen.queryByRole("region", { name: "Session ayrıntısı" });
  const read = vi.fn(async (): Promise<AgentMessage[] | null> => []);
  const show = (list = LIST, patch: Partial<AgentMeta> = {}) => {
    seed(list, patch);
    vi.spyOn(api, "agentMessages").mockImplementation(read);
    act(() => useStore.getState().toggleColumn("sessions"));
    render(<SessionBoard />);
  };
  const pickRow = async (name: string) => {
    await act(async () => fireEvent.click(row(recent()!, name)));
  };

  beforeEach(() => {
    read.mockReset().mockResolvedValue([]);
  });

  it("panel açılınca terminalin yerinde; seçim yokken ne yapılacağını söylüyor", () => {
    show();
    expect(ui().page).toBe("session");
    expect(within(detail()!).getByText("Ayrıntısını görmek için soldan bir session seçin")).toBeTruthy();
    fireEvent.click(within(detail()!).getByRole("button", { name: "Terminale dön" }));
    expect([ui().page, ui().column]).toEqual([null, "tabs"]);
  });

  it("seçilenin yeri, bilgileri ve son mesajları", async () => {
    read.mockResolvedValue([
      { author: "user", text: "Düzelt **şunu**", at: NOW },
      { author: "agent", text: "Bakıyorum", at: null },
      { author: "agent", text: "**Düzeldi**", at: null },
    ]);
    show(LIST, {
      groups: {
        "folder:/w/portal": [
          { id: "g", name: "Hatalar", collapsed: false, folder: "/w/portal" },
          { id: "k", name: "Giriş", collapsed: false, folder: "/w/portal", parent: "g" },
        ],
      },
      members: { "claude:Giriş hatası": "k" },
    } as Partial<AgentMeta>);
    await pickRow("Giriş hatası");
    const text = detail()!.textContent!;
    expect(text).toContain("portal › Hatalar › Giriş");
    expect(text).toContain("fix/login");
    expect(text).toContain("Kapalı");
    // Art arda gelenler tek başlık altında.
    expect([...detail()!.querySelectorAll("h4")].map((el) => el.textContent)).toEqual(["Siz", "Claude"]);
    expect(detail()!.querySelectorAll("time")).toHaveLength(1);
    // Araçta biçim çiziliyor, kullanıcının yazdığı olduğu gibi.
    expect(detail()!.querySelector(".md strong")?.textContent).toBe("Düzeldi");
    expect(detail()!.querySelector(".turn-bubble")?.textContent).toBe("Düzelt **şunu**");
    expect(read).toHaveBeenCalledWith({ tool: "claude", id: "Giriş hatası" });
  });

  it("bir saatten uzun aradan sonra başlık yenileniyor", async () => {
    const agent = (text: string, age: number) =>
      ({ author: "agent", text, at: NOW - age * MIN }) as const;
    read.mockResolvedValue([agent("a", 200), agent("b", 190), agent("c", 5)]);
    show();
    await pickRow("Sürüm notu");
    expect([...detail()!.querySelectorAll(".turn")].map((el) => el.querySelectorAll(".md").length)).toEqual([2, 1]);
  });

  it("okunamayan ve boş kayıt söyleniyor", async () => {
    show();
    await pickRow("Sürüm notu");
    expect(detail()!.textContent).toContain("Gösterilecek mesaj yok");
    read.mockResolvedValue(null);
    await pickRow("Giriş hatası");
    expect(detail()!.textContent).toContain("mesajları okunamıyor");
  });

  it("sürdürmek terminali gösteriyor, liste kalıyor; satıra basmak ayrıntıya dönüyor", async () => {
    show();
    await pickRow("Sürüm notu");
    fireEvent.click(within(detail()!).getByRole("button", { name: "Terminalde sürdür" }));
    expect(open).toHaveBeenCalledTimes(1);
    act(() => useStore.getState().setActiveTab("app-1"));
    expect(detail()).toBeNull();
    expect(ui().column).toBe("sessions");
    // Satırın terminal düğmesi: açılan sekmenin üstüne ayrıntı gelmiyor.
    fireEvent.click(within(row(recent()!, "Sürüm notu")).getByRole("button", { name: "Yeni sekmede sürdür" }));
    expect(detail()).toBeNull();
    await pickRow("Sürüm notu");
    expect(detail()).not.toBeNull();
  });

  it("ad ayrıntıdan da değişiyor", async () => {
    show();
    await pickRow("Sürüm notu");
    fireEvent.click(within(detail()!).getByRole("button", { name: "Adı değiştir" }));
    const input = within(detail()!).getByRole("textbox");
    fireEvent.change(input, { target: { value: "Yayın" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(within(detail()!).getByRole("heading", { name: "Yayın" })).toBeTruthy();
  });

  it("Portlar sayfasından ayrıntıya dönülüyor, sekmelere geçince kapanıyor", () => {
    show();
    act(() => useStore.getState().togglePage("ports"));
    expect(ui().page).toBe("ports");
    act(() => useStore.getState().closePage());
    expect(ui().page).toBe("session");
    act(() => useStore.getState().setUi({ column: "tabs", page: ui().page }));
    expect(ui().page).toBeNull();
  });
});

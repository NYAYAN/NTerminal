// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emptyMeta, type AgentMeta } from "../lib/agentMeta";
import { setLanguage } from "../lib/i18n";
import { useAgents } from "../store/useAgents";
import { useStore } from "../store/useStore";
import type { AgentSession, Group } from "../types";
import { GroupRail } from "./GroupRail";
import { SessionBoard } from "./SessionBoard";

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
  useAgents.setState(initial, true);
  useStore.setState({ groups: [], activeGroupId: null, settings: store.settings, ui: store.ui });
});

describe("ray düğmesi", () => {
  const rail = () => {
    const { container } = render(<GroupRail />);
    return [...container.querySelectorAll<HTMLElement>(".grail-tools button")];
  };
  const opened = () => useStore.getState().ui.sessionsOpen;

  it("komut geçmişinin hemen üstünde, açıp kapatıyor", () => {
    const [sessions, history] = rail();
    expect(sessions.getAttribute("aria-label")).toBe("Tüm sessionlar");
    expect(history.getAttribute("aria-label")).toMatch(/geçmiş/i);
    fireEvent.click(sessions);
    expect(opened()).toBe(true);
    expect(sessions.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(sessions);
    expect(opened()).toBe(false);
  });

  it("gruba basmak sekmelere döndürüyor, etkin gruba basmak da", () => {
    rail();
    for (const at of [0, 0]) {
      act(() => useStore.getState().setUi({ sessionsOpen: true }));
      fireEvent.click(document.querySelectorAll(".grail-item")[at]);
      expect(opened()).toBe(false);
    }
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

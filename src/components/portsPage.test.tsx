// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Group, Killed, LanOpened, LanStatus, OpenPort, Project, TabState } from "../types";

/**
 * "Portlar ve projeler" sayfası.
 *
 * İSTEK: "NTerminalde ve bilgisayarda açık yayın yapan portlar listelensin,
 * NTerminalde olanları da en üstte göreyim"; "projeleri start et, build et,
 * durdur, başlat"; "daracık alanda gösteriyoruz sağ taraf kullanılmayan bir
 * alan oluyor" (yan sütundaydı).
 */

const h = vi.hoisted(() => ({
  ports: [] as OpenPort[],
  projects: [] as Project[],
  opened: [] as string[],
  reads: 0,
  lan: null as LanStatus | null,
  lanOpen: null as ((...args: unknown[]) => Promise<LanOpened>) | null,
  lanClose: null as ((port: number) => Promise<void>) | null,
  lanAllow: null as (() => Promise<boolean>) | null,
}));

vi.mock("../lib/ipc", () => ({
  api: new Proxy(
    {
      openPorts: async () => {
        h.reads += 1;
        return h.ports;
      },
      projectsScan: async () => h.projects,
      openExternal: async (url: string) => void h.opened.push(url),
      lanStatus: async () => h.lan,
      lanOpen: async (...args: unknown[]) => h.lanOpen!(...args),
      lanClose: async (port: number) => h.lanClose!(port),
      lanAllow: async () => h.lanAllow!(),
    } as Record<string, unknown>,
    { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
  ),
  onPtyData: async () => () => {},
  onPtyExit: async () => () => {},
}));

const { emptyMeta } = await import("../lib/agentMeta");
const { setLanguage } = await import("../lib/i18n");
const { resolveConfirm, sessions: terminals, useStore } = await import("../store/useStore");
const { useAgents } = await import("../store/useAgents");
const { usePorts } = await import("../store/usePorts");
const { GroupRail } = await import("./GroupRail");
const { GroupSidebar } = await import("./GroupSidebar");
const { PortsPage } = await import("./PortsPage");

const real = usePorts.getState();
const WEB = "C:\\is\\Web";
const API = "C:\\is\\Api";

function tab(id: string, cwd: string, lastCommand: string | null = null): TabState {
  return {
    id,
    title: id,
    customTitle: null,
    profileId: "p1",
    cwd,
    createdAt: 0,
    lastActiveAt: 0,
    hasScrollback: false,
    lastCommand,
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
    defaultProfileId: null,
    defaultCwd: null,
    env: {},
    activeTabId: tabs[0].id,
    tabs,
  };
}

function port(number: number, patch: Partial<OpenPort> = {}): OpenPort {
  return {
    port: number,
    exposed: false,
    pid: number,
    process: "node",
    tabId: null,
    folder: null,
    own: false,
    system: false,
    ...patch,
  };
}

/** Sekmenin kabuğu: yazdığı adresler, çalışma süresi ve ekranı. */
async function terminal(id: string, patch: { urls?: string[]; since?: number; text?: string }) {
  const term = new Terminal({ cols: 60, rows: 10, allowProposedApi: true });
  await new Promise<void>((resolve) => term.write(patch.text ?? "", resolve));
  terminals.set(id, {
    term,
    runUrls: () => patch.urls ?? [],
    runPorts: () => (patch.urls ?? []).map((url) => Number(new URL(url).port)),
    runningSince: () => patch.since ?? null,
    outputRange: () => ({ from: 0, to: 9 }),
    focus: () => {},
  } as never);
}

/** Sayfa, ilk okuması bitmiş olarak; başlatan işler sahte. */
async function page() {
  const actions = {
    run: vi.fn(() => "web"),
    build: vi.fn(() => "web"),
    stop: vi.fn(async (_tabId: string) => true),
    restart: vi.fn(async () => true),
    kill: vi.fn(async (): Promise<Killed | null> => "closed"),
  };
  usePorts.setState(actions);
  useStore.getState().setUi({ page: "ports" });
  render(<PortsPage />);
  await act(async () => {});
  return actions;
}

/** Yeni okunan portlar. */
const read = (ports: OpenPort[]) => act(() => usePorts.setState({ ports }));

const part = (name: string) => screen.queryByRole("table", { name });
const names = (el: HTMLElement | null) =>
  el && [...el.querySelectorAll(".ports-name")].map((node) => node.textContent);
const nameOf = (name: string) => screen.getByText(name, { selector: ".ports-name" });
const row = (name: string) => nameOf(name).closest("tr")!;
const button = (el: HTMLElement, name: string | RegExp) =>
  within(el).getByRole("button", { name });
const detail = () => screen.queryByRole("complementary", { name: "Ayrıntı" });
const shown = () => detail()?.querySelector("h2")?.textContent;
const menu = () => [...document.querySelectorAll(".ctx-label")].map((node) => node.textContent);
const choose = (name: string) =>
  fireEvent.click(
    [...document.querySelectorAll(".ctx-label")]
      .find((node) => node.textContent === name)!
      .closest(".ctx-item")!,
  );
/** Odaktaki öğede tuş; varsayılanı engellendiyse `false`. */
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
const focused = () => document.activeElement?.textContent;

beforeEach(() => {
  setLanguage("tr");
  h.opened = [];
  h.lan = null;
  h.ports = [
    port(1453, { tabId: "web", folder: WEB, exposed: true }),
    port(5432, { process: "postgres" }),
    port(445, { process: "System", system: true }),
  ];
  h.projects = [
    {
      path: WEB,
      commands: ["npm run start", "npm run build", "npm run lint"],
      scripts: { "npm run start": "ng serve", "npm run lint": "eslint ." },
      sources: [0],
    },
    {
      path: API,
      commands: ["dotnet run", "dotnet build", "dotnet publish"],
      scripts: {},
      sources: [1],
    },
  ];
  usePorts.setState({
    ...real,
    ports: null,
    lan: null,
    projects: null,
    waiting: {},
    built: {},
    launched: {},
  });
  useAgents.setState({ meta: emptyMeta() });
  useStore.setState({
    ready: true,
    running: { web: true },
    suggestHistory: [],
    groups: [
      group("is", [tab("web", WEB, "npm run start"), tab("api", API)]),
      group("ev", [tab("ev", "C:\\ev")]),
    ],
    activeGroupId: "is",
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  terminals.clear();
  useStore.setState({ groups: [], activeGroupId: null, running: {} });
  useStore.getState().setUi({ column: "tabs", page: null });
});

describe("simgesi", () => {
  it("rayda 'Tüm sessionlar'ın üstünde, klasikte sütunun başlığında", () => {
    const { settings } = useStore.getState();
    const look = (patch: object) =>
      useStore.setState({
        settings: { ...settings, appearance: { ...settings.appearance, ...patch } },
      });
    const openPage = () => useStore.getState().ui.page;
    look({ design: "kokpit", railExpanded: false, sidebarCollapsed: true });
    const rail = render(<GroupRail />);
    const labels = [...rail.container.querySelectorAll(".grail-tools button")].map((el) =>
      el.getAttribute("aria-label"),
    );
    expect(labels.slice(0, 3)).toEqual(["Portlar ve projeler", "İşler", "Tüm sessionlar"]);
    const tool = screen.getByRole("button", { name: "Portlar ve projeler" });
    fireEvent.click(tool);
    expect(openPage()).toBe("ports");
    expect(tool.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(tool);
    expect(openPage()).toBe(null);
    rail.unmount();

    look({ design: "classic", sidebarCollapsed: false });
    render(<GroupSidebar />);
    const head = screen.getByTitle("Portlar ve projeler");
    fireEvent.click(head);
    expect([openPage(), head.getAttribute("aria-pressed")]).toEqual(["ports", "true"]);
  });

  it("ağa açık uygulama varken noktası var ve söylüyor", () => {
    const { settings } = useStore.getState();
    for (const design of ["kokpit", "classic"] as const) {
      const appearance = { ...settings.appearance, design, sidebarCollapsed: false };
      useStore.setState({ settings: { ...settings, appearance } });
      const { container, unmount } = render(design === "kokpit" ? <GroupRail /> : <GroupSidebar />);
      const dot = () => container.querySelector(".lan-dot");
      act(() => usePorts.setState({ lan: { address: "192.168.1.20", open: [] } }));
      expect(dot(), design).toBe(null);
      const open = [{ port: 1453, at: 1453, with: [] }];
      act(() => usePorts.setState({ lan: { address: "192.168.1.20", open } }));
      const name = "Portlar ve projeler · Ağa açık uygulama var";
      expect(screen.getByRole("button", { name }).contains(dot()), design).toBe(true);
      unmount();
    }
  });
});

describe("bölümler", () => {
  it("N-Terminal'dekiler en üstte, sonra projeler, sonra bilgisayar; sistem kapalı", async () => {
    await page();
    const tables = screen.getAllByRole("table").map((el) => el.getAttribute("aria-label"));
    expect(tables).toEqual(["N-Terminal", "Projeler", "Bilgisayar", "Sistem"]);
    expect(names(part("N-Terminal"))).toEqual(["Web"]);
    expect(names(part("Projeler"))).toEqual(["Api"]);
    expect(names(part("Bilgisayar"))).toEqual(["PostgreSQL"]);
    expect(names(part("Sistem"))).toEqual([]);
    fireEvent.click(button(part("Sistem")!, "Sistem"));
    expect(names(part("Sistem"))).toEqual(["System"]);
    // Kapalı bölümler hatırlanıyor.
    fireEvent.click(button(part("Projeler")!, "Projeler"));
    expect(useAgents.getState().meta.portsClosed).toEqual(["projects"]);
  });

  it("sekmelerde port yokken bölüm duruyor ve söylüyor; okuma bitmeden söylemiyor", async () => {
    h.ports = [];
    render(<PortsPage />);
    expect(screen.queryAllByRole("table")).toEqual([]);
    cleanup();
    await page();
    expect(part("N-Terminal")!.textContent).toContain("Sekmelerde açık port yok.");
    expect(part("Bilgisayar")).toBe(null);
  });

  it("aramada kapalı bölüm de açılıyor, boş bölüm yok", async () => {
    await page();
    const search = screen.getByRole("textbox");
    fireEvent.change(search, { target: { value: "445" } });
    expect(names(part("Sistem"))).toEqual(["System"]);
    expect(part("N-Terminal")).toBe(null);
    fireEvent.change(search, { target: { value: "olmayan" } });
    expect(screen.queryByText("Eşleşen port ya da proje yok.")).not.toBe(null);
  });

  it("süzgeç tek bölümü gösteriyor, kapalıysa da açık; sayılar aramaya uyuyor", async () => {
    await page();
    const filter = screen.getByRole("group", { name: "Bölüm" });
    const counts = () => within(filter).getAllByRole("button").map((el) => el.textContent);
    expect(counts()).toEqual(["Hepsi4", "N-Terminal1", "Projeler1", "Bilgisayar1", "Sistem1"]);
    fireEvent.click(button(filter, /^Sistem/));
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(names(part("Sistem"))).toEqual(["System"]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "api" } });
    expect(counts()).toEqual(["Hepsi1", "N-Terminal0", "Projeler1", "Bilgisayar0", "Sistem0"]);
  });
});

describe("satırlar", () => {
  it("port tarayıcıda açılıyor: sekmesine yazdığı adresle, yoksa http", async () => {
    await terminal("web", { urls: ["https://localhost:1453"] });
    await page();
    fireEvent.click(button(row("Web"), "Tarayıcıda aç"));
    fireEvent.click(button(row("PostgreSQL"), "Tarayıcıda aç"));
    expect(h.opened).toEqual(["https://localhost:1453", "http://localhost:5432"]);
    expect(within(row("Web")).queryByTitle("Ağdaki başka cihazlar da erişebilir")).not.toBe(null);
    const local = within(row("PostgreSQL")).queryByTitle("Yalnızca bu bilgisayardan erişilir");
    expect(local?.textContent).toBe("Yerel");
  });

  it("çift tık ve 'Sekmesine git' sayfayı kapatıp sekmeyi gösteriyor", async () => {
    await terminal("web", {});
    await page();
    const place = () => [useStore.getState().activeTab()?.tab.id, useStore.getState().ui.page];
    useStore.getState().setActiveTab("ev");
    useStore.getState().setUi({ page: "ports" });
    // Düğmeye iki kez basmak satıra çift tık değil.
    fireEvent.doubleClick(button(row("Web"), "Durdur"));
    expect(place()).toEqual(["ev", "ports"]);
    fireEvent.doubleClick(row("Web"));
    expect(place()).toEqual(["web", null]);
    // Sekme zaten etkinken de.
    useStore.getState().setUi({ page: "ports" });
    fireEvent.click(button(detail()!, "Sekmesine git"));
    expect(place()).toEqual(["web", null]);
  });

  it("ne kadardır çalıştığı", async () => {
    await terminal("web", { since: Date.now() - 134 * 60_000 });
    await page();
    expect(row("Web").textContent).toContain("2 sa 14 dk");
  });

  it("çok portlu programda ilki, ötekiler sayıyla; ayrıntıda ve menüde hepsi", async () => {
    h.ports = [1, 2, 3].map((n) => port(n, { process: "Veeam", pid: 7 }));
    await page();
    expect(within(row("Veeam")).getByText(":1")).not.toBe(null);
    expect(within(row("Veeam")).getByText("+2").title).toBe(":2 :3");
    fireEvent.click(row("Veeam"));
    fireEvent.click(button(detail()!, ":3"));
    expect(h.opened).toEqual(["http://localhost:3"]);
    fireEvent.contextMenu(row("Veeam"));
    expect(menu()).toEqual(["1", "2", "3", "Durdur"]);
  });

  /** Yollar aynı ön ekle başlıyor; sütuna baştan sığanı hepsinde aynı yazıydı. */
  it("programın klasörü sonundan okunuyor", async () => {
    const folder = "C:\\Users\\ali\\Desktop\\Is\\Eski\\Panel";
    h.ports = [port(4200, { folder })];
    await page();
    const place = within(row("Panel")).getByTitle(folder);
    expect(place.textContent).toBe("…\\Eski\\Panel");
  });

  it("açıkken tazeleniyor, pencere gizliyken ve kapanınca okunmuyor", async () => {
    vi.useFakeTimers();
    try {
      await page();
      const passed = async () => {
        const before = h.reads;
        await act(async () => void (await vi.advanceTimersByTimeAsync(4100)));
        return h.reads - before;
      };
      expect(await passed()).toBe(2);
      const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      expect(await passed()).toBe(0);
      hidden.mockRestore();
      cleanup();
      expect(await passed()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("projeler", () => {
  it("başlat düğmesi ilk komutu çalıştırıyor; ayrıntıda o proje", async () => {
    const { run } = await page();
    fireEvent.click(button(row("Api"), "Başlat: dotnet run"));
    expect(run).toHaveBeenCalledExactlyOnceWith({ path: API, groupId: "is" }, "dotnet run");
    expect(shown()).toBe("Api");
  });

  it("tek derleme komutu doğrudan, birden çoğu menüden", async () => {
    h.ports = [];
    useStore.setState({ running: {} });
    const { build } = await page();
    fireEvent.click(button(row("Web"), "Derle: npm run build"));
    const at = { groupId: "is", serving: null };
    expect(build).toHaveBeenLastCalledWith({ ...at, path: WEB }, "npm run build");
    fireEvent.click(button(row("Api"), "Derle"));
    expect(menu()).toEqual(["dotnet build", "dotnet publish"]);
    choose("dotnet publish");
    expect(build).toHaveBeenLastCalledWith({ ...at, path: API }, "dotnet publish");
  });

  it("çalışan komut durduruluyor ve yeniden başlatılıyor; geçişte ikisi de kapalı", async () => {
    const { stop, restart } = await page();
    fireEvent.click(button(row("Web"), "Durdur"));
    fireEvent.click(button(row("Web"), "Yeniden başlat"));
    expect([stop.mock.lastCall, restart.mock.lastCall]).toEqual([["web"], ["web"]]);
    act(() =>
      usePorts.setState({ waiting: { web: { kind: "stopping", path: null, ports: [] } } }),
    );
    expect(row("Web").textContent).toContain("Durduruluyor");
    for (const place of [row("Web"), detail()!]) {
      for (const name of ["Durdur", "Yeniden başlat"]) {
        expect(button(place, name).hasAttribute("disabled"), name).toBe(true);
      }
    }
  });

  /** Art arda durdururken üstteki satır gidiyor, alttaki farenin altına kayıyor. */
  it("farenin altına yeni kayan satıra basılmıyor; yerine oturunca ve klavyeyle basılıyor", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      const api = port(8080, { tabId: "api", folder: API });
      h.ports = [h.ports[0], api];
      useStore.setState({ running: { web: true, api: true } });
      const { stop } = await page();
      const mouse = (name: string) => fireEvent.click(button(row(name), "Durdur"), { detail: 1 });
      clock.mockReturnValue(2000);
      mouse("Web");
      expect(stop.mock.calls).toEqual([["web"]]);
      // Yeri değişmeyen satır tazelenmeyle beklemeye girmiyor.
      await read([h.ports[0], { ...api }]);
      mouse("Api");
      expect(stop.mock.calls).toEqual([["web"], ["api"]]);

      await read([api]);
      expect([names(part("N-Terminal")), names(part("Projeler"))]).toEqual([["Api"], ["Web"]]);
      mouse("Api");
      expect(stop).toHaveBeenCalledTimes(2);
      fireEvent.click(button(row("Api"), "Durdur"));
      expect(stop).toHaveBeenCalledTimes(3);
      clock.mockReturnValue(2300);
      mouse("Api");
      expect(stop).toHaveBeenCalledTimes(4);
    } finally {
      clock.mockRestore();
    }
  });

  it("portu açılmamış çalışan proje yerinde duruyor, durdurulabiliyor", async () => {
    h.ports = [];
    await page();
    expect(names(part("Projeler"))).toEqual(["Web", "Api"]);
    expect(row("Web").textContent).toContain("Çalışıyor");
    expect(within(row("Web")).queryByRole("button", { name: "Durdur" })).not.toBe(null);
    expect(within(row("Web")).queryByRole("button", { name: /^Başlat/ })).toBe(null);
  });

  /** İSTEK: "bir donet projesini çalıştırdığımda onu derleme yapamıyorum". */
  it("çalışan .NET projesi derleniyor ve Hot Reload'a geçiyor", async () => {
    h.ports = [port(5000, { tabId: "api", folder: API })];
    h.projects[1].commands = ["dotnet run", "dotnet watch", "dotnet build"];
    useStore.setState({ running: { api: true } });
    useStore.getState().updateTab("api", { lastCommand: "dotnet run --urls http://x" });
    const { build, restart } = await page();
    const serving = { tabId: "api", command: "dotnet run --urls http://x" };
    for (const place of [() => row("Api"), () => detail()!]) {
      build.mockClear();
      fireEvent.click(button(place(), /^Derle/));
      expect(build).toHaveBeenCalledExactlyOnceWith({ path: API, groupId: "is", serving }, "dotnet build");
    }
    fireEvent.click(button(detail()!, "Hot Reload"));
    expect(restart).toHaveBeenCalledExactlyOnceWith("api", "dotnet watch run --urls http://x");

    act(() => useStore.getState().updateTab("api", { lastCommand: "dotnet watch" }));
    expect(within(detail()!).queryByRole("button", { name: "Hot Reload" })).toBe(null);
    expect(within(detail()!).getByTitle(/kendiliğinden işleniyor/)).not.toBe(null);
  });

  /** İSTEK: "başlat derle gibi komutlar var, bunlar çok büyük compact olmalı". */
  it("⋯ menüsü: her iş tek satır, komutu yanında; kalanı alt menüde", async () => {
    h.ports = [];
    h.projects[1].commands = ["dotnet run", "dotnet watch", "dotnet build", "dotnet publish"];
    useStore.setState({ running: {} });
    const { run } = await page();
    fireEvent.click(button(row("Api"), "Diğer işlemler"));
    expect(menu()).toEqual([
      ...["Başlat", "Hot Reload", "Derle", "Diğer komutlar"],
      ...["Klasöründe sekme aç", "Klasörü aç"],
    ]);
    const hints = [...document.querySelectorAll(".ctx-hint")].map((el) => el.textContent);
    expect(hints).toEqual(["dotnet run", "dotnet watch", "dotnet build"]);
    choose("Hot Reload");
    expect(run).toHaveBeenCalledExactlyOnceWith({ path: API, groupId: "is" }, "dotnet watch");
  });

  /** İSTEK: "çalışan portları durdurma da yapabiliyor olmamız gerekir". */
  it("başka programın portu sorularak kapanıyor; sistemin ve bizimki kapanmıyor", async () => {
    h.ports = [
      ...[5432, 5433].map((n) => port(n, { process: "postgres", pid: 7 })),
      port(445, { process: "System", system: true }),
      port(8765, { own: true }),
    ];
    const { kill } = await page();
    for (const ok of [false, true]) {
      fireEvent.click(button(row("PostgreSQL"), "Durdur"));
      const asked = useStore.getState().ui.confirm!;
      expect(asked.message).toContain("postgres");
      expect(asked.message).toContain(":5432 :5433");
      expect(kill).not.toHaveBeenCalled();
      await act(async () => resolveConfirm(asked.id, ok));
    }
    // Aynı süreç bir kez, portlarından biriyle.
    expect(kill).toHaveBeenCalledExactlyOnceWith(h.ports[1]);
    fireEvent.click(button(part("Sistem")!, "Sistem"));
    for (const name of ["System", "MCP sunucusu"]) {
      expect(within(row(name)).queryByRole("button", { name: "Durdur" }), name).toBe(null);
    }
  });

  it("Windows hizmeti: ne olacağı söylenip yönetici izniyle durduruluyor", async () => {
    const service = { name: "pg-18", display: "PostgreSQL 18" };
    h.ports = [port(5432, { process: "postgres", pid: 7, service })];
    const { kill } = await page();
    for (const ok of [false, true]) {
      fireEvent.click(button(row("PostgreSQL"), "Durdur"));
      const asked = useStore.getState().ui.confirm!;
      expect(asked.message).toContain("“PostgreSQL 18” hizmetiyle");
      expect(asked.detail).toContain("yönetici izni");
      await act(async () => resolveConfirm(asked.id, ok));
    }
    expect(kill).toHaveBeenCalledExactlyOnceWith(h.ports[0], true);
  });

  it("yetki yetmeyen programda yönetici izni ayrıca soruluyor", async () => {
    h.ports = [port(5432, { process: "postgres", pid: 7 })];
    const { kill } = await page();
    kill.mockResolvedValueOnce("needsAdmin");
    fireEvent.click(button(row("PostgreSQL"), "Durdur"));
    await act(async () => resolveConfirm(useStore.getState().ui.confirm!.id, true));
    const asked = useStore.getState().ui.confirm!;
    expect(asked.title).toBe("Yönetici izniyle kapatılsın mı?");
    expect(kill).toHaveBeenCalledExactlyOnceWith(h.ports[0]);
    await act(async () => resolveConfirm(asked.id, true));
    expect(kill).toHaveBeenLastCalledWith(h.ports[0], true);
  });

  it("Ctrl+C'ye uymayan komutun ve arkada kalan sürecin portu da kapatılabiliyor", async () => {
    const { stop, kill } = await page();
    stop.mockResolvedValue(false);
    await act(async () => void fireEvent.click(button(row("Web"), "Durdur")));
    await act(async () => resolveConfirm(useStore.getState().ui.confirm!.id, true));
    expect(kill).toHaveBeenCalledExactlyOnceWith(h.ports[0]);
    // Komut bitmiş, portu açan süreç arkada yaşıyor.
    act(() => useStore.setState({ running: {} }));
    await act(async () => void fireEvent.click(button(row("Web"), "Durdur")));
    await act(async () => resolveConfirm(useStore.getState().ui.confirm!.id, true));
    expect([stop.mock.calls.length, kill.mock.calls.length]).toEqual([1, 2]);
  });

  it("son derlemenin sonucu ve zamanı", async () => {
    h.ports = [];
    await page();
    const at = Date.now() - 12 * 60_000;
    act(() => usePorts.setState({ built: { [WEB]: { ok: true, at }, [API]: { ok: false, at } } }));
    expect(row("Web").textContent).toContain("Başarılı");
    expect(row("Api").textContent).toContain("Başarısız");
    expect(row("Api").textContent).toContain("12 dk önce");
  });

  it("dışarıda çalışan proje portuyla: açılıyor ve kopyalanıyor, bizim başlattığımız değil", async () => {
    h.ports = [port(1452, { process: "Api", folder: API })];
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await page();
    const api = row("Api");
    expect(api.closest("table")).toBe(part("Projeler"));
    expect(api.textContent).toContain(":1452");
    expect(api.textContent).toContain("N-Terminal dışında çalışıyor");
    expect(within(api).queryByRole("button", { name: /Başlat/ })).toBe(null);
    await act(async () => void fireEvent.click(button(api, "Adresi kopyala")));
    expect(writeText).toHaveBeenCalledExactlyOnceWith("http://localhost:1452");
    expect(within(api).queryByRole("button", { name: "Kopyalandı" })).not.toBe(null);
  });
});

describe("ayrıntı", () => {
  it("ilk satır kendiliğinden seçili; üstüne yeni port gelince seçim yerinde", async () => {
    await page();
    expect(shown()).toBe("Web");
    useStore.setState({ running: { web: true, api: true } });
    read([port(80, { tabId: "api", folder: API }), ...h.ports]);
    expect(names(part("N-Terminal"))).toEqual(["Api", "Web"]);
    expect(shown()).toBe("Web");
  });

  /** Proje bölüm değiştirince satırı da anahtarı da değişiyor; ayrıntı başka satıra atlıyordu. */
  it("seçili proje çalışınca üst bölümde de o görünüyor", async () => {
    await page();
    fireEvent.click(row("Api"));
    read([...h.ports, port(8080, { tabId: "api", folder: API })]);
    expect(names(part("N-Terminal"))).toEqual(["Web", "Api"]);
    expect(shown()).toBe("Api");
    expect(row("Api").className).toContain("sel");
  });

  it("sekmenin son çıktısı", async () => {
    await terminal("web", { text: "\u001b[32mhazır\u001b[0m 1453\r\nderlendi" });
    await page();
    const lines = [...detail()!.querySelectorAll(".ports-output > div")];
    expect(lines.map((line) => line.textContent)).toEqual(["hazır 1453", "derlendi"]);
  });

  /** Bozulan derlemenin nedeni sayfadan ayrılmadan okunsun: sekmesi satırda yok. */
  it("duran projede sayfadan son başlatılanın çıktısı", async () => {
    await terminal("api", { text: "error CS0103" });
    await page();
    fireEvent.click(row("Api"));
    expect(detail()!.querySelector(".ports-output")).toBe(null);
    act(() => usePorts.setState({ launched: { [API]: "api" } }));
    expect(detail()!.querySelector(".ports-output")!.textContent).toBe("error CS0103");
  });

  it("projenin komutları: betiğin satırıyla, çalışanın düğmesi yok", async () => {
    const { run } = await page();
    const items = within(detail()!).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "startng serveÇalışıyor",
      "buildnpm run build",
      "linteslint .",
    ]);
    fireEvent.click(button(items[2], "npm run lint komutunu çalıştır"));
    expect(run).toHaveBeenCalledExactlyOnceWith({ path: WEB, groupId: "is" }, "npm run lint");
  });

  it("kendi sunucumuz MCP ayarlarına götürüyor, durdurulamıyor", async () => {
    h.ports = [port(47821, { own: true })];
    await page();
    expect(within(detail()!).queryByRole("button", { name: "Durdur" })).toBe(null);
    fireEvent.click(button(detail()!, "MCP ayarları"));
    expect(useStore.getState().ui).toMatchObject({ settingsOpen: true, settingsSection: "mcp" });
    useStore.getState().setUi({ settingsOpen: false });
  });
});

/**
 * İSTEK: "Bunları aynı ağdaki başka kişilerin de açabilmesini istiyorum:
 * uygulama başına açılıp kapanan bir ayar."
 */
describe("ağdan erişim", () => {
  const address = "192.168.1.20";
  /** Rust'ın bildirdiği: portlar, ağdaki portları ve birlikte açılanlar. */
  const opened = (...open: LanStatus["open"]) =>
    act(() => usePorts.setState({ lan: { address, open } }));
  const card = () =>
    [...detail()!.querySelectorAll(".ports-address > div")].map((line) => line.textContent);
  const toggle = () => within(detail()!).queryByRole("switch", { name: "Ağdan erişim" });
  const press = () => act(async () => void fireEvent.click(toggle()!));
  const fact = (name: string) =>
    [...detail()!.querySelectorAll("dt")].find((el) => el.textContent === name)?.nextElementSibling
      ?.textContent;
  const asked = () => useStore.getState().ui.confirm;
  const answer = (ok: boolean) => act(async () => resolveConfirm(asked()!.id, ok));
  const toast = () => useStore.getState().ui.toast?.text;
  let open: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<LanOpened>>>;

  beforeEach(() => {
    open = vi.fn(async () => ({ kind: "open" }));
    h.lanOpen = open;
    h.lan = { address, open: [] };
    h.ports = [port(1453, { tabId: "web", folder: WEB, pid: 7 }), port(1452, { folder: API })];
    useStore.getState().setUi({ toast: null, confirm: null });
  });

  it("kapalı başlıyor; açılınca adresi, satırı ve birlikte açılan söyleniyor", async () => {
    const close = vi.fn(async () => {});
    h.lanClose = close;
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await page();
    expect(card()).toEqual(["http://localhost:1453", "Ağdan erişim kapalı"]);
    expect(toggle()!.getAttribute("aria-checked")).toBe("false");
    // Anahtarın yanında ayrıca "yalnızca bu bilgisayardan" yazmıyor.
    expect(fact("Erişim")).toBe(undefined);
    expect(within(row("Web")).queryByText("Yerel")).not.toBe(null);

    await press();
    expect(open).toHaveBeenCalledExactlyOnceWith(7, 1453, "web", false);
    opened({ port: 1452, at: 1452, with: [] }, { port: 1453, at: 1453, with: [1452, 1453] });
    expect(card()[1]).toBe("http://192.168.1.20:1453");
    expect(toggle()!.getAttribute("aria-checked")).toBe("true");
    expect(within(row("Web")).queryByText("Ağa açık")).not.toBe(null);
    // Uygulamanın kendi öteki portunda ad yok.
    expect(fact("Birlikte açılan")).toBe("Api :1452 :1453");
    await act(async () => void fireEvent.click(button(detail()!, "Ağ adresini kopyala")));
    expect(writeText).toHaveBeenCalledExactlyOnceWith("http://192.168.1.20:1453");

    await press();
    expect(close).toHaveBeenCalledExactlyOnceWith(1453);
  });

  it("ağdaki portu doluysa verilen adres başka portta", async () => {
    await page();
    opened({ port: 1453, at: 50123, with: [] });
    expect(card()).toEqual(["http://localhost:1453", "http://192.168.1.20:50123"]);
  });

  it("dışarıda çalışan projede de var; veritabanında, bizde ve öteki programlarda yok", async () => {
    h.ports = [
      port(1452, { folder: API }),
      port(1453, { tabId: "web", process: "postgres", sealed: true }),
      port(47821, { own: true, sealed: true }),
      port(5000, { process: "Veeam" }),
    ];
    await page();
    const has = ["Api", "Web", "MCP sunucusu", "Veeam"].map((name) => {
      fireEvent.click(row(name));
      return [!!toggle(), card().length, fact("Erişim")];
    });
    const local = "Yalnızca bu bilgisayardan erişilir";
    expect(has).toEqual([
      [true, 2, undefined],
      [false, 1, local],
      [false, 1, local],
      [false, 1, local],
    ]);
  });

  it("kendisi ağa açık başlamış sunucu: adresi kendi yazdığı, anahtarı yok", async () => {
    await terminal("web", { urls: ["https://localhost:1453"] });
    h.ports = [port(1453, { tabId: "web", folder: WEB, exposed: true })];
    await page();
    expect(card()[1]).toBe("https://192.168.1.20:1453Zaten açık");
    expect(toggle()).toBe(null);
    expect(fact("Erişim")).toBe("Sunucu kendisi ağa açık başlamış, buradan kapanmaz");
    // API olarak köprüden de açılmış olabilir; verilecek adres yine kendisininki.
    opened({ port: 1453, at: 50123, with: [] });
    expect(card()[1]).toBe("https://192.168.1.20:1453Zaten açık");
    act(() => usePorts.setState({ lan: { address: null, open: [] } }));
    expect(card()).toHaveLength(1);
  });

  it("herkese açık ağda ve türü bilinmeyende soruluyor; odak vazgeçmekte", async () => {
    await page();
    for (const [isPublic, title] of [
      [true, "Herkese açık ağda açılsın mı?"],
      [false, "Ağa açılsın mı?"],
    ] as const) {
      open.mockReset();
      open.mockResolvedValue({ kind: "open" });
      open.mockResolvedValueOnce({ kind: "ask", network: "Kafe", public: isPublic });
      await press();
      expect(asked()).toMatchObject({ title, guarded: true });
      expect(asked()!.message).toContain(isPublic ? "“Kafe” herkese açık bir ağ. Web" : "Web");
      await answer(false);
      expect(open).toHaveBeenCalledTimes(1);

      open.mockResolvedValueOnce({ kind: "ask", network: "Kafe", public: isPublic });
      await press();
      await answer(true);
      expect(open.mock.calls.map((call) => call[3])).toEqual([false, false, true]);
      expect(asked()).toBe(null);
    }
  });

  it("güvenlik duvarı: izin bir kez isteniyor, sonra yeniden deneniyor", async () => {
    await page();
    const allow = vi.fn(async () => true);
    h.lanAllow = allow;
    open.mockResolvedValueOnce({ kind: "blocked" });
    await press();
    expect(asked()!.title).toBe("Güvenlik duvarına izin eklensin mi?");
    expect(allow).not.toHaveBeenCalled();
    await answer(true);
    expect([allow.mock.calls.length, open.mock.calls.length, toast()]).toEqual([1, 2, undefined]);

    // Kullanıcı Windows'un penceresinde vazgeçti.
    allow.mockResolvedValueOnce(false);
    open.mockResolvedValueOnce({ kind: "blocked" });
    await press();
    await answer(true);
    expect(open).toHaveBeenCalledTimes(3);
    expect(toast()).toBe("Yönetici izni verilmedi, Web ağa açılmadı.");

    // İzin eklendi ama bir engelleme kuralı ondan güçlü: yeniden sorulmuyor.
    open.mockResolvedValue({ kind: "blocked" });
    await press();
    await answer(true);
    expect([allow.mock.calls.length, open.mock.calls.length, asked()]).toEqual([3, 5, null]);
    expect(toast()).toContain("Güvenlik duvarı hâlâ engelliyor");
  });

  it("açılamazsa nedeni söyleniyor", async () => {
    await page();
    const why = async (result: Promise<LanOpened>) => {
      open.mockReturnValueOnce(result);
      await press();
      return toast();
    };
    expect(await why(Promise.resolve({ kind: "notHttp" }))).toContain("web sunucusu yanıt vermedi");
    expect(await why(Promise.resolve({ kind: "offline" }))).toContain("bir ağa bağlı değil");
    expect(await why(Promise.resolve({ kind: "locked" }))).toContain("kuruluşunuz yönetiyor");
    expect(await why(Promise.reject(new Error("portu aga acilamiyor")))).toBe("Web ağa açılamadı.");
  });

  it("açılırken ikinci istek gitmiyor; uygulama geçişteyken anahtar kapalı", async () => {
    await page();
    let done = (_: LanOpened) => {};
    open.mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
    await press();
    expect(toggle()!.getAttribute("aria-disabled")).toBe("true");
    await press();
    expect(open).toHaveBeenCalledTimes(1);
    await act(async () => done({ kind: "open" }));
    expect(toggle()!.getAttribute("aria-disabled")).toBe("false");

    const waiting = { web: { kind: "restarting", path: null, ports: [h.ports[0]] } } as const;
    opened({ port: 1453, at: 1453, with: [] });
    act(() => usePorts.setState({ ports: [], waiting: { web: { ...waiting.web, ports: [h.ports[0]] } } }));
    // Yeniden başlarken adres yerinde duruyor.
    expect(card()[1]).toBe("http://192.168.1.20:1453");
    expect((toggle() as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("klavye", () => {
  it("oklar satırlarda geziyor ve ayrıntıyı değiştiriyor", async () => {
    await page();
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Portlar ve projeler" }));
    press("ArrowDown");
    expect([focused(), shown()]).toEqual(["Api", "Api"]);
    press("End");
    expect([focused(), shown()]).toEqual(["PostgreSQL", "PostgreSQL"]);
    press("ArrowDown");
    expect(focused()).toBe("PostgreSQL");
    press("Home");
    press("ArrowUp");
    expect(focused()).toBe("Web");
  });

  it("harf arama kutusuna gidiyor, oradan aşağı ok ilk sonuca", async () => {
    await page();
    const search = screen.getByRole("textbox");
    // Engellenmemeli: odak geçince harf kutuya yazılıyor.
    expect(press("a")).toBe(true);
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "postgres" } });
    press("ArrowDown");
    expect([focused(), shown()]).toEqual(["PostgreSQL", "PostgreSQL"]);
  });

  /** Durdurulan projenin düğmesi satırıyla birlikte siliniyor; odak belgeye düşerse oklar ölü. */
  it("odaktaki satır silinince odak sayfada kalıyor", async () => {
    await page();
    nameOf("PostgreSQL").focus();
    read(h.ports.filter((item) => item.port !== 5432));
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Portlar ve projeler" }));
  });
});

/** 760×460 en küçük pencere: ayrıntı listenin yanına sığmıyor, üstüne açılıyor. */
describe("dar sayfa", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
  });
  afterEach(() => void vi.restoreAllMocks());

  it("ayrıntı satıra basınca; düğmeye basınca açılmıyor", async () => {
    const { stop, run } = await page();
    expect(detail()).toBe(null);
    fireEvent.click(button(row("Web"), "Durdur"));
    fireEvent.click(button(row("Api"), "Başlat: dotnet run"));
    expect([stop, run].map((fn) => fn.mock.calls.length)).toEqual([1, 1]);
    expect(detail()).toBe(null);
    fireEvent.click(row("Api"));
    expect(shown()).toBe("Api");
  });

  it("Esc ve geri düğmesi listeye, kaldığı satıra dönüyor; sayfa açık", async () => {
    await page();
    const leave = [
      () => expect(press("Escape")).toBe(true),
      () => fireEvent.click(button(detail()!, "Listeye dön")),
    ];
    for (const back of leave) {
      fireEvent.click(row("PostgreSQL"));
      expect(focused()).toBe("Listeye dön");
      back();
      expect([detail(), focused()]).toEqual([null, "PostgreSQL"]);
    }
    expect(useStore.getState().ui.page).toBe("ports");
  });

  it("süzgeç sığmıyor: bölümün sayısı başlığında", async () => {
    await page();
    expect(screen.queryByRole("group", { name: "Bölüm" })).toBe(null);
    expect(button(part("Bilgisayar")!, /Bilgisayar/).textContent).toBe("Bilgisayar1");
  });
});

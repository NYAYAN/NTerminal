// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Group, OpenPort, Project, TabState } from "../types";

/**
 * "Portlar ve projeler" paneli.
 *
 * İSTEK: "NTerminalde ve bilgisayarda açık yayın yapan portlar listelensin,
 * NTerminalde olanları da en üstte göreyim"; "projeleri start et, build et,
 * durdur, başlat".
 */

const h = vi.hoisted(() => ({
  ports: [] as OpenPort[],
  projects: [] as Project[],
  opened: [] as string[],
  reads: 0,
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
    } as Record<string, unknown>,
    { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
  ),
  onPtyData: async () => () => {},
  onPtyExit: async () => () => {},
}));

const { emptyMeta } = await import("../lib/agentMeta");
const { setLanguage } = await import("../lib/i18n");
const { sessions: terminals, useStore } = await import("../store/useStore");
const { useAgents } = await import("../store/useAgents");
const { usePorts } = await import("../store/usePorts");
const { GroupRail } = await import("./GroupRail");
const { GroupSidebar } = await import("./GroupSidebar");
const { PortsPanel } = await import("./PortsPanel");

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

/** Panel, ilk okuması bitmiş olarak; başlatan işler sahte. */
async function panel() {
  const actions = {
    run: vi.fn(() => "web"),
    stop: vi.fn(async () => true),
    restart: vi.fn(async () => true),
  };
  usePorts.setState(actions);
  render(<PortsPanel />);
  await act(async () => {});
  return actions;
}

const part = (name: string) => screen.queryByRole("region", { name });
const names = (el: HTMLElement | null) =>
  el && [...el.querySelectorAll(".port-name")].map((node) => node.textContent);
const row = (name: string, inside: HTMLElement = document.body) =>
  within(inside).getByText(name, { selector: ".port-name" }).closest<HTMLElement>(".port-row")!;
const button = (el: HTMLElement, name: string | RegExp) =>
  within(el).getByRole("button", { name });
const menu = () => [...document.querySelectorAll(".ctx-label")].map((node) => node.textContent);
const choose = (name: string) =>
  fireEvent.click(
    [...document.querySelectorAll(".ctx-label")]
      .find((node) => node.textContent === name)!
      .closest(".ctx-item")!,
  );

beforeEach(() => {
  setLanguage("tr");
  h.opened = [];
  h.ports = [
    port(1453, { tabId: "web", folder: WEB, exposed: true }),
    port(5432, { process: "postgres" }),
    port(445, { process: "System", system: true }),
  ];
  h.projects = [
    { path: WEB, commands: ["npm run start", "npm run build"], sources: [0] },
    { path: API, commands: ["dotnet run", "dotnet build", "dotnet publish"], sources: [1] },
  ];
  usePorts.setState({ ...real, ports: null, projects: null, stopping: {}, built: {} });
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
  terminals.clear();
  useStore.setState({ groups: [], activeGroupId: null, running: {} });
  useStore.getState().setUi({ column: "tabs" });
});

describe("simgesi", () => {
  it("rayda 'Tüm sessionlar'ın üstünde, klasikte sütunun başlığında", () => {
    const { settings } = useStore.getState();
    const look = (patch: object) =>
      useStore.setState({
        settings: { ...settings, appearance: { ...settings.appearance, ...patch } },
      });
    look({ design: "kokpit", railExpanded: false, sidebarCollapsed: true });
    const rail = render(<GroupRail />);
    const labels = [...rail.container.querySelectorAll(".grail-tools button")].map((el) =>
      el.getAttribute("aria-label"),
    );
    expect(labels.slice(0, 2)).toEqual(["Portlar ve projeler", "Tüm sessionlar"]);
    const tool = screen.getByRole("button", { name: "Portlar ve projeler" });
    fireEvent.click(tool);
    expect(useStore.getState().ui.column).toBe("ports");
    expect(tool.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(tool);
    expect(useStore.getState().ui.column).toBe("tabs");
    rail.unmount();

    look({ design: "classic", sidebarCollapsed: false });
    render(<GroupSidebar />);
    fireEvent.click(screen.getByTitle("Portlar ve projeler"));
    expect(useStore.getState().ui.column).toBe("ports");
  });
});

describe("bölümler", () => {
  it("N-Terminal'dekiler en üstte, sonra projeler, sonra bilgisayar; sistem kapalı", async () => {
    await panel();
    const regions = screen.getAllByRole("region").map((el) => el.getAttribute("aria-label"));
    expect(regions).toEqual(["N-Terminal", "Projeler", "Bilgisayar", "Sistem"]);
    expect(names(part("N-Terminal"))).toEqual(["Web"]);
    expect(names(part("Projeler"))).toEqual(["Api"]);
    expect(names(part("Bilgisayar"))).toEqual(["postgres"]);
    expect(names(part("Sistem"))).toEqual([]);
    fireEvent.click(button(part("Sistem")!, "Sistem"));
    expect(names(part("Sistem"))).toEqual(["System"]);
    // Kapalı bölümler hatırlanıyor.
    fireEvent.click(button(part("Projeler")!, "Projeler"));
    expect(useAgents.getState().meta.portsClosed).toEqual(["projects"]);
  });

  it("sekmelerde port yokken bölüm duruyor ve söylüyor", async () => {
    h.ports = [];
    await panel();
    expect(part("N-Terminal")!.textContent).toContain("Sekmelerde açık port yok.");
    expect(part("Bilgisayar")).toBe(null);
  });

  it("aramada kapalı bölüm de açılıyor, boş bölüm yok", async () => {
    await panel();
    const search = screen.getByRole("textbox");
    fireEvent.change(search, { target: { value: "445" } });
    expect(names(part("Sistem"))).toEqual(["System"]);
    expect(part("N-Terminal")).toBe(null);
    fireEvent.change(search, { target: { value: "olmayan" } });
    expect(screen.queryByText("Eşleşen port ya da proje yok.")).not.toBe(null);
  });
});

describe("portlar", () => {
  it("port tarayıcıda açılıyor: sekmesine yazdığı adresle, yoksa http", async () => {
    terminals.set("web", { runUrls: () => ["https://localhost:1453"] } as never);
    await panel();
    fireEvent.click(button(row("Web"), "1453"));
    fireEvent.click(button(row("postgres"), "5432"));
    expect(h.opened).toEqual(["https://localhost:1453", "http://localhost:5432"]);
    expect(row("Web").title).toContain("Ağdaki başka cihazlar da erişebilir");
    expect(row("postgres").title).toContain("Yalnızca bu bilgisayardan erişilir");
  });

  it("ada basınca sekmesine gidiliyor", async () => {
    await panel();
    useStore.getState().setActiveTab("ev");
    fireEvent.click(button(row("Web"), "Web"));
    expect(useStore.getState().activeTab()?.tab.id).toBe("web");
  });

  it("çok portlu programda ilk üçü, ötekiler sayıyla ve menüde", async () => {
    h.ports = [1, 2, 3, 4, 5].map((n) => port(n, { process: "Veeam", pid: 7 }));
    await panel();
    const labels = [...row("Veeam").querySelectorAll(".port-no")].map((el) => el.textContent);
    expect(labels).toEqual(["1", "2", "3", "+2"]);
    fireEvent.click(button(row("Veeam"), "+2"));
    expect(menu()).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("açıkken tazeleniyor, pencere gizliyken ve kapanınca okunmuyor", async () => {
    vi.useFakeTimers();
    try {
      await panel();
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
  it("başlat düğmesi ilk komutu çalıştırıyor ve ipucunda yazıyor", async () => {
    const { run } = await panel();
    fireEvent.click(button(row("Api"), "Başlat: dotnet run"));
    expect(run).toHaveBeenCalledExactlyOnceWith({ path: API, groupId: "is" }, "dotnet run");
  });

  it("tek derleme komutu doğrudan, birden çoğu menüden", async () => {
    const { run } = await panel();
    fireEvent.click(button(row("Web"), "Derle: npm run build"));
    expect(run).toHaveBeenLastCalledWith({ path: WEB, groupId: "is" }, "npm run build");
    fireEvent.click(button(row("Api"), "Derle"));
    expect(menu()).toEqual(["dotnet build", "dotnet publish"]);
    choose("dotnet publish");
    expect(run).toHaveBeenLastCalledWith({ path: API, groupId: "is" }, "dotnet publish");
  });

  it("çalışan komut durduruluyor ve yeniden başlatılıyor; beklerken ikisi de kapalı", async () => {
    const { stop, restart } = await panel();
    fireEvent.click(button(row("Web"), "Durdur"));
    fireEvent.click(button(row("Web"), "Yeniden başlat"));
    expect([stop.mock.lastCall, restart.mock.lastCall]).toEqual([["web"], ["web"]]);
    act(() => usePorts.setState({ stopping: { web: true } }));
    expect(button(row("Web"), "Yeniden başlat").hasAttribute("disabled")).toBe(true);
    expect(within(row("Web")).queryByRole("button", { name: "Durdur" })).toBe(null);
    expect(button(row("Web"), "Durduruluyor…")).not.toBe(null);
  });

  it("portu açılmamış çalışan proje yerinde duruyor: yanan nokta sekmesine götürüyor", async () => {
    h.ports = [];
    await panel();
    useStore.getState().setActiveTab("ev");
    expect(names(part("Projeler"))).toEqual(["Web", "Api"]);
    fireEvent.click(button(row("Web"), "Çalışıyor: npm run start"));
    expect(useStore.getState().activeTab()?.tab.id).toBe("web");
    expect(within(row("Web")).queryByRole("button", { name: "Durdur" })).not.toBe(null);
  });

  it("son derlemenin sonucu çekiçte", async () => {
    await panel();
    act(() => usePorts.setState({ built: { [WEB]: true, [API]: false } }));
    expect(button(row("Web"), /başarılı/).className).toContain("ok");
    expect(button(row("Api"), /başarısız/).className).toContain("bad");
  });

  it("dışarıda çalışanın portu satırında; başlatılabiliyor", async () => {
    h.ports = [port(1452, { process: "Api", folder: API })];
    await panel();
    const api = row("Api", part("Projeler")!);
    expect(within(api).getByText(":1452").title).toBe("N-Terminal dışında çalışıyor");
    expect(button(api, "Başlat: dotnet run")).not.toBe(null);
  });
});

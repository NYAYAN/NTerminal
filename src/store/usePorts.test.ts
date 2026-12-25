// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Group, OpenPort, Project, TabState } from "../types";

/** "Portlar ve projeler" panelinin deposu: komut hangi sekmede koşuyor, nasıl duruyor. */

const h = vi.hoisted(() => ({
  ports: [] as OpenPort[],
  projects: [] as Project[],
  asked: [] as { path: string; deep: boolean }[],
}));

vi.mock("../lib/ipc", () => ({
  api: new Proxy(
    {
      openPorts: async () => h.ports,
      projectsScan: async (folders: { path: string; deep: boolean }[]) => {
        h.asked = folders;
        return h.projects;
      },
    } as Record<string, unknown>,
    { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
  ),
  onPtyData: async () => () => {},
  onPtyExit: async () => () => {},
}));

const { sessions: terminals, useStore } = await import("./useStore");
const { startAgents } = await import("./useAgents");
const { usePorts } = await import("./usePorts");

const WEB = "C:\\is\\Web";
const SIGINT = "\u0003";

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
    defaultProfileId: "p1",
    defaultCwd: null,
    env: {},
    activeTabId: tabs[0]?.id ?? null,
    tabs,
  };
}

/** Komutu gerçek kabuk gibi başlatıp bitiren sekme. */
function terminal(id: string, patch: { typed?: string; integration?: boolean } = {}) {
  const fake = {
    pid: 1,
    exited: false,
    integration: patch.integration ?? true,
    line: "",
    exitCode: 0,
    /** Ctrl+C'ye verilen cevap. */
    onInterrupt: () => end(id),
    term: { buffer: { active: { baseY: 0, cursorY: 0 } } },
    inputSignals: () => ({ atPrompt: !useStore.getState().running[id], integration: true, altScreen: false }),
    readInputState: () => ({ prefix: patch.typed ?? "", full: "", hintTail: false }),
    readBlockText: () => fake.line,
    snapshotBlocks: () => [{ exitCode: fake.exitCode }],
    insertCommand: vi.fn((command: string) => begin(id, command)),
    sendKeys: vi.fn((_keys: string) => fake.onInterrupt()),
  };
  terminals.set(id, fake as never);
  return fake;
}

function begin(id: string, command: string) {
  useStore.setState({ running: { ...useStore.getState().running, [id]: true } });
  useStore.getState().updateTab(id, { lastCommand: command });
}

function end(id: string) {
  useStore.setState({ running: { ...useStore.getState().running, [id]: false } });
}

const { run, stop, restart, refresh, findProjects } = usePorts.getState();
const activeTab = () => useStore.getState().activeTab()?.tab.id;
const project = { path: WEB, groupId: "is" };
let stopAgents = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  terminals.clear();
  usePorts.setState({ ports: null, projects: null, stopping: {}, built: {} });
  const { settings } = useStore.getState();
  useStore.setState({
    ready: true,
    running: {},
    exited: {},
    inputSignals: {},
    settings: {
      ...settings,
      defaultProfileId: "p1",
      behavior: { ...settings.behavior, appInput: true },
    },
    groups: [
      group("ev", [tab("ev", "C:\\ev")]),
      group("is", [tab("git", WEB, "git status"), tab("web", "c:/is/web", "npm start")]),
    ],
    activeGroupId: "ev",
  });
  stopAgents = startAgents();
});

afterEach(async () => {
  stopAgents();
  await vi.advanceTimersByTimeAsync(30_000);
  vi.useRealTimers();
});

describe("başlatmak", () => {
  it("orada aynı işi yapmış boş sekmede; sekme öne geliyor", () => {
    const web = terminal("web");
    terminal("git");
    expect(run(project, "ng serve")).toBe("web");
    expect(web.insertCommand).toHaveBeenCalledExactlyOnceWith("ng serve", true);
    expect(activeTab()).toBe("web");
  });

  it("o sekme meşgulse ya da işi başkaysa projenin grubunda yeni sekme", async () => {
    terminal("web");
    begin("web", "npm start");
    const before = useStore.getState().groups[1].tabs.length;
    const started = run(project, "ng serve")!;
    // Derleme, sunucunun sekmesinde değil.
    end("web");
    const built = run(project, "npm run build")!;
    const { tabs } = useStore.getState().groups[1];
    expect(tabs).toHaveLength(before + 2);
    for (const id of [started, built]) {
      expect(tabs.find((item) => item.id === id)?.cwd).toBe(WEB);
    }
    // Komut kabuk isteme gelince yazılıyor.
    const fresh = terminal(built);
    expect(fresh.insertCommand).not.toHaveBeenCalled();
    const signals = { atPrompt: true, integration: true, altScreen: false };
    useStore.setState({ inputSignals: { [built]: signals } });
    await vi.advanceTimersByTimeAsync(0);
    expect(fresh.insertCommand).toHaveBeenCalledExactlyOnceWith("npm run build", true);
  });

  it("kabuğun satırında yarım bir komut varken o sekmeye yazılmıyor", () => {
    const { settings } = useStore.getState();
    useStore.setState({
      settings: { ...settings, behavior: { ...settings.behavior, appInput: false } },
    });
    const web = terminal("web", { typed: "git com" });
    expect(run(project, "ng serve")).not.toBe("web");
    expect(web.insertCommand).not.toHaveBeenCalled();
  });

  it("panelden başlatılan derlemenin sonucu saklanıyor", async () => {
    useStore.getState().updateTab("web", { lastCommand: "npm run build" });
    const web = terminal("web");
    for (const [code, ok] of [[1, false], [0, true]] as const) {
      run(project, "npm run build");
      expect(usePorts.getState().built).toEqual({});
      web.exitCode = code;
      end("web");
      expect(usePorts.getState().built).toEqual({ [WEB]: ok });
      await vi.advanceTimersByTimeAsync(0);
    }
  });
});

describe("durdurmak", () => {
  it("Ctrl+C gidiyor, komut bitene kadar bekleniyor", async () => {
    const web = terminal("web");
    begin("web", "npm start");
    web.onInterrupt = () => window.setTimeout(() => end("web"), 1000);
    const done = stop("web");
    expect(usePorts.getState().stopping).toEqual({ web: true });
    // Beklerken ikinci basış yeni bir Ctrl+C yollamıyor: `docker compose` onu zorla kapat sayıyor.
    expect(await stop("web")).toBe(false);
    await vi.advanceTimersByTimeAsync(1200);
    expect(await done).toBe(true);
    expect(web.sendKeys).toHaveBeenCalledExactlyOnceWith(SIGINT);
    expect(usePorts.getState().stopping).toEqual({});
  });

  it("toplu iş dosyasının sorusuna ikinci Ctrl+C", async () => {
    for (const line of ["Terminate batch job (Y/N)? ", "Toplu iş dosyası sonlandırılsın mı (E/H)?"]) {
      const web = terminal("web");
      begin("web", "npm start");
      web.onInterrupt = () => {
        if (web.line) end("web");
        else web.line = line;
      };
      const done = stop("web");
      await vi.advanceTimersByTimeAsync(500);
      expect(await done, line).toBe(true);
      expect(web.sendKeys).toHaveBeenCalledTimes(2);
    }
  });

  it("biten komutun ardından hemen başlayan komuta dokunulmuyor", async () => {
    const web = terminal("web");
    begin("web", "npm start");
    web.onInterrupt = () => {
      end("web");
      begin("web", "ng serve");
      web.line = "Silinsin mi (E/H)?";
    };
    expect(await stop("web")).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(web.sendKeys).toHaveBeenCalledOnce();
  });

  it("durmazsa söyleniyor", async () => {
    terminal("web").onInterrupt = () => {};
    begin("web", "npm start");
    const done = stop("web");
    await vi.advanceTimersByTimeAsync(16_000);
    expect(await done).toBe(false);
    expect(useStore.getState().ui.toast?.text).toContain("Komut durmadı");
  });

  it("yeniden başlatmak: durduktan sonra aynı komut aynı sekmede", async () => {
    const web = terminal("web");
    begin("web", "ng serve --port 9");
    web.onInterrupt = () => window.setTimeout(() => end("web"), 300);
    const done = restart("web");
    expect(web.insertCommand).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(await done).toBe(true);
    expect(web.insertCommand).toHaveBeenCalledExactlyOnceWith("ng serve --port 9", true);
  });
});

it("projeler gruplarıyla geliyor", async () => {
  h.projects = [{ path: WEB, commands: ["npm run start"], sources: [1] }];
  await Promise.all([refresh(), findProjects()]);
  expect(h.asked.map((folder) => folder.path)).toEqual(["C:\\ev", WEB]);
  expect(usePorts.getState()).toMatchObject({
    ports: [],
    projects: [{ path: WEB, commands: ["npm run start"], groupIds: ["is"] }],
  });
});

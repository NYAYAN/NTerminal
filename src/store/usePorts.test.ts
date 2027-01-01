// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  Group,
  HistoryEntry,
  Killed,
  LanStatus,
  OpenPort,
  Project,
  TabState,
} from "../types";

/** "Portlar ve projeler" sayfasının deposu: komut hangi sekmede koşuyor, nasıl duruyor. */

const h = vi.hoisted(() => ({
  ports: [] as OpenPort[],
  projects: [] as Project[],
  history: [] as Partial<HistoryEntry>[],
  asked: [] as { path: string; deep: boolean }[],
  /** Okumayı bekleten söz. */
  hold: Promise.resolve(),
  kill: async (_pid: number, _port: number): Promise<Killed> => "closed",
  admin: async (_pid: number, _port: number, _service: string | null): Promise<Killed> => "closed",
  lan: async (): Promise<LanStatus | null> => null,
  /** Ağdan erişim olayını dinleyen. */
  onLan: null as ((lan: LanStatus) => void) | null,
}));

vi.mock("../lib/ipc", () => ({
  api: new Proxy(
    {
      openPorts: async () => {
        const { ports } = h;
        await h.hold;
        return ports;
      },
      portKill: (pid: number, port: number) => h.kill(pid, port),
      portKillAsAdmin: (pid: number, port: number, service: string | null) =>
        h.admin(pid, port, service),
      lanStatus: () => h.lan(),
      historyQuery: async () => ({ entries: h.history, total: 0, grandTotal: 0 }),
      projectsScan: async (folders: { path: string; deep: boolean }[]) => {
        h.asked = folders;
        return h.projects;
      },
    } as Record<string, unknown>,
    { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
  ),
  onPtyData: async () => () => {},
  onPtyExit: async () => () => {},
  onLanChanged: async (handler: (lan: LanStatus) => void) => {
    h.onLan = handler;
    return () => (h.onLan = null);
  },
}));

const { markFinished, sessions: terminals, useStore } = await import("./useStore");
const { startAgents } = await import("./useAgents");
const { startLan, usePorts } = await import("./usePorts");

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
    ports: [] as number[],
    runPorts: () => fake.ports,
    /** Ctrl+C'ye verilen cevap. */
    onInterrupt: () => end(id),
    term: { buffer: { active: { baseY: 0, cursorY: 0 } } },
    inputSignals: () => ({ atPrompt: !useStore.getState().running[id], integration: true, altScreen: false }),
    readInputState: () => ({ prefix: patch.typed ?? "", full: "", hintTail: false }),
    readBlockText: () => fake.line,
    commandRuns: () => [{ exitCode: fake.exitCode }],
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

function port(number: number, tabId: string | null): OpenPort {
  const rest = { exposed: false, folder: null, own: false, system: false };
  return { port: number, pid: number, process: "node", tabId, ...rest };
}

const { run, build, stop, restart, kill, refresh, findProjects, findBuilds } = usePorts.getState();
const waiting = () => usePorts.getState().waiting;
const activeTab = () => useStore.getState().activeTab()?.tab.id;
const project = { path: WEB, groupId: "is" };
let stopAgents = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  terminals.clear();
  Object.assign(h, { ports: [], projects: [], history: [], hold: Promise.resolve() });
  usePorts.setState({ ports: null, projects: null, waiting: {}, built: {}, launched: {} });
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

  /** Başlatmak sekmeyi etkin yapıyor; etkin sekme değişince sayfa kapanıyor (`leavePage`). */
  it("sayfadan başlatınca sayfa açık kalıyor, sekme arkada", () => {
    terminal("web");
    useStore.getState().setUi({ page: "ports" });
    for (const command of ["ng serve", "npm run build"]) {
      const tabId = run(project, command);
      expect([useStore.getState().ui.page, activeTab()], command).toEqual(["ports", tabId]);
      // Ayrıntıdaki "Son çıktı" bu sekmenin.
      expect(usePorts.getState().launched).toEqual({ [WEB]: tabId });
    }
  });

  it("portu açılana kadar 'başlatılıyor'", async () => {
    terminal("web");
    run(project, "ng serve");
    expect(waiting()).toEqual({ web: { kind: "starting", path: WEB, ports: [] } });
    await refresh();
    expect(waiting()).toHaveProperty("web");
    h.ports = [port(4200, "web")];
    await refresh();
    expect(waiting()).toEqual({});
  });

  /** `npm start` hata verip çıkınca satır yirmi saniye boşuna dönerdi. */
  it("komut bitince ya da port hiç açılmayınca da sona eriyor", async () => {
    terminal("web");
    run(project, "ng serve");
    end("web");
    expect(waiting()).toEqual({});
    run(project, "ng serve");
    await vi.advanceTimersByTimeAsync(19_000);
    expect(waiting()).toHaveProperty("web");
    await vi.advanceTimersByTimeAsync(2000);
    expect(waiting()).toEqual({});
  });

  it("sayfadan başlatılan derlemenin sonucu ve zamanı saklanıyor", async () => {
    useStore.getState().updateTab("web", { lastCommand: "npm run build" });
    const web = terminal("web");
    for (const [code, ok] of [[1, false], [0, true]] as const) {
      const before = usePorts.getState().built;
      run(project, "npm run build");
      expect(usePorts.getState().built).toBe(before);
      await vi.advanceTimersByTimeAsync(5000);
      web.exitCode = code;
      end("web");
      expect(usePorts.getState().built).toEqual({ [WEB]: { ok, at: Date.now() } });
    }
    expect(waiting()).toEqual({});
  });
});

/** Uygulama yeniden açılınca da son derlemenin sonucu yazıyor: kaynağı komut geçmişi. */
describe("son derleme geçmişten", () => {
  const entry = (command: string, startedAt: number, exitCode: number | null) => ({
    command,
    cwd: "c:/is/web",
    startedAt,
    durationMs: 500,
    exitCode,
  });

  it("klasördeki en yeni biten derleme", async () => {
    usePorts.setState({ projects: [{ path: WEB, groupIds: [], commands: [], scripts: {} }] });
    h.history = [
      entry("npm run build", 9000, null),
      entry("npm test", 8000, 0),
      { ...entry("npm run build", 7000, 0), cwd: "C:\\is\\Api" },
      entry("npm run build:prod", 6000, 1),
      entry("npm run build", 5000, 0),
    ];
    await findBuilds();
    expect(usePorts.getState().built).toEqual({ [WEB]: { ok: false, at: 6500 } });
  });

  it("az önce biten derlemenin üstüne eski kayıt yazılmıyor", async () => {
    const built = { [WEB]: { ok: true, at: 9000 } };
    const projects = [{ path: WEB, groupIds: [], commands: [], scripts: {} }];
    usePorts.setState({ projects, built });
    h.history = [entry("npm run build", 6000, 1)];
    await findBuilds();
    expect(usePorts.getState().built).toEqual(built);
  });
});

describe("durdurmak", () => {
  it("Ctrl+C gidiyor, komut bitene kadar bekleniyor", async () => {
    const web = terminal("web");
    begin("web", "npm start");
    web.onInterrupt = () => window.setTimeout(() => end("web"), 1000);
    const done = stop("web");
    expect(waiting()).toEqual({ web: { kind: "stopping", path: null, ports: [] } });
    // Beklerken ikinci basış yeni bir Ctrl+C yollamıyor: `docker compose` onu zorla kapat sayıyor.
    expect(await stop("web")).toBe(false);
    await vi.advanceTimersByTimeAsync(1200);
    expect(await done).toBe(true);
    expect(web.sendKeys).toHaveBeenCalledExactlyOnceWith(SIGINT);
    expect(waiting()).toEqual({});
  });

  it("durdurulan komut sekmesinde 'hatayla bitti' diye kalmıyor", async () => {
    terminal("web").onInterrupt = () => {
      end("web");
      markFinished("web", "fail");
    };
    begin("web", "npm start");
    expect(await stop("web")).toBe(true);
    expect(useStore.getState().finished).toEqual({});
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

  /**
   * Port kapanıp açılırken satır "Projeler"e inip geri çıkmasın: eski portu
   * yenisi açılana kadar tutuluyor.
   */
  it("yeniden başlarken portu, yenisi açılana kadar tutuluyor", async () => {
    terminal("web").onInterrupt = () => window.setTimeout(() => end("web"), 300);
    begin("web", "ng serve");
    const old = port(4200, "web");
    h.ports = [old];
    await refresh();
    const held = { web: { kind: "restarting", path: null, ports: [old] } };
    const done = restart("web");
    expect(waiting()).toEqual(held);
    h.ports = [];
    await vi.advanceTimersByTimeAsync(500);
    expect(await done).toBe(true);
    await refresh();
    expect(waiting()).toEqual(held);
    h.ports = [port(4201, "web")];
    await refresh();
    expect(waiting()).toEqual({});
  });

  /** Okuma sürerken yeniden başlayan sekmede sonuç hâlâ eski sürecin portunu gösteriyor. */
  it("eski okuma beklemeyi bitirmiyor", async () => {
    terminal("web");
    let release = () => {};
    h.hold = new Promise((resolve) => (release = resolve));
    h.ports = [port(4200, "web")];
    const reading = refresh();
    run(project, "ng serve");
    release();
    await reading;
    expect(waiting()).toHaveProperty("web");
    await refresh();
    expect(waiting()).toEqual({});
  });

  /** Eski portu getiren okuma satırı bir sonraki tazelemeye kadar "Çalışıyor"a döndürüyordu. */
  it("portun kapandığı okunana kadar durduruluyor", async () => {
    terminal("web");
    begin("web", "ng serve");
    h.ports = [port(4200, "web")];
    await refresh();
    let release = () => {};
    h.hold = new Promise((resolve) => (release = resolve));
    void refresh();
    h.ports = [];
    const shown: string[] = [];
    const unwatch = usePorts.subscribe((state) => {
      shown.push(state.waiting.web?.kind ?? (state.ports?.length ? "running" : "idle"));
    });
    const done = stop("web");
    release();
    expect(await done).toBe(true);
    unwatch();
    expect([...new Set(shown)]).toEqual(["stopping", "idle"]);
  });

  it("başlarken durdurulabiliyor", async () => {
    terminal("web");
    run(project, "ng serve");
    expect(await stop("web")).toBe(true);
    expect(waiting()).toEqual({});
  });
});

/**
 * İSTEK: "bir donet projesini çalıştırdığımda onu derleme yapamıyorum". Çalışan
 * `.exe`nin üstüne Windows yazdırmıyor.
 */
describe("çalışırken derlemek", () => {
  const serving = (command: string) => ({ ...project, serving: { tabId: "web", command } });
  const old = () => port(5000, "web");

  async function running(command: string) {
    const web = terminal("web");
    begin("web", command);
    h.ports = [old()];
    await refresh();
    return web;
  }
  const written = (web: ReturnType<typeof terminal>) => web.insertCommand.mock.calls.map(([c]) => c);

  it("duruyor, derleniyor, aynı komutla yeniden başlıyor; satır yerinde", async () => {
    const web = await running("dotnet run --no-restore");
    expect(build(serving("dotnet run --no-restore"), "dotnet build")).toBe("web");
    h.ports = [];
    await vi.advanceTimersByTimeAsync(0);
    expect(written(web)).toEqual(["dotnet build"]);
    expect(waiting()).toEqual({ web: { kind: "building", path: null, ports: [old()] } });
    end("web");
    expect(written(web)).toEqual(["dotnet build", "dotnet run --no-restore"]);
    expect(usePorts.getState().built[WEB].ok).toBe(true);
    expect(waiting().web.kind).toBe("restarting");
    h.ports = [port(5000, "web")];
    await refresh();
    expect(waiting()).toEqual({});
  });

  it("derleme bozulursa başlamıyor, söyleniyor; çıktısı ayrıntıda", async () => {
    const web = await running("dotnet run");
    build(serving("dotnet run"), "dotnet build");
    h.ports = [];
    await vi.advanceTimersByTimeAsync(0);
    web.exitCode = 1;
    end("web");
    await vi.advanceTimersByTimeAsync(0);
    expect(written(web)).toEqual(["dotnet build"]);
    expect(waiting()).toEqual({});
    expect(usePorts.getState()).toMatchObject({
      built: { [WEB]: { ok: false } },
      launched: { [WEB]: "web" },
    });
    expect(useStore.getState().ui.toast?.text).toContain("Derleme başarısız");
  });

  it("dotnet watch durdurulmuyor: kendi yeniden derleme tuşu", async () => {
    const web = await running("dotnet watch");
    web.onInterrupt = () => {};
    expect(build(serving("dotnet watch"), "dotnet build")).toBe("web");
    expect(web.sendKeys).toHaveBeenCalledExactlyOnceWith("\u0012");
    expect(web.insertCommand).not.toHaveBeenCalled();
  });

  it("çıktısı ayrı olan derleme sunucuya dokunmuyor, başka sekmede", async () => {
    const web = await running("dotnet run");
    for (const [start, command] of [
      ["dotnet run", "dotnet publish -c Release"],
      ["npm start", "npm run build"],
    ]) {
      expect(build(serving(start), command), command).not.toBe("web");
    }
    expect(web.sendKeys).not.toHaveBeenCalled();
  });
});

it("başka bir komutla yeniden başlatmak: Hot Reload'a geçiş", async () => {
  const web = terminal("web");
  begin("web", "dotnet run");
  expect(await restart("web", "dotnet watch run")).toBe(true);
  expect(web.insertCommand).toHaveBeenCalledExactlyOnceWith("dotnet watch run", true);
});

it("aracın kendi portu açılınca 'başlatılıyor' bitmiyor; sunucununki bekleniyor", async () => {
  const web = terminal("web");
  run(project, "dotnet watch");
  await vi.advanceTimersByTimeAsync(0);
  const tabId = Object.keys(waiting())[0];
  begin(tabId, "dotnet watch");
  h.ports = [port(59092, tabId)];
  await refresh();
  expect(waiting()[tabId]?.kind).toBe("starting");
  h.ports = [port(59092, tabId), port(5159, tabId)];
  web.ports = [5159];
  await refresh();
  expect(waiting()).toEqual({});
});

it("Gradle'ın arkadaki hizmetinin açtığı port, onu yazan sekmenin", async () => {
  terminal("web").ports = [8080];
  const java = (n: number) => ({ ...port(n, null), process: "java" });
  h.ports = [java(8080), java(9000), port(5432, null)];
  const owners = async () => {
    await refresh();
    return usePorts.getState().ports!.map((p) => p.tabId);
  };
  begin("web", ".\\gradlew.bat bootRun");
  expect(await owners()).toEqual(["web", null, null]);
  begin("web", "ng serve");
  expect(await owners()).toEqual([null, null, null]);
});

it("portu kapatmak listeyi tazeliyor; olmazsa söyleniyor", async () => {
  const open = port(5432, null);
  h.ports = [open];
  await refresh();
  h.kill = async () => {
    h.ports = [];
    return "closed";
  };
  expect(await kill(open)).toBe("closed");
  expect(usePorts.getState().ports).toEqual([]);
  // Artık dinlemiyorsa istenen olmuş demek.
  h.kill = async () => Promise.reject(new Error("dinlemiyor"));
  expect(await kill(open)).toBe("closed");
  h.ports = [open];
  expect(await kill(open)).toBe(null);
  expect(useStore.getState().ui.toast?.text).toContain("5432 portu kapatılamadı");
});

it("yönetici izniyle kapatmak: hizmetin anahtarı gidiyor, sonuç söyleniyor", async () => {
  const service = { name: "postgresql-x64-18", display: "PostgreSQL 18" };
  const open = { ...port(5432, null), service };
  h.ports = [open];
  const admin = vi.spyOn(h, "admin");
  const text = () => useStore.getState().ui.toast?.text;
  admin.mockResolvedValue("declined");
  expect(await kill(open, true)).toBe("declined");
  expect(admin).toHaveBeenLastCalledWith(open.pid, 5432, "postgresql-x64-18");
  expect(text()).toContain("izni verilmedi, PostgreSQL 18");
  admin.mockResolvedValue("dependents");
  await kill(open, true);
  expect(text()).toContain("başka hizmetler ona bağlı");
  await kill(port(5432, null), true);
  expect(admin).toHaveBeenLastCalledWith(open.pid, 5432, null);
  admin.mockRestore();
});

it("ağdan erişim: açılışta ve tazelemede okunuyor; okuma sürerken gelen olay ondan yeni", async () => {
  const address = "192.168.1.20";
  const none = { address, open: [] };
  const open = { address, open: [{ port: 5173, at: 5173, with: [] }] };
  const lan = () => usePorts.getState().lan;
  h.lan = async () => open;
  const stopLan = startLan();
  await vi.advanceTimersByTimeAsync(0);
  expect(lan()).toEqual(open);

  h.lan = async () => none;
  await refresh();
  expect(lan()).toEqual(none);

  let answer = (_: LanStatus) => {};
  h.lan = () => new Promise((resolve) => (answer = resolve));
  void refresh();
  h.onLan!(open);
  answer(none);
  await vi.advanceTimersByTimeAsync(0);
  expect(lan()).toEqual(open);

  stopLan();
  await vi.advanceTimersByTimeAsync(0);
  expect(h.onLan).toBe(null);
  h.lan = async () => null;
});

it("projeler gruplarıyla geliyor", async () => {
  const scripts = { "npm run start": "ng serve" };
  h.projects = [{ path: WEB, commands: ["npm run start"], scripts, sources: [1] }];
  await Promise.all([refresh(), findProjects()]);
  expect(h.asked.map((folder) => folder.path)).toEqual(["C:\\ev", WEB]);
  expect(usePorts.getState()).toMatchObject({
    ports: [],
    projects: [{ path: WEB, commands: ["npm run start"], scripts, groupIds: ["is"] }],
  });
});

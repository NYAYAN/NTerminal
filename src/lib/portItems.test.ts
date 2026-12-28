import { describe, expect, it } from "vitest";

import type { Group, OpenPort } from "../types";
import { setLanguage } from "./i18n";
import { findSelected, portItems, withHeldPorts, type Waiting } from "./portItems";
import type { PortsView, ProjectRow } from "./projects";

/** "Portlar ve projeler" tablosunun satırları: durum, arama ve seçim. */

setLanguage("tr");

const group = { id: "is", name: "Müşteri", tabs: [] } as unknown as Group;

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

function project(name: string, patch: Partial<ProjectRow> = {}): ProjectRow {
  return {
    path: `C:\\is\\${name}`,
    name,
    group,
    starts: ["npm run dev"],
    builds: [],
    others: [],
    scripts: {},
    serving: null,
    building: null,
    outside: [],
    ...patch,
  };
}

const none: PortsView = { servers: [], projects: [], computer: [], system: [] };
const wait = (kind: Waiting["kind"], path: string | null = null): Waiting => ({
  kind,
  path,
  ports: [],
});

describe("satırın durumu", () => {
  const state = (row: ProjectRow, waiting: Record<string, Waiting> = {}) => {
    const [item] = portItems({ ...none, projects: [row] }, waiting).projects;
    return [item.state, item.tabId, item.stoppable];
  };

  it("proje duruyor, sekmede ya da dışarıda çalışıyor", () => {
    const serving = { tabId: "web", command: "npm run dev" };
    expect(state(project("Web"))).toEqual(["idle", null, false]);
    expect(state(project("Web", { serving }))).toEqual(["running", "web", true]);
    expect(state(project("Web", { outside: [port(4200)] }))).toEqual(["outside", null, false]);
  });

  /** Komut kabuk isteme gelince başlıyor; o ana kadar satır hiçbir şey olmamış gibi dururdu. */
  it("başlatılan proje komutu daha başlamadan 'başlatılıyor'", () => {
    const waiting = { yeni: wait("starting", "C:\\is\\Web") };
    expect(state(project("Web"), waiting)).toEqual(["starting", "yeni", false]);
    expect(state(project("Api"), waiting)).toEqual(["idle", null, false]);
  });

  it("portu olan sekme geçişte: durduruluyor", () => {
    const ports = [port(5173, { tabId: "web" })];
    const server = { tabId: "web", group, name: "Web", command: "vite", running: true, helpers: [], ports };
    const view = { ...none, servers: [{ ...server, project: null }] };
    const states = (waiting: Record<string, Waiting>) =>
      portItems(view, waiting).tabs.map((item) => item.state);
    expect(states({})).toEqual(["running"]);
    expect(states({ web: wait("stopping") })).toEqual(["stopping"]);
  });

  it("yeniden başlarken kapanan portu yerinde; açılınca yenisi", () => {
    const old = port(5173, { tabId: "web" });
    const waiting = { web: { ...wait("restarting"), ports: [old] } };
    const other = port(3000, { tabId: "api" });
    expect(withHeldPorts([other], waiting)).toEqual([other, old]);
    const opened = port(5174, { tabId: "web" });
    expect(withHeldPorts([other, opened], waiting)).toEqual([other, opened]);
  });
});

describe("arama", () => {
  const view: PortsView = {
    servers: [
      {
        tabId: "web",
        group,
        name: "Web",
        command: "ng serve",
        running: true, helpers: [],
        ports: [port(1453, { tabId: "web" })],
        project: null,
      },
      {
        tabId: null,
        group: null,
        name: "",
        command: null,
        running: false, helpers: [],
        ports: [port(47821, { own: true, process: "n-terminal" })],
        project: null,
      },
    ],
    projects: [project("Api")],
    computer: [
      { name: "PostgreSQL", folder: null, ports: [port(5432, { process: "postgres" })] },
    ],
    system: [],
  };
  const hits = (query: string) =>
    Object.values(portItems(view, {}, query)).flatMap((items) => items.map((item) => item.name));

  it("porta, ada, gruba, komuta, klasöre ve sürece bakıyor", () => {
    expect(hits(":1453")).toEqual(["Web"]);
    expect(hits("543")).toEqual(["PostgreSQL"]);
    expect(hits("is\\api")).toEqual(["Api"]);
    expect(hits("ng serve")).toEqual(["Web"]);
    expect(hits("müşteri")).toEqual(["Web", "Api"]);
    expect(hits("postgres")).toEqual(["PostgreSQL"]);
    expect(hits(" ")).toHaveLength(4);
  });

  it("kendi sunucumuz ekranda yazan adıyla bulunuyor", () => {
    expect(hits("mcp")).toEqual(["MCP sunucusu"]);
  });
});

/** Proje başlayınca "Projeler"den "N-Terminal"e geçiyor, anahtarı da değişiyor. */
it("seçim projeyle birlikte bölüm değiştiriyor", () => {
  const web = project("Web");
  const idle = portItems({ ...none, projects: [web] }, {}).projects;
  const selection = { key: idle[0].key, path: web.path };
  expect(findSelected(idle, selection)).toBe(idle[0]);
  const ports = [port(5173, { tabId: "web" })];
  const server = { tabId: "web", group, name: "Web", command: null, running: true, helpers: [], ports };
  const { tabs } = portItems({ ...none, servers: [{ ...server, project: web }] }, {});
  expect(findSelected(tabs, selection)?.key).toBe("tab:web");
  expect(findSelected([], selection)).toBe(null);
  expect(findSelected(tabs, null)).toBe(null);
});

import type { Group, LanStatus, OpenPort } from "../types";
import { t } from "./i18n";
import { groupLabel } from "./labels";
import type { PortsView, ProgramRow, ProjectRow, ServerRow } from "./projects";

/**
 * "Portlar ve projeler" tablosunun satırları. Dört bölümün satırı tek biçimde:
 * tablo da ayrıntı paneli de aynı nesneyi okuyor.
 */

export const PARTS = ["tabs", "projects", "computer", "system"] as const;
export type Part = (typeof PARTS)[number];

/** Geçişteki bir sekme (`usePorts`). */
export interface Waiting {
  kind: "starting" | "stopping" | "restarting" | "building";
  /** Başlatılan proje; komut daha başlamadığı için satırı buradan tanınıyor. */
  path: string | null;
  /** Yeniden başlarken kapanan portlar: satır yerinden oynamasın. */
  ports: OpenPort[];
}

/** `outside`: N-Terminal'in dışında çalışıyor. */
export type PortState = Waiting["kind"] | "running" | "outside" | "idle";

/** Geçişte: ne yaptığı portunun yerinde yazıyor. */
export const isMoving = ({ state }: PortItem) => state === "starting" || isEnding({ state });

/** Durdurulurken, derlenirken ve yeniden başlarken ikinci bir istek yok. */
export const isEnding = ({ state }: Pick<PortItem, "state">) =>
  state === "stopping" || state === "restarting" || state === "building";

export interface PortItem {
  key: string;
  part: Part;
  name: string;
  state: PortState;
  ports: OpenPort[];
  /** Aracın kendi kullandığı portlar; yalnızca ayrıntıda. */
  helpers: OpenPort[];
  /** Çalıştığı sekme. */
  tabId: string | null;
  /** Sekmenin, duran projede projenin grubu. */
  group: Group | null;
  command: string | null;
  folder: string | null;
  project: ProjectRow | null;
  /** Komut, başlayıp bittiğini bildiren bir sekmede: durdurulabiliyor. */
  stoppable: boolean;
}

/**
 * Ağdan erişimi gösterilen satırlar: sekmede çalışan sunucu ve tanınan proje.
 * Veritabanı, hizmet ve N-Terminal'in kendi portu ağa açılamıyor.
 */
export const canShare = ({ part, ports: [port] }: PortItem) =>
  (part === "tabs" || part === "projects") && !!port && !port.sealed;

/** Uygulamanın ağa açılmış hâli; sunucunun kendisi açık başlamışsa yok. */
export const sharedAs = ({ port }: OpenPort, lan: LanStatus | null) =>
  lan?.open.find((shared) => shared.port === port);

/** Ağdaki başka cihazlar bu porta ulaşabiliyor. */
export const isOnNetwork = (port: OpenPort, lan: LanStatus | null) =>
  port.exposed || !!sharedAs(port, lan);

/** Sayfası çağırdığı için onunla birlikte ağa açılanlar; kendi portunda ad yok. */
export function openedWith(
  { ports }: PortItem,
  view: PortsView,
  lan: LanStatus | null,
): { port: number; name: string }[] {
  const has = (number: number) => (port: OpenPort) => port.port === number;
  const called = (ports[0] && sharedAs(ports[0], lan)?.with) ?? [];
  return called.map((port) => {
    const row =
      view.servers.find((server) => server.ports.some(has(port))) ??
      view.projects.find((project) => project.outside.some(has(port)));
    return { port, name: ports.some(has(port)) ? "" : (row?.name ?? "") };
  });
}

/** Yeniden başlayan sekmenin portu kapalıyken eskisi duruyor. */
export function withHeldPorts(
  ports: readonly OpenPort[],
  waiting: Record<string, Waiting>,
): OpenPort[] {
  const held = Object.entries(waiting).flatMap(([tabId, wait]) =>
    ports.some((port) => port.tabId === tabId) ? [] : wait.ports,
  );
  return [...ports, ...held];
}

/** Bölümlerin satırları; arama satırda ve ayrıntısında yazanlarda, `:5173` de olur. */
export function portItems(
  view: PortsView,
  waiting: Record<string, Waiting>,
  query = "",
): Record<Part, PortItem[]> {
  const q = query.trim().replace(/^:/, "").toLocaleLowerCase();
  const found = ({ name, group, command, folder, ports, helpers }: PortItem) =>
    [name, group && groupLabel(group), command, folder]
      .concat([...ports, ...helpers].flatMap(({ port, process }) => [String(port), process]))
      .some((text) => text?.toLocaleLowerCase().includes(q));

  const server = ({ tabId, group, name, command, running, ports, helpers, project }: ServerRow): PortItem => ({
    key: tabId ? `tab:${tabId}` : "own",
    part: "tabs",
    name: tabId ? name : t("ports.own"),
    state: (tabId && waiting[tabId]?.kind) || "running",
    ports,
    helpers,
    tabId,
    group,
    command,
    folder: project?.path ?? [...ports, ...helpers].find((port) => port.folder)?.folder ?? null,
    project,
    stoppable: running,
  });

  const project = (row: ProjectRow): PortItem => {
    const { path, name, group, serving, starts, outside } = row;
    const launched = Object.keys(waiting).find((tabId) => waiting[tabId].path === path);
    const tabId = serving?.tabId ?? launched ?? null;
    const idle = outside.length > 0 ? "outside" : "idle";
    return {
      key: `project:${path}`,
      part: "projects",
      name,
      state: (tabId && waiting[tabId]?.kind) || (serving ? "running" : idle),
      ports: serving ? [] : outside,
      helpers: [],
      tabId,
      group,
      command: serving?.command ?? starts[0] ?? null,
      folder: path,
      project: row,
      stoppable: !!serving,
    };
  };

  const program = (part: Part) => (row: ProgramRow): PortItem => {
    const [{ pid, process, system }] = row.ports;
    return {
      key: `program:${system ? process : pid}`,
      part,
      name: row.name || "—",
      state: "outside",
      ports: row.ports,
      helpers: [],
      tabId: null,
      group: null,
      command: null,
      folder: row.folder,
      project: null,
      stoppable: false,
    };
  };

  return {
    tabs: view.servers.map(server).filter(found),
    projects: view.projects.map(project).filter(found),
    computer: view.computer.map(program("computer")).filter(found),
    system: view.system.map(program("system")).filter(found),
  };
}

/** Seçilen satır; proje başlayıp durunca bölüm değiştiriyor, seçim onunla gidiyor. */
export interface Selection {
  key: string;
  path: string | null;
}

export function findSelected(
  items: readonly PortItem[],
  selected: Selection | null,
): PortItem | null {
  if (!selected) return null;
  const { key, path } = selected;
  return (
    items.find((item) => item.key === key) ??
    (path ? items.find((item) => item.project?.path === path) : null) ??
    null
  );
}

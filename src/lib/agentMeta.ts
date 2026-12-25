import type { AgentTool } from "../types";
import { isAgentTool, type AgentKey } from "./agents";

/**
 * "Sessions" bölümünde kullanıcının kendi düzeni: adlar, gruplar, bağlar.
 *
 * N-Terminal'in kendi dosyasında (`agent-sessions.json`); araçların kayıtları
 * hiç değiştirilmiyor. Bir ad vermek Claude'daki adı değiştirmiyor.
 */
export interface AgentMeta {
  version: 1;
  /** Kullanıcının verdiği adlar. */
  names: Record<AgentKey, string>;
  /** Oturum en son hangi N-Terminal grubunda, ne zaman çalıştırılmış. */
  links: Record<AgentKey, AgentLink>;
  /** N-Terminal grubu → içindeki session grupları, sırasıyla. */
  groups: Record<string, SessionGroup[]>;
  /** Oturum → session grubu. */
  members: Record<AgentKey, string>;
  /** N-Terminal grubunda en son kullanılan araç: bölüm onun listesini gösteriyor. */
  tools: Record<string, AgentTool>;
  /**
   * N-Terminal grubu → oturumları listelenecek ana klasör, kullanıcının seçimi.
   *
   * Grubun varsayılan klasöründen ayrı: o yeni sekmenin açıldığı yer.
   */
  folders: Record<string, string>;
  /**
   * Bölüm açık mı. İSTEK: "Sessionlar kapalı gelsin, kişi isterse açsın."
   *
   * 0.4.18'in `collapsed` alanı okunmuyor: o sürümde bölüm açık başlıyordu ve
   * dosyadaki `false` kişinin seçimi değildi.
   */
  open: boolean;
  /**
   * Bölümde "Son çalıştırılanlar" gösterilsin mi. İSTEK: "Son oturumlar için
   * göster gizle de yapılmalı."
   */
  showRecent: boolean;
  /**
   * "Son çalıştırılanlar"ı ve gruplanmamışları daraltılmış N-Terminal grupları.
   * Session gruplarındaki gibi projeye özel: beş session'ı olan projede iki
   * liste aynı ("göze fazla geliyor"), kalabalık olanda değil.
   */
  recentClosed: string[];
  looseClosed: string[];
  /** "Portlar ve projeler" panelinde daraltılmış bölümler. */
  portsClosed: string[];
  /** Sürüklenerek seçilmiş yükseklik (px); null: sekmelerden kalan yerin tamamı. */
  height: number | null;
  /** Masaüstü uygulamasının ve IDE'nin oturumları da gösterilsin mi. */
  showApp: boolean;
  /** "Tüm sessionlar" paneli. */
  board: BoardPrefs;
  /** Paneldeki klasör (`boardKey`) → kullanıcının seçimleri. */
  boardFolders: Record<string, BoardFolder>;
  /** Panelde klasörleri toplayan ana gruplar. */
  mainGroups: MainGroup[];
  /** Elle sıralanmış panel: klasör anahtarları ve ana grup kimlikleri. Boşsa ada göre. */
  boardOrder: string[];
  /** Session gruplarının elle verilen sırası; listede olmayanlar sonda. */
  groupOrder: string[];
}

export interface BoardPrefs {
  width: number;
  /** "Son çalıştırılanlar" gösteriliyor mu, açık mı; klasöre göre toplansın mı. */
  showRecent: boolean;
  recent: boolean;
  grouped: boolean;
  onlyFavorites: boolean;
  showHidden: boolean;
  /**
   * Masaüstü ve IDE oturumları gizlensin mi. `showApp`ın TERSİ ve ayrı: panel
   * her şeyi göstermek için var, varsayılanı görünür.
   */
  hideApp: boolean;
}

/** Yalnızca varsayılandan sapan alanlar yazılıyor. */
export interface BoardFolder {
  open?: boolean;
  favorite?: boolean;
  hidden?: boolean;
  /** "Grupsuz" bölümü daraltılmış. */
  looseClosed?: boolean;
  name?: string;
  color?: string;
  /** İçinde durduğu ana grup. */
  main?: string;
}

export interface MainGroup {
  id: string;
  name: string;
  collapsed: boolean;
  color?: string;
}

export const BOARD_WIDTH = { min: 260, max: 480, initial: 340 };

export interface AgentLink {
  group: string;
  at: number;
}

export interface SessionGroup {
  id: string;
  name: string;
  collapsed: boolean;
  color?: string;
  /** "Tüm sessionlar"da hangi klasörde açıldı: içi boşken de orada görünsün. */
  folder?: string;
}

export function emptyMeta(): AgentMeta {
  return {
    version: 1,
    names: {},
    links: {},
    groups: {},
    members: {},
    tools: {},
    folders: {},
    open: false,
    showRecent: true,
    recentClosed: [],
    looseClosed: [],
    portsClosed: ["system"],
    height: null,
    showApp: false,
    board: {
      width: BOARD_WIDTH.initial,
      showRecent: true,
      recent: true,
      grouped: false,
      onlyFavorites: false,
      showHidden: false,
      hideApp: false,
    },
    boardFolders: {},
    mainGroups: [],
    boardOrder: [],
    groupOrder: [],
  };
}

/**
 * Saklanan bağların tavanı. Araçlar eski oturumları siliyor (Claude
 * varsayılan 30 gün) ama bağ kendiliğinden silinmiyor; en eskiler düşüyor.
 * Adlar ve grup üyelikleri kullanıcının emeği, onlara dokunulmuyor.
 */
const MAX_LINKS = 5000;

/** Diskten okunan belge: elle düzenlenmiş ya da eksik alanlar düzeltiliyor. */
export function sanitizeMeta(raw: unknown): AgentMeta {
  const meta = emptyMeta();
  if (!isRecord(raw)) return meta;
  meta.names = pick(raw.names, (v) => (typeof v === "string" && v.trim() ? v : null));
  meta.members = pick(raw.members, (v) => (typeof v === "string" ? v : null));
  meta.tools = pick(raw.tools, (v) => (isAgentTool(v) ? v : null));
  meta.folders = pick(raw.folders, (v) => (typeof v === "string" && v.trim() ? v : null));
  meta.links = pick(raw.links, (v) =>
    isRecord(v) && typeof v.group === "string"
      ? { group: v.group, at: typeof v.at === "number" ? v.at : 0 }
      : null,
  );
  meta.groups = pick(raw.groups, (v) =>
    Array.isArray(v)
      ? v
          .filter(isRecord)
          .filter((g) => typeof g.id === "string" && typeof g.name === "string")
          .map((g) => ({
            id: String(g.id),
            name: String(g.name),
            collapsed: g.collapsed === true,
            ...colorOf(g),
            ...(typeof g.folder === "string" ? { folder: g.folder } : {}),
          }))
      : null,
  );
  meta.open = raw.open === true;
  meta.showRecent = raw.showRecent !== false;
  meta.recentClosed = strings(raw.recentClosed);
  meta.looseClosed = strings(raw.looseClosed);
  if (Array.isArray(raw.portsClosed)) meta.portsClosed = strings(raw.portsClosed);
  meta.height = typeof raw.height === "number" && raw.height > 0 ? raw.height : null;
  meta.showApp = raw.showApp === true;
  if (isRecord(raw.board)) {
    const { board } = raw;
    meta.board = {
      width:
        typeof board.width === "number"
          ? Math.min(BOARD_WIDTH.max, Math.max(BOARD_WIDTH.min, board.width))
          : BOARD_WIDTH.initial,
      showRecent: board.showRecent !== false,
      recent: board.recent !== false,
      grouped: board.grouped === true,
      onlyFavorites: board.onlyFavorites === true,
      showHidden: board.showHidden === true,
      hideApp: board.hideApp === true,
    };
  }
  meta.boardFolders = pick(raw.boardFolders, (v) => {
    const folder = isRecord(v) ? cleanFolder(v) : {};
    return Object.keys(folder).length > 0 ? folder : null;
  });
  if (Array.isArray(raw.mainGroups)) {
    meta.mainGroups = raw.mainGroups
      .filter(isRecord)
      .filter((g) => typeof g.id === "string" && typeof g.name === "string")
      .map((g) => ({
        id: String(g.id),
        name: String(g.name),
        collapsed: g.collapsed === true,
        ...colorOf(g),
      }));
  }
  meta.boardOrder = strings(raw.boardOrder);
  meta.groupOrder = strings(raw.groupOrder);
  return meta;
}

function cleanFolder(raw: Record<string, unknown> | BoardFolder): BoardFolder {
  const out: BoardFolder = {};
  for (const flag of ["open", "favorite", "hidden", "looseClosed"] as const) {
    if (raw[flag] === true) out[flag] = true;
  }
  if (typeof raw.name === "string" && raw.name.trim()) out.name = raw.name.trim();
  if (typeof raw.main === "string" && raw.main) out.main = raw.main;
  return { ...out, ...colorOf(raw) };
}

/** Renk stile yazılıyor: yalnızca `#rrggbb`. */
function colorOf({ color }: { color?: unknown }): { color?: string } {
  return typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? { color } : {};
}

function strings(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick<T>(raw: unknown, read: (value: unknown) => T | null): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const item = read(value);
    if (item !== null) out[key] = item;
  }
  return out;
}

/** Anahtarı olmayan kopya; anahtar yoksa AYNI nesne (boşuna çizim olmasın). */
function without<T>(map: Record<string, T>, key: string): Record<string, T> {
  if (!(key in map)) return map;
  const next = { ...map };
  delete next[key];
  return next;
}

// ----------------------------------------------------------- değişiklikler
//
// Hepsi yeni belge döndürüyor; bir şey değişmiyorsa AYNI belge.

/** Ad verir; boş ad aracın kendi başlığına döner. */
export function renameSession(meta: AgentMeta, key: AgentKey, name: string): AgentMeta {
  const clean = name.trim();
  if ((meta.names[key] ?? "") === clean) return meta;
  return {
    ...meta,
    names: clean ? { ...meta.names, [key]: clean } : without(meta.names, key),
  };
}

/** Silinen oturumların adını, bağını ve grup üyeliğini unutur. */
export function forgetSessions(meta: AgentMeta, keys: readonly AgentKey[]): AgentMeta {
  return keys.reduce(
    (m, key) => ({
      ...m,
      names: without(m.names, key),
      links: without(m.links, key),
      members: without(m.members, key),
    }),
    meta,
  );
}

/** Oturum bir sekmede çalıştırıldı: o sekmenin grubuna bağlanıyor. */
export function linkSession(
  meta: AgentMeta,
  key: AgentKey,
  group: string,
  at: number,
): AgentMeta {
  const old = meta.links[key];
  if (old && old.group === group && old.at >= at) return meta;
  const links = { ...meta.links, [key]: { group, at: Math.max(at, old?.at ?? 0) } };
  const keys = Object.keys(links);
  if (keys.length > MAX_LINKS) {
    keys.sort((a, b) => links[a].at - links[b].at);
    for (const stale of keys.slice(0, keys.length - MAX_LINKS)) delete links[stale];
  }
  return { ...meta, links };
}

export function setTool(meta: AgentMeta, group: string, tool: AgentTool): AgentMeta {
  if (meta.tools[group] === tool) return meta;
  return { ...meta, tools: { ...meta.tools, [group]: tool } };
}

/** Grubun ana klasörünü seçer; `null` seçimi kaldırır. */
export function setFolder(meta: AgentMeta, group: string, path: string | null): AgentMeta {
  if ((meta.folders[group] ?? null) === path) return meta;
  return {
    ...meta,
    folders: path ? { ...meta.folders, [group]: path } : without(meta.folders, group),
  };
}

/** Bölümü daraltır, daraltılmışsa açar; `id` N-Terminal grubu ya da portların bölümü. */
export function togglePart(
  meta: AgentMeta,
  part: "recentClosed" | "looseClosed" | "portsClosed",
  id: string,
): AgentMeta {
  const closed = meta[part];
  return {
    ...meta,
    [part]: closed.includes(id) ? closed.filter((other) => other !== id) : [...closed, id],
  };
}

export function addSessionGroup(meta: AgentMeta, group: string, added: SessionGroup): AgentMeta {
  return { ...meta, groups: { ...meta.groups, [group]: [...(meta.groups[group] ?? []), added] } };
}

export function updateSessionGroup(
  meta: AgentMeta,
  id: string,
  patch: Partial<Omit<SessionGroup, "id">>,
): AgentMeta {
  return mapGroups(meta, (list) => list.map((g) => (g.id === id ? { ...g, ...patch } : g)));
}

/** Grubu siler; içindeki oturumlar gruplanmamışlara dönüyor. */
export function removeSessionGroup(meta: AgentMeta, id: string): AgentMeta {
  const members = Object.fromEntries(
    Object.entries(meta.members).filter(([, member]) => member !== id),
  );
  return {
    ...mapGroups(meta, (list) => list.filter((g) => g.id !== id)),
    members,
    groupOrder: meta.groupOrder.filter((other) => other !== id),
  };
}

function mapGroups(meta: AgentMeta, change: (list: SessionGroup[]) => SessionGroup[]): AgentMeta {
  return {
    ...meta,
    groups: Object.fromEntries(
      Object.entries(meta.groups).map(([owner, list]) => [owner, change(list)]),
    ),
  };
}

/** Oturumu bir session grubuna koyar; `null` gruptan çıkarır. */
export function putInGroup(meta: AgentMeta, key: AgentKey, id: string | null): AgentMeta {
  if ((meta.members[key] ?? null) === id) return meta;
  return {
    ...meta,
    members: id ? { ...meta.members, [key]: id } : without(meta.members, key),
  };
}

export function setBoard(meta: AgentMeta, patch: Partial<BoardPrefs>): AgentMeta {
  return { ...meta, board: { ...meta.board, ...patch } };
}

/** Klasörlerin seçimlerini değiştirir; varsayılana dönen klasör belgeden siliniyor. */
export function setBoardFolders(
  meta: AgentMeta,
  keys: readonly string[],
  patch: BoardFolder,
): AgentMeta {
  const boardFolders = { ...meta.boardFolders };
  for (const key of keys) {
    const next = cleanFolder({ ...boardFolders[key], ...patch });
    if (Object.keys(next).length > 0) boardFolders[key] = next;
    else delete boardFolders[key];
  }
  return { ...meta, boardFolders };
}

/** Ana grup açar, verilen klasörleri içine alır. */
export function addMainGroup(
  meta: AgentMeta,
  added: MainGroup,
  folders: readonly string[],
): AgentMeta {
  const next = {
    ...meta,
    mainGroups: [...meta.mainGroups, added],
    // Elle sıralanmış panelde en üste: sırada olmayan en sona düşer, gözden kaçardı.
    boardOrder: meta.boardOrder.length > 0 ? [added.id, ...meta.boardOrder] : meta.boardOrder,
  };
  return setBoardFolders(next, folders, { main: added.id });
}

export function updateMainGroup(
  meta: AgentMeta,
  id: string,
  patch: Partial<Omit<MainGroup, "id">>,
): AgentMeta {
  return {
    ...meta,
    mainGroups: meta.mainGroups.map((g) => (g.id === id ? { ...g, ...patch } : g)),
  };
}

/** Ana grubu siler; klasörleri en üst düzeye dönüyor. */
export function removeMainGroup(meta: AgentMeta, id: string): AgentMeta {
  const inside = Object.keys(meta.boardFolders).filter((key) => meta.boardFolders[key].main === id);
  return setBoardFolders(
    {
      ...meta,
      mainGroups: meta.mainGroups.filter((g) => g.id !== id),
      boardOrder: meta.boardOrder.filter((other) => other !== id),
    },
    inside,
    { main: "" },
  );
}

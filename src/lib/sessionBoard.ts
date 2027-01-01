import type { AgentSession } from "../types";
import {
  allGroups,
  groupTree,
  groupWithin,
  keepGroups,
  nestGroup,
  putInGroup,
  setBoardFolders,
} from "./agentMeta";
import type { AgentMeta, BoardFolder, MainGroup, SessionGroup } from "./agentMeta";
import { agentKey } from "./agents";
import {
  lastRunAt,
  sessionOwners,
  splitByGroup,
  type GroupProject,
  type GroupSection,
} from "./agentSessions";
import { baseName } from "./format";
import { fold } from "./settingsIndex";

/**
 * "Tüm sessionlar" panelinin kuralları: bütün projelerin oturumları klasör
 * klasör, SessionBoard uygulamasındaki gibi.
 *
 * Sekmelerin altındaki bölümden (`agentSessions.ts`) farkı: o etkin grubun
 * oturumlarını gösteriyor, burası hepsini. Adlar ve session grupları ORTAK
 * (`AgentMeta`): birinde verilen ad ötekinde de görünüyor.
 */

/** Oturumun paneldeki klasörü: projesi, projesi yoksa çalıştığı klasör. */
export function boardKey(session: Pick<AgentSession, "rootKey" | "folderKey">): string {
  return mainFolder(session.rootKey ?? session.folderKey);
}

/**
 * Claude'un worktree klasörü (`<proje>/.claude/worktrees/<ad>`) projesine
 * sayılıyor. Git deposunda bunu Rust zaten yapıyor; depo olmayan ya da artık
 * silinmiş projede her worktree "adoring-feynman-42c7f5" gibi ayrı bir klasördü.
 */
function mainFolder(path: string): string {
  return path.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, "");
}

/**
 * Projesi bir N-Terminal grubuna ait olmayan klasörün session grupları bu
 * anahtarda; ait olanınkiler grubun kendi anahtarında, sekmelerin altında da
 * görünsün diye.
 */
export function folderGroupKey(key: string): string {
  return `folder:${key}`;
}

/**
 * Sekmelerin altındaki bölümde görünen session grupları, ağaç sırasıyla.
 *
 * Grubun kendi listesi yetmiyor: liste, grubun AÇILDIĞI anda projeye sahip
 * olanın. ÖLÇÜLEN HATA: projesi hiçbir N-Terminal grubunda olmayan klasörde
 * açılan session grupları klasörün listesinde duruyor; "Ana klasör" sonradan o
 * klasöre çevrilince sessionlar bölüme geliyor, grupları gelmiyordu. Bu yüzden
 * başka listedeki grup da görünüyor:
 *
 *  - içinde bu bölümün bir sessionı varsa,
 *  - boşsa, klasörü bu bölümdeyse ve listesinin sahibinin o klasörle artık ilgisi
 *    yoksa.
 */
export function sectionGroups(
  groupId: string,
  mine: readonly AgentSession[],
  sessions: readonly AgentSession[],
  projects: readonly GroupProject[],
  meta: AgentMeta,
): SessionGroup[] {
  const memberOf = (session: AgentSession) => meta.members[agentKey(session)];
  const here = new Set(mine.map(memberOf));
  const used = new Set(sessions.map(memberOf));
  const folders = new Set(mine.map(boardKey));
  const wanted = new Set(
    Object.entries(meta.groups).flatMap(([owner, list]) =>
      list
        .filter(
          ({ id, folder }) =>
            owner === groupId ||
            here.has(id) ||
            (folder !== undefined &&
              folders.has(folder) &&
              !used.has(id) &&
              !sessions.some(
                (session) =>
                  boardKey(session) === folder &&
                  sessionOwners(session, projects, meta.links).includes(owner),
              )),
        )
        .map(({ id }) => id),
    ),
  );
  return keepGroups(
    groupTree(inOrder(allGroups(meta), meta.groupOrder, (group) => group.id)),
    ({ group }) => wanted.has(group.id),
    ({ group }) => !used.has(group.id),
  ).map(({ group }) => group);
}

export interface BoardFolderView {
  key: string;
  label: string;
  path: string;
  /** Aynı adlı başka klasör varsa ayırt eden üst yol. */
  parent: string | null;
  /** İçinde durduğu ana grup; silinmiş bir grubu gösteren kayıt sayılmıyor. */
  main: string | null;
  prefs: BoardFolder;
  /** En son çalıştırılan üstte. */
  sessions: AgentSession[];
  /** Ağaç sırasıyla. */
  groups: GroupSection[];
  ungrouped: AgentSession[];
}

/** En üst düzeyin bir parçası: ana grup (klasörleriyle) ya da tek başına klasör. */
export type BoardNode =
  | { id: string; main: MainGroup; folders: BoardFolderView[] }
  | { id: string; main: null; folder: BoardFolderView };

export interface Board {
  /** Elle verilen sırada, yoksa ada göre: çalışan oturum klasörünü yerinden oynatmıyor. */
  nodes: BoardNode[];
  /** Görünen bütün klasörler, paneldeki sırayla. */
  folders: BoardFolderView[];
  /**
   * SÜZGEÇSİZ tam sıra: ana grubun kimliği, ardından klasörleri. Yer değiştirme
   * buna göre; görünen kısa listeye göre taşımak gizli klasörleri karıştırırdı.
   */
  order: string[];
  /** Görünen klasörlerin bütün oturumları, en son çalıştırılan üstte. */
  recent: AgentSession[];
  /** Durum süzgecinden ÖNCE eşleşenler: süzgecin düğmelerindeki sayılar buradan. */
  matched: AgentSession[];
  /** Kullanıcının gizlediği ve şu an çizilmeyen klasör sayısı. */
  hidden: number;
}

/** `activity`: yalnızca o durumdakiler; arama gibi boş kalan yerleri de atıyor. */
export function buildBoard(
  sessions: readonly AgentSession[],
  meta: AgentMeta,
  query: string,
  activity: AgentSession["activity"] = null,
): Board {
  const { board } = meta;
  const needle = fold(query.trim());
  const narrowed = !!needle || !!activity;
  const matched: AgentSession[] = [];
  const byFolder = new Map<string, AgentSession[]>();
  for (const session of sessions) {
    const key = boardKey(session);
    const list = byFolder.get(key);
    if (list) list.push(session);
    else byFolder.set(key, [session]);
  }

  const mains = new Map(meta.mainGroups.map((main) => [main.id, main]));
  const every = inOrder(allGroups(meta), meta.groupOrder, (group) => group.id);
  const used = new Set(sessions.map((session) => meta.members[agentKey(session)]));
  const places: { id: string; label: string; main?: string }[] = [];
  const views = new Map<string, BoardFolderView>();
  let hidden = 0;
  for (const [key, all] of byFolder) {
    const prefs = meta.boardFolders[key] ?? {};
    const path = mainFolder(all[0].root ?? all[0].cwd);
    const label = prefs.name ?? (baseName(path) || path);
    const main = mains.get(prefs.main ?? "");
    places.push({ id: key, label, main: main?.id });

    // Sekmede çalıştırılmış oturum masaüstünden açılmış olsa da kalıyor.
    const known = all.filter(
      (session) => !board.hideApp || session.origin !== "app" || meta.links[agentKey(session)],
    );
    if (known.length === 0 || (board.onlyFavorites && !prefs.favorite)) continue;
    if (prefs.hidden && !board.showHidden) {
      hidden += 1;
      continue;
    }
    const found = known.filter(
      (session) => !needle || matches(session, [label, main?.name], meta, needle),
    );
    matched.push(...found);
    const mine = found
      .filter((session) => !activity || session.activity === activity)
      .sort((a, b) => byLastRun(a, b, meta));
    if (mine.length === 0) continue;
    const split = splitByGroup(mine, every, meta.members);
    views.set(key, {
      key,
      label,
      path,
      parent: null,
      main: main?.id ?? null,
      prefs,
      sessions: mine,
      groups: keepGroups(
        split.groups,
        ({ group, sessions }) => sessions.length > 0 || (!narrowed && group.folder === key),
        // Sekmelerin altında açılan boş alt grubun klasörü yok: üstünün yanında.
        ({ group }) => !narrowed && !group.folder && !used.has(group.id),
      ),
      ungrouped: split.ungrouped,
    });
  }

  const byName = (a: { id: string; label: string }, b: { id: string; label: string }) =>
    a.label.localeCompare(b.label, "tr") || (a.id < b.id ? -1 : 1);
  const sorted = inOrder<(typeof places)[number]>(
    [
      ...meta.mainGroups.map(({ id, name }) => ({ id, label: name })).sort(byName),
      ...places.sort(byName),
    ],
    meta.boardOrder,
    (item) => item.id,
  );
  const inside = (main?: string) =>
    sorted.filter((item) => item.main === main).map((item) => item.id);
  const shown = (ids: string[]) => ids.flatMap((id) => views.get(id) ?? []);

  const nodes = inside().flatMap((id): BoardNode[] => {
    const main = mains.get(id);
    if (!main) return shown([id]).map((folder) => ({ id, main: null, folder }));
    const all = inside(id);
    const folders = shown(all);
    // Boş ana grup duruyor; süzgecin boşalttığı çizilmiyor.
    const keep = !narrowed && (all.length === 0 || !board.onlyFavorites);
    return folders.length > 0 || keep ? [{ id, main, folders }] : [];
  });
  const order = inside().flatMap((id) => [id, ...inside(id)]);
  const folders = shown(order);
  const seen = new Map<string, number>();
  for (const { label } of folders) seen.set(label, (seen.get(label) ?? 0) + 1);
  for (const folder of folders) {
    if (seen.get(folder.label)! > 1) folder.parent = folder.path.replace(/[\\/][^\\/]*$/, "");
  }
  const recent = folders.flatMap((f) => f.sessions).sort((a, b) => byLastRun(a, b, meta));
  return { nodes, folders, order, recent, matched, hidden };
}

function matches(
  session: AgentSession,
  places: readonly (string | undefined)[],
  meta: AgentMeta,
  needle: string,
): boolean {
  const name = meta.names[agentKey(session)];
  return [name, session.title, session.branch, ...places].some(
    (v) => v && fold(v).includes(needle),
  );
}

function byLastRun(a: AgentSession, b: AgentSession, meta: AgentMeta): number {
  return lastRunAt(b, meta.links) - lastRunAt(a, meta.links) || (a.id < b.id ? -1 : 1);
}

/** Kapalı başlıkta gösterilecek durum: biri bile bekliyorsa bekliyor. */
export function activityOf(sessions: readonly AgentSession[]): AgentSession["activity"] {
  if (sessions.some((s) => s.activity === "waiting")) return "waiting";
  return sessions.some((s) => s.activity === "busy") ? "busy" : null;
}

/** Oturumları klasör sırasını bozmadan klasörlerine toplar ("Grupla"). */
export function groupRecent(
  recent: readonly AgentSession[],
): { key: string; sessions: AgentSession[] }[] {
  const out = new Map<string, AgentSession[]>();
  for (const session of recent) {
    const key = boardKey(session);
    out.set(key, [...(out.get(key) ?? []), session]);
  }
  return [...out].map(([key, sessions]) => ({ key, sessions }));
}

// ------------------------------------------------------------ elle sıralama
//
// Yer, sıra numarasıyla değil KOMŞUNUN kimliğiyle veriliyor: süzgeç açıkken
// görünen sıra kısa, kimlik ise iki listede de aynı.

/** Bırakma yeri: bir öğenin önü, arkası ya da (ana grupta) içi. */
export interface BoardDrop {
  where: "before" | "after" | "into";
  id: string;
}

/** Elle verilen sıraya göre dizer; sırada olmayanlar geldikleri düzende sonda. */
export function inOrder<T>(
  items: readonly T[],
  order: readonly string[],
  idOf: (item: T) => string,
): T[] {
  const at = new Map(order.map((id, index) => [id, index]));
  const rank = (item: T) => at.get(idOf(item)) ?? order.length;
  return [...items].sort((a, b) => rank(a) - rank(b));
}

/** `moved`u, kendi aralarındaki sırayla, `at`in yanına koyar. */
function place(
  order: readonly string[],
  moved: readonly string[],
  at: string,
  after: boolean,
): string[] {
  const next = order.filter((id) => !moved.includes(id));
  next.splice(next.indexOf(at) + (after ? 1 : 0), 0, ...order.filter((id) => moved.includes(id)));
  return next;
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/**
 * Klasörleri ya da bir ana grubu yerleştirir; bir şey değişmiyorsa AYNI belge.
 *
 * Bir klasörün yanına bırakılan klasör onun ana grubuna giriyor. `order`:
 * `Board.order`.
 */
export function placeOnBoard(
  meta: AgentMeta,
  order: readonly string[],
  moved: readonly string[],
  drop: BoardDrop,
): AgentMeta {
  const mains = new Set(meta.mainGroups.map((main) => main.id));
  const mainOf = (key: string) => {
    const main = meta.boardFolders[key]?.main;
    return main && mains.has(main) ? main : "";
  };
  const target = drop.where === "into" ? drop.id : mainOf(drop.id);
  // Ana grup ana gruba girmiyor.
  if (moved.includes(drop.id) || (target && moved.some((id) => mains.has(id)))) return meta;

  const entering = moved.filter((id) => !mains.has(id) && mainOf(id) !== target);
  const going = drop.where === "into" ? entering : moved;
  if (going.length === 0) return meta;

  // Ana grup klasörleriyle tek parça: onunla taşınıyorlar, "arkası" da onların ardı.
  const inside = (id: string) =>
    order.filter((key) => mainOf(key) === id && !going.includes(key));
  const block = going.flatMap((id) => (mains.has(id) ? [id, ...inside(id)] : [id]));
  const next =
    drop.where === "before"
      ? place(order, block, drop.id, false)
      : place(order, block, (mains.has(drop.id) && inside(drop.id).at(-1)) || drop.id, true);
  if (entering.length === 0 && same(next, order)) return meta;

  // İçine bırakmak yer seçmek değil: ada göre dizili panel öyle kalıyor.
  const boardOrder = drop.where === "into" && meta.boardOrder.length === 0 ? [] : next;
  return setBoardFolders({ ...meta, boardOrder }, entering, { main: target });
}

/**
 * Session grubunu alt gruplarıyla başka bir grubun yanına ya da altına koyar.
 *
 * Bir alt grubun yanına bırakılan, onun düzeyine giriyor. `groups`: görünen
 * gruplar, ağaç sırasıyla. Kendi altına bırakmak AYNI belge.
 */
export function placeSessionGroup(
  meta: AgentMeta,
  groups: readonly string[],
  id: string,
  drop: BoardDrop,
): AgentMeta {
  const all = allGroups(meta);
  const moving = groupWithin(all, id);
  if (moving.has(drop.id)) return meta;
  const into = drop.where === "into";
  const above = groupTree(all).find(({ group }) => group.id === drop.id)?.parent ?? null;
  const nested = nestGroup(meta, id, into ? drop.id : above);
  if (into && nested === meta) return meta;

  // "Arkası" hedefin alt gruplarının da ardı; "altı" en son alt grubun ardı.
  const target = groupWithin(all, drop.id);
  const last = groups.filter((other) => target.has(other) && !moving.has(other)).at(-1);
  const before = drop.where === "before";
  const next = place(groups, [...moving], before ? drop.id : (last ?? drop.id), !before);
  if (nested === meta && same(next, groups)) return meta;
  return {
    ...nested,
    groupOrder: [...meta.groupOrder.filter((other) => !groups.includes(other)), ...next],
  };
}

/** Panelde sürüklenen: klasörler, bir ana grup, bir session grubu ya da sessionlar. */
export interface BoardDrag {
  kind: "folder" | "main" | "group" | "session";
  ids: string[];
  /** Session'ın ve session grubunun klasörü: yalnızca onun içinde taşınıyorlar. */
  folder: string | null;
}

/** Bırakmanın sonucu; bir şey değişmiyorsa AYNI belge. */
export function dropOnBoard(
  meta: AgentMeta,
  view: Board,
  { kind, ids, folder }: BoardDrag,
  drop: BoardDrop,
): AgentMeta {
  if (kind === "folder" || kind === "main") return placeOnBoard(meta, view.order, ids, drop);
  const groups = view.folders.find(({ key }) => key === folder)?.groups ?? [];
  const known = groups.map(({ group }) => group.id);
  if (kind === "group") {
    // Klasörün başlığı: üst grubundan çıkarıyor.
    if (!known.includes(drop.id)) return nestGroup(meta, ids[0], null);
    return placeSessionGroup(meta, known, ids[0], drop);
  }
  // Gruptan başka her yer ("Grupsuz", klasörün başlığı) gruptan çıkarıyor.
  const target = known.includes(drop.id) ? drop.id : null;
  return ids.reduce((next, key) => putInGroup(next, key, target), meta);
}

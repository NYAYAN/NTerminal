import type { AgentFolder, AgentSession, AgentTool, Group } from "../types";
import { groupTree } from "./agentMeta";
import type { AgentLink, AgentMeta, GroupNode, SessionGroup } from "./agentMeta";
import { agentKey, type AgentKey } from "./agents";

/**
 * "Sessions" bölümünün kuralları: hangi oturum hangi grupta, hangi sırada.
 *
 * Saf işlevler; depo (`store/useAgents.ts`) ve bileşen bunları çağırıyor.
 */

// ------------------------------------------------------------------ sahiplik

/** Bir N-Terminal grubunun hangi projede olduğunu gösteren klasörler. */
export interface GroupProject {
  id: string;
  folders: { folderKey: string; rootKey: string; weight: number }[];
  /** Kullanıcının seçtiği ana klasörün anahtarı. */
  chosen: string | null;
}

/** Klasörün ne kadar güvenilir bir işaret olduğu. */
const WEIGHT = {
  /** Sekmenin o anki klasörü; `cd` ile değişiyor. */
  tab: 1,
  /** Grupta daha önce oturum çalıştırılmış klasör. */
  linked: 2,
  /** Grup ayarlarındaki varsayılan klasör. */
  configured: 3,
  /** Sessions bölümünde seçilen ana klasör. */
  chosen: 4,
};

export function groupProjects(
  groups: readonly Group[],
  folders: ReadonlyMap<string, AgentFolder>,
  sessions: readonly AgentSession[],
  links: Readonly<Record<AgentKey, AgentLink>>,
  chosen: Readonly<Record<string, string>> = {},
): GroupProject[] {
  const out = new Map<string, GroupProject>();
  const add = (group: string, folderKey: string, rootKey: string | null, weight: number) => {
    if (rootKey) out.get(group)?.folders.push({ folderKey, rootKey, weight });
  };
  for (const group of groups) {
    const main = chosen[group.id];
    out.set(group.id, {
      id: group.id,
      folders: [],
      chosen: (main && folders.get(main)?.folderKey) || null,
    });
    const at = (path: string | null | undefined, weight: number) => {
      const folder = path ? folders.get(path) : undefined;
      if (folder) add(group.id, folder.folderKey, folder.rootKey, weight);
    };
    at(main, WEIGHT.chosen);
    at(group.defaultCwd, WEIGHT.configured);
    for (const tab of group.tabs) at(tab.cwd, WEIGHT.tab);
  }
  for (const session of sessions) {
    const link = links[agentKey(session)];
    if (link) add(link.group, session.folderKey, session.rootKey, WEIGHT.linked);
  }
  return [...out.values()];
}

/**
 * Oturumun ait olduğu N-Terminal grupları.
 *
 * İSTEK: "o projeye bağlı grup altındaki sessionları görmeliyim, sessionlar
 * karışmamalı." Sıra:
 *
 *  1. Oturum bir sekmede çalıştırıldıysa o sekmenin grubu. Tartışmasız: ana
 *     klasörde açılmış bir oturumun projesi yok ama çalıştığı yer belli.
 *  2. Yoksa projesi (git deposunun kökü) grubun klasörleriyle aynı olan grup.
 *     Aynı depoda birden çok grup varsa (tek depoda birkaç uygulama) oturumun
 *     klasörüne EN YAKIN olan; eşitse daha güvenilir işareti, sonra daha çok
 *     sekmesi olan. Bir sekmenin geçici olarak başka projeye `cd` etmesi o
 *     projenin oturumlarını kendi grubundan almıyor.
 *
 *  3. Yoksa ana klasörü (kullanıcının seçimi) oturumun klasörünü içeren grup;
 *     iç içe seçimlerde en yakını. Sekmeleri alt klasörlerdeki ayrı depolarda
 *     olan, aracı ise hepsinin üstünde çalıştırılan proje için. En sonda:
 *     geniş bir seçim başka bir grubun projesini almasın.
 *
 * Hâlâ eşitlerse ikisi de gerçekten aynı projede: ikisinde de görünüyor.
 * Hiçbiri değilse hiçbir grupta görünmüyor.
 */
export function sessionOwners(
  session: Pick<AgentSession, "tool" | "id" | "folderKey" | "rootKey">,
  projects: readonly GroupProject[],
  links: Readonly<Record<AgentKey, AgentLink>>,
): string[] {
  const link = links[agentKey(session)];
  if (link && projects.some((p) => p.id === link.group)) return [link.group];
  let best: number[] = [];
  let owners: string[] = [];
  for (const project of projects) {
    const mine = project.folders.filter((f) => f.rootKey === session.rootKey);
    if (mine.length === 0) continue;
    const scored = mine.map((f) => [sharedDepth(f.folderKey, session.folderKey), f.weight]);
    const score = [...scored.reduce((a, b) => (compare(a, b) >= 0 ? a : b)), mine.length];
    const order = owners.length === 0 ? 1 : compare(score, best);
    if (order > 0) {
      best = score;
      owners = [project.id];
    } else if (order === 0) {
      owners.push(project.id);
    }
  }
  return owners.length > 0 ? owners : chosenOwners(session.folderKey, projects);
}

function chosenOwners(folderKey: string, projects: readonly GroupProject[]): string[] {
  const holding = projects.filter((p) => p.chosen !== null && contains(p.chosen, folderKey));
  const nearest = Math.max(...holding.map((p) => p.chosen!.length));
  return holding.filter((p) => p.chosen!.length === nearest).map((p) => p.id);
}

/** Klasörün kendisi ya da altı; adı benzeyen komşusu (`app`, `app-eski`) değil. */
function contains(parent: string, child: string): boolean {
  return child === parent || child.startsWith(parent.endsWith("/") ? parent : `${parent}/`);
}

function compare(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** İki yolun ortak üst klasör sayısı. */
function sharedDepth(a: string, b: string): number {
  const left = a.split("/");
  const right = b.split("/");
  let depth = 0;
  while (depth < left.length && depth < right.length && left[depth] === right[depth]) depth += 1;
  return depth;
}

/**
 * Bir gruba ait oturumlar, EN YENİ AÇILAN ÜSTTE.
 *
 * İSTEK: "sıralama her zaman en son session en üstte olmalı, yerleri
 * değişmemeli." Sıra açılış zamanından: bir oturumu sürdürmek ya da ona ad
 * vermek yerini değiştirmiyor.
 */
export function sessionsOfGroup(
  groupId: string,
  sessions: readonly AgentSession[],
  projects: readonly GroupProject[],
  links: Readonly<Record<AgentKey, AgentLink>>,
): AgentSession[] {
  // Bağı olmayan oturumun sahibi yalnızca klasörüne bağlı: yüzlerce oturum
  // birkaç klasörde, sonuç klasör başına bir kez hesaplanıyor.
  const byFolder = new Map<string, boolean>();
  return sessions
    .filter((session) => {
      if (links[agentKey(session)]) return sessionOwners(session, projects, links).includes(groupId);
      const known = byFolder.get(session.folderKey);
      if (known !== undefined) return known;
      const mine = sessionOwners(session, projects, links).includes(groupId);
      byFolder.set(session.folderKey, mine);
      return mine;
    })
    .sort(newestFirst);
}

function newestFirst(a: AgentSession, b: AgentSession): number {
  return b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1);
}

// --------------------------------------------------------------- görünürlük

/**
 * Masaüstü uygulamasında ya da IDE'de açılmış oturumlar varsayılan olarak
 * gizli: aynı klasöre yazıyorlar ve sayıları terminaldekileri bastırıyor.
 * N-Terminal'de bir kez çalıştırılmış olan her zaman görünüyor.
 */
export function isHiddenAppSession(session: AgentSession, meta: AgentMeta): boolean {
  return session.origin === "app" && !meta.showApp && !meta.links[agentKey(session)];
}

/** Bölümün göstereceği araç: grupta son kullanılan, yoksa en yeni oturumunki. */
export function shownTool(
  groupId: string,
  meta: AgentMeta,
  mine: readonly AgentSession[],
): AgentTool | null {
  return meta.tools[groupId] ?? mine[0]?.tool ?? null;
}

/** Gruptaki araçlar ve görünen oturum sayıları; seçili araç sıfır da olsa var. */
export function toolCounts(
  mine: readonly AgentSession[],
  selected: AgentTool | null,
): { tool: AgentTool; count: number }[] {
  const counts = new Map<AgentTool, number>();
  if (selected) counts.set(selected, 0);
  for (const session of mine) counts.set(session.tool, (counts.get(session.tool) ?? 0) + 1);
  return [...counts]
    .map(([tool, count]) => ({ tool, count }))
    .sort((a, b) => (a.tool < b.tool ? -1 : 1));
}

// ------------------------------------------------------------------- bölmeler

/** İlk bakışta görünen "son çalıştırılan" sayısı ve her "Daha fazla"nın eklediği. */
export const RECENT_COUNT = 5;
export const RECENT_STEP = 10;

/**
 * Son çalıştırılanlar, en son çalıştırılan üstte.
 *
 * Şu an bir sekmede açık olanlar önde, açılış sırasıyla: çalışan iki oturum
 * her mesajda yer değiştirmesin. Ötekilerde son kullanım, N-Terminal'de
 * başlatıldığı an ile aracın yazdığı son mesajın geç olanı.
 */
export function recentSessions(
  mine: readonly AgentSession[],
  links: Readonly<Record<AgentKey, AgentLink>>,
  running: ReadonlyMap<AgentKey, number>,
): AgentSession[] {
  const rank = (session: AgentSession): [number, number] => {
    const since = running.get(agentKey(session));
    if (since !== undefined) return [1, since];
    return [0, lastRunAt(session, links)];
  };
  return mine
    .map((session) => ({ session, rank: rank(session) }))
    .sort((a, b) => -compare(a.rank, b.rank) || newestFirst(a.session, b.session))
    .map((item) => item.session);
}

export function lastRunAt(
  session: AgentSession,
  links: Readonly<Record<AgentKey, AgentLink>>,
): number {
  return Math.max(links[agentKey(session)]?.at ?? 0, session.updatedAt);
}

export interface GroupSection extends GroupNode {
  /** Doğrudan bu gruptakiler. */
  sessions: AgentSession[];
  /** Alt gruplarındakilerle birlikte: başlıktaki sayı ve durum. */
  all: AgentSession[];
}

export interface SessionSections {
  /** Ağaç sırasıyla (`groupTree`). */
  groups: GroupSection[];
  ungrouped: AgentSession[];
}

/** Oturumları kullanıcının gruplarına dağıtır; sıra her grupta aynı kural. */
export function splitByGroup(
  mine: readonly AgentSession[],
  groups: readonly SessionGroup[],
  members: Readonly<Record<AgentKey, string>>,
): SessionSections {
  const buckets = new Map<string, AgentSession[]>(groups.map((g) => [g.id, []]));
  const ungrouped: AgentSession[] = [];
  for (const session of mine) {
    // Listede olmayan bir gruba üyelik: kaybolmuyor, gruplanmamışlarda.
    const bucket = buckets.get(members[agentKey(session)] ?? "");
    (bucket ?? ungrouped).push(session);
  }
  const out = groupTree(groups).map((node): GroupSection => {
    const sessions = buckets.get(node.group.id) ?? [];
    return { ...node, sessions, all: sessions };
  });
  // Alttan yukarı: alt grubun toplamı üstüne eklenirken kendisi tamamlanmış oluyor.
  const byId = new Map(out.map((section) => [section.group.id, section]));
  for (const section of [...out].reverse()) {
    const above = byId.get(section.parent ?? "");
    if (above) above.all = [...section.all, ...above.all];
  }
  return { groups: out, ungrouped };
}

// ----------------------------------------------------------- çalışan oturum

/** Bir sekmede açık AI aracı. */
export interface AgentRun {
  tabId: string;
  /** Sekmenin N-Terminal grubu; sekme kapandıktan sonra da gerekli. */
  groupId: string;
  tool: AgentTool;
  /** Araç ya da (araç içinde değiştirildiyse) oturum ne zamandır açık. */
  since: number;
  /** Açık oturum; henüz bilinmiyorsa null. */
  sessionId: string | null;
  /** Kimliği aracın kendisi bildirdi (süreç kaydı): tahminle değiştirilmiyor. */
  exact: boolean;
  /** Komut var olan bir oturumu sürdürüyor (`codex resume --last`). */
  resumes: boolean;
  /** Aracın çalıştığı klasörün anahtarı; ilk yoklamaya kadar null. */
  folderKey: string | null;
}

/** Aracın açılışı ile kaydın zamanı ayrı saatlerden: pay (ms). */
const CLOCK_SLACK = 5000;

/**
 * Açık oturumunu bildirmeyen araçların (Codex, Gemini, Qwen) oturumunu bulur.
 *
 * Aynı araç, aynı klasör; oturum araç açıldıktan sonra açılmış (ya da
 * sürdürülüyorsa sonra yazılmış) ve başka bir sekmede açık değil. En son
 * açılan sekmeden başlanıyor: aynı klasörde iki Codex sekmesi varken yeni
 * kayıt yeni sekmenin.
 *
 * Oturumu belli olan sekme, sonradan açılmış bir kayda geçiyor (`/new`) ama
 * yalnızca o klasördeki tek sekmeyse: ikisinden hangisinde yazıldığı
 * kayıttan anlaşılmıyor, yanlış sekmeyi göstermektense eskisi kalıyor.
 */
export function matchRuns(
  runs: readonly AgentRun[],
  sessions: readonly AgentSession[],
): Map<AgentRun, string> {
  const taken = new Set(
    runs.filter((r) => r.sessionId).map((r) => agentKey({ tool: r.tool, id: r.sessionId! })),
  );
  const out = new Map<AgentRun, string>();
  const open = runs
    .filter((r) => !r.exact && r.folderKey)
    .sort((a, b) => Number(!!a.sessionId) - Number(!!b.sessionId) || b.since - a.since);
  for (const run of open) {
    const here = (x: { tool: AgentTool; folderKey: string | null }) =>
      x.tool === run.tool && x.folderKey === run.folderKey;
    if (run.sessionId && open.filter(here).length > 1) continue;
    const current = sessions.find((s) => s.tool === run.tool && s.id === run.sessionId);
    // İşe bağlı sekme: kimliğini bildirmiyor ama başka bir session'a da geçmiyor.
    if (current?.origin === "background") continue;
    const found = sessions
      .filter((s) => {
        // Sekmede açılan oturumu araç terminal oturumu olarak yazıyor.
        if (!here(s) || s.origin !== "terminal" || taken.has(agentKey(s))) return false;
        const fresh = s.createdAt >= run.since - CLOCK_SLACK;
        if (run.sessionId) return fresh && !!current && s.createdAt > current.createdAt;
        return fresh || (run.resumes && s.updatedAt >= run.since);
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (!found) continue;
    taken.add(agentKey(found));
    out.set(run, found.id);
  }
  return out;
}

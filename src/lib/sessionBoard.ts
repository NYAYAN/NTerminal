import type { AgentSession } from "../types";
import type { AgentMeta, BoardFolder, SessionGroup } from "./agentMeta";
import { agentKey } from "./agents";
import { lastRunAt, splitByGroup } from "./agentSessions";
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

export interface BoardFolderView {
  key: string;
  label: string;
  path: string;
  /** Aynı adlı başka klasör varsa ayırt eden üst yol. */
  parent: string | null;
  prefs: BoardFolder;
  /** En son çalıştırılan üstte. */
  sessions: AgentSession[];
  groups: { group: SessionGroup; sessions: AgentSession[] }[];
  ungrouped: AgentSession[];
}

export interface Board {
  /** Ada göre: çalışan oturum klasörünü yerinden oynatmıyor. */
  folders: BoardFolderView[];
  /** Görünen klasörlerin bütün oturumları, en son çalıştırılan üstte. */
  recent: AgentSession[];
  /** Kullanıcının gizlediği ve şu an çizilmeyen klasör sayısı. */
  hidden: number;
}

export function buildBoard(
  sessions: readonly AgentSession[],
  meta: AgentMeta,
  query: string,
): Board {
  const { board } = meta;
  const needle = fold(query.trim());
  const byFolder = new Map<string, AgentSession[]>();
  for (const session of sessions) {
    // Sekmede çalıştırılmış oturum masaüstünden açılmış olsa da kalıyor.
    if (board.hideApp && session.origin === "app" && !meta.links[agentKey(session)]) continue;
    const key = boardKey(session);
    const list = byFolder.get(key);
    if (list) list.push(session);
    else byFolder.set(key, [session]);
  }

  const every = Object.values(meta.groups).flat();
  const folders: BoardFolderView[] = [];
  let hidden = 0;
  for (const [key, all] of byFolder) {
    const prefs = meta.boardFolders[key] ?? {};
    if (board.onlyFavorites && !prefs.favorite) continue;
    if (prefs.hidden && !board.showHidden) {
      hidden += 1;
      continue;
    }
    const path = mainFolder(all[0].root ?? all[0].cwd);
    const label = prefs.name ?? (baseName(path) || path);
    const mine = all
      .filter((session) => !needle || matches(session, label, meta, needle))
      .sort((a, b) => byLastRun(a, b, meta));
    if (mine.length === 0) continue;
    const split = splitByGroup(mine, every, meta.members);
    folders.push({
      key,
      label,
      path,
      parent: null,
      prefs,
      sessions: mine,
      groups: split.groups.filter(
        ({ group, sessions }) => sessions.length > 0 || (!needle && group.folder === key),
      ),
      ungrouped: split.ungrouped,
    });
  }
  folders.sort((a, b) => a.label.localeCompare(b.label, "tr") || (a.key < b.key ? -1 : 1));
  const seen = new Map<string, number>();
  for (const { label } of folders) seen.set(label, (seen.get(label) ?? 0) + 1);
  for (const folder of folders) {
    if (seen.get(folder.label)! > 1) folder.parent = folder.path.replace(/[\\/][^\\/]*$/, "");
  }
  const recent = folders.flatMap((f) => f.sessions).sort((a, b) => byLastRun(a, b, meta));
  return { folders, recent, hidden };
}

function matches(session: AgentSession, label: string, meta: AgentMeta, needle: string): boolean {
  const name = meta.names[agentKey(session)];
  return [name, session.title, session.branch, label].some((v) => v && fold(v).includes(needle));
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

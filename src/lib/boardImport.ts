import type { AgentSession } from "../types";
import {
  addSessionGroup,
  putInGroup,
  setBoardFolders,
  type AgentMeta,
  type BoardFolder,
} from "./agentMeta";
import { agentKey } from "./agents";
import { boardKey } from "./sessionBoard";

/**
 * SessionBoard uygulamasında yapılmış gruplar, "Tüm sessionlar" paneline.
 *
 * İSTEK: "Claude Session Board uygulamasında yapılan grupları da içe aktar gibi
 * bir şey". Var olan hiçbir şey silinmiyor ve değişmiyor: burada zaten grupta
 * olan session yerinde kalıyor. İkinci kez aktarmak kopya üretmiyor.
 */

/** Rust'ın okuduğu kayıt (`agents::BoardImport`). */
export interface BoardImport {
  state: unknown;
  /** Claude uygulamasının oturum kimliği → konuşmanın kimliği. */
  ids: Record<string, string>;
}

export interface BoardImportResult {
  meta: AgentMeta;
  /** Yeni açılan session grubu. */
  groups: number;
  /** Gruba konan session. */
  sessions: number;
  /** Favori, gizli ya da adı gelen klasör. */
  folders: number;
  /** Bu bilgisayarda kaydı olmayan session. */
  missing: number;
}

type Row = Record<string, unknown>;

export function importBoard(
  meta: AgentMeta,
  { state, ids }: BoardImport,
  sessions: readonly AgentSession[],
  /** Bir oturumun session gruplarının anahtarı: N-Terminal grubu ya da klasörü. */
  ownerOf: (session: AgentSession) => string,
): BoardImportResult {
  const byKey = new Map(sessions.map((session) => [agentKey(session), session]));
  // SessionBoard klasörü çalışma klasöründen tanıyor, biz projesinden.
  const byFolder = new Map<string, AgentSession>();
  for (const session of sessions) byFolder.set(slug(session.folderKey), session);
  for (const session of sessions) byFolder.set(slug(boardKey(session)), session);

  const out: BoardImportResult = { meta, groups: 0, sessions: 0, folders: 0, missing: 0 };
  /** SessionBoard'daki grup → buradaki. */
  const targets = new Map<string, string>();

  for (const [path, raw] of Object.entries(record(record(state).workspaces))) {
    const sample = byFolder.get(slug(path));
    const workspace = record(raw);
    const groups = (Array.isArray(workspace.groups) ? workspace.groups : [])
      .map(record)
      .filter((group) => text(group.id) && text(group.name));
    if (!sample) continue;
    const folder = boardKey(sample);
    const owner = ownerOf(sample);

    for (const group of groups) {
      const parent = groups.find((other) => other.id === group.parent && other !== group);
      const name = [parent, group].flatMap((g) => (g ? [text(g.name)] : [])).join(" / ");
      const id = `sb-${text(group.id)}`;
      // Ad da bakılıyor: aynı grubu burada elle açmış olabilir.
      const known =
        Object.values(out.meta.groups)
          .flat()
          .find((g) => g.id === id) ??
        out.meta.groups[owner]?.find((g) => g.name === name && (g.folder ?? folder) === folder);
      targets.set(text(group.id), known?.id ?? id);
      if (known) continue;
      const added = { id, name, collapsed: group.collapsed === true, folder };
      out.meta = addSessionGroup(out.meta, owner, added);
      out.groups += 1;
    }

    // Alt klasörün "gizli"si bütün projeyi gizlemesin: yalnızca projenin kendisi.
    if (slug(folder) !== slug(path)) continue;
    const mine = out.meta.boardFolders[folder] ?? {};
    const patch: BoardFolder = {};
    if (workspace.favorite === true && !mine.favorite) patch.favorite = true;
    if (workspace.hidden === true && !mine.hidden) patch.hidden = true;
    if (text(workspace.name) && !mine.name) patch.name = text(workspace.name);
    if (Object.keys(patch).length === 0) continue;
    out.meta = setBoardFolders(out.meta, [folder], patch);
    out.folders += 1;
  }

  const existing = new Set(Object.values(meta.groups).flatMap((list) => list.map((g) => g.id)));
  const known = new Set(
    Object.values(record(record(state).workspaces)).flatMap((raw) => {
      const { groups } = record(raw);
      return Array.isArray(groups) ? groups.map((group) => text(record(group).id)) : [];
    }),
  );
  for (const [id, group] of Object.entries(record(record(state).assignments))) {
    // Silinmiş bir gruptan kalan atama: SessionBoard da grupsuz gösteriyor.
    if (!known.has(text(group))) continue;
    const key = agentKey({ tool: "claude", id: ids[id] ?? "" });
    const target = targets.get(text(group));
    if (!target || !byKey.has(key)) {
      out.missing += 1;
      continue;
    }
    if (existing.has(meta.members[key] ?? "")) continue;
    out.meta = putInGroup(out.meta, key, target);
    out.sessions += 1;
  }
  return out;
}

/** İki uygulamanın klasör anahtarı: biri `c:\x`, öteki `c:/x`. */
function slug(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function record(value: unknown): Row {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Row) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

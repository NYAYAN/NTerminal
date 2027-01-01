import { memo, useMemo, useState } from "react";

import {
  addSessionGroup,
  addSubgroup,
  nestGroup,
  putInGroup,
  removeSessionGroup,
  renameSession,
  setFolder,
  setTool,
  togglePart,
  updateSessionGroup,
  type AgentMeta,
  type SessionGroup,
} from "../lib/agentMeta";
import { AGENT_TOOLS, agentKey, copyCommands, type AgentKey } from "../lib/agents";
import {
  groupProjects,
  isHiddenAppSession,
  lastRunAt,
  RECENT_COUNT,
  RECENT_STEP,
  recentSessions,
  sessionsOfGroup,
  shownTool,
  splitByGroup,
  toolCounts,
  type GroupSection,
} from "../lib/agentSessions";
import { baseName, formatAgo, formatShortAgo } from "../lib/format";
import { tp, useT } from "../lib/i18n";
import { deleteGroupMessage, groupLabel } from "../lib/labels";
import { pickFolder } from "../lib/pickFolder";
import { placeSessionGroup, sectionGroups, type BoardDrop } from "../lib/sessionBoard";
import { readableAccent } from "../lib/themes";
import { useAgents } from "../store/useAgents";
import { giveJob } from "../store/useJobs";
import { newId, useStore } from "../store/useStore";
import type { AgentSession, Group } from "../types";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import { GroupColorPicker } from "./GroupColorPicker";
import {
  ChevronIcon,
  CopyIcon,
  FolderIcon,
  OpenAppIcon,
  PencilIcon,
  PlusIcon,
  SessionsIcon,
} from "./Icons";
import {
  copyCommand,
  copyLabel,
  JobMark,
  nestMenu,
  openElsewhere,
  RenameInput,
  sessionMenu,
  sessionTooltip,
  ToolMark,
  useMinuteTick,
} from "./sessionShared";
import { groupDropAt } from "./useBoardDrag";
import { useCompact } from "./useCompact";

/** Uzun listede bir seferde çizilen satır; Codex kayıtlarını hiç silmiyor. */
const LIST_STEP = 100;

/** Başlık, araçlar ve iki satır. Daha kısası için bölüm kapatılıyor. */
const MIN_HEIGHT = 120;

/**
 * "Sessions": etkin grubun projesindeki AI oturumları, sekmelerin altında.
 *
 * İSTEK: "Sekmeler altına (en alta) sessions diye bir bölüm ekleyelim …
 * üstte bölme olsun, bu bölmede son çalıştırılan 5 session gelsin … burada
 * grup oluşturup sessionları gruplarda toplayabilmeliyim … isimlerini de
 * değiştirebilmeliyim … proje bazlı gösterilmeli."
 *
 * Kurallar (hangi oturum hangi grupta, hangi sırada) `lib/agentSessions.ts`te;
 * burada yalnızca çizim. Hiçbir AI aracı kullanılmamış makinede bölüm yok.
 *
 * Bütün projelerinkini açan simge başlıkta. İSTEK: "tüm sessionları göster
 * iconu aslında sessions yazan yerin yanında olması gerekiyor."
 */
export const AgentSessions = memo(function AgentSessions({ showGroup }: { showGroup: boolean }) {
  const groupId = useStore((s) => currentGroup(s.groups, s.activeGroupId)?.id);
  const used = useAgents((s) => !!s.scan?.tools.length || Object.keys(s.runs).length > 0);
  if (!used || !groupId) return null;
  // `key`: başka gruba geçince "Daha fazla" ve yarım kalan adlandırma kapansın.
  return <GroupSessions key={groupId} groupId={groupId} showGroup={showGroup} />;
});

function currentGroup(groups: Group[], activeId: string | null): Group | undefined {
  return groups.find((group) => group.id === activeId) ?? groups[0];
}

/**
 * Grupların klasörleri, tek metin olarak. Sekme başlığı saniyede birkaç kez
 * değişebiliyor (Claude'un dönen simgesi) ve listeyi ilgilendirmiyor: liste
 * `groups`a değil buna bakıyor.
 */
function folderSignature(groups: Group[]): string {
  return JSON.stringify(groups.map((g) => [g.id, g.defaultCwd, ...g.tabs.map((tab) => tab.cwd)]));
}

/** Satırın listedeki kimliği: aynı oturum iki bölmede birden durabiliyor. */
type RowId = string;

function GroupSessions({ groupId, showGroup }: { groupId: string; showGroup: boolean }) {
  const t = useT();
  const scan = useAgents((s) => s.scan);
  const meta = useAgents((s) => s.meta);
  const runs = useAgents((s) => s.runs);
  const apps = useAgents((s) => s.apps);
  const { changeMeta, open, openInApp, refresh, remove, start } = useAgents.getState();
  const folders = useStore((s) => folderSignature(s.groups));
  const themeId = useStore((s) => s.settings.appearance.theme);
  const compact = useCompact();
  const boardOpen = useStore((s) => s.ui.column === "sessions");
  const groupName = useStore((s) => {
    const group = s.groups.find((g) => g.id === groupId);
    return group ? groupLabel(group) : "";
  });

  const [recentCount, setRecentCount] = useState(RECENT_COUNT);
  const [listCount, setListCount] = useState(LIST_STEP);
  /** Adı değiştirilen satır (`RowId`) ya da session grubu (kimliği). */
  const [editing, setEditing] = useState<string | null>(null);
  /** Rengi seçilen session grubu. */
  const [colorFor, setColorFor] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ kind: "session" | "group"; id: string } | null>(null);
  /** `id` boşsa gruplanmamışlar. */
  const [drop, setDrop] = useState<BoardDrop | null>(null);
  const menu = useContextMenu();
  useMinuteTick();

  const [all, projects] = useMemo(() => {
    const sessions = scan?.sessions ?? [];
    const known = new Map((scan?.folders ?? []).map((folder) => [folder.path, folder]));
    const projects = groupProjects(useStore.getState().groups, known, sessions, meta.links, meta.folders);
    return [sessionsOfGroup(groupId, sessions, projects, meta.links), projects];
    // `folders`: `groups`un listeyi ilgilendiren kısmı (bkz. `folderSignature`).
  }, [scan, meta.links, meta.folders, folders, groupId]);

  const running = new Map<AgentKey, number>();
  for (const run of Object.values(runs)) {
    if (run.sessionId) running.set(agentKey({ tool: run.tool, id: run.sessionId }), run.since);
  }

  const shown = all.filter((session) => !isHiddenAppSession(session, meta));
  const tool = shownTool(groupId, meta, shown);
  const list = shown.filter((session) => session.tool === tool);
  const hidden = all.filter(
    (session) => (!tool || session.tool === tool) && isHiddenAppSession(session, meta),
  ).length;
  const tools = toolCounts(shown, tool);
  const recent = recentSessions(list, meta.links, running);
  const sessionGroups = useMemo(
    () => sectionGroups(groupId, all, scan?.sessions ?? [], projects, meta),
    [groupId, all, scan, projects, meta],
  );
  const { groups, ungrouped } = splitByGroup(list, sessionGroups, meta.members);
  // Grup birden çok projeye yayılıyorsa satırda projenin adı da yazıyor.
  const mixed = new Set(list.map((session) => session.rootKey)).size > 1;
  const recentOpen = !meta.recentClosed.includes(groupId);
  const looseOpen = !meta.looseClosed.includes(groupId);

  // ---------------------------------------------------------------- eylemler

  const addGroup = (member?: AgentKey) => {
    const group = { id: newId("sgr"), name: t("group.newName", { n: sessionGroups.length + 1 }) };
    changeMeta((m) => {
      const next = addSessionGroup(m, groupId, { ...group, collapsed: false });
      return { ...(member ? putInGroup(next, member, group.id) : next), open: true };
    });
    setEditing(group.id);
  };

  const addKid = ({ group }: GroupSection) => {
    const id = newId("sgr");
    const kids = groups.filter((other) => other.parent === group.id).length;
    changeMeta((m) => addSubgroup(m, group.id, { id, name: t("group.newName", { n: kids + 1 }) }));
    setEditing(id);
  };

  const mainFolder = meta.folders[groupId] ?? null;
  const folderLabel = mainFolder
    ? t("agents.folderChosen", { path: mainFolder })
    : t("agents.pickFolder");

  const chooseFolder = async () => {
    const group = useStore.getState().groups.find((g) => g.id === groupId);
    const tab = group?.tabs.find((item) => item.id === group.activeTabId);
    try {
      const path = await pickFolder(t, mainFolder ?? group?.defaultCwd ?? tab?.cwd ?? null);
      if (!path) return;
      changeMeta((m) => ({ ...setFolder(m, groupId, path), open: true }));
      // Klasörün anahtarını arka uç veriyor.
      await refresh();
    } catch {
      useStore.getState().toast(t("agents.pickFailed"), "err");
    }
  };

  const deleteGroup = async (group: SessionGroup) => {
    const ok = await useStore.getState().askConfirm({
      title: t("agents.deleteGroupTitle"),
      message: deleteGroupMessage(meta, group),
      confirmLabel: t("confirm.delete"),
      danger: true,
    });
    if (ok) changeMeta((m) => removeSessionGroup(m, group.id));
  };

  const copy = (command: string) => copyCommand(t, command);

  // ------------------------------------------------------------------ menüler

  const sectionMenu = (): MenuEntry[] => [
    ...(tool
      ? [
          {
            kind: "item" as const,
            label: t("agents.newSession", { tool: AGENT_TOOLS[tool].name }),
            run: () => start(tool, groupId),
          },
        ]
      : []),
    { kind: "item", label: t("agents.newGroup"), run: () => addGroup() },
    { kind: "separator" },
    { kind: "item", label: t("agents.pickFolder"), run: () => void chooseFolder() },
    ...(mainFolder
      ? [
          {
            kind: "item" as const,
            label: t("agents.clearFolder"),
            run: () => changeMeta((m) => setFolder(m, groupId, null)),
          },
        ]
      : []),
    { kind: "separator" },
    {
      kind: "check",
      label: t("agents.showRecent"),
      checked: meta.showRecent,
      run: () => changeMeta((m) => ({ ...m, showRecent: !m.showRecent })),
    },
    {
      kind: "check",
      label: t("agents.showApp"),
      checked: meta.showApp,
      run: () => changeMeta((m) => ({ ...m, showApp: !m.showApp })),
    },
  ];

  const groupMenu = (section: GroupSection): MenuEntry[] => {
    const { group } = section;
    return [
      { kind: "item", label: t("menu.rename"), run: () => setEditing(group.id) },
      { kind: "item", label: t("group.changeColor"), run: () => setColorFor(group.id) },
      { kind: "item", label: t("agents.addSubgroup"), run: () => addKid(section) },
      ...nestMenu(t, sessionGroups, group.id, (id) =>
        changeMeta((m) => nestGroup(m, group.id, id)),
      ),
      { kind: "separator" },
      { kind: "item", label: t("group.delete"), danger: true, run: () => void deleteGroup(group) },
    ];
  };

  const menuOf = (session: AgentSession, rowId: RowId): MenuEntry[] => {
    const key = agentKey(session);
    return sessionMenu(t, session, {
      here: running.has(key),
      hasApp: apps.includes(session.tool),
      renamed: !!meta.names[key],
      groups: sessionGroups,
      within: [meta.members[key] ?? null],
      open: () => void open(session, groupId),
      openInApp: () => void openInApp(session),
      giveJob: () => giveJob(session, groupId),
      rename: () => setEditing(rowId),
      resetName: () => changeMeta((m) => renameSession(m, key, "")),
      remove: () => void remove([session]),
      move: (id) => changeMeta((m) => putInGroup(m, key, id)),
      moveToNew: () => addGroup(key),
    });
  };

  // ----------------------------------------------------------- sürükle-bırak

  const endDrag = () => {
    setDrag(null);
    setDrop(null);
  };

  const applyDrop = (m: AgentMeta) => {
    if (!drag || !drop) return m;
    if (drag.kind === "session") return putInGroup(m, drag.id, drop.id || null);
    if (!drop.id) return nestGroup(m, drag.id, null);
    return placeSessionGroup(m, sessionGroups.map(({ id }) => id), drag.id, drop);
  };
  // Bırakınca bir şey değişmeyecekse işaret yok; "Tüm sessionlar"daki gibi.
  const mark = applyDrop(meta) === meta ? null : drop;

  /**
   * Bir session grubu (boş kimlik: gruplanmamışlar) bırakma hedefi olarak. Alt
   * grup üstünün içinde duruyor: olay ona çıkmıyor.
   */
  const dropTarget = (id: string) => ({
    "data-into": mark?.id === id && mark.where === "into" ? "" : undefined,
    "data-drop": mark?.id === id && mark.where !== "into" ? mark.where : undefined,
    onDragOver: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      const where = drag.kind === "group" && id ? groupDropAt(e) : "into";
      setDrop((old) => (old?.id === id && old.where === where ? old : { where, id }));
    },
    onDrop: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      if (mark) changeMeta(applyDrop);
      endDrag();
    },
  });

  // ------------------------------------------------------------------ çizim

  const row = (session: AgentSession, section: string, at: number) => {
    const key = agentKey(session);
    const rowId = `${section}/${key}`;
    const [command] = copyCommands(session);
    return (
      <SessionRow
        key={rowId}
        session={session}
        name={meta.names[key] ?? null}
        at={at}
        lastRun={lastRunAt(session, meta.links)}
        place={mixed ? baseName(session.root ?? session.cwd) : null}
        running={running.has(key)}
        dragging={drag?.id === key}
        editing={editing === rowId}
        onOpen={() => void open(session, groupId)}
        onOpenApp={apps.includes(session.tool) ? () => void openInApp(session) : null}
        copy={command ? { label: copyLabel(t, command), run: () => copy(command) } : null}
        onEdit={() => setEditing(rowId)}
        onRename={(name) => {
          setEditing(null);
          if (name !== null) changeMeta((m) => renameSession(m, key, name));
        }}
        onMenu={(e) => menu.open(e, menuOf(session, rowId))}
        onDragStart={() => setDrag({ kind: "session", id: key })}
      />
    );
  };

  /** Katlanan bir bölmenin başlığı; satırın tamamı düğme. */
  const partToggle = (
    name: string,
    isOpen: boolean,
    toggle: () => void,
    { count, color }: { count?: number; color?: string } = {},
  ) => (
    <button
      type="button"
      className="agents-toggle"
      aria-expanded={isOpen}
      style={{ ["--ink" as string]: readableAccent(color, themeId) }}
      onClick={toggle}
    >
      <ChevronIcon open={isOpen} size={11} />
      <span className="agents-group-name">{name}</span>
      {count !== undefined && <span className="agents-count">{count}</span>}
    </button>
  );

  const more = (key: "agents.more" | "agents.less", run: () => void) => (
    <button type="button" className="agents-link" onClick={run}>
      {t(key)}
    </button>
  );

  /** Session grubu, alt gruplarıyla. */
  const groupView = (section: GroupSection): React.ReactNode => {
    const { group, sessions } = section;
    const kids = groups.filter((other) => other.parent === group.id);
    return (
      <div
        className={`agents-part agents-group${drag?.id === group.id ? " dragging" : ""}`}
        key={group.id}
        {...dropTarget(group.id)}
      >
        <div
          className="agents-group-head"
          // Ad yazarken sürükleme kapalı: metin seçmek grubu taşımasın.
          draggable={editing !== group.id}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", group.name);
            setDrag({ kind: "group", id: group.id });
          }}
          onContextMenu={(e) => menu.open(e, groupMenu(section))}
        >
          {editing === group.id ? (
            <RenameInput
              initial={group.name}
              placeholder={t("group.namePlaceholder")}
              onDone={(name) => {
                setEditing(null);
                // Boş ad yok sayılıyor: grup adsız kalmıyor.
                if (name) changeMeta((m) => updateSessionGroup(m, group.id, { name }));
              }}
            />
          ) : (
            partToggle(
              group.name,
              !group.collapsed,
              () =>
                changeMeta((m) => updateSessionGroup(m, group.id, { collapsed: !group.collapsed })),
              { count: section.all.length, color: group.color },
            )
          )}
          <button
            type="button"
            className="icon-btn"
            title={t("group.menuTitle")}
            aria-label={t("group.menuTitle")}
            onClick={(e) => menu.open(e, groupMenu(section))}
          >
            ⋯
          </button>
        </div>
        {colorFor === group.id && (
          <GroupColorPicker
            color={group.color ?? null}
            onChange={(color) =>
              changeMeta((m) => updateSessionGroup(m, group.id, { color: color ?? undefined }))
            }
            onClose={() => setColorFor(null)}
          />
        )}
        {!group.collapsed && kids.map(groupView)}
        {!group.collapsed &&
          (sessions.length > 0
            ? sessions.map((session) => row(session, group.id, session.createdAt))
            : kids.length === 0 && <p className="agents-hint">{t("agents.groupEmpty")}</p>)}
      </div>
    );
  };

  const height = meta.open ? meta.height : null;
  /** Sıkı'da + yeni session; öbür tasarımlarda (ve araç yokken) yeni grup. */
  const starts = compact ? tool : null;
  const plusLabel = starts
    ? t("agents.newSession", { tool: AGENT_TOOLS[starts].name })
    : t("agents.newGroup");

  return (
    <section
      className={`agents${meta.open ? "" : " collapsed"}${height ? " sized" : ""}`}
      style={height ? { height } : undefined}
      aria-label={t("agents.heading")}
      onContextMenu={(e) => menu.open(e, sectionMenu())}
    >
      {meta.open && (
        <div
          className="agents-resize"
          onMouseDown={(e) => startResize(e, (next) => changeMeta((m) => ({ ...m, height: next })))}
        />
      )}
      <header className="agents-head">
        <button
          type="button"
          className="agents-toggle"
          aria-expanded={meta.open}
          onClick={() => changeMeta((m) => ({ ...m, open: !m.open }))}
        >
          <ChevronIcon open={meta.open} size={12} />
          <span className="agents-title">{t("agents.heading")}</span>
          {showGroup && <span className="agents-project">{groupName}</span>}
        </button>
        <button
          type="button"
          className={boardOpen ? "icon-btn on" : "icon-btn"}
          title={t("board.title")}
          aria-label={t("board.title")}
          aria-pressed={boardOpen}
          onClick={() => useStore.getState().toggleColumn("sessions")}
        >
          <SessionsIcon size={13} />
        </button>
        {/* Sıkı'da klasör ⋯ menüsünde; + yeni session açıyor, çünkü sık yapılan o. */}
        {!compact && (
          <button
            type="button"
            className="icon-btn"
            title={folderLabel}
            aria-label={folderLabel}
            onClick={() => void chooseFolder()}
          >
            <FolderIcon size={13} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          title={plusLabel}
          aria-label={plusLabel}
          onClick={() => (starts ? start(starts, groupId) : addGroup())}
        >
          <PlusIcon size={13} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("agents.menuTitle")}
          aria-label={t("agents.menuTitle")}
          onClick={(e) => menu.open(e, sectionMenu())}
        >
          ⋯
        </button>
      </header>

      {meta.open && tools.length > 0 && (
        <div className="agents-tools" role="group" aria-label={t("agents.toolsLabel")}>
          {tools.map((item) => (
            <button
              key={item.tool}
              type="button"
              className="agents-tool"
              aria-pressed={item.tool === tool}
              onClick={() => changeMeta((m) => setTool(m, groupId, item.tool))}
            >
              <ToolMark tool={item.tool} />
              <span>{AGENT_TOOLS[item.tool].name}</span>
              <span className="agents-count">{item.count}</span>
            </button>
          ))}
        </div>
      )}

      {meta.open && (
        <div className="agents-scroll" onDragEnd={endDrag}>
          {meta.showRecent && recent.length > 0 && (
            <div className="agents-part">
              <div className="agents-group-head">
                {partToggle(t("agents.recent"), recentOpen, () =>
                  changeMeta((m) => togglePart(m, "recentClosed", groupId)),
                )}
              </div>
              {recentOpen &&
                recent
                  .slice(0, recentCount)
                  .map((session) => row(session, "recent", lastRunAt(session, meta.links)))}
              {recentOpen && recent.length > RECENT_COUNT && (
                <div className="agents-links">
                  {recentCount < recent.length &&
                    more("agents.more", () => setRecentCount(recentCount + RECENT_STEP))}
                  {recentCount > RECENT_COUNT &&
                    more("agents.less", () => setRecentCount(RECENT_COUNT))}
                </div>
              )}
            </div>
          )}

          {groups.filter((section) => !section.parent).map(groupView)}

          {ungrouped.length > 0 && (
            <div className="agents-part" {...dropTarget("")}>
              <div className="agents-group-head">
                {partToggle(
                  t(groups.length > 0 ? "group.ungrouped" : "agents.all"),
                  looseOpen,
                  () => changeMeta((m) => togglePart(m, "looseClosed", groupId)),
                  { count: ungrouped.length },
                )}
              </div>
              {looseOpen &&
                ungrouped
                  .slice(0, listCount)
                  .map((session) => row(session, "all", session.createdAt))}
              {looseOpen && listCount < ungrouped.length && (
                <div className="agents-links">
                  {more("agents.more", () => setListCount(listCount + LIST_STEP))}
                </div>
              )}
            </div>
          )}

          {list.length === 0 && (tool || hidden === 0) && (
            <p className="agents-hint">
              {tool
                ? t("agents.emptyTool", { tool: AGENT_TOOLS[tool].name })
                : t("agents.empty")}
            </p>
          )}
          {all.length === 0 && !mainFolder && (
            <p className="agents-hint">
              {t("agents.pickFolderHint")}{" "}
              <button type="button" className="agents-link" onClick={() => void chooseFolder()}>
                {t("agents.pickFolder")}
              </button>
            </p>
          )}
          {hidden > 0 && (
            <p className="agents-hint">
              {tp("agents.hiddenApp", hidden)}{" "}
              <button
                type="button"
                className="agents-link"
                onClick={() => changeMeta((m) => ({ ...m, showApp: true }))}
              >
                {t("agents.show")}
              </button>
            </p>
          )}
        </div>
      )}

      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
    </section>
  );
}

/**
 * Bölümün üst kenarını sürüklemek.
 *
 * İSTEK: "bu sessions listesini küçültebilmeliyim, aynı sekmeleri sağa sola
 * sürüklediğimiz gibi." Kurallar geniş grup bölmesininkiler (`GroupRail`):
 * sürerken DOM'a, bırakınca belgeye yazılıyor; yazılan ÇİZİLEN yükseklik (üst
 * sınırı CSS koyuyor); sürüklemeden basmak bir şey yazmıyor.
 */
function startResize(event: React.MouseEvent<HTMLElement>, save: (height: number) => void) {
  const section = event.currentTarget.parentElement;
  if (event.button !== 0 || !section) return;
  event.preventDefault();
  const drawn = () => Math.round(section.getBoundingClientRect().height);
  const bottom = event.clientY + drawn();
  let moved = false;

  const move = (e: MouseEvent) => {
    moved = true;
    section.classList.add("sized");
    section.style.height = `${Math.max(MIN_HEIGHT, Math.round(bottom - e.clientY))}px`;
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    if (!moved) return;
    const height = drawn() || parseInt(section.style.height, 10);
    section.style.height = `${height}px`;
    save(height);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

function SessionRow({
  session,
  name,
  at,
  lastRun,
  place,
  running,
  dragging,
  editing,
  onOpen,
  onOpenApp,
  copy,
  onEdit,
  onRename,
  onMenu,
  onDragStart,
}: {
  session: AgentSession;
  /** Kullanıcının verdiği ad; yoksa null. */
  name: string | null;
  /** Satırda yazan zaman: son çalıştırılanlarda kullanım, listede açılış. */
  at: number;
  lastRun: number;
  place: string | null;
  running: boolean;
  dragging: boolean;
  editing: boolean;
  onOpen: () => void;
  /** Aracın masaüstü uygulaması kurulu değilse null. */
  onOpenApp: (() => void) | null;
  /** Sürdürme komutunu kopyalama; kimliği güvenli değilse null. */
  copy: { label: string; run: () => void } | null;
  onEdit: () => void;
  onRename: (name: string | null) => void;
  onMenu: (event: React.MouseEvent) => void;
  onDragStart: () => void;
}) {
  const t = useT();
  const compact = useCompact();
  const label = name ?? session.title ?? t("agents.untitled");
  const tool = AGENT_TOOLS[session.tool].name;
  // Sıkı'da nokta sekmelerdeki işaretle aynı dilde: çalışan ●, sizi bekleyen ◆.
  const activity = compact ? session.activity : null;
  const state =
    [
      activity && t(activity === "busy" ? "board.busy" : "board.waiting"),
      running ? t("agents.openHere") : openElsewhere(t, session),
    ]
      .filter(Boolean)
      .join(" · ") || null;

  return (
    <div
      className={`agent-row${dragging ? " dragging" : ""}`}
      role="button"
      tabIndex={editing ? -1 : 0}
      title={editing ? undefined : sessionTooltip(t, session, label, lastRun, state)}
      // Adlandırma sırasında sürükleme kapalı: metin seçmek isteyen kullanıcı
      // satırı taşımasın.
      draggable={!editing}
      // Çift tıkın İKİNCİSİ yok sayılıyor: ilki sekme açıp bölümü aşağı itiyor
      // ("Daha fazla" da listeyi uzatıyor), ikincisi başka bir satıra düşerdi.
      onClick={(e) => {
        if (!editing && e.detail < 2) onOpen();
      }}
      // Ad yazarken satırın kenarına (noktaya) basmak kutudan odağı almasın:
      // kutu kapanır, aynı tık artık adlandırılmayan satırı da açardı.
      onMouseDown={(e) => {
        if (editing && !(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        onOpen();
      }}
      onContextMenu={onMenu}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", label);
        onDragStart();
      }}
    >
      <span
        className={`agent-dot${running ? " here" : session.open ? " there" : ""}${activity ? ` ${activity}` : ""}`}
        title={state ?? undefined}
      />
      {editing ? (
        <RenameInput
          initial={label}
          placeholder={t("agents.namePlaceholder")}
          // Değiştirilmeden onaylanan araç başlığı kullanıcının adı olmasın:
          // araç başlığı sonradan güncelleyebiliyor.
          onDone={(next) => onRename(next === label ? null : next)}
        />
      ) : (
        <>
          <span className="agent-row-name">{label}</span>
          <JobMark session={session} />
          {place && <span className="agent-row-place">{place}</span>}
          <span className="agent-row-end">
            <span className="agent-row-time">
              {compact ? formatShortAgo(at) : formatAgo(at)}
            </span>
            <span className="agent-row-actions">
              {onOpenApp && (
                <button
                  type="button"
                  className="icon-btn"
                  title={t("agents.openInApp", { tool })}
                  aria-label={t("agents.openInApp", { tool })}
                  onClick={(e) => {
                    e.stopPropagation();
                    // Çift tık: uygulama bilmediği session'ı iki kez eklemesin.
                    if (e.detail < 2) onOpenApp();
                  }}
                >
                  <OpenAppIcon size={12} />
                </button>
              )}
              {copy && (
                <button
                  type="button"
                  className="icon-btn"
                  title={copy.label}
                  aria-label={copy.label}
                  onClick={(e) => {
                    e.stopPropagation();
                    copy.run();
                  }}
                >
                  <CopyIcon size={12} />
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                title={t("agents.rename")}
                aria-label={t("agents.rename")}
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit();
                }}
              >
                <PencilIcon size={12} />
              </button>
            </span>
          </span>
        </>
      )}
    </div>
  );
}

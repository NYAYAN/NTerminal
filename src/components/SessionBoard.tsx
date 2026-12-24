import { useEffect, useMemo, useState } from "react";

import {
  addSessionGroup,
  BOARD_WIDTH,
  putInGroup,
  removeSessionGroup,
  renameSession,
  setBoard,
  setBoardFolders,
  updateSessionGroup,
  type BoardFolder,
  type SessionGroup,
} from "../lib/agentMeta";
import { AGENT_TOOLS, agentKey, copyCommands } from "../lib/agents";
import { groupProjects, lastRunAt, sessionOwners } from "../lib/agentSessions";
import { formatShortAgo } from "../lib/format";
import { localeTag, useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import {
  activityOf,
  boardKey,
  buildBoard,
  folderGroupKey,
  groupRecent,
  type BoardFolderView,
} from "../lib/sessionBoard";
import { useAgents } from "../store/useAgents";
import { newId, useStore } from "../store/useStore";
import type { AgentSession } from "../types";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import {
  ChevronIcon,
  ClockIcon,
  CollapseAllIcon,
  CopyIcon,
  ExpandAllIcon,
  FolderIcon,
  OpenAppIcon,
  PencilIcon,
  RefreshIcon,
  SearchIcon,
  StarIcon,
  TerminalIcon,
} from "./Icons";
import {
  copyCommand,
  copyLabel,
  RenameInput,
  sessionMenu,
  sessionTooltip,
  useMinuteTick,
} from "./sessionShared";

/** Son çalıştırılanlarda ilk görünen ve "Daha fazla"nın eklediği. */
const RECENT_STEP = 5;
/** Bir bölümde bir seferde çizilen satır; Codex kayıtlarını hiç silmiyor. */
const LIST_STEP = 100;
/** Çalışan araç yokken de liste tazelensin: durum noktaları dışarıdan değişiyor. */
const REFRESH_MS = 20_000;

/**
 * "Tüm sessionlar": bütün projelerin AI oturumları, sekme sütununun yerinde.
 *
 * İSTEK: "claude-session-board uygulamamız var, içeriğini NTerminal'e taşımamız
 * gerekiyor … genel sessionlara bakabildiğimiz bir buton olmalı … sekmeler
 * kısmı yerinde açılması doğru olur … görünüş şuna yakın olmalı" ve
 * "klasörleri daralt aç 2 tane icon olmuş, tekilleştir, toggle olsun".
 *
 * Tek tık yalnızca SEÇİYOR (istek): listeyi gezerken yanlışlıkla sekme
 * açılmasın. Açan, satırdaki terminal düğmesi, çift tık ya da Enter.
 */
export function SessionBoard() {
  const t = useT();
  const scan = useAgents((s) => s.scan);
  const meta = useAgents((s) => s.meta);
  const runs = useAgents((s) => s.runs);
  const apps = useAgents((s) => s.apps);
  const refreshedAt = useAgents((s) => s.refreshedAt);
  const { changeMeta, open, openInApp, refresh } = useAgents.getState();

  const [query, setQuery] = useState("");
  const [recentCount, setRecentCount] = useState(RECENT_STEP);
  /** Bölüm → çizilen satır sayısı; yoksa `LIST_STEP`. */
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<string | null>(null);
  /** Adı değiştirilen satır, klasör ya da session grubu. */
  const [editing, setEditing] = useState<string | null>(null);
  const menu = useContextMenu();
  useMinuteTick();

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const { folders, recent, hidden } = useMemo(
    () => buildBoard(scan?.sessions ?? [], meta, query),
    [scan, meta, query],
  );
  const searching = query.trim() !== "";
  const labels = new Map(folders.map((folder) => [folder.key, folder.label]));
  const here = new Set(
    Object.values(runs).flatMap((run) =>
      run.sessionId ? [agentKey({ tool: run.tool, id: run.sessionId })] : [],
    ),
  );
  const anyOpen = folders.some((folder) => folder.prefs.open);
  const { board } = meta;

  // ---------------------------------------------------------------- eylemler

  const patchFolder = (key: string, patch: BoardFolder) =>
    changeMeta((m) => setBoardFolders(m, [key], patch));

  /** Oturumun N-Terminal grubu; birden çoksa etkin olan. */
  const ownerOf = (session: AgentSession): string | null => {
    const { groups, activeGroupId } = useStore.getState();
    const known = new Map((scan?.folders ?? []).map((folder) => [folder.path, folder]));
    const projects = groupProjects(groups, known, scan?.sessions ?? [], meta.links, meta.folders);
    const owners = sessionOwners(session, projects, meta.links);
    return owners.find((id) => id === activeGroupId) ?? owners[0] ?? null;
  };

  const openSession = (session: AgentSession) => {
    const { groups, activeGroupId } = useStore.getState();
    const target = ownerOf(session) ?? activeGroupId ?? groups[0]?.id;
    if (target) void open(session, target);
  };

  /** Yeni session grubu; `move` verilirse o oturum içine taşınıyor. */
  const addGroup = (session: AgentSession, move: boolean) => {
    const folder = boardKey(session);
    const owner = ownerOf(session) ?? folderGroupKey(folder);
    const id = newId("sgr");
    const name = t("group.newName", { n: (meta.groups[owner]?.length ?? 0) + 1 });
    changeMeta((m) => {
      const added = addSessionGroup(m, owner, { id, name, collapsed: false, folder });
      return setBoardFolders(move ? putInGroup(added, agentKey(session), id) : added, [folder], {
        open: true,
      });
    });
    setEditing(id);
  };

  const deleteGroup = async (group: SessionGroup) => {
    const ok = await useStore.getState().askConfirm({
      title: t("agents.deleteGroupTitle"),
      message: t("agents.deleteGroupMessage", { name: group.name }),
      confirmLabel: t("confirm.delete"),
      danger: true,
    });
    if (ok) changeMeta((m) => removeSessionGroup(m, group.id));
  };

  // ------------------------------------------------------------------ menüler

  const panelMenu = (): MenuEntry[] => [
    {
      kind: "check",
      label: t("board.showHidden"),
      checked: board.showHidden,
      run: () => changeMeta((m) => setBoard(m, { showHidden: !m.board.showHidden })),
    },
    {
      kind: "check",
      label: t("agents.showApp"),
      checked: !board.hideApp,
      run: () => changeMeta((m) => setBoard(m, { hideApp: !m.board.hideApp })),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: t("board.backToTabs"),
      run: () => useStore.getState().setUi({ sessionsOpen: false }),
    },
  ];

  const folderMenu = ({ key, path, prefs, sessions }: BoardFolderView): MenuEntry[] => [
    {
      kind: "item",
      label: t(prefs.favorite ? "board.removeFavorite" : "board.addFavorite"),
      run: () => patchFolder(key, { favorite: !prefs.favorite }),
    },
    {
      kind: "item",
      label: t(prefs.hidden ? "board.unhideFolder" : "board.hideFolder"),
      run: () => patchFolder(key, { hidden: !prefs.hidden }),
    },
    { kind: "item", label: t("menu.rename"), run: () => setEditing(key) },
    { kind: "item", label: t("agents.newGroup"), run: () => addGroup(sessions[0], false) },
    { kind: "separator" },
    {
      kind: "item",
      label: t("common.revealFolder"),
      run: () => void api.revealInExplorer(path).catch(() => {}),
    },
  ];

  const groupMenu = (group: SessionGroup): MenuEntry[] => [
    { kind: "item", label: t("menu.rename"), run: () => setEditing(group.id) },
    { kind: "separator" },
    { kind: "item", label: t("group.delete"), danger: true, run: () => void deleteGroup(group) },
  ];

  const menuOf = (session: AgentSession, rowId: string): MenuEntry[] => {
    const key = agentKey(session);
    const owner = ownerOf(session);
    const groups = [
      ...((owner && meta.groups[owner]) || []),
      ...(meta.groups[folderGroupKey(boardKey(session))] ?? []),
    ];
    // Başka bir N-Terminal grubunda açılmış session grubunda duruyor olabilir.
    const member = Object.values(meta.groups)
      .flat()
      .find((group) => group.id === meta.members[key]);
    if (member && !groups.includes(member)) groups.unshift(member);
    return sessionMenu(t, session, {
      here: here.has(key),
      hasApp: apps.includes(session.tool),
      renamed: !!meta.names[key],
      groups,
      member: member?.id ?? null,
      open: () => openSession(session),
      openInApp: () => void openInApp(session),
      rename: () => setEditing(rowId),
      resetName: () => changeMeta((m) => renameSession(m, key, "")),
      move: (id) => changeMeta((m) => putInGroup(m, key, id)),
      moveToNew: () => addGroup(session, true),
    });
  };

  // ------------------------------------------------------------------- çizim

  const row = (session: AgentSession, section: string, place: string | null) => {
    const key = agentKey(session);
    const rowId = `${section}/${key}`;
    const tool = AGENT_TOOLS[session.tool].name;
    const label = meta.names[key] ?? session.title ?? t("agents.untitled");
    const at = lastRunAt(session, meta.links);
    const state = session.activity
      ? t(session.activity === "busy" ? "board.busy" : "board.waiting")
      : here.has(key)
        ? t("agents.openHere")
        : session.open &&
          t(session.open === "app" ? "agents.openThereApp" : "agents.openThere", { tool });
    const renaming = editing === rowId;
    const [command] = copyCommands(session);
    // Kopyala ve kalem sekmelerin altındaki bölümdekilerle aynı (istek).
    const actions = [
      {
        label: t(here.has(key) ? "agents.goToTab" : "agents.resume"),
        icon: <TerminalIcon size={13} />,
        run: () => openSession(session),
      },
      ...(apps.includes(session.tool)
        ? [
            {
              label: t("agents.openInApp", { tool }),
              icon: <OpenAppIcon size={13} />,
              run: () => void openInApp(session),
            },
          ]
        : []),
      ...(command
        ? [
            {
              label: copyLabel(t, command),
              icon: <CopyIcon size={13} />,
              run: () => copyCommand(t, command),
            },
          ]
        : []),
      {
        label: t("agents.rename"),
        icon: <PencilIcon size={13} />,
        run: () => setEditing(rowId),
      },
    ];
    return (
      <div
        key={rowId}
        className="board-row"
        role="button"
        tabIndex={renaming ? -1 : 0}
        aria-pressed={selected === rowId}
        title={renaming ? undefined : sessionTooltip(t, session, label, at, state)}
        onClick={() => setSelected(rowId)}
        onDoubleClick={() => {
          if (!renaming) openSession(session);
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          setSelected(rowId);
          if (e.key === "Enter") openSession(session);
        }}
        onContextMenu={(e) => {
          setSelected(rowId);
          menu.open(e, menuOf(session, rowId));
        }}
      >
        <ActivityDot activity={session.activity} />
        {renaming ? (
          <RenameInput
            initial={label}
            placeholder={t("agents.namePlaceholder")}
            onDone={(next) => {
              setEditing(null);
              // Değiştirilmeden onaylanan araç başlığı kullanıcının adı olmasın.
              if (next !== null && next !== label) changeMeta((m) => renameSession(m, key, next));
            }}
          />
        ) : (
          <>
            <span className="board-name">{label}</span>
            {place && <span className="board-place">{place}</span>}
            <span className="board-time">{formatShortAgo(at)}</span>
            <span className="board-actions" onDoubleClick={(e) => e.stopPropagation()}>
              {actions.map(({ label: title, icon, run }) => (
                <button
                  key={title}
                  type="button"
                  className="icon-btn"
                  title={title}
                  aria-label={title}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelected(rowId);
                    // Çift tık ikinci bir sekme istemesin.
                    if (e.detail < 2) run();
                  }}
                >
                  {icon}
                </button>
              ))}
            </span>
          </>
        )}
      </div>
    );
  };

  const rows = (sessions: AgentSession[], section: string) => {
    const limit = limits[section] ?? LIST_STEP;
    return (
      <>
        {sessions.slice(0, limit).map((session) => row(session, section, null))}
        {limit < sessions.length && (
          <div className="board-links">
            <button
              type="button"
              className="agents-link"
              onClick={() => setLimits({ ...limits, [section]: limit + LIST_STEP })}
            >
              {t("agents.more")}
            </button>
          </div>
        )}
      </>
    );
  };

  const group = (
    id: string,
    name: string,
    closed: boolean,
    sessions: AgentSession[],
    toggle: () => void,
    entries: (() => MenuEntry[]) | null,
  ) => {
    const isOpen = searching || !closed;
    return (
      <div key={id} role="group" aria-label={name}>
        <div
          className="board-head board-group"
          onContextMenu={entries ? (e) => menu.open(e, entries()) : undefined}
        >
          {editing === id ? (
            <RenameInput
              initial={name}
              placeholder={t("group.namePlaceholder")}
              onDone={(next) => {
                setEditing(null);
                // Boş ad yok sayılıyor: grup adsız kalmıyor.
                if (next) changeMeta((m) => updateSessionGroup(m, id, { name: next }));
              }}
            />
          ) : (
            <button
              type="button"
              className="board-toggle"
              aria-expanded={isOpen}
              onClick={searching ? undefined : toggle}
            >
              <ChevronIcon open={isOpen} size={11} />
              <span className="board-label">{name}</span>
            </button>
          )}
          {!isOpen && <ActivityDot activity={activityOf(sessions)} />}
          <span className="board-count">{sessions.length}</span>
        </div>
        {isOpen && rows(sessions, id)}
      </div>
    );
  };

  const folderView = (folder: BoardFolderView) => {
    const { key, label, path, parent, prefs, sessions, groups, ungrouped } = folder;
    const isOpen = searching || !!prefs.open;
    const loose = `${key}/loose`;
    return (
      <div
        key={key}
        role="group"
        aria-label={label}
        className={prefs.hidden ? "board-folder off" : "board-folder"}
      >
        <div className="board-head" onContextMenu={(e) => menu.open(e, folderMenu(folder))}>
          {editing === key ? (
            <RenameInput
              initial={label}
              placeholder={t("board.folderName")}
              // Boş ad klasörün kendi adına döner.
              onDone={(name) => {
                setEditing(null);
                if (name !== null && name !== label) patchFolder(key, { name });
              }}
            />
          ) : (
            <button
              type="button"
              className="board-toggle"
              title={path}
              aria-expanded={isOpen}
              onClick={searching ? undefined : () => patchFolder(key, { open: !prefs.open })}
            >
              <ChevronIcon open={isOpen} size={11} />
              <FolderIcon size={13} />
              <span className="board-label">{label}</span>
              {parent && <span className="board-place">{parent}</span>}
            </button>
          )}
          {!isOpen && <ActivityDot activity={activityOf(sessions)} />}
          {prefs.favorite && <StarIcon size={11} className="board-star" />}
          <span className="board-count">{sessions.length}</span>
        </div>
        {isOpen &&
          (groups.length === 0 ? (
            rows(ungrouped, loose)
          ) : (
            <div className="board-nested">
              {groups.map((item) =>
                group(
                  item.group.id,
                  item.group.name,
                  item.group.collapsed,
                  item.sessions,
                  () =>
                    changeMeta((m) =>
                      updateSessionGroup(m, item.group.id, { collapsed: !item.group.collapsed }),
                    ),
                  () => groupMenu(item.group),
                ),
              )}
              {ungrouped.length > 0 &&
                group(
                  loose,
                  t("board.ungrouped"),
                  !!prefs.looseClosed,
                  ungrouped,
                  () => patchFolder(key, { looseClosed: !prefs.looseClosed }),
                  null,
                )}
            </div>
          ))}
      </div>
    );
  };

  const shownRecent = recent.slice(0, recentCount);
  const foldLabel = t(anyOpen ? "board.collapseAll" : "board.expandAll");

  return (
    <aside className="sidebar board" style={{ width: board.width }} aria-label={t("board.title")}>
      <div className="board-bar">
        <div className="board-search">
          <SearchIcon size={13} />
          <input
            type="text"
            value={query}
            placeholder={t("board.search")}
            aria-label={t("board.search")}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !query) return;
              e.stopPropagation();
              setQuery("");
            }}
          />
        </div>
        <button
          type="button"
          className={board.onlyFavorites ? "icon-btn on" : "icon-btn"}
          title={t("board.onlyFavorites")}
          aria-label={t("board.onlyFavorites")}
          aria-pressed={board.onlyFavorites}
          onClick={() => changeMeta((m) => setBoard(m, { onlyFavorites: !m.board.onlyFavorites }))}
        >
          <StarIcon filled={board.onlyFavorites} size={14} />
        </button>
        {/* Tek düğme: biri bile açıksa hepsini daraltıyor. */}
        <button
          type="button"
          className="icon-btn"
          title={foldLabel}
          aria-label={foldLabel}
          disabled={searching || folders.length === 0}
          onClick={() =>
            changeMeta((m) =>
              setBoardFolders(
                m,
                folders.map((folder) => folder.key),
                { open: !anyOpen },
              ),
            )
          }
        >
          {anyOpen ? <CollapseAllIcon size={14} /> : <ExpandAllIcon size={14} />}
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("board.refresh")}
          aria-label={t("board.refresh")}
          onClick={() => void refresh()}
        >
          <RefreshIcon size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("agents.menuTitle")}
          aria-label={t("agents.menuTitle")}
          onClick={(e) => menu.open(e, panelMenu())}
        >
          ⋯
        </button>
      </div>

      {!searching && recent.length > 0 && (
        <section className="board-recent" aria-label={t("agents.recent")}>
          <div className="board-head">
            <button
              type="button"
              className="board-toggle"
              aria-expanded={board.recent}
              onClick={() => changeMeta((m) => setBoard(m, { recent: !m.board.recent }))}
            >
              <ChevronIcon open={board.recent} size={11} />
              <ClockIcon size={13} />
              <span className="board-label">{t("agents.recent")}</span>
            </button>
            {board.recent && (
              <button
                type="button"
                className="board-text-btn"
                title={t("board.groupTitle")}
                aria-pressed={board.grouped}
                onClick={() => changeMeta((m) => setBoard(m, { grouped: !m.board.grouped }))}
              >
                {t("board.group")}
              </button>
            )}
          </div>
          {board.recent && (
            <>
              <div className="board-recent-list">
                {board.grouped
                  ? groupRecent(shownRecent).map(({ key, sessions }) => (
                      <div key={key} role="group" aria-label={labels.get(key)}>
                        <div className="board-recent-folder">{labels.get(key)}</div>
                        {sessions.map((session) => row(session, "recent", null))}
                      </div>
                    ))
                  : shownRecent.map((session) =>
                      row(session, "recent", labels.get(boardKey(session)) ?? null),
                    )}
              </div>
              {recent.length > RECENT_STEP && (
                <div className="board-links">
                  {recentCount < recent.length && (
                    <button
                      type="button"
                      className="agents-link"
                      onClick={() => setRecentCount(recentCount + RECENT_STEP)}
                    >
                      {t("agents.more")}
                    </button>
                  )}
                  {recentCount > RECENT_STEP && (
                    <button
                      type="button"
                      className="agents-link"
                      onClick={() => setRecentCount(RECENT_STEP)}
                    >
                      {t("agents.less")}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}

      <div className="board-tree">
        {folders.map(folderView)}
        {folders.length === 0 && (
          <p className="agents-hint">
            {t(
              !scan
                ? // Açılıştan sonraki ilk okuma yüzlerce dosyada saniyeler sürüyor.
                  "board.reading"
                : searching
                  ? "board.noMatch"
                  : board.onlyFavorites
                    ? "board.noFavorites"
                    : "agents.empty",
            )}
          </p>
        )}
      </div>

      <footer className="board-foot">
        {scan && (
          <span>
            {t("board.count", { n: recent.length, m: folders.length })}
            {hidden > 0 && ` · ${t("board.hiddenCount", { n: hidden })}`}
          </span>
        )}
        {refreshedAt > 0 && (
          <span>
            {t("board.updated", {
              time: new Date(refreshedAt).toLocaleTimeString(localeTag(), {
                hour: "2-digit",
                minute: "2-digit",
              }),
            })}
          </span>
        )}
      </footer>

      <div
        className="sidebar-resize"
        onMouseDown={(e) =>
          startResize(e, (width) => changeMeta((m) => setBoard(m, { width })))
        }
      />
      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
    </aside>
  );
}

/** Yeşil: çalışıyor. Turuncu: kullanıcıyı bekliyor. Boştayken yalnızca yeri var. */
function ActivityDot({ activity }: { activity: AgentSession["activity"] }) {
  const t = useT();
  if (!activity) return <span className="board-dot" />;
  const label = t(activity === "busy" ? "board.busy" : "board.waiting");
  return <span className={`board-dot ${activity}`} role="img" aria-label={label} title={label} />;
}

/** Sağ kenar: sürerken DOM'a, bırakınca belgeye; sürüklemeden basmak yazmıyor. */
function startResize(event: React.MouseEvent<HTMLElement>, save: (width: number) => void) {
  const panel = event.currentTarget.parentElement;
  if (event.button !== 0 || !panel) return;
  event.preventDefault();
  const startX = event.clientX;
  const startWidth = Math.round(panel.getBoundingClientRect().width) || parseInt(panel.style.width, 10);
  let width: number | null = null;
  const move = (e: MouseEvent) => {
    width = Math.min(
      BOARD_WIDTH.max,
      Math.max(BOARD_WIDTH.min, Math.round(startWidth + e.clientX - startX)),
    );
    panel.style.width = `${width}px`;
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    if (width !== null) save(width);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

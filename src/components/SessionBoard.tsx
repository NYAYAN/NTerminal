import { useEffect, useState, type HTMLAttributes, type ReactNode } from "react";

import {
  addMainGroup,
  addSessionGroup,
  addSubgroup,
  allGroups,
  groupTree,
  keepGroups,
  nestGroup,
  putInGroup,
  removeMainGroup,
  removeSessionGroup,
  renameSession,
  setBoard,
  setBoardFolders,
  updateMainGroup,
  updateSessionGroup,
  type AgentMeta,
  type BoardFolder,
  type MainGroup,
  type SessionGroup,
} from "../lib/agentMeta";
import { AGENT_TOOLS, agentKey, copyCommands, type AgentKey } from "../lib/agents";
import {
  groupProjects,
  lastRunAt,
  sessionOwners,
  type GroupSection,
} from "../lib/agentSessions";
import { importBoard } from "../lib/boardImport";
import { formatShortAgo, shortenPath } from "../lib/format";
import { localeTag, useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import { deleteGroupMessage } from "../lib/labels";
import { pickJson } from "../lib/pickFolder";
import {
  activityOf,
  boardKey,
  folderGroupKey,
  groupRecent,
  inOrder,
  placeOnBoard,
  placeSessionGroup,
  type BoardDrop,
  type BoardFolderView,
} from "../lib/sessionBoard";
import { readableAccent } from "../lib/themes";
import { useAgents } from "../store/useAgents";
import { giveJob } from "../store/useJobs";
import { newId, useStore } from "../store/useStore";
import type { AgentSession } from "../types";
import { ColumnPanel, PanelSearch } from "./ColumnPanel";
import { CompactBoard } from "./CompactBoard";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import { GroupColorPicker } from "./GroupColorPicker";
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
  StarIcon,
  TerminalIcon,
} from "./Icons";
import { NoSession, SessionDetail, SessionInfo, type SessionAction } from "./SessionDetail";
import {
  copyCommand,
  copyLabel,
  JobMark,
  moveMenu,
  nestMenu,
  openElsewhere,
  RenameInput,
  sessionMenu,
  sessionTooltip,
  useMinuteTick,
} from "./sessionShared";
import { useBoardDrag } from "./useBoardDrag";
import { isPicking, useBoardPick } from "./useBoardPick";
import { useCompact } from "./useCompact";

/** Son çalıştırılanlarda ilk görünen ve "Daha fazla"nın eklediği. */
const RECENT_STEP = 5;
/** Bir bölümde bir seferde çizilen satır; Codex kayıtlarını hiç silmiyor. */
const LIST_STEP = 100;
/** Çalışan araç yokken de liste tazelensin: durum noktaları dışarıdan değişiyor. */
const REFRESH_MS = 20_000;
const NONE: AgentSession[] = [];

/**
 * "Tüm sessionlar": bütün projelerin AI oturumları, sekme sütununun yerinde.
 *
 * İSTEK: "claude-session-board uygulamamız var, içeriğini NTerminal'e taşımamız
 * gerekiyor … genel sessionlara bakabildiğimiz bir buton olmalı … sekmeler
 * kısmı yerinde açılması doğru olur … görünüş şuna yakın olmalı" ve
 * "klasörleri daralt aç 2 tane icon olmuş, tekilleştir, toggle olsun".
 *
 * Tek tık yalnızca SEÇİYOR (istek): listeyi gezerken yanlışlıkla sekme
 * açılmasın. Seçilenin ayrıntısı terminalin yerinde (`SessionDetail`). Açan, satırdaki terminal düğmesi, çift tık ya da Enter.
 *
 * Sürükleme `useBoardDrag`da, çoklu seçim `useBoardPick`te. Sürüklenebilen her
 * şey sağ tık menüsünden de yapılıyor.
 *
 * Sıkı'da sütun değil tam sayfa (`CompactBoard`): liste aynı, satırlarında dal ve
 * durum sütunları var, ayrıntı sağında.
 */
export function SessionBoard() {
  const t = useT();
  const compact = useCompact();
  const scan = useAgents((s) => s.scan);
  const meta = useAgents((s) => s.meta);
  const runs = useAgents((s) => s.runs);
  const apps = useAgents((s) => s.apps);
  const refreshedAt = useAgents((s) => s.refreshedAt);
  const detailShown = useStore((s) => s.ui.page === "session");
  const { changeMeta, open, openInApp, refresh, remove } = useAgents.getState();
  const { setUi } = useStore.getState();

  const [query, setQuery] = useState("");
  /** Sıkı'da: yalnızca bu durumdakiler. */
  const [activity, setActivity] = useState<AgentSession["activity"]>(null);
  /** Sıkı'da, dar pencerede: ayrıntı listenin üstünde açık. */
  const [detailOpen, setDetailOpen] = useState(false);
  const [recentCount, setRecentCount] = useState(RECENT_STEP);
  /** Bölüm → çizilen satır sayısı; yoksa `LIST_STEP`. */
  const [limits, setLimits] = useState<Record<string, number>>({});
  /** Adı değiştirilen satır, klasör, ana grup ya da session grubu. */
  const [editing, setEditing] = useState<string | null>(null);
  /** Rengi seçilen klasör, ana grup ya da session grubu. */
  const [colorFor, setColorFor] = useState<string | null>(null);
  const menu = useContextMenu();
  const pick = useBoardPick();
  /** Yer değiştiren işler: taşınan satırın kimliği değişiyor, seçim eskisinde kalırdı. */
  const arrange: typeof changeMeta = (change) => {
    pick.clear();
    changeMeta(change);
  };
  const dnd = useBoardDrag(scan?.sessions ?? NONE, meta, query, arrange, activity);
  useMinuteTick();

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const { nodes, folders, order, recent, matched, hidden } = dnd.view;
  const many = pick.count > 1;
  // Durum süzgeci de arama gibi: bulunanlar açık, sıra değiştirilemiyor.
  const searching = query.trim() !== "" || activity !== null;
  const showAll = () => {
    setQuery("");
    setActivity(null);
  };
  /** Sıkı'da ayrıntı hep yanda: başlığa basmak tek seçimi bırakmıyor. */
  const unpick = () => {
    if (!compact || many) pick.clear();
  };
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

  /** Seçim silinen satırlarda kalmasın. */
  const removeSessions = (keys: AgentKey[]) => {
    const picked = (scan?.sessions ?? []).filter((session) => keys.includes(agentKey(session)));
    void remove(picked).then((deleted) => {
      if (deleted.length > 0) pick.clear();
    });
  };

  /** Session'ın açılacağı grup: kendisininki, yoksa etkin olan. */
  const targetOf = (session: AgentSession): string | undefined => {
    const { groups, activeGroupId } = useStore.getState();
    return ownerOf(session) ?? activeGroupId ?? groups[0]?.id;
  };

  const openSession = (session: AgentSession) => {
    const target = targetOf(session);
    if (target) void open(session, target);
  };

  /** Yeni session grubu; verilen sessionlar içine taşınıyor. */
  const addGroup = (session: AgentSession, keys: AgentKey[]) => {
    const folder = boardKey(session);
    const main = folders.find(({ key }) => key === folder)?.main;
    const owner = ownerOf(session) ?? folderGroupKey(folder);
    const id = newId("sgr");
    const name = t("group.newName", { n: (meta.groups[owner]?.length ?? 0) + 1 });
    arrange((m) => {
      const added = addSessionGroup(m, owner, { id, name, collapsed: false, folder });
      const moved = keys.reduce((next, key) => putInGroup(next, key, id), added);
      const opened = setBoardFolders(moved, [folder], { open: true });
      return main ? updateMainGroup(opened, main, { collapsed: false }) : opened;
    });
    // Aramada boş grup çizilmiyor, ad kutusu görünmezdi.
    if (keys.length === 0) showAll();
    setEditing(id);
  };

  const addKid = ({ group }: GroupSection, siblings: GroupSection[]) => {
    const id = newId("sgr");
    const kids = siblings.filter((other) => other.parent === group.id).length;
    arrange((m) => addSubgroup(m, group.id, { id, name: t("group.newName", { n: kids + 1 }) }));
    showAll();
    setEditing(id);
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

  /** Yeni ana grup; verilen klasörler içine taşınıyor. */
  const addMain = (keys: string[]) => {
    const id = newId("mgr");
    const name = t("board.newMainName", { n: meta.mainGroups.length + 1 });
    arrange((m) => addMainGroup(m, { id, name, collapsed: false }, keys));
    showAll();
    setEditing(id);
  };

  const deleteMain = async (main: MainGroup) => {
    const ok = await useStore.getState().askConfirm({
      title: t("board.deleteMain"),
      message: t("board.deleteMainMessage", { name: main.name }),
      confirmLabel: t("confirm.delete"),
      danger: true,
    });
    if (ok) changeMeta((m) => removeMainGroup(m, main.id));
  };

  const place = (ids: string[], drop: BoardDrop) =>
    arrange((m) => placeOnBoard(m, order, ids, drop));

  const importSessionBoard = async (chooseFile: boolean) => {
    const { askConfirm, toast } = useStore.getState();
    try {
      const path = chooseFile ? await pickJson(t("board.importPick")) : null;
      if (chooseFile && !path) return;
      const [found] = await Promise.all([api.sessionBoardRead(path), refresh()]);
      if (!found) return toast(t("board.importNotFound"), "err");
      const run = (m: AgentMeta) =>
        importBoard(
          m,
          found,
          useAgents.getState().scan?.sessions ?? [],
          (session) => ownerOf(session) ?? folderGroupKey(boardKey(session)),
        );
      const { groups, sessions, folders: settings, missing } = run(useAgents.getState().meta);
      const detail = missing > 0 ? t("board.importMissing", { n: missing }) : undefined;
      if (groups + sessions + settings === 0) {
        return toast([t("board.importNothing"), detail].filter(Boolean).join(" "), "ok");
      }
      const ok = await askConfirm({
        title: t("board.import"),
        message: t("board.importMessage", { groups, sessions, folders: settings }),
        detail,
        confirmLabel: t("board.importConfirm"),
      });
      if (!ok) return;
      // Onay beklerken değişmiş olabilir: güncel belgeye yeniden uygulanıyor.
      changeMeta((m) => run(m).meta);
      toast(t("board.imported"), "ok");
    } catch (error) {
      toast(t("board.importFailed", { error: String(error) }), "err");
    }
  };

  // ------------------------------------------------------------------ menüler

  const item = (label: string, run: () => void): MenuEntry => ({ kind: "item", label, run });

  /** Sürükleyerek sıralamanın menüdeki karşılığı; aramada sıra yok. */
  const stepMenu = (id: string, siblings: string[], move: (drop: BoardDrop) => void) => {
    const step = (label: string, where: BoardDrop["where"], next?: string): MenuEntry => ({
      kind: "item",
      label,
      disabled: !next,
      run: () => next && move({ where, id: next }),
    });
    const at = siblings.indexOf(id);
    if (searching) return [];
    return [
      step(t("common.moveUp"), "before", siblings[at - 1]),
      step(t("common.moveDown"), "after", siblings[at + 1]),
    ];
  };

  const panelMenu = (): MenuEntry[] => [
    {
      kind: "check",
      label: t("agents.showRecent"),
      checked: board.showRecent,
      run: () => changeMeta((m) => setBoard(m, { showRecent: !m.board.showRecent })),
    },
    // Öteki tasarımlarda "Son çalıştırılanlar"ın kendi satırında.
    ...(compact
      ? [
          {
            kind: "check" as const,
            label: t("board.groupTitle"),
            checked: board.grouped,
            run: () => changeMeta((m) => setBoard(m, { grouped: !m.board.grouped })),
          },
        ]
      : []),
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
    item(t("board.newMain"), () => addMain([])),
    ...(meta.boardOrder.length > 0
      ? [item(t("board.sortByName"), () => changeMeta((m) => ({ ...m, boardOrder: [] })))]
      : []),
    { kind: "separator" },
    {
      kind: "submenu",
      label: t("board.import"),
      entries: [
        item(t("board.importOwn"), () => void importSessionBoard(false)),
        item(t("board.importFile"), () => void importSessionBoard(true)),
      ],
    },
  ];

  /** "Ana gruba taşı" alt menüsü. */
  const toMain = (keys: string[]): MenuEntry => {
    const within = keys.map((key) => folders.find((folder) => folder.key === key)?.main ?? null);
    const mains = order.flatMap((id) => meta.mainGroups.find((main) => main.id === id) ?? []);
    return {
      kind: "submenu",
      label: t("board.moveToMain"),
      entries: [
        ...mains.map(({ id, name }) => ({
          kind: "check" as const,
          label: name,
          checked: within.every((main) => main === id),
          run: () => place(keys, { where: "into", id }),
        })),
        ...(within.some(Boolean)
          ? [
              item(t("board.leaveMain"), () =>
                arrange((m) => setBoardFolders(m, keys, { main: "" })),
              ),
            ]
          : []),
        ...(mains.length > 0 ? [{ kind: "separator" as const }] : []),
        item(t("board.newMainEntry"), () => addMain(keys)),
      ],
    };
  };

  const folderMenu = ({ key, path, prefs, sessions, main }: BoardFolderView): MenuEntry[] => {
    const keys = pick.keysWith(key, key);
    if (keys.length > 1) {
      return [
        { kind: "header", label: t("board.pickedFolders", { n: keys.length }) },
        toMain(keys),
      ];
    }
    const siblings = main
      ? folders.filter((folder) => folder.main === main).map((folder) => folder.key)
      : nodes.map((node) => node.id);
    return [
      item(t(prefs.favorite ? "board.removeFavorite" : "board.addFavorite"), () =>
        patchFolder(key, { favorite: !prefs.favorite }),
      ),
      item(t(prefs.hidden ? "board.unhideFolder" : "board.hideFolder"), () =>
        patchFolder(key, { hidden: !prefs.hidden }),
      ),
      item(t("menu.rename"), () => setEditing(key)),
      item(t("group.changeColor"), () => setColorFor(key)),
      item(t("agents.newGroup"), () => addGroup(sessions[0], [])),
      { kind: "separator" },
      toMain(keys),
      ...stepMenu(key, siblings, (drop) => place(keys, drop)),
      { kind: "separator" },
      item(t("common.revealFolder"), () => void api.revealInExplorer(path).catch(() => {})),
    ];
  };

  const mainMenu = (main: MainGroup): MenuEntry[] => [
    item(t("menu.rename"), () => setEditing(main.id)),
    item(t("group.changeColor"), () => setColorFor(main.id)),
    ...stepMenu(
      main.id,
      nodes.map((node) => node.id),
      (drop) => place([main.id], drop),
    ),
    { kind: "separator" },
    { kind: "item", label: t("board.deleteMain"), danger: true, run: () => void deleteMain(main) },
  ];

  const groupMenu = (section: GroupSection, folder: BoardFolderView): MenuEntry[] => {
    const { group, parent } = section;
    const known = folder.groups.map((other) => other.group);
    const siblings = folder.groups
      .filter((other) => other.parent === parent)
      .map((other) => other.group.id);
    return [
      item(t("menu.rename"), () => setEditing(group.id)),
      item(t("group.changeColor"), () => setColorFor(group.id)),
      item(t("agents.addSubgroup"), () => addKid(section, folder.groups)),
      ...nestMenu(t, known, group.id, (id) => arrange((m) => nestGroup(m, group.id, id))),
      ...stepMenu(group.id, siblings, (drop) =>
        changeMeta((m) =>
          placeSessionGroup(
            m,
            known.map(({ id }) => id),
            group.id,
            drop,
          ),
        ),
      ),
      { kind: "separator" },
      { kind: "item", label: t("group.delete"), danger: true, run: () => void deleteGroup(group) },
    ];
  };

  const menuOf = (session: AgentSession, rowId: string): MenuEntry[] => {
    const key = agentKey(session);
    const keys = pick.keysWith(rowId, key);
    const owner = ownerOf(session);
    const folder = boardKey(session);
    const within = keys.map((id) => meta.members[id] ?? null);
    const lists = [(owner && meta.groups[owner]) || [], meta.groups[folderGroupKey(folder)] ?? []];
    // Klasörün grubu başka bir N-Terminal grubunun listesinde de olabilir (`sectionGroups`).
    const groups = keepGroups(
      groupTree(inOrder(allGroups(meta), meta.groupOrder, (group) => group.id)),
      ({ group }) =>
        within.includes(group.id) ||
        group.folder === folder ||
        lists.some((list) => list.includes(group)),
    ).map(({ group }) => group);
    const moving = {
      groups,
      within,
      move: (id: string | null) =>
        arrange((m) => keys.reduce((next, one) => putInGroup(next, one, id), m)),
      moveToNew: () => addGroup(session, keys),
    };
    if (keys.length > 1) {
      return [
        { kind: "header", label: t("board.pickedSessions", { n: keys.length }) },
        moveMenu(t, moving),
        { kind: "separator" },
        {
          kind: "item",
          label: t("agents.deletePicked", { n: keys.length }),
          danger: true,
          run: () => removeSessions(keys),
        },
      ];
    }
    return sessionMenu(t, session, {
      ...moving,
      here: here.has(key),
      hasApp: apps.includes(session.tool),
      renamed: !!meta.names[key],
      open: () => openSession(session),
      openInApp: () => void openInApp(session),
      giveJob: () => giveJob(session, targetOf(session) ?? null),
      rename: () => setEditing(rowId),
      resetName: () => changeMeta((m) => renameSession(m, key, "")),
      remove: () => removeSessions(keys),
    });
  };

  // ------------------------------------------------------------------- çizim

  /** Renk seçici, başlığın hemen altında; seçmek kapatmıyor. */
  const colorPicker = (id: string, color: string | undefined, set: (color?: string) => void) =>
    colorFor === id && (
      <GroupColorPicker
        color={color ?? null}
        onChange={(next) => set(next ?? undefined)}
        onClose={() => setColorFor(null)}
      />
    );

  const labelOf = (session: AgentSession) =>
    meta.names[agentKey(session)] ?? session.title ?? t("agents.untitled");

  const stateOf = (session: AgentSession): string | null => {
    if (session.activity) return t(session.activity === "busy" ? "board.busy" : "board.waiting");
    if (here.has(agentKey(session))) return t("agents.openHere");
    return openElsewhere(t, session);
  };

  const rename = (session: AgentSession, next: string | null) => {
    setEditing(null);
    // Değiştirilmeden onaylanan araç başlığı kullanıcının adı olmasın.
    if (next !== null && next !== labelOf(session)) {
      changeMeta((m) => renameSession(m, agentKey(session), next));
    }
  };

  /** Satırın ve ayrıntının düğmeleri; `place` adın yazılacağı yer. */
  const actionsOf = (session: AgentSession, resume: string, place: string): SessionAction[] => {
    const tool = AGENT_TOOLS[session.tool].name;
    const [command] = copyCommands(session);
    // Kopyala ve kalem sekmelerin altındaki bölümdekilerle aynı (istek).
    return [
      {
        label: here.has(agentKey(session)) ? t("agents.goToTab") : resume,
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
        run: () => setEditing(place),
      },
    ];
  };

  /** Terminalin yerindeki alan: seçili session ya da neyin seçileceği. */
  const detail = () => {
    const session = scan?.sessions.find((one) => agentKey(one) === pick.session);
    if (!session) return <NoSession picked={pick.count} />;
    const key = agentKey(session);
    const place = `detail/${key}`;
    // Alt grubun üstleri de; kaydı silinmiş gruptaki session gruplanmamış sayılıyor.
    const nodes = groupTree(allGroups(meta));
    const path: string[] = [];
    let at: string | null = meta.members[key] ?? null;
    while (at) {
      const node = nodes.find(({ group }) => group.id === at);
      if (node) path.unshift(node.group.name);
      at = node?.parent ?? null;
    }
    return (
      <SessionInfo
        key={key}
        session={session}
        label={labelOf(session)}
        place={[labels.get(boardKey(session)) ?? session.cwd, ...path].join(" › ")}
        state={stateOf(session)}
        lastRun={lastRunAt(session, meta.links)}
        actions={actionsOf(session, t("board.resume"), place)}
        renaming={editing === place}
        onRename={(next) => rename(session, next)}
        onMenu={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect();
          menu.openAt(left, bottom + 4, menuOf(session, place));
        }}
      />
    );
  };

  const row = (session: AgentSession, section: string, place: string | null) => {
    const key = agentKey(session);
    const rowId = `${section}/${key}`;
    const label = labelOf(session);
    const at = lastRunAt(session, meta.links);
    const renaming = editing === rowId;
    const folder = boardKey(session);
    const actions = actionsOf(session, t("agents.resume"), rowId);
    const state = stateOf(session);
    const who = (
      <>
        <ActivityDot activity={session.activity} />
        {renaming ? (
          <RenameInput
            initial={label}
            placeholder={t("agents.namePlaceholder")}
            onDone={(next) => rename(session, next)}
          />
        ) : (
          <>
            <span className="board-name">{label}</span>
            {compact && session.tool !== "claude" && (
              <span className="board-tool">{AGENT_TOOLS[session.tool].name}</span>
            )}
            <JobMark session={session} />
            {place && <span className="board-place">{place}</span>}
          </>
        )}
      </>
    );
    return (
      <div
        key={rowId}
        className={dnd.isDragged(key) ? "board-row dragging" : "board-row"}
        role="button"
        tabIndex={renaming ? -1 : 0}
        aria-pressed={pick.has(rowId)}
        data-row={rowId}
        data-key={key}
        data-scope={folder}
        title={renaming ? undefined : sessionTooltip(t, session, label, at, state)}
        // Ad yazarken sürükleme kapalı: metin seçmek satırı taşımasın.
        {...(!renaming &&
          dnd.source({ kind: "session", ids: pick.keysWith(rowId, key), folder }, label))}
        onClick={(e) => {
          pick.click(e);
          // Düğmeler terminali açabiliyor; ayrıntı onun üstüne gelmesin.
          if ((e.target as Element).closest(".board-actions")) return;
          setUi({ page: "session" });
          if (!isPicking(e)) setDetailOpen(true);
        }}
        onDoubleClick={() => {
          if (!renaming) openSession(session);
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Delete") removeSessions(pick.keysWith(rowId, key));
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          pick.only(e.currentTarget);
          if (e.key === "Enter") return openSession(session);
          setUi({ page: "session" });
          setDetailOpen(true);
        }}
        onContextMenu={(e) => {
          if (!pick.has(rowId)) pick.only(e.currentTarget);
          menu.open(e, menuOf(session, rowId));
        }}
      >
        {compact ? <span className="board-who">{who}</span> : who}
        {!renaming && (
          <>
            {compact && (
              <>
                <span className="board-branch">{session.branch}</span>
                <span className={`board-state ${session.activity ?? ""}`}>{state}</span>
              </>
            )}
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

  /** Bir klasördeki session grubu, alt gruplarıyla; `null`: gruplanmamışlar. */
  const groupView = (
    folder: BoardFolderView,
    item: GroupSection | null,
    depth = 0,
  ): ReactNode => {
    const loose = `${folder.key}/loose`;
    const group = item?.group;
    const id = group?.id ?? loose;
    const name = group?.name ?? t("board.ungrouped");
    const sessions = item?.sessions ?? folder.ungrouped;
    const kids = item ? folder.groups.filter((other) => other.parent === item.group.id) : [];
    const isOpen = searching || !(group ? group.collapsed : folder.prefs.looseClosed);
    const movable = group && !searching && editing !== id;
    return (
      <div
        key={id}
        role="group"
        aria-label={name}
        className={dnd.isDragged(id) ? "board-sub dragging" : "board-sub"}
        style={{ ["--depth" as string]: depth }}
        {...dnd.mark(id)}
        onDragOver={dnd.overGroup(folder, group?.id ?? null, loose)}
      >
        <BoardHead
          className="board-head board-group"
          name={name}
          placeholder={t("group.namePlaceholder")}
          renaming={editing === id}
          onRename={(next) => {
            setEditing(null);
            // Boş ad yok sayılıyor: grup adsız kalmıyor.
            if (next) changeMeta((m) => updateSessionGroup(m, id, { name: next }));
          }}
          isOpen={isOpen}
          toggle={() => {
            if (searching) return;
            if (group) changeMeta((m) => updateSessionGroup(m, id, { collapsed: isOpen }));
            else patchFolder(folder.key, { looseClosed: isOpen });
          }}
          sessions={item?.all ?? sessions}
          color={group?.color}
          onClick={unpick}
          onContextMenu={item ? (e) => menu.open(e, groupMenu(item, folder)) : undefined}
          {...(movable && dnd.source({ kind: "group", ids: [id], folder: folder.key }, name))}
        />
        {colorPicker(id, group?.color, (color) =>
          changeMeta((m) => updateSessionGroup(m, id, { color })),
        )}
        {isOpen && kids.map((kid) => groupView(folder, kid, depth + 1))}
        {isOpen &&
          (sessions.length > 0
            ? rows(sessions, id)
            : kids.length === 0 && <p className="agents-hint">{t("agents.groupEmpty")}</p>)}
      </div>
    );
  };

  const folderView = (folder: BoardFolderView) => {
    const { key, label, path, parent, prefs, sessions, groups, ungrouped } = folder;
    const isOpen = searching || !!prefs.open;
    const movable = !searching && editing !== key;
    return (
      <div
        key={key}
        role="group"
        aria-label={label}
        className={`board-folder${prefs.hidden ? " off" : ""}${
          dnd.isDragged(key) ? " dragging" : ""
        }`}
        {...dnd.mark(key)}
        onDragOver={dnd.overFolder(folder)}
      >
        <BoardHead
          className="board-head"
          data-row={key}
          data-key={key}
          data-scope="folders"
          data-picked={pick.has(key) ? "" : undefined}
          name={label}
          placeholder={t("board.folderName")}
          renaming={editing === key}
          // Boş ad klasörün kendi adına döner.
          onRename={(name) => {
            setEditing(null);
            if (name !== null && name !== label) patchFolder(key, { name });
          }}
          isOpen={isOpen}
          toggle={(e) => {
            if (!searching && !isPicking(e)) patchFolder(key, { open: !prefs.open });
          }}
          sessions={sessions}
          icon={<FolderIcon size={13} />}
          path={path}
          place={parent}
          color={prefs.color}
          favorite={prefs.favorite}
          onClick={(e) => (isPicking(e) ? pick.click(e) : unpick())}
          onContextMenu={(e) => {
            if (!pick.has(key)) unpick();
            menu.open(e, folderMenu(folder));
          }}
          {...(movable &&
            dnd.source({ kind: "folder", ids: pick.keysWith(key, key), folder: null }, label))}
        />
        {colorPicker(key, prefs.color, (color) => patchFolder(key, { color }))}
        {isOpen &&
          (groups.length === 0 ? (
            rows(ungrouped, `${key}/loose`)
          ) : (
            <div className="board-nested">
              {groups.filter((item) => !item.parent).map((item) => groupView(folder, item))}
              {ungrouped.length > 0 && groupView(folder, null)}
            </div>
          ))}
      </div>
    );
  };

  const mainView = (main: MainGroup, inside: BoardFolderView[]) => {
    const { id, name } = main;
    const isOpen = searching || !main.collapsed;
    const movable = !searching && editing !== id;
    return (
      <div
        key={id}
        role="group"
        aria-label={name}
        className={dnd.isDragged(id) ? "board-main dragging" : "board-main"}
        {...dnd.mark(id)}
        onDragOver={dnd.overMain(id)}
      >
        <BoardHead
          className="board-head"
          name={name}
          placeholder={t("board.mainName")}
          renaming={editing === id}
          onRename={(next) => {
            setEditing(null);
            if (next) changeMeta((m) => updateMainGroup(m, id, { name: next }));
          }}
          isOpen={isOpen}
          toggle={() => {
            if (!searching) changeMeta((m) => updateMainGroup(m, id, { collapsed: isOpen }));
          }}
          sessions={inside.flatMap((folder) => folder.sessions)}
          color={main.color}
          onClick={unpick}
          onContextMenu={(e) => menu.open(e, mainMenu(main))}
          {...(movable && dnd.source({ kind: "main", ids: [id], folder: null }, name))}
        />
        {colorPicker(id, main.color, (color) =>
          changeMeta((m) => updateMainGroup(m, id, { color })),
        )}
        {isOpen && (
          <div className="board-kids">
            {inside.map(folderView)}
            {inside.length === 0 && <p className="agents-hint">{t("board.mainEmpty")}</p>}
          </div>
        )}
      </div>
    );
  };

  const shownRecent = recent.slice(0, recentCount);
  const foldLabel = t(anyOpen ? "board.collapseAll" : "board.expandAll");

  const noMatch =
    query.trim() === "" && activity
      ? activity === "busy"
        ? "board.noneBusy"
        : "board.noneWaiting"
      : "board.noMatch";

  const tools = (
    <>
      <PanelSearch
        label={t("board.search")}
        value={query}
        onChange={(value) => {
          setQuery(value);
          unpick();
        }}
      />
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
          changeMeta((m) => {
            const keys = folders.map((folder) => folder.key);
            const next = setBoardFolders(m, keys, { open: !anyOpen });
            if (anyOpen) return next;
            // Kapalı ana grubun içindeki klasörler genişlese de görünmezdi.
            const mainGroups = next.mainGroups.map((main) => ({ ...main, collapsed: false }));
            return { ...next, mainGroups };
          })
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
    </>
  );

  const list = (
    <>
      {board.showRecent && !searching && recent.length > 0 && (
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
            {!compact && board.recent && (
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

      <div className="board-tree" {...dnd.tree}>
        {nodes.map((node) =>
          node.main ? mainView(node.main, node.folders) : folderView(node.folder),
        )}
        {folders.length === 0 && (
          <p className="agents-hint">
            {t(
              !scan
                ? // Açılıştan sonraki ilk okuma yüzlerce dosyada saniyeler sürüyor.
                  "board.reading"
                : searching
                  ? noMatch
                  : board.onlyFavorites
                    ? "board.noFavorites"
                    : "agents.empty",
            )}
          </p>
        )}
      </div>
    </>
  );

  const foot = (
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
  );

  const floating = (
    <>
      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
      {many && (
        <div ref={dnd.ghost} className="board-ghost" aria-hidden="true">
          {t(pick.scope === "folders" ? "board.pickedFolders" : "board.pickedSessions", {
            n: pick.count,
          })}
        </div>
      )}
    </>
  );

  if (compact) {
    return (
      <>
        <CompactBoard
          pick={pick}
          activity={activity}
          onActivity={setActivity}
          matched={matched}
          tools={tools}
          foot={foot}
          detail={detail()}
          detailOpen={detailOpen}
          onDetail={setDetailOpen}
        >
          {folders.length > 0 && (
            <div className="board-cols" aria-hidden="true">
              <span>{t("git.branch")}</span>
              <span>{t("board.colState")}</span>
              <span>{t("board.lastRun")}</span>
            </div>
          )}
          {list}
        </CompactBoard>
        {floating}
      </>
    );
  }

  return (
    <ColumnPanel
      label={t("board.title")}
      beside={detailShown && <SessionDetail>{detail()}</SessionDetail>}
      data-multi={many ? "" : undefined}
      // Esc önce çoklu seçimi bırakıyor, sonra paneli kapatıyor.
      data-owns-escape={many ? "" : undefined}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !many) return;
        e.stopPropagation();
        pick.clear();
      }}
      bar={tools}
    >
      {list}
      {foot}
      {floating}
    </ColumnPanel>
  );
}

/** Klasörün, ana grubun ve session grubunun ortak başlığı. */
function BoardHead({
  name,
  placeholder,
  renaming,
  onRename,
  isOpen,
  toggle,
  sessions,
  icon,
  path,
  place,
  color,
  favorite,
  ...head
}: {
  name: string;
  placeholder: string;
  renaming: boolean;
  /** `null`: vazgeçildi. */
  onRename: (name: string | null) => void;
  isOpen: boolean;
  toggle: (event: React.MouseEvent) => void;
  sessions: readonly AgentSession[];
  icon?: ReactNode;
  path?: string;
  place?: string | null;
  color?: string;
  favorite?: boolean;
} & HTMLAttributes<HTMLDivElement>) {
  const themeId = useStore((s) => s.settings.appearance.theme);
  const compact = useCompact();
  const ink = readableAccent(color, themeId);
  const marks = (
    <>
      {!isOpen && <ActivityDot activity={activityOf(sessions)} />}
      {favorite && <StarIcon size={11} className="board-star" />}
      <span className="board-count">{sessions.length}</span>
    </>
  );
  return (
    <div {...head} style={{ ["--ink" as string]: ink }}>
      {renaming ? (
        <RenameInput initial={name} placeholder={placeholder} onDone={onRename} />
      ) : (
        <button
          type="button"
          className="board-toggle"
          title={path}
          aria-expanded={isOpen}
          onClick={toggle}
        >
          <ChevronIcon open={isOpen} size={11} />
          {icon ?? (compact && ink && <i className="group-sq" style={{ background: ink }} />)}
          <span className="board-label">{name}</span>
          {place && <span className="board-place">{place}</span>}
          {compact && marks}
          {compact && path && !place && (
            <span className="board-path">{shortenPath(path, 3)}</span>
          )}
        </button>
      )}
      {!compact && marks}
    </div>
  );
}

/** Yeşil: çalışıyor. Turuncu: kullanıcıyı bekliyor. Boştayken yalnızca yeri var. */
function ActivityDot({ activity }: { activity: AgentSession["activity"] }) {
  const t = useT();
  if (!activity) return <span className="board-dot" />;
  const label = t(activity === "busy" ? "board.busy" : "board.waiting");
  return <span className={`board-dot ${activity}`} role="img" aria-label={label} title={label} />;
}

import { memo, useEffect, useMemo, useRef, useState } from "react";

import {
  addSessionGroup,
  putInGroup,
  removeSessionGroup,
  renameSession,
  setTool,
  updateSessionGroup,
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
} from "../lib/agentSessions";
import { baseName, formatAgo, formatFullDate } from "../lib/format";
import { tp, useT, type Translate } from "../lib/i18n";
import { api } from "../lib/ipc";
import { groupLabel } from "../lib/labels";
import { useAgents } from "../store/useAgents";
import { newId, useStore } from "../store/useStore";
import type { AgentSession, AgentTool, Group } from "../types";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import { focusWorkArea } from "./focusWorkArea";
import { ChevronIcon, ClaudeIcon, CopyIcon, OpenAppIcon, PencilIcon, PlusIcon } from "./Icons";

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
  const { changeMeta, open, openInApp, start } = useAgents.getState();
  const folders = useStore((s) => folderSignature(s.groups));
  const groupName = useStore((s) => {
    const group = s.groups.find((g) => g.id === groupId);
    return group ? groupLabel(group) : "";
  });

  const [recentCount, setRecentCount] = useState(RECENT_COUNT);
  const [listCount, setListCount] = useState(LIST_STEP);
  /** Adı değiştirilen satır (`RowId`) ya da session grubu (kimliği). */
  const [editing, setEditing] = useState<string | null>(null);
  const [dragKey, setDragKey] = useState<AgentKey | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const menu = useContextMenu();
  useMinuteTick();

  const all = useMemo(() => {
    const sessions = scan?.sessions ?? [];
    const known = new Map((scan?.folders ?? []).map((folder) => [folder.path, folder]));
    const projects = groupProjects(useStore.getState().groups, known, sessions, meta.links);
    return sessionsOfGroup(groupId, sessions, projects, meta.links);
    // `folders`: `groups`un listeyi ilgilendiren kısmı (bkz. `folderSignature`).
  }, [scan, meta.links, folders, groupId]);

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
  const sessionGroups = meta.groups[groupId] ?? [];
  const { groups, ungrouped } = splitByGroup(list, sessionGroups, meta.members);
  // Grup birden çok projeye yayılıyorsa satırda projenin adı da yazıyor.
  const mixed = new Set(list.map((session) => session.rootKey)).size > 1;

  // ---------------------------------------------------------------- eylemler

  const addGroup = (member?: AgentKey) => {
    const group = { id: newId("sgr"), name: t("group.newName", { n: sessionGroups.length + 1 }) };
    changeMeta((m) => {
      const next = addSessionGroup(m, groupId, { ...group, collapsed: false });
      return { ...(member ? putInGroup(next, member, group.id) : next), open: true };
    });
    setEditing(group.id);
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

  const copy = (command: string) => {
    const { toast } = useStore.getState();
    void navigator.clipboard.writeText(command).then(
      () => toast(t("agents.copied", { command }), "ok"),
      () => toast(t("common.clipboardFailed"), "err"),
    );
    // Odak satırda kalsaydı yapıştırdıktan sonraki Enter terminale değil satıra
    // gider, session'ı yeni bir sekmede açardı. Menü kapanırken odağı satıra
    // geri veriyor; bu yüzden ondan SONRA.
    window.setTimeout(focusWorkArea);
  };

  /** Kopyalanacak komutun adı: kimliksiz hâli (`/resume`, `claude --resume`). */
  const copyLabel = (command: string) =>
    t("agents.copyCommand", { command: command.slice(0, command.lastIndexOf(" ")) });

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
    {
      kind: "check",
      label: t("agents.showApp"),
      checked: meta.showApp,
      run: () => changeMeta((m) => ({ ...m, showApp: !m.showApp })),
    },
  ];

  const groupMenu = (group: SessionGroup): MenuEntry[] => [
    { kind: "item", label: t("menu.rename"), run: () => setEditing(group.id) },
    { kind: "separator" },
    { kind: "item", label: t("group.delete"), danger: true, run: () => void deleteGroup(group) },
  ];

  const sessionMenu = (session: AgentSession, rowId: RowId): MenuEntry[] => {
    const key = agentKey(session);
    const member = sessionGroups.find((group) => group.id === meta.members[key]);
    return [
      {
        kind: "item",
        label: t(running.has(key) ? "agents.goToTab" : "agents.resume"),
        run: () => void open(session, groupId),
      },
      ...(apps.includes(session.tool)
        ? [
            {
              kind: "item" as const,
              label: t("agents.openInApp", { tool: AGENT_TOOLS[session.tool].name }),
              run: () => void openInApp(session),
            },
          ]
        : []),
      { kind: "separator" },
      { kind: "item", label: t("menu.rename"), run: () => setEditing(rowId) },
      ...(meta.names[key]
        ? [
            {
              kind: "item" as const,
              label: t("menu.resetName"),
              run: () => changeMeta((m) => renameSession(m, key, "")),
            },
          ]
        : []),
      {
        kind: "submenu",
        label: t("menu.moveToGroup"),
        entries: [
          ...sessionGroups.map((group) => ({
            kind: "check" as const,
            label: group.name,
            checked: group === member,
            run: () => changeMeta((m) => putInGroup(m, key, group.id)),
          })),
          ...(member
            ? [
                {
                  kind: "item" as const,
                  label: t("agents.leaveGroup"),
                  run: () => changeMeta((m) => putInGroup(m, key, null)),
                },
              ]
            : []),
          ...(sessionGroups.length > 0 ? [{ kind: "separator" as const }] : []),
          { kind: "item", label: t("agents.newGroupEntry"), run: () => addGroup(key) },
        ],
      },
      { kind: "separator" },
      ...copyCommands(session).map((command) => ({
        kind: "item" as const,
        label: copyLabel(command),
        run: () => copy(command),
      })),
      {
        kind: "item",
        label: t("common.revealFolder"),
        disabled: session.missing,
        run: () => void api.revealInExplorer(session.cwd).catch(() => {}),
      },
    ];
  };

  // ----------------------------------------------------------- sürükle-bırak

  const endDrag = () => {
    setDragKey(null);
    setDropOn(null);
  };

  /** Bir session grubu (`null`: gruplanmamışlar) bırakma hedefi olarak. */
  const dropTarget = (id: string | null) => ({
    "data-into": dragKey && dropOn === (id ?? "") ? "" : undefined,
    onDragOver: (e: React.DragEvent) => {
      if (!dragKey) return;
      e.preventDefault();
      setDropOn(id ?? "");
    },
    onDrop: (e: React.DragEvent) => {
      if (!dragKey) return;
      e.preventDefault();
      changeMeta((m) => putInGroup(m, dragKey, id));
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
        dragging={dragKey === key}
        editing={editing === rowId}
        onOpen={() => void open(session, groupId)}
        onOpenApp={apps.includes(session.tool) ? () => void openInApp(session) : null}
        copy={command ? { label: copyLabel(command), run: () => copy(command) } : null}
        onEdit={() => setEditing(rowId)}
        onRename={(name) => {
          setEditing(null);
          if (name !== null) changeMeta((m) => renameSession(m, key, name));
        }}
        onMenu={(e) => menu.open(e, sessionMenu(session, rowId))}
        onDragStart={() => setDragKey(key)}
      />
    );
  };

  const more = (key: "agents.more" | "agents.less", run: () => void) => (
    <button type="button" className="agents-link" onClick={run}>
      {t(key)}
    </button>
  );

  const height = meta.open ? meta.height : null;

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
          className="icon-btn"
          title={t("agents.newGroup")}
          aria-label={t("agents.newGroup")}
          onClick={() => addGroup()}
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
          {recent.length > 0 && (
            <div className="agents-part">
              <h3 className="agents-label">{t("agents.recent")}</h3>
              {recent
                .slice(0, recentCount)
                .map((session) => row(session, "recent", lastRunAt(session, meta.links)))}
              {recent.length > RECENT_COUNT && (
                <div className="agents-links">
                  {recentCount < recent.length &&
                    more("agents.more", () => setRecentCount(recentCount + RECENT_STEP))}
                  {recentCount > RECENT_COUNT &&
                    more("agents.less", () => setRecentCount(RECENT_COUNT))}
                </div>
              )}
            </div>
          )}

          {groups.map(({ group, sessions }) => (
            <div className="agents-part agents-group" key={group.id} {...dropTarget(group.id)}>
              <div
                className="agents-group-head"
                onContextMenu={(e) => menu.open(e, groupMenu(group))}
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
                  <button
                    type="button"
                    className="agents-toggle"
                    aria-expanded={!group.collapsed}
                    onClick={() =>
                      changeMeta((m) =>
                        updateSessionGroup(m, group.id, { collapsed: !group.collapsed }),
                      )
                    }
                  >
                    <ChevronIcon open={!group.collapsed} size={11} />
                    <span className="agents-group-name">{group.name}</span>
                    <span className="agents-count">{sessions.length}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  title={t("group.menuTitle")}
                  aria-label={t("group.menuTitle")}
                  onClick={(e) => menu.open(e, groupMenu(group))}
                >
                  ⋯
                </button>
              </div>
              {!group.collapsed &&
                (sessions.length > 0 ? (
                  sessions.map((session) => row(session, group.id, session.createdAt))
                ) : (
                  <p className="agents-hint">{t("agents.groupEmpty")}</p>
                ))}
            </div>
          ))}

          {ungrouped.length > 0 && (
            <div className="agents-part" {...dropTarget(null)}>
              <h3 className="agents-label">
                {t(groups.length > 0 ? "group.ungrouped" : "agents.all")}
              </h3>
              {ungrouped
                .slice(0, listCount)
                .map((session) => row(session, "all", session.createdAt))}
              {listCount < ungrouped.length && (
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

/** "3 dk önce" yazıları bölüm boşta dururken de ilerlesin. */
function useMinuteTick() {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) tick((n) => n + 1);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);
}

function ToolMark({ tool }: { tool: AgentTool }) {
  if (tool === "claude") return <ClaudeIcon size={14} />;
  return <span className="agents-mark">{AGENT_TOOLS[tool].badge}</span>;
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
  const label = name ?? session.title ?? t("agents.untitled");
  const tool = AGENT_TOOLS[session.tool].name;
  const state = running
    ? t("agents.openHere")
    : session.open && t(session.open === "app" ? "agents.openThereApp" : "agents.openThere", { tool });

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
        className={`agent-dot${running ? " here" : session.open ? " there" : ""}`}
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
          {place && <span className="agent-row-place">{place}</span>}
          <span className="agent-row-end">
            <span className="agent-row-time">{formatAgo(at)}</span>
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

function sessionTooltip(
  t: Translate,
  session: AgentSession,
  label: string,
  lastRun: number,
  state: string | null,
): string {
  return [
    label,
    session.title && session.title !== label && t("agents.toolTitle", { title: session.title }),
    session.branch ? `${session.cwd} (${session.branch})` : session.cwd,
    t("agents.created", { when: formatFullDate(session.createdAt) }),
    t("agents.lastRun", { when: formatFullDate(lastRun) }),
    state,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Satırın içindeki ad kutusu. `null`: vazgeçildi.
 *
 * Odak ETKİDE veriliyor, `autoFocus` ile değil: kutu sağ tık menüsünden de
 * açılıyor ve menü kapanırken odağı açıldığı satıra geri veriyor; o sırada
 * odaklanmış kutu odağını kaybedip kendini kapatırdı (bkz. `RailRename`).
 */
function RenameInput({
  initial,
  placeholder,
  onDone,
}: {
  initial: string;
  placeholder: string;
  onDone: (name: string | null) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  // Enter kutuyu kaldırıyor, kaldırılan kutu da `blur` yolluyor: tek sonuç.
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };

  return (
    <input
      ref={input}
      className="rename-input"
      placeholder={placeholder}
      aria-label={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(draft.trim())}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(draft.trim());
        if (e.key === "Escape") finish(null);
      }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    />
  );
}

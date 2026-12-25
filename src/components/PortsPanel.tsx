import { useEffect, useMemo, useState, type ReactNode } from "react";

import { togglePart } from "../lib/agentMeta";
import { useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import { groupLabel } from "../lib/labels";
import {
  buildPorts,
  filterPorts,
  projectFolders,
  type ProgramRow,
  type ProjectRow,
  type ServerRow,
} from "../lib/projects";
import { useAgents } from "../store/useAgents";
import { usePorts } from "../store/usePorts";
import { sessions, useStore } from "../store/useStore";
import type { OpenPort } from "../types";
import { ColumnPanel, PanelSearch } from "./ColumnPanel";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import { BuildIcon, ChevronIcon, PlayIcon, RefreshIcon, SpinnerIcon, StopIcon } from "./Icons";

const REFRESH_MS = 2000;
/** Satırda yazan ek portlar; ötekiler sayıyla, menüde hepsi var. */
const MORE_PORTS = 2;

/**
 * Portlar ve projeler (İSTEK: "NTerminalde ve bilgisayarda açık yayın yapan
 * portlar listelensin, NTerminalde olanları da en üstte göreyim"; "projeleri
 * start et, build et, durdur").
 *
 * Solda satırın asıl işi: portu olan açılıyor, olmayan proje başlatılıyor. Bir
 * proje TEK satır: portu açılınca üste çıkıyor, kapanınca yerine dönüyor.
 */
export function PortsPanel() {
  const t = useT();
  const groups = useStore((s) => s.groups);
  const activeGroupId = useStore((s) => s.activeGroupId);
  const running = useStore((s) => s.running);
  const history = useStore((s) => s.suggestHistory);
  const closed = useAgents((s) => s.meta.portsClosed);
  const { ports, projects, stopping, built } = usePorts();
  const [query, setQuery] = useState("");
  const menu = useContextMenu();
  const { refresh, findProjects, run, stop, restart } = usePorts.getState();

  // `cd` ile gidilen klasör ve taşınan sekme projeleri değiştirebiliyor.
  const folders = useMemo(() => JSON.stringify(projectFolders(groups)), [groups]);
  useEffect(() => void findProjects(), [folders, findProjects]);
  // Komut başlayınca ve bitince beklemeden.
  useEffect(() => void refresh(), [running, refresh]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, REFRESH_MS);
    // Pencere arkadayken bir klasöre proje eklenmiş olabilir.
    const wake = () => {
      void refresh();
      void findProjects();
    };
    window.addEventListener("focus", wake);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", wake);
    };
  }, [refresh, findProjects]);

  const all = useMemo(
    () =>
      buildPorts({
        ports: ports ?? [],
        projects: projects ?? [],
        groups,
        activeGroupId,
        running,
        history,
      }),
    [ports, projects, groups, activeGroupId, running, history],
  );
  const view = filterPorts(all, query);
  const searching = query.trim() !== "";

  const goTo = (tabId: string) => useStore.getState().setActiveTab(tabId);
  const start = (project: ProjectRow, command: string) =>
    void run({ path: project.path, groupId: project.group.id }, command);

  // ------------------------------------------------------------- menüler

  const portEntries = (port: OpenPort): MenuEntry[] => {
    const url = urlOf(port);
    const secure = `https://localhost:${port.port}`;
    return [
      { kind: "item", label: t("ports.open", { url }), run: () => openUrl(url) },
      ...(url === secure
        ? []
        : ([
            { kind: "item", label: t("ports.open", { url: secure }), run: () => openUrl(secure) },
          ] satisfies MenuEntry[])),
      {
        kind: "item",
        label: t("ports.copy"),
        run: () => void navigator.clipboard.writeText(url).catch(() => {}),
      },
    ];
  };

  const portsMenu = (list: OpenPort[]): MenuEntry[] =>
    list.length === 1
      ? portEntries(list[0])
      : list.map((port) => ({
          kind: "submenu",
          label: String(port.port),
          entries: portEntries(port),
        }));

  const commandItems = (project: ProjectRow, commands: string[]): MenuEntry[] =>
    commands.map((command) => ({
      kind: "item",
      label: command,
      run: () => start(project, command),
    }));

  const projectMenu = (project: ProjectRow): MenuEntry[] => [
    ...withHeader(t("ports.start"), commandItems(project, project.starts)),
    ...withHeader(t("ports.build"), commandItems(project, project.builds)),
    ...(project.others.length > 0
      ? ([
          {
            kind: "submenu",
            label: t("ports.others"),
            entries: commandItems(project, project.others),
          },
        ] satisfies MenuEntry[])
      : []),
    { kind: "separator" },
    {
      kind: "item",
      label: t("ports.openTab"),
      run: () => {
        useStore.getState().addTab({ groupId: project.group.id, cwd: project.path });
      },
    },
    {
      kind: "item",
      label: t("common.revealFolder"),
      run: () => void api.revealInExplorer(project.path).catch(() => {}),
    },
  ];

  const serverMenu = ({ tabId, project, ports, running }: ServerRow): MenuEntry[] => [
    ...portsMenu(ports),
    ...(tabId
      ? ([
          { kind: "separator" },
          { kind: "item", label: t("ports.goToTab"), run: () => goTo(tabId) },
          {
            kind: "item",
            label: t("ports.restart"),
            disabled: !running || !!stopping[tabId],
            run: () => void restart(tabId),
          },
          {
            kind: "item",
            label: t("ports.stop"),
            danger: true,
            disabled: !running || !!stopping[tabId],
            run: () => void stop(tabId),
          },
        ] satisfies MenuEntry[])
      : []),
    ...(project ? ([{ kind: "separator" }, ...projectMenu(project)] satisfies MenuEntry[]) : []),
  ];

  // ------------------------------------------------------------ düğmeler

  const action = (
    label: string,
    icon: ReactNode,
    onClick: (e: React.MouseEvent) => void,
    extra: { className?: string; disabled?: boolean } = {},
  ) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={extra.disabled}
      className={extra.className ? `icon-btn ${extra.className}` : "icon-btn"}
      onClick={onClick}
    >
      {icon}
    </button>
  );

  const buildButton = (project: ProjectRow, quiet = false) => {
    const { builds, building, path } = project;
    if (building) {
      const label = t("ports.building", { command: building.command });
      return action(label, <SpinnerIcon size={13} />, () => goTo(building.tabId));
    }
    if (builds.length === 0) return null;
    const last = built[path];
    const [state, note] =
      last === undefined
        ? [quiet ? "quiet" : "", ""]
        : last
          ? ["ok", ` · ${t("ports.built")}`]
          : ["bad", ` · ${t("ports.buildFailed")}`];
    const [only] = builds;
    const label = builds.length === 1 ? t("ports.run", { what: t("ports.build"), command: only }) : t("ports.build");
    return action(
      label + note,
      <BuildIcon size={13} />,
      (e) =>
        builds.length === 1
          ? start(project, only)
          : menu.open(e, withHeader(t("ports.build"), commandItems(project, builds))),
      { className: state },
    );
  };

  /** Çalışan komutu yeniden başlatan ve durduran düğmeler. */
  const runButtons = (tabId: string) => {
    const waiting = !!stopping[tabId];
    return (
      <>
        {action(t("ports.restart"), <RefreshIcon size={13} />, () => void restart(tabId), {
          className: "quiet",
          disabled: waiting,
        })}
        {waiting
          ? action(t("ports.stopping"), <SpinnerIcon size={13} />, () => goTo(tabId))
          : action(t("ports.stop"), <StopIcon size={13} />, () => void stop(tabId), {
              className: "port-stop",
            })}
      </>
    );
  };

  // ------------------------------------------------------------ satırlar

  const serverRow = (row: ServerRow) => {
    const { tabId, group, ports, project, command } = row;
    return (
      <Row
        key={tabId ?? "own"}
        lead={<PortButton port={ports[0]} />}
        name={row.name || t("ports.own")}
        place={group && groupLabel(group)}
        title={[command, project?.path, access(ports)].filter(Boolean).join("\n")}
        more={ports.slice(1)}
        onOpen={tabId ? () => goTo(tabId) : undefined}
        onContextMenu={(e) => menu.open(e, serverMenu(row))}
      >
        {project && buildButton(project, true)}
        {tabId && row.running && runButtons(tabId)}
      </Row>
    );
  };

  const projectRow = (project: ProjectRow) => {
    const { serving, building, starts, outside } = project;
    const active = serving ?? building;
    const running = serving && t("ports.running", { command: serving.command });
    return (
      <Row
        key={project.path}
        lead={
          serving ? (
            <button
              type="button"
              className="port-live"
              title={running ?? undefined}
              aria-label={running ?? undefined}
              onClick={() => goTo(serving.tabId)}
            >
              <span className="board-dot busy" />
            </button>
          ) : (
            starts.length > 0 &&
            action(
              t("ports.run", { what: t("ports.start"), command: starts[0] }),
              <PlayIcon size={13} />,
              () => start(project, starts[0]),
              { className: "port-play" },
            )
          )
        }
        name={project.name}
        place={groupLabel(project.group)}
        title={project.path}
        onOpen={active ? () => goTo(active.tabId) : undefined}
        onContextMenu={(e) => menu.open(e, projectMenu(project))}
      >
        {outside.length > 0 && (
          <span className="port-outside" title={t("ports.outside")}>
            :{outside.join(" :")}
          </span>
        )}
        {buildButton(project)}
        {active && runButtons(active.tabId)}
      </Row>
    );
  };

  const programRow = (row: ProgramRow) => (
    <Row
      key={`${row.name}-${row.ports[0].port}`}
      lead={<PortButton port={row.ports[0]} />}
      name={row.name || "—"}
      place={row.detail}
      title={[row.detail || row.name, row.folder, access(row.ports)].filter(Boolean).join("\n")}
      more={row.ports.slice(1)}
      onContextMenu={(e) => menu.open(e, portsMenu(row.ports))}
    />
  );

  const access = (list: OpenPort[]) =>
    t(list.some((port) => port.exposed) ? "ports.exposed" : "ports.local");

  const section = (id: string, label: string, rows: ReactNode[], empty?: string) => {
    if (rows.length === 0 && (searching || !empty)) return null;
    const open = searching || !closed.includes(id);
    return (
      <section className="ports-part" aria-label={label}>
        <div className="board-head">
          <button
            type="button"
            className="board-toggle"
            aria-expanded={open}
            onClick={() =>
              useAgents.getState().changeMeta((meta) => togglePart(meta, "portsClosed", id))
            }
          >
            <ChevronIcon open={open} size={11} />
            <span className="board-label">{label}</span>
          </button>
          <span className="board-count">{rows.length}</span>
        </div>
        {open && (rows.length > 0 ? rows : <p className="agents-hint">{empty}</p>)}
      </section>
    );
  };

  const nothing =
    searching &&
    [view.servers, view.projects, view.computer, view.system].every((list) => list.length === 0);

  return (
    <ColumnPanel
      label={t("ports.title")}
      bar={
        <>
          <PanelSearch label={t("ports.search")} value={query} onChange={setQuery} />
          {action(t("board.refresh"), <RefreshIcon size={14} />, () => {
            void refresh();
            void findProjects();
          })}
        </>
      }
    >
      <div className="ports-list">
        {/* İlk okuma bitmeden "açık port yok" yazmasın. */}
        {ports && projects && (
          <>
            {section("tabs", t("ports.tabs"), view.servers.map(serverRow), t("ports.none"))}
            {section("projects", t("ports.projects"), view.projects.map(projectRow))}
            {section("computer", t("ports.computer"), view.computer.map(programRow))}
            {section("system", t("ports.system"), view.system.map(programRow))}
          </>
        )}
        {nothing && <p className="agents-hint">{t("ports.noMatch")}</p>}
      </div>
      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
    </ColumnPanel>
  );
}

function Row({
  lead,
  name,
  place,
  title,
  more = [],
  onOpen,
  onContextMenu,
  children,
}: {
  lead: ReactNode;
  name: string;
  place?: string | null;
  title: string;
  more?: OpenPort[];
  onOpen?: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  children?: ReactNode;
}) {
  const rest = more.slice(MORE_PORTS).map(({ port }) => port);
  return (
    <div className="port-row" title={title} onContextMenu={onContextMenu}>
      <span className="port-lead">{lead}</span>
      {onOpen ? (
        <button type="button" className="port-name" onClick={onOpen}>
          {name}
        </button>
      ) : (
        <span className="port-name">{name}</span>
      )}
      {/* Grupla projenin adı aynıysa ikinci kez yazılmıyor. */}
      <span className="board-place">{place === name ? "" : place}</span>
      {more.length > 0 && (
        <span className="port-more">
          {more.slice(0, MORE_PORTS).map((port) => (
            <PortButton key={`${port.port}-${port.pid}`} port={port} />
          ))}
          {rest.length > 0 && (
            <button
              type="button"
              className="port-no"
              title={rest.join(", ")}
              onClick={onContextMenu}
            >
              +{rest.length}
            </button>
          )}
        </span>
      )}
      {children && <span className="port-actions">{children}</span>}
    </div>
  );
}

function PortButton({ port }: { port: OpenPort }) {
  const t = useT();
  const url = urlOf(port);
  return (
    <button
      type="button"
      className="port-no"
      title={t("ports.open", { url })}
      onClick={() => openUrl(url)}
    >
      {port.port}
    </button>
  );
}

const openUrl = (url: string) => void api.openExternal(url).catch(() => {});

/** Sunucunun sekmesine yazdığı adres (`https` olabilir), yoksa `http`. */
function urlOf({ port, tabId }: OpenPort): string {
  const urls = (tabId && sessions.get(tabId)?.runUrls()) || [];
  return urls.find((url) => url.endsWith(`:${port}`)) ?? `http://localhost:${port}`;
}

function withHeader(label: string, entries: MenuEntry[]): MenuEntry[] {
  return entries.length > 0 ? [{ kind: "header", label }, ...entries] : [];
}

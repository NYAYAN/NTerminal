import { useEffect, useState, type ReactNode } from "react";

import { formatWhen } from "../lib/format";
import { useT } from "../lib/i18n";
import { canShare, isEnding, isMoving, type PortItem } from "../lib/portItems";
import { commandName, isHotReload, type ProjectRow } from "../lib/projects";
import { usePorts } from "../store/usePorts";
import { sessions, useStore } from "../store/useStore";
import { outputTail } from "../terminal/outputTail";
import type { MenuEntry } from "./ContextMenu";
import {
  ArrowIcon,
  BuildIcon,
  FlameIcon,
  FolderIcon,
  GearIcon,
  GlobeIcon,
  OpenAppIcon,
  PlayIcon,
  RefreshIcon,
  StopIcon,
  TerminalIcon,
} from "./Icons";
import {
  buildMenu,
  buildProject,
  goToTab,
  hotReloadAction,
  networkUrlOf,
  openMcpSettings,
  openTabIn,
  openUrl,
  restartTab,
  revealFolder,
  runCommand,
  shareApp,
  stopOf,
  unshareApp,
  urlOf,
} from "./portActions";
import { CopyTool, Place, STATE_LABEL, Tool, uptime } from "./PortParts";

const OUTPUT_LINES = 8;
const OUTPUT_MS = 1000;

type OnMenu = (event: React.MouseEvent, entries: MenuEntry[]) => void;

/** Seçilen satırın ayrıntısı. */
export function PortDetail({
  item,
  openedWith,
  onBack,
  onMenu,
}: {
  item: PortItem;
  /** Onunla birlikte ağa açılanlar. */
  openedWith: { port: number; name: string }[];
  /** Dar sayfada listenin üstünde duruyor; oraya dönen düğme. */
  onBack?: () => void;
  onMenu: OnMenu;
}) {
  const t = useT();
  const launched = usePorts((s) => (item.project ? s.launched[item.project.path] : undefined));
  const { name, state, ports, tabId, project, part } = item;
  const own = part === "tabs" && !tabId;
  const building = state === "idle" && project?.building;
  // Duran projede sayfadan son başlatılanın çıktısı: derleme neden bozulmuş, test ne demiş.
  const outputTab = tabId ?? project?.building?.tabId ?? launched;
  const time = uptime(tabId);
  const chip = state === "running" ? " on" : building || isMoving(item) ? " wait" : "";
  return (
    <aside className={onBack ? "ports-detail over" : "ports-detail"} aria-label={t("ports.detail")}>
      {onBack && (
        <button type="button" className="ports-back" onClick={onBack}>
          <ArrowIcon dir="left" size={14} />
          {t("ports.backToList")}
        </button>
      )}
      <header>
        <h2 title={name}>{name}</h2>
        <span className={`ports-chip${chip}`}>
          {t(building ? "ports.building" : STATE_LABEL[state])}
        </span>
        <p>
          {state === "outside" ? t("ports.outside") : <Place item={item} />}
          {time && <span>· {time}</span>}
        </p>
      </header>
      {ports.length > 0 && <Address item={item} />}
      <div className="ports-buttons">
        {own ? (
          <Button icon={<GearIcon size={14} />} label={t("ports.ownSettings")} onClick={openMcpSettings} />
        ) : (
          <Actions item={item} onMenu={onMenu} />
        )}
      </div>
      <Facts item={item} openedWith={openedWith} />
      {outputTab && <Output key={outputTab} tabId={outputTab} />}
      {project && <Commands project={project} />}
    </aside>
  );
}

/** Bu bilgisayardaki adresi, altında ağdaki adresi ve ağdan erişimin anahtarı. */
function Address({ item }: { item: PortItem }) {
  const t = useT();
  const lan = usePorts((s) => s.lan);
  const [busy, setBusy] = useState(false);
  const [port] = item.ports;
  const url = urlOf(port);
  const network = networkUrlOf(port, lan);
  const change = async () => {
    if (busy) return;
    setBusy(true);
    await (network ? unshareApp(item) : shareApp(item));
    setBusy(false);
  };
  return (
    <div className="ports-address">
      <div>
        <span>{url}</span>
        <CopyTool text={url} />
      </div>
      {canShare(item) && (network || !port.exposed) && (
        <div className={network ? "ports-lan on" : "ports-lan"}>
          <GlobeIcon size={14} />
          <span>{network ?? t("ports.lanOff")}</span>
          {network && <CopyTool label="ports.lanCopy" text={network} />}
          {port.exposed ? (
            <em>{t("ports.lanAlready")}</em>
          ) : (
            <button
              type="button"
              role="switch"
              className="switch"
              title={t("ports.lan")}
              aria-label={t("ports.lan")}
              aria-checked={!!network}
              // `disabled` olsaydı odak düğmeden kaçardı.
              aria-disabled={busy}
              disabled={isMoving(item)}
              onClick={() => void change()}
            />
          )}
        </div>
      )}
    </div>
  );
}

function Button({
  icon,
  label,
  title,
  onClick,
  primary,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  title?: string;
  onClick: (event: React.MouseEvent) => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={primary ? "primary" : "outline"}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      {label}
    </button>
  );
}

function Actions({ item, onMenu }: { item: PortItem; onMenu: OnMenu }) {
  const t = useT();
  const { state, ports, tabId, project, folder, stoppable } = item;
  const start = state === "idle" ? project?.starts[0] : undefined;
  const stop = stopOf(item);
  const hot = hotReloadAction(item);
  const fixed = tabId ? !stoppable || isEnding(item) : false;
  return (
    <>
      {ports.length > 0 && (
        <Button
          primary={!!project || state !== "outside"}
          icon={<OpenAppIcon size={14} />}
          label={t("ports.openBrowser")}
          disabled={isMoving(item)}
          onClick={() => openUrl(urlOf(ports[0]))}
        />
      )}
      {project && start && (
        <Button
          primary
          icon={<PlayIcon size={13} />}
          label={t("ports.start")}
          onClick={() => runCommand(project, start)}
        />
      )}
      {hot && hot.command !== start && (
        <Button
          icon={<FlameIcon size={14} />}
          label={t("ports.hotReload")}
          title={t(state === "idle" ? "ports.hotStartTitle" : "ports.hotSwitchTitle", {
            command: hot.command,
          })}
          onClick={hot.run}
        />
      )}
      {project && !project.building && project.builds.length > 0 && (
        <Button
          icon={<BuildIcon size={14} />}
          label={t("ports.build")}
          disabled={isMoving(item)}
          onClick={(e) =>
            project.builds.length === 1
              ? buildProject(project, project.builds[0])
              : onMenu(e, buildMenu(project))
          }
        />
      )}
      {tabId && (
        <Button
          icon={<RefreshIcon size={14} />}
          label={t("ports.restart")}
          disabled={fixed}
          onClick={() => restartTab(tabId)}
        />
      )}
      {stop && (
        <Button
          icon={<StopIcon size={13} />}
          label={t("ports.stop")}
          disabled={stop.disabled}
          onClick={stop.run}
        />
      )}
      {state === "outside" && folder && (
        <Button
          icon={<TerminalIcon size={14} />}
          label={t("ports.openTab")}
          onClick={() => openTabIn(folder, item.group?.id)}
        />
      )}
    </>
  );
}

function Facts({
  item,
  openedWith,
}: {
  item: PortItem;
  openedWith: { port: number; name: string }[];
}) {
  const t = useT();
  const { ports, helpers, folder, command, project, state } = item;
  const built = usePorts((s) => (project ? s.built[project.path] : undefined));
  const [first, ...others] = ports;
  const exposed = ports.some((port) => port.exposed);
  const pids = [...new Set(ports.map(({ pid }) => pid))].filter(Boolean);
  return (
    <dl className="ports-facts">
      {command && state !== "outside" && (
        <Fact name={t("ports.colCommand")}>
          <Text mono>{command}</Text>
          {state === "running" && isHotReload(command) && (
            <span className="ports-hot" title={t("ports.hotOn")}>
              <FlameIcon size={13} />
              {t("ports.hotReload")}
            </span>
          )}
        </Fact>
      )}
      {folder && (
        <Fact name={t("ports.colFolder")}>
          <Text mono>{folder}</Text>
          <Tool
            label={t("common.revealFolder")}
            icon={<FolderIcon size={14} />}
            onClick={() => revealFolder(folder)}
          />
        </Fact>
      )}
      {/* Anahtarı olanın erişimi adresinin altında yazıyor. */}
      {first && (exposed || !canShare(item)) && (
        <Fact name={t("ports.colAccess")}>
          <Text warn={exposed}>
            {t(
              !exposed
                ? "ports.local"
                : first.exposed && canShare(item)
                  ? "ports.lanItself"
                  : "ports.exposed",
            )}
          </Text>
        </Fact>
      )}
      {openedWith.length > 0 && (
        <Fact name={t("ports.lanWith")}>
          <span className="ports-with">
            {openedWith.map(({ port, name }) => (
              <span key={port}>
                {name} <span className="mono">:{port}</span>
              </span>
            ))}
          </span>
        </Fact>
      )}
      {first && (first.process || pids.length > 0) && (
        <Fact name={t("ports.colProcess")}>
          <Text mono>
            {[
              first.process,
              pids.length > 1 ? t("ports.processes", { n: pids.length }) : pids[0] && `PID ${pids[0]}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Fact>
      )}
      {others.length > 0 && (
        <Fact name={t("ports.otherPorts")}>
          <span className="ports-others">
            {others.map((port) => (
              <button
                key={`${port.port}-${port.pid}`}
                type="button"
                title={t("ports.open", { url: urlOf(port) })}
                onClick={() => openUrl(urlOf(port))}
              >
                :{port.port}
              </button>
            ))}
          </span>
        </Fact>
      )}
      {helpers.length > 0 && (
        <Fact name={t("ports.helperPorts")}>
          <span className="ports-dim" title={t("ports.helperTitle")}>
            {helpers.map(({ port }) => `:${port}`).join(" ")}
          </span>
        </Fact>
      )}
      {built && (
        <Fact name={t("ports.colBuild")}>
          <Text err={!built.ok}>
            {`${t(built.ok ? "ports.built" : "ports.buildFailed")} · ${formatWhen(built.at)}`}
          </Text>
        </Fact>
      )}
    </dl>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </>
);

function Text({
  children,
  mono,
  warn,
  err,
}: {
  children: string;
  mono?: boolean;
  warn?: boolean;
  err?: boolean;
}) {
  const className = [mono && "mono", warn && "warn", err && "err"].filter(Boolean).join(" ");
  return (
    <span className={className || undefined} title={children}>
      {children}
    </span>
  );
}

/** Sekmenin son satırları, terminaldeki renkleriyle. */
function Output({ tabId }: { tabId: string }) {
  const t = useT();
  const [, redraw] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) redraw((n) => n + 1);
    }, OUTPUT_MS);
    return () => window.clearInterval(timer);
  }, []);
  const session = sessions.get(tabId);
  const lines = session ? outputTail(session.term, session.outputRange(), OUTPUT_LINES) : [];
  if (!session) return null;
  return (
    <section>
      <div className="ports-head">
        <h3>{t("ports.output")}</h3>
        <button type="button" onClick={() => goToTab(tabId)}>
          {t("ports.goToTab")}
          <ArrowIcon dir="right" size={14} />
        </button>
      </div>
      {lines.length > 0 && (
        <div className="ports-output" style={{ color: session.term.options.theme?.foreground }}>
          {lines.map((runs, at) => (
            <div key={at}>
              {runs.map(({ text, color, bold, dim }, index) => (
                <span
                  key={index}
                  style={{
                    color: color ?? undefined,
                    fontWeight: bold ? 700 : undefined,
                    opacity: dim ? 0.6 : undefined,
                  }}
                >
                  {text}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Commands({ project }: { project: ProjectRow }) {
  const t = useT();
  const running = useStore((s) => s.running);
  const groups = useStore((s) => s.groups);
  const launched = usePorts((s) => s.launched[project.path]);
  const { starts, builds, others, serving, building, scripts } = project;
  const last = groups.flatMap(({ tabs }) => tabs).find(({ id }) => id === launched);
  const active = [
    serving?.command,
    building?.command,
    last && running[last.id] ? last.lastCommand : null,
  ];
  return (
    <section>
      <h3>{t("ports.commands")}</h3>
      <ul className="ports-commands">
        {[...starts, ...builds, ...others].map((command) => (
          <li key={command}>
            <span title={command}>{commandName(command)}</span>
            <span className="ports-dim mono" title={scripts[command] ?? command}>
              {scripts[command] ?? command}
            </span>
            {active.includes(command) ? (
              <span className="ports-live">
                <span className="ports-dot" />
                {t("ports.stateRunning")}
              </span>
            ) : (
              <Tool
                label={t("ports.runCommand", { command })}
                icon={<PlayIcon size={13} />}
                onClick={() =>
                  builds.includes(command)
                    ? buildProject(project, command)
                    : runCommand(project, command)
                }
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

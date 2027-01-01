import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";

import { formatAgo, formatFullDate } from "../lib/format";
import { useT } from "../lib/i18n";
import type { MsgKey } from "../lib/messages";
import { isEnding, isMoving, isOnNetwork, type Part, type PortItem } from "../lib/portItems";
import { usePorts } from "../store/usePorts";
import type { MenuEntry } from "./ContextMenu";
import {
  BuildIcon,
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  GearIcon,
  GlobeIcon,
  MoreIcon,
  OpenAppIcon,
  PlayIcon,
  RefreshIcon,
  SpinnerIcon,
  StopIcon,
} from "./Icons";
import {
  buildMenu,
  buildProject,
  goToTab,
  itemMenu,
  openMcpSettings,
  openUrl,
  restartTab,
  runCommand,
  stopOf,
  urlOf,
} from "./portActions";
import { CopyTool, PART_LABEL, Place, STATE_LABEL, Tool, uptime } from "./PortParts";

/** Ad, komut, yer, durum ve sondaki sayı. */
type Columns = readonly [MsgKey, MsgKey, MsgKey, MsgKey, MsgKey];

const PROGRAM: Columns = [
  "ports.colProgram",
  "ports.colProcess",
  "ports.colFolder",
  "ports.colAccess",
  "ports.colPid",
];
const COLUMNS: Record<Part, Columns> = {
  tabs: [
    "ports.colName",
    "ports.colCommand",
    "ports.colTab",
    "ports.colAccess",
    "ports.colUptime",
  ],
  projects: [
    "ports.colName",
    "ports.colStart",
    "ports.colGroup",
    "ports.colBuild",
    "ports.colWhen",
  ],
  computer: PROGRAM,
  system: PROGRAM,
};

/** Yeri değişen satıra bu kadar süre (ms) fareyle basılamıyor. */
const SETTLE_MS = 300;

interface RowProps {
  item: PortItem;
  wide: boolean;
  slim: boolean;
  selected: boolean;
  onSelect: (item: PortItem) => void;
  onMenu: (event: MouseEvent, entries: MenuEntry[]) => void;
}

/**
 * Bir bölümün tablosu. Bölümün adı ilk sütunun başlığında; satırların asıl işi
 * (port ya da "Başlat") bütün bölümlerde onun altında, aynı hizada.
 *
 * `wide` değilse komut adın altına iniyor, erişim ve derleme sütunu kalkıyor.
 * `slim`: Sıkı'nın dar listesi; satır tek satır kalıyor, yer ve süre sütunu
 * kalkıyor.
 */
export function PortTable({
  part,
  top,
  items,
  open,
  counted,
  selected,
  onToggle,
  ...row
}: {
  part: Part;
  /** Üstündeki satır ve başlık sayısı. */
  top: number;
  items: PortItem[];
  open: boolean;
  /** Süzgeç ekranda değilken satır sayısı başlıkta. */
  counted: boolean;
  selected: string | null;
  onToggle: () => void;
} & Omit<RowProps, "item" | "selected">) {
  const t = useT();
  const { wide, slim } = row;
  const [name, command, place, state, last] = COLUMNS[part];
  return (
    <table className="ports-table" aria-label={t(PART_LABEL[part])}>
      <thead>
        <tr>
          <th scope="col" className="ports-lead">
            <button type="button" className="ports-toggle" aria-expanded={open} onClick={onToggle}>
              {t(PART_LABEL[part])}
              {counted && <span className="ports-count">{items.length}</span>}
              <ChevronIcon open={open} size={13} />
            </button>
          </th>
          <th scope="col">{open && t(name)}</th>
          {wide && <th scope="col">{open && t(command)}</th>}
          {!slim && <th scope="col">{open && t(place)}</th>}
          {wide && (
            <th scope="col" className="ports-state">
              {open && t(state)}
            </th>
          )}
          {!slim && (
            <th scope="col" className="ports-last">
              {open && t(last)}
            </th>
          )}
          <th scope="col" className="ports-tools" aria-label={t("ports.actions")} />
        </tr>
      </thead>
      {open && (
        <tbody>
          {items.map((item, at) => (
            <Row
              key={item.key}
              item={item}
              place={top + at}
              selected={item.key === selected}
              {...row}
            />
          ))}
          {items.length === 0 && (
            <tr>
              <td colSpan={wide && !slim ? 7 : 5} className="ports-empty">
                {t("ports.none")}
              </td>
            </tr>
          )}
        </tbody>
      )}
    </table>
  );
}

/**
 * Farenin altına yeni kayan satıra tıklamak sayılmıyor.
 *
 * ÖLÇÜLEN HATA: sunucuları art arda durdururken ilk satır bölümünden çıkıyor,
 * alttakiler bir satır yukarı geliyordu; tam o anda basılan "Durdur" başka bir
 * sunucuyu durduruyordu (üç denemede iki kez). Klavyenin tıklaması (`detail`
 * sıfır) odaktaki satıra gidiyor, onun hedefi kaymıyor.
 */
function useSettled(place: number): (event: MouseEvent) => void {
  const movedAt = useRef(0);
  useLayoutEffect(() => {
    movedAt.current = performance.now();
  }, [place]);
  return (event) => {
    if (event.detail > 0 && performance.now() - movedAt.current < SETTLE_MS) event.stopPropagation();
  };
}

function Row({ place, ...props }: RowProps & { place: number }) {
  const t = useT();
  const { item, wide, slim, selected, onSelect, onMenu } = props;
  const settled = useSettled(place);
  const { tabId, part } = item;
  const { text, mono } = commandText(item, t);
  const command = (
    <span className={mono ? "ports-dim mono" : "ports-dim"} title={text}>
      {text}
    </span>
  );
  return (
    <tr
      className={selected ? "ports-row sel" : "ports-row"}
      onClickCapture={settled}
      onClick={() => onSelect(item)}
      onDoubleClick={tabId ? () => goToTab(tabId) : undefined}
      onContextMenu={(e) => onMenu(e, itemMenu(item))}
    >
      <td className="ports-lead">
        <Lead {...props} />
      </td>
      <th scope="row">
        <button type="button" className="ports-name" aria-pressed={selected}>
          {item.name}
        </button>
        {!wide && command}
      </th>
      {wide && <td>{command}</td>}
      {!slim && (
        <td>
          <Place item={item} />
        </td>
      )}
      {wide && (
        <td>{part === "projects" ? <LastBuild item={item} /> : <Access item={item} />}</td>
      )}
      {!slim && (
        <td className="ports-last">
          <Last {...props} />
        </td>
      )}
      {/* Düğmeye basmak satırı seçmiyor: dar sayfada ayrıntı üstüne açılırdı. */}
      <td
        className="ports-tools"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Tools {...props} />
      </td>
    </tr>
  );
}

/** Portu olanın portu, duran projenin "Başlat"ı, geçiştekinin ne yaptığı. */
function Lead({ item, wide, onSelect }: RowProps) {
  const t = useT();
  const { state, ports, project } = item;
  const label = t(STATE_LABEL[state]);
  if (isMoving(item)) {
    return (
      <span className="ports-wait">
        <SpinnerIcon size={14} />
        {label}
      </span>
    );
  }
  if (ports.length > 0) {
    const rest = ports.slice(1).map(({ port }) => `:${port}`);
    return (
      <>
        <span className={state === "running" ? "ports-badge on" : "ports-badge"}>
          :{ports[0].port}
        </span>
        {rest.length > 0 && (
          <span className="ports-more" title={rest.join(" ")}>
            +{rest.length}
          </span>
        )}
        {!wide && <Access item={item} short />}
      </>
    );
  }
  if (state === "running") {
    return (
      <span className="ports-live">
        <span className="ports-dot" />
        {label}
      </span>
    );
  }
  const command = project?.starts[0];
  if (!project || !command) return null;
  const run = t("ports.run", { what: t("ports.start"), command });
  return (
    <button
      type="button"
      className="ports-start"
      title={run}
      aria-label={run}
      onClick={(e) => {
        e.stopPropagation();
        // Geniş sayfada başlayanın ayrıntısı yanda görünsün.
        if (wide) onSelect(item);
        runCommand(project, command);
      }}
    >
      <PlayIcon size={13} />
      {t("ports.start")}
    </button>
  );
}

/** Satırın komutu; programda sürecin adı. */
function commandText(item: PortItem, t: ReturnType<typeof useT>): { text: string; mono: boolean } {
  const { state, part, tabId, ports, command } = item;
  if (part === "tabs" && !tabId) return { text: t("ports.ownCommand"), mono: false };
  if (part === "projects" && state === "outside") return { text: t("ports.outside"), mono: false };
  if (part === "computer" || part === "system") return { text: ports[0].process, mono: true };
  return { text: command ?? "", mono: true };
}

function Access({ item, short = false }: { item: PortItem; short?: boolean }) {
  const t = useT();
  const lan = usePorts((s) => s.lan);
  const exposed = item.ports.some((port) => isOnNetwork(port, lan));
  if (short && !exposed) return null;
  return (
    <span
      className={exposed ? "ports-flag warn" : "ports-flag"}
      title={t(exposed ? "ports.exposed" : "ports.local")}
    >
      {exposed && <GlobeIcon size={13} />}
      {!short && t(exposed ? "ports.exposedShort" : "ports.localShort")}
    </span>
  );
}

function LastBuild({ item: { project }, short = false }: { item: PortItem; short?: boolean }) {
  const t = useT();
  const built = usePorts((s) => (project ? s.built[project.path] : undefined));
  if (!project?.building && !built) return short ? null : <span className="ports-flag">—</span>;
  const label = t(
    project?.building ? "ports.building" : built?.ok ? "ports.built" : "ports.buildFailed",
  );
  const Icon = project?.building ? SpinnerIcon : built?.ok ? CheckIcon : CloseIcon;
  const failed = !project?.building && !built?.ok;
  return (
    <span
      className={failed ? "ports-flag err" : "ports-flag"}
      title={project?.building?.command ?? label}
    >
      <Icon size={13} />
      {!short && label}
    </span>
  );
}

/** Çalışma süresi, son derlemenin zamanı ya da sürecin numarası. */
function Last({ item, wide }: RowProps) {
  const t = useT();
  const { part, project, ports, tabId } = item;
  const built = usePorts((s) => (project ? s.built[project.path] : undefined));
  if (part === "tabs") return uptime(tabId);
  if (part === "projects") {
    return (
      <span className="ports-when" title={built && formatFullDate(built.at)}>
        {!wide && <LastBuild item={item} short />}
        {built && !project?.building && formatAgo(built.at)}
      </span>
    );
  }
  // Sistemin aynı adlı süreçleri tek satırda.
  const pids = new Set(ports.map(({ pid }) => pid));
  return pids.size > 1 ? t("ports.processes", { n: pids.size }) : ports[0].pid || "—";
}

/** Satırın sonundaki düğmeler; hepsi aynı boyda, sağdan hizalı. */
function Tools({ item, wide, onMenu }: RowProps) {
  const t = useT();
  const { ports, tabId, project, part, stoppable } = item;
  if (part === "tabs" && !tabId) {
    return (
      <Tool
        always
        label={t("ports.ownSettings")}
        icon={<GearIcon size={15} />}
        onClick={openMcpSettings}
      />
    );
  }
  const tools: ReactNode[] = [];
  const add = (
    label: string,
    icon: ReactNode,
    onClick: (event: MouseEvent) => void,
    disabled?: boolean,
  ) => tools.push(<Tool key={label} {...{ label, icon, onClick, disabled }} />);

  if (ports.length > 0 && !isMoving(item)) {
    const url = urlOf(ports[0]);
    if (item.state === "outside" && wide) tools.push(<CopyTool key="copy" text={url} />);
    add(t("ports.openBrowser"), <OpenAppIcon size={15} />, () => openUrl(url));
  }
  if (project && project.builds.length > 0 && !project.building && (wide || !tabId)) {
    const [only, ...others] = project.builds;
    const run = t("ports.run", { what: t("ports.build"), command: only });
    add(
      others.length > 0 ? t("ports.build") : run,
      <BuildIcon size={15} />,
      (e) => (others.length > 0 ? onMenu(e, buildMenu(project)) : buildProject(project, only)),
      isMoving(item),
    );
  }
  if (tabId && wide) {
    const fixed = !stoppable || isEnding(item);
    add(t("ports.restart"), <RefreshIcon size={15} />, () => restartTab(tabId), fixed);
  }
  const stop = stopOf(item);
  if (stop) add(t("ports.stop"), <StopIcon size={13} />, stop.run, stop.disabled);
  if (project) {
    tools.push(
      <Tool
        key="more"
        always
        label={t("ports.more")}
        icon={<MoreIcon size={15} />}
        onClick={(e) => onMenu(e, itemMenu(item))}
      />,
    );
  }
  return tools;
}

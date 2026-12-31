import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";

import { togglePart } from "../lib/agentMeta";
import { columnHidden } from "../lib/design";
import { useT } from "../lib/i18n";
import {
  findSelected,
  openedWith,
  PARTS,
  portItems,
  withHeldPorts,
  type Part,
  type PortItem,
  type Selection,
} from "../lib/portItems";
import { buildPorts, projectFolders } from "../lib/projects";
import { useAgents } from "../store/useAgents";
import { announcedPorts, usePorts } from "../store/usePorts";
import { useStore } from "../store/useStore";
import { PanelSearch } from "./ColumnPanel";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import { focusPageSearch, focusWorkArea } from "./focusWorkArea";
import { ArrowIcon, RefreshIcon } from "./Icons";
import { PortDetail } from "./PortDetail";
import { PART_LABEL } from "./PortParts";
import { PortTable } from "./PortTable";
import { SidebarToggle } from "./SidebarToggle";

const REFRESH_MS = 2000;

/** Genişlik eşikleri (rem): arayüz yazısı büyüdükçe sütunlar da genişliyor. */
const BESIDE = 77;
const WIDE = 58;
const FILTER = 63;
/** Ayrıntının genişliği (`.ports-detail`): küçük yazıda da düğmeleri tek satırda. */
const detailWidth = (rem: number) => Math.max(30, 390 / rem);

/**
 * Portlar ve projeler (İSTEK: "açık portlara bakmak istediğimde daracık alanda
 * gösteriyoruz sağ taraf kullanılmayan bir alan oluyor"; "projeleri start et,
 * build et, durdur").
 *
 * Terminalin ÜSTÜNDE tam sayfa: altındaki terminalin ölçüsü değişmiyor, kabuk
 * ekranı yeniden çizmiyor. Bir proje TEK satır: portu açılınca üste çıkıyor,
 * kapanınca yerine dönüyor.
 */
export function PortsPage() {
  const t = useT();
  const groups = useStore((s) => s.groups);
  // Açılıştaki grup: buradan başlatmak sekmeyi etkin yapıyor, satırlar yer değiştirmesin.
  const [activeGroupId] = useState(() => useStore.getState().activeGroupId);
  const running = useStore((s) => s.running);
  const history = useStore((s) => s.suggestHistory);
  const closed = useAgents((s) => s.meta.portsClosed);
  // Kokpit'te sayfa sütunun da üstünde: gizli mi değil mi görünmüyor.
  const showToggle = useStore(
    ({ settings: { appearance }, ui }) =>
      appearance.design !== "kokpit" && columnHidden(appearance, ui.column),
  );
  const { ports, projects, waiting, lan } = usePorts();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Part | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  /** Dar sayfada ayrıntı listenin üstünde açılıyor. */
  const [detailOpen, setDetailOpen] = useState(false);
  const menu = useContextMenu();
  const page = useRef<HTMLElement>(null);
  const rem = useStore((s) => s.settings.appearance.uiFontSize);
  const width = useWidth(page) / rem;
  usePortsRefresh();

  const beside = width >= BESIDE;
  const wide = (beside ? width - detailWidth(rem) : width) >= WIDE;
  const filtered = width >= FILTER;

  const view = useMemo(
    () =>
      buildPorts({
        ports: withHeldPorts(ports ?? [], waiting),
        projects: projects ?? [],
        groups,
        activeGroupId,
        running,
        history,
        announced: announcedPorts,
      }),
    [ports, projects, waiting, groups, activeGroupId, running, history],
  );
  const items = portItems(view, waiting, query);
  const searching = query.trim() !== "";
  const only = filtered ? filter : null;
  const parts = PARTS.filter(
    (part) =>
      (!only || part === only) && (items[part].length > 0 || (part === "tabs" && !searching)),
  );
  const isOpen = (part: Part) => searching || part === only || !closed.includes(part);
  const rows = parts.filter(isOpen).flatMap((part) => items[part]);
  // Başlık ve satırlar; boş bölümün "açık port yok"u da bir satır.
  const lines = parts.map((part) => (isOpen(part) ? 1 + Math.max(1, items[part].length) : 1));
  // İlk okuma bitmeden "açık port yok" yazmasın.
  const loaded = ports !== null && projects !== null;

  const chosen = findSelected(rows, selection);
  const shown = beside ? (chosen ?? rows[0] ?? null) : detailOpen ? chosen : null;

  const select = (item: PortItem) => {
    setSelection({ key: item.key, path: item.project?.path ?? null });
    if (!beside) setDetailOpen(true);
  };
  const focusRow = (at: number) =>
    page.current?.querySelectorAll<HTMLElement>(".ports-name")[at]?.focus();
  const closeDetail = () => {
    setDetailOpen(false);
    focusRow(shown ? rows.indexOf(shown) : 0);
  };

  const openMenu = (event: MouseEvent, entries: MenuEntry[]) => {
    if (event.type === "contextmenu") return menu.open(event, entries);
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    menu.openAt(left, bottom + 4, entries);
  };

  useEffect(() => {
    // İlk satır seçili kalsın: üstüne yeni bir port gelince ayrıntı ona atlamasın.
    if (loaded && beside && !selection && rows[0]) select(rows[0]);
    // Odaktaki düğme satırıyla birlikte silinince odak sayfaya dönüyor.
    if (document.activeElement === document.body) page.current?.focus();
  });
  useEffect(() => {
    if (!detailOpen || beside) return;
    page.current?.querySelector<HTMLElement>(".ports-back")?.focus();
  }, [detailOpen, beside]);
  useEffect(() => {
    if (!page.current?.contains(document.activeElement)) page.current?.focus();
    return () => {
      if (document.activeElement === document.body) focusWorkArea();
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    const target = event.target as HTMLElement;
    const searchBox = target.tagName === "INPUT";
    if (key === "Escape" && !beside && shown) {
      event.stopPropagation();
      closeDetail();
      return;
    }
    if (!searchBox && key.length === 1 && key !== " ") {
      // Harf aramaya gidiyor: odak tuş basılırken geçince kutuya yazılıyor.
      focusPageSearch();
      return;
    }
    const focused = [...(page.current?.querySelectorAll(".ports-name") ?? [])].indexOf(target);
    const last = rows.length - 1;
    const from = focused >= 0 ? focused : searchBox || !shown ? -1 : rows.indexOf(shown);
    const at = searchBox
      ? key === "ArrowDown" || (key === "Enter" && searching)
        ? 0
        : null
      : key === "ArrowDown"
        ? Math.min(last, from + 1)
        : key === "ArrowUp"
          ? Math.max(0, from - 1)
          : key === "Home"
            ? 0
            : key === "End"
              ? last
              : null;
    if (at === null || !rows[at]) return;
    event.preventDefault();
    if (beside || shown) select(rows[at]);
    focusRow(at);
  };

  const refresh = () => {
    void usePorts.getState().refresh();
    void usePorts.getState().findProjects();
  };

  return (
    <>
      <section
        ref={page}
        className="page"
        aria-label={t("ports.title")}
        tabIndex={-1}
        data-owns-escape={!beside && shown ? "" : undefined}
        onKeyDown={onKeyDown}
      >
        <div className="page-bar">
          {showToggle && <SidebarToggle />}
          <button
            type="button"
            className="icon-btn"
            title={t("ports.back")}
            aria-label={t("ports.back")}
            onClick={() => useStore.getState().closePage()}
          >
            <ArrowIcon dir="left" size={16} />
          </button>
          <h1>{t("ports.title")}</h1>
          {filtered && loaded && (
            <div className="seg" role="group" aria-label={t("ports.part")}>
              {([null, ...PARTS] as const).map((part) => {
                const count = part
                  ? items[part].length
                  : PARTS.reduce((sum, id) => sum + items[id].length, 0);
                return (
                  <button
                    key={part ?? "all"}
                    type="button"
                    className={filter === part ? "on" : undefined}
                    aria-pressed={filter === part}
                    onClick={() => setFilter(part)}
                  >
                    {t(part ? PART_LABEL[part] : "ports.all")}
                    <span className="ports-count">{count}</span>
                  </button>
                );
              })}
            </div>
          )}
          <span className="spacer" />
          <PanelSearch label={t("ports.search")} value={query} onChange={setQuery} />
          <button
            type="button"
            className="icon-btn"
            title={t("board.refresh")}
            aria-label={t("board.refresh")}
            onClick={refresh}
          >
            <RefreshIcon size={15} />
          </button>
        </div>
        <div className="ports-body">
          <div className={wide ? "ports-list" : "ports-list narrow"}>
            {loaded &&
              parts.map((part, at) => (
                <PortTable
                  key={part}
                  part={part}
                  top={lines.slice(0, at).reduce((sum, count) => sum + count, 0)}
                  items={items[part]}
                  open={isOpen(part)}
                  wide={wide}
                  counted={!filtered}
                  selected={shown?.key ?? null}
                  onToggle={() =>
                    useAgents.getState().changeMeta((meta) => togglePart(meta, "portsClosed", part))
                  }
                  onSelect={select}
                  onMenu={openMenu}
                />
              ))}
            {loaded && parts.length === 0 && <p className="ports-empty">{t("ports.noMatch")}</p>}
          </div>
          {shown && (
            <PortDetail
              key={shown.project?.path ?? shown.key}
              item={shown}
              openedWith={openedWith(shown, view, lan)}
              onBack={beside ? undefined : closeDetail}
              onMenu={openMenu}
            />
          )}
        </div>
      </section>
      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
    </>
  );
}

/** Sayfa açıkken okunanlar; kapanınca hiçbir şey okunmuyor. */
function usePortsRefresh() {
  const groups = useStore((s) => s.groups);
  const running = useStore((s) => s.running);
  const projects = usePorts((s) => s.projects);
  const { refresh, findProjects, findBuilds } = usePorts.getState();
  // `cd` ile gidilen klasör ve taşınan sekme projeleri değiştirebiliyor.
  const folders = useMemo(() => JSON.stringify(projectFolders(groups)), [groups]);
  useEffect(() => void findProjects(), [folders, findProjects]);
  // Komut başlayınca ve bitince beklemeden.
  useEffect(() => void refresh(), [running, refresh]);
  useEffect(() => void findBuilds(), [running, projects, findBuilds]);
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
}

/** Öğenin genişliği (piksel); ölçülemiyorsa sonsuz. */
function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(Infinity);
  useLayoutEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const measure = () => setWidth(ref.current?.clientWidth || Infinity);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

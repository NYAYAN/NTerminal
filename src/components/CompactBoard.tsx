import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

import { useT } from "../lib/i18n";
import type { MsgKey } from "../lib/messages";
import { useStore } from "../store/useStore";
import type { AgentSession } from "../types";
import { focusPageSearch } from "./focusWorkArea";
import { PageBar, usePageFocus, useWidth } from "./FullPage";
import { ArrowIcon } from "./Icons";
import type { useBoardPick } from "./useBoardPick";

/** Bu kadar yer varsa ayrıntı listenin yanında; dardaysa seçince üstüne açılıyor. */
const BESIDE = 72;
/** Durum süzgecinin başlığa sığdığı en az genişlik (rem). */
const FILTER = 50;

type Activity = AgentSession["activity"];

const FILTERS: { id: Activity; label: MsgKey }[] = [
  { id: null, label: "ports.all" },
  { id: "waiting", label: "board.waiting" },
  { id: "busy", label: "board.busy" },
];

/**
 * Sıkı'da "Tüm sessionlar": sütunda değil, Portlar ve İşler gibi tam sayfa.
 * Başlık ve süzgeç üstte, liste solda, seçilenin ayrıntısı sağda.
 *
 * Yalnızca iskelet; listeyi, menüleri ve sürüklemeyi `SessionBoard` veriyor.
 */
export function CompactBoard({
  pick,
  activity,
  onActivity,
  matched,
  tools,
  foot,
  detail,
  detailOpen,
  onDetail,
  children,
}: {
  pick: ReturnType<typeof useBoardPick>;
  activity: Activity;
  onActivity: (activity: Activity) => void;
  matched: readonly AgentSession[];
  tools: ReactNode;
  foot: ReactNode;
  detail: ReactNode;
  /** Dar pencerede ayrıntı açık mı. */
  detailOpen: boolean;
  onDetail: (open: boolean) => void;
  children: ReactNode;
}) {
  const t = useT();
  const page = useRef<HTMLElement>(null);
  const rem = useStore((s) => s.settings.appearance.uiFontSize);
  const measured = useWidth(page);
  const width = (measured ?? Infinity) / rem;
  const beside = width >= BESIDE;
  const filtered = width >= FILTER;
  const many = pick.count > 1;
  const over = !beside && detailOpen && !!pick.session;
  usePageFocus(page);

  useEffect(() => {
    if (!filtered && activity) onActivity(null);
  }, [filtered, activity, onActivity]);

  // Sağ taraf boş kalmasın: seçili satır görünmüyorsa aynı session'ın öteki
  // satırı, o da yoksa ilk satır.
  useEffect(() => {
    const list = page.current;
    if (measured === null || !beside || !list) return;
    if (list.querySelector('.board-row[aria-pressed="true"], .board-head[data-picked]')) return;
    const rows = [...list.querySelectorAll<HTMLElement>(".board-row")];
    const next = rows.find((row) => row.dataset.key === pick.session) ?? rows[0];
    if (next) pick.only(next);
  });

  useEffect(() => {
    if (over) page.current?.querySelector<HTMLElement>(".ports-back")?.focus();
  }, [over]);

  const closeDetail = () => {
    onDetail(false);
    page.current?.querySelector<HTMLElement>('.board-row[aria-pressed="true"]')?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const { key } = event;
    if (key === "Escape" && (many || over)) {
      event.stopPropagation();
      if (over) closeDetail();
      else pick.clear();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest(".ports-detail, .board-list input")) return;
    const lines = [
      ...(page.current?.querySelectorAll<HTMLElement>(".board-row, .board-toggle") ?? []),
    ];
    const searchBox = target.tagName === "INPUT";
    const from = lines.indexOf(target);
    const last = lines.length - 1;
    const steps: Record<string, number> = searchBox
      ? { ArrowDown: 0 }
      : { ArrowDown: Math.min(last, from + 1), ArrowUp: Math.max(0, from - 1), Home: 0, End: last };
    const line = lines[steps[key]];
    if (!line) {
      // Listede yazmaya başlayan aramaya geçiyor; harfi kutu alıyor.
      if (!searchBox && key.length === 1 && key !== " ") focusPageSearch();
      return;
    }
    event.preventDefault();
    line.focus();
    if (beside && line.dataset.row) pick.only(line);
  };

  return (
    <section
      ref={page}
      className="page board"
      aria-label={t("board.title")}
      tabIndex={-1}
      data-multi={many ? "" : undefined}
      data-owns-escape={many || over ? "" : undefined}
      onKeyDown={onKeyDown}
    >
      <PageBar title={t("board.title")}>
        {filtered && (
          <div className="seg" role="group" aria-label={t("board.filterLabel")}>
            {FILTERS.map(({ id, label }) => (
              <button
                key={id ?? "all"}
                type="button"
                className={activity === id ? "on" : undefined}
                aria-pressed={activity === id}
                onClick={() => onActivity(id)}
              >
                {t(label)}
                <span className="ports-count">
                  {id ? matched.filter((session) => session.activity === id).length : matched.length}
                </span>
              </button>
            ))}
          </div>
        )}
        <span className="spacer" />
        {tools}
      </PageBar>
      <div className="ports-body">
        <div className="board-pane">
          <div className="board-list">{children}</div>
          {foot}
        </div>
        {(beside || over) && (
          <aside
            className={over ? "ports-detail board-detail over" : "ports-detail board-detail"}
            aria-label={t("board.detail")}
          >
            {over && (
              <button type="button" className="ports-back" onClick={closeDetail}>
                <ArrowIcon dir="left" size={14} />
                {t("ports.backToList")}
              </button>
            )}
            {detail}
          </aside>
        )}
      </div>
    </section>
  );
}

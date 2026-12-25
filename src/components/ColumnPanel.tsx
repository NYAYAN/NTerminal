import type { HTMLAttributes, ReactNode } from "react";

import { BOARD_WIDTH, setBoard } from "../lib/agentMeta";
import { useT } from "../lib/i18n";
import { useAgents } from "../store/useAgents";
import { useStore } from "../store/useStore";
import { ArrowIcon, SearchIcon } from "./Icons";
import { SidebarToggle } from "./SidebarToggle";

/**
 * Sekme sütununun yerine açılan panelin çerçevesi: sütunu gizleyen düğme,
 * sekmelere dönen ok, üst şerit ve sürüklenen genişlik. `beside` panelin
 * sağında, terminalin yerinde.
 */
export function ColumnPanel({
  label,
  bar,
  beside,
  children,
  ...rest
}: { label: string; bar: ReactNode; beside?: ReactNode } & HTMLAttributes<HTMLElement>) {
  const t = useT();
  const width = useAgents((s) => s.meta.board.width);
  return (
    <>
      <aside className="sidebar board" style={{ width }} aria-label={label} {...rest}>
        <div className="board-bar">
          <SidebarToggle />
          <button
            type="button"
            className="icon-btn"
            title={t("board.backToTabs")}
            aria-label={t("board.backToTabs")}
            onClick={() => useStore.getState().setUi({ column: "tabs" })}
          >
            <ArrowIcon dir="left" size={14} />
          </button>
          {bar}
        </div>
        {children}
        <div className="sidebar-resize" onMouseDown={startResize} />
      </aside>
      {beside}
    </>
  );
}

/** Üst şeritteki arama kutusu; Esc temizliyor. */
export function PanelSearch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="board-search">
      <SearchIcon size={13} />
      <input
        type="text"
        value={value}
        placeholder={label}
        aria-label={label}
        spellCheck={false}
        data-owns-escape={value ? "" : undefined}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !value) return;
          e.stopPropagation();
          onChange("");
        }}
      />
    </div>
  );
}

/** Sağ kenar: sürerken DOM'a, bırakınca belgeye; sürüklemeden basmak yazmıyor. */
function startResize(event: React.MouseEvent<HTMLElement>) {
  const panel = event.currentTarget.parentElement;
  if (event.button !== 0 || !panel) return;
  event.preventDefault();
  const startX = event.clientX;
  const startWidth =
    Math.round(panel.getBoundingClientRect().width) || parseInt(panel.style.width, 10);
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
    const chosen = width;
    if (chosen !== null) useAgents.getState().changeMeta((m) => setBoard(m, { width: chosen }));
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

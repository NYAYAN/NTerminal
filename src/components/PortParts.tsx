import { useEffect, useState, type MouseEvent, type ReactNode } from "react";

import { formatUptime, shortenPath } from "../lib/format";
import { useT } from "../lib/i18n";
import { groupLabel, tabLabel } from "../lib/labels";
import type { MsgKey } from "../lib/messages";
import type { Part, PortItem, PortState } from "../lib/portItems";
import { sessions } from "../store/useStore";
import { CheckIcon, CopyIcon } from "./Icons";
import { copyText } from "./portActions";

/** Portlar tablosu ile ayrıntı panelinin ortak parçaları. */

export const PART_LABEL: Record<Part, MsgKey> = {
  tabs: "ports.tabs",
  projects: "ports.projects",
  computer: "ports.computer",
  system: "ports.system",
};

export const STATE_LABEL: Record<PortState, MsgKey> = {
  running: "ports.stateRunning",
  starting: "ports.stateStarting",
  stopping: "ports.stateStopping",
  restarting: "ports.stateRestarting",
  building: "ports.building",
  idle: "ports.stateIdle",
  outside: "ports.stateOutside",
};

export function Tool({
  label,
  icon,
  onClick,
  disabled,
  always,
}: {
  label: string;
  icon: ReactNode;
  onClick: (event: MouseEvent) => void;
  disabled?: boolean;
  /** Sıkı'da satırın düğmeleri yalnızca üzerine gelince görünüyor; bu hep duruyor. */
  always?: boolean;
}) {
  return (
    <button
      type="button"
      className={always ? "icon-btn always" : "icon-btn"}
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}

export function Button({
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
  onClick: (event: MouseEvent) => void;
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

/** Kopyaladığını simgesiyle söylüyor. */
export function CopyTool({ text, label = "ports.copy" }: { text: string; label?: MsgKey }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1300);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <Tool
      label={t(copied ? "ports.copied" : label)}
      icon={copied ? <CheckIcon size={15} className="ports-ok" /> : <CopyIcon size={15} />}
      onClick={() => void copyText(text).then(setCopied)}
    />
  );
}

/** "grup › sekme"; duran projede grup, programda klasör. */
export function Place({ item }: { item: PortItem }) {
  const t = useT();
  const { group, tabId, part, folder } = item;
  if (!group) {
    const own = part === "tabs" ? t("ports.ownPlace") : null;
    return (
      <span className="ports-dim" title={own ?? folder ?? undefined}>
        {own ?? (shortenPath(folder, 2) || "—")}
      </span>
    );
  }
  const tab = group.tabs.find(({ id }) => id === tabId);
  const text = tab ? `${groupLabel(group)} › ${tabLabel(tab)}` : groupLabel(group);
  return (
    <span className="ports-where" title={text}>
      <span className="ports-dot" style={{ background: group.color ?? "var(--text-dim)" }} />
      <span className="ports-dim">{text}</span>
    </span>
  );
}

/** Sekmedeki komutun ne kadardır çalıştığı. */
export function uptime(tabId: string | null): string {
  const since = tabId ? sessions.get(tabId)?.runningSince() : null;
  return since ? formatUptime(Date.now() - since) : "";
}

import { useEffect, useRef, useState } from "react";

import { groupTree, groupWithin, type SessionGroup } from "../lib/agentMeta";
import { AGENT_TOOLS, copyCommands } from "../lib/agents";
import { formatFullDate } from "../lib/format";
import { useT, type Translate } from "../lib/i18n";
import { api } from "../lib/ipc";
import { useStore } from "../store/useStore";
import type { AgentSession, AgentTool } from "../types";
import type { MenuEntry } from "./ContextMenu";
import { focusWorkArea } from "./focusWorkArea";
import { ClaudeIcon, JobsIcon } from "./Icons";

/**
 * Oturum satırının iki yerde aynı olan parçaları: sekmelerin altındaki bölüm
 * (`AgentSessions`) ve "Tüm sessionlar" paneli (`SessionBoard`).
 */

export function copyCommand(t: Translate, command: string) {
  const { toast } = useStore.getState();
  void navigator.clipboard.writeText(command).then(
    () => toast(t("agents.copied", { command }), "ok"),
    () => toast(t("common.clipboardFailed"), "err"),
  );
  // Odak satırda kalsaydı yapıştırdıktan sonraki Enter terminale değil satıra
  // gider, session'ı yeni bir sekmede açardı. Menü kapanırken odağı satıra
  // geri veriyor; bu yüzden ondan SONRA.
  window.setTimeout(focusWorkArea);
}

/** Kopyalanacak komutun adı: kimliksiz hâli (`/resume`, `claude --resume`). */
export function copyLabel(t: Translate, command: string): string {
  return t("agents.copyCommand", { command: command.slice(0, command.lastIndexOf(" ")) });
}

/** Taşınabilecek session grupları ve taşımanın kendisi. */
export interface MoveActions {
  groups: readonly SessionGroup[];
  /** Taşınanların şu an içinde olduğu gruplar; tek session'da bir tane. */
  within: readonly (string | null)[];
  move: (group: string | null) => void;
  /** Yoksa "Yeni grup…" yok. */
  moveToNew?: () => void;
}

/** "Gruba taşı" alt menüsü. Alt grubun adı üstüyle: "Tasarım / Taslak". */
export function moveMenu(t: Translate, { groups, within, move, moveToNew }: MoveActions): MenuEntry {
  const labels = new Map<string, string>();
  const nodes = groupTree(groups);
  for (const { group, parent } of nodes) {
    const above = labels.get(parent ?? "");
    labels.set(group.id, above ? `${above} / ${group.name}` : group.name);
  }
  return {
    kind: "submenu",
    label: t("menu.moveToGroup"),
    entries: [
      ...nodes.map(({ group }) => ({
        kind: "check" as const,
        label: labels.get(group.id)!,
        checked: within.every((id) => id === group.id),
        run: () => move(group.id),
      })),
      ...(groups.some((group) => within.includes(group.id))
        ? [{ kind: "item" as const, label: t("agents.leaveGroup"), run: () => move(null) }]
        : []),
      ...(groups.length > 0 && moveToNew ? [{ kind: "separator" as const }] : []),
      ...(moveToNew
        ? [{ kind: "item" as const, label: t("agents.newGroupEntry"), run: moveToNew }]
        : []),
    ],
  };
}

/** Session grubunu başka bir grubun altına taşımanın menüsü; gidecek yer yoksa boş. */
export function nestMenu(
  t: Translate,
  groups: readonly SessionGroup[],
  id: string,
  move: (parent: string | null) => void,
): MenuEntry[] {
  const parent = groupTree(groups).find(({ group }) => group.id === id)?.parent ?? null;
  const inside = groupWithin(groups, id);
  const targets = groups.filter((group) => !inside.has(group.id));
  return targets.length > 0 ? [moveMenu(t, { groups: targets, within: [parent], move })] : [];
}

export interface SessionMenuActions extends MoveActions {
  /** Bir sekmede açık: "sürdür" yerine o sekmeye git. */
  here: boolean;
  remove: () => void;
  /** Aracın masaüstü uygulaması kurulu. */
  hasApp: boolean;
  renamed: boolean;
  open: () => void;
  openInApp: () => void;
  /** İşler sayfasında bu session'a yeni bir iş; yalnızca Claude'da. */
  giveJob: () => void;
  rename: () => void;
  resetName: () => void;
}

export function sessionMenu(
  t: Translate,
  session: AgentSession,
  actions: SessionMenuActions,
): MenuEntry[] {
  const item = (label: string, run: () => void): MenuEntry => ({ kind: "item", label, run });
  return [
    item(t(actions.here ? "agents.goToTab" : "agents.resume"), actions.open),
    ...(session.tool === "claude" ? [item(t("agents.giveJob"), actions.giveJob)] : []),
    ...(actions.hasApp
      ? [item(t("agents.openInApp", { tool: AGENT_TOOLS[session.tool].name }), actions.openInApp)]
      : []),
    { kind: "separator" },
    item(t("menu.rename"), actions.rename),
    ...(actions.renamed ? [item(t("menu.resetName"), actions.resetName)] : []),
    moveMenu(t, actions),
    { kind: "separator" },
    ...copyCommands(session).map((command) =>
      item(copyLabel(t, command), () => copyCommand(t, command)),
    ),
    {
      kind: "item",
      label: t("common.revealFolder"),
      disabled: session.missing,
      run: () => void api.revealInExplorer(session.cwd).catch(() => {}),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: t(actions.here || session.open ? "agents.deleteOpen" : "agents.delete"),
      danger: true,
      disabled: actions.here || !!session.open,
      run: actions.remove,
    },
  ];
}

/** "3 dk önce" yazıları bölüm boşta dururken de ilerlesin. */
export function useMinuteTick() {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) tick((n) => n + 1);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);
}

/** Session sekmelerin dışında açıksa nerede. */
export function openElsewhere(t: Translate, { tool, open }: AgentSession): string | null {
  if (!open) return null;
  if (open === "background") return t("agents.openBackground");
  return t(open === "app" ? "agents.openThereApp" : "agents.openThere", {
    tool: AGENT_TOOLS[tool].name,
  });
}

/** İşler sayfasından ya da `claude --bg` ile başlatılmış session'ın işareti. */
export function JobMark({ session }: { session: AgentSession }) {
  const t = useT();
  if (session.origin !== "background") return null;
  return (
    <span className="agent-job" role="img" aria-label={t("agents.isJob")} title={t("agents.isJob")}>
      <JobsIcon size={12} />
    </span>
  );
}

export function ToolMark({ tool }: { tool: AgentTool }) {
  if (tool === "claude") return <ClaudeIcon size={14} />;
  return <span className="agents-mark">{AGENT_TOOLS[tool].badge}</span>;
}

export function sessionTooltip(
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
export function RenameInput({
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
      data-owns-escape=""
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

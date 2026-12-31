import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { AGENT_TOOLS } from "../lib/agents";
import { formatFullDate, formatWhen } from "../lib/format";
import { useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import { useStore } from "../store/useStore";
import type { AgentMessage, AgentSession } from "../types";
import { focusWorkArea } from "./focusWorkArea";
import { ArrowIcon, SessionsIcon } from "./Icons";
import { Markdown } from "./Markdown";
import { RenameInput, ToolMark } from "./sessionShared";

export interface SessionAction {
  label: string;
  icon: ReactNode;
  run: () => void;
}

/**
 * "Tüm sessionlar"ın sağı (İSTEK: "sağ tarafta en son açık terminal kalıyor,
 * kafa karıştırıyor").
 *
 * Terminalin ÜSTÜNDE duruyor (`ui.page === "session"`): altındaki terminalin
 * ölçüsü değişmiyor, sekmeler çalışmayı sürdürüyor.
 */
export function SessionDetail({ children }: { children: ReactNode }) {
  const t = useT();
  useEffect(
    () => () => {
      if (document.activeElement === document.body) focusWorkArea();
    },
    [],
  );
  return (
    <section className="session-detail" aria-label={t("board.detail")}>
      {children}
    </section>
  );
}

/** Seçim yokken ya da birden çok session seçiliyken. */
export function NoSession({ picked }: { picked: number }) {
  const t = useT();
  return (
    <div className="session-none">
      <SessionsIcon size={22} />
      <p>{picked > 1 ? t("board.pickedSessions", { n: picked }) : t("board.pickOne")}</p>
      <button type="button" className="outline" onClick={() => useStore.getState().closePage()}>
        <ArrowIcon dir="left" size={14} />
        {t("board.backToTerminal")}
      </button>
    </div>
  );
}

export function SessionInfo({
  session,
  label,
  place,
  state,
  lastRun,
  actions,
  renaming,
  onRename,
}: {
  session: AgentSession;
  label: string;
  /** Klasörü ve session grupları: "Portal › Tasarım › Taslak". */
  place: string;
  state: string | null;
  lastRun: number;
  /** İlki öne çıkan düğme. */
  actions: SessionAction[];
  renaming: boolean;
  onRename: (name: string | null) => void;
}) {
  const t = useT();
  const { tool, cwd, branch, createdAt } = session;
  return (
    <>
      <header>
        {renaming ? (
          <RenameInput
            initial={label}
            placeholder={t("agents.namePlaceholder")}
            onDone={onRename}
          />
        ) : (
          <h2 title={label}>{label}</h2>
        )}
        <span className={`ports-chip${state ? " on" : ""}`}>{state ?? t("board.closed")}</span>
        <p>{[AGENT_TOOLS[tool].name, place].join(" · ")}</p>
      </header>
      <div className="ports-buttons">
        {actions.map((action, at) => (
          <button
            key={action.label}
            type="button"
            className={at === 0 ? "primary" : "outline"}
            onClick={(e) => {
              // Çift tık ikinci bir sekme istemesin.
              if (e.detail < 2) action.run();
            }}
          >
            {action.icon}
            {action.label}
          </button>
        ))}
      </div>
      <dl className="ports-facts">
        <dt>{t("ports.colFolder")}</dt>
        <dd>
          <span title={cwd}>{cwd}</span>
        </dd>
        {branch && (
          <>
            <dt>{t("git.branch")}</dt>
            <dd>
              <span title={branch}>{branch}</span>
            </dd>
          </>
        )}
        <dt>{t("board.started")}</dt>
        <dd>{formatFullDate(createdAt)}</dd>
        <dt>{t("board.lastRun")}</dt>
        <dd>{formatFullDate(lastRun)}</dd>
      </dl>
      <Messages session={session} />
    </>
  );
}

const TURN_GAP = 60 * 60_000;

/** Aynı kişinin art arda yazdıkları tek başlık altında; uzun aradan sonra yeni saatle. */
function turnsOf(list: readonly AgentMessage[]): AgentMessage[][] {
  const turns: AgentMessage[][] = [];
  for (const message of list) {
    const last = turns[turns.length - 1];
    const before = last?.[last.length - 1];
    const paused = !!before?.at && !!message.at && message.at - before.at > TURN_GAP;
    if (before?.author === message.author && !paused) last.push(message);
    else turns.push([message]);
  }
  return turns;
}

/**
 * Son mesajlar; en yenisi altta ve açılışta görünen o.
 *
 * İSTEK: "Siz, Claude şeklinde geldi, daha iyi anlaşılır olması adına revize
 * edelim". Sohbet: kullanıcının yazdıkları sağda balonda, aracınkiler solda.
 */
export function Messages({
  session: { tool, id, updatedAt },
}: {
  session: Pick<AgentSession, "tool" | "id"> & { updatedAt: number | null };
}) {
  const t = useT();
  // `undefined`: okunuyor. `null`: okunamıyor.
  const [list, setList] = useState<AgentMessage[] | null | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);
  /** Yukarı kaydırıp okuyan kullanıcıyı yeni mesaj aşağı çekmesin. */
  const atEnd = useRef(true);

  useEffect(() => {
    let stale = false;
    const show = (next: AgentMessage[] | null) => {
      if (!stale) setList(next);
    };
    api.agentMessages({ tool, id }).then(show, () => show(null));
    return () => {
      stale = true;
    };
  }, [tool, id, updatedAt]);

  useLayoutEffect(() => {
    if (box.current && atEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [list]);

  return (
    <>
      <h3>{t("board.messages")}</h3>
      <div
        ref={box}
        className="session-messages"
        role="region"
        aria-label={t("board.messages")}
        tabIndex={0}
        onScroll={({ currentTarget: el }) => {
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {turnsOf(list ?? []).map((turn, at) => {
          const [{ author, at: when }] = turn;
          return (
            <article key={at} className={`turn ${author}`}>
              {author === "agent" && (
                <span className="turn-mark" aria-hidden="true">
                  <ToolMark tool={tool} />
                </span>
              )}
              <header>
                <h4>{author === "user" ? t("board.you") : AGENT_TOOLS[tool].name}</h4>
                {when !== null && <time title={formatFullDate(when)}>{formatWhen(when)}</time>}
              </header>
              {turn.map(({ text }, one) =>
                // Kullanıcının yazdığı olduğu gibi: yapıştırdığı metin biçim sanılmasın.
                author === "user" ? (
                  <p key={one} className="turn-bubble">
                    {text}
                  </p>
                ) : (
                  <Markdown key={one} text={text} />
                ),
              )}
            </article>
          );
        })}
        {!list?.length && (
          <p className="session-note">
            {t(
              list === undefined
                ? "board.messagesReading"
                : list
                  ? "board.messagesNone"
                  : "board.messagesUnreadable",
            )}
          </p>
        )}
      </div>
    </>
  );
}

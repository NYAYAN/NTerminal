import { agentKey } from "../lib/agents";
import { useT } from "../lib/i18n";
import { runsClaude } from "../lib/labels";
import type { MsgKey } from "../lib/messages";
import { useAgents } from "../store/useAgents";
import { sessions, useStore } from "../store/useStore";
import type { Group, TabState } from "../types";
import { CheckIcon, CloseIcon } from "./Icons";

/**
 * Sekmenin tek işareti, satırın başında. Sıkı'da liste, ray ve bölme başlığı
 * aynı işareti kullanıyor:
 *
 *  - run: komut ya da Claude'un turu sürüyor (yeşil daire)
 *  - wait: Claude sizden yanıt bekliyor (sarı elmas)
 *  - done: siz bakmıyorken bitti (mavi onay), bakınca kalkıyor
 *  - fail: bakmıyorken hatayla bitti ya da kabuk kapandı (kırmızı çarpı)
 *  - off: daha açılmadı (içi boş daire)
 *
 * Biçimler de renk kadar farklı: renk ayırt edemeyen biri de okuyabilmeli.
 */
type TabMark = "run" | "wait" | "done" | "fail" | "off";

const LABELS: Record<TabMark, MsgKey> = {
  run: "tab.running",
  wait: "board.waiting",
  done: "tab.finished",
  fail: "tab.failed",
  off: "tab.notStarted",
};

/** Kapalı gruptaki ve raydaki özet: önce sizi bekleyen. */
const URGENT: TabMark[] = ["wait", "fail", "done", "run"];

type AgentsState = ReturnType<typeof useAgents.getState>;

/** Sekmedeki Claude oturumunun taramadaki kaydı. */
function claudeSession(state: AgentsState, tabId: string) {
  const run = state.runs[tabId];
  if (run?.tool !== "claude" || !run.sessionId) return undefined;
  return state.scan?.sessions.find((one) => one.tool === "claude" && one.id === run.sessionId);
}

/**
 * Claude'un o anki hâli. Kaydı açık ama ne çalışan ne bekleyen bir oturum
 * boşta; kaydı bulunamayan oturumda hâl bilinmiyor.
 */
function claudeState(state: AgentsState, tabId: string): "busy" | "waiting" | "idle" | null {
  const session = claudeSession(state, tabId);
  return session?.activity ?? (session?.open ? "idle" : null);
}

function markOf(
  tab: TabState,
  claude: ReturnType<typeof claudeState>,
  { running, exited, finished }: Pick<ReturnType<typeof useStore.getState>, "running" | "exited" | "finished">,
  runs: AgentsState["runs"],
): TabMark | null {
  const busy = !!running[tab.id];
  const ended = finished[tab.id];
  const done = ended && (ended === "ok" ? "done" : "fail");
  if (exited[tab.id] && !busy) return "fail";
  if (runsClaude(tab, busy, runs[tab.id])) {
    if (claude === "waiting") return "wait";
    if (claude !== "idle") return "run";
    return done ?? null;
  }
  if (busy) return "run";
  return done ?? (sessions.get(tab.id)?.pid == null ? "off" : null);
}

/** Bir sekmenin işareti ve satırındaki soluk ek yazı. */
export function useTabMark(tab: TabState): { mark: TabMark | null; claude: boolean; note: string } {
  const t = useT();
  const running = useStore((s) => s.running);
  const exited = useStore((s) => s.exited);
  const finished = useStore((s) => s.finished);
  // Kabuğun açıldığı deponun dışında yazıyor: herhangi bir değişiklikte bakılıyor.
  useStore(() => sessions.get(tab.id)?.pid != null);
  const runs = useAgents((s) => s.runs);
  const state = useAgents((s) => claudeState(s, tab.id));
  const title = useAgents((s) => {
    const session = claudeSession(s, tab.id);
    return session ? (s.meta.names[agentKey(session)] ?? session.title) : null;
  });

  const claude = runsClaude(tab, !!running[tab.id], runs[tab.id]);
  const mark = markOf(tab, state, { running, exited, finished }, runs);
  const note =
    claude && (mark === "wait" || mark === "done")
      ? t(LABELS[mark])
      : claude
        ? (title ?? "")
        : (tab.lastCommand ?? "");
  return { mark, claude, note };
}

/** Grubun en acil işareti; boşta olan grupta yok. */
function useGroupMark(group: Group): TabMark | null {
  const running = useStore((s) => s.running);
  const exited = useStore((s) => s.exited);
  const finished = useStore((s) => s.finished);
  const runs = useAgents((s) => s.runs);
  const states = useAgents((s) => group.tabs.map((tab) => claudeState(s, tab.id) ?? "").join());
  const claude = states.split(",") as (ReturnType<typeof claudeState> | "")[];
  const marks = group.tabs.map((tab, i) =>
    markOf(tab, claude[i] || null, { running, exited, finished }, runs),
  );
  return URGENT.find((mark) => marks.includes(mark)) ?? null;
}

export function TabMarkIcon({ mark }: { mark: TabMark | null }) {
  const t = useT();
  if (!mark) return <span className="tab-mark" />;
  const label = t(LABELS[mark]);
  return (
    <span className={`tab-mark ${mark}`} role="img" aria-label={label} title={label}>
      {mark === "done" && <CheckIcon size={12} />}
      {mark === "fail" && <CloseIcon size={12} />}
    </span>
  );
}

export function GroupMark({ group }: { group: Group }) {
  const mark = useGroupMark(group);
  return mark && <TabMarkIcon mark={mark} />;
}

/** Çalışıp bitmiş bir komutun sonucu: ✓ soluk, × kırmızı; hâlâ çalışıyorsa yeşil nokta. */
export function RunMark({ code, running = false }: { code: number | null; running?: boolean }) {
  if (code !== 0) return <TabMarkIcon mark={code !== null ? "fail" : running ? "run" : null} />;
  return (
    <span className="tab-mark">
      <CheckIcon size={12} />
    </span>
  );
}

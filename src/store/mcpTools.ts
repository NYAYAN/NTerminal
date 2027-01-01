import {
  addMainGroup,
  addSessionGroup,
  addSubgroup,
  emptyMeta,
  putInGroup,
  removeMainGroup,
  removeSessionGroup,
  renameSession,
  setBoardFolders,
  updateMainGroup,
  updateSessionGroup,
  type AgentMeta,
  type MainGroup,
  type SessionGroup,
} from "../lib/agentMeta";
import { groupProjects, sessionOwners } from "../lib/agentSessions";
import { agentKey } from "../lib/agents";
import { stagePaths, unstagePaths } from "../lib/gitStage";
import { joinDir, sameDir } from "../lib/dirs";
import { t, tp } from "../lib/i18n";
import { api, onMcpCall } from "../lib/ipc";
import { deleteGroupMessage, groupLabel, tabLabel } from "../lib/labels";
import { buildPorts, isHotReload, type ProjectRow } from "../lib/projects";
import { canCloseTab, canDeleteGroup } from "../lib/tabs";
import {
  boardKey,
  buildBoard,
  folderGroupKey,
  placeOnBoard,
  type Board,
  type BoardFolderView,
} from "../lib/sessionBoard";
import { SYSTEM_THEME, THEMES } from "../lib/themes";
import type { CommandRun, TerminalSession } from "../terminal/TerminalSession";
import type { AgentSession, Appearance, Behavior, GitInfo, Group, McpCall, Settings, TabState } from "../types";
import { useAgents } from "./useAgents";
import { announcedPorts, serverPorts, usePorts } from "./usePorts";
import { newId, resolveConfirm, sessions, useStore, type ConfirmRequest } from "./useStore";

/**
 * MCP araçlarının arayüz yarısı.
 *
 * Kapı (jeton, izin, argüman türleri) Rust'ta: buraya gelen çağrı denetlenmiş
 * (bkz. `mcp.rs`). Burada iki sorumluluk var:
 *
 *  * Araçlar deponun KENDİ eylemlerini çağırıyor; kilitli sekme, son grup gibi
 *    kurallar ikinci kez yazılmıyor.
 *  * Geri alınamaz işler soruluyor; sekme kapatma hariç (bkz. `close_tab`).
 *
 * Yanıtlar İngilizce: okuyan kullanıcı değil, bir AI istemcisi.
 */

/** Yanıtsız onay bu sürede reddediliyor; istemci isteği 60 saniyede bırakıyor. */
export const CONFIRM_MS = 40_000;
/** Bir komut çağrısının onayla birlikte en geç yanıt anı. */
const CALL_MS = 50_000;
/** Yeni sekmenin kabuğunun doğması, yazılan komutun da başlaması için süre. */
const PROMPT_MS = 15_000;
const POLL_MS = 100;
/** Komutun bitişini oturum haber veriyor; haber kaçarsa bu aralıkla yine bakılıyor. */
const RECHECK_MS = 1000;
/** Bitişi bildirmeyen kabukta çıktısı bu kadar susan komutun ekranı dönüyor. */
const SILENT_MS = 1500;
/**
 * cmd'nin istemi bu kadar yerinde kalınca gerçek sayılıyor.
 *
 * `@echo off` demeyen toplu iş dosyasının her satırı da istemle yazılıyor ve o
 * istem hemen geçiliyor. Komuttan sonra bir istem geçilmişse dosya sürüyor
 * olabilir: yüklü makinede satırın kalanı 250 ms'den geç gelebildi (ölçüldü), o
 * zaman daha uzun bakılıyor.
 */
const SETTLE_MS = 250;
const BATCH_SETTLE_MS = 2000;
/** Süren komutun dönen satırları; `wait_command` her turda yeniden okutuyor. */
const RUN_LINES = 200;
const WAIT_LINES = 40;
/** Claude Code 25.000 jetondan uzun yanıtı kesiyor. */
const MAX_TEXT = 60_000;

const APPEARANCE: readonly (keyof Appearance)[] = [
  "fontFamily", "fontSize", "lineHeight", "letterSpacing", "uiFontFamily", "uiFontSize",
  "theme", "design", "cursorStyle", "cursorBlink", "highlightLinks", "viewMode",
  "showShellBadge", "sidebarCollapsed", "railExpanded", "railTabs",
];
/**
 * Dışarıda bırakılanlar: kapatma onayı (MCP'nin kendi freni), geçmiş ve
 * kaydırma sınırları (küçültmek kayıt siliyor), oturum geri yükleme, pencere
 * kapatma ve güncelleme denetimi.
 */
const BEHAVIOR: readonly (keyof Behavior)[] = [
  "copyOnSelect", "rightClickAction", "ctrlCCopiesSelection", "inheritCwd",
  "showOnlyFavoriteGroups", "appSuggestions", "shellPrediction", "promptAtBottom", "appInput",
  "gitEditorInBox", "commandBlocks", "blockHeaders", "colorPrompt", "promptUserColor",
  "promptDirColor", "macOptionIsMeta",
];
const CHOICES: Record<string, readonly string[]> = {
  design: ["classic", "premium", "kokpit", "compact"],
  cursorStyle: ["block", "bar", "underline"],
  viewMode: ["tabs", "panes"],
  rightClickAction: ["menu", "paste", "copyPaste"],
  shellPrediction: ["off", "inline", "list"],
  theme: [SYSTEM_THEME, ...THEMES.map((theme) => theme.id)],
};
const HEX = /^#[0-9a-f]{6}$/i;

// Argümanların türünü Rust şemaya göre denetledi.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = Record<string, any>;
type Tool = (args: Args, call: McpCall) => unknown;

const store = () => useStore.getState();
const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function fail(message: string): never {
  throw new Error(message);
}

const seconds = (value: number | undefined) => value && value * 1000;

function clip(text: string): string {
  return text.length > MAX_TEXT ? `[earlier output omitted]\n${text.slice(-MAX_TEXT)}` : text;
}

function groupById(id: string): Group {
  return store().groups.find((g) => g.id === id) ?? fail("No such group. Call get_state.");
}

function tabById(id: string): TabState {
  return (
    store().groups.flatMap((g) => g.tabs).find((tab) => tab.id === id) ??
    fail("No such tab. Call get_state.")
  );
}

const folderOf = (tab: TabState) => sessions.get(tab.id)?.cwd ?? tab.cwd;

function cwdOf(tabId: string): string {
  return folderOf(tabById(tabId)) ?? fail("The tab's folder is not known yet. Call activate_tab first.");
}

/** Dosya araçlarının girebildiği klasörler: açık sekmelerinki. */
function openFolders(): string[] {
  const all = store().groups.flatMap((g) => g.tabs).map(folderOf);
  return [...new Set(all.filter((dir): dir is string => !!dir))];
}

// ----------------------------------------------------------------- onay

/** Metnin içine saklanmış denetim ve yön karakterleri onayda görünsün. */
function visible(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, (c) =>
    `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/**
 * Kullanıcıya sorar; onay gelmezse hata fırlatır.
 *
 * Açık bir onay varken SORMUYOR: `askConfirm` öncekini iptal ederdi, yani bir
 * istemci kullanıcının cevaplamakta olduğu soruyu kapatabilirdi.
 */
async function confirm(request: Omit<ConfirmRequest, "id" | "guarded">): Promise<void> {
  if (store().ui.confirm) fail("N-Terminal is waiting for another confirmation. Try again later.");
  const note = t("mcp.askNote", { n: CONFIRM_MS / 1000 });
  const answer = store().askConfirm({
    ...request,
    detail: request.detail ? `${request.detail} ${note}` : note,
    guarded: true,
  });
  const id = store().ui.confirm?.id;
  void api.mcpAttention().catch(() => {});
  const timer = window.setTimeout(() => {
    if (id !== undefined) resolveConfirm(id, false);
  }, CONFIRM_MS);
  const ok = await answer;
  window.clearTimeout(timer);
  if (!ok) fail("The user declined or did not answer in time.");
}

/** "Her seferinde sor" seçiliyse komut izni isteyen her iş. */
async function confirmRun(call: McpCall, request: Parameters<typeof confirm>[0]) {
  if (call.run === "ask") await confirm(request);
}

/** Açık olmayan bir klasör dosya araçlarının alanını genişletiyor: soruluyor. */
async function allowFolder(path: string, call: McpCall) {
  await api.listEntries(path).catch(() => fail("Folder not found."));
  // Sormadan komut çalıştırabilen istemci zaten `cd` yapabiliyor.
  if (call.run === "on") return;
  const known = await api.mcpResolvePath(openFolders(), path).then(() => true, () => false);
  if (known) return;
  await confirm({
    title: t("mcp.askFolderTitle"),
    message: t("mcp.askFolder"),
    code: visible(path),
    confirmLabel: t("mcp.allow"),
  });
}

// ------------------------------------------------------------- terminal

/** Sekmenin çalışan kabuğu; hiç gösterilmemiş sekmeyi (`show`) öne getirip bekliyor. */
async function liveSession(tabId: string, show = true): Promise<TerminalSession> {
  tabById(tabId);
  if (show && !sessions.get(tabId)) store().setActiveTab(tabId);
  const deadline = Date.now() + PROMPT_MS;
  for (;;) {
    const session = sessions.get(tabId);
    if (session?.exited) fail("The shell of this tab has ended. Use restart_tab.");
    if (session && session.pid !== null) return session;
    if (Date.now() > deadline) fail("The shell of this tab did not start.");
    await sleep(POLL_MS);
  }
}

/** Ekranın ve kaydırma tamponunun son satırları. */
function tail(session: TerminalSession, lines: number): string {
  const buffer = session.term.buffer.active;
  let end = buffer.baseY + session.term.rows - 1;
  while (end > 0 && session.isLineBlank(end)) end--;
  return clip(screenText(session.readBlockText(Math.max(0, end - lines + 1), end)));
}

/** İstem altta tutulurken ekranın üstünde kalan boş satırlar olmadan. */
const screenText = (text: string) => text.replace(/^\n+/, "");

/** Ekranı okunacak oturum. */
function shownSession(tabId: string): TerminalSession {
  tabById(tabId);
  return sessions.get(tabId) ?? fail("This tab has not been shown yet. Call activate_tab first.");
}

/** Oturumda bir komut başlayana, bitene ya da süre dolana kadar bekler. */
function runChange(session: TerminalSession, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      unwatch();
      resolve();
    };
    const timer = window.setTimeout(done, ms);
    const unwatch = session.onRunChange(done);
  });
}

interface Awaited {
  /** Beklenen komut; daha başlamadıysa `undefined`. */
  find: (runs: CommandRun[]) => CommandRun | undefined;
  deadline: number;
  /** Kabuk komutu alıp da bu ana kadar başlatmazsa beklenmiyor. */
  startBy?: number;
  /** Komut bu süre boyunca bir şey yazmazsa bekleyiş bitiyor. */
  quietMs?: number;
  /** Süren komutun kaç satırı dönüyor. */
  lines: number;
}

/**
 * Komutun bitmesini bekler; biter bitmez dönüyor.
 *
 * BİLDİRİLEN: "nterminal mcp ile bağlanıp iş yapıldıktan sonra claude veya codex
 * işlemin bittiğini anlamıyor gibi veya gecikme var gibi." Yanıt her durumda ne
 * yapılacağını da söylüyor: süren komutta istemci ekranı okuyup tahmin etmesin,
 * yeniden beklesin (`wait_command`).
 */
async function outcome(
  tabId: string,
  session: TerminalSession,
  { find, deadline, startBy = Infinity, quietMs = Infinity, lines }: Awaited,
) {
  const since = Date.now();
  /** Komuttan sonraki kaçıncı istem, ne zamandan beri ekranda. */
  let prompt = { count: -1, at: 0 };
  for (;;) {
    if (sessions.get(tabId) !== session || session.exited) {
      return { status: "shell_ended", note: "The shell of this tab ended before the command did." };
    }
    const run = find(session.commandRuns());
    const now = Date.now();
    const count = run?.ended ? run.prompts : -1;
    if (count !== prompt.count) prompt = { count, at: now };
    const settle = run?.exitCode !== null ? 0 : count > 1 ? BATCH_SETTLE_MS : SETTLE_MS;
    const endedAt = run?.ended ? prompt.at + settle : Infinity;
    if (run && now >= endedAt) {
      return {
        status: "finished",
        exit_code: run.exitCode,
        duration_ms: run.durationMs,
        ...(run.exitCode === null && { note: "The shell did not report an exit code." }),
        output: clip(screenText(session.commandOutput(run.id))),
      };
    }
    // Bitişi bildirmeyen kabukta komut hiç görünmüyor.
    const quietable = run ? !run.ended : !session.integration;
    const quietAt = quietable ? Math.max(since, session.lastOutputAt) + quietMs : Infinity;
    if (now >= quietAt) {
      return {
        status: "quiet",
        note: session.integration
          ? "The program is still running but has stopped printing. It may be waiting for input."
          : "Nothing more is printed. This shell does not report whether the command has ended.",
        output: tail(session, lines),
      };
    }
    // Yankısı da gelmediyse kabuk komutu daha okumadı (boğulmuş makine).
    const read = session.lastOutputAt > since;
    if (!run && session.integration && (now >= deadline || (read && now >= startBy))) {
      return {
        status: "not_started",
        note: read
          ? "The shell did not start the command. It is probably waiting for the rest of it, such as a closing quote or bracket. stop_command clears the line."
          : "The shell has not read the command yet. Check with read_output.",
        output: tail(session, lines),
      };
    }
    if (now >= deadline) {
      return {
        status: "running",
        note: "Still running. Call wait_command with this tab_id; it returns as soon as the command ends.",
        output: tail(session, lines),
      };
    }
    const until = Math.min(deadline, endedAt, quietAt, run ? Infinity : startBy, now + RECHECK_MS);
    await runChange(session, until - now);
  }
}

/** Komut yazılmakta olan sekmeler: ikinci komut birincinin satırına karışmasın. */
const typing = new Set<string>();

function failIfBusy(session: TerminalSession) {
  if (!session.integration) return;
  const { atPrompt, altScreen } = session.inputSignals();
  const passing = atPrompt && session.commandRuns().at(-1)?.ended === false;
  if (session.running || passing || altScreen) {
    fail("A command is already running in this tab. Use wait_command, send_input or stop_command, or open another tab.");
  }
}

async function waitPrompt(session: TerminalSession, deadline: number) {
  while (!session.inputSignals().atPrompt) {
    // İstemini bildirmeyen kabuk; geç açılan öyle sayılmıyor.
    if (!session.integration && !session.starting) return;
    failIfBusy(session);
    if (session.exited) fail("The shell of this tab has ended. Use restart_tab.");
    if (Date.now() > deadline) fail("The shell of this tab is not at a prompt yet. Try again.");
    await sleep(POLL_MS);
  }
  // Kutu açıkken kullanıcının yazdığı kabuğun satırında değil.
  if (!store().settings.behavior.appInput && session.readInputState().prefix.trim()) {
    fail("The user is typing in this tab. Try again later or open another tab.");
  }
}

const runCommand: Tool = async (args, call) => {
  const started = Date.now();
  const tab = tabById(args.tab_id);
  const command = String(args.command).trim();
  if (!command) fail("The command is empty.");
  // Satır sonu ikinci bir komut demek; onayda ve geçmişte tek satır görünmeli.
  if (visible(command) !== command) fail("Only a one-line command without control characters is accepted.");
  // Zaten reddedilecek komut kullanıcıya sorulmasın.
  const current = sessions.get(tab.id);
  if (current) failIfBusy(current);
  await confirmRun(call, {
    title: t("mcp.askRunTitle"),
    message: t("mcp.askRun", { name: tabLabel(tab) }),
    code: command,
    confirmLabel: t("confirm.run"),
  });
  if (typing.has(tab.id)) fail("Another command is being started in this tab.");
  typing.add(tab.id);
  try {
    const session = await liveSession(tab.id);
    await waitPrompt(session, started + CALL_MS);
    const deadline = Math.min(Date.now() + (args.timeout_seconds ?? 45) * 1000, started + CALL_MS);
    if (!session.integration) {
      session.sendKeys(`${command}\r`);
      const seen = await outcome(tab.id, session, {
        find: () => undefined,
        deadline,
        quietMs: SILENT_MS,
        lines: RUN_LINES,
      });
      if (seen.status === "shell_ended") return seen;
      return {
        status: "sent",
        note: "This shell does not report when a command ends. Call wait_command with quiet_seconds to follow it.",
        output: seen.output,
      };
    }

    const before = new Set(session.commandRuns().map(({ id }) => id));
    session.submitCommand(command);
    return await outcome(tab.id, session, {
      find: (runs) => runs.find(({ id }) => !before.has(id)),
      deadline,
      // Uzun satırın kabuğa yazılması da sürüyor (yüklü makinede harf başına ~3 ms).
      startBy: Date.now() + PROMPT_MS + command.length * 5,
      quietMs: seconds(args.quiet_seconds),
      lines: RUN_LINES,
    });
  } finally {
    typing.delete(tab.id);
  }
};

// ------------------------------------------------------- session grupları

/** Oturumlar taze, kullanıcının düzeni okunmuş; okunmadan değişiklik diske yazılmıyor. */
async function agents() {
  await useAgents.getState().refresh();
  const state = useAgents.getState();
  if (!state.loaded || !state.scan) fail("Sessions are not loaded yet. Try again.");
  return { ...state, sessions: state.scan.sessions };
}

/** "Tüm sessionlar" paneli, süzgeçleri olmadan. */
function sessionBoard(all: readonly AgentSession[], meta: AgentMeta): Board {
  const board = { ...emptyMeta().board, showHidden: true };
  return buildBoard(all, { ...meta, board }, "");
}

function folderByKey({ folders }: Board, key: string): BoardFolderView {
  return (
    folders.find((folder) => folder.key === key) ??
    fail(`No such folder: ${key}. Call list_session_folders.`)
  );
}

function mainGroup(meta: AgentMeta, id: string): MainGroup {
  return (
    meta.mainGroups.find((main) => main.id === id) ??
    fail("No such main group. Call list_session_folders.")
  );
}

function sessionGroup(meta: AgentMeta, id: string): SessionGroup {
  return (
    Object.values(meta.groups).flat().find((group) => group.id === id) ??
    fail("No such session group. Call list_session_folders.")
  );
}

function sessionByKey(all: readonly AgentSession[], key: string): AgentSession {
  return all.find((session) => agentKey(session) === key) ?? fail(`No such session: ${key}. Call list_sessions.`);
}

/** Klasörün session grupları kimde duruyor; kural panelinkiyle aynı (`SessionBoard`). */
function groupOwner(folder: BoardFolderView): string {
  const { groups, activeGroupId } = store();
  const { scan, meta } = useAgents.getState();
  const known = new Map((scan?.folders ?? []).map((item) => [item.path, item]));
  const projects = groupProjects(groups, known, scan?.sessions ?? [], meta.links, meta.folders);
  const owners = sessionOwners(folder.sessions[0], projects, meta.links);
  return owners.find((id) => id === activeGroupId) ?? owners[0] ?? folderGroupKey(folder.key);
}

function nameOf(value: unknown): string {
  return String(value).trim() || fail("The name is empty.");
}

/** Verilen alanlar: ad boş olamıyor, boş renk rengi kaldırıyor. */
function labelPatch({ name, color }: Args): { name?: string; color?: string } {
  if (name === undefined && color === undefined) fail("Nothing to change.");
  if (color && !HEX.test(color)) fail("Color must be #rrggbb or empty.");
  return {
    ...(name === undefined ? {} : { name: nameOf(name) }),
    ...(color === undefined ? {} : { color: color || undefined }),
  };
}

// ---------------------------------------------------- portlar ve projeler

/** Panelin gördüğü, taze okunmuş; portu olan ve olmayan bütün projeler. */
async function projects(): Promise<ProjectRow[]> {
  const { refresh, findProjects } = usePorts.getState();
  await Promise.all([refresh(), findProjects()]);
  const { ports, projects: found } = usePorts.getState();
  if (!ports || !found) fail("The projects could not be read. Try again.");
  const { groups, activeGroupId, running, suggestHistory: history } = store();
  const view = buildPorts({
    ports,
    projects: found,
    groups,
    activeGroupId,
    running,
    history,
    announced: announcedPorts,
  });
  return [...new Set([...view.servers.flatMap(({ project }) => project ?? []), ...view.projects])];
}

// ------------------------------------------------------------------ git

async function gitOf(tabId: string): Promise<{ cwd: string; git: GitInfo }> {
  const cwd = cwdOf(tabId);
  const git = (await api.gitInfo(cwd)) ?? fail("The tab's folder is not in a git repository.");
  // Duraklatılmış deponun listesi boş: aracı "değişiklik yok" sanmasın.
  if (git.untrusted) {
    fail("Git is paused for this repository. The user has to review it in the app first: the \"Git paused\" badge.");
  }
  return { cwd, git };
}

function changeOf(git: GitInfo, file: string) {
  return git.changes.find((c) => c.path === file) ?? fail("Not a changed file. Use a path from git_status.");
}

/** Yolun gerçek hâli; sekmenin klasörüne göre yazılabiliyor. */
function absolute(tabId: string, path: string): string {
  return /^([a-z]:)?[\\/]/i.test(path) ? path : joinDir(cwdOf(tabId), path);
}

// -------------------------------------------------------------- ayarlar

function checkedPatch<T extends object>(current: T, patch: Args | undefined, allowed: readonly (keyof T)[]) {
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (!allowed.includes(key as keyof T)) fail(`"${key}" cannot be changed. See "editable" in get_settings.`);
    if (typeof value !== typeof current[key as keyof T]) {
      fail(`"${key}" must be a ${typeof current[key as keyof T]}.`);
    }
    if (CHOICES[key] && !CHOICES[key].includes(value)) fail(`"${key}" must be one of: ${CHOICES[key].join(", ")}`);
    if (key.startsWith("prompt") && key.endsWith("Color") && value && !HEX.test(value)) {
      fail(`"${key}" must be a #rrggbb color or empty.`);
    }
  }
  return (patch ?? {}) as Partial<T>;
}

const settingsView = (s: Settings) => ({
  language: s.language,
  appearance: s.appearance,
  behavior: s.behavior,
  default_profile_id: s.defaultProfileId,
  profiles: s.profiles.map(({ id, name, kind }) => ({ id, name, kind })),
  editable: { appearance: APPEARANCE, behavior: BEHAVIOR, choices: CHOICES },
});

// -------------------------------------------------------------- araçlar

export const TOOLS: Record<string, Tool> = {
  get_state() {
    const { groups, activeGroupId, running, gitInfo, appVersion } = store();
    return {
      version: appVersion,
      active_group_id: activeGroupId,
      active_tab_id: store().activeTab()?.tab.id ?? null,
      groups: groups.map((group) => ({
        id: group.id,
        name: groupLabel(group),
        default_cwd: group.defaultCwd,
        // Yalnızca adlar: değerler anahtar ve parola taşıyabiliyor.
        env_names: Object.keys(group.env),
        muted: !!group.muted,
        tabs: group.tabs.map((tab) => {
          const cwd = folderOf(tab);
          return {
            id: tab.id,
            name: tabLabel(tab),
            cwd,
            git_branch: (cwd && gitInfo[cwd]?.branch) || null,
            started: sessions.has(tab.id),
            running: !!running[tab.id],
            last_command: tab.lastCommand,
            locked: tab.locked,
            muted: !!tab.muted,
          };
        }),
      })),
    };
  },

  read_output(args) {
    const session = shownSession(args.tab_id);
    const run = session.commandRuns().at(-1);
    const status = session.exited
      ? "shell_ended"
      : !session.integration && !session.starting
        ? "unknown"
        : !run
          ? "idle"
          : run.ended
            ? "finished"
            : "running";
    return {
      status,
      ...(run && { command: run.command, exit_code: run.exitCode }),
      output: tail(session, args.lines ?? 200),
    };
  },

  async wait_command(args) {
    const session = shownSession(args.tab_id);
    const run = session.commandRuns().at(-1);
    const reports = session.integration || session.starting;
    if (!reports && !args.quiet_seconds) {
      fail("This shell does not report when a command ends. Pass quiet_seconds to wait until it stops printing.");
    }
    if (reports && !run) return { status: "idle", note: "No command has run in this tab." };
    return {
      ...(run && { command: run.command }),
      ...(await outcome(args.tab_id, session, {
        find: (runs) => runs.find(({ id }) => id === run?.id),
        deadline: Date.now() + (args.timeout_seconds ?? 45) * 1000,
        quietMs: seconds(args.quiet_seconds),
        lines: WAIT_LINES,
      })),
    };
  },

  async list_history(args) {
    const page = await api.historyQuery({
      query: args.query ?? null,
      tabId: args.tab_id ?? null,
      groupId: args.group_id ?? null,
      limit: args.limit ?? 50,
    });
    return { total: page.total, entries: page.entries };
  },

  list_favorites: () => store().favorites,

  async list_sessions(args) {
    const { sessions: all, runs, meta } = await agents();
    const query = String(args.query ?? "").toLocaleLowerCase();
    const offset = args.offset ?? 0;
    const open = new Map(Object.values(runs).map((run) => [`${run.tool}:${run.sessionId}`, run.tabId]));
    const text = (s: AgentSession) => `${meta.names[agentKey(s)] ?? ""}\n${s.title ?? ""}\n${s.cwd}`;
    return all
      .filter((s) => !args.folder || boardKey(s) === args.folder)
      .filter((s) => !query || text(s).toLocaleLowerCase().includes(query))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(offset, offset + (args.limit ?? 50))
      .map((s) => ({
        key: agentKey(s),
        tool: s.tool,
        id: s.id,
        name: meta.names[agentKey(s)] ?? null,
        title: s.title,
        folder: boardKey(s),
        group_id: meta.members[agentKey(s)] ?? null,
        cwd: s.cwd,
        branch: s.branch,
        updated_at: s.updatedAt,
        activity: s.activity,
        tab_id: open.get(`${s.tool}:${s.id}`) ?? null,
      }));
  },

  async list_session_folders() {
    const { sessions: all, meta } = await agents();
    const { nodes, folders } = sessionBoard(all, meta);
    return {
      main_groups: nodes.flatMap(({ id, main }) =>
        main ? [{ id, name: main.name, color: main.color ?? null }] : [],
      ),
      folders: folders.map((folder) => ({
        folder: folder.key,
        name: folder.label,
        path: folder.path,
        main_group_id: folder.main,
        favorite: folder.prefs.favorite === true,
        hidden: folder.prefs.hidden === true,
        color: folder.prefs.color ?? null,
        sessions: folder.sessions.length,
        groups: folder.groups.map(({ group, parent, sessions: mine }) => ({
          id: group.id,
          name: group.name,
          parent_id: parent,
          color: group.color ?? null,
          sessions: mine.length,
        })),
      })),
    };
  },

  async update_session_folder(args) {
    const { sessions: all, meta, changeMeta } = await agents();
    const board = sessionBoard(all, meta);
    const { key } = folderByKey(board, args.folder);
    const { name, favorite, hidden, color, main_group_id } = args;
    if ([name, favorite, hidden, color, main_group_id].every((value) => value === undefined)) {
      fail("Nothing to change.");
    }
    const main = main_group_id && mainGroup(meta, main_group_id).id;
    const ink = color === undefined ? {} : labelPatch({ color });
    changeMeta((m) =>
      setBoardFolders(main ? placeOnBoard(m, board.order, [key], { where: "into", id: main }) : m, [key], {
        ...(name === undefined ? {} : { name }),
        ...(favorite === undefined ? {} : { favorite }),
        ...(hidden === undefined ? {} : { hidden }),
        ...ink,
        ...(main_group_id === "" ? { main: "" } : {}),
      }),
    );
    return "Updated.";
  },

  async create_main_group(args) {
    const { sessions: all, meta, changeMeta } = await agents();
    const board = sessionBoard(all, meta);
    const name = nameOf(args.name);
    // Biri bile yanlışsa ana grup hiç açılmıyor.
    const keys = [...new Set((args.folders ?? []) as string[])].map((key) => folderByKey(board, key).key);
    const same = meta.mainGroups.find((main) => main.name === name);
    if (same) {
      changeMeta((m) => placeOnBoard(m, board.order, keys, { where: "into", id: same.id }));
      return { id: same.id, existing: true };
    }
    const id = newId("mgr");
    changeMeta((m) => addMainGroup(m, { id, name, collapsed: false }, keys));
    return { id };
  },

  async rename_main_group(args) {
    const { meta, changeMeta } = await agents();
    const { id } = mainGroup(meta, args.id);
    const patch = labelPatch(args);
    changeMeta((m) => updateMainGroup(m, id, patch));
    return "Updated.";
  },

  async delete_main_group(args) {
    const { meta, changeMeta } = await agents();
    const { id, name } = mainGroup(meta, args.id);
    await confirm({
      title: t("board.deleteMain"),
      message: t("board.deleteMainMessage", { name }),
      confirmLabel: t("confirm.delete"),
      danger: true,
    });
    changeMeta((m) => removeMainGroup(m, id));
    return "Deleted.";
  },

  async create_session_group(args) {
    const { sessions: all, meta, changeMeta } = await agents();
    const folder = folderByKey(sessionBoard(all, meta), args.folder);
    const name = nameOf(args.name);
    const parent: string | null = args.parent_id || null;
    if (parent && !folder.groups.some(({ group }) => group.id === parent)) {
      fail("The folder has no such session group. Call list_session_folders.");
    }
    // İstek yinelenirse ikinci kopya oluşmasın; başka bir grubun altındaki aynı ad ayrı.
    const same = folder.groups.find((item) => item.parent === parent && item.group.name === name)?.group;
    if (same) return { id: same.id, existing: true };
    const id = newId("sgr");
    const owner = groupOwner(folder);
    changeMeta((m) =>
      setBoardFolders(
        parent
          ? addSubgroup(m, parent, { id, name })
          : addSessionGroup(m, owner, { id, name, collapsed: false, folder: folder.key }),
        [folder.key],
        { open: true },
      ),
    );
    return { id };
  },

  async rename_session_group(args) {
    const { meta, changeMeta } = await agents();
    const { id } = sessionGroup(meta, args.id);
    const patch = labelPatch(args);
    changeMeta((m) => updateSessionGroup(m, id, patch));
    return "Updated.";
  },

  async delete_session_group(args) {
    const { meta, changeMeta } = await agents();
    const group = sessionGroup(meta, args.id);
    await confirm({
      title: t("agents.deleteGroupTitle"),
      message: deleteGroupMessage(meta, group),
      confirmLabel: t("confirm.delete"),
      danger: true,
    });
    changeMeta((m) => removeSessionGroup(m, group.id));
    return "Deleted.";
  },

  async move_sessions(args) {
    const { sessions: all, meta, changeMeta } = await agents();
    const target = args.group_id ? sessionGroup(meta, args.group_id).id : null;
    // Biri bile yanlışsa hiçbiri taşınmıyor: yarım kalmış aktarım fark edilmez.
    const keys = [...new Set(args.sessions as string[])].map((key) => agentKey(sessionByKey(all, key)));
    if (keys.length === 0) fail("No sessions were given.");
    changeMeta((m) => keys.reduce((next, key) => putInGroup(next, key, target), m));
    return { moved: keys.length };
  },

  async rename_session(args) {
    const { sessions: all, changeMeta } = await agents();
    const key = agentKey(sessionByKey(all, args.session));
    changeMeta((m) => renameSession(m, key, args.name));
    return "Renamed.";
  },

  async delete_sessions(args) {
    const { sessions: all, remove } = await agents();
    const picked = [...new Set(args.sessions as string[])].map((key) => sessionByKey(all, key));
    if (picked.length === 0) fail("No sessions were given.");
    const deleted = await remove(picked, async (request) => {
      await confirm(request);
      return true;
    });
    if (deleted.length === 0) fail("Nothing was deleted. Sessions that are open cannot be deleted.");
    return { deleted };
  },

  async list_ports() {
    await usePorts.getState().refresh();
    const ports = usePorts.getState().ports ?? fail("The ports could not be read. Try again.");
    return ports
      .map(({ tabId, ...port }) => ({ ...port, tab_id: tabId }))
      .sort((a, b) => Number(!a.tab_id) - Number(!b.tab_id));
  },

  async list_projects() {
    const run = (at: ProjectRow["serving"]) =>
      at && {
        tab_id: at.tabId,
        command: at.command,
        ports: serverPorts(usePorts.getState().ports ?? [], at.tabId).map((p) => p.port),
      };
    return (await projects()).map((project) => ({
      path: project.path,
      name: project.name,
      group_id: project.group.id,
      start: project.starts,
      build: project.builds,
      other: project.others,
      running: run(project.serving),
      building: run(project.building),
      ports_outside_app: project.outside.map((p) => p.port),
    }));
  },

  async git_status(args) {
    const { cwd, git } = await gitOf(args.tab_id);
    const [outgoing, stashes] = await Promise.all([
      api.gitOutgoing(cwd).catch(() => null),
      api.gitStashes(cwd).catch(() => []),
    ]);
    return { ...git, outgoing, stashes };
  },

  async git_diff(args) {
    const { cwd, git } = await gitOf(args.tab_id);
    const change = changeOf(git, args.file);
    const diff = await api.gitDiff(cwd, change.path, change.status === "??");
    return diff === null ? fail("The diff could not be read.") : diff.slice(0, MAX_TEXT);
  },

  async list_files(args) {
    const root = await api.mcpResolvePath(openFolders(), cwdOf(args.tab_id));
    const query = String(args.query ?? "").toLowerCase();
    const files = (await api.listFiles(root)).filter((f) => f.toLowerCase().includes(query));
    return { root, total: files.length, files: files.slice(0, args.limit ?? 500) };
  },

  async search_files(args) {
    const root = await api.mcpResolvePath(openFolders(), cwdOf(args.tab_id));
    const found = await api.searchText(Date.now(), root, args.query, {
      caseSensitive: !!args.case_sensitive,
      wholeWord: !!args.whole_word,
      regex: !!args.regex,
    });
    const lines = found.files.flatMap((f) => f.lines.map((l) => `${f.path}:${l.line}: ${l.text}`));
    const text = lines.join("\n");
    return `${found.matches} matches in ${root}${found.truncated ? " (truncated)" : ""}\n${text.slice(0, MAX_TEXT)}`;
  },

  async read_file(args) {
    const path = await api.mcpResolvePath(openFolders(), absolute(args.tab_id, args.path));
    const file = (await api.readTextFile(path)) ?? fail("File not found.");
    if (file.binary) fail("This is a binary file.");
    const lines = file.text.split("\n");
    const from = (args.offset ?? 1) - 1;
    const text = lines.slice(from, from + (args.limit ?? 1000)).join("\n");
    const cut = file.truncated || text.length > MAX_TEXT || from + (args.limit ?? 1000) < lines.length;
    return text.slice(0, MAX_TEXT) + (cut ? "\n[more content follows; use offset]" : "");
  },

  get_settings: () => settingsView(store().settings),

  // ------------------------------------------------------- değiştirme

  async create_group(args, call) {
    const name = String(args.name).trim() || fail("The name is empty.");
    if (args.default_cwd) await allowFolder(args.default_cwd, call);
    const id = store().addGroup(name);
    if (args.default_cwd) store().updateGroup(id, { defaultCwd: args.default_cwd });
    return { group_id: id };
  },

  async update_group(args, call) {
    const group = groupById(args.group_id);
    const patch: Partial<Group> = {};
    if (args.name !== undefined) patch.name = String(args.name).trim() || fail("The name is empty.");
    if (args.color !== undefined) patch.color = HEX.test(args.color) ? args.color : fail("Color must be #rrggbb.");
    if (args.collapsed !== undefined) patch.collapsed = args.collapsed;
    if (args.favorite !== undefined) patch.favorite = args.favorite;
    if (args.muted !== undefined) patch.muted = args.muted;
    if (args.default_cwd !== undefined) {
      if (args.default_cwd) await allowFolder(args.default_cwd, call);
      patch.defaultCwd = args.default_cwd || null;
    }
    store().updateGroup(group.id, patch);
    return "Updated.";
  },

  async delete_group(args) {
    const group = groupById(args.group_id);
    if (store().groups.length <= 1) fail("The last group cannot be deleted.");
    if (!canDeleteGroup(group)) fail("The group has locked tabs.");
    await confirm({
      title: t("confirm.deleteGroupTitle"),
      message: group.tabs.length
        ? t("confirm.deleteGroupMessage", { name: groupLabel(group), n: group.tabs.length })
        : t("confirm.deleteGroupEmptyMessage", { name: groupLabel(group) }),
      confirmLabel: t("confirm.delete"),
      danger: true,
    });
    await store().deleteGroup(group.id, { confirm: false });
    return store().groups.some((g) => g.id === group.id) ? fail("The group could not be deleted.") : "Deleted.";
  },

  async open_tab(args, call) {
    if (args.group_id) groupById(args.group_id);
    const { profiles } = store().settings;
    if (args.profile_id && !profiles.some((p) => p.id === args.profile_id)) fail("No such profile. See get_settings.");
    if (args.cwd) await allowFolder(args.cwd, call);
    const id =
      store().addTab({ groupId: args.group_id, cwd: args.cwd, profileId: args.profile_id }) ??
      fail("The tab could not be opened.");
    if (args.name) store().updateTab(id, { customTitle: String(args.name).trim() || null });
    return { tab_id: id };
  },

  update_tab(args) {
    const tab = tabById(args.tab_id);
    if (args.group_id) groupById(args.group_id);
    if (args.name !== undefined) store().updateTab(tab.id, { customTitle: String(args.name).trim() || null });
    if (args.locked !== undefined && args.locked !== tab.locked) store().toggleTabLock(tab.id);
    if (args.muted !== undefined) store().updateTab(tab.id, { muted: args.muted });
    if (args.group_id || args.index !== undefined) {
      const current = store().groups.find((g) => g.tabs.some((item) => item.id === tab.id));
      const target = groupById(args.group_id ?? current?.id);
      store().moveTabTo(tab.id, target.id, args.index ?? target.tabs.length);
    }
    return "Updated.";
  },

  activate_tab(args) {
    store().setActiveTab(tabById(args.tab_id).id);
    return "Activated.";
  },

  /**
   * Sormuyor. BİLDİRİLEN: "bilgisayar başında olmadan telefondan da işlem
   * yapıyorum, sekmeler açık kalıyor, silemiyorum." Yanıtlayan olmayınca soru
   * `CONFIRM_MS` sonra reddediliyordu. Kapanmaması gereken sekmenin yolu kilit.
   */
  async close_tab(args) {
    const tab = tabById(args.tab_id);
    if (!canCloseTab(tab)) fail("The tab is locked.");
    await store().closeTab(tab.id, { confirm: false });
    const left = store().groups.some((g) => g.tabs.some((item) => item.id === tab.id));
    return left ? fail("The tab could not be closed.") : "Closed.";
  },

  async save_favorite(args) {
    const command = String(args.command).trim() || fail("The command is empty.");
    const { label, note, folder, cwd } = args;
    const saved = await store().addFavorite({ command, label, note, folder, cwd });
    return saved ? { id: saved.id } : fail("The favorite could not be saved; it may already exist.");
  },

  async delete_favorite(args) {
    const favorite = store().favorites.find((f) => f.id === args.id) ?? fail("No such favorite.");
    await confirm({
      title: t("confirm.removeFavoriteTitle"),
      message: t("confirm.removeFavoriteMessage", { command: favorite.label || favorite.command }),
      detail: t("confirm.removeFavoriteDetail"),
      confirmLabel: t("confirm.remove"),
      danger: true,
    });
    await api.favoritesRemove([favorite.id]);
    await store().loadFavorites();
    return "Deleted.";
  },

  async delete_history(args) {
    const ids: string[] = [...new Set(args.ids as string[])];
    if (ids.length === 0) fail("No entries were given.");
    await confirm({
      title: t("confirm.deleteHistoryTitle"),
      message: tp("confirm.deleteHistory", ids.length),
      confirmLabel: t("confirm.delete"),
      danger: true,
    });
    const deleted = await api.historyDelete(ids);
    await store().loadSuggestHistory();
    return { deleted };
  },

  async update_settings(args) {
    const { settings } = store();
    const appearance = checkedPatch(settings.appearance, args.appearance, APPEARANCE);
    const behavior = checkedPatch(settings.behavior, args.behavior, BEHAVIOR);
    if (Object.keys(appearance).length) await store().patchAppearance(appearance);
    if (Object.keys(behavior).length) await store().patchBehavior(behavior);
    if (args.language) await store().setLanguage(args.language);
    return "Updated.";
  },

  async git_stage(args) {
    const { cwd, git } = await gitOf(args.tab_id);
    const changes = args.files ? (args.files as string[]).map((file) => changeOf(git, file)) : git.changes;
    const paths = args.unstage ? unstagePaths(changes) : stagePaths(changes);
    await (args.unstage ? store().unstageFiles(cwd, paths) : store().stageFiles(cwd, paths));
    return { files: paths.length };
  },

  async git_commit(args) {
    const { cwd, git } = await gitOf(args.tab_id);
    if (!git.staged) fail("Nothing is staged. Use git_stage first.");
    return { commit: await store().commitStaged(cwd, args.message) };
  },

  async git_push(args) {
    const { cwd, git } = await gitOf(args.tab_id);
    if (git.detached || git.unborn) fail("There is no branch to push.");
    await confirm({
      title: t("mcp.askPushTitle"),
      message: t("mcp.askPush", { branch: git.branch }),
      code: git.root,
      confirmLabel: t("mcp.allow"),
      danger: true,
    });
    const now = await api.gitInfo(cwd);
    if (now?.branch !== git.branch) fail("The branch changed while waiting for confirmation.");
    await store().pushBranch(cwd);
    return "Pushed.";
  },

  async git_stash(args) {
    const { cwd, git } = await gitOf(args.tab_id);
    if (args.action === "push") {
      const untracked = args.include_untracked ?? true;
      const files = git.changes.filter((c) => untracked || c.status !== "??");
      if (files.length === 0) fail("There is nothing to stash.");
      if ((git.changeCount ?? 0) > git.changes.length) fail("Too many changes to stash from here.");
      const paths = files.flatMap((c) => (c.origPath ? [c.origPath, c.path] : [c.path]));
      await store().stashChanges(cwd, args.message ?? "", paths, untracked);
      return "Stashed.";
    }
    if (!args.id) fail("id is required.");
    await store().applyStash(cwd, args.id, { pop: args.action === "pop", index: false });
    return "Applied.";
  },

  async git_stash_drop(args) {
    const { cwd } = await gitOf(args.tab_id);
    const stash = (await api.gitStashes(cwd)).find((s) => s.id === args.id) ?? fail("No such stash.");
    await confirm({
      title: t("confirm.dropStashTitle"),
      message: t("confirm.dropStashMessage", { name: stash.name || t("git.stashUnnamed") }),
      detail: t("confirm.dropStashDetail"),
      confirmLabel: t("confirm.delete"),
      danger: true,
    });
    await store().dropStash(cwd, stash.id);
    return "Deleted.";
  },

  async git_revert(args) {
    const { cwd, git } = await gitOf(args.tab_id);
    const change = changeOf(git, args.file);
    const untracked = change.status === "??";
    await confirm({
      title: t(untracked ? "confirm.revertUntrackedTitle" : "confirm.revertTitle"),
      message: t(untracked ? "confirm.revertUntrackedMessage" : "confirm.revertMessage", { path: change.path }),
      detail: t(untracked ? "confirm.revertUntrackedDetail" : "confirm.revertDetail"),
      confirmLabel: t(untracked ? "confirm.deleteFile" : "confirm.revertButton"),
      danger: true,
    });
    await api.gitRevert(cwd, change.path, untracked);
    await store().refreshGit(cwd);
    return "Reverted.";
  },

  async write_file(args) {
    const path = absolute(args.tab_id, args.path);
    const written = await api.mcpWriteFile(openFolders(), path, args.text, !!args.overwrite);
    void store().refreshGit(cwdOf(args.tab_id));
    return { path: written };
  },

  async show_file(args) {
    const path = await api.mcpResolvePath(openFolders(), absolute(args.tab_id, args.path));
    if (!(await api.statFile(path))) fail("File not found.");
    store().openFile(path, args.line ? { line: args.line, col: 0, len: 0 } : undefined);
    return "Opened.";
  },

  // ------------------------------------------------- komut çalıştırma

  run_command: runCommand,

  async send_input(args, call) {
    const tab = tabById(args.tab_id);
    const text = String(args.text) + (args.enter === false ? "" : "\r");
    if (!text) fail("The text is empty.");
    await confirmRun(call, {
      title: t("mcp.askInputTitle"),
      message: t("mcp.askInput", { name: tabLabel(tab) }),
      code: visible(String(args.text)),
      confirmLabel: t("mcp.allow"),
    });
    const session = await liveSession(tab.id);
    const starts = args.enter !== false && String(args.text).trim();
    if (!starts || !session.integration || !session.inputSignals().atPrompt) {
      session.sendKeys(text);
      return "Sent.";
    }
    // İstemdeki Enter komut başlatıyor. Başlaması bekleniyor: hemen ardından
    // gelen `wait_command` önceki komutun sonucunu almasın.
    const lastRun = () => session.commandRuns().at(-1)?.id;
    const before = lastRun();
    session.submitCommand(String(args.text));
    const startBy = Date.now() + SILENT_MS;
    while (lastRun() === before && !session.exited && Date.now() < startBy) {
      await runChange(session, startBy - Date.now());
    }
    return lastRun() === before
      ? "Sent. The shell has not started it yet; check with read_output."
      : "Sent. Call wait_command to wait for the command to end.";
  },

  async stop_command(args, call) {
    const tab = tabById(args.tab_id);
    if (!sessions.get(tab.id)) fail("Nothing is running in this tab.");
    await confirmRun(call, {
      title: t("mcp.askStopTitle"),
      message: t("mcp.askStop", { name: tabLabel(tab) }),
      confirmLabel: t("mcp.allow"),
    });
    store().stopRunning(tab.id);
    return "Sent Ctrl+C.";
  },

  async restart_tab(args, call) {
    const tab = tabById(args.tab_id);
    const request = {
      title: t("mcp.askRestartTitle"),
      message: t("mcp.askRestart", { name: tabLabel(tab) }),
      confirmLabel: t("mcp.allow"),
      danger: true,
    };
    if (sessions.get(tab.id)?.running) await confirm(request);
    else await confirmRun(call, request);
    await store().restartTab(tab.id);
    return "Restarted.";
  },

  async run_project(args, call) {
    const started = Date.now();
    const project =
      (await projects()).find(({ path }) => sameDir(path, args.path)) ??
      fail("No such project. Call list_projects.");
    const { path, name, group, starts, builds, others, serving, building } = project;
    const { run, build, stop, restart } = usePorts.getState();
    if (args.action === "start" || args.action === "build") {
      const own = args.action === "start" ? starts : builds;
      const command = args.command ?? own[0] ?? fail(`This project has no ${args.action} command.`);
      if (![...starts, ...builds, ...others].includes(command)) {
        fail("Not a command of this project. See list_projects, or use run_command.");
      }
      if (args.action === "start" && serving) {
        fail(`The project is already running in tab ${serving.tabId}. Use restart.`);
      }
      await confirmRun(call, {
        title: t("mcp.askRunTitle"),
        message: t("mcp.askProject", { name }),
        code: visible(command),
        confirmLabel: t("confirm.run"),
      });
      const at = { path, groupId: group.id };
      const before = new Set([...sessions.values()].flatMap((session) => session.commandRuns().map(({ id }) => id)));
      const tabId =
        (args.action === "build" ? build({ ...at, serving }, command) : run(at, command)) ??
        fail("The tab could not be opened.");
      if (args.action === "start") return { tab_id: tabId };
      // `dotnet watch` kendi içinde derliyor; biten bir komut yok.
      if (serving?.tabId === tabId && isHotReload(serving.command)) {
        return { tab_id: tabId, status: "running", note: "Asked the running watcher to rebuild. Follow it with read_output." };
      }
      const deadline = started + CALL_MS;
      return {
        tab_id: tabId,
        ...(await outcome(tabId, await liveSession(tabId, false), {
          // Durdurulan sunucu eski komut; ilk yeni komut derleme.
          find: (runs) => runs.find(({ id }) => !before.has(id)),
          deadline,
          startBy: deadline,
          lines: RUN_LINES,
        })),
      };
    }

    const { tabId, command } = serving ?? building ?? fail("Nothing is running in this project.");
    const again = args.action === "restart";
    await confirmRun(call, {
      title: t(again ? "mcp.askRunTitle" : "mcp.askStopTitle"),
      message: again
        ? t("mcp.askProjectAgain", { name })
        : t("mcp.askStop", { name: tabLabel(tabById(tabId)) }),
      code: visible(command),
      confirmLabel: t("mcp.allow"),
    });
    if (!(await (again ? restart(tabId) : stop(tabId)))) {
      fail("The command did not stop. Look at its tab with read_output.");
    }
    return again ? "Restarted." : "Stopped.";
  },

  async open_session(args, call) {
    const groupId = args.group_id ? groupById(args.group_id).id : (store().activeGroupId ?? fail("No group is open."));
    await useAgents.getState().refresh();
    const { scan, runs, open } = useAgents.getState();
    const session =
      scan?.sessions.find((s) => s.tool === args.tool && s.id === args.id) ?? fail("No such session.");
    const here = Object.values(runs).some((run) => run.tool === session.tool && run.sessionId === session.id);
    // Deponun kendi sorusu Enter'la onaylanıyor; bir istemci onu açtırmasın.
    // Arka plandaki işe sekme yalnızca bağlanıyor.
    if (!here && session.open && session.open !== "background") {
      fail("This session is open in another place. The user can open it from N-Terminal.");
    }
    await confirmRun(call, {
      title: t("mcp.askSessionTitle"),
      message: session.title || session.id,
      code: session.cwd,
      confirmLabel: t("mcp.allow"),
    });
    await open(session, groupId);
    return { tab_id: store().activeTab()?.tab.id ?? null };
  },
};

/** Bir çağrıyı yürütür ve sonucunu Rust'a verir. */
export async function answerMcpCall(call: McpCall): Promise<void> {
  let ok = true;
  let text: string;
  try {
    const tool = Object.hasOwn(TOOLS, call.tool) ? TOOLS[call.tool] : fail("Unknown tool.");
    const result = await tool(call.args, call);
    text = typeof result === "string" ? result : JSON.stringify(result);
  } catch (err) {
    ok = false;
    text = err instanceof Error ? err.message : String(err);
  }
  await api.mcpReply(call.id, ok, text).catch(() => {});
}

/** Çağrıları dinler; sunucu ancak dinleyici kurulunca başlıyor. */
export function startMcp(): () => void {
  let unlisten: (() => void) | undefined;
  let disposed = false;
  void onMcpCall((call) => void answerMcpCall(call))
    .then((stop) => {
      if (disposed) return stop();
      unlisten = stop;
      return api.mcpReady();
    })
    .catch(() => {});
  return () => {
    disposed = true;
    unlisten?.();
  };
}

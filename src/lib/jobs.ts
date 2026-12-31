import type {
  Behavior,
  Group,
  JobModel,
  JobNotice,
  JobPermission,
  JobProblem,
  JobProblemCode,
  JobQuestion,
  JobSetup,
  JobState,
  JobTask,
  JobView,
  JobWait,
} from "../types";
import { baseName, formatUptime } from "./format";
import { localeTag, t } from "./i18n";
import { groupLabel } from "./labels";
import type { MsgKey } from "./messages";

/**
 * İşler sayfasının saf kuralları: durumun adı ve rengi, projelere ayırma,
 * formun başlangıcı, bildirimin metni. Sıranın kendisi Rust'ta (`jobs.rs`).
 */

// ------------------------------------------------------------------- durum

export interface JobLook {
  label: MsgKey;
  tone: "ok" | "warn" | "dim";
  mark: "dot" | "check" | "clock" | "hand" | "skip";
}

const ok = (label: MsgKey): JobLook => ({ label, tone: "ok", mark: "dot" });
const warn = (label: MsgKey): JobLook => ({ label, tone: "warn", mark: "dot" });
const wait = (label: MsgKey): JobLook => ({ label, tone: "dim", mark: "clock" });

const STATE_LOOK: Record<Exclude<JobState, "queued">, JobLook> = {
  starting: ok("jobs.starting"),
  running: ok("jobs.running"),
  question: warn("jobs.question"),
  permission: warn("jobs.permission"),
  plan: warn("jobs.plan"),
  limit: warn("jobs.limit"),
  notReady: warn("jobs.notReady"),
  sessionOpen: warn("jobs.sessionOpen"),
  failed: warn("jobs.failed"),
  interrupted: warn("jobs.interrupted"),
  stopped: warn("jobs.stopped"),
  unknown: warn("jobs.unknown"),
  done: { label: "jobs.done", tone: "dim", mark: "check" },
  skipped: { label: "jobs.skipped", tone: "dim", mark: "skip" },
};

const WAIT_LOOK: Record<JobWait, JobLook> = {
  turn: wait("jobs.after"),
  paused: wait("jobs.paused"),
  approval: warn("jobs.approval"),
  limit: wait("jobs.waitLimit"),
  slot: wait("jobs.waitSlot"),
  folder: wait("jobs.waitFolder"),
  session: warn("jobs.sessionOpen"),
  retry: wait("jobs.queued"),
};

type Looked = Pick<JobView, "state" | "wait" | "ahead" | "askFirst">;

/** `paused`: sıra duruyor; önündeki bitse de başlamayacak. */
export function jobLook({ state, wait: held, ahead, askFirst }: Looked, paused: boolean): JobLook {
  if (state !== "queued") return STATE_LOOK[state] ?? STATE_LOOK.unknown;
  if (askFirst && held !== "approval" && held !== "session") {
    return { label: "jobs.askFirst", tone: "dim", mark: "hand" };
  }
  if (paused) return WAIT_LOOK.paused;
  if (!held || (held === "turn" && !ahead)) return wait("jobs.queued");
  return WAIT_LOOK[held];
}

export const isFinished = ({ state }: Pick<JobView, "state">) =>
  state === "done" || state === "skipped";

export const isWorking = ({ state }: Pick<JobView, "state">) =>
  state === "starting" || state === "running";

/**
 * Claude'a verilmemiş: düzenlenebiliyor, taşınabiliyor, çıkarılabiliyor.
 * Session'ı bilinmeyen "Bilinmiyor" işi verilmişti, öyle sayılmıyor.
 */
export const isWaiting = (job: Pick<JobView, "state" | "sessionId">) =>
  !job.sessionId && !isFinished(job) && job.state !== "starting" && job.state !== "unknown";

/** Kullanıcı bir şey yapmadan ilerlemeyecek. */
export function needsUser(job: Looked & Pick<JobView, "resetsAt">): boolean {
  if (job.state === "limit") return job.resetsAt === null;
  return jobLook(job, false).tone === "warn";
}

export type JobFilter = "user" | "working";

interface FilterRule {
  label: MsgKey;
  none: MsgKey;
  has: (job: JobView) => boolean;
}

export const JOB_FILTERS: Record<JobFilter, FilterRule> = {
  user: { label: "jobs.filterUser", none: "jobs.noneUser", has: needsUser },
  working: { label: "jobs.running", none: "jobs.noneWorking", has: isWorking },
};

const WHY: Partial<Record<JobWait, MsgKey>> = {
  approval: "jobs.whyApproval",
  limit: "jobs.whyLimit",
  slot: "jobs.whySlot",
  folder: "jobs.whyFolder",
};

/** Başlamamış iş neden bekliyor, tam cümleyle. `before`: beklediği işin adı. */
export function waitReason(job: Looked, paused: boolean, before?: string): string | null {
  const { state, wait: held, askFirst } = job;
  const turn = before ? t("jobs.whyAfter", { title: before }) : null;
  // Önüne başka iş alınmış: takıldığı yer düzelse de sırası gelmeden başlamıyor.
  if (state !== "queued" && turn) return turn;
  if (state === "sessionOpen" || (state === "queued" && held === "session")) {
    return t("jobs.whySession");
  }
  if (state !== "queued") return null;
  if (askFirst && held !== "approval") return t("jobs.whyAskFirst");
  if (paused) return t("jobs.whyPaused");
  if (turn) return turn;
  const why = held && WHY[held];
  return why ? t(why) : null;
}

/** Açılışta sıranın neden durduğu; `titles` uygulama kapalıyken bitenler. */
export function reopenedText(titles: readonly string[]): string {
  const [title] = titles;
  if (!title) return t("jobs.reopened");
  if (titles.length === 1) return t("jobs.reopenedOne", { title });
  const some = titles.slice(0, 3).join(", ") + (titles.length > 3 ? "…" : "");
  return t("jobs.reopenedMany", { n: titles.length, titles: some });
}

const PROBLEM: Record<Exclude<JobProblemCode, "claude">, MsgKey> = {
  missing: "jobs.problemMissing",
  old: "jobs.problemOld",
  login: "jobs.problemLogin",
  disabled: "jobs.problemDisabled",
  folder: "jobs.problemFolder",
  trust: "jobs.problemTrust",
  talk: "jobs.problemTalk",
  worktree: "jobs.problemWorktree",
  gone: "jobs.problemGone",
  stoppedElsewhere: "jobs.problemStoppedElsewhere",
  lost: "jobs.problemLost",
  quiet: "jobs.problemQuiet",
  byYou: "jobs.problemByYou",
  timeLimit: "jobs.problemTimeLimit",
  timeout: "jobs.problemTimeout",
};

export function problemText({ code, text }: JobProblem): string {
  if (code === "claude") return text || t("jobs.problemNone");
  return t(PROBLEM[code], { version: text });
}

/**
 * Seçenekli sorunun yanıtı: tek soruda yalnızca seçilen, birden çok soruda
 * sorusuyla. Elle yazılan sonda.
 */
export function answerText(
  questions: readonly JobQuestion[],
  picked: readonly (readonly string[])[],
  typed: string,
): string {
  const lines = questions.flatMap(({ question }, at) => {
    const own = picked[at]?.join(", ");
    if (!own) return [];
    return questions.length > 1 ? `${question} ${own}` : own;
  });
  return [...lines, typed.trim()].filter(Boolean).join("\n");
}

// ---------------------------------------------------------------- süre, token

/** Çalıştığı süre. Çalışırken görüntünün anından (`at`) sürüyor. */
export function workedMs(job: Pick<JobView, "state" | "workedMs">, at: number, now = Date.now()) {
  return job.workedMs + (job.state === "running" ? Math.max(0, now - at) : 0);
}

export function limitText(minutes: number): string {
  if (minutes === 0) return t("jobs.limitNone");
  return minutes % 60 === 0
    ? t("jobs.limitHours", { n: minutes / 60 })
    : t("jobs.limitMinutes", { n: minutes });
}

/** "14 dk", sürerken "14 dk (sınır 2 saat)". */
export function durationText(job: JobView, at: number, now?: number): string {
  const time = formatUptime(workedMs(job, at, now));
  if (isFinished(job) || job.limitMin === 0) return time;
  return t("jobs.durationLimit", { time, limit: limitText(job.limitMin) });
}

/** "31 bin", "850". */
export function shortCount(n: number): string {
  const turkish = localeTag().startsWith("tr");
  return new Intl.NumberFormat(localeTag(), {
    notation: "compact",
    // Türkçenin kısası "31 B": bayt sanılıyor.
    compactDisplay: turkish ? "long" : "short",
    maximumFractionDigits: n < 10_000 ? 1 : 0,
  }).format(n);
}

// ----------------------------------------------------------------- projeler

export interface JobRow {
  job: JobView;
  /** Projedeki yeri, birden başlıyor. */
  n: number;
  /** Beklediği işin yeri. */
  after: number | null;
}

export interface JobProject {
  key: string;
  path: string;
  name: string;
  /** Adı ve rengi veren grup; silinmişse yok. */
  group: Group | null;
  rows: JobRow[];
  done: number;
}

/**
 * İşler projelerine ayrılmış, sıraları bozulmadan. İşi süren projeler üstte;
 * aralarında grupların sırası.
 */
export function jobProjects(jobs: readonly JobView[], groups: readonly Group[]): JobProject[] {
  const lists = new Map<string, JobView[]>();
  for (const job of jobs) {
    const list = lists.get(job.project);
    if (list) list.push(job);
    else lists.set(job.project, [job]);
  }
  const projects = [...lists].map(([key, list]): JobProject => {
    const path = list[0].projectPath;
    const ids = list.map((job) => job.groupId).reverse();
    const group = ids.map((id) => groups.find((g) => g.id === id)).find((g) => !!g) ?? null;
    return {
      key,
      path,
      name: group ? groupLabel(group) : baseName(path),
      group,
      rows: list.map((job, at) => {
        const ahead = list.findIndex(({ id }) => id === job.ahead);
        return { job, n: at + 1, after: ahead < 0 ? null : ahead + 1 };
      }),
      done: list.filter(({ state }) => state === "done").length,
    };
  });
  const over = ({ rows }: JobProject) => rows.every(({ job }) => isFinished(job));
  const place = ({ group }: JobProject) => (group ? groups.indexOf(group) : groups.length);
  return projects.sort((a, b) => Number(over(a)) - Number(over(b)) || place(a) - place(b));
}

/**
 * Projenin başındaki bitmiş işlerden kaçı katlanıyor. Sonuncusu hep görünüyor;
 * tek iş için katlanmıyor, satırı zaten o kadar yer tutuyor.
 */
export function foldedCount(rows: readonly JobRow[]): number {
  const left = rows.findIndex(({ job }) => !isFinished(job));
  const finished = left < 0 ? rows.length : left;
  return finished > 2 ? finished - 1 : 0;
}

/** Sayfa açılınca seçili gelen iş: bekleyen, yoksa çalışan, yoksa ilk satır. */
export function firstJob(projects: readonly JobProject[]): JobView | null {
  const jobs = projects.flatMap(({ rows }) => rows.slice(foldedCount(rows)).map(({ job }) => job));
  return jobs.find(needsUser) ?? jobs.find(isWorking) ?? jobs[0] ?? null;
}

/**
 * `jobMove`un hedefi: bekleyen işi `to` sırasındaki işin önüne, son sıraya
 * `null` ile. Yeri değişmeyecekse ya da başlamış bir işin önüne geçecekse
 * `undefined`.
 */
export function dropTarget(
  rows: readonly JobRow[],
  id: string,
  to: number,
): string | null | undefined {
  const from = rows.findIndex(({ job }) => job.id === id);
  if (from < 0 || !isWaiting(rows[from].job)) return undefined;
  if (to < 0 || to > rows.length || to === from || to === from + 1) return undefined;
  const target = rows[to]?.job;
  if (!target) return null;
  return isWaiting(target) ? target.id : undefined;
}

/** Bir yukarı ya da aşağı. */
export const moveTarget = (rows: readonly JobRow[], id: string, by: -1 | 1) =>
  dropTarget(rows, id, rows.findIndex(({ job }) => job.id === id) + (by < 0 ? -1 : 2));

// -------------------------------------------------------------------- form

export const defaultNote = (noCommit: boolean) =>
  [t("jobs.note"), noCommit && t("jobs.noteCommit")].filter(Boolean).join(" ");

type Defaults = Pick<Behavior, "jobLimitMin" | "jobNoCommit">;

export function blankTask({ jobLimitMin, jobNoCommit }: Defaults): JobTask {
  return {
    title: "",
    text: "",
    cwd: "",
    groupId: null,
    place: "new",
    sessionId: null,
    permission: "default",
    model: null,
    limitMin: jobLimitMin,
    note: defaultNote(jobNoCommit),
    withPrevious: true,
    askFirst: false,
  };
}

export const PERMISSION_LABEL: Record<JobPermission, MsgKey> = {
  default: "common.default",
  edits: "jobs.permissionEdits",
  ask: "jobs.permissionAsk",
  plan: "jobs.permissionPlan",
};

export const MODEL_NAMES: Record<JobModel, string> = {
  fable: "Fable",
  opus: "Opus",
  sonnet: "Sonnet",
  haiku: "Haiku",
};

const ITEM = /^(\s*)\d+[.)]\s+(.*\S)/;

/**
 * Yapıştırılan numaralı listenin maddeleri; ikiden azsa boş. Maddenin altındaki
 * satırlar onunla, listeden önceki metin her maddeyle birlikte gidiyor.
 */
export function splitItems(text: string): Pick<JobTask, "title" | "text">[] {
  const intro: string[] = [];
  const items: string[][] = [];
  let indent = 0;
  for (const line of text.split(/\r?\n/)) {
    const found = ITEM.exec(line);
    // Daha içeride başlayan numara o maddenin alt listesi.
    if (found && (items.length === 0 || found[1].length <= indent)) {
      if (items.length === 0) indent = found[1].length;
      items.push([found[2]]);
    } else {
      (items.at(-1) ?? intro).push(line);
    }
  }
  if (items.length < 2) return [];
  const head = intro.join("\n").trim();
  return items.map((lines) => ({
    title: lines[0],
    text: [head, lines.join("\n").trim()].filter(Boolean).join("\n\n"),
  }));
}

/** Seçeneklerin arasına, listede yoksa, şu anki değeri de koyar. */
export function withCurrent(options: readonly number[], current: number): number[] {
  if (options.includes(current)) return [...options];
  // 0 sınırsız: sonda kalıyor.
  const rank = (n: number) => n || Infinity;
  return [...options, current].sort((a, b) => rank(a) - rank(b));
}

export const LIMIT_OPTIONS = [30, 60, 120, 0] as const;

// ----------------------------------------------------------------- kurulum

export interface SetupStep {
  label: MsgKey;
  done: boolean;
  /** Sekmeye yazılacak komut; elle yapılan adımda yok. */
  command: string | null;
  /** Komut çalışınca kullanıcının bilmesi gereken. */
  hint?: MsgKey;
}

/** `cmd`: Windows'ta PowerShell olmayan her kabuk (cmd, Git Bash). */
export type SetupShell = "powershell" | "cmd" | "unix";

const INSTALL: Record<SetupShell, string> = {
  powershell: "irm https://claude.ai/install.ps1 | iex",
  cmd: 'powershell.exe -NoProfile -Command "irm https://claude.ai/install.ps1 | iex"',
  unix: "curl -fsSL https://claude.ai/install.sh | bash",
};

/** İş çalıştırmak için gerekenler, sırayla. */
export function setupSteps(setup: JobSetup, shell: SetupShell): SetupStep[] {
  const { installed, recent, login, disabled, trusted } = setup;
  return [
    installed && !recent
      ? { label: "jobs.stepUpdate", done: false, command: "claude update" }
      : { label: "jobs.stepInstall", done: installed, command: INSTALL[shell] },
    { label: "jobs.stepLogin", done: login, command: "claude auth login" },
    ...(disabled ? [{ label: "jobs.stepEnable", done: false, command: null } as const] : []),
    { label: "jobs.stepTrust", done: trusted, command: "claude", hint: "jobs.stepTrustHint" },
  ];
}

const READY: JobSetup = {
  installed: true,
  recent: true,
  version: null,
  login: true,
  disabled: false,
  trusted: true,
};

const HOLES: Partial<Record<JobProblemCode, Partial<JobSetup>>> = {
  missing: { installed: false },
  old: { recent: false },
  login: { login: false },
  disabled: { disabled: true },
  trust: { trusted: false },
};

/** "Hazır değil" işin eksik kurulum adımı; başka bir sorunsa yok. */
export function missingStep(problem: JobProblem | null, shell: SetupShell): SetupStep | null {
  const hole = problem && HOLES[problem.code];
  if (!hole) return null;
  return setupSteps({ ...READY, ...hole }, shell).find((step) => !step.done) ?? null;
}

// -------------------------------------------------------------- bildirim

const NOTICE_TITLE: Record<JobNotice["kind"], MsgKey> = {
  question: "jobs.noticeQuestion",
  permission: "jobs.noticePermission",
  plan: "jobs.noticePlan",
  approval: "jobs.noticeApproval",
  stuck: "jobs.noticeStuck",
  allDone: "jobs.noticeAllDone",
  stopFailed: "jobs.noticeStopFailed",
};

/** Bildirimin başlığı ve satırları. */
export function noticeText(
  { kind, title, problem, text, groupId, projectPath }: JobNotice,
  groups: readonly Group[],
): { title: string; lines: string[] } {
  const group = groups.find(({ id }) => id === groupId);
  const project = group ? groupLabel(group) : baseName(projectPath);
  const why = text || (problem ? problemText(problem) : "");
  return {
    title: t(NOTICE_TITLE[kind], { title, project }),
    // Proje bitti haberinde proje başlıkta, iş satırda.
    lines: [why, kind === "allDone" ? title : project].filter(Boolean),
  };
}

import { create } from "zustand";

import { agentKey, resumeCommand } from "../lib/agents";
import { t, useT } from "../lib/i18n";
import { api, onJobsChanged } from "../lib/ipc";
import {
  blankTask,
  isFinished,
  isWaiting,
  needsUser,
  reopenedText,
  type JobFilter,
} from "../lib/jobs";
import type { AgentSession, JobsView, JobTask, JobView } from "../types";
import { launch, moveSession, tabOf } from "./useAgents";
import { sessions as terminals, useStore } from "./useStore";

/**
 * İşler sayfasının deposu. Sıra Rust'ta (`jobs.rs`); burada onun son görüntüsü,
 * sayfada neyin seçili olduğu ve yazılmakta olan iş duruyor.
 */

/** Sayfanın sağında duran. */
export type JobChoice =
  | { kind: "job"; id: string }
  /** Projenin bütün sonuçları. */
  | { kind: "project"; key: string }
  /** `key`: formun `forms`daki yeri. */
  | { kind: "form"; key: string };

const NEW = "new";
const again = (id: string) => `+${id}`;

/** Formun düzenlediği iş; yeni ya da yeniden eklenen işte yok. */
export const editedJob = (key: string) => (key === NEW || key.startsWith("+") ? null : key);

interface JobsState {
  /** İlk okumaya kadar null. */
  view: JobsView | null;
  chosen: JobChoice | null;
  /** Form açılmadan önceki: vazgeçince oraya dönülüyor. */
  back: JobChoice | null;
  filter: JobFilter | null;
  /** Eski biten işleri açılmış projeler. */
  unfolded: string[];
  /**
   * Yazılmakta olanlar; başka işe bakınca da sayfadan çıkınca da duruyorlar.
   * Yeni işinki `NEW`, düzenlenen işinki kimliğiyle, yeniden eklenenin `again`.
   */
  forms: Record<string, JobTask>;
  /** Gönderilmemiş yanıtlar, işin kimliğiyle: başka işe bakıp dönünce duruyor. */
  answers: Record<string, string>;
}

export const useJobs = create<JobsState>(() => ({
  view: null,
  chosen: null,
  back: null,
  filter: null,
  unfolded: [],
  forms: {},
  answers: {},
}));

export const chooseJob = (id: string) => useJobs.setState({ chosen: { kind: "job", id } });

/** Sayfayı verilen işle açar: bildirime tıklanınca. */
export function showJob(id: string) {
  chooseJob(id);
  useStore.getState().setUi({ page: "jobs" });
}

/** Sayfa kapalı: sonraki açılış bitmiş bir işle değil, bekleyenle başlasın. */
export function leaveJobs() {
  const { chosen, view } = useJobs.getState();
  if (!chosen || chosen.kind === "form") return;
  const job = chosen.kind === "job" && view?.jobs.find(({ id }) => id === chosen.id);
  if (!job || isFinished(job)) useJobs.setState({ chosen: null });
}

/** Raydaki sayı ve düğmenin adı. */
export function useJobsWaiting(): { waiting: number; label: string } {
  const t = useT();
  const waiting = useJobs((s) => s.view?.jobs.filter(needsUser).length ?? 0);
  return { waiting, label: waiting > 0 ? t("jobs.titleWaiting", { n: waiting }) : t("jobs.title") };
}

// ----------------------------------------------------------------- istekler

function apply(view: JobsView) {
  const old = useJobs.getState().view;
  // Olay ile isteğin cevabı ayrı yollardan geliyor; geç kalan eskisi atılıyor.
  // Fark büyükse bilgisayarın saati geri alınmış.
  if (old && view.at < old.at && old.at - view.at < 10_000) return;
  useJobs.setState({ view });
  forgetAnswers(view);
  if (useStore.getState().ui.page !== "jobs") leaveJobs();
  for (const { id, sessionId } of view.jobs) {
    const before = old?.jobs.find((job) => job.id === id)?.sessionId;
    // İşin sekmesinde `/clear`: aynı iş yeni bir session'da sürüyor.
    if (before && sessionId && before !== sessionId) moveSession(before, sessionId);
  }
}

/** Soru başka yerde yanıtlandı: yazılan, işin sonraki sorusunda belirmesin. */
function forgetAnswers({ jobs }: JobsView) {
  const asking = new Set(
    jobs.filter(({ state }) => ["question", "starting", "unknown"].includes(state)).map(({ id }) => id),
  );
  const all = Object.entries(useJobs.getState().answers);
  const left = all.filter(([id]) => asking.has(id));
  if (left.length < all.length) useJobs.setState({ answers: Object.fromEntries(left) });
}

/** İsteği iletir ve yeni görüntüyü döner; olmazsa söyler. */
export async function send(request: () => Promise<JobsView>): Promise<JobsView | null> {
  try {
    const view = await request();
    apply(view);
    return view;
  } catch (err) {
    useStore.getState().toast(t("jobs.requestFailed", { reason: String(err) }), "err");
    return null;
  }
}

export const refreshJobs = () => api.jobsState().then(apply).catch(() => {});

/** İşleri ekler ve formu kapatıp ilkini seçer. */
export async function addJobs(tasks: JobTask[]) {
  const key = openKey();
  const known = new Set(useJobs.getState().view?.jobs.map(({ id }) => id));
  const view = await send(() => api.jobsAdd(tasks));
  if (!view) return;
  const added = view.jobs.find(({ id }) => !known.has(id));
  closeForm(key, added ? { kind: "job", id: added.id } : null);
}

/** Düzenlenen işi kaydeder. Bu arada başlayan iş değişmiyor. */
export async function saveJob(id: string, task: JobTask) {
  const view = await send(() => api.jobEdit(id, task));
  if (!view) return;
  const job = view.jobs.find((one) => one.id === id);
  const saved = job && isWaiting(job) && !job.busy;
  if (!saved) {
    // Yazılan kaybolmasın: yeni bir iş olarak formda kalıyor.
    openForm(again(id), task);
    useStore.getState().toast(t("jobs.editLate", { title: job?.title ?? task.title }), "err");
  }
  closeForm(id, { kind: "job", id });
}

/** Yanıtı işe iletir; gidince yazılan siliniyor. */
export async function answerJob(id: string, text: string) {
  if (!(await send(() => api.jobAct(id, "answer", text)))) return;
  const { [id]: _, ...answers } = useJobs.getState().answers;
  useJobs.setState({ answers });
}

/** Sıradan çıkarır; geri alınabiliyor. Seçim projedeki komşusuna geçiyor. */
export async function removeJob(job: JobView) {
  const { view, chosen } = useJobs.getState();
  const left = await send(() => api.jobAct(job.id, "remove"));
  // Tam o sırada başlamışsa çıkmıyor.
  if (!left || left.jobs.some(({ id }) => id === job.id)) return;
  if (chosen?.kind === "job" && chosen.id === job.id) {
    const mates = view?.jobs.filter(({ project }) => project === job.project) ?? [];
    const at = mates.findIndex(({ id }) => id === job.id);
    const next = mates[at + 1] ?? mates[at - 1];
    useJobs.setState({ chosen: next ? { kind: "job", id: next.id } : null });
  }
  useStore.getState().toast(t("jobs.removed", { title: job.title }), "info", {
    label: t("edit.undo"),
    run: () =>
      void send(() => api.jobAct(job.id, "restore")).then((view) => view && chooseJob(job.id)),
  });
}

// -------------------------------------------------------------------- form

/** Etkin sekmenin klasörü ve grubu: yeni işin projesi oradan geliyor. */
export function activePlace(): Pick<JobTask, "cwd" | "groupId"> {
  const { groups, activeGroupId } = useStore.getState();
  const group = groups.find(({ id }) => id === activeGroupId) ?? groups[0];
  const tab = group?.tabs.find(({ id }) => id === group.activeTabId);
  const cwd = tab && (terminals.get(tab.id)?.cwd ?? tab.cwd);
  return { cwd: cwd ?? group?.defaultCwd ?? "", groupId: group?.id ?? null };
}

/** Kullanıcının dokunmadığı yeni işler: sonraki "Yeni iş" baştan başlıyor. */
const untouched = new WeakSet<JobTask>();

/** Yeni iş formunu açar. Yazılmış olan duruyor, verilen alanlar değişiyor. */
export function newJob(fields: Partial<JobTask> = {}) {
  const old = useJobs.getState().forms[NEW];
  const kept = old && !untouched.has(old) ? old : null;
  const base = kept ?? {
    ...blankTask(useStore.getState().settings.behavior),
    ...activePlace(),
  };
  const task = { ...base, ...fields };
  // Formda seçili kalmış session öteki projenin.
  if (fields.cwd !== undefined && !fields.place && base.place === "session") {
    task.place = "new";
    task.sessionId = null;
  }
  if (!kept) untouched.add(task);
  openForm(NEW, task);
}

/** Açık formun `forms`daki yeri. */
function openKey(): string | null {
  const { chosen } = useJobs.getState();
  return chosen?.kind === "form" ? chosen.key : null;
}

function openForm(key: string, task: JobTask) {
  useJobs.setState(({ chosen, back, forms }) => ({
    forms: { ...forms, [key]: task },
    chosen: { kind: "form", key },
    back: chosen?.kind === "form" ? back : chosen,
  }));
}

/** Formdaki alanları değiştirir. `byUser` değilse form dokunulmamış sayılıyor. */
export function patchForm(fields: Partial<JobTask>, byUser = true) {
  const key = openKey();
  const old = key !== null && useJobs.getState().forms[key];
  if (!old) return;
  const task = { ...old, ...fields };
  if (!byUser && untouched.has(old)) untouched.add(task);
  useJobs.setState(({ forms }) => ({ forms: { ...forms, [key]: task } }));
}

/** Formu siler. Ekrandaysa yerine `next`; `null`: sayfa kendisi seçiyor. */
function closeForm(key: string | null, next: JobChoice | null) {
  const open = openKey() === key;
  useJobs.setState(({ forms: { [key ?? ""]: _, ...forms } }) => ({
    forms,
    ...(open && { chosen: next, back: null }),
  }));
}

export const cancelForm = () => closeForm(openKey(), useJobs.getState().back);

/** Var olan işi formda açar: düzenlemek ya da yeniden eklemek için. */
export async function reuseJob(job: JobView, edit: boolean) {
  const key = edit ? job.id : again(job.id);
  const task = useJobs.getState().forms[key] ?? (await api.jobDetail(job.id).catch(() => null))?.task;
  if (task) openForm(key, task);
}

/** Session'ın çalıştığı klasör; silinmişse projesininki. */
export const sessionFolder = ({ missing, root, cwd }: AgentSession) => (missing && root) || cwd;

/** Sessions menüsündeki "İş ver…": iş o session'ın sohbetinde sürüyor. */
export function giveJob(session: AgentSession, groupId: string | null) {
  newJob({ place: "session", sessionId: session.id, cwd: sessionFolder(session), groupId });
  useStore.getState().setUi({ page: "jobs" });
}

// ------------------------------------------------------------------- sekme

const keyOf = (id: string) => agentKey({ tool: "claude", id });

/** İşin session'ının açık olduğu sekme. */
export const jobTab = ({ sessionId }: Pick<JobView, "sessionId">): string | null =>
  sessionId ? tabOf(keyOf(sessionId)) : null;

/**
 * İşin session'ını sekmede açar; açıksa o sekmeye gider. Çalışan işe bağlanıyor,
 * ikinci bir kopya açılmıyor.
 */
export function openJobTab(job: JobView) {
  const { setActiveTab, groups, activeGroupId } = useStore.getState();
  const open = jobTab(job);
  if (open) return setActiveTab(open);
  const command = job.sessionId && resumeCommand({ tool: "claude", id: job.sessionId });
  if (!command) return;
  const group = groups.find(({ id }) => id === job.groupId)?.id ?? activeGroupId;
  if (group) launch(command, group, job.cwd, keyOf(job.sessionId!));
}

// --------------------------------------------------------------- başlangıç

/** Uygulama boyunca dinliyor: raydaki sayı sayfa kapalıyken de güncel. */
export function startJobs(): () => void {
  let disposed = false;
  let stop = () => {};
  void onJobsChanged(apply)
    .then((unlisten) => (disposed ? unlisten() : void (stop = unlisten)))
    .catch(() => {});
  void refreshJobs().then(() => {
    const { view } = useJobs.getState();
    if (disposed || !view?.reopened) return;
    // Sayfa kapalı: sıranın neden durduğu yoksa hiç görünmezdi.
    useStore.getState().toast(reopenedText(view.reopened), "info", {
      label: t("jobs.show"),
      run: () => useStore.getState().setUi({ page: "jobs" }),
    });
  });
  return () => {
    disposed = true;
    stop();
  };
}

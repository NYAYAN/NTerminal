import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import { shortenPath } from "../lib/format";
import { useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import type { MsgKey } from "../lib/messages";
import {
  dropTarget,
  firstJob,
  foldedCount,
  isFinished,
  isWaiting,
  JOB_FILTERS,
  jobLook,
  jobProjects,
  reopenedText,
  waitReason,
  type JobProject,
  type JobRow,
} from "../lib/jobs";
import { dropIndex } from "../lib/tabs";
import {
  chooseJob,
  leaveJobs,
  newJob,
  refreshJobs,
  send,
  useJobs,
  type JobChoice,
} from "../store/useJobs";
import { useStore } from "../store/useStore";
import type { JobsTrouble, JobsView } from "../types";
import { PageBar, usePageFocus, useWidth } from "./FullPage";
import {
  ArrowIcon,
  CheckIcon,
  ChevronIcon,
  ClockIcon,
  CloseIcon,
  HandIcon,
  InfoIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SkipIcon,
} from "./Icons";
import { JobDetail, JobTime, ProjectResults } from "./JobDetail";
import { JobForm } from "./JobForm";
import { JobSetup } from "./JobSetup";
import { Button, Tool } from "./PortParts";
import { useCompact } from "./useCompact";

/** Genişlik eşikleri (rem), Portlar sayfasındaki gibi. */
const BESIDE = 60;
/** Sıkı'da sayfa kenar çubuğunu da örtüyor: aynı pencerede daha geniş. */
const COMPACT_BESIDE = 72;
const FILTER = 42;
/** Yalnızca gösterirken arka uçtan olay gelmiyor. */
const READ_ONLY_MS = 5000;

/**
 * İşler: sırayla kendi başına çalışan Claude session'ları (İSTEK: "sessionları
 * yönetecek bir orkestrasyon yapısı"). Proje proje liste, sağında seçilen iş,
 * projenin sonuçları ya da form.
 */
export function JobsPage() {
  const t = useT();
  const groups = useStore((s) => s.groups);
  const rem = useStore((s) => s.settings.appearance.uiFontSize);
  const { view, chosen, filter } = useJobs();
  const page = useRef<HTMLElement>(null);
  const measured = useWidth(page);
  const width = (measured ?? Infinity) / rem;
  const readOnly = view?.readOnly ?? true;
  useRefresh(view?.readOnly ?? false);

  const compact = useCompact();
  const beside = width >= (compact ? COMPACT_BESIDE : BESIDE);
  const filtered = width >= FILTER;
  const rule = filter && filtered ? JOB_FILTERS[filter] : null;
  const projects = useMemo(() => jobProjects(view?.jobs ?? [], groups), [view, groups]);
  const shown = projects
    .map((project) => ({
      project,
      rows: rule ? project.rows.filter(({ job }) => rule.has(job)) : project.rows,
    }))
    .filter(({ rows }) => rows.length > 0);
  const empty = view !== null && view.jobs.length === 0;
  /** Dosyası okunmayan sırada iş olup olmadığı bilinmiyor. */
  const unread = view?.trouble === "unreadable" || view?.trouble === "newer";

  const found = findChosen(projects, chosen);
  const form = chosen?.kind === "form" && !readOnly;
  let panel = null;
  if (view && form) panel = <JobForm empty={empty} />;
  else if (view && empty) panel = !readOnly && <JobSetup />;
  else if (view && found?.row) {
    panel = <JobDetail key={found.row.job.id} view={view} project={found.project} row={found.row} />;
  } else if (found) {
    panel = <ProjectResults key={found.project.key} project={found.project} readOnly={readOnly} />;
  }
  /** Dar sayfada sağ taraf listenin üstünde açılıyor; liste boşsa onun yerinde. */
  const over = !beside && !empty;
  const alone = !beside && empty && !!panel;

  const close = () => {
    const line = page.current?.querySelector<HTMLElement>('.jobs-line[aria-pressed="true"]');
    useJobs.setState({ chosen: null });
    line?.focus();
  };

  useEffect(() => {
    // Yan yanayken sağ taraf boş durmuyor. Ölçülmeden değil: dar sayfada
    // ayrıntı listenin üstünü örterek açılırdı.
    const first = measured !== null && beside && !panel ? firstJob(projects) : null;
    if (first) chooseJob(first.id);
  });
  const opened = over && !!panel && !form;
  useEffect(() => {
    if (opened) page.current?.querySelector<HTMLElement>(".ports-back")?.focus();
  }, [opened]);
  usePageFocus(page);
  useEffect(() => leaveJobs, []);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const { key, ctrlKey, metaKey, altKey } = event;
    if (ctrlKey || metaKey || altKey) return;
    if (key === "Escape" && over && panel) {
      event.stopPropagation();
      close();
      return;
    }
    // Formda ve yanıt kutusunda oklar yazıya ait.
    if ((event.target as HTMLElement).closest(".jobs-detail")) return;
    const lines = [...(page.current?.querySelectorAll<HTMLElement>(".jobs-line") ?? [])];
    const focused = lines.indexOf(event.target as HTMLElement);
    const pressed = (line: HTMLElement) => line.getAttribute("aria-pressed") === "true";
    const from = focused >= 0 ? focused : lines.findIndex(pressed);
    const last = lines.length - 1;
    const steps: Record<string, number> = {
      ArrowDown: Math.min(last, from + 1),
      ArrowUp: Math.max(0, from - 1),
      Home: 0,
      End: last,
    };
    const line = lines[steps[key]];
    if (!line) return;
    event.preventDefault();
    line.focus();
    // Katlı işleri açan satır yalnızca odaklanıyor.
    if (beside && !line.hasAttribute("aria-expanded")) line.click();
  };

  return (
    <section
      ref={page}
      className="page"
      aria-label={t("jobs.title")}
      tabIndex={-1}
      data-owns-escape={over && panel ? "" : undefined}
      onKeyDown={onKeyDown}
    >
      <PageBar title={t("jobs.title")}>
        {view && !empty && filtered && (
          <div className="seg" role="group" aria-label={t("jobs.filterLabel")}>
            {([null, "user", "working"] as const).map((id) => (
              <button
                key={id ?? "all"}
                type="button"
                className={filter === id ? "on" : undefined}
                aria-pressed={filter === id}
                onClick={() => useJobs.setState({ filter: id })}
              >
                {t(id ? JOB_FILTERS[id].label : "ports.all")}
                <span className="ports-count">
                  {(id ? view.jobs.filter(JOB_FILTERS[id].has) : view.jobs).length}
                </span>
              </button>
            ))}
          </div>
        )}
        <span className="spacer" />
        {view && !empty && (
          <Tool
            label={t(view.paused ? "jobs.unpause" : "jobs.pause")}
            icon={view.paused ? <PlayIcon size={15} /> : <PauseIcon size={15} />}
            disabled={readOnly}
            onClick={() => void send(() => api.jobsPause(!view.paused))}
          />
        )}
        <Button
          primary
          icon={<PlusIcon size={13} />}
          label={t("jobs.new")}
          disabled={readOnly}
          onClick={() => newJob()}
        />
      </PageBar>
      {view && <Strip view={view} />}
      <div className="ports-body">
        {view && !alone && (
          <div className="jobs-list">
            {shown.map(({ project, rows }) => (
              <ProjectJobs
                key={project.key}
                project={project}
                rows={rows}
                filtered={!!rule}
                view={view}
                chosen={chosen}
              />
            ))}
            {empty && !unread && <p className="ports-empty">{t("jobs.empty")}</p>}
            {rule && !empty && shown.length === 0 && (
              <p className="ports-empty">{t(rule.none)}</p>
            )}
          </div>
        )}
        {view && (panel || beside) && (
          <aside
            // Yeni seçilen, öncekinin kaydırıldığı yerden açılmasın.
            key={found?.row?.job.id ?? found?.project.key ?? chosen?.kind}
            className={`ports-detail jobs-detail${over ? " over" : alone ? " alone" : ""}`}
            aria-label={t("ports.detail")}
            // Metne tıklayınca oklar burayı kaydırsın, iş değiştirmesin.
            tabIndex={-1}
          >
            {over && (
              <button type="button" className="ports-back" onClick={close}>
                <ArrowIcon dir="left" size={14} />
                {t("ports.backToList")}
              </button>
            )}
            {panel}
          </aside>
        )}
      </div>
    </section>
  );
}

/** Seçilenin listedeki karşılığı; silinmişse yok. */
function findChosen(
  projects: readonly JobProject[],
  chosen: JobChoice | null,
): { project: JobProject; row: JobRow | null } | null {
  if (chosen?.kind === "project") {
    const project = projects.find(({ key }) => key === chosen.key);
    return project ? { project, row: null } : null;
  }
  if (chosen?.kind !== "job") return null;
  for (const project of projects) {
    const row = project.rows.find(({ job }) => job.id === chosen.id);
    if (row) return { project, row };
  }
  return null;
}

function useRefresh(readOnly: boolean) {
  useEffect(() => void refreshJobs(), []);
  useEffect(() => {
    if (!readOnly) return;
    const timer = window.setInterval(() => void refreshJobs(), READ_ONLY_MS);
    return () => window.clearInterval(timer);
  }, [readOnly]);
}

const TROUBLE: Record<JobsTrouble, MsgKey> = {
  elsewhere: "jobs.readOnly",
  unreadable: "jobs.unreadable",
  newer: "jobs.newer",
  unsaved: "jobs.unsaved",
};

/** Sıranın neden durduğu ya da değiştirilemediği. */
function Strip({ view: { trouble, paused, reopened } }: { view: JobsView }) {
  const t = useT();
  if (!trouble && !(paused && reopened)) return null;
  return (
    <div className="jobs-strip">
      <InfoIcon size={14} />
      <span>{trouble ? t(TROUBLE[trouble]) : reopenedText(reopened ?? [])}</span>
      {!trouble && (
        <Button
          icon={<PlayIcon size={12} />}
          label={t("jobs.unpause")}
          onClick={() => void send(() => api.jobsPause(false))}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------- liste

function ProjectJobs({
  project,
  rows,
  filtered,
  view,
  chosen,
}: {
  project: JobProject;
  /** Süzülmüş satırlar. */
  rows: JobRow[];
  filtered: boolean;
  view: JobsView | null;
  chosen: JobChoice | null;
}) {
  const t = useT();
  const compact = useCompact();
  const { key, name, path, group, done } = project;
  const unfolded = useJobs((s) => s.unfolded.includes(key));
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const folded = filtered ? 0 : foldedCount(rows);
  const skipped = rows.slice(0, folded).filter(({ job }) => job.state === "skipped").length;
  const foldLabel = [
    folded > skipped && t("jobs.fold", { n: folded - skipped }),
    skipped > 0 && t("jobs.foldSkipped", { n: skipped }),
  ];
  const last = project.rows.length - 1;

  const endDrag = () => {
    setDrag(null);
    setDrop(null);
  };
  const dragOver = (event: DragEvent<HTMLElement>, at: number) => {
    if (!drag) return;
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const to = dropIndex(at, event.clientY > top + height / 2);
    // Başlamış işin önüne bırakılamıyor.
    const ok = dropTarget(project.rows, drag, to) !== undefined;
    setDrop(ok ? to : null);
    if (!ok) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };
  const dropHere = () => {
    const before = drag !== null && drop !== null ? dropTarget(project.rows, drag, drop) : undefined;
    if (drag && before !== undefined) void send(() => api.jobMove(drag, before));
    endDrag();
  };

  return (
    <section aria-label={name}>
      <button
        type="button"
        className="jobs-line jobs-head"
        aria-pressed={chosen?.kind === "project" && chosen.key === key}
        title={`${t("jobs.projectHint")}\n${path}`}
        onClick={() => useJobs.setState({ chosen: { kind: "project", key } })}
      >
        <span className="ports-dot" style={{ background: group?.color ?? "var(--text-dim)" }} />
        <strong>{name}</strong>
        <span className="ports-dim">{shortenPath(path, 2)}</span>
        <span className="ports-count">{t("jobs.doneCount", { done, n: project.rows.length })}</span>
        {compact && (
          <>
            <span className="jobs-col" aria-hidden="true">
              {t("board.colState")}
            </span>
            <span className="jobs-col" aria-hidden="true">
              {t("jobs.duration")}
            </span>
          </>
        )}
      </button>
      {folded > 0 && (
        <button
          type="button"
          className="jobs-line jobs-row over"
          aria-expanded={unfolded}
          onClick={() =>
            useJobs.setState(({ unfolded: open }) => ({
              unfolded: unfolded ? open.filter((one) => one !== key) : [...open, key],
            }))
          }
        >
          <ChevronIcon open={unfolded} size={12} />
          <span className="jobs-name">{foldLabel.filter(Boolean).join(", ")}</span>
        </button>
      )}
      {rows.slice(unfolded ? 0 : folded).map(({ job, n, after }) => {
        const at = n - 1;
        const { label, tone, mark } = jobLook(job, view?.paused ?? false);
        const before = after ? project.rows[after - 1]?.job.title : undefined;
        const why = waitReason(job, view?.paused ?? false, before);
        const failed = compact && job.state === "failed";
        return (
          <button
            key={job.id}
            type="button"
            className={`jobs-line jobs-row${isFinished(job) ? " over" : ""}${
              drag === job.id ? " dragging" : ""
            }`}
            aria-pressed={chosen?.kind === "job" && chosen.id === job.id}
            title={why ? `${job.title}\n${why}` : job.title}
            data-drop={drop === at ? "before" : drop === n && at === last ? "after" : undefined}
            draggable={!filtered && !view?.readOnly && !job.busy && isWaiting(job)}
            onClick={() => chooseJob(job.id)}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", job.title);
              setDrag(job.id);
            }}
            onDragOver={(e) => dragOver(e, at)}
            onDrop={(e) => {
              e.preventDefault();
              dropHere();
            }}
            onDragEnd={endDrag}
          >
            <span className="jobs-n">{n}</span>
            <span className="jobs-name">{job.title}</span>
            <span className={`jobs-state ${failed ? "err" : tone}`}>
              {failed ? <CloseIcon size={12} /> : MARKS[mark]}
              {t(label, { n: after ?? 0 })}
            </span>
            <span className="jobs-time">
              <JobTime job={job} at={view?.at ?? 0} />
            </span>
          </button>
        );
      })}
    </section>
  );
}

const MARKS: Record<JobLookMark, React.ReactNode> = {
  dot: <span className="ports-dot" />,
  check: <CheckIcon size={13} />,
  clock: <ClockIcon size={13} />,
  hand: <HandIcon size={13} />,
  skip: <SkipIcon size={11} />,
};

type JobLookMark = ReturnType<typeof jobLook>["mark"];

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { agentKey } from "../lib/agents";
import { sameDir } from "../lib/dirs";
import { baseName, formatAgo } from "../lib/format";
import { useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import {
  blankTask,
  LIMIT_OPTIONS,
  limitText,
  MODEL_NAMES,
  PERMISSION_LABEL,
  splitItems,
  withCurrent,
} from "../lib/jobs";
import { groupLabel } from "../lib/labels";
import type { MsgKey } from "../lib/messages";
import { tabOf, useAgents } from "../store/useAgents";
import {
  addJobs,
  cancelForm,
  editedJob,
  patchForm,
  saveJob,
  sessionFolder,
  useJobs,
} from "../store/useJobs";
import { sessions as terminals, useStore } from "../store/useStore";
import type { AgentSession, JobModel, JobPermission, JobSpot, JobTask } from "../types";

/** Listede gösterilen session sayısı; eskisi "Tüm sessionlar"dan veriliyor. */
const SESSION_LIMIT = 40;
const LABEL_CHARS = 60;

/** Yeni iş ya da var olanı düzenlemek. `empty`: sırada hiç iş yok, dönülecek yer de. */
export function JobForm({ empty }: { empty: boolean }) {
  const key = useJobs(({ chosen }) => (chosen?.kind === "form" ? chosen.key : ""));
  const task = useJobs((s) => s.forms[key]);
  if (!task) return null;
  return <Form key={key} task={task} id={editedJob(key)} empty={empty} />;
}

function Form({ task, id, empty }: { task: JobTask; id: string | null; empty: boolean }) {
  const t = useT();
  const spot = useSpot(task);
  const targetOpen = useTargetOpen(task);
  const { text, cwd, place, permission, model, limitMin, note } = task;
  const [split, setSplit] = useState(false);
  const [error, setError] = useState<MsgKey | null>(null);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  // `autoFocus` erken: "İş ver…"i açan menü kapanırken odağı kendi satırına alıyor.
  useEffect(() => input.current?.focus(), []);
  // Varsayılandan ayrılan seçenek katlı kalmasın.
  const [opened] = useState(() => {
    const usual = blankTask(useStore.getState().settings.behavior);
    return {
      more: permission !== "default" || model !== null || limitMin !== usual.limitMin,
      note: note !== usual.note,
    };
  });

  const items = id ? [] : splitItems(text);
  const many = split && items.length > 1 ? items : null;
  const starts = !many && !task.askFirst && !!spot?.free && !targetOpen;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (sending) return;
    if (!text.trim() || !cwd) {
      setError(cwd ? "jobs.textEmpty" : "jobs.projectMissing");
      input.current?.focus();
      return;
    }
    setSending(true);
    if (id) await saveJob(id, task);
    else await addJobs(many ? many.map((item) => ({ ...task, ...item })) : [task]);
    setSending(false);
  };

  return (
    <form
      className="jobs-form"
      onSubmit={(e) => void submit(e)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        void submit();
      }}
    >
      <h2>{t(id ? "jobs.editTitle" : "jobs.new")}</h2>
      <div className="jobs-two">
        <Field label={t("jobs.project")}>
          {(name) => <ProjectSelect id={name} task={task} onPick={() => setError(null)} />}
        </Field>
        <Field label={t("jobs.place")}>
          {(name) => <PlaceSelect id={name} task={task} spot={spot} />}
        </Field>
      </div>
      <Field label={t("jobs.task")}>
        {(name) => (
          <>
            <textarea
              ref={input}
              id={name}
              rows={5}
              value={text}
              placeholder={t("jobs.textPlaceholder")}
              aria-invalid={error !== null}
              spellCheck={false}
              onChange={(e) => {
                setError(null);
                patchForm({ text: e.target.value });
              }}
            />
            {error && (
              <p className="jobs-error" role="alert">
                {t(error)}
              </p>
            )}
          </>
        )}
      </Field>
      {items.length > 1 && (
        <Check
          label={t("jobs.split", { n: items.length })}
          checked={split}
          onChange={setSplit}
        />
      )}
      {!many && (
        <Field label={t("common.name")}>
          {(name) => (
            <input
              id={name}
              type="text"
              value={task.title}
              placeholder={t("jobs.namePlaceholder")}
              spellCheck={false}
              onChange={(e) => patchForm({ title: e.target.value })}
            />
          )}
        </Field>
      )}
      {place !== "previous" && (
        <Check
          label={t("jobs.withPrevious")}
          checked={task.withPrevious}
          onChange={(withPrevious) => patchForm({ withPrevious })}
        />
      )}
      <Check
        label={t("jobs.askMe")}
        checked={task.askFirst}
        onChange={(askFirst) => patchForm({ askFirst })}
      />
      <details open={opened.more}>
        <summary>{t("jobs.moreOptions")}</summary>
        <div className="jobs-two">
          <Field label={t("jobs.permissionMode")}>
            {(name) => (
              <select
                id={name}
                value={permission}
                onChange={(e) => patchForm({ permission: e.target.value as JobPermission })}
              >
                {Object.entries(PERMISSION_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t("jobs.model")}>
            {(name) => (
              <select
                id={name}
                value={model ?? ""}
                onChange={(e) => patchForm({ model: (e.target.value || null) as JobModel | null })}
              >
                <option value="">{t("common.default")}</option>
                {Object.entries(MODEL_NAMES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t("jobs.timeLimit")}>
            {(name) => (
              <select
                id={name}
                value={limitMin}
                onChange={(e) => patchForm({ limitMin: Number(e.target.value) })}
              >
                {withCurrent(LIMIT_OPTIONS, limitMin).map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {limitText(minutes)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </details>
      <details open={opened.note}>
        <summary>{t("jobs.noteLabel")}</summary>
        <textarea
          rows={5}
          value={note}
          aria-label={t("jobs.noteLabel")}
          spellCheck={false}
          onChange={(e) => patchForm({ note: e.target.value })}
        />
      </details>
      <div className="ports-buttons">
        <button type="submit" className="primary" disabled={sending}>
          {many
            ? t("jobs.enqueueMany", { n: many.length })
            : t(id ? "edit.save" : starts ? "jobs.start" : "jobs.enqueue")}
        </button>
        {!empty && (
          <button type="button" className="outline" onClick={cancelForm}>
            {t("common.cancel")}
          </button>
        )}
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="jobs-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="jobs-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

// ------------------------------------------------------------------- proje

interface Place {
  groupId: string | null;
  folder: string;
}

const placeKey = ({ groupId, folder }: Place) => `${groupId ?? ""}|${folder}`;

function ProjectSelect({ id, task, onPick }: { id: string; task: JobTask; onPick: () => void }) {
  const t = useT();
  const groups = useStore((s) => s.groups);
  const found = usePlaces();
  const { cwd, groupId } = task;
  const same = (place: Place) => place.groupId === groupId && sameDir(place.folder, cwd);
  const here = found.find(same) ?? (cwd ? { groupId, folder: cwd } : null);
  const places = here && !found.includes(here) ? [here, ...found] : found;
  const nameOf = ({ groupId, folder }: Place) => {
    const group = groups.find((one) => one.id === groupId);
    if (!group) return baseName(folder);
    const several = places.filter((place) => place.groupId === groupId).length > 1;
    return several ? `${groupLabel(group)} · ${baseName(folder)}` : groupLabel(group);
  };
  return (
    <select
      id={id}
      value={here ? placeKey(here) : ""}
      title={cwd || undefined}
      onChange={(e) => {
        const next = places.find((place) => placeKey(place) === e.target.value);
        if (!next) return;
        onPick();
        // Seçili session öteki projede kaldı.
        const place = task.place === "session" ? "new" : task.place;
        patchForm({ groupId: next.groupId, cwd: next.folder, place, sessionId: null });
      }}
    >
      {!here && (
        <option value="" disabled>
          {t("jobs.projectMissing")}
        </option>
      )}
      {places.map((place) => (
        <option key={placeKey(place)} value={placeKey(place)}>
          {nameOf(place)}
        </option>
      ))}
    </select>
  );
}

/** Seçilebilecek projeler: grupların ve sekmelerin klasörleri, bir de işi olanlar. */
function usePlaces(): Place[] {
  const [places, setPlaces] = useState<Place[]>([]);
  useEffect(() => {
    let stale = false;
    const folders = useStore.getState().groups.flatMap(({ id, defaultCwd, tabs }) => {
      const open = tabs.map((tab) => terminals.get(tab.id)?.cwd ?? tab.cwd);
      return [...new Set([defaultCwd, ...open])].flatMap((cwd) => (cwd ? { id, cwd } : []));
    });
    const rootOf = async ({ id, cwd }: { id: string; cwd: string }): Promise<Place> => {
      const spot = await api.jobsSpot(cwd, id).catch(() => null);
      return { groupId: id, folder: spot?.folder ?? cwd };
    };
    void Promise.all(folders.map(rootOf)).then((found) => {
      if (stale) return;
      const jobs = useJobs.getState().view?.jobs ?? [];
      const worked = jobs
        .filter(({ projectPath }) => !found.some(({ folder }) => sameDir(folder, projectPath)))
        .map(({ groupId, projectPath }): Place => ({ groupId, folder: projectPath }));
      const unique = new Map([...found, ...worked].map((place) => [placeKey(place), place]));
      setPlaces([...unique.values()]);
    });
    return () => {
      stale = true;
    };
  }, []);
  return places;
}

/** Klasörün projesi ve oraya verilecek işin hemen başlayıp başlamayacağı. */
function useSpot({ cwd, groupId, place }: JobTask): JobSpot | null {
  // Sıra değiştikçe yeniden: boş yer dolmuş ya da açılmış olabilir.
  const view = useJobs((s) => s.view);
  const [spot, setSpot] = useState<JobSpot | null>(null);
  useEffect(() => {
    if (!cwd) return;
    let stale = false;
    api.jobsSpot(cwd, groupId).then(
      (next) => {
        if (stale) return;
        setSpot(next);
        // Yeni iş projenin kökünde çalışıyor; session kendi klasöründe sürüyor.
        if (place !== "session" && next.folder !== cwd) patchForm({ cwd: next.folder }, false);
      },
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [cwd, groupId, place, view]);
  return spot;
}

// ------------------------------------------------------------------ nerede

function PlaceSelect({ id, task, spot }: { id: string; task: JobTask; spot: JobSpot | null }) {
  const t = useT();
  const { place, sessionId, cwd } = task;
  const scan = useAgents((s) => s.scan);
  const names = useAgents((s) => s.meta.names);
  // Yeni bitmiş bir sohbet de seçilebilsin.
  useEffect(() => void useAgents.getState().refresh(), []);

  const claude = (scan?.sessions ?? []).filter(({ tool }) => tool === "claude");
  const list = claude
    .filter((session) => spot && inProject(session, spot.project))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, SESSION_LIMIT);
  const chosen = claude.find((session) => session.id === sessionId);
  if (chosen && !list.includes(chosen)) list.unshift(chosen);
  const nameOf = (session: AgentSession) => {
    const name = names[agentKey(session)] ?? session.title ?? t("agents.untitled");
    const short = name.length > LABEL_CHARS ? `${name.slice(0, LABEL_CHARS)}…` : name;
    return `${short} · ${formatAgo(session.updatedAt)}`;
  };
  const lost = place === "session" && !chosen;
  return (
    <select
      id={id}
      value={place === "session" ? (sessionId ?? "") : place}
      onChange={(e) => {
        const { value } = e.target;
        const session = list.find((one) => one.id === value);
        if (session) {
          patchForm({ place: "session", sessionId: value, cwd: sessionFolder(session) });
        } else if (value === "new" || value === "previous") {
          patchForm({ place: value, sessionId: null, cwd: spot?.folder ?? cwd });
        }
      }}
    >
      <option value="new">{t("jobs.placeNew")}</option>
      <option value="previous">{t("jobs.placePrevious")}</option>
      {(list.length > 0 || lost) && (
        <optgroup label={t("jobs.placeSession")}>
          {lost && <option value={sessionId ?? ""}>{t("agents.untitled")}</option>}
          {list.map((session) => (
            <option key={session.id} value={session.id}>
              {nameOf(session)}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

const inProject = ({ rootKey, folderKey }: AgentSession, project: string) =>
  rootKey === project || folderKey === project || folderKey.startsWith(`${project}/`);

/** Seçilen session bir yerde açık: iş orası kapanana kadar bekleyecek. */
function useTargetOpen({ place, sessionId }: JobTask): boolean {
  return useAgents((s) => {
    if (place !== "session" || !sessionId) return false;
    const session = s.scan?.sessions.find(({ tool, id }) => tool === "claude" && id === sessionId);
    return !!session?.open || tabOf(agentKey({ tool: "claude", id: sessionId })) !== null;
  });
}

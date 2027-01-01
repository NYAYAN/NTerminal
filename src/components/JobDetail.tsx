import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import { agentKey } from "../lib/agents";
import { formatAgo, formatFullDate, formatUptime, formatWhen } from "../lib/format";
import { tp, useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import {
  answerText,
  durationText,
  isFinished,
  isWaiting,
  jobLook,
  missingStep,
  moveTarget,
  problemText,
  shortCount,
  waitReason,
  workedMs,
  type JobProject,
  type JobRow,
  type SetupStep,
} from "../lib/jobs";
import type { MsgKey } from "../lib/messages";
import { useAgents } from "../store/useAgents";
import { useStore } from "../store/useStore";
import {
  answerJob,
  jobTab,
  newJob,
  openJobTab,
  removeJob,
  reuseJob,
  send,
  useJobs,
} from "../store/useJobs";
import type { JobAct, JobDetail as Detail, JobsView, JobView } from "../types";
import {
  ArrowIcon,
  CheckIcon,
  CopyIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SessionsIcon,
  SkipIcon,
  StopIcon,
  TerminalIcon,
  TrashIcon,
} from "./Icons";
import { StepCommand, useSetupShell } from "./JobSetup";
import { Markdown } from "./Markdown";
import { copyText } from "./portActions";
import { Button } from "./PortParts";
import { Messages } from "./SessionDetail";
import { useMinuteTick } from "./sessionShared";
import { useCompact } from "./useCompact";

interface Shown {
  view: JobsView;
  project: JobProject;
  row: JobRow;
}

const CHIP = { ok: " on", warn: " warn", dim: "" };

/** Seçilen işin ayrıntısı. */
export function JobDetail({ view, project, row }: Shown) {
  const t = useT();
  const { job, after } = row;
  const detail = useDetail(job);
  const [chat, setChat] = useState(false);
  const { label, tone } = jobLook(job, view.paused);
  const chip = useCompact() && job.state === "failed" ? " err" : CHIP[tone];
  const header = (
    <header>
      <h2 title={job.title}>{job.title}</h2>
      <span className={`ports-chip${chip}`}>{t(label, { n: after ?? 0 })}</span>
    </header>
  );
  if (chat && job.sessionId) {
    return (
      <>
        {header}
        <div className="ports-buttons">
          <Button
            icon={<ArrowIcon dir="left" size={14} />}
            label={t("jobs.backToJob")}
            onClick={() => setChat(false)}
          />
        </div>
        <Messages session={{ tool: "claude", id: job.sessionId, updatedAt: job.movedAt }} />
      </>
    );
  }
  return (
    <>
      {header}
      {detail && <Reason view={view} project={project} row={row} detail={detail} />}
      <div className="ports-buttons">
        <Actions
          view={view}
          project={project}
          row={row}
          result={detail?.result ?? null}
          onChat={() => setChat(true)}
        />
      </div>
      {detail && job.state === "done" && (
        <Section title={t("jobs.result")}>
          {detail.result ? (
            <Markdown text={detail.result} />
          ) : (
            <p className="jobs-hint">{t("jobs.noResult")}</p>
          )}
        </Section>
      )}
      {detail?.said && !isFinished(job) && !saidAbove(job, detail) && (
        <Section title={t("jobs.lastMessage")}>
          <Markdown text={detail.said} />
        </Section>
      )}
      {detail && (
        <Section title={t("jobs.task")}>
          <p className="jobs-text">{detail.task.text}</p>
        </Section>
      )}
      <Facts view={view} project={project} row={row} />
    </>
  );
}

/** Son mesaj sorunun ya da planın kendisi: üstteki kutuda yazıyor. */
const saidAbove = ({ state }: JobView, { questions, plan }: Detail) =>
  (state === "question" && questions.length === 0) || (state === "plan" && !plan);

function useDetail(job: JobView): Detail | null {
  const [detail, setDetail] = useState<Detail | null>(null);
  // Uzun metinler görüntüyle gelmiyor; iş değiştikçe yeniden okunuyor.
  const version = JSON.stringify(job);
  useEffect(() => {
    let stale = false;
    api.jobDetail(job.id).then(
      (next) => void (!stale && setDetail(next)),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [job.id, version]);
  return detail;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

// ---------------------------------------------------------- neyi bekliyor

const COMMAND_TOOLS = ["Bash", "PowerShell"];

/** Eksik kurulumu tamamlayan adım; komutu varsa yapılacak ilk şey o. */
function useMissingStep({ state, problem, groupId }: JobView): SetupStep | null {
  const shell = useSetupShell(groupId);
  return state === "notReady" ? missingStep(problem, shell) : null;
}

/** İşin neyi beklediği ya da neden durduğu. */
function Reason({ view, project, row, detail }: Shown & { detail: Detail }) {
  const t = useT();
  const step = useMissingStep(row.job);
  const { job, after } = row;
  const { state, problem, resetsAt } = job;
  if (isFinished(job)) return null;
  if (state === "question") {
    return <Question job={job} detail={detail} off={job.busy || view.readOnly} />;
  }
  if (state === "permission") {
    const { tool } = detail;
    return (
      <div className="jobs-box">
        <p>
          {!tool
            ? t("jobs.asksPlain")
            : COMMAND_TOOLS.includes(tool.name)
              ? t("jobs.asksCommand")
              : t("jobs.asksTool", { tool: tool.name })}
        </p>
        {tool?.detail && <code>{tool.detail}</code>}
        <p className="jobs-hint">{t("jobs.permissionHint")}</p>
      </div>
    );
  }
  if (state === "plan") {
    return (
      <div className="jobs-box">
        <Markdown text={detail.plan ?? detail.said} />
        <p className="jobs-hint">{t("jobs.planHint")}</p>
      </div>
    );
  }
  const before = after ? project.rows[after - 1]?.job.title : undefined;
  const lines = [
    problem && problemText(problem),
    state === "starting" && t("jobs.whyStarting"),
    state === "running" && job.crowded && t("jobs.crowded"),
    state === "limit" &&
      (resetsAt ? t("jobs.limitResets", { when: formatWhen(resetsAt) }) : t("jobs.limitManual")),
    (state === "interrupted" || state === "stopped") &&
      job.sessionId &&
      problem?.code !== "talk" &&
      t("jobs.canContinue"),
    waitReason(job, view.paused, before),
  ];
  const text = lines.filter(Boolean).join(" ");
  if (!text) return null;
  return (
    <>
      <p className="jobs-why">{text}</p>
      {step && <StepCommand step={step} cwd={job.cwd} groupId={job.groupId} />}
    </>
  );
}

/** Claude'un sorusu; yanıtı aynı sohbete gidiyor. */
function Question({ job, detail, off }: { job: JobView; detail: Detail; off: boolean }) {
  const t = useT();
  const { questions, said, send: unsent } = detail;
  const typed = useJobs((s) => s.answers[job.id]) ?? unsent ?? "";
  const [picked, setPicked] = useState<string[][]>([]);
  const [empty, setEmpty] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const tab = useAgents(() => jobTab(job));
  // Tek sorunun tek seçeneği: basmak yanıtlıyor.
  const direct = questions.length === 1 && !questions[0].multi;

  const type = (text: string) => {
    setEmpty(false);
    useJobs.setState(({ answers }) => ({ answers: { ...answers, [job.id]: text } }));
  };
  const pick = (at: number, label: string) => {
    if (direct) {
      // Kutuya yazılmış not da seçimle gidiyor; önceden iletilememiş yanıt değil.
      const note = useJobs.getState().answers[job.id] ?? "";
      return void answerJob(job.id, answerText(questions, [[label]], note));
    }
    setEmpty(false);
    setPicked((old) =>
      questions.map(({ multi }, one) => {
        const own = old[one] ?? [];
        if (one !== at) return own;
        if (own.includes(label)) return own.filter((other) => other !== label);
        return multi ? [...own, label] : [label];
      }),
    );
  };
  const submit = () => {
    const text = answerText(questions, picked, typed);
    if (text) return void answerJob(job.id, text);
    setEmpty(true);
    input.current?.focus();
  };

  return (
    <div className="jobs-box">
      {unsent && !job.busy && (
        <p className="jobs-warn">
          {[t("jobs.answerUnsent"), job.problem && problemText(job.problem)]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
      {questions.length === 0 && <Markdown text={said} />}
      {questions.map(({ question, options }, at) => (
        <div key={at} role="group" aria-label={question}>
          <p>{question}</p>
          <div className="ports-buttons">
            {options.map(({ label, description }) => {
              const on = picked[at]?.includes(label) ?? false;
              return (
                <button
                  key={label}
                  type="button"
                  className={on ? "outline on" : "outline"}
                  title={description || undefined}
                  aria-pressed={direct ? undefined : on}
                  disabled={off || job.open}
                  onClick={() => pick(at, label)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {job.open ? (
        !tab && <p className="jobs-hint">{t("jobs.answerElsewhere")}</p>
      ) : (
        <div className="jobs-answer">
          <textarea
            ref={input}
            // `field-sizing` bilmeyen WebView'da kutu yalnızca buradan uzuyor.
            rows={Math.min(6, typed.split("\n").length)}
            value={typed}
            placeholder={t(questions.length > 0 ? "jobs.answerOr" : "jobs.answer")}
            aria-label={t("jobs.answer")}
            aria-invalid={empty}
            spellCheck={false}
            disabled={off}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              // 229: WebKit bileşimi bitiren Enter'ı böyle bildiriyor.
              const composing = e.nativeEvent.isComposing || e.keyCode === 229;
              if (e.key !== "Enter" || e.shiftKey || composing) return;
              e.preventDefault();
              submit();
            }}
          />
          <button type="button" className="primary" disabled={off} onClick={submit}>
            {t("jobs.answerSend")}
          </button>
          {empty && (
            <p className="jobs-error" role="alert">
              {t("jobs.answerEmpty")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- düğmeler

function Actions({
  view,
  project,
  row: { job },
  result,
  onChat,
}: Shown & { result: string | null; onChat: () => void }) {
  const t = useT();
  const { state, sessionId, targetId, wait, cwd, groupId } = job;
  // Başlamamış işte: verildiği sohbetin açık olduğu sekme.
  const tab = useAgents(() => jobTab({ sessionId: sessionId ?? targetId }));
  const step = useMissingStep(job);
  const off = job.busy || view.readOnly;
  const act = (name: JobAct) => () => void send(() => api.jobAct(job.id, name));

  const toTab = (label: MsgKey, primary = false) =>
    (sessionId || tab) && (
      <Button
        primary={primary}
        icon={<TerminalIcon size={14} />}
        label={t(tab ? "jobs.goToTab" : label)}
        onClick={() => (tab ? useStore.getState().setActiveTab(tab) : openJobTab(job))}
      />
    );
  const run = (label: MsgKey, name: JobAct) => (
    <Button
      primary={!step?.command}
      icon={<PlayIcon size={13} />}
      label={t(label)}
      // Önünde iş varken verilen istek sırayı bozardı; Rust da işlemiyor.
      disabled={off || job.ahead !== null}
      onClick={act(name)}
    />
  );
  const finish = (
    <Button
      icon={<CheckIcon size={14} />}
      label={t("jobs.markDone")}
      disabled={off}
      onClick={act("finish")}
    />
  );
  const stop = (
    <Button
      icon={<StopIcon size={13} />}
      label={t("jobs.stop")}
      disabled={off}
      onClick={act("stop")}
    />
  );
  const skip = (
    <Button
      icon={<SkipIcon size={13} />}
      label={t("jobs.skip")}
      disabled={off}
      onClick={act("skip")}
    />
  );
  const edit = (
    <Button
      icon={<PencilIcon size={13} />}
      label={t("jobs.edit")}
      disabled={off}
      onClick={() => void reuseJob(job, true)}
    />
  );
  const chat = sessionId && (
    <Button icon={<SessionsIcon size={14} />} label={t("jobs.seeChat")} onClick={onChat} />
  );
  const move = (label: MsgKey, dir: "up" | "down") => {
    const target = moveTarget(project.rows, job.id, dir === "up" ? -1 : 1);
    if (target === undefined) return null;
    return (
      <Button
        icon={<ArrowIcon dir={dir} size={13} />}
        label={t(label)}
        disabled={off}
        onClick={() => void send(() => api.jobMove(job.id, target))}
      />
    );
  };

  // Session'ı bilinmeyen iş izlenemiyor, durdurulamıyor da: yarım kalmış gibi.
  switch (state === "unknown" && !sessionId ? "interrupted" : state) {
    case "starting":
      return null;
    case "running":
      return (
        <>
          {toTab("jobs.openTab", true)}
          {stop}
        </>
      );
    case "question":
    case "unknown":
      return (
        <>
          {toTab("jobs.openTab", state === "unknown" || job.open)}
          {finish}
          {stop}
        </>
      );
    case "permission":
    case "plan":
      return (
        <>
          {toTab("jobs.answerInTab", true)}
          {stop}
        </>
      );
    case "done":
      return (
        <>
          <Button
            primary
            icon={<PlusIcon size={13} />}
            label={t("jobs.followUp")}
            disabled={view.readOnly}
            onClick={() =>
              newJob({ cwd, groupId, ...(sessionId && { place: "session", sessionId }) })
            }
          />
          {chat}
          {result && <CopyButton text={result} label={t("action.copy")} />}
        </>
      );
    case "skipped":
      return (
        <>
          <Button
            icon={<RefreshIcon size={14} />}
            label={t("jobs.addAgain")}
            disabled={view.readOnly}
            onClick={() => void reuseJob(job, false)}
          />
          {chat}
        </>
      );
    case "queued":
      return wait === "approval" ? (
        <>
          {run("jobs.start", "start")}
          {skip}
          {edit}
        </>
      ) : (
        <>
          {wait === "session"
            ? toTab("jobs.openTab")
            : job.ahead === null && !view.paused && run("jobs.startNow", "start")}
          {edit}
          {move("jobs.moveUp", "up")}
          {move("jobs.moveDown", "down")}
          <Button
            icon={<TrashIcon size={13} />}
            label={t("jobs.remove")}
            disabled={off}
            // Çift tıklama yerine gelen komşusunu da çıkarırdı.
            onClick={(e) => void (e.detail < 2 && removeJob(job))}
          />
        </>
      );
    default: {
      const again =
        state === "notReady" || state === "sessionOpen"
          ? "jobs.retry"
          : !sessionId || job.problem?.code === "talk"
            ? "jobs.restart"
            : "jobs.continue";
      return (
        <>
          {run(again, "resume")}
          {isWaiting(job) ? edit : finish}
          {skip}
          {toTab("jobs.openTab")}
        </>
      );
    }
  }
}

/** Kopyaladığını kendisi söylüyor. */
function CopyButton({ text, label, primary }: { text: string; label: string; primary?: boolean }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1300);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      primary={primary}
      icon={copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
      label={copied ? t("ports.copied") : label}
      onClick={() => void copyText(text).then(setCopied)}
    />
  );
}

// ---------------------------------------------------------------- bilgiler

/** Çalıştığı süre; iş sürerken kendiliğinden ilerliyor. */
export function JobTime({ job, at, limit }: { job: JobView; at: number; limit?: boolean }) {
  const [now, setNow] = useState(Date.now);
  const running = job.state === "running";
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  if (job.startedAt === null) return null;
  return <>{limit ? durationText(job, at, now) : formatUptime(workedMs(job, at, now))}</>;
}

function Facts({ view, project, row: { job, n } }: Shown) {
  const t = useT();
  const { startedAt, movedAt, tokens, state } = job;
  const session = useSessionName(job);
  // Sessiz kalan işten yeni görüntü gelmiyor; "son hareket" yine de ilerlesin.
  useMinuteTick();
  const facts: [MsgKey, ReactNode, string?][] = [
    [
      "jobs.duration",
      startedAt !== null && <JobTime job={job} at={view.at} limit />,
      startedAt ? formatFullDate(startedAt) : undefined,
    ],
    ["jobs.tokens", tokens > 0 && t("jobs.tokensOut", { n: shortCount(tokens) })],
    ["jobs.session", session, session],
    ["jobs.lastMove", state === "running" && movedAt !== null && formatAgo(movedAt)],
    ["jobs.previous", project.rows[n - 2]?.job.title, project.rows[n - 2]?.job.title],
    ["jobs.next", project.rows[n]?.job.title, project.rows[n]?.job.title],
  ];
  return (
    <dl className="ports-facts">
      {facts.map(
        ([name, value, title]) =>
          value && (
            <Fragment key={name}>
              <dt>{t(name)}</dt>
              <dd>
                <span title={title}>{value}</span>
              </dd>
            </Fragment>
          ),
      )}
    </dl>
  );
}

/** İşin hangi sohbette çalıştığı, formda seçildiği hâliyle. */
function useSessionName({ place, targetId }: JobView): string {
  const t = useT();
  const target = useAgents((s) =>
    s.scan?.sessions.find(({ tool, id }) => tool === "claude" && id === targetId),
  );
  const names = useAgents((s) => s.meta.names);
  if (place === "new") return t("jobs.sessionNew");
  if (place === "previous") return t("jobs.sessionPrevious");
  return (target && (names[agentKey(target)] ?? target.title)) ?? t("agents.untitled");
}

// ----------------------------------------------------- projenin sonuçları

/** Projede biten bütün işlerin sonuçları. */
export function ProjectResults({ project, readOnly }: { project: JobProject; readOnly: boolean }) {
  const t = useT();
  const done = project.rows.filter(({ job }) => job.state === "done").map(({ job }) => job);
  const ids = done.map(({ id }) => id).join();
  const [results, setResults] = useState<Map<string, string>>();
  useEffect(() => {
    let stale = false;
    const list = ids ? ids.split(",") : [];
    const read = (id: string) => api.jobDetail(id).then((detail) => detail?.result ?? "", () => "");
    void Promise.all(list.map(read)).then((texts) => {
      if (!stale) setResults(new Map(list.map((id, at) => [id, texts[at]])));
    });
    return () => {
      stale = true;
    };
  }, [ids]);
  const all = done
    .filter(({ id }) => results?.get(id))
    .map(({ id, title }) => `## ${title}\n\n${results?.get(id)}`)
    .join("\n\n");
  return (
    <>
      <header>
        <h2 title={project.path}>{project.name}</h2>
        <span className="ports-chip">{tp("jobs.results", done.length)}</span>
      </header>
      <div className="ports-buttons">
        {all && <CopyButton primary text={all} label={t("jobs.copyAll")} />}
        <Button
          icon={<PlusIcon size={13} />}
          label={t("jobs.new")}
          disabled={readOnly}
          onClick={() => newJob({ cwd: project.path, groupId: project.group?.id ?? null })}
        />
      </div>
      {done.length === 0 && <p className="jobs-hint">{t("jobs.projectEmpty")}</p>}
      {results &&
        done.map(({ id, title }) => (
          <Section key={id} title={title}>
            {results.get(id) ? (
              <Markdown text={results.get(id) ?? ""} />
            ) : (
              <p className="jobs-hint">{t("jobs.noResult")}</p>
            )}
          </Section>
        ))}
    </>
  );
}

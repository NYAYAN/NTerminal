import { useEffect, useRef, useState } from "react";

import { useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import { setupSteps, type SetupShell, type SetupStep } from "../lib/jobs";
import { resolveProfile } from "../lib/labels";
import type { MsgKey } from "../lib/messages";
import { platform } from "../lib/platform";
import { launch } from "../store/useAgents";
import { activePlace, newJob } from "../store/useJobs";
import { useStore } from "../store/useStore";
import type { JobSetup as Setup } from "../types";
import { CheckIcon, PlusIcon, TerminalIcon } from "./Icons";
import { Button } from "./PortParts";

/** Kurulum başka bir pencerede de yapılabiliyor; adımlar kendiliğinden işaretleniyor. */
const LOOK_MS = 4000;

/**
 * İş yokken sayfanın sağı: `claude` çalışacak durumda değilse eksik adımlar,
 * hazırsa doğrudan form.
 */
export function JobSetup() {
  const t = useT();
  const [{ cwd, groupId }] = useState(activePlace);
  const [setup, setSetup] = useState<Setup | null>(null);
  const shell = useSetupShell(groupId);
  /** İlk bakışta eksik olanlar: tamamlanan da işaretiyle ekranda kalıyor. */
  const missing = useRef<MsgKey[] | null>(null);

  useEffect(() => {
    let stale = false;
    let busy = false;
    const look = async () => {
      if (busy || document.hidden) return;
      busy = true;
      const next = await api.jobsSetup(cwd || null, groupId).catch(() => null);
      busy = false;
      if (stale || !next) return;
      if (!missing.current) {
        const left = setupSteps(next, shell).filter(({ done }) => !done);
        if (left.length === 0) return newJob();
        missing.current = left.map(({ label }) => label);
      }
      setSetup(next);
    };
    void look();
    const timer = window.setInterval(() => void look(), LOOK_MS);
    window.addEventListener("focus", look);
    return () => {
      stale = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, [cwd, groupId, shell]);

  if (!setup) return <p className="jobs-hint">{t("common.loading")}</p>;
  const steps = setupSteps(setup, shell).filter(
    ({ label, done }) => !done || missing.current?.includes(label),
  );
  const now = steps.find(({ done }) => !done);
  return (
    <>
      <header>
        <h2>{t(now ? "jobs.setup" : "jobs.setupReady")}</h2>
        <p>{t("jobs.setupHint")}</p>
      </header>
      <ol className="jobs-steps">
        {steps.map((step, at) => (
          <li key={step.label} aria-current={step === now ? "step" : undefined}>
            <span className={step.done ? "jobs-n done" : "jobs-n"}>
              {step.done ? <CheckIcon size={11} /> : at + 1}
            </span>
            <div>
              <p>{t(step.label)}</p>
              {step === now && <StepCommand step={step} cwd={cwd} groupId={groupId} />}
            </div>
          </li>
        ))}
      </ol>
      {!now && (
        <div className="ports-buttons">
          <Button
            primary
            icon={<PlusIcon size={13} />}
            label={t("jobs.addFirst")}
            onClick={() => newJob()}
          />
        </div>
      )}
    </>
  );
}

/** Eksik adımın komutu; sekmeye yazılıyor, çalıştırmak kullanıcının. */
export function StepCommand({
  step: { command, hint },
  cwd,
  groupId,
}: {
  step: SetupStep;
  cwd: string;
  groupId: string | null;
}) {
  const t = useT();
  if (!command) return null;
  return (
    <div className="jobs-command">
      <code>{command}</code>
      {hint && <p className="jobs-hint">{t(hint)}</p>}
      <Button
        primary
        icon={<TerminalIcon size={14} />}
        label={t("jobs.stepWrite")}
        title={t("jobs.stepWriteHint")}
        onClick={() => {
          const { groups, activeGroupId } = useStore.getState();
          const group = groups.find(({ id }) => id === groupId)?.id ?? activeGroupId;
          if (group) launch(command, group, cwd || null, null, false);
        }}
      />
    </div>
  );
}

/** Grubun yeni sekmesinde açılacak kabuk: kurulum komutu ona göre. */
export function useSetupShell(groupId: string | null): SetupShell {
  const profileId = useStore((s) => s.groups.find(({ id }) => id === groupId)?.defaultProfileId);
  const profiles = useStore((s) => s.settings.profiles);
  const fallback = useStore((s) => s.settings.defaultProfileId);
  if (platform() !== "windows") return "unix";
  const kind = resolveProfile(profiles, profileId, fallback)?.kind;
  return kind === "power-shell" || kind === "pwsh" ? "powershell" : "cmd";
}

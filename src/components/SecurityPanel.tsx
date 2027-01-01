import { useEffect, useState } from "react";

import { useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import { useStore } from "../store/useStore";
import type { TrustedRepo } from "../types";

/**
 * Ayarlar › Güvenlik: güven kapısında (`TrustGate`) "Güven ve aç" denen depolar.
 *
 * Çıkarılan deponun riskli ayarı duruyorsa git orada yeniden duraklıyor; karar her
 * seferinde yeniden veriliyor (bkz. `git_trust::evaluate`).
 */
export function SecurityPanel() {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const recheckGit = useStore((s) => s.recheckGit);
  // null: henüz yüklenmedi.
  const [repos, setRepos] = useState<TrustedRepo[] | null>(null);

  const load = () => {
    api
      .gitTrustedRepos()
      .then(setRepos)
      .catch(() => setRepos([]));
  };

  useEffect(load, []);

  const forget = async (id: string) => {
    try {
      await api.gitForgetRepo(id);
      toast(t("trust.forgotten"), "ok");
      void recheckGit();
    } catch (err) {
      toast(String(err), "err");
    } finally {
      load();
    }
  };

  return (
    <div className="section">
      <h3>{t("trust.manageTitle")}</h3>
      {repos?.length === 0 && <div className="hintline">{t("trust.empty")}</div>}
      {repos?.map(({ id, path }) => (
        <div key={id} className="trusted-row">
          <span className="trusted-path path-tail" title={path}>
            <bdi dir="ltr">{path}</bdi>
          </span>
          <button type="button" className="outline" title={t("trust.forgetTitle")} onClick={() => forget(id)}>
            {t("trust.forget")}
          </button>
        </div>
      ))}
    </div>
  );
}

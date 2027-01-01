import { useEffect, useId, useRef } from "react";

import { focusEscaped } from "../lib/focus";
import { useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import type { MsgKey } from "../lib/messages";
import { useStore } from "../store/useStore";
import { ShieldIcon } from "./Icons";

/** Ayar adı olmayan gerekçelerin metni; kodları `git_trust.rs` veriyor. */
const REASONS: Record<string, MsgKey> = {
  "!downloaded": "trust.downloaded",
  "!unreadable": "trust.unreadable",
};

/**
 * Depo güven kapısı — "bu depoya güveniyor musunuz?".
 *
 * ## Neden bu pencere var
 *
 * `git status` bir klasöre girince KENDİLİĞİNDEN koşuyor ve deponun yerel ayarı
 * program çalıştırabilen tanımlar taşıyabiliyor (`core.fsmonitor`, `diff.textconv`,
 * `filter.process`, …). Arka uç (`git_trust`) depoyu açmadan ayarı okuyup yalnızca
 * bilinen-zararsız anahtarlar varsa git'i koşturuyor; değilse `GitInfo.untrusted`
 * dönüyor ve git paneli yerine "Git duraklatıldı · İncele" rozeti çıkıyor. Bu
 * pencere o rozete basınca açılıyor ve kararı BİR KEZ kullanıcıya bırakıyor.
 *
 * Güvenli varsayılan "Güvenme": odak orada, Esc ve dışına tıklama da onu seçiyor.
 * `ConfirmDialog` ile aynı odak kaçışı koruması (arkadaki terminale Tab'lanmasın).
 */
export function TrustGate() {
  const t = useT();
  const gate = useStore((s) => s.ui.trustGate);
  const setUi = useStore((s) => s.setUi);
  const recheckGit = useStore((s) => s.recheckGit);
  const denyRef = useRef<HTMLButtonElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const messageId = useId();

  const cwd = gate?.cwd;

  useEffect(() => {
    if (!gate) return;
    denyRef.current?.focus();
    const onFocusIn = (event: FocusEvent) => {
      const modal = modalRef.current;
      if (modal && focusEscaped(event.target, modal)) denyRef.current?.focus();
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [gate?.cwd]);

  useEffect(() => {
    if (!gate) return;
    const onKey = (event: KeyboardEvent) => {
      // Capture fazında: genel kısayollara ulaşmadan kapat (bkz. `ConfirmDialog`).
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setUi({ trustGate: null });
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [gate, setUi]);

  if (!gate || !cwd) return null;

  const close = () => setUi({ trustGate: null });
  const trust = async () => {
    // Önce güven deposuna yaz, sonra rozetleri tazele; aynı deponun öteki klasörleri de.
    try {
      await api.gitTrustRepo(cwd);
    } catch (err) {
      useStore.getState().toast(String(err), "err");
    } finally {
      setUi({ trustGate: null });
      await recheckGit(cwd);
    }
  };

  return (
    <div className="overlay" onMouseDown={close}>
      <div
        className="modal confirm trust-gate"
        onMouseDown={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        ref={modalRef}
      >
        <div className="modal-head">
          <span className="trust-shield" aria-hidden="true">
            <ShieldIcon size={17} />
          </span>
          <h2 id={titleId}>{t("trust.title")}</h2>
        </div>

        <div className="modal-body">
          <p className="confirm-message" id={messageId}>
            {t("trust.lead")}
          </p>

          <div className="trust-repo path-tail" title={gate.root}>
            <bdi dir="ltr">{gate.root}</bdi>
          </div>

          {gate.keys.length > 0 && (
            <>
              <p className="trust-found-cap">{t("trust.found")}</p>
              <pre className="confirm-code trust-keys">{gate.keys.map((key) => (key in REASONS ? t(REASONS[key]) : key)).join("\n")}</pre>
            </>
          )}

          <p className="confirm-detail dim">{t("trust.note")}</p>
        </div>

        <div className="modal-foot">
          <span className="spacer" />
          <button ref={denyRef} className="outline" onClick={close}>
            {t("trust.deny")}
          </button>
          <button className="primary" onClick={trust}>
            {t("trust.allow")}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useT } from "../lib/i18n";
import { useStore } from "../store/useStore";
import { CheckIcon, CloseIcon, InfoIcon } from "./Icons";
import { useCompact } from "./useCompact";

const MARKS = { ok: CheckIcon, err: CloseIcon, info: InfoIcon };

/** Kısa bildirim. Sıkı tasarımda türünü söyleyen bir işareti ve kapatma düğmesi de var. */
export function Toast() {
  const t = useT();
  const compact = useCompact();
  const toast = useStore((s) => s.ui.toast);
  if (!toast) return null;

  const close = () => useStore.getState().setUi({ toast: null });
  const Mark = MARKS[toast.tone];
  return (
    <div className={`toast ${toast.tone}`}>
      {compact && <Mark size={13} />}
      {toast.text}
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action?.run();
            close();
          }}
        >
          {toast.action.label}
        </button>
      )}
      {compact && (
        <button
          type="button"
          className="icon-btn"
          title={t("common.close")}
          aria-label={t("common.close")}
          onClick={close}
        >
          <CloseIcon size={11} />
        </button>
      )}
    </div>
  );
}

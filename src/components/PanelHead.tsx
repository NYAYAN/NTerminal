import type { ReactNode } from "react";

import { useT } from "../lib/i18n";
import { useStore } from "../store/useStore";
import { CloseIcon } from "./Icons";

/**
 * Sıkı'da yan panelin başlığı: ad, sayı, panelin araçları, kapat. Kip sekmesi
 * yok; hangi panelin açılacağını başlık çubuğundaki düğmeler seçiyor.
 */
export function PanelHead({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <div className="panel-head">
      <h2>
        {title}
        {!!count && <span>{count}</span>}
      </h2>
      {children}
      <button
        type="button"
        className="icon-btn"
        title={t("panel.close")}
        aria-label={t("panel.close")}
        onClick={() => useStore.getState().setUi({ historyOpen: false })}
      >
        <CloseIcon size={13} />
      </button>
    </div>
  );
}

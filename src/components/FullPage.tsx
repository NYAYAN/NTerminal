import { useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from "react";

import { columnHidden } from "../lib/design";
import { useT } from "../lib/i18n";
import { useStore } from "../store/useStore";
import { focusWorkArea } from "./focusWorkArea";
import { ArrowIcon } from "./Icons";
import { SidebarToggle } from "./SidebarToggle";

/**
 * Terminalin üstünü kaplayan sayfaların ("Portlar", "İşler", Sıkı'da "Tüm
 * sessionlar") ortak parçaları.
 */

/** Üst çubuk: terminale dönen ok, sayfanın adı ve kendi denetimleri. */
export function PageBar({
  title,
  titleId,
  onBack = () => useStore.getState().closePage(),
  children,
}: {
  title: string;
  titleId?: string;
  onBack?: () => void;
  children: ReactNode;
}) {
  const t = useT();
  // Kokpit'te ve Sıkı'da sayfa sütunun da üstünde: gizli mi değil mi görünmüyor.
  const showToggle = useStore(
    ({ settings: { appearance }, ui }) =>
      appearance.design !== "kokpit" &&
      appearance.design !== "compact" &&
      columnHidden(appearance, ui.column),
  );
  return (
    <div className="page-bar">
      {showToggle && <SidebarToggle />}
      <button
        type="button"
        className="icon-btn"
        title={t("ports.back")}
        aria-label={t("ports.back")}
        onClick={onBack}
      >
        <ArrowIcon dir="left" size={16} />
      </button>
      <h1 id={titleId}>{title}</h1>
      {children}
    </div>
  );
}

/** Açılınca odağı alır, kapanınca çalışılan yere verir. */
export function usePageFocus(page: RefObject<HTMLElement | null>) {
  useEffect(() => {
    // Odaktaki düğme satırıyla birlikte silinince odak sayfaya dönüyor.
    if (document.activeElement === document.body) page.current?.focus();
  });
  useEffect(() => {
    if (!page.current?.contains(document.activeElement)) page.current?.focus();
    return () => {
      if (document.activeElement === document.body) focusWorkArea();
    };
  }, [page]);
}

/** Öğenin genişliği (piksel); ölçülemiyorsa sonsuz, daha ölçülmediyse `null`. */
export function useWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const measure = () => setWidth(ref.current?.clientWidth || Infinity);
    measure();
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

import type { ReactNode } from "react";

import { nameAndNote } from "../lib/settingsIndex";
import { useCompact } from "./useCompact";

/**
 * Yalnızca Sıkı tasarımda var olan kutu. Ötekilerde çocuklar sarılmıyor:
 * `premium.css` ayar sayfasının çocuklarını `>` ile arıyor.
 */
export function CompactBox({ className, children }: { className: string; children: ReactNode }) {
  return useCompact() ? <div className={className}>{children}</div> : <>{children}</>;
}

/**
 * Bir anahtar, açıklama düğmesi ve geri alı. Öteki tasarımlarda üçü de
 * doğrudan `.section` ızgarasına yerleşiyor; Sıkı'da satır kendi ızgarası: ad
 * solda, denetim sağda, açıklama satırın altında açılıyor.
 */
export function SettingRow({ children }: { children: ReactNode }) {
  return <CompactBox className="set-row">{children}</CompactBox>;
}

/** Anahtarın adı. Sıkı'da açıklaması adın içinde değil, anahtarın sağında. */
export function RowLabel({ htmlFor, text }: { htmlFor: string; text: string }) {
  const [name, note] = nameAndNote(text);
  const compact = useCompact();
  return (
    <>
      <label htmlFor={htmlFor}>{compact ? name : text}</label>
      {compact && note && <span className="dim">{note}</span>}
    </>
  );
}

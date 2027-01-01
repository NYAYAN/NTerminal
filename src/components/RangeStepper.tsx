import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

import { useT } from "../lib/i18n";
import { useCompact } from "./useCompact";

/**
 * Ayarlar penceresinin kaydırıcısı: [−] ━━━●━━ [+].
 *
 * Düğmeler tek adımlık ince ayar için; kaydırıcıyla bir piksel tutturmak
 * zordu (BİLDİRİLEN).
 *
 * ## `deferred`: arayüzü ölçekleyen ayarlar
 *
 * Arayüz yazı boyutu kökün `font-size`ını değiştiriyor ve her şey `rem`
 * ölçülü — ayarlar penceresi dahil. Değer sürükleme SIRASINDA uygulanınca
 * pencere fare imlecinin altında küçülüp büyüyor, kaydırıcının topu imleçten
 * kaçıyordu (BİLDİRİLEN). `deferred` iken:
 *
 * - sürüklerken yalnızca etiket ve kaydırıcı ilerliyor; değer fare
 *   BIRAKILINCA bir kez uygulanıyor;
 * - düğme ve klavye adımları kısa bir duraksamadan sonra uygulanıyor: art arda
 *   basılan [−] düğmesi ilk basışta yerinden kaçmıyor.
 *
 * Terminal yazı boyutu gibi pencereyi ölçeklemeyen ayarlar anında uygulanıyor.
 */

/** Düğme/klavye adımlarının uygulanmadan önce beklediği süre. */
export const DEFERRED_COMMIT_MS = 600;

type Props = {
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Etiket; görünen (henüz uygulanmamış olabilir) değerle çiziliyor. */
  label: (shown: number) => ReactNode;
  /** Sıkı'da değer adın içinde değil, iki düğmenin arasında: yalın ad ve değer. */
  name?: string;
  text?: (shown: number) => string;
  /** Sıkı'da düğmelerin sağında duran ek bilgi. */
  after?: ReactNode;
  onCommit: (value: number) => void;
  /** Değer pencereyi de ölçekliyorsa: sürüklerken değil, bırakınca uygula. */
  deferred?: boolean;
  /** Kaydırıcının dolu kısmı (premium); `rangeFill` ile. */
  fill: (shown: number) => CSSProperties;
};

export function RangeStepper({
  value,
  min,
  max,
  step = 1,
  label,
  name,
  text = String,
  after,
  onCommit,
  deferred = false,
  fill,
}: Props) {
  const t = useT();
  const compact = useCompact();
  const [draft, setDraft] = useState<number | null>(null);
  const dragging = useRef(false);
  const timer = useRef<number | null>(null);
  const shown = draft ?? value;

  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  // Uygulanan değer taslağa ulaşınca (ya da dışarıdan — geri al, kısayol —
  // değişince) taslak düşüyor; ekranda iki ayrı doğru kalmıyor.
  useEffect(() => {
    if (draft !== null && timer.current === null && !dragging.current) setDraft(null);
    // `draft` bilerek bağımlılık değil: taslak yalnızca DEĞER değişince düşmeli.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => clearTimer, []);

  const round = (n: number) => {
    const clamped = Math.min(max, Math.max(min, n));
    // 0.05 gibi kesirli adımlarda kayan nokta artığı (1.2500000000000002) kalmasın.
    const decimals = (String(step).split(".")[1] ?? "").length;
    return Number(clamped.toFixed(decimals));
  };

  const commit = (next: number) => {
    clearTimer();
    if (next === value) {
      setDraft(null);
      return;
    }
    onCommit(next);
  };

  const commitLater = (next: number) => {
    setDraft(next);
    clearTimer();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      commit(next);
    }, DEFERRED_COMMIT_MS);
  };

  const set = (next: number, viaPointer: boolean) => {
    const n = round(next);
    if (!deferred) {
      commit(n);
      return;
    }
    if (viaPointer) setDraft(n);
    else commitLater(n);
  };

  const release = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (draft !== null) commit(draft);
  };

  const down = (
    <button
      type="button"
      className="range-step"
      aria-label={t("settings.stepDown")}
      title={t("settings.stepDown")}
      disabled={shown <= min}
      onClick={() => set(shown - step, false)}
    >
      −
    </button>
  );
  const up = (
    <button
      type="button"
      className="range-step"
      aria-label={t("settings.stepUp")}
      title={t("settings.stepUp")}
      disabled={shown >= max}
      onClick={() => set(shown + step, false)}
    >
      +
    </button>
  );

  if (compact) {
    return (
      <>
        <label>{name ?? label(shown)}</label>
        <div className="set-ctl">
          <span className="range-stepper" role="group" aria-label={name}>
            {down}
            <output>{text(shown)}</output>
            {up}
          </span>
          {after}
        </div>
      </>
    );
  }

  return (
    <>
      <label>{label(shown)}</label>
      <div className="range-stepper">
        {down}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={shown}
          style={fill(shown)}
          onPointerDown={() => {
            if (deferred) {
              clearTimer();
              dragging.current = true;
            }
          }}
          onPointerUp={release}
          onLostPointerCapture={release}
          onBlur={release}
          onChange={(e) => set(Number(e.target.value), dragging.current)}
        />
        {up}
      </div>
    </>
  );
}

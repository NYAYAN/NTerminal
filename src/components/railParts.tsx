import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useT } from "../lib/i18n";
import { portLabel } from "../lib/serverLinks";
import { sessions, useStore } from "../store/useStore";
import type { TabState } from "../types";

/** Kokpit'in rayı ve Sıkı'nın ağacı ile rayı: grup karoları, sekme satırları ve yanlarında açılanlar. */

/**
 * Rayın gecikmesiz ipucu.
 *
 * İSTEK: "grubun adı tooltip olarak geliyor ama geç görünüyor, hemen görünmesi
 * iyi olacaktır." Tarayıcının `title` ipucu bir saniye kadar sonra çıkıyor ve
 * gecikmesi değiştirilemiyor; dar rayda ad yalnızca burada yazıyor.
 */
export function useRailTip() {
  const [tip, setTip] = useState<{ text: string; left: number; top: number } | null>(null);
  const hideTip = () => setTip(null);

  /** İpucunu dayanağın sağına, ortasına hizalı açar — beklemeden. */
  const showTip = (anchor: HTMLElement, text: string) => {
    const rect = anchor.getBoundingClientRect();
    setTip({ text, left: rect.right + 10, top: rect.top + rect.height / 2 });
  };

  /**
   * Bir düğmeye ipucu bağlar: fareyle de klavyeyle de (odak) açılıyor.
   * `when` false ise hiç açılmıyor — geniş rayda ad zaten yazılı.
   */
  const tipProps = (text: string, when = true) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      if (when) showTip(e.currentTarget, text);
    },
    onMouseLeave: hideTip,
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      if (when) showTip(e.currentTarget, text);
    },
    onBlur: hideTip,
  });

  const tipBox = tip && (
    <div className="grail-tip" role="tooltip" style={{ left: tip.left, top: tip.top }}>
      {tip.text}
    </div>
  );
  return { hideTip, tipProps, tipBox };
}

/**
 * Çalışan komutun sunucu portu. Kartla aynı kaynak — OTURUMDAN okunuyor, komut
 * bitince gösterilmiyor (gerekçeler `KokpitLines` ve `RunningLinks` içinde).
 */
export function RailTabPort({ tab }: { tab: TabState }) {
  // Yeniden çizim tetikleyicisi; değer oturumdan okunuyor (bkz. RunningLinks).
  useStore((s) => s.runLinks[tab.id]);
  const url = sessions.get(tab.id)?.runUrls()[0];
  if (!url) return null;
  return (
    <span className="grail-tab-port" title={url}>
      {portLabel(url)}
    </span>
  );
}

/**
 * Karonun yanında açılan küçük kutu.
 *
 * Ray 60px; ad kutusu da renk seçici de oraya sığmıyor. Kutu karonun SAĞINDA,
 * ortası karonun ortasına hizalı açılıyor, ekranın altına taşarsa yukarı
 * çekiliyor. Konum `fixed`: grup listesi kendi içinde kayıyor, karonun içine
 * konan bir kutu kaydırma kabında kırpılırdı.
 *
 * `onDismiss` verilirse dışarı tıklamak ve Esc kutuyu kapatıyor (renk seçici).
 * Adlandırmada bunu kutunun kendi odak kaybı ve Esc'si yapıyor.
 */
export function RailPopover({
  anchor,
  label,
  onDismiss,
  children,
}: {
  anchor: HTMLElement;
  label: string;
  onDismiss?: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect();
    const height = ref.current?.offsetHeight ?? 0;
    const margin = 8;
    setPos({
      left: a.right + 12,
      top: Math.max(
        margin,
        Math.min(a.top + a.height / 2 - height / 2, window.innerHeight - height - margin),
      ),
    });
  }, [anchor]);

  // İçerik büyüyünce (renk kutusunda özel renk seçicisi açılınca) kutu
  // ekranın altına taşmasın: yalnızca gerektiği kadar yukarı kayıyor.
  // Yeniden ortalamak, tıklanan düğmeyi imlecin altından kaydırırdı.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const margin = 8;
      const height = el.offsetHeight;
      setPos((pos) => {
        const top = Math.max(margin, Math.min(pos.top, window.innerHeight - height - margin));
        return top === pos.top ? pos : { ...pos, top };
      });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!onDismiss) return;
    const down = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onDismiss();
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    document.addEventListener("mousedown", down, true);
    window.addEventListener("keydown", keydown, true);
    return () => {
      document.removeEventListener("mousedown", down, true);
      window.removeEventListener("keydown", keydown, true);
    };
  }, [onDismiss]);

  return (
    // Esc kutunun: uygulamanın genel Esc'si arkadaki örtüleri kapatmasın.
    <div
      ref={ref}
      className="grail-pop"
      role="dialog"
      aria-label={label}
      data-owns-escape=""
      style={{ left: pos.left, top: pos.top }}
    >
      {children}
    </div>
  );
}

/** Ad kutusu, karonun ya da ağaçtaki sekme satırının yanında. */
export function RailRename({
  anchor,
  ...box
}: { anchor: HTMLElement } & React.ComponentProps<typeof RenameBox>) {
  const t = useT();
  return (
    <RailPopover anchor={anchor} label={t("common.rename")}>
      <RenameBox {...box} />
    </RailPopover>
  );
}

/**
 * Enter ve odak kaybı kaydediyor, Esc vazgeçiyor. Değişmeyen ad kaydedilmiyor:
 * adı klasörden gelen bir sekmede o ad özel ada dönüşüp sabitlenirdi.
 */
export function RenameBox({
  initial,
  placeholder,
  save,
  onDone,
}: {
  initial: string;
  placeholder: string;
  /** Kırpılmış ve `initial`dan FARKLI ad; boş da olabilir. */
  save: (name: string) => void;
  onDone: () => void;
}) {
  // Kutu açılırkenki ad: sekmenin klasörden gelen adı kutu açıkken
  // değişse de yazılan metin ve karşılaştırma ilk hâle göre.
  const [start] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const input = useRef<HTMLInputElement | null>(null);
  // Kutu bir kez kapanıyor: Esc'den ya da Enter'dan sonra sökülen kutunun
  // odak kaybı ikinci kez kaydetmesin (Esc vazgeçmeyi kaydetmeye çevirirdi).
  const finished = useRef(false);

  /*
   * Odak ETKİDE veriliyor, `autoFocus` ile değil: kutu sağ tık menüsünden
   * açılıyor ve menü kapanırken odağı açıldığı yere — karoya — geri veriyor
   * (bkz. `ContextMenu`). `autoFocus` kutuyu bundan ÖNCE odaklıyordu; odak
   * karoya dönünce kutu "odak kaçtı" sayılıp hemen kapanıyordu. React aynı
   * işlemedeki etkilerde önce sökülenleri temizliyor, sonra yenileri kuruyor:
   * bu odak menününkinden SONRA geliyor.
   */
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const finish = (ok: boolean) => {
    if (finished.current) return;
    finished.current = true;
    const name = draft.trim();
    if (ok && name !== start) save(name);
    onDone();
  };

  return (
    <input
      ref={input}
      className="rename-input"
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
    />
  );
}

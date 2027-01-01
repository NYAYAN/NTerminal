import { useEffect, useState } from "react";

import { shortenPath } from "../lib/format";
import { localeTag, tp, useLang, useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import { isMac } from "../lib/platform";
import { sessions, useStore } from "../store/useStore";
import type { TabState } from "../types";
import type { MenuEntry } from "./ContextMenu";
import { BellIcon, CopyIcon } from "./Icons";
import { noticesLabel } from "./noticeMenu";

/** Durum satırının parçaları: `StatusBar` ve Sıkı'nınki (`CompactStatus`) kullanıyor. */

/**
 * "⋯" menüsündeki okumalar: komut çalışıyor mu, komut takibi, geçmişten
 * tamamlama, pid, kayıtlı komut ve sekme sayısı. Menü açılırken kuruluyor.
 */
export function useStatusEntries(tab: TabState | undefined): () => MenuEntry[] {
  const t = useT();
  const lang = useLang();
  const running = useStore((s) => s.running);
  const paths = useStore((s) => s.paths);
  const restored = useStore((s) => s.restoredSession);
  const totalTabs = useStore((s) => s.groups.reduce((sum, g) => sum + g.tabs.length, 0));
  // Oturum nesnesi React durumunda degil; bu sayac degisince yeniden ciziyoruz.
  useStore((s) => s.statusTick);
  const session = tab ? sessions.get(tab.id) : undefined;

  const [historyCount, setHistoryCount] = useState<number | null>(null);

  // Geçmiş sayısı sık değişiyor ama saniyede birkaç kez okumaya değmez.
  useEffect(() => {
    let alive = true;
    const read = () => {
      // Pencere gizliyken (kucultulmus, baska masaustu) sayaci kimse gormuyor;
      // her bes saniyede bir IPC + JSON uretmenin karsiligi yok. Geri
      // donuldugunde `visibilitychange` hemen okuyor.
      if (document.hidden) return;
      void api
        .historyStats()
        .then((stats) => {
          if (alive) setHistoryCount(stats.total);
        })
        .catch(() => {});
    };
    read();
    const timer = window.setInterval(read, 5000);
    document.addEventListener("visibilitychange", read);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, []);

  return () => {
    const entries: MenuEntry[] = [{ kind: "header", label: t("status.moreHeader") }];

    // Sıra kullanıcının okuma sırası: önce "şu an ne oluyor", sonra sabitler.
    if (tab && running[tab.id]) entries.push({ kind: "info", label: t("status.running") });

    if (session) {
      entries.push({
        kind: "info",
        label: t("status.fieldIntegration"),
        value: t(session.integration ? "status.valueIntegrationOn" : "status.valueIntegrationOff"),
        title: t(session.integration ? "status.integrationOnTitle" : "status.integrationOffTitle"),
      });
    }

    if (session && session.prediction !== "unknown") {
      entries.push({
        kind: "info",
        label: t("status.fieldPrediction"),
        value: t(
          session.prediction === "unsupported"
            ? "status.valuePredictionUnsupported"
            : session.prediction === "off"
              ? "status.valuePredictionOff"
              : "status.valuePredictionOn",
        ),
        title:
          session.prediction === "unsupported"
            ? // Cozum yolu platforma gore farkli: Windows'ta PSReadLine
              // guncellemesi, mac'te eklentinin yuklenememesi. Yanlis
              // platformun tavsiyesini gostermek kullaniciyi bos yere
              // ugrastirir.
              t(
                isMac()
                  ? "status.predictionUnsupportedTitleMac"
                  : "status.predictionUnsupportedTitle",
              )
            : session.prediction === "off"
              ? t("status.predictionOffTitle")
              : t("status.predictionOnTitle", { view: session.prediction }),
      });
    }

    if (session?.pid != null) {
      entries.push({ kind: "info", label: t("status.fieldPid"), value: String(session.pid) });
    }
    // Bu ikisi TEK SATIR: "Kayıtlı komut | 8" aynı şeyi iki sütuna bölüyordu.
    if (historyCount !== null) {
      entries.push({
        kind: "info",
        label: tp("status.commands", historyCount, {
          n: historyCount.toLocaleString(localeTag(lang)),
        }),
      });
    }
    entries.push({ kind: "info", label: tp("status.tabs", totalTabs) });

    if (paths?.portable) {
      entries.push({
        kind: "info",
        label: t("status.portable"),
        value: shortenPath(paths.root, 2),
        title: t("status.portableTitle", { path: paths.root }),
      });
    }
    if (restored) {
      entries.push({
        kind: "info",
        label: t("status.restored"),
        title: t("status.restoredTitle"),
      });
    }
    return entries;
  };
}

/**
 * Bulunulan yolu kopyala — YOLUN SAĞINDA.
 *
 * BİLDİRİLEN İSTEK: "bulunduğum path'i kopyala butonu ekleyelim",
 * ardından "kopyala ikonu alttaki komut yaz altındaki path sağına
 * gelsin". İlk hâli komut şeridindeki dizin rozetinin yanındaydı;
 * istenen yer burası.
 *
 * Yolun KENDİSİ kopyalamıyor: tıklaması zaten klasörü Gezgin'de
 * açıyor ve bir öğenin iki işi olamaz. Ayrı ve her zaman görünür bir
 * düğme — imleçle belirmesi, bir kez keşfedilene kadar yok demek
 * olurdu (aynı karar `GitChanges` satır eylemlerinde de verildi).
 *
 * Ekranda kısaltılmış yol yazıyor (`…\Work\NTerminal`), kopyalanan
 * ise TAM yol: kopyalamanın tek anlamı başka bir yere yapıştırmak ve
 * kısaltılmış bir yol hiçbir yere yapıştırılamaz.
 *
 * `data-drop` YOK, yani yer daralsa da kaybolmuyor — çubuğun öteki
 * düğmeleri gibi (gerekçesi `StatusBar`daki öncelik listesinde). Yolun
 * kendisi sığmayıp düşse bile eylem duruyor: kopyalanan şey ekrandaki
 * ETİKET değil kabuğun çalışma dizini, o da düşmüyor.
 *
 * Başarısızlık SÖYLENİYOR. WebView2 pano yazmayı kullanıcı hareketine
 * bağlıyor ve reddedebiliyor ("Write permission denied" — canlı
 * uygulamada ölçüldü); sessiz bir başarısızlık düğmeyi bozuk değil
 * ÖLÜ gösterir, kullanıcı da ikinci kez basıp yine hiçbir şey
 * olmadığını görür.
 */
export function CopyPathButton({ path }: { path: string }) {
  const t = useT();
  return (
    <button
      type="button"
      className="status-btn copy-cwd"
      title={t("dirs.copyPath")}
      aria-label={t("dirs.copyPath")}
      onClick={() => {
        const store = useStore.getState();
        void navigator.clipboard
          ?.writeText(path)
          .then(() => store.toast(t("common.pathCopied"), "ok"))
          .catch(() => store.toast(t("common.clipboardFailed"), "err"));
      }}
    >
      <CopyIcon size={13} />
    </button>
  );
}

/**
 * Yeni sürüm bildirimi.
 *
 * Çubuğun geri kalanı okuma, bu bir EYLEM ve yalnızca yapılacak bir şey
 * varken çiziliyor — durum çubuğunun sadeleştirilmesiyle çelişmiyor:
 * kalıcı bir rozet değil, geçici bir haber. Görüldüğü an tıklanıp
 * kapatılabilir olması bu yüzden önemli.
 *
 * Tıklamak tarayıcıyı DEĞİL Ayarlar › Hakkında'yı açıyor: dış bağlantı
 * açmak kullanıcının kararı olmalı, küçük bir rozete kazara tıklamanın
 * sonucu değil. Sürüm notları da orada.
 */
export function UpdateButton() {
  const t = useT();
  const update = useStore((s) => s.update);
  if (!update) return null;
  return (
    <button
      className="status-btn update"
      title={t("update.availableTitle")}
      onClick={() =>
        useStore.getState().setUi({ settingsOpen: true, settingsSection: "about" })
      }
    >
      {"⬆ "}
      {t("update.available", { v: update.version })}
    </button>
  );
}

/**
 * Bildirimlerin hepsi. İSTEK: "şu anki yerinde fazla yer kaplıyor" —
 * gruplar şeridinde kendi satırı vardı; yer iki çizimden seçildi.
 */
export function NoticesButton() {
  const on = useStore((s) => s.settings.behavior.notifyClaudeDone);
  return (
    <button
      type="button"
      className="status-btn status-bell"
      title={noticesLabel(on)}
      aria-label={noticesLabel(on)}
      onClick={() => void useStore.getState().patchBehavior({ notifyClaudeDone: !on })}
    >
      <BellIcon off={!on} size={14} />
    </button>
  );
}

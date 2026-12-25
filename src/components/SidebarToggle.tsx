import { columnHidden } from "../lib/design";
import { useT } from "../lib/i18n";
import { useStore } from "../store/useStore";
import { SidebarIcon } from "./Icons";

/**
 * Kenar çubuğunu gizleyen / geri getiren düğme.
 *
 * İSTEK: "en sol üstte bulunan ikonun (gizli/göster) ilgili sayfa başlığının
 * yanında olmasını sağlayalım." Başlık çubuğundan ait olduğu bölüme taşındı ve
 * her durumda TEK yerde çiziliyor: çubuk açıkken onun başlığının solunda
 * (`GroupSidebar`, `ColumnPanel`, sekme ağacında `GroupRail`), gizliyken sekme
 * çubuğunun başında (`TabBar`). İki yer ekranda aynı nokta: kapatan kullanıcı
 * fareyi oynatmadan geri açabiliyor. Klasik ve Premium'da tam sayfa sekme
 * çubuğunu örtüyor, çubuğu örtmüyor: düğme o zaman sayfanın başlığında.
 *
 * Durum AYARDA (`Appearance.sidebarCollapsed`), geçici arayüz durumunda değil:
 * çubuğu kapatan kullanıcı uygulamayı yeniden açtığında da kapalı bekliyor.
 *
 * `on` sınıfı bilinçli olarak YOK: çubuk varsayılan olarak açık, sürekli
 * vurgulu bir düğme gürültü olurdu.
 */
export function SidebarToggle() {
  const t = useT();
  const hidden = useStore((s) => columnHidden(s.settings.appearance, s.ui.column));
  const label = t(hidden ? "app.sidebarShow" : "app.sidebarHide");
  return (
    <button
      type="button"
      className="icon-btn sidebar-toggle"
      title={label}
      aria-label={label}
      aria-pressed={!hidden}
      onClick={(e) => {
        // Kokpit'te grubun satırının içinde: tıklama grubu seçmesin.
        e.stopPropagation();
        const { patchAppearance, setUi, ui } = useStore.getState();
        // Düğmeye basılabiliyorsa sayfa çubuğu örtmüyor: açık kalsın.
        setUi({ column: "tabs", page: ui.page });
        void patchAppearance({ sidebarCollapsed: !hidden });
      }}
      // Aynı satırda çift tıklama grubu yeniden adlandırıyor.
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <SidebarIcon size={14} />
    </button>
  );
}

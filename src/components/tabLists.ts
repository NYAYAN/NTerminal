import { t } from "../lib/i18n";
import { tabLabel, tabSubtitle } from "../lib/labels";
import { useStore } from "../store/useStore";
import type { Group, Profile } from "../types";
import type { MenuEntry } from "./ContextMenu";

/**
 * Şeride sığmayan sekmelere ulaşmanın yolu; Sıkı'da başlıktaki sekme adının
 * menüsü.
 *
 * Listede GRUBUN TÜMÜ var, yalnızca gizli olanlar değil: "hangileri gizli"
 * kaydırma konumuna bağlı ve kullanıcı menüyü açtığında aradığı sekmenin o an
 * ekranın hangi kenarında olduğunu bilmiyor. Tam liste tek ve öngörülebilir bir
 * cevap veriyor; etkin olan işaretli.
 */
export function tabListMenu(group: Group): MenuEntry[] {
  return [
    { kind: "header", label: t("tab.allTabs") },
    ...group.tabs.map((tab) => ({
      kind: "check" as const,
      label: tabLabel(tab),
      // Ayırt edici satır ŞART: kabuk başlığı kullanıcı adı olduğu için sekiz
      // sekme de "nurullah.yayan" görünebiliyor. `tabSubtitle` çalışan komutu
      // ya da klasörü veriyor — kenar çubuğunun ikinci satırıyla aynı bilgi.
      hint: tabSubtitle(tab) || undefined,
      checked: tab.id === group.activeTabId,
      run: () => useStore.getState().setActiveTab(tab.id),
    })),
  ];
}

/** "+" düğmesinin yanındaki ok: yeni sekme, profili seçerek. */
export function profileMenu(profiles: Profile[]): MenuEntry[] {
  const store = useStore.getState;
  return [
    { kind: "header", label: t("menu.newTab") },
    ...profiles.map((profile) => ({
      kind: "item" as const,
      label: profile.name,
      hint: profile.unavailable ? t("common.missing") : undefined,
      run: () => {
        if (profile.unavailable) {
          store().toast(t("tab.profileUnavailable", { name: profile.name }), "err");
          return;
        }
        store().addTab({ profileId: profile.id });
      },
    })),
    { kind: "separator" },
    {
      kind: "item",
      label: t("menu.editProfiles"),
      // Bölüm ADLANDIRILIYOR: yalnızca `settingsOpen` açmak pencereyi "Genel"de
      // bırakıyordu, oysa öğenin sözü profilleri düzenlemek. Kullanıcı açılan
      // pencerede aradığını bulamayıp kenar çubuğunda arıyordu.
      run: () => store().setUi({ settingsOpen: true, settingsSection: "profiles" }),
    },
  ];
}

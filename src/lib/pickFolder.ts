import { open } from "@tauri-apps/plugin-dialog";

import type { Translate } from "./i18n";

/** İşletim sisteminin klasör seçicisi; vazgeçilirse null. */
export function pickFolder(t: Translate, current: string | null): Promise<string | null> {
  return open({
    directory: true,
    multiple: false,
    defaultPath: current ?? undefined,
    title: t("settings.pickFolder"),
  }).then((res) => (typeof res === "string" ? res : null));
}

/** Tek bir JSON dosyası; vazgeçilirse null. */
export function pickJson(title: string): Promise<string | null> {
  return open({ multiple: false, title, filters: [{ name: "JSON", extensions: ["json"] }] }).then(
    (res) => (typeof res === "string" ? res : null),
  );
}

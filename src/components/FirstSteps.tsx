import { baseName } from "../lib/format";
import { useT } from "../lib/i18n";
import { pickFolder } from "../lib/pickFolder";
import { useStore } from "../store/useStore";
import { FolderIcon } from "./Icons";

/**
 * Hiç proje eklenmemişken grup listesinin altında duran kutu: seçilen klasör bir
 * grup olup içinde bir sekmeyle açılıyor (ne zaman görüneceği `isFreshWorkspace`).
 */
export function FirstSteps() {
  const t = useT();
  const store = useStore.getState;

  const addFolder = async () => {
    const path = await pickFolder(t, null);
    if (!path) return;
    const id = store().addGroup(baseName(path));
    store().updateGroup(id, { defaultCwd: path });
    store().addTab({ groupId: id, cwd: path });
  };

  return (
    <section className="first-steps">
      <strong>{t("first.title")}</strong>
      <p>{t("first.what")}</p>
      <button
        type="button"
        className="primary"
        onClick={() => void addFolder().catch((err) => store().toast(String(err), "err"))}
      >
        <FolderIcon size={13} />
        {t("first.addFolder")}
      </button>
      <button
        type="button"
        className="link"
        onClick={() =>
          store().setUi({ settingsOpen: true, settingsSection: "backup", backupImport: true })
        }
      >
        {t("first.restore")}
      </button>
      <button
        type="button"
        className="link"
        onClick={() => store().setUi({ settingsOpen: true, settingsSection: "appearance" })}
      >
        {t("first.look")}
      </button>
    </section>
  );
}

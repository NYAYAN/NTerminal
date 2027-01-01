import { shortenPath } from "../lib/format";
import { useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import { shortUrl } from "../lib/serverLinks";
import { sessions, useStore } from "../store/useStore";
import { ContextChips, useWorkFolder } from "./ContextBar";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import { MoreIcon } from "./Icons";
import { CopyPathButton, NoticesButton, UpdateButton, useStatusEntries } from "./statusParts";

/**
 * Sıkı'nın tek durum satırı. Bağlam çubuğu, çalışan sunucu şeridi ve durum
 * çubuğu öbür tasarımlarda üç ayrı satır: klasör orada iki kez yazıyor. Burada
 * bir kez; solda bulunduğunuz yer, sağda okumalar ve zil.
 */
export function CompactStatus() {
  const t = useT();
  const groups = useStore((s) => s.groups);
  const activeGroupId = useStore((s) => s.activeGroupId);
  const group = groups.find((g) => g.id === activeGroupId);
  const tab = group?.tabs.find((item) => item.id === group.activeTabId) ?? group?.tabs[0];
  const { cwd, locked } = useWorkFolder();
  const statusEntries = useStatusEntries(tab);
  const menu = useContextMenu();

  const openMore = (event: React.MouseEvent<HTMLButtonElement>) => {
    const entries: MenuEntry[] = statusEntries();
    if (cwd) {
      entries.push(
        { kind: "separator" },
        {
          kind: "item",
          label: t("common.revealFolder"),
          hint: shortenPath(cwd, 2),
          run: () => void api.revealInExplorer(cwd).catch(() => {}),
        },
      );
    }
    const rect = event.currentTarget.getBoundingClientRect();
    menu.openAt(rect.left, rect.top - 4, entries);
  };

  return (
    <>
      <div className="statusbar">
        {cwd && (
          <ContextChips cwd={cwd} locked={locked}>
            <CopyPathButton path={cwd} />
          </ContextChips>
        )}
        {tab && <RunLink tabId={tab.id} />}
        <span className="spacer" />
        <UpdateButton />
        <button
          type="button"
          className="status-btn status-more"
          title={t("status.moreTitle")}
          aria-label={t("status.moreTitle")}
          onClick={openMore}
        >
          <MoreIcon size={13} />
        </button>
        <NoticesButton />
      </div>
      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
    </>
  );
}

/**
 * Çalışan komutun sunucu adresi (bkz. `RunningLinks`). Birden fazlaysa kalanı
 * "+n" listeliyor.
 */
function RunLink({ tabId }: { tabId: string }) {
  const t = useT();
  const running = useStore((s) => !!s.running[tabId]);
  // Yeniden çizim tetikleyicisi; değer oturumdan okunuyor.
  useStore((s) => s.runLinks[tabId]);
  const menu = useContextMenu();
  const [first, ...rest] = running ? (sessions.get(tabId)?.runUrls() ?? []) : [];
  if (!first) return null;
  const open = (url: string) => void api.openExternal(url).catch(() => {});
  // Satır dar kalınca sunucu adı gizleniyor, port duruyor.
  const label = shortUrl(first);
  const port = Math.max(0, label.search(/:\d/));

  return (
    <>
      <button type="button" className="status-btn run-link" title={first} onClick={() => open(first)}>
        <span className="tab-mark run" />
        <span>
          {port > 0 && <span className="run-host">{label.slice(0, port)}</span>}
          {label.slice(port)}
        </span>
      </button>
      {rest.length > 0 && (
        <button
          type="button"
          className="status-btn"
          title={t("runLinks.label")}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            menu.openAt(
              rect.left,
              rect.top - 4,
              rest.map((url) => ({ kind: "item", label: shortUrl(url), run: () => open(url) })),
            );
          }}
        >
          {`+${rest.length}`}
        </button>
      )}
      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
    </>
  );
}

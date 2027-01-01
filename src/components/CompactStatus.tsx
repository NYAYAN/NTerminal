import { useRef } from "react";

import { shortenPath } from "../lib/format";
import { useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import { shortUrl } from "../lib/serverLinks";
import { sessions, useStore } from "../store/useStore";
import { ContextChips, useWorkFolder } from "./ContextBar";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import { useWidth } from "./FullPage";
import { MoreIcon } from "./Icons";
import { CopyPathButton, NoticesButton, UpdateButton, useStatusEntries } from "./statusParts";

/** Bundan dar satırda Node, sunucunun adı ve klasörün başı yok: 48 rem, en az 670 px. */
const NARROW_REM = 48;
const NARROW_PX = 670;

/**
 * Sıkı'nın tek durum satırı. Bağlam çubuğu, çalışan sunucu şeridi ve durum
 * çubuğu öbür tasarımlarda üç ayrı satır: klasör orada iki kez yazıyor. Burada
 * bir kez; solda bulunduğunuz yer, sağda okumalar ve zil.
 *
 * Darlığı burası ölçüyor, kapsayıcı sorgusu değil: kapsayıcı, eski WebKit'te
 * (macOS 15'e kadar) içindeki sabit konumlu menüleri kendine göre yerleştiriyor.
 */
export function CompactStatus() {
  const t = useT();
  const groups = useStore((s) => s.groups);
  const activeGroupId = useStore((s) => s.activeGroupId);
  const group = groups.find((g) => g.id === activeGroupId);
  const tab = group?.tabs.find((item) => item.id === group.activeTabId) ?? group?.tabs[0];
  const { cwd, locked } = useWorkFolder();
  const statusEntries = useStatusEntries(tab);
  const node = useStore((s) => s.nodeEnv);
  const menu = useContextMenu();
  const bar = useRef<HTMLDivElement | null>(null);
  const width = useWidth(bar);
  const rem = useStore((s) => s.settings.appearance.uiFontSize);
  const narrow = width !== null && width <= Math.max(NARROW_PX, NARROW_REM * rem);

  const openMore = (event: React.MouseEvent<HTMLButtonElement>) => {
    const actions: MenuEntry[] = [];
    // Dar satırda düğmesi yok; sürüm seçiciyi başka açan da yok.
    if (narrow && node && node.installed.length > 0) {
      actions.push({
        kind: "item",
        label: t("node.version", { manager: node.manager }),
        hint: node.current ? `v${node.current}` : t("node.noneInUse"),
        run: () => useStore.getState().setUi({ nodePicker: true }),
      });
    }
    if (cwd) {
      actions.push({
        kind: "item",
        label: t("common.revealFolder"),
        hint: shortenPath(cwd, 2),
        run: () => void api.revealInExplorer(cwd).catch(() => {}),
      });
    }
    const entries = statusEntries();
    if (actions.length > 0) entries.push({ kind: "separator" }, ...actions);
    const rect = event.currentTarget.getBoundingClientRect();
    menu.openAt(rect.left, rect.top - 4, entries);
  };

  return (
    <>
      <div className="statusbar" ref={bar} data-narrow={narrow ? "" : undefined}>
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

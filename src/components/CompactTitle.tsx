import type { ReactNode } from "react";

import { useT } from "../lib/i18n";
import { prettyCombo } from "../lib/keys";
import { groupLabel, tabLabel } from "../lib/labels";
import { useJobsWaiting } from "../store/useJobs";
import { usePorts } from "../store/usePorts";
import { settingsCover, useStore } from "../store/useStore";
import { ContextMenu, useContextMenu } from "./ContextMenu";
import { BranchIcon, ClockIcon, JobsIcon, PortsIcon, SessionsIcon, StarIcon } from "./Icons";
import { RenameBox } from "./railParts";
import { tabListMenu } from "./tabLists";
import { tabMenu } from "./tabMenu";
import { usePanels } from "./usePanels";

/**
 * Sıkı'nın başlık çubuğuna eklenenler. Sekme şeridi yok; hangi sekmede
 * olduğunuz solda, bütün ekranların düğmeleri sağda. Öbür tasarımlarda bu
 * düğmeler rayın dibinde, grupların başlığında ve durum çubuğunda.
 */

/**
 * "grup › sekme". Tık grubun sekmelerini listeliyor, sağ tık sekmenin menüsü;
 * ad değiştirme kısayolu adı burada değiştiriyor. Boş kalan yer pencereyi
 * sürüklüyor. Tam sayfa açıkken boş: ekranda o sekme yok, sayfanın adı hemen
 * altta.
 */
export function TitleCrumb() {
  const page = useStore((s) => s.ui.page !== null || settingsCover(s));
  return page ? <div className="title-crumb" data-tauri-drag-region /> : <Crumb />;
}

function Crumb() {
  const t = useT();
  const groups = useStore((s) => s.groups);
  const activeGroupId = useStore((s) => s.activeGroupId);
  const renaming = useStore((s) => s.ui.renamingTabId);
  const setUi = useStore((s) => s.setUi);
  const group = groups.find((g) => g.id === activeGroupId);
  const menu = useContextMenu();
  const tab = group?.tabs.find((item) => item.id === group.activeTabId) ?? group?.tabs[0];

  return (
    <div className="title-crumb" data-tauri-drag-region>
      {group && tab && renaming === tab.id ? (
        <RenameBox
          key={tab.id}
          initial={tab.customTitle ?? tabLabel(tab)}
          placeholder={t("tab.namePlaceholder")}
          // Boş = özel adı kaldır; ad yine kabuktan ya da klasörden gelir.
          save={(name) => useStore.getState().updateTab(tab.id, { customTitle: name || null })}
          onDone={() => setUi({ renamingTabId: null })}
        />
      ) : (
        group && (
          <button
            type="button"
            className="crumb"
            title={t("tab.allTabs")}
            aria-haspopup="menu"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              menu.openAt(rect.left, rect.bottom + 4, tabListMenu(group));
            }}
            onContextMenu={(e) => {
              if (!tab) return;
              menu.open(
                e,
                tabMenu(group, tab, group.tabs.indexOf(tab), {
                  groups,
                  rename: () => setUi({ renamingTabId: tab.id }),
                  doubleClickRenames: false,
                }),
              );
            }}
          >
            <i className="group-sq" style={{ background: group.color ?? undefined }} />
            <span className="crumb-group">{groupLabel(group)}</span>
            {tab && (
              <>
                <span aria-hidden="true">›</span>
                <b>{tabLabel(tab)}</b>
              </>
            )}
          </button>
        )
      )}
      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
    </div>
  );
}

/** Yan panelin üç kipi, sonra tam sayfalar; açık olanın düğmesi basılı. */
export function TitleTools() {
  const t = useT();
  const page = useStore((s) => (settingsCover(s) ? null : s.ui.page));
  const keybindings = useStore((s) => s.settings.keybindings);
  const shared = usePorts((s) => !!s.lan?.open.length);
  const { waiting, label: jobsLabel } = useJobsWaiting();
  const { panelOn, togglePanel, boardOn } = usePanels();
  const { togglePage, toggleColumn } = useStore.getState();
  const key = (action: string) => prettyCombo(keybindings[action] ?? "");

  const tool = (label: string, on: boolean, icon: ReactNode, run: () => void, extra?: ReactNode) => (
    <button
      type="button"
      className={on ? "title-tool on" : "title-tool"}
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={run}
    >
      {icon}
      {extra}
    </button>
  );

  return (
    <div className="title-tools">
      {tool(t("app.changes"), panelOn("git"), <BranchIcon size={15} />, () => togglePanel("git"))}
      {tool(
        t("app.historyTitle", { keys: key("historyPanel") }),
        panelOn("history"),
        <ClockIcon size={15} />,
        () => togglePanel("history"),
      )}
      {tool(
        t("app.favoritesTitle", { keys: key("favorites") }),
        panelOn("favorites"),
        <StarIcon filled={false} size={15} />,
        () => togglePanel("favorites"),
      )}
      <span className="title-sep" />
      {tool(
        shared ? `${t("ports.title")} · ${t("ports.lanSome")}` : t("ports.title"),
        page === "ports",
        <PortsIcon size={15} />,
        () => togglePage("ports"),
        shared && <span className="lan-dot" />,
      )}
      {tool(t("board.title"), boardOn, <SessionsIcon size={15} />, () => toggleColumn("sessions"))}
      {tool(
        jobsLabel,
        page === "jobs",
        <JobsIcon size={15} />,
        () => togglePage("jobs"),
        waiting > 0 && <b className="jobs-badge">{waiting}</b>,
      )}
    </div>
  );
}

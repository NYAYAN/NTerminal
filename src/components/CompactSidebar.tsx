import { useCallback, useState } from "react";

import { useT } from "../lib/i18n";
import { prettyCombo } from "../lib/keys";
import { groupInitials, groupLabel, resolveProfile, tabLabel, tabTooltip } from "../lib/labels";
import { isFreshWorkspace, isLocked, nextCollapsedAll, visibleGroups } from "../lib/tabs";
import { useStore } from "../store/useStore";
import type { Group, TabState } from "../types";
import { AgentSessions } from "./AgentSessions";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import { dragWidth, SIDEBAR_WIDTH } from "./dragWidth";
import { FirstSteps } from "./FirstSteps";
import { GroupColorPicker } from "./GroupColorPicker";
import { groupMenu, treeMenu } from "./groupMenu";
import {
  BellIcon,
  ChevronIcon,
  ClaudeIcon,
  CloseIcon,
  CollapseAllIcon,
  ExpandAllIcon,
  LayersIcon,
  LockIcon,
  MoreIcon,
  PanesViewIcon,
  PlusIcon,
  StarIcon,
} from "./Icons";
import { RailPopover, RailRename, RailTabPort, useRailTip } from "./railParts";
import { SidebarToggle } from "./SidebarToggle";
import { profileMenu } from "./tabLists";
import { GroupMark, TabMarkIcon, useTabMark } from "./tabMarks";
import { tabMenu } from "./tabMenu";
import { useRailDrag } from "./useRailDrag";

/** Satırın yanında açık olan kutu: grubun adı ya da rengi, sekmenin adı. */
type TreeEdit = { kind: "group" | "color" | "tab"; id: string; anchor: HTMLElement } | null;

/**
 * Sıkı'nın kenar çubuğu: bütün gruplar ve sekmeleri TEK ağaçta, sekme başına bir
 * satır. Sekme şeridi yok; sekmeye özgü her şey (son komut, port, Claude, kilit)
 * o satırda. Kapatılınca yerinde grupların baş harfli dar rayı kalıyor.
 *
 * Gruba tık gruba geçiyor, oku açıp kapatıyor. Çift tık BİR ŞEY YAPMIYOR ve ad
 * sağ tıktan, satırın yanındaki kutuda değişiyor (gerekçeler `GroupRail`).
 */
export function CompactSidebar() {
  const t = useT();
  const groups = useStore((s) => s.groups);
  const activeGroupId = useStore((s) => s.activeGroupId);
  const collapsed = useStore((s) => s.settings.appearance.sidebarCollapsed);
  const width = useStore((s) => s.settings.appearance.sidebarWidth);
  const onlyFavorites = useStore((s) => s.settings.behavior.showOnlyFavoriteGroups);
  const panes = useStore((s) => s.settings.appearance.viewMode === "panes");
  // Açık dosya ağacı bu sütunun üstünde (bkz. `FilePanel`).
  const underFiles = useStore((s) => s.ui.treeOpen);
  const profiles = useStore((s) => s.settings.profiles);
  const keybindings = useStore((s) => s.settings.keybindings);
  const store = useStore.getState;
  const key = (action: string) => prettyCombo(keybindings[action] ?? "");

  const menu = useContextMenu();
  const { hideTip, tipProps, tipBox } = useRailTip();
  const [edit, setEdit] = useState<TreeEdit>(null);
  const closeEdit = useCallback(() => setEdit(null), []);

  const shown = visibleGroups(groups, onlyFavorites);
  const drag = useRailDrag(shown, collapsed ? ".nav-tile:not(.add)" : ".nav-group", hideTip);
  const favoriteCount = groups.filter((g) => g.favorite).length;
  const allCollapsed = groups.length > 0 && !nextCollapsedAll(groups);

  const newTab = (group: Group) =>
    group.ungrouped ? store().addLooseTab() : store().addTab({ groupId: group.id });

  /** Gruplanmamış kova bir grup değil: adı ve rengi yok, menüsünde yalnızca yeni sekme. */
  const entriesFor = (group: Group, anchor: HTMLElement): MenuEntry[] =>
    group.ungrouped
      ? [
          {
            kind: "item",
            label: t("menu.newTab"),
            hint: key("newTab"),
            run: () => void store().addLooseTab(),
          },
        ]
      : groupMenu(group, {
          groups,
          newTabHint: key("newTab"),
          rename: () => setEdit({ kind: "group", id: group.id, anchor }),
          changeColor: () => setEdit({ kind: "color", id: group.id, anchor }),
          doubleClickRenames: false,
          collapse: collapsed ? undefined : { allCollapsed },
        });

  const editGroup =
    edit && edit.kind !== "tab" ? groups.find((g) => g.id === edit.id) : undefined;
  const editTab =
    edit?.kind === "tab" ? groups.flatMap((g) => g.tabs).find((x) => x.id === edit.id) : undefined;

  const favoritesLabel = onlyFavorites
    ? t("group.showAll", { n: groups.length })
    : t("group.showFavoritesOnly", { n: favoriteCount });
  const favoritesButton = (
    <button
      type="button"
      className={onlyFavorites ? "icon-btn on" : "icon-btn"}
      title={favoritesLabel}
      aria-label={favoritesLabel}
      aria-pressed={onlyFavorites}
      onClick={() => void store().patchBehavior({ showOnlyFavoriteGroups: !onlyFavorites })}
    >
      <StarIcon filled={onlyFavorites} size={14} />
    </button>
  );
  const newGroupLabel = t("app.newGroupTitle", { keys: key("newGroup") });

  const popups = (
    <>
      {tipBox}
      {edit && editGroup && edit.kind === "group" && (
        <RailRename
          anchor={edit.anchor}
          initial={editGroup.name}
          placeholder={t("group.namePlaceholder")}
          // Boş ad yok sayılıyor: grup adsız kalmıyor.
          save={(name) => {
            if (name) store().updateGroup(editGroup.id, { name });
          }}
          onDone={closeEdit}
        />
      )}
      {edit && editTab && (
        <RailRename
          anchor={edit.anchor}
          initial={editTab.customTitle ?? tabLabel(editTab)}
          placeholder={t("tab.namePlaceholder")}
          // Boş = özel adı kaldır; ad yine kabuktan ya da klasörden gelir.
          save={(name) => store().updateTab(editTab.id, { customTitle: name || null })}
          onDone={closeEdit}
        />
      )}
      {edit && editGroup && edit.kind === "color" && (
        <RailPopover anchor={edit.anchor} label={t("group.changeColor")} onDismiss={closeEdit}>
          <GroupColorPicker
            color={editGroup.color}
            onChange={(color) => store().updateGroup(editGroup.id, { color })}
            onClose={closeEdit}
          />
        </RailPopover>
      )}
      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
    </>
  );

  if (collapsed) {
    return (
      <nav className="nav-rail" aria-label={t("group.heading")}>
        <SidebarToggle />
        {/* Süzgeç açıkken grupların neden eksik olduğu görünsün. */}
        {onlyFavorites && favoritesButton}
        <div className="nav-tiles" onScroll={hideTip} {...drag.list}>
          {shown.map((group, index) => (
            <button
              key={group.id}
              type="button"
              className={`nav-tile${group.id === activeGroupId ? " on" : ""}${
                drag.dragging(group.id) ? " dragging" : ""
              }`}
              style={{ ["--group-color" as string]: group.color ?? "transparent" }}
              aria-current={group.id === activeGroupId ? "true" : undefined}
              aria-label={groupLabel(group)}
              data-drop={drag.groupMark(index)}
              {...drag.group(group)}
              {...tipProps(groupLabel(group))}
              onClick={() => store().setActiveGroup(group.id)}
              onContextMenu={(e) => {
                hideTip();
                menu.open(e, entriesFor(group, e.currentTarget));
              }}
            >
              {group.ungrouped ? <LayersIcon size={14} /> : groupInitials(group)}
              <GroupMark group={group} />
            </button>
          ))}
          <button
            type="button"
            className="nav-tile add"
            aria-label={newGroupLabel}
            {...tipProps(newGroupLabel)}
            onClick={() => store().addGroup()}
          >
            <PlusIcon size={14} />
          </button>
        </div>
        {popups}
      </nav>
    );
  }

  return (
    <aside
      className={underFiles ? "sidebar nav-tree covered" : "sidebar nav-tree"}
      style={{ width }}
      aria-label={t("group.heading")}
      onContextMenu={(e) =>
        menu.open(
          e,
          treeMenu({ newTabHint: key("newTab"), newGroupHint: key("newGroup"), allCollapsed }),
        )
      }
    >
      <div className="sidebar-head">
        <SidebarToggle />
        <span className="sidebar-caption">{t("group.heading")}</span>
        <button
          type="button"
          className={panes ? "icon-btn on" : "icon-btn"}
          title={t(panes ? "view.tabsTitle" : "view.panesTitle", { keys: key("toggleViewMode") })}
          aria-label={t("term.toPanes")}
          aria-pressed={panes}
          onClick={() => void store().setViewMode(panes ? "tabs" : "panes")}
        >
          <PanesViewIcon size={14} />
        </button>
        {favoritesButton}
        <button
          type="button"
          className="icon-btn"
          title={t(allCollapsed ? "group.expandAll" : "group.collapseAll")}
          aria-label={t(allCollapsed ? "group.expandAll" : "group.collapseAll")}
          onClick={() => store().toggleAllCollapsed()}
        >
          {allCollapsed ? <ExpandAllIcon /> : <CollapseAllIcon />}
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("tab.newTabTitle", { keys: key("newTab") })}
          aria-label={t("menu.newTab")}
          onClick={() => store().addTab()}
        >
          <PlusIcon size={14} />
        </button>
        <button
          type="button"
          className="icon-btn narrow"
          title={t("tab.newWithProfile")}
          aria-label={t("tab.newWithProfile")}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            menu.openAt(rect.right - 8, rect.bottom + 4, profileMenu(profiles));
          }}
        >
          <ChevronIcon open size={11} />
        </button>
      </div>

      <div className="sidebar-scroll" {...drag.list}>
        {onlyFavorites && favoriteCount === 0 && <p className="hint">{t("group.noFavorites")}</p>}
        {shown.map((group, index) => (
          <div
            key={group.id}
            className={drag.dragging(group.id) ? "nav-group dragging" : "nav-group"}
            data-drop={drag.groupMark(index)}
          >
            <div
              className={`nav-row head${
                group.id === activeGroupId && (group.collapsed || group.tabs.length === 0)
                  ? " on"
                  : ""
              }`}
              data-into={drag.into(group) ? "" : undefined}
              {...drag.group(group)}
              onClick={() => store().setActiveGroup(group.id)}
              onContextMenu={(e) => menu.open(e, entriesFor(group, e.currentTarget))}
            >
              <button
                type="button"
                className="nav-caret"
                aria-expanded={!group.collapsed}
                aria-label={t(group.collapsed ? "group.expand" : "group.collapse")}
                onClick={(e) => {
                  e.stopPropagation();
                  store().updateGroup(group.id, { collapsed: !group.collapsed });
                }}
              >
                <ChevronIcon open={!group.collapsed} size={12} />
              </button>
              {!group.ungrouped && (
                <i className="group-sq" style={{ background: group.color ?? undefined }} />
              )}
              <button type="button" className="nav-name" title={groupLabel(group)}>
                {groupLabel(group)}
              </button>
              <span className="nav-end">
                {group.favorite && (
                  <span title={t("group.favoriteMark")}>
                    <StarIcon size={11} />
                  </span>
                )}
                {group.muted && (
                  <span title={t("notify.groupOff")}>
                    <BellIcon off size={12} />
                  </span>
                )}
                {group.collapsed && <GroupMark group={group} />}
                <span>{group.tabs.length}</span>
              </span>
              <span className="nav-acts">
                <button
                  type="button"
                  className="icon-btn"
                  title={t(group.ungrouped ? "menu.newTab" : "group.newTabHere")}
                  aria-label={t(group.ungrouped ? "menu.newTab" : "group.newTabHere")}
                  onClick={(e) => {
                    e.stopPropagation();
                    newTab(group);
                  }}
                >
                  <PlusIcon size={13} />
                </button>
                {!group.ungrouped && (
                  <button
                    type="button"
                    className="icon-btn"
                    title={t("group.menuTitle")}
                    aria-label={t("group.menuTitle")}
                    onClick={(e) =>
                      menu.open(e, entriesFor(group, e.currentTarget.closest<HTMLElement>(".nav-row")!))
                    }
                  >
                    <MoreIcon size={13} />
                  </button>
                )}
              </span>
            </div>
            {!group.collapsed &&
              group.tabs.map((tab, i) => (
                <TreeTab
                  key={tab.id}
                  tab={tab}
                  active={group.id === activeGroupId && group.activeTabId === tab.id}
                  className={`${drag.dragging(tab.id) ? " dragging" : ""}${
                    editTab === tab ? " editing" : ""
                  }`}
                  draggable={editTab !== tab}
                  {...drag.tab(group, tab, i)}
                  onContextMenu={(e) => {
                    const anchor = e.currentTarget;
                    menu.open(
                      e,
                      tabMenu(group, tab, i, {
                        groups,
                        rename: () => setEdit({ kind: "tab", id: tab.id, anchor }),
                        doubleClickRenames: false,
                      }),
                    );
                  }}
                />
              ))}
            {!group.collapsed && group.tabs.length === 0 && (
              <button
                type="button"
                className="nav-row leaf add"
                onClick={() => newTab(group)}
                {...drag.end(group)}
              >
                <PlusIcon size={12} />
                {t("group.addTab")}
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="nav-row head add"
          title={newGroupLabel}
          onClick={() => store().addGroup()}
        >
          <PlusIcon size={12} />
          {t("menu.newGroup")}
        </button>
        {isFreshWorkspace(groups) && <FirstSteps />}
      </div>

      <AgentSessions showGroup />
      <div
        className="sidebar-resize"
        onMouseDown={(e) =>
          dragWidth(e, SIDEBAR_WIDTH, (next) => void store().patchAppearance({ sidebarWidth: next }))
        }
      />
      {popups}
    </aside>
  );
}

/** Ağaçtaki sekme: işaret, ad, soluk ek yazı; sağda port, Claude, sessiz ve kilit. */
function TreeTab({
  tab,
  active,
  className,
  ...rest
}: { tab: TabState; active: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  const t = useT();
  const { mark, claude, note } = useTabMark(tab);
  const running = useStore((s) => !!s.running[tab.id]);
  const profile = useStore((s) =>
    resolveProfile(s.settings.profiles, tab.profileId, s.settings.defaultProfileId),
  );
  const lockKeys = useStore((s) => s.settings.keybindings.toggleLock ?? "");
  const store = useStore.getState;
  const locked = isLocked(tab);

  return (
    <div
      className={`nav-row leaf${active ? " on" : ""}${mark === "off" ? " off" : ""}${className}`}
      aria-current={active ? "true" : undefined}
      title={tabTooltip(tab, profile, false)}
      {...rest}
      onClick={() => store().setActiveTab(tab.id)}
      onAuxClick={(e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        if (!locked) void store().closeTab(tab.id);
      }}
    >
      <TabMarkIcon mark={mark} />
      <span className="nav-text">
        <span className="nav-name">{tabLabel(tab)}</span>
        <span className={claude ? "nav-note" : "nav-note mono"}>{note}</span>
      </span>
      <span className="nav-end">
        {running && <RailTabPort tab={tab} />}
        {claude && (
          <span title={t("tab.claudeRunningTitle")}>
            <ClaudeIcon size={13} />
          </span>
        )}
        {tab.muted && (
          <span title={t("notify.tabOff")}>
            <BellIcon off size={12} />
          </span>
        )}
        {locked && (
          <span title={t("tab.lockedTitle", { keys: prettyCombo(lockKeys) })}>
            <LockIcon size={12} />
          </span>
        )}
      </span>
      {!locked && (
        <span className="nav-acts">
          <button
            type="button"
            className="icon-btn"
            title={t("menu.closeTab")}
            aria-label={t("menu.closeTab")}
            onClick={(e) => {
              e.stopPropagation();
              void store().closeTab(tab.id);
            }}
          >
            <CloseIcon size={12} />
          </button>
        </span>
      )}
    </div>
  );
}

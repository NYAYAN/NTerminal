import { useCallback, useEffect, useRef, useState } from "react";

import { railTree } from "../lib/design";
import { useT } from "../lib/i18n";
import { prettyCombo } from "../lib/keys";
import { groupInitials, resolveProfile, runsClaude, tabLabel, tabTooltip } from "../lib/labels";
import { isLocked, visibleGroups } from "../lib/tabs";
import { readableAccent } from "../lib/themes";
import { useAgents } from "../store/useAgents";
import { useJobsWaiting } from "../store/useJobs";
import { usePorts } from "../store/usePorts";
import { sessions, useStore } from "../store/useStore";
import type { Group, TabState } from "../types";
import { AgentSessions } from "./AgentSessions";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import { GroupColorPicker } from "./GroupColorPicker";
import { groupMenu } from "./groupMenu";
import {
  ArrowIcon,
  BellIcon,
  BranchIcon,
  ChevronIcon,
  ClaudeIcon,
  SessionsIcon,
  CloseIcon,
  GearIcon,
  JobsIcon,
  LayersIcon,
  PlusIcon,
  PortsIcon,
  StarIcon,
  TreeIcon,
} from "./Icons";
import { RailPopover, RailRename, RailTabPort, useRailTip } from "./railParts";
import { SidebarToggle } from "./SidebarToggle";
import { tabMenu } from "./tabMenu";
import { usePanels } from "./usePanels";
import { useRailDrag } from "./useRailDrag";

/**
 * Rayın yanında açık olan kutu: grubun adı ya da rengi, ağaçtaki sekmenin
 * adı. `id` grubun ya da sekmenin kimliği.
 */
type RailEdit = { kind: "rename" | "color" | "renameTab"; id: string; anchor: HTMLElement } | null;

/**
 * Geniş rayın inebileceği ve çıkabileceği genişlik (px); `kokpit.css` ile aynı.
 * Alt sınırda dipteki araçlar hâlâ yan yana, üst sınır kenar çubuğununki.
 */
const MIN_WIDTH = 200;
const MAX_WIDTH = 480;

/**
 * Kokpit yerleşiminin grup rayı: her grup bir düğme, baş harfleri ve rengiyle.
 *
 * Kokpit'te kenar çubuğu (`GroupSidebar`) yalnızca ETKİN grubun sekmelerini
 * gösteriyor; gruplar arası geçiş buradan.
 *
 * Favori süzgeci (`showOnlyFavoriteGroups`, Premium ve Klasik'teki ayarın
 * aynısı) rayın kendi düğmesiyle: geniş rayın başlığında, ağaç düğmesinin
 * SOLUNDA bir yıldız. İSTEK: "Favoriye ekli grupları listelemek istediğimde
 * listeleme yapamıyorum." Süzgeç dar rayda da geçerli; orada açıkken
 * başlığın yerinde yalnızca basılı yıldız duruyor — grupların neden eksik
 * olduğu görünsün ve tek tıkla geri gelsin. Geniş rayda favori grupların
 * adının yanında yıldız var: süzgecin neyi bırakacağı önceden görünüyor.
 *
 * Alt kısımda yan panelin üç kipi (geçmiş, favoriler, değişiklikler) ve Ayarlar:
 * Kokpit'te panel terminalin yanında sabit bir sütun ve bu düğmeler onu açıp
 * kapatıyor. Davranış durum çubuğundaki düğmelerle aynı: aynı kip açıksa
 * kapatıyor, başka kip açıksa ona geçiyor.
 *
 * ## Sağ tık
 *
 * İSTEK: "solda gruplar yer alıyor, sağ tıklama ile işlemler yapabilmeliyim".
 * Karoda kenar çubuğundaki grup satırının menüsü açılıyor (liste ortak, bkz.
 * `groupMenu`). Ad ve renk karonun YANINDAKİ küçük kutuda değişiyor: grup
 * değişmiyor ve sekme sütunu kapalıyken de çalışıyor. Gruplanmamış kovanın
 * menüsünde yalnızca "Yeni sekme" var — kova bir grup değil, adı ve rengi yok.
 *
 * Çift tık BİR ŞEY YAPMIYOR. İSTEK: "çift tık yaptığımda grubun adını
 * değiştirme geliyor, gelmesin." Karo bir geçiş düğmesi; hızlı iki tık grubu
 * değiştirmekten başka bir şey yapmamalı. Ad değiştirmenin yolu menü.
 *
 * ## Sürükle-bırak
 *
 * İSTEK: "kokpit yapısında projeleri sürükle bırak ile yer değiştirmek
 * önemli". Karolar sürüklenerek sıralanıyor. Bırakma yeri imlecin karoların
 * ORTALARINA göre yerinden çıkıyor; karonun üstü de aradaki boşluk da aynı
 * yeri veriyor — çizgi boşluğa çiziliyor, bırakmak da orada olabilmeli.
 * Gruplanmamış kova sürüklenmiyor ve hep en üstte kalıyor (bkz.
 * `moveGroupTo`).
 *
 * ## İpucu ve geniş ray
 *
 * İSTEK: "grubun adı tooltip olarak geliyor ama geç görünüyor, hemen görünmesi
 * iyi olacaktır." Tarayıcının `title` ipucu ancak bir saniye kadar sonra
 * çıkıyor ve gecikmesi değiştirilemiyor; karolar yalnızca baş harf gösterdiği
 * için ad bilgisinin TEK kaynağı oydu. Ray kendi ipucunu üzerine gelir gelmez
 * çiziyor; yerel `title` bu yüzden yok (ikisi üst üste çıkardı), adı ekran
 * okuyucuya `aria-label` söylüyor.
 *
 * İSTEK: "bu grubu genişlet daralt da yapabilir miyiz? (bu sayede grup
 * isimlerini tam görme de olmuş olur)". Rayın dibindeki düğme rayı genişletip
 * adları karonun yanına yazıyor; durum ayarda (`railExpanded`), yeniden
 * açılışta da öyle. Genişken ipucu yok: ad zaten yazılı.
 *
 * İSTEK: "grup sekmesini uzatabilmeliyim, sağa sola kaydırmak istiyorum."
 * Geniş rayın sağ kenarı sürükleniyor (`railWidth`); düzeneği kenar
 * çubuğununkiyle aynı. Dar rayda tutamak yok: genişliği karo kadar.
 *
 * ## Sekme ağacı
 *
 * İSTEK: "genişlet dersem o zaman bir buton çıksın, bu buton ile sekmeleri
 * grupta göster diyeyim" ve "kişi başka grupları açık yaptıysa açık
 * kalmalı". Geniş rayın başlığında "Gruplar" ve yanında YALNIZCA SİMGE olan
 * bir düğme (İSTEK: "yazı çok yer kaplıyor, tooltip olarak gösterirsin");
 * basınca sekmeler grupların altına diziliyor ve kart sütunu çizilmiyor —
 * aynı sekmeleri iki kez göstermezdi (`railTree`, ayarı `railTabs`).
 *
 * Ağaçta her grup kendi renginde bir kart: karo kartın başlığı, sekmeler
 * içinde; etkin grubun halkası karoda değil kartta (biçim `kokpit.css`).
 *
 * Her grup kendi okuyla açılıp kapanıyor; durum grubun kendisinde
 * (`collapsed`). Etkin grup değişince hiçbir grup kendiliğinden kapanmıyor,
 * yeniden açılışta da aynı. Premium ve Klasik'in kenar çubuğu aynı alanı
 * kullanıyor: orada daraltılan grup burada da kapalı.
 *
 * Sekme satırı kartın işini görüyor: tıklamak sekmeye geçiyor, sağ tık kartın
 * menüsü (`tabMenu`), orta tık kapatıyor, sürükleyince sıra ya da grup
 * değişiyor — bir grubun karosuna ya da "Sekme ekle" satırına bırakılan sekme
 * o grubun sonuna gidiyor. Çift tık karodaki gerekçeyle bir şey yapmıyor; ad
 * sağ tıktan, satırın yanındaki kutuda. Satırın ipucu tarayıcınınki: ad
 * satırda yazılı, ipucu yalnızca ek bilgi (profil, klasör, son komut) ve
 * listede gezinirken anında açılan kutular göz yorardı.
 */
export function GroupRail() {
  const t = useT();
  const groups = useStore((s) => s.groups);
  const activeGroupId = useStore((s) => s.activeGroupId);
  const running = useStore((s) => s.running);
  const exited = useStore((s) => s.exited);
  const profiles = useStore((s) => s.settings.profiles);
  const defaultProfileId = useStore((s) => s.settings.defaultProfileId);
  const themeId = useStore((s) => s.settings.appearance.theme);
  const expanded = useStore((s) => s.settings.appearance.railExpanded);
  const width = useStore((s) => s.settings.appearance.railWidth);
  const tree = useStore((s) => railTree(s.settings.appearance));
  const onlyFavorites = useStore((s) => s.settings.behavior.showOnlyFavoriteGroups);
  const keybindings = useStore((s) => s.settings.keybindings);
  const column = useStore((s) => s.ui.column);
  const page = useStore((s) => s.ui.page);
  const shared = usePorts((s) => !!s.lan?.open.length);
  const { waiting: jobsWaiting, label: jobsLabel } = useJobsWaiting();
  const setUi = useStore((s) => s.setUi);
  const store = useStore.getState;
  const key = (action: string) => prettyCombo(keybindings[action] ?? "");

  const menu = useContextMenu();
  const [edit, setEdit] = useState<RailEdit>(null);
  const closeEdit = useCallback(() => setEdit(null), []);
  const { hideTip, tipProps, tipBox } = useRailTip();
  const { panelOn, togglePanel, boardOn } = usePanels();
  const navRef = useRef<HTMLElement | null>(null);
  const resize = useRef<{ startX: number; startWidth: number; moved: boolean } | null>(null);

  /*
   * Genişlik sürükleyerek ayarlanıyor: sürerken DOM'a, bırakınca ayara (her
   * karede ayara yazmak her karede diske yazmak olurdu).
   *
   * Bırakınca ÇİZİLEN genişlik yazılıyor, istenen değil: CSS dar pencerede rayı
   * daha da kısıyor ve ayarda kalan büyük değer pencere büyüyünce beklenmedik
   * bir ray açardı. Sürüklemeden basıp bırakmak ise hiçbir şey yazmıyor —
   * yoksa dar pencerede tutamağa bir tık, seçilmiş genişliği silerdi.
   */
  useEffect(() => {
    const move = (event: MouseEvent) => {
      const drag = resize.current;
      const nav = navRef.current;
      if (!drag || !nav) return;
      const next = Math.min(
        MAX_WIDTH,
        Math.max(MIN_WIDTH, Math.round(drag.startWidth + event.clientX - drag.startX)),
      );
      drag.moved = true;
      nav.style.width = `${next}px`;
    };
    const up = () => {
      const drag = resize.current;
      const nav = navRef.current;
      resize.current = null;
      if (!drag?.moved || !nav) return;
      const final = drawnWidth(nav) || parseInt(nav.style.width, 10);
      nav.style.width = `${final}px`;
      if (final !== width) void useStore.getState().patchAppearance({ railWidth: final });
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, [width]);

  // Rayda görünen gruplar. Sıralama göstergeleri bu listenin sırasında;
  // depoya giden yer `fullIndex` ile bütün listeye çevriliyor.
  const shown = visibleGroups(groups, onlyFavorites);
  const favoriteCount = groups.filter((g) => g.favorite).length;

  // Ağaçta grup karosuyla ve sekmeleriyle TEK parça: ortası bütününün ortası.
  const drag = useRailDrag(shown, tree ? ".grail-node" : ".grail-item", hideTip);

  const tileMenu = (group: Group, tile: HTMLElement): MenuEntry[] =>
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
          rename: () => setEdit({ kind: "rename", id: group.id, anchor: tile }),
          changeColor: () => setEdit({ kind: "color", id: group.id, anchor: tile }),
          doubleClickRenames: false,
        });

  const editGroup =
    edit && edit.kind !== "renameTab" ? groups.find((g) => g.id === edit.id) : undefined;
  const editTab =
    edit?.kind === "renameTab"
      ? groups.flatMap((g) => g.tabs).find((x) => x.id === edit.id)
      : undefined;
  const editingTab = (tab: TabState) => edit?.kind === "renameTab" && edit.id === tab.id;

  const newGroupLabel = t("app.newGroupTitle", { keys: key("newGroup") });
  const portsLabel = shared ? `${t("ports.title")} · ${t("ports.lanSome")}` : t("ports.title");
  const favoritesLabel = t("app.favoritesTitle", { keys: key("favorites") });
  const settingsLabel = t("app.settingsTitle", { keys: key("settings") });
  const toggleLabel = t(expanded ? "rail.hideNames" : "rail.showNames");
  const treeLabel = t(tree ? "rail.hideTabs" : "rail.showTabs");
  const favoriteGroupsLabel = onlyFavorites
    ? t("group.showAll", { n: groups.length })
    : t("group.showFavoritesOnly", { n: favoriteCount });

  /** Favori süzgecinin düğmesi: geniş rayın başlığında, dar rayda süzgeç açıkken. */
  const favoritesButton = (
    <button
      type="button"
      className={onlyFavorites ? "grail-tool grail-favorites on" : "grail-tool grail-favorites"}
      aria-pressed={onlyFavorites}
      aria-label={favoriteGroupsLabel}
      {...tipProps(favoriteGroupsLabel)}
      onClick={() => {
        hideTip();
        void store().patchBehavior({ showOnlyFavoriteGroups: !onlyFavorites });
      }}
    >
      <StarIcon filled={onlyFavorites} size={14} />
    </button>
  );

  /** Ağaçta bir grubun sekmeleri ve dipte "Sekme ekle". */
  const tabList = (group: Group) => (
    <div className="grail-tabs">
      {group.tabs.map((tab, tabIndex) => {
        const active = !page && group.id === activeGroupId && group.activeTabId === tab.id;
        const profile = resolveProfile(profiles, tab.profileId, defaultProfileId);
        return (
          <div
            key={tab.id}
            className={`grail-tab${active ? " on" : ""}${drag.dragging(tab.id) ? " dragging" : ""}${
              editingTab(tab) ? " editing" : ""
            }`}
            aria-current={active ? "true" : undefined}
            title={tabTooltip(tab, profile, false)}
            draggable={!editingTab(tab)}
            {...drag.tab(group, tab, tabIndex)}
            onClick={() => store().setActiveTab(tab.id)}
            onContextMenu={(e) => {
              hideTip();
              const row = e.currentTarget;
              menu.open(
                e,
                tabMenu(group, tab, tabIndex, {
                  groups,
                  rename: () => setEdit({ kind: "renameTab", id: tab.id, anchor: row }),
                  doubleClickRenames: false,
                }),
              );
            }}
            onAuxClick={(e) => {
              if (e.button !== 1) return;
              e.preventDefault();
              if (!isLocked(tab)) void store().closeTab(tab.id);
            }}
          >
            <RailTabState tab={tab} running={!!running[tab.id]} exited={!!exited[tab.id]} />
            <span className="grail-tab-name">{tabLabel(tab)}</span>
            {running[tab.id] && <RailTabPort tab={tab} />}
            {tab.muted && (
              <span className="muted-mark" title={t("notify.tabOff")}>
                <BellIcon off size={11} />
              </span>
            )}
            {isLocked(tab) ? (
              <span className="grail-tab-lock" title={t("tab.lockedTitle", { keys: key("toggleLock") })}>
                🔒
              </span>
            ) : (
              <button
                type="button"
                className="grail-tab-close"
                aria-label={t("menu.closeTab")}
                onClick={(e) => {
                  e.stopPropagation();
                  void store().closeTab(tab.id);
                }}
              >
                <CloseIcon size={11} />
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="grail-tab-add"
        onClick={() => {
          if (group.ungrouped) store().addLooseTab();
          else store().addTab({ groupId: group.id });
        }}
        {...drag.end(group)}
      >
        <PlusIcon size={11} />
        <span>{t("group.addTab")}</span>
      </button>
    </div>
  );

  return (
    <nav
      ref={navRef}
      className={expanded ? "grail expanded" : "grail"}
      style={expanded ? { width } : undefined}
      aria-label={t("group.heading")}
    >
      {expanded && (
        <div className="grail-head">
          {/* Ağaç sekme sütununun yerinde: onu gizleyen düğme de burada. Panel
              açıkken ya da ağaç gizliyken düğme öteki yerinde. */}
          {tree && column === "tabs" && <SidebarToggle />}
          <span className="grail-caption">{t("group.heading")}</span>
          <span className="grail-head-actions">
            {favoritesButton}
            <button
              type="button"
              className={tree ? "grail-tool on" : "grail-tool"}
              aria-pressed={tree}
              aria-label={treeLabel}
              {...tipProps(treeLabel)}
              onClick={() => {
                hideTip();
                // Sekme listesi kapatılmışsa (bkz. `railTree`)
                // düğme onu da açıyor: basınca sekmeler görünmeli.
                void store().patchAppearance(
                  tree ? { railTabs: false } : { railTabs: true, sidebarCollapsed: false },
                );
              }}
            >
              <TreeIcon size={15} />
            </button>
          </span>
        </div>
      )}
      {!expanded && onlyFavorites && <div className="grail-head">{favoritesButton}</div>}
      {expanded && onlyFavorites && favoriteCount === 0 && (
        <p className="grail-empty">{t("group.noFavorites")}</p>
      )}

      <div
        className="grail-groups"
        // Liste kayınca ipucu yerinde kalırdı; karosuyla birlikte gitmeli.
        onScroll={hideTip}
        {...drag.list}
      >
        {shown.map((group, index) => {
          // Tam sayfa açıkken vurgu onun düğmesinde: iki yer birden "buradasın" demesin.
          const active = !page && group.id === activeGroupId;
          const busy = group.tabs.some((tab) => running[tab.id]);
          const name = group.ungrouped ? t("group.ungrouped") : group.name;
          // Baş harfler grup renginde; koyu bir grup rengi koyu temada metin
          // olarak okunmuyordu (gerekçe `readableAccent` içinde).
          const ink = readableAccent(group.color, themeId);
          // Ağaçta karonun değil grubun bütününün (karo + sekmeler) üstünde.
          const drop = drag.groupMark(index);
          const colors = {
            ["--group-color" as string]: group.color ?? "var(--accent)",
            ["--group-ink" as string]: ink ?? "var(--accent)",
          };
          const tile = (
            <button
              key={group.id}
              type="button"
              className={`grail-item${active ? " on" : ""}${
                !tree && drag.dragging(group.id) ? " dragging" : ""
              }${editGroup?.id === group.id ? " editing" : ""}`}
              aria-current={active ? "true" : undefined}
              aria-label={name}
              style={colors}
              data-drop={tree ? undefined : drop}
              data-into={tree && drag.into(group) ? "" : undefined}
              {...drag.group(group)}
              {...tipProps(name, !expanded)}
              onClick={() => {
                store().setActiveGroup(group.id);
                // Panel sekme kartlarının yerinde duruyor: gruba basan sekmelerini
                // istiyor. Ağaçta sekmeler zaten rayda, panel kalıyor.
                if (!tree) setUi({ column: "tabs" });
              }}
              onContextMenu={(e) => {
                hideTip();
                menu.open(e, tileMenu(group, e.currentTarget));
              }}
            >
              <span className="grail-initials">
                {group.ungrouped ? <LayersIcon size={15} /> : groupInitials(group)}
              </span>
              {expanded && <span className="grail-name">{name}</span>}
              {expanded && group.favorite && (
                <span className="grail-fav" title={t("group.favoriteMark")}>
                  <StarIcon size={11} />
                </span>
              )}
              {group.muted && (
                <span className="muted-mark" title={t("notify.groupOff")}>
                  <BellIcon off size={11} />
                </span>
              )}
              {tree && group.collapsed && <span className="grail-count">{group.tabs.length}</span>}
              {busy && <span className="grail-busy" title={t("group.busy")} />}
            </button>
          );
          if (!tree) return tile;
          // Ağaçta grup bir KART: karo başlığı, sekmeler içinde. Zemini ve
          // etkin grubun halkası kartta, renkleri bu yüzden kartta da.
          return (
            <div
              key={group.id}
              className={`grail-node${active ? " on" : ""}${drag.dragging(group.id) ? " dragging" : ""}`}
              style={colors}
              data-drop={drop}
            >
              {tile}
              {/* Karonun kardeşi, içinde değil: düğme içinde düğme olmuyor. */}
              <button
                type="button"
                className="grail-caret"
                aria-expanded={!group.collapsed}
                aria-label={t(group.collapsed ? "group.expand" : "group.collapse")}
                onClick={() => store().updateGroup(group.id, { collapsed: !group.collapsed })}
              >
                <ChevronIcon open={!group.collapsed} size={12} />
              </button>
              {!group.collapsed && tabList(group)}
            </div>
          );
        })}
        <button
          type="button"
          className="grail-add"
          aria-label={newGroupLabel}
          {...tipProps(newGroupLabel, !expanded)}
          onClick={() => store().addGroup()}
        >
          <PlusIcon size={14} />
          {expanded && <span className="grail-name">{t("menu.newGroup")}</span>}
        </button>
      </div>

      {/* Sekme ağacı açıkken kenar çubuğu çizilmiyor; bölüm sekmelerle birlikte
          buraya geliyor. */}
      {tree && <AgentSessions showGroup />}

      <div className="grail-tools">
        {/* İSTEK: "tüm sessionlar üstünde bir icon daha olsun". */}
        <button
          type="button"
          className={page === "ports" ? "grail-tool on" : "grail-tool"}
          aria-pressed={page === "ports"}
          aria-label={portsLabel}
          {...tipProps(portsLabel)}
          onClick={() => store().togglePage("ports")}
        >
          <PortsIcon size={15} />
          {shared && <span className="lan-dot" />}
        </button>
        <button
          type="button"
          className={page === "jobs" ? "grail-tool on" : "grail-tool"}
          aria-pressed={page === "jobs"}
          aria-label={jobsLabel}
          {...tipProps(jobsLabel)}
          onClick={() => store().togglePage("jobs")}
        >
          <JobsIcon size={15} />
          {jobsWaiting > 0 && <b className="jobs-badge">{jobsWaiting}</b>}
        </button>
        {/* İSTEK: "komut geçmişi iconu kaldır, yerine Tüm Sessionlar burada da
            olsun". Geçmiş sağ panelin sekmesinde ve kısayolunda. */}
        <button
          type="button"
          className={boardOn ? "grail-tool on" : "grail-tool"}
          aria-pressed={boardOn}
          aria-label={t("board.title")}
          {...tipProps(t("board.title"))}
          onClick={() => store().toggleColumn("sessions")}
        >
          <SessionsIcon size={15} />
        </button>
        <button
          type="button"
          className={panelOn("favorites") ? "grail-tool on" : "grail-tool"}
          aria-pressed={panelOn("favorites")}
          aria-label={favoritesLabel}
          {...tipProps(favoritesLabel)}
          onClick={() => togglePanel("favorites")}
        >
          <StarIcon filled={false} size={15} />
        </button>
        <button
          type="button"
          className={panelOn("git") ? "grail-tool on" : "grail-tool"}
          aria-pressed={panelOn("git")}
          aria-label={t("app.changes")}
          {...tipProps(t("app.changes"))}
          onClick={() => togglePanel("git")}
        >
          <BranchIcon size={15} />
        </button>
        <button
          type="button"
          className="grail-tool"
          aria-label={settingsLabel}
          {...tipProps(settingsLabel)}
          onClick={() => setUi({ settingsOpen: true })}
        >
          <GearIcon size={15} />
        </button>
        <button
          type="button"
          className="grail-tool grail-toggle"
          aria-pressed={expanded}
          aria-label={toggleLabel}
          {...tipProps(toggleLabel)}
          onClick={() => {
            hideTip();
            void store().patchAppearance({ railExpanded: !expanded });
          }}
        >
          <ArrowIcon dir="right" size={15} />
        </button>
      </div>

      {/* Tutamak SAĞ kenarda: ray solda, genişleyen kenar o. */}
      {expanded && (
        <div
          className="grail-resize"
          onMouseDown={(e) => {
            const nav = navRef.current;
            if (e.button !== 0 || !nav) return;
            resize.current = {
              startX: e.clientX,
              startWidth: drawnWidth(nav) || width,
              moved: false,
            };
            e.preventDefault();
          }}
        />
      )}

      {tipBox}
      {edit && editGroup && edit.kind === "rename" && (
        <RailRename
          anchor={edit.anchor}
          initial={editGroup.name}
          placeholder={t("group.namePlaceholder")}
          // Boş ad yok sayılıyor, kenar çubuğundaki gibi: grup adsız kalmıyor.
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
    </nav>
  );
}

/** Rayın ekrandaki genişliği (px, tam sayı); yerleşim yoksa 0. */
function drawnWidth(nav: HTMLElement): number {
  return Math.round(nav.getBoundingClientRect().width);
}

/**
 * Ağaçtaki sekmenin durumu, satırın başında: Claude Code, çalışan komut,
 * kapanmış kabuk ya da henüz açılmamış sekme — kartın göstergeleriyle aynı.
 */
function RailTabState({ tab, running, exited }: { tab: TabState; running: boolean; exited: boolean }) {
  const t = useT();
  const run = useAgents((s) => s.runs[tab.id]);
  if (runsClaude(tab, running, run)) {
    return (
      <span className="grail-tab-claude" title={t("tab.claudeRunningTitle")}>
        <ClaudeIcon size={12} />
      </span>
    );
  }
  if (running) return <span className="tab-dot busy" />;
  if (exited) return <span className="tab-dot dead" />;
  if (sessions.get(tab.id)?.pid == null) {
    return <span className="tab-row-idle" title={t("tab.notStarted")} />;
  }
  return <span className="tab-dot grail-tab-dot" />;
}

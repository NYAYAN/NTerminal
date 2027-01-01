import { useEffect, useMemo, useRef, useState } from "react";

import { aliasProblem } from "../lib/aliases";
import { copyText, provideRowCopy } from "../lib/clipboard";
import { formatWhen, fuzzyScore, shortenPath } from "../lib/format";
import { t as translate, tp, tSplit, useT } from "../lib/i18n";
import { folderNames, sectionsOf } from "../lib/favoriteGroups";
import { matchCombo, prettyCombo } from "../lib/keys";
import { groupLabel } from "../lib/labels";
import { useStore } from "../store/useStore";
import type { Favorite } from "../types";
import { api } from "../lib/ipc";
import { ContextMenu, useContextMenu, type MenuEntry } from "./ContextMenu";
import {
  ChevronIcon,
  CollapseAllIcon,
  ExpandAllIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
} from "./Icons";
import { PanelHead } from "./PanelHead";
import { useCompact } from "./useCompact";

interface DraftForm {
  id: string | null;
  command: string;
  label: string;
  note: string;
  cwd: string;
  groupId: string;
  /** Favorinin klasörü; boş = gruplanmamış. */
  folder: string;
  /** Komut kutusundaki kısaltma; boş = yok. */
  alias: string;
}

const EMPTY: DraftForm = {
  id: null,
  command: "",
  label: "",
  note: "",
  cwd: "",
  groupId: "",
  folder: "",
  alias: "",
};

function toDraft(favorite: Favorite): DraftForm {
  return {
    id: favorite.id,
    command: favorite.command,
    label: favorite.label ?? "",
    note: favorite.note ?? "",
    cwd: favorite.cwd ?? "",
    groupId: favorite.groupId ?? "",
    folder: favorite.folder ?? "",
    alias: favorite.alias ?? "",
  };
}

/**
 * Formda kullanıcının YAZDIKLARI: açıldığı hâlden farklı ve boş olmayan
 * alanlar (komut hariç). "Mevcut favoriyi düzenle" bunları var olan kaydın
 * üstüne taşıyor.
 *
 * Ölçüt "dolu" değil "açıldığından farklı", çünkü yeni favori formu etkin
 * sekmenin klasörünü HAZIR getiriyor. O klasör kullanıcının yazdığı bir şey
 * değil; taşınsaydı var olan favori sessizce o sekmenin klasörüne bağlanırdı
 * (listeden çalıştırmak önce oraya geçiyor). Boşaltılan alan da taşınmıyor:
 * yeni formda boş bırakmak "gerek yok" demek, kayıttakini silmek değil.
 */
function typedFields(form: DraftForm, base: DraftForm): Partial<DraftForm> {
  const out: Partial<DraftForm> = {};
  for (const key of ["label", "note", "cwd", "groupId", "folder", "alias"] as const) {
    const value = form[key].trim();
    if (value && value !== base[key].trim()) out[key] = form[key];
  }
  return out;
}

function copyFavorite({ command }: Favorite) {
  const { toast } = useStore.getState();
  void copyText(command).then(
    () => toast(translate("agents.copied", { command }), "ok"),
    () => toast(translate("common.clipboardFailed"), "err"),
  );
}

/**
 * Favori komutlar paneli.
 *
 * Geçmişten ayrı tutuluyor: geçmiş otomatik birikip sınır aşılınca budanıyor,
 * favoriler ise kullanıcının bilinçli olarak sakladığı ve elle sıraladığı
 * kayıtlar.
 */
export function FavoritesPanel() {
  const t = useT();
  // Boş liste ipucundaki "+ Favori" düğme adı cümlenin ortasında; parçaları
  // çeviriden alıyoruz ki cümle yapısı dile göre değişebilsin.
  const [emptyBefore, emptyAfter] = tSplit("fav.emptyLine3", "button");
  const favorites = useStore((s) => s.favorites);
  const groups = useStore((s) => s.groups);
  const activeGroupId = useStore((s) => s.activeGroupId);
  const copyKey = useStore((s) => s.settings.keybindings.copy);
  const store = useStore.getState;

  const compact = useCompact();
  const [query, setQuery] = useState("");
  const [onlyThisGroup, setOnlyThisGroup] = useState(false);
  const [form, setForm] = useState<DraftForm | null>(null);
  /**
   * Formun AÇILDIĞI hâl; kullanıcının neyi yazdığı buna göre ayrılıyor
   * (`typedFields`). Düzenlemede kaydın kendisi, yeni favoride boş form ve
   * hazır getirilen klasör.
   */
  const [formBase, setFormBase] = useState<DraftForm>(EMPTY);
  const openForm = (draft: DraftForm, base: DraftForm = draft) => {
    setForm(draft);
    setFormBase(base);
  };
  const editExistingRef = useRef<HTMLButtonElement | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** Sürüklenen favori; bırakma hedefleri yalnızca bu varken işliyor. */
  const [dragId, setDragId] = useState<string | null>(null);
  /** Bırakma göstergesi: hangi satırın önü ya da hangi bölümün sonu. */
  const [dropAt, setDropAt] = useState<{ folder: string | null; beforeId: string | null } | null>(
    null,
  );
  const menu = useContextMenu();

  const launch = (favorite: Favorite) => {
    setSelected(null);
    void store().runFavorite(favorite.id, true);
  };

  /*
   * Satır seçiliyken kopyalama tuşu onun (bkz. `lib/clipboard.ts`).
   *
   * Başka yere tıklamak ya da başka bir tuşa basmak seçimi bırakıyor: ondan
   * sonraki kopyalama terminalde seçilen metnin, mac'te ⌘C çalışan komutu
   * durdurmanın.
   */
  useEffect(() => {
    const favorite = favorites.find((f) => f.id === selected);
    if (!favorite) return;
    const withdraw = provideRowCopy(() => copyFavorite(favorite));
    const onMouse = (event: MouseEvent) => {
      // Sıkı'da seçilenin düğmeleri panelin dibinde: orası da satırın parçası.
      if (!(event.target as Element).closest(".fav-item, .panel-detail")) setSelected(null);
    };
    const onKey = (event: KeyboardEvent) => {
      const modifier = ["Meta", "Control", "Shift", "Alt"].includes(event.key);
      if (!modifier && !matchCombo(event, copyKey)) setSelected(null);
    };
    window.addEventListener("mousedown", onMouse, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      withdraw();
      window.removeEventListener("mousedown", onMouse, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [selected, favorites, copyKey]);

  /** Var olan klasörler — form alanındaki öneri listesi. */
  const klasorler = useMemo(() => folderNames(favorites), [favorites]);

  /*
   * Daraltılmış grupların adları.
   *
   * Ayarda tutuluyor, bileşen durumunda DEĞİL: paneli kapatıp açmak ya da
   * uygulamayı yeniden başlatmak daralttıklarını geri getirmemeli. Sekme
   * gruplarının daraltma durumu da aynı sebeple kalıcı.
   *
   * Gruplanmamış bölüm boş dizeyle temsil ediliyor; gerçek bir grup adı
   * kaydedilirken kırpıldığı için asla boş olamıyor (bkz. `types.ts`).
   */
  const collapsed = useStore((s) => s.settings.appearance.collapsedFavoriteFolders);
  const collapsedSet = useMemo(() => new Set(collapsed), [collapsed]);

  /*
   * Bir grup ŞU AN daraltılmış mı.
   *
   * ARAMA sırasında daraltma dinlenmiyor: aranan komut daraltılmış bir grupta
   * duruyorsa liste boş görünürdü ve arama bozuk sanılırdı. Arama kutusu
   * boşaldığında daraltma olduğu gibi geri geliyor — durum silinmiyor,
   * yalnızca geçici olarak yok sayılıyor.
   */
  const searching = query.trim().length > 0;
  const daralt = (folder: string | null) => !searching && collapsedSet.has(folder ?? "");

  const toggleFolder = (folder: string | null) => {
    const key = folder ?? "";
    const next = collapsedSet.has(key)
      ? collapsed.filter((f) => f !== key)
      : [...collapsed, key];
    void store().patchAppearance({ collapsedFavoriteFolders: next });
  };

  /*
   * Hepsini daralt / hepsini aç.
   *
   * Karar TÜM gruplara göre veriliyor, ekranda görünenlere göre değil:
   * "Bu grup" süzgeci ya da arama bazı bölümleri gizlemiş olabilir ve
   * "hepsini kapat" dendiğinde gizli olanların açık kalması, süzgeç
   * kalkınca beklenmedik bir liste açardı.
   *
   * Kural kenar çubuğundakiyle aynı (bkz. `lib/tabs.ts` `nextCollapsedAll`):
   * biri bile açıksa hepsi kapanır, hepsi kapalıysa hepsi açılır. Tek
   * düğmenin ne yapacağı böylece her zaman öngörülebilir.
   */
  const tumBolumler = useMemo(() => sectionsOf(favorites), [favorites]);
  const hepsiKapali =
    tumBolumler.length > 0 && tumBolumler.every((b) => collapsedSet.has(b.folder ?? ""));

  const toggleAll = () => {
    void store().patchAppearance({
      collapsedFavoriteFolders: hepsiKapali ? [] : tumBolumler.map((b) => b.folder ?? ""),
    });
  };

  const visible = useMemo(() => {
    const needle = query.trim();
    let items = favorites;
    if (onlyThisGroup) {
      // Gruba bağlı olmayan favoriler her grupta geçerli, onları da göster.
      items = items.filter((f) => !f.groupId || f.groupId === activeGroupId);
    }
    if (!needle) return items;
    return items
      .map((f) => ({
        f,
        score: fuzzyScore(`${f.label ?? ""} ${f.command} ${f.note ?? ""} ${f.alias ?? ""}`, needle),
      }))
      .filter((r): r is { f: Favorite; score: number } => r.score !== null)
      .sort((a, b) => a.score - b.score)
      .map((r) => r.f);
  }, [favorites, query, onlyThisGroup, activeGroupId]);

  /*
   * Formdaki komut ZATEN başka bir favoride mi.
   *
   * Komut favoriler arasında tekil (Rust `add`/`update` da bağlıyor). Eskiden
   * aynı komutu formdan eklemek var olan kaydı olduğu gibi döndürüyor, form
   * kaydedilmiş gibi kapanıyor ve yazılan kısaltma, ad, not sessizce
   * kayboluyordu (BİLDİRİLEN: `yysd`). Şimdi uyarı formda, kayıt engelli.
   *
   * Yazarken hesaplanıyor, Ekle'ye basınca değil: "bu zaten var" bilgisi
   * diğer alanlar doldurulmadan görünüyor. Komutu DEĞİŞMEYEN düzenleme
   * denetlenmiyor: kural yokken oluşmuş bir çift, kaydın geri kalanını
   * düzenlenemez yapmasın (Rust tarafı da öyle).
   */
  const draftCommand = form?.command.trim() ?? "";
  const duplicate =
    form && draftCommand && draftCommand !== formBase.command.trim()
      ? (favorites.find((f) => f.id !== form.id && f.command === draftCommand) ?? null)
      : null;

  /*
   * "Mevcut favoriyi düzenle": form var olan kaydı düzenlemeye geçiyor ve
   * yazılanlar kaydın değerlerinin ÜSTÜNE taşınıyor. Kaydetmek yine
   * kullanıcıda — birleşmiş hâli görüp Kaydet'e basıyor. Sessizce
   * birleştirmek kaybın tersi bir hata olurdu: kaydın adı, notu, kısaltması
   * görülmeden ezilirdi.
   */
  const editExisting = (target: Favorite) => {
    if (!form) return;
    const kayit = toDraft(target);
    openForm({ ...kayit, ...typedFields(form, formBase) }, kayit);
  };

  const submit = async () => {
    if (!form) return;
    const command = form.command.trim();
    if (!command) {
      store().toast(t("fav.commandEmpty"), "err");
      return;
    }
    // Uyarı zaten formda; Enter'a basanı onun düğmesine götürüyoruz, ikinci
    // Enter var olan kaydı açıyor.
    if (duplicate) {
      editExistingRef.current?.focus();
      return;
    }
    // Kısaltma kaydetmeden ÖNCE denetleniyor: Rust da reddediyor ama onun
    // iletisi tek dilde; form da açık kalıyor, yazılan kaybolmuyor.
    const problem = aliasProblem(form.alias, favorites, form.id);
    if (problem) {
      store().toast(
        problem.kind === "space"
          ? t("fav.aliasSpace")
          : t("fav.aliasTaken", {
              alias: form.alias.trim(),
              command: problem.favorite.label || problem.favorite.command,
            }),
        "err",
      );
      return;
    }
    let saved: boolean;
    if (form.id) {
      saved = await store().updateFavorite(form.id, {
        command,
        label: form.label.trim() || null,
        note: form.note.trim() || null,
        cwd: form.cwd.trim() || null,
        groupId: form.groupId || null,
        folder: form.folder.trim() || null,
        alias: form.alias.trim() || null,
      });
    } else {
      const created = await store().addFavorite({
        command,
        label: form.label.trim() || null,
        note: form.note.trim() || null,
        cwd: form.cwd.trim() || null,
        groupId: form.groupId || null,
        folder: form.folder.trim() || null,
        alias: form.alias.trim() || null,
      });
      saved = created !== null;
    }
    // Kaydedilemediyse (Rust reddetti, disk yazılamadı) form AÇIK kalıyor:
    // kapanması "kaydedildi" demekti ve yazılan kayboluyordu.
    if (saved) setForm(null);
  };

  const entriesFor = (favorite: Favorite, index: number): MenuEntry[] => [
    {
      kind: "item",
      label: t("common.run"),
      hint: t("common.doubleClick"),
      run: () => launch(favorite),
    },
    {
      kind: "item",
      label: t("menu.insertAtPrompt"),
      hint: t("common.click"),
      run: () => void store().runFavorite(favorite.id, false),
    },
    { kind: "separator" },
    { kind: "item", label: t("common.edit"), run: () => openForm(toDraft(favorite)) },
    {
      kind: "item",
      label: t("common.copyCommand"),
      hint: prettyCombo(copyKey),
      run: () => copyFavorite(favorite),
    },
    // Favorinin klasoru satirda YAZIYOR ama acmanin bir yolu yoktu; ayni yol
    // gecmis panelinde ve sekme menusunde acilabiliyordu.
    ...(favorite.cwd
      ? [
          {
            kind: "item" as const,
            label: t("common.revealFolder"),
            run: () => void api.revealInExplorer(favorite.cwd!).catch(() => {}),
          },
        ]
      : []),
    { kind: "separator" },
    {
      kind: "item",
      label: t("common.moveUp"),
      disabled: index === 0,
      run: () => void store().moveFavorite(favorite.id, -1),
    },
    {
      kind: "item",
      label: t("common.moveDown"),
      disabled: index === favorites.length - 1,
      run: () => void store().moveFavorite(favorite.id, 1),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: t("menu.removeFavorite"),
      danger: true,
      run: () => void store().removeFavorite(favorite.id),
    },
  ];

  const newFavorite = () => {
    // Etkin sekmenin klasörünü hazır getiriyoruz: favorilerin çoğu
    // belirli bir klasöre bağlı oluyor.
    const cwd = store().activeSession()?.cwd ?? "";
    openForm({ ...EMPTY, cwd });
  };

  /** Tek grup varken düğmenin yapacağı bir iş yok; gürültü olmasın. */
  const collapseAll = tumBolumler.length > 1 && (
    <button
      className="icon-btn"
      title={t(hepsiKapali ? "group.expandAll" : "group.collapseAll")}
      onClick={toggleAll}
    >
      {hepsiKapali ? <ExpandAllIcon size={14} /> : <CollapseAllIcon size={14} />}
    </button>
  );

  const chosen = compact ? favorites.find((f) => f.id === selected) : undefined;
  const chosenGroup = chosen && groups.find((g) => g.id === chosen.groupId);

  return (
    <>
      {compact && (
        <PanelHead title={t("app.favorites")} count={favorites.length}>
          <button
            type="button"
            className="icon-btn"
            title={t("fav.newButton")}
            aria-label={t("fav.newButton")}
            onClick={newFavorite}
          >
            <PlusIcon size={14} />
          </button>
          {collapseAll}
        </PanelHead>
      )}
      <div className="panel-controls">
        <input
          placeholder={t("fav.searchPlaceholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <label className="check-row" style={{ padding: 0, whiteSpace: "nowrap" }}>
          <input
            type="checkbox"
            checked={onlyThisGroup}
            onChange={(e) => setOnlyThisGroup(e.target.checked)}
          />
          <span className="dim">{t("fav.thisGroup")}</span>
        </label>
        {!compact && collapseAll}
      </div>

      {form && (
        // Kimlik değişince form YENİDEN kuruluyor: "Mevcut favoriyi düzenle"
        // sonrası odak komut alanına dönüyor (autoFocus). Aksi hâlde basılan
        // düğme uyarıyla birlikte kayboluyor ve odak sayfaya düşüyordu.
        <div className="fav-form" key={form.id ?? "yeni"}>
          <input
            autoFocus
            className="mono"
            placeholder={t("fav.commandPlaceholder")}
            value={form.command}
            onChange={(e) => setForm({ ...form, command: e.target.value })}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") void submit();
              if (e.key === "Escape") setForm(null);
            }}
          />
          {/* Uyarı bildirim balonunda DEĞİL, formda: balon üç saniyede
              kayboluyor ve düğme taşıyamıyor, uyarı ise komut değişene kadar
              geçerli. Komutun hemen altında, çünkü onunla ilgili. */}
          {duplicate && (
            <div className="fav-form-notice" role="alert">
              <span>{t("fav.duplicate", { name: duplicate.label || duplicate.command })}</span>
              <button
                ref={editExistingRef}
                type="button"
                className="outline"
                onClick={() => editExisting(duplicate)}
              >
                {t("fav.editExisting")}
              </button>
            </div>
          )}
          <input
            placeholder={t("fav.labelPlaceholder")}
            value={form.label}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") void submit();
              if (e.key === "Escape") setForm(null);
            }}
          />
          {/* Kısaltma komutun hemen altında: ikisi birlikte okunuyor ("nrb" →
              "npm run build …"). Kod yazı tipi, çünkü komut kutusuna aynen
              böyle yazılacak. */}
          <input
            className="mono"
            placeholder={t("fav.aliasPlaceholder")}
            value={form.alias}
            onChange={(e) => setForm({ ...form, alias: e.target.value })}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") void submit();
              if (e.key === "Escape") setForm(null);
            }}
          />
          <input
            placeholder={t("fav.notePlaceholder")}
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <input
            className="mono"
            placeholder={t("fav.cwdPlaceholder")}
            value={form.cwd}
            onChange={(e) => setForm({ ...form, cwd: e.target.value })}
            onKeyDown={(e) => e.stopPropagation()}
          />
          {/* Klasör SERBEST METİN, açılır liste değil.
              Var olanlar `datalist` ile öneriliyor ama yeni bir ad yazmak da
              serbest: klasör oluşturmak için ayrı bir akış gerekmesin — ad
              yazmak onu var ediyor, son favori taşınınca kendiliğinden
              kayboluyor. */}
          <input
            list="fav-folders"
            placeholder={t("fav.folderPlaceholder")}
            value={form.folder}
            onChange={(e) => setForm({ ...form, folder: e.target.value })}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <datalist id="fav-folders">
            {klasorler.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <select
            value={form.groupId}
            onChange={(e) => setForm({ ...form, groupId: e.target.value })}
          >
            <option value="">{t("fav.allGroups")}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {t("fav.onlyGroup", { name: groupLabel(g) })}
              </option>
            ))}
          </select>
          <div className="fav-form-actions">
            <button className="primary" onClick={() => void submit()}>
              {t(form.id ? "fav.save" : "fav.add")}
            </button>
            <button className="outline" onClick={() => setForm(null)}>
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}

      <div className="panel-list">
        {visible.length === 0 && (
          <div className="hint">
            {favorites.length === 0 && compact ? (
              <>
                {t("fav.emptyLine1")}
                <br />
                {t("fav.emptyCompact")}
              </>
            ) : favorites.length === 0 ? (
              <>
                {t("fav.emptyLine1")}
                <br />
                {t("fav.emptyLine2")}
                <br />
                {emptyBefore}
                <strong>{t("fav.newButton")}</strong>
                {emptyAfter}
              </>
            ) : (
              t("fav.noSearchMatch")
            )}
          </div>
        )}

        {/* Liste KLASÖRLERE bölünmüş çiziliyor.
         *
         * Bölümlerin ve satırların sırası tek bir kaynaktan geliyor: favoriler
         * dizisinin kendisi. Klasör başına ayrı bir sıra tutmak aynı bilgiyi
         * iki yerde tutmak olurdu (gerekçesi `lib/favoriteGroups.ts`).
         *
         * Hem satır hem BAŞLIK bırakma hedefi: satıra bırakmak "şunun önüne",
         * başlığa bırakmak "bu klasörün sonuna" demek — boş bir klasöre
         * taşımanın tek yolu da bu. */}
        {sectionsOf(visible).map((section) => (
          <div
            key={section.folder ?? "__gruplanmamis__"}
            className="fav-section"
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setDropAt({ folder: section.folder, beforeId: null });
            }}
            onDrop={(e) => {
              if (!dragId) return;
              e.preventDefault();
              void store().moveFavoriteTo(dragId, { folder: section.folder, beforeId: null });
              setDragId(null);
              setDropAt(null);
            }}
          >
            <button
              type="button"
              className={
                dropAt?.folder === section.folder && dropAt.beforeId === null
                  ? "fav-folder droppable"
                  : "fav-folder"
              }
              title={t(daralt(section.folder) ? "fav.expandFolder" : "fav.collapseFolder")}
              aria-expanded={!daralt(section.folder)}
              onClick={() => toggleFolder(section.folder)}
            >
              <span className="fav-folder-caret" aria-hidden="true">
                <ChevronIcon open={!daralt(section.folder)} size={11} />
              </span>
              <span className="fav-folder-name">{section.folder ?? t("fav.ungrouped")}</span>
              <span className="fav-folder-count">{section.items.length}</span>
            </button>

            {!daralt(section.folder) &&
              section.items.map((favorite) => {
          const index = favorites.findIndex((f) => f.id === favorite.id);
          const group = groups.find((g) => g.id === favorite.groupId);
          return (
            <div
              key={favorite.id}
              className={`fav-item${compact ? " nav-row" : ""}${
                selected === favorite.id ? (compact ? " on" : " sel") : ""
              }${dragId === favorite.id ? " dragging" : ""}`}
              data-drop={
                dropAt?.beforeId === favorite.id && dropAt.folder === section.folder
                  ? "before"
                  : undefined
              }
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", favorite.id);
                setDragId(favorite.id);
              }}
              onDragEnd={() => {
                setDragId(null);
                setDropAt(null);
              }}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.stopPropagation();
                setDropAt({ folder: section.folder, beforeId: favorite.id });
              }}
              onDrop={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.stopPropagation();
                void store().moveFavoriteTo(dragId, {
                  folder: section.folder,
                  beforeId: favorite.id,
                });
                setDragId(null);
                setDropAt(null);
              }}
              title={[favorite.command, favorite.note ?? "", t("fav.rowHint")].join("\n")}
              onClick={() => {
                setSelected(favorite.id);
                void store().runFavorite(favorite.id, false);
              }}
              onDoubleClick={() => launch(favorite)}
              onContextMenu={(e) => {
                setSelected(favorite.id);
                menu.open(e, entriesFor(favorite, index));
              }}
            >
              {compact ? (
                <>
                  <span className="nav-text">
                    <span className={favorite.label ? "nav-name" : "nav-name mono"}>
                      {favorite.label || favorite.command}
                    </span>
                    {favorite.label && <span className="nav-note mono">{favorite.command}</span>}
                  </span>
                  {favorite.alias && (
                    <span className="nav-end">
                      <span
                        className="fav-alias mono"
                        title={t("fav.aliasTitle", { alias: favorite.alias })}
                      >
                        {favorite.alias}
                      </span>
                    </span>
                  )}
                  <span className="nav-acts">
                    <button
                      type="button"
                      className="icon-btn"
                      title={t("common.run")}
                      aria-label={t("common.run")}
                      onClick={(e) => {
                        e.stopPropagation();
                        launch(favorite);
                      }}
                    >
                      <PlayIcon size={12} />
                    </button>
                  </span>
                </>
              ) : (
                <>
                  <span className="fav-star">★</span>
                  <div className="fav-body">
                    <div className="fav-title">
                      {favorite.label || favorite.command}
                      {favorite.alias && (
                        <span className="fav-alias mono" title={t("fav.aliasTitle", { alias: favorite.alias })}>
                          {favorite.alias}
                        </span>
                      )}
                    </div>
                    {favorite.label && <div className="fav-cmd mono">{favorite.command}</div>}
                    <div className="fav-meta">
                      {group && <span className="fav-tag" style={{ color: group.color ?? undefined }}>{groupLabel(group)}</span>}
                      {favorite.cwd && <span className="path">{shortenPath(favorite.cwd, 2)}</span>}
                      {favorite.note && <span>{favorite.note}</span>}
                      {favorite.usedCount > 0 && (
                        <span
                          title={
                            favorite.lastUsedAt
                              ? t("fav.lastUsed", { when: formatWhen(favorite.lastUsedAt) })
                              : undefined
                          }
                        >
                          {favorite.usedCount}×
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    className="icon-btn"
                    title={t("common.run")}
                    onClick={(e) => {
                      e.stopPropagation();
                      launch(favorite);
                    }}
                  >
                    ▶
                  </button>
                </>
              )}
            </div>
          );
            })}
          </div>
        ))}
      </div>

      {/* Seçim yokken de yerinde (gerekçesi `HistoryPanel`de). */}
      {compact && visible.length > 0 && (
        <div className="panel-detail">
          <p className={chosen ? "mono" : "dim"} title={chosen?.command}>
            {chosen?.command ?? t("fav.pickOne")}
          </p>
          <p className="dim">
            {chosen &&
              [
                chosenGroup && groupLabel(chosenGroup),
                chosen.cwd && shortenPath(chosen.cwd, 2),
                chosen.usedCount > 0 && `${chosen.usedCount}×`,
                chosen.lastUsedAt && t("fav.lastUsed", { when: formatWhen(chosen.lastUsedAt) }),
                chosen.note,
              ]
                .filter(Boolean)
                .join(" · ")}
          </p>
          <div className="panel-acts">
            <button
              className="outline"
              title={t("history.insertTitle")}
              disabled={!chosen}
              onClick={() => chosen && void store().runFavorite(chosen.id, false)}
            >
              {t("history.btnInsert")}
            </button>
            <button
              className="primary"
              disabled={!chosen}
              onClick={() => chosen && launch(chosen)}
            >
              {t("common.run")}
            </button>
            <span className="spacer" />
            <button
              type="button"
              className="icon-btn"
              title={t("common.edit")}
              aria-label={t("common.edit")}
              disabled={!chosen}
              onClick={() => chosen && openForm(toDraft(chosen))}
            >
              <PencilIcon size={14} />
            </button>
            <button
              type="button"
              className="icon-btn danger"
              title={t("menu.removeFavorite")}
              aria-label={t("menu.removeFavorite")}
              disabled={!chosen}
              onClick={() => chosen && void store().removeFavorite(chosen.id)}
            >
              <TrashIcon size={14} />
            </button>
          </div>
        </div>
      )}

      {!compact && (
        <div className="panel-foot">
          <span>{tp("fav.count", favorites.length)}</span>
          <span style={{ flex: 1 }} />
          <button className="outline" onClick={newFavorite}>
            {t("fav.newButton")}
          </button>
        </div>
      )}

      {menu.state && <ContextMenu state={menu.state} onClose={menu.close} />}
    </>
  );
}

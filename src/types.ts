// Rust tarafındaki model.rs / transfer.rs ile birebir eşleşen tipler.
// serde `rename_all = "camelCase"` kullanıyor, o yüzden alanlar camelCase.

import type { Design } from "./lib/design";
import type { Platform } from "./lib/platform";

export type { Platform };

export type ShellKind =
  | "power-shell"
  | "pwsh"
  | "cmd"
  | "bash"
  | "wsl"
  | "zsh"
  | "fish"
  | "custom";

export type RightClickAction = "menu" | "paste" | "copyPaste";

/** Sekme kapatılırken onay sorulsun mu. */
export type ConfirmCloseTab = "always" | "running" | "never";

/** Kabuğun komut önerisi (PSReadLine tahmini) görünümü. */
export type ShellPrediction = "off" | "inline" | "list";

/**
 * Pencere kapatılınca ne olsun.
 *
 * "background": pencere gizlenir, uygulama menü çubuğu (macOS) / bildirim
 * alanı (Windows) simgesinde yaşamaya devam eder — çalışan komutlar kesilmez.
 */
export type CloseAction = "quit" | "background";

export type ViewMode = "tabs" | "panes";

/** Arayüz dili. */
export type Lang = "tr" | "en";

export interface Profile {
  id: string;
  name: string;
  kind: ShellKind;
  shell: string;
  args: string[];
  cwd: string | null;
  env: Record<string, string>;
  shellIntegration: boolean;
  color: string | null;
  icon: string | null;
  unavailable: boolean;
}

export interface Appearance {
  fontFamily: string;
  fontSize: number;
  /**
   * Kısayolla (⌘= / ⌘-) yapılan yakınlaştırma; `fontSize`a eklenen fark.
   *
   * Ayarın kendisi DEĞİL: ⌘0 bunu sıfırlıyor ve terminal Ayarlar'da seçilen
   * boyuta dönüyor. Terminalin gerçek boyutu `terminalFontSize()`
   * (`lib/settingsLimits.ts`). Eski bir sürümün yazdığı dosyada alan yok;
   * `sanitizeSettings` 0'a tamamlıyor.
   */
  fontZoom: number;
  lineHeight: number;
  letterSpacing: number;
  /**
   * Arayüz yazı tipi. Boş dize = sistemin kendi arayüz ailesi.
   *
   * Terminalinkinden AYRI ve bu bilinçli: terminal eş aralıklı olmak zorunda
   * (sütun hizası ondan geliyor), arayüz değil. Tek ayara bağlamak, arayüzü
   * okunaklı bir metin yazı tipine geçirmek isteyen kişiye terminalini
   * bozdururdu.
   */
  uiFontFamily: string;
  /**
   * Arayüz yazı tipi ölçüsü (px).
   *
   * Arayüzün bütün ölçüleri buna göre (`--ui-font-size`, `styles/global.css`
   * içinde `rem`). Terminal etkilenmiyor: onun ölçüsü `fontSize` ve kaç sütun
   * sığdığını o belirliyor.
   */
  uiFontSize: number;
  theme: string;
  /**
   * Arayüz tasarımı: `classic` (düz, yoğun), `premium` (katmanlı, yumuşak
   * gölgeli, cam etkili), `kokpit` (premium görünüşü, grup rayı ve sabit
   * panelli yerleşim) ya da `compact` (Sıkı: tek ağaç, tek durum satırı). Renk
   * temasından BAĞIMSIZ — gerekçe `lib/design.ts` içinde.
   */
  design: Design;
  cursorStyle: "block" | "bar" | "underline";
  cursorBlink: boolean;
  scrollback: number;
  sidebarWidth: number;
  /** Sağ panelin (geçmiş / favoriler) genişliği. */
  panelWidth: number;
  /**
   * Dosya sütununun (grupların sağındaki ağaç / görüntüleyici) genişliği.
   *
   * Kenar çubuğundan AYRI bir ölçü: o sekme adlarını gösteriyor, burası dosya
   * İÇERİĞİNİ de gösteriyor ve kod okumak için daha fazla yer istiyor.
   */
  filesWidth: number;
  /** Çıktıdaki bağlantıları renkli göster. */
  highlightLinks: boolean;
  /** Terminal alanı: tek sekme mi, grubun tüm sekmeleri döşenmiş mi. */
  viewMode: ViewMode;
  /**
   * Sekmenin solundaki kabuk rozeti ("PS", "CMD", "WSL") görünsün mü.
   *
   * Kapatılabilir: tek profille çalışan kullanıcıda rozet her satırda aynı
   * şeyi tekrar ediyor ve dar kenar çubuğunda sekme adına ayrılan yeri yiyor.
   */
  showShellBadge: boolean;
  /**
   * Grup kenar çubuğu daraltılmış mı.
   *
   * Geçici arayüz durumu değil ayar: kullanıcı çubuğu kapattıysa uygulamayı
   * yeniden açtığında da kapalı bekliyor.
   */
  sidebarCollapsed: boolean;
  /**
   * Kokpit'in grup rayı geniş mi: genişken grup adları karoların yanında
   * yazıyor (bkz. `GroupRail`). Ayar, çünkü kullanıcı rayı genişlettiyse
   * yeniden açılışta da öyle bekliyor.
   */
  railExpanded: boolean;
  /**
   * Geniş rayın genişliği; sağ kenarından sürükleyerek ayarlanıyor. Dar rayda
   * kullanılmıyor: o hep karo kadar.
   */
  railWidth: number;
  /**
   * Geniş rayda sekmeler grupların altında mı (ağaç). Açıkken kart sütunu
   * gizleniyor, ağaç aynı sekmeleri gösteriyor (bkz. `GroupRail`,
   * `railTree`). Ayar, çünkü seçim yeniden açılışta da bekleniyor.
   */
  railTabs: boolean;
  /**
   * Favoriler panelinde DARALTILMIŞ grup adları.
   *
   * Neden liste: favori grubu ayrı bir varlık değil, favorinin üzerinde duran
   * serbest bir metin. Üzerine "daraltıldı" yazacak bir kayıt yok.
   *
   * Boş dize GRUPLANMAMIŞ bölümü demek — güvenli bir nöbetçi, çünkü grup
   * adları kaydedilirken kırpılıyor ve boş olanlar gruplanmamış sayılıyor:
   * gerçek bir grup asla `""` olamıyor.
   */
  collapsedFavoriteFolders: string[];
}

export interface Behavior {
  restoreSession: boolean;
  restoreScrollback: boolean;
  scrollbackSaveLines: number;
  /** Sekme kapatma onayı: her zaman / yalnızca komut çalışıyorsa / hiç. */
  confirmCloseTab: ConfirmCloseTab;
  copyOnSelect: boolean;
  /** Terminalde sağ tık: menü aç / yapıştır / seçim varsa kopyala yoksa yapıştır. */
  rightClickAction: RightClickAction;
  /** Ctrl+C seçim varken kopyalasın; seçim yoksa kabuğa SIGINT olarak gider. */
  ctrlCCopiesSelection: boolean;
  inheritCwd: boolean;
  historyLimit: number;
  historyDedupe: boolean;
  /** Kenar çubuğunda yalnızca favori grupları göster. */
  showOnlyFavoriteGroups: boolean;
  /** Uygulama tarafı komut önerisi (uygulamanın kendi geçmişinden). */
  appSuggestions: boolean;
  /** Kabukta komut önerisi: kapalı / satır içi hayalet metin / liste. */
  shellPrediction: ShellPrediction;
  /**
   * Komut satırı her zaman pencerenin dibinde dursun.
   *
   * Kabuk entegrasyonu istemi çizmeden önce imleci son satıra indiriyor;
   * üstte kalan boşluğa çıktılar ve öneri paneli yerleşiyor (Warp düzeni).
   */
  promptAtBottom: boolean;
  /**
   * Komut satırını uygulama çizsin (terminalin ızgarasının dışında).
   *
   * Açıkken yazdıklarınız pencerenin dibindeki kutuda toplanıyor ve kabuğa
   * Enter'da gidiyor; kaydırma satırı oynatmıyor. Yalnızca kabuk istemde
   * beklerken geçerli — komut çalışırken, tam ekran programlarda ve kabuk
   * entegrasyonu olmayan profillerde tuşlar doğrudan terminale gidiyor
   * (bkz. `lib/inputMode.ts`).
   */
  appInput: boolean;
  /**
   * git'in mesaj için açtığı düzenleyici (birleştirme, commit, etiket,
   * rebase listesi) yerine mesaj komut kutusunda düzenleniyor
   * (`GIT_EDITOR` → `nterminal-edit.sh`). Komut satırı ayarı kapalıyken
   * etkisiz; kullanıcının kendi tercihi (core.editor, VISUAL, EDITOR) varsa o
   * kullanılıyor.
   */
  gitEditorInBox: boolean;
  /**
   * Komut blokları: her komut ve çıktısı görsel olarak ayrı bir birim.
   *
   * Sınırlar kabuk entegrasyonundan (OSC 133) geliyor; entegrasyonu olmayan
   * profillerde hiçbir şey çizilmiyor.
   */
  commandBlocks: boolean;
  /**
   * Kabugun istemi yerine blogun kendi basligi.
   *
   * Acikken kabuk gorunur bir istem yazmiyor (yalnizca isaretler ve bir bos
   * satir); dizin, sure ve cikis durumu o bos satira uygulama tarafindan
   * ciziliyor. `PS C:\\Users\\...>` ekrandan kalkiyor.
   *
   * Simdilik yalnizca PowerShell. Kabuk kipe girdigini BILDIRIYOR ve arayuz
   * yalnizca bildirenlerde baslik ciziyor: bildirmeyen bir kabukta bos satir
   * olmaz ve baslik ciktinin ustunu orterdi.
   */
  blockHeaders: boolean;
  /**
   * Kabuğun VARSAYILAN istemini renklendir (yalnızca macOS/Linux kabukları).
   *
   * Kabuğa `NTERMINAL_PROMPT_COLOR` ile bildiriliyor. macOS'un zsh varsayılanı
   * (`%n@%m %1~ %#`) ve bash varsayılanı (`\h:\W \u\$`) düz metin: ekran
   * geçmişinde bir komutun NEREDE başladığını gözle bulmak zor. Kullanıcının
   * bilerek kurduğu istem (oh-my-zsh, starship, kendi PROMPT'u) DEĞİŞMİYOR —
   * yalnızca işletim sisteminin verdiği varsayılanın AYNISI ise
   * kullanıcı@makine ve dizin renkleniyor. Yeni sekmelerde geçerli.
   */
  colorPrompt: boolean;
  /**
   * Renkli istemde kullanıcı@makine rengi (`#rrggbb`); boş: temanın paleti
   * (kalın yeşil). Yalnızca `colorPrompt` açıkken ve istem işletim sisteminin
   * varsayılanıysa geçerli.
   *
   * Seçilen renk terminal zeminine karşı okunur hâle getirilip (`promptRgb`)
   * kabuğa `NTERMINAL_PROMPT_USER_RGB` ile `R;G;B` olarak veriliyor. Yeni
   * sekmelerde geçerli.
   */
  promptUserColor: string;
  /** Renkli istemde klasör rengi (`#rrggbb`); boş: temanın paleti (kalın mavi). */
  promptDirColor: string;
  /**
   * YALNIZCA macOS: Option tuşu Meta gibi davransın.
   *
   * Açıkken Option+B / Option+F / Option+Backspace kabuğa ESC dizisi olarak
   * gidiyor — Windows'ta Alt'ın yaptığı iş. Varsayılan kapalı: Türkçe Mac
   * klavyesinde `@` = Option+Q, açık olsa `@` yazılamazdı.
   */
  macOptionIsMeta: boolean;
  /** Kapatma düğmesi: tamamen çık ya da arka planda kal. */
  closeAction: CloseAction;
  /**
   * Açılışta yeni sürüm var mı diye baksın mı.
   *
   * Kapatılabilir olması şart: bu bir AĞ İSTEĞİ ve kullanıcının haberi olmadan
   * yapılan bir istek olmamalı.
   */
  checkUpdates: boolean;
  /**
   * İşletim sistemi bildirimlerinin hepsi; durum çubuğundaki zil. Adı tek
   * bildirimin "Claude bitirdi" olduğu sürümden, kayıtlı ayarda duruyor.
   */
  notifyClaudeDone: boolean;
  /** İşler: aynı anda çalışan proje. */
  jobParallel: number;
  /** İşin süre sınırı (dakika); 0 sınırsız. */
  jobLimitMin: number;
  /** Biten işler kaç gün duruyor; 0: hep. */
  jobKeepDays: number;
  /** İşin notunda "istemedikçe commit yapma" yazıyor. */
  jobNoCommit: boolean;
  /** Kullanım sınırı sıfırlanınca iş kendiliğinden sürüyor. */
  jobWaitLimit: boolean;
  /** İş çalışırken bilgisayar uyumuyor. */
  jobKeepAwake: boolean;
  /** İş kullanıcıyı bekleyince, takılınca ve proje bitince bildirim. */
  jobNotify: boolean;
}

export interface Settings {
  version: number;
  appearance: Appearance;
  behavior: Behavior;
  profiles: Profile[];
  defaultProfileId: string;
  keybindings: Record<string, string>;
  /** Arayüz dili. */
  language: Lang;
}

export interface TabState {
  id: string;
  title: string;
  customTitle: string | null;
  profileId: string;
  cwd: string | null;
  createdAt: number;
  lastActiveAt: number;
  hasScrollback: boolean;
  lastCommand: string | null;
  /** Kilitli sekme kapatılamaz — yanlışlıkla kapatmaya karşı koruma. */
  locked: boolean;
  /** Bu sekmenin bildirimleri kapalı. */
  muted?: boolean;
}

export interface Group {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  collapsed: boolean;
  /**
   * GRUPLANMAMIŞ sekmelerin kovası.
   *
   * Sekmeler veri modelinde her zaman bir grubun içinde duruyor ve bu
   * değişmedi — değiştirmek "sekme nerede yaşıyor" sorusunu her yerde ikiye
   * bölerdi (geçmiş kaydı, favori süzgeci, bölme kipi, aktarım). Bunun yerine
   * TEK bir grup "gruplanmamış" olarak işaretleniyor ve kenar çubuğunda
   * başlıksız, düz bir liste olarak çiziliyor.
   *
   * Kullanıcı açısından sonuç istenen şey: bir sekme açmak için grup seçmek
   * ya da grup oluşturmak gerekmiyor. Uygulama açısından ise hiçbir yer
   * "grubu olmayan sekme" durumunu ayrıca ele almak zorunda değil.
   *
   * En fazla bir tane var; talep üzerine kuruluyor (bkz. `addLooseTab`).
   */
  ungrouped: boolean;
  /** Favori grup — kenar çubuğunda süzgeç açıkken yalnızca bunlar listelenir. */
  favorite: boolean;
  /** Gruptaki sekmelerin bildirimleri kapalı, sonradan açılanların da. */
  muted?: boolean;
  defaultProfileId: string | null;
  defaultCwd: string | null;
  env: Record<string, string>;
  activeTabId: string | null;
  tabs: TabState[];
}

export interface Workspace {
  version: number;
  activeGroupId: string | null;
  groups: Group[];
  savedAt: number;
}

export interface PathsInfo {
  root: string;
  settingsFile: string;
  workspaceFile: string;
  historyFile: string;
  scrollbackDir: string;
  integrationDir: string;
  portable: boolean;
}

export interface Bootstrap {
  settings: Settings;
  workspace: Workspace;
  paths: PathsInfo;
  appVersion: string;
  restored: boolean;
  /** Windows yapı numarası; xterm'in ConPTY uyumluluk kipini seçmek için. */
  windowsBuild: number;
  /** Uygulamanın koştuğu platform. Cmd/Ctrl seçimi ve `windowsPty` buna bağlı. */
  platform: Platform;
  /** Dosya yöneticisinin adı; arayüz metinlerinde `{fm}` yerine geçiyor. */
  fileManager: string;
  fileManagerEn: string;
}

export interface SpawnSpec {
  id: string;
  profileId: string;
  cwd?: string | null;
  env?: Record<string, string>;
  cols?: number;
  rows?: number;
}

export interface SpawnResult {
  id: string;
  pid: number | null;
  shell: string;
  args: string[];
  cwd: string | null;
  integration: boolean;
}

/** Ön plandaki program ve terminalin kipi (`pty_foreground`). */
export interface ForegroundInfo {
  /** Programın adı ("vim", "less"); kabuk istemdeyse ya da okunamadıysa null. */
  program: string | null;
  /** Program tuşları tek tek mi okuyor (kanonik kip kapalı); Windows'ta null. */
  readsKeys: boolean | null;
  /** Terminal yazılanı yansıtıyor mu (ECHO); Windows'ta null. */
  echo: boolean | null;
}

// -------------------------------------------------------------- dosya agaci

export interface DirEntry {
  name: string;
  /** Klasör mü? Sembolik bağlantılar izlenerek belirleniyor. */
  dir: boolean;
}

/** Dosyanın ucuz damgası: fark penceresi tam okumayı yalnızca bu oynayınca yapıyor. */
export interface FileStamp {
  size: number;
  /** Değişiklik zamanı, Unix epoch'tan milisaniye; dosya sistemi vermiyorsa 0. */
  modifiedMs: number;
}

export interface FileText {
  text: string;
  /** Sınıra takıldı mı; görüntüleyici bunu söylemek zorunda. */
  truncated: boolean;
  /** İkili sezildi mi; içerik boş gelir. */
  binary: boolean;
  /** Dosyanın gerçek boyutu (bayt). */
  size: number;
}

/** Görsel önizlemesinin içeriği (bkz. `files.rs` `ImageData`). */
export interface ImageData {
  /** Dosyanın baytları, base64 — `data:` adresine giriyor. */
  data: string;
  /** Dosyanın boyutu (bayt). */
  size: number;
}

// ---------------------------------------------------- dosyaların içinde arama

/** İçerik aramasının seçenekleri (bkz. `search.rs` `SearchOptions`). */
export interface SearchFlags {
  /** Büyük/küçük harfe duyarlı. Varsayılan kapalı — IDE'lerde de öyle. */
  caseSensitive: boolean;
  /** Yalnızca tam sözcük. */
  wholeWord: boolean;
  /** Sorgu düzenli ifade (Rust `regex` sözdizimi). */
  regex: boolean;
}

/** Eşleşen tek bir satır (bkz. `search.rs` `LineHit`). */
export interface TextLineHit {
  /** 1'den başlayan satır numarası. */
  line: number;
  /** Satırın gösterilen parçası: girinti atılmış, uzunsa kırpılmış (`…`). */
  text: string;
  /** `text` içindeki eşleşmeler, `[başlangıç, bitiş)` — dizenin kendi konumları. */
  ranges: [number, number][];
  /** İlk eşleşmenin TAM satırdaki sütunu; görüntüleyici onu işaretliyor. */
  col: number;
  /** İlk eşleşmenin uzunluğu. */
  len: number;
}

export interface TextFileHits {
  /** Kök dizine göre yol, platformun ayırıcısıyla (Ctrl+P listesiyle aynı). */
  path: string;
  lines: TextLineHit[];
  matches: number;
}

export interface TextSearchResult {
  files: TextFileHits[];
  matches: number;
  lines: number;
  /** İçine bakılan dosya sayısı. */
  searched: number;
  /** Satır sınırına takıldı: başka eşleşmeler de var. */
  truncated: boolean;
  /** Dosya listesi sınırda kesildi. */
  filesCapped: boolean;
  /** Büyük olduğu için atlanan dosya sayısı. */
  skippedLarge: number;
  /** Liste git'ten geldi: `.gitignore`a takılanlar aranmadı. */
  git: boolean;
  /** Arama iptal edildi; sonuç yok sayılmalı. */
  cancelled: boolean;
}

/**
 * Görüntüleyicide gidilecek yer: satır ve işaretlenecek eşleşme.
 *
 * `seq` aynı yere ikinci kez gidebilmek için: aynı satıra yeniden tıklamak da
 * görüntüleyiciyi oraya kaydırmalı, değer değişmediği için etki koşmazdı.
 */
export interface ViewerReveal {
  line: number;
  col: number;
  len: number;
  seq: number;
}

/**
 * Fark penceresinin iki tarafı (bkz. `git.rs` `DiffSides`).
 *
 * Bir taraf `null` olabilir: dosya HEAD'de yoksa (yeni / takipsiz) sol, çalışma
 * ağacında yoksa (silinmiş) sağ taraf. Pencere o zaman tek taraf çiziyor.
 */
export interface DiffSides {
  base: FileText | null;
  current: FileText | null;
  /** HEAD'in kısa kimliği (sekiz hane); hiç commit yoksa `null`. */
  head: string | null;
}

// ------------------------------------------------------------- güncelleme

/**
 * GitHub'daki son yayın.
 *
 * Yalnızca yeni bir sürüm VARSA geliyor: karşılaştırmayı Rust yapıyor
 * (bkz. `update.rs`), arayüz "hangisi yeni" sorusunu ikinci kez sormuyor.
 */
export interface ReleaseInfo {
  /** Etiketten arındırılmış sürüm: `v0.2.0` → `0.2.0`. */
  version: string;
  /** Yayın sayfasının adresi. */
  url: string;
  /** Sürüm notları (markdown, olduğu gibi). Boş olabilir. */
  notes: string;
  /**
   * Uygulama bu sürümü KENDİSİ kurabilir mi ("Güncelle ve yeniden başlat").
   *
   * `false`: yayın imzasız çıkmış, bu kopya kurulu bir paket değil (`npm
   * start`, kurulumsuz kopya) ya da paket okunamadı. O zaman yalnızca indirme
   * sayfası sunuluyor. Kararı Rust veriyor (`update::installable`).
   */
  installable: boolean;
}

/** Güncelleme indirilirken gelen ilerleme; `total` sunucu bildirmezse `null`. */
export interface UpdateProgress {
  received: number;
  total: number | null;
}

// --------------------------------------------------------------------- git

export interface GitChange {
  /** Porcelain durum harfleri, iki karakter: `" M"`, `"A "`, `"??"`. */
  status: string;
  /** Depo köküne göre yol. */
  path: string;
  /**
   * Yeniden adlandırma ya da kopyalamada ESKİ yol; başka durumda yok.
   *
   * İndeksten çıkarırken gerekiyor: yalnızca yeni adı çıkarmak eski adın
   * "silindi" kaydını indekste bırakıyor (bkz. `git.rs` `GitChange::orig_path`).
   */
  origPath?: string;
}

/**
 * nvm ile kurulu Node sürümleri — komut satırının üstündeki Node rozeti için.
 *
 * `manager` komutu belirliyor: nvm-windows'ta `nvm use` makine genelinde
 * geçerli; nvm.sh'te ise kabuğa özel, kalıcı olan `alias default`.
 */
export interface NodeEnv {
  manager: "nvm-windows" | "nvm";
  /** Kullanılan sürüm, `v` ön eki YOK (`"24.18.0"`); seçili sürüm yoksa null. */
  current: string | null;
  /** Kurulu sürümler, yeni olan başta. */
  installed: string[];
}

/** Dal seçicideki tek satır. */
export interface GitBranch {
  /** Dal adı; uzak dalda `origin/` ön eki YOK. */
  name: string;
  /** Yalnızca uzakta var olan dal için uzağın adı (`origin`); yerel dalda yok. */
  remote: string | null;
}

export interface GitInfo {
  /** Dal adı; ayrık HEAD'de `"HEAD"`. */
  branch: string;
  detached: boolean;
  ahead: number;
  behind: number;
  /**
   * Dalın yukarı akışı (`origin/main`); yoksa `null`.
   *
   * Yukarı akış SİLİNMİŞSE de (`[gone]`) `null`: arayüz iki durumu aynı ele
   * alıyor — "uzakta bunun karşılığı yok, yayınla".
   */
  upstream: string | null;
  /**
   * Depoda HİÇ commit yok. Arayüz push'u kapatıyor (gönderilecek bir şey yok);
   * commit atılabiliyor, ilk commit olarak.
   */
  unborn: boolean;
  /**
   * İndekste commit'e HAZIR dosya sayısı.
   *
   * `changes` 200'de kesiliyor, bu sayı kesilmiyor: commit düğmesi "kaç dosya
   * commit'lenecek" sorusunu yanıtlıyor ve cevap listenin görünen kısmına bağlı
   * olmamalı.
   */
  staged: number;
  /**
   * Stash'te bekleyen kayıt sayısı; Stash bölümünün başlığındaki rozet.
   *
   * Süreç başlatılmadan okunuyor (`logs/refs/stash` satır sayısı), o yüzden
   * her durum okumasıyla birlikte geliyor. Listenin kendisi ayrı ve yalnızca
   * bölüm açıkken okunuyor.
   */
  stashCount: number;
  changes: GitChange[];
  /**
   * Değişen dosyaların KESİLMEMİŞ sayısı (`changes` 200'de kesiliyor). Sekme
   * rozeti ve "seçili / toplam" bunu gösteriyor. Eski bir Rust derlemesinde
   * yok; o zaman listenin uzunluğu (`changeTotal`).
   */
  changeCount?: number;
  /**
   * Çalışma ağacının kökü (mutlak yol).
   *
   * `changes` içindeki yollar KÖKE göre; "dosyayı aç" tam yol istiyor. Kabuğun
   * bulunduğu dizinle birleştirmek, kabuk bir alt klasördeyse var olmayan bir
   * yol üretiyordu.
   */
  root: string;
  /**
   * Depo "duraklatıldı": yerel git ayarı program çalıştırabilecek bir tanım
   * taşıyor ve kullanıcı henüz güvenmedi. Bu durumda `branch`/`changes` boş;
   * arayüz git paneli yerine "Git duraklatıldı · İncele" gösterir (bkz.
   * `git_trust` arka uçta). Eski bir Rust derlemesinde yok (o zaman `undefined`).
   */
  untrusted?: boolean;
  /** Duraklatma gerekçesi: güvenli listede olmayan anahtarlar (güven diyaloğunda gösterilir). */
  untrustedKeys?: string[];
}

/** Güvenilen depo (Ayarlar › Güvenlik). `id` kayıttaki anahtar, `path` gösterilen yol. */
export interface TrustedRepo {
  id: string;
  path: string;
}

/** Stash listesindeki tek satır. */
export interface GitStash {
  /**
   * Stash commit'inin TAM karması.
   *
   * `stash@{n}` DEĞİL: `n` başka bir stash eklendikçe ya da silindikçe kayıyor
   * ve ekrandaki liste ile diskteki liste ayrışabiliyor (terminalden `git stash`
   * atıldı). Kimlik aynı stash'i gösteren tek kalıcı şey.
   */
  id: string;
  /**
   * Kullanıcının verdiği ad; verilmediyse git'in varsayılanından dal adı
   * atılmış hâli (`1a2b3c4 son commit konusu`).
   */
  name: string;
  /** Stash'in atıldığı dal; bilinmiyorsa boş. */
  branch: string;
  /** Unix saniyesi. */
  time: number;
  /** Ad kullanıcının verdiği bir ad mı; `false` ise git'in `WIP on …` varsayılanı. */
  named: boolean;
}

/** Bir stash'in içindeki dosya. */
export interface StashFile {
  /** Porcelain benzeri iki karakter: `"M "`, `"A "`, `"D "`, `"R "`; takipsizde `"??"`. */
  status: string;
  path: string;
  /** `-u` ile alınmış takipsiz dosya (stash'in üçüncü ebeveyninde). */
  untracked: boolean;
  /** Yeniden adlandırmada eski yol. */
  origPath?: string;
}

/** Bir stash'in dosyaları ve TOPLAM dosya sayısı (liste kesilmiş olabilir). */
export interface StashFiles {
  files: StashFile[];
  total: number;
}

/** Gönderilecek (henüz uzakta olmayan) tek commit. */
export interface GitCommitSummary {
  /** TAM karma; dosya listesi ve fark bununla isteniyor. */
  id: string;
  /** Git'in kısalttığı karma (7+ hane). */
  short: string;
  author: string;
  /** Unix saniyesi (commit zamanı). */
  time: number;
  /** İletinin ilk satırı. */
  subject: string;
}

/**
 * Push'un göndereceği commit'ler, en yeni başta, ve TOPLAM sayı.
 *
 * Liste 100'de kesiliyor, `total` kesilmiyor (uzağı olmayan bir depoyu
 * yayınlamak bütün geçmişi göndermek demek). Commit'in dosyaları stash'inkiyle
 * aynı biçimde geliyor (`StashFiles`).
 */
export interface GitOutgoing {
  commits: GitCommitSummary[];
  total: number;
}

// ------------------------------------------------------------------ geçmiş

export interface HistoryEntry {
  id: string;
  command: string;
  tabId: string;
  groupId: string;
  profileId: string;
  cwd: string | null;
  startedAt: number;
  durationMs: number | null;
  exitCode: number | null;
  source: string;
}

export interface HistoryFilter {
  tabId?: string | null;
  groupId?: string | null;
  /** İçinde geçen metin; komutta ve dizinde aranıyor. */
  query?: string | null;
  /** Komutu TAM OLARAK bu olan kayıtlar (büyük/küçük harf dahil). */
  command?: string | null;
  onlySucceeded?: boolean | null;
  dedupe?: boolean;
  limit?: number;
  offset?: number;
}

export interface HistoryPage {
  entries: HistoryEntry[];
  total: number;
  grandTotal: number;
}

export interface HistoryStats {
  total: number;
  succeeded: number;
  failed: number;
  running: number;
  fileBytes: number;
  oldestAt: number | null;
}

export interface NewHistoryEntry {
  command: string;
  tabId: string;
  groupId: string;
  profileId: string;
  cwd?: string | null;
  source?: string;
}

// --------------------------------------------------------------- favoriler

export interface Favorite {
  id: string;
  command: string;
  label: string | null;
  note: string | null;
  /**
   * Yalnızca bu SEKME grubunda gösterilsin. null = her yerde.
   *
   * `folder` ile karıştırmayın: bu bir SÜZGEÇ (nerede görünsün), öteki bir
   * DÜZEN (listede hangi başlık altında).
   */
  groupId: string | null;
  /**
   * Favorinin klasörü; liste bu başlıkla gruplanıyor. null = gruplanmamış.
   *
   * Serbest metin ve ayrı bir varlık değil — klasör listesi favorilerden
   * türetiliyor (bkz. `lib/favoriteGroups.ts`).
   */
  folder: string | null;
  /** Bu klasörde çalıştırılsın. null = aktif sekmenin klasörü. */
  cwd: string | null;
  /**
   * Komut kutusunda bu favoriyi çalıştıran kısaltma (`nrb`); yoksa null.
   *
   * Tek sözcük ve favoriler arasında tekil — kural ve gerekçesi
   * `lib/aliases.ts` ile Rust `favorites.rs` içinde.
   */
  alias: string | null;
  createdAt: number;
  usedCount: number;
  lastUsedAt: number | null;
}

export interface NewFavorite {
  command: string;
  label?: string | null;
  note?: string | null;
  groupId?: string | null;
  folder?: string | null;
  cwd?: string | null;
  alias?: string | null;
}

/**
 * Düzenlenebilir alanlar. Alanın yokluğu "dokunma", `null` değeri ise
 * "temizle" anlamına geliyor — Rust tarafındaki `Option<Option<T>>` ile eşleşir.
 */
export interface FavoritePatch {
  command?: string;
  label?: string | null;
  note?: string | null;
  groupId?: string | null;
  folder?: string | null;
  cwd?: string | null;
  alias?: string | null;
}

// ----------------------------------------------------------- import/export

export interface ExportOptions {
  includeSettings: boolean;
  includeWorkspace: boolean;
  includeHistory: boolean;
  includeFavorites: boolean;
  includeScrollback: boolean;
  portablePaths: boolean;
}

export interface ExportSummary {
  path: string;
  bytes: number;
  profiles: number;
  groups: number;
  tabs: number;
  history: number;
  favorites: number;
  scrollback: number;
}

export type ImportMode = "skip" | "replace" | "merge";

export interface ImportOptions {
  settings: ImportMode;
  workspace: ImportMode;
  history: ImportMode;
  favorites: ImportMode;
  scrollback: boolean;
}

export interface ImportNote {
  level: "fixed" | "warn" | string;
  subject: string;
  message: string;
}

export interface BundleInfo {
  path: string;
  version: number;
  exportedAt: number;
  appVersion: string;
  machine: string;
  portablePaths: boolean;
  hasSettings: boolean;
  hasWorkspace: boolean;
  profiles: number;
  groups: number;
  tabs: number;
  history: number;
  favorites: number;
  scrollback: number;
  notes: ImportNote[];
  /** Dosyadaki profillerin çalıştırdığı komutlar; ön izlemede açıkça gösteriliyor. */
  profileList: ProfilePreview[];
  /** Ortam değişkeni taşıyan gruplar; değişkenler gruptaki her sekmenin kabuğuna veriliyor. */
  groupEnvList: GroupPreview[];
}

export interface GroupPreview {
  name: string;
  envKeys: string[];
}

export interface ProfilePreview {
  name: string;
  kind: ShellKind;
  shell: string;
  args: string[];
  envKeys: string[];
}

export interface ImportResult {
  settingsApplied: boolean;
  workspaceApplied: boolean;
  profilesAdded: number;
  groupsAdded: number;
  historyAdded: number;
  favoritesAdded: number;
  scrollbackAdded: number;
  notes: ImportNote[];
}

/** Oturumları okunabilen AI araçları (Rust `agents::Tool`). */
export type AgentTool = "claude" | "codex" | "gemini" | "grok" | "qwen";

/** Bir AI aracının diskteki oturumu ("Sessions" bölümünün bir satırı). */
export interface AgentSession {
  tool: AgentTool;
  /** Aracın kendi kimliği; sürdürme komutuna giriyor. */
  id: string;
  /** Aracın verdiği ad, yoksa ilk istem. */
  title: string | null;
  cwd: string;
  /** `cwd`nin karşılaştırma anahtarı (bağlar ve harf büyüklüğü çözülmüş). */
  folderKey: string;
  /** Ait olduğu proje; ana klasör gibi yerlerde yok. */
  root: string | null;
  rootKey: string | null;
  branch: string | null;
  createdAt: number;
  updatedAt: number;
  /**
   * Nerede açılmış: terminalde, masaüstü uygulamasında / IDE'de ya da arka planda
   * (İşler sayfası, `claude --bg`).
   */
  origin: "terminal" | "app" | "background";
  /**
   * Şu anda bir süreçte açıksa nerede: aracın masaüstü uygulamasında (`app`), bir
   * terminalde ya da IDE'de (`elsewhere`; uygulamada da açık olabilir). İşin
   * session'ı `background`: sürdürmek ona bağlanıyor, ikinci bir kopya açmıyor.
   */
  open: "background" | "app" | "elsewhere" | null;
  /** Açık oturum çalışıyor mu, kullanıcıyı mı bekliyor; boşta ya da bilinmiyorsa null. */
  activity: "busy" | "waiting" | null;
  /** Klasörü artık yok. */
  missing: boolean;
}

/** Bir sekme klasörünün karşılaştırma anahtarları. */
export interface AgentFolder {
  path: string;
  folderKey: string;
  root: string | null;
  rootKey: string | null;
}

export interface AgentScan {
  /** Sonraki taramaya geri verilen özet; değişiklik yoksa liste gelmiyor. */
  revision: string;
  /** Bu makinede kayıt klasörü olan araçlar. */
  tools: AgentTool[];
  folders: AgentFolder[];
  sessions: AgentSession[];
}

/** Oturumu gösteren çift; arka uca yol değil bu gidiyor. */
export type SessionRef = Pick<AgentSession, "tool" | "id">;

/** Konuşmanın bir mesajı; araç çağrıları ve düşünceler gelmiyor. */
export interface AgentMessage {
  author: "user" | "agent";
  text: string;
  at: number | null;
}

/** Bir sekmenin ön planında çalışan AI aracı. */
export interface AgentRunning {
  tabId: string;
  tool: AgentTool;
  /** Aracın bildirdiği açık oturum; bildirmiyorsa null. */
  sessionId: string | null;
  /** Aracın çalışma klasörünün anahtarı; okunamadıysa null. */
  folderKey: string | null;
}

/** Güncellemeden hemen önce bir sekmede açık olan araç (`lib/agentReopen.ts`). */
export interface AgentOpenTool extends AgentRunning {
  /** Konuşması diskte mi; hiç istem verilmemiş Claude sürdürülemiyor. */
  saved: boolean;
  /** Aracın argümanları, programın adı hariç; okunamadıysa boş. */
  args: string[];
  /** Aracın açıldığı klasör; okunamadıysa null. */
  cwd: string | null;
}

/** Bir sekmedeki Claude turunu bitirdi. */
export interface TurnEnded {
  tabId: string;
  sessionId: string;
}

/** Bir sürecin dinlediği port. */
export interface OpenPort {
  port: number;
  /** Ağdaki başka cihazlar da erişebiliyor. */
  exposed: boolean;
  pid: number;
  /** Sürecin adı; okunamıyorsa boş. */
  process: string;
  /** Portu açan sekme. */
  tabId: string | null;
  /** Sürecin çalıştırdığı proje. */
  folder: string | null;
  /** N-Terminal'in kendisi (MCP sunucusu). */
  own: boolean;
  /** İşletim sisteminin süreci. */
  system: boolean;
  /** Süreci çalıştıran Windows hizmeti: anahtarı ve gösterilen adı. */
  service?: { name: string; display: string };
  /** Ağa açılamıyor: veritabanı, hizmet, işletim sistemi, N-Terminal'in kendisi. */
  sealed?: boolean;
}

/** Bu bilgisayarın ağdaki adresi ve ağa açılan uygulamalar (`lan::Status`). */
export interface LanStatus {
  /** Ağa bağlı değilse `null`. */
  address: string | null;
  open: LanShared[];
}

export interface LanShared {
  /** Sunucunun portu. */
  port: number;
  /** Ağdaki portu; aynısı doluysa başka bir port. */
  at: number;
  /** Sayfası çağırdığı için birlikte açılanlar. */
  with: number[];
}

/** Ağa açma isteğinin sonucu (`lan::Opened`). */
export type LanOpened =
  | { kind: "open" | "blocked" | "locked" | "notHttp" | "offline" }
  /** Önce sorulacak; `public` değilse ağın türü bilinmiyor. */
  | { kind: "ask"; network: string; public: boolean };

/** Port kapatma isteğinin sonucu (`ports::Killed`). */
export type Killed = "closed" | "needsAdmin" | "declined" | "dependents";

/** Klasördeki dosyalardan tanınan proje. */
export interface Project {
  path: string;
  /** Başlatan ve derleyenlerin en uygunu önce. */
  commands: string[];
  /** `package.json` betiği komutu → çalıştırdığı satır: `npm run dev` → `vite`. */
  scripts: Record<string, string>;
  /** Bulunduğu istek klasörleri (sıra numaraları). */
  sources: number[];
}

/** MCP'nin komut çalıştırma izni: kapalı, her seferinde sor, sormadan. */
export type McpRun = "off" | "ask" | "on";

export interface McpConfig {
  enabled: boolean;
  port: number;
  read: boolean;
  write: boolean;
  run: McpRun;
}

/** Rust'tan gelen araç çağrısı; jeton, izin ve argüman türleri denetlenmiş. */
export interface McpCall {
  id: number;
  tool: string;
  args: Record<string, unknown>;
  run: McpRun;
}

export interface McpStatus {
  config: McpConfig;
  running: boolean;
  url: string;
  /** Sunucu açılamadıysa sebebi (ör. port dolu). */
  error: string | null;
}

// ------------------------------------------------------------------- işler
// Rust karşılığı `jobs.rs`, `claude_bg.rs` ve `job_runner.rs`.

/** İşin çalışacağı yer: yeni session, projedeki önceki işinki ya da seçilen. */
export type JobPlace = "new" | "previous" | "session";
/** `default`: Claude'un kendi varsayılanı. */
export type JobPermission = "default" | "edits" | "ask" | "plan";
export type JobModel = "fable" | "opus" | "sonnet" | "haiku";

/** Kullanıcının formda verdiği iş. */
export interface JobTask {
  title: string;
  text: string;
  cwd: string;
  groupId: string | null;
  place: JobPlace;
  /** `place` "session" iken. */
  sessionId: string | null;
  permission: JobPermission;
  model: JobModel | null;
  /** Süre sınırı (dakika); 0 sınırsız. */
  limitMin: number;
  /** Claude'a ayrıca söylenen; iş metnine karışmıyor. */
  note: string;
  withPrevious: boolean;
  askFirst: boolean;
}

export type JobState =
  | "queued"
  | "starting"
  | "running"
  | "question"
  | "permission"
  | "plan"
  /** Kullanım sınırı doldu. */
  | "limit"
  | "notReady"
  /** Sürdürülecek session başka bir yerde açık. */
  | "sessionOpen"
  | "failed"
  | "interrupted"
  | "stopped"
  | "done"
  | "skipped"
  /** Claude tanınmayan bir durum bildirdi. */
  | "unknown";

/** Başlamamış işin beklediği. */
export type JobWait =
  | "turn"
  | "paused"
  | "approval"
  | "limit"
  /** Aynı anda çalışan proje sınırı. */
  | "slot"
  /** Klasörde başka bir Claude çalışıyor. */
  | "folder"
  | "session"
  | "retry";

export type JobProblemCode =
  | "missing"
  | "old"
  | "login"
  | "disabled"
  | "folder"
  | "trust"
  /** Sürdürülecek konuşma silinmiş. */
  | "talk"
  /** Sürdürülecek session Claude'un kendi çalışma ağacında. */
  | "worktree"
  | "gone"
  | "stoppedElsewhere"
  | "lost"
  /** Turu kapandı ama iş sürer görünüyor. */
  | "quiet"
  | "byYou"
  | "timeLimit"
  | "timeout"
  /** Claude'un kendi iletisi (`text`). */
  | "claude";

export interface JobProblem {
  code: JobProblemCode;
  text: string;
}

/** Listedeki iş; uzun metinler `JobDetail`de. */
export interface JobView {
  id: string;
  title: string;
  cwd: string;
  groupId: string | null;
  /** Projenin anahtarı: aynı depo ya da iç içe klasörler tek proje. */
  project: string;
  projectPath: string;
  state: JobState;
  wait: JobWait | null;
  /** Beklediği iş. */
  ahead: string | null;
  /** Bir istek yolda; düğmeler bekliyor. */
  busy: boolean;
  problem: JobProblem | null;
  sessionId: string | null;
  /** Session'ı bir sekmede ya da başka bir pencerede açık. */
  open: boolean;
  /** Klasörde başka bir Claude da çalışıyor. */
  crowded: boolean;
  place: JobPlace;
  targetId: string | null;
  askFirst: boolean;
  limitMin: number;
  createdAt: number;
  startedAt: number | null;
  /** Claude'un son hareketi. */
  movedAt: number | null;
  /** Kullanım sınırı bu anda sıfırlanıyor ve iş kendiliğinden sürecek. */
  resetsAt: number | null;
  /** Çalıştığı süre; bekleme ve uyku sayılmıyor. */
  workedMs: number;
  tokens: number;
}

/** Sıra neden değiştirilemiyor ya da saklanamıyor. */
export type JobsTrouble =
  /** Başka bir N-Terminal yürütüyor. */
  | "elsewhere"
  /** Dosyası şu an okunamıyor. */
  | "unreadable"
  /** Dosyasını daha yeni bir N-Terminal yazmış. */
  | "newer"
  /** Diske yazılamıyor; yeniden deneniyor, sıra yürüyor. */
  | "unsaved";

export interface JobsView {
  /** Yalnızca gösteriliyor, değişiklik yapılamıyor (bkz. `trouble`). */
  readOnly: boolean;
  trouble: JobsTrouble | null;
  /** Görüntünün anı; çalışan işin süresi buradan ilerliyor. */
  at: number;
  paused: boolean;
  /** Açılışta duraklatıldıysa uygulama kapalıyken bitenlerin adları. */
  reopened: string[] | null;
  jobs: JobView[];
}

export interface JobQuestion {
  question: string;
  /** Birden çok seçenek işaretlenebiliyor. */
  multi: boolean;
  options: { label: string; description: string }[];
}

export interface JobDetail {
  task: JobTask;
  /** Claude'un son mesajı. */
  said: string;
  result: string | null;
  questions: JobQuestion[];
  plan: string | null;
  /** İzin beklenen araç ve neyle çalışacağı. */
  tool: { name: string; detail: string } | null;
  /** Claude'a verilememiş yanıt. */
  send: string | null;
}

/** `restore`: son çıkarılan işi geri alır. */
export type JobAct =
  | "start"
  | "stop"
  | "resume"
  | "answer"
  | "finish"
  | "skip"
  | "remove"
  | "restore";

export interface JobNotice {
  kind:
    | "question"
    | "permission"
    | "plan"
    | "approval"
    /** Kendiliğinden ilerlemeyecek. */
    | "stuck"
    /** Projenin bütün işleri bitti. */
    | "allDone"
    | "stopFailed";
  jobId: string;
  title: string;
  groupId: string | null;
  projectPath: string;
  problem: JobProblem | null;
  /** Sorunun, komutun ya da sonucun ilk satırı. */
  text: string;
}

/** Klasörün projesi ve oraya verilecek işin beklemeden başlayıp başlamayacağı. */
export interface JobSpot {
  project: string;
  projectPath: string;
  /** İşin çalışacağı klasör: deponun kökü, depo değilse klasörün kendisi. */
  folder: string;
  free: boolean;
}

/** İşler için gerekenlerin hangileri tamam. */
export interface JobSetup {
  installed: boolean;
  /** Kurulu sürüm yeterince yeni. */
  recent: boolean;
  version: string | null;
  login: boolean;
  /** Claude'un arka plan session'ları kapatılmış. */
  disabled: boolean;
  /** Klasör Claude'a tanıtılmış. */
  trusted: boolean;
}

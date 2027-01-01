/**
 * Arayüz metinleri: `[Türkçe, English]`.
 *
 * Anahtar biçimi `alan.ad`. `{ad}` yer tutucuları `t(key, { ad: … })` ile
 * dolduruluyor. Sayılı ifadeler `.one` / `.other` çiftiyle tanımlı — bkz.
 * `i18n.ts` içindeki `tp()`.
 *
 * Yeni metin eklerken iki dili birlikte yazın: `as const satisfies` tek dilli
 * girdiyi derlemede yakalıyor.
 */
export const MESSAGES = {
  // ------------------------------------------------------------ genel/ortak
  "theme.nterminalDark": ["N-Terminal Koyu", "N-Terminal Dark"],
  "theme.windowsTerminal": ["Windows Terminal", "Windows Terminal"],
  "theme.oneHalfDark": ["One Half Koyu", "One Half Dark"],
  "theme.solarizedLight": ["Solarized Açık", "Solarized Light"],
  "theme.nterminalLight": ["N-Terminal Açık", "N-Terminal Light"],
  // Tema değil, iki tema arasında seçim: sistem açık görünümdeyse Açık,
  // koyudaysa Koyu (bkz. `themes.ts` SYSTEM_THEME).
  "theme.system": ["Sistemi izle", "Match system"],

  "store.settingsReset": [
    "Ayarlar varsayılanlara döndürüldü",
    "Settings restored to defaults",
  ],
  "store.lastGroup": ["En az bir grup kalmalı", "At least one group must remain"],
  "store.groupHasLocked": [
    "Bu grupta {n} kilitli sekme var — önce kilitlerini kaldırın",
    "This group has {n} locked tabs — unlock them first",
  ],
  "store.favoriteGroupAdded": ["Favori gruplara eklendi", "Added to favorite groups"],
  "store.favoriteGroupRemoved": ["Favori gruptan çıkarıldı", "Removed from favorite groups"],
  "store.noProfiles": [
    "Tanımlı kabuk profili yok — Ayarlar › Profiller",
    "No shell profile defined — Settings › Profiles",
  ],
  "store.tabLocked": [
    "Sekme kilitli — kapatmak için kilidi kaldırın",
    "The tab is locked — unlock it to close",
  ],
  "store.tabLockedCwd": [
    "Sekme kilitli — klasör değiştirmek için kilidi kaldırın",
    "The tab is locked — unlock it to change directory",
  ],
  "store.tabLockedOn": [
    "Sekme kilitlendi — klasör de sabit",
    "Tab locked — the directory is fixed too",
  ],
  "store.tabLockedOff": ["Sekme kilidi kaldırıldı", "Tab unlocked"],
  "store.skippedLocked.one": [
    "{n} kilitli sekme kapatılmadı",
    "{n} locked tab was not closed",
  ],
  "store.skippedLocked.other": [
    "{n} kilitli sekme kapatılmadı",
    "{n} locked tabs were not closed",
  ],
  "store.favoriteRemoved": ["Favoriden kaldırıldı", "Removed from favorites"],
  "store.favoriteAdded": ["Favorilere eklendi", "Added to favorites"],
  "store.noActiveTerminal": ["Etkin bir terminal yok", "No active terminal"],
  "group.newName": ["Grup {n}", "Group {n}"],

  "common.close": ["Kapat", "Close"],
  "common.loading": ["Yükleniyor…", "Loading…"],
  // Yol kopyalandı bildirimi İKİ yerden geliyor: değişiklik listesindeki dosya
  // satırı ve komut şeridindeki dizin rozeti. Aynı metnin iki anahtarı olması,
  // birini değiştirip ötekini unutmanın yolu.
  "common.pathCopied": ["Yol kopyalandı", "Path copied"],
  "dirs.search": ["Klasör ara…", "Search directories…"],
  // Ctrl+P'nin ad sekmesi. Kutu NEYİ aradığını söylüyor; NEREDE aradığını
  // şeridin sağındaki dizin rozeti (`files.rootTitle`).
  // Kalıp da yazılabiliyor (`lib/fileGlob.ts`); ipucu bunu söylüyor, yoksa
  // `*.tsx` denemek kimsenin aklına gelmiyor.
  "files.search": ["Dosya adı ya da *.tsx gibi bir kalıp yazın…", "Type a file name or a pattern like *.tsx…"],
  "app.searchFiles": ["Dosya ara", "Search files"],
  "app.searchTitle": [
    "Bulunduğun dizinde dosya ara ({keys})",
    "Search files in the current directory ({keys})",
  ],
  // İpucunun ikinci yarısı; içerik kısayolu tanımsızsa (ayar dosyasından
  // silinmiş) hiç yazılmıyor — boş bir "()" göstermesin.
  "app.searchTextTitle": ["Dosyaların içinde ara ({keys})", "Search inside files ({keys})"],
  "files.rootTitle": ["Aranan dizin: {path}", "Searching in: {path}"],
  // Boş sorgunun bölümleri ve dağınık eşleşmelerin ayracı (bkz. `fileSections`).
  "files.changed": ["Değişenler", "Changed"],
  "files.recent": ["Son açılanlar", "Recently opened"],
  "files.all": ["Tüm dosyalar", "All files"],
  "files.near": ["Yakın eşleşmeler", "Close matches"],
  // Görüntüleyicide açık dosyanın satırındaki rozet.
  "files.openTag": ["açık", "open"],
  "files.results.one": ["{n} sonuç", "{n} result"],
  "files.results.other": ["{n} sonuç", "{n} results"],
  // Liste iki yüz satırda kesiliyor; kesildiyse sayı "en az" diyor.
  "files.resultsCapped": ["{n}+ sonuç", "{n}+ results"],
  "files.reading": ["{dir} okunuyor…", "Reading {dir}…"],
  "files.none": ["{dir} altında dosya yok", "No files under {dir}"],
  "files.noMatch": ["“{query}” adında dosya yok", "No file name matches “{query}”"],
  "files.lookedAt.one": ["{dir} altındaki {n} dosyaya bakıldı", "Looked at {n} file under {dir}"],
  "files.lookedAt.other": ["{dir} altındaki {n} dosyaya bakıldı", "Looked at {n} files under {dir}"],
  "files.noDirDetail": [
    "Etkin sekmenin kabuğu bulunduğu dizini henüz bildirmedi",
    "The active tab's shell hasn't reported its directory yet",
  ],
  "files.searchNames": ["Dosya adlarında ara", "Search file names"],
  // Alt şeridin tuş açıklamaları: her biri bir TUŞ ROZETİNİN ardından geliyor
  // ("[↩] aç"), cümle başı değil — öneri listesindeki `suggest.hint*` gibi.
  "files.hintNav": ["gez", "navigate"],
  "files.hintOpen": ["aç", "open"],
  "files.hintInsert": ["yolu ekle", "insert path"],
  "files.hintContent": ["içerikte ara", "search contents"],
  "files.hintClose": ["kapat", "close"],
  "action.filePalette": ["Dosya ara", "Search files"],
  // Dosyaların İÇİNDE arama: paletin ikinci sekmesi ve dosya sütunundaki
  // aramanın ikinci kipi. Arama Rust'ta (`search.rs`); sınırlar söyleniyor.
  "action.textSearch": ["Dosyaların içinde ara", "Search in files"],
  "search.modeLabel": ["Arama türü", "Search type"],
  "search.byName": ["Dosya adı", "File name"],
  "search.byContent": ["Dosya içeriği", "File content"],
  // Dosya sütunu dar: aynı iki kip kısa adlarıyla.
  "search.nameShort": ["Dosya", "File"],
  "search.contentShort": ["İçerik", "Content"],
  "search.contentPlaceholder": ["Dosyaların içinde ara…", "Search inside files…"],
  "search.caseSensitive": ["Büyük/küçük harfe duyarlı", "Match case"],
  "search.wholeWord": ["Yalnızca tam sözcük", "Match whole word"],
  "search.regex": ["Düzenli ifade", "Use regular expression"],
  "search.searching": ["Aranıyor…", "Searching…"],
  "search.noMatch": ["Eşleşme yok", "No matches"],
  "search.matches.one": ["{n} eşleşme", "{n} match"],
  "search.matches.other": ["{n} eşleşme", "{n} matches"],
  "search.files.one": ["{n} dosya", "{n} file"],
  "search.files.other": ["{n} dosya", "{n} files"],
  "search.truncated": [
    "Yalnızca ilk {n} satır gösteriliyor — aramayı daraltın",
    "Only the first {n} lines are shown — narrow the search",
  ],
  "search.filesCapped": [
    "Klasör çok büyük: yalnızca ilk 20.000 dosyaya bakıldı",
    "The folder is very large: only the first 20,000 files were searched",
  ],
  "search.skippedLarge.one": [
    "2 MB'tan büyük {n} dosyaya bakılmadı",
    "{n} file larger than 2 MB was skipped",
  ],
  "search.skippedLarge.other": [
    "2 MB'tan büyük {n} dosyaya bakılmadı",
    "{n} files larger than 2 MB were skipped",
  ],
  "search.gitIgnored": ["Git'in yok saydığı dosyalar aranmadı", "Files ignored by git were not searched"],
  "search.badRegex": ["Geçersiz düzenli ifade: {detail}", "Invalid regular expression: {detail}"],
  "search.failed": ["Arama yapılamadı: {detail}", "Search failed: {detail}"],
  "search.lineTitle": ["{path} — {line}. satır", "{path} — line {line}"],
  // Paletin içerik sekmesi: alt şeritteki tuş açıklamaları (`files.hint*` gibi
  // parça) ve boş / sonuçsuz / süren aramanın ortadaki yazıları.
  "search.hintOpenLine": ["o satırda aç", "open at line"],
  "search.hintNames": ["dosya adları", "file names"],
  "search.emptyTitle": ["Aranacak metni yazın", "Type the text to search for"],
  "search.emptyWhere": ["{dir} altındaki dosyaların içinde aranır", "Searches inside the files under {dir}"],
  "search.groupsHint": ["{keys} ile dosyadan dosyaya atlayın", "Use {keys} to jump between files"],
  "search.searchingIn": ["{dir} içinde aranıyor…", "Searching {dir}…"],
  "search.noMatchIn": ["“{query}” hiçbir dosyada geçmiyor", "“{query}” doesn't appear in any file"],
  // Eşleşme yokken açık bir seçeneği kapatan düğmeler: basınca ne olacağını söylüyor.
  "search.offCase": ["Büyük/küçük harfi önemseme", "Ignore case"],
  "search.offWord": ["Sözcük içinde de ara", "Match inside words"],
  "search.offRegex": ["Düz metin olarak ara", "Search as plain text"],
  "dirs.parent": ["Üst klasör", "Parent directory"],
  "dirs.empty": ["Alt klasör yok", "No subdirectories"],
  "dirs.open": ["Klasör değiştir", "Change directory"],
  "dirs.copyPath": ["Klasör yolunu kopyala", "Copy folder path"],
  "dirs.lockedTitle": [
    "Sekme kilitli — klasör sabit",
    "The tab is locked — the directory is fixed",
  ],
  "app.changes": ["Değişiklikler", "Changes"],
  "app.files": ["Dosyalar", "Files"],
  "app.filesTitle": [
    "Bulunduğun dizinin dosya ağacı",
    "File tree of the current directory",
  ],
  "app.filesCloseTitle": ["Dosya ağacını kapat", "Close the file tree"],
  "app.sidebarHide": ["Kenar çubuğunu gizle", "Hide sidebar"],
  "app.sidebarShow": ["Kenar çubuğunu göster", "Show sidebar"],
  "tree.noDir": ["Dizin bilinmiyor", "Directory unknown"],
  "tree.empty": ["Boş klasör", "Empty folder"],
  // Dosya sütununun kendi arama kutusu. Ağaç tembel yüklendiği için arama
  // ağacı süzmüyor, düz bir eşleşme listesi gösteriyor (bkz. `FileSearch`).
  "tree.searchPlaceholder": ["Dosyalarda ara…", "Search files…"],
  "tree.noMatch": ["Eşleşen dosya yok", "No matching files"],
  // Arama kutusu başlıktaki düğmeyle açılıyor; sürekli yer kaplamıyor.
  "tree.searchOpen": ["Dosyalarda ara", "Search files"],
  "tree.searchClose": ["Aramayı kapat", "Close search"],
  // Toplu katlama. "Tümünü genişlet" YOK ve olamaz: ağaç tembel yüklendiği
  // için "tümü" tüm dizin ağacını diskten yürümek demek. İkinci durum bu
  // yüzden "geri aç" — daraltmadan önce açık olanları geri getiriyor.
  "tree.collapseAll": ["Tüm klasörleri daralt", "Collapse all folders"],
  "tree.reopen": ["Klasörleri geri aç", "Reopen folders"],
  // Klasörün sağındaki nokta: içinde değişen dosya var (bkz. `lib/treeMarks.ts`).
  "tree.changedInside": ["İçinde değişiklik var", "Contains changes"],
  // Görüntüleyici ağacın YANINDA açılıyor; "geri" yok, yalnızca dosya kapanıyor.
  "viewer.close": ["Dosyayı kapat", "Close file"],
  // Görsel önizlemesi (PNG, JPEG, SVG…; bkz. `lib/images.ts`).
  "viewer.imageFailed": [
    "Görsel gösterilemedi — biçimi burada desteklenmiyor olabilir",
    "Could not show the image — its format may not be supported here",
  ],
  "viewer.imageTooLarge": [
    "Görsel çok büyük ({size}) — 20 MB'a kadar olanlar önizleniyor",
    "The image is too large ({size}) — images up to 20 MB are previewed",
  ],
  "viewer.zoomFit": ["Sığdır", "Fit to view"],
  "viewer.zoomActual": ["Gerçek boyut", "Actual size"],
  "viewer.zoomPercent": ["%{n}", "{n}%"],
  // SVG hem resim hem metin: önizleme ile kaynak arasında geçiş.
  "viewer.showSource": ["Kaynağı göster", "Show source"],
  "viewer.showPreview": ["Önizlemeyi göster", "Show preview"],
  "viewer.revealOutside": [
    "{line}. satır gösterilen ilk 512 KB'ın dışında kaldı",
    "Line {line} is beyond the first 512 KB shown",
  ],
  "viewer.unsaved": ["Kaydedilmemiş değişiklikler var", "Unsaved changes"],
  "viewer.cannotEdit": [
    "Bu dosya burada düzenlenemiyor: ikili, yarım megabayttan büyük ya da satır sonları karışık",
    "This file cannot be edited here: binary, larger than half a megabyte, or mixed line endings",
  ],
  // Fark aynı alanda, dosyanın yerinde (bkz. `FileDiff`).
  "viewer.showDiff": ["Farkları göster", "Show changes"],
  "viewer.hideDiff": ["Dosyaya dön", "Back to the file"],
  "viewer.noChanges": ["Bu dosyada değişiklik yok", "This file has no changes"],
  "viewer.notInRepo": [
    "Bu dosya açık klasörün git deposunda değil",
    "This file is not in the open folder's git repository",
  ],
  "viewer.failed": ["Dosya okunamadı", "Could not read the file"],
  "viewer.binary": ["İkili dosya — içerik gösterilmiyor", "Binary file — contents not shown"],
  "viewer.truncated": [
    "Dosyanın ilk 512 KB'ı gösteriliyor; devamı kesildi",
    "Showing the first 512 KB of the file; the rest is cut off",
  ],
  "git.clean": ["Değişiklik yok", "No changes"],
  "git.noRepo": ["Bu klasör bir git deposu değil", "This folder is not a git repository"],
  // Güven kapısı: yerel git ayarı program çalıştırabilecek bir tanım taşıyan
  // depoda rozet yerine bu gösterge çıkıyor (bkz. `git_trust`, `TrustGate`).
  "git.paused": ["Git duraklatıldı", "Git paused"],
  "git.pausedTitle": [
    "Bu depoda git özellikleri, siz depoya güvenene kadar duraklatıldı. İncelemek için tıklayın.",
    "Git features are paused for this repository until you trust it. Click to review.",
  ],
  "git.review": ["İncele", "Review"],
  "trust.title": ["Bu depoya güveniyor musunuz?", "Do you trust this repository?"],
  "trust.lead": [
    "Bir deponun kendi git ayarları, durumu okunurken bu bilgisayarda program çalıştırabilir. Siz güvenene kadar dal, değişiklikler ve farklar kapalı.",
    "A repository's own git settings can run programs on this computer while its status is being read. Branch, changes and diffs stay off until you trust it.",
  ],
  "trust.found": ["Neden soruyoruz:", "Why we're asking:"],
  "trust.downloaded": [
    "Depo git ile klonlanmamış, internetten indirilmiş",
    "The repository was downloaded from the internet, not cloned with git",
  ],
  "trust.unreadable": ["Git ayar dosyası okunamadı", "The git config file could not be read"],
  "trust.note": [
    "Terminal her zamanki gibi çalışır. Güvenirseniz bu depo bir daha sorulmaz; Ayarlar › Güvenlik'ten geri alabilirsiniz.",
    "The terminal works as usual. If you trust it, you won't be asked again for this repository; you can undo this in Settings › Security.",
  ],
  "trust.deny": ["Güvenme", "Don't trust"],
  "trust.allow": ["Güven ve aç", "Trust and enable"],
  "trust.manageTitle": ["Güvenilen depolar", "Trusted repositories"],
  "trust.empty": ["Henüz güvenilen depo yok.", "No trusted repositories yet."],
  "trust.forget": ["Çıkar", "Remove"],
  "trust.forgetTitle": [
    "Git bu depoda yeniden duraklatılır ve size sorulur",
    "Git is paused in this repository again and you are asked",
  ],
  "trust.forgotten": ["Depo güvenilenlerden çıkarıldı", "Repository removed from trusted list"],
  "git.unsafeBranch": [
    "Bu dal adı kabuğa güvenle yazılamıyor, dal değiştirilmedi",
    "This branch name cannot be passed to the shell safely, branch not switched",
  ],
  "git.noDiff": ["Gösterilecek fark yok", "No diff to show"],
  "git.modified": ["Değişti", "Modified"],
  "git.added": ["Eklendi", "Added"],
  "git.deleted": ["Silindi", "Deleted"],
  "git.renamed": ["Yeniden adlandırıldı", "Renamed"],
  // "Takipsiz" ne dediği anlaşılmıyordu: git'in henüz izlemediği, yani
  // depoya hiç eklenmemiş dosya. Tam sıfat yerine durumu söylüyoruz.
  // "Takip edilmiyor" tek basina anlasilmadi: kullanici "bu ne demek, git add
  // yapilmamis mi?" diye sordu. Cevap evet; ipucu artik onu yaziyor.
  "git.untracked": [
    "Takip edilmiyor — henüz git add yapılmamış",
    "Untracked — not added to git yet",
  ],
  "git.copyPath": ["Dosya yolunu kopyala", "Copy file path"],
  // IntelliJ / WebStorm'daki gibi ayrı pencere: solda HEAD, sağda çalışma ağacı.
  "git.openDiffWindow": ["Farkı yeni pencerede göster", "Show diff in a new window"],

  // ------------------------------------------------------------ fark penceresi
  //
  // İngilizce metinler IntelliJ'in KENDİ metinleri (DiffBundle, ActionsBundle,
  // VcsBundle) — pencere IntelliJ'in birebir karşılığı olsun diye; eylem adları
  // bu yüzden onun yazımıyla (başlık biçimi). Türkçesi cümle biçiminde.
  "diff.prevDifference": ["Önceki fark", "Previous Difference"],
  "diff.nextDifference": ["Sonraki fark", "Next Difference"],
  "diff.openInEditor": ["Düzenle", "Edit Source"],
  "diff.stopEditing": ["Düzenlemeyi kapat", "Stop Editing"],
  "diff.editing": ["Düzenleniyor", "Editing"],
  "diff.readOnlyEditHint": ["Salt okunur — düzenlemek için kaleme basın", "Read-only — press the pencil to edit"],
  // Fark penceresinin araç çubuğu ve dosya görüntüleyicisi ortak.
  "edit.edit": ["Düzenle", "Edit"],
  "edit.undo": ["Geri al", "Undo"],
  "edit.redo": ["İleri al", "Redo"],
  "edit.save": ["Kaydet", "Save"],
  "diff.prevFile": ["Önceki dosyayı karşılaştır", "Compare Previous File"],
  "diff.nextFile": ["Sonraki dosyayı karşılaştır", "Compare Next File"],
  "diff.goToFile": ["Değişen dosyaya git…", "Go to Changed File…"],
  // Araç çubuğundaki sayaç: tek dosyada soluk "1 dosya", birden fazlasında "2/5 dosya".
  "diff.oneFile": ["1 dosya", "1 file"],
  "diff.fileOf": ["{i}/{n} dosya", "{i}/{n} files"],
  "diff.collapse": ["Değişmemiş parçaları daralt", "Collapse Unchanged Fragments"],
  "diff.expandUnchanged": ["Değişmemiş parçaları aç", "Expand Unchanged Fragments"],
  "diff.sideBySide": ["Yan yana görünüm", "Side-by-side viewer"],
  "diff.unified": ["Birleşik görünüm", "Unified viewer"],
  "diff.settings": ["Ayarlar", "Settings"],
  "diff.syncScroll": ["Eş zamanlı kaydır", "Synchronize Scrolling"],
  "diff.ignore": ["Yok sayılan farklar", "Ignore Differences"],
  "diff.ignore.none": ["Hiçbiri", "None"],
  "diff.ignore.trim": ["Baştaki ve sondaki boşluklar", "Trim whitespaces"],
  "diff.ignore.whitespace": ["Bütün boşluklar", "Ignore whitespaces"],
  "diff.ignore.blankLines": ["Boşluklar ve boş satırlar", "Ignore whitespaces and empty lines"],
  "diff.highlight": ["Farkları vurgulama", "Highlighting Differences"],
  "diff.highlight.words": ["Sözcükler", "Words"],
  "diff.highlight.lines": ["Satırlar", "Lines"],
  "diff.highlight.split": ["Bölünmüş değişiklikler", "Split changes"],
  "diff.highlight.chars": ["Karakterler", "Characters"],
  "diff.highlight.none": ["Hiçbiri", "None"],
  // Sağ üstteki durum: IntelliJ'in `diff.count.differences.status.text`i.
  "diff.count.one": ["1 fark", "1 difference"],
  "diff.count.other": ["{n} fark", "{n} differences"],
  "diff.noDifferences": ["Fark yok", "No differences"],
  // Metinler farklı ama seçilen boşluk kipinde hepsi yok sayıldı.
  "diff.ignored": ["Farklar yok sayıldı", "Differences ignored"],
  "diff.highlightOff": ["Fark vurgulama kapalı", "Differences highlighting is off"],
  // Yerel değişiklikte sağ başlık: IntelliJ'in `merge.version.title.current`i.
  "diff.currentVersion": ["Güncel sürüm", "Current version"],
  "diff.readOnly": ["Salt okunur", "Read-only"],
  "diff.identical": ["İçerikler aynı", "Contents are identical"],
  "diff.onlySeparators": [
    "İçerikler yalnızca satır sonlarında farklı",
    "Contents have differences only in line separators",
  ],
  "diff.tooLarge": [
    "Dosya çok büyük. Yalnızca önizleme yüklendi.",
    "File is too large. Only preview is loaded.",
  ],
  "diff.hide": ["Gizle", "Hide"],
  "diff.binaryDifferent": ["Dosya içerikleri farklı", "Files contents are different"],
  "diff.contentAdded": ["İçerik eklendi", "Content added"],
  "diff.contentRemoved": ["İçerik silindi", "Content removed"],
  "diff.missing": [
    "Dosya ne HEAD'de ne de çalışma ağacında var",
    "The file exists neither in HEAD nor in the working tree",
  ],
  "diff.loadFailed": ["Fark hesaplanamadı", "Unable to calculate diff"],
  // `»`: yerel değişiklikte IntelliJ'in ipucu "Revert"; Ctrl ile "Append".
  "diff.revert": ["Geri al", "Revert"],
  "diff.append": ["Arkasına ekle", "Append"],
  // Sağ taraf yazılabilir; kaydetmeden önce dosya diskte değiştiyse (IntelliJ:
  // "File Cache Conflict" — Load File System Changes / Keep Memory Changes).
  "diff.conflict": [
    "Dosya diskte değişti; buradaki değişiklikleriniz kaydedilmedi",
    "The file changed on disk; your changes here were not saved",
  ],
  "diff.loadDisk": ["Diskteki hâli yükle", "Load File System Changes"],
  "diff.keepMine": ["Benimkini kaydet", "Keep Memory Changes"],
  "diff.notText": [
    "Dosya UTF-8 değil; buradaki değişiklikler kaydedilemiyor",
    "The file is not UTF-8; your changes here cannot be saved",
  ],
  "git.openFile": ["Dosyayı aç", "Open the file"],
  "git.revert": ["Değişiklikleri geri al", "Discard changes"],
  // Panel başlığındaki toplu katlama düğmesi. Dosyalar açık geldiği için
  // varsayılan eylem "daralt"; hepsi kapalıyken aynı düğme açıyor.
  "git.collapseAllFiles": ["Dosyaları daralt", "Collapse files"],
  "git.expandAllFiles": ["Dosyaları aç", "Expand files"],
  // Satırlarda yalnızca dosya adı duruyor; bu düğme klasör zincirini de
  // gösteriyor. Tam yol her durumda satırın ipucunda.
  // Push panelindeki son commit: IntelliJ'in "Undo Commit"i (`reset --soft`).
  "git.undoCommit": [
    "Commit'i geri al — değişiklikler silinmez, eklenmiş olarak listeye döner",
    "Undo Commit — changes are kept and return to the list as staged",
  ],
  "git.undoneCommit": ["{hash} geri alındı; değişiklikler listede", "{hash} undone; the changes are back in the list"],
  "git.undoCommitFailed": ["Commit geri alınamadı", "Could not undo the commit"],
  "git.showPaths": ["Klasör yollarını göster", "Show folder paths"],
  "git.hidePaths": ["Klasör yollarını gizle", "Hide folder paths"],
  // Bağlam açıcıları: `git diff` değişen satırların çevresinde üç satır
  // veriyor, arası çizilmiyor.
  //
  // "Gizli" DEĞİL "değişmemiş": satırlar saklanmıyor, yalnızca değişmedikleri
  // için gösterilmiyorlar. "Gizli" bir sır ima ediyor ve okuyanı "neden
  // gizlenmiş" diye düşündürüyordu; söylenmesi gereken tek şey o satırların
  // NE olduğu. (Warp da "unmodified lines" diyor.)
  "git.unmodifiedLines.one": ["{n} değişmemiş satır", "{n} unmodified line"],
  "git.unmodifiedLines.other": ["{n} değişmemiş satır", "{n} unmodified lines"],
  // Sayı satırın kendisinde yazıyor; ipuçlarında yön ve adım var — "50" tek
  // başına neyin 50'si belli değil.
  "git.expandDown": ["Yukarıdan {n} satır aç", "Show {n} lines from the top"],
  "git.expandUp": ["Aşağıdan {n} satır aç", "Show {n} lines from the bottom"],
  "git.expandAll": ["Kalan satırları aç", "Show the remaining lines"],
  // Düğme KALIYOR ama basılamıyor: hiç düğme çizmemek "burada açacak bir şey
  // yok" diye okunuyordu, oysa var — okunamayan bir dosya var.
  // Denenen YOL da yazıyor: bu düğmenin kapalı kalmasının en olası sebebi
  // yolun yanlış kurulması ve o ancak yolu görünce anlaşılıyor.
  "git.expandUnavailable": [
    "Bu satırlar açılamıyor — dosya okunamadı (silinmiş, ikili ya da erişilemez):\n{path}",
    "These lines cannot be shown — the file could not be read (deleted, binary or unreachable):\n{path}",
  ],
  "confirm.revertTitle": ["Değişiklikleri geri al", "Discard changes"],
  "confirm.revertMessage": [
    "{path} dosyasındaki değişiklikler geri alınsın mı?",
    "Discard the changes in {path}?",
  ],
  "confirm.revertDetail": [
    "Dosya son commit'teki hâline döner. Kaydedilmemiş düzenlemeler kaybolur.",
    "The file returns to its state in the last commit. Unsaved edits are lost.",
  ],
  "confirm.revertUntrackedTitle": ["Dosyayı sil", "Delete the file"],
  "confirm.revertUntrackedMessage": [
    "{path} silinsin mi?",
    "Delete {path}?",
  ],
  // Takipsiz dosyada "geri al" diye bir sey yok: dosyanin kendisi degisiklik.
  // Silmek geri ALINAMAZ, cunku git'te bir kaydi yok - bunu acikca yazmak sart.
  "confirm.revertUntrackedDetail": [
    "Bu dosya git'te takip edilmiyor, yani geri getirilemez.",
    "This file is not tracked by git, so it cannot be brought back.",
  ],
  "confirm.revertButton": ["Geri al", "Discard"],
  "confirm.deleteFile": ["Sil", "Delete"],
  "git.viewChanges": ["Değişiklikleri gör", "View changes"],
  "git.branch": ["Dal", "Branch"],
  "git.searchBranch": ["Dal ara…", "Search branches…"],
  "git.noBranch": ["Dal bulunamadı", "No branches found"],
  "git.currentBranch": ["burada", "current"],
  "git.remoteHint": [
    "Uzak dal; seçilince aynı adla yerel izleme dalı oluşur",
    "Remote branch; picking it creates a local tracking branch of the same name",
  ],
  // Dal seçicide uzak dallar ayrı, açılıp kapanan bir bölümde (bkz.
  // `pickerRows`). Başlığın yanındaki sayı, açmadan "orada bir şey var mı"
  // sorusunu yanıtlıyor.
  "git.remoteBranches": ["Uzak dallar", "Remote branches"],
  "git.remoteGroupHint": [
    "Yalnızca uzakta olan dallar (git fetch ile gelenler)",
    "Branches that exist only on the remote (the ones fetched with git fetch)",
  ],
  // Uzaklar arkadan okunurken başlığın sayısı "…" (bkz. `REMOTES_GRACE_MS`).
  "git.remotesLoading": ["Uzak dallar okunuyor…", "Reading remote branches…"],
  // Tavanın ötesindeki dallar (bkz. `SECTION_ROW_LIMIT`): sayı gerçek, satırlar
  // çizilmiyor. Binlerce dalda aranan dala kaydırarak değil, arayarak varılıyor.
  "git.moreBranches.one": ["{n} dal daha — aramayı daraltın", "{n} more branch — narrow the search"],
  "git.moreBranches.other": [
    "{n} dal daha — aramayı daraltın",
    "{n} more branches — narrow the search",
  ],
  // Değişiklikler panelinde commit ve push. Satırdaki kutu dosyayı commit'e
  // ekliyor (`git add`), kaldırınca çıkarıyor (`git reset`); kutu "kısmen"
  // durumunda dosyanın yalnızca bir kısmı indekste.
  "git.stage": ["Commit'e ekle", "Include in commit"],
  "git.unstage": ["Commit'ten çıkar", "Exclude from commit"],
  "git.stagePartial": [
    "Commit'e yalnızca eklenen kısım girer; kalanını da eklemek için bas",
    "Only the staged part goes into the commit; press to include the rest",
  ],
  "git.selectAll": ["Tüm dosyaları commit'e ekle", "Include all files in the commit"],
  "git.deselectAll": ["Seçimi kaldır", "Clear the selection"],
  "git.stageFailed": ["Dosya seçimi değiştirilemedi", "Could not change the file selection"],
  // Dosya listesinin tablo başlığındaki sütun adı (bkz. `ChangesHeader`).
  "git.colFile": ["Dosya", "File"],
  "git.selectedCount.one": ["{n} dosya seçili", "{n} file selected"],
  "git.selectedCount.other": ["{n} dosya seçili", "{n} files selected"],
  // Değişiklikler başlığı: seçili / listedeki toplam (İSTEK: "toplamda kaç dosya var onu da yazalım").
  "git.selectedOf.one": ["{n}/{total} dosya seçili", "{n}/{total} file selected"],
  "git.selectedOf.other": ["{n}/{total} dosya seçili", "{n}/{total} files selected"],
  // Alan hem etiket hem yer tutucu: ikisi aynı şeyi söylüyor.
  "git.commitMessage": ["Commit iletisi", "Commit message"],
  "git.commit": ["Commit", "Commit"],
  "git.committing": ["Commit atılıyor…", "Committing…"],
  "git.commitHint": [
    "Seçili dosyaları commit'le ({keys})",
    "Commit the selected files ({keys})",
  ],
  // Düğme kapalıyken NEDEN kapalı olduğunu ipucu söylüyor; sırayla "önce ne
  // yapmalıyım" sorusunun cevabı: önce dosya, sonra ileti.
  "git.commitNoFiles": ["Önce commit'e girecek dosyaları seç", "Select the files to commit first"],
  "git.commitNoMessage": ["Commit iletisi yaz", "Write a commit message"],
  "git.committed": ["Commit atıldı: {hash}", "Committed: {hash}"],
  "git.commitFailed": ["Commit atılamadı", "Commit failed"],
  // Gönder düğmesi. "Yayınla": dalın uzakta karşılığı yok (yeni dal ya da
  // uzaktan silinmiş), gönderince uzakta oluşuyor ve izleme kuruluyor.
  "git.push": ["Push", "Push"],
  "git.publish": ["Yayınla", "Publish"],
  "git.pushing": ["Gönderiliyor…", "Pushing…"],
  "git.pushHint.one": [
    "{n} commit gönderilecek → {upstream}",
    "{n} commit will be pushed → {upstream}",
  ],
  "git.pushHint.other": [
    "{n} commit gönderilecek → {upstream}",
    "{n} commits will be pushed → {upstream}",
  ],
  "git.publishHint": [
    "Dal uzakta yok; yayınlanacak ve izleme kurulacak",
    "The branch is not on the remote; it will be published and tracking will be set up",
  ],
  "git.pushNothing": ["Gönderilecek commit yok", "Nothing to push"],
  "git.pushDetached": [
    "HEAD bir dala bağlı değil; gönderilemez",
    "HEAD is not on a branch; nothing can be pushed",
  ],
  "git.pushed": ["Gönderildi: {target}", "Pushed: {target}"],
  "git.pushFailed": ["Gönderilemedi", "Push failed"],
  // Uzak bizden ilerideyse push reddedilir; bunu düğmeye basmadan söylemek
  // reddedilme metnini okumaktan iyi.
  "git.behindHint.one": [
    "Uzakta {n} yeni commit var; push reddedilebilir",
    "The remote has {n} new commit; the push may be rejected",
  ],
  "git.behindHint.other": [
    "Uzakta {n} yeni commit var; push reddedilebilir",
    "The remote has {n} new commits; the push may be rejected",
  ],
  // Değişiklik yokken commit kutusu yok, yalnızca "gönderilmemiş var" satırı.
  "git.unpushed.one": ["{n} commit gönderilmedi", "{n} commit not pushed yet"],
  "git.unpushed.other": ["{n} commit gönderilmedi", "{n} commits not pushed yet"],
  "git.notPublished": ["Bu dal uzakta yok", "This branch is not on the remote"],
  // Gönderilecek commit'ler: Push'un onay paneli (bkz. `PushReview`).
  "git.outgoing": ["Gönderilecek commit'ler", "Commits to push"],
  "git.outgoingFailed": ["Gönderilecek commit'ler okunamadı", "Could not read the commits to push"],
  "git.outgoingNone": ["Gönderilecek yeni commit yok", "No new commits to push"],
  "git.outgoingMore.one": ["… ve {n} commit daha", "… and {n} more commit"],
  "git.outgoingMore.other": ["… ve {n} commit daha", "… and {n} more commits"],
  "git.commitNoFilesInside": ["Bu commit'te dosya değişikliği yok", "No file changes in this commit"],
  // Stash: değişiklikleri geçici olarak kenara alma. Bölüm başlığı, atma penceresi
  // ve liste (bkz. `StashDialog`, `StashSection`). `app.stash` Değişiklikler
  // listesindeki bölümün başlığı; `git.stash` commit kutusundaki düğme.
  "app.stash": ["Stash", "Stash"],
  "git.stash": ["Stash", "Stash"],
  "git.stashHint": [
    "Seçtiğin değişiklikleri geçici olarak kenara al (git stash)",
    "Set the changes you pick aside temporarily (git stash)",
  ],
  "git.stashUnborn": [
    "İlk commit atılmadan stash kullanılamaz",
    "Stash needs at least one commit",
  ],
  "git.stashTitle": ["Değişiklikleri stash'e at", "Stash changes"],
  "git.stashNameLabel": ["Ad", "Name"],
  "git.stashNamePlaceholder": [
    "İsteğe bağlı: ör. ayar penceresi denemesi",
    "Optional: e.g. settings dialog experiment",
  ],
  "git.stashSelectAll": ["Tüm dosyaları seç", "Select all files"],
  "git.stashUntrackedHint": [
    "Takipsiz dosyalar da stash'e alınır (git stash -u)",
    "Untracked files are stashed too (git stash -u)",
  ],
  "git.stashNoFiles": ["Önce en az bir dosya seç", "Select at least one file first"],
  "git.stashConfirm": ["Stash'e at", "Stash"],
  "git.stashing": ["Stash'e atılıyor…", "Stashing…"],
  "git.stashDone": ["Stash'e atıldı: {name}", "Stashed: {name}"],
  "git.stashDoneUnnamed": ["Stash'e atıldı", "Stashed"],
  "git.stashFailed": ["Stash'e atılamadı", "Could not stash"],
  "git.stashEmpty": ["Stash yok", "No stashes"],
  "git.stashListFailed": ["Stash listesi okunamadı", "Could not read the stash list"],
  "git.stashEmptyHint": [
    "Değişiklikleri geçici olarak kenara almak için commit kutusundaki Stash düğmesini kullan.",
    "Use the Stash button in the commit box to set changes aside temporarily.",
  ],
  // Başlıktaki ayar simgesinin ipucu; içindeki iki kutu uygula eyleminin nasıl
  // çalışacağını belirliyor.
  "git.stashOptions": ["Stash seçenekleri", "Stash options"],
  "git.stashPop": ["Uyguladıktan sonra sil (pop)", "Delete after applying (pop)"],
  "git.stashPopHint": [
    "Açıksa uygulanan stash listeden silinir; çakışma olursa silinmez",
    "When on, the applied stash is removed from the list; it stays if there is a conflict",
  ],
  "git.stashIndex": ["İndeksi geri yükle", "Reinstate index"],
  "git.stashIndexHint": [
    "Stash'e atılırken commit'e eklenmiş olanlar yine eklenmiş gelir (git stash --index)",
    "Changes that were staged when stashed come back staged (git stash --index)",
  ],
  // Satır eylemleri. Uygula'nın ipucu açık olan seçeneğe göre değişiyor: aynı
  // simge "koru" da diyebilir "sil" de, hangisinin olacağı basmadan okunmalı.
  "git.stashApplyKeep": ["Uygula (stash listede kalır)", "Apply (the stash stays in the list)"],
  "git.stashApplyPop": ["Uygula ve sil", "Apply and delete"],
  "git.stashDrop": ["Stash'i sil", "Delete the stash"],
  "git.stashApplied": ["Uygulandı: {name}", "Applied: {name}"],
  "git.stashPopped": ["Uygulandı ve silindi: {name}", "Applied and deleted: {name}"],
  "git.stashDropped": ["Silindi: {name}", "Deleted: {name}"],
  "git.stashApplyFailed": ["Stash uygulanamadı", "Could not apply the stash"],
  "git.stashDropFailed": ["Stash silinemedi", "Could not delete the stash"],
  "git.stashUnnamed": ["Adsız", "Unnamed"],
  // Bir revizyonun (stash ya da commit) kesilmiş dosya listesinin sonu.
  "git.moreFiles.one": ["… ve {n} dosya daha", "… and {n} more file"],
  "git.moreFiles.other": ["… ve {n} dosya daha", "… and {n} more files"],
  "git.stashNoFilesInside": ["Bu stash'te dosya bulunamadı", "No files found in this stash"],
  "confirm.dropStashTitle": ["Stash'i sil", "Delete stash"],
  "confirm.dropStashMessage": [
    "“{name}” stash'i silinsin mi?",
    "Delete the stash “{name}”?",
  ],
  // Silmek geri ALINAMAZ; çıkış yolu da yazıyor: önce uygulanabilir.
  "confirm.dropStashDetail": [
    "Stash'teki değişiklikler geri getirilemez. Silmeden önce Uygula ile çalışma ağacına alabilirsin.",
    "The changes in the stash cannot be recovered. You can apply it to the working tree before deleting.",
  ],
  "node.version": ["Node sürümü ({manager})", "Node version ({manager})"],
  "node.pick": ["Kurulu sürümler arasında geç", "Switch between installed versions"],
  "node.noneInUse": ["Sürüm seçilmedi", "No version selected"],
  "node.search": ["Sürüm ara…", "Search versions…"],
  "node.noVersion": ["Kurulu Node sürümü bulunamadı", "No installed Node versions found"],
  "node.current": ["kullanılan", "in use"],
  "node.defaultHint": [
    "Seçim bu kabukta geçerli olur ve yeni kabukların varsayılanı olur (nvm alias default)",
    "Applies to this shell and becomes the default for new shells (nvm alias default)",
  ],
  "common.cancel": ["Vazgeç", "Cancel"],
  "confirm.ok": ["Tamam", "OK"],
  "confirm.closeTabTitle": ["Sekmeyi kapat", "Close tab"],
  "confirm.closeTabMessage": [
    "\"{name}\" sekmesi kapatılacak.",
    "The \"{name}\" tab will be closed.",
  ],
  "confirm.closeTabRunning": [
    "Bu sekmede bir komut çalışıyor; kapatmak onu sonlandırır.",
    "A command is running in this tab; closing it will terminate the command.",
  ],
  "confirm.closeTabDetail": [
    "Kalıcı olarak durması gereken sekmeleri kilitleyebilirsiniz: sağ tık › Kilitle. Bu soruyu Ayarlar › Davranış › Sekme kapatma onayı ile kapatabilirsiniz.",
    "You can lock tabs that must stay open: right-click › Lock. You can turn this question off in Settings › Behavior › Confirm tab close.",
  ],
  "confirm.close": ["Kapat", "Close"],
  "confirm.closeOthersTitle": ["Diğer sekmeleri kapat", "Close other tabs"],
  "confirm.closeOthers.one": [
    "{n} sekme kapatılacak.",
    "{n} tab will be closed.",
  ],
  "confirm.closeOthers.other": [
    "{n} sekme kapatılacak.",
    "{n} tabs will be closed.",
  ],
  "confirm.deleteGroupTitle": ["Grubu sil", "Delete group"],
  "confirm.deleteGroupMessage": [
    "\"{name}\" grubu ve {n} sekmesi kapatılacak.",
    "The \"{name}\" group and its {n} tabs will be closed.",
  ],
  "confirm.delete": ["Sil", "Delete"],
  "confirm.remove": ["Kaldır", "Remove"],
  "confirm.deleteGroupEmptyMessage": [
    "\"{name}\" grubu silinecek.",
    "The \"{name}\" group will be deleted.",
  ],
  "confirm.removeFavoriteTitle": ["Favoriden kaldır", "Remove from favorites"],
  "confirm.removeFavoriteMessage": [
    "\"{command}\" favorilerden kaldırılacak.",
    "\"{command}\" will be removed from favorites.",
  ],
  "confirm.removeFavoriteDetail": [
    "Kısa ad, not ve klasör bilgisi de silinir. Komut geçmişte kalmaya devam eder.",
    "The short name, note and folder are deleted too. The command stays in the history.",
  ],
  "confirm.deleteHistoryTitle": ["Geçmişten sil", "Delete from history"],
  "confirm.deleteHistory.one": [
    "{n} kayıt geçmişten silinecek.",
    "{n} record will be deleted from the history.",
  ],
  "confirm.deleteHistory.other": [
    "{n} kayıt geçmişten silinecek.",
    "{n} records will be deleted from the history.",
  ],
  // Yukarı okun açtığı panelden komut silme. Kapsam metinde: panel o an "bu
  // sekme"yi gösteriyorsa silme de yalnızca bu sekmenin kayıtlarını kapsıyor.
  "confirm.forgetTabMessage": [
    "\"{command}\" bu sekmenin geçmişinden silinecek.",
    "\"{command}\" will be deleted from this tab's history.",
  ],
  "confirm.forgetTabDetail": [
    "Komutun bu sekmedeki bütün kayıtları silinir; diğer sekmelerin geçmişi değişmez.",
    "Every record of the command in this tab is deleted; other tabs' history does not change.",
  ],
  "confirm.forgetAllMessage": [
    "\"{command}\" bütün sekmelerin geçmişinden silinecek.",
    "\"{command}\" will be deleted from the history of every tab.",
  ],
  "confirm.forgetAllDetail": [
    "Komutun bütün kayıtları silinir, hangi sekmede çalıştırılmış olursa olsun.",
    "Every record of the command is deleted, whichever tab ran it.",
  ],
  "confirm.deleteProfileTitle": ["Profili sil", "Delete profile"],
  "confirm.deleteProfileMessage": [
    "\"{name}\" kabuk profili silinecek.",
    "The \"{name}\" shell profile will be deleted.",
  ],
  "confirm.deleteProfileDetail": [
    "Bu profille açılmış sekmeler çalışmaya devam eder; yeni sekmeler varsayılan profille açılır.",
    "Tabs already opened with this profile keep running; new tabs open with the default profile.",
  ],
  "confirm.deleteEnvTitle": ["Değişkeni sil", "Delete variable"],
  "confirm.deleteEnvMessage": [
    "\"{name}\" ortam değişkeni silinecek.",
    "The \"{name}\" environment variable will be deleted.",
  ],
  "confirm.deleteEnvUnnamed": ["Adsız ortam değişkeni silinecek.", "An unnamed environment variable will be deleted."],
  "confirm.runManyTitle": ["Komutları çalıştır", "Run commands"],
  "confirm.runMany.one": [
    "{n} komut sırayla çalıştırılacak.",
    "{n} command will run in order.",
  ],
  "confirm.runMany.other": [
    "{n} komut sırayla çalıştırılacak.",
    "{n} commands will run in order.",
  ],
  "confirm.run": ["Çalıştır", "Run"],
  "confirm.clearHistoryTitle": ["Geçmişi temizle", "Clear history"],
  "confirm.clearHistoryMessage": [
    "\"{scope}\" kapsamındaki tüm komut geçmişi silinecek.",
    "All command history in the \"{scope}\" scope will be deleted.",
  ],
  "confirm.clearHistoryDetail": [
    "Favori komutlar ayrı bir dosyada tutuluyor, etkilenmez.",
    "Favorite commands are kept in a separate file and are not affected.",
  ],
  "confirm.clear": ["Temizle", "Clear"],
  "confirm.resetSettingsTitle": ["Ayarları sıfırla", "Reset settings"],
  "confirm.resetSettingsMessage": [
    "Tüm ayarlar ve kabuk profilleri varsayılanlara dönecek.",
    "All settings and shell profiles will return to their defaults.",
  ],
  "confirm.resetSettingsDetail": [
    "Gruplar, sekmeler, komut geçmişi ve favoriler etkilenmez.",
    "Groups, tabs, command history and favorites are not affected.",
  ],
  "confirm.reset": ["Sıfırla", "Reset"],
  "confirm.replaceWorkspaceTitle": [
    "Gruplar ve sekmeler değiştirilecek",
    "Groups and tabs will be replaced",
  ],
  "confirm.replaceWorkspaceMessage": [
    "Mevcut gruplar ve sekmeler gelen dosyayla değiştirilecek, açık kabuklar kapanacak.",
    "The current groups and tabs will be replaced by the file's, and open shells will close.",
  ],
  "confirm.apply": ["Uygula", "Apply"],
  "common.delete": ["Sil", "Delete"],
  "common.run": ["Çalıştır", "Run"],
  "common.edit": ["Düzenle…", "Edit…"],
  "common.rename": ["Adı değiştir…", "Rename…"],
  "common.name": ["Ad", "Name"],
  "common.color": ["Renk", "Color"],
  "common.file": ["Dosya", "File"],
  "common.default": ["Varsayılan", "Default"],
  "common.missing": ["Yok", "Missing"],
  "common.doubleClick": ["Çift tık", "Double-click"],
  "common.click": ["Tık", "Click"],
  "common.moveUp": ["Yukarı taşı", "Move up"],
  "common.moveDown": ["Aşağı taşı", "Move down"],
  "common.moveLeft": ["Sola taşı", "Move left"],
  "common.moveRight": ["Sağa taşı", "Move right"],
  "common.copyCommand": ["Komutu kopyala", "Copy command"],
  "common.revealFolder": ["Klasörü aç", "Open folder"],
  "common.restartShell": ["Yeniden başlat", "Restart"],
  "common.openFolder": ["Klasörü aç", "Open folder"],
  "common.clipboardFailed": ["Panoya kopyalanamadı", "Could not copy to clipboard"],
  "common.clipboardReadFailed": ["Pano okunamadı", "Could not read the clipboard"],
  "common.escClose": ["Esc kapat", "Esc to close"],

  // ------------------------------------------------------------- başlık çubuğu
  "app.newGroupTitle": ["Yeni grup ({keys})", "New group ({keys})"],
  "app.history": ["Geçmiş", "History"],
  "app.historyTitle": ["Komut geçmişi ({keys})", "Command history ({keys})"],
  "app.favorites": ["Favoriler", "Favorites"],
  "app.favoritesTitle": ["Favori komutlar ({keys})", "Favorite commands ({keys})"],
  "app.settings": ["Ayarlar", "Settings"],
  "app.settingsTitle": ["Ayarlar ({keys})", "Settings ({keys})"],
  "app.loading": ["N-Terminal yükleniyor…", "Loading N-Terminal…"],
  "app.bootFailed": ["N-Terminal başlatılamadı", "N-Terminal could not start"],
  "app.savingState": ["Durum kaydediliyor…", "Saving state…"],

  // Hiç proje eklenmemişken kenar çubuğunda (`FirstSteps`).
  "first.title": ["Projelerinizi ekleyin", "Add your projects"],
  "first.what": [
    "Her klasör bir grup olur; sekmeleri o klasörde açılır.",
    "Each folder becomes a group; its tabs open in that folder.",
  ],
  "first.addFolder": ["Klasör ekle…", "Add a folder…"],
  "first.restore": ["Bir yedekten geri yükle", "Restore from a backup"],
  "first.look": ["Tema ve yazı tipini seç", "Choose theme and font"],

  // ---------------------------------------------------------- terminal alanı
  "term.noTabs": ["Bu grupta sekme yok.", "No tabs in this group."],
  "term.openHint": [
    "{keys} ile yeni sekme açın.",
    "Press {keys} to open a new tab.",
  ],
  "term.newTab": ["Yeni sekme", "New tab"],
  // Kabuk kapanınca sekme kendiliğinden yeniden başlıyor; bu kutu artık
  // yalnızca kabuk AÇILAMADIĞINDA çıkıyor (yeniden başlatıldı ve hemen yine
  // öldü). Metin bu yüzden "kapandı" değil, tekrarı anlatıyor — yoksa
  // kullanıcı neden bu kez yeniden başlatılmadığını anlamazdı.
  "term.exited": [
    "Kabuk yeniden başlatıldı ama hemen yine kapandı.",
    "The shell was restarted but closed again right away.",
  ],
  "term.exitedHint": [
    "Profilin kabuk yolunu ve başlangıç klasörünü kontrol edin.",
    "Check the profile's shell path and starting folder.",
  ],
  "term.restart": ["Yeniden başlat", "Restart"],
  "term.closeTab": ["Sekmeyi kapat", "Close tab"],
  "term.copy": ["Kopyala", "Copy"],
  "term.paste": ["Yapıştır", "Paste"],
  "term.selectAll": ["Tümünü seç", "Select all"],
  "term.clear": ["Terminali temizle", "Clear terminal"],
  "term.find": ["Terminalde ara…", "Find in terminal…"],
  "term.toPanes": ["Bölme görünümüne geç", "Switch to pane view"],
  "term.toTabs": ["Sekme görünümüne dön", "Back to tab view"],
  "term.prevSessionEnded": ["Önceki oturum burada bitti", "Previous session ended here"],
  "term.spawnFailed": ["Kabuk başlatılamadı:", "Failed to start shell:"],
  "term.scrollToBottom": ["En alta in", "Scroll to bottom"],
  "term.linkFailed": ["Bağlantı açılamadı: {uri}", "Could not open the link: {uri}"],
  "term.sessionEnded": ["Oturum sona erdi", "Session ended"],
  "term.sessionEndedCode": [
    "Oturum sona erdi, çıkış kodu {code}",
    "Session ended, exit code {code}",
  ],

  // ------------------------------------------------------------------ bölmeler
  "pane.running": ["Komut çalışıyor", "Command running"],
  "pane.exited": ["Kabuk kapandı", "Shell exited"],
  "pane.locked": ["Kilitli — sağ tık › Kilidi aç", "Locked — right-click › Unlock"],
  "view.tabs": ["Sekmeler", "Tabs"],
  "view.panes": ["Bölmeler", "Panes"],
  "view.tabsTitle": [
    "Sekme görünümü — tek terminal ({keys})",
    "Tab view — one terminal at a time ({keys})",
  ],
  "view.panesTitle": [
    "Bölme görünümü — grubun sekmeleri yan yana ({keys})",
    "Pane view — the group's tabs side by side ({keys})",
  ],
  // "Görünüm" DEĞİL: ayarlar penceresinde aynı kelime bir bölümün adı
  // (Görünüm = tema, yazı tipi). İki ayrı şeyin aynı adı taşıması aramada da
  // ikisini karıştırıyordu.
  "view.heading": ["Düzen", "Layout"],
  "view.label": ["Terminal alanı", "Terminal area"],

  // Pencere düğmeleri. Yalnızca Windows/Linux'ta çiziliyor; macOS'ta yerel
  // trafik ışıkları duruyor ve onların kendi erişilebilirlik adları var.
  "window.minimize": ["Küçült", "Minimize"],
  "window.maximize": ["Büyüt", "Maximize"],
  "window.restore": ["Geri al", "Restore"],
  "window.close": ["Kapat", "Close"],
  "view.panesHint": [
    "Etkin grubun bütün sekmeleri aynı ekranda döşenir; tıkladığınız bölme etkin sekme olur. Bölme kipinde grubun her sekmesinin kabuğu başlar.",
    "Every tab in the active group is tiled on one screen; the pane you click becomes the active tab. Pane view starts the shell of every tab in the group.",
  ],
  "view.tabsHint": [
    "Aynı anda tek terminal görünür, ötekiler bellekte bekler.",
    "One terminal is visible at a time; the rest wait in memory.",
  ],
  "view.shortcut": ["Kısayol: {keys}", "Shortcut: {keys}"],

  // -------------------------------------------------------------- sekmeler
  "tab.fallbackName": ["Sekme", "Tab"],
  "tab.namePlaceholder": ["Sekme adı", "Tab name"],
  "tab.lastCommand": ["Son komut: {command}", "Last command: {command}"],
  "tab.renamedHint": [
    "Elle adlandırıldı — çift tıkla değiştir, boş bırak sıfırla",
    "Renamed by hand — double-click to change, leave empty to reset",
  ],
  "tab.nameHint": ["Çift tıkla ad ver", "Double-click to name"],
  "tab.renamed": ["Elle adlandırıldı", "Renamed by hand"],
  "tab.running": ["Komut çalışıyor", "Command running"],
  "tab.claudeRunningTitle": ["Claude Code çalışıyor", "Claude Code is running"],
  "tab.exited": ["Kabuk kapandı", "Shell exited"],
  // Sıkı'nın ağacındaki işaretler: siz bakmıyorken biten iş.
  "tab.finished": ["Bitti", "Finished"],
  "tab.failed": ["Hata verdi", "Failed"],
  "tab.noIntegration": ["Kabuk entegrasyonu yok", "No shell integration"],
  "tab.notStarted": ["Henüz açılmadı", "Not started yet"],
  "tab.lockedTitle": [
    "Kilitli — klasör sabit · sağ tık › Kilidi aç (ya da {keys})",
    "Locked — the directory is fixed · right-click › Unlock (or {keys})",
  ],
  "tab.closeTitle": ["Kapat ({keys})", "Close ({keys})"],
  "tab.newTabTitle": ["Yeni sekme ({keys})", "New tab ({keys})"],
  "tab.newWithProfile": ["Profil seçerek yeni sekme", "New tab with a specific profile"],
  // Taşma göstergesi: sekmeler şeride sığmadığında çıkıyor.
  "tab.hiddenTabs": [
    "{n} sekme daha var — listeyi aç",
    "{n} more tabs — open the list",
  ],
  "tab.allTabs": ["Bu gruptaki sekmeler", "Tabs in this group"],
  "tab.profileUnavailable": [
    "{name} bu makinede kullanılamıyor",
    "{name} is not available on this machine",
  ],

  // ---------------------------------------------------------- sekme menüsü
  "menu.newTab": ["Yeni sekme", "New tab"],
  "menu.newLooseTab": ["Gruplanmamış sekme", "Ungrouped tab"],
  "menu.newGroup": ["Yeni grup", "New group"],
  "menu.editProfiles": ["Profilleri düzenle…", "Edit profiles…"],
  "menu.rename": ["Adı değiştir…", "Rename…"],
  "menu.resetName": ["Adı sıfırla", "Reset name"],
  "menu.lock": ["Kilitle", "Lock"],
  "menu.unlock": ["Kilidi aç", "Unlock"],
  // Zilde de aynı iki metin: "claude kelimesi olmasın ama bildirim/aç kapa yazsa yeterli".
  "menu.noticesOff": ["Bildirimleri kapat", "Turn off notifications"],
  "menu.noticesOn": ["Bildirimleri aç", "Turn on notifications"],
  "menu.noticesAllOff": ["Bildirimleri aç (hepsi kapalı)", "Turn on notifications (all are off)"],
  "menu.noticesGroupOff": [
    "Bildirimleri aç (grupta kapalı)",
    "Turn on notifications (off for the group)",
  ],
  "menu.moveToGroup": ["Gruba taşı", "Move to group"],
  "menu.closeTab": ["Sekmeyi kapat", "Close tab"],
  "menu.closeTabLocked": ["Sekmeyi kapat (kilitli)", "Close tab (locked)"],
  "menu.closeOthers": ["Diğerlerini kapat", "Close others"],
  "menu.insertAtPrompt": ["İstem satırına yaz", "Insert at prompt"],
  "menu.addFavorite": ["Favorilere ekle", "Add to favorites"],
  "menu.removeFavorite": ["Favoriden kaldır", "Remove from favorites"],
  "menu.showInFavorites": ["Favoriler panelinde göster", "Show in favorites panel"],
  "menu.deleteFromHistory": ["Geçmişten sil", "Delete from history"],

  // ----------------------------------------------------------------- gruplar
  "group.heading": ["Gruplar", "Groups"],
  // Kokpit rayının dibindeki düğme: rayı genişletip grup adlarını yazıyor.
  "rail.showNames": ["Grup adlarını göster", "Show group names"],
  "rail.hideNames": ["Grup adlarını gizle", "Hide group names"],
  // Geniş rayın başlığındaki düğme: sekmeler grupların altında (ağaç) ya da
  // yandaki kartlarda. Etiket tıklamanın SONUCUNU söylüyor.
  "rail.showTabs": ["Sekmeleri grupların altında göster", "Show tabs under groups"],
  "rail.hideTabs": ["Sekmeleri kartlarda göster", "Show tabs as cards"],
  "group.namePlaceholder": ["Grup adı", "Group name"],
  "group.showAll": ["Tüm grupları göster ({n})", "Show all groups ({n})"],
  "group.showFavoritesOnly": [
    "Yalnızca favori grupları göster ({n})",
    "Show favorite groups only ({n})",
  ],
  "group.collapseAll": ["Grupları daralt", "Collapse groups"],
  "group.expandAll": ["Grupları aç", "Expand groups"],
  // "Kapat" bir grup icin belirsiz (silmek gibi okunuyor); "Daralt"
  // tam olarak ne oldugunu soyluyor ve tumu/teki ayni fiili kullaniyor.
  "group.collapse": ["Grubu daralt", "Collapse group"],
  "group.expand": ["Grubu aç", "Expand group"],
  "group.noFavorites": [
    "Favori grup yok.\nBir grubun üzerinde sağ tık → Favori gruba ekle.",
    "No favorite groups.\nRight-click a group → Add to favorite groups.",
  ],
  "group.favoriteMark": ["Favori grup", "Favorite group"],
  // Menüde onay kutusu olarak duruyor; başlıktaki düğmenin ipucu sayıyı da
  // yazıyor (`group.showAll` / `group.showFavoritesOnly`) ama bir onay
  // kutusunun etiketi durumu değil KONUYU söylemeli.
  "group.favoritesOnly": ["Yalnızca favori gruplar", "Favorite groups only"],
  // Gruplanmamış sekmelerin kovası. Kenar çubuğunda BAŞLIK olarak yazmıyor
  // (orada başlıksız düz bir liste); bu ad menülerde ve durum çubuğunda,
  // yani grubun adının beklendiği yerlerde görünüyor.
  "group.ungrouped": ["Gruplanmamış", "Ungrouped"],
  "group.looseHint": [
    "Gruba bağlı olmayan sekmeler",
    "Tabs that are not in a group",
  ],
  "group.busy": ["Bu grupta komut çalışıyor", "A command is running in this group"],
  "group.addFavorite": ["Favori gruba ekle", "Add to favorite groups"],
  "group.removeFavorite": ["Favori gruptan çıkar", "Remove from favorite groups"],
  "group.addFavoriteMenu": ["Favori gruba ekle", "Add to favorite groups"],
  "group.removeFavoriteMenu": ["Favori gruptan çıkar", "Remove from favorite groups"],
  "group.changeColor": ["Rengi değiştir", "Change color"],
  "group.settings": ["Grup ayarları…", "Group settings…"],
  "group.newTabHere": ["Bu gruba yeni sekme", "New tab in this group"],
  "group.newTabHereTitle": ["Bu gruba yeni sekme ({keys})", "New tab in this group ({keys})"],
  "group.menuTitle": ["Grup menüsü", "Group menu"],
  "group.addTab": ["Sekme ekle", "Add tab"],
  "group.deleteLockedCount": [
    "Grubu sil ({n} kilitli sekme)",
    "Delete group ({n} locked tabs)",
  ],
  "group.colorClose": ["Kapat", "Close"],
  "group.customColor": ["Özel renk seç", "Pick a custom color"],
  // Uygulamanın kendi renk seçicisi (`ColorPanel`): alan, ton çubuğu, kod kutusu.
  "color.area": ["Doygunluk ve parlaklık", "Saturation and brightness"],
  "color.areaValue": ["Doygunluk %{s}, parlaklık %{v}", "Saturation {s}%, brightness {v}%"],
  "color.hue": ["Ton", "Hue"],
  "color.hex": ["Renk kodu", "Color code"],
  "group.clearColor": ["Rengi kaldır", "Clear color"],
  "group.delete": ["Grubu sil", "Delete group"],

  // ---------------------------------------------------------------- sessions
  // Bölümün adı ve "session" bilerek çevrilmiyor: "oturum" bu uygulamada
  // TERMİNAL oturumu demek (Ayarlar › Oturum), aynı söz iki şeyi anlatırdı.
  "agents.heading": ["Sessions", "Sessions"],
  "agents.menuTitle": ["Sessions menüsü", "Sessions menu"],
  "agents.toolsLabel": ["Listelenen araç", "Listed tool"],
  "agents.recent": ["Son çalıştırılanlar", "Recently run"],
  "agents.all": ["Tüm sessionlar", "All sessions"],
  "agents.more": ["Daha fazla", "Show more"],
  "agents.less": ["Daha az", "Show less"],
  "agents.newSession": ["Yeni {tool} session", "New {tool} session"],
  "agents.newGroup": ["Yeni session grubu", "New session group"],
  "agents.newGroupEntry": ["Yeni grup…", "New group…"],
  "agents.addSubgroup": ["Alt grup ekle", "Add subgroup"],
  "agents.leaveGroup": ["Gruptan çıkar", "Remove from group"],
  "agents.groupEmpty": ["Sessionları buraya sürükleyin", "Drag sessions here"],
  "agents.untitled": ["Adsız session", "Untitled session"],
  "agents.resume": ["Yeni sekmede sürdür", "Resume in a new tab"],
  "agents.goToTab": ["Açık olduğu sekmeye git", "Go to its tab"],
  "agents.openInApp": ["{tool} uygulamasında aç", "Open in the {tool} app"],
  "agents.appFailed": [
    "{tool} uygulaması açılamadı. Kurulu olduğundan emin olun.",
    "Could not open the {tool} app. Make sure it is installed.",
  ],
  "agents.copyCommand": ["“{command}” komutunu kopyala", "Copy the “{command}” command"],
  "agents.copied": ["Kopyalandı: {command}", "Copied: {command}"],
  "agents.rename": ["Adı değiştir", "Rename"],
  "agents.namePlaceholder": ["Session adı", "Session name"],
  "agents.showRecent": ["Son çalıştırılanları göster", "Show recently run"],
  "agents.showApp": [
    "Masaüstü ve IDE sessionlarını göster",
    "Show desktop and IDE sessions",
  ],
  "agents.hiddenApp.one": [
    "Masaüstü uygulamasında ya da IDE'de açılmış {n} session gizli.",
    "{n} session opened in the desktop app or an IDE is hidden.",
  ],
  "agents.hiddenApp.other": [
    "Masaüstü uygulamasında ya da IDE'de açılmış {n} session gizli.",
    "{n} sessions opened in the desktop app or an IDE are hidden.",
  ],
  "agents.show": ["Göster", "Show"],
  "agents.pickFolder": ["Ana klasör seç…", "Choose main folder…"],
  "agents.pickFolderHint": [
    "Sessionlar başka bir klasördeyse:",
    "If the sessions are in another folder:",
  ],
  "agents.folderChosen": ["Ana klasör: {path}", "Main folder: {path}"],
  "agents.clearFolder": ["Ana klasör seçimini kaldır", "Clear main folder"],
  "agents.pickFailed": ["Klasör seçici açılamadı", "Could not open the folder picker"],
  "agents.emptyTool": [
    "Bu projede henüz {tool} session yok.",
    "No {tool} sessions in this project yet.",
  ],
  "agents.empty": [
    "Bir sekmede claude, codex, gemini, grok ya da qwen çalıştırınca sessionları burada listelenir.",
    "Run claude, codex, gemini, grok or qwen in a tab and its sessions are listed here.",
  ],
  "agents.openHere": ["Bir sekmede açık", "Open in a tab"],
  "agents.openThere": ["Başka bir yerde açık", "Open somewhere else"],
  "agents.openThereApp": ["{tool} uygulamasında açık", "Already open in the {tool} app"],
  "agents.openBackground": ["Arka planda çalışıyor", "Running in the background"],
  "agents.isJob": ["İş olarak çalıştırıldı", "Run as a job"],
  "agents.giveJob": ["İş ver…", "Give it a job…"],
  "agents.toolTitle": ["Aracın verdiği ad: {title}", "Title from the tool: {title}"],
  "agents.created": ["Açılış: {when}", "Started: {when}"],
  "agents.lastRun": ["Son kullanım: {when}", "Last used: {when}"],
  "agents.openElsewhereTitle": ["Session başka bir yerde açık", "Session is open elsewhere"],
  "agents.openElsewhere": [
    "Bu session başka bir terminalde ya da uygulamada açık. Aynı session iki yerde birden sürdürülürse mesajlar birbirine karışır.",
    "This session is open in another terminal or app. Resuming the same session in two places mixes up its messages.",
  ],
  "agents.openInTabTitle": ["Session bir sekmede açık", "Session is open in a tab"],
  "agents.openInTab": [
    "Aynı session uygulamada da sürdürülürse mesajlar birbirine karışır. Önce sekmedekini kapatmak daha güvenli.",
    "Resuming the same session in the app as well mixes up its messages. It is safer to close the one in the tab first.",
  ],
  "agents.openAnyway": ["Yine de aç", "Open anyway"],
  "agents.folderMissing": [
    "Session açılamadı, klasörü artık yok: {path}",
    "Could not open the session, its folder no longer exists: {path}",
  ],
  "ports.title": ["Portlar ve projeler", "Ports and projects"],
  "ports.back": ["Terminale dön (Esc)", "Back to terminal (Esc)"],
  "ports.part": ["Bölüm", "Section"],
  "ports.all": ["Hepsi", "All"],
  "ports.search": ["Port, proje ya da program ara", "Search port, project or program"],
  "ports.noMatch": ["Eşleşen port ya da proje yok.", "No matching ports or projects."],
  "ports.tabs": ["N-Terminal", "N-Terminal"],
  "ports.none": ["Sekmelerde açık port yok.", "No open ports in tabs."],
  "ports.projects": ["Projeler", "Projects"],
  "ports.computer": ["Bilgisayar", "Computer"],
  "ports.system": ["Sistem", "System"],
  "ports.colName": ["Ad", "Name"],
  "ports.colCommand": ["Komut", "Command"],
  "ports.colTab": ["Sekme", "Tab"],
  "ports.colAccess": ["Erişim", "Access"],
  "ports.colUptime": ["Süre", "Uptime"],
  "ports.colStart": ["Başlatma komutu", "Start command"],
  "ports.colGroup": ["Grup", "Group"],
  "ports.colBuild": ["Son derleme", "Last build"],
  "ports.colWhen": ["Zaman", "When"],
  "ports.colProgram": ["Program", "Program"],
  "ports.colProcess": ["Süreç", "Process"],
  "ports.colFolder": ["Klasör", "Folder"],
  "ports.colPid": ["PID", "PID"],
  "ports.actions": ["İşlemler", "Actions"],
  "ports.more": ["Diğer işlemler", "More actions"],
  "ports.own": ["MCP sunucusu", "MCP server"],
  "ports.ownCommand": ["N-Terminal ile açılır", "Starts with N-Terminal"],
  "ports.ownPlace": ["Ayarlar › MCP", "Settings › MCP"],
  "ports.ownSettings": ["MCP ayarları", "MCP settings"],
  "ports.open": ["{url} adresini aç", "Open {url}"],
  "ports.openBrowser": ["Tarayıcıda aç", "Open in browser"],
  "ports.copy": ["Adresi kopyala", "Copy address"],
  "ports.exposed": [
    "Ağdaki başka cihazlar da erişebilir",
    "Other devices on the network can reach it",
  ],
  "ports.local": ["Yalnızca bu bilgisayardan erişilir", "Reachable from this computer only"],
  "ports.exposedShort": ["Ağa açık", "Network"],
  "ports.localShort": ["Yerel", "Local"],
  "ports.lan": ["Ağdan erişim", "Network access"],
  "ports.lanOff": ["Ağdan erişim kapalı", "Network access is off"],
  "ports.lanCopy": ["Ağ adresini kopyala", "Copy network address"],
  "ports.lanAlready": ["Zaten açık", "Already open"],
  "ports.lanItself": [
    "Sunucu kendisi ağa açık başlamış, buradan kapanmaz",
    "The server started open to the network, it cannot be closed here",
  ],
  "ports.lanWith": ["Birlikte açılan", "Opened with it"],
  // Bildirim alanı simgesinin ipucunda da (`tray.rs`).
  "ports.lanSome": ["Ağa açık uygulama var", "An app is open to the network"],
  "ports.lanPublicTitle": ["Herkese açık ağda açılsın mı?", "Open on a public network?"],
  "ports.lanPublicMessage": [
    "“{network}” herkese açık bir ağ. {name} uygulamasını bu ağdaki tanımadığınız kişiler de açabilir.",
    "“{network}” is a public network. People you do not know on it will be able to open {name} too.",
  ],
  "ports.lanPublicConfirm": ["Yine de aç", "Open anyway"],
  "ports.lanAskTitle": ["Ağa açılsın mı?", "Open to the network?"],
  "ports.lanAskMessage": [
    "{name} uygulamasını bağlı olduğunuz ağdaki herkes açabilir. Kafe ya da otel gibi herkese açık bir ağdaysanız açmayın.",
    "Everyone on the network you are connected to will be able to open {name}. Do not open it on a public network, such as in a café or hotel.",
  ],
  "ports.lanAskConfirm": ["Ağa aç", "Open to network"],
  "ports.lanUntil": [
    "Kapatana kadar ya da ağ değişene kadar açık kalır.",
    "It stays open until you turn it off or the network changes.",
  ],
  "ports.lanBlockedTitle": ["Güvenlik duvarına izin eklensin mi?", "Allow through the firewall?"],
  "ports.lanBlockedMessage": [
    "Windows Güvenlik Duvarı ağdan gelen bağlantıları engelliyor. İzni eklemek için Windows yönetici izni isteyecek.",
    "Windows Firewall blocks connections from the network. Windows will ask for administrator permission to allow them.",
  ],
  "ports.lanBlockedDetail": [
    "İzin yalnızca N-Terminal için ve yalnızca aynı ağdaki cihazlara. Bir kez eklenir.",
    "Only for N-Terminal and only for devices on the same network. It is added once.",
  ],
  "ports.lanDeclined": [
    "Yönetici izni verilmedi, {name} ağa açılmadı.",
    "Administrator permission was not given, so {name} was not opened to the network.",
  ],
  "ports.lanStillBlocked": [
    "Güvenlik duvarı hâlâ engelliyor, {name} ağa açılmadı. N-Terminal için bir engelleme kuralı olabilir.",
    "The firewall still blocks it, so {name} was not opened to the network. There may be a rule that blocks N-Terminal.",
  ],
  "ports.lanLocked": [
    "{name} ağa açılamıyor: güvenlik duvarını kuruluşunuz yönetiyor ve gelen bağlantıları engelliyor.",
    "{name} cannot be opened to the network because your organization manages the firewall and blocks incoming connections.",
  ],
  "ports.lanNotHttp": [
    "{name} ağa açılamıyor: bu portta bir web sunucusu yanıt vermedi.",
    "{name} cannot be opened to the network because no web server answered on this port.",
  ],
  "ports.lanOffline": [
    "{name} ağa açılamıyor: bilgisayar bir ağa bağlı değil.",
    "{name} cannot be opened because the computer is not connected to a network.",
  ],
  "ports.lanFailed": ["{name} ağa açılamadı.", "{name} could not be opened to the network."],
  "ports.outside": ["N-Terminal dışında çalışıyor", "Running outside N-Terminal"],
  "ports.goToTab": ["Sekmesine git", "Go to its tab"],
  "ports.openTab": ["Klasöründe sekme aç", "Open a tab in its folder"],
  "ports.start": ["Başlat", "Start"],
  "ports.build": ["Derle", "Build"],
  "ports.stop": ["Durdur", "Stop"],
  "ports.restart": ["Yeniden başlat", "Restart"],
  "ports.others": ["Diğer komutlar", "Other commands"],
  "ports.run": ["{what}: {command}", "{what}: {command}"],
  "ports.stateRunning": ["Çalışıyor", "Running"],
  "ports.stateStarting": ["Başlatılıyor", "Starting"],
  "ports.stateStopping": ["Durduruluyor", "Stopping"],
  "ports.stateRestarting": ["Yeniden başlıyor", "Restarting"],
  "ports.stateIdle": ["Çalışmıyor", "Not running"],
  "ports.stateOutside": ["Açık", "Open"],
  "ports.building": ["Derleniyor", "Building"],
  "ports.notStopped": [
    "Komut durmadı, sekmesinde bir şey soruyor olabilir",
    "The command did not stop, it may be asking something in its tab",
  ],
  "ports.hotReload": ["Hot Reload", "Hot Reload"],
  "ports.hotStartTitle": [
    "Hot Reload ile başlat: {command}",
    "Start with Hot Reload: {command}",
  ],
  "ports.hotSwitchTitle": [
    "Hot Reload ile yeniden başlat: {command}",
    "Restart with Hot Reload: {command}",
  ],
  "ports.hotOn": [
    "Kaydettiğiniz kod çalışan uygulamaya kendiliğinden işleniyor",
    "Code you save is applied to the running app automatically",
  ],
  "ports.rebuildAsked": ["Yeniden derleniyor, sonucu sekmesinde", "Rebuilding, see its tab for the result"],
  "ports.rebuildFailed": [
    "Derleme başarısız, uygulama yeniden başlatılmadı",
    "The build failed, the app was not started again",
  ],
  "ports.killTitle": ["Program kapatılsın mı?", "Close the program?"],
  "ports.killMessage": [
    "{name} zorla kapatılacak ({ports}). Kaydedilmemiş işi varsa kaybolur.",
    "{name} will be force closed ({ports}). Any unsaved work in it is lost.",
  ],
  "ports.notKilled": [
    "{port} portu kapatılamadı. {name} hâlâ çalışıyor.",
    "Port {port} could not be closed. {name} is still running.",
  ],
  "ports.serviceTitle": ["Windows hizmeti durdurulsun mu?", "Stop the Windows service?"],
  "ports.serviceMessage": [
    "{name} ({ports}) “{service}” hizmetiyle çalışıyor. Hizmet durdurulacak; ona bağlı programların bağlantısı kopar.",
    "{name} ({ports}) runs as the “{service}” service. The service will be stopped, and programs that use it will be disconnected.",
  ],
  "ports.serviceDetail": [
    "Windows yönetici izni isteyecek. Hizmet, bilgisayar yeniden açılınca kendiliğinden başlayabilir.",
    "Windows will ask for administrator permission. The service may start again when the computer restarts.",
  ],
  "ports.adminTitle": ["Yönetici izniyle kapatılsın mı?", "Close as administrator?"],
  "ports.adminMessage": [
    "{name} ({ports}) kapatılamadı, N-Terminal'in yetkisi yetmiyor. Kapatmak için Windows yönetici izni isteyecek.",
    "{name} ({ports}) could not be closed because N-Terminal does not have permission. Windows will ask for administrator permission to close it.",
  ],
  "ports.adminConfirm": ["İzin iste", "Ask for permission"],
  "ports.declined": [
    "Yönetici izni verilmedi, {name} çalışmaya devam ediyor.",
    "Administrator permission was not given, so {name} is still running.",
  ],
  "ports.dependents": [
    "{name} durdurulmadı: çalışan başka hizmetler ona bağlı. Önce onları Windows'un Hizmetler ekranından durdurun.",
    "{name} was not stopped because other running services depend on it. Stop those first in the Windows Services app.",
  ],
  "ports.built": ["Başarılı", "Succeeded"],
  "ports.buildFailed": ["Başarısız", "Failed"],
  "ports.detail": ["Ayrıntı", "Details"],
  "ports.backToList": ["Listeye dön", "Back to list"],
  "ports.copied": ["Kopyalandı", "Copied"],
  "ports.processes": ["{n} süreç", "{n} processes"],
  "ports.otherPorts": ["Öteki portlar", "Other ports"],
  "ports.helperPorts": ["Yardımcı portlar", "Helper ports"],
  "ports.helperTitle": [
    "Aracın kendi kullandığı portlar; uygulamanın adresi değil",
    "Used by the tool itself, not your app's address",
  ],
  "ports.output": ["Son çıktı", "Last output"],
  "ports.commands": ["Projenin komutları", "Project commands"],
  "ports.runCommand": ["{command} komutunu çalıştır", "Run {command}"],

  // işler
  "jobs.title": ["İşler", "Jobs"],
  "jobs.titleWaiting": ["İşler ({n} iş sizi bekliyor)", "Jobs ({n} waiting for you)"],
  "jobs.new": ["Yeni iş", "New job"],
  "jobs.show": ["İşleri göster", "Show jobs"],
  "jobs.empty": ["Henüz iş yok.", "No jobs yet."],
  "jobs.filterLabel": ["Süzgeç", "Filter"],
  "jobs.filterUser": ["Sizi bekliyor", "Waiting for you"],
  "jobs.noneUser": ["Sizi bekleyen iş yok.", "No job is waiting for you."],
  "jobs.noneWorking": ["Çalışan iş yok.", "No job is running."],
  "jobs.pause": [
    "Sırayı duraklat (çalışan iş sürer, yenisi başlamaz)",
    "Pause the queue (running jobs go on, no new one starts)",
  ],
  "jobs.unpause": ["Sırayı sürdür", "Resume the queue"],
  "jobs.reopened": [
    "N-Terminal yeniden açıldı, sıra duraklatıldı.",
    "N-Terminal was reopened and the queue is paused.",
  ],
  "jobs.reopenedOne": [
    "N-Terminal kapalıyken “{title}” bitti. Sıra duraklatıldı.",
    "“{title}” finished while N-Terminal was closed. The queue is paused.",
  ],
  "jobs.reopenedMany": [
    "N-Terminal kapalıyken {n} iş bitti: {titles}. Sıra duraklatıldı.",
    "{n} jobs finished while N-Terminal was closed: {titles}. The queue is paused.",
  ],
  "jobs.readOnly": [
    "Sırayı başka bir N-Terminal yürütüyor; burada yalnızca görünüyor.",
    "Another N-Terminal is running the queue; here it is view only.",
  ],
  "jobs.unreadable": [
    "Sıranın dosyası (jobs.json) şu an okunamıyor. Okunabilir olunca sayfa kendiliğinden açılır.",
    "The queue file (jobs.json) can't be read right now. The page opens by itself once it can.",
  ],
  "jobs.newer": [
    "Bu sırayı daha yeni bir N-Terminal kaydetmiş. Değiştirmek için bu uygulamayı güncelleyin.",
    "A newer N-Terminal saved this queue. Update this app to change it.",
  ],
  "jobs.unsaved": [
    "Sıra diske yazılamıyor, yeniden deneniyor. Uygulamayı şimdi kapatırsanız son değişiklikler kaybolur.",
    "The queue can't be written to disk; trying again. If you close the app now, the latest changes are lost.",
  ],
  "jobs.requestFailed": ["İstek yerine getirilemedi: {reason}", "The request failed: {reason}"],
  "jobs.removed": ["“{title}” sıradan çıkarıldı", "“{title}” was removed from the queue"],
  "jobs.doneCount": ["{done}/{n} bitti", "{done}/{n} done"],
  "jobs.fold": ["{n} iş daha bitti", "{n} more done"],
  "jobs.foldSkipped": ["{n} iş atlandı", "{n} skipped"],
  "jobs.projectHint": ["Projenin bütün sonuçları", "All results of the project"],

  "jobs.starting": ["Başlıyor", "Starting"],
  "jobs.running": ["Çalışıyor", "Running"],
  "jobs.question": ["Soru sordu", "Has a question"],
  "jobs.permission": ["İzin istiyor", "Permission"],
  "jobs.plan": ["Plan hazır", "Plan ready"],
  "jobs.limit": ["Sınır doldu", "Limit reached"],
  "jobs.notReady": ["Hazır değil", "Not ready"],
  "jobs.sessionOpen": ["Session açık", "Session open"],
  "jobs.failed": ["Hata verdi", "Failed"],
  "jobs.interrupted": ["Yarım kaldı", "Interrupted"],
  "jobs.stopped": ["Durduruldu", "Stopped"],
  "jobs.unknown": ["Bilinmiyor", "Unknown"],
  "jobs.done": ["Bitti", "Done"],
  "jobs.skipped": ["Atlandı", "Skipped"],
  "jobs.queued": ["Sırada", "Queued"],
  "jobs.after": ["{n} bitince", "After {n}"],
  "jobs.paused": ["Duraklatıldı", "Paused"],
  "jobs.approval": ["Onay bekliyor", "Needs your OK"],
  "jobs.askFirst": ["Onayınızla", "Asks first"],
  "jobs.waitLimit": ["Sınır bekliyor", "Waits for limit"],
  "jobs.waitSlot": ["Yer bekliyor", "Waits for a slot"],
  "jobs.waitFolder": ["Klasör meşgul", "Folder busy"],

  "jobs.whyAfter": ["“{title}” bitince başlar.", "Starts when “{title}” is done."],
  "jobs.whyPaused": ["Sıra duraklatıldı.", "The queue is paused."],
  "jobs.whyAskFirst": ["Sırası gelince size soracak.", "It will ask you when its turn comes."],
  "jobs.whyApproval": [
    "Sırası geldi, sizin başlatmanızı bekliyor.",
    "It is next and waits for you to start it.",
  ],
  "jobs.whyLimit": [
    "Kullanım sınırı sıfırlanınca başlar.",
    "Starts when the usage limit resets.",
  ],
  "jobs.whySlot": [
    "Aynı anda çalışan proje sınırı dolu. Biri bitince başlar.",
    "As many projects as you allow are running. It starts when one is done.",
  ],
  "jobs.whyFolder": [
    "Bu klasörde başka bir Claude çalışıyor. O bitince başlar.",
    "Another Claude is working in this folder. It starts when that is done.",
  ],
  "jobs.whySession": [
    "Session başka bir yerde açık. Orada kapanınca başlar.",
    "The session is open elsewhere. It starts when it is closed there.",
  ],
  "jobs.whyStarting": ["Claude açılıyor.", "Claude is starting."],
  "jobs.crowded": [
    "Bu klasörde başka bir Claude da çalışıyor.",
    "Another Claude is also working in this folder.",
  ],
  "jobs.canContinue": [
    "Kaldığı yerden sürdürebilirsiniz.",
    "You can continue from where it stopped.",
  ],
  "jobs.limitResets": [
    "Sınır sıfırlanınca ({when}) kendiliğinden sürer.",
    "It continues by itself when the limit resets ({when}).",
  ],
  "jobs.limitManual": [
    "Sınır sıfırlanınca sürdürebilirsiniz.",
    "You can continue when the limit resets.",
  ],

  "jobs.problemMissing": ["Claude Code bulunamadı.", "Claude Code was not found."],
  "jobs.problemOld": [
    "Claude Code {version} eski, güncellenmesi gerekiyor.",
    "Claude Code {version} is too old and needs an update.",
  ],
  "jobs.problemLogin": ["Claude'da oturum açılmamış.", "You are not signed in to Claude."],
  "jobs.problemDisabled": [
    "Claude'un arka plan sessionları kapatılmış (disableAgentView ayarı).",
    "Claude's background sessions are turned off (the disableAgentView setting).",
  ],
  "jobs.problemFolder": ["Klasör bulunamadı.", "The folder was not found."],
  "jobs.problemTrust": [
    "Klasör Claude'a tanıtılmamış.",
    "Claude has not been told to trust this folder.",
  ],
  "jobs.problemTalk": ["Sürdürülecek sohbet silinmiş.", "The chat to continue was deleted."],
  "jobs.problemWorktree": [
    "Bu session, Claude'un kendi açtığı bir worktree'de; ona şimdilik iş verilemiyor. Baştan başlatırsanız iş yeni bir sessionda çalışır.",
    "This session is in a worktree Claude made for it; jobs can't run there yet. If you start over, the job runs in a new session.",
  ],
  "jobs.problemGone": ["İş Claude'un listesinde yok.", "The job is not in Claude's list."],
  "jobs.problemStoppedElsewhere": [
    "Başka bir yerden durduruldu.",
    "It was stopped from somewhere else.",
  ],
  "jobs.problemLost": [
    "Claude iş bitmeden kapandı.",
    "Claude closed before the job was done.",
  ],
  "jobs.problemQuiet": [
    "Claude turunu bitirdi ama iş sürüyor görünüyor, on dakikadır hareket yok. Arkada bir komutu bekliyor olabilir.",
    "Claude ended its turn but the job still counts as running, with no activity for ten minutes. It may be waiting for a command.",
  ],
  "jobs.problemByYou": ["Siz durdurdunuz.", "You stopped it."],
  "jobs.problemTimeLimit": ["Süre sınırına ulaştı.", "It reached the time limit."],
  "jobs.problemTimeout": ["Claude yanıt vermedi.", "Claude did not respond."],
  "jobs.problemNone": ["Claude nedenini yazmadı.", "Claude gave no reason."],

  "jobs.asksCommand": [
    "Claude şu komut için izin istiyor:",
    "Claude asks for permission to run:",
  ],
  "jobs.asksTool": [
    "Claude {tool} aracı için izin istiyor:",
    "Claude asks for permission to use {tool}:",
  ],
  "jobs.asksPlain": ["Claude bir izin bekliyor.", "Claude is waiting for a permission."],
  "jobs.permissionHint": [
    "İzni yalnızca siz, sekmede verirsiniz.",
    "Only you can give permission, in its tab.",
  ],
  "jobs.planHint": [
    "Planı yalnızca siz, sekmede onaylarsınız.",
    "Only you can approve the plan, in its tab.",
  ],
  "jobs.answer": ["Yanıtınızı yazın", "Type your answer"],
  "jobs.answerOr": ["Ya da yanıtınızı yazın", "Or type your answer"],
  "jobs.answerSend": ["Gönder", "Send"],
  "jobs.answerEmpty": ["Önce yanıtı yazın", "Type the answer first"],
  "jobs.answerUnsent": [
    "Yanıtınız iletilemedi, metni burada duruyor.",
    "Your answer could not be delivered. Its text is kept here.",
  ],
  "jobs.answerElsewhere": [
    "Session başka bir yerde açık. Orada yanıtlayın ya da orayı kapatın.",
    "The session is open elsewhere. Answer there, or close it there.",
  ],
  "jobs.answerInTab": ["Sekmede yanıtla", "Answer in a tab"],
  "jobs.openTab": ["Sekmede aç", "Open in a tab"],
  "jobs.goToTab": ["Sekmeye git", "Go to its tab"],
  "jobs.stop": ["Durdur", "Stop"],
  "jobs.markDone": ["Bitti say", "Mark as done"],
  "jobs.skip": ["Atla", "Skip"],
  "jobs.continue": ["Sürdür", "Continue"],
  "jobs.restart": ["Baştan başlat", "Start over"],
  "jobs.retry": ["Yeniden dene", "Try again"],
  "jobs.start": ["Başlat", "Start"],
  "jobs.startNow": ["Şimdi başlat", "Start now"],
  "jobs.edit": ["Düzenle", "Edit"],
  "jobs.moveUp": ["Yukarı", "Up"],
  "jobs.moveDown": ["Aşağı", "Down"],
  "jobs.remove": ["Çıkar", "Remove"],
  "jobs.addAgain": ["Yeniden ekle", "Add again"],
  "jobs.followUp": ["Devam işi ekle", "Add a follow-up"],
  "jobs.seeChat": ["Sohbeti gör", "See the chat"],
  "jobs.backToJob": ["İşe dön", "Back to the job"],
  "jobs.result": ["Sonuç", "Result"],
  "jobs.noResult": ["Claude bir sonuç yazmadı.", "Claude did not write a result."],
  "jobs.lastMessage": ["Son mesaj", "Last message"],
  "jobs.task": ["İş", "Job"],
  "jobs.duration": ["Süre", "Time"],
  "jobs.durationLimit": ["{time} (sınır {limit})", "{time} (limit {limit})"],
  "jobs.tokens": ["Token", "Tokens"],
  "jobs.tokensOut": ["{n} çıktı", "{n} output"],
  "jobs.session": ["Session", "Session"],
  "jobs.sessionNew": ["Yeni session", "New session"],
  "jobs.sessionPrevious": ["Önceki işle aynı", "Same as the previous job"],
  "jobs.lastMove": ["Son hareket", "Last activity"],
  "jobs.previous": ["Önceki", "Previous"],
  "jobs.next": ["Sıradaki", "Next"],
  "jobs.results.one": ["{n} sonuç", "{n} result"],
  "jobs.results.other": ["{n} sonuç", "{n} results"],
  "jobs.copyAll": ["Hepsini kopyala", "Copy all"],
  "jobs.projectEmpty": ["Bu projede biten iş yok.", "No job is done in this project."],

  "jobs.editTitle": ["İşi düzenle", "Edit job"],
  "jobs.editLate": [
    "“{title}” bu arada başladı. Yazdığınız formda, yeni iş olarak duruyor.",
    "“{title}” started in the meantime. What you wrote is still in the form, as a new job.",
  ],
  "jobs.project": ["Proje", "Project"],
  "jobs.projectMissing": ["Önce projeyi seçin", "Choose the project first"],
  "jobs.place": ["Nerede", "Where"],
  "jobs.placeNew": ["Yeni sessionda", "In a new session"],
  "jobs.placePrevious": ["Önceki sessionda", "In the previous session"],
  "jobs.placeSession": ["Şu sessionda", "In this session"],
  "jobs.textPlaceholder": [
    "Claude'a ne yaptırmak istiyorsunuz? Dosyayı @yolu ile gösterebilirsiniz.",
    "What should Claude do? You can point to a file with @path.",
  ],
  "jobs.textEmpty": ["Önce işi yazın", "Write the job first"],
  "jobs.split": [
    "{n} madde var, her biri ayrı iş olsun",
    "There are {n} items, make each one a separate job",
  ],
  "jobs.namePlaceholder": ["Boşsa metinden alınır", "Taken from the text if empty"],
  "jobs.withPrevious": [
    "Önceki işin sonucunu da ver",
    "Include the previous job's result",
  ],
  "jobs.askMe": ["Başlamadan bana sor", "Ask me before it starts"],
  "jobs.moreOptions": ["Diğer seçenekler", "More options"],
  "jobs.permissionMode": ["İzin", "Permission"],
  "jobs.permissionEdits": ["Düzenlemeye izin ver", "Allow edits"],
  "jobs.permissionAsk": ["Hepsini sor", "Ask for everything"],
  "jobs.permissionPlan": ["Önce planı göstersin", "Show the plan first"],
  "jobs.model": ["Model", "Model"],
  "jobs.timeLimit": ["Süre sınırı", "Time limit"],
  "jobs.limitNone": ["Sınırsız", "No limit"],
  "jobs.limitHours": ["{n} saat", "{n} h"],
  "jobs.limitMinutes": ["{n} dakika", "{n} min"],
  "jobs.noteLabel": ["Claude'a ayrıca söylenecekler", "What else to tell Claude"],
  "jobs.note": [
    "Bu iş sırada çalışıyor, başında kimse olmayabilir. Devam edebiliyorsan sormadan sürdür. Edemiyorsan ya da işi bitiremediysen nedenini yaz, tek bir soru sor ve dur. Bitince ne yaptığını birkaç cümleyle yaz.",
    "This job runs from a queue and nobody may be watching. If you can go on, continue without asking. If you cannot, or could not finish the job, write why, ask a single question and stop. When you are done, write what you did in a few sentences.",
  ],
  "jobs.noteCommit": [
    "Ben istemedikçe commit, push ve PR yapma.",
    "Do not commit, push or open a PR unless I ask.",
  ],
  "jobs.enqueue": ["Sıraya ekle", "Add to the queue"],
  "jobs.enqueueMany": ["{n} işi sıraya ekle", "Add {n} jobs to the queue"],

  "jobs.setup": ["İşler için kurulum", "Setup for jobs"],
  "jobs.setupHint": [
    "İşleri bu bilgisayardaki Claude Code çalıştırır.",
    "Claude Code on this computer runs the jobs.",
  ],
  "jobs.stepInstall": ["Claude Code'u kur", "Install Claude Code"],
  "jobs.stepUpdate": ["Claude Code'u güncelle", "Update Claude Code"],
  "jobs.stepLogin": ["Oturum aç", "Sign in"],
  "jobs.stepEnable": [
    "Claude'un arka plan sessionlarını aç (disableAgentView ayarı)",
    "Turn on Claude's background sessions (the disableAgentView setting)",
  ],
  "jobs.stepTrust": [
    "Projeyi Claude'a tanıt (yalnızca yeni projede)",
    "Let Claude trust the project (new projects only)",
  ],
  "jobs.stepTrustHint": [
    "Claude sorunca “Yes, I trust this folder” satırını seçin.",
    "When Claude asks, choose “Yes, I trust this folder”.",
  ],
  "jobs.stepWrite": ["Sekmeye yaz", "Type it in a tab"],
  "jobs.stepWriteHint": [
    "Komutu yeni bir sekmeye yazar, Enter'a siz basarsınız",
    "Types the command in a new tab, you press Enter",
  ],
  "jobs.setupReady": ["Hazır", "Ready"],
  "jobs.addFirst": ["İlk işi ekle", "Add the first job"],

  "jobs.noticeQuestion": ["“{title}” soru sordu", "“{title}” has a question"],
  "jobs.noticePermission": ["“{title}” izin istiyor", "“{title}” asks for permission"],
  "jobs.noticePlan": ["“{title}” planını hazırladı", "“{title}” has its plan ready"],
  "jobs.noticeApproval": ["“{title}” onayınızı bekliyor", "“{title}” waits for your OK"],
  "jobs.noticeStuck": ["“{title}” takıldı", "“{title}” is stuck"],
  "jobs.noticeAllDone": ["{project}: bütün işler bitti", "{project}: all jobs are done"],
  "jobs.noticeStopFailed": ["“{title}” durdurulamadı", "“{title}” could not be stopped"],

  "agents.delete": ["Sessionı sil", "Delete session"],
  "agents.deleteOpen": ["Sessionı sil (açık)", "Delete session (open)"],
  "agents.deletePicked": ["{n} sessionı sil", "Delete {n} sessions"],
  "agents.deleteMessage": [
    "\"{name}\" silinecek. Kaydı çöp kutusuna taşınır; oradan geri almadıkça {tool} bu konuşmayı sürdüremez.",
    "\"{name}\" will be deleted. Its record moves to the trash; {tool} can't resume this conversation unless you restore it.",
  ],
  "agents.deleteManyMessage": [
    "{n} session silinecek. Kayıtları çöp kutusuna taşınır; oradan geri almadıkça bu konuşmalar sürdürülemez.",
    "{n} sessions will be deleted. Their records move to the trash; these conversations can't be resumed unless you restore them.",
  ],
  "agents.deleteSkipped": [
    "Açık olan {n} session silinmeyecek.",
    "{n} open sessions will be kept.",
  ],
  "agents.deleteApp": [
    "Masaüstü uygulamasının kendi listesindeki satır kalır.",
    "The entry in the desktop app's own list stays.",
  ],
  "agents.deleteOnlyOpen": [
    "Açık session silinemez, önce kapatın.",
    "An open session can't be deleted, close it first.",
  ],
  "agents.deleteFailed.one": ["{n} session silinemedi", "Could not delete {n} session"],
  "agents.deleteFailed.other": ["{n} session silinemedi", "Could not delete {n} sessions"],
  "agents.deleteGroupTitle": ["Session grubunu sil", "Delete session group"],
  "agents.deleteGroupMessage": [
    "\"{name}\" grubu silinecek. İçindeki sessionlar silinmez, gruptan çıkar.",
    "The \"{name}\" group will be deleted. Its sessions are kept and leave the group.",
  ],
  "agents.deleteSubgroupMessage": [
    "\"{name}\" alt grubu silinecek. İçindekiler silinmez, \"{parent}\" grubuna geçer.",
    "The \"{name}\" subgroup will be deleted. Its contents are kept and move to \"{parent}\".",
  ],
  "agents.deleteParentMessage": [
    "\"{name}\" grubu silinecek. Alt grupları ve sessionlar silinmez: alt gruplar kendi başına kalır, doğrudan bu gruptaki sessionlar gruptan çıkar.",
    "The \"{name}\" group will be deleted. Its subgroups and sessions are kept: the subgroups stay on their own, sessions directly in this group leave it.",
  ],

  // --------------------------------------------------------- tüm sessionlar
  "board.title": ["Tüm sessionlar", "All sessions"],
  "board.search": ["Session ara", "Search sessions"],
  "board.onlyFavorites": ["Yalnızca favori klasörler", "Favorite folders only"],
  "board.collapseAll": ["Tüm klasörleri daralt", "Collapse all folders"],
  "board.expandAll": ["Tüm klasörleri genişlet", "Expand all folders"],
  "board.refresh": ["Yenile", "Refresh"],
  "board.group": ["Grupla", "Group"],
  "board.groupTitle": ["Klasöre göre grupla", "Group by folder"],
  "board.busy": ["Çalışıyor", "Working"],
  "board.waiting": ["Sizi bekliyor", "Waiting for you"],
  "board.filterLabel": ["Duruma göre süz", "Filter by status"],
  "board.colState": ["Durum", "Status"],
  "board.noneBusy": ["Çalışan session yok.", "No session is working."],
  "board.noneWaiting": ["Sizi bekleyen session yok.", "No session is waiting for you."],
  "board.addFavorite": ["Favorilere ekle", "Add to favorites"],
  "board.removeFavorite": ["Favorilerden çıkar", "Remove from favorites"],
  "board.hideFolder": ["Klasörü gizle", "Hide folder"],
  "board.unhideFolder": ["Klasörü gizleme", "Unhide folder"],
  "board.showHidden": ["Gizli klasörleri göster", "Show hidden folders"],
  "board.detail": ["Session ayrıntısı", "Session details"],
  "board.pickOne": [
    "Ayrıntısını görmek için soldan bir session seçin",
    "Pick a session on the left to see its details",
  ],
  "board.backToTerminal": ["Terminale dön", "Back to the terminal"],
  "board.resume": ["Terminalde sürdür", "Resume in the terminal"],
  "board.closed": ["Kapalı", "Closed"],
  "board.started": ["Başlangıç", "Started"],
  "board.lastRun": ["Son kullanım", "Last used"],
  "board.messages": ["Son mesajlar", "Recent messages"],
  "board.you": ["Siz", "You"],
  "board.messagesReading": ["Mesajlar okunuyor…", "Reading messages…"],
  "board.messagesNone": ["Gösterilecek mesaj yok", "No messages to show"],
  "board.messagesUnreadable": [
    "Bu sessionın mesajları okunamıyor",
    "The messages of this session can't be read",
  ],
  "board.backToTabs": ["Sekmelere dön", "Back to tabs"],
  "board.folderName": ["Klasör adı", "Folder name"],
  "board.import": ["SessionBoard'dan içe aktar", "Import from SessionBoard"],
  "board.importOwn": ["Bu bilgisayardaki kayıttan", "From this computer"],
  "board.importFile": ["Dosya seçerek…", "Choose a file…"],
  "board.importPick": ["SessionBoard kaydını seç (state.json)", "Choose the SessionBoard file (state.json)"],
  "board.importNotFound": [
    "Bu bilgisayarda SessionBoard kaydı yok. Dosya seçerek aktarabilirsiniz.",
    "No SessionBoard data on this computer. You can choose a file instead.",
  ],
  "board.importFailed": ["SessionBoard kaydı okunamadı: {error}", "Could not read SessionBoard data: {error}"],
  "board.importNothing": [
    "SessionBoard kaydında aktarılacak yeni bir şey yok.",
    "Nothing new to import from SessionBoard.",
  ],
  "board.importMessage": [
    "Aktarılacak: {groups} grup, {sessions} session, {folders} klasör ayarı. Buradaki gruplarınız olduğu gibi kalır.",
    "To import: {groups} groups, {sessions} sessions, {folders} folder settings. Your groups here stay as they are.",
  ],
  "board.importMissing": [
    "{n} sessionın bu bilgisayarda kaydı yok, atlanacak.",
    "{n} sessions have no record on this computer and will be skipped.",
  ],
  "board.importConfirm": ["İçe aktar", "Import"],
  "board.imported": ["SessionBoard grupları aktarıldı", "SessionBoard groups imported"],
  "board.ungrouped": ["Grupsuz", "Ungrouped"],
  "board.newMain": ["Yeni ana grup", "New main group"],
  "board.newMainEntry": ["Yeni ana grup…", "New main group…"],
  "board.newMainName": ["Ana grup {n}", "Main group {n}"],
  "board.mainName": ["Ana grup adı", "Main group name"],
  "board.mainEmpty": ["Klasörleri buraya sürükleyin", "Drag folders here"],
  "board.moveToMain": ["Ana gruba taşı", "Move to main group"],
  "board.leaveMain": ["Ana gruptan çıkar", "Remove from main group"],
  "board.deleteMain": ["Ana grubu sil", "Delete main group"],
  "board.deleteMainMessage": [
    "\"{name}\" ana grubu silinecek. Klasörler ve sessionlar silinmez, klasörler en üste döner.",
    "The \"{name}\" main group will be deleted. Folders and sessions are kept, the folders return to the top level.",
  ],
  "board.sortByName": ["Klasörleri ada göre sırala", "Sort folders by name"],
  "board.pickedSessions": ["{n} session seçili", "{n} sessions selected"],
  "board.pickedFolders": ["{n} klasör seçili", "{n} folders selected"],
  "board.count": ["{n} session · {m} klasör", "{n} sessions · {m} folders"],
  "board.hiddenCount": ["{n} gizli", "{n} hidden"],
  "board.updated": ["Güncellendi {time}", "Updated {time}"],
  "board.reading": ["Sessionlar okunuyor…", "Reading sessions…"],
  "board.noMatch": ["Eşleşen session yok.", "No matching sessions."],
  "board.noFavorites": [
    "Favori klasör yok. Bir klasöre sağ tıklayıp favorilere ekleyebilirsiniz.",
    "No favorite folders. Right-click a folder to add it to favorites.",
  ],

  // ------------------------------------------------------------------- panel
  "panel.close": ["Paneli kapat", "Close panel"],

  // ----------------------------------------------------------------- geçmiş
  "history.scopeTab": ["Bu sekme", "This tab"],
  "history.scopeGroup": ["Bu grup", "This group"],
  "history.scopeAll": ["Tümü", "All"],
  "history.searchPlaceholder": ["Komut veya dizin ara…", "Search command or folder…"],
  "history.hideDupes": ["Tekrarları gizle", "Hide duplicates"],
  "history.emptyTab": [
    "Bu sekmede henüz komut çalıştırılmadı.\nKomutlar çalıştıkça burada birikir.",
    "No commands have run in this tab yet.\nThey pile up here as you run them.",
  ],
  "history.empty": ["Kayıtlı komut yok.", "No commands recorded."],
  "history.running": ["Çalışıyor", "Running"],
  "history.duration": ["Süre: {value}", "Duration: {value}"],
  "history.noActiveTerminal": ["Etkin bir terminal yok", "No active terminal"],
  "history.clipboardFailed": ["Panoya yazılamadı", "Could not write to clipboard"],
  "history.copied.one": ["{n} komut kopyalandı", "{n} command copied"],
  "history.copied.other": ["{n} komut kopyalandı", "{n} commands copied"],
  "history.deleted.one": ["{n} kayıt silindi", "{n} record deleted"],
  "history.deleted.other": ["{n} kayıt silindi", "{n} records deleted"],
  "history.insertTitle": [
    "Komutu istem satırına yaz (çalıştırmaz)",
    "Insert the command at the prompt (does not run it)",
  ],
  "history.runTitle": ["Seçili komutları çalıştır", "Run the selected commands"],
  "history.copyTitle": ["Panoya kopyala", "Copy to clipboard"],
  "history.deleteTitle": [
    "Seçili kayıtları geçmişten sil",
    "Delete the selected records from history",
  ],
  "history.outcomeAll": ["Hepsi", "All"],
  "history.outcomeOk": ["Başarılı", "Succeeded"],
  "history.outcomeErr": ["Hatalı", "Failed"],
  "history.noSearchMatch": ["Bu aramaya uyan komut yok.", "No command matches this search."],
  "history.exitCode": ["Çıkış {code}", "Exit {code}"],
  "history.unknown": ["Bilinmiyor", "Unknown"],
  "history.source": ["Kaynak: {source}", "Source: {source}"],
  "history.selected": ["{n} kayıt seçili", "{n} selected"],
  "history.pickOne": ["Ayrıntısı için bir komut seçin", "Select a command for its details"],
  "history.copyAll": ["Listedekilerin hepsini kopyala", "Copy everything listed"],
  "history.options": ["Geçmiş seçenekleri", "History options"],
  "history.selectedPrefix": ["{n} seçili / ", "{n} selected / "],
  "history.records.one": ["{value} kayıt", "{value} record"],
  "history.records.other": ["{value} kayıt", "{value} records"],
  "history.btnInsert": ["Yaz", "Insert"],
  "history.btnRun": ["Çalıştır", "Run"],
  "history.btnCopy": ["Kopyala", "Copy"],
  "history.btnDelete": ["Sil", "Delete"],
  "history.btnClear": ["Temizle", "Clear"],
  "history.clearScopeTitle": [
    "Bu kapsamdaki geçmişi temizle",
    "Clear the history in this scope",
  ],

  // --------------------------------------------------------- geçmişte arama
  "recall.placeholderAll": ["Tüm geçmişte ara…", "Search all history…"],
  "recall.placeholderTab": [
    "Bu sekmenin geçmişinde ara… (Ctrl+A: tüm sekmeler)",
    "Search this tab's history… (Ctrl+A: all tabs)",
  ],
  "recall.emptyAll": ["Henüz kayıtlı komut yok.", "No commands recorded yet."],
  "recall.emptyTab": [
    "Bu sekmede henüz komut çalıştırılmadı. Ctrl+A ile tüm geçmişe bakabilirsiniz.",
    "No commands have run in this tab yet. Press Ctrl+A to search all history.",
  ],
  "recall.noMatch": ["Eşleşen komut yok.", "No matching command."],
  "recall.favorite": ["Favori", "Favorite"],
  "recall.enter": ["Enter çalıştır", "Enter to run"],
  "recall.tabKey": ["Tab yalnızca yaz", "Tab to insert only"],
  "recall.scope": ["Ctrl+A kapsam: {scope}", "Ctrl+A scope: {scope}"],
  "recall.showFavorites": ["Favoriler (Ctrl+F)", "Favorites (Ctrl+F)"],
  "recall.scopeAll": ["tüm sekmeler", "all tabs"],
  "recall.scopeTab": ["bu sekme", "this tab"],

  // -------------------------------------------------------------- favoriler
  "fav.commandEmpty": ["Komut boş olamaz", "Command cannot be empty"],
  "fav.onlyGroup": ["Yalnızca: {name}", "Only: {name}"],
  "fav.save": ["Kaydet", "Save"],
  "fav.add": ["Ekle", "Add"],
  "fav.emptyLine1": ["Henüz favori yok.", "No favorites yet."],
  "fav.emptyLine2": [
    "Geçmiş listesinde bir komutun yanındaki \u2606 işaretine basarak",
    "Press the \u2606 next to a command in the history list,",
  ],
  "fav.emptyCompact": [
    "Geçmişte bir komutu seçip yıldıza ya da yukarıdaki + düğmesine basın.",
    "Select a command in the history and press the star, or press + above.",
  ],
  "fav.emptyLine3": ["ya da aşağıdaki {button} ile ekleyebilirsiniz.", "or use {button} below."],
  "fav.noSearchMatch": ["Bu aramaya uyan favori yok.", "No favorite matches this search."],
  "fav.pickOne": ["Ayrıntısı için bir favori seçin", "Select a favorite for its details"],
  "fav.newButton": ["+ Favori", "+ Favorite"],
  "fav.count.one": ["{n} favori", "{n} favorite"],
  "fav.count.other": ["{n} favori", "{n} favorites"],
  "fav.searchPlaceholder": ["Favorilerde ara…", "Search favorites…"],
  "fav.thisGroup": ["Bu grup", "This group"],
  "fav.commandPlaceholder": ["Komut (zorunlu)", "Command (required)"],
  "fav.labelPlaceholder": ["Kısa ad (isteğe bağlı)", "Short name (optional)"],
  "fav.notePlaceholder": ["Not (isteğe bağlı)", "Note (optional)"],
  "fav.cwdPlaceholder": [
    "Klasör — boşsa etkin sekmenin klasörü",
    "Folder — empty means the active tab's folder",
  ],
  "fav.allGroups": ["Tüm gruplarda görünsün", "Show in all groups"],
  // "Klasör" DEĞİL: hemen üstteki alan da klasör diyor (çalışma dizini) ve
  // iki alan aynı kelimeyle karşılaşınca hangisinin ne olduğu belirsizleşiyor.
  // Listedeki başlık da "Gruplanmamış" diyor; adlandırma onunla tutarlı.
  "fav.folderPlaceholder": ["Grup adı (isteğe bağlı)", "Group name (optional)"],
  // Klasörü olmayan favorilerin başlığı. Boş bırakmak bir eksiklik değil,
  // bir seçim: liste düz de kullanılabilmeli.
  "fav.collapseFolder": ["Grubu daralt", "Collapse group"],
  "fav.expandFolder": ["Grubu aç", "Expand group"],
  "fav.ungrouped": ["Gruplanmamış", "Ungrouped"],
  "fav.rowHint": [
    "Çift tık: çalıştır · tık: istem satırına yaz",
    "Double-click: run · click: insert at prompt",
  ],
  "fav.lastUsed": ["Son: {when}", "Last: {when}"],
  // Kısaltma: komut kutusunda favoriyi çalıştıran tek sözcük (`lib/aliases.ts`).
  // "(alias)" bilerek İngilizce: kabuk kullanıcısının tanıdığı terim bu; yalnız
  // "Kısaltma" yazınca "Kısa ad" alanıyla karıştırılıyordu (BİLDİRİLEN).
  "fav.aliasPlaceholder": [
    "Kısaltma (alias) — isteğe bağlı, ör. nrb",
    "Alias (optional) — e.g. nrb",
  ],
  "fav.aliasSpace": [
    "Kısaltma tek sözcük olmalı, boşluk içeremez.",
    "An alias must be a single word without spaces.",
  ],
  "fav.aliasTaken": [
    "“{alias}” kısaltması zaten “{command}” için kullanılıyor.",
    "The alias “{alias}” is already used for “{command}”.",
  ],
  "fav.aliasTitle": [
    "Kısaltma (alias): komut kutusuna {alias} yazıp Enter'a basın",
    "Alias: type {alias} in the command box and press Enter",
  ],
  // Formdaki komut başka bir favoride: kayıt engelli, çıkış yolu yanındaki
  // düğme (`FavoritesPanel` › `duplicate`). {name} favorinin kısa adı ya da komutu.
  "fav.duplicate": [
    "Bu komut zaten favorilerde: “{name}”.",
    "This command is already a favorite: “{name}”.",
  ],
  "fav.editExisting": ["Mevcut favoriyi düzenle", "Edit the existing favorite"],

  // -------------------------------------------------------------- arama çubuğu
  "find.placeholder": ["Terminalde ara…", "Search in terminal…"],
  "find.caseSensitive": ["Büyük/küçük harf duyarlı", "Match case"],
  "find.wholeWord": ["Tam sözcük", "Whole word"],
  "find.prev": ["Önceki (Shift+Enter)", "Previous (Shift+Enter)"],
  "find.next": ["Sonraki (Enter)", "Next (Enter)"],
  "find.close": ["Kapat (Esc)", "Close (Esc)"],
  // Açık dosyada arama (görüntüleyicinin çubuğu, `FileFind`).
  "viewerFind.placeholder": ["Dosyada ara…", "Find in file…"],

  // --------------------------------------------------------------- durum çubuğu
  "status.revealHint": ["({fm}'de açmak için tıklayın)", "(click to open in {fm})"],
  "status.running": ["Komut çalışıyor", "Command running"],
  // Bu açıklamalar bir zamanlar ROZET ipuçlarıydı; rozetler çubuktan kalkıp
  // "⋯" menüsüne taşındı (gerekçesi `StatusBar.tsx`) ve metinler menü
  // satırının ipucu olarak orada duruyor. Değerleri kısa (`status.value*`),
  // "neden" ise burada — kısa değer tek başına ne yapılacağını söylemiyor.
  "status.integrationOnTitle": [
    "Kabuk entegrasyonu etkin: komut metni ve çıkış kodu kabuktan geliyor",
    "Shell integration active: command text and exit code come from the shell",
  ],
  "status.integrationOffTitle": [
    "Kabuk entegrasyonu yok: komutlar ekran tamponundan okunuyor, çıkış kodu bilinmiyor",
    "No shell integration: commands are read from the screen buffer, exit code unknown",
  ],
  // Bu satır KABUĞUN tamamlamasını anlatıyor, uygulamanınkini değil. Ayrım
  // önemliydi: "desteklenmiyor" yazınca kullanıcı hiç öneri almadığını
  // sanıyordu, oysa uygulamanın kendi listesi her kabukta çalışıyor ve o
  // sırada ekranda duruyordu. Metinler yalnızca kabuk hakkında konuşuyor.
  "status.predictionOffTitle": [
    "Kabuğun geçmişten tamamlaması kapalı. Ayarlar › Davranış › Kabuğun geçmişten tamamlaması ile açabilirsiniz.\n\nUygulamanın kendi öneri listesi bundan bağımsız çalışmaya devam ediyor.",
    "The shell's history completion is off. Turn it on in Settings › Behavior › The shell's history completion.\n\nThe app's own suggestion list keeps working independently.",
  ],
  "status.predictionOnTitle": [
    "Kabuğun geçmişten tamamlaması etkin ({view}): daha önce çalıştırdığınız komutlar yazarken tamamlanıyor.",
    "The shell's history completion is active ({view}): commands you have run before are completed as you type.",
  ],
  "status.predictionUnsupportedTitle": [
    "Bu kabuk geçmişten tamamlama çizemiyor: PSReadLine 2.2+ gerekiyor, kurulu sürüm daha eski.\n\nUygulamanın kendi öneri listesi çalışmaya devam ediyor; eksik olan yalnızca kabuğun satır içi soluk metni.\n\nOnu da istiyorsanız PowerShell'de bir kez şunu çalıştırın:\nInstall-Module PSReadLine -MinimumVersion 2.2.6 -Force -SkipPublisherCheck\n\nSonra sekmeyi yeniden başlatın (sağ tık › Kabuğu yeniden başlat).",
    "This shell cannot draw history completion: PSReadLine 2.2+ is required and the installed version is older.\n\nThe app's own suggestion list keeps working; only the shell's inline ghost text is missing.\n\nIf you want that too, run this once in PowerShell:\nInstall-Module PSReadLine -MinimumVersion 2.2.6 -Force -SkipPublisherCheck\n\nThen restart the tab (right-click › Restart shell).",
  ],
  // Mac'te bu durum artık BEKLENMİYOR: zsh-autosuggestions uygulamayla birlikte
  // geliyor ve kurulum gerektirmiyor. Buraya düşülüyorsa eklenti dosyası
  // okunamamış demektir — kullanıcının kuracağı bir şey yok, o yüzden metin de
  // kurulum tarifi vermiyor.
  "status.predictionUnsupportedTitleMac": [
    "Kabuğun satır içi tamamlaması yüklenemedi. Bu beklenen bir durum değil: eklenti uygulamayla birlikte geliyor, ayrıca kurmanız gereken bir şey yok.\n\nSekmeyi yeniden başlatmayı deneyin (sağ tık › Kabuğu yeniden başlat).\n\nUygulamanın kendi öneri listesi bundan bağımsız çalışıyor.",
    "The shell's inline completion could not be loaded. This is unexpected: the plugin ships with the app, so there is nothing for you to install.\n\nTry restarting the tab (right-click › Restart shell).\n\nThe app's own suggestion list works independently.",
  ],
  // Bu ikisi menüde TEK SATIR olarak okunuyor ("8 komut", "1 sekme"), etiket
  // + değer olarak değil: "Kayıtlı komut | 8" aynı şeyi iki sütuna bölüyor ve
  // hiçbir şey kazandırmıyordu. `status.tabs` ayrıca komut paletinde de
  // kullanılıyor (grup satırının ipucu).
  "status.commands.one": ["{n} komut", "{n} command"],
  "status.commands.other": ["{n} komut", "{n} commands"],
  "status.tabs.one": ["{n} sekme", "{n} tab"],
  "status.tabs.other": ["{n} sekme", "{n} tabs"],
  "status.portable": ["Taşınabilir", "Portable"],
  "status.portableTitle": [
    "Ayarlar exe'nin yanındaki klasörde: {path}",
    "Settings live in a folder next to the exe: {path}",
  ],
  "status.restored": ["Oturum geri yüklendi", "Session restored"],
  // "⋯" menüsü: durum okumalarının TAMAMI burada. Etiketler iki sütun —
  // solda ne olduğu, sağda değeri ("Profil | Zsh"). Çubuk yalnızca kimliği
  // taşıyor (grup, profil, yol); okumalar oraya sığdıkları için değil,
  // kullanıcı onları sürekli görmek istemediği için menüye indi.
  "status.moreTitle": ["Durum bilgileri", "Status details"],
  "status.moreHeader": ["Durum", "Status"],
  "status.fieldGroup": ["Grup", "Group"],
  "status.fieldCwd": ["Çalışma dizini", "Working directory"],
  "status.fieldIntegration": ["Komut takibi", "Command tracking"],
  // "Kabuk önerisi" ne dediği anlaşılmıyordu: neyin önerildiği de, kimin
  // önerdiği de belirsizdi. Yapılan iş tam olarak şu — kabuk, GEÇMİŞTE
  // çalıştırdığınız komutlardan satırın kalanını tamamlıyor. Ad da onu diyor.
  "status.fieldPrediction": ["Geçmişten tamamlama", "History completion"],
  "status.fieldPid": ["Kabuk pid", "Shell pid"],
  // Menüde etiket ve değer İKİ AYRI SÜTUN ("Komut takibi | Tam"), o yüzden
  // burada yalnızca değer var — rozetteki uzun biçim menüde tekrar olurdu.
  // Cümle içine girmedikleri için büyük harfle başlıyorlar.
  "status.valueIntegrationOn": ["Tam", "Full"],
  "status.valueIntegrationOff": ["Sınırlı", "Limited"],
  "status.valuePredictionOn": ["Açık", "On"],
  "status.valuePredictionOff": ["Kapalı", "Off"],
  "status.valuePredictionUnsupported": ["Desteklenmiyor", "Unsupported"],
  "status.restoredTitle": [
    "Önceki oturumun grup ve sekme düzeni geri yüklendi",
    "The group and tab layout from the previous session was restored",
  ],

  // ------------------------------------------------------------ komut paleti
  "palette.placeholder": [
    "Eylem, grup, sekme veya profil ara…",
    "Search actions, groups, tabs or profiles…",
  ],
  "palette.noMatch": ["Eşleşen eylem yok.", "No matching action."],
  "palette.enter": ["Enter uygula", "Enter to run"],
  "palette.arrows": ["↑↓ gez", "↑↓ navigate"],
  "palette.profileMissing": ["Bu makinede yok", "Not on this machine"],
  "palette.closeActiveTab": ["Etkin sekmeyi kapat", "Close the active tab"],
  "palette.renameTab": ["Sekmeyi yeniden adlandır", "Rename tab"],
  "palette.restartShell": [
    "Sekmedeki kabuğu yeniden başlat",
    "Restart the shell in this tab",
  ],
  "palette.toggleHistory": [
    "Komut geçmişi panelini aç/kapat",
    "Toggle the command history panel",
  ],
  "palette.historySearch": ["Geçmişte hızlı arama", "Quick history search"],
  "palette.favorites": [
    "Favori komutlar panelini aç",
    "Open the favorite commands panel",
  ],
  "palette.transfer": ["Ayarları içe / dışa aktar", "Import / export settings"],
  "palette.reveal": [
    "Etkin sekmenin klasörünü {fm}'de aç",
    "Open the active tab's folder in {fm}",
  ],
  "palette.toggleView": ["Sekme / bölme görünümü", "Toggle tab / pane view"],
  "palette.newTabProfile": ["Yeni sekme: {name}", "New tab: {name}"],
  "palette.switchGroup": ["Gruba geç: {name}", "Switch to group: {name}"],
  "palette.switchTab": ["Sekmeye geç: {name}", "Switch to tab: {name}"],

  // ------------------------------------------------------ ortam değişkenleri
  "env.name": ["AD", "NAME"],
  "env.value": ["Değer", "Value"],
  "env.add": ["+ Değişken ekle", "+ Add variable"],

  // ------------------------------------------------------------------ ayarlar
  "settings.shellCmd": ["Komut İstemi (cmd)", "Command Prompt (cmd)"],
  "settings.shellCustom": ["Özel (entegrasyon yok)", "Custom (no integration)"],
  "settings.historyDedupeDefault": [
    "Geçmiş panelinde tekrarları varsayılan olarak gizle",
    "Hide duplicates in the history panel by default",
  ],
  "settings.addProfile": ["+ Ekle", "+ Add"],
  "settings.scan": ["Tara", "Scan"],
  "settings.removeProfile": ["Sil", "Delete"],
  "settings.keysHint": [
    "Değiştirmek için kutuya tıklayın ve tuş bileşimine basın. Kısayollar ayarlarla birlikte dışa aktarılır.",
    "Click a box and press the key combination to change it. Shortcuts are exported together with the settings.",
  ],
  "settings.aboutBlurb": [
    "Gruplanabilir sekmeli terminal — Windows ve macOS. Tauri + Rust ve xterm.js üzerine kurulu.",
    "A terminal with groupable tabs for Windows and macOS. Built on Tauri + Rust and xterm.js.",
  ],
  "settings.developerHeading": ["Geliştirici", "Developer"],
  "settings.developerLabel": ["Geliştiren", "Developed by"],
  // Ad iki dilde de aynı; sözlükten geçiyor çünkü sabit kodlanmış arayüz
  // metni taraması JSX metinlerini yakalıyor.
  "settings.developerName": ["Nurullah YAYAN", "Nurullah YAYAN"],
  "settings.sourceCode": ["Kaynak kodu", "Source code"],
  "settings.openInBrowser": ["Tarayıcıda aç", "Open in the browser"],
  "settings.licenseLabel": ["Lisans", "License"],
  "settings.licenseValue": ["MIT lisansı", "MIT license"],
  "settings.copyright": ["© 2026 Nurullah YAYAN", "© 2026 Nurullah YAYAN"],
  "settings.openFolderShort": ["Aç", "Open"],
  "settings.title": ["Ayarlar", "Settings"],
  "settings.general": ["Genel", "General"],
  "settings.searchPlaceholder": ["Ayarlarda ara…", "Search settings…"],
  "settings.searchNoResult": ["Eşleşen ayar yok.", "No matching setting."],
  "settings.searchClear": ["Aramayı temizle", "Clear search"],
  "settings.hintShow": ["Açıklamayı göster", "Show description"],
  "settings.undoOne": ["Değişikliği geri al", "Undo this change"],
  "settings.resetAll": ["Ayarları sıfırla", "Reset settings"],
  "settings.hintHide": ["Açıklamayı kapat", "Hide description"],
  "settings.searchCount.one": ["{n} sonuç", "{n} result"],
  "settings.searchCount.other": ["{n} sonuç", "{n} results"],
  "settings.session": ["Oturum", "Session"],
  "settings.navTerminal": ["Terminal", "Terminal"],
  "settings.navHistory": ["Geçmiş", "History"],
  "settings.copyPaste": ["Kopyala ve yapıştır", "Copy and paste"],
  "settings.links": ["Bağlantılar", "Links"],
  "settings.closeTabSection": ["Kapatma", "Closing"],
  "settings.fontSize": ["Boyut ({n} px)", "Size ({n} px)"],
  // Kaydırıcının yanındaki tek adımlık düğmeler (`RangeStepper`).
  "settings.stepDown": ["Azalt", "Decrease"],
  "settings.stepUp": ["Artır", "Increase"],
  "settings.lineHeightLabel": ["Satır yüksekliği ({n})", "Line height ({n})"],
  "settings.letterSpacingLabel": ["Harf aralığı ({n})", "Letter spacing ({n})"],
  "settings.scrollbackHint": [
    "Terminalde geriye doğru kaç satır saklanacağı. Yüksek değer daha çok bellek kullanır; küçültmek açık sekmelerin sığmayan en eski çıktısını siler.",
    "How many lines are kept for scrolling back. A higher value uses more memory; lowering it deletes the oldest output that no longer fits in open tabs.",
  ],
  "settings.tabsHeading": ["Sekmeler", "Tabs"],
  "settings.shellBadge": ["Sekmelerde kabuk rozeti", "Shell badge on tabs"],
  "settings.shellBadgeHint": [
    "Sekme adının solunda hangi kabuğun çalıştığını gösteren kısa kod: PS, PS7, CMD, WSL. Kapatıldığında dar kenar çubuğunda sekme adına daha çok yer kalıyor.",
    "The short code left of the tab name showing which shell is running: PS, PS7, CMD, WSL. Turning it off leaves more room for the tab name in a narrow sidebar.",
  ],
  // macOS'taki kabukların kodları (`labels.ts` SHELL_BADGES): PS/CMD/WSL
  // orada yok, örnek olarak göstermek yanıltıyordu.
  "settings.shellBadgeHintMac": [
    "Sekme adının solunda hangi kabuğun çalıştığını gösteren kısa kod: ZSH, SH, FISH, PS7. Kapatıldığında dar kenar çubuğunda sekme adına daha çok yer kalıyor.",
    "The short code left of the tab name showing which shell is running: ZSH, SH, FISH, PS7. Turning it off leaves more room for the tab name in a narrow sidebar.",
  ],
  "settings.restoreSessionLabel": [
    "Açılışta grup ve sekme düzenini geri yükle",
    "Restore the group and tab layout at startup",
  ],
  "settings.restoreScrollbackLabel": [
    "Sekmelerin ekran çıktısını da geri yükle",
    "Restore tab screen output as well",
  ],
  "settings.scrollbackPerTabHint": [
    "Diske yazılan satır sayısı; en fazla kaydırma tamponu kadar olabilir. Kabuk süreçleri uygulamayla kapanır; geri yüklenen içerik geçmiş ekran görüntüsüdür, canlı çıktı değildir.",
    "How many lines are written to disk; at most as many as the scrollback holds. Shell processes close with the application; restored content is a past screenshot, not live output.",
  ],
  "settings.historyStats": ["{n} kayıt · {size}", "{n} records · {size}"],
  "settings.appearance": ["Görünüm", "Appearance"],
  "settings.profiles": ["Profiller", "Profiles"],
  "settings.groups": ["Gruplar", "Groups"],
  "settings.keys": ["Kısayollar", "Shortcuts"],
  "settings.mcp": ["MCP", "MCP"],
  "settings.jobs": ["İşler", "Jobs"],
  "settings.jobParallel": ["Aynı anda çalışan proje", "Projects running at once"],
  "settings.jobParallelHint": [
    "Bir projede her zaman tek iş çalışır. Sayı büyüdükçe kullanım sınırınız daha çabuk dolar.",
    "Only one job runs in a project at a time. The higher the number, the sooner you reach your usage limit.",
  ],
  "settings.jobLimit": ["İşin süre sınırı", "Time limit of a job"],
  "settings.jobLimitHint": [
    "Yeni işlerin başlangıç değeri, formda değiştirebilirsiniz. Süresi dolan iş durdurulur; kaldığı yerden sürdürebilirsiniz.",
    "The starting value for new jobs, which you can change in the form. A job that runs out of time is stopped; you can continue it from where it left off.",
  ],
  "settings.jobKeep": ["Biten işleri sakla", "Keep finished jobs"],
  "settings.jobKeepHint": [
    "Süresi dolan iş yalnızca bu listeden silinir, Claude'daki sohbeti kalır.",
    "After that a job is removed from this list only; its chat stays in Claude.",
  ],
  "settings.jobKeepDays": ["{n} gün", "{n} days"],
  "settings.jobKeepAll": ["Hep", "Forever"],
  "settings.jobNoCommit": ["Commit ve push'u bana bırak", "Leave commit and push to me"],
  "settings.jobNoCommitHint": [
    "Yeni işlerde Claude'a “Ben istemedikçe commit, push ve PR yapma” denir. İşin notunu formda değiştirebilirsiniz.",
    "New jobs tell Claude “Do not commit, push or open a PR unless I ask”. You can change the job's note in the form.",
  ],
  "settings.jobWaitLimit": [
    "Kullanım sınırı sıfırlanınca kendiliğinden sürdür",
    "Continue by itself when the usage limit resets",
  ],
  "settings.jobWaitLimitHint": [
    "Kapalıyken sınıra takılan iş, siz sürdürene kadar bekler.",
    "When off, a job that hits the limit waits until you continue it.",
  ],
  "settings.jobKeepAwake": [
    "İş çalışırken bilgisayar uyumasın",
    "Keep the computer awake while a job runs",
  ],
  "settings.jobKeepAwakeHint": [
    "Ekran yine kapanabilir. Dizüstünün kapağını kapatmak bilgisayarı uyutur.",
    "The screen can still turn off. Closing a laptop's lid still puts it to sleep.",
  ],
  "settings.jobNotify": [
    "Beni bekleyince, takılınca ve proje bitince bildir",
    "Notify me when a job needs me or gets stuck, and when a project is done",
  ],
  "settings.jobNotifyHint": [
    "Alt çubuktaki zil ya da projenin grubunda bildirimler kapalıysa bunlar da çıkmaz.",
    "Also off while notifications are off with the bell in the bottom bar or in the project's group.",
  ],
  "settings.backup": ["Yedekleme", "Backup"],
  "settings.security": ["Güvenlik", "Security"],
  "settings.about": ["Hakkında", "About"],
  "settings.preview": ["Önizleme", "Preview"],
  // Önizlemedeki örnek çıktı: yalnızca klasör ve dosya adları çevriliyor.
  "preview.folder": ["magaza-web", "web-shop"],
  "preview.passed": ["src/sepet/toplam.test.ts", "src/cart/total.test.ts"],
  "preview.failed": ["src/odeme/kart.test.ts", "src/payment/card.test.ts"],
  "settings.savedInstantly": [
    "Değişiklikler anında kaydedilir.",
    "Changes are saved instantly.",
  ],

  // Teşhis okuması. Metinler kısa tutuluyor: panelin işi sayıyı göstermek,
  // sayıyı ANLATMAK değil — açıklama ipucu düğmesinin arkasında.
  "health.heading": ["Teşhis", "Diagnostics"],
  "health.hint": [
    "Arayüzün kendi ölçümü. İki satır iki ayrı yoldan geçiyor: görev kuyruğu çizimden bağımsız, çizim döngüsü ise GPU'ya bağlı. İkisi birden takılıyorsa sebep ana iş parçacığında (JavaScript, terminal); yalnızca çizim takılıyorsa çizim hattında (WebView2, GPU). Takılma kaydı geçmişe dönük tutulur: donma geçtikten sonra da okunabilir.",
    "The interface measuring itself. The two rows travel different paths: the task queue is independent of rendering, the draw loop depends on the GPU. If both stall, the cause is on the main thread (JavaScript, terminal); if only drawing stalls, it is the rendering pipeline (WebView2, GPU). Stutters are recorded, so they can be read after a freeze has passed.",
  ],
  "health.uptime": ["Açık kalma süresi", "Uptime"],
  "health.taskQueue": ["Görev kuyruğu sapması", "Task queue drift"],
  "health.drawLoop": ["Çizim döngüsü boşluğu", "Draw loop gap"],
  "health.frameLine": [
    "Ortanca {median} ms · p95 {p95} ms · en büyük {max} ms",
    "Median {median} ms · p95 {p95} ms · max {max} ms",
  ],
  "health.noSamples": ["Ölçüm yok", "No samples"],
  "health.terminals": ["Canlı terminaller", "Live terminals"],
  "health.terminalLine": [
    "{lines} satır · {markers} işaretçi · {decorations} dekorasyon · {blocks} blok",
    "{lines} lines · {markers} markers · {decorations} decorations · {blocks} blocks",
  ],
  "health.janks": ["Son takılmalar", "Recent stutters"],
  "health.noJanks": ["Kayda geçen takılma yok", "No stutters recorded"],
  "health.jankLine": [
    "{time} · çizim {gap} ms · kuyruk {task} ms",
    "{time} · drawing {gap} ms · queue {task} ms",
  ],
  "health.copy": ["Ölçümü kopyala", "Copy report"],
  "health.copied": ["Ölçüm panoya kopyalandı", "Report copied to clipboard"],

  "settings.language": ["Dil", "Language"],
  "settings.languageLabel": ["Arayüz dili", "Interface language"],
  "settings.languageHint": [
    "Tarih ve saat biçimleri de dille birlikte değişir. Ayar dışa aktarılan dosyaya da girer.",
    "Date and time formats change with the language too. The setting travels with exported files.",
  ],

  "settings.theme": ["Tema", "Theme"],
  // Bölüm başlığının altındaki tek satırlık açıklama. Yalnızca premium
  // tasarımda görünüyor (sayfa başlığı; bkz. `SettingsDialog`, `.settings-page`).
  "settings.descGeneral": [
    "Arayüz dili ve terminal alanının düzeni.",
    "Interface language and the terminal area's layout.",
  ],
  "settings.descAppearance": [
    "Tasarım, renk teması, yazı tipleri, imleç ve sekmeler.",
    "Design, color theme, fonts, cursor and tabs.",
  ],
  "settings.descTerminal": [
    "Kopyalama, bağlantılar, komut satırı ve öneriler.",
    "Copying, links, the command line and suggestions.",
  ],
  "settings.descSession": [
    "Açılışta neyin geri geleceği ve sekmelerin nasıl kapanacağı.",
    "What comes back on launch and how tabs close.",
  ],
  "settings.descHistory": [
    "Komut geçmişinin ne kadarının saklanacağı.",
    "How much command history is kept.",
  ],
  "settings.descProfiles": [
    "Kabuklar, başlangıç klasörleri ve ortam değişkenleri.",
    "Shells, start folders and environment variables.",
  ],
  "settings.descGroups": [
    "Her grubun rengi, varsayılan profili ve ortamı.",
    "Each group's color, default profile and environment.",
  ],
  "settings.descKeys": [
    "Her eylemin klavye kısayolu.",
    "The keyboard shortcut for every action.",
  ],
  "settings.descMcp": [
    "Claude Code gibi AI istemcilerinin N-Terminal'i kontrol etmesi.",
    "Let AI clients such as Claude Code control N-Terminal.",
  ],
  "settings.descJobs": [
    "Sırayla kendi başına çalışan Claude işlerinin sınırları ve bildirimi",
    "Limits and notifications of the Claude jobs that run from the queue",
  ],
  "settings.descBackup": [
    "Ayarları, grupları ve geçmişi bir dosyaya yedekleyin ya da bir yedekten geri yükleyin.",
    "Back up settings, groups and history to a file, or restore from a backup.",
  ],
  "settings.descSecurity": [
    "Git'in çalışmasına izin verdiğiniz depolar.",
    "Repositories where you allowed git to run.",
  ],
  "settings.descAbout": [
    "Sürüm, güncellemeler, dosya konumları ve sağlık durumu.",
    "Version, updates, file locations and health.",
  ],
  // Tasarım renk temasından ayrı bir eksen (gerekçe `lib/design.ts`).
  "settings.design": ["Tasarım", "Design"],
  "settings.designLabel": ["Arayüz tasarımı", "Interface design"],
  "settings.designHint": [
    "Renk temasından bağımsız: Premium katmanlı yüzeyler, yumuşak gölgeler ve yüzen menülerde cam etkisi getirir; Kokpit aynı görünüşle solda grupların ikon rayını, etkin grubun sekme kartlarını ve sabit bir yan paneli kullanır; Klasik uygulamanın düz ve yoğun ilk düzeni; Sıkı bütün grupları ve sekmeleri solda tek ağaçta toplar, sekme şeridini kaldırıp yeri terminale bırakır. Terminal çıktısı hepsinde aynı.",
    "Independent of the color theme: Premium brings layered surfaces, soft shadows and a glass effect on floating menus; Cockpit keeps that look with an icon rail of groups, cards for the active group's tabs and a docked side panel; Classic is the app's flat, dense original layout; Compact puts every group and tab in one tree on the left and drops the tab strip to give the space to the terminal. Terminal output is identical in all of them.",
  ],
  "design.premium": ["Premium", "Premium"],
  "design.premiumDesc": ["Katmanlı, yumuşak, cam etkili", "Layered, soft, glass-like"],
  "design.kokpit": ["Kokpit", "Cockpit"],
  "design.kokpitDesc": ["İkon rayı, sekme kartları, sabit panel", "Icon rail, tab cards, docked panel"],
  "design.classic": ["Klasik", "Classic"],
  "design.classicDesc": ["Düz yüzeyler, yoğun düzen", "Flat surfaces, dense layout"],
  "design.compact": ["Sıkı", "Compact"],
  "design.compactDesc": ["Tek ağaç, tek durum satırı", "One tree, one status line"],
  "settings.colorTheme": ["Renk teması", "Color theme"],
  // Başlık "Terminal" diyor çünkü artık iki yazı tipi ayarı var ve ikisi de
  // aynı bölümde. Ayrımı başlıkta yapmak, iki alanın etiketini kısa
  // tutabilmenin de tek yolu.
  "settings.font": ["Terminal yazı tipi", "Terminal font"],
  "settings.uiFont": ["Arayüz yazı tipi", "Interface font"],
  // Etiketler terminal yazı tipininkiyle AYNI: hangisi olduğunu başlık
  // söylüyor. Önceki hâli başlığı ("Arayüz yazı tipi") etikette tekrarlıyordu.
  // Aramada ikisi başlıklarıyla birlikte gösteriliyor (bkz. `settingsIndex`).
  "settings.uiFontFamily": ["Yazı tipi ailesi", "Font family"],
  "settings.uiFontSystem": ["Sistemin kendi yazı tipi", "The system font"],
  "settings.uiFontSize": ["Boyut ({n} px)", "Size ({n} px)"],
  "settings.uiFontHint": [
    "Menüler, paneller, sekme adları ve ayarlar bu ölçüye göre büyüyüp küçülür. Terminalin yazı tipi ve boyutu ayrı: onu değiştirmek satıra kaç sütun sığdığını da değiştirdiği için tek bir ayara bağlanmadı.",
    "Menus, panels, tab names and settings scale with this size. The terminal's font and size are separate: changing those also changes how many columns fit on a line, so the two are not tied to one setting.",
  ],
  "settings.fontFamily": ["Yazı tipi ailesi", "Font family"],
  "settings.highlightLinks": [
    "Çıktıdaki bağlantıları renkli göster",
    "Highlight links in the output",
  ],
  "settings.highlightLinksHint": [
    "Bağlantılar vurgu renginde görünür ve tıklanınca varsayılan tarayıcıda açılır. Çok yoğun çıktı üreten işlerde kapatmak çizimi hafifletir.",
    "Links appear in the accent color and open in the default browser when clicked. Turning it off lightens rendering for very noisy output.",
  ],
  // Kaydırma tamponu buradan "Oturum › Ekran çıktısı"na taşındı: diske
  // yazılan satır sayısıyla yan yana durmalı (biri öbürünü sınırlıyor).
  "settings.cursorScroll": ["İmleç", "Cursor"],
  "settings.cursorStyle": ["İmleç biçimi", "Cursor style"],
  "settings.cursorBar": ["Çizgi", "Bar"],
  "settings.cursorBlock": ["Blok", "Block"],
  "settings.cursorUnderline": ["Alt çizgi", "Underline"],
  "settings.cursorBlink": ["İmleç yanıp sönsün", "Blink the cursor"],
  "settings.scrollbackLines": ["Kaydırma tamponu (satır)", "Scrollback (lines)"],

  "settings.sessionRestore": ["Oturum devamlılığı", "Session continuity"],
  "settings.scrollbackPerTab": [
    "Sekme başına kaydedilecek satır",
    "Lines saved per tab",
  ],
  "settings.inheritCwd": [
    "Yeni sekme etkin sekmenin klasöründe açılsın",
    "Open new tabs in the active tab's folder",
  ],
  "settings.copyOnSelect": ["Seçim yapınca panoya kopyala", "Copy to clipboard on selection"],
  "settings.rightClick": ["Sağ tık", "Right-click"],
  "settings.rightClickMenu": [
    "Menü açsın (kopyala / yapıştır / ara)",
    "Open a menu (copy / paste / find)",
  ],
  "settings.rightClickCopyPaste": [
    "Seçim varsa kopyala, yoksa yapıştır",
    "Copy if there is a selection, otherwise paste",
  ],
  "settings.rightClickPaste": ["Her zaman yapıştırsın", "Always paste"],
  "settings.ctrlCCopies": ["Ctrl+C seçim varken kopyalasın", "Ctrl+C copies when there is a selection"],
  "settings.ctrlCHint": [
    "Seçim yoksa Ctrl+C her zaman kabuğa gider (çalışan komutu durdurur). Kopyalamadan sonra seçim temizlenir, böylece ikinci Ctrl+C komutu durdurur.",
    "With no selection Ctrl+C always goes to the shell (interrupting the running command). The selection is cleared after copying, so a second Ctrl+C interrupts.",
  ],
  "input.placeholder": ["Komut yazın", "Type a command"],
  // Satırın ilk sözcüğü bir favori kısaltması: Enter'ın ne göndereceği.
  "input.aliasTitle": ["Kısaltma — Enter şunu çalıştırır: {command}", "Alias — Enter runs: {command}"],
  // Hem şeridin metni hem komut çalışırken kutunun yer tutucusu. Kısa ve
  // durum bildiren: kutunun yazılacak yer olduğunu odak ve imleç zaten
  // söylüyor, arayüzün kendini anlatması gerekmiyor.
  "input.running": ["Komut çalışıyor…", "Command running…"],
  "input.starting": ["Kabuk başlatılıyor…", "Starting shell…"],
  "input.stop": ["Durdur", "Stop"],
  "input.stopTitle": [
    "Çalışan komutu durdurur (SIGINT). Klavyeden Ctrl+C; odak kutuda ya da terminalde değilse arka arkaya iki kez.",
    "Stops the running command (SIGINT). From the keyboard: Ctrl+C — twice in a row when the focus is outside the box and the terminal.",
  ],
  // İlk basıştan sonraki hâl. Metin EMİR kipinde ve kısa: kullanıcı o an
  // tuşun üstünde ve okuyacak vakti yok.
  "input.stopAgain": ["Durdurmak için tekrar basın", "Press again to stop"],
  "input.stopAgainShort": ["Tekrar basın", "Press again"],
  // Tam ekran programın çubuğu (`KeyBar`). Program adı çubukta ayrı duruyor,
  // metinlere ek olarak girmiyor: "vim'e", "less'e", "htop'a" — ünlü uyumu
  // her adda başka.
  "input.keysHint": ["Tuşlar doğrudan programa gidiyor", "Keys go straight to the program"],
  "input.keysProgram": ["Tam ekran program", "Full-screen program"],
  "input.keysGitHint": [
    "Git mesajı: kaydedip çıkınca git devam eder",
    "Git message: save and quit to let git continue",
  ],
  "input.keysSaveQuit": ["Kaydet ve çık", "Save and quit"],
  "input.keysQuitNoSave": ["Kaydetmeden çık", "Quit without saving"],
  "input.keysSave": ["Kaydet", "Save"],
  "input.keysQuit": ["Çık", "Quit"],
  "input.keysCancel": ["Vazgeç", "Cancel"],
  "input.keysActionTitle": ["Programa {keys} gönderir", "Sends {keys} to the program"],
  // git'in mesaj için açtığı düzenleyicinin yerine kutu (`GitMessageEditor`).
  "gitEdit.merge": ["Birleştirme mesajı", "Merge message"],
  "gitEdit.commit": ["Commit mesajı", "Commit message"],
  "gitEdit.tag": ["Etiket mesajı", "Tag message"],
  "gitEdit.rebase": ["Rebase listesi", "Rebase list"],
  "gitEdit.message": ["Git mesajı", "Git message"],
  "gitEdit.hint": [
    "Git bekliyor: {keys} onaylar, Esc işlemi bırakır",
    "Git is waiting: {keys} confirms, Esc abandons the operation",
  ],
  "gitEdit.confirm": ["Onayla", "Confirm"],
  "gitEdit.cancel": ["İptal", "Cancel"],
  "gitEdit.loadFailed": [
    "Mesaj dosyası okunamadı; git'in kendi düzenleyicisi açılıyor",
    "Couldn't read the message file; opening git's own editor",
  ],
  "gitEdit.saveFailed": ["Mesaj kaydedilemedi: {error}", "Couldn't save the message: {error}"],
  "runLinks.label": ["Sunucu", "Server"],
  "block.copyCommand": ["Komutu kopyala", "Copy command"],
  "block.copyCommandShort": ["Komut", "Command"],
  "block.copyOutput": ["Çıktıyı kopyala", "Copy output"],
  "block.copyOutputShort": ["Çıktı", "Output"],
  "block.rerun": ["Komutu satıra koy", "Put the command on the line"],
  "block.rerunShort": ["Yeniden", "Reuse"],
  "suggest.title": ["GEÇMİŞ", "HISTORY"],
  "suggest.titleDirs": ["KLASÖRLER", "FOLDERS"],
  "suggest.hintNav": ["gez", "navigate"],
  "suggest.hintAccept": ["kabul et", "accept"],
  "suggest.hintDismiss": ["kapat", "dismiss"],
  "suggest.hintDelete": ["sil", "delete"],
  "suggest.deleteTitle": ["Geçmişten sil ({key})", "Delete from history ({key})"],
  "suggest.deleteFailed": [
    "Komut geçmişten silinemedi",
    "Could not delete the command from the history",
  ],
  "settings.appSuggestions": [
    "Uygulamanın kendi geçmişinden öneri (her kabukta)",
    "Suggest from the app's own history (in every shell)",
  ],
  "settings.appSuggestionsHint": [
    "Yazdıkça istemin altında bir liste açılır: yukarı/aşağı okla seçilir, sağ okla kabul edilir, Esc ile kapanır. Liste açıkken ok tuşları listede gezinir; boş satırda liste kapalı olduğu için oklar kabuğun kendi geçmişine gider. Kabuğun geçmişten tamamlamasından bağımsız çalışır ve cmd ile bash'te de vardır.",
    "As you type, a list opens below the prompt: select with up/down, accept with the right arrow, dismiss with Esc. While the list is open the arrow keys move within it; on an empty line the list is closed so the arrows reach the shell's own history. It works independently of the shell's history completion and is available in cmd and bash too.",
  ],
  "settings.fontBundled": ["Uygulamayla gelen", "Bundled with the app"],
  "settings.fontInstalled": ["Sisteminizde kurulu", "Installed on your system"],
  "settings.fontCustom": ["Özel…", "Custom…"],
  "settings.fontCustomHint": [
    "Yazı tipi adı ya da yığın",
    "Font name or stack",
  ],
  // Platformun kendi eş aralıklı yazı tipi (mac'te SF Mono, Windows'ta
  // Cascadia Mono); fabrika ayarı bu. Ad platformdan geliyor.
  "settings.fontSystem": ["{name} (sistem)", "{name} (system)"],
  // ⌘= / ⌘- ayarı değil yakınlaştırmayı değiştiriyor (bkz. `fontZoom`).
  "settings.fontZoomed": [
    "Kısayolla değiştirildi: şu an {n} px. {keys} bu boyuta döndürür.",
    "Changed with the shortcut: {n} px right now. {keys} returns to this size.",
  ],
  "settings.themeSystemHint": [
    "Sistemin açık ya da koyu görünümüne göre N-Terminal Açık ile N-Terminal Koyu arasında kendiliğinden geçer.",
    "Switches between N-Terminal Light and N-Terminal Dark with the system's light or dark appearance.",
  ],
  "settings.screenOutput": ["Ekran çıktısı", "Screen output"],
  "settings.newTabs": ["Yeni sekmeler", "New tabs"],
  "settings.notices": ["Bildirimler", "Notifications"],
  "settings.notifyClaudeDone": ["Bildirimleri göster", "Show notifications"],
  "settings.notifyClaudeDoneHint": [
    "Bir sekmedeki Claude Code yanıtını bitirince işletim sistemi bildirimi çıkar; tıklayınca o sekme açılır. Zaten o sekmeye bakıyorsanız çıkmaz. Alt çubuktaki zil de aynı ayar; tek bir sekme ya da grup için sağ tıklayın. SSH ve WSL içindeki Claude bunu bildiremiyor.",
    "Shows a system notification when Claude Code finishes its reply in a tab; clicking it opens that tab. Nothing appears for the tab you are already looking at. The bell in the bottom bar is the same setting; right-click a tab or group to change just that one. Claude running over SSH or in WSL cannot be detected.",
  ],
  // Bildirimin kendisi; başlığın yerini işletim sistemi belirliyor ve kırpıyor,
  // o yüzden sekmenin adı başta.
  "notify.claudeDone": ["{tab}: Claude bitirdi", "{tab}: Claude is done"],
  "notify.tabOff": ["Sekmenin bildirimleri kapalı", "Notifications are off for this tab"],
  "notify.groupOff": ["Grubun bildirimleri kapalı", "Notifications are off for this group"],
  "settings.makeDefault": ["Varsayılan yap", "Make default"],
  "settings.isDefault": ["Yeni sekmeler bu profille açılıyor", "New tabs open with this profile"],
  // Kısayollar bölümünün alt başlıkları (`keys.ts` ACTION_GROUPS).
  "keys.groupTabs": ["Sekmeler ve gruplar", "Tabs and groups"],
  "keys.groupClipboard": ["Pano", "Clipboard"],
  "keys.groupSearch": ["Arama ve paneller", "Search and panels"],
  "keys.groupScreen": ["Ekran", "Screen"],
  "keys.groupApp": ["Uygulama", "Application"],
  "keys.groupOther": ["Diğer", "Other"],
  "keys.conflict": ["Aynı tuş: {actions}", "Same key as: {actions}"],
  "keys.resetAll": ["Kısayolları varsayılana döndür", "Restore default shortcuts"],
  "confirm.resetKeysTitle": ["Kısayollar varsayılana dönsün mü?", "Restore default shortcuts?"],
  "confirm.resetKeysMessage": [
    "Değiştirdiğiniz bütün kısayollar fabrika ayarına döner.",
    "Every shortcut you changed goes back to its factory setting.",
  ],
  "confirm.resetKeysDetail": [
    "Öteki ayarlara dokunulmaz. Hepsini sıfırlamak için alttaki \"Ayarları sıfırla\".",
    "Other settings stay as they are. To reset everything, use \"Reset settings\" below.",
  ],
  "confirm.scrollbackShrinkTitle": ["Kaydırma tamponu küçültülsün mü?", "Shrink the scrollback?"],
  "confirm.scrollbackShrinkMessage.one": [
    "Açık sekmelerden {n} satır silinecek.",
    "{n} line will be deleted from open tabs.",
  ],
  "confirm.scrollbackShrinkMessage.other": [
    "Açık sekmelerden {n} satır silinecek.",
    "{n} lines will be deleted from open tabs.",
  ],
  "confirm.scrollbackShrinkDetail": [
    "Tampon {limit} satıra inince sığmayan en eski çıktı atılır. Bu geri alınamaz.",
    "With {limit} lines, the oldest output that no longer fits is discarded. This can't be undone.",
  ],
  "confirm.historyShrinkTitle": ["Komut geçmişi kısaltılsın mı?", "Shorten the command history?"],
  "confirm.historyShrinkMessage.one": [
    "En eski {n} kayıt silinecek.",
    "The oldest {n} record will be deleted.",
  ],
  "confirm.historyShrinkMessage.other": [
    "En eski {n} kayıt silinecek.",
    "The oldest {n} records will be deleted.",
  ],
  "confirm.historyShrinkDetail": [
    "Sınır {limit} olunca daha eski kayıtlar geçmişten kalıcı olarak çıkar. Bu geri alınamaz.",
    "With a limit of {limit}, older records leave the history for good. This can't be undone.",
  ],
  "update.installedVersion": ["Yüklü sürüm", "Installed version"],
  "settings.commandLine": ["Komut satırı", "Command line"],
  "settings.blockHeaders": [
    "Kabuk istemi yerine blok başlığı",
    "Block header instead of the shell prompt",
  ],
  "settings.blockHeadersHint": [
    "Kabuk görünür bir istem yazmaz; dizin, süre ve çıkış durumu bloğun kendi başlığında gösterilir. Ekrandan uzun yol dizesi kalkar. Şimdilik yalnızca PowerShell: başlık yalnızca kabuğun bunu bildirdiği sekmelerde çizilir, diğerlerinde istem olduğu gibi kalır.",
    "The shell writes no visible prompt; the directory, duration and outcome appear in the block's own header instead, so the long path string leaves the screen. PowerShell only for now: the header is drawn only in tabs where the shell reports it, and the prompt stays as it is elsewhere.",
  ],
  // Renkli istem (yalnız macOS): kabuğun VARSAYILAN istemi renkleniyor.
  "settings.colorPrompt": ["Renkli istem", "Colored prompt"],
  "settings.colorPromptHint": [
    "Kabuğun varsayılan istemi (kullanıcı@makine dizin %) düz beyaz yerine renkli yazılır: bir komutun nerede başladığı ekran geçmişinde bir bakışta görünür. Yalnızca işletim sisteminin verdiği istem renklenir; oh-my-zsh, starship ya da kendi PROMPT'unu kuran birinin istemine dokunulmaz. Yeni açılan sekmelerde geçerli olur.",
    "The shell's default prompt (user@host dir %) is drawn in color instead of plain white, so where a command started is visible at a glance in the scrollback. Only the prompt the operating system provides is colored; a prompt you set up yourself (oh-my-zsh, starship, PROMPT) is left alone. Applies to newly opened tabs.",
  ],
  "settings.promptUserColor": ["İstem rengi: kullanıcı@makine", "Prompt color: user@host"],
  "settings.promptUserColorHint": [
    "Renkli istemdeki kullanıcı@makine kısmının rengi. Seçilmezse temanın rengi kullanılır. Seçtiğiniz renk terminal zemininde okunmayacak kadar soluksa aynı tonun okunur bir hâli çizilir. Yalnızca işletim sisteminin verdiği varsayılan istem boyanır; kendi istemini kuran birinin istemine dokunulmaz. Yeni açılan sekmelerde geçerli olur.",
    "The color of the user@host part of the colored prompt. If you pick none, the theme's color is used. A color too faint to read on the terminal background is drawn as a readable shade of the same hue. Only the prompt the operating system provides is painted; a prompt you set up yourself is left alone. Applies to newly opened tabs.",
  ],
  "settings.promptDirColor": ["İstem rengi: klasör", "Prompt color: folder"],
  "settings.promptDirColorHint": [
    "Renkli istemdeki klasör adının rengi. Seçilmezse temanın rengi kullanılır; okunabilirlik ve kapsam kuralları kullanıcı@makine rengiyle aynıdır. Yeni açılan sekmelerde geçerli olur.",
    "The color of the folder name in the colored prompt. If you pick none, the theme's color is used; the readability and scope rules are the same as for the user@host color. Applies to newly opened tabs.",
  ],
  "settings.promptColorReset": ["Varsayılana dön", "Reset to default"],
  "settings.commandBlocks": [
    "Komutları blok olarak göster",
    "Show commands as blocks",
  ],
  "settings.commandBlocksHint": [
    "Her komut ve çıktısı görsel olarak ayrı bir birim olur: solda çıkış durumunu gösteren bir şerit (yeşil başarılı, kırmızı hatalı, mavi çalışıyor), sağda süre, üzerine gelince komutu ya da çıktıyı kopyalama düğmeleri. Sınırlar kabuk entegrasyonundan geliyor; entegrasyonu olmayan profillerde hiçbir şey çizilmez.",
    "Each command and its output becomes a visual unit: a stripe on the left showing the outcome (green succeeded, red failed, blue running), the duration on the right, and buttons to copy the command or its output on hover. The boundaries come from shell integration; nothing is drawn in profiles without it.",
  ],
  /** Sıkı tasarımda şeridin renkleri farklı; gerisi aynı cümle. */
  "settings.commandBlocksHintCompact": [
    "Her komut ve çıktısı görsel olarak ayrı bir birim olur: solda çıkış durumunu gösteren bir şerit (gri başarılı, kırmızı hatalı, yeşil çalışıyor), sağda süre, üzerine gelince komutu ya da çıktıyı kopyalama düğmeleri. Sınırlar kabuk entegrasyonundan geliyor; entegrasyonu olmayan profillerde hiçbir şey çizilmez.",
    "Each command and its output becomes a visual unit: a stripe on the left showing the outcome (gray succeeded, red failed, green running), the duration on the right, and buttons to copy the command or its output on hover. The boundaries come from shell integration; nothing is drawn in profiles without it.",
  ],
  "settings.appInput": [
    "Komut satırını uygulama çizsin (terminalin dışında)",
    "Let the app draw the command line (outside the terminal)",
  ],
  "settings.appInputHint": [
    "Yazdıklarınız pencerenin dibindeki kutuda toplanır ve kabuğa Enter’da gider; kaydırma satırı oynatmaz. Komut çalışırken kutu o komutun yanıt satırı olur: programın sorusuna yanıt buraya yazılır, kutu boşken oklar ve Enter doğrudan programa gider. vim gibi tam ekran programlarda ve kabuk entegrasyonu olmayan profillerde tuşlar doğrudan terminale gider. Tab kutuda kalır: öneri listesi açıkken seçili satırı kabul eder (cd için klasörler arasında kat kat iner), kapalıyken bir şey yapmaz; komut çalışırken yazılanı tamamlaması için programa devreder.",
    "What you type collects in a box at the bottom of the window and reaches the shell on Enter, so scrolling never moves it. While a command runs, the box becomes that command’s input line: answers to its questions are typed here, and with the box empty the arrow keys and Enter go straight to the program. In full-screen programs such as vim and in profiles without shell integration, keys go straight to the terminal. Tab stays in the box: with the suggestion list open it accepts the selected row (for cd it walks down folder by folder); with the list closed it does nothing; while a command runs it hands what you typed to the program to complete.",
  ],
  "settings.gitEditorInBox": ["Git mesajlarını kutuda düzenle", "Edit git messages in the box"],
  "settings.gitEditorInBoxHint": [
    "Git birleştirme, commit ya da etiket mesajı istediğinde vim açılmaz; mesaj alttaki kutuda düzenlenir, Onayla ile git devam eder, İptal ile işlemi bırakır. Kendi düzenleyicinizi ayarladıysanız (core.editor, VISUAL ya da EDITOR) o kullanılır. Yeni açılan sekmelerde geçerli.",
    "When git asks for a merge, commit or tag message, vim does not open; the message is edited in the box at the bottom, Confirm lets git continue and Cancel abandons the operation. If you have set your own editor (core.editor, VISUAL or EDITOR), that one is used. Applies to newly opened tabs.",
  ],
  "settings.promptAtBottom": [
    "Komut satırı her zaman pencerenin dibinde dursun",
    "Keep the command line at the bottom of the window",
  ],
  "settings.promptAtBottomHint": [
    "İstem çizilmeden önce imleç son satıra iniyor; çıktılar ve öneri listesi üstte kalan boşluğa yerleşiyor. Kabuk entegrasyonu gerektiriyor ve şimdilik yalnizca PowerShell’de çalışıyor. Kabuğun kendi liste görünümüyle (“İstemin altında liste”) birlikte kullanmayın: liste çizilecek yer bulamayıp ekranı yukarı iter.",
    "The cursor drops to the last row before the prompt is drawn, so output and the suggestion list sit in the space above. Requires shell integration and currently works in PowerShell only. Do not combine it with the shell’s own list view (“List below the prompt”): the list has nowhere to go and pushes the screen up.",
  ],
  "settings.predictionListBlocked": [
    "Komut satırı dipte dururken liste görünümü çalışamıyor: PSReadLine listeyi imlecin altına çiziyor ve orada yer olmadığı için ekranı yukarı itiyor. Bu oturumda satır içi hayalet metin kullanılıyor; listeyi uygulama kendi paneliyle çiziyor.",
    "The list view cannot work while the command line is pinned to the bottom: PSReadLine draws the list below the cursor and, with no room there, pushes the screen up. Inline ghost text is used instead; the app draws the list in its own panel.",
  ],
  "settings.prediction": ["Komut önerisi", "Command suggestions"],
  "settings.predictionShell": [
    "Kabuğun geçmişten tamamlaması",
    "The shell's history completion",
  ],
  "settings.predictionList": [
    "İstemin altında liste (yukarı/aşağı ok ile seç)",
    "List below the prompt (select with up/down)",
  ],
  "settings.predictionInline": [
    "Satır içi soluk metin (sağ ok ile kabul et)",
    "Inline ghost text (accept with right arrow)",
  ],
  "settings.predictionOff": ["Kapalı (kabuğun kendi ayarı)", "Off (leave it to the shell)"],
  "settings.predictionHint": [
    "Daha önce çalıştırdığınız komutlardan satırın kalanını yazarken tamamlar. Tamamlamayı kabuk çiziyor: PowerShell 7.2+ (PSReadLine 2.2+) gerekiyor. Windows PowerShell 5.1, cmd ve bash bunu desteklemiyor — orada uygulamanın kendi öneri listesi devrede kalır, ayrıca Ctrl+R geçmiş aramasını kullanabilirsiniz.",
    "Completes the rest of the line from commands you have run before. The shell draws the completion, so PowerShell 7.2+ (PSReadLine 2.2+) is required. Windows PowerShell 5.1, cmd and bash do not support it — the app's own suggestion list stays available there, and you can also use the Ctrl+R history search.",
  ],
  "settings.predictionHintMac": [
    "Daha önce çalıştırdığınız komutlardan satırın kalanını yazarken tamamlar. Tamamlamayı kabuk çiziyor. zsh için gereken eklenti (zsh-autosuggestions) uygulamayla birlikte geliyor, kurmanız gereken bir şey yok; kendi kurulumunuz varsa o kullanılır. pwsh'de PSReadLine 2.2+ gerekiyor. bash bunu desteklemiyor — orada Ctrl+R geçmiş aramasını kullanın.",
    "Completes the rest of the line from commands you have run before. The shell draws the completion. The plugin zsh needs (zsh-autosuggestions) ships with the app, so there is nothing to install; if you have your own copy, that one is used. pwsh needs PSReadLine 2.2+. bash does not support it — use the Ctrl+R history search there.",
  ],
  // ---------------------------------------------------------- güncelleme
  //
  // İki katman (bkz. `update.rs`): haber her zaman; uygulama içinden kurulum
  // yalnızca yayın imzalıysa ve bu kopya kurulu bir paketse. Kurulum
  // olmadığında indirme sayfası yerinde — metinler ikisini de anlatıyor.
  "update.available": ["{v} hazır", "{v} available"],
  "update.availableTitle": [
    "Yeni sürüm yayımlandı. Ayrıntılar için Ayarlar › Hakkında.",
    "A new version is out. See Settings › About for details.",
  ],
  "update.heading": ["Güncelleme", "Update"],
  "update.newVersion": ["Yeni sürüm", "New version"],
  "update.upToDate": ["Bu sürüm güncel.", "This version is up to date."],
  "update.openPage": ["İndirme sayfasını aç", "Open the download page"],
  "update.install": ["Güncelle ve yeniden başlat", "Update and restart"],
  "update.downloading": ["İndiriliyor… %{p}", "Downloading… {p}%"],
  "update.downloadingUnknown": ["İndiriliyor…", "Downloading…"],
  "update.restarting": ["Yeniden başlatılıyor…", "Restarting…"],
  "update.installFailed": [
    "Güncelleme kurulamadı. İndirme sayfasından elle kurabilirsiniz.",
    "Could not install the update. You can install it by hand from the download page.",
  ],
  "update.confirmTitle": ["Güncellemeyi kur", "Install update"],
  "update.confirmMessage": [
    "N-Terminal {v} sürümüne güncellenip yeniden başlatılacak.",
    "N-Terminal will be updated to {v} and restarted.",
  ],
  "update.confirmDetail": [
    "Sekmeler yeniden açılışta geri gelir.",
    "Your tabs come back after the restart.",
  ],
  "update.confirmRunning.one": [
    "{n} sekmede çalışan komut duracak. Sekmeler ve açık AI sessionları yeniden açılışta geri gelir; yarım kalan yanıt sürmez.",
    "The command running in {n} tab will stop. Your tabs and open AI sessions come back after the restart; an unfinished answer does not continue.",
  ],
  "update.confirmRunning.other": [
    "{n} sekmede çalışan komutlar duracak. Sekmeler ve açık AI sessionları yeniden açılışta geri gelir; yarım kalan yanıt sürmez.",
    "The commands running in {n} tabs will stop. Your tabs and open AI sessions come back after the restart; an unfinished answer does not continue.",
  ],
  "update.notes": ["Sürüm notları", "Release notes"],
  "update.check": ["Güncellemeleri denetle", "Check for updates"],
  "update.checking": ["Denetleniyor…", "Checking…"],
  "update.failed": [
    "Denetlenemedi — ağ bağlantısını kontrol edin.",
    "Could not check — check your network connection.",
  ],
  "update.autoCheck": [
    "Yeni sürümleri kendiliğinden denetle",
    "Check for new versions automatically",
  ],
  "update.autoCheckHint": [
    "Uygulama açılışta ve açık kaldıkça altı saatte bir GitHub'daki son yayına bakar; yenisi varsa durum çubuğunda haber verir. Kurmak sizin kararınız: yayın imzalıysa buradaki düğme indirip kurar ve uygulamayı yeniden başlatır, değilse indirme sayfası açılır. Kapalıyken hiçbir ağ isteği yapılmaz; denetlemeyi buradaki düğmeyle elle de yapabilirsiniz.",
    "The app checks the latest GitHub release at startup and every six hours while it stays open, and tells you in the status bar when a newer one exists. Installing is your call: if the release is signed, the button here downloads and installs it and restarts the app; otherwise the download page opens. When off, no network request is made; you can also check by hand with the button here.",
  ],
  // Menü çubuğu / bildirim alanı simgesi.
  //
  // `tray.*` metinlerini işletim sistemi çiziyor ve arayüz yüklenmeden önce
  // kuruluyorlar, o yüzden Rust tarafında da yazılılar (`src-tauri/src/tray.rs`).
  // İkisinin ayrılmaması `trayLabels.test.ts` ile bağlı.
  "tray.show": ["N-Terminal'i göster", "Show N-Terminal"],
  "tray.quit": ["Çıkış", "Quit"],
  // Pencerenin kapatma düğmesi — sekmeninki değil. "Kapatma düğmesi" yalın
  // hâliyle "Sekme kapatma" başlığının altında sekmeninki sanılıyordu.
  "settings.closeAction": ["Pencereyi kapatınca", "When the window is closed"],
  "settings.closeActionQuit": ["Uygulamadan tamamen çık", "Quit the app"],
  "settings.closeActionBackground": [
    "Arka planda çalışmaya devam et",
    "Keep running in the background",
  ],
  "settings.closeActionHint": [
    "\"Arka planda\" seçilirse pencere kapanır ama çalışan komutlar kesilmez; uygulamaya menü çubuğundaki (macOS) ya da saatin yanındaki (Windows) simgeden geri dönersiniz. Simge her iki durumda da duruyor, yani uygulamaya ulaşamama gibi bir durum olmuyor.",
    "With \"in the background\", the window closes but running commands keep going; you return to the app from the menu bar icon (macOS) or the one next to the clock (Windows). The icon is there either way, so the app never becomes unreachable.",
  ],
  "settings.macOptionIsMeta": ["Option tuşu Meta olsun", "Use Option as Meta"],
  "settings.macOptionIsMetaHint": [
    "Açıkken Option+B / Option+F kelime kelime gezinir, Option+Backspace kelimeyi siler — Windows'ta Alt'ın yaptığı iş. Kapalıyken Option normal karakter üretir; Türkçe Mac klavyesinde @ = Option+Q olduğu için varsayılan kapalı.",
    "When on, Option+B / Option+F move by word and Option+Backspace deletes a word — what Alt does on Windows. When off, Option produces its normal character; the default is off because @ is Option+Q on the Turkish Mac layout.",
  ],
  "settings.confirmCloseTab": ["Sekme kapatma onayı", "Confirm tab close"],
  "settings.confirmAlways": ["Her zaman sor", "Always ask"],
  "settings.confirmRunning": [
    "Yalnızca komut çalışıyorsa sor",
    "Ask only when a command is running",
  ],
  "settings.confirmNever": ["Hiç sorma", "Never ask"],
  "settings.confirmCloseTabHint": [
    "Yanlışlıkla çarpıya basmaya karşı. Kilitli sekmeler bu ayardan bağımsız olarak hiç kapanmaz; kalıcı olarak durması gereken sekmeler için kilit daha güçlü bir koruma.",
    "Guards against hitting ✕ by accident. Locked tabs never close regardless of this setting — for tabs that must stay, the lock is the stronger protection.",
  ],
  "settings.history": ["Komut geçmişi", "Command history"],
  "settings.historyLimit": ["Azami kayıt sayısı", "Maximum records"],
  "settings.historyLimitHint": [
    "Sınır aşılınca en eski kayıtlar silinir. Şu an: {size}",
    "Once the limit is passed the oldest records are dropped. Currently: {size}",
  ],
  "settings.historyReading": ["okunuyor…", "reading…"],

  "settings.rescan": ["Makinedeki kabukları tara", "Scan for shells on this machine"],
  "settings.pickProfile": ["Soldan bir profil seçin.", "Pick a profile on the left."],
  "settings.pickGroup": ["Soldan bir grup seçin.", "Pick a group on the left."],
  "settings.shellKind": ["Kabuk türü", "Shell type"],
  // Egik cizgi IKI PARALEL etiketi birlestiriyor ("Ice aktar" / "Disa
  // aktar"). Birinin buyuk otekinin kucuk olmasi tutarsiz duruyor; iki taraf
  // da kendi bas harfini aliyor.
  "settings.groupEnvHint": [
    "Profilin değişkenlerinin üstüne yazılır. Örnek: bir proje grubunda {example}.",
    "Overrides the profile's variables. For example, {example} in a project group.",
  ],
  "settings.groupEnvApplyHint": [
    "Değişiklikler yeni açılan sekmelerde geçerli olur.",
    "Changes take effect in newly opened tabs.",
  ],
  "settings.shellKindHint": [
    "Tür, kabuk entegrasyon betiğinin nasıl yükleneceğini belirler.",
    "The type determines how the shell integration script is loaded.",
  ],
  "settings.keyboard": ["Klavye", "Keyboard"],
  "settings.browse": ["Gözat", "Browse"],
  "settings.executable": ["Çalıştırılabilir", "Executable"],
  "settings.executablePlaceholder": [
    "Boş = türe göre varsayılan",
    "Empty = default for the type",
  ],
  "settings.args": ["Argümanlar", "Arguments"],
  "settings.argsPlaceholder": [
    "Boşlukla ayrılmış; boşluk içeren tırnakla",
    "Space separated; quote ones with spaces",
  ],
  "settings.startFolder": ["Başlangıç klasörü", "Starting folder"],
  "settings.startFolderHome": ["Boş = ev dizini", "Empty = home directory"],
  "settings.startFolderProfile": ["Boş = profilin klasörü", "Empty = the profile's folder"],
  "settings.defaultProfile": ["Varsayılan profil", "Default profile"],
  "settings.envVars": ["Ortam değişkenleri", "Environment variables"],
  "settings.shellIntegrationLoad": [
    "Kabuk entegrasyonunu yükle (komut metni, çıkış kodu, dizin)",
    "Load shell integration (command text, exit code, directory)",
  ],
  "settings.appDefault": ["(uygulama varsayılanı)", "(application default)"],
  "settings.groupName": ["Grup adı", "Group name"],
  "settings.groupDefaultProfile": ["Varsayılan profil", "Default profile"],
  "settings.groupProfileHint": [
    "Bu gruptaki yeni sekmeler bu profille açılır.",
    "New tabs in this group open with this profile.",
  ],
  "settings.groupEnvVars": [
    "Gruba özel ortam değişkenleri",
    "Group-specific environment variables",
  ],
  "settings.keysHeading": ["Klavye kısayolları", "Keyboard shortcuts"],
  "settings.pressKey": ["Tuşa basın…", "Press a key…"],
  "settings.atLeastOneProfile": ["En az bir profil kalmalı", "At least one profile must remain"],
  "settings.noNewShell": ["Yeni kabuk bulunamadı", "No new shells found"],
  "settings.profilesAdded.one": ["{n} profil eklendi", "{n} profile added"],
  "settings.profilesAdded.other": ["{n} profil eklendi", "{n} profiles added"],
  "settings.pickFolder": ["Klasör seç", "Pick a folder"],
  "settings.pickShell": ["Kabuk çalıştırılabiliri seç", "Pick a shell executable"],
  "settings.newProfileName": ["Yeni profil", "New profile"],
  "settings.programFilter": ["Program", "Program"],
  "settings.fileLocations": ["Dosya konumları", "File locations"],
  "settings.dataFolder": ["Veri klasörü", "Data folder"],
  "settings.portableOn": [
    "Taşınabilir kip: ayarlar uygulamanın yanındaki klasörde tutuluyor.",
    "Portable mode: settings are kept in a folder next to the application.",
  ],
  "settings.portableOff": [
    "Taşınabilir kip için exe'nin yanına nterminal-data adlı bir klasör açın.",
    "For portable mode, create a folder named nterminal-data next to the exe.",
  ],
  "settings.workspaceFile": ["Çalışma alanı", "Workspace"],
  "settings.integrationDir": ["Kabuk entegrasyonu", "Shell integration"],

  // ----------------------------------------------------------- aktarım penceresi
  "transfer.export": ["Dışa aktar", "Export"],
  "transfer.import": ["İçe al", "Import"],
  // "Değiştir" neyin neyle değiştiğini söylemiyordu ve kullanıcı seçeneği
  // arayıp bulamadı: aradığı şey "içerdekini ez" idi. Etiketler artık işlemi
  // adlandırıyor, seçeneği değil.
  "transfer.modeReplace": ["Üzerine yaz", "Overwrite"],
  "transfer.modeMerge": ["Üzerine ekle", "Merge"],
  "transfer.modeSkip": ["Atla", "Skip"],
  "transfer.whatToExport": ["Neler aktarılsın?", "What should be exported?"],
  "transfer.exSettings": [
    "Ayarlar — görünüm, davranış, kabuk profilleri, kısayollar",
    "Settings — appearance, behavior, shell profiles, shortcuts",
  ],
  "transfer.exWorkspace": [
    "Çalışma alanı — gruplar, sekmeler ve klasörleri",
    "Workspace — groups, tabs and their folders",
  ],
  "transfer.exHistory": ["Komut geçmişi", "Command history"],
  "transfer.exFavorites": ["Favori komutlar", "Favorite commands"],
  "transfer.exScrollback": [
    "Sekmelerin ekran çıktısı (dosyayı belirgin şekilde büyütür)",
    "Tab screen output (grows the file noticeably)",
  ],
  "transfer.envWarning": [
    "Ortam değişkenlerinizin değerleri dosyaya düz metin yazılır. Anahtar ya da parola varsa dosyayı paylaşmayın.",
    "The values of your environment variables are written to the file in plain text. If they include keys or passwords, do not share the file.",
  ],
  "transfer.portability": ["Taşınabilirlik", "Portability"],
  "transfer.portablePaths": [
    "Yolları makineden bağımsız hale getir",
    "Make paths machine-independent",
  ],
  "transfer.portableExplain": [
    "Açıkken {home} gibi yollar {token} belirteciyle yazılır ve karşı makinede o makinenin kendi yollarına açılır. Ayrıca içe alırken kabuk konumları (PowerShell, Git Bash…) o makinede aranır; bulunamayan profiller rapor edilir.",
    "When on, paths like {home} are written with the {token} token and expand to the target machine's own paths. On import, shell locations (PowerShell, Git Bash…) are looked up on that machine; profiles that cannot be found are reported.",
  ],
  "transfer.portableHomeExample": ["C:\\Users\\<siz>\\…", "C:\\Users\\<you>\\…"],
  "transfer.result": ["Sonuç", "Result"],
  "transfer.countProfiles": ["Profil", "Profiles"],
  "transfer.countGroups": ["Grup", "Groups"],
  "transfer.countTabs": ["Sekme", "Tabs"],
  "transfer.countCommands": ["Komut", "Commands"],
  "transfer.countFavorites": ["Favori", "Favorites"],
  "transfer.countScrollback": ["Ekran çıktısı", "Screen output"],
  "transfer.fileSize": ["Dosya boyutu", "File size"],
  "transfer.saveTitle": ["Yapılandırmayı kaydet", "Save configuration"],
  "transfer.pickTitle": ["N-Terminal yapılandırması seç", "Pick an N-Terminal configuration"],
  "transfer.filterName": ["N-Terminal yapılandırması", "N-Terminal configuration"],
  "transfer.exported": ["Yapılandırma dışa aktarıldı", "Configuration exported"],
  "transfer.imported": ["Yapılandırma içe alındı", "Configuration imported"],
  "transfer.pickFile": ["Dosya seç…", "Pick a file…"],
  "transfer.notPicked": ["Henüz seçilmedi", "Nothing picked yet"],
  "transfer.fileContents": ["Dosya içeriği", "File contents"],
  "transfer.madeOn": [
    "{machine}{date} tarihinde N-Terminal {version} ile oluşturuldu. Yollar {paths}.",
    "Created on {date} with N-Terminal {version}{machine}. Paths are {paths}.",
  ],
  "transfer.onMachine": ["{machine} makinesinde ", " on {machine}"],
  "transfer.pathsPortable": ["Taşınabilir", "Portable"],
  "transfer.pathsAbsolute": ["Mutlak", "Absolute"],
  "transfer.notes": [
    "Bu makine için düzeltmeler ve uyarılar",
    "Fixes and warnings for this machine",
  ],
  "transfer.noteFixed": ["Düzeltildi", "Fixed"],
  "transfer.noteWarn": ["Uyarı", "Warning"],
  "transfer.profileCommands": [
    "Dosyadaki profiller ve çalıştırdıkları komutlar",
    "Profiles in the file and the commands they run",
  ],
  "transfer.profileCommandsHint": [
    "İçe alınan profil ilk sekmesinde bu komutu olduğu gibi çalıştırır. Tanımadığınız bir komut varsa dosyayı almayın.",
    "An imported profile runs this command as is in its first tab. If a command looks unfamiliar, do not import the file.",
  ],
  "transfer.profileEnv": ["Ortam: {keys}", "Env: {keys}"],
  "transfer.groupEnv": [
    "Dosyadaki grupların ortam değişkenleri",
    "Environment variables of the groups in the file",
  ],
  "transfer.groupEnvHint": [
    "Bu değişkenler gruptaki her sekmenin kabuğuna verilir. PROMPT_COMMAND ya da BASH_ENV gibi bazıları kabuk açılır açılmaz komut çalıştırır. Tanımadığınız bir değişken varsa dosyayı almayın.",
    "These variables are passed to the shell of every tab in the group. Some, such as PROMPT_COMMAND or BASH_ENV, run a command as soon as the shell starts. If a variable looks unfamiliar, do not import the file.",
  ],
  "transfer.howApplied": ["Nasıl uygulanacak?", "How should it be applied?"],
  "transfer.notInFile": ["(dosyada yok)", "(not in the file)"],
  "transfer.settingsLabel": ["Ayarlar", "Settings"],
  "transfer.workspaceLabel": ["Gruplar ve sekmeler", "Groups and tabs"],
  "transfer.historyLabel": ["Komut geçmişi", "Command history"],
  "transfer.favoritesLabel": ["Favori komutlar", "Favorite commands"],
  "transfer.mergeSettings": [
    "Gelen tercihler geçerli olur; yerelde olup gelende olmayan profiller korunur.",
    "Incoming preferences win; profiles that exist locally but not in the file are kept.",
  ],
  "transfer.mergeWorkspace": [
    "Gelen gruplar mevcutların yanına eklenir; ad çakışırsa '(gelen)' eki alır.",
    "Incoming groups are added next to the existing ones; on a name clash they get an '(imported)' suffix.",
  ],
  "transfer.mergeHistory": [
    "Gelen kayıtlar mevcut geçmişe eklenir, aynı kayıt iki kez yazılmaz.",
    "Incoming records are appended to the existing history; the same record is not written twice.",
  ],
  // "Üzerine yaz" geri dönüşü olmayan tarafı; ne SİLİNDİĞİ seçmeden önce
  // yazıyor. Birleştirme ipuçları neyin ekleneceğini anlatıyor, bunlar neyin
  // gideceğini.
  "transfer.replaceSettings": [
    "Yerel ayarların tamamı gelen dosyayla değişir; buradaki profiller silinir.",
    "All local settings are replaced by the file; the profiles here are removed.",
  ],
  "transfer.replaceWorkspace": [
    "Mevcut gruplar ve sekmeler silinir, yerlerine dosyadakiler gelir.",
    "The existing groups and tabs are deleted and replaced by those in the file.",
  ],
  "transfer.replaceHistory": [
    "Buradaki komut geçmişi silinir, yerine dosyadaki gelir.",
    "The command history here is deleted and replaced by the one in the file.",
  ],
  "transfer.replaceFavorites": [
    "Buradaki favoriler silinir, yerlerine dosyadakiler gelir.",
    "The favorites here are deleted and replaced by those in the file.",
  ],
  "transfer.mergeFavorites": [
    "Gelen favoriler mevcutlara eklenir; aynı komut iki kez yazılmaz.",
    "Incoming favorites are added to the existing ones; the same command is not written twice.",
  ],
  "transfer.restoreScrollback": [
    "Sekmelerin ekran çıktısını da geri yükle",
    "Restore tab screen output as well",
  ],
  "transfer.applied": ["Uygulandı", "Applied"],
  "transfer.appliedSettings": ["Ayarlar: {state}", "Settings: {state}"],
  "transfer.appliedWorkspace": ["Çalışma alanı: {state}", "Workspace: {state}"],
  "transfer.stateApplied": ["Uygulandı", "Applied"],
  "transfer.stateSkipped": ["Atlandı", "Skipped"],
  "transfer.stateAppliedGroups": ["Uygulandı ({n} grup)", "Applied ({n} groups)"],
  "transfer.addedProfiles": ["Eklenen profil: {n}", "Profiles added: {n}"],
  "transfer.addedHistory": ["Eklenen komut kaydı: {n}", "History records added: {n}"],
  "transfer.addedFavorites": ["Eklenen favori: {n}", "Favorites added: {n}"],
  "transfer.addedScrollback": [
    "Geri yüklenen ekran çıktısı: {n}",
    "Screen outputs restored: {n}",
  ],
  "transfer.saving": ["Kaydediliyor…", "Saving…"],
  "transfer.saveToFile": ["Dosyaya kaydet…", "Save to file…"],
  "transfer.applying": ["Uygulanıyor…", "Applying…"],
  "transfer.apply": ["Uygula", "Apply"],
  "transfer.defaultFileName": ["nterminal-ayarlar.json", "nterminal-settings.json"],

  // --------------------------------------------------------- kısayol adları
  "action.newTab": ["Yeni sekme", "New tab"],
  "action.closeTab": ["Sekmeyi kapat", "Close tab"],
  "action.nextTab": ["Sonraki sekme", "Next tab"],
  "action.prevTab": ["Önceki sekme", "Previous tab"],
  "action.newGroup": ["Yeni grup", "New group"],
  "action.commandPalette": ["Komut paleti", "Command palette"],
  "action.historyPanel": ["Geçmiş panelini aç/kapat", "Toggle history panel"],
  "action.historySearch": ["Geçmişte hızlı arama", "Quick history search"],
  "action.favorites": ["Favori komutlar", "Favorite commands"],
  "action.settings": ["Ayarlar", "Settings"],
  "action.renameTab": ["Sekmeyi yeniden adlandır", "Rename tab"],
  "action.toggleLock": ["Sekmeyi kilitle / kilidi aç", "Lock / unlock tab"],
  "action.toggleViewMode": ["Sekme / bölme görünümü", "Tab / pane view"],
  "action.clearTerminal": ["Terminali temizle", "Clear terminal"],
  // Açık bir metin dosyası terminali örtüyorsa arama dosyada (bkz. `FileFind`).
  "action.findInTerminal": ["Terminalde ya da açık dosyada ara", "Find in terminal or open file"],
  "action.copy": ["Kopyala", "Copy"],
  "action.paste": ["Yapıştır", "Paste"],
  "action.zoomIn": ["Yazıyı büyült", "Increase font size"],
  "action.zoomOut": ["Yazıyı küçült", "Decrease font size"],
  "action.zoomReset": ["Yazı boyutunu sıfırla", "Reset font size"],

  // ------------------------------------------------------------ süre birimleri
  "unit.ms": ["{n} ms", "{n} ms"],
  "unit.sec": ["{n} sn", "{n} s"],
  "unit.minSec": ["{m} dk {s} sn", "{m} m {s} s"],
  "unit.hourMin": ["{h} sa {m} dk", "{h} h {m} m"],
  "unit.dayHour": ["{d} g {h} sa", "{d} d {h} h"],
  "unit.yesterday": ["dün {time}", "yesterday {time}"],
  "unit.dayToday": ["Bugün", "Today"],
  "unit.dayYesterday": ["Dün", "Yesterday"],
  "unit.shortNow": ["şimdi", "now"],
  "unit.shortMin": ["{n} dk", "{n} min"],
  "unit.shortHour": ["{n} sa", "{n} h"],
  "unit.shortDay": ["{n} g", "{n} d"],
  "unit.agoNow": ["az önce", "just now"],
  "unit.agoMin": ["{n} dk önce", "{n} min ago"],
  "unit.agoHour": ["{n} sa önce", "{n} h ago"],
  "unit.agoDay": ["{n} gün önce", "{n} d ago"],
  "unit.agoMonth": ["{n} ay önce", "{n} mo ago"],
  "unit.agoYear": ["{n} yıl önce", "{n} y ago"],

  // --------------------------------------------------------------------- mcp
  "mcp.server": ["Sunucu", "Server"],
  "mcp.enabled": ["MCP sunucusunu çalıştır", "Run the MCP server"],
  "mcp.enabledHint": [
    "Yalnızca bu bilgisayardan ve token'la bağlanılabilir.",
    "Only reachable from this computer, with the token.",
  ],
  "mcp.status": ["Durum", "Status"],
  "mcp.running": ["Çalışıyor", "Running"],
  "mcp.stopped": ["Kapalı", "Stopped"],
  "mcp.failed": ["Açılamadı", "Could not start"],
  "mcp.portInUse": [
    "Bu portu başka bir program kullanıyor. Farklı bir port seçin.",
    "Another program is using this port. Choose a different one.",
  ],
  "mcp.port": ["Port", "Port"],
  "mcp.portHint": [
    "Port değişince istemcileri yeniden bağlamak gerekir.",
    "Clients must be reconnected after the port changes.",
  ],
  "mcp.permissions": ["İzinler", "Permissions"],
  "mcp.read": ["Okuma", "Read"],
  "mcp.readHint": [
    "Sekmeler, terminal çıktısı, geçmiş, favoriler, AI sessionları, git durumu, ayarlar ve açık sekmelerin klasörlerindeki dosyalar.",
    "Tabs, terminal output, history, favorites, AI sessions, git status, settings and files in the folders of open tabs.",
  ],
  "mcp.write": ["Değiştirme", "Edit"],
  "mcp.writeHint": [
    "Grup, sekme, favori, git, dosya ve ayar değişiklikleri. Kilitli olmayan sekme sorulmadan kapanır; silme, geri alma ve push için uygulama her zaman sorar.",
    "Changes to groups, tabs, favorites, git, files and settings. Tabs that are not locked close without asking; the app always asks before deleting, reverting or pushing.",
  ],
  "mcp.run": ["Komut çalıştırma", "Run commands"],
  "mcp.runOff": ["Kapalı", "Off"],
  "mcp.runAsk": ["Her seferinde sor", "Ask every time"],
  "mcp.runOn": ["Sormadan çalıştır", "Run without asking"],
  "mcp.runHint": [
    "Sormadan çalıştır seçilirse bağlı istemci bu bilgisayarda onayınız olmadan komut çalıştırabilir.",
    "With run without asking, a connected client can run commands on this computer without your approval.",
  ],
  "mcp.connection": ["Bağlantı", "Connection"],
  "mcp.claude": ["Claude Code", "Claude Code"],
  "mcp.copyCommand": ["Bağlantı komutunu kopyala", "Copy connect command"],
  "mcp.claudeHint": [
    "Kopyalanan komutu bir terminalde bir kez çalıştırın. Komut token'ı içerir.",
    "Run the copied command once in a terminal. It contains the token.",
  ],
  "mcp.token": ["Token", "Token"],
  "mcp.copyToken": ["Kopyala", "Copy"],
  "mcp.renewToken": ["Yenile", "Renew"],
  "mcp.tokenHint": [
    "Diğer istemcilerde Authorization: Bearer başlığıyla kullanılır. Yenilenince eski token'la bağlanılamaz.",
    "For other clients, sent as the Authorization: Bearer header. Renewing invalidates the old token.",
  ],
  "mcp.renewTitle": ["Token yenilensin mi?", "Renew the token?"],
  "mcp.renewMessage": [
    "Bağlı istemcilerin bağlantısı kesilir; yeni token'la yeniden bağlanmaları gerekir.",
    "Connected clients lose access until they reconnect with the new token.",
  ],
  "mcp.renewed": ["Token yenilendi", "Token renewed"],
  "mcp.copied": ["Panoya kopyalandı", "Copied to clipboard"],
  "mcp.askNote": [
    "Bağlı bir MCP istemcisi istiyor. {n} saniye içinde yanıt verilmezse reddedilir.",
    "Requested by a connected MCP client. Declined if not answered within {n} seconds.",
  ],
  "mcp.allow": ["İzin ver", "Allow"],
  "mcp.askRunTitle": ["Komut çalıştırılsın mı?", "Run this command?"],
  "mcp.askRun": ["\"{name}\" sekmesinde çalışacak:", "It will run in the \"{name}\" tab:"],
  "mcp.askProject": ["\"{name}\" projesinde çalışacak:", "It will run in the \"{name}\" project:"],
  "mcp.askProjectAgain": [
    "\"{name}\" projesinde durdurulup yeniden başlatılacak:",
    "It will be stopped and started again in the \"{name}\" project:",
  ],
  "mcp.askInputTitle": ["Terminale yazılsın mı?", "Type into the terminal?"],
  "mcp.askInput": ["\"{name}\" sekmesine yazılacak:", "It will be typed into the \"{name}\" tab:"],
  "mcp.askStopTitle": ["Komut durdurulsun mu?", "Stop the command?"],
  "mcp.askStop": ["\"{name}\" sekmesine Ctrl+C gönderilecek.", "Ctrl+C will be sent to the \"{name}\" tab."],
  "mcp.askRestartTitle": ["Kabuk yeniden başlatılsın mı?", "Restart the shell?"],
  "mcp.askRestart": [
    "\"{name}\" sekmesinde çalışan her şey sonlanacak.",
    "Everything running in the \"{name}\" tab will end.",
  ],
  "mcp.askSessionTitle": ["Session açılsın mı?", "Open this session?"],
  "mcp.askFolderTitle": ["Klasöre izin verilsin mi?", "Allow this folder?"],
  "mcp.askFolder": [
    "Bu klasör açık sekmelerde yok; izin verilirse içindeki dosyalara da erişilebilir:",
    "This folder is not open in any tab; allowing it also gives access to its files:",
  ],
  "mcp.askPushTitle": ["Push yapılsın mı?", "Push the branch?"],
  "mcp.askPush": ["{branch} dalındaki commit'ler uzak depoya gönderilecek:", "Commits on {branch} will be sent to the remote:"],
} as const satisfies Record<string, readonly [string, string]>;

export type MsgKey = keyof typeof MESSAGES;

/** `.one` / `.other` çiftiyle tanımlı anahtarların ortak kökü; `tp()` bunu alıyor. */
export type PluralBase = {
  [K in MsgKey]: K extends `${infer Base}.one` ? Base : never;
}[MsgKey];

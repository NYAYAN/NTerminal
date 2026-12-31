//! Platform kimliği ve işletim sistemine yapılan küçük çağrılar.
//!
//! Neden tek dosya: `#[cfg(...)]` kapıları koda dağıldığında bir platformu
//! bozduğunuzu ancak o platformda derleyerek anlıyorsunuz. Buradaki kural şu —
//! "işletim sisteminden bir şey istemek" tek yerde toplanır, geri kalan modüller
//! platformdan habersiz kalır. `lib.rs` içindeki komutlar bu fonksiyonları
//! çağırıyor, kendileri kapı içermiyor.
//!
//! Birincil hedefler Windows ve macOS. Linux dalları POSIX kodunu paylaştığı
//! yerde bedavaya geliyor ama denenmedi; `Platform::Linux` bu yüzden var, bir
//! destek beyanı değil.

use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Platform {
    Windows,
    Macos,
    Linux,
}

impl Platform {
    /// Arayüze gönderilen değer. Ön yüz buna bakarak Cmd/Ctrl seçiyor,
    /// `windowsPty` veriyor ve yazı tipi öntanımını belirliyor.
    pub fn current() -> Self {
        #[cfg(windows)]
        return Platform::Windows;
        #[cfg(target_os = "macos")]
        return Platform::Macos;
        #[cfg(all(unix, not(target_os = "macos")))]
        return Platform::Linux;
    }
}

/// Bağlantıyı işletim sisteminin varsayılan tarayıcısında açar.
///
/// Kabuk ARAYA GİRMEMELİ. Url terminal çıktısından geliyor, yani güvenilmez bir
/// kaynak: `cmd /c start` ya da `sh -c` kullanılırsa `&`, `|`, `;` gibi
/// karakterler komut ayırıcıya dönüşür — `?a=1&b=2` gibi sıradan bir sorgu
/// dizesi bile yeter. Her iki platformda da url tek bir argüman olarak
/// veriliyor.
///
/// Şema denetimi çağıran tarafta (`lib.rs`): http/https ya da kimliği denetlenmiş
/// bir session bağlantısı (`agents::app_link`).
pub fn open_url(url: &str) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        // `rundll32 url.dll,FileProtocolHandler` url'i tek argüman alır.
        std::process::Command::new("rundll32.exe")
            .arg("url.dll,FileProtocolHandler")
            .arg(url)
            .spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        // `open` argümanı kabuğa vermez. `--` şart: url `-` ile başlarsa
        // (şema denetimi bunu engelliyor ama savunma katmanı ucuz) seçenek
        // sanılmasın.
        std::process::Command::new("/usr/bin/open").arg("--").arg(url).spawn()?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(url).spawn()?;
    }
    Ok(())
}

/// Bu şemayla (`claude`, `codex`) başlayan bağlantıları açan bir uygulama kurulu
/// mu. `open_url` bunu söyleyemiyor: süreç başlıyor, uygulama yoksa bir şey
/// olmuyor.
pub fn opens_links(scheme: &str) -> bool {
    #[cfg(windows)]
    {
        // HKCR kullanıcının ve makinenin kayıtlarını birlikte gösteriyor. Mağaza
        // paketi de (Claude'un Windows kurulumu) bu anahtarı yazıyor; altındaki
        // `shell\open\command`ı yazmıyor, o aranmasın.
        quiet_command("reg")
            .args(["query", &format!("HKCR\\{scheme}")])
            .output()
            .is_ok_and(|out| out.status.success())
    }
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::NSWorkspace;
        use objc2_foundation::{NSString, NSURL};
        NSURL::URLWithString(&NSString::from_str(&format!("{scheme}://x")))
            .and_then(|url| NSWorkspace::sharedWorkspace().URLForApplicationToOpenURL(&url))
            .is_some()
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-mime")
            .args(["query", "default", &format!("x-scheme-handler/{scheme}")])
            .output()
            .is_ok_and(|out| !out.stdout.trim_ascii().is_empty())
    }
}

/// Verilen klasörü sistemin dosya yöneticisinde açar.
///
/// Çağıran yerlerin hepsi bir DİZİN veriyor (sekmenin cwd'si ya da veri
/// klasörü), dosya değil. Bu önemli: `open`/`explorer` bir dosyaya verildiğinde
/// onu varsayılan uygulamayla ÇALIŞTIRIR. Yolun dizin olduğu denetimi çağıran
/// komutta (`lib.rs`) yapılıyor — hata metnini kullanıcıya döndüren taraf orası.
pub fn reveal_path(path: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe").arg(path).spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open").arg("--").arg(path).spawn()?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(path).spawn()?;
    }
    Ok(())
}

/// Dosyaları ve klasörleri sistemin çöpüne taşır; kullanıcı oradan geri
/// alabiliyor.
///
/// Çöpü olmayan bir yerde (ağ sürücüsü, çıkarılabilir disk) Windows dosyayı
/// kalıcı siler; o durumda sistemin kendi uyarısı çıkıyor
/// (`FOF_WANTNUKEWARNING`). Orada vazgeçmek hata DEĞİL: çağıran yeniden denerse
/// aynı soru yine çıkardı. Neyin gittiğini disk söylüyor.
pub fn move_to_trash(paths: &[std::path::PathBuf]) -> anyhow::Result<()> {
    if paths.is_empty() {
        return Ok(());
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        // Her yol ayrı, liste çift sıfırla bitiyor.
        let from: Vec<u16> = paths
            .iter()
            .flat_map(|path| path.as_os_str().encode_wide().chain([0]))
            .chain([0])
            .collect();
        let mut op = shell::FileOp {
            window: 0,
            func: shell::FO_DELETE,
            from: from.as_ptr(),
            to: std::ptr::null(),
            flags: shell::FOF_ALLOWUNDO
                | shell::FOF_NOCONFIRMATION
                | shell::FOF_NOERRORUI
                | shell::FOF_SILENT
                | shell::FOF_WANTNUKEWARNING,
            aborted: 0,
            mappings: std::ptr::null_mut(),
            title: std::ptr::null(),
        };
        // SAFETY: yapı başlık dosyasındaki düzende (64 bit), `from` çağrı
        // boyunca yaşıyor ve çift sıfırla bitiyor.
        let code = unsafe { shell::SHFileOperationW(&mut op) };
        anyhow::ensure!(code == 0, "çöpe taşınamadı (kod {code:#x})");
    }
    #[cfg(target_os = "macos")]
    {
        use objc2_foundation::{NSFileManager, NSString, NSURL};
        let files = NSFileManager::defaultManager();
        for path in paths {
            let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
            files
                .trashItemAtURL_resultingItemURL_error(&url, None)
                .map_err(|err| anyhow::anyhow!("çöpe taşınamadı: {err}"))?;
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let done = std::process::Command::new("gio").args(["trash", "--"]).args(paths).status()?;
        anyhow::ensure!(done.success(), "çöpe taşınamadı ({done})");
    }
    Ok(())
}

/// Çöp bu klasörü alabilir mi? Windows'un çöpü, içinde 260 karakterden uzun yol
/// olan klasörü almıyor ve KALICI silmeyi soruyor (ölçüldü; tek dosyanın kendi
/// yolu uzunsa sorun yok).
pub fn fits_trash(path: &std::path::Path) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        const MAX_PATH: usize = 260;
        let inside = || std::fs::read_dir(path).into_iter().flatten().flatten();
        path.as_os_str().encode_wide().count() < MAX_PATH && inside().all(|e| fits_trash(&e.path()))
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        true
    }
}

/// `shellapi.h`: dosya işlemleri.
#[cfg(windows)]
mod shell {
    pub const FO_DELETE: u32 = 3;
    pub const FOF_SILENT: u16 = 0x4;
    pub const FOF_NOCONFIRMATION: u16 = 0x10;
    pub const FOF_ALLOWUNDO: u16 = 0x40;
    pub const FOF_NOERRORUI: u16 = 0x400;
    pub const FOF_WANTNUKEWARNING: u16 = 0x4000;

    #[repr(C)]
    pub struct FileOp {
        pub window: isize,
        pub func: u32,
        pub from: *const u16,
        pub to: *const u16,
        pub flags: u16,
        pub aborted: i32,
        pub mappings: *mut std::ffi::c_void,
        pub title: *const u16,
    }

    #[link(name = "shell32")]
    unsafe extern "system" {
        pub fn SHFileOperationW(op: *mut FileOp) -> i32;
    }
}

/// Dosya yöneticisinin adı. Arayüz metinlerine `{fm}` olarak giriyor:
/// "Klasörü Gezgin'de aç" / "Klasörü Finder'de aç".
pub fn file_manager_name() -> &'static str {
    #[cfg(windows)]
    return "Gezgin";
    #[cfg(target_os = "macos")]
    return "Finder";
    #[cfg(all(unix, not(target_os = "macos")))]
    return "Dosya Yöneticisi";
}

/// Dosya yöneticisinin İngilizce adı.
pub fn file_manager_name_en() -> &'static str {
    #[cfg(windows)]
    return "Explorer";
    #[cfg(target_os = "macos")]
    return "Finder";
    #[cfg(all(unix, not(target_os = "macos")))]
    return "Files";
}

/// Panodaki düz metin.
///
/// Arayüz panoyu KENDİSİ okumuyor (`navigator.clipboard.readText()`): macOS'ta
/// WebKit o çağrıya kendi "Paste" onay düğmesini çiziyor ve kullanıcı
/// yapıştırmak için bir kez daha tıklamak zorunda kalıyordu. Uygulamanın kendi
/// okuması böyle bir onaya bağlı değil. Hikâyesi depodaki `pasteClipboard`
/// üzerinde.
///
/// Pano boşsa ya da metin değil başka bir şey taşıyorsa (görsel, dosya) `None`:
/// bu bir hata değil, yapıştırılacak bir şey yok.
pub fn clipboard_text() -> Result<Option<String>, arboard::Error> {
    match arboard::Clipboard::new()?.get_text() {
        Ok(text) => Ok(Some(text)),
        Err(arboard::Error::ContentNotAvailable) => Ok(None),
        Err(err) => Err(err),
    }
}

/// Metni panoya koyar.
///
/// WebKit `navigator.clipboard.writeText`e yalnızca kullanıcı eyleminin içinde
/// izin veriyor; buradan yazmak ona bağlı değil. Linux'ta kullanılmıyor: pano
/// orada sahibiyle yaşıyor ve `Clipboard` düşünce metin de gidiyor.
pub fn copy_text(text: String) -> Result<(), arboard::Error> {
    arboard::Clipboard::new()?.set_text(text)
}

/// Gizli bir metni panoya koyar.
///
/// Windows'un pano gecmisine (Win+V), bulut esitlemesine ve macOS'un pano
/// yoneticilerine girmesin diye isaretli.
pub fn copy_secret(text: String) -> Result<(), arboard::Error> {
    #[cfg(target_os = "macos")]
    use arboard::SetExtApple;
    #[cfg(windows)]
    use arboard::SetExtWindows;

    let mut clipboard = arboard::Clipboard::new()?;
    let set = clipboard.set();
    #[cfg(windows)]
    let set = set.exclude_from_history().exclude_from_cloud().exclude_from_monitoring();
    #[cfg(target_os = "macos")]
    let set = set.exclude_from_history();
    set.text(text)
}

/// Bilgisayarın kendiliğinden uyumasını bırakılana kadar engeller: sıradaki iş
/// yarıda kalmasın. Ekran yine kapanabiliyor, kapak kapatılınca yine uyuyor.
///
/// Windows'ta istek onu yapan İŞ PARÇACIĞINA ait: bırakan da o olmalı, bu
/// yüzden başka bir iş parçacığına taşınamıyor.
pub struct Awake {
    #[cfg(target_os = "macos")]
    helper: std::process::Child,
    _thread: std::marker::PhantomData<*const ()>,
}

/// Sistemin reddettiği istekte `None`.
pub fn keep_awake() -> Option<Awake> {
    #[cfg(windows)]
    {
        // SAFETY: yalnızca bayrak alıyor, belleğe dokunmuyor.
        let before = unsafe { power::SetThreadExecutionState(power::CONTINUOUS | power::SYSTEM_REQUIRED) };
        (before != 0).then_some(Awake { _thread: std::marker::PhantomData })
    }
    #[cfg(target_os = "macos")]
    {
        // `-w`: uygulama çökse de yardımcı onunla birlikte kapanıyor.
        let helper = std::process::Command::new("/usr/bin/caffeinate")
            .args(["-i", "-w", &std::process::id().to_string()])
            .spawn()
            .ok()?;
        Some(Awake { helper, _thread: std::marker::PhantomData })
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    None
}

impl Drop for Awake {
    fn drop(&mut self) {
        #[cfg(windows)]
        // SAFETY: yukarıdaki gibi; aynı iş parçacığı (tür `Send` değil).
        unsafe {
            power::SetThreadExecutionState(power::CONTINUOUS);
        }
        #[cfg(target_os = "macos")]
        {
            let _ = self.helper.kill();
            let _ = self.helper.wait();
        }
    }
}

/// `winbase.h`: uyku.
#[cfg(windows)]
mod power {
    pub const SYSTEM_REQUIRED: u32 = 0x1;
    pub const CONTINUOUS: u32 = 0x8000_0000;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        pub fn SetThreadExecutionState(flags: u32) -> u32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn platform_derlendigi_hedefi_bildiriyor() {
        let p = Platform::current();
        #[cfg(windows)]
        assert_eq!(p, Platform::Windows);
        #[cfg(target_os = "macos")]
        assert_eq!(p, Platform::Macos);
        #[cfg(all(unix, not(target_os = "macos")))]
        assert_eq!(p, Platform::Linux);
        // Kullanılmayan değişken uyarısını platformdan bağımsız susturur.
        let _ = p;
    }

    #[test]
    fn platform_json_kucuk_harf() {
        // Ön yüz bu dizeyle karşılaştırma yapıyor; biçim değişirse Cmd/Ctrl
        // seçimi sessizce Windows'a düşer.
        let json = serde_json::to_string(&Platform::Macos).unwrap();
        assert_eq!(json, "\"macos\"");
        let json = serde_json::to_string(&Platform::Windows).unwrap();
        assert_eq!(json, "\"windows\"");
    }

    #[test]
    fn baglantiyi_acan_uygulama_bulunuyor() {
        // Tarayıcı her Windows ve macOS'ta var; Linux'ta (CI) olmayabilir.
        #[cfg(any(windows, target_os = "macos"))]
        assert!(opens_links("https"));
        assert!(!opens_links("nterminal-boyle-bir-sema-yok"));
    }

    /// Sistemin gerçek panosuna yazıyor, o yüzden yalnızca CI'da.
    #[cfg(any(windows, target_os = "macos"))]
    #[test]
    fn panoda_hep_son_kopyalanan_var() {
        if std::env::var_os("CI").is_none() {
            return;
        }
        for text in ["birinci", "ikinci ışık", "çok\nsatırlı"] {
            copy_text(text.into()).unwrap();
            assert_eq!(clipboard_text().unwrap().as_deref(), Some(text));
        }
    }

    /// Sistemin gerçek çöpüne taşıyor, o yüzden yalnızca CI'da: geliştiricinin
    /// çöpü her koşuda dolmasın. Linux'ta (CI'da yok) `gio` kurulu olmayabilir.
    #[cfg(any(windows, target_os = "macos"))]
    #[test]
    fn cope_tasinan_dosya_ve_klasor_yerinde_yok() {
        if std::env::var_os("CI").is_none() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("nterminal-cop-{}", uuid::Uuid::new_v4()));
        let folder = dir.join("dolu klasör");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("ic.txt"), "x").unwrap();
        let file = dir.join("ışık.jsonl");
        std::fs::write(&file, "x").unwrap();
        let kept = dir.join("kalan.txt");
        std::fs::write(&kept, "x").unwrap();

        move_to_trash(&[file.clone(), folder.clone()]).unwrap();
        assert!(!file.exists() && !folder.exists());
        assert!(kept.exists(), "listede olmayan dosya da gitti");
        assert!(move_to_trash(&[file]).is_err(), "olmayan dosya başarı sayıldı");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn uyutmama_istegi_birakilinca_kalkiyor() {
        // Çağrı önceki isteği döndürüyor: o anki hâli görmenin yolu bu.
        // SAFETY: yalnızca bayrak alıyor.
        let now = || unsafe { power::SetThreadExecutionState(power::CONTINUOUS) };
        now();
        let awake = keep_awake().expect("istek reddedildi");
        assert_ne!(now() & power::SYSTEM_REQUIRED, 0, "istek kaydedilmedi");
        let again = keep_awake().expect("istek reddedildi");
        drop(again);
        assert_eq!(now() & power::SYSTEM_REQUIRED, 0, "istek bırakılmadı");
        drop(awake);
    }

    #[test]
    fn dosya_yoneticisi_adi_bos_degil() {
        assert!(!file_manager_name().is_empty());
        assert!(!file_manager_name_en().is_empty());
    }
}

/// Konsol penceresi ACMADAN surec baslatan komut.
///
/// ## Neden gerekli
///
/// OLCULEN BELIRTI: kurulu surumde uygulama acilirken ve dizin degistikce
/// "terminal gibi bir sey acilip kapaniyor" — ekranda bir an siyah konsol
/// penceresi cakiyor.
///
/// Sebep: gelistirme kipinde uygulamanin bir konsolu var ve baslatilan alt
/// surecler onu paylasiyor. Kurulu surum pencere altsistemiyle derleniyor
/// (`windows_subsystem = "windows"`), konsolu yok; bu yuzden konsol gerektiren
/// her alt surec KENDINE bir pencere aciyor. `git status` gibi arka planda
/// siklikla kosan bir komut boylece gorunur bir cakmaya donusuyor.
///
/// `CREATE_NO_WINDOW` (0x0800_0000) tam bunu kapatiyor. Diger platformlarda
/// karsiligi yok ve gerekmiyor.
///
/// Kullanici EYLEMIYLE acilan pencereler (dosya yoneticisi, tarayici) bu
/// yardimciyi kullanmiyor: orada pencere zaten istenen sey.
pub fn quiet_command(program: impl AsRef<std::ffi::OsStr>) -> std::process::Command {
    // `mut` yalnizca Windows dalinda gerekiyor (`creation_flags`); digerlerinde
    // olu kalan uyariyi orada susturuyoruz, Windows'ta gercek uyari korunsun.
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut cmd = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

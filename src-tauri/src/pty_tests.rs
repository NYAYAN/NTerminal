//! Kabuk baslatma argumanlarinin, ortam degiskenlerinin ve yol cevrimlerinin
//! testleri.

use super::*;

#[test]
#[cfg(windows)]
fn msys_yol_cevrimi() {
    assert_eq!(
        unix_style_path(std::path::Path::new("C:\\Users\\ali\\nterminal.sh")),
        "/c/Users/ali/nterminal.sh"
    );
    // Zaten unix bicimindeyse dokunmuyoruz.
    assert_eq!(
        unix_style_path(std::path::Path::new("/home/ali/x.sh")),
        "/home/ali/x.sh"
    );
}

#[test]
#[cfg(windows)]
fn wsl_yol_cevrimi() {
    assert_eq!(
        wsl_mount_path(std::path::Path::new("D:\\veri\\nterminal.sh")).as_deref(),
        Some("/mnt/d/veri/nterminal.sh")
    );
    // Surucu harfi yoksa cevrim yapilamaz; entegrasyon devre disi kalmali.
    assert_eq!(wsl_mount_path(std::path::Path::new("\\\\sunucu\\pay\\x.sh")), None);
}

/// `pty_write` bir sekmenin bekleyen yazmalarini tek cagrida aliyor (NOTLAR
/// §2.13). Terminale yine tek tek, sirayla varmalilar: birlesirlerse Esc ile
/// ardindan gelen harf Alt+harf okunuyor.
#[test]
fn bekleyen_yazmalar_sirayla_ve_ayri_ayri_yaziliyor() {
    #[derive(Clone, Default)]
    struct Kayit(Arc<Mutex<Vec<String>>>);
    impl Write for Kayit {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            let parca = String::from_utf8_lossy(buf).into_owned();
            if parca == "boz" {
                return Err(std::io::ErrorKind::BrokenPipe.into());
            }
            self.0.lock().push(parca);
            Ok(buf.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    let kayit = Kayit::default();
    let writer: Writer = Arc::new(Mutex::new(Box::new(kayit.clone())));
    let yaz = |parcalar: &[&str]| {
        write_each(&writer, &parcalar.iter().map(|p| p.to_string()).collect::<Vec<_>>())
    };

    yaz(&["\u{1b}[A", "a", "\r"]).unwrap();
    assert_eq!(*kayit.0.lock(), ["\u{1b}[A", "a", "\r"]);

    // Hata cagirana donuyor; ardindakiler yazilmiyor, arada bosluk kalmasin.
    kayit.0.lock().clear();
    assert!(yaz(&["b", "boz", "c"]).is_err());
    assert_eq!(*kayit.0.lock(), ["b"]);
}

/// WSL isaret anahtarini ancak WSLENV'de adi gecerse Linux tarafina tasiyor.
/// Tasimazsa betik isaretleri anahtarsiz gonderir, arayuz hepsini atar ve WSL
/// sekmesi duz terminale duser.
#[test]
fn wslenv_isaret_anahtarini_tasiyor() {
    assert_eq!(wslenv_with_nonce(None), "NTERMINAL_NONCE/u");
    assert_eq!(wslenv_with_nonce(Some("")), "NTERMINAL_NONCE/u");
    // Kullanicinin listesi korunuyor, anahtar SONA ekleniyor.
    assert_eq!(
        wslenv_with_nonce(Some("GOPATH/l:USERPROFILE/pu")),
        "GOPATH/l:USERPROFILE/pu:NTERMINAL_NONCE/u"
    );
    // Sondaki ayirici cift `::` uretmesin.
    assert_eq!(wslenv_with_nonce(Some("GOPATH/l:")), "GOPATH/l:NTERMINAL_NONCE/u");
    // Zaten listedeyse (bayrakli ya da bayraksiz) ikinci kez eklenmiyor.
    assert_eq!(wslenv_with_nonce(Some("A:NTERMINAL_NONCE/u:B")), "A:NTERMINAL_NONCE/u:B");
    assert_eq!(wslenv_with_nonce(Some("NTERMINAL_NONCE")), "NTERMINAL_NONCE");
    // Adi yalnizca ON EK olarak tasiyan baska bir degisken sayilmiyor.
    assert_eq!(
        wslenv_with_nonce(Some("NTERMINAL_NONCE_ESKI/u")),
        "NTERMINAL_NONCE_ESKI/u:NTERMINAL_NONCE/u"
    );
}

/// Entegrasyon argumanlarini gercek betik dosyalariyla sinamak icin
/// gecici bir klasore bos betikler yaziyoruz: `apply_integration` dosyanin
/// varligini kontrol ediyor.
///
/// zsh koprusu ALT KLASORDE (`zdotdir/`) duruyor - ZDOTDIR o klasoru
/// gosterecek ve zsh orada yalnizca kendi nokta dosyalarini gormeli.
fn fixture_dir(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("nterminal-int-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    for file in ["nterminal.ps1", "nterminal.sh", "nterminal.cmd", "nterminal.zsh"] {
        std::fs::write(dir.join(file), "# test").unwrap();
    }
    let zdotdir = dir.join("zdotdir");
    std::fs::create_dir_all(&zdotdir).unwrap();
    for file in [".zshenv", ".zprofile", ".zshrc", ".zlogin"] {
        std::fs::write(zdotdir.join(file), "# test").unwrap();
    }
    dir
}

/// `apply_integration`i env toplayarak cagirir.
fn integrate(
    kind: ShellKind,
    args: &mut Vec<String>,
    dir: &std::path::Path,
) -> (bool, Vec<(String, String)>) {
    let mut env = Vec::new();
    let ok = apply_integration(kind, args, &mut env, dir, None, None);
    (ok, env)
}

/// Ortam degiskeni listesinde bir anahtari arar.
fn env_get<'a>(env: &'a [(String, String)], key: &str) -> Option<&'a str> {
    env.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
}

#[test]
fn powershell_argumanlari() {
    let dir = fixture_dir("ps");
    let mut args = vec!["-NoLogo".to_string()];
    let (ok, env) = integrate(ShellKind::Pwsh, &mut args, &dir);
    assert!(ok);

    // Kullanicinin argumanlari basta kalmali, sonra -NoExit -Command <yukleyici>.
    // -NoLogo kullanicidan geldigi icin IKINCI kez eklenmemeli.
    assert_eq!(args[0], "-NoLogo");
    assert_eq!(args[1], "-NoExit");
    assert_eq!(args[2], "-Command");
    assert_eq!(args[3], POWERSHELL_BOOTSTRAP);
    assert_eq!(args.len(), 4, "yukleyiciden sonra arguman kalmamali: {args:?}");
    assert_eq!(args.iter().filter(|a| a.eq_ignore_ascii_case("-nologo")).count(), 1);
    // Betigin yolu ortam degiskeninde; pwsh'e PSReadLine yolu verilmiyor.
    let script = env_get(&env, POWERSHELL_SCRIPT_ENV).expect("betik yolu bildirilmedi");
    assert!(std::path::Path::new(script) == dir.join("nterminal.ps1"), "yanlis yol: {script}");
    assert_eq!(env.len(), 1, "pwsh'e yalnizca betik yolu gitmeli: {env:?}");
    let _ = std::fs::remove_dir_all(dir);
}

/// Betik yurutme ilkesine takilmayan yoldan yukleniyor.
///
/// BILDIRILEN HATA: baska bir bilgisayarda "Kabuk baslatiliyor..." seridi hic
/// kalkmiyordu. Betik `-File` ile yukleniyordu; stok Windows'ta ilke
/// `Restricted` ve `-File` orada calismiyor. Ilke yalnizca DOSYAYI
/// denetliyor, metni okuyup calistirmayi degil (gerekcesi
/// `POWERSHELL_BOOTSTRAP` uzerinde).
///
/// Uc sart birden: `-File` hic gecmemeli, yol komut satirina gomulmemeli
/// (tirnak kacisi `O'Neil` gibi bir adda bozulurdu) ve yukleyicinin okudugu
/// degisken, uygulamanin yazdigi degiskenle AYNI olmali - ikisi ayri
/// sabitlerde duruyor ve ayrismalari entegrasyonu sessizce oldururdu.
#[test]
fn powershell_betigi_yurutme_ilkesine_takilmayan_yoldan_yukleniyor() {
    let dir = fixture_dir("ps-ilke");
    for kind in [ShellKind::PowerShell, ShellKind::Pwsh] {
        let mut args: Vec<String> = Vec::new();
        let (ok, env) = integrate(kind, &mut args, &dir);
        assert!(ok);
        assert!(
            !args.iter().any(|a| a.eq_ignore_ascii_case("-File")),
            "{kind:?}: -File yurutme ilkesine takiliyor: {args:?}"
        );
        let script = env_get(&env, POWERSHELL_SCRIPT_ENV).expect("betik yolu yok");
        assert!(
            !args.iter().any(|a| a.contains(script)),
            "{kind:?}: yol komut satirina gomulmus: {args:?}"
        );
    }
    assert!(
        POWERSHELL_BOOTSTRAP.contains(&format!("$env:{POWERSHELL_SCRIPT_ENV}")),
        "yukleyici baska bir degiskeni okuyor: {POWERSHELL_BOOTSTRAP}"
    );
    // Cift tirnak komut satirinda kacislaniyor; hic olmamasi o katmani
    // tumden devre disi birakiyor.
    assert!(!POWERSHELL_BOOTSTRAP.contains('"'), "yukleyicide cift tirnak var");
    // Yuklenemezse arayuz bunu duymali; yoksa "baslatiliyor" yine sonsuz.
    assert!(POWERSHELL_BOOTSTRAP.contains("]633;P;Integration=failed"));
    // Bildirim isaret anahtarini tasimali: arayuz anahtarsiz 633'u saymiyor.
    assert!(
        POWERSHELL_BOOTSTRAP.contains("$env:NTERMINAL_NONCE"),
        "hata bildirimi anahtarsiz: {POWERSHELL_BOOTSTRAP}"
    );
    let _ = std::fs::remove_dir_all(dir);
}

/// Betik baslatma komutunu gecmisten silerken onu METNINDEN taniyor.
///
/// `-Command` metni oturum gecmisine yaziliyor (`-File` yazilmiyordu). Betik
/// ilk istemde yalnizca degisken adini iceren satiri siliyor; ad degisip
/// betik eski adi aramaya devam ederse kullanicinin gecmisinde 1 numarada
/// yukleyici durur, PSReadLine yokken de ilk "komut" olarak kaydedilirdi.
#[test]
fn betik_baslatma_komutunu_ayni_adla_taniyor() {
    let script = include_str!("../shell-integration/nterminal.ps1");
    assert!(
        script.contains(&format!("-like '*{POWERSHELL_SCRIPT_ENV}*'")),
        "nterminal.ps1 yukleyiciyi {POWERSHELL_SCRIPT_ENV} adiyla aramiyor"
    );
    assert!(
        script.contains(&format!("$env:{PSREADLINE_DLL_ENV}")),
        "nterminal.ps1 PSReadLine yedegini {PSREADLINE_DLL_ENV} adindan okumuyor"
    );
}

/// Windows PowerShell 5.1'e uygulamanin PSReadLine'i ve onun YEDEGI.
///
/// Iki degisken ayni kosula bagli: oneri aciksa ikisi de var, kapaliysa
/// hicbiri - kullanici oneriyi kapattiysa kabugun kendi kurulumuna
/// dokunulmuyor. Yedek (`NTERMINAL_PSREADLINE`) `Restricted` ilkede modulun
/// kendisi yuklenemediginde betigin DLL'i dogrudan yukleyebilmesi icin.
#[test]
#[cfg(windows)]
fn windows_powershell_psreadline_yolu_ve_yedegi() {
    let dir = fixture_dir("ps-psrl");
    let psrl = dir.join("modules").join("PSReadLine");
    std::fs::create_dir_all(&psrl).unwrap();
    std::fs::write(psrl.join("PSReadLine.psd1"), "@{}").unwrap();
    std::fs::write(psrl.join("Microsoft.PowerShell.PSReadLine2.dll"), "").unwrap();

    for (prediction, beklenen) in [(None, true), (Some("list"), true), (Some("off"), false)] {
        let mut args: Vec<String> = Vec::new();
        let mut env = Vec::new();
        assert!(apply_integration(ShellKind::PowerShell, &mut args, &mut env, &dir, None, prediction));
        let yol = env_get(&env, "PSModulePath");
        let dll = env_get(&env, PSREADLINE_DLL_ENV);
        assert_eq!(yol.is_some(), beklenen, "oneri {prediction:?}: PSModulePath {yol:?}");
        assert_eq!(dll.is_some(), beklenen, "oneri {prediction:?}: yedek {dll:?}");
        if let (Some(yol), Some(dll)) = (yol, dll) {
            assert!(yol.starts_with(&*dir.join("modules").to_string_lossy()));
            assert!(std::path::Path::new(dll) == psrl.join("Microsoft.PowerShell.PSReadLine2.dll"));
        }
    }

    // pwsh 7 kendi PSReadLine'iyla geliyor: ona ikisi de verilmiyor.
    let (_, env) = integrate(ShellKind::Pwsh, &mut Vec::new(), &dir);
    assert!(env_get(&env, "PSModulePath").is_none());
    assert!(env_get(&env, PSREADLINE_DLL_ENV).is_none());
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn powershell_afisi_susturuluyor() {
    // "Windows PowerShell / Copyright (C) Microsoft ..." her sekmenin basinda
    // dort satir yer kapliyordu; kullaniciya soyledigi bir sey yok.
    let dir = fixture_dir("ps-nologo");
    let mut args: Vec<String> = Vec::new();
    let (ok, _) = integrate(ShellKind::PowerShell, &mut args, &dir);
    assert!(ok);
    assert!(
        args.iter().any(|a| a.eq_ignore_ascii_case("-nologo")),
        "afis susturulmamis: {args:?}"
    );
    // -Command'dan ONCE gelmeli: ondan sonraki her sey komut metnine katilir.
    let nologo = args.iter().position(|a| a.eq_ignore_ascii_case("-nologo")).unwrap();
    let command = args.iter().position(|a| a == "-Command").unwrap();
    assert!(nologo < command, "-NoLogo, -Command'dan sonra: {args:?}");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn cmd_argumanlari() {
    let dir = fixture_dir("cmd");
    let mut args = Vec::new();
    let (ok, _) = integrate(ShellKind::Cmd, &mut args, &dir);
    assert!(ok);
    assert_eq!(args[0], "/K");
    assert!(args[1].ends_with("nterminal.cmd"));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn bash_login_argumani_kaldirilir() {
    let dir = fixture_dir("bash");
    // Profilin varsayilani `--login -i` (Git Bash) ya da `-l` (mac).
    //
    // --login CIKARILMAK ZORUNDA: bash `--init-file`i yalnizca login OLMAYAN
    // etkilesimli kabukta okuyor. Birakilsaydi betik hic yuklenmez ve
    // entegrasyon sessizce olurdu - komut gecmisi bos kalirdi.
    let mut args = vec!["--login".to_string(), "-i".to_string()];
    let (ok, _) = integrate(ShellKind::Bash, &mut args, &dir);
    assert!(ok);

    assert!(!args.contains(&"--login".to_string()), "--login kaldirilmali");
    assert!(!args.contains(&"-l".to_string()), "-l de kaldirilmali");
    // BASTA olmali: bash uzun secenegi kisadan sonra gorunce ("-i --init-file")
    // "--: invalid option" deyip cikiyor, Git Bash sekmesi hic acilmiyordu.
    assert_eq!(args[0], "--init-file");
    assert!(args[1].starts_with("/"), "betik yolu POSIX bicimde olmali");
    assert_eq!(args.iter().filter(|a| *a == "-i").count(), 1, "-i tekrarlanmamali");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn bash_kisa_login_argumani_da_kaldirilir() {
    // mac profilinin varsayilani `-l` (uzun bicim degil).
    let dir = fixture_dir("bash-l");
    let mut args = vec!["-l".to_string()];
    let (ok, _) = integrate(ShellKind::Bash, &mut args, &dir);
    assert!(ok);
    assert!(!args.contains(&"-l".to_string()), "-l kaldirilmali");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
#[cfg(windows)]
fn bash_yolu_windowsta_msys_bicimine_cevrilir() {
    let dir = fixture_dir("bash-msys");
    let mut args = Vec::new();
    let (ok, _) = integrate(ShellKind::Bash, &mut args, &dir);
    assert!(ok);
    let pos = args.iter().position(|a| a == "--init-file").unwrap();
    // Git Bash `C:\...` anlamiyor; `/c/...` bekliyor.
    assert!(
        args[pos + 1].starts_with('/') && !args[pos + 1].contains('\\'),
        "MSYS bicimi bekleniyordu: {}",
        args[pos + 1]
    );
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
#[cfg(windows)]
fn wsl_argumanlari() {
    let dir = fixture_dir("wsl");
    let mut args = vec!["-d".to_string(), "Ubuntu".to_string()];
    let (ok, _) = integrate(ShellKind::Wsl, &mut args, &dir);
    assert!(ok);

    let sep = args.iter().position(|a| a == "--").expect("-- ayirici yok");
    assert_eq!(args[sep + 1], "bash");
    assert_eq!(args[sep + 2], "--init-file");
    assert!(args[sep + 3].starts_with("/mnt/"), "WSL yolu bekleniyordu: {}", args[sep + 3]);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn ozel_profil_entegrasyon_almaz() {
    let dir = fixture_dir("custom");
    let mut args = Vec::new();
    // Custom: hangi kabuk oldugunu bilmiyoruz, betik yuklemek riskli.
    let (ok, env) = integrate(ShellKind::Custom, &mut args, &dir);
    assert!(!ok);
    assert!(args.is_empty());
    assert!(env.is_empty());
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn fish_entegrasyon_almaz() {
    let dir = fixture_dir("fish");
    let mut args = Vec::new();
    // fish bash/zsh soz dizimini paylasmiyor. Entegrasyonu "acik" saymak
    // kullaniciya calisiyor izlenimi verirdi ama gecmis, oneri ve cikis kodu
    // hic gelmezdi - sessiz bir yarim durum.
    let (ok, env) = integrate(ShellKind::Fish, &mut args, &dir);
    assert!(!ok, "fish icin entegrasyon bildirilmemeli");
    assert!(args.is_empty(), "yarim arguman birakilmamali");
    assert!(env.is_empty());
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn fish_desteklenmiyor_olarak_isaretli() {
    // apply_integration'a hic gelmemesi gerekiyor; iki yer de ayni seyi
    // soylemeli.
    assert!(!ShellKind::Fish.supports_integration());
    assert!(!ShellKind::Custom.supports_integration());
    assert!(ShellKind::Zsh.supports_integration());
    assert!(ShellKind::Bash.supports_integration());
}

#[test]
fn betik_yoksa_entegrasyon_kapali_kalir() {
    let bos = std::env::temp_dir().join(format!("nterminal-bos-{}", std::process::id()));
    std::fs::create_dir_all(&bos).unwrap();
    let mut args = Vec::new();
    // Betik dosyasi yok: sessizce entegrasyonsuz devam edilmeli, hata degil.
    let (ok, _) = integrate(ShellKind::Pwsh, &mut args, &bos);
    assert!(!ok);
    assert!(args.is_empty(), "yarim arguman birakilmamali");
    let _ = std::fs::remove_dir_all(bos);
}

// ------------------------------------------------------------------- zsh

#[test]
fn zsh_zdotdir_ile_yukleniyor() {
    let dir = fixture_dir("zsh");
    let mut args = vec!["-l".to_string()];
    let (ok, env) = integrate(ShellKind::Zsh, &mut args, &dir);
    assert!(ok);

    // zsh'in `--init-file` karsiligi YOK: yukleme yalnizca ZDOTDIR ile
    // olabiliyor. Arguman eklenmemeli - eklenirse zsh onu dosya adi sanip
    // etkilesimli kabuk yerine betik kosturur.
    assert_eq!(args, vec!["-l".to_string()], "argumanlar degismemeli");

    let zdotdir = env_get(&env, "ZDOTDIR").expect("ZDOTDIR yazilmamis");
    assert!(
        zdotdir.ends_with("zdotdir"),
        "ZDOTDIR kopru klasorunu gostermeli: {zdotdir}"
    );
    assert!(
        std::path::Path::new(zdotdir).join(".zshrc").is_file(),
        "ZDOTDIR icinde .zshrc olmali"
    );
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn zsh_login_argumani_korunuyor() {
    // bash'in tersine: zsh `-l` ile de ZDOTDIR'i okuyor, dolayisiyla login
    // kabugunu bozmak gerekmiyor. mac'te `-l` SART - PATH'i /etc/zprofile
    // icindeki path_helper kuruyor.
    let dir = fixture_dir("zsh-l");
    let mut args = vec!["-l".to_string()];
    let (ok, _) = integrate(ShellKind::Zsh, &mut args, &dir);
    assert!(ok);
    assert!(args.contains(&"-l".to_string()), "-l korunmali");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn zsh_kopru_yoksa_entegrasyon_kapali() {
    // nterminal.zsh var ama kopru dosyalari yok: ZDOTDIR'i yonlendirmek
    // kullanicinin TUM baslangic dosyalarini atlatirdi - PATH'i, alias'lari ve
    // temasi giderdi. Entegrasyonsuz devam etmek buna yegdir.
    let dir = std::env::temp_dir().join(format!("nterminal-zsh-bos-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("nterminal.zsh"), "# test").unwrap();
    let mut args = Vec::new();
    let (ok, env) = integrate(ShellKind::Zsh, &mut args, &dir);
    assert!(!ok, "kopru yoksa entegrasyon bildirilmemeli");
    assert!(env.is_empty(), "yarim ZDOTDIR birakilmamali");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn zsh_kullanici_zdotdiri_kopruye_gecirilir() {
    let dir = fixture_dir("zsh-user");
    let mut args = Vec::new();
    let mut env = Vec::new();
    let ok = apply_integration(
        ShellKind::Zsh,
        &mut args,
        &mut env,
        &dir,
        Some("/Users/ali/.config/zsh"),
        None,
    );
    assert!(ok);
    // Kopru dosyalari kullanicinin gercek dosyalarini bu degerle buluyor.
    // Gecirilmezse $HOME'a duser ve ozel bir ZDOTDIR kullanan kullanicinin
    // hicbir ayari yuklenmez.
    assert_eq!(
        env_get(&env, "NTERMINAL_ZDOTDIR"),
        Some("/Users/ali/.config/zsh")
    );
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn zsh_kendi_klasorunu_kullanici_zdotdiri_sanmiyor() {
    // Uygulama bir NTerminal sekmesinden baslatildiginda ZDOTDIR zaten bizim
    // kopruyu gosteriyor. Onu "kullanicinin ZDOTDIR'i" diye geri verirsek
    // kopru kendi kendini yuklemeye calisir ve kullanicinin hicbir dosyasi
    // okunmaz - sessiz ve teshisi zor.
    let dir = fixture_dir("zsh-self");
    let own = dir.join("zdotdir").to_string_lossy().to_string();
    let mut args = Vec::new();
    let mut env = Vec::new();
    let ok = apply_integration(ShellKind::Zsh, &mut args, &mut env, &dir, Some(&own), None);
    assert!(ok);
    assert_eq!(
        env_get(&env, "NTERMINAL_ZDOTDIR"),
        None,
        "kendi klasorumuz kullanici klasoru olarak gecirilmemeli"
    );
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn zsh_bos_kullanici_zdotdiri_yazilmiyor() {
    // Bos dize gecirilirse kopru `${NTERMINAL_ZDOTDIR:-$HOME}` ile $HOME'a
    // dusuyor; degiskeni bos yazmak yerine hic yazmamak ayni sonucu veriyor ve
    // ortami temiz tutuyor.
    let dir = fixture_dir("zsh-empty");
    let mut args = Vec::new();
    let mut env = Vec::new();
    assert!(apply_integration(ShellKind::Zsh, &mut args, &mut env, &dir, Some("   "), None));
    assert_eq!(env_get(&env, "NTERMINAL_ZDOTDIR"), None);
    let _ = std::fs::remove_dir_all(dir);
}

// ---------------------------------------------------------- oturum yasami
//
// Gercek bir kabukla ama Tauri olmadan: olaylar `EventSink` uzerinden bir
// kanala geliyor. Yalnizca Unix - senaryolar /bin/sh, sinyaller ve `ps`
// uzerine kurulu. ConPTY tarafinda ayni akis calisiyor ama zombi kavrami yok.

#[cfg(unix)]
mod oturum {
    use super::*;
    use std::sync::mpsc::{self, RecvTimeoutError};
    use std::time::{Duration, Instant};

    enum Olay {
        Veri(Vec<u8>),
        Cikis(Option<u32>),
    }

    #[derive(Clone)]
    struct Kanal(mpsc::Sender<Olay>);

    impl EventSink for Kanal {
        fn data(&self, bytes: &[u8]) -> bool {
            self.0.send(Olay::Veri(bytes.to_vec())).is_ok()
        }
        fn exit(&self, code: Option<u32>) {
            let _ = self.0.send(Olay::Cikis(code));
        }
    }

    /// `/bin/sh -c <betik>` baslatir; kabugun pid'ini ve olay kanalini verir.
    fn baslat(manager: &PtyManager, id: &str, betik: &str) -> (u32, mpsc::Receiver<Olay>) {
        let (tx, rx) = mpsc::channel();
        let mut cmd = CommandBuilder::new("/bin/sh");
        cmd.args(["-c", betik]);
        let size = PtySize { rows: 24, cols: 80, pixel_width: 0, pixel_height: 0 };
        let pid = manager
            .launch(id, cmd, size, Kanal(tx))
            .expect("kabuk baslatilamadi")
            .expect("pid yok");
        (pid, rx)
    }

    /// Etkilesimli (is denetimi olan) bash baslatip istemini bekler.
    ///
    /// Kullanicinin HOME'u ve gecmis dosyasiyla acilmiyor: etkilesimli bash
    /// cikarken gecmisi yaziyor.
    fn istemli_bash(
        manager: &PtyManager,
        id: &str,
        ev: &std::path::Path,
        ortam: &[(&str, &std::ffi::OsStr)],
    ) {
        std::fs::create_dir_all(ev).unwrap();
        let (tx, rx) = mpsc::channel();
        let mut cmd = CommandBuilder::new("/bin/bash");
        cmd.args(["--norc", "--noprofile", "-i"]);
        cmd.env("HOME", ev);
        cmd.env("HISTFILE", ev.join(".hist"));
        cmd.env("PS1", "ISTEM> ");
        for (ad, deger) in ortam {
            cmd.env(ad, deger);
        }
        let size = PtySize { rows: 24, cols: 80, pixel_width: 0, pixel_height: 0 };
        manager.launch(id, cmd, size, Kanal(tx)).expect("kabuk baslatilamadi");
        assert!(veri_bekle(&rx, "ISTEM> ", Duration::from_secs(10)), "istem gelmedi");
    }

    /// On plandaki program bu ada donusene ya da sure dolana kadar bekler; son
    /// gorulen hali verir. Kabugun catali ilk anda kendi adini tasiyor.
    fn program_bekle(manager: &PtyManager, id: &str, ad: &str, timeout: Duration) -> Foreground {
        let deadline = Instant::now() + timeout;
        loop {
            let son = manager.foreground(id).unwrap();
            if son.program.as_deref() == Some(ad) || Instant::now() >= deadline {
                return son;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    /// Cikis olayina ya da sureye kadar gelen her seyi toplar: birlesik veri
    /// ve (geldiyse) cikis kodu.
    fn topla(rx: &mpsc::Receiver<Olay>, timeout: Duration) -> (Vec<u8>, Option<Option<u32>>) {
        let deadline = Instant::now() + timeout;
        let mut veri = Vec::new();
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(remaining) {
                Ok(Olay::Veri(b)) => veri.extend_from_slice(&b),
                Ok(Olay::Cikis(code)) => return (veri, Some(code)),
                Err(RecvTimeoutError::Timeout) | Err(RecvTimeoutError::Disconnected) => {
                    return (veri, None)
                }
            }
        }
    }

    /// Metin veri olaylarinda gorunene kadar bekler.
    fn veri_bekle(rx: &mpsc::Receiver<Olay>, needle: &str, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        let mut veri = String::new();
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(remaining) {
                Ok(Olay::Veri(b)) => {
                    veri.push_str(&String::from_utf8_lossy(&b));
                    if veri.contains(needle) {
                        return true;
                    }
                }
                Ok(Olay::Cikis(_)) => return false,
                Err(_) => return false,
            }
        }
    }

    /// Surecin `ps` durumu. None: surec tabloda yok, yani toplanmis.
    /// Some("Z"): olmus ama `wait()` edilmemis - zombi.
    fn surec_durumu(pid: u32) -> Option<String> {
        let out = std::process::Command::new("ps")
            .args(["-o", "stat=", "-p", &pid.to_string()])
            .output()
            .expect("ps calistirilamadi");
        let durum = String::from_utf8_lossy(&out.stdout).trim().to_string();
        (!durum.is_empty()).then_some(durum)
    }

    /// Surec tablodan silinene kadar bekler; son gorulen durumu doner.
    fn toplanmayi_bekle(pid: u32, timeout: Duration) -> Option<String> {
        let deadline = Instant::now() + timeout;
        let mut durum = surec_durumu(pid);
        while durum.is_some() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(25));
            durum = surec_durumu(pid);
        }
        durum
    }

    /// Slave ucunu kabuktan sonra da acik tutan torun: SIGHUP'i yok sayan bir
    /// `sleep`. Arka planda birakilmis bir sunucunun ya da `nohup`lu bir
    /// komutun sekme kapatildiktan sonra yaptigi sey tam olarak bu.
    ///
    /// Bu torunun okuyucuyu GERCEKTEN bloklamasi PLATFORMA BAGLI ve burada
    /// varsayilmiyor. Linux'ta master ucu, slave'i tutan son surec de
    /// kapanana kadar EOF vermiyor. macOS'ta veriyor: olculdu, bu moduldeki
    /// uc test toplam 40 ms'de bitiyor, yani EOF kabuk olur olmaz geliyor.
    /// Senaryo yine de anlamli - toplama artik EOF'a hic bakmadigi icin iki
    /// davranista da ayni sonucu vermeli, testler ikisini de kapsiyor.
    const TORUN: &str = "(trap '' HUP; exec sleep 10) &";

    #[test]
    fn oldurulen_kabuk_zombi_kalmiyor() {
        // OLCULEN HATA: calisan uygulamanin altinda, saatler once kapatilmis
        // iki sekmeye ait iki `<defunct>` zsh (ps: STAT=Z). Kabuk SIGHUP ile
        // olmus ama `wait()` edilmemis.
        //
        // ZINCIR: `wait()` yalnizca yayincidaydi ve yayinci oraya ancak
        // okuyucu EOF gorunce geliyordu. Yani toplama, kabugun OLMESINE degil
        // PTY okuyucusunun kapanmasina bagliydi; ikisi ayni sey degil ve
        // okuyucunun EOF gormedigi her yol kabugu zombi birakiyordu.
        //
        // Linux'ta bilinen bir yol var: master ucu, slave'i tutan son surec
        // de kapanana kadar EOF vermiyor, yani kabugun arkada biraktigi bir
        // torun okumayi sonsuza kadar acik tutabiliyor. macOS'ta bu yol YOK
        // (bkz. `TORUN`), dolayisiyla gozlenen iki zombinin kok nedeni
        // kanitlanmis DEGIL. Duzeltme nedenden bagimsiz: her cocuk kosulsuz
        // bekleniyor. Bu test de sonuca bakiyor, mekanizmaya degil - torun 10
        // saniye yasiyor, kabuk 5 saniye icinde tablodan silinmeli.
        let manager = PtyManager::default();
        let (pid, rx) = baslat(&manager, "zombi", &format!("{TORUN} echo HAZIR; wait"));
        // Torun gercekten fork edilmis olmali, yoksa senaryo kurulmaz.
        assert!(veri_bekle(&rx, "HAZIR", Duration::from_secs(10)), "kabuk baslamadi");

        assert!(manager.kill("zombi"));

        let durum = toplanmayi_bekle(pid, Duration::from_secs(5));
        assert!(
            durum.is_none(),
            "kabuk (pid {pid}) toplanmamis, ps durumu: {durum:?} - zombi kaldi"
        );
        // Kapatilan oturumdan cikis olayi gelmemeli: arayuz dinleyicilerini
        // zaten kaldirdi; `spawn` ayni kimlikle yeniden baglaniyorsa yeni
        // oturumun dinleyicileri o kimlikte ve bu olay onu "sona erdi" sanirdi.
        let (_, cikis) = topla(&rx, Duration::from_millis(300));
        assert!(cikis.is_none(), "kapatilan oturum cikis olayi yolladi: {cikis:?}");
    }

    #[test]
    fn kapatilan_sekmenin_sighup_yok_sayan_torunu_da_oluyor() {
        // portable-pty `kill` yalnizca kabuga SIGHUP gonderiyor; `trap '' HUP`
        // ya da `nohup` ile korunan torun slave'i tutup okuyucu is parcasini
        // sonsuza kadar `read`de birakiyordu. Simdi SIGHUP ve bir saniye
        // sonra SIGKILL kabugun surec GRUBUNA gidiyor; torun da olmeli.
        let manager = PtyManager::default();
        let (_pid, rx) =
            baslat(&manager, "torun", "(trap '' HUP; exec sleep 30) & echo TORUN=$!; wait");
        let baslangic = Instant::now();
        let mut torun: Option<u32> = None;
        while torun.is_none() && baslangic.elapsed() < Duration::from_secs(10) {
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(Olay::Veri(v)) => {
                    let metin = String::from_utf8_lossy(&v);
                    if let Some(satir) = metin.lines().find(|l| l.starts_with("TORUN=")) {
                        torun = satir.trim_start_matches("TORUN=").trim().parse().ok();
                    }
                }
                Ok(Olay::Cikis(_)) => break,
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        let torun = torun.expect("torunun pid'i okunamadi");
        assert!(surec_durumu(torun).is_some(), "torun hic baslamadi");

        assert!(manager.kill("torun"));

        // SIGHUP yok sayiliyor; SIGKILL bir saniye sonra. Ustune pay.
        let durum = toplanmayi_bekle(torun, Duration::from_secs(5));
        assert!(
            durum.is_none() || durum.as_deref() == Some("Z"),
            "torun (pid {torun}) hala yasiyor: {durum:?}"
        );
    }

    #[test]
    fn bloklanan_yazma_oturum_tablosunu_kilitlemiyor() {
        // PTY master'a yazmak on plandaki program okumuyorsa bloklar. Eskiden
        // bu bekleme `sessions` kilidi TUTULURKEN oluyordu: `kill`, `alive`,
        // `resize` hepsi ayni kilidi istedigi icin pencere donuyor ve sekmeyi
        // kapatarak kurtulmak da mumkun olmuyordu. Burada bloklanan yazma,
        // yazma tutamacini baska bir is parcasinda tutarak taklit ediliyor;
        // tablo islemleri o sirada hemen donmeli.
        let manager = PtyManager::default();
        let (_pid, rx) = baslat(&manager, "yazma-kilidi", "echo HAZIR; sleep 30");
        assert!(veri_bekle(&rx, "HAZIR", Duration::from_secs(10)), "kabuk baslamadi");

        let writer = manager.writer("yazma-kilidi").expect("yazma tutamaci yok");
        let (tutuldu_tx, tutuldu_rx) = mpsc::channel::<()>();
        let (birak_tx, birak_rx) = mpsc::channel::<()>();
        let tutucu = std::thread::spawn(move || {
            let _kilit = writer.lock();
            tutuldu_tx.send(()).unwrap();
            let _ = birak_rx.recv_timeout(Duration::from_secs(10));
        });
        tutuldu_rx.recv_timeout(Duration::from_secs(5)).expect("kilit tutulmadi");

        let basla = Instant::now();
        assert!(manager.alive("yazma-kilidi"));
        assert_eq!(manager.list(), vec!["yazma-kilidi".to_string()]);
        assert!(manager.kill("yazma-kilidi"));
        let gecen = basla.elapsed();
        assert!(
            gecen < Duration::from_millis(500),
            "tablo islemleri bloklanan yazmayi bekledi: {gecen:?}"
        );

        let _ = birak_tx.send(());
        tutucu.join().unwrap();
    }

    #[test]
    fn cikis_olayi_okuyucu_eof_gormese_de_geliyor() {
        // Kabuk kendi kendine bitiyor ve arkada slave'i tutan bir torun
        // kaliyor. Okuyucunun EOF gorup gormedigi platforma bagli (bkz.
        // `TORUN`); cikis olayi ikisinde de gelmeli, cunku kabugun bitisini
        // artik `wait()` bildiriyor, okuyucu degil. EOF'un geciktigi
        // platformda eski akisla bu olay torun bitene kadar (burada 10 s,
        // gercekte belki hic) gelmiyor ve sekme "[oturum sona erdi]"
        // yazmadan asili kaliyordu.
        let manager = PtyManager::default();
        let (_, rx) = baslat(&manager, "eof-yok", &format!("{TORUN} exit 3"));
        let (_, cikis) = topla(&rx, Duration::from_secs(3));
        assert_eq!(cikis, Some(Some(3)), "cikis olayi 3 saniyede gelmedi ya da kod yanlis");
        assert!(!manager.alive("eof-yok"));
    }

    #[test]
    fn cikis_olayi_son_veriden_sonra_ve_kodla_geliyor() {
        // Arayuz cikis olayinda "[oturum sona erdi]" yaziyor; ondan sonra veri
        // gelirse mesaj ciktinin ortasinda kalir. Cikis kodu da kabugun
        // kendi kodu olmali - gecmis kaydi onu yaziyor.
        let manager = PtyManager::default();
        let (_, rx) = baslat(&manager, "sira", "echo merhaba; exit 7");
        let (veri, cikis) = topla(&rx, Duration::from_secs(5));
        assert_eq!(cikis, Some(Some(7)));
        assert!(
            String::from_utf8_lossy(&veri).contains("merhaba"),
            "cikti cikis olayindan once gelmedi: {:?}",
            String::from_utf8_lossy(&veri)
        );
        // Cikistan sonra veri yok.
        let (sonra, _) = topla(&rx, Duration::from_millis(200));
        assert!(sonra.is_empty(), "cikis olayindan sonra veri geldi: {sonra:?}");
        // Oturum kaydi kapatilana kadar duruyor (`alive` false), kapatmak onu
        // siliyor; ikinci kapatma "yoktu" diyor.
        assert!(!manager.alive("sira"));
        assert!(manager.list().contains(&"sira".to_string()));
        assert!(manager.kill("sira"));
        assert!(!manager.kill("sira"));
    }

    #[test]
    fn on_plandaki_program_ve_kip_okunuyor() {
        // Tam ekran cubugu (`KeyBar`) programin adini gosteriyor: `git pull`
        // birlestirme mesaji icin vim aciyor ve cubuk "vim" + cikis
        // dugmeleri diyor. Ad terminalin on plan grubundan (tcgetpgrp)
        // geliyor; is denetimi olan etkilesimli kabuk komutu kendi grubuna
        // koyuyor - gercek uygulamadaki kabuklar gibi.
        let ev = std::env::temp_dir().join(format!("nterminal-onplan-{}", std::process::id()));
        let manager = PtyManager::default();
        istemli_bash(&manager, "onplan", &ev, &[]);

        // Istemde on planda kabugun kendisi var: program yok, readline
        // tuslari tek tek okuyor.
        let istem = manager.foreground("onplan").unwrap();
        assert_eq!(istem.program, None, "istemde program olmamali: {istem:?}");
        assert_eq!(istem.reads_keys, Some(true), "istemde kip: {istem:?}");

        manager.write("onplan", b"sleep 30\r").unwrap();
        let son = program_bekle(&manager, "onplan", "sleep", Duration::from_secs(5));
        assert_eq!(son.program.as_deref(), Some("sleep"), "on plandaki program: {son:?}");
        // `sleep` girdi okumuyor: terminal kabugun biraktigi satir kipinde.
        assert_eq!(son.reads_keys, Some(false));
        assert_eq!(son.echo, Some(true));

        manager.kill("onplan");
        let _ = std::fs::remove_dir_all(&ev);
    }

    #[cfg(target_os = "macos")]
    const BEKLEYEN: &str = "NTERMINAL_TEST_BEKLEYEN";

    /// Ayri surecte kosan "claude": on planda duruyor, baska bir sey yapmiyor.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "alt surec: `surum_adli_programin_yazilan_adi_gorunuyor` kendini bu adla calistiriyor"]
    fn yardimci_bekleyen() {
        if std::env::var_os(BEKLEYEN).is_some() {
            std::thread::sleep(Duration::from_secs(30));
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn surum_adli_programin_yazilan_adi_gorunuyor() {
        // BILDIRILEN HATA: tus cubugunda "claude" yerine "2.1.291" yaziyordu.
        // Claude Code `~/.local/bin/claude` -> `.../versions/2.1.291` diye
        // kuruluyor ve macOS surecin adi olarak calisan DOSYANINKINI veriyor
        // (Linux cagrilan adi). Ayni duzen bu test ikilisinin kopyasiyla
        // kuruluyor; PATH yalnizca gecici klasor, makinedeki gercek `claude`
        // calisamaz.
        let ev = std::env::temp_dir().join(format!("nterminal-surum-{}", std::process::id()));
        std::fs::create_dir_all(&ev).unwrap();
        let dosya = ev.join("2.1.291");
        std::fs::copy(std::env::current_exe().unwrap(), &dosya).unwrap();
        std::os::unix::fs::symlink(&dosya, ev.join("claude")).unwrap();

        let manager = PtyManager::default();
        istemli_bash(&manager, "surum", &ev, &[("PATH", ev.as_os_str()), (BEKLEYEN, "1".as_ref())]);
        manager
            .write("surum", b"claude --ignored --exact pty::tests::oturum::yardimci_bekleyen\r")
            .unwrap();
        let son = program_bekle(&manager, "surum", "claude", Duration::from_secs(10));
        assert_eq!(son.program.as_deref(), Some("claude"), "cubuktaki ad: {son:?}");

        manager.kill("surum");
        let _ = std::fs::remove_dir_all(&ev);
    }

    /// `pty_write_key`in yaptigi: tutamac varsa yaz, yoksa hic dokunma.
    fn tus_yaz(manager: &PtyManager, id: &str, tus: &[u8]) -> bool {
        match manager.key_writer(id).expect("oturum yok") {
            Some(writer) => {
                write_to(&writer, tus).expect("yazilamadi");
                true
            }
            None => false,
        }
    }

    #[test]
    fn yon_tusu_satir_okuyan_programa_gitmiyor() {
        // BILDIRILEN HATA: komut calisirken bos kutuda basilan yukari ok
        // (`ESC [ A`) okunmadan kuyrukta kaliyor, komut bitince kabuk onu kendi
        // gecmis tusu sayip son komutu gizli satirina yaziyordu; kutudan gelen
        // sonraki komut onun arkasina eklendi (`sleep 1.5echo onceki`).
        //
        // `read` satir okuyor (kanonik kip). Ok ona gitmemeli; ardindan
        // yazilan satir, onune cop eklenmeden okunmali. Eskiden program
        // `ESC [ A abc` aliyordu.
        let manager = PtyManager::default();
        let (_pid, rx) =
            baslat(&manager, "satir", "echo HAZIR; IFS= read -r satir; echo \"OKUNDU[$satir]\"");
        assert!(veri_bekle(&rx, "HAZIR", Duration::from_secs(10)), "kabuk baslamadi");

        assert!(!tus_yaz(&manager, "satir", b"\x1b[A"), "ok satir okuyan programa yazildi");
        manager.write("satir", b"abc\r").expect("satir yazilamadi");
        assert!(
            veri_bekle(&rx, "OKUNDU[abc]", Duration::from_secs(5)),
            "satir temiz okunmadi"
        );
        manager.kill("satir");
    }

    #[test]
    fn yon_tusu_tus_okuyan_programa_gidiyor() {
        // Secim listesi, REPL, ssh terminali kanonik olmayan kipe aliyor ve
        // tusu o an bekliyor (`ng new`in stil listesi). Duzeltme bunlari
        // bozmamali: ok programa aynen ulasmali.
        //
        // `tr`: BSD `od` baytlari iki bosluk arayla yaziyor (`1b  5b  41`),
        // GNU tek boslukla; bosluklari atinca iki platformda ayni metin.
        let manager = PtyManager::default();
        let (_pid, rx) = baslat(
            &manager,
            "ham",
            "stty -icanon -echo min 1; echo HAZIR; \
             dd bs=1 count=3 2>/dev/null | od -An -tx1 | tr -d ' \\n'; echo",
        );
        assert!(veri_bekle(&rx, "HAZIR", Duration::from_secs(10)), "kabuk baslamadi");

        assert!(tus_yaz(&manager, "ham", b"\x1b[A"), "ok tus okuyan programa yazilmadi");
        assert!(
            veri_bekle(&rx, "1b5b41", Duration::from_secs(5)),
            "program oku almadi"
        );
        manager.kill("ham");
    }
}

// ------------------------------------------- Windows: kapanista torun sunucu
//
// BILDIRILEN HATA: "uygulamadan cikinca acik portlar kapanmiyor". Sekmede
// calisan sunucu (`ng serve`, `dotnet run`) kabugun cocugu, yani uygulamanin
// TORUNU; `kill()` ise yalnizca kabugu sonlandiriyor (TerminateProcess). Bu
// testler torunun da gittigini, portun GERCEKTEN bosaldigini olcuyor.
//
// Olculen sonuc: iki yol da saglam - ConPTY kapaninca ona bagli butun
// surecler sonlaniyor. Hatanin sebebi baska yerdeydi: arka plana gizlenen
// ornek yasarken uygulamayi yeniden acmak IKINCI bir ornek baslatiyordu (bkz.
// instance.rs). Testler, oturum kurma bicimi degisirse (is nesnesi, baska
// baslatma bayraklari) bu davranisin sessizce kaybolmamasi icin duruyor.

#[cfg(windows)]
mod kapanis {
    use super::*;
    // `encode` Engine trait'inden geliyor; pty.rs artik base64 kullanmadigi
    // icin (cikti ham baytla IPC kanalinda) `super::*` onu getirmiyor.
    use base64::Engine;
    use std::io::{BufRead, BufReader};
    use std::net::{SocketAddr, TcpStream};
    use std::process::{Command, Stdio};
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    #[derive(Clone)]
    struct Kanal(mpsc::Sender<Vec<u8>>);

    impl EventSink for Kanal {
        fn data(&self, bytes: &[u8]) -> bool {
            self.0.send(bytes.to_vec()).is_ok()
        }
        fn exit(&self, _code: Option<u32>) {}
    }

    fn powershell() -> String {
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        format!("{root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe")
    }

    /// `PORT=<n>;PID=<n>;...;SON` satirindan port ve pid.
    ///
    /// Ayirici bosluk DEGIL: ConPTY bosluk dizilerini imlec ilerletmeye
    /// (`ESC[<n>C`) cevirebiliyor, `;` oldugu gibi geliyor.
    fn ayikla(metin: &str) -> Option<(u16, u32)> {
        let satir = &metin[metin.find("PORT=")?..];
        let satir = &satir[..satir.find(";SON")?];
        let mut port = None;
        let mut pid = None;
        for parca in satir.split(';') {
            if let Some(v) = parca.strip_prefix("PORT=") {
                port = v.parse().ok();
            } else if let Some(v) = parca.strip_prefix("PID=") {
                pid = v.parse().ok();
            }
        }
        Some((port?, pid?))
    }

    /// Sekmede on planda calisan bir sunucu (`ng serve` gibi): kabuk
    /// PowerShell, sunucu onun cocugu - yani uygulamanin TORUNU. Loopback'te
    /// bos bir port dinliyor ve portunu ekrana yaziyor.
    fn sunucu_baslat(manager: &PtyManager, id: &str) -> (u16, u32) {
        let torun = "$l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0); $l.Start(); \
                     Write-Output ('PORT=' + $l.LocalEndpoint.Port + ';PID=' + $PID + ';SON'); \
                     Start-Sleep 120";
        let utf16: Vec<u8> = torun.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let b64 = base64::engine::general_purpose::STANDARD.encode(utf16);
        let mut cmd = CommandBuilder::new(powershell());
        cmd.args([
            "-NoLogo",
            "-NoProfile",
            "-Command",
            &format!("& '{}' -NoProfile -EncodedCommand {b64}", powershell()),
        ]);
        let (tx, rx) = mpsc::channel();
        let size = PtySize { rows: 24, cols: 200, pixel_width: 0, pixel_height: 0 };
        manager.launch(id, cmd, size, Kanal(tx)).expect("kabuk baslatilamadi");

        let deadline = Instant::now() + Duration::from_secs(30);
        let mut metin = String::new();
        let mut yanitlandi = false;
        while Instant::now() < deadline {
            if let Ok(parca) = rx.recv_timeout(Duration::from_millis(200)) {
                metin.push_str(&String::from_utf8_lossy(&parca));
                // ConPTY acilista imlec konumunu soruyor (`ESC[6n`) ve yanit
                // gelene kadar hicbir sey cizmiyor; uygulamada xterm.js yanitliyor.
                if !yanitlandi && metin.contains("\u{1b}[6n") {
                    manager.write(id, b"\x1b[1;1R").expect("imlec yaniti yazilamadi");
                    yanitlandi = true;
                }
                if let Some(bulunan) = ayikla(&metin) {
                    return bulunan;
                }
            }
        }
        panic!("sunucu 30 saniyede baslamadi, cikti: {metin:?}");
    }

    fn port_acik(port: u16) -> bool {
        TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(500))
            .is_ok()
    }

    fn kapanmasini_bekle(port: u16, sure: Duration) -> bool {
        let deadline = Instant::now() + sure;
        while Instant::now() < deadline {
            if !port_acik(port) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        !port_acik(port)
    }

    fn surec_var(pid: u32) -> bool {
        let out = Command::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"])
            .output()
            .expect("tasklist calistirilamadi");
        String::from_utf8_lossy(&out.stdout).contains(&format!("\"{pid}\""))
    }

    /// Test dusse bile arkada sunucu birakmasin.
    fn oldur(pid: u32) {
        let _ = Command::new("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"]).output();
    }

    #[test]
    fn sekme_kapaninca_torundeki_sunucu_portu_birakiyor() {
        // Sekme kapatma ve "Uygulamadan tamamen cik" kapatma dugmesi bu yoldan
        // geciyor (`Destroyed` -> `kill_all`).
        let manager = PtyManager::default();
        let (port, pid) = sunucu_baslat(&manager, "sunucu");
        assert!(port_acik(port), "sunucu {port} portunu dinlemiyor");

        assert!(manager.kill("sunucu"));

        let kapandi = kapanmasini_bekle(port, Duration::from_secs(10));
        let yasiyor = surec_var(pid);
        oldur(pid);
        assert!(
            kapandi,
            "sekme kapatildi ama {port} portu 10 saniye sonra hala acik (torun pid {pid}, yasiyor: {yasiyor})"
        );
    }

    const YARDIMCI: &str = "NTERMINAL_TEST_KAPANIS_YARDIMCI";

    /// Ayri surecte kosan "uygulama": sunucuyu baslatip portunu yaziyor ve
    /// oturumlari KAPATMADAN cikiyor. Simgedeki "Cikis" tam olarak bunu
    /// yapiyor: Tauri cikista pencereleri yikmiyor, `kill_all` hic
    /// cagrilmiyor ve surec bitiyor (bkz. tray.rs).
    #[test]
    #[ignore = "alt surec: `uygulama_cikinca_torundeki_sunucu_portu_birakiyor` kendini bu adla calistiriyor"]
    fn yardimci_uygulama() {
        if std::env::var_os(YARDIMCI).is_none() {
            return;
        }
        let manager = PtyManager::default();
        let (port, pid) = sunucu_baslat(&manager, "sunucu");
        let kabuk = manager.pid("sunucu").unwrap_or(0);
        println!("PORT={port};PID={pid};KABUK={kabuk};SON");
        let _ = std::io::stdout().flush();
        std::process::exit(0);
    }

    #[test]
    fn uygulama_cikinca_torundeki_sunucu_portu_birakiyor() {
        let exe = std::env::current_exe().expect("test ikilisi bulunamadi");
        let mut alt = Command::new(exe)
            .args([
                "--exact",
                "pty::tests::kapanis::yardimci_uygulama",
                "--ignored",
                "--nocapture",
                "--test-threads=1",
            ])
            .env(YARDIMCI, "1")
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("alt surec baslatilamadi");
        let stdout = alt.stdout.take().expect("alt surecin ciktisi yok");
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            for satir in BufReader::new(stdout).lines().map_while(Result::ok) {
                if tx.send(satir).is_err() {
                    break;
                }
            }
        });
        let (port, pid, kabuk) = loop {
            match rx.recv_timeout(Duration::from_secs(40)) {
                Ok(satir) => {
                    if let Some((port, pid)) = ayikla(&satir) {
                        break (port, pid, satir);
                    }
                }
                Err(_) => {
                    let _ = alt.kill();
                    panic!("alt surec 40 saniyede portu bildirmedi");
                }
            }
        };
        let durum = alt.wait().expect("alt surec beklenemedi");
        assert!(durum.success(), "alt surec basarisiz: {durum:?}");

        let kapandi = kapanmasini_bekle(port, Duration::from_secs(10));
        let yasiyor = surec_var(pid);
        oldur(pid);
        assert!(
            kapandi,
            "uygulama cikti ama {port} portu 10 saniye sonra hala acik (torun pid {pid}, yasiyor: {yasiyor}; {kabuk})"
        );
    }
}


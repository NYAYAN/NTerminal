//! Simgeler yalnizca kurulum degisince yeniden okutuluyor.
//!
//! Gezginin bildirimle ne yaptigi burada sinanamiyor (gorev cubugu dugmesinin
//! resmi gerekiyor); olculen taskbar_icon.rs'nin basinda.

use super::*;
use std::cell::Cell;
use std::path::PathBuf;
use std::time::{Instant, SystemTime};

struct Install {
    dir: PathBuf,
    exe: PathBuf,
    sent: Cell<u32>,
}

impl Install {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("nterm-simge-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let install = Install { exe: dir.join("nterminal.exe"), dir, sent: Cell::new(0) };
        install.write("nterminal.exe", "bir", 1_000);
        install.write("uninstall.exe", "kaldirici", 1_000);
        install
    }

    /// Dosyayi verilen saniyede yazilmis gibi birakir.
    fn write(&self, name: &str, content: &str, second: u64) {
        let path = self.dir.join(name);
        std::fs::write(&path, content).unwrap();
        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(second)).unwrap();
    }

    /// Uygulamayi acar; simgeler kacinci kez okutuldu.
    fn open(&self) -> u32 {
        refresh(&self.dir, &self.exe, || self.sent.set(self.sent.get() + 1));
        self.sent.get()
    }
}

impl Drop for Install {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn simgeler_kurulumdan_sonraki_ilk_acilista_bir_kez_okutuluyor() {
    let install = Install::new();
    assert_eq!(install.open(), 1, "ilk acilista okutulmadi");
    assert_eq!(install.open(), 1, "degisiklik yokken masaustu yeniden tazelendi");

    install.write("nterminal.exe", "iki", 2_000);
    assert_eq!(install.open(), 2, "guncellemeden sonra okutulmadi");
    assert_eq!(install.open(), 2);
}

#[test]
fn ayni_surumu_yeniden_kurmak_da_sayiliyor() {
    // NSIS exe'ye derlendigi ani veriyor: yeniden kurulan ayni surumun exe'si
    // ayirt edilemiyor, kaldirici her kurulumda yeniden yaziliyor.
    let install = Install::new();
    install.open();
    install.write("nterminal.exe", "bir", 1_000);
    install.write("uninstall.exe", "kaldirici", 2_000);
    assert_eq!(install.open(), 2);
}

#[test]
fn kaldiricisi_olmayan_kurulum_da_calisiyor() {
    // MSI kaldirici koymuyor.
    let install = Install::new();
    std::fs::remove_file(install.dir.join("uninstall.exe")).unwrap();
    assert_eq!(install.open(), 1);
    assert_eq!(install.open(), 1);
}

#[test]
fn yanit_vermeyen_gezgin_acilisi_kilitlemiyor() {
    let started = Instant::now();
    within(Duration::from_millis(50), || std::thread::sleep(Duration::from_secs(5)));
    assert!(started.elapsed() < Duration::from_secs(3), "sinir islemedi: {:?}", started.elapsed());

    // Yanit gelince sinir beklenmiyor.
    let started = Instant::now();
    within(Duration::from_secs(60), || {});
    assert!(started.elapsed() < Duration::from_secs(30));
}

/// Elle deneme icin: gercek bildirimi gonderir, gezgin butun simgeleri tazeler.
#[test]
#[ignore = "masaustundeki simgeleri tazeletiyor"]
fn gercek_bildirim() {
    within(LIMIT, notify_shell);
}

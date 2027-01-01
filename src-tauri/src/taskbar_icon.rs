//! Guncellemeden sonraki ilk acilista gorev cubugunun simgesi.
//!
//! BILDIRILEN (0.4.35): "son surumu kurdum taskbarda iconu gorunmuyor". Dugme
//! duruyor, resmi bos bir sayfa; uygulamayi yeniden acmak da duzeltmiyor.
//!
//! KOK NEDEN: gorev cubugu simgeyi Baslat menusu kisayolundan, o da exe'den
//! aliyor ve gezgin sonucu onbellekte tutuyor. Kurulum programi exe'yi silip
//! yeniden yaziyor; gezgin simgeleri tam o arada tazelerse bos sayfayi
//! onbellege aliyor ve exe geri gelse de ona bir daha bakmiyor.
//!
//! OLCULDU (Windows 11 26200, yan yana alti deneme programi): bos sayfa program
//! yeniden acilinca da kaliyor. Yalnizca exe'yi, klasorunu ya da kisayolu
//! bildirmek (`SHCNE_UPDATEITEM`, `SHCNE_CREATE`, `SHCNE_UPDATEDIR`,
//! `SHCNE_UPDATEIMAGE`) hicbirini duzeltmiyor; `SHCNE_ASSOCCHANGED` altisini da
//! duzeltiyor, ama yalnizca ondan SONRA acilan dugmede: var olan dugme resmini
//! degistirmiyor. O yuzden pencere kurulmadan once gonderiliyor.
//!
//! Her acilista degil: bildirim masaustundeki butun simgeleri tazeletiyor ve
//! acilisi 0,15 sn bekletiyor. Exe degismediyse onbellek de bayat degil.

use std::path::Path;
use std::time::{Duration, UNIX_EPOCH};

/// En son hangi kurulumla acildigimiz; veri klasorunde.
const FILE: &str = "taskbar-icon.txt";

/// Gezgin yanit vermezse acilis bu kadar bekliyor.
const LIMIT: Duration = Duration::from_secs(2);

/// Kurulum degistiyse gezgine simgeleri yeniden okutur. `run`da, pencere
/// kurulmadan once bir kez.
pub fn refresh_after_update(root: &Path) {
    // Gelistirme ornegi her derlemede degisiyor ve kendi kisayolu yok.
    if cfg!(debug_assertions) {
        return;
    }
    if let Ok(exe) = std::env::current_exe() {
        refresh(root, &exe, || within(LIMIT, notify_shell));
    }
}

fn refresh(root: &Path, exe: &Path, notify: impl FnOnce()) {
    let file = root.join(FILE);
    let now = installation(exe);
    if std::fs::read_to_string(&file).is_ok_and(|last| last == now) {
        return;
    }
    notify();
    if let Err(err) = std::fs::write(&file, now) {
        eprintln!("[nterminal] simge kaydi yazilamadi: {err}");
    }
}

/// Kurulumun izi: exe ile kaldiricinin yazilma ani ve boyu.
///
/// Exe tek basina yetmiyor: NSIS ona derlendigi ani veriyor, ayni surum yeniden
/// kurulunca degismiyor. Kaldiriciyi her kurulum kendisi yaziyor.
fn installation(exe: &Path) -> String {
    [exe.to_path_buf(), exe.with_file_name("uninstall.exe")]
        .iter()
        .map(|path| {
            let meta = std::fs::metadata(path).ok();
            let written = meta.as_ref().and_then(|m| m.modified().ok()?.duration_since(UNIX_EPOCH).ok());
            format!("{} {} {}\n", path.display(), meta.map_or(0, |m| m.len()), written.map_or(0, |t| t.as_millis()))
        })
        .collect()
}

/// `work`u ayri is parcaciginda kosar, en cok `limit` kadar bekler.
fn within(limit: Duration, work: impl FnOnce() + Send + 'static) {
    let (done, wait) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        work();
        let _ = done.send(());
    });
    let _ = wait.recv_timeout(limit);
}

fn notify_shell() {
    const SHCNE_ASSOCCHANGED: i32 = 0x0800_0000;
    /// `SHCNF_IDLIST` (0) ile: gezgin bildirimi alana kadar donmuyor.
    const SHCNF_FLUSH: u32 = 0x1000;
    // SAFETY: bu olay iki isaretciyi de kullanmiyor, bos olmalari gerekiyor.
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_FLUSH, std::ptr::null(), std::ptr::null()) };
}

#[link(name = "shell32")]
unsafe extern "system" {
    fn SHChangeNotify(event: i32, flags: u32, item1: *const core::ffi::c_void, item2: *const core::ffi::c_void);
}

#[cfg(test)]
#[path = "taskbar_icon_tests.rs"]
mod tests;

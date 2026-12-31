//! Isletim sistemi bildirimi ve ona tiklama.
//!
//! `tauri-plugin-notification` kullanilmiyor: masaustunde bildirimi gosteriyor
//! ama tiklamayi bildirmiyor, istenen ise tiklayinca sekmeye gitmek. Iki
//! platformda da isletim sisteminin kendi arayuzu var; ikisinin crate'i de
//! Tauri'nin derleme grafiginde zaten bulunuyordu.
//!
//! Her hedefin (sekme ya da is) tek bildirimi var: yenisi eskisinin yerine
//! geciyor.

use tauri::{AppHandle, Emitter};

/// Bildirime tiklandi; yuk bildirimin hedefi. Arayuzdeki karsiligi
/// `NOTIFY_CLICK_EVENT` (`ipc.ts`).
pub const CLICK_EVENT: &str = "notify:click";

pub struct Notice {
    /// Tiklaninca acilacak: sekmenin kimligi ya da `job:<is>`.
    pub target: String,
    pub title: String,
    /// Basligin altindaki satirlar; Windows en cok ikisini gosteriyor.
    pub lines: Vec<String>,
}

/// Bildirimi gosterir. Kullanici bildirimleri kapattiysa isletim sistemi
/// sessizce yutuyor; o hata degil.
pub fn show(app: &AppHandle, notice: &Notice) -> anyhow::Result<()> {
    platform::show(app, notice)
}

/// Tiklamalari dinlemeye baslar. Acilista: onceki calismadan kalan bildirimler
/// de dogru yeri aciyor, sekmelerin ve islerin kimlikleri diskte kalici.
pub fn setup(app: &AppHandle) {
    platform::setup(app);
}

/// Pencere gizli, simge durumunda ya da arkada olabilir: once o gelsin.
#[cfg(any(windows, target_os = "macos"))]
fn clicked(app: &AppHandle, target: &str) {
    crate::tray::show_main(app);
    let _ = app.emit_to("main", CLICK_EVENT, target);
}

/// Metni bildirim XML'ine koyar. Denetim karakterleri XML 1.0'da yasak ve
/// BUTUN bildirimi dusuruyor; session adi dosyadan geldigi icin olabiliyor.
#[cfg(any(windows, test))]
fn xml(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            c if c.is_control() || matches!(c, '\u{FFFE}' | '\u{FFFF}') => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

#[cfg(any(windows, test))]
fn toast_xml(notice: &Notice) -> String {
    let texts: String = std::iter::once(&notice.title)
        .chain(&notice.lines)
        .map(|line| format!("<text>{}</text>", xml(line)))
        .collect();
    let launch = xml(&notice.target);
    format!("<toast launch=\"{launch}\"><visual><binding template=\"ToastGeneric\">{texts}</binding></visual></toast>")
}

#[cfg(windows)]
mod platform {
    use super::{clicked, toast_xml, Notice};
    use crate::{instance, AppState};
    use std::hash::{DefaultHasher, Hash, Hasher};
    use std::path::Path;
    use tauri::{AppHandle, Manager};
    use windows::core::{implement, w, IUnknown, Interface, Ref, BOOL, GUID, HSTRING, PCWSTR};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Win32::Foundation::CLASS_E_NOAGGREGATION;
    use windows::Win32::System::Com::{
        CoRegisterClassObject, IClassFactory, IClassFactory_Impl, CLSCTX_LOCAL_SERVER,
        REGCLS_MULTIPLEUSE,
    };
    use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
    use windows::Win32::UI::Notifications::{
        INotificationActivationCallback, INotificationActivationCallback_Impl,
        NOTIFICATION_USER_INPUT_DATA,
    };
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};

    /// Kurucularin Baslat menusu kisayoluna yazdigi kimlik (`bundle_id`).
    const APP_ID: &str = "com.nyayan.nterminal";
    const CLASS_ID: u128 = 0x6f0b8b52_4f0e_4d0b_9a63_2d1c7a5e9b40;
    const GROUP: &str = "claude";
    const ICON: &[u8] = include_bytes!("../icons/128x128.png");

    /// Bildirimin uygulama kimligi ve tiklamayi karsilayan COM sinifi.
    ///
    /// Kurulu uygulama kisayolunun kimligini kullaniyor. Tasinabilir kopya ve
    /// gelistirme ornegi kurulu uygulamayla AYNI ANDA calisabiliyor (bkz.
    /// instance.rs): kimlik ortak olsaydi tiklama oteki surece giderdi.
    fn identity(root: &Path, separate: bool) -> (String, GUID) {
        if !separate {
            return (APP_ID.to_string(), GUID::from_u128(CLASS_ID));
        }
        let key = instance::folder_hash(root);
        (format!("{APP_ID}.{key:016x}"), GUID::from_u128(CLASS_ID ^ u128::from(key)))
    }

    fn own_identity(app: &AppHandle) -> (String, GUID) {
        let state = app.state::<AppState>();
        identity(&state.paths.root, state.paths.portable || cfg!(debug_assertions))
    }

    /// Tiklamayi karsilayan sinifi kaydeder.
    ///
    /// OLCULDU (Windows 11 26200): bildirim nesnesinin `Activated` olayi
    /// yalnizca afis ekrandayken geliyor. Afis kaybolup Bildirim Merkezi'ne
    /// dusunce Windows tiklamayi ancak kayitli bir COM sinifina iletiyor.
    /// Kayit HKCU'da, yonetici gerekmiyor; kisayolu olmayan kopyayi da
    /// sisteme bu kayit tanitiyor.
    pub fn setup(app: &AppHandle) {
        if let Err(err) = register(app) {
            eprintln!("[nterminal] bildirim tiklamasi kaydedilemedi: {err}");
        }
    }

    fn register(app: &AppHandle) -> windows::core::Result<()> {
        let (id, class) = own_identity(app);
        let key = HSTRING::from(format!("Software\\Classes\\AppUserModelId\\{id}"));
        set_value(&key, w!("DisplayName"), "N-Terminal")?;
        set_value(&key, w!("CustomActivator"), &format!("{{{class:?}}}"))?;
        // Kayit varken Windows kisayolun simgesine bakmiyor, genel bir simge
        // gosteriyor (goruldu); dosya yolu istiyor.
        let icon = app.state::<AppState>().paths.root.join("notify-icon.png");
        if std::fs::read(&icon).is_ok_and(|old| old == ICON) || std::fs::write(&icon, ICON).is_ok() {
            set_value(&key, w!("IconUri"), &icon.to_string_lossy())?;
        }
        let factory: IClassFactory = Factory(app.clone()).into();
        // SAFETY: `setup` ana is parcaciginda, tao orada COM'u baslatmis
        // durumda. Kayit surec boyunca kaliyor; nesneyi COM tutuyor.
        unsafe { CoRegisterClassObject(&class, &factory, CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE)? };
        Ok(())
    }

    fn set_value(key: &HSTRING, name: PCWSTR, value: &str) -> windows::core::Result<()> {
        let data: Vec<u16> = value.encode_utf16().chain(Some(0)).collect();
        // SAFETY: `data` NUL ile bitiyor ve boyu bayt olarak veriliyor.
        unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                key,
                name,
                REG_SZ.0,
                Some(data.as_ptr().cast()),
                (data.len() * 2) as u32,
            )
        }
        .ok()
    }

    #[implement(IClassFactory)]
    struct Factory(AppHandle);

    impl IClassFactory_Impl for Factory_Impl {
        fn CreateInstance(
            &self,
            outer: Ref<IUnknown>,
            iid: *const GUID,
            object: *mut *mut core::ffi::c_void,
        ) -> windows::core::Result<()> {
            if !outer.is_null() {
                return Err(CLASS_E_NOAGGREGATION.into());
            }
            let activator: INotificationActivationCallback = Activator(self.0.clone()).into();
            // SAFETY: isaretciler COM'un verdigi; `query` sayaci artiriyor.
            unsafe { activator.query(iid, object).ok() }
        }

        fn LockServer(&self, _lock: BOOL) -> windows::core::Result<()> {
            Ok(())
        }
    }

    #[implement(INotificationActivationCallback)]
    struct Activator(AppHandle);

    impl INotificationActivationCallback_Impl for Activator_Impl {
        fn Activate(
            &self,
            _app_id: &PCWSTR,
            args: &PCWSTR,
            _data: *const NOTIFICATION_USER_INPUT_DATA,
            _count: u32,
        ) -> windows::core::Result<()> {
            // SAFETY: `launch` metni, NUL ile bitiyor.
            let target = unsafe { args.to_string() }?;
            clicked(&self.0, &target);
            Ok(())
        }
    }

    pub fn show(app: &AppHandle, notice: &Notice) -> anyhow::Result<()> {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(toast_xml(notice)))?;
        let toast = ToastNotification::CreateToastNotification(&doc)?;
        toast.SetGroup(&HSTRING::from(GROUP))?;
        toast.SetTag(&HSTRING::from(tag(&notice.target)))?;
        let id = HSTRING::from(own_identity(app).0);
        ToastNotificationManager::CreateToastNotifierWithId(&id)?.Show(&toast)?;
        Ok(())
    }

    /// Etiket en cok 64 karakter; sekme kimligi disaridan (elle duzenlenmis
    /// `workspace.json`) daha uzun gelebilir.
    fn tag(target: &str) -> String {
        let mut hash = DefaultHasher::new();
        target.hash(&mut hash);
        format!("{:016x}", hash.finish())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn ayri_kopyanin_kimligi_kurulu_uygulamaninkinden_farkli() {
            let dir = std::env::temp_dir();
            let kurulu = identity(&dir, false);
            // Kisayoldaki kimlikle ayni olmali: ad ve simge oradan geliyor.
            assert_eq!(kurulu.0, "com.nyayan.nterminal");
            let config: serde_json::Value =
                serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
            assert_eq!(config["identifier"], kurulu.0.as_str());

            let ayri = identity(&dir, true);
            assert_ne!(ayri.0, kurulu.0);
            assert_ne!(ayri.1, kurulu.1);
            assert_eq!(identity(&dir, true), ayri, "ayni klasor, ayni kimlik");
            assert_ne!(identity(&dir.join("baska"), true), ayri);
        }
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::{clicked, Notice};
    use block2::{DynBlock, RcBlock};
    use objc2::rc::Retained;
    use objc2::runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject};
    use objc2::{define_class, msg_send, AnyThread, DefinedClass};
    use objc2_foundation::{NSBundle, NSError, NSString};
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNMutableNotificationContent, UNNotification,
        UNNotificationPresentationOptions, UNNotificationRequest, UNNotificationResponse,
        UNNotificationSound, UNUserNotificationCenter, UNUserNotificationCenterDelegate,
    };
    use tauri::AppHandle;

    define_class!(
        // SAFETY: NSObject'in alt sinif kosulu yok ve `Drop` yazilmadi.
        #[unsafe(super(NSObject))]
        #[ivars = AppHandle]
        struct Delegate;

        unsafe impl NSObjectProtocol for Delegate {}

        unsafe impl UNUserNotificationCenterDelegate for Delegate {
            /// Uygulama ondeyken macOS bildirimi gostermiyor; kullanici baska
            /// bir sekmede olabilir. Bakilan sekme icin zaten istenmiyor.
            #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
            fn will_present(
                &self,
                _center: &UNUserNotificationCenter,
                _notification: &UNNotification,
                done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
            ) {
                done.call((UNNotificationPresentationOptions::Banner
                    | UNNotificationPresentationOptions::List
                    | UNNotificationPresentationOptions::Sound,));
            }

            #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
            fn did_receive(
                &self,
                _center: &UNUserNotificationCenter,
                response: &UNNotificationResponse,
                done: &DynBlock<dyn Fn()>,
            ) {
                let target = response.notification().request().identifier().to_string();
                clicked(self.ivars(), &target);
                done.call(());
            }
        }
    );

    /// Paketsiz calisan ikilide (`tauri dev`) bu sinif istisna atip sureci
    /// dusuruyor: kimlik yoksa bildirim de yok.
    fn center() -> Option<Retained<UNUserNotificationCenter>> {
        NSBundle::mainBundle().bundleIdentifier()?;
        Some(UNUserNotificationCenter::currentNotificationCenter())
    }

    pub fn setup(app: &AppHandle) {
        let Some(center) = center() else { return };
        let this = Delegate::alloc().set_ivars(app.clone());
        // SAFETY: NSObject'in `init`i arguman almiyor ve kendini donduruyor.
        let delegate: Retained<Delegate> = unsafe { msg_send![super(this), init] };
        center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        // Merkez temsilciyi zayif tutuyor; uygulama boyunca yasamali.
        std::mem::forget(delegate);
    }

    /// Izin ilk bildirimde soruluyor, acilista degil: kullanici o an neden
    /// soruldugunu goruyor. Cevap verilmisse sistem yeniden sormuyor.
    pub fn show(_app: &AppHandle, notice: &Notice) -> anyhow::Result<()> {
        let Some(center) = center() else { return Ok(()) };
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(&notice.title));
        content.setBody(&NSString::from_str(&notice.lines.join("\n")));
        content.setSound(Some(&UNNotificationSound::defaultSound()));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&notice.target),
            &content,
            None,
        );
        let add = RcBlock::new(move |granted: Bool, _error: *mut NSError| {
            if granted.as_bool() {
                UNUserNotificationCenter::currentNotificationCenter()
                    .addNotificationRequest_withCompletionHandler(&request, None);
            }
        });
        center.requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
            &add,
        );
        Ok(())
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod platform {
    use super::Notice;
    use tauri::AppHandle;

    pub fn setup(_app: &AppHandle) {}

    pub fn show(_app: &AppHandle, _notice: &Notice) -> anyhow::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
#[path = "notify_tests.rs"]
mod tests;

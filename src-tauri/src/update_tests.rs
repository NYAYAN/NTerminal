use super::*;

/*
 * Surum karsilastirmasi.
 *
 * Yanlis calismasi iki yonde de kotu: yeni surumu kacirmak sessiz bir kayip,
 * her acilista "yeni surum var" demek ise kullaniciyi yormanin en hizli yolu.
 * Ikisi de ancak gercek bir yayin cikinca fark edilirdi, o yuzden burada.
 */

#[test]
fn buyuk_surum_yeni() {
    assert!(is_newer("0.1.0", "0.2.0"));
    assert!(is_newer("0.9.9", "1.0.0"));
    assert!(is_newer("1.2.3", "1.2.4"));
}

#[test]
fn ayni_surum_yeni_degil() {
    assert!(!is_newer("0.1.0", "0.1.0"));
    // Etiket oneki karsilastirmayi etkilemiyor: depolar `v` ile de etiketliyor.
    assert!(!is_newer("0.1.0", "v0.1.0"));
    assert!(is_newer("v0.1.0", "0.2.0"));
}

#[test]
fn eski_surum_yeni_degil() {
    assert!(!is_newer("1.0.0", "0.9.9"));
    assert!(!is_newer("0.2.0", "0.1.9"));
}

#[test]
fn eksik_parca_sifir_sayiliyor() {
    // `0.2` ile `0.2.0` ayni surum; biri "yeni" sayilirsa her acilista
    // bildirim cikardi.
    assert!(!is_newer("0.2", "0.2.0"));
    assert!(!is_newer("0.2.0", "0.2"));
    assert!(is_newer("0.2", "0.2.1"));
}

#[test]
fn on_yayin_kararlidan_eski() {
    // Semver kurali: `0.2.0-beta` < `0.2.0`.
    assert!(is_newer("0.2.0-beta", "0.2.0"));
    assert!(!is_newer("0.2.0", "0.2.0-beta"));
    // Sayilar farkliysa ek onemsiz.
    assert!(is_newer("0.1.0", "0.2.0-beta"));
}

#[test]
fn yapi_eki_yok_sayiliyor() {
    assert!(!is_newer("0.2.0", "0.2.0+20260102"));
}

#[test]
fn bozuk_surum_cokmuyor() {
    // Beklenmedik bir etiket bildirim uretmemeli ama uygulamayi da
    // dusurmemeli.
    assert!(!is_newer("0.1.0", ""));
    assert!(!is_newer("0.1.0", "surum-yok"));
    assert!(!is_newer("", ""));
}

// ------------------------------------------------------------- yanit ayristirma

const YANIT: &str = r#"{
  "tag_name": "v0.2.0",
  "html_url": "https://github.com/NYAYAN/NTerminal/releases/tag/v0.2.0",
  "body": "  Yeni: gruplanmamis sekmeler.  ",
  "draft": false,
  "prerelease": false
}"#;

#[test]
fn yayin_okunuyor() {
    let r = parse_release(YANIT).expect("ayristirilamadi");
    assert_eq!(r.version, "0.2.0");
    assert_eq!(r.url, "https://github.com/NYAYAN/NTerminal/releases/tag/v0.2.0");
    assert_eq!(r.notes, "Yeni: gruplanmamis sekmeler.");
}

#[test]
fn taslak_ve_on_yayin_atlaniyor() {
    // "En son surum" derken kastedilen sey yayimlanmis olan.
    let taslak = YANIT.replace("\"draft\": false", "\"draft\": true");
    assert_eq!(parse_release(&taslak), None);
    let on = YANIT.replace("\"prerelease\": false", "\"prerelease\": true");
    assert_eq!(parse_release(&on), None);
}

#[test]
fn etiketsiz_yanit_atlaniyor() {
    assert_eq!(parse_release(r#"{"html_url": "x"}"#), None);
    assert_eq!(parse_release(r#"{"tag_name": "  "}"#), None);
}

#[test]
fn bozuk_json_cokmuyor() {
    // Hiz siniri asilinca GitHub JSON degil bir hata govdesi doniyor.
    assert_eq!(parse_release("<html>rate limited</html>"), None);
    assert_eq!(parse_release(""), None);
}

#[test]
fn not_alani_eksikse_bos() {
    let r = parse_release(r#"{"tag_name": "1.0.0", "html_url": "u"}"#).expect("ayristirilamadi");
    assert_eq!(r.notes, "");
}

#[test]
fn ayristirma_kurulabilir_demiyor() {
    // Kurulabilirlik yanittan degil denetimden geliyor (`installable`): API
    // yaniti imzali paketi, kurucu turunu ve paketin surumunu bilmiyor.
    let r = parse_release(YANIT).expect("ayristirilamadi");
    assert!(!r.installable);
}

// ------------------------------------------------------------------ kurulum

#[test]
fn ayni_surum_yazimdan_bagimsiz() {
    // Haber (API, `v0.2.2` etiketi) ile kurulum (`latest.json`, `0.2.2`) ayni
    // surumu farkli yazabiliyor; dugme ancak ikisi ayni surumse cikiyor.
    assert!(same_version("0.2.2", "v0.2.2"));
    assert!(same_version("0.2", "0.2.0"));
    assert!(!same_version("0.2.2", "0.2.3"));
    assert!(!same_version("0.2.2", "0.2.2-beta"));
}

#[test]
fn uygulama_paketi_icindeki_ikili_taniniyor() {
    assert_eq!(
        app_bundle(Path::new("/Applications/N-Terminal.app/Contents/MacOS/nterminal")),
        Some(Path::new("/Applications/N-Terminal.app"))
    );
    // Kullanici klasorune surukleyip birakilmis kopya da kurulu bir paket.
    assert_eq!(
        app_bundle(Path::new("/Users/ali/Applications/N-Terminal.app/Contents/MacOS/nterminal")),
        Some(Path::new("/Users/ali/Applications/N-Terminal.app"))
    );
}

#[test]
fn gelistirme_ikilisi_paket_sayilmiyor() {
    // OLCULEN TEHLIKE: eklenti macOS'ta paketsiz ikiliyi de `app` turunde
    // sayiyor ve kurulumda ikilinin KLASORUNU degistiriyor. `npm start`in
    // ikilisi icin bu `target/debug`i silip yerine paketin icerigini acmak
    // olurdu; dugme orada hic cikmamali.
    let paket_degil = |exe: &str| app_bundle(Path::new(exe)).is_none();
    assert!(paket_degil("/Users/ali/proje/src-tauri/target/debug/nterminal"));
    assert!(paket_degil("/Users/ali/proje/src-tauri/target/release/nterminal"));
    // Paket gibi gorunen ama `.app` olmayan klasor.
    assert!(paket_degil("/tmp/N-Terminal/Contents/MacOS/nterminal"));
    // Paketin icinde ama `MacOS` klasorunde olmayan ikili.
    assert!(paket_degil("/Applications/N-Terminal.app/Contents/Resources/nterminal"));
    assert!(paket_degil("nterminal"));
    assert!(paket_degil(""));
}

#[test]
fn ilerleme_yuzde_bir_adimla() {
    // 10 MB'lik pakette yuz civari olay; parca basina (birkac KB) degil.
    assert_eq!(progress_step(Some(10_000_000)), 100_000);
    // Kucuk pakette alt sinir: 64 KB.
    assert_eq!(progress_step(Some(1_000_000)), 64 * 1024);
    // Boyutu bilinmeyen indirme de seyreltiliyor.
    assert_eq!(progress_step(None), 64 * 1024);
}

/*
 * Guncellemeden sonra yeniden acilis (macOS).
 *
 * BILDIRILEN: guncellemeden sonra Dock'taki sabit simge sonuk kaliyor, uygulama
 * sagda ikinci bir simgeyle calisiyordu. Yeni surec eskisi KAPANMADAN acilirsa
 * oluyor (olcum `RELAUNCH_SCRIPT`te). Betigin kendisi kosuyor; yalnizca
 * `/usr/bin/open`in yerinde cagriyi yazan bir betik var.
 */
#[cfg(target_os = "macos")]
mod yeniden_acilis {
    use super::super::spawn_relauncher;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use std::path::PathBuf;
    use std::process::{Child, Command};
    use std::time::{Duration, Instant};

    /// Gecici klasor; icinde ornek paket, sahte `open` ve cagri kaydi.
    struct Duzenek(PathBuf);

    impl Duzenek {
        /// `govde`: kayittan sonra kosan ek satirlar (ornegin dusmek icin).
        fn yeni(govde: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("nterminal-relaunch-{}", uuid::Uuid::new_v4()));
            let ikililer = dir.join("Ornek Paket.app/Contents/MacOS");
            std::fs::create_dir_all(&ikililer).unwrap();
            symlink("/bin/sleep", ikililer.join("ornek")).unwrap();
            let betik = format!("#!/bin/sh\ncd '{}'\necho \"$*\" >> cagri\n{govde}\n", dir.display());
            std::fs::write(dir.join("open"), betik).unwrap();
            std::fs::set_permissions(dir.join("open"), std::fs::Permissions::from_mode(0o755)).unwrap();
            Self(dir)
        }

        fn paket(&self) -> PathBuf {
            self.0.join("Ornek Paket.app")
        }

        fn cagrilar(&self) -> Vec<String> {
            std::fs::read_to_string(self.0.join("cagri"))
                .unwrap_or_default()
                .lines()
                .map(str::to_string)
                .collect()
        }

        /// Paketin icinden kosan surec: `ps` onu paketin yoluyla gosteriyor.
        fn surec(&self) -> Child {
            Command::new(self.paket().join("Contents/MacOS/ornek")).arg("30").spawn().unwrap()
        }

        fn yardimci(&self, pid: u32) -> Child {
            spawn_relauncher(pid, &self.paket(), &self.0.join("open")).unwrap()
        }
    }

    impl Drop for Duzenek {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// Kapanmis bir surecin kimligi.
    fn kapanmis() -> u32 {
        let mut child = Command::new("/usr/bin/true").spawn().unwrap();
        child.wait().unwrap();
        child.id()
    }

    fn bitir(mut child: Child) {
        let _ = child.kill();
        let _ = child.wait();
    }

    /// Yardimci eski sureci beklemeye basladi mi (dongusundeki `sleep`ten).
    fn beklemeye_gecsin(yardimci: &Child) {
        let son = Instant::now() + Duration::from_secs(15);
        let bekliyor = || {
            let pid = yardimci.id().to_string();
            let out = Command::new("/usr/bin/pgrep").args(["-P", &pid, "sleep"]).output();
            out.unwrap().status.success()
        };
        while !bekliyor() {
            assert!(Instant::now() < son, "yardimci beklemeye gecmedi");
        }
    }

    /// Yardimci basariyla bitti mi; takilirsa sureci oldurup dusuruyor.
    fn bekle(mut yardimci: Child) -> bool {
        let son = Instant::now() + Duration::from_secs(15);
        while Instant::now() < son {
            if let Some(durum) = yardimci.try_wait().unwrap() {
                return durum.success();
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        bitir(yardimci);
        panic!("yardimci bitmedi");
    }

    #[test]
    fn eski_surec_kapanmadan_acilmiyor() {
        let d = Duzenek::yeni("");
        let eski = d.surec();
        let yardimci = d.yardimci(eski.id());

        beklemeye_gecsin(&yardimci);
        std::thread::sleep(Duration::from_millis(900));
        assert!(d.cagrilar().is_empty(), "eski surec calisirken acildi: Dock'ta ikinci simge");

        bitir(eski);
        assert!(bekle(yardimci));
        // Bayraksiz: `-n` Dock'a yeni bir simge actirabiliyor.
        assert_eq!(d.cagrilar(), [d.paket().display().to_string()]);
    }

    #[test]
    fn dusen_acilis_yineleniyor() {
        // Eski surec yeni kapandiysa `open` -600 ile dusebiliyor (olculdu); tek
        // denemede kalsaydi uygulama guncellemeden sonra hic geri gelmezdi.
        let d = Duzenek::yeni("[ \"$(wc -l < cagri)\" -ge 3 ]");
        assert!(bekle(d.yardimci(kapanmis())));
        assert_eq!(d.cagrilar().len(), 3);
    }

    #[test]
    fn ayni_paketten_baska_surec_varsa_yeni_ornek_aciliyor() {
        // Bayraksiz `open` calisan ornegi one getirip bizimkini hic acmazdi.
        let d = Duzenek::yeni("");
        let (eski, baska) = (d.surec(), d.surec());
        let yardimci = d.yardimci(eski.id());

        beklemeye_gecsin(&yardimci);
        bitir(eski);
        let acildi = bekle(yardimci);
        bitir(baska);
        assert!(acildi);
        assert_eq!(d.cagrilar(), [format!("-n {}", d.paket().display())]);
    }

    #[test]
    fn beklerken_elle_acilan_ornege_ikincisi_eklenmiyor() {
        // Eski surec kapanirken Dock simgesine tiklandi. `-n` ayni veri
        // klasorune yazan ikinci bir surec acardi; bayraksiz `open` elle
        // acilani one getiriyor.
        let d = Duzenek::yeni("");
        let eski = d.surec();
        let yardimci = d.yardimci(eski.id());

        beklemeye_gecsin(&yardimci);
        let elle = d.surec();
        bitir(eski);
        let acildi = bekle(yardimci);
        bitir(elle);
        assert!(acildi);
        assert_eq!(d.cagrilar(), [d.paket().display().to_string()]);
    }
}

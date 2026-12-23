//! Surec bilgisinin ayristirma kurallari ve (macOS, Linux) gercek bir surec.

use super::*;

#[test]
fn proc_stat_satiri_ayrisiyor() {
    // Linux'ta on plandaki program `/proc/<pid>/stat`tan okunuyor. Ad parantez
    // icinde ve bosluk ya da parantez icerebiliyor: alanlar SON `)`ten sonra.
    // Sonraki alanlar: durum, ebeveyn, GRUP, ..., 20.'si baslangic zamani.
    let satir = "4242 (vim (x) y) S 4200 4242 4100 34816 4242 4194304 1 2 3 4 5 6 7 8 20 0 1 0 987654 1 2";
    assert_eq!(parse_stat(satir), Some(("vim (x) y".to_string(), 4242, 987654)));
    // Bozuk ya da kisa satir sessizce dusuyor; surec o anda olmus olabilir.
    assert_eq!(parse_stat("4242 (vim) S 1"), None);
    assert_eq!(parse_stat(""), None);
}

fn procargs(argc: i32, path: &str, pad: usize, strings: &[&str]) -> Vec<u8> {
    let mut buf = argc.to_ne_bytes().to_vec();
    buf.extend(path.as_bytes());
    buf.extend(std::iter::repeat_n(0u8, pad));
    for s in strings {
        buf.extend(s.as_bytes());
        buf.push(0);
    }
    buf
}

#[test]
fn procargs_yalnizca_argumanlari_veriyor() {
    // Tamponda argumanlarin arkasinda ORTAM var (parola, anahtar): arguman
    // sayisindan sonrasi hic okunmamali.
    let buf = procargs(2, "/usr/local/bin/node", 5, &["node", "/opt/bin/gemini", "GIZLI=1"]);
    assert_eq!(parse_procargs(&buf), Some(vec!["node".into(), "/opt/bin/gemini".into()]));
    // Bos arguman yerini koruyor: `node "" gemini`de ikinci arguman bos.
    let buf = procargs(3, "/bin/node", 1, &["node", "", "gemini"]);
    assert_eq!(parse_procargs(&buf), Some(vec!["node".into(), String::new(), "gemini".into()]));
}

#[test]
fn bozuk_procargs_dusmuyor() {
    assert_eq!(parse_procargs(&[]), None);
    assert_eq!(parse_procargs(&[1, 0]), None);
    assert_eq!(parse_procargs(&procargs(1, "/bin/sh", 0, &[])), None);
    assert_eq!(parse_procargs(&procargs(-1, "/bin/sh", 2, &["sh"])), None);
}

/// Kendi surecimiz: ad, baslangic ve argumanlar gercekten okunuyor.
#[cfg(any(target_os = "macos", target_os = "linux"))]
#[test]
fn calisan_surec_okunuyor() {
    let pid = std::process::id();
    let ben = lookup(&[pid]);
    let ben = ben.first().expect("kendi surecimiz bulunamadi");
    let simdi = crate::store::now_ms();
    let basladi = ben.started_at.expect("baslangic yok");
    assert!(basladi <= simdi + 1000 && simdi - basladi < 3_600_000, "baslangic: {basladi}");
    assert_eq!(args(pid).len(), std::env::args().count());
    let klasor = cwd(pid).expect("calisma klasoru yok");
    assert_eq!(
        std::fs::canonicalize(klasor).unwrap(),
        std::fs::canonicalize(std::env::current_dir().unwrap()).unwrap()
    );
    // Olmayan pid listeye girmiyor.
    assert!(lookup(&[u32::MAX - 1]).is_empty());
}

#[test]
fn surum_numarasi_program_adi_degil() {
    // Olculdu: tus cubugunda "claude" yerine "2.1.291" yaziyordu.
    for name in ["2.1.291", "2.1.291-beta.1", "10.0+build.5"] {
        assert!(is_version(name), "{name}");
    }
    for name in ["7z", "2to3-3.9", "vim", "python3.13", "claude", ""] {
        assert!(!is_version(name), "{name}");
    }
}

#[test]
fn surum_adli_surecin_yazilan_adi() {
    let args = |first: &str| vec![first.to_string(), "--resume".to_string()];
    assert_eq!(typed_name(&args("claude")).as_deref(), Some("claude"));
    assert_eq!(typed_name(&args("/Users/x/.local/bin/claude")).as_deref(), Some("claude"));
    // Dosyanin kendisi calistirilmis: yazilan ad da surum, uydurulmuyor.
    assert_eq!(typed_name(&args("/x/claude/versions/2.1.291")), None);
    assert_eq!(typed_name(&[]), None);
}

//! Windows'ta on plandaki programi kabugun surec agacindan secme kurali.
//!
//! Saf kisim her platformda sinaniyor; Toolhelp32 cagrisi yalnizca Windows'ta.

use super::*;

fn p(pid: u32, parent: u32, name: &str) -> (u32, u32, String) {
    (pid, parent, name.to_string())
}

#[test]
fn en_derin_torun_seciliyor() {
    // `git pull` birlestirme mesaji icin vim aciyor: git.exe -> sh.exe ->
    // vim.exe. Ekrani yoneten zincirin sonundaki.
    let procs = vec![
        p(1, 0, "nterminal.exe"),
        p(10, 1, "pwsh.exe"),
        p(20, 10, "git.exe"),
        p(30, 20, "sh.exe"),
        p(40, 30, "vim.exe"),
    ];
    assert_eq!(deepest(&procs, 10).as_deref(), Some("vim.exe"));
}

#[test]
fn torun_yoksa_program_yok() {
    // Kabuk istemde: cubuk "Tam ekran program" diyor, bir ad uydurmuyor.
    let procs = vec![p(1, 0, "nterminal.exe"), p(10, 1, "pwsh.exe")];
    assert_eq!(deepest(&procs, 10), None);
}

#[test]
fn konsol_ana_makinesi_ve_alti_atlaniyor() {
    // ConPTY'nin ana makinesi kabugun cocugu olabiliyor ama programi o
    // calistirmiyor; altindaki surec de kabugun isi degil.
    let procs = vec![
        p(10, 1, "cmd.exe"),
        p(11, 10, "OpenConsole.exe"),
        p(12, 11, "derin.exe"),
        p(13, 10, "less.exe"),
    ];
    assert_eq!(deepest(&procs, 10).as_deref(), Some("less.exe"));
}

#[test]
fn ayni_derinlikte_buyuk_pid_kazaniyor() {
    let procs = vec![p(10, 1, "pwsh.exe"), p(20, 10, "a.exe"), p(25, 10, "b.exe")];
    assert_eq!(deepest(&procs, 10).as_deref(), Some("b.exe"));
}

#[test]
fn pid_dongusu_takilmiyor() {
    // Kabugun ebeveyn pid'i olmus bir surecindi ve o pid kabugun cocuguna
    // verildi: 10 -> 40 -> 10 dongusu. Gezilen pid tekrar gezilmemeli.
    let procs = vec![p(10, 40, "pwsh.exe"), p(40, 10, "eski.exe")];
    assert_eq!(deepest(&procs, 10).as_deref(), Some("eski.exe"));
}

#[test]
fn torunlar_derinlik_sirasiyla_geliyor() {
    // `npx` ile acilan arac zincirin ortasinda: npm -> cmd -> node. "Sessions"
    // bolumu aracin sureclerinin HEPSINE bakiyor, yalnizca en derine degil.
    let procs = vec![
        p(10, 1, "pwsh.exe"),
        p(30, 20, "claude.exe"),
        p(20, 10, "npm.exe"),
        p(21, 10, "conhost.exe"),
        p(99, 1, "baska.exe"),
    ];
    let adlar: Vec<Vec<&str>> = levels(&procs, 10)
        .iter()
        .map(|l| l.iter().map(|(_, _, name)| name.as_str()).collect())
        .collect();
    assert_eq!(adlar, vec![vec!["npm.exe"], vec!["claude.exe"]]);
}

#[test]
fn komut_satiri_tirnaga_gore_bolunuyor() {
    let line = r#""C:\Program Files\nodejs\node.exe" "C:\is\a b\ng.js"  serve --port=1453"#;
    let args = split_args(line);
    assert_eq!(args, [r"C:\Program Files\nodejs\node.exe", r"C:\is\a b\ng.js", "serve", "--port=1453"]);

    // Degerin kendi tirnagi, sondaki ters bolu ve bos deger.
    let line = r#"claude --agents "{\"a\": 1}" --add-dir "C:\a b\\" --tools "" "bir ""iki""" \\pc\x"#;
    let args = split_args(line);
    let beklenen = ["claude", "--agents", r#"{"a": 1}"#, "--add-dir", r"C:\a b\", "--tools", "", r#"bir "iki""#, r"\\pc\x"];
    assert_eq!(args, beklenen);
}

#[cfg(windows)]
#[test]
fn surecin_dosyasi_ve_komut_satiri_okunuyor() {
    let (image, args) = details(std::process::id());
    assert_eq!(image, std::env::current_exe().ok());
    assert_eq!(args, std::env::args().collect::<Vec<_>>());
    assert_eq!(details(u32::MAX), (None, Vec::new()));
}

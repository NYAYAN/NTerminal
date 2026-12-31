//! Kabuk entegrasyonunun ucdan uca dogrulanmasi.
//!
//! Komut gecmisinin tamami OSC 133/633 isaretlerine dayaniyor: komut metni,
//! cikis kodu, sure. Betikteki kucuk bir hata (yanlis kacis, $? okuma sirasi,
//! PSReadLine kancasinin kurulamamasi) gecmisi sessizce bos veya yanlis
//! birakir - arayuzden bakildiginda hata gibi gorunmez. Bu yuzden gercek bir
//! ConPTY icinde gercek bir kabuk baslatip isaretleri okuyoruz.

use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::mpsc;
use std::time::{Duration, Instant};

const SEP: &str = "\\";

/// `C:\...\x.sh` -> `/c/.../x.sh` (Git Bash / MSYS bicimi).
fn msys_path(path: &std::path::Path) -> String {
    let text = path.to_string_lossy().replace(SEP, "/");
    let bytes = text.as_bytes();
    if bytes.len() > 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        format!("/{}{}", (bytes[0] as char).to_ascii_lowercase(), &text[2..])
    } else {
        text
    }
}

fn script_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("shell-integration")
        .join(name)
}

fn find_powershell() -> Option<PathBuf> {
    let sysroot = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
    let candidate =
        PathBuf::from(sysroot).join("System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    candidate.is_file().then_some(candidate)
}

/// PowerShell 7: ayri bir program ama ayni betigi kullaniyor.
fn find_pwsh() -> Option<PathBuf> {
    let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| format!("C:{SEP}Program Files"));
    let candidate = PathBuf::from(pf).join("PowerShell").join("7").join("pwsh.exe");
    candidate.is_file().then_some(candidate)
}

/// Uygulamanin actigi gibi entegre PowerShell: `-NoLogo -NoExit -Command
/// <yukleyici>`, betigin yolu ortam degiskeninde.
///
/// Yukleyici ve degisken adi uygulamanin KENDI sabitlerinden geliyor. Eskiden
/// burada `-File` elle yaziliyordu; uygulama baska yoldan yuklese de testler
/// gecmeye devam ederdi - `-File` yurutme ilkesine takildiginda da gectiler.
///
/// Miras silinecekler de `PtyManager::spawn`daki gibi siliniyor: testler
/// entegre bir N-Terminal sekmesinden kosturuldugunda nobetci (bkz.
/// `entegrasyon_miras_alinan_nobetciye_takilmiyor`) betigi ilk satirda
/// durdururdu. Nobetciyi olcen test onu bu cagridan SONRA yaziyor.
fn powershell_entegre(powershell: &std::path::Path, script: &std::path::Path) -> CommandBuilder {
    let mut cmd = CommandBuilder::new(powershell);
    cmd.arg("-NoLogo");
    cmd.arg("-NoExit");
    cmd.arg("-Command");
    cmd.arg(nterminal_lib::pty::POWERSHELL_BOOTSTRAP);
    cmd.env(nterminal_lib::pty::POWERSHELL_SCRIPT_ENV, script);
    for key in nterminal_lib::pty::CLEAR_INHERITED_ENV {
        cmd.env_remove(key);
    }
    cmd
}

fn find_git_bash() -> Option<PathBuf> {
    let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| format!("C:{SEP}Program Files"));
    let pf86 =
        std::env::var("ProgramFiles(x86)").unwrap_or_else(|_| format!("C:{SEP}Program Files (x86)"));
    for base in [pf, pf86] {
        let candidate = PathBuf::from(base).join("Git").join("bin").join("bash.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// SGR (renk) dizilerini atar.
///
/// Bu yardimcinin gerekli olmasi testin kanitladigi seyin ta kendisi: Node
/// renk destegi gordugu icin `console.log` ciktisini kendiliginden renkliyor
/// (boolean'i sariya boyuyor), dolayisiyla ayristirmadan once temizlemek
/// gerekiyor.
fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch != '\u{1b}' {
            out.push(ch);
            continue;
        }
        // ESC [ ... <son harf>  (CSI dizisi)
        if chars.peek() == Some(&'[') {
            chars.next();
            for c in chars.by_ref() {
                if c.is_ascii_alphabetic() || c == '~' {
                    break;
                }
            }
        }
    }
    out
}

fn find_node() -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join("node.exe"))
        .find(|candidate| candidate.is_file())
}

fn find_cmd() -> Option<PathBuf> {
    let sysroot = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
    let candidate = PathBuf::from(sysroot).join("System32\\cmd.exe");
    candidate.is_file().then_some(candidate)
}

struct PtyHarness {
    // master, oturum boyunca yasamali: dustugunde ConPTY kapanir.
    _master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    rx: mpsc::Receiver<Vec<u8>>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
    buffer: String,
    dsr_answered: bool,
}

impl PtyHarness {
    fn spawn(cmd: CommandBuilder) -> Self {
        let pty = native_pty_system();
        let pair = pty
            .openpty(PtySize { rows: 30, cols: 120, pixel_width: 0, pixel_height: 0 })
            .expect("ConPTY acilamadi");
        let child = pair.slave.spawn_command(cmd).expect("kabuk baslatilamadi");
        drop(pair.slave);

        let mut reader = pair.master.try_clone_reader().expect("okuyucu");
        let writer = pair.master.take_writer().expect("yazici");
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut buf = vec![0u8; 8192];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if tx.send(buf[..n].to_vec()).is_err() {
                            break;
                        }
                    }
                }
            }
        });

        Self {
            _master: pair.master,
            writer,
            rx,
            child,
            buffer: String::new(),
            dsr_answered: false,
        }
    }

    /// ConPTY acilista `ESC[6n` (imlec konumu raporu) sorar ve yanit bekler.
    /// Gercek uygulamada bu yaniti xterm.js kendiliginden veriyor; burada
    /// terminal yerine biz oldugumuz icin elle cevapliyoruz. Cevaplanmazsa
    /// kabuk cikti uretmeye baslamiyor.
    fn answer_dsr_if_needed(&mut self) {
        if self.dsr_answered {
            return;
        }
        if self.buffer.contains("\u{1b}[6n") {
            self.dsr_answered = true;
            let _ = self.writer.write_all(b"\x1b[1;1R");
            let _ = self.writer.flush();
        }
    }

    /// Beklenen metin gorunene kadar okur. Bulursa true doner.
    fn wait_for(&mut self, needle: &str, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        self.answer_dsr_if_needed();
        if self.buffer.contains(needle) {
            return true;
        }
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return false;
            }
            match self.rx.recv_timeout(remaining.min(Duration::from_millis(500))) {
                Ok(chunk) => {
                    self.buffer.push_str(&String::from_utf8_lossy(&chunk));
                    self.answer_dsr_if_needed();
                    if self.buffer.contains(needle) {
                        return true;
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    self.answer_dsr_if_needed();
                    if self.child.try_wait().ok().flatten().is_some() {
                        // Kabuk oldu; beklemeye devam etmenin anlami yok.
                        return self.buffer.contains(needle);
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    return self.buffer.contains(needle);
                }
            }
        }
    }

    /// Kabugun girdiyi gercekten okudugunu dogrular.
    ///
    /// Kabuk ilk istemini basar basmaz stdin'i okumaya hazir olmuyor; hemen
    /// komut yazmak (ozellikle cmd.exe'de) girdinin yutulmasina yol aciyordu.
    /// Bos bir Enter gonderip istemin yeniden cizilmesini (yeni `133;B`)
    /// bekliyoruz - sabit bir bekleme suresinden hem daha hizli hem daha saglam.
    fn sync_prompt(&mut self, timeout: Duration) -> bool {
        assert!(
            self.wait_for("]133;B", timeout),
            "ilk istem gelmedi. Son cikti:\n{}",
            self.tail()
        );
        for _ in 0..3 {
            self.buffer.clear();
            self.send_line("");
            if self.wait_for("]133;B", Duration::from_secs(5)) {
                self.buffer.clear();
                return true;
            }
        }
        false
    }

    /// Metin ve Enter TEK yazmada, uygulamadaki gibi (`submitCommand`).
    ///
    /// Istem gelir gelmez iki yazmada gidince Windows'un konsolu Enter'i bir
    /// sonraki tusa kadar bekletebiliyor. Olculdu (cmd): iki yazmada 120
    /// denemenin 16'si, tek yazmada 1920 denemenin 1'i; istemden 5 ms sonra
    /// yazinca 900 denemede hic.
    fn send_line(&mut self, line: &str) {
        self.writer.write_all(format!("{line}\r").as_bytes()).expect("yazma");
        self.writer.flush().expect("flush");
    }

    fn tail(&self) -> String {
        let start = self.buffer.len().saturating_sub(1500);
        self.buffer[start..].escape_debug().to_string()
    }
}

impl Drop for PtyHarness {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Once kosum duzeninin kendisini dogruluyoruz: bu gecmezse asagidaki
/// basarisizliklar betikle ilgili degil, testle ilgilidir.
#[test]
fn kosum_duzeni_conpty_ciktisini_okuyabiliyor() {
    let Some(cmd_exe) = find_cmd() else {
        eprintln!("cmd.exe yok, test atlandi");
        return;
    };
    let mut cmd = CommandBuilder::new(&cmd_exe);
    cmd.arg("/c");
    cmd.arg("echo nterminal-kosum-tamam");

    let mut pty = PtyHarness::spawn(cmd);
    assert!(
        pty.wait_for("nterminal-kosum-tamam", Duration::from_secs(20)),
        "ConPTY ciktisi okunamadi. Alinan:\n{}",
        pty.tail()
    );
}

#[test]
fn powershell_entegrasyonu_istem_komut_ve_cikis_kodu_bildirir() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let script = script_path("nterminal.ps1");
    assert!(
        script.is_file(),
        "entegrasyon betigi bulunamadi: {}",
        script.display()
    );

    let mut cmd = powershell_entegre(&powershell, &script);
    cmd.env("TERM", "xterm-256color");
    cmd.env("NTERMINAL", "1");

    let mut pty = PtyHarness::spawn(cmd);

    // 1) Istem isaretleri: A (istem basliyor) ve B (komut girisi basliyor).
    assert!(
        pty.wait_for("]133;A", Duration::from_secs(40)),
        "OSC 133;A gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        pty.wait_for("]133;B", Duration::from_secs(20)),
        "OSC 133;B gelmedi. Son cikti:\n{}",
        pty.tail()
    );

    // 2) Dizin bildirimi: sekme basligi ve yeni sekmenin klasoru buna dayaniyor.
    assert!(
        pty.wait_for("]633;P;Cwd=", Duration::from_secs(15)),
        "dizin bildirimi (OSC 633;P;Cwd) gelmedi. Son cikti:\n{}",
        pty.tail()
    );

    // 3) Basarili komut: metin bildirilmeli, cikis kodu 0 olmali.
    assert!(
        pty.sync_prompt(Duration::from_secs(30)),
        "kabuk girdiyi okumaya baslamadi. Son cikti:\n{}",
        pty.tail()
    );
    pty.send_line("Write-Output nterminal-test-ok");
    assert!(
        pty.wait_for("]633;E;", Duration::from_secs(25)),
        "komut metni (OSC 633;E) gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        pty.buffer.contains("Write-Output nterminal-test-ok"),
        "bildirilen komut metni beklenenle uyusmuyor. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        pty.wait_for("]133;D;0", Duration::from_secs(25)),
        "basarili komut icin cikis kodu 0 bildirilmedi. Son cikti:\n{}",
        pty.tail()
    );

    // 4) Hatali komut: yerel uygulamanin gercek cikis kodu tasinmali.
    //    ($LASTEXITCODE degisimini yakalayan mantigin sinavi bu.)
    pty.buffer.clear();
    pty.send_line("cmd /c exit 3");
    assert!(
        pty.wait_for("]133;D;3", Duration::from_secs(25)),
        "yerel uygulamanin cikis kodu (3) bildirilmedi. Son cikti:\n{}",
        pty.tail()
    );

    // 5) Ardindan gelen basarili komut yine 0 bildirmeli: onceki hatanin
    //    $LASTEXITCODE'da takili kalmasi tipik bir tuzak.
    pty.buffer.clear();
    pty.send_line("Write-Output tekrar-ok");
    assert!(
        pty.wait_for("]133;D;0", Duration::from_secs(25)),
        "hatali komuttan sonraki basarili komut 0 bildirmeli. Son cikti:\n{}",
        pty.tail()
    );
}

/// Ag klasorunde iki dizin isareti de kabugun gercekten durdugu klasoru veriyor.
///
/// HATA: OSC 7'de yolun basina fazladan bir bolu konuyordu. Arayuz ondan
/// `///sunucu/pay` okuyup 633 ile gelen dogrunun ustune yaziyordu; Windows o
/// yolu klasor saymadigi icin yeniden acilan sekme ev klasorune dusuyordu.
/// Beklenen OSC 7 bicimini arayuzde `cwdFromFileUri` (src/lib/osc.ts) okuyor.
#[test]
fn powershell_ag_klasorunu_dogru_bildiriyor() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    // Bu makinenin yonetim paylasimi: ayri bir sunucu gerekmiyor ama yetkisi
    // olmayan hesapta okunamiyor.
    let ag = r"\\localhost\C$\Windows";
    if !std::path::Path::new(ag).is_dir() {
        eprintln!("{ag} okunamiyor, test atlandi");
        return;
    }
    let mut cmd = powershell_entegre(&powershell, &script_path("nterminal.ps1"));
    cmd.cwd(ag);
    let mut pty = PtyHarness::spawn(cmd);
    assert!(
        pty.wait_for("]133;B", Duration::from_secs(40)),
        "istem gelmedi. Son cikti:\n{}",
        pty.tail()
    );

    let yukler = isaret_yukleri(&pty.buffer);
    let son = |on: &str| yukler.iter().rev().find_map(|y| y.strip_prefix(on)).unwrap_or_default();
    assert_eq!(son("633;P;Cwd=").replace(r"\\", r"\"), ag, "{yukler:?}");
    assert_eq!(son("7;"), "file:////localhost/C$/Windows", "{yukler:?}");
}

#[test]
fn powershell_entegrasyonu_noktali_virgulu_kacirir() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let script = script_path("nterminal.ps1");

    let mut pty = PtyHarness::spawn(powershell_entegre(&powershell, &script));
    assert!(
        pty.wait_for("]133;B", Duration::from_secs(40)),
        "istem gelmedi. Son cikti:\n{}",
        pty.tail()
    );

    // ';' OSC yukunde ayirici; kacirilmazsa komut metni arayuzde kirpilir.
    pty.buffer.clear();
    pty.send_line("Write-Output bir; Write-Output iki");
    assert!(
        pty.wait_for("]633;E;", Duration::from_secs(25)),
        "komut metni gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        pty.buffer.contains("\\x3B") || pty.buffer.contains("\\x3b"),
        "noktali virgul kacirilmamis. Son cikti:\n{}",
        pty.tail()
    );
}

/// Isaretler klasor adini ve komut metnini oldugu gibi tasimali.
///
/// HATA: betik isaretleri `[Console]::Write` ile yaziyordu. O, metni konsolun
/// kod sayfasina ceviriyor ve Turkce harfin yerine benzerini koyuyor (`g`, `s`,
/// `i`). Uygulama `Magaza` diye olmayan bir klasor ogreniyor, yeniden acilan
/// sekme ev klasorune dusuyordu; gecmise yazilan komut da bozuktu. Istemin
/// kendisi dogru gorundugu icin ekrandan anlasilmiyordu.
///
/// Addaki harfler (Turkce, Kiril, Cince) tek bir eski kod sayfasina sigmiyor:
/// test makinenin diline gore gecmesin.
#[test]
fn powershell_isaretleri_harfleri_bozmuyor() {
    let kabuklar: Vec<PathBuf> = [find_powershell(), find_pwsh()].into_iter().flatten().collect();
    if kabuklar.is_empty() {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    }
    let ad = "Ma\u{11f}aza \u{15f}\u{131}\u{130} \u{416} \u{4f60}";
    let kok = gecici_klasor("harf");
    let klasor = kok.join(ad);
    std::fs::create_dir_all(&klasor).expect("klasor acilamadi");
    let gercek = std::fs::canonicalize(&klasor).ok();

    for kabuk in kabuklar {
        let mut cmd = powershell_entegre(&kabuk, &script_path("nterminal.ps1"));
        cmd.env("TERM", "xterm-256color");
        cmd.env("NTERMINAL", "1");
        cmd.cwd(&klasor);
        let mut pty = PtyHarness::spawn(cmd);
        assert!(
            pty.sync_prompt(Duration::from_secs(40)),
            "{}: kabuk girdiyi okumaya baslamadi. Son cikti:\n{}",
            kabuk.display(),
            pty.tail()
        );

        let komut = format!("Write-Output '{ad}'");
        pty.send_line(&komut);
        assert!(
            pty.wait_for("]133;B", Duration::from_secs(25)),
            "{}: komuttan sonraki istem gelmedi. Son cikti:\n{}",
            kabuk.display(),
            pty.tail()
        );
        let yukler = isaret_yukleri(&pty.buffer);
        let son = |on: &str| {
            yukler.iter().rev().find_map(|y| y.strip_prefix(on)).unwrap_or_default().to_string()
        };
        assert_eq!(son("633;E;"), komut, "{}: komut metni bozuldu", kabuk.display());

        // Metinler degil KLASORLER karsilastiriliyor: %TEMP% kisa adla
        // (`RUNNER~1`) gelebiliyor. Var olmayan klasor `None` veriyor.
        for yol in [son("633;P;Cwd=").replace("\\\\", SEP), son("7;file:///").replace('/', SEP)] {
            assert_eq!(
                std::fs::canonicalize(&yol).ok(),
                gercek,
                "{}: bildirilen klasor baska: {yol}",
                kabuk.display()
            );
        }
    }
    gecici_klasoru_sil(&kok);
}

#[test]
fn cmd_entegrasyonu_istem_ve_dizin_bildirir() {
    let Some(cmd_exe) = find_cmd() else {
        eprintln!("cmd.exe yok, test atlandi");
        return;
    };
    let script = script_path("nterminal.cmd");
    assert!(script.is_file(), "cmd betigi yok: {}", script.display());

    let mut cmd = CommandBuilder::new(&cmd_exe);
    cmd.arg("/K");
    cmd.arg(&script);

    let mut pty = PtyHarness::spawn(cmd);

    // cmd.exe cikis kodu bildiremiyor (PROMPT degiskeni %ERRORLEVEL%'i her
    // istemde yeniden cozmuyor); istem ve dizin isaretleri gelmeli ki arayuz
    // komut metnini ekran tamponundan okuyabilsin.
    assert!(
        pty.wait_for("]133;A", Duration::from_secs(30)),
        "cmd icin OSC 133;A gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        pty.wait_for("]133;B", Duration::from_secs(15)),
        "cmd icin OSC 133;B gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        pty.wait_for("]633;P;Cwd=", Duration::from_secs(15)),
        "cmd icin dizin bildirimi gelmedi. Son cikti:\n{}",
        pty.tail()
    );

    // Komut sonrasi yeni istemde D isareti gelmeli: sure olcumu buna dayaniyor.
    assert!(
        pty.sync_prompt(Duration::from_secs(20)),
        "cmd girdiyi okumaya baslamadi. Son cikti:\n{}",
        pty.tail()
    );
    pty.send_line("echo nterminal-cmd-test");
    assert!(
        pty.wait_for("]133;D", Duration::from_secs(20)),
        "cmd icin komut bitis isareti gelmedi. Son cikti:\n{}",
        pty.tail()
    );
}

/// Bash entegrasyonu: komut metni, cikis kodu ve "sahte kayit yok" garantisi.
///
/// Bu testin varlik nedeni gercek bir hata: DEBUG tuzagi PROMPT_COMMAND'in
/// parcalarinda ve baslangic betiginin kendi satirlarinda da tetikleniyor.
/// Ilk surumde her bash sekmesi kullanicinin gecmisine betigin bir satirini
/// kaydediyordu. Ilk bildirilen komutun kullanicinin komutu oldugunu burada
/// dogruluyoruz.
#[test]
fn bash_entegrasyonu_sahte_kayit_uretmez() {
    let Some(bash) = find_git_bash() else {
        eprintln!("Git Bash yok, test atlandi");
        return;
    };
    let script = script_path("nterminal.sh");
    assert!(script.is_file(), "bash betigi yok: {}", script.display());

    let mut cmd = CommandBuilder::new(&bash);
    cmd.arg("--init-file");
    cmd.arg(msys_path(&script));
    cmd.arg("-i");
    cmd.env("TERM", "xterm-256color");
    // Kullanicinin gercek gecmis dosyasina dokunmayalim.
    cmd.env("HISTFILE", "");

    let mut pty = PtyHarness::spawn(cmd);

    assert!(
        pty.wait_for("]133;A", Duration::from_secs(40)),
        "OSC 133;A gelmedi. Son cikti:
{}",
        pty.tail()
    );
    assert!(
        pty.wait_for("]633;P;Cwd=", Duration::from_secs(15)),
        "dizin bildirimi gelmedi. Son cikti:
{}",
        pty.tail()
    );

    // Istem cizilene kadar HIC komut bildirilmemis olmali.
    assert!(
        !pty.buffer.contains("]633;E;"),
        "istem cizilmeden komut bildirildi (sahte kayit). Son cikti:
{}",
        pty.tail()
    );

    assert!(
        pty.sync_prompt(Duration::from_secs(30)),
        "kabuk girdiyi okumaya baslamadi. Son cikti:
{}",
        pty.tail()
    );

    // Basarili komut
    pty.send_line("echo nterminal-bash-ok");
    assert!(
        pty.wait_for("]633;E;", Duration::from_secs(25)),
        "komut metni gelmedi. Son cikti:
{}",
        pty.tail()
    );
    assert!(
        pty.buffer.contains("echo nterminal-bash-ok"),
        "bildirilen ilk komut kullanicinin komutu degil. Son cikti:
{}",
        pty.tail()
    );
    assert!(
        pty.wait_for("]133;D;0", Duration::from_secs(25)),
        "basarili komut icin 0 bildirilmedi. Son cikti:
{}",
        pty.tail()
    );

    // Hatali komut: bash cikis kodunu dogru tasimali.
    pty.buffer.clear();
    pty.send_line("false");
    assert!(
        pty.wait_for("]133;D;1", Duration::from_secs(25)),
        "hatali komut icin 1 bildirilmedi. Son cikti:
{}",
        pty.tail()
    );

    // Boru hatti tek kayit acmali: her basit komut icin ayri kayit olmamali.
    pty.buffer.clear();
    pty.send_line("echo bir | grep bir");
    assert!(
        pty.wait_for("]133;D;0", Duration::from_secs(25)),
        "boru hatti tamamlanmadi. Son cikti:
{}",
        pty.tail()
    );
    let reports = pty.buffer.matches("]633;E;").count();
    assert_eq!(
        reports, 1,
        "boru hatti {reports} kayit acti, 1 olmali. Son cikti:
{}",
        pty.tail()
    );
}

/// Git Bash'te Turkce harf dogru gorunmeli.
///
/// HATA: bash `--init-file`i okusun diye `--login` cikariliyor (pty.rs), o
/// yuzden Git'in dil ayarini yapan /etc/profile.d/lang.sh de okunmuyordu. Dili
/// belli olmayan bash harfi bayt bayt yaziyor: istemde `Ma\u{11f}aza` yerine
/// `MaM-DM-aza` cikiyor, komut satirina yazilan harf de dagiliyordu.
///
/// Betik bunu yalnizca EKSIKSE veriyor: kullanicinin sectigi dil kaliyor, ayni
/// betigi okuyan WSL'e (`OSTYPE=linux-gnu`) dokunulmuyor.
#[test]
fn git_bash_turkce_harfi_bozmuyor() {
    let Some(bash) = find_git_bash() else {
        eprintln!("Git Bash yok, test atlandi");
        return;
    };
    let kok = gecici_klasor("bash-harf");
    let klasor = kok.join("Ma\u{11f}aza");
    std::fs::create_dir_all(&klasor).expect("klasor acilamadi");
    // Ev klasoru de testin: gelistiricinin .bashrc'si sonucu degistirmesin.
    std::fs::write(kok.join(".bashrc"), "PS1='[\\W] '\n").expect(".bashrc yazilamadi");

    for (verilen, dil, harf_dogru) in [
        (None, "C.UTF-8|", true),
        (Some(("LANG", "tr_TR.UTF-8")), "tr_TR.UTF-8|", true),
        (Some(("LC_ALL", "C")), "|C", false),
        (Some(("OSTYPE", "linux-gnu")), "|", false),
    ] {
        let mut cmd = CommandBuilder::new(&bash);
        cmd.arg("--init-file");
        cmd.arg(msys_path(&script_path("nterminal.sh")));
        cmd.arg("-i");
        cmd.env("TERM", "xterm-256color");
        cmd.env("HISTFILE", "");
        cmd.env("HOME", &kok);
        for key in ["LANG", "LC_ALL", "LC_CTYPE"].iter().chain(&nterminal_lib::pty::CLEAR_INHERITED_ENV) {
            cmd.env_remove(key);
        }
        if let Some((key, value)) = verilen {
            cmd.env(key, value);
        }
        cmd.cwd(&klasor);
        let mut pty = PtyHarness::spawn(cmd);
        assert!(
            pty.sync_prompt(Duration::from_secs(40)),
            "{verilen:?}: kabuk girdiyi okumaya baslamadi. Son cikti:\n{}",
            pty.tail()
        );

        // Komutu calistirir, sonraki isteme kadar gelen ciktiyi verir.
        let mut calistir = |komut: &str| {
            pty.buffer.clear();
            pty.send_line(komut);
            assert!(
                pty.wait_for("]133;B", Duration::from_secs(20)),
                "{verilen:?}: `{komut}` sonrasi istem gelmedi. Son cikti:\n{}",
                pty.tail()
            );
            // ConPTY yapistirma kipinin kapanisini bazen satir sonundan ONCE veriyor.
            pty.buffer.replace("\u{1b}[?2004l", "")
        };
        let cikti = calistir("echo \"dil=$LANG|$LC_ALL;\"");
        assert!(cikti.contains(&format!("dil={dil};")), "{verilen:?}: dil {dil} degil:\n{cikti:?}");
        if harf_dogru {
            // Yazilan satir, komutun ciktisi, sonraki istem.
            let cikti = calistir("echo '\u{15f}\u{131}\u{130}'");
            for beklenen in
                ["echo '\u{15f}\u{131}\u{130}'\r", "\u{15f}\u{131}\u{130}\r", "[Ma\u{11f}aza] "]
            {
                assert!(cikti.contains(beklenen), "{verilen:?}: `{beklenen}` yok:\n{cikti:?}");
            }
        }
    }
    gecici_klasoru_sil(&kok);
}

/// Bos satirda Enter, onceki komutu ikinci kez kaydetmemeli.
///
/// Bu da gercek bir hataydi: PSReadLine kancasi kuruluyken Get-History yedegi
/// de acik kaliyordu. Bos satirda Enter'a basildiginda kanca komut bildirmiyor
/// (metin bos), yedek ise "yeni bir gecmis kaydi var" diye onceki komutu
/// tekrar bildiriyordu.
#[test]
fn powershell_bos_enter_tekrar_kayit_uretmez() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let script = script_path("nterminal.ps1");

    let mut pty = PtyHarness::spawn(powershell_entegre(&powershell, &script));
    assert!(
        pty.sync_prompt(Duration::from_secs(40)),
        "kabuk girdiyi okumaya baslamadi. Son cikti:
{}",
        pty.tail()
    );

    // Once gercek bir komut calistir.
    pty.send_line("Write-Output nterminal-bir");
    assert!(
        pty.wait_for("]133;D;0", Duration::from_secs(25)),
        "komut tamamlanmadi. Son cikti:
{}",
        pty.tail()
    );

    // Simdi bos satirda Enter: yeni bir komut bildirimi OLMAMALI.
    pty.buffer.clear();
    pty.send_line("");
    // Istem yeniden cizilene kadar bekle.
    assert!(
        pty.wait_for("]133;B", Duration::from_secs(20)),
        "bos Enter sonrasi istem gelmedi. Son cikti:
{}",
        pty.tail()
    );
    let reports = pty.buffer.matches("]633;E;").count();
    assert_eq!(
        reports, 0,
        "bos Enter {reports} komut bildirdi, 0 olmali. Son cikti:
{}",
        pty.tail()
    );
}

/// Renk cocuk surece "renk uretebilirsin" diye bildirilmek zorunda.
///
/// `ng serve`, `dotnet run`, `vite` gibi araclar rengi KENDILERI uretiyor;
/// bizim isimiz ANSI dizilerini gecirmek degil yalnizca - once o araclarin
/// renk uretmeye karar vermesi gerekiyor. Node tabanli araclar (Angular CLI,
/// Vite, chalk, supports-color) karari `process.stdout.getColorDepth()` ile
/// veriyor; o da (1) stdout'un gercek bir TTY olmasina, (2) COLORTERM'e,
/// (3) TERM'e bakiyor.
///
/// Uc kosuldan biri bozulursa cikti tek renk geliyor ve bu arayuzden hata
/// gibi gorunmuyor - kullanici "renklendirme yapmiyoruz" diye bildiriyor,
/// sebebi gorunmuyor. O yuzden gercek ConPTY icinde gercek Node'a soruyoruz.
#[test]
fn renk_destegi_cocuk_surece_ulasiyor() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    if find_node().is_none() {
        eprintln!("node.exe PATH'te yok, test atlandi");
        return;
    }

    let mut cmd = powershell_entegre(&powershell, &script_path("nterminal.ps1"));
    // Uygulamanin gercekte gonderdigi degerler; ayni sabitten geliyor ki
    // pty.rs'te degistirilirse test de onunla birlikte degissin.
    for (key, value) in nterminal_lib::pty::TERMINAL_ENV {
        cmd.env(key, value);
    }
    cmd.env("NTERMINAL", "1");
    // NO_COLOR / NODE_DISABLE_COLORS her seyi kilitliyor: Node bu degiskenleri
    // gorunce TERM ve COLORTERM'e HIC bakmadan renk derinligini 1 dondururuyor.
    // Testi calistiran ortamda ayarli olabiliyorlar - olcum ilk denemede tam
    // bu yuzden 1 cikti ve test uygulama hakkinda yanlis bilgi verdi.
    // Bilincli olarak temizliyoruz: burada olculen sey UYGULAMANIN cocuga ne
    // bildirdigi, testi calistiran kabugun tercihi degil.
    //
    // Uygulamanin kendisi bunlari temizlemiyor: kullanici NO_COLOR ayarladiysa
    // bunu kastediyor demektir.
    cmd.env_remove("NO_COLOR");
    cmd.env_remove("NODE_DISABLE_COLORS");
    cmd.env_remove("FORCE_COLOR");

    let mut pty = PtyHarness::spawn(cmd);
    assert!(
        pty.sync_prompt(Duration::from_secs(40)),
        "istem hazir olmadi. Son cikti:\n{}",
        pty.tail()
    );

    // Isaret bilincli olarak parcali yaziliyor ("NT" + "COLOR"): kabuk yazilan
    // komutu ekrana yansitiyor, tek parca olsa yansimayi cikti sanardik.
    pty.send_line(
        "node -e \"const s=process.stdout; \
console.log('NT'+'COLOR', !!s.isTTY, s.getColorDepth ? s.getColorDepth() : 0, \
process.env.TERM, process.env.COLORTERM)\"",
    );

    assert!(
        pty.wait_for("NTCOLOR ", Duration::from_secs(40)),
        "node cikti vermedi. Son cikti:\n{}",
        pty.tail()
    );

    let clean = strip_ansi(&pty.buffer);
    let at = clean.rfind("NTCOLOR ").expect("isaret");
    let rest = &clean[at + "NTCOLOR ".len()..];
    let line = rest.lines().next().unwrap_or("").trim();
    let fields: Vec<&str> = line.split_whitespace().collect();
    assert!(
        fields.len() >= 4,
        "beklenmeyen cikti bicimi: {line:?}\nSon cikti:\n{}",
        pty.tail()
    );

    let is_tty = fields[0];
    let depth: u32 = fields[1].parse().unwrap_or(0);
    let term = fields[2];
    let colorterm = fields[3];

    assert_eq!(
        is_tty, "true",
        "cocuk surec stdout'u TTY gormuyor - hicbir arac renk uretmez. Cikti: {line:?}"
    );
    // 1 = renk yok, 4 = 16 renk, 8 = 256 renk, 24 = truecolor.
    assert!(
        depth >= 8,
        "renk derinligi {depth} - arac 256 renk bile kullanamaz. Cikti: {line:?}"
    );
    assert_eq!(term, "xterm-256color", "TERM cocuga ulasmamis: {line:?}");
    assert_eq!(colorterm, "truecolor", "COLORTERM cocuga ulasmamis: {line:?}");
}

/// Komut onerisi istendiginde entegrasyon KIRILMAMALI.
///
/// PSReadLine tahmini yalnizca 2.2+ surumunde var; Windows PowerShell 5.1 ile
/// gelen 2.0 `Set-PSReadLineOption -PredictionSource` parametresini tanimiyor.
/// Betik bunu yakalamazsa yuklenirken hata verir ve entegrasyonun TAMAMI
/// (komut gecmisi, cikis kodu, dizin bildirimi) sessizce olur - kullanici
/// yalnizca "gecmis bos" diye gorur, sebebini gormez.
///
/// Bu yuzden testi tahmini DESTEKLEMEYEN kabukla calistiriyoruz: burada
/// onemli olan onerinin gorunmesi degil, istegin zarar vermemesi.
#[test]
fn oneri_istegi_eski_psreadline_ile_entegrasyonu_bozmuyor() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };

    let mut cmd = powershell_entegre(&powershell, &script_path("nterminal.ps1"));
    cmd.env("TERM", "xterm-256color");
    cmd.env("NTERMINAL", "1");
    // Arayuzun varsayilani: liste gorunumu.
    cmd.env("NTERMINAL_PREDICTION", "list");

    let mut pty = PtyHarness::spawn(cmd);

    // Istem isaretleri: entegrasyon ayakta mi?
    assert!(
        pty.wait_for("]133;A", Duration::from_secs(40)),
        "oneri istendiginde OSC 133;A gelmedi - betik yuklenirken hata vermis olabilir. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        pty.wait_for("]133;B", Duration::from_secs(20)),
        "oneri istendiginde OSC 133;B gelmedi. Son cikti:\n{}",
        pty.tail()
    );

    // Durum arayuze bildirilmis olmali. Hangi deger geldigi makineye bagli
    // (PSReadLine 2.2+ varsa 'list'/'inline', yoksa 'unsupported'); onemli olan
    // bildirimin YAPILMASI - destek yokken arayuz ne yapilacagini soyluyor.
    //
    // Bu kontrol sync_prompt'tan ONCE: bildirim betik yuklenirken bir kez
    // gidiyor, sync_prompt ise tamponu temizliyor. Ilk denemede kontrol
    // sonraya kalmisti ve bildirim "gelmedi" gorunuyordu.
    assert!(
        pty.wait_for("]633;P;Prediction=", Duration::from_secs(20)),
        "oneri durumu bildirilmedi. Son cikti:\n{}",
        pty.tail()
    );

    let early = strip_ansi(&pty.buffer);
    let at = early.find("]633;P;Prediction=").unwrap() + "]633;P;Prediction=".len();
    let state: String = early[at..]
        .chars()
        .take_while(|c| c.is_ascii_alphabetic())
        .collect();
    assert!(
        ["list", "inline", "unsupported"].contains(&state.as_str()),
        "beklenmeyen oneri durumu: {state:?}"
    );
    eprintln!("oneri durumu: {state}");

    // Betikten hata sizmamis olmali; yukleme ciktisina bakiyoruz.
    for needle in [
        "PredictionSource",
        "ParameterBindingException",
        "CommandNotFoundException",
    ] {
        assert!(
            !early.contains(needle),
            "betik hata sizdirmis ({needle}). Son cikti:\n{}",
            pty.tail()
        );
    }

    // Komut kaydi da calismaya devam etmeli.
    assert!(pty.sync_prompt(Duration::from_secs(30)), "istem hazir olmadi");
    pty.send_line("Write-Output ONERI_TESTI");
    assert!(
        pty.wait_for("]633;E;Write-Output ONERI_TESTI", Duration::from_secs(20)),
        "komut metni bildirilmedi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        pty.wait_for("]133;D;0", Duration::from_secs(20)),
        "cikis kodu bildirilmedi. Son cikti:\n{}",
        pty.tail()
    );
}

/// Miras alinan "zaten yuklendim" nobetcisi entegrasyonu oldurmemeli.
///
/// BILDIRILEN HATA: dipteki komut kutusu hic acilmadi, istem ekranin USTUNDE
/// durdu ve `PS C:\...>` metni gorundu (blok basligi kipinde o satir bos
/// olmaliydi).
///
/// ZINCIR: `nterminal.ps1` kendini bir ortam degiskeniyle koruyor
/// (`if ($env:NTERMINAL_INTEGRATION_LOADED -eq '1') { return }`) ve `$env:`
/// GERCEK bir surec degiskeni yaziyor - o kabugun butun cocuklari miras
/// aliyor. Uygulama entegre bir N-Terminal sekmesinden baslatildiginda
/// (gelistirirken tipik: bir sekmede `npm start`) degisken uygulamanin
/// ortamina, oradan da actigi HER sekmeye geciyor. Betik ilk satirda geri
/// donuyor: istem sarmalayici yok, OSC 133 yok, `atPrompt` hic gelmiyor ve
/// kutu `resolveInputMode` geregi sonsuza kadar kapali kaliyor.
///
/// Test iki yonu birden olcuyor, cunku yalnizca biri kanit degil:
///   1. Nobetci mirasken entegrasyon GERCEKTEN olmuyor (hatanin mekanizmasi).
///   2. Silindiginde calisiyor (`PtyManager::spawn`in yaptigi is).
///
/// "Isaret gelmedi"yi zaman asimiyla DEGIL, pozitif bir bitis kosuluyla
/// olcuyoruz: kabuk bir komutu yankilayana kadar bekleyip tamponda OSC olup
/// olmadigina bakiyoruz. Yavas makinede zaman asimi yanlis gecerdi.
#[test]
fn entegrasyon_miras_alinan_nobetciye_takilmiyor() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let script = script_path("nterminal.ps1");
    assert!(script.is_file(), "entegrasyon betigi yok");

    // Uygulamanin sildigi liste ile buradaki olcum ayni kaynaktan.
    assert!(
        nterminal_lib::pty::CLEAR_INHERITED_ENV.contains(&"NTERMINAL_INTEGRATION_LOADED"),
        "nobetci silinenler listesinden dusmus: entegrasyon ic ice kabukta olur"
    );

    let baslat = |nobetci: Option<&str>| {
        let mut cmd = powershell_entegre(&powershell, &script);
        cmd.env("TERM", "xterm-256color");
        cmd.env("NTERMINAL", "1");
        match nobetci {
            Some(value) => cmd.env("NTERMINAL_INTEGRATION_LOADED", value),
            // `CommandBuilder` cocuga ayri bir ortam kuruyor; burada degiskeni
            // hic yazmamak "silinmis" durumun ta kendisi.
            None => {}
        }
        PtyHarness::spawn(cmd)
    };

    // 1) Nobetci mirasken: kabuk yasiyor ama entegrasyon kurulmuyor.
    let mut pty = baslat(Some("1"));
    pty.send_line("Write-Output NOBETCI_MIRAS");
    assert!(
        pty.wait_for("NOBETCI_MIRAS", Duration::from_secs(40)),
        "kabuk komutu yankilamadi, test kosum duzeniyle ilgili. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        !pty.buffer.contains("]133;"),
        "nobetci mirasken OSC 133 geldi: betigin korumasi degismis, bu testin \
         olctugu mekanizma artik gecerli degil. Son cikti:\n{}",
        pty.tail()
    );
    drop(pty);

    // 2) Nobetci yokken: entegrasyon kuruluyor. `PtyManager::spawn` her sekme
    //    icin tam olarak bu durumu hazirliyor.
    let mut temiz = baslat(None);
    assert!(
        temiz.wait_for("]133;B", Duration::from_secs(40)),
        "nobetci silinmisken bile entegrasyon kurulmadi. Son cikti:\n{}",
        temiz.tail()
    );
}

/// Testin kendi gecici klasoru; ayni adli eski bir kosunun kalintisi silinir.
fn gecici_klasor(ad: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("nterminal-{ad}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("gecici klasor acilamadi");
    dir
}

/// Gecici klasoru siler; kilit kalkana kadar birkac kez dener.
///
/// Kabuk olduruldukten hemen sonra yukledigi DLL'ler bir sure daha kilitli
/// kalabiliyor (ya da virus tarayicisi dosyayi tutuyor). Tek denemede silme
/// basarisiz oluyor ve her kosu %TEMP%'te bir PSReadLine kopyasi birakiyordu.
fn gecici_klasoru_sil(dir: &std::path::Path) {
    for _ in 0..20 {
        if std::fs::remove_dir_all(dir).is_ok() || !dir.exists() {
            return;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    eprintln!("gecici klasor silinemedi: {}", dir.display());
}

/// Klasoru alt klasorleriyle birlikte kopyalar.
fn kopyala(kaynak: &std::path::Path, hedef: &std::path::Path) {
    std::fs::create_dir_all(hedef).expect("hedef klasor acilamadi");
    for entry in std::fs::read_dir(kaynak).expect("kaynak okunamadi") {
        let entry = entry.expect("klasor girdisi");
        let to = hedef.join(entry.file_name());
        if entry.file_type().expect("dosya turu").is_dir() {
            kopyala(&entry.path(), &to);
        } else {
            std::fs::copy(entry.path(), &to).expect("dosya kopyalanamadi");
        }
    }
}

/// Betigin bildirdigi oneri durumu (`633;P;Prediction=<durum>`).
fn oneri_durumu(buffer: &str) -> Option<String> {
    let clean = strip_ansi(buffer);
    let at = clean.find("]633;P;Prediction=")? + "]633;P;Prediction=".len();
    Some(clean[at..].chars().take_while(|c| c.is_ascii_alphabetic()).collect())
}

/// Entegrasyon YURUTME ILKESINE takilmamali.
///
/// BILDIRILEN HATA: baska bir bilgisayara kurulan uygulamada dipte "Kabuk
/// baslatiliyor..." seridi hic kalkmadi, komut kutusu hic acilmadi.
///
/// KOK NEDEN: betik `-File` ile yukleniyordu ve `-File` yurutme ilkesine
/// tabi. Stok bir Windows istemcisinde ilke `Restricted`: kabuk "betik
/// calistirmak devre disi" deyip entegrasyonsuz isteme dusuyor, istem isareti
/// hic gelmiyor. Gelistirme makinesinde gorunmedi: orada grup ilkesi
/// `Unrestricted` koyuyor.
///
/// Test icin ilkeyi degistirmek sistem ayarini degistirmek olurdu. Onun
/// yerine neredeyse HER ilkede engellenen bir dosya kuruyoruz: internetten
/// indirilmis gibi isaretli (`Zone.Identifier`, ZoneId=3) bir kopya.
/// `RemoteSigned` ve `AllSigned` onu imzasiz diye, `Restricted` her betik gibi
/// reddediyor; `Unrestricted` calistirmadan once soruyor ve bos bir Enter
/// varsayilan cevabi (calistirma) seciyor. Yalnizca `Bypass` engellemiyor.
///
/// Iki yon birden, cunku yalnizca biri kanit degil:
///   1. `-File` bu dosyayi YUKLEMIYOR: hatanin mekanizmasi. Etkin ilke kabuga
///      soruluyor; Bypass'sa bu yon olculemez ve test bunu yazip geciyor.
///   2. Uygulamanin yukleyicisi AYNI dosyayi yukluyor: duzeltme.
#[test]
fn powershell_entegrasyonu_yurutme_ilkesine_takilmiyor() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let dir = gecici_klasor("ilke");
    let script = dir.join("nterminal.ps1");
    std::fs::copy(script_path("nterminal.ps1"), &script).expect("betik kopyalanamadi");
    // NTFS alternatif veri akisi: tarayicinin ve Explorer'in indirilen
    // dosyaya koydugu "Web'den geldi" isareti.
    std::fs::write(
        format!("{}:Zone.Identifier", script.display()),
        "[ZoneTransfer]\r\nZoneId=3\r\n",
    )
    .expect("Zone.Identifier yazilamadi (gecici klasor NTFS degil mi?)");

    // Testi baslatan kabugun `-ExecutionPolicy Bypass`i (scripts/run.mjs)
    // cocuga `PSExecutionPolicyPreference` olarak geciyor ve olculen ilkeyi
    // Bypass'a cekiyordu. Kullanicinin gordugu ilke bu degisken OLMADAN olan.
    let ilke_mirasini_sil =
        |cmd: &mut CommandBuilder| cmd.env_remove("PSExecutionPolicyPreference");

    // 1) Eski yol: -File.
    let mut cmd = CommandBuilder::new(&powershell);
    cmd.arg("-NoLogo");
    cmd.arg("-NoExit");
    cmd.arg("-File");
    cmd.arg(&script);
    for key in nterminal_lib::pty::CLEAR_INHERITED_ENV {
        cmd.env_remove(key);
    }
    ilke_mirasini_sil(&mut cmd);
    let mut eski = PtyHarness::spawn(cmd);
    // Unrestricted soruyorsa bos satir varsayilani (calistirma) seciyor; soru
    // yoksa istemde bos bir Enter zararsiz. Isaret parcali yaziliyor ki
    // yansiyan girdi cikti sanilmasin.
    eski.send_line("");
    eski.send_line("Write-Output ('ILKE=' + (Get-ExecutionPolicy) + '=BIT' + 'TI')");
    assert!(
        eski.wait_for("=BITTI", Duration::from_secs(40)),
        "kabuk komutu calistirmadi, test kosum duzeniyle ilgili. Son cikti:\n{}",
        eski.tail()
    );
    let clean = strip_ansi(&eski.buffer);
    let ilke: String = clean
        .match_indices("ILKE=")
        .map(|(at, _)| &clean[at + "ILKE=".len()..])
        .find_map(|rest| {
            let name: String = rest.chars().take_while(|c| c.is_ascii_alphabetic()).collect();
            rest[name.len()..].starts_with("=BITTI").then_some(name)
        })
        .expect("etkin ilke okunamadi");
    if ilke == "Bypass" {
        eprintln!("etkin ilke Bypass: isaretli dosya -File ile de yuklenir, mekanizma olculemedi");
    } else {
        assert!(
            !eski.buffer.contains("]133;"),
            "ilke {ilke} iken -File isaretli dosyayi yukledi: bu testin olctugu mekanizma \
             artik gecerli degil. Son cikti:\n{}",
            eski.tail()
        );
        eprintln!("etkin ilke {ilke}: -File isaretli dosyayi yuklemedi (beklenen)");
    }
    drop(eski);

    // 2) Uygulamanin yolu: ayni dosya, ayni ilke.
    let mut cmd = powershell_entegre(&powershell, &script);
    ilke_mirasini_sil(&mut cmd);
    let mut yeni = PtyHarness::spawn(cmd);
    assert!(
        yeni.wait_for("]133;B", Duration::from_secs(40)),
        "yukleyici isaretli dosyayi yukleyemedi (ilke {ilke}). Son cikti:\n{}",
        yeni.tail()
    );
    assert!(
        !yeni.buffer.contains("Integration=failed"),
        "yukleyici hata bildirdi. Son cikti:\n{}",
        yeni.tail()
    );
    drop(yeni);
    gecici_klasoru_sil(&dir);
}

/// Yukleyici betigi yukleyemezse arayuze SOYLUYOR.
///
/// Soylemeseydi arayuz sekmeyi hala entegre sayar ve "Kabuk baslatiliyor..."
/// seridi yine sonsuza kadar kalirdi - yukaridaki hatanin ta kendisi. Kabuk
/// ayakta kalmali: kullanici duz terminalde calismaya devam edebilmeli.
#[test]
fn powershell_yukleyici_hatayi_bildiriyor() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let yok = std::env::temp_dir().join("nterminal-olmayan-klasor").join("nterminal.ps1");
    let mut pty = PtyHarness::spawn(powershell_entegre(&powershell, &yok));
    assert!(
        pty.wait_for("]633;P;Integration=failed", Duration::from_secs(40)),
        "yukleyici hatayi bildirmedi. Son cikti:\n{}",
        pty.tail()
    );
    pty.send_line("Write-Output ('KABUK' + '_AYAKTA')");
    assert!(
        pty.wait_for("KABUK_AYAKTA", Duration::from_secs(20)),
        "hatadan sonra kabuk komut calistirmiyor. Son cikti:\n{}",
        pty.tail()
    );
}

/// Baslatma komutu kullanicinin gecmisinde kalmamali.
///
/// `-Command` metni oturum gecmisine yaziliyor (`-File` yazilmiyordu): kalsa
/// kullanicinin `Get-History`sinde 1 numarada yukleyici durur ve PSReadLine
/// yokken betigin gecmis yedegi onu kullanicinin ilk komutu sanip bildirirdi.
/// Betik ilk istemde siliyor.
#[test]
fn powershell_baslatma_komutu_gecmiste_kalmiyor() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let mut pty =
        PtyHarness::spawn(powershell_entegre(&powershell, &script_path("nterminal.ps1")));
    assert!(
        pty.sync_prompt(Duration::from_secs(40)),
        "istem hazir olmadi. Son cikti:\n{}",
        pty.tail()
    );
    // Calisan komut gecmise ancak bitince giriyor; bos Enter'lar hic girmiyor.
    pty.send_line("Write-Output ('GECMIS=' + @(Get-History).Count + '=S' + 'ON')");
    assert!(
        pty.wait_for("=SON", Duration::from_secs(20)),
        "komut cikti vermedi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        strip_ansi(&pty.buffer).contains("GECMIS=0=SON"),
        "baslatma komutu oturum gecmisinde kalmis. Son cikti:\n{}",
        pty.tail()
    );
}

/// PSReadLine modulu acilista yuklenemezse betik onu DLL'den yukluyor.
///
/// `Restricted` ilkede uygulamanin PSReadLine'i de yuklenemiyor: modulun kok
/// dosyasi `PSReadLine.psm1` bir betik ve ilke onu engelliyor. PSReadLine
/// olmadan `PSConsoleHostReadLine` kancasi yok; komut baslangici (133;C) Enter
/// aninda degil, komut BITTIKTEN sonra gecmis yedeginden geliyor ve arayuz o
/// arada kutuyu calisan komutun ustunde acik tutuyor.
///
/// Ilkeyi degistirmek yerine modulun bir kopyasini kurup `.psm1`ini ilk
/// satirda hata atan bir dosyayla degistiriyoruz: kabugun acilistaki yuklemesi
/// ayni yerde, kok modulde dusuyor.
///
/// Iki yon: yedek degiskeni yokken kanca gercekten kurulamiyor (mekanizma:
/// 133;C ciktidan SONRA geliyor), varken betik PSReadLine'i yukluyor, oneri
/// aciliyor ve 133;C ciktidan ONCE geliyor (duzeltme).
#[test]
fn psreadline_yuklenemezse_betik_dllden_yukluyor() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let kaynak = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("shell-integration")
        .join("modules")
        .join("PSReadLine");
    let dir = gecici_klasor("psrl");
    let psrl = dir.join("modules").join("PSReadLine");
    kopyala(&kaynak, &psrl);
    std::fs::write(psrl.join("PSReadLine.psm1"), "throw 'NTERMINAL_TEST: psm1 engellendi'\r\n")
        .expect("psm1 yazilamadi");

    let baslat = |yedek: bool| {
        let mut cmd = powershell_entegre(&powershell, &script_path("nterminal.ps1"));
        cmd.env("NTERMINAL_PREDICTION", "list");
        // pty.rs'teki gibi: uygulamanin modul klasoru arama yolunun BASINDA.
        let mevcut = std::env::var("PSModulePath").unwrap_or_default();
        cmd.env("PSModulePath", format!("{};{mevcut}", dir.join("modules").display()));
        if yedek {
            cmd.env(
                nterminal_lib::pty::PSREADLINE_DLL_ENV,
                psrl.join("Microsoft.PowerShell.PSReadLine2.dll"),
            );
        }
        PtyHarness::spawn(cmd)
    };

    // Komut ciktisi ile 133;C'nin sirasi: kanca varsa C Enter aninda, ciktidan
    // once geliyor; yoksa gecmis yedegi onu bir sonraki istemde gonderiyor.
    // Isaret parcali yaziliyor ki yansiyan girdi cikti sanilmasin.
    let c_ciktidan_once = |pty: &mut PtyHarness| {
        assert!(pty.sync_prompt(Duration::from_secs(30)), "istem hazir olmadi");
        pty.send_line("Start-Sleep -Milliseconds 300; Write-Output ('KANCA' + '_OK')");
        assert!(
            pty.wait_for("KANCA_OK", Duration::from_secs(20))
                && pty.wait_for("]133;D", Duration::from_secs(20)),
            "komut tamamlanmadi. Son cikti:\n{}",
            pty.tail()
        );
        let c = pty.buffer.find("]133;C").expect("133;C hic gelmedi");
        c < pty.buffer.find("KANCA_OK").unwrap()
    };

    // 1) Yedek yok: PSReadLine yuklenemiyor ve kanca kurulamiyor.
    let mut pty = baslat(false);
    assert!(
        pty.wait_for("]133;B", Duration::from_secs(40)),
        "entegrasyon kurulmadi. Son cikti:\n{}",
        pty.tail()
    );
    assert_eq!(
        oneri_durumu(&pty.buffer).as_deref(),
        Some("unsupported"),
        "bozuk modulle PSReadLine yine de yuklenmis: bu testin olctugu durum olusmuyor. \
         Son cikti:\n{}",
        pty.tail()
    );
    // Gecmis yedegi devredeyken baslatma komutu ilk "komut" olarak gitmemeli.
    assert!(
        !pty.buffer.contains(nterminal_lib::pty::POWERSHELL_SCRIPT_ENV),
        "baslatma komutu kullanici komutu olarak bildirildi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        !c_ciktidan_once(&mut pty),
        "PSReadLine yokken kanca calismis: mekanizma degismis. Son cikti:\n{}",
        pty.tail()
    );
    drop(pty);

    // 2) Yedek var: betik DLL'i yukluyor.
    let mut pty = baslat(true);
    assert!(
        pty.wait_for("]633;P;Prediction=", Duration::from_secs(40)),
        "oneri durumu bildirilmedi. Son cikti:\n{}",
        pty.tail()
    );
    assert_eq!(
        oneri_durumu(&pty.buffer).as_deref(),
        Some("list"),
        "yedek PSReadLine'i yukleyemedi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        c_ciktidan_once(&mut pty),
        "yedekle yuklenen PSReadLine'da kanca Enter aninda bildirmiyor. Son cikti:\n{}",
        pty.tail()
    );
    drop(pty);
    gecici_klasoru_sil(&dir);
}

// ------------------------------------------ git mesaj duzenleyicisi (Unix)
//
// BILDIRILEN: "git pull dedigimde komut yazin kisminda degil ust kisimda :q!
// yazmak gerekiyor." git birlestirme mesaji icin vi aciyordu. GIT_EDITOR
// yardimci betige gidiyor (`nterminal-edit.sh`): betik dosya yolunu OSC 633
// ile bildiriyor, uygulamanin onayini ve sonucunu bekliyor. Bu testler betigi
// gercek bir `git merge` icinde, gercek bir PTY'de suruyor; uygulamanin
// yerine biz yaniti yaziyoruz.
//
// git kullanicinin ayarlarini gormuyor (GIT_CONFIG_GLOBAL=/dev/null, HOME
// gecici klasor): kendi core.editor'u ya da imzalama ayari testi bozmasin.

/// Birlestirme commit'i gerektiren bir depo: `ozellik` dali main'den
/// ayrisiyor, hizli ileri sarma yok. git mesaj icin duzenleyici aciyor.
#[cfg(unix)]
fn ayrisan_depo(kok: &std::path::Path) -> PathBuf {
    let depo = kok.join("depo");
    std::fs::create_dir_all(&depo).unwrap();
    let git = |args: &[&str]| {
        let out = std::process::Command::new("git")
            .args(args)
            .current_dir(&depo)
            .env("HOME", kok)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .output()
            .expect("git calistirilamadi");
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    git(&["init", "-q", "-b", "main"]);
    git(&["config", "user.name", "Test"]);
    git(&["config", "user.email", "test@example.com"]);
    git(&["config", "commit.gpgsign", "false"]);
    std::fs::write(depo.join("a.txt"), "a\n").unwrap();
    git(&["add", "."]);
    git(&["commit", "-qm", "ilk"]);
    git(&["checkout", "-qb", "ozellik"]);
    std::fs::write(depo.join("b.txt"), "b\n").unwrap();
    git(&["add", "."]);
    git(&["commit", "-qm", "ozellik"]);
    git(&["checkout", "-q", "main"]);
    std::fs::write(depo.join("c.txt"), "c\n").unwrap();
    git(&["add", "."]);
    git(&["commit", "-qm", "ana"]);
    depo
}

/// Deponun son commit'inin konu satiri.
#[cfg(unix)]
fn son_konu(kok: &std::path::Path, depo: &std::path::Path) -> String {
    let out = std::process::Command::new("git")
        .args(["log", "-1", "--format=%s"])
        .current_dir(depo)
        .env("HOME", kok)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .expect("git log");
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// `git merge ozellik`i yardimci betikle PTY'de baslatir. `ek` ortam
/// degiskenleri (yedek ya da kullanicinin kendi duzenleyicisi) icin.
#[cfg(unix)]
fn birlestir(kok: &std::path::Path, depo: &std::path::Path, ek: &[(&str, &str)]) -> PtyHarness {
    let yardimci = script_path("nterminal-edit.sh");
    let mut cmd = CommandBuilder::new("/bin/bash");
    cmd.args(["--norc", "--noprofile", "-c", "git merge ozellik; echo CIKIS=$?"]);
    cmd.cwd(depo);
    cmd.env("HOME", kok);
    cmd.env("HISTFILE", kok.join(".hist"));
    cmd.env("TERM", "xterm-256color");
    cmd.env("GIT_CONFIG_GLOBAL", "/dev/null");
    cmd.env("GIT_CONFIG_NOSYSTEM", "1");
    // Yol tek tirnakta: macOS'taki gercek kurulum yolunda bosluk var.
    cmd.env("GIT_EDITOR", format!("bash '{}'", yardimci.display()));
    // Calistiranin ortamindaki tercih betigi baska yola sokmasin.
    cmd.env_remove("EDITOR");
    cmd.env_remove("VISUAL");
    for (k, v) in ek {
        cmd.env(k, v);
    }
    PtyHarness::spawn(cmd)
}

/// OSC 633;P;EditFile degerini (kacislari cozulmus) okur.
#[cfg(unix)]
fn istenen_dosya(buffer: &str) -> Option<String> {
    let start = buffer.find("]633;P;EditFile=")? + "]633;P;EditFile=".len();
    let end = buffer[start..].find('\u{7}')? + start;
    Some(buffer[start..end].replace("\\x3B", ";").replace("\\\\", "\\"))
}

/// Yedek ya da kullanicinin duzenleyicisi yerine gecen betik: mesaji yaziyor.
#[cfg(unix)]
fn sahte_duzenleyici(kok: &std::path::Path, mesaj: &str) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let yol = kok.join(format!("duzenleyici-{}.sh", mesaj.len()));
    std::fs::write(&yol, format!("#!/bin/sh\nprintf '%s\\n' '{mesaj}' > \"$1\"\n")).unwrap();
    std::fs::set_permissions(&yol, std::fs::Permissions::from_mode(0o755)).unwrap();
    yol
}

#[cfg(unix)]
impl PtyHarness {
    fn send_raw(&mut self, bytes: &[u8]) {
        self.writer.write_all(bytes).expect("yazma");
        self.writer.flush().expect("flush");
    }
}

#[cfg(unix)]
#[test]
fn git_duzenleyicisi_mesaji_uygulamaya_soruyor_onayla_commit_olusuyor() {
    let kok = gecici_klasor("git-onay");
    let depo = ayrisan_depo(&kok);
    let mut pty = birlestir(&kok, &depo, &[]);

    assert!(
        pty.wait_for("]633;P;EditFile=", Duration::from_secs(20)),
        "betik uygulamaya sormadi. Son cikti:\n{}",
        pty.tail()
    );
    let dosya = istenen_dosya(&pty.buffer).expect("dosya yolu okunamadi");
    // Uygulama dosyayi kendi surecinden okuyor: yol mutlak olmali.
    assert!(dosya.starts_with('/') && dosya.ends_with("MERGE_MSG"), "yol: {dosya}");
    let hazir = std::fs::read_to_string(&dosya).unwrap();
    assert!(hazir.starts_with("Merge branch 'ozellik'"), "git'in hazir mesaji: {hazir:?}");

    pty.send_raw(b"ack\n");
    std::fs::write(&dosya, "Birlestirme: test\n\n# yorum\n").unwrap();
    pty.send_raw(b"ok\n");
    assert!(
        pty.wait_for("CIKIS=0", Duration::from_secs(20)),
        "git devam etmedi. Son cikti:\n{}",
        pty.tail()
    );
    assert_eq!(son_konu(&kok, &depo), "Birlestirme: test");
    // Yanit satirlari yanki kapaliyken yazildi: ekranda gorunmemeli.
    assert!(!pty.buffer.contains("ack\r\n"), "onay ekrana yansidi:\n{}", pty.tail());
    drop(pty);
    gecici_klasoru_sil(&kok);
}

#[cfg(unix)]
#[test]
fn git_duzenleyicisi_iptalde_birlestirmeyi_birakiyor() {
    let kok = gecici_klasor("git-iptal");
    let depo = ayrisan_depo(&kok);
    let mut pty = birlestir(&kok, &depo, &[]);
    assert!(pty.wait_for("]633;P;EditFile=", Duration::from_secs(20)), "{}", pty.tail());

    pty.send_raw(b"ack\n");
    pty.send_raw(b"cancel\n");
    assert!(pty.wait_for("CIKIS=", Duration::from_secs(20)), "{}", pty.tail());
    assert!(!pty.buffer.contains("CIKIS=0"), "iptalde git basarili cikti:\n{}", pty.tail());
    assert_eq!(son_konu(&kok, &depo), "ana", "iptalde birlestirme commit'i olustu");
    drop(pty);
    gecici_klasoru_sil(&kok);
}

#[cfg(unix)]
#[test]
fn git_duzenleyicisi_onay_gelmezse_yedege_dusuyor() {
    // Ozelligi bilmeyen bir uygulama (ya da eski surum) hic yanit vermez: betik
    // 2 sn sonra git'in kendi duzenleyicisini aciyor, git takilip kalmiyor.
    let kok = gecici_klasor("git-yedek");
    let depo = ayrisan_depo(&kok);
    let yedek = sahte_duzenleyici(&kok, "yedek duzenleyici");
    let yedek_yol = yedek.to_string_lossy().to_string();
    let mut pty = birlestir(&kok, &depo, &[("NTERMINAL_FALLBACK_EDITOR", yedek_yol.as_str())]);
    assert!(pty.wait_for("]633;P;EditFile=", Duration::from_secs(20)), "{}", pty.tail());
    assert!(
        pty.wait_for("CIKIS=0", Duration::from_secs(20)),
        "yedek duzenleyici calismadi. Son cikti:\n{}",
        pty.tail()
    );
    assert_eq!(son_konu(&kok, &depo), "yedek duzenleyici");
    drop(pty);
    gecici_klasoru_sil(&kok);
}

#[cfg(unix)]
#[test]
fn git_duzenleyicisi_kullanicinin_kendi_duzenleyicisine_saygi_gosteriyor() {
    // EDITOR (ya da VISUAL, core.editor) ayarlamis kullanici kendi
    // duzenleyicisini istiyor: betik uygulamaya hic sormuyor.
    let kok = gecici_klasor("git-kendi");
    let depo = ayrisan_depo(&kok);
    let kendi = sahte_duzenleyici(&kok, "kendi duzenleyicim");
    let kendi_yol = kendi.to_string_lossy().to_string();
    let mut pty = birlestir(&kok, &depo, &[("EDITOR", kendi_yol.as_str())]);
    assert!(
        pty.wait_for("CIKIS=0", Duration::from_secs(20)),
        "kullanicinin duzenleyicisi calismadi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(!pty.buffer.contains("633;P;EditFile"), "betik yine de uygulamaya sordu");
    assert_eq!(son_konu(&kok, &depo), "kendi duzenleyicim");
    drop(pty);
    gecici_klasoru_sil(&kok);
}

// ------------------------------------------------------------ isaret anahtari
//
// ACIK: kabuk isaretleri dogrulanmiyordu. Terminale basilan her metin (`cat`
// ile acilan dosya, uzak sunucunun ciktisi) ayni dizileri gonderip gecmise
// sahte komut yazdirabiliyor, rastgele bir dosya icin duzenleyici
// actirabiliyordu. Uygulama her kabuga bir anahtar veriyor (NTERMINAL_NONCE);
// betikler onu her dizinin SON alani olarak ekliyor, arayuz anahtarsiz diziyi
// saymiyor (bkz. src/lib/osc.ts `newMarkKey`).
//
// Tek bir dizinin anahtarsiz kalmasi o diziyi sessizce oldurur: arayuz atiyor,
// hata cikmiyor. Buradaki testler gercek kabukta BUTUN dizilere bakiyor.

const ANAHTAR: &str = "0123456789abcdef0123456789abcdef";

/// Tampondaki OSC 133 / 633 / 7 dizilerinin yukleri. BEL ya da ST (`ESC \`)
/// ile biteni okur; sonu henuz gelmemis yarim diziyi atlar.
fn isaret_yukleri(buffer: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = buffer;
    while let Some(start) = rest.find("\u{1b}]") {
        rest = &rest[start + 2..];
        let end = match (rest.find('\u{7}'), rest.find("\u{1b}\\")) {
            (Some(a), Some(b)) => a.min(b),
            (Some(a), None) => a,
            (None, Some(b)) => b,
            (None, None) => break,
        };
        let body = &rest[..end];
        if body.starts_with("133;") || body.starts_with("633;") || body.starts_with("7;") {
            out.push(body.to_string());
        }
        rest = &rest[end..];
    }
    out
}

/// Anahtarla BITMEYEN diziler; bos olmali.
fn anahtarsiz_isaretler(buffer: &str) -> Vec<String> {
    let son = format!(";{ANAHTAR}");
    isaret_yukleri(buffer).into_iter().filter(|y| !y.ends_with(&son)).collect()
}

#[test]
fn powershell_isaretleri_anahtari_tasiyor() {
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let script = script_path("nterminal.ps1");
    let mut cmd = powershell_entegre(&powershell, &script);
    cmd.env("TERM", "xterm-256color");
    cmd.env("NTERMINAL", "1");
    cmd.env("NTERMINAL_NONCE", ANAHTAR);
    let mut pty = PtyHarness::spawn(cmd);

    // Ilk istem: acilis bildirimleri (oneri durumu, blok basligi), dizin,
    // D, A ve B. Hepsi anahtarli olmali.
    assert!(
        pty.wait_for(&format!("]133;B;{ANAHTAR}"), Duration::from_secs(40)),
        "anahtarli 133;B gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    let ilk = isaret_yukleri(&pty.buffer);
    assert!(ilk.len() >= 4, "ilk istemde beklenen diziler yok: {ilk:?}");
    assert_eq!(anahtarsiz_isaretler(&pty.buffer), Vec::<String>::new(), "ilk istemde anahtarsiz dizi");

    // Komut dongusu: komut metni (E), basladi (C), bitti (D), yeni istem.
    assert!(
        pty.sync_prompt(Duration::from_secs(30)),
        "kabuk girdiyi okumaya baslamadi. Son cikti:\n{}",
        pty.tail()
    );
    pty.send_line("Write-Output anahtar-testi");
    assert!(
        pty.wait_for(&format!("]133;D;0;{ANAHTAR}"), Duration::from_secs(25)),
        "anahtarli 133;D;0 gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    assert!(
        pty.wait_for(&format!("]133;B;{ANAHTAR}"), Duration::from_secs(25)),
        "komuttan sonraki istem gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    let yukler = isaret_yukleri(&pty.buffer);
    assert!(
        yukler.contains(&format!("633;E;Write-Output anahtar-testi;{ANAHTAR}")),
        "komut metni anahtarsiz ya da yok: {yukler:?}"
    );
    assert!(yukler.contains(&format!("133;C;{ANAHTAR}")), "133;C anahtarsiz ya da yok: {yukler:?}");
    assert_eq!(anahtarsiz_isaretler(&pty.buffer), Vec::<String>::new(), "komut dongusunde anahtarsiz dizi");
}

#[test]
fn powershell_yukleyici_hatasi_anahtari_tasiyor() {
    // Betik yuklenemedi: bildirim yukleyicinin KENDISINDEN geliyor, betikten
    // degil. Anahtarsiz olsaydi arayuz onu atar, serit 5 sn daha beklerdi.
    let Some(powershell) = find_powershell() else {
        eprintln!("powershell.exe yok, test atlandi");
        return;
    };
    let yok = std::env::temp_dir().join("nterminal-olmayan-klasor").join("nterminal.ps1");
    let mut cmd = powershell_entegre(&powershell, &yok);
    cmd.env("NTERMINAL_NONCE", ANAHTAR);
    let mut pty = PtyHarness::spawn(cmd);
    assert!(
        pty.wait_for(&format!("]633;P;Integration=failed;{ANAHTAR}"), Duration::from_secs(40)),
        "hata bildirimi anahtarsiz. Son cikti:\n{}",
        pty.tail()
    );
}

#[test]
fn cmd_isaretleri_anahtari_tasiyor() {
    let Some(cmd_exe) = find_cmd() else {
        eprintln!("cmd.exe yok, test atlandi");
        return;
    };
    let script = script_path("nterminal.cmd");

    let mut cmd = CommandBuilder::new(&cmd_exe);
    cmd.arg("/K");
    cmd.arg(&script);
    cmd.env("NTERMINAL_NONCE", ANAHTAR);
    for key in nterminal_lib::pty::CLEAR_INHERITED_ENV {
        cmd.env_remove(key);
    }
    let mut pty = PtyHarness::spawn(cmd);
    assert!(
        pty.wait_for(&format!("]133;B;{ANAHTAR}"), Duration::from_secs(30)),
        "anahtarli 133;B gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    // PROMPT'taki bes dizi: D, dizin (633 ve OSC 7), A, B.
    let ilk = isaret_yukleri(&pty.buffer);
    assert!(ilk.len() >= 5, "istemde beklenen diziler yok: {ilk:?}");
    assert_eq!(anahtarsiz_isaretler(&pty.buffer), Vec::<String>::new(), "cmd isteminde anahtarsiz dizi");
    // Dizin kacissiz (`$P`); anahtar yine SON alan.
    assert!(
        ilk.iter().any(|y| y.starts_with("633;P;Cwd=") && y.ends_with(&format!(";{ANAHTAR}"))),
        "dizin bildirimi anahtarsiz ya da yok: {ilk:?}"
    );
}

#[test]
fn cmd_anahtar_yokken_diziler_eksiz() {
    // Betik uygulama disinda yuklendi: `%NTERM_KEY%` bos acilmali, dizinin
    // sonunda bos bir alan ya da degiskenin adi kalmamali.
    let Some(cmd_exe) = find_cmd() else {
        eprintln!("cmd.exe yok, test atlandi");
        return;
    };
    let script = script_path("nterminal.cmd");
    let mut cmd = CommandBuilder::new(&cmd_exe);
    cmd.arg("/K");
    cmd.arg(&script);
    cmd.env_remove("NTERMINAL_NONCE");
    for key in nterminal_lib::pty::CLEAR_INHERITED_ENV {
        cmd.env_remove(key);
    }
    let mut pty = PtyHarness::spawn(cmd);
    assert!(
        pty.wait_for("]133;B", Duration::from_secs(30)),
        "133;B gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    // B'nin sonlandiricisi da gelsin: yarim dizi sayilmiyor.
    let _ = pty.wait_for("]133;B\u{1b}\\", Duration::from_secs(5));
    let yukler = isaret_yukleri(&pty.buffer);
    for beklenen in ["133;D", "133;A", "133;B"] {
        assert!(yukler.iter().any(|y| y == beklenen), "{beklenen} eksiz gelmedi: {yukler:?}");
    }
}

#[cfg(unix)]
#[test]
fn git_duzenleyicisi_istegi_anahtari_tasiyor() {
    // Duzenleme istegi git'in cocugundan geliyor; anahtar ona ortamdan
    // ulasiyor (kabuk degiskeni disa aktarilmis birakiyor). Anahtarsiz istek
    // arayuzde sayilmiyor: ciktinin icine gomulu sahte bir EditFile rastgele
    // bir dosya icin duzenleyici actirabiliyordu.
    let kok = gecici_klasor("git-anahtar");
    let depo = ayrisan_depo(&kok);
    let mut pty = birlestir(&kok, &depo, &[("NTERMINAL_NONCE", ANAHTAR)]);
    assert!(
        pty.wait_for(&format!(";{ANAHTAR}\u{7}"), Duration::from_secs(20)),
        "anahtarli istek gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    let yukler = isaret_yukleri(&pty.buffer);
    let istek = yukler
        .iter()
        .find(|y| y.starts_with("633;P;EditFile="))
        .unwrap_or_else(|| panic!("duzenleme istegi yok: {yukler:?}"));
    assert!(istek.ends_with(&format!("MERGE_MSG;{ANAHTAR}")), "istek: {istek}");

    pty.send_raw(b"ack\n");
    pty.send_raw(b"cancel\n");
    assert!(
        pty.wait_for("CIKIS=", Duration::from_secs(20)),
        "git iptalden sonra donmedi. Son cikti:\n{}",
        pty.tail()
    );
    drop(pty);
    gecici_klasoru_sil(&kok);
}

#[cfg(unix)]
#[test]
fn git_duzenleyicisi_anahtar_yokken_istegi_eksiz_gonderiyor() {
    let kok = gecici_klasor("git-anahtarsiz");
    let depo = ayrisan_depo(&kok);
    // Kosan ortamdan miras gelmesin (testler bir N-Terminal sekmesinden
    // calistirilabilir).
    let mut pty = birlestir(&kok, &depo, &[("NTERMINAL_NONCE", "")]);
    assert!(
        pty.wait_for("MERGE_MSG\u{7}", Duration::from_secs(20)),
        "eksiz istek gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    pty.send_raw(b"ack\n");
    pty.send_raw(b"cancel\n");
    let _ = pty.wait_for("CIKIS=", Duration::from_secs(20));
    drop(pty);
    gecici_klasoru_sil(&kok);
}

// ------------------------------------------------- Git Bash'in klasoru
//
// HATA: betik `$PWD`yi oldugu gibi (`/c/Users/x`) bildiriyordu. Windows o yolu
// tanimiyor: uygulama yeniden acildiginda Git Bash sekmesi "klasor yok" sayilip
// ev klasorunde aciliyor, Sessions bolumu de onu projesine baglayamiyordu.

/// `komut`tan sonraki istemin bildirdigi klasor: (OSC 633, OSC 7).
#[cfg(windows)]
fn klasor_bildirimi(pty: &mut PtyHarness, komut: &str) -> (String, String) {
    pty.buffer.clear();
    pty.send_line(komut);
    assert!(
        pty.wait_for("]133;B", Duration::from_secs(25)),
        "`{komut}` sonrasi istem gelmedi. Son cikti:\n{}",
        pty.tail()
    );
    let yukler = isaret_yukleri(&pty.buffer);
    let son = |on: &str| {
        yukler.iter().rev().find_map(|y| y.strip_prefix(on)).unwrap_or_default().to_string()
    };
    // `file://MAKINE/C:/x`: arayuz makine adini atip ayiricilari ceviriyor
    // (`cwdCandidatesFromFileUri`).
    let uri = son("7;file://");
    let yol7 = uri.split_once('/').map(|(_, y)| y.replace('/', SEP)).unwrap_or_default();
    (son("633;P;Cwd=").replace("\\\\", SEP), yol7)
}

#[cfg(windows)]
#[test]
fn bash_klasoru_windows_yoluyla_bildiriyor() {
    let Some(bash) = find_git_bash() else {
        eprintln!("Git Bash yok, test atlandi");
        return;
    };
    // %TEMP% DEGIL: Git Bash onu `/tmp` diye bagliyor, surucu yolu denenmezdi.
    let kok = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("bash klas\u{f6}r\u{fc}");
    gecici_klasoru_sil(&kok);
    std::fs::create_dir_all(kok.join("gercek").join("alt")).expect("klasor acilamadi");
    // Baglantili klasor (junction); `mklink /J` yonetici hakki istemiyor.
    let baglandi = std::process::Command::new("cmd")
        .args(["/c", "mklink", "/J"])
        .arg(kok.join("baglanti"))
        .arg(kok.join("gercek"))
        .output()
        .expect("mklink calismadi");
    assert!(baglandi.status.success(), "{}", String::from_utf8_lossy(&baglandi.stderr));

    let mut cmd = CommandBuilder::new(&bash);
    cmd.arg("--init-file");
    cmd.arg(msys_path(&script_path("nterminal.sh")));
    cmd.arg("-i");
    cmd.env("TERM", "xterm-256color");
    cmd.env("HISTFILE", "");
    for key in nterminal_lib::pty::CLEAR_INHERITED_ENV {
        cmd.env_remove(key);
    }
    cmd.cwd(kok.join("baglanti"));
    let mut pty = PtyHarness::spawn(cmd);
    assert!(
        pty.sync_prompt(Duration::from_secs(40)),
        "kabuk girdiyi okumaya baslamadi. Son cikti:\n{}",
        pty.tail()
    );

    // Baglantinin KENDI adi korunuyor (`pwd -W` hedefini verirdi): kilitli
    // sekme "klasoru degisti" sanilip her acilista geri cagrilirdi.
    for (komut, alt) in [
        ("cd .", "baglanti"),
        ("cd alt", "baglanti\\alt"),
        ("cd ../../gercek/alt", "gercek\\alt"),
    ] {
        let (yol, yol7) = klasor_bildirimi(&mut pty, komut);
        // Sonraki acilisin denetimi: `pty.rs` klasoru `is_dir` ile suzuyor.
        assert!(std::path::Path::new(&yol).is_dir(), "`{komut}`: Windows'ta boyle bir klasor yok: {yol}");
        assert_eq!(yol, kok.join(alt).to_string_lossy(), "`{komut}`");
        assert_eq!(yol7, yol, "`{komut}`: OSC 7 baska klasor soyluyor");
    }

    // Surucunun koku: `C:` tek basina klasor degil, `C:\` olmali.
    assert_eq!(klasor_bildirimi(&mut pty, "cd /c").0, "C:\\");

    // Kabugun kendi bagladigi klasor: karsiligini yalnizca kabuk biliyor.
    let (tmp, tmp7) = klasor_bildirimi(&mut pty, "cd /tmp");
    assert_eq!(
        std::fs::canonicalize(&tmp).ok(),
        std::fs::canonicalize(std::env::temp_dir()).ok(),
        "/tmp gercek yerine cevrilmedi: {tmp}"
    );
    assert_eq!(tmp7, tmp);

    // Windows'ta karsiligi olmayan klasor oldugu gibi kaliyor.
    assert_eq!(klasor_bildirimi(&mut pty, "cd /proc").0, "/proc");

    drop(pty);
    gecici_klasoru_sil(&kok);
}

/// Turkce dilde bash `i`yi noktali buyuk I (U+0130) yapiyor: `I:` surucusundeki
/// sekme "klasor yok" sayilirdi. Gercek bir I: surucusu gerekmesin diye klasor
/// `$PWD`den veriliyor.
#[cfg(windows)]
#[test]
fn bash_surucu_harfi_turkce_dilde_bozulmuyor() {
    let Some(bash) = find_git_bash() else {
        eprintln!("Git Bash yok, test atlandi");
        return;
    };
    for (pwd, surucu) in [("/i/x", "I"), ("i:/x", "I"), ("/c/x", "C")] {
        let out = std::process::Command::new(&bash)
            .args(["--norc", "--noprofile", "-c"])
            .arg("source \"$1\"; PWD=\"$2\"; __nterm_report_cwd")
            .args(["bash", &msys_path(&script_path("nterminal.sh")), pwd])
            .env("LC_ALL", "tr_TR.UTF-8")
            .env_remove("NTERMINAL_INTEGRATION_LOADED")
            .output()
            .expect("bash calismadi");
        let metin = String::from_utf8_lossy(&out.stdout);
        assert!(metin.contains(&format!("633;P;Cwd={surucu}:\\\\x")), "{pwd}: {metin:?}");
        assert!(metin.contains(&format!("/{surucu}:/x")), "{pwd}: {metin:?}");
    }
}

/// Ag klasorunde `pwd -W` SORULMUYOR. Yanit vermeyen sunucuda o soru 42 sn
/// surdu (olculdu) ve her istemde yeniden sorulurdu; cevabi da kullanilmiyor.
#[cfg(windows)]
#[test]
fn bash_ag_klasorunu_sormadan_bildiriyor() {
    let Some(bash) = find_git_bash() else {
        eprintln!("Git Bash yok, test atlandi");
        return;
    };
    // `/usr` denetimin kendisini deniyor: orada sorulmasi SART.
    for (pwd, sorulmali) in [("//sunucu/pay/x", false), ("/usr", true)] {
        let out = std::process::Command::new(&bash)
            .args(["--norc", "--noprofile", "-c"])
            .arg(
                "source \"$1\"; builtin() { echo \"SORULDU:$*\" >&2; command builtin \"$@\"; }; \
                 PWD=\"$2\"; __nterm_report_cwd",
            )
            .args(["bash", &msys_path(&script_path("nterminal.sh")), pwd])
            .env_remove("NTERMINAL_INTEGRATION_LOADED")
            .output()
            .expect("bash calismadi");
        let soruldu = String::from_utf8_lossy(&out.stderr).contains("SORULDU:pwd -W");
        assert_eq!(soruldu, sorulmali, "{pwd}");
        let metin = String::from_utf8_lossy(&out.stdout);
        assert!(sorulmali || metin.contains(&format!("633;P;Cwd={pwd}")), "{pwd}: {metin:?}");
    }
}

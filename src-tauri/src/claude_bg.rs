//! Claude Code'un arka plan sessionlari (`claude --bg`): Isler sayfasinin
//! motoru.
//!
//! Butun `claude` cagrilari ve yazdiklarinin okunmasi BURADA: arka plan
//! sessionlari Claude Code'da "arastirma onizlemesi", bir bayrak ya da alan
//! degisirse bakilacak tek dosya bu. Is kurallari `jobs.rs`de.
//!
//! ## Neye dayaniliyor (2.1.358'de denendi)
//!
//!  * Durum `claude agents --json --all`dan: belgeli arayuz bu.
//!  * `sessions/<pid>.json` ve `jobs/<id>/state.json` yalnizca "degisti, yeniden
//!    sor" isareti; ikincisinin icerigi belgeye gore sabit degil, okunmuyor.
//!  * Yanit, soru, plan, hata ve token konusmanin kendi dosyasindan
//!    (`projects/<klasor>/<session>.jsonl`).
//!
//! ## Ortam
//!
//! OLCULDU: hizmeti ilk `claude` cagrisi baslatiyor ve onun ortam degiskenleri
//! sonraki BUTUN islere geciyor, sonraki cagrilarinki gecmiyor (yalnizca PATH is
//! basina). Grubun degiskenleri bu yuzden surece degil isin ayar dosyasina
//! yaziliyor: bir projenin anahtari baska bir projenin isine gecmesin.
//!
//! ## Panik yok
//!
//! Yayin yapisi `panic = "abort"`: burada bir panik uygulamayi kapatir.

use crate::agents::{
    claude_dir_name, entries, has_ext, message_texts, path_key, read_json, real_path, share_closed,
    stem, text, time_of, valid_id, worktree_main,
};
use crate::platform;
use crate::procs;
use crate::pty::CLEAR_INHERITED_ENV;
use crate::store::{now_ms, write_atomic};
use parking_lot::Mutex;
use portable_pty::CommandBuilder;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::ffi::{OsStr, OsString};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::mpsc;
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime};

pub type Version = (u32, u32, u32);

/// Denenen davranislarin tamamini tasiyan en eski surum.
pub const MIN_VERSION: Version = (2, 1, 299);

const CONFIG_VAR: &str = "CLAUDE_CONFIG_DIR";

/// Bir `claude` cagrisinin ya da is baslatmanin neden olmadigi.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    /// `claude` bulunamadi.
    Missing,
    /// `MIN_VERSION`dan eski; kurulu olan.
    Old(String),
    /// Claude hesabina girilmemis.
    Login,
    /// Arka plan sessionlari kapatilmis.
    Disabled,
    /// Klasor yok.
    Folder,
    /// Klasor Claude'a tanitilmamis.
    Trust,
    /// Surdurulecek session'in konusmasi yok.
    Talk,
    /// Session baska bir yerde acik.
    Open,
    /// Surdurulecek session Claude'un kendisi icin actigi calisma agacinda.
    Worktree,
    /// `claude` suresinde yanit vermedi ya da kapanmadi.
    Timeout,
    /// `claude --bg` yanit vermedi, is yine de baslamis olabilir. Varsa verdigi
    /// kisa kimlik ve konusmanin isten onceki boyu.
    Unconfirmed { agent: Option<String>, from: u64 },
    /// Claude'un kendi iletisi.
    Other(String),
}

// ------------------------------------------------------------------ program

/// Calistirilacak `claude`, ortami ve kayitlarinin klasoru.
pub struct Claude {
    exe: PathBuf,
    env: Vec<(String, String)>,
    pub config: PathBuf,
}

/// Bir cagrinin yazdiklari.
#[derive(Debug, Default, Clone, PartialEq)]
struct Output {
    code: i32,
    out: String,
    err: String,
}

/// Sekmelerin gordugu ortam. Windows'ta PATH kayit defterinden: uygulama acikken
/// kurulan `claude` da bulunuyor (sekmeler de boyle, bkz. `portable_pty`).
fn tab_env(config: Option<&str>) -> CommandBuilder {
    let mut env = CommandBuilder::new("claude");
    for key in CLEAR_INHERITED_ENV {
        env.env_remove(key);
    }
    if let Some(dir) = config {
        env.env(CONFIG_VAR, dir);
    }
    env
}

/// Claude'un kayit klasoru; `config` grubun ya da isin kendi degeri.
pub fn config_dir(config: Option<&str>) -> PathBuf {
    config_of(&tab_env(config))
}

fn config_of(env: &CommandBuilder) -> PathBuf {
    env.get_env(CONFIG_VAR)
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| dirs::home_dir().unwrap_or_default().join(".claude"))
}

/// Oturum kabugunun PATH'i. macOS'ta Finder'dan acilan uygulamaninki kisa
/// (`/usr/bin:/bin`), `~/.local/bin` ve Homebrew orada yok.
///
/// Kabuk acilirken baska seyler de yazabiliyor: yol iki isaretin arasinda.
#[cfg(unix)]
fn login_path() -> Option<String> {
    const MARK: &str = "__nterminal_path__";
    /// `claude` sonradan kurulabiliyor: yeniden soruluyor, ama her cagrida degil.
    const KEEP: Duration = Duration::from_secs(60);
    static LAST: Mutex<Option<(Instant, Option<String>)>> = Mutex::new(None);

    let mut last = LAST.lock();
    if let Some((_, path)) = last.as_ref().filter(|(at, _)| at.elapsed() < KEEP) {
        return path.clone();
    }
    let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or("/bin/sh".into());
    let script = format!("echo {MARK}; /usr/bin/printenv PATH; echo {MARK}");
    let mut cmd = std::process::Command::new(shell);
    cmd.args(["-l", "-i", "-c", &script]);
    let path = run(cmd, None, Duration::from_secs(8))
        .ok()
        .and_then(|got| between(&got.out, MARK));
    *last = Some((Instant::now(), path.clone()));
    path
}

/// Iki isaretin arasindaki satir.
#[cfg(any(unix, test))]
fn between(out: &str, mark: &str) -> Option<String> {
    let found = out.split(mark).nth(1)?.trim();
    (!found.is_empty()).then(|| found.to_string())
}

const NAMES: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };

/// Kurulu `claude`in klasorunu PATH'in sonuna ekler.
///
/// Kurucu onu `~/.local/bin`e koyuyor ama PATH'e eklemiyor, yalnizca soyluyor
/// (troubleshoot-install.md, "Verify your PATH"). Isleri calistirdigimiz
/// `claude`i sekme bulamasaydi oturum acilamaz, izin verilemezdi.
pub fn reach(env: &mut CommandBuilder) {
    let home = dirs::home_dir();
    if let Some(path) = home.and_then(|home| with_installed(env.get_env("PATH"), &home)) {
        env.env("PATH", path);
    }
}

/// `None`: kurulu degil ya da klasoru zaten PATH'te. Sonda: PATH'teki baska bir
/// `claude` once geliyor.
fn with_installed(path: Option<&OsStr>, home: &Path) -> Option<OsString> {
    let dir = home.join(".local").join("bin");
    let mut path = path.unwrap_or_default().to_os_string();
    let known = std::env::split_paths(&path).any(|own| path_key(&own) == path_key(&dir));
    if known || !NAMES.iter().any(|name| dir.join(name).is_file()) {
        return None;
    }
    if !path.is_empty() {
        path.push(if cfg!(windows) { ";" } else { ":" });
    }
    path.push(dir);
    Some(path)
}

/// PATH'teki ilk `claude`.
fn locate(path: Option<&OsStr>) -> Option<PathBuf> {
    std::env::split_paths(path?)
        // Bos ya da goreli girdi calisma klasorune baktirirdi.
        .filter(|dir| dir.is_absolute())
        .find_map(|dir| NAMES.iter().map(|name| dir.join(name)).find(|p| p.is_file()))
        .map(|exe| npm_binary(&exe).unwrap_or(exe))
}

/// npm kurulumunda `claude.cmd` yalnizca bir kisayol; programin kendisi yaninda
/// (setup.md: "The npm package installs the same native binary"). Dogrudan o
/// calistiriliyor: `.cmd`ye giden metin kabuktan geciyor.
fn npm_binary(exe: &Path) -> Option<PathBuf> {
    if !has_ext(exe, "cmd") {
        return None;
    }
    let inner = exe.parent()?.join("node_modules/@anthropic-ai/claude-code/bin/claude.exe");
    inner.is_file().then_some(inner)
}

impl Claude {
    /// `None`: `claude` bulunamadi. `path`: grubun PATH'i.
    pub fn find(config: Option<&str>, path: Option<&str>) -> Option<Self> {
        let mut env = tab_env(config);
        #[cfg(unix)]
        if let Some(path) = login_path() {
            env.env("PATH", path);
        }
        if let Some(path) = path {
            env.env("PATH", path);
        }
        reach(&mut env);
        Some(Self {
            exe: locate(env.get_env("PATH"))?,
            config: config_of(&env),
            env: env.iter_full_env_as_str().map(|(k, v)| (k.into(), v.into())).collect(),
        })
    }

    fn command(&self) -> std::process::Command {
        let mut cmd = platform::quiet_command(&self.exe);
        cmd.envs(self.env.iter().map(|(k, v)| (k, v)));
        for key in CLEAR_INHERITED_ENV {
            cmd.env_remove(key);
        }
        // Projesi olmayan cagrilar bir projenin ayarlarini yuklemesin.
        if let Some(home) = dirs::home_dir() {
            cmd.current_dir(home);
        }
        cmd
    }

    /// Kisa bir cagri; kodu 0 degilse Claude'un dedigi.
    fn ask(&self, args: &[&str], seconds: u64) -> Result<Output, Refusal> {
        let mut cmd = self.command();
        cmd.args(args);
        let out = run(cmd, None, Duration::from_secs(seconds))?;
        if out.code == 0 { Ok(out) } else { Err(refusal(&out)) }
    }

    /// Kurulu surum. Program degismedikce bir kez soruluyor (0,25 s).
    pub fn version(&self) -> Result<Version, Refusal> {
        type Known = HashMap<PathBuf, (u64, Option<SystemTime>, Version)>;
        static KNOWN: OnceLock<Mutex<Known>> = OnceLock::new();
        let known = KNOWN.get_or_init(Default::default);
        let meta = std::fs::metadata(&self.exe).ok();
        let stamp = (
            meta.as_ref().map_or(0, |m| m.len()),
            meta.as_ref().and_then(|m| m.modified().ok()),
        );
        if let Some((len, at, version)) = known.lock().get(&self.exe) {
            if (*len, *at) == stamp {
                return Ok(*version);
            }
        }
        let out = self.ask(&["--version"], 20)?;
        let version = parse_version(&out.out)
            .ok_or_else(|| Refusal::Other(out.out.trim().chars().take(200).collect()))?;
        known.lock().insert(self.exe.clone(), (stamp.0, stamp.1, version));
        Ok(version)
    }

    /// Hesaba girilmis mi. Bu cagri hizmeti baslatmiyor: grubun degiskenleri
    /// (`ANTHROPIC_API_KEY`) burada surece verilebiliyor.
    pub fn logged_in(&self, group: &BTreeMap<String, String>) -> Result<bool, Refusal> {
        let mut cmd = self.command();
        cmd.envs(group).args(["auth", "status"]);
        let out = run(cmd, None, Duration::from_secs(20))?;
        Ok(match serde_json::from_str::<Value>(&out.out) {
            Ok(status) => status.get("loggedIn").and_then(Value::as_bool) == Some(true),
            Err(_) => out.code == 0,
        })
    }

    pub fn list(&self) -> Result<Vec<Agent>, Refusal> {
        let out = self.ask(&["agents", "--json", "--all"], 20)?;
        parse_agents(&out.out).ok_or_else(|| Refusal::Other(out.out.chars().take(200).collect()))
    }

    /// Durdurur ve sureci gercekten kapanana kadar bekler. `true`: session'in
    /// kendi calisma agaci var.
    ///
    /// OLCULDU: durdurduktan hemen sonra devam edilirse Claude ayni session'i
    /// degil KOPYASINI aciyor (0/4). Surec kapanip hizmetin kadrosundan dusunce
    /// ayni session (14/14; en uzun bekleme yuk altinda 6,3 sn).
    fn stop_and_wait(&self, id: &str, pid: Option<u32>) -> Result<bool, Refusal> {
        let said = match self.ask(&["stop", id], 20) {
            Err(Refusal::Other(said)) if unknown_job(&said) => return Ok(false),
            other => other?.out,
        };
        let end = Instant::now() + Duration::from_secs(15);
        loop {
            let running = pid.is_some_and(|pid| !procs::lookup(&[pid]).is_empty());
            if !running && !on_roster(&self.config, id) {
                return Ok(keeps_tree(&said));
            }
            if Instant::now() >= end {
                return Err(Refusal::Timeout);
            }
            std::thread::sleep(Duration::from_millis(200));
        }
    }

    /// Sureci kapatir ve Claude'un listesinden cikarir; konusma kaliyor.
    /// `false`: session'in kendi calisma agaci var, listede birakildi.
    ///
    /// OLCULDU: `rm` o agaci da siliyor (icinde kaydedilmemis ya da gonderilmemis
    /// is yoksa), session'i kullanici acmis olsa bile. Listede kalan session
    /// sekmede yine aciliyor.
    fn release(&self, agent: &Agent) -> Result<bool, Refusal> {
        // Surec kapaliyken de: agaci Claude burada soyluyor.
        let told = self.stop_and_wait(&agent.id, agent.pid)?;
        let talk = || talk_file(&self.config, &agent.cwd, &agent.session);
        if told || talk().is_some_and(|talk| in_own_tree(&talk)) {
            return Ok(false);
        }
        match self.ask(&["rm", &agent.id], 20) {
            Err(Refusal::Other(said)) if unknown_job(&said) => Ok(true),
            other => other.map(|_| true),
        }
    }
}

/// Komutu calistirir, bitince yazdiklarini verir.
///
/// Ciktiyi ayri is parcaciklari okuyor ve bitince en cok yarim saniye
/// bekleniyor: arkada kalan bir alt surec boruyu acik tutarsa cagri kapanmazdi.
fn run(
    mut cmd: std::process::Command,
    input: Option<&str>,
    limit: Duration,
) -> Result<Output, Refusal> {
    let failed = |err: std::io::Error| Refusal::Other(err.to_string());
    let mut child = cmd
        .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(failed)?;
    if let (Some(mut pipe), Some(input)) = (child.stdin.take(), input) {
        let bytes = input.as_bytes().to_vec();
        // Boru, is parcacigi bitince kapaniyor: metnin sonu bu.
        let _ = background(move || {
            let _ = pipe.write_all(&bytes);
        });
    }
    let out = drain(child.stdout.take());
    let err = drain(child.stderr.take());
    let end = Instant::now() + limit;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < end => std::thread::sleep(Duration::from_millis(15)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(Refusal::Timeout);
            }
            Err(err) => return Err(failed(err)),
        }
    };
    let end = Instant::now() + Duration::from_millis(500);
    let read = |parts: mpsc::Receiver<Vec<u8>>| {
        let mut all = Vec::new();
        while let Ok(part) = parts.recv_timeout(end.saturating_duration_since(Instant::now())) {
            all.extend(part);
        }
        String::from_utf8_lossy(&all).into_owned()
    };
    Ok(Output { code: status.code().unwrap_or(-1), out: read(out), err: read(err) })
}

fn drain(pipe: Option<impl Read + Send + 'static>) -> mpsc::Receiver<Vec<u8>> {
    let (send, parts) = mpsc::channel();
    if let Some(mut pipe) = pipe {
        let _ = background(move || {
            let mut buf = vec![0u8; 16 * 1024];
            while let Ok(n) = pipe.read(&mut buf) {
                let Some(part) = buf.get(..n).filter(|part| !part.is_empty()) else { break };
                if send.send(part.to_vec()).is_err() {
                    break;
                }
            }
        });
    }
    parts
}

/// `std::thread::spawn` is parcacigi acilamazsa panikliyor.
pub fn background(work: impl FnOnce() + Send + 'static) -> std::io::Result<()> {
    std::thread::Builder::new().name("nterm-claude".into()).spawn(work).map(|_| ())
}

/// Claude'un reddinin anlami. Taninmayan ileti oldugu gibi gosteriliyor.
fn refusal(out: &Output) -> Refusal {
    let said = [&out.err, &out.out]
        .into_iter()
        .map(|part| part.trim())
        .find(|part| !part.is_empty())
        .unwrap_or_default();
    let low = said.to_lowercase();
    let has = |parts: &[&str]| parts.iter().any(|part| low.contains(part));
    if has(&["not trusted"]) {
        Refusal::Trust
    } else if has(&["disabled by", "disableagentview"]) {
        Refusal::Disabled
    } else if has(&["not logged in", "/login", "auth login"]) {
        Refusal::Login
    } else {
        Refusal::Other(said.chars().take(600).collect())
    }
}

fn unknown_job(said: &str) -> bool {
    said.contains("No session matching")
}

/// "worktree kept at <yol>": `claude stop`un ikinci satiri.
fn keeps_tree(said: &str) -> bool {
    said.contains("worktree kept at")
}

/// "2.1.358 (Claude Code)".
fn parse_version(out: &str) -> Option<Version> {
    out.split(|c: char| !c.is_ascii_digit() && c != '.').find_map(|word| {
        let mut parts = word.split('.').map(|n| n.parse().ok());
        match (parts.next(), parts.next(), parts.next()) {
            (Some(Some(a)), Some(Some(b)), Some(Some(c))) => Some((a, b, c)),
            _ => None,
        }
    })
}

/// "backgrounded · dde6c183 · Ad": baslayan isin kisa kimligi. Ad kullanicinin
/// verdigi metin, kimlikten SONRA.
fn parse_started(out: &str) -> Option<String> {
    let line = out.lines().find(|line| line.contains("backgrounded"))?;
    line.split(|c: char| !c.is_ascii_alphanumeric())
        .find(|word| word.len() == 8 && word.chars().all(|c| c.is_ascii_hexdigit()))
        .map(str::to_string)
}

// -------------------------------------------------------------------- liste

/// `claude agents --json --all`daki bir arka plan session'i.
#[derive(Debug, Clone, PartialEq)]
pub struct Agent {
    /// `stop`, `rm` ve `logs`un istedigi kisa kimlik.
    pub id: String,
    pub session: String,
    pub cwd: String,
    pub name: String,
    pub started_at: i64,
    /// `working`, `blocked`, `done`, `failed`, `stopped`.
    pub state: String,
    /// Surec yasarken: `busy`, `waiting`, `idle`.
    pub status: Option<String>,
    pub waiting_for: Option<String>,
    pub pid: Option<u32>,
}

/// Isin listedeki satiri. `id`: biliniyorsa kisa kimligi; sekmede yazilan her
/// `/clear` tam kimligi degistiriyor, bunu degistirmiyor.
pub fn row<'a>(agents: &'a [Agent], id: Option<&str>, session: &str) -> Option<&'a Agent> {
    let own = agents.iter().find(|agent| Some(agent.id.as_str()) == id);
    own.or_else(|| agents.iter().find(|agent| agent.is(session)))
}

impl Agent {
    pub fn is(&self, session: &str) -> bool {
        self.session == session || self.id == short_id(session)
    }

    pub fn busy(&self) -> bool {
        self.status.as_deref() == Some("busy")
    }
}

/// `None`: cikti bir liste degil. Taninmayan girdi atlaniyor.
fn parse_agents(out: &str) -> Option<Vec<Agent>> {
    let list = serde_json::from_str::<Value>(out.trim()).ok()?;
    let own = |row: &Value, key: &str| text(row, key).unwrap_or_default().to_string();
    let rows = list.as_array()?.iter().filter(|row| text(row, "kind") != Some("interactive"));
    Some(
        rows.filter_map(|row| {
            Some(Agent {
                id: text(row, "id").filter(|id| valid_id(id))?.to_string(),
                session: text(row, "sessionId").filter(|id| valid_id(id))?.to_string(),
                cwd: own(row, "cwd"),
                name: own(row, "name"),
                started_at: row.get("startedAt").and_then(Value::as_i64).unwrap_or(0),
                state: own(row, "state"),
                status: text(row, "status").map(str::to_string),
                waiting_for: text(row, "waitingFor").map(str::to_string),
                pid: row.get("pid").and_then(Value::as_u64).and_then(|p| u32::try_from(p).ok()),
            })
        })
        .collect(),
    )
}

/// Hizmet bu isi hala tutuyor mu (`daemon/roster.json`).
fn on_roster(config: &Path, id: &str) -> bool {
    read_json(&config.join("daemon").join("roster.json"))
        .and_then(|roster| roster.get("workers")?.get(id).cloned())
        .is_some()
}

// ----------------------------------------------------------- surec kayitlari

/// Calisan bir Claude sureci (`<ayar>/sessions/<pid>.json`).
#[derive(Debug, Clone, PartialEq)]
pub struct Record {
    pub pid: u32,
    pub session: String,
    pub cwd: String,
    /// `claude --bg` ile acilmis.
    pub background: bool,
    /// Yanit yaziyor ya da kullaniciyi bekliyor.
    pub busy: bool,
    /// Durumu; degisince liste yeniden soruluyor.
    pub status: String,
}

pub fn records(config: &Path) -> Vec<Record> {
    let files = entries(&config.join("sessions"));
    let rows: Vec<(u32, Value)> = files
        .iter()
        .filter(|path| has_ext(path, "json"))
        .filter_map(|path| Some((stem(path)?.parse().ok()?, read_json(path)?)))
        .collect();
    let pids: Vec<u32> = rows.iter().map(|(pid, _)| *pid).collect();
    let alive = if pids.is_empty() { Vec::new() } else { procs::lookup(&pids) };
    rows.iter()
        .filter(|(pid, row)| {
            // Coken surecin dosyasi kaliyor, numarasi baskasina gecebiliyor.
            let opened = row.get("startedAt").and_then(Value::as_i64);
            alive.iter().any(|proc| {
                proc.pid == *pid && crate::agents::belongs(proc, opened, &["claude", "node", "bun"])
            })
        })
        .filter_map(|(pid, row)| parse_record(*pid, row))
        .collect()
}

fn parse_record(pid: u32, row: &Value) -> Option<Record> {
    let status = text(row, "status").unwrap_or_default();
    Some(Record {
        pid,
        session: text(row, "sessionId").filter(|id| valid_id(id))?.to_string(),
        cwd: text(row, "cwd").unwrap_or_default().to_string(),
        background: text(row, "kind") == Some("bg"),
        busy: matches!(status, "busy" | "waiting"),
        status: format!("{status}/{}", text(row, "waitingFor").unwrap_or_default()),
    })
}

/// Kisa kimlik: tam kimligin ilk sekiz harfi.
pub fn short_id(session: &str) -> &str {
    session.get(..8).unwrap_or(session)
}

/// Isin durum dosyasinin degisme ani; icerigi okunmuyor (gerekcesi basta).
/// `id`: kisa kimlik.
pub fn touched(config: &Path, id: &str) -> Option<SystemTime> {
    let file = config.join("jobs").join(id).join("state.json");
    std::fs::metadata(file).ok()?.modified().ok()
}

// ----------------------------------------------------------------- konusma

/// Session'in konusma dosyasi. Once isin klasorununki, yoksa butun projeler.
pub fn talk_file(config: &Path, cwd: &str, session: &str) -> Option<PathBuf> {
    if !valid_id(session) {
        return None;
    }
    let projects = config.join("projects");
    let name = format!("{session}.jsonl");
    let own = projects.join(claude_dir_name(cwd)).join(&name);
    if own.is_file() {
        return Some(own);
    }
    entries(&projects).into_iter().map(|dir| dir.join(&name)).find(|file| file.is_file())
}

/// Claude'un sordugu secenekli soru (`AskUserQuestion`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Question {
    pub question: String,
    /// Birden cok secenek isaretlenebiliyor.
    pub multi: bool,
    pub options: Vec<Choice>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Choice {
    pub label: String,
    pub description: String,
}

/// Claude'un cagirdigi, sonucu gelmemis arac.
#[derive(Debug, Clone, PartialEq)]
pub struct Tool {
    id: String,
    pub what: Asked,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Asked {
    Questions(Vec<Question>),
    Plan(String),
    /// Aracin adi ve neyle calisacagi (komut, dosya, adres).
    Use { name: String, detail: String },
}

/// Claude'un son yaniti.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Reply {
    id: String,
    pub text: String,
    pub error: Option<ApiError>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ApiError {
    /// `rate_limit`, `authentication_failed`, `billing_error`...
    pub kind: String,
    /// Kullanim siniri ne zaman sifirlaniyor (epoch ms).
    pub resets_at: Option<i64>,
}

/// Isin konusmasi, eklendikce okunuyor.
#[derive(Debug, Default)]
pub struct Talk {
    file: Option<PathBuf>,
    /// Siradaki okunacak bayt.
    at: u64,
    /// Yarisi yazilmis son satir.
    rest: Vec<u8>,
    /// Kullanicinin son iletisinin dustugu an.
    pub asked_at: Option<i64>,
    /// Son hareket.
    pub moved_at: Option<i64>,
    /// O iletiye verilen yanit.
    pub reply: Option<Reply>,
    /// Isin son metni, onceki yanitlardan da olsa.
    pub said: String,
    /// Claude turunu kapatti; `false`: sozu yarida.
    pub ended: bool,
    open: Vec<Tool>,
    /// Yanit kimligi -> cikti tokeni: ayni yanit kayitta parca basina bir satir.
    spent: HashMap<String, u64>,
}

/// Bir seferde okunan parca.
const PART: u64 = 4 * 1024 * 1024;

impl Talk {
    /// Session'in konusmasina eklenenleri okur.
    pub fn follow(&mut self, config: &Path, cwd: &str, session: &str, from: u64) -> bool {
        let known = self.file.clone().filter(|file| stem(file) == Some(session));
        match known.or_else(|| talk_file(config, cwd, session)) {
            Some(file) => self.read(&file, from),
            None => false,
        }
    }

    /// Dosyaya eklenenleri okur; bir sey degistiyse `true`. `from`: isin
    /// basladigi bayt (surdurulen session'da oncesi baska islerin).
    fn read(&mut self, file: &Path, from: u64) -> bool {
        let Ok(len) = std::fs::metadata(file).map(|m| m.len()) else { return false };
        // Kisalan dosya yeniden yazilmis: bastan.
        if self.file.as_deref() != Some(file) || len < self.at {
            *self = Self { file: Some(file.to_path_buf()), at: from.min(len), ..Self::default() };
        }
        let mut changed = false;
        while self.at < len {
            let Some(part) = read_part(file, self.at) else { break };
            self.at += part.len() as u64;
            changed |= self.take(&part);
        }
        changed
    }

    /// Eklenen baytlar; satirin yarisi bir sonrakine kaliyor.
    fn take(&mut self, part: &[u8]) -> bool {
        let mut bytes = std::mem::take(&mut self.rest);
        bytes.extend_from_slice(part);
        let mut lines = bytes.split(|b| *b == b'\n');
        // Sonuncusu satir sonu gormedi.
        self.rest = lines.next_back().unwrap_or_default().to_vec();
        let mut changed = false;
        for line in lines {
            // Istek govdeleri megabaytlarca olabiliyor; cozulmeleri gereksiz.
            let row = ["\"type\":\"user\"", "\"type\":\"assistant\""]
                .iter()
                .any(|kind| find(line, kind.as_bytes()))
                .then(|| serde_json::from_slice::<Value>(line).ok())
                .flatten();
            if let Some(row) = row {
                changed |= self.feed(&row);
            }
        }
        changed
    }

    pub(crate) fn feed(&mut self, row: &Value) -> bool {
        let flag = |key: &str| row.get(key).and_then(Value::as_bool) == Some(true);
        let Some(content) = row.get("message").and_then(|m| m.get("content")) else { return false };
        if flag("isSidechain") {
            return false;
        }
        let at = time_of(row);
        match text(row, "type") {
            Some("user") => {
                let results: Vec<&str> = blocks(content, "tool_result")
                    .filter_map(|block| text(block, "tool_use_id"))
                    .collect();
                self.open.retain(|tool| !results.contains(&tool.id.as_str()));
                self.ended = false;
                // "Arkadaki komut bitti" gibi bildirimler de `user` satiri; onlari
                // yanit saymak gitmemis bir yaniti gitmis gosterirdi.
                let origin = row.get("origin").and_then(|origin| text(origin, "kind"));
                let own = origin.is_none_or(|kind| kind == "human");
                if results.is_empty() && own && !flag("isMeta") && !flag("isCompactSummary") {
                    // Yeni ileti: onceki yanit ve durdurulan araclar bitti.
                    self.asked_at = at.or(self.asked_at);
                    self.reply = None;
                    self.open.clear();
                }
            }
            Some("assistant") => self.answer(row, content),
            _ => return false,
        }
        self.moved_at = at.or(self.moved_at);
        true
    }

    fn answer(&mut self, row: &Value, content: &Value) {
        let message = row.get("message");
        let id = message.and_then(|m| text(m, "id")).unwrap_or_default().to_string();
        let output = message.and_then(|m| m.get("usage")?.get("output_tokens")?.as_u64());
        if let Some(tokens) = output {
            let spent = self.spent.entry(id.clone()).or_default();
            *spent = tokens.max(*spent);
        }
        self.open.extend(blocks(content, "tool_use").filter_map(tool));
        self.ended = message.and_then(|m| text(m, "stop_reason")) == Some("end_turn");

        let failed = row.get("isApiErrorMessage").and_then(Value::as_bool) == Some(true);
        let said = message_texts(content).join("\n\n");
        if !failed && said.trim().is_empty() {
            // Dusunce ya da arac: metin gelene kadar eski yanit gecerli, eski
            // HATA degil - Claude isi surduruyor.
            if self.reply.as_ref().is_some_and(|reply| reply.error.is_some()) {
                self.reply = None;
            }
            return;
        }
        match self.reply.as_mut().filter(|reply| !failed && reply.error.is_none() && reply.id == id) {
            Some(reply) => {
                reply.text.push_str("\n\n");
                reply.text.push_str(&said);
            }
            None => {
                let error = failed.then(|| ApiError {
                    kind: text(row, "error").unwrap_or("unknown").to_string(),
                    resets_at: resets_at(row),
                });
                self.reply = Some(Reply { id, text: said, error });
            }
        }
        if let Some(reply) = self.reply.as_ref().filter(|reply| reply.error.is_none()) {
            self.said.clone_from(&reply.text);
        }
    }

    /// Yaniti bekleyen arac: kullanicinin gordugu soru, ilk acik olan.
    pub fn waiting_tool(&self) -> Option<&Asked> {
        self.open.first().map(|tool| &tool.what)
    }

    pub fn tokens(&self) -> u64 {
        self.spent.values().sum()
    }
}

fn read_part(file: &Path, at: u64) -> Option<Vec<u8>> {
    let mut open = std::fs::File::open(file).ok()?;
    open.seek(SeekFrom::Start(at)).ok()?;
    let mut part = Vec::new();
    open.take(PART).read_to_end(&mut part).ok()?;
    (!part.is_empty()).then_some(part)
}

fn find(line: &[u8], word: &[u8]) -> bool {
    line.windows(word.len()).any(|at| at == word)
}

/// Session Claude'un kendisi icin actigi calisma agacinda mi: konusmadaki son
/// `worktree-state` satiri soyluyor. Agaci git'in ya da masaustu uygulamasinin
/// actigi session'da bu satir yok.
fn in_own_tree(talk: &Path) -> bool {
    let Ok(file) = std::fs::File::open(talk) else { return false };
    let mut lines = BufReader::new(file);
    let mut line = Vec::new();
    let mut inside = false;
    while lines.read_until(b'\n', &mut line).is_ok_and(|len| len > 0) {
        let head = line.get(..200).unwrap_or(&line);
        let row = find(head, b"\"worktree-state\"").then(|| serde_json::from_slice::<Value>(&line).ok());
        if let Some(row) = row.flatten().filter(|row| text(row, "type") == Some("worktree-state")) {
            inside = row.get("worktreeSession").is_some_and(Value::is_object);
        }
        line.clear();
    }
    inside
}

fn blocks<'a>(content: &'a Value, kind: &'static str) -> impl Iterator<Item = &'a Value> {
    content
        .as_array()
        .into_iter()
        .flatten()
        .filter(move |block| text(block, "type") == Some(kind))
}

/// Sinirin sifirlanma ani. Kayitta sayi olarak da duruyor (saniye); iletideki
/// "resets 10:18am (Europe/Istanbul)" metnini cozmek gerekmiyor.
fn resets_at(row: &Value) -> Option<i64> {
    let own = row.get("quotaLimits").and_then(|q| q.get("resetsAt"));
    let sent = || row.get("apiErrorParams")?.get("rate_limit_info")?.get("resetsAt");
    let at = own.or_else(sent)?.as_i64().filter(|at| *at > 0)?;
    Some(if at < 100_000_000_000 { at * 1000 } else { at })
}

fn tool(block: &Value) -> Option<Tool> {
    let id = text(block, "id")?.to_string();
    let name = text(block, "name")?;
    let input = block.get("input").unwrap_or(&Value::Null);
    let what = match name {
        "AskUserQuestion" => Asked::Questions(questions(input)),
        "ExitPlanMode" => Asked::Plan(text(input, "plan").unwrap_or_default().to_string()),
        _ => {
            let detail = ["command", "file_path", "notebook_path", "url", "path", "query", "pattern"]
                .iter()
                .find_map(|key| text(input, key))
                .unwrap_or_default();
            let detail: String = detail.chars().take(2000).collect();
            Asked::Use { name: name.to_string(), detail }
        }
    };
    Some(Tool { id, what })
}

fn questions(input: &Value) -> Vec<Question> {
    let own = |row: &Value, key: &str| text(row, key).unwrap_or_default().to_string();
    let list = |row: &Value, key: &str| row.get(key).and_then(Value::as_array).cloned().unwrap_or_default();
    list(input, "questions")
        .iter()
        .map(|row| Question {
            question: own(row, "question"),
            multi: row.get("multiSelect").and_then(Value::as_bool) == Some(true),
            options: list(row, "options")
                .iter()
                .map(|o| Choice { label: own(o, "label"), description: own(o, "description") })
                .filter(|choice| !choice.label.is_empty())
                .collect(),
        })
        .filter(|question| !question.question.is_empty())
        .collect()
}

/// Metnin son cumlesi bir soru mu. Claude isi "bitti" sayip soruyla
/// birakabiliyor; o zaman sira ilerlememeli.
pub fn ends_with_question(text: &str) -> bool {
    text.trim_end_matches(|c: char| c.is_whitespace() || "*_`\"'”’»)]".contains(c)).ends_with(['?', '？'])
}

// ------------------------------------------------------------------ baslatma

/// Baslatilacak ya da surdurulecek is.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Launch {
    pub cwd: String,
    pub config: Option<String>,
    /// Isin grubunun degiskenleri.
    pub group: BTreeMap<String, String>,
    pub name: String,
    pub text: String,
    /// Surdurulecek session; yoksa yeni.
    pub session: Option<String>,
    /// Session bu isin kendisi: aciksa durdurulup suruyor. Degilse acik session'a
    /// dokunulmuyor.
    pub own: bool,
    /// Isin Claude'un listesindeki kisa kimligi.
    pub agent: Option<String>,
    /// Session'in konusmasi silinmisse yenisi acilsin.
    pub or_new: bool,
    pub permission: Option<String>,
    pub model: Option<String>,
    pub note: String,
    /// Isin ayar dosyasi; session onu yoluyla hatirliyor.
    pub settings: PathBuf,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Started {
    pub session: String,
    /// Claude'un listesindeki kisa kimligi.
    pub agent: String,
    /// Konusma dosyasinin isten onceki boyu.
    pub from: u64,
    pub at: i64,
}

/// Isi baslatir. Sirayla: klasor, program, surum, hesap, session, baslatma.
/// Saniyeler surebiliyor; kendi is parcaciginda cagriliyor.
pub fn launch(job: &Launch) -> Result<Started, Refusal> {
    let cwd = Path::new(&job.cwd);
    if !cwd.is_dir() {
        return Err(Refusal::Folder);
    }
    let path = var(&job.group, "PATH");
    let claude = Claude::find(job.config.as_deref(), path).ok_or(Refusal::Missing)?;
    let version = claude.version()?;
    if version < MIN_VERSION {
        return Err(Refusal::Old(shown(version)));
    }
    if !claude.logged_in(&job.group)? {
        return Err(Refusal::Login);
    }
    let settings = job_settings(&job.group).to_string();
    write_atomic(&job.settings, &settings).map_err(|err| Refusal::Other(err.to_string()))?;

    let talk = job.session.as_ref().map(|id| (id, talk_file(&claude.config, &job.cwd, id)));
    let (session, from, flags) = match talk {
        None => (None, 0, true),
        Some((_, None)) if job.or_new => (None, 0, true),
        Some((_, None)) => return Err(Refusal::Talk),
        // Is bitince agac silinmesin diye session listede birakilirdi; sonraki is
        // de orada kendi izniyle calisamazdi.
        Some((_, Some(talk))) if !job.own && in_own_tree(&talk) => return Err(Refusal::Worktree),
        Some((id, Some(talk))) => {
            let flags = claude.make_room(job, id)?;
            (Some(id), std::fs::metadata(talk).map_or(0, |m| m.len()), flags)
        }
    };
    let at = now_ms();
    let mut cmd = claude.command();
    cmd.current_dir(cwd).args(start_args(job, session, flags, has_ext(&claude.exe, "cmd")));
    // Buradan sonra gelmeyen yanit "baslamadi" demek degil: bastan baslatilsaydi
    // ayni isi iki Claude yapardi.
    let unsure = |agent| Refusal::Unconfirmed { agent, from };
    let out = match run(cmd, Some(&job.text), Duration::from_secs(150)) {
        Err(Refusal::Timeout) => return Err(unsure(None)),
        out => out?,
    };
    if out.code != 0 {
        return Err(refusal(&out));
    }
    let Some(id) = parse_started(&out.out) else {
        return Err(match refusal(&out) {
            Refusal::Other(_) => unsure(None),
            known => known,
        });
    };
    let Some(agent) = claude.wait_for(&id) else { return Err(unsure(Some(id))) };
    if session.is_some_and(|wanted| *wanted != agent.session) {
        // Istenen session baska bir yerde acik: Claude kopyasini acti. Is iki
        // yerde birden yurumesin.
        let _ = claude.release(&agent);
        return Err(Refusal::Open);
    }
    Ok(Started { session: agent.session, agent: agent.id, from, at })
}

impl Claude {
    /// Session'i surdurmeye hazirlar; `true`: bayraklar yeniden verilmeli.
    ///
    /// Claude'un listesindeki session kendi seceneklerini hatirliyor ve bayrak
    /// verilirse kopyasi aciliyor (0/2); listede yoksa bayraklar gecerli (4/4).
    fn make_room(&self, job: &Launch, session: &str) -> Result<bool, Refusal> {
        let agents = self.list()?;
        let id = job.agent.as_deref().filter(|_| job.own);
        let Some(agent) = row(&agents, id, session) else { return Ok(true) };
        let live = agent.pid.is_some() || on_roster(&self.config, &agent.id);
        if live && !job.own {
            return Err(Refusal::Open);
        }
        if job.own && agent.id == short_id(session) {
            if live {
                self.stop_and_wait(&agent.id, agent.pid)?;
            }
            return Ok(false);
        }
        // Baskasinin satiri ya da sekmede `/clear` yazilmis isinki: durunca ilk
        // konusmaya donuyor, surdurulecek konusma listede yok (olculdu).
        let gone = self.release(agent)?;
        if gone || job.own { Ok(true) } else { Err(Refusal::Worktree) }
    }

    /// Yeni isin listeye dusmesini bekler: tam kimlik orada.
    fn wait_for(&self, id: &str) -> Option<Agent> {
        let end = Instant::now() + Duration::from_secs(20);
        loop {
            let agents = self.list().unwrap_or_default();
            let found = agents.into_iter().find(|agent| agent.id == id);
            if found.is_some() || Instant::now() >= end {
                return found;
            }
            std::thread::sleep(Duration::from_millis(400));
        }
    }
}

/// `shim`: `claude.cmd`; ona satir sonu iceren arguman verilemiyor.
fn start_args(job: &Launch, session: Option<&String>, flags: bool, shim: bool) -> Vec<String> {
    let mut args = Vec::new();
    if let Some(session) = session {
        args.extend(["--resume".into(), session.clone()]);
    }
    args.push("--bg".into());
    if !flags {
        return args;
    }
    if !job.name.is_empty() {
        // Ayri arguman olsaydi `-` ile baslayan ad bayrak sanilirdi.
        args.push(format!("--name={}", job.name));
    }
    if let Some(mode) = &job.permission {
        args.extend(["--permission-mode".into(), mode.clone()]);
    }
    if let Some(model) = &job.model {
        args.extend(["--model".into(), model.clone()]);
    }
    let note = job.note.trim();
    if !note.is_empty() {
        let line = || note.split_whitespace().collect::<Vec<_>>().join(" ");
        args.push(format!("--append-system-prompt={}", if shim { line() } else { note.into() }));
    }
    args.extend(["--settings".into(), job.settings.to_string_lossy().into_owned()]);
    args
}

/// Isin ayar dosyasi.
///
///  * `env`: grubun degiskenleri, projenin sekmelerindeki gibi.
///  * `bgIsolation`: yoksa Claude projede yazmadan once ayri bir calisma agaci
///    istiyor; is projenin kendisinde calisiyor.
///  * `CLAUDE_CODE_DISABLE_BG_EXIT_HANDOFF`: isin arkada actigi sunucu is
///    durunca kapansin (yoksa acik kaliyor, olculdu).
fn job_settings(group: &BTreeMap<String, String>) -> Value {
    let mut env = group.clone();
    env.insert("CLAUDE_CODE_DISABLE_BG_EXIT_HANDOFF".into(), "1".into());
    json!({ "env": env, "worktree": { "bgIsolation": "none" } })
}

/// Grubun bir degiskeni; Windows'ta buyuk-kucuk harf onemsiz.
pub fn var<'a>(group: &'a BTreeMap<String, String>, name: &str) -> Option<&'a str> {
    group
        .iter()
        .find(|(key, _)| if cfg!(windows) { key.eq_ignore_ascii_case(name) } else { *key == name })
        .map(|(_, value)| value.as_str())
        .filter(|value| !value.is_empty())
}

/// Grubun kendi kayit klasoru (`CLAUDE_CONFIG_DIR`).
pub fn group_config(group: &BTreeMap<String, String>) -> Option<&str> {
    var(group, CONFIG_VAR)
}

pub fn shown((major, minor, patch): Version) -> String {
    format!("{major}.{minor}.{patch}")
}

/// Isin Claude'daki yeri.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Seat {
    pub config: Option<String>,
    /// Listedeki kisa kimligi.
    pub agent: String,
    pub session: String,
}

/// Calisan isi durdurur.
pub fn stop(seat: &Seat, path: Option<&str>) -> Result<(), Refusal> {
    let claude = Claude::find(seat.config.as_deref(), path).ok_or(Refusal::Missing)?;
    let pid = records(&claude.config).into_iter().find(|r| r.session == seat.session).map(|r| r.pid);
    claude.stop_and_wait(&seat.agent, pid).map(|_| ())
}

/// Biten isin surecini kapatir ve Claude'un listesinden cikarir (bkz.
/// `release`). Konusma kaliyor.
pub fn finish(seat: &Seat, path: Option<&str>) -> Result<(), Refusal> {
    let claude = Claude::find(seat.config.as_deref(), path).ok_or(Refusal::Missing)?;
    let agents = claude.list()?;
    let Some(agent) = row(&agents, Some(&seat.agent), &seat.session) else { return Ok(()) };
    claude.release(agent).map(|_| ())
}

pub fn list(config: Option<&str>, path: Option<&str>) -> Result<Vec<Agent>, Refusal> {
    Claude::find(config, path).ok_or(Refusal::Missing)?.list()
}

// ------------------------------------------------------------------ kurulum

/// Isler icin gerekenlerin hangileri tamam.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Setup {
    pub installed: bool,
    /// Kurulu surum yeterince yeni.
    pub recent: bool,
    pub version: Option<String>,
    pub login: bool,
    /// Arka plan sessionlari kapatilmis.
    pub disabled: bool,
    /// Klasor Claude'a tanitilmis.
    pub trusted: bool,
}

pub fn setup(group: &BTreeMap<String, String>, cwd: Option<&Path>) -> Setup {
    let Some(claude) = Claude::find(group_config(group), var(group, "PATH")) else {
        return Setup::default();
    };
    let version = claude.version().ok();
    let login = version.is_some() && claude.logged_in(group).unwrap_or(false);
    Setup {
        installed: true,
        recent: version.is_some_and(|v| v >= MIN_VERSION),
        version: version.map(shown),
        login,
        disabled: login && claude.list() == Err(Refusal::Disabled),
        trusted: cwd.is_none_or(|cwd| trusted(&claude.config, cwd)),
    }
}

/// Klasor ya da bir ustu Claude'a tanitilmis mi (`.claude.json`). Calisma
/// agacinda ana deponunki de geciyor. Yalnizca kurulum adimini gostermek icin:
/// son sozu baslatirken Claude soyluyor.
fn trusted(config: &Path, cwd: &Path) -> bool {
    let home = dirs::home_dir().map(|home| home.join(".claude.json"));
    let states = [Some(config.join(".claude.json")), home];
    let known: Vec<String> = states
        .iter()
        .flatten()
        .filter_map(|file| read_json(file))
        .filter_map(|state| state.get("projects")?.as_object().cloned())
        .flatten()
        .filter(|(_, project)| {
            project.get("hasTrustDialogAccepted").and_then(Value::as_bool) == Some(true)
        })
        .map(|(path, _)| path_key(Path::new(&path)))
        .collect();
    // Kapali sunucuda yalnizca adina bakiliyor.
    let open = !share_closed(cwd);
    let cwd = if open { real_path(cwd) } else { cwd.to_path_buf() };
    let main = cwd.ancestors().map(|dir| dir.join(".git")).find(|git| open && git.is_file());
    let main = main.and_then(|git| worktree_main(&git));
    let folders = cwd.ancestors().chain(main.iter().flat_map(|dir| dir.ancestors()));
    let mut folders = folders.map(path_key);
    folders.any(|folder| known.contains(&folder))
}

#[cfg(test)]
#[path = "claude_bg_tests.rs"]
mod tests;

//! AI komut satiri araclarinin (Claude Code, Codex, Gemini, Grok, Qwen)
//! diskteki oturumlari - "Sessions" bolumunun kaynagi.
//!
//! ISTEK: "Sekmeler altina (en alta) sessions diye bir bolum ekleyelim ... bir
//! sekmede claude acarsam o zaman bunlar gozukmeli, gemini kullanirsam gemini,
//! codex ise codex ... sessionlar karismamali."
//!
//! ## Kayitlari kim tutuyor
//!
//! Araclarin kendisi. Her biri konusmayi kendi klasorune yaziyor; burada
//! OKUNUYOR, hicbir arac dosyasinin ici degistirilmiyor (kullanicinin verdigi
//! adlar ve gruplar N-Terminal'in kendi dosyasinda, `save_meta`). Tek istisna
//! kullanicinin sildigi oturum: dosyasi oldugu gibi cope tasiniyor (`delete`).
//! Bicimler belgelenmis bir arayuz degil; her okuyucunun basinda kaynagi ve
//! dayandigi alanlar yaziyor. Tanimadigi satiri atliyor, okuyamadigi dosyayi
//! listeye koymuyor.
//!
//! ## Neden dosyanin tamami okunmuyor
//!
//! Bir konusma onlarca megabayt olabiliyor. Gereken alanlar iki ucta: klasor
//! ve ilk istem BASTA, baslik ve son zaman SONDA. OLCULDU (681 Claude kaydi):
//! ilk 64 KB'de klasor 657'sinde, son 64 KB'de zaman hepsinde var; hepsinin
//! iki ucunu okumak 0,3 s. Sonuc (yol, boyut, degisme zamani) ile saklaniyor,
//! sonraki taramalar yalnizca degisen dosyayi okuyor.
//!
//! ## Panik yok
//!
//! Yayin yapisi `panic = "abort"`: burada bir panik uygulamayi kapatir. Dizinle
//! erisim ve bayt sinirinda metin kesme yok; hepsi `get` ve `chars` ile.

use crate::paths::DataPaths;
use crate::platform;
use crate::procs::{self, Proc};
use crate::store::write_atomic;
use anyhow::{Context, Result};
use parking_lot::{Condvar, Mutex};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

/// Oturumlarini okuyabildigimiz araclar. Arayuzdeki karsiligi `lib/agents.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Tool {
    Claude,
    Codex,
    Gemini,
    Grok,
    Qwen,
}

impl Tool {
    pub const ALL: [Tool; 5] = [Tool::Claude, Tool::Codex, Tool::Gemini, Tool::Grok, Tool::Qwen];
}

/// Oturum nerede acilmis.
///
/// Ayni klasore masaustu uygulamalari ve IDE eklentileri de yaziyor (olculen
/// bir makinede 681 kaydin tamami masaustu uygulamasindandi). Onlar terminalde
/// acilmis degil; arayuz varsayilan olarak gizleyip sayisini soyluyor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    Terminal,
    App,
    /// Claude Code'un arka planinda (`claude --bg`): bir sekmenin actigi
    /// session degil, sekmelerle eslestirilmiyor.
    Background,
}

/// Oturum su anda nerede acik. Sira onemli: iki yerde birden aciksa soru
/// gerektiren one geciyor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum OpenIn {
    /// Claude Code'un arka planinda (`claude --bg`); terminalde surdurmek ona
    /// baglaniyor, ikinci bir kopya acmiyor.
    Background,
    /// Aracin kendi masaustu uygulamasinda.
    App,
    /// Bir terminalde ya da IDE'de; ayni anda uygulamada da olabilir.
    Elsewhere,
}

/// Acik oturumun o anki isi. Bostaki oturum `None`: Claude uygulamasi actigi her
/// oturumun surecini bosta da yasatiyor, "acik" olmasi bir sey soylemiyor.
///
/// Sira onemli: ayni oturum iki surecteyse kullaniciyi bekleyen one geciyor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Activity {
    /// Yanit yaziyor ya da arac calistiriyor.
    Busy,
    /// Kullanicidan yanit ya da izin bekliyor.
    Waiting,
}

/// Bir oturumun listede gosterilen hali.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSession {
    pub tool: Tool,
    /// Aracin kendi kimligi; surdurme komutuna giriyor (bkz. `valid_id`).
    pub id: String,
    /// Aracin verdigi ad, yoksa ilk istem.
    pub title: Option<String>,
    /// Oturumun acildigi klasor, kayittaki haliyle.
    pub cwd: String,
    pub folder_key: String,
    /// Ait oldugu proje (bkz. `locate`); ev klasoru gibi yerlerde yok.
    pub root: Option<String>,
    pub root_key: Option<String>,
    pub branch: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub origin: Origin,
    /// Su anda bir surecte aciksa nerede (bkz. `open_sessions`).
    pub open: Option<OpenIn>,
    /// Yalnizca Claude bildiriyor; otekilerde hep `None`.
    pub activity: Option<Activity>,
    /// Klasor artik yok (silinmis worktree, tasinmis proje).
    pub missing: bool,
}

/// Bir klasorun karsilastirma anahtarlari (sekmelerin klasorleri icin).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderInfo {
    pub path: String,
    pub folder_key: String,
    pub root: Option<String>,
    pub root_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentScan {
    /// Sonucun ozeti. Arayuz bunu bir sonraki cagrida geri veriyor; ayniysa
    /// liste yeniden gonderilmiyor (bkz. `scan`).
    pub revision: String,
    /// Bu makinede kayit klasoru olan araclar.
    pub tools: Vec<Tool>,
    pub folders: Vec<FolderInfo>,
    pub sessions: Vec<AgentSession>,
}

/// Araclarin kayit klasorleri. Testte gecici klasorler veriliyor.
#[derive(Debug, Clone)]
pub struct Roots {
    pub claude: PathBuf,
    /// Claude masaustu uygulamasinin session kayitlari (bkz. `claude_app_id`).
    pub claude_app: PathBuf,
    pub codex: PathBuf,
    pub gemini: PathBuf,
    pub grok: PathBuf,
    pub qwen: PathBuf,
}

impl Roots {
    /// Ortam degiskeni varsa o, yoksa ev klasorundeki varsayilan.
    ///
    /// Degiskenler araclarin kendi degiskenleri. Finder'dan acilan uygulama
    /// kullanicinin kabuk profilini gormuyor: `.zshrc`de tasinmis bir klasor
    /// buraya ulasmaz, uygulama o kabuktan baslatilirsa ulasir.
    pub fn from_env() -> Option<Self> {
        let home = dirs::home_dir()?;
        let dir = |var: &str, name: &str| {
            std::env::var_os(var)
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(|| home.join(name))
        };
        // Gemini'nin degiskeni EV klasorunun yerini degistiriyor, `.gemini`nin
        // degil (packages/core/src/utils/paths.ts `homedir`).
        let gemini = std::env::var_os("GEMINI_CLI_HOME")
            .filter(|v| !v.is_empty())
            .map(|v| PathBuf::from(v).join(".gemini"))
            .unwrap_or_else(|| home.join(".gemini"));
        // Qwen: calisma klasoru degiskeni ev klasoru degiskeninden once geliyor
        // (core/src/config/storage.ts `getRuntimeBaseDir`).
        let qwen = std::env::var_os("QWEN_RUNTIME_DIR")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| dir("QWEN_HOME", ".qwen"));
        Some(Self {
            claude: dir("CLAUDE_CONFIG_DIR", ".claude"),
            claude_app: claude_app_dir()?,
            codex: dir("CODEX_HOME", ".codex"),
            gemini,
            grok: dir("GROK_HOME", ".grok"),
            qwen,
        })
    }

    /// Aracin oturum klasoru; varsa arac bu makinede kullanilmis demek.
    fn sessions_dir(&self, tool: Tool) -> PathBuf {
        match tool {
            Tool::Claude => self.claude.join("projects"),
            Tool::Codex => self.codex.join("sessions"),
            Tool::Gemini => self.gemini.join("tmp"),
            Tool::Grok => self.grok.join("sessions"),
            Tool::Qwen => self.qwen.join("projects"),
        }
    }
}

// ------------------------------------------------------------------ tarama

/// Dosyadan okunan ham kayit; klasor anahtarlari taramada ekleniyor (ayni
/// klasor yuzlerce oturumda geciyor, bir kez cozuluyor).
#[derive(Debug, Clone, PartialEq)]
struct Raw {
    id: String,
    title: Option<String>,
    cwd: String,
    branch: Option<String>,
    created_at: i64,
    updated_at: i64,
    origin: Origin,
}

/// Dosyanin degisip degismedigini soyleyen damga.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Stamp {
    len: u64,
    modified: i64,
}

/// Okunmus kayitlar: yol -> (damga, sonuc). `None` da saklaniyor: listeye
/// girmeyen bir dosya (alt ajan, bos kayit) her taramada yeniden okunmasin.
static CACHE: OnceLock<Mutex<HashMap<PathBuf, (Stamp, Option<Raw>)>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<PathBuf, (Stamp, Option<Raw>)>> {
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn stamp(path: &Path) -> Option<Stamp> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    Some(Stamp { len: meta.len(), modified: millis(meta.modified().ok()) })
}

fn millis(time: Option<std::time::SystemTime>) -> i64 {
    time.and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Dosyayi damgasi degismediyse onbellekten verir. Okuma kilidin DISINDA.
fn cached(path: &Path, read: impl FnOnce(&Path) -> Option<Raw>) -> Option<Raw> {
    let now = stamp(path)?;
    if let Some((old, raw)) = cache().lock().get(path) {
        if *old == now {
            return raw.clone();
        }
    }
    let raw = read(path);
    cache().lock().insert(path.to_path_buf(), (now, raw.clone()));
    raw
}

fn read_all(files: &[PathBuf], read: fn(&Path) -> Option<Raw>) -> Vec<Raw> {
    files.iter().filter_map(|p| cached(p, read)).collect()
}

/// Codex'in klasorunde taranan azami dosya. Kayitlar gun gun birikiyor ve
/// proje bilgisi yalnizca dosyanin icinde; en yeniler oncelikli.
const MAX_CODEX_FILES: usize = 4000;

/// Butun araclarin oturumlari ve verilen klasorlerin anahtarlari.
///
/// `since` arayuzdeki son sonucun `revision`i; degisen bir sey yoksa `None`.
/// Arac calisirken tarama birkac saniyede bir tekrarlaniyor ve yuzlerce
/// oturumluk listeyi her seferinde arayuze gecirmek gereksiz.
pub fn scan(roots: &Roots, folders: &[String], since: Option<&str>) -> Option<AgentScan> {
    ask_shares(folders.iter().map(String::as_str));

    let mut places: HashMap<String, Place> = HashMap::new();
    let mut place = |path: &str| -> Place {
        places
            .entry(path.to_string())
            .or_insert_with(|| locate(Path::new(path)))
            .clone()
    };

    let open = open_sessions(roots);
    let mut tools = Vec::new();
    let mut sessions: Vec<AgentSession> = Vec::new();
    for tool in Tool::ALL {
        let dir = roots.sessions_dir(tool);
        if !dir.is_dir() {
            continue;
        }
        tools.push(tool);
        let raws = match tool {
            Tool::Claude => read_all(&claude_files(&dir), claude_read),
            Tool::Codex => codex_sessions(&roots.codex),
            Tool::Gemini => gemini_sessions(&roots.gemini),
            Tool::Grok => read_all(&grok_files(&dir), grok_read),
            Tool::Qwen => read_all(&qwen_files(&dir), qwen_read),
        };
        for raw in raws {
            if !valid_id(&raw.id) || raw.cwd.is_empty() {
                continue;
            }
            let at = place(&raw.cwd);
            let now = open.get(&(tool, raw.id.clone())).copied();
            sessions.push(AgentSession {
                tool,
                open: now.map(|(at, _)| at),
                activity: now.and_then(|(_, activity)| activity),
                id: raw.id,
                title: raw.title,
                cwd: raw.cwd,
                folder_key: at.folder_key,
                root: at.root,
                root_key: at.root_key,
                branch: raw.branch,
                created_at: raw.created_at,
                updated_at: raw.updated_at,
                origin: raw.origin,
                missing: at.missing,
            });
        }
    }

    // Ayni oturum iki dosyada olabiliyor (Codex'te geri alinmis bir konu,
    // Claude'da tasinmis bir klasor). En son yazilan kaliyor, acilis zamani
    // ilkinden: listedeki yeri degismesin.
    sessions.sort_by(|a, b| {
        (a.tool as u8, &a.id, b.updated_at).cmp(&(b.tool as u8, &b.id, a.updated_at))
    });
    sessions.dedup_by(|older, kept| {
        let same = older.tool == kept.tool && older.id == kept.id;
        if same {
            kept.created_at = kept.created_at.min(older.created_at);
        }
        same
    });
    // Kararli sira: ozet ayni listede ayni ciksin.
    sessions.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id)));

    let folders = folders
        .iter()
        .map(|path| {
            let at = place(path);
            FolderInfo {
                path: path.clone(),
                folder_key: at.folder_key,
                root: at.root,
                root_key: at.root_key,
            }
        })
        .collect();

    let mut out = AgentScan { revision: String::new(), tools, folders, sessions };
    out.revision = revision(&out);
    (since != Some(out.revision.as_str())).then_some(out)
}

/// Sonucun ozeti: icerik ayniysa ayni. Surecler arasi saklanmiyor, o yuzden
/// standart karma yetiyor.
fn revision(scan: &AgentScan) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    serde_json::to_string(scan).unwrap_or_default().hash(&mut h);
    format!("{:016x}", h.finish())
}

// ------------------------------------------------------------------ klasor

/// Bir klasorun karsilastirma bilgisi.
#[derive(Debug, Clone, PartialEq)]
struct Place {
    folder_key: String,
    root: Option<String>,
    root_key: Option<String>,
    missing: bool,
}

/// Kapali ag sunucusuna taninan sure; acik olan milisaniyelerde yanit veriyor.
const SHARE_WAIT: Duration = Duration::from_secs(3);
/// Yanitin omru; dolunca paylasim yeniden soruluyor.
const SHARE_FRESH: Duration = Duration::from_secs(30);

/// Bir ag paylasimina sorulan son soru; `open` yanit gelene kadar bos.
struct Share {
    at: Instant,
    open: Option<bool>,
}

/// Ag paylasimi simdi yanit veriyor mu? `ask` diske soran is.
///
/// OLCULDU: kapali sunucudaki TEK bir klasoru sormak 42 sn suruyor. `scan` her
/// sekmenin ve her oturumun klasorunu soruyor; 32 ms suren liste o kadar gec
/// geliyordu. Soru bu yuzden ayri bir is parcaciginda: sure dolunca
/// beklenmiyor, gec gelen yaniti sonraki tarama goruyor. Yanit gelmeden ayni
/// paylasim bir daha sorulmuyor.
fn share_open(share: PathBuf, wait: Duration, ask: fn(&Path) -> bool) -> bool {
    static SHARES: Mutex<BTreeMap<PathBuf, Share>> = Mutex::new(BTreeMap::new());
    static ANSWERED: Condvar = Condvar::new();

    let mut shares = SHARES.lock();
    let asked = match shares.get(&share) {
        Some(last) if last.open.is_none() || last.at.elapsed() < SHARE_FRESH => last.at,
        _ => {
            let at = Instant::now();
            shares.insert(share.clone(), Share { at, open: None });
            let share = share.clone();
            std::thread::spawn(move || {
                let open = Some(ask(&share));
                SHARES.lock().insert(share, Share { at: Instant::now(), open });
                ANSWERED.notify_all();
            });
            at
        }
    };
    let answer = |all: &BTreeMap<PathBuf, Share>| all.get(&share).and_then(|last| last.open);
    let left = wait.saturating_sub(asked.elapsed());
    ANSWERED.wait_while_for(&mut shares, |all| answer(all).is_none(), left);
    answer(&shares).unwrap_or(false)
}

/// Yollarin paylasimlarini beklemeden sorar. Klasorleri sirayla gezecek olan
/// once bunu cagiriyor: kapali sunucular ayni anda bekleniyor, art arda degil.
pub fn ask_shares<'a>(paths: impl Iterator<Item = &'a str>) {
    for share in paths.filter_map(|path| share_of(Path::new(path))) {
        share_open(share, Duration::ZERO, share_answers);
    }
}

/// Yol, su an yanit vermeyen bir ag sunucusunda mi; yerel yol hicbir zaman.
pub fn share_closed(path: &Path) -> bool {
    share_of(path).is_some_and(|share| !share_open(share, SHARE_WAIT, share_answers))
}

/// Izin verilmeyen paylasim da ACIK: altindaki klasor okunabiliyor olabilir.
fn share_answers(share: &Path) -> bool {
    match std::fs::metadata(share) {
        Ok(_) => true,
        Err(e) => e.kind() == std::io::ErrorKind::PermissionDenied,
    }
}

/// Yolun ag paylasimi (`\\sunucu\pay\`); yerel yolda ve Windows disinda yok.
fn share_of(path: &Path) -> Option<PathBuf> {
    use std::path::{Component, Prefix};
    match path.components().next()? {
        Component::Prefix(p) if matches!(p.kind(), Prefix::UNC(..) | Prefix::VerbatimUNC(..)) => {
            Some(Path::new(p.as_os_str()).join(r"\"))
        }
        _ => None,
    }
}

/// Klasoru ve ait oldugu PROJEYI bulur.
///
/// "Sessionlar proje bazli gosterilmeli, karismamali" kuralinin zemini. Proje,
/// klasorun icinde bulundugu git deposunun koku:
///
///  * `git worktree` ile acilmis calisma agaci ana deponun projesi (Claude
///    Code'un `--worktree`si oturumu orada aciyor),
///  * alt modul kendi projesi,
///  * depo olmayan klasor yalnizca KENDISI: ust klasoru saymak `~/Work`de
///    acilmis bir sekmeye altindaki butun projeleri gosterirdi.
///
/// Ev klasoru, onun ustleri ve surucu koku proje degil - ev klasorunde bir
/// `.git` (dotfiles deposu) olsa bile: altindaki depo olmayan her klasor ayni
/// projeye dusup karisirdi. Oradaki oturumlar yalnizca calistirildiklari
/// sekmenin grubunda gorunuyor (arayuzdeki bag, `lib/agentSessions.ts`).
///
/// Silinmis bir klasor (kaldirilmis worktree) var olan en yakin ustunden
/// araniyor.
fn locate(path: &Path) -> Place {
    if share_closed(path) {
        // Asagisi da hicbir sey bulamaz, yalnizca cok gec soylerdi.
        let root = path.parent().map(|_| path);
        return Place {
            folder_key: path_key(path),
            root_key: root.map(path_key),
            root: root.map(display_path),
            missing: true,
        };
    }
    let real = real_path(path);
    let folder_key = path_key(&real);
    let home = dirs::home_dir().map(|h| real_path(&h));
    let root = project_root(&real, home.as_deref());
    Place {
        folder_key,
        root_key: root.as_deref().map(path_key),
        root: root.map(|r| display_path(&r)),
        missing: !real.is_dir(),
    }
}

/// Sembolik baglari ve (macOS, Windows) harf buyuklugunu cozulmus yol. Kabuk
/// `$PWD`yi yazildigi gibi bildiriyor (`cd ~/work`), arac ise cekirdegin
/// verdigi yolu yaziyor (`~/Work`).
///
/// Klasor silinmisse var olan en yakin ustu cozuluyor, kalani arkasina
/// ekleniyor: bagli bir klasorun altindaki eski worktree de ayni projede kalsin.
pub(crate) fn real_path(path: &Path) -> PathBuf {
    let mut rest = Vec::new();
    let mut dir = path;
    loop {
        if let Ok(real) = std::fs::canonicalize(dir) {
            return rest.iter().rev().fold(real, |at, name| at.join(name));
        }
        match (dir.parent(), dir.file_name()) {
            (Some(up), Some(name)) if !up.as_os_str().is_empty() => {
                rest.push(name.to_os_string());
                dir = up;
            }
            _ => return path.to_path_buf(),
        }
    }
}

/// Windows'ta `canonicalize` `\\?\C:\...` veriyor; gosterim ve anahtar icin
/// on eksiz hali.
pub(crate) fn display_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) => match rest.strip_prefix(r"UNC\") {
            Some(share) => format!(r"\\{share}"),
            None => rest.to_string(),
        },
        None => text.into_owned(),
    }
}

/// Karsilastirma anahtari: `/` ayirici, sonda ayirici yok, Windows'ta kucuk
/// harf.
pub(crate) fn path_key(path: &Path) -> String {
    let text = display_path(path);
    let text = if cfg!(windows) { text.replace('\\', "/").to_lowercase() } else { text };
    let trimmed = text.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".into()
    } else {
        trimmed.to_string()
    }
}

/// Klasorun projesi; gerekcesi `locate`te. `home` cozulmus ev klasoru.
fn project_root(path: &Path, home: Option<&Path>) -> Option<PathBuf> {
    let is_project = |dir: &Path| {
        dir.parent().is_some() && !home.is_some_and(|h| h.starts_with(dir))
    };
    let mut dir = Some(path);
    while let Some(cur) = dir {
        if !is_project(cur) {
            break;
        }
        let git = cur.join(".git");
        if git.is_dir() {
            return Some(cur.to_path_buf());
        }
        if git.is_file() {
            let main = worktree_main(&git).map(|m| real_path(&m)).filter(|m| is_project(m));
            return Some(main.unwrap_or_else(|| cur.to_path_buf()));
        }
        dir = cur.parent();
    }
    is_project(path).then(|| path.to_path_buf())
}

/// `.git` DOSYASI bir calisma agacininsa ana deponun koku.
///
/// `gitdir: <ana>/.git/worktrees/<ad>`. Alt modulde yol
/// `<ana>/.git/modules/<ad>`: o ayri bir proje, `None`.
pub(crate) fn worktree_main(git_file: &Path) -> Option<PathBuf> {
    let raw = crate::git::path_in_file(git_file, "gitdir: ")?;
    let base = git_file.parent()?;
    // Baska bir ag konumunu gosteren `.git` dosyasi izlenmiyor: cagiran bulunan yolu
    // diskte cozuyor, o adrese dokunmak oturum ozetini karsi sunucuya gonderirdi.
    if crate::git::network_redirect(base, &raw) {
        return None;
    }
    let target = base.join(raw);
    let worktrees = target.parent()?;
    if worktrees.file_name()? != "worktrees" {
        return None;
    }
    let git = worktrees.parent()?;
    (git.file_name()? == ".git").then(|| git.parent().map(Path::to_path_buf))?
}

// ----------------------------------------------------------------- okuma

/// Bastan ya da sondan okunan ilk parca ve bastan okumanin tavani.
const CHUNK: u64 = 64 * 1024;
const HEAD_MAX: u64 = 4 * 1024 * 1024;
const TAIL_MAX: u64 = 1024 * 1024;
/// Tamami okunan dosyalarin (summary.json, eski Gemini kayitlari) tavani.
const WHOLE_MAX: u64 = 32 * 1024 * 1024;

fn read_range(path: &Path, start: u64, len: u64) -> Option<Vec<u8>> {
    let mut file = std::fs::File::open(path).ok()?;
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut out = Vec::new();
    file.take(len).read_to_end(&mut out).ok()?;
    Some(out)
}

pub(crate) fn read_json(path: &Path) -> Option<Value> {
    if stamp(path)?.len > WHOLE_MAX {
        return None;
    }
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

/// Parcadaki tam satirlar, JSON olarak. Yarim kalan ilk/son satir atiliyor;
/// cozulemeyen satir atlaniyor.
fn rows(bytes: &[u8], cut_first: bool, cut_last: bool) -> Vec<Value> {
    let mut lines: Vec<&[u8]> = bytes.split(|b| *b == b'\n').collect();
    if cut_last {
        lines.pop();
    }
    lines
        .iter()
        .skip(usize::from(cut_first))
        .filter(|l| !l.is_empty())
        .filter_map(|l| serde_json::from_slice(l).ok())
        .collect()
}

/// Dosyanin basi: `enough` saglanana kadar buyuyerek (64 KB -> 4 MB).
fn head_rows(path: &Path, len: u64, enough: impl Fn(&[Value]) -> bool) -> Vec<Value> {
    let mut size = CHUNK;
    loop {
        let Some(bytes) = read_range(path, 0, size) else {
            return Vec::new();
        };
        let found = rows(&bytes, false, size < len);
        if size >= len || size >= HEAD_MAX || enough(&found) {
            return found;
        }
        size *= 8;
    }
}

/// Dosyanin sonu: `enough` saglanana kadar buyuyerek (64 KB -> 1 MB).
fn tail_rows(path: &Path, len: u64, enough: impl Fn(&[Value]) -> bool) -> Vec<Value> {
    tail_rows_to(path, len, TAIL_MAX, enough)
}

fn tail_rows_to(
    path: &Path,
    len: u64,
    max: u64,
    enough: impl Fn(&[Value]) -> bool,
) -> Vec<Value> {
    let mut size = CHUNK;
    loop {
        let start = len.saturating_sub(size);
        let Some(bytes) = read_range(path, start, size) else {
            return Vec::new();
        };
        let found = rows(&bytes, start > 0, false);
        if start == 0 || size >= max || enough(&found) {
            return found;
        }
        size *= 4;
    }
}

pub(crate) fn text<'a>(row: &'a Value, key: &str) -> Option<&'a str> {
    row.get(key)?.as_str()
}

pub(crate) fn time_of(row: &Value) -> Option<i64> {
    parse_iso(text(row, "timestamp")?)
}

fn last_time(rows: &[Value]) -> Option<i64> {
    rows.iter().rev().find_map(time_of)
}

/// Kimlik surdurme komutuna (`claude --resume <id>`) giriyor ve komut bir
/// KABUKTA kosuyor: harf, rakam ve `._-` disinda hicbir karakter kabul
/// edilmiyor, `-` ile de baslayamiyor (bayrak sanilirdi). Dosya adlari ve
/// iceriklerinden geliyor, guvenilmez.
pub fn valid_id(id: &str) -> bool {
    id.len() <= 128
        && id.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && id.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
}

/// Gosterilecek baslik: tek satir, denetim karakteri yok, en cok 160 harf.
pub(crate) fn clean_title(raw: &str) -> Option<String> {
    let line = raw
        .split(|c: char| c.is_whitespace() || c.is_control())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    if line.is_empty() {
        return None;
    }
    if line.chars().count() <= 160 {
        return Some(line);
    }
    let mut cut: String = line.chars().take(159).collect();
    cut.push('…');
    Some(cut)
}

/// ISO 8601 / RFC 3339 zamanini milisaniyeye cevirir.
///
/// `2026-10-11T08:12:33.123Z`, `...33Z`, `...33.123456789+03:00`. Tarih
/// kutuphanesi eklememek icin elle: araclarin hepsi bu tek bicimi yaziyor.
fn parse_iso(value: &str) -> Option<i64> {
    let (date, rest) = value.trim().split_once(['T', ' '])?;
    let mut parts = date.split('-');
    let year: i64 = digits(parts.next()?, 4)?;
    let month: i64 = digits(parts.next()?, 2)?;
    let day: i64 = digits(parts.next()?, 2)?;
    if parts.next().is_some() || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }

    let zone_at = rest.find(['Z', 'z', '+', '-']);
    let (clock, zone) = match zone_at {
        Some(at) => (rest.get(..at)?, rest.get(at..)?),
        None => (rest, "Z"),
    };
    let (hms, fraction) = clock.split_once('.').unwrap_or((clock, ""));
    let mut parts = hms.split(':');
    let hour: i64 = digits(parts.next()?, 2)?;
    let minute: i64 = digits(parts.next()?, 2)?;
    let second: i64 = digits(parts.next().unwrap_or("00"), 2)?;
    if hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    if !fraction.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let ms: i64 = fraction.chars().chain("000".chars()).take(3).collect::<String>().parse().ok()?;

    let offset = if zone.eq_ignore_ascii_case("z") {
        0
    } else {
        let sign = if zone.starts_with('-') { -1 } else { 1 };
        let bare: String = zone.chars().filter(char::is_ascii_digit).collect();
        let hours: i64 = bare.get(..2)?.parse().ok()?;
        let minutes: i64 = bare.get(2..4).unwrap_or("00").parse().ok()?;
        sign * (hours * 60 + minutes)
    };

    // Howard Hinnant, days_from_civil.
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468;
    Some((((days * 24 + hour) * 60 + minute - offset) * 60 + second) * 1000 + ms)
}

fn digits(value: &str, len: usize) -> Option<i64> {
    (value.len() == len && value.chars().all(|c| c.is_ascii_digit()))
        .then(|| value.parse().ok())?
}

/// Klasorun girdileri; okunamayan girdi atlaniyor.
pub(crate) fn entries(dir: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(dir)
        .map(|it| it.flatten().map(|e| e.path()).collect())
        .unwrap_or_default()
}

pub(crate) fn stem(path: &Path) -> Option<&str> {
    path.file_stem()?.to_str()
}

pub(crate) fn has_ext(path: &Path, ext: &str) -> bool {
    path.extension().is_some_and(|e| e == ext)
}

/// `8-4-4-4-12` onaltilik kimlik.
fn is_uuid(value: &str) -> bool {
    let mut lens = value.split('-').map(|p| {
        p.chars().all(|c| c.is_ascii_hexdigit()).then_some(p.len())
    });
    [8, 4, 4, 4, 12].iter().all(|want| lens.next() == Some(Some(*want))) && lens.next().is_none()
}

// ------------------------------------------------------------ Claude Code

/// `<ayar>/projects/<klasor>/<uuid>.jsonl`.
///
/// Klasor adi calisma klasorunun harf ve rakam disi karakterleri `-` yapilmis
/// hali. Alt ajanlarin kayitlari alt klasorde (`<uuid>/subagents/`), eski
/// surumlerde `agent-*.jsonl` olarak yan yana: ad UUID degilse atlaniyor.
fn claude_files(projects: &Path) -> Vec<PathBuf> {
    entries(projects)
        .iter()
        .flat_map(|dir| entries(dir))
        .filter(|p| has_ext(p, "jsonl") && stem(p).is_some_and(is_uuid))
        .collect()
}

/// Calisma klasorunun Claude'daki klasor adi.
pub(crate) fn claude_dir_name(cwd: &str) -> String {
    cwd.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect()
}

/// Isler sayfasinin Claude'a verdigi adin on eki: `claude agents` listesinde
/// kimin isi oldugu gorunsun. Burada yazilmiyor, isin simgesi var.
pub(crate) const JOB_PREFIX: &str = "N-Terminal: ";

/// Bir Claude konusmasi.
///
/// Dayanilan alanlar (2.1.x kayitlarindan): mesaj satirlarinda `cwd`,
/// `timestamp`, `gitBranch`, `entrypoint`, `isSidechain`; baslik satirlari
/// `custom-title.customTitle` (kullanicinin `/rename`i), `agent-name.agentName`,
/// `ai-title.aiTitle`, `summary.summary`. Claude baslik satirlarini kuyrukta
/// tazeliyor, o yuzden once son 64 KB'ye bakiliyor.
fn claude_read(path: &Path) -> Option<Raw> {
    let len = stamp(path)?.len;
    let is_message = |r: &Value| matches!(text(r, "type"), Some("user" | "assistant"));
    let head = head_rows(path, len, |rows| {
        rows.iter().any(|r| text(r, "cwd").is_some()) && rows.iter().any(is_message)
    });
    let tail = tail_rows(path, len, |rows| last_time(rows).is_some());
    // Hic mesaj yok: arac acilip kapatilmis, surdurulecek bir sey yok. Kuyruga
    // da bakiliyor: ilk istem buyuk bir gorselse satiri bastan okunana sigmiyor.
    let first = head.iter().chain(&tail).find(|r| is_message(r))?;
    if first.get("isSidechain").and_then(Value::as_bool) == Some(true) {
        return None;
    }

    // `/cd` ve worktree'den cikis oturumun klasorunu degistirebiliyor; dosyanin
    // durdugu klasorle eslesen kayit oturumun ait oldugu yer.
    let dir = path.parent()?.file_name()?.to_str()?;
    let cwds = || head.iter().chain(&tail).filter_map(|r| text(r, "cwd"));
    let cwd = cwds().find(|c| claude_dir_name(c) == dir).or_else(|| cwds().next())?;

    let entry = |rows: &[Value], want: &str| {
        rows.iter().any(|r| text(r, "entrypoint") == Some(want))
    };
    let origin = match head.iter().chain(&tail).find_map(|r| text(r, "entrypoint")) {
        _ if text(first, "sessionKind") == Some("bg") => Origin::Background,
        // Masaustunde baslayip terminalde surdurulmus: terminalin de oturumu.
        _ if entry(&tail, "cli") => Origin::Terminal,
        None | Some("cli") => Origin::Terminal,
        // `claude -p` ve SDK: betiklerin ve araclarin actigi oturumlar.
        Some(e) if e.starts_with("sdk") || e.contains("action") || e == "mcp" => return None,
        Some(_) => Origin::App,
    };

    let named = |kind: &str, key: &str| {
        tail.iter()
            .rev()
            .chain(head.iter().rev())
            .filter(|r| text(r, "type") == Some(kind))
            .find_map(|r| clean_title(text(r, key)?))
    };
    let title = named("custom-title", "customTitle")
        .or_else(|| named("agent-name", "agentName"))
        .or_else(|| named("ai-title", "aiTitle"))
        .or_else(|| named("summary", "summary"))
        .or_else(|| claude_prompt(&head))
        .or_else(|| named("last-prompt", "lastPrompt"))
        .map(|title| match title.strip_prefix(JOB_PREFIX) {
            Some(own) if origin == Origin::Background => own.to_string(),
            _ => title,
        });

    let started = head.iter().chain(&tail).find_map(time_of)?;
    let updated_at = last_time(&tail).unwrap_or(started);
    // Catallanmis oturum (`--fork-session`, `/branch`) eski mesajlari ESKI
    // zamanlariyla kopyaliyor; kendi yasi dosyanin yasi.
    let forked = head.iter().any(|r| r.get("forkedFrom").is_some());
    let born = millis(std::fs::metadata(path).ok().and_then(|m| m.created().ok()));
    let created_at = if forked && (started..=updated_at).contains(&born) { born } else { started };

    Some(Raw {
        id: stem(path)?.to_string(),
        title,
        cwd: cwd.to_string(),
        branch: head.iter().chain(&tail).find_map(|r| text(r, "gitBranch")).and_then(branch_name),
        created_at,
        updated_at,
        origin,
    })
}

/// Bos ve ayrik (`HEAD`) dal adi gosterilmiyor.
fn branch_name(value: &str) -> Option<String> {
    let name = value.trim();
    (!name.is_empty() && name != "HEAD").then(|| name.to_string())
}

/// Konusmanin ilk GERCEK istemi.
///
/// Claude kendi ekledigi metinleri de `user` satiri olarak yaziyor: `isMeta`,
/// sikistirma ozeti, arac sonucu, `<command-name>` gibi etiketli parcalar.
/// Yalnizca bir egik cizgi komutu varsa onun adi yedek.
fn claude_prompt(head: &[Value]) -> Option<String> {
    let mut command = None;
    for row in head {
        let flag = |key: &str| row.get(key).and_then(Value::as_bool) == Some(true);
        if text(row, "type") != Some("user") || flag("isMeta") || flag("isCompactSummary") {
            continue;
        }
        let Some(content) = row.get("message").and_then(|m| m.get("content")) else {
            continue;
        };
        for part in message_texts(content) {
            let part = part.trim();
            if let Some(rest) = part.split("<command-name>").nth(1) {
                command = command.or_else(|| clean_title(rest.split('<').next()?));
            }
            if !is_injected(part) {
                if let Some(title) = clean_title(part) {
                    return Some(title);
                }
            }
        }
    }
    command
}

/// `content` duz metin ya da `[{type:"text", text}]` olabiliyor.
pub(crate) fn message_texts(content: &Value) -> Vec<&str> {
    match content {
        Value::String(s) => vec![s.as_str()],
        Value::Array(parts) => parts
            .iter()
            .filter(|p| !matches!(text(p, "type"), Some("tool_result" | "tool_use")))
            // Gemini ve Qwen dusunceyi de `text` ile yaziyor.
            .filter(|p| p.get("thought").and_then(Value::as_bool) != Some(true))
            .filter_map(|p| text(p, "text"))
            .collect(),
        _ => Vec::new(),
    }
}

/// Kullanicinin yazmadigi metin: `<etiket>...` ya da aracin kendi notu.
fn is_injected(part: &str) -> bool {
    let tagged = part
        .strip_prefix('<')
        .and_then(|r| r.chars().next())
        .is_some_and(|c| c.is_ascii_lowercase());
    part.is_empty() || tagged || part.starts_with("[Request interrupted")
}

// -------------------------------------------------------------- Codex CLI

/// `<CODEX_HOME>/sessions/YYYY/MM/DD/rollout-<zaman>-<kimlik>.jsonl`.
///
/// Kullanicinin verdigi adlar ayri bir dosyada (`session_index.jsonl`, sona
/// eklenen satirlar; kimligin son satiri gecerli). Arsivlenenler baska bir
/// klasorde (`archived_sessions`) ve listeye girmiyor.
fn codex_files(home: &Path) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = Vec::new();
    // Adlar tarihle basliyor: sozluk sirasi zaman sirasi, en yeni once.
    let newest = |dir: &Path| {
        let mut list = entries(dir);
        list.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
        list
    };
    'all: for year in newest(&home.join("sessions")) {
        for month in newest(&year) {
            for day in newest(&month) {
                for file in newest(&day) {
                    let ok = has_ext(&file, "jsonl")
                        && stem(&file).is_some_and(|s| s.starts_with("rollout-"));
                    if ok {
                        files.push(file);
                    }
                    if files.len() >= MAX_CODEX_FILES {
                        break 'all;
                    }
                }
            }
        }
    }
    files
}

fn codex_sessions(home: &Path) -> Vec<Raw> {
    let names = codex_names(&home.join("session_index.jsonl"));
    codex_files(home)
        .iter()
        .filter_map(|p| cached(p, codex_read))
        .map(|mut raw| {
            if let Some(name) = names.get(&raw.id) {
                raw.title = Some(name.clone());
            }
            raw
        })
        .collect()
}

fn codex_names(index: &Path) -> HashMap<String, String> {
    let Some(at) = stamp(index) else {
        return HashMap::new();
    };
    let start = at.len.saturating_sub(HEAD_MAX);
    let bytes = read_range(index, start, HEAD_MAX).unwrap_or_default();
    rows(&bytes, start > 0, false)
        .iter()
        .filter_map(|r| Some((text(r, "id")?.to_string(), clean_title(text(r, "thread_name")?)?)))
        .collect()
}

/// Bir Codex konusmasi.
///
/// Ilk satir `session_meta`: `id`, `timestamp`, `cwd`, `source`, `git.branch`
/// (codex-rs/protocol `SessionMetaLine`). `source` alani `cli` ise terminal;
/// `vscode` (yazilmamissa varsayilan) ve `custom` IDE ile masaustu; `exec`,
/// `mcp`, alt ajan ve ic oturumlar listeye girmiyor.
fn codex_read(path: &Path) -> Option<Raw> {
    let len = stamp(path)?.len;
    let head = head_rows(path, len, codex_has_prompt);
    let meta = head.iter().find(|r| text(r, "type") == Some("session_meta"))?.get("payload")?;

    let origin = match meta.get("source") {
        Some(Value::String(s)) if s == "cli" => Origin::Terminal,
        None | Some(Value::Null) => Origin::App,
        Some(Value::String(s)) if s == "vscode" => Origin::App,
        Some(Value::Object(o)) if o.contains_key("custom") => Origin::App,
        _ => return None,
    };
    if text(meta, "thread_source").is_some_and(|s| s != "user") {
        return None;
    }

    // Istemsiz kayit: acilip kapatilmis, `codex resume` da gostermiyor.
    if !codex_has_prompt(&head) {
        return None;
    }
    let created_at = text(meta, "timestamp").and_then(parse_iso).or_else(|| head.iter().find_map(time_of))?;
    let tail = tail_rows(path, len, |rows| last_time(rows).is_some());
    Some(Raw {
        id: text(meta, "id")?.to_string(),
        title: codex_prompt(&head),
        cwd: text(meta, "cwd")?.to_string(),
        branch: meta.get("git").and_then(|g| text(g, "branch")).and_then(branch_name),
        created_at,
        updated_at: last_time(&tail).unwrap_or(created_at),
        origin,
    })
}

/// Kullanici bir sey yazmis mi. Yalnizca gorsel gonderilmis bir ilk istemin
/// metni bos; o da surdurulebilir bir oturum.
fn codex_has_prompt(rows: &[Value]) -> bool {
    codex_prompt(rows).is_some()
        || rows
            .iter()
            .filter_map(|r| r.get("payload"))
            .any(|p| text(p, "type") == Some("user_message"))
}

/// Ilk kullanici istemi: `event_msg/user_message` (ya da yeni kayitlarda
/// `item_completed` icinde `UserMessage`), yoksa modele giden `message`.
fn codex_prompt(head: &[Value]) -> Option<String> {
    let event = head
        .iter()
        .filter(|r| text(r, "type") == Some("event_msg"))
        .filter_map(|r| r.get("payload"))
        .find_map(|p| match text(p, "type")? {
            "user_message" => codex_text(text(p, "message")?),
            "item_completed" => {
                let item = p.get("item")?;
                (text(item, "type")? == "UserMessage")
                    .then(|| message_texts(item.get("content")?).into_iter().find_map(codex_text))?
            }
            _ => None,
        });
    event.or_else(|| {
        head.iter()
            .filter(|r| text(r, "type") == Some("response_item"))
            .filter_map(|r| r.get("payload"))
            .filter(|p| text(p, "type") == Some("message") && text(p, "role") == Some("user"))
            .filter_map(|p| p.get("content"))
            .flat_map(message_texts)
            .find_map(codex_text)
    })
}

/// Codex'in ekledigi baglam (`<environment_context>`, `# AGENTS.md ...`)
/// istem degil. IDE'den gelen mesajda asil istem isaretin ARKASINDA
/// (codex-rs/protocol `USER_MESSAGE_BEGIN`).
fn codex_text(raw: &str) -> Option<String> {
    clean_title(codex_body(raw)?)
}

fn codex_body(raw: &str) -> Option<&str> {
    let body = raw.rsplit("## My request for Codex:").next().unwrap_or(raw).trim();
    (!is_injected(body) && !body.starts_with("# AGENTS.md instructions")).then_some(body)
}

// ------------------------------------------------------------- Gemini CLI

/// `<ev>/.gemini/tmp/<proje>/chats/session-<zaman>-<kisa kimlik>.jsonl`
/// (eskisi `.json`, tek nesne).
///
/// Proje klasoru `.project_root` dosyasinda ya da `projects.json`da
/// (yol -> kisa ad). Ikisi de yoksa ad yolun geri cozulemeyen ozeti: oturumun
/// hangi projede oldugu bilinemiyor, listeye girmiyor.
fn gemini_sessions(home: &Path) -> Vec<Raw> {
    let registry = read_json(&home.join("projects.json"));
    let known: HashMap<&str, &str> = registry
        .as_ref()
        .and_then(|r| r.get("projects")?.as_object())
        .map(|m| m.iter().filter_map(|(path, id)| Some((id.as_str()?, path.as_str()))).collect())
        .unwrap_or_default();

    let mut out = Vec::new();
    for project in entries(&home.join("tmp")) {
        let files = gemini_files(&project);
        if files.is_empty() {
            continue;
        }
        let marker = std::fs::read_to_string(project.join(".project_root")).ok();
        let name = project.file_name().and_then(|n| n.to_str());
        let Some(cwd) = marker
            .as_deref()
            .map(str::trim)
            .filter(|p| !p.is_empty())
            .or_else(|| known.get(name?).copied())
        else {
            continue;
        };
        for file in files {
            // Klasor bilgisi dosyada yok; onbellege yazilan kayit bos klasorlu.
            if let Some(mut raw) = cached(&file, gemini_read) {
                raw.cwd = cwd.to_string();
                out.push(raw);
            }
        }
    }
    out
}

/// Bir projenin konusma dosyalari.
fn gemini_files(project: &Path) -> Vec<PathBuf> {
    entries(&project.join("chats")).into_iter().filter(|p| is_gemini_chat(p)).collect()
}

/// IDE eklentisinin sunucusu (`...-a2a-serv.jsonl`) ayni klasore yaziyor ve
/// sayisi binleri buluyor (olculen makinede 7987). Icerigi acmadan, adindan
/// eleniyor.
fn is_gemini_chat(path: &Path) -> bool {
    (has_ext(path, "jsonl") || has_ext(path, "json"))
        && stem(path).is_some_and(|s| s.starts_with("session-") && !s.ends_with("-a2a-serv"))
}

/// Bir Gemini konusmasi (packages/core chatRecordingTypes.ts).
fn gemini_read(path: &Path) -> Option<Raw> {
    let len = stamp(path)?.len;
    let is_user = |r: &Value| text(r, "type") == Some("user");
    let is_message = |r: &Value| matches!(text(r, "type"), Some("user" | "gemini"));

    let (meta, messages, tail) = if has_ext(path, "json") {
        let whole = read_json(path)?;
        let messages = whole.get("messages")?.as_array()?.clone();
        (whole, messages, Vec::new())
    } else {
        let head = head_rows(path, len, |rows| gemini_prompt(rows).is_some());
        let tail = tail_rows(path, len, |rows| last_time(rows).is_some());
        (head.first()?.clone(), head, tail)
    };
    if text(&meta, "kind") == Some("subagent") || !messages.iter().any(is_message) {
        return None;
    }

    // `{"$set": {summary, lastUpdated}}` satirlari ilk satirin alanlarini ezer.
    let set = |key: &str| {
        tail.iter()
            .rev()
            .chain(messages.iter().rev())
            .find_map(|r| text(r.get("$set")?, key))
            .or_else(|| text(&meta, key))
    };
    let created_at = parse_iso(text(&meta, "startTime")?)?;
    let updated_at = [
        set("lastUpdated").and_then(parse_iso),
        last_time(&tail),
        last_time(&messages),
        Some(created_at),
    ]
    .into_iter()
    .flatten()
    .max()?;
    Some(Raw {
        id: text(&meta, "sessionId")?.to_string(),
        title: set("summary").and_then(clean_title).or_else(|| gemini_prompt(&messages)).or_else(|| {
            // Yalnizca egik cizgi komutu yazilmis: Gemini de onu gosteriyor.
            messages.iter().filter(|r| is_user(r)).find_map(|r| {
                message_texts(r.get("content")?).into_iter().find_map(clean_title)
            })
        }),
        cwd: String::new(),
        branch: None,
        created_at,
        updated_at,
        origin: Origin::Terminal,
    })
}

/// Komut (`/`) ve yardim (`?`) olmayan ilk istem.
fn gemini_prompt(rows: &[Value]) -> Option<String> {
    rows.iter()
        .filter(|r| text(r, "type") == Some("user"))
        .filter_map(|r| r.get("content"))
        .flat_map(message_texts)
        .filter(|t| !t.starts_with(['/', '?']) && !is_injected(t.trim()))
        .find_map(clean_title)
}

// ------------------------------------------------------------- Grok Build

/// `<GROK_HOME>/sessions/<kodlanmis klasor>/<kimlik>/summary.json`.
///
/// Klasor `info.cwd`de yaziyor; klasor adini cozmeye gerek yok.
fn grok_files(sessions: &Path) -> Vec<PathBuf> {
    entries(sessions)
        .iter()
        .flat_map(|project| entries(project))
        .map(|dir| dir.join("summary.json"))
        .collect()
}

/// Bir Grok oturumu (xai-org/grok-build, `Summary`).
fn grok_read(path: &Path) -> Option<Raw> {
    let s = read_json(path)?;
    let info = s.get("info")?;
    let kind = text(&s, "session_kind").unwrap_or("");
    let hidden = s
        .get("hidden")
        .and_then(Value::as_bool)
        .unwrap_or_else(|| kind.starts_with("subagent"));
    if hidden || kind.starts_with("subagent") || kind == "headless" {
        return None;
    }
    let count = |key: &str| s.get(key).and_then(Value::as_u64).unwrap_or(0);
    let title = [text(&s, "generated_title"), text(&s, "session_summary")]
        .into_iter()
        .flatten()
        .find_map(clean_title);
    // Bos kabuk: acilmis, hic yazilmamis, catal da degil.
    if title.is_none()
        && count("num_messages") == 0
        && count("num_chat_messages") == 0
        && text(&s, "parent_session_id").is_none()
    {
        return None;
    }
    let time = |key: &str| text(&s, key).and_then(parse_iso);
    let created_at = time("created_at")?;
    Some(Raw {
        id: text(info, "id")?.to_string(),
        title,
        // Worktree'de acilan oturum asil projesine sayiliyor.
        cwd: text(&s, "source_workspace_dir")
            .filter(|p| !p.is_empty())
            .or_else(|| text(info, "cwd"))?
            .to_string(),
        branch: text(&s, "head_branch").and_then(branch_name),
        created_at,
        updated_at: time("last_active_at")
            .into_iter()
            .chain(time("updated_at"))
            .max()
            .unwrap_or(created_at),
        origin: Origin::Terminal,
    })
}

// -------------------------------------------------------------- Qwen Code

/// `<QWEN_HOME>/projects/<klasor>/chats/<kimlik>.jsonl`.
fn qwen_files(projects: &Path) -> Vec<PathBuf> {
    entries(projects)
        .iter()
        .flat_map(|project| entries(&project.join("chats")))
        .filter(|p| has_ext(p, "jsonl"))
        .collect()
}

/// Bir Qwen konusmasi (packages/core chatRecordingService.ts `ChatRecord`).
///
/// Satirlarda `cwd`, `gitBranch`, `timestamp`, `type`; ad `system` satirinda
/// (`subtype: custom_title`, `systemPayload.customTitle`). `session_source`
/// baska bir kanalin (zamanlanmis is, sohbet kanali), `parent_session` baska
/// bir oturumun actigi kayit: ikisi de terminalde acilmis degil.
fn qwen_read(path: &Path) -> Option<Raw> {
    let len = stamp(path)?.len;
    let head = head_rows(path, len, |rows| qwen_prompt(rows).is_some());
    let made_by_other = head
        .iter()
        .any(|r| matches!(text(r, "subtype"), Some("session_source" | "parent_session")));
    let title = qwen_prompt(&head)?;
    if made_by_other {
        return None;
    }
    let tail = tail_rows(path, len, |rows| last_time(rows).is_some());
    let custom = tail
        .iter()
        .rev()
        .chain(head.iter().rev())
        .filter(|r| text(r, "subtype") == Some("custom_title"))
        .find_map(|r| clean_title(text(r.get("systemPayload")?, "customTitle")?));
    let created_at = head.iter().find_map(time_of)?;
    Some(Raw {
        id: stem(path)?.to_string(),
        title: custom.or(Some(title)),
        cwd: head.iter().find_map(|r| text(r, "cwd"))?.to_string(),
        branch: head.iter().find_map(|r| text(r, "gitBranch")).and_then(branch_name),
        created_at,
        updated_at: last_time(&tail).unwrap_or(created_at),
        origin: Origin::Terminal,
    })
}

/// Alt turu olmayan ilk `user` satiri; alt turluler bildirim ve ajan mesaji.
fn qwen_prompt(rows: &[Value]) -> Option<String> {
    rows.iter()
        .filter(|r| text(r, "type") == Some("user") && r.get("subtype").is_none())
        .filter_map(|r| r.get("message")?.get("parts"))
        .flat_map(message_texts)
        .filter(|t| !is_injected(t.trim()))
        .find_map(clean_title)
}

// ------------------------------------------------------- calisan oturumlar

/// Bir sekmede calisan arac.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Running {
    pub tab_id: String,
    pub tool: Tool,
    /// Aracin acik oturumu; arac bildirmiyorsa `None` ve arayuz klasor ile
    /// zamandan buluyor (`lib/agentSessions.ts` `matchRuns`).
    pub session_id: Option<String>,
    /// Aracin calisma klasorunun anahtari. Sekmenin klasoru yetmiyor: `cd
    /// proje && codex` klasoru degistiriyor ama kabuk onu ancak komut bitince
    /// bildiriyor. Okunamadiysa `None`.
    pub folder_key: Option<String>,
}

/// Surecler hakkinda istenince okunanlar; testte sahte veriliyor.
pub trait ProcDetails {
    fn args(&self, pid: u32) -> Vec<String>;
    fn cwd(&self, pid: u32) -> Option<PathBuf>;
}

/// Isletim sisteminden okuyan.
pub struct LiveDetails;

impl ProcDetails for LiveDetails {
    fn args(&self, pid: u32) -> Vec<String> {
        procs::args(pid)
    }

    fn cwd(&self, pid: u32) -> Option<PathBuf> {
        procs::cwd(pid)
    }
}

/// On plandaki sureclerden arac ve acik oturumu.
///
/// Komut metni (arayuz tarafinda) cogu zaman yetiyor; burasi onun goremedigini
/// cozuyor: takma ad (`c`), betik, kabuk entegrasyonu olmayan sekme - ve asil,
/// HANGI oturumun acik oldugu. Claude ve Grok acik oturumu surec numarasiyla
/// yaziyor; `/clear` ya da `/resume` ile oturum degisince kayit da degisiyor.
pub fn running(
    roots: &Roots,
    tab_id: &str,
    procs: &[Proc],
    details: &impl ProcDetails,
) -> Option<Running> {
    let (tool, session_id, pid) = find_tool(roots, procs, details)?;
    Some(Running {
        tab_id: tab_id.to_string(),
        tool,
        session_id,
        folder_key: details.cwd(pid).map(|dir| path_key(&real_path(&dir))),
    })
}

/// Arac, bildiriyorsa acik oturumu ve sureci.
fn find_tool(
    roots: &Roots,
    procs: &[Proc],
    details: &impl ProcDetails,
) -> Option<(Tool, Option<String>, u32)> {
    for proc in procs {
        if let Some((id, ..)) = claude_open(&roots.claude, proc) {
            return Some((Tool::Claude, Some(id), proc.pid));
        }
    }
    let grok = read_json(&roots.grok.join("active_sessions.json"));
    for proc in procs {
        if let Some(id) = grok_open(grok.as_ref(), proc) {
            return Some((Tool::Grok, Some(id), proc.pid));
        }
    }
    procs.iter().find_map(|p| Some((tool_of(p, details)?, None, p.pid)))
}

/// Surecin araci: kendi adi ya da yorumlayicinin calistirdigi betik.
///
/// Gemini ve Qwen birer Node betigi: surecin adi `node`, arac ikinci
/// argumanda (`node /opt/homebrew/bin/gemini`). Argumana YALNIZCA
/// yorumlayicida bakiliyor; `vim claude` Claude degil.
fn tool_of(proc: &Proc, details: &impl ProcDetails) -> Option<Tool> {
    if let Some(tool) = tool_by_name(&proc.name) {
        return Some(tool);
    }
    // Kendi adini degistiren surec (`process.title`) argumandan taniniyor.
    let args = details.args(proc.pid);
    let program = base_name(args.first()?);
    if let Some(tool) = tool_by_name(program) {
        return Some(tool);
    }
    if !runs_scripts(&proc.name) && !runs_scripts(program) {
        return None;
    }
    tool_by_name(base_name(&args[script_at(&args)?]))
}

fn base_name(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

fn runs_scripts(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    ["node", "bun", "deno"].contains(&name.trim_end_matches(".exe"))
}

/// Yorumlayicinin calistirdigi betigin sirasi; oncesi kendi secenekleri.
fn script_at(args: &[String]) -> Option<usize> {
    (1..args.len()).find(|&i| !args[i].starts_with('-'))
}

/// Guncelleme uygulamayi kapatmadan once sekmedeki aractan alinanlar: yeniden
/// acilista ayni oturum ayni seceneklerle surdurulsun (`lib/agentReopen.ts`).
///
/// `Running`in icinde degil: argumanlarda anahtar ve istem olabiliyor, her
/// yoklamada arayuze gecmesinler.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTool {
    pub tab_id: String,
    pub tool: Tool,
    pub session_id: Option<String>,
    /// Oturumun diskte konusmasi var mi. Acilip hic istem verilmemis Claude'u
    /// `--resume` bulamiyor.
    pub saved: bool,
    /// Aracin argumanlari; programin ve betigin adi haric, okunamadiysa bos.
    pub args: Vec<String>,
    /// Aracin acildigi klasor ve karsilastirma anahtari.
    pub cwd: Option<String>,
    pub folder_key: Option<String>,
}

pub fn open_tool(
    roots: &Roots,
    tab_id: &str,
    procs: &[Proc],
    details: &impl ProcDetails,
) -> Option<OpenTool> {
    let (tool, session_id, pid) = find_tool(roots, procs, details)?;
    let mut args = details.args(pid);
    let script = args.first().is_some_and(|a| runs_scripts(base_name(a)));
    let own = if script { script_at(&args).map_or(args.len(), |i| i + 1) } else { args.len().min(1) };
    args.drain(..own);
    // Adini degistiren surecin (`process.title`) argumanlari bos dizeye donuyor.
    while args.last().is_some_and(String::is_empty) {
        args.pop();
    }

    // Claude'un kaydi once: surecin klasoru oturum icinde degisebiliyor
    // (worktree'ye gecince), Windows'ta ise hic okunamiyor.
    let row = (tool == Tool::Claude).then(|| read_json(&claude_record(&roots.claude, pid))).flatten();
    let cwd = row
        .and_then(|row| text(&row, "cwd").map(PathBuf::from))
        .or_else(|| details.cwd(pid));
    Some(OpenTool {
        tab_id: tab_id.to_string(),
        tool,
        saved: tool != Tool::Claude
            || session_id.as_deref().is_some_and(|id| claude_saved(&roots.sessions_dir(tool), id)),
        session_id,
        args,
        folder_key: cwd.as_deref().map(|dir| path_key(&real_path(dir))),
        cwd: cwd.as_deref().map(display_path),
    })
}

/// Oturumun mesaj iceren bir dosyasi var mi.
fn claude_saved(projects: &Path, id: &str) -> bool {
    claude_files(projects).iter().any(|p| stem(p) == Some(id) && claude_read(p).is_some())
}

/// Program adindan arac. Yalnizca TAM ad: `claude-notes.sh` Claude degil.
fn tool_by_name(name: &str) -> Option<Tool> {
    let name = name.to_ascii_lowercase();
    let bare = [".exe", ".cmd", ".js", ".mjs"]
        .iter()
        .find_map(|ext| name.strip_suffix(ext))
        .unwrap_or(&name);
    match bare {
        "claude" => Some(Tool::Claude),
        "codex" => Some(Tool::Codex),
        "gemini" => Some(Tool::Gemini),
        "grok" => Some(Tool::Grok),
        "qwen" => Some(Tool::Qwen),
        _ => None,
    }
}

fn claude_record(home: &Path, pid: u32) -> PathBuf {
    home.join("sessions").join(format!("{pid}.json"))
}

/// `<ayar>/sessions/<pid>.json`: surecin acik oturumu ve uygulamanin sureci mi
/// (`entrypoint`; uygulama kendi `claude`unu calistiriyor).
///
/// Coken bir Claude'un dosyasi geride kaliyor ve pid baska bir surece
/// verilebiliyor: kayit, surecin baslangicindan eskiyse o surecin degil.
/// Baslangici bilinmeyen (Windows) surecte ad denetleniyor.
///
/// Yanindaki `*.key` dosyalarina bakilmiyor.
fn claude_open(home: &Path, proc: &Proc) -> Option<(String, OpenIn, Option<Activity>)> {
    let row = read_json(&claude_record(home, proc.pid))?;
    if row.get("pid").and_then(Value::as_u64) != Some(u64::from(proc.pid)) {
        return None;
    }
    let opened = row.get("startedAt").and_then(Value::as_i64);
    if !belongs(proc, opened, &["claude", "node", "bun"]) {
        return None;
    }
    let id = text(&row, "sessionId").filter(|id| valid_id(id))?;
    let at = if text(&row, "entrypoint") == Some("claude-desktop") {
        OpenIn::App
    } else if text(&row, "kind") == Some("bg") {
        OpenIn::Background
    } else {
        OpenIn::Elsewhere
    };
    let activity = match text(&row, "status") {
        Some("busy") => Some(Activity::Busy),
        Some("waiting") => Some(Activity::Waiting),
        _ => None,
    };
    Some((id.to_string(), at, activity))
}

/// Claude'un turu bitirdigini surec kayitlarindan anlayan izleyici.
///
/// Surec tur bitince kapanmiyor; biten turu kaydin `status` alani soyluyor.
/// OLCULDU (2.1.358, terminalde): istemle `busy`, bitince 50 ms icinde `idle`;
/// izin sorarken `waiting`. Arkada komut birakan tur `idle` degil `shell` ile
/// bitiyor: yalnizca `idle`a bakilsaydi sunucu baslatan Claude haber vermezdi.
///
/// Masaustu uygulamasinin ve arka plan islerinin surecleri atlaniyor, onlar bir
/// sekmede degil.
#[derive(Default)]
pub struct Turns {
    busy: HashSet<u32>,
}

impl Turns {
    /// Son cagridan beri turu biten surecler. Ilk gorulen surec yalnizca
    /// kaydediliyor: N-Terminal acilirken eski turlar haber olmuyor.
    pub fn ended(&mut self, roots: &Roots) -> Vec<u32> {
        let mut busy = HashSet::new();
        let mut done = Vec::new();
        for path in entries(&roots.claude.join("sessions")) {
            if !has_ext(&path, "json") {
                continue;
            }
            let Some(pid) = stem(&path).and_then(|s| s.parse().ok()) else { continue };
            let was = self.busy.contains(&pid);
            let Some(row) = read_json(&path) else {
                // Yarisi yazilmisken okundu; bir sonraki turda belli olur.
                if was {
                    busy.insert(pid);
                }
                continue;
            };
            if text(&row, "entrypoint") == Some("claude-desktop") || text(&row, "kind") == Some("bg") {
                continue;
            }
            match text(&row, "status") {
                Some("busy") => {
                    busy.insert(pid);
                }
                Some("idle" | "shell") if was => done.push(pid),
                _ => {}
            }
        }
        self.busy = busy;
        done
    }
}

/// Bu surec sekmenin Claude'u mu; oyleyse acik oturumu.
///
/// Yalnizca en ustteki: Claude'un calistirdigi `claude -p` de kendi kaydini
/// yaziyor ve o bitince asil tur suruyor.
pub fn tab_claude(roots: &Roots, procs: &[Proc], pid: u32) -> Option<String> {
    let (top, id) = procs
        .iter()
        .find_map(|p| claude_open(&roots.claude, p).map(|(id, ..)| (p.pid, id)))?;
    (top == pid).then_some(id)
}

/// Su anda bir surecte ACIK olan oturumlar (masaustu uygulamasi ve baska
/// terminaller dahil).
///
/// Ayni oturumu iki yerde surdurmek mesajlari birbirine karistiriyor (Claude
/// Code belgesi: iki terminalde surdurulen oturumun kayitlari ic ice yaziliyor).
/// Arayuz acik bir oturumu ikinci kez acmadan once soruyor.
fn open_sessions(roots: &Roots) -> HashMap<(Tool, String), (OpenIn, Option<Activity>)> {
    let mut out = HashMap::new();
    let pids: Vec<u32> = entries(&roots.claude.join("sessions"))
        .iter()
        .filter(|p| has_ext(p, "json"))
        .filter_map(|p| stem(p)?.parse().ok())
        .collect();
    for proc in procs::lookup(&pids) {
        if let Some((id, at, activity)) = claude_open(&roots.claude, &proc) {
            // Hem uygulamada hem terminalde: soruyu gerektiren terminal.
            let known = out.entry((Tool::Claude, id)).or_insert((at, activity));
            known.0 = known.0.max(at);
            known.1 = known.1.max(activity);
        }
    }
    let grok = read_json(&roots.grok.join("active_sessions.json"));
    let pids: Vec<u32> = grok
        .as_ref()
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|r| u32::try_from(r.get("pid")?.as_u64()?).ok())
        .collect();
    for proc in procs::lookup(&pids) {
        out.extend(
            grok_open(grok.as_ref(), &proc).map(|id| ((Tool::Grok, id), (OpenIn::Elsewhere, None))),
        );
    }
    out
}

/// `active_sessions.json`: `[{session_id, pid, cwd, opened_at}]`.
fn grok_open(list: Option<&Value>, proc: &Proc) -> Option<String> {
    list?
        .as_array()?
        .iter()
        .filter(|r| r.get("pid").and_then(Value::as_u64) == Some(u64::from(proc.pid)))
        .filter(|r| belongs(proc, text(r, "opened_at").and_then(parse_iso), &["grok"]))
        .filter_map(|r| text(r, "session_id"))
        .rfind(|id| valid_id(id))
        .map(str::to_string)
}

/// Kayit bu surecin mi. Iki saniye pay: iki saat ayni kaynaktan okunmuyor.
pub(crate) fn belongs(proc: &Proc, opened: Option<i64>, names: &[&str]) -> bool {
    match (proc.started_at, opened) {
        (Some(started), Some(opened)) => opened + 2000 >= started,
        _ => {
            let name = proc.name.to_ascii_lowercase();
            names.contains(&name.trim_end_matches(".exe"))
        }
    }
}

// --------------------------------------------------- masaustu uygulamasi

/// Oturumu aracin masaustu uygulamasinda acan baglantinin semasi ve yolu.
///
/// * Claude: `claude --desktop --resume <id>` (belgeli, 2.1.285+) uygulamaya bu
///   baglantiyi veriyor. Uygulama oturumu taniyorsa onu one getiriyor,
///   tanimiyorsa listesine ekliyor (19.56994'te okundu).
/// * Codex: belgeli (developers.openai.com/codex/app/commands, "Deep links").
///
/// Otekilerin oturum acan bir uygulamasi yok.
fn app_route(tool: Tool) -> Option<(&'static str, &'static str)> {
    match tool {
        Tool::Claude => Some(("claude", "resume?session=")),
        Tool::Codex => Some(("codex", "threads/")),
        Tool::Gemini | Tool::Grok | Tool::Qwen => None,
    }
}

/// Masaustu uygulamasi bu bilgisayarda kurulu olan araclar.
pub fn apps() -> Vec<Tool> {
    Tool::ALL
        .into_iter()
        .filter(|tool| app_route(*tool).is_some_and(|(scheme, _)| platform::opens_links(scheme)))
        .collect()
}

/// Oturumu uygulamada acan baglanti. Kimlik arayuzden geliyor: `valid_id`in
/// gecirdigi harfler baglantida kacis istemiyor.
fn app_link(roots: &Roots, tool: Tool, id: &str) -> Option<String> {
    let (scheme, path) = app_route(tool)?;
    if !valid_id(id) {
        return None;
    }
    let newer = (tool == Tool::Claude).then(|| claude_app_id(roots, id)).flatten();
    Some(format!("{scheme}://{path}{}", newer.as_deref().unwrap_or(id)))
}

/// Claude uygulamasinin session kayitlari.
fn claude_app_dir() -> Option<PathBuf> {
    let local = if cfg!(windows) { dirs::data_local_dir() } else { None };
    Some(claude_app_dir_in(local.as_deref(), &dirs::config_dir()?))
}

/// Windows'ta magaza paketinin %APPDATA%'ya yazdiklarini sistem paketin kendi
/// klasorune yonlendiriyor, disaridan %APPDATA%'da gorunmuyorlar
/// (anthropics/claude-code 93152). Ekim 2026'dan beri kayitlar
/// `%LOCALAPPDATA%\Claude-Data\<paket>` altinda; eski yer guncellenmis
/// makinede bos kalabildigi icin yenisi once.
fn claude_app_dir_in(local: Option<&Path>, config: &Path) -> PathBuf {
    let sessions = "claude-code-sessions";
    let moved = local.into_iter().flat_map(|dir| entries(&dir.join("Claude-Data")));
    let package = local.map(|dir| {
        dir.join("Packages/Claude_pzs8sxrjxfjjc/LocalCache/Roaming/Claude").join(sessions)
    });
    moved
        .map(|dir| dir.join(sessions))
        .chain(package)
        .find(|dir| dir.is_dir())
        .unwrap_or_else(|| config.join("Claude").join(sessions))
}

/// SessionBoard uygulamasinin kaydi, ice aktarmak icin.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardImport {
    /// `state.json` oldugu gibi; anlami arayuzde (`lib/boardImport.ts`).
    pub state: Value,
    /// SessionBoard oturumu Claude uygulamasinin kimligiyle (`local_*`) taniyor,
    /// biz konusmanin kimligiyle: atanmis oturumlar icin karsiligi.
    pub ids: HashMap<String, String>,
}

/// `file` yoksa bu bilgisayardaki kayit; o da yoksa `None`.
pub fn read_session_board(roots: &Roots, file: Option<&Path>) -> Result<Option<BoardImport>, String> {
    let own = dirs::home_dir().map(|home| home.join(".sessionboard/state.json"));
    let Some(path) = file.map(Path::to_path_buf).or(own.filter(|p| p.is_file())) else {
        return Ok(None);
    };
    let state = read_json(&path)
        .filter(|state| state.get("workspaces").is_some_and(Value::is_object))
        .ok_or_else(|| format!("{}", path.display()))?;
    let folders: Vec<PathBuf> =
        entries(&roots.claude_app).iter().flat_map(|account| entries(account)).collect();
    let assigned = state.get("assignments").and_then(Value::as_object);
    let ids = assigned
        .into_iter()
        .flat_map(|map| map.keys())
        // Kimlik dosya adi oluyor; elle secilen dosya baska yere baktirmasin.
        .filter(|id| valid_id(id))
        .filter_map(|id| {
            let name = format!("{id}.json");
            let record = folders.iter().find_map(|dir| read_json(&dir.join(&name)))?;
            Some((id.clone(), text(&record, "cliSessionId")?.to_string()))
        })
        .collect();
    Ok(Some(BoardImport { state, ids }))
}

/// Uygulamanin bu oturum icin simdi kullandigi kimlik, degistiyse.
///
/// Uygulama bir oturumu surdururken ona yeni kimlik verebiliyor; eski dokum
/// diskte ve listede kaliyor. Eski kimligi uygulama tanimiyor ve listesine
/// ikinci bir kopya ekliyor (OLCULDU: 680 oturumun 21'i boyle). Yenisi
/// uygulamanin kaydinda, eskilerin (`priorCliSessionIds`) yaninda. Orada
/// `/clear`den onceki BASKA konusmalar da var; ayni konusma ilk mesajindan
/// taniniyor.
fn claude_app_id(roots: &Roots, id: &str) -> Option<String> {
    let mut newer = None;
    // `<hesap>/<kurum>/local_*.json`
    let folders = entries(&roots.claude_app).into_iter().flat_map(|account| entries(&account));
    for file in folders.flat_map(|org| entries(&org)).filter(|p| has_ext(p, "json")) {
        // Yuzlerce kayit, onlarca MB: yalnizca kimligin gectigi cozuluyor.
        let body = std::fs::read_to_string(&file).unwrap_or_default();
        if !body.contains(id) {
            continue;
        }
        let Ok(record) = serde_json::from_str::<Value>(&body) else { continue };
        let Some(current) = text(&record, "cliSessionId") else { continue };
        if current == id {
            return None;
        }
        let prior = record.get("priorCliSessionIds").and_then(Value::as_array);
        if prior.is_some_and(|ids| ids.iter().any(|v| v == id)) {
            newer = Some(current.to_string());
        }
    }
    let first_message = |id: &str| {
        let name = format!("{id}.jsonl");
        let path = entries(&roots.sessions_dir(Tool::Claude))
            .iter()
            .map(|dir| dir.join(&name))
            .find(|p| p.is_file())?;
        let first = |rows: &[Value]| {
            let row = rows.iter().find(|r| text(r, "type") == Some("user"))?;
            text(row, "uuid").map(str::to_string)
        };
        first(&head_rows(&path, stamp(&path)?.len, |rows| first(rows).is_some()))
    };
    newer.filter(|now| valid_id(now) && first_message(id).is_some_and(|m| first_message(now) == Some(m)))
}

/// Oturumu aracin masaustu uygulamasinda acar.
///
/// Uygulama yeniden soruluyor: arayuz son baktigindan beri kaldirilmis olabilir
/// ve o zaman baglanti sessizce hicbir sey yapmazdi.
pub fn open_in_app(tool: Tool, id: &str) -> Result<()> {
    let link = Roots::from_env()
        .and_then(|roots| app_link(&roots, tool, id))
        .context("bu session uygulamada acilamiyor")?;
    anyhow::ensure!(apps().contains(&tool), "uygulama kurulu degil");
    platform::open_url(&link)?;
    Ok(())
}

// --------------------------------------------------------- son mesajlar

/// Gosterilen mesaj sayisi ve birinin en uzun hali (harf).
const MESSAGES: usize = 20;
const MESSAGE_MAX: usize = 4000;
/// Arac ciktilari mesajlarin arasini megabaytlarca acabiliyor.
const MESSAGE_TAIL_MAX: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Author {
    User,
    Agent,
}

/// Konusmanin gosterilen bir mesaji; arac cagrilari ve dusunceler yok.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Message {
    pub author: Author,
    pub text: String,
    /// Yazildigi an (ms); kayitta yoksa `None`.
    pub at: Option<i64>,
}

impl Message {
    fn at(mut self, row: &Value) -> Self {
        self.at = time_of(row);
        self
    }
}

/// Oturumun son mesajlari, eskiden yeniye.
///
/// `None`: kayit bulunamadi ya da arac (Grok) konusmayi bilmedigimiz bir
/// bicimde tutuyor. Dosyanin yalnizca sonu okunuyor: kayitlar yuzlerce
/// megabayt olabiliyor.
pub fn messages(roots: &Roots, item: &SessionRef) -> Option<Vec<Message>> {
    let of: fn(&[Value]) -> Vec<Message> = match item.tool {
        Tool::Claude => claude_messages,
        Tool::Codex => codex_messages,
        Tool::Gemini => gemini_messages,
        Tool::Qwen => qwen_messages,
        Tool::Grok => return None,
    };
    // Ayni oturum iki dosyada olabiliyor: en son yazilan.
    let path = find_files(roots, item.tool, &HashSet::from([item.id.as_str()]))
        .into_iter()
        .max_by_key(|(_, raw)| raw.updated_at)?
        .0;
    let mut list = if has_ext(&path, "json") {
        of(read_json(&path)?.get("messages")?.as_array()?)
    } else {
        let len = stamp(&path)?.len;
        of(&tail_rows_to(&path, len, MESSAGE_TAIL_MAX, |rows| of(rows).len() >= MESSAGES))
    };
    list.drain(..list.len().saturating_sub(MESSAGES));
    Some(list)
}

fn message(author: Author, parts: &[&str]) -> Option<Message> {
    let joined = parts.join("\n\n");
    let mut chars = joined.trim().chars().filter(|c| !c.is_control() || matches!(c, '\n' | '\t'));
    let mut text: String = chars.by_ref().take(MESSAGE_MAX).collect();
    if chars.next().is_some() {
        text.push('…');
    }
    (!text.is_empty()).then_some(Message { author, text, at: None })
}

/// Kullanicinin kendi yazdigi parcalar.
fn typed(content: &Value) -> Vec<&str> {
    message_texts(content).into_iter().filter(|part| !is_injected(part.trim())).collect()
}

fn claude_messages(rows: &[Value]) -> Vec<Message> {
    let flag = |row: &Value, key: &str| row.get(key).and_then(Value::as_bool) == Some(true);
    rows.iter()
        .filter(|r| !["isSidechain", "isMeta", "isCompactSummary"].iter().any(|key| flag(r, key)))
        .filter_map(|r| {
            let content = r.get("message")?.get("content")?;
            match text(r, "type")? {
                "assistant" => message(Author::Agent, &message_texts(content)),
                "user" => message(Author::User, &typed(content)).or_else(|| {
                    let command = message_texts(content).into_iter().find_map(claude_command)?;
                    message(Author::User, &[&command])
                }),
                _ => None,
            }
            .map(|m| m.at(r))
        })
        .collect()
}

/// Egik cizgi komutu, argumaniyla: `/review 12`.
fn claude_command(part: &str) -> Option<String> {
    let tag = |name: &str| part.split(&format!("<{name}>")).nth(1)?.split("</").next();
    let args = tag("command-args").unwrap_or_default();
    Some(format!("{} {args}", tag("command-name")?))
}

/// Ayni mesaj hem olay hem modele giden satir olarak yaziliyor; olay varsa o.
fn codex_messages(rows: &[Value]) -> Vec<Message> {
    let payloads = |kind: &'static str| {
        rows.iter()
            .filter(move |r| text(r, "type") == Some(kind))
            .filter_map(|r| Some((r, r.get("payload")?)))
    };
    let user = |parts: Vec<&str>| {
        message(Author::User, &parts.into_iter().filter_map(codex_body).collect::<Vec<_>>())
    };
    let events: Vec<Message> = payloads("event_msg")
        .filter_map(|(r, p)| {
            match text(p, "type")? {
                "user_message" => user(vec![text(p, "message")?]),
                "agent_message" => message(Author::Agent, &[text(p, "message")?]),
                "item_completed" => {
                    let item = p.get("item")?;
                    let parts = message_texts(item.get("content")?);
                    match text(item, "type")? {
                        "UserMessage" => user(parts),
                        "AgentMessage" => message(Author::Agent, &parts),
                        _ => None,
                    }
                }
                _ => None,
            }
            .map(|m| m.at(r))
        })
        .collect();
    if !events.is_empty() {
        return events;
    }
    payloads("response_item")
        .filter(|(_, p)| text(p, "type") == Some("message"))
        .filter_map(|(r, p)| {
            let parts = message_texts(p.get("content")?);
            match text(p, "role")? {
                "user" => user(parts),
                "assistant" => message(Author::Agent, &parts),
                _ => None,
            }
            .map(|m| m.at(r))
        })
        .collect()
}

/// Gemini yanit ilerledikce ayni `id`li satiri yeniden ekliyor; sonuncusu gecerli.
fn gemini_messages(rows: &[Value]) -> Vec<Message> {
    let last: HashMap<&str, usize> =
        rows.iter().enumerate().filter_map(|(at, r)| Some((text(r, "id")?, at))).collect();
    rows.iter()
        .enumerate()
        .filter(|(at, r)| text(r, "id").is_none_or(|id| last[id] == *at))
        .filter_map(|(_, r)| {
            match text(r, "type")? {
                "user" => message(Author::User, &typed(r.get("content")?)),
                "gemini" => message(Author::Agent, &message_texts(r.get("content")?)),
                _ => None,
            }
            .map(|m| m.at(r))
        })
        .collect()
}

fn qwen_messages(rows: &[Value]) -> Vec<Message> {
    rows.iter()
        .filter(|r| r.get("subtype").is_none())
        .filter_map(|r| {
            let parts = r.get("message")?.get("parts")?;
            match text(r, "type")? {
                "user" => message(Author::User, &typed(parts)),
                "assistant" => message(Author::Agent, &message_texts(parts)),
                _ => None,
            }
            .map(|m| m.at(r))
        })
        .collect()
}

// --------------------------------------------------------------- silme

/// Arayuzun gosterdigi bir oturum: yol degil, arac ve kimlik.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SessionRef {
    pub tool: Tool,
    pub id: String,
}

/// Oturumlari cope tasir; gidenleri donduruyor.
///
/// ISTEK: "sessionlari silebilmeliyim." Kalici silinmiyor: konusma dosyasinin
/// baska bir kopyasi yok, yanlislikla silinen geri alinabilmeli.
///
/// Acik olan oturuma DOKUNULMUYOR: arac yazmaya devam eder ve dosyayi yarim
/// yeniden acardi. Arayuz de soruyor; burasi son anda acilmis olani yakaliyor.
pub fn delete(
    roots: &Roots,
    list: &[SessionRef],
    trash: impl Fn(&[PathBuf]) -> Result<()>,
) -> Vec<SessionRef> {
    let key = |item: &SessionRef| (item.tool, item.id.clone());
    let open = open_sessions(roots);
    let files = session_files(roots, list);
    let found: Vec<&SessionRef> = list
        .iter()
        .filter(|item| !open.contains_key(&key(item)) && files.contains_key(&key(item)))
        .collect();
    let paths = |item: &SessionRef| files[&key(item)].iter().filter(|p| p.exists()).cloned();

    // Hepsi tek islemde: ayri ayri yuz oturum on saniyeyi geciyor. Biri
    // takilinca otekiler de kalabiliyor; kalanlar tek tek deneniyor.
    if let Err(err) = trash(&found.iter().flat_map(|item| paths(item)).collect::<Vec<_>>()) {
        eprintln!("[nterminal] sessionlar tek tek siliniyor: {err}");
        for item in &found {
            let left: Vec<_> = paths(item).collect();
            if !left.is_empty() {
                let _ = trash(&left).inspect_err(|err| eprintln!("[nterminal] silinemedi: {err}"));
            }
        }
    }
    // Sonucu disk soyluyor: cop hata verse de bir kismini almis olabilir.
    let left = session_files(roots, list);
    found.into_iter().filter(|item| !left.contains_key(&key(item))).cloned().collect()
}

/// Verilen kimliklerin dosyalari, listeyi kuran okuyucularla.
fn find_files(roots: &Roots, tool: Tool, ids: &HashSet<&str>) -> Vec<(PathBuf, Raw)> {
    let dir = roots.sessions_dir(tool);
    let (files, read): (_, fn(&Path) -> Option<Raw>) = match tool {
        Tool::Claude => (claude_files(&dir), claude_read),
        Tool::Codex => (codex_files(&roots.codex), codex_read),
        Tool::Gemini => (entries(&dir).iter().flat_map(|p| gemini_files(p)).collect(), gemini_read),
        Tool::Grok => (grok_files(&dir), grok_read),
        Tool::Qwen => (qwen_files(&dir), qwen_read),
    };
    files
        .into_iter()
        .filter_map(|file| {
            let raw = cached(&file, read).filter(|raw| ids.contains(raw.id.as_str()))?;
            Some((file, raw))
        })
        .collect()
}

/// Oturumlarin diskteki kayitlari: konusma dosyasi ve yanindaki kendi klasoru
/// (Claude alt ajanlarini ve arac ciktilarini `<kimlik>/` altinda tutuyor).
/// Cope sigmayan klasor yerinde kaliyor (bkz. `fits_trash`): konusma geri
/// alininca yine yaninda.
///
/// Dosya, listeyi kuran okuyucularla bulunuyor: arayuzun gostermedigi bir kayit
/// (alt ajan, baska bir kanalin oturumu) silinemiyor. Ayni oturum iki dosyada
/// olabiliyor (bkz. `scan`); biri kalsa liste onu gosterirdi, hepsi gidiyor.
fn session_files(roots: &Roots, list: &[SessionRef]) -> HashMap<(Tool, String), Vec<PathBuf>> {
    let mut out = HashMap::<_, Vec<PathBuf>>::new();
    for tool in Tool::ALL {
        let ids: HashSet<&str> =
            list.iter().filter(|i| i.tool == tool && valid_id(&i.id)).map(|i| i.id.as_str()).collect();
        if ids.is_empty() {
            continue;
        }
        for (file, raw) in find_files(roots, tool, &ids) {
            let own = file.parent().map(|dir| dir.join(&raw.id));
            let paths = out.entry((tool, raw.id)).or_default();
            match file.parent() {
                // Grok'ta oturum bir klasor; ozeti icinde.
                Some(dir) if tool == Tool::Grok => paths.push(dir.to_path_buf()),
                _ => {
                    paths.push(file);
                    paths.extend(own.filter(|dir| dir.is_dir() && platform::fits_trash(dir)));
                }
            }
        }
    }
    out
}

// ------------------------------------------------- kullanicinin duzeni

/// Adlar, gruplar ve baglar: `agent-sessions.json`.
///
/// Belge butunuyle arayuzun (`lib/agentMeta.ts`); burada yalnizca saklaniyor.
/// Kimlikler bu makinenin araclarina ait oldugu icin disa aktarmaya girmiyor.
pub fn load_meta(paths: &DataPaths) -> Option<Value> {
    let file = paths.agent_sessions_file();
    let bytes = std::fs::read(&file).ok()?;
    match serde_json::from_slice::<Value>(&bytes) {
        Ok(value) if value.is_object() => Some(value),
        _ => {
            // Bozuk dosya siradaki kayitla ezilecek: once kopyasi (bkz.
            // `store::load_settings`).
            let backup = file.with_extension("json.bozuk");
            let _ = std::fs::copy(&file, &backup);
            eprintln!(
                "[nterminal] agent-sessions.json okunamadi; yedek: {}",
                backup.display()
            );
            None
        }
    }
}

pub fn save_meta(paths: &DataPaths, meta: &Value) -> Result<()> {
    anyhow::ensure!(meta.is_object(), "session bilgisi bir nesne olmali");
    write_atomic(&paths.agent_sessions_file(), &serde_json::to_string_pretty(meta)?)
}

#[cfg(test)]
#[path = "agents_tests.rs"]
mod tests;

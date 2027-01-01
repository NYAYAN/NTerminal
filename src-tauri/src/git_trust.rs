//! Depo güven kapısı — bir depoya girince git'i kendiliğinden çalıştırmadan önce
//! "bu depo güvenli mi?" kararı.
//!
//! ## Neden
//!
//! `git status` / `git diff` bir klasöre girince KENDİLİĞİNDEN koşuyor (rozet
//! için). Deponun kendi `.git/config`i program çalıştırabilen tanımlar taşıyabilir
//! (`core.fsmonitor`, `diff.*.textconv`, `diff.external`, `filter.*.clean/process`,
//! `core.sshCommand` + kısmi klon, …). Bunları TEK TEK bayrakla kapatmak bitmeyen bir
//! oyun: git yeni bir anahtar ekledikçe yeni bir açık doğuyor, `include` /
//! `config.worktree` / alt modül / `commondir` gibi yollardan da sızıyor.
//!
//! ## Yaklaşım: denylist değil, allowlist
//!
//! Depoyu AÇMADAN yerel ayarı okuyoruz (`git config --file <config> --no-includes`,
//! tarafsız bir çalışma dizininden) ve YALNIZCA bilinen-zararsız anahtarlar varsa
//! git'i kendiliğinden koşturuyoruz. Tanımadığımız tek bir anahtar bile varsa depo
//! "duraklatılıyor": git rozeti/durumu/farkı gösterilmiyor ve kullanıcıya depo
//! başına bir kez "güveniyor musunuz?" soruluyor. Böylece git'in GELECEKTE
//! ekleyeceği bir anahtar da varsayılan olarak güvenli (duraklat) tarafına düşüyor.
//!
//! ## Üç sonuç
//!
//! - `Trusted`: git kendiliğinden koşabilir.
//! - `Paused`: depo var, ayarında tanımadığımız bir şey var; kullanıcıya soruluyor.
//! - `NoRepo`: depo yok ya da git'in hangi depoyu açacağı belirsiz (`git::locate`). Git
//!   burada da başlatılmıyor: "depo bulamadım, koşabilir" demek, bizim görmediğimiz ama
//!   git'in gördüğü bir depoyu onaylamak olurdu.
//!
//! ## Başka bir ağ konumu
//!
//! Depo kendi yerinden başka bir ağ klasörünü gösterebiliyor (`.git` dosyası, `commondir`,
//! `alternates`, `core.worktree`). Windows'ta o adresin varlığına bakmak bile oturum özetini
//! karşı sunucuya gönderiyor. Bu yüzden önce YAZIYA bakılıyor; kullanıcı güvenene kadar
//! adrese ne git ne de biz dokunuyoruz. Kullanıcının kendi ağ klasöründeki depo, aynı
//! paylaşımda kaldığı sürece sıradan bir depo.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use crate::git::{locate, locate_trusted, network_redirect, read_small, Located, Repo};
use crate::platform::quiet_command;

/// Ayar anahtarı olmayan duraklatma gerekçeleri; metinleri arayüzde (`TrustGate`).
const DOWNLOADED: &str = "!downloaded";
const UNREADABLE: &str = "!unreadable";

/// Bir klasörde git'in kendiliğinden koşup koşamayacağı.
#[derive(Debug, Clone, PartialEq)]
pub enum Trust {
    /// Koşabilir: ayar zararsız ya da kullanıcı güvendi.
    Trusted,
    /// Duraklatıldı; liste, güvenli listede OLMAYAN anahtarlar (gösterim için).
    Paused(Vec<String>),
    /// Depo yok ya da hangisinin açılacağı belirsiz; git başlatılmıyor.
    NoRepo,
}

/// Duraklatma gerekçesi diyalogda gösterilecek en fazla anahtar.
const MAX_KEYS: usize = 12;

// --------------------------------------------------------------- allowlist

/// Her anahtarı zararsız olan bölümler: ne program çalıştıran ne de yol ya da ağ adresi
/// gösteren bir anahtarları var.
///
/// DİKKAT: `gc` ve `blame` burada DEĞİL. Çoğu anahtarı zararsız ama `gc`de bir PROGRAM
/// (`gc.recentObjectsHook`), `blame`de bir dosya yolu (`blame.ignoreRevsFile`) var;
/// ikisi `key_allowed`da anahtar anahtar listeleniyor.
fn whole_safe_section(section: &str) -> bool {
    matches!(
        section,
        "color"
            | "advice"
            | "column"
            | "status"
            | "pretty"
            | "versionsort"
            | "pack"
            | "repack"
            | "index"
            | "rerere"
            | "stash"
            | "checkout"
            | "clean"
            | "grep"
            | "feature"
            // Yaygın araçların yazdığı bölümler; burada olmasalar o araçları kullanan her
            // depoda soru çıkardı:
            | "gitflow"       // git-flow dal önekleri
            | "tgit"          // TortoiseGit
            | "bugtraq"       // hata-izleyici bağlama (URL/regex, program yok)
            | "gui"           // git-gui (DİKKAT: `guitool.*` AYRI bölüm, program çalıştırır; altta değil)
            | "maintenance"   // git'in kendi bakım görevleri
            | "i18n"          // kodlama ayarları
            | "worktree"      // `worktree.guessRemote` vb. (core.worktree / extensions.worktreeConfig DEĞİL)
            | "alias"         // takma ad yerleşik bir komutun yerine geçemiyor, uygulama da takma ad çağırmıyor
    )
}

/// `section.<altbölüm?>.key` — son bileşeni `key`, ilki `section`. Bu ikisi git
/// tarafından zaten küçük harfe çevrilmiş gelir; altbölüm (dal/uzak/filtre adı)
/// serbest ve önemsiz. Anahtar bilinen-zararsız mı?
///
/// DİKKAT: buraya program çalıştıran ya da yolu/ağı yönlendiren HİÇBİR anahtar
/// eklenmemeli. Eksik bırakılan zararsız bir anahtarın bedeli yalnızca fazladan
/// bir "güveniyor musunuz?" sorusu; yanlışlıkla eklenen tehlikeli bir anahtarın
/// bedeli ise açığın kendisi.
fn key_allowed(section: &str, key: &str) -> bool {
    if whole_safe_section(section) {
        return true;
    }
    match section {
        "core" => matches!(
            key,
            "repositoryformatversion"
                | "filemode"
                | "bare"
                | "logallrefupdates"
                | "symlinks"
                | "ignorecase"
                | "precomposeunicode"
                | "protectntfs"
                | "protecthfs"
                | "commitgraph"
                | "untrackedcache"
                | "trustctime"
                | "quotepath"
                | "autocrlf"
                | "eol"
                | "safecrlf"
                | "checkstat"
                | "abbrev"
                | "longpaths"
                | "fscache"
                | "hidedotfiles"
                | "fsync"
                | "fsyncmethod"
                | "fsyncobjectfiles"
                | "bigfilethreshold"
                | "compression"
                | "loosecompression"
                | "packedgitlimit"
                | "packedgitwindowsize"
                | "deltabasecachelimit"
                | "preloadindex"
                | "sparsecheckout"
                | "sparsecheckoutcone"
                | "splitindex"
                | "multipackindex"
                | "usereplacerefs"
                | "whitespace"
                | "sharedrepository"
        ),
        // Tireli anahtar: git'in KENDİ branch/remote anahtarlarında tire yok
        // (`git help -c`); tireli olanları araçlar yazıyor (`vscode-merge-base`,
        // `gh-resolved`, `gk-merge-base`, `github-pr-owner-number`) ve git onları
        // yok sayıyor.
        "branch" => {
            key.contains('-')
                || matches!(
                    key,
                    "remote" | "merge" | "rebase" | "pushremote" | "description" | "autosetupmerge" | "autosetuprebase"
                )
        }
        // DİKKAT: `remote.*.uploadpack`/`receivepack` uzak tarafta program adı,
        // `remote.*.proxy` ağ yönlendirmesi — listeye ALINMADI. Tireli anahtar (araç
        // yazımı, `gh-resolved` gibi) zararsız (bkz. `branch`).
        "remote" => {
            key.contains('-')
                || matches!(
                    key,
                    "url"
                        | "fetch"
                        | "push"
                        | "pushurl"
                        | "mirror"
                        | "tagopt"
                        | "prune"
                        | "prunetags"
                        | "promisor"
                        | "partialclonefilter"
                        | "skipdefaultupdate"
                        | "skipfetchall"
                        | "followremotehead"
                )
        }
        // DİKKAT: `submodule.*.update` `!komut` biçiminde program çalıştırabilir — ALINMADI.
        "submodule" => matches!(
            key,
            "active" | "url" | "branch" | "ignore" | "shallow" | "fetchrecursesubmodules" | "recurse"
        ),
        "push" => matches!(
            key,
            "default" | "followtags" | "followtag" | "autosetupremote" | "gpgsign" | "recursesubmodules"
        ),
        "pull" => matches!(key, "rebase" | "ff" | "octopus" | "twohead"),
        "fetch" => matches!(
            key,
            "prune"
                | "prunetags"
                | "recursesubmodules"
                | "parallel"
                | "output"
                | "fsckobjects"
                | "writecommitgraph"
                | "showforcedupdates"
                | "negotiationalgorithm"
                | "unpacklimit"
        ),
        // DİKKAT: `merge.*.driver` özel birleştirme PROGRAMI, `mergetool.*.cmd` araç
        // komutu (AYRI bölüm) — ALINMADI. `merge.tool` yalnızca bir ARAÇ ADI (komut
        // `mergetool.<ad>.cmd`te, o bölüm dışarıda), zararsız.
        "merge" => matches!(
            key,
            "ff"
                | "commit"
                | "log"
                | "conflictstyle"
                | "autostash"
                | "stat"
                | "renames"
                | "renamelimit"
                | "defaulttoupstream"
                | "verbosity"
                | "directoryrenames"
                | "branchdesc"
                | "renormalize"
                | "tool"
        ),
        // DİKKAT: `diff.external`, `diff.*.textconv`, `diff.*.command`,
        // `diff.*.cachetextconv`, `difftool.*.cmd` (AYRI bölüm) — ALINMADI.
        // `diff.tool` yalnızca ARAÇ ADI (komut `difftool.<ad>.cmd`te), zararsız.
        "diff" => matches!(
            key,
            "algorithm"
                | "renames"
                | "renamelimit"
                | "mnemonicprefix"
                | "wordregex"
                | "context"
                | "interhunkcontext"
                | "colormoved"
                | "colormovedws"
                | "indentheuristic"
                | "dirstat"
                | "submodule"
                | "relative"
                | "ignoresubmodules"
                | "noprefix"
                | "wserrorhighlight"
                | "xfuncname"
                | "binary"
                | "tool"
        ),
        // DİKKAT: `log.showsignature` `gpg.program`ı çalıştırır — ALINMADI.
        "log" => matches!(
            key,
            "date" | "decorate" | "abbrevcommit" | "follow" | "mailmap" | "graphcolors" | "decoraterefs" | "excludedecoration"
        ),
        // DİKKAT: `commit.template` bir dosya okur (UNC olabilir) — ALINMADI.
        "commit" => matches!(key, "gpgsign" | "verbose" | "cleanup" | "status"),
        "tag" => matches!(key, "gpgsign" | "sort" | "forcesignannotated"),
        "user" => matches!(key, "name" | "email" | "signingkey" | "useconfigonly"),
        "init" => matches!(key, "defaultbranch"),
        "rebase" => matches!(
            key,
            "autostash" | "autosquash" | "updaterefs" | "abbreviatecommands" | "stat" | "instructionformat" | "missingcommitscheck"
        ),
        // DİKKAT: `gc.recentObjectsHook` bir PROGRAM çalıştırır — ALINMADI.
        "gc" => matches!(
            key,
            "auto"
                | "autodetach"
                | "autopacklimit"
                | "bigpackthreshold"
                | "cruftpacks"
                | "maxcruftsize"
                | "logexpiry"
                | "packrefs"
                | "pruneexpire"
                | "worktreepruneexpire"
                | "reflogexpire"
                | "reflogexpireunreachable"
                | "rerereresolved"
                | "rerereunresolved"
                | "aggressivedepth"
                | "aggressivewindow"
        ),
        // DİKKAT: `blame.ignoreRevsFile` bir dosya yolu (UNC olabilir) — ALINMADI.
        "blame" => matches!(
            key,
            "blankboundary" | "coloring" | "date" | "showemail" | "showroot" | "markunblamablelines" | "markignoredlines"
        ),
        // Git LFS'in yazdığı zararsız anahtarlar. DİKKAT:
        // `lfs.customtransfer.*.path`/`args` ve `lfs.*.standalonetransferagent` PROGRAM
        // çalıştırır — `lfs` bölümünün TAMAMI açılmadı, yalnız bu üçü.
        "lfs" => matches!(key, "repositoryformatversion" | "access" | "locksverify"),
        // DİKKAT: `gpg.program`, `gpg.<format>.program`, `gpg.ssh.defaultkeycommand`
        // PROGRAM çalıştırır — yalnız `format` (openpgp/x509/ssh) zararsız.
        "gpg" => matches!(key, "format"),
        // DİKKAT: `http.proxy` ağ yönlendirmesi, `http.sslcainfo`/`cert`/`key` dosya
        // yolu (UNC olabilir). `sslverify` iç sunucularda yaygın ve kendiliğinden koşan
        // hiçbir komut http kullanmıyor.
        "http" => matches!(key, "postbuffer" | "sslverify"),
        // DİKKAT: `credential.helper` PROGRAM çalıştırır — yalnız `usehttppath` (bool).
        "credential" => matches!(key, "usehttppath"),
        "receive" => matches!(key, "denycurrentbranch"),
        // DİKKAT: `extensions.partialclone` kendiliğinden ağ çekişi (lazy fetch)
        // başlatabiliyor, `extensions.preciousobjects` alışılmadık — ALINMADI.
        // `refstorage` burada YOK: değeri `classify`ta denetleniyor (yalnız `files` /
        // `reftable`; `files://<ağ>` dalları ağdan okuturdu). `worktreeconfig` zararsız
        // ama varlığında `config.worktree` de okunup denetleniyor (bkz. `local_config`).
        "extensions" => matches!(
            key,
            "objectformat" | "worktreeconfig" | "compatobjectformat" | "relativeworktrees"
        ),
        _ => false,
    }
}

/// Ayar girdilerinden güvenli listede OLMAYAN anahtarları çıkarır (gösterim için,
/// en fazla `MAX_KEYS`). Boşsa depo güvenli.
pub fn classify(entries: &[(String, String)]) -> Vec<String> {
    let mut bad: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for (key, val) in entries {
        let lk = key.to_ascii_lowercase();
        // İlk bileşen bölüm, SON bileşen anahtar; ortadakiler (altbölüm) önemsiz.
        // `section.key` ve `section.altbölüm.key` için de çalışır.
        let section = lk.split('.').next().unwrap_or("");
        let last = lk.rsplit('.').next().unwrap_or("");
        let malformed = section.is_empty() || last.is_empty() || !lk.contains('.');
        let bad_key = if malformed {
            true
        } else if lk == "core.hookspath" {
            // Kanca DİZİNİ. Kendiliğinden koşan git'te kancalar kapalı (`git_guarded`), yani
            // yerel bir yol zararsız; Husky ve pre-commit bunu yazıyor, sorulsaydı kullanıcının
            // kendi depolarında sürekli soru çıkardı. Ağ konumu ise sorulur.
            crate::git::is_unc(val.trim())
        } else if lk == "extensions.refstorage" {
            // Ref deposu biçimi. YALNIZCA bilinen yerel değerler güvenli: `files`,
            // `reftable`. `files://<ağ>` ya da başka bir URL dalları AĞDAN okutur
            // (git 2.56+); değeri listede değilse duraklat.
            let v = val.trim().to_ascii_lowercase();
            !(v == "files" || v == "reftable")
        } else if lk == "core.fsmonitor" {
            // Değer BOOL (true/false/boş) ise dahili fsmonitor daemon'ı ya da kapalı
            // demek — zararsız (git-lfs/VS Code bunu yazıyor, gereksiz soru çıkarıyordu).
            // Bir YOL/PROGRAM ise kanca çalıştırır → duraklat.
            let v = val.trim().to_ascii_lowercase();
            !(v.is_empty() || v == "true" || v == "false")
        } else {
            !key_allowed(section, last)
        };
        if bad_key && seen.insert(lk.clone()) {
            bad.push(key.clone());
        }
    }
    bad.truncate(MAX_KEYS);
    bad
}

// ------------------------------------------------------------- ayar okuma

/// `git config -z --list` çıktısını (anahtar\nDEĞER\0 …) çözer. Değersiz bir
/// bool için kayıt yalnızca anahtardır (satırsonu yok).
fn parse_config_z(bytes: &[u8]) -> Vec<(String, String)> {
    String::from_utf8_lossy(bytes)
        .split('\0')
        .filter(|r| !r.is_empty())
        .map(|rec| match rec.split_once('\n') {
            Some((k, v)) => (k.to_string(), v.to_string()),
            None => (rec.to_string(), String::new()),
        })
        .collect()
}

type Entries = Vec<(String, String)>;

/// Var olmayan bir yol (uygulamanın kendi veri klasöründe, hiç oluşturulmuyor): kanca
/// dizini olarak verilince "kanca yok" demek.
pub(crate) fn missing_dir() -> PathBuf {
    trusted_file().with_file_name("yok")
}

/// Tek bir ayar dosyasını depoyu AÇMADAN çözer.
///
/// `--file` yalnız o dosyayı okuyor (genel ve sistem ayarı karışmıyor), `--no-includes`
/// içindeki `include`ları izlemiyor; `include.path` girdisinin KENDİSİ çıktıda kalıyor ve
/// güvenli listede olmadığı için yakalanıyor. `GIT_DIR` olmayan bir yol: git bulunduğu
/// yerde depo aramasın. ÖLÇÜLDÜ: o yolun ÜST klasörü de yoksa git "Invalid path" deyip
/// hiçbir ayarı okumuyor; bu yüzden zaten içinde koştuğu geçici klasörde.
///
/// `None`: dosya bozuk; çağıran bunu güvenli saymıyor.
fn parse_config_file(file: &Path) -> Option<Entries> {
    let cwd = std::env::temp_dir();
    let out = quiet_command("git")
        .env("GIT_DIR", cwd.join("nterminal-yok"))
        .current_dir(cwd)
        .args(["config", "-z", "--list", "--no-includes", "--file"])
        .arg(file)
        .output()
        .ok()?;
    // Boş dosyada `git config --list` 1 dönüyor ve iki çıktı da boş: girdi yok. Bozuk
    // dosyada stderr dolu (fatal: bad config line …).
    let empty = out.stdout.is_empty() && out.stderr.is_empty();
    (out.status.success() || empty).then(|| parse_config_z(&out.stdout))
}

/// Ayar dosyasının girdileri; dosya yoksa boş, okunamıyorsa `None`.
///
/// Çözülmüş hali İÇERİĞE göre saklanıyor: rozet birkaç saniyede bir tazeleniyor ve her
/// seferinde bir `git config` süreci başlatmak pahalı. Değişme zamanına bakmak yetmiyordu:
/// zamanı korunarak değiştirilen dosyada eski karar geçerli kalıyordu.
fn read_config_file(file: &Path) -> Option<Entries> {
    type Seen = HashMap<PathBuf, (Vec<u8>, Option<Entries>)>;
    static SEEN: OnceLock<Mutex<Seen>> = OnceLock::new();
    let seen = SEEN.get_or_init(Default::default);

    match std::fs::metadata(file) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Some(Vec::new()),
        Ok(meta) if meta.is_file() && meta.len() <= MAX_CONFIG => {}
        _ => return None,
    }
    let bytes = std::fs::read(file).ok()?;
    if let Some((old, entries)) = seen.lock().ok()?.get(file) {
        if *old == bytes {
            return entries.clone();
        }
    }
    let entries = parse_config_file(file);
    seen.lock().ok()?.insert(file.to_path_buf(), (bytes, entries.clone()));
    entries
}

/// Okunan ayar dosyasının tavanı; gerçek bir `.git/config` birkaç kilobayt.
const MAX_CONFIG: u64 = 4 * 1024 * 1024;

/// Deponun denetlenecek YEREL ayarı: ortak `config` + `config.worktree`.
///
/// Git ikincisini yalnızca `extensions.worktreeConfig` açıkken okuyor, ama "açık"ın git'teki
/// yazılışları çok (`true`, `on`, `2`, …); dosya varsa her zaman denetleniyor. En fazla
/// gereksiz bir soru çıkar, kaçak kalmaz.
fn local_config(repo: &Repo) -> Option<Entries> {
    let mut entries = read_config_file(&repo.common.join("config"))?;
    entries.extend(read_config_file(&repo.gitdir.join("config.worktree"))?);
    Some(entries)
}

/// Nesneler başka bir ağ konumundan mı okunuyor (`objects/info/alternates`).
///
/// Yerel hedef meşru (`git clone --reference`), ama onun da kendi `alternates`i olabiliyor
/// ve git zinciri izliyor; biz de izliyoruz. Çözülemeyen her hal "evet" sayılıyor.
fn alternates_network(objects: &Path, seen: &mut HashSet<PathBuf>) -> bool {
    let file = objects.join("info").join("alternates");
    if std::fs::symlink_metadata(&file).is_err() || !seen.insert(objects.to_path_buf()) {
        return false;
    }
    let text = read_small(&file).and_then(|bytes| String::from_utf8(bytes).ok());
    let Some(text) = text.filter(|_| seen.len() <= MAX_ALTERNATES) else { return true };
    text.lines().filter(|l| !l.is_empty() && !l.starts_with('#')).any(|l| {
        // Tırnaklı satırda git kaçış dizilerini çözüyor; yol yazıldığı gibi değil.
        l.starts_with('"') || network_redirect(objects, l) || alternates_network(&objects.join(l), seen)
    })
}

/// İzlenen `alternates` dosyası tavanı; git de zinciri kısa tutuyor.
const MAX_ALTERNATES: usize = 16;

/// Git dizini internetten hazır mı inmiş.
///
/// Windows indirilen dosyayı işaretliyor (`Zone.Identifier`), Gezgin de arşivden çıkardığı
/// her dosyaya aynı işareti koyuyor (ölçüldü). `git clone` ile `git init` hiç koymuyor, yani
/// işaretli bir git dizinini başkası hazırlamış; ayarı zararsız görünse de bir kez soruluyor.
fn downloaded(repo: &Repo) -> bool {
    cfg!(windows)
        && ["HEAD", "config"].iter().any(|name| {
            let mut mark = repo.common.join(name).into_os_string();
            mark.push(":Zone.Identifier");
            std::fs::metadata(mark).is_ok()
        })
}

/// Kısmi klonda (`--filter`) eksik nesnelerin alınacağı adres başka bir ağ konumuysa o
/// anahtar: eski bir commit'in farkını açmak oraya bağlanırdı.
fn promisor_network(repo: &Repo, entries: &Entries) -> Option<String> {
    let key = |k: &str, end: &str| k.starts_with("remote.") && k.to_ascii_lowercase().ends_with(end);
    if !entries.iter().any(|(k, _)| key(k, ".promisor")) {
        return None;
    }
    entries
        .iter()
        .find(|(k, v)| {
            // `file:///C:/x` ve `file://C:/x` yerel; `file://sunucu/pay` ve
            // `file:////sunucu/pay` değil.
            let target = match v.strip_prefix("file://") {
                Some(rest) if rest.starts_with('/') || rest.get(1..2) == Some(":") => rest.to_string(),
                Some(rest) => format!("//{rest}"),
                None => v.clone(),
            };
            key(k, ".url") && network_redirect(&repo.root, &target)
        })
        .map(|(k, _)| k.clone())
}

// ------------------------------------------------------------- kimlik + depo

/// Deponun güven dosyasındaki kimliği: ORTAK git dizininin normalleştirilmiş yolu. Ortak
/// dizin sayesinde bir deponun bütün çalışma ağaçları tek kaydı paylaşıyor.
///
/// Başka bir ağ konumundaki depoda kimlik adresin YAZISI: adrese, kullanıcı güvenmeden
/// dokunulamıyor.
fn identity(repo: &Repo) -> String {
    match &repo.remote {
        Some(address) => address.replace('\\', "/").to_lowercase(),
        None => normalize(&repo.common),
    }
}

/// Yolu karşılaştırılabilir biçime getirir: mümkünse `canonicalize`, Windows'ta
/// `\\?\` önekini at ve küçük harfe indir (dosya sistemi büyük/küçük harfe
/// duyarsız).
fn normalize(p: &Path) -> String {
    let resolved = std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let mut s = resolved.to_string_lossy().to_string();
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        s = rest.to_string();
    }
    if cfg!(windows) {
        s = s.to_lowercase();
    }
    s
}

// ------------------------------------------------------------- güven deposu

fn trusted_file() -> &'static Path {
    static F: OnceLock<PathBuf> = OnceLock::new();
    F.get_or_init(|| crate::paths::DataPaths::resolve().trusted_repos_file())
        .as_path()
}

/// Güvenilen depolar: kimlik → kullanıcının gördüğü yol. Kimlik küçük harfe indirilmiş ortak
/// git dizini, listede okunmuyor.
type TrustedRepos = BTreeMap<String, String>;

fn load_trusted(file: &Path) -> TrustedRepos {
    std::fs::read_to_string(file)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn save_trusted(file: &Path, repos: &TrustedRepos) -> Result<(), String> {
    let text = serde_json::to_string_pretty(repos).map_err(|e| e.to_string())?;
    crate::store::write_atomic(file, &text).map_err(|e| format!("{e:#}"))
}

/// Depoyu güvenilenlere ekler.
pub fn trust(path: &str) -> Result<(), String> {
    trust_in(path, trusted_file())
}

fn trust_in(path: &str, file: &Path) -> Result<(), String> {
    let Located::Repo(repo) = locate(Path::new(path)) else {
        return Err("depo bulunamadi".to_string());
    };
    let mut repos = load_trusted(file);
    repos.insert(identity(&repo), repo.root.to_string_lossy().into_owned());
    save_trusted(file, &repos)
}

/// Ayarlar › Güvenlik listesindeki satır.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct TrustedRepo {
    pub id: String,
    pub path: String,
}

pub fn list_trusted() -> Vec<TrustedRepo> {
    load_trusted(trusted_file()).into_iter().map(|(id, path)| TrustedRepo { id, path }).collect()
}

/// Depoyu güvenilenlerden çıkarır. Yol değil kimlik alıyor: depo artık diskte olmayabilir.
pub fn forget_identity(id: &str) -> Result<(), String> {
    let file = trusted_file();
    let mut repos = load_trusted(file);
    repos.remove(id);
    save_trusted(file, &repos)
}

// ------------------------------------------------------------- değerlendirme

/// Bu klasörde git kendiliğinden koşabilir mi. `git.rs`'teki her okuma önce bunu soruyor.
pub fn evaluate(path: &str) -> Trust {
    evaluate_with(path, trusted_file())
}

/// `evaluate`in çekirdeği; testler güven dosyasını kendisi veriyor.
pub(crate) fn evaluate_with(path: &str, trusted_file: &Path) -> Trust {
    let Located::Repo(repo) = locate(Path::new(path)) else {
        return Trust::NoRepo;
    };
    if load_trusted(trusted_file).contains_key(&identity(&repo)) {
        return Trust::Trusted;
    }
    if let Some(address) = &repo.remote {
        return Trust::Paused(vec![format!("gitdir → {address}")]);
    }
    if alternates_network(&repo.common.join("objects"), &mut HashSet::new()) {
        return Trust::Paused(vec!["objects/info/alternates".to_string()]);
    }
    if downloaded(&repo) {
        return Trust::Paused(vec![DOWNLOADED.to_string()]);
    }
    let Some(mut entries) = local_config(&repo) else {
        return Trust::Paused(vec![UNREADABLE.to_string()]);
    };
    let network = promisor_network(&repo, &entries);
    entries.retain(|(k, v)| !(k.eq_ignore_ascii_case("core.worktree") && worktree_benign(&repo, v)));
    let mut bad = classify(&entries);
    bad.extend(network);
    if bad.is_empty() {
        Trust::Trusted
    } else {
        Trust::Paused(bad)
    }
}

/// `core.worktree` deponun kendi klasörünü mü gösteriyor. Alt modüllerde git bunu kendisi
/// yazıyor; her birinde soru çıkmasın.
fn worktree_benign(repo: &Repo, value: &str) -> bool {
    // Yol `canonicalize` ile çözülüyor, yani adrese dokunuluyor: önce yazıya bak.
    !value.trim().is_empty()
        && !network_redirect(&repo.root, value)
        && normalize(&repo.gitdir.join(value)) == normalize(&repo.root)
}

/// Git bu klasörde başlatılabilir mi.
pub fn allowed(path: &str) -> bool {
    evaluate(path) == Trust::Trusted
}

/// Dosyalarına bakılabilecek depo (süreç başlatmadan): duraklatılmış olabilir, ama başka bir
/// ağ konumundaysa ancak kullanıcı güvendiyse.
pub(crate) fn readable(path: &str) -> Option<Repo> {
    let path = Path::new(path);
    match locate(path) {
        Located::Repo(repo) if repo.remote.is_none() => Some(repo),
        Located::Repo(repo) if load_trusted(trusted_file()).contains_key(&identity(&repo)) => {
            match locate_trusted(path) {
                Located::Repo(repo) => Some(repo),
                _ => None,
            }
        }
        _ => None,
    }
}

#[cfg(test)]
#[path = "git_trust_tests.rs"]
mod git_trust_tests;

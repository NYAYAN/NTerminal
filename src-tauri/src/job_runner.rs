//! Isler sayfasinin yurutucusu: sirayi diskte tutan, Claude'a bakan ve isleri
//! baslatan is parcacigi. Kurallar `jobs.rs`de, `claude` cagrilari
//! `claude_bg.rs`de.
//!
//! Burada, arayuzun zamanlayicisinda degil: pencere gizliyken WebView
//! zamanlayicilari kisiyor, sira ise tam o zaman yurumeli (`watch_turns` gibi).
//!
//! Is yokken hicbir sey calismiyor; is parcacigi uyandirilana kadar bekliyor.

use crate::claude_bg::{self, Agent, Refusal};
use crate::jobs::{Act, Detail, Op, Process, Queue, Root, Spot, Task, Trouble, View, World};
use crate::model::Behavior;
use crate::paths::DataPaths;
use crate::platform;
use crate::store::{now_ms, write_atomic};
use parking_lot::{Condvar, Mutex, MutexGuard};
use std::collections::{BTreeMap, HashMap};
use std::fs::{File, TryLockError};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

/// Sira degisti; yuk `View`. Arayuzdeki karsiligi `JOBS_CHANGED_EVENT`
/// (`ipc.ts`).
pub const CHANGED_EVENT: &str = "jobs:changed";
/// Gosterilecek haber; yuk `Notice`. `JOB_NOTICE_EVENT` (`ipc.ts`).
pub const NOTICE_EVENT: &str = "jobs:notice";

/// Iki `claude agents` arasi: bir gelismede art arda birkac dosya degisiyor.
const LIST_GAP: i64 = 2_000;
/// Gorulen bir degisiklik yokken yine de: calisan is varken, yokken.
const LIST_FALLBACK: (i64, i64) = (30_000, 120_000);
/// Yanit vermeyen `claude`a yeniden sormadan once.
const LIST_RETRY: i64 = 15_000;
/// Bu kadar yanit alinamayan isin durumu bilinmiyor.
const LIST_LOST: i64 = 120_000;
/// Sayaclar bu arayla diske; durum degisiklikleri hemen.
const SAVE_EVERY: i64 = 30_000;
/// Okunamayan ya da yazilamayan sira bu arayla yeniden; yazilamadigi bu kadar
/// denemeden sonra soyleniyor. Virus tarayicisi dosyayi bir an tutabiliyor.
const DISK_RETRY: u64 = 2_000;
const SAVE_TRIES: u32 = 3;
/// Arayuzun ilk bildirimi en cok bu kadar bekleniyor (bkz. `Inner::tabs_known`).
const TABS_WAIT: Duration = Duration::from_secs(15);

/// Uygulamanin verdikleri.
pub trait Host: Send + Sync + 'static {
    /// Ayarlar ve dilin Ingilizce olup olmadigi.
    fn settings(&self) -> (Behavior, bool);
    fn group_env(&self, id: Option<&str>) -> BTreeMap<String, String>;
    fn emit(&self, event: &str, payload: serde_json::Value);
}

/// Bir isin listeyi yeniden sordurabilecek izleri: surecinin durumu ve durum
/// dosyasinin degisme ani.
type Trace = (String, Option<String>, Option<SystemTime>);

/// Bir ayar klasorunun Claude listesi en son ne zaman ve neyi gorerek soruldu.
#[derive(Default)]
struct Poll {
    seen: Vec<Trace>,
    asked: i64,
    answered: i64,
    busy: bool,
    /// Bu andan beri yanit yok.
    failing: Option<i64>,
}

impl Poll {
    fn due(&self, seen: &[Trace], running: bool, now: i64) -> bool {
        // Bilgisayarin saati geri alinmissa ne kadar gectigi bilinmiyor.
        let passed = |since: i64| if now < since { i64::MAX } else { now - since };
        let gap = if self.failing.is_some() { LIST_RETRY } else { LIST_GAP };
        if self.busy || passed(self.answered) < gap {
            return false;
        }
        let fallback = if running { LIST_FALLBACK.0 } else { LIST_FALLBACK.1 };
        self.failing.is_some() || self.seen != seen || passed(self.asked) >= fallback
    }
}

#[derive(Default)]
struct Inner {
    /// Sirayi bu kopya yurutuyor. Yoksa sayfa yalnizca gosteriyor: gelistirme
    /// yapisi ayni veri klasorunu acabiliyor, iki kopya ayni isi iki kez
    /// baslatmasin.
    lock: Option<File>,
    /// `lock` neden yok.
    trouble: Option<Trouble>,
    queue: Queue,
    world: World,
    polls: HashMap<Option<String>, Poll>,
    /// Ayar klasorleri; Windows'ta her cozum kayit defterini okuyor.
    configs: HashMap<Option<String>, PathBuf>,
    roots: HashMap<String, Root>,
    /// Arayuze son giden goruntu.
    sent: Option<View>,
    /// Sira yeni acildi: kapaliyken gecen calisma daha eklenmedi.
    fresh: bool,
    saved_at: i64,
    /// Art arda kac kez yazilamadi.
    unsaved: u32,
    /// Beklemeden yeniden bakilacak.
    poked: bool,
    /// Arayuz sekmelerini bildirdi. Guncellemeden sonra session'lar sekmelerde
    /// geri aciliyor; ondan once baslayan is onlardan birine girebilirdi.
    tabs_known: bool,
}

pub struct Jobs {
    paths: DataPaths,
    host: Box<dyn Host>,
    inner: Mutex<Inner>,
    wake: Condvar,
    born: Instant,
}

const READ_ONLY: &str = "isleri baska bir N-Terminal yurutuyor";

impl Jobs {
    pub fn new(paths: DataPaths, host: Box<dyn Host>) -> Arc<Self> {
        Arc::new(Self { paths, host, inner: Mutex::default(), wake: Condvar::new(), born: Instant::now() })
    }

    pub fn start(self: &Arc<Self>) -> std::io::Result<()> {
        let jobs = self.clone();
        std::thread::Builder::new().name("nterm-jobs".into()).spawn(move || jobs.run()).map(|_| ())
    }

    fn run(self: Arc<Self>) {
        // Uyutmama istegi onu yapan is parcacigina ait (bkz. `keep_awake`).
        let mut awake = None;
        loop {
            let mut inner = self.inner.lock();
            inner.poked = false;
            let rest = self.turn(&mut inner);
            if !self.wants_awake(&inner) {
                awake = None;
            } else if awake.is_none() {
                awake = platform::keep_awake();
            }
            if inner.poked {
                continue;
            }
            match rest {
                Some(rest) => {
                    self.wake.wait_for(&mut inner, rest);
                }
                None => self.wake.wait(&mut inner),
            }
        }
    }

    /// Is surerken bilgisayar uyumasin. Yalnizca gosteren kopyada degil: onun
    /// sirasi eski bir goruntu.
    fn wants_awake(&self, inner: &Inner) -> bool {
        inner.lock.is_some() && inner.queue.working() && self.host.settings().0.job_keep_awake
    }

    /// Kilidi alir ve sirayi okur. Kilit baskasindaysa her seferinde dosyanin
    /// son hali okunuyor.
    fn open(&self, inner: &mut Inner) -> bool {
        if inner.lock.is_some() {
            return true;
        }
        // Once kilit: onu birakan kopyanin son yazdigi okunuyor.
        let lock = lock(&self.paths.jobs_lock_file());
        let mut queue = match load(&self.paths.jobs_file()) {
            Ok(queue) => queue,
            Err(trouble) => {
                inner.trouble = Some(trouble);
                return false;
            }
        };
        let owner = lock.is_some();
        inner.lock = lock;
        inner.fresh = owner;
        inner.trouble = (!owner).then_some(Trouble::Elsewhere);
        if owner {
            queue.reopen(env!("CARGO_PKG_VERSION"));
            self.drop_old_settings(&queue);
        }
        let before = std::mem::replace(&mut inner.queue, queue);
        inner.world.now = now_ms();
        if !owner {
            // Gosteren kopyada bakan yok; soru ve son mesaj konusmada.
            inner.queue.keep_talks(before);
            self.look(inner);
        }
        owner
    }

    /// Bir bakis: gorulenleri topla, kurallari islet, cagrilari baslat.
    /// Doner: bir sonrakine kadar en cok ne kadar beklenecek; `None`:
    /// uyandirilana kadar.
    fn turn(self: &Arc<Self>, inner: &mut Inner) -> Option<Duration> {
        if !self.open(inner) {
            // Baska bir kopyaninkine sayfa acilinca yeniden bakiliyor.
            let again = inner.trouble == Some(Trouble::Unreadable);
            return again.then_some(Duration::from_millis(DISK_RETRY));
        }
        let now = now_ms();
        let (settings, english) = self.host.settings();
        inner.queue.configure(|group| self.group_config(group));
        inner.world.now = now;
        inner.world.english = english;
        inner.world.parallel = settings.job_parallel as usize;
        inner.world.wait_limit = settings.job_wait_limit;
        self.look(inner);
        if std::mem::take(&mut inner.fresh) {
            inner.queue.catch_up(now);
        }
        self.ask(inner);
        let hold = if inner.tabs_known { None } else { TABS_WAIT.checked_sub(self.born.elapsed()) };
        if hold.is_none() {
            for op in inner.queue.tick(&inner.world) {
                self.dispatch(inner, op);
            }
        }
        inner.queue.prune(now, settings.job_keep_days);
        if inner.queue.changed || now - inner.saved_at >= SAVE_EVERY && inner.queue.working() {
            self.save(inner);
        }
        self.tell(inner);
        let rest = inner.queue.rest(&inner.world);
        let again = (inner.unsaved > 0).then_some(DISK_RETRY);
        rest.into_iter().chain(again).map(Duration::from_millis).chain(hold).min()
    }

    fn group_config(&self, group: Option<&str>) -> Option<String> {
        claude_bg::group_config(&self.host.group_env(group)).map(str::to_string)
    }

    /// Grubun PATH'i: `claude` yalnizca orada olabiliyor.
    fn group_path(&self, group: Option<&str>) -> Option<String> {
        claude_bg::var(&self.host.group_env(group), "PATH").map(str::to_string)
    }

    /// Calisan Claude'lar ve islerin konusmalari.
    fn look(&self, inner: &mut Inner) {
        let Inner { queue, world, configs, roots, .. } = inner;
        world.live.clear();
        let mut wanted = queue.configs();
        // Klasorde calisan baska bir Claude varsayilan klasorde de olabilir.
        wanted.insert(None);
        for config in wanted {
            let dir = config_dir(configs, &config);
            for record in claude_bg::records(&dir) {
                let root = roots.entry(record.cwd).or_insert_with_key(|cwd| Root::of(Path::new(cwd)));
                world.live.push(Process {
                    session: record.session,
                    background: record.background,
                    busy: record.busy,
                    status: record.status,
                    root: root.clone(),
                });
            }
        }
        for job in queue.jobs.iter_mut().filter(|job| !job.state.finished()) {
            if let Some(session) = job.session.as_deref() {
                let dir = config_dir(configs, &job.config);
                job.live.talk.follow(&dir, &job.task.cwd, session, job.from);
            }
        }
    }

    /// Degisiklik gorulen ayar klasorlerinin listesini ister.
    fn ask(self: &Arc<Self>, inner: &mut Inner) {
        let now = inner.world.now;
        type Asked = (Vec<Trace>, bool, Option<String>);
        let mut traces: HashMap<Option<String>, Asked> = HashMap::new();
        for job in inner.queue.jobs.iter().filter(|job| job.listable()) {
            let (seen, running, path) = traces.entry(job.config.clone()).or_default();
            *running |= job.state.working();
            if path.is_none() {
                *path = self.group_path(job.task.group_id.as_deref());
            }
            let Some(claude_bg::Seat { agent, session, .. }) = job.seat() else {
                // Session'i listeden ogrenilecek.
                seen.push((job.id.clone(), None, None));
                continue;
            };
            let live = inner.world.live.iter().find(|p| p.session == session).map(|p| p.status.clone());
            // Calisirken durum dosyasi her adimda degisiyor; tur bitince
            // surecin durumu da degistigi icin beklemek yetiyor.
            let working = live.as_deref().is_some_and(|status| status.starts_with("busy"));
            let dir = config_dir(&mut inner.configs, &job.config);
            let touched = if working { None } else { claude_bg::touched(&dir, &agent) };
            seen.push((session, live, touched));
        }
        // Sorulmayan klasorun eski yanitsizligi sonraki ise sayilmasin.
        inner.polls.retain(|config, poll| poll.busy || traces.contains_key(config));
        for (config, (seen, running, path)) in traces {
            let poll = inner.polls.entry(config.clone()).or_default();
            if !poll.due(&seen, running, now) {
                continue;
            }
            poll.seen = seen;
            poll.asked = now;
            poll.busy = true;
            let jobs = self.clone();
            let asked = config.clone();
            let work = move || {
                let result = claude_bg::list(asked.as_deref(), path.as_deref());
                jobs.listed(&mut jobs.inner.lock(), asked, now, result);
            };
            if let Err(err) = claude_bg::background(work) {
                self.listed(inner, config, now, Err(Refusal::Other(err.to_string())));
            }
        }
    }

    fn listed(&self, inner: &mut Inner, config: Option<String>, asked: i64, result: Result<Vec<Agent>, Refusal>) {
        let now = now_ms();
        let poll = inner.polls.entry(config.clone()).or_default();
        poll.busy = false;
        poll.answered = now;
        match result {
            Ok(agents) => {
                poll.failing = None;
                inner.queue.listed(&config, asked, &agents, now);
            }
            Err(refusal) => {
                let since = *poll.failing.get_or_insert(now);
                if now - since >= LIST_LOST {
                    inner.queue.unknown(&config, refusal, now);
                }
            }
        }
        self.poke(inner);
    }

    fn dispatch(self: &Arc<Self>, inner: &mut Inner, op: Op) {
        let jobs = self.clone();
        let copy = op.clone();
        let work = move || {
            let result = jobs.call(&copy);
            jobs.report(&mut jobs.inner.lock(), &copy, result);
        };
        if let Err(err) = claude_bg::background(work) {
            self.report(inner, &op, Err(Refusal::Other(err.to_string())));
        }
    }

    /// Uzun suren kisim; kilit tutulmuyor.
    fn call(&self, op: &Op) -> Result<Option<claude_bg::Started>, Refusal> {
        match op {
            Op::Launch { id, group_id, launch } => {
                let mut launch = launch.as_ref().clone();
                launch.group = self.host.group_env(group_id.as_deref());
                launch.settings = self.paths.job_settings_file(id);
                claude_bg::launch(&launch).map(Some)
            }
            Op::Stop { group_id, seat, .. } => {
                claude_bg::stop(seat, self.group_path(group_id.as_deref()).as_deref()).map(|_| None)
            }
            Op::Finish { group_id, seat, .. } => {
                claude_bg::finish(seat, self.group_path(group_id.as_deref()).as_deref()).map(|_| None)
            }
        }
    }

    fn report(&self, inner: &mut Inner, op: &Op, result: Result<Option<claude_bg::Started>, Refusal>) {
        let now = now_ms();
        let (Op::Launch { id, .. } | Op::Stop { id, .. } | Op::Finish { id, .. }) = op;
        match op {
            Op::Launch { .. } => {
                let result = result.and_then(|started| started.ok_or(Refusal::Timeout));
                inner.queue.launched(id, result, now);
            }
            Op::Stop { why, .. } => inner.queue.stopped(id, *why, result.map(|_| ()), now),
            Op::Finish { .. } => inner.queue.cleaned(id, result.map(|_| ()), now),
        }
        if !inner.queue.needs_settings(id) {
            // Grubun degiskenlerini tasiyor; onu okuyan kalmadi.
            let _ = std::fs::remove_file(self.paths.job_settings_file(id));
        }
        self.poke(inner);
    }

    fn poke(&self, inner: &mut Inner) {
        inner.poked = true;
        self.wake.notify_all();
    }

    /// Yazilamazsa bir sonraki bakista yeniden: diskte kalan eski hal, bitmis isi
    /// acilista bir daha baslatirdi.
    fn save(&self, inner: &mut Inner) {
        inner.saved_at = inner.world.now;
        let written = inner
            .queue
            .save()
            .map_err(anyhow::Error::from)
            .and_then(|text| write_atomic(&self.paths.jobs_file(), &text));
        inner.queue.changed = written.is_err();
        match written {
            Ok(()) => inner.unsaved = 0,
            Err(err) => {
                inner.unsaved += 1;
                if inner.unsaved == SAVE_TRIES {
                    eprintln!("[nterminal] jobs.json yazilamadi: {err}");
                }
            }
        }
    }

    fn view(inner: &Inner) -> View {
        let unsaved = (inner.unsaved >= SAVE_TRIES).then_some(Trouble::Unsaved);
        View {
            read_only: inner.trouble.is_some(),
            trouble: inner.trouble.or(unsaved),
            ..inner.queue.view(&inner.world)
        }
    }

    /// Haberleri ve degistiyse goruntuyu arayuze verir.
    fn tell(&self, inner: &mut Inner) {
        for notice in std::mem::take(&mut inner.queue.notices) {
            self.host.emit(NOTICE_EVENT, serde_json::to_value(notice).unwrap_or_default());
        }
        let view = Self::view(inner);
        if inner.sent.as_ref().is_some_and(|sent| sent.same(&view)) {
            return;
        }
        self.host.emit(CHANGED_EVENT, serde_json::to_value(&view).unwrap_or_default());
        inner.sent = Some(view);
    }

    /// Okuyani kalmayan ayar dosyalari: baslatirken kapanan uygulamadan.
    fn drop_old_settings(&self, queue: &Queue) {
        let Some(dir) = self.paths.job_settings_file("x").parent().map(Path::to_path_buf) else { return };
        for file in crate::agents::entries(&dir) {
            let needed = crate::agents::stem(&file).is_some_and(|id| queue.needs_settings(id));
            if !needed && crate::agents::has_ext(&file, "json") {
                let _ = std::fs::remove_file(file);
            }
        }
    }

    // ----------------------------------------------------- arayuzun istekleri

    fn look_now(&self, inner: &mut MutexGuard<'_, Inner>) -> View {
        self.open(inner);
        inner.world.now = now_ms();
        Self::view(inner)
    }

    pub fn state(&self) -> View {
        let mut inner = self.inner.lock();
        let owned = inner.lock.is_some();
        let view = self.look_now(&mut inner);
        if !owned && !view.read_only {
            self.poke(&mut inner);
        }
        view
    }

    /// Kullanicinin istegi: uygula, diske yaz, is parcacigini uyandir.
    fn change(&self, apply: impl FnOnce(&mut Inner, i64)) -> Result<View, String> {
        let mut inner = self.inner.lock();
        if !self.open(&mut inner) {
            return Err(READ_ONLY.into());
        }
        let now = now_ms();
        inner.world.now = now;
        inner.roots.clear();
        apply(&mut inner, now);
        self.save(&mut inner);
        self.poke(&mut inner);
        Ok(Self::view(&inner))
    }

    pub fn add(&self, tasks: Vec<Task>) -> Result<View, String> {
        self.change(|inner, now| inner.queue.add(tasks, now))
    }

    pub fn edit(&self, id: &str, task: Task) -> Result<View, String> {
        self.change(|inner, _| inner.queue.edit(id, task))
    }

    pub fn act(&self, id: &str, act: Act, text: &str) -> Result<View, String> {
        self.change(|inner, now| inner.queue.act(id, act, text, now))
    }

    pub fn shift(&self, id: &str, before: Option<&str>) -> Result<View, String> {
        self.change(|inner, _| inner.queue.shift(id, before))
    }

    pub fn pause(&self, on: bool) -> Result<View, String> {
        self.change(|inner, _| inner.queue.pause(on))
    }

    pub fn before_update(&self, version: &str) -> Result<View, String> {
        self.change(|inner, _| inner.queue.before_update(version))
    }

    /// Sekmelerde acik session'lar; ilk bildirim bos da olabilir.
    pub fn tabs(&self, sessions: Vec<String>) {
        let mut inner = self.inner.lock();
        let known = std::mem::replace(&mut inner.tabs_known, true);
        if !known || inner.world.tabs != sessions {
            inner.world.tabs = sessions;
            self.poke(&mut inner);
        }
    }

    pub fn detail(&self, id: &str) -> Option<Detail> {
        self.inner.lock().queue.detail(id)
    }

    pub fn spot(&self, cwd: &str, group: Option<&str>) -> Spot {
        let config = self.group_config(group);
        let mut inner = self.inner.lock();
        if self.open(&mut inner) {
            // Is yokken bakilmiyordu.
            self.look(&mut inner);
        }
        let Inner { queue, world, .. } = &mut *inner;
        queue.spot(Path::new(cwd), config, world)
    }

    /// Isin konusmasi baska bir ayar klasorundeyse o klasor.
    pub fn talk_dir(&self, session: &str) -> Option<PathBuf> {
        let inner = self.inner.lock();
        let job = inner.queue.jobs.iter().find(|job| job.session.as_deref() == Some(session))?;
        Some(claude_bg::config_dir(Some(job.config.as_deref()?)))
    }

    /// Isler icin gerekenler. `claude`i birkac kez calistiriyor.
    pub fn setup(&self, cwd: Option<&str>, group: Option<&str>) -> claude_bg::Setup {
        claude_bg::setup(&self.host.group_env(group), cwd.map(Path::new))
    }
}

fn config_dir(known: &mut HashMap<Option<String>, PathBuf>, config: &Option<String>) -> PathBuf {
    known.entry(config.clone()).or_insert_with(|| claude_bg::config_dir(config.as_deref())).clone()
}

/// `None`: baska bir kopyada. Kilit desteklemeyen bir diskte (ag klasoru)
/// alinmis sayiliyor: korumanin kendisi sayfayi kapatmasin.
fn lock(path: &Path) -> Option<File> {
    let file = File::options().create(true).truncate(false).write(true).open(path).ok()?;
    match file.try_lock() {
        Err(TryLockError::WouldBlock) => None,
        _ => Some(file),
    }
}

/// Hata: dosya var ama su an okunamiyor ya da daha yeni bir surumun; bos
/// sayilsa ustune yazilirdi.
fn load(file: &Path) -> Result<Queue, Trouble> {
    let text = match std::fs::read_to_string(file) {
        Ok(text) => text,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(Queue::default()),
        // UTF-8 degil: asagidaki gibi yedekleniyor.
        Err(err) if err.kind() == ErrorKind::InvalidData => String::new(),
        Err(_) => return Err(Trouble::Unreadable),
    };
    if Queue::newer(&text) {
        return Err(Trouble::Newer);
    }
    Ok(Queue::read(&text).unwrap_or_else(|err| {
        let backup = file.with_extension("json.bozuk");
        let _ = std::fs::copy(file, &backup);
        eprintln!("[nterminal] jobs.json okunamadi ({err}); yedek: {}", backup.display());
        Queue::default()
    }))
}

#[cfg(test)]
#[path = "job_runner_tests.rs"]
mod tests;

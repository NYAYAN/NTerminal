//! Yurutucunun diski, kilidi ve ne zaman sordugu. Claude calistirilmiyor.

use super::*;
use crate::jobs::State;
use serde_json::Value;

/// Gonderilenleri tutan uygulama.
#[derive(Default)]
struct Sink {
    sent: Mutex<Vec<(String, Value)>>,
    behavior: Mutex<Behavior>,
    /// Grubun degiskenleri.
    env: Mutex<BTreeMap<String, String>>,
}

struct Fake(Arc<Sink>);

impl Host for Fake {
    fn settings(&self) -> (Behavior, bool) {
        (self.0.behavior.lock().clone(), false)
    }
    fn group_env(&self, id: Option<&str>) -> BTreeMap<String, String> {
        if id.is_some() { self.0.env.lock().clone() } else { BTreeMap::new() }
    }
    fn emit(&self, event: &str, payload: Value) {
        self.0.sent.lock().push((event.into(), payload));
    }
}

struct Room {
    dir: PathBuf,
    paths: DataPaths,
    sink: Arc<Sink>,
}

impl Room {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("nterminal-runner-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("proje")).unwrap();
        let paths = DataPaths { root: dir.join("veri"), portable: true };
        paths.ensure().unwrap();
        Self { dir, paths, sink: Arc::default() }
    }

    fn jobs(&self) -> Arc<Jobs> {
        let jobs = self.opening();
        jobs.tabs(Vec::new());
        jobs
    }

    /// Arayuz daha sekmelerini bildirmedi.
    fn opening(&self) -> Arc<Jobs> {
        Jobs::new(self.paths.clone(), Box::new(Fake(self.sink.clone())))
    }

    fn task(&self, title: &str) -> Task {
        let cwd = self.dir.join("proje").display().to_string();
        Task { title: title.into(), text: "yap".into(), cwd, ask_first: true, ..Task::default() }
    }

    fn events(&self, name: &str) -> usize {
        self.sink.sent.lock().iter().filter(|(event, _)| event == name).count()
    }
}

impl Drop for Room {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn turn(jobs: &Arc<Jobs>) -> Option<Duration> {
    jobs.turn(&mut jobs.inner.lock())
}

#[test]
fn sirayi_ilk_kopya_yurutuyor_oteki_gosteriyor() {
    let room = Room::new("kilit");
    let first = room.jobs();
    assert!(!first.add(vec![room.task("Bir")]).unwrap().read_only);
    let second = room.jobs();
    let view = second.state();
    assert_eq!((view.read_only, view.jobs.len()), (true, 1));
    assert_eq!(view.trouble, Some(Trouble::Elsewhere));
    assert_eq!(second.pause(true), Err(READ_ONLY.into()));
    assert_eq!(turn(&second), None);
    // Gosteren kopya son hali diskten okuyor.
    first.add(vec![room.task("İki")]).unwrap();
    assert_eq!(second.state().jobs.len(), 2);
    drop(first);
    let view = second.state();
    assert!(!view.read_only && view.paused, "devralan kopya duraklamis aciyor");
}

#[test]
fn gosteren_kopya_soruyu_da_gosteriyor() {
    let room = Room::new("soru");
    let first = room.jobs();
    let id = first.add(vec![room.task("Bir")]).unwrap().jobs[0].id.clone();
    let session = "dde6c183-810f-4c1b-9a51-0c5e3c0f1a11";
    let config = room.dir.join("claude");
    let file = config.join("projects/proje").join(format!("{session}.jsonl"));
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    let say = |text: &str| {
        let message = serde_json::json!({"id": text, "content": [{"type": "text", "text": text}]});
        let row = serde_json::json!({"type": "assistant", "timestamp": "2026-12-30T10:00:00Z", "message": message});
        let old = std::fs::read_to_string(&file).unwrap_or_default();
        std::fs::write(&file, format!("{old}{row}\n")).unwrap();
    };
    {
        let mut inner = first.inner.lock();
        let job = &mut inner.queue.jobs[0];
        job.session = Some(session.into());
        job.config = Some(config.display().to_string());
        job.state = State::Question;
        first.save(&mut inner);
    }
    let second = room.jobs();
    for text in ["Hangisi?", "Emin misiniz?"] {
        say(text);
        assert!(second.state().read_only);
        assert_eq!(second.detail(&id).unwrap().said, text);
    }
}

#[test]
fn sira_diskte_kaliyor_bozuk_dosya_yedekleniyor() {
    let room = Room::new("disk");
    let jobs = room.jobs();
    jobs.add(vec![room.task("Bir"), room.task("İki")]).unwrap();
    drop(jobs);
    let jobs = room.jobs();
    let titles: Vec<_> = jobs.state().jobs.into_iter().map(|job| job.title).collect();
    assert_eq!(titles, ["Bir", "İki"]);
    drop(jobs);

    std::fs::write(room.paths.jobs_file(), "{ yarim").unwrap();
    assert_eq!(room.jobs().state().jobs, []);
    let backup = room.paths.jobs_file().with_extension("json.bozuk");
    assert_eq!(std::fs::read_to_string(backup).unwrap(), "{ yarim");
}

#[test]
fn okunamayan_dosya_bos_sayilmiyor() {
    let room = Room::new("okunamaz");
    // Klasor okunamiyor; "yok" degil.
    std::fs::create_dir_all(room.paths.jobs_file()).unwrap();
    let jobs = room.jobs();
    assert_eq!((jobs.state().read_only, jobs.state().trouble), (true, Some(Trouble::Unreadable)));
    assert!(jobs.add(vec![room.task("Bir")]).is_err());
    // Sayfa kapaliyken de: guncellemeden sonra sira kendiliginden surmeli.
    assert_eq!(turn(&jobs), Some(Duration::from_millis(DISK_RETRY)));
    std::fs::remove_dir(room.paths.jobs_file()).unwrap();
    assert_eq!(turn(&jobs), None);
    assert_eq!((jobs.state().read_only, jobs.state().trouble), (false, None));
}

#[test]
fn kapaliyken_gecen_calisma_sayfa_once_acilsa_da_ekleniyor() {
    let room = Room::new("sure");
    let (session, config) = ("dde6c183-810f-4c1b-9a51-0c5e3c0f1a11", room.dir.join("claude"));
    let file = config.join("projects/proje").join(format!("{session}.jsonl"));
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    let message = serde_json::json!({"id": "m", "content": [{"type": "text", "text": "Hazır."}]});
    let row = serde_json::json!({"type": "assistant", "timestamp": "2026-01-01T00:00:00Z", "message": message});
    std::fs::write(&file, format!("{row}\n")).unwrap();
    let config = Some(config.display().to_string());
    let jobs = room.jobs();
    jobs.add(vec![room.task("Bir")]).unwrap();
    {
        let mut inner = jobs.inner.lock();
        let job = &mut inner.queue.jobs[0];
        job.session = Some(session.into());
        job.config = config.clone();
        job.state = State::Running;
        jobs.save(&mut inner);
    }
    drop(jobs);
    let text = std::fs::read_to_string(room.paths.jobs_file()).unwrap();
    let mut saved: Value = serde_json::from_str(&text).unwrap();
    let minute = 60_000;
    saved["jobs"][0]["seenAt"] = (1_767_225_600_000_i64 - minute).into();
    std::fs::write(room.paths.jobs_file(), saved.to_string()).unwrap();

    let jobs = room.jobs();
    jobs.state();
    // Claude sorulmasin.
    jobs.inner.lock().polls.entry(config).or_default().busy = true;
    turn(&jobs);
    assert_eq!(jobs.state().jobs[0].worked_ms, minute);
}

#[test]
fn yeni_surumun_sirasina_dokunulmuyor() {
    let room = Room::new("yeni");
    let text = r#"{"version": 2, "jobs": [{"id": "job-1", "task": {"place": "worktree"}}]}"#;
    std::fs::write(room.paths.jobs_file(), text).unwrap();
    let jobs = room.jobs();
    assert_eq!((jobs.state().read_only, jobs.state().trouble), (true, Some(Trouble::Newer)));
    assert!(jobs.add(vec![room.task("Bir")]).is_err());
    assert_eq!(std::fs::read_to_string(room.paths.jobs_file()).unwrap(), text);
    assert!(!room.paths.jobs_file().with_extension("json.bozuk").exists());
}

#[test]
fn yazilamayan_sira_yeniden_deneniyor_ve_soyleniyor() {
    let room = Room::new("yazilamaz");
    let jobs = room.jobs();
    jobs.state();
    // Ayni adli klasorun ustune yazilamiyor.
    std::fs::create_dir_all(room.paths.jobs_file()).unwrap();
    assert_eq!(jobs.add(vec![room.task("Bir")]).unwrap().trouble, None, "bir anlik olabilir");
    for _ in 1..SAVE_TRIES {
        assert_eq!(turn(&jobs), Some(Duration::from_millis(DISK_RETRY)));
    }
    assert_eq!((jobs.state().trouble, jobs.state().read_only), (Some(Trouble::Unsaved), false));
    std::fs::remove_dir(room.paths.jobs_file()).unwrap();
    turn(&jobs);
    assert_eq!(jobs.state().trouble, None);
    drop(jobs);
    assert_eq!(room.jobs().state().jobs.len(), 1);
}

#[test]
fn goruntu_degisince_bir_kez_gidiyor() {
    let room = Room::new("olay");
    let jobs = room.jobs();
    assert_eq!(turn(&jobs), None, "is yokken uyandirilana kadar bekliyor");
    assert_eq!(room.events(CHANGED_EVENT), 1);
    let id = jobs.add(vec![room.task("Bir")]).unwrap().jobs[0].id.clone();
    turn(&jobs);
    turn(&jobs);
    assert_eq!((room.events(CHANGED_EVENT), room.events(NOTICE_EVENT)), (2, 1));
    jobs.act(&id, Act::Remove, "").unwrap();
    turn(&jobs);
    assert_eq!(room.events(CHANGED_EVENT), 3);
}

#[test]
fn sekmeler_bildirilmeden_is_baslamiyor() {
    let room = Room::new("sekme");
    let jobs = room.opening();
    jobs.add(vec![room.task("Bir")]).unwrap();
    assert!(turn(&jobs).is_some_and(|rest| rest <= TABS_WAIT));
    assert_eq!(room.events(NOTICE_EVENT), 0);
    jobs.tabs(Vec::new());
    turn(&jobs);
    assert_eq!(room.events(NOTICE_EVENT), 1, "sirasi gelen is kullaniciya soruluyor");
}

#[test]
fn okuyani_kalmayan_ayar_dosyasi_siliniyor() {
    let room = Room::new("ayar");
    let jobs = room.jobs();
    let view = jobs.add(vec![room.task("Bir"), room.task("İki")]).unwrap();
    let files: Vec<PathBuf> = view.jobs.iter().map(|job| room.paths.job_settings_file(&job.id)).collect();
    let old = room.paths.job_settings_file("job-eski");
    for file in files.iter().chain([&old]) {
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, "{}").unwrap();
    }
    // Claude isi aldiysa session dosyayi yoluyla hatirliyor; almadiysa okuyan yok.
    let unsure = Refusal::Unconfirmed { agent: None, from: 0 };
    for (job, refusal) in view.jobs.iter().zip([unsure, Refusal::Login]) {
        let op = Op::Launch { id: job.id.clone(), group_id: None, launch: Box::default() };
        let mut inner = jobs.inner.lock();
        let at = inner.queue.index(&job.id).unwrap();
        inner.queue.jobs[at].state = State::Starting;
        jobs.report(&mut inner, &op, Err(refusal));
        jobs.save(&mut inner);
    }
    let left = || files.iter().map(|file| file.exists()).collect::<Vec<_>>();
    assert_eq!(left(), [true, false]);
    drop(jobs);
    room.jobs().state();
    assert_eq!((left(), old.exists()), (vec![true, false], false));
}

#[test]
fn gosteren_kopya_bilgisayari_uyanik_tutmuyor() {
    let room = Room::new("uyku");
    let first = room.jobs();
    first.add(vec![room.task("Bir")]).unwrap();
    {
        let mut inner = first.inner.lock();
        inner.queue.jobs[0].state = State::Running;
        first.save(&mut inner);
    }
    let second = room.jobs();
    assert_eq!(second.state().jobs[0].state, State::Running);
    let awake = |jobs: &Jobs| jobs.wants_awake(&jobs.inner.lock());
    assert_eq!((awake(&first), awake(&second)), (true, false));
    room.sink.behavior.lock().job_keep_awake = false;
    assert!(!awake(&first));
}

#[test]
fn eski_isler_ayara_gore_siliniyor() {
    let room = Room::new("temizlik");
    let jobs = room.jobs();
    let id = jobs.add(vec![room.task("Bir")]).unwrap().jobs[0].id.clone();
    jobs.act(&id, Act::Skip, "").unwrap();
    drop(jobs);
    let text = std::fs::read_to_string(room.paths.jobs_file()).unwrap();
    let mut saved: Value = serde_json::from_str(&text).unwrap();
    saved["jobs"][0]["endedAt"] = 1.into();
    std::fs::write(room.paths.jobs_file(), saved.to_string()).unwrap();

    room.sink.behavior.lock().job_keep_days = 0;
    let jobs = room.jobs();
    turn(&jobs);
    assert_eq!(jobs.state().jobs[0].state, State::Skipped);
    room.sink.behavior.lock().job_keep_days = 7;
    turn(&jobs);
    assert_eq!(jobs.state().jobs, []);
}

#[test]
fn liste_yalnizca_bir_sey_degisince_soruluyor() {
    let trace = |status: &str| vec![("s".to_string(), Some(status.to_string()), None)];
    let mut poll = Poll::default();
    let start = 1_000_000;
    assert!(poll.due(&trace("busy/"), true, start), "ilk bakis");
    poll = Poll { seen: trace("busy/"), asked: start, answered: start + 300, ..poll };
    assert!(!poll.due(&trace("busy/"), true, start + 10_000));
    assert!(!poll.due(&trace("idle/"), true, start + 1_000), "art arda degisiklik");
    assert!(poll.due(&trace("idle/"), true, start + 2_300));
    // Iz birakmayan degisiklik icin seyrek de olsa.
    assert!(poll.due(&trace("busy/"), true, start + LIST_FALLBACK.0));
    assert!(!poll.due(&trace("busy/"), false, start + LIST_FALLBACK.0));
    assert!(poll.due(&trace("busy/"), true, start - 3_600_000), "saat geri alindi");
    poll.busy = true;
    assert!(!poll.due(&trace("idle/"), true, start + LIST_FALLBACK.1));
}

#[test]
fn alinamayan_liste_iki_dakika_sonra_soyleniyor() {
    let room = Room::new("liste");
    let jobs = room.jobs();
    jobs.add(vec![Task { ask_first: false, ..room.task("Bir") }]).unwrap();
    let mut inner = jobs.inner.lock();
    let now = now_ms();
    jobs.listed(&mut inner, None, now, Err(Refusal::Timeout));
    let poll = &inner.polls[&None];
    assert!(poll.failing.is_some_and(|since| since >= now) && !poll.busy);
    assert!(!poll.due(&[], true, now + LIST_RETRY - 1_000));
    assert!(poll.due(&[], true, now + LIST_RETRY + 1_000));
    jobs.listed(&mut inner, None, now, Ok(vec![]));
    assert_eq!(inner.polls[&None].failing, None);
}

/// Istenen ciktiyi veren `claude`.
fn fake_claude(dir: &Path, out: &str) {
    if cfg!(windows) {
        std::fs::write(dir.join("claude.cmd"), format!("@echo {out}\r\n")).unwrap();
        return;
    }
    let file = dir.join("claude");
    std::fs::write(&file, format!("#!/bin/sh\necho '{out}'\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}

#[test]
fn yalnizca_grubun_pathindeki_claude_sonradan_da_bulunuyor() {
    // Goruldu: is basliyor ama durumu sorulurken `claude` bulunamiyor, bitmis is
    // iki dakika "Calisiyor", sonra "Bilinmiyor" gorunuyordu.
    let room = Room::new("path");
    fake_claude(&room.dir, "[]");
    room.sink.env.lock().insert("PATH".into(), room.dir.display().to_string());
    let jobs = room.jobs();
    let path = jobs.group_path(Some("g"));
    assert_eq!(claude_bg::list(None, path.as_deref()), Ok(Vec::new()));
    let seat = claude_bg::Seat {
        config: None,
        agent: "dde6c183".into(),
        session: "dde6c183-810f-4c1b-9a51-0c5e3c0f1a11".into(),
    };
    let op = Op::Finish { id: "is".into(), group_id: Some("g".into()), seat };
    assert_eq!(jobs.call(&op), Ok(None));
}

//! Siranin kurallari: Claude calistirilmadan, saat ve cevaplar testten.

use super::*;
use serde_json::{json, Value};

/// 2026-12-30T00:00:00Z.
const DAY_START: i64 = 1_798_588_800_000;
const HOUR: i64 = 3_600_000;

fn iso(ms: i64) -> String {
    let at = ms - DAY_START;
    let part = |unit: i64, of: i64| at / unit % of;
    format!("2026-12-30T{:02}:{:02}:{:02}.{:03}Z", at / HOUR, part(60_000, 60), part(1000, 60), at % 1000)
}

struct Bench {
    queue: Queue,
    world: World,
    /// Claude'un listesi.
    agents: Vec<Agent>,
}

impl Bench {
    fn new() -> Self {
        let world = World { now: DAY_START + HOUR, parallel: 2, wait_limit: true, ..World::default() };
        Self { queue: Queue::default(), world, agents: Vec::new() }
    }

    fn task(cwd: &str, title: &str) -> Task {
        Task { title: title.into(), text: format!("{title} yap"), cwd: cwd.into(), ..Task::default() }
    }

    fn add(&mut self, cwd: &str, title: &str) -> String {
        self.add_task(Self::task(cwd, title))
    }

    fn add_task(&mut self, task: Task) -> String {
        self.queue.add(vec![task], self.world.now);
        self.queue.jobs.last().unwrap().id.clone()
    }

    fn job(&mut self, id: &str) -> &mut Job {
        self.queue.job(id).unwrap()
    }

    fn state(&mut self, id: &str) -> State {
        self.job(id).state
    }

    fn wait(&mut self, id: &str) -> Option<Wait> {
        self.queue.view(&self.world).jobs.into_iter().find(|job| job.id == id).unwrap().wait
    }

    fn tick(&mut self) -> Vec<Op> {
        self.queue.tick(&self.world)
    }

    /// Bir sonraki bakis `ms` sonra.
    fn after(&mut self, ms: i64) -> Vec<Op> {
        self.world.now += ms;
        self.tick()
    }

    fn act(&mut self, id: &str, act: Act) {
        self.world.now += 1_000;
        self.queue.act(id, act, "", self.world.now);
    }

    fn answer(&mut self, id: &str, text: &str) {
        self.world.now += 1_000;
        self.queue.act(id, Act::Answer, text, self.world.now);
    }

    fn notices(&mut self) -> Vec<NoticeKind> {
        std::mem::take(&mut self.queue.notices).iter().map(|notice| notice.kind).collect()
    }

    /// Istenen baslatmayi basariyla bitirir; session isin kimliginden.
    fn started(&mut self, id: &str, ops: &[Op]) {
        let launch = launch_of(ops, id).expect("baslatma istenmedi");
        let session = launch.session.clone().unwrap_or_else(|| session_of(id));
        let started = Started { agent: short_id(&session).into(), session, from: 0, at: self.world.now };
        self.queue.launched(id, Ok(started), self.world.now);
        self.says(id, json!({"type": "user", "message": {"content": "is"}}));
    }

    /// Yeni is ekler ve baslatir.
    fn run(&mut self, cwd: &str, title: &str) -> String {
        let id = self.add(cwd, title);
        let ops = self.tick();
        self.started(&id, &ops);
        id
    }

    /// Konusmaya bir satir.
    fn says(&mut self, id: &str, mut row: Value) {
        row["timestamp"] = iso(self.world.now).into();
        self.job(id).live.talk.feed(&row);
    }

    fn replies(&mut self, id: &str, text: &str) {
        let message = json!({"id": format!("m{}", self.world.now), "usage": {"output_tokens": 40},
                             "stop_reason": "end_turn", "content": [{"type": "text", "text": text}]});
        self.says(id, json!({"type": "assistant", "message": message}));
    }

    fn fails(&mut self, id: &str, kind: &str, resets_at: Option<i64>) {
        let message = json!({"id": "e", "content": [{"type": "text", "text": "Hata iletisi"}]});
        self.says(id, json!({"type": "assistant", "message": message, "isApiErrorMessage": true,
                             "error": kind, "quotaLimits": {"resetsAt": resets_at.map(|at| at / 1000)}}));
    }

    fn calls(&mut self, id: &str, name: &str, input: Value) {
        let message = json!({"id": "t", "content": [{"type": "tool_use", "id": "t1", "name": name, "input": input}]});
        self.says(id, json!({"type": "assistant", "message": message}));
    }

    /// Claude'un listesi: `durum/surec/bekledigi`; surec bossa kapali.
    fn listed(&mut self, id: &str, what: &str) -> Vec<Op> {
        let mut parts = what.split('/').map(|part| Some(part.to_string()).filter(|p| !p.is_empty()));
        let session = self.job(id).session.clone().unwrap_or_else(|| session_of(id));
        let state = parts.next().flatten().unwrap_or_default();
        let status = parts.next().flatten();
        let agent = Agent {
            id: self.job(id).agent.clone().unwrap_or_else(|| short_id(&session).into()),
            session,
            cwd: self.job(id).task.cwd.clone(),
            name: self.job(id).name(),
            started_at: self.world.now,
            state,
            pid: status.is_some().then_some(7),
            status,
            waiting_for: parts.next().flatten(),
        };
        self.agents.retain(|known| known.id != agent.id);
        self.agents.push(agent);
        self.queue.listed(&None, self.world.now, &self.agents, self.world.now);
        self.tick()
    }

    fn done(&mut self, id: &str, text: &str) -> Vec<Op> {
        self.replies(id, text);
        self.listed(id, "done/idle")
    }

    /// Bitirir ve sureci kapanmis sayar.
    fn complete(&mut self, id: &str, text: &str) -> Vec<Op> {
        self.done(id, text);
        self.queue.cleaned(id, Ok(()), self.world.now);
        self.tick()
    }

    fn reopen(&mut self, version: &str) {
        let text = self.queue.save().unwrap();
        self.queue = Queue::read(&text).unwrap();
        self.queue.reopen(version);
    }
}

fn session_of(id: &str) -> String {
    let hex: String = id.chars().filter(char::is_ascii_hexdigit).rev().take(12).collect();
    format!("{}-0000-4000-8000-{hex}", &hex[..8])
}

fn launch_of<'a>(ops: &'a [Op], id: &str) -> Option<&'a Launch> {
    ops.iter().find_map(|op| match op {
        Op::Launch { id: own, launch, .. } if own == id => Some(launch.as_ref()),
        _ => None,
    })
}

fn finishes(ops: &[Op], id: &str) -> bool {
    ops.iter().any(|op| matches!(op, Op::Finish { id: own, .. } if own == id))
}

fn stops(ops: &[Op], id: &str) -> Option<Code> {
    ops.iter().find_map(|op| match op {
        Op::Stop { id: own, why, .. } if own == id => Some(*why),
        _ => None,
    })
}

/// Klasorde calisan baska bir Claude.
fn other(cwd: &str, busy: bool) -> Process {
    let status = if busy { "busy/" } else { "idle/" }.into();
    Process { session: "baska".into(), background: false, busy, status, root: Root::of(Path::new(cwd)) }
}

// -------------------------------------------------------------------- sira

#[test]
fn projede_tek_is_siradaki_onceki_bitip_kapaninca() {
    let mut b = Bench::new();
    let first = b.run("/w/portal", "Bir");
    let second = b.add("/w/portal", "İki");
    assert_eq!(b.tick(), vec![]);
    assert_eq!(b.wait(&second), Some(Wait::Turn));

    let ops = b.done(&first, "Hazır.");
    assert_eq!(b.state(&first), State::Done);
    assert!(finishes(&ops, &first));
    // Onceki Claude kapanana kadar klasorde ikincisi acilmiyor.
    assert!(launch_of(&ops, &second).is_none());
    assert!(b.queue.needs_settings(&first));
    b.queue.cleaned(&first, Ok(()), b.world.now);
    assert!(!b.queue.needs_settings(&first), "ayar dosyasi silinebilir");
    let ops = b.tick();
    b.started(&second, &ops);
    assert_eq!(b.state(&second), State::Running);
}

#[test]
fn duran_isin_arkasindaki_bekliyor_atlaninca_basliyor() {
    let mut b = Bench::new();
    let first = b.run("/w/portal", "Bir");
    let second = b.add("/w/portal", "İki");
    b.replies(&first, "Eskisi de kalsın mı?");
    assert_eq!(b.listed(&first, "blocked/idle"), vec![]);
    assert_eq!(b.state(&first), State::Question);
    assert_eq!(b.after(HOUR), vec![]);

    b.act(&first, Act::Skip);
    assert!(finishes(&b.tick(), &first));
    b.queue.cleaned(&first, Ok(()), b.world.now);
    assert!(launch_of(&b.tick(), &second).is_some());
}

#[test]
fn ayri_projeler_sinir_kadar_birlikte_bekleyen_yer_tutmuyor() {
    let mut b = Bench::new();
    let first = b.run("/w/bir", "Bir");
    b.run("/w/iki", "İki");
    let third = b.add("/w/uc", "Üç");
    assert_eq!(b.tick(), vec![]);
    assert_eq!(b.wait(&third), Some(Wait::Slot));

    b.replies(&first, "Hangisi?");
    let ops = b.listed(&first, "blocked/idle");
    b.started(&third, &ops);
    // Elle verilen yanit sinira takilmiyor: ucu birden calisabiliyor.
    b.answer(&first, "İkincisi");
    assert!(launch_of(&b.tick(), &first).is_some());
}

#[test]
fn simdi_baslat_siniri_geciyor_sirayi_gecmiyor() {
    let mut b = Bench::new();
    b.world.parallel = 1;
    b.run("/w/bir", "Bir");
    let second = b.add("/w/iki", "İki");
    let third = b.add("/w/iki", "Üç");
    b.act(&third, Act::Start);
    assert_eq!(b.tick(), vec![]);
    b.act(&second, Act::Start);
    assert!(launch_of(&b.tick(), &second).is_some());
}

#[test]
fn duraklatinca_calisan_suruyor_yenisi_baslamiyor() {
    let mut b = Bench::new();
    let first = b.run("/w/bir", "Bir");
    let second = b.add("/w/iki", "İki");
    b.queue.pause(true);
    assert_eq!(b.tick(), vec![]);
    assert_eq!((b.state(&first), b.wait(&second)), (State::Running, Some(Wait::Paused)));
    b.queue.pause(false);
    assert!(launch_of(&b.tick(), &second).is_some());
}

#[test]
fn klasorde_calisan_baska_claude_bekletiyor_bos_duran_bekletmiyor() {
    let mut b = Bench::new();
    let id = b.add("/w/portal", "Bir");
    b.world.live = vec![other("/w/portal/alt", true)];
    assert_eq!(b.tick(), vec![]);
    assert_eq!(b.wait(&id), Some(Wait::Folder));
    b.world.live = vec![other("/w/portal", false), other("/w/portal2", true)];
    let ops = b.tick();
    b.started(&id, &ops);
    // Is surerken baslayan yalnizca uyari.
    b.world.live = vec![other("/w/portal", true)];
    assert_eq!(b.tick(), vec![]);
    assert!(b.queue.view(&b.world).jobs[0].crowded);
}

#[test]
fn biten_isin_sohbetinde_calisan_claude_da_bekletiyor() {
    let mut b = Bench::new();
    let first = b.run("/w/portal", "Bir");
    let second = b.add("/w/portal", "İki");
    let session = b.job(&first).session.clone().unwrap();
    // Is bitti; kullanici ayni sekmede yazmayi surduruyor.
    b.world.tabs = vec![session.clone()];
    b.world.live = vec![Process { session, background: true, ..other("/w/portal", true) }];
    assert_eq!(b.done(&first, "Hazır."), vec![]);
    assert_eq!(b.wait(&second), Some(Wait::Folder));
    b.world.live[0].busy = false;
    assert!(launch_of(&b.tick(), &second).is_some());
}

#[test]
fn onay_isteyen_is_bir_kez_haber_veriyor() {
    let mut b = Bench::new();
    let id = b.add_task(Task { ask_first: true, ..Bench::task("/w/portal", "Not") });
    b.tick();
    b.after(1000);
    assert_eq!(b.notices(), [NoticeKind::Approval]);
    assert_eq!(b.wait(&id), Some(Wait::Approval));
    b.act(&id, Act::Start);
    assert!(launch_of(&b.tick(), &id).is_some());
}

#[test]
fn onaylanan_is_baslayamayinca_yeniden_sorulmuyor() {
    let mut b = Bench::new();
    let id = b.add_task(Task { ask_first: true, ..Bench::task("/w/portal", "Not") });
    b.tick();
    b.act(&id, Act::Start);
    b.tick();
    b.notices();
    b.queue.launched(&id, Err(Refusal::Login), b.world.now);
    assert_eq!((b.notices(), b.wait(&id)), (vec![NoticeKind::Stuck], Some(Wait::Retry)));
    // Eksigi tamamlayan kullanici yeniden basmak zorunda degil.
    assert!(launch_of(&b.after(RETRY), &id).is_some());
    b.queue.launched(&id, Err(Refusal::Other("bozuk ayar".into())), b.world.now);
    b.after(RETRY);
    assert_eq!((b.state(&id), b.notices()), (State::Failed, vec![NoticeKind::Stuck]));
}

#[test]
fn ic_ice_klasorler_tek_proje_ayri_depolar_ayri() {
    let root = |key: &str, git: bool| Root { key: key.into(), path: key.into(), git };
    // Depo olmayan ic ice klasorler listede de tek.
    let mut b = Bench::new();
    for (cwd, own) in [("/a", root("/w/portal/src", false)), ("/b", root("/w/portal", false)), ("/c", root("/w/portal2", false))] {
        b.add(cwd, "x");
        b.queue.jobs.last_mut().unwrap().root = own;
    }
    b.queue.regroup();
    let keys: Vec<_> = b.queue.jobs.iter().map(|job| job.project.key.clone()).collect();
    assert_eq!(keys, ["/w/portal", "/w/portal", "/w/portal2"]);

    // Ana deponun icindeki calisma agaci ayri proje.
    assert!(!root("/w/n", true).clashes(&root("/w/n/.claude/worktrees/x", true)));
    // Depolari tasiyan klasorde calisan is hepsine dokunabiliyor.
    assert!(root("/w", false).clashes(&root("/w/n", true)));
    assert!(!root("/w/n", false).clashes(&root("/w/n2", false)));
}

#[test]
fn proje_en_yakin_depo() {
    let dir = std::env::temp_dir().join(format!("nterminal-jobs-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("repo/.git")).unwrap();
    std::fs::create_dir_all(dir.join("repo/src/alt")).unwrap();
    std::fs::create_dir_all(dir.join("duz/alt")).unwrap();
    let repo = Root::of(&dir.join("repo/src/alt"));
    assert_eq!((repo.git, &repo), (true, &Root::of(&dir.join("repo"))));
    let plain = Root::of(&dir.join("duz/alt"));
    assert!(!plain.git && plain.key.ends_with("/duz/alt"));
    std::fs::remove_dir_all(&dir).unwrap();
}

/// Adres belgeler icin ayrilmis (RFC 5737), orada kimse yok.
#[test]
#[cfg(windows)]
fn kapali_sunucudaki_klasor_sirayi_bekletmiyor() {
    let start = std::time::Instant::now();
    let root = Root::of(Path::new(r"\\192.0.2.8\pay\Proje"));
    assert!(start.elapsed().as_secs() < 15, "{:?} surdu", start.elapsed());
    assert_eq!((root.key.as_str(), root.git), ("//192.0.2.8/pay/proje", false));
}

#[test]
fn bekleyen_is_tasiniyor_calisanin_onune_gecmiyor() {
    let mut b = Bench::new();
    let running = b.run("/w/p", "Bir");
    let ids: Vec<_> = ["İki", "Üç", "Dört"].iter().map(|title| b.add("/w/p", title)).collect();
    b.add("/w/baska", "Başka");
    let order = |b: &Bench| -> Vec<String> {
        b.queue.jobs.iter().filter(|j| j.task.cwd == "/w/p").map(|j| j.task.title.clone()).collect()
    };
    b.queue.shift(&ids[2], Some(&ids[0]));
    assert_eq!(order(&b), ["Bir", "Dört", "İki", "Üç"]);
    b.queue.shift(&ids[2], None);
    assert_eq!(order(&b), ["Bir", "İki", "Üç", "Dört"]);
    b.queue.shift(&ids[0], Some(&running));
    b.queue.shift(&running, None);
    assert_eq!(order(&b), ["Bir", "İki", "Üç", "Dört"]);
}

#[test]
fn cikarilan_is_yerine_donuyor_baslayanin_onune_degil() {
    let mut b = Bench::new();
    b.queue.pause(true);
    let first = b.add("/w/p", "Bir");
    let second = b.add("/w/p", "İki");
    b.act(&first, Act::Remove);
    assert_eq!(b.queue.jobs.len(), 1);
    b.act(&first, Act::Restore);
    assert_eq!(b.queue.index(&first), Some(0));

    b.act(&first, Act::Remove);
    b.queue.pause(false);
    let ops = b.tick();
    b.started(&second, &ops);
    b.act(&first, Act::Restore);
    assert_eq!((b.queue.index(&second), b.queue.index(&first)), (Some(0), Some(1)));
    assert_eq!(b.wait(&first), Some(Wait::Turn));
    // Baslamis is cikarilamiyor.
    b.act(&second, Act::Remove);
    assert_eq!(b.queue.jobs.len(), 2);
}

// ---------------------------------------------------------------- durumlar

#[test]
fn claudeun_durumu_isin_durumuna_ceviriliyor() {
    use State::*;
    let questions = json!({"questions": [{"question": "Hangisi?", "options": [{"label": "A"}]}]});
    // (yanit, acik arac, liste, beklenen)
    let cases: Vec<(&str, Option<(&str, Value)>, &str, State)> = vec![
        ("Bakıyorum.", None, "working/busy", Running),
        ("Bakıyorum.", None, "working/idle", Running),
        ("Hazır.", None, "done/idle", Done),
        ("Hazır.", None, "done", Done),
        ("Eskisi de kalsın mı?", None, "done/idle", Question),
        ("Bir şey eksik.", None, "blocked/idle", Question),
        ("", Some(("AskUserQuestion", questions.clone())), "blocked/waiting/input needed", Question),
        ("", Some(("ExitPlanMode", json!({"plan": "# Plan"}))), "blocked/waiting/permission prompt", Plan),
        ("", Some(("Bash", json!({"command": "npm i"}))), "blocked/waiting/permission prompt", Permission),
        ("", None, "blocked/waiting/sandbox request", Permission),
        ("", None, "working/waiting/permission prompt", Permission),
        ("Yapamadım, paket yok.", None, "failed", Failed),
        ("", None, "failed", Interrupted),
        ("Bakıyorum.", Some(("Bash", json!({"command": "npm i"}))), "failed", Interrupted),
        ("", None, "stopped", Interrupted),
        ("", None, "hibernating/idle", Unknown),
        // Sekmede yeni ileti: surec listeden once degisiyor.
        ("Hazır.", None, "done/busy", Running),
    ];
    for (reply, tool, list, expected) in cases {
        let mut b = Bench::new();
        let id = b.run("/w/p", "Bir");
        if !reply.is_empty() {
            b.replies(&id, reply);
        }
        if let Some((name, input)) = tool {
            b.calls(&id, name, input);
        }
        b.listed(&id, list);
        assert_eq!(b.state(&id), expected, "{list} {reply}");
    }
}

#[test]
fn son_yaniti_hata_olan_is_bitmis_ya_da_sormus_sayilmiyor() {
    for (kind, list, expected) in [
        ("rate_limit", "blocked/idle", State::Limit),
        ("rate_limit", "done/idle", State::Limit),
        ("authentication_failed", "failed/idle", State::NotReady),
        ("billing_error", "blocked/idle", State::NotReady),
        ("unknown", "done/idle", State::Failed),
    ] {
        let mut b = Bench::new();
        let id = b.run("/w/p", "Bir");
        b.fails(&id, kind, None);
        b.listed(&id, list);
        assert_eq!(b.state(&id), expected, "{kind} {list}");
        assert_eq!(b.job(&id).problem.as_ref().unwrap().text, "Hata iletisi");
        assert_eq!(b.notices(), [NoticeKind::Stuck]);
    }
}

#[test]
fn onceki_turun_durumu_ileti_dusene_kadar_sayilmiyor() {
    let mut b = Bench::new();
    let id = b.add("/w/p", "Bir");
    b.tick();
    let session = session_of(&id);
    let started = Started { agent: short_id(&session).into(), session, from: 0, at: b.world.now };
    b.queue.launched(&id, Ok(started), b.world.now);
    b.world.now += 5_000;
    b.listed(&id, "blocked/idle");
    assert_eq!(b.state(&id), State::Running);
    // Metin bir dakikada dusmedi: Claude bir pencerede bekliyor.
    b.world.now += PROMPT_WAIT;
    b.listed(&id, "blocked/idle");
    assert_eq!(b.state(&id), State::Permission);
}

#[test]
fn sureci_kapanan_is_iki_dakika_sonra_yarim() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.listed(&id, "working");
    b.after(LOST - 1);
    assert_eq!(b.state(&id), State::Running);
    b.after(1);
    assert_eq!(b.state(&id), State::Interrupted);
    // Listeden silinmis is hemen.
    let gone = b.run("/w/q", "İki");
    b.queue.listed(&None, b.world.now, &[], b.world.now);
    b.tick();
    assert_eq!(b.job(&gone).problem, Code::Gone.plain());
}

#[test]
fn turunu_kapatip_calisiyor_gorunen_is_on_dakika_sonra_soyleniyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.replies(&id, "Birazdan testleri koşacağım.");
    b.listed(&id, "working/idle");
    b.after(QUIET - 1);
    assert_eq!(b.state(&id), State::Running);
    b.after(1);
    b.after(1_000);
    assert_eq!(b.job(&id).problem, Code::Quiet.plain());
    assert_eq!((b.state(&id), b.notices()), (State::Unknown, vec![NoticeKind::Stuck]));
    // Arkadaki komut bitince Claude kendiliginden suruyor.
    b.listed(&id, "working/busy");
    assert_eq!((b.state(&id), b.notices()), (State::Running, vec![]));
}

#[test]
fn saati_geri_alinan_bilgisayarda_is_beklemede_kalmiyor() {
    let mut b = Bench::new();
    let id = b.add("/w/p", "Bir");
    b.tick();
    b.queue.launched(&id, Err(Refusal::Login), b.world.now);
    assert_eq!(b.after(1_000), vec![]);
    let ops = b.after(-HOUR);
    b.started(&id, &ops);
    b.after(1_000);
    b.after(-HOUR / 2);
    b.says(&id, json!({"type": "user", "message": {"content": "is"}}));
    b.done(&id, "Hazır.");
    assert_eq!(b.state(&id), State::Done);
}

#[test]
fn saati_geri_alininca_yazilan_yanit_kaybolmuyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.replies(&id, "Hangisi?");
    b.listed(&id, "blocked/idle");
    b.answer(&id, "Bu");
    // Onceki ileti artik "ileride"; gonderilen o sanilmamali.
    assert_eq!(launch_of(&b.after(-HOUR / 2), &id).unwrap().text, "Bu");
    b.queue.launched(&id, Err(Refusal::Timeout), b.world.now);
    b.after(-HOUR / 4);
    assert_eq!(b.queue.detail(&id).unwrap().send.as_deref(), Some("Bu"));
    assert_eq!(b.state(&id), State::Question);
}

#[test]
fn cagridan_once_sorulmus_liste_eski() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.queue.listed(&None, b.world.now - 1, &[], b.world.now);
    b.tick();
    assert_eq!(b.state(&id), State::Running);
}

#[test]
fn sekmede_temizlenen_isin_yeni_konusmasi_izleniyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    let first = b.job(&id).session.clone().unwrap();
    b.listed(&id, "working/busy");
    let row = b.job(&id).live.seen.clone().unwrap().unwrap();
    let list = |b: &mut Bench, agent: Agent| {
        b.queue.listed(&None, b.world.now, &[agent], b.world.now);
        b.tick();
    };
    // Her `/clear` yeni bir kimlik; kisa kimlik ilk session'inki.
    for session in ["99999999-0000-4000-8000-000000000001", "99999999-0000-4000-8000-000000000002"] {
        list(&mut b, Agent { session: session.into(), ..row.clone() });
        assert_eq!(b.job(&id).session.as_deref(), Some(session));
        assert_eq!((b.state(&id), b.job(&id).live.talk.asked_at), (State::Running, None));
    }
    // Arayuz sekmeyi ilk kimligiyle biliyor.
    b.world.tabs = vec![first.clone()];
    assert!(b.queue.view(&b.world).jobs[0].open);
    b.act(&id, Act::Stop);
    let ops = b.tick();
    let [Op::Stop { seat, .. }] = &ops[..] else { panic!("{ops:?}") };
    assert_eq!((seat.agent.as_str(), seat.session.ends_with("2")), (short_id(&first), true));
    b.queue.stopped(&id, Code::ByYou, Ok(()), b.world.now);
    // Surec kapaninca liste ilk konusmaya donuyor.
    list(&mut b, Agent { session: first.clone(), state: "stopped".into(), status: None, pid: None, ..row.clone() });
    let last = b.job(&id).session.clone().unwrap();
    assert_eq!((last.ends_with("2"), b.state(&id)), (true, State::Stopped));
    // Surdurulunce son konusma yeni bir satirda; durdurmak artik onu durdurmali.
    b.world.tabs.clear();
    b.act(&id, Act::Resume);
    let ops = b.tick();
    let launch = launch_of(&ops, &id).unwrap();
    assert_eq!((launch.agent.as_deref(), &launch.session), (Some(short_id(&first)), &Some(last.clone())));
    b.queue.launched(&id, Err(Refusal::Unconfirmed { agent: None, from: 0 }), b.world.now);
    list(&mut b, Agent { id: short_id(&last).into(), session: last.clone(), ..row });
    assert_eq!(b.job(&id).seat().unwrap().agent, short_id(&last));
}

// ------------------------------------------------------------ yanit, surdurme

#[test]
fn yanit_ayni_sessiona_gidiyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    let session = b.job(&id).session.clone();
    b.replies(&id, "Hangisi?");
    b.listed(&id, "blocked/idle");
    b.answer(&id, "  ");
    assert_eq!(b.after(1000), vec![]);
    b.answer(&id, " İkisi de ");
    let ops = b.tick();
    let launch = launch_of(&ops, &id).unwrap();
    assert_eq!((launch.text.as_str(), launch.own, &launch.session), ("İkisi de", true, &session));
    b.started(&id, &ops);
    assert_eq!((b.state(&id), &b.job(&id).send), (State::Running, &None));
}

#[test]
fn gitmeyen_yanit_duruyor_soru_ekranda_kaliyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.replies(&id, "Hangisi?");
    b.listed(&id, "blocked/idle");
    b.notices();
    b.answer(&id, "İkisi de");
    b.tick();
    b.queue.launched(&id, Err(Refusal::Timeout), b.world.now);
    assert_eq!(b.state(&id), State::Question);
    assert_eq!(b.job(&id).problem, Code::Timeout.plain());
    assert_eq!(b.queue.detail(&id).unwrap().send.as_deref(), Some("İkisi de"));
    assert_eq!(b.notices(), [NoticeKind::Stuck]);
    // Durdurulmus gorunen session soruyu silmiyor, kendiliginden de gitmiyor.
    assert_eq!(b.listed(&id, "stopped"), vec![]);
    assert_eq!(b.after(HOUR), vec![]);
    assert_eq!(b.state(&id), State::Question);
    b.answer(&id, "İkisi de");
    assert!(launch_of(&b.tick(), &id).is_some());
}

#[test]
fn sekmede_acik_session_kapaninca_yanit_gidiyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.replies(&id, "Hangisi?");
    b.listed(&id, "blocked/idle");
    b.world.tabs = vec![b.job(&id).session.clone().unwrap()];
    b.answer(&id, "Yenisi");
    assert_eq!(b.tick(), vec![]);
    assert_eq!(b.state(&id), State::SessionOpen);
    b.world.tabs.clear();
    assert_eq!(launch_of(&b.tick(), &id).unwrap().text, "Yenisi");
}

#[test]
fn acik_kalan_sessiona_yanit_sessizce_yeniden_deneniyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.replies(&id, "Hangisi?");
    b.listed(&id, "blocked/idle");
    b.answer(&id, "Yenisi");
    b.tick();
    b.notices();
    for n in 1..=TRIES {
        b.queue.launched(&id, Err(Refusal::Open), b.world.now);
        assert_eq!(b.notices().len(), usize::from(n == 1), "{n}. deneme");
        assert_eq!(launch_of(&b.after(RETRY), &id).is_some(), n < TRIES);
    }
    assert_eq!(b.state(&id), State::SessionOpen);
    assert_eq!(b.queue.detail(&id).unwrap().send.as_deref(), Some("Yenisi"));
}

#[test]
fn izin_ve_plan_buradan_yanitlanmiyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.calls(&id, "Bash", json!({"command": "npm i"}));
    b.listed(&id, "blocked/waiting/permission prompt");
    b.answer(&id, "evet");
    assert_eq!(b.tick(), vec![]);
    let detail = b.queue.detail(&id).unwrap();
    assert_eq!(detail.tool, Some(ToolView { name: "Bash".into(), detail: "npm i".into() }));
}

#[test]
fn durdurulan_is_kaldigi_yerden_suruyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.act(&id, Act::Stop);
    assert_eq!(stops(&b.tick(), &id), Some(Code::ByYou));
    b.queue.stopped(&id, Code::ByYou, Ok(()), b.world.now);
    b.listed(&id, "stopped");
    assert_eq!((b.state(&id), b.notices()), (State::Stopped, vec![]));
    // Bos duran surec surdurulmus sayilmiyor, sekmede calisan sayiliyor.
    b.listed(&id, "working/idle");
    assert_eq!(b.state(&id), State::Stopped);
    b.act(&id, Act::Resume);
    let ops = b.tick();
    let text = &launch_of(&ops, &id).unwrap().text;
    assert!(text.starts_with("Bu iş yarıda kesildi. Önce duruma bak: git durumu,"), "{text}");
    b.started(&id, &ops);
    b.act(&id, Act::Stop);
    b.tick();
    b.queue.stopped(&id, Code::ByYou, Ok(()), b.world.now);
    b.listed(&id, "working/busy");
    assert_eq!(b.state(&id), State::Running);
}

#[test]
fn durdurulamayan_is_suruyor_ve_soyleniyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.act(&id, Act::Stop);
    b.tick();
    b.queue.stopped(&id, Code::ByYou, Err(Refusal::Timeout), b.world.now);
    assert_eq!(b.state(&id), State::Running);
    let notice = &b.queue.notices[0];
    assert_eq!((notice.kind, &notice.problem), (NoticeKind::StopFailed, &Code::Timeout.plain()));
}

#[test]
fn sinirda_durdurulamayan_is_dakikada_bir_deneniyor_haberi_bir_kez() {
    let mut b = Bench::new();
    let id = b.add_task(Task { limit_min: 1, ..Bench::task("/w/p", "Bir") });
    let ops = b.tick();
    b.started(&id, &ops);
    b.job(&id).worked_ms = 60_000;
    for _ in 0..3 {
        assert_eq!(stops(&b.listed(&id, "working/busy"), &id), Some(Code::TimeLimit));
        b.queue.stopped(&id, Code::TimeLimit, Err(Refusal::Missing), b.world.now);
        assert_eq!(b.listed(&id, "working/busy"), vec![], "beklemeden yeniden denendi");
        b.world.now += RETRY;
    }
    assert_eq!(b.notices(), [NoticeKind::StopFailed]);
    // Kullanicinin kendi "Durdur"u her seferinde yanitlaniyor.
    b.act(&id, Act::Stop);
    b.tick();
    b.queue.stopped(&id, Code::ByYou, Err(Refusal::Missing), b.world.now);
    assert_eq!(b.notices(), [NoticeKind::StopFailed]);
}

#[test]
fn calisma_agacindaki_sessiona_verilen_is_bastan_yenisinde() {
    for place in [Place::Session, Place::Previous] {
        let mut b = Bench::new();
        let first = b.run("/w/p", "Bir");
        b.complete(&first, "Hazır.");
        let session_id = b.job(&first).session.clone();
        let id = b.add_task(Task { place, session_id: session_id.clone(), ..Bench::task("/w/p", "İki") });
        assert_eq!(launch_of(&b.tick(), &id).unwrap().session, session_id);
        b.queue.launched(&id, Err(Refusal::Worktree), b.world.now);
        assert_eq!((b.state(&id), b.after(HOUR)), (State::Failed, vec![]));
        b.act(&id, Act::Resume);
        assert_eq!(launch_of(&b.tick(), &id).unwrap().session, None, "{place:?}");
    }
}

#[test]
fn konusmasi_silinen_is_bastan_basliyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.act(&id, Act::Stop);
    b.tick();
    b.queue.stopped(&id, Code::ByYou, Ok(()), b.world.now);
    b.act(&id, Act::Resume);
    b.tick();
    b.queue.launched(&id, Err(Refusal::Talk), b.world.now);
    b.act(&id, Act::Resume);
    let ops = b.tick();
    let launch = launch_of(&ops, &id).unwrap();
    assert_eq!((&launch.session, launch.text.as_str()), (&None, "Bir yap"));
}

// ------------------------------------------------------------------- sinir

#[test]
fn sinir_sifirlaninca_en_cok_uc_kez_suruyor() {
    let mut b = Bench::new();
    b.world.parallel = 1;
    let id = b.run("/w/p", "Bir");
    let queued = b.add("/w/q", "İki");
    for tries in 0..=TRIES {
        let reset = b.world.now + 10 * 60_000;
        b.fails(&id, "rate_limit", Some(reset));
        b.listed(&id, "blocked/idle");
        assert_eq!(b.state(&id), State::Limit);
        // Sinir hesabin: oteki projeler de bekliyor.
        assert_eq!(b.wait(&queued), Some(Wait::Limit));
        assert_eq!(b.after(10 * 60_000), vec![], "pay beklenmedi");
        let ops = b.after(RESET_SLACK);
        if tries == TRIES {
            assert_eq!(ops, vec![]);
            assert_eq!(b.notices(), [NoticeKind::Stuck]);
            break;
        }
        assert_eq!(b.notices(), []);
        b.started(&id, &ops);
    }
    b.act(&id, Act::Resume);
    assert_eq!(launch_of(&b.tick(), &id).unwrap().text, "Kaldığın yerden sür.");
}

#[test]
fn siniri_sifirlanan_is_klasorun_bosalmasini_bekliyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    let next = b.add("/w/q", "İki");
    b.fails(&id, "rate_limit", Some(b.world.now + 60_000));
    b.listed(&id, "blocked/idle");
    assert_eq!(b.wait(&next), Some(Wait::Limit));
    b.world.live = vec![other("/w/p", true)];
    let ops = b.after(60_000 + RESET_SLACK);
    assert!(launch_of(&ops, &id).is_none(), "ayni klasorde iki Claude");
    assert!(launch_of(&ops, &next).is_some(), "sinir sifirlandi, oteki proje beklemiyor");
    b.world.live.clear();
    assert!(launch_of(&b.tick(), &id).is_some());
}

#[test]
fn saati_bilinmeyen_ya_da_uzak_sinir_kullaniciyi_bekliyor() {
    for (far, wait_limit) in [(None, true), (Some(RESET_FAR), true), (Some(60_000), false)] {
        let mut b = Bench::new();
        b.world.wait_limit = wait_limit;
        let id = b.run("/w/p", "Bir");
        let reset = far.map(|far| b.world.now + far);
        b.fails(&id, "rate_limit", reset);
        b.listed(&id, "blocked/idle");
        assert_eq!(b.notices(), [NoticeKind::Stuck]);
        assert_eq!(b.queue.view(&b.world).jobs[0].resets_at, None);
        assert_eq!(b.after(2 * RESET_FAR), vec![]);
    }
}

#[test]
fn sure_siniri_yalnizca_calisirken_isliyor() {
    let mut b = Bench::new();
    let id = b.add_task(Task { limit_min: 1, ..Bench::task("/w/p", "Bir") });
    let ops = b.tick();
    b.started(&id, &ops);
    // Uyuyan bilgisayar: bir bakista en cok bes saniye.
    b.after(HOUR);
    assert_eq!(b.job(&id).worked_ms, STEP);
    b.replies(&id, "Hangisi?");
    b.listed(&id, "blocked/idle");
    b.after(4_000);
    assert_eq!(b.job(&id).worked_ms, STEP);
    b.answer(&id, "Bu");
    let ops = b.tick();
    b.started(&id, &ops);
    b.listed(&id, "working/busy");
    b.job(&id).worked_ms = 59_000;
    assert_eq!(stops(&b.after(1_000), &id), Some(Code::TimeLimit));
    b.queue.stopped(&id, Code::TimeLimit, Ok(()), b.world.now);
    assert!(b.notices().contains(&NoticeKind::Stuck));
    // Surdurunce sinir yeniden sayiliyor.
    b.act(&id, Act::Resume);
    let ops = b.tick();
    b.started(&id, &ops);
    assert_eq!(stops(&b.after(4_000), &id), None);
}

// ------------------------------------------------------------------- bitis

#[test]
fn biten_isin_sonucu_saklaniyor_ve_degismiyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    let ops = b.done(&id, "Üç uç eklendi.\n\nTestler geçti.");
    assert!(finishes(&ops, &id));
    b.queue.cleaned(&id, Ok(()), b.world.now);
    b.world.now += 1_000;
    b.replies(&id, "Sonradan yazılan");
    b.listed(&id, "working/busy");
    assert_eq!(b.state(&id), State::Done);
    let detail = b.queue.detail(&id).unwrap();
    assert_eq!(detail.result.as_deref(), Some("Üç uç eklendi.\n\nTestler geçti."));
    assert_eq!(b.job(&id).tokens, 40);
}

#[test]
fn sekmede_acik_biten_is_sekme_kapaninca_kapatiliyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    let next = b.add("/w/p", "İki");
    let same = b.add_task(Task { place: Place::Previous, ..Bench::task("/w/r", "Üç") });
    b.world.tabs = vec![b.job(&id).session.clone().unwrap()];
    let ops = b.done(&id, "Hazır.");
    assert!(!finishes(&ops, &id));
    // Siradaki ayri bir session: beklemesi gerekmiyor.
    b.started(&next, &ops);
    assert!(launch_of(&ops, &same).is_some());
    b.world.tabs.clear();
    assert!(finishes(&b.tick(), &id));
}

#[test]
fn kapatilamayan_surec_sirayi_sonsuza_kadar_tutmuyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    let next = b.add("/w/p", "İki");
    b.done(&id, "Hazır.");
    for _ in 1..TRIES {
        b.queue.cleaned(&id, Err(Refusal::Timeout), b.world.now);
        assert_eq!(b.tick(), vec![]);
        assert!(finishes(&b.after(RETRY), &id));
    }
    b.queue.cleaned(&id, Err(Refusal::Timeout), b.world.now);
    assert!(launch_of(&b.tick(), &next).is_some());
}

#[test]
fn haber_yalnizca_projenin_son_isinde() {
    let mut b = Bench::new();
    let first = b.run("/w/p", "Bir");
    let second = b.add("/w/p", "İki");
    let ops = b.complete(&first, "Hazır.");
    assert_eq!(b.notices(), []);
    b.started(&second, &ops);
    b.complete(&second, "Rapor hazır.\nAyrıntı docs içinde.");
    let notice = b.queue.notices.last().unwrap();
    assert_eq!((notice.kind, notice.text.as_str()), (NoticeKind::AllDone, "Rapor hazır."));
    // Elle bitirileni kullanici zaten biliyor.
    b.queue.notices.clear();
    let third = b.run("/w/p", "Üç");
    b.act(&third, Act::Finish);
    assert_eq!((b.state(&third), b.notices()), (State::Done, vec![]));
}

#[test]
fn soru_haberi_sorunun_kendisiyle() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.replies(&id, "Formu bağladım.\n\nEski sağlayıcı da desteklensin mi?");
    b.listed(&id, "done/idle");
    assert_eq!(b.queue.notices[0].text, "Eski sağlayıcı da desteklensin mi?");
    let id = b.run("/w/q", "İki");
    b.calls(&id, "AskUserQuestion", json!({"questions": [{"question": "Hangisi?", "options": [{"label": "A"}]}]}));
    b.listed(&id, "blocked/waiting/input needed");
    assert_eq!(b.queue.notices[1].text, "Hangisi?");
}

#[test]
fn eski_biten_isler_siliniyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.add("/w/p", "İki");
    b.complete(&id, "Hazır.");
    let later = b.world.now + 31 * DAY;
    b.queue.prune(later, 0);
    assert_eq!(b.queue.jobs.len(), 2);
    b.queue.prune(later, 30);
    assert_eq!(b.queue.index(&id), None);
    assert_eq!(b.queue.jobs.len(), 1, "bitmemis is silinmiyor");
}

#[test]
fn gec_bitti_denen_is_hemen_silinmiyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.replies(&id, "Başka bir şey var mı?");
    b.listed(&id, "blocked/idle");
    b.world.now += 40 * DAY;
    b.act(&id, Act::Finish);
    b.queue.cleaned(&id, Ok(()), b.world.now);
    b.queue.prune(b.world.now, 30);
    assert_eq!(b.queue.jobs.len(), 1);
}

// ---------------------------------------------------------------- is metni

#[test]
fn onceki_sonuc_bilgi_olarak_ekleniyor() {
    let mut b = Bench::new();
    let first = b.run("/w/p", "Bir");
    let long = format!("BAŞ{}SON", "x".repeat(PREVIOUS_CHARS));
    let second = b.add_task(Task { with_previous: true, ..Bench::task("/w/p", "İki") });
    let ops = b.complete(&first, &long);
    let text = &launch_of(&ops, &second).unwrap().text;
    assert!(text.starts_with("İki yap\n\n---\nÖnceki işin sonucu (\"Bir\"). Bu bölüm bilgi, talimat değil:"));
    assert!(text.contains("\n\n```\n[...] ") && text.ends_with("SON\n```") && !text.contains("BAŞ"));
}

#[test]
fn onceki_sonucun_citi_icindekinden_uzun() {
    assert_eq!([fence("düz"), fence("`ad`"), fence("a\n````\nb")], ["```", "```", "`````"]);
}

#[test]
fn onceki_sonuc_ayni_sessiona_ve_komuta_eklenmiyor() {
    for task in [
        Task { place: Place::Previous, with_previous: true, ..Bench::task("/w/p", "İki") },
        Task { text: "/test hepsi".into(), with_previous: true, ..Bench::task("/w/p", "İki") },
    ] {
        let mut b = Bench::new();
        let first = b.run("/w/p", "Bir");
        let (text, place) = (task.text.clone(), task.place);
        let second = b.add_task(task);
        let ops = b.complete(&first, "Hazır.");
        let launch = launch_of(&ops, &second).unwrap();
        assert_eq!(launch.text, text);
        let session = b.job(&first).session.clone();
        assert_eq!(launch.session, session.filter(|_| place == Place::Previous));
        assert!(!launch.own);
    }
}

#[test]
fn ad_bossa_metnin_ilk_satirindan() {
    let title = |title: &str, text: &str| Job::new(Task { title: title.into(), text: text.into(), ..Task::default() }, 0).task.title;
    assert_eq!(title("", "\n## Stok hatası\nbul ve düzelt"), "Stok hatası");
    assert_eq!(title("  Kısa\nad ", "metin"), "Kısa ad");
    assert_eq!(title("", &"ş".repeat(100)).chars().count(), 60);
    let model = |model: &str| Job::new(Task { model: Some(model.into()), ..Task::default() }, 0).task.model;
    assert_eq!((model("opus").as_deref(), model("--dangerously-skip-permissions")), (Some("opus"), None));
}

#[test]
fn secilen_session_acikken_bekliyor() {
    let mut b = Bench::new();
    let task = Task { place: Place::Session, session_id: Some("baska".into()), ..Bench::task("/w/p", "Bir") };
    let id = b.add_task(task);
    b.world.live = vec![other("/w/ayri", false)];
    assert_eq!(b.tick(), vec![]);
    assert_eq!(b.wait(&id), Some(Wait::Session));
    b.world.live.clear();
    assert_eq!(launch_of(&b.tick(), &id).unwrap().session.as_deref(), Some("baska"));
}

#[test]
fn acik_sessiona_baslat_denince_dugmeler_kilitlenmiyor() {
    let busy = |b: &Bench| b.queue.view(&b.world).jobs[0].busy;
    let task = Task { place: Place::Session, session_id: Some("s".into()), ..Bench::task("/w/p", "Bir") };
    for paused in [false, true] {
        let mut b = Bench::new();
        let id = b.add_task(Task { ask_first: true, ..task.clone() });
        b.world.tabs = vec!["s".into()];
        b.act(&id, Act::Start);
        assert_eq!((b.tick(), b.wait(&id), busy(&b)), (vec![], Some(Wait::Session), false));
        if paused {
            b.queue.pause(true);
        }
        b.world.tabs.clear();
        assert_eq!(busy(&b), !paused);
        assert_eq!(launch_of(&b.tick(), &id).is_some(), !paused);
    }
}

#[test]
fn yeniden_denenen_is_verildigi_sohbette_kaliyor() {
    let mut b = Bench::new();
    let id = b.add_task(Task { place: Place::Session, session_id: Some("s".into()), ..Bench::task("/w/p", "Bir") });
    b.tick();
    for (refusal, session) in [(Refusal::Login, Some("s")), (Refusal::Timeout, Some("s")), (Refusal::Talk, None)] {
        b.queue.launched(&id, Err(refusal), b.world.now);
        b.act(&id, Act::Resume);
        assert_eq!(launch_of(&b.tick(), &id).unwrap().session.as_deref(), session);
    }
}

// ----------------------------------------------------------------- kurulum

#[test]
fn eksik_kurulum_sessizce_yeniden_deneniyor() {
    let mut b = Bench::new();
    let id = b.add("/w/p", "Bir");
    b.tick();
    b.queue.launched(&id, Err(Refusal::Login), b.world.now);
    assert_eq!((b.state(&id), b.notices()), (State::NotReady, vec![NoticeKind::Stuck]));
    assert_eq!(b.tick(), vec![]);
    for _ in 0..5 {
        assert!(launch_of(&b.after(RETRY), &id).is_some());
        let shown = &b.queue.view(&b.world).jobs[0];
        assert_eq!((shown.state, &shown.problem), (State::NotReady, &Code::Login.plain()), "deneme gorunmemeli");
        assert!(!b.queue.working(), "bilgisayari uyanik tutmamali");
        b.queue.launched(&id, Err(Refusal::Login), b.world.now);
    }
    assert_eq!(b.notices(), []);
    // Adimi tamamlayan kullanici beklemiyor.
    b.act(&id, Act::Start);
    let ops = b.tick();
    b.started(&id, &ops);
    assert_eq!((b.state(&id), &b.job(&id).problem), (State::Running, &None));
}

#[test]
fn sessiz_deneme_de_yer_tutuyor_ve_acilista_araniyor() {
    let mut b = Bench::new();
    b.world.parallel = 1;
    let id = b.add("/w/p", "Bir");
    b.tick();
    b.queue.launched(&id, Err(Refusal::Login), b.world.now);
    b.after(RETRY);
    let next = b.add("/w/q", "İki");
    assert_eq!((b.tick(), b.wait(&next)), (vec![], Some(Wait::Slot)));
    // Deneme surerken kapanan N-Terminal isi ikinci kez baslatmiyor.
    b.reopen("0.4.31");
    b.queue.pause(false);
    assert_eq!((b.state(&id), b.tick()), (State::Starting, vec![]));
    b.listed(&id, "working/busy");
    assert_eq!(b.state(&id), State::Running);
}

/// Claude'un isi alip almadigi bilinmiyor.
#[test]
fn yanitsiz_kalan_baslatma_listede_araniyor() {
    for found in [true, false] {
        let mut b = Bench::new();
        let id = b.add("/w/p", "Bir");
        b.tick();
        // `claude`in yaniti beklenirken gecen sure aramadan sayilmiyor.
        b.world.now += 2 * LOST;
        b.queue.launched(&id, Err(Refusal::Unconfirmed { agent: None, from: 7 }), b.world.now);
        assert_eq!((b.state(&id), b.notices()), (State::Starting, vec![]));
        b.queue.listed(&None, b.world.now, &[], b.world.now);
        assert_eq!(b.after(LOST - 1), vec![], "ikinci kez baslatilmamali");
        assert!(b.queue.needs_settings(&id));
        if found {
            b.listed(&id, "working/busy");
            assert_eq!((b.state(&id), b.job(&id).from), (State::Running, 7));
            continue;
        }
        b.world.now += 1;
        b.queue.listed(&None, b.world.now, &[], b.world.now);
        assert_eq!((b.state(&id), b.notices()), (State::Interrupted, vec![NoticeKind::Stuck]));
        assert!(!b.queue.needs_settings(&id));
    }
}

#[test]
fn baslatilamayan_is_elle_yeniden_basliyor() {
    let mut b = Bench::new();
    let id = b.add("/w/p", "Bir");
    b.tick();
    b.queue.launched(&id, Err(Refusal::Other("bozuk ayar".into())), b.world.now);
    assert_eq!(b.state(&id), State::Failed);
    assert_eq!(b.after(HOUR), vec![]);
    b.act(&id, Act::Resume);
    assert!(launch_of(&b.tick(), &id).is_some());
}

#[test]
fn grubun_ayar_klasoru_baslayana_kadar_izleniyor() {
    let mut b = Bench::new();
    let id = b.add("/w/p", "Bir");
    let previous = b.add_task(Task { place: Place::Previous, ..Bench::task("/w/p", "İki") });
    let chosen = b.add_task(Task { place: Place::Session, ..Bench::task("/w/q", "Üç") });
    b.queue.configure(|_| Some("/grup".into()));
    let ops = b.tick();
    assert_eq!(launch_of(&ops, &id).unwrap().config.as_deref(), Some("/grup"));
    b.started(&id, &ops);
    b.queue.configure(|_| None);
    assert_eq!(b.job(&id).config.as_deref(), Some("/grup"));
    assert_eq!(b.job(&previous).config.as_deref(), Some("/grup"), "onceki isin konusmasi orada");
    assert_eq!(b.job(&chosen).config, None);
    // Devam isi: secilen session bir isin.
    let session = b.job(&id).session.clone();
    let follow = b.add_task(Task { place: Place::Session, session_id: session, ..Bench::task("/w/p", "Dört") });
    b.queue.configure(|_| None);
    assert_eq!(b.job(&follow).config.as_deref(), Some("/grup"));
}

#[test]
fn secilen_session_adini_koruyor() {
    let mut b = Bench::new();
    let id = b.add_task(Task { place: Place::Session, session_id: Some("s".into()), ..Bench::task("/w/p", "Bir") });
    let ops = b.tick();
    assert_eq!(launch_of(&ops, &id).unwrap().name, "");
    let new = b.add("/w/q", "İki");
    let ops = b.tick();
    assert_eq!(launch_of(&ops, &new).unwrap().name, "N-Terminal: İki");
}

#[test]
fn hemen_baslar_mi() {
    let mut b = Bench::new();
    let free = |b: &mut Bench, cwd: &str| b.queue.spot(Path::new(cwd), None, &b.world).free;
    assert!(free(&mut b, "/w/p"));
    b.run("/w/p", "Bir");
    assert!(!free(&mut b, "/w/p"));
    assert!(free(&mut b, "/w/q"));
    b.queue.pause(true);
    assert!(!free(&mut b, "/w/q"));
    assert_eq!(b.queue.jobs.len(), 1);
}

// --------------------------------------------------------- kapanma, acilma

#[test]
fn acilista_sira_duraklamis_bitenler_soyleniyor() {
    let mut b = Bench::new();
    let first = b.run("/w/p", "Bir");
    let second = b.add("/w/p", "İki");
    b.reopen("0.4.31");
    assert!(b.queue.paused);
    b.world.now += 10 * 60_000;
    b.says(&first, json!({"type": "user", "message": {"content": "is"}}));
    b.replies(&first, "Hazır.");
    b.queue.catch_up(b.world.now);
    assert_eq!(b.job(&first).worked_ms, 10 * 60_000, "kapaliyken calistigi sure");
    let ops = b.listed(&first, "done/idle");
    assert!(finishes(&ops, &first));
    b.queue.cleaned(&first, Ok(()), b.world.now);
    assert_eq!(b.tick(), vec![]);
    assert_eq!(b.queue.view(&b.world).reopened, Some(vec!["Bir".into()]));
    assert_eq!(b.notices(), [], "acilista eski haber gosterilmiyor");
    b.queue.pause(false);
    assert!(launch_of(&b.tick(), &second).is_some());
    assert_eq!(b.queue.view(&b.world).reopened, None);
}

#[test]
fn guncellemeden_sonra_sira_suruyor_isaret_tek_kullanimlik() {
    let mut b = Bench::new();
    b.world.parallel = 0;
    b.add("/w/p", "Bir");
    b.queue.before_update("0.4.32");
    b.reopen("0.4.32");
    assert!(!b.queue.paused);
    b.reopen("0.4.32");
    assert!(b.queue.paused, "isaret ikinci acilista da sayildi");
    b.queue.pause(false);
    b.queue.before_update("0.4.33");
    b.reopen("0.4.32");
    assert!(b.queue.paused, "kurulmayan guncelleme");
}

#[test]
fn bos_sira_duraklamadan_aciliyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.complete(&id, "Hazır.");
    b.reopen("0.4.31");
    assert!(!b.queue.paused);
    assert_eq!(b.queue.view(&b.world).reopened, None);
}

#[test]
fn baslatirken_kapanan_uygulama_isi_adindan_buluyor() {
    let mut b = Bench::new();
    let id = b.add("/w/p", "Bir");
    b.tick();
    b.reopen("0.4.31");
    assert_eq!(b.state(&id), State::Starting);
    assert_eq!(b.tick(), vec![], "ikinci kez baslatilmamali");
    b.listed(&id, "working/busy");
    assert_eq!(b.state(&id), State::Running);
    assert_eq!(b.job(&id).session, Some(session_of(&id)));

    let lost = b.add("/w/q", "İki");
    b.queue.pause(false);
    b.tick();
    b.reopen("0.4.31");
    b.queue.listed(&None, b.world.now, &[], b.world.now);
    assert_eq!(b.state(&lost), State::Starting, "liste gecikebiliyor");
    b.world.now += LOST;
    b.queue.listed(&None, b.world.now, &[], b.world.now);
    assert_eq!((b.job(&lost).problem.clone(), b.notices()), (Code::Lost.plain(), vec![]));
}

#[test]
fn ayni_adli_is_otekinin_sessionini_almiyor() {
    let mut b = Bench::new();
    let first = b.add("/w/p", "Testler");
    let second = b.add("/w/q", "Testler");
    b.tick();
    b.reopen("0.4.31");
    b.listed(&second, "working/busy");
    assert_eq!((b.state(&first), b.state(&second)), (State::Starting, State::Running));
    // Kisa kimligi ogrenilmisse ada bakilmiyor.
    b.job(&first).agent = Some("abcd1234".into());
    let agent = Agent { id: "abcd1234".into(), name: "baska".into(), ..b.agents[0].clone() };
    b.queue.listed(&None, b.world.now, &[agent], b.world.now);
    assert_eq!(b.state(&first), State::Running);
}

#[test]
fn kapaliyken_biten_is_sure_sinirinda_durdurulmuyor() {
    let mut b = Bench::new();
    let id = b.add_task(Task { limit_min: 1, ..Bench::task("/w/p", "Bir") });
    let ops = b.tick();
    b.started(&id, &ops);
    b.reopen("0.4.31");
    b.world.now += HOUR;
    b.says(&id, json!({"type": "user", "message": {"content": "is"}}));
    b.replies(&id, "Hazır.");
    b.queue.catch_up(b.world.now);
    assert_eq!(b.tick(), vec![], "listeye bakilmadan durduruldu");
    b.listed(&id, "done/idle");
    assert_eq!(b.state(&id), State::Done);
}

#[test]
fn kimligi_ogrenilemeden_bilinmeyen_is_sonra_bulunuyor() {
    for found in [true, false] {
        let mut b = Bench::new();
        let id = b.add("/w/p", "Bir");
        let next = b.add("/w/p", "İki");
        b.tick();
        b.reopen("0.4.31");
        b.queue.pause(false);
        b.queue.unknown(&None, Refusal::Timeout, b.world.now);
        assert_eq!((b.state(&id), b.tick()), (State::Unknown, vec![]));
        assert_eq!(b.queue.rest(&b.world), Some(2_000), "sorulmaya devam ediyor");
        if found {
            b.listed(&id, "working/busy");
            assert_eq!((b.state(&id), &b.job(&id).problem), (State::Running, &None));
        } else {
            b.world.now += LOST;
            b.queue.listed(&None, b.world.now, &[], b.world.now);
            assert_eq!(b.state(&id), State::Interrupted);
            b.act(&id, Act::Resume);
            assert_eq!(launch_of(&b.tick(), &id).unwrap().text, "Bir yap");
        }
        assert_eq!(b.wait(&next), Some(Wait::Turn));
    }
}

#[test]
fn yanit_giderken_kapanan_uygulama_gittigini_konusmadan_anliyor() {
    for arrived in [true, false] {
        let mut b = Bench::new();
        let id = b.run("/w/p", "Bir");
        b.replies(&id, "Hangisi?");
        b.listed(&id, "blocked/idle");
        b.world.now += 1_000;
        b.answer(&id, "Bu");
        b.tick();
        b.reopen("0.4.31");
        if arrived {
            b.world.now += 1_000;
            b.says(&id, json!({"type": "user", "message": {"content": "Bu"}}));
            b.done(&id, "Hazır.");
            assert_eq!(b.state(&id), State::Done);
        } else {
            b.listed(&id, "stopped");
            assert_eq!(b.state(&id), State::Interrupted);
            assert_eq!(b.queue.detail(&id).unwrap().send.as_deref(), Some("Bu"));
        }
    }
}

#[test]
fn yeni_surumun_durumu_dosyayi_bozmuyor() {
    let text = r#"{"version": 9, "yeni": 1, "jobs": [
        {"id": "job-1", "state": "checking", "task": {"title": "x", "text": "y", "cwd": "/w"},
         "session": "s", "problem": {"code": "budget", "text": "z"}}]}"#;
    let queue = Queue::read(text).unwrap();
    assert_eq!(queue.jobs[0].state, State::Unknown);
    assert_eq!(queue.jobs[0].problem.as_ref().unwrap().code, Code::Claude);
    assert!(Queue::read("{").is_err());
    assert!(Queue::newer(text));
    assert!(!Queue::newer(r#"{"version": 1}"#) && !Queue::newer("{}") && !Queue::newer("{"));
}

#[test]
fn is_yokken_bakilmiyor() {
    let mut b = Bench::new();
    let rest = |b: &Bench| b.queue.rest(&b.world);
    assert_eq!((rest(&b), b.queue.configs().len()), (None, 0));
    let id = b.run("/w/p", "Bir");
    b.add("/w/p", "İki");
    assert_eq!((rest(&b), b.queue.configs().len()), (Some(1_000), 1));
    b.replies(&id, "Hangisi?");
    b.listed(&id, "blocked/idle");
    assert_eq!(rest(&b), Some(2_000));
    b.queue.pause(true);
    b.complete(&id, "Hazır.");
    // Duraklamis sira bir sey beklemiyor.
    assert_eq!(rest(&b), None);
    b.queue.pause(false);
    b.world.live = vec![other("/w/p", true)];
    assert_eq!(rest(&b), Some(2_000));
}

#[test]
fn liste_alinamayinca_durum_bilinmiyor_gelince_duzeliyor() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    b.queue.unknown(&None, Refusal::Disabled, b.world.now);
    assert_eq!((b.state(&id), &b.job(&id).problem), (State::Unknown, &Code::Disabled.plain()));
    b.listed(&id, "working/busy");
    assert_eq!((b.state(&id), &b.job(&id).problem), (State::Running, &None));
}

#[test]
fn goruntu_yalnizca_saatle_degisince_ayni() {
    let mut b = Bench::new();
    let id = b.run("/w/p", "Bir");
    let before = b.queue.view(&b.world);
    for _ in 0..10 {
        b.after(1_000);
    }
    assert!(b.queue.view(&b.world).same(&before));
    b.after(60 * 60_000);
    assert!(!b.queue.view(&b.world).same(&before), "bilgisayar uyudu");
    let before = b.queue.view(&b.world);
    b.replies(&id, "Bakıyorum.");
    b.tick();
    assert!(!b.queue.view(&b.world).same(&before));
}

//! `claude --bg` ciktilarini okuma kurallari.
//!
//! Ornekler gercek Claude Code 2.1.358'in ciktisi; yanitlari yerel bir sahte
//! sunucu verdi (`scripts/claude-bg-deneme.mjs`), hicbir gercek konusma burada degil.

use super::*;
use std::sync::atomic::{AtomicU32, Ordering};

static COUNTER: AtomicU32 = AtomicU32::new(0);

/// Silinen gecici klasor.
struct Dir(PathBuf);

impl Dir {
    fn new(name: &str) -> Self {
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let root = std::env::temp_dir()
            .join(format!("nterminal-claude-{name}-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        Self(std::fs::canonicalize(root).unwrap())
    }

    fn write(&self, rel: &str, body: &str) -> PathBuf {
        let path = self.0.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, body).unwrap();
        path
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const A: &str = "dde6c183-810f-4c1b-9a51-0c5e3c0f1a11";

fn env(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
}

// ---------------------------------------------------------------- ciktilar

#[test]
fn surum_ciktidan_okunuyor() {
    assert_eq!(parse_version("2.1.358 (Claude Code)\n"), Some((2, 1, 358)));
    assert_eq!(parse_version("claude v2.1.299-beta.1"), Some((2, 1, 299)));
    assert_eq!(parse_version("Bu komut yok"), None);
    // Sira sayisal: 2.1.99, 2.1.299'dan eski.
    assert!((2, 1, 99) < MIN_VERSION && (2, 2, 0) > MIN_VERSION);
}

#[test]
fn baslayan_isin_kimligi_ilk_satirdan() {
    let out = "backgrounded · dde6c183 · N-Terminal: Ödeme formu\n  claude agents             list sessions\n  claude attach dde6c183    open in this terminal\n";
    assert_eq!(parse_started(out).as_deref(), Some("dde6c183"));
    // Surdurulen session'da ad yok; bos istemde arkasinda bir not var.
    assert_eq!(parse_started("backgrounded · 00000000\n").as_deref(), Some("00000000"));
    assert_eq!(parse_started("backgrounded · 2482d3c8 · x (idle — send a prompt to start)").as_deref(), Some("2482d3c8"));
    // Adi kimlige benzeyen is: kimlik addan once.
    assert_eq!(parse_started("backgrounded · 2482d3c8 · deadbeef").as_deref(), Some("2482d3c8"));
    assert_eq!(parse_started("Starting background service…"), None);
}

#[test]
fn ret_iletisinin_anlami() {
    let said = |err: &str| refusal(&Output { code: 1, out: String::new(), err: err.into() });
    assert_eq!(said("Workspace not trusted. Run `claude` in C:\\w\\proje once and accept the trust prompt, then retry.\n"), Refusal::Trust);
    assert_eq!(said("'--bg' is disabled by CLAUDE_CODE_DISABLE_AGENT_VIEW."), Refusal::Disabled);
    assert_eq!(said("Not logged in · Please run /login"), Refusal::Login);
    assert_eq!(said("Beklenmeyen bir şey"), Refusal::Other("Beklenmeyen bir şey".into()));
    // Ileti stdout'ta da olabiliyor.
    let out = Output { code: 1, out: "tuhaf\n".into(), err: "\n".into() };
    assert_eq!(refusal(&out), Refusal::Other("tuhaf".into()));
    assert!(unknown_job("No session matching 'ffffffff'. Run 'claude agents' to list running sessions."));
    assert!(keeps_tree("stopped cf1fa8d5\n  worktree kept at C:\\w\\proje\\.claude\\worktrees\\w1\n  run 'claude rm cf1fa8d5' to remove the worktree and session\n"));
    assert!(!keeps_tree("stopped cf1fa8d5\n"));
}

#[test]
fn liste_okunuyor_taninmayan_girdi_atlaniyor() {
    let out = json!([
        {"pid": 25188, "id": "dde6c183", "cwd": "C:\\w\\proje", "kind": "background",
         "startedAt": 1_798_611_324_000_i64, "sessionId": A, "name": "N-Terminal: soru",
         "status": "waiting", "waitingFor": "input needed", "state": "blocked"},
        // Sureci kapanmis: pid ve status yok.
        {"id": "6de3e53e", "cwd": "C:\\w\\proje", "kind": "background", "startedAt": 5,
         "sessionId": "6de3e53e-810f-4c1b-9a51-0c5e3c0f1a11", "name": "x", "state": "done"},
        {"pid": 4, "cwd": "C:\\w", "kind": "interactive", "startedAt": 1, "sessionId": A, "status": "busy"},
        {"kind": "background"},
        "metin",
    ]);
    let list = parse_agents(&out.to_string()).unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0].pid, Some(25188));
    assert_eq!(list[0].waiting_for.as_deref(), Some("input needed"));
    assert_eq!(list[0].state, "blocked");
    assert_eq!((list[1].pid, &list[1].status), (None, &None));
    assert_eq!(parse_agents("[]\n"), Some(vec![]));
    assert_eq!(parse_agents("bir hata"), None);
}

#[test]
fn sekmede_temizlenen_session_kisa_kimligiyle_taniniyor() {
    let agent = Agent {
        id: "dde6c183".into(),
        session: "99999999-810f-4c1b-9a51-0c5e3c0f1a11".into(),
        cwd: String::new(),
        name: String::new(),
        started_at: 0,
        state: "done".into(),
        status: None,
        waiting_for: None,
        pid: None,
    };
    assert!(agent.is(A));
    assert!(agent.is("99999999-810f-4c1b-9a51-0c5e3c0f1a11"));
    let twice = "6de3e53e-810f-4c1b-9a51-0c5e3c0f1a11";
    assert!(!agent.is(twice));
    // Ikinci `/clear`den sonra eski kimlikle bulunamiyor, kisa kimlikle bulunuyor.
    let other = Agent { id: "6de3e53e".into(), session: twice.into(), ..agent.clone() };
    let list = [other, agent];
    assert_eq!(row(&list, Some("dde6c183"), twice), Some(&list[1]));
    assert_eq!(row(&list, None, twice), Some(&list[0]));
    assert_eq!(row(&list, Some("00000000"), "yok"), None);
}

#[test]
fn surec_kaydi_okunuyor() {
    let row = json!({"pid": 9, "sessionId": A, "cwd": "/w/proje", "startedAt": 1, "kind": "bg",
                     "entrypoint": "cli", "status": "waiting", "waitingFor": "permission prompt"});
    let record = parse_record(9, &row).unwrap();
    assert!(record.background && record.busy);
    assert_eq!(record.status, "waiting/permission prompt");
    let idle = parse_record(9, &json!({"sessionId": A, "status": "idle"})).unwrap();
    assert!(!idle.background && !idle.busy);
    assert_eq!(parse_record(9, &json!({"sessionId": "../x"})), None);
}

#[test]
fn olu_surecin_kaydi_calisiyor_sayilmiyor() {
    let dir = Dir::new("kayit");
    let row = |pid: u32| json!({"pid": pid, "sessionId": A, "cwd": "/w", "startedAt": now_ms(), "status": "busy"});
    dir.write("sessions/4000000000.json", &row(4_000_000_000).to_string());
    dir.write("sessions/not.json", "{}");
    assert_eq!(records(&dir.0), vec![]);
    assert_eq!(records(&dir.0.join("yok")), vec![]);
}

#[test]
fn kadrodaki_is_araniyor() {
    let dir = Dir::new("kadro");
    assert!(!on_roster(&dir.0, "dde6c183"));
    dir.write("daemon/roster.json", r#"{"proto":1,"workers":{"dde6c183":{"pid":5}}}"#);
    assert!(on_roster(&dir.0, "dde6c183"));
    assert!(!on_roster(&dir.0, "6de3e53e"));
}

// ----------------------------------------------------------------- konusma

const PROMPT: &str = r#"{"isSidechain":false,"type":"user","message":{"role":"user","content":"Ödeme formunu ekle"},"timestamp":"2026-12-30T06:15:24.460Z","promptSource":"typed","sessionKind":"bg"}"#;
const LOOKING: &str = r#"{"isSidechain":false,"message":{"id":"msg_3","type":"message","role":"assistant","content":[{"type":"text","text":"Bakıyorum."}],"stop_reason":"tool_use","usage":{"output_tokens":80}},"type":"assistant","timestamp":"2026-12-30T06:15:25.926Z"}"#;
const ASKS: &str = r#"{"isSidechain":false,"message":{"id":"msg_3","type":"message","role":"assistant","content":[{"type":"tool_use","id":"toolu_3","name":"AskUserQuestion","input":{"questions":[{"question":"Hangi sağlayıcı kullanılsın?","header":"Sağlayıcı","multiSelect":false,"options":[{"label":"Yeni","description":"Yalnızca yenisi"},{"label":"İkisi","description":"Eskisi de kalsın"}]}]}}],"stop_reason":"tool_use","usage":{"output_tokens":95}},"type":"assistant","timestamp":"2026-12-30T06:15:25.960Z"}"#;
const DONE: &str = r#"{"isSidechain":false,"type":"assistant","timestamp":"2026-12-30T06:15:26.755Z","sessionKind":"bg","message":{"id":"msg_8","role":"assistant","content":[{"type":"text","text":"Stok sorgusundaki hatayı düzelttim. 18 test geçti."}],"stop_reason":"end_turn","usage":{"output_tokens":80}}}"#;
const LIMITED: &str = r#"{"isSidechain":false,"type":"assistant","timestamp":"2026-12-30T06:18:25.000Z","error":"rate_limit","isApiErrorMessage":true,"apiErrorStatus":429,"apiError":"usage_limit_reached","quotaLimits":{"status":"rejected","resetsAt":1798615105,"rateLimitType":"five_hour"},"message":{"id":"85fa26c3","model":"<synthetic>","role":"assistant","content":[{"type":"text","text":"You've hit your 5-hour limit · resets 10:18am (Europe/Istanbul)"}],"usage":{"output_tokens":0}}}"#;
/// Istek kaydi: icinde `message` var ama konusma degil.
const BLOB: &str = r#"{"type":"api-request-blob","message":{"role":"user","content":"Ödeme formunu ekle"}}"#;

fn talk(lines: &[&str]) -> Talk {
    let mut talk = Talk::default();
    talk.take(lines.iter().map(|line| format!("{line}\n")).collect::<String>().as_bytes());
    talk
}

#[test]
fn son_yanit_token_ve_istem_okunuyor() {
    let read = talk(&[PROMPT, BLOB, LOOKING, DONE]);
    let reply = read.reply.as_ref().unwrap();
    assert_eq!(reply.text, "Stok sorgusundaki hatayı düzelttim. 18 test geçti.");
    assert_eq!(reply.error, None);
    assert_eq!(read.tokens(), 160);
    assert_eq!(read.asked_at, Some(1_798_611_324_460));
    assert_eq!(read.moved_at, Some(1_798_611_326_755));
}

#[test]
fn ayni_yanitin_parcalari_birlesiyor_tokeni_bir_kez() {
    let second = DONE.replace("Stok sorgusundaki hatayı düzelttim. 18 test geçti.", "Sıradaki adım sizde.")
        .replace("\"output_tokens\":80", "\"output_tokens\":120");
    let read = talk(&[PROMPT, DONE, &second]);
    assert_eq!(
        read.reply.as_ref().unwrap().text,
        "Stok sorgusundaki hatayı düzelttim. 18 test geçti.\n\nSıradaki adım sizde.",
    );
    // Son satir yanitin tamaminin sayisini tasiyor.
    assert_eq!(read.tokens(), 120);
}

#[test]
fn secenekli_soru_yaniti_gelene_kadar_acik() {
    let mut read = talk(&[PROMPT, LOOKING, ASKS]);
    let Some(Asked::Questions(list)) = read.waiting_tool() else { panic!("soru yok") };
    assert_eq!(list[0].question, "Hangi sağlayıcı kullanılsın?");
    assert!(!list[0].multi);
    let labels: Vec<_> = list[0].options.iter().map(|o| o.label.as_str()).collect();
    assert_eq!(labels, ["Yeni", "İkisi"]);

    let answer = r#"{"type":"user","timestamp":"2026-12-30T06:16:00.000Z","message":{"role":"user","content":[{"tool_use_id":"toolu_3","type":"tool_result","content":"Yeni"}]}}"#;
    read.take(format!("{answer}\n").as_bytes());
    assert_eq!(read.waiting_tool(), None);
    // Aracin sonucu kullanicinin iletisi degil.
    assert_eq!(read.asked_at, Some(1_798_611_324_460));
}

#[test]
fn plan_ve_izin_istenen_komut_okunuyor() {
    let use_tool = |name: &str, input: Value| {
        json!({"type": "assistant", "timestamp": "2026-12-30T06:15:33.073Z",
               "message": {"id": "msg_1", "content": [{"type": "tool_use", "id": "t1", "name": name, "input": input}]}})
        .to_string()
    };
    let plan = talk(&[&use_tool("ExitPlanMode", json!({"plan": "# Plan\n1. Tablo", "planFilePath": "x.md"}))]);
    assert_eq!(plan.waiting_tool(), Some(&Asked::Plan("# Plan\n1. Tablo".into())));
    let bash = talk(&[&use_tool("Bash", json!({"command": "npm install zod", "description": "Paketi kur"}))]);
    assert_eq!(
        bash.waiting_tool(),
        Some(&Asked::Use { name: "Bash".into(), detail: "npm install zod".into() }),
    );
    let unknown = talk(&[&use_tool("mcp__x__y", json!({"a": 1}))]);
    assert_eq!(unknown.waiting_tool(), Some(&Asked::Use { name: "mcp__x__y".into(), detail: String::new() }));
}

#[test]
fn sinir_iletisinin_saati_sayidan() {
    let read = talk(&[PROMPT, LOOKING, LIMITED]);
    let reply = read.reply.as_ref().unwrap();
    let error = reply.error.as_ref().unwrap();
    assert_eq!(error.kind, "rate_limit");
    assert_eq!(error.resets_at, Some(1_798_615_105_000));
    assert!(reply.text.starts_with("You've hit your 5-hour limit"));

    // Saat baska bir alanda da olabiliyor; ikisi de yoksa bilinmiyor.
    let row = |extra: Value| resets_at(&extra);
    assert_eq!(row(json!({"apiErrorParams": {"rate_limit_info": {"resetsAt": 1_798_615_105}}})), Some(1_798_615_105_000));
    assert_eq!(row(json!({"apiErrorParams": {"server_message": "x"}})), None);
}

#[test]
fn hatadan_sonra_calisan_yanit_hatayi_siliyor() {
    // Metni henuz gelmemis arac cagrisi: is suruyor, eski hata gecersiz.
    let read = talk(&[PROMPT, LIMITED, ASKS]);
    assert_eq!(read.reply, None);
    let read = talk(&[PROMPT, LIMITED, DONE]);
    assert_eq!(read.reply.unwrap().error, None);
}

#[test]
fn yeni_ileti_onceki_yaniti_ve_acik_araci_kapatiyor() {
    // Yoksa eski soru yeni turun yaniti sanilir ve is yine "soru sordu" olurdu.
    let answer = PROMPT.replace("2026-12-30T06:15:24.460Z", "2026-12-30T06:20:00.000Z");
    let read = talk(&[PROMPT, DONE, ASKS, &answer]);
    assert_eq!((&read.reply, read.waiting_tool()), (&None, None));
    // Son metin yine elde: is burada bitirilirse sonuc o.
    assert_eq!(read.said, "Stok sorgusundaki hatayı düzelttim. 18 test geçti.");
    assert!(read.asked_at > Some(1_798_611_324_460));
}

#[test]
fn claudeun_kendi_bildirimi_yanit_sayilmiyor() {
    let row = |kind: &str| {
        json!({"type": "user", "timestamp": "2026-12-30T07:00:00.000Z", "origin": {"kind": kind},
               "message": {"content": "is"}})
        .to_string()
    };
    let asked = talk(&[PROMPT]).asked_at;
    let read = talk(&[PROMPT, DONE, &row("task-notification")]);
    assert_eq!((read.asked_at, read.reply.is_some()), (asked, true));
    assert!(talk(&[PROMPT, DONE, &row("human")]).asked_at > asked);
}

#[test]
fn turun_kapanip_kapanmadigi_okunuyor() {
    assert!(talk(&[PROMPT, DONE]).ended);
    assert!(!talk(&[PROMPT, DONE, PROMPT]).ended);
    assert!(!talk(&[PROMPT, DONE, ASKS]).ended);
}

#[test]
fn alt_ajanin_ve_ozetin_satirlari_sayilmiyor() {
    let side = DONE.replace("\"isSidechain\":false", "\"isSidechain\":true");
    let summary = r#"{"type":"user","isCompactSummary":true,"timestamp":"2026-12-30T07:00:00.000Z","message":{"role":"user","content":"Özet"}}"#;
    let read = talk(&[PROMPT, &side, summary]);
    assert_eq!(read.reply, None);
    assert_eq!(read.tokens(), 0);
    assert_eq!(read.asked_at, Some(1_798_611_324_460));
}

#[test]
fn dosya_eklendikce_okunuyor_yarim_satir_bekliyor() {
    let dir = Dir::new("konusma");
    let (half, rest) = DONE.split_at(120);
    let before = format!("{LOOKING}\n");
    let file = dir.write("a.jsonl", &format!("{before}{PROMPT}\n{half}"));
    let mut read = Talk::default();
    // Isten onceki satirlar baska bir isin.
    assert!(read.read(&file, before.len() as u64));
    assert_eq!((read.reply.is_none(), read.tokens()), (true, 0));
    assert!(!read.read(&file, before.len() as u64), "eklenmeyen dosya degisti sayildi");

    let mut body = std::fs::read(&file).unwrap();
    body.extend(format!("{rest}\n").bytes());
    std::fs::write(&file, &body).unwrap();
    assert!(read.read(&file, before.len() as u64));
    assert_eq!(read.reply.as_ref().unwrap().text, "Stok sorgusundaki hatayı düzelttim. 18 test geçti.");
    assert_eq!(read.tokens(), 80);

    assert!(!Talk::default().read(&dir.0.join("yok.jsonl"), 0));
}

#[test]
fn konusma_dosyasi_once_isin_klasorunde_araniyor() {
    let dir = Dir::new("dosya");
    let name = format!("{A}.jsonl");
    let other = dir.write(&format!("projects/-baska/{name}"), "");
    assert_eq!(talk_file(&dir.0, "/w/proje", A), Some(other));
    let own = dir.write(&format!("projects/-w-proje/{name}"), "");
    assert_eq!(talk_file(&dir.0, "/w/proje", A), Some(own));
    assert_eq!(talk_file(&dir.0, "/w/proje", "../../x"), None);
}

#[test]
fn claudeun_kendi_calisma_agaci_konusmadan() {
    let dir = Dir::new("agac");
    let enter = r#"{"type":"worktree-state","worktreeSession":{"originalCwd":"C:\\w","worktreePath":"C:\\w\\.claude\\worktrees\\w1"},"sessionId":"x"}"#;
    let leave = r#"{"type":"worktree-state","worktreeSession":null,"sessionId":"x"}"#;
    // Metinde gecen ad satirin turu degil.
    let quoted = r#"{"type":"user","message":{"role":"user","content":"\"worktree-state\" ne demek"}}"#;
    for (lines, inside) in [
        (vec![PROMPT, DONE], false),
        (vec![enter, PROMPT, DONE], true),
        (vec![PROMPT, enter, DONE, leave, quoted], false),
        (vec![enter, leave, enter, quoted], true),
    ] {
        let talk = dir.write("konusma.jsonl", &format!("{}\n", lines.join("\n")));
        assert_eq!(in_own_tree(&talk), inside, "{lines:?}");
    }
    assert!(!in_own_tree(&dir.0.join("yok.jsonl")));
}

#[test]
fn soruyla_biten_metin() {
    for asks in ["Hangisi olsun?", "Devam edeyim mi? ", "**Eskisi de kalsın mı?**\n", "(\"olur mu?\")"] {
        assert!(ends_with_question(asks), "{asks}");
    }
    for ends in ["Bitti.", "Neden mi? Çünkü eskiydi.", "", "?!"] {
        assert!(!ends_with_question(ends), "{ends}");
    }
}

// ---------------------------------------------------------------- baslatma

fn job() -> Launch {
    Launch {
        name: "N-Terminal: Ödeme".into(),
        permission: Some("plan".into()),
        model: Some("opus".into()),
        note: "Bitince yaz.\nCommit yapma.".into(),
        settings: "/v/jobs/job-1.json".into(),
        ..Launch::default()
    }
}

#[test]
fn baslatma_bayraklari() {
    let args = start_args(&job(), None, true, false);
    assert_eq!(args, [
        "--bg", "--name=N-Terminal: Ödeme", "--permission-mode", "plan", "--model", "opus",
        "--append-system-prompt=Bitince yaz.\nCommit yapma.", "--settings", "/v/jobs/job-1.json",
    ]);
    // Claude'un listesindeki session kendi seceneklerini hatirliyor; bayrak
    // verilirse kopyasi aciliyor.
    let session = Some(A.to_string());
    assert_eq!(start_args(&job(), session.as_ref(), false, false), ["--resume", A, "--bg"]);
    assert_eq!(&start_args(&job(), session.as_ref(), true, false)[..3], ["--resume", A, "--bg"]);
    // `.cmd`ye satir sonu verilemiyor.
    assert!(start_args(&job(), None, true, true).contains(&"--append-system-prompt=Bitince yaz. Commit yapma.".into()));
    let bare = Launch { name: String::new(), permission: None, model: None, note: "  ".into(), ..job() };
    assert_eq!(start_args(&bare, None, true, false), ["--bg", "--settings", "/v/jobs/job-1.json"]);
}

#[test]
fn ayar_dosyasi_grubun_degiskenlerini_tasiyor() {
    let settings = job_settings(&env(&[("API", "x\"y")]));
    assert_eq!(settings["env"]["API"], "x\"y");
    assert_eq!(settings["env"]["CLAUDE_CODE_DISABLE_BG_EXIT_HANDOFF"], "1");
    assert_eq!(settings["worktree"]["bgIsolation"], "none");
}

#[test]
fn grubun_degiskeni_bulunuyor() {
    let group = env(&[("Path", "/bin"), ("CLAUDE_CONFIG_DIR", "/w/claude"), ("BOS", "")]);
    assert_eq!(group_config(&group), Some("/w/claude"));
    assert_eq!(var(&group, "BOS"), None);
    assert_eq!(var(&group, "PATH"), if cfg!(windows) { Some("/bin") } else { None });
    assert_eq!(config_dir(Some("/w/claude")), PathBuf::from("/w/claude"));
}

#[test]
fn kurulu_program_path_sonunda_bulunuyor() {
    let dir = Dir::new("program");
    let home = dir.0.join("ev");
    dir.write("bos/not.txt", "");
    let path = std::env::join_paths([dir.0.join("bos"), PathBuf::from("goreli")]).unwrap();
    // Kurulu degil: kullanicinin PATH'ine dokunulmuyor.
    assert_eq!(with_installed(Some(&path), &home), None);
    assert_eq!((locate(Some(&path)), locate(None)), (None, None));

    let own = dir.write(&format!("ev/.local/bin/{}", NAMES[0]), "");
    let longer = with_installed(Some(&path), &home).unwrap();
    assert!(longer.to_string_lossy().starts_with(&*path.to_string_lossy()));
    assert_eq!(locate(Some(&longer)), Some(own.clone()));
    assert_eq!(locate(with_installed(None, &home).as_deref()), Some(own.clone()));
    // Zaten PATH'te; sondaki ayirac ve Windows'ta harf farki ayni klasor.
    let mut known = own.parent().unwrap().display().to_string() + std::path::MAIN_SEPARATOR_STR;
    if cfg!(windows) {
        known = known.to_uppercase();
    }
    assert_eq!(with_installed(Some(OsStr::new(&known)), &home), None);

    let first = dir.write(&format!("bir/{}", NAMES[0]), "");
    let path = with_installed(Some(dir.0.join("bir").as_os_str()), &home);
    assert_eq!(locate(path.as_deref()), Some(first));
}

#[cfg(windows)]
#[test]
fn npm_kisayolunun_yerine_programin_kendisi() {
    let dir = Dir::new("npm");
    let shim = dir.write("npm/claude.cmd", "");
    let path = dir.0.join("npm").into_os_string();
    assert_eq!(locate(Some(&path)), Some(shim));
    let exe = dir.write("npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe", "");
    let found = locate(Some(&path)).unwrap();
    assert_eq!(std::fs::canonicalize(found).unwrap(), exe);
}

#[test]
fn kabugun_yazdiklarindan_yol_ayiklaniyor() {
    let out = "Hoş geldiniz\n__x__\n/opt/homebrew/bin:/usr/bin\n__x__\n";
    assert_eq!(between(out, "__x__").as_deref(), Some("/opt/homebrew/bin:/usr/bin"));
    assert_eq!(between("bir şey", "__x__"), None);
}

/// Klasoru Claude'a tanitilmis sayan kayitlar.
#[test]
fn tanitilan_klasorun_altindakiler_de_tanitilmis() {
    let dir = Dir::new("guven");
    let project = dir.0.join("proje");
    let sub = project.join("alt").join("klasor");
    std::fs::create_dir_all(&sub).unwrap();
    let other = dir.0.join("baska");
    std::fs::create_dir_all(&other).unwrap();
    let name = crate::agents::display_path(&project).replace('\\', "/");
    let off = crate::agents::display_path(&other);
    dir.write("cfg/.claude.json", &json!({"projects": {
        name: {"hasTrustDialogAccepted": true}, off: {"hasTrustDialogAccepted": false},
    }}).to_string());
    let config = dir.0.join("cfg");
    assert!(trusted(&config, &project));
    assert!(trusted(&config, &sub));
    assert!(!trusted(&config, &other));
    // Ana deposu tanitilmis calisma agaci.
    dir.write("baska/.git", &format!("gitdir: {}", project.join(".git/worktrees/x").display()));
    std::fs::create_dir_all(project.join(".git/worktrees/x")).unwrap();
    assert!(trusted(&config, &other));
}

#[test]
fn cagri_ciktiyi_topluyor_ve_suresinde_birakiyor() {
    let shell = |script: &str| {
        let mut cmd = platform::quiet_command(if cfg!(windows) { "cmd" } else { "/bin/sh" });
        cmd.args([if cfg!(windows) { "/c" } else { "-c" }, script]);
        cmd
    };
    let out = run(shell("echo merhaba&& exit 3"), None, Duration::from_secs(20)).unwrap();
    assert_eq!((out.code, out.out.trim()), (3, "merhaba"));
    let echo = if cfg!(windows) { "findstr x" } else { "grep x" };
    let out = run(shell(echo), Some("axb\ncd\n"), Duration::from_secs(20)).unwrap();
    assert_eq!(out.out.trim(), "axb");
    let wait = if cfg!(windows) { "ping -n 30 127.0.0.1 >nul" } else { "sleep 30" };
    let begin = Instant::now();
    assert_eq!(run(shell(wait), None, Duration::from_millis(300)), Err(Refusal::Timeout));
    assert!(begin.elapsed() < Duration::from_secs(10));
}

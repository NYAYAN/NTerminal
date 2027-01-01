//! AI araclarinin oturum kayitlarini okuma kurallari.
//!
//! Kayitlar araclarin kaynak kodundan ve (Claude icin) gercek dosyalarin
//! YAPISINDAN cikarilmis ornekler; hicbir gercek konusma burada degil.

use super::*;
use serde_json::json;
use std::sync::atomic::{AtomicU32, Ordering};

static COUNTER: AtomicU32 = AtomicU32::new(0);

/// Silinen gecici klasor.
struct Dir(PathBuf);

impl Dir {
    fn new(name: &str) -> Self {
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let root = std::env::temp_dir()
            .join(format!("nterminal-agents-{name}-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        // macOS'ta gecici klasor sembolik bag (/var -> /private/var).
        Self(std::fs::canonicalize(root).unwrap())
    }

    fn write(&self, rel: &str, body: &str) -> PathBuf {
        let path = self.0.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, body).unwrap();
        path
    }

    fn lines(&self, rel: &str, rows: &[Value]) -> PathBuf {
        let body: String = rows.iter().map(|r| format!("{r}\n")).collect();
        self.write(rel, &body)
    }

    fn dir(&self, rel: &str) -> PathBuf {
        let path = self.0.join(rel);
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    fn roots(&self) -> Roots {
        Roots {
            claude: self.0.join("claude"),
            claude_app: self.0.join("claude-app"),
            codex: self.0.join("codex"),
            gemini: self.0.join("gemini"),
            grok: self.0.join("grok"),
            qwen: self.0.join("qwen"),
        }
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const A: &str = "11111111-1111-4111-8111-111111111111";
const B: &str = "22222222-2222-4222-8222-222222222222";
const C: &str = "33333333-3333-4333-8333-333333333333";

fn ms(iso: &str) -> i64 {
    parse_iso(iso).unwrap()
}

fn all(roots: &Roots) -> Vec<AgentSession> {
    scan(roots, &[], None).unwrap().sessions
}

// ---------------------------------------------------------------- parcalar

#[test]
fn iso_zamani_milisaniyeye_ceviriliyor() {
    assert_eq!(parse_iso("1970-01-01T00:00:00Z"), Some(0));
    assert_eq!(parse_iso("2026-10-11T08:12:33.123Z"), Some(1_791_706_353_123));
    // Artik yil, kesir uzunlugu ve saat dilimi.
    assert_eq!(parse_iso("2024-02-29T23:59:59Z"), Some(1_709_251_199_000));
    assert_eq!(parse_iso("2026-10-11T11:12:33.123456789+03:00"), Some(1_791_706_353_123));
    assert_eq!(parse_iso("2026-10-11T05:42:33.1-02:30"), Some(1_791_706_353_100));
    for bozuk in ["", "dun", "2026-10-11", "2026-13-01T00:00:00Z", "2026-10-11T25:00:00Z", "2026-1-1T0:0:0Z", "2026-10-11T08:12:33.çZ"] {
        assert_eq!(parse_iso(bozuk), None, "{bozuk:?}");
    }
}

#[test]
fn kimlik_kabuga_guvenle_girebilen_karakterlerden() {
    // Kimlik `claude --resume <id>` olarak kabukta kosuyor ve dosya adindan
    // geliyor: ayirici, tirnak ya da bastaki `-` komutu degistirirdi.
    for iyi in [A, "ses_01.x-Y"] {
        assert!(valid_id(iyi), "{iyi}");
    }
    let uzun = "a".repeat(129);
    for kotu in ["", "-rf", "a b", "a;ls", "$(ls)", "a'b", "../x", "ş", &uzun] {
        assert!(!valid_id(kotu), "{kotu}");
    }
}

#[test]
fn baslik_tek_satir_ve_harf_sinirinda_kesiliyor() {
    assert_eq!(clean_title("  Ödeme\n\tekranı \u{1b} düzelt "), Some("Ödeme ekranı düzelt".into()));
    assert_eq!(clean_title(" \n "), None);
    // Bayt sinirinda kesmek cok baytli harfte panikler; panik uygulamayi kapatir.
    let uzun = clean_title(&"şı".repeat(200)).unwrap();
    assert_eq!(uzun.chars().count(), 160);
    assert!(uzun.ends_with('…'));
}

// ------------------------------------------------------------------ Claude

fn user(text: &str, at: &str) -> Value {
    json!({"type": "user", "cwd": "/w/proje", "gitBranch": "main", "entrypoint": "cli",
           "isSidechain": false, "timestamp": at, "message": {"role": "user", "content": text}})
}

fn claude_file(dir: &Dir, id: &str, rows: &[Value]) {
    dir.lines(&format!("claude/projects/-w-proje/{id}.jsonl"), rows);
}

#[test]
fn claude_oturumu_okunuyor() {
    let d = Dir::new("claude");
    claude_file(&d, A, &[
        json!({"type": "queue-operation", "timestamp": "2026-10-11T08:00:00Z"}),
        user("Giriş ekranını düzelt", "2026-10-11T08:00:05Z"),
        json!({"type": "assistant", "timestamp": "2026-10-11T08:01:00Z", "message": {"content": []}}),
        json!({"type": "last-prompt", "lastPrompt": "teşekkürler"}),
    ]);
    let list = all(&d.roots());
    assert_eq!(list.len(), 1);
    let s = &list[0];
    assert_eq!((s.tool, s.id.as_str(), s.origin), (Tool::Claude, A, Origin::Terminal));
    assert_eq!(s.title.as_deref(), Some("Giriş ekranını düzelt"));
    assert_eq!((s.cwd.as_str(), s.branch.as_deref()), ("/w/proje", Some("main")));
    assert_eq!(s.created_at, ms("2026-10-11T08:00:00Z"));
    assert_eq!(s.updated_at, ms("2026-10-11T08:01:00Z"));
}

#[test]
fn claude_basligi_kullanicinin_verdigi_addan_basliyor() {
    // Sira: `/rename` > ajan adi > uretilen baslik > ozet > ilk istem. Her
    // turun SON satiri gecerli: ad sonradan degisebiliyor.
    let d = Dir::new("claude-ad");
    let satirlar = [
        user("ilk istem", "2026-10-11T08:00:00Z"),
        json!({"type": "summary", "summary": "Özet"}),
        json!({"type": "ai-title", "aiTitle": "Eski başlık"}),
        json!({"type": "ai-title", "aiTitle": "Üretilen başlık"}),
        json!({"type": "agent-name", "agentName": "ajan"}),
        json!({"type": "custom-title", "customTitle": "Benim adım"}),
    ];
    for (kac, beklenen) in [(1, "ilk istem"), (2, "Özet"), (4, "Üretilen başlık"), (5, "ajan"), (6, "Benim adım")] {
        claude_file(&d, A, &satirlar[..kac]);
        assert_eq!(all(&d.roots())[0].title.as_deref(), Some(beklenen), "{kac} satir");
    }
}

#[test]
fn claude_ilk_istemi_aracin_ekledigi_metin_degil() {
    let d = Dir::new("claude-istem");
    let mut meta = user("Devam özeti", "2026-10-11T08:00:00Z");
    meta["isMeta"] = json!(true);
    let mut sonuc = user("", "2026-10-11T08:00:02Z");
    sonuc["message"]["content"] = json!([{"type": "tool_result", "content": "çıktı"}]);
    let mut parcali = user("", "2026-10-11T08:00:03Z");
    parcali["message"]["content"] = json!([
        {"type": "text", "text": "<system-reminder>not</system-reminder>"},
        {"type": "text", "text": "Asıl istem"},
    ]);
    claude_file(&d, A, &[
        meta,
        user("<command-name>/clear</command-name>", "2026-10-11T08:00:01Z"),
        sonuc,
        parcali,
    ]);
    // Yalnizca egik cizgi komutu yazilmissa onun adi.
    claude_file(&d, B, &[user("<command-name>/init</command-name><command-args></command-args>", "2026-10-10T08:00:00Z")]);
    let adlar: Vec<_> = all(&d.roots()).into_iter().map(|s| s.title.unwrap()).collect();
    assert_eq!(adlar, ["Asıl istem", "/init"]);
}

#[test]
fn claude_oturumunun_nerede_acildigi_ayirt_ediliyor() {
    // Masaustu uygulamasi ve IDE ayni klasore yaziyor; betiklerin actigi
    // (`claude -p`, SDK) ve alt ajan kayitlari hic listelenmiyor.
    let d = Dir::new("claude-koken");
    let oturum = |entry: &str| {
        let mut row = user("x", "2026-10-11T08:00:00Z");
        row["entrypoint"] = json!(entry);
        row
    };
    for (entry, beklenen) in [
        ("cli", Some(Origin::Terminal)),
        ("claude-desktop", Some(Origin::App)),
        ("claude-vscode", Some(Origin::App)),
        ("sdk-cli", None),
        ("sdk-ts", None),
    ] {
        claude_file(&d, A, &[oturum(entry), json!({"type": "assistant", "timestamp": "2026-10-11T08:00:01Z", "k": entry})]);
        assert_eq!(all(&d.roots()).first().map(|s| s.origin), beklenen, "{entry}");
    }

    // Masaustunde baslamis, terminalde surdurulmus: terminalin de oturumu.
    claude_file(&d, A, &[oturum("claude-desktop"), oturum("cli")]);
    assert_eq!(all(&d.roots())[0].origin, Origin::Terminal);

    // Isin session'i; sonradan bir sekmede surdurulse de.
    let mut arka = oturum("cli");
    arka["sessionKind"] = json!("bg");
    let ad = json!({"type": "custom-title", "customTitle": "N-Terminal: Ödeme formu", "sessionId": A});
    claude_file(&d, A, &[arka, oturum("cli"), ad.clone()]);
    let is = all(&d.roots()).remove(0);
    assert_eq!((is.origin, is.title.as_deref()), (Origin::Background, Some("Ödeme formu")));
    // Kullanicinin kendi verdigi ad oldugu gibi.
    claude_file(&d, A, &[oturum("cli"), ad]);
    assert_eq!(all(&d.roots())[0].title.as_deref(), Some("N-Terminal: Ödeme formu"));

    let mut yan = oturum("cli");
    yan["isSidechain"] = json!(true);
    claude_file(&d, A, &[yan]);
    assert!(all(&d.roots()).is_empty(), "alt ajan kaydi");
}

#[test]
fn claude_bos_ve_yabanci_dosyalar_atlaniyor() {
    let d = Dir::new("claude-bos");
    claude_file(&d, A, &[json!({"type": "ai-title", "aiTitle": "Mesajsız"})]);
    d.lines("claude/projects/-w-proje/agent-abc.jsonl", &[user("alt ajan", "2026-10-11T08:00:00Z")]);
    d.lines(&format!("claude/projects/-w-proje/{B}/subagents/agent-1.jsonl"), &[user("x", "2026-10-11T08:00:00Z")]);
    d.write("claude/projects/-w-proje/notlar.txt", "x");
    d.write(&format!("claude/projects/-w-proje/{B}.jsonl"), "bozuk satir\n{\"yarim\":");
    let sonuc = scan(&d.roots(), &[], None).unwrap();
    assert!(sonuc.sessions.is_empty(), "{:?}", sonuc.sessions);
    assert_eq!(sonuc.tools, [Tool::Claude]);
}

#[test]
fn claude_klasoru_dosyanin_durdugu_klasorden_seciliyor() {
    // Oturum worktree'ye gecip donmus: ilk satir baska bir klasorde. Kayit
    // `-w-proje` altinda duruyorsa ait oldugu yer `/w/proje`.
    let d = Dir::new("claude-klasor");
    let mut once = user("x", "2026-10-11T08:00:00Z");
    once["cwd"] = json!("/w/baska");
    claude_file(&d, A, &[once, user("y", "2026-10-11T08:00:01Z")]);
    assert_eq!(all(&d.roots())[0].cwd, "/w/proje");
}

#[test]
fn claude_uzun_kaydinin_iki_ucu_yetiyor() {
    // Bas 64 KB'ye sigmayan bir ilk satir (yapistirilmis gorsel) ve ortasi
    // megabaytlarca olan bir konusma: ad ve son zaman yine bulunuyor.
    let d = Dir::new("claude-uzun");
    let dolgu = "x".repeat(300 * 1024);
    let mut satirlar = vec![
        json!({"type": "file-history-snapshot", "data": dolgu}),
        user("Uzun konuşma", "2026-10-11T08:00:00Z"),
    ];
    for _ in 0..6 {
        satirlar.push(json!({"type": "assistant", "timestamp": "2026-10-11T08:30:00Z", "message": {"content": dolgu}}));
    }
    satirlar.push(json!({"type": "assistant", "timestamp": "2026-10-11T09:00:00Z"}));
    claude_file(&d, A, &satirlar);
    let s = &all(&d.roots())[0];
    assert_eq!(s.title.as_deref(), Some("Uzun konuşma"));
    assert_eq!(s.updated_at, ms("2026-10-11T09:00:00Z"));
}

#[test]
fn claude_bastan_okunamayan_istem_kuyruktan_tamamlaniyor() {
    // OLCULDU: ilk istemi dev bir gorsel olan masaustu oturumunda bastan okunan
    // 4 MB'de mesaj satiri yoktu; acildigi yer bilinmediginden terminalde
    // acilmis sayilip gizlenmiyordu.
    let d = Dir::new("claude-dev");
    let mut dev = user("x", "2026-10-11T08:00:00Z");
    dev["entrypoint"] = json!("claude-desktop");
    dev["message"]["content"] = json!("x".repeat(5 * 1024 * 1024));
    let mut son = user("Sonraki istem", "2026-10-11T08:10:00Z");
    son["entrypoint"] = json!("claude-desktop");
    claude_file(&d, A, &[json!({"type": "attachment", "cwd": "/w/proje", "timestamp": "2026-10-11T07:59:59Z"}), dev, son]);
    let s = all(&d.roots()).remove(0);
    assert_eq!((s.origin, s.cwd.as_str()), (Origin::App, "/w/proje"));
    assert_eq!(s.created_at, ms("2026-10-11T07:59:59Z"));
}

#[test]
fn claude_catali_kendi_yasinda() {
    // Catal eski mesajlari eski zamanlariyla kopyaliyor: ilk satirin zamani
    // ASIL oturumun yasi. Listede onun yanina degil en uste gelmeli.
    let d = Dir::new("claude-catal");
    let mut eski = user("eski", "2020-01-01T00:00:00Z");
    eski["forkedFrom"] = json!({"sessionId": B});
    claude_file(&d, A, &[eski, user("yeni", "2999-01-01T00:00:00Z")]);
    let created = all(&d.roots())[0].created_at;
    assert!(created > ms("2025-01-01T00:00:00Z"), "catal asil oturumun yasinda: {created}");
}

// ------------------------------------------------------------------- Codex

fn codex_meta(id: &str, source: Value) -> Value {
    json!({"timestamp": "2026-11-02T10:00:00.500Z", "type": "session_meta", "payload": {
        "id": id, "timestamp": "2026-11-02T10:00:00.000Z", "cwd": "/w/proje", "originator": "codex_cli_rs",
        "source": source, "git": {"branch": "main"}, "base_instructions": {"text": "t".repeat(90 * 1024)}}})
}

fn codex_user(text: &str) -> Value {
    json!({"timestamp": "2026-11-02T10:00:09.000Z", "type": "event_msg",
           "payload": {"type": "user_message", "message": text}})
}

fn codex_path(id: &str) -> String {
    format!("codex/sessions/2026/11/02/rollout-2026-11-02T10-00-00-{id}.jsonl")
}

#[test]
fn codex_oturumu_ve_verilen_adi_okunuyor() {
    let d = Dir::new("codex");
    d.lines(&codex_path(A), &[
        codex_meta(A, json!("cli")),
        // Codex'in ekledigi baglam istem degil.
        json!({"timestamp": "2026-11-02T10:00:01Z", "type": "response_item", "payload": {"type": "message", "role": "user",
               "content": [{"type": "input_text", "text": "<environment_context>\n  <cwd>/w/proje</cwd>\n</environment_context>"}]}}),
        codex_user("Testleri hızlandır"),
        json!({"timestamp": "2026-11-02T10:05:00Z", "type": "event_msg", "payload": {"type": "agent_message", "message": "tamam"}}),
    ]);
    let s = all(&d.roots()).remove(0);
    assert_eq!((s.tool, s.id.as_str(), s.origin), (Tool::Codex, A, Origin::Terminal));
    assert_eq!(s.title.as_deref(), Some("Testleri hızlandır"));
    assert_eq!((s.cwd.as_str(), s.branch.as_deref()), ("/w/proje", Some("main")));
    assert_eq!((s.created_at, s.updated_at), (ms("2026-11-02T10:00:00Z"), ms("2026-11-02T10:05:00Z")));

    // Ad ayri dosyada; kimligin SON satiri gecerli.
    d.lines("codex/session_index.jsonl", &[
        json!({"id": A, "thread_name": "eski ad"}),
        json!({"id": B, "thread_name": "baska oturum"}),
        json!({"id": A, "thread_name": "Test hızı"}),
    ]);
    assert_eq!(all(&d.roots())[0].title.as_deref(), Some("Test hızı"));
}

#[test]
fn codex_kaynagi_terminal_mi_uygulama_mi() {
    let d = Dir::new("codex-kaynak");
    for (source, beklenen) in [
        (json!("cli"), Some(Origin::Terminal)),
        (json!("vscode"), Some(Origin::App)),
        (Value::Null, Some(Origin::App)),
        (json!({"custom": "atlas"}), Some(Origin::App)),
        (json!("exec"), None),
        (json!("mcp"), None),
        (json!({"subagent": "review"}), None),
    ] {
        d.lines(&codex_path(A), &[codex_meta(A, source.clone()), codex_user("x"), json!({"k": source})]);
        assert_eq!(all(&d.roots()).first().map(|s| s.origin), beklenen, "{source}");
    }
    let mut alt = codex_meta(A, json!("cli"));
    alt["payload"]["thread_source"] = json!("subagent");
    d.lines(&codex_path(A), &[alt, codex_user("x")]);
    assert!(all(&d.roots()).is_empty(), "alt ajan");
}

#[test]
fn codex_istemi_ide_baglamindan_ayriliyor() {
    let d = Dir::new("codex-ide");
    d.lines(&codex_path(A), &[
        codex_meta(A, json!("vscode")),
        codex_user("# Context from my IDE setup:\n\n## Open tabs:\n- a.ts\n\n## My request for Codex:\nHatayı bul"),
    ]);
    // Yeni kayitlar istemi `item_completed` olarak yaziyor.
    d.lines(&codex_path(B), &[
        codex_meta(B, json!("cli")),
        json!({"timestamp": "2026-11-02T10:00:09Z", "type": "event_msg", "payload": {"type": "item_completed",
               "item": {"type": "UserMessage", "content": [{"type": "text", "text": "Yeni biçim"}]}}}),
    ]);
    let mut adlar: Vec<_> = all(&d.roots()).into_iter().map(|s| s.title.unwrap()).collect();
    adlar.sort();
    assert_eq!(adlar, ["Hatayı bul", "Yeni biçim"]);
}

#[test]
fn codex_istemsiz_kayit_listelenmiyor() {
    let d = Dir::new("codex-bos");
    d.lines(&codex_path(A), &[codex_meta(A, json!("cli"))]);
    assert!(all(&d.roots()).is_empty());
    // Yalnizca gorsel gonderilmis: metin yok ama oturum var.
    let mut gorsel = codex_user("");
    gorsel["payload"]["images"] = json!(["data:image/png;base64,AAAA"]);
    d.lines(&codex_path(A), &[codex_meta(A, json!("cli")), gorsel]);
    assert_eq!(all(&d.roots())[0].title, None);
}

// ------------------------------------------------------------------ Gemini

fn gemini_rows(id: &str) -> Vec<Value> {
    vec![
        json!({"sessionId": id, "projectHash": "h", "startTime": "2026-11-03T09:00:00.000Z",
               "lastUpdated": "2026-11-03T09:00:00.000Z", "kind": "main"}),
        json!({"id": "1", "timestamp": "2026-11-03T09:00:04.000Z", "type": "user", "content": "/chat list"}),
        json!({"id": "2", "timestamp": "2026-11-03T09:00:10.000Z", "type": "user", "content": [{"text": "Raporu yaz"}]}),
        json!({"id": "3", "timestamp": "2026-11-03T09:02:00.000Z", "type": "gemini", "content": "tamam"}),
    ]
}

#[test]
fn gemini_oturumunun_projesi_klasorden_geliyor() {
    let d = Dir::new("gemini");
    d.write("gemini/tmp/proje/.project_root", "/w/proje\n");
    d.lines("gemini/tmp/proje/chats/session-2026-11-03T09-00-11111111.jsonl", &gemini_rows(A));
    // Isaret dosyasi olmayan proje `projects.json`dan.
    d.write("gemini/projects.json", &json!({"projects": {"/w/oteki": "oteki"}}).to_string());
    d.lines("gemini/tmp/oteki/chats/session-2026-11-03T09-00-22222222.jsonl", &gemini_rows(B));
    // Projesi bilinmeyen (eski ozet adi) oturum hicbir gruba ait olamaz.
    d.lines("gemini/tmp/0123abcd/chats/session-2026-11-03T09-00-33333333.jsonl", &gemini_rows(A));

    let mut list = all(&d.roots());
    list.sort_by(|a, b| a.id.cmp(&b.id));
    let yer: Vec<_> = list.iter().map(|s| (s.id.as_str(), s.cwd.as_str())).collect();
    assert_eq!(yer, [(A, "/w/proje"), (B, "/w/oteki")]);
    assert_eq!(list[0].title.as_deref(), Some("Raporu yaz"));
    assert_eq!(list[0].created_at, ms("2026-11-03T09:00:00Z"));
    assert_eq!(list[0].updated_at, ms("2026-11-03T09:02:00Z"));
}

#[test]
fn gemini_ozeti_ve_eski_bicim() {
    let d = Dir::new("gemini-ozet");
    d.write("gemini/tmp/proje/.project_root", "/w/proje");
    let mut rows = gemini_rows(A);
    rows.push(json!({"$set": {"summary": "Aylık rapor", "lastUpdated": "2026-11-03T10:00:00.000Z"}}));
    d.lines("gemini/tmp/proje/chats/session-2026-11-03T09-00-11111111.jsonl", &rows);
    // Eski surum: tek JSON nesnesi, `messages` dizisiyle.
    let mut eski = gemini_rows(B).remove(0);
    eski["messages"] = json!(gemini_rows(B)[1..]);
    d.write("gemini/tmp/proje/chats/session-2026-11-02T09-00-22222222.json", &eski.to_string());

    let mut list = all(&d.roots());
    list.sort_by(|a, b| a.id.cmp(&b.id));
    assert_eq!(list[0].title.as_deref(), Some("Aylık rapor"));
    assert_eq!(list[0].updated_at, ms("2026-11-03T10:00:00Z"));
    assert_eq!((list[1].id.as_str(), list[1].title.as_deref()), (B, Some("Raporu yaz")));
}

#[test]
fn gemini_ide_ve_alt_ajan_kayitlari_atlaniyor() {
    let d = Dir::new("gemini-ide");
    d.write("gemini/tmp/proje/.project_root", "/w/proje");
    // Olculen makinede bu dosyalardan 7987 tane vardi; hepsi IDE sunucusunun.
    d.lines("gemini/tmp/proje/chats/session-2026-11-03T09-00-a2a-serv.jsonl", &gemini_rows(A));
    let mut alt = gemini_rows(B);
    alt[0]["kind"] = json!("subagent");
    d.lines("gemini/tmp/proje/chats/session-2026-11-03T09-01-22222222.jsonl", &alt);
    d.lines(&format!("gemini/tmp/proje/chats/{A}/{B}.jsonl"), &gemini_rows(B));
    assert!(all(&d.roots()).is_empty());
}

// -------------------------------------------------------------------- Grok

fn grok_summary() -> Value {
    json!({"info": {"id": A, "cwd": "/w/proje"}, "session_summary": "ilk istem", "generated_title": "Grok başlığı",
           "created_at": "2026-11-04T12:00:00.123456Z", "updated_at": "2026-11-04T12:30:00Z",
           "last_active_at": "2026-11-04T12:45:00Z", "num_messages": 4, "num_chat_messages": 6, "head_branch": "main"})
}

#[test]
fn grok_oturumu_okunuyor() {
    let d = Dir::new("grok");
    let path = format!("grok/sessions/%2Fw%2Fproje/{A}/summary.json");
    d.write(&path, &grok_summary().to_string());
    let s = all(&d.roots()).remove(0);
    assert_eq!((s.tool, s.id.as_str(), s.cwd.as_str()), (Tool::Grok, A, "/w/proje"));
    assert_eq!(s.title.as_deref(), Some("Grok başlığı"));
    assert_eq!((s.created_at, s.updated_at), (ms("2026-11-04T12:00:00.123Z"), ms("2026-11-04T12:45:00Z")));

    // Worktree'de acilan oturum asil projesinin.
    let mut agac = grok_summary();
    agac["info"]["cwd"] = json!("/w/agaclar/x");
    agac["source_workspace_dir"] = json!("/w/proje");
    d.write(&path, &agac.to_string());
    assert_eq!(all(&d.roots())[0].cwd, "/w/proje");
}

#[test]
fn grok_gizli_ve_bos_oturumlari_atlaniyor() {
    let d = Dir::new("grok-gizli");
    let path = format!("grok/sessions/p/{A}/summary.json");
    let degistir = |alanlar: &[(&str, Value)]| {
        let mut s = grok_summary();
        for (k, v) in alanlar {
            s[*k] = v.clone();
        }
        d.write(&path, &s.to_string());
        all(&d.roots()).len()
    };
    assert_eq!(degistir(&[("hidden", json!(true))]), 0);
    assert_eq!(degistir(&[("session_kind", json!("subagent_fork"))]), 0);
    assert_eq!(degistir(&[("session_kind", json!("headless"))]), 0);
    let bos = [("generated_title", Value::Null), ("session_summary", json!("")), ("num_messages", json!(0)), ("num_chat_messages", json!(0))];
    assert_eq!(degistir(&bos), 0);
    assert_eq!(degistir(&[("session_kind", json!("fork"))]), 1);
}

// -------------------------------------------------------------------- Qwen

#[test]
fn qwen_oturumu_okunuyor() {
    let d = Dir::new("qwen");
    let satir = |extra: Value| {
        let mut r = json!({"uuid": "u", "parentUuid": null, "sessionId": A, "timestamp": "2026-11-05T07:00:00.000Z",
                           "type": "user", "cwd": "/w/proje", "version": "1", "gitBranch": "main"});
        for (k, v) in extra.as_object().unwrap() {
            r[k] = v.clone();
        }
        r
    };
    let path = format!("qwen/projects/-w-proje/chats/{A}.jsonl");
    let bildirim = satir(json!({"subtype": "notification", "message": {"parts": [{"text": "bildirim"}]}}));
    let istem = satir(json!({"message": {"role": "user", "parts": [{"text": "Belgeleri güncelle"}]}}));
    let cevap = satir(json!({"type": "assistant", "timestamp": "2026-11-05T07:03:00.000Z"}));
    d.lines(&path, &[bildirim.clone(), istem.clone(), cevap.clone()]);
    let s = all(&d.roots()).remove(0);
    assert_eq!((s.tool, s.id.as_str(), s.title.as_deref()), (Tool::Qwen, A, Some("Belgeleri güncelle")));
    assert_eq!((s.created_at, s.updated_at), (ms("2026-11-05T07:00:00Z"), ms("2026-11-05T07:03:00Z")));

    let ad = satir(json!({"type": "system", "subtype": "custom_title", "systemPayload": {"customTitle": "Belgeler"}}));
    d.lines(&path, &[istem.clone(), ad]);
    assert_eq!(all(&d.roots())[0].title.as_deref(), Some("Belgeler"));

    // Zamanlanmis isin ya da baska bir oturumun actigi kayit.
    let kaynak = satir(json!({"type": "system", "subtype": "session_source", "systemPayload": {"sourceType": "schedule"}}));
    d.lines(&path, &[kaynak, istem]);
    assert!(all(&d.roots()).is_empty());
}

// ------------------------------------------------------------------- proje

fn key(path: &Path) -> String {
    path_key(&std::fs::canonicalize(path).unwrap())
}

#[test]
fn proje_git_deposunun_koku() {
    let d = Dir::new("proje");
    d.dir("repo/.git");
    let alt = d.dir("repo/src/lib");
    let at = locate(&alt);
    assert_eq!(at.root_key, Some(key(&d.0.join("repo"))));
    assert_eq!(at.folder_key, key(&alt));
    // Ic ice depoda en yakini.
    d.dir("repo/vendor/ic/.git");
    assert_eq!(locate(&d.dir("repo/vendor/ic/src")).root_key, Some(key(&d.0.join("repo/vendor/ic"))));
}

#[test]
fn depo_olmayan_klasor_yalnizca_kendisi() {
    // `~/Work`de acik bir sekme altindaki butun projelerin oturumlarini
    // gostermemeli; tersine, projedeki oturum da `~/Work`e ait degil.
    let d = Dir::new("depo-degil");
    let ust = d.dir("is");
    let alt = d.dir("is/notlar");
    assert_eq!(locate(&ust).root_key, Some(key(&ust)));
    assert_eq!(locate(&alt).root_key, Some(key(&alt)));
}

#[test]
fn calisma_agaci_ana_projenin_alt_modul_kendisinin() {
    let d = Dir::new("agac");
    let git = d.dir("repo/.git/worktrees/deneme");
    d.dir("repo/.git/modules/kutuphane");
    d.write("agaclar/deneme/.git", &format!("gitdir: {}\n", git.display()));
    d.write("repo/kutuphane/.git", "gitdir: ../.git/modules/kutuphane\n");
    let repo = Some(key(&d.0.join("repo")));
    assert_eq!(locate(&d.0.join("agaclar/deneme")).root_key, repo);
    assert_eq!(locate(&d.0.join("repo/kutuphane")).root_key, Some(key(&d.0.join("repo/kutuphane"))));
    // Kaldirilmis worktree: klasor yok, en yakin var olan ust deponun icinde.
    let silinmis = locate(&d.0.join("repo/.claude/worktrees/silinmis"));
    assert_eq!((silinmis.root_key, silinmis.missing), (repo, true));
    assert!(!locate(&d.0.join("repo")).missing);
}

#[test]
fn ag_konumunu_gosteren_git_dosyasi_izlenmiyor() {
    let d = Dir::new("agac-ag");
    let dosya = d.0.join("klasor/.git");
    for hedef in ["//sunucu.invalid/pay/repo/.git/worktrees/x", r"\\sunucu.invalid\pay\repo\.git\worktrees\x"] {
        d.write("klasor/.git", &format!("gitdir: {hedef}\n"));
        assert_eq!(worktree_main(&dosya), None, "{hedef}");
    }
    let git = d.dir("repo/.git/worktrees/x");
    d.write("klasor/.git", &format!("gitdir: {}\n", git.display()));
    assert_eq!(worktree_main(&dosya), Some(d.0.join("repo")));
}

#[test]
fn ev_klasoru_ve_ustleri_proje_degil() {
    // Ev klasorunde dotfiles deposu olsa da: yoksa altindaki depo olmayan her
    // klasor ayni "projeye" duser ve oturumlar karisirdi.
    let d = Dir::new("ev");
    let ev = d.dir("ev");
    d.dir("ev/.git");
    assert_eq!(project_root(&ev, Some(&ev)), None);
    assert_eq!(project_root(&d.0, Some(&ev)), None);
    assert_eq!(project_root(Path::new("/"), Some(&ev)), None);
    let alt = d.dir("ev/belgeler");
    assert_eq!(project_root(&alt, Some(&ev)), Some(alt.clone()));
    // Worktree'nin ana deposu ev klasoruyse kendisi sayiliyor.
    let git = d.dir("ev/.git/worktrees/x");
    d.write("ev/agac/.git", &format!("gitdir: {}", git.display()));
    let agac = d.0.join("ev/agac");
    assert_eq!(project_root(&agac, Some(&ev)), Some(agac.clone()));
}

#[cfg(unix)]
#[test]
fn sembolik_bagli_klasor_ayni_proje() {
    // Kabuk `$PWD`yi yazildigi gibi bildiriyor, arac cekirdegin verdigi yolu.
    let d = Dir::new("bag");
    d.dir("asil/.git");
    std::os::unix::fs::symlink(d.0.join("asil"), d.0.join("bag")).unwrap();
    assert_eq!(locate(&d.0.join("bag")), locate(&d.0.join("asil")));
    // Klasor silinmis olsa da bagli ust cozuluyor.
    assert_eq!(locate(&d.0.join("bag/yok/alt")).folder_key, format!("{}/yok/alt", key(&d.0.join("asil"))));
}

/// Yanit vermeyen paylasim beklenmiyor ve bir daha sorulmuyor; gec gelen yanit
/// sonraki soruda isliyor.
#[test]
fn susan_paylasim_beklenmiyor() {
    static SUNUCU: Mutex<()> = Mutex::new(());
    static SORULDU: AtomicU32 = AtomicU32::new(0);
    let sor = |_: &Path| {
        SORULDU.fetch_add(1, Ordering::SeqCst);
        drop(SUNUCU.lock());
        true
    };
    let pay = || PathBuf::from("deneme-susan");
    let kisa = Duration::from_millis(20);

    let susuyor = SUNUCU.lock();
    assert!(!share_open(pay(), kisa, sor));
    assert!(!share_open(pay(), kisa, sor));
    drop(susuyor);
    assert!(share_open(pay(), Duration::from_secs(30), sor), "gec yanit gorulmedi");
    assert!(share_open(pay(), kisa, sor));
    assert_eq!(SORULDU.load(Ordering::SeqCst), 1, "ayni paylasim yeniden soruldu");

    assert!(!share_open(PathBuf::from("deneme-yok"), Duration::from_secs(30), |_| false));
}

/// HATA: kapali sunucudaki tek bir sekme Sessions listesini 42 sn bekletiyordu.
///
/// Adres belgeler icin ayrilmis (RFC 5737), orada kimse yok. Klasorun kimligi
/// yine yazildigi gibi: sunucu donunce ayni projeye dusuyor.
#[test]
#[cfg(windows)]
fn kapali_sunucudaki_klasor_taramayi_bekletmiyor() {
    let basla = Instant::now();
    let at = locate(Path::new(r"\\192.0.2.7\pay\Proje"));
    assert!(basla.elapsed() < Duration::from_secs(15), "{:?} surdu", basla.elapsed());
    assert!(at.missing);
    assert_eq!(at.folder_key, "//192.0.2.7/pay/proje");
    assert_eq!(at.root_key.as_deref(), Some("//192.0.2.7/pay/proje"));
    // Paylasimin kendisi proje degil, tipki surucu koku gibi.
    assert_eq!(locate(Path::new(r"\\192.0.2.7\pay")).root_key, None);
}

#[test]
#[cfg(windows)]
fn ag_paylasimi_yoldan_cikariliyor() {
    for (yol, pay) in [
        (r"\\sunucu\pay\proje\alt", Some(r"\\sunucu\pay\")),
        ("//sunucu/pay/proje", Some(r"\\sunucu\pay\")),
        (r"\\?\UNC\sunucu\pay\proje", Some(r"\\?\UNC\sunucu\pay\")),
        (r"C:\proje", None),
        (r"\\?\C:\proje", None),
        ("/home/ali", None),
        ("///sunucu/pay", None),
    ] {
        assert_eq!(share_of(Path::new(yol)), pay.map(PathBuf::from), "{yol}");
    }
}

// ------------------------------------------------------------------ tarama

#[test]
fn tarama_en_yeni_acilandan_siraliyor_ve_degismediyse_susuyor() {
    let d = Dir::new("tarama");
    let repo = d.dir("repo");
    d.dir("repo/.git");
    let satir = |at: &str| {
        let mut r = user("x", at);
        r["cwd"] = json!(repo);
        r
    };
    claude_file(&d, A, &[satir("2026-10-01T00:00:00Z"), satir("2026-12-01T00:00:00Z")]);
    claude_file(&d, B, &[satir("2026-11-01T00:00:00Z")]);

    let klasorler = [repo.to_string_lossy().to_string()];
    let ilk = scan(&d.roots(), &klasorler, None).unwrap();
    // A daha SONRA kullanilmis ama daha once acilmis: sira acilisa gore,
    // surdurulen oturumun yeri degismiyor.
    let sira: Vec<_> = ilk.sessions.iter().map(|s| s.id.as_str()).collect();
    assert_eq!(sira, [B, A]);
    assert_eq!(ilk.tools, [Tool::Claude]);
    assert_eq!(ilk.folders[0].root_key, ilk.sessions[0].root_key);

    assert_eq!(scan(&d.roots(), &klasorler, Some(&ilk.revision)), None, "degisen bir sey yok");
    claude_file(&d, B, &[satir("2026-11-01T00:00:00Z"), json!({"type": "custom-title", "customTitle": "Yeni ad"})]);
    let sonra = scan(&d.roots(), &klasorler, Some(&ilk.revision)).expect("degisiklik gorulmeli");
    assert_eq!(sonra.sessions[0].title.as_deref(), Some("Yeni ad"));
}

#[test]
fn iki_dosyadaki_ayni_oturum_tek_satir() {
    // Baska bir klasore tasinan oturumun eski dosyasi kalabiliyor: en son
    // yazilanin bilgisi, ilk acilisin YERI.
    let d = Dir::new("cift");
    claude_file(&d, A, &[user("eski", "2026-10-01T00:00:00Z")]);
    let mut yeni = user("yeni", "2026-11-01T00:00:00Z");
    yeni["cwd"] = json!("/w/tasindi");
    d.lines(&format!("claude/projects/-w-tasindi/{A}.jsonl"), &[yeni]);
    let list = all(&d.roots());
    assert_eq!(list.len(), 1);
    assert_eq!((list[0].cwd.as_str(), list[0].title.as_deref()), ("/w/tasindi", Some("yeni")));
    assert_eq!(list[0].created_at, ms("2026-10-01T00:00:00Z"));
}

#[test]
fn kaydi_olmayan_makinede_liste_bos() {
    let d = Dir::new("yok");
    let sonuc = scan(&d.roots(), &["/yok/boyle/yer".into()], None).unwrap();
    assert!(sonuc.tools.is_empty() && sonuc.sessions.is_empty());
    assert_eq!(sonuc.folders.len(), 1);
}

// --------------------------------------------------------- calisan oturum

fn proc(pid: u32, name: &str, started_at: Option<i64>) -> Proc {
    Proc { pid, name: name.into(), started_at, order: 0 }
}

/// Sahte surec bilgisi: hep ayni komut satiri ve klasor.
#[derive(Default)]
struct Sahte {
    args: Vec<String>,
    cwd: Option<PathBuf>,
}

impl ProcDetails for Sahte {
    fn args(&self, _: u32) -> Vec<String> {
        self.args.clone()
    }

    fn cwd(&self, _: u32) -> Option<PathBuf> {
        self.cwd.clone()
    }
}

#[test]
fn claude_acik_oturumunu_pid_dosyasindan_buluyor() {
    let d = Dir::new("claude-pid");
    let kayit = |started: i64, id: &str| {
        d.write("claude/sessions/700.json", &json!({"pid": 700, "sessionId": id, "startedAt": started}).to_string());
    };
    let procs = [proc(600, "zsh", Some(1_000)), proc(700, "2.1.291", Some(50_000))];
    let bul = || running(&d.roots(), "tab-1", &procs, &Sahte::default());

    // Surecin adi surum numarasi olabiliyor; taniyan sey kayit.
    kayit(50_400, A);
    let r = bul().expect("bulunamadi");
    assert_eq!((r.tab_id.as_str(), r.tool, r.session_id.as_deref()), ("tab-1", Tool::Claude, Some(A)));
    // `/clear` yeni oturum aciyor: ayni surec, yeni kimlik.
    kayit(50_400, B);
    assert_eq!(bul().unwrap().session_id.as_deref(), Some(B));
    // Coken bir Claude'dan kalma dosya, pid sonradan baska surece verilmis.
    kayit(10_000, A);
    assert_eq!(bul(), None);
    // Kabuga girecek kimlik dosyadan geliyor; bozuksa yok sayiliyor.
    kayit(50_400, "x; rm -rf ~");
    assert_eq!(bul(), None);
}

#[test]
fn baslangici_bilinmeyen_surecte_ad_denetleniyor() {
    // Windows'ta surecin baslangici okunmuyor.
    let d = Dir::new("claude-win");
    d.write("claude/sessions/700.json", &json!({"pid": 700, "sessionId": A, "startedAt": 5}).to_string());
    let bul = |name: &str| running(&d.roots(), "t", &[proc(700, name, None)], &Sahte::default());
    assert_eq!(bul("claude.exe").unwrap().session_id.as_deref(), Some(A));
    assert_eq!(bul("vim.exe"), None);
}

#[test]
fn grok_acik_oturumunu_listeden_buluyor() {
    let d = Dir::new("grok-pid");
    d.write("grok/active_sessions.json", &json!([
        {"session_id": B, "pid": 1, "cwd": "/w", "opened_at": "2026-11-04T12:00:00Z"},
        {"session_id": A, "pid": 800, "cwd": "/w", "opened_at": "2026-11-04T12:00:00Z"},
    ]).to_string());
    let basladi = Some(ms("2026-11-04T11:59:59Z"));
    let r = running(&d.roots(), "t", &[proc(800, "grok", basladi)], &Sahte::default()).unwrap();
    assert_eq!((r.tool, r.session_id.as_deref()), (Tool::Grok, Some(A)));
}

#[test]
fn arac_surecten_taniniyor() {
    let d = Dir::new("surec");
    let bul = |name: &str, args: &[&str]| {
        let bilgi = Sahte { args: args.iter().map(|a| a.to_string()).collect(), cwd: None };
        running(&d.roots(), "t", &[proc(9, name, Some(1))], &bilgi).map(|r| r.tool)
    };
    assert_eq!(bul("codex", &[]), Some(Tool::Codex));
    assert_eq!(bul("node", &["node", "--no-warnings=x", "/opt/homebrew/bin/gemini"]), Some(Tool::Gemini));
    assert_eq!(bul("node", &["/usr/bin/node", "/x/bin/qwen", "--yolo"]), Some(Tool::Qwen));
    assert_eq!(bul("2.1.291", &["claude", "--resume"]), Some(Tool::Claude));
    // Dosya adi olarak gecen "claude" arac degil.
    assert_eq!(bul("vim", &["vim", "claude"]), None);
    assert_eq!(bul("node", &["node", "server.js", "gemini"]), None);
    assert_eq!(bul("zsh", &[]), None);
}

#[test]
fn aracin_klasoru_surecten_okunuyor() {
    // `cd proje && codex`: kabuk yeni klasoru ancak komut bitince bildiriyor,
    // sekmenin klasoru o ana kadar eski. Oturumu sekmeye baglayan sey aracin
    // KENDI klasoru.
    let d = Dir::new("surec-klasor");
    let proje = d.dir("proje");
    let bilgi = Sahte { args: Vec::new(), cwd: Some(proje.clone()) };
    let r = running(&d.roots(), "t", &[proc(9, "codex", Some(1))], &bilgi).unwrap();
    assert_eq!((r.session_id, r.folder_key), (None, Some(key(&proje))));
}

#[test]
fn guncellemeden_once_aracin_secenekleri_ve_klasoru() {
    let d = Dir::new("geri-ac");
    let (acildigi, simdiki) = (d.dir("proje"), d.dir("proje/worktree"));
    let row = json!({"pid": 9, "sessionId": A, "startedAt": 5, "cwd": acildigi});
    d.write("claude/sessions/9.json", &row.to_string());
    let sor = |name: &str, args: &[&str]| {
        let args = args.iter().map(|a| a.to_string()).collect();
        let bilgi = Sahte { args, cwd: Some(simdiki.clone()) };
        open_tool(&d.roots(), "t", &[proc(9, name, None)], &bilgi).unwrap()
    };

    // Klasor kayittan: surecinki oturum icinde degisiyor (worktree), Windows'ta
    // hic okunmuyor.
    let r = sor("claude", &["claude", "--name", "yeni proje"]);
    assert_eq!((r.tool, r.session_id.as_deref()), (Tool::Claude, Some(A)));
    assert_eq!(r.args, ["--name", "yeni proje"]);
    assert_eq!(r.folder_key, Some(key(&acildigi)));
    assert_eq!(r.cwd.as_deref(), Some(display_path(&acildigi).as_str()));

    // Hic istem verilmemis oturumun dosyasi yok, `--resume` onu bulamaz.
    assert!(!r.saved);
    claude_file(&d, B, &[user("baska", "2026-10-11T08:00:00Z")]);
    assert!(!sor("claude", &[]).saved);
    claude_file(&d, A, &[json!({"type": "custom-title", "customTitle": "bos"})]);
    assert!(!sor("claude", &[]).saved, "mesaji olmayan dosya");
    claude_file(&d, A, &[user("x", "2026-10-11T08:00:00Z")]);
    assert!(sor("claude", &[]).saved);

    // npm kurulumu: yorumlayici ve betik aracin argumani degil.
    let r = sor("node.exe", &[r"C:\nodejs\node.exe", "--no-warnings", r"C:\x\claude\cli.js", "--verbose"]);
    assert_eq!(r.args, ["--verbose"]);
    assert_eq!(sor("node", &["claude", "", ""]).args, [""; 0]);
    assert_eq!(sor("claude", &[]).args, [""; 0]);

    // Kaydi olmayan arac: kendi klasoru.
    let r = sor("codex", &["codex", "--yolo"]);
    assert_eq!((r.tool, r.session_id, r.saved), (Tool::Codex, None, true));
    assert_eq!(r.folder_key, Some(key(&simdiki)));
}

#[test]
fn baska_yerde_acik_oturum_isaretli() {
    let d = Dir::new("acik");
    claude_file(&d, A, &[user("x", "2026-10-11T08:00:00Z")]);
    claude_file(&d, B, &[user("y", "2026-10-11T09:00:00Z")]);
    let simdi = crate::store::now_ms();
    let kayit = |pid: u32, entrypoint: &str| {
        let row = json!({"pid": pid, "sessionId": A, "startedAt": simdi, "entrypoint": entrypoint});
        d.write(&format!("claude/sessions/{pid}.json"), &row.to_string());
    };
    let acik = || -> Vec<_> {
        all(&d.roots()).into_iter().filter_map(|s| Some((s.id, s.open?))).collect()
    };
    // Windows'ta baslangic bilinmiyor ve bu surecin adi claude degil.
    let beklenen = |at| if cfg!(windows) { Vec::new() } else { vec![(A.to_string(), at)] };

    // Kendi surecimizin pid'iyle bir kayit: oturum su anda acik.
    kayit(std::process::id(), "cli");
    assert_eq!(acik(), beklenen(OpenIn::Elsewhere));
    kayit(std::process::id(), "claude-desktop");
    assert_eq!(acik(), beklenen(OpenIn::App));
    assert!(OpenIn::Background < OpenIn::App && OpenIn::App < OpenIn::Elsewhere);
    // Uygulamada acikken bir terminalde de surdurulmus: hangi surec once
    // gorulurse gorulsun "uygulamada ac" sormali.
    #[cfg(unix)]
    {
        for (biri, oteki) in [("claude-desktop", "cli"), ("cli", "claude-desktop")] {
            kayit(std::process::id(), biri);
            kayit(std::os::unix::process::parent_id(), oteki);
            assert_eq!(acik(), beklenen(OpenIn::Elsewhere));
        }
    }
}

#[test]
fn claude_uygulamasinin_klasoru_yeni_yeriyle() {
    let d = Dir::new("claude-yeri");
    let (local, config) = (d.0.join("local"), d.0.join("config"));
    let bul = || claude_app_dir_in(Some(&local), &config);
    assert_eq!(bul(), config.join("Claude").join("claude-code-sessions"));
    let eski = d.dir(
        "local/Packages/Claude_pzs8sxrjxfjjc/LocalCache/Roaming/Claude/claude-code-sessions",
    );
    assert_eq!(bul(), eski);
    // Ekim 2026: kayitlar tasindi, eskisi yerinde kalabiliyor.
    let yeni = d.dir("local/Claude-Data/claude_pzs8sxrjxfjjc/claude-code-sessions");
    assert_eq!(bul(), yeni);
    assert_eq!(claude_app_dir_in(None, &config), config.join("Claude/claude-code-sessions"));
}

#[test]
fn session_board_kaydi_konusma_kimlikleriyle_geliyor() {
    let d = Dir::new("board");
    let kayit = |id: &str| format!("claude-app/hesap/kurum/{id}.json");
    d.write(&kayit("local_a"), &json!({"sessionId": "local_a", "cliSessionId": A}).to_string());
    d.write(&kayit("local_b"), &json!({"sessionId": "local_b"}).to_string());
    d.write("claude-app/hesap/gizli.json", &json!({"cliSessionId": B}).to_string());
    let state = json!({
        "workspaces": {},
        "assignments": {"local_a": "g", "local_b": "g", "local_yok": "g", "../gizli": "g"},
    });
    let file = d.write("state.json", &state.to_string());
    let read = |file: &Path| read_session_board(&d.roots(), Some(file));
    let found = read(&file).unwrap().unwrap();
    assert_eq!(found.state, state);
    assert_eq!(found.ids, HashMap::from([("local_a".to_string(), A.to_string())]));

    // Baska bir JSON ya da bozuk dosya: hata, bos sonuc degil.
    assert!(read(&d.write("baska.json", "{}")).is_err());
    assert!(read(&d.write("bozuk.json", "{")).is_err());
    assert!(read(&d.0.join("yok.json")).is_err());
}

#[test]
fn acik_oturumun_isi_surec_kaydindan() {
    // Surec araniyor ama adi "claude" olmali (Windows baslangici bilmiyor):
    // kural dogrudan, uydurma bir surecle sinaniyor.
    let d = Dir::new("is");
    let simdi = crate::store::now_ms();
    let is = |status: Value| {
        let row = json!({"pid": 9, "sessionId": A, "startedAt": simdi, "status": status});
        d.write("claude/sessions/9.json", &row.to_string());
        claude_open(&d.roots().claude, &proc(9, "claude", None)).unwrap().2
    };
    assert_eq!(is(json!("busy")), Some(Activity::Busy));
    assert_eq!(is(json!("waiting")), Some(Activity::Waiting));
    // Bosta, eski surum (alan yok) ve bilinmeyen bir deger: nokta yok.
    for bos in [json!("idle"), Value::Null, json!("yeni-bir-durum")] {
        assert_eq!(is(bos), None);
    }
    // Arka plan isini terminalde surdurmek ona baglaniyor, kopya acmiyor.
    let bg = json!({"pid": 9, "sessionId": A, "startedAt": simdi, "kind": "bg", "entrypoint": "cli"});
    d.write("claude/sessions/9.json", &bg.to_string());
    let acik = claude_open(&d.roots().claude, &proc(9, "claude", None)).unwrap();
    assert_eq!(acik.1, OpenIn::Background);
    // Iki surecte birden: bekleyen one geciyor.
    assert_eq!(Some(Activity::Busy).max(Some(Activity::Waiting)), Some(Activity::Waiting));
    assert_eq!(None.max(Some(Activity::Busy)), Some(Activity::Busy));
}

#[test]
fn uygulama_baglantisi_oturumun_kimligiyle() {
    let d = Dir::new("baglanti");
    let link = |tool, id| app_link(&d.roots(), tool, id);
    assert_eq!(link(Tool::Claude, A), Some(format!("claude://resume?session={A}")));
    assert_eq!(link(Tool::Codex, A), Some(format!("codex://threads/{A}")));
    // Oturum acan bir uygulamasi yok.
    assert_eq!(link(Tool::Gemini, A), None);
    // Kimlik arayuzden geliyor: baglanti baska bir yere gidemesin.
    assert_eq!(link(Tool::Claude, "x&cwd=/"), None);
    assert_eq!(link(Tool::Codex, "../settings"), None);
}

#[test]
fn uygulamada_kimligi_degismis_oturum_yeni_kimligiyle_aciliyor() {
    let d = Dir::new("baglanti-eski");
    let konusma = |id: &str, first: &str| {
        let mut row = user("x", "2026-10-11T08:00:00Z");
        row["uuid"] = json!(first);
        claude_file(&d, id, &[json!({"type": "queue-operation"}), row]);
    };
    let kayit = |name: &str, record: Value| {
        d.write(&format!("claude-app/hesap/kurum/{name}.json"), &record.to_string());
    };
    let link = |id| app_link(&d.roots(), Tool::Claude, id).unwrap();
    let ac = |id| format!("claude://resume?session={id}");
    // A, B'nin eski hali; C ayni kayitta `/clear`den onceki baska konusma.
    konusma(A, "m1");
    konusma(B, "m1");
    konusma(C, "m9");
    kayit("local_1", json!({"cliSessionId": B, "priorCliSessionIds": [C, A]}));
    assert_eq!([A, B, C].map(link), [ac(B), ac(B), ac(C)]);
    // Eskisini uygulama ayrica taniyorsa istenen odur.
    kayit("local_2", json!({"cliSessionId": A}));
    assert_eq!(link(A), ac(A));
}

// ------------------------------------------------------ kullanicinin duzeni

// ------------------------------------------------------------------ silme

/// Cop yerine siliyor: test sistemin copunu doldurmasin.
fn sil(files: &[PathBuf]) -> Result<()> {
    for path in files {
        if path.is_dir() {
            std::fs::remove_dir_all(path)?;
        } else {
            std::fs::remove_file(path)?;
        }
    }
    Ok(())
}

fn istek(tool: Tool, id: &str) -> SessionRef {
    SessionRef { tool, id: id.into() }
}

#[test]
fn silinen_oturumun_butun_kaydi_gidiyor_otekiler_kaliyor() {
    let d = Dir::new("sil");
    let satir = user("x", "2026-10-11T08:00:00Z");
    // Claude: ayni oturum iki klasorde, birinin yaninda alt ajanlarinin klasoru.
    claude_file(&d, A, std::slice::from_ref(&satir));
    claude_file(&d, B, std::slice::from_ref(&satir));
    let tasinmis = d.lines(&format!("claude/projects/-w-tasindi/{A}.jsonl"), std::slice::from_ref(&satir));
    let alt = d.lines(&format!("claude/projects/-w-proje/{A}/subagents/agent-1.jsonl"), &[satir]);
    let codex = d.lines(&codex_path(A), &[codex_meta(A, json!("cli")), codex_user("x")]);
    d.write("gemini/tmp/proje/.project_root", "/w/proje\n");
    let gemini = d.lines("gemini/tmp/proje/chats/session-2026-11-03T09-00-11111111.jsonl", &gemini_rows(A));
    let grok = d.write(&format!("grok/sessions/p/{A}/summary.json"), &grok_summary().to_string());
    let qwen = d.lines(&format!("qwen/projects/-w-proje/chats/{A}.jsonl"), &[
        json!({"sessionId": A, "timestamp": "2026-11-05T07:00:00.000Z", "type": "user", "cwd": "/w/proje",
               "message": {"role": "user", "parts": [{"text": "x"}]}}),
    ]);
    assert_eq!(all(&d.roots()).len(), 6);

    let hepsi: Vec<_> = Tool::ALL.into_iter().map(|tool| istek(tool, A)).collect();
    assert_eq!(delete(&d.roots(), &hepsi, sil), hepsi);
    let kalan: Vec<_> = all(&d.roots()).into_iter().map(|s| istek(s.tool, &s.id)).collect();
    assert_eq!(kalan, [istek(Tool::Claude, B)]);
    // Grok'ta oturum klasorun kendisi.
    for path in [&tasinmis, &alt, &codex, &gemini, grok.parent().unwrap(), &qwen] {
        assert!(!path.exists(), "{}", path.display());
    }
}

#[test]
fn listede_olmayan_ve_tasinamayan_oturum_silinmis_sayilmiyor() {
    let d = Dir::new("silinmez");
    claude_file(&d, A, &[user("x", "2026-10-11T08:00:00Z")]);
    let ajan = d.lines("claude/projects/-w-proje/agent-1.jsonl", &[user("x", "2026-10-11T08:00:00Z")]);
    let disari = d.write("claude/onemli.jsonl", "x");
    for (tool, id) in [
        (Tool::Claude, "agent-1"),
        (Tool::Claude, "../../onemli"),
        (Tool::Claude, "..\\..\\onemli"),
        (Tool::Claude, ""),
        (Tool::Claude, C),
        (Tool::Codex, A),
    ] {
        assert_eq!(delete(&d.roots(), &[istek(tool, id)], sil), [], "{id:?}");
    }
    assert!(ajan.exists() && disari.exists());
    assert_eq!(delete(&d.roots(), &[istek(Tool::Claude, A)], |_| anyhow::bail!("kilitli")), []);
    assert_eq!(all(&d.roots()).len(), 1);
}

/// Hepsi tek islemde gidiyor; biri takilinca otekiler yine siliniyor.
#[test]
fn takilan_oturum_otekilerin_silinmesini_durdurmuyor() {
    let d = Dir::new("takilan");
    for id in [A, B, C] {
        claude_file(&d, id, &[user("x", "2026-10-11T08:00:00Z")]);
    }
    let islemler = std::cell::RefCell::new(Vec::new());
    let kilitli = |files: &[PathBuf]| {
        islemler.borrow_mut().push(files.len());
        anyhow::ensure!(!files.iter().any(|f| stem(f) == Some(B)), "kilitli");
        sil(files)
    };
    assert_eq!(delete(&d.roots(), &[istek(Tool::Claude, A), istek(Tool::Claude, C)], kilitli).len(), 2);
    assert_eq!(*islemler.borrow(), [2]);

    claude_file(&d, A, &[user("x", "2026-10-11T08:00:00Z")]);
    let ikisi = [istek(Tool::Claude, B), istek(Tool::Claude, A)];
    assert_eq!(delete(&d.roots(), &ikisi, kilitli), [istek(Tool::Claude, A)]);
    assert_eq!(all(&d.roots()).len(), 1);
}

/// Windows'un copu, icinde uzun yol olan klasoru almiyor (bkz. `fits_trash`).
#[cfg(windows)]
#[test]
fn cope_sigmayan_klasor_yerinde_kaliyor_oturum_siliniyor() {
    let d = Dir::new("uzun");
    claude_file(&d, A, &[user("x", "2026-10-11T08:00:00Z")]);
    let kisa = d.lines(&format!("claude/projects/-w-proje/{A}/tool-results/a.txt"), &[]);
    let roots = d.roots();
    let istenen = [istek(Tool::Claude, A)];
    assert_eq!(session_files(&roots, &istenen)[&(Tool::Claude, A.into())].len(), 2);

    let uzun = d.lines(&format!("claude/projects/-w-proje/{A}/{}/a.jsonl", "u".repeat(200)), &[]);
    assert!(uzun.as_os_str().len() >= 260);
    assert_eq!(delete(&roots, &istenen, sil), istenen);
    assert!(kisa.exists() && uzun.exists());
    assert!(all(&roots).is_empty());
}

/// Windows surecin baslangicini bilmiyor ve bu surecin adi `claude` degil
/// (bkz. `belongs`): orada kayit acik sayilmiyor.
#[cfg(unix)]
#[test]
fn acik_oturum_silinmiyor() {
    let d = Dir::new("acik-sil");
    claude_file(&d, A, &[user("x", "2026-10-11T08:00:00Z")]);
    let pid = std::process::id();
    let kayit = json!({"pid": pid, "sessionId": A, "startedAt": crate::store::now_ms(), "entrypoint": "cli"});
    let acik = d.write(&format!("claude/sessions/{pid}.json"), &kayit.to_string());
    assert_eq!(delete(&d.roots(), &[istek(Tool::Claude, A)], sil), []);
    std::fs::remove_file(acik).unwrap();
    assert_eq!(delete(&d.roots(), &[istek(Tool::Claude, A)], sil).len(), 1);
}

#[test]
fn duzen_saklaniyor_ve_bozuk_dosya_yedekleniyor() {
    let d = Dir::new("duzen");
    let paths = DataPaths { root: d.0.clone(), portable: true };
    assert_eq!(load_meta(&paths), None);
    let belge = json!({"version": 1, "names": {"claude:x": "Ödeme"}});
    save_meta(&paths, &belge).unwrap();
    assert_eq!(load_meta(&paths), Some(belge));
    assert!(save_meta(&paths, &json!([1])).is_err());

    // Sonraki kayit bozuk dosyanin uzerine yazacak: kullanicinin adlari
    // kopyada kaliyor.
    d.write("agent-sessions.json", "{ yarim");
    assert_eq!(load_meta(&paths), None);
    assert_eq!(std::fs::read_to_string(d.0.join("agent-sessions.json.bozuk")).unwrap(), "{ yarim");
}

// ------------------------------------------------------------ son mesajlar

fn son(dir: &Dir, tool: Tool, id: &str) -> Vec<(Author, String)> {
    let item = SessionRef { tool, id: id.into() };
    messages(&dir.roots(), &item).unwrap().into_iter().map(|m| (m.author, m.text)).collect()
}

fn siz(text: &str) -> (Author, String) {
    (Author::User, text.into())
}

fn arac(text: &str) -> (Author, String) {
    (Author::Agent, text.into())
}

#[test]
fn claude_son_mesajlari_yalnizca_konusma() {
    let dir = Dir::new("mesaj-claude");
    let satir = |kind: &str, content: Value| {
        json!({"type": kind, "cwd": "/w/app", "isSidechain": false,
               "timestamp": "2026-11-02T10:00:00Z", "message": {"content": content}})
    };
    let mut meta = satir("user", json!("aracın notu"));
    meta["isMeta"] = json!(true);
    let mut yan = satir("assistant", json!([{"type": "text", "text": "alt ajan"}]));
    yan["isSidechain"] = json!(true);
    claude_file(&dir, A, &[
        satir("user", json!("Merhaba\nikinci satır")),
        meta,
        yan,
        satir("assistant", json!([{"type": "thinking", "thinking": "gizli"}])),
        satir("assistant", json!([{"type": "text", "text": "Bakıyorum"}, {"type": "tool_use", "input": {}}])),
        satir("user", json!([{"type": "tool_result", "content": "çıktı"}])),
        satir("user", json!([{"type": "text", "text": "<system-reminder>x</system-reminder>"}, {"type": "text", "text": "Devam"}])),
        satir("user", json!("<command-name>/review</command-name><command-args>12</command-args>")),
        satir("assistant", json!([{"type": "text", "text": "ş".repeat(5000)}])),
    ]);
    let uzun = format!("{}…", "ş".repeat(MESSAGE_MAX));
    assert_eq!(son(&dir, Tool::Claude, A), [
        siz("Merhaba\nikinci satır"), arac("Bakıyorum"), siz("Devam"), siz("/review 12"), arac(&uzun),
    ]);
}

#[test]
fn son_mesajlar_buyuk_ciktilarin_ardinda_da_bulunuyor() {
    let dir = Dir::new("mesaj-uzun");
    let satir = |n: usize| {
        json!({"type": "user", "cwd": "/w/app", "timestamp": "2026-11-02T10:00:00Z",
               "message": {"content": format!("istem {n}")}})
    };
    let cikti = json!({"type": "user", "timestamp": "2026-11-02T10:00:00Z",
                       "message": {"content": [{"type": "tool_result", "content": "x".repeat(1_500_000)}]}});
    let mut rows: Vec<Value> = (0..30).map(satir).collect();
    rows.push(cikti);
    claude_file(&dir, A, &rows);
    let list = son(&dir, Tool::Claude, A);
    assert_eq!(list.len(), MESSAGES);
    assert_eq!((&list[0], &list[MESSAGES - 1]), (&siz("istem 10"), &siz("istem 29")));
}

#[test]
fn codex_mesajlari_iki_kez_yazilmiyor() {
    let olay = |payload: Value| json!({"type": "event_msg", "payload": payload});
    let model = |role: &str, text: &str| {
        json!({"type": "response_item", "payload": {"type": "message", "role": role, "content": [{"type": "input_text", "text": text}]}})
    };
    let ikisi = [
        model("user", "<environment_context>x"),
        model("user", "Düzelt"),
        olay(json!({"type": "user_message", "message": "Düzelt"})),
        olay(json!({"type": "agent_message", "message": "Düzeldi"})),
        model("assistant", "Düzeldi"),
    ];
    let bekle = [siz("Düzelt"), arac("Düzeldi")];
    let oku = |rows: &[Value]| -> Vec<_> {
        codex_messages(rows).into_iter().map(|m| (m.author, m.text)).collect()
    };
    assert_eq!(oku(&ikisi), bekle);
    let mut saatli = ikisi[2].clone();
    saatli["timestamp"] = json!("2026-10-11T08:12:33.123Z");
    assert_eq!(codex_messages(&[saatli])[0].at, Some(1_791_706_353_123));
    assert_eq!(oku(&[ikisi[0].clone(), ikisi[1].clone(), ikisi[4].clone()]), bekle);
    let oge = |kind: &str, text: &str| {
        olay(json!({"type": "item_completed", "item": {"type": kind, "content": [{"type": "text", "text": text}]}}))
    };
    assert_eq!(oku(&[oge("UserMessage", "Düzelt"), oge("AgentMessage", "Düzeldi")]), bekle);
}

#[test]
fn gemini_ve_qwen_mesajlari_dusuncesiz() {
    let oku = |list: Vec<Message>| -> Vec<_> { list.into_iter().map(|m| (m.author, m.text)).collect() };
    let gemini = [
        json!({"id": "1", "type": "user", "content": [{"text": "Selam"}]}),
        json!({"id": "2", "type": "gemini", "content": "Yarım"}),
        json!({"id": "2", "type": "gemini", "content": "Yarım değil"}),
        json!({"$set": {"summary": "x"}}),
    ];
    assert_eq!(oku(gemini_messages(&gemini)), [siz("Selam"), arac("Yarım değil")]);
    let qwen = [
        json!({"type": "user", "message": {"parts": [{"text": "Selam"}]}}),
        json!({"type": "user", "subtype": "notification", "message": {"parts": [{"text": "bildirim"}]}}),
        json!({"type": "assistant", "message": {"parts": [{"text": "gizli", "thought": true}, {"text": "Buyurun"}]}}),
    ];
    assert_eq!(oku(qwen_messages(&qwen)), [siz("Selam"), arac("Buyurun")]);
}

#[test]
fn bilinmeyen_oturumun_mesajlari_yok() {
    let dir = Dir::new("mesaj-yok");
    for tool in [Tool::Claude, Tool::Grok] {
        assert_eq!(messages(&dir.roots(), &SessionRef { tool, id: A.into() }), None);
    }
}

/// `sessions/<pid>.json`a durum yazip izleyiciye soran yardimci.
fn durum(d: &Dir, pid: u32, status: &str, entrypoint: &str) {
    let row = json!({"pid": pid, "sessionId": A, "status": status, "entrypoint": entrypoint});
    d.write(&format!("claude/sessions/{pid}.json"), &row.to_string());
}

#[test]
fn biten_tur_surec_kaydindan() {
    let d = Dir::new("tur");
    let mut turns = Turns::default();
    let mut sor = |status: &str| {
        durum(&d, 9, status, "cli");
        turns.ended(&d.roots())
    };
    // Claude aciliyor, bosta: haber yok.
    assert!(sor("idle").is_empty());
    assert!(sor("busy").is_empty());
    assert!(sor("busy").is_empty());
    assert_eq!(sor("idle"), [9]);
    // Bir kez: bosta beklerken yinelenmiyor.
    assert!(sor("idle").is_empty());

    // Izin sorusu tur bitisi degil; reddedilince de kullanici zaten orada.
    sor("busy");
    assert!(sor("waiting").is_empty());
    assert!(sor("idle").is_empty());
    sor("busy");
    sor("waiting");
    sor("busy");
    assert_eq!(sor("idle"), [9]);

    // Arkada komut birakan tur `shell` ile bitiyor (olculdu); o komut sonradan
    // bitince gelen `idle` yeni bir tur degil.
    sor("busy");
    assert_eq!(sor("shell"), [9]);
    assert!(sor("idle").is_empty());

    // Bilinmeyen bir durum tur bitti sayilmiyor.
    sor("busy");
    assert!(sor("yeni-bir-durum").is_empty());
}

#[test]
fn biten_turda_yarim_kayit_ve_masaustu() {
    let d = Dir::new("tur-yarim");
    let mut turns = Turns::default();
    durum(&d, 9, "busy", "cli");
    durum(&d, 10, "busy", "claude-desktop");
    d.write("claude/sessions/9.anahtar.key", "x");
    assert!(turns.ended(&d.roots()).is_empty());
    // Dosya yazilirken okundu: tur kaybolmuyor, bir sonrakinde bitiyor.
    d.write("claude/sessions/9.json", "{\"pid\": 9, \"sta");
    durum(&d, 10, "idle", "claude-desktop");
    assert!(turns.ended(&d.roots()).is_empty());
    durum(&d, 9, "idle", "cli");
    assert_eq!(turns.ended(&d.roots()), [9]);

    // Isler sayfasinin isi: haberini kendi sirasi veriyor.
    for status in ["busy", "idle"] {
        let row = json!({"pid": 11, "sessionId": A, "status": status, "entrypoint": "cli", "kind": "bg"});
        d.write("claude/sessions/11.json", &row.to_string());
        assert!(turns.ended(&d.roots()).is_empty());
    }

    // Calisirken kapanan Claude: kaydi siliniyor, haber yok.
    durum(&d, 9, "busy", "cli");
    turns.ended(&d.roots());
    std::fs::remove_file(d.0.join("claude/sessions/9.json")).unwrap();
    assert!(turns.ended(&d.roots()).is_empty());
}

#[test]
fn turu_biten_surec_sekmenin_kendi_claudeu_olmali() {
    let d = Dir::new("tur-sekme");
    durum(&d, 9, "busy", "cli");
    durum(&d, 12, "idle", "cli");
    let procs = [proc(9, "claude", None), proc(11, "bash", None), proc(12, "claude", None)];
    let bul = |pid| tab_claude(&d.roots(), &procs, pid);
    assert_eq!(bul(9).as_deref(), Some(A));
    // Claude'un calistirdigi `claude -p`: asil tur suruyor.
    assert_eq!(bul(12), None);
    // Baska bir sekmenin ya da programin sureci.
    assert_eq!(bul(77), None);
}

//! MCP kapisi: kim baglanabiliyor, neyi yapabiliyor, jeton nereye sizmiyor.
//!
//! Sunucu testleri gercek soketle kosuyor: denetimlerin tamami HTTP
//! ayristirmasinin icinde, islevi tek basina cagirmak onlari atlardi.

use super::*;

struct Fixture {
    mcp: Arc<Mcp>,
    port: u16,
    root: PathBuf,
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = self.mcp.reset();
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn folder(name: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!("nterm-mcp-{name}-{}", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(&root).unwrap();
    root
}

fn free_port() -> u16 {
    TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap().port()
}

/// Araclara `answer` ile cevap veren calisan bir sunucu.
fn running(name: &str, config: Config, answer: fn(&Call) -> Outcome) -> Fixture {
    let root = folder(name);
    let (send, calls) = mpsc::channel::<Call>();
    let mcp = Arc::new(Mcp::new(&root, Box::new(move |call| send.send(call).map_err(|e| e.to_string()))));
    let replier = Arc::downgrade(&mcp);
    std::thread::spawn(move || {
        for call in calls {
            let Some(mcp) = replier.upgrade() else { return };
            mcp.reply(call.id, answer(&call));
        }
    });
    let port = free_port();
    mcp.ready();
    let status = mcp.configure(Config { enabled: true, port, ..config }).unwrap();
    assert!(status.running, "{:?}", status.error);
    Fixture { mcp, port, root }
}

fn echo(call: &Call) -> Outcome {
    Ok(format!("{} {}", call.tool, call.args))
}

fn token(mcp: &Mcp) -> String {
    mcp.clip("token").unwrap()
}

/// Ham istek; (durum, govde).
fn raw(port: u16, text: &str) -> (u16, String) {
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(20))).unwrap();
    stream.write_all(text.as_bytes()).unwrap();
    let mut out = String::new();
    let _ = stream.read_to_string(&mut out);
    let status = out.split(' ').nth(1).and_then(|s| s.parse().ok()).unwrap_or(0);
    (status, out.split_once("\r\n\r\n").map(|(_, b)| b.to_string()).unwrap_or_default())
}

fn post(f: &Fixture, extra: &str, body: &Value) -> (u16, Value) {
    let body = body.to_string();
    let (status, text) = raw(
        f.port,
        &format!(
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\n{extra}Content-Length: {}\r\n\r\n{body}",
            f.port,
            token(&f.mcp),
            body.len()
        ),
    );
    (status, serde_json::from_str(&text).unwrap_or(Value::Null))
}

fn call_tool(f: &Fixture, name: &str, args: Value) -> (bool, String) {
    let (status, body) = post(
        f,
        "",
        &json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": name, "arguments": args } }),
    );
    assert_eq!(status, 200, "{body}");
    let result = &body["result"];
    (result["isError"] == true, result["content"][0]["text"].as_str().unwrap_or("").to_string())
}

const PING: &str = r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#;

/// Host, Origin ve jeton elle verilen `ping`.
fn ping(port: u16, headers: &str) -> u16 {
    raw(port, &format!("POST /mcp HTTP/1.1\r\n{headers}Content-Length: {}\r\n\r\n{PING}", PING.len())).0
}

// ------------------------------------------------------------- kapi

#[test]
fn varsayilan_kapali_ve_yalnizca_okuma() {
    let root = folder("default");
    let mcp = Mcp::new(&root, Box::new(|_| Ok(())));
    mcp.ready();
    let status = mcp.status();
    assert!(!status.running);
    assert_eq!(status.config, Config { enabled: false, port: 47821, read: true, write: false, run: Run::Off });
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn arayuz_hazir_olmadan_baslamiyor() {
    let root = folder("ready");
    let mcp = Mcp::new(&root, Box::new(|_| Ok(())));
    let config = Config { enabled: true, port: free_port(), ..Config::default() };
    assert!(!mcp.configure(config).unwrap().running);
    mcp.ready();
    assert!(mcp.status().running);
    mcp.reset().unwrap();
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn jetonsuz_ve_yanlis_jetonla_401() {
    let f = running("auth", Config::default(), echo);
    let host = format!("Host: 127.0.0.1:{}\r\n", f.port);
    let good = token(&f.mcp);
    assert_eq!(ping(f.port, &host), 401);
    assert_eq!(ping(f.port, &format!("{host}Authorization: Bearer \r\n")), 401);
    assert_eq!(ping(f.port, &format!("{host}Authorization: Bearer {}x\r\n", &good[..good.len() - 1])), 401);
    assert_eq!(ping(f.port, &format!("{host}Authorization: Basic {good}\r\n")), 401);
    assert_eq!(ping(f.port, &format!("{host}Authorization: Bearer {good}\r\n")), 200);
}

#[test]
fn yabanci_host_ve_origin_403() {
    let f = running("rebind", Config::default(), echo);
    let auth = format!("Authorization: Bearer {}\r\n", token(&f.mcp));
    let own = format!("Host: 127.0.0.1:{}\r\n", f.port);
    assert_eq!(ping(f.port, &format!("Host: evil.example:{}\r\n{auth}", f.port)), 403);
    assert_eq!(ping(f.port, &format!("Host: 127.0.0.1\r\n{auth}")), 403);
    assert_eq!(ping(f.port, &auth), 403);
    assert_eq!(ping(f.port, &format!("{own}Host: evil.example\r\n{auth}")), 400);
    assert_eq!(ping(f.port, &format!("{own}{auth}Origin: https://evil.example\r\n")), 403);
    assert_eq!(ping(f.port, &format!("{own}{auth}Origin: null\r\n")), 403);
    assert_eq!(ping(f.port, &format!("{own}{auth}Origin: http://127.0.0.1:{}\r\n", f.port)), 200);
    assert_eq!(ping(f.port, &format!("Host: localhost:{}\r\n{auth}", f.port)), 200);
}

#[test]
fn yenilenen_jeton_eskisini_kesiyor() {
    let f = running("renew", Config::default(), echo);
    let old = token(&f.mcp);
    f.mcp.renew_token().unwrap();
    let new = token(&f.mcp);
    assert_ne!(old, new);
    assert!(valid_token(&new));
    let with = |t: &str| ping(f.port, &format!("Host: 127.0.0.1:{}\r\nAuthorization: Bearer {t}\r\n", f.port));
    assert_eq!(with(&old), 401);
    assert_eq!(with(&new), 200);
}

#[test]
fn yalnizca_post_ve_mcp_yolu() {
    let f = running("route", Config::default(), echo);
    let head = format!("Host: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\n\r\n", f.port, token(&f.mcp));
    assert_eq!(raw(f.port, &format!("GET /mcp HTTP/1.1\r\n{head}")).0, 405);
    assert_eq!(raw(f.port, &format!("POST /baska HTTP/1.1\r\n{head}")).0, 404);
    // Jetonsuz istek hangi yolun var oldugunu ogrenemiyor.
    assert_eq!(raw(f.port, &format!("GET /baska HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n\r\n", f.port)).0, 401);
}

#[test]
fn asiri_buyuk_istek_reddediliyor() {
    let f = running("size", Config::default(), echo);
    let head = format!("Host: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\n", f.port, token(&f.mcp));
    assert_eq!(raw(f.port, &format!("POST /mcp HTTP/1.1\r\n{head}Content-Length: {}\r\n\r\n", MAX_BODY + 1)).0, 413);
    let long = "a".repeat(MAX_HEAD as usize);
    assert_eq!(raw(f.port, &format!("POST /mcp HTTP/1.1\r\nX: {long}\r\n{head}\r\n")).0, 431);
}

#[test]
fn port_dolu_ise_soyluyor_ve_baskasina_gecmiyor() {
    let taken = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = taken.local_addr().unwrap().port();
    let root = folder("port");
    let mcp = Mcp::new(&root, Box::new(|_| Ok(())));
    mcp.ready();
    let status = mcp.configure(Config { enabled: true, port, ..Config::default() }).unwrap();
    assert!(!status.running);
    assert_eq!(status.error.as_deref(), Some(PORT_IN_USE));
    assert_eq!(status.config.port, port);
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn kapatinca_port_bosaliyor_ve_ayni_portta_yeniden_aciliyor() {
    let f = running("restart", Config::default(), echo);
    let config = f.mcp.status().config;
    assert!(!f.mcp.configure(Config { enabled: false, ..config.clone() }).unwrap().running);
    assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, f.port)).is_err());
    assert!(f.mcp.configure(config).unwrap().running);
    assert!(!call_tool(&f, "get_state", json!({})).0);
}

// ---------------------------------------------------------- protokol

#[test]
fn eski_donem_initialize_ile_basliyor() {
    let f = running("legacy", Config::default(), echo);
    let init = |version: &str| {
        post(
            &f,
            "",
            &json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize", "params": { "protocolVersion": version } }),
        )
    };
    let (status, body) = init("2025-06-18");
    assert_eq!(status, 200);
    assert_eq!(body["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(body["result"]["serverInfo"]["name"], "nterminal");
    assert_eq!(init("1999-01-01").1["result"]["protocolVersion"], "2025-11-25");

    let (status, body) = post(&f, "", &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
    assert_eq!((status, body), (202, Value::Null));

    let (_, body) =
        post(&f, "MCP-Protocol-Version: 2025-11-25\r\n", &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }));
    assert_eq!(body["result"]["tools"].as_array().unwrap().len(), tools().len());
    assert!(body["result"].get("resultType").is_none());

    let (status, body) =
        post(&f, "MCP-Protocol-Version: 1900-01-01\r\n", &json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list" }));
    assert_eq!((status, &body["error"]["code"]), (400, &json!(-32022)));
}

fn modern(version: &str, method: &str, mut params: Value) -> Value {
    params["_meta"] = json!({ META_VERSION: version, META_CAPABILITIES: {} });
    json!({ "jsonrpc": "2.0", "id": 7, "method": method, "params": params })
}

#[test]
fn yeni_donem_kesif_ve_arac_cagrisi() {
    let f = running("modern", Config::default(), echo);
    let head = |method: &str| format!("MCP-Protocol-Version: {MODERN}\r\nMcp-Method: {method}\r\n");

    let (status, body) = post(&f, &head("server/discover"), &modern(MODERN, "server/discover", json!({})));
    assert_eq!(status, 200);
    let result = &body["result"];
    assert_eq!(result["resultType"], "complete");
    assert_eq!(result["supportedVersions"][0], MODERN);
    assert!(result["ttlMs"].is_number() && result["cacheScope"].is_string());
    assert_eq!(result["_meta"][META_SERVER]["name"], "nterminal");

    let call = modern(MODERN, "tools/call", json!({ "name": "get_state" }));
    let (status, body) = post(&f, &format!("{}Mcp-Name: get_state\r\n", head("tools/call")), &call);
    assert_eq!((status, &body["result"]["isError"]), (200, &json!(false)));
    let encoded = format!("{}Mcp-Name: =?base64?Z2V0X3N0YXRl?=\r\n", head("tools/call"));
    assert_eq!(post(&f, &encoded, &call).0, 200);
}

#[test]
fn yeni_donemde_baslik_govdeyle_tutmali() {
    let f = running("headers", Config::default(), echo);
    let code = |head: &str, body: &Value| {
        let (status, body) = post(&f, head, body);
        (status, body["error"]["code"].as_i64().unwrap_or(0))
    };
    let list = modern(MODERN, "tools/list", json!({}));
    let call = modern(MODERN, "tools/call", json!({ "name": "get_state" }));
    let version = format!("MCP-Protocol-Version: {MODERN}\r\n");
    assert_eq!(code("", &list), (400, -32020));
    assert_eq!(code(&version, &list), (400, -32020));
    assert_eq!(code(&format!("{version}Mcp-Method: tools/call\r\nMcp-Name: close_tab\r\n"), &call), (400, -32020));
    assert_eq!(
        code("MCP-Protocol-Version: 2030-01-01\r\nMcp-Method: tools/list\r\n", &modern("2030-01-01", "tools/list", json!({}))),
        (400, -32022)
    );
    assert_eq!(code(&format!("{version}Mcp-Method: yok\r\n"), &modern(MODERN, "yok", json!({}))), (404, -32601));
}

#[test]
fn bozuk_istekler() {
    let f = running("broken", Config::default(), echo);
    assert_eq!(post(&f, "", &json!([])).0, 400);
    assert_eq!(post(&f, "", &json!({ "id": 1, "method": "ping" })).0, 400);
    let (_, body) = post(&f, "", &json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "yok" } }));
    assert_eq!(body["error"]["code"], -32602);
}

// ------------------------------------------------------------ izinler

#[test]
fn izni_kapali_arac_arayuze_ulasmiyor() {
    let f = running("perm", Config::default(), echo);
    assert!(!call_tool(&f, "get_state", json!({})).0);
    for (tool, args) in [
        ("create_group", json!({ "name": "x" })),
        ("run_command", json!({ "tab_id": "t", "command": "dir" })),
    ] {
        let (failed, text) = call_tool(&f, tool, args);
        assert!(failed && text.contains("permission is off"), "{tool}: {text}");
    }
    // Izin baglanti yenilenmeden degisiyor.
    let config = f.mcp.status().config;
    f.mcp.configure(Config { read: false, write: true, ..config }).unwrap();
    assert!(call_tool(&f, "get_state", json!({})).0);
    assert!(!call_tool(&f, "create_group", json!({ "name": "x" })).0);
}

#[test]
fn komut_kipi_arayuze_gidiyor() {
    let config = Config { run: Run::Ask, ..Config::default() };
    let f = running("ask", config, |call| Ok(serde_json::to_string(&call.run).unwrap()));
    assert_eq!(call_tool(&f, "stop_command", json!({ "tab_id": "t" })).1, "\"ask\"");
}

#[test]
fn argumanlar_semaya_gore_denetleniyor() {
    let f = running("args", Config::default(), echo);
    for (args, part) in [
        (json!({}), "required"),
        (json!({ "tab_id": 5 }), "expected string"),
        (json!({ "tab_id": "t", "lines": 0 }), "at least"),
        (json!({ "tab_id": "t", "lines": 99999 }), "at most"),
        (json!({ "tab_id": "t", "hepsi": true }), "unknown field"),
    ] {
        let (failed, text) = call_tool(&f, "read_output", args);
        assert!(failed && text.contains(part), "{text}");
    }
    let schema = &tools().iter().find(|t| t.name == "delete_history").unwrap().input_schema;
    assert!(check_args(schema, &json!({ "ids": ["a", 1] }), "arguments").is_err());
    let schema = &tools().iter().find(|t| t.name == "open_session").unwrap().input_schema;
    assert!(check_args(schema, &json!({ "tool": "sh", "id": "1" }), "arguments").is_err());
}

#[test]
fn geri_alinamaz_araclar_onayli() {
    let confirmed: Vec<&str> = tools().iter().filter(|t| t.confirm).map(|t| t.name.as_str()).collect();
    for name in [
        "delete_group", "delete_favorite", "delete_history", "git_push", "git_revert", "git_stash_drop",
        "delete_session_group", "delete_main_group", "delete_sessions",
    ] {
        assert!(confirmed.contains(&name), "{name}");
    }
    let close = tool_list().into_iter().find(|t| t["name"] == "close_tab").unwrap();
    assert!(!confirmed.contains(&"close_tab") && close["annotations"]["destructiveHint"] == true);
    assert!(tools().iter().all(|t| t.permission != Permission::Read || !t.confirm));
}

// ------------------------------------------------------------- jeton

#[test]
fn jeton_yanitta_ve_kayitlarda_gizli() {
    let root = folder("mask");
    let mcp = Mcp::new(&root, Box::new(|_| Ok(())));
    let command = mcp.clip("command").unwrap();
    let secret = token(&mcp).strip_prefix(TOKEN_PREFIX).unwrap().to_string();
    assert!(command.starts_with("claude mcp add --transport http --scope user nterminal http://127.0.0.1:47821/mcp "));
    let masked = mask(&command);
    assert!(!masked.contains(&secret) && masked.ends_with("*\""), "{masked}");
    assert_eq!(masked.len(), command.len());

    // Ekran kaydinda kirilmis ve renklenmis hali.
    let broken = format!("a nterminal_\r\ntoken_{}\r\n\x1b[36m{}\x1b[0m son\r\nabc", &secret[..20], &secret[20..]);
    let masked = mask(&broken);
    assert!(!masked.contains(&secret[..20]) && !masked.contains(&secret[20..]), "{masked}");
    assert!(masked.ends_with("\x1b[0m son\r\nabc"), "{masked}");

    for same in ["", "git status", "nterminal_token_", "nterminal_tok", "şğü 日本 \x1b[", "\x1b"] {
        assert_eq!(mask(same), same);
    }
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn arac_yanitindaki_jeton_gizleniyor() {
    let f = running("leak", Config::default(), |_| Ok(format!("{TOKEN_PREFIX}{}", "ab".repeat(32))));
    let (_, text) = call_tool(&f, "get_state", json!({}));
    assert_eq!(text, format!("{TOKEN_PREFIX}{}", "*".repeat(TOKEN_HEX)));
}

#[test]
fn kayit_geri_okunuyor_bozuksa_kapali_basliyor() {
    let root = folder("saved");
    let first = Mcp::new(&root, Box::new(|_| Ok(())));
    first.configure(Config { enabled: true, port: 50000, write: true, ..Config::default() }).unwrap();
    let again = Mcp::new(&root, Box::new(|_| Ok(())));
    assert_eq!(again.status().config, first.status().config);
    assert_eq!(token(&again), token(&first));

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(root.join(FILE)).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    // Jetonu silinmis bir kayit herkese acik bir sunucu demek olurdu.
    for text in ["{", r#"{"config":{"enabled":true},"token":""}"#] {
        std::fs::write(root.join(FILE), text).unwrap();
        let mcp = Mcp::new(&root, Box::new(|_| Ok(())));
        assert!(!mcp.status().config.enabled);
        assert!(valid_token(&token(&mcp)));
    }
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn sifirlama_sunucuyu_kapatiyor_ve_jetonu_degistiriyor() {
    let f = running("reset", Config { write: true, run: Run::On, ..Config::default() }, echo);
    let old = token(&f.mcp);
    f.mcp.reset().unwrap();
    assert_eq!(f.mcp.status().config, Config::default());
    assert!(!f.mcp.status().running);
    assert_ne!(token(&f.mcp), old);
}

// ------------------------------------------------------------- dosya

#[test]
fn dosya_yalnizca_acik_klasorde() {
    let root = folder("files");
    let (home, data) = (root.join("home"), root.join("home/project/data"));
    let project = root.join("home/project");
    for dir in [&data, &project.join(".git/hooks"), &root.join("baska")] {
        std::fs::create_dir_all(dir).unwrap();
    }
    for file in ["home/project/a.txt", "home/project/.git/config", "home/project/data/mcp.json", "baska/b.txt", "home/.ssh"] {
        std::fs::write(root.join(file), "x").unwrap();
    }
    let text = |p: &Path| p.to_string_lossy().to_string();
    let open = [text(&project)];
    let check = |roots: &[String], p: PathBuf| allowed_path(roots, &text(&p), &data, Some(&home));

    let found = check(&open, project.join("a.txt")).unwrap();
    assert!(found.ends_with("a.txt") && !text(&found).starts_with(r"\\?\"));
    assert!(check(&open, project.join("yeni.txt")).is_ok());

    for refused in [
        root.join("baska/b.txt"),
        project.join("../../baska/b.txt"),
        project.join("../.ssh"),
        project.join(".git/config"),
        project.join(".git/hooks/pre-commit"),
        project.join(".GIT/yeni"),
        data.join("mcp.json"),
        data.join("yeni.json"),
        project.join("yok/yeni.txt"),
        PathBuf::from("a.txt"),
    ] {
        assert!(check(&open, refused.clone()).is_err(), "{}", refused.display());
    }
    // Ev klasorunde ya da ustunde duran bir sekme her seyi acmiyor.
    assert!(check(&[text(&home)], project.join("a.txt")).is_err());
    assert!(check(&[text(&root)], root.join("baska/b.txt")).is_err());
    assert!(check(&[], project.join("a.txt")).is_err());
    let _ = std::fs::remove_dir_all(root);
}

#[cfg(unix)]
#[test]
fn sembolik_baglanti_disariyi_acmiyor() {
    let root = folder("link");
    let project = root.join("project");
    std::fs::create_dir_all(&project).unwrap();
    std::fs::write(root.join("gizli"), "x").unwrap();
    std::os::unix::fs::symlink(root.join("gizli"), project.join("link")).unwrap();
    let open = [project.to_string_lossy().to_string()];
    assert!(allowed_path(&open, &project.join("link").to_string_lossy(), &root.join("data"), None).is_err());
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn var_olan_dosya_izinsiz_ezilmiyor() {
    let root = folder("write");
    let file = root.join("a.txt");
    write_file(&file, "bir", false).unwrap();
    assert!(write_file(&file, "iki", false).unwrap_err().contains("already exists"));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "bir");
    write_file(&file, "iki", true).unwrap();
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "iki");
    let _ = std::fs::remove_dir_all(root);
}

//! MCP sunucusu: Claude Code gibi istemciler calisan uygulamayi kontrol ediyor.
//!
//! ## Akis
//!
//! `http://127.0.0.1:<port>/mcp` -> denetimler (Host, Origin, jeton, izin) ->
//! `mcp:call` olayi -> ana penceredeki arac (`src/store/mcpTools.ts`) ->
//! `mcp_reply` -> HTTP yaniti. Sekmeler ve gruplar arayuzun deposunda yasiyor;
//! is orada yapiliyor, kapi burada.
//!
//! ## Guvenlik
//!
//! Bu sunucu bilgisayarda komut calistirabiliyor:
//!
//!  * Varsayilan KAPALI ve yalnizca 127.0.0.1.
//!  * `Host` kendi adresimiz olmali, `Origin` varsa o da: bir web sayfasi
//!    kendi alan adini 127.0.0.1'e cozdurup (DNS rebinding) baglanamasin.
//!  * Jeton her istekte; karsilastirma sabit zamanli.
//!  * Izinler her cagrida okunuyor: kapatilan izin acik baglantida da kapali.
//!  * Jeton ve izinler `settings.json`da DEGIL: o dosya disa aktariliyor ve
//!    MCP'nin ayar aracindan degisebiliyor.
//!
//! HTTP elle yaziliyor: istek basina bir baglanti ve tek bir adres var, bir
//! sunucu kutuphanesi bunun icin yeni bir bagimlilik olurdu.

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, OnceLock};
use std::time::{Duration, Instant};

pub const FILE: &str = "mcp.json";
/// Ana pencereye giden arac cagrisi; `ipc.ts`teki `MCP_CALL_EVENT`.
pub const CALL_EVENT: &str = "mcp:call";
/// Port baska bir programda; arayuz ceviriyor.
pub const PORT_IN_USE: &str = "in-use";

const DEFAULT_PORT: u16 = 47821;
const MIN_PORT: u16 = 1024;

/// Icindeki "token" sozcugu bilerek: PSReadLine boyle satirlari kendi gecmis
/// dosyasina yazmiyor (olculdu: `GetDefaultAddToHistoryOption` -> MemoryOnly).
const TOKEN_PREFIX: &str = "nterminal_token_";
const TOKEN_HEX: usize = 64;

/// Claude Code bir HTTP istegini 60 saniyede birakiyor; yanit ondan once.
const CALL_TIMEOUT: Duration = Duration::from_secs(55);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_HEAD: u64 = 16 * 1024;
const MAX_BODY: usize = 4 * 1024 * 1024;
const MAX_CONNECTIONS: usize = 32;

const MODERN: &str = "2026-07-28";
const LEGACY: [&str; 3] = ["2025-11-25", "2025-06-18", "2025-03-26"];
const META_VERSION: &str = "io.modelcontextprotocol/protocolVersion";
const META_CAPABILITIES: &str = "io.modelcontextprotocol/clientCapabilities";
const META_SERVER: &str = "io.modelcontextprotocol/serverInfo";

const INSTRUCTIONS: &str = "Controls the running N-Terminal app: groups, tabs, commands, terminal \
output, history, favorites, git, files, AI sessions and settings. Call get_state first to get \
group and tab ids. run_command and wait_command return as soon as the command ends; while the \
status is running, call wait_command again instead of polling. Some actions ask the user for \
confirmation in the app and can be declined.";

// ------------------------------------------------------------------ kayit

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Run {
    Off,
    Ask,
    On,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub enabled: bool,
    pub port: u16,
    pub read: bool,
    pub write: bool,
    pub run: Run,
}

impl Default for Config {
    fn default() -> Self {
        Self { enabled: false, port: DEFAULT_PORT, read: true, write: false, run: Run::Off }
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct Saved {
    config: Config,
    token: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Status {
    pub config: Config,
    pub running: bool,
    pub url: String,
    pub error: Option<String>,
}

/// Iki v4 kimligi: isletim sisteminin rastgele kaynagindan 244 bit.
fn new_token() -> String {
    format!("{TOKEN_PREFIX}{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

/// Okunamayan ya da bozuk kayit: sunucu kapali, yeni jeton.
fn load(file: &Path) -> Saved {
    std::fs::read_to_string(file)
        .ok()
        .and_then(|text| serde_json::from_str::<Saved>(&text).ok())
        .filter(|saved| valid_token(&saved.token) && saved.config.port >= MIN_PORT)
        .unwrap_or_else(|| Saved { config: Config::default(), token: new_token() })
}

/// Kisa ya da elle bozulmus bir jeton (bos dize dahil) gecerli sayilmiyor.
fn valid_token(token: &str) -> bool {
    token
        .strip_prefix(TOKEN_PREFIX)
        .is_some_and(|hex| hex.len() == TOKEN_HEX && hex.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// `store::write_atomic` gibi, ama dosyayi yalnizca sahibi okuyabiliyor.
fn save(file: &Path, saved: &Saved) -> Result<(), String> {
    let text = serde_json::to_string_pretty(saved).map_err(|e| e.to_string())?;
    let tmp = file.with_extension("json.tmp");
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let write = || -> std::io::Result<()> {
        let mut out = options.open(&tmp)?;
        out.write_all(text.as_bytes())?;
        out.sync_all()?;
        std::fs::rename(&tmp, file)
    };
    write().map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

// --------------------------------------------------------- jetonu gizleme

/// Metindeki jetonlari (eskileri dahil) yildiza cevirir.
///
/// Baglanti komutu jetonu tasiyor ve terminalde calistiriliyor; gecmise, ekran
/// kaydina, favoriye ya da bir arac yanitina oyle gecmemeli. Ekran kaydinda
/// uzun satir kirilip renk dizileriyle bolunebiliyor: arama, satir sonlari ve
/// CSI dizileri atlanmis karakterler uzerinde.
pub fn mask(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut seen: Vec<usize> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'\r' | b'\n' => i += 1,
            0x1b if bytes.get(i + 1) == Some(&b'[') => {
                i += 2;
                while i < bytes.len() && !(0x40..=0x7e).contains(&bytes[i]) {
                    i += 1;
                }
                i += 1;
            }
            _ => {
                seen.push(i);
                i += 1;
            }
        }
    }

    let prefix = TOKEN_PREFIX.as_bytes();
    let mut out = bytes.to_vec();
    let mut at = 0;
    while at + prefix.len() <= seen.len() {
        if !prefix.iter().enumerate().all(|(n, b)| bytes[seen[at + n]] == *b) {
            at += 1;
            continue;
        }
        at += prefix.len();
        for _ in 0..TOKEN_HEX {
            match seen.get(at) {
                Some(&k) if bytes[k].is_ascii_hexdigit() => out[k] = b'*',
                _ => break,
            }
            at += 1;
        }
    }
    // Yalnizca ASCII baytlar ASCII ile degisti.
    String::from_utf8(out).unwrap_or_default()
}

// ---------------------------------------------------------------- araclar

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Permission {
    Read,
    Write,
    Run,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tool {
    name: String,
    permission: Permission,
    /// Arayuz her zaman soruyor (silme, geri alma, push).
    #[serde(default)]
    confirm: bool,
    /// Sorulmadan yapiliyor ama geri alinamiyor (sekme kapatma).
    #[serde(default)]
    destructive: bool,
    description: String,
    input_schema: Value,
}

/// Arac listesi JSON'da: arayuz testi ayni dosyayi okuyup her aracin bir
/// karsiligi oldugunu denetliyor.
fn tools() -> &'static [Tool] {
    static TOOLS: OnceLock<Vec<Tool>> = OnceLock::new();
    TOOLS.get_or_init(|| {
        serde_json::from_str(include_str!("mcp_tools.json")).expect("mcp_tools.json gecersiz")
    })
}

fn tool_list() -> Vec<Value> {
    tools()
        .iter()
        .map(|tool| {
            json!({
                "name": tool.name,
                "description": tool.description,
                "inputSchema": tool.input_schema,
                "annotations": {
                    "readOnlyHint": tool.permission == Permission::Read,
                    "destructiveHint": tool.confirm || tool.destructive || tool.permission == Permission::Run,
                },
            })
        })
        .collect()
}

fn denied(permission: Permission, config: &Config) -> Option<String> {
    let (allowed, name) = match permission {
        Permission::Read => (config.read, "Read"),
        Permission::Write => (config.write, "Edit"),
        Permission::Run => (config.run != Run::Off, "Run commands"),
    };
    (!allowed).then(|| {
        format!("The \"{name}\" permission is off. The user can turn it on in N-Terminal: Settings > MCP.")
    })
}

/// Semanin kullandigimiz kadari: tur, zorunlu alan, izinli degerler, sinirlar.
/// Arayuz bundan sonra alanlarin turune guveniyor.
fn check_args(schema: &Value, value: &Value, at: &str) -> Result<(), String> {
    let kind = schema["type"].as_str().unwrap_or("");
    let ok = match kind {
        "object" => value.is_object(),
        "array" => value.is_array(),
        "string" => value.is_string(),
        "boolean" => value.is_boolean(),
        "integer" => value.is_i64() || value.is_u64(),
        "number" => value.is_number(),
        _ => true,
    };
    if !ok {
        return Err(format!("{at}: expected {kind}"));
    }
    if let Some(allowed) = schema["enum"].as_array() {
        if !allowed.contains(value) {
            return Err(format!("{at}: must be one of {}", Value::from(allowed.clone())));
        }
    }
    if let Some(n) = value.as_i64() {
        if schema["minimum"].as_i64().is_some_and(|min| n < min) {
            return Err(format!("{at}: must be at least {}", schema["minimum"]));
        }
        if schema["maximum"].as_i64().is_some_and(|max| n > max) {
            return Err(format!("{at}: must be at most {}", schema["maximum"]));
        }
    }
    if let Some(items) = value.as_array() {
        for (n, item) in items.iter().enumerate() {
            check_args(&schema["items"], item, &format!("{at}[{n}]"))?;
        }
    }
    if let Some(fields) = value.as_object() {
        for name in schema["required"].as_array().into_iter().flatten().filter_map(Value::as_str) {
            if !fields.contains_key(name) {
                return Err(format!("{at}: \"{name}\" is required"));
            }
        }
        if let Some(known) = schema["properties"].as_object() {
            for (name, item) in fields {
                let Some(rule) = known.get(name) else {
                    return Err(format!("{at}: unknown field \"{name}\""));
                };
                check_args(rule, item, name)?;
            }
        }
    }
    Ok(())
}

// ----------------------------------------------------------------- sunucu

/// Ana pencereye giden cagri.
#[derive(Debug, Clone, Serialize)]
pub struct Call {
    pub id: u64,
    pub tool: String,
    pub args: Value,
    /// Komut izni; "ask" ise arayuz calistirmadan once soruyor.
    pub run: Run,
}

type Outcome = Result<String, String>;
type Bridge = Box<dyn Fn(Call) -> Result<(), String> + Send + Sync>;

struct Shared {
    file: PathBuf,
    saved: Mutex<Saved>,
    bridge: Bridge,
    pending: Mutex<HashMap<u64, mpsc::Sender<Outcome>>>,
    next_id: AtomicU64,
    connections: AtomicUsize,
}

struct Server {
    port: u16,
    stop: Arc<AtomicBool>,
    thread: std::thread::JoinHandle<()>,
}

#[derive(Default)]
struct Life {
    server: Option<Server>,
    error: Option<String>,
    /// Arayuz `mcp:call` dinleyicisini kurdu; ondan once cagri kaybolurdu.
    ready: bool,
}

pub struct Mcp {
    shared: Arc<Shared>,
    life: Mutex<Life>,
}

impl Mcp {
    pub fn new(data_root: &Path, bridge: Bridge) -> Self {
        let file = data_root.join(FILE);
        let saved = load(&file);
        Self {
            shared: Arc::new(Shared {
                file,
                saved: Mutex::new(saved),
                bridge,
                pending: Mutex::default(),
                next_id: AtomicU64::new(1),
                connections: AtomicUsize::new(0),
            }),
            life: Mutex::default(),
        }
    }

    /// Arayuz hazir; sunucu acik birakilmissa simdi baslar.
    pub fn ready(&self) {
        let mut life = self.life.lock();
        life.ready = true;
        self.apply(&mut life);
    }

    pub fn status(&self) -> Status {
        self.status_of(&self.life.lock())
    }

    fn status_of(&self, life: &Life) -> Status {
        let config = self.shared.saved.lock().config.clone();
        Status {
            url: url(config.port),
            running: life.server.is_some(),
            error: life.error.clone(),
            config,
        }
    }

    pub fn configure(&self, config: Config) -> Result<Status, String> {
        if config.port < MIN_PORT {
            return Err(format!("port en az {MIN_PORT} olmali"));
        }
        let mut life = self.life.lock();
        self.shared.update(|saved| saved.config = config)?;
        self.apply(&mut life);
        Ok(self.status_of(&life))
    }

    /// Yeni jeton; eskisiyle gelen bir sonraki istek reddediliyor.
    pub fn renew_token(&self) -> Result<(), String> {
        self.shared.update(|saved| saved.token = new_token())
    }

    /// "Tum ayarlari sifirla": sunucu kapali, izinler ve jeton bastan.
    pub fn reset(&self) -> Result<(), String> {
        let mut life = self.life.lock();
        self.shared.update(|saved| *saved = Saved { config: Config::default(), token: new_token() })?;
        self.apply(&mut life);
        Ok(())
    }

    /// Panoya gidecek metin.
    pub fn clip(&self, what: &str) -> Result<String, String> {
        let saved = self.shared.saved.lock();
        match what {
            "token" => Ok(saved.token.clone()),
            "command" => Ok(format!(
                "claude mcp add --transport http --scope user nterminal {} --header \"Authorization: Bearer {}\"",
                url(saved.config.port),
                saved.token
            )),
            _ => Err("bilinmeyen secim".into()),
        }
    }

    pub fn reply(&self, id: u64, outcome: Outcome) {
        if let Some(waiting) = self.shared.pending.lock().remove(&id) {
            let _ = waiting.send(outcome);
        }
    }

    /// Calisan sunucuyu yapilandirmaya uydurur.
    fn apply(&self, life: &mut Life) {
        let config = self.shared.saved.lock().config.clone();
        if life.server.as_ref().is_some_and(|s| config.enabled && s.port == config.port) {
            return;
        }
        if let Some(server) = life.server.take() {
            stop(server);
            // Bekleyen cagrilar 55 saniye asili kalmasin.
            self.shared.pending.lock().clear();
        }
        life.error = None;
        if !config.enabled || !life.ready {
            return;
        }
        match start(self.shared.clone(), config.port) {
            Ok(server) => life.server = Some(server),
            Err(err) => {
                // Windows, baskasinin ayricalikli tuttugu portta erisim hatasi veriyor.
                let taken = matches!(
                    err.kind(),
                    std::io::ErrorKind::AddrInUse | std::io::ErrorKind::PermissionDenied
                );
                life.error = Some(if taken { PORT_IN_USE.into() } else { err.to_string() });
            }
        }
    }
}

fn url(port: u16) -> String {
    format!("http://127.0.0.1:{port}/mcp")
}

fn start(shared: Arc<Shared>, port: u16) -> std::io::Result<Server> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port))?;
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let thread = std::thread::Builder::new().name("mcp".into()).spawn(move || {
        for stream in listener.incoming() {
            if flag.load(Ordering::SeqCst) {
                break;
            }
            let Ok(stream) = stream else {
                // Tukenen bir kaynakta (dosya tanimlayicisi) bos dongu donmesin.
                std::thread::sleep(Duration::from_millis(50));
                continue;
            };
            if shared.connections.fetch_add(1, Ordering::SeqCst) >= MAX_CONNECTIONS {
                shared.connections.fetch_sub(1, Ordering::SeqCst);
                continue;
            }
            let (shared, flag) = (shared.clone(), flag.clone());
            std::thread::spawn(move || {
                serve(&shared, port, &flag, stream);
                shared.connections.fetch_sub(1, Ordering::SeqCst);
            });
        }
    })?;
    Ok(Server { port, stop, thread })
}

/// Dinleyiciyi kapatir ve portun birakilmasini bekler: ayni portta hemen
/// yeniden acilabilsin.
fn stop(server: Server) {
    server.stop.store(true, Ordering::SeqCst);
    // `accept` bekliyor; bir baglanti onu uyandiriyor.
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, server.port));
    if TcpStream::connect_timeout(&addr, Duration::from_secs(1)).is_ok() {
        let _ = server.thread.join();
    }
}

impl Shared {
    /// Once diske: yazilamayan bir degisiklik gecerli gorunmesin.
    fn update(&self, change: impl FnOnce(&mut Saved)) -> Result<(), String> {
        let mut saved = self.saved.lock();
        let mut next = saved.clone();
        change(&mut next);
        save(&self.file, &next)?;
        *saved = next;
        Ok(())
    }

    fn call(&self, tool: &str, args: Value, run: Run) -> Outcome {
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (send, receive) = mpsc::channel();
        self.pending.lock().insert(id, send);
        if let Err(err) = (self.bridge)(Call { id, tool: tool.to_string(), args, run }) {
            self.pending.lock().remove(&id);
            return Err(err);
        }
        let outcome = receive.recv_timeout(CALL_TIMEOUT);
        self.pending.lock().remove(&id);
        match outcome {
            Ok(outcome) => outcome,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                Err("N-Terminal did not finish in time. The action may still be running; check with get_state or wait_command.".into())
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => Err("The MCP server was stopped.".into()),
        }
    }
}

// ------------------------------------------------------------------- HTTP

struct Request {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

struct Response {
    status: u16,
    body: Option<Value>,
}

impl Response {
    fn empty(status: u16) -> Self {
        Self { status, body: None }
    }

    fn error(status: u16, id: Value, code: i64, message: &str) -> Self {
        Self {
            status,
            body: Some(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })),
        }
    }

    fn result(id: Value, result: Value) -> Self {
        Self { status: 200, body: Some(json!({ "jsonrpc": "2.0", "id": id, "result": result })) }
    }
}

fn serve(shared: &Shared, port: u16, stopped: &AtomicBool, mut stream: TcpStream) {
    let response = match read_request(shared, port, &mut stream) {
        Ok(_) if stopped.load(Ordering::SeqCst) => Response::empty(503),
        Ok(request) => handle(shared, &request),
        Err(response) => response,
    };
    let _ = write_response(&mut stream, &response);
    // Okunmamis govdeyle kapatilan soket yaniti da dusuruyor (Windows, RST).
    let _ = stream.shutdown(std::net::Shutdown::Write);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(200)));
    let _ = std::io::copy(&mut stream.take(MAX_BODY as u64), &mut std::io::sink());
}

/// Istegi okur. Denetimler GOVDEDEN ONCE: jetonsuz biri dort megabayt
/// okutamasin.
fn read_request(shared: &Shared, port: u16, stream: &mut TcpStream) -> Result<Request, Response> {
    let bad = |_| Response::empty(400);
    let deadline = Instant::now() + REQUEST_TIMEOUT;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(REQUEST_TIMEOUT));
    let mut writer = stream.try_clone().map_err(bad)?;
    let mut reader = BufReader::new(stream);

    let mut head = (&mut reader).take(MAX_HEAD);
    let mut lines: Vec<String> = Vec::new();
    loop {
        let mut line = Vec::new();
        head.read_until(b'\n', &mut line).map_err(bad)?;
        if Instant::now() > deadline {
            return Err(Response::empty(408));
        }
        // Sinir doldu ya da baglanti yarida kesildi.
        if line.last() != Some(&b'\n') {
            return Err(Response::empty(if head.limit() == 0 { 431 } else { 400 }));
        }
        let line = String::from_utf8(line).map_err(|_| Response::empty(400))?;
        let line = line.trim_end_matches(['\r', '\n']).to_string();
        if line.is_empty() {
            break;
        }
        lines.push(line);
    }

    let mut first = lines.first().map(String::as_str).unwrap_or("").split(' ');
    let method = first.next().unwrap_or("").to_string();
    let path = first.next().unwrap_or("").to_string();
    if !first.next().is_some_and(|v| v.starts_with("HTTP/1.")) {
        return Err(Response::empty(400));
    }
    let mut headers = HashMap::new();
    for line in &lines[1..] {
        let (name, value) = line.split_once(':').ok_or_else(|| Response::empty(400))?;
        // Yinelenen baslik belirsiz: hangisi denetlendi, hangisi kullanildi.
        if headers.insert(name.to_ascii_lowercase(), value.trim().to_string()).is_some()
            && matches!(
                name.to_ascii_lowercase().as_str(),
                "host" | "origin" | "authorization" | "content-length"
            )
        {
            return Err(Response::empty(400));
        }
    }

    let mut request = Request { method, path, headers, body: Vec::new() };
    if let Some(refused) = refuse(shared, port, &request) {
        return Err(refused);
    }

    if request.headers.contains_key("transfer-encoding") {
        return Err(Response::empty(411));
    }
    let length: usize = match request.headers.get("content-length") {
        Some(value) => value.parse().map_err(|_| Response::empty(400))?,
        None => return Err(Response::empty(411)),
    };
    if length > MAX_BODY {
        return Err(Response::empty(413));
    }
    if request.headers.get("expect").is_some_and(|v| v.eq_ignore_ascii_case("100-continue")) {
        writer.write_all(b"HTTP/1.1 100 Continue\r\n\r\n").map_err(bad)?;
    }
    let mut body = vec![0; length];
    let mut filled = 0;
    while filled < length {
        let n = reader.read(&mut body[filled..]).map_err(bad)?;
        if n == 0 {
            return Err(Response::empty(400));
        }
        if Instant::now() > deadline {
            return Err(Response::empty(408));
        }
        filled += n;
    }
    request.body = body;
    Ok(request)
}

/// Govdeye bakmadan reddedilen istekler. Jeton 404 ve 405'ten once: jetonsuz
/// istek sunucu hakkinda bir sey ogrenmesin.
fn refuse(shared: &Shared, port: u16, request: &Request) -> Option<Response> {
    let ours = [format!("127.0.0.1:{port}"), format!("localhost:{port}")];
    let host = request.headers.get("host").map(|h| h.to_ascii_lowercase());
    if !host.is_some_and(|h| ours.contains(&h)) {
        return Some(Response::empty(403));
    }
    if let Some(origin) = request.headers.get("origin") {
        let origin = origin.to_ascii_lowercase();
        if !origin.strip_prefix("http://").is_some_and(|o| ours.iter().any(|h| h == o)) {
            return Some(Response::empty(403));
        }
    }
    let given = request
        .headers
        .get("authorization")
        .and_then(|value| value.split_once(' '))
        .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("bearer"))
        .map(|(_, token)| token.trim())
        .unwrap_or("");
    if !same_token(given, &shared.saved.lock().token) {
        return Some(Response::empty(401));
    }
    if request.path != "/mcp" {
        return Some(Response::empty(404));
    }
    if request.method != "POST" {
        return Some(Response::empty(405));
    }
    None
}

/// Sabit zamanli: suresi kac karakterin tuttugunu soylemesin.
fn same_token(given: &str, token: &str) -> bool {
    given.len() == token.len()
        && std::hint::black_box(given.bytes().zip(token.bytes()).fold(0u8, |acc, (a, b)| acc | (a ^ b))) == 0
}

fn write_response(stream: &mut TcpStream, response: &Response) -> std::io::Result<()> {
    let reason = match response.status {
        200 => "OK",
        202 => "Accepted",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        408 => "Request Timeout",
        411 => "Length Required",
        413 => "Content Too Large",
        431 => "Request Header Fields Too Large",
        _ => "Service Unavailable",
    };
    let body = response.body.as_ref().map(Value::to_string).unwrap_or_default();
    let mut head = format!(
        "HTTP/1.1 {} {reason}\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: {}\r\n",
        response.status,
        body.len()
    );
    match response.status {
        401 => head.push_str("WWW-Authenticate: Bearer\r\n"),
        405 => head.push_str("Allow: POST\r\n"),
        _ => {}
    }
    if !body.is_empty() {
        head.push_str("Content-Type: application/json\r\n");
    }
    head.push_str("\r\n");
    head.push_str(&body);
    stream.write_all(head.as_bytes())?;
    stream.flush()
}

// --------------------------------------------------------------- JSON-RPC

/// Tek bir JSON-RPC iletisi.
///
/// Iki donem birlikte: 2026-07-28 her istekte surumunu `_meta`da tasiyor,
/// oncekiler `initialize` ile basliyor. Durum tutulmuyor, `Mcp-Session-Id`
/// verilmiyor.
fn handle(shared: &Shared, request: &Request) -> Response {
    let Ok(message) = serde_json::from_slice::<Value>(&request.body) else {
        return Response::error(400, Value::Null, -32700, "Parse error");
    };
    let Some(method) = message["method"].as_str().filter(|_| message["jsonrpc"] == "2.0") else {
        return Response::error(400, Value::Null, -32600, "Invalid Request");
    };
    let id = match message.get("id") {
        None => return Response::empty(202),
        Some(id) if id.is_string() || id.is_number() => id.clone(),
        Some(_) => return Response::error(400, Value::Null, -32600, "Invalid Request"),
    };
    let params = &message["params"];
    let header = request.headers.get("mcp-protocol-version").map(String::as_str);
    let modern = !params["_meta"][META_VERSION].is_null() || header == Some(MODERN);

    if modern {
        if let Some(refused) = check_modern(request, method, params, &id) {
            return refused;
        }
    } else if header.is_some_and(|v| !LEGACY.contains(&v)) {
        return unsupported(id, header.unwrap_or(""));
    }

    let mut result = match method {
        "initialize" if !modern => {
            let asked = params["protocolVersion"].as_str().unwrap_or("");
            let version = LEGACY.iter().find(|v| **v == asked).unwrap_or(&LEGACY[0]);
            json!({
                "protocolVersion": version,
                "capabilities": { "tools": {} },
                "serverInfo": server_info(),
                "instructions": INSTRUCTIONS,
            })
        }
        "ping" if !modern => json!({}),
        "server/discover" if modern => json!({
            "supportedVersions": supported(),
            "capabilities": { "tools": {} },
            "instructions": INSTRUCTIONS,
            "ttlMs": 0,
            "cacheScope": "private",
        }),
        "tools/list" if modern => json!({ "tools": tool_list(), "ttlMs": 0, "cacheScope": "private" }),
        "tools/list" => json!({ "tools": tool_list() }),
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or("");
            let Some(tool) = tools().iter().find(|tool| tool.name == name) else {
                return Response::error(200, id, -32602, "Unknown tool");
            };
            let args = params.get("arguments").cloned().unwrap_or_else(|| Value::Object(Map::new()));
            let (text, failed) = match run_tool(shared, tool, args) {
                Ok(text) => (text, false),
                Err(text) => (text, true),
            };
            json!({ "content": [{ "type": "text", "text": mask(&text) }], "isError": failed })
        }
        _ => return Response::error(if modern { 404 } else { 200 }, id, -32601, "Method not found"),
    };
    if modern {
        result["resultType"] = "complete".into();
        result["_meta"] = json!({ META_SERVER: server_info() });
    }
    Response::result(id, result)
}

fn run_tool(shared: &Shared, tool: &Tool, args: Value) -> Outcome {
    let config = shared.saved.lock().config.clone();
    if let Some(reason) = denied(tool.permission, &config) {
        return Err(reason);
    }
    check_args(&tool.input_schema, &args, "arguments")?;
    shared.call(&tool.name, args, config.run)
}

fn server_info() -> Value {
    json!({ "name": "nterminal", "title": "N-Terminal", "version": env!("CARGO_PKG_VERSION") })
}

fn supported() -> Vec<&'static str> {
    std::iter::once(MODERN).chain(LEGACY).collect()
}

fn unsupported(id: Value, asked: &str) -> Response {
    let mut response = Response::error(400, id, -32022, "Unsupported protocol version");
    if let Some(body) = &mut response.body {
        body["error"]["data"] = json!({ "supported": supported(), "requested": asked });
    }
    response
}

/// 2026-07-28'in zorunlu baslik ve `_meta` kurallari.
fn check_modern(request: &Request, method: &str, params: &Value, id: &Value) -> Option<Response> {
    let mismatch =
        |name: &str| Response::error(400, id.clone(), -32020, &format!("Header mismatch: {name}"));
    let header = |name: &str| request.headers.get(name).map(String::as_str);
    let version = params["_meta"][META_VERSION].as_str();

    if version.is_none() || header("mcp-protocol-version") != version {
        return Some(mismatch("MCP-Protocol-Version"));
    }
    if version != Some(MODERN) {
        return Some(unsupported(id.clone(), version.unwrap_or("")));
    }
    if !params["_meta"][META_CAPABILITIES].is_object() {
        return Some(Response::error(400, id.clone(), -32602, "Missing clientCapabilities"));
    }
    if header("mcp-method") != Some(method) {
        return Some(mismatch("Mcp-Method"));
    }
    if method == "tools/call" && header("mcp-name").map(decode_name).as_deref() != params["name"].as_str() {
        return Some(mismatch("Mcp-Name"));
    }
    None
}

/// ASCII disi adlar `=?base64?...?=` biciminde geliyor.
fn decode_name(value: &str) -> String {
    use base64::Engine;
    value
        .strip_prefix("=?base64?")
        .and_then(|v| v.strip_suffix("?="))
        .and_then(|v| base64::engine::general_purpose::STANDARD.decode(v).ok())
        .and_then(|v| String::from_utf8(v).ok())
        .unwrap_or_else(|| value.to_string())
}

// ------------------------------------------------------------ dosya siniri

/// MCP'nin eristigi dosyanin gercek yolu; izin yoksa hata.
///
/// Yalnizca acik sekmelerin klasorleri (`roots`). Sembolik baglanti ve `..`
/// cozulmus yola bakiliyor. Reddedilenler:
///
///  * Ev klasoru ya da ustu kok sayilmiyor: orada duran bir sekme `.ssh`den
///    kabuk acilis dosyalarina kadar her seyi acardi.
///  * `.git`: icine yazilan bir kanca komut calistirir, `config` kimlik
///    bilgisi tasiyabiliyor.
///  * Uygulamanin veri klasoru: MCP kendi izinlerini ve jetonunu degistiremez.
pub fn allowed_path(roots: &[String], path: &str, data_root: &Path, home: Option<&Path>) -> Result<PathBuf, String> {
    let real = |p: &Path| std::fs::canonicalize(p).ok();
    let home = home.and_then(real);
    let roots: Vec<PathBuf> = roots
        .iter()
        .filter_map(|root| real(Path::new(root)))
        .filter(|root| !home.as_ref().is_some_and(|h| h.starts_with(root)))
        .collect();
    if roots.is_empty() {
        return Err("No project folder is open. File tools work inside the folders of open tabs; the home folder and folders above it do not count.".into());
    }

    let asked = Path::new(path);
    if !asked.is_absolute() {
        return Err("Path must be absolute.".into());
    }
    // Henuz olmayan dosyada klasoru cozuluyor.
    let target = match real(asked) {
        Some(found) => found,
        None => {
            let name = asked.file_name().ok_or("Invalid path.")?;
            if cfg!(windows) && name.to_string_lossy().contains(':') {
                return Err("Invalid file name.".into());
            }
            let parent = asked.parent().and_then(real).ok_or("Folder not found.")?;
            parent.join(name)
        }
    };

    let Some(inside) = roots.iter().find_map(|root| target.strip_prefix(root).ok()) else {
        return Err("The path is outside the folders of the open tabs.".into());
    };
    let git = |part: Component| {
        // Windows sondaki nokta ve boslugu atiyor: ".git." de ".git".
        let name = part.as_os_str().to_string_lossy().to_lowercase();
        name.trim_end_matches(['.', ' ']) == ".git"
    };
    if inside.components().any(git) {
        return Err("Files inside .git are not accessible.".into());
    }
    if real(data_root).is_some_and(|data| target.starts_with(data)) {
        return Err("N-Terminal's own data folder is not accessible.".into());
    }
    Ok(plain(target))
}

/// Windows `canonicalize` yollari `\\?\` onekiyle veriyor; git ve arayuz duz
/// bicimi bekliyor.
fn plain(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    match text.strip_prefix(r"\\?\") {
        Some(rest) => PathBuf::from(rest),
        None => path,
    }
}

/// Dosyayi yazar; var olani yalnizca `overwrite` ile degistirir.
pub fn write_file(target: &Path, text: &str, overwrite: bool) -> Result<(), String> {
    if overwrite {
        return std::fs::write(target, text).map_err(|e| e.to_string());
    }
    let mut file = std::fs::File::create_new(target).map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => "The file already exists. Set overwrite to replace it.".to_string(),
        _ => e.to_string(),
    })?;
    file.write_all(text.as_bytes()).map_err(|e| e.to_string())
}

#[cfg(test)]
#[path = "mcp_tests.rs"]
mod tests;

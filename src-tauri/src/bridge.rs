//! Agdan gelen HTTP istegini bu bilgisayardaki sunucuya ileten kopru.
//!
//! Gelistirme sunuculari yalnizca `localhost`u taniyor: yabanci `Host`u
//! reddediyorlar (Vite, ASP.NET), sayfalari da API'yi `http://localhost:1452`
//! diye cagiriyor. Portu oldugu gibi aktarmak bu yuzden yetmiyor (olculdu: sayfa
//! geliyor; API, WebSocket ve gorsel hic calismiyor). Gelen istekte ag adresi
//! `localhost`a, donen baslikta ve metinde acik portlarin `localhost`u ag
//! adresine cevriliyor.
//!
//! Ziyaretciyle hep `http`: gelistirme sertifikasi onun bilgisayarinda gecerli
//! degil. `https` konusan sunucuya TLS burada aciliyor.
//!
//! Ziyaretcinin bir baglantisina sunucuda bir baglanti, istekler sirayla.
//! Baglanti paylasilmiyor: govdenin sinirini yanlis okutan biri yalnizca kendi
//! istegini bozuyor.

use regex::bytes::{Captures, Regex};
use std::collections::BTreeSet;
use std::future::{poll_fn, Future};
use std::io::{Error, ErrorKind, Result};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4};
use std::pin::{pin, Pin};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};
use std::task::{Context, Poll, Waker};
use std::time::{Duration, Instant};
use tokio::io::{
    AsyncBufRead, AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader,
    ReadHalf, WriteHalf,
};
use tokio::net::tcp::{OwnedReadHalf, OwnedWriteHalf};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;
use tokio::task::JoinSet;
use tokio::time::{sleep, timeout};

const MAX_HEAD: u64 = 64 * 1024;
const MAX_HEADERS: usize = 128;
const MAX_LINE: u64 = 8 * 1024;
/// Bir kopruye ayni anda baglanabilen.
const MAX_VISITS: usize = 256;
/// Istek beklenen sure; tarayicilar bos baglantiyi dakikalarca acik tutuyor.
const IDLE: Duration = Duration::from_secs(120);
const CONNECT: Duration = Duration::from_secs(5);
/// Yeniden baslayan sunucunun beklendigi sure: portu acildiktan sonra yeni
/// surecini izleyicinin de tanimasi gerekiyor (`lan::TICK`).
const RETURN: Duration = Duration::from_millis(if cfg!(test) { 400 } else { 4000 });
/// Kapatilan baglantida ziyaretcinin gonderdiklerini okuma suresi.
const LINGER: Duration = Duration::from_secs(2);
/// `probe`: sunucunun ilk istegi yavas olabiliyor.
const ANSWER: Duration = Duration::from_secs(10);
/// `preview`: okunan en cok betik ve ayrilan sure; ilk istekte derleyen sunucu
/// (Next) yavas.
const MAX_SCRIPTS: usize = 500;
const PREVIEW: Duration = Duration::from_secs(60);
/// Sayfa daha okunuyorken bir yanitin bekletildigi en uzun sure.
const READING: Duration = Duration::from_millis(if cfg!(test) { 1000 } else { 3000 });
const MAX_SCRIPT: usize = 16 * 1024 * 1024;

/// Sunucunun bu bilgisayardaki yeri.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Target {
    pub at: SocketAddr,
    /// https konusuyor.
    pub tls: bool,
}

/// Koprulerin sordugu ortak durum (`lan.rs`).
pub trait Routes: Send + Sync + 'static {
    /// Agdaki adresimiz.
    fn address(&self) -> Ipv4Addr;
    fn admits(&self, peer: IpAddr) -> bool;
    /// Yerel portun agdaki portu; cogunlukla ayni.
    fn shared(&self, port: u16) -> Option<u16>;
    /// Agdaki portun yerel portu ve https konusup konusmadigi.
    fn behind(&self, shared: u16) -> Option<(u16, bool)>;
    /// Sunucu su an yoksa `None`.
    fn target(&self, port: u16) -> Option<Target>;
    /// Okudugumuz sayfa (`preview`) `port`u cagiriyor: acilabiliyorsa onunla
    /// acilir.
    ///
    /// Kutulu: acilan port da okunuyor, turu kendini iceriyor.
    fn found(self: &Arc<Self>, by: u16, port: u16) -> Opening<'_>;
    /// `port`un sayfasi daha okunuyorsa, bitince kapanan kanal.
    fn reading(&self, port: u16) -> Option<watch::Receiver<()>>;
}

pub type Opening<'a> = Pin<Box<dyn Future<Output = ()> + Send + 'a>>;

/// Gelenleri karsilar. Gorev birakilinca acik baglantilar da kapaniyor.
pub async fn run<R: Routes>(listener: TcpListener, port: u16, routes: Arc<R>) {
    let mut visits = JoinSet::new();
    loop {
        while visits.try_join_next().is_some() {}
        let Ok((stream, peer)) = listener.accept().await else {
            // Tukenen bir kaynakta bos dongu donmesin.
            sleep(Duration::from_millis(50)).await;
            continue;
        };
        let peer = peer.ip();
        if visits.len() < MAX_VISITS && routes.admits(peer) {
            let visit = Visit { peer, port, routes: routes.clone() };
            visits.spawn(async move { visit.serve(stream).await });
        }
    }
}

/// Sunucu HTTP'ye yanit veriyor mu; `Some(true)`: yerelde https konusuyor.
///
/// Once `Host`suz istek: cogu sunucu onu uygulamaya vardirmadan 400 ile
/// yanitliyor (RFC 9112 3.2), ilk istekte derleyen uygulama (Next) beklenmiyor.
/// Ama https bekleyen port da duz http'ye 400 verebiliyor, Django da `Host`suza.
/// TLS'e ilki yanit veriyor; ikincisi susuyor, onu `Host`lu istek gosteriyor.
pub async fn probe(at: SocketAddr) -> Option<bool> {
    let host = format!("Host: localhost:{}\r\n", at.port());
    let asked = async {
        match ask(at, false, "").await {
            Some(400) => {
                let secure = async { Some(Link::open(Target { at, tls: true }).await.is_ok()) };
                let plain = async {
                    match ask(at, false, &host).await {
                        Some(status) if status != 400 => Some(false),
                        _ => std::future::pending().await,
                    }
                };
                first(secure, plain).await
            }
            Some(_) => Some(false),
            None if ask(at, true, "").await.is_some() => Some(true),
            // `Host`suz istegi yanitlamadan kapatan sunucu.
            None => ask(at, false, &host).await.map(|_| false),
        }
    };
    timeout(ANSWER, asked).await.ok()?
}

/// Yanitin durumu; HTTP degilse `None`.
async fn ask(at: SocketAddr, tls: bool, host: &str) -> Option<u16> {
    let mut link = Link::open(Target { at, tls }).await.ok()?;
    let request = format!("HEAD / HTTP/1.1\r\n{host}Connection: close\r\n\r\n");
    link.write.write_all(request.as_bytes()).await.ok()?;
    link.write.flush().await.ok()?;
    let first = line(&mut link.read).await.ok()?;
    let status = first.strip_prefix(b"HTTP/1.")?.get(2..5)?;
    std::str::from_utf8(status).ok()?.parse().ok()
}

/// Sayfayi ve betiklerini okur, cagirdiklarini bildirir (`Routes::found`).
///
/// Yalnizca uygulama acilirken. Ziyaretciye giden yanita bakmak da akla geliyor
/// ama istedigi portu adrese yazip hata sayfasinda yansittiran ziyaretci,
/// acilmamis bir uygulamayi acardi.
pub async fn preview<R: Routes>(port: u16, routes: Arc<R>) {
    let visit = Visit { peer: IpAddr::from(Ipv4Addr::LOCALHOST), port, routes };
    let reading = async {
        let mut paths = vec!["/".to_string()];
        let mut at = 0;
        while at < paths.len() {
            let path = paths[at].clone();
            at += 1;
            let Some((text, links)) = visit.fetch(&path).await else { continue };
            for port in visit.others(&text) {
                visit.routes.found(visit.port, port).await;
            }
            for link in links {
                if paths.len() < MAX_SCRIPTS && !paths.contains(&link) {
                    paths.push(link);
                }
            }
        }
    };
    let _ = timeout(PREVIEW, reading).await;
}

// ------------------------------------------------------------- baglanti

/// Ziyaretcinin bir baglantisi.
struct Visit<R> {
    peer: IpAddr,
    port: u16,
    routes: Arc<R>,
}

/// Sunucuya giden istek ve yanitta gereken yani.
struct Asked {
    message: Vec<u8>,
    /// HTTP/1.1: govdesi parcali gonderilebiliyor.
    modern: bool,
    /// Ziyaretci baglantiyi acik tutuyor.
    keep: bool,
    /// Yanitin govdesi olmayacak.
    head_only: bool,
}

enum Reply {
    /// Tamam; iki baglanti da yeniden kullanilabiliyor mu.
    Done { visitor: bool, server: bool },
    Upgraded,
    /// Sunucu yanit vermeden kapatti ya da yaniti HTTP degil.
    Silent,
    /// Ziyaretci kapatti.
    Gone,
}

impl<R: Routes> Visit<R> {
    async fn serve(&self, visitor: TcpStream) -> Result<()> {
        let _ = visitor.set_nodelay(true);
        let (read, mut write) = visitor.into_split();
        let mut read = BufReader::new(read);
        let mut server: Option<Link> = None;
        loop {
            let Ok(Ok(Some(head))) = timeout(IDLE, head(&mut read)).await else { return Ok(()) };
            let Some(request) = Request::parse(&head) else {
                return refuse(read, write, "400 Bad Request").await;
            };
            let Some(body) = request.headers.body(false) else {
                return refuse(read, write, "400 Bad Request").await;
            };
            if !self.own_host(&request.headers) {
                return refuse(read, write, "403 Forbidden").await;
            }
            let asked = self.inward(&request, body);
            // Sunucu bos duran baglantiyi kapatmis olabilir (Node bes saniyede).
            server = server.and_then(Link::if_open);
            let mut fresh = false;
            let reply = loop {
                let link = match &mut server {
                    Some(link) => link,
                    None => {
                        fresh = true;
                        match self.connect().await {
                            Ok(link) => server.insert(link),
                            Err(_) => return down(&request, read, write).await,
                        }
                    }
                };
                match exchange(self, link, &mut read, &mut write, &asked, body).await? {
                    // Tam o anda kapatti; govdesiz istek yeniden gonderilebiliyor.
                    Reply::Silent if !fresh && matches!(body, Body::Empty) => server = None,
                    reply => break reply,
                }
            };
            match reply {
                Reply::Gone => return Ok(()),
                Reply::Done { visitor: false, .. } => return finish(read, write).await,
                Reply::Done { server: true, .. } => {}
                Reply::Done { .. } => server = None,
                Reply::Silent => return down(&request, read, write).await,
                Reply::Upgraded => {
                    let Some(Link { read: from, write: to }) = server else { return Ok(()) };
                    let mut visitor = tokio::io::join(read, write);
                    let mut server = tokio::io::join(from, to);
                    tokio::io::copy_bidirectional(&mut visitor, &mut server).await?;
                    return Ok(());
                }
            }
        }
    }

    async fn connect(&self) -> Result<Link> {
        let start = Instant::now();
        loop {
            let link = match self.routes.target(self.port) {
                Some(target) => Link::open(target).await,
                None => Err(ErrorKind::NotConnected.into()),
            };
            let closed = self.routes.shared(self.port).is_none();
            if link.is_ok() || closed || start.elapsed() >= RETURN {
                return link;
            }
            sleep(Duration::from_millis(100)).await;
        }
    }

    /// Baska bir ad bu adrese cozduruluyor olabilir (DNS rebinding).
    fn own_host(&self, headers: &Headers) -> bool {
        let mut hosts = headers.all("host");
        let (Some(host), None) = (hosts.next(), hosts.next()) else { return false };
        let Some(port) = self.routes.shared(self.port) else { return false };
        let ours = SocketAddrV4::new(self.routes.address(), port);
        host == ours.to_string().as_bytes()
            || (port == 80 && host == ours.ip().to_string().as_bytes())
    }

    /// Istegin sunucuya giden hali: bu bilgisayardan geliyormus gibi.
    fn inward(&self, request: &Request, body: Body) -> Asked {
        let Request { method, path, modern, keep, headers } = request;
        let translate = |text: &[u8]| inward(text, &*self.routes);
        let mut message = format!("{method} ").into_bytes();
        message.extend(translate(path.as_bytes()));
        message.extend(format!(" HTTP/1.1\r\nHost: localhost:{}\r\n", self.port).bytes());
        for (name, value) in &headers.0 {
            match name.as_str() {
                // Sikistirilmis govde cevrilemiyor. `X-Forwarded-For`u ziyaretci
                // yazarsa uygulama onu baskasi sanir.
                "host" | "accept-encoding" | "forwarded" => {}
                name if is_hop(name) || name.starts_with("x-forwarded-") => {}
                "origin" | "referer" => put(&mut message, name, &translate(value)),
                name => put(&mut message, name, value),
            }
        }
        put(&mut message, "x-forwarded-for", self.peer.to_canonical().to_string().as_bytes());
        if request.upgrades() {
            put(&mut message, "connection", b"Upgrade");
            put(&mut message, "upgrade", b"websocket");
        } else {
            put(&mut message, "connection", b"keep-alive");
        }
        if matches!(body, Body::Chunked(_)) {
            put(&mut message, "transfer-encoding", b"chunked");
        }
        message.extend(b"\r\n");
        Asked { message, modern: *modern, keep: *keep, head_only: method == "HEAD" }
    }

    /// Sunucunun yanitini cevirerek ziyaretciye iletir.
    async fn answer(
        &self,
        from: &mut BufReader<ReadHalf<Box<dyn Stream>>>,
        write: &mut OwnedWriteHalf,
        asked: &Asked,
        sent: &AtomicBool,
    ) -> Result<Reply> {
        let response = loop {
            let Ok(Some(head)) = head(from).await else { return Ok(Reply::Silent) };
            let Some(response) = Response::parse(&head) else { return Ok(Reply::Silent) };
            if response.status == 101 || response.status >= 200 {
                break response;
            }
            // "100 Continue": asil yanit arkasindan geliyor.
            write.write_all(&head).await?;
        };
        let Response { status, headers, .. } = &response;
        let upgraded = *status == 101;
        let empty = asked.head_only || upgraded || matches!(status, 204 | 304);
        let Some(mut body) = headers.body(true).map(|body| if empty { Body::Empty } else { body })
        else {
            return Ok(Reply::Silent);
        };
        let kind = headers.kind();
        let plain = headers.get("content-encoding").is_none_or(|v| v.eq_ignore_ascii_case(b"identity"));
        // Kesitin (206) boyu basliginda yazili: cevrilirse tutmaz.
        let text = is_text(&kind) && plain && *status != 206;
        let mut patience = READING;
        if let Some(location) = headers.get("location") {
            self.settle(location, &mut patience).await;
        }

        // Cevrilen metnin boyu degisiyor: parcali gidiyor.
        let sized = empty || (!text && matches!(body, Body::Length(_)));
        let chunked = !sized && asked.modern;
        let keep = asked.keep && (sized || chunked);
        let server = response.keep && !matches!(body, Body::ToEnd);
        write.write_all(&self.outward(&response, text, chunked, keep)).await?;
        if upgraded {
            return Ok(Reply::Upgraded);
        }
        let mut held = Held::default();
        while let Some(part) = body.next(from).await? {
            let part = if text {
                let ready = held.push(&part);
                self.settle(&ready, &mut patience).await;
                held.translate(&ready, &*self.routes)
            } else {
                part
            };
            write_part(write, &part, chunked).await?;
        }
        let rest = held.take();
        self.settle(&rest, &mut patience).await;
        write_part(write, &held.translate(&rest, &*self.routes), chunked).await?;
        if chunked {
            write.write_all(b"0\r\n\r\n").await?;
        }
        Ok(Reply::Done { visitor: keep && sent.load(Ordering::Relaxed), server })
    }

    /// Yanitin ziyaretciye giden basligi.
    fn outward(&self, response: &Response, text: bool, chunked: bool, keep: bool) -> Vec<u8> {
        let Response { status, reason, headers, .. } = response;
        let translate = |text: &[u8]| outward(text, 0, &*self.routes);
        let mut head = format!("HTTP/1.1 {status} {reason}\r\n").into_bytes();
        for (name, value) in &headers.0 {
            match name.as_str() {
                // Ziyaretci http kullaniyor.
                "strict-transport-security" | "alt-svc" => {}
                "content-length" if text || chunked => {}
                // Metin acik portlara gore degisiyor: saklanan kopya yanlis adresi
                // gosterirdi.
                "etag" | "last-modified" | "cache-control" | "expires" if text => {}
                name if is_hop(name) => {}
                "set-cookie" => put(&mut head, name, &without(value, needs_https)),
                "content-security-policy" => {
                    let value = without(value, |part| part == b"upgrade-insecure-requests");
                    put(&mut head, name, &translate(&value));
                }
                name => put(&mut head, name, &translate(value)),
            }
        }
        if text {
            put(&mut head, "cache-control", b"no-cache");
        }
        if chunked {
            put(&mut head, "transfer-encoding", b"chunked");
        }
        if *status == 101 {
            put(&mut head, "connection", b"Upgrade");
            put(&mut head, "upgrade", b"websocket");
        } else {
            put(&mut head, "connection", if keep { b"keep-alive" } else { b"close" });
        }
        head.extend(b"\r\n");
        head
    }

    /// Metinde gecen oteki yerel portlar.
    fn others(&self, text: &[u8]) -> BTreeSet<u16> {
        let ports = LOCAL.captures_iter(text).filter_map(|found| local_port(&found, text, 0));
        ports.filter(|port| *port != self.port).collect()
    }

    /// Metindeki port, sayfanin okunmasi surdugu icin acilmamis olabilir.
    /// `patience`: bu yanit icin kalan bekleme; hic acilmayacak port her parcada
    /// yeniden beklenmesin.
    async fn settle(&self, text: &[u8], patience: &mut Duration) {
        let Some(mut reading) = self.routes.reading(self.port) else { return };
        if self.others(text).iter().any(|port| self.routes.shared(*port).is_none()) {
            let start = Instant::now();
            let _ = timeout(*patience, reading.changed()).await;
            *patience = patience.saturating_sub(start.elapsed());
        }
    }

    /// Sunucudaki sayfa ya da betik ve yukledikleri; yonlendiriyorsa adresi.
    async fn fetch(&self, path: &str) -> Option<(Vec<u8>, Vec<String>)> {
        let mut link = self.connect().await.ok()?;
        let request = format!(
            "GET {path} HTTP/1.1\r\nHost: localhost:{}\r\nAccept: text/html,*/*\r\nConnection: close\r\n\r\n",
            self.port
        );
        link.write.write_all(request.as_bytes()).await.ok()?;
        link.write.flush().await.ok()?;
        let response = Response::parse(&head(&mut link.read).await.ok()??)?;
        if let Some(location) = response.headers.get("location") {
            return Some((location.to_vec(), self.moved(path, location).into_iter().collect()));
        }
        let kind = response.headers.kind();
        if response.status != 200 || !(kind == "text/html" || kind.ends_with("javascript")) {
            return None;
        }
        let mut body = response.headers.body(true)?;
        let mut page = Vec::new();
        while let Some(part) = body.next(&mut link.read).await.ok()? {
            page.extend(part);
            if page.len() > MAX_SCRIPT {
                return None;
            }
        }
        let code = if kind == "text/html" { code(&page) } else { page };
        let links = scripts(&code, path);
        Some((code, links))
    }

    /// Yonlendirilen yer ayni sunucudaysa yolu.
    fn moved(&self, from: &str, location: &[u8]) -> Option<String> {
        let to = std::str::from_utf8(location).ok()?;
        let origins = ["http", "https"].map(|scheme| format!("{scheme}://localhost:{}/", self.port));
        match origins.iter().find_map(|origin| to.strip_prefix(origin.as_str())) {
            Some(path) => resolve("/", path),
            None => resolve(from, to),
        }
    }
}

/// Bir istek ve yaniti. Ikisi ayni anda akiyor: sunucu govdenin sonunu
/// beklemeden yanitlayabiliyor.
async fn exchange<R: Routes>(
    visit: &Visit<R>,
    link: &mut Link,
    read: &mut BufReader<OwnedReadHalf>,
    write: &mut OwnedWriteHalf,
    asked: &Asked,
    mut body: Body,
) -> Result<Reply> {
    let Link { read: from, write: to } = link;
    let sent = AtomicBool::new(false);
    let sending = async {
        let chunked = matches!(body, Body::Chunked(_));
        let all = async {
            to.write_all(&asked.message).await?;
            while let Some(part) = body.next(read).await? {
                write_part(to, &part, chunked).await?;
            }
            if chunked {
                to.write_all(b"0\r\n\r\n").await?;
            }
            to.flush().await
        };
        sent.store(all.await.is_ok(), Ordering::Relaxed);
        gone(read).await;
        Ok(Reply::Gone)
    };
    first(visit.answer(from, write, asked, &sent), sending).await
}

/// Ziyaretci baglantiyi kapatinca doner; ardindan gelen istek yerinde kaliyor.
async fn gone(read: &mut BufReader<OwnedReadHalf>) {
    let more = matches!(read.fill_buf().await, Ok(more) if !more.is_empty());
    if more {
        // Okunmamis veri dururken kapanis gorulmuyor.
        sleep(IDLE).await;
    }
}

/// Ilk biten; oteki yarida birakiliyor.
async fn first<T>(a: impl Future<Output = T>, b: impl Future<Output = T>) -> T {
    let (mut a, mut b) = (pin!(a), pin!(b));
    poll_fn(|cx| match a.as_mut().poll(cx) {
        Poll::Pending => b.as_mut().poll(cx),
        ready => ready,
    })
    .await
}

/// Sunucuya iletilmeyen istek; baglanti kapaniyor.
async fn refuse(
    read: BufReader<OwnedReadHalf>,
    mut write: OwnedWriteHalf,
    status: &str,
) -> Result<()> {
    let head = format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    write.write_all(head.as_bytes()).await?;
    finish(read, write).await
}

const DOWN: &str = "Uygulama \u{15f}u anda yan\u{131}t vermiyor.\nThe app is not responding right now.\n";

/// Sunucu yok. Sayfaya gidene soyleniyor, sayfasi da kendisi yenileniyor.
///
/// Betigin istegi yanitsiz kapaniyor, sunucunun kendisine baglanmis gibi: hata
/// yaniti alan eski Vite (5) sunucu geri geldi sanip sayfayi yeniliyor, olay
/// akisi (SSE) da bir daha baglanmiyor.
async fn down(
    request: &Request,
    read: BufReader<OwnedReadHalf>,
    mut write: OwnedWriteHalf,
) -> Result<()> {
    if request.wants_page() {
        let answer = format!(
            "HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain; charset=utf-8\r\n\
             Content-Length: {}\r\nCache-Control: no-store\r\nRefresh: 2\r\n\
             Connection: close\r\n\r\n{DOWN}",
            DOWN.len()
        );
        write.write_all(answer.as_bytes()).await?;
    }
    finish(read, write).await
}

/// Okunmamis veriyle kapatilan soket, gonderilen yaniti da dusuruyor (RST):
/// ziyaretci kapatana kadar kalani okunuyor.
async fn finish(mut read: BufReader<OwnedReadHalf>, mut write: OwnedWriteHalf) -> Result<()> {
    write.shutdown().await?;
    let mut rest = tokio::io::sink();
    let _ = timeout(LINGER, tokio::io::copy(&mut read, &mut rest)).await;
    Ok(())
}

async fn write_part(to: &mut (impl AsyncWrite + Unpin), part: &[u8], chunked: bool) -> Result<()> {
    if part.is_empty() {
        // Bos parca govdenin sonu demek.
        return Ok(());
    }
    if !chunked {
        return to.write_all(part).await;
    }
    let mut framed = format!("{:x}\r\n", part.len()).into_bytes();
    framed.extend(part);
    framed.extend(b"\r\n");
    to.write_all(&framed).await
}

// --------------------------------------------------------------- sunucu

trait Stream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Stream for T {}

/// Sunucuya acik baglanti.
struct Link {
    read: BufReader<ReadHalf<Box<dyn Stream>>>,
    write: WriteHalf<Box<dyn Stream>>,
}

impl Link {
    async fn open(Target { at, tls }: Target) -> Result<Self> {
        let opening = async {
            let stream = TcpStream::connect(at).await?;
            let _ = stream.set_nodelay(true);
            let stream: Box<dyn Stream> = if tls { Box::new(secure(stream).await?) } else { Box::new(stream) };
            let (read, write) = tokio::io::split(stream);
            Ok(Self { read: BufReader::new(read), write })
        };
        timeout(CONNECT, opening).await?
    }

    /// Bos duran baglantida okunacak bir sey varsa o sonudur.
    fn if_open(mut self) -> Option<Self> {
        let mut cx = Context::from_waker(Waker::noop());
        Pin::new(&mut self.read).poll_fill_buf(&mut cx).is_pending().then_some(self)
    }
}

/// Sertifika denetlenmiyor: gelistirme sertifikasi kendinden imzali ve baglanti
/// bu bilgisayardan cikmiyor.
async fn secure(stream: TcpStream) -> Result<tokio_native_tls::TlsStream<TcpStream>> {
    static CONNECTOR: LazyLock<Option<tokio_native_tls::TlsConnector>> = LazyLock::new(|| {
        let connector = native_tls::TlsConnector::builder()
            .danger_accept_invalid_certs(true)
            .danger_accept_invalid_hostnames(true)
            .build();
        connector.ok().map(Into::into)
    });
    let connector = CONNECTOR.as_ref().ok_or(ErrorKind::Unsupported)?;
    connector.connect("localhost", stream).await.map_err(Error::other)
}

// ------------------------------------------------------------- HTTP/1.1

/// Adlari kucuk harfe cevrilmis basliklar, geldigi sirayla.
struct Headers(Vec<(String, Vec<u8>)>);

impl Headers {
    fn read(parsed: &[httparse::Header]) -> Self {
        Self(parsed.iter().map(|h| (h.name.to_ascii_lowercase(), h.value.to_vec())).collect())
    }

    fn all<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a [u8]> {
        self.0.iter().filter(move |(n, _)| n == name).map(|(_, value)| value.as_slice())
    }

    fn get(&self, name: &str) -> Option<&[u8]> {
        self.0.iter().find(|(n, _)| n == name).map(|(_, value)| value.as_slice())
    }

    /// Virgulle ayrilmis baslikta bu deger var mi.
    fn has(&self, name: &str, token: &str) -> bool {
        self.all(name)
            .flat_map(|value| value.split(|&b| b == b','))
            .any(|part| part.trim_ascii().eq_ignore_ascii_case(token.as_bytes()))
    }

    /// Govdenin nerede bittigi; belirsizse `None`. Iki taraf ayri yerde bitmis
    /// sayarsa artani yeni bir istek diye okunur.
    fn body(&self, response: bool) -> Option<Body> {
        let mut lengths = self.all("content-length");
        let mut encodings = self.all("transfer-encoding");
        match (lengths.next(), encodings.next()) {
            (None, None) => Some(if response { Body::ToEnd } else { Body::Empty }),
            (Some(length), None) => {
                let digits = !length.is_empty() && length.iter().all(u8::is_ascii_digit);
                let same = lengths.all(|other| other == length);
                let length = std::str::from_utf8(length).ok()?.parse().ok()?;
                (digits && same).then_some(Body::Length(length))
            }
            (length, Some(encoding)) => {
                let only = encoding.eq_ignore_ascii_case(b"chunked") && encodings.next().is_none();
                (only && (response || length.is_none())).then_some(Body::Chunked(0))
            }
        }
    }

    /// `text/html`; parametresiz.
    fn kind(&self) -> String {
        let value = self.get("content-type").unwrap_or_default();
        let kind = value.split(|&b| b == b';').next().unwrap_or_default();
        String::from_utf8_lossy(kind.trim_ascii()).to_ascii_lowercase()
    }
}

struct Request {
    method: String,
    path: String,
    modern: bool,
    keep: bool,
    headers: Headers,
}

impl Request {
    fn parse(head: &[u8]) -> Option<Self> {
        let mut headers = [httparse::EMPTY_HEADER; MAX_HEADERS];
        let mut parsed = httparse::Request::new(&mut headers);
        if !parsed.parse(head).ok()?.is_complete() {
            return None;
        }
        let (method, path) = (parsed.method?.to_string(), parsed.path?.to_string());
        let modern = parsed.version? == 1;
        let headers = Headers::read(parsed.headers);
        let keep = modern && !headers.has("connection", "close");
        // Tam adresli istek vekil sunucuya gonderilen; biz degiliz.
        (path.starts_with('/') || path == "*").then_some(Self { method, path, modern, keep, headers })
    }

    fn upgrades(&self) -> bool {
        self.headers.has("connection", "upgrade") && self.headers.has("upgrade", "websocket")
    }

    /// Adres cubugundan ya da baglantidan gelindi. Tarayici `Sec-Fetch-Mode`u
    /// http adresine yollamiyor.
    fn wants_page(&self) -> bool {
        self.headers.has("accept", "text/html")
    }
}

struct Response {
    status: u16,
    reason: String,
    keep: bool,
    headers: Headers,
}

impl Response {
    fn parse(head: &[u8]) -> Option<Self> {
        let mut headers = [httparse::EMPTY_HEADER; MAX_HEADERS];
        let mut parsed = httparse::Response::new(&mut headers);
        if !parsed.parse(head).ok()?.is_complete() {
            return None;
        }
        let (status, reason) = (parsed.code?, parsed.reason.unwrap_or_default().to_string());
        let modern = parsed.version? == 1;
        let headers = Headers::read(parsed.headers);
        let keep = modern && !headers.has("connection", "close");
        Some(Self { status, reason, keep, headers })
    }
}

/// Yalnizca iki komsu arasinda anlami olan basliklar.
fn is_hop(name: &str) -> bool {
    matches!(
        name,
        "connection" | "keep-alive" | "proxy-connection" | "te" | "trailer" | "transfer-encoding" | "upgrade"
    )
}

fn put(message: &mut Vec<u8>, name: &str, value: &[u8]) {
    message.extend(name.bytes());
    message.extend(b": ");
    message.extend(value);
    message.extend(b"\r\n");
}

/// Govdenin kalani.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Body {
    Empty,
    Length(u64),
    /// Suren parcanin kalani.
    Chunked(u64),
    /// Baglanti kapanana kadar.
    ToEnd,
}

impl Body {
    /// Siradaki parca, geldigi kadariyla; bittiyse `None`.
    async fn next(&mut self, from: &mut (impl AsyncBufRead + Unpin)) -> Result<Option<Vec<u8>>> {
        match self {
            Body::Empty | Body::Length(0) => Ok(None),
            Body::Length(left) => {
                let part = some(from, *left).await?;
                *left -= part.len() as u64;
                Ok(Some(part))
            }
            Body::ToEnd => match some(from, u64::MAX).await {
                Err(e) if e.kind() == ErrorKind::UnexpectedEof => Ok(None),
                other => other.map(Some),
            },
            Body::Chunked(left) => {
                if *left == 0 {
                    *left = chunk_size(&line(from).await?).ok_or(ErrorKind::InvalidData)?;
                }
                if *left == 0 {
                    // Sondaki basliklar.
                    while !line(from).await?.is_empty() {}
                    *self = Body::Empty;
                    return Ok(None);
                }
                let part = some(from, *left).await?;
                *left -= part.len() as u64;
                if *left == 0 && !line(from).await?.is_empty() {
                    return Err(ErrorKind::InvalidData.into());
                }
                Ok(Some(part))
            }
        }
    }
}

fn chunk_size(line: &[u8]) -> Option<u64> {
    let size = line.split(|&b| b == b';').next()?.trim_ascii();
    let digits = !size.is_empty() && size.iter().all(u8::is_ascii_hexdigit);
    digits.then(|| u64::from_str_radix(std::str::from_utf8(size).ok()?, 16).ok())?
}

/// Okunabilen kadari, en cok `max` bayt.
async fn some(from: &mut (impl AsyncBufRead + Unpin), max: u64) -> Result<Vec<u8>> {
    let ready = from.fill_buf().await?;
    if ready.is_empty() {
        return Err(ErrorKind::UnexpectedEof.into());
    }
    let part = ready[..ready.len().min(usize::try_from(max).unwrap_or(usize::MAX))].to_vec();
    from.consume(part.len());
    Ok(part)
}

async fn line(from: &mut (impl AsyncBufRead + Unpin)) -> Result<Vec<u8>> {
    let mut line = Vec::new();
    from.take(MAX_LINE).read_until(b'\n', &mut line).await?;
    if line.pop() != Some(b'\n') {
        return Err(ErrorKind::UnexpectedEof.into());
    }
    if line.last() == Some(&b'\r') {
        line.pop();
    }
    Ok(line)
}

/// Bos satira kadar baslik; baglanti istek gelmeden kapandiysa `None`.
async fn head(from: &mut (impl AsyncBufRead + Unpin)) -> Result<Option<Vec<u8>>> {
    let mut head = Vec::new();
    let mut from = from.take(MAX_HEAD);
    loop {
        let start = head.len();
        if from.read_until(b'\n', &mut head).await? == 0 {
            return if start == 0 { Ok(None) } else { Err(ErrorKind::UnexpectedEof.into()) };
        }
        if matches!(&head[start..], b"\r\n" | b"\n") {
            if start > 0 {
                return Ok(Some(head));
            }
            // Istekten onceki bos satir.
            head.clear();
        }
    }
}

// --------------------------------------------------------------- ceviri

/// Yerel adres: https ya da wss ise semasi, sunucu, port. `:\/\/` JSON'un
/// kacisli bicimi.
static LOCAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?-u)(?:(https|wss)(:\\?/\\?/))?(localhost|127\.0\.0\.1|\[::1\]):([0-9]{2,5})").unwrap()
});

/// Agdaki adres; sorguda yuzdeli yazilmis olabiliyor (`returnUrl=http%3A%2F%2F`).
static SHARED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i-u)http(:|%3A)(//|%2F%2F)([0-9.]+)(:|%3A)([0-9]{2,5})").unwrap()
});

fn port_of(digits: &[u8]) -> Option<u16> {
    std::str::from_utf8(digits).ok()?.parse().ok()
}

/// `LOCAL`in buldugu port; `app.localhost:4200` ya da daha uzun bir sayi baska
/// bir sey. `last`: metinden onceki bayt.
fn local_port(found: &Captures, text: &[u8], last: u8) -> Option<u16> {
    let whole = found.get(0)?;
    let before = whole.start().checked_sub(1).map_or(last, |at| text[at]);
    let part = found.get(1).is_none()
        && (before.is_ascii_alphanumeric() || matches!(before, b'.' | b'-' | b'_'));
    let longer = text.get(whole.end()).is_some_and(u8::is_ascii_digit);
    port_of(&found[4]).filter(|_| !part && !longer)
}

/// Yerel adresleri agdaki karsiligina cevirir. `last`: metinden onceki bayt.
fn outward(text: &[u8], last: u8, routes: &impl Routes) -> Vec<u8> {
    let address = routes.address();
    let translated = LOCAL.replace_all(text, |found: &Captures| {
        let shared = local_port(found, text, last).and_then(|port| routes.shared(port));
        let Some(port) = shared else { return found[0].to_vec() };
        let mut out = Vec::new();
        if let (Some(scheme), Some(rest)) = (found.get(1), found.get(2)) {
            out.extend(if scheme.as_bytes() == b"wss" { "ws" } else { "http" }.bytes());
            out.extend(rest.as_bytes());
        }
        out.extend(format!("{address}:{port}").bytes());
        out
    });
    translated.into_owned()
}

/// Agdaki adresimizi yerel karsiligina cevirir: istegin yolu, `Origin` ve
/// `Referer`.
fn inward(text: &[u8], routes: &impl Routes) -> Vec<u8> {
    let address = routes.address().to_string();
    let translated = SHARED.replace_all(text, |found: &Captures| {
        let whole = found.get(0).expect("eslesmenin tamami");
        let longer = text.get(whole.end()).is_some_and(u8::is_ascii_digit);
        let server = port_of(&found[5]).and_then(|port| routes.behind(port));
        let (Some((port, tls)), true, false) = (server, found[3] == *address.as_bytes(), longer)
        else {
            return whole.as_bytes().to_vec();
        };
        let scheme: &[u8] = if tls { b"https" } else { b"http" };
        let port = port.to_string();
        [scheme, &found[1], &found[2], b"localhost", &found[4], port.as_bytes()].concat()
    });
    translated.into_owned()
}

/// Akan metnin, parcanin sonunda yarim kalmis olabilecek adresi.
#[derive(Default)]
struct Held {
    rest: Vec<u8>,
    /// Gonderilen son bayt.
    last: u8,
}

impl Held {
    /// Cevrilebilecek kadari; kalani bir sonraki parcayi bekliyor.
    fn push(&mut self, part: &[u8]) -> Vec<u8> {
        self.rest.extend(part);
        let ready = self.rest.len() - unfinished(&self.rest);
        self.rest.drain(..ready).collect()
    }

    fn take(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.rest)
    }

    fn translate(&mut self, ready: &[u8], routes: &impl Routes) -> Vec<u8> {
        let translated = outward(ready, self.last, routes);
        self.last = ready.last().copied().unwrap_or(self.last);
        translated
    }
}

/// Metnin sonunda, devami gelirse adres olabilecek kismin boyu.
fn unfinished(text: &[u8]) -> usize {
    static STARTS: LazyLock<Vec<String>> = LazyLock::new(|| {
        let schemes = ["", "https://", r"https:\/\/", "wss://", r"wss:\/\/"];
        let hosts = ["localhost:", "127.0.0.1:", "[::1]:"];
        schemes.iter().flat_map(|s| hosts.map(|h| format!("{s}{h}"))).collect()
    });
    const LONGEST: usize = r"https:\/\/localhost:65535".len();
    let could = |tail: &[u8]| {
        STARTS.iter().any(|start| {
            start.as_bytes().starts_with(tail)
                || tail
                    .strip_prefix(start.as_bytes())
                    .is_some_and(|port| port.len() <= 5 && port.iter().all(u8::is_ascii_digit))
        })
    };
    (1..=text.len().min(LONGEST)).rev().find(|&len| could(&text[text.len() - len..])).unwrap_or(0)
}

/// Icinde adres gecebilen metin.
fn is_text(kind: &str) -> bool {
    kind.starts_with("text/") || ["javascript", "json", "xml"].iter().any(|end| kind.ends_with(end))
}

/// Noktali virgulle ayrilmis degerin, istenmeyenleri atilmis hali.
fn without(value: &[u8], unwanted: impl Fn(&[u8]) -> bool) -> Vec<u8> {
    let parts = value.split(|&b| b == b';');
    let kept: Vec<&[u8]> =
        parts.filter(|part| !unwanted(&part.trim_ascii().to_ascii_lowercase())).collect();
    kept.join(&b';')
}

/// http ag adresinde cerezi dusuren nitelikler.
fn needs_https(attribute: &[u8]) -> bool {
    matches!(attribute, b"secure" | b"samesite=none" | b"partitioned") || attribute.starts_with(b"domain=")
}

/// Sayfanin yukledikleri: icindeki betikler ve baglanti disindaki etiketler.
/// Yazi ve baglanti cagri degil, kullanicilarin yazdigi (yorum, not) da
/// olabiliyor.
fn code(page: &[u8]) -> Vec<u8> {
    static CODE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?is-u)<a\s[^>]*>|(<script\b.*?</script|<[a-z][^>]*>)").unwrap()
    });
    let parts = CODE.captures_iter(page).filter_map(|found| found.get(1));
    parts.flat_map(|part| part.as_bytes()).copied().collect()
}

/// Sayfanin ya da betigin yukledigi oteki betikler; paketlerin icine girilmiyor.
fn scripts(page: &[u8], path: &str) -> Vec<String> {
    static SCRIPT: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
            r#"(?s-u)<script\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']"#,
            r#"|\b(?:from\s*|import\s*\(?\s*)["']([/.][^"']*)["']"#
        ))
        .unwrap()
    });
    SCRIPT
        .captures_iter(page)
        .filter_map(|found| {
            let link = found.get(1).or(found.get(2))?.as_bytes();
            resolve(path, std::str::from_utf8(link).ok()?)
        })
        .filter(|script| is_own(script))
        .collect()
}

/// Projenin kendi dosyasi mi. Vite'in ve Angular'in paketleri ayri yollarda;
/// `/@fs/` proje klasorunun disindaki kendi kodu da olabiliyor.
fn is_own(path: &str) -> bool {
    let tool = path.starts_with("/@") && !path.starts_with("/@fs/");
    !tool && !["/node_modules/", "/vite/deps/"].iter().any(|packages| path.contains(packages))
}

/// `/src/main.ts`in icindeki `./app.ts` -> `/src/app.ts`; baska sunucununki `None`.
fn resolve(from: &str, link: &str) -> Option<String> {
    if link.starts_with("//") || link.contains(':') || link.contains(char::is_whitespace) {
        return None;
    }
    if link.starts_with('/') {
        return Some(link.to_string());
    }
    let (link, query) = link.split_at(link.find('?').unwrap_or(link.len()));
    let from = from.split('?').next()?;
    let mut parts: Vec<&str> = from.rsplit_once('/')?.0.split('/').collect();
    for part in link.split('/') {
        match part {
            "." => {}
            ".." => parts.truncate(parts.len().max(2) - 1),
            part => parts.push(part),
        }
    }
    Some(parts.join("/") + query)
}

#[cfg(test)]
#[path = "bridge_tests.rs"]
pub mod tests;

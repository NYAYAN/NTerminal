//! Kopru gercek soketlerle, yalnizca bu bilgisayarin icinde: ziyaretci agdaki
//! adresi (`ADDRESS`) kullandigini soyluyor, kopru 127.0.0.1'i dinliyor.

use super::*;
use parking_lot::Mutex;
use std::collections::BTreeMap;
use std::sync::atomic::AtomicUsize;
use tauri::async_runtime::{block_on, spawn};

const ADDRESS: Ipv4Addr = Ipv4Addr::new(192, 168, 1, 20);

/// Yerel port -> agdaki portu ve sunucusu.
type Open = BTreeMap<u16, (u16, Target)>;

#[derive(Default)]
struct Net {
    open: Mutex<Open>,
    found: Mutex<Vec<(u16, u16)>>,
    /// Sayfa daha okunuyor.
    reading: Option<watch::Receiver<()>>,
    /// Sunucular yeniden basliyor.
    down: AtomicBool,
    closed_to_all: bool,
}

impl Routes for Net {
    fn address(&self) -> Ipv4Addr {
        ADDRESS
    }

    fn admits(&self, _: IpAddr) -> bool {
        !self.closed_to_all
    }

    fn shared(&self, port: u16) -> Option<u16> {
        self.open.lock().get(&port).map(|(shared, _)| *shared)
    }

    fn behind(&self, shared: u16) -> Option<(u16, bool)> {
        let open = self.open.lock();
        open.iter().find(|(_, (at, _))| *at == shared).map(|(port, (_, target))| (*port, target.tls))
    }

    fn target(&self, port: u16) -> Option<Target> {
        let up = !self.down.load(Ordering::Relaxed);
        self.open.lock().get(&port).filter(|_| up).map(|(_, target)| *target)
    }

    fn found(self: &Arc<Self>, by: u16, port: u16) -> Opening<'_> {
        Box::pin(async move { self.found.lock().push((by, port)) })
    }

    fn reading(&self, _: u16) -> Option<watch::Receiver<()>> {
        self.reading.clone().filter(|reading| reading.has_changed().is_ok())
    }
}

fn nowhere(tls: bool) -> Target {
    Target { at: SocketAddr::from(([127, 0, 0, 1], 1)), tls }
}

/// 5173 sayfanin; 1452 ve (https) 7278 API'nin; 8080 agda baska portta.
fn net(page: SocketAddr) -> Net {
    let open = Open::from([
        (5173, (5173, Target { at: page, tls: false })),
        (1452, (1452, nowhere(false))),
        (7278, (7278, nowhere(true))),
        (8080, (49152, nowhere(false))),
    ]);
    Net { open: Mutex::new(open), ..Net::default() }
}

/// Istekleri kaydeden sunucu. `answer`in dondurdugu oldugu gibi yaziliyor; bos
/// yanit baglantiyi kapatiyor.
pub struct Server {
    pub at: SocketAddr,
    seen: Arc<Mutex<Vec<(String, Vec<u8>)>>>,
    visits: Arc<AtomicUsize>,
}

impl Server {
    pub async fn new<T: Into<Vec<u8>>>(answer: impl Fn(&str) -> T + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = listener.local_addr().unwrap();
        let (seen, visits) = (Arc::<Mutex<Vec<_>>>::default(), Arc::<AtomicUsize>::default());
        let server = Self { at, seen: seen.clone(), visits: visits.clone() };
        let answer = Arc::new(answer);
        spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                visits.fetch_add(1, Ordering::Relaxed);
                let (seen, answer) = (seen.clone(), answer.clone());
                spawn(async move {
                    let mut stream = BufReader::new(stream);
                    // TLS selami: duz http sunucusu hemen kapatiyor.
                    if stream.fill_buf().await.is_ok_and(|first| first.first() == Some(&0x16)) {
                        return;
                    }
                    while let Ok(Some(head)) = head(&mut stream).await {
                        let request = Request::parse(&head).unwrap();
                        let mut body = request.headers.body(false).unwrap();
                        let mut sent = Vec::new();
                        while let Ok(Some(part)) = body.next(&mut stream).await {
                            sent.extend(part);
                        }
                        let head = String::from_utf8(head).unwrap();
                        let reply: Vec<u8> = answer(&head).into();
                        seen.lock().push((head, sent));
                        let last = reply.is_empty() || has(&reply, "Connection: close");
                        if stream.write_all(&reply).await.is_err() || last {
                            break;
                        }
                    }
                });
            }
        });
        server
    }

    pub fn heads(&self) -> Vec<String> {
        self.seen.lock().iter().map(|(head, _)| head.clone()).collect()
    }
}

pub fn has(bytes: &[u8], text: &str) -> bool {
    bytes.windows(text.len()).any(|part| part == text.as_bytes())
}

pub fn page(text: &str) -> String {
    reply("text/html", text)
}

pub fn reply(kind: &str, text: &str) -> String {
    format!("HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nContent-Length: {}\r\n\r\n{text}", text.len())
}

async fn open_bridge(net: Net) -> (SocketAddr, Arc<Net>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let (at, net) = (listener.local_addr().unwrap(), Arc::new(net));
    spawn(run(listener, 5173, net.clone()));
    (at, net)
}

pub struct Visitor(BufReader<TcpStream>);

pub struct Answer {
    pub status: u16,
    headers: Headers,
    body: Vec<u8>,
}

impl Answer {
    pub fn text(&self) -> String {
        String::from_utf8(self.body.clone()).unwrap()
    }

    fn header(&self, name: &str) -> Option<String> {
        self.headers.get(name).map(|value| String::from_utf8(value.to_vec()).unwrap())
    }
}

impl Visitor {
    pub async fn to(at: SocketAddr) -> Self {
        Self(BufReader::new(TcpStream::connect(at).await.unwrap()))
    }

    pub async fn send(&mut self, text: impl AsRef<[u8]>) {
        self.0.write_all(text.as_ref()).await.unwrap();
    }

    /// Siradaki yanit; baglanti kapandiysa `None`.
    pub async fn read(&mut self, head_only: bool) -> Option<Answer> {
        let read = async {
            let Response { status, headers, .. } = Response::parse(&head(&mut self.0).await.ok()??)?;
            let empty = head_only || status < 200 || status == 204 || status == 304;
            let mut body = if empty { Body::Empty } else { headers.body(true)? };
            let mut whole = Vec::new();
            while let Some(part) = body.next(&mut self.0).await.ok()? {
                whole.extend(part);
            }
            Some(Answer { status, headers, body: whole })
        };
        timeout(Duration::from_secs(20), read).await.expect("yanit gelmedi")
    }

    async fn get(&mut self, path: &str) -> Answer {
        self.send(format!("GET {path} HTTP/1.1\r\nHost: 192.168.1.20:5173\r\n\r\n")).await;
        self.read(false).await.unwrap()
    }
}

#[test]
fn istek_bu_bilgisayardan_geliyormus_gibi_gidiyor() {
    block_on(async {
        let server = Server::new(|_| page("tamam")).await;
        let (at, _) = open_bridge(net(server.at)).await;
        let mut visitor = Visitor::to(at).await;
        visitor
            .send(
                "GET /giris?don=http%3A%2F%2F192.168.1.20%3A5173%2Fa&api=http://192.168.1.20:49152/x HTTP/1.1\r\n\
                 Host: 192.168.1.20:5173\r\nOrigin: http://192.168.1.20:7278\r\n\
                 Referer: http://192.168.1.20:5173/a\r\nCookie: a=http://192.168.1.20:5173\r\n\
                 Accept-Encoding: gzip, br\r\nX-Forwarded-For: 10.9.8.7\r\nX-Forwarded-Host: x\r\n\
                 Upgrade-Insecure-Requests: 1\r\nConnection: keep-alive\r\n\r\n",
            )
            .await;
        assert_eq!(visitor.read(false).await.unwrap().text(), "tamam");
        assert_eq!(
            server.heads(),
            ["GET /giris?don=http%3A%2F%2Flocalhost%3A5173%2Fa&api=http://localhost:8080/x HTTP/1.1\r\n\
              Host: localhost:5173\r\norigin: https://localhost:7278\r\n\
              referer: http://localhost:5173/a\r\ncookie: a=http://192.168.1.20:5173\r\n\
              upgrade-insecure-requests: 1\r\nx-forwarded-for: 127.0.0.1\r\n\
              connection: keep-alive\r\n\r\n"]
        );
    });
}

#[test]
fn yanittaki_yerel_adresler_agdakine_cevriliyor() {
    let text = r#"<a href="http://localhost:1452/a">https://localhost:7278 wss://[::1]:7278/ws
        ws:\/\/127.0.0.1:5173\/hmr https:\/\/localhost:7278\/x http://localhost:8080/y //localhost:1452
        app.localhost:1452 my-localhost:1452 localhost:14520 localhost:9999 localhost"#;
    let expected = r#"<a href="http://192.168.1.20:1452/a">http://192.168.1.20:7278 ws://192.168.1.20:7278/ws
        ws:\/\/192.168.1.20:5173\/hmr http:\/\/192.168.1.20:7278\/x http://192.168.1.20:49152/y //192.168.1.20:1452
        app.localhost:1452 my-localhost:1452 localhost:14520 localhost:9999 localhost"#;
    block_on(async {
        let server = Server::new(move |_| {
            format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
                 ETag: \"1\"\r\nLast-Modified: x\r\nCache-Control: max-age=31536000,immutable\r\n\
                 Location: https://localhost:7278/giris\r\nAccess-Control-Allow-Origin: http://localhost:5173\r\n\
                 Set-Cookie: a=1; Path=/; Secure; HttpOnly; SameSite=None\r\n\
                 Set-Cookie: b=2; Domain=localhost; SameSite=Lax\r\nStrict-Transport-Security: max-age=1\r\n\
                 Content-Security-Policy: upgrade-insecure-requests; connect-src wss://localhost:7278\r\n\r\n{text}",
                text.len()
            )
        })
        .await;
        let (at, _) = open_bridge(net(server.at)).await;
        let answer = Visitor::to(at).await.get("/").await;
        assert_eq!(answer.text(), expected);
        let headers: Vec<String> = answer
            .headers
            .0
            .iter()
            .map(|(name, value)| format!("{name}: {}", String::from_utf8_lossy(value)))
            .collect();
        assert_eq!(
            headers,
            [
                "content-type: text/html; charset=utf-8",
                "location: http://192.168.1.20:7278/giris",
                "access-control-allow-origin: http://192.168.1.20:5173",
                "set-cookie: a=1; Path=/; HttpOnly",
                "set-cookie: b=2; SameSite=Lax",
                "content-security-policy: connect-src ws://192.168.1.20:7278",
                "cache-control: no-cache",
                "transfer-encoding: chunked",
                "connection: keep-alive",
            ]
        );
    });
}

/// Parcalar agdan her yerden bolunmus gelebiliyor.
#[test]
fn bolunen_adres_de_cevriliyor() {
    let net = net(nowhere(false).at);
    let text = r"xlocalhost:1452 https://localhost:7278/a wss:\/\/[::1]:7278 http://127.0.0.1:8080|localhost:14520 https://localhost:1452";
    let whole = outward(text.as_bytes(), 0, &net);
    assert!(has(&whole, "xlocalhost:1452 http://192.168.1.20:7278/a"));
    for size in 1..text.len() {
        let mut held = Held::default();
        let mut out = Vec::new();
        for part in text.as_bytes().chunks(size) {
            let ready = held.push(part);
            out.extend(held.translate(&ready, &net));
        }
        let rest = held.take();
        out.extend(held.translate(&rest, &net));
        assert_eq!(String::from_utf8_lossy(&out), String::from_utf8_lossy(&whole), "{size}");
    }
    // Adres baslangici olmayan son hic bekletilmiyor.
    for text in ["data: 1\n\n", "{\"a\":1}\n", "</html>", "localhost:1452/"] {
        assert_eq!(unfinished(text.as_bytes()), 0, "{text}");
    }
}

#[test]
fn metin_olmayan_ve_kesit_govdeye_dokunulmuyor() {
    block_on(async {
        let body = "\u{0}localhost:1452";
        let server = Server::new(move |head| {
            let (status, kind) = if head.starts_with("GET /resim") {
                ("200 OK", "image/png")
            } else if head.starts_with("GET /sikismis") {
                ("200 OK", "text/css\r\nContent-Encoding: br")
            } else {
                ("206 Partial Content", "text/plain")
            };
            format!(
                "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nETag: \"1\"\r\n\r\n{body}",
                body.len()
            )
        })
        .await;
        let (at, _) = open_bridge(net(server.at)).await;
        let mut visitor = Visitor::to(at).await;
        for (path, status) in [("/resim", 200), ("/sikismis", 200), ("/kesit", 206)] {
            let answer = visitor.get(path).await;
            assert_eq!((answer.status, answer.text().as_str()), (status, body), "{path}");
            assert_eq!(answer.header("content-length"), Some(body.len().to_string()), "{path}");
            assert_eq!(answer.header("etag").as_deref(), Some("\"1\""), "{path}");
        }
        assert_eq!(server.visits.load(Ordering::Relaxed), 1);
    });
}

#[test]
fn govdenin_sonu_her_bicimde_bulunuyor() {
    block_on(async {
        let server = Server::new(|head| {
            let path = head.split(' ').nth(1).unwrap();
            match path {
                "/parcali" => "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\n\r\n\
                               4;x=1\r\nloca\r\nA\r\nlhost:1452\r\n0\r\nX-Son: 1\r\n\r\n",
                "/kapanana-kadar" => "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nlocalhost:1452",
                "/bos" => "HTTP/1.1 204 No Content\r\n\r\n",
                "/degismedi" => "HTTP/1.1 304 Not Modified\r\nETag: \"1\"\r\n\r\n",
                "/eski" => "HTTP/1.0 200 OK\r\nContent-Type: image/png\r\nContent-Length: 2\r\nConnection: close\r\n\r\nab",
                _ => "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 9\r\n\r\n",
            }
        })
        .await;
        let (at, _) = open_bridge(net(server.at)).await;
        let mut visitor = Visitor::to(at).await;
        for (path, status, body) in [
            ("/parcali", 200, "192.168.1.20:1452"),
            ("/bos", 204, ""),
            ("/kapanana-kadar", 200, "192.168.1.20:1452"),
            ("/degismedi", 304, ""),
            ("/eski", 200, "ab"),
        ] {
            let answer = visitor.get(path).await;
            assert_eq!((answer.status, answer.text().as_str()), (status, body), "{path}");
        }
        // HEAD'in boyu yazili ama govdesi yok; ardindan ayni baglanti suruyor.
        visitor.send("HEAD /resim HTTP/1.1\r\nHost: 192.168.1.20:5173\r\n\r\n").await;
        let answer = visitor.read(true).await.unwrap();
        assert_eq!(answer.header("content-length").as_deref(), Some("9"));
        assert_eq!(visitor.get("/bos").await.status, 204);

        // HTTP/1.0 parcali govdeyi bilmiyor: baglanti kapaninca bitiyor.
        let mut old = Visitor::to(at).await;
        old.send("GET /parcali HTTP/1.0\r\nHost: 192.168.1.20:5173\r\n\r\n").await;
        let answer = old.read(false).await.unwrap();
        assert_eq!(answer.text(), "192.168.1.20:1452");
        assert_eq!(answer.header("transfer-encoding"), None);
        assert!(old.read(false).await.is_none());
    });
}

#[test]
fn istek_govdesi_eksiksiz_gidiyor() {
    block_on(async {
        let server = Server::new(|_| "HTTP/1.1 201 Created\r\nContent-Length: 0\r\n\r\n").await;
        let (at, _) = open_bridge(net(server.at)).await;
        let mut visitor = Visitor::to(at).await;
        let big: Vec<u8> = (0..300_000u32).map(|i| (i % 251) as u8).collect();
        visitor
            .send(format!("POST /a HTTP/1.1\r\nHost: 192.168.1.20:5173\r\nContent-Length: {}\r\n\r\n", big.len()))
            .await;
        visitor.send(&big).await;
        assert_eq!(visitor.read(false).await.unwrap().status, 201);
        visitor
            .send(
                "POST /b HTTP/1.1\r\nHost: 192.168.1.20:5173\r\nTransfer-Encoding: chunked\r\n\r\n\
                 5\r\nmerha\r\n2\r\nba\r\n0\r\n\r\n",
            )
            .await;
        assert_eq!(visitor.read(false).await.unwrap().status, 201);
        let bodies: Vec<Vec<u8>> = server.seen.lock().iter().map(|(_, body)| body.clone()).collect();
        assert_eq!(bodies, [big, b"merhaba".to_vec()]);
        assert_eq!(server.visits.load(Ordering::Relaxed), 1);
    });
}

/// Sunucu izin verene kadar govde gonderilmiyor (`Expect: 100-continue`).
#[test]
fn ara_yanit_govdeden_once_geliyor() {
    block_on(async {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let (at, _) = open_bridge(net(listener.local_addr().unwrap())).await;
        spawn(async move {
            let mut stream = BufReader::new(listener.accept().await.unwrap().0);
            assert!(has(&head(&mut stream).await.unwrap().unwrap(), "expect: 100-continue"));
            stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n").await.unwrap();
            let mut body = [0; 3];
            stream.read_exact(&mut body).await.unwrap();
            assert_eq!(&body, b"abc");
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n").await.unwrap();
        });
        let mut visitor = Visitor::to(at).await;
        visitor
            .send("PUT / HTTP/1.1\r\nHost: 192.168.1.20:5173\r\nExpect: 100-continue\r\nContent-Length: 3\r\n\r\n")
            .await;
        assert_eq!(visitor.read(false).await.unwrap().status, 100);
        visitor.send("abc").await;
        assert_eq!(visitor.read(false).await.unwrap().status, 200);
    });
}

/// Node bos baglantiyi bes saniyede kapatiyor.
#[test]
fn kapanan_sunucu_baglantisi_yenileniyor() {
    block_on(async {
        // Her baglanti tek istek tasiyor ama bunu soylemiyor.
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let (at, _) = open_bridge(net(listener.local_addr().unwrap())).await;
        spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let mut stream = BufReader::new(stream);
                let _ = head(&mut stream).await;
                let _ = stream.write_all(page("tamam").as_bytes()).await;
            }
        });
        let mut visitor = Visitor::to(at).await;
        for _ in 0..5 {
            assert_eq!(visitor.get("/").await.text(), "tamam");
        }
    });
}

#[test]
fn websocket_iki_yone_de_akiyor() {
    block_on(async {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let (at, _) = open_bridge(net(listener.local_addr().unwrap())).await;
        let server = spawn(async move {
            let mut stream = BufReader::new(listener.accept().await.unwrap().0);
            let asked = head(&mut stream).await.unwrap().unwrap();
            for line in ["origin: http://localhost:5173", "connection: Upgrade", "upgrade: websocket", "sec-websocket-key: k"] {
                assert!(has(&asked, line), "{line}");
            }
            // Ilk cerceve yanitla ayni anda.
            let accept = b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: s\r\n\r\nilk";
            stream.write_all(accept).await.unwrap();
            let mut got = [0; 5];
            stream.read_exact(&mut got).await.unwrap();
            stream.write_all(&got).await.unwrap();
            // Ziyaretci kapatinca burasi da bitiyor.
            assert_eq!(stream.read(&mut got).await.unwrap(), 0);
        });
        let mut visitor = Visitor::to(at).await;
        visitor
            .send(
                "GET /hmr HTTP/1.1\r\nHost: 192.168.1.20:5173\r\nOrigin: http://192.168.1.20:5173\r\n\
                 Connection: keep-alive, Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: k\r\n\r\n",
            )
            .await;
        let answer = visitor.read(false).await.unwrap();
        assert_eq!((answer.status, answer.header("sec-websocket-accept").as_deref()), (101, Some("s")));
        assert_eq!(answer.header("upgrade").as_deref(), Some("websocket"));
        let mut got = [0; 3];
        visitor.0.read_exact(&mut got).await.unwrap();
        visitor.send("selam").await;
        let mut echo = [0; 5];
        visitor.0.read_exact(&mut echo).await.unwrap();
        assert_eq!((&got, &echo), (b"ilk", b"selam"));
        drop(visitor);
        timeout(Duration::from_secs(20), server).await.expect("tunel kapanmadi").unwrap();
    });
}

#[test]
fn yabanci_ve_belirsiz_istek_sunucuya_ulasmiyor() {
    block_on(async {
        let server = Server::new(|_| page("sizdi")).await;
        let (at, _) = open_bridge(net(server.at)).await;
        let ask = |request: String| async move {
            let mut visitor = Visitor::to(at).await;
            visitor.send(request).await;
            let status = visitor.read(false).await.map(|answer| answer.status);
            (status, visitor.read(false).await.is_none())
        };
        // DNS rebinding: baska bir ad bu adrese cozduruluyor.
        for host in ["Host: kotu.site:5173", "Host: 192.168.1.20", "Host: 192.168.1.20:1452", "X: 1", "Host: 192.168.1.20:5173\r\nHost: a"] {
            let request = format!("GET / HTTP/1.1\r\n{host}\r\n\r\n");
            assert_eq!(ask(request).await, (Some(403), true), "{host}");
        }
        let post = "POST / HTTP/1.1\r\nHost: 192.168.1.20:5173\r\n";
        for request in [
            format!("{post}Content-Length: 1\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n"),
            format!("{post}Content-Length: 1\r\nContent-Length: 2\r\n\r\nab"),
            format!("{post}Content-Length: +1\r\n\r\na"),
            format!("{post}Transfer-Encoding: gzip, chunked\r\n\r\n0\r\n\r\n"),
            "GET http://baska.site/ HTTP/1.1\r\nHost: 192.168.1.20:5173\r\n\r\n".into(),
            "CONNECT baska.site:443 HTTP/1.1\r\nHost: 192.168.1.20:5173\r\n\r\n".into(),
            "merhaba\r\n\r\n".into(),
        ] {
            assert_eq!(ask(request.clone()).await, (Some(400), true), "{request}");
        }
        let long = format!("GET / HTTP/1.1\r\nX: {}\r\n\r\n", "a".repeat(MAX_HEAD as usize));
        assert_eq!(ask(long).await.0, None);
        assert!(server.seen.lock().is_empty());
    });
}

#[test]
fn agin_disindan_gelen_yanit_almiyor() {
    block_on(async {
        let server = Server::new(|_| page("sizdi")).await;
        let (at, _) = open_bridge(Net { closed_to_all: true, ..net(server.at) }).await;
        let mut visitor = Visitor::to(at).await;
        let _ = visitor.0.write_all(b"GET / HTTP/1.1\r\nHost: 192.168.1.20:5173\r\n\r\n").await;
        assert!(visitor.read(false).await.is_none());
        assert_eq!(server.visits.load(Ordering::Relaxed), 0);
    });
}

/// Sayfaya gidene soyleniyor ve sayfasi kendisi yenileniyor. Betigin istegi
/// yanitsiz kapaniyor: hata yaniti "sunucu geri geldi" sayiliyordu.
#[test]
fn sunucu_yokken_ziyaretciye_soyleniyor() {
    block_on(async {
        let silent = Server::new(|_| "").await;
        let (at, net) = open_bridge(net(silent.at)).await;
        let ask = |accept: &'static str| async move {
            let mut visitor = Visitor::to(at).await;
            visitor.send(format!("GET / HTTP/1.1\r\nHost: 192.168.1.20:5173\r\nAccept: {accept}\r\n\r\n")).await;
            visitor.read(false).await
        };
        for down in [false, true] {
            net.down.store(down, Ordering::Relaxed);
            let page = ask("text/html,application/xml;q=0.9,*/*;q=0.8").await.unwrap();
            assert_eq!((page.status, page.header("refresh").as_deref()), (502, Some("2")));
            assert!(page.text().starts_with("Uygulama \u{15f}u anda"));
            for script in ["*/*", "text/x-vite-ping", "text/event-stream"] {
                assert!(ask(script).await.is_none(), "{script}");
            }
        }
    });
}

/// Vite'in sayfasi, sunucu portunu acar acmaz yenileniyor; yeni surec ondan
/// sonra taniniyor.
#[test]
fn yeniden_baslayan_sunucu_bekleniyor() {
    block_on(async {
        let server = Server::new(|_| page("geri geldi")).await;
        let (at, net) = open_bridge(net(server.at)).await;
        net.down.store(true, Ordering::Relaxed);
        spawn(async move {
            sleep(RETURN / 2).await;
            net.down.store(false, Ordering::Relaxed);
        });
        assert_eq!(Visitor::to(at).await.get("/").await.text(), "geri geldi");
    });
}

/// Olay akisi (SSE): olay beklemeden geliyor, ziyaretci gidince sunucuya da
/// kapaniyor.
#[test]
fn akan_yanit_bekletilmiyor() {
    block_on(async {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let (at, _) = open_bridge(net(listener.local_addr().unwrap())).await;
        let server = spawn(async move {
            let mut stream = BufReader::new(listener.accept().await.unwrap().0);
            head(&mut stream).await.unwrap();
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\ndata: localhost:1452\n\n").await.unwrap();
            assert_eq!(stream.read(&mut [0; 1]).await.unwrap_or(0), 0);
        });
        let mut visitor = Visitor::to(at).await;
        visitor.send("GET / HTTP/1.1\r\nHost: 192.168.1.20:5173\r\n\r\n").await;
        let read = async {
            head(&mut visitor.0).await.unwrap().unwrap();
            Body::Chunked(0).next(&mut visitor.0).await.unwrap().unwrap()
        };
        let event = timeout(Duration::from_secs(20), read).await.expect("olay gelmedi");
        assert_eq!(event, b"data: 192.168.1.20:1452\n\n");
        drop(visitor);
        timeout(Duration::from_secs(20), server).await.expect("sunucu haberdar olmadi").unwrap();
    });
}

/// Uygulama acilir acilmaz gelen: API'nin adresi, API de acilinca gonderiliyor.
#[test]
fn okuma_surerken_gelen_api_nin_acilmasini_bekliyor() {
    block_on(async {
        let server = Server::new(|_| {
            "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 14\r\n\
             Location: http://localhost:1500/\r\n\r\nlocalhost:1501"
        })
        .await;
        let (read, reading) = watch::channel(());
        let (at, net) = open_bridge(Net { reading: Some(reading), ..net(server.at) }).await;
        spawn(async move {
            sleep(Duration::from_millis(200)).await;
            net.open.lock().extend([1500, 1501].map(|port| (port, (port, nowhere(false)))));
            drop(read);
        });
        let answer = Visitor::to(at).await.get("/").await;
        assert_eq!(answer.header("location").as_deref(), Some("http://192.168.1.20:1500/"));
        assert_eq!(answer.text(), "192.168.1.20:1501");
    });
}

/// Acilamayan portu her parcada yeniden beklemiyor.
#[test]
fn okuma_surerken_bekleme_yanit_basina() {
    block_on(async {
        let server = Server::new(|_| {
            let parts = "f\r\nlocalhost:1501 \r\n".repeat(5);
            format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nTransfer-Encoding: chunked\r\n\r\n\
                 {parts}0\r\n\r\n"
            )
        })
        .await;
        let (_read, reading) = watch::channel(());
        let (at, _) = open_bridge(Net { reading: Some(reading), ..net(server.at) }).await;
        let start = Instant::now();
        let answer = Visitor::to(at).await.get("/").await;
        let waited = start.elapsed();
        assert_eq!(answer.text(), "localhost:1501 ".repeat(5));
        assert!((READING..READING * 3).contains(&waited), "{waited:?}");
    });
}

#[test]
fn onizleme_sayfanin_betiklerini_izliyor() {
    block_on(async {
        let server = Server::new(|head| {
            match head.split(' ').nth(1).unwrap() {
                // Yazilan yorum ve baglanti sayfanin cagirdigi degil.
                "/" => page(
                    r#"<script>api = "http://localhost:6000"</script><FORM action="http://localhost:6001/x">
                       http://localhost:6100 <a href="http://localhost:6101">b</a><!-- localhost:6102 -->
                       <script type="module" src="/@vite/client"></script><script type="module" src="src/main.ts?t=1"></script>"#,
                ),
                "/src/main.ts?t=1" => reply(
                    "text/javascript",
                    r#"import React from "/node_modules/react.js"; import { a } from "./lib/api.ts"; import("../src/main.ts?t=1")"#,
                ),
                "/src/lib/api.ts" => reply(
                    "text/javascript",
                    "a = 'https://localhost:7000/api', self = 'http://localhost:5173', b = 'app.localhost:7001'",
                ),
                other => panic!("okunmamaliydi: {other}"),
            }
        })
        .await;
        let net = Arc::new(net(server.at));
        preview(5173, net.clone()).await;
        assert_eq!(*net.found.lock(), [(5173, 6000), (5173, 6001), (5173, 7000)]);
        assert_eq!(server.seen.lock().len(), 3);
    });
}

/// https'e yonlendiren ya da once giris sayfasini gosteren uygulama.
#[test]
fn onizleme_yonlendirmeyi_izliyor() {
    block_on(async {
        let server = Server::new(|head| {
            let to = match head.split(' ').nth(1).unwrap() {
                "/" => "http://localhost:5173/a/b?x=1",
                "/a/b?x=1" => "c",
                "/a/c" => "https://localhost:7278/giris",
                other => panic!("okunmamaliydi: {other}"),
            };
            format!("HTTP/1.1 302 Found\r\nLocation: {to}\r\nContent-Length: 0\r\n\r\n")
        })
        .await;
        let net = Arc::new(net(server.at));
        preview(5173, net.clone()).await;
        assert_eq!(*net.found.lock(), [(5173, 7278)]);
    });
}

#[test]
fn betik_yollari() {
    for (from, link, expected) in [
        ("/", "main.js", Some("/main.js")),
        ("/src/main.ts?t=1", "./app.ts?v=2", Some("/src/app.ts?v=2")),
        ("/src/a/b.ts", "../../x.ts", Some("/x.ts")),
        ("/a.ts", "../../x.ts", Some("/x.ts")),
        ("/a.ts", "/k/x.ts", Some("/k/x.ts")),
        ("/", "https://cdn.site/a.js", None),
        ("/", "//cdn.site/a.js", None),
    ] {
        assert_eq!(resolve(from, link).as_deref(), expected, "{from} {link}");
    }
}

#[test]
fn http_konusan_sunucu_taniniyor() {
    const OK: &str = "HTTP/1.0 200 OK\r\nConnection: close\r\n\r\n";
    const BAD: &str = "HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n";
    async fn talk(answer: impl Fn(&str) -> &'static str + Send + Sync + 'static) -> Option<bool> {
        probe(Server::new(answer).await.at).await
    }
    block_on(async {
        assert_eq!(talk(|_| "HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n").await, Some(false));
        assert_eq!(talk(|_| BAD).await, Some(false));
        // `Host`suz istegi yanitlamadan kapatan.
        assert_eq!(talk(|head| if head.contains("Host:") { OK } else { "" }).await, Some(false));
        assert_eq!(talk(|_| "-ERR unknown command\r\n").await, None);

        // Once kendisi konusan (MySQL).
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = listener.local_addr().unwrap();
        spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let _ = stream.write_all(b"J\0\0\0\n8.0.36\0\n").await;
            }
        });
        assert_eq!(probe(at).await, None);

        // `Host`suz istege 400 veren, TLS selamini satir sonu gelene kadar
        // bekleyen (Django): bekledigi sure kullaniciya yansimiyor.
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = listener.local_addr().unwrap();
        spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                spawn(async move {
                    let mut stream = BufReader::new(stream);
                    if let Ok(Some(asked)) = head(&mut stream).await {
                        let answer = if has(&asked, "Host:") { OK } else { BAD };
                        let _ = stream.write_all(answer.as_bytes()).await;
                    }
                });
            }
        });
        let start = std::time::Instant::now();
        assert_eq!(probe(at).await, Some(false));
        assert!(start.elapsed() < CONNECT);
    });
}

#[test]
fn bozuk_parca_kabul_edilmiyor() {
    block_on(async {
        for text in ["x\r\n", "-1\r\na\r\n", "2\r\nabc\r\n", "ffffffffffffffffff\r\n", "\r\n"] {
            let mut body = Body::Chunked(0);
            let mut from = text.as_bytes();
            let mut read = body.next(&mut from).await;
            while matches!(read, Ok(Some(_))) {
                read = body.next(&mut from).await;
            }
            assert!(read.is_err(), "{text:?}");
        }
    });
}

//! Sunucular ve kopruler gercek, dis dunya sahte: agdaki adres 192.168.1.20
//! sayiliyor ama her sey 127.0.0.1'de.

use super::*;
use crate::bridge::tests::{page, Server, Visitor};
use async_runtime::block_on;
use std::sync::atomic::{AtomicBool, Ordering};

const TAB: &str = "sekme";

struct Fake {
    network: Mutex<Option<Network>>,
    servers: Mutex<Vec<OpenPort>>,
    busy: AtomicBool,
    firewall: Mutex<Firewall>,
    /// Istenen portlar; `full`dakiler agdaki adreste dolu.
    asked: Mutex<Vec<u16>>,
    full: Mutex<Vec<u16>>,
    told: Mutex<Vec<Status>>,
}

impl World for Arc<Fake> {
    fn network(&self) -> Option<Network> {
        self.network.lock().clone()
    }

    fn address(&self) -> Option<Ipv4Addr> {
        self.network.lock().as_ref().map(|network| network.address)
    }

    fn servers(&self) -> Vec<OpenPort> {
        self.servers.lock().clone()
    }

    fn listening(&self) -> BTreeSet<(u16, u32)> {
        self.servers.lock().iter().map(|server| (server.port, server.pid)).collect()
    }

    fn busy(&self, tab: &str) -> bool {
        assert_eq!(tab, TAB);
        self.busy.load(Ordering::Relaxed)
    }

    fn firewall(&self, _: u16) -> Firewall {
        *self.firewall.lock()
    }

    fn bind(&self, at: SocketAddrV4) -> io::Result<TcpListener> {
        assert_eq!(*at.ip(), Ipv4Addr::new(192, 168, 1, 20));
        self.asked.lock().push(at.port());
        if self.full.lock().contains(&at.port()) {
            return Err(io::ErrorKind::AddrInUse.into());
        }
        TcpListener::bind("127.0.0.1:0")
    }

    fn changed(&self, status: &Status) {
        self.told.lock().push(status.clone());
    }
}

fn home() -> Network {
    Network {
        address: Ipv4Addr::new(192, 168, 1, 20),
        prefix: 24,
        id: "ev".into(),
        name: "Ev".into(),
        public: Some(false),
    }
}

fn lan() -> (Arc<Lan>, Arc<Fake>) {
    let fake = Arc::new(Fake {
        network: Mutex::new(Some(home())),
        servers: Mutex::default(),
        busy: AtomicBool::new(true),
        firewall: Mutex::new(Firewall::Open),
        asked: Mutex::default(),
        full: Mutex::default(),
        told: Mutex::default(),
    });
    (Lan::new(fake.clone()), fake)
}

fn server(port: u16, pid: u32) -> OpenPort {
    OpenPort {
        port,
        exposed: false,
        host: Ipv4Addr::LOCALHOST.into(),
        pid,
        process: "node".into(),
        tab_id: Some(TAB.into()),
        folder: Some(r"C:\depo".into()),
        own: false,
        system: false,
        service: None,
        sealed: false,
        command: Vec::new(),
    }
}

/// Sayfa sunan ve listeye giren uygulama; donen deger portu.
fn run(fake: &Fake, pid: u32, text: impl Into<String>) -> u16 {
    let text = text.into();
    run_with(fake, pid, move |_| page(&text))
}

/// `answer`: istegin basligina gore yanit.
fn run_with(fake: &Fake, pid: u32, answer: impl Fn(&str) -> String + Send + Sync + 'static) -> u16 {
    let port = block_on(Server::new(answer)).at.port();
    fake.servers.lock().push(server(port, pid));
    port
}

fn open(lan: &Arc<Lan>, pid: u32, port: u16) -> Result<Opened, String> {
    block_on(lan.open(pid, port, Some(TAB.into()), false))
}

/// Ziyaretcinin gordugu sayfa; kopru kapaliysa `None`.
fn visit(lan: &Lan, port: u16) -> Option<(u16, String)> {
    visit_at(lan, port, "/")
}

fn visit_at(lan: &Lan, port: u16, path: &str) -> Option<(u16, String)> {
    let at = lan.shared(port)?;
    let answer = block_on(async {
        let mut visitor = Visitor::to(SocketAddr::from(([127, 0, 0, 1], at))).await;
        let head = format!("GET {path} HTTP/1.1\r\nHost: 192.168.1.20:{at}\r\nAccept: text/html\r\n\r\n");
        visitor.send(head).await;
        visitor.read(false).await.unwrap()
    });
    Some((answer.status, answer.text()))
}

/// Sayfanin okunmasi bitene kadar.
fn until_read(lan: &Lan, port: u16) {
    until("sayfa okunmadi", || lan.reading(port).is_none());
}

fn ports(lan: &Lan) -> Vec<(u16, Vec<u16>)> {
    lan.state.lock().status().open.into_iter().map(|shared| (shared.port, shared.with)).collect()
}

fn until(what: &str, done: impl Fn() -> bool) {
    let end = Instant::now() + Duration::from_secs(20);
    while !done() {
        assert!(Instant::now() < end, "olmadi: {what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn anahtar_aciyor_ve_kapatiyor() {
    let (lan, fake) = lan();
    let port = run(&fake, 7, "merhaba");
    let before = block_on(lan.status());
    assert_eq!(before, Status { address: Some(home().address), open: vec![] });

    assert_eq!(open(&lan, 7, port), Ok(Opened::Open));
    assert_eq!(visit(&lan, port), Some((200, "merhaba".into())));
    let at = lan.shared(port).unwrap();
    assert_eq!(*fake.asked.lock(), [port]);
    assert_eq!(lan.held(), [at]);
    let shared = Shared { port, at, with: vec![] };
    let status = Status { address: Some(home().address), open: vec![shared] };
    assert_eq!(block_on(lan.status()), status);
    assert_eq!(fake.told.lock().last(), Some(&status));

    block_on(lan.close(port));
    assert!(std::net::TcpStream::connect(("127.0.0.1", at)).is_err());
    assert_eq!(fake.told.lock().last().unwrap().open, []);
    // Hemen ardindan yeniden acilabiliyor.
    assert_eq!(open(&lan, 7, port), Ok(Opened::Open));
    assert_eq!(visit(&lan, port), Some((200, "merhaba".into())));
}

#[test]
fn ayni_anda_acilan_tek_kopru() {
    let (lan, fake) = lan();
    let app = block_on(Server::new(|_| page("merhaba")));
    let port = app.at.port();
    fake.servers.lock().push(server(port, 7));
    std::thread::scope(|scope| {
        // Dordu de sunucuya sorup guvenlik duvarinda bekliyor.
        let held = fake.firewall.lock();
        let all: Vec<_> = (0..4).map(|_| scope.spawn(|| open(&lan, 7, port))).collect();
        until("hepsi sormadi", || app.heads().len() == 4);
        drop(held);
        all.into_iter().for_each(|one| assert_eq!(one.join().unwrap(), Ok(Opened::Open)));
    });
    assert_eq!(*fake.asked.lock(), [port]);
}

#[test]
fn acilmayan_portlar() {
    let (lan, fake) = lan();
    let port = run(&fake, 7, "sizdi");
    let with = |change: fn(&mut OpenPort)| {
        let mut changed = server(port, 7);
        change(&mut changed);
        *fake.servers.lock() = vec![changed];
        open(&lan, 7, port)
    };
    // Veritabani, hizmet, sistem, N-Terminal; kendisi zaten aga acik olan.
    assert!(with(|server| server.sealed = true).is_err());
    assert!(with(|server| server.exposed = true).is_err());
    // Port o arada baska bir surece gecmis.
    assert!(with(|server| server.pid = 8).is_err());

    // Yanit vermeden kapatan.
    let mute = TcpListener::bind("127.0.0.1:0").unwrap();
    let silent = mute.local_addr().unwrap().port();
    std::thread::spawn(move || mute.incoming().for_each(drop));
    *fake.servers.lock() = vec![server(silent, 7)];
    assert_eq!(open(&lan, 7, silent), Ok(Opened::NotHttp));
    *fake.servers.lock() = vec![server(port, 7)];
    for (firewall, expected) in [(Firewall::Blocked, Opened::Blocked), (Firewall::Locked, Opened::Locked)] {
        *fake.firewall.lock() = firewall;
        assert_eq!(open(&lan, 7, port), Ok(expected));
    }
    *fake.network.lock() = None;
    assert_eq!(open(&lan, 7, port), Ok(Opened::Offline));
    assert!(fake.asked.lock().is_empty() && fake.told.lock().is_empty());
}

#[test]
fn herkese_acik_agda_once_soruluyor() {
    let (lan, fake) = lan();
    let port = run(&fake, 7, "merhaba");
    for (public, expected) in [(Some(true), true), (None, false)] {
        *fake.network.lock() = Some(Network { public, name: "Kafe".into(), ..home() });
        assert_eq!(open(&lan, 7, port), Ok(Opened::Ask { network: "Kafe".into(), public: expected }));
        assert!(ports(&lan).is_empty());
    }
    assert_eq!(block_on(lan.open(7, port, None, true)), Ok(Opened::Open));
    assert_eq!(ports(&lan), [(port, vec![])]);
}

#[test]
fn sayfanin_cagirdigi_api_onunla_acilip_kapaniyor() {
    let (lan, fake) = lan();
    let api = run(&fake, 8, "api");
    let web = run(&fake, 7, format!("<script>fetch('http://localhost:{api}/x')</script>"));
    open(&lan, 7, web).unwrap();
    until("api acilmadi", || ports(&lan).len() == 2);
    let mut expected = [(web, vec![api]), (api, vec![])];
    expected.sort();
    assert_eq!(ports(&lan), expected);
    let at = lan.shared(api).unwrap();
    let seen = format!("<script>fetch('http://192.168.1.20:{at}/x')</script>");
    assert_eq!(visit(&lan, web), Some((200, seen)));
    assert_eq!(visit(&lan, api), Some((200, "api".into())));

    block_on(lan.close(web));
    assert!(ports(&lan).is_empty());
}

#[test]
fn birlikte_acilan_kendi_anahtariyla_kapaniyor() {
    let (lan, fake) = lan();
    let api = run(&fake, 8, "api");
    let web = run(&fake, 7, format!("<img src='http://localhost:{api}'>"));
    open(&lan, 7, web).unwrap();
    until("api acilmadi", || ports(&lan).len() == 2);

    block_on(lan.close(api));
    let stays_closed = || {
        // Sayfa cagirmaya devam ediyor.
        block_on(lan.found(web, api));
        assert_eq!(ports(&lan), [(web, vec![])]);
    };
    stays_closed();
    // Acmaya kalkip soruda vazgecti.
    fake.network.lock().as_mut().unwrap().public = Some(true);
    assert!(matches!(open(&lan, 8, api), Ok(Opened::Ask { .. })));
    stays_closed();

    // Kullanici kendisi acarsa sayfa kapaninca da acik.
    fake.network.lock().as_mut().unwrap().public = Some(false);
    open(&lan, 8, api).unwrap();
    assert!(ports(&lan).contains(&(web, vec![api])));
    block_on(lan.close(web));
    assert_eq!(ports(&lan), [(api, vec![])]);
}

/// Sayfa daha okunurken kapatilan API, okuma ona gelince acilmiyor.
#[test]
fn bulunmadan_kapatilan_api_acilmiyor() {
    let (lan, fake) = lan();
    let (api, web) = (run(&fake, 8, "api"), run(&fake, 7, "sayfa"));
    open(&lan, 8, api).unwrap();
    open(&lan, 7, web).unwrap();
    block_on(lan.close(api));
    block_on(lan.found(web, api));
    assert_eq!(ports(&lan), [(web, vec![])]);

    // Yeniden acilan sayfa bastan basliyor.
    block_on(lan.close(web));
    open(&lan, 7, web).unwrap();
    block_on(lan.found(web, api));
    assert!(ports(&lan).contains(&(web, vec![api])));
}

/// Sayfada adi gecen her port acilmiyor.
#[test]
fn taninmayan_ve_yasak_port_sayfa_istese_de_acilmiyor() {
    let (lan, fake) = lan();
    let (stranger, database) = (run(&fake, 8, "yabanci"), run(&fake, 9, "veri"));
    {
        let mut servers = fake.servers.lock();
        (servers[0].tab_id, servers[0].folder) = (None, None);
        servers[1].sealed = true;
    }
    let text = format!("<script>'localhost:{stranger} localhost:{database} localhost:99'</script>");
    let web = run(&fake, 7, text.clone());
    open(&lan, 7, web).unwrap();
    until_read(&lan, web);
    assert_eq!(visit(&lan, web), Some((200, text)));
    assert_eq!(ports(&lan), [(web, vec![])]);
    assert_eq!(*fake.asked.lock(), [web]);
}

/// Hata sayfasi istenen adresi, sayfa da yazilan yorumu gosterebiliyor:
/// ziyaretci acilmamis bir uygulamanin portunu yazarak onu actiramamali.
#[test]
fn ziyaretcinin_yazdirdigi_port_acilmiyor() {
    let (lan, fake) = lan();
    let other = run(&fake, 8, "baska uygulama");
    let comments = Mutex::new(String::new());
    let web = run_with(&fake, 7, move |head| {
        let path = head.split(' ').nth(1).unwrap();
        let mut comments = comments.lock();
        comments.push_str(path.trim_start_matches('/'));
        page(&format!("<p>{comments}</p><a href='{comments}'>"))
    });
    let text = format!("http://localhost:{other}");
    let shown = format!("<p>{text}</p><a href='{text}'>");
    // Uygulama yeniden acilinca sayfa yazilanla birlikte okunuyor.
    for path in [format!("/{text}"), "/".into()] {
        open(&lan, 7, web).unwrap();
        until_read(&lan, web);
        assert_eq!(visit_at(&lan, web, &path), Some((200, shown.clone())));
        assert_eq!(ports(&lan), [(web, vec![])]);
        block_on(lan.close(web));
    }
}

#[test]
fn sonradan_baslayan_api_sayfa_yenilenmeden_ekleniyor() {
    let (lan, fake) = lan();
    let api = run(&fake, 8, "api");
    let late = fake.servers.lock().pop().unwrap();
    let web = run(&fake, 7, format!("<img src='http://localhost:{api}'>"));
    open(&lan, 7, web).unwrap();
    until_read(&lan, web);
    fake.servers.lock().push(late);
    // Az once acilamadi: biraz sonra yeniden deneniyor.
    block_on(lan.found(web, api));
    assert_eq!(ports(&lan), [(web, vec![])]);
    lan.state.lock().tried.clear();
    lan.check(Instant::now());
    until("api eklenmedi", || ports(&lan).contains(&(web, vec![api])));
}

/// Koprusu kurulamayan port her saniye yeniden denenmiyor.
#[test]
fn acilamayan_api_aralikla_deneniyor() {
    let (lan, fake) = lan();
    let (api, web) = (run(&fake, 8, "api"), run(&fake, 7, "sayfa"));
    open(&lan, 7, web).unwrap();
    fake.full.lock().extend([api, 0]);
    (0..2).for_each(|_| block_on(lan.found(web, api)));
    assert_eq!(*fake.asked.lock(), [web, api, 0]);
}

/// Kendi adresine dokunulmuyor; sayfa API'yi bos bir porttan, kopruden cagiriyor.
#[test]
fn zaten_aga_acik_api_baska_portta() {
    let (lan, fake) = lan();
    let api = run(&fake, 8, "api");
    fake.servers.lock()[0].exposed = true;
    let web = run(&fake, 7, format!("<img src='http://localhost:{api}'>"));
    fake.full.lock().push(web);
    open(&lan, 7, web).unwrap();
    until("api acilmadi", || ports(&lan).len() == 2);
    // Sayfanin kendi portu dolu cikti: o da bos bir portta.
    assert_eq!(*fake.asked.lock(), [web, 0, 0]);
    assert_eq!(visit(&lan, api), Some((200, "api".into())));
}

#[test]
fn duran_sunucuya_erisim_kapaniyor() {
    let (lan, fake) = lan();
    let port = run(&fake, 7, "merhaba");
    open(&lan, 7, port).unwrap();
    let now = Instant::now();
    assert!(lan.check(now));

    fake.servers.lock().clear();
    // Sekme derliyor: bekleniyor, ziyaretciye soyleniyor.
    assert!(lan.check(now + Duration::from_secs(10)));
    assert_eq!(visit(&lan, port).unwrap().0, 502);
    assert!(lan.check(now + Duration::from_secs(60)));
    // Komut bitti: hemen ardindan yenisi baslayabilir.
    fake.busy.store(false, Ordering::Relaxed);
    assert!(lan.check(now + Duration::from_secs(61)));
    assert!(lan.check(now + Duration::from_secs(62)));
    assert!(!lan.check(now + Duration::from_secs(63)));
    assert_eq!((visit(&lan, port), fake.told.lock().last().unwrap().open.len()), (None, 0));
}

#[test]
fn suren_derleme_sonsuza_kadar_beklenmiyor() {
    let (lan, fake) = lan();
    let port = run(&fake, 7, "merhaba");
    open(&lan, 7, port).unwrap();
    fake.servers.lock().clear();
    let now = Instant::now();
    assert!(lan.check(now) && lan.check(now + REBUILD - Duration::from_secs(1)));
    assert!(!lan.check(now + REBUILD));
}

#[test]
fn yeniden_baslayan_uygulama_acik_kaliyor() {
    let (lan, fake) = lan();
    let port = run(&fake, 7, "merhaba");
    open(&lan, 7, port).unwrap();
    let now = Instant::now();
    fake.servers.lock().clear();
    assert!(lan.check(now));
    // Ayari degismis: https konusuyordu, artik http.
    lan.state.lock().sites.get_mut(&port).unwrap().tls = true;
    fake.servers.lock().push(server(port, 70));
    assert!(lan.check(now + Duration::from_secs(4)));
    until("nasil konustuguna bakilmadi", || !lan.state.lock().sites[&port].tls);
    assert_eq!(visit(&lan, port), Some((200, "merhaba".into())));

    // Ayni portu baska bir uygulama actiysa beklenmiyor.
    *fake.servers.lock() = vec![OpenPort { folder: Some(r"C:\baska".into()), ..server(port, 71) }];
    assert!(!lan.check(now + Duration::from_secs(8)));
    assert_eq!(visit(&lan, port), None);
}

/// Bir depodaki iki uygulama ayni sekmede: yeniden baslayinca portlari yer
/// degistirebiliyor, acilan yalnizca biriydi.
#[test]
fn ayni_depodaki_oteki_uygulama_yerine_gecmiyor() {
    let (web, api) = ("vite", "api.js");
    // Acilirken (ilki acilan) ve yeniden baslayinca calisanlar.
    for (before, after, stays) in [
        (vec![web], vec![web], true),
        // Java gecici bir dosyayla baslatiliyor: komutu her seferinde baska.
        (vec!["gecici-1"], vec!["gecici-2"], true),
        (vec![web, api], vec![web, api], true),
        (vec![web, api], vec![web], true),
        (vec![web, api], vec![api, web], false),
        (vec![web, api], vec![api], false),
        (vec![web], vec![api, web], false),
        // Ayni komut: hangisi oldugu anlasilmiyor.
        (vec![web, web], vec![web, web], false),
        (vec![web, web], vec![web], false),
        (vec![web], vec![web, web], false),
    ] {
        let (lan, fake) = lan();
        let port = run(&fake, 7, "merhaba");
        let running = |first: u32, commands: &[&str]| -> Vec<OpenPort> {
            let all = commands.iter().zip([port, 9]).zip(first..);
            all.map(|((command, port), pid)| OpenPort { command: vec![command.into()], ..server(port, pid) })
                .collect()
        };
        *fake.servers.lock() = running(7, &before);
        open(&lan, 7, port).unwrap();
        *fake.servers.lock() = running(70, &after);
        assert_eq!(lan.check(Instant::now()), stays, "{before:?} {after:?}");
    }
}

#[test]
fn ag_degisince_kapaniyor() {
    let (lan, fake) = lan();
    let port = run(&fake, 7, "merhaba");
    let start = Instant::now();
    let after = |seconds| start + Duration::from_secs(seconds);
    let to = |network: Option<Network>| *fake.network.lock() = network;

    // Bir anlik kopma: ayni aga donunce suruyor.
    open(&lan, 7, port).unwrap();
    assert!(lan.check(after(0)));
    for seconds in [10, 30] {
        to(None);
        assert!(lan.check(after(seconds)));
        to(Some(home()));
        assert!(lan.check(after(seconds + 4)));
    }
    // Kopukken kapatilip sonra acilan, eski kopmayi saymiyor.
    to(None);
    assert!(lan.check(after(50)));
    block_on(lan.close(port));
    to(Some(home()));
    open(&lan, 7, port).unwrap();
    to(None);
    assert!(lan.check(after(100)));

    // Baska bir ag ayni adresi verebiliyor.
    for other in [
        None,
        Some(Network { id: "kafe".into(), ..home() }),
        Some(Network { address: Ipv4Addr::new(10, 0, 0, 5), ..home() }),
    ] {
        to(Some(home()));
        open(&lan, 7, port).unwrap();
        assert!(lan.check(after(200)));
        to(other);
        assert!(lan.check(after(210)));
        assert!(!lan.check(after(214)));
        assert_eq!(fake.told.lock().last(), Some(&Status { address: None, open: vec![] }));
        lan.state.lock().read_at = None;
    }
}

/// Yeni agda acilan, eski agda kalanlari geri getirmiyor.
#[test]
fn yeni_agda_acinca_eskiler_kapaniyor() {
    let (lan, fake) = lan();
    let (old, new) = (run(&fake, 7, "eski"), run(&fake, 8, "yeni"));
    open(&lan, 7, old).unwrap();
    *fake.network.lock() = Some(Network { id: "is".into(), ..home() });
    // Acilan olmasa da eskilerin kapandigi soyleniyor.
    assert!(open(&lan, 8, 99).is_err());
    assert_eq!(fake.told.lock().last().unwrap().open, []);
    open(&lan, 8, new).unwrap();
    assert_eq!(ports(&lan), [(new, vec![])]);
}

/// Acilirken ag giderse butun kartlar dinlenmesin (`Fake::bind` adrese bakiyor).
#[test]
fn ag_yokken_dinlenmiyor() {
    let (lan, fake) = lan();
    let port = run(&fake, 7, "merhaba");
    assert!(lan.share(server(port, 7), Vec::new(), None, false, true).is_err());
    assert!(fake.asked.lock().is_empty() && ports(&lan).is_empty());
}

#[test]
fn arayuze_giden_bicim() {
    let shared = Shared { port: 5173, at: 5173, with: vec![1452] };
    let status = Status { address: Some(home().address), open: vec![shared] };
    assert_eq!(
        serde_json::to_string(&status).unwrap(),
        r#"{"address":"192.168.1.20","open":[{"port":5173,"at":5173,"with":[1452]}]}"#
    );
    let ask = Opened::Ask { network: "Kafe".into(), public: true };
    assert_eq!(
        serde_json::to_string(&[Opened::NotHttp, ask]).unwrap(),
        r#"[{"kind":"notHttp"},{"kind":"ask","network":"Kafe","public":true}]"#
    );
}

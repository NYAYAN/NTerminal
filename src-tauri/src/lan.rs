//! Agdan erisim: Portlar sayfasinda acilan uygulamayi ayni agdakiler de
//! kullanabiliyor. Varsayilan kapali, hatirlanmiyor.
//!
//! Sunucuya dokunulmuyor; ayni portu agdaki adreste `bridge` dinliyor. Sayfanin
//! cagirdigi oteki sunucular (API) onunla aciliyor ve onunla kapaniyor. Neyi
//! cagirdigina yalnizca acilirken bakiliyor: ziyaretcinin yaptigi hicbir sey
//! baska bir uygulamayi acmiyor.
//!
//! Sunucu durunca, ag degisince ya da baglanti kopunca erisim kapaniyor
//! (`watch`); N-Terminal kapaninca soketler de gidiyor.

use crate::bridge::{self, Opening, Routes, Target};
use crate::network::{self, Firewall, Network};
use crate::ports::{self, OpenPort};
use parking_lot::Mutex;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4, TcpListener};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};
use tauri::async_runtime::{self, JoinHandle};
use tauri::{Emitter, Manager};
use tokio::sync::watch;
use tokio::time::timeout;

/// Arayuze giden olay: `Status`.
const CHANGED_EVENT: &str = "lan:changed";

/// macOS'ta portlari `lsof` okuyor, pahali.
const TICK: Duration = Duration::from_secs(if cfg!(target_os = "macos") { 3 } else { 1 });
/// Agin okunma araligi (Windows'ta 20 ms suruyor).
const NETWORK_EVERY: Duration = Duration::from_secs(3);
/// Sekmesi bosta duran sunucu durmus demek; hemen ardindan yeniden baslatilmis
/// da olabilir.
const TAB_GRACE: Duration = Duration::from_secs(2);
/// Sekmesi bilinmeyen sunucunun yeniden baslamasi icin.
const GRACE: Duration = Duration::from_secs(10);
/// Sekme mesgul (derliyor) ama port acilmiyor.
const REBUILD: Duration = Duration::from_secs(5 * 60);
/// Sayfanin cagirdigi port bu aralikla deneniyor; `bridge::probe` da en cok bu
/// kadar suruyor.
const RETRY: Duration = Duration::from_secs(10);
/// Sayfanin okunmasi, cagrilan portun acilmasini en cok bu kadar bekliyor.
const CALL_WAIT: Duration = Duration::from_secs(3);

/// Disaridan okunanlar; testte sahtesi.
pub trait World: Send + Sync + 'static {
    fn network(&self) -> Option<Network>;
    /// `network`un adresi; ondan cok ucuz.
    fn address(&self) -> Option<Ipv4Addr>;
    fn servers(&self) -> Vec<OpenPort>;
    /// Dinlenen portlar ve surecleri; `servers`tan cok ucuz.
    fn listening(&self) -> BTreeSet<(u16, u32)>;
    /// Sekmede bir komut calisiyor mu.
    fn busy(&self, tab: &str) -> bool;
    fn firewall(&self, port: u16) -> Firewall;
    fn bind(&self, at: SocketAddrV4) -> io::Result<TcpListener>;
    fn changed(&self, status: &Status);
}

/// Agdaki adres ve aga acik uygulamalar.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Status {
    /// Aga bagli degilse `None`.
    pub address: Option<Ipv4Addr>,
    pub open: Vec<Shared>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Shared {
    /// Sunucunun portu.
    pub port: u16,
    /// Agdaki portu; doluysa baska bir port.
    pub at: u16,
    /// Sayfasi cagirdigi icin birlikte acilanlar.
    pub with: Vec<u16>,
}

/// Acma isteginin sonucu.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Opened {
    Open,
    /// Kullaniciya sorulacak: ag herkese acik ya da turu bilinmiyor.
    Ask { network: String, public: bool },
    /// Guvenlik duvari izni gerekiyor (`network::allow`).
    Blocked,
    /// Guvenlik duvarini kurulus yonetiyor; izin eklenemiyor.
    Locked,
    /// Sunucu HTTP konusmuyor.
    NotHttp,
    Offline,
}

pub struct Lan {
    world: Box<dyn World>,
    state: Mutex<State>,
    /// Bildirimlerin sirasi: sonuncusu hep son durum.
    telling: Mutex<()>,
}

#[derive(Default)]
struct State {
    network: Option<Network>,
    read_at: Option<Instant>,
    /// Baska bir agda (ya da agsiz) gorulen ilk an.
    strange: Option<Instant>,
    sites: BTreeMap<u16, Site>,
    /// Cagrilan portlarin son denendigi an; acilinca siliniyor.
    tried: HashMap<u16, Instant>,
    watched: bool,
}

/// Aga acik bir uygulama.
struct Site {
    server: OpenPort,
    /// Son goruldugunde yaninda calisan benzerleri (`rivals`).
    rivals: Vec<OpenPort>,
    /// Sunucuyu calistiran sekme; Gradle'inkini yalnizca arayuz biliyor.
    tab: Option<String>,
    tls: bool,
    /// Agdaki portu.
    at: u16,
    /// Kullanici acti; degilse bir baskasinin sayfasi cagiriyor.
    chosen: bool,
    /// Sayfasinin cagirdigi portlar.
    calls: BTreeSet<u16>,
    /// Kullanicinin kapattiklari; sayfa cagirsa da acilmiyor.
    closed: BTreeSet<u16>,
    /// Sayfasi okununca kapanan kanal.
    reading: watch::Receiver<()>,
    /// Dinlemeyi biraktigi an.
    silent: Option<Instant>,
    /// Ustelik sekmesinin de bosta oldugu ilk an.
    idle: Option<Instant>,
    bridge: JoinHandle<()>,
}

impl Site {
    /// Ayni portu acan bu surec, yeniden baslamis ayni uygulama mi. Benzeri varsa
    /// komutuna da bakiliyor: ayni olmali, benzerininki baska.
    fn restarted_as(&self, other: &OpenPort, servers: &[OpenPort]) -> bool {
        let same = |server: &OpenPort| server.command == self.server.command;
        let now = rivals(other, servers);
        let mut rivals = self.rivals.iter().chain(&now).peekable();
        let sure = rivals.peek().is_none() || (same(other) && !rivals.any(same));
        sure && !other.sealed && same_app(&self.server, other)
    }

    /// Sunucu dinlemiyor: durdu mu, yeniden mi basliyor.
    fn stopped(&mut self, now: Instant, world: &dyn World) -> bool {
        let silent = *self.silent.get_or_insert(now);
        if self.tab.as_deref().is_some_and(|tab| world.busy(tab)) {
            self.idle = None;
            return now - silent >= REBUILD;
        }
        let grace = if self.tab.is_some() { TAB_GRACE } else { GRACE };
        now - *self.idle.get_or_insert(now) >= grace
    }
}

fn same_app(a: &OpenPort, b: &OpenPort) -> bool {
    (&a.tab_id, &a.folder, &a.process) == (&b.tab_id, &b.folder, &b.process)
}

/// Ayni sekmede ve klasorde calisan oteki sunucular: bir depoda iki uygulama.
/// Yeniden baslayinca portlari yer degistirebiliyor (Vite bos portu kendisi
/// seciyor).
fn rivals(server: &OpenPort, servers: &[OpenPort]) -> Vec<OpenPort> {
    let rival = |other: &&OpenPort| {
        other.pid != server.pid && other.port != server.port && same_app(other, server)
    };
    servers.iter().filter(rival).cloned().collect()
}

impl State {
    fn status(&self) -> Status {
        let shared = |(port, site): (&u16, &Site)| Shared {
            port: *port,
            at: site.at,
            with: self.reach(*port).into_iter().filter(|other| other != port).collect(),
        };
        Status {
            address: self.network.as_ref().map(|network| network.address),
            open: self.sites.iter().map(shared).collect(),
        }
    }

    /// `port` ve onun yuzunden acik olanlar.
    fn reach(&self, port: u16) -> BTreeSet<u16> {
        let mut found = BTreeSet::from([port]);
        let mut left = vec![port];
        while let Some(site) = left.pop().and_then(|port| self.sites.get(&port)) {
            for call in site.calls.difference(&site.closed) {
                if self.sites.contains_key(call) && found.insert(*call) {
                    left.push(*call);
                }
            }
        }
        found
    }

    /// Kullanici acti; acik degilse `false`.
    fn choose(&mut self, port: u16) -> bool {
        let Some(site) = self.sites.get_mut(&port) else { return false };
        site.chosen = true;
        for site in self.sites.values_mut() {
            site.closed.remove(&port);
        }
        true
    }

    /// Kullanicinin actiklari ve onlarin cagirdiklari disinda kalanlari cikarir.
    fn prune(&mut self) -> Vec<Site> {
        let chosen = self.sites.iter().filter(|(_, site)| site.chosen).map(|(port, _)| *port);
        let wanted: BTreeSet<u16> = chosen.flat_map(|port| self.reach(port)).collect();
        let (kept, left): (BTreeMap<_, _>, BTreeMap<_, _>) =
            std::mem::take(&mut self.sites).into_iter().partition(|(port, _)| wanted.contains(port));
        self.sites = kept;
        left.into_values().collect()
    }

    /// Hala acilan agda miyiz.
    fn is_in(&self, network: Option<&Network>) -> bool {
        let key = |network: &Network| (network.address, network.id.clone());
        self.network.as_ref().map(key) == network.map(key)
    }

    fn close_all(&mut self) -> Vec<Site> {
        self.network = None;
        self.strange = None;
        std::mem::take(&mut self.sites).into_values().collect()
    }
}

/// Kopruleri durdurur; portlari birakilana kadar bekliyor, hemen yeniden
/// acilabilsinler.
async fn stop(sites: Vec<Site>) {
    for Site { bridge, .. } in sites {
        bridge.abort();
        let _ = bridge.await;
    }
}

impl Lan {
    pub fn new(world: impl World) -> Arc<Self> {
        Arc::new(Self {
            world: Box::new(world),
            state: Mutex::default(),
            telling: Mutex::default(),
        })
    }

    pub async fn status(self: &Arc<Self>) -> Status {
        let status = self.state.lock().status();
        if !status.open.is_empty() {
            return status;
        }
        Status { address: self.read(|world| world.address()).await.flatten(), ..status }
    }

    /// Kopruleri dinleyen portlar: listede sunucunun yaninda ikinci bir satir
    /// olmasinlar.
    pub fn held(&self) -> Vec<u16> {
        self.state.lock().sites.values().map(|site| site.at).collect()
    }

    /// Kullanicinin anahtari. `sure`: herkese acik agda da acilsin dedi.
    pub async fn open(
        self: &Arc<Self>,
        pid: u32,
        port: u16,
        tab: Option<String>,
        sure: bool,
    ) -> Result<Opened, String> {
        let Some(network) = self.read(|world| world.network()).await.flatten() else {
            return Ok(Opened::Offline);
        };
        let moved = {
            let mut state = self.state.lock();
            let left = if state.is_in(Some(&network)) { Vec::new() } else { state.close_all() };
            state.network = Some(network.clone());
            // Kopukken kapatilandan kalmis olabilir; simdi agdayiz.
            state.strange = None;
            if state.choose(port) {
                return Ok(Opened::Open);
            }
            left
        };
        if !moved.is_empty() {
            stop(moved).await;
            self.tell();
        }

        let (server, rivals) = self
            .server(move |server| server.port == port && server.pid == pid)
            .await
            .filter(|(server, _)| !server.sealed && !server.exposed)
            .ok_or_else(|| format!("{port} portu aga acilamiyor"))?;
        let Some(tls) = bridge::probe(SocketAddr::new(server.host, port)).await else {
            return Ok(Opened::NotHttp);
        };
        if network.public != Some(false) && !sure {
            return Ok(Opened::Ask { public: network.public == Some(true), network: network.name });
        }
        // Izin dinlemeden ONCE: engelli program dinlemeye baslayinca Windows
        // kendi penceresini aciyor.
        match self.read(move |world| world.firewall(port)).await {
            Some(Firewall::Blocked) => return Ok(Opened::Blocked),
            Some(Firewall::Locked) => return Ok(Opened::Locked),
            Some(Firewall::Open) | None => {}
        }
        let tab = tab.or(server.tab_id.clone());
        self.share(server, rivals, tab, tls, true).map_err(|e| e.to_string())?;
        Ok(Opened::Open)
    }

    pub async fn close(&self, port: u16) {
        let left = {
            let mut state = self.state.lock();
            for site in state.sites.values_mut() {
                site.closed.insert(port);
            }
            if let Some(site) = state.sites.get_mut(&port) {
                site.chosen = false;
            }
            state.prune()
        };
        stop(left).await;
        self.tell();
    }

    /// Acik bir sey varken calisan izleyici.
    pub fn watch(self: &Arc<Self>) {
        {
            let mut state = self.state.lock();
            if state.sites.is_empty() || std::mem::replace(&mut state.watched, true) {
                return;
            }
        }
        let lan = self.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(TICK);
            if !lan.check(Instant::now()) {
                break;
            }
        });
    }

    /// Izleyicinin bir adimi; acik bir sey kalmadiysa `false`.
    fn check(self: &Arc<Self>, now: Instant) -> bool {
        let mut left = self.check_network(now);
        left.extend(self.check_servers(now));
        if !left.is_empty() {
            async_runtime::block_on(stop(left));
            self.tell();
        }
        let mut state = self.state.lock();
        state.watched = !state.sites.is_empty();
        state.watched
    }

    /// Ag degistiyse ya da baglanti koptuysa her sey kapaniyor.
    fn check_network(&self, now: Instant) -> Vec<Site> {
        {
            let mut state = self.state.lock();
            if state.read_at.is_some_and(|at| now - at < NETWORK_EVERY) {
                return Vec::new();
            }
            state.read_at = Some(now);
        }
        let network = self.world.network();
        let mut state = self.state.lock();
        if state.sites.is_empty() || state.is_in(network.as_ref()) {
            state.strange = None;
            return Vec::new();
        }
        // Bir anlik kopma olabilir: iki okuma. Kopan baglanti beklenmiyor;
        // donunce ayni soketin yeniden dinleyip dinlemedigi bilinmiyor.
        let since = *state.strange.get_or_insert(now);
        if now - since < NETWORK_EVERY {
            return Vec::new();
        }
        state.close_all()
    }

    /// Duran sunucuya erisim kapaniyor, yeniden baslayanin yeni sureci
    /// taniniyor; sonradan acilan API de cagirana ekleniyor.
    fn check_servers(self: &Arc<Self>, now: Instant) -> Vec<Site> {
        let listening = self.world.listening();
        let taken = |port: u16| listening.iter().any(|(at, _)| *at == port);
        let open: Vec<(u16, u32)> =
            self.state.lock().sites.iter().map(|(port, site)| (*port, site.server.pid)).collect();
        // Port baska bir surecte: kim oldugu gerekiyor.
        let changed = open.iter().any(|at| !listening.contains(at) && taken(at.0));
        let servers = if changed { self.world.servers() } else { Vec::new() };

        let mut state = self.state.lock();
        let (mut ended, mut restarted) = (Vec::new(), Vec::new());
        for (port, site) in &mut state.sites {
            if !listening.contains(&(*port, site.server.pid)) {
                let holders: Vec<_> =
                    servers.iter().filter(|server| server.port == *port && !server.own).collect();
                if let Some(server) = holders.iter().find(|server| site.restarted_as(server, &servers)) {
                    site.server = (*server).clone();
                    let rivals = rivals(server, &servers);
                    if !rivals.is_empty() {
                        site.rivals = rivals;
                    }
                    restarted.push(site.server.clone());
                } else {
                    // Portu baska bir uygulama aldiysa beklenecek bir sey yok.
                    if !holders.is_empty() || site.stopped(now, &*self.world) {
                        ended.push(*port);
                    }
                    continue;
                }
            }
            (site.silent, site.idle) = (None, None);
        }
        let mut left: Vec<Site> = ended.iter().filter_map(|port| state.sites.remove(port)).collect();
        left.extend(state.prune());

        for server in restarted {
            let lan = self.clone();
            async_runtime::spawn(async move { lan.probe_again(server).await });
        }
        for (by, site) in &state.sites {
            for port in site.calls.difference(&site.closed) {
                if taken(*port) && !state.sites.contains_key(port) {
                    let (lan, by, port) = (self.clone(), *by, *port);
                    async_runtime::spawn(async move { lan.found(by, port).await });
                }
            }
        }
        left
    }

    /// Yeniden baslayan sunucunun ayari degismis, `https`e gecmis olabilir.
    async fn probe_again(&self, server: OpenPort) {
        let OpenPort { host, port, pid, .. } = server;
        let Some(tls) = bridge::probe(SocketAddr::new(host, port)).await else { return };
        let mut state = self.state.lock();
        if let Some(site) = state.sites.get_mut(&port).filter(|site| site.server.pid == pid) {
            site.tls = tls;
        }
    }

    /// Sayfanin cagirdigi port: yalnizca bir sekmenin ya da taninan bir projenin
    /// sunucusuysa aciliyor.
    async fn open_called(self: &Arc<Self>, port: u16) {
        let server = self
            .server(move |server| {
                let known = server.tab_id.is_some() || server.folder.is_some();
                server.port == port && known && !server.sealed
            })
            .await;
        let Some((server, rivals)) = server else { return };
        let Some(tls) = bridge::probe(SocketAddr::new(server.host, port)).await else { return };
        let tab = server.tab_id.clone();
        let _ = self.share(server, rivals, tab, tls, false);
    }

    /// Kopruyu kurar, listeye ekler ve sayfasini okumaya baslar.
    fn share(
        self: &Arc<Self>,
        server: OpenPort,
        rivals: Vec<OpenPort>,
        tab: Option<String>,
        tls: bool,
        chosen: bool,
    ) -> io::Result<()> {
        let port = server.port;
        let left = {
            let mut state = self.state.lock();
            // O arada bir baskasi acmis olabilir.
            if !state.sites.contains_key(&port) {
                // Ag gittiyse adres yok; `0.0.0.0` butun kartlar demek.
                let address = state.network.as_ref().ok_or(io::ErrorKind::NotConnected)?.address;
                let bind = |port| self.world.bind(SocketAddrV4::new(address, port));
                // Port agdaki adreste doluysa bos bir portta: kendisi aga acik
                // olan sunucunun adresine dokunulmuyor, sayfa yine kopruden
                // cagiriyor (dogrudan cagirsa CORS'a takilirdi).
                let listener = if server.exposed { bind(0) } else { bind(port).or_else(|_| bind(0)) }?;
                listener.set_nonblocking(true)?;
                let at = listener.local_addr()?.port();
                let listener = tokio::net::TcpListener::from_std(listener)?;
                let bridge = async_runtime::spawn(bridge::run(listener, port, self.clone()));
                let (read, reading) = watch::channel(());
                let lan = self.clone();
                async_runtime::spawn(async move {
                    bridge::preview(port, lan).await;
                    drop(read);
                });
                let site = Site {
                    server,
                    rivals,
                    tab,
                    tls,
                    at,
                    chosen,
                    calls: BTreeSet::new(),
                    closed: BTreeSet::new(),
                    reading,
                    silent: None,
                    idle: None,
                    bridge,
                };
                state.sites.insert(port, site);
                state.tried.remove(&port);
            }
            if chosen {
                state.choose(port);
            }
            // Cagiran o arada kapandiysa bu da kalmiyor.
            state.prune()
        };
        left.iter().for_each(|site| site.bridge.abort());
        self.tell();
        Ok(())
    }

    fn tell(&self) {
        let _order = self.telling.lock();
        let status = self.state.lock().status();
        self.world.changed(&status);
    }

    /// Aranan sunucu ve benzerleri (`rivals`).
    async fn server(
        self: &Arc<Self>,
        wanted: impl Fn(&OpenPort) -> bool + Send + 'static,
    ) -> Option<(OpenPort, Vec<OpenPort>)> {
        let find = move |world: &dyn World| {
            let servers = world.servers();
            let server = servers.iter().find(|server| wanted(server))?;
            Some((server.clone(), rivals(server, &servers)))
        };
        self.read(find).await.flatten()
    }

    /// Isletim sistemine soruluyor: kopruleri bekletmesin.
    async fn read<T: Send + 'static>(
        self: &Arc<Self>,
        read: impl FnOnce(&dyn World) -> T + Send + 'static,
    ) -> Option<T> {
        let lan = self.clone();
        async_runtime::spawn_blocking(move || read(&*lan.world)).await.ok()
    }
}

impl Routes for Lan {
    fn address(&self) -> Ipv4Addr {
        self.state.lock().network.as_ref().map_or(Ipv4Addr::UNSPECIFIED, |network| network.address)
    }

    fn admits(&self, peer: IpAddr) -> bool {
        self.state.lock().network.as_ref().is_some_and(|network| network.admits(peer))
    }

    fn shared(&self, port: u16) -> Option<u16> {
        self.state.lock().sites.get(&port).map(|site| site.at)
    }

    fn behind(&self, shared: u16) -> Option<(u16, bool)> {
        let state = self.state.lock();
        state.sites.iter().find(|(_, site)| site.at == shared).map(|(port, site)| (*port, site.tls))
    }

    fn target(&self, port: u16) -> Option<Target> {
        let state = self.state.lock();
        let site = state.sites.get(&port).filter(|site| site.silent.is_none())?;
        Some(Target { at: SocketAddr::new(site.server.host, port), tls: site.tls })
    }

    fn reading(&self, port: u16) -> Option<watch::Receiver<()>> {
        let state = self.state.lock();
        state.sites.get(&port).map(|site| site.reading.clone()).filter(|read| read.has_changed().is_ok())
    }

    fn found(self: &Arc<Self>, by: u16, port: u16) -> Opening<'_> {
        Box::pin(async move {
            let (open, first) = {
                let mut state = self.state.lock();
                let open = state.sites.contains_key(&port);
                let recent = state.tried.get(&port).is_some_and(|at| at.elapsed() < RETRY);
                let Some(site) = state.sites.get_mut(&by) else { return };
                let first = site.calls.insert(port);
                if site.closed.contains(&port) || (recent && !open) {
                    return;
                }
                if !open {
                    // Bastan yaziliyor: yanit vermeyen sunucu icin denemeler birikmesin.
                    state.tried.insert(port, Instant::now());
                }
                (open, first)
            };
            if open {
                // Baskasinin actigi port artik bunun da.
                return if first { self.tell() };
            }
            let lan = self.clone();
            let opening = async_runtime::spawn(async move { lan.open_called(port).await });
            let _ = timeout(CALL_WAIT, opening).await;
        })
    }
}

/// Uygulamanin kendisi. Tutamagi `setup`ta geliyor.
pub struct App(pub Arc<OnceLock<tauri::AppHandle>>);

impl World for App {
    fn network(&self) -> Option<Network> {
        network::current()
    }

    fn address(&self) -> Option<Ipv4Addr> {
        network::address()
    }

    fn servers(&self) -> Vec<OpenPort> {
        let Some(app) = self.0.get() else { return Vec::new() };
        ports::list(&app.state::<crate::AppState>().shells())
    }

    fn listening(&self) -> BTreeSet<(u16, u32)> {
        ports::listening()
    }

    fn busy(&self, tab: &str) -> bool {
        let Some(app) = self.0.get() else { return false };
        !app.state::<crate::AppState>().pty.foreground_procs(tab).is_empty()
    }

    fn firewall(&self, port: u16) -> Firewall {
        network::firewall(port)
    }

    fn bind(&self, at: SocketAddrV4) -> io::Result<TcpListener> {
        TcpListener::bind(at)
    }

    fn changed(&self, status: &Status) {
        let Some(app) = self.0.get() else { return };
        let _ = app.emit_to("main", CHANGED_EVENT, status);
        let lang = app.state::<crate::AppState>().settings.lock().language.clone();
        crate::tray::set_shared(app, &lang, !status.open.is_empty());
    }
}

#[cfg(test)]
#[path = "lan_tests.rs"]
mod tests;

//! Dinlenen TCP portlari: "Portlar ve projeler" paneli.
//!
//! Listelemek yalnizca okuma. `kill` tek istisna: kullanicinin onayladigi
//! sureci kapatiyor. Komut satirindan proje klasoru cikariliyor, kendisi
//! arayuze GITMIYOR: icinde parola olabilir.

use crate::projects;
use crate::winservice::Service;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::PathBuf;
use std::time::{Duration, Instant};

/// Bir surecin dinledigi port.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPort {
    pub port: u16,
    /// Yalnizca bu bilgisayara bagli degil: agdan da ulasilabilir.
    pub exposed: bool,
    /// Bu bilgisayardan ulasilan adresi.
    #[serde(skip)]
    pub host: IpAddr,
    /// Okunamiyorsa 0.
    pub pid: u32,
    /// Surecin adi, `.exe`siz; okunamiyorsa bos.
    pub process: String,
    /// Portu acan sekme.
    pub tab_id: Option<String>,
    /// Surecin calistirdigi proje.
    pub folder: Option<String>,
    /// N-Terminal'in kendisi (MCP sunucusu).
    pub own: bool,
    /// Isletim sisteminin sureci.
    pub system: bool,
    /// Sureci calistiran Windows hizmeti; durdurmak yonetici izni istiyor.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub service: Option<Service>,
    /// Aga acilamiyor (bkz. `lan`): N-Terminal, sistem, hizmet ya da veritabani.
    pub sealed: bool,
    /// Calisan dosya ve komut satiri.
    #[serde(skip)]
    pub command: Vec<PathBuf>,
}

/// Aga acilmayan programlar: veritabanlari ve baska bir N-Terminal'in MCP
/// sunucusu. Sekmeden de baslatilabiliyorlar, bazilari HTTP'ye yanit veriyor.
const SEALED: [&str; 18] = [
    "nterminal", "postgres", "mysqld", "mariadbd", "mongod", "mongos", "sqlservr", "tnslsnr",
    "redis-server", "valkey-server", "memurai", "memcached", "clickhouse", "influxd", "cockroach",
    "etcd", "qdrant", "meilisearch",
];

/// Dinleyen bir soket.
struct Listener {
    ip: IpAddr,
    port: u16,
    pid: u32,
}

/// Surec hakkinda okunabilenler.
#[derive(Default)]
struct About {
    name: String,
    /// Calisan dosya ve komut satiri.
    files: Vec<PathBuf>,
    /// Calisma klasoru; Windows'ta bilinmiyor.
    cwd: Option<PathBuf>,
    tab_id: Option<String>,
    system: bool,
    service: Option<Service>,
}

/// Kapatma isteginin sonucu.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(windows), allow(dead_code))]
pub enum Killed {
    Closed,
    /// Yetkimiz yetmiyor; `kill_as_admin` gerekiyor.
    NeedsAdmin,
    /// Kullanici Windows'un iznini vermedi.
    Declined,
    /// Calisan baska hizmetler bu hizmete bagli; Windows durdurmuyor.
    Dependents,
}

/// `shells`: sekme ve kabugunun pid'i.
pub fn list(shells: &[(String, u32)]) -> Vec<OpenPort> {
    // Ayni sunucu IPv4 ve IPv6'da ayri iki soket.
    let mut open = BTreeMap::<(u16, u32), Vec<IpAddr>>::new();
    for Listener { ip, port, pid } in platform::listeners() {
        open.entry((port, pid)).or_default().push(ip.to_canonical());
    }
    let pids: BTreeSet<u32> = open.keys().map(|(_, pid)| *pid).collect();
    let about = platform::describe(&pids, shells);
    let folders: HashMap<u32, String> = about
        .iter()
        .filter_map(|(pid, p)| Some((*pid, projects::of_process(&p.files, p.cwd.as_deref())?)))
        .collect();
    open.into_iter()
        .map(|((port, pid), ips)| {
            let process = about.get(&pid);
            let name = process.map(|p| p.name.clone()).unwrap_or_default();
            let own = pid == std::process::id();
            // Sahibi okunamayan port baska bir kullanicinin, pratikte sistemin.
            let system = process.is_none_or(|p| p.system);
            let service = process.and_then(|p| p.service.clone());
            OpenPort {
                port,
                exposed: ips.iter().any(|ip| !ip.is_loopback()),
                host: local(&ips),
                pid,
                tab_id: process.and_then(|p| p.tab_id.clone()),
                folder: folders.get(&pid).cloned(),
                own,
                system,
                sealed: own
                    || system
                    || service.is_some()
                    || SEALED.iter().any(|program| name.eq_ignore_ascii_case(program)),
                process: name,
                service,
                command: process.map(|p| p.files.clone()).unwrap_or_default(),
            }
        })
        .collect()
}

/// Dinlenen portlar ve surecleri; surecin ne oldugu okunmuyor (ucuz).
pub fn listening() -> BTreeSet<(u16, u32)> {
    platform::listeners().iter().map(|l| (l.port, l.pid)).collect()
}

/// Bu adresleri dinleyene buradan nasil ulasilir; IPv4 varsa o.
fn local(ips: &[IpAddr]) -> IpAddr {
    ips.iter()
        .map(|ip| match ip {
            IpAddr::V4(ip) if ip.is_unspecified() => Ipv4Addr::LOCALHOST.into(),
            IpAddr::V6(ip) if ip.is_unspecified() => Ipv6Addr::LOCALHOST.into(),
            ip => *ip,
        })
        .min_by_key(|ip| (!ip.is_loopback(), ip.is_ipv6()))
        .unwrap_or(Ipv4Addr::LOCALHOST.into())
}

/// Kapanmasi beklenen sure; Unix'te bundan sonra SIGKILL.
const CLOSE_WAIT: Duration = Duration::from_secs(3);
/// Hizmet isini toparlayip kapaniyor; veritabani saniyeler alabiliyor.
#[cfg(windows)]
const SERVICE_WAIT: Duration = Duration::from_secs(30);

/// `port`u dinleyen `pid`i kapatir.
///
/// Liste iki saniyede bir okunuyor: aradaki surede pid baska bir surece
/// gecmis olabilir. Bu yuzden kapatmadan hemen once port yeniden soruluyor.
///
/// Hizmetin sureci hic oldurulmuyor, N-Terminal yonetici olsa bile: veritabani
/// yarida kesilirdi. Onu `kill_as_admin` duzgunce durduruyor.
pub fn kill(pid: u32, port: u16) -> Result<Killed, String> {
    let about = killable(pid, port)?;
    if about.service.is_some() {
        return Ok(Killed::NeedsAdmin);
    }
    for force in [false, true] {
        match platform::terminate(pid, force) {
            // Kapanmakta olan surec ikinci istegi "erisim engellendi" diye geri
            // ceviriyor; kapanip kapanmadigini port soyluyor.
            Err(_) if force => {}
            // Dosyasi da okunamayan surec korunuyor ya da baska bir hesabin:
            // ne oldugu bilinmeden yonetici olarak oldurulmuyor.
            Err(e) if cfg!(windows) && denied(&e) && !about.files.is_empty() => {
                return Ok(Killed::NeedsAdmin);
            }
            other => other.map_err(|e| e.to_string())?,
        }
        if closes(pid, port, CLOSE_WAIT) {
            return Ok(Killed::Closed);
        }
    }
    Err(format!("{port} portu kapanmadi"))
}

/// `kill`in yetmedigi yerde, Windows'un izin penceresiyle: hizmetse duzgunce
/// durduruyor, degilse sureci kapatiyor.
///
/// `service` kullaniciya gosterilen hizmet; o arada degistiyse dokunulmuyor.
/// `owner`: izin penceresinin ait oldugu pencere.
#[cfg(windows)]
pub fn kill_as_admin(
    pid: u32,
    port: u16,
    service: Option<&str>,
    owner: isize,
) -> Result<Killed, String> {
    use crate::{winproc, winservice};
    const DEPENDENT_SERVICES_RUNNING: u32 = 1051;

    // Tutamac acikken pid baska bir surece verilemiyor: izin penceresi
    // dakikalarca bekleyebilir.
    let _held = winproc::hold(pid);
    let about = killable(pid, port)?;
    if about.service.as_ref().map(|s| s.name.as_str()) != service {
        return Err("surecin hizmeti degisti".into());
    }
    let (program, args, wait) = match service {
        Some(name) if !name.contains('"') => ("sc.exe", format!("stop \"{name}\""), SERVICE_WAIT),
        None if _held.is_some() && !about.files.is_empty() => {
            ("taskkill.exe", format!("/F /PID {pid}"), CLOSE_WAIT)
        }
        _ => return Err("sureci taninmiyor".into()),
    };
    match winservice::run_as_admin(program, &args, owner).map_err(|e| e.to_string())? {
        None => Ok(Killed::Declined),
        Some(DEPENDENT_SERVICES_RUNNING) => Ok(Killed::Dependents),
        Some(code) => {
            // Durdurma istegi reddedildiyse uzun uzun beklemenin anlami yok.
            let wait = if code == 0 { wait } else { Duration::ZERO };
            closes(pid, port, wait)
                .then_some(Killed::Closed)
                .ok_or(format!("{port} portu kapanmadi ({program}: {code})"))
        }
    }
}

fn denied(error: &std::io::Error) -> bool {
    error.kind() == std::io::ErrorKind::PermissionDenied
}

fn listens(pid: u32, port: u16) -> bool {
    platform::listeners().iter().any(|l| l.pid == pid && l.port == port)
}

/// Portun sureci HALA o ve kapatilabilir (sistemin ya da bizim degil).
fn killable(pid: u32, port: u16) -> Result<About, String> {
    if pid == 0 || pid == std::process::id() || !listens(pid, port) {
        return Err(format!("{pid} artik {port} portunu dinlemiyor"));
    }
    platform::describe(&BTreeSet::from([pid]), &[])
        .remove(&pid)
        .filter(|p| !p.system)
        .ok_or_else(|| "isletim sisteminin sureci kapatilmaz".into())
}

fn closes(pid: u32, port: u16, wait: Duration) -> bool {
    let end = Instant::now() + wait;
    loop {
        if !listens(pid, port) {
            return true;
        }
        if Instant::now() >= end {
            return false;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[cfg(windows)]
mod platform {
    use super::{About, Listener};
    use crate::{winproc, winservice};
    use std::collections::{BTreeSet, HashMap};
    use std::ffi::c_void;
    use std::net::IpAddr;
    use std::path::PathBuf;

    const AF_INET: u32 = 2;
    const AF_INET6: u32 = 23;
    /// `TCP_TABLE_OWNER_PID_LISTENER`.
    const LISTENERS: u32 = 3;
    const ERROR_INSUFFICIENT_BUFFER: u32 = 122;

    #[link(name = "iphlpapi")]
    unsafe extern "system" {
        fn GetExtendedTcpTable(
            table: *mut c_void,
            size: *mut u32,
            order: i32,
            family: u32,
            class: u32,
            reserved: u32,
        ) -> u32;
    }

    pub fn listeners() -> Vec<Listener> {
        // Satirlar 4 baytlik alanlardan olusuyor (`MIB_TCPROW_OWNER_PID` 6,
        // `MIB_TCP6ROW_OWNER_PID` 14 tane); adres ve port ag bayt sirasinda.
        let port = |word: u32| u16::from_be(word as u16);
        let v4 = table(AF_INET);
        let v6 = table(AF_INET6);
        let v4 = rows::<6>(&v4).map(|[_, ip, at, _, _, pid]| Listener {
            ip: IpAddr::from(ip.to_ne_bytes()),
            port: port(*at),
            pid: *pid,
        });
        let v6 = rows::<14>(&v6).map(|row| {
            let mut ip = [0; 16];
            for (part, word) in ip.chunks_exact_mut(4).zip(row) {
                part.copy_from_slice(&word.to_ne_bytes());
            }
            Listener { ip: IpAddr::from(ip), port: port(row[5]), pid: row[13] }
        });
        v4.chain(v6).collect()
    }

    /// Ilk alan satir sayisi, satirlar hemen arkasinda.
    fn rows<const N: usize>(table: &[u32]) -> impl Iterator<Item = &[u32; N]> {
        let (count, rest) = table.split_first().unwrap_or((&0, &[]));
        rest.chunks_exact(N).take(*count as usize).filter_map(|row| row.try_into().ok())
    }

    fn table(family: u32) -> Vec<u32> {
        let mut size = 16 * 1024;
        // Boy sorulduktan sonra liste buyuyebiliyor.
        for _ in 0..4 {
            let mut words = vec![0u32; (size as usize).div_ceil(4)];
            // SAFETY: tampon en az `size` bayt; cagri ondan fazlasini yazmiyor,
            // yetmezse gereken boyu `size`a koyuyor.
            let status = unsafe {
                GetExtendedTcpTable(words.as_mut_ptr().cast(), &mut size, 0, family, LISTENERS, 0)
            };
            match status {
                0 => return words,
                ERROR_INSUFFICIENT_BUFFER => size += 1024,
                _ => break,
            }
        }
        Vec::new()
    }

    pub fn describe(pids: &BTreeSet<u32>, shells: &[(String, u32)]) -> HashMap<u32, About> {
        let procs = winproc::snapshot();
        let mut tabs = HashMap::new();
        for (tab, shell) in shells {
            let below = winproc::levels(&procs, *shell).into_iter().flatten().map(|p| p.0);
            tabs.extend(below.chain([*shell]).map(|pid| (pid, tab)));
        }
        let windows = std::env::var_os("SystemRoot").map(PathBuf::from);
        let services = winservice::running();
        procs
            .iter()
            .filter(|(pid, _, _)| pids.contains(pid))
            .map(|(pid, _, name)| {
                let (exe, args) = winproc::details(*pid);
                let name = name.strip_suffix(".exe").unwrap_or(name).to_string();
                let system = match (&exe, &windows) {
                    (Some(exe), Some(windows)) => exe.starts_with(windows),
                    // Korunan sistem sureclerinin yolu okunamiyor.
                    _ => SYSTEM.iter().any(|s| name.eq_ignore_ascii_case(s)),
                };
                let files = exe.into_iter().chain(args.into_iter().map(PathBuf::from)).collect();
                let tab_id = tabs.get(pid).map(|tab| tab.to_string());
                // Ebeveyn pid'i yeniden verilmis olabiliyor: kullanicinin
                // oturumundaki program hizmetin torunu sayilmiyor.
                let service = (!system && !winservice::in_user_session(*pid))
                    .then(|| winservice::service_of(*pid, &procs, &services))
                    .flatten();
                (*pid, About { name, files, cwd: None, tab_id, system, service })
            })
            .collect()
    }

    /// Konsol surecine disaridan nazik bir "kapan" gonderilemiyor; hep zorla.
    pub fn terminate(pid: u32, _force: bool) -> std::io::Result<()> {
        winproc::terminate(pid)
    }

    const SYSTEM: [&str; 6] = ["System", "svchost", "lsass", "services", "wininit", "spoolsv"];
}

#[cfg(unix)]
mod platform {
    use super::{About, Listener};
    use crate::procs;
    use std::collections::{BTreeSet, HashMap};
    use std::path::PathBuf;

    /// `lsof` macOS'un parcasi; cekirdegin soket tablosunu okuyan ortak yol
    /// yok. Yalnizca kullanicinin kendi sureclerini gosteriyor.
    #[cfg(target_os = "macos")]
    pub fn listeners() -> Vec<Listener> {
        std::process::Command::new("/usr/sbin/lsof")
            .args(["-nP", "-iTCP", "-sTCP:LISTEN", "-Fn"])
            .output()
            // Okunamayan bir surec cikis kodunu 1 yapiyor; bulunanlar yine yazili.
            .map(|out| super::parse_lsof(&String::from_utf8_lossy(&out.stdout)))
            .unwrap_or_default()
    }

    #[cfg(not(target_os = "macos"))]
    pub fn listeners() -> Vec<Listener> {
        let owners = socket_owners();
        ["/proc/net/tcp", "/proc/net/tcp6"]
            .iter()
            .filter_map(|file| std::fs::read_to_string(file).ok())
            .flat_map(|text| super::parse_proc_net(&text))
            .map(|(ip, port, inode)| Listener {
                ip,
                port,
                pid: owners.get(&inode).copied().unwrap_or(0),
            })
            .collect()
    }

    /// Soketin inode'u -> pid; baska kullanicinin sureci okunamiyor.
    #[cfg(not(target_os = "macos"))]
    fn socket_owners() -> HashMap<u64, u32> {
        let mut owners = HashMap::new();
        for entry in std::fs::read_dir("/proc").into_iter().flatten().flatten() {
            let Some(pid) = entry.file_name().to_str().and_then(|s| s.parse::<u32>().ok()) else {
                continue;
            };
            for fd in std::fs::read_dir(entry.path().join("fd")).into_iter().flatten().flatten() {
                let link = std::fs::read_link(fd.path()).unwrap_or_default();
                let inode = link
                    .to_str()
                    .and_then(|s| s.strip_prefix("socket:[")?.strip_suffix(']')?.parse().ok());
                if let Some(inode) = inode {
                    owners.insert(inode, pid);
                }
            }
        }
        owners
    }

    pub fn describe(pids: &BTreeSet<u32>, shells: &[(String, u32)]) -> HashMap<u32, About> {
        let pids: Vec<u32> = pids.iter().copied().collect();
        procs::lookup(&pids)
            .into_iter()
            .map(|proc| {
                let args = procs::args(proc.pid);
                let system = args.first().is_some_and(|exe| {
                    ["/System/", "/usr/libexec/", "/usr/sbin/"].iter().any(|dir| exe.starts_with(dir))
                });
                // Sekmenin kabugu kendi oturumunun (setsid) lideri.
                // SAFETY: `getsid` bellege dokunmuyor.
                let session = unsafe { libc::getsid(proc.pid as libc::pid_t) };
                let tab = shells.iter().find(|(_, shell)| i64::from(*shell) == i64::from(session));
                let about = About {
                    name: procs::shown_name(&proc),
                    files: args.into_iter().map(PathBuf::from).collect(),
                    cwd: procs::cwd(proc.pid),
                    tab_id: tab.map(|(id, _)| id.clone()),
                    system,
                    service: None,
                };
                (proc.pid, about)
            })
            .collect()
    }

    pub fn terminate(pid: u32, force: bool) -> std::io::Result<()> {
        let signal = if force { libc::SIGKILL } else { libc::SIGTERM };
        // SAFETY: `kill` bellege dokunmuyor.
        match unsafe { libc::kill(pid as libc::pid_t, signal) } {
            0 => Ok(()),
            _ => Err(std::io::Error::last_os_error()),
        }
    }
}

/// `lsof -Fn`: `p<pid>`, ardindan her soket icin `n<adres>:<port>`.
#[cfg(any(target_os = "macos", test))]
fn parse_lsof(text: &str) -> Vec<Listener> {
    let mut pid = 0;
    let mut found = Vec::new();
    for line in text.lines() {
        if let Some(value) = line.strip_prefix('p') {
            pid = value.parse().unwrap_or(0);
        }
        let Some((host, port)) = line.strip_prefix('n').and_then(|v| v.rsplit_once(':')) else {
            continue;
        };
        let ip = match host {
            "*" => Ok(IpAddr::from([0, 0, 0, 0])),
            _ => host.trim_matches(['[', ']']).parse(),
        };
        if let (Ok(ip), Ok(port)) = (ip, port.parse()) {
            found.push(Listener { ip, port, pid });
        }
    }
    found
}

/// `/proc/net/tcp` ve `tcp6`: dinleyenlerin adresi, portu ve soketin inode'u.
/// Adres dorder baytlik onaltilik parcalar, her biri makinenin bayt sirasinda.
#[cfg(any(all(unix, not(target_os = "macos")), test))]
fn parse_proc_net(text: &str) -> Vec<(IpAddr, u16, u64)> {
    const LISTEN: &str = "0A";
    text.lines()
        .filter_map(|line| {
            let cols: Vec<&str> = line.split_whitespace().collect();
            let (ip, port) = cols.get(1)?.split_once(':')?;
            if *cols.get(3)? != LISTEN {
                return None;
            }
            let bytes: Vec<u8> = (0..ip.len() / 8)
                .filter_map(|i| u32::from_str_radix(ip.get(i * 8..i * 8 + 8)?, 16).ok())
                .flat_map(u32::to_ne_bytes)
                .collect();
            let ip = match bytes.len() {
                4 => IpAddr::from(<[u8; 4]>::try_from(bytes).ok()?),
                _ => IpAddr::from(<[u8; 16]>::try_from(bytes).ok()?),
            };
            Some((ip, u16::from_str_radix(port, 16).ok()?, cols.get(9)?.parse().ok()?))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    /// Bu surecin "kabugu": Windows'ta ebeveyni, Unix'te oturumunun lideri.
    fn shell() -> u32 {
        #[cfg(windows)]
        {
            let me = std::process::id();
            crate::winproc::snapshot().iter().find(|p| p.0 == me).unwrap().1
        }
        #[cfg(unix)]
        // SAFETY: `getsid` bellege dokunmuyor.
        unsafe {
            libc::getsid(0) as u32
        }
    }

    #[test]
    fn acilan_port_sahibi_ve_sekmesiyle_listeleniyor() {
        let local = TcpListener::bind("127.0.0.1:0").unwrap();
        let open = TcpListener::bind("0.0.0.0:0").unwrap();
        let ports = [&local, &open].map(|l| l.local_addr().unwrap().port());
        let found = list(&[("baska".into(), u32::MAX), ("t1".into(), shell())]);
        let [local, open] = ports.map(|port| found.iter().find(|p| p.port == port).unwrap());
        assert_eq!((local.exposed, open.exposed), (false, true));
        for port in [local, open] {
            assert_eq!(port.pid, std::process::id());
            assert_eq!(port.tab_id.as_deref(), Some("t1"));
            assert_eq!(port.host, IpAddr::from([127, 0, 0, 1]));
            assert!(port.own && port.sealed && !port.system);
            assert!(listening().contains(&(port.port, port.pid)));
            assert!(port.process.starts_with("nterminal_lib"), "{}", port.process);
        }
        // Test ikilisi `src-tauri/target/debug` altinda: projesi bu depo.
        let repo = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let name = |path: &str| path.replace('\\', "/").to_lowercase();
        assert_eq!(local.folder.as_deref().map(name), Some(name(&repo.to_string_lossy())));
    }

    #[test]
    fn sunucuya_buradan_ulasilan_adres() {
        let host = |ips: &[&str]| {
            let ips: Vec<IpAddr> = ips.iter().map(|ip| ip.parse().unwrap()).collect();
            local(&ips).to_string()
        };
        // Vite ve Next yalnizca `::1`i dinleyebiliyor.
        assert_eq!(host(&["::1"]), "::1");
        assert_eq!(host(&["::1", "127.0.0.1"]), "127.0.0.1");
        assert_eq!(host(&["::"]), "::1");
        assert_eq!(host(&["0.0.0.0", "::"]), "127.0.0.1");
        assert_eq!(host(&["192.168.1.20"]), "192.168.1.20");
        assert_eq!(host(&["192.168.1.20", "::1"]), "::1");
    }

    #[test]
    fn kapanan_port_listeden_dusuyor() {
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert!(!list(&[]).iter().any(|p| p.port == port));
    }

    /// Port dinleyen ayri bir surec: bu test ikilisinin kendisi, `helper` testi.
    fn start(helper: &str) -> (std::process::Child, u16) {
        let file = std::env::temp_dir().join(format!("nterminal-{helper}-{}", std::process::id()));
        let _ = std::fs::remove_file(&file);
        let child = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", &format!("ports::tests::{helper}"), "--ignored"])
            .env("NTERMINAL_TEST_PORT_FILE", &file)
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let end = Instant::now() + Duration::from_secs(20);
        let port = loop {
            if let Ok(Ok(port)) = std::fs::read_to_string(&file).map(|text| text.parse()) {
                break port;
            }
            assert!(Instant::now() < end, "yardimci acilmadi");
            std::thread::sleep(Duration::from_millis(50));
        };
        let _ = std::fs::remove_file(&file);
        (child, port)
    }

    fn tell_port(open: &TcpListener) {
        let Some(file) = std::env::var_os("NTERMINAL_TEST_PORT_FILE") else { return };
        std::fs::write(file, open.local_addr().unwrap().port().to_string()).unwrap();
        std::thread::sleep(Duration::from_secs(30));
    }

    #[test]
    fn portu_dinleyen_surec_kapatiliyor() {
        let (mut child, port) = start("dinleyen_yardimci");
        // Baska bir port soylenince dokunulmuyor.
        assert!(kill(child.id(), 1).is_err());
        assert!(child.try_wait().unwrap().is_none());
        assert_eq!(kill(child.id(), port), Ok(Killed::Closed));
        assert!(!child.wait().unwrap().success());
    }

    /// Goruldu: ilk istekten uc saniye sonra hala acik gorunen port icin yonetici
    /// izni isteniyordu.
    #[cfg(windows)]
    #[test]
    fn gec_kapanan_port_yonetici_izni_istetmiyor() {
        let (mut child, port) = start("soketi_devreden_yardimci");
        assert_eq!(kill(child.id(), port), Ok(Killed::Closed));
        assert!(!child.wait().unwrap().success());
    }

    #[test]
    #[ignore = "portu_dinleyen_surec_kapatiliyor testinin sureci"]
    fn dinleyen_yardimci() {
        tell_port(&TcpListener::bind("127.0.0.1:0").unwrap());
    }

    /// Soketi alt surecine de geciyor: kendisi kapaninca port dort saniye daha
    /// onun adina acik gorunuyor.
    #[cfg(windows)]
    #[test]
    #[ignore = "gec_kapanan_port_yonetici_izni_istetmiyor testinin sureci"]
    fn soketi_devreden_yardimci() {
        use std::os::windows::io::AsRawSocket;
        use windows::Win32::Foundation::{SetHandleInformation, HANDLE, HANDLE_FLAG_INHERIT};
        let open = TcpListener::bind("127.0.0.1:0").unwrap();
        let socket = HANDLE(open.as_raw_socket() as *mut _);
        // SAFETY: soket acik; yalnizca bir bayragi degisiyor.
        unsafe { SetHandleInformation(socket, HANDLE_FLAG_INHERIT.0, HANDLE_FLAG_INHERIT) }.unwrap();
        std::process::Command::new("ping").args(["-n", "5", "127.0.0.1"]).spawn().unwrap();
        tell_port(&open);
    }

    #[test]
    fn kendimiz_kapatilmiyor() {
        let own = TcpListener::bind("127.0.0.1:0").unwrap();
        assert!(kill(std::process::id(), own.local_addr().unwrap().port()).is_err());
    }

    /// Izin penceresi acilmadan reddedilenler.
    #[cfg(windows)]
    #[test]
    fn yonetici_izni_yalniz_taninan_surec_icin_isteniyor() {
        let own = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = own.local_addr().unwrap().port();
        assert!(kill_as_admin(std::process::id(), port, None, 0).is_err());
        // Listedeki bir hizmetin adi tutmuyorsa ve sistemin sureciyse.
        let found = list(&[]);
        for p in found.iter().filter(|p| p.service.is_some()).take(1) {
            assert!(kill_as_admin(p.pid, p.port, Some("baska-hizmet"), 0).is_err());
            assert!(kill_as_admin(p.pid, p.port, None, 0).is_err());
            assert_eq!(kill(p.pid, p.port), Ok(Killed::NeedsAdmin));
        }
        let system = found.iter().find(|p| p.system && p.pid != 0).unwrap();
        assert!(system.service.is_none());
        assert!(kill_as_admin(system.pid, system.port, None, 0).is_err());
    }

    #[test]
    fn lsof_ciktisi() {
        let text = "p812\nf11\nn*:7000\nf12\nn127.0.0.1:1453\np900\nf5\nn[::1]:5173\nf6\nnbozuk\n";
        let found: Vec<_> =
            parse_lsof(text).iter().map(|l| (l.pid, l.port, l.ip.is_loopback())).collect();
        assert_eq!(found, [(812, 7000, false), (812, 1453, true), (900, 5173, true)]);
    }

    #[cfg(target_endian = "little")]
    #[test]
    fn proc_net_ciktisi() {
        let text = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n\
   0: 0100007F:0CEA 00000000:0000 0A 00000000:00000000 00:00000000 00000000   112        0 23405 1\n\
   1: 0100007F:0CEA 0100007F:D6D8 01 00000000:00000000 00:00000000 00000000   112        0 23999 1\n\
   2: 00000000000000000000000001000000:1F90 00000000000000000000000000000000:0000 0A 0:0 00:0 0 1000 0 51 1\n";
        let found = parse_proc_net(text);
        let ip = |s: &str| s.parse::<IpAddr>().unwrap();
        assert_eq!(found, [(ip("127.0.0.1"), 3306, 23405), (ip("::1"), 8080, 51)]);
    }
}
